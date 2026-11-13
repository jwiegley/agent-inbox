import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// The Fleet's sections, its sorts and its search (C3.7's sections, §10.1, §11), over C3.7's example fleet and the fleet
/// of every status word.
@Suite struct FleetSectionsTests {
    func words() throws -> FleetResponse { try WireCoding.decoder.decode(FleetResponse.self, from: Fixtures.data("fleet-every-word")) }

    @Test func theSectionsAreC37s() throws {
        let s = FleetSections.make(fullFleet())
        #expect(s.needsYou.map(\.id) == [FleetIDs.ares, FleetIDs.steward] && s.conductors.map(\.name) == ["director", "nix-steward"])
        #expect(s.topics.map(\.channel) == ["fleet", "nix-config"] && s.hosts.map(\.host.host) == ["hera", "andoria-08", "clio"])
        #expect(s.hosts.map { $0.sessions.map(\.id) } == [[FleetIDs.positron], [FleetIDs.andoria], [FleetIDs.clio]])
        let w = FleetSections.make(try words())
        #expect(w.needsYou.map(\.title) == ["w-needs"] && w.hosts[0].stopped.map(\.title) == ["w-stopped", "w-queued"])
        // A steward's session that no Conductor's session_id names stays under its host; a status this build does not know too.
        #expect(w.hosts[0].sessions.map(\.title) == ["w-error", "w-limited", "w-paused", "w-stale", "w-working", "w-idle", "w-ops", "w-new"])
        #expect(w.hosts[1].sessions.map(\.title) == ["w-far"] && w.conductors.map(\.name) == ["quiet-steward"])
        var none = fullFleet(); none.sessions![0].lastActivityAt = nil
        #expect(FleetSections.make(none).needsYou.map(\.id) == [FleetIDs.steward, FleetIDs.ares])
        let older = FleetSections.make(FleetResponse(fleetRev: 1, at: fullFleet().at, conductors: fullFleet().conductors))
        #expect(older.needsYou.isEmpty && older.topics.isEmpty && older.hosts.isEmpty && older.conductors.count == 2)
    }

    @Test func theSortsAndTheSearch() throws {
        let w = try words(), all = FleetSections.make(w).others
        #expect(FleetSort.status.sorted(all, hosts: w.hosts!).map(\.title)
            == ["w-far", "w-error", "w-limited", "w-paused", "w-stale", "w-working", "w-idle", "w-ops", "w-new", "w-stopped", "w-queued"])
        #expect(FleetSort.lastActivity.sorted(all, hosts: w.hosts!).first?.title == "w-error" && FleetSort.host.sorted(all, hosts: w.hosts!) == all)
        let found = FleetSections.make(fullFleet()).matching("NIX")
        #expect(found.conductors.map(\.name) == ["nix-steward"] && found.topics.map(\.channel) == ["nix-config"] && found.needsYou.map(\.id) == [FleetIDs.steward])
        #expect(FleetSections.make(fullFleet()).matching("working").hosts.flatMap(\.sessions).map(\.id) == [FleetIDs.positron, FleetIDs.andoria])
        #expect(FleetSections.make(fullFleet()).matching("") == FleetSections.make(fullFleet()))
    }

    /// What the brief's two tests leave open: a host with no session, a blank query, a search by host and among the
    /// stopped, and a session that has no title.
    @Test func aHostWithNoSessionKeepsItsSectionAndASearchLeavesItOut() throws {
        var fleet = fullFleet(); fleet.sessions!.removeAll { $0.host == "andoria-08" }
        fleet.sessions![1].title = nil                                // the Positron session: its row reads its id
        let s = FleetSections.make(fleet)
        #expect(s.hosts.map(\.host.host) == ["hera", "andoria-08", "clio"] && s.hosts[1].sessions.isEmpty && s.hosts[1].stopped.isEmpty)
        #expect(s.others.map(\.id) == [FleetIDs.positron, FleetIDs.clio] && s.matching(" \n") == s)
        #expect(s.matching(" clio ").hosts.map(\.host.host) == ["clio"] && s.matching("9B8A7C6D").others.map(\.id) == [FleetIDs.positron])
        let hera = s.matching("HERA")
        #expect(hera.needsYou.map(\.id) == [FleetIDs.ares, FleetIDs.steward] && hera.hosts.map(\.host.host) == ["hera"])
        #expect(hera.conductors.isEmpty && hera.topics.isEmpty)       // a conductor by its name and topic, a topic by its channel
        let stopped = FleetSections.make(try words()).matching("queued")
        #expect(stopped.hosts.map { $0.stopped.map(\.title) } == [["w-queued"]] && stopped.hosts[0].sessions.isEmpty && stopped.needsYou.isEmpty)
        #expect(FleetSections.make(try words()).matching("stopped").others.map(\.title) == ["w-stopped", "w-queued"])
    }

    @Test func aSortKeepsItsTiesAndPutsNoActivityLast() throws {
        let w = try words(); var all = FleetSections.make(w).others
        all[0].lastActivityAt = nil                                   // w-error
        all[2].lastActivityAt = all[1].lastActivityAt                 // w-paused, as w-limited
        #expect(FleetSort.lastActivity.sorted(all, hosts: w.hosts!).map(\.title)
            == ["w-limited", "w-paused", "w-stale", "w-working", "w-idle", "w-ops", "w-new", "w-stopped", "w-queued", "w-far", "w-error"])
        #expect(FleetSort.status.sorted(all.reversed(), hosts: w.hosts!).map(\.title)
            == ["w-far", "w-error", "w-limited", "w-paused", "w-stale", "w-working", "w-ops", "w-idle", "w-new", "w-queued", "w-stopped"])
        var tied = fullFleet(); tied.sessions![0].lastActivityAt = tied.sessions![3].lastActivityAt
        #expect(FleetSections.make(tied).needsYou.map(\.id) == [FleetIDs.ares, FleetIDs.steward])
        #expect(FleetSort.allCases == [.host, .status, .lastActivity])
    }
}
