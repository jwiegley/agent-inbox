import Foundation

/// Which presence reports the app posts (CC-16). The stream carries nothing from the app, so it reports a touch while in
/// front with `POST /v1/presence`, at most once every 10 s, and its leaving the foreground at once. hera counts a device as
/// present while it is in front and its last touch is under 60 s old (§9.2).
public struct PresenceThrottle: Sendable {
    /// The shortest time between two touch reports, in milliseconds.
    private static let interval: Int64 = 10_000

    /// The last touch reported; `nil` before the first and after leaving the foreground.
    private var lastReported: WireTime?

    public init() {}

    /// The report for a touch at `at`, `{"foreground": true, "touched_at": at}`, or `nil` when a touch was reported less than
    /// 10 s before it. A touch dated before the last one reported, as after the clock is set back, is reported: waiting for
    /// the clock to pass the old time again would leave hera without a touch for as long as the clock was set back.
    public mutating func touched(at: Date) -> PresenceBody? {
        let time = WireTime(date: at)
        if let last = lastReported, (0..<Self.interval).contains(time.millis - last.millis) {
            return nil
        }
        lastReported = time
        return PresenceBody(foreground: true, touchedAt: time)
    }

    /// The report for leaving the foreground, `{"foreground": false, "touched_at": null}`. The first touch after it is
    /// reported whenever it comes, so that hera counts the device as in front again from that touch, not up to 10 s later.
    public mutating func leftForeground() -> PresenceBody {
        lastReported = nil
        return PresenceBody(foreground: false, touchedAt: nil)
    }
}
