import Foundation
import Testing
@testable import AgentInboxCore
import AgentInboxFixtures

private func time(_ string: String) -> WireTime { WireTime(string: string)! }

private func decode<T: Decodable>(_ type: T.Type, _ text: String) throws -> T {
    try WireCoding.decoder.decode(T.self, from: Data(text.utf8))
}

private func json(_ value: Any) throws -> Data {
    try JSONSerialization.data(withJSONObject: value)
}

private func fixtureObject(_ name: String) throws -> Any {
    try JSONSerialization.jsonObject(with: Fixtures.data(name))
}

/// A JSON text as the objects `json(_:)` writes, for building a page out of the samples below.
private func object(_ text: String) throws -> Any {
    try JSONSerialization.jsonObject(with: Data(text.utf8))
}

private func hex(_ digit: Character, _ count: Int) -> String {
    String(repeating: digit, count: count)
}

private func canonical(_ body: some JSONBody) -> String {
    String(decoding: CanonicalJSON.encode(body.json), as: UTF8.self)
}

/// The bytes themselves, for the checks where `String`'s `==` would hide a change: it treats `e` with U+0301 and `é` as one.
private func canonicalBytes(_ body: some JSONBody) -> [UInt8] {
    Array(CanonicalJSON.encode(body.json))
}

/// What `WireModelsTests` leaves open: the brief's seven tests decode one sample of each of six types. These decode every
/// field of every type with a value that no other field shares, so an initializer or a decoder that swaps two fields
/// fails here, and they pin what the brief names without testing: which element of a list is lost, `null` against an
/// absent `args`, the snake_case keys of a stored model, every request body's exact bytes. The expected values are
/// written out here, never computed by the code under test.
@Suite struct WireModelsContractTests {
    static let deliveryJSON = #"""
    {"state": "sent", "wait": "reply", "line": "Sent 14:20:05", "hold_id": "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b",
     "due_at": "2026-11-07T22:20:08.123Z", "saved_at": "2026-11-07T22:20:08.200Z", "sent_at": "2026-11-07T22:20:09.000Z",
     "replied_at": "2026-11-07T22:21:00.000Z", "resend": true}
    """#

    static let messageJSON = #"""
    {"chat_id": "chat:48d63b54-1793914207", "message_id": "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", "seq": 1046, "rev": 2,
     "from": "john", "via": "app", "device_id": "7c1e2b9a40d3", "at": "2026-11-07T22:20:05.000Z",
     "text": "Append speed most, size least. Keep it greppable.", "format": "plain", "ask": "Which first?",
     "binding": "9a8b7c6d5e4f3a2b1c0d9e8f", "divider": null, "after_other_input": true, "delivery": \#(deliveryJSON),
     "withheld": false}
    """#

    static let holdJSON = #"""
    {"hold_id": "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", "device_id": "7c1e2b9a40d3", "op": "read-batch", "target": "qna:aaaaaaaaaaaa",
     "targets": ["qna:aaaaaaaaaaaa", "page:0123456789abcdef0123456789abcdef"], "state": "dropped",
     "due_at": "2026-11-07T22:20:08.123Z",
     "reason": {"code": "gateway_restarted", "text": "Not sent: gateway restarted", "at": "2026-11-07T22:21:00.000Z"}}
    """#

    static let deviceJSON = #"""
    {"device_id": "7c1e2b9a40d3", "name": "iPhone", "platform": "ios", "key_storage": "secure-enclave", "state": "active",
     "awaiting": ["terminal", "device"], "paired_at": "2026-11-05T18:00:00.000Z", "revoked_at": "2026-11-06T09:30:00.000Z",
     "approved_by": "device:111111111111",
     "sig_key_sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
     "roster_key_sha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
     "build": {"commit": "cccccccccccccccccccccccccccccccccccccccc", "profile_expires_at": "2026-11-12T22:00:00.000Z"}}
    """#

    static let device = Device(
        deviceId: "7c1e2b9a40d3", name: "iPhone", platform: "ios", keyStorage: "secure-enclave", state: .active,
        awaiting: ["terminal", "device"], pairedAt: time("2026-11-05T18:00:00.000Z"), revokedAt: time("2026-11-06T09:30:00.000Z"),
        approvedBy: "device:111111111111", sigKeySha256: hex("a", 64),
        rosterKeySha256: hex("b", 64),
        build: BuildReport(commit: hex("c", 40), profileExpiresAt: time("2026-11-12T22:00:00.000Z")))

    static let delivery = Delivery(
        state: .sent, wait: "reply", line: "Sent 14:20:05", holdId: "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b",
        dueAt: time("2026-11-07T22:20:08.123Z"), savedAt: time("2026-11-07T22:20:08.200Z"),
        sentAt: time("2026-11-07T22:20:09.000Z"), repliedAt: time("2026-11-07T22:21:00.000Z"), resend: true)

    static let message = ChatMessage(
        chatId: "chat:48d63b54-1793914207", messageId: "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", seq: 1046, rev: 2, from: .john,
        via: "app", deviceId: "7c1e2b9a40d3", at: time("2026-11-07T22:20:05.000Z"),
        text: "Append speed most, size least. Keep it greppable.", format: .plain, ask: "Which first?",
        binding: "9a8b7c6d5e4f3a2b1c0d9e8f", divider: nil, afterOtherInput: true, delivery: delivery, withheld: false)

    static let hold = Hold(
        holdId: "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", deviceId: "7c1e2b9a40d3", op: .readBatch, target: "qna:aaaaaaaaaaaa",
        targets: ["qna:aaaaaaaaaaaa", "page:0123456789abcdef0123456789abcdef"], state: .dropped,
        dueAt: time("2026-11-07T22:20:08.123Z"),
        reason: Reason(code: "gateway_restarted", text: "Not sent: gateway restarted", at: time("2026-11-07T22:21:00.000Z")))

    /// C10.1's snapshot with a value in every key, each Int different from its neighbours.
    static let healthJSON = #"""
    {
      "at": "2026-11-07T22:20:05.000Z",
      "gateway": {"env": "prod", "commit": "1111111111111111111111111111111111111111", "started_at": "2026-11-07T08:00:00.000Z"},
      "scanner": {"last_pass_at": "2026-11-07T22:19:25.000Z", "last_pass_ok": true, "silent_s": 40,
                  "hosts_ok": ["hera", "andoria-08"], "hosts_failed": ["clio"]},
      "hosts": [{"host": "clio", "reachable": false, "since": "2026-11-07T21:02:00.000Z", "open_items": 11, "blocking_items": 9}],
      "sources": {"router_store": "ok", "discussion_store": "unreadable", "state_json": "stale", "catalog": "ok", "stewards": "locked"},
      "writes": {"enabled": false, "kill_switch": true,
                 "breaker": {"tripped": true, "since": "2026-11-07T22:00:00.000Z", "cause": "answers_failed"},
                 "paused": [{"path": "router", "cause": "router_drift", "since": "2026-11-07T21:50:00.000Z"}]},
      "router_copy": {"commit": "2222222222222222222222222222222222222222", "approved_at": "2026-11-06T12:00:00.000Z",
                      "commits_since": 3, "files_changed": 2, "drift": true},
      "notifier": {"state": "down", "since": "2026-11-07T22:02:00.000Z", "sent_today": 301, "limit": 500, "mode": "summaries"},
      "executors": {"router": 1, "discussion": 2, "conductor": 3},
      "builds": [{"device_id": "7c1e2b9a40d3", "name": "iPhone", "commit": "3333333333333333333333333333333333333333",
                  "profile_expires_at": "2026-11-12T22:00:00.000Z", "approved": true,
                  "last_refresh": {"at": "2026-11-07T03:00:00.000Z", "status": "partial", "cause": "not_on_wifi"}}],
      "reconciliation": {"date": "2026-11-07", "discord_pages": 142, "app_items": 141, "missing": 1, "app_only": 2, "missed_menus": 3}
    }
    """#

    static let health = Health(
        at: time("2026-11-07T22:20:05.000Z"),
        gateway: GatewayInfo(env: "prod", commit: hex("1", 40), startedAt: time("2026-11-07T08:00:00.000Z")),
        scanner: ScannerInfo(
            lastPassAt: time("2026-11-07T22:19:25.000Z"), lastPassOk: true, silentS: 40, hostsOk: ["hera", "andoria-08"],
            hostsFailed: ["clio"]),
        hosts: [HostHealth(host: "clio", reachable: false, since: time("2026-11-07T21:02:00.000Z"), openItems: 11, blockingItems: 9)],
        sources: ["router_store": "ok", "discussion_store": "unreadable", "state_json": "stale", "catalog": "ok", "stewards": "locked"],
        writes: Writes(
            enabled: false, killSwitch: true,
            breaker: Breaker(tripped: true, since: time("2026-11-07T22:00:00.000Z"), cause: "answers_failed"),
            paused: [PausedPath(path: "router", cause: "router_drift", since: time("2026-11-07T21:50:00.000Z"))]),
        routerCopy: RouterCopy(
            commit: hex("2", 40), approvedAt: time("2026-11-06T12:00:00.000Z"), commitsSince: 3, filesChanged: 2,
            drift: true),
        notifier: NotifierInfo(state: "down", since: time("2026-11-07T22:02:00.000Z"), sentToday: 301, limit: 500, mode: "summaries"),
        executors: ["router": 1, "discussion": 2, "conductor": 3],
        builds: [BuildHealth(
            deviceId: "7c1e2b9a40d3", name: "iPhone", commit: hex("3", 40),
            profileExpiresAt: time("2026-11-12T22:00:00.000Z"), approved: true,
            lastRefresh: LastRefresh(at: time("2026-11-07T03:00:00.000Z"), status: "partial", cause: "not_on_wifi"))],
        reconciliation: Reconciliation(date: "2026-11-07", discordPages: 142, appItems: 141, missing: 1, appOnly: 2, missedMenus: 3))

    // MARK: Lossy lists

    @Test func oneSpoiledElementLosesOnlyItself() throws {
        let elements: [Any] = [
            try fixtureObject("c17-poll"), ["id": 7], NSNull(), 42, "text", try fixtureObject("c17-positron"),
        ]
        let r = try WireCoding.decoder.decode(OpenItemsResponse.self, from: json(["items": elements, "head": 1042]))
        #expect(r.head == 1042 && r.items.map { $0.value?.id } == ["qna:2b3b5c56de32", nil, nil, nil, nil, "qna:7d0e4b1c9a2f"])
        // Without `Lossy` the same list fails as a whole.
        #expect(throws: DecodingError.self) { try WireCoding.decoder.decode([Item].self, from: json(elements)) }

        let items = try WireCoding.decoder.decode(ItemsResponse.self, from: json(["items": elements]))
        #expect(items.items.map { $0.value != nil } == [true, false, false, false, false, true])
        #expect(items == ItemsResponse(items: r.items) && r == OpenItemsResponse(items: items.items, head: 1042))
        let history = try WireCoding.decoder.decode(HistoryResponse.self, from: json(["items": elements, "next_cursor": "abc", "head": 7]))
        #expect(history.items.compactMap(\.value).count == 2)
        #expect(history == HistoryResponse(items: r.items, nextCursor: "abc", head: 7))
        let last = try WireCoding.decoder.decode(HistoryResponse.self, from: json(["items": [Any](), "next_cursor": NSNull(), "head": 7]))
        #expect(last == HistoryResponse(items: [], nextCursor: nil, head: 7))
        let messages: [Any] = [try object(Self.messageJSON), ["chat_id": 5]]
        let page = try WireCoding.decoder.decode(MessagesPage.self, from: json(["messages": messages, "more": true]))
        #expect(page.messages.map { $0.value?.seq } == [1046, nil] && page.more)
        #expect(page == MessagesPage(messages: [Lossy(value: Self.message), Lossy(value: nil)], more: true))
    }

    @Test func theListResponsesAreStoredLikeTheOthers() throws {
        // `Lossy` writes a value as itself and a lost element as `null`, which reads back as the same lost element.
        let poll = try WireCoding.decoder.decode(Item.self, from: Fixtures.data("c17-poll"))
        let open = OpenItemsResponse(items: [Lossy(value: poll), Lossy(value: nil)], head: 1042)
        let page = MessagesPage(messages: [Lossy(value: Self.message), Lossy(value: nil)], more: true)
        let history = HistoryResponse(items: [Lossy(value: nil), Lossy(value: poll)], nextCursor: "abc", head: 7)
        let items = ItemsResponse(items: [Lossy(value: poll)])
        #expect(try WireCoding.decoder.decode(OpenItemsResponse.self, from: WireCoding.encoder.encode(open)) == open)
        #expect(try WireCoding.decoder.decode(MessagesPage.self, from: WireCoding.encoder.encode(page)) == page)
        #expect(try WireCoding.decoder.decode(HistoryResponse.self, from: WireCoding.encoder.encode(history)) == history)
        #expect(try WireCoding.decoder.decode(ItemsResponse.self, from: WireCoding.encoder.encode(items)) == items)
        #expect(open != OpenItemsResponse(items: [Lossy(value: nil), Lossy(value: nil)], head: 1042))
        #expect(open != OpenItemsResponse(items: open.items, head: 1043))
    }

    @Test func aSyncPageKeepsEveryReadableEvent() throws {
        func event(_ seq: Any?, type: String, data: Any?) -> [String: Any] {
            var e: [String: Any] = ["at": "2026-11-07T22:10:02.000Z", "type": type]
            e["seq"] = seq
            e["data"] = data
            return e
        }
        let poll = try fixtureObject("c17-poll")
        let events: [Any] = [
            event(1043, type: "item", data: poll),
            event(1044, type: "item", data: ["id": "qna:7d0e4b1c9a2f"]),
            event(1045, type: "fleet2", data: ["anything": [1, 2]]),
            event(nil, type: "item", data: poll),
            event(1047, type: "message", data: try object(Self.messageJSON)),
            event(1048, type: "hold", data: try object(Self.holdJSON)),
            event(1049, type: "roster", data: try object(Self.deviceJSON)),
            ["seq": 1050, "at": "yesterday", "type": "item", "data": poll],
        ]
        let sync: [String: Any] = [
            "events": events, "next": 1050, "head": 1060, "more": true,
            "audit": ["records": [Any](), "head": 905, "more": false, "base": ["seq": 0, "hash": hex("0", 64)]],
            "roster": [try object(Self.deviceJSON)],
            "counts": ["unread": 1, "blocking": 1, "rest": 0, "badge": 1, "check": 0, "unreachable": [String: Int]()],
            "health": NSNull(), "server_time": "2026-11-07T22:20:05.311Z",
        ]
        let r = try WireCoding.decoder.decode(SyncResponse.self, from: json(sync))
        #expect(r.next == 1050 && r.head == 1060 && r.more && r.health == nil && r.roster == [Self.device])
        #expect(r.events.map { $0.value?.seq } == [1043, 1044, 1045, nil, 1047, 1048, 1049, nil])
        guard case .item(let item) = r.events[0].value?.payload else { Issue.record("event 1043"); return }
        #expect(item.id == "qna:2b3b5c56de32")
        guard case .undecodable(let why) = r.events[1].value?.payload else { Issue.record("event 1044"); return }
        #expect(!why.isEmpty)
        guard case .unknown("fleet2") = r.events[2].value?.payload else { Issue.record("event 1045"); return }
        guard case .message(let message) = r.events[4].value?.payload, case .hold(let hold) = r.events[5].value?.payload,
              case .roster(let device) = r.events[6].value?.payload
        else { Issue.record("events 1047 to 1049"); return }
        #expect(message == Self.message && hold == Self.hold && device == Self.device)
    }

    @Test func anEventReadsDataOnlyForTheTypesItKnows() throws {
        let unknown = try decode(Event.self, #"{"seq": 1, "at": "2026-11-07T22:10:03.000Z", "type": "fleet2", "data": 42}"#)
        guard case .unknown("fleet2") = unknown.payload else { Issue.record("unknown with data 42"); return }
        let noData = try decode(Event.self, #"{"seq": 2, "at": "2026-11-07T22:10:03.000Z", "type": "counts"}"#)
        guard case .unknown("counts") = noData.payload else { Issue.record("unknown without data"); return }
        for type in ["item", "message", "hold", "roster"] {
            let missing = try decode(Event.self, #"{"seq": 3, "at": "2026-11-07T22:10:03.000Z", "type": "\#(type)"}"#)
            let null = try decode(Event.self, #"{"seq": 3, "at": "2026-11-07T22:10:03.000Z", "type": "\#(type)", "data": null}"#)
            guard case .undecodable = missing.payload, case .undecodable = null.payload else { Issue.record("\(type) without data"); return }
        }
        #expect(throws: DecodingError.self) { try decode(Event.self, #"{"at": "2026-11-07T22:10:03.000Z", "type": "item", "data": {}}"#) }
        #expect(throws: DecodingError.self) { try decode(Event.self, #"{"seq": 4, "at": "2026-11-07T22:10:03.000Z", "data": {}}"#) }
    }

    // MARK: Chat messages, holds and devices

    @Test func aMessageKeepsEveryFieldInItsPlace() throws {
        let m = try decode(ChatMessage.self, Self.messageJSON)
        #expect(m == Self.message && m.delivery == Self.delivery)
        #expect(try decode(Delivery.self, Self.deliveryJSON) == Self.delivery)
        #expect(try decode(ChatMessage.self, String(decoding: WireCoding.encoder.encode(m), as: UTF8.self)) == m)
    }

    @Test func aDividerAndAWithheldMessageHaveNoText() throws {
        let divider = try decode(ChatMessage.self, #"""
            {"chat_id": "chat:48d63b54-1793914207", "message_id": "m-1047", "seq": 1047, "rev": 1, "from": "other", "via": "session",
             "device_id": null, "at": "2026-11-07T22:30:00.000Z", "text": null, "format": "plain", "ask": null, "binding": null,
             "divider": "restarted", "after_other_input": false, "delivery": null, "withheld": false}
            """#)
        #expect(divider == ChatMessage(
            chatId: "chat:48d63b54-1793914207", messageId: "m-1047", seq: 1047, rev: 1, from: .other, via: "session", deviceId: nil,
            at: time("2026-11-07T22:30:00.000Z"), text: nil, format: .plain, ask: nil, binding: nil, divider: "restarted",
            afterOtherInput: false, delivery: nil, withheld: false))
        let withheld = try decode(ChatMessage.self, #"""
            {"chat_id": "chat:48d63b54-1793914207", "message_id": "m-1048", "seq": 1048, "rev": 1, "from": "agent", "via": null,
             "device_id": null, "at": "2026-11-07T22:31:00.000Z", "text": null, "format": "markdown", "ask": null, "binding": null,
             "divider": null, "after_other_input": false, "delivery": null, "withheld": true}
            """#)
        #expect(withheld == ChatMessage(
            chatId: "chat:48d63b54-1793914207", messageId: "m-1048", seq: 1048, rev: 1, from: .agent, via: nil, deviceId: nil,
            at: time("2026-11-07T22:31:00.000Z"), text: nil, format: .markdown, ask: nil, binding: nil, divider: nil,
            afterOtherInput: false, delivery: nil, withheld: true))
    }

    @Test func aValueOutsideTheListsStillDecodesAndIsNotKnown() throws {
        let odd = try decode(ChatMessage.self, Self.messageJSON.replacingOccurrences(of: #""from": "john""#, with: #""from": "robot""#)
            .replacingOccurrences(of: #""format": "plain""#, with: #""format": "html""#)
            .replacingOccurrences(of: #""state": "sent""#, with: #""state": "teleported""#))
        #expect(odd.from.rawValue == "robot" && !odd.from.isKnown && !odd.format.isKnown && odd.delivery?.state.isKnown == false)
        #expect(Self.message.from.isKnown && Self.message.format.isKnown && Self.delivery.state.isKnown)
    }

    @Test func aHoldKeepsEveryFieldAndABatchKeepsItsTargets() throws {
        let h = try decode(Hold.self, Self.holdJSON)
        #expect(h == Self.hold && h.reason?.text == "Not sent: gateway restarted")
        let single = try decode(Hold.self, #"""
            {"hold_id": "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", "device_id": "7c1e2b9a40d3", "op": "answer", "target": "qna:2b3b5c56de32",
             "targets": null, "state": "held", "due_at": "2026-11-07T22:20:08.123Z", "reason": null}
            """#)
        #expect(single.targets == nil && single.reason == nil && single.op == .answer && single.state == .held)
        #expect(try decode(Hold.self, String(decoding: WireCoding.encoder.encode(h), as: UTF8.self)) == h)
    }

    @Test func aDeviceKeepsEveryFieldAndAPendingOneHasNulls() throws {
        let d = try decode(Device.self, Self.deviceJSON)
        #expect(d == Self.device)
        #expect(try decode(Device.self, String(decoding: WireCoding.encoder.encode(d), as: UTF8.self)) == d)
        let pending = try decode(Device.self, #"""
            {"device_id": "111111111111", "name": "iPad", "platform": "ipados", "key_storage": "software", "state": "pending",
             "awaiting": ["terminal"], "paired_at": null, "revoked_at": null, "approved_by": null, "sig_key_sha256": "",
             "roster_key_sha256": "", "build": null}
            """#)
        #expect(pending.state == .pending && pending.awaiting == ["terminal"] && pending.pairedAt == nil && pending.revokedAt == nil)
        #expect(pending.approvedBy == nil && pending.build == nil && pending.platform == "ipados" && pending.keyStorage == "software")
        let simulator = try decode(BuildReport.self, #"{"commit": "dev", "profile_expires_at": null}"#)
        #expect(simulator == BuildReport(commit: "dev", profileExpiresAt: nil))
    }

    // MARK: Sync, counts and health

    @Test func everyFieldOfTheSyncResponseIsRead() throws {
        // The first record has a value in every key, which no real record has, so that the keys cannot trade places unseen.
        let r = try decode(SyncResponse.self, #"""
            {"events": [], "next": 7, "head": 9, "more": true,
             "audit": {"records": [
                         {"seq": 905, "body_sha256": "\#(hex("1", 64))", "hash": "\#(hex("2", 64))",
                          "op": "answer", "device_id": "7c1e2b9a40d3", "answer_id": "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10",
                          "message_id": "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"},
                         {"seq": 906, "body_sha256": "\#(hex("4", 64))", "hash": "\#(hex("5", 64))",
                          "op": "message", "device_id": null, "answer_id": null, "message_id": "m-1046"}],
                       "head": 910, "more": true, "base": {"seq": 800, "hash": "\#(hex("3", 64))"}},
             "roster": [\#(Self.deviceJSON)],
             "counts": {"unread": 5, "blocking": 3, "rest": 2, "badge": 4, "check": 1, "unreachable": {"clio": 2}},
             "health": \#(Self.healthJSON), "server_time": "2026-11-07T22:20:05.311Z"}
            """#)
        #expect(r.events.isEmpty && r.next == 7 && r.head == 9 && r.more && r.roster == [Self.device] && r.health == Self.health)
        #expect(r.audit == AuditPage(
            records: [
                AuditSummary(seq: 905, bodySha256: hex("1", 64), hash: hex("2", 64), op: "answer",
                             deviceId: "7c1e2b9a40d3", answerId: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10",
                             messageId: "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"),
                AuditSummary(seq: 906, bodySha256: hex("4", 64), hash: hex("5", 64), op: "message",
                             deviceId: nil, answerId: nil, messageId: "m-1046"),
            ],
            head: 910, more: true, base: AuditBase(seq: 800, hash: hex("3", 64))))
        #expect(r.counts == Counts(unread: 5, blocking: 3, rest: 2, badge: 4, check: 1, unreachable: ["clio": 2]))
    }

    @Test func aSyncResponseWithoutHealthHasNone() throws {
        let sync = #"""
            {"events": [], "next": 1, "head": 1, "more": false,
             "audit": {"records": [], "head": 0, "more": false, "base": {"seq": 0, "hash": "\#(hex("0", 64))"}},
             "roster": [], "counts": {"unread": 0, "blocking": 0, "rest": 0, "badge": 0, "check": 0, "unreachable": {}},
             "server_time": "2026-11-07T22:20:05.311Z"}
            """#
        #expect(try decode(SyncResponse.self, sync).health == nil)
        #expect(try decode(SyncResponse.self, sync.replacingOccurrences(of: #""server_time""#, with: #""health": {}, "server_time""#)).health
                == Health(at: nil, gateway: nil, scanner: nil, hosts: nil, sources: nil, writes: nil, routerCopy: nil, notifier: nil,
                          executors: nil, builds: nil, reconciliation: nil))
    }

    @Test func theWholeSnapshotKeepsEveryFieldInItsPlace() throws {
        let h = try decode(Health.self, Self.healthJSON)
        #expect(h == Self.health)
        #expect(h.writes?.breaker.tripped == true && h.writes?.paused.first?.cause == "router_drift")
        #expect(h.builds?.first?.lastRefresh?.cause == "not_on_wifi" && h.reconciliation?.appOnly == 2 && h.routerCopy?.drift == true)
    }

    @Test func optionalPartsOfTheSnapshotMayBeNullOrMissing() throws {
        let h = try decode(Health.self, #"""
            {"gateway": {"env": "dev", "commit": "dev", "started_at": null},
             "scanner": {"last_pass_at": null, "last_pass_ok": false, "silent_s": 0, "hosts_ok": [], "hosts_failed": []},
             "hosts": [{"host": "hera", "reachable": true, "since": null, "open_items": 0, "blocking_items": 0}],
             "writes": {"enabled": true, "kill_switch": false, "breaker": {"tripped": false, "since": null, "cause": null},
                        "paused": [{"path": "conductor", "cause": null, "since": null}]},
             "router_copy": {"commit": "2222222222222222222222222222222222222222", "approved_at": null, "commits_since": 0,
                             "files_changed": 0, "drift": false},
             "notifier": {"state": "off", "since": null, "sent_today": 0, "limit": 500, "mode": "normal"},
             "builds": [{"device_id": "7c1e2b9a40d3", "name": "iPhone", "commit": "dev", "profile_expires_at": null, "approved": false,
                         "last_refresh": null}]}
            """#)
        #expect(h.at == nil && h.sources == nil && h.executors == nil && h.reconciliation == nil)
        #expect(h.gateway?.startedAt == nil && h.scanner?.lastPassAt == nil && h.hosts?[0].since == nil)
        #expect(h.writes?.paused == [PausedPath(path: "conductor", cause: nil, since: nil)] && h.writes?.breaker.since == nil)
        #expect(h.routerCopy?.approvedAt == nil && h.notifier?.since == nil && h.builds?[0].profileExpiresAt == nil)
        #expect(h.builds?[0].lastRefresh == nil)
        // A refresh that did run, with no time on it.
        let refresh = try decode(LastRefresh.self, #"{"at": null, "status": "failed", "cause": null}"#)
        #expect(refresh == LastRefresh(at: nil, status: "failed", cause: nil))
    }

    @Test func aStoredSnapshotComesBackAsItWas() throws {
        let written = try WireCoding.encoder.encode(Self.health)
        #expect(try WireCoding.decoder.decode(Health.self, from: written) == Self.health)
        let object = try #require(JSONSerialization.jsonObject(with: written) as? [String: Any])
        #expect(Set(object.keys) == ["at", "gateway", "scanner", "hosts", "sources", "writes", "router_copy", "notifier", "executors",
                                      "builds", "reconciliation"])
        let writes = try #require(object["writes"] as? [String: Any])
        #expect(Set(writes.keys) == ["enabled", "kill_switch", "breaker", "paused"])
        let build = try #require((object["builds"] as? [[String: Any]])?.first)
        #expect(Set(build.keys) == ["device_id", "name", "commit", "profile_expires_at", "approved", "last_refresh"])
        let counts = Counts(unread: 5, blocking: 3, rest: 2, badge: 4, check: 1, unreachable: ["clio": 2])
        #expect(try WireCoding.decoder.decode(Counts.self, from: WireCoding.encoder.encode(counts)) == counts)
    }

    @Test func dictionariesKeepTheirKeysAsTheyArrived() throws {
        // The key strategies act on a type's property names. A dictionary's keys are data, and they must come back as the
        // gateway wrote them, in both directions: `Health.sources` (`router_store`), `Health.executors` and
        // `Counts.unreachable`, whose keys are host names.
        func keys(_ value: some Encodable, of member: String) throws -> Set<String> {
            let written = try #require(JSONSerialization.jsonObject(with: WireCoding.encoder.encode(value)) as? [String: Any])
            return Set((written[member] as? [String: Any] ?? [:]).keys)
        }
        let h = try decode(Health.self, #"""
            {"sources": {"router_store": "ok", "camelKey": "stale"}, "executors": {"some_path": 2, "otherPath": 1}}
            """#)
        #expect(h.sources == ["router_store": "ok", "camelKey": "stale"] && h.executors == ["some_path": 2, "otherPath": 1])
        let c = try decode(Counts.self, #"""
            {"unread": 3, "blocking": 1, "rest": 2, "badge": 1, "check": 0, "unreachable": {"host_one": 2, "hostTwo": 1}}
            """#)
        #expect(c.unreachable == ["host_one": 2, "hostTwo": 1])
        #expect(try keys(h, of: "sources") == ["router_store", "camelKey"] && keys(h, of: "executors") == ["some_path", "otherPath"])
        #expect(try keys(c, of: "unreachable") == ["host_one", "hostTwo"])
    }

    // MARK: Refusals

    @Test func argsAreAbsentNullOrAnObject() throws {
        func detail(_ args: String) throws -> ErrorDetail {
            try decode(GatewayErrorBody.self, #"{"error": {"code": "item_changed", "reason": "Item changed: look again."\#(args)}}"#).error
        }
        #expect(try detail("").args == nil)
        #expect(try detail(#", "args": null"#).args == .some(.null))
        #expect(try detail(#", "args": {}"#).args == .some(.object([:])))
        #expect(try detail(#", "args": {"oldest": 900, "head": 2000, "some_key": [1, null]}"#).args
                == .object(["oldest": .int(900), "head": .int(2000), "some_key": .array([.int(1), .null])]))
        #expect(try detail("").retryAfterS == nil && detail(#", "retry_after_s": null"#).retryAfterS == nil)
        #expect(try detail(#", "retry_after_s": 12"#).retryAfterS == 12)
    }

    @Test func aRefusalCarriesItsLineAndWhatBesideIt() throws {
        let body = try decode(GatewayErrorBody.self, #"""
            {"error": {"code": "already_answered", "reason": "Already answered on Discord: 2.", "args": {"key": "2"}, "retry_after_s": null},
             "winner": {"by": "worker", "device_id": "7c1e2b9a40d3", "via": "iphone", "choice": "2", "at": "2026-11-07T22:19:58.000Z"},
             "receipt": {"state": "held", "code": "held", "text": "Answered 2 · Undo", "at": null}}
            """#)
        #expect(body.error.code == "already_answered" && body.error.reason == "Already answered on Discord: 2.")
        #expect(body.error.args == .object(["key": .string("2")]) && body.error.retryAfterS == nil)
        #expect(body.winner == Winner(
            by: .worker, deviceId: "7c1e2b9a40d3", via: "iphone", choice: "2", at: time("2026-11-07T22:19:58.000Z")))
        #expect(body.receipt == Receipt(state: .held, code: "held", text: "Answered 2 · Undo", at: nil))
        let plain = try decode(GatewayErrorBody.self, #"""
            {"error": {"code": "malformed", "reason": "Malformed request.", "args": {}, "retry_after_s": null}}
            """#)
        #expect(plain.winner == nil && plain.receipt == nil && plain != body && plain == plain)
        let future = try decode(GatewayErrorBody.self, #"""
            {"error": {"code": "x", "reason": "y"},
             "winner": {"by": "someone-new", "device_id": null, "via": null, "choice": null, "at": "2026-11-07T22:19:58.000Z"}}
            """#)
        #expect(future.winner?.by.isKnown == false)
    }

    // MARK: The other responses

    @Test func theHoldResponsesKeepEveryField() throws {
        let accepted = try decode(HoldAccepted.self, #"""
            {"hold_id": "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", "due_at": "2026-11-07T22:20:08.123Z", "op": "message",
             "target": "chat:48d63b54-1793914207", "answer_id": null, "message_id": "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", "replayed": true,
             "receipt": {"state": "held", "code": null, "text": "Held", "at": "2026-11-07T22:20:05.200Z"}}
            """#)
        #expect(accepted == HoldAccepted(
            holdId: "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", dueAt: time("2026-11-07T22:20:08.123Z"), op: .message,
            target: "chat:48d63b54-1793914207", answerId: nil, messageId: "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", replayed: true,
            receipt: Receipt(state: .held, code: nil, text: "Held", at: time("2026-11-07T22:20:05.200Z"))))
        let cancelled = try decode(HoldCancelled.self, #"""
            {"hold_id": "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", "state": "cancelled", "op": "answer", "target": "qna:2b3b5c56de32"}
            """#)
        #expect(cancelled == HoldCancelled(
            holdId: "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", state: .cancelled, op: .answer, target: "qna:2b3b5c56de32"))
        let opened = try decode(ChatOpened.self, #"{"chat_id": "chat:5e6f7a8b-1794003600", "created": true}"#)
        #expect(opened == ChatOpened(chatId: "chat:5e6f7a8b-1794003600", created: true))
    }

    @Test func theItemResponsesKeepTheirItem() throws {
        let object = try fixtureObject("c17-poll")
        let one = try WireCoding.decoder.decode(ItemResponse.self, from: json(["item": object]))
        #expect(one.item == (try WireCoding.decoder.decode(Item.self, from: Fixtures.data("c17-poll"))))
        #expect(throws: DecodingError.self) { try WireCoding.decoder.decode(ItemResponse.self, from: json(["item": ["id": 7]])) }
    }

    @Test func thePaneAndTheFleetKeepEveryField() throws {
        let pane = try decode(PaneResponse.self, #"""
            {"session_id": "c3d4e5f6-1794010000", "text": "$ make test\nok  42 tests", "captured_at": "2026-11-07T22:20:05.000Z", "lines": 2}
            """#)
        #expect(pane == PaneResponse(
            sessionId: "c3d4e5f6-1794010000", text: "$ make test\nok  42 tests", capturedAt: time("2026-11-07T22:20:05.000Z"), lines: 2))
        let fleet = try decode(FleetResponse.self, #"""
            {"fleet_rev": 4, "at": "2026-11-07T22:20:00.000Z", "conductors": [
              {"name": "director", "role": "director", "session_id": "0d1e2c3f-1793990000", "title": "director", "host": "hera",
               "topic": null, "text_version": null, "answers_enabled": false, "running": true, "chat_id": null},
              {"name": "nix-steward", "role": "steward", "session_id": "5e6f7a8b-1794003600", "title": "nix", "host": "andoria-08",
               "topic": "nix", "text_version": 2, "answers_enabled": true, "running": false, "chat_id": "chat:5e6f7a8b-1794003600"}]}
            """#)
        #expect(fleet == FleetResponse(fleetRev: 4, at: time("2026-11-07T22:20:00.000Z"), conductors: [
            Conductor(name: "director", role: "director", sessionId: "0d1e2c3f-1793990000", title: "director", host: "hera", topic: nil,
                      textVersion: nil, answersEnabled: false, running: true, chatId: nil),
            Conductor(name: "nix-steward", role: "steward", sessionId: "5e6f7a8b-1794003600", title: "nix", host: "andoria-08", topic: "nix",
                      textVersion: 2, answersEnabled: true, running: false, chatId: "chat:5e6f7a8b-1794003600"),
        ]))
        let none = try decode(FleetResponse.self, #"{"fleet_rev": null, "at": "2026-11-07T22:20:00.000Z", "conductors": []}"#)
        #expect(none.fleetRev == nil && none.conductors.isEmpty)
    }

    /// The reviews keep their approved commit, their head, their commits and their diffs with `diff_altered` (F20, which
    /// changes this test: `approved` and `head` were left undecoded before), and ignore `drift` and the approval's time and
    /// approver.
    @Test func theReviewsKeepCommitsAndDiffsAndIgnoreTheRest() throws {
        let router = try decode(RouterResponse.self, #"""
            {"approved": {"commit": "\#(hex("a", 40))", "approved_at": "2026-11-06T12:00:00.000Z", "approved_by": "terminal"},
             "head": "\#(hex("b", 40))",
             "commits": [{"commit": "\#(hex("b", 40))", "subject": "fix(discord): route contextual prose questions into source discussions",
                          "at": "2026-11-07T21:00:00.000Z"}],
             "files": [{"path": "director/direct_threads.py", "approved_sha256": "\#(hex("c", 64))",
                        "head_sha256": "\#(hex("d", 64))", "diff": "@@ -1 +1 @@\n-a\n+b\n", "diff_truncated": true, "diff_altered": true}],
             "drift": {"files": false, "stores": false}}
            """#)
        #expect(router == RouterResponse(
            approved: ReviewApproval(commit: hex("a", 40)), head: hex("b", 40),
            commits: [CommitInfo(
                commit: hex("b", 40), subject: "fix(discord): route contextual prose questions into source discussions",
                at: time("2026-11-07T21:00:00.000Z"))],
            files: [FileDiff(path: "director/direct_threads.py", approvedSha256: hex("c", 64),
                             headSha256: hex("d", 64), diff: "@@ -1 +1 @@\n-a\n+b\n", diffTruncated: true, diffAltered: true)]))
        // A file one side lacks, an optional copy file HEAD adds or drops, has `null` for that side's hash (C3.2).
        let sides = try decode(RouterResponse.self, #"""
            {"approved": {"commit": "\#(hex("a", 40))", "approved_at": "2026-11-06T12:00:00.000Z", "approved_by": "terminal"},
             "head": "\#(hex("b", 40))", "commits": [],
             "files": [{"path": "director/command_judge.py", "approved_sha256": null, "head_sha256": "\#(hex("d", 64))",
                        "diff": "+x\n", "diff_truncated": false, "diff_altered": false},
                       {"path": "director/turn_reader.py", "approved_sha256": "\#(hex("c", 64))", "head_sha256": null,
                        "diff": "-x\n", "diff_truncated": false, "diff_altered": true}],
             "drift": {"files": false, "stores": false}}
            """#)
        #expect(sides.files == [
            FileDiff(path: "director/command_judge.py", approvedSha256: nil, headSha256: hex("d", 64), diff: "+x\n",
                     diffTruncated: false),
            FileDiff(path: "director/turn_reader.py", approvedSha256: hex("c", 64), headSha256: nil, diff: "-x\n",
                     diffTruncated: false, diffAltered: true)])
        let builds = try decode(BuildsResponse.self, #"""
            {"approved": null, "head": "\#(hex("b", 40))", "commits": [], "diff": null, "diff_truncated": false, "diff_altered": false}
            """#)
        #expect(builds == BuildsResponse(approved: nil, head: hex("b", 40), commits: [], diff: nil, diffTruncated: false, diffAltered: false))
        let cut = try decode(BuildsResponse.self, #"""
            {"approved": {"commit": "\#(hex("a", 40))", "approved_at": "2026-11-06T12:00:00.000Z", "approved_by": "device:7c1e2b9a40d3"},
             "head": "\#(hex("b", 40))", "commits": [], "diff": "+x", "diff_truncated": true, "diff_altered": true}
            """#)
        #expect(cut == BuildsResponse(
            approved: ReviewApproval(commit: hex("a", 40)), head: hex("b", 40), commits: [], diff: "+x", diffTruncated: true,
            diffAltered: true))
        // A review that says nothing of whether its diff is altered is not one the app can judge: it does not decode.
        #expect(throws: (any Error).self) {
            try decode(BuildsResponse.self, #"{"approved": null, "head": null, "commits": [], "diff": "+x", "diff_truncated": true}"#)
        }
    }

    @Test func theApprovalPairingAndRosterAnswersKeepEveryField() throws {
        let approved = try decode(ApprovedResponse.self, #"""
            {"commit": "\#(hex("a", 40))", "approved_at": "2026-11-07T22:20:05.000Z", "audit_seq": 905}
            """#)
        #expect(approved == ApprovedResponse(commit: hex("a", 40), approvedAt: time("2026-11-07T22:20:05.000Z"), auditSeq: 905))
        let refresh = try decode(RefreshAccepted.self, #"""
            {"request_id": "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", "requested_at": "2026-11-07T22:20:05.000Z"}
            """#)
        #expect(refresh == RefreshAccepted(
            requestId: "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", requestedAt: time("2026-11-07T22:20:05.000Z")))
        let pair = try decode(PairAccepted.self, #"""
            {"device_id": "7c1e2b9a40d3", "state": "pending", "awaiting": ["terminal", "device"], "comparison_code": "239620",
             "gateway": "hera", "env": "dev"}
            """#)
        #expect(pair == PairAccepted(
            deviceId: "7c1e2b9a40d3", state: .pending, awaiting: ["terminal", "device"], comparisonCode: "239620", gateway: "hera", env: "dev"))
        let device = try decode(DeviceResponse.self, #"{"device": \#(Self.deviceJSON)}"#)
        #expect(device == DeviceResponse(device: Self.device))
        // The reply to a reset always says `tripped: false`; this sample is tripped, so that its fields can be told apart.
        let breaker = try decode(BreakerResponse.self, #"""
            {"breaker": {"tripped": true, "since": "2026-11-07T22:00:00.000Z", "cause": "answers_failed"}}
            """#)
        #expect(breaker == BreakerResponse(
            breaker: Breaker(tripped: true, since: time("2026-11-07T22:00:00.000Z"), cause: "answers_failed")))
        let reset = try decode(BreakerResponse.self, #"{"breaker": {"tripped": false, "since": null, "cause": null}}"#)
        #expect(reset.breaker == Breaker(tripped: false, since: nil, cause: nil))
        _ = try decode(NoContent.self, "{}")
    }

    @Test func textStaysAsReceived() throws {
        // C0.4: nothing here normalizes, trims or re-escapes a string, so a combining mark, an astral character, U+2028 and
        // Markdown stay as they came, which `==` cannot show (it treats canonically equal strings as equal).
        func scalars(_ string: String?) -> [Unicode.Scalar] { string.map { Array($0.unicodeScalars) } ?? [] }
        let text = "e\u{301} \u{1F600} line\u{2028}break **x** _y_ `z` [a](b)  "
        let pane = try WireCoding.decoder.decode(PaneResponse.self, from: json([
            "session_id": "c3d4e5f6-1794010000", "text": text, "captured_at": "2026-11-07T22:20:05.000Z", "lines": 1,
        ]))
        #expect(scalars(pane.text) == scalars(text))
        var message = Self.message
        message.text = text
        message.ask = text
        let again = try WireCoding.decoder.decode(ChatMessage.self, from: WireCoding.encoder.encode(message))
        #expect(scalars(again.text) == scalars(text) && scalars(again.ask) == scalars(text))
        let refusal = try WireCoding.decoder.decode(
            GatewayErrorBody.self, from: json(["error": ["code": "x", "reason": text, "args": [String: Int]()]]))
        #expect(scalars(refusal.error.reason) == scalars(text))
    }

    // MARK: Request bodies

    @Test func everyBodyWritesEveryKeyItsCallNames() {
        let digest = hex("d", 64)
        let uuid = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"
        let given = time("2026-11-07T22:20:05.123Z")
        #expect(canonical(AnswerBody(answerId: uuid, choice: "A", condition: "only after 18:00", displayDigest: digest,
                                     givenAt: given, holdMs: 0, outbox: true, path: .keyboard))
                == #"{"answer_id":"\#(uuid)","choice":"A","condition":"only after 18:00","display_digest":"\#(digest)","#
                + #""given_at":"2026-11-07T22:20:05.123Z","hold_ms":0,"outbox":true,"path":"keyboard"}"#)
        #expect(canonical(AnswerBody(answerId: uuid, choice: "2", condition: nil, displayDigest: digest,
                                     givenAt: given, holdMs: 6000, outbox: false, path: .swipe))
                == #"{"answer_id":"\#(uuid)","choice":"2","condition":null,"display_digest":"\#(digest)","#
                + #""given_at":"2026-11-07T22:20:05.123Z","hold_ms":6000,"outbox":false,"path":"swipe"}"#)
        #expect(canonical(HoldBody(holdMs: 3000)) == #"{"hold_ms":3000}"#)
        #expect(canonical(DropBody(displayDigest: digest, holdMs: 6000)) == #"{"confirmed":true,"display_digest":"\#(digest)","hold_ms":6000}"#)
        #expect(canonical(ReadBody(read: true, reason: "noise", holdMs: 3000)) == #"{"hold_ms":3000,"read":true,"reason":"noise"}"#)
        #expect(canonical(ReadBody(read: false, reason: nil, holdMs: 0)) == #"{"hold_ms":0,"read":false,"reason":null}"#)
        #expect(canonical(ReadBatchBody(ids: ["page:0123456789abcdef0123456789abcdef", "pipe:scanner-silent:1"], holdMs: 3000))
                == #"{"hold_ms":3000,"ids":["page:0123456789abcdef0123456789abcdef","pipe:scanner-silent:1"]}"#)
        #expect(canonical(ReadBatchBody(ids: [], holdMs: 0)) == #"{"hold_ms":0,"ids":[]}"#)
        #expect(canonical(MessageBody(messageId: uuid, text: "pause\n\"now\"", asCommand: true, confirm: "pause", holdMs: 10_000))
                == #"{"as_command":true,"confirm":"pause","hold_ms":10000,"message_id":"\#(uuid)","shown_message_id":null,"text":"pause\n\"now\""}"#)
        // Text is sent as the person wrote it: leading and trailing white space, blank lines and combining marks stay (C0.4).
        #expect(canonicalBytes(MessageBody(messageId: uuid, text: "  e\u{301}\n\n", asCommand: false, confirm: nil, holdMs: 0))
                == Array(#"{"as_command":false,"confirm":null,"hold_ms":0,"message_id":"\#(uuid)","shown_message_id":null,"text":"  e\#u{301}\n\n"}"#.utf8))
        #expect(canonicalBytes(AnswerBody(answerId: uuid, choice: "A", condition: " e\u{301} ", displayDigest: digest,
                                          givenAt: given, holdMs: 0, outbox: false, path: .screen))
                == Array((#"{"answer_id":"\#(uuid)","choice":"A","condition":" e\#u{301} ","display_digest":"\#(digest)","#
                          + #""given_at":"2026-11-07T22:20:05.123Z","hold_ms":0,"outbox":false,"path":"screen"}"#).utf8))
        #expect(canonical(ResendBody(resendId: uuid, holdMs: 3000)) == #"{"hold_ms":3000,"resend_id":"\#(uuid)","shown_message_id":null}"#)
        #expect(canonical(UndoDecisionBody(holdMs: 10_000)) == #"{"confirmed":true,"hold_ms":10000}"#)
        #expect(canonical(OpenChatBody(session: "5e6f7a8b-1794003600")) == #"{"session":"5e6f7a8b-1794003600"}"#)
        #expect(canonical(EmptyBody()) == "{}")
        #expect(canonical(CommitBody(commit: hex("a", 40))) == #"{"commit":"\#(hex("a", 40))"}"#)
        #expect(canonical(RefreshBody(profileExpiresAt: time("2026-11-12T22:00:00.000Z"))) == #"{"profile_expires_at":"2026-11-12T22:00:00.000Z"}"#)
        #expect(canonical(PresenceBody(foreground: true, touchedAt: time("2026-11-07T22:20:05.123Z")))
                == #"{"foreground":true,"touched_at":"2026-11-07T22:20:05.123Z"}"#)
        #expect(canonical(PresenceBody(foreground: false, touchedAt: nil)) == #"{"foreground":false,"touched_at":null}"#)
        #expect(canonical(RevokeBody()) == #"{"confirmed":true}"#)
    }

    @Test func bodiesCompareByEveryField() {
        let t = time("2026-11-07T22:20:05.123Z")
        #expect(PresenceBody(foreground: true, touchedAt: t) == PresenceBody(foreground: true, touchedAt: t))
        #expect(PresenceBody(foreground: true, touchedAt: t) != PresenceBody(foreground: false, touchedAt: t))
        #expect(PresenceBody(foreground: true, touchedAt: t) != PresenceBody(foreground: true, touchedAt: nil))
        let answer = AnswerBody(
            answerId: "a", choice: "1", condition: nil, displayDigest: "d", givenAt: t, holdMs: 3000, outbox: false, path: .screen)
        var changed = answer
        #expect(answer == changed)
        changed.outbox = true
        #expect(answer != changed)
        changed = answer
        changed.path = .swipe
        #expect(answer != changed)
        #expect(EmptyBody() == EmptyBody() && RevokeBody() == RevokeBody() && HoldBody(holdMs: 1) != HoldBody(holdMs: 2))
        #expect(ReadBody(read: true, reason: "read", holdMs: 0) != ReadBody(read: true, reason: "noise", holdMs: 0))
    }
}
