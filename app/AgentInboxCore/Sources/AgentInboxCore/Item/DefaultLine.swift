import Foundation

/// The caption line under the question, which says what happens if John does nothing (§4.6, §6.1). The app never applies a
/// default: the question's owner does, and this line only reports it.
public enum DefaultLine {
    /// The line for `item` as of `now`. `timeZone` is the zone of the clock time of a deadline.
    ///
    /// With a default, `Default by {by}: {text}`, where `by` is the asker's own cell (`17:00Z`) and, when it gave none, the
    /// deadline as `HH:mm`; a default with neither reads `Default: {text}`. A deadline without a default reads `Deadline
    /// {HH:mm}`. Neither reads `No deadline. The session waits.` and nothing more, but for a withheld item, whose default C1.6
    /// withholds rather than lacks: with no deadline it has no line, `nil` (M43).
    ///
    /// A line with a deadline then adds ` · in {rel}` while the deadline is ahead and ` · due now` once it has passed, which
    /// includes the moment itself. `rel` is the time left in whole minutes, rounded down: `{m} min` under an hour, else `{h} h`
    /// or `{h} h {m} min`, with no larger unit, and `0 min` in the last minute, since a duration has to read as one. Both
    /// moments are compared in whole milliseconds, the precision of a `WireTime`. A default whose deadline the asker gave
    /// only as its own cell has no deadline to count to, and adds nothing.
    ///
    /// The default's words and its cell are as the gateway sent them (C0.4).
    public static func make(item: Item, now: Date, timeZone: TimeZone) -> String? {
        var segments: [String]
        if let action = item.defaultAction {
            // An empty cell names no time, and would read `Default by : hold`.
            let cell = action.byText.flatMap { $0.isEmpty ? nil : $0 }
            let by = cell ?? item.deadline.map { Lines.hm($0.date, timeZone) }
            segments = [by.map { Lines.defaultBy($0, text: action.text) } ?? Lines.defaultWithoutTime(action.text)]
        } else if let deadline = item.deadline {
            segments = [Lines.deadline(Lines.hm(deadline.date, timeZone))]
        } else {
            return item.withheld ? nil : Lines.noDeadline
        }
        if let deadline = item.deadline {
            segments.append(tail(deadline, now: now))
        }
        return segments.joined(separator: " · ")
    }

    private static func tail(_ deadline: WireTime, now: Date) -> String {
        let remaining = deadline.millis - WireTime(date: now).millis
        guard remaining > 0 else { return Lines.dueNow }
        return Lines.dueIn(relative(minutes: remaining / 60_000))
    }

    private static func relative(minutes: Int64) -> String {
        guard minutes >= 60 else { return "\(minutes) min" }
        let (hours, rest) = minutes.quotientAndRemainder(dividingBy: 60)
        return rest == 0 ? "\(hours) h" : "\(hours) h \(rest) min"
    }
}
