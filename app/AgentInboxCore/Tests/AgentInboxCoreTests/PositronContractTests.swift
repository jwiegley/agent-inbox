import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// What `PositronTests` leaves open about Positron text in memory (C1.6, C3.2, CC-24, §13.13): every kind of item the cache
/// passes over, a copy kept whole, a reply that comes back after a newer one, a row's copy beside a whole copy of the same
/// `rev`, purging and filling again, a reply to a fetch begun before a purge; which visible rows a fetch names and in what
/// order, the 50-id limit at its edges, the pace at its edges and under a clock set back; the copy a row shows at each `rev`;
/// and the whole path from hera's two item calls to a row and a digest.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20). An
/// `await` stands only at the left of an expectation: the right of `&&` is an autoclosure that cannot suspend.
@Suite struct PositronContractTests {
    let t = Date(timeIntervalSince1970: 1_794_090_005)
    let zone: TimeZone
    /// `stream-basic.json`'s Positron poll, its text set withheld, and its answered poll out of the stream.
    let positronPoll: Item
    let answered: Item

    /// Ruling on Task 26's fixture lookups (Task 30b): each test reads the zone and the fixture items through `try #require`,
    /// which fails that test alone, where `!` stopped the whole run.
    init() throws {
        zone = try #require(TimeZone(identifier: "America/Los_Angeles"))
        positronPoll = try #require(Fixtures.streamBasicItems().first { $0.id == "qna:7d0e4b1c9a2f" })
        answered = try #require(Fixtures.streamBasicItems().first { $0.id == "qna:e1e2e3e4e5e6" })
    }

    // MARK: Helpers

    /// A Positron poll as a sync serves it, its text set withheld (C1.6): `stream-basic.json`'s, under an id of its own that
    /// ends in `n` (12 hex), at `rev`.
    func withheld(_ n: Int, rev: Int = 1) -> Item {
        var item = positronPoll
        item.id = "qna:" + String(format: "%012x", n)
        item.rev = rev
        return item
    }

    /// The same poll as `GET /v1/items?ids=` returns it (C3.2): not withheld, with `positron-text.json`'s title and options,
    /// saying `ask`, and no context.
    func fetched(_ n: Int, rev: Int = 1, ask: String = "Retry the shard on gpu-7?") -> Item {
        var item = withheld(n, rev: rev)
        item.withheld = false
        item.asker.title = "pos-train"
        item.ask = ask
        item.options = [
            ItemOption(key: "1", label: "Retry", description: nil, recommended: true, enabled: true, disabledReason: nil),
            ItemOption(key: "2", label: "Skip", description: nil, recommended: false, enabled: true, disabledReason: nil),
        ]
        return item
    }

    /// `ares-pipeline`'s routine poll: a personal item, whose text hera never withholds (C1.6).
    var personal: Item {
        Fixtures.streamBasicItems()[0]
    }

    /// The row of `item` (Task 17), with no marks of the device's own.
    func row(_ item: Item) -> RowPresentation {
        RowPresentation.make(item: item, local: LocalState(), now: t, timeZone: zone)
    }

    // MARK: The cache

    /// Only a Positron item that came with its text is kept, and it is kept whole, its context included. A Positron item's
    /// withheld snapshot, a personal item and a personal item that retention cut to its withheld form are passed over.
    @Test func theCacheKeepsOnlyPositronCopiesThatCameWithTheirText() async {
        let cache = PositronTextCache()
        var whole = fetched(1)
        whole.context = "Shard 12 failed twice."
        let passedOver = [withheld(2), personal, answered.withheldForm()]
        await cache.store(passedOver + [whole], epoch: cache.epoch)
        #expect(await cache.count == 1)
        #expect(await cache.item(whole.id) == whole)
        for item in passedOver {
            #expect(await cache.item(item.id) == nil, "\(item.id)")
        }
        #expect(await cache.item("qna:ffffffffffff") == nil)
    }

    /// A copy takes the place of the one held of its item unless that one has a higher `rev`: a reply that comes back after a
    /// newer one leaves the newer, within one call too. At the same `rev` a whole copy takes the place of a row's copy, and a
    /// row's copy, which has no context, leaves a whole copy in place.
    @Test func aCopyGivesWayOnlyToOneOfAtLeastItsRev() async {
        let cache = PositronTextCache()
        let id = "qna:000000000001"
        await cache.store([fetched(1, rev: 2, ask: "second")], epoch: cache.epoch)
        await cache.store([fetched(1, rev: 1, ask: "first")], epoch: cache.epoch)
        #expect(await cache.item(id)?.ask == "second")
        await cache.store([fetched(1, rev: 3, ask: "third")], epoch: cache.epoch)
        #expect(await cache.item(id)?.ask == "third")
        var whole = fetched(1, rev: 3, ask: "third")
        whole.context = "Shard 12 failed twice."
        await cache.store([whole], epoch: cache.epoch)
        #expect(await cache.item(id) == whole)
        await cache.store([fetched(1, rev: 3, ask: "third")], epoch: cache.epoch)
        #expect(await cache.item(id) == whole)
        await cache.store([fetched(1, rev: 5, ask: "fifth"), fetched(1, rev: 4, ask: "fourth")], epoch: cache.epoch)
        #expect(await cache.item(id)?.ask == "fifth")
        #expect(await cache.count == 1)
    }

    /// The context comes only with `GET /v1/items/{id}`, and every change to an item, its context included, raises its `rev`
    /// (C1.1, C3.2). So a row's copy from `GET /v1/items?ids=` of the same `rev` is the same item without its context: it
    /// leaves a whole copy in place whichever reply comes back last, within one call too, and the item screen keeps the
    /// context it fetched. A row's copy of a higher `rev` takes the whole copy's place, since the item and its context may have
    /// changed, until the item is fetched whole again.
    @Test func aRowsCopyLeavesTheContextOfAWholeCopyOfTheSameRev() async {
        let id = "qna:000000000001"
        var whole = fetched(1, rev: 3)
        whole.context = "Shard 12 failed twice."
        let rowCopy = fetched(1, rev: 3)
        let cache = PositronTextCache()
        await cache.store([whole], epoch: cache.epoch)
        await cache.store([rowCopy], epoch: cache.epoch)
        #expect(await cache.item(id) == whole)
        let held = await cache.item(id)
        #expect(PositronMerge.display(withheld(1, rev: 3), cached: held).context == "Shard 12 failed twice.")
        for order in [[whole, rowCopy], [rowCopy, whole]] {
            let fresh = PositronTextCache()
            await fresh.store(order, epoch: fresh.epoch)
            #expect(await fresh.item(id) == whole, "\(order.map { $0.context ?? "no context" })")
        }

        let changed = fetched(1, rev: 4, ask: "Retry the shard on gpu-8?")
        await cache.store([changed], epoch: cache.epoch)
        #expect(await cache.item(id) == changed)
        var changedWhole = changed
        changedWhole.context = "Shard 12 failed three times."
        await cache.store([changedWhole, changed, whole], epoch: cache.epoch)
        #expect(await cache.item(id) == changedWhole)
        #expect(await cache.count == 1)
    }

    /// `purge` drops every copy, an empty cache too, and the cache fills again after it, as when the app comes back to the
    /// foreground. Storing nothing changes nothing.
    @Test func purgingDropsEveryCopyAndTheCacheFillsAgain() async {
        let cache = PositronTextCache()
        await cache.purge()
        #expect(await cache.count == 0)
        await cache.store((1...3).map { fetched($0) }, epoch: cache.epoch)
        await cache.store([], epoch: cache.epoch)
        #expect(await cache.count == 3)
        await cache.purge()
        #expect(await cache.count == 0)
        for n in 1...3 {
            #expect(await cache.item(fetched(n).id) == nil, "\(n)")
        }
        await cache.store([fetched(2)], epoch: cache.epoch)
        #expect(await cache.count == 1)
        #expect(await cache.item("qna:000000000002") == fetched(2))
    }

    /// Each purge begins a new epoch, and a fetch begun in an earlier one stores nothing: a reply that comes back after the
    /// app left the foreground puts no text back in memory (ruling on Task 26's replies after the purge, Task 30b). The copy of
    /// a fetch begun since is kept, and a purge with nothing held still begins an epoch.
    @Test func aCopyFromAFetchBegunBeforeAPurgeIsDropped() async {
        let cache = PositronTextCache()
        let first = await cache.epoch
        await cache.purge()
        let second = await cache.epoch
        #expect(second != first)
        await cache.store([fetched(1)], epoch: first)
        #expect(await cache.count == 0)
        #expect(await cache.item(fetched(1).id) == nil)
        await cache.store([fetched(1)], epoch: second)
        #expect(await cache.count == 1)
        let held = await cache.epoch
        await cache.purge()
        await cache.store([fetched(2)], epoch: held)
        #expect(await cache.count == 0)
        await cache.store([fetched(2)], epoch: cache.epoch)
        #expect(await cache.item(fetched(2).id) == fetched(2))
    }

    // MARK: The fetch for the rows on screen

    /// A fetch names the visible Positron items whose text is withheld and that are not loaded, in the rows' order: never a
    /// personal item, one that retention cut to its withheld form, a Positron item shown from memory, or one whose text is
    /// loaded or on its way. The fetch's state crosses actors (`Sendable`).
    @Test func aFetchNamesTheVisiblePositronItemsStillWithheld() {
        var f = VisibleFetch()
        let visible = [personal, withheld(4), fetched(1), answered.withheldForm(), withheld(3), withheld(2)]
        #expect(f.due(visible: visible, loaded: ["qna:000000000003"], now: t) == ["qna:000000000004", "qna:000000000002"])
        // The fetch's state crosses actors: this holds by compiling, without `@testable` (M52).
        let _: any Sendable = f
    }

    /// The first fetch is never held back, whatever the clock says.
    @Test func theFirstFetchGoesAtOnce() {
        for now in [t, Date(timeIntervalSince1970: 0), Date.distantPast, Date.distantFuture] {
            var f = VisibleFetch()
            #expect(f.due(visible: [withheld(1)], loaded: [], now: now) == ["qna:000000000001"], "\(now)")
        }
    }

    /// One fetch names at most 50 ids (CC-24), the first 50 in the rows' order; the rest go 2 s later (M9: this said a second).
    @Test func aFetchNamesAtMostFiftyIds() {
        for (shown, named) in [(1, 1), (49, 49), (50, 50), (51, 50), (120, 50)] {
            var f = VisibleFetch()
            let visible = (1...shown).map { withheld($0) }
            #expect(f.due(visible: visible, loaded: [], now: t) == visible.prefix(named).map(\.id), "\(shown) rows")
        }
        var f = VisibleFetch()
        let visible = (1...51).map { withheld($0) }
        #expect(f.due(visible: visible, loaded: [], now: t)?.count == 50)
        #expect(f.due(visible: visible, loaded: Set(visible.prefix(50).map(\.id)), now: t + 2) == ["qna:000000000033"])
    }

    /// M9 (amended: this was once a second, which outran hera's 30 a minute shared by the three item reads, C3.2): the rows
    /// fetch at most once every 2 s, whatever they show: a call within 2 s of the last fetch gives `nil` and does not move
    /// the pace, and the fetch 2 s on starts the next.
    @Test func theRowsFetchAtMostOnceEveryTwoSeconds() {
        var f = VisibleFetch()
        #expect(f.due(visible: [withheld(1)], loaded: [], now: t) == ["qna:000000000001"])
        #expect(f.due(visible: [withheld(2)], loaded: [], now: t + 1) == nil)
        #expect(f.due(visible: [withheld(2)], loaded: [], now: t + 1.999) == nil)
        #expect(f.due(visible: [withheld(2)], loaded: [], now: t + 2) == ["qna:000000000002"])
        #expect(f.due(visible: [withheld(3)], loaded: [], now: t + 3) == nil)
        #expect(f.due(visible: [withheld(3)], loaded: [], now: t + 4) == ["qna:000000000003"])
    }

    /// M9: a fetch hera refused with 429 holds the rows' next fetch for its `retry_after_s`, measured either way as the pace
    /// is; any other failure leaves only the pace.
    @Test func aRateLimitedFetchWaitsItsRetryAfter() throws {
        func refusal(_ status: Int, retryAfter: String) throws -> GatewayError {
            let json = #"{"error": {"code": "rate_limited", "reason": "Too many requests: wait 7 s.", "args": {}, "retry_after_s": \#(retryAfter)}}"#
            return .refused(status: status, body: try WireCoding.decoder.decode(GatewayErrorBody.self, from: Data(json.utf8)))
        }
        var f = PositronRowFetch()
        let firstDue = f.due([withheld(1)], copies: [:], now: t)
        let first = try #require(firstDue)
        f.failed(first, error: try refusal(429, retryAfter: "7"), now: t + 0.5)
        #expect(f.due([withheld(1)], copies: [:], now: t + 2) == nil)
        #expect(f.due([withheld(1)], copies: [:], now: t + 7.4) == nil)
        let secondDue = f.due([withheld(1)], copies: [:], now: t + 7.5)
        let second = try #require(secondDue)
        #expect(second.ids == ["qna:000000000001"])
        f.failed(second, error: GatewayError.transport(.lost), now: t + 8)
        #expect(f.due([withheld(1)], copies: [:], now: t + 9.5)?.ids == ["qna:000000000001"])
    }

    /// A call with nothing to fetch gives `nil` and starts no second, so rows that come on screen just after it fetch at once.
    @Test func nothingToFetchStartsNoSecond() {
        var f = VisibleFetch()
        #expect(f.due(visible: [personal, fetched(1)], loaded: [], now: t) == nil)
        #expect(f.due(visible: [withheld(2)], loaded: ["qna:000000000002"], now: t + 0.1) == nil)
        #expect(f.due(visible: [], loaded: [], now: t + 0.2) == nil)
        #expect(f.due(visible: [withheld(2)], loaded: [], now: t + 0.3) == ["qna:000000000002"])
    }

    /// The pace is measured either way (M9: 2 s, where it was a second). A clock set back by 2 s or more lets the next fetch
    /// go at once, so a clock set back an hour does not stop the rows' text for an hour; one set back by less holds it until
    /// the clock is 2 s past the last fetch.
    @Test func aClockSetBackHoldsTheFetchesForUnderFourSeconds() {
        var f = VisibleFetch()
        #expect(f.due(visible: [withheld(1)], loaded: [], now: t) == ["qna:000000000001"])
        #expect(f.due(visible: [withheld(2)], loaded: [], now: t - 1) == nil)
        #expect(f.due(visible: [withheld(2)], loaded: [], now: t + 1.9) == nil)
        #expect(f.due(visible: [withheld(2)], loaded: [], now: t - 2) == ["qna:000000000002"])
        #expect(f.due(visible: [withheld(3)], loaded: [], now: t - 3600) == ["qna:000000000003"])
        #expect(f.due(visible: [withheld(4)], loaded: [], now: t - 3599) == nil)
        #expect(f.due(visible: [withheld(4)], loaded: [], now: t - 3598) == ["qna:000000000004"])
    }

    // MARK: The stream rows' fetches (rulings carried to Task 32)

    /// An item is on screen until the last of its rows has gone: a row drawn anew under its next identity can come on screen
    /// before the row it replaces goes, or after (review 1 of Task 32). A row that goes without having come changes nothing.
    @Test func anItemIsOnScreenUntilTheLastOfItsRowsHasGone() {
        var f = PositronRowFetch()
        f.appeared("qna:000000000001")
        f.appeared("qna:000000000001")
        f.disappeared("qna:000000000001")
        #expect(f.visible == ["qna:000000000001"])
        f.disappeared("qna:000000000001")
        f.disappeared("qna:000000000001")
        #expect(f.visible.isEmpty)
        f.disappeared("qna:000000000002")
        f.appeared("qna:000000000001")
        f.appeared("qna:000000000002")
        #expect(f.visible == ["qna:000000000001", "qna:000000000002"])
    }

    /// A fetch names the rows' withheld Positron items, top first, as the rows show them: none while no row shows one
    /// withheld, nor one whose copy is current at its stored `rev`; and an id whose fetch is on its way is not named again
    /// until a failure, or a reply, takes that fetch.
    @Test func aFetchNamesTheRowsWithheldItemsTopFirstAndOnce() throws {
        var f = PositronRowFetch()
        let current = ["qna:000000000001": fetched(1)]
        #expect(f.due([personal, withheld(1)], copies: current, now: t) == nil)
        let requestDue = f.due([withheld(3), personal, withheld(1), withheld(2)], copies: current, now: t)
        let request = try #require(requestDue)
        #expect(request.ids == ["qna:000000000003", "qna:000000000002"] && f.isCurrent(request))
        #expect(request.revs == ["qna:000000000003": 1, "qna:000000000002": 1])
        // M9: the pace is 2 s (these steps were a second).
        #expect(f.due([withheld(3), withheld(2)], copies: [:], now: t + 2) == nil)
        #expect(f.due([withheld(3), withheld(2), withheld(4)], copies: [:], now: t + 2)?.ids == ["qna:000000000004"])
        f.failed(request)
        #expect(f.due([withheld(3), withheld(2)], copies: [:], now: t + 3) == nil, "the pace")
        #expect(f.due([withheld(3), withheld(2), withheld(4)], copies: [:], now: t + 4)?.ids == ["qna:000000000003", "qna:000000000002"])
    }

    /// A copy at least at the `rev` its id was asked for at is shown. An id the reply left out, or brought back older than
    /// that `rev`, is settled at it: not named again each second while it is on screen, until its stored `rev` moves on. The
    /// cache's holding an id never loads it.
    @Test func whatAReplyLeavesOutIsSettledAtItsRev() throws {
        var f = PositronRowFetch()
        let rows = [withheld(1), withheld(2, rev: 3), withheld(3)]
        let requestDue = f.due(rows, copies: [:], now: t)
        let request = try #require(requestDue)
        let copies = f.received(request, held: ["qna:000000000001": fetched(1), "qna:000000000002": fetched(2, rev: 2)])
        #expect(copies == ["qna:000000000001": fetched(1)])
        #expect(f.due(rows, copies: copies, now: t + 1) == nil)
        #expect(f.due(rows, copies: copies, now: t + 60) == nil)
        let movedDue = f.due([withheld(1, rev: 2), withheld(2, rev: 4), withheld(3)], copies: copies, now: t + 60)
        let moved = try #require(movedDue)
        #expect(moved.ids == ["qna:000000000001", "qna:000000000002"])
    }

    /// Nothing a fetch begun before the app left the front brings back is shown, and its failure frees nothing of a later
    /// fetch; once back, every id may be named again, those settled before among them. The rows on screen stay.
    @Test func aFetchBegunBeforeTheAppLeftTheFrontShowsNothing() throws {
        var f = PositronRowFetch()
        f.appeared("qna:000000000001")
        let settlingDue = f.due([withheld(2)], copies: [:], now: t)
        let settling = try #require(settlingDue)
        #expect(f.received(settling, held: [:]).isEmpty)
        // M9: the pace is 2 s (these steps were a second).
        let requestDue = f.due([withheld(1), withheld(2)], copies: [:], now: t + 2)
        let request = try #require(requestDue)
        #expect(request.ids == ["qna:000000000001"])
        f.forget()
        #expect(!f.isCurrent(request) && f.received(request, held: ["qna:000000000001": fetched(1)]).isEmpty)
        #expect(f.visible == ["qna:000000000001"])
        let laterDue = f.due([withheld(1), withheld(2)], copies: [:], now: t + 4)
        let later = try #require(laterDue)
        #expect(later.ids == ["qna:000000000001", "qna:000000000002"])
        f.failed(request)
        #expect(f.due([withheld(1), withheld(2)], copies: [:], now: t + 6) == nil)
        #expect(f.received(later, held: ["qna:000000000001": fetched(1)]) == ["qna:000000000001": fetched(1)])
    }

    // MARK: The copy a row shows

    /// A row shows the copy in memory while its `rev` is at least the stored snapshot's, a fetch ahead of the sync included.
    /// Otherwise, and with no copy, it shows the snapshot, which reads `Positron item` and takes no answer until the text is
    /// fetched afresh.
    @Test func aRowShowsTheCopyInMemoryOnlyWhileItIsCurrent() {
        let stored = withheld(1, rev: 3)
        #expect(PositronMerge.display(stored, cached: nil) == stored)
        #expect(PositronMerge.display(stored, cached: fetched(1, rev: 2)) == stored)
        #expect(PositronMerge.display(stored, cached: fetched(1, rev: 3)) == fetched(1, rev: 3))
        #expect(PositronMerge.display(stored, cached: fetched(1, rev: 4)) == fetched(1, rev: 4))
        let changed = PositronMerge.display(stored, cached: fetched(1, rev: 2))
        let current = PositronMerge.display(stored, cached: fetched(1, rev: 3))
        #expect(row(changed).title == "Positron item" && row(changed).line == nil)
        #expect(DisplayDigest.document(for: changed) == nil)
        #expect(row(current).title == "pos-train" && row(current).line == "Retry the shard on gpu-7?")
        #expect(DisplayDigest.document(for: current) != nil)
    }

    // MARK: From hera to the row

    /// The whole path on the fake gateway. The stream's one Positron row is fetched by itself, and the cache keeps its copy and
    /// nothing of the personal item hera returns beside it. The row then reads its text, and the digest computed from that copy
    /// is the snapshot's (C1.6), so the item can be answered. Opening it keeps its whole copy, context included, and so does a
    /// row batch of the same `rev` that comes back after it. A purge brings the row back to `Positron item`, and 2 s later (M9)
    /// the rows fetch it again.
    @Test func heraFillsTheCacheAndTheRowsReadTheirText() async throws {
        let clock = TestClock()
        let fake = FakeGateway(now: { clock.now })
        let client = GatewayClient(transport: fake, identity: TestIdentity(), journal: nil, now: { clock.now })
        let cache = PositronTextCache()
        var fetch = VisibleFetch()
        let rows = Fixtures.streamBasicItems().filter { $0.stream != nil }
        let stored = try #require(rows.first { $0.positron })

        let due = fetch.due(visible: rows, loaded: [], now: clock.now)
        let ids = try #require(due)
        #expect(ids == [stored.id])
        // Each fetch carries the cache's epoch from when it begins (ruling on Task 26's replies after the purge, Task 30b).
        let rowsBegan = await cache.epoch
        let page = try await client.call(.items(ids: ids + [personal.id]))
        #expect(page.items.count == 2)
        await cache.store(page.items.compactMap(\.value), epoch: rowsBegan)
        #expect(await cache.count == 1)
        let copy = await cache.item(stored.id)
        let shown = PositronMerge.display(stored, cached: copy)
        #expect(row(shown).title == "pos-train" && row(shown).line == "Retry the shard on gpu-7?")
        #expect(DisplayDigest.compute(for: shown) == stored.displayDigest)
        #expect(fetch.due(visible: rows.map { $0.id == stored.id ? shown : $0 }, loaded: [], now: clock.now + 1) == nil)

        let openingBegan = await cache.epoch
        let whole = try await client.call(.item(id: stored.id)).item
        await cache.store([whole], epoch: openingBegan)
        #expect(await cache.item(stored.id)?.context == "Shard 12 failed twice.")
        let lateBegan = await cache.epoch
        let late = try await client.call(.items(ids: ids))
        #expect(late.items.compactMap(\.value).map(\.rev) == [whole.rev])
        await cache.store(late.items.compactMap(\.value), epoch: lateBegan)
        #expect(await cache.item(stored.id) == whole)

        await cache.purge()
        let purged = await cache.item(stored.id)
        #expect(row(PositronMerge.display(stored, cached: purged)).title == "Positron item")
        clock.advance(2)
        #expect(fetch.due(visible: rows, loaded: [], now: clock.now) == [stored.id])
    }
}
