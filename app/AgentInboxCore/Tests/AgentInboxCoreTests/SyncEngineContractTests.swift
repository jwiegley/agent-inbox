import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// The engine against C2.4, C2.5, §12.9 and §13.3 beyond the brief's seven tests: what each page and frame reports, the
/// chain's breaks and base, the roster's seeding, what cannot be read, the connection, revocation and the live loop. It
/// imports the package without `@testable`, as the app does, so it builds only against the engine's public API (PP-20).
@Suite struct SyncEngineContractTests {
    static let own = "7c1e2b9a40d3"
    static let zeros = String(repeating: "0", count: 64)
    // Vector A1 (C12): two links from hash_0.
    static let body1 = "2c8a995c328928f6b690413cb5e4c8070f65f275a7cc2aa573b9fd4fad0dae13"
    static let hash1 = "a082696710ffad16784689a16a63a57d0b5fd400908122bb52781d1861b8c862"
    static let body2 = "b73f69eaf157bc399acb4b111cae77140471b00d64c716e47fc3cac75e4caff6"
    static let hash2 = "23e197243b359ee3b640f5427dd928177819ec4f6b49b0953c7f2d2f66b7008b"
    static let poll = "qna:2b3b5c56de32", chat = "chat:48d63b54-1793914207"
    static let message = #"{"chat_id": "chat:48d63b54-1793914207", "message_id": "m-1000", "seq": 1000, "rev": 1, "from": "agent", "via": null, "device_id": null, "at": "2026-11-07T22:29:50.000Z", "text": "Shall I also migrate the 2025 archive now?", "format": "markdown", "ask": "Shall I also migrate the 2025 archive now?", "binding": "9a8b7c6d5e4f3a2b1c0d9e8f", "divider": null, "after_other_input": false, "delivery": null, "withheld": false}"#
    static let hold = #"{"hold_id": "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", "device_id": "7c1e2b9a40d3", "op": "answer", "target": "qna:2b3b5c56de32", "targets": null, "state": "held", "due_at": "2026-11-07T22:20:08.123Z", "reason": null}"#
    static let counts = #"data: {"unread": 0, "blocking": 0, "rest": 0, "badge": 0, "check": 0, "unreachable": {}}"#
    static let staleLine = "Request refused: this device's clock is off by more than a minute."
    static let stale = #"{"error": {"code": "signature_stale", "reason": "Request refused: this device's clock is off by more than a minute.", "args": {}, "retry_after_s": null}}"#
    static let resync = #"{"error": {"code": "resync", "reason": "Too far behind: reloading.", "args": {"oldest": 900, "head": 3000}, "retry_after_s": null}}"#
    static let pending = #"{"error": {"code": "device_pending", "reason": "Approve this device from an enrolled one.", "args": {"awaiting": ["device"]}, "retry_after_s": null}}"#
    static let revoked = #"{"error": {"code": "device_revoked", "reason": "This device was revoked.", "args": {}, "retry_after_s": null}}"#

    /// A fixture on one line, as the stream's `data:` carries it; JSON keeps no line break inside a string.
    static func fixture(_ name: String) -> String {
        String(decoding: Fixtures.data(name), as: UTF8.self).replacingOccurrences(of: "\n", with: " ")
    }
    static func event(_ seq: Int, _ type: String, _ data: String) -> String {
        #"{"seq": \#(seq), "at": "2026-11-07T22:20:00.000Z", "type": "\#(type)", "data": \#(data)}"#
    }
    static func device(_ id: String, _ name: String, _ state: String = "active") -> String {
        #"{"device_id": "\#(id)", "name": "\#(name)", "platform": "ios", "key_storage": "secure-enclave", "state": "\#(state)", "awaiting": [], "paired_at": "2026-11-07T20:00:00.000Z", "revoked_at": null, "approved_by": "terminal", "sig_key_sha256": "\#(String(repeating: "1", count: 64))", "roster_key_sha256": "\#(String(repeating: "2", count: 64))", "build": null}"#
    }
    static func record(
        _ seq: Int, _ body: String, _ hash: String, device: String? = nil, answer: String? = nil, message: String? = nil
    ) -> String {
        func json(_ s: String?) -> String { s.map { "\"\($0)\"" } ?? "null" }
        return #"{"seq": \#(seq), "body_sha256": "\#(body)", "hash": "\#(hash)", "op": "answer", "device_id": \#(json(device)), "answer_id": \#(json(answer)), "message_id": \#(json(message))}"#
    }
    static func page(
        _ events: [String] = [], next: Int, head: Int, records: [String] = [], auditHead: Int = 0, auditMore: Bool = false,
        base: (seq: Int, hash: String) = (0, zeros), roster: [String] = [], badge: Int = 0, health: String = "null",
        serverTime: String = "2026-11-07T22:20:05.000Z"
    ) -> String {
        #"{"events": [\#(events.joined(separator: ", "))], "next": \#(next), "head": \#(head), "more": false, "audit": {"records": [\#(records.joined(separator: ", "))], "head": \#(auditHead), "more": \#(auditMore), "base": {"seq": \#(base.seq), "hash": "\#(base.hash)"}}, "roster": [\#(roster.joined(separator: ", "))], "counts": {"unread": 0, "blocking": 0, "rest": 0, "badge": \#(badge), "check": 0, "unreachable": {}}, "health": \#(health), "server_time": "\#(serverTime)"}"#
    }
    /// The stream's body: each frame's lines, then the blank line that ends it.
    static func stream(_ frames: [[String]]) -> String {
        frames.flatMap { $0 + [""] }.joined(separator: "\n") + "\n"
    }
    static func decoded<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try WireCoding.decoder.decode(type, from: Data(json.utf8))
    }
    static func paired() throws -> InboxStore {
        let s = try InboxStore.inMemory()
        try s.setMeta(.pairing, Pairing(
            gateway: "hera", env: .prod, lan: HostPort(host: "192.168.1.10", port: 7443), wg: HostPort(host: "10.100.0.1", port: 7443),
            pin: String(repeating: "a", count: 64), deviceId: own, name: "iPhone", keysEnrolled: true))
        return s
    }
    /// An engine whose `sleep` records each delay and stops the live loop at the `sleepsBeforeStop`th, and whose `onChange`
    /// records each change and then moves `clock` on by `advancePerChange`.
    func engine(
        _ t: any HTTPTransport, _ s: InboxStore, _ r: Recorder, clock: TestClock = TestClock(),
        identity: any DeviceIdentity = TestIdentity(), sleepsBeforeStop: Int = 1, advancePerChange: TimeInterval = 0
    ) -> SyncEngine {
        let c = GatewayClient(transport: t, identity: identity, journal: s, now: { clock.now })
        return SyncEngine(
            client: c, store: s, build: BuildReport(commit: "dev", profileExpiresAt: nil), deviceName: "iPhone", badge: r,
            now: { clock.now },
            sleep: { d in r.sleeps.append(d); if r.sleeps.count >= sleepsBeforeStop { throw CancellationError() } },
            onChange: { r.changes.append($0); clock.advance(advancePerChange) })
    }

    // MARK: What a page reports (C2.4)

    @Test func aPageWritesItsEventsAndSaysWhatItWrote() async throws {
        let t = ScriptedTransport(), s = try Self.paired(), r = Recorder()
        let events = [Self.event(1, "item", Self.fixture("c17-poll")), Self.event(2, "message", Self.message),
                      Self.event(3, "hold", Self.hold), Self.event(4, "roster", Self.device("bbbbbbbbbbbb", "iPad"))]
        let roster = [Self.device(Self.own, "iPhone")]
        t.on("GET", "/v1/sync", status: 200, json: Self.page(events, next: 4, head: 4, roster: roster, badge: 3, health: "{}"))
        #expect(await engine(t, s, r).syncNow() == .synced(head: 4))
        let hold = try Self.decoded(Hold.self, Self.hold)
        // A page that reaches `head` carries its `server_time` in its change (ruling on Task 25b's I-2, Task 30b).
        let change = SyncChange(
            items: [Self.poll], messages: [Self.chat], holds: [hold], counts: true, health: true, roster: true,
            serverTime: WireTime(string: "2026-11-07T22:20:05.000Z"))
        #expect(r.changes == [change])
        #expect(try s.messages(chatId: Self.chat).map(\.messageId) == ["m-1000"] && s.holds() == [hold])
        // The page's roster is the whole roster; its roster event is not read.
        #expect(try s.meta(.roster, as: [Device].self)?.map(\.deviceId) == [Self.own])
        #expect(try r.badges == [3] && s.meta(.counts, as: Counts.self)?.badge == 3 && s.meta(.health, as: Health.self) != nil)
    }
    @Test func theBadgeIsSetOnceTheSyncIsCaughtUp() async throws {
        let t = ScriptedTransport(), s = try InboxStore.inMemory(), r = Recorder()
        for (next, badge) in [(1, 7), (2, 8), (3, 9)] {
            t.on("GET", "/v1/sync", status: 200, json: Self.page(next: next, head: 3, badge: badge))
        }
        #expect(await engine(t, s, r).syncNow() == .synced(head: 3))
        #expect(r.badges == [9] && r.changes.map(\.counts) == [true, true, true] && r.changes.map(\.health) == [false, false, false])
        #expect(try s.meta(.counts, as: Counts.self)?.badge == 9)
    }
    /// A catch-up is one sync: only its page that reaches `head` carries its `server_time`, since an earlier page, however
    /// late hera served it, may not yet carry an answer a later page brings, and the answer flow drops a write whose Undo waits
    /// for a sync by that time (ruling on Task 25b's I-2, Task 30b; review 1 of Task 30b).
    @Test func onlyThePageThatReachesHeadCarriesItsServerTime() async throws {
        let t = ScriptedTransport(), s = try InboxStore.inMemory(), r = Recorder()
        t.on("GET", "/v1/sync", status: 200, json: Self.page(next: 1, head: 2, serverTime: "2026-11-07T22:21:06.000Z"))
        t.on("GET", "/v1/sync", status: 200, json: Self.page(next: 2, head: 2, serverTime: "2026-11-07T22:21:07.000Z"))
        #expect(await engine(t, s, r).syncNow() == .synced(head: 2))
        #expect(r.changes.map(\.serverTime) == [nil, WireTime(string: "2026-11-07T22:21:07.000Z")])
        #expect(r.changes.map(\.counts) == [true, true], "each page still reports its change")
    }
    @Test func aPendingDeviceIsOfflineWithHerasLine() async throws {
        let t = ScriptedTransport(), s = try InboxStore.inMemory(), r = Recorder(), clock = TestClock()
        t.on("GET", "/v1/sync", status: 200, json: Self.page(next: 0, head: 0))
        t.on("GET", "/v1/sync", status: 403, json: Self.pending)
        let e = engine(t, s, r, clock: clock), synced = clock.now
        #expect(await e.syncNow() == .synced(head: 0))
        clock.advance(3)
        #expect(await e.syncNow() == .pending(line: "Approve this device from an enrolled one."))
        #expect(await e.connection == .offline(lastSynced: synced))
        #expect(await e.lastRefusalLine == nil)
        #expect(r.changes.count == 1 && r.badges == [0])
    }

    // MARK: The audit chain (§12.9, C2.4, C4.5)

    @Test func aBreakRaisesItsAlarmOnceAndKeepsTheCheckpoint() async throws {
        let t = ScriptedTransport(), s = try Self.paired(), r = Recorder()
        let broken = Self.record(1, Self.body1, Self.hash2)
        for _ in 0..<2 { t.on("GET", "/v1/sync", status: 200, json: Self.page(next: 0, head: 0, records: [broken], auditHead: 1)) }
        let e = engine(t, s, r)
        _ = await e.syncNow()
        _ = await e.syncNow()
        #expect(r.changes.map(\.alarms.count) == [1, 0] && r.changes[0].alarms.first?.id == "chain:1")
        #expect(try s.alarms().map(\.text) == ["The audit chain broke at record 1."])
        #expect(t.sent.map { $0.request.query.contains("audit_after=0") } == [true, true])
        #expect(try s.meta(.audit, as: AuditCheckpoint.self) == nil && s.meta(.lastSyncAt, as: WireTime.self) == nil)
    }
    @Test func lastSyncAtWaitsForTheAuditToBeVerifiedToItsHead() async throws {
        let t = ScriptedTransport(), s = try Self.paired(), r = Recorder(), clock = TestClock()
        let first = Self.record(1, Self.body1, Self.hash1), second = Self.record(2, Self.body2, Self.hash2)
        t.on("GET", "/v1/sync", status: 200, json: Self.page(next: 0, head: 0, records: [first], auditHead: 2, auditMore: true))
        // M2: a sync goes on while the audit has more, so the audit's second page is refused here to end the first sync
        // between the two pages.
        t.on("GET", "/v1/sync", status: 429, json: #"{"error": {"code": "rate_limited", "reason": "Too many requests: wait 5 s.", "args": {}, "retry_after_s": 5}}"#)
        t.on("GET", "/v1/sync", status: 200, json: Self.page(next: 0, head: 0, records: [second], auditHead: 2))
        let e = engine(t, s, r, clock: clock)
        _ = await e.syncNow()
        #expect(try s.meta(.audit, as: AuditCheckpoint.self) == AuditCheckpoint(seq: 1, hash: Self.hash1))
        #expect(try s.meta(.lastSyncAt, as: WireTime.self) == nil)
        clock.advance(7)
        _ = await e.syncNow()
        #expect(try s.meta(.audit, as: AuditCheckpoint.self) == AuditCheckpoint(seq: 2, hash: Self.hash2))
        #expect(try s.meta(.lastSyncAt, as: WireTime.self) == WireTime(date: clock.now))
        #expect(t.sent[1].request.query.contains("audit_after=1") && t.sent[2].request.query.contains("audit_after=1"))
    }

    /// M2: a sync whose events are caught up goes on while the audit has more, from the same cursor with the new checkpoint,
    /// so that one sync verifies the audit to its head and sets `lastSyncAt` and `verifiedAuditAt`.
    @Test func aSyncGoesOnWhileTheAuditHasMore() async throws {
        let t = ScriptedTransport(), s = try Self.paired(), r = Recorder()
        let first = Self.record(1, Self.body1, Self.hash1), second = Self.record(2, Self.body2, Self.hash2)
        t.on("GET", "/v1/sync", status: 200, json: Self.page(next: 1012, head: 1012, records: [first], auditHead: 2, auditMore: true, badge: 3))
        t.on("GET", "/v1/sync", status: 200, json: Self.page(next: 1012, head: 1012, records: [second], auditHead: 2, badge: 4))
        #expect(await engine(t, s, r).syncNow() == .synced(head: 1012))
        #expect(t.sent.map(\.request.query).map { $0.contains("audit_after=0") } == [true, false])
        #expect(t.sent[1].request.query.contains("audit_after=1") && t.sent[1].request.query.contains("after=1012"))
        #expect(try s.meta(.audit, as: AuditCheckpoint.self) == AuditCheckpoint(seq: 2, hash: Self.hash2))
        #expect(try s.meta(.lastSyncAt, as: WireTime.self) != nil && s.meta(.verifiedAuditAt, as: WireTime.self) != nil)
        #expect(r.badges == [4])
    }

    /// M2: an audit that says it has more but whose checkpoint did not move would be asked again for ever: the sync stops,
    /// offline, as a page whose `next` does not move does.
    @Test func anAuditWithMoreThatDoesNotMoveStallsTheSync() async throws {
        let t = ScriptedTransport(), s = try Self.paired(), r = Recorder()
        t.on("GET", "/v1/sync", status: 200, json: Self.page(next: 0, head: 0, auditHead: 2, auditMore: true))
        #expect(await engine(t, s, r).syncNow() == .offline)
        #expect(try t.sent.count == 1 && s.meta(.lastSyncAt, as: WireTime.self) == nil)
    }

    /// M2: a break stops the audit where it broke: the alarm stands and the sync ends as it did, without asking for more.
    @Test func aBreakWhileTheAuditHasMoreEndsTheSync() async throws {
        let t = ScriptedTransport(), s = try Self.paired(), r = Recorder()
        let wrong = Self.record(1, Self.body1, Self.hash2)
        t.on("GET", "/v1/sync", status: 200, json: Self.page(next: 0, head: 0, records: [wrong], auditHead: 2, auditMore: true))
        #expect(await engine(t, s, r).syncNow() == .synced(head: 0))
        #expect(try t.sent.count == 1 && s.alarms().map(\.id) == ["chain:1"])
    }

    // MARK: An audit that ends before the checkpoint (F14)

    /// F14: an audit whose head is below the device's checkpoint was rewound or replaced: the alarm `chain:<checkpoint>`
    /// stands, and neither the checkpoint nor `verifiedAuditAt` (nor `lastSyncAt`) moves.
    @Test func anAuditThatEndsBeforeTheCheckpointRaisesItsAlarmAndMovesNothing() async throws {
        let t = ScriptedTransport(), s = try Self.paired(), r = Recorder()
        let kept = AuditCheckpoint(seq: 905, hash: Self.hash2)
        try s.setMeta(.audit, kept)
        t.on("GET", "/v1/sync", status: 200, json: Self.page(next: 0, head: 0, auditHead: 3))
        #expect(await engine(t, s, r).syncNow() == .synced(head: 0))
        #expect(try s.alarms().map(\.id) == ["chain:905"])
        #expect(try s.alarms().first?.text == "The audit ends before this device's checkpoint at record 905.")
        #expect(Lines.auditEndsBeforeCheckpoint(seq: 905) == "The audit ends before this device's checkpoint at record 905.")
        #expect(try s.meta(.audit, as: AuditCheckpoint.self) == kept)
        #expect(try s.meta(.verifiedAuditAt, as: WireTime.self) == nil && s.meta(.lastSyncAt, as: WireTime.self) == nil)
        #expect(r.changes.first?.alarms.map(\.id) == ["chain:905"])
    }

    /// F14: John's acknowledgement of that alarm resets the checkpoint, so that the next sync verifies from the base; the
    /// alarm stays stored as the record, acknowledged. Acknowledging any other chain alarm resets nothing.
    @Test func acknowledgingTheRewindResetsTheCheckpointAndKeepsTheAlarm() async throws {
        let t = ScriptedTransport(), s = try Self.paired(), r = Recorder()
        try s.setMeta(.audit, AuditCheckpoint(seq: 905, hash: Self.hash2))
        try s.raise(.chainBroken(seq: 7, at: WireTime(millis: 1)))
        t.on("GET", "/v1/sync", status: 200, json: Self.page(next: 0, head: 0, auditHead: 3))
        let e = engine(t, s, r)
        _ = await e.syncNow()
        try s.acknowledge(alarmId: "chain:7", at: WireTime(millis: 2))
        #expect(try s.meta(.audit, as: AuditCheckpoint.self)?.seq == 905)
        try s.acknowledge(alarmId: "chain:905", at: WireTime(millis: 3))
        #expect(try s.meta(.audit, as: AuditCheckpoint.self) == nil)
        #expect(try s.alarms().first { $0.id == "chain:905" }?.acknowledgedAt == WireTime(millis: 3))
        let first = Self.record(1, Self.body1, Self.hash1)
        t.on("GET", "/v1/sync", status: 200, json: Self.page(next: 0, head: 0, records: [first], auditHead: 1))
        #expect(await e.syncNow() == .synced(head: 0))
        #expect(t.sent.last?.request.query.contains("audit_after=0") == true)
        #expect(try s.meta(.audit, as: AuditCheckpoint.self) == AuditCheckpoint(seq: 1, hash: Self.hash1))
        #expect(try s.meta(.verifiedAuditAt, as: WireTime.self) != nil)
    }
    @Test func aCheckpointThePruneOvertookRaisesItsAlarmAndMovesToTheBase() async throws {
        let t = ScriptedTransport(), s = try Self.paired(), r = Recorder()
        try s.setMeta(.audit, AuditCheckpoint(seq: 1, hash: Self.hash1))
        t.on("GET", "/v1/sync", status: 200, json: Self.page(next: 0, head: 0, auditHead: 2, base: (2, Self.hash2)))
        _ = await engine(t, s, r).syncNow()
        #expect(try s.alarms().map(\.id) == ["chain:1"] && s.alarms().first?.text == Lines.auditPrunedPastCheckpoint(seq: 1))
        #expect(try s.meta(.audit, as: AuditCheckpoint.self) == AuditCheckpoint(seq: 2, hash: Self.hash2))
        #expect(try s.meta(.lastSyncAt, as: WireTime.self) != nil)
    }
    @Test func strangersAreNamedByTheIdTheJournalLacks() async throws {
        let t = ScriptedTransport(), s = try Self.paired(), r = Recorder()
        let sent = "aaaaaaaa-0000-4000-8000-000000000001", forged = "bbbbbbbb-0000-4000-8000-000000000002"
        try s.record(sent, kind: .answer, at: WireTime(millis: 0))
        let records = [Self.record(1, Self.body1, Self.hash1, device: Self.own, answer: sent, message: forged),
                       Self.record(2, Self.body2, Self.hash2, device: "0123456789ab", answer: "cccccccc-0000-4000-8000-000000000003")]
        t.on("GET", "/v1/sync", status: 200, json: Self.page(next: 0, head: 0, records: records, auditHead: 2))
        _ = await engine(t, s, r).syncNow()
        #expect(try s.alarms().map(\.id) == ["stranger:" + forged])
        #expect(r.changes.first?.alarms.map(\.id) == ["stranger:" + forged])
    }
    @Test func withoutAPairingNothingIsAttributedToTheDevice() async throws {
        let t = ScriptedTransport(), s = try InboxStore.inMemory(), r = Recorder()
        let record = Self.record(1, Self.body1, Self.hash1, device: Self.own, answer: "aaaaaaaa-0000-4000-8000-000000000001")
        t.on("GET", "/v1/sync", status: 200, json: Self.page(next: 0, head: 0, records: [record], auditHead: 1))
        #expect(await engine(t, s, r).syncNow() == .synced(head: 0))
        #expect(try s.alarms().isEmpty && s.meta(.audit, as: AuditCheckpoint.self) == AuditCheckpoint(seq: 1, hash: Self.hash1))
    }

    // MARK: The roster (§13.3)

    @Test func theFirstSyncSeedsTheKnownDevicesAndLaterOnesAlarm() async throws {
        let t = ScriptedTransport(), s = try Self.paired(), r = Recorder()
        t.on("GET", "/v1/sync", status: 200, json: Self.page(next: 0, head: 0, roster: [
            Self.device("aaaaaaaaaaaa", "iPad"), Self.device("cccccccccccc", "Mac", "pending")]))
        t.on("GET", "/v1/sync", status: 200, json: Self.page(next: 0, head: 0, roster: [
            Self.device(Self.own, "iPhone"), Self.device("aaaaaaaaaaaa", "iPad"), Self.device("cccccccccccc", "Mac"),
            Self.device("dddddddddddd", "Mallory's iPad"), Self.device("eeeeeeeeeeee", "Old iPad", "revoked"),
            Self.device("ffffffffffff", "New", "pending")]))
        let e = engine(t, s, r)
        _ = await e.syncNow()
        #expect(try s.meta(.knownDevices, as: [String].self) == ["aaaaaaaaaaaa", "cccccccccccc"] && s.alarms().isEmpty)
        _ = await e.syncNow()
        #expect(try s.alarms().map(\.id) == ["unseen:dddddddddddd"])
        #expect(try s.alarms().first?.text == "A device you did not approve is enrolled: Mallory's iPad")
        #expect(try r.changes.map(\.alarms.count) == [0, 1] && s.meta(.knownDevices, as: [String].self) == ["aaaaaaaaaaaa", "cccccccccccc"])
    }
    // MARK: A device this device approves (§13.3; F13, F16)

    static let approveReply = #"{"device": {"device_id": "bbbbbbbbbbbb", "name": "iPad", "platform": "ipados", "key_storage": "secure-enclave", "state": "active", "awaiting": [], "paired_at": null, "revoked_at": null, "approved_by": "device:7c1e2b9a40d3", "sig_key_sha256": "", "roster_key_sha256": "", "build": null}}"#
    static let notPending = #"{"error": {"code": "not_pending", "reason": "That device is not waiting for approval.", "args": {}, "retry_after_s": null}}"#

    /// The iPad, pending, waiting for this device's approval alone.
    static func iPad() throws -> Device {
        var device = try decoded(Device.self, self.device("bbbbbbbbbbbb", "iPad", "pending"))
        device.awaiting = ["device"]
        return device
    }

    /// A roster model over `t` for this device, recording its approvals in `s`'s known devices.
    @MainActor func roster(
        _ t: ScriptedTransport, _ s: InboxStore, identity: any DeviceIdentity = TestIdentity(), token: PairingToken = PairingToken()
    ) -> RosterModel {
        RosterModel(
            client: GatewayClient(transport: t, identity: identity, journal: s, now: { TestClock().now }, token: token),
            ownDeviceId: Self.own, knownDevices: s)
    }

    /// The day-one flow (§13.3): John approves his iPad from this iPhone, and the sync after it finds the iPad active. Its id
    /// was recorded in the known devices before the signed approve went, so that sync raises no `unseen`.
    @MainActor @Test func aDeviceThisDeviceApprovedRaisesNoAlarm() async throws {
        let t = ScriptedTransport(), s = try Self.paired(), r = Recorder()
        t.on("GET", "/v1/sync", status: 200, json: Self.page(next: 0, head: 0, roster: [Self.device("aaaaaaaaaaaa", "Mac")]))
        t.on("POST", "/v1/devices/bbbbbbbbbbbb/approve", status: 200, json: Self.approveReply)
        t.on("GET", "/v1/sync", status: 200, json: Self.page(next: 0, head: 0, roster: [
            Self.device(Self.own, "iPhone"), Self.device("aaaaaaaaaaaa", "Mac"), Self.device("bbbbbbbbbbbb", "iPad")]))
        let e = engine(t, s, r)
        _ = await e.syncNow()
        #expect(await roster(t, s).approve(try Self.iPad()))
        #expect(try s.meta(.knownDevices, as: [String].self) == ["aaaaaaaaaaaa", "bbbbbbbbbbbb"])
        _ = await e.syncNow()
        #expect(try s.alarms().isEmpty)
    }

    /// The id is recorded before the call goes, so an approval whose reply was lost, which hera may have taken, keeps it; one
    /// hera refused, and one the device could not sign, which never went, take it out again, and a later roster that shows
    /// that device active raises `unseen` for it. `approved_by` is never read: a roster that names this device as the
    /// approver of a device it did not approve still alarms.
    @MainActor @Test func aRefusedApprovalLeavesTheDeviceUnknownAndALostOneKnown() async throws {
        let t = ScriptedTransport(), s = try Self.paired(), r = Recorder()
        try s.setMeta(.knownDevices, ["aaaaaaaaaaaa"])
        t.on("POST", "/v1/devices/bbbbbbbbbbbb/approve", status: 409, json: Self.notPending)
        #expect(await !roster(t, s).approve(try Self.iPad()))
        #expect(try s.meta(.knownDevices, as: [String].self) == ["aaaaaaaaaaaa"])
        #expect(await !roster(t, s, identity: RosterCannotSign()).approve(try Self.iPad()))
        #expect(try s.meta(.knownDevices, as: [String].self) == ["aaaaaaaaaaaa"] && t.sent.count == 1)
        var approvedByMe = try Self.decoded(Device.self, Self.device("bbbbbbbbbbbb", "iPad"))
        approvedByMe.approvedBy = "device:\(Self.own)"
        t.on("GET", "/v1/sync", status: 200, json: Self.page(next: 0, head: 0, roster: [
            Self.device("aaaaaaaaaaaa", "Mac"), String(decoding: try WireCoding.encoder.encode(approvedByMe), as: UTF8.self)]))
        _ = await engine(t, s, r).syncNow()
        #expect(try s.alarms().map(\.id) == ["unseen:bbbbbbbbbbbb"])
        // The re-review of slice B: a call no listener was reached for, and one refused because the pairing has ended, never
        // went: the id goes, and the first shows the offline line.
        t.fail(.lan, with: .notConnected)
        t.fail(.wg, with: .notConnected)
        let unreached = roster(t, s)
        #expect(await !unreached.approve(try Self.iPad()))
        #expect(try s.meta(.knownDevices, as: [String].self) == ["aaaaaaaaaaaa"] && unreached.line != nil)
        let attempts = t.sent.count, ended = PairingToken()
        ended.close()
        #expect(await !roster(t, s, token: ended).approve(try Self.iPad()))
        #expect(try s.meta(.knownDevices, as: [String].self) == ["aaaaaaaaaaaa"] && t.sent.count == attempts)
        // A reply lost on its way may follow a request hera took: the id stays.
        t.fail(.lan, with: .lost)
        #expect(await !roster(t, s).approve(try Self.iPad()))
        #expect(try s.meta(.knownDevices, as: [String].self) == ["aaaaaaaaaaaa", "bbbbbbbbbbbb"])
    }

    /// No known devices are kept before the first sync after a pairing seeds them with hera's whole roster: an approval then
    /// leaves the set absent, and the seed covers the device. A device already known is not taken out by a refusal.
    @MainActor @Test func anAbsentKnownSetStaysAbsentAndAKnownDeviceStays() async throws {
        let t = ScriptedTransport(), s = try Self.paired()
        t.on("POST", "/v1/devices/bbbbbbbbbbbb/approve", status: 200, json: Self.approveReply)
        #expect(await roster(t, s).approve(try Self.iPad()))
        #expect(try s.meta(.knownDevices, as: [String].self) == nil)
        try s.setMeta(.knownDevices, ["bbbbbbbbbbbb"])
        t.on("POST", "/v1/devices/bbbbbbbbbbbb/approve", status: 409, json: Self.notPending)
        #expect(await !roster(t, s).approve(try Self.iPad()))
        #expect(try s.meta(.knownDevices, as: [String].self) == ["bbbbbbbbbbbb"])
    }

    @Test func anEmptyFirstRosterIsStillTheSeed() async throws {
        let t = ScriptedTransport(), s = try Self.paired(), r = Recorder()
        t.on("GET", "/v1/sync", status: 200, json: Self.page(next: 0, head: 0))
        t.on("GET", "/v1/sync", status: 200, json: Self.page(next: 0, head: 0, roster: [Self.device("dddddddddddd", "Mallory's iPad")]))
        let e = engine(t, s, r)
        _ = await e.syncNow()
        #expect(try s.meta(.knownDevices, as: [String].self) == [])
        _ = await e.syncNow()
        #expect(try s.alarms().map(\.id) == ["unseen:dddddddddddd"])
    }

    // MARK: What cannot be read (C0.2, C2.4)

    @Test func whatCannotBeReadIsCountedAndShown() async throws {
        let t = ScriptedTransport(), s = try InboxStore.inMemory(), r = Recorder()
        let events = [#"{"seq": "one"}"#, Self.event(2, "item", #"{"id": 7}"#), Self.event(3, "fleet2", "{}"),
                      Self.event(4, "item", Self.fixture("c17-poll"))]
        t.on("GET", "/v1/sync", status: 200, json: Self.page(events, next: 4, head: 4))
        t.on("GET", "/v1/sync", status: 410, json: Self.resync)
        t.on("GET", "/v1/items", status: 200, json: #"{"items": ["# + Self.fixture("c17-steward") + #", {"id": 7}], "head": 3000}"#)
        t.on("GET", "/v1/history", status: 200, json: #"{"items": [], "next_cursor": null, "head": 3000}"#)
        t.on("GET", "/v1/sync", status: 200, json: Self.page(next: 3000, head: 3000))
        let e = engine(t, s, r)
        #expect(await e.unreadableLine == nil)
        #expect(await e.syncNow() == .synced(head: 4))
        #expect(try s.cursor() == 4)
        #expect(await e.unreadableLine == "2 items could not be read")
        // A resync replaces what the skipped elements left stale, and counts its own.
        #expect(await e.syncNow() == .resynced(head: 3000))
        #expect(await e.unreadableLine == "1 item could not be read")
        #expect(Lines.itemsCouldNotBeRead(1) == "1 item could not be read" && Lines.itemsCouldNotBeRead(12) == "12 items could not be read")
    }

    // MARK: Resync (C2.5)

    @Test func aResyncReadsEveryHistoryPageAndSaysSo() async throws {
        let t = ScriptedTransport(), s = try InboxStore.inMemory(), r = Recorder()
        try s.setMeta(.cursor, 12)
        t.on("GET", "/v1/sync", status: 410, json: Self.resync)
        t.on("GET", "/v1/items", status: 200, json: #"{"items": ["# + Self.fixture("c17-poll") + #"], "head": 3000}"#)
        t.on("GET", "/v1/history", status: 200, json: #"{"items": ["# + Self.fixture("answered") + #"], "next_cursor": "1", "head": 3000}"#)
        let steward = Self.fixture("c17-steward")
        t.on("GET", "/v1/history", status: 200, json: #"{"items": ["# + steward + #"], "next_cursor": null, "head": 3000}"#)
        t.on("GET", "/v1/sync", status: 200, json: Self.page(next: 3000, head: 3000, badge: 4))
        #expect(await engine(t, s, r).syncNow() == .resynced(head: 3000))
        #expect(t.sent.map { $0.request.path + "?" + $0.request.query } == [
            "/v1/sync?after=12&limit=500&audit_after=0&build=dev", "/v1/items?state=open",
            "/v1/history?since=2026-10-08T22:20:05.000Z&limit=200", "/v1/history?since=2026-10-08T22:20:05.000Z&limit=200&cursor=1",
            "/v1/sync?after=3000&limit=500&audit_after=0&build=dev",
        ])
        #expect(r.changes.first == SyncChange(items: [Self.poll, "qna:e1e2e3e4e5e6", "stq:nix-steward:nix-4"], resynced: true))
        #expect(try r.changes.count == 2 && r.badges == [4] && s.item(id: "stq:nix-steward:nix-4") != nil)
    }
    @Test func aSecondResyncInOneSyncIsARefusal() async throws {
        let t = ScriptedTransport(), s = try InboxStore.inMemory(), r = Recorder()
        t.on("GET", "/v1/sync", status: 410, json: Self.resync)
        t.on("GET", "/v1/items", status: 200, json: #"{"items": [], "head": 3000}"#)
        t.on("GET", "/v1/history", status: 200, json: #"{"items": [], "next_cursor": null, "head": 3000}"#)
        t.on("GET", "/v1/sync", status: 410, json: Self.resync)
        let e = engine(t, s, r)
        #expect(await e.syncNow() == .refused(code: "resync", line: "Too far behind: reloading."))
        #expect(await e.lastRefusalLine == "Too far behind: reloading.")
        #expect(t.sent.count == 4)
    }
    @Test func aPageThatGoesNowhereEndsTheSync() async throws {
        let t = ScriptedTransport(), s = try InboxStore.inMemory(), r = Recorder()
        for _ in 0..<2 { t.on("GET", "/v1/sync", status: 200, json: Self.page(next: 0, head: 9)) }
        #expect(await engine(t, s, r).syncNow() == .offline && t.sent.count == 1)
    }

    // MARK: The connection and the refusal line

    @Test func failuresGoOfflineAndOnlyASuccessClearsTheRefusal() async throws {
        let t = ScriptedTransport(), s = try InboxStore.inMemory(), r = Recorder(), clock = TestClock()
        let e = engine(t, s, r, clock: clock)
        #expect(await e.connection == .offline(lastSynced: nil))
        t.on("GET", "/v1/sync", status: 401, json: Self.stale)
        #expect(await e.syncNow() == .refused(code: "signature_stale", line: Self.staleLine))
        t.fail(.lan, with: .notConnected)
        t.fail(.wg, with: .notConnected)
        #expect(await e.syncNow() == .offline)
        #expect(await e.lastRefusalLine == Self.staleLine)
        t.on("GET", "/v1/sync", status: 200, json: #"{"events": []}"#)
        #expect(await e.syncNow() == .offline)
        #expect(await e.connection == .offline(lastSynced: nil))
        clock.advance(10)
        let synced = clock.now
        t.on("GET", "/v1/sync", status: 200, json: Self.page(next: 0, head: 0))
        #expect(await e.syncNow() == .synced(head: 0))
        #expect(await e.lastRefusalLine == nil)
        #expect(await e.connection == .live(lastHeard: synced))
        clock.advance(5)
        t.fail(.lan, with: .lost)
        t.fail(.wg, with: .lost)
        #expect(await e.syncNow() == .offline)
        #expect(await e.connection == .offline(lastSynced: synced))
        #expect(r.badges == [0] && r.changes.count == 1)
    }
    /// M33: a sync cancelled on its way, as `stopTalking()` cancels one at the app's background, says nothing of hera: the
    /// connection stays as it was.
    @Test func aCancelledSyncIsNoNews() async throws {
        let t = ScriptedTransport(), s = try InboxStore.inMemory(), r = Recorder(), clock = TestClock()
        let e = engine(t, s, r, clock: clock)
        t.on("GET", "/v1/sync", status: 200, json: Self.page(next: 0, head: 0))
        #expect(await e.syncNow() == .synced(head: 0))
        let synced = clock.now
        let held = t.gate("GET", "/v1/sync")
        let syncing = Task { await e.syncNow() }
        try await held.arrived()
        syncing.cancel()
        #expect(await syncing.value == .offline)
        #expect(await e.connection == .live(lastHeard: synced))
    }

    /// M33: an app sync that no listener answers while this engine's stream is open and heard from leaves the connection
    /// live: the stream is the better witness. Once no stream is open, a failed sync goes offline as before.
    @Test(.timeLimit(.minutes(1))) func aFailedSyncWhileTheStreamIsOpenLeavesTheConnectionLive() async throws {
        let clock = TestClock(), fake = FakeGateway(now: { clock.now }), s = try Self.paired(), r = Recorder()
        let e = engine(fake, s, r, clock: clock)
        let live = Task { await e.runLive() }
        let deadline = ContinuousClock.now + .seconds(60)
        while !fake.requests.contains(where: { $0.path == "/v1/stream" }) {
            try #require(ContinuousClock.now < deadline, "no stream within 60 s")
            try await Task.sleep(for: .milliseconds(2))
        }
        fake.fail(.lan, with: .notConnected, times: 1)
        fake.fail(.wg, with: .notConnected, times: 1)
        #expect(await e.syncNow() == .offline)
        guard case .live = await e.connection else { Issue.record("the open stream's connection went offline"); return }
        live.cancel()
        _ = await live.value
        fake.fail(.lan, with: .notConnected, times: 1)
        fake.fail(.wg, with: .notConnected, times: 1)
        #expect(await e.syncNow() == .offline)
        guard case .offline = await e.connection else { Issue.record("with no stream open, a failed sync stays live"); return }
    }

    @Test func aDeviceWithoutAnIdSendsNothing() async throws {
        struct NoDevice: DeviceIdentity {
            func deviceId() async -> String? { nil }
            func keys() async throws -> DeviceKeys { try await TestIdentity().keys() }
            func signingKey() async throws -> any SigningKey { try await TestIdentity().signingKey() }
        }
        let t = ScriptedTransport(), s = try InboxStore.inMemory(), r = Recorder()
        #expect(await engine(t, s, r, identity: NoDevice()).syncNow() == .offline && t.sent.isEmpty)
    }
    @Test func revocationWipesClearsTheBadgeAndSaysSo() async throws {
        let t = ScriptedTransport(), s = try Self.paired(), r = Recorder()
        try s.upsert(items: [try WireCoding.decoder.decode(Item.self, from: Fixtures.data("c17-poll"))])
        try s.setMeta(.cursor, 5)
        try s.setMeta(.lastSyncAt, WireTime(millis: 1_794_000_000_000))
        try s.raise(DeviceAlarm.chainBroken(seq: 3, at: WireTime(millis: 0)))
        t.on("GET", "/v1/sync", status: 403, json: Self.revoked)
        let e = engine(t, s, r)
        #expect(await e.connection == .offline(lastSynced: Date(timeIntervalSince1970: 1_794_000_000)))
        #expect(await e.syncNow() == .revoked)
        #expect(r.changes == [SyncChange(revoked: true)] && r.badges == [0])
        #expect(await e.connection == .offline(lastSynced: nil))
        #expect(try s.cursor() == 0 && s.alarms().isEmpty && s.item(id: Self.poll) == nil && s.meta(.pairing, as: Pairing.self) == nil)
        // What the device last synced went with the store: a later failure has no time to show.
        #expect(await e.syncNow() == .refused(code: "not_found", line: "Item not found."))
        #expect(await e.connection == .offline(lastSynced: nil))
    }

    // MARK: The live loop (C2.4)

    @Test func theLiveLoopAppliesEachFrameAndReportsIt() async throws {
        let t = ScriptedTransport(), s = try Self.paired(), r = Recorder(), clock = TestClock()
        t.on("GET", "/v1/sync", status: 200, json: Self.page(next: 10, head: 10, roster: [Self.device(Self.own, "iPhone")], badge: 2))
        let mallory = Self.device("bbbbbbbbbbbb", "Mallory's iPad"), revoked = Self.device("bbbbbbbbbbbb", "Mallory's iPad", "revoked")
        t.on("GET", "/v1/stream", status: 200, json: Self.stream([
            ["id: 11", "event: item", "data: " + Self.event(11, "item", Self.fixture("c17-poll"))],
            ["event: counts", #"data: {"unread": 1, "blocking": 1, "rest": 0, "badge": 5, "check": 0, "unreachable": {}}"#],
            [": keepalive 2026-11-07T22:20:20.000Z"],
            ["id: 12", "event: message", "data: " + Self.event(12, "message", Self.message)],
            ["id: 13", "event: hold", "data: " + Self.event(13, "hold", Self.hold)],
            ["id: 14", "event: roster", "data: " + Self.event(14, "roster", mallory)],
            ["id: 15", "event: item", "data: " + Self.event(15, "item", #"{"id": 7}"#)],
            ["id: 16", "event: fleet2", "data: {}"],
            ["event: health", "data: {}"],
            // A counts frame that cannot be read changes nothing; a log event that cannot be read is counted and passed.
            ["event: counts", "data: {}"],
            ["id: 17", "event: hold", "data: not JSON"],
            ["id: 18", "event: roster", "data: " + Self.event(18, "roster", revoked)],
        ]))
        let e = engine(t, s, r, clock: clock)
        await e.runLive()
        let alarm = DeviceAlarm.unseen(try Self.decoded(Device.self, mallory), at: WireTime(date: clock.now))
        #expect(Array(r.changes.dropFirst()) == [
            SyncChange(items: [Self.poll]), SyncChange(counts: true), SyncChange(messages: [Self.chat]),
            SyncChange(holds: [try Self.decoded(Hold.self, Self.hold)]), SyncChange(roster: true, alarms: [alarm]),
            SyncChange(), SyncChange(), SyncChange(health: true), SyncChange(), SyncChange(), SyncChange(roster: true),
        ])
        #expect(t.sent.map(\.request.path) == ["/v1/sync", "/v1/stream"] && t.sent[1].request.query == "after=10")
        #expect(try s.cursor() == 18 && s.item(id: Self.poll) != nil && s.holds().count == 1)
        let roster = try s.meta(.roster, as: [Device].self)?.map { "\($0.deviceId) \($0.state.rawValue)" }
        #expect(try roster == ["\(Self.own) active", "bbbbbbbbbbbb revoked"] && s.alarms() == [alarm])
        #expect(try r.badges == [2, 5] && s.meta(.counts, as: Counts.self)?.badge == 5 && s.meta(.health, as: Health.self) != nil)
        #expect(await e.unreadableLine == "2 items could not be read")
        #expect(await e.connection == .live(lastHeard: clock.now))
        #expect(r.sleeps == [.seconds(1)])
    }
    @Test func aStreamedEventTheDeviceCannotUseStillMovesTheCursor() async throws {
        // A type this build does not list is passed silently; a log event that cannot be read is passed and counted (CC-15).
        let frames: [(frame: [String], line: String?)] = [
            (["id: 11", "event: fleet2", "data: {}"], nil),
            (["id: 11", "event: item", "data: not JSON"], "1 item could not be read"),
        ]
        for (frame, line) in frames {
            let t = ScriptedTransport(), s = try InboxStore.inMemory(), r = Recorder()
            t.on("GET", "/v1/sync", status: 200, json: Self.page(next: 10, head: 10))
            t.on("GET", "/v1/stream", status: 200, json: Self.stream([frame]))
            let e = engine(t, s, r)
            await e.runLive()
            #expect(try s.cursor() == 11 && r.changes.last == SyncChange())
            #expect(await e.unreadableLine == line)
        }
    }
    @Test func theDeviceWasLastSyncedWhenItLastHeardTheStream() async throws {
        let t = ScriptedTransport(), s = try InboxStore.inMemory(), r = Recorder(), clock = TestClock()
        let start = clock.now
        t.on("GET", "/v1/sync", status: 200, json: Self.page(next: 0, head: 0))
        t.on("GET", "/v1/stream", status: 200, json: Self.stream([
            ["event: counts", Self.counts], ["event: counts", Self.counts], [": keepalive 2026-11-07T22:20:35.000Z"]]))
        // Each change moves the clock 10 s: the sync is heard at +10, the frames at +10 and +20, the comment at +30. The
        // second sync finds nothing scripted and is refused.
        let e = engine(t, s, r, clock: clock, sleepsBeforeStop: 2, advancePerChange: 10)
        await e.runLive()
        #expect(await e.connection == .offline(lastSynced: start + 30))
    }
    @Test func aPageOvertakenOnItsWayIsReadAgainFromTheNewCursor() async throws {
        let m = Meanwhile(), s = try InboxStore.inMemory(), r = Recorder()
        let newer = Self.fixture("c17-poll"), older = newer.replacingOccurrences(of: #""state": "open""#, with: #""state": "marked_read""#)
        let poll = try Self.decoded(Item.self, newer)
        // While the first page is on its way, a frame of the stream stores the poll at seq 30 and moves the cursor there.
        m.meanwhile = {
            try s.apply(SyncBatch(items: [poll], messages: [], holds: [], roster: nil, next: 30, counts: nil, health: nil, audit: nil))
        }
        m.scripted.on("GET", "/v1/sync", status: 200, json: Self.page([Self.event(20, "item", older)], next: 20, head: 30, badge: 1))
        m.scripted.on("GET", "/v1/sync", status: 200, json: Self.page(next: 30, head: 30, badge: 2))
        #expect(await engine(m, s, r).syncNow() == .synced(head: 30))
        #expect(m.scripted.sent.map { $0.request.query.split(separator: "&")[0] } == ["after=0", "after=30"])
        #expect(try s.item(id: Self.poll)?.state == .open && s.cursor() == 30 && r.badges == [2] && r.changes.count == 1)
    }
    @Test func theStreamLeavesAloneWhatASyncAlreadyApplied() async throws {
        let t = ScriptedTransport(), s = try InboxStore.inMemory(), r = Recorder()
        let newer = Self.fixture("c17-poll"), older = newer.replacingOccurrences(of: #""state": "open""#, with: #""state": "marked_read""#)
        t.on("GET", "/v1/sync", status: 200, json: Self.page([Self.event(20, "item", newer)], next: 20, head: 20))
        t.on("GET", "/v1/stream", status: 200, json: Self.stream([["id: 19", "event: item", "data: " + Self.event(19, "item", older)]]))
        await engine(t, s, r).runLive()
        #expect(try s.item(id: Self.poll)?.state == .open && s.cursor() == 20 && r.changes.last == SyncChange())
    }
    @Test func aStreamThatLivedAMinuteStartsTheDelaysAgain() async throws {
        let t = ScriptedTransport(), s = try InboxStore.inMemory(), r = Recorder()
        t.fail(.lan, with: .notConnected, times: 2)
        t.fail(.wg, with: .notConnected, times: 2)
        t.on("GET", "/v1/sync", status: 200, json: Self.page(next: 0, head: 0))
        t.on("GET", "/v1/stream", status: 200, json: Self.stream([["event: counts", Self.counts], ["event: counts", Self.counts]]))
        // Each change moves the clock 30 s, so the stream's two frames keep it open a minute.
        await engine(t, s, r, sleepsBeforeStop: 3, advancePerChange: 30).runLive()
        #expect(r.sleeps == [.seconds(1), .seconds(2), .seconds(1)])
    }
    @Test func aRefusedStreamIsLeftToTheNextSync() async throws {
        let t = ScriptedTransport(), s = try InboxStore.inMemory(), r = Recorder()
        t.on("GET", "/v1/sync", status: 200, json: Self.page(next: 0, head: 0))
        t.on("GET", "/v1/stream", status: 401, json: Self.stale)
        t.on("GET", "/v1/sync", status: 200, json: Self.page(next: 0, head: 0))
        let e = engine(t, s, r, sleepsBeforeStop: 2)
        await e.runLive()
        #expect(t.sent.map(\.request.path) == ["/v1/sync", "/v1/stream", "/v1/sync", "/v1/stream"])
        #expect(r.sleeps == [.seconds(1), .seconds(2)] && r.badges == [0, 0])
        #expect(await e.lastRefusalLine == nil)
        // The default asks for nothing.
        await r.requestAuthorization()
        #expect(r.badges == [0, 0] && r.changes.count == 2)
    }

    // MARK: C5.1's debug check

    #if os(macOS) && DEBUG
    @Test func aDigestThatDiffersStopsADebugBuild() async {
        await #expect(processExitsWith: .failure) {
            let poll = Self.fixture("c17-poll")
            let digest = try WireCoding.decoder.decode(Item.self, from: Fixtures.data("c17-poll")).displayDigest
            let t = ScriptedTransport(), s = try InboxStore.inMemory()
            let changed = Self.event(1, "item", poll.replacingOccurrences(of: digest, with: Self.zeros))
            t.on("GET", "/v1/sync", status: 200, json: Self.page([changed], next: 1, head: 1))
            let now = { @Sendable in Date(timeIntervalSince1970: 1_794_090_005) }
            let c = GatewayClient(transport: t, identity: TestIdentity(), journal: s, now: now)
            let e = SyncEngine(client: c, store: s, build: BuildReport(commit: "dev", profileExpiresAt: nil), deviceName: "iPhone",
                               badge: Recorder(), now: now, sleep: { _ in }, onChange: { _ in })
            _ = await e.syncNow()
        }
    }
    #endif
}

/// A transport that runs `meanwhile` once, while the first sync request is on its way: what a frame of the stream, or
/// another sync, can do in that time.
final class Meanwhile: HTTPTransport, @unchecked Sendable {
    let scripted = ScriptedTransport()
    var meanwhile: (() throws -> Void)?

    func send(_ request: HTTPRequest, via listener: Listener, timeout: Duration) async throws -> HTTPResponse {
        if request.path == "/v1/sync", let run = meanwhile {
            meanwhile = nil
            try run()
        }
        return try await scripted.send(request, via: listener, timeout: timeout)
    }

    func lines(_ request: HTTPRequest, via listener: Listener) async throws
        -> (status: Int, body: Data?, lines: AsyncThrowingStream<String, any Error>)
    {
        try await scripted.lines(request, via: listener)
    }
}

/// The device whose `roster` key cannot sign, as a keychain that cannot be read or a key Face ID's change invalidated.
struct RosterCannotSign: DeviceIdentity {
    struct Unsigned: Error {}
    struct Key: SigningKey {
        let publicKeyX963 = Data(repeating: 4, count: 65)
        func signature(for message: Data) async throws -> Data { throw Unsigned() }
    }
    func deviceId() async -> String? { "7c1e2b9a40d3" }
    func keys() async throws -> DeviceKeys {
        DeviceKeys(sig: try SoftwareSigningKey(rawScalar: Data(repeating: 0, count: 31) + Data([1])), roster: Key(), storage: .software)
    }
    func signingKey() async throws -> any SigningKey { try await keys().sig }
}
