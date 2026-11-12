import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// What the stream screen draws of the model's rows (§5.7; rulings carried to Task 32, review 1 of Task 32): a row kept where
/// it was while a finger is down, reading its stored item's reason, and none while no finger is down, at a filter change or
/// inside an unreachable host's group; two updates before one read; the kept rows' tickets; the identity of an item's row,
/// which a change of its digest moves on, and a move of its place while a finger is down; and the places, counted down both
/// runs.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20).
@MainActor @Suite struct DrawnStreamContractTests {
    let t0 = Date(timeIntervalSince1970: 1_794_090_005)
    /// The blocking run's rows, top first, then the rest's, each run's unreachable group last.
    let poll = "qna:2b3b5c56de32", positron = "qna:7d0e4b1c9a2f", yesno = "qna:4a5b6c7d8e9f", second = "qna:9f3c0d1e2a4b"
    let nix = "stq:nix-steward:nix-4", grouped = "qna:c1c2c3c4c5c6"
    let notice = "page:0123456789abcdef0123456789abcdef", groupedNotice = "page:00112233445566778899aabbccddeeff"

    func model(local: LocalState = LocalState()) -> StreamModel {
        let t0 = t0
        let m = StreamModel(now: { t0 })
        update(m, Fixtures.streamBasicItems(), local: local)
        return m
    }

    func update(_ m: StreamModel, _ items: [Item], local: LocalState = LocalState()) {
        m.update(items: items, counts: Fixtures.streamBasicCounts, health: Fixtures.streamBasicHealth, local: local)
    }

    /// The fixture's items with `change` made to each item whose id is among `ids`.
    func changing(_ ids: Set<String>, _ change: (inout Item) -> Void) -> [Item] {
        Fixtures.streamBasicItems().map { item in
            var item = item
            if ids.contains(item.id) { change(&item) }
            return item
        }
    }

    /// The fixture's items with those of `ids` out of the stream, as when they are resolved elsewhere.
    func leaving(_ ids: Set<String>) -> [Item] {
        changing(ids) { $0.stream = nil }
    }

    /// The store's snapshot of the item `id` once it has left the stream: no run, and the reason the gateway gives (C11).
    func resolved(_ id: String) -> Item? {
        guard var item = Fixtures.streamBasicItems().first(where: { $0.id == id }) else { return nil }
        item.stream = nil
        item.reason = Reason(code: "answered_in_pane", text: "Answered in the pane: B", at: WireTime(date: t0))
        return item
    }

    /// Notes the model's rows as the screen does after each change of them: the tickets of the rows it began keeping.
    @discardableResult
    func note(_ d: inout DrawnStream, _ m: StreamModel, fingerDown: Bool, stored: (String) -> Item? = { _ in nil }) -> [Int] {
        d.update(from: m, fingerDown: fingerDown, stored: stored)
    }

    /// The identity of each row drawn, down both runs.
    func ids(_ d: DrawnStream, _ m: StreamModel) -> [String] {
        (d.rows(.blocking, m.blocking) + d.rows(.rest, m.rest)).map(\.id)
    }

    /// The screen as it first draws the fixture.
    func drawn(_ m: StreamModel) -> DrawnStream {
        var d = DrawnStream()
        note(&d, m, fingerDown: false)
        return d
    }

    // MARK: Rows kept where they were (§5.7)

    @Test func theFirstDrawingIsTheModelsRowsEachItemsAtItsFirstGeneration() {
        let m = model()
        #expect(ids(drawn(m), m) == [
            "\(poll)#0", "\(positron)#0", "\(yesno)#0", "\(second)#0", "stq:ingest-steward:ingest-2#0", "\(nix)#0",
            "unreachable-blocking-clio", "\(notice)#0", "chat:48d63b54-1793914207#0", "page:fedcba9876543210fedcba9876543210#0",
            "unreachable-rest-clio",
        ])
        #expect(!drawn(m).isKeeping && drawn(m).key(of: grouped) == "\(grouped)#0")
    }

    /// The row takes its place again as a row kept, reading the stored item's reason, and nothing else moves, so no other row
    /// is drawn anew.
    @Test func aRowWhoseItemLeavesWhileAFingerIsDownStaysWhereItWasReadingItsReason() throws {
        let m = model()
        var d = drawn(m)
        let before = ids(d, m)
        update(m, leaving([yesno]))
        let tickets = note(&d, m, fingerDown: true, stored: resolved)
        #expect(tickets.count == 1 && d.isKeeping)
        #expect(ids(d, m) == before.map { $0 == "\(yesno)#0" ? "departing-\(yesno)" : $0 })
        let kept = try #require(d.rows(.blocking, m.blocking).first { $0.id == "departing-\(yesno)" })
        #expect(kept.content == .departing(try #require(resolved(yesno))))
        guard case .departing(let item) = kept.content else { return }
        #expect(item.reason?.text == "Answered in the pane: B")
    }

    /// A kept row with no stored item reads the item as it was last drawn.
    @Test func aRowKeptWithNoStoredItemReadsTheItemAsLastDrawn() throws {
        let m = model()
        var d = drawn(m)
        update(m, leaving([yesno]))
        note(&d, m, fingerDown: true)
        let kept = try #require(d.rows(.blocking, m.blocking).first { $0.id == "departing-\(yesno)" })
        #expect(kept.content == .departing(try #require(Fixtures.streamBasicItems().first { $0.id == yesno })))
    }

    @Test func aRowWhoseItemLeavesWithNoFingerDownGoesAtOnceAndTheRowsBelowMoveUpUnchanged() {
        let m = model()
        var d = drawn(m)
        let before = ids(d, m)
        update(m, leaving([yesno]))
        #expect(note(&d, m, fingerDown: false, stored: resolved).isEmpty && !d.isKeeping)
        #expect(ids(d, m) == before.filter { $0 != "\(yesno)#0" })
    }

    /// No one can answer an item on an unreachable host, so its row, inside the host's group, leaves at once.
    @Test func aRowInsideAnUnreachableHostsGroupLeavesAtOnce() {
        let m = model()
        var d = drawn(m)
        update(m, leaving([grouped]))
        #expect(note(&d, m, fingerDown: true, stored: resolved).isEmpty && !d.isKeeping)
        #expect(!ids(d, m).contains("unreachable-blocking-clio"))
    }

    /// A departure is the screen's once: a filter's change of the rows, which is no update, keeps nothing, finger down or not
    /// (review 1 of Task 32, on the `departed` that outlived its update).
    @Test func aFilterChangeKeepsNoRow() {
        let m = model()
        var d = drawn(m)
        update(m, leaving([yesno]))
        note(&d, m, fingerDown: false, stored: resolved)
        m.filter = StreamFilter(kinds: [], host: "andoria-08", group: nil, steward: nil, topic: nil, riskyOnly: false)
        #expect(note(&d, m, fingerDown: true, stored: resolved).isEmpty && !d.isKeeping)
        m.filter = nil
        #expect(note(&d, m, fingerDown: true, stored: resolved).isEmpty && !d.isKeeping)
    }

    /// Two updates before the screen reads: the second, the device's own `sending` mark, as the outbox's flush makes it,
    /// empties the model's `departed`, and the first update's row is kept all the same (the ruling carried to Task 32, review
    /// 1 of Task 32).
    @Test func twoUpdatesBeforeOneReadKeepTheFirstUpdatesRow() {
        let m = model()
        var d = drawn(m)
        update(m, leaving([yesno]))
        update(m, leaving([yesno]), local: LocalState(sending: [poll]))
        #expect(m.departed.isEmpty)
        #expect(note(&d, m, fingerDown: true, stored: resolved).count == 1)
        #expect(d.rows(.blocking, m.blocking).map(\.id).contains("departing-\(yesno)"))
    }

    /// A kept row goes at its ticket's expiry, or at once when its item is shown again; an earlier ticket of the same item
    /// takes no later row with it.
    @Test func aKeptRowGoesAtItsTicketsExpiryOrWhenItsItemComesBack() {
        #expect(DrawnStream.keptFor == .seconds(2))
        let m = model()
        var d = drawn(m)
        update(m, leaving([yesno]))
        let first = note(&d, m, fingerDown: true, stored: resolved)
        update(m, Fixtures.streamBasicItems())
        note(&d, m, fingerDown: true, stored: resolved)
        #expect(!d.isKeeping && ids(d, m).contains("\(yesno)#0"))
        update(m, leaving([yesno]))
        let second = note(&d, m, fingerDown: true, stored: resolved)
        #expect(first.count == 1 && second.count == 1 && first != second)
        for ticket in first {
            d.expire(ticket, fingerDown: true)
        }
        #expect(d.isKeeping && ids(d, m).contains("departing-\(yesno)"))
        let before = ids(d, m)
        for ticket in second {
            d.expire(ticket, fingerDown: false)
        }
        #expect(!d.isKeeping && ids(d, m) == before.filter { $0 != "departing-\(yesno)" })
        for ticket in second {
            d.expire(ticket, fingerDown: false)
        }
        #expect(ids(d, m) == before.filter { $0 != "departing-\(yesno)" })
    }

    /// A kept row's expiry that comes after an update and before the screen takes it notes the rows as last drawn, never as
    /// the model now holds them: the row that update took away keeps its place, and is kept reading its reason (ruling on Task
    /// 32's kept rows, Task 35b).
    @Test func anExpiryBeforeTheScreenTakesAnUpdateLeavesThatUpdatesRowItsPlaceAndReason() throws {
        let m = model()
        var d = drawn(m)
        update(m, leaving([yesno]))
        let first = note(&d, m, fingerDown: true, stored: resolved)
        update(m, leaving([yesno, second]))
        for ticket in first {
            d.expire(ticket, fingerDown: true)
        }
        #expect(note(&d, m, fingerDown: true, stored: resolved).count == 1)
        let kept = try #require(d.rows(.blocking, m.blocking).first { $0.id == "departing-\(second)" })
        guard case .departing(let item) = kept.content else { Issue.record("\(kept.content)"); return }
        #expect(item.reason?.text == "Answered in the pane: B" && !ids(d, m).contains("departing-\(yesno)"))
    }

    /// Each screen reads the model's departures by itself, as each of an iPad's windows does: both keep the row (ruling on Task
    /// 32's departures, Task 35b).
    @Test func twoScreensEachKeepTheRowOfOneDeparture() {
        let m = model()
        var one = drawn(m), other = drawn(m)
        update(m, leaving([yesno]))
        #expect(note(&one, m, fingerDown: true, stored: resolved).count == 1)
        #expect(note(&other, m, fingerDown: true, stored: resolved).count == 1)
        #expect(ids(one, m).contains("departing-\(yesno)") && ids(other, m).contains("departing-\(yesno)"))
    }

    // MARK: Rows drawn anew (rulings carried to Task 32)

    /// A change of an item's digest draws its row anew, finger down or not, inside a group too; a change that leaves the
    /// digest as it is, a mark of the device's own among them, does not.
    @Test func aChangedItemIsDrawnAnewFingerDownOrNot() {
        let m = model()
        var d = drawn(m)
        update(m, changing([yesno, grouped]) { $0.rev = 2; $0.displayDigest = String(repeating: "a", count: 64) })
        note(&d, m, fingerDown: false)
        #expect(d.key(of: yesno) == "\(yesno)#1" && d.key(of: grouped) == "\(grouped)#1" && d.key(of: second) == "\(second)#0")
        update(m, changing([yesno]) { $0.rev = 3; $0.displayDigest = String(repeating: "b", count: 64) })
        note(&d, m, fingerDown: true)
        #expect(d.key(of: yesno) == "\(yesno)#2")
        update(m, changing([yesno]) { $0.rev = 4; $0.displayDigest = String(repeating: "b", count: 64) },
               local: LocalState(queued: [yesno], opened: [yesno]))
        note(&d, m, fingerDown: true)
        #expect(d.key(of: yesno) == "\(yesno)#2" && d.key(of: second) == "\(second)#0")
    }

    /// A row that moves to another place is drawn anew while a finger is down, and only then: John's own answer takes the
    /// top row away with no finger down, and when it comes back under a finger, every row below it has moved a place, in both
    /// runs and inside the groups.
    @Test func aRowThatMovesIsDrawnAnewOnlyWhileAFingerIsDown() {
        let m = model()
        var d = drawn(m)
        let before = ids(d, m)
        update(m, Fixtures.streamBasicItems(), local: LocalState(sending: [poll]))
        note(&d, m, fingerDown: false)
        #expect(ids(d, m) == before.filter { $0 != "\(poll)#0" })
        update(m, Fixtures.streamBasicItems())
        note(&d, m, fingerDown: true)
        #expect(d.key(of: poll) == "\(poll)#0" && d.key(of: positron) == "\(positron)#1" && d.key(of: grouped) == "\(grouped)#1")
        #expect(d.key(of: notice) == "\(notice)#1" && d.key(of: groupedNotice) == "\(groupedNotice)#1")
    }

    // MARK: Places

    /// Places run down both runs: each item's row, each item of a group in turn, and the outbox's row and each kept row as
    /// one. The rows on screen are given top first, a kept row's item among them no more.
    @Test func placesCountDownBothRunsWithGroupsTheOutboxAndKeptRows() {
        let outbox = LocalState(notSent: [.rest: 1])
        let m = model(local: outbox)
        var d = drawn(m)
        #expect(d.place(of: poll) == 0 && d.place(of: nix) == 5 && d.place(of: grouped) == 6)
        #expect(d.place(of: notice) == 8 && d.place(of: groupedNotice) == 11)
        update(m, leaving([yesno]), local: outbox)
        note(&d, m, fingerDown: true, stored: resolved)
        #expect(d.place(of: yesno) == nil && d.place(of: second) == 3 && d.place(of: groupedNotice) == 11)
        #expect(d.key(of: second) == "\(second)#0")
        #expect(d.onScreen([groupedNotice, grouped, poll, yesno, "qna:000000000000"]).map(\.id) == [poll, grouped, groupedNotice])
    }
}
