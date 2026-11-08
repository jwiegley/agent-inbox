import Foundation

/// How long ago a moment was, in the three spellings the app uses: the row's (§5.2), the item screen's status line (§6.2)
/// and VoiceOver's (§15).
///
/// Each reads the time between `since` and `now` in whole units rounded down: minutes below an hour, hours below a day,
/// days beyond. A `since` after `now`, as when the device's clock runs behind hera's, counts as no time, so an age is never
/// negative. The two moments are compared in whole milliseconds, the precision of a `WireTime`, so a boundary falls exactly
/// where it says.
public enum Ages {
    /// The row's age (§5.2): `now` below a minute, else `11m`, `3h` or `2d`.
    public static func short(since: WireTime, now: Date) -> String {
        switch span(since: since, now: now) {
        case .underAMinute: "now"
        case .minutes(let n): "\(n)m"
        case .hours(let n): "\(n)h"
        case .days(let n): "\(n)d"
        }
    }

    /// The age as a duration, for "Waiting at a menu for 12 min" (§6.2): `{m} min`, `{h} h` or `{d} d`, and `0 min` below
    /// a minute, since a duration has to read as one.
    public static func long(since: WireTime, now: Date) -> String {
        switch span(since: since, now: now) {
        case .underAMinute: "0 min"
        case .minutes(let n): "\(n) min"
        case .hours(let n): "\(n) h"
        case .days(let n): "\(n) d"
        }
    }

    /// The age as VoiceOver reads it (§15): `11 minutes ago`, `1 hour ago`, `2 days ago`, and `now` below a minute, as the
    /// row itself shows it.
    public static func spoken(since: WireTime, now: Date) -> String {
        switch span(since: since, now: now) {
        case .underAMinute: "now"
        case .minutes(let n): "\(n) \(n == 1 ? "minute" : "minutes") ago"
        case .hours(let n): "\(n) \(n == 1 ? "hour" : "hours") ago"
        case .days(let n): "\(n) \(n == 1 ? "day" : "days") ago"
        }
    }

    /// The age in the largest unit that holds at least one, and how many of it.
    private enum Span {
        case underAMinute
        case minutes(Int)
        case hours(Int)
        case days(Int)
    }

    private static func span(since: WireTime, now: Date) -> Span {
        let seconds = max(0, (WireTime(date: now).millis - since.millis) / 1000)
        let minutes = seconds / 60
        if minutes == 0 { return .underAMinute }
        let hours = minutes / 60
        if hours == 0 { return .minutes(Int(minutes)) }
        let days = hours / 24
        return days == 0 ? .hours(Int(hours)) : .days(Int(days))
    }
}
