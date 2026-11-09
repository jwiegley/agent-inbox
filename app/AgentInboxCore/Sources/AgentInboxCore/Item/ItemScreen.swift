import Foundation

/// The type size the item screen lays out for (§6.2). The view maps `DynamicTypeSize` at `.accessibility3` and above to
/// `accessibility3OrLarger`.
public enum TypeSize: Sendable {
    case standard
    case accessibility3OrLarger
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
    /// What happens if John does nothing (§4.6).
    public let defaultLine: String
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
        header: HeaderLine, question: String?, command: Command?, defaultLine: String, bar: AnswerBar,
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
    /// Task 25b); an item that left the stream or changed on screen reads so first (ruling on Task 25b's M-2, Task 30b). The
    /// answer flow's refusal of a second answer stays behind it. The bar's other rules are `AnswerBar.make`'s.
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
