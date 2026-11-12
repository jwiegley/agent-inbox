import Foundation

/// The canonical JSON of C5.2: RFC 8785 restricted to the values `JSONValue` holds. Its bytes are what the display
/// digest hashes (C5.1) and what the app sends as a request body, whose SHA-256 its signature covers (C4).
///
/// Written by hand, because C5.2 rules out `JSONEncoder` and `JSONSerialization`: their key order and escaping are not
/// this one.
public enum CanonicalJSON {
    /// The UTF-8 bytes of `value` (rule 7).
    ///
    /// Object members come in ascending order of their keys' UTF-8 bytes (rule 2) and nothing is padded with whitespace
    /// (rule 3). A string escapes only what rule 4 names and is otherwise written as the scalars it holds, never
    /// normalized (rule 5). An integer is in shortest decimal (rule 6).
    ///
    /// A `.int` outside ±(2^53 − 1) cannot come from decoding, which throws; one built in code is written in full.
    public static func encode(_ value: JSONValue) -> Data {
        var bytes: [UInt8] = []
        append(value, to: &bytes)
        return Data(bytes)
    }

    private static func append(_ value: JSONValue, to bytes: inout [UInt8]) {
        switch value {
        case .null:
            bytes += "null".utf8
        case .bool(let flag):
            bytes += (flag ? "true" : "false").utf8
        case .int(let number):
            bytes += String(number).utf8
        case .string(let text):
            appendString(text, to: &bytes)
        case .array(let elements):
            bytes.append(UInt8(ascii: "["))
            for (index, element) in elements.enumerated() {
                if index > 0 { bytes.append(UInt8(ascii: ",")) }
                append(element, to: &bytes)
            }
            bytes.append(UInt8(ascii: "]"))
        case .object(let members):
            // The keys' UTF-8 bytes, not `String`'s `<`, which compares normalized text.
            let ordered = members.sorted { $0.key.utf8.lexicographicallyPrecedes($1.key.utf8) }
            bytes.append(UInt8(ascii: "{"))
            for (index, member) in ordered.enumerated() {
                if index > 0 { bytes.append(UInt8(ascii: ",")) }
                appendString(member.key, to: &bytes)
                bytes.append(UInt8(ascii: ":"))
                append(member.value, to: &bytes)
            }
            bytes.append(UInt8(ascii: "}"))
        }
    }

    /// Walks `unicodeScalars`, not `Character`s: `"\r\n"` is one `Character` and two scalars that rule 4 escapes apart.
    private static func appendString(_ text: String, to bytes: inout [UInt8]) {
        bytes.append(UInt8(ascii: "\""))
        for scalar in text.unicodeScalars {
            switch scalar {
            case "\"": bytes += "\\\"".utf8
            case "\\": bytes += "\\\\".utf8
            case "\u{8}": bytes += "\\b".utf8
            case "\t": bytes += "\\t".utf8
            case "\n": bytes += "\\n".utf8
            case "\u{C}": bytes += "\\f".utf8
            case "\r": bytes += "\\r".utf8
            case "\u{0}"..."\u{1F}":
                // The rest of U+0000 to U+001F: `\u00` and two lowercase hex digits.
                bytes += "\\u00".utf8
                bytes.append(hexDigits[Int(scalar.value >> 4)])
                bytes.append(hexDigits[Int(scalar.value & 0xF)])
            default:
                // `/`, U+007F, U+2028 and everything beyond ASCII are written as they are.
                bytes += scalar.utf8
            }
        }
        bytes.append(UInt8(ascii: "\""))
    }

    private static let hexDigits = Array("0123456789abcdef".utf8)
}
