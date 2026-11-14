import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// The rows a Fleet view tells the model as on screen (C3.7's on-screen read; F8 and M13 of the dashboard's whole-branch
/// review).
@Suite struct FleetRowsOnScreenTests {
    let a = FleetIDs.ares, b = FleetIDs.andoria, c = FleetIDs.clio

    /// The rows on screen are told in the table's order, and none while the screen itself is not shown.
    @Test func theRowsOnScreenAreToldInTheTablesOrder() {
        var rows = FleetRowsOnScreen()
        rows.order = [a, b, c]
        rows.appeared(c); rows.appeared(a)
        #expect(rows.told == [])                                    // the screen has not appeared yet
        rows.shown = true
        #expect(rows.told == [a, c])
        rows.order = [c, b, a]; #expect(rows.told == [c, a])        // a sort changes the order told, not the rows
        rows.disappeared(c); #expect(rows.told == [a])
        rows.disappeared(c); rows.disappeared("never-drawn"); #expect(rows.told == [a])
        rows.shown = false; #expect(rows.told == [])                // under a pushed screen
        rows.shown = true; #expect(rows.told == [a])                // back: the rows still drawn are told again
    }

    /// F8: a session whose row moves between the table's sections is another row with the same id. Its new row may come
    /// on screen before its old one goes, or after: either way the session stays told, and is gone only with its last
    /// row.
    @Test func aSessionWhoseRowMovesBetweenSectionsStaysTold() {
        var rows = FleetRowsOnScreen()
        rows.shown = true; rows.order = [a, b]
        rows.appeared(a); rows.appeared(b)
        // b comes to need John: its row under Needs you appears, then its row under its host goes.
        rows.order = [b, a]
        rows.appeared(b); #expect(rows.told == [b, a])
        rows.disappeared(b); #expect(rows.told == [b, a])
        // And back, in the other order: the old row goes first, then the new one comes.
        rows.order = [a, b]
        rows.disappeared(b); #expect(rows.told == [a])
        rows.appeared(b); #expect(rows.told == [a, b])
        rows.disappeared(b); #expect(rows.told == [a])
        // A row that scrolls off and on again is told again (M9's part left to this type).
        rows.disappeared(a); #expect(rows.told == [])
        rows.appeared(a); #expect(rows.told == [a])
    }

    /// F8's second half: the order told is the table's current one, whichever of a row's callbacks comes last, since
    /// it is kept here and not taken from the row that calls.
    @Test func theOrderToldIsTheCurrentOneWhicheverCallbackComesLast() {
        var rows = FleetRowsOnScreen()
        rows.shown = true; rows.order = [a, b, c]
        for id in [a, b, c] { rows.appeared(id) }
        rows.order = [c, a, b]                                      // the table is drawn in a new order
        rows.appeared(c); rows.disappeared(c)                       // an old row's going is heard after it
        #expect(rows.told == [c, a, b])
    }

    /// M13: a Fleet whose window may not show Positron text, covered, in the background or idle, tells no rows, and
    /// tells them again when it may.
    @Test func aFleetInAWindowThatShowsNoPositronTextTellsNoRows() {
        var rows = FleetRowsOnScreen()
        rows.shown = true; rows.order = [a, b]
        rows.appeared(a); rows.appeared(b)
        #expect(rows.windowShowsText && rows.told == [a, b])
        rows.windowShowsText = false; #expect(rows.told == [])
        rows.windowShowsText = true; #expect(rows.told == [a, b])
    }

    /// F8, through the model: a session that comes to need John, its new row heard before its old one goes, is still
    /// asked for at the next ask.
    @MainActor @Test func aSessionMovedToNeedsYouIsStillAskedFor() async throws {
        let clock = TestClock(), fake = FakeGateway(fixture: "fleet-basic", now: { clock.now }), m = fleetModel(fake, clock)
        func asks() -> [String] {
            fake.requests.filter { $0.path == "/v1/sessions" }.map(\.query)
        }
        await m.show(.fleet)
        var rows = FleetRowsOnScreen()
        rows.shown = true
        rows.order = FleetSections.make(try #require(m.snapshot)).sessionsDrawn(.host).map(\.id)
        rows.appeared(FleetIDs.ares); rows.appeared(FleetIDs.andoria)
        m.rowsShown(rows.told, by: fleetViewA); await m.tick(now: clock.now)
        #expect(asks() == ["ids=\(FleetIDs.ares),\(FleetIDs.andoria)"])
        // andoria's session comes to need John: the snapshot moves its row to Needs you.
        var moved = fullFleet()
        let place = try #require(moved.sessions?.firstIndex { $0.id == FleetIDs.andoria })
        moved.sessions?[place].status = .needsYou
        rows.order = FleetSections.make(moved).sessionsDrawn(.host).map(\.id)
        rows.appeared(FleetIDs.andoria); m.rowsShown(rows.told, by: fleetViewA)
        rows.disappeared(FleetIDs.andoria); m.rowsShown(rows.told, by: fleetViewA)
        #expect(rows.told.contains(FleetIDs.andoria) && rows.told.contains(FleetIDs.ares))
        clock.advance(30); await m.tick(now: clock.now)
        #expect(asks().count == 2 && asks()[1].contains(FleetIDs.andoria) && asks()[1].contains(FleetIDs.ares))
    }
}
