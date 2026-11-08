import CryptoKit
import Foundation

/// A P-256 key that signs the app's requests: `sig` or `roster` (C4.4). On a device it is made in the Secure Enclave
/// (§13.3); `SoftwareSigningKey` holds one in memory.
public protocol SigningKey: Sendable {
    /// The public key as the 65-byte uncompressed point, `04 ‖ x ‖ y`: what pairing registers (C6.2) and what verifies the
    /// key's signatures.
    var publicKeyX963: Data { get }

    /// The ECDSA P-256 signature over the SHA-256 of `message`, as the 64-byte raw `r ‖ s`, each half 32 bytes big-endian
    /// (C4.1). The key hashes `message` itself.
    func signature(for message: Data) async throws -> Data
}

/// A `SigningKey` held in memory, over CryptoKit's `P256.Signing.PrivateKey`: for the Simulator, which has no Secure Enclave
/// and pairs only with the development gateway (§13.3, C4.6), and for tests.
public struct SoftwareSigningKey: SigningKey {
    private let privateKey: P256.Signing.PrivateKey

    /// A new random key.
    public init() {
        privateKey = P256.Signing.PrivateKey()
    }

    /// The key whose private scalar is `rawScalar`, 32 bytes big-endian; vector S1's key is the scalar 1.
    ///
    /// Throws for any other length, and for a scalar that is 0 or not below the group order.
    public init(rawScalar: Data) throws {
        privateKey = try P256.Signing.PrivateKey(rawRepresentation: rawScalar)
    }

    /// The private scalar, 32 bytes big-endian, which `init(rawScalar:)` takes back.
    public var rawRepresentation: Data {
        privateKey.rawRepresentation
    }

    public var publicKeyX963: Data {
        privateKey.publicKey.x963Representation
    }

    public func signature(for message: Data) async throws -> Data {
        try privateKey.signature(for: message).rawRepresentation
    }
}
