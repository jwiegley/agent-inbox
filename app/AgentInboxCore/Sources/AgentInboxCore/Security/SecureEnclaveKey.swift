import CryptoKit
import Foundation
import LocalAuthentication
import Security

/// Makes the device's keys in the Secure Enclave (§13.3, C4.4), persisted as CryptoKit's `dataRepresentation`, a blob that only
/// this device's Secure Enclave can use.
///
/// Both keys are usable only while the device is unlocked (`kSecAttrAccessibleWhenUnlockedThisDeviceOnly`). `sig` has no
/// other condition. `roster` is made under its guard (`RosterGuard`, C4.4): Face ID or a Mac's Touch ID with the enrolment of
/// when it was made (`.biometryCurrentSet`), so that a change of the enrolment invalidates it; Apple Watch approval
/// (`.companion`) on a Mac without Touch ID; or the login password (`.userPresence`) where a Mac can make neither. Each of its
/// signatures asks afresh. Making `roster` under `.biometry` needs biometry: on a Mac with no Touch ID keyboard paired, it
/// fails with LocalAuthentication's error -1000, `Failed to get bio database hash.`
public struct SecureEnclaveKeyFactory: KeyFactory {
    /// Gives the guard of the next `roster` key, asked each time one is made.
    private let choose: @Sendable () -> RosterGuard
    /// Whether the guard is chosen, a Mac's, so that a Touch ID key it cannot make is `TouchIDUnavailable`.
    private let chooses: Bool

    /// A factory whose every `roster` key is made under `rosterGuard`: Face ID's on an iPhone or an iPad.
    public init(rosterGuard: RosterGuard = .biometry) {
        choose = { rosterGuard }
        chooses = false
    }

    /// A factory that chooses the guard each time a `roster` key is made, by `choose` (a Mac's
    /// `RosterGuardChoice.choose(offered:canMake:)`), so that a choice made while the Watch was away holds for that key
    /// alone. A Touch ID key it chose and cannot make throws `TouchIDUnavailable`.
    public init(choosingRosterGuard choose: @escaping @Sendable () -> RosterGuard) {
        self.choose = choose
        chooses = true
    }

    public var storage: KeyStorageKind { .secureEnclave }

    /// The guard the next `roster` key is made under, chosen afresh at each read.
    public var rosterGuard: RosterGuard { choose() }

    /// A new key for `slot`; a `roster` key under the guard chosen now. `sig`'s flags take no guard, so no choice is made
    /// for it.
    public func make(_ slot: KeySlot) throws -> (key: any SigningKey, persisted: Data) {
        try make(slot, rosterGuard: slot == .roster ? rosterGuard : .biometry)
    }

    public func make(_ slot: KeySlot, rosterGuard: RosterGuard) throws -> (key: any SigningKey, persisted: Data) {
        var error: Unmanaged<CFError>?
        guard let access = SecAccessControlCreateWithFlags(
            nil, kSecAttrAccessibleWhenUnlockedThisDeviceOnly, Self.flags(for: slot, rosterGuard: rosterGuard), &error)
        else { throw error!.takeRetainedValue() as Error }
        let key: SecureEnclave.P256.Signing.PrivateKey
        do {
            key = try SecureEnclave.P256.Signing.PrivateKey(accessControl: access)
        } catch where chooses && slot == .roster && rosterGuard == .biometry {
            throw TouchIDUnavailable()
        }
        return (SecureEnclaveSigningKey(key: key, slot: slot), key.dataRepresentation)
    }

    public func restore(_ slot: KeySlot, from persisted: Data) throws -> any SigningKey {
        SecureEnclaveSigningKey(key: try SecureEnclave.P256.Signing.PrivateKey(dataRepresentation: persisted), slot: slot)
    }

    /// The access control flags of `slot`'s key, beside `kSecAttrAccessibleWhenUnlockedThisDeviceOnly`: `sig`'s whatever the
    /// guard, `roster`'s by `rosterGuard`.
    static func flags(for slot: KeySlot, rosterGuard: RosterGuard) -> SecAccessControlCreateFlags {
        switch slot {
        case .sig: .privateKeyUsage
        case .roster: RosterGuardChoice.flags(rosterGuard)
        }
    }
}

/// A `SigningKey` in the Secure Enclave, which signs off the main actor: a `roster` signature waits on its guard.
struct SecureEnclaveSigningKey: SigningKey {
    let key: SecureEnclave.P256.Signing.PrivateKey
    let slot: KeySlot

    var publicKeyX963: Data {
        key.publicKey.x963Representation
    }

    /// A `roster` signature uses a new `LAContext` each time, so no earlier match of its guard is reused, and the prompt
    /// gives `Lines.approveRosterChange` as its reason.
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
