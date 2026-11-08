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
}
