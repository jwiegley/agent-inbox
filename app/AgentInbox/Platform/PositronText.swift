import AgentInboxCore
import SwiftUI

/// Whether the Mac's screen is locked, as the system last said (`ScreenLockObserver`), which the cover and the screens that
/// hold Positron text read with the scene's phase (`FrontRule`; §9.4, §13.13, C1.6). It stays `false` on an iPhone and an
/// iPad, whose lock sends the app to the background, and on a Mac until a lock is heard or read as the app starts.
@MainActor @Observable
final class ScreenLock {
    static let shared = ScreenLock()

    /// Set by `ScreenLockObserver` alone.
    var locked = false

    private init() {}
}

extension WindowPhase {
    /// The front's reading of a scene's phase.
    init(_ phase: ScenePhase) {
        switch phase {
        case .active: self = .active
        case .background: self = .background
        default: self = .inactive
        }
    }
}

@MainActor
extension FrontRule {
    /// Whether the app runs on a desktop, a Mac under Catalyst, whose rule of the front is its own (§11).
    #if targetEnvironment(macCatalyst)
    static let isDesktop = true
    #else
    static let isDesktop = false
    #endif

    /// Whether the cover lies over a window whose scene is in `phase` now, with the screen's lock as `ScreenLock` says.
    static func covered(phase: ScenePhase) -> Bool {
        covered(phase: WindowPhase(phase), locked: ScreenLock.shared.locked, desktop: isDesktop)
    }
}

extension InboxApp {
    /// Whether a screen whose scene is in `phase` shows and fetches Positron text now: while the app may
    /// (`mayShowPositronText`) and the front's rule lets the window show it (`FrontRule.showsPositronText`).
    func showsPositronText(at phase: ScenePhase) -> Bool {
        mayShowPositronText && FrontRule.showsPositronText(
            phase: WindowPhase(phase), locked: ScreenLock.shared.locked, desktop: FrontRule.isDesktop)
    }
}

extension View {
    /// Drops the Positron text a screen holds of its own, `forget`, at each of the app's purges (C1.6, §13.13): as its scene
    /// goes to the background, at each purge of the app's (`InboxApp.positronPurges`: a move out of the front or an idle
    /// purge), and as the Mac's screen locks; `afterPurge` runs after the forgetting at an app's purge. Every view that holds
    /// Positron text of its own takes it, so that the triggers stay one set.
    func forgetsPositronText(
        _ app: InboxApp, _ forget: @escaping @MainActor () -> Void, afterPurge: @escaping @MainActor () -> Void = {}
    ) -> some View {
        modifier(PositronTextLifetime(app: app, forget: forget, afterPurge: afterPurge))
    }
}

private struct PositronTextLifetime: ViewModifier {
    let app: InboxApp
    let forget: @MainActor () -> Void
    let afterPurge: @MainActor () -> Void
    @Environment(\.scenePhase) private var scenePhase

    func body(content: Content) -> some View {
        content
            .onChange(of: scenePhase) { _, phase in
                if phase == .background { forget() }
            }
            .onChange(of: app.positronPurges) {
                forget()
                afterPurge()
            }
            .onChange(of: ScreenLock.shared.locked) { _, locked in
                if locked { forget() }
            }
    }
}
