import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

@Suite struct FleetWireContractTests {
    func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try WireCoding.decoder.decode(type, from: Data(json.utf8))
    }
    func time(_ s: String) -> WireTime { WireTime(string: s)! }
    var full: FleetResponse { get throws { try WireCoding.decoder.decode(FleetResponse.self, from: Fixtures.data("fleet-full")) } }

    @Test func theSnapshotOfC37DecodesWhole() throws {
        let f = try full
        #expect(f.fleetRev == 12 && f.at == time("2026-11-07T22:20:05.000Z"))
        #expect(f.sources?.conductors == FleetSource(periodS: 30, asOf: time("2026-11-07T22:19:50.000Z"), truncated: nil))
        #expect(f.sources?.stewards?.periodS == 10 && f.sources?.mailDoctor?.periodS == 300)
        #expect(f.sources?.channels == FleetSource(periodS: 60, asOf: time("2026-11-07T22:19:31.000Z"), truncated: false))
        #expect(f.hosts?.map(\.host) == ["hera", "andoria-08", "clio"] && f.hosts?.map(\.listed) == [4, 1, 1])
        #expect(f.hosts?.map(\.periodS) == [10, 60, 60] && f.hosts?.map(\.archived) == [2, 0, 0])
        #expect(f.hosts?.map(\.mailPaused) == [false, nil, nil] && f.hosts?.map(\.reachable) == [true, true, false])
        #expect(f.sessions?.map(\.status) == [.needsYou, .working, .idle, .needsYou, .working, .unreachable])
        #expect(f.sessions?.map(\.role) == [nil, nil, .director, .steward, nil, nil])
        #expect(f.sessions?[0].reason == FleetReason(code: "waiting_on_you", text: "1 waiting on you"))
        #expect(f.sessions?[0].openItems == ["qna:2b3b5c56de32"] && f.sessions?[0].chatId == nil)
        #expect(f.sessions?[1].positron == true && f.sessions?[1].title == "positron-eval-harness")
        #expect(f.sessions?[5].reason.text == "clio unreachable since 12:14" && f.sessions?[5].asOf == time("2026-11-07T20:13:02.000Z"))
        #expect(f.conductors.map(\.name) == ["director", "nix-steward"] && f.conductors[0].steward == nil)
        #expect(f.conductors[1].textOk == true && f.conductors[1].steward == StewardFields(
            status: StewardStatus(at: time("2026-11-07T22:11:00.000Z"), tick: 15, open: 6, active: 2, waitingJohn: 1,
                                  lastPostAt: time("2026-11-07T22:00:12.000Z"), doorbell: "ok"),
            stale: false, pausedSince: nil, openQuestions: ["stq:nix-steward:nix-4"],
            purpose: "Keep nix-config's pins and host rollouts agreed across the fleet (John, in this pane, 20261102T180000Z)"))
        #expect(f.topics?.map(\.channel) == ["fleet", "nix-config"] && f.topics?.map(\.posts7d) == [3, 12])
        #expect(f.topics?[1].subscribers == ["ares-1", "nix-1", "nix-steward"] && f.topics?.map(\.steward) == [nil, "nix-steward"])
        #expect(f.topics?[0].lastPostAt == time("2026-11-06T17:02:44.000Z"))     // no date of the fixture is after its `at`
    }

    /// G-M22 (2) and M27 of the dashboard's reviews: the fleet of every word holds rows the gateway can serve. A Conductor
    /// with no session has its name as `title` and the gateway's own name as `host` (the gateway's `_conductor`); a
    /// steward's session reads Paused only with its Conductor's `paused_since` (C3.8 row 5), which names no session while
    /// `conductor status` has conductors off; a Stale session has its stall notice among its open items (C3.8 row 6), here
    /// before an unread chat of its own (the ruling on F5 of the dashboard's whole-branch review); and
    /// no session was active after its host's last listing, in this fleet or in C3.7's example.
    @Test func theFleetOfEveryWordIsOneTheGatewayServes() throws {
        let w = try WireCoding.decoder.decode(FleetResponse.self, from: Fixtures.data("fleet-every-word"))
        let quiet = try #require(w.conductors.first)
        #expect(quiet.name == "quiet-steward" && quiet.sessionId == nil && quiet.chatId == nil && !quiet.running)
        #expect(quiet.title == "quiet-steward" && quiet.host == "hera")
        let paused = try #require(w.sessions?.first { $0.status == .paused })
        #expect(paused.role == .steward && paused.conductor == quiet.name && paused.reason.text == "paused since 21:00Z")
        #expect(quiet.steward?.pausedSince == time("2026-11-07T21:00:00.000Z") && quiet.steward?.status != nil && quiet.steward?.stale == false)
        let stale = try #require(w.sessions?.first { $0.status == .stale })
        // Its open items in hera's order, by `since`: the stall notice, then its unread chat, which its `chat_id` names.
        #expect(stale.reason.code == "no_progress" && stale.openItems.count == 2 && stale.openItems[0].hasPrefix("page:"))
        #expect(stale.openItems[1] == "chat:\(stale.id)" && stale.chatId == stale.openItems[1])
        #expect(stale.openItems.allSatisfy { Ids.isItemId($0) })
        for fleet in [w, try full] {
            for session in fleet.sessions ?? [] {
                let listed = try #require(session.asOf), active = try #require(session.lastActivityAt)
                #expect(active.millis <= listed.millis, "\(session.title ?? session.id)")
            }
        }
    }

    /// C3.7 "An older gateway": the four keys read nil, which differs from [].
    @Test func anOlderGatewaysFleetReadsNilNotEmpty() throws {
        let old = try decode(FleetResponse.self, #"{"fleet_rev": 4, "at": "2026-11-07T22:20:00.000Z", "conductors": [{"name": "director", "role": "director", "session_id": "0d1e2c3f-1793990000", "title": "director", "host": "hera", "topic": null, "text_version": null, "answers_enabled": false, "running": true, "chat_id": null}]}"#)
        #expect(old.sessions == nil && old.hosts == nil && old.topics == nil && old.sources == nil)
        #expect(old.conductors.count == 1 && old.conductors[0].steward == nil && old.conductors[0].textOk == nil)
        let empty = try decode(FleetResponse.self, #"{"fleet_rev": 1, "at": "2026-11-07T22:20:00.000Z", "sources": null, "hosts": [], "sessions": [], "conductors": [], "topics": []}"#)
        #expect(empty.sessions == [] && empty.hosts == [] && empty.topics == [])
    }

    /// Review Focus 4: a row out of its form is left out, and the rest shows.
    @Test func aRowThisBuildCannotReadIsLeftOut() throws {
        var json = String(decoding: Fixtures.data("fleet-full"), as: UTF8.self)
        json = json.replacingOccurrences(of: #""sessions": ["#, with: #""sessions": [{"id": 7}, "#)
        json = json.replacingOccurrences(of: #""hosts": ["#, with: #""hosts": [{"host": "ghost"}, "#)
        json = json.replacingOccurrences(of: #""conductors": ["#, with: #""conductors": ["director", "#)
        json = json.replacingOccurrences(of: #""topics": ["#, with: #""topics": [{"channel": null}, "#)
        let f = try decode(FleetResponse.self, json)
        #expect(f.sessions?.count == 6 && f.hosts?.count == 3 && f.conductors.count == 2 && f.topics?.count == 2)
        // `sources` out of its form reads nil, which greys its values, and fails nothing.
        let odd = try decode(FleetResponse.self, json.replacingOccurrences(of: #""sources": {"#, with: #""sources": 7, "was": {"#))
        #expect(odd.sources == nil && odd.sessions?.count == 6 && odd.topics?.count == 2)
    }

    /// Review Focus 4: C3.7 "Values this build does not know".
    @Test func valuesANewerGatewayAdds() throws {
        var json = String(decoding: Fixtures.data("fleet-full"), as: UTF8.self)
        json = json.replacingOccurrences(of: #""status": "idle", "reason": {"code": "at_prompt", "text": "at its prompt"}"#,
                                         with: #""status": "napping", "reason": {"code": "napping", "text": "napping until 15:00"}, "mood": "calm""#)
        json = json.replacingOccurrences(of: #""role": "director", "conductor": "director""#, with: #""role": "overseer", "conductor": "director""#)
        json = json.replacingOccurrences(of: #""doorbell": "ok""#, with: #""doorbell": "silenced""#)
        let f = try decode(FleetResponse.self, json), s = try #require(f.sessions?[2])
        #expect(s.status.rawValue == "napping" && !s.status.isKnown && s.reason.text == "napping until 15:00" && s.role == nil)
        #expect(f.conductors[1].steward?.status?.doorbell == "silenced")
        let decision = try decode(StewardDecision.self, #"{"decision": "D-9", "at": "2026-11-07T21:40:00.000Z", "q_id": null, "letter": null, "option": "wait", "by": "committee", "who": "the committee"}"#)
        #expect(!decision.by.isKnown && decision.qId == nil)
        #expect(try !decode(LastResponse.self, #"{"text": "<p>x</p>", "format": "html", "at": null, "truncated": false}"#).isMarkdown)
    }

    @Test func theFrameIsARevisionAndATime() throws {
        #expect(try decode(FleetFrame.self, #"{"fleet_rev":13,"at":"2026-11-07T22:10:10.000Z"}"#)
            == FleetFrame(fleetRev: 13, at: time("2026-11-07T22:10:10.000Z")))
    }

    @Test func theReadsDecodeC37sExamples() throws {
        let read = try decode(SessionsRead.self, #"{"sessions": [{"id": "7f6e5d4c-1794002400", "said": "Pushed a59751f: the ledger check now reads both archive formats.", "said_at": "2026-11-07T21:39:12.000Z", "doing": "workflow ledger-check 3/5 · 6m12s", "as_of": "2026-11-07T22:19:40.000Z"}, 7], "at": "2026-11-07T22:20:05.000Z"}"#)
        #expect(read.sessions == [SessionRead(id: "7f6e5d4c-1794002400", said: "Pushed a59751f: the ledger check now reads both archive formats.",
            saidAt: time("2026-11-07T21:39:12.000Z"), doing: "workflow ledger-check 3/5 · 6m12s", asOf: time("2026-11-07T22:19:40.000Z"))])
        let detail = try decode(SessionDetail.self, #"{"session": {"id": "0a1b2c3d-1794000000", "host": "hera", "title": "ares-pipeline", "tool": "claude", "group": "my-sessions", "positron": false, "role": null, "conductor": null, "status": "needs_you", "reason": {"code": "waiting_on_you", "text": "1 waiting on you"}, "as_of": "2026-11-07T22:20:11.000Z", "last_activity_at": "2026-11-07T22:08:10.000Z", "open_items": ["qna:2b3b5c56de32"], "chat_id": null}, "said": "I compared the two migration files.", "said_at": "2026-11-07T22:08:09.000Z", "doing": null, "last_response": {"text": "I compared the two migration files.\n\nWrite the migration for file (2) only, or both?", "format": "markdown", "at": null, "truncated": true}, "as_of": "2026-11-07T22:20:12.000Z", "at": "2026-11-07T22:20:12.000Z"}"#)
        #expect(detail.session.status == .needsYou && detail.lastResponse?.isMarkdown == true && detail.lastResponse?.at == nil)
        #expect(detail.lastResponse?.truncated == true && detail.at == time("2026-11-07T22:20:12.000Z") && detail.doing == nil)
        let steward = try decode(StewardDetail.self, #"{"conductor": {"name": "nix-steward", "role": "steward", "session_id": null, "title": null, "host": null, "topic": "nix-config", "text_version": 1, "text_ok": true, "answers_enabled": true, "running": false, "chat_id": null, "steward": null}, "members": [{"name": "nix-1", "host": "hera", "harness": "claude"}, {"name": "x"}], "decisions": [{"decision": "D-7", "at": "2026-11-07T21:40:00.000Z", "q_id": "nix-4", "letter": "A", "option": "pin", "by": "john", "who": "John, in my session (pane, Discord or app, not distinguishable)"}], "digest": null}"#)
        #expect(steward.members == [StewardMember(name: "nix-1", host: "hera", harness: "claude")] && steward.digest == nil)
        #expect(steward.decisions.first?.by == .john && steward.decisions.first?.qId == "nix-4" && steward.decisions.first?.letter == "A")
    }

    /// M28 of the whole-branch review: a digest out of its form reads as no digest and fails nothing else of the detail.
    @Test func aDigestOutOfItsFormReadsAsNoDigest() throws {
        func detail(digest: String) throws -> StewardDetail {
            try decode(StewardDetail.self, #"{"conductor": {"name": "nix-steward", "role": "steward", "session_id": null, "title": null, "host": null, "topic": "nix-config", "text_version": 1, "text_ok": true, "answers_enabled": true, "running": false, "chat_id": null, "steward": null}, "members": [{"name": "nix-1", "host": "hera", "harness": "claude"}], "decisions": [{"decision": "D-7", "at": "2026-11-07T21:40:00.000Z", "q_id": "nix-4", "letter": "A", "option": "pin", "by": "john", "who": "John"}], "digest": \#(digest)}"#)
        }
        for odd in [#"{"text": "Digest", "at": null, "truncated": false}"#, #"{"body": "Digest"}"#, "7", #""Digest""#] {
            let read = try detail(digest: odd)
            #expect(read.digest == nil && read.members.map(\.name) == ["nix-1"] && read.decisions.map(\.decision) == ["D-7"], "\(odd)")
        }
        #expect(try detail(digest: #"{"text": "Digest", "at": "2026-11-07T22:00:00.000Z", "truncated": false}"#).digest?.text == "Digest")
        #expect(try detail(digest: "null").digest == nil)
    }

    /// G-W5 of the gateway's review: a Conductor whose only session is archived arrives with `session_id` null and
    /// `running` false, and with a `chat_id` of null, which is made from the session's id (G-W3). Its row reads `not
    /// running` and has no word; a steward's still opens the steward's detail, and the director's opens nothing.
    @Test func aConductorWhoseSessionIsArchivedReadsNotRunning() throws {
        let f = try full
        let clock = FleetClock(at: f.at, readAt: fleetT0, now: fleetT0)
        for (role, name, topic) in [("director", "director", "null"), ("steward", "nix-steward", #""nix-config""#)] {
            let c = try decode(Conductor.self, #"{"name": "\#(name)", "role": "\#(role)", "session_id": null, "title": "\#(name)", "host": "hera", "topic": \#(topic), "text_version": null, "text_ok": null, "answers_enabled": false, "running": false, "chat_id": null, "steward": null}"#)
            #expect(c.sessionId == nil && !c.running && c.chatId == nil)
            let row = ConductorRow.make(conductor: c, session: nil, host: nil, sources: f.sources, scannerLastPassAt: f.at, clock: clock,
                                        older: false, timeZone: losAngeles)
            #expect(row.line == "not running" && row.word == nil && row.reason == nil && row.sessionId == nil && !row.grey, "\(role)")
            #expect(FleetRowTarget.of(c) == (role == "steward" ? .steward("nix-steward") : nil))
        }
    }

    /// G-W7 of the gateway's review (C3.7 "Times the gateway does not keep"): a time the gateway cannot carry arrives as
    /// null, in `last_activity_at`, `said_at`, `last_response.at`, a Topic's `last_post_at`, `status.last_post_at` and
    /// `paused_since`, and its row is otherwise whole. A doing line comes cut by the gateway and is shown as it stands.
    @Test func aTimeTheGatewayDoesNotKeepIsNullAndItsRowIsWhole() throws {
        var json = String(decoding: Fixtures.data("fleet-full"), as: UTF8.self)
        for (stamp, key) in [("2026-11-07T22:08:10.000Z", "last_activity_at"), ("2026-11-06T17:02:44.000Z", "last_post_at"),
                             ("2026-11-07T22:00:12.000Z", "last_post_at")] {
            let written = #""\#(key)": "\#(stamp)""#
            #expect(json.contains(written), "\(key)")
            json = json.replacingOccurrences(of: written, with: #""\#(key)": null"#)
        }
        let f = try decode(FleetResponse.self, json), whole = try full
        #expect(f.sessions?.count == 6 && f.topics?.count == 2 && f.conductors.count == 2 && f.hosts == whole.hosts)
        let clock = FleetClock(at: f.at, readAt: fleetT0, now: fleetT0)
        // The session: no age, and everything else of its row.
        let ares = try #require(f.sessions?[0]), was = try #require(whole.sessions?[0])
        #expect(ares.lastActivityAt == nil && ares.sameContent(as: was) && ares.asOf == was.asOf)
        let row = FleetRow.make(session: ares, host: f.hosts?[0], read: nil, readAt: nil, clock: clock, timeZone: losAngeles)
        #expect(row.age == nil && row.word == "Needs you" && row.reason == "1 waiting on you" && !row.grey)
        #expect(row.accessibilityLabel == "Needs you, ares-pipeline, on hera, 1 waiting on you")
        // The topic, and the steward's STATUS: `last post none`.
        let topic = try #require(f.topics?[0])
        #expect(topic.lastPostAt == nil && topic.posts7d == 3)
        #expect(TopicRow.make(topic: topic, sources: f.sources, clock: clock, timeZone: losAngeles).line == "3 posts in 7 days · last post none · 0 members")
        let steward = f.conductors[1]
        #expect(steward.steward?.status?.lastPostAt == nil && steward.steward?.status?.tick == 15 && steward.steward?.pausedSince == nil)
        #expect(ConductorRow.make(conductor: steward, session: f.sessions?[3], host: f.hosts?[0], sources: f.sources, scannerLastPassAt: nil,
                                  clock: clock, older: false, timeZone: losAngeles).line == "tick 15 · open 6 · active 2 · last post none")
        // The on-screen read and the detail: a said line with no time, and a last response with none.
        let cut = String(repeating: "x", count: 199) + "…"
        let read = try decode(SessionsRead.self, #"{"sessions": [{"id": "0a1b2c3d-1794000000", "said": "Done.", "said_at": null, "doing": null, "as_of": "2026-11-07T22:20:05.000Z"}, {"id": "7f6e5d4c-1794002400", "said": null, "said_at": null, "doing": "\#(cut)", "as_of": null}], "at": "2026-11-07T22:20:05.000Z"}"#)
        #expect(read.sessions.count == 2 && read.sessions[0].saidAt == nil)
        #expect(FleetRow.make(session: ares, host: f.hosts?[0], read: read.sessions[0], readAt: read.at, clock: clock, timeZone: losAngeles).last == #"said "Done.""#)
        let doing = FleetRow.make(session: try #require(f.sessions?[4]), host: f.hosts?[1], read: read.sessions[1], readAt: read.at, clock: clock, timeZone: losAngeles)
        #expect(doing.last == "doing: " + cut && doing.last?.count == 207)
        let detail = try decode(SessionDetail.self, #"{"session": {"id": "0a1b2c3d-1794000000", "host": "hera", "title": "ares-pipeline", "tool": "claude", "group": "my-sessions", "positron": false, "role": null, "conductor": null, "status": "needs_you", "reason": {"code": "waiting_on_you", "text": "1 waiting on you"}, "as_of": "2026-11-07T22:20:01.000Z", "last_activity_at": null, "open_items": ["qna:2b3b5c56de32"], "chat_id": null}, "said": "Done.", "said_at": null, "doing": null, "last_response": {"text": "Done.", "format": "markdown", "at": null, "truncated": false}, "as_of": "2026-11-07T22:20:05.000Z", "at": "2026-11-07T22:20:05.000Z"}"#)
        #expect(detail.session.lastActivityAt == nil && detail.saidAt == nil && detail.lastResponse?.at == nil && detail.lastResponse?.text == "Done.")
        #expect(Lines.lastResponse(at: nil) == "Last response")
        // A steward paused since a time the gateway does not keep: the key is null, the fields whole.
        let fields = try decode(StewardFields.self, #"{"status": null, "stale": false, "paused_since": null, "open_questions": ["stq:nix-steward:nix-4"], "purpose": null}"#)
        #expect(fields.pausedSince == nil && fields.openQuestions == ["stq:nix-steward:nix-4"])
    }

    @Test func theThreeReadsKeepTheirShape() {
        let rows = Endpoint.sessions(ids: ["0a1b2c3d-1794000000", "7f6e5d4c-1794002400"])
        #expect(rows.method == "GET" && rows.path == "/v1/sessions" && rows.idempotent && rows.journal == nil)
        #expect(rows.query == [QueryItem("ids", "0a1b2c3d-1794000000,7f6e5d4c-1794002400")])
        #expect(Endpoint.session(id: "0a1b2c3d-1794000000").path == "/v1/sessions/0a1b2c3d-1794000000")
        #expect(Endpoint.steward(name: "nix-steward").path == "/v1/stewards/nix-steward" && Endpoint.steward(name: "nix-steward").query.isEmpty)
        #expect(Endpoint.steward(name: "nix-steward", digest: true).query == [QueryItem("digest", "1")])
    }

    /// C3.8's order, which is the words' precedence, and the wire strings of the other two lists.
    @Test func theListedValuesKeepTheirWireStrings() {
        #expect(FleetStatus.precedence.map(\.rawValue)
            == ["unreachable", "needs_you", "error", "limited", "paused", "stale", "working", "idle", "stopped"])
        #expect(FleetStatus.knownValues == Set(FleetStatus.precedence.map(\.rawValue)) && FleetStatus.knownValues.count == 9)
        #expect(FleetRole.knownValues == ["director", "steward", "conductor"])
        #expect(DecisionBy.steward.rawValue == "default" && DecisionBy.knownValues == ["john", "default", "worker", "other"])
    }

    /// The details' rule: a row that differs only in `as_of` and `last_activity_at` has the same content.
    @Test func aSessionsContentIsEveryFieldButItsTwoAges() throws {
        let s = try #require(try full.sessions?[3])
        var aged = s
        aged.asOf = time("2026-11-07T22:20:11.000Z")
        aged.lastActivityAt = nil
        #expect(aged != s && aged.sameContent(as: s) && s.sameContent(as: aged))
        let changes: [(inout FleetSession) -> Void] = [
            { $0.id = "x" }, { $0.host = "clio" }, { $0.title = nil }, { $0.tool = "pi" }, { $0.group = nil }, { $0.positron = true },
            { $0.role = nil }, { $0.conductor = nil }, { $0.status = .idle }, { $0.reason.text = "2 waiting on you" },
            { $0.reason.code = "menu_open" }, { $0.openItems = [] }, { $0.chatId = nil },
        ]
        for (n, change) in changes.enumerated() {
            var changed = s
            change(&changed)
            #expect(!changed.sameContent(as: s), "change \(n)")
        }
    }

    /// The app builds these without `@testable` (PP-20), so each one's initializer is public and takes every stored field.
    @Test func everyTypeIsBuiltFromEveryFieldOutsideTheModule() throws {
        let f = try full, t = time("2026-11-07T22:20:01.000Z")
        #expect(f.sources == FleetSources(
            conductors: FleetSource(periodS: 30, asOf: time("2026-11-07T22:19:50.000Z"), truncated: nil),
            stewards: FleetSource(periodS: 10, asOf: t, truncated: nil),
            channels: FleetSource(periodS: 60, asOf: time("2026-11-07T22:19:31.000Z"), truncated: false),
            mailDoctor: FleetSource(periodS: 300, asOf: time("2026-11-07T22:17:00.000Z"), truncated: nil)))
        #expect(f.hosts?[0] == FleetHost(
            host: "hera", reachable: true, since: time("2026-11-07T16:00:01.000Z"), asOf: t, periodS: 10, listed: 4, archived: 2,
            mailPaused: false))
        let steward = FleetSession(
            id: "5e6f7a8b-1794003600", host: "hera", title: "conductor-nix-steward", tool: "claude", group: "conductor", positron: false,
            role: .steward, conductor: "nix-steward", status: .needsYou, reason: FleetReason(code: "waiting_on_you", text: "1 waiting on you"),
            asOf: t, lastActivityAt: time("2026-11-07T22:11:02.000Z"), openItems: ["stq:nix-steward:nix-4"],
            chatId: "chat:5e6f7a8b-1794003600")
        #expect(f.sessions?[3] == steward && steward.id == "5e6f7a8b-1794003600")
        #expect(f.conductors[0] == Conductor(
            name: "director", role: "director", sessionId: "3c4d5e6f-1794001200", title: "conductor-director", host: "hera", topic: nil,
            textVersion: nil, answersEnabled: false, running: true, chatId: "chat:3c4d5e6f-1794001200"))
        #expect(f.conductors[1] == Conductor(
            name: "nix-steward", role: "steward", sessionId: "5e6f7a8b-1794003600", title: "nix-steward", host: "hera", topic: "nix-config",
            textVersion: 1, answersEnabled: true, running: true, chatId: "chat:5e6f7a8b-1794003600", textOk: true,
            steward: f.conductors[1].steward))
        #expect(f.topics?[1] == FleetTopic(
            channel: "nix-config", purpose: "nix-config changes, pins and host rollouts", posts7d: 12,
            lastPostAt: time("2026-11-07T18:48:03.000Z"), subscribers: ["ares-1", "nix-1", "nix-steward"], steward: "nix-steward"))
        #expect(f == FleetResponse(
            fleetRev: 12, at: f.at, conductors: f.conductors, sources: f.sources, hosts: f.hosts, sessions: f.sessions, topics: f.topics))
        let old = FleetResponse(fleetRev: nil, at: f.at, conductors: [])
        #expect(old.sources == nil && old.hosts == nil && old.sessions == nil && old.topics == nil)

        let response = LastResponse(text: "Both?", format: "markdown", at: nil, truncated: false)
        #expect(response.isMarkdown)
        let detail = try decode(SessionDetail.self, #"{"session": {"id": "5e6f7a8b-1794003600", "host": "hera", "title": "conductor-nix-steward", "tool": "claude", "group": "conductor", "positron": false, "role": "steward", "conductor": "nix-steward", "status": "needs_you", "reason": {"code": "waiting_on_you", "text": "1 waiting on you"}, "as_of": "2026-11-07T22:20:01.000Z", "last_activity_at": "2026-11-07T22:11:02.000Z", "open_items": ["stq:nix-steward:nix-4"], "chat_id": "chat:5e6f7a8b-1794003600"}, "said": "Both?", "said_at": null, "doing": "watcher armed", "last_response": {"text": "Both?", "format": "markdown", "at": null, "truncated": false}, "as_of": null, "at": "2026-11-07T22:20:01.000Z"}"#)
        #expect(detail == SessionDetail(
            session: steward, said: "Both?", saidAt: nil, doing: "watcher armed", lastResponse: response, asOf: nil, at: t))
        #expect(try decode(SessionsRead.self, #"{"sessions": [], "at": "2026-11-07T22:20:01.000Z"}"#) == SessionsRead(sessions: [], at: t))
        let stewardDetail = try decode(StewardDetail.self, #"{"conductor": {"name": "nix-steward", "role": "steward", "session_id": null, "title": null, "host": null, "topic": "nix-config", "text_version": 1, "text_ok": false, "answers_enabled": false, "running": false, "chat_id": null, "steward": null}, "members": [], "decisions": [{"decision": "D-8", "at": "2026-11-07T22:20:01.000Z", "q_id": null, "letter": null, "option": "wait a day", "by": "default", "who": "default after 24h"}, {"decision": 9}], "digest": {"text": "Digest of nix-config\n", "at": "2026-11-07T22:20:01.000Z", "truncated": true}}"#)
        #expect(stewardDetail == StewardDetail(
            conductor: Conductor(
                name: "nix-steward", role: "steward", sessionId: nil, title: nil, host: nil, topic: "nix-config", textVersion: 1,
                answersEnabled: false, running: false, chatId: nil, textOk: false, steward: nil),
            members: [],
            decisions: [StewardDecision(
                decision: "D-8", at: t, qId: nil, letter: nil, option: "wait a day", by: .steward, who: "default after 24h")],
            digest: StewardDigest(text: "Digest of nix-config\n", at: t, truncated: true)))
    }

    /// C1.6: the store's `setMeta` takes `Codable` values, and no type of the fleet is one: every struct of
    /// `Wire/Fleet.swift`, those that carry a session's words among them (a said and a doing line, a last response, a
    /// digest, a decision), which M33 of the whole-branch review found unlisted, and what the model and the rows make
    /// of them. The three lists of words, `FleetStatus`, `FleetRole` and `DecisionBy`, are `WireEnum`s and hold no text.
    @Test func noTypeOfTheFleetCanBeStored() {
        let wire: [Any.Type] = [
            FleetReason.self, FleetSource.self, FleetSources.self, FleetHost.self, FleetSession.self, StewardStatus.self,
            StewardFields.self, Conductor.self, FleetTopic.self, FleetResponse.self, FleetFrame.self, SessionRead.self,
            SessionsRead.self, LastResponse.self, SessionDetail.self, StewardMember.self, StewardDecision.self,
            StewardDigest.self, StewardDetail.self,
        ]
        let shown: [Any.Type] = [FleetRow.self, ConductorRow.self, TopicRow.self, FleetSections.self,
                                 FleetSections.HostSection.self, FleetModel.DigestState.self, FleetShown.self]
        #expect(wire.count == 19 && Set(wire.map { "\($0)" }).count == 19)
        for type in wire + shown { #expect(!(type is any Encodable.Type), "\(type)") }
    }
}
