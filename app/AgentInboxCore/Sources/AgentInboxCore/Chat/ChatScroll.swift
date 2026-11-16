import Foundation

/// Where a chat's list stands as John reads it, and what brings its end into sight (§7.2).
///
/// The list runs under the chat's pinned bottom, the pinned questions and the composer's panel, and ends above it: the
/// part of it that shows is what lies over that bottom, and it grows and shrinks as the keyboard, the pinned panels and the
/// composer do. A list that stands at its end keeps its newest message in sight through all of that: when a message joins,
/// a message's delivery line changes, the keyboard comes up or goes, a question is pinned or a panel collapses, the list is
/// brought to its end again. A list John has scrolled back to read is left where he reads, whatever joins.
///
/// The list goes to its end, from wherever it stood, when the chat opens with nothing unread, and at John's own acts: the
/// composer takes the focus, he sends a message, takes a chip or taps Send again (`johnActed()`). A chat with an unread
/// agent message opens at the first of them (UX-9), and stands at its end only where that leaves it there.
///
/// The screen keeps one of these while it shows the chat, tells it what happens, and makes the moves it answers with; it
/// decides nothing of this itself.
public struct ChatScroll: Equatable, Sendable {
    /// One measure of the list, as its screen takes it at each change.
    public struct Measure: Equatable, Sendable {
        /// How many entries the list holds.
        public var listed: Int
        /// The height of all the list draws.
        public var contentHeight: Double
        /// The height of the list that shows, over the pinned bottom and under the bars.
        public var visibleHeight: Double
        /// How far the list is scrolled: from the top of what it draws to the top of what shows.
        public var offset: Double

        public init(listed: Int, contentHeight: Double, visibleHeight: Double, offset: Double) {
            self.listed = listed
            self.contentHeight = contentHeight
            self.visibleHeight = visibleHeight
            self.offset = offset
        }

        /// Within this many points of its end a list stands at it.
        public static let slack: Double = 8

        /// The offset at which the end of what the list draws is at the lower edge of what shows; 0 for a list that shows
        /// whole.
        var endOffset: Double {
            max(0, contentHeight - visibleHeight)
        }

        /// Whether the list stands at its end: its newest entry in sight over the pinned bottom, within `slack`. A list that
        /// shows whole does, and so does one pulled past its end. A list that holds no entry stands nowhere, so that the
        /// entries drawn into it are not taken to their end before the opening says where reading resumes.
        public var standsAtEnd: Bool {
            listed > 0 && offset >= endOffset - Self.slack
        }

        /// Whether the list is left past its end, a gap under its newest entry, as when what shows grew under it.
        var isPastEnd: Bool {
            offset > endOffset + Self.slack
        }
    }

    /// A move of the list the screen makes.
    public enum Move: Equatable, Sendable {
        /// To the message of this `message_id`, its top at the top of what shows.
        case message(String)
        /// To the list's end, the end of what it draws at the lower edge of what shows.
        case end
        /// To keep the message of this `message_id` in sight, by the least scroll that shows it whole: none while it
        /// shows whole, as it does when the move is made (`johnStopped(byTouch:whollyInSight:)`).
        case inSight(String)
    }

    /// Whether the list stands at its end, by John's last act or the last measure, so that it is kept there. A move to the
    /// end that is still under way leaves it `true`.
    public private(set) var standsAtEnd = false

    public init() {}

    /// The chat opened, or its screen shows again: the list goes to where reading resumes, the first agent message John has
    /// not seen, `firstUnread`, else its end (§7.2, UX-9).
    public mutating func opened(firstUnread: String?) -> Move {
        standsAtEnd = firstUnread == nil
        return firstUnread.map(Move.message) ?? .end
    }

    /// John took the composer's focus, sent a message, took a chip or tapped Send again: the list goes to its end, from
    /// wherever he read, and stands there.
    public mutating func johnActed() -> Move {
        standsAtEnd = true
        return .end
    }

    /// John's own scroll came to rest at `measure`: `byTouch` when a finger moved the list, and `whollyInSight` the
    /// messages that then show whole, top first. Answers the move that holds the list where he left it, `nil` where none
    /// is owed.
    ///
    /// The screen's last move, to a message or to the end, stands as the list's place, which the system puts back when
    /// what the list draws changes, until John scrolls. A finger's scroll lets go of it, and nothing is owed. A scroll
    /// with no finger does not, as the wheel of a Mac's pointer: the next change in the list, the press of a button in
    /// it among them, took the list back to the earlier move's place, and the press reached nothing (a chat opened at an
    /// unread message and read on by the wheel, then Send again: seen on hera under macOS 27.2). So the place he left it
    /// at takes the earlier move's stead: the end, where the list stands there, else a message that shows whole, kept in
    /// sight, which moves nothing now and little after. Where none shows whole, one taller than what shows filling it,
    /// there is none to hold the list by and none is owed: the earlier move still stands.
    ///
    /// Such a scroll's step can reach the list before the system names the scroll his, so that `measured` took it for the
    /// screen's own move and left the list standing where it stood before: one step of the wheel back from the end, and
    /// the list was held at its end again. So where the list stands after a scroll with no finger is this rest's own
    /// `measure`.
    public mutating func johnStopped(byTouch: Bool, at measure: Measure, whollyInSight: [String]) -> Move? {
        guard !byTouch else { return nil }
        standsAtEnd = measure.standsAtEnd
        if standsAtEnd { return .end }
        return whollyInSight.first.map(Move.inSight)
    }

    /// The list's measure changed from `old` to `new`; `johnScrolls` while his finger moves the list or it still coasts
    /// from it. Answers the move that keeps a list at its end there, `nil` where none is owed.
    ///
    /// While John scrolls, the list stands where its measure says and nothing else moves it. Otherwise a change of the
    /// offset alone is the screen's own move, or the list settling: one that reaches the end leaves the list standing
    /// there, and one that does not, as a move still under way, changes nothing. A change of what the list draws or of how
    /// much of it shows is followed where the list stood at its end before it: it is brought to its end again when the
    /// change left it short of it or past it.
    ///
    /// The list stood at its end by what is kept here; or, when it kept its offset through the change, by `old`: a chat
    /// that shows whole opens at an unread message without moving, so that nothing is measured after its opening. Entries
    /// drawn where there were none, and a list that moved as its entries changed, are the opening's own move to that
    /// message, which is left as it is.
    public mutating func measured(from old: Measure, to new: Measure, johnScrolls: Bool) -> Move? {
        if johnScrolls {
            standsAtEnd = new.standsAtEnd
            return nil
        }
        let laidOut = new.listed != old.listed || new.contentHeight != old.contentHeight
            || new.visibleHeight != old.visibleHeight
        guard laidOut else {
            if new.standsAtEnd { standsAtEnd = true }
            return nil
        }
        let stood = standsAtEnd || (old.standsAtEnd && old.offset == new.offset)
        guard stood else {
            standsAtEnd = new.standsAtEnd
            return nil
        }
        standsAtEnd = true
        return new.standsAtEnd && !new.isPastEnd ? nil : .end
    }
}
