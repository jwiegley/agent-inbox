import CryptoKit
import Foundation

/// The three headers that sign a request (C4.1).
public struct SignedHeaders: Equatable, Sendable {
    /// `sha-256=:<base64>:`, the SHA-256 of the body bytes.
    public let contentDigest: String
    /// `inbox=` followed by the signature parameters.
    public let signatureInput: String
    /// `inbox=:<base64>:`, the 64-byte signature.
    public let signature: String

    /// The headers by name: `Content-Digest`, `Signature-Input` and `Signature`.
    public var fields: [String: String] {
        ["Content-Digest": contentDigest, "Signature-Input": signatureInput, "Signature": signature]
    }
}

/// RFC 9421 HTTP message signatures as C4 profiles them: one signature, labelled `inbox`, over `@method`, `@path`, `@query`
/// and `content-digest`, with the parameters `created`, `keyid` and `nonce` in that order and no `alg` or `expires`. The
/// algorithm is `ecdsa-p256-sha256`, the signature raw `r ‖ s`, and base64 in a header is standard, with padding.
///
/// Each header is written in exactly the form the gateway's grammar matches (C4.1), so neither side needs a general
/// structured-field parser.
public enum RequestSigning {
    /// The `Content-Digest` value of `body`: `sha-256=:`, the base64 of the body's SHA-256, and `:`. A request with no
    /// body, every GET and DELETE, carries the digest of zero bytes, `sha-256=:47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=:`.
    public static func contentDigest(_ body: Data) -> String {
        "sha-256=:\(Data(SHA256.hash(data: body)).base64EncodedString()):"
    }

    /// The `Signature-Input` value after `inbox=`, which the base's last line repeats byte for byte.
    ///
    /// `created` is Unix seconds. `keyId` is `<device>.sig`, `<device>.roster` or `pair:<the sig key>` (C4.4) and `nonce`
    /// is 22 base64url characters; both are written as given.
    public static func signatureParams(created: Int64, keyId: String, nonce: String) -> String {
        #"("@method" "@path" "@query" "content-digest");created=\#(created);keyid="\#(keyId)";nonce="\#(nonce)""#
    }

    /// The signature base (C4.2): five lines joined by LF, with none after the last, as UTF-8.
    ///
    /// `path` is the raw path and `query` the raw query without its `?` (`""` for none), each exactly as sent; the
    /// `"@query"` line is `?` followed by `query`. `contentDigest` is the `Content-Digest` value, and `params` the
    /// `Signature-Input` value after `inbox=`.
    public static func signatureBase(method: String, path: String, query: String, contentDigest: String, params: String) -> Data {
        let lines = [
            #""@method": \#(method)"#,
            #""@path": \#(path)"#,
            #""@query": ?\#(query)"#,
            #""content-digest": \#(contentDigest)"#,
            #""@signature-params": \#(params)"#,
        ]
        return Data(lines.joined(separator: "\n").utf8)
    }

    /// The headers that sign a request with `key`.
    ///
    /// The caller sends `path`, `query` and `body` exactly as given here, and signs every transmission afresh, retries
    /// included, with the current `created` and a new `nonce` (C4.3).
    public static func sign(
        method: String, path: String, query: String, body: Data, keyId: String, created: Int64, nonce: String,
        key: any SigningKey
    ) async throws -> SignedHeaders {
        let digest = contentDigest(body)
        let params = signatureParams(created: created, keyId: keyId, nonce: nonce)
        let base = signatureBase(method: method, path: path, query: query, contentDigest: digest, params: params)
        let signature = try await key.signature(for: base)
        return SignedHeaders(
            contentDigest: digest, signatureInput: "inbox=\(params)", signature: "inbox=:\(signature.base64EncodedString()):")
    }

    /// Whether `signatureHeader` is a `Signature` value in C4.1's form whose 64-byte `r ‖ s` verifies over `base` for the
    /// P-256 key whose uncompressed point is `publicKeyX963`. A malformed header or key is `false`.
    public static func verify(base: Data, signatureHeader: String, publicKeyX963: Data) -> Bool {
        guard let encoded = signatureHeader.wholeMatch(of: /inbox=:([A-Za-z0-9+\/]{86}==):/)?.1,
              let raw = Data(base64Encoded: String(encoded)),
              let signature = try? P256.Signing.ECDSASignature(rawRepresentation: raw),
              let publicKey = try? P256.Signing.PublicKey(x963Representation: publicKeyX963)
        else { return false }
        return publicKey.isValidSignature(signature, for: base)
    }

    /// A new 128-bit nonce: 16 bytes from `SystemRandomNumberGenerator`, as 22 base64url characters.
    public static func newNonce() -> String {
        var generator = SystemRandomNumberGenerator()
        let bytes = (0..<16).map { _ in UInt8.random(in: .min ... .max, using: &generator) }
        return base64url(Data(bytes))
    }

    /// `data` in base64url without padding (RFC 4648 §5), the spelling of a nonce and of the public key in a `pair:` key id.
    public static func base64url(_ data: Data) -> String {
        data.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }
}
