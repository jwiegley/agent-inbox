import Foundation

/// How long ago a moment was, in the spellings the app uses: the row's (§5.2), the item screen's status line (§6.2),
/// VoiceOver's (§15), and the one the dashboard writes inside `… ago` (C11.10).
///
/// Each reads a span in whole units rounded down: minutes below an hour, hours below a day, days beyond. A span is given
/// as two moments, or as a number of seconds for a caller that counts it itself, as the dashboard does from its snapshot's
/// own time (`FleetClock`). A `since` after `now`, as when the device's clock runs behind hera's, counts as no time, and so
/// does a negative number of seconds, so an age is never negative. Two moments are compared in whole milliseconds, the
/// precision of a `WireTime`, so a boundary falls exactly where it says.
public enum Ages {
    /// The row's age (§5.2): `now` below a minute, else `11m`, `3h` or `2d`.
    public static func short(since: WireTime, now: Date) -> String {
        short(seconds: seconds(since: since, now: now))
    }

    /// The row's age from a number of seconds (C11.10): `now` below 60, else `11m`, `3h` or `2d`.
    public static func short(seconds: Int) -> String {
        switch span(seconds) {
        case .underAMinute: "now"
        case .minutes(let n): "\(n)m"
        case .hours(let n): "\(n)h"
        case .days(let n): "\(n)d"
        }
    }

    /// The age the dashboard writes inside `… ago`, as in `last scan 40 s ago` (C11.10): `40 s` below 60, where `now ago`
    /// would not read, else as `short(seconds:)`.
    public static func within(seconds: Int) -> String {
        let seconds = max(0, seconds)
        return seconds < 60 ? "\(seconds) s" : short(seconds: seconds)
    }

    /// The age as a duration, for "Waiting at a menu for 12 min" (§6.2): `{m} min`, `{h} h` or `{d} d`, and `0 min` below
    /// a minute, since a duration has to read as one.
    public static func long(since: WireTime, now: Date) -> String {
        switch span(seconds(since: since, now: now)) {
        case .underAMinute: "0 min"
        case .minutes(let n): "\(n) min"
        case .hours(let n): "\(n) h"
        case .days(let n): "\(n) d"
        }
    }

    /// The age as VoiceOver reads it (§15): `11 minutes ago`, `1 hour ago`, `2 days ago`, and `now` below a minute, as the
    /// row itself shows it.
    public static func spoken(since: WireTime, now: Date) -> String {
        spoken(seconds: seconds(since: since, now: now))
    }

    /// The age as VoiceOver reads it, from a number of seconds: `11 minutes ago`, and `now` below 60.
    public static func spoken(seconds: Int) -> String {
        switch span(seconds) {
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

    /// The whole seconds from `since` to `now`, and none when `since` is the later.
    private static func seconds(since: WireTime, now: Date) -> Int {
        Int(max(0, (WireTime(date: now).millis - since.millis) / 1000))
    }

    private static func span(_ seconds: Int) -> Span {
        let minutes = max(0, seconds) / 60
        if minutes == 0 { return .underAMinute }
        let hours = minutes / 60
        if hours == 0 { return .minutes(minutes) }
        let days = hours / 24
        return days == 0 ? .hours(hours) : .days(days)
    }
}
