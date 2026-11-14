import Foundation
import Synchronization
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// A session's and a steward's detail in the fleet model (C3.7, C1.6): each is read when its view opens, every 30 s while
/// it is shown and when a snapshot read changes the session's row; DIGEST.md only on John's word; a read that fails says
/// why and keeps what was shown; a 429 waits; an older gateway's 404 `not_found` reads the snapshot again and says
/// nothing; and a purge drops them all. It compiles against the public API only.
@MainActor @Suite struct FleetDetailContractTests {
    func setup(_ fixture: String = "fleet-basic") -> (FakeGateway, FleetModel, TestClock) {
        let clock = TestClock(), fake = FakeGateway(fixture: fixture, now: { clock.now })
        return (fake, fleetModel(fake, clock), clock)
    }
    func count(_ fake: FakeGateway, _ path: String) -> Int { fake.requests.filter { $0.path == path }.count }
    let aresPath = "/v1/sessions/0a1b2c3d-1794000000", stewardPath = "/v1/stewards/nix-steward"
    func refusal(_ code: String, _ reason: String, retry: Int? = nil) -> String {
        #"{"error": {"code": "\#(code)", "reason": "\#(reason)", "args": {}, "retry_after_s": \#(retry.map(String.init) ?? "null")}}"#
    }

    @Test func aSessionsDetailIsReadWhenShownAndEveryThirtySeconds() async {
        let (fake, m, clock) = setup()
        await m.show(.session(FleetIDs.ares))
        #expect(count(fake, aresPath) == 1 && m.sessionDetails[FleetIDs.ares]?.lastResponse?.isMarkdown == true)
        #expect(m.detailLines.isEmpty && !m.lastResponseIsGrey(FleetIDs.ares, now: clock.now))
        clock.advance(29); await m.tick(now: clock.now); #expect(count(fake, aresPath) == 1)
        clock.advance(1); await m.tick(now: clock.now); #expect(count(fake, aresPath) == 2)
        m.hide(.session(FleetIDs.ares)); clock.advance(60); await m.tick(now: clock.now); #expect(count(fake, aresPath) == 2)
    }

    @Test func aRowThatChangesReadsItsDetailAgainAndItsTimesAloneDoNot() async {
        let (fake, m, clock) = setup()
        await m.show(.session(FleetIDs.ares))
        let json = String(decoding: Fixtures.data("fleet-full"), as: UTF8.self)
        fake.setFleet(json.replacingOccurrences(of: #""last_activity_at": "2026-11-07T22:08:10.000Z""#, with: #""last_activity_at": "2026-11-07T22:19:59.000Z""#))
        await m.refresh(); #expect(count(fake, aresPath) == 1)
        // Both rows that wait on John change, ares-pipeline's among them.
        fake.setFleet(json.replacingOccurrences(of: #""status": "needs_you", "reason": {"code": "waiting_on_you", "text": "1 waiting on you"}"#,
            with: #""status": "working", "reason": {"code": "turn_running", "text": "turn running"}"#))
        await m.frame(FleetFrame(fleetRev: 13, at: WireTime(date: clock.now)))
        #expect(m.session(FleetIDs.ares)?.status == .working && count(fake, aresPath) == 2)
    }

    /// Review Focus 5.
    @Test func aSessionNoLongerListedSaysSoAndKeepsWhatItShowed() async {
        let (fake, m, clock) = setup()
        await m.show(.session(FleetIDs.ares)); let shown = m.sessionDetails[FleetIDs.ares]
        fake.script("GET", aresPath, status: 404, json: refusal("session_not_listed", "Session not listed."))
        clock.advance(30); await m.tick(now: clock.now)
        #expect(m.detailLines[.session(FleetIDs.ares)] == "Session not listed." && m.sessionDetails[FleetIDs.ares] == shown)
        clock.advance(30); await m.tick(now: clock.now); #expect(m.detailLines[.session(FleetIDs.ares)] == nil)
    }

    /// Review Focus 5: a gateway before the dashboard answers the reads 404 `not_found`, which is no line to show.
    @Test func anOlderGatewaysNotFoundReadsTheSnapshotAgainAndSaysNothing() async {
        let (old, m, _) = setup("stream-basic")
        await m.show(.session(FleetIDs.ares)); await m.show(.steward("nix-steward"))
        #expect(count(old, aresPath) == 0 && count(old, stewardPath) == 0)      // sessions is null: no detail is asked for
        let before = count(old, "/v1/fleet")
        await m.loadSession(FleetIDs.ares); await m.loadSteward("nix-steward")
        #expect(m.detailLines.isEmpty && m.sessionDetails.isEmpty && count(old, "/v1/fleet") == before + 2)
    }

    @Test func aPacedDetailWaitsAndKeepsWhatItHad() async {
        let (fake, m, clock) = setup()
        await m.show(.session(FleetIDs.ares)); let shown = m.sessionDetails[FleetIDs.ares]
        fake.script("GET", aresPath, status: 429, json: refusal("rate_limited", "Too many requests: wait 40 s.", retry: 40))
        clock.advance(30); await m.tick(now: clock.now)
        #expect(m.detailLines.isEmpty && m.sessionDetails[FleetIDs.ares] == shown && count(fake, aresPath) == 2)
        clock.advance(39); await m.tick(now: clock.now); #expect(count(fake, aresPath) == 2)
        clock.advance(1); await m.tick(now: clock.now); #expect(count(fake, aresPath) == 3)
    }

    @Test func aStewardsDetailIsReadWhenShownAndItsDigestOnlyOnJohnsWord() async {
        let (fake, m, clock) = setup()
        await m.show(.steward("nix-steward"))
        #expect(m.stewardDetails["nix-steward"]?.decisions.map(\.decision) == ["D-7", "D-6"] && m.digests.isEmpty)
        clock.advance(30); await m.tick(now: clock.now)
        #expect(fake.requests.filter { $0.path == stewardPath }.map(\.query) == ["", ""])
        await m.readDigest("nix-steward")
        #expect(m.digests["nix-steward"] == .text(StewardDigest(text: "# Digest\n\n- nix-4 is open: pin or float.\n- Two workers idle.",
            at: WireTime(string: "2026-11-07T22:00:00.000Z")!, truncated: false)))
        #expect(fake.requests.last?.query == "digest=1")
        fake.script("GET", stewardPath, status: 200, json: #"{"conductor": {"name": "nix-steward", "role": "steward", "session_id": null, "title": null, "host": null, "topic": "nix-config", "text_version": 1, "text_ok": true, "answers_enabled": true, "running": false, "chat_id": null, "steward": null}, "members": [], "decisions": [], "digest": null}"#)
        await m.readDigest("nix-steward"); #expect(m.digests["nix-steward"] == .absent)
        fake.script("GET", stewardPath, status: 404, json: refusal("not_a_steward", "No such steward."))
        await m.readDigest("nix-steward")
        #expect(m.digests["nix-steward"] == .failed("No such steward.") && m.detailLines.isEmpty)
    }

    @Test func aDetailBegunBeforeAPurgeKeepsNothingAndALastResponseGreysAfterThreeMinutes() async throws {
        let clock = TestClock(), fake = FakeGateway(fixture: "fleet-basic", now: { clock.now })
        let held = Holding(fake, holding: aresPath, accepting: true), m = fleetModel(held, clock)
        let showing = Task { await m.show(.session(FleetIDs.ares)) }
        try await held.arrived(); m.forget(); held.release(); await showing.value
        #expect(m.sessionDetails.isEmpty && m.isEmpty)
        let (_, n, nclock) = setup()
        await n.show(.session(FleetIDs.clio))                                   // its host is unreachable: as_of is the last listing's
        #expect(n.lastResponseIsGrey(FleetIDs.clio, now: nclock.now) && n.sessionDetails[FleetIDs.clio]?.session.status == .unreachable)
    }
}

// MARK: What the brief's tests leave open of the Produces block

extension FleetDetailContractTests {
    /// C3.7's example with both rows that wait on John at work instead, ares-pipeline's among them.
    var atWork: String {
        String(decoding: Fixtures.data("fleet-full"), as: UTF8.self).replacingOccurrences(
            of: #""status": "needs_you", "reason": {"code": "waiting_on_you", "text": "1 waiting on you"}"#,
            with: #""status": "working", "reason": {"code": "turn_running", "text": "turn running"}"#)
    }

    /// A read that fails says why on its own detail's line, hera's reason as it stands or the offline line, keeps what was
    /// shown and leaves the Fleet's own line alone; the read that works takes the line away.
    @Test func aDetailThatCannotBeReadSaysWhyOnItsOwnLine() async {
        let (fake, m, clock) = setup()
        await m.show(.session(FleetIDs.ares)); await m.show(.steward("nix-steward"))
        let session = m.sessionDetails[FleetIDs.ares], steward = m.stewardDetails["nix-steward"]
        #expect(session != nil && steward?.members.map(\.name) == ["nix-1", "ares-1"] && steward?.digest == nil)
        fake.script("GET", aresPath, status: 503, json: refusal("unavailable", "hera is restarting."))
        fake.script("GET", stewardPath, status: 404, json: refusal("not_a_steward", "No such steward."))
        clock.advance(30); await m.tick(now: clock.now)
        #expect(m.detailLines == [.session(FleetIDs.ares): "hera is restarting.", .steward("nix-steward"): "No such steward."])
        #expect(m.sessionDetails[FleetIDs.ares] == session && m.stewardDetails["nix-steward"] == steward && m.line == nil)
        fake.fail(.lan, with: .notConnected, times: 1); fake.fail(.wg, with: .notConnected, times: 1)
        await m.loadSession(FleetIDs.ares)
        #expect(m.detailLines[.session(FleetIDs.ares)] == "Offline" && m.sessionDetails[FleetIDs.ares] == session && m.line == nil)
        await m.loadSession(FleetIDs.ares); await m.loadSteward("nix-steward")
        #expect(m.detailLines.isEmpty && m.stewardDetails["nix-steward"] == steward)
    }

    /// A 429's wait holds every load of its own detail, whoever asks for it, and no other detail's. The line says why the
    /// last read failed, and a 429 has no line: one that stood goes. A 429 that names no wait holds nothing, and a device
    /// clock set back ends a wait and stops no load.
    @Test func aPacedDetailsWaitHoldsItsOwnLoadsAlone() async {
        let (fake, m, clock) = setup()
        await m.show(.session(FleetIDs.ares)); await m.show(.steward("nix-steward")); let shown = m.sessionDetails[FleetIDs.ares]
        fake.script("GET", aresPath, status: 404, json: refusal("session_not_listed", "Session not listed."))
        await m.loadSession(FleetIDs.ares); #expect(m.detailLines[.session(FleetIDs.ares)] == "Session not listed.")
        fake.script("GET", aresPath, status: 429, json: refusal("rate_limited", "Too many requests: wait 40 s.", retry: 40))
        await m.loadSession(FleetIDs.ares)
        #expect(count(fake, aresPath) == 3 && m.detailLines.isEmpty && m.sessionDetails[FleetIDs.ares] == shown)
        fake.setFleet(atWork)
        await m.loadSession(FleetIDs.ares); await m.show(.session(FleetIDs.ares)); m.hide(.session(FleetIDs.ares))
        #expect(count(fake, aresPath) == 3 && m.session(FleetIDs.ares)?.status == .working)   // its view's opening and its row's change wait too
        await m.loadSteward("nix-steward"); #expect(count(fake, stewardPath) == 2)
        clock.advance(-600); await m.tick(now: clock.now)
        #expect(count(fake, aresPath) == 4 && count(fake, stewardPath) == 3 && m.sessionDetails[FleetIDs.ares]?.session.status == .working)
        fake.script("GET", aresPath, status: 429, json: refusal("rate_limited", "Too many requests."))
        await m.loadSession(FleetIDs.ares); await m.loadSession(FleetIDs.ares)
        #expect(count(fake, aresPath) == 6 && m.detailLines.isEmpty)
    }

    /// No detail and no digest is read while the model may not read; and once it may, the first tick reads the snapshot and
    /// then the detail that is shown, with no 30 s to wait. The Fleet and a topic have no detail to read.
    @Test func noDetailIsReadWhileTheModelMayNot() async {
        let clock = TestClock(), fake = FakeGateway(fixture: "fleet-basic", now: { clock.now }), may = MayRead()
        let m = fleetModel(fake, clock, mayRead: { may.read })
        await m.show(.session(FleetIDs.ares))
        await m.loadSession(FleetIDs.ares); await m.loadSteward("nix-steward"); await m.readDigest("nix-steward")
        await m.tick(now: clock.now)
        #expect(fake.requests.isEmpty && m.isEmpty && m.digests.isEmpty)
        may.read = true
        await m.show(.fleet); await m.show(.topic("nix-config"))
        #expect(fake.requests.allSatisfy { $0.path == "/v1/fleet" } && m.sessionDetails.isEmpty)
        await m.tick(now: clock.now)
        #expect(count(fake, aresPath) == 1 && m.sessionDetails[FleetIDs.ares] != nil && m.stewardDetails.isEmpty)
    }

    /// A purge drops the details, the digests and the lines, a 429's wait with them, and the views stay shown: the next tick
    /// reads the snapshot and their details again without the 30 s. A digest comes back only on John's word.
    @Test func aPurgeDropsTheDetailsTheDigestsAndTheLinesAndTheNextTickReadsAgain() async {
        let (fake, m, clock) = setup()
        await m.show(.session(FleetIDs.ares)); await m.show(.steward("nix-steward")); await m.readDigest("nix-steward")
        fake.script("GET", aresPath, status: 404, json: refusal("session_not_listed", "Session not listed."))
        await m.loadSession(FleetIDs.ares)
        fake.script("GET", stewardPath, status: 429, json: refusal("rate_limited", "Too many requests: wait 40 s.", retry: 40))
        await m.loadSteward("nix-steward")
        #expect(!m.sessionDetails.isEmpty && !m.stewardDetails.isEmpty && !m.digests.isEmpty && !m.detailLines.isEmpty)
        m.forget()
        #expect(m.isEmpty && m.sessionDetails.isEmpty && m.stewardDetails.isEmpty && m.digests.isEmpty && m.detailLines.isEmpty)
        clock.advance(1); await m.tick(now: clock.now)
        #expect(count(fake, aresPath) == 3 && m.sessionDetails[FleetIDs.ares] != nil && m.stewardDetails["nix-steward"] != nil)
        #expect(m.digests.isEmpty && m.detailLines.isEmpty && m.isShown(.steward("nix-steward")))
    }

    /// Whatever is held of a detail, the model is not empty: a session's detail, a steward's, a digest or a line alone.
    @Test func anythingHeldOfADetailIsNotEmpty() async {
        let holds: [@MainActor (FleetModel) async -> Void] = [
            { await $0.loadSession(FleetIDs.ares) }, { await $0.loadSteward("nix-steward") }, { await $0.readDigest("nix-steward") },
            { await $0.loadSession("ffffffff-1790000000") },
        ]
        for hold in holds {
            let (_, m, _) = setup()
            await hold(m)
            #expect(!m.isEmpty && m.snapshot == nil)
            #expect(m.sessionDetails.count + m.stewardDetails.count + m.digests.count + m.detailLines.count == 1)
            m.forget(); #expect(m.isEmpty)
        }
    }

    /// There are never two loads of one detail at once: a load asked for while one is on its way begins none. A row that
    /// changes while its detail is on its way is read once more after it, since what is on its way may be the row as it was.
    @Test func noLoadBeginsWhileOneIsOnItsWayAndARowChangedMeanwhileIsReadOnceMore() async throws {
        let clock = TestClock(), fake = FakeGateway(fixture: "fleet-basic", now: { clock.now })
        let held = Holding(fake, holding: aresPath, after: 1, accepting: true), m = fleetModel(held, clock)
        await m.show(.session(FleetIDs.ares))                                   // the first load goes through
        let loading = Task { await m.loadSession(FleetIDs.ares) }               // the second is held, hera's reply in hand
        try await held.arrived()
        await m.loadSession(FleetIDs.ares); clock.advance(30); await m.tick(now: clock.now)
        #expect(count(fake, aresPath) == 2)
        fake.setFleet(atWork)
        await m.frame(FleetFrame(fleetRev: 13, at: WireTime(date: clock.now)))
        #expect(m.session(FleetIDs.ares)?.status == .working && count(fake, aresPath) == 2)
        held.release(); await loading.value
        #expect(count(fake, aresPath) == 3 && m.sessionDetails[FleetIDs.ares]?.session.status == .working)
        await m.refresh(); #expect(count(fake, aresPath) == 3)
    }

    /// A gateway that lists the sessions and answers a detail 404 `not_found` is asked once: the snapshot is read again
    /// for it, and that read brings no further load of the detail, whose row still differs from what is held.
    @Test func aNotFoundForAChangedRowReadsTheSnapshotOnceAndLoadsNoMore() async {
        let (fake, m, clock) = setup()
        await m.show(.session(FleetIDs.ares)); let shown = m.sessionDetails[FleetIDs.ares]
        fake.setFleet(atWork)
        fake.script("GET", aresPath, status: 404, json: refusal("not_found", "Item not found."))
        let before = count(fake, "/v1/fleet")
        await m.frame(FleetFrame(fleetRev: 13, at: WireTime(date: clock.now)))
        #expect(count(fake, "/v1/fleet") == before + 2 && count(fake, aresPath) == 2)
        #expect(m.detailLines.isEmpty && m.sessionDetails[FleetIDs.ares] == shown)
    }

    /// An older gateway has no details (C3.7): no tick asks it for one, however long a detail's view stays shown.
    @Test func noTickAsksAnOlderGatewayForADetail() async {
        let (old, m, clock) = setup("stream-basic")
        await m.show(.session(FleetIDs.ares)); await m.show(.steward("nix-steward"))
        await m.tick(now: clock.now); clock.advance(30); await m.tick(now: clock.now)
        #expect(count(old, aresPath) == 0 && count(old, stewardPath) == 0 && count(old, "/v1/fleet") == 3 && m.detailLines.isEmpty)
    }

    /// A view that has gone by the time the snapshot's read ends has no detail read for it.
    @Test func aViewGoneBeforeTheSnapshotIsReadLoadsNoDetail() async throws {
        let clock = TestClock(), fake = FakeGateway(fixture: "fleet-basic", now: { clock.now })
        let held = Holding(fake, holding: "/v1/fleet", accepting: true), m = fleetModel(held, clock)
        let showing = Task { await m.show(.session(FleetIDs.ares)) }
        try await held.arrived(); m.hide(.session(FleetIDs.ares)); held.release(); await showing.value
        #expect(m.servesSessions && count(fake, aresPath) == 0 && m.sessionDetails.isEmpty)
    }

    /// A read that ends because its own task was cancelled, as the task of a view that has gone is, did not fail: it says
    /// nothing, and the detail is read as ever the next time it is asked for.
    @Test func aReadItsOwnTaskCancelsSaysNothing() async throws {
        let clock = TestClock(), fake = FakeGateway(fixture: "fleet-basic", now: { clock.now })
        let held = Holding(fake, holding: aresPath, accepting: true, cancellable: true), m = fleetModel(held, clock)
        let showing = Task { await m.show(.session(FleetIDs.ares)) }
        try await held.arrived(); showing.cancel(); await showing.value
        #expect(m.detailLines.isEmpty && m.sessionDetails.isEmpty && m.snapshot != nil)
        await m.loadSession(FleetIDs.ares)
        #expect(count(fake, aresPath) == 2 && m.sessionDetails[FleetIDs.ares] != nil && m.detailLines.isEmpty)
    }

    /// M4 of the whole-branch review: a view's task that was cancelled while the snapshot was read begins no detail's
    /// read, which would end at once and could hold back a live view's; and a read that its own task's cancellation
    /// ended counts as not begun. Either way a view that still shows the detail has it read at the next tick, with no
    /// 30 s to wait.
    @Test func aCancelledTaskBeginsNoLoadAndACancelledLoadCountsAsNotBegun() async throws {
        let clock = TestClock(), fake = FakeGateway(fixture: "fleet-basic", now: { clock.now })
        let snapshot = Holding(fake, holding: "/v1/fleet", accepting: true), m = fleetModel(snapshot, clock)
        let showing = Task { await m.show(.session(FleetIDs.ares)) }
        try await snapshot.arrived(); showing.cancel(); snapshot.release(); await showing.value
        #expect(m.servesSessions && m.isShown(.session(FleetIDs.ares)) && count(fake, aresPath) == 0)
        clock.advance(1); await m.tick(now: clock.now)
        #expect(count(fake, aresPath) == 1 && m.sessionDetails[FleetIDs.ares] != nil)

        let other = FakeGateway(fixture: "fleet-basic", now: { clock.now })
        let detail = Holding(other, holding: aresPath, accepting: true, cancellable: true), n = fleetModel(detail, clock)
        let loading = Task { await n.show(.session(FleetIDs.ares)) }
        try await detail.arrived(); loading.cancel(); await loading.value
        #expect(n.sessionDetails.isEmpty && n.detailLines.isEmpty && count(other, aresPath) == 1)
        clock.advance(1); await n.tick(now: clock.now)
        #expect(count(other, aresPath) == 2 && n.sessionDetails[FleetIDs.ares] != nil)
    }

    /// M17 and M25 of the whole-branch review: a detail whose read hera refused with a 429 that names a wait is read as
    /// soon as that wait ends, not 30 s after the refused read began; once served it is read at its 30 s again, as it is
    /// after a 429 that names no wait.
    @Test func aDetailRefusedWithAWaitIsReadWhenTheWaitEnds() async {
        let (fake, m, clock) = setup()
        fake.script("GET", aresPath, status: 429, json: refusal("rate_limited", "Too many requests: wait 2 s.", retry: 2))
        await m.show(.session(FleetIDs.ares))
        #expect(count(fake, aresPath) == 1 && m.sessionDetails.isEmpty && m.detailLines.isEmpty)
        clock.advance(1); await m.tick(now: clock.now); #expect(count(fake, aresPath) == 1)
        clock.advance(1); await m.tick(now: clock.now); #expect(count(fake, aresPath) == 2 && m.sessionDetails[FleetIDs.ares] != nil)
        clock.advance(29); await m.tick(now: clock.now); #expect(count(fake, aresPath) == 2)
        fake.script("GET", aresPath, status: 429, json: refusal("rate_limited", "Too many requests."))
        clock.advance(1); await m.tick(now: clock.now); #expect(count(fake, aresPath) == 3 && m.detailLines.isEmpty)
        clock.advance(29); await m.tick(now: clock.now); #expect(count(fake, aresPath) == 3)
        clock.advance(1); await m.tick(now: clock.now); #expect(count(fake, aresPath) == 4)
    }

    /// A last response greys with everything else once the snapshot was read more than 90 s ago by the device's clock, and
    /// a session with no detail held has none to grey.
    @Test func aLastResponseGreysWithAnOldSnapshotAndThereIsNoneToGreyWithoutADetail() async {
        let (_, m, clock) = setup()
        #expect(!m.lastResponseIsGrey(FleetIDs.ares, now: clock.now))
        await m.show(.session(FleetIDs.ares))
        #expect(!m.lastResponseIsGrey(FleetIDs.ares, now: clock.now + 90) && m.lastResponseIsGrey(FleetIDs.ares, now: clock.now + 91))
        #expect(!m.lastResponseIsGrey(FleetIDs.andoria, now: clock.now + 90))
    }

    /// M31 (d) of the whole-branch review: a last response is grey by its read's age against its detail's own `at`,
    /// the reply that served it, and not against the snapshot's. hera stops being reachable, so the session is read no
    /// more and its detail serves the last read, with that read's time: 180 s on it is not grey, a second later it is,
    /// under a snapshot whose own `at` stands where the fixture wrote it and which the device has just read.
    @Test func aLastResponseIsGreyByItsReadsAgeAgainstItsDetailsOwnAt() async {
        let (fake, m, clock) = setup()
        await m.show(.session(FleetIDs.ares))
        let read = WireTime(date: clock.now); #expect(m.sessionDetails[FleetIDs.ares]?.asOf == read)
        let json = String(decoding: Fixtures.data("fleet-full"), as: UTF8.self)
        fake.setFleet(json.replacingOccurrences(of: #"{"host": "hera", "reachable": true"#, with: #"{"host": "hera", "reachable": false"#))
        clock.advance(180); await m.refresh(); await m.loadSession(FleetIDs.ares)
        var detail = m.sessionDetails[FleetIDs.ares]
        #expect(m.host("hera")?.reachable == false && detail?.asOf == read && detail?.at == WireTime(date: clock.now))
        #expect(m.snapshot?.at == fullFleet().at && m.clock(now: clock.now)?.old == false)
        #expect(!m.lastResponseIsGrey(FleetIDs.ares, now: clock.now))
        clock.advance(1); await m.refresh(); await m.loadSession(FleetIDs.ares)
        detail = m.sessionDetails[FleetIDs.ares]
        #expect(detail?.asOf == read && detail?.at == WireTime(date: clock.now) && m.clock(now: clock.now)?.old == false)
        #expect(m.lastResponseIsGrey(FleetIDs.ares, now: clock.now))
    }

    /// M1 and M18 of the whole-branch review, by F3's rule: a detail is kept after its view has gone, and while its reads
    /// are refused. Its last response is grey once the detail's own `at` is more than 90 s behind the held snapshot's,
    /// and not before; the read that is served brings it back as fresh. The fake's fleet follows its clock here (M5,
    /// M23), so each read of the snapshot brings one stamped then.
    @Test func aLastResponseHeldNinetySecondsBehindTheSnapshotIsGrey() async {
        let (fake, m, clock) = setup()
        fake.fleetFollowsClock()
        await m.show(.session(FleetIDs.ares)); m.hide(.session(FleetIDs.ares))
        let held = m.sessionDetails[FleetIDs.ares]
        #expect(held?.at == WireTime(date: clock.now) && !m.lastResponseIsGrey(FleetIDs.ares, now: clock.now))
        await m.show(.fleet)
        clock.advance(90); await m.refresh()
        #expect(m.sessionDetails[FleetIDs.ares] == held && !m.lastResponseIsGrey(FleetIDs.ares, now: clock.now))
        clock.advance(1); await m.refresh()
        #expect(m.clock(now: clock.now)?.old == false && m.lastResponseIsGrey(FleetIDs.ares, now: clock.now))
        // Its view opens again and hera refuses the read: what is held stays, and stays grey.
        fake.script("GET", aresPath, status: 429, json: refusal("rate_limited", "Too many requests: wait 40 s.", retry: 40))
        await m.show(.session(FleetIDs.ares))
        #expect(count(fake, aresPath) == 2 && m.sessionDetails[FleetIDs.ares] == held && m.detailLines.isEmpty)
        #expect(m.lastResponseIsGrey(FleetIDs.ares, now: clock.now))
        clock.advance(40); await m.tick(now: clock.now)
        #expect(count(fake, aresPath) == 3 && !m.lastResponseIsGrey(FleetIDs.ares, now: clock.now))
    }

    /// F11 of the whole-branch review, ruled. hera serves `last_response` and `as_of` both null while it has not read
    /// the session: a read still waiting or running after its 5 s, one that failed, a session never read. That is not
    /// a session that has said nothing, which has an `as_of`: `No last response` is said of the second alone.
    @Test func noLastResponseIsSaidOnlyOfASessionThatWasRead() async throws {
        let (fake, m, _) = setup("fleet-words")
        let read = "e0000008-1794100000", unread = "e0000006-1794100000", spoke = "e0000007-1794100000"
        await m.loadSession(read); await m.loadSession(unread); await m.loadSession(spoke)
        let empty = try #require(m.sessionDetails[read]), never = try #require(m.sessionDetails[unread])
        #expect(empty.lastResponse == nil && empty.asOf != nil && empty.showsNoLastResponse && !empty.lastResponseNotRead)
        #expect(never.lastResponse == nil && never.asOf == nil && !never.showsNoLastResponse && never.lastResponseNotRead)
        #expect(never.doing == "agent: review the migration")
        let said = try #require(m.sessionDetails[spoke])
        #expect(said.lastResponse != nil && !said.showsNoLastResponse && !said.lastResponseNotRead)
        #expect(count(fake, "/v1/sessions/\(unread)") == 1)
    }

    /// F11, the pace as ruled: a detail that came back with nothing read is due again 5 s after that reply, at most
    /// three times in one showing, then at its 30 s; a showing that begins again has three more.
    @Test func aDetailNotReadYetIsReadAgainFiveSecondsOnThreeTimes() async {
        let (fake, m, clock) = setup()
        let path = "/v1/sessions/\(FleetIDs.director)"
        await m.show(.session(FleetIDs.director)); await m.show(.session(FleetIDs.ares))
        #expect(count(fake, path) == 1 && m.sessionDetails[FleetIDs.director]?.lastResponseNotRead == true && m.detailLines.isEmpty)
        clock.advance(4); await m.tick(now: clock.now); #expect(count(fake, path) == 1)
        clock.advance(1); await m.tick(now: clock.now); #expect(count(fake, path) == 2)
        clock.advance(5); await m.tick(now: clock.now); #expect(count(fake, path) == 3)
        clock.advance(4); await m.tick(now: clock.now); #expect(count(fake, path) == 3)
        clock.advance(1); await m.tick(now: clock.now); #expect(count(fake, path) == 4)
        // Three early reads made: the next is 30 s after the last one began, and so on.
        clock.advance(29); await m.tick(now: clock.now); #expect(count(fake, path) == 4)
        clock.advance(1); await m.tick(now: clock.now); #expect(count(fake, path) == 5)
        clock.advance(29); await m.tick(now: clock.now); #expect(count(fake, path) == 5)
        clock.advance(1); await m.tick(now: clock.now); #expect(count(fake, path) == 6)
        // A session whose last response was read keeps the 30 s throughout: three reads in those 75 s.
        #expect(count(fake, aresPath) == 3 && m.sessionDetails[FleetIDs.ares]?.lastResponseNotRead == false)
        // The view goes and comes back: a new showing, read as it opens and then early again.
        m.hide(.session(FleetIDs.director)); await m.show(.session(FleetIDs.director)); #expect(count(fake, path) == 7)
        clock.advance(5); await m.tick(now: clock.now); #expect(count(fake, path) == 8)
    }

    /// F11: hera reads no session of an unreachable host, so a detail that lacks its last response there is not asked
    /// for early, by its row's word, and its reads at the 30 s use up none of its showing's three; and a clock set
    /// back stops no early read.
    @Test func aDetailNotReadOnAnUnreachableHostKeepsItsThirtySeconds() async {
        let (fake, m, clock) = setup("fleet-words")
        let far = "e000000c-1794100000", path = "/v1/sessions/\(far)"
        await m.show(.session(far))
        #expect(count(fake, path) == 1 && m.sessionDetails[far]?.lastResponseNotRead == true && m.session(far)?.status == .unreachable)
        clock.advance(5); await m.tick(now: clock.now); #expect(count(fake, path) == 1)
        clock.advance(24); await m.tick(now: clock.now); #expect(count(fake, path) == 1)
        clock.advance(1); await m.tick(now: clock.now); #expect(count(fake, path) == 2)
        clock.advance(30); await m.tick(now: clock.now); clock.advance(30); await m.tick(now: clock.now)
        #expect(count(fake, path) == 4 && m.sessionDetails[far]?.lastResponseNotRead == true)
        // Those reads at the 30 s were no early ones: once the row is no longer `unreachable`, the showing still has
        // its three, the first of them the read its row's change brings.
        let json = String(decoding: Fixtures.data("fleet-every-word"), as: UTF8.self)
        let back = json.replacingOccurrences(of: #""status": "unreachable", "reason": {"code": "host_unreachable", "text": "clio unreachable since 12:14"}"#,
                                             with: #""status": "idle", "reason": {"code": "at_prompt", "text": "at its prompt"}"#)
        #expect(back != json)
        fake.setFleet(back); clock.advance(1); await m.refresh(); #expect(count(fake, path) == 5 && m.session(far)?.status == .idle)
        clock.advance(5); await m.tick(now: clock.now); #expect(count(fake, path) == 6)
        clock.advance(5); await m.tick(now: clock.now); #expect(count(fake, path) == 7)
        clock.advance(5); await m.tick(now: clock.now); #expect(count(fake, path) == 7)
        let (other, n, nclock) = setup()
        await n.show(.session(FleetIDs.director))
        nclock.advance(-600); await n.tick(now: nclock.now)
        #expect(count(other, "/v1/sessions/\(FleetIDs.director)") == 2)
    }

    /// F11: a reply with nothing read never takes away a last response already held, as after hera's said read dropped
    /// its entry: the response, its said line and the time of its read stay, greyed by that read's age against the new
    /// reply's `at`, under the row and the doing line the reply brought; and the detail is read again 5 s on.
    @Test func aReplyWithNothingReadKeepsTheLastResponseAlreadyHeld() async throws {
        let (fake, m, clock) = setup()
        await m.show(.session(FleetIDs.ares))
        let held = try #require(m.sessionDetails[FleetIDs.ares]); #expect(held.lastResponse != nil && held.asOf == WireTime(date: clock.now))
        let at = WireTime(date: clock.now + 181)
        fake.script("GET", aresPath, status: 200, json: #"{"session": {"id": "0a1b2c3d-1794000000", "host": "hera", "title": "ares-pipeline", "tool": "claude", "group": "my-sessions", "positron": false, "role": null, "conductor": null, "status": "working", "reason": {"code": "turn_running", "text": "turn running"}, "as_of": "2026-11-07T22:20:01.000Z", "last_activity_at": "2026-11-07T22:08:10.000Z", "open_items": [], "chat_id": null}, "said": null, "said_at": null, "doing": "agent: plan", "last_response": null, "as_of": null, "at": "\#(at.string)"}"#)
        #expect(!m.lastResponseIsGrey(FleetIDs.ares, now: clock.now))
        clock.advance(30); await m.tick(now: clock.now)
        let kept = try #require(m.sessionDetails[FleetIDs.ares])
        #expect(kept.lastResponse == held.lastResponse && kept.said == held.said && kept.saidAt == held.saidAt && kept.asOf == held.asOf)
        #expect(kept.session.status == .working && kept.doing == "agent: plan" && kept.at == at && !kept.lastResponseNotRead)
        #expect(m.lastResponseIsGrey(FleetIDs.ares, now: clock.now) && m.clock(now: clock.now)?.old == false)
        // The reply itself read nothing, so the detail is due 5 s after it; the read that is served is fresh again.
        clock.advance(4); await m.tick(now: clock.now); #expect(count(fake, aresPath) == 2)
        clock.advance(1); await m.tick(now: clock.now)
        #expect(count(fake, aresPath) == 3 && m.sessionDetails[FleetIDs.ares]?.asOf == WireTime(date: clock.now))
        #expect(!m.lastResponseIsGrey(FleetIDs.ares, now: clock.now))
    }

    /// A digest is `.loading` while it is on its way and a second tap meanwhile asks nothing; its reply is kept as the
    /// digest alone. A read that fails is a state of its own, with hera's reason as it stands or the offline line, which
    /// the Digest section shows beside the button; it leaves the steward's line and the Fleet's alone, and the digest
    /// that is read next replaces it (M6 of the dashboard's whole-branch review).
    @Test func aDigestIsLoadingMeanwhileAndAFailureIsAStateOfItsOwn() async throws {
        let clock = TestClock(), fake = FakeGateway(fixture: "fleet-basic", now: { clock.now })
        let held = Holding(fake, holding: stewardPath, accepting: true), m = fleetModel(held, clock)
        let reading = Task { await m.readDigest("nix-steward") }
        try await held.arrived(); #expect(m.digests["nix-steward"] == .loading && !m.isEmpty)
        await m.readDigest("nix-steward"); #expect(count(fake, stewardPath) == 1)
        held.release(); await reading.value
        guard case .text(let digest)? = m.digests["nix-steward"] else { Issue.record("no digest held"); return }
        #expect(!digest.truncated && m.stewardDetails.isEmpty && m.detailLines.isEmpty)
        fake.script("GET", stewardPath, status: 503, json: refusal("unavailable", "hera is restarting."))
        await m.readDigest("nix-steward")
        #expect(m.digests["nix-steward"] == .failed("hera is restarting.") && m.detailLines.isEmpty && m.line == nil)
        fake.fail(.lan, with: .notConnected, times: 1); fake.fail(.wg, with: .notConnected, times: 1)
        await m.readDigest("nix-steward")
        #expect(m.digests["nix-steward"] == .failed("Offline") && m.detailLines.isEmpty && m.line == nil)
        await m.readDigest("nix-steward"); #expect(m.digests["nix-steward"] == .text(digest) && m.detailLines.isEmpty)
    }

    func digestAsks(_ fake: FakeGateway) -> Int { fake.requests.filter { $0.path == stewardPath && $0.query == "digest=1" }.count }

    /// M6 with G-M28: hera counts John's ask for DIGEST.md against the details' budget and may refuse it 429. The tap
    /// does not vanish: the digest stays `.loading`, a tap meanwhile asks nothing, and the ask is made again when the
    /// wait ends, at the tick that finds it over. The wait holds the steward's own detail too, as any 429 of it does.
    @Test func aDigestRefusedWithAWaitStaysLoadingAndIsAskedForAgainWhenTheWaitEnds() async {
        let (fake, m, clock) = setup()
        await m.show(.fleet)
        fake.script("GET", stewardPath, status: 429, json: refusal("rate_limited", "Too many requests: wait 40 s.", retry: 40))
        await m.readDigest("nix-steward")
        #expect(m.digests["nix-steward"] == .loading && m.detailLines.isEmpty && m.line == nil && digestAsks(fake) == 1)
        await m.readDigest("nix-steward"); #expect(digestAsks(fake) == 1)
        await m.loadSteward("nix-steward"); #expect(count(fake, stewardPath) == 1 && m.stewardDetails.isEmpty)
        clock.advance(39); await m.tick(now: clock.now)
        #expect(digestAsks(fake) == 1 && m.digests["nix-steward"] == .loading)
        clock.advance(1); await m.tick(now: clock.now)
        #expect(digestAsks(fake) == 2)
        guard case .text(let digest)? = m.digests["nix-steward"] else { Issue.record("the digest was not read again"); return }
        #expect(digest.text.contains("Two workers idle."))
        clock.advance(120); await m.tick(now: clock.now); #expect(digestAsks(fake) == 2)
    }

    /// A 429 that names no wait is asked again 30 s on; refused a second time, the digest says why, hera's reason as it
    /// stands, and is not asked for a third time until John taps again.
    @Test func aDigestRefusedTwiceSaysWhyAndIsNotAskedForAThirdTime() async {
        let (fake, m, clock) = setup()
        await m.show(.fleet)
        fake.script("GET", stewardPath, status: 429, json: refusal("rate_limited", "Too many requests."))
        await m.readDigest("nix-steward"); #expect(m.digests["nix-steward"] == .loading)
        clock.advance(29); await m.tick(now: clock.now); #expect(digestAsks(fake) == 1)
        fake.script("GET", stewardPath, status: 429, json: refusal("rate_limited", "Too many requests: wait 20 s.", retry: 20))
        clock.advance(1); await m.tick(now: clock.now)
        #expect(digestAsks(fake) == 2 && m.digests["nix-steward"] == .failed("Too many requests: wait 20 s."))
        clock.advance(120); await m.tick(now: clock.now); #expect(digestAsks(fake) == 2)
        await m.readDigest("nix-steward")
        #expect(digestAsks(fake) == 3 && m.digests["nix-steward"] != .loading)
    }

    /// G5 of the fix wave's re-review, ruled as R1: when a refused digest's wait ends, John's own ask goes before the
    /// details that are due at the same tick. hera's budget earns one token in the wait it names (C3.2): the digest's
    /// retry takes it and is served, and the steward's own read, refused in its turn, keeps what it showed, says
    /// nothing, and is made when its own wait ends.
    @Test func aRefusedDigestsRetryGoesBeforeTheStewardsOwnReadAndTakesHerasOneToken() async {
        let clock = TestClock(), fake = FakeGateway(fixture: "fleet-basic", now: { clock.now })
        let budget = OneToken(fake, path: stewardPath, refusal: refusal("rate_limited", "Too many requests: wait 2 s.", retry: 2))
        let m = fleetModel(budget, clock)
        await m.show(.steward("nix-steward"))
        let shown = m.stewardDetails["nix-steward"]; #expect(shown != nil && budget.queries == [""])
        clock.advance(20)
        fake.script("GET", stewardPath, status: 429, json: refusal("rate_limited", "Too many requests: wait 10 s.", retry: 10))
        await m.readDigest("nix-steward"); #expect(m.digests["nix-steward"] == .loading && budget.queries == ["", "digest=1"])
        // The wait ends as the detail's own 30 s do: both are due at this tick, and hera has one token for them.
        budget.arm()
        clock.advance(10); await m.tick(now: clock.now)
        #expect(budget.queries == ["", "digest=1", "digest=1", ""], "the steward's own read went before John's ask")
        guard case .text(let digest)? = m.digests["nix-steward"] else { Issue.record("the digest's retry was refused"); return }
        #expect(digest.text.contains("Two workers idle.") && m.stewardDetails["nix-steward"] == shown && m.detailLines.isEmpty)
        // Its own read was refused with a wait of 2 s: it is made again when that wait ends, and not 30 s on.
        budget.serveAll()
        clock.advance(1); await m.tick(now: clock.now); #expect(budget.queries.count == 4)
        clock.advance(1); await m.tick(now: clock.now); #expect(budget.queries == ["", "digest=1", "digest=1", "", ""])
    }

    /// G1 of the fix wave's re-review, ruled with R1: a detail is due at a wait's end only when its own read was
    /// refused. A digest's 429 holds the steward's detail for its wait, as before, but the detail's own read was
    /// served: it keeps its 30 s, and no read of it goes beside the digest's retry. Once its own read has been
    /// refused, a digest's later wait leaves it due when that wait ends.
    @Test func aDigestsWaitDoesNotMakeTheStewardsOwnReadDueWhenItEnds() async {
        let (fake, m, clock) = setup()
        func queries() -> [String] { fake.requests.filter { $0.path == stewardPath }.map(\.query) }
        await m.show(.steward("nix-steward"))
        clock.advance(5)
        fake.script("GET", stewardPath, status: 429, json: refusal("rate_limited", "Too many requests: wait 10 s.", retry: 10))
        await m.readDigest("nix-steward"); #expect(queries() == ["", "digest=1"])
        await m.loadSteward("nix-steward"); #expect(queries() == ["", "digest=1"], "the digest's wait holds the detail too")
        clock.advance(10); await m.tick(now: clock.now)
        #expect(queries() == ["", "digest=1", "digest=1"], "the detail was read beside the digest's retry")
        clock.advance(14); await m.tick(now: clock.now); #expect(queries().count == 3)
        clock.advance(1); await m.tick(now: clock.now); #expect(queries() == ["", "digest=1", "digest=1", ""])
        // The steward's own read is refused with a wait of 40 s; 5 s on, John's ask is refused with a wait of 10 s,
        // hera's newer word. The detail's own read is still the one not served: it is due when that wait ends.
        fake.script("GET", stewardPath, status: 429, json: refusal("rate_limited", "Too many requests: wait 40 s.", retry: 40))
        clock.advance(30); await m.tick(now: clock.now); #expect(queries().count == 5 && m.detailLines.isEmpty)
        clock.advance(5)
        fake.script("GET", stewardPath, status: 429, json: refusal("rate_limited", "Too many requests: wait 10 s.", retry: 10))
        await m.readDigest("nix-steward"); #expect(queries().count == 6)
        clock.advance(9); await m.tick(now: clock.now); #expect(queries().count == 6)
        clock.advance(1); await m.tick(now: clock.now)
        #expect(Array(queries().dropFirst(6)) == ["digest=1", ""])
    }

    /// A purge drops a digest that waits to be asked for again, with its wait: nothing of it is asked for afterwards.
    /// And while the app may not read, the ask waits on.
    @Test func aPurgeDropsAWaitingDigestAndNoAskIsMadeWhileTheAppMayNotRead() async {
        let clock = TestClock(), fake = FakeGateway(fixture: "fleet-basic", now: { clock.now }), may = MayRead()
        may.read = true
        let m = fleetModel(fake, clock) { may.read }
        await m.show(.fleet)
        fake.script("GET", stewardPath, status: 429, json: refusal("rate_limited", "Too many requests: wait 10 s.", retry: 10))
        await m.readDigest("nix-steward"); #expect(m.digests["nix-steward"] == .loading)
        may.read = false
        clock.advance(10); await m.tick(now: clock.now); #expect(digestAsks(fake) == 1 && m.digests["nix-steward"] == .loading)
        may.read = true
        clock.advance(1); await m.tick(now: clock.now); #expect(digestAsks(fake) == 2 && m.digests["nix-steward"] != .loading)
        fake.script("GET", stewardPath, status: 429, json: refusal("rate_limited", "Too many requests: wait 10 s.", retry: 10))
        await m.readDigest("nix-steward"); #expect(m.digests["nix-steward"] == .loading && digestAsks(fake) == 3)
        m.forget(); #expect(m.isEmpty)
        clock.advance(60); await m.tick(now: clock.now)
        #expect(digestAsks(fake) == 3 && m.digests.isEmpty)
    }

    /// R10 of the fix wave's residual round, from an iPad failure nobody explained (a steward's detail that showed no
    /// Status for 60 s after a purge): a read of the snapshot, or of a detail, that was on its way at a purge and that
    /// the purge's new epoch drops is due at once when the app may read again, and not at its 30 s. The clock here
    /// stands still, as fixture mode's does, where a read left not due would never be made again.
    @Test func aReadAPurgeDropsIsDueAtTheNextTickUnderAClockThatStandsStill() async throws {
        for path in ["/v1/fleet", stewardPath] {
            let clock = TestClock(), fake = FakeGateway(fixture: "fleet-basic", now: { clock.now }), may = MayRead()
            may.read = true
            let held = Holding(fake, holding: path, after: 1, accepting: true), m = fleetModel(held, clock) { may.read }
            await m.show(.steward("nix-steward"))
            #expect(m.snapshot != nil && m.stewardDetails["nix-steward"] != nil, "\(path)")
            let reading = Task { path == stewardPath ? await m.loadSteward("nix-steward") : await m.refresh() }
            try await held.arrived()
            may.read = false; m.forget()                              // the purge, as the app leaves the front
            held.release(); await reading.value
            #expect(m.isEmpty && m.isShown(.steward("nix-steward")), "\(path)")
            let snapshots = count(fake, "/v1/fleet"), details = count(fake, stewardPath)
            await m.tick(now: clock.now); #expect(m.isEmpty && count(fake, "/v1/fleet") == snapshots, "\(path)")
            may.read = true                                           // back in front, at the same instant
            await m.tick(now: clock.now)
            #expect(count(fake, "/v1/fleet") == snapshots + 1 && count(fake, stewardPath) == details + 1, "\(path)")
            #expect(m.snapshot != nil && m.stewardDetails["nix-steward"] != nil && m.line == nil && m.detailLines.isEmpty, "\(path)")
        }
    }

    /// A purge forgets a digest's wait with the digest. John's next ask, still on its way when the old wait would have
    /// ended, is then not made a second time beside itself.
    @Test func aPurgeForgetsADigestsWaitSoThatTheNextAskIsNotDoubled() async throws {
        let clock = TestClock(), fake = FakeGateway(fixture: "fleet-basic", now: { clock.now })
        let held = Holding(fake, holding: stewardPath, after: 1, accepting: true), m = fleetModel(held, clock)
        await m.show(.fleet)
        fake.script("GET", stewardPath, status: 429, json: refusal("rate_limited", "Too many requests: wait 10 s.", retry: 10))
        await m.readDigest("nix-steward"); #expect(m.digests["nix-steward"] == .loading && digestAsks(fake) == 1)
        m.forget(); await m.refresh()
        let asking = Task { await m.readDigest("nix-steward") }
        try await held.arrived(); #expect(m.digests["nix-steward"] == .loading && digestAsks(fake) == 2)
        clock.advance(10); await m.tick(now: clock.now)
        #expect(digestAsks(fake) == 2, "the forgotten wait asked again beside the ask on its way")
        held.release(); await asking.value
        guard case .text? = m.digests["nix-steward"] else { Issue.record("the digest was not read"); return }
    }
}

/// hera's budget for the details with one token left (C3.2), over `gateway`: once armed, the first GET of `path` is
/// served and every later one is refused 429 with `refusal`, which the gateway never sees, until `serveAll()`. It
/// notes the query of every GET of `path`, served or refused.
private final class OneToken: HTTPTransport, Sendable {
    private struct State {
        /// How many GETs of `path` are still served; `nil` while every one is.
        var left: Int?
        var queries: [String] = []
    }

    private let gateway: FakeGateway
    private let path: String
    private let refusal: Data
    private let state = Mutex(State())

    init(_ gateway: FakeGateway, path: String, refusal: String) {
        self.gateway = gateway
        self.path = path
        self.refusal = Data(refusal.utf8)
    }

    /// The query of each GET of `path`, in order.
    var queries: [String] { state.withLock { $0.queries } }

    /// One token is left from now on.
    func arm() { state.withLock { $0.left = 1 } }

    /// Every GET is served again.
    func serveAll() { state.withLock { $0.left = nil } }

    func send(_ request: HTTPRequest, via listener: Listener, timeout: Duration) async throws -> HTTPResponse {
        guard request.method == "GET", request.path == path else {
            return try await gateway.send(request, via: listener, timeout: timeout)
        }
        let served = state.withLock { state in
            state.queries.append(request.query)
            guard let left = state.left else { return true }
            state.left = max(0, left - 1)
            return left > 0
        }
        guard served else { return HTTPResponse(status: 429, body: refusal, listener: listener) }
        return try await gateway.send(request, via: listener, timeout: timeout)
    }

    func lines(_ request: HTTPRequest, via listener: Listener) async throws
        -> (status: Int, body: Data?, lines: AsyncThrowingStream<String, any Error>)
    {
        try await gateway.lines(request, via: listener)
    }
}

/// Whether a model under test may read, which a test changes as it goes.
@MainActor private final class MayRead {
    var read = false
}
