import AgentInboxCore
import SwiftUI

/// One row of the stream (§5.2, §5.6, §15): what `RowPresentation` shows of the item, every word through `Text(verbatim:)`;
/// the swipes from both edges and the long-press menu `RowActions` gives it; and one accessibility element, which reads the
/// row, its dimming and its unopened dot, offers each of its actions by name, and has the title the row shows as its name for
/// Voice Control. The age follows the clock, a minute at a time.
///
/// The row does not open the item itself. A tap or a click on it is the list's primary action, which `StreamView` takes. The
/// element has no default action of its own, so that VoiceOver's double tap, which taps the element where it is, does what a
/// finger's tap does: opens the row, or in Select picks it. The row is no `NavigationLink`, so that the list's primary
/// action is the only way it opens: the list performs it for a tap or a plain click and leaves a pick, which the iPad's own
/// gestures make in a list whose selection is bound (§8.3), to the selection.
///
/// On the iPad the pointer highlights the row it is over, and a right-click opens the long-press menu, the swipes' actions
/// (§11).
struct StreamRowView: View {
    /// The item as the row shows it: the stored snapshot, or a Positron item's copy in memory (`PositronMerge.display`).
    let item: Item
    let local: LocalState
    let actions: RowActions
    let now: @Sendable () -> Date
    let timeZone: TimeZone
    /// Takes the row's action; `full` is whether it commits the leading edge's first action, which a full swipe does.
    let perform: (_ action: RowAction, _ full: Bool) -> Void

    var body: some View {
        TimelineView(.everyMinute) { _ in
            let row = RowPresentation.make(item: item, local: local, now: now(), timeZone: timeZone)
            RowContent(row: row)
                .hoverEffect()
                .accessibilityElement(children: .ignore)
                .accessibilityAddTraits(.isButton)
                .accessibilityLabel(Text(verbatim: row.accessibilityLabel))
                .accessibilityValue(Text(verbatim: Lines.rowState(dimmed: row.dimmed, unopened: row.unopened) ?? ""))
                .accessibilityInputLabels([Text(verbatim: row.title)])
                .accessibilityActions { menuButtons }
        }
        .listRowInsets(RowContent.insets)
        .swipeActions(edge: .leading, allowsFullSwipe: actions.leadingFullSwipe) {
            ForEach(Array(actions.leading.enumerated()), id: \.offset) { place, action in
                swipeButton(action, full: place == 0 && actions.leadingFullSwipe)
            }
        }
        .swipeActions(edge: .trailing, allowsFullSwipe: actions.trailingFullSwipe) {
            ForEach(Array(actions.trailing.enumerated()), id: \.offset) { _, action in
                swipeButton(action, full: false)
            }
        }
        .contextMenu { menuButtons }
        .accessibilityIdentifier("row-\(item.id)")
    }

    /// The long-press menu's actions, which VoiceOver offers the row by name too.
    private var menuButtons: some View {
        ForEach(Array(actions.menu.enumerated()), id: \.offset) { _, action in
            Button { perform(action, false) } label: { Text(verbatim: action.accessibilityName) }
        }
    }

    /// A swipe's button: an answer's key, `1 · File (2) only ★` for the one a full swipe commits, and every other action's
    /// name. Only the recommended option takes the accent (§15). Voice Control names it by the words it shows, then by the
    /// name VoiceOver reads.
    private func swipeButton(_ action: RowAction, full: Bool) -> some View {
        Button { perform(action, full) } label: { Text(verbatim: Self.swipeTitle(action)) }
            .tint(Self.isRecommended(action) ? Color.accentColor : Theme.swipe)
            .accessibilityLabel(Text(verbatim: action.accessibilityName))
            .accessibilityInputLabels([Text(verbatim: Self.swipeTitle(action)), Text(verbatim: action.accessibilityName)])
    }

    private static func swipeTitle(_ action: RowAction) -> String {
        if case .answer(_, let title, _, _) = action { return title }
        return action.accessibilityName
    }

    private static func isRecommended(_ action: RowAction) -> Bool {
        if case .answer(_, _, _, let recommended) = action { return recommended }
        return false
    }
}

/// A row that left the stream while a finger was down (§5.7): kept where it was for 2 s, reading its `reason.text`, such as
/// `Answered in the pane: B`, with nothing to swipe, press or open, before it fades.
struct DepartingRowView: View {
    let row: RowPresentation
    /// The gateway's `reason.text`, `nil` when the stored item has none, which leaves the row's own line.
    let reason: String?

    var body: some View {
        RowContent(row: row, line: reason ?? row.line)
            .opacity(0.55)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text(verbatim: reason ?? row.accessibilityLabel))
            .listRowInsets(RowContent.insets)
    }
}

/// What a row shows (§5.2): the unopened dot, the kind's tag at a fixed width with `!` beside it, the title and ` · host`,
/// the age right-aligned, the line in up to two lines cut at its tail, so that a command shows its start, the marks, the
/// deadline's in orange beside a clock, and why the row is dimmed. At the accessibility sizes it stacks (§15), as the item
/// screen does from AX3 (§6.2): the dot, the tag and the age on the first line, then the title, the host, the line and each
/// mark at the row's whole width, where the columns cut the tag to `YES/…` from AX1 and the title to a letter at AX5.
///
/// On the fill of a selected row, as the iPad's selection of the item shown beside the stream is (§11), every word and mark
/// takes the selection's own colour, which keeps it legible there, in place of the secondary colour, the orange, the red and
/// the accent, which keep 4.5:1 on the system's backgrounds and not on that fill; the clock and the `!` still mark what
/// those colours mark.
private struct RowContent: View {
    let row: RowPresentation
    let line: String?
    /// The tag's column, `YES/NO` and `!` wide in SF Mono at the default size; at the accessibility sizes the tag takes the
    /// width it needs.
    @ScaledMetric(relativeTo: .caption) private var kindWidth: CGFloat = 52
    @Environment(\.dynamicTypeSize) private var typeSize
    /// `.increased` on a selected row's fill.
    @Environment(\.backgroundProminence) private var prominence

    /// Tightened from the list's own, so that a row with a one-line ask is about 56 pt tall (§15).
    static let insets = EdgeInsets(top: 6, leading: 8, bottom: 6, trailing: 16)

    init(row: RowPresentation, line: String? = nil) {
        self.row = row
        self.line = line ?? row.line
    }

    var body: some View {
        Group {
            if typeSize.isAccessibilitySize {
                stacked
            } else {
                inline
            }
        }
        .opacity(row.dimmed == nil ? 1 : 0.55)
    }

    /// The row in its columns, short of the accessibility sizes.
    private var inline: some View {
        HStack(alignment: .firstTextBaseline, spacing: 4) {
            dot
            kind
                .frame(width: kindWidth, alignment: .leading)
            VStack(alignment: .leading, spacing: 2) {
                HStack(alignment: .firstTextBaseline, spacing: 4) {
                    Text(verbatim: row.title)
                        .font(Theme.asker)
                        .lineLimit(1)
                        .layoutPriority(1)
                    Text(verbatim: Lines.rowHost(row.host))
                        .font(Theme.meta)
                        .foregroundStyle(style(Theme.secondary))
                        .lineLimit(1)
                    Spacer(minLength: 4)
                    age
                }
                ask
                marks(stacked: false)
            }
        }
    }

    /// The row stacked, at the accessibility sizes: its host on a line of its own, without the ` · ` that joins it to the
    /// title.
    private var stacked: some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                dot
                kind
                Spacer(minLength: 4)
                age
            }
            Text(verbatim: row.title)
                .font(Theme.asker)
            Text(verbatim: row.host)
                .font(Theme.meta)
                .foregroundStyle(style(Theme.secondary))
            ask
            marks(stacked: true)
        }
    }

    /// `color`, or on a selected row's fill the selection's own colour.
    private func style(_ color: Color) -> AnyShapeStyle {
        prominence == .increased ? AnyShapeStyle(.primary) : AnyShapeStyle(color)
    }

    private var dot: some View {
        Image(systemName: "circle.fill")
            .font(.caption2)
            .imageScale(.small)
            .foregroundStyle(style(Color.accentColor))
            .opacity(row.unopened ? 1 : 0)
            .accessibilityHidden(true)
    }

    /// The kind's tag and its `!`. In its column, which `@ScaledMetric` widens less than the type grows by XXXL, the tag
    /// takes a slightly smaller size rather than lose its end, as `YES/…`.
    private var kind: some View {
        HStack(alignment: .firstTextBaseline, spacing: 2) {
            Text(verbatim: row.kindLabel)
                .font(Theme.kind)
                .lineLimit(1)
                .minimumScaleFactor(0.75)
            if row.bang {
                Image(systemName: "exclamationmark")
                    .font(Theme.kind)
                    .foregroundStyle(style(Theme.risk))
                    .accessibilityHidden(true)
            }
        }
    }

    private var age: some View {
        Text(verbatim: row.age)
            .font(Theme.meta)
            .foregroundStyle(style(Theme.secondary))
            .layoutPriority(2)
    }

    @ViewBuilder
    private var ask: some View {
        if let line {
            Text(verbatim: line)
                .font(Theme.ask)
                .lineLimit(2)
                .truncationMode(.tail)
        }
    }

    /// The marks, then why the row is dimmed: on one line under the ask, or stacked, each on lines of its own.
    @ViewBuilder
    private func marks(stacked: Bool) -> some View {
        if !row.marks.isEmpty || row.dimmed != nil {
            let layout = stacked
                ? AnyLayout(VStackLayout(alignment: .leading, spacing: 2))
                : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: 8))
            layout {
                ForEach(Array(row.marks.enumerated()), id: \.offset) { _, mark in
                    if case .deadline(let when) = mark {
                        // The clock as a symbol: `⏲` in a string draws as an emoji (§15).
                        HStack(alignment: .firstTextBaseline, spacing: 2) {
                            Image(systemName: "clock")
                            Text(verbatim: when)
                        }
                        .foregroundStyle(style(Theme.deadline))
                    } else {
                        Text(verbatim: mark.text)
                            .foregroundStyle(style(Theme.secondary))
                    }
                }
                if let dimmed = row.dimmed {
                    Text(verbatim: dimmed)
                        .foregroundStyle(style(Theme.secondary))
                }
            }
            .font(Theme.meta)
            .lineLimit(stacked ? nil : 1)
        }
    }
}
