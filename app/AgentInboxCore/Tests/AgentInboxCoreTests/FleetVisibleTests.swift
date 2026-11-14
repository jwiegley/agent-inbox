import Foundation
import Testing
import AgentInboxCore

/// The on-screen read's pace (C3.7, CC-53): when the rows on screen are asked for, which of them, and what a 429 and a
/// clock set back do to it.
@Suite struct FleetVisibleTests {
    let a = "0a1b2c3d-1794000000", b = "7f6e5d4c-1794002400", c = "1a2b3c4d-1794000600"

    @Test func itAsksWhenTheSetChangesAtMostEveryTwoSecondsAndAgainAfterThirty() {
        var v = FleetVisible(); let t = fleetT0
        #expect(v.due(visible: [], now: t) == nil)
        #expect(v.due(visible: [a, b], now: t) == [a, b])
        #expect(v.due(visible: [a, b, c], now: t + 1.9) == nil && v.due(visible: [a, b, c], now: t + 2) == [a, b, c])
        #expect(v.due(visible: [c, b, a], now: t + 10) == nil)                 // the same rows in another order
        #expect(v.due(visible: [a, b, c], now: t + 31.9) == nil && v.due(visible: [a, b, c], now: t + 32) == [a, b, c])
        #expect(v.due(visible: [], now: t + 100) == nil && v.due(visible: [a], now: t + 100) == [a])
        // Review Focus 1: a clock set back is no reason to stop asking; the pace goes on from the new time.
        #expect(v.due(visible: [a], now: t - 600) == [a] && v.due(visible: [a], now: t - 571) == nil && v.due(visible: [a], now: t - 570) == [a])
    }

    @Test func itNamesTheFirstFiftyInScreenOrderAndWaitsOutA429() {
        var v = FleetVisible(); let t = fleetT0
        let rows = (0..<60).map { String(format: "%08x-1794000000", $0) }
        #expect(v.due(visible: rows, now: t) == Array(rows.prefix(50)))
        v.rateLimited(for: 7, at: t + 30)
        #expect(v.due(visible: rows, now: t + 36.9) == nil && v.due(visible: rows, now: t + 37)?.count == 50)
        v.rateLimited(for: 7, at: t + 40)
        #expect(v.due(visible: rows, now: t - 600)?.count == 50)             // a clock set back ends a 429's wait too
        v.reset(); #expect(v.due(visible: [a], now: t + 37) == [a])
    }

    // What the brief's tests leave open of the Produces block.

    /// A 429's ask was not served: once its wait is over the same rows are asked for again, with no 30 s to wait out, and
    /// never sooner than 2 s after the ask it answered.
    @Test func theRowsOfA429AreAskedForAgainOnceItsWaitIsOver() {
        var v = FleetVisible(); let t = fleetT0
        #expect(v.due(visible: [a, b], now: t) == [a, b])
        v.rateLimited(for: 7, at: t)
        #expect(v.due(visible: [a, b], now: t + 6.9) == nil && v.due(visible: [a, b], now: t + 7) == [a, b])
        #expect(v.due(visible: [a, b], now: t + 36.9) == nil)                 // served this time: the 30 s count again
        v.rateLimited(for: 1, at: t + 7.5)
        #expect(v.due(visible: [a, b], now: t + 8.9) == nil && v.due(visible: [a, b], now: t + 9) == [a, b])
    }

    /// M26 of the whole-branch review: a snapshot read that changed a row on screen makes the same rows due at the 2 s
    /// pace, once; served, they are due at the 30 s again.
    @Test func aChangedRowMakesTheSameRowsDueAtTheTwoSeconds() {
        var v = FleetVisible(); let t = fleetT0
        v.rowsChanged(); #expect(v.due(visible: [], now: t) == nil && v.due(visible: [a, b], now: t) == [a, b])
        v.rowsChanged()
        #expect(v.due(visible: [a, b], now: t + 1.9) == nil && v.due(visible: [a, b], now: t + 2) == [a, b])
        #expect(v.due(visible: [a, b], now: t + 31.9) == nil && v.due(visible: [a, b], now: t + 32) == [a, b])
        // A 429's wait holds it like any other ask.
        v.rateLimited(for: 7, at: t + 32); v.rowsChanged()
        #expect(v.due(visible: [a, b], now: t + 38.9) == nil && v.due(visible: [a, b], now: t + 39) == [a, b])
    }

    /// T16 of the whole-branch review, ruled: an ask that was not served and named no wait is made again 10 s after it,
    /// not at the 2 s and not at the 30 s, once; a served ask is followed at the 30 s.
    @Test func anAskThatWasNotServedIsMadeAgainTenSecondsLater() {
        var v = FleetVisible(); let t = fleetT0
        #expect(v.due(visible: [a, b], now: t) == [a, b])
        v.notServed(at: t)
        #expect(v.due(visible: [a, b], now: t + 2) == nil && v.due(visible: [a, b], now: t + 9.9) == nil)
        #expect(v.due(visible: [a, b], now: t + 10) == [a, b])
        #expect(v.due(visible: [a, b], now: t + 20) == nil && v.due(visible: [a, b], now: t + 39.9) == nil && v.due(visible: [a, b], now: t + 40) == [a, b])
        // Not served again and again: every 10 s, and at once after a clock set back; with no row on screen, never.
        v.notServed(at: t + 40); #expect(v.due(visible: [a, b], now: t + 50) == [a, b])
        v.notServed(at: t + 50); #expect(v.due(visible: [], now: t + 60) == nil && v.due(visible: [a, b], now: t - 600) == [a, b])
        // Another set of rows meanwhile is asked for at its own 2 s.
        v.notServed(at: t - 600); #expect(v.due(visible: [a, c], now: t - 598) == [a, c])
        // A purge forgets it.
        v.notServed(at: t - 598); v.reset(); #expect(v.due(visible: [a], now: t) == [a] && v.due(visible: [a], now: t + 10) == nil)
    }

    /// G3 of the fix wave's re-review, ruled as R3: the 10 s count from the failure, not from the ask. An ask lost to
    /// its timeouts, 8 s on the LAN and 15 s on WireGuard, fails 23 s after it began, and hera, already in trouble, is
    /// not asked again at the next tick, nor at the ask's 30 s, but 10 s after the failure. A clock set back behind the
    /// failure ends that wait, as it ends every other.
    @Test func theTenSecondsAfterAnAskThatWasNotServedCountFromItsFailure() {
        var v = FleetVisible(); let t = fleetT0
        #expect(v.due(visible: [a, b], now: t) == [a, b])
        v.notServed(at: t + 23)
        #expect(v.due(visible: [a, b], now: t + 24) == nil && v.due(visible: [a, b], now: t + 30) == nil)
        #expect(v.due(visible: [a, b], now: t + 32.9) == nil && v.due(visible: [a, b], now: t + 33) == [a, b])
        // Served: the 30 s count from that ask again.
        #expect(v.due(visible: [a, b], now: t + 62.9) == nil && v.due(visible: [a, b], now: t + 63) == [a, b])
        v.notServed(at: t + 70); #expect(v.due(visible: [a, b], now: t + 65) == [a, b])
    }

    /// A call that gives no ids starts no pace, and the rows past the fiftieth are not part of the set that is asked.
    @Test func onlyAnAskStartsThePaceAndOnlyTheFirstFiftyAreTheSet() {
        var v = FleetVisible(); let t = fleetT0
        let rows = (0..<60).map { String(format: "%08x-1794000000", $0) }
        #expect(v.due(visible: rows, now: t)?.count == 50)
        #expect(v.due(visible: Array(rows.prefix(55)), now: t + 5) == nil)     // the first fifty are the same
        #expect(v.due(visible: [a], now: t + 5.5) == [a] && v.due(visible: [], now: t + 6) == nil)
        #expect(v.due(visible: [a, b], now: t + 7.4) == nil && v.due(visible: [a, b], now: t + 7.5) == [a, b])
    }
}
