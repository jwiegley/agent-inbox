import AgentInboxCore
import SwiftUI

/// Which way a horizontal swipe along the pinned panel moves the pass (§6.10): toward the leading edge like ∨, toward the
/// trailing edge like ∧.
enum PanelSwipe {
    case next, previous
}

/// The pinned panel (§6.1, §6.2, mockup B, John's answer 8), which never scrolls with the context: a form's step; the
/// question in bold, whole up to six lines and in a scrolling region of its own beyond them, never clamped away; a permission
/// dialog's command whole in SF Mono, `command clipped` under it when the producer clipped it, and the dialog's warning; the
/// default line, in orange when the item has a deadline; a line shown for 2 s; then the answer bar. The item screen sets it in
/// `.safeAreaBar(edge: .bottom)` on Liquid Glass, so that the scroll edge effect separates it from the context (r2). A
/// horizontal swipe along it moves like ∨ and ∧. Every string from the gateway shows as it was sent (C0.4).
///
/// A bar that offers Next, one whose answer has settled, one whose question has left the stream and a notice's, stands
/// under the region that scrolls, never in it (`AnswerBar.standsUnderTheScroll`): offered less height than it wants, from
/// AX3 up or as one of several panels over a chat's composer with the keyboard up, the panel gives the bar its own height
/// first, and the question and the command over it scroll in what is left, so that Next is drawn whole wherever it is
/// drawn (the ruling on surprise 3 of the second run on the development gateway, where a panel that scrolled its bar
/// with the rest cut its Next at the region's edge). Every other bar scrolls with the rest, as a bar of options taller
/// than the screen must.
///
/// `collapsed`, as a chat's pinned question is while John writes, it shows its question's line and the answer bar, so that
/// the bar stays in reach and the chat's messages keep their room (ruling on Task 34's composing, Task 35b); but a command
/// stays whole, with its clipped line and warning, and a risky or protected item's question whole, since that is §6.7's
/// guard beside the tap that answers it (`CollapsedPanel`; ruling on F4).
struct PinnedPanelView: View {
    let screen: ItemScreen
    /// The answer bar, which is the screen's own unless the screen shows a version the item has changed from (§6.8).
    let bar: AnswerBar
    let hasDeadline: Bool
    /// A line shown for 2 s, such as hera's refusal of a chat.
    let notice: String?
    let actions: AnswerBarActions
    let swiped: @MainActor (PanelSwipe) -> Void
    /// Whether only the question's line and the bar show.
    var collapsed = false
    /// The answer a key has armed, which the bar marks until Return answers it (§6.7, §11).
    var armedKey: String?
    /// The line above the bar's options while hera cannot be reached (M39).
    var offlineLine: String?
    /// Whether the sheet of every option is open, held here above `WholeOrScrolling`, which draws the bar twice to see which
    /// drawing fits, so that a change between them leaves the sheet open (ruling on Task 33's sheet, Task 35b).
    @State private var showingAllOptions = false

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if bar.standsUnderTheScroll {
                if hasTexts {
                    // What does not fit over the bar scrolls, and the bar keeps its own height under it.
                    WholeOrScrolling(maxHeight: nil) {
                        VStack(alignment: .leading, spacing: 8) { texts }
                    }
                }
                answerBar
                    .fixedSize(horizontal: false, vertical: true)
            } else {
                // From AX3 up the panel may fill the screen (§6.2), and what does not fit then scrolls, the bar with it.
                WholeOrScrolling(maxHeight: nil) {
                    VStack(alignment: .leading, spacing: 8) {
                        texts
                        answerBar
                    }
                }
            }
        }
        .pinnedPanel(swiped: swiped)
        .allOptionsSheet(for: bar, armedKey: armedKey, isPresented: $showingAllOptions, answer: actions.answer)
    }

    /// What the panel shows over its bar: collapsed, the question's line, or the question whole where the bar arms, and
    /// the command (`CollapsedPanel`); else the step, the question, the command, the default line and the notice.
    @ViewBuilder
    private var texts: some View {
        if collapsed {
            let kept = CollapsedPanel.of(screen, bar: bar)
            if let question = screen.question {
                if kept.wholeQuestion {
                    QuestionView(question: question)
                } else {
                    Text(verbatim: question)
                        .font(Theme.question)
                        .lineLimit(1)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .accessibilityAddTraits(.isHeader)
                        .accessibilityIdentifier("item-question")
                }
            }
            if let command = kept.command {
                CommandView(command: command)
            }
        } else {
            if let step = screen.step {
                Text(verbatim: step)
                    .font(.caption)
                    .foregroundStyle(Theme.secondary)
            }
            if let question = screen.question {
                QuestionView(question: question)
            }
            if let command = screen.command {
                CommandView(command: command)
            }
            if let defaultLine = screen.defaultLine {
                Text(verbatim: defaultLine)
                    .font(.caption)
                    .foregroundStyle(hasDeadline ? Theme.deadline : Theme.secondary)
                    .accessibilityIdentifier("default-line")
            }
            if let notice {
                Text(verbatim: notice)
                    .font(.footnote)
            }
        }
    }

    /// Whether `texts` draws anything, so that a panel with nothing over its bar keeps no empty region there.
    private var hasTexts: Bool {
        if collapsed { return screen.question != nil || screen.command != nil }
        return screen.step != nil || screen.question != nil || screen.command != nil || screen.defaultLine != nil
            || notice != nil
    }

    private var answerBar: some View {
        AnswerBarView(
            bar: bar, actions: actions, showingAllOptions: $showingAllOptions, armedKey: armedKey, offlineLine: offlineLine)
    }
}

/// How far a swipe along the panel goes before it moves the pass.
private let panelSwipeDistance: CGFloat = 60

extension View {
    /// The frame of a pinned panel (§6.1, mockup B), which the item screen and a notice's screen share: Liquid Glass over the
    /// content, or a solid background under Reduce Transparency (`panelGlass(in:)`), and a horizontal swipe along it that moves
    /// the pass like ∨ and ∧ (§6.10). The swipe is one that runs more across than down, so that a scrolling region inside the
    /// panel is left alone.
    func pinnedPanel(swiped: @escaping @MainActor (PanelSwipe) -> Void) -> some View {
        padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .panelGlass(in: .rect(cornerRadius: 20))
            .padding(.horizontal, 8)
            .contentShape(.rect)
            .simultaneousGesture(
                DragGesture(minimumDistance: 24).onEnded { drag in
                    let across = drag.translation.width, down = drag.translation.height
                    guard abs(across) > panelSwipeDistance, abs(across) > 2 * abs(down) else { return }
                    swiped(across < 0 ? .next : .previous)
                })
    }
}

/// The question, whole up to six lines of its text style, and beyond them in a region of its own that scrolls (§6.2, J1),
/// identified `item-question`.
private struct QuestionView: View {
    let question: String
    /// One line of `Theme.question` at the text size in use.
    @ScaledMetric(relativeTo: .body) private var lineHeight: CGFloat = 22

    private static let wholeLines: CGFloat = 6

    var body: some View {
        WholeOrScrolling(maxHeight: lineHeight * Self.wholeLines) {
            Text(verbatim: question)
                .font(Theme.question)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityAddTraits(.isHeader)
                .accessibilityIdentifier("item-question")
        }
    }
}

/// `content` whole, as tall as it is, while it fits in `maxHeight` and in the height offered; beyond that, in a region of
/// that height that scrolls. Only then is it in a scroll view, which would otherwise take the swipe along the panel.
private struct WholeOrScrolling<Content: View>: View {
    /// The most it takes, `nil` for whatever height it is offered.
    let maxHeight: CGFloat?
    @ViewBuilder let content: Content

    var body: some View {
        UpToHeight(maxHeight: maxHeight) {
            ViewThatFits(in: .vertical) {
                content
                ScrollView {
                    content
                }
                .scrollBounceBehavior(.basedOnSize)
            }
        }
    }
}

/// Lays out its one view at the height it would take, up to `maxHeight` and up to the height offered.
private struct UpToHeight: Layout {
    let maxHeight: CGFloat?

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard let subview = subviews.first else { return .zero }
        let ideal = subview.sizeThatFits(ProposedViewSize(width: proposal.width, height: nil))
        let most = min(maxHeight ?? .infinity, proposal.height ?? .infinity)
        return CGSize(width: proposal.width ?? ideal.width, height: min(ideal.height, most))
    }

    /// A view that fits is offered no height, so that it takes its own, rather than its own rounded down, which would cut a
    /// line of its text; one that does not fit is offered the height it has.
    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        guard let subview = subviews.first else { return }
        let ideal = subview.sizeThatFits(ProposedViewSize(width: bounds.width, height: nil))
        let fits = ideal.height <= bounds.height + 1
        subview.place(at: bounds.origin, proposal: ProposedViewSize(width: bounds.width, height: fits ? nil : bounds.height))
    }
}

/// A permission dialog's command, whole, so that it reads exactly as it will run (§6.1, §6.7), with `command clipped` when the
/// producer clipped it and the dialog's own warning.
private struct CommandView: View {
    let command: Command

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(verbatim: command.text)
                .font(Theme.mono)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
            if command.clipped {
                Text(verbatim: Lines.commandClipped)
                    .font(.caption)
                    .foregroundStyle(Theme.secondary)
            }
            if let warning = command.warning {
                Text(verbatim: warning)
                    .font(.caption)
            }
        }
    }
}
