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
        let held = try await c.call(.heldChat(itemId: poll, body: heldChat(nil, digest: pollDigest)))
        let chatId = try #require(held.chatId)
        #expect(try await c.call(.cancelHold(id: held.holdId)).state == .cancelled)
        let item = try await latest(c, poll)
        #expect(item?.state == .open && item?.stream == .blocking && item?.answer == nil)
        #expect(try await messages(c, chatId).map(\.messageId) == before)
        let chat = try await latest(c, chatId)
        #expect(chat?.state == .doneForNow && chat?.stream == nil && chat?.reason == nil && chat?.chat?.turn == .john)
    }
}
