import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// The other shapes a declaration and the gateway's own evidence make (C8.12, C1.8's rule 7, C8.10, C5.1), on the manifest
/// `declared-basic`, pinned on what the app already draws: a menu's card that a declaration decorates, and that card once
/// its declaration no longer stands; a chat that a declaration makes blocking; a card answered in its pane while John's
/// tap is in its hold; and a held page, a notice until its hold ends.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20).
@MainActor @Suite struct DeclaredShapesContractTests {
    // MARK: Helpers

    /// `item`'s screen as John sees it at `now` while it shows `version`: `DeclaredPollContractTests.screen`, copied.
    func screen(_ item: Item, at now: Date = fleetT0, version: Item? = nil) -> ShownScreen {
        ShownScreen.make(item: item, version: version, now: now, timeZone: losAngeles, size: .standard)
    }

    /// The decorated card as hera serves it once its declaration no longer stands (C8.12): `derived`, with no deadline, no
    /// default, nothing time-sensitive, a routine risk under no rule and no option recommended. Its id, source, ask,
    /// options, escapes and digest are the card's own.
    var plain: Item {
        declaredItem(DeclaredIDs.menu) {
            $0.shape = "derived"
            $0.deadline = nil
            $0.defaultAction = nil
            $0.timeSensitive = TimeSensitive(value: false, how: nil)
            $0.risk = Risk(level: .routine, rule: nil, contextWord: nil)
            $0.options = $0.options?.map { option in
                var option = option
                option.recommended = false
                return option
            }
        }
    }

    /// A fake over `declared-basic`, an app over it, synced, with its flow, and the clock they share.
    func world() async throws -> (fake: FakeGateway, clock: TestClock, app: InboxApp, flow: AnswerFlow) {
        let clock = TestClock()
        let fake = FakeGateway(fixture: "declared-basic", now: { clock.now })
        let app = try await declaredApp(fake, clock)
        await app.networkChanged()
        return (fake, clock, app, try #require(app.flow))
    }

    func isHeld(_ result: FlowResult) -> Bool {
        if case .held = result { true } else { false }
    }

    // MARK: Tests

    @Test func aDecoratedCardShowsWhatItsDeclarationAdds() {
        let m = declaredItem(DeclaredIDs.menu), s = screen(m)
        #expect(s.content.header.first == "POLL ! · nix-rebuild · hera · 6m · q-5d6e7f")
        #expect(s.content.header.status == "Waiting at a menu for 6 min · Claude · my-sessions")
        #expect(s.content.defaultLine == "Default by 15:05: Wait for tonight · in 44 min")
        if case .options(let buttons, let moreSheet, let reply, let chat, let more, let style, let armed) = s.bar {
            #expect(buttons.map(\.key) == ["1", "2", "3"] && buttons.map(\.recommended) == [false, true, false])
            #expect(style == .stacked && armed)
            #expect(reply == EscapeButton(title: "Reply", enabled: true, reason: nil))
            #expect(chat == EscapeButton(title: "Chat", enabled: true, reason: nil))
            #expect(moreSheet == nil && more == nil)
        } else {
            Issue.record("the decorated card offers no options: \(s.bar)")
        }
        #expect(EscapeAction.reply(for: m) == .textSheet && EscapeAction.chat(for: m) == .heldChat)   // the card's own escapes
        let row = RowPresentation.make(item: m, local: LocalState(), now: fleetT0, timeZone: losAngeles)
        #expect(row.bang && row.marks == [.deadline("15:05"), .timeSensitive])
        #expect(row.accessibilityLabel == "Poll, blocking, risky, nix-rebuild, on hera, 6 minutes ago. Switch hera to the new generation now?. ⏲ 15:05. time-sensitive")
        #expect(RowActions.make(item: m, local: LocalState(), fullSwipeEnabled: true).leading == [.open])
        #expect(DisplayDigest.compute(for: m) == "1864792f22075777527ff3dedbd89810e5d038967dbca1ffb77a0d15c649655b")
        #expect(DisplayDigest.compute(for: plain) == DisplayDigest.compute(for: m))   // C5.1
    }

    @Test func aDecorationThatComesOrGoesChangesNoVersion() {
        let m = declaredItem(DeclaredIDs.menu), plain = plain
        // The declaration came while the screen showed the plain card.
        let came = ShownScreen.make(item: m, version: plain, now: fleetT0, timeZone: losAngeles, size: .standard)
        #expect(came.bar != .changed)
        #expect(came.content.defaultLine == "Default by 15:05: Wait for tonight · in 44 min")
        if case .options(let buttons, _, _, _, _, _, let armed) = came.bar {
            #expect(buttons.map(\.key) == ["1", "2", "3"] && buttons.map(\.recommended) == [false, true, false] && armed)
        } else {
            Issue.record("the card whose decoration came offers no options: \(came.bar)")
        }
        // It went while the screen showed the decorated one.
        let went = ShownScreen.make(item: plain, version: m, now: fleetT0, timeZone: losAngeles, size: .standard)
        #expect(went.bar != .changed)
        #expect(went.content.defaultLine == "No deadline. The session waits.")
        if case .options(let buttons, _, _, _, _, _, let armed) = went.bar {
            #expect(buttons.map(\.key) == ["1", "2", "3"] && buttons.allSatisfy { !$0.recommended } && !armed)
        } else {
            Issue.record("the card whose decoration went offers no options: \(went.bar)")
        }
        let row = RowPresentation.make(item: plain, local: LocalState(), now: fleetT0, timeZone: losAngeles)
        #expect(!row.bang && row.marks == [])
    }

    @Test func aBlockingChatIsDrawnInTheBlockingRun() {
        let model = StreamModel(now: { fleetT0 })
        let items = Fixtures.manifestItems("declared-basic")
        model.update(items: items, counts: nil, health: nil, local: LocalState())
        #expect(model.blocking.map(\.id) == [DeclaredIDs.poll, DeclaredIDs.menu, DeclaredIDs.chat])
        #expect(model.rest.map(\.id) == [DeclaredIDs.routine, DeclaredIDs.held])
        // The runs come from each item's `stream` alone: the chat still declared blocking, served in the rest.
        let moved = items.map { $0.id == DeclaredIDs.chat ? declaredItem(DeclaredIDs.chat) { $0.stream = .rest } : $0 }
        model.update(items: moved, counts: nil, health: nil, local: LocalState())
        #expect(model.blocking.map(\.id) == [DeclaredIDs.poll, DeclaredIDs.menu])
        #expect(model.rest.map(\.id) == [DeclaredIDs.routine, DeclaredIDs.chat, DeclaredIDs.held])

        let chat = declaredItem(DeclaredIDs.chat)
        let row = RowPresentation.make(item: chat, local: LocalState(), now: fleetT0, timeZone: losAngeles)
        #expect(row.kindLabel == "CHAT" && !row.bang && row.marks == [.deadline("15:20")] && row.dimmed == nil)
        #expect(row.accessibilityLabel == "Chat, blocking, ares-eval, on hera, 3 minutes ago. What should the eval's pass mark be, and why?. ⏲ 15:20")
        #expect(HeaderLines.make(item: chat, now: fleetT0, timeZone: losAngeles).status == "Waiting for you for 3 min")
        let actions = RowActions.make(item: chat, local: LocalState(), fullSwipeEnabled: true)
        #expect(actions.trailing.first == .doneForNow && !actions.trailingFullSwipe)   // it asks something: no full swipe closes it
        #expect(Advance.next(order: [chat.id], items: [chat.id: chat], pass: Pass(), unreachable: [], excluded: []) == chat.id)

        // Once the declaration has ended.
        let ended = declaredItem(DeclaredIDs.chat) {
            $0.shape = "derived"
            $0.blocking = Blocking(value: false, how: nil, blocks: nil)
            $0.deadline = nil
            $0.stream = .rest
        }
        model.update(
            items: items.map { $0.id == DeclaredIDs.chat ? ended : $0 }, counts: nil, health: nil, local: LocalState())
        #expect(model.blocking.map(\.id) == [DeclaredIDs.poll, DeclaredIDs.menu])
        #expect(model.rest.map(\.id) == [DeclaredIDs.routine, DeclaredIDs.chat, DeclaredIDs.held])
        let after = RowPresentation.make(item: ended, local: LocalState(), now: fleetT0, timeZone: losAngeles)
        #expect(after.accessibilityLabel == "Chat, ares-eval, on hera, 3 minutes ago. What should the eval's pass mark be, and why?")
        #expect(after.marks == [])
    }

    /// Review Focus 5.
    @Test func aCardAnsweredInThePaneDuringTheHoldDropsTheAnswer() async throws {
        let menu = DeclaredIDs.menu
        let (fake, clock, app, flow) = try await world()
        let read = try #require(try app.store.item(id: menu))   // the version the screen showed at the tap
        #expect(isHeld(await flow.answer(read, key: "2", condition: nil, path: .screen)))
        // Before the hold falls due, the menu is answered in its pane.
        fake.withdraws(menu, .answeredInPane)
        await app.networkChanged()
        try await declaredUntil { flow.sending.isEmpty }
        #expect(flow.strip?.text == "Not sent: already answered in the pane")
        #expect(flow.strip?.undoable == false && flow.strip?.tone == .neutral)
        let stored = try #require(try app.store.item(id: menu))
        #expect(stored.state == .resolvedElsewhere && stored.stream == nil)
        #expect(stored.reason?.code == "answered_in_pane" && stored.reason?.text == "Answered in the pane")
        #expect(screen(stored, version: read).bar == .resolved(line: "Answered in the pane"))
        // The hold's own time brings nothing more: nothing of the tap is typed.
        clock.advance(3)
        fake.advance(to: clock.now)
        await app.networkChanged()
        let later = try #require(try app.store.item(id: menu))
        #expect(later == stored)
        #expect(later.answer?.receipt.state == .dropped && later.answer?.receipt.code == "resolved")
        #expect(later.answer?.receipt.text == "Not sent: already answered in the pane")
        #expect(await flow.answer(read, key: "2", condition: nil, path: .screen) == .refused(line: "Already answered in the pane."))
        // The manifest's withdrawn card, in the history.
        let withdrawn = declaredItem(DeclaredIDs.withdrawn)
        #expect(screen(withdrawn).bar == .resolved(line: "Answered in the pane"))
        #expect(History.actions(for: withdrawn) == [])
    }

    /// M8 of phase 2D's whole-branch review: an Undo tapped as the gateway withdraws the card, before the app has heard of
    /// it, meets a hold that hera dropped. hera answers 404 `hold_not_found`, as the fake now does, and the strip reads
    /// its line; nothing of the tap is cancelled or typed.
    @Test func anUndoAfterAWithdrawalFindsNothingToUndo() async throws {
        let menu = DeclaredIDs.menu
        let (fake, _, app, flow) = try await world()
        let read = try #require(try app.store.item(id: menu))
        #expect(isHeld(await flow.answer(read, key: "2", condition: nil, path: .screen)))
        fake.withdraws(menu, .answeredInPane)
        await flow.undo()
        #expect(flow.sending.isEmpty && flow.strip?.text == "Nothing to undo.")
        #expect(fake.requests.last?.method == "DELETE")
        await app.networkChanged()
        let stored = try #require(try app.store.item(id: menu))
        #expect(stored.state == .resolvedElsewhere && stored.stream == nil)
        #expect(stored.answer?.receipt.state == .dropped && stored.answer?.holdId == nil && stored.answer?.dueAt == nil)
        #expect(screen(stored, version: read).bar == .resolved(line: "Answered in the pane"))
    }

    @Test func aHeldPageIsANoticeUntilItsHoldEnds() async throws {
        let h = declaredItem(DeclaredIDs.held), s = screen(h)
        #expect(s.content.header.first == "NOTICE · nix-rebuild · hera · 1m · p-95b451" && s.content.header.status == "since 14:19")
        #expect(s.content.question == "Continue withheld: the composer or a live menu holds input; answer or recover it in the session.")
        #expect(s.bar == .notice(chat: EscapeButton(title: "Chat", enabled: true, reason: nil)))
        let row = RowPresentation.make(item: h, local: LocalState(), now: fleetT0, timeZone: losAngeles)
        #expect(row.kindLabel == "NOTICE" && !row.bang && row.marks.isEmpty)
        #expect(row.accessibilityLabel == "Notice, nix-rebuild, on hera, 1 minute ago. Continue withheld: the composer or a live menu holds input; answer or recover it in the session.")
        let actions = RowActions.make(item: h, local: LocalState(), fullSwipeEnabled: true)
        #expect(actions.trailing == [.read, .chat] && actions.trailingFullSwipe && actions.leading == [.open])

        // Its hold ends (C1.8's rule 6, C8.10).
        let (fake, _, app, _) = try await world()
        let read = try #require(try app.store.item(id: DeclaredIDs.held))
        fake.withdraws(DeclaredIDs.held, .holdEnded)
        await app.networkChanged()
        let stored = try #require(try app.store.item(id: DeclaredIDs.held))
        #expect(stored.state == .cleared && stored.stream == nil)
        #expect(screen(stored, version: read).bar == .resolved(line: "Hold ended 14:20"))
        #expect(History.actions(for: stored) == [])
    }
}
