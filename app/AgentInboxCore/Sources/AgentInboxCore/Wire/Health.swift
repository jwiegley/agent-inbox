/// The gateway's health snapshot (C10.1): in every sync and in the stream's `health` frames, and the whole of the health
/// view.
///
/// Every key is optional, so `{}` decodes, as C2.4's example sync response sends it, and a section the gateway leaves
/// out is `nil`. The nested types follow C10.1's fields in its order; their timestamps and `cause`s are optional because
/// the gateway sends `null` for a moment that has not happened and a fault that is not there.
public struct Health: Codable, Hashable, Sendable {
    public var at: WireTime?
    public var gateway: GatewayInfo?
    public var scanner: ScannerInfo?
    public var hosts: [HostHealth]?
    /// How each source reads (`ok`, `unreadable`, `locked` or `stale`), by source name. The keys stay as the gateway
    /// sends them (`router_store`), never `routerStore`: the key strategies of `WireCoding` act on a type's property
    /// names and leave a dictionary's keys alone, which the tests pin on macOS and in the Simulator.
    public var sources: [String: String]?
    public var writes: Writes?
    public var routerCopy: RouterCopy?
    public var notifier: NotifierInfo?
    /// The calls in flight on each path (`router`, `discussion`, `conductor`).
    public var executors: [String: Int]?
    public var builds: [BuildHealth]?
    public var reconciliation: Reconciliation?

    public init(
        at: WireTime?, gateway: GatewayInfo?, scanner: ScannerInfo?, hosts: [HostHealth]?, sources: [String: String]?,
        writes: Writes?, routerCopy: RouterCopy?, notifier: NotifierInfo?, executors: [String: Int]?, builds: [BuildHealth]?,
        reconciliation: Reconciliation?
    ) {
        self.at = at
        self.gateway = gateway
        self.scanner = scanner
        self.hosts = hosts
        self.sources = sources
        self.writes = writes
        self.routerCopy = routerCopy
        self.notifier = notifier
        self.executors = executors
        self.builds = builds
        self.reconciliation = reconciliation
    }
}

/// The gateway itself (C10.1 `gateway`).
public struct GatewayInfo: Codable, Hashable, Sendable {
    /// `prod` or `dev`.
    public var env: String
    /// 40 hex; `nil` before the gateway first read its commit, and whenever git cannot read it (C10.1, CC-3).
    public var commit: String?
    public var startedAt: WireTime?

    public init(env: String, commit: String?, startedAt: WireTime?) {
        self.env = env
        self.commit = commit
        self.startedAt = startedAt
    }
}

/// The scanner's last pass and the hosts it reached (C10.1 `scanner`).
public struct ScannerInfo: Codable, Hashable, Sendable {
    public var lastPassAt: WireTime?
    /// `nil` before any pass (C10.1).
    public var lastPassOk: Bool?
    /// Seconds since the last pass; 300 or more makes the freshness line say so (C10.2). `nil` before any pass (C10.1).
    public var silentS: Int?
    public var hostsOk: [String]
    public var hostsFailed: [String]

    public init(lastPassAt: WireTime?, lastPassOk: Bool?, silentS: Int?, hostsOk: [String], hostsFailed: [String]) {
        self.lastPassAt = lastPassAt
        self.lastPassOk = lastPassOk
        self.silentS = silentS
        self.hostsOk = hostsOk
        self.hostsFailed = hostsFailed
    }
}

/// One host the scanner watches (C10.1 `hosts`).
public struct HostHealth: Codable, Hashable, Sendable {
    public var host: String
    public var reachable: Bool
    /// Since when the host has been in its present state, reachable or not: when `reachable` last changed, or when the host
    /// was first tried (the gateway sends it for a reachable host too).
    public var since: WireTime?
    public var openItems: Int
    public var blockingItems: Int

    public init(host: String, reachable: Bool, since: WireTime?, openItems: Int, blockingItems: Int) {
        self.host = host
        self.reachable = reachable
        self.since = since
        self.openItems = openItems
        self.blockingItems = blockingItems
    }
}

/// Whether answers can be carried out (C10.1 `writes`).
public struct Writes: Codable, Hashable, Sendable {
    /// `false` while writes are paused: the freshness line says `Answers paused on hera` (C10.2).
    public var enabled: Bool
    /// Set from hera only; a device never clears it (§13.10).
    public var killSwitch: Bool
    public var breaker: Breaker
    /// The paths that are paused for a cause of their own.
    public var paused: [PausedPath]

    public init(enabled: Bool, killSwitch: Bool, breaker: Breaker, paused: [PausedPath]) {
        self.enabled = enabled
        self.killSwitch = killSwitch
        self.breaker = breaker
        self.paused = paused
    }
}

/// The write breaker (C10.1 `writes.breaker`, and the answer of `POST /v1/breaker/reset`).
public struct Breaker: Codable, Hashable, Sendable {
    public var tripped: Bool
    public var since: WireTime?
    public var cause: String?

    public init(tripped: Bool, since: WireTime?, cause: String?) {
        self.tripped = tripped
        self.since = since
        self.cause = cause
    }
}

/// One paused write path (C10.1 `writes.paused[]`).
public struct PausedPath: Codable, Hashable, Sendable {
    /// `router`, `discussion` or `conductor`.
    public var path: String
    /// Why it is paused, such as `router_drift`.
    public var cause: String?
    public var since: WireTime?

    public init(path: String, cause: String?, since: WireTime?) {
        self.path = path
        self.cause = cause
        self.since = since
    }
}

/// The router copy the gateway runs, against the router's repository (C10.1 `router_copy`).
public struct RouterCopy: Codable, Hashable, Sendable {
    /// 40 hex; `nil` before the first approval (C10.1, CC-3).
    public var commit: String?
    public var approvedAt: WireTime?
    public var commitsSince: Int
    public var filesChanged: Int
    public var drift: Bool
    /// Which of R1, R2, R6 and R8 the approved copy carries, and whether its R2 takes the handover, by its markers (C8.9);
    /// `nil` from a gateway that does not report them.
    public var capabilities: RouterCapabilities?

    public init(
        commit: String?, approvedAt: WireTime?, commitsSince: Int, filesChanged: Int, drift: Bool,
        capabilities: RouterCapabilities? = nil
    ) {
        self.commit = commit
        self.approvedAt = approvedAt
        self.commitsSince = commitsSince
        self.filesChanged = filesChanged
        self.drift = drift
        self.capabilities = capabilities
    }
}

/// The router copy's capabilities (C10.1 `router_copy.capabilities`, C8.9): each `false` while its marker cannot be read.
/// `r8` is R8's one-time answers (`APP_ONE_TIME`), and `noThenChat` (`no_then_chat`) the No, then chat that R8 carries
/// besides them (S7): a gateway that serves four keys decodes it `false`, which fails closed. `handover` is R2's handover
/// of what the chat showed (`APP_HANDOVER`, C8.4), the sixth marker: a snapshot without the key reads it `false` too.
public struct RouterCapabilities: Codable, Hashable, Sendable {
    public var r1: Bool
    public var r2: Bool
    public var r6: Bool
    public var r8: Bool
    public var noThenChat: Bool
    public var handover: Bool

    public init(r1: Bool, r2: Bool, r6: Bool, r8: Bool, noThenChat: Bool = false, handover: Bool = false) {
        self.r1 = r1
        self.r2 = r2
        self.r6 = r6
        self.r8 = r8
        self.noThenChat = noThenChat
        self.handover = handover
    }

    private enum CodingKeys: String, CodingKey {
        case r1, r2, r6, r8, noThenChat, handover
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        r1 = try c.decode(Bool.self, forKey: .r1)
        r2 = try c.decode(Bool.self, forKey: .r2)
        r6 = try c.decode(Bool.self, forKey: .r6)
        r8 = try c.decode(Bool.self, forKey: .r8)
        noThenChat = try c.decodeIfPresent(Bool.self, forKey: .noThenChat) ?? false
        handover = try c.decodeIfPresent(Bool.self, forKey: .handover) ?? false
    }
}

/// The notifier (C10.1 `notifier`); `off` throughout slice 1.
public struct NotifierInfo: Codable, Hashable, Sendable {
    /// `off`, `ok` or `down`.
    public var state: String
    public var since: WireTime?
    public var sentToday: Int
    public var limit: Int
    /// `normal`, `summaries` or `health_only`.
    public var mode: String

    public init(state: String, since: WireTime?, sentToday: Int, limit: Int, mode: String) {
        self.state = state
        self.since = since
        self.sentToday = sentToday
        self.limit = limit
        self.mode = mode
    }
}

/// The build one device runs and how its last refresh went (C10.1 `builds[]`).
public struct BuildHealth: Codable, Hashable, Sendable {
    public var deviceId: String
    public var name: String
    /// 40 hex, or `dev`; `nil` for a device that has reported no build (C10.1, CC-3).
    public var commit: String?
    public var profileExpiresAt: WireTime?
    /// Whether the commit is one the audit chain approved (C9.4).
    public var approved: Bool
    /// `nil` for a device the refresh script has not touched yet.
    public var lastRefresh: LastRefresh?

    public init(
        deviceId: String, name: String, commit: String?, profileExpiresAt: WireTime?, approved: Bool, lastRefresh: LastRefresh?
    ) {
        self.deviceId = deviceId
        self.name = name
        self.commit = commit
        self.profileExpiresAt = profileExpiresAt
        self.approved = approved
        self.lastRefresh = lastRefresh
    }
}

/// How a device's last refresh ended (C10.1 `builds[].last_refresh`).
public struct LastRefresh: Codable, Hashable, Sendable {
    public var at: WireTime?
    /// `ok`, `partial` or `failed`.
    public var status: String
    /// One of C9.3's causes when the refresh did not end well.
    public var cause: String?

    public init(at: WireTime?, status: String, cause: String?) {
        self.at = at
        self.status = status
        self.cause = cause
    }
}

/// The day's check of Discord pages against the app's items (C10.1 `reconciliation`), for the history's footer (§5.4).
public struct Reconciliation: Codable, Hashable, Sendable {
    /// The local day, `2026-11-07`.
    public var date: String
    public var discordPages: Int
    public var appItems: Int
    public var missing: Int
    public var appOnly: Int
    public var missedMenus: Int

    public init(date: String, discordPages: Int, appItems: Int, missing: Int, appOnly: Int, missedMenus: Int) {
        self.date = date
        self.discordPages = discordPages
        self.appItems = appItems
        self.missing = missing
        self.appOnly = appOnly
        self.missedMenus = missedMenus
    }
}
