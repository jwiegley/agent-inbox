import CryptoKit
import Foundation

// Lowercase hex, the spelling the contracts give a hash: the pin, the ids, the audit chain and the display digest
// (C0.1, C0.5, C4.5, C5.1).

extension Data {
    /// The bytes that `hex` spells, two lowercase hex digits to a byte; `""` gives empty data.
    ///
    /// `nil` for anything else: an odd number of digits, an uppercase digit, a `0x` prefix, a space. Because only the
    /// contracts' spelling is accepted, a string that decodes is exactly the `hex` of the bytes it gives back.
    public init?(hex: String) {
        let digits = Array(hex.utf8)
        guard digits.count.isMultiple(of: 2) else { return nil }
        var bytes: [UInt8] = []
        bytes.reserveCapacity(digits.count / 2)
        for index in stride(from: 0, to: digits.count, by: 2) {
            guard let high = LowercaseHex.value(of: digits[index]), let low = LowercaseHex.value(of: digits[index + 1])
            else { return nil }
            bytes.append(high << 4 | low)
        }
        self.init(bytes)
    }

    /// Two lowercase hex digits for each byte, in order.
    public var hex: String {
        LowercaseHex.encode(self)
    }
}

extension Digest {
    /// The digest as lowercase hex: 64 digits for a SHA-256.
    public var hex: String {
        LowercaseHex.encode(self)
    }
}

private enum LowercaseHex {
    static let digits = Array("0123456789abcdef".utf8)

    static func encode(_ bytes: some Sequence<UInt8>) -> String {
        var text: [UInt8] = []
        text.reserveCapacity(bytes.underestimatedCount * 2)
        for byte in bytes {
            text.append(digits[Int(byte >> 4)])
            text.append(digits[Int(byte & 0x0F)])
        }
        return String(decoding: text, as: UTF8.self)
    }

    /// The value of one lowercase hex digit, or `nil` for any other byte.
    static func value(of digit: UInt8) -> UInt8? {
        switch digit {
        case UInt8(ascii: "0")...UInt8(ascii: "9"): digit - UInt8(ascii: "0")
        case UInt8(ascii: "a")...UInt8(ascii: "f"): digit - UInt8(ascii: "a") + 10
        default: nil
        }
    }
}
