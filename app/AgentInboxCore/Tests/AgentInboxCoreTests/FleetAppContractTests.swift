import Foundation
import Observation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// The fleet in the app's life (C1.6, C2.4, §13.13): the stream's `fleet` frame reaches the model and stores nothing; the
/// model is made with the pairing's connection and goes with it; the foreground, a reconnection and the ticks read the
/// snapshot again; every purge of Positron text empties it, the background's, a Mac's idle purge and its screen's lock;
/// and no read of the fleet holds up the app.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20).
@MainActor @Suite struct FleetAppContractTests {
    let pairing = Pairing(
        gateway: "hera", env: .prod, lan: HostPort(host: "192.168.1.10", port: 7443),
        wg: HostPort(host: "10.100.0.1", port: 7443), pin: String(repeating: "a", count: 64), deviceId: "7c1e2b9a40d3",
        name: "iPhone", keysEnrolled: true)

    func platform(
        _ transport: any HTTPTransport, platformName: String = "ios", idlePurgeAfter: TimeInterval? = nil,
        directory: URL? = nil, now: @escaping @Sendable () -> Date = { fleetT0 },
        sleep: @escaping @Sendable (Duration) async throws -> Void = { _ in throw CancellationError() }
    ) -> Platform {
        Platform(
            secrets: MemorySecretStore(), keyFactory: SoftwareKeyFactory(), transport: { _ in transport }, badge: Recorder(),
            protector: NoProtection(), storeDirectory: directory, build: BuildReport(commit: "dev", profileExpiresAt: nil),
            deviceName: "Mac", model: "Mac16,10", os: "26.2", platformName: platformName, env: .prod,
            biometryState: { nil }, idlePurgeAfter: idlePurgeAfter, now: now, timeZone: .gmt, sleep: sleep)
    }

    /// An app on `platform`, paired unless `paired` is false, after `prepare` and `launched()`.
    func launched(
        _ platform: Platform, paired: Bool = true, prepare: (InboxApp) throws -> Void = { _ in }
    ) async throws -> InboxApp {
        let app = try InboxApp(platform: platform)
        if paired { try app.store.setMeta(.pairing, pairing) }
        try prepare(app)
        await app.launched()
        return app
    }

    func fake(_ now: @escaping @Sendable () -> Date = { fleetT0 }) -> FakeGateway {
        FakeGateway(fixture: "fleet-basic", now: now)
    }

    func requests(_ fake: FakeGateway, to path: String) -> [HTTPRequest] {
        fake.requests.filter { $0.path == path }
    }

    /// A foreground whose live loop has opened the stream, so that the loop makes no request until the stream ends.
    func inFrontAndFollowing(_ app: InboxApp, _ fake: FakeGateway) async throws {
        await app.foreground()
        try await until("the live loop to open the stream") { !requests(fake, to: "/v1/stream").isEmpty }
    }

    /// Waits, 2 ms at a time and for at most 60 s, until `ready` holds, for what the app does in a task of its own. The bound
    /// only ends a test that would hang; under load a shorter one failed tests falsely (F27). `what` names what is waited
    /// for, so that a regression reads as what did not happen and not as a bare timeout (M36 of the whole-branch review).
    func until(_ what: String, _ ready: () throws -> Bool) async throws {
        let deadline = ContinuousClock.now + .seconds(60)
        while try !ready() {
            try #require(ContinuousClock.now < deadline, "waited 60 s for \(what)")
            try await Task.sleep(for: .milliseconds(2))
        }
    }

    /// Texts that only the fleet, its reads and its details serve: none may reach the store, the outbox or its files.
    static let fleetOnly = ["positron-eval-harness", "ledger-semantics", "pi-translate", "Pushed a59751f", "ledger-check",
                            "Scoring run 14", "Precision is up", "ares-1", "hold the rollout until Monday", "Two workers idle",
                            "Keep nix-config's pins", "background workflow running", "Fleet-wide notices"]
    func bytes(of directory: URL) throws -> Data {
        try FileManager.default.contentsOfDirectory(atPath: directory.path(percentEncoded: false))
            .reduce(into: Data()) { $0 += (try? Data(contentsOf: directory.appending(path: $1))) ?? Data() }
    }

    @Test func aFleetFrameIsReadAsItsRevisionAndStoresNothing() async throws {
        let f = fake(), a = try await launched(platform(f))
        try await inFrontAndFollowing(a, f)
        let fleet = try #require(a.fleet), cursor = try a.store.cursor()
        await fleet.show(.fleet); #expect(fleet.snapshot?.fleetRev == 12)
        f.setFleet(String(decoding: Fixtures.data("fleet-full"), as: UTF8.self).replacingOccurrences(of: #""fleet_rev": 12"#, with: #""fleet_rev": 13"#))
        f.emitFleetFrame()
        try await until("the fleet frame to bring revision 13") { fleet.snapshot?.fleetRev == 13 }
        #expect(try a.store.cursor() == cursor)
        guard case .fleet = try StreamFrames.decode(SSEMessage(id: nil, event: "fleet", data: #"{"fleet_rev":13,"at":"2026-11-07T22:10:10.000Z"}"#))
        else { Issue.record("not a fleet frame"); return }
        #expect(throws: GatewayError.self) { try StreamFrames.decode(SSEMessage(id: nil, event: "fleet", data: "{}")) }
    }

    /// Review Focus 3, and C1.6's own test for the snapshot and the on-screen read's lines: the store and the outbox after a
    /// fleet load and after a purge, and a late reply. Task 7 adds the same for the details and a digest, which exist from it.
    @Test func theFleetNeverReachesTheStoreAndALateReplyKeepsNothing() async throws {
        let directory = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: directory) }
        let clock = TestClock(), f = fake { clock.now }
        let held = Holding(f, holding: "/v1/fleet", after: 1, accepting: true)
        let a = try await launched(platform(held, directory: directory, now: { clock.now }))
        try await inFrontAndFollowing(a, f)
        let fleet = try #require(a.fleet)
        await fleet.show(.fleet)                                              // the first GET /v1/fleet goes through
        fleet.rowsShown([FleetIDs.ares, FleetIDs.positron, FleetIDs.andoria, FleetIDs.clio], by: fleetViewA); await fleet.tick(now: clock.now)
        #expect(fleet.reads[FleetIDs.positron]?.said == "Scoring run 14 against the held-out set.")
        await a.syncRequested()
        let stored = try bytes(of: directory)
        for text in Self.fleetOnly { #expect(stored.range(of: Data(text.utf8)) == nil, "\(text)") }
        #expect(try a.outbox.all().isEmpty)
        let late = Task { await fleet.refresh() }                             // the second read is held on its way
        try await held.arrived()
        #expect(fleet.reads.count == 4 && fleet.readsAt.count == 4)
        await a.background()
        // The rows' lines by themselves, and not by `isEmpty` alone, which is this test's proof of the rest (M33 of the
        // whole-branch review).
        #expect(fleet.isEmpty && fleet.reads.isEmpty && fleet.readsAt.isEmpty && fleet.snapshot == nil)
        held.release(); await late.value
        #expect(fleet.isEmpty && fleet.reads.isEmpty && a.fleet === fleet)
        let after = try bytes(of: directory)
        for text in Self.fleetOnly { #expect(after.range(of: Data(text.utf8)) == nil, "\(text)") }
    }

    @Test func theMacsLockAndItsIdlePurgeEmptyTheFleet() async throws {
        let clock = TestClock(), f = fake { clock.now }
        let a = try await launched(platform(f, platformName: "macos", idlePurgeAfter: 600, now: { clock.now }))
        let driver = FrontDriver(app: a, desktop: true); _ = driver.launched()
        await driver.phase(.active)?.done.value
        let fleet = try #require(a.fleet)
        await fleet.show(.fleet); #expect(!fleet.isEmpty && !a.idledInFront)
        // M20 of the whole-branch review: idle in front, the Fleet's list says why it is empty, until a key or a click.
        await a.idle(); #expect(fleet.isEmpty && a.idledInFront && !a.mayShowPositronText)
        a.keyed(); await fleet.refresh(); #expect(!fleet.isEmpty && !a.idledInFront)
        await a.idle(); a.touched(); #expect(!a.idledInFront)
        // Out of the front the window is covered, and it is not idle there: the line is the idle Mac's alone.
        await a.idle(); #expect(a.idledInFront)
        await driver.screenLocked(true)?.done.value; #expect(fleet.isEmpty && !a.idledInFront && !a.mayShowPositronText)
        await fleet.refresh(); #expect(fleet.isEmpty)                         // out of the front it may not read
    }

    @Test func comingToTheFrontAndReconnectingReadTheSnapshotAgain() async throws {
        let f = fake(), a = try await launched(platform(f))
        try await inFrontAndFollowing(a, f)
        let fleet = try #require(a.fleet); await fleet.show(.fleet)
        func reads() -> Int { f.requests.filter { $0.path == "/v1/fleet" }.count }
        let first = reads()
        await a.background(); await a.foreground()
        try await until("the front's read of the snapshot") { reads() > first && !fleet.isEmpty }             // the front's read, and the reconnection's with it or after
    }

    @Test func aRevocationLeavesNoFleet() async throws {
        let f = fake(), a = try await launched(platform(f))
        await a.foreground(); let fleet = try #require(a.fleet); await fleet.show(.fleet)
        f.script("GET", "/v1/sync", status: 401, json: #"{"error": {"code": "device_revoked", "reason": "This device was revoked.", "args": {}, "retry_after_s": null}}"#)
        await a.syncRequested()
        #expect(a.fleet == nil && fleet.isEmpty && a.route == .pairing)
    }

    /// M22 of the whole-branch review, and K2 of M34: a pairing with another gateway ends the pairing in force as a
    /// revocation does. Nothing of the gateway the device leaves goes to the next one (ruling F7): the fleet's model of
    /// the old connection is emptied and let go, a read of it on its way keeps nothing, and the new pairing's model
    /// starts empty. And the new model is ticked: the task of the old model's reads, here held on its way across the
    /// pairing, is no longer the app's to wait behind, so the new Fleet has its 30 s read.
    @Test(.timeLimit(.minutes(3))) func aPairingWithAnotherGatewayLeavesNoFleetAndTheNewOneIsTicked() async throws {
        let clock = TestClock(), ticks = Ticks(), polls = Sleeper(), f = fake { clock.now }
        let held = Holding(f, holding: "/v1/fleet", after: 1, accepting: true)
        let lan = HostPort(host: "192.168.1.10", port: 7444), wg = HostPort(host: "10.100.0.1", port: 7444)
        let p = Platform(
            secrets: MemorySecretStore(), keyFactory: SoftwareKeyFactory(), transport: { _ in held }, badge: Recorder(),
            protector: NoProtection(), storeDirectory: nil, build: BuildReport(commit: "dev", profileExpiresAt: nil),
            deviceName: "Simulator", model: "iPhone17,1", os: "26.4", platformName: "simulator", env: .dev,
            biometryState: { nil }, now: { clock.now }, timeZone: .gmt,
            // The app's ticks are the test's to step; a pairing's 2 s polls pass at once, and every other wait ends. So
            // does the 1 s that the live loop of the pairing that ended asks for once it is cancelled, which would
            // take the tick's place in `ticks` and leave the app's ticks waiting for good.
            sleep: { duration in
                if duration == .seconds(1), !Task.isCancelled { try await ticks.sleep() } else { try await polls.sleep(duration) }
            })
        let a = try InboxApp(platform: p)
        try a.store.setMeta(.pairing, Pairing(
            gateway: "hera", env: .dev, lan: lan, wg: wg, pin: String(repeating: "a", count: 64), deviceId: "aaaaaaaaaaaa",
            name: "Simulator", keysEnrolled: true))
        await a.launched()
        try await inFrontAndFollowing(a, f)
        try await ticks.sleeping()
        let old = try #require(a.fleet)
        await old.show(.fleet); old.rowsShown([FleetIDs.ares], by: fleetViewA)   // the first read goes through
        clock.advance(30); try await ticks.step()
        try await held.arrived()                                              // the tick's read of the snapshot is held on its way
        #expect(!old.isEmpty && requests(f, to: "/v1/fleet").count == 2)

        // vector P1's pin, the one the fake's comparison code covers: another gateway than the kept pairing's.
        let invite = try #require(URL(string: "agentinbox://pair?v=1&env=dev&gw=hera&code=day6-mTEWr8OgGabwfPAjg&lan=192.168.1.10:7444&wg=10.100.0.1:7444&pin=2b985badf1bac8293f6b92e8c0acc1139bc5a5ecbbf97a6271dcf0d4f6c68af6&exp=1794090305"))
        let flow = PairingFlow(app: a, probe: ProbeLog(reaches: true, fake: f))
        await flow.handle(invite)
        f.confirmPairing()
        await flow.awaitConfirmation()
        #expect(flow.step == .paired && a.pairing?.pin.hasPrefix("2b985bad") == true)
        let new = try #require(a.fleet)
        #expect(new !== old && old.isEmpty && old.snapshot == nil && old.reads.isEmpty && new.isEmpty && new.ticks == 0)
        held.release()                                                        // the old model's read comes back
        await new.show(.fleet)
        #expect(old.isEmpty && new.snapshot?.fleetRev == 12 && requests(f, to: "/v1/fleet").count == 3)
        // The new model's own 30 s read, by the app's tick.
        clock.advance(30); try await ticks.step()
        try await until("a tick to read the new pairing's fleet") { requests(f, to: "/v1/fleet").count == 4 }
        #expect(new.ticks > 0 && old.isEmpty && a.fleet === new)
        await a.background()
    }

    /// K1 of M34: a purge of Positron text empties the fleet first, before anything of the purge waits, so that the
    /// fleet's text is gone as soon as the purge begins. The test's own task holds the main actor until the purge first
    /// waits; a task queued behind it runs only then, and the fleet is seen emptied before that task has run.
    @Test func aPurgeEmptiesTheFleetBeforeItWaitsForAnything() async throws {
        let f = fake(), a = try await launched(platform(f))
        try await inFrontAndFollowing(a, f)
        let fleet = try #require(a.fleet)
        await fleet.show(.fleet); #expect(!fleet.isEmpty)
        let turn = Turn()
        withObservationTracking { _ = fleet.snapshot } onChange: {
            MainActor.assumeIsolated { turn.passedAtEmptying = turn.passed }
        }
        Task { @MainActor in turn.passed = true }
        await a.background()
        #expect(fleet.isEmpty && turn.passed && turn.passedAtEmptying == false)
    }

    /// The Fleet's header begins as the freshness line does: with hera's refusal only while the connection is not live.
    @Test func theRefusalLineIsWhatTheFreshnessLineBeginsWith() async throws {
        let f = fake(), a = try await launched(platform(f))
        let stale = "Request refused: this device's clock is off by more than a minute."
        #expect(a.refusalLine == nil)
        f.script("GET", "/v1/sync", status: 401, json: #"{"error": {"code": "signature_stale", "reason": "\#(stale)", "args": {}, "retry_after_s": null}}"#)
        await a.networkChanged()
        #expect(a.refusalLine == stale && a.freshness.hasPrefix(stale))
        await a.networkChanged()
        #expect(a.refusalLine == nil && a.freshness.hasPrefix("Live · synced 0 s ago"))
    }

    /// A fleet read that hera is slow to answer holds up nothing else: the app starts it and goes on, so the change the
    /// stream reports next is applied meanwhile. The steps after the frame are `InboxAppContractTests`'
    /// `aRefusalGivesWayOnceTheStreamIsHeardAgain`: a refused sync takes the connection offline, and only `apply(_:from:)`,
    /// reading the engine after the stream's next event, brings it back live.
    @Test(.timeLimit(.minutes(2))) func aSlowFleetReadHoldsUpNoChangeFromTheStream() async throws {
        let f = fake(), held = Holding(f, holding: "/v1/fleet", after: 1, accepting: true)
        let a = try await launched(platform(held))
        try await inFrontAndFollowing(a, f)
        let fleet = try #require(a.fleet)
        await fleet.show(.fleet)                                              // the first read goes through
        f.setFleet(String(decoding: Fixtures.data("fleet-full"), as: UTF8.self).replacingOccurrences(of: #""fleet_rev": 12"#, with: #""fleet_rev": 13"#))
        f.emitFleetFrame()
        try await held.arrived()                                              // the next read of the snapshot is held on its way
        let stale = "Request refused: this device's clock is off by more than a minute."
        f.script("GET", "/v1/sync", status: 401, json: #"{"error": {"code": "signature_stale", "reason": "\#(stale)", "args": {}, "retry_after_s": null}}"#)
        await a.networkChanged()
        #expect(a.freshness.hasPrefix(stale) && fleet.snapshot?.fleetRev == 12)
        f.emit(#"{"seq": 1003, "at": "2026-11-07T22:20:06.000Z", "type": "fleet2", "data": {}}"#)
        // Applied while the fleet's read is still held.
        try await until("the stream's event to be applied past a held fleet read") { a.freshness.hasPrefix("Live · synced 0 s ago") }
        #expect(fleet.snapshot?.fleetRev == 12)
        held.release()
        try await until("the released read to bring revision 13") { fleet.snapshot?.fleetRev == 13 }
    }

    // What the brief's tests leave open of the Produces block.

    /// The engine's part (C2.4, CC-52): a `fleet` frame is its change's `fleet` and nothing else, written nowhere and moving
    /// no cursor, and one that cannot be read changes nothing.
    @Test func theEngineReportsAFleetFrameAndStoresNoneOfIt() async throws {
        let t = ScriptedTransport(), s = try InboxStore.inMemory(), r = Recorder(), clock = TestClock()
        t.on("GET", "/v1/sync", status: 200, json: SyncEngineContractTests.page(next: 10, head: 10))
        t.on("GET", "/v1/stream", status: 200, json: SyncEngineContractTests.stream([
            ["event: fleet", #"data: {"fleet_rev":13,"at":"2026-11-07T22:10:10.000Z"}"#],
            ["event: fleet", "data: {}"],
            ["event: fleet", "data: not JSON"],
        ]))
        let engine = SyncEngine(
            client: GatewayClient(transport: t, identity: TestIdentity(), journal: s, now: { clock.now }), store: s,
            build: BuildReport(commit: "dev", profileExpiresAt: nil), deviceName: "iPhone", badge: r, now: { clock.now },
            sleep: { _ in throw CancellationError() }, onChange: { r.changes.append($0) })
        await engine.runLive()
        let frame = FleetFrame(fleetRev: 13, at: try #require(WireTime(string: "2026-11-07T22:10:10.000Z")))
        #expect(Array(r.changes.dropFirst()) == [SyncChange(fleet: frame), SyncChange(), SyncChange()])
        #expect(try s.cursor() == 10 && r.badges == [0])
        #expect(await engine.unreadableLine == nil)
    }

    /// C2.4's "on reconnection" by itself: a connection that comes back live reads the snapshot again, and one that goes
    /// offline reads nothing.
    @Test func aConnectionThatComesBackReadsTheSnapshotAgain() async throws {
        let f = fake(), a = try await launched(platform(f))
        try await inFrontAndFollowing(a, f)
        let fleet = try #require(a.fleet); await fleet.show(.fleet)
        let first = requests(f, to: "/v1/fleet").count
        f.script("GET", "/v1/sync", status: 401, json: #"{"error": {"code": "signature_stale", "reason": "Request refused: this device's clock is off by more than a minute.", "args": {}, "retry_after_s": null}}"#)
        await a.networkChanged()
        #expect(a.refusalLine != nil && requests(f, to: "/v1/fleet").count == first)
        await a.networkChanged()
        try await until("the reconnection's read of the snapshot") { requests(f, to: "/v1/fleet").count == first + 1 }
    }

    /// The app's own tick carries the fleet's (C2.4): a quiet fleet is read again 30 s after its last read. A read hera is
    /// slow to answer holds up no tick, and no tick starts the fleet's reads again while those before have not ended; but
    /// the fleet's clock moves at every tick meanwhile (F2 of the dashboard's whole-branch review), so that its ages go on
    /// and, 91 s after the last good read, every value is grey, with the snapshot's read still on its way.
    @Test(.timeLimit(.minutes(2))) func theTicksReadAQuietFleetAndASlowReadHoldsUpNoTickAndNotTheFleetsClock() async throws {
        let clock = TestClock(), ticks = Ticks(), f = fake { clock.now }
        let held = Holding(f, holding: "/v1/fleet", after: 1, accepting: true)
        let a = try await launched(platform(held, now: { clock.now }, sleep: { _ in try await ticks.sleep() }))
        try await inFrontAndFollowing(a, f)
        try await ticks.sleeping()
        let fleet = try #require(a.fleet)
        await fleet.show(.fleet)                                              // the first read goes through
        clock.advance(29); try await ticks.step()
        #expect(fleet.ticks == 1 && requests(f, to: "/v1/fleet").count == 1)
        clock.advance(1); try await ticks.step()
        try await held.arrived()                                              // the tick's read, 30 s on, is held on its way
        clock.advance(1); try await ticks.step()
        clock.advance(1); try await ticks.step()                              // the app ticks on meanwhile, and the fleet's clock with it
        #expect(fleet.ticks == 4 && requests(f, to: "/v1/fleet").count == 2 && fleet.readAt == fleetT0)
        #expect(fleet.clock(now: clock.now)?.old == false && fleet.clock(now: clock.now)?.ran == 32)
        clock.advance(58); try await ticks.step()                             // 90 s after the last good read: not yet old
        #expect(fleet.ticks == 5 && fleet.clock(now: clock.now)?.old == false)
        clock.advance(1); try await ticks.step()                              // 91 s, the read still held: every value is grey
        #expect(fleet.ticks == 6 && fleet.clock(now: clock.now)?.old == true)
        #expect(requests(f, to: "/v1/fleet").count == 2 && fleet.readAt == fleetT0)
        held.release()
        try await until("the released read to be kept") { fleet.readAt == clock.now }
        clock.advance(1); try await ticks.step()
        #expect(fleet.ticks == 7 && fleet.clock(now: clock.now)?.old == false)
        await a.background()
    }
}

// MARK: The details and a digest (C1.6)

extension FleetAppContractTests {
    /// Review Focus 3, and C1.6's own test for what the details hold: a last response, the members, the decisions and a
    /// digest are in memory, none of their texts is in the store or the outbox, and a digest on its way at the purge keeps
    /// nothing. The first two requests to the steward's path go through (its detail, then a digest); the third is held.
    @Test func theDetailsAndADigestNeverReachTheStoreAndALateDigestKeepsNothing() async throws {
        let directory = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: directory) }
        let clock = TestClock(), f = fake { clock.now }
        let held = Holding(f, holding: "/v1/stewards/nix-steward", after: 2, accepting: true)
        let a = try await launched(platform(held, directory: directory, now: { clock.now }))
        try await inFrontAndFollowing(a, f)
        let fleet = try #require(a.fleet)
        await fleet.show(.session(FleetIDs.positron)); await fleet.show(.steward("nix-steward"))
        await fleet.readDigest("nix-steward")
        #expect(fleet.sessionDetails[FleetIDs.positron]?.lastResponse?.text.contains("Precision is up") == true)
        #expect(fleet.stewardDetails["nix-steward"]?.members.map(\.name) == ["nix-1", "ares-1"])
        #expect(fleet.stewardDetails["nix-steward"]?.decisions.last?.option == "hold the rollout until Monday")
        guard case .text(let digest)? = fleet.digests["nix-steward"], digest.text.contains("Two workers idle") else {
            Issue.record("no digest held"); return
        }
        await a.syncRequested()
        let stored = try bytes(of: directory)
        for text in Self.fleetOnly { #expect(stored.range(of: Data(text.utf8)) == nil, "\(text)") }
        #expect(try a.outbox.all().isEmpty)
        let late = Task { await fleet.readDigest("nix-steward") }             // a second digest, held on its way
        try await held.arrived()
        await a.background()
        #expect(fleet.isEmpty)
        held.release(); await late.value
        #expect(fleet.isEmpty && fleet.digests.isEmpty && fleet.sessionDetails.isEmpty && fleet.stewardDetails.isEmpty)
        let after = try bytes(of: directory)
        for text in Self.fleetOnly { #expect(after.range(of: Data(text.utf8)) == nil, "\(text)") }
    }
}

/// Whether the main actor has been given up since a test queued a task behind itself, and whether it had been when the
/// fleet was emptied (`aPurgeEmptiesTheFleetBeforeItWaitsForAnything`).
@MainActor private final class Turn {
    var passed = false
    var passedAtEmptying: Bool?
}
