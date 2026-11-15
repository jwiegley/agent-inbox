import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// Send again (C3.4 "`POST /v1/chats/{chat_id}/messages/{message_id}/resend`", CC-20, §7.7), on the manifest `dialog-basic`'s
/// prose chat: the message `Not sent: the session is working` goes again as a held write under a new `resend_id`, which
/// becomes John's new message, its Undo putting nothing back in the composer; hera's refusals show as hera wrote them.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20).
@MainActor @Suite struct SendAgainContractTests {
    let clock = TestClock()
    let zone = TimeZone(identifier: "America/Los_Angeles")!
    let proseChat = "chat:0a1b2c3d-1794000000"
    /// John's message `Keep it greppable.`, `held_unsent` with Send again.
    let notSent = "5b6c7d8e-9f0a-4b1c-8d2e-3f4a5b6c7d8e"
    /// John's message `Append speed most.`, `sent`, which offers no Send again.
    let queued = "6c7d8e9f-0a1b-4c2d-9e3f-4a5b6c7d8e9f"

    /// A chat model and what it was built from.
    struct Chat {
        let model: ChatModel
        let fake: FakeGateway
        let flow: AnswerFlow
        let client: GatewayClient
        let store: InboxStore
    }

    // MARK: Helpers

    /// The prose chat as a sync of the fake brings it into a store, and its model over that store, loaded: as
    /// `ProseChatContractTests` builds one.
    func open() async throws -> Chat {
        let clock = self.clock
        let fake = FakeGateway(fixture: "dialog-basic", now: { clock.now })
        let store = try InboxStore.inMemory(), outbox = Outbox(store: store)
        let client = GatewayClient(transport: fake, identity: TestIdentity(), journal: store, now: { clock.now })
        try await sync(client, into: store)
        let chat = try #require(try store.item(id: proseChat))
        let flow = AnswerFlow(
            client: client, outbox: outbox, holdMs: { 3000 }, connection: { .live(lastHeard: clock.now) },
            now: { clock.now }, timeZone: zone)
        let model = ChatModel(
            chat: chat, client: client, store: store, flow: flow, outbox: outbox, now: { clock.now }, timeZone: zone)
        await model.load()
        return Chat(model: model, fake: fake, flow: flow, client: client, store: store)
    }

    /// One sync of hera's whole log into `store`; returns its holds, each at its latest state.
    @discardableResult
    func sync(_ client: GatewayClient, into store: InboxStore) async throws -> [Hold] {
        let page = try await client.call(.sync(
            after: 0, limit: 500, auditAfter: 0, build: BuildReport(commit: "dev", profileExpiresAt: nil)))
        var items: [Item] = [], messages: [ChatMessage] = [], holds: [String: Hold] = [:]
        for event in page.events.compactMap(\.value) {
            switch event.payload {
            case .item(let item): items.append(item)
            case .message(let message): messages.append(message)
            case .hold(let hold): holds[hold.holdId] = hold
            default: break
            }
        }
        let latest = holds.keys.sorted().compactMap { holds[$0] }
        try store.apply(SyncBatch(
            items: items, messages: messages, holds: latest, roster: nil, next: page.next, counts: nil, health: nil, audit: nil))
        return latest
    }

    /// The message `id` among `entries`.
    func message(_ id: String, in entries: [ChatEntry]) -> ChatMessage? {
        for case .message(let message, _) in entries where message.messageId == id { return message }
        return nil
    }

    func resendPosts(_ fake: FakeGateway) -> [HTTPRequest] {
        fake.requests.filter { $0.method == "POST" && $0.path.hasSuffix("/resend") }
    }

    // MARK: Accepted

    @Test func sendAgainIsHeldUnderANewIdAndUndoReturnsNothing() async throws {
        let c = try await open()
        #expect(message(notSent, in: c.model.entries)?.delivery?.resend == true)
        await c.model.resend(notSent)
        let posts = resendPosts(c.fake)
        #expect(posts.map(\.path) == ["/v1/chats/\(proseChat)/messages/\(notSent)/resend"])
        let sent = try #require(posts.first)
        let body = try #require(try JSONSerialization.jsonObject(with: sent.body) as? [String: Any])
        let resendId = try #require(body["resend_id"] as? String)
        #expect(Ids.isUUID(resendId) && resendId == resendId.lowercased() && resendId != notSent)
        #expect(Set(body.keys) == ["resend_id", "hold_ms", "shown_message_id"] && body["hold_ms"] as? Int == 3000)
        #expect(c.model.line == nil && c.flow.strip?.text == "Message to ares-pipeline · Undo")

        try await sync(c.client, into: c.store)
        c.model.messagesChanged(try c.store.messages(chatId: proseChat))
        let again = try #require(message(resendId, in: c.model.entries))
        #expect(again.from == .john && again.text == "Keep it greppable." && again.delivery?.state == .inHold)
        #expect(message(notSent, in: c.model.entries)?.delivery?.resend == false)

        await c.flow.undo()
        c.flow.holdsChanged(try await sync(c.client, into: c.store))
        c.model.messagesChanged(try c.store.messages(chatId: proseChat))
        #expect(c.model.draft == "" && c.flow.strip == nil)
        // The undone message is hera's `cancelled`, which the chat does not list; the original offers Send again again.
        #expect(try c.store.messages(chatId: proseChat).first { $0.messageId == resendId }?.delivery?.state == .cancelled)
        #expect(message(resendId, in: c.model.entries) == nil)
        #expect(message(notSent, in: c.model.entries)?.delivery?.resend == true)
    }

    // MARK: Refused

    @Test func aSessionNoLongerListedSaysSo() async throws {
        let c = try await open()
        c.fake.script(
            "POST", "/v1/chats/\(proseChat)/messages/\(notSent)/resend", status: 422,
            json: #"{"error": {"code": "resend_needs_pane", "reason": "Not sent: the session is no longer listed.", "args": {}, "retry_after_s": null}}"#)
        await c.model.resend(notSent)
        #expect(c.model.line == "Not sent: the session is no longer listed.")
        #expect(c.flow.strip == nil && c.model.draft == "")
    }

    /// The ruling on Task 3's parked resend_needs_pane: the fake's catalog is the askers of the log's items that are no
    /// chat, so a chat whose session no such item names any more is refused by the fake itself, with hera's line.
    @Test func aSessionNoOtherItemNamesIsNoLongerListed() async throws {
        let c = try await open()
        // The poll, the one item but the chat that names the chat's session, moves to another session.
        let digest = "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a"
        var moved = String(decoding: Fixtures.data("c17-poll-r6"), as: UTF8.self)
            .replacingOccurrences(of: "0a1b2c3d-1794000000", with: "9f8e7d6c-1794030000")
        let movedItem = try WireCoding.decoder.decode(Item.self, from: Data(moved.utf8))
        moved = moved.replacingOccurrences(of: digest, with: try #require(DisplayDigest.compute(for: movedItem)))
        c.fake.emit(#"{"seq": 1012, "at": "2026-11-07T22:20:00.000Z", "type": "item", "data": \#(moved)}"#)
        await c.model.resend(notSent)
        #expect(c.model.line == "Not sent: the session is no longer listed.")
        #expect(resendPosts(c.fake).count == 1 && c.flow.strip == nil)
    }

    @Test func nothingToSendAgainShowsHerasLine() async throws {
        let c = try await open()
        #expect(message(queued, in: c.model.entries)?.delivery?.resend == false)
        await c.model.resend(queued)
        #expect(resendPosts(c.fake).map(\.path) == ["/v1/chats/\(proseChat)/messages/\(queued)/resend"])
        #expect(c.model.line == "Nothing to send again.")
        #expect(c.flow.strip == nil)
    }
}
