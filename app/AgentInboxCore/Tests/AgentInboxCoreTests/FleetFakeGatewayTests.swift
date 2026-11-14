import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// The fake gateway's fleet (C3.7): the snapshot its manifest names, the on-screen read, a session's and a steward's
/// detail, the `fleet` frame, and what an older gateway answers.
///
/// It imports `AgentInboxCore` without `@testable`, as `FakeGatewayContractTests` does, so it compiles only against the
/// public API.
@Suite struct FleetFakeGatewayTests {
    func setup(_ fixture: String = "fleet-basic") -> (FakeGateway, GatewayClient, TestClock) {
        let clock = TestClock(), fake = FakeGateway(fixture: fixture, now: { clock.now })
        return (fake, fleetClient(fake, clock), clock)
    }
    func refusal(_ run: () async throws -> some Sendable) async -> (Int, String, String)? {
        do { _ = try await run(); return nil } catch let GatewayError.refused(status, body) {
            return (status, body.error.code, body.error.reason) } catch { return nil }
    }

    @Test func theManifestNamesItsFleetAndTheOthersServeSliceOnes() async throws {
        let (_, c, _) = setup()
        #expect(try await c.call(.fleet()) == fullFleet())
        let (_, old, _) = setup("stream-basic")
        let fleet = try await old.call(.fleet())
        #expect(fleet.sessions == nil && fleet.conductors.map(\.name) == ["director", "nix-steward"])
        let (_, words, _) = setup("fleet-words")
        #expect(try await words.call(.fleet()).sessions?.count == 12)
    }

    @Test func theManifestsItemsKeepTheirDigests() {
        for item in Fixtures.manifestItems("fleet-basic") { #expect(DisplayDigest.compute(for: item) == item.displayDigest, "\(item.id)") }
    }

    @Test func theOnScreenReadAnswersInTheRequestsOrderEachOnce() async throws {
        let (_, c, clock) = setup()
        let read = try await c.call(.sessions(ids: [FleetIDs.andoria, "ffffffff-1790000000", FleetIDs.ares, FleetIDs.andoria, FleetIDs.clio]))
        #expect(read.sessions.map(\.id) == [FleetIDs.andoria, FleetIDs.ares, FleetIDs.clio] && read.at == WireTime(date: clock.now))
        // andoria-08 is a remote: its row carries no `background_work`, so its doing line is its `substate_detail` as it
        // stands (C3.7's on-screen example, C11.9), not the form hera's own row of a workflow gives.
        #expect(read.sessions[0].doing == "workflow ledger-check 3/5 · 6m12s" && read.sessions[0].asOf == WireTime(date: clock.now))
        #expect(read.sessions[1].said?.hasPrefix("I compared the two migration files.") == true && read.sessions[1].doing == nil)
        // clio is unreachable: its line is served from the read made before it was, with that read's time.
        #expect(read.sessions[2].saidAt == nil && read.sessions[2].asOf == WireTime(string: "2026-11-07T20:13:00.000Z"))
        let fifty = (0..<51).map { String(format: "%08x-1794000000", $0) }
        #expect(await refusal { try await c.call(.sessions(ids: fifty)) }?.1 == "malformed")
        #expect(await refusal { try await c.call(.sessions(ids: [])) }?.2 == "Malformed request.")
        #expect(await refusal { try await c.call(.sessions(ids: ["not an id"])) }?.0 == 400)
    }

    @Test func aSessionsDetailIsItsRowAndItsLastResponse() async throws {
        let (_, c, clock) = setup()
        let detail = try await c.call(.session(id: FleetIDs.ares))
        #expect(detail.session == fullFleet().sessions?[0] && detail.at == WireTime(date: clock.now) && detail.asOf == WireTime(date: clock.now))
        #expect(detail.lastResponse?.text.contains("| (2) | rewrites the index | about 4 min |") == true)
        // A session on a host that is not reachable is served from the read made before it was, as its on-screen read is:
        // its said line and its last response are of one content, as of that read and not of its last listing.
        let clio = try await c.call(.session(id: FleetIDs.clio))
        #expect(clio.said == "Translated chapter 3." && clio.lastResponse == LastResponse(text: "Translated chapter 3.", format: "markdown", at: nil, truncated: false))
        #expect(clio.asOf == WireTime(string: "2026-11-07T20:13:00.000Z") && clio.session.asOf == WireTime(string: "2026-11-07T20:13:02.000Z"))
        #expect(try await c.call(.session(id: FleetIDs.steward)).doing == "watcher armed")
        let gone = await refusal { try await c.call(.session(id: "ffffffff-1790000000")) }
        #expect(gone?.0 == 404 && gone?.1 == "session_not_listed" && gone?.2 == "Session not listed.")
    }

    /// G-M7, G-M14, G-M22 (1) and G-M5 (2) of the gateway's review (T20): `as_of` is when the read that `said` comes from
    /// was made, and `null` when none has been (C3.7), in the on-screen read and in the detail alike. The fake reads a
    /// session of a reachable host at each ask, so its `as_of` is the clock's; it reads no session of an unreachable
    /// host, and serves what its last read of it brought, with that read's time; and a session it has never read has no
    /// said line, no last response and no `as_of`, whatever its host. Never the row's listing time.
    @Test func asOfIsTheTimeOfTheSaidReadAndNullBeforeOne() async throws {
        let (fake, c, clock) = setup()
        func ask(_ ids: [String]) async throws -> [SessionRead] { try await c.call(.sessions(ids: ids)).sessions }
        let first = WireTime(date: clock.now)
        var read = try await ask([FleetIDs.ares, FleetIDs.director, FleetIDs.clio])
        #expect(read[0].asOf == first && read[0].said != nil)
        // The director's session is one hera has not read yet: `fleet-reads.json` holds nothing of it.
        #expect(read[1] == SessionRead(id: FleetIDs.director, said: nil, saidAt: nil, doing: nil, asOf: nil))
        let never = try await c.call(.session(id: FleetIDs.director))
        #expect(never.said == nil && never.lastResponse == nil && never.asOf == nil && never.at == first)
        clock.advance(40)
        read = try await ask([FleetIDs.ares, FleetIDs.clio])
        #expect(read[0].asOf == WireTime(date: clock.now) && read[1].asOf == WireTime(string: "2026-11-07T20:13:00.000Z"))
        // hera stops being reachable: its sessions are read no more, and are served as of the last read of each.
        let last = WireTime(date: clock.now), json = String(decoding: Fixtures.data("fleet-full"), as: UTF8.self)
        let down = json.replacingOccurrences(of: #"{"host": "hera", "reachable": true"#, with: #"{"host": "hera", "reachable": false"#)
        #expect(down != json)
        fake.setFleet(down); clock.advance(200)
        read = try await ask([FleetIDs.ares, FleetIDs.positron, FleetIDs.director])
        #expect(read[0].asOf == last && read[0].said?.hasPrefix("I compared") == true && read[2].asOf == nil)
        // The Positron session was never read while hera could be: nothing of it is held, and nothing is served.
        #expect(read[1] == SessionRead(id: FleetIDs.positron, said: nil, saidAt: nil, doing: nil, asOf: nil))
        let unread = try await c.call(.session(id: FleetIDs.positron))
        #expect(unread.lastResponse == nil && unread.asOf == nil && unread.at == WireTime(date: clock.now))
        #expect(try await c.call(.session(id: FleetIDs.ares)).asOf == last)
        // A session on an unreachable host that was never read (the gateway's test_e2e_fleet pins the same).
        let (_, words, _) = setup("fleet-words")
        let far = try await words.call(.sessions(ids: ["e000000c-1794100000"])).sessions
        #expect(far == [SessionRead(id: "e000000c-1794100000", said: nil, saidAt: nil, doing: nil, asOf: nil)])
    }

    /// F12 of the whole-branch review, ruled: the on-screen read's `doing` names a session's own work, so it is `null`
    /// when the only work behind it is of the idle-work kinds, a watcher, a monitor or a background shell, and the row
    /// then shows what the session said; the detail's `doing` is unchanged, so the detail keeps both. The steward's
    /// session, at its doorbell, and the idle session of the fleet of every word are such sessions.
    @Test func theOnScreenReadNamesNoIdleWorkAndTheDetailKeepsIt() async throws {
        let (_, c, _) = setup()
        let read = try await c.call(.sessions(ids: [FleetIDs.steward, FleetIDs.andoria]))
        #expect(read.sessions[0].doing == nil && read.sessions[0].said == "Asked nix-4 on +nix-config; waiting for the answer.")
        #expect(read.sessions[1].doing?.hasPrefix("workflow") == true && read.sessions[1].said != nil)   // its own work stays
        let detail = try await c.call(.session(id: FleetIDs.steward))
        #expect(detail.doing == "watcher armed" && detail.said == read.sessions[0].said && detail.saidAt == read.sessions[0].saidAt)
        #expect(detail.lastResponse?.text.hasPrefix("Asked nix-4 on +nix-config; waiting for the answer.\n\n") == true)
        let fleet = fullFleet(), clock = FleetClock(at: fleet.at, readAt: fleetT0, now: fleetT0)
        let row = FleetRow.make(session: try #require(fleet.sessions?[3]), host: fleet.hosts?[0], read: read.sessions[0], readAt: read.at,
                                clock: clock, timeZone: losAngeles)
        #expect(row.last == #"said 14:11 "Asked nix-4 on +nix-config; waiting for the answer.""# && !row.lastGrey)
        // An Idle row, `at its prompt; a watcher is armed`, as design 10.1 sketches it: its words, not its watcher twice.
        let (_, words, _) = setup("fleet-words")
        let idle = "e0000007-1794100000", working = "e0000006-1794100000"
        let lines = try await words.call(.sessions(ids: [idle, working])).sessions
        #expect(lines[0].doing == nil && lines[0].said == "Waiting for mail." && lines[0].asOf != nil)
        #expect(try await words.call(.session(id: idle)).doing == "watcher armed")
        // A session at work that hera has not read yet: its doing line, which is its row's, and nothing said (G-M5).
        #expect(lines[1] == SessionRead(id: working, said: nil, saidAt: nil, doing: "agent: review the migration", asOf: nil))
    }

    @Test func aStewardsDetailServesItsDigestOnlyOnRequest() async throws {
        let (fake, c, _) = setup()
        let detail = try await c.call(.steward(name: "nix-steward"))
        #expect(detail.conductor == fullFleet().conductors[1] && detail.members.map(\.name) == ["nix-1", "ares-1"])
        #expect(detail.decisions.map(\.decision) == ["D-7", "D-6"] && detail.decisions[1].by == .steward && detail.digest == nil)
        #expect(try await c.call(.steward(name: "nix-steward", digest: true)).digest?.text.hasPrefix("# Digest") == true)
        let none = await refusal { try await c.call(.steward(name: "director")) }
        #expect(none?.0 == 404 && none?.1 == "not_a_steward" && none?.2 == "No such steward.")
        #expect(fake.requests.filter { $0.path == "/v1/stewards/nix-steward" }.map(\.query) == ["", "digest=1"])
        let other = Endpoint<StewardDetail>(method: "GET", path: "/v1/stewards/nix-steward", query: [QueryItem("digest", "yes")],
                                            body: nil, signWith: .sig, idempotent: true, journal: nil)
        #expect(await refusal { try await c.call(other) }?.1 == "malformed")
    }

    /// §7.8, C3.4: a chat opens with any session the fleet lists, a Positron session's marked so.
    @Test func aChatOpensWithAnySessionOfTheFleet() async throws {
        let (_, c, _) = setup()
        #expect(try await c.call(.openChat(session: FleetIDs.andoria)).chatId == "chat:\(FleetIDs.andoria)")
        let opened = try await c.call(.openChat(session: FleetIDs.positron))
        let chat = try await c.call(.item(id: opened.chatId)).item
        #expect(opened.created && chat.positron && chat.asker.host == "hera")
    }

    /// C3.7 "An older gateway": the three reads are no routes of its.
    @Test func anOlderGatewayAnswersTheThreeReadsNotFound() async {
        let (_, c, _) = setup("stream-basic")
        #expect(await refusal { try await c.call(.sessions(ids: [FleetIDs.ares])) }?.1 == "not_found")
        #expect(await refusal { try await c.call(.session(id: FleetIDs.ares)) }?.2 == "Item not found.")
        #expect(await refusal { try await c.call(.steward(name: "nix-steward")) }?.1 == "not_found")
    }

    /// C2.4: a fleet frame has no id and carries its revision and the clock alone.
    @Test(.timeLimit(.minutes(1))) func aFleetFrameCarriesItsRevisionAndNoId() async throws {
        let (fake, c, _) = setup()
        let stream = try await c.lines(.stream(after: 1002))
        var lines = stream.makeAsyncIterator()
        func take(_ n: Int) async throws -> [String] {
            var taken: [String] = []
            while taken.count < n, let line = try await lines.next() { taken.append(line) }
            return taken
        }
        // Nothing to replay after the manifest's head: a `counts` frame and a `health` frame, three lines each.
        let replay = try await take(6)
        #expect(replay.filter { $0.hasPrefix("event: ") } == ["event: counts", "event: health"])
        fake.setFleet(String(decoding: Fixtures.data("fleet-full"), as: UTF8.self)
            .replacingOccurrences(of: #""fleet_rev": 12"#, with: #""fleet_rev": 13"#))
        fake.emitFleetFrame()
        // The frame's three lines, with no `id:` among them; its keys sorted, as the fake writes every event's data.
        #expect(try await take(3) == ["event: fleet", #"data: {"at":"2026-11-07T22:20:05.000Z","fleet_rev":13}"#, ""])
        #expect(try await c.call(.fleet()).fleetRev == 13)
    }
}
