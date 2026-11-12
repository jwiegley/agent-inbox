import Foundation
import Testing
@testable import AgentInboxCore
import AgentInboxFixtures

/// A revocation is reported only once the store is wiped (§13.7). The app discards the keys when it hears of one, and no
/// sync reaches hera without them, so a wipe that failed and was reported anyway would leave the items, the journal and the
/// outbox on the device for good, where "Revocation empties it". A wipe that fails leaves the device offline with its keys,
/// and the next sync, which hera refuses in the same way, wipes again.
///
/// It imports `AgentInboxCore` with `@testable` to reach `InboxStore.dbWriter`, through which it takes a table away so that
/// the wipe's one transaction fails.
@Suite struct SyncEngineRevocationTests {
    static let page = #"{"events": [], "next": 0, "head": 0, "more": false, "audit": {"records": [], "head": 0, "more": false, "base": {"seq": 0, "hash": "0000000000000000000000000000000000000000000000000000000000000000"}}, "roster": [], "counts": {"unread": 1, "blocking": 0, "rest": 1, "badge": 1, "check": 0, "unreachable": {}}, "health": null, "server_time": "2026-11-07T22:20:05.000Z"}"#
    static let revoked = #"{"error": {"code": "device_revoked", "reason": "This device was revoked.", "args": {}, "retry_after_s": null}}"#
    static let poll = "qna:2b3b5c56de32"
    static let now = Date(timeIntervalSince1970: 1_794_090_005)

    func engine(_ t: ScriptedTransport, _ s: InboxStore, _ r: Recorder) -> SyncEngine {
        let c = GatewayClient(transport: t, identity: TestIdentity(), journal: s, now: { Self.now })
        return SyncEngine(client: c, store: s, build: BuildReport(commit: "dev", profileExpiresAt: nil), deviceName: "iPhone", badge: r,
                          now: { Self.now }, sleep: { _ in }, onChange: { r.changes.append($0) })
    }
    func outboxCount(_ s: InboxStore) async throws -> Int? {
        try await s.dbWriter.read { try Int.fetchOne($0, sql: "SELECT count(*) FROM outbox") }
    }

    @Test func aWipeThatFailsIsNotReportedAndTheNextSyncWipesAgain() async throws {
        let t = ScriptedTransport(), s = try InboxStore.inMemory(), r = Recorder()
        try s.setMeta(.pairing, Pairing(gateway: "hera", env: .prod, lan: HostPort(host: "192.168.1.10", port: 7443), wg: HostPort(host: "10.100.0.1", port: 7443),
                                        pin: String(repeating: "a", count: 64), deviceId: "7c1e2b9a40d3", name: "iPhone", keysEnrolled: true))
        try s.upsert(items: [try WireCoding.decoder.decode(Item.self, from: Fixtures.data("c17-poll"))])
        try await s.dbWriter.write { db in
            try db.execute(sql: "INSERT INTO outbox (id, kind, givenAt, state, json) VALUES ('a', 'answer', 1794090000000, 'queued', '{}')")
            // The time log's table is renamed away, a drop the test can undo: the wipe fails there, and its transaction puts
            // back every row it had deleted before.
            try db.execute(sql: "ALTER TABLE timing RENAME TO timingAway")
        }
        t.on("GET", "/v1/sync", status: 200, json: Self.page)
        for _ in 0..<2 { t.on("GET", "/v1/sync", status: 403, json: Self.revoked) }
        let e = engine(t, s, r)
        #expect(await e.syncNow() == .synced(head: 0))

        let failed = await e.syncNow(), offline = await e.connection
        #expect(failed == .offline)
        #expect(r.changes.map(\.revoked) == [false] && r.badges == [1])
        #expect(offline == .offline(lastSynced: Self.now))
        #expect(try s.item(id: Self.poll) != nil && s.meta(.pairing, as: Pairing.self) != nil)
        #expect(try await outboxCount(s) == 1)

        // With the table back, the next sync is refused in the same way, and the wipe works.
        try await s.dbWriter.write { try $0.execute(sql: "ALTER TABLE timingAway RENAME TO timing") }
        let wiped = await e.syncNow(), cleared = await e.connection
        #expect(wiped == .revoked)
        #expect(r.changes.map(\.revoked) == [false, true] && r.changes.last == SyncChange(revoked: true) && r.badges == [1, 0])
        #expect(cleared == .offline(lastSynced: nil))
        #expect(try s.item(id: Self.poll) == nil && s.meta(.pairing, as: Pairing.self) == nil && s.cursor() == 0)
        #expect(try await outboxCount(s) == 0)
        #expect(t.sent.map(\.request.path) == ["/v1/sync", "/v1/sync", "/v1/sync"])
    }
}
