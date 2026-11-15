import AgentInboxCore
import SwiftUI

/// One item's screen (§6.1, §6.2, mockup B), as `ItemScreen.make` lays it out for the text size in use, with the device's own
/// marks (`InboxApp.local`): what scrolls, opening at the top as a mail message does — the header line, the status line, the
/// context mark, the context as its `context_format` says, and the Options block with each option's whole description —
/// under the pinned panel, which holds the question and the answers (`PinnedPanelView`). From AX3 up the panel may cover the
/// context, and its Context button opens it in a sheet (§6.2). The header line of an item that a session or a steward asks
/// is a button, which opens that session's detail, or that steward's (§10.7; `ItemHeaderLine`), in the Context sheet too,
/// which closes for it, since there the panel may cover the screen's own.
///
/// While the screen is the one John sees, it marks the item opened, which takes the row's unopened dot (§5.2), times it in
/// the time log from each appearance, and reports how far down its text he has seen (§6.12): `reportsReading`, which a
/// notice's screen uses too. The pager, which closes the item's timing with what John did, also draws the next item's screen
/// ahead of time, hidden: that screen does none of this, and has no panel until it comes in.
struct ItemScreenView: View {
    let app: InboxApp
    /// The item as the pager shows it, its whole copy where it has one, which the answers act on.
    let item: Item
    /// The version of the item the screen shows (§6.8): `nil` before it shows one. While its digest is not the item's, the
    /// screen shows that version, and the bar says `Changed · Show new version` until John takes the new one.
    let version: Item?
    /// Whether this is the screen John sees, not the next one drawn ahead of time.
    let active: Bool
    let notice: String?
    let actions: AnswerBarActions
    let swiped: @MainActor (PanelSwipe) -> Void
    /// The answer a key has armed on a risky or protected item, which the panel marks until Return answers it (§6.7, §11).
    var armedKey: String?
    /// The pages Space and ⇧Space have turned on this item, which page the context (§11).
    var pageTurn = PageTurn()
    /// What the header line opens, the detail of the session that asks the item (§10.7); `nil` for an item no session and
    /// no steward asks, whose header stays a text.
    var openSession: (@MainActor () -> Void)? = nil

    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var showingContext = false

    var body: some View {
        TimelineView(.everyMinute) { _ in
            let shown = shownScreen()
            ScrollView {
                ItemText(screen: shown.content, openSession: openSession)
            }
            .reportsReading(of: item, in: app, active: active)
            .pagedByKeys(pageTurn)
            .safeAreaBar(edge: .bottom) {
                // Only John's screen has its panel: a bar's views do not take the hiding of the screen they are set on, so
                // the next item's panel, drawn unseen, would reach VoiceOver. It comes with the update that brings its
                // screen in.
                if active {
                    PinnedPanelView(
                        screen: shown.content, bar: shown.bar, hasDeadline: shown.item.deadline != nil, notice: notice,
                        actions: actionsWithContext, swiped: swiped, armedKey: armedKey, offlineLine: shown.offlineLine)
                }
            }
            .sheet(isPresented: $showingContext) {
                ContextSheet(screen: shown.content, openSession: openSession)
            }
        }
    }

    /// The version shown, what shows of it, and the bar of the item as it now stands (`ShownScreen`): one and the same unless
    /// the screen shows a version the item has changed from, whose text stays still while the bar says so (§6.8).
    private func shownScreen() -> ShownScreen {
        ShownScreen.make(
            item: item, version: version, now: app.now(), timeZone: app.timeZone, size: TypeSize(typeSize), local: app.local,
            connection: app.connection)
    }

    private var actionsWithContext: AnswerBarActions {
        var actions = actions
        actions.context = { showingContext = true }
        return actions
    }
}

extension View {
    /// What a screen of an item reports while it is the one John sees (§5.2, §6.12), which the item screen and a notice's share:
    /// the item marked opened, which takes the unopened dot off its row, and its timing started, each time the screen comes to
    /// be John's; and how far down its text he has seen, in the time log. It goes on the screen's scroll view. A screen drawn
    /// ahead of time, with `active` false, reports nothing.
    func reportsReading(of item: Item, in app: InboxApp, active: Bool) -> some View {
        modifier(ReadingReport(app: app, item: item, active: active))
    }
}

/// `reportsReading`: the opening of the item and the depth of its text that has been seen.
private struct ReadingReport: ViewModifier {
    let app: InboxApp
    let item: Item
    let active: Bool
    /// How many times the screen has come to be John's, which the scroll's geometry is read again at: SwiftUI gives it only
    /// when it changes, and not for the first layout.
    @State private var openings = 0

    func body(content: Content) -> some View {
        content
            .onScrollGeometryChange(for: Depth.self) { geometry in
                Depth(percent: Self.depth(geometry), opening: openings)
            } action: { _, depth in
                guard active else { return }
                try? app.timing.scrolled(item.id, percent: depth.percent)
            }
            .onAppear(perform: open)
            .onChange(of: active) { open() }
    }

    /// Marks the item opened and starts its timing, each time the screen comes to be John's; the time log then gets how much
    /// of the text shows.
    private func open() {
        guard active else { return }
        app.markOpened(item.id)
        try? app.timing.opened(item)
        openings += 1
    }

    /// How far down the text has been seen, at one opening of the screen.
    private struct Depth: Equatable {
        let percent: Int
        let opening: Int
    }

    /// How far down the text has been seen, 0 to 100: the bottom of what shows between the bars, over the text's height. A
    /// text that fits whole is seen whole. The container is the part of the scroll view between its insets, and the offset
    /// is the top inset's negative at rest.
    nonisolated private static func depth(_ geometry: ScrollGeometry) -> Int {
        let height = geometry.contentSize.height
        guard height > 0 else { return 100 }
        let seen = geometry.contentOffset.y + geometry.contentInsets.top + geometry.containerSize.height
        return Int((min(max(seen / height, 0), 1) * 100).rounded(.down))
    }
}

/// What scrolls (§6.2): the header line; the status line, unless the item's source has none; the context mark, when the
/// item's action word was found only in its context (§4.6); the context by its `context_format` (`FormattedText`: through
/// `MarkdownView` only for `markdown`, in SF Mono for `pane`, and as body text for `plain` or a format this build does not
/// know; C0.4, C1.1, C2.2); and the Options block. The header line opens the session's detail where `openSession` is given.
private struct ItemText: View {
    let screen: ItemScreen
    var openSession: (@MainActor () -> Void)? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            VStack(alignment: .leading, spacing: 4) {
                ItemHeaderLine(text: screen.header.first, open: openSession)
                if !screen.header.status.isEmpty {
                    Text(verbatim: screen.header.status)
                        .font(Theme.meta)
                        .foregroundStyle(Theme.secondary)
                }
                if let mark = screen.header.contextMark {
                    Text(verbatim: mark)
                        .font(Theme.meta)
                }
            }
            if let context = screen.context {
                FormattedText(text: context, format: screen.contextFormat)
            }
            if !screen.optionsBlock.isEmpty {
                OptionsBlock(options: screen.optionsBlock)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding()
    }
}

/// The header line of an item's screen and of a notice's (§6.2, §8.3), its words as `ItemScreen.header` gives them. With
/// `open`, as for an item that a session or a steward asks, it is a plain button that opens that session's detail, or that
/// steward's, in one tap (§10.7), at least 44 pt tall and as wide as the screen's text (§15); with none it is the text
/// alone. Either is identified `item-header`.
struct ItemHeaderLine: View {
    let text: String
    let open: (@MainActor () -> Void)?

    var body: some View {
        Group {
            if let open {
                Button(action: open) {
                    line
                        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            } else {
                line
            }
        }
        .accessibilityIdentifier("item-header")
    }

    private var line: some View {
        Text(verbatim: text)
            .font(Theme.meta)
            .foregroundStyle(Theme.secondary)
    }
}

/// Every option in the producer's order, with its whole description (§6.2, C1.2), the recommended one marked by a ★.
private struct OptionsBlock: View {
    let options: [OptionButton]

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(verbatim: Lines.options)
                .font(.headline)
                .accessibilityAddTraits(.isHeader)
            ForEach(Array(options.enumerated()), id: \.offset) { _, option in
                VStack(alignment: .leading, spacing: 2) {
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text(verbatim: option.key)
                            .font(.body.monospaced().weight(.semibold))
                        Text(verbatim: option.label)
                            .font(.body.weight(.semibold))
                        if option.recommended {
                            Image(systemName: "star.fill")
                                .foregroundStyle(Color.accentColor)
                                .accessibilityHidden(true)
                        }
                    }
                    if let detail = option.detail {
                        Text(verbatim: detail)
                            .font(.body)
                            .foregroundStyle(Theme.secondary)
                            .accessibilityIdentifier("options-detail-" + option.key)
                    }
                }
            }
        }
    }
}

extension TypeSize {
    /// The size an item's screen, or a question pinned in a chat, lays out for at Dynamic Type's `size`: from AX3 up,
    /// `accessibility3OrLarger`, where it stacks (§6.2) and the answer bar's buttons are rounded rectangles.
    init(_ size: DynamicTypeSize) {
        self = size >= .accessibility3 ? .accessibility3OrLarger : .standard
    }
}

/// The context from AX3 up, where the pinned panel may fill the screen (§6.2, r2 F10). Its header line opens the session's
/// detail as the screen's own does (§10.7), which the panel may cover: the sheet closes, and the detail opens over the item.
/// The sheet's text is found as `context-sheet`, so that its header is told from the one of the screen under it.
private struct ContextSheet: View {
    let screen: ItemScreen
    let openSession: (@MainActor () -> Void)?
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ScrollView {
                ItemText(screen: screen, openSession: closeAndOpenSession)
            }
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("context-sheet")
            .navigationTitle(Text(verbatim: Lines.context))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button {
                        dismiss()
                    } label: {
                        Text(verbatim: Lines.done)
                    }
                }
            }
        }
    }

    /// What the sheet's header line does: the sheet closes, and the session's detail opens over the item's screen.
    private var closeAndOpenSession: (@MainActor () -> Void)? {
        guard let openSession else { return nil }
        return {
            dismiss()
            openSession()
        }
    }
}
