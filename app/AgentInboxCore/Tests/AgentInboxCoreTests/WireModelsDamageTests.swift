import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

private func decode<T: Decodable>(_ type: T.Type, _ text: String) throws -> T {
    try WireCoding.decoder.decode(T.self, from: Data(text.utf8))
}

private func hex(_ digit: Character, _ count: Int) -> String {
    String(repeating: digit, count: count)
}

/// What a damaged part of a response takes with it.
/// - A `health` block that cannot be read costs a sync page its health and nothing else, and a stream `health` frame only
///   itself. C10.1 has no Null column, C0.2 writes a key with no value as `null`, and the gateway has no approved router
///   copy before the first approval and no scanner pass before the first one.
/// - A `winner` or a `receipt` that cannot be read costs a refusal only itself, never `error.reason`, the line the app shows
///   as it stands (C0.6, C11.0).
/// - An event whose `data` cannot be read is described by the kind of decoding error and where it arose, never by the value
///   it held, which can be a Positron item's text (C1.6).
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20).
@Suite struct WireModelsDamageTests {
    static let poll = String(decoding: Fixtures.data("c17-poll"), as: UTF8.self)

    static let deviceJSON = #"""
        {"device_id": "7c1e2b9a40d3", "name": "iPhone", "platform": "ios", "key_storage": "secure-enclave", "state": "active",
         "awaiting": [], "paired_at": "2026-11-05T18:00:00.000Z", "revoked_at": null, "approved_by": "terminal",
         "sig_key_sha256": "\#(hex("a", 64))", "roster_key_sha256": "\#(hex("b", 64))", "build": null}
        """#

    static let device = Device(
        deviceId: "7c1e2b9a40d3", name: "iPhone", platform: "ios", keyStorage: "secure-enclave", state: .active, awaiting: [],
        pairedAt: WireTime(string: "2026-11-05T18:00:00.000Z"), revokedAt: nil, approvedBy: "terminal", sigKeySha256: hex("a", 64),
        rosterKeySha256: hex("b", 64), build: nil)

    static let audit = AuditPage(
        records: [AuditSummary(
            seq: 905, bodySha256: "b73f69eaf157bc399acb4b111cae77140471b00d64c716e47fc3cac75e4caff6",
            hash: "23e197243b359ee3b640f5427dd928177819ec4f6b49b0953c7f2d2f66b7008b", op: "answer", deviceId: "7c1e2b9a40d3",
            answerId: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", messageId: nil)],
        head: 905, more: false, base: AuditBase(seq: 0, hash: hex("0", 64)))

    static let counts = Counts(unread: 44, blocking: 12, rest: 32, badge: 9, check: 1, unreachable: ["clio": 11])

    /// A page with an item event and a roster event, one audit record, the roster and the counts, and `health` as given.
    static func page(health: String) -> String {
        #"""
        {"events": [{"seq": 1042, "at": "2026-11-07T22:08:10.000Z", "type": "item", "data": \#(poll)},
                    {"seq": 1043, "at": "2026-11-07T22:10:02.000Z", "type": "roster", "data": \#(deviceJSON)}],
         "next": 1043, "head": 1043, "more": false,
         "audit": {"records": [{"seq": 905, "body_sha256": "b73f69eaf157bc399acb4b111cae77140471b00d64c716e47fc3cac75e4caff6",
                                "hash": "23e197243b359ee3b640f5427dd928177819ec4f6b49b0953c7f2d2f66b7008b", "op": "answer",
                                "device_id": "7c1e2b9a40d3", "answer_id": "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "message_id": null}],
                   "head": 905, "more": false, "base": {"seq": 0, "hash": "\#(hex("0", 64))"}},
         "roster": [\#(deviceJSON)],
         "counts": {"unread": 44, "blocking": 12, "rest": 32, "badge": 9, "check": 1, "unreachable": {"clio": 11}},
         "health": \#(health), "server_time": "2026-11-07T22:20:05.311Z"}
        """#
    }

    /// `router_copy` before the first approval, when there is no approved commit to name.
    static let unapprovedRouterCopy = #"""
        {"router_copy": {"commit": null, "approved_at": null, "commits_since": 0, "files_changed": 0, "drift": false}}
        """#

    static let approvedRouterCopy = #"""
        {"router_copy": {"commit": "\#(hex("2", 40))", "approved_at": null, "commits_since": 0, "files_changed": 0, "drift": false}}
        """#

    // MARK: Health

    /// The scanner before any pass, the router copy before the first approval, the gateway whose commit git cannot read,
    /// and a device that reported no build (F19).
    static let healthWithLegalNulls = #"""
        {"gateway": {"env": "dev", "commit": null, "started_at": "2026-11-07T22:00:00.000Z"},
         "scanner": {"last_pass_at": null, "last_pass_ok": null, "silent_s": null, "hosts_ok": [], "hosts_failed": []},
         "router_copy": {"commit": null, "approved_at": null, "commits_since": 0, "files_changed": 0, "drift": false},
         "builds": [{"device_id": "7c1e2b9a40d3", "name": "iPhone", "commit": null, "profile_expires_at": null,
                     "approved": false, "last_refresh": null}]}
        """#

    /// F19: C10.1 and CC-3 give these keys null in normal states, and hera sends them so: the block is read whole, with
    /// each null as `nil`. The wire model's tests below pinned them as damage before the final contract.
    @Test func theHealthBlocksLegalNullsAreRead() throws {
        let health = try #require(try decode(SyncResponse.self, Self.page(health: Self.healthWithLegalNulls)).health)
        #expect(health.gateway?.commit == nil && health.gateway?.env == "dev")
        #expect(health.scanner?.lastPassOk == nil && health.scanner?.silentS == nil && health.scanner?.hostsOk == [])
        #expect(health.routerCopy?.commit == nil && health.routerCopy?.drift == false)
        #expect(health.builds?.first?.commit == nil && health.builds?.first?.name == "iPhone")
        #expect(try decode(Health.self, Self.unapprovedRouterCopy).routerCopy?.commit == nil)
    }

    @Test func aHealthBlockThatCannotBeReadCostsTheSyncOnlyItsHealth() throws {
        // F19: `router_copy.commit` and `scanner.silent_s` null are legal (above); what stays damage is a key missing, a
        // time that is not one, a value of the wrong kind.
        let damaged: [(String, String)] = [
            ("scanner.hosts_ok missing", #"{"scanner": {"last_pass_at": null, "last_pass_ok": false, "silent_s": 0, "hosts_failed": []}}"#),
            ("a time that is not one", #"{"at": "yesterday"}"#),
            ("not an object", #""ok""#),
        ]
        for (name, health) in damaged {
            let r = try decode(SyncResponse.self, Self.page(health: health))
            #expect(r.health == nil, "\(name)")
            #expect(r.events.map { $0.value?.seq } == [1042, 1043], "\(name)")
            guard case .item(let item) = r.events[0].value?.payload, case .roster(let device) = r.events[1].value?.payload
            else { Issue.record("\(name): the events lost their payloads"); continue }
            #expect(item.id == "qna:2b3b5c56de32" && device == Self.device, "\(name)")
            #expect(r.next == 1043 && r.head == 1043 && !r.more && r.serverTime.millis == 1_794_090_005_311, "\(name)")
            #expect(r.audit == Self.audit && r.roster == [Self.device] && r.counts == Self.counts, "\(name)")
        }
        // The same block with its commit is read whole: only what cannot be read is dropped.
        #expect(try decode(SyncResponse.self, Self.page(health: Self.approvedRouterCopy)).health?.routerCopy?.commit == hex("2", 40))
    }

    @Test func everyOtherKeyOfTheSyncStillFailsThePage() {
        let page = Self.page(health: "{}")
        let damaged: [(String, String)] = [
            ("counts.badge null", page.replacingOccurrences(of: #""badge": 9"#, with: #""badge": null"#)),
            ("audit.base missing", page.replacingOccurrences(of: #", "base": {"seq": 0, "hash": "\#(hex("0", 64))"}"#, with: "")),
            ("roster not a list", page.replacingOccurrences(of: #""roster": [\#(Self.deviceJSON)]"#, with: #""roster": \#(Self.deviceJSON)"#)),
            ("server_time not a time", page.replacingOccurrences(of: #""server_time": "2026-11-07T22:20:05.311Z""#,
                                                                 with: #""server_time": "now""#)),
        ]
        for (name, text) in damaged {
            #expect(text != page, "\(name): the sample did not change")
            #expect(throws: DecodingError.self, "\(name)") { try decode(SyncResponse.self, text) }
        }
    }

    @Test func aStreamHealthFrameWithTheSameDefectFailsAlone() throws {
        // A `health` frame carries the snapshot by itself (C2.4, C10.1), and each frame is read on its own: the damaged one
        // throws, one frame that the stream's reader skips, and the frame after it reads as usual. (F19: a null commit is
        // no damage, so the damaged frame lacks a key.)
        let frames = [
            #"{"scanner": {"last_pass_at": null, "last_pass_ok": false, "silent_s": 0, "hosts_failed": []}}"#,
            Self.approvedRouterCopy,
        ]
        #expect(throws: DecodingError.self) { try decode(Health.self, frames[0]) }
        #expect(try decode(Health.self, frames[1]).routerCopy?.commit == hex("2", 40))
    }

    // MARK: Refusals

    static let error = #"""
        {"code": "already_answered", "reason": "Already answered on Discord: 2.", "args": {"key": "2"}, "retry_after_s": null}
        """#
    static let winner = #"{"by": "discord", "device_id": null, "via": null, "choice": "2", "at": "2026-11-07T22:19:58.000Z"}"#
    static let receipt = #"{"state": "held", "code": "held", "text": "Answered 2 · Undo", "at": null}"#

    @Test func aRefusalKeepsItsLineWhenTheWinnersTimeIsNull() throws {
        let winner = Self.winner.replacingOccurrences(of: #""at": "2026-11-07T22:19:58.000Z""#, with: #""at": null"#)
        #expect(winner != Self.winner)
        let body = try decode(GatewayErrorBody.self, #"{"error": \#(Self.error), "winner": \#(winner)}"#)
        #expect(body.error.code == "already_answered" && body.error.reason == "Already answered on Discord: 2.")
        #expect(body.error.args == .object(["key": .string("2")]) && body.error.retryAfterS == nil)
        #expect(body.winner == nil && body.receipt == nil)
    }

    @Test func whatStandsBesideTheLineCostsOnlyItself() throws {
        // A receipt that cannot be read leaves the winner, and a winner that cannot be read leaves the receipt.
        let badReceipt = try decode(GatewayErrorBody.self, #"""
            {"error": \#(Self.error), "winner": \#(Self.winner), "receipt": {"state": null, "code": null, "text": "Held", "at": null}}
            """#)
        #expect(badReceipt.error.reason == "Already answered on Discord: 2." && badReceipt.receipt == nil)
        #expect(badReceipt.winner?.by == .discord && badReceipt.winner?.choice == "2")
        let badWinner = try decode(GatewayErrorBody.self, #"{"error": \#(Self.error), "winner": "discord", "receipt": \#(Self.receipt)}"#)
        #expect(badWinner.error.reason == "Already answered on Discord: 2." && badWinner.winner == nil)
        #expect(badWinner.receipt?.text == "Answered 2 · Undo")
        // The line itself is not optional: a body whose `error` cannot be read is not a refusal this build can show.
        #expect(throws: DecodingError.self) {
            try decode(GatewayErrorBody.self, #"{"error": {"code": "already_answered"}, "winner": \#(Self.winner)}"#)
        }
        #expect(throws: DecodingError.self) { try decode(GatewayErrorBody.self, #"{"winner": \#(Self.winner)}"#) }
    }

    // MARK: Undecodable payloads

    /// The text of the `.undecodable` payload of an event of `type` whose `data` is `data`.
    func undecodable(type: String, data: Any) throws -> String {
        let event = try JSONSerialization.data(withJSONObject: [
            "seq": 1043, "at": "2026-11-07T22:10:02.000Z", "type": type, "data": data,
        ])
        let decoded = try WireCoding.decoder.decode(Event.self, from: event)
        guard case .undecodable(let why) = decoded.payload else {
            Issue.record("a \(type) event decoded its data")
            return ""
        }
        return why
    }

    func fixture(_ name: String) throws -> [String: Any] {
        try #require(try JSONSerialization.jsonObject(with: Fixtures.data(name)) as? [String: Any])
    }

    @Test func aPositronItemsTextNeverReachesTheDescription() throws {
        // Text in a field that holds a time: the decoding error's own description quotes up to 40 characters of it.
        let text = "Approve the board bring-up on clio before 18:00"
        var item = try fixture("c17-positron")
        item["since"] = text
        let why = try undecodable(type: "item", data: item)
        #expect(why == "dataCorrupted at data.since")
        #expect(why.contains("dataCorrupted") && why.contains("data.since"))
        #expect(!why.contains(text) && !why.contains("Approve") && !why.contains("clio"))
        // Nor a key: the payload's one dictionary is a `JSONValue`, which fails at its own key, not at the one inside it.
        var keyed = try fixture("c17-positron")
        keyed["notified"] = [text: 1.5]
        #expect(try undecodable(type: "item", data: keyed) == "dataCorrupted at data.notified")
    }

    @Test func eachKindOfDecodingErrorIsNamedWithItsPath() throws {
        let poll = try fixture("c17-poll")
        func changed(_ change: (inout [String: Any]) -> Void) -> [String: Any] {
            var item = poll
            change(&item)
            return item
        }
        var options = try #require(poll["options"] as? [[String: Any]])
        options[1]["recommended"] = "yes"
        let cases: [(String, Any, String)] = [
            ("item", changed { $0["id"] = nil }, "keyNotFound at data.id"),
            ("item", changed { $0["id"] = NSNull() }, "valueNotFound at data.id"),
            ("item", changed { $0["seq"] = "1042" }, "typeMismatch at data.seq"),
            ("item", changed { $0["options"] = options }, "typeMismatch at data.options[1].recommended"),
            ("item", changed { $0["deadline"] = "Friday" }, "dataCorrupted at data.deadline"),
            ("roster", ["device_id": "7c1e2b9a40d3"], "keyNotFound at data.name"),
            ("hold", "held", "typeMismatch at data"),
            ("message", NSNull(), "valueNotFound at data"),
        ]
        for (type, data, expected) in cases {
            #expect(try undecodable(type: type, data: data) == expected, "\(expected)")
        }
        // An event that is missing its data is named by the key it lacks.
        let missing = try decode(Event.self, #"{"seq": 1, "at": "2026-11-07T22:10:03.000Z", "type": "item"}"#)
        guard case .undecodable(let why) = missing.payload else { Issue.record("no data, yet decoded"); return }
        #expect(why == "keyNotFound at data")
    }

    @Test func thePathRunsFromTheTopOfThePage() throws {
        // Within a sync page the path starts at the page: the event's place in `events`, then its data.
        var item = try fixture("c17-positron")
        item["since"] = "Approve the board bring-up on clio before 18:00"
        let event = try JSONSerialization.data(withJSONObject: ["seq": 1043, "at": "2026-11-07T22:10:02.000Z", "type": "item", "data": item])
        let page = Self.page(health: "{}").replacingOccurrences(
            of: #"{"seq": 1043, "at": "2026-11-07T22:10:02.000Z", "type": "roster", "data": \#(Self.deviceJSON)}"#,
            with: String(decoding: event, as: UTF8.self))
        #expect(page != Self.page(health: "{}"))
        let r = try decode(SyncResponse.self, page)
        guard case .undecodable(let why) = r.events[1].value?.payload else { Issue.record("event 1043 decoded"); return }
        #expect(why == "dataCorrupted at events[1].data.since")
    }
}
