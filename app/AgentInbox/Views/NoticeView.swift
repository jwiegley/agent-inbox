import AgentInboxCore
import SwiftUI

/// A notice's screen (§8.3, mockup B's layout for a notice): what scrolls, the header, the notice's text and its context as its
/// `context_format` says, opening at the top as a mail message does; and, pinned under it, only what John does with it: Next,
/// which marks it read and goes on, and Chat where the session can take one. Pane and ⋯ are the pager's, in its navigation bar.
/// A notice asks nothing, so there is no question to pin and no default to report; its text scrolls with the rest. The header
/// line of a notice that a session asks is the item screen's button (`ItemHeaderLine`), so that a stall notice, the item of a
/// Stale session, leads to that session's detail (§10.7).
///
/// Neither scrolling a notice nor its appearing on screen marks it read (§8.3): the screen only notes it opened, as the item
/// screen does (`reportsReading`), and Next, or Mark read on its row or in a selection, is what takes it out of the stream.
/// The pinned panel holds the bar `ShownScreen` gives, which is Next and Chat while the notice is in the stream, and the
/// line that stands in their place once it has resolved, changed or needs the pane, as on the item screen (§6.8). The text
/// shows as the gateway sent it, and the context by its format, as the item screen's does (C0.4).
///
/// Like the item screen, a screen drawn ahead of time (`active` false) reports nothing and has no panel until it comes in.
struct NoticeView: View {
    let app: InboxApp
    /// The notice as the pager shows it, its whole copy where it has one.
    let item: Item
    /// The version of the notice the screen shows (§6.8): `nil` before it shows one.
    let version: Item?
    /// Whether this is the screen John sees, not the next one drawn ahead of time.
    let active: Bool
    /// A line shown for 2 s, such as hera's refusal of a chat.
    let notice: String?
    let actions: AnswerBarActions
    let swiped: @MainActor (PanelSwipe) -> Void
    /// The pages Space and ⇧Space have turned on this notice, which page its text (§11).
    var pageTurn = PageTurn()
    /// What the header line opens, the detail of the session that asks the notice (§10.7); `nil` for a notice no session
    /// asks, as the gateway's own, whose header stays a text.
    var openSession: (@MainActor () -> Void)? = nil

    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        TimelineView(.everyMinute) { _ in
            let shown = ShownScreen.make(
                item: item, version: version, now: app.now(), timeZone: app.timeZone, size: TypeSize(typeSize), local: app.local)
            ScrollView {
                NoticeText(screen: shown.content, openSession: openSession)
            }
            .reportsReading(of: item, in: app, active: active)
            .pagedByKeys(pageTurn)
            .safeAreaBar(edge: .bottom) {
                // As on the item screen, only John's screen has its panel, since a bar's views do not take the hiding of the
                // screen they are set on.
                if active {
                    NoticePanel(bar: shown.bar, notice: notice, actions: actions, swiped: swiped)
                }
            }
        }
    }
}

/// What scrolls (§8.3): the header line; the status line, `since 11:20`; the notice's text, which is the item's `ask`; and its
/// context by its `context_format`, in SF Mono for a pane's (`FormattedText`). The header line opens the session's detail
/// where `openSession` is given.
private struct NoticeText: View {
    let screen: ItemScreen
    let openSession: (@MainActor () -> Void)?

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            VStack(alignment: .leading, spacing: 4) {
                ItemHeaderLine(text: screen.header.first, open: openSession)
                if !screen.header.status.isEmpty {
                    Text(verbatim: screen.header.status)
                        .font(Theme.meta)
                        .foregroundStyle(Theme.secondary)
                }
            }
            if let text = screen.question {
                Text(verbatim: text)
                    .font(Theme.question)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityIdentifier("notice-text")
            }
            if let context = screen.context {
                FormattedText(text: context, format: screen.contextFormat)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding()
    }
}

/// The pinned panel of a notice: a line shown for 2 s, then the bar (`AnswerBarView`), which is `[ Next ]` and Chat for a
/// notice John can handle. Its frame and its swipe along it, which moves the pass, are the item screen's panel's.
private struct NoticePanel: View {
    let bar: AnswerBar
    let notice: String?
    let actions: AnswerBarActions
    let swiped: @MainActor (PanelSwipe) -> Void
    @State private var showingAllOptions = false

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let notice {
                Text(verbatim: notice)
                    .font(.footnote)
            }
            AnswerBarView(bar: bar, actions: actions, showingAllOptions: $showingAllOptions)
        }
        .pinnedPanel(swiped: swiped)
        .allOptionsSheet(for: bar, isPresented: $showingAllOptions, answer: actions.answer)
    }
}
