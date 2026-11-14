// The fleet as hera serves it (C3.7): the snapshot of `GET /v1/fleet`, the `fleet` frame, the on-screen read, and a session's
// and a steward's detail.
//
// No struct here is `Encodable`. The app holds the fleet in memory only (C1.6), and the store's `setMeta` takes `Codable`
// values, so a fleet value that reached the store would not compile. The three `WireEnum`s are `Codable` because the protocol
// asks it; each codes as one string.

// MARK: The enumerated values

/// A session's `status` (C3.8). A value outside the nine still decodes: it shows no word, only its reason (C3.7).
public struct FleetStatus: WireEnum {
    public let rawValue: String
    public init(rawValue: String) { self.rawValue = rawValue }

    public static let unreachable: FleetStatus = "unreachable"
    public static let needsYou: FleetStatus = "needs_you"
    public static let error: FleetStatus = "error"
    public static let limited: FleetStatus = "limited"
    public static let paused: FleetStatus = "paused"
    public static let stale: FleetStatus = "stale"
    public static let working: FleetStatus = "working"
    public static let idle: FleetStatus = "idle"
    public static let stopped: FleetStatus = "stopped"

    /// The nine in C3.8's order, the first the most urgent.
    public static let precedence: [FleetStatus] = [unreachable, needsYou, error, limited, paused, stale, working, idle, stopped]
    public static let knownValues = Set(precedence.map(\.rawValue))
}

/// A session's `role` (C3.7). `FleetSession` reads a value outside the three as `nil`.
public struct FleetRole: WireEnum {
    public let rawValue: String
    public init(rawValue: String) { self.rawValue = rawValue }

    public static let director: FleetRole = "director"
    public static let steward: FleetRole = "steward"
    public static let conductor: FleetRole = "conductor"
    public static let knownValues = Set([director, steward, conductor].map(\.rawValue))
}

/// Who made a steward's decision, by the form of its `by:` field (C3.7, C8.5). A value outside the four is shown as `other`.
public struct DecisionBy: WireEnum {
    public let rawValue: String
    public init(rawValue: String) { self.rawValue = rawValue }

    public static let john: DecisionBy = "john"
    /// `default` on the wire, which Swift keeps for itself: the steward's own default.
    public static let steward: DecisionBy = "default"
    public static let worker: DecisionBy = "worker"
    public static let other: DecisionBy = "other"
    public static let knownValues = Set([john, steward, worker, other].map(\.rawValue))
}

// MARK: The snapshot's parts

/// Why a session has its word (C3.8): `{"code", "text"}`, with no `at`. Only `text` is shown, as it stands.
public struct FleetReason: Decodable, Hashable, Sendable {
    public var code: String
    public var text: String

    public init(code: String, text: String) {
        self.code = code
        self.text = text
    }
}

/// One of the snapshot's `sources`: its refresh period and its last good read. A value is grey when the snapshot's `at`
/// is more than three periods after `asOf`, or `asOf` is `nil` (C3.7).
public struct FleetSource: Decodable, Hashable, Sendable {
    public var periodS: Int
    /// `nil` before the first good read.
    public var asOf: WireTime?
    /// `channels` only: `true` when agent-mail cut its text, so that topics past the cut are missing.
    public var truncated: Bool?

    public init(periodS: Int, asOf: WireTime?, truncated: Bool?) {
        self.periodS = periodS
        self.asOf = asOf
        self.truncated = truncated
    }
}

/// The snapshot's `sources` (C3.7): what the conductors, the stewards' fields, the topics and the mail pause are as of.
public struct FleetSources: Decodable, Hashable, Sendable {
    public var conductors: FleetSource?
    public var stewards: FleetSource?
    public var channels: FleetSource?
    public var mailDoctor: FleetSource?

    public init(conductors: FleetSource?, stewards: FleetSource?, channels: FleetSource?, mailDoctor: FleetSource?) {
        self.conductors = conductors
        self.stewards = stewards
        self.channels = channels
        self.mailDoctor = mailDoctor
    }
}

/// A Host (C3.7): hera or a remote, and what its sessions are as of.
public struct FleetHost: Decodable, Hashable, Sendable {
    public var host: String
    /// Its last listing was got.
    public var reachable: Bool
    /// When `reachable` last changed.
    public var since: WireTime
    /// When its last good listing was got; `nil` if never.
    public var asOf: WireTime?
    /// Its listing's period: 10 for hera, 60 for a remote.
    public var periodS: Int
    /// Its sessions in the snapshot.
    public var listed: Int
    /// Its archived sessions, which the snapshot leaves out.
    public var archived: Int
    /// hera's only; `nil` before a good read and on every other host.
    public var mailPaused: Bool?

    public init(
        host: String, reachable: Bool, since: WireTime, asOf: WireTime?, periodS: Int, listed: Int, archived: Int, mailPaused: Bool?
    ) {
        self.host = host
        self.reachable = reachable
        self.since = since
        self.asOf = asOf
        self.periodS = periodS
        self.listed = listed
        self.archived = archived
        self.mailPaused = mailPaused
    }
}

/// A Session (C3.7). It carries no said line, doing text or last response: the on-screen read and the detail serve them.
public struct FleetSession: Decodable, Hashable, Sendable, Identifiable {
    /// C0.5's session id.
    public var id: String
    public var host: String
    /// agent-deck's title, whole, a Positron session's included (C1.6).
    public var title: String?
    public var tool: String?
    public var group: String?
    public var positron: Bool
    /// `nil` for a session with no role, and for a role this build does not know.
    public var role: FleetRole?
    /// Its `conductor_name`, when its row names one.
    public var conductor: String?
    public var status: FleetStatus
    public var reason: FleetReason
    /// Its host's `as_of`: every value of the row is as of that listing.
    public var asOf: WireTime?
    public var lastActivityAt: WireTime?
    /// The ids of its open items, oldest first. From the store, so never grey.
    public var openItems: [String]
    /// The chat the store holds for it. Information only: a chat opens by `POST /v1/chats` (C3.4).
    public var chatId: String?

    public init(
        id: String, host: String, title: String?, tool: String?, group: String?, positron: Bool, role: FleetRole?, conductor: String?,
        status: FleetStatus, reason: FleetReason, asOf: WireTime?, lastActivityAt: WireTime?, openItems: [String], chatId: String?
    ) {
        self.id = id
        self.host = host
        self.title = title
        self.tool = tool
        self.group = group
        self.positron = positron
        self.role = role
        self.conductor = conductor
        self.status = status
        self.reason = reason
        self.asOf = asOf
        self.lastActivityAt = lastActivityAt
        self.openItems = openItems
        self.chatId = chatId
    }

    private enum CodingKeys: String, CodingKey {
        case id, host, title, tool, group, positron, role, conductor, status, reason, asOf, lastActivityAt, openItems, chatId
    }

    /// As the synthesized one, but for `role`: a string outside the three reads `nil` (C3.7 "Values this build does not know").
    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        host = try c.decode(String.self, forKey: .host)
        title = try c.decodeIfPresent(String.self, forKey: .title)
        tool = try c.decodeIfPresent(String.self, forKey: .tool)
        group = try c.decodeIfPresent(String.self, forKey: .group)
        positron = try c.decode(Bool.self, forKey: .positron)
        let role = try c.decodeIfPresent(FleetRole.self, forKey: .role)
        self.role = role?.isKnown == true ? role : nil
        conductor = try c.decodeIfPresent(String.self, forKey: .conductor)
        status = try c.decode(FleetStatus.self, forKey: .status)
        reason = try c.decode(FleetReason.self, forKey: .reason)
        asOf = try c.decodeIfPresent(WireTime.self, forKey: .asOf)
        lastActivityAt = try c.decodeIfPresent(WireTime.self, forKey: .lastActivityAt)
        openItems = try c.decode([String].self, forKey: .openItems)
        chatId = try c.decodeIfPresent(String.self, forKey: .chatId)
    }

    /// Whether `other` differs in nothing but its ages: equality over every field but `asOf` and `lastActivityAt`, which
    /// move with every listing and change nothing a detail shows (C3.7).
    public func sameContent(as other: FleetSession) -> Bool {
        var mine = self, theirs = other
        (mine.asOf, mine.lastActivityAt) = (nil, nil)
        (theirs.asOf, theirs.lastActivityAt) = (nil, nil)
        return mine == theirs
    }
}

/// STATUS's one line (C8.5), as a steward's `status` serves it.
public struct StewardStatus: Decodable, Hashable, Sendable {
    /// The line's stamp.
    public var at: WireTime
    /// Its cadence in minutes.
    public var tick: Int
    public var open: Int
    public var active: Int
    public var waitingJohn: Int
    /// `nil` when the line gives no stamp.
    public var lastPostAt: WireTime?
    /// `ok` or `missing`; any other value shows nothing.
    public var doorbell: String

    public init(at: WireTime, tick: Int, open: Int, active: Int, waitingJohn: Int, lastPostAt: WireTime?, doorbell: String) {
        self.at = at
        self.tick = tick
        self.open = open
        self.active = active
        self.waitingJohn = waitingJohn
        self.lastPostAt = lastPostAt
        self.doorbell = doorbell
    }
}

/// A Conductor's `steward` (C3.7): a steward's own fields.
public struct StewardFields: Decodable, Hashable, Sendable {
    /// `nil` when STATUS is missing or out of its form.
    public var status: StewardStatus?
    /// `status.at` is more than two ticks before the snapshot's `at`.
    public var stale: Bool
    /// steward-state.json's `paused`; `nil` while the steward is not paused.
    public var pausedSince: WireTime?
    /// The ids of its open `stq:` items. From the store, so never grey.
    public var openQuestions: [String]
    /// The text under TOPIC.md's `## Purpose`.
    public var purpose: String?

    public init(status: StewardStatus?, stale: Bool, pausedSince: WireTime?, openQuestions: [String], purpose: String?) {
        self.status = status
        self.stale = stale
        self.pausedSince = pausedSince
        self.openQuestions = openQuestions
        self.purpose = purpose
    }
}

/// The director or a steward (C3.2 `conductors[]`).
public struct Conductor: Decodable, Hashable, Sendable {
    /// `director`, or `<topic>-steward`.
    public var name: String
    /// `director` or `steward`.
    public var role: String
    /// agent-deck's id.
    public var sessionId: String?
    public var title: String?
    public var host: String?
    /// A steward's channel without its `+`.
    public var topic: String?
    /// The number on the steward's `Text version:` line (C8.5); `nil` when it has recorded none.
    public var textVersion: Int?
    public var answersEnabled: Bool
    public var running: Bool
    /// The id its chat has or would have, made from its `session_id` (C3.2), and no sign that a chat exists; `nil` for a
    /// conductor with no session. Opening one goes through `POST /v1/chats` (C3.4), whatever this says.
    public var chatId: String?
    /// Whether the steward's own `CLAUDE.md` carries its version line (C8.5); `nil` for the director, for a steward whose
    /// files were not read, and from a gateway that does not serve it.
    public var textOk: Bool?
    /// A steward's own fields; `nil` for the director, and from an older gateway (C3.7).
    public var steward: StewardFields?

    public init(
        name: String, role: String, sessionId: String?, title: String?, host: String?, topic: String?, textVersion: Int?,
        answersEnabled: Bool, running: Bool, chatId: String?, textOk: Bool? = nil, steward: StewardFields? = nil
    ) {
        self.name = name
        self.role = role
        self.sessionId = sessionId
        self.title = title
        self.host = host
        self.topic = topic
        self.textVersion = textVersion
        self.answersEnabled = answersEnabled
        self.running = running
        self.chatId = chatId
        self.textOk = textOk
        self.steward = steward
    }
}

/// A Topic (C3.7): one channel of `agent-mail channels`.
public struct FleetTopic: Decodable, Hashable, Sendable {
    /// The channel without its `+`.
    public var channel: String
    public var purpose: String
    /// Its posts in the last 7 days.
    public var posts7d: Int
    public var lastPostAt: WireTime?
    /// The names agent-mail lists, which are approximate.
    public var subscribers: [String]
    /// The steward whose topic this channel is, when one is open.
    public var steward: String?

    public init(channel: String, purpose: String, posts7d: Int, lastPostAt: WireTime?, subscribers: [String], steward: String?) {
        self.channel = channel
        self.purpose = purpose
        self.posts7d = posts7d
        self.lastPostAt = lastPostAt
        self.subscribers = subscribers
        self.steward = steward
    }

    /// `WireCoding.decoder` reads `posts_7d` as `posts7D`: Foundation's snake-case conversion capitalizes the letter after the
    /// digit. The other keys are the properties' own names.
    private enum CodingKeys: String, CodingKey {
        case channel, purpose, posts7d = "posts7D", lastPostAt, subscribers, steward
    }
}

// MARK: The snapshot and its frame

/// `GET /v1/fleet` (C3.7, CC-22): the dashboard's snapshot.
///
/// An older gateway serves `fleetRev`, `at` and `conductors` alone, and then `sources`, `hosts`, `sessions` and `topics` are
/// `nil`, which differs from `[]`: while `sessions` is `nil` the Fleet is slice 1's conductors list.
public struct FleetResponse: Decodable, Hashable, Sendable {
    public var fleetRev: Int?
    /// The gateway's clock. Every age and every grey is judged against it.
    public var at: WireTime
    public var sources: FleetSources?
    /// hera first, then each remote.
    public var hosts: [FleetHost]?
    /// By host in `hosts`' order, then in the listing's order.
    public var sessions: [FleetSession]?
    public var conductors: [Conductor]
    public var topics: [FleetTopic]?

    public init(
        fleetRev: Int?, at: WireTime, conductors: [Conductor], sources: FleetSources? = nil, hosts: [FleetHost]? = nil,
        sessions: [FleetSession]? = nil, topics: [FleetTopic]? = nil
    ) {
        self.fleetRev = fleetRev
        self.at = at
        self.sources = sources
        self.hosts = hosts
        self.sessions = sessions
        self.conductors = conductors
        self.topics = topics
    }

    private enum CodingKeys: String, CodingKey {
        case fleetRev, at, sources, hosts, sessions, conductors, topics
    }

    /// Row by row (C3.7 "Values this build does not know"): a Host, Session, Conductor or Topic that does not read is left out
    /// and the rest shows. `sources` out of its form reads `nil`, which greys what it dates and fails nothing.
    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        fleetRev = try c.decodeIfPresent(Int.self, forKey: .fleetRev)
        at = try c.decode(WireTime.self, forKey: .at)
        sources = try? c.decodeIfPresent(FleetSources.self, forKey: .sources)
        hosts = try c.decodeIfPresent([Lossy<FleetHost>].self, forKey: .hosts)?.compactMap(\.value)
        sessions = try c.decodeIfPresent([Lossy<FleetSession>].self, forKey: .sessions)?.compactMap(\.value)
        conductors = try c.decodeIfPresent([Lossy<Conductor>].self, forKey: .conductors)?.compactMap(\.value) ?? []
        topics = try c.decodeIfPresent([Lossy<FleetTopic>].self, forKey: .topics)?.compactMap(\.value)
    }
}

/// The stream's `fleet` frame (C2.4, CC-52): the fleet's revision and the gateway's clock, and nothing else.
public struct FleetFrame: Decodable, Hashable, Sendable {
    public var fleetRev: Int
    public var at: WireTime

    public init(fleetRev: Int, at: WireTime) {
        self.fleetRev = fleetRev
        self.at = at
    }
}

// MARK: The on-screen read (CC-53)

/// One session of `GET /v1/sessions?ids=`: what it last said and what it is doing. A Positron session's are served whole
/// (C1.6), so this is held in memory only.
public struct SessionRead: Decodable, Hashable, Sendable {
    public var id: String
    /// The first line of its last response; `nil` when it has none.
    public var said: String?
    public var saidAt: WireTime?
    /// Its doing line (C11.9), the gateway's own; `nil` when it does nothing that line names.
    public var doing: String?
    /// When the read that `said` comes from was made; `nil` when none has been.
    public var asOf: WireTime?

    public init(id: String, said: String?, saidAt: WireTime?, doing: String?, asOf: WireTime?) {
        self.id = id
        self.said = said
        self.saidAt = saidAt
        self.doing = doing
        self.asOf = asOf
    }
}

/// `GET /v1/sessions?ids=` (C3.7): the asked sessions in the request's order, those it lists.
public struct SessionsRead: Decodable, Hashable, Sendable {
    public var sessions: [SessionRead]
    /// The gateway's clock: a said line is grey when this is more than 180 s after its `asOf`.
    public var at: WireTime

    public init(sessions: [SessionRead], at: WireTime) {
        self.sessions = sessions
        self.at = at
    }

    private enum CodingKeys: String, CodingKey {
        case sessions, at
    }

    /// A row that does not read is left out, as the snapshot's are.
    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        sessions = try c.decode([Lossy<SessionRead>].self, forKey: .sessions).compactMap(\.value)
        at = try c.decode(WireTime.self, forKey: .at)
    }
}

// MARK: A session's detail (CC-54)

/// A session's last response, whole (C3.7), cut by hera at 64 KiB.
public struct LastResponse: Decodable, Hashable, Sendable {
    public var text: String
    /// `markdown`; any other value is shown as plain text.
    public var format: String
    public var at: WireTime?
    /// hera cut the text.
    public var truncated: Bool

    public init(text: String, format: String, at: WireTime?, truncated: Bool) {
        self.text = text
        self.format = format
        self.at = at
        self.truncated = truncated
    }

    public var isMarkdown: Bool {
        format == "markdown"
    }
}

/// `GET /v1/sessions/{session_id}` (C3.7): the Session as the snapshot serves it, the on-screen read's values, and its last
/// response.
public struct SessionDetail: Decodable, Hashable, Sendable {
    public var session: FleetSession
    public var said: String?
    public var saidAt: WireTime?
    public var doing: String?
    /// `nil` when the session has none.
    public var lastResponse: LastResponse?
    public var asOf: WireTime?
    /// The gateway's clock.
    public var at: WireTime

    public init(
        session: FleetSession, said: String?, saidAt: WireTime?, doing: String?, lastResponse: LastResponse?, asOf: WireTime?,
        at: WireTime
    ) {
        self.session = session
        self.said = said
        self.saidAt = saidAt
        self.doing = doing
        self.lastResponse = lastResponse
        self.asOf = asOf
        self.at = at
    }
}

// MARK: A steward's detail (CC-55)

/// A row of TOPIC.md's `## Members` table, each cell as written.
public struct StewardMember: Decodable, Hashable, Sendable {
    public var name: String
    public var host: String
    public var harness: String

    public init(name: String, host: String, harness: String) {
        self.name = name
        self.host = host
        self.harness = harness
    }
}

/// One of a steward's decisions as C8.5 reads its line.
public struct StewardDecision: Decodable, Hashable, Sendable {
    /// Its `D-n`.
    public var decision: String
    public var at: WireTime
    /// `nil` for `-`.
    public var qId: String?
    /// `nil` for `-`.
    public var letter: String?
    public var option: String
    public var by: DecisionBy
    /// The `by:` field as written.
    public var who: String

    public init(decision: String, at: WireTime, qId: String?, letter: String?, option: String, by: DecisionBy, who: String) {
        self.decision = decision
        self.at = at
        self.qId = qId
        self.letter = letter
        self.option = option
        self.by = by
        self.who = who
    }
}

/// DIGEST.md's text, cut by hera at 32 KiB, and its mtime.
public struct StewardDigest: Decodable, Hashable, Sendable {
    public var text: String
    public var at: WireTime
    /// hera cut the text.
    public var truncated: Bool

    public init(text: String, at: WireTime, truncated: Bool) {
        self.text = text
        self.at = at
        self.truncated = truncated
    }
}

/// `GET /v1/stewards/{name}` (C3.7): the steward's Conductor, its members and its newest decisions, the last first.
public struct StewardDetail: Decodable, Hashable, Sendable {
    public var conductor: Conductor
    public var members: [StewardMember]
    public var decisions: [StewardDecision]
    /// `nil` unless the read asked for it with `digest=1`, and when DIGEST.md is missing.
    public var digest: StewardDigest?

    public init(conductor: Conductor, members: [StewardMember], decisions: [StewardDecision], digest: StewardDigest?) {
        self.conductor = conductor
        self.members = members
        self.decisions = decisions
        self.digest = digest
    }

    private enum CodingKeys: String, CodingKey {
        case conductor, members, decisions, digest
    }

    /// A member or a decision that does not read is left out, as the snapshot's rows are, and a digest out of its form
    /// reads `nil`, as no digest (C3.7 "Values this build does not know"): the steward's members and decisions show
    /// whatever a newer gateway makes of its digest.
    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        conductor = try c.decode(Conductor.self, forKey: .conductor)
        members = try c.decode([Lossy<StewardMember>].self, forKey: .members).compactMap(\.value)
        decisions = try c.decode([Lossy<StewardDecision>].self, forKey: .decisions).compactMap(\.value)
        digest = try? c.decodeIfPresent(StewardDigest.self, forKey: .digest)
    }
}
