import Foundation
import Testing
@testable import AgentInboxCore
import AgentInboxFixtures

@Suite struct WireModelsTests {
    func decode<T: Decodable>(_ type: T.Type, _ text: String) throws -> T { try WireCoding.decoder.decode(T.self, from: Data(text.utf8)) }

    @Test func syncResponse() throws {
        let r = try decode(SyncResponse.self, #"{"events": [], "next": 1042, "head": 1042, "more": false, "audit": {"records": [{"seq": 905, "body_sha256": "b73f69eaf157bc399acb4b111cae77140471b00d64c716e47fc3cac75e4caff6", "hash": "23e197243b359ee3b640f5427dd928177819ec4f6b49b0953c7f2d2f66b7008b", "op": "answer", "device_id": "7c1e2b9a40d3", "answer_id": "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "message_id": null}], "head": 905, "more": false, "base": {"seq": 0, "hash": "0000000000000000000000000000000000000000000000000000000000000000"}}, "roster": [], "counts": {"unread": 44, "blocking": 12, "rest": 32, "badge": 9, "check": 1, "unreachable": {"clio": 11}}, "health": {}, "server_time": "2026-11-07T22:20:05.311Z"}"#)
        #expect(r.next == 1042 && r.audit.records[0].answerId == "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10")
        #expect(r.counts.badge == 9 && r.counts.unreachable == ["clio": 11] && r.serverTime.millis == 1_794_090_005_311)
    }

    @Test func health() throws {
        let h = try decode(Health.self, #"{"at": "2026-11-07T22:20:05.000Z", "scanner": {"last_pass_at": "2026-11-07T22:19:25.000Z", "last_pass_ok": true, "silent_s": 40, "hosts_ok": ["hera"], "hosts_failed": ["clio"]}, "hosts": [{"host": "clio", "reachable": false, "since": "2026-11-07T21:02:00.000Z", "open_items": 2, "blocking_items": 1}], "sources": {"router_store": "ok"}, "writes": {"enabled": true, "kill_switch": false, "breaker": {"tripped": false, "since": null, "cause": null}, "paused": []}, "reconciliation": {"date": "2026-11-07", "discord_pages": 142, "app_items": 142, "missing": 0, "app_only": 0, "missed_menus": 1}}"#)
        #expect(h.scanner?.silentS == 40 && h.hosts?.first?.reachable == false && h.writes?.breaker.tripped == false)
        #expect(h.reconciliation?.missedMenus == 1 && h.notifier == nil && h.sources?["router_store"] == "ok")
    }

    @Test func eventPayloads() throws {
        let item = String(decoding: Fixtures.data("c17-positron"), as: UTF8.self)
        let e = try decode(Event.self, #"{"seq": 1043, "at": "2026-11-07T22:10:02.000Z", "type": "item", "data": "# + item + "}")
        guard case .item(let i) = e.payload else { Issue.record("not an item"); return }
        #expect(i.withheld && e.seq == 1043)
        let u = try decode(Event.self, #"{"seq": 1044, "at": "2026-11-07T22:10:03.000Z", "type": "fleet2", "data": {}}"#)
        guard case .unknown("fleet2") = u.payload else { Issue.record("not unknown"); return }
        let bad = try decode(Event.self, #"{"seq": 1045, "at": "2026-11-07T22:10:04.000Z", "type": "item", "data": {"id": 7}}"#)
        guard case .undecodable = bad.payload else { Issue.record("not undecodable"); return }
    }

    @Test func refusalWithWinner() throws {
        let b = try decode(GatewayErrorBody.self, #"{"error": {"code": "already_answered", "reason": "Already answered on Discord: 2.", "args": {"key": "2"}, "retry_after_s": null}, "winner": {"by": "discord", "device_id": null, "via": null, "choice": "2", "at": "2026-11-07T22:19:58.000Z"}}"#)
        #expect(b.error.code == "already_answered" && b.error.reason == "Already answered on Discord: 2." && b.winner?.by == .discord)
    }

    @Test func holdAccepted() throws {
        let h = try decode(HoldAccepted.self, #"{"hold_id": "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", "due_at": "2026-11-07T22:20:08.123Z", "op": "answer", "target": "qna:2b3b5c56de32", "answer_id": "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "message_id": null, "replayed": false}"#)
        #expect(h.op == .answer && !h.replayed && h.receipt == nil)
    }

    @Test func answerBodyIsS1() {
        let body = AnswerBody(answerId: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", choice: "1", condition: nil,
                              displayDigest: "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a",
                              givenAt: WireTime(string: "2026-11-07T22:20:05.123Z")!, holdMs: 3000, outbox: false, path: .screen)
        let bytes = CanonicalJSON.encode(body.json)
        #expect(bytes.count == 250)
        #expect(String(decoding: bytes, as: UTF8.self) == #"{"answer_id":"0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10","choice":"1","condition":null,"display_digest":"3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a","given_at":"2026-11-07T22:20:05.123Z","hold_ms":3000,"outbox":false,"path":"screen"}"#)
    }

    @Test func messageBodyEmitsNulls() {
        let body = MessageBody(messageId: "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", text: "Append speed most, size least. Keep it greppable.", asCommand: false, confirm: nil, holdMs: 3000)
        #expect(String(decoding: CanonicalJSON.encode(body.json), as: UTF8.self) == #"{"as_command":false,"confirm":null,"hold_ms":3000,"message_id":"4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d","shown_message_id":null,"text":"Append speed most, size least. Keep it greppable."}"#)
    }
}
