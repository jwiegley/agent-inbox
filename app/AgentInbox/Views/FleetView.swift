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
/// On the iPad and the Mac, in the content column and in a window of its own (`columns`; §11), it is the Fleet's table:
/// a menu in its toolbar sorts the sessions under the hosts by host, the sections above, or by status or last activity,
/// then one run with no heading, each row with its host and the stopped ones among them (`FleetSections.run`); the row
/// whose screen the detail column shows stays selected; and the keys move that selection and act on it, J or ↓ and K
/// or ↑ over the rows drawn, Return or O to open the selected row, C and P for the chat and the pane of the session or
/// the steward the detail column shows on top, else of the selected session's row (`FleetKeyRows`), while the list
/// holds the keys (`beside`). `Open in New Window`, beside the sort, opens the Fleet in a window of its own
/// (`FleetWindowView`) where the device has windows, and there Done closes it.
///
/// The screen is a fleet view (`showsFleet`), and it draws the fleet's model and holds nothing of the fleet itself. Which
/// session stands where is `FleetSections`', what each row shows `FleetRow`'s, `ConductorRow`'s and `TopicRow`'s, and
/// where a key takes the selection `FleetKeyRows`': the view decides nothing. It tells the model the session rows it
/// has on screen, in the list's order, as each comes and goes, and none once the screen itself has gone or while its
/// window may not show Positron text (`FleetRowsOnScreen`), so that hera is asked for the said and doing lines of the
/// rows on someone's screen alone (`FleetModel.rowsShown(_:by:)`). Its header and each of
/// its rows read the model's ticks for themselves (`AtEachTick`), so that the header, the ages and the grey follow the
/// clock (C3.7) while the screen around them is not drawn again each second: drawn again so, its toolbar's menu took no
/// tap on its items, as the stream's did. The model is emptied at every purge of Positron text (C1.6, §13.13), which
/// leaves the list with its header alone until the snapshot is read again; while the Mac has idled in front, the list
/// says so under the header (`Lines.hiddenWhileIdle`), and while hera cannot be reached, so that no read brings the
/// snapshot back, it says that (`Lines.nothingToShowWhileUnreachable`; `FleetHeader.listLine`). Every text of the
/// gateway's shows as it stands, and every other is a `Lines` member (C11.0).
struct FleetView: View {
    let app: InboxApp
    @Binding var path: [Destination]
    /// The part the iPad's sidebar asked for, which the list scrolls to; `nil` on the iPhone, whose Fleet opens at its top.
    var part: FleetPart? = nil
    /// The screen the iPad's detail column shows beside the Fleet, its first, whose row the list selects; `nil` on the
    /// iPhone and in the Fleet's own window, whose Fleet is alone on its screen.
    var shown: Destination? = nil
    /// Whether the Fleet is the table of the iPad and the Mac (§11), with the sort menu and the keys' selection: in the
    /// content column and in its own window. The view is told, since it may not ask UIKit for the idiom, and the content
    /// column's size class is no sign of an iPad. The iPhone's stack leaves it `false`.
    var columns = false
    /// The detail column beside the Fleet in the iPad's columns, as the keys take it (§11): whether the list holds
    /// the keys, which it does not while an item or a chat is on top there (`SplitColumns.keys`), and the session or
    /// the steward on top there that C and P go to. `nil` on the iPhone and in the Fleet's own window, where the list
    /// holds the keys while it is the screen shown.
    var beside: DetailBeside? = nil
    /// Whether the Fleet is the root of a window of its own, where the toolbar shows Done in the place of
    /// `Open in New Window`, which closes that window (`closeWindow`).
    var ownWindow = false

    /// This view's name for the model, which keeps each Fleet view's rows on screen apart.
    @State private var viewID = UUID()
    @State private var query = ""
    /// The hosts whose stopped sessions John has opened; each group is closed at first.
    @State private var expanded: Set<String> = []
    /// Which session rows are on screen, and whether the screen itself is.
    @State private var onScreen = RowsOnScreen()
    /// Whether a chat is being opened, a conductor's against an older gateway or the selected session's by C, so that a
    /// second ask opens nothing more.
    @State private var opening = false
    /// The order of the sessions under the hosts (§11). It is the view's own, and is not stored.
    @State private var sort = FleetSort.host
    /// The row selected, while `columns`: the row of the screen the detail column shows, as it comes to show it, the row
    /// last opened, and from there wherever J and K take it.
    @State private var selected: FleetRowTarget?
    /// The Fleet's commands, which its keys and the menu bar read as they act (§11).
    @State private var commands = ScreenCommands()
    @Environment(\.supportsMultipleWindows) private var supportsMultipleWindows
    @Environment(\.openWindow) private var openWindow
    @Environment(\.closeWindow) private var closeWindow
    @Environment(\.scenePhase) private var scenePhase

    /// The id of the header line, the list's first row, which the sidebar's Needs you scrolls to: the Fleet at its top.
    private static let top = "fleet-top"
    /// The identifiers of the three headings that are no host's: a test finds each by its own, and the list scrolls to it.
    private static let needsYouHeading = "fleet-section-needsYou"
    private static let conductorsHeading = "fleet-section-conductors"
    private static let topicsHeading = "fleet-section-topics"

    var body: some View {
        let fleet = app.fleet
        let sections = fleet?.snapshot.map { FleetSections.make($0).matching(query) }
        let order = sections?.sessionsDrawn(sort).map(\.id) ?? []
        // The rows the keys move over: those of a fleet that serves the sessions, on the iPad and the Mac.
        let keyed = columns && fleet?.servesSessions == true
            ? sections.map { FleetKeyRows($0, sort: sort, openGroups: expanded) } : nil
        // The table's order as now drawn, which every row's coming and going tells the model by (`tell()`).
        onScreen.rows.order = order
        return ScrollViewReader { proxy in
            List(selection: selection) {
                FleetHeaderLine(app: app, fleet: fleet)
                    .id(Self.top)
                if app.idledInFront {
                    // The Mac's idle purge emptied the fleet (§13.13, C1.6): the list says why it is empty.
                    Text(verbatim: Lines.hiddenWhileIdle)
                        .font(.footnote)
                        .foregroundStyle(Theme.secondary)
                        .accessibilityIdentifier("fleet-idle")
                }
                FleetOwnLine(app: app, fleet: fleet)
                if let fleet, let sections {
                    if fleet.servesSessions {
                        served(sections, in: fleet)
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
            // The selected row comes into the list's sight, as when a key moved the selection past its edge.
            .onChange(of: selected) { _, row in
                if let row, let place = place(of: row, in: sections) { proxy.scrollTo(place) }
            }
        }
        .navigationTitle(Text(verbatim: Lines.fleet))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { toolbar }
        .searchable(text: $query.notingKeys, prompt: Text(verbatim: Lines.search))
        .refreshable { await app.fleet?.refresh() }
        .safeAreaBar(edge: .top) {
            StripView(app: app)
                .padding(.horizontal)
        }
        .showsFleet(app, .fleet)
        // The row of the screen the detail column comes to show is the one selected; any other screen there, and none,
        // leave the selection where it was.
        .onChange(of: shown, initial: true) { _, shown in
            if let row = FleetRowTarget(shown) { selected = row }
        }
        .takesKeys(
            in: KeyContext(listFocused: true, itemFocused: false, textFieldActive: false, armed: false), front: isShown,
            active: isShown && holdsKeys, screen: KeyResponder(commands) { keyCommand($0, among: keyed, in: fleet) })
        .onChange(of: order) { tell() }
        // A Fleet whose window may not show Positron text, covered, in the background or idle, is on nobody's screen,
        // and tells no rows (§10.7); it tells them again once it may.
        .onChange(of: app.showsPositronText(at: scenePhase), initial: true) { _, shows in
            onScreen.rows.windowShowsText = shows
            tell()
        }
        .onAppear {
            onScreen.rows.shown = true
            tell()
        }
        .onDisappear {
            onScreen.rows.shown = false
            tell()
        }
    }

    /// Whether the keys act on the list while it is the screen shown (§11): in the iPad's columns, by the columns' one
    /// decision (`SplitColumns.keys`); on the iPhone and in the Fleet's own window, always.
    private var holdsKeys: Bool {
        beside?.keys.listHolds ?? true
    }

    // MARK: What the list shows

    /// The sections of a snapshot that serves the sessions (C3.7's sections), as `sections` has them.
    @ViewBuilder
    private func served(_ sections: FleetSections, in fleet: FleetModel) -> some View {
        let snapshot = fleet.snapshot
        heading(Lines.needsYou(sections.needsYou.count), Self.needsYouHeading)
        ForEach(sections.needsYou) { session in
            sessionRow(session, showsHost: true, in: fleet)
        }
        heading(Lines.stewardsAndConductors, Self.conductorsHeading)
        ForEach(sections.conductors, id: \.name) { conductor in
            conductorRow(conductor, in: fleet)
        }
        heading(Lines.topics, Self.topicsHeading)
        ForEach(sections.topics, id: \.channel) { topic in
            topicRow(topic, in: fleet)
        }
        if snapshot?.sources?.channels?.truncated == true {
            Text(verbatim: Lines.topicsCut)
                .font(.footnote)
                .foregroundStyle(Theme.secondary)
        }
        if let run = sections.run(sort) {
            // By status or by last activity (§11): one run with no heading, each row with its host, the stopped ones
            // among them.
            ForEach(run) { session in
                sessionRow(session, showsHost: true, in: fleet)
            }
        } else {
            ForEach(sections.hosts, id: \.name) { section in
                hostHeading(section)
                ForEach(section.sessions) { session in
                    sessionRow(session, showsHost: false, in: fleet)
                }
                if !section.stopped.isEmpty {
                    stoppedGroup(section, in: fleet)
                }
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
    /// its archived sessions (`HostLine`). A host the snapshot lists no row for has its heading alone.
    private func hostHeading(_ section: FleetSections.HostSection) -> some View {
        let identifier = Self.hostHeading(section.name)
        return VStack(alignment: .leading, spacing: 2) {
            headingText(Lines.sessionsOn(section.name), identifier)
            if let line = section.host.flatMap({ HostLine.make($0, timeZone: app.timeZone) }) {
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

    /// A session's row (`FleetModel.fleetRow`), with what the on-screen read last served of it and nothing of a detail,
    /// which opens the session's detail.
    /// The row is made again at each tick, by the clock then. The model hears of the row as it comes on screen and as
    /// it goes. A session whose row moves to another section is a row of its own there, which may come before the old
    /// one goes: each is counted, so that the session stays told while one of them is on screen (`FleetRowsOnScreen`).
    private func sessionRow(_ session: FleetSession, showsHost: Bool, in fleet: FleetModel) -> some View {
        AtEachTick(fleet: fleet) {
            if let row = fleet.fleetRow(of: session, now: app.now(), timeZone: app.timeZone) {
                FleetSessionRowView(row: row, showsHost: showsHost) { open(.session(session.id)) }
            }
        }
        .tag(FleetRowTarget.session(session.id))
        .id(RowPlace.session(session.id))
        .onAppear {
            onScreen.rows.appeared(session.id)
            tell()
        }
        .onDisappear {
            onScreen.rows.disappeared(session.id)
            tell()
        }
    }

    /// A topic's row (`TopicRow`), made again at each tick, which opens the topic's screen.
    private func topicRow(_ topic: FleetTopic, in fleet: FleetModel) -> some View {
        AtEachTick(fleet: fleet) {
            if let clock = fleet.clock(now: app.now()) {
                let row = TopicRow.make(topic: topic, sources: fleet.snapshot?.sources, clock: clock, timeZone: app.timeZone)
                TopicRowView(row: row) { open(.topic(topic.channel)) }
            }
        }
        .tag(FleetRowTarget.topic(topic.channel))
        .id(RowPlace.topic(topic.channel))
    }

    /// The director's or a steward's row (`ConductorRow`), with the session its Conductor names as the snapshot lists
    /// it and that session's host, and for the director the scanner's last pass, from the health snapshot. It opens what `FleetRowTarget.of`
    /// says: a steward's the steward's detail, whether or not the steward has a session; the director's its session's
    /// detail, and with no session the row is no button. The row is made again at each tick.
    @ViewBuilder
    private func conductorRow(_ conductor: Conductor, in fleet: FleetModel) -> some View {
        if let target = FleetRowTarget.of(conductor) {
            conductorRow(conductor, in: fleet, open: { open(target) })
                .tag(target)
                .id(RowPlace.conductor(conductor.name))
        } else {
            conductorRow(conductor, in: fleet, open: nil)
        }
    }

    /// A conductor's row as `ConductorRow` makes it by the clock at each tick, which does `open` at a tap.
    private func conductorRow(_ conductor: Conductor, in fleet: FleetModel, open: (@MainActor () -> Void)?) -> some View {
        AtEachTick(fleet: fleet) {
            if let clock = fleet.clock(now: app.now()) {
                let session = conductor.sessionId.flatMap { fleet.session($0) }
                let row = ConductorRow.make(
                    conductor: conductor, session: session, host: session.flatMap { fleet.host($0.host) },
                    sources: fleet.snapshot?.sources, scannerLastPassAt: app.health?.scanner?.lastPassAt, clock: clock,
                    older: false, timeZone: app.timeZone)
                ConductorRowView(row: row, open: open)
            }
        }
    }

    /// A host's stopped sessions (§10.1), closed at first, as the stream draws an unreachable host's items: its label,
    /// `Stopped {n} ›`, carries the identifier `fleet-stopped-{host}`.
    private func stoppedGroup(_ section: FleetSections.HostSection, in fleet: FleetModel) -> some View {
        let host = section.name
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
                sessionRow(session, showsHost: false, in: fleet)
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

    /// Opens the chat with `conductor` over this screen, once hera holds it (`openChat(with:positron:)`). An older
    /// gateway lists no session, so none is known to be Positron's.
    private func openChat(with conductor: Conductor) {
        openChat(with: conductor.sessionId, positron: false)?()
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

    /// Opens what `row` names, a session's or a steward's detail or a topic's screen: over the Fleet on the iPhone and
    /// in the Fleet's own window, and on the iPad in the detail column, where the window shows it
    /// (`RootView.show(_:)`). The row is the one selected from then on.
    private func open(_ row: FleetRowTarget) {
        guard isShown else { return }
        selected = row
        path.append(row.destination)
    }

    /// The list's selection, while `columns`: the row selected, read alone. A row opens by its own button and the keys
    /// move the selection themselves, so the list sets nothing here. The iPhone's list selects none.
    private var selection: Binding<FleetRowTarget?> {
        Binding(get: { columns ? selected : nil }, set: { _ in })
    }

    /// The Fleet's toolbar: on the iPad and the Mac the sort menu (`fleet-sort`), which shows the order chosen, while
    /// the fleet serves the sessions it sorts (`FleetSort.isOffered`); then
    /// `Open in New Window` (`fleet-new-window`) where the device has windows, and in the Fleet's own window Done
    /// (`fleet-window-done`) in its place, which closes that window.
    @ToolbarContentBuilder
    private var toolbar: some ToolbarContent {
        if FleetSort.isOffered(table: columns, servesSessions: app.fleet?.servesSessions == true) {
            ToolbarItem(placement: .topBarTrailing) {
                Menu {
                    Picker(selection: $sort) {
                        ForEach(FleetSort.allCases, id: \.self) { order in
                            Text(verbatim: order.title)
                                .tag(order)
                        }
                    } label: {
                        Text(verbatim: sort.title)
                    }
                    .pickerStyle(.inline)
                } label: {
                    Label { Text(verbatim: sort.title) } icon: { Image(systemName: "arrow.up.arrow.down") }
                }
                .accessibilityIdentifier("fleet-sort")
            }
        }
        if ownWindow {
            ToolbarItem(placement: .topBarTrailing) {
                Button {
                    closeWindow()
                } label: {
                    Text(verbatim: Lines.done)
                }
                .accessibilityIdentifier("fleet-window-done")
            }
        } else if supportsMultipleWindows {
            ToolbarItem(placement: .topBarTrailing) {
                Button {
                    openWindow(id: FleetWindowView.windowID)
                } label: {
                    Label { Text(verbatim: Lines.openInNewWindow) } icon: { Image(systemName: "macwindow.badge.plus") }
                }
                .accessibilityIdentifier("fleet-new-window")
            }
        }
    }

    // MARK: The keys (§11)

    /// What the keys do in the Fleet's table, among the rows `keyed` (`FleetKeyRows`): J or ↓, and K or ↑, select the
    /// row after, or before, the selected one, and with none selected the first; Return or O opens the selected row, or
    /// the first, as a tap opens it; C opens the chat, and P the pane, of what `FleetKeyRows.chatAndPane` says: the
    /// session or the steward whose detail the detail column shows on top, over that detail, as its own Chat and Pane
    /// do (`FleetOpening.keyCommand`); and with neither there the selected session's row, in the detail column on the
    /// iPad and over the Fleet in its own window. Everything else is the window's, the search among it (`/`, ⌘F). The
    /// iPhone's Fleet and an older gateway's list, with no rows `keyed`, do none of these.
    private func keyCommand(
        _ action: KeyAction, among keyed: FleetKeyRows?, in fleet: FleetModel?
    ) -> (@MainActor () -> Void)? {
        guard let keyed, let fleet else { return nil }
        switch action {
        case .next, .previous:
            guard let row = keyed.target(action, from: selected) else { return nil }
            return { selected = row }
        case .open:
            guard let row = keyed.target(action, from: selected) else { return nil }
            return { open(row) }
        case .chat, .pane:
            let shown = beside?.keys.target
            guard let what = keyed.chatAndPane(selected: selected, shown: shown) else { return nil }
            if what == shown {
                return FleetOpening.keyCommand(action, beside: beside, app: app, opening: $opening, line: nil)
            }
            guard let target = fleet.keyTarget(of: what) else { return nil }
            if action == .chat { return openChat(with: target.chatSession, positron: target.positron) }
            guard let pane = target.pane else { return nil }
            return {
                guard isShown else { return }
                path.append(.pane(pane))
            }
        default:
            return nil
        }
    }

    /// What opens the chat of the session `sessionId` from the Fleet (§7.8, C3.4), as Chat does on a detail
    /// (`FleetOpening.chat`), by C on the selected session's row and by a conductor's row against an older gateway: it
    /// asks hera for the session's chat, whatever chat the fleet names for it, and opens it over the Fleet, in its own
    /// window and on the iPhone, and in the detail column on the iPad, titled `Positron item` until it loads for a
    /// Positron session, `positron`. Else the model's line says why, on the list, which draws that line itself. On the
    /// iPad the chat arrives only if the detail column still shows what it showed when it was asked for (`beside`).
    private func openChat(with sessionId: String?, positron: Bool) -> (@MainActor () -> Void)? {
        FleetOpening.chat(
            with: sessionId, positron: positron, from: .fleet, app: app, path: $path, opening: $opening, line: nil,
            beside: beside?.path)
    }

    /// Scrolls the list to the part the sidebar asked for, once the sections are drawn: the list's top for Needs you,
    /// the heading of Stewards and conductors or of Topics, and for Hosts the first host's heading, or, while the
    /// sessions under the hosts are one sorted run with no heading, that run's first row. A part the list does not
    /// hold, as Topics against an older gateway, moves nothing.
    private func scroll(_ proxy: ScrollViewProxy, to asked: PartAsked, in sections: FleetSections?) {
        guard asked.drawn, let part = asked.part else { return }
        let target: AnyHashable? = switch part {
        case .needsYou: Self.top
        case .conductors: Self.conductorsHeading
        case .topics: Self.topicsHeading
        case .hosts:
            if let first = sections?.run(sort)?.first {
                RowPlace.session(first.id)
            } else {
                (sections?.hosts.first?.name).map(Self.hostHeading)
            }
        }
        if let target { proxy.scrollTo(target, anchor: .top) }
    }

    /// Where the list draws the row that opens `row`, which it scrolls to: a topic's row; a steward's, its conductor's
    /// row; and a session's, its own row where the table draws one, under Needs you or under the hosts, else the row
    /// of the conductor whose session it is, the director's. `nil` for a row the list does not draw.
    private func place(of row: FleetRowTarget, in sections: FleetSections?) -> RowPlace? {
        guard let sections else { return nil }
        switch row {
        case .topic(let channel):
            return .topic(channel)
        case .session(let id) where sections.sessionsDrawn(sort).contains { $0.id == id }:
            return .session(id)
        case .session, .steward:
            return sections.conductors.first { FleetRowTarget.of($0) == row }.map { .conductor($0.name) }
        }
    }

    // MARK: The rows on screen (C3.7's on-screen read)

    /// Tells the model the session rows on screen, in the table's order as last drawn; none while the screen itself is
    /// not shown, as under a screen pushed over it, or its window may not show Positron text (`FleetRowsOnScreen.told`).
    private func tell() {
        app.fleet?.rowsShown(onScreen.rows.told, by: viewID)
    }
}

/// The Fleet's header line (`fleet-header`), one element that reads its segments joined by ` · ` (`FleetHeader`, C10.2):
/// the feed's own health, the hosts and what failed. It reads the model's ticks for itself, so that it follows the clock
/// while the Fleet around it is not drawn again each second.
private struct FleetHeaderLine: View {
    let app: InboxApp
    let fleet: FleetModel?

    var body: some View {
        let _ = fleet?.ticks
        Text(verbatim: FreshnessLine.text(Self.segments(app: app, fleet: fleet)))
            .font(.footnote)
            .foregroundStyle(Theme.secondary)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityIdentifier("fleet-header")
    }

    /// The header's segments now (`FleetHeader.segments`), from the app's connection and health and `fleet`'s snapshot.
    @MainActor
    static func segments(app: InboxApp, fleet: FleetModel?) -> [String] {
        FleetHeader.segments(
            connection: app.connection, refusal: app.refusalLine, snapshot: fleet?.snapshot, health: app.health,
            clock: fleet?.clock(now: app.now()), timeZone: app.timeZone, now: app.now())
    }
}

/// The one line under the header (`fleet-line`), as `FleetHeader.listLine` decides it: the model's own, why the fleet's
/// last read or a chat's opening failed, drawn only where it says more than the header already does
/// (`FleetHeader.ownLine`), so that the offline line the header begins with is not read a second time under it; and,
/// where there is no snapshot to draw and hera cannot be reached, the list's own `Nothing to show while hera is
/// unreachable`, so that the Fleet is never its header over nothing. It reads the model's ticks, as the header does,
/// so that the two stay in step.
private struct FleetOwnLine: View {
    let app: InboxApp
    let fleet: FleetModel?

    var body: some View {
        let _ = fleet?.ticks
        let segments = FleetHeaderLine.segments(app: app, fleet: fleet)
        if let line = FleetHeader.listLine(
            fleet?.line, under: segments, snapshot: fleet?.snapshot, connection: app.connection)
        {
            Text(verbatim: line)
                .font(.footnote)
                .accessibilityIdentifier("fleet-line")
        }
    }
}

/// A row's place in the Fleet's list, which the list scrolls to: a session's own row, a conductor's or a topic's. Each
/// row has one of its own, where two rows may open the same screen, as the director's session under Needs you and the
/// director's own row do.
private enum RowPlace: Hashable {
    case session(String), conductor(String), topic(String)
}

extension FleetRowTarget {
    /// The screen the row opens.
    fileprivate var destination: Destination {
        switch self {
        case .session(let id): .session(id)
        case .steward(let name): .steward(name)
        case .topic(let channel): .topic(channel)
        }
    }

    /// The row whose screen `destination` is; `nil` for any other screen, and for none.
    fileprivate init?(_ destination: Destination?) {
        switch destination {
        case .session(let id)?: self = .session(id)
        case .steward(let name)?: self = .steward(name)
        case .topic(let channel)?: self = .topic(channel)
        default: return nil
        }
    }
}

/// What the Fleet's scroll follows: the part the sidebar asked for, and whether the sections are drawn, since a part asked
/// for before the snapshot's first read has no heading to scroll to until then.
private struct PartAsked: Equatable {
    let part: FleetPart?
    let drawn: Bool
}

/// Which of the Fleet's session rows are on screen, in what order, and whether the Fleet's screen itself is shown, as
/// Core keeps them (`FleetRowsOnScreen`). No row draws from it, so that a row coming on or off screen redraws nothing.
@MainActor
private final class RowsOnScreen {
    var rows = FleetRowsOnScreen()
}
