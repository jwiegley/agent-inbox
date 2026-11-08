/// A JSON value as the wire carries it (C0.2): `null`, a boolean, an integer, a string, an array or an object.
///
/// There is no case for a floating-point number, because the wire has none. An integer is an `Int64`, and decoding
/// refuses one outside ±(2^53 − 1), the range C5.2 allows, so a decoded value is always one that C5.2 can write.
///
/// A string keeps the scalars it arrived with: nothing here normalizes, trims or re-escapes it (C0.4). Equality and
/// hashing are `String`'s, though, and `String` treats canonically equivalent text as equal: `é` as one scalar and as
/// `e` with U+0301 compare equal here, while `CanonicalJSON` writes each as its own bytes.
public enum JSONValue: Hashable, Codable, Sendable {
    case null
    case bool(Bool)
    case int(Int64)
    case string(String)
    case array([JSONValue])
    case object([String: JSONValue])

    /// The member named `key` when this is an object that has one, else `nil`. A member whose value is `null` comes
    /// back as `.null`, so a missing member and a null one stay apart, as they do on the wire.
    public subscript(key: String) -> JSONValue? {
        guard case .object(let members) = self else { return nil }
        return members[key]
    }

    /// The text when this is a string, else `nil`.
    public var stringValue: String? {
        guard case .string(let text) = self else { return nil }
        return text
    }

    /// Tries `Bool`, then `Int64`, then `String`, an array and an object, and throws when none fits. For JSON that means
    /// a number that is not an integer (a fraction, or one too large for `Int64`) or text that is not valid Unicode (a
    /// lone surrogate escape). A `String` cannot hold such text, and decoding refuses it instead of changing it. An
    /// integer that fits `Int64` and lies outside ±(2^53 − 1) is refused by name.
    ///
    /// A container holding any of these fails as a whole.
    public init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if container.decodeNil() {
            self = .null
        } else if let value = try? container.decode(Bool.self) {
            self = .bool(value)
        } else if let value = try? container.decode(Int64.self) {
            guard value.magnitude <= Self.largestInteger else {
                throw DecodingError.dataCorruptedError(
                    in: container, debugDescription: "\(value) is outside ±(2^53 − 1), the integers the wire carries")
            }
            self = .int(value)
        } else if let value = try? container.decode(String.self) {
            self = .string(value)
        } else if let value = try? container.decode([JSONValue].self) {
            self = .array(value)
        } else if let value = try? container.decode([String: JSONValue].self) {
            self = .object(value)
        } else {
            throw DecodingError.dataCorruptedError(
                in: container,
                debugDescription: "Not a value the wire carries: a number must be an integer within ±(2^53 − 1), "
                    + "and text must be valid Unicode")
        }
    }

    /// Writes the value as plain JSON through any `Encoder`. The bytes that are digested or sent as a request body come
    /// from `CanonicalJSON.encode`, not from here.
    public func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .null: try container.encodeNil()
        case .bool(let value): try container.encode(value)
        case .int(let value): try container.encode(value)
        case .string(let value): try container.encode(value)
        case .array(let value): try container.encode(value)
        case .object(let value): try container.encode(value)
        }
    }

    /// 2^53 − 1, the largest magnitude of an integer in C5.2 rule 1.
    private static let largestInteger: UInt64 = (1 << 53) - 1
}

/// The shape every request body takes: a value whose `json` is the document the app sends. `CanonicalJSON.encode` turns
/// it into the body's bytes, and the request's signature covers their SHA-256 (C4, C5.2).
public protocol JSONBody: Sendable {
    var json: JSONValue { get }
}
