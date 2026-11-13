import Foundation
import Testing
@testable import AgentInboxCore
import AgentInboxFixtures

@MainActor @Suite struct SideModelsTests {
    func client(_ t: any HTTPTransport) -> GatewayClient {
        GatewayClient(transport: t, identity: TestIdentity(), journal: nil, now: { Date(timeIntervalSince1970: 1_794_090_005) })
    }
    @Test func attachCommands() {
        #expect(AttachCommand.make(host: "hera", sessionId: "48d63b54-1793914207") == "agent-deck session attach 48d63b54-1793914207")
        #expect(AttachCommand.make(host: "andoria-08", sessionId: "c3d4e5f6-1794010000") == "ssh -t andoria-08 agent-deck session attach c3d4e5f6-1794010000")
    }
    @Test func paneRefreshesEveryTwoSeconds() async {
        final class Sleeps: @unchecked Sendable { var d: [Duration] = [] }
        let s = Sleeps(); let t = ScriptedTransport()
        t.on("GET", "/v1/sessions/c3d4e5f6-1794010000/pane", status: 200, json: #"{"session_id": "c3d4e5f6-1794010000", "text": "$ make test", "captured_at": "2026-11-07T22:20:05.000Z", "lines": 1}"#)
        t.on("GET", "/v1/sessions/c3d4e5f6-1794010000/pane", status: 503, json: #"{"error": {"code": "host_unreachable", "reason": "andoria-08 unreachable: answer when it is back.", "args": {}, "retry_after_s": null}}"#)
        let m = PaneModel(client: client(t), sessionId: "c3d4e5f6-1794010000", sleep: { s.d.append($0); if s.d.count == 2 { throw CancellationError() } })
        await m.run()
        #expect(m.text == "$ make test" && m.line == "andoria-08 unreachable: answer when it is back." && s.d == [.seconds(2), .seconds(2)])
    }
    @Test func rosterSignsWithRosterAndNeverRevokesItself() async {
        let t = ScriptedTransport()
        t.on("POST", "/v1/devices/111111111111/approve", status: 200, json: #"{"device": {"device_id": "111111111111", "name": "iPad", "platform": "ipados", "key_storage": "secure-enclave", "state": "active", "awaiting": [], "paired_at": null, "revoked_at": null, "approved_by": "device:7c1e2b9a40d3", "sig_key_sha256": "", "roster_key_sha256": "", "build": null}}"#)
        let m = RosterModel(client: client(t), ownDeviceId: "7c1e2b9a40d3")
        func dev(_ id: String) -> Device { Device(deviceId: id, name: "x", platform: "ios", keyStorage: "secure-enclave", state: .pending, awaiting: ["device"], pairedAt: nil, revokedAt: nil, approvedBy: nil, sigKeySha256: "", rosterKeySha256: "", build: nil) }
        #expect(await m.approve(dev("111111111111")))
        #expect(t.sent.last?.request.headers["Signature-Input"]?.contains(#"keyid="7c1e2b9a40d3.roster""#) == true)
        #expect(await !m.revoke(dev("7c1e2b9a40d3")) && m.line == "Revoke this device from another one, or at hera." && t.sent.count == 1)
    }
    @Test func conductorsAndReviews() async throws {
        let fake = FakeGateway(now: { Date(timeIntervalSince1970: 1_794_090_005) })
        let f = FleetModel(
            client: client(fake), now: { Date(timeIntervalSince1970: 1_794_090_005) }, offlineLine: { Lines.offline(lastSynced: nil) },
            mayRead: { true })
        await f.show(.fleet)
        #expect(f.snapshot?.conductors.map(\.name).contains("director") == true)
        let r = ReviewModel(kind: .router, client: client(fake)); await r.load()
        #expect(!r.commits.isEmpty)
        // Ruling on Task 28's `r.commits[0]` (Task 30b): `try #require` fails this test alone when nothing is offered, where
        // an index stopped the whole run. The phone approves the review's head (F5).
        let head = try #require(r.approvable)
        #expect(await r.approve(head))
    }
}
