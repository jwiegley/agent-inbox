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

    /// Whether LocalAuthentication offers `rosterGuard`'s policy here, each asked on a new `LAContext`. Touch ID or Face ID
    /// enrolled is offered whatever its evaluation says now (`biometryOffered`). Apple Watch approval is a Mac's alone (macOS
    /// and Mac Catalyst), and false elsewhere.
    public static func policyAvailable(_ rosterGuard: RosterGuard) -> Bool {
        switch rosterGuard {
        case .biometry:
            var error: NSError?
            var evaluationError: LAError.Code?
            if !LAContext().canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &error) {
                evaluationError = error.flatMap { LAError.Code(rawValue: $0.code) } ?? .biometryNotAvailable
            }
            return biometryOffered(
                enrolled: LAContext().domainState.biometry.stateHash != nil, evaluationError: evaluationError)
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

    /// Whether Touch ID or Face ID is offered. Enrolled, a finger or a face in `LADomainState`'s biometry, it is offered
    /// whatever the evaluation's error, `biometryLockout`, `biometryNotAvailable` or `biometryDisconnected`, as when the lid
    /// is closed or the Touch ID keyboard asleep or away, so that a Mac with Touch ID never falls to a weaker guard for a
    /// moment's unavailability; with none enrolled, only when the evaluation succeeds.
    public static func biometryOffered(enrolled: Bool, evaluationError: LAError.Code?) -> Bool {
        enrolled || evaluationError == nil
    }

    /// Whether `rosterGuard` is weaker than `other`: later in `order`.
    public static func isWeaker(_ rosterGuard: RosterGuard, than other: RosterGuard) -> Bool {
        (order.firstIndex(of: rosterGuard) ?? 0) > (order.firstIndex(of: other) ?? 0)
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

    /// The first guard of `order` that is `offered` and that `canMake` takes, else `.userPresence`. Touch ID offered is
    /// taken though its key cannot be made now: the `roster` key's making then fails (`TouchIDUnavailable`, from a factory
    /// that chooses), and the pairing stops and says so, rather than fall to a weaker guard (C4.4).
    public static func choose(offered: (RosterGuard) -> Bool, canMake: (RosterGuard) -> Bool) -> RosterGuard {
        order.first { offered($0) && ($0 == .biometry || canMake($0)) } ?? .userPresence
    }
}

/// A `roster` key chosen to be under Touch ID, which is enrolled, could not be made now, as while the lid is closed or the
/// Touch ID keyboard asleep or away: the pairing stops with `Lines.touchIDUnavailable` (C4.4, C11.7).
public struct TouchIDUnavailable: Error, Equatable {
    public init() {}
}
