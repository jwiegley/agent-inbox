/// One `name=value` pair of a request's query, before it is encoded.
public struct QueryItem: Equatable, Sendable {
    public let name: String
    public let value: String

    public init(_ name: String, _ value: String) {
        self.name = name
        self.value = value
    }
}

/// The raw query of a request (C4.2). The signature base's `"@query"` line covers exactly these bytes, and the app builds
/// its URL with `percentEncodedQuery` set from them, so the query hera verifies is the one the device signed.
public enum QueryEncoding {
    /// `name=value` for each item, in order, joined by `&`, with no leading `?`; `""` for no items.
    ///
    /// Names and values are percent-encoded byte by byte over their UTF-8: every byte outside `A–Z a–z 0–9 - . _ ~ : ,`
    /// becomes `%` and two uppercase hex digits, so a space is `%20`, never `+`, and `+`, `&`, `=` and `%` are encoded too.
    /// Text is encoded as it stands, never normalized (C0.4).
    public static func encode(_ items: [QueryItem]) -> String {
        items.map { percentEncode($0.name) + "=" + percentEncode($0.value) }.joined(separator: "&")
    }

    private static let uppercaseHexDigits = Array("0123456789ABCDEF".utf8)

    private static func percentEncode(_ text: String) -> String {
        var encoded: [UInt8] = []
        for byte in text.utf8 {
            if staysUnencoded(byte) {
                encoded.append(byte)
            } else {
                encoded += [UInt8(ascii: "%"), uppercaseHexDigits[Int(byte >> 4)], uppercaseHexDigits[Int(byte & 0x0F)]]
            }
        }
        return String(decoding: encoded, as: UTF8.self)
    }

    /// C4.2's set: RFC 3986's unreserved characters, plus `:` and `,`, so that ids, id lists and timestamps go as they are.
    private static func staysUnencoded(_ byte: UInt8) -> Bool {
        switch byte {
        case UInt8(ascii: "A")...UInt8(ascii: "Z"), UInt8(ascii: "a")...UInt8(ascii: "z"), UInt8(ascii: "0")...UInt8(ascii: "9"):
            true
        case UInt8(ascii: "-"), UInt8(ascii: "."), UInt8(ascii: "_"), UInt8(ascii: "~"), UInt8(ascii: ":"), UInt8(ascii: ","):
            true
        default:
            false
        }
    }
}
