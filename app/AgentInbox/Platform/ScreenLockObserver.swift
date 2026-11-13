import AgentInboxCore
import Foundation
import os

#if targetEnvironment(macCatalyst)
/// Hears the Mac's screen lock and unlock, `com.apple.screenIsLocked` and `com.apple.screenIsUnlocked`, on the distributed
/// notification center, sets `ScreenLock.shared.locked` and tells `changed` (§9.4, §13.13). As it starts, once it listens, it
/// reads whether the screen is locked now, from the login session's own record (`CGSessionCopyCurrentDictionary`, looked up
/// as the center is), and tells a lock at once, so that an app launched behind a locked screen, as by a link opened over
/// ssh, stays out of the front until the unlock; where that record cannot be read the screen is taken as unlocked until a
/// lock is heard, and the log says which is missing, the function or the record.
///
/// The SDK declares `CFNotificationCenterGetDistributedCenter` only for macOS and Windows (`CFNotificationCenter.h`), not
/// under Catalyst, though the Mac's CoreFoundation has it: the observer looks it up at run time. If the symbol is missing it
/// logs that once and hears nothing, the lock read at launch included (`FrontRule.tellsLockAtLaunch`): with no unlock to
/// follow, a lock told then would keep the app out of the front until its next launch. No other notification stands in for
/// the center's, since `protectedDataWillBecomeUnavailable` follows the data protection class keys, not the screen lock, and
/// may never come on a Mac.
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
        if let center {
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
        } else {
            Self.log.error(
                "CFNotificationCenterGetDistributedCenter is missing: the screen lock is not heard, nor a lock at launch told")
        }
        // Read once the observer listens, so that an unlock after the read is heard.
        let read = Self.lockedNow()
        switch read {
        case .locked: break
        case .noFunction:
            Self.log.error("CGSessionCopyCurrentDictionary is missing: the screen is taken as unlocked at launch")
        case .noRecord:
            Self.log.error("CGSessionCopyCurrentDictionary gave no session record: the screen is taken as unlocked at launch")
        }
        if FrontRule.tellsLockAtLaunch(locked: read.locked, hearsUnlock: center != nil) { heard(locked: true) }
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

    /// What the login session's record said of the screen's lock: whether it is locked, or which of the two is missing, the
    /// function or the record it gives.
    private enum LockRead {
        case locked(Bool), noFunction, noRecord

        /// Whether the screen is locked, `nil` when it could not be read.
        var locked: Bool? {
            if case .locked(let locked) = self { locked } else { nil }
        }
    }

    /// Whether the screen is locked now, by the login session's record, looked up at run time as the center is. A Copy
    /// function's result is the caller's to release.
    private static func lockedNow() -> LockRead {
        guard let symbol = dlsym(dlopen(nil, RTLD_NOW), "CGSessionCopyCurrentDictionary") else { return .noFunction }
        let copy = unsafeBitCast(symbol, to: (@convention(c) () -> Unmanaged<CFDictionary>?).self)
        guard let session = copy()?.takeRetainedValue() as? [String: Any] else { return .noRecord }
        return .locked(session["CGSSessionScreenIsLocked"] as? Bool ?? false)
    }
}
#endif
