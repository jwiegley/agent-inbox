import AgentInboxCore
import SwiftUI

/// A steward's detail (§10.5, §10.6; C3.7, C11.10), which the header of a question it asks opens in one tap (§10.7): under
/// Status, its topic, the word and reason of its session as hera gives them, and its STATUS line; its purpose; its open
/// questions, each with its answer bar (`OpenQuestionsView`); TOPIC.md's members; its newest decisions, the newest first
/// as hera serves them, each over its option's text; and its two digests. Digest is the typed one, a held write the strip
/// shows and undoes like any other (`WriteOp.digest`, C3.4), whose answer comes in the steward's chat. Read DIGEST.md
/// asks hera for the file's text, which is read only then (`FleetModel.readDigest(_:)`), and shows it as Markdown. Pinned
/// at the foot is Chat, which opens the chat hera holds for the steward's session by the direct route (§7.8;
/// `FleetModel.openChat(session:)`), or says for 2 s why it could not. The key C does the same (§11), in the iPad's detail
/// column too, where the detail lies over the question it was opened from.
///
/// The screen is a fleet view (`showsFleet`), and it draws the fleet's model and holds nothing of the fleet itself: the
/// steward's Conductor as the snapshot lists it, else as its detail serves it, the detail's members and decisions, the
/// digest John asked for, and the model's line, why the detail's last read failed, as it stands. What is as of a read of the
/// stewards' files too old is grey and says `as of {time}` (C3.7), and the STATUS line's age and the grey follow the
/// model's ticks. The model is emptied at every purge of Positron text (C1.6, §13.13), which leaves the screen with
/// nothing, DIGEST.md's text included, until it is read again; only the open questions' whole copies are held elsewhere,
/// by `OpenQuestionsView`, which forgets them itself.
///
/// The navigation bar's title is the steward's name, but `Positron item` for a steward whose session is a Positron one,
/// and while the fleet holds no snapshot to say whether it is, since iPadOS hands a scene's title to the system (C1.6).
/// Every text of hera's shows as it stands, and every other is a `Lines` member (C11.0).
struct StewardDetailView: View {
    let app: InboxApp
    let name: String
    @Binding var path: [Destination]

    /// The steward's open questions as the store held them at the app's last update, never read again at each drawing.
    @State private var openQuestions: [Item] = []
    /// A line shown for 2 s over Chat: why the chat could not be opened.
    @State private var notice = TransientLine()
    /// Whether a chat is being opened, so that a second tap opens nothing more.
    @State private var opening = false
    /// The screen's commands, which its keys and the menu bar read as they act (§11).
    @State private var commands = ScreenCommands()

    var body: some View {
        let fleet = app.fleet
        let detail = fleet?.stewardDetails[name]
        let conductor = fleet?.conductor(name) ?? detail?.conductor
        let session = conductor?.sessionId.flatMap { fleet?.session($0) }
        return ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if let fleet, let conductor {
                    AtEachTick(fleet: fleet) {
                        if let row = row(of: conductor, session: session, in: fleet) {
                            section(Lines.status) { status(row) }
                        }
                    }
                    .padding(.horizontal)
                }
                if let line = fleet?.detailLines[.steward(name)] {
                    Text(verbatim: line)
                        .font(.footnote)
                        .padding(.horizontal)
                }
                if let fleet, let conductor, let purpose = conductor.steward?.purpose {
                    AtEachTick(fleet: fleet) {
                        // TOPIC.md's purpose is one of the steward's own fields, grey as its row is, whose `as of` is
                        // under Status.
                        let grey = row(of: conductor, session: session, in: fleet)?.grey == true
                        section(Lines.purpose) {
                            Text(verbatim: purpose)
                                .font(.body)
                                .foregroundStyle(grey ? Theme.secondary : .primary)
                        }
                    }
                    .padding(.horizontal)
                }
                if !openQuestions.isEmpty {
                    VStack(alignment: .leading, spacing: 8) {
                        heading(Lines.openQuestions)
                            .padding(.horizontal)
                        // Each panel keeps its own margins from the screen's edges, as under a chat.
                        OpenQuestionsView(app: app, items: openQuestions, host: .steward(name), path: $path)
                    }
                }
                if let detail, !detail.members.isEmpty {
                    section(Lines.membersHeading) { members(detail.members) }
                        .padding(.horizontal)
                }
                if let detail, !detail.decisions.isEmpty {
                    section(Lines.decisions) { decisions(detail.decisions) }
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
        .safeAreaBar(edge: .bottom) { foot(conductor, positron: session?.positron == true) }
        .navigationTitle(Text(verbatim: title(of: session, in: fleet)))
        .navigationBarTitleDisplayMode(.inline)
        .showsFleet(app, .steward(name))
        // The open questions follow the steward's list of them and the app's updates, each of which follows every change to
        // the items.
        .onChange(
            of: OpenQuestionsSource(ids: conductor?.steward?.openQuestions ?? [], updates: app.updates), initial: true
        ) { _, source in
            openQuestions = app.items(ids: source.ids)
        }
        .takesKeys(
            in: KeyContext(listFocused: false, itemFocused: true, textFieldActive: false, armed: false),
            front: isShown, active: isShown,
            screen: KeyResponder(commands) { keyCommand($0, on: conductor, positron: session?.positron == true) })
    }

    // MARK: What it draws

    /// The steward's row as the Fleet shows it (`ConductorRow`), with `session`, the session its Conductor names as the
    /// snapshot lists it; `nil` while no snapshot is held to count the last post's age from. A steward's line takes no
    /// pass of the scanner's, which is the director's alone.
    private func row(of conductor: Conductor, session: FleetSession?, in fleet: FleetModel) -> ConductorRow? {
        guard let clock = fleet.clock(now: app.now()) else { return nil }
        return ConductorRow.make(
            conductor: conductor, session: session, sources: fleet.snapshot?.sources, scannerLastPassAt: nil, clock: clock,
            older: !fleet.servesSessions, timeZone: app.timeZone)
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

    /// The navigation bar's title: the steward's name; and `Positron item` for a steward whose session, `session`, is a
    /// Positron one, and while the fleet holds no snapshot to say whether it is (C1.6).
    private func title(of session: FleetSession?, in fleet: FleetModel?) -> String {
        guard fleet?.snapshot != nil, session?.positron != true else { return Lines.positronItem }
        return name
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
    /// for it: its text through `MarkdownView`, `DIGEST.md cut at 32 KB` under a text hera cut, or `No DIGEST.md` for a
    /// steward that has none. A read that failed says why on the model's line, above.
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

    /// Pinned at the foot: a line shown for 2 s, then Chat (`steward-chat`), at least 44 pt tall (§15), which does nothing
    /// until the fleet has listed the steward.
    private func foot(_ conductor: Conductor?, positron: Bool) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            if let line = notice.text {
                Text(verbatim: line)
                    .font(.footnote)
            }
            Button {
                openChat(with: conductor, positron: positron)?()
            } label: {
                Text(verbatim: Lines.chatAction)
                    .font(.body.weight(.semibold))
                    .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.borderedProminent)
            .disabled(openChat(with: conductor, positron: positron) == nil)
            .accessibilityIdentifier("steward-chat")
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .panelGlass(in: .rect(cornerRadius: 20))
        .padding(.horizontal, 8)
    }

    // MARK: What John does

    /// Whether the detail is the screen shown, on top of its stack: only then does it push a screen, and take the keys.
    private var isShown: Bool {
        path.last == .steward(name)
    }

    /// The steward's Digest (`POST /v1/stewards/{name}/digest`, C3.4), as slice 1 built it: held, with no item, its line
    /// and Undo on the strip.
    private func typeDigest() {
        guard let flow = app.flow else { return }
        Task { _ = await flow.write(.digest(steward: name)) }
    }

    /// What Chat does (§7.8, C3.4), as on a session's detail: it asks hera for the chat of the steward's session, whatever
    /// chat the fleet names for it, and opens it over the detail while the detail is still the screen shown, titled
    /// `Positron item` until it loads for a Positron session (`ChatOpening.push`); or shows for 2 s why hera did not open
    /// one, hera's reason or the offline line, and for a steward with no session that it has none to chat with
    /// (`FleetModel.openChat(session:)`). `nil` until the fleet has listed the steward.
    private func openChat(with conductor: Conductor?, positron: Bool) -> (@MainActor () -> Void)? {
        guard let conductor, let fleet = app.fleet else { return nil }
        return {
            guard isShown, !opening else { return }
            opening = true
            Task {
                let chatId = await fleet.openChat(session: conductor.sessionId)
                opening = false
                if let chatId {
                    guard isShown else { return }
                    ChatOpening.push(.chat(chatId), heldOn: nil, positron: positron, app: app, path: $path)
                } else if let line = fleet.line {
                    notice.show(line, sleep: app.sleep)
                }
            }
        }
    }

    /// What the keys do on the detail (§11): C is Chat. Everything else is the window's.
    private func keyCommand(_ action: KeyAction, on conductor: Conductor?, positron: Bool) -> (@MainActor () -> Void)? {
        switch action {
        case .chat: openChat(with: conductor, positron: positron)
        default: nil
        }
    }

    /// What the open questions are read again on: the ids the fleet lists for the steward, and the app's updates.
    private struct OpenQuestionsSource: Equatable {
        let ids: [String]
        let updates: Int
    }
}
