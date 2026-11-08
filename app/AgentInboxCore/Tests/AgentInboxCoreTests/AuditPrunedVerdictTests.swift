import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// The engine and the audit's base (ruling 10b P2; C2.4). The engine passes `audit.base` to `AuditChain.verify`, so a
/// checkpoint the prune overtook raises `DeviceAlarm.chainPruned(seq:at:)`, and the check that went on from the base is
/// applied as any verdict is: on `.ok` its checkpoint is kept, and on `.broken` the break raises its own alarm and the old
/// checkpoint stays, for the next sync to check the same records again.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20).
@Suite struct AuditPrunedVerdictTests {
    static let checkpoint = AuditCheckpoint(seq: 10, hash: String(repeating: "a", count: 64))
    /// The last record the prune removed: the audit goes on from record 501.
    static let base = AuditBase(seq: 500, hash: String(repeating: "b", count: 64))

    func engine(_ t: ScriptedTransport, _ s: InboxStore, _ r: Recorder, _ clock: TestClock) -> SyncEngine {
        let c = GatewayClient(transport: t, identity: TestIdentity(), journal: s, now: { clock.now })
        return SyncEngine(client: c, store: s, build: BuildReport(commit: "dev", profileExpiresAt: nil), deviceName: "iPhone", badge: r,
                          now: { clock.now }, sleep: { _ in }, onChange: { r.changes.append($0) })
    }

    @Test func aPrunePastTheCheckpointRaisesItsAlarmAndStoresTheCheckpointOfTheBase() async throws {
        let t = ScriptedTransport(), s = try SyncEngineContractTests.paired(), r = Recorder(), clock = TestClock()
        try s.setMeta(.audit, Self.checkpoint)
        let reached = AuditCheckpoint(seq: 500, hash: Self.base.hash)
        #expect(AuditChain.verify([], from: Self.checkpoint, base: Self.base) == .prunedPastCheckpoint(seq: 10, then: .ok(reached)))
        t.on("GET", "/v1/sync", status: 200,
             json: SyncEngineContractTests.page(next: 0, head: 0, auditHead: 500, base: (Self.base.seq, Self.base.hash)))
        #expect(await engine(t, s, r, clock).syncNow() == .synced(head: 0))
        let pruned = DeviceAlarm.chainPruned(seq: 10, at: WireTime(date: clock.now))
        #expect(try s.alarms() == [pruned] && r.changes.map(\.alarms) == [[pruned]])
        #expect(pruned.id == "chain:10" && pruned.text == Lines.auditPrunedPastCheckpoint(seq: 10))
        #expect(try s.meta(.audit, as: AuditCheckpoint.self) == reached)
        #expect(t.sent.map(\.request.query).first?.contains("audit_after=10") == true)
        // The check from the base reached the audit's head, so the journal's floor moves to the page's time.
        #expect(try s.meta(.verifiedAuditAt, as: WireTime.self) == WireTime(string: "2026-11-07T22:20:05.000Z"))
    }

    @Test func aBreakAfterThePruneRaisesBothAlarmsAndKeepsTheOldCheckpoint() async throws {
        let t = ScriptedTransport(), s = try SyncEngineContractTests.paired(), r = Recorder(), clock = TestClock()
        try s.setMeta(.audit, Self.checkpoint)
        // Record 501 does not link to the base's hash.
        let json = SyncEngineContractTests.record(501, SyncEngineContractTests.body1, SyncEngineContractTests.hash1)
        let record = try SyncEngineContractTests.decoded(AuditSummary.self, json)
        #expect(AuditChain.verify([record], from: Self.checkpoint, base: Self.base)
                == .prunedPastCheckpoint(seq: 10, then: .broken(atSeq: 501)))
        t.on("GET", "/v1/sync", status: 200,
             json: SyncEngineContractTests.page(next: 0, head: 0, records: [json], auditHead: 501, base: (Self.base.seq, Self.base.hash)))
        #expect(await engine(t, s, r, clock).syncNow() == .synced(head: 0))
        let at = WireTime(date: clock.now)
        let alarms = [DeviceAlarm.chainPruned(seq: 10, at: at), .chainBroken(seq: 501, at: at)]
        #expect(try s.alarms() == alarms && r.changes.map(\.alarms) == [alarms])
        #expect(try s.meta(.audit, as: AuditCheckpoint.self) == Self.checkpoint)
        #expect(try s.meta(.verifiedAuditAt, as: WireTime.self) == nil && s.meta(.lastSyncAt, as: WireTime.self) == nil)
    }
}
