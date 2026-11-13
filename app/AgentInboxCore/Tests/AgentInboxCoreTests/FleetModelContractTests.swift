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

    @Test func aReadThatFailsKeepsTheSnapshotAndSaysWhy() async {
        let (fake, m, _) = setup()
        await m.show(.fleet)
        fake.script("GET", "/v1/fleet", status: 503, json: #"{"error": {"code": "unavailable", "reason": "hera is restarting.", "args": {}, "retry_after_s": null}}"#)
        await m.refresh(); #expect(m.line == "hera is restarting." && m.snapshot == fullFleet())
        fake.fail(.lan, with: .notConnected, times: 1); fake.fail(.wg, with: .notConnected, times: 1)
        await m.refresh(); #expect(m.line == "Offline" && m.snapshot == fullFleet())
        await m.refresh(); #expect(m.line == nil)
    }

    /// Review Focus 5: C3.7 "An older gateway".
    @Test func anOlderGatewayShowsTheConductorsAlone() async {
        let (fake, m, _) = setup("stream-basic")
        await m.show(.fleet)
        #expect(!m.servesSessions && m.snapshot?.conductors.map(\.name) == ["director", "nix-steward"] && m.conductor("nix-steward")?.topic == "nix-config")
        // Ported from SideModelsContractTests' conductors, which Task 11b removes with ConductorsModel.
        #expect(await m.openChat(session: "0d1e2c3f-1793990000") == "chat:0d1e2c3f-1793990000" && m.line == nil)
        #expect(await m.openChat(session: nil) == nil && m.line == Lines.chatUnavailable)
        #expect(await m.openChat(session: "ffffffff-1790000000") == nil && m.line == "Chat with this session in the pane for now.")
        #expect(fake.requests.filter { $0.path == "/v1/chats" }.count == 2)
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

/// Whether a model under test may read, which a test changes as it goes.
@MainActor private final class Gate {
    var open = false
}
