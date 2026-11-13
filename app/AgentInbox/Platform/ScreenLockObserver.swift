import AgentInboxCore
import Foundation
import SwiftUI
import os

/// Whether the Mac's screen is locked, as the system last said (`ScreenLockObserver`), which the cover and the screens that
/// hold Positron text read with the scene's phase (`FrontRule`; §9.4, §13.13, C1.6). It stays `false` on an iPhone and an
/// iPad, whose lock sends the app to the background, and on a Mac until a lock is heard.
@MainActor @Observable
final class ScreenLock {
    static let shared = ScreenLock()

    fileprivate(set) var locked = false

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

#if targetEnvironment(macCatalyst)
/// Hears the Mac's screen lock and unlock, `com.apple.screenIsLocked` and `com.apple.screenIsUnlocked`, on the distributed
/// notification center, sets `ScreenLock.shared.locked` and tells `changed` (§9.4, §13.13). As it starts it reads whether the
/// screen is locked now, from the login session's own record (`CGSessionCopyCurrentDictionary`, looked up as the center is),
/// and tells a lock at once, so that an app launched behind a locked screen, as by a link opened over ssh, stays out of the
/// front until the unlock; where that record cannot be read the screen is taken as unlocked until a lock is heard.
///
/// The SDK declares `CFNotificationCenterGetDistributedCenter` only for macOS and Windows (`CFNotificationCenter.h`), not
/// under Catalyst, though the Mac's CoreFoundation has it: the observer looks it up at run time. If the symbol is missing it
/// logs that once and hears nothing; no other notification stands in for it, since `protectedDataWillBecomeUnavailable`
/// follows the data protection class keys, not the screen lock, and may never come on a Mac.
@MainActor
final class ScreenLockObserver {
    private static let log = Logger(subsystem: "com.newartisans.agentinbox", category: "front")
    private nonisolated static let lockedName = "com.apple.screenIsLocked"
    private nonisolated static let unlockedName = "com.apple.screenIsUnlocked"

    private let changed: @MainActor (Bool) -> Void
    private let center: CFNotificationCenter?

    init(changed: @escaping @MainActor (Bool) -> Void) {
        self.changed = changed
        center = Self.distributedCenter()
        switch Self.lockedNow() {
        case true?: heard(locked: true)
        case false?: break
        case nil: Self.log.error("CGSessionCopyCurrentDictionary is missing: the screen is taken as unlocked at launch")
        }
        guard let center else {
            Self.log.error("CFNotificationCenterGetDistributedCenter is missing: the screen lock is not heard")
            return
        }
        let observer = Unmanaged.passUnretained(self).toOpaque()
        for name in [Self.lockedName, Self.unlockedName] {
            CFNotificationCenterAddObserver(
                center, observer, { _, observer, name, _, _ in
                    guard let observer, let name else { return }
                    let locked = name.rawValue as String == ScreenLockObserver.lockedName
                    let heard = Unmanaged<ScreenLockObserver>.fromOpaque(observer).takeUnretainedValue()
                    Task { @MainActor in heard.heard(locked: locked) }
                }, name as CFString, nil, .deliverImmediately)
        }
    }

    isolated deinit {
        if let center {
            CFNotificationCenterRemoveEveryObserver(center, Unmanaged.passUnretained(self).toOpaque())
        }
    }

    private func heard(locked: Bool) {
        ScreenLock.shared.locked = locked
        changed(locked)
    }

    /// The distributed notification center, looked up at run time: `nil` when the symbol is missing. A Get function's result
    /// is not the caller's to release.
    private static func distributedCenter() -> CFNotificationCenter? {
        guard let symbol = dlsym(dlopen(nil, RTLD_NOW), "CFNotificationCenterGetDistributedCenter") else { return nil }
        let get = unsafeBitCast(symbol, to: (@convention(c) () -> Unmanaged<CFNotificationCenter>).self)
        return get().takeUnretainedValue()
    }

    /// Whether the screen is locked now, by the login session's record, looked up at run time as the center is: `nil` when
    /// the symbol is missing or gives no record. A Copy function's result is the caller's to release.
    private static func lockedNow() -> Bool? {
        guard let symbol = dlsym(dlopen(nil, RTLD_NOW), "CGSessionCopyCurrentDictionary") else { return nil }
        let copy = unsafeBitCast(symbol, to: (@convention(c) () -> Unmanaged<CFDictionary>?).self)
        guard let session = copy()?.takeRetainedValue() as? [String: Any] else { return nil }
        return session["CGSSessionScreenIsLocked"] as? Bool ?? false
    }
}
#endif
