import CryptoKit
import Foundation
import LocalAuthentication
import Security

/// Makes the device's keys in the Secure Enclave (§13.3, C4.4), persisted as CryptoKit's `dataRepresentation`, a blob that only
/// this device's Secure Enclave can use.
///
/// Both keys are usable only while the device is unlocked (`kSecAttrAccessibleWhenUnlockedThisDeviceOnly`). `sig` has no
/// biometric condition. `roster` demands Face ID with the faces enrolled when it was made (`.biometryCurrentSet`), so adding
/// or resetting a face invalidates it, and each of its signatures asks for Face ID afresh. Making `roster` needs biometry: on
/// a Mac with no Touch ID keyboard paired, it fails with LocalAuthentication's error -1000, `Failed to get bio database hash.`
public struct SecureEnclaveKeyFactory: KeyFactory {
    public init() {}

    public var storage: KeyStorageKind { .secureEnclave }

    public func make(_ slot: KeySlot) throws -> (key: any SigningKey, persisted: Data) {
        var error: Unmanaged<CFError>?
        guard let access = SecAccessControlCreateWithFlags(
            nil, kSecAttrAccessibleWhenUnlockedThisDeviceOnly, Self.flags(for: slot), &error)
        else { throw error!.takeRetainedValue() as Error }
        let key = try SecureEnclave.P256.Signing.PrivateKey(accessControl: access)
        return (SecureEnclaveSigningKey(key: key, slot: slot), key.dataRepresentation)
    }

    public func restore(_ slot: KeySlot, from persisted: Data) throws -> any SigningKey {
        SecureEnclaveSigningKey(key: try SecureEnclave.P256.Signing.PrivateKey(dataRepresentation: persisted), slot: slot)
    }

    /// The access control flags of `slot`'s key, beside `kSecAttrAccessibleWhenUnlockedThisDeviceOnly`.
    static func flags(for slot: KeySlot) -> SecAccessControlCreateFlags {
        switch slot {
        case .sig: .privateKeyUsage
        case .roster: [.privateKeyUsage, .biometryCurrentSet]
        }
    }
}

/// A `SigningKey` in the Secure Enclave, which signs off the main actor: a `roster` signature waits on Face ID.
struct SecureEnclaveSigningKey: SigningKey {
    let key: SecureEnclave.P256.Signing.PrivateKey
    let slot: KeySlot

    var publicKeyX963: Data {
        key.publicKey.x963Representation
    }

    /// A `roster` signature uses a new `LAContext` each time, so no earlier Face ID match is reused, and the prompt gives
    /// `Lines.approveRosterChange` as its reason.
    @concurrent
    func signature(for message: Data) async throws -> Data {
        switch slot {
        case .sig:
            return try key.signature(for: message).rawRepresentation
        case .roster:
            let context = LAContext()
            context.localizedReason = Lines.approveRosterChange
            let authenticated = try SecureEnclave.P256.Signing.PrivateKey(
                dataRepresentation: key.dataRepresentation, authenticationContext: context)
            return try authenticated.signature(for: message).rawRepresentation
        }
    }
}
