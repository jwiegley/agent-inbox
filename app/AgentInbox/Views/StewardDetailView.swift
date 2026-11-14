import AgentInboxCore
import SwiftUI

/// A steward's detail (§10.5, §10.6; C3.7, C11.10), which the header of a question it asks opens in one tap (§10.7): under
/// Status, its topic, the word and reason of its session as hera gives them, and its STATUS line; its purpose; its open
/// questions, each with its answer bar (`OpenQuestionsView`); TOPIC.md's members; its newest decisions, the newest first
/// as hera serves them, each over its option's text; and its two digests. Digest is the typed one, a held write the strip
/// shows and undoes like any other (`WriteOp.digest`, C3.4), whose answer comes in the steward's chat. Read DIGEST.md
/// asks hera for the file's text, which is read only then (`FleetModel.readDigest(_:)`), and shows it as Markdown. Pinned
/// at the foot is Chat, which opens the chat hera holds for the steward's session by the direct route (§7.8;
/// `FleetModel.openChat(session:)`), or says for 2 s why it could not. The key C does the same (§11), and Escape goes
/// back while something lies under the detail in a stack. In the iPad's columns, beside the stream or the Fleet, the
/// detail leaves the keys to that list, whose C comes to this steward all the same (`columnKeys`,
/// `FleetOpening.keyCommand`), so that one screen holds them.
///
/// The screen is a fleet view (`showsFleet`), and it draws the fleet's model and holds nothing of the fleet itself: the
/// steward's Conductor as the snapshot lists it, else as its detail serves it (`FleetModel.shownConductor`), the
/// detail's members and decisions, the digest John asked for, and the model's line, why the detail's last read failed,
/// or the snapshot's while none is held, as it stands (`FleetModel.shownLine`). What is as of a read of the stewards'
/// files too old is grey and says `as of {time}` (C3.7), and the STATUS line's age and the grey follow the model's
/// ticks. The model is emptied at every purge of Positron text (C1.6, §13.13), which leaves the screen with nothing of
/// the fleet's, DIGEST.md's text included, until it is read again. The open questions' panels stay meanwhile, by their
/// ids alone (`readsOpenItems`), so that a Reply sheet open on a personal question keeps its letter and its condition;
/// their whole copies are `OpenQuestionsView`'s, which forgets them itself.
///
/// The navigation bar's title is the steward's name, but `Positron item` for a steward whose session is a Positron one,
/// and while the fleet holds no snapshot to say whether it is, since iPadOS hands a scene's title to the system (C1.6;
/// `FleetModel.detailTitle`). Every text of hera's shows as it stands, and every other is a `Lines` member (C11.0).
struct StewardDetailView: View {
    let app: InboxApp
    let name: String
    @Binding var path: [Destination]

    /// The steward's open questions as the store held them at the app's last update, never read again at each drawing
    /// (`readsOpenItems`).
    @State private var openQuestions: [Item] = []
    /// A line shown for 2 s over Chat: why the chat could not be opened.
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
        let detail = fleet?.stewardDetails[name]
        let conductor = fleet?.shownConductor(name)
        let session = conductor?.sessionId.flatMap { fleet?.session($0) }
        // What Chat opens, and C with it; `nil` until the fleet has listed the steward.
        let target = fleet?.keyTarget(of: .steward(name))
        return ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if let fleet, let conductor {
                    AtEachTick(fleet: fleet) {
                        if let row = row(of: conductor, session: session, in: fleet) {
                            DetailSection(Lines.status) { status(row) }
                        }
                    }
                    .padding(.horizontal)
                }
                if let line = fleet?.shownLine(of: .steward(name)) {
                    Text(verbatim: line)
                        .font(.footnote)
                        .padding(.horizontal)
                        .accessibilityIdentifier("steward-line")
                }
                if let fleet, let conductor, let purpose = conductor.steward?.purpose {
                    AtEachTick(fleet: fleet) {
                        // TOPIC.md's purpose is one of the steward's own fields, as of the read of the stewards'
                        // files alone: grey by that source, never by its session's host's listing, which greys the
                        // word and the reason under Status, where the row's `as of` is.
                        let grey = row(of: conductor, session: session, in: fleet)?.sourceGrey == true
                        DetailSection(Lines.purpose) {
                            Text(verbatim: purpose)
                                .font(.body)
                                .foregroundStyle(grey ? Theme.secondary : .primary)
                        }
                    }
                    .padding(.horizontal)
                }
                if !openQuestions.isEmpty {
                    VStack(alignment: .leading, spacing: 8) {
                        DetailHeading(Lines.openQuestions)
                            .padding(.horizontal)
                        // Each panel keeps its own margins from the screen's edges, as under a chat.
                        OpenQuestionsView(app: app, items: openQuestions, host: .steward(name), path: $path)
                    }
                }
                if let detail, !detail.members.isEmpty {
                    DetailSection(Lines.membersHeading) { members(detail.members) }
                        .padding(.horizontal)
                }
                if let detail, !detail.decisions.isEmpty {
                    DetailSection(Lines.decisions) { decisions(detail.decisions) }
                        .padding(.horizontal)
                }
                if let fleet, conductor != nil {
                    digests(in: fleet)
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
        .navigationTitle(Text(verbatim: FleetModel.detailTitle(of: .steward(name), in: fleet)))
        .navigationBarTitleDisplayMode(.inline)
        .showsFleet(app, .steward(name))
        .readsOpenItems(fleet?.openItems(of: .steward(name)), of: app, into: $openQuestions)
        .takesKeys(
            in: KeyContext(listFocused: false, itemFocused: true, textFieldActive: false, armed: false),
            front: holdsKeys, active: holdsKeys,
            screen: KeyResponder(commands) { keyCommand($0, on: target) })
    }

    // MARK: What it draws

    /// The steward's row as the Fleet shows it (`ConductorRow`), with `session`, the session its Conductor names as the
    /// snapshot lists it, and that session's host; `nil` while no snapshot is held to count the last post's age from. A steward's line takes no
    /// pass of the scanner's, which is the director's alone.
    private func row(of conductor: Conductor, session: FleetSession?, in fleet: FleetModel) -> ConductorRow? {
        guard let clock = fleet.clock(now: app.now()) else { return nil }
        return ConductorRow.make(
            conductor: conductor, session: session, host: session.flatMap { fleet.host($0.host) },
            sources: fleet.snapshot?.sources, scannerLastPassAt: nil, clock: clock, older: !fleet.servesSessions,
            timeZone: app.timeZone)
    }

    /// Under Status: `+{topic}`; the word of the steward's session, none for a status this build does not know, and its
    /// reason; the steward's line, from its STATUS; and `as of {time}` while the row is grey, with the word, the reason and
    /// the line in the secondary colour, which never says so alone (§15). One element, which VoiceOver reads as the
    /// steward's row in the Fleet (`ConductorRow.accessibilityLabel`).
    private func status(_ row: ConductorRow) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            if let topic = row.topic {
                Text(verbatim: topic)
                    .font(Theme.meta)
                    .foregroundStyle(Theme.secondary)
            }
            Group {
                if let word = row.word {
                    Text(verbatim: word)
                        .font(.headline)
                }
                if let reason = row.reason {
                    Text(verbatim: reason)
                        .font(.body)
                }
                Text(verbatim: row.line)
                    .font(.callout)
            }
            .foregroundStyle(row.grey ? Theme.secondary : .primary)
            if let asOf = row.asOf {
                Text(verbatim: asOf)
                    .font(Theme.meta)
                    .foregroundStyle(Theme.secondary)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: row.accessibilityLabel))
        .accessibilityIdentifier("steward-status")
    }

    /// TOPIC.md's members, each cell as written: `nix-1 · hera · claude`.
    private func members(_ members: [StewardMember]) -> some View {
        ForEach(Array(members.enumerated()), id: \.offset) { _, member in
            Text(verbatim: Lines.member(name: member.name, host: member.host, harness: member.harness))
                .font(.body)
        }
    }

    /// The steward's newest decisions in hera's order, the newest first: each one's line, `D-7 21:40Z · nix-4 A · by John`,
    /// over its option's text as the steward wrote it.
    private func decisions(_ decisions: [StewardDecision]) -> some View {
        ForEach(Array(decisions.enumerated()), id: \.offset) { _, decision in
            VStack(alignment: .leading, spacing: 2) {
                Text(
                    verbatim: Lines.decision(
                        decision.decision, at: Lines.hmZ(decision.at.date), qId: decision.qId, letter: decision.letter,
                        by: decision.by, who: decision.who)
                )
                .font(.body)
                Text(verbatim: decision.option)
                    .font(.callout)
                    .foregroundStyle(Theme.secondary)
            }
        }
    }

    /// The steward's two digests (§10.5, §10.6): Digest (`steward-digest`), the typed one, and Read DIGEST.md
    /// (`steward-read-digest`), each at least 44 pt tall (§15); then what the model holds of DIGEST.md once John has asked
    /// for it: its text through `MarkdownView`, `DIGEST.md cut at 32 KB` under a text hera cut, `No DIGEST.md` for a
    /// steward that has none, or why the ask failed, hera's reason or the offline line as it stands
    /// (`steward-digest-failed`), here beside the button that asked. An ask hera refused with a wait is still on its
    /// way: the model makes it again when the wait ends (`FleetModel.readDigest`).
    private func digests(in fleet: FleetModel) -> some View {
        let digest = fleet.digests[name]
        return VStack(alignment: .leading, spacing: 8) {
            // Side by side while their words fit, and one over the other at the text sizes where they do not.
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 8) { digestButtons(fleet, reading: digest == .loading) }
                VStack(spacing: 8) { digestButtons(fleet, reading: digest == .loading) }
            }
            switch digest {
            case .text(let digest)?:
                MarkdownView(digest.text)
                    // An element of its own that keeps its texts as elements under it.
                    .accessibilityElement(children: .contain)
                    .accessibilityIdentifier("steward-digest-text")
                if digest.truncated {
                    Text(verbatim: Lines.digestCut)
                        .font(.footnote)
                        .foregroundStyle(Theme.secondary)
                }
            case .absent?:
                Text(verbatim: Lines.noDigest)
                    .font(.body)
                    .foregroundStyle(Theme.secondary)
            case .failed(let line)?:
                Text(verbatim: line)
                    .font(.footnote)
                    .accessibilityIdentifier("steward-digest-failed")
            case .loading?, nil:
                EmptyView()
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// Digest and Read DIGEST.md, each as wide as its place; the second does nothing more while a read is on its way,
    /// `reading`.
    @ViewBuilder
    private func digestButtons(_ fleet: FleetModel, reading: Bool) -> some View {
        Button {
            typeDigest()
        } label: {
            Text(verbatim: Lines.stewardDigest)
                .frame(maxWidth: .infinity, minHeight: 44)
        }
        .buttonStyle(.bordered)
        .accessibilityIdentifier("steward-digest")
        Button {
            Task { await fleet.readDigest(name) }
        } label: {
            Text(verbatim: Lines.readDigest)
                .frame(maxWidth: .infinity, minHeight: 44)
        }
        .buttonStyle(.bordered)
        .disabled(reading)
        .accessibilityIdentifier("steward-read-digest")
    }

    /// Pinned at the foot (`DetailFoot`): a line shown for 2 s, then Chat (`steward-chat`), at least 44 pt tall (§15),
    /// which does nothing until the fleet has listed the steward.
    private func foot(_ target: FleetKeyTarget?) -> some View {
        DetailFoot(notice: notice) {
            DetailChatButton(identifier: "steward-chat", chat: openChat(with: target))
        }
    }

    // MARK: What John does

    /// Whether the detail is the screen shown, on top of its stack: only then does it push a screen.
    private var isShown: Bool {
        path.last == .steward(name)
    }

    /// Whether the keys act on the detail (§11): while it is the screen shown, but beside the stream or the Fleet in
    /// the iPad's columns, whose list holds them there (`SplitColumns.keys`).
    private var holdsKeys: Bool {
        isShown && !keys.listHolds
    }

    /// The steward's Digest (`POST /v1/stewards/{name}/digest`, C3.4), as slice 1 built it: held, with no item, its line
    /// and Undo on the strip.
    private func typeDigest() {
        guard let flow = app.flow else { return }
        Task { _ = await flow.write(.digest(steward: name)) }
    }

    /// What Chat does (§7.8, C3.4), as on every detail (`FleetOpening.chat`): it asks hera for the chat of the steward's
    /// session, whatever chat the fleet names for it, and opens it over the detail while the detail is still the screen
    /// shown, titled `Positron item` until it loads for a Positron session; or shows for 2 s why hera did not open one,
    /// hera's reason or the offline line, and for a steward with no session that it has none to chat with. `nil` until
    /// the fleet has listed the steward (`FleetModel.keyTarget`).
    private func openChat(with target: FleetKeyTarget?) -> (@MainActor () -> Void)? {
        guard let target else { return nil }
        return FleetOpening.chat(
            with: target.chatSession, positron: target.positron, from: .steward(name), app: app, path: $path,
            opening: $opening, line: notice)
    }

    /// What the keys do on the detail (§11): C is Chat, and Escape goes back while something lies under the detail in
    /// a stack (`SplitColumns.Keys.escapeGoesBack`). Everything else is the window's.
    private func keyCommand(_ action: KeyAction, on target: FleetKeyTarget?) -> (@MainActor () -> Void)? {
        switch action {
        case .chat: openChat(with: target)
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
