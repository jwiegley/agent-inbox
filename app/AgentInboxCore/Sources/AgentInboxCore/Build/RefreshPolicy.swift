import Foundation

/// How long the build has left, in the unit the app tells it in (C10.2, C11.7).
public enum BuildExpiry {
    private static let secondsPerDay: TimeInterval = 86_400

    /// The days from `now` to `expires`, as whole days rounded up, so a build that still has any time left never reads 0 and
    /// its last day reads 1. A build whose profile has ended reads 0, never a negative number.
    public static func daysLeft(expires: Date, now: Date) -> Int {
        let days = (expires.timeIntervalSince(now) / secondsPerDay).rounded(.up)
        return days > 0 ? Int(days) : 0
    }
}

/// When the app asks hera to build it again (§14.3, C3.5). A personal team's profile lasts 7 days, and the refresh script
/// reaches the phone only on the home Wi-Fi, so the app asks in the last 3 days, while hera's LAN address answers.
public enum RefreshPolicy {
    /// The window before the profile ends in which the app asks: 3 days (§14.3).
    private static let window: TimeInterval = 259_200
    /// The time after a request before the app asks again: 6 hours, the gateway's own spacing (CC-23), which refuses a
    /// second request from a device within it.
    private static let spacing: TimeInterval = 21_600

    /// Whether to send `POST /v1/refresh` now: the profile ends within 3 days of `now`, or has ended; `isHome` says hera's
    /// LAN address answered last, which is how the app knows it is on the home Wi-Fi; and no request went in the last 6 hours.
    ///
    /// `expires` is `nil` when the build has no profile, as in the Simulator, and then there is nothing to refresh.
    /// `lastRequestedAt` is when the device last asked, `nil` if it never has. A time in the future, which a clock set back
    /// leaves, counts as a request in the last 6 hours while it is no more than 6 hours ahead of `now`; one further ahead, which
    /// only a clock that was wrong when it stamped can leave, counts as no request, so that it never holds the refresh back
    /// until the clock catches up (M4).
    public static func shouldRequest(expires: Date?, now: Date, isHome: Bool, lastRequestedAt: Date?) -> Bool {
        guard isHome, let expires, expires.timeIntervalSince(now) <= window else { return false }
        guard let lastRequestedAt, lastRequestedAt.timeIntervalSince(now) <= spacing else { return true }
        return now.timeIntervalSince(lastRequestedAt) >= spacing
    }
}
