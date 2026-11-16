import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// The chat's side of the handover of what it showed (C3.4, C8.3, C8.4; CC-74), on the manifest `handover-basic`, whose
/// fake gateway captures as hera does and whose director takes a turn written under the surface's newest question and
/// holds one written under any other message: a reply and a Send again under the newest message are taken; a message
/// that leaves the outbox after the session has said more is held, never put to the later message; a reply under a
/// page that the director does not hold is sent by hera's direct route (CC-75); and one that names no message reads
/// `Held: nothing sent` with Send again, the app sending nothing by itself.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20).
@MainActor @Suite struct HandoverChatContractTests {
    let clock = TestClock()

    /// A chat model and what it was built from.
    struct Chat {
        let model: ChatModel
        let fake: FakeGateway
        let flow: AnswerFlow
        let client: GatewayClient
        let store: InboxStore
        let outbox: Outbox
        let knobs: ChatModelContractTests.Knobs
    }

    // MARK: Helpers

    /// `handover-basic`'s chat as a sync of `fake` brings it into `store`, and its model over that store, loaded: as
    /// `SendAgainContractTests.open` builds one. The flow reads its connection from `knobs`, live when none is given, and
    /// its `hold_ms` is 3000. A fake and a store of its own are made when none is given.
    func open(
        _ fake: FakeGateway? = nil, store: InboxStore? = nil, knobs: ChatModelContractTests.Knobs? = nil
    ) async throws -> Chat {
        let clock = self.clock
        let fake = fake ?? FakeGateway(fixture: "handover-basic", now: { clock.now })
        let knobs = knobs ?? ChatModelContractTests.Knobs(.live(lastHeard: clock.now))
        let store = try store ?? InboxStore.inMemory(), outbox = Outbox(store: store)
        let client = GatewayClient(transport: fake, identity: TestIdentity(), journal: store, now: { clock.now })
        try await sync(client, into: store)
        let chat = try #require(try store.item(id: HandoverIDs.chat))
        let flow = AnswerFlow(
            client: client, outbox: outbox, holdMs: { 3000 }, connection: { knobs.connection }, now: { clock.now },
            timeZone: losAngeles)
        let model = ChatModel(
            chat: chat, client: client, store: store, flow: flow, outbox: outbox, now: { clock.now }, timeZone: losAngeles)
        await model.load()
        return Chat(model: model, fake: fake, flow: flow, client: client, store: store, outbox: outbox, knobs: knobs)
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

    /// What a sync change brings `c`: one sync into its store, its holds to the flow, and the store's messages of the
    /// chat to the model.
    func refresh(_ c: Chat) async throws {
        c.flow.holdsChanged(try await sync(c.client, into: c.store))
        c.model.messagesChanged(try c.store.messages(chatId: HandoverIDs.chat))
    }

    /// Moves the clock on by `seconds`, and `c`'s gateway to it.
    func advance(_ c: Chat, _ seconds: TimeInterval) {
        clock.advance(seconds)
        c.fake.advance(to: clock.now)
    }

    /// The JSON bodies of the POSTs that reached `c`'s gateway on a path that ends with `suffix`, in order.
    func bodies(_ c: Chat, _ suffix: String) -> [[String: Any]] {
        c.fake.requests.filter { $0.method == "POST" && $0.path.hasSuffix(suffix) }
            .map { (try? JSONSerialization.jsonObject(with: $0.body) as? [String: Any]) ?? [:] }
    }

    // MARK: Under the newest message

    @Test func theChatListsTheRowMessagesAndAReplyUnderTheNewestIsTaken() async throws {
        let c = try await open()
        #expect(c.model.entries.map(\.id) == [HandoverIDs.opening, HandoverIDs.later, HandoverIDs.heldTurn, HandoverIDs.shown])
        #expect(ChatModel.shownMessageId(in: c.model.entries) == "m-2004" && c.model.quickReplies == ["Yes", "No"])
        await c.model.sendQuickReply("Yes")
        let sent = try #require(bodies(c, "/messages").last), id = try #require(sent["message_id"] as? String)
        #expect(sent["shown_message_id"] as? String == "m-2004" && c.fake.captured(id) == HandoverIDs.shownName)
        advance(c, 3); advance(c, 1); try await refresh(c)
        let mine = try #require(message(id, in: c.model.entries))
        #expect(mine.delivery?.state == .sent && mine.delivery?.line == "Sent 14:20:09" && mine.delivery?.resend == false)
        #expect(c.model.entries.last?.id == id && ChatModel.shownMessageId(in: c.model.entries) == "m-2004")
        // Send again on the fixture's held turn, in a chat where no other turn is under way, names the same message, and the
        // director takes it. (In the chat above hera would have it wait for the turn just taken and hold it as superseded once
        // the session answered `Yes`, C8.4; the fake models no reply.)
        let d = try await open()
        await d.model.resend(HandoverIDs.heldTurn)
        let again = try #require(bodies(d, "/resend").last), resendId = try #require(again["resend_id"] as? String)
        #expect(again["shown_message_id"] as? String == "m-2004" && d.fake.captured(resendId) == HandoverIDs.shownName)
        advance(d, 3); advance(d, 1); try await refresh(d)
        #expect(message(resendId, in: d.model.entries)?.delivery?.line == "Sent 14:20:13")
        #expect(message(HandoverIDs.heldTurn, in: d.model.entries)?.delivery?.resend == false)
    }

    // MARK: Under a message the session has moved past

    /// Review Focus 1.
    @Test func aMessageSentLateFromTheOutboxIsNotPutToAMessageThatCameAfterItsTap() async throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent("handover-chat-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: directory) }
        let clock = self.clock
        let fake = FakeGateway(fixture: "handover-basic", now: { clock.now })
        // Offline at the tap, in a scope of its own, so that its store is let go before the app is started again.
        let entry: OutboxEntry
        do {
            let c = try await open(
                fake, store: .open(at: directory, protector: NoProtection()),
                knobs: ChatModelContractTests.Knobs(.offline(lastSynced: clock.now)))
            c.model.draft = "Migrate tonight."
            await c.model.send()
            #expect(c.model.line == "Queued: sends when hera answers" && bodies(c, "/messages").isEmpty)
            entry = try #require(try c.outbox.all().first)
            #expect(entry.shownMessageId == "m-2004")
        }
        let newer = fake.discussionSays(
            HandoverIDs.chat, source: "later:\(HandoverIDs.discussion):0a1b2c3d4e5f6a7b",
            text: "Two more files fail.\n\nStop the migration?", ask: "Stop the migration?")
        // The app is started again five minutes on, live: its sync brings `newer`.
        clock.advance(300)
        fake.advance(to: clock.now)
        let c = try await open(fake, store: .open(at: directory, protector: NoProtection()))
        #expect(ChatModel.shownMessageId(in: c.model.entries) == newer && newer != "m-2004")
        #expect(try c.outbox.all().map(\.id) == [entry.id])
        await c.flow.flush()
        let sent = bodies(c, "/messages")
        #expect(sent.count == 1 && sent.first?["message_id"] as? String == entry.id)
        #expect(sent.first?["shown_message_id"] as? String == "m-2004" && fake.captured(entry.id) == HandoverIDs.shownName)
        advance(c, 3); advance(c, 1); try await refresh(c)
        let mine = try #require(message(entry.id, in: c.model.entries))
        #expect(mine.delivery?.state == .heldUnsent && mine.delivery?.line == "Held: nothing sent" && mine.delivery?.resend == true)
        // Nothing was typed under `Stop the migration?`.
        #expect(c.model.entries.allSatisfy { entry in
            if case .message(let listed, _) = entry { listed.delivery?.state != .sent } else { true }
        })
        // Send again names what the chat lists at its own tap, and the director takes it.
        await c.model.resend(entry.id)
        let again = try #require(bodies(c, "/resend").last), resendId = try #require(again["resend_id"] as? String)
        #expect(again["shown_message_id"] as? String == newer)
        advance(c, 3); advance(c, 1); try await refresh(c)
        let resent = try #require(message(resendId, in: c.model.entries))
        #expect(resent.delivery?.state == .sent && resent.delivery?.line == "Sent 14:25:13")
    }

    // MARK: Under a message the director does not hold

    /// John's decision of 2026-11-15 (C3.4, CC-75), in place of rulings 4 and 15: the app names the page as it names
    /// any newest message, and hera sends the reply by the direct route. The app does nothing of its own for it.
    @Test func aReplyUnderAPageTheDirectorDoesNotHoldIsSentByTheDirectRoute() async throws {
        let c = try await open()
        c.fake.proseQuestion(
            session: HandoverIDs.session, detail: "Which window, 22:00 or 02:00?", ask: "Which window, 22:00 or 02:00?")
        try await refresh(c)
        let page = try #require(ChatModel.shownMessageId(in: c.model.entries))
        #expect(page == c.model.entries.last?.id && page != "m-2004")
        c.model.draft = "02:00."
        await c.model.send()
        let sent = try #require(bodies(c, "/messages").last), id = try #require(sent["message_id"] as? String)
        #expect(sent["shown_message_id"] as? String == page && c.fake.captured(id) == "other")
        #expect(c.fake.capturedKind(id) == "not_directors")
        advance(c, 3); advance(c, 1); try await refresh(c)
        let mine = try #require(message(id, in: c.model.entries))
        #expect(mine.delivery?.state == .sent && mine.delivery?.line == "Sent; no reply matched yet" && mine.delivery?.resend == false)
        #expect(mine.binding == nil)
        // The app shows hera's line and no other, and sent nothing by itself.
        #expect(c.model.line == nil && bodies(c, "/messages").count == 1 && bodies(c, "/resend").isEmpty)
        // The session's reply joins the chat, and is what the next message names.
        c.fake.sessionReplies(HandoverIDs.session, text: "02:00 it is.")
        try await refresh(c)
        #expect(message(id, in: c.model.entries)?.delivery?.state == .replied)
        let reply = try #require(ChatModel.shownMessageId(in: c.model.entries))
        #expect(reply != page && reply == c.model.entries.last?.id)
    }

    /// A tap made while the chat lists no agent message names none: hera hands it over as `other`, and it is held,
    /// never typed by the direct route (C3.4; ruling 17).
    @Test func aReplyThatNamesNoMessageReadsHeldWithSendAgain() async throws {
        let c = try await open()
        let id = Ids.newUUID()
        _ = try await c.client.call(.postMessage(chatId: HandoverIDs.chat, body: MessageBody(
            messageId: id, text: "Yes.", asCommand: false, confirm: nil, holdMs: 3000, shownMessageId: nil)))
        #expect(c.fake.captured(id) == "other" && c.fake.capturedKind(id) == "none")
        advance(c, 3); advance(c, 1); try await refresh(c)
        let mine = try #require(message(id, in: c.model.entries))
        #expect(mine.delivery?.state == .heldUnsent && mine.delivery?.line == "Held: nothing sent" && mine.delivery?.resend == true)
    }
}
