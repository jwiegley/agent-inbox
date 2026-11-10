import AgentInboxCore
import SwiftUI
import UIKit

/// One row of the stream (§5.2, §5.6, §15): what `RowPresentation` shows of the item, every word through `Text(verbatim:)`;
/// the swipes from both edges and the long-press menu `RowActions` gives it; and one accessibility element that reads the
/// row, its dimming and its unopened dot, and offers each of its actions by name. The age follows the clock, a minute at a
/// time.
///
/// The row does not open the item itself. A tap or a click on it is the list's primary action, which `StreamView` takes. The
/// element has no default action of its own, so that VoiceOver's double tap, which taps the element where it is, does what a
/// finger's tap does: opens the row, or in Select picks it. The row is no `NavigationLink`, so that the list's primary
/// action is the only way it opens: the list performs it for a tap or a plain click and leaves a pick, which the iPad's own
/// gestures make in a list whose selection is bound (§8.3), to the selection.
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
                .accessibilityElement(children: .ignore)
                .accessibilityAddTraits(.isButton)
                .accessibilityLabel(Text(verbatim: row.accessibilityLabel))
                .accessibilityValue(Text(verbatim: Lines.rowState(dimmed: row.dimmed, unopened: row.unopened) ?? ""))
                .accessibilityActions {
                    ForEach(Array(actions.menu.enumerated()), id: \.offset) { _, action in
                        Button { perform(action, false) } label: { Text(verbatim: action.accessibilityName) }
                    }
                }
                .background(CellIdentity(identifier: "row-\(item.id)", label: row.accessibilityLabel).accessibilityHidden(true))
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
        .contextMenu {
            ForEach(Array(actions.menu.enumerated()), id: \.offset) { _, action in
                Button { perform(action, false) } label: { Text(verbatim: action.accessibilityName) }
            }
        }
        .accessibilityIdentifier("row-\(item.id)")
    }

    /// A swipe's button: an answer's key, `1 · File (2) only ★` for the one a full swipe commits, and every other action's
    /// name. Only the recommended option takes the accent (§15).
    private func swipeButton(_ action: RowAction, full: Bool) -> some View {
        Button { perform(action, full) } label: { Text(verbatim: Self.swipeTitle(action)) }
            .tint(Self.isRecommended(action) ? Color.accentColor : Color.gray)
            .accessibilityLabel(Text(verbatim: action.accessibilityName))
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
/// deadline's in orange beside a clock, and why the row is dimmed.
private struct RowContent: View {
    let row: RowPresentation
    let line: String?
    /// Wide enough for `YES/NO` and `!` in SF Mono at every text size.
    @ScaledMetric(relativeTo: .caption) private var kindWidth: CGFloat = 52

    /// Tightened from the list's own, so that a row with a one-line ask is about 56 pt tall (§15).
    static let insets = EdgeInsets(top: 6, leading: 8, bottom: 6, trailing: 16)

    init(row: RowPresentation, line: String? = nil) {
        self.row = row
        self.line = line ?? row.line
    }

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 4) {
            Image(systemName: "circle.fill")
                .font(.caption2)
                .imageScale(.small)
                .foregroundStyle(Color.accentColor)
                .opacity(row.unopened ? 1 : 0)
                .accessibilityHidden(true)
            HStack(alignment: .firstTextBaseline, spacing: 2) {
                Text(verbatim: row.kindLabel)
                    .font(Theme.kind)
                    .lineLimit(1)
                if row.bang {
                    Image(systemName: "exclamationmark")
                        .font(Theme.kind)
                        .foregroundStyle(Theme.risk)
                        .accessibilityHidden(true)
                }
            }
            .frame(width: kindWidth, alignment: .leading)
            VStack(alignment: .leading, spacing: 2) {
                HStack(alignment: .firstTextBaseline, spacing: 4) {
                    Text(verbatim: row.title)
                        .font(Theme.asker)
                        .lineLimit(1)
                        .layoutPriority(1)
                    Text(verbatim: Lines.rowHost(row.host))
                        .font(Theme.meta)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                    Spacer(minLength: 4)
                    Text(verbatim: row.age)
                        .font(Theme.meta)
                        .foregroundStyle(.secondary)
                        .layoutPriority(2)
                }
                if let line {
                    Text(verbatim: line)
                        .font(Theme.ask)
                        .lineLimit(2)
                        .truncationMode(.tail)
                }
                if !row.marks.isEmpty || row.dimmed != nil {
                    marks
                }
            }
        }
        .opacity(row.dimmed == nil ? 1 : 0.55)
    }

    /// The marks, then why the row is dimmed, on one line under the ask.
    private var marks: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            ForEach(Array(row.marks.enumerated()), id: \.offset) { _, mark in
                if case .deadline(let when) = mark {
                    // The clock as a symbol: `⏲` in a string draws as an emoji (§15).
                    HStack(alignment: .firstTextBaseline, spacing: 2) {
                        Image(systemName: "clock")
                        Text(verbatim: when)
                    }
                    .foregroundStyle(Theme.deadline)
                } else {
                    Text(verbatim: mark.text)
                        .foregroundStyle(.secondary)
                }
            }
            if let dimmed = row.dimmed {
                Text(verbatim: dimmed)
                    .foregroundStyle(.secondary)
            }
        }
        .font(Theme.meta)
        .lineLimit(1)
    }
}

/// Gives the list cell a row is drawn in the row's accessibility identifier and label, so that a UI test finds the row as a
/// cell, `app.cells["row-<item id>"]`, as the plan's tests do (Tasks 32 to 38). SwiftUI keeps both on the row's own element
/// inside the cell, whatever the row is made of (iOS 26.4), and offers no modifier for the cell. VoiceOver goes on reading
/// the row's element, since the cell stays a container. A cell the list reuses for another row takes that row's, and loses
/// this one's when the row leaves it.
private struct CellIdentity: UIViewRepresentable {
    let identifier: String
    let label: String

    func makeUIView(context: Context) -> Marker {
        Marker()
    }

    func updateUIView(_ marker: Marker, context: Context) {
        marker.mark(identifier: identifier, label: label)
    }

    static func dismantleUIView(_ marker: Marker, coordinator: ()) {
        marker.unmark()
    }

    /// An empty view, no element itself, that marks the cell it is in.
    final class Marker: UIView {
        private var identifier: String?
        private var label: String?
        private weak var cell: UICollectionViewCell?

        init() {
            super.init(frame: .zero)
            isUserInteractionEnabled = false
            accessibilityElementsHidden = true
        }

        @available(*, unavailable)
        required init?(coder: NSCoder) {
            fatalError("CellIdentity.Marker is made in code only")
        }

        func mark(identifier: String, label: String) {
            self.identifier = identifier
            self.label = label
            apply()
        }

        override func didMoveToWindow() {
            super.didMoveToWindow()
            apply()
        }

        /// Takes the marks off the cell, unless another row has marked it since.
        func unmark() {
            guard let cell, cell.accessibilityIdentifier == identifier else { return }
            cell.accessibilityIdentifier = nil
            cell.accessibilityLabel = nil
        }

        private func apply() {
            guard window != nil, let identifier, let found = enclosingCell else { return }
            if cell !== found { unmark() }
            cell = found
            found.accessibilityIdentifier = identifier
            found.accessibilityLabel = label
        }

        private var enclosingCell: UICollectionViewCell? {
            var view = superview
            while let current = view {
                if let cell = current as? UICollectionViewCell { return cell }
                view = current.superview
            }
            return nil
        }
    }
}
