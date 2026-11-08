import Foundation
import Testing
@testable import AgentInboxCore
import AgentInboxFixtures

final class Recorder: BadgeSetter, @unchecked Sendable {
    var badges: [Int] = []; var sleeps: [Duration] = []; var changes: [SyncChange] = []
    func set(_ count: Int) async { badges.append(count) }
}

@Suite struct SyncEngineTests {
    func engine(_ t: any HTTPTransport, _ store: InboxStore, _ r: Recorder, sleepsBeforeStop: Int = 3) -> SyncEngine {
        let c = GatewayClient(transport: t, identity: TestIdentity(), journal: store, now: { Date(timeIntervalSince1970: 1_794_090_005) })
        return SyncEngine(client: c, store: store, build: BuildReport(commit: "dev", profileExpiresAt: nil), deviceName: "iPhone", badge: r,
                          now: { Date(timeIntervalSince1970: 1_794_090_005) },
                          sleep: { d in r.sleeps.append(d); if r.sleeps.count >= sleepsBeforeStop { throw CancellationError() } },
                          onChange: { r.changes.append($0) })
    }
    let empty = #""audit": {"records": [], "head": 0, "more": false, "base": {"seq": 0, "hash": "0000000000000000000000000000000000000000000000000000000000000000"}}, "roster": [], "counts": {"unread": 0, "blocking": 0, "rest": 0, "badge": 0, "check": 0, "unreachable": {}}, "health": null, "server_time": "2026-11-07T22:20:05.000Z""#

    @Test func appliesTheFixtureAndSetsTheBadge() async throws {
        let s = try InboxStore.inMemory(); let r = Recorder()
        #expect(await engine(FakeGateway(now: { Date(timeIntervalSince1970: 1_794_090_005) }), s, r).syncNow() == .synced(head: 1012))
        #expect(try s.unreadItems().count == 11 && s.cursor() == 1012 && r.badges == [6])
        #expect(r.changes.count == 1 && r.changes[0].items.count == 12)
    }
    @Test func strangerAnswersRaiseTheirAlarm() async throws {
        let t = ScriptedTransport(); let s = try InboxStore.inMemory()
        try s.setMeta(.pairing, Pairing(gateway: "hera", env: .prod, lan: HostPort(host: "192.168.1.10", port: 7443), wg: HostPort(host: "10.100.0.1", port: 7443),
                                        pin: String(repeating: "a", count: 64), deviceId: "7c1e2b9a40d3", name: "iPhone", keysEnrolled: true))
        let record = #"{"seq": 1, "body_sha256": "2c8a995c328928f6b690413cb5e4c8070f65f275a7cc2aa573b9fd4fad0dae13", "hash": "a082696710ffad16784689a16a63a57d0b5fd400908122bb52781d1861b8c862", "op": "answer", "device_id": "7c1e2b9a40d3", "answer_id": "aaaaaaaa-3c1d-4b8e-9a77-5d2c8e1f6b10", "message_id": null}"#
        t.on("GET", "/v1/sync", status: 200, json: #"{"events": [], "next": 0, "head": 0, "more": false, "audit": {"records": ["# + record + #"], "head": 1, "more": false, "base": {"seq": 0, "hash": "0000000000000000000000000000000000000000000000000000000000000000"}}, "roster": [], "counts": {"unread": 0, "blocking": 0, "rest": 0, "badge": 0, "check": 0, "unreachable": {}}, "health": null, "server_time": "2026-11-07T22:20:05.000Z"}"#)
        _ = await engine(t, s, Recorder()).syncNow()
        let alarms = try s.alarms()
        #expect(alarms.map(\.id) == ["stranger:aaaaaaaa-3c1d-4b8e-9a77-5d2c8e1f6b10"])
        #expect(alarms.first?.text == "An answer was recorded in your iPhone's name that it did not send")
    }
    @Test func catchUpLoopsUntilHead() async throws {
        let t = ScriptedTransport(); let s = try InboxStore.inMemory()
        for (next, more) in [(500, true), (1000, true), (1012, false)] {
            t.on("GET", "/v1/sync", status: 200, json: #"{"events": [], "next": \#(next), "head": 1012, "more": \#(more), "# + empty + "}")
        }
        _ = await engine(t, s, Recorder()).syncNow()
        #expect(try t.sent.map { $0.request.query.split(separator: "&")[0] } == ["after=0", "after=500", "after=1000"] && (try s.cursor()) == 1012)
    }
    @Test func unknownEventAdvancesCursor() async throws {
        let t = ScriptedTransport(); let s = try InboxStore.inMemory()
        let poll = String(decoding: Fixtures.data("c17-poll"), as: UTF8.self)
        t.on("GET", "/v1/sync", status: 200, json: #"{"events": [{"seq": 5, "at": "2026-11-07T22:20:00.000Z", "type": "fleet2", "data": {}}, {"seq": 6, "at": "2026-11-07T22:20:01.000Z", "type": "item", "data": {"id": 7}}, {"seq": 7, "at": "2026-11-07T22:20:02.000Z", "type": "item", "data": "# + poll + #"}], "next": 7, "head": 7, "more": false, "# + empty + "}")
        #expect(await engine(t, s, Recorder()).syncNow() == .synced(head: 7))
        #expect(try s.cursor() == 7 && s.item(id: "qna:2b3b5c56de32") != nil)
    }
    @Test func resyncOn410() async throws {
        let t = ScriptedTransport(); let s = try InboxStore.inMemory()
        let poll = String(decoding: Fixtures.data("c17-poll"), as: UTF8.self), answered = String(decoding: Fixtures.data("answered"), as: UTF8.self)
        t.on("GET", "/v1/sync", status: 410, json: #"{"error": {"code": "resync", "reason": "Too far behind: reloading.", "args": {"oldest": 900, "head": 2000}, "retry_after_s": null}}"#)
        t.on("GET", "/v1/items", status: 200, json: #"{"items": ["# + poll + #"], "head": 2000}"#)
        t.on("GET", "/v1/history", status: 200, json: #"{"items": ["# + answered + #"], "next_cursor": null, "head": 2000}"#)
        t.on("GET", "/v1/sync", status: 200, json: #"{"events": [], "next": 2000, "head": 2000, "more": false, "# + empty + "}")
        #expect(await engine(t, s, Recorder()).syncNow() == .resynced(head: 2000))
        #expect(try s.unreadItems().map(\.id) == ["qna:2b3b5c56de32"] && s.item(id: "qna:e1e2e3e4e5e6")?.state == .answered)
    }
    @Test func pendingThenRevoked() async throws {
        let t = ScriptedTransport(); let s = try InboxStore.inMemory(); try s.upsert(items: [try WireCoding.decoder.decode(Item.self, from: Fixtures.data("c17-poll"))])
        t.on("GET", "/v1/sync", status: 403, json: #"{"error": {"code": "device_pending", "reason": "Confirm the code on hera.", "args": {"awaiting": ["terminal"]}, "retry_after_s": null}}"#)
        t.on("GET", "/v1/sync", status: 403, json: #"{"error": {"code": "device_revoked", "reason": "This device was revoked.", "args": {}, "retry_after_s": null}}"#)
        let e = engine(t, s, Recorder())
        #expect(await e.syncNow() == .pending(line: "Confirm the code on hera."))
        #expect(try await e.syncNow() == .revoked && (try s.unreadItems()).isEmpty)
    }
    @Test func staleClockShowsLineAndKeepsOutbox() async throws {
        let t = ScriptedTransport(); let s = try InboxStore.inMemory(); let r = Recorder()
        try await s.dbWriter.write { try $0.execute(sql: "INSERT INTO outbox (id, kind, givenAt, state, json) VALUES ('a', 'answer', 1794090000000, 'queued', '{}')") }
        for _ in 0..<5 { t.on("GET", "/v1/sync", status: 401, json: #"{"error": {"code": "signature_stale", "reason": "Request refused: this device's clock is off by more than a minute.", "args": {}, "retry_after_s": null}}"#) }
        let e = engine(t, s, r)
        await e.runLive()
        #expect(await e.lastRefusalLine == "Request refused: this device's clock is off by more than a minute.")
        #expect(r.sleeps == [.seconds(1), .seconds(2), .seconds(4)] && t.sent.count == 3)
        #expect(try await s.dbWriter.read { try Int.fetchOne($0, sql: "SELECT count(*) FROM outbox") } == 1)
    }
}
