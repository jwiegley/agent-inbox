import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// What Reply and Chat do on an item (C1.2, §6.4, §6.9): one action for each `via`, a menu's Reply never the steward's letter
/// sheet, and the answer bar's Reply enabled exactly when the app carries it.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20).
@Suite struct EscapeActionContractTests {
    /// 2026-11-07T22:20:05Z, the clock the fixtures are read at.
    let t0 = Date(timeIntervalSince1970: 1_794_090_005)
    let tz = TimeZone(identifier: "America/Los_Angeles")!

    func item(_ id: String, _ change: (inout Item) -> Void = { _ in }) -> Item {
        var item = Fixtures.manifestItems("dialog-basic").first { $0.id == id }!; change(&item); return item
    }

    /// `item`'s answer bar, as `ItemScreenContractTests` builds it.
    func bar(_ item: Item) -> AnswerBar {
        ItemScreen.make(item: item, displayedDigest: nil, now: t0, timeZone: tz, size: .standard).bar
    }

    /// Whether `item`'s answer bar is an options bar.
    func offersOptions(_ item: Item) -> Bool {
        if case .options = bar(item) { true } else { false }
    }

    /// The Reply of `item`'s answer bar; `nil` when the bar offers none or is not an options bar.
    func reply(_ item: Item) -> EscapeButton? {
        guard case .options(_, _, let reply, _, _, _, _) = bar(item) else { return nil }
        return reply
    }

    @Test func eachViaHasOneAction() {
        let poll = item("qna:2b3b5c56de32")
        #expect(EscapeAction.reply(for: poll) == .textSheet && EscapeAction.chat(for: poll) == .heldChat)
        let dialog = item("qna:4e7a1c9b0d2f")
        #expect(EscapeAction.reply(for: dialog) == .none && EscapeAction.chat(for: dialog) == .noThenChatSheet)
        let steward = item("stq:ingest-steward:ingest-2")
        #expect(EscapeAction.reply(for: steward) == .letterSheet && EscapeAction.chat(for: steward) == .openChat)
        #expect(EscapeAction.chat(for: item("chat:0a1b2c3d-1794000000")) == .ownChat)
    }

    /// Chat via `discussion` opens the chat as `conductor` does, and an item with an unknown value, a null escape or a
    /// disabled one has no action, whatever its `via`.
    @Test func chatHasNoActionWhenTheEscapeIsNullDisabledOrTheItemUnknown() {
        let discussion = item("qna:2b3b5c56de32") { $0.escapes.chat = Escape(enabled: true, via: .discussion, reason: nil) }
        #expect(EscapeAction.chat(for: discussion) == .openChat)
        let none = item("qna:2b3b5c56de32") { $0.escapes.chat = nil }
        #expect(EscapeAction.chat(for: none) == .none)
        let off = item("qna:2b3b5c56de32") { $0.escapes.chat = Escape(enabled: false, via: .routerChat, reason: "x") }
        #expect(EscapeAction.chat(for: off) == .none)
        let unknown = item("qna:2b3b5c56de32") { $0.kind = "telepathy" }
        #expect(EscapeAction.reply(for: unknown) == .none && EscapeAction.chat(for: unknown) == .none)
        let unlisted = item("qna:2b3b5c56de32") { $0.escapes.chat = Escape(enabled: true, via: .stewardCondition, reason: nil) }
        #expect(EscapeAction.chat(for: unlisted) == .none)
    }

    /// Review Focus (scope risk 1): a menu's Reply never opens the letter sheet, and a Reply via `discussion`, which no
    /// item carries, or a disabled one, does nothing.
    @Test func aMenusReplyNeverOpensTheLetterSheet() {
        #expect(EscapeAction.reply(for: item("qna:2b3b5c56de32")) != .letterSheet)
        let discussion = item("qna:2b3b5c56de32") { $0.escapes.reply = Escape(enabled: true, via: .discussion, reason: nil) }
        #expect(EscapeAction.reply(for: discussion) == .none)
        let off = item("qna:2b3b5c56de32") {
            $0.escapes.reply = Escape(enabled: false, via: .routerText, reason: "Needs the pane for now")
        }
        #expect(EscapeAction.reply(for: off) == .none)
    }

    @Test func theBarEnablesTheReplyTheAppCarries() {
        #expect(reply(item("qna:2b3b5c56de32")) == EscapeButton(title: "Reply", enabled: true, reason: nil))
        let discussion = item("qna:2b3b5c56de32") { $0.escapes.reply = Escape(enabled: true, via: .discussion, reason: nil) }
        #expect(reply(discussion) == EscapeButton(title: "Reply", enabled: false, reason: "Needs the pane for now"))
        let off = item("qna:2b3b5c56de32") { $0.escapes.reply = Escape(enabled: false, via: .routerText, reason: "x") }
        #expect(reply(off) == EscapeButton(title: "Reply", enabled: false, reason: "x"))
        let dialog = item("qna:4e7a1c9b0d2f")
        #expect(offersOptions(dialog) && reply(dialog) == nil)
    }

    /// A row offers Chat only where Chat types nothing into the session's form, an unheld Chat or a chat's own: a held Chat
    /// types into a menu or a dialog, so it goes from the item screen, where the form is shown whole (§6.7).
    @Test func aRowOffersChatOnlyWhereItTypesNothing() {
        let none = LocalState(sending: [], queued: [], notSent: [:], opened: [])
        func trailing(_ id: String) -> [RowAction] {
            RowActions.make(item: item(id), local: none, fullSwipeEnabled: true).trailing
        }
        #expect(trailing("qna:2b3b5c56de32") == [.read], "the poll's Chat about this is held")
        #expect(trailing("qna:4e7a1c9b0d2f") == [.read], "the permission dialog's No, then chat is held")
        #expect(trailing("qna:4a5b6c7d8e9f") == [.read, .chat], "the prose yes/no's Chat goes by the conductor")
        #expect(trailing("chat:0a1b2c3d-1794000000") == [.doneForNow, .chat], "the prose chat's own")
    }

    /// The Undo of a held Chat on the chat it opened over the item screen takes the screen back to the item, whichever item of
    /// the pass it was asked on; no other Undo does (review 1 of Task 8). The pass here opened on the poll A and went on to the
    /// permission dialog B, whose No, then chat opened its session's chat C.
    @Test func onlyTheUndoOfTheHeldChatThatOpenedTheChatReturnsToTheItem() {
        let a = "qna:2b3b5c56de32", b = "qna:4e7a1c9b0d2f", c = "chat:c3d4e5f6-1794010000"
        let opened = HeldChatReturn(itemId: b, chatId: c)
        #expect(HeldChatReturn.returns(opened, afterUndoOf: b, on: c, itemScreenBeneath: true, outcome: .undone),
                "the held Chat on the pass's later item, B, goes back to B")
        #expect(!HeldChatReturn.returns(opened, afterUndoOf: a, on: c, itemScreenBeneath: true, outcome: .undone),
                "a write to the pass's first item, A, is not the held Chat that opened the chat")
        #expect(!HeldChatReturn.returns(nil, afterUndoOf: a, on: c, itemScreenBeneath: true, outcome: .undone),
                "a Reply held on A under a chat opened unheld from B leaves the chat as it is")
        #expect(!HeldChatReturn.returns(
            opened, afterUndoOf: b, on: "chat:0a1b2c3d-1794000000", itemScreenBeneath: true, outcome: .undone),
                "another chat's screen was not opened by it")
        #expect(!HeldChatReturn.returns(opened, afterUndoOf: b, on: c, itemScreenBeneath: false, outcome: .undone),
                "with no item screen beneath, the chat stays")
        #expect(!HeldChatReturn.returns(
            nil, afterUndoOf: a, on: "chat:0a1b2c3d-1794000000", itemScreenBeneath: false, outcome: .undone),
                "a pinned question's Chat about this in its own session's chat pushed nothing")
    }

    /// M8: the chat goes back to the item only after an Undo that took effect (`undone`) or was asked and waits for its 202 or
    /// a sync (`waiting`); after `Too late to undo: already sent.`, or an Undo that undid nothing, the held Chat goes ahead in
    /// the chat, which stays.
    @Test func theChatGoesBackOnlyAfterAnUndoThatTookEffectOrWaits() {
        let b = "qna:4e7a1c9b0d2f", c = "chat:c3d4e5f6-1794010000"
        let opened = HeldChatReturn(itemId: b, chatId: c)
        func returns(_ outcome: UndoOutcome) -> Bool {
            HeldChatReturn.returns(opened, afterUndoOf: b, on: c, itemScreenBeneath: true, outcome: outcome)
        }
        #expect(returns(.undone))
        #expect(returns(.waiting))
        #expect(!returns(.refused(line: "Too late to undo: already sent.")))
        #expect(!returns(.nothing))
    }
}
