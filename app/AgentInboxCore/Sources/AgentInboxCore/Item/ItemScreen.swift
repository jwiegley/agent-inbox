import Foundation

/// The type size the item screen lays out for (§6.2). The view maps `DynamicTypeSize` at `.accessibility3` and above to
/// `accessibility3OrLarger`.
public enum TypeSize: Sendable {
    case standard
    case accessibility3OrLarger
}

/// What a chat's pinned panel keeps of its screen while John writes and the panel collapses to make room for the messages
/// (ruling on Task 34's composing, Task 35b, amended by F4): the command, whole with its clipped line and warning, whenever
/// the screen has one, since §6.7's one guard for a risky or protected item is its action shown whole beside a deliberate
/// tap; and the question whole for a bar that arms, a risky or protected item's. Anything else keeps its question's line.
public struct CollapsedPanel: Equatable, Sendable {
    /// The command kept on the collapsed panel, `nil` for a screen without one.
    public let command: Command?
    /// Whether the question is kept whole, rather than cut to its line.
    public let wholeQuestion: Bool

    public init(command: Command?, wholeQuestion: Bool) {
        self.command = command
        self.wholeQuestion = wholeQuestion
    }

    /// What `screen`'s panel keeps collapsed, with `bar` the bar it shows, the screen's own unless it shows a version the
    /// item has changed from (§6.8).
    public static func of(_ screen: ItemScreen, bar: AnswerBar) -> CollapsedPanel {
        let arms = if case .options(_, _, _, _, _, _, true) = bar { true } else { false }
        return CollapsedPanel(command: screen.command, wholeQuestion: arms)
    }
}

/// The item screen of a poll, a yes/no item or a notice (§6): what scrolls, what is pinned, and the answer bar. A chat opens
/// the chat screen instead (§7).
///
/// Every string from the item is as the gateway sent it (C0.4): the question, the command, the labels and the descriptions
/// are never trimmed, normalized or re-wrapped, and the view shows them with `Text(verbatim:)`. Only the bar's buttons cut a
/// description, to its first line (§6.3).
public struct ItemScreen: Equatable, Sendable {
    /// The lines that head the scrolling text (§6.2).
    public let header: HeaderLine
    /// The question, shown whole in bold at the top of the pinned panel (§6.2): the item's `ask` as it stands, `nil` when
    /// withheld. A notice's is its text.
    public let question: String?
    /// A permission dialog's command, shown whole under the question (§6.1, §6.7).
    public let command: Command?
    /// What happens if John does nothing (§4.6); `nil` for a withheld item with no deadline, whose default is withheld (M43).
    public let defaultLine: String?
    /// The answers, or the line in their place.
    public let bar: AnswerBar
    /// The scrolling Options block: every option in the producer's order, each with its whole description (C1.2, §6.2).
    public let optionsBlock: [OptionButton]
    /// Everything else the asker wrote, shown as `contextFormat` says (C0.4, C1.1); `nil` in every form but a fetch of the one
    /// item.
    public let context: String?
    public let contextFormat: ContextFormat?
    /// A multi-question form's step, `1 of 3` (§6.11); `nil` for an item that is no form.
    public let step: String?

    public init(
        header: HeaderLine, question: String?, command: Command?, defaultLine: String?, bar: AnswerBar,
        optionsBlock: [OptionButton], context: String?, contextFormat: ContextFormat?, step: String?
    ) {
        self.header = header
        self.question = question
        self.command = command
        self.defaultLine = defaultLine
        self.bar = bar
        self.optionsBlock = optionsBlock
        self.context = context
        self.contextFormat = contextFormat
        self.step = step
    }

    /// The screen of `item` as of `now`, laid out for `size`. `timeZone` is the zone of the clock times in the header and the
    /// default line.
    ///
    /// `displayedDigest` is the digest of the version the screen shows, `nil` before it shows one. While the item's own
    /// `displayDigest` differs, the bar is `.changed` until John takes the new version (§6.8). `local` is the device's own
    /// marks: an item whose answer, or other write, is on its way, or whose answer waits in the outbox, offers no answer,
    /// as its row does not, and the bar says where it is in place of the answers it would offer (ruling on Task 21's screen,
    /// Task 25b); an item with a write on its way reads so before every other rule, and a queued item that left the stream or
    /// changed on screen reads that first (rulings on Task 25b's M-2, Task 30b, and on F26 and M11). The answer flow's refusal
    /// of a second answer stays behind it. The bar's other rules are `AnswerBar.make`'s.
    public static func make(
        item: Item, displayedDigest: String?, now: Date, timeZone: TimeZone, size: TypeSize, local: LocalState = LocalState()
    ) -> ItemScreen {
        ItemScreen(
            header: HeaderLines.make(item: item, now: now, timeZone: timeZone),
            question: item.ask,
            command: item.command,
            defaultLine: DefaultLine.make(item: item, now: now, timeZone: timeZone),
            bar: AnswerBar.make(item: item, displayedDigest: displayedDigest, size: size, local: local),
            optionsBlock: (item.options ?? []).map { OptionButton($0, detail: $0.description) },
            context: item.context,
            contextFormat: item.contextFormat,
            step: item.form.map { Lines.formStep($0.step, of: $0.steps) })
    }
}

/// What a screen shows of an item while it shows a version of it, the one John read (§6.8, UX-15): the item screen, and a
/// question pinned in a chat, which shows "exactly as on the item screen" (§7.2). The screen notes the versions it shows in
/// `ItemCopies` (`show(_:)`, `version(of:)`, `takeNewVersion(_:)`).
///
/// While the version shown has the item's display digest, or before one is shown, the screen is the item's own, a newer
/// copy's context and marks included. Once the item has changed from it, the version's text stays still, the question and
/// the default line John read, under the bar of the item as it now stands: `Changed · Show new version` until he takes the
/// new one, or the line the item resolved on once it left the stream (`AnswerBar.make`, rules 1 and 2).
public struct ShownScreen: Equatable, Sendable {
    /// The version whose text shows: the one John read while the item has changed from it, else the item.
    public let item: Item
    /// What shows of that version: its header, question, command, default line, options and context. Its own bar does not
    /// show; `bar` does.
    public let content: ItemScreen
    /// The bar of the item as it now stands.
    public let bar: AnswerBar
    /// The line above the bar's options while hera cannot be reached (M39; `AnswerBar.offlineLine(of:connection:)`), `nil`
    /// otherwise.
    public let offlineLine: String?

    /// The screen of `item` while the screen shows `version`, `nil` before it shows one, laid out as `ItemScreen.make` lays
    /// it out for `now`, `timeZone`, `size` and the device's own marks, `local`. `connection` is the app's, `nil` for none
    /// known, which shows no offline line.
    public static func make(
        item: Item, version: Item?, now: Date, timeZone: TimeZone, size: TypeSize, local: LocalState = LocalState(),
        connection: ConnectionState? = nil
    ) -> ShownScreen {
        func screen(_ item: Item, displayed: String?) -> ItemScreen {
            ItemScreen.make(item: item, displayedDigest: displayed, now: now, timeZone: timeZone, size: size, local: local)
        }
        let current = screen(item, displayed: version?.displayDigest)
        let offline = current.bar.offlineLine(of: item, connection: connection)
        guard let version, version.displayDigest != item.displayDigest else {
            return ShownScreen(item: item, content: current, bar: current.bar, offlineLine: offline)
        }
        return ShownScreen(item: version, content: screen(version, displayed: nil), bar: current.bar, offlineLine: offline)
    }
}
