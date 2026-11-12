import Foundation
import Testing
@testable import AgentInboxCore
import AgentInboxFixtures

@MainActor @Suite struct ChatModelTests {
    let clock = TestClock()
    func item(_ id: String) -> Item { Fixtures.streamBasicItems().first { $0.id == id }! }
    func model(_ chatId: String, _ t: any HTTPTransport) async throws -> ChatModel {
        let store = try InboxStore.inMemory(), outbox = Outbox(store: store), clock = self.clock
        let client = GatewayClient(transport: t, identity: TestIdentity(), journal: store, now: { clock.now })
        let page = try await client.call(.messages(chatId: chatId, before: nil, limit: 200))
        try store.apply(SyncBatch(items: [], messages: page.messages.compactMap(\.value), holds: [], roster: nil, next: 0, counts: nil, health: nil, audit: nil))
        let flow = AnswerFlow(client: client, outbox: outbox, holdMs: { 3000 }, connection: { .live(lastHeard: clock.now) }, now: { clock.now }, timeZone: .gmt)
        let m = ChatModel(chat: item(chatId), client: client, store: store, flow: flow, outbox: outbox, now: { clock.now }, timeZone: .gmt)
        await m.load(); return m
    }

    @Test func entriesUnreadAndBottom() async throws {
        let m = try await model("chat:48d63b54-1793914207", FakeGateway(now: { [clock] in clock.now }))
        // The fixture's six messages: three only `GET /v1/chats/{id}/messages` serves, and the three the log carries (M46).
        #expect(m.entries.count == 6 && m.firstUnreadID != nil && m.bottom == .doneForNow && m.quickReplies == ["Yes", "No"])
        m.draft = "Yes, migrate it."; #expect(m.bottom == .send && m.quickReplies.isEmpty)
        await m.send(); #expect(m.bottom == .next && m.draft.isEmpty)
        try m.markSeen(); await m.load(); #expect(m.firstUnreadID == nil)
    }
    @Test func controlsNeedAConfirmation() async throws {
        let t = ScriptedTransport()
        t.on("GET", "/v1/chats/chat:48d63b54-1793914207/messages", status: 200, json: #"{"messages": [], "more": false}"#)
        t.on("POST", "/v1/chats/chat:48d63b54-1793914207/messages", status: 422, json: #"{"error": {"code": "confirm_control", "reason": "Confirm: pause ingest-steward: it stops nudging and offering.", "args": {"control": "pause", "effect": "pause ingest-steward: it stops nudging and offering"}, "retry_after_s": null}}"#)
        t.on("POST", "/v1/chats/chat:48d63b54-1793914207/messages", status: 202, json: #"{"hold_id": "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", "due_at": "2026-11-07T22:20:08.123Z", "op": "message", "target": "chat:48d63b54-1793914207", "answer_id": null, "message_id": null, "replayed": false}"#)
        let m = try await model("chat:48d63b54-1793914207", t)
        m.draft = "pause"; await m.send()
        #expect(m.prompt == .control(name: "pause", effect: "pause ingest-steward: it stops nudging and offering") && m.draft == "pause")
        await m.confirmPrompt()
        let posts = t.sent.map(\.request).filter { $0.method == "POST" }.map { try! JSONSerialization.jsonObject(with: $0.body) as! [String: Any] }
        #expect(posts.count == 2 && posts[0]["message_id"] as! String == posts[1]["message_id"] as! String && posts[1]["confirm"] as? String == "pause")
    }
    @Test func sendAgainShowsTheRefusal() async throws {
        let t = ScriptedTransport()
        t.on("GET", "/v1/chats/chat:48d63b54-1793914207/messages", status: 200, json: #"{"messages": [], "more": false}"#)
        t.on("POST", "/v1/chats/chat:48d63b54-1793914207/messages/4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d/resend", status: 422, json: #"{"error": {"code": "resend_needs_pane", "reason": "Session restarted: answer in the pane.", "args": {}, "retry_after_s": null}}"#)
        let m = try await model("chat:48d63b54-1793914207", t)
        await m.resend("4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d")
        #expect(m.line == "Session restarted: answer in the pane.")
    }
    @Test func folding() {
        func msg(_ seq: Int, _ lines: Int) -> ChatMessage {
            ChatMessage(chatId: "chat:x", messageId: "m-\(seq)", seq: seq, rev: 1, from: .agent, via: nil, deviceId: nil, at: WireTime(millis: Int64(seq)),
                        text: (1...lines).map(String.init).joined(separator: "\n"), format: .markdown, ask: nil, binding: nil, divider: nil,
                        afterOtherInput: false, delivery: nil, withheld: false)
        }
        let e = ChatModel.entries(from: [msg(1, 13), msg(2, 13)], timeZone: .gmt)
        #expect(e.map { entry -> Bool? in if case .message(_, let f) = entry { f } else { nil } } == [true, false])
    }
    @Test func paneChatsAndPinnedBars() async throws {
        let m = try await model("page:fedcba9876543210fedcba9876543210", FakeGateway(now: { [clock] in clock.now }))
        #expect(m.bottom == .needsPane("Answer in the pane"))
        var stewardChat = item("chat:48d63b54-1793914207"); stewardChat.asker.steward = "ingest-steward"
        #expect(ChatModel.pinnedItems(for: stewardChat, in: Fixtures.streamBasicItems()).map(\.id) == ["stq:ingest-steward:ingest-2"])
    }
}
