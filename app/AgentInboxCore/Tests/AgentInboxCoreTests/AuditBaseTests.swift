import CryptoKit
import Foundation
import Testing
import AgentInboxCore

/// C2.4's base rule as amended on 2026-11-08. The base, the last pruned record, never skips a record the device could check:
/// - a checkpoint at or above `base.seq` is where verification goes on;
/// - a checkpoint of 0 has verified nothing, so a device paired or reset after a prune starts at the base without an alarm;
/// - a checkpoint above 0 and below `base.seq` was pruned past: the verdict says so, the device raises `chain:<seq>` with
///   `The audit was pruned past this device's checkpoint at record {seq}.`, and verification goes on from the base.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20).
@Suite struct AuditBaseTests {
    static let at = WireTime(string: "2026-11-07T22:20:05.311Z")!

    /// One history from genesis to seq 905: each body is the SHA-256 of `record <seq>`, each hash the link from the one before
    /// by C4.5's formula, which vector A1 and AuditContractTests check on their own.
    static let history: [AuditSummary] = {
        var records: [AuditSummary] = []
        var previous = AuditChain.genesis
        for seq in 1...905 {
            let body = SHA256.hash(data: Data("record \(seq)".utf8)).hex
            let hash = AuditChain.link(previousHex: previous, bodySha256Hex: body)
            records.append(AuditSummary(seq: seq, bodySha256: body, hash: hash, op: "answer", deviceId: nil, answerId: nil, messageId: nil))
            previous = hash
        }
        return records
    }()

    func records(_ seqs: ClosedRange<Int>) -> [AuditSummary] { seqs.map { Self.history[$0 - 1] } }
    func checkpoint(_ seq: Int) -> AuditCheckpoint { AuditCheckpoint(seq: seq, hash: Self.history[seq - 1].hash) }
    func base(_ seq: Int) -> AuditBase { AuditBase(seq: seq, hash: Self.history[seq - 1].hash) }

    @Test func theHistoryLinksFromGenesis() {
        #expect(AuditChain.verify(records(1...905), from: .start) == .ok(checkpoint(905)))
    }

    @Test func aPrunePastTheCheckpointRaisesItsAlarmBeforeGoingOnFromTheBase() throws {
        // The review's case: a device verified to 900, then record 901 was removed and the base set to (901, H901), a hash
        // hera already held. The page now starts at 902 and links to the base; without the rule's alarm it would pass unseen.
        let verdict = AuditChain.verify(records(902...903), from: checkpoint(900), base: base(901))
        #expect(verdict == .prunedPastCheckpoint(seq: 900, then: .ok(checkpoint(903))))
        guard case .prunedPastCheckpoint(let seq, _) = verdict else { return }
        let alarm = DeviceAlarm.chainPruned(seq: seq, at: Self.at)
        #expect(alarm.id == "chain:900" && alarm.text == "The audit was pruned past this device's checkpoint at record 900.")
        // Without a base, the same page is a gap after the checkpoint.
        #expect(AuditChain.verify(records(902...903), from: checkpoint(900)) == .broken(atSeq: 902))
    }

    @Test func aCheckpointOfZeroStartsAtTheBaseSilently() {
        #expect(AuditChain.verify(records(902...903), from: .start, base: base(901)) == .ok(checkpoint(903)))
        #expect(AuditChain.verify([], from: .start, base: base(901)) == .ok(checkpoint(901)))
        #expect(AuditChain.verify(records(902...903), from: .start, base: AuditBase(seq: 901, hash: AuditChain.genesis))
                == .broken(atSeq: 902))
    }

    @Test func aFarPruneRaisesTheAlarmOnceAndGoesOnFromTheBase() throws {
        let verdict = AuditChain.verify(records(501...502), from: checkpoint(10), base: base(500))
        guard case .prunedPastCheckpoint(let seq, let then) = verdict else {
            Issue.record("not pruned: \(verdict)")
            return
        }
        let alarm = DeviceAlarm.chainPruned(seq: seq, at: Self.at)
        #expect(alarm.id == "chain:10" && alarm.kind == .chainBroken)
        #expect(alarm.text == "The audit was pruned past this device's checkpoint at record 10.")
        #expect(alarm.raisedAt == Self.at && alarm.acknowledgedAt == nil)
        #expect(then == .ok(checkpoint(502)))
        // Going on from the base: an empty page moves the checkpoint to the base, and a page that does not link to the base's
        // hash breaks at its first record, after the alarm.
        #expect(AuditChain.verify([], from: checkpoint(10), base: base(500)) == .prunedPastCheckpoint(seq: 10, then: .ok(checkpoint(500))))
        #expect(AuditChain.verify(records(501...502), from: checkpoint(10), base: AuditBase(seq: 500, hash: checkpoint(499).hash))
                == .prunedPastCheckpoint(seq: 10, then: .broken(atSeq: 501)))
        // The smallest prune past a checkpoint: one record above it.
        #expect(AuditChain.verify(records(3...3), from: checkpoint(1), base: base(2)) == .prunedPastCheckpoint(seq: 1, then: .ok(checkpoint(3))))
    }

    @Test func aBaseAtOrBelowTheCheckpointNeverSkipsARecord() {
        // Record 901 removed after the checkpoint: a break at the next record, whatever base hera sends at or below 900.
        let bases = [base(900), base(899), AuditBase(seq: 900, hash: checkpoint(901).hash), AuditBase(seq: 0, hash: AuditChain.genesis)]
        for base in bases {
            #expect(AuditChain.verify(records(902...903), from: checkpoint(900), base: base) == .broken(atSeq: 902), "\(base)")
            #expect(AuditChain.verify(records(901...903), from: checkpoint(900), base: base) == .ok(checkpoint(903)), "\(base)")
        }
    }

    @Test func thePrunedAlarmsLineKeepsTheSeqsDigitsAndRoundTrips() throws {
        #expect(Lines.auditPrunedPastCheckpoint(seq: 1_000_000) == "The audit was pruned past this device's checkpoint at record 1000000.")
        let alarm = DeviceAlarm.chainPruned(seq: 1_000_000, at: Self.at)
        #expect(alarm.id == "chain:1000000" && alarm.text == Lines.auditPrunedPastCheckpoint(seq: 1_000_000))
        #expect(try WireCoding.decoder.decode(DeviceAlarm.self, from: WireCoding.encoder.encode(alarm)) == alarm)
    }
}
