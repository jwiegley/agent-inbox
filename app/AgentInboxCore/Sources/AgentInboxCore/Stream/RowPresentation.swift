import Foundation

/// A mark a row carries beyond its title and ask (§5.2, C1.2). Each is a few words, never a colour alone, so it survives
/// grey-scale and VoiceOver; the row's `!` and its dimming are not marks.
public enum RowMark: Equatable, Sendable {
    /// When the asker acts alone: its own `17:00Z` cell, else the deadline as `HH:mm`.
    case deadline(String)
    case timeSensitive
    /// An answer that may not have landed (state `uncertain`).
    case check
    /// A default won before John's answer (state `not_applied`).
    case notApplied
    /// A steward's 4-hour re-page.
    case stillOpen
    /// The question was read again at this `HH:mm` (UX-15).
    case reread(String)
    /// An answer waiting in the outbox (§9.5), the device's own mark.
    case queued
    /// The item cannot be answered here: its `marks.needsPane` is set, or it holds a value this build does not know.
    case needsPane

    /// The words the row shows and VoiceOver reads.
    public var text: String {
        switch self {
        case .deadline(let when): "⏲ \(when)"
        case .timeSensitive: "time-sensitive"
        case .check: "Check"
        case .notApplied: "Not applied"
        case .stillOpen: "still open 4h"
        case .reread(let time): "re-read \(time)"
        case .queued: "queued"
        case .needsPane: "needs the pane"
        }
    }
}

/// What a stream row shows of an item (§5.2), and what VoiceOver reads for it (§15).
///
/// It takes the item as it stands. For a Positron item that is the copy held in memory when there is one, else the stored
/// snapshot, whose text set is withheld (C1.6): the row then reads `POLL · Positron item · hera · 12m`.
public struct RowPresentation: Equatable, Sendable {
    /// The kind's tag: `POLL`, `YES/NO`, `CHAT`, `NOTICE`, and a kind this build does not know, uppercased.
    public let kindLabel: String
    /// The `!` beside the kind: the item's `risk.level` is not routine, a level this build does not know included.
    public let bang: Bool
    /// The asker's title as the gateway sent it; `Positron item` while the text is withheld; `gateway` for the gateway's own
    /// notices, which have none (C1.2).
    public let title: String
    public let host: String
    /// `now`, `11m`, `3h` or `2d`.
    public let age: String
    /// What the row says under its title: the ask; for a risky or protected item that has one, the command, whole, so a
    /// view that cuts the tail keeps its start. `nil` while the text is withheld, and for a chat with no open question.
    public let line: String?
    public let marks: [RowMark]
    /// Why the row is dimmed, in the words it shows: `waiting on agent`, or `Changed in the pane: re-reading`.
    public let dimmed: String?
    /// `true` until John opens the item (§5.2).
    public let unopened: Bool
    public let accessibilityLabel: String

    public init(
        kindLabel: String, bang: Bool, title: String, host: String, age: String, line: String?, marks: [RowMark],
        dimmed: String?, unopened: Bool, accessibilityLabel: String
    ) {
        self.kindLabel = kindLabel
        self.bang = bang
        self.title = title
        self.host = host
        self.age = age
        self.line = line
        self.marks = marks
        self.dimmed = dimmed
        self.unopened = unopened
        self.accessibilityLabel = accessibilityLabel
    }

    /// The navigation title of `item`'s screen, its pager's or its chat's, in the main window and in a chat's own: the row's
    /// title, but `Positron item` for any Positron item, its text fetched or not, since iPadOS hands a scene's navigation
    /// title to the system, to App Exposé, the window switcher and the Window menu, which C1.6 never lets Positron text reach
    /// (F3). The asker shows in the screen's content instead.
    public static func navigationTitle(of item: Item) -> String {
        item.positron ? Lines.positronItem : (item.asker.title ?? "gateway")
    }

    /// The row of `item` as of `now`. `timeZone` is the zone of the clock times it shows.
    ///
    /// `accessibilityLabel` is `{kind}, {blocking, }{risky, |protected, }{title}, on {host}, {age}. {line}`, then each mark's
    /// words after `. `, as in `Poll, blocking, ares-pipeline, on hera, 11 minutes ago. Write the migration for file (2) only,
    /// or both?`.
    public static func make(item: Item, local: LocalState, now: Date, timeZone: TimeZone) -> RowPresentation {
        // `Positron item` only for a Positron item whose text is withheld: a personal item retention cut keeps its title (F18).
        let title = item.withheld && item.positron ? Lines.positronItem : (item.asker.title ?? "gateway")
        let line: String?
        if item.withheld {
            line = nil
        } else if item.risk.level != .routine, let command = item.command {
            line = command.text
        } else {
            line = item.ask
        }
        let marks = makeMarks(for: item, queued: local.queued.contains(item.id), timeZone: timeZone)

        var spoken = "\(item.kind.spokenWord), "
        if item.blocking.value { spoken += "blocking, " }
        if item.risk.level == .risky {
            spoken += "risky, "
        } else if item.risk.level == .protected {
            spoken += "protected, "
        }
        spoken += "\(title), on \(item.asker.host), \(Ages.spoken(since: item.since, now: now))"
        if let line { spoken += ". \(line)" }
        for mark in marks { spoken += ". \(mark.text)" }

        let dimmed: String?
        if item.chat?.turn == .agent {
            dimmed = "waiting on agent"
        } else if item.marks.rereading {
            dimmed = Lines.changedInThePane
        } else {
            dimmed = nil
        }

        return RowPresentation(
            kindLabel: item.kind.rowLabel, bang: item.risk.level != .routine, title: title, host: item.asker.host,
            age: Ages.short(since: item.since, now: now), line: line, marks: marks, dimmed: dimmed,
            unopened: !local.opened.contains(item.id), accessibilityLabel: spoken)
    }

    /// The marks in the order the row lists them (§5.2): the deadline, `time-sensitive`, `Check` or `Not applied`, `still open
    /// 4h`, `re-read`, `queued`, and `needs the pane`, which an item that holds a value this build does not know shows too.
    private static func makeMarks(for item: Item, queued: Bool, timeZone: TimeZone) -> [RowMark] {
        var marks: [RowMark] = []
        if let when = item.defaultAction?.byText ?? item.deadline.map({ Lines.hm($0.date, timeZone) }) {
            marks.append(.deadline(when))
        }
        if item.timeSensitive.value { marks.append(.timeSensitive) }
        if item.state == .uncertain { marks.append(.check) }
        if item.state == .notApplied { marks.append(.notApplied) }
        if item.marks.stillOpen { marks.append(.stillOpen) }
        if let readAt = item.marks.rereadAt { marks.append(.reread(Lines.hm(readAt.date, timeZone))) }
        if queued { marks.append(.queued) }
        if item.marks.needsPane != nil || item.hasUnknownValues { marks.append(.needsPane) }
        return marks
    }
}

extension ItemKind {
    /// The row's tag (§5.2). `StreamFilter.label` spells the same four words for the filter bar.
    fileprivate var rowLabel: String {
        switch self {
        case .poll: "POLL"
        case .yesno: "YES/NO"
        case .chat: "CHAT"
        case .notice: "NOTICE"
        default: rawValue.uppercased()
        }
    }

    /// The kind as VoiceOver says it; a kind this build does not know, as the gateway wrote it.
    fileprivate var spokenWord: String {
        switch self {
        case .poll: "Poll"
        case .yesno: "Yes or no"
        case .chat: "Chat"
        case .notice: "Notice"
        default: rawValue
        }
    }
}
