import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// The item screen's pager (§5.7, §6.5, §6.6, §6.8, §6.10, §13.13, C1.6; review 1 of Task 33): the stream the pass walks,
/// without what is sending, queued or just answered on its screen; the item that comes next, the one drawn ahead of time and
/// the one before; the moves the stream calls for, back to an undone item and on from a pass that had ended when an item
/// comes back or arrives; the line the pass ends on and when it shows; and what the pager keeps of the items it draws: when
/// it loads one whole, which copy it shows, the version that holds the screen still until John takes the new one, and what
/// goes when the app leaves the front.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20).
@Suite struct ItemPagerContractTests {
    /// 2026-11-07T22:20:05Z, the clock the fixtures are read at; 14:20:05 in Los Angeles.
    let t0 = Date(timeIntervalSince1970: 1_794_090_005)
    let zone: TimeZone
    /// `stream-basic.json`'s items, its answered poll out of the stream among them.
    let items: [Item]

    /// The fixture's stream in its true order: the blocking run, clio's poll at its end, then the rest, clio's notice at its
    /// end (`theOrderTheseTestsWalkIsTheStreamModelsTrueOrder`).
    let poll = "qna:2b3b5c56de32", positron = "qna:7d0e4b1c9a2f", yesno = "qna:4a5b6c7d8e9f", permission = "qna:9f3c0d1e2a4b"
    let ingest = "stq:ingest-steward:ingest-2", nix = "stq:nix-steward:nix-4", clioPoll = "qna:c1c2c3c4c5c6"
    let notice = "page:0123456789abcdef0123456789abcdef", chat = "chat:48d63b54-1793914207"
    let pageChat = "page:fedcba9876543210fedcba9876543210", clioNotice = "page:00112233445566778899aabbccddeeff"
    /// The gateway's count of the fixture's items on unreachable hosts.
    let unreachable = ["clio": 2]

    /// Ruling on Task 26's fixture lookups (Task 30b): the zone is read through `try #require`, which fails a test alone.
    init() throws {
        zone = try #require(TimeZone(identifier: "America/Los_Angeles"))
        items = Fixtures.streamBasicItems()
    }

    var order: [String] {
        [poll, positron, yesno, permission, ingest, nix, clioPoll, notice, chat, pageChat, clioNotice]
    }

    /// The items John can act on, in order: all but clio's two.
    var reachable: [String] {
        order.filter { $0 != clioPoll && $0 != clioNotice }
    }

    // MARK: Helpers

    /// The fixture item `id`, with `change` made to it.
    func item(_ id: String, _ change: (inout Item) -> Void = { _ in }) throws -> Item {
        var item = try #require(items.first { $0.id == id })
        change(&item)
        return item
    }

    /// The walk of `pager` over the fixture, or over `order` and `items` where given.
    func walk(
        _ pager: ItemPager, order: [String]? = nil, items: [Item]? = nil, sending: Set<String> = [],
        queued: Set<String> = [], unreachable: [String: Int]? = nil
    ) -> ItemPager.Walk {
        pager.walk(
            order: order ?? self.order, items: items ?? self.items, sending: sending, queued: queued,
            unreachable: unreachable ?? self.unreachable)
    }

    /// The line `pager` ends its pass on over `walk`, the stored items read from the fixture.
    func endLine(_ pager: ItemPager, _ walk: ItemPager.Walk, lastHeard: Date?) -> String? {
        pager.endLine(in: walk, stored: { id in items.first { $0.id == id } }, lastHeard: lastHeard, timeZone: zone)
    }

    /// A pager whose pass has ended with every item John can act on skipped, one after the other with ∨.
    func skippedThrough() -> ItemPager {
        var pager = ItemPager(first: poll)
        for id in reachable {
            pager.show(id)
            pager.skip()
        }
        pager.show(nil)
        return pager
    }

    /// Compiles only for a type that is `Equatable` and `Sendable`.
    func isEquatableAndSendable<T: Equatable & Sendable>(_ type: T.Type) -> Bool {
        true
    }

    // MARK: The walk

    @MainActor @Test func theOrderTheseTestsWalkIsTheStreamModelsTrueOrder() {
        let t0 = t0
        let model = StreamModel(now: { t0 })
        model.update(
            items: items, counts: Fixtures.streamBasicCounts, health: Fixtures.streamBasicHealth, local: LocalState())
        #expect(model.orderedIDs == order)
        #expect(Fixtures.streamBasicCounts.unreachable == unreachable)
    }

    @Test func aPagerOpensOnTheItemJohnOpenedOnANewPass() {
        let pager = ItemPager(first: yesno)
        #expect(pager.current == yesno && pager.pass == Pass())
        #expect(pager == ItemPager(first: yesno) && pager != ItemPager(first: poll))
        #expect(isEquatableAndSendable(ItemPager.self) && isEquatableAndSendable(ItemCopies.self))
    }

    @Test func theWalkIsTheOrderWithoutWhatIsSendingOrQueuedAndWhatJohnJustAnsweredHere() {
        var pager = ItemPager(first: poll)
        let marked = walk(pager, sending: [positron], queued: [permission])
        #expect(marked.order == order.filter { $0 != positron && $0 != permission })
        #expect(marked.excluded == [positron, permission])
        #expect(marked.items.count == items.count && marked.items[poll]?.id == poll)
        #expect(marked.unreachable == unreachable)

        // An item John answers or marks read here stays out from the tap, before the flow marks it sending, until the flow
        // has made the write.
        pager.leave(yesno)
        let leaving = walk(pager, sending: [positron])
        #expect(leaving.order == order.filter { $0 != positron && $0 != yesno })
        #expect(leaving.excluded == [positron, yesno])
        pager.settled(yesno)
        #expect(walk(pager).order == order && walk(pager).excluded.isEmpty)
    }

    @Test func nextStartsFromTheTopAndTheItemAheadSkipsTheOneShownOnACopyOfThePass() {
        let top = ItemPager(first: poll)
        let w = walk(top)
        // With nothing set aside, the item the pass comes to is the top, the item shown itself: the one drawn ahead is found
        // with the item shown skipped, and the pass keeps no skip of it.
        #expect(top.next(in: w) == poll)
        #expect(top.ahead(in: w) == positron && top.slots(in: w) == [poll, positron])
        #expect(top.pass == Pass())

        // The pass starts from the top each time (§5.7), so an item opened further down has the top ahead of it.
        let lower = ItemPager(first: permission)
        #expect(lower.next(in: walk(lower)) == poll)
        #expect(lower.ahead(in: walk(lower)) == poll && lower.slots(in: walk(lower)) == [permission, poll])
    }

    @Test func theLastItemLeftIsDrawnAloneAndAPassThatEndedDrawsNone() {
        var pager = ItemPager(first: poll)
        for id in reachable.dropLast() {
            pager.show(id)
            pager.skip()
        }
        pager.show(pageChat)
        #expect(pager.ahead(in: walk(pager)) == nil && pager.slots(in: walk(pager)) == [pageChat])
        pager.skip()
        #expect(pager.next(in: walk(pager)) == nil)
        pager.show(nil)
        #expect(pager.ahead(in: walk(pager)) == nil && pager.slots(in: walk(pager)).isEmpty)
    }

    @Test func skippingThroughThePassVisitsEveryItemJohnCanActOnThenEndsOnTheLineThatAccountsForTheRest() {
        var pager = ItemPager(first: poll)
        var visited: [String] = []
        // At most one visit more than there are ids, so that a pass that never ends fails this test and does not hang it.
        while let id = pager.current, visited.count <= order.count {
            visited.append(id)
            pager.skip()
            pager.show(pager.next(in: walk(pager)))
        }
        #expect(visited == reachable)
        #expect(pager.pass.skipped == Set(reachable))
        let w = walk(pager)
        #expect(pager.hasEnded(in: w) && pager.due(in: w) == nil)
        #expect(endLine(pager, w, lastHeard: t0) == "End of stream · 2 on clio · 9 skipped")
    }

    @Test func theUnreachableHostsAreTheOnesTheGatewayCountsItemsOn() {
        let pager = skippedThrough()
        #expect(pager.next(in: walk(pager)) == nil)
        // A host counted at 0, or not counted, is not passed over.
        for counts in [["clio": 0], [:]] {
            #expect(pager.next(in: walk(pager, unreachable: counts)) == clioPoll, "\(counts)")
        }
    }

    @Test func anItemJohnAnsweredHereComesBackIntoTheWalkWhenHeraRefusesIt() throws {
        var pager = ItemPager(first: poll)
        pager.leave(poll)
        #expect(pager.next(in: walk(pager)) == positron)
        pager.show(positron)
        // The flow has made the write: hera holds it, and the item is sending.
        pager.settled(poll)
        #expect(walk(pager, sending: [poll]).order.first == positron)
        // hera refused it, and it is in the stream again, first: the pass comes to it next, but the pager does not move of
        // itself while it shows an item.
        #expect(walk(pager).order.first == poll && pager.next(in: walk(pager)) == poll)
        #expect(pager.due(in: walk(pager)) == nil)
    }

    @Test func previousTakesNoPassAndAfterTheEndIsTheLastItem() {
        let pager = ItemPager(first: yesno)
        #expect(pager.previous(in: walk(pager)) == positron && pager.pass == Pass())
        let top = ItemPager(first: poll)
        #expect(top.previous(in: walk(top)) == nil)

        var ended = ItemPager(first: poll)
        ended.show(nil)
        #expect(ended.previous(in: walk(ended)) == clioNotice)
        #expect(ended.previous(in: walk(ended, sending: [clioNotice])) == pageChat)
        #expect(ended.previous(in: walk(ended, order: [])) == nil)
    }

    // MARK: The moves the stream calls for

    /// Review 1 of Task 33, S1: an answer to the last item ends the pass, and hera's refusal brings the item back (§4.7, §6.5):
    /// the pager goes on to it, and no line claims the stream is clear.
    @Test func aPassThatEndedGoesOnToAnItemHeraRefusedAndReturned() {
        var pager = ItemPager(first: poll)
        pager.leave(poll)
        #expect(pager.next(in: walk(pager, order: [poll])) == nil)
        pager.show(nil)
        let clear = walk(pager, order: [poll])
        #expect(pager.hasEnded(in: clear) && pager.due(in: clear) == nil)
        #expect(endLine(pager, clear, lastHeard: t0) == "Stream clear · synced 14:20:05")

        // The flow has sent it, and it is sending: the pass stays ended.
        pager.settled(poll)
        #expect(pager.hasEnded(in: walk(pager, order: [poll], sending: [poll])))

        // hera refused it, and the stream has it again.
        let back = walk(pager, order: [poll])
        #expect(pager.due(in: back) == .on(poll))
        #expect(!pager.hasEnded(in: back) && endLine(pager, back, lastHeard: t0) == nil)
        pager.show(poll)
        #expect(pager.due(in: walk(pager, order: [poll])) == nil && pager.slots(in: walk(pager, order: [poll])) == [poll])
    }

    /// Review 1 of Task 33, S1: a blocking item that arrives after the pass has ended comes next (§5.7); one the pass would
    /// pass over leaves it ended, and its line accounts for it.
    @Test func aPassThatEndedGoesOnToAnArrivalItCanActOnAndToNothingElse() throws {
        let pager = skippedThrough()
        #expect(pager.hasEnded(in: walk(pager)))

        let arrival = try item(poll) { $0.id = "qna:0a0a0a0a0a0a" }
        let arrived = walk(pager, order: [arrival.id] + order, items: items + [arrival])
        #expect(pager.due(in: arrived) == .on(arrival.id))
        #expect(!pager.hasEnded(in: arrived) && endLine(pager, arrived, lastHeard: t0) == nil)

        // On a host the gateway counts unreachable, or a chat whose turn is the agent's: the pass stays ended.
        let onClio = try item(poll) {
            $0.id = "qna:0b0b0b0b0b0b"
            $0.asker.host = "clio"
        }
        let clio = walk(pager, order: [onClio.id] + order, items: items + [onClio], unreachable: ["clio": 3])
        #expect(pager.due(in: clio) == nil && pager.hasEnded(in: clio))
        #expect(endLine(pager, clio, lastHeard: t0) == "End of stream · 3 on clio · 9 skipped")
        let agents = try item(chat) {
            $0.id = "chat:0c0c0c0c-0000000000"
            $0.chat?.turn = .agent
        }
        let held = walk(pager, order: order + [agents.id], items: items + [agents])
        #expect(pager.due(in: held) == nil)
        #expect(endLine(pager, held, lastHeard: t0) == "End of stream · 1 chat waiting on an agent · 2 on clio · 9 skipped")

        // The agent gives the turn back: John can act on the chat, and the pager goes on to it.
        let turned = try item(chat) {
            $0.id = agents.id
            $0.chat?.turn = .john
        }
        #expect(pager.due(in: walk(pager, order: order + [turned.id], items: items + [turned])) == .on(turned.id))
    }

    @Test func anUndoneItemIsShownAgainOnceTheStreamHasIt() {
        var pager = ItemPager(first: poll)
        pager.leave(poll)
        pager.show(pager.next(in: walk(pager)))
        pager.settled(poll)
        #expect(pager.current == positron)

        // Undo is asked while hera holds the answer and the item is sending: nothing moves until the stream has it again.
        pager.returnTo(poll)
        #expect(pager.due(in: walk(pager, sending: [poll])) == nil)
        #expect(pager.due(in: walk(pager)) == .back(poll))
        pager.show(poll)
        #expect(pager.due(in: walk(pager)) == nil)
    }

    @Test func aMoveJohnMakesFirstEndsTheWaitForTheUndoneItem() {
        var pager = ItemPager(first: positron)
        pager.returnTo(poll)
        pager.skip()
        pager.show(yesno)
        #expect(pager.due(in: walk(pager)) == nil)

        // Undo of the item shown needs no move.
        var shown = ItemPager(first: poll)
        shown.returnTo(poll)
        #expect(shown.due(in: walk(shown)) == nil)
    }

    // MARK: The moves asked for (rulings on Task 33's moves, Task 35b)

    /// A move in the direction last drawn goes at once; one that turns it waits one update for the screens to be drawn with
    /// it, and a turn reversed within that update keeps the second move, the last John asked for.
    @Test func aTurnReversedWithinOneUpdateKeepsTheSecondMove() {
        var pager = ItemPager(first: positron)
        #expect(pager.go(to: yesno, forward: true, byJohn: true) == .now(yesno) && pager.forward)
        #expect(pager.go(to: poll, forward: false, byJohn: true) == .waits && !pager.forward)
        #expect(pager.go(to: yesno, forward: true, byJohn: true) == .waits && pager.forward)
        let waited = pager.takeWaiting()
        #expect(waited?.to == yesno && waited?.byJohn == true && pager.waiting == nil && pager.takeWaiting() == nil)
    }

    /// A move the stream calls for never takes the place of John's while his waits for its direction, and his ends the wait
    /// for the undone item as he asks for it, so that the stream's move back to it cannot follow his.
    @Test func aMoveTheStreamCallsForNeverTakesThePlaceOfOneJohnMade() throws {
        // The pass has ended; John goes back with ∧, which turns the direction and waits, and an item arrives meanwhile.
        var ended = skippedThrough()
        #expect(ended.go(to: reachable.last, forward: false, byJohn: true) == .waits)
        let arrival = try item(yesno) { $0.id = "qna:0a0a0a0a0a0a" }
        #expect(ended.due(in: walk(ended, order: [arrival.id] + order, items: items + [arrival])) == .on(arrival.id))
        #expect(ended.go(to: arrival.id, forward: true, byJohn: false) == .passedOver)
        #expect(ended.takeWaiting()?.to == reachable.last)

        // An undone item comes back while John's move waits: the stream no longer calls for the move back to it.
        var undone = ItemPager(first: positron)
        undone.returnTo(poll)
        #expect(undone.due(in: walk(undone)) == .back(poll))
        #expect(undone.go(to: yesno, forward: false, byJohn: true) == .waits)
        #expect(undone.due(in: walk(undone)) == nil && undone.takeWaiting()?.to == yesno)

        // A move of the stream's that waits is one John's takes the place of.
        var stream = ItemPager(first: positron)
        #expect(stream.go(to: poll, forward: false, byJohn: false) == .waits)
        #expect(stream.go(to: yesno, forward: true, byJohn: true) == .waits && stream.takeWaiting()?.to == yesno)
    }

    @Test func afterThePassEndedTheUndoneItemComesBeforeAnyOther() throws {
        // John skipped the top item and answered the last, and the pass ended.
        var pager = ItemPager(first: poll)
        pager.skip()
        pager.show(positron)
        pager.leave(positron)
        pager.show(pager.next(in: walk(pager, order: [poll, positron])))
        pager.settled(positron)
        #expect(pager.current == nil)

        // He undoes it, and an item arrives at the top as it comes back: the pager goes back to the undone item.
        pager.returnTo(positron)
        let arrival = try item(yesno) { $0.id = "qna:0a0a0a0a0a0a" }
        let both = walk(pager, order: [arrival.id, poll, positron], items: items + [arrival])
        #expect(pager.due(in: both) == .back(positron))
        pager.show(positron)
        #expect(pager.due(in: walk(pager, order: [arrival.id, poll, positron], items: items + [arrival])) == nil)
    }

    // MARK: The line the pass ends on

    @Test func theLineCountsTheQuestionsMarkedReadWhoseAskersStillWait() throws {
        var pager = skippedThrough()
        for id in [poll, notice, yesno] {
            pager.noteMarkedRead(id)
        }
        let stored: [String: Item] = [
            poll: try item(poll) { $0.state = .markedRead },
            // A notice marked read has no asker that waits.
            notice: try item(notice) { $0.state = .markedRead },
            // Answered in the pane since.
            yesno: try item(yesno) { $0.state = .answered },
        ]
        let left = walk(pager, order: [clioPoll, clioNotice])
        #expect(pager.endLine(in: left, stored: { stored[$0] }, lastHeard: t0, timeZone: zone)
                == "End of stream · 2 on clio · 1 marked read, still waiting")
        // The pass notes what John marked read whatever the store says; the line reads the store.
        #expect(pager.pass.markedRead == [poll, notice, yesno])
        #expect(pager.endLine(in: left, stored: { _ in nil }, lastHeard: t0, timeZone: zone) == "End of stream · 2 on clio")
    }

    @Test func theLineWaitsForHeraToHaveBeenHeardAndShowsOnlyOnceThePassHasEnded() throws {
        var pager = ItemPager(first: poll)
        #expect(endLine(pager, walk(pager), lastHeard: t0) == nil && !pager.hasEnded(in: walk(pager)))
        pager.show(nil)
        // Nothing in the stream and hera never heard: the stream is not known to be clear.
        let empty = walk(pager, order: [])
        #expect(pager.hasEnded(in: empty) && endLine(pager, empty, lastHeard: nil) == nil)
        #expect(endLine(pager, empty, lastHeard: t0) == "Stream clear · synced 14:20:05")
        let zurich = try #require(TimeZone(identifier: "Europe/Zurich"))
        #expect(pager.endLine(in: empty, stored: { _ in nil }, lastHeard: t0, timeZone: zurich)
                == "Stream clear · synced 23:20:05")
        // Something is left: the line needs no time.
        let left = walk(pager, order: [clioPoll, clioNotice])
        #expect(endLine(pager, left, lastHeard: nil) == "End of stream · 2 on clio")
    }

    // MARK: What the pager keeps of the items it draws

    /// The fixture's personal poll as `GET /v1/items/{id}` returns it, with its context, at `rev`.
    func wholePoll(rev: Int = 1) throws -> Item {
        try item(poll) {
            $0.context = "Two files changed: (1) the schema, (2) the loader."
            $0.rev = rev
        }
    }

    /// The fixture's Positron poll as `GET /v1/items/{id}` returns it, with its text set, at `rev`.
    func wholePositron(rev: Int = 1) throws -> Item {
        var copy = try item(positron).withText(from: "positron-text")
        copy.rev = rev
        return copy
    }

    @Test func anItemIsLoadedWholeUntilACopyComesWhileHeraIsHeard() throws {
        var copies = ItemCopies()
        let stored = try item(poll)
        #expect(copies.needsWhole(poll, stored: stored) && copies.shown(poll, stored: stored) == stored)

        // A copy that came while hera was not heard is shown, and loaded again once hera is.
        let offline = try wholePoll()
        copies.took(offline, for: poll, live: false)
        #expect(copies.needsWhole(poll, stored: stored) && copies.shown(poll, stored: stored) == offline)
        let live = try wholePoll()
        copies.took(live, for: poll, live: true)
        #expect(!copies.needsWhole(poll, stored: stored) && copies.shown(poll, stored: stored) == live)

        // A fetch that brought nothing leaves the copy held.
        copies.took(nil, for: poll, live: true)
        #expect(copies.shown(poll, stored: stored) == live)
    }

    @Test func aPositronCopyStillWithheldIsLoadedAgainUntilItsTextComes() throws {
        var copies = ItemCopies()
        let snapshot = try item(positron)
        #expect(snapshot.positron && snapshot.withheld)
        copies.took(snapshot, for: positron, live: true)
        #expect(copies.needsWhole(positron, stored: snapshot))
        let text = try wholePositron()
        copies.took(text, for: positron, live: true)
        #expect(!copies.needsWhole(positron, stored: snapshot) && copies.shown(positron, stored: snapshot) == text)
    }

    /// Rulings carried to Task 33: the screen gets its item from the whole fetch it made, and fetches again after a `rev`
    /// rise, since only that fetch brings the context and a Positron item's text for the new `rev`.
    @Test func aRevisionRiseLoadsTheItemAgainAndShowsTheNewerSnapshotMeanwhile() throws {
        var copies = ItemCopies()
        let text = try wholePositron(rev: 1)
        copies.took(text, for: positron, live: true)
        #expect(!copies.needsWhole(positron, stored: try item(positron)))

        let newer = try item(positron) { $0.rev = 2 }
        #expect(copies.needsWhole(positron, stored: newer))
        // The older copy's text is never shown for the newer item.
        #expect(copies.shown(positron, stored: newer) == newer)

        let current = try wholePositron(rev: 2)
        copies.took(current, for: positron, live: true)
        #expect(!copies.needsWhole(positron, stored: newer) && copies.shown(positron, stored: newer) == current)

        // A copy newer than the snapshot is shown, and so is the copy alone when the store holds none.
        let ahead = try wholePositron(rev: 3)
        copies.took(ahead, for: positron, live: true)
        #expect(copies.shown(positron, stored: newer) == ahead)
        #expect(copies.shown(positron, stored: nil) == ahead && !copies.needsWhole(positron, stored: nil))
        #expect(ItemCopies().shown(positron, stored: nil) == nil && ItemCopies().needsWhole(positron, stored: nil))
    }

    @Test func onlyTheCopiesOfTheItemsDrawnAreKept() throws {
        var copies = ItemCopies()
        copies.took(try wholePoll(), for: poll, live: true)
        copies.took(try wholePositron(), for: positron, live: false)
        copies.took(try item(yesno), for: yesno, live: true)
        copies.keep(only: [positron, yesno])
        #expect(copies.needsWhole(poll, stored: try item(poll)) && copies.shown(poll, stored: nil) == nil)
        // A copy kept stays as it came: one from while hera was not heard is still loaded again.
        #expect(copies.needsWhole(positron, stored: try item(positron)))
        #expect(!copies.needsWhole(yesno, stored: try item(yesno)))
    }

    /// Ruling on Task 34's copies (Task 35b): the versions shown go with the copies, so that an item drawn again, as a question
    /// pinned again, opens on the version it has then, never frozen on one John read before.
    @Test func theVersionsOfTheItemsNoLongerDrawnGoWithTheirCopies() throws {
        var copies = ItemCopies()
        let first = try item(poll), other = try item(yesno)
        copies.show(first)
        copies.show(other)
        copies.keep(only: [yesno])
        #expect(copies.version(of: poll) == nil && copies.version(of: yesno) == other)
        let changed = try item(poll) {
            $0.rev = 3
            $0.displayDigest = String(repeating: "0", count: 64)
        }
        copies.show(changed)
        #expect(copies.version(of: poll) == changed)
    }

    /// §6.8, CC-12: a version whose display digest differs freezes the screen on what John read, and the bar reads `Changed ·
    /// Show new version` until he takes the new one.
    @Test func theScreenKeepsTheVersionJohnReadUntilHeTakesTheNewOne() throws {
        var copies = ItemCopies()
        let first = try item(poll)
        #expect(copies.version(of: poll) == nil)
        copies.show(first)
        #expect(copies.version(of: poll) == first)

        // A later version with the same display digest, its context come, replaces it.
        let whole = try wholePoll(rev: 2)
        copies.show(whole)
        #expect(copies.version(of: poll) == whole)

        // One whose digest differs leaves the screen on what John read, however often it is shown.
        let changed = try item(poll) {
            $0.rev = 3
            $0.ask = "Write the migration for both files?"
            $0.displayDigest = String(repeating: "0", count: 64)
        }
        copies.show(changed)
        copies.show(changed)
        #expect(copies.version(of: poll) == whole)
        func bar(displaying digest: String?) -> AnswerBar {
            ItemScreen.make(item: changed, displayedDigest: digest, now: t0, timeZone: zone, size: .standard).bar
        }
        #expect(bar(displaying: copies.version(of: poll)?.displayDigest) == .changed)

        // Show new version takes it, and the answers come back.
        copies.takeNewVersion(changed)
        #expect(copies.version(of: poll) == changed)
        #expect(bar(displaying: copies.version(of: poll)?.displayDigest) != .changed)

        // Each item keeps its own version.
        let other = try item(yesno)
        copies.show(other)
        #expect(copies.version(of: yesno) == other && copies.version(of: poll) == changed)
    }

    @Test func leavingTheFrontDropsEveryCopyAndThePositronTextOfEachVersionShown() throws {
        var copies = ItemCopies()
        let text = try wholePositron()
        let personal = try wholePoll()
        for copy in [text, personal] {
            copies.took(copy, for: copy.id, live: true)
            copies.show(copy)
        }
        copies.leftFront()

        let snapshot = try item(positron)
        #expect(copies.needsWhole(positron, stored: snapshot) && copies.shown(positron, stored: snapshot) == snapshot)
        #expect(copies.needsWhole(poll, stored: try item(poll)))
        // The Positron version keeps its digest and loses its text, so the screen is not frozen by it; a personal one is kept.
        #expect(copies.version(of: positron) == text.withheldForm())
        #expect(copies.version(of: positron)?.displayDigest == text.displayDigest)
        #expect(copies.version(of: positron)?.ask == nil && copies.version(of: positron)?.context == nil)
        #expect(copies.version(of: poll) == personal)

        // The text comes back with the next whole copy, and the version shown takes it.
        copies.took(text, for: positron, live: true)
        copies.show(text)
        #expect(copies.version(of: positron) == text)
    }

    /// The item kept open under a screen over the pager (ruling on Task 36's kept-open item): kept while covered, its own
    /// screen's again when the pager shows, and closed as left, once, when the pager goes without showing again; a pager
    /// that stops showing uncovered closes the item at once.
    @Test func anItemKeptOpenUnderAScreenIsClosedWhenItsPagerGoes() {
        var kept = KeptOpen()
        #expect(kept.pagerDisappeared(shown: "qna:2b3b5c56de32", covered: true) == nil && kept.id == "qna:2b3b5c56de32")
        kept.pagerAppeared()
        #expect(kept.id == nil && kept.pagerWent() == nil)
        #expect(kept.pagerDisappeared(shown: "qna:2b3b5c56de32", covered: true) == nil)
        #expect(kept.pagerWent() == "qna:2b3b5c56de32")
        #expect(kept.pagerWent() == nil)
        #expect(kept.pagerDisappeared(shown: "qna:2b3b5c56de32", covered: false) == "qna:2b3b5c56de32")
        #expect(kept.pagerWent() == nil)
        #expect(kept.pagerDisappeared(shown: nil, covered: true) == nil && kept.pagerWent() == nil)
    }
}
