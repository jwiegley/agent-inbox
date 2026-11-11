import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// The stream model's rules beyond `StreamModelTests`: the fixture as a sync serves it, the order and the groups, the numbers
/// that only `counts` gives, every part of a filter and its idle clock, and what holding holds, which is arrivals alone (ruling
/// on Task 16's I1, Task 20b).
///
/// The app imports `AgentInboxCore` without `@testable` (PP-20), and so does this file: it compiles only while every type and
/// member it uses is `public`, `StreamFilter`'s and `LocalState`'s initializers among them.
@MainActor @Suite struct StreamModelContractTests {
    let t0 = Date(timeIntervalSince1970: 1_794_090_005)
    let none = LocalState(sending: [], queued: [], notSent: [:], opened: [])
    /// Arrivals' ids, of the shapes C0.5 gives a page and a chat.
    let newPage = "page:0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a", newChat = "chat:0b0b0b0b-1793914207"

    func model(
        _ items: [Item] = Fixtures.streamBasicItems(), counts: Counts? = Fixtures.streamBasicCounts,
        health: Health? = Fixtures.streamBasicHealth, local: LocalState? = nil
    ) -> StreamModel {
        let t0 = t0
        let m = StreamModel(now: { t0 })
        m.update(items: items, counts: counts, health: health, local: local ?? none)
        return m
    }

    func update(_ m: StreamModel, _ items: [Item], counts: Counts = Fixtures.streamBasicCounts, local: LocalState? = nil) {
        m.update(items: items, counts: counts, health: Fixtures.streamBasicHealth, local: local ?? none)
    }

    /// Each row as its item's id, `host:id,id` for a group, `notSent:run:n` for the outbox's row.
    func rows(_ rows: [StreamRow]) -> [String] {
        rows.map { row in
            switch row {
            case .item(let item): item.id
            case .unreachable(let host, _, let items): "\(host):\(items.map(\.id).joined(separator: ","))"
            case .notSent(let run, let count): "notSent:\(run.rawValue):\(count)"
            }
        }
    }

    func item(_ id: String) throws -> Item {
        try #require(Fixtures.streamBasicItems().first { $0.id == id })
    }

    /// The fixture's items with `change` made to the item `id`.
    func fixture(changing id: String, _ change: (inout Item) throws -> Void) rethrows -> [Item] {
        try Fixtures.streamBasicItems().map { item in
            var item = item
            if item.id == id { try change(&item) }
            return item
        }
    }

    /// A copy of the item `id` under `newId`, as a new arrival.
    func arrival(_ id: String, as newId: String) throws -> Item {
        var item = try item(id)
        item.id = newId
        item.tag = String(repeating: "0", count: 16)
        return item
    }

    func time(_ text: String) throws -> WireTime {
        try #require(WireTime(string: text))
    }

    // MARK: The fixture

    @Test func theFixtureIsWhatTheFakeGatewaySyncs() async throws {
        let fake = FakeGateway(now: { Date(timeIntervalSince1970: 1_794_090_005) })
        let client = GatewayClient(transport: fake, identity: TestIdentity(), journal: nil, now: { Date(timeIntervalSince1970: 1_794_090_005) })
        let sync = try await client.call(.sync(after: 0, limit: 500, auditAfter: 0, build: BuildReport(commit: "dev", profileExpiresAt: nil)))
        let served = sync.events.compactMap(\.value).compactMap { event -> Item? in
            if case .item(let item) = event.payload { item } else { nil }
        }
        let items = Fixtures.streamBasicItems()
        #expect(items == served && items.count == 12)
        #expect(Fixtures.streamBasicCounts == sync.counts && Fixtures.streamBasicHealth == sync.health)
        // The file keeps its own seq and context; the snapshot carries its event's seq and no context (C1.1, C2.1).
        let file = try WireCoding.decoder.decode(Item.self, from: Fixtures.data("c17-poll"))
        #expect(file.seq == 1042 && file.context != nil)
        let first = try #require(items.first)
        #expect(first.id == file.id && first.seq == 1001 && first.context == nil && first.contextFormat == file.contextFormat)
        #expect(items.map(\.seq) == Array(1001...1012))
    }

    // MARK: Order and groups

    @Test func runsSortBySinceThenIdWhateverTheOrderTheyCameIn() throws {
        let tie = try time("2026-11-07T22:14:00.000Z")  // qna:2b3b5c56de32 now ties with qna:9f3c0d1e2a4b
        let m = model(fixture(changing: "qna:2b3b5c56de32") { $0.since = tie }.reversed())
        #expect(rows(m.blocking) == ["qna:7d0e4b1c9a2f", "qna:4a5b6c7d8e9f", "qna:2b3b5c56de32", "qna:9f3c0d1e2a4b",
                                     "stq:ingest-steward:ingest-2", "stq:nix-steward:nix-4", "clio:qna:c1c2c3c4c5c6"])
        #expect(rows(m.rest) == ["page:0123456789abcdef0123456789abcdef", "chat:48d63b54-1793914207",
                                 "page:fedcba9876543210fedcba9876543210", "clio:page:00112233445566778899aabbccddeeff"])
    }

    @Test func unreachableHostsGatherByNameWithTheirOwnSince() throws {
        let clioSince = try time("2026-11-07T21:02:00.000Z"), andoriaSince = try time("2026-11-07T22:15:00.000Z")
        var health = Fixtures.streamBasicHealth
        health.hosts = [
            HostHealth(host: "clio", reachable: false, since: clioSince, openItems: 2, blockingItems: 1),
            HostHealth(host: "andoria-08", reachable: false, since: andoriaSince, openItems: 2, blockingItems: 2),
            HostHealth(host: "hera", reachable: true, since: nil, openItems: 8, blockingItems: 4),
        ]
        let m = model(health: health)
        #expect(rows(m.blocking) == ["qna:2b3b5c56de32", "qna:7d0e4b1c9a2f", "stq:ingest-steward:ingest-2", "stq:nix-steward:nix-4",
                                     "andoria-08:qna:4a5b6c7d8e9f,qna:9f3c0d1e2a4b", "clio:qna:c1c2c3c4c5c6"])
        let sinces = m.blocking.compactMap { row -> String? in
            guard case .unreachable(let host, let since, _) = row else { return nil }
            return "\(host) \(since?.string ?? "nil")"
        }
        #expect(sinces == ["andoria-08 \(andoriaSince.string)", "clio \(clioSince.string)"])
        #expect(rows(m.rest) == ["page:0123456789abcdef0123456789abcdef", "chat:48d63b54-1793914207",
                                 "page:fedcba9876543210fedcba9876543210", "clio:page:00112233445566778899aabbccddeeff"])
        #expect(m.orderedIDs == ["qna:2b3b5c56de32", "qna:7d0e4b1c9a2f", "stq:ingest-steward:ingest-2", "stq:nix-steward:nix-4",
                                 "qna:4a5b6c7d8e9f", "qna:9f3c0d1e2a4b", "qna:c1c2c3c4c5c6",
                                 "page:0123456789abcdef0123456789abcdef", "chat:48d63b54-1793914207",
                                 "page:fedcba9876543210fedcba9876543210", "page:00112233445566778899aabbccddeeff"])
    }

    @Test func withoutHealthNoHostIsUnreachable() {
        let m = model(health: nil)
        #expect(rows(m.blocking) == ["qna:c1c2c3c4c5c6", "qna:2b3b5c56de32", "qna:7d0e4b1c9a2f", "qna:4a5b6c7d8e9f",
                                     "qna:9f3c0d1e2a4b", "stq:ingest-steward:ingest-2", "stq:nix-steward:nix-4"])
        #expect(rows(m.rest) == ["page:0123456789abcdef0123456789abcdef", "page:00112233445566778899aabbccddeeff",
                                 "chat:48d63b54-1793914207", "page:fedcba9876543210fedcba9876543210"])
        var health = Fixtures.streamBasicHealth
        health.hosts?[0].reachable = true
        #expect(model(health: health).blocking == m.blocking)
    }

    @Test func anItemInARunThisBuildDoesNotKnowShowsInTheRest() throws {
        var later = try arrival("qna:2b3b5c56de32", as: "qna:0b0b0b0b0b0b")
        later.stream = StreamRun(rawValue: "later")
        later.since = try time("2026-11-07T21:40:00.000Z")
        let m = model(fixture(changing: "qna:4a5b6c7d8e9f") { $0.stream = nil } + [later])
        #expect(rows(m.rest) == ["page:0123456789abcdef0123456789abcdef", "chat:48d63b54-1793914207", "qna:0b0b0b0b0b0b",
                                 "page:fedcba9876543210fedcba9876543210", "clio:page:00112233445566778899aabbccddeeff"])
        #expect(!m.orderedIDs.contains("qna:4a5b6c7d8e9f") && !m.orderedIDs.contains("qna:e1e2e3e4e5e6"))
    }

    @Test func notSentHeadsEachRunThatHasAnyAndIsNoItem() {
        let m = model(local: LocalState(sending: [], queued: [], notSent: [.blocking: 0, .rest: 3], opened: []))
        #expect(rows(m.blocking).first == "qna:2b3b5c56de32" && rows(m.rest).first == "notSent:rest:3")
        #expect(m.orderedIDs == model().orderedIDs)
        m.filter = StreamFilter(kinds: [], host: "andoria-08", group: nil, steward: nil, topic: nil, riskyOnly: false)
        #expect(rows(m.rest) == ["notSent:rest:3"] && m.filterBar == "Filtered: andoria-08 · 9 hidden (5 blocking) · Clear")
    }

    @Test func rowIdsAreUniqueAcrossBothRuns() {
        let m = model(local: LocalState(sending: [], queued: [], notSent: [.blocking: 1, .rest: 2], opened: []))
        let blocking = m.blocking.map(\.id), rest = m.rest.map(\.id)
        #expect(Set(blocking + rest).count == blocking.count + rest.count)
        #expect(blocking.prefix(2) == ["not-sent-blocking", "qna:2b3b5c56de32"] && blocking.last == "unreachable-blocking-clio")
        #expect(rest.first == "not-sent-rest" && rest.last == "unreachable-rest-clio")
    }

    // MARK: Numbers

    @Test func everyNumberShownIsTheGatewaysCounts() {
        let counts = Counts(unread: 44, blocking: 12, rest: 32, badge: 9, check: 1, unreachable: ["clio": 11, "ares": 3])
        let m = model(counts: counts, local: LocalState(sending: ["qna:2b3b5c56de32"], queued: [], notSent: [:], opened: []))
        #expect(m.title == "Inbox 44 · 3 on ares · 11 on clio" && m.blockingHeader == "BLOCKING 12" && m.restHeader == "THE REST 32")
        // The bar's numbers are the rows the filter hides, of the 10 shown without it; the title stays the gateway's.
        m.filter = StreamFilter(kinds: [], host: "andoria-08", group: nil, steward: nil, topic: nil, riskyOnly: false)
        #expect(m.filterBar == "Filtered: andoria-08 · 8 hidden (4 blocking) · Clear" && m.title == "Inbox 44 · 3 on ares · 11 on clio")
        #expect(model(counts: Counts(unread: 11, blocking: 7, rest: 4, badge: 6, check: 0, unreachable: [:])).title == "Inbox 11")
        let unsynced = model(counts: nil)
        #expect(unsynced.title == "Inbox" && unsynced.blockingHeader == "BLOCKING" && unsynced.restHeader == "THE REST")
        #expect(unsynced.orderedIDs.count == 11)
    }

    /// The lines the stream screen shows beside the model's (Task 32; appendix A): an unreachable host's row, `1 item` when it
    /// gathers one and without `since …` when the snapshot gives no time, what follows a row's title, what VoiceOver reads
    /// after a row's label, and an answer under `Not sent ({n}) · Review`.
    @Test func theScreensLinesForGroupsRowsAndTheReview() {
        #expect(Lines.unreachableSince("clio", since: "13:02", items: 9) == "clio unreachable since 13:02 · 9 items")
        #expect(Lines.unreachableSince("clio", since: "13:02", items: 1) == "clio unreachable since 13:02 · 1 item")
        #expect(Lines.unreachableSince("clio", since: nil, items: 2) == "clio unreachable · 2 items")
        #expect(Lines.rowHost("andoria-08") == "· andoria-08")
        #expect(Lines.rowState(dimmed: nil, unopened: false) == nil)
        #expect(Lines.rowState(dimmed: nil, unopened: true) == "unopened")
        #expect(Lines.rowState(dimmed: "waiting on agent", unopened: true) == "waiting on agent, unopened")
        #expect(Lines.rowState(dimmed: "Changed in the pane: re-reading", unopened: false) == "Changed in the pane: re-reading")
        #expect(Lines.notSentAnswer(key: "A", givenAt: "14:02") == "Answer A, given 14:02 offline")
    }

    // MARK: Filters

    @Test func eachPartOfAFilterNarrows() {
        func shown(_ filter: StreamFilter) -> [String] {
            let m = model()
            m.filter = filter
            return m.orderedIDs
        }
        func f(kinds: Set<ItemKind> = [], host: String? = nil, group: String? = nil, steward: String? = nil, topic: String? = nil,
               riskyOnly: Bool = false) -> StreamFilter {
            StreamFilter(kinds: kinds, host: host, group: group, steward: steward, topic: topic, riskyOnly: riskyOnly)
        }
        #expect(shown(f(kinds: [.notice])) == ["page:0123456789abcdef0123456789abcdef", "page:00112233445566778899aabbccddeeff"])
        #expect(shown(f(kinds: [.yesno, .chat])) == ["qna:4a5b6c7d8e9f", "qna:9f3c0d1e2a4b", "chat:48d63b54-1793914207",
                                                     "page:fedcba9876543210fedcba9876543210"])
        #expect(shown(f(group: "conductor")) == ["stq:ingest-steward:ingest-2", "stq:nix-steward:nix-4",
                                                 "page:0123456789abcdef0123456789abcdef"])
        #expect(shown(f(steward: "nix-steward")) == ["stq:nix-steward:nix-4"])
        #expect(shown(f(topic: "ingest")) == ["stq:ingest-steward:ingest-2"])
        #expect(shown(f(riskyOnly: true)) == ["qna:7d0e4b1c9a2f", "qna:4a5b6c7d8e9f", "qna:9f3c0d1e2a4b"])
        #expect(shown(f(kinds: [.poll], host: "hera", group: "conductor")) == ["stq:ingest-steward:ingest-2", "stq:nix-steward:nix-4"])
        #expect(shown(f()) == model().orderedIDs)
    }

    @Test func riskyOnlyKeepsEveryLevelButRoutine() throws {
        let routine = try item("qna:2b3b5c56de32"), protected = try item("qna:7d0e4b1c9a2f"), risky = try item("qna:4a5b6c7d8e9f")
        var unknown = routine
        unknown.risk.level = RiskLevel(rawValue: "severe")
        let filter = StreamFilter(kinds: [], host: nil, group: nil, steward: nil, topic: nil, riskyOnly: true)
        #expect(filter.matches(unknown) && filter.matches(protected) && filter.matches(risky) && !filter.matches(routine))
    }

    @Test func theLabelNamesEveryPartInOrder() {
        let all = StreamFilter(kinds: [.notice, "digest", .chat, .poll, .yesno], host: "hera", group: "conductor", steward: "nix-steward",
                               topic: "nix-config", riskyOnly: true)
        #expect(all.label == "POLL, YES/NO, CHAT, NOTICE, DIGEST, hera, conductor, nix-steward, +nix-config, risky")
        #expect(StreamFilter(kinds: [], host: nil, group: nil, steward: nil, topic: "ingest", riskyOnly: false).label == "+ingest")
        #expect(StreamFilter(kinds: [], host: nil, group: nil, steward: nil, topic: nil, riskyOnly: true).label == "risky")
    }

    @Test func aFilterCutsGroupsToWhatMatchesAndCountsWhatItHides() {
        let m = model()
        m.filter = StreamFilter(kinds: [.notice], host: nil, group: nil, steward: nil, topic: nil, riskyOnly: false)
        #expect(rows(m.blocking).isEmpty)
        #expect(rows(m.rest) == ["page:0123456789abcdef0123456789abcdef", "clio:page:00112233445566778899aabbccddeeff"])
        #expect(m.filterBar == "Filtered: NOTICE · 9 hidden (7 blocking) · Clear")
        m.filter = StreamFilter(kinds: [], host: nil, group: "my-sessions", steward: nil, topic: nil, riskyOnly: false)
        #expect(rows(m.blocking) == ["qna:2b3b5c56de32", "qna:4a5b6c7d8e9f", "qna:9f3c0d1e2a4b", "clio:qna:c1c2c3c4c5c6"])
        #expect(m.filterBar == "Filtered: my-sessions · 4 hidden (3 blocking) · Clear")
        #expect(m.title == "Inbox 11 · 2 on clio" && m.blockingHeader == "BLOCKING 7" && m.restHeader == "THE REST 4")
        m.filter = nil
        #expect(m.filterBar == nil && m.blocking == model().blocking && m.rest == model().rest)
    }

    @Test func theIdleClockStartsWhenTheFilterIsSet() {
        let m = model()
        #expect(m.filter == nil && m.filterBar == nil)
        m.expireFilter(now: t0 + 10_000)
        #expect(m.filter == nil && m.orderedIDs.count == 11)
        m.touched(at: t0 - 1_000)
        m.filter = StreamFilter(kinds: [], host: "hera", group: nil, steward: nil, topic: nil, riskyOnly: false)
        m.expireFilter(now: t0 + 599)
        #expect(m.filter != nil)
        m.expireFilter(now: t0 + 600)
        #expect(m.filter == nil && m.filterBar == nil && m.orderedIDs.count == 11)
        m.filter = StreamFilter(kinds: [], host: "hera", group: nil, steward: nil, topic: nil, riskyOnly: false)
        m.touched(at: t0 + 500)
        m.expireFilter(now: t0 + 1_099)
        #expect(m.filter != nil)
        m.expireFilter(now: t0 + 1_100)
        #expect(m.filter == nil)
    }

    // MARK: Holding (§5.7; ruling on Task 16's I1: only arrivals are held)

    @Test func arrivalsInTheRestAloneReadNew() throws {
        let m = model()
        m.setHolding(true)
        let two = [try arrival("page:0123456789abcdef0123456789abcdef", as: newPage), try arrival("chat:48d63b54-1793914207", as: newChat)]
        update(m, Fixtures.streamBasicItems() + two)
        #expect(m.pill == "2 new ↑" && !m.displayedIDs.contains(newPage) && !m.displayedIDs.contains(newChat))
        update(m, Fixtures.streamBasicItems() + two + [try arrival("qna:2b3b5c56de32", as: "qna:0c0c0c0c0c0c")])
        #expect(m.pill == "1 new blocking ↑")
        m.setHolding(false)
        #expect(m.pill == nil && m.displayedIDs.contains(newPage) && m.displayedIDs.contains(newChat)
                && m.displayedIDs.contains("qna:0c0c0c0c0c0c"))
    }

    /// The pass and the pager take `orderedIDs`, so it holds nothing back: it is the order a model that never held would show.
    @Test func theTrueOrderHasTheHeldArrivalsInPlaceAndTheShownOrderLacksThem() throws {
        let m = model()
        m.setHolding(true)
        let arrivals = [try arrival("qna:2b3b5c56de32", as: "qna:0c0c0c0c0c0c"), try arrival("page:0123456789abcdef0123456789abcdef", as: newPage)]
        update(m, Fixtures.streamBasicItems() + arrivals)
        #expect(m.orderedIDs == model(Fixtures.streamBasicItems() + arrivals).orderedIDs && m.orderedIDs.first == "qna:0c0c0c0c0c0c")
        #expect(m.displayedIDs == model().orderedIDs && m.pill == "1 new blocking ↑")
        m.releaseHeld()
        #expect(m.displayedIDs == m.orderedIDs && m.pill == nil)
    }

    @Test func whileHoldingADepartureAndTheDevicesOwnMarksApplyAtOnceWithTheNewNumbers() throws {
        let m = model()
        m.setHolding(true)
        let fewer = Counts(unread: 9, blocking: 5, rest: 4, badge: 4, check: 0, unreachable: ["clio": 2])
        let marks = LocalState(sending: ["qna:4a5b6c7d8e9f"], queued: [], notSent: [.blocking: 2], opened: [])
        update(m, fixture(changing: "qna:2b3b5c56de32") { $0.stream = nil }, counts: fewer, local: marks)
        let left = model().orderedIDs.filter { $0 != "qna:2b3b5c56de32" && $0 != "qna:4a5b6c7d8e9f" }
        #expect(m.displayedIDs == left && m.orderedIDs == left && rows(m.blocking).first == "notSent:blocking:2" && m.pill == nil)
        // Only the row that left the stream departed; the device's own answer took the other away.
        #expect(m.departed == ["qna:2b3b5c56de32"])
        #expect(m.title == "Inbox 9 · 2 on clio" && m.blockingHeader == "BLOCKING 5" && m.restHeader == "THE REST 4")
    }

    /// F26: hera takes the item of a write of this device's out of the stream, `held`, while its hold lasts, a Mark read's as
    /// an answer's; an Undo gives it back. It is the device's own mark lifted, so its row comes back in place at once though the
    /// list holds, the mark lifted before the item came back or with it, and whether the list held when it left or not. An
    /// item that left with no mark of the device's on it, and comes back, is still an arrival.
    @Test func whileHoldingARowHeraHeldForTheDevicesOwnWriteComesBackAtOnce() throws {
        let notice = "page:0123456789abcdef0123456789abcdef", poll = "qna:2b3b5c56de32"
        let marked = LocalState(sending: [notice], queued: [], notSent: [:], opened: [])
        // Held, as hera gives it while the hold lasts (the re-review of slice D: an item settled out of the stream is let go).
        let held = fixture(changing: notice) {
            $0.stream = nil
            $0.state = .held
        }
        for holdingWhenItLeft in [false, true] {
            let m = model()
            m.setHolding(holdingWhenItLeft)
            update(m, Fixtures.streamBasicItems(), local: marked)
            update(m, held, local: marked)
            m.setHolding(true)
            update(m, held)
            update(m, fixture(changing: poll) { $0.stream = nil })
            update(m, Fixtures.streamBasicItems())
            #expect(m.displayedIDs == model().orderedIDs.filter { $0 != poll } && m.pill == "1 new blocking ↑",
                    "holding when it left: \(holdingWhenItLeft)")
        }
    }

    /// The re-review of slice D: once a write of this device's has applied, its mark lifted and its item settled out of the
    /// stream, a later return of the item, as a Mark read's after its hours, is an arrival while the list holds, not the
    /// device's own mark lifted. While its item is still `held` or `sending`, it is kept, as for an Undo.
    @Test func whileHoldingAnItemWhoseWriteAppliedComesBackAsAnArrival() throws {
        let notice = "page:0123456789abcdef0123456789abcdef"
        let marked = LocalState(sending: [notice], queued: [], notSent: [:], opened: [])
        let m = model()
        update(m, Fixtures.streamBasicItems())
        m.setHolding(true)
        update(m, fixture(changing: notice) { $0.stream = nil; $0.state = .held }, local: marked)
        update(m, fixture(changing: notice) { $0.stream = nil; $0.state = .held })
        #expect(m.awaitingReturn == [notice], "held: kept, its Undo may give it back")
        update(m, fixture(changing: notice) { $0.stream = nil; $0.state = .markedRead })
        #expect(m.awaitingReturn.isEmpty)
        update(m, Fixtures.streamBasicItems())
        #expect(m.displayedIDs == model().orderedIDs.filter { $0 != notice } && m.pill != nil)
        m.setHolding(false)
        #expect(m.displayedIDs == model().orderedIDs && m.pill == nil)
    }

    /// The re-review of slice E: the stream holds its arrivals while any holder holds, a finger in one window or another
    /// window's list scrolled away from its top; a holder that lets go releases nothing while another still holds, and the
    /// last to let go releases them.
    @Test func arrivalsAreHeldWhileAnyHolderHolds() throws {
        let m = model()
        update(m, fixture(changing: "qna:2b3b5c56de32") { $0.stream = nil })
        m.setHolding(true, by: "window A")
        m.setHolding(true, by: "window B")
        update(m, Fixtures.streamBasicItems())
        #expect(m.pill == "1 new blocking ↑")
        m.setHolding(false, by: "window B")
        #expect(m.pill == "1 new blocking ↑", "window A still holds")
        m.setHolding(false, by: "window B")
        #expect(m.pill == "1 new blocking ↑")
        m.setHolding(false, by: "window A")
        #expect(m.pill == nil && m.displayedIDs == model().orderedIDs)
    }

    /// A row the `sending` mark took away comes back in place at once when the mark is lifted (Undo, or a refusal): it never
    /// left the stream. An item that left the stream and comes back is an arrival, held like any other.
    @Test func whileHoldingALiftedSendingMarkReturnsItsRowAndAReturnToTheStreamIsHeld() throws {
        let m = model()
        m.setHolding(true)
        update(m, fixture(changing: "qna:2b3b5c56de32") { $0.stream = nil },
               local: LocalState(sending: ["qna:4a5b6c7d8e9f"], queued: [], notSent: [:], opened: []))
        update(m, Fixtures.streamBasicItems())
        #expect(m.displayedIDs == model().orderedIDs.filter { $0 != "qna:2b3b5c56de32" } && m.orderedIDs == model().orderedIDs)
        #expect(m.pill == "1 new blocking ↑" && m.departed.isEmpty)
        m.setHolding(false)
        #expect(m.displayedIDs == model().orderedIDs && m.pill == nil)
    }

    /// A change to an item shown is no arrival: its row shows the new version at once, in its own place.
    @Test func whileHoldingAChangedItemShowsItsNewVersionInItsOwnRow() throws {
        let m = model()
        m.setHolding(true)
        let changed = fixture(changing: "qna:9f3c0d1e2a4b") { $0.rev = 2; $0.ask = "Restart it now?" }
        update(m, changed + [try arrival("qna:2b3b5c56de32", as: "qna:0c0c0c0c0c0c")])
        let shown = m.blocking.compactMap { row -> Item? in
            if case .item(let item) = row, item.id == "qna:9f3c0d1e2a4b" { item } else { nil }
        }
        #expect(shown.map(\.rev) == [2] && shown.map(\.ask) == ["Restart it now?"])
        #expect(m.displayedIDs == model().orderedIDs && m.pill == "1 new blocking ↑" && m.departed.isEmpty)
    }

    /// `departed` names the rows shown when an update came whose items left the stream in it. A row the filter hides, a held
    /// arrival and a row the `sending` mark took away were not shown, so their leaving names nothing; each update names only
    /// its own.
    @Test func departedNamesOnlyTheShownRowsWhoseItemsLeftTheStreamInTheLastUpdate() throws {
        func without(_ ids: Set<String>) -> [Item] {
            Fixtures.streamBasicItems().filter { !ids.contains($0.id) }
        }
        let m = model()
        m.filter = StreamFilter(kinds: [], host: "andoria-08", group: nil, steward: nil, topic: nil, riskyOnly: false)
        // qna:7d0e4b1c9a2f is on hera, so the filter hides its row.
        update(m, without(["qna:7d0e4b1c9a2f", "qna:9f3c0d1e2a4b"]))
        #expect(m.departed == ["qna:9f3c0d1e2a4b"] && m.displayedIDs == ["qna:4a5b6c7d8e9f"])
        m.setHolding(true)
        let sending = LocalState(sending: ["qna:4a5b6c7d8e9f"], queued: [], notSent: [:], opened: [])
        let late = try arrival("qna:4a5b6c7d8e9f", as: "qna:0e0e0e0e0e0e")
        update(m, without(["qna:7d0e4b1c9a2f", "qna:9f3c0d1e2a4b"]) + [late], local: sending)
        #expect(m.departed.isEmpty && m.displayedIDs.isEmpty && m.pill == "1 new blocking ↑")
        // The answer is applied, and the arrival is closed elsewhere before John saw it.
        update(m, without(["qna:7d0e4b1c9a2f", "qna:9f3c0d1e2a4b", "qna:4a5b6c7d8e9f"]), local: sending)
        #expect(m.departed.isEmpty && m.pill == nil)
        m.filter = nil
        update(m, without(["qna:7d0e4b1c9a2f", "qna:9f3c0d1e2a4b", "qna:4a5b6c7d8e9f", "stq:nix-steward:nix-4"]))
        #expect(m.departed == ["stq:nix-steward:nix-4"] && !m.displayedIDs.contains("stq:nix-steward:nix-4"))
    }

    /// The screen reads every update's departures since the generation it last read: a second update before it reads, such
    /// as the outbox's flush makes when it marks an answer as sending, replaces `departed` and hides none of them from
    /// `departed(since:)`; a filter, which is no update, adds none (the ruling carried to Task 32, review 1 of Task 32; the
    /// read by generation, ruling on Task 32's departures, Task 35b, which this test pinned as `takeDeparted()` before it).
    @Test func twoUpdatesBeforeTheScreenReadsHideNoDeparture() throws {
        let m = model()
        let read = m.generation
        #expect(read == 1 && m.departed(since: read).isEmpty)
        let elsewhere = fixture(changing: "qna:9f3c0d1e2a4b") { $0.stream = nil }
        update(m, elsewhere)
        update(m, elsewhere, local: LocalState(sending: ["qna:2b3b5c56de32"], queued: [], notSent: [:], opened: []))
        #expect(m.departed.isEmpty && m.generation == 3)
        #expect(m.departed(since: read) == ["qna:9f3c0d1e2a4b"] && m.departed(since: m.generation).isEmpty)
        // The departures of two updates apart gather until the screen reads; a filter set between them adds none.
        let next = m.generation
        let fewer = elsewhere.filter { $0.id != "stq:nix-steward:nix-4" }
        update(m, fewer)
        m.filter = StreamFilter(kinds: [], host: "andoria-08", group: nil, steward: nil, topic: nil, riskyOnly: false)
        update(m, fewer.filter { $0.id != "qna:4a5b6c7d8e9f" })
        #expect(m.departed == ["qna:4a5b6c7d8e9f"])
        #expect(m.departed(since: next) == ["stq:nix-steward:nix-4", "qna:4a5b6c7d8e9f"])
        m.filter = nil
        #expect(m.departed(since: m.generation).isEmpty)
    }

    /// Two screens that draw the stream, as an iPad's two windows, each read one update's departures, whichever reads first:
    /// a read empties nothing (ruling on Task 32's departures, Task 35b).
    @Test func twoReadersEachSeeOneUpdatesDepartures() throws {
        let m = model()
        let first = m.generation, second = m.generation
        update(m, fixture(changing: "qna:9f3c0d1e2a4b") { $0.stream = nil })
        #expect(m.departed(since: first) == ["qna:9f3c0d1e2a4b"])
        #expect(m.departed(since: second) == ["qna:9f3c0d1e2a4b"])
        #expect(m.departed(since: first) == ["qna:9f3c0d1e2a4b"])
    }

    /// An item that leaves the stream and comes back before the screen reads has not left it, whether it shows again at once
    /// or waits behind the pill as an arrival.
    @Test func aDepartureThatComesBackBeforeTheScreenReadsIsNone() throws {
        let m = model()
        let read = m.generation
        let elsewhere = fixture(changing: "qna:9f3c0d1e2a4b") { $0.stream = nil }
        update(m, elsewhere)
        update(m, Fixtures.streamBasicItems())
        #expect(m.departed(since: read).isEmpty && m.displayedIDs.contains("qna:9f3c0d1e2a4b"))
        m.setHolding(true)
        update(m, elsewhere)
        update(m, Fixtures.streamBasicItems())
        #expect(m.departed(since: read).isEmpty && m.pill == "1 new blocking ↑" && !m.displayedIDs.contains("qna:9f3c0d1e2a4b"))
    }

    /// The rows' items are the stream's true order, which `orderedIDs` names: the newest update's under the filter, a held
    /// arrival among them, each group's items in its place (ruling on Task 32's rows, Task 35b).
    /// The rows' items in the stream's true order, pinned id by id, since `orderedIDs` is `rows`' own ids and comparing the
    /// two held whatever the order (ruling on Task 35b's tautology): the blocking run then the rest, each unreachable group's
    /// items last; a held arrival in its place though it is not displayed; and the filter's rows alone.
    @Test func theRowsItemsAreTheStreamsTrueOrder() throws {
        let m = model()
        let order = [
            "qna:2b3b5c56de32", "qna:7d0e4b1c9a2f", "qna:4a5b6c7d8e9f", "qna:9f3c0d1e2a4b", "stq:ingest-steward:ingest-2",
            "stq:nix-steward:nix-4", "qna:c1c2c3c4c5c6", "page:0123456789abcdef0123456789abcdef", "chat:48d63b54-1793914207",
            "page:fedcba9876543210fedcba9876543210", "page:00112233445566778899aabbccddeeff",
        ]
        #expect(m.rows.map(\.id) == order && m.orderedIDs == order)
        m.setHolding(true)
        let late = try arrival("qna:2b3b5c56de32", as: "qna:0c0c0c0c0c0c")
        update(m, Fixtures.streamBasicItems() + [late])
        #expect(m.rows.map(\.id) == ["qna:0c0c0c0c0c0c"] + order && m.displayedIDs == order)
        m.filter = StreamFilter(kinds: [], host: "andoria-08", group: nil, steward: nil, topic: nil, riskyOnly: false)
        #expect(m.rows.map(\.id) == ["qna:4a5b6c7d8e9f", "qna:9f3c0d1e2a4b"])
    }

    /// The keys' rows (ruling on Task 39's key target): J, K, O and Return pass over the items of an unreachable host's group
    /// drawn closed, whose rows do not show, and move through them once John opens it.
    @Test func theKeysPassOverAClosedUnreachableGroup() {
        let m = model()
        let clio = ["qna:c1c2c3c4c5c6", "page:00112233445566778899aabbccddeeff"]
        let open = Set(["unreachable-blocking-clio", "unreachable-rest-clio"])
        #expect(clio.allSatisfy(m.displayedIDs.contains))
        #expect(m.keyedIDs(openGroups: []) == m.displayedIDs.filter { !clio.contains($0) })
        #expect(m.keyedIDs(openGroups: open) == m.displayedIDs)
        #expect(m.keyedIDs(openGroups: ["unreachable-rest-clio"]) == m.displayedIDs.filter { $0 != "qna:c1c2c3c4c5c6" })
        // J from the last blocking row before clio's group: the rest's first row while the group is closed, clio's item once
        // it is open; K back from the rest's first row likewise.
        #expect(m.keyTarget(.next, from: "stq:nix-steward:nix-4", openGroups: []) == "page:0123456789abcdef0123456789abcdef")
        #expect(m.keyTarget(.next, from: "stq:nix-steward:nix-4", openGroups: open) == "qna:c1c2c3c4c5c6")
        #expect(
            m.keyTarget(.previous, from: "page:0123456789abcdef0123456789abcdef", openGroups: []) == "stq:nix-steward:nix-4")
        // With none shown, or one the keys pass over, O opens the first; K before the first and J after the last open nothing.
        #expect(m.keyTarget(.open, from: nil, openGroups: []) == "qna:2b3b5c56de32")
        #expect(m.keyTarget(.open, from: "qna:c1c2c3c4c5c6", openGroups: []) == "qna:2b3b5c56de32")
        #expect(m.keyTarget(.open, from: "qna:7d0e4b1c9a2f", openGroups: []) == "qna:7d0e4b1c9a2f")
        #expect(m.keyTarget(.previous, from: "qna:2b3b5c56de32", openGroups: []) == nil)
        #expect(m.keyTarget(.next, from: "page:fedcba9876543210fedcba9876543210", openGroups: []) == nil)
    }

    @Test func theNewestHeldUpdateIsTheOneShown() throws {
        let m = model()
        m.setHolding(true)
        update(m, Fixtures.streamBasicItems() + [try arrival("qna:2b3b5c56de32", as: "qna:0c0c0c0c0c0c")])
        #expect(m.pill == "1 new blocking ↑")
        let page = try arrival("page:0123456789abcdef0123456789abcdef", as: newPage)
        update(m, Fixtures.streamBasicItems() + [page])
        #expect(m.pill == "1 new ↑")
        update(m, Fixtures.streamBasicItems())
        #expect(m.pill == nil)
        update(m, Fixtures.streamBasicItems() + [page])
        m.releaseHeld()
        #expect(m.displayedIDs.contains(newPage) && !m.displayedIDs.contains("qna:0c0c0c0c0c0c") && m.pill == nil)
    }

    @Test func releasingShowsWhatIsHeldAndKeepsHolding() throws {
        let m = model()
        m.setHolding(true)
        update(m, Fixtures.streamBasicItems() + [try arrival("qna:2b3b5c56de32", as: "qna:0c0c0c0c0c0c")])
        m.releaseHeld()
        #expect(m.displayedIDs.contains("qna:0c0c0c0c0c0c") && m.pill == nil)
        let shown = m.displayedIDs
        update(m, Fixtures.streamBasicItems() + [try arrival("qna:2b3b5c56de32", as: "qna:0c0c0c0c0c0c"),
                                                 try arrival("qna:9f3c0d1e2a4b", as: "qna:0d0d0d0d0d0d")])
        #expect(m.pill == "1 new blocking ↑" && m.displayedIDs == shown)
        m.releaseHeld()
        m.releaseHeld()
        #expect(m.displayedIDs.contains("qna:0d0d0d0d0d0d") && m.pill == nil)
        // Arrivals that left before the next hold are gone: holding again and letting go shows the newest update.
        m.setHolding(false)
        update(m, Fixtures.streamBasicItems())
        m.setHolding(true)
        m.setHolding(false)
        #expect(m.displayedIDs == model().orderedIDs && m.pill == nil)
    }

    /// A filter set while holding narrows the rows shown and the true order alike; the bar counts the rows shown.
    @Test func aFilterWhileHoldingNarrowsTheShownRowsAndTheTrueOrder() throws {
        let m = model()
        m.setHolding(true)
        update(m, Fixtures.streamBasicItems() + [try arrival("qna:4a5b6c7d8e9f", as: "qna:0e0e0e0e0e0e")])
        m.filter = StreamFilter(kinds: [], host: "andoria-08", group: nil, steward: nil, topic: nil, riskyOnly: false)
        #expect(m.displayedIDs == ["qna:4a5b6c7d8e9f", "qna:9f3c0d1e2a4b"] && m.pill == "1 new blocking ↑")
        #expect(m.orderedIDs == ["qna:0e0e0e0e0e0e", "qna:4a5b6c7d8e9f", "qna:9f3c0d1e2a4b"])
        #expect(m.filterBar == "Filtered: andoria-08 · 9 hidden (5 blocking) · Clear")
        m.setHolding(false)
        #expect(m.displayedIDs == ["qna:0e0e0e0e0e0e", "qna:4a5b6c7d8e9f", "qna:9f3c0d1e2a4b"])
        #expect(m.filterBar == "Filtered: andoria-08 · 9 hidden (5 blocking) · Clear")
    }

    @Test func anArrivalOnAnUnreachableHostIsHeldAndJoinsItsGroup() throws {
        let m = model()
        m.setHolding(true)
        var late = try arrival("qna:c1c2c3c4c5c6", as: "qna:0f0f0f0f0f0f")
        late.since = try time("2026-11-07T21:30:00.000Z")
        update(m, Fixtures.streamBasicItems() + [late])
        #expect(m.pill == "1 new blocking ↑" && rows(m.blocking).last == "clio:qna:c1c2c3c4c5c6")
        #expect(m.orderedIDs.contains("qna:0f0f0f0f0f0f") && !m.displayedIDs.contains("qna:0f0f0f0f0f0f"))
        m.setHolding(false)
        #expect(rows(m.blocking).last == "clio:qna:c1c2c3c4c5c6,qna:0f0f0f0f0f0f")
    }
}
