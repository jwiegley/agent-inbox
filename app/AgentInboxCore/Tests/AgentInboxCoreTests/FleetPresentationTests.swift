import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// What the Fleet's rows and its header show (C3.7's ages and grey, C10.2's header, §10), over C3.7's example fleet.
@Suite struct FleetPresentationTests {
    let fleet = fullFleet()
    func clock(ran: TimeInterval = 0, deviceOff: TimeInterval = 0) -> FleetClock {
        let read = fleetT0 + deviceOff
        return FleetClock(at: fleet.at, readAt: read, now: read + ran)
    }
    func row(_ index: Int, read: SessionRead? = nil, readAt: WireTime? = nil, clock c: FleetClock? = nil, edit: (inout FleetSession) -> Void = { _ in }) -> FleetRow {
        var s = fleet.sessions![index]; edit(&s)
        return FleetRow.make(session: s, host: fleet.hosts!.first { $0.host == s.host }, read: read, readAt: readAt,
                             clock: c ?? clock(), timeZone: losAngeles)
    }
    func t(_ s: String) -> WireTime { WireTime(string: s)! }

    @Test func greyIsMoreThanThreePeriodsOrNoRead() {
        let at = t("2026-11-07T22:20:05.000Z")
        #expect(!FleetGrey.isGrey(asOf: t("2026-11-07T22:19:35.000Z"), periodS: 10, at: at))
        #expect(FleetGrey.isGrey(asOf: t("2026-11-07T22:19:34.000Z"), periodS: 10, at: at))
        #expect(!FleetGrey.isGrey(asOf: t("2026-11-07T22:17:05.000Z"), periodS: 60, at: at))
        #expect(FleetGrey.isGrey(asOf: t("2026-11-07T22:17:04.000Z"), periodS: 60, at: at) && FleetGrey.isGrey(asOf: nil, periodS: 10, at: at))
        #expect(!FleetGrey.readIsGrey(asOf: t("2026-11-07T22:17:05.000Z"), at: at) && FleetGrey.readIsGrey(asOf: t("2026-11-07T22:17:04.000Z"), at: at))
        #expect(!FleetGrey.readIsGrey(asOf: nil, at: at))
    }

    @Test func aRowShowsItsWordReasonAgeAndLastLine() {
        let said = SessionRead(id: FleetIDs.ares, said: "I compared the two migration files.", saidAt: t("2026-11-07T22:08:09.000Z"),
                               doing: nil, asOf: t("2026-11-07T22:20:05.000Z"))
        let ares = row(0, read: said, readAt: fleet.at)
        #expect(ares.word == "Needs you" && ares.title == "ares-pipeline" && ares.host == "hera" && ares.reason == "1 waiting on you")
        #expect(ares.age == "11m" && ares.last == #"said 14:08 "I compared the two migration files.""# && !ares.grey && !ares.lastGrey && ares.asOf == nil)
        #expect(ares.accessibilityLabel == #"Needs you, ares-pipeline, on hera, 1 waiting on you, 11 minutes ago. said 14:08 "I compared the two migration files.""#)
        let doing = SessionRead(id: FleetIDs.andoria, said: "Pushed a59751f", saidAt: nil, doing: "workflow ledger-check 3/5 · 6m12s", asOf: fleet.at)
        #expect(row(4, read: doing, readAt: fleet.at).last == "doing: workflow ledger-check 3/5 · 6m12s" && row(4).age == "1m" && row(4).last == nil)
        #expect(row(1).title == "positron-eval-harness" && row(1).age == "now" && row(2).roleMark == "director" && row(3).roleMark == "steward")
        let far = SessionRead(id: FleetIDs.clio, said: "Translated chapter 3.", saidAt: nil, doing: nil, asOf: t("2026-11-07T20:13:02.000Z"))
        let clio = row(5, read: far, readAt: fleet.at)
        #expect(clio.word == "Unreachable" && clio.reason == "clio unreachable since 12:14" && clio.grey && clio.asOf == "as of 12:13")
        #expect(clio.age == "2h" && clio.last == #"said "Translated chapter 3.""# && clio.lastGrey)
        #expect(clio.accessibilityLabel == #"Unreachable, pi-translate, on clio, clio unreachable since 12:14, 2 hours ago. said "Translated chapter 3.". as of 12:13"#)
        #expect(row(0) { $0.asOf = nil }.grey && row(0) { $0.asOf = nil }.asOf == nil && row(0) { $0.lastActivityAt = nil }.age == nil)
        #expect(row(0) { $0.title = nil }.title == FleetIDs.ares)
    }

    /// M30 of the whole-branch review: a row is judged by its own host's period. hera's sessions, most of the fleet, by
    /// three of hera's 10 s, to the second, and a remote's by three of its 60 s; neither by the other's.
    @Test func aRowIsGreyByItsOwnHostsPeriod() {
        func listed(_ index: Int, _ asOf: String) -> FleetRow { row(index) { $0.asOf = t("2026-11-07T\(asOf).000Z") } }
        #expect(!listed(0, "22:19:35").grey && listed(0, "22:19:35").asOf == nil)
        #expect(listed(0, "22:19:34").grey && listed(0, "22:19:34").asOf == "as of 14:19")
        #expect(!listed(4, "22:17:05").grey && listed(4, "22:17:05").asOf == nil)
        #expect(listed(4, "22:17:04").grey && listed(4, "22:17:04").asOf == "as of 14:17")
    }

    /// M32 (a) of the whole-branch review, C1.6: the on-screen read is one of the six calls that serve a Positron
    /// session's text, and its row shows that line like any other's, said or doing, drawn and spoken.
    @Test func aPositronSessionsRowShowsItsLastLine() {
        let said = SessionRead(id: FleetIDs.positron, said: "Scoring run 14 against the held-out set.", saidAt: t("2026-11-07T22:19:58.000Z"),
                               doing: nil, asOf: fleet.at)
        let positron = row(1, read: said, readAt: fleet.at)
        #expect(fleet.sessions![1].positron && positron.title == "positron-eval-harness")
        #expect(positron.last == #"said 14:19 "Scoring run 14 against the held-out set.""# && !positron.lastGrey)
        #expect(positron.accessibilityLabel == #"Working, positron-eval-harness, on hera, turn running, now. said 14:19 "Scoring run 14 against the held-out set.""#)
        let doing = SessionRead(id: FleetIDs.positron, said: said.said, saidAt: said.saidAt, doing: "agent: score run 14", asOf: fleet.at)
        #expect(row(1, read: doing, readAt: fleet.at).last == "doing: agent: score run 14")
    }

    /// Review Focus 4.
    @Test func aStatusThisBuildDoesNotKnowShowsItsReasonAlone() {
        let odd = row(0) { $0.status = "napping"; $0.reason = FleetReason(code: "napping", text: "napping until 15:00") }
        #expect(odd.word == nil && odd.reason == "napping until 15:00")
        #expect(odd.accessibilityLabel == "ares-pipeline, on hera, napping until 15:00, 11 minutes ago")
    }

    /// Review Focus 1: hours of difference between the two clocks change nothing; only the device's own run counts.
    @Test func aDeviceClockHoursOffNeitherGreysNorAges() {
        for off in [-5 * 3600.0, 0, 9 * 3600.0] {
            let c = clock(deviceOff: off), ares = row(0, clock: c)
            #expect(!ares.grey && ares.age == "11m", "\(off)")
            #expect(row(0, clock: clock(ran: 120, deviceOff: off)).age == "13m")
            // The director's last scan and a steward's last post are hera's stamps against the snapshot's `at`, too.
            let scan = WireTime(string: "2026-11-07T22:19:25.000Z")
            #expect(ConductorRow.make(conductor: fleet.conductors[0], session: fleet.sessions![2], host: fleet.hosts![0], sources: fleet.sources, scannerLastPassAt: scan,
                                      clock: c, older: false, timeZone: losAngeles).line == "running · last scan 40 s ago", "\(off)")
            #expect(ConductorRow.make(conductor: fleet.conductors[1], session: fleet.sessions![3], host: fleet.hosts![0], sources: fleet.sources, scannerLastPassAt: scan,
                                      clock: c, older: false, timeZone: losAngeles).line == "tick 15 · open 6 · active 2 · last post 19m ago", "\(off)")
        }
        let back = FleetClock(at: fleet.at, readAt: fleetT0, now: fleetT0 - 600)   // the clock set back while the Fleet is open
        #expect(back.ran == 0 && !back.old && row(0, clock: back).age == "11m")
    }

    /// Review Focus 2.
    @Test func aSnapshotReadNinetySecondsAgoGreysEverything() {
        #expect(!clock(ran: 90).old && clock(ran: 91).old)
        let old = clock(ran: 91)
        #expect(row(0, clock: old).grey && row(0, clock: old).asOf == "as of 14:20")
        let header = FleetHeader.segments(connection: .live(lastHeard: fleetT0 + 91), refusal: nil, snapshot: fleet, health: nil,
                                          clock: old, timeZone: losAngeles, now: fleetT0 + 91)
        #expect(header == ["Live · synced 0 s ago", "as of 14:20", "hera 4", "remotes 2", "clio unreachable 2h"])
    }

    @Test func theHeaderIsC102s() {
        var health = Fixtures.streamBasicHealth
        func header(_ snapshot: FleetResponse?, _ health: Health?) -> [String] {
            FleetHeader.segments(connection: .live(lastHeard: fleetT0), refusal: nil, snapshot: snapshot, health: health,
                                 clock: clock(), timeZone: losAngeles, now: fleetT0)
        }
        #expect(header(fleet, nil) == ["Live · synced 0 s ago", "hera 4", "remotes 2", "clio unreachable 2h"])
        // M31 (a) of the whole-branch review, Review Focus 1 on the header: a host's `unreachable {age}` is counted
        // from the snapshot's `at`, hera's, and a device whose clock is hours off, as abroad, reads the same age.
        for off in [-5 * 3600.0, 9 * 3600.0] {
            func away(ran: TimeInterval) -> [String] {
                FleetHeader.segments(connection: .live(lastHeard: fleetT0 + off + ran), refusal: nil, snapshot: fleet, health: nil,
                                     clock: clock(ran: ran, deviceOff: off), timeZone: losAngeles, now: fleetT0 + off + ran)
            }
            #expect(away(ran: 0) == ["Live · synced 0 s ago", "hera 4", "remotes 2", "clio unreachable 2h"], "\(off)")
            #expect(away(ran: 60 * 60).last == "clio unreachable 3h", "\(off)")
        }
        // M31 (b): since the host's `since`, when its listing began to fail, and not its `as_of`, its last good listing.
        var apart = fleet; apart.hosts![2].asOf = t("2026-11-07T19:13:02.000Z")
        #expect(header(apart, nil).last == "clio unreachable 2h")
        apart.hosts![2].since = t("2026-11-07T17:14:00.000Z"); apart.hosts![2].asOf = fleet.hosts![2].asOf
        #expect(header(apart, nil).last == "clio unreachable 5h")
        health.scanner?.silentS = 420
        health.sources = ["channels": "unreadable", "mail_doctor": "unreadable", "session_output": "unreadable", "catalog": "unreadable", "stewards": "stale"]
        var paused = fleet; paused.hosts![0].mailPaused = true
        #expect(header(paused, health) == ["Live · synced 0 s ago", "Scanner silent 7 min: the stream may be incomplete", "hera 4", "remotes 2",
            "clio unreachable 2h", "mail paused on hera", "Topics unreadable: agent-mail channels failed",
            "Mail pause unknown: agent-mail doctor failed", "Last responses unreadable: agent-deck session output failed"])
        var alone = fleet; alone.hosts = [fleet.hosts![0]]
        #expect(header(alone, nil) == ["Live · synced 0 s ago", "hera 4"])
        let older = FleetResponse(fleetRev: 1, at: fleet.at, conductors: fleet.conductors)
        #expect(header(older, health) == ["Live · synced 0 s ago"] && header(nil, health) == ["Live · synced 0 s ago"])
        #expect(FleetHeader.segments(connection: .offline(lastSynced: nil), refusal: "This device was revoked.", snapshot: fleet, health: nil,
                                     clock: clock(), timeZone: losAngeles, now: fleetT0).first == "This device was revoked.")
    }

    /// F15 of the whole-branch review, ruled: a Host's `mail_paused` is as of `sources.mail_doctor` (C3.7's table, three
    /// periods of 300 s). While that read is grey against the snapshot's `at`, or the snapshot is old, the segment says
    /// since when; with no `as_of` it stands as it is. The doctor not having run for a quarter of an hour without a
    /// failure, which health calls `stale` and gives no line, is the state that had no sign.
    @Test func theHeadersMailPauseSaysSinceWhenWhileItsReadIsOld() {
        func header(doctor: FleetSource?, sources: Bool = true, clock c: FleetClock? = nil, health: Health? = nil) -> [String] {
            var paused = fleet; paused.hosts![0].mailPaused = true
            paused.sources = sources ? FleetSources(conductors: fleet.sources?.conductors, stewards: fleet.sources?.stewards,
                                                    channels: fleet.sources?.channels, mailDoctor: doctor) : nil
            return FleetHeader.segments(connection: .live(lastHeard: fleetT0), refusal: nil, snapshot: paused, health: health,
                                        clock: c ?? clock(), timeZone: losAngeles, now: fleetT0)
        }
        func doctor(_ asOf: String?) -> FleetSource { FleetSource(periodS: 300, asOf: asOf.map(t), truncated: nil) }
        let before = ["Live · synced 0 s ago", "hera 4", "remotes 2", "clio unreachable 2h"]
        #expect(header(doctor: fleet.sources?.mailDoctor) == before + ["mail paused on hera"])
        #expect(header(doctor: doctor("2026-11-07T22:05:05.000Z")) == before + ["mail paused on hera"])           // three periods to the second
        #expect(header(doctor: doctor("2026-11-07T22:05:04.000Z")) == before + ["mail paused on hera as of 14:05"])
        var health = Fixtures.streamBasicHealth
        for state in ["ok", "stale"] {
            health.sources = ["mail_doctor": state]
            #expect(header(doctor: doctor("2026-11-07T20:00:00.000Z"), health: health) == before + ["mail paused on hera as of 12:00"], "\(state)")
        }
        // An old snapshot greys it as every value, as of the doctor's read.
        #expect(header(doctor: fleet.sources?.mailDoctor, clock: clock(ran: 91))
            == ["Live · synced 0 s ago", "as of 14:20", "hera 4", "remotes 2", "clio unreachable 2h", "mail paused on hera as of 14:17"])
        // No `as_of` to give, and a snapshot without the source or without its sources: the segment as it is.
        #expect(header(doctor: doctor(nil)) == before + ["mail paused on hera"] && header(doctor: nil) == before + ["mail paused on hera"])
        #expect(header(doctor: nil, sources: false, clock: clock(ran: 91)).last == "mail paused on hera")
        // A doctor that fails keeps its failure line beside the mark, as C10.2 has it.
        health.sources = ["mail_doctor": "unreadable"]
        #expect(header(doctor: doctor("2026-11-07T22:05:04.000Z"), health: health)
            == before + ["mail paused on hera as of 14:05", "Mail pause unknown: agent-mail doctor failed"])
    }

    /// G-W4 of the gateway's review: in the first moments after a start the snapshot lists hera alone, not yet listed,
    /// `reachable` false, `as_of` null, no session, `since` the gateway's start. The header reads it by C10.2 as it stands:
    /// hera with no session and unreachable for the seconds since that start, an age that says how new the state is, with
    /// no remotes and nothing of mail, whose `mail_paused` is null before the doctor's first good read.
    @Test func theHeaderInTheFirstMomentsAfterAStart() throws {
        let json = #"""
            {"fleet_rev": 1, "at": "2026-11-07T22:20:05.000Z",
             "sources": {"conductors": {"period_s": 30, "as_of": null}, "stewards": {"period_s": 10, "as_of": null},
                         "channels": {"period_s": 60, "as_of": null}, "mail_doctor": {"period_s": 300, "as_of": null}},
             "hosts": [{"host": "hera", "reachable": false, "since": "2026-11-07T22:20:01.000Z", "as_of": null,
                        "period_s": 10, "listed": 0, "archived": 0, "mail_paused": null}],
             "sessions": [], "conductors": [], "topics": []}
            """#
        let first = try WireCoding.decoder.decode(FleetResponse.self, from: Data(json.utf8))
        #expect(first.hosts?.count == 1 && first.hosts?[0].asOf == nil && first.sessions == [])
        func header(ran: TimeInterval) -> [String] {
            FleetHeader.segments(connection: .live(lastHeard: fleetT0 + ran), refusal: nil, snapshot: first, health: nil,
                                 clock: FleetClock(at: first.at, readAt: fleetT0, now: fleetT0 + ran), timeZone: losAngeles, now: fleetT0 + ran)
        }
        #expect(header(ran: 0) == ["Live · synced 0 s ago", "hera 0", "hera unreachable now"])
        #expect(header(ran: 80) == ["Live · synced 0 s ago", "hera 0", "hera unreachable 1m"])
        let sections = FleetSections.make(first)
        #expect(sections.hosts.count == 1 && sections.others.isEmpty && sections.needsYou.isEmpty)
        #expect(HostLine.make(first.hosts![0], timeZone: losAngeles) == "unreachable since 14:20")
    }

    /// C10.1, C10.2: a source of the health snapshot has a failure line only while it is one of the fleet's three readers
    /// and reads `unreadable`. The header's last segments are these lines, and the health view shows each under its source.
    @Test func aFleetSourceHasItsFailureLineOnlyWhileItIsUnreadable() {
        #expect(HealthLines.fleetSourceFailure("channels", state: "unreadable") == "Topics unreadable: agent-mail channels failed")
        #expect(HealthLines.fleetSourceFailure("mail_doctor", state: "unreadable") == "Mail pause unknown: agent-mail doctor failed")
        #expect(HealthLines.fleetSourceFailure("session_output", state: "unreadable")
            == "Last responses unreadable: agent-deck session output failed")
        for state in ["ok", "locked", "stale", "Unreadable", ""] {
            #expect(HealthLines.fleetSourceFailure("channels", state: state) == nil, "\(state)")
        }
        #expect(HealthLines.fleetSourceFailure("channels", state: nil) == nil)
        // Any other source has no line here, whatever it reads.
        #expect(HealthLines.fleetSourceFailure("catalog", state: "unreadable") == nil)
    }

    @Test func aConductorsRowIsItsSessionsWordAndItsOwnLine() {
        func make(_ c: Conductor, _ s: FleetSession?, older: Bool = false, scan: WireTime? = WireTime(string: "2026-11-07T22:19:25.000Z")) -> ConductorRow {
            ConductorRow.make(conductor: c, session: s, host: fleet.hosts![0], sources: fleet.sources, scannerLastPassAt: scan, clock: clock(), older: older, timeZone: losAngeles)
        }
        let steward = make(fleet.conductors[1], fleet.sessions![3])
        #expect(steward.name == "nix-steward" && steward.topic == "+nix-config" && steward.word == "Needs you" && steward.reason == "1 waiting on you")
        #expect(steward.line == "tick 15 · open 6 · active 2 · last post 19m ago" && steward.isSteward && !steward.grey)
        #expect(steward.accessibilityLabel == "nix-steward, +nix-config, Needs you, 1 waiting on you. tick 15 · open 6 · active 2 · last post 19m ago")
        let director = make(fleet.conductors[0], fleet.sessions![2])
        #expect(director.word == "Idle" && director.reason == "at its prompt" && director.line == "running · last scan 40 s ago" && director.topic == nil)
        #expect(make(fleet.conductors[0], fleet.sessions![2], scan: nil).line == "running")
        var c = fleet.conductors[1]
        c.steward?.status?.doorbell = "missing"; #expect(make(c, nil).line == "tick 15 · open 6 · active 2 · last post 19m ago · doorbell missing")
        c.steward?.status?.doorbell = "silenced"; c.steward?.status?.lastPostAt = nil
        #expect(make(c, nil).line == "tick 15 · open 6 · active 2 · last post none")
        c.steward?.status = nil; #expect(make(c, nil).line == "no STATUS")
        c.sessionId = nil
        #expect(make(c, nil).line == "not running" && make(c, nil).word == nil && make(c, nil).accessibilityLabel == "nix-steward, +nix-config. not running")
        #expect(make(fleet.conductors[0], nil, older: true).line == "director · hera · running" && make(fleet.conductors[0], nil, older: true).word == nil)
    }

    @Test func aTopicsRowAndAHostsLine() {
        func make(_ topic: FleetTopic) -> TopicRow { TopicRow.make(topic: topic, sources: fleet.sources, clock: clock(), timeZone: losAngeles) }
        #expect(make(fleet.topics![1]).name == "+nix-config" && make(fleet.topics![1]).line == "12 posts in 7 days · last 18:48Z · 3 members")
        #expect(make(fleet.topics![0]).line == "3 posts in 7 days · last 17:02Z · 0 members" && make(fleet.topics![1]).steward == "nix-steward")
        var quiet = fleet.topics![0]; quiet.posts7d = 1; quiet.lastPostAt = nil; quiet.subscribers = ["nix-1"]
        #expect(make(quiet).line == "1 post in 7 days · last post none · 1 member")
        #expect(make(fleet.topics![1]).accessibilityLabel == "+nix-config. 12 posts in 7 days · last 18:48Z · 3 members")
        #expect(HostLine.make(fleet.hosts![0], timeZone: losAngeles) == "2 archived" && HostLine.make(fleet.hosts![1], timeZone: losAngeles) == nil)
        var clio = fleet.hosts![2]; #expect(HostLine.make(clio, timeZone: losAngeles) == "unreachable since 12:14")
        clio.archived = 1; #expect(HostLine.make(clio, timeZone: losAngeles) == "unreachable since 12:14 · 1 archived")
    }

    // MARK: Beyond the plan's own cases

    /// The time a stamp is ago is counted in milliseconds before it is read in whole seconds, and is never negative.
    @Test func theClockCountsFromTheSnapshotsAt() {
        let c = FleetClock(at: fleet.at, readAt: fleetT0, now: fleetT0 + 0.6)
        #expect(c.seconds(since: WireTime(millis: fleet.at.millis - 400)) == 1 && c.seconds(since: fleet.at) == 0)
        // A stamp ahead of the snapshot's `at` is no time ago until the device's clock has run past it.
        let ahead = WireTime(millis: fleet.at.millis + 10_000)
        #expect(clock().seconds(since: ahead) == 0 && clock(ran: 25).seconds(since: ahead) == 15)
    }

    /// The row's last line is grey as the value it shows is: a doing line with its host's listing, a said line with the read
    /// that served it, and either once the snapshot is old.
    @Test func theLastLineGreysWithItsOwnSource() {
        let doing = SessionRead(id: FleetIDs.clio, said: nil, saidAt: nil, doing: "agent: translate chapter 4", asOf: fleet.at)
        #expect(row(5, read: doing, readAt: fleet.at).lastGrey && !row(4, read: doing, readAt: fleet.at).lastGrey)
        let said = SessionRead(id: FleetIDs.ares, said: "Done.", saidAt: nil, doing: nil, asOf: t("2026-11-07T22:17:04.000Z"))
        #expect(row(0, read: said, readAt: fleet.at).lastGrey && !row(0, read: said, readAt: fleet.at).grey)
        #expect(!row(0, read: said, readAt: t("2026-11-07T22:20:04.000Z")).lastGrey)
        #expect(row(0, read: said, readAt: t("2026-11-07T22:20:04.000Z"), clock: clock(ran: 91)).lastGrey)
        // With no line there is nothing to grey, and a said line whose read's `at` is not known greys only with the snapshot.
        #expect(!row(5).lastGrey && !row(0, read: said, readAt: nil).lastGrey && row(0, read: said, readAt: nil, clock: clock(ran: 91)).lastGrey)
        let none = SessionRead(id: FleetIDs.ares, said: nil, saidAt: nil, doing: nil, asOf: nil)
        #expect(row(0, read: none, readAt: fleet.at).last == nil && !row(0, read: none, readAt: fleet.at).lastGrey)
        // M31 (c) of the whole-branch review: a said line is not grey because its row is. A row of andoria-08, which is
        // reachable, as of a listing more than three of its periods old, with a said line read at the on-screen read's
        // own time: the line is fresh on it, with no `as of` of its own. (An unreachable host's is RR2's, below.)
        let fresh = SessionRead(id: FleetIDs.andoria, said: "Back.", saidAt: nil, doing: nil, asOf: fleet.at)
        let onGrey = row(4, read: fresh, readAt: fleet.at) { $0.asOf = t("2026-11-07T22:17:04.000Z") }
        #expect(onGrey.grey && onGrey.asOf == "as of 14:17" && !onGrey.lastGrey && onGrey.lastAsOf == nil && onGrey.last == #"said "Back.""#)
    }

    /// RR2 of the first runs on the development gateway: a session whose host the snapshot marks unreachable is grey
    /// from that snapshot on, however new the host's last listing is, since the snapshot itself says the listing is
    /// stale; its `as of {time}` is that listing's, and its last line, doing or said, greys with it under that one
    /// `as of`, whatever the read behind the line says of its own age.
    @Test func aSessionOfAnUnreachableHostIsGreyAtOnceUnderOneAsOf() {
        // andoria-08's listing is 53 s old, under three of its 60 s: nothing greys by its age.
        var down = fleet.hosts![1]; down.reachable = false; down.since = t("2026-11-07T22:19:40.000Z")
        func row(_ host: FleetHost?, read: SessionRead? = nil, readAt: WireTime? = nil, asOf: WireTime?? = nil) -> FleetRow {
            var s = fleet.sessions![4]
            if let asOf { s.asOf = asOf }
            return FleetRow.make(session: s, host: host, read: read, readAt: readAt, clock: clock(), timeZone: losAngeles)
        }
        #expect(!row(fleet.hosts![1]).grey && row(fleet.hosts![1]).asOf == nil)
        let alone = row(down)
        #expect(alone.grey && alone.asOf == "as of 14:19" && alone.last == nil && !alone.lastGrey && alone.lastAsOf == nil)
        // A said line whose own read is new, one whose read is older than the listing, and one held 90 s behind the
        // snapshot: each grey with the row, and none with an `as of` of its own.
        let new = SessionRead(id: FleetIDs.andoria, said: "Pushed a59751f", saidAt: nil, doing: nil, asOf: fleet.at)
        let earlier = SessionRead(id: FleetIDs.andoria, said: "Pushed a59751f", saidAt: nil, doing: nil, asOf: t("2026-11-07T22:10:00.000Z"))
        for said in [row(down, read: new, readAt: fleet.at), row(down, read: earlier, readAt: fleet.at),
                     row(down, read: new, readAt: t("2026-11-07T22:18:00.000Z"))] {
            #expect(said.grey && said.asOf == "as of 14:19" && said.lastGrey && said.lastAsOf == nil)
            #expect(said.accessibilityLabel.hasSuffix(#"said "Pushed a59751f". as of 14:19"#))
        }
        // The same reads on the host while it is reachable keep their own rule: the row fresh, the old read's line grey.
        #expect(!row(fleet.hosts![1], read: new, readAt: fleet.at).lastGrey)
        #expect(row(fleet.hosts![1], read: earlier, readAt: fleet.at).lastAsOf == "as of 14:10")
        let doing = SessionRead(id: FleetIDs.andoria, said: nil, saidAt: nil, doing: "workflow ledger-check 3/5 · 6m12s", asOf: nil)
        for line in [row(down, read: doing, readAt: fleet.at), row(down, read: doing, readAt: t("2026-11-07T22:18:00.000Z"))] {
            #expect(line.grey && line.lastGrey && line.lastAsOf == nil && line.asOf == "as of 14:19")
        }
        // A host never listed has no time to give; a host the snapshot does not list is no unreachable one.
        #expect(row(down, asOf: .some(nil)).grey && row(down, asOf: .some(nil)).asOf == nil)
        #expect(!row(nil).grey)
        // A conductor's row shows its session's word and reason, and greys with them at once.
        var hera = fleet.hosts![0]; hera.reachable = false
        let steward = ConductorRow.make(
            conductor: fleet.conductors[1], session: fleet.sessions![3], host: hera, sources: fleet.sources, scannerLastPassAt: nil,
            clock: clock(), older: false, timeZone: losAngeles)
        #expect(steward.grey && steward.asOf == "as of 14:20" && !steward.sourceGrey)
        #expect(!ConductorRow.make(
            conductor: fleet.conductors[1], session: fleet.sessions![3], host: fleet.hosts![0], sources: fleet.sources,
            scannerLastPassAt: nil, clock: clock(), older: false, timeZone: losAngeles).grey)
    }

    /// F3 of the whole-branch review: a last line, doing or said, whose on-screen read is more than 90 s behind the
    /// snapshot is grey, whatever the row is: the model keeps a line while the asks for it fail and once nothing asks
    /// for it. Both stamps are hera's.
    @Test func aLastLineHeldNinetySecondsBehindTheSnapshotIsGrey() {
        #expect(!FleetGrey.heldIsGrey(readAt: t("2026-11-07T22:18:35.000Z"), at: fleet.at))
        #expect(FleetGrey.heldIsGrey(readAt: t("2026-11-07T22:18:34.999Z"), at: fleet.at))
        #expect(!FleetGrey.heldIsGrey(readAt: t("2026-11-07T23:20:05.000Z"), at: fleet.at))   // a read after the snapshot
        let atNinety = t("2026-11-07T22:18:35.000Z"), past = t("2026-11-07T22:18:34.000Z")
        let doing = SessionRead(id: FleetIDs.andoria, said: "Pushed a59751f", saidAt: nil, doing: "workflow ledger-check 3/5 · 6m12s", asOf: past)
        #expect(!row(4, read: doing, readAt: atNinety).lastGrey && row(4, read: doing, readAt: past).lastGrey && !row(4, read: doing, readAt: past).grey)
        #expect(row(4, read: doing, readAt: past).last == "doing: workflow ledger-check 3/5 · 6m12s")
        let said = SessionRead(id: FleetIDs.ares, said: "Done.", saidAt: nil, doing: nil, asOf: past)
        #expect(!row(0, read: said, readAt: atNinety).lastGrey && row(0, read: said, readAt: past).lastGrey && !row(0, read: said, readAt: past).grey)
        // With the read's `at` not known nothing is judged by it.
        #expect(!row(4, read: doing, readAt: nil).lastGrey && !row(0, read: said, readAt: nil).lastGrey)
    }

    /// F13 part 1 and M19 of the whole-branch review: a last line that is grey says since when, in words and aloud, and
    /// not by its colour alone (§15). A said line reads `as of {time}` from the read its `said` comes from, under the
    /// line and before the row's own; once, when the row's reads the same.
    @Test func aGreyLastLineReadsItsOwnAsOf() {
        // The said line alone is grey, by its own read: the row is fresh and has no `as of`.
        let said = SessionRead(id: FleetIDs.ares, said: "Done.", saidAt: nil, doing: nil, asOf: t("2026-11-07T22:17:04.000Z"))
        let alone = row(0, read: said, readAt: fleet.at)
        #expect(alone.lastGrey && !alone.grey && alone.asOf == nil && alone.lastAsOf == "as of 14:17")
        #expect(alone.accessibilityLabel == #"Needs you, ares-pipeline, on hera, 1 waiting on you, 11 minutes ago. said "Done.". as of 14:17"#)
        // A said line that is not grey reads none.
        let fresh = row(0, read: said, readAt: t("2026-11-07T22:20:04.000Z"))
        #expect(!fresh.lastGrey && fresh.lastAsOf == nil && fresh.accessibilityLabel.hasSuffix(#"said "Done.""#))
        // The row grey too, by a listing of a reachable host more than three periods old: both, the line's first; and
        // once when they read the same. (An unreachable host's row has the listing's alone: RR2.)
        let stale: (inout FleetSession) -> Void = { $0.asOf = self.t("2026-11-07T22:17:04.000Z") }
        let far = SessionRead(id: FleetIDs.andoria, said: "Translated chapter 3.", saidAt: nil, doing: nil, asOf: t("2026-11-07T22:10:00.000Z"))
        let both = row(4, read: far, readAt: fleet.at, edit: stale)
        #expect(both.lastAsOf == "as of 14:10" && both.asOf == "as of 14:17")
        #expect(both.accessibilityLabel.hasSuffix(#"said "Translated chapter 3.". as of 14:10. as of 14:17"#))
        let same = SessionRead(id: FleetIDs.andoria, said: "Translated chapter 3.", saidAt: nil, doing: nil, asOf: t("2026-11-07T22:17:04.000Z"))
        #expect(row(4, read: same, readAt: fleet.at, edit: stale).lastAsOf == nil && row(4, read: same, readAt: fleet.at, edit: stale).asOf == "as of 14:17")
        #expect(row(4, read: same, readAt: fleet.at, edit: stale).accessibilityLabel.hasSuffix(#"said "Translated chapter 3.". as of 14:17"#))
        // clio is unreachable: its row and its line read the listing's `as of` once, whatever the line's own read says.
        let clio = SessionRead(id: FleetIDs.clio, said: "Translated chapter 3.", saidAt: nil, doing: nil, asOf: t("2026-11-07T20:10:00.000Z"))
        #expect(row(5, read: clio, readAt: fleet.at).lastAsOf == nil && row(5, read: clio, readAt: fleet.at).asOf == "as of 12:13")
        // Grey with the old snapshot: the said line's own read, then the row's listing.
        let old = row(0, read: said, readAt: t("2026-11-07T22:20:04.000Z"), clock: clock(ran: 91))
        #expect(old.lastGrey && old.lastAsOf == "as of 14:17" && old.asOf == "as of 14:20")
        // A line held 90 s behind the snapshot (F3): a said line still reads its own read's time, and one whose read gives
        // none, like a doing line, the time of the on-screen read that served it.
        let past = t("2026-11-07T22:18:34.000Z")
        #expect(row(0, read: said, readAt: past).lastAsOf == "as of 14:17")
        let undated = SessionRead(id: FleetIDs.ares, said: "Done.", saidAt: nil, doing: nil, asOf: nil)
        #expect(row(0, read: undated, readAt: past).lastAsOf == "as of 14:18" && row(0, read: undated, readAt: fleet.at).lastAsOf == nil)
        #expect(row(0, read: undated, readAt: fleet.at, clock: clock(ran: 91)).lastAsOf == nil)
        let doing = SessionRead(id: FleetIDs.andoria, said: nil, saidAt: nil, doing: "agent: check the ledger", asOf: nil)
        let held = row(4, read: doing, readAt: past)
        #expect(held.lastGrey && !held.grey && held.lastAsOf == "as of 14:18" && held.accessibilityLabel.hasSuffix("doing: agent: check the ledger. as of 14:18"))
        // A doing line grey only as its row is has the row's `as of` and none of its own.
        let listed = row(5, read: doing, readAt: fleet.at)
        #expect(listed.lastGrey && listed.lastAsOf == nil && listed.asOf == "as of 12:13")
        #expect(row(4, read: doing, readAt: fleet.at).lastAsOf == nil && row(0).lastAsOf == nil)
    }

    /// A session whose host the snapshot does not list is judged by a remote's period, 60 s.
    @Test func aSessionWithoutItsHostIsJudgedByARemotesPeriod() {
        func unlisted(asOf: String) -> FleetRow {
            var s = fleet.sessions![0]; s.asOf = t(asOf)
            return FleetRow.make(session: s, host: nil, read: nil, readAt: nil, clock: clock(), timeZone: losAngeles)
        }
        #expect(!unlisted(asOf: "2026-11-07T22:17:05.000Z").grey && unlisted(asOf: "2026-11-07T22:17:04.000Z").grey)
        #expect(unlisted(asOf: "2026-11-07T22:17:04.000Z").asOf == "as of 14:17")
    }

    @Test func aRoleMarkIsSpokenBeforeTheAge() {
        #expect(row(2).accessibilityLabel == "Idle, conductor-director, on hera, at its prompt, director, now")
    }

    /// A conductor's and a topic's row is grey by its own source, reads `as of {time}` from it, and says so aloud (§15: no
    /// colour carries a meaning alone).
    @Test func aConductorsAndATopicsRowGreyWithTheirSource() {
        func source(_ period: Int, _ asOf: String?) -> FleetSource { FleetSource(periodS: period, asOf: asOf.map(t), truncated: nil) }
        func conductor(_ index: Int, _ sources: FleetSources?, clock c: FleetClock? = nil, older: Bool = false) -> ConductorRow {
            ConductorRow.make(conductor: fleet.conductors[index], session: nil, host: nil, sources: sources, scannerLastPassAt: nil,
                              clock: c ?? clock(), older: older, timeZone: losAngeles)
        }
        let fresh = source(30, "2026-11-07T22:20:01.000Z")
        // The steward's row follows `stewards` (three periods of 10 s), the director's `conductors` (three of 30 s).
        let stewardsOld = FleetSources(conductors: fresh, stewards: source(10, "2026-11-07T22:19:34.000Z"), channels: fresh, mailDoctor: nil)
        #expect(conductor(1, stewardsOld).grey && conductor(1, stewardsOld).asOf == "as of 14:19" && !conductor(0, stewardsOld).grey)
        #expect(conductor(1, stewardsOld).accessibilityLabel == "nix-steward, +nix-config. tick 15 · open 6 · active 2 · last post 19m ago. as of 14:19")
        let conductorsOld = FleetSources(conductors: source(30, "2026-11-07T22:18:34.000Z"), stewards: fresh, channels: fresh, mailDoctor: nil)
        #expect(conductor(0, conductorsOld).grey && conductor(0, conductorsOld).asOf == "as of 14:18" && !conductor(1, conductorsOld).grey)
        #expect(conductor(0, conductorsOld).accessibilityLabel == "director. running. as of 14:18" && conductor(0, fleet.sources).asOf == nil)
        // A source never read, or a snapshot without its sources, is grey with no time to give.
        let never = FleetSources(conductors: source(30, nil), stewards: nil, channels: source(60, nil), mailDoctor: nil)
        #expect(conductor(0, never).grey && conductor(0, never).asOf == nil && conductor(1, never).grey && conductor(1, nil).grey)
        // A snapshot read more than 90 s ago greys the row, as of its source's last read.
        #expect(conductor(1, fleet.sources, clock: clock(ran: 91)).grey && conductor(1, fleet.sources, clock: clock(ran: 91)).asOf == "as of 14:20")
        // Against an older gateway the row is slice 1's, which is never grey: its snapshot names no source.
        #expect(!conductor(0, nil, clock: clock(ran: 91), older: true).grey && conductor(1, nil, older: true).asOf == nil)
        #expect(conductor(1, nil, older: true).line == "steward · hera · running" && conductor(1, nil, older: true).isSteward)
        #expect(conductor(1, nil, older: true).accessibilityLabel == "nix-steward, +nix-config. steward · hera · running")

        func topic(_ sources: FleetSources?, clock c: FleetClock? = nil) -> TopicRow {
            TopicRow.make(topic: fleet.topics![0], sources: sources, clock: c ?? clock(), timeZone: losAngeles)
        }
        #expect(!topic(fleet.sources).grey && topic(fleet.sources).asOf == nil && topic(fleet.sources).name == "+fleet" && topic(fleet.sources).steward == nil)
        let channelsOld = FleetSources(conductors: fresh, stewards: fresh, channels: source(60, "2026-11-07T22:17:04.000Z"), mailDoctor: nil)
        #expect(topic(channelsOld).grey && topic(channelsOld).asOf == "as of 14:17")
        #expect(topic(channelsOld).accessibilityLabel == "+fleet. 3 posts in 7 days · last 17:02Z · 0 members. as of 14:17")
        #expect(topic(never).grey && topic(never).asOf == nil && topic(nil).grey && topic(fleet.sources, clock: clock(ran: 91)).asOf == "as of 14:19")
    }

    /// The ruling on Task 3's parked finding (T1, T21): a conductor's row shows its session's word and reason, which no
    /// other row of the Fleet does, so it is grey by that session's host's listing too, as the session's own row would be,
    /// and says since when.
    @Test func aConductorsRowGreysWithItsSessionsHostsListing() {
        func make(_ index: Int, asOf: String?, host: FleetHost?, sources: FleetSources? = nil, clock c: FleetClock? = nil, older: Bool = false,
                  edit: (inout Conductor) -> Void = { _ in }, without: Bool = false) -> ConductorRow {
            var session = fleet.sessions![index == 0 ? 2 : 3]; session.asOf = asOf.map(t)
            var conductor = fleet.conductors[index]; edit(&conductor)
            return ConductorRow.make(conductor: conductor, session: without ? nil : session, host: host, sources: sources ?? fleet.sources,
                                     scannerLastPassAt: nil, clock: c ?? clock(), older: older, timeZone: losAngeles)
        }
        let hera = fleet.hosts![0]
        for index in [0, 1] {
            // hera's listing, three periods of 10 s, to the second.
            #expect(!make(index, asOf: "2026-11-07T22:19:35.000Z", host: hera).grey && make(index, asOf: "2026-11-07T22:19:35.000Z", host: hera).asOf == nil)
            let stale = make(index, asOf: "2026-11-07T22:19:34.000Z", host: hera)
            #expect(stale.grey && stale.asOf == "as of 14:19" && stale.accessibilityLabel.hasSuffix(". as of 14:19"), "\(index)")
            #expect(stale.word != nil && stale.reason != nil)
            // G2 of the fix wave's re-review, ruled as R2: the row carries its own source's grey beside the joined one,
            // and the listing's age is none of it. A steward's Purpose, which is TOPIC.md's, greys by that alone.
            #expect(!stale.sourceGrey, "\(index)")
            // A host the snapshot does not list is judged by a remote's period, 60 s.
            #expect(!make(index, asOf: "2026-11-07T22:17:05.000Z", host: nil).grey && make(index, asOf: "2026-11-07T22:17:04.000Z", host: nil).grey)
            // A session never listed is grey with no time to give.
            #expect(make(index, asOf: nil, host: hera).grey && make(index, asOf: nil, host: hera).asOf == nil)
            // With no session to show, a conductor that names none, and an older gateway's row, the listing greys nothing.
            #expect(!make(index, asOf: "2026-11-07T20:00:00.000Z", host: hera, without: true).grey)
            #expect(!make(index, asOf: "2026-11-07T20:00:00.000Z", host: hera) { $0.sessionId = nil }.grey)
            #expect(!make(index, asOf: "2026-11-07T20:00:00.000Z", host: hera, older: true).grey)
        }
        // Its own source and the listing both old: as of the earlier of the two reads, whichever it is.
        func stewards(_ asOf: String) -> FleetSources {
            FleetSources(conductors: fleet.sources?.conductors, stewards: FleetSource(periodS: 10, asOf: t(asOf), truncated: nil),
                         channels: fleet.sources?.channels, mailDoctor: nil)
        }
        #expect(make(1, asOf: "2026-11-07T22:18:00.000Z", host: hera, sources: stewards("2026-11-07T22:19:00.000Z")).asOf == "as of 14:18")
        #expect(make(1, asOf: "2026-11-07T22:19:00.000Z", host: hera, sources: stewards("2026-11-07T22:17:00.000Z")).asOf == "as of 14:17")
        #expect(make(1, asOf: "2026-11-07T22:20:01.000Z", host: hera, sources: stewards("2026-11-07T22:17:00.000Z")).asOf == "as of 14:17")
        // Its own source old under a fresh listing: grey both ways; and with no session to show, by its source alone.
        let own = make(1, asOf: "2026-11-07T22:20:01.000Z", host: hera, sources: stewards("2026-11-07T22:17:00.000Z"))
        #expect(own.grey && own.sourceGrey)
        let alone = make(1, asOf: nil, host: hera, sources: stewards("2026-11-07T22:17:00.000Z"), without: true)
        #expect(alone.grey && alone.sourceGrey && !make(1, asOf: nil, host: hera, without: true).sourceGrey)
        #expect(!make(1, asOf: nil, host: hera, sources: stewards("2026-11-07T22:17:00.000Z"), older: true).sourceGrey)
        // An old snapshot greys both: the earlier again, here the listing's.
        let old = make(1, asOf: "2026-11-07T22:19:59.000Z", host: hera, clock: clock(ran: 91))
        #expect(old.grey && old.sourceGrey && old.asOf == "as of 14:19")
    }

    /// A conductor whose session the snapshot does not hold keeps its line and has no word; the director that does not run
    /// says so whatever the scanner's last pass.
    @Test func aConductorWithoutItsSessionHasItsLineAlone() {
        func make(_ c: Conductor, _ s: FleetSession?) -> ConductorRow {
            ConductorRow.make(conductor: c, session: s, host: fleet.hosts![0], sources: fleet.sources, scannerLastPassAt: t("2026-11-07T22:19:25.000Z"),
                              clock: clock(), older: false, timeZone: losAngeles)
        }
        let director = make(fleet.conductors[0], nil)
        #expect(director.word == nil && director.reason == nil && director.line == "running · last scan 40 s ago" && !director.isSteward)
        #expect(director.id == "director" && director.sessionId == FleetIDs.director)
        var down = fleet.conductors[0]; down.running = false
        #expect(make(down, fleet.sessions![2]).line == "not running")
        // A session of a status this build does not know gives its reason and no word.
        var odd = fleet.sessions![3]; odd.status = "napping"; odd.reason = FleetReason(code: "napping", text: "napping until 15:00")
        #expect(make(fleet.conductors[1], odd).word == nil && make(fleet.conductors[1], odd).reason == "napping until 15:00")
        #expect(make(fleet.conductors[1], odd).accessibilityLabel == "nix-steward, +nix-config, napping until 15:00. tick 15 · open 6 · active 2 · last post 19m ago")
    }

    /// The header without a clock (no snapshot's read to count from) names an unreachable host without its age, and adds no
    /// `as of`.
    @Test func theHeaderWithoutAClockGivesNoAges() {
        #expect(FleetHeader.segments(connection: .offline(lastSynced: fleetT0), refusal: nil, snapshot: fleet, health: nil, clock: nil,
                                     timeZone: losAngeles, now: fleetT0)
            == ["Offline · last synced 14:20", "hera 4", "remotes 2", "clio unreachable"])
    }

    /// RR5 of the first runs on the development gateway: while offline the Fleet showed the freshness line's words a
    /// second time under its header. The list shows the model's own line (`FleetModel.line`) only where it says more
    /// than the header already does: not the offline line under a header whose first segment is that line, nor hera's
    /// refusal under a header that carries it.
    @Test func theListShowsTheModelsLineOnlyWhereTheHeaderDoesNotSayIt() {
        func header(_ connection: ConnectionState, refusal: String? = nil) -> [String] {
            FleetHeader.segments(connection: connection, refusal: refusal, snapshot: fleet, health: nil, clock: clock(),
                                 timeZone: losAngeles, now: fleetT0)
        }
        let offline = header(.offline(lastSynced: fleetT0))
        #expect(offline.first == "Offline · last synced 14:20")
        #expect(FleetHeader.ownLine("Offline · last synced 14:20", under: offline) == nil)
        // A line the header does not carry stands: a chat that could not be opened, and the offline line of a read
        // that got no answer while the header still reads Live, or names another time.
        #expect(FleetHeader.ownLine("Chat with this session in the pane for now.", under: offline) == "Chat with this session in the pane for now.")
        #expect(FleetHeader.ownLine("Offline · last synced 14:20", under: header(.live(lastHeard: fleetT0))) == "Offline · last synced 14:20")
        #expect(FleetHeader.ownLine("Offline · last synced 14:19", under: offline) == "Offline · last synced 14:19")
        // hera's refusal is the header's first segment while it stands, and is said once.
        let refused = header(.live(lastHeard: fleetT0), refusal: "This device was revoked.")
        #expect(refused.first == "This device was revoked." && FleetHeader.ownLine("This device was revoked.", under: refused) == nil)
        #expect(FleetHeader.ownLine(nil, under: offline) == nil && FleetHeader.ownLine("Offline", under: []) == "Offline")
    }

    /// Surprise 2 of the second run on the development gateway: after Home and back with hera unreachable the Fleet was
    /// its header, `Offline · last synced 16:54`, over nothing. The fleet is held in memory only and goes at Home (C1.6),
    /// the read that follows gets no answer, and RR5's rule then leaves out the model's offline line, which the header
    /// says. Where there is no snapshot to draw and hera cannot be reached, the list says one line of its own in that
    /// line's place; with rows to draw, and while hera is heard, it shows what `ownLine` gives.
    @Test func anOfflineFleetWithNoSnapshotSaysThatThereIsNothingToShow() {
        func header(_ connection: ConnectionState, snapshot: FleetResponse?) -> [String] {
            FleetHeader.segments(connection: connection, refusal: nil, snapshot: snapshot, health: nil,
                                 clock: snapshot.map { _ in clock() }, timeZone: losAngeles, now: fleetT0)
        }
        let offline = ConnectionState.offline(lastSynced: fleetT0), live = ConnectionState.live(lastHeard: fleetT0)
        let nothing = "Nothing to show while hera is unreachable"
        // No snapshot and offline: the line, whether the model's own is the header's offline line, another or none,
        // and whether or not the device has ever heard hera.
        let bare = header(offline, snapshot: nil)
        #expect(bare == ["Offline · last synced 14:20"])
        #expect(FleetHeader.listLine("Offline · last synced 14:20", under: bare, snapshot: nil, connection: offline) == nothing)
        #expect(FleetHeader.listLine("Offline · last synced 14:19", under: bare, snapshot: nil, connection: offline) == nothing)
        #expect(FleetHeader.listLine(nil, under: bare, snapshot: nil, connection: offline) == nothing)
        let never = ConnectionState.offline(lastSynced: nil)
        #expect(FleetHeader.listLine(nil, under: header(never, snapshot: nil), snapshot: nil, connection: never) == nothing)
        // A snapshot and offline: none of its own, since the header and the grey rows say it; `ownLine`'s rule stands.
        let drawn = header(offline, snapshot: fleet)
        #expect(FleetHeader.listLine("Offline · last synced 14:20", under: drawn, snapshot: fleet, connection: offline) == nil)
        #expect(FleetHeader.listLine(nil, under: drawn, snapshot: fleet, connection: offline) == nil)
        #expect(FleetHeader.listLine("Chat with this session in the pane for now.", under: drawn, snapshot: fleet, connection: offline)
            == "Chat with this session in the pane for now.")
        // No snapshot and Live, the first read still under way: what `ownLine` gives, nothing while the model has no line.
        let first = header(live, snapshot: nil)
        #expect(FleetHeader.listLine(nil, under: first, snapshot: nil, connection: live) == nil)
        #expect(FleetHeader.listLine("Offline · last synced 14:20", under: first, snapshot: nil, connection: live) == "Offline · last synced 14:20")
        #expect(FleetHeader.listLine("This device was revoked.", under: ["This device was revoked."], snapshot: nil, connection: live) == nil)
    }

    /// A scanner's silence below five minutes, and one the gateway has not measured, add nothing.
    @Test func theHeadersScannerSegmentIsTheFreshnessLines() {
        var health = Fixtures.streamBasicHealth
        func header() -> [String] {
            FleetHeader.segments(connection: .live(lastHeard: fleetT0), refusal: nil, snapshot: fleet, health: health, clock: clock(),
                                 timeZone: losAngeles, now: fleetT0)
        }
        let plain = ["Live · synced 0 s ago", "hera 4", "remotes 2", "clio unreachable 2h"]
        health.scanner?.silentS = 299; #expect(header() == plain)
        health.scanner?.silentS = nil; #expect(header() == plain)
        health.scanner?.silentS = 300; #expect(header()[1] == "Scanner silent 5 min: the stream may be incomplete")
    }
}
