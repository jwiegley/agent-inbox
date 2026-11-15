import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// A chat begun with any session (C3.4 "`POST /v1/chats`", §7.8; ruling 1 of 2026-11-12), on the manifest `dialog-basic`:
/// a session hera's catalog lists opens its chat, one it does not list shows hera's reason as it stands, and a call no answer
/// that could be read came back from shows the offline line; the conductors open theirs by the same call.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20).
@MainActor @Suite struct SessionChatContractTests {
    let clock = TestClock()
    static let offline = "Offline · last synced 14:20"

    func fake() -> FakeGateway { FakeGateway(fixture: "dialog-basic", now: { [clock] in clock.now }) }

    func client(_ t: any HTTPTransport) -> GatewayClient {
        GatewayClient(transport: t, identity: TestIdentity(), journal: nil, now: { [clock] in clock.now })
    }

    func opens(_ fake: FakeGateway) -> [HTTPRequest] {
        fake.requests.filter { $0.method == "POST" && $0.path == "/v1/chats" }
    }

    /// `ingest-worker-5`, which asks the prose yes/no, opens its chat; a session the catalog does not list gets hera's
    /// `chat_unavailable` reason; and with both listeners lost, the offline line.
    @Test func anyListedSessionOpensItsChat() async throws {
        let fake = fake(), client = client(fake)
        let opened = await SessionChat.open(session: "7e8f9a0b-1794020000", client: client, offlineLine: { Self.offline })
        #expect(opened.chatId == "chat:7e8f9a0b-1794020000" && opened.line == nil)
        let unlisted = await SessionChat.open(session: "ffffffff-1790000000", client: client, offlineLine: { Self.offline })
        #expect(unlisted.chatId == nil && unlisted.line == "Chat with this session in the pane for now.")
        fake.fail(.lan, with: .lost, times: 1)
        fake.fail(.wg, with: .lost, times: 1)
        let lost = await SessionChat.open(session: "7e8f9a0b-1794020000", client: client, offlineLine: { Self.offline })
        #expect(lost.chatId == nil && lost.line == Self.offline)
        #expect(opens(fake).map { String(decoding: $0.body, as: UTF8.self) }
            == [#"{"session":"7e8f9a0b-1794020000"}"#, #"{"session":"ffffffff-1790000000"}"#])
    }

    /// The director's chat opens through the same call: one `POST /v1/chats`, and the chat hera names.
    @Test func theConductorsOpenTheirsTheSameWay() async throws {
        let fake = fake()
        let model = FleetModel(client: client(fake), now: { [clock] in clock.now }, offlineLine: { Self.offline }, mayRead: { true })
        await model.show(.fleet)
        let director = try #require(model.snapshot?.conductors.first { $0.name == "director" })
        #expect(await model.openChat(session: director.sessionId) == "chat:0d1e2c3f-1793990000")
        #expect(opens(fake).count == 1 && model.line == nil)
    }
}
