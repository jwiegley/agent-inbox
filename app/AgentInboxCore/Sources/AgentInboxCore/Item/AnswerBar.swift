import Foundation

/// One option as a button: on the answer bar, in its "More options" sheet, and in the scrolling Options block (§6.2 to
/// §6.4). The key, the label and the detail are the option's own strings as the gateway sent them (C0.4), never trimmed,
/// normalized or re-wrapped; the view shows them with `Text(verbatim:)`.
public struct OptionButton: Equatable, Sendable {
    /// The router's number or the steward's letter, which the answer carries wherever the button stands (§6.2).
    public let key: String
    /// The option's label, or its key when the item gives it none.
    public let label: String
    /// The option's description: its first line on the bar and in the sheet (§6.3), the whole of it in the Options block
    /// (C1.2). `nil` when the option has none.
    public let detail: String?
    /// Filled, with a ★, and read as "recommended" (§6.2).
    public let recommended: Bool
    public let enabled: Bool
    /// The gateway's line under a disabled option (C11).
    public let disabledReason: String?

    public init(key: String, label: String, detail: String?, recommended: Bool, enabled: Bool, disabledReason: String?) {
        self.key = key
        self.label = label
        self.detail = detail
        self.recommended = recommended
        self.enabled = enabled
        self.disabledReason = disabledReason
    }
}

/// Reply, Chat or More: a way out of a form other than an option (§6.4, §6.9).
public struct EscapeButton: Equatable, Sendable {
    public let title: String
    public let enabled: Bool
    /// Why it is disabled; `nil` while it is enabled.
    public let reason: String?

    public init(title: String, enabled: Bool, reason: String?) {
        self.title = title
        self.enabled = enabled
        self.reason = reason
    }
}

/// How the bar lays out its option buttons (§6.2).
public enum PanelStyle: Equatable, Sendable {
    /// Two buttons, side by side.
    case sideBySide
    /// One, three or four buttons, stacked as two-line buttons.
    case stacked
    /// From AX3 on, whatever the count: stacked at full width, with the context behind a Context button.
    case fullWidth
}

/// What the pinned panel offers under the question (§6.4, §6.8): the item's answers, or the line that stands in their place.
public enum AnswerBar: Equatable, Sendable {
    /// A poll's or a yes/no's options, then its escapes. `moreSheet` lists every option when there are more than four and the
    /// bar shows four of them; `more` is a steward's More. `armed` is set for a risky or protected item, on which a key arms
    /// an answer and Return confirms it (§6.7).
    case options(
        buttons: [OptionButton], moreSheet: [OptionButton]?, reply: EscapeButton?, chat: EscapeButton?, more: EscapeButton?,
        style: PanelStyle, armed: Bool)
    /// A steward question whose steward has not read S2 and S3: its options disabled under `reason`, laid out in `style` as
    /// the options' bar would lay them out, with More, which answers nothing (§6.4, C1.2). The style travels with the case,
    /// so that the layout rule has one source (ruling on Task 33's bar, Task 35b).
    case stewardNotReady(reason: String, buttons: [OptionButton], more: EscapeButton?, style: PanelStyle)
    /// No answers: `Answer in the pane`, with `reason`, the Pane button and Not a question (§6.4).
    case needsPane(reason: String)
    /// A notice: Next, and Chat where the session can take one (§6.4).
    case notice(chat: EscapeButton?)
    /// An item still in the stream whose answer has settled where John must look, or that is being read again; or an item
    /// whose write is on its way, or whose answer waits in the outbox, by the device's own marks: the line stands in place
    /// of the answers.
    case settled(line: String)
    /// An item that left the stream while John read it: the line in place of the answers, with Next as the primary button
    /// (§6.8).
    case resolved(line: String)
    /// The item changed on screen: the panel reads `Changed · Show new version`, and the answers stay disabled until John
    /// takes the new version (§6.8).
    case changed
    /// A Positron item whose text is not fetched yet (C1.6): nothing can be answered from what the device holds.
    case loading
}

extension AnswerBar {
    /// The bar of `item`, by the first rule that applies (§6.4, §6.8, C1.2, CC-12). `displayedDigest` is the digest of the
    /// version the screen shows, `nil` before it shows one, and `local` the device's own marks.
    ///
    /// 0. Rule 7's first half, before every other (ruling on F26 and M11): an item the flow has a write on its way to, in
    ///    `local.sending`, is `.settled` on the line the flow carries for it, `local.sendingLines`: `Sending {key}` for an
    ///    answer, and the write's own line without its ` · Undo` for any other held write, whose Undo is the strip's. Without
    ///    a carried line, it reads `Sending {key}` with the key of the app's answer the item names while that answer is held or
    ///    on its way, else `Sending`. hera takes an item whose write is held out of the stream (C1.4), so this comes before
    ///    rule 1, which would read it resolved on a receipt's line whose ` · Undo` has no control.
    /// 1. Out of the stream: `.resolved`, on the gateway's reason, else on its receipt's line, with Next as the primary button
    ///    (§6.8), the device's marks or not.
    /// 2. A shown version whose digest is not the item's: `.changed`, the device's marks or not, so that John sees the new
    ///    version (§6.8; ruling on Task 25b's M-2, Task 30b).
    /// 3. An item the device cannot act on (`deviceCanAct`, the one source of these conditions for every path to an answer):
    ///    a value this build does not know needs the pane, with C11.1's `Answer in the pane.`; the gateway's `needs_pane` mark
    ///    needs it with the mark's line; a withheld item is `.loading`; and a digest the device cannot compute, a router card
    ///    without its row id or fingerprint, needs the pane with `Answer in the pane.` again.
    /// 4. `uncertain` or `not_applied`: `.settled`, on the gateway's reason, else on its receipt's line. Being re-read:
    ///    `.settled`, on `Changed in the pane: re-reading`.
    /// 5. A notice: `.notice`, with its Chat, enabled as rule 8 enables an options bar's.
    /// 6. A steward question whose options are all disabled: `.stewardNotReady`, under its first option's reason, in the
    ///    style its options would take.
    /// 7. Queued, in place of the answers the item would otherwise offer (rulings on Task 21's screen, Task 25b, and on Task
    ///    25b's M-2, Task 30b): one in `local.queued` is `.settled` on `Queued: sends when hera answers`, and one whose answer
    ///    waits under `Not sent ({n}) · Review` on its line there, `local.reviewLines` (M12). The row offers no answer, and a
    ///    second answer would be refused.
    /// 8. Otherwise `.options`. Past four options the buttons are the first three, then the first recommended option when it
    ///    is not among them, else the fourth, and the sheet lists them all (UX-17). A risky or protected yes/no puts its
    ///    refusing option, the one whose label begins with the word `no` or `cancel` in any case, first, its key unchanged.
    ///    Reply is `Reply (letter, condition)` for a steward's condition, Chat is `Chat (No, then chat)` for that `via`, and a
    ///    steward question has More. Reply is enabled exactly when `EscapeAction.reply(for:)` gives it an action: a
    ///    steward's condition or the router's free text (C1.2). Chat is enabled exactly when `EscapeAction.chat(for:)` gives
    ///    it one: the conductor or a discussion, Chat about this or No, then chat (C1.2, C3.3). More is enabled only when the
    ///    gateway enables it and its `via` is the conductor. An enabled escape the app does not carry out, a `via` the
    ///    contracts list for it or none, shows disabled with `Needs the pane for now`; a disabled one keeps the gateway's
    ///    reason. A `via` outside the escape's own list is a value this build does not know, which rule 3 has sent to the pane
    ///    (ruling on Task 21's `via`, Task 25b).
    static func make(item: Item, displayedDigest: String?, size: TypeSize, local: LocalState) -> AnswerBar {
        if local.sending.contains(item.id) {
            return .settled(line: local.sendingLines[item.id] ?? Lines.sending(key: appAnswerOnItsWay(of: item)?.choice))
        }
        if item.stream == nil {
            return .resolved(line: item.reason?.text ?? item.answer?.receipt.text ?? "")
        }
        if let displayedDigest, displayedDigest != item.displayDigest {
            return .changed
        }
        guard item.deviceCanAct else {
            if item.hasUnknownValues { return .needsPane(reason: Lines.answerInThePane) }
            if let reason = item.marks.needsPane { return .needsPane(reason: reason) }
            if item.withheld { return .loading }
            return .needsPane(reason: Lines.answerInThePane)
        }
        if item.state == .uncertain || item.state == .notApplied {
            return .settled(line: item.reason?.text ?? item.answer?.receipt.text ?? "")
        }
        if item.marks.rereading {
            return .settled(line: Lines.changedInThePane)
        }
        if item.kind == .notice {
            return .notice(chat: item.escapes.chat.map { chatButton($0, on: item) })
        }

        let options = item.options ?? []
        let isSteward = item.source == .steward
        let more = isSteward ? item.escapes.more.map(moreButton) : nil
        let buttons = barButtons(options, refusingFirst: item.kind == .yesno && item.isRiskyOrProtected)
        if isSteward, let first = options.first, options.allSatisfy({ !$0.enabled }) {
            return .stewardNotReady(
                reason: first.disabledReason ?? Lines.answerInThePane, buttons: buttons, more: more,
                style: style(of: buttons, size: size))
        }
        if local.queued.contains(item.id) {
            return .settled(line: local.reviewLines[item.id] ?? Lines.queued)
        }
        return .options(
            buttons: buttons,
            moreSheet: options.count > 4 ? options.map(barButton) : nil,
            reply: item.escapes.reply.map { replyButton($0, on: item) },
            chat: item.escapes.chat.map { chatButton($0, on: item) },
            more: more,
            style: style(of: buttons, size: size),
            armed: item.isRiskyOrProtected)
    }

    /// The line above this bar's options for `item` while hera cannot be reached, `connection` offline (M39): C11.7's
    /// `Offline: sends within 10 min of reconnecting` for an answer that may wait in the outbox, routine and not a Positron
    /// item's, and C11.1's `risky_outbox` line for any other, which the flow refuses offline (§9.5, §13.13). `nil` for a bar
    /// that offers no options, and while hera is heard or the connection is not known.
    public func offlineLine(of item: Item, connection: ConnectionState?) -> String? {
        guard case .offline? = connection, case .options = self else { return nil }
        return item.risk.level == .routine && !item.positron ? Lines.offlineSends : Lines.riskyOutbox
    }

    /// The option buttons the panel shows on an options bar (§6.2, §6.4, §6.7): the bar's, and with them the option a key has
    /// armed, `armedKey`, when only the sheet of every option lists it, in its place in the producer's order. A digit arms an
    /// option past the four the bar shows as it arms one of them (`KeyMap.option(for:on:)`), and the panel shows the option
    /// Return would answer. Every other bar has none.
    public func optionButtons(armedKey: String?) -> [OptionButton] {
        guard case .options(let buttons, let sheet, _, _, _, _, _) = self else { return [] }
        guard let armedKey, !buttons.contains(where: { $0.key == armedKey }), let sheet,
              let place = sheet.firstIndex(where: { $0.key == armedKey })
        else { return buttons }
        // The bar's buttons stand in the sheet's order, the producer's: the armed option goes after those before it there.
        let before = buttons.filter { shown in (sheet.firstIndex { $0.key == shown.key } ?? place) < place }.count
        return Array(buttons.prefix(before)) + [sheet[place]] + buttons.dropFirst(before)
    }

    /// How `buttons` are laid out at the text size `size` (§6.2): from AX3 up stacked at full width, else two side by side and
    /// any other number stacked.
    private static func style(of buttons: [OptionButton], size: TypeSize) -> PanelStyle {
        size == .accessibility3OrLarger ? .fullWidth : (buttons.count == 2 ? .sideBySide : .stacked)
    }

    /// The item's answer when it is the app's and has not settled, held or on its way to the owner (C1.2): the answer the
    /// device's `sending` mark stands for once a sync shows it. An answer that has settled, or one from elsewhere, is not.
    private static func appAnswerOnItsWay(of item: Item) -> Answer? {
        guard let answer = item.answer, answer.by == .app, answer.receipt.state == .held || answer.receipt.state == .sending
        else { return nil }
        return answer
    }

    /// The options the bar shows, in the producer's order (§6.2) but for two rules: past four, the first three, then the first
    /// recommended option when it is not among them, else the fourth (§6.4, UX-17); and with `refusingFirst`, which a risky
    /// or protected yes/no sets, the refusing option goes first (§6.4).
    private static func barButtons(_ options: [ItemOption], refusingFirst: Bool) -> [OptionButton] {
        var shown = options
        if options.count > 4 {
            let recommended = options.firstIndex(where: \.recommended)
            let fourth = recommended.flatMap { $0 >= 3 ? options[$0] : nil } ?? options[3]
            shown = Array(options.prefix(3)) + [fourth]
        }
        if refusingFirst, let refusing = shown.firstIndex(where: isRefusing) {
            shown.insert(shown.remove(at: refusing), at: 0)
        }
        return shown.map(barButton)
    }

    /// Whether `option` refuses: its label begins with the word `no` or `cancel`, in any case. `\b` is the usual boundary
    /// between a word character and any other, so `No, then chat` and `Cancel` refuse, and `Nope` and `Cancelled` do not.
    /// The key map's `n` picks the same option (`KeyMap.option(for:on:)`).
    static func isRefusing(_ option: ItemOption) -> Bool {
        guard let label = option.label else { return false }
        return label.firstMatch(of: #/^(no|cancel)\b/#.ignoresCase().wordBoundaryKind(.simple)) != nil
    }

    /// `option` as the bar and its sheet show it: its description cut to the first line (§6.3).
    private static func barButton(_ option: ItemOption) -> OptionButton {
        OptionButton(option, detail: option.description.map(firstLine))
    }

    /// `text` up to its first line break, any of Unicode's, the break left out. The bytes before it are kept as they are.
    private static func firstLine(_ text: String) -> String {
        guard let end = text.firstIndex(where: \.isNewline) else { return text }
        return String(text[..<end])
    }

    /// `item`'s Reply, `escape`: enabled exactly when `EscapeAction.reply(for:)` gives it an action.
    private static func replyButton(_ escape: Escape, on item: Item) -> EscapeButton {
        let title = escape.via == .stewardCondition ? Lines.replyWithCondition : Lines.reply
        return button(escape, title: title, carried: EscapeAction.reply(for: item) != .none)
    }

    /// `item`'s Chat, `escape`: enabled exactly when `EscapeAction.chat(for:)` gives it an action.
    private static func chatButton(_ escape: Escape, on item: Item) -> EscapeButton {
        button(
            escape, title: escape.via == .noThenChat ? Lines.chatAfterNo : Lines.chatAction,
            carried: EscapeAction.chat(for: item) != .none)
    }

    private static func moreButton(_ escape: Escape) -> EscapeButton {
        button(escape, title: Lines.more, carried: escape.via == .conductor)
    }

    /// `escape` as a button titled `title`: enabled only when the gateway enables it and the app `carried` it out; an enabled
    /// one the app does not carry out reads `Needs the pane for now`, and a disabled one the gateway's reason.
    private static func button(_ escape: Escape, title: String, carried: Bool) -> EscapeButton {
        guard escape.enabled else { return EscapeButton(title: title, enabled: false, reason: escape.reason) }
        guard carried else { return EscapeButton(title: title, enabled: false, reason: Lines.needsThePaneForNow) }
        return EscapeButton(title: title, enabled: true, reason: nil)
    }
}

extension OptionButton {
    /// `option` as a button that shows `detail`. An option without a label shows its key.
    init(_ option: ItemOption, detail: String?) {
        self.init(
            key: option.key, label: option.label ?? option.key, detail: detail, recommended: option.recommended,
            enabled: option.enabled, disabledReason: option.disabledReason)
    }
}

extension Item {
    /// `true` for a risky or a protected item, which is answered only by a deliberate tap on the item screen (§6.7).
    fileprivate var isRiskyOrProtected: Bool {
        risk.level == .risky || risk.level == .protected
    }
}

extension AnswerBar {
    /// Whether the panel offers its Context button, which opens the context in a sheet (§6.2): from AX3 up, where the bar is
    /// laid out at full width and the panel may cover the context; and whenever the window is short, `compactHeight`, as an
    /// iPhone's is in landscape, where a panel of a few options leaves the context almost no room (M58). Only an options bar
    /// offers it.
    public func offersContext(compactHeight: Bool) -> Bool {
        guard case .options(_, _, _, _, _, let style, _) = self else { return false }
        return style == .fullWidth || compactHeight
    }
    /// Whether the pinned panel keeps the bar under its scrolling region, never in it: a bar that offers Next, one
    /// whose answer has settled, one whose question has left the stream, and a notice's.
    ///
    /// A panel offered less height than it wants, from AX3 up or as one of several over a chat's composer with the
    /// keyboard up, scrolls what does not fit (§6.2). A Next inside that region is cut at its edge, as two answered
    /// bars' were in a chat (the ruling on surprise 3 of the second run on the development gateway: a Next on a pinned
    /// panel is drawn whole wherever it is drawn). Such a bar is a line and one row of buttons, so the panel gives it
    /// its own height first, and the question and the command over it take what is left and scroll there. Every other
    /// bar scrolls with the panel, as a bar of options does when it is taller than the screen.
    public var standsUnderTheScroll: Bool {
        switch self {
        case .settled, .resolved, .notice: true
        case .options, .stewardNotReady, .needsPane, .changed, .loading: false
        }
    }
}
