import Foundation

/// Drives `InboxApp` to and from the front by `FrontRule` (§9.4, §11, C1.6, CC-16): each phase of the window and each lock or
/// unlock of a desktop's screen that the rule turns into a move runs `InboxApp.foreground()` or `InboxApp.background()`, and
/// a change of network path runs `InboxApp.networkChanged()` unless a desktop is out of the front.
///
/// What comes before the app's launch has ended waits for it, and `launched()` then replays the screen's lock before the
/// window's phase, so that a window shown while the screen is locked does not come to the front. The app target bridges the
/// scene's phase and the lock's notifications to it, and keeps the leaving in a background task (`Step.done`).
@MainActor
public final class FrontDriver {
    /// A move the driver made, and the `foreground()` or `background()` it runs, which ends with `done`.
    public struct Step {
        public let move: FrontMove
        public let done: Task<Void, Never>
    }

    private let app: InboxApp
    private let desktop: Bool
    private var rule: FrontRule
    private var hasLaunched = false
    /// The window's phase and the screen's lock heard before `launched()`, which follow it.
    private var phaseBeforeLaunch: WindowPhase?
    private var lockBeforeLaunch: Bool?

    /// A driver of `app` by the desktop's rule when `desktop`, a Mac's, else by the iPhone's and the iPad's.
    public init(app: InboxApp, desktop: Bool) {
        self.app = app
        self.desktop = desktop
        rule = FrontRule(desktop: desktop)
    }

    /// The app's launch has ended (`InboxApp.launched()`): the lock heard before it, then the phase, are replayed. Returns
    /// the moves they made.
    @discardableResult
    public func launched() -> [Step] {
        hasLaunched = true
        let lock = lockBeforeLaunch.flatMap(screenLocked)
        let phase = phaseBeforeLaunch.flatMap { self.phase($0) }
        lockBeforeLaunch = nil
        phaseBeforeLaunch = nil
        return [lock, phase].compactMap { $0 }
    }

    /// The window's phase changed to `phase`: the move it makes, if any, under way; before the launch has ended, kept for it.
    @discardableResult
    public func phase(_ phase: WindowPhase) -> Step? {
        guard hasLaunched else {
            phaseBeforeLaunch = phase
            return nil
        }
        return run(rule.phase(phase))
    }

    /// A desktop's screen locked, `locked`, or unlocked: the move it makes, if any, under way; before the launch has ended,
    /// kept for it.
    @discardableResult
    public func screenLocked(_ locked: Bool) -> Step? {
        guard hasLaunched else {
            lockBeforeLaunch = locked
            return nil
        }
        return run(rule.screenLocked(locked))
    }

    /// The device's network path changed: `InboxApp.networkChanged()` under way, which syncs and sends the outbox, or `nil`
    /// when nothing goes. On a desktop out of the front, its screen locked, the app hidden or its window minimised, nothing
    /// goes, since the app talks to hera from the front alone there, and `foreground()` relearns the path as it comes back
    /// (§11, §13.7). An iPhone's and an iPad's goes in or out of the front, as before: out of it, only in the moments before
    /// iOS suspends the app. Before the launch has ended nothing goes.
    @discardableResult
    public func networkChanged() -> Task<Void, Never>? {
        guard hasLaunched, !desktop || rule.isInFront else { return nil }
        let app = app
        return Task { await app.networkChanged() }
    }

    private func run(_ move: FrontMove?) -> Step? {
        guard let move else { return nil }
        let app = app
        switch move {
        case .cameToFront:
            return Step(move: move, done: Task { await app.foreground() })
        case .leftFront:
            return Step(move: move, done: Task { await app.background() })
        }
    }
}
