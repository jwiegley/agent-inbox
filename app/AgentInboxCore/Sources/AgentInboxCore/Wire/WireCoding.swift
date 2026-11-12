import Foundation

/// The JSON coders for the wire models and for what the store keeps of them (C0.2): snake_case keys on the wire, the
/// properties' camelCase names in Swift.
///
/// Each access makes a new coder, so no caller can change the settings another one gets. A `WireTime` codes itself as
/// its string (C0.3), which is why neither coder has a date strategy.
public enum WireCoding {
    /// Reads `context_format` as `contextFormat`. A key a type does not name is ignored, and a missing key reads as
    /// `null` for an optional property (C0.2).
    public static var decoder: JSONDecoder {
        let decoder = JSONDecoder()
        decoder.keyDecodingStrategy = .convertFromSnakeCase
        return decoder
    }

    /// Writes `contextFormat` as `context_format`. A property that is `nil` is left out, which reads back as `null`.
    ///
    /// This is how the app stores and exports a model, not how it writes a request body: a body is a `JSONBody`, whose
    /// `json` goes through `CanonicalJSON` with every key present and `null` for no value (C0.2, C5.2).
    public static var encoder: JSONEncoder {
        let encoder = JSONEncoder()
        encoder.keyEncodingStrategy = .convertToSnakeCase
        return encoder
    }

    /// The kind of decoding error and the coding path where it arose, such as `dataCorrupted at data.since`, and nothing
    /// else: an event's `.undecodable` and the client's `GatewayError.decoding` say no more. A decoding error's own
    /// description can quote the value it refused (`WireTime` quotes up to 40 characters of it), and that value can be a
    /// Positron item's text, which no log and no store may hold (C1.6). A `JSONValue` fails at its own key, and the models'
    /// other dictionaries are keyed by host, source and executor names, so the path names fields, indexes and those names.
    static func undecodableDescription(_ error: any Error) -> String {
        guard let error = error as? DecodingError else { return String(describing: type(of: error)) }
        let (kind, path): (String, [any CodingKey]) = switch error {
        case .typeMismatch(_, let context): ("typeMismatch", context.codingPath)
        case .valueNotFound(_, let context): ("valueNotFound", context.codingPath)
        case .keyNotFound(let key, let context): ("keyNotFound", context.codingPath + [key])
        case .dataCorrupted(let context): ("dataCorrupted", context.codingPath)
        @unknown default: ("decodingError", [])
        }
        let place = path.reduce(into: "") { place, key in
            if let index = key.intValue {
                place += "[\(index)]"
            } else {
                place += (place.isEmpty ? "" : ".") + key.stringValue
            }
        }
        return place.isEmpty ? kind : "\(kind) at \(place)"
    }
}
