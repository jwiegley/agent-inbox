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
        #expect(read.sessions[0].doing == "workflow: ledger-check · 3/5 · 6m12s" && read.sessions[0].asOf == WireTime(date: clock.now))
        #expect(read.sessions[1].said?.hasPrefix("I compared the two migration files.") == true && read.sessions[1].doing == nil)
        #expect(read.sessions[2].saidAt == nil && read.sessions[2].asOf == WireTime(string: "2026-11-07T20:13:02.000Z"))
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
        #expect(try await c.call(.session(id: FleetIDs.clio)).lastResponse == nil)
        // A session on a host that is not reachable is as of its last listing, as its on-screen read is.
        #expect(try await c.call(.session(id: FleetIDs.clio)).asOf == WireTime(string: "2026-11-07T20:13:02.000Z"))
        #expect(try await c.call(.session(id: FleetIDs.steward)).doing == "watcher armed")
        let gone = await refusal { try await c.call(.session(id: "ffffffff-1790000000")) }
        #expect(gone?.0 == 404 && gone?.1 == "session_not_listed" && gone?.2 == "Session not listed.")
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
