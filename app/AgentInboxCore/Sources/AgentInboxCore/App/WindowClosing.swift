import Foundation

/// Whether a window of its own, a chat's or the Fleet's, draws its screens (§11): nothing from the moment it is closed,
/// and its screens again if the close did not take the window away.
///
/// A close asks the system to destroy the window's scene session, and in the iOS 26.4.1 Simulator a scene whose
/// destruction was asked stayed connected in the background for more than a minute, its views still there. So a
/// closed window draws nothing at once (the ruling on the dashboard's UI baseline, U1). But a window that is blank
/// for good has no Done and no content: when the system refuses the destruction, or shows the scene again, as for the
/// same chat opened again while its scene lingers, the window draws its screens again, and Done closes it once more
/// (G9 of the fix wave's re-review).
///
/// A window the system restored beside the one a fixture's launch keeps is discarded, and draws nothing whatever
/// comes: its scene is active as the launch ends, and a session the system no longer knows refuses its destruction.
public struct WindowClosing: Equatable, Sendable {
    private enum State: Sendable {
        case open, closed, discarded
    }

    private var state = State.open

    public init() {}

    /// The window draws nothing: it was closed and has not come back, or was discarded.
    public var drawsNothing: Bool {
        state != .open
    }

    /// The window was closed, by the Fleet's Done, by going on from a chat or at a revocation.
    public mutating func close() {
        if state == .open { state = .closed }
    }

    /// The window is one a fixture's launch does not keep: it draws nothing from now on, whatever its scene does.
    public mutating func discard() {
        state = .discarded
    }

    /// The system refused to destroy the scene session of the window: a closed window is still there, and draws again.
    public mutating func destructionRefused() {
        if state == .closed { state = .open }
    }

    /// The window's scene came to `phase`. A closed window whose scene becomes active is shown again, and draws again;
    /// a scene on its way out goes to `.inactive` and `.background`, which change nothing.
    public mutating func scene(became phase: WindowPhase) {
        if state == .closed, phase == .active { state = .open }
    }
}
