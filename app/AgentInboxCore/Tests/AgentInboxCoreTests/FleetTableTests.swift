import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// The Fleet as the iPad and the Mac draw it (§11): what each row opens, the sorted run, the rows the keys move over and
/// where they take the selection, and which screen of the columns holds the keys. Over C3.7's example fleet and the fleet
/// of every status word.
@Suite struct FleetTableTests {
    func words() throws -> FleetResponse { try WireCoding.decoder.decode(FleetResponse.self, from: Fixtures.data("fleet-every-word")) }
    let ares = FleetRowTarget.session(FleetIDs.ares), steward = FleetRowTarget.session(FleetIDs.steward)

    /// A steward's row opens the steward's detail, with a session or without one; the director's its session's detail, and
    /// with no session it opens nothing; a role this build does not know is no steward's.
    @Test func aConductorsRowOpensItsStewardOrItsSession() {
        let conductors = fullFleet().conductors
        #expect(conductors.map(FleetRowTarget.of) == [.session(FleetIDs.director), .steward("nix-steward")])
        var director = conductors[0], nix = conductors[1]
        director.sessionId = nil; nix.sessionId = nil
        #expect(FleetRowTarget.of(director) == nil && FleetRowTarget.of(nix) == .steward("nix-steward"))
        nix.role = "warden"
        #expect(FleetRowTarget.of(nix) == nil)
    }

    /// C11.10's three orders, by their names in the sort menu.
    @Test func theSortsAreNamedAsTheVocabularyNamesThem() {
        #expect(FleetSort.allCases.map(\.title) == ["Host", "Status", "Last activity"])
    }

    /// By host the table keeps its sections; by status or by last activity the sessions under the hosts are one run, the
    /// stopped ones among them, and Needs you stays above it. The rows on screen are told in the order drawn.
    @Test func aSortDrawsTheSessionsUnderTheHostsAsOneRun() throws {
        let full = FleetSections.make(fullFleet())
        #expect(full.run(.host) == nil)
        #expect(full.run(.status)?.map(\.id) == [FleetIDs.clio, FleetIDs.positron, FleetIDs.andoria])
        #expect(full.run(.lastActivity)?.map(\.id) == [FleetIDs.positron, FleetIDs.andoria, FleetIDs.clio])
        #expect(full.sessionsDrawn(.host).map(\.id) == [FleetIDs.ares, FleetIDs.steward, FleetIDs.positron, FleetIDs.andoria, FleetIDs.clio])
        #expect(full.sessionsDrawn(.status).map(\.id) == [FleetIDs.ares, FleetIDs.steward, FleetIDs.clio, FleetIDs.positron, FleetIDs.andoria])
        let w = FleetSections.make(try words())
        #expect(w.run(.status)?.map(\.title)
            == ["w-far", "w-error", "w-limited", "w-paused", "w-stale", "w-working", "w-idle", "w-ops", "w-new", "w-stopped", "w-queued"])
        #expect(w.sessionsDrawn(.host).map(\.title) == ["w-needs"] + w.others.map(\.title))
    }

    /// The keys move over the rows drawn, top to bottom: Needs you, the conductors that open something, the topics, then
    /// the sessions under the hosts, a host's stopped ones only while their group is open, or the sorted run.
    @Test func theKeysMoveOverTheRowsDrawn() throws {
        let full = FleetSections.make(fullFleet())
        let byHost = FleetKeyRows(full, sort: .host, openGroups: [])
        #expect(byHost.rows == [
            ares, steward, .session(FleetIDs.director), .steward("nix-steward"), .topic("fleet"), .topic("nix-config"),
            .session(FleetIDs.positron), .session(FleetIDs.andoria), .session(FleetIDs.clio),
        ])
        #expect(FleetKeyRows(full, sort: .status, openGroups: []).rows.suffix(3)
            == [.session(FleetIDs.clio), .session(FleetIDs.positron), .session(FleetIDs.andoria)])
        let w = FleetSections.make(try words())
        let stopped = w.hosts[0].stopped.map { FleetRowTarget.session($0.id) }
        let closed = FleetKeyRows(w, sort: .host, openGroups: []).rows, open = FleetKeyRows(w, sort: .host, openGroups: ["hera"]).rows
        #expect(stopped.count == 2 && !closed.contains(stopped[0]) && open.count == closed.count + 2)
        // hera's stopped rows stand after hera's others and before clio's.
        #expect(open.firstIndex(of: stopped[0])! > open.firstIndex(of: .session(w.hosts[0].sessions.last!.id))!)
        #expect(open.firstIndex(of: stopped[1])! < open.firstIndex(of: .session(w.hosts[1].sessions[0].id))!)
        // The sorted run holds the stopped ones whether or not a group is open.
        #expect(FleetKeyRows(w, sort: .status, openGroups: []).rows.suffix(2) == stopped[...])
        // quiet-steward has no session, and its row still opens its detail.
        #expect(closed.contains(.steward("quiet-steward")))
    }

    /// A session that needs John and is the director's own is drawn twice, under Needs you and as the director's row: the
    /// keys come to it once, at its first row, so that J never turns back on itself.
    @Test func aRowDrawnTwiceIsKeyedOnce() {
        var fleet = fullFleet()
        let director = fleet.sessions!.firstIndex { $0.id == FleetIDs.director }!
        fleet.sessions![director].status = .needsYou
        let rows = FleetKeyRows(FleetSections.make(fleet), sort: .host, openGroups: [])
        #expect(rows.rows.filter { $0 == .session(FleetIDs.director) }.count == 1)
        #expect(rows.rows.count == Set(rows.rows).count)
        // The walk is bounded: a J that wrapped at the last row would otherwise never end (M36 of the whole-branch review).
        var selected: FleetRowTarget?, walked: [FleetRowTarget] = []
        for _ in 0...rows.rows.count {
            guard let next = rows.target(.next, from: selected) else { break }
            walked.append(next); selected = next
        }
        #expect(walked == rows.rows)
    }

    /// J and K step the selection, and stop at either end; with none selected, or one the table no longer draws, each goes
    /// to the first row. Return or O opens the selected row, and the first with none selected. No other key selects.
    @Test func jAndKStepTheSelectionAndOOpensIt() {
        let rows = FleetKeyRows(FleetSections.make(fullFleet()), sort: .host, openGroups: [])
        #expect(rows.target(.next, from: nil) == ares && rows.target(.previous, from: nil) == ares && rows.target(.open, from: nil) == ares)
        #expect(rows.target(.next, from: ares) == steward && rows.target(.previous, from: steward) == ares)
        #expect(rows.target(.open, from: steward) == steward)
        #expect(rows.target(.previous, from: ares) == nil && rows.target(.next, from: .session(FleetIDs.clio)) == nil)
        #expect(rows.target(.next, from: .session("gone")) == ares && rows.target(.open, from: .topic("gone")) == ares)
        #expect(rows.target(.chat, from: ares) == nil && rows.target(.undo, from: nil) == nil)
        let none = FleetKeyRows(FleetSections.make(fullFleet()).matching("no such row"), sort: .host, openGroups: [])
        #expect(none.rows.isEmpty && none.target(.next, from: nil) == nil && none.target(.open, from: ares) == nil)
    }

    /// C and P act on the selected row's session: a session's row, the director's among them, while the table draws it; a
    /// steward's row and a topic's name none.
    @Test func cAndPActOnTheSelectedSessionsRow() {
        let rows = FleetKeyRows(FleetSections.make(fullFleet()), sort: .host, openGroups: [])
        #expect(rows.session(ares) == FleetIDs.ares && rows.session(.session(FleetIDs.director)) == FleetIDs.director)
        #expect(rows.session(.steward("nix-steward")) == nil && rows.session(.topic("fleet")) == nil && rows.session(nil) == nil)
        #expect(rows.session(.session("gone")) == nil)
    }

    /// One screen holds the keys (§11): beside the columns' detail the Fleet's list does, but while an item or a chat is on
    /// top there; in a narrow window, whose columns are one stack, only while no screen lies over it. Not while the content
    /// column shows another screen.
    @Test func theFleetsListHoldsTheKeysBesideADetailThatTakesNone() {
        #expect(SplitColumns.fleetListHoldsKeys(showsFleet: true, compact: false, detailEmpty: true, itemOrChatOnTop: false))
        #expect(SplitColumns.fleetListHoldsKeys(showsFleet: true, compact: false, detailEmpty: false, itemOrChatOnTop: false))
        #expect(!SplitColumns.fleetListHoldsKeys(showsFleet: true, compact: false, detailEmpty: false, itemOrChatOnTop: true))
        #expect(SplitColumns.fleetListHoldsKeys(showsFleet: true, compact: true, detailEmpty: true, itemOrChatOnTop: false))
        #expect(!SplitColumns.fleetListHoldsKeys(showsFleet: true, compact: true, detailEmpty: false, itemOrChatOnTop: false))
        #expect(!SplitColumns.fleetListHoldsKeys(showsFleet: false, compact: false, detailEmpty: true, itemOrChatOnTop: false))
        #expect(!SplitColumns.fleetListHoldsKeys(showsFleet: false, compact: true, detailEmpty: true, itemOrChatOnTop: false))
    }

    /// The sort menu is the table's, and only of a fleet that serves the sessions (M15 of the whole-branch review):
    /// an older gateway's list is the conductors alone, which no order moves.
    @Test func theSortMenuIsOfferedOnlyWhereItSorts() {
        #expect(FleetSort.isOffered(table: true, servesSessions: true))
        #expect(!FleetSort.isOffered(table: true, servesSessions: false))
        #expect(!FleetSort.isOffered(table: false, servesSessions: true) && !FleetSort.isOffered(table: false, servesSessions: false))
    }
}
