import CryptoKit
import Foundation

/// The last audit record the device verified (C2.4, C4.5). The next sync asks for the records after `seq` (`audit_after`),
/// and the first of them must link to `hash`.
public struct AuditCheckpoint: Codable, Equatable, Sendable {
    public var seq: Int
    /// The record's hash, 64 lowercase hex.
    public var hash: String

    public init(seq: Int, hash: String) {
        self.seq = seq
        self.hash = hash
    }

    /// Before the first record: seq 0 and `hash_0`, 64 zeros.
    public static let start = AuditCheckpoint(seq: 0, hash: AuditChain.genesis)
}

/// What one sync's audit records came to: the checkpoint after the last of them, or the seq of the first record that breaks
/// the chain; and, when the audit was pruned past the device's checkpoint, that first, around either.
public enum AuditVerdict: Equatable, Sendable {
    case ok(AuditCheckpoint)
    case broken(atSeq: Int)
    /// The audit was pruned past the checkpoint at `seq`, so the records the prune removed after it were never checked here:
    /// the device raises `DeviceAlarm.chainPruned(seq:at:)`. `then` is the verdict of the check that went on from the base,
    /// `.ok` or `.broken`, never another `.prunedPastCheckpoint`.
    indirect case prunedPastCheckpoint(seq: Int, then: AuditVerdict)
    /// The audit's `head` is below `seq`, the checkpoint the device verified: in an append-only chain that never happens, so
    /// the chain was rewound or replaced on hera (F14). Nothing is verified: the device raises
    /// `DeviceAlarm.chainRewound(seq:at:)` and keeps its checkpoint.
    case endsBeforeCheckpoint(seq: Int)
}

/// The gateway's audit chain as the device checks it at every sync (§12.9, C4.5). Each record's hash covers the hash before
/// it, so a record rewritten on hera shows as a break and not as an extension, and a prune past what the device verified
/// shows as an alarm of its own (C2.4).
public enum AuditChain {
    /// `hash_0`: 32 zero bytes, as 64 zeros.
    public static let genesis = String(repeating: "0", count: 64)

    /// `hash_n = SHA-256(hash_(n−1) ‖ body_sha256_n)` over the raw 32-byte values, as lowercase hex (C4.5).
    ///
    /// Empty when either argument is not 64 lowercase hex digits, the one spelling C4.5 gives a hash: there is then no link
    /// to compute, and `verify` takes the record for a break.
    public static func link(previousHex: String, bodySha256Hex: String) -> String {
        linked(previousHex, bodySha256Hex) ?? ""
    }

    /// Checks `records`, one sync's `audit.records`, link by link from the last record the device verified.
    ///
    /// The records must run on from the start's seq + 1 with no gap, repeat or step back, and each one's `hash` must be the
    /// link from the hash before it to its own `body_sha256`. The start is `from`, the checkpoint, and `base`, the sync's
    /// `audit.base` (the last pruned record), never skips a record the device could check (C2.4):
    /// - a checkpoint at or above `base.seq` is the start;
    /// - a checkpoint of 0 has verified nothing, so the start is `base`, without an alarm;
    /// - a checkpoint above 0 and below `base.seq` was pruned past: the start is `base`, and the verdict of that check comes
    ///   inside `.prunedPastCheckpoint` with the checkpoint's seq.
    ///
    /// The verdict is the checkpoint of the last record (the start, if there are none), or the seq of the first record that
    /// breaks the chain. When `head`, the sync's `audit.head`, is below the checkpoint's seq, the verdict is
    /// `.endsBeforeCheckpoint` whatever the records (F14): no head that low can extend what the device verified.
    public static func verify(
        _ records: [AuditSummary], from: AuditCheckpoint, base: AuditBase? = nil, head: Int? = nil
    ) -> AuditVerdict {
        if let head, head < from.seq { return .endsBeforeCheckpoint(seq: from.seq) }
        guard let base, from.seq < base.seq else { return check(records, from: from) }
        let verdict = check(records, from: AuditCheckpoint(seq: base.seq, hash: base.hash))
        return from.seq > 0 ? .prunedPastCheckpoint(seq: from.seq, then: verdict) : verdict
    }

    /// Checks `records` link by link from `start`.
    private static func check(_ records: [AuditSummary], from start: AuditCheckpoint) -> AuditVerdict {
        var last = start
        for record in records {
            // A seq the gateway sends can be anything, Int.max included, so the next one is computed without trapping.
            let (next, overflow) = last.seq.addingReportingOverflow(1)
            guard !overflow, record.seq == next, let hash = linked(last.hash, record.bodySha256), record.hash == hash
            else { return .broken(atSeq: record.seq) }
            last = AuditCheckpoint(seq: record.seq, hash: hash)
        }
        return .ok(last)
    }

    /// The link from `previousHex` to `bodySha256Hex`, or `nil` unless both are 64 lowercase hex digits.
    private static func linked(_ previousHex: String, _ bodySha256Hex: String) -> String? {
        guard let previous = Data(hex: previousHex), previous.count == SHA256.byteCount,
              let body = Data(hex: bodySha256Hex), body.count == SHA256.byteCount
        else { return nil }
        return SHA256.hash(data: previous + body).hex
    }
}
