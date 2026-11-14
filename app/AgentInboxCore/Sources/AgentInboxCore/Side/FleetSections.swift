import Foundation

// The Fleet's sections, its sorts and its search (§10.1, §11; C3.7): which session stands under which heading, in what
// order, and what a search keeps. A view draws what these give and decides nothing. All of it is made from the fleet,
// which is held in memory only (C1.6): nothing here is stored.

/// The snapshot as the Fleet's sections (§10.1): Needs you, Stewards and conductors, Topics, and the sessions by host.
public struct FleetSections: Equatable, Sendable {
    /// `Sessions · {host}`: one host's sessions that stand in no section above it.
    public struct HostSection: Equatable, Sendable {
        /// The host's name: its Host row's, or, for a host with no row, the one its sessions give.
        public let name: String
        /// The Host as the snapshot lists it; `nil` for a host that sessions name and no Host row lists, as when its row
        /// is one this build cannot read (C3.7 "Values this build does not know").
        public let host: FleetHost?
        /// Its sessions that are not stopped, in the snapshot's order.
        public let sessions: [FleetSession]
        /// Its stopped sessions, in the snapshot's order: the collapsed `Stopped {n} ›`.
        public let stopped: [FleetSession]

        public init(name: String, host: FleetHost?, sessions: [FleetSession], stopped: [FleetSession]) {
            self.name = name
            self.host = host
            self.sessions = sessions
            self.stopped = stopped
        }
    }

    /// Every session whose status is `needs_you`, a conductor's own included, the one longest without activity first and
    /// those whose listing gives no activity last.
    public let needsYou: [FleetSession]
    /// The Conductors in the snapshot's order.
    public let conductors: [Conductor]
    /// The Topics in the snapshot's order; none against an older gateway.
    public let topics: [FleetTopic]
    /// One section for each Host in `hosts`' order, a host with no session to show included; then one for each host that
    /// a session to show names and no Host row lists, in the order their first sessions come. None against an older
    /// gateway.
    public let hosts: [HostSection]

    public init(needsYou: [FleetSession], conductors: [Conductor], topics: [FleetTopic], hosts: [HostSection]) {
        self.needsYou = needsYou
        self.conductors = conductors
        self.topics = topics
        self.hosts = hosts
    }

    /// The sections of `snapshot` (C3.7's sections).
    ///
    /// A session that needs John stands in Needs you and not again under its host. A session that a Conductor's
    /// `session_id` names is that Conductor's row, so it stands under no host either; a steward's or a conductor's session
    /// that no Conductor names stays under its host, as does one whose status this build does not know. A host's section
    /// is there even when it holds no session. An older gateway's snapshot, with no sessions, hosts or topics, gives the
    /// conductors alone.
    ///
    /// A session is never drawn nowhere: one whose host has no Host row, as when a newer gateway's row is one this build
    /// cannot read and is left out, stands in a section of its own after the hosts', named from the session's own
    /// `host`. That section has no Host, so no line under its heading, and its rows are judged as an unlisted host's
    /// (`FleetRow.make`, 60 s).
    public static func make(_ snapshot: FleetResponse) -> FleetSections {
        let sessions = snapshot.sessions ?? []
        let conductorsOwn = Set(snapshot.conductors.compactMap(\.sessionId))
        let underHosts = sessions.filter { $0.status != .needsYou && !conductorsOwn.contains($0.id) }
        func section(_ name: String, _ host: FleetHost?) -> HostSection {
            let its = underHosts.filter { $0.host == name }
            return HostSection(
                name: name, host: host, sessions: its.filter { $0.status != .stopped },
                stopped: its.filter { $0.status == .stopped })
        }
        let listed = snapshot.hosts ?? []
        var named = Set(listed.map(\.host))
        let unlisted = underHosts.map(\.host).filter { named.insert($0).inserted }
        return FleetSections(
            needsYou: oldestFirst(sessions.filter { $0.status == .needsYou }),
            conductors: snapshot.conductors,
            topics: snapshot.topics ?? [],
            hosts: listed.map { section($0.host, $0) } + unlisted.map { section($0, nil) })
    }

    /// The sessions under the hosts: every host's `sessions`, then its `stopped`, in the hosts' order.
    public var others: [FleetSession] {
        hosts.flatMap { $0.sessions + $0.stopped }
    }

    /// What of the sections contains `query`, whatever its case and without the blanks around it.
    ///
    /// A session is kept by its title, its host and its status word (`Lines.fleetWord`); a conductor by its name and its
    /// topic; a topic by its channel. A host's section in which no session is kept is left out. A query that is empty, or
    /// blank, keeps everything, the hosts with no session among it.
    public func matching(_ query: String) -> FleetSections {
        let query = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !query.isEmpty else { return self }
        func has(_ text: String?) -> Bool {
            text?.range(of: query, options: .caseInsensitive) != nil
        }
        func keeps(_ session: FleetSession) -> Bool {
            has(session.title ?? session.id) || has(session.host) || has(Lines.fleetWord(session.status))
        }
        return FleetSections(
            needsYou: needsYou.filter(keeps),
            conductors: conductors.filter { has($0.name) || has($0.topic) },
            topics: topics.filter { has($0.channel) },
            hosts: hosts.compactMap { section in
                let kept = HostSection(
                    name: section.name, host: section.host, sessions: section.sessions.filter(keeps),
                    stopped: section.stopped.filter(keeps))
                return kept.sessions.isEmpty && kept.stopped.isEmpty ? nil : kept
            })
    }

    /// The sessions under the hosts as one run in `sort`'s order (§11), each to be drawn with its host and the stopped
    /// ones among them; `nil` for `host`, the order of the sections by host themselves.
    public func run(_ sort: FleetSort) -> [FleetSession]? {
        sort == .host ? nil : sort.sorted(others, hosts: hosts.compactMap(\.host))
    }

    /// Every session the table draws a row of its own for, in the table's order in `sort`: Needs you, then the sessions
    /// under the hosts, by host or as one run. The rows on screen are told to the model in this order (C3.7's
    /// on-screen read).
    public func sessionsDrawn(_ sort: FleetSort) -> [FleetSession] {
        needsYou + (run(sort) ?? others)
    }

    /// `sessions` with the oldest `last_activity_at` first and those that have none last, ties in the given order.
    private static func oldestFirst(_ sessions: [FleetSession]) -> [FleetSession] {
        inOrder(sessions) { activityOrders($0, before: $1, newestFirst: false) }
    }
}

/// `sessions` sorted by `before`, which says whether its first session comes before its second, or `nil` for a tie; a
/// tie stays in the given order.
private func inOrder(_ sessions: [FleetSession], by before: (FleetSession, FleetSession) -> Bool?) -> [FleetSession] {
    sessions.enumerated()
        .sorted { a, b in before(a.element, b.element) ?? (a.offset < b.offset) }
        .map(\.element)
}

/// Whether `a` comes before `b` by their `last_activity_at`, the newest first or the oldest: `nil` for a tie, and a
/// session whose listing gives none comes after one that has it.
private func activityOrders(_ a: FleetSession, before b: FleetSession, newestFirst: Bool) -> Bool? {
    switch (a.lastActivityAt?.millis, b.lastActivityAt?.millis) {
    case let (a?, b?): a == b ? nil : (a > b) == newestFirst
    case (nil, nil): nil
    case (let a, _): a != nil
    }
}

/// The orders the Fleet's table can take (§11): by host, by status or by last activity.
public enum FleetSort: String, CaseIterable, Sendable {
    case host, status, lastActivity

    /// Whether the table offers its sort menu: on the iPad and the Mac, `table`, while the fleet serves the sessions,
    /// `servesSessions`. An older gateway's list is the conductors alone (C3.7 "An older gateway"), which no order
    /// moves.
    public static func isOffered(table: Bool, servesSessions: Bool) -> Bool {
        table && servesSessions
    }

    /// The order's name in the table's sort menu (C11.10).
    public var title: String {
        switch self {
        case .host: Lines.sortHost
        case .status: Lines.status
        case .lastActivity: Lines.sortLastActivity
        }
    }

    /// `sessions` in this order.
    ///
    /// `host` keeps the given order: the sessions of `FleetSections.others` come by host already, in the order of the
    /// snapshot's `hosts`, which no order reads again. `status` is C3.8's precedence, the most urgent word first, a status
    /// this build does not know after `idle` and before `stopped` (C3.7). `lastActivity` is the newest first, a session
    /// whose listing gives none last. A tie stays in the given order.
    public func sorted(_ sessions: [FleetSession], hosts: [FleetHost]) -> [FleetSession] {
        switch self {
        case .host:
            sessions
        case .status:
            inOrder(sessions) { a, b in
                let (a, b) = (Self.rank(a.status), Self.rank(b.status))
                return a == b ? nil : a < b
            }
        case .lastActivity:
            inOrder(sessions) { activityOrders($0, before: $1, newestFirst: true) }
        }
    }

    /// Where a status stands in the `status` order: its place in `FleetStatus.precedence`, but that `stopped`, the last
    /// of the nine, stands one place further down, and every status this build does not know takes the place it leaves,
    /// after `idle`.
    private static func rank(_ status: FleetStatus) -> Int {
        let stopped = FleetStatus.precedence.count
        if status == .stopped {
            return stopped
        }
        return FleetStatus.precedence.firstIndex(of: status) ?? stopped - 1
    }
}

/// What a row of the Fleet opens (§10.1): a session's detail, by the session's id; a steward's, by the steward's name;
/// or a topic's screen, by its channel without the `+`. The list's selection and the keys name a row by it.
public enum FleetRowTarget: Hashable, Sendable {
    case session(String)
    case steward(String)
    case topic(String)

    /// What `conductor`'s row opens: a steward's the steward's detail, whether or not the steward has a session, since
    /// its files are read without one; the director's its session's detail. `nil` for a director with no session, and
    /// for a Conductor of a role this build does not know with none, whose rows open nothing.
    public static func of(_ conductor: Conductor) -> FleetRowTarget? {
        conductor.role == ConductorRow.stewardRole ? .steward(conductor.name) : conductor.sessionId.map(FleetRowTarget.session)
    }
}

/// The rows of the Fleet's table that the keys move over (§11), in the order the table draws them, and where each key
/// takes the selection.
public struct FleetKeyRows: Equatable, Sendable {
    /// Every row that opens something, top to bottom, each once.
    public let rows: [FleetRowTarget]

    /// The rows of `sections` as the table draws them in `sort`: Needs you; the conductors whose rows open something;
    /// the topics; then the sessions under the hosts, by host, a host's stopped ones only while their group is open
    /// (`openGroups` holds the host's name), or as `sort`'s one run, the stopped ones among them.
    ///
    /// A row drawn twice is here once, at its first place: a director's session that needs John stands under Needs you
    /// and is the director's row too, and a key that came to it a second time would step on from its first place again.
    public init(_ sections: FleetSections, sort: FleetSort, openGroups: Set<String>) {
        var rows = sections.needsYou.map { FleetRowTarget.session($0.id) }
        rows += sections.conductors.compactMap(FleetRowTarget.of)
        rows += sections.topics.map { .topic($0.channel) }
        let under = sections.run(sort) ?? sections.hosts.flatMap { section in
            section.sessions + (openGroups.contains(section.name) ? section.stopped : [])
        }
        rows += under.map { .session($0.id) }
        var seen: Set<FleetRowTarget> = []
        self.rows = rows.filter { seen.insert($0).inserted }
    }

    /// The row a key selects (§11), as `StreamModel.keyTarget` gives the stream's: for Return or O (`.open`) the row
    /// `selected`, for J (`.next`) the one after it and for K (`.previous`) the one before it; the first row while none
    /// is selected, or the one selected is not among the rows drawn; `nil` past either end, with no row drawn, and for
    /// any other action.
    public func target(_ action: KeyAction, from selected: FleetRowTarget?) -> FleetRowTarget? {
        let step: Int
        switch action {
        case .next: step = 1
        case .previous: step = -1
        case .open: step = 0
        default: return nil
        }
        guard let selected, let place = rows.firstIndex(of: selected) else { return rows.first }
        return rows.indices.contains(place + step) ? rows[place + step] : nil
    }

    /// What C and P act on (§11): the session or the steward whose detail the detail column shows on top, `shown`,
    /// whatever row is selected, since the keys act on what John reads there; and with neither there, the session
    /// whose row is `selected`, a session's row or the director's, while the table draws it. `nil` with neither: for a
    /// steward's row, a topic's, and with none selected.
    public func chatAndPane(selected: FleetRowTarget?, shown: FleetShown?) -> FleetShown? {
        switch shown {
        case .session?, .steward?: return shown
        case .fleet?, .topic?, nil: break
        }
        guard let selected, rows.contains(selected), case .session(let id) = selected else { return nil }
        return .session(id)
    }
}

/// What C and P open for a session or a steward (§6.9, §7.8, §11), from its detail's buttons and from the keys alike.
public struct FleetKeyTarget: Equatable, Sendable {
    /// The session whose chat hera is asked for; `nil` for a steward with no session, which has none to chat with.
    public let chatSession: String?
    /// Whether that session is a Positron one, whose chat is titled `Positron item` until it loads.
    public let positron: Bool
    /// The pane P opens, a session's; `nil` for a steward, whose detail has no Pane.
    public let pane: PaneSession?

    public init(chatSession: String?, positron: Bool, pane: PaneSession?) {
        self.chatSession = chatSession
        self.positron = positron
        self.pane = pane
    }
}

extension FleetModel {
    /// What C and P open for the detail `what`: a session's chat and its pane, on the host the fleet lists it on; a
    /// steward's session's chat. `nil` until the fleet has listed the session or the steward, by its snapshot or its
    /// detail (`shownSession`, `shownConductor`), and for the Fleet and a topic.
    public func keyTarget(of what: FleetShown) -> FleetKeyTarget? {
        switch what {
        case .session(let id):
            guard let session = shownSession(id) else { return nil }
            return FleetKeyTarget(
                chatSession: id, positron: session.positron, pane: PaneSession(sessionId: id, host: session.host))
        case .steward(let name):
            guard let conductor = shownConductor(name) else { return nil }
            let session = conductor.sessionId.flatMap { self.session($0) }
            return FleetKeyTarget(chatSession: conductor.sessionId, positron: session?.positron == true, pane: nil)
        case .fleet, .topic:
            return nil
        }
    }
}
