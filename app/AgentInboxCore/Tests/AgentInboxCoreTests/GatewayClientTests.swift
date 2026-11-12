import Foundation
import Testing
@testable import AgentInboxCore
import AgentInboxFixtures

struct TestIdentity: DeviceIdentity {
    func deviceId() async -> String? { "7c1e2b9a40d3" }
    func keys() async throws -> DeviceKeys {
        DeviceKeys(sig: try SoftwareSigningKey(rawScalar: Data(repeating: 0, count: 31) + Data([1])),
                   roster: try SoftwareSigningKey(rawScalar: Data(repeating: 0, count: 31) + Data([2])), storage: .software)
    }
    func signingKey() async throws -> any SigningKey { try await keys().sig }
}

@Suite struct GatewayClientTests {
    let accepted = #"{"hold_id": "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", "due_at": "2026-11-07T22:20:08.123Z", "op": "more", "target": "stq:ingest-steward:ingest-2", "answer_id": null, "message_id": null, "replayed": false}"#
    func client(_ t: ScriptedTransport, journal: (any AnswerJournal)? = nil) -> GatewayClient {
        GatewayClient(transport: t, identity: TestIdentity(), journal: journal, now: { Date(timeIntervalSince1970: 1_794_090_005) })
    }
    func keyId(_ r: HTTPRequest) -> String? { r.headers["Signature-Input"]?.firstMatch(of: /keyid="([^"]+)"/).map { String($0.1) } }

    @Test func signsWithTheRightKey() async throws {
        let t = ScriptedTransport()
        t.on("POST", "/v1/devices/111111111111/approve", status: 200, json: #"{"device": null}"#)
        _ = try? await client(t).call(.sync(after: 0, limit: 500, auditAfter: 0, build: BuildReport(commit: "dev", profileExpiresAt: nil)))
        _ = try? await client(t).call(.approveDevice(id: "111111111111"))
        _ = try? await client(t).call(.pair(PairBody(code: "day6-mTEWr8OgGabwfPAjg", name: "iPhone", platform: "ios", model: "iPhone17,1", os: "26.4", keyStorage: "secure-enclave", sigKey: "", rosterKey: "", build: BuildReport(commit: "dev", profileExpiresAt: nil), rekey: nil)))
        #expect(t.sent.map { keyId($0.request) } == ["7c1e2b9a40d3.sig", "7c1e2b9a40d3.roster",
            "pair:BGsX0fLhLEJH-Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU"])
        #expect(t.sent[0].request.headers["Content-Digest"] == "sha-256=:47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=:")
        #expect(t.sent[0].request.query == "after=0&limit=500&audit_after=0&build=dev")
    }
    @Test func refusalsDecode() async {
        let t = ScriptedTransport()
        t.on("POST", "/v1/items/qna:2b3b5c56de32/read", status: 409, json: #"{"error": {"code": "item_changed", "reason": "Item changed: look again.", "args": {}, "retry_after_s": null}}"#)
        do { _ = try await client(t).call(.read(itemId: "qna:2b3b5c56de32", body: ReadBody(read: true, reason: "read", holdMs: 3000))); Issue.record("no error") }
        catch let GatewayError.refused(status, body) { #expect(status == 409 && body.error.reason == "Item changed: look again.") }
        catch { Issue.record("\(error)") }
    }
    @Test func listenerOrder() {
        var p = ListenerPolicy()
        #expect(p.order() == [.lan, .wg]); p.succeeded(.wg)
        #expect(p.order() == [.wg, .lan] && !p.isHome); p.networkChanged()
        #expect(p.order() == [.lan, .wg]); p.succeeded(.lan); #expect(p.isHome)
    }
    @Test func nonIdempotentWritesAreNeverResentAfterLoss() async {
        let t = ScriptedTransport(); t.fail(.lan, with: .lost)
        await #expect(throws: GatewayError.transport(.lost)) { _ = try await client(t).call(.more(itemId: "stq:ingest-steward:ingest-2", body: HoldBody(holdMs: 3000))) }
        #expect(t.sent.count == 1)
    }
    @Test func writesFailOverWhenNeverDelivered() async throws {
        let t = ScriptedTransport(); t.fail(.lan, with: .notConnected); t.on("POST", "/v1/items/stq:ingest-steward:ingest-2/more", status: 202, json: accepted)
        _ = try await client(t).call(.more(itemId: "stq:ingest-steward:ingest-2", body: HoldBody(holdMs: 3000)))
        #expect(t.sent.map(\.listener) == [.lan, .wg])
    }
    @Test func answersResignOnFailoverAndJournalFirst() async throws {
        final class SentAtRecord: AnswerJournal, @unchecked Sendable {
            let t: ScriptedTransport; let inner = MemoryAnswerJournal(); var sentWhenRecorded: [Int] = []
            init(_ t: ScriptedTransport) { self.t = t }
            func record(_ id: String, kind: JournalKind, at: WireTime) throws { sentWhenRecorded.append(t.sent.count); try inner.record(id, kind: kind, at: at) }
            func contains(_ id: String) throws -> Bool { try inner.contains(id) }
        }
        let t = ScriptedTransport(); t.fail(.lan, with: .lost); let j = SentAtRecord(t)
        t.on("POST", "/v1/items/qna:2b3b5c56de32/answer", status: 202, json: accepted)
        let body = AnswerBody(answerId: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", choice: "1", condition: nil, displayDigest: String(repeating: "a", count: 64),
                              givenAt: WireTime(millis: 0), holdMs: 3000, outbox: false, path: .screen)
        _ = try await client(t, journal: j).call(.answer(itemId: "qna:2b3b5c56de32", body: body))
        #expect(t.sent.count == 2 && t.sent[0].request.body == t.sent[1].request.body)
        #expect(t.sent[0].request.headers["Signature-Input"] != t.sent[1].request.headers["Signature-Input"])
        #expect(try j.contains("0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10") && j.sentWhenRecorded.first == 0)
    }
    @Test func urlErrorMapping() {
        #expect(TransportError.from(URLError(.cannotConnectToHost)) == .notConnected)
        #expect(TransportError.from(URLError(.timedOut)) == .lost)
        #expect(TransportError.from(URLError(.networkConnectionLost)) == .lost)
        #expect(TransportError.from(URLError(.cancelled)) == .pinMismatch)
    }
}
