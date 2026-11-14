import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// The fleet model (C2.4, C3.7, C1.6): when it reads the snapshot, what a purge leaves, a read that fails, and an older
/// gateway's fleet. It compiles against the public API only.
@MainActor @Suite struct FleetModelContractTests {
    func setup(_ fixture: String = "fleet-basic") -> (FakeGateway, FleetModel, TestClock) {
        let clock = TestClock(), fake = FakeGateway(fixture: fixture, now: { clock.now })
        return (fake, fleetModel(fake, clock), clock)
    }
    func reads(_ fake: FakeGateway) -> Int { fake.requests.filter { $0.path == "/v1/fleet" }.count }
    func revision(_ n: Int) -> String {
        String(decoding: Fixtures.data("fleet-full"), as: UTF8.self).replacingOccurrences(of: #""fleet_rev": 12"#, with: #""fleet_rev": \#(n)"#)
    }

    @Test func aViewThatOpensReadsTheSnapshot() async {
        let (fake, m, clock) = setup()
        #expect(m.isEmpty && !m.showing && m.clock(now: clock.now) == nil)
        await m.show(.fleet)
        #expect(reads(fake) == 1 && m.snapshot == fullFleet() && m.readAt == clock.now && m.line == nil && m.servesSessions)
        await m.show(.session(FleetIDs.ares))
        #expect(reads(fake) == 2 && m.isShown(.session(FleetIDs.ares)) && m.session(FleetIDs.ares)?.title == "ares-pipeline")
        m.hide(.fleet); m.hide(.session(FleetIDs.ares)); #expect(!m.showing && !m.isEmpty)
    }

    @Test func itReadsOnAFrameWithAnotherRevisionOnlyWhileShown() async {
        let (fake, m, clock) = setup()
        await m.frame(FleetFrame(fleetRev: 13, at: WireTime(date: clock.now)))
        #expect(reads(fake) == 0 && m.isEmpty)                       // not shown: nothing of the frame is kept
        await m.show(.fleet)
        await m.frame(FleetFrame(fleetRev: 12, at: WireTime(date: clock.now))); #expect(reads(fake) == 1)
        fake.setFleet(revision(13))
        await m.frame(FleetFrame(fleetRev: 13, at: WireTime(date: clock.now))); #expect(reads(fake) == 2 && m.snapshot?.fleetRev == 13)
    }

    /// Review Focus 2: a restart begins the count again, and a lower revision is no older snapshot.
    @Test func aLowerRevisionAfterARestartReadsAgain() async {
        let (fake, m, clock) = setup()
        await m.show(.fleet)
        fake.setFleet(revision(1))
        await m.frame(FleetFrame(fleetRev: 1, at: WireTime(date: clock.now)))
        #expect(reads(fake) == 2 && m.snapshot?.fleetRev == 1)
    }

    @Test func aQuietFleetIsReadEveryThirtySecondsAndAtTheFrontAndOnReconnection() async {
        let (fake, m, clock) = setup()
        await m.show(.fleet)
        clock.advance(29); await m.tick(now: clock.now); #expect(reads(fake) == 1 && m.ticks == 1)
        clock.advance(1); await m.tick(now: clock.now); #expect(reads(fake) == 2 && m.readAt == clock.now)
        clock.advance(29); await m.tick(now: clock.now); #expect(reads(fake) == 2)
        await m.cameToFront(); await m.reconnected(); #expect(reads(fake) == 4)
        // Review Focus 1: the device's clock set back ten minutes while the Fleet is open stops no read.
        clock.advance(-600); await m.tick(now: clock.now); #expect(reads(fake) == 5 && m.readAt == clock.now)
        clock.advance(29); await m.tick(now: clock.now); #expect(reads(fake) == 5)
        m.hide(.fleet)
        clock.advance(60); await m.tick(now: clock.now); await m.cameToFront(); await m.reconnected(); #expect(reads(fake) == 5)
    }

    @Test func aReadBegunBeforeAPurgeKeepsNothing() async throws {
        let clock = TestClock(), fake = FakeGateway(fixture: "fleet-basic", now: { clock.now })
        let held = Holding(fake, holding: "/v1/fleet", accepting: true), m = fleetModel(held, clock)
        let showing = Task { await m.show(.fleet) }
        try await held.arrived()
        let before = m.epoch; m.forget(); #expect(m.epoch == before + 1)
        held.release(); await showing.value
        #expect(m.snapshot == nil && m.isEmpty && m.showing)
    }

    /// Review Focus 2's second half (F14 of the whole-branch review): a read that fails leaves the snapshot's read time
    /// where the last good read put it, so that through an outage every value greys 90 s after that read, however many
    /// reads fail meanwhile.
    @Test func aReadThatFailsKeepsTheSnapshotAndItsReadTimeAndSaysWhy() async {
        let (fake, m, clock) = setup()
        await m.show(.fleet)
        let first = clock.now; #expect(m.readAt == first)
        fake.script("GET", "/v1/fleet", status: 503, json: #"{"error": {"code": "unavailable", "reason": "hera is restarting.", "args": {}, "retry_after_s": null}}"#)
        clock.advance(30); await m.refresh()
        #expect(m.line == "hera is restarting." && m.snapshot == fullFleet() && m.readAt == first)
        fake.fail(.lan, with: .notConnected, times: 1); fake.fail(.wg, with: .notConnected, times: 1)
        clock.advance(30); await m.refresh()
        #expect(m.line == "Offline" && m.snapshot == fullFleet() && m.readAt == first)
        #expect(m.clock(now: first + 90)?.old == false && m.clock(now: first + 91)?.old == true)
        clock.advance(31); #expect(m.clock(now: clock.now)?.old == true)
        await m.refresh(); #expect(m.line == nil && m.readAt == clock.now && m.clock(now: clock.now)?.old == false)
    }

    /// The clock and the reads apart (F2 of the whole-branch review): `clockMoved()` moves the ticks and reads nothing,
    /// where a read is due too; `readDue(now:)` reads what is due and moves no tick; `tick(now:)` is the two together.
    @Test func theClockMovesWithoutAReadAndAReadMovesNoClock() async {
        let (fake, m, clock) = setup()
        await m.show(.fleet)
        clock.advance(30); m.clockMoved(); m.clockMoved()
        #expect(m.ticks == 2 && reads(fake) == 1)
        await m.readDue(now: clock.now); #expect(m.ticks == 2 && reads(fake) == 2 && m.readAt == clock.now)
        clock.advance(30); await m.tick(now: clock.now); #expect(m.ticks == 3 && reads(fake) == 3)
    }

    /// Review Focus 5: C3.7 "An older gateway".
    @Test func anOlderGatewayShowsTheConductorsAlone() async {
        let (fake, m, _) = setup("stream-basic")
        await m.show(.fleet)
        #expect(!m.servesSessions && m.snapshot?.conductors.map(\.name) == ["director", "nix-steward"] && m.conductor("nix-steward")?.topic == "nix-config")
        // Ported from SideModelsContractTests' conductors, which went with the conductors' own model (Task 11b).
        #expect(await m.openChat(session: "0d1e2c3f-1793990000") == "chat:0d1e2c3f-1793990000" && m.line == nil)
        #expect(await m.openChat(session: nil) == nil && m.line == Lines.chatUnavailable)
        #expect(await m.openChat(session: "ffffffff-1790000000") == nil && m.line == "Chat with this session in the pane for now.")
        #expect(fake.requests.filter { $0.path == "/v1/chats" }.count == 2)
        // M32 (c) of the whole-branch review: a chat that opens takes the earlier refusal's line away.
        #expect(await m.openChat(session: "5e6f7a8b-1794003600") == "chat:5e6f7a8b-1794003600" && m.line == nil)
        #expect(fake.requests.filter { $0.path == "/v1/chats" }.count == 3)
    }

    @Test func itReadsNothingWhileItMayNot() async {
        let clock = TestClock(), fake = FakeGateway(fixture: "fleet-basic", now: { clock.now })
        let m = fleetModel(fake, clock, mayRead: { false })
        await m.show(.fleet); await m.refresh(); await m.cameToFront()
        #expect(fake.requests.isEmpty && m.isEmpty && m.showing)
    }

    // What the brief's tests leave open of the Produces block.

    /// `refresh()`: never two reads at once, and the calls that come while one is on its way get one more read after it.
    @Test func aReadAskedForMeanwhileFollowsTheOneOnItsWay() async throws {
        let clock = TestClock(), fake = FakeGateway(fixture: "fleet-basic", now: { clock.now })
        let held = Holding(fake, holding: "/v1/fleet", accepting: true), m = fleetModel(held, clock)
        let first = Task { await m.show(.fleet) }
        try await held.arrived()                                     // hera has served revision 12; its reply is on its way
        fake.setFleet(revision(13))
        let front = Task { await m.cameToFront() }                   // queued on the main actor ahead of the reply
        held.release()
        await m.refresh()                                            // reaches its wait before the reply can be taken
        await front.value; await first.value
        #expect(reads(fake) == 2 && m.snapshot?.fleetRev == 13 && held.listeners(to: "/v1/fleet").count == 2)
    }

    /// The read that follows one on its way is a read like any other: it does not begin while the model may not read.
    @Test func noReadFollowsOnceItMayNot() async throws {
        let clock = TestClock(), fake = FakeGateway(fixture: "fleet-basic", now: { clock.now }), gate = Gate()
        let held = Holding(fake, holding: "/v1/fleet", accepting: true), m = fleetModel(held, clock, mayRead: { gate.open })
        await m.show(.fleet); await m.tick(now: clock.now); #expect(fake.requests.isEmpty && m.ticks == 1)
        gate.open = true
        let ticking = Task { await m.tick(now: clock.now) }           // no read has begun, so there is none to wait 30 s after
        try await held.arrived()
        gate.open = false; held.release()
        await m.refresh(); await ticking.value
        #expect(reads(fake) == 1 && m.snapshot?.fleetRev == 12)
    }

    /// Two windows may show one screen: it stays shown until both have gone, and a view that goes twice takes no other's place.
    @Test func aScreenShownTwiceStaysShownUntilBothHaveGone() async {
        let (fake, m, _) = setup()
        await m.show(.fleet); await m.show(.fleet)
        m.hide(.fleet); #expect(m.isShown(.fleet) && m.showing)
        m.hide(.fleet); m.hide(.fleet); #expect(!m.isShown(.fleet) && !m.showing)
        await m.show(.topic("nix-config"))
        #expect(m.showing && m.isShown(.topic("nix-config")) && !m.isShown(.fleet) && !m.isShown(.steward("nix-config")))
        #expect(m.topic("nix-config")?.steward == "nix-steward" && m.topic("none") == nil && reads(fake) == 3)
        await m.show(.fleet); m.hide(.topic("nix-config")); #expect(m.isShown(.fleet))
        m.hide(.fleet); #expect(!m.showing)
    }

    /// `forget()` drops the line with the snapshot, and the next tick reads again without waiting out the 30 s.
    @Test func aPurgeDropsEverythingHeldAndTheNextTickReadsAgain() async {
        let (fake, m, clock) = setup()
        await m.show(.fleet)
        #expect(await m.openChat(session: nil) == nil && m.line == Lines.chatUnavailable)
        m.forget()
        #expect(m.isEmpty && m.readAt == nil && m.line == nil && m.clock(now: clock.now) == nil && m.session(FleetIDs.ares) == nil && m.showing)
        clock.advance(1); await m.tick(now: clock.now)
        #expect(reads(fake) == 2 && m.snapshot == fullFleet())
        #expect(m.clock(now: clock.now + 5) == FleetClock(at: fullFleet().at, readAt: clock.now, now: clock.now + 5))
    }
}

// MARK: The on-screen read (C3.7, CC-53)

extension FleetModelContractTests {
    func asks(_ fake: FakeGateway) -> [String] { fake.requests.filter { $0.path == "/v1/sessions" }.map(\.query) }

    @Test func theRowsOnScreenAreAskedForAndTheirLinesKept() async {
        let (fake, m, clock) = setup()
        await m.show(.fleet)
        m.rowsShown([FleetIDs.ares, FleetIDs.andoria], by: fleetViewA); await m.tick(now: clock.now)
        #expect(asks(fake) == ["ids=\(FleetIDs.ares),\(FleetIDs.andoria)"])
        #expect(m.reads[FleetIDs.andoria]?.doing == "workflow ledger-check 3/5 · 6m12s" && m.readsAt[FleetIDs.ares] == WireTime(date: clock.now))
        clock.advance(1); await m.tick(now: clock.now); #expect(asks(fake).count == 1)
        clock.advance(29); await m.tick(now: clock.now); #expect(asks(fake).count == 2)
        m.rowsShown([], by: fleetViewA); clock.advance(60); await m.tick(now: clock.now); #expect(asks(fake).count == 2)
        m.forget(); #expect(m.reads.isEmpty && m.readsAt.isEmpty && m.isEmpty)
    }

    /// Two Fleet views at once (the iPad's column and the Fleet's own window): each tells its own rows, they are asked for in
    /// one call, and one view's leaving drops its rows alone.
    @Test func twoViewsRowsAreAskedForTogetherAndOneViewsLeavingKeepsTheOthers() async {
        let (fake, m, clock) = setup()
        await m.show(.fleet); await m.show(.fleet)
        m.rowsShown([FleetIDs.ares, FleetIDs.andoria], by: fleetViewA)
        m.rowsShown([FleetIDs.andoria, FleetIDs.clio], by: fleetViewB)
        await m.tick(now: clock.now)
        #expect(asks(fake) == ["ids=\(FleetIDs.ares),\(FleetIDs.andoria),\(FleetIDs.clio)"])
        let first = WireTime(date: clock.now), ares = m.reads[FleetIDs.ares]
        m.rowsShown([], by: fleetViewA); m.hide(.fleet)                     // the first view goes; the second still shows
        clock.advance(30); await m.tick(now: clock.now)
        #expect(asks(fake).count == 2 && asks(fake)[1] == "ids=\(FleetIDs.andoria),\(FleetIDs.clio)" && m.reads[FleetIDs.clio] != nil)
        // M32 (b) of the whole-branch review: a reply replaces the lines of the sessions it serves and no others. The
        // row asked for earlier and absent from this ask keeps its line, with the time of the read that served it.
        #expect(ares?.said != nil && m.reads[FleetIDs.ares] == ares && m.readsAt[FleetIDs.ares] == first)
        #expect(m.readsAt[FleetIDs.andoria] == WireTime(date: clock.now) && m.reads.count == 3)
    }

    @Test func aPacedOrOlderGatewayChangesNothingShown() async {
        let (fake, m, clock) = setup()
        await m.show(.fleet); m.rowsShown([FleetIDs.ares], by: fleetViewA)
        fake.script("GET", "/v1/sessions", status: 429, json: #"{"error": {"code": "rate_limited", "reason": "Too many requests: wait 7 s.", "args": {"n": 7}, "retry_after_s": 7}}"#)
        await m.tick(now: clock.now); #expect(m.reads.isEmpty && m.line == nil)
        clock.advance(6); await m.tick(now: clock.now); #expect(asks(fake).count == 1)
        clock.advance(1); await m.tick(now: clock.now); #expect(asks(fake).count == 2 && m.reads[FleetIDs.ares] != nil)
        let (old, o, oclock) = setup("stream-basic")
        await o.show(.fleet); o.rowsShown(["0d1e2c3f-1793990000"], by: fleetViewA); await o.tick(now: oclock.now)
        #expect(asks(old).isEmpty)                                        // sessions is null: no on-screen read
        // A downgraded gateway. The clock stands 7 s after the snapshot's read and at the rows' last ask: the snapshot's
        // own 30 s read comes first, with the rows not yet due, so that the read the 404 brings is told from it.
        clock.advance(23); await m.tick(now: clock.now); #expect(asks(fake).count == 2)
        fake.script("GET", "/v1/sessions", status: 404, json: #"{"error": {"code": "not_found", "reason": "Item not found.", "args": {}, "retry_after_s": null}}"#)
        let before = reads(fake); clock.advance(7); await m.tick(now: clock.now)   // 30 s after the rows' last ask, 7 s after the snapshot's read
        #expect(asks(fake).count == 3 && reads(fake) == before + 1 && m.line == nil)
    }

    @Test func aLineReadBeforeAPurgeIsNotKept() async throws {
        let clock = TestClock(), fake = FakeGateway(fixture: "fleet-basic", now: { clock.now })
        let held = Holding(fake, holding: "/v1/sessions", accepting: true), m = fleetModel(held, clock)
        await m.show(.fleet); m.rowsShown([FleetIDs.ares], by: fleetViewA)
        let asking = Task { await m.tick(now: clock.now) }
        try await held.arrived(); m.forget(); held.release(); await asking.value
        #expect(m.reads.isEmpty && m.isEmpty)
    }

    // What the brief's tests leave open of the Produces block.

    /// The rows are asked for only while the Fleet itself is shown and the model may read, and a tick that asks for none
    /// starts no pace: they are asked for at the first tick after both hold.
    @Test func noRowIsAskedForWhileTheFleetIsNotShownOrTheModelMayNotRead() async {
        let clock = TestClock(), fake = FakeGateway(fixture: "fleet-basic", now: { clock.now }), gate = Gate()
        gate.open = true
        let m = fleetModel(fake, clock, mayRead: { gate.open })
        await m.show(.session(FleetIDs.ares)); m.rowsShown([FleetIDs.ares], by: fleetViewA)
        await m.tick(now: clock.now); #expect(asks(fake).isEmpty && m.servesSessions)   // a detail alone is no Fleet
        await m.show(.fleet); gate.open = false
        clock.advance(1); await m.tick(now: clock.now); #expect(asks(fake).isEmpty)
        gate.open = true
        clock.advance(1); await m.tick(now: clock.now); #expect(asks(fake) == ["ids=\(FleetIDs.ares)"])
    }

    /// Any failure but a 429 and a 404 `not_found` leaves the lines, and the model's own line, as they were. So does a 404
    /// that says something else, a 429 that names no wait, and a call that gets no answer.
    ///
    /// T16 of the whole-branch review, ruled: an ask that got no answer, a 5xx or a 429 with no wait is made again 10 s
    /// later while the rows stay on screen; any other refusal, and a reply that cannot be read, waits the 30 s.
    @Test func anyOtherFailureLeavesTheLinesAsTheyWereAndAnAskNotServedIsMadeAgainInTenSeconds() async {
        let refused: [(status: Int, code: String, again: TimeInterval)] = [
            (503, "unavailable", 10), (500, "internal", 10), (429, "rate_limited", 10), (404, "session_not_listed", 30), (400, "malformed", 30),
        ]
        // The last two: a call that gets no answer, and a 200 that is no on-screen read.
        for index in 0..<(refused.count + 2) {
            let (fake, m, clock) = setup()
            await m.show(.fleet); m.rowsShown([FleetIDs.ares], by: fleetViewA); await m.tick(now: clock.now)
            let lines = m.reads, times = m.readsAt; #expect(lines[FleetIDs.ares]?.said != nil)
            let again: TimeInterval
            var seen = 2                                             // the asks the fake has seen once the failing one is made
            if index < refused.count {
                let (status, code, wait) = refused[index]
                fake.script("GET", "/v1/sessions", status: status, json: #"{"error": {"code": "\#(code)", "reason": "Refused.", "args": {}, "retry_after_s": null}}"#)
                again = wait
            } else if index == refused.count {
                fake.fail(.lan, with: .notConnected, times: 1); fake.fail(.wg, with: .notConnected, times: 1)
                again = 10
                seen = 1                                             // it never reaches the gateway
            } else {
                fake.script("GET", "/v1/sessions", status: 200, json: #"{"sessions": "none"}"#)
                again = 30
            }
            m.rowsShown([FleetIDs.ares, FleetIDs.andoria], by: fleetViewA)
            let snapshots = reads(fake)
            clock.advance(2); await m.tick(now: clock.now)          // the ask that fails, which brings no read of the snapshot
            #expect(asks(fake).count == seen && reads(fake) == snapshots && m.reads == lines && m.readsAt == times && m.line == nil, "\(index)")
            clock.advance(again - 1); await m.tick(now: clock.now)  // the same rows, a second before they are due again
            #expect(asks(fake).count == seen && m.reads == lines && m.readsAt == times && m.line == nil, "\(index)")
            clock.advance(1); await m.tick(now: clock.now)
            #expect(asks(fake).count == seen + 1 && m.reads[FleetIDs.andoria]?.doing != nil && m.readsAt[FleetIDs.ares] == WireTime(date: clock.now), "\(index)")
            clock.advance(29); await m.tick(now: clock.now); #expect(asks(fake).count == seen + 1, "\(index)")   // served: the 30 s again
            clock.advance(1); await m.tick(now: clock.now); #expect(asks(fake).count == seen + 2 && m.line == nil, "\(index)")
        }
    }

    /// G3 of the fix wave's re-review, ruled as R3: the 10 s after an ask that got no answer count from when it failed,
    /// by the device's clock then. An ask lost to its timeouts, 8 s on the LAN and 15 s on WireGuard, fails 23 s after
    /// it began: the rows are asked for again 10 s after that, not at the next tick and not at the ask's own 30 s.
    @Test func theTenSecondsAfterAnAskThatGotNoAnswerCountFromWhenItFailed() async throws {
        let clock = TestClock(), fake = FakeGateway(fixture: "fleet-basic", now: { clock.now })
        let held = Holding(fake, holding: "/v1/sessions"), m = fleetModel(held, clock)
        await m.show(.fleet); m.rowsShown([FleetIDs.ares], by: fleetViewA)
        let asking = Task { await m.tick(now: clock.now) }
        try await held.arrived()
        clock.advance(23); fake.fail(.wg, with: .notConnected, times: 1); held.release(failing: .notConnected); await asking.value
        #expect(held.listeners(to: "/v1/sessions") == [.lan, .wg] && asks(fake).isEmpty && m.reads.isEmpty)
        clock.advance(1); await m.tick(now: clock.now); #expect(asks(fake).isEmpty, "asked again a second after the failure")
        clock.advance(8); await m.tick(now: clock.now); #expect(asks(fake).isEmpty, "asked again at the lost ask's 30 s")
        clock.advance(1); await m.tick(now: clock.now); #expect(asks(fake).count == 1 && m.reads[FleetIDs.ares]?.said != nil)
    }

    /// M26 of the whole-branch review: a read of the snapshot that changes a row on screen, its word here, has the rows
    /// asked for again at the 2 s pace, so that the row's doing line does not outlive its word by up to 30 s. A read
    /// that changes only a row's ages, or a row that is not on screen, asks for nothing before the 30 s.
    @Test func aSnapshotThatChangesARowOnScreenAsksForTheRowsAgain() async {
        let (fake, m, clock) = setup()
        await m.show(.fleet); m.rowsShown([FleetIDs.andoria], by: fleetViewA); await m.tick(now: clock.now)
        #expect(asks(fake).count == 1 && m.reads[FleetIDs.andoria]?.doing != nil)
        let json = String(decoding: Fixtures.data("fleet-full"), as: UTF8.self)
        // Only ages, and the revision: nothing to ask for.
        fake.setFleet(fleetJSON(movedBy: 3).replacingOccurrences(of: #""fleet_rev": 12"#, with: #""fleet_rev": 13"#))
        clock.advance(3); await m.frame(FleetFrame(fleetRev: 13, at: WireTime(date: clock.now))); await m.tick(now: clock.now)
        #expect(m.snapshot?.fleetRev == 13 && asks(fake).count == 1)
        // ares-pipeline and the steward's session change, neither on screen.
        fake.setFleet(json.replacingOccurrences(of: #""status": "needs_you", "reason": {"code": "waiting_on_you", "text": "1 waiting on you"}"#,
            with: #""status": "working", "reason": {"code": "turn_running", "text": "turn running"}"#))
        clock.advance(3); await m.refresh(); await m.tick(now: clock.now)
        #expect(m.session(FleetIDs.ares)?.status == .working && asks(fake).count == 1)
        // andoria's own row goes idle: asked for at the tick, 6 s after the last ask.
        let idle = json.replacingOccurrences(of: #""status": "working", "reason": {"code": "background_workflow", "text": "background workflow running"}"#,
            with: #""status": "idle", "reason": {"code": "at_prompt", "text": "at its prompt"}"#)
        #expect(idle != json)
        fake.setFleet(idle); await m.refresh()
        #expect(m.session(FleetIDs.andoria)?.status == .idle && asks(fake).count == 1)
        await m.tick(now: clock.now); #expect(asks(fake).count == 2)
        // A change that comes within 2 s of an ask waits for the pace, and is asked for once.
        fake.setFleet(json); clock.advance(1); await m.refresh(); await m.tick(now: clock.now); #expect(asks(fake).count == 2)
        clock.advance(1); await m.tick(now: clock.now); #expect(asks(fake).count == 3)
        clock.advance(29); await m.tick(now: clock.now); #expect(asks(fake).count == 3)
        clock.advance(1); await m.tick(now: clock.now); #expect(asks(fake).count == 4)
    }

    /// R11 of the fix wave's residual round, from the gateway's review of its on-screen read: a Fleet row takes its
    /// doing line from the on-screen read alone, and never from a session's detail the model holds. The detail's
    /// `doing` is the doing line whatever its kind (C3.7, C11.9), a watcher's among them, which the on-screen read
    /// leaves out: the steward's session, at its doorbell, reads what it said on its row while its detail, held beside
    /// it, says `watcher armed`. And a row the on-screen read has not served yet shows no line, whatever a detail holds.
    @Test func aFleetRowTakesItsDoingLineFromTheOnScreenReadAloneAndNeverFromADetail() async throws {
        let (fake, m, clock) = setup()
        func row(_ id: String) throws -> FleetRow {
            let session = try #require(m.session(id))
            return try #require(m.fleetRow(of: session, now: clock.now, timeZone: losAngeles))
        }
        await m.show(.fleet); await m.show(.session(FleetIDs.steward)); await m.show(.session(FleetIDs.andoria))
        #expect(m.sessionDetails[FleetIDs.steward]?.doing == "watcher armed" && m.sessionDetails[FleetIDs.andoria]?.doing != nil)
        #expect(asks(fake).isEmpty && m.reads.isEmpty)
        #expect(try row(FleetIDs.steward).last == nil && row(FleetIDs.andoria).last == nil, "a detail's line came onto a row")
        m.rowsShown([FleetIDs.steward, FleetIDs.andoria], by: fleetViewA); await m.tick(now: clock.now)
        let said = #"said 14:11 "Asked nix-4 on +nix-config; waiting for the answer.""#
        #expect(m.reads[FleetIDs.steward]?.doing == nil && m.sessionDetails[FleetIDs.steward]?.doing == "watcher armed")
        #expect(try row(FleetIDs.steward).last == said && row(FleetIDs.andoria).last == "doing: workflow ledger-check 3/5 · 6m12s")
        // The details are read again at their 30 s, the rows with them: the row still reads the on-screen read's line.
        clock.advance(30); await m.tick(now: clock.now)
        #expect(fake.requests.filter { $0.path == "/v1/sessions/\(FleetIDs.steward)" }.count == 2 && asks(fake).count == 2)
        #expect(try row(FleetIDs.steward).last == said && !row(FleetIDs.steward).accessibilityLabel.contains("doing:"))
        // The row is the snapshot's row under the snapshot's clock: without one there is none.
        let session = try #require(m.session(FleetIDs.steward))
        m.forget(); #expect(m.fleetRow(of: session, now: clock.now, timeZone: losAngeles) == nil)
    }

    /// F3 of the whole-branch review: while the asks for the rows fail and the snapshot is still read, the lines the model
    /// keeps (as the test above pins) are drawn grey once their read is more than 90 s behind the snapshot, a doing line
    /// and a said line alike, and not before. The fake's fleet follows its clock here (M5, M23), so each 30 s read
    /// brings a snapshot stamped then, with nothing of it older than it was.
    @Test func linesHeldWhileTheirAsksFailGreyOnceTheirReadIsNinetySecondsBehindTheSnapshot() async throws {
        let (fake, m, clock) = setup()
        fake.fleetFollowsClock()
        await m.show(.fleet); m.rowsShown([FleetIDs.ares, FleetIDs.andoria], by: fleetViewA); await m.tick(now: clock.now)
        let lines = m.reads, served = WireTime(date: clock.now)
        func row(_ id: String) throws -> FleetRow {
            let session = try #require(m.session(id)), c = try #require(m.clock(now: clock.now))
            return FleetRow.make(session: session, host: m.snapshot?.hosts?.first { $0.host == session.host }, read: m.reads[id],
                                 readAt: m.readsAt[id], clock: c, timeZone: losAngeles)
        }
        #expect(try row(FleetIDs.andoria).last == "doing: workflow ledger-check 3/5 · 6m12s" && !row(FleetIDs.andoria).lastGrey)
        #expect(try row(FleetIDs.ares).last?.hasPrefix("said ") == true && !row(FleetIDs.ares).lastGrey)
        for step in 1...4 {
            fake.script("GET", "/v1/sessions", status: 503, json: #"{"error": {"code": "unavailable", "reason": "hera is restarting.", "args": {}, "retry_after_s": null}}"#)
            clock.advance(30); await m.tick(now: clock.now)
            #expect(asks(fake).count == step + 1 && m.snapshot?.at == WireTime(date: clock.now) && m.clock(now: clock.now)?.old == false)
            #expect(m.reads == lines && m.readsAt[FleetIDs.ares] == served && m.readsAt[FleetIDs.andoria] == served && m.line == nil)
            let grey = step * 30 > 90
            #expect(try row(FleetIDs.andoria).lastGrey == grey && row(FleetIDs.ares).lastGrey == grey, "\(step * 30) s")
            #expect(try !row(FleetIDs.andoria).grey && !row(FleetIDs.ares).grey, "\(step * 30) s")
        }
        // The ask that is served brings the lines back as fresh.
        clock.advance(30); await m.tick(now: clock.now)
        #expect(try m.readsAt[FleetIDs.ares] == WireTime(date: clock.now) && !row(FleetIDs.andoria).lastGrey && !row(FleetIDs.ares).lastGrey)
    }

    /// The views' rows are asked for in the order the views first told theirs, each id once, the first 50 of them; a view
    /// that tells again keeps its place, and one that told none and tells again comes last.
    @Test func theViewsRowsKeepTheirViewsOrderAndTheFirstFiftyAreAsked() async {
        let (fake, m, clock) = setup()
        await m.show(.fleet)
        m.rowsShown([FleetIDs.ares], by: fleetViewA); m.rowsShown([FleetIDs.clio, FleetIDs.ares], by: fleetViewB)
        m.rowsShown([FleetIDs.andoria, FleetIDs.andoria], by: fleetViewA)
        await m.tick(now: clock.now); #expect(asks(fake) == ["ids=\(FleetIDs.andoria),\(FleetIDs.clio),\(FleetIDs.ares)"])
        m.rowsShown([], by: fleetViewA); m.rowsShown([FleetIDs.positron], by: fleetViewA)
        clock.advance(2); await m.tick(now: clock.now)
        #expect(asks(fake).last == "ids=\(FleetIDs.clio),\(FleetIDs.ares),\(FleetIDs.positron)")
        let many = (0..<60).map { String(format: "%08x-1794000000", $0) }
        m.rowsShown(many, by: fleetViewB); clock.advance(2); await m.tick(now: clock.now)
        #expect(asks(fake).last == "ids=" + many.prefix(50).joined(separator: ",") && m.line == nil)
    }

    /// There are never two asks at once: a tick while one is on its way asks nothing and starts no pace, so the rows that
    /// came meanwhile are asked for at the next tick after it.
    @Test func noAskBeginsWhileOneIsOnItsWay() async throws {
        let clock = TestClock(), fake = FakeGateway(fixture: "fleet-basic", now: { clock.now })
        let held = Holding(fake, holding: "/v1/sessions", accepting: true), m = fleetModel(held, clock)
        await m.show(.fleet); m.rowsShown([FleetIDs.ares], by: fleetViewA)
        let first = Task { await m.tick(now: clock.now) }
        try await held.arrived()
        m.rowsShown([FleetIDs.ares, FleetIDs.andoria], by: fleetViewA)
        clock.advance(2); await m.tick(now: clock.now); #expect(asks(fake).count == 1)
        held.release(); await first.value; #expect(m.reads[FleetIDs.ares] != nil && m.reads[FleetIDs.andoria] == nil)
        await m.tick(now: clock.now); #expect(asks(fake).count == 2 && m.reads[FleetIDs.andoria] != nil)
    }

    /// `forget()` resets the pace and keeps the views' rows, which are still on screen: they are asked for again as soon
    /// as the snapshot is back, without the 30 s. A 429 that comes back after it holds nothing either.
    @Test func aPurgeResetsThePaceAndKeepsTheViewsRows() async throws {
        let clock = TestClock(), fake = FakeGateway(fixture: "fleet-basic", now: { clock.now })
        let held = Holding(fake, holding: "/v1/sessions", accepting: true), m = fleetModel(held, clock)
        await m.show(.fleet); m.rowsShown([FleetIDs.ares], by: fleetViewA)
        fake.script("GET", "/v1/sessions", status: 429, json: #"{"error": {"code": "rate_limited", "reason": "Too many requests: wait 7 s.", "args": {"n": 7}, "retry_after_s": 7}}"#)
        let asking = Task { await m.tick(now: clock.now) }
        try await held.arrived(); m.forget(); held.release(); await asking.value
        clock.advance(1); await m.tick(now: clock.now)                // reads the snapshot, then asks for the rows
        #expect(asks(fake).count == 2 && m.reads[FleetIDs.ares] != nil && !m.isEmpty)
        m.forget(); #expect(m.isEmpty)
        clock.advance(1); await m.tick(now: clock.now); #expect(asks(fake).count == 3 && m.reads[FleetIDs.ares] != nil)
    }
}

/// Whether a model under test may read, which a test changes as it goes.
@MainActor private final class Gate {
    var open = false
}
