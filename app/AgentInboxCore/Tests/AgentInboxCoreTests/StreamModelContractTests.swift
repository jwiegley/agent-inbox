import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// The stream model's rules beyond `StreamModelTests`: the fixture as a sync serves it, the order and the groups, the numbers
/// that only `counts` gives, every part of a filter and its idle clock, and what holding keeps.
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

    // MARK: Holding

    @Test func arrivalsInTheRestAloneReadNew() throws {
        let m = model()
        m.setHolding(true)
        let two = [try arrival("page:0123456789abcdef0123456789abcdef", as: newPage), try arrival("chat:48d63b54-1793914207", as: newChat)]
        update(m, Fixtures.streamBasicItems() + two)
        #expect(m.pill == "2 new ↑" && !m.orderedIDs.contains(newPage))
        update(m, Fixtures.streamBasicItems() + two + [try arrival("qna:2b3b5c56de32", as: "qna:0c0c0c0c0c0c")])
        #expect(m.pill == "1 new blocking ↑")
        m.setHolding(false)
        #expect(m.pill == nil && m.orderedIDs.contains(newPage) && m.orderedIDs.contains(newChat) && m.orderedIDs.contains("qna:0c0c0c0c0c0c"))
    }

    @Test func holdingKeepsDeparturesAndNumbersUntilReleased() throws {
        let m = model()
        m.setHolding(true)
        let fewer = Counts(unread: 9, blocking: 5, rest: 4, badge: 4, check: 0, unreachable: ["clio": 2])
        let sending = LocalState(sending: ["qna:4a5b6c7d8e9f"], queued: [], notSent: [:], opened: [])
        update(m, fixture(changing: "qna:2b3b5c56de32") { $0.stream = nil }, counts: fewer, local: sending)
        #expect(m.pill == nil && m.orderedIDs == model().orderedIDs)
        #expect(m.title == "Inbox 11 · 2 on clio" && m.blockingHeader == "BLOCKING 7")
        m.setHolding(false)
        #expect(!m.orderedIDs.contains("qna:2b3b5c56de32") && !m.orderedIDs.contains("qna:4a5b6c7d8e9f") && m.orderedIDs.count == 9)
        #expect(m.title == "Inbox 9 · 2 on clio" && m.blockingHeader == "BLOCKING 5" && m.pill == nil)
        update(m, Fixtures.streamBasicItems())
        #expect(m.orderedIDs == model().orderedIDs && m.title == "Inbox 11 · 2 on clio")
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
        #expect(m.orderedIDs.contains(newPage) && !m.orderedIDs.contains("qna:0c0c0c0c0c0c") && m.pill == nil)
    }

    @Test func releasingShowsWhatIsHeldAndKeepsHolding() throws {
        let m = model()
        m.setHolding(true)
        update(m, Fixtures.streamBasicItems() + [try arrival("qna:2b3b5c56de32", as: "qna:0c0c0c0c0c0c")])
        m.releaseHeld()
        #expect(m.orderedIDs.contains("qna:0c0c0c0c0c0c") && m.pill == nil)
        let shown = m.orderedIDs
        update(m, Fixtures.streamBasicItems() + [try arrival("qna:2b3b5c56de32", as: "qna:0c0c0c0c0c0c"),
                                                 try arrival("qna:9f3c0d1e2a4b", as: "qna:0d0d0d0d0d0d")])
        #expect(m.pill == "1 new blocking ↑" && m.orderedIDs == shown)
        m.releaseHeld()
        m.releaseHeld()
        #expect(m.orderedIDs.contains("qna:0d0d0d0d0d0d") && m.pill == nil)
        // Once shown, a held update is gone: holding again and letting go shows the newest update, not it.
        m.setHolding(false)
        update(m, Fixtures.streamBasicItems())
        m.setHolding(true)
        m.setHolding(false)
        #expect(m.orderedIDs == model().orderedIDs && m.pill == nil)
    }

    @Test func aFilterWhileHoldingShowsTheHeldSnapshot() throws {
        let m = model()
        m.setHolding(true)
        update(m, Fixtures.streamBasicItems() + [try arrival("qna:4a5b6c7d8e9f", as: "qna:0e0e0e0e0e0e")])
        m.filter = StreamFilter(kinds: [], host: "andoria-08", group: nil, steward: nil, topic: nil, riskyOnly: false)
        #expect(m.orderedIDs == ["qna:4a5b6c7d8e9f", "qna:9f3c0d1e2a4b"] && m.pill == "1 new blocking ↑")
        #expect(m.filterBar == "Filtered: andoria-08 · 9 hidden (5 blocking) · Clear")
        m.setHolding(false)
        #expect(m.orderedIDs == ["qna:0e0e0e0e0e0e", "qna:4a5b6c7d8e9f", "qna:9f3c0d1e2a4b"])
        #expect(m.filterBar == "Filtered: andoria-08 · 9 hidden (5 blocking) · Clear")
    }

    @Test func anArrivalOnAnUnreachableHostIsHeldAndJoinsItsGroup() throws {
        let m = model()
        m.setHolding(true)
        var late = try arrival("qna:c1c2c3c4c5c6", as: "qna:0f0f0f0f0f0f")
        late.since = try time("2026-11-07T21:30:00.000Z")
        update(m, Fixtures.streamBasicItems() + [late])
        #expect(m.pill == "1 new blocking ↑" && rows(m.blocking).last == "clio:qna:c1c2c3c4c5c6")
        m.setHolding(false)
        #expect(rows(m.blocking).last == "clio:qna:c1c2c3c4c5c6,qna:0f0f0f0f0f0f")
    }
}
