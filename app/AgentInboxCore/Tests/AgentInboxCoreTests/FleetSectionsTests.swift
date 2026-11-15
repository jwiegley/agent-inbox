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
        #expect(s.topics.map(\.channel) == ["fleet", "nix-config"] && s.hosts.map(\.name) == ["hera", "andoria-08", "clio"])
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

    /// M35 of the whole-branch review: the search's bounds. A conductor is kept by its topic as by its name, here by the
    /// topic alone; a session by its title, its host and its word, and not by its reason's text.
    @Test func theSearchReadsAConductorsTopicAndNoSessionsReason() {
        let full = FleetSections.make(fullFleet())
        let config = full.matching("config")
        #expect(config.conductors.map(\.name) == ["nix-steward"] && config.topics.map(\.channel) == ["nix-config"])
        #expect(config.needsYou.isEmpty && config.hosts.isEmpty)
        #expect(fullFleet().sessions?.filter { $0.reason.text.contains("waiting") }.count == 2)
        let waiting = full.matching("waiting")
        #expect(waiting.needsYou.isEmpty && waiting.hosts.isEmpty && waiting.conductors.isEmpty && waiting.topics.isEmpty)
        // The word is read: `Needs you` keeps both rows that `1 waiting on you` did not.
        #expect(full.matching("needs you").needsYou.map(\.id) == [FleetIDs.ares, FleetIDs.steward])
    }

    /// What the brief's two tests leave open: a host with no session, a blank query, a search by host and among the
    /// stopped, and a session that has no title.
    @Test func aHostWithNoSessionKeepsItsSectionAndASearchLeavesItOut() throws {
        var fleet = fullFleet(); fleet.sessions!.removeAll { $0.host == "andoria-08" }
        fleet.sessions![1].title = nil                                // the Positron session: its row reads its id
        let s = FleetSections.make(fleet)
        #expect(s.hosts.map(\.name) == ["hera", "andoria-08", "clio"] && s.hosts[1].sessions.isEmpty && s.hosts[1].stopped.isEmpty)
        #expect(s.others.map(\.id) == [FleetIDs.positron, FleetIDs.clio] && s.matching(" \n") == s)
        #expect(s.matching(" clio ").hosts.map(\.name) == ["clio"] && s.matching("9B8A7C6D").others.map(\.id) == [FleetIDs.positron])
        let hera = s.matching("HERA")
        #expect(hera.needsYou.map(\.id) == [FleetIDs.ares, FleetIDs.steward] && hera.hosts.map(\.name) == ["hera"])
        #expect(hera.conductors.isEmpty && hera.topics.isEmpty)       // a conductor by its name and topic, a topic by its channel
        let stopped = FleetSections.make(try words()).matching("queued")
        #expect(stopped.hosts.map { $0.stopped.map(\.title) } == [["w-queued"]] && stopped.hosts[0].sessions.isEmpty && stopped.needsYou.isEmpty)
        #expect(FleetSections.make(try words()).matching("stopped").others.map(\.title) == ["w-stopped", "w-queued"])
    }

    /// M3 of the whole-branch review, ruled: a session is never drawn nowhere. A Host row this build cannot read is left
    /// out (Review Focus 4), and its sessions then stand in a section of their own after the hosts', named from the
    /// session's own host, with no Host; the sorts, the search and the keys' rows hold them like any other.
    @Test func theSessionsOfAHostWhoseRowDoesNotReadHaveASectionOfTheirOwn() throws {
        // andoria-08's row is out of its form: `since` may not be null.
        let json = String(decoding: Fixtures.data("fleet-full"), as: UTF8.self).replacingOccurrences(
            of: #"{"host": "andoria-08", "reachable": true, "since": "2026-11-07T16:00:03.000Z""#,
            with: #"{"host": "andoria-08", "reachable": true, "since": null"#)
        var fleet = try WireCoding.decoder.decode(FleetResponse.self, from: Data(json.utf8))
        #expect(fleet.hosts?.map(\.host) == ["hera", "clio"] && fleet.sessions?.count == 6)
        let s = FleetSections.make(fleet)
        #expect(s.hosts.map(\.name) == ["hera", "clio", "andoria-08"] && s.hosts.map { $0.host?.host } == ["hera", "clio", nil])
        #expect(s.hosts[2].sessions.map(\.id) == [FleetIDs.andoria] && s.hosts[2].stopped.isEmpty)
        #expect(s.others.map(\.id) == [FleetIDs.positron, FleetIDs.clio, FleetIDs.andoria])
        #expect(s.sessionsDrawn(.host).map(\.id) == [FleetIDs.ares, FleetIDs.steward, FleetIDs.positron, FleetIDs.clio, FleetIDs.andoria])
        #expect(s.run(.status)?.map(\.id) == [FleetIDs.clio, FleetIDs.positron, FleetIDs.andoria])
        #expect(s.matching("andoria").hosts.map(\.name) == ["andoria-08"] && s.matching("ledger").others.map(\.id) == [FleetIDs.andoria])
        #expect(FleetKeyRows(s, sort: .host, openGroups: []).rows.last == .session(FleetIDs.andoria))
        // Two hosts without a row come in the order of their first sessions, each once; a stopped session stands in its
        // host's stopped group, which opens by the host's name; and a session that needs John is under Needs you alone.
        fleet.hosts = [fleet.hosts![0]]
        var stopped = fleet.sessions![4]; stopped.id = "7f6e5d4c-1794002401"; stopped.status = .stopped
        var needs = fleet.sessions![4]; needs.id = "7f6e5d4c-1794002402"; needs.host = "vulcan"; needs.status = .needsYou
        fleet.sessions! += [stopped, needs]
        let two = FleetSections.make(fleet)
        #expect(two.hosts.map(\.name) == ["hera", "andoria-08", "clio"] && two.hosts[1].stopped.map(\.id) == [stopped.id])
        #expect(two.needsYou.contains { $0.id == needs.id } && !two.others.contains { $0.id == needs.id })
        #expect(!FleetKeyRows(two, sort: .host, openGroups: []).rows.contains(.session(stopped.id)))
        #expect(FleetKeyRows(two, sort: .host, openGroups: ["andoria-08"]).rows.contains(.session(stopped.id)))
        // A snapshot that serves its sessions with no hosts at all still draws every one.
        fleet.hosts = nil
        #expect(FleetSections.make(fleet).hosts.map(\.name) == ["hera", "andoria-08", "clio"])
        #expect(FleetSections.make(fleet).others.count == 4)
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
