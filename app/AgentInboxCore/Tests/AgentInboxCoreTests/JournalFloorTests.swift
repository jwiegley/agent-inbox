import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// The journal's floor (ruling on Task 11's M24 finding; §12.9, §13.7). A journal row goes only when it is more than 30 days
/// old and was signed more than 600 s before `MetaKey.verifiedAuditAt`: hera's time on the last sync page whose audit the
/// device verified to its head. The floor is never the device's clock, and never `lastSyncAt`, which the device takes when a
/// sync ends: an answer signed while that sync was on its way can land in the audit after the read the sync verified. A row's
/// time is its latest signing, since an id recorded again moves it to the later time (ruling on Task 15b's I1).
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20).
@Suite struct JournalFloorTests {
    static let day: Int64 = 86_400_000
    /// hera's `server_time` on the page that verified the audit to its head.
    static let verified = WireTime(string: "2026-11-07T22:20:05.000Z")!

    /// A page that brings only `records` of an audit whose head is `auditHead`, served at `serverTime`.
    static func page(_ records: [String], auditHead: Int, auditMore: Bool = false, serverTime: WireTime) -> String {
        #"{"events": [], "next": 0, "head": 0, "more": false, "audit": {"records": [\#(records.joined(separator: ", "))], "head": \#(auditHead), "more": \#(auditMore), "base": {"seq": 0, "hash": "\#(SyncEngineContractTests.zeros)"}}, "roster": [], "counts": {"unread": 0, "blocking": 0, "rest": 0, "badge": 0, "check": 0, "unreachable": {}}, "health": null, "server_time": "\#(serverTime.string)"}"#
    }

    func engine(_ t: ScriptedTransport, _ s: InboxStore, _ r: Recorder, _ clock: TestClock) -> SyncEngine {
        let c = GatewayClient(transport: t, identity: TestIdentity(), journal: s, now: { clock.now })
        return SyncEngine(client: c, store: s, build: BuildReport(commit: "dev", profileExpiresAt: nil), deviceName: "iPhone", badge: r,
                          now: { clock.now }, sleep: { _ in }, onChange: { r.changes.append($0) })
    }

    func before(_ time: WireTime, _ millis: Int64) -> WireTime {
        WireTime(millis: time.millis - millis)
    }

    @Test func aSyncThatVerifiesTheAuditToItsHeadSetsTheFloorThePruneKeeps() async throws {
        let t = ScriptedTransport(), s = try SyncEngineContractTests.paired(), r = Recorder(), clock = TestClock()
        let verified = Self.verified
        // The device's clock runs 45 s ahead of hera's, so its own times are not hera's.
        clock.now = verified.date.addingTimeInterval(45)
        let first = SyncEngineContractTests.record(1, SyncEngineContractTests.body1, SyncEngineContractTests.hash1)
        let second = SyncEngineContractTests.record(2, SyncEngineContractTests.body2, SyncEngineContractTests.hash2)
        t.on("GET", "/v1/sync", status: 200, json: Self.page([first], auditHead: 2, auditMore: true, serverTime: before(verified, 60_000)))
        // M2: a sync goes on while the audit has more, so a refusal of the second page ends the first sync between them.
        t.on("GET", "/v1/sync", status: 429, json: #"{"error": {"code": "rate_limited", "reason": "Too many requests: wait 5 s.", "args": {}, "retry_after_s": 5}}"#)
        t.on("GET", "/v1/sync", status: 200, json: Self.page([second], auditHead: 2, serverTime: verified))
        let e = engine(t, s, r, clock)
        // The first sync verified the audit to record 1 of 2, and the 429 ended it: no floor yet. The outcome is pinned
        // exactly, so that an offline from an unrelated failure fails here (the re-review of slice A).
        #expect(await e.syncNow() == .refused(code: "rate_limited", line: "Too many requests: wait 5 s."))
        #expect(try s.meta(.verifiedAuditAt, as: WireTime.self) == nil)
        #expect(await e.syncNow() == .synced(head: 0))
        #expect(try s.meta(.verifiedAuditAt, as: WireTime.self) == verified)
        // A row 31 days old goes only when it was signed more than 600 s before the floor's audit.
        try s.record("signed 300 s before", kind: .answer, at: before(verified, 300_000))
        try s.record("signed 900 s before", kind: .answer, at: before(verified, 900_000))
        try s.prune(now: WireTime(millis: verified.millis + 31 * Self.day))
        #expect(try s.contains("signed 300 s before") && !s.contains("signed 900 s before"))
    }

    @Test func theFloorIsSixHundredSecondsBeforeTheVerifiedAuditAndNothingGoesWithoutOne() throws {
        let s = try InboxStore.inMemory(), verified = Self.verified, now = WireTime(millis: verified.millis + 31 * Self.day)
        let rows: [(String, Int64)] = [("300 s", 300_000), ("600 s", 600_000), ("600 s and 1 ms", 600_001), ("900 s", 900_000)]
        for (id, millis) in rows {
            try s.record(id, kind: .answer, at: before(verified, millis))
        }
        // Without a verified audit nothing goes, however old: the device's own time of its last sync is no floor.
        try s.setMeta(.lastSyncAt, now)
        try s.prune(now: now)
        #expect(try rows.allSatisfy { try s.contains($0.0) })
        try s.setMeta(.verifiedAuditAt, verified)
        try s.prune(now: now)
        #expect(try s.contains("300 s") && s.contains("600 s"), "a row signed 600 s before the audit is not older than the floor")
        #expect(try !s.contains("600 s and 1 ms") && !s.contains("900 s"))
    }

    /// Ruling on Task 15b's I1 (Task 20b). An answer first signed while hera could not be reached waits in Review; 31 days on,
    /// a sync verifies the audit to its head and John sends the answer again under the same `answer_id`. The app is closed
    /// before another sync, and the next launch prunes before it syncs. The resend moved the row's time to its own, so the row
    /// stays, and the sync that brings the resend's record, attributed to this device, finds it: no stranger alarm.
    @Test func anAnswerSentAgainAfterThirtyOneDaysKeepsItsRowThroughThePruneAtTheNextLaunch() async throws {
        let t = ScriptedTransport(), s = try SyncEngineContractTests.paired(), r = Recorder(), clock = TestClock()
        let c = GatewayClient(transport: t, identity: TestIdentity(), journal: s, now: { clock.now })
        let answerId = GatewayClientContractTests.answerId, given = WireTime(date: clock.now)
        func answer(outbox: Bool) -> Endpoint<HoldAccepted> {
            .answer(itemId: SyncEngineContractTests.poll, body: AnswerBody(
                answerId: answerId, choice: "1", condition: nil, displayDigest: String(repeating: "a", count: 64), givenAt: given,
                holdMs: 3000, outbox: outbox, path: .swipe))
        }
        // hera cannot be reached: the answer is journalled before it is signed, and no listener answers.
        t.fail(.lan, with: .notConnected)
        t.fail(.wg, with: .notConnected)
        await #expect(throws: GatewayError.transport(.notConnected)) { _ = try await c.call(answer(outbox: false)) }
        // Ruling on Task 20b's hygiene (Task 25b): the failed call journalled the id, so the prune below tells a row moved to
        // its later signing from one first made by the resend, and cannot pass without the move.
        #expect(try s.contains(answerId))
        // 31 days on, a sync verifies the audit to its head, and John sends the answer from Review a minute later.
        clock.advance(31 * 86_400)
        let synced = WireTime(date: clock.now)
        t.on("GET", "/v1/sync", status: 200, json: Self.page([], auditHead: 0, serverTime: synced))
        let e = engine(t, s, r, clock)
        #expect(await e.syncNow() == .synced(head: 0))
        #expect(try s.meta(.verifiedAuditAt, as: WireTime.self) == synced)
        clock.advance(60)
        t.on("POST", "/v1/items/\(SyncEngineContractTests.poll)/answer", status: 202, json: GatewayClientContractTests.accepted)
        _ = try await c.call(answer(outbox: true))
        // An hour later the app launches again and prunes first.
        clock.advance(3_600)
        try s.prune(now: WireTime(date: clock.now))
        #expect(try s.contains(answerId))
        let resent = SyncEngineContractTests.record(
            1, SyncEngineContractTests.body1, SyncEngineContractTests.hash1, device: SyncEngineContractTests.own, answer: answerId)
        t.on("GET", "/v1/sync", status: 200, json: Self.page([resent], auditHead: 1, serverTime: WireTime(date: clock.now)))
        #expect(await e.syncNow() == .synced(head: 0))
        let alarms = try s.alarms().map(\.id)
        #expect(alarms == [])
    }
}
