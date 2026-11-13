import Foundation

/// A window's phase as the front reads it: SwiftUI's `ScenePhase`, which Core does not import.
public enum WindowPhase: Sendable {
    case active, inactive, background
}

/// A move to or from the front, which the app target turns into `InboxApp.foreground()` and `InboxApp.background()`.
public enum FrontMove: Equatable, Sendable {
    case cameToFront, leftFront
}

/// When the app is in front, when its windows are covered, and when they show Positron text (§9.4, §11, §13.13, C1.6).
///
/// On an iPhone and an iPad, `.active` from away comes to the front, `.background` leaves it, and `.inactive`, as under
/// Notification Center or the app switcher, moves nothing; the cover lies over every phase but `.active`, and Positron text
/// shows at `.active` alone.
///
/// On a desktop, a Mac, another app in front leaves the window `.inactive` and in plain sight beside it, and John answers and
/// watches a pane together there (§11): `.active` or `.inactive` from away comes to the front while the screen is unlocked,
/// `.background` or the screen's lock leaves it while in front, and an unlock comes back to it unless the window is in the
/// background; the cover lies over the window only in the background and while the screen is locked, and Positron text shows
/// whenever it is not covered.
public struct FrontRule: Sendable {
    private let desktop: Bool
    /// Whether the app is in front by this rule's account, as its last move said.
    private var inFront = false
    /// The window's last phase, `nil` before the first.
    private var phase: WindowPhase?
    /// Whether the screen is locked, as the last lock or unlock said; a desktop's alone.
    private var locked = false

    public init(desktop: Bool) {
        self.desktop = desktop
    }

    /// Whether the app is in front, as the rule's last move said.
    public var isInFront: Bool {
        inFront
    }

    /// The window's phase changed to `phase`: the move it makes, `nil` when it makes none.
    public mutating func phase(_ phase: WindowPhase) -> FrontMove? {
        self.phase = phase
        switch phase {
        case .background:
            // An iPhone leaves the front at each `.background`, as it always has; a desktop only from the front.
            guard !desktop || inFront else { return nil }
            inFront = false
            return .leftFront
        case .active, .inactive:
            guard phase == .active || desktop, !inFront, !locked else { return nil }
            inFront = true
            return .cameToFront
        }
    }

    /// A desktop's screen locked, `locked`, or unlocked: the move it makes, `nil` when it makes none, and always on an iPhone
    /// or an iPad, whose lock sends the app to the background.
    public mutating func screenLocked(_ locked: Bool) -> FrontMove? {
        guard desktop else { return nil }
        self.locked = locked
        if locked {
            guard inFront else { return nil }
            inFront = false
            return .leftFront
        }
        guard !inFront, phase == .active || phase == .inactive else { return nil }
        inFront = true
        return .cameToFront
    }

    /// Whether a desktop tells the rule a screen lock read as the app starts, `locked`, `nil` when it could not be read: only
    /// one read as locked, and only where the unlock can be heard, `hearsUnlock`. A lock told with no unlock to follow would
    /// keep the app out of the front until its next launch (`phase(_:)`), so where none can be heard the screen is taken as
    /// unlocked, and the background's purge and the idle purge still hold (§9.4, §13.13).
    public static func tellsLockAtLaunch(locked: Bool?, hearsUnlock: Bool) -> Bool {
        hearsUnlock && locked == true
    }

    /// Whether the cover lies over a window in `phase` with the screen `locked`.
    public static func covered(phase: WindowPhase, locked: Bool, desktop: Bool) -> Bool {
        desktop ? phase == .background || locked : phase != .active
    }

    /// Whether a window in `phase` with the screen `locked` shows Positron text: whenever it is not covered.
    public static func showsPositronText(phase: WindowPhase, locked: Bool, desktop: Bool) -> Bool {
        !covered(phase: phase, locked: locked, desktop: desktop)
    }
}
