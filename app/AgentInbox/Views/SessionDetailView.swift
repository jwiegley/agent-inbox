import AgentInboxCore
import SwiftUI

/// A session's detail (§10.6; C3.7, C11.10), which the header of an item it asks opens in one tap (§10.7): its title, its
/// host and role, its word and reason as hera gives them, and how long since it last did anything; what it is doing; its
/// open items, each with its answer bar (`OpenQuestionsView`); and its whole last response, as Markdown when hera says it
/// is, with its time. Pinned at the foot are Pane, the session's pane, read-only (§6.9), and Chat, which opens the chat
/// hera holds for the session by the direct route (§7.8; `FleetModel.openChat(session:)`), or says for 2 s why it could
/// not. The keys P and C do the same (§11), but in the iPad's detail column while the list beside it holds the keys.
///
/// The screen is a fleet view (`showsFleet`), and it draws the fleet's model and holds nothing of the fleet itself: the
/// session as its detail serves it, else as the snapshot lists it (`FleetRow`), and the model's line, why the detail's
/// last read failed, as it stands. What is as of a listing or a read too old is grey and says `as of {time}` (C3.7), and
/// the ages and the grey follow the model's ticks. The model is emptied at every purge of Positron text (C1.6, §13.13),
/// which leaves the screen with nothing until it is read again; only the open items' whole copies are held elsewhere,
/// by `OpenQuestionsView`, which forgets them itself.
///
/// The navigation bar's title is the session's, but `Positron item` for a Positron session, and until the fleet has said
/// which it is, since iPadOS hands a scene's title to the system (C1.6); the content shows the title whole. Every text of
/// hera's shows as it stands, and every other is a `Lines` member (C11.0).
struct SessionDetailView: View {
    let app: InboxApp
    let sessionId: String
    @Binding var path: [Destination]

    /// The session's open items as the store held them at the app's last update, never read again at each drawing.
    @State private var openItems: [Item] = []
    /// A line shown for 2 s over Pane and Chat: why the chat could not be opened.
    @State private var notice = TransientLine()
    /// Whether a chat is being opened, so that a second tap opens nothing more.
    @State private var opening = false
    /// The screen's commands, which its keys and the menu bar read as they act (§11).
    @State private var commands = ScreenCommands()
    /// Whether the list beside the detail, in the iPad's content column, holds the keys, which the detail then leaves to it.
    @Environment(\.listBesideHoldsKeys) private var listHoldsKeys

    var body: some View {
        let fleet = app.fleet
        let detail = fleet?.sessionDetails[sessionId]
        let session = detail?.session ?? fleet?.session(sessionId)
        return ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if let fleet, let session {
                    AtEachTick(fleet: fleet) {
                        if let row = row(of: session, in: fleet) {
                            head(row)
                        }
                    }
                    .padding(.horizontal)
                }
                if let line = fleet.flatMap(modelLine) {
                    Text(verbatim: line)
                        .font(.footnote)
                        .padding(.horizontal)
                }
                if let fleet, let session, let doing = detail?.doing {
                    AtEachTick(fleet: fleet) {
                        section(Lines.doingHeading) {
                            Text(verbatim: doing)
                                .font(.body)
                                .foregroundStyle(row(of: session, in: fleet)?.grey == true ? Theme.secondary : .primary)
                                .accessibilityIdentifier("session-doing")
                        }
                    }
                    .padding(.horizontal)
                }
                if !openItems.isEmpty {
                    VStack(alignment: .leading, spacing: 8) {
                        heading(Lines.openItems)
                            .padding(.horizontal)
                        // Each panel keeps its own margins from the screen's edges, as under a chat.
                        OpenQuestionsView(app: app, items: openItems, host: .session(sessionId), path: $path)
                    }
                }
                if let fleet, let detail {
                    lastResponse(of: detail, in: fleet)
                        .padding(.horizontal)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.vertical)
        }
        .safeAreaBar(edge: .top) {
            StripView(app: app)
                .padding(.horizontal)
        }
        .safeAreaBar(edge: .bottom) { foot(session) }
        .navigationTitle(Text(verbatim: title(of: session)))
        .navigationBarTitleDisplayMode(.inline)
        .showsFleet(app, .session(sessionId))
        // The open items follow the session's list of them and the app's updates, each of which follows every change to
        // the items.
        .onChange(of: OpenItemsSource(ids: session?.openItems ?? [], updates: app.updates), initial: true) { _, source in
            openItems = app.items(ids: source.ids)
        }
        .takesKeys(
            in: KeyContext(listFocused: false, itemFocused: true, textFieldActive: false, armed: false),
            front: isShown, active: isShown && !listHoldsKeys, screen: KeyResponder(commands) { keyCommand($0, on: session) })
    }

    // MARK: What it draws

    /// The session's row as the Fleet shows it (`FleetRow`), without the on-screen read's line, since the detail shows what
    /// the session does under its own heading; `nil` while no snapshot is held to count its age from.
    private func row(of session: FleetSession, in fleet: FleetModel) -> FleetRow? {
        guard let clock = fleet.clock(now: app.now()) else { return nil }
        return FleetRow.make(
            session: session, host: fleet.snapshot?.hosts?.first { $0.host == session.host }, read: nil, readAt: nil,
            clock: clock, timeZone: app.timeZone)
    }

    /// The title, whole, a Positron session's too (C1.6); the host, the role's mark and the age; the word, none for a
    /// status this build does not know, and the reason; and `as of {time}` while the row is grey, with the word and the
    /// reason in the secondary colour, which never says so alone (§15).
    private func head(_ row: FleetRow) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(verbatim: row.title)
                .font(.title3.weight(.semibold))
                .accessibilityAddTraits(.isHeader)
                .accessibilityIdentifier("session-title")
            // On one line while they fit, and one under the other at the text sizes where they do not.
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 12) { marks(row) }
                VStack(alignment: .leading, spacing: 2) { marks(row) }
            }
            .font(Theme.meta)
            .foregroundStyle(Theme.secondary)
            Group {
                if let word = row.word {
                    Text(verbatim: word)
                        .font(.headline)
                        .accessibilityIdentifier("session-word")
                }
                Text(verbatim: row.reason)
                    .font(.body)
                    .accessibilityIdentifier("session-reason")
            }
            .foregroundStyle(row.grey ? Theme.secondary : .primary)
            if let asOf = row.asOf {
                Text(verbatim: asOf)
                    .font(Theme.meta)
                    .foregroundStyle(Theme.secondary)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// The host, the role's mark for the director, a steward or a conductor, and the age since the session's last activity.
    @ViewBuilder
    private func marks(_ row: FleetRow) -> some View {
        Text(verbatim: row.host)
        if let role = row.roleMark {
            Text(verbatim: role)
        }
        if let age = row.age {
            Text(verbatim: age)
        }
    }

    /// The navigation bar's title: the session's, its id when it has none, as its row's is (`FleetRow`); and `Positron item`
    /// for a Positron session, and until the fleet has said which the session is (C1.6).
    private func title(of session: FleetSession?) -> String {
        guard let session, !session.positron else { return Lines.positronItem }
        return session.title ?? session.id
    }

    /// The model's line for this detail, why its last read failed, hera's reason or the offline line as it stands; and,
    /// while no snapshot is held, as after a purge, why the snapshot's read failed, since no detail is read without one.
    private func modelLine(_ fleet: FleetModel) -> String? {
        fleet.detailLines[.session(sessionId)] ?? (fleet.snapshot == nil ? fleet.line : nil)
    }

    /// `Last response {time}` over the session's last response: through `MarkdownView` when hera says it is Markdown, else
    /// as sent; `Last response cut at 64 KB` under a text hera cut; and, while the read behind it is too old or the snapshot
    /// is (`FleetModel.lastResponseIsGrey`), `as of {time}` from that read, with the text in the secondary colour. A session
    /// that has said nothing reads `No last response`.
    ///
    /// The text's view is made here, once for each detail read, and only its colour follows the ticks, so that a long
    /// response's Markdown is not read again each second.
    @ViewBuilder
    private func lastResponse(of detail: SessionDetail, in fleet: FleetModel) -> some View {
        if let response = detail.lastResponse {
            let text = Group {
                if response.isMarkdown {
                    MarkdownView(response.text)
                } else {
                    Text(verbatim: response.text)
                        .font(.body)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
            // An element of its own that keeps its texts, a table's cells among them, as elements under it.
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("session-last-response")
            AtEachTick(fleet: fleet) {
                let grey = fleet.lastResponseIsGrey(sessionId, now: app.now())
                section(Lines.lastResponse(at: response.at.map { Lines.hm($0.date, app.timeZone) })) {
                    if grey, let asOf = detail.asOf {
                        Text(verbatim: Lines.asOf(Lines.hm(asOf.date, app.timeZone)))
                            .font(Theme.meta)
                            .foregroundStyle(Theme.secondary)
                    }
                    text
                        .foregroundStyle(grey ? Theme.secondary : .primary)
                    if response.truncated {
                        Text(verbatim: Lines.lastResponseCut)
                            .font(.footnote)
                            .foregroundStyle(Theme.secondary)
                    }
                }
            }
        } else {
            Text(verbatim: Lines.noLastResponse)
                .font(.body)
                .foregroundStyle(Theme.secondary)
        }
    }

    /// `content` under the heading `title`.
    private func section(_ title: String, @ViewBuilder content: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            heading(title)
            content()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func heading(_ title: String) -> some View {
        Text(verbatim: title)
            .font(.headline)
            .accessibilityAddTraits(.isHeader)
    }

    /// Pinned at the foot: a line shown for 2 s, then Pane and Chat, each at least 44 pt tall (§15), which do nothing
    /// until the fleet has listed the session.
    private func foot(_ session: FleetSession?) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            if let line = notice.text {
                Text(verbatim: line)
                    .font(.footnote)
            }
            // Side by side while their words fit, and one over the other at the text sizes where they do not.
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 8) { footButtons(session) }
                VStack(spacing: 8) { footButtons(session) }
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .panelGlass(in: .rect(cornerRadius: 20))
        .padding(.horizontal, 8)
    }

    /// Pane (`session-pane`) and Chat (`session-chat`), each as wide as its place.
    @ViewBuilder
    private func footButtons(_ session: FleetSession?) -> some View {
        Button {
            openPane(of: session)?()
        } label: {
            Text(verbatim: Lines.pane)
                .frame(maxWidth: .infinity, minHeight: 44)
        }
        .buttonStyle(.bordered)
        .disabled(openPane(of: session) == nil)
        .accessibilityIdentifier("session-pane")
        Button {
            openChat(with: session)?()
        } label: {
            Text(verbatim: Lines.chatAction)
                .font(.body.weight(.semibold))
                .frame(maxWidth: .infinity, minHeight: 44)
        }
        .buttonStyle(.borderedProminent)
        .disabled(openChat(with: session) == nil)
        .accessibilityIdentifier("session-chat")
    }

    // MARK: What John does

    /// Whether the detail is the screen shown, on top of its stack: only then does it push a screen, and take the keys.
    private var isShown: Bool {
        path.last == .session(sessionId)
    }

    /// What Pane does (§6.9): the session's pane, read-only, over the detail, while the detail is the screen shown; `nil`
    /// until the fleet has listed the session, whose host the pane's attach command takes.
    private func openPane(of session: FleetSession?) -> (@MainActor () -> Void)? {
        guard let session else { return nil }
        return {
            guard isShown else { return }
            path.append(.pane(PaneSession(sessionId: sessionId, host: session.host)))
        }
    }

    /// What Chat does (§7.8, C3.4): it asks hera for the session's chat, whatever chat the fleet names for it, and opens it
    /// over the detail while the detail is still the screen shown, titled `Positron item` until it loads for a Positron
    /// session (`ChatOpening.push`); or shows for 2 s why hera did not open one, hera's reason or the offline line. `nil`
    /// until the fleet has listed the session.
    private func openChat(with session: FleetSession?) -> (@MainActor () -> Void)? {
        guard let session, let fleet = app.fleet else { return nil }
        return {
            guard isShown, !opening else { return }
            opening = true
            Task {
                let chatId = await fleet.openChat(session: sessionId)
                opening = false
                if let chatId {
                    guard isShown else { return }
                    ChatOpening.push(.chat(chatId), heldOn: nil, positron: session.positron, app: app, path: $path)
                } else if let line = fleet.line {
                    notice.show(line, sleep: app.sleep)
                }
            }
        }
    }

    /// What the keys do on the detail (§11): C is Chat and P is Pane. Everything else is the window's.
    private func keyCommand(_ action: KeyAction, on session: FleetSession?) -> (@MainActor () -> Void)? {
        switch action {
        case .chat: openChat(with: session)
        case .pane: openPane(of: session)
        default: nil
        }
    }

    /// What the open items are read again on: the ids the fleet lists for the session, and the app's updates.
    private struct OpenItemsSource: Equatable {
        let ids: [String]
        let updates: Int
    }
}

/// Draws `content` again at each tick of the fleet's model (`FleetModel.ticks`), so that the ages and the grey in it follow
/// the clock (C3.7) while the screen around it, a long last response among it, is not drawn again each second.
private struct AtEachTick<Content: View>: View {
    let fleet: FleetModel
    @ViewBuilder let content: () -> Content

    var body: some View {
        let _ = fleet.ticks
        content()
    }
}
