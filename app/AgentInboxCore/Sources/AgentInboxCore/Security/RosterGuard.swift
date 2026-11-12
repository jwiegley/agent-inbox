import CryptoKit
import Foundation
import LocalAuthentication
import Security

/// What guards the `roster` key (C4.4), as the pairing body's `roster_guard` names it (C6.2): Face ID or a Mac's Touch ID,
/// Apple Watch approval on a Mac without Touch ID, or the login password where a Mac can make neither.
public enum RosterGuard: String, Codable, Sendable, CaseIterable {
    case biometry, companion, userPresence = "user-presence"
}

/// Chooses the `roster` key's guard by what LocalAuthentication offers and what the Secure Enclave can make (§13.3, C4.4).
///
/// The choice is made afresh each time a `roster` key is made. Nothing here signs, so nothing here asks for Face ID, Touch ID,
/// Apple Watch approval or the login password: evaluating a policy's availability and making a key ask nothing.
public enum RosterGuardChoice {
    /// The guards in the order they are preferred.
    public static let order: [RosterGuard] = [.biometry, .companion, .userPresence]

    /// The access control flags of a `roster` key under `rosterGuard`, beside `kSecAttrAccessibleWhenUnlockedThisDeviceOnly`.
    public static func flags(_ rosterGuard: RosterGuard) -> SecAccessControlCreateFlags {
        switch rosterGuard {
        case .biometry: [.privateKeyUsage, .biometryCurrentSet]
        case .companion: [.privateKeyUsage, .companion]
        case .userPresence: [.privateKeyUsage, .userPresence]
        }
    }

    /// Whether LocalAuthentication offers `rosterGuard`'s policy here, each asked on a new `LAContext`. Apple Watch approval
    /// is a Mac's alone (macOS and Mac Catalyst), and false elsewhere.
    public static func policyAvailable(_ rosterGuard: RosterGuard) -> Bool {
        switch rosterGuard {
        case .biometry:
            return LAContext().canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil)
        case .companion:
            #if os(macOS) || targetEnvironment(macCatalyst)
            var error: NSError?
            var evaluationError: LAError.Code?
            if !LAContext().canEvaluatePolicy(.deviceOwnerAuthenticationWithCompanion, error: &error) {
                evaluationError = error.flatMap { LAError.Code(rawValue: $0.code) } ?? .companionNotAvailable
            }
            return companionOffered(
                paired: !LAContext().domainState.companion.availableCompanionTypes.isEmpty,
                evaluationError: evaluationError)
            #else
            return false
            #endif
        case .userPresence:
            return LAContext().canEvaluatePolicy(.deviceOwnerAuthentication, error: nil)
        }
    }

    /// Whether Apple Watch approval is offered. The policy's evaluation fails with `companionNotAvailable` whenever no paired
    /// companion is near (`LAContext.h`), as when the Watch is off the wrist; a paired Watch is what "where the Mac offers
    /// it" means, so a paired one counts whether or not it is near, and a Mac with none paired is offered it only when the
    /// evaluation succeeds.
    public static func companionOffered(paired: Bool, evaluationError: LAError.Code?) -> Bool {
        paired || evaluationError == nil
    }

    /// Whether a `roster` key under `rosterGuard` can be made here: its policy is offered, and the Secure Enclave makes a
    /// throwaway key with its flags. The key is CryptoKit's, kept in no keychain, never used, and dropped at once.
    public static func canMake(_ rosterGuard: RosterGuard) -> Bool {
        guard policyAvailable(rosterGuard) else { return false }
        guard let access = SecAccessControlCreateWithFlags(
            nil, kSecAttrAccessibleWhenUnlockedThisDeviceOnly, flags(rosterGuard), nil)
        else { return false }
        return (try? SecureEnclave.P256.Signing.PrivateKey(accessControl: access)) != nil
    }

    /// The first guard of `order` that `canMake` takes, else `.userPresence`.
    public static func choose(canMake: (RosterGuard) -> Bool) -> RosterGuard {
        order.first(where: canMake) ?? .userPresence
    }
}
