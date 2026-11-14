import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// The fake gateway's Reply and held Chat (C3.3), on the manifest `dialog-basic`: hera's order of checks, the digest,
/// the receipts by C11.2, and what each outcome of the router leaves behind when the hold falls due.
///
/// It imports `AgentInboxCore` without `@testable`, as `FakeGatewayContractTests` does, so it compiles only against the
/// public API.
@Suite struct DialogFakeGatewayTests {
    let poll = "qna:2b3b5c56de32"
    let permission = "qna:4e7a1c9b0d2f"
    let steward = "stq:ingest-steward:ingest-2"
    let pollDigest = "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a"

    func setup() -> (FakeGateway, GatewayClient, TestClock) {
        let clock = TestClock(); let fake = FakeGateway(fixture: "dialog-basic", now: { clock.now })
        return (fake, GatewayClient(transport: fake, identity: TestIdentity(), journal: nil, now: { clock.now }), clock)
    }
    func sync(_ c: GatewayClient) async throws -> SyncResponse {
        try await c.call(.sync(after: 0, limit: 500, auditAfter: 0, build: BuildReport(commit: "dev", profileExpiresAt: nil)))
    }
    func latest(_ c: GatewayClient, _ id: String) async throws -> Item? {
        try await sync(c).events.compactMap(\.value).compactMap { if case .item(let item) = $0.payload { item } else { nil } }
            .last { $0.id == id }
    }
    func advance(_ fake: FakeGateway, _ clock: TestClock, _ seconds: TimeInterval) {
        clock.advance(seconds); fake.advance(to: clock.now)
    }
    /// The digest the manifest's item `id` carries.
    func digest(_ id: String) -> String {
        Fixtures.manifestItems("dialog-basic").first { $0.id == id }!.displayDigest
    }
    func reply(_ text: String, id: String = Ids.newUUID(), digest: String? = nil) -> ReplyBody {
        ReplyBody(messageId: id, text: text, displayDigest: digest ?? pollDigest, holdMs: 3000)
    }
    func heldChat(_ text: String?, asCommand: Bool = false, id: String = Ids.newUUID(), digest: String) -> HeldChatBody {
        HeldChatBody(messageId: id, displayDigest: digest, text: text, asCommand: asCommand, holdMs: 3000)
    }
    /// The refusal that `call` ends in, or `nil` (and a recorded issue) when it ends any other way.
    func refused<R>(_ call: () async throws -> R, line: UInt = #line) async -> (status: Int, body: GatewayErrorBody)? {
        do { _ = try await call(); Issue.record("expected a refusal (line \(line))"); return nil }
        catch let GatewayError.refused(status, body) { return (status, body) }
        catch { Issue.record("\(error) (line \(line))"); return nil }
    }
    /// The status, code and line of a refusal, as one string.
    func summary(_ refusal: (status: Int, body: GatewayErrorBody)?) -> String? {
        refusal.map { "\($0.status) \($0.body.error.code) \($0.body.error.reason)" }
    }
    /// The messages of `chatId` whose events came after `seq`, oldest first.
    func messages(_ c: GatewayClient, _ chatId: String, after seq: Int = 0) async throws -> [ChatMessage] {
        try await c.call(.messages(chatId: chatId)).messages.compactMap(\.value).filter { $0.seq > seq }.sorted { $0.seq < $1.seq }
    }

    @Test func dialogFixturesCarryTheirOwnDigests() throws {
        for item in Fixtures.manifestItems("dialog-basic") {
            // A withheld Positron item (Task 5's c17-positron-r6) is digested with its text, as the app digests it.
            let shown = item.withheld ? item.withText(from: "positron-text") : item
            #expect(DisplayDigest.compute(for: shown) == item.displayDigest, "\(item.id)")
        }
        #expect(Fixtures.manifestItems("dialog-basic").first { $0.id == "qna:2b3b5c56de32" }?.displayDigest
            == "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a")
    }

    /// S7: dialog-basic's copy carries the five markers hera serves, No, then chat among them.
    @Test func theDialogCopyCarriesNoThenChat() async throws {
        let (_, c, _) = setup()
        #expect(try await sync(c).health?.routerCopy?.capabilities
            == RouterCapabilities(r1: true, r2: true, r6: true, r8: true, noThenChat: true))
    }

    @Test func aReplyIsHeldThenRecorded() async throws {
        let (fake, c, clock) = setup()
        let body = reply("Rename the columns only; keep the index as it is.")
        let held = try await c.call(.reply(itemId: poll, body: body))
        #expect(held.op == .reply && held.target == poll && held.answerId == nil && held.messageId == body.messageId)
        #expect(held.receipt?.state == .held && held.receipt?.code == "reply" && held.receipt?.text == "Replied · ares-pipeline · Undo")
        let item = try await latest(c, poll)
        #expect(item?.state == .held && item?.stream == nil && item?.answer?.answerId == body.messageId)
        #expect(item?.answer?.path == "text" && item?.answer?.by == .app && item?.answer?.text == body.text)
        advance(fake, clock, 3)
        let after = try await latest(c, poll)
        #expect(after?.state == .answered && after?.reason?.code == "answered_text" && after?.reason?.text == "Answered (text)")
        #expect(after?.answer?.receipt.state == .recorded && after?.answer?.receipt.text == "✓ Recorded")
    }

    @Test func aReplyIsRefusedInHerasOrder() async throws {
        let (_, c, _) = setup()
        let empty = await refused { try await c.call(.reply(itemId: poll, body: reply(""))) }
        #expect(summary(empty) == "422 empty_text Nothing to send.")
        let long = await refused { try await c.call(.reply(itemId: poll, body: reply(String(repeating: "a", count: 2001)))) }
        #expect(summary(long) == "422 text_too_long Too long: at most 2000 characters.")
        #expect(long?.body.error.args?["n"] == .int(2000))
        for text in ["a\nb", "a\u{2028}b", "a\u{2029}b", "a\tb"] {
            let broken = await refused { try await c.call(.reply(itemId: poll, body: reply(text))) }
            #expect(summary(broken) == "422 one_line One line only: no line break or tab.", "\(text.unicodeScalars.map(\.value))")
        }
        let toSteward = await refused { try await c.call(.reply(itemId: steward, body: reply("A if green", digest: digest(steward)))) }
        #expect(summary(toSteward) == "422 use_answer_bar Use the answer bar.")
        let toDialog = await refused { try await c.call(.reply(itemId: permission, body: reply("Ship it.", digest: digest(permission)))) }
        #expect(summary(toDialog) == "422 not_answerable Needs the pane for now.")

        let body = reply("Rename the columns only; keep the index as it is.")
        let first = try await c.call(.reply(itemId: poll, body: body))
        #expect(!first.replayed)
        var other = body
        other.text = "Both files."
        let mismatch = await refused { try await c.call(.reply(itemId: poll, body: other)) }
        #expect(summary(mismatch) == "422 idempotency_mismatch That answer was already sent with different content.")
        let again = try await c.call(.reply(itemId: poll, body: body))
        #expect(again.replayed && again.holdId == first.holdId && again.receipt?.code == "reply")
    }

    /// The ruling on Task 2's parked one_line: the fake judges a text as hera's `sanitize.one_line` does, `empty_text` and
    /// `text_too_long` on the sanitized text, then `one_line` for any control character or U+2028 or U+2029 as sent; and
    /// holds the line trimmed, each run of spaces made one.
    @Test func aReplysTextIsJudgedAsHeraJudgesIt() async throws {
        let (_, c, _) = setup()
        for text in ["a\rb", "a\u{1}b", "a\u{1B}[0mb", "a\u{7F}b", "a\u{85}b", "a\u{0}b"] {
            let broken = await refused { try await c.call(.reply(itemId: poll, body: reply(text))) }
            #expect(summary(broken) == "422 one_line One line only: no line break or tab.", "\(text.unicodeScalars.map(\.value))")
        }
        for text in ["\u{200B}", "\u{1}", " \u{FEFF} "] {
            let empty = await refused { try await c.call(.reply(itemId: poll, body: reply(text))) }
            #expect(summary(empty) == "422 empty_text Nothing to send.", "\(text.unicodeScalars.map(\.value))")
        }
        let long = await refused {
            try await c.call(.reply(itemId: poll, body: reply(String(repeating: "e\u{301}", count: 1001))))
        }
        #expect(summary(long) == "422 text_too_long Too long: at most 2000 characters.")
        let body = reply("  Rename   the columns\u{200B} only. ")
        _ = try await c.call(.reply(itemId: poll, body: body))
        #expect(try await latest(c, poll)?.answer?.text == "Rename the columns only.")
    }

    /// M1: the digest of a Reply and of a held Chat is checked against the item's, and a No, then chat's text as a Reply's.
    @Test func aStaleDigestAndANoThenChatsTextAreRefused() async throws {
        let (_, c, _) = setup()
        let stale = String(repeating: "0", count: 64)
        let reply = await refused { try await c.call(.reply(itemId: poll, body: reply("Both.", digest: stale))) }
        #expect(summary(reply) == "409 item_changed Item changed: look again.")
        let chat = await refused { try await c.call(.heldChat(itemId: poll, body: heldChat(nil, digest: stale))) }
        #expect(summary(chat) == "409 item_changed Item changed: look again.")
        let noThenChat = await refused {
            try await c.call(.heldChat(itemId: permission, body: heldChat("Skip them.", digest: stale)))
        }
        #expect(summary(noThenChat) == "409 item_changed Item changed: look again.")
        let rows: [(String, String)] = [
            ("", "422 empty_text Nothing to send."),
            (String(repeating: "a", count: 2001), "422 text_too_long Too long: at most 2000 characters."),
            ("a\nb", "422 one_line One line only: no line break or tab."),
            ("a\rb", "422 one_line One line only: no line break or tab."),
            ("a\u{1B}b", "422 one_line One line only: no line break or tab."),
        ]
        for (text, line) in rows {
            let refusal = await refused {
                try await c.call(.heldChat(itemId: permission, body: heldChat(text, digest: digest(permission))))
            }
            #expect(summary(refusal) == line, "\(text.unicodeScalars.map(\.value).prefix(4))")
        }
    }

    /// S1: an item that leaves open, refused, uncertain, held, sending and awaiting_confirmation takes a closed item's escapes,
    /// as hera's `lifecycle.close` gives them (C1.2): no Reply, and its Chat its session's chat, unheld, so that the history's
    /// Chat opens that chat.
    @Test func aRepliedPollsChatIsItsSessionsChat() async throws {
        let (fake, c, clock) = setup()
        _ = try await c.call(.reply(itemId: poll, body: reply("Both.")))
        advance(fake, clock, 3)
        let answered = try #require(try await latest(c, poll))
        #expect(answered.state == .answered && answered.escapes.reply == nil)
        #expect(answered.escapes.chat == Escape(enabled: true, via: .conductor, reason: nil))
        #expect(EscapeAction.chat(for: answered) == .openChat && History.actions(for: answered) == [.chat])
        #expect(try await c.call(.chatFromItem(itemId: poll)) == ChatOpened(chatId: "chat:0a1b2c3d-1794000000", created: false))
    }

    /// S1: an answered permission dialog's No, then chat becomes its session's chat, here bound to a discussion.
    @Test func anAnsweredDialogsNoThenChatIsItsSessionsChat() async throws {
        let (fake, c, clock) = setup()
        _ = try await c.call(.heldChat(itemId: permission, body: heldChat("Skip the slow ones.", digest: digest(permission))))
        advance(fake, clock, 3)
        let answered = try #require(try await latest(c, permission))
        #expect(answered.state == .answered && answered.escapes.reply == nil)
        #expect(answered.escapes.chat == Escape(enabled: true, via: .discussion, reason: nil))
        #expect(EscapeAction.chat(for: answered) == .openChat)
    }

    /// S1: Mark read closes the item's escapes, and Mark unread brings the item back with its Reply and its Chat disabled
    /// until the engine's next tick gives back those it had (C1.2 as the gateway's fix wave amended it; slice F, line 41
    /// of fake-vs-hera.md).
    @Test func markUnreadGivesBackTheEscapesTheItemHad() async throws {
        let (fake, c, clock) = setup()
        let before = try #require(try await latest(c, poll)).escapes
        _ = try await c.call(.read(itemId: poll, body: ReadBody(read: true, reason: "read", holdMs: 3000)))
        advance(fake, clock, 3)
        let read = try #require(try await latest(c, poll))
        #expect(read.state == .markedRead && read.escapes.reply == nil && read.escapes.chat?.via == .conductor)
        _ = try await c.call(.read(itemId: poll, body: ReadBody(read: false, reason: nil, holdMs: 3000)))
        advance(fake, clock, 3)
        let unread = try #require(try await latest(c, poll))
        #expect(unread.state == .open && unread.escapes.reply?.enabled == false && unread.escapes.chat?.enabled == false)
        advance(fake, clock, 1)
        #expect(try await latest(c, poll)?.escapes == before)
    }

    /// S1: an item whose session the catalog cannot name leaves a closed item's Chat present and disabled.
    @Test func aClosedItemWithNoSessionHasItsChatDisabled() async throws {
        let (fake, c, clock) = setup()
        // The poll with no session, with the digest that goes with it.
        var moved = String(decoding: Fixtures.data("c17-poll-r6"), as: UTF8.self)
            .replacingOccurrences(of: #""session_id": "0a1b2c3d-1794000000""#, with: #""session_id": null"#)
        let movedDigest = try #require(DisplayDigest.compute(for: try WireCoding.decoder.decode(Item.self, from: Data(moved.utf8))))
        moved = moved.replacingOccurrences(of: pollDigest, with: movedDigest)
        fake.emit(#"{"seq": 1012, "at": "2026-11-07T22:20:00.000Z", "type": "item", "data": \#(moved)}"#)
        _ = try await c.call(.reply(itemId: poll, body: reply("Both.", digest: movedDigest)))
        advance(fake, clock, 3)
        let answered = try #require(try await latest(c, poll))
        #expect(answered.escapes.chat == Escape(enabled: false, via: nil, reason: "Needs the pane for now"))
        #expect(History.actions(for: answered).isEmpty)
    }

    /// M3: a chat the fake makes holds no message (C3.4), though chat-messages.json holds messages under its id for
    /// another manifest, which logs that chat.
    @Test func aChatTheFakeMakesHoldsNoMessage() async throws {
        let clock = TestClock(), fake = FakeGateway(fixture: "stream-basic", now: { clock.now })
        let c = GatewayClient(transport: fake, identity: TestIdentity(), journal: nil, now: { clock.now })
        #expect(try await c.call(.openChat(session: "0a1b2c3d-1794000000")) == ChatOpened(chatId: proseChat, created: true))
        #expect(try await messages(c, proseChat).isEmpty)
        let unsentGoes = await refused { try await c.call(.resend(chatId: proseChat, messageId: unsent, body: resendBody())) }
        #expect(summary(unsentGoes) == "409 resend_unavailable Nothing to send again.")
    }

    /// M24: Chat on a steward question makes the steward's chat in the stream's rest run, as hera's `_open_chat` stores
    /// `new_chat`, which is not made empty as `POST /v1/chats` makes it.
    @Test func aStewardQuestionsChatIsMadeInTheRestRun() async throws {
        let (_, c, _) = setup()
        let opened = try await c.call(.chatFromItem(itemId: steward))
        #expect(opened.created)
        let chat = try #require(try await latest(c, opened.chatId))
        #expect(chat.state == .open && chat.stream == .rest && chat.reason == nil)
    }

    /// M26: the router's refusals other than a draft that did not verify, `changed` (no text path) and `not_sent` (an
    /// always-allow row), leave the item `refused` in its run with the receipt's code and line, and, as hera leaves it,
    /// the reason `refused` (slice F, line 19 of fake-vs-hera.md).
    @Test func aRefusedTextOutcomeLeavesTheItemRefused() async throws {
        let (fake, c, clock) = setup()
        fake.nextTextOutcome(.refused(.noTextPath))
        _ = try await c.call(.reply(itemId: poll, body: reply("Both.")))
        advance(fake, clock, 3)
        let after = try #require(try await latest(c, poll))
        #expect(after.state == .refused && after.stream == .blocking && after.reason?.code == "refused")
        #expect(after.answer?.receipt == Receipt(
            state: .refused, code: "changed", text: "That question changed or was answered locally. No input sent.",
            at: WireTime(date: clock.now)))
    }

    /// M27: every receipt the fake writes is stamped, a held one with the time of the tap, as hera's `new_receipt` does.
    @Test func heldReceiptsCarryTheirTime() async throws {
        let (_, c, clock) = setup()
        let held = try await c.call(.reply(itemId: poll, body: reply("Both.")))
        #expect(held.receipt?.state == .held && held.receipt?.at == WireTime(date: clock.now))
        #expect(try await latest(c, poll)?.answer?.receipt.at == WireTime(date: clock.now))
        let chat = try await c.call(.heldChat(itemId: permission, body: heldChat("Skip them.", digest: digest(permission))))
        #expect(chat.receipt?.at == WireTime(date: clock.now))
        let answer = try await c.call(.answer(itemId: proseYesNo, body: AnswerBody(
            answerId: Ids.newUUID(), choice: "1", condition: nil, displayDigest: digest(proseYesNo),
            givenAt: WireTime(date: clock.now), holdMs: 3000, outbox: false, path: .screen)))
        #expect(answer.receipt?.at == WireTime(date: clock.now))
    }

    @Test func aDraftMismatchPutsTheItemBackOpen() async throws {
        let (fake, c, clock) = setup()
        fake.nextTextOutcome(.draftMismatch)
        _ = try await c.call(.reply(itemId: poll, body: reply("Rename the columns only.")))
        advance(fake, clock, 3)
        let after = try await latest(c, poll)
        #expect(after?.answer?.receipt.state == .refused && after?.answer?.receipt.code == "draft_mismatch")
        #expect(after?.answer?.receipt.text == "Not sent: the typed text did not match; nothing entered")
        #expect(after?.state == .open && after?.stream == .blocking && after?.reason == nil)
    }

    @Test func anUnconfirmedReplyLeavesTheItemUncertain() async throws {
        let (fake, c, clock) = setup()
        fake.nextTextOutcome(.unconfirmed)
        _ = try await c.call(.reply(itemId: poll, body: reply("Rename the columns only.")))
        advance(fake, clock, 3)
        let after = try await latest(c, poll)
        #expect(after?.answer?.receipt.state == .unconfirmed && after?.answer?.receipt.text == "⚠ Unconfirmed: check the pane")
        #expect(after?.state == .uncertain && after?.stream == .blocking)
    }

    @Test func aNoThenChatIsHeldThenJoinsItsChat() async throws {
        let (fake, c, clock) = setup()
        let body = heldChat("Run only the fast tests: pytest -q -m 'not slow'.", digest: digest(permission))
        let held = try await c.call(.heldChat(itemId: permission, body: body))
        #expect(held.op == .chat && held.answerId == nil && held.messageId == body.messageId)
        #expect(held.chatId == "chat:c3d4e5f6-1794010000")
        #expect(held.receipt?.code == "no_then_chat" && held.receipt?.text == "No, then chat · ingest-worker-2 · Undo")
        let item = try await latest(c, permission)
        #expect(item?.state == .held && item?.answer?.path == "chat" && item?.answer?.choice == "3")
        #expect(item?.answer?.answerId == body.messageId && item?.answer?.text == body.text)
        let head = try await sync(c).head
        advance(fake, clock, 3)
        let after = try await latest(c, permission)
        #expect(after?.state == .answered && after?.reason?.code == "answered_chat" && after?.reason?.text == "Answered 3, then chat")
        let written = try await messages(c, "chat:c3d4e5f6-1794010000", after: head)
        #expect(written.count == 2)
        let agent = written.first, john = written.last
        #expect(agent?.from == .agent && agent?.messageId == "m-\(agent?.seq ?? 0)" && agent?.format == .plain)
        #expect(agent?.text == "Do you want to proceed?\n\npytest -q gateway/tests")
        #expect(john?.from == .john && john?.messageId == body.messageId && john?.text == body.text)
        #expect(john?.delivery?.state == .sent && john?.delivery?.line == "Sent; no reply matched yet")
        let chat = try await latest(c, "chat:c3d4e5f6-1794010000")
        #expect(chat?.stream == .rest && chat?.chat?.turn == .agent)
    }

    @Test func aNoThenChatNotTypedIsSentAfterwards() async throws {
        let (fake, c, clock) = setup()
        fake.nextTextOutcome(.recordedNotTyped)
        let body = heldChat("Run only the fast tests.", digest: digest(permission))
        _ = try await c.call(.heldChat(itemId: permission, body: body))
        let head = try await sync(c).head
        advance(fake, clock, 3)
        let events = try await sync(c).events.compactMap(\.value).filter { $0.seq > head }
        let johns: [ChatMessage] = events.compactMap { if case .message(let message) = $0.payload { message } else { nil } }
        let deliveries: [DeliveryState?] = johns.filter { $0.messageId == body.messageId }.map { $0.delivery?.state }
        #expect(deliveries == [.sending, .sent])
    }

    @Test func aChatAboutThisIsHeldAndTypesNoText() async throws {
        let (_, c, _) = setup()
        let withText = await refused { try await c.call(.heldChat(itemId: poll, body: heldChat("x", digest: pollDigest))) }
        #expect(summary(withText) == "400 malformed Malformed request.")
        let asCommand = await refused {
            try await c.call(.heldChat(itemId: poll, body: heldChat(nil, asCommand: true, digest: pollDigest)))
        }
        #expect(summary(asCommand) == "400 malformed Malformed request.")
        let unheld = await refused { try await c.call(.chatFromItem(itemId: poll)) }
        #expect(summary(unheld) == "409 item_changed Item changed: look again.")

        let held = try await c.call(.heldChat(itemId: poll, body: heldChat(nil, digest: pollDigest)))
        #expect(held.receipt?.state == .held && held.receipt?.code == "chat" && held.receipt?.text == "Chat · ares-pipeline · Undo")
        #expect(held.chatId == "chat:0a1b2c3d-1794000000")
        #expect(try await latest(c, poll)?.answer?.choice == "5")
        // Taken comes before the body's via checks.
        let second = await refused { try await c.call(.heldChat(itemId: poll, body: heldChat("x", digest: pollDigest))) }
        #expect(second?.status == 409 && second?.body.error.code == "already_answered")
    }

    @Test func aHeldChatTextThatLooksLikeACommandNeedsConfirming() async throws {
        let (_, c, _) = setup()
        let id = Ids.newUUID()
        let command = await refused {
            try await c.call(.heldChat(itemId: permission, body: heldChat("/compact", id: id, digest: digest(permission))))
        }
        #expect(summary(command) == "422 confirm_command Send as a command?")
        // A refusal bound nothing, so the same id goes again once John confirms.
        let held = try await c.call(.heldChat(itemId: permission, body: heldChat("/compact", asCommand: true, id: id,
                                                                                digest: digest(permission))))
        #expect(held.op == .chat && held.messageId == id && !held.replayed)
    }

    @Test func undoingAHeldChatLeavesItsChatEmpty() async throws {
        let (_, c, _) = setup()
        let before = try await messages(c, "chat:0a1b2c3d-1794000000").map(\.messageId)
        let chatBefore = try await latest(c, "chat:0a1b2c3d-1794000000")
        let held = try await c.call(.heldChat(itemId: poll, body: heldChat(nil, digest: pollDigest)))
        let chatId = try #require(held.chatId)
        #expect(try await c.call(.cancelHold(id: held.holdId)).state == .cancelled)
        let item = try await latest(c, poll)
        #expect(item?.state == .open && item?.stream == .blocking && item?.answer == nil)
        #expect(try await messages(c, chatId).map(\.messageId) == before)
        // The poll's session has its prose chat already (C1.7), which the call and its undo leave as it stood.
        let chat = try await latest(c, chatId)
        #expect(chat != nil && chat == chatBefore && chat?.stream == .rest)
    }

    /// A held Chat on an item of a session with no chat makes the chat out of the stream, and its undo leaves it so (C3.3).
    @Test func aHeldChatMakesItsSessionsChatOutOfTheStream() async throws {
        let (fake, c, _) = setup()
        // The poll moved to a session that has no chat, with the digest that goes with it.
        var moved = String(decoding: Fixtures.data("c17-poll-r6"), as: UTF8.self)
            .replacingOccurrences(of: "0a1b2c3d-1794000000", with: "9f8e7d6c-1794030000")
        let movedItem = try WireCoding.decoder.decode(Item.self, from: Data(moved.utf8))
        let movedDigest = try #require(DisplayDigest.compute(for: movedItem))
        moved = moved.replacingOccurrences(of: pollDigest, with: movedDigest)
        fake.emit(#"{"seq": 1012, "at": "2026-11-07T22:20:00.000Z", "type": "item", "data": \#(moved)}"#)
        let held = try await c.call(.heldChat(itemId: poll, body: heldChat(nil, digest: movedDigest)))
        #expect(held.chatId == "chat:9f8e7d6c-1794030000")
        #expect(try await c.call(.cancelHold(id: held.holdId)).state == .cancelled)
        let chat = try await latest(c, "chat:9f8e7d6c-1794030000")
        #expect(chat?.state == .doneForNow && chat?.stream == nil && chat?.reason == nil && chat?.chat?.turn == .john)
        #expect(try await messages(c, "chat:9f8e7d6c-1794030000").isEmpty)
    }

    // MARK: Chats with any session and Send again (C3.3, C3.4)

    let proseChat = "chat:0a1b2c3d-1794000000"
    let proseYesNo = "qna:4a5b6c7d8e9f"
    let worker5 = "7e8f9a0b-1794020000"
    /// John's message of the prose chat that the direct route did not send, `held_unsent` with Send again.
    let unsent = "5b6c7d8e-9f0a-4b1c-8d2e-3f4a5b6c7d8e"

    func resendBody(_ id: String = Ids.newUUID()) -> ResendBody {
        ResendBody(resendId: id, holdMs: 3000)
    }

    @Test func anyListedSessionOpensAChatOutOfTheStream() async throws {
        let (_, c, _) = setup()
        let opened = try await c.call(.openChat(session: worker5))
        #expect(opened == ChatOpened(chatId: "chat:\(worker5)", created: true))
        let chat = try #require(try await latest(c, opened.chatId))
        #expect(chat.kind == .chat && chat.source == .conductor && chat.chat?.route == .conductor && chat.chat?.binding == nil)
        #expect(chat.state == .doneForNow && chat.stream == nil && chat.reason == nil && chat.chat?.turn == .john)
        #expect(chat.ask == nil && chat.asker.title == "ingest-worker-5" && chat.asker.host == "hera")
        #expect(DisplayDigest.compute(for: chat) == chat.displayDigest)
        let head = try await sync(c).head
        #expect(try await c.call(.openChat(session: worker5)) == ChatOpened(chatId: opened.chatId, created: false))
        #expect(try await sync(c).head == head, "a stored chat is returned as it stands, with no new event")
        let unlisted = await refused { try await c.call(.openChat(session: "ffffffff-1790000000")) }
        #expect(summary(unlisted) == "422 chat_unavailable Chat with this session in the pane for now.")
    }

    /// R7: a stored chat whose session the catalog no longer lists is refused, as hera's `session_chat` asks its catalog
    /// before it reads the store: the prose chat is returned as it stands while the poll names its session, and is 422
    /// `chat_unavailable`, with hera's line and no new event, once no item but the chat does.
    @Test func aStoredChatWhoseSessionIsNoLongerListedIsRefused() async throws {
        let (fake, c, _) = setup()
        let session = "0a1b2c3d-1794000000"
        #expect(try await c.call(.openChat(session: session)) == ChatOpened(chatId: "chat:\(session)", created: false))
        // The poll, the one item but the chat that names the chat's session, moves to another session.
        var moved = String(decoding: Fixtures.data("c17-poll-r6"), as: UTF8.self)
            .replacingOccurrences(of: session, with: "9f8e7d6c-1794030000")
        let movedItem = try WireCoding.decoder.decode(Item.self, from: Data(moved.utf8))
        moved = moved.replacingOccurrences(of: pollDigest, with: try #require(DisplayDigest.compute(for: movedItem)))
        fake.emit(#"{"seq": 1012, "at": "2026-11-07T22:20:00.000Z", "type": "item", "data": \#(moved)}"#)
        let head = try await sync(c).head
        let unlisted = await refused { try await c.call(.openChat(session: session)) }
        #expect(summary(unlisted) == "422 chat_unavailable Chat with this session in the pane for now.")
        #expect(try await sync(c).head == head, "a refused call logs nothing")
    }

    @Test func aProseYesNosChatOpensItsSessionsChatUnheld() async throws {
        let (_, c, _) = setup()
        let head = try await sync(c).head
        #expect(try await c.call(.chatFromItem(itemId: proseYesNo)) == ChatOpened(chatId: "chat:\(worker5)", created: true))
        let logged = try await sync(c).events.compactMap(\.value).filter { $0.seq > head }
        #expect(logged.map(\.type) == [.item], "the chat alone, and no hold")
        #expect(try await latest(c, proseYesNo)?.state == .open)
    }

    @Test func aMessageWaitsOutAHeldChatOnItsSession() async throws {
        let (_, c, _) = setup()
        let held = heldChat("Run only the fast tests.", digest: digest(permission))
        _ = try await c.call(.heldChat(itemId: permission, body: held))
        let body = MessageBody(messageId: Ids.newUUID(), text: "Skip the slow ones.", asCommand: false, confirm: nil,
                               holdMs: 3000)
        let waiting = await refused { try await c.call(.postMessage(chatId: "chat:c3d4e5f6-1794010000", body: body)) }
        #expect(waiting?.status == 409 && waiting?.body.error.code == "already_answered")
        #expect(waiting?.body.winner?.by == .app && waiting?.body.winner?.choice == "3")
    }

    /// A message to a chat out of the stream brings it back into the `rest` run when it goes (C3.4).
    @Test func aMessageBringsAChatOutOfTheStreamBack() async throws {
        let (fake, c, clock) = setup()
        let opened = try await c.call(.openChat(session: worker5))
        let body = MessageBody(messageId: Ids.newUUID(), text: "Restart it now.", asCommand: false, confirm: nil, holdMs: 3000)
        _ = try await c.call(.postMessage(chatId: opened.chatId, body: body))
        #expect(try await latest(c, opened.chatId)?.stream == nil, "out of the stream while the message is held")
        advance(fake, clock, 3)
        let chat = try await latest(c, opened.chatId)
        #expect(chat?.state == .open && chat?.stream == .rest && chat?.reason == nil)
    }

    @Test func sendAgainIsHeldAndSendsTheOriginalText() async throws {
        let (fake, c, clock) = setup()
        let body = resendBody()
        let held = try await c.call(.resend(chatId: proseChat, messageId: unsent, body: body))
        #expect(held.op == .resend && held.target == proseChat && held.messageId == body.resendId && held.receipt == nil)
        let written = try await messages(c, proseChat)
        let new = written.first { $0.messageId == body.resendId }, original = written.first { $0.messageId == unsent }
        #expect(new?.from == .john && new?.text == "Keep it greppable." && new?.delivery?.state == .inHold)
        #expect(new?.delivery?.holdId == held.holdId && new?.delivery?.resend == false)
        #expect(original?.delivery?.state == .heldUnsent && original?.delivery?.resend == false)
        advance(fake, clock, 3)
        let sent = try await messages(c, proseChat).first { $0.messageId == body.resendId }
        #expect(sent?.delivery?.state == .sent && sent?.delivery?.line == "Sent; no reply matched yet")
        let again = await refused { try await c.call(.resend(chatId: proseChat, messageId: unsent, body: resendBody())) }
        #expect(summary(again) == "409 resend_unavailable Nothing to send again.")
        let replay = try await c.call(.resend(chatId: proseChat, messageId: unsent, body: body))
        #expect(replay.replayed && replay.holdId == held.holdId)
    }

    @Test func undoingSendAgainOffersItAgain() async throws {
        let (_, c, _) = setup()
        let body = resendBody()
        let held = try await c.call(.resend(chatId: proseChat, messageId: unsent, body: body))
        #expect(try await c.call(.cancelHold(id: held.holdId)).state == .cancelled)
        let written = try await messages(c, proseChat)
        #expect(written.first { $0.messageId == body.resendId }?.delivery?.state == .cancelled)
        #expect(written.first { $0.messageId == unsent }?.delivery?.resend == true)
    }

    @Test func sendAgainWaitsOutADoneForNowOnItsChat() async throws {
        let (_, c, _) = setup()
        _ = try await c.call(.done(chatId: proseChat, body: HoldBody(holdMs: 3000)))
        #expect(try await latest(c, proseChat)?.state == .held)
        let waiting = await refused { try await c.call(.resend(chatId: proseChat, messageId: unsent, body: resendBody())) }
        #expect(waiting?.status == 409 && waiting?.body.error.code == "already_answered")
    }
}
