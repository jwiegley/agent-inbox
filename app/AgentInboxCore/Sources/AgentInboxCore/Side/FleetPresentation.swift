import Foundation

// What the Fleet shows of its snapshot (§10; C3.7, C10.2): each row's texts, its age and whether it is grey, a host's line
// and the header's segments. A view draws these as they stand and decides nothing. Every text is a `Lines` member or the
// gateway's own, and every one is made from the fleet, which is held in memory only (C1.6): nothing here is stored.

/// The two clocks an age is counted on (C3.7's ages and grey): the snapshot's `at`, hera's, and the time the device's own
/// clock has run since it read that snapshot.
///
/// The two are never compared with each other. A stamp of hera's is aged against `at`, hera's too, and the device adds only
/// what its own clock has counted since the read, so a device whose clock is hours off, as abroad, ages and greys nothing
/// for it.
public struct FleetClock: Equatable, Sendable {
    /// The snapshot's `at`: the gateway's clock when it served the snapshot.
    public let at: WireTime
    /// The device's clock when it read the snapshot.
    public let readAt: Date
    /// The device's clock now.
    public let now: Date

    public init(at: WireTime, readAt: Date, now: Date) {
        self.at = at
        self.readAt = readAt
        self.now = now
    }

    /// How long the device's clock may run after a read before the snapshot is old, in seconds (C3.7).
    private static let oldAfter: TimeInterval = 90

    /// How long the device's clock has run since the read, and no time when the clock was set back behind it.
    public var ran: TimeInterval {
        max(0, now.timeIntervalSince(readAt))
    }

    /// How long ago `moment`, a stamp of hera's, is: `at` less `moment` plus `ran`, in whole seconds rounded down, and no
    /// time for a moment that is still ahead.
    public func seconds(since moment: WireTime) -> Int {
        Int(max(0, (at.millis - moment.millis + Int64((ran * 1000).rounded(.down))) / 1000))
    }

    /// The snapshot was read more than 90 s ago by the device's clock: every value of it is grey, and the header reads
    /// `as of {time}`.
    public var old: Bool {
        ran > Self.oldAfter
    }
}

/// Whether a value is grey (C3.7, §10.4), judged between two of hera's stamps and never against the device's clock.
public enum FleetGrey {
    /// The periods of its source a value may be old before it is grey.
    private static let periods = 3
    /// The age of the read behind a said line or a last response from which it is grey, in milliseconds: three of its 60 s.
    private static let readOldAfterMillis: Int64 = 180_000
    /// How long before the snapshot's `at` a read the app holds may have been served before what it served is grey, in
    /// milliseconds: three of the 30 s at which the app asks again.
    private static let heldOldAfterMillis: Int64 = 90_000

    /// A value of a source read every `periodS` seconds, last at `asOf`, in a snapshot of `at`: grey when `at` is more than
    /// three periods after `asOf`, and when the source has never been read.
    public static func isGrey(asOf: WireTime?, periodS: Int, at: WireTime) -> Bool {
        guard let asOf else { return true }
        return at.millis - asOf.millis > Int64(periods * periodS) * 1000
    }

    /// A said line or a last response whose read was made at `asOf`, served by a read of `at`: grey when `at` is more than
    /// 180 s after `asOf`. With no `asOf` no read has been made, so there is no line to grey.
    public static func readIsGrey(asOf: WireTime?, at: WireTime) -> Bool {
        guard let asOf else { return false }
        return at.millis - asOf.millis > readOldAfterMillis
    }

    /// What a read of `readAt` served, the on-screen read's lines of a row or a session's detail, held under a snapshot
    /// of `at`: grey when `at` is more than 90 s after `readAt`. The app asks for both again every 30 s while they are
    /// shown, so a read that far behind the snapshot is one whose later asks failed, or one nothing asks for any more:
    /// a row past the first 50 on screen, a detail whose view has gone. Both stamps are hera's, so the device's clock
    /// does not enter.
    public static func heldIsGrey(readAt: WireTime, at: WireTime) -> Bool {
        at.millis - readAt.millis > heldOldAfterMillis
    }

    /// The period a session is judged by when the snapshot does not list its host: a remote's, the longer of the two.
    static let unlistedHostPeriodS = 60

    /// Whether a row is grey, and the `as of {time}` it then reads, from the read at `stamp`.
    struct Reading {
        var grey: Bool
        var asOf: String?
        /// The source's last read while the row is grey; `nil` while it is not, and for a source never read.
        var stamp: WireTime?

        /// A row that is as of two sources, this one and `other`: grey when either is, and as of the earlier of the reads
        /// that grey it, with nothing to read when neither has one.
        func with(_ other: Reading) -> Reading {
            let earlier = [self, other].filter { $0.stamp != nil }.min { ($0.stamp?.millis ?? 0) < ($1.stamp?.millis ?? 0) }
            return Reading(grey: grey || other.grey, asOf: earlier?.asOf, stamp: earlier?.stamp)
        }
    }

    /// A row whose values are as of `asOf`, of a source read every `periodS` seconds: grey by `isGrey` against the
    /// snapshot's `at`, or because the snapshot itself is old; and while grey it reads `as of {time}` from `asOf`, with
    /// nothing to read when the source has never been read.
    static func reading(asOf: WireTime?, periodS: Int, clock: FleetClock, timeZone: TimeZone) -> Reading {
        let grey = clock.old || isGrey(asOf: asOf, periodS: periodS, at: clock.at)
        return Reading(grey: grey, asOf: grey ? asOf.map { Lines.asOf(Lines.hm($0.date, timeZone)) } : nil, stamp: grey ? asOf : nil)
    }

    /// Whether the snapshot marks `host` unreachable, its listing failing: every session of it is then grey from that
    /// snapshot on, however new its last listing is, since the snapshot itself says the listing is stale (C3.7; RR2 of
    /// the first runs on the development gateway). A host the snapshot does not list is not one.
    static func isDown(_ host: FleetHost?) -> Bool {
        host?.reachable == false
    }

    /// `reading(asOf:periodS:clock:timeZone:)` for `session`, whose values are as of its host's listing: by `host`'s
    /// period, and by a remote's when the snapshot lists no host of that name. A session of a host the snapshot marks
    /// unreachable (`isDown`) is grey whatever that listing's age, and reads `as of {time}` from it, the host's last.
    static func reading(of session: FleetSession, host: FleetHost?, clock: FleetClock, timeZone: TimeZone) -> Reading {
        let listed = reading(
            asOf: session.asOf, periodS: host?.periodS ?? unlistedHostPeriodS, clock: clock, timeZone: timeZone)
        guard isDown(host), !listed.grey else { return listed }
        return Reading(grey: true, asOf: session.asOf.map { Lines.asOf(Lines.hm($0.date, timeZone)) }, stamp: session.asOf)
    }

    /// `reading(asOf:periodS:clock:timeZone:)` for one of the snapshot's `sources`. A source the snapshot does not name has
    /// no last read, which is grey whatever its period.
    static func reading(_ source: FleetSource?, clock: FleetClock, timeZone: TimeZone) -> Reading {
        reading(asOf: source?.asOf, periodS: source?.periodS ?? 0, clock: clock, timeZone: timeZone)
    }
}

/// The parts of a row's or a host's line as one line, joined by ` · ` as the freshness line's segments are.
private func joined(_ parts: [String]) -> String {
    parts.joined(separator: " · ")
}

/// What a session's row shows (§10.1 to §10.4).
public struct FleetRow: Equatable, Sendable, Identifiable {
    /// The session's id.
    public let id: String
    /// The session's word; `nil` for a status this build does not know, which shows its reason alone (C3.7).
    public let word: String?
    /// The session's title, a Positron session's included (C1.6), and its id when it has none.
    public let title: String
    public let host: String
    /// The gateway's `reason.text`, as it stands.
    public let reason: String
    /// `director`, `steward` or `conductor`; `nil` for a session with no role.
    public let roleMark: String?
    /// The doing line while the on-screen read gives one, else the said line, else `nil` (C3.7's on-screen read).
    public let last: String?
    /// `last` is grey: a doing line as the row is, a said line by the read that served it, either once that read is
    /// more than 90 s behind the snapshot, and either with its row while the snapshot marks the session's host
    /// unreachable.
    public let lastGrey: Bool
    /// `as of {time}` for `last` while it is grey: a said line's from the read its `said` comes from, and a line whose
    /// on-screen read is more than 90 s behind the snapshot from that read's `at` when it has no other. `nil` while
    /// `last` is not grey, for a doing line that is grey only as its row is, when no time is known, when the row's
    /// own `asOf` reads the same, which then says it once, and for a session of an unreachable host, whose row and
    /// line are as of the host's last listing, the row's one `asOf`.
    public let lastAsOf: String?
    /// Since the session's last activity, `11m`; `nil` when the listing gives none.
    public let age: String?
    /// `as of {time}` while the row is grey; `nil` when its host has never been listed.
    public let asOf: String?
    /// The row's word, reason and age are as of a listing more than three of its host's periods old, of a host the
    /// snapshot marks unreachable, or of a snapshot the device read more than 90 s ago.
    public let grey: Bool
    /// The row as VoiceOver reads it (§15).
    public let accessibilityLabel: String

    /// The row of `session`, whose host is `host` (`nil` when the snapshot lists none of that name), with `read`, the
    /// on-screen read's answer for it, served by a read whose `at` is `readAt`.
    public static func make(
        session: FleetSession, host: FleetHost?, read: SessionRead?, readAt: WireTime?, clock: FleetClock, timeZone: TimeZone
    ) -> FleetRow {
        let listing = FleetGrey.reading(of: session, host: host, clock: clock, timeZone: timeZone)
        let word = Lines.fleetWord(session.status)
        let title = session.title ?? session.id
        let roleMark = session.role.flatMap(Lines.roleMark)
        let idle = session.lastActivityAt.map(clock.seconds(since:))
        let last = lastLine(
            read, readAt: readAt, rowGrey: listing.grey, hostDown: FleetGrey.isDown(host), clock: clock, timeZone: timeZone)
        let ownAsOf = last.asOf.map { Lines.asOf(Lines.hm($0.date, timeZone)) }
        let lastAsOf = ownAsOf == listing.asOf ? nil : ownAsOf
        return FleetRow(
            id: session.id, word: word, title: title, host: session.host, reason: session.reason.text, roleMark: roleMark,
            last: last.text, lastGrey: last.grey, lastAsOf: lastAsOf, age: idle.map(Ages.short(seconds:)), asOf: listing.asOf,
            grey: listing.grey,
            accessibilityLabel: Lines.fleetRowSpoken(
                word: word, title: title, host: session.host, reason: session.reason.text, role: roleMark,
                age: idle.map(Ages.spoken(seconds:)), after: [last.text, lastAsOf, listing.asOf].compactMap { $0 }))
    }

    /// C3.7's rule for a row's last line: `doing: {doing}` while the read names what the session does, else its said line,
    /// with its time when the read gives one, else none.
    ///
    /// A doing line is from the session's row as its host last listed it, so it is grey as the row is. A said line is grey
    /// by the read that served it, or because the snapshot is old. Either is grey too once the on-screen read that served
    /// it is more than 90 s behind the snapshot (`FleetGrey.heldIsGrey`): the model keeps a row's lines while the asks
    /// for them fail and after the row has left the rows asked for, and such a line is not what the session does or
    /// said now. When the read's `at` is not known, nothing is judged by it.
    ///
    /// `asOf` is what a grey line is as of, so that no colour says it alone (§15): a said line's is the read's own
    /// `as_of`, when its `said` was read, and where the read gives none, the on-screen read's `at` while that is what
    /// greys it; a doing line's is the on-screen read's `at` while that greys it, and none while it is grey only as its
    /// row is, whose own `as of` then stands under it.
    ///
    /// While the snapshot marks the session's host unreachable, `hostDown`, the line, doing or said, is grey with its
    /// row and has no `asOf` of its own: hera reads no session of an unreachable host, so the line is what the session
    /// did or said when that host was last listed, and the row's `as of` says it once (RR2).
    private static func lastLine(
        _ read: SessionRead?, readAt: WireTime?, rowGrey: Bool, hostDown: Bool, clock: FleetClock, timeZone: TimeZone
    ) -> (text: String?, grey: Bool, asOf: WireTime?) {
        let held = readAt.map { FleetGrey.heldIsGrey(readAt: $0, at: clock.at) } ?? false
        if let doing = read?.doing {
            return (Lines.doing(doing), rowGrey || held, held && !hostDown ? readAt : nil)
        }
        guard let read, let said = read.said else { return (nil, false, nil) }
        if hostDown {
            return (Lines.said(said, at: read.saidAt.map { Lines.hm($0.date, timeZone) }), true, nil)
        }
        let readOld = readAt.map { FleetGrey.readIsGrey(asOf: read.asOf, at: $0) } ?? false
        let grey = clock.old || readOld || held
        return (
            Lines.said(said, at: read.saidAt.map { Lines.hm($0.date, timeZone) }), grey,
            grey ? read.asOf ?? (held ? readAt : nil) : nil
        )
    }
}

/// What the director's or a steward's row shows (§10.5).
public struct ConductorRow: Equatable, Sendable, Identifiable {
    /// The conductor's name.
    public let id: String
    public let name: String
    /// A steward's `+{topic}`; `nil` for the director.
    public let topic: String?
    /// Its session's word; `nil` without a session, for a status this build does not know, and against an older gateway.
    public let word: String?
    /// Its session's `reason.text`, as it stands; `nil` wherever there is no session to give one.
    public let reason: String?
    /// A steward's STATUS line, the director's running line, `not running`, or slice 1's line against an older gateway.
    public let line: String
    /// `as of {time}` while the row is grey, from the read that greys it, the earlier when both do; `nil` when that
    /// source has never been read.
    public let asOf: String?
    /// The row is as of a read of its source more than three periods old, or its session's word and reason are as of a
    /// listing of the session's host more than three of that host's periods old, or of a host the snapshot marks
    /// unreachable, or the snapshot is one the device read more than 90 s ago.
    public let grey: Bool
    /// The row's own source alone is grey, `sources.stewards` for a steward and `sources.conductors` for the
    /// director, or the snapshot is old; never by its session's host's listing. What is as of that source and of
    /// nothing else greys by this: a steward's Purpose, which is TOPIC.md's (G2 of the fix wave's re-review).
    public let sourceGrey: Bool
    /// The conductor's session, which a tap opens; `nil` for a conductor that has none.
    public let sessionId: String?
    public let isSteward: Bool
    /// The row as VoiceOver reads it (§15).
    public let accessibilityLabel: String

    /// A Conductor's `role` for a steward (C3.2).
    static let stewardRole = "steward"
    /// A STATUS `doorbell` that the row reports. `ok` and a value this build does not know show nothing (C3.7).
    private static let doorbellMissing = "missing"

    /// The row of `conductor`, whose session is `session` (`nil` when the snapshot holds none for it), listed by `host`
    /// (`nil` when the snapshot lists no host of the session's).
    ///
    /// Against an older gateway (`older`, a snapshot without sessions) the row is slice 1's: `Lines.conductor`'s line, no
    /// word, and never grey, since that snapshot names no source to judge it by. Otherwise a conductor with no session reads
    /// `not running`; a steward reads its STATUS line, or `no STATUS`, and is as of `sources.stewards`; the director reads
    /// whether it runs and the scanner's last pass, `scannerLastPassAt` from the health snapshot, and is as of
    /// `sources.conductors`. The last pass and a steward's last post are hera's stamps, aged from the snapshot's `at`.
    ///
    /// The word and the reason are the session's, which the Fleet draws nowhere else (`FleetSections.make`), and they are
    /// as of its host's listing: the row is grey by that listing too, as the session's own row would be (the ruling on
    /// Task 3's parked finding), by `host`'s period, and a remote's when the snapshot does not list the host, and at
    /// once while the snapshot marks that host unreachable (RR2). A row with no session to show, and an older
    /// gateway's, is judged by its source alone.
    public static func make(
        conductor: Conductor, session: FleetSession?, host: FleetHost?, sources: FleetSources?, scannerLastPassAt: WireTime?,
        clock: FleetClock, older: Bool, timeZone: TimeZone
    ) -> ConductorRow {
        let isSteward = conductor.role == stewardRole
        let topic = conductor.topic.map(Lines.plus)
        let session = older || conductor.sessionId == nil ? nil : session
        let word = session.flatMap { Lines.fleetWord($0.status) }
        let reason = session?.reason.text

        let line: String
        if older {
            line = Lines.conductor(role: conductor.role, host: conductor.host, running: conductor.running)
        } else if conductor.sessionId == nil {
            line = Lines.notRunning
        } else if isSteward {
            line = stewardLine(conductor.steward?.status, clock: clock)
        } else {
            let lastScan = scannerLastPassAt.map { Ages.within(seconds: clock.seconds(since: $0)) }
            line = Lines.directorLine(running: conductor.running, lastScan: lastScan)
        }

        let source = isSteward ? sources?.stewards : sources?.conductors
        let own = older
            ? FleetGrey.Reading(grey: false, asOf: nil) : FleetGrey.reading(source, clock: clock, timeZone: timeZone)
        var read = own
        if let session {
            read = read.with(FleetGrey.reading(of: session, host: host, clock: clock, timeZone: timeZone))
        }
        return ConductorRow(
            id: conductor.name, name: conductor.name, topic: topic, word: word, reason: reason, line: line, asOf: read.asOf,
            grey: read.grey, sourceGrey: own.grey, sessionId: conductor.sessionId, isSteward: isSteward,
            accessibilityLabel: Lines.conductorRowSpoken(
                name: conductor.name, topic: topic, word: word, reason: reason, line: line, asOf: read.asOf))
    }

    /// A steward's line from its STATUS: `no STATUS` without one, else its tick, its open and active questions and its last
    /// post, with `doorbell missing` after them while STATUS reports it so.
    private static func stewardLine(_ status: StewardStatus?, clock: FleetClock) -> String {
        guard let status else { return Lines.noStatus }
        let lastPost = status.lastPostAt.map { Ages.within(seconds: clock.seconds(since: $0)) }
        let line = Lines.stewardLine(tick: status.tick, open: status.open, active: status.active, lastPost: lastPost)
        return status.doorbell == doorbellMissing ? joined([line, Lines.doorbellMissing]) : line
    }
}

/// What a topic's row shows (§10.5).
public struct TopicRow: Equatable, Sendable, Identifiable {
    /// The channel, without its `+`.
    public let id: String
    /// `+{channel}`.
    public let name: String
    /// Its posts in 7 days, its newest post and its listed subscribers: `12 posts in 7 days · last 18:48Z · 3 members`.
    public let line: String
    /// `as of {time}` while the row is grey; `nil` when the channels have never been read.
    public let asOf: String?
    /// The row is as of a read of `sources.channels` more than three periods old, or of a snapshot the device read more
    /// than 90 s ago.
    public let grey: Bool
    /// The steward whose topic this is; `nil` for a topic with none.
    public let steward: String?
    /// The row as VoiceOver reads it (§15).
    public let accessibilityLabel: String

    public static func make(topic: FleetTopic, sources: FleetSources?, clock: FleetClock, timeZone: TimeZone) -> TopicRow {
        let name = Lines.plus(topic.channel)
        let line = joined([
            Lines.posts(topic.posts7d), Lines.lastPost(topic.lastPostAt.map { Lines.hmZ($0.date) }),
            Lines.members(topic.subscribers.count),
        ])
        let read = FleetGrey.reading(sources?.channels, clock: clock, timeZone: timeZone)
        return TopicRow(
            id: topic.channel, name: name, line: line, asOf: read.asOf, grey: read.grey, steward: topic.steward,
            accessibilityLabel: Lines.topicRowSpoken(name: name, line: line, asOf: read.asOf))
    }
}

/// The line under a host's heading (§10.1): its reach while unreachable and its archived sessions.
public enum HostLine {
    /// `unreachable since {time}`, from the host's `since`, while its listing fails, and `{n} archived` while it has any,
    /// joined by ` · `; `nil` when neither applies.
    public static func make(_ host: FleetHost, timeZone: TimeZone) -> String? {
        var parts: [String] = []
        if !host.reachable {
            parts.append(Lines.hostUnreachableSince(Lines.hm(host.since.date, timeZone)))
        }
        if host.archived > 0 {
            parts.append(Lines.archived(host.archived))
        }
        return parts.isEmpty ? nil : joined(parts)
    }
}

/// The Fleet's header line (C10.2, §10.4): the feed's own health.
public enum FleetHeader {
    /// The fleet's three readers in the order their failure lines take, by their names in the health snapshot's `sources`.
    private static let readers = ["channels", "mail_doctor", "session_output"]

    /// The segments that apply, in C10.2's order.
    ///
    /// The first is the freshness line's first: the connection, or `refusal`, hera's own line. The others show only while
    /// the snapshot serves sessions, so against an older gateway and before the first read the header is that segment alone:
    /// `as of {time}`, from the snapshot's `at`, while the device read it more than 90 s ago; the scanner's silence, as the
    /// freshness line has it; `{host} {n}` for the first host, hera, and the sessions it lists; `remotes {n}`, the other
    /// hosts' summed, while there is one; `{host} unreachable {age}` for each host whose listing fails, since its `since`;
    /// `mail paused on {host}`, which reads `mail paused on {host} as of {time}` while the read behind it is old
    /// (`mailPaused(_:in:old:timeZone:)`); and the failure line of each of the fleet's readers that the health snapshot
    /// calls `unreadable` (`HealthLines.fleetSourceFailure`). `clock` is `nil` when no snapshot's read is there to count
    /// from, which leaves the ages out.
    public static func segments(
        connection: ConnectionState, refusal: String?, snapshot: FleetResponse?, health: Health?, clock: FleetClock?,
        timeZone: TimeZone, now: Date
    ) -> [String] {
        let freshness = FreshnessLine.kindedSegments(
            connection: connection, refusal: refusal, health: health, counts: nil, buildDaysLeft: nil, now: now,
            timeZone: timeZone)
        var segments = freshness.prefix(1).map(\.text)
        guard let snapshot, snapshot.sessions != nil else { return segments }

        if clock?.old == true {
            segments.append(Lines.asOf(Lines.hm(snapshot.at.date, timeZone)))
        }
        segments += freshness.filter { $0.kind == .scannerSilent }.map(\.text)
        let hosts = snapshot.hosts ?? []
        if let first = hosts.first {
            segments.append(Lines.fleetHostCount(first.host, first.listed))
        }
        if hosts.count > 1 {
            segments.append(Lines.fleetRemotes(hosts.dropFirst().reduce(0) { $0 + $1.listed }))
        }
        for host in hosts where !host.reachable {
            let age = clock.map { Ages.short(seconds: $0.seconds(since: host.since)) }
            segments.append(Lines.hostUnreachable(host.host, age: age))
        }
        for host in hosts where host.mailPaused == true {
            segments.append(mailPaused(host.host, in: snapshot, old: clock?.old == true, timeZone: timeZone))
        }
        segments += readers.compactMap { HealthLines.fleetSourceFailure($0, state: health?.sources?[$0]) }
        return segments
    }

    /// The model's own line (`FleetModel.line`) as the Fleet's list draws it under the header whose segments are
    /// `segments`: `line`, but `nil` where the header already says it, word for word, as one of its segments. The line
    /// of a read that got no answer is the connection's offline line, which is the header's first segment while the
    /// connection is offline, and hera's refusal is that segment while it stands: said once, in the header (RR5 of the
    /// first runs on the development gateway). Any other line, a chat that could not be opened, a refusal the header
    /// does not carry, or the offline line under a header that still reads Live, stands.
    public static func ownLine(_ line: String?, under segments: [String]) -> String? {
        guard let line, !segments.contains(line) else { return nil }
        return line
    }

    /// The one line the Fleet's list draws under the header whose segments are `segments`, `nil` for none.
    ///
    /// Where there is no snapshot to draw, `snapshot` `nil`, and hera cannot be reached, `connection` offline, it is
    /// the list's own, `Nothing to show while hera is unreachable`, whatever the model's line: the fleet is held in
    /// memory only and goes when the app leaves the front (C1.6), the read that follows gets no answer, and the
    /// model's offline line is the header's, so without it the Fleet stood blank under its header (surprise 2 of the
    /// second run on the development gateway). In every other state it is the model's own line as `ownLine` gives
    /// it: with a snapshot the header and the grey rows say that hera is not heard, and with none while hera is heard
    /// the first read is still under way, or its refusal stands in the header.
    public static func listLine(
        _ line: String?, under segments: [String], snapshot: FleetResponse?, connection: ConnectionState
    ) -> String? {
        if snapshot == nil, case .offline = connection { return Lines.nothingToShowWhileUnreachable }
        return ownLine(line, under: segments)
    }

    /// The segment for `host`, whose `mail_paused` is true. A Host's `mail_paused` is as of `sources.mail_doctor` (C3.7):
    /// while that source is grey against the snapshot's `at` (`FleetGrey.isGrey`), or the snapshot itself is `old`, the
    /// segment says since when, `mail paused on {host} as of {time}`, `{time}` from the doctor's `as_of`. With no `as_of`
    /// to give, the segment stands as it is: the gateway serves no pause before a good read, so that state is no
    /// gateway's.
    private static func mailPaused(_ host: String, in snapshot: FleetResponse, old: Bool, timeZone: TimeZone) -> String {
        let doctor = snapshot.sources?.mailDoctor
        guard let asOf = doctor?.asOf,
              old || FleetGrey.isGrey(asOf: asOf, periodS: doctor?.periodS ?? 0, at: snapshot.at)
        else { return Lines.mailPaused(on: host) }
        return Lines.mailPaused(on: host, asOf: Lines.hm(asOf.date, timeZone))
    }
}
