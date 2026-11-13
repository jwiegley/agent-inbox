import Foundation

// The Fleet's sections, its sorts and its search (§10.1, §11; C3.7): which session stands under which heading, in what
// order, and what a search keeps. A view draws what these give and decides nothing. All of it is made from the fleet,
// which is held in memory only (C1.6): nothing here is stored.

/// The snapshot as the Fleet's sections (§10.1): Needs you, Stewards and conductors, Topics, and the sessions by host.
public struct FleetSections: Equatable, Sendable {
    /// `Sessions · {host}`: one host's sessions that stand in no section above it.
    public struct HostSection: Equatable, Sendable {
        public let host: FleetHost
        /// Its sessions that are not stopped, in the snapshot's order.
        public let sessions: [FleetSession]
        /// Its stopped sessions, in the snapshot's order: the collapsed `Stopped {n} ›`.
        public let stopped: [FleetSession]

        public init(host: FleetHost, sessions: [FleetSession], stopped: [FleetSession]) {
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
    /// One section for each Host in `hosts`' order, a host with no session to show included; none against an older gateway.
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
    public static func make(_ snapshot: FleetResponse) -> FleetSections {
        let sessions = snapshot.sessions ?? []
        let conductorsOwn = Set(snapshot.conductors.compactMap(\.sessionId))
        let underHosts = sessions.filter { $0.status != .needsYou && !conductorsOwn.contains($0.id) }
        return FleetSections(
            needsYou: oldestFirst(sessions.filter { $0.status == .needsYou }),
            conductors: snapshot.conductors,
            topics: snapshot.topics ?? [],
            hosts: (snapshot.hosts ?? []).map { host in
                let its = underHosts.filter { $0.host == host.host }
                return HostSection(
                    host: host, sessions: its.filter { $0.status != .stopped }, stopped: its.filter { $0.status == .stopped })
            })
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
                    host: section.host, sessions: section.sessions.filter(keeps), stopped: section.stopped.filter(keeps))
                return kept.sessions.isEmpty && kept.stopped.isEmpty ? nil : kept
            })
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
