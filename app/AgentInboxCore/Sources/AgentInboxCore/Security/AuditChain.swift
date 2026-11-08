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
/// the chain.
public enum AuditVerdict: Equatable, Sendable {
    case ok(AuditCheckpoint)
    case broken(atSeq: Int)
}

/// The gateway's audit chain as the device checks it at every sync (§12.9, C4.5). Each record's hash covers the hash before
/// it, so a record rewritten on hera shows as a break and not as an extension.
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
    /// The records must run on from `from.seq + 1` with no gap, repeat or step back, and each one's `hash` must be the link
    /// from the hash before it to its own `body_sha256`. When `base`, the sync's `audit.base`, lies above `from`, the records
    /// between them have been pruned, and the check starts from `base` instead (C2.4).
    ///
    /// The verdict is the checkpoint of the last record (`from`, or `base` when it applies, if there are none), or the seq of
    /// the first record that breaks the chain.
    public static func verify(_ records: [AuditSummary], from: AuditCheckpoint, base: AuditBase? = nil) -> AuditVerdict {
        var last = from
        if let base, from.seq < base.seq {
            last = AuditCheckpoint(seq: base.seq, hash: base.hash)
        }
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
