import AgentInboxCore
import SwiftUI

/// A part of the Fleet that an entry of the iPad's sidebar names (§11): Needs you, Stewards and conductors, Topics or
/// Hosts. Each shows the Fleet, scrolled to that part.
enum FleetPart: Hashable {
    case needsYou, conductors, topics, hosts
}

/// The Fleet (§10.1 to §10.5; C3.7, C10.2), the app's second root beside the stream: one tap from the Inbox's toolbar on
/// the iPhone, and on the iPad the content column of the sidebar's Fleet group. Under the strip about John's latest write
/// it is one list: the header line, the feed's own health; why the snapshot's last read, or the last chat asked for,
/// failed, while the model has such a line; then `Needs you {n}`, every session whose word is Needs you, each with its
/// host; `Stewards and conductors`; `Topics`, with `Topics cut at 8 KB` while agent-mail cut its text; and each host's
/// `Sessions · {host}` over its line, its sessions and, closed at first, `Stopped {n} ›`. A session's row opens its
/// detail, a steward's row the steward's and the director's row its session's, and a topic's row the topic's screen. The
/// search keeps what contains its text (`FleetSections.matching`), and a pull reads the snapshot again.
///
/// Against an older gateway, whose snapshot serves no sessions (C3.7 "An older gateway"), it is slice 1's conductors
/// list: `Stewards and conductors` alone, each conductor's name over its role, its host and whether it runs, a tap
/// opening its chat once hera holds it (C3.4), and Digest beside a steward's, a held write with no item that the strip
/// shows and undoes like any other.
///
/// The screen is a fleet view (`showsFleet`), and it draws the fleet's model and holds nothing of the fleet itself. Which
/// session stands where is `FleetSections`', and what each row shows `FleetRow`'s, `ConductorRow`'s and `TopicRow`'s:
/// the view decides nothing. It tells the model the session rows it has on screen, in the list's order, as each comes
/// and goes, and none once the screen itself has gone, so that hera is asked for the said and doing lines of those rows
/// alone (`FleetModel.rowsShown(_:by:)`). It reads the model's ticks, so its header, its ages and its grey follow the
/// clock (C3.7). The model is emptied at every purge of Positron text (C1.6, §13.13), which leaves the list with its
/// header alone until the snapshot is read again. Every text of the gateway's shows as it stands, and every other is a
/// `Lines` member (C11.0).
struct FleetView: View {
    let app: InboxApp
    @Binding var path: [Destination]
    /// The part the iPad's sidebar asked for, which the list scrolls to; `nil` on the iPhone, whose Fleet opens at its top.
    var part: FleetPart? = nil
    /// The screen the iPad's detail column shows beside the Fleet, whose row is the list's selection; `nil` on the
    /// iPhone, whose Fleet is alone on its screen.
    var shown: Destination? = nil

    /// This view's name for the model, which keeps each Fleet view's rows on screen apart.
    @State private var viewID = UUID()
    @State private var query = ""
    /// The hosts whose stopped sessions John has opened; each group is closed at first.
    @State private var expanded: Set<String> = []
    /// Which session rows are on screen, and whether the screen itself is.
    @State private var onScreen = RowsOnScreen()
    /// Whether a conductor's chat is being opened, against an older gateway, so that a second tap opens nothing more.
    @State private var opening = false

    /// The id of the header line, the list's first row, which the sidebar's Needs you scrolls to: the Fleet at its top.
    private static let top = "fleet-top"
    /// The identifiers of the three headings that are no host's: a test finds each by its own, and the list scrolls to it.
    private static let needsYouHeading = "fleet-section-needsYou"
    private static let conductorsHeading = "fleet-section-conductors"
    private static let topicsHeading = "fleet-section-topics"

    var body: some View {
        let fleet = app.fleet
        // Read at each drawing, so that the header, the ages and the grey are drawn again at each tick (C3.7).
        let _ = fleet?.ticks
        let clock = fleet?.clock(now: app.now())
        let sections = fleet?.snapshot.map { FleetSections.make($0).matching(query) }
        let order = sections.map { ($0.needsYou + $0.others).map(\.id) } ?? []
        return ScrollViewReader { proxy in
            List(selection: selection) {
                header(fleet, clock)
                if let line = fleet?.line {
                    Text(verbatim: line)
                        .font(.footnote)
                }
                if let fleet, let clock, let sections {
                    if fleet.servesSessions {
                        served(sections, in: fleet, clock: clock, order: order)
                    } else {
                        heading(Lines.stewardsAndConductors, Self.conductorsHeading)
                        ForEach(sections.conductors, id: \.name) { conductor in
                            olderRow(conductor)
                        }
                    }
                }
            }
            .listStyle(.plain)
            .onChange(of: PartAsked(part: part, drawn: sections != nil), initial: true) { _, asked in
                scroll(proxy, to: asked, in: sections)
            }
        }
        .navigationTitle(Text(verbatim: Lines.fleet))
        .navigationBarTitleDisplayMode(.inline)
        .searchable(text: $query.notingKeys, prompt: Text(verbatim: Lines.search))
        .refreshable { await app.fleet?.refresh() }
        .safeAreaBar(edge: .top) {
            StripView(app: app)
                .padding(.horizontal)
        }
        .showsFleet(app, .fleet)
        .onChange(of: order) { _, order in tell(order) }
        .onAppear {
            onScreen.shown = true
            tell(order)
        }
        .onDisappear {
            onScreen.shown = false
            tell(order)
        }
    }

    // MARK: What the list shows

    /// The header line (`fleet-header`), one element that reads its segments joined by ` · ` (`FleetHeader`, C10.2).
    private func header(_ fleet: FleetModel?, _ clock: FleetClock?) -> some View {
        let segments = FleetHeader.segments(
            connection: app.connection, refusal: app.refusalLine, snapshot: fleet?.snapshot, health: app.health,
            clock: clock, timeZone: app.timeZone, now: app.now())
        return Text(verbatim: FreshnessLine.text(segments))
            .font(.footnote)
            .foregroundStyle(Theme.secondary)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityIdentifier("fleet-header")
            .id(Self.top)
    }

    /// The sections of a snapshot that serves the sessions (C3.7's sections), as `sections` has them.
    @ViewBuilder
    private func served(_ sections: FleetSections, in fleet: FleetModel, clock: FleetClock, order: [String]) -> some View {
        let snapshot = fleet.snapshot
        heading(Lines.needsYou(sections.needsYou.count), Self.needsYouHeading)
        ForEach(sections.needsYou) { session in
            sessionRow(session, showsHost: true, in: fleet, clock: clock, order: order)
        }
        heading(Lines.stewardsAndConductors, Self.conductorsHeading)
        ForEach(sections.conductors, id: \.name) { conductor in
            conductorRow(conductor, in: fleet, clock: clock)
        }
        heading(Lines.topics, Self.topicsHeading)
        ForEach(sections.topics, id: \.channel) { topic in
            let row = TopicRow.make(topic: topic, sources: snapshot?.sources, clock: clock, timeZone: app.timeZone)
            TopicRowView(row: row) { open(.topic(topic.channel)) }
                .tag(Destination.topic(topic.channel))
        }
        if snapshot?.sources?.channels?.truncated == true {
            Text(verbatim: Lines.topicsCut)
                .font(.footnote)
                .foregroundStyle(Theme.secondary)
        }
        ForEach(sections.hosts, id: \.host.host) { section in
            hostHeading(section.host)
            ForEach(section.sessions) { session in
                sessionRow(session, showsHost: false, in: fleet, clock: clock, order: order)
            }
            if !section.stopped.isEmpty {
                stoppedGroup(section, in: fleet, clock: clock, order: order)
            }
        }
    }

    /// A section's heading, which VoiceOver reads as a header, found by `identifier`, which is also what the list
    /// scrolls to for the sidebar's entry of that part.
    private func heading(_ title: String, _ identifier: String) -> some View {
        headingText(title, identifier)
            .id(identifier)
    }

    /// A host's heading, `Sessions · {host}`, with its line under it while it has one: its reach while unreachable and
    /// its archived sessions (`HostLine`).
    private func hostHeading(_ host: FleetHost) -> some View {
        let identifier = Self.hostHeading(host.host)
        return VStack(alignment: .leading, spacing: 2) {
            headingText(Lines.sessionsOn(host.host), identifier)
            if let line = HostLine.make(host, timeZone: app.timeZone) {
                Text(verbatim: line)
                    .font(.footnote)
                    .foregroundStyle(Theme.secondary)
            }
        }
        .id(identifier)
    }

    private func headingText(_ title: String, _ identifier: String) -> some View {
        Text(verbatim: title)
            .font(.footnote.weight(.semibold))
            .foregroundStyle(Theme.secondary)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityAddTraits(.isHeader)
            .accessibilityIdentifier(identifier)
    }

    /// The identifier of the heading of `host`'s sessions.
    private static func hostHeading(_ host: String) -> String {
        "fleet-section-host-\(host)"
    }

    /// A session's row (`FleetRow`), with what the on-screen read last served of it, which opens the session's detail.
    /// The model hears of the row as it comes on screen and as it goes.
    private func sessionRow(
        _ session: FleetSession, showsHost: Bool, in fleet: FleetModel, clock: FleetClock, order: [String]
    ) -> some View {
        let row = FleetRow.make(
            session: session, host: fleet.snapshot?.hosts?.first { $0.host == session.host }, read: fleet.reads[session.id],
            readAt: fleet.readsAt[session.id], clock: clock, timeZone: app.timeZone)
        return FleetSessionRowView(row: row, showsHost: showsHost) { open(.session(session.id)) }
            .tag(Destination.session(session.id))
            .onAppear {
                onScreen.ids.insert(session.id)
                tell(order)
            }
            .onDisappear {
                onScreen.ids.remove(session.id)
                tell(order)
            }
    }

    /// The director's or a steward's row (`ConductorRow`), with the session its Conductor names as the snapshot lists
    /// it, and for the director the scanner's last pass, from the health snapshot. A steward's opens the steward's
    /// detail, whether or not the steward has a session; the director's its session's detail, and with no session the
    /// row is no button.
    @ViewBuilder
    private func conductorRow(_ conductor: Conductor, in fleet: FleetModel, clock: FleetClock) -> some View {
        let row = ConductorRow.make(
            conductor: conductor, session: conductor.sessionId.flatMap { fleet.session($0) }, sources: fleet.snapshot?.sources,
            scannerLastPassAt: app.health?.scanner?.lastPassAt, clock: clock, older: false, timeZone: app.timeZone)
        if let destination = row.isSteward ? .steward(row.name) : row.sessionId.map(Destination.session) {
            ConductorRowView(row: row, open: { open(destination) })
                .tag(destination)
        } else {
            ConductorRowView(row: row, open: nil)
        }
    }

    /// A host's stopped sessions (§10.1), closed at first, as the stream draws an unreachable host's items: its label,
    /// `Stopped {n} ›`, carries the identifier `fleet-stopped-{host}`.
    private func stoppedGroup(
        _ section: FleetSections.HostSection, in fleet: FleetModel, clock: FleetClock, order: [String]
    ) -> some View {
        let host = section.host.host
        let open = Binding(
            get: { expanded.contains(host) },
            set: { open in
                if open {
                    expanded.insert(host)
                } else {
                    expanded.remove(host)
                }
            })
        return DisclosureGroup(isExpanded: open) {
            ForEach(section.stopped) { session in
                sessionRow(session, showsHost: false, in: fleet, clock: clock, order: order)
            }
        } label: {
            // In a list, only the disclosure group's chevron opens it, so a tap on its label opens it too.
            Text(verbatim: Lines.stoppedGroup(section.stopped.count))
                .font(Theme.asker)
                .foregroundStyle(Theme.secondary)
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .contentShape(Rectangle())
                .onTapGesture { withAnimation(Theme.fade) { open.wrappedValue.toggle() } }
                .accessibilityIdentifier("fleet-stopped-\(host)")
        }
    }

    // MARK: An older gateway's list (C3.7 "An older gateway")

    /// A conductor's name over its line, a button that opens its chat, and a steward's Digest beside them: slice 1's row.
    private func olderRow(_ conductor: Conductor) -> some View {
        HStack(spacing: 12) {
            // A plain-styled button, so that VoiceOver reads the row as one and Full Keyboard Access can reach it (ruling on
            // Task 36's conductor rows); the bordered Digest beside it stays a control of its own.
            Button {
                openChat(with: conductor)
            } label: {
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: conductor.name)
                        .font(.headline)
                    Text(verbatim: Lines.conductor(role: conductor.role, host: conductor.host, running: conductor.running))
                        .font(.footnote)
                        .foregroundStyle(Theme.secondary)
                }
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityIdentifier("conductor-\(conductor.name)")
            if conductor.role == "steward" {
                Button {
                    digest(conductor)
                } label: {
                    Text(verbatim: Lines.stewardDigest)
                        .frame(minWidth: 44, minHeight: 44)
                }
                .buttonStyle(.bordered)
            }
        }
    }

    /// Opens the chat with `conductor` over this screen, once hera holds it (`FleetModel.openChat(session:)`); else the
    /// model's line says why, on the list.
    private func openChat(with conductor: Conductor) {
        guard let fleet = app.fleet, !opening, isShown else { return }
        opening = true
        Task {
            let chatId = await fleet.openChat(session: conductor.sessionId)
            opening = false
            if let chatId, isShown { path.append(.chat(chatId)) }
        }
    }

    /// The steward's Digest (`POST /v1/stewards/{name}/digest`): held, with no item, its line and Undo on the strip.
    private func digest(_ steward: Conductor) {
        guard let flow = app.flow else { return }
        Task { _ = await flow.write(.digest(steward: steward.name)) }
    }

    // MARK: What John does

    /// Whether the Fleet is the screen shown, on top of its stack: only then does it open a screen, so that a second tap,
    /// made while the push of the first is still moving in, opens nothing more. On the iPad its path is itself alone,
    /// beside what the detail column shows.
    private var isShown: Bool {
        path.last == .fleet
    }

    /// Opens `destination`, a session's or a steward's detail or a topic's screen: over the Fleet on the iPhone, and on
    /// the iPad in the detail column, where the window shows it (`RootView.show(_:)`).
    private func open(_ destination: Destination) {
        guard isShown else { return }
        path.append(destination)
    }

    /// The list's selection: on the iPad the row of the screen the detail column shows, read from `shown` alone. A row
    /// opens by its own button, so the list sets nothing here.
    private var selection: Binding<Destination?> {
        Binding(get: { shown }, set: { _ in })
    }

    /// Scrolls the list to the part the sidebar asked for, once the sections are drawn: the list's top for Needs you,
    /// the heading of Stewards and conductors or of Topics, and for Hosts the first host's heading. A part the list
    /// does not hold, as Topics against an older gateway, moves nothing.
    private func scroll(_ proxy: ScrollViewProxy, to asked: PartAsked, in sections: FleetSections?) {
        guard asked.drawn, let part = asked.part else { return }
        let target: String? = switch part {
        case .needsYou: Self.top
        case .conductors: Self.conductorsHeading
        case .topics: Self.topicsHeading
        case .hosts: (sections?.hosts.first?.host.host).map(Self.hostHeading)
        }
        if let target { proxy.scrollTo(target, anchor: .top) }
    }

    // MARK: The rows on screen (C3.7's on-screen read)

    /// Tells the model the session rows on screen, in the list's order `order`; none while the screen itself is not
    /// shown, as under a screen pushed over it.
    private func tell(_ order: [String]) {
        app.fleet?.rowsShown(onScreen.shown ? order.filter(onScreen.ids.contains) : [], by: viewID)
    }
}

/// What the Fleet's scroll follows: the part the sidebar asked for, and whether the sections are drawn, since a part asked
/// for before the snapshot's first read has no heading to scroll to until then.
private struct PartAsked: Equatable {
    let part: FleetPart?
    let drawn: Bool
}

/// Which of the Fleet's session rows are on screen, and whether the Fleet's screen itself is shown. No row draws from it,
/// so that a row coming on or off screen redraws nothing.
@MainActor
private final class RowsOnScreen {
    var ids: Set<String> = []
    var shown = false
}
