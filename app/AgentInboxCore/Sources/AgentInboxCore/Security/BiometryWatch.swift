import Foundation

/// Whether Face ID's enrolment has changed since the app paired (§13.3). Adding or resetting a face invalidates the `roster`
/// key, and no other, so on a change the app says `Lines.faceIDChanged` and goes on answering until a rekey.
///
/// The app reads the state from `LAContext().domainState.biometry.stateHash` (iOS 18 and later), which is `nil` while no face
/// is enrolled, and saves it with each pairing.
public enum BiometryWatch {
    /// True when a state was saved at pairing and `current` differs from it, `nil` (no face enrolled now) included. With
    /// nothing saved there is nothing to compare, so false.
    public static func changed(saved: Data?, current: Data?) -> Bool {
        guard let saved else { return false }
        return saved != current
    }
}
