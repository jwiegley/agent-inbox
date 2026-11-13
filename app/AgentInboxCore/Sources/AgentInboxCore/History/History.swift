import Foundation

/// One day of the read history (§5.4): the items that left the stream on that day, newest first.
public struct HistoryDay: Equatable, Identifiable, Sendable {
    /// The day's start, midnight in the time zone the days were drawn in: what tells two days apart, since two can share a
    /// title, as Saturday 7 November in 2020 and in 2026 do (ruling on Task 25's days, Task 25b). A list keys on it, never on
    /// the title.
    public let id: Date
    /// `Today`, `Yesterday`, else the day as `Thursday 5 November`.
    public let title: String
    public let items: [Item]

    public init(id: Date, title: String, items: [Item]) {
        self.id = id
        self.title = title
        self.items = items
    }
}

/// What the history offers on an item (§5.4).
public enum HistoryAction: Equatable, Sendable {
    /// Mark unread: puts the item back in the unread stream (`WriteOp.unread`).
    case markUnread
    /// Chat, to send a correction: an answered question cannot be unanswered.
    case chat
    /// `D-n undo` of a steward's decision (`WriteOp.undoDecision`), which goes once John has confirmed it
    /// (`History.undoConfirmation(_:)`). `steward` is the steward's name and `decision` its `D-n`.
    case undoDecision(steward: String, decision: String)
}

/// The read history (§5.4): the items that left the stream, grouped by day, the one line for the day so far, and what is
/// offered on each item.
///
/// The gateway decides what left the stream and why, in the item's `state` (C1.4) and `reason` (C1.5), and the history reads
/// both as they stand. An item with no `reason` has no day, so it is left out of the days, of the day's line and of Recently
/// Answered. A day is a day of the clock in the time zone given, counted in the Gregorian calendar whatever calendar the
/// device is set to.
public enum History {
    /// `answered`, `answered_text` and `answered_chat`: what John answered himself, in the app or from a notification
    /// (C1.5).
    private static let answeredCodes: Set<String> = ["answered", "answered_text", "answered_chat"]
    /// What resolved elsewhere or by itself: the question or the notice no longer needed John (C1.5).
    private static let elsewhereCodes: Set<String> = [
        "answered_on_discord", "answered_in_pane", "superseded", "question_gone", "session_ended", "resolved_in_session",
        "default_applied", "dropped", "cleared",
    ]
    /// What John set aside without answering: a read, a report of noise, or a chat closed for now (C1.5).
    private static let readCodes: Set<String> = ["marked_read", "noise", "done_for_now"]

    // MARK: The days

    /// The items grouped by the local day of their `reason.at`, the newest day first, each known by its start and titled
    /// `Today`, `Yesterday` or else its date as `Thursday 5 November` (`EEEE d MMMM`, en_US), with its items newest first.
    /// Items that left at the same moment come in the order of their ids, as the store lists the history
    /// (`InboxStore.historyItems(since:)`).
    ///
    /// `Yesterday` is the day before the one `now` is in, so a day of 23 or 25 hours, where the clocks change, is one day.
    public static func days(_ items: [Item], now: Date, timeZone: TimeZone) -> [HistoryDay] {
        let calendar = calendar(in: timeZone)
        let today = calendar.startOfDay(for: now)
        // One second before today began is the last second of yesterday, whatever length yesterday had.
        let yesterday = calendar.startOfDay(for: today.addingTimeInterval(-1))
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US")
        formatter.calendar = calendar
        formatter.timeZone = timeZone
        formatter.dateFormat = "EEEE d MMMM"

        // The items come newest first, so the items of one day follow one another.
        var groups: [(start: Date, items: [Item])] = []
        for (item, reason) in newestFirst(items) {
            let start = calendar.startOfDay(for: reason.at.date)
            if groups.last?.start == start {
                groups[groups.count - 1].items.append(item)
            } else {
                groups.append((start, [item]))
            }
        }
        return groups.map { group in
            let title = switch group.start {
            case today: "Today"
            case yesterday: "Yesterday"
            default: formatter.string(from: group.start)
            }
            return HistoryDay(id: group.start, title: title, items: group.items)
        }
    }

    // MARK: The day so far

    /// The history's first line, the day so far (§5.4): `Today: {handled} handled · {answered} answered (median {s} s) ·
    /// {elsewhere} elsewhere · {read} read`. It counts the items that left the stream today, the local day `now` is in, by
    /// their `reason.at`.
    ///
    /// - answered: reasons `answered`, `answered_text` and `answered_chat`;
    /// - elsewhere: `answered_on_discord`, `answered_in_pane`, `superseded`, `question_gone`, `session_ended`,
    ///   `resolved_in_session`, `default_applied`, `dropped` and `cleared`;
    /// - read: `marked_read`, `noise` and `done_for_now`;
    /// - handled: their sum, as the design's example reads it, 63 = 41 + 15 + 7 (ruling on Task 25's counts, Task 25b). An
    ///   item whose reason is in none of the three, such as `policy`, which the standing policy answered, a code of an item on
    ///   its way to an outcome (`not_sent_restart`, `uncertain`, `refused`, `not_applied`, `awaiting_confirmation`), or one a
    ///   later build adds, is listed in its day and counted in none.
    ///
    /// `answerDurationsMs` is the device's own log of what today's answers took (`TimingLog.todayAnswerDurationsMs`), and is
    /// not taken from `items`. Its median is shown in seconds with one decimal, a half rounding up, and an even count's median
    /// is the mean of its two middle values. With no durations ` (median … s)` is left out.
    public static func todayLine(_ items: [Item], answerDurationsMs: [Int], now: Date, timeZone: TimeZone) -> String {
        let calendar = calendar(in: timeZone)
        let today = calendar.startOfDay(for: now)
        var answered = 0, elsewhere = 0, read = 0
        for item in items {
            guard let reason = item.reason, calendar.startOfDay(for: reason.at.date) == today else { continue }
            if answeredCodes.contains(reason.code) {
                answered += 1
            } else if elsewhereCodes.contains(reason.code) {
                elsewhere += 1
            } else if readCodes.contains(reason.code) {
                read += 1
            }
        }
        return Lines.today(
            handled: answered + elsewhere + read, answered: answered, medianSeconds: medianSeconds(answerDurationsMs),
            elsewhere: elsewhere, read: read)
    }

    // MARK: What each item offers

    /// What the history offers on `item`, by its `state` (§5.4, C1.4):
    /// - `marked_read`, with reason `marked_read` or `noise`: Mark unread, which hera takes only for such an item;
    /// - `answered`: Chat, to send a correction, where the item's Chat opens a chat (`EscapeAction.chat(for:)` is `.openChat`
    ///   or `.ownChat`), as the stream's row offers it (M8; the ruling on M7), never a held Chat on a menu or a dialog that is
    ///   gone, and, when the answer led to a steward's decision (`answer.decision` and `asker.steward` are set), `D-n undo`, which
    ///   goes after `undoConfirmation(_:)`;
    /// - any other state: nothing. A `cleared` notice resolved itself (§8.3) and C1.4 gives it no way back to open, so Mark
    ///   unread would only fail with `Needs the pane for now.`; a state this build does not know is not guessed at.
    public static func actions(for item: Item) -> [HistoryAction] {
        switch item.state {
        case .markedRead:
            return [.markUnread]
        case .answered:
            let opensAChat = [.openChat, .ownChat].contains(EscapeAction.chat(for: item))
            var actions: [HistoryAction] = opensAChat ? [.chat] : []
            if let decision = item.answer?.decision, let steward = item.asker.steward {
                actions.append(.undoDecision(steward: steward, decision: decision))
            }
            return actions
        default:
            return []
        }
    }

    /// Recently Answered, the history's untimed alternative to the undo strip (§5.4): the items whose reason is `answered`,
    /// `answered_text` or `answered_chat`, newest first.
    public static func recentlyAnswered(_ items: [Item]) -> [Item] {
        newestFirst(items).filter { answeredCodes.contains($0.reason.code) }.map(\.item)
    }

    /// The question asked before `D-n undo` of a steward's decision goes (§5.4, C11.6): `Confirm: undo decision D-3.`
    public static func undoConfirmation(_ decision: String) -> String {
        Lines.confirmUndoDecision(decision)
    }

    // MARK: Helpers

    /// The Gregorian calendar in `timeZone`.
    private static func calendar(in timeZone: TimeZone) -> Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        return calendar
    }

    /// The items that have a `reason`, with it, newest `reason.at` first and then by id: the order of the store's
    /// `historyItems(since:)`.
    private static func newestFirst(_ items: [Item]) -> [(item: Item, reason: Reason)] {
        items.compactMap { item in item.reason.map { (item: item, reason: $0) } }
            .sorted { lhs, rhs in
                lhs.reason.at != rhs.reason.at ? lhs.reason.at > rhs.reason.at : lhs.item.id < rhs.item.id
            }
    }

    /// The median of `durationsMs` in seconds, with one decimal, `9.8`; `nil` when there are none.
    ///
    /// It works in whole milliseconds, so that a median exactly between two tenths, 9,850 ms, rounds up to `9.9` as it
    /// reads, whatever a binary fraction would give. The tenths are then a whole number, which `%.1f` only prints.
    private static func medianSeconds(_ durationsMs: [Int]) -> String? {
        guard !durationsMs.isEmpty else { return nil }
        let sorted = durationsMs.sorted(), middle = sorted.count / 2
        // Twice the median, so that the mean of an even count's two middle values stays a whole number.
        let twiceMedianMs = sorted.count.isMultiple(of: 2) ? sorted[middle - 1] + sorted[middle] : 2 * sorted[middle]
        // A tenth of a second is 100 ms, which is 200 in twice-median units. Adding half a tenth, 100, before the whole
        // division rounds a half up.
        let tenths = (twiceMedianMs + 100) / 200
        return String(format: "%.1f", Double(tenths) / 10)
    }
}
