import AgentInboxCore
import SwiftUI

/// What the answer bar's buttons do. The item screen's pager gives them (§6.4 to §6.10); a chat screen that pins an answer bar
/// can give its own (§7.2).
struct AnswerBarActions {
    /// Answers with the option.
    var answer: @MainActor (_ option: OptionButton) -> Void = { _ in }
    /// Reply, which on a steward question opens the sheet of a letter and its condition (§6.4).
    var reply: @MainActor () -> Void = {}
    var chat: @MainActor () -> Void = {}
    /// A steward question's More (§6.4).
    var more: @MainActor () -> Void = {}
    /// Opens the session's pane; `nil` leaves the Pane button disabled.
    var pane: (@MainActor () -> Void)?
    var notAQuestion: @MainActor () -> Void = {}
    /// Next on a bar whose answers have settled or whose item has left the stream (§6.8); `nil` where nothing follows
    /// the panel, as on a session's or a steward's detail, and on the collapsed panel of a question that has left the
    /// stream in a chat, whose bar then shows its line alone (`DetailPanels.next(on:onDetail:leftTheStream:collapsed:)`).
    var next: (@MainActor () -> Void)?
    /// A notice's Next, which marks it read before the pass goes on (§8.3).
    var noticeNext: @MainActor () -> Void = {}
    /// Takes the version the item changed to (§6.8).
    var showNewVersion: @MainActor () -> Void = {}
    /// Opens the context, which from AX3 up, or in a short window, the pinned panel may cover (§6.2, M58); `nil` where the
    /// screen has no context to open, as a chat's pinned questions have none.
    var context: (@MainActor () -> Void)?
}

/// The answer bar (§6.2 to §6.4, §6.8, §8.3): each `AnswerBar` case as the design draws it. Options keep the producer's order,
/// two side by side, more stacked as two-line buttons, and from AX3 up stacked at full width, in rounded rectangles rather than
/// capsules, with a Context button, which a short window, an iPhone's in landscape, also offers
/// (`AnswerBar.offersContext(compactHeight:)`); each is identified `option-<key>`, the recommended one filled with a ★ and read
/// as recommended, a disabled one with the gateway's reason under it. Past four, `More options` opens the sheet of every
/// option. Then More, Reply and Chat, each disabled with its reason where the bar disables it. Every word from the gateway
/// shows as it was sent (C0.4).
///
/// Whether the sheet of every option is open is held by the view that sets the bar in its panel, with the sheet itself
/// (`allOptionsSheet(for:isPresented:answer:)`), above anything that draws the bar more than once, as a panel's `ViewThatFits`
/// does, so that a change between those drawings leaves the sheet as it is (ruling on Task 33's sheet, Task 35b).
struct AnswerBarView: View {
    @Environment(\.verticalSizeClass) private var verticalSizeClass
    let bar: AnswerBar
    let actions: AnswerBarActions
    @Binding var showingAllOptions: Bool
    /// The answer a key has armed on a risky or protected item (§6.7, §11): its option is filled in place of the recommended
    /// one and read as selected, with `Return to confirm` under the options, until Return answers it. An option past the four
    /// the bar shows joins them while it is armed (`AnswerBar.optionButtons(armedKey:)`).
    var armedKey: String?
    /// The line above the options while hera cannot be reached (M39; `ShownScreen.offlineLine`), `nil` for none.
    var offlineLine: String?

    var body: some View {
        content
            .frame(maxWidth: .infinity, alignment: .leading)
            .answerButtonShape()
    }

    @ViewBuilder
    private var content: some View {
        switch bar {
        case .options(_, let all, let reply, let chat, let more, let style, _):
            VStack(alignment: .leading, spacing: 8) {
                if let offlineLine {
                    Text(verbatim: offlineLine)
                        .font(.footnote)
                        .foregroundStyle(Theme.secondary)
                        .accessibilityIdentifier("offline-line")
                }
                OptionButtons(
                    buttons: bar.optionButtons(armedKey: armedKey), style: style, identifier: "option-", showsReasons: true,
                    armedKey: armedKey, answer: actions.answer)
                if armedKey != nil {
                    Text(verbatim: Lines.returnToConfirm)
                        .font(.footnote.weight(.semibold))
                        .accessibilityIdentifier("armed-line")
                }
                if all != nil {
                    secondary(Lines.moreOptions) { showingAllOptions = true }
                }
                escapes(more: more, reply: reply, chat: chat)
                if let context = actions.context, bar.offersContext(compactHeight: verticalSizeClass == .compact) {
                    secondary(Lines.context, action: context)
                }
            }
        case .stewardNotReady(let reason, let buttons, let more, let style):
            VStack(alignment: .leading, spacing: 8) {
                // The options are disabled under the one line (§6.4), not each under its own.
                OptionButtons(
                    buttons: buttons, style: style, identifier: "option-", showsReasons: false, armedKey: nil,
                    answer: actions.answer)
                Text(verbatim: reason)
                    .font(.footnote)
                    .foregroundStyle(Theme.secondary)
                HStack(alignment: .top, spacing: 8) {
                    if let more { escape(more, action: actions.more) }
                    paneButton
                }
            }
        case .needsPane(let reason):
            VStack(alignment: .leading, spacing: 8) {
                Text(verbatim: Lines.answerInThePaneHeading)
                    .font(.headline)
                // A reason in the heading's own words, the device's `Answer in the pane.` or a mark that says just that, is
                // not shown twice.
                if reason != Lines.answerInThePaneHeading && reason != Lines.answerInThePane {
                    Text(verbatim: reason)
                        .font(.footnote)
                        .foregroundStyle(Theme.secondary)
                }
                HStack(spacing: 8) {
                    paneButton
                    secondary(RowAction.notAQuestion.accessibilityName, action: actions.notAQuestion)
                }
            }
        case .notice(let chat):
            HStack(alignment: .top, spacing: 8) {
                primary(NoticeActions.next, action: actions.noticeNext)
                if let chat { escape(chat, action: actions.chat) }
            }
        case .settled(let line), .resolved(let line):
            VStack(alignment: .leading, spacing: 8) {
                Text(verbatim: line)
                    .font(.subheadline)
                if let next = actions.next {
                    primary(Lines.next, action: next)
                }
            }
        case .changed:
            primary(Lines.changedShowNewVersion, action: actions.showNewVersion)
        case .loading:
            Text(verbatim: Lines.positronItem)
                .font(.subheadline)
                .foregroundStyle(Theme.secondary)
                .frame(minHeight: 44)
        }
    }

    private var paneButton: some View {
        Button {
            actions.pane?()
        } label: {
            Text(verbatim: Lines.pane)
                .frame(maxWidth: .infinity, minHeight: 44)
        }
        .buttonStyle(.bordered)
        .disabled(actions.pane == nil)
    }

    /// Reply, Chat and More, in the order of mockup B's steward bar: More, Reply, Chat.
    private func escapes(more: EscapeButton?, reply: EscapeButton?, chat: EscapeButton?) -> some View {
        HStack(alignment: .top, spacing: 8) {
            if let more { escape(more, action: actions.more) }
            if let reply { escape(reply, action: actions.reply) }
            if let chat { escape(chat, action: actions.chat) }
        }
    }

    /// An escape's button, with the reason it is disabled under it.
    private func escape(_ escape: EscapeButton, action: @escaping @MainActor () -> Void) -> some View {
        VStack(spacing: 2) {
            Button {
                action()
            } label: {
                Text(verbatim: escape.title)
                    .multilineTextAlignment(.center)
                    .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.borderless)
            .disabled(!escape.enabled)
            if !escape.enabled, let reason = escape.reason {
                Text(verbatim: reason)
                    .font(.caption2)
                    .foregroundStyle(Theme.secondary)
                    .multilineTextAlignment(.center)
            }
        }
        .frame(maxWidth: .infinity)
    }

    private func primary(_ title: String, action: @escaping @MainActor () -> Void) -> some View {
        Button {
            action()
        } label: {
            Text(verbatim: title)
                .font(.body.weight(.semibold))
                .frame(maxWidth: .infinity, minHeight: 44)
        }
        .buttonStyle(.borderedProminent)
    }

    private func secondary(_ title: String, action: @escaping @MainActor () -> Void) -> some View {
        Button {
            action()
        } label: {
            Text(verbatim: title)
                .frame(maxWidth: .infinity, minHeight: 44)
        }
        .buttonStyle(.bordered)
    }
}

extension View {
    /// The border of the answer bar's buttons: the system's capsule, and from AX3 up, where a button's words run to several
    /// lines that a capsule's round ends would cut into, a rounded rectangle (§6.2, §15).
    func answerButtonShape() -> some View {
        modifier(AnswerButtonShape())
    }

    /// The sheet of every option `bar` offers past the four it shows (§6.4, UX-17), open while `isPresented`, each option
    /// answering through `answer` as the bar's do, which closes the sheet, and the one a key has armed, `armedKey`, marked
    /// as the bar marks it. Once the bar offers no sheet, as when the item changed, it closes.
    func allOptionsSheet(
        for bar: AnswerBar, armedKey: String? = nil, isPresented: Binding<Bool>,
        answer: @escaping @MainActor (OptionButton) -> Void
    ) -> some View {
        let all: [OptionButton]? = if case .options(_, let all, _, _, _, _, _) = bar { all } else { nil }
        return sheet(isPresented: isPresented) {
            if let all {
                AllOptionsSheet(options: all, armedKey: armedKey) { option in
                    isPresented.wrappedValue = false
                    answer(option)
                }
            }
        }
        .onChange(of: bar) {
            if all == nil { isPresented.wrappedValue = false }
        }
    }
}

/// `answerButtonShape()`.
private struct AnswerButtonShape: ViewModifier {
    @Environment(\.dynamicTypeSize) private var typeSize

    func body(content: Content) -> some View {
        content.buttonBorderShape(TypeSize(typeSize) == .accessibility3OrLarger ? .roundedRectangle(radius: 16) : .automatic)
    }
}

/// The option buttons in the bar's layout: two side by side showing their labels; more stacked, each with the first line of
/// its description; and from AX3 up stacked at full width (§6.2).
private struct OptionButtons: View {
    let buttons: [OptionButton]
    let style: PanelStyle
    /// Each button's identifier is this and its key.
    let identifier: String
    /// Whether a disabled option shows its reason under it.
    let showsReasons: Bool
    /// The option a key has armed, `nil` while none is.
    let armedKey: String?
    let answer: @MainActor (OptionButton) -> Void

    var body: some View {
        switch style {
        case .sideBySide:
            HStack(alignment: .top, spacing: 8) {
                ForEach(Array(buttons.enumerated()), id: \.offset) { _, option in
                    button(option, twoLines: false)
                }
            }
        case .stacked, .fullWidth:
            VStack(spacing: 8) {
                ForEach(Array(buttons.enumerated()), id: \.offset) { _, option in
                    button(option, twoLines: true)
                }
            }
        }
    }

    private func button(_ option: OptionButton, twoLines: Bool) -> some View {
        OptionButtonView(
            option: option, twoLines: twoLines, identifier: identifier + option.key, showsReason: showsReasons,
            filled: armedKey.map { $0 == option.key } ?? option.recommended, armed: armedKey == option.key, answer: answer)
    }
}

/// One option: its key, its label in bold and, on two lines, the first line of its description; with a ★ when it is the
/// recommended one, which is never moved (§6.2), and filled when it is, unless a key has armed another; the gateway's reason
/// under it when it is disabled, unless the bar gives one line for all of them. VoiceOver reads it as the answer it gives,
/// `Answer 1: File (2) only, recommended`, as the row's menu does, and as selected while a key has armed it; Voice Control
/// takes it by its label as shown, `File (2) only` (§15).
private struct OptionButtonView: View {
    let option: OptionButton
    let twoLines: Bool
    let identifier: String
    let showsReason: Bool
    /// Whether it is filled: the recommended option, or the one a key has armed (§6.7).
    var filled: Bool
    /// Whether a key has armed it.
    var armed = false
    let answer: @MainActor (OptionButton) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            if filled {
                button.buttonStyle(.borderedProminent)
            } else {
                button.buttonStyle(.bordered)
            }
            if showsReason, !option.enabled, let reason = option.disabledReason {
                Text(verbatim: reason)
                    .font(.caption2)
                    .foregroundStyle(Theme.secondary)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var button: some View {
        Button {
            answer(option)
        } label: {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(verbatim: option.key)
                    .font(.body.monospaced().weight(.semibold))
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: option.label)
                        .font(.body.weight(.semibold))
                        .multilineTextAlignment(.leading)
                    if twoLines, let detail = option.detail {
                        Text(verbatim: detail)
                            .font(.footnote)
                            .lineLimit(1)
                    }
                }
                Spacer(minLength: 0)
                if option.recommended {
                    Image(systemName: "star.fill")
                        .accessibilityHidden(true)
                }
            }
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
        }
        .disabled(!option.enabled)
        .accessibilityLabel(Text(verbatim: spokenName))
        .accessibilityValue(Text(verbatim: option.detail ?? ""))
        .accessibilityAddTraits(armed ? .isSelected : [])
        // Voice Control names a button by the words it shows (§15), its label first, which `Show names` puts on it; its key
        // and the name VoiceOver reads name it too.
        .accessibilityInputLabels([Text(verbatim: option.label), Text(verbatim: option.key), Text(verbatim: spokenName)])
        .accessibilityIdentifier(identifier)
    }

    /// The name the row's menu gives the same answer.
    private var spokenName: String {
        RowAction.answer(key: option.key, title: option.key, label: option.label, recommended: option.recommended)
            .accessibilityName
    }
}

/// Every option of an item that has more than the bar shows (§6.4, UX-17), each answering as the bar's do, and the one a key
/// has armed filled in place of the recommended one and read as selected, as on the bar.
private struct AllOptionsSheet: View {
    let options: [OptionButton]
    /// The option a key has armed, `nil` while none is.
    let armedKey: String?
    let answer: @MainActor (OptionButton) -> Void
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 8) {
                    ForEach(Array(options.enumerated()), id: \.offset) { _, option in
                        OptionButtonView(
                            option: option, twoLines: true, identifier: "more-option-" + option.key, showsReason: true,
                            filled: armedKey.map { $0 == option.key } ?? option.recommended, armed: armedKey == option.key,
                            answer: answer)
                    }
                }
                .padding()
                .answerButtonShape()
            }
            .navigationTitle(Text(verbatim: Lines.moreOptions))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button {
                        dismiss()
                    } label: {
                        Text(verbatim: Lines.cancel)
                    }
                    .keyboardShortcut(.cancelAction)
                }
            }
        }
        .presentationDetents([.medium, .large])
    }
}
