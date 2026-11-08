import CryptoKit
import Foundation
import Security

/// The pin of hera's leaf certificate (C0.1, CC-2): the SHA-256 of the leaf's DER `SubjectPublicKeyInfo`, as 64 lowercase hex
/// digits. The pairing QR code carries it (C6.1), and the app accepts a TLS connection to either listener only when the leaf's
/// key has this pin. It checks nothing else: no chain, name or date (§13.1).
///
/// For a P-256 key that structure is `spkiPrefix` followed by the key's 65-byte uncompressed point, so the pin follows from the
/// point alone. CryptoKit's `P256.Signing.PublicKey.derRepresentation` is the same 91 bytes (vector P1).
public enum CertificatePin {
    /// The 26 bytes of DER that come before a P-256 point in its `SubjectPublicKeyInfo`: the outer sequence's header, the
    /// algorithm (`id-ecPublicKey` on `prime256v1`), and the header of the bit string that holds the point.
    public static let spkiPrefix = Data(hex: "3059301306072a8648ce3d020106082a8648ce3d030107034200")!

    /// The pin of the P-256 key whose uncompressed point (`04`, then x and y: 65 bytes) is `uncompressedPoint`.
    public static func pin(uncompressedPoint: Data) -> String {
        SHA256.hash(data: spkiPrefix + uncompressedPoint).hex
    }

    /// The pin of `publicKey`, from the point that `SecKeyCopyExternalRepresentation` exports.
    ///
    /// `nil` when the key exports nothing or anything but a 65-byte uncompressed point: a private key, or a key that is not
    /// P-256, has no pin of this form.
    public static func pin(publicKey: SecKey) -> String? {
        guard let point = SecKeyCopyExternalRepresentation(publicKey, nil) as Data?, point.count == 65, point.first == 0x04
        else { return nil }
        return pin(uncompressedPoint: point)
    }
}
