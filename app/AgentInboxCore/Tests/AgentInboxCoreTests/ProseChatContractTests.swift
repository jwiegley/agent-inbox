import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// A prose question as its session's chat (C1.3's CC-9, C3.4, §7.2, §7.3), on the manifest `dialog-basic`: the prose chat
/// takes text by the direct route, its messages show the lines hera wrote, a session only the scanner names needs the pane,
/// as does a prose notice with no session, and an empty chat out of the stream offers Next and leaves without a write.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20).
@MainActor @Suite struct ProseChatContractTests {
    let clock = TestClock()
    let zone = TimeZone(identifier: "America/Los_Angeles")!
    let proseChat = "chat:0a1b2c3d-1794000000"

    /// A chat model and what it was built from.
    struct Chat {
        let model: ChatModel
        let fake: FakeGateway
        let flow: AnswerFlow
    }

    // MARK: Helpers

    func fake() -> FakeGateway { FakeGateway(fixture: "dialog-basic", now: { [clock] in clock.now }) }

    /// The chat `chatId` as a sync of `fake` brings it into a store, `change` made to its snapshot, and its model over that
    /// store, loaded: as `ChatModelContractTests` builds one, its store filled from the fake's log. `before` runs against
    /// the fake's client before the sync, as a call that makes the chat.
    func open(
        _ chatId: String, _ fake: FakeGateway, _ change: (inout Item) -> Void = { _ in },
        before: (GatewayClient) async throws -> Void = { _ in }
    ) async throws -> Chat {
        let clock = self.clock
        let store = try InboxStore.inMemory(), outbox = Outbox(store: store)
        let client = GatewayClient(transport: fake, identity: TestIdentity(), journal: store, now: { clock.now })
        try await before(client)
        let page = try await client.call(.sync(
            after: 0, limit: 500, auditAfter: 0, build: BuildReport(commit: "dev", profileExpiresAt: nil)))
        var items: [Item] = [], messages: [ChatMessage] = []
        for event in page.events.compactMap(\.value) {
            switch event.payload {
            case .item(let item): items.append(item)
            case .message(let message): messages.append(message)
            default: break
            }
        }
        try store.apply(SyncBatch(
            items: items, messages: messages, holds: [], roster: nil, next: page.next, counts: nil, health: nil, audit: nil))
        var chat = try #require(try store.item(id: chatId))
        change(&chat)
        let flow = AnswerFlow(
            client: client, outbox: outbox, holdMs: { 3000 }, connection: { .live(lastHeard: clock.now) },
            now: { clock.now }, timeZone: zone)
        let model = ChatModel(
            chat: chat, client: client, store: store, flow: flow, outbox: outbox, now: { clock.now }, timeZone: zone)
        await model.load()
        return Chat(model: model, fake: fake, flow: flow)
    }

    /// The message `id` among `entries`.
    func message(_ id: String, in entries: [ChatEntry]) -> ChatMessage? {
        for case .message(let message, _) in entries where message.messageId == id { return message }
        return nil
    }

    func posts(_ fake: FakeGateway) -> [String] {
        fake.requests.filter { $0.method == "POST" }.map(\.path)
    }

    /// The stream-basic notice `page:0123…`, `change` made to it.
    func notice(_ change: (inout Item) -> Void) -> Item {
        var item = Fixtures.streamBasicItems().first { $0.id == "page:0123456789abcdef0123456789abcdef" }!
        change(&item)
        return item
    }

    func bar(_ item: Item) -> AnswerBar {
        ItemScreen.make(
            item: item, displayedDigest: nil, now: Date(timeIntervalSince1970: 1_794_090_005), timeZone: zone, size: .standard
        ).bar
    }

    // MARK: The direct route

    @Test func aProseChatTakesTextOnTheDirectRoute() async throws {
        let c = try await open(proseChat, fake())
        #expect(c.model.bottom == .doneForNow)
        let firstAgent = c.model.entries.lazy.compactMap { entry -> ChatMessage? in
            if case .message(let message, _) = entry, message.from == .agent { message } else { nil }
        }.first
        #expect(firstAgent?.ask
            == "Which constraints matter to you for the archive format: size, append speed, or ease of reading by hand?")
        c.model.draft = "Append speed most, size least. Keep it greppable."
        #expect(c.model.bottom == .send)
        await c.model.send()
        #expect(posts(c.fake) == ["/v1/chats/\(proseChat)/messages"])
        #expect(c.flow.strip?.text == "Message to ares-pipeline · Undo")
        #expect(c.model.draft.isEmpty && c.model.bottom == .next)
    }

    @Test func aDirectRoutesLinesShowAsHeraWroteThem() async throws {
        let c = try await open(proseChat, fake())
        let queued = message("6c7d8e9f-0a1b-4c2d-9e3f-4a5b6c7d8e9f", in: c.model.entries)
        #expect(queued?.delivery?.line == "Queued; the session is working")
        let notSent = message("5b6c7d8e-9f0a-4b1c-8d2e-3f4a5b6c7d8e", in: c.model.entries)
        #expect(notSent?.delivery?.line == "Not sent: the session is working" && notSent?.delivery?.resend == true)
        let dividers = c.model.entries.compactMap { entry -> String? in
            if case .divider(_, let text) = entry { text } else { nil }
        }
        #expect(dividers == [Lines.sessionRestarted("14:10")])
    }

    // MARK: What needs the pane

    @Test func aScannerOnlySessionsChatNeedsThePane() async throws {
        let c = try await open(proseChat, fake()) {
            $0.chat?.route = .pane
            $0.marks.needsPane = "Answer in the pane"
        }
        #expect(c.model.bottom == .needsPane("Answer in the pane"))
    }

    @Test func aProseNoticeWithNoSessionNeedsThePane() {
        let prose = notice {
            $0.asker.sessionId = nil
            $0.marks.needsPane = "Answer in the pane"
        }
        #expect(prose.kind == .notice && prose.source == .page)
        #expect(bar(prose) == .needsPane(reason: "Answer in the pane"))
        let superseded = notice {
            $0.stream = nil
            $0.reason = Reason(code: "superseded", text: "Superseded", at: WireTime(string: "2026-11-07T22:15:00.000Z")!)
        }
        #expect(bar(superseded) == .resolved(line: "Superseded"))
    }

    // MARK: An empty chat out of the stream

    /// Review Focus 4.
    @Test func anEmptyChatOutOfTheStreamLeavesWithoutAWrite() async throws {
        let made = "chat:7e8f9a0b-1794020000"
        let c = try await open(made, fake(), before: { client in
            let opened = try await client.call(.openChat(session: "7e8f9a0b-1794020000"))
            #expect(opened.chatId == made && opened.created)
        })
        #expect(c.model.entries.isEmpty)
        #expect(c.model.bottom == .next)
        await c.model.leave()
        #expect(!posts(c.fake).contains("/v1/chats/\(made)/done"))
        #expect(posts(c.fake) == ["/v1/chats"])
        #expect(c.flow.strip == nil)
        c.model.draft = "x"
        #expect(c.model.bottom == .send)
    }
}
