import CryptoKit
import Foundation

/// The six-digit code that the phone and hera's terminal both show while pairing, which John compares before he confirms at
/// hera (C6.3, CC-30). It covers the one-time code, both public keys and the certificate's pin, so a key or a certificate
/// swapped in on the way gives another code.
public enum ComparisonCode {
    /// C6.3's code. The input is `agent-inbox pair v1`, `code`, `sigKey`, `rosterKey` and `pin` joined by LF, with none after
    /// the last, as UTF-8; each string is taken exactly as it stands, the keys in base64url and the pin in hex. The first 8
    /// bytes of the input's SHA-256, as a big-endian integer, modulo 1,000,000, give the code: six digits, with leading zeros.
    public static func compute(code: String, sigKey: String, rosterKey: String, pin: String) -> String {
        let input = ["agent-inbox pair v1", code, sigKey, rosterKey, pin].joined(separator: "\n")
        let leading = SHA256.hash(data: Data(input.utf8)).prefix(8).reduce(UInt64(0)) { $0 << 8 | UInt64($1) }
        let digits = String(leading % 1_000_000)
        return String(repeating: "0", count: 6 - digits.count) + digits
    }

    /// A code from `compute` as the screen shows it: the first three digits, a space, and the last three (`239 620`).
    public static func display(_ code: String) -> String {
        "\(code.prefix(3)) \(code.dropFirst(3))"
    }
}
