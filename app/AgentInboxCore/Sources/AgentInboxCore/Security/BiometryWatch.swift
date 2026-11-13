import Foundation

/// Whether the enrolment of the `roster` key's guard has changed since the app paired (§13.3, C4.4): Face ID's, or a Mac's
/// Touch ID's or paired companions'. Adding or resetting a face or a finger invalidates the `roster` key, and no other, so on
/// a change the app says the guard's line (`Lines.rosterGuardChanged(_:mac:)`) and goes on answering until a rekey; a change
/// of the companions invalidates no key, and the roster refuses its acts itself (`InboxApp.rosterModel()`).
///
/// The app reads the state from `LAContext().domainState` (iOS 18 and later), `biometry.stateHash`, which is `nil` while no
/// face or finger is enrolled, or `companion.stateHash`, and saves it with each pairing.
public enum BiometryWatch {
    /// True when a state was saved at pairing and `current` differs from it, `nil` (no face enrolled now) included. With
    /// nothing saved there is nothing to compare, so false.
    public static func changed(saved: Data?, current: Data?) -> Bool {
        guard let saved else { return false }
        return saved != current
    }
}
