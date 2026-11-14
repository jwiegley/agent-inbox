import AgentInboxCore
import SwiftUI

/// A session's detail (§10.6; C3.7, C11.10), which the header of an item it asks opens in one tap (§10.7): its title, its
/// host and role, its word and reason as hera gives them, and how long since it last did anything; what it is doing; its
/// open items, each with its answer bar (`OpenQuestionsView`); and its whole last response, as Markdown when hera says it
/// is, with its time. Pinned at the foot are Pane, the session's pane, read-only (§6.9), and Chat, which opens the chat
/// hera holds for the session by the direct route (§7.8; `FleetModel.openChat(session:)`), or says for 2 s why it could
/// not. The keys P and C do the same (§11), and Escape goes back while something lies under the detail in a stack. In
/// the iPad's columns, beside the stream or the Fleet, the detail leaves the keys to that list, whose C and P come to
/// this session all the same (`columnKeys`, `FleetOpening.keyCommand`), so that one screen holds them.
///
/// The screen is a fleet view (`showsFleet`), and it draws the fleet's model and holds nothing of the fleet itself: the
/// session as the snapshot lists it, else as its detail last served it (`FleetModel.shownSession`), and the model's
/// line, why the detail's last read failed, as it stands (`FleetModel.shownLine`). What is as of a listing or a read too
/// old is grey and says `as of {time}` (C3.7), the text under Doing among it once the detail's own reply is that far
/// behind the snapshot (`FleetModel.detailDoing`), and the ages and the grey follow the model's ticks. The model is emptied
/// at every purge of Positron text (C1.6, §13.13), which leaves the screen with nothing of the fleet's until it is read
/// again. The open items' panels stay meanwhile, by their ids alone (`readsOpenItems`), so that a sheet open on a
/// personal item is not closed under John; their whole copies are `OpenQuestionsView`'s, which forgets them itself.
///
/// The navigation bar's title is the session's, but `Positron item` for a Positron session, and until the fleet has said
/// which it is, since iPadOS hands a scene's title to the system (C1.6; `FleetModel.detailTitle`); the content shows the
/// title whole. Every text of hera's shows as it stands, and every other is a `Lines` member (C11.0).
struct SessionDetailView: View {
    let app: InboxApp
    let sessionId: String
    @Binding var path: [Destination]

    /// The session's open items as the store held them at the app's last update, never read again at each drawing
    /// (`readsOpenItems`).
    @State private var openItems: [Item] = []
    /// A line shown for 2 s over Pane and Chat: why the chat could not be opened.
    @State private var notice = TransientLine()
    /// Whether a chat is being opened, so that a second tap opens nothing more.
    @State private var opening = false
    /// The screen's commands, which its keys and the menu bar read as they act (§11).
    @State private var commands = ScreenCommands()
    /// Who holds the keys in the window: where the list beside the detail does, the detail leaves them to it.
    @Environment(\.columnKeys) private var keys
    /// Pops the detail off the stack it was pushed on (`goBack(by:)`).
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        let fleet = app.fleet
        let detail = fleet?.sessionDetails[sessionId]
        // The snapshot's row before the detail's own copy, which is as of the detail's read (`shownSession`).
        let session = fleet?.shownSession(sessionId)
        // What Chat and Pane open, and C and P with them; `nil` until the fleet has listed the session.
        let target = fleet?.keyTarget(of: .session(sessionId))
        return ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if let fleet, session != nil {
                    AtEachTick(fleet: fleet) {
                        if let row = row(in: fleet) {
                            head(row)
                        }
                    }
                    .padding(.horizontal)
                }
                if let line = fleet?.shownLine(of: .session(sessionId)) {
                    Text(verbatim: line)
                        .font(.footnote)
                        .padding(.horizontal)
                        .accessibilityIdentifier("session-line")
                }
                if let fleet, session != nil, detail?.doing != nil {
                    AtEachTick(fleet: fleet) {
                        if let doing = fleet.detailDoing(of: sessionId, now: app.now(), timeZone: app.timeZone) {
                            DetailSection(Lines.doingHeading) {
                                if let asOf = doing.asOf {
                                    Text(verbatim: asOf)
                                        .font(Theme.meta)
                                        .foregroundStyle(Theme.secondary)
                                        .accessibilityIdentifier("session-doing-as-of")
                                }
                                Text(verbatim: doing.text)
                                    .font(.body)
                                    .foregroundStyle(doing.grey ? Theme.secondary : .primary)
                                    .accessibilityIdentifier("session-doing")
                            }
                        }
                    }
                    .padding(.horizontal)
                }
                if !openItems.isEmpty {
                    VStack(alignment: .leading, spacing: 8) {
                        DetailHeading(Lines.openItems)
                            .padding(.horizontal)
                        // Each panel keeps its own margins from the screen's edges, as under a chat.
                        OpenQuestionsView(app: app, items: openItems, host: .session(sessionId), path: $path)
                    }
                }
                if let fleet, let detail {
                    LastResponseView(
                        app: app, fleet: fleet, sessionId: sessionId, detail: detail, identifier: "session-last-response")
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
        .safeAreaBar(edge: .bottom) { foot(target) }
        .navigationTitle(Text(verbatim: FleetModel.detailTitle(of: .session(sessionId), in: fleet)))
        .navigationBarTitleDisplayMode(.inline)
        .showsFleet(app, .session(sessionId))
        .readsOpenItems(fleet?.openItems(of: .session(sessionId)), of: app, into: $openItems)
        .takesKeys(
            in: KeyContext(listFocused: false, itemFocused: true, textFieldActive: false, armed: false),
            front: holdsKeys, active: holdsKeys, screen: KeyResponder(commands) { keyCommand($0, on: target) })
    }

    // MARK: What it draws

    /// The session's row as the Fleet shows it (`FleetModel.detailRow`), without the on-screen read's line, since the
    /// detail shows what the session does under its own heading; `nil` while no snapshot is held to count its age from.
    private func row(in fleet: FleetModel) -> FleetRow? {
        fleet.detailRow(of: sessionId, now: app.now(), timeZone: app.timeZone)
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
                    .accessibilityIdentifier("session-as-of")
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// The host, the role's mark for the director, a steward or a conductor, and the age since the session's last activity.
    @ViewBuilder
    private func marks(_ row: FleetRow) -> some View {
        Text(verbatim: row.host)
            .accessibilityIdentifier("session-host")
        if let role = row.roleMark {
            Text(verbatim: role)
        }
        if let age = row.age {
            Text(verbatim: age)
                .accessibilityIdentifier("session-age")
        }
    }

    /// Pinned at the foot (`DetailFoot`): a line shown for 2 s, then Pane and Chat, each at least 44 pt tall (§15), which
    /// do nothing until the fleet has listed the session.
    private func foot(_ target: FleetKeyTarget?) -> some View {
        DetailFoot(notice: notice) {
            // Side by side while their words fit, and one over the other at the text sizes where they do not.
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 8) { footButtons(target) }
                VStack(spacing: 8) { footButtons(target) }
            }
        }
    }

    /// Pane (`session-pane`) and Chat (`session-chat`), each as wide as its place.
    @ViewBuilder
    private func footButtons(_ target: FleetKeyTarget?) -> some View {
        Button {
            openPane(of: target)?()
        } label: {
            Text(verbatim: Lines.pane)
                .frame(maxWidth: .infinity, minHeight: 44)
        }
        .buttonStyle(.bordered)
        .disabled(openPane(of: target) == nil)
        .accessibilityIdentifier("session-pane")
        DetailChatButton(identifier: "session-chat", chat: openChat(with: target))
    }

    // MARK: What John does

    /// Whether the detail is the screen shown, on top of its stack: only then does it push a screen.
    private var isShown: Bool {
        path.last == .session(sessionId)
    }

    /// Whether the keys act on the detail (§11): while it is the screen shown, but beside the stream or the Fleet in
    /// the iPad's columns, whose list holds them there (`SplitColumns.keys`).
    private var holdsKeys: Bool {
        isShown && !keys.listHolds
    }

    /// What Pane does (§6.9): the session's pane, read-only, over the detail, while the detail is the screen shown; `nil`
    /// until the fleet has listed the session, whose host the pane's attach command takes (`FleetModel.keyTarget`).
    private func openPane(of target: FleetKeyTarget?) -> (@MainActor () -> Void)? {
        guard let pane = target?.pane else { return nil }
        return {
            guard isShown else { return }
            path.append(.pane(pane))
        }
    }

    /// What Chat does (§7.8, C3.4), as on every detail (`FleetOpening.chat`): it asks hera for the session's chat, whatever
    /// chat the fleet names for it, and opens it over the detail while the detail is still the screen shown, titled
    /// `Positron item` until it loads for a Positron session; or shows for 2 s why hera did not open one, hera's reason or
    /// the offline line. `nil` until the fleet has listed the session.
    private func openChat(with target: FleetKeyTarget?) -> (@MainActor () -> Void)? {
        guard let target else { return nil }
        return FleetOpening.chat(
            with: target.chatSession, positron: target.positron, from: .session(sessionId), app: app, path: $path,
            opening: $opening, line: notice)
    }

    /// What the keys do on the detail (§11): C is Chat and P is Pane, and Escape goes back while something lies under
    /// the detail in a stack (`SplitColumns.Keys.escapeGoesBack`). Everything else is the window's.
    private func keyCommand(_ action: KeyAction, on target: FleetKeyTarget?) -> (@MainActor () -> Void)? {
        switch action {
        case .chat: openChat(with: target)
        case .pane: openPane(of: target)
        case .escape: isShown ? keys.escapeGoesBack(depth: path.count).map { back in { goBack(by: back) } } : nil
        default: nil
        }
    }

    /// Goes back from the detail to the screen under it, as Core says it does where it is (`SplitColumns.Back`): on a
    /// stack by coming off the end of its path, and pushed over another screen in the iPad's columns by its own
    /// `dismiss`, as a chat goes back there (`ChatView.goBack()`).
    private func goBack(by back: SplitColumns.Back) {
        switch back {
        case .dismiss: dismiss()
        case .cutPath: path.removeLast()
        }
    }
}
