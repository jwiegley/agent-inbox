import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

@Suite struct DialogWireContractTests {
    static let digest = "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a"
    static let replyId = "8d3e1f2a-5b6c-4d7e-9f80-1a2b3c4d5e6f"
    static let chatId = "5a9c2e7b-3d1f-4a6e-8b0c-9d2e4f6a8b1c"

    @Test func replyAndHeldChatBodiesAreC33s() {
        let reply = ReplyBody(messageId: Self.replyId, text: "Rename the columns only; keep the index as it is.",
                              displayDigest: Self.digest, holdMs: 3000)
        #expect(String(decoding: CanonicalJSON.encode(reply.json), as: UTF8.self)
            == #"{"display_digest":"\#(Self.digest)","hold_ms":3000,"message_id":"\#(Self.replyId)","text":"Rename the columns only; keep the index as it is."}"#)
        let chat = HeldChatBody(messageId: Self.chatId, displayDigest: Self.digest, text: nil, asCommand: false, holdMs: 3000)
        #expect(String(decoding: CanonicalJSON.encode(chat.json), as: UTF8.self)
            == #"{"as_command":false,"display_digest":"\#(Self.digest)","hold_ms":3000,"message_id":"\#(Self.chatId)","text":null}"#)
    }

    @Test func theDialogCallsKeepTheirShape() {
        let reply = Endpoint.reply(itemId: "qna:2b3b5c56de32", body: ReplyBody(
            messageId: Self.replyId, text: "x", displayDigest: Self.digest, holdMs: 0))
        #expect(reply.method == "POST" && reply.path == "/v1/items/qna:2b3b5c56de32/reply" && reply.idempotent)
        #expect(reply.journal?.id == Self.replyId && reply.journal?.kind == .message)
        let chat = Endpoint.heldChat(itemId: "qna:4e7a1c9b0d2f", body: HeldChatBody(
            messageId: Self.chatId, displayDigest: Self.digest, text: "Run only the fast tests.", asCommand: false, holdMs: 0))
        #expect(chat.path == "/v1/items/qna:4e7a1c9b0d2f/chat" && chat.journal?.kind == .message)
    }

    @Test func aHeldChatsAcceptanceCarriesItsChat() throws {
        let json = #"{"hold_id":"6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b","due_at":"2026-11-07T22:20:08.123Z","op":"chat","target":"qna:4e7a1c9b0d2f","answer_id":null,"message_id":"\#(Self.chatId)","replayed":false,"receipt":{"state":"held","code":"no_then_chat","text":"No, then chat · ingest-worker-2 · Undo","at":null},"chat_id":"chat:c3d4e5f6-1794010000"}"#
        let held = try WireCoding.decoder.decode(HoldAccepted.self, from: Data(json.utf8))
        #expect(held.op == .chat && held.op.isKnown && held.chatId == "chat:c3d4e5f6-1794010000")
        #expect(held.receipt?.code == "no_then_chat" && held.messageId == Self.chatId && held.answerId == nil)
        let reply = try WireCoding.decoder.decode(HoldAccepted.self, from: Data(json.replacingOccurrences(of: #","chat_id":"chat:c3d4e5f6-1794010000""#, with: "").utf8))
        #expect(reply.chatId == nil)
    }

    @Test func routerCapabilitiesDecodeAndAreAbsentAsNil() throws {
        let copy = try WireCoding.decoder.decode(RouterCopy.self, from: Data(#"{"commit":null,"approved_at":null,"commits_since":0,"files_changed":0,"drift":false,"capabilities":{"r1":true,"r2":true,"r6":false,"r8":true}}"#.utf8))
        #expect(copy.capabilities == RouterCapabilities(r1: true, r2: true, r6: false, r8: true))
        #expect(copy.capabilities?.noThenChat == false, "a four-key copy fails closed")
        let five = try WireCoding.decoder.decode(RouterCopy.self, from: Data(#"{"commit":null,"approved_at":null,"commits_since":0,"files_changed":0,"drift":false,"capabilities":{"r1":true,"r2":true,"r6":true,"r8":true,"no_then_chat":true}}"#.utf8))
        #expect(five.capabilities == RouterCapabilities(r1: true, r2: true, r6: true, r8: true, noThenChat: true))
        let old = try WireCoding.decoder.decode(RouterCopy.self, from: Data(#"{"commit":null,"approved_at":null,"commits_since":0,"files_changed":0,"drift":false}"#.utf8))
        #expect(old.capabilities == nil)
    }

    /// Review Focus 3: a Reply's and a held Chat's ids reach the journal before they are sent, so the audit's next sync finds them.
    @Test func replyAndHeldChatIdsAreJournalled() async throws {
        let store = try InboxStore.inMemory(), t = ScriptedTransport()
        t.on("POST", "/v1/items/qna:2b3b5c56de32/reply", status: 202, json: #"{"hold_id":"6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b","due_at":"2026-11-07T22:20:08.123Z","op":"reply","target":"qna:2b3b5c56de32","answer_id":null,"message_id":"\#(Self.replyId)","replayed":false,"receipt":null}"#)
        t.on("POST", "/v1/items/qna:4e7a1c9b0d2f/chat", status: 422, json: #"{"error":{"code":"chat_unavailable","reason":"Chat with this session in the pane for now.","args":{},"retry_after_s":null}}"#)
        let client = GatewayClient(transport: t, identity: TestIdentity(), journal: store, now: { Date() })
        _ = try await client.call(.reply(itemId: "qna:2b3b5c56de32", body: ReplyBody(
            messageId: Self.replyId, text: "x", displayDigest: Self.digest, holdMs: 0)))
        _ = try? await client.call(.heldChat(itemId: "qna:4e7a1c9b0d2f", body: HeldChatBody(
            messageId: Self.chatId, displayDigest: Self.digest, text: nil, asCommand: false, holdMs: 0)))
        #expect(try store.contains(Self.replyId) && store.contains(Self.chatId))
    }

    /// C1.5: `answered_chat` is John's own answer, as `answered_text` is.
    @Test func answeredChatIsAnAnswerInTheHistory() {
        let now = Date(timeIntervalSince1970: 1_794_090_005), zone = TimeZone(identifier: "America/Los_Angeles")!
        let items = ["answered_text": "Answered (text)", "answered_chat": "Continued in the chat"].map { code, text in
            var item = Fixtures.streamBasicItems().first { $0.id == "qna:2b3b5c56de32" }!
            item.id = code == "answered_text" ? "qna:aaaaaaaaaaaa" : "qna:bbbbbbbbbbbb"
            item.stream = nil; item.state = .answered
            item.reason = Reason(code: code, text: text, at: WireTime(date: now))
            return item
        }
        #expect(History.recentlyAnswered(items).count == 2)
        #expect(History.todayLine(items, answerDurationsMs: [], now: now, timeZone: zone).contains("2 answered"))
    }
}
