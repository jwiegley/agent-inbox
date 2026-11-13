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
