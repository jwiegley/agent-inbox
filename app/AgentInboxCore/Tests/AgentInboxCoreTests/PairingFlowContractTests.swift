import CryptoKit
import Foundation
import Synchronization
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// 2026-11-07T22:20:05Z, the fixtures' now; the invites expire 300 s later.
private let t0 = Date(timeIntervalSince1970: 1_794_090_005)

/// What `PairingFlowTests` leaves open about pairing (§13.1, §13.3; C4.4, C4.6, C6, C11.1; CC-29 to CC-32), as the rulings carry
/// it to Task 31: the probe before anything goes; the keys (fresh ones staged for a later pairing and after a reinstall, the
/// first pairing's own, a rekey's same `sig`); the polls signed with the keys hera holds, under the 202's id; hera's waiting
/// line beside the comparison code; the pairing in force kept until hera takes the new one, and kept when the new one fails;
/// once hera takes it, the pairing in force stopped before the new keys are kept, a revocation of it on its way ended first,
/// and a revocation its connection reported late reaching no later pairing (review 1 of Task 31); a commit that throws
/// retried, never dropped; hera's whole roster as the known devices; the rekey that ends on the new `roster` key, its 10
/// minutes, and its `faceid` alarm acknowledged and numbered on; the lines for a refusal, for no listener answering and for a
/// link the build refuses; a pairing link's route; and a link that comes while one runs.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20).
@MainActor @Suite struct PairingFlowContractTests {
    /// The pin of vector P1, the one `FakeGateway` covers in its comparison code.
    let pin = "2b985badf1bac8293f6b92e8c0acc1139bc5a5ecbbf97a6271dcf0d4f6c68af6"
    let code = "day6-mTEWr8OgGabwfPAjg"
    /// The device id `FakeGateway` gives every pairing.
    let paired = "7c1e2b9a40d3"
    let lan = HostPort(host: "192.168.1.10", port: 7444)

    func invite(env: String = "dev", code: String? = nil, exp: Int = 1_794_090_305) -> URL {
        URL(string: "agentinbox://pair?v=1&env=\(env)&gw=hera&code=\(code ?? self.code)&lan=192.168.1.10:7444&wg=10.100.0.1:7444&pin=\(pin)&exp=\(exp)")!
    }

    /// A pairing stored before the link, with `deviceId`, for the invite's gateway.
    func pairing(_ deviceId: String) -> Pairing {
        Pairing(
            gateway: "hera", env: .dev, lan: lan, wg: HostPort(host: "10.100.0.1", port: 7444), pin: pin, deviceId: deviceId,
            name: "Simulator", keysEnrolled: true)
    }

    struct Rig {
        let app: InboxApp
        let flow: PairingFlow
        let fake: FakeGateway
        /// `fake` behind `Holding`, which the app and the flow go through, when the rig holds a request on its way.
        let held: Holding?
        let secrets: any SecretStore
        let badge: BadgeLog
        let face: Enrolment
        let clock: PairingClock
        let sleeper: Sleeper
        let probe: ProbeLog
    }

    /// A flow over a new app on `FakeGateway`, in the Simulator's environment unless `env` says otherwise, whose LAN probe
    /// answers `reaches`; with `holding`, the `after + 1`th request to its path is held on its way (`Holding`).
    func rig(
        env: GatewayEnv = .dev, secrets: any SecretStore = MemorySecretStore(), face: Data? = Data([1, 2]), reaches: Bool = true,
        holding: (path: String, after: Int)? = nil, directory: URL? = nil
    ) throws -> Rig {
        let clock = PairingClock(t0), sleeper = Sleeper(), badge = BadgeLog(), enrolment = Enrolment(face)
        let fake = FakeGateway(now: { clock.now })
        let held = holding.map { Holding(fake, holding: $0.path, after: $0.after) }
        let transport: any HTTPTransport = if let held { held } else { fake }
        let platform = Platform(
            secrets: secrets, keyFactory: SoftwareKeyFactory(), transport: { _ in transport }, badge: badge,
            protector: NoProtection(), storeDirectory: directory, build: BuildReport(commit: "dev", profileExpiresAt: nil),
            deviceName: "Simulator", model: "iPhone17,1", os: "26.4", platformName: env == .dev ? "simulator" : "ios", env: env,
            biometryState: { enrolment.current }, now: { clock.now }, timeZone: .gmt, sleep: { try await sleeper.sleep($0) })
        let app = try InboxApp(platform: platform)
        let probe = ProbeLog(reaches: reaches, fake: fake)
        return Rig(
            app: app, flow: PairingFlow(app: app, probe: probe), fake: fake, held: held, secrets: secrets, badge: badge,
            face: enrolment, clock: clock, sleeper: sleeper, probe: probe)
    }

    func requests(_ fake: FakeGateway, to path: String) -> [HTTPRequest] {
        fake.requests.filter { $0.path == path }
    }

    /// The JSON body of the last `POST /v1/pair`.
    func pairBody(_ fake: FakeGateway) throws -> [String: Any] {
        let post = try #require(requests(fake, to: "/v1/pair").last)
        return try #require(try JSONSerialization.jsonObject(with: post.body) as? [String: Any])
    }

    /// The 65-byte point a pairing body's `sig_key` or `roster_key` spells in base64url.
    func point(_ body: [String: Any], _ key: String) throws -> Data {
        var text = try #require(body[key] as? String).replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        while !text.count.isMultiple(of: 4) { text += "=" }
        return try #require(Data(base64Encoded: text))
    }

    func keyId(_ request: HTTPRequest) -> String? {
        request.headers["Signature-Input"]?.firstMatch(of: /keyid="([^"]*)"/).map { String($0.1) }
    }

    /// Whether `request`'s signature verifies for the P-256 key whose point is `point` (C4.2).
    func signed(_ request: HTTPRequest, by point: Data) -> Bool {
        guard let input = request.headers["Signature-Input"], let digest = request.headers["Content-Digest"],
              let signature = request.headers["Signature"]
        else { return false }
        let base = RequestSigning.signatureBase(
            method: request.method, path: request.path, query: request.query, contentDigest: digest,
            params: String(input.dropFirst("inbox=".count)))
        return RequestSigning.verify(base: base, signatureHeader: signature, publicKeyX963: point)
    }

    /// A `GET /v1/sync` answer at `head`, with `roster` as its devices' JSON.
    func syncBody(roster: [String], head: Int = 0) -> String {
        #"""
        {"events": [], "next": \#(head), "head": \#(head), "more": false, "audit": {"records": [], "head": 0, "more": false, "base": {"seq": 0, "hash": "\#(String(repeating: "0", count: 64))"}}, "roster": [\#(roster.joined(separator: ", "))], "counts": {"unread": 0, "blocking": 0, "rest": 0, "badge": 0, "check": 0, "unreachable": {}}, "health": null, "server_time": "2026-11-07T22:20:05.000Z"}
        """#
    }

    /// An active device on the roster, its `roster` key's SHA-256 `rosterKey`.
    func device(_ id: String, rosterKey: String = String(repeating: "0", count: 64)) -> String {
        #"""
        {"device_id": "\#(id)", "name": "iPad", "platform": "ipados", "key_storage": "secure-enclave", "state": "active", "awaiting": [], "paired_at": "2026-11-07T22:00:00.000Z", "revoked_at": null, "approved_by": "terminal", "sig_key_sha256": "\#(String(repeating: "1", count: 64))", "roster_key_sha256": "\#(rosterKey)", "build": null}
        """#
    }

    func refusal(_ status: Int, _ code: String, _ reason: String) -> String {
        #"{"error": {"code": "\#(code)", "reason": "\#(reason)", "args": {}, "retry_after_s": null}}"#
    }

    func points(_ keys: DeviceKeys) -> [Data] {
        [keys.sig.publicKeyX963, keys.roster.publicKeyX963]
    }

    /// Waits, 2 ms at a time and for at most 60 s, until `ready` holds, for what the flow does in a task of its own. The bound
    /// only ends a test that would hang (F27).
    func until(_ ready: () -> Bool) async throws {
        let deadline = ContinuousClock.now + .seconds(60)
        while !ready() {
            try #require(ContinuousClock.now < deadline, "waited 60 s")
            try await Task.sleep(for: .milliseconds(2))
        }
    }

    /// Whether `happened` comes to hold within `bound`, looked at every 2 ms: for what must not happen while something waits.
    /// The flow does in microseconds what the bound gives it 200 ms for.
    func comesTrue(within bound: Duration = .milliseconds(200), _ happened: () throws -> Bool) async throws -> Bool {
        let deadline = ContinuousClock.now + bound
        while ContinuousClock.now < deadline {
            if try happened() { return true }
            try await Task.sleep(for: .milliseconds(2))
        }
        return try happened()
    }

    /// Whether hera has seen a poll of the later pairing, signed under the 202's device id.
    func polled(_ fake: FakeGateway) -> Bool {
        requests(fake, to: "/v1/sync").contains { keyId($0) == "\(paired).sig" }
    }

    // MARK: The probe and the keys (§13.1, CC-31)

    @Test func theProbeReachesForTheLANListenerBeforeAnythingGoes() async throws {
        let r = try rig()
        await r.flow.handle(invite())
        #expect(r.probe.asked == [lan] && r.probe.requestsSeen == [0])
        #expect(requests(r.fake, to: "/v1/pair").count == 1)
    }

    @Test func aFirstPairingPairsWithTheKeysTheRingHoldsForIt() async throws {
        let r = try rig()
        await r.flow.handle(invite())
        let body = try pairBody(r.fake)
        // The keys are the ring's at once, as made for the first pairing, and the call names its `sig` in its key id.
        #expect(try points(r.app.keys.current()) == [point(body, "sig_key"), point(body, "roster_key")])
        #expect(keyId(try #require(requests(r.fake, to: "/v1/pair").last)) == "pair:" + (try #require(body["sig_key"] as? String)))
        #expect(body["name"] as? String == "Simulator" && body["model"] as? String == "iPhone17,1" && body["os"] as? String == "26.4")
        #expect(body["code"] as? String == code && (body["build"] as? [String: Any])?["commit"] as? String == "dev")
    }

    @Test func aReinstallPairsWithFreshKeysNeverTheKeychainsOwn() async throws {
        // The keychain keeps keys a delete and reinstall left, which hera may hold; the store, new, keeps no pairing.
        let secrets = MemorySecretStore()
        let left = try KeyRing(store: secrets, factory: SoftwareKeyFactory()).current()
        let r = try rig(secrets: secrets)
        await r.flow.handle(invite())
        let body = try pairBody(r.fake)
        #expect(try point(body, "sig_key") != left.sig.publicKeyX963 && point(body, "roster_key") != left.roster.publicKeyX963)
        r.fake.confirmPairing()
        await r.flow.awaitConfirmation()
        #expect(try r.flow.step == .paired && points(r.app.keys.current()) == [point(body, "sig_key"), point(body, "roster_key")])
    }

    // MARK: Waiting for hera (C6.3)

    @Test func theWaitShowsHerasLineBesideTheCode() async throws {
        let r = try rig()
        await r.flow.handle(invite())
        guard case .confirm(let code) = r.flow.step else { Issue.record("\(r.flow.step)"); return }
        #expect(r.flow.comparisonCode == code)
        r.fake.script("GET", "/v1/sync", status: 403, json: refusal(403, "device_pending", "Approve this device from an enrolled one."))
        r.sleeper.stopPolls(1)
        await r.flow.awaitConfirmation()
        #expect(r.flow.step == .waiting(line: "Approve this device from an enrolled one.") && r.flow.comparisonCode == code)
        // The attempt is left to a later call, which takes up the wait.
        r.fake.confirmPairing()
        await r.flow.awaitConfirmation()
        #expect(r.flow.step == .paired && r.flow.comparisonCode == nil)
    }

    @Test func pairedTakesTheDeviceAsTheAppsPairingAndShowsTheStream() async throws {
        let r = try rig()
        await r.flow.handle(invite())
        #expect(r.app.route == .stream && r.app.pairing == nil && r.app.client == nil)
        let body = try pairBody(r.fake)
        r.fake.confirmPairing()
        r.fake.script("GET", "/v1/sync", status: 403, json: refusal(403, "device_pending", "Confirm the code on hera."))
        await r.flow.awaitConfirmation()
        #expect(r.flow.step == .paired && r.app.route == .stream)
        #expect(try r.app.pairing == pairing(paired) && r.app.store.meta(.pairing, as: Pairing.self) == pairing(paired))
        #expect(r.app.client != nil && r.app.flow != nil && r.badge.requests == 1)
        #expect(try r.app.store.meta(.faceIDState, as: Data.self) == Data([1, 2]))
        // Out of front, the app shows the stream from the store, and the next foreground catches up.
        #expect(r.app.stream.title == "Inbox" && requests(r.fake, to: "/v1/stream").isEmpty)
        // Each poll is signed with the key the pairing posted, under the 202's device id (ruling 10b).
        let polls = requests(r.fake, to: "/v1/sync")
        let sig = try point(body, "sig_key")
        #expect(polls.count == 2 && polls.allSatisfy { keyId($0) == "\(paired).sig" && signed($0, by: sig) })
    }

    @Test func aPairingThatEndsInFrontCatchesUpAtOnce() async throws {
        let r = try rig()
        await r.app.launched()
        await r.app.foreground()
        #expect(r.app.route == .pairing && r.app.stream.title == "Inbox")
        await r.flow.handle(invite())
        r.fake.confirmPairing()
        await r.flow.awaitConfirmation()
        #expect(r.app.route == .stream && r.app.stream.title == "Inbox 11 · 2 on clio" && r.badge.requests == 1)
    }

    // MARK: A later pairing keeps the one in force until hera takes it (ruling 10b)

    /// An app paired as `aaaaaaaaaaaa` for the invite's gateway, launched, with the keys it enrolled; then the Face ID state
    /// its pairing saved, after the launch compared it, so that no `faceid` alarm makes the link a rekey.
    func laterRig(
        secrets: any SecretStore = MemorySecretStore(), holding: (path: String, after: Int)? = nil
    ) async throws -> (Rig, DeviceKeys) {
        let r = try rig(secrets: secrets, holding: holding)
        try r.app.store.setMeta(.pairing, pairing("aaaaaaaaaaaa"))
        let enrolled = try r.app.keys.current()
        await r.app.launched()
        try r.app.store.setMeta(.faceIDState, Data([9]))
        return (r, enrolled)
    }

    @Test func aLaterPairingStagesFreshKeysAndKeepsThePairingInForceUntilHeraTakesThem() async throws {
        let (r, enrolled) = try await laterRig()
        await r.flow.handle(invite())
        let body = try pairBody(r.fake)
        let staged = [try point(body, "sig_key"), try point(body, "roster_key")]
        #expect(staged[0] != enrolled.sig.publicKeyX963 && staged[1] != enrolled.roster.publicKeyX963)
        r.sleeper.stopPolls(1)
        await r.flow.awaitConfirmation()
        #expect(r.flow.step == .waiting(line: "Confirm the code on hera."))
        // Until hera takes the new keys, the pairing in force, its keys and its client stay as they were.
        #expect(try r.app.store.meta(.pairing, as: Pairing.self) == pairing("aaaaaaaaaaaa") && r.app.pairing == pairing("aaaaaaaaaaaa"))
        #expect(try points(r.app.keys.current()) == points(enrolled))
        r.fake.confirmPairing()
        await r.flow.awaitConfirmation()
        #expect(r.flow.step == .paired && r.app.pairing == pairing(paired) && r.app.route == .stream)
        #expect(try points(r.app.keys.current()) == staged)
        let polls = requests(r.fake, to: "/v1/sync").filter { keyId($0) == "\(paired).sig" }
        #expect(polls.count == 2 && polls.allSatisfy { signed($0, by: staged[0]) })
    }

    @Test func aLaterPairingThatFailsLeavesThePairingInForce() async throws {
        let (r, enrolled) = try await laterRig()
        await r.flow.handle(invite())
        #expect(try r.app.store.meta(.faceIDState, as: Data.self) == Data([1, 2]))
        r.fake.script("GET", "/v1/sync", status: 401, json: refusal(401, "unknown_key", "Request refused: unknown key."))
        await r.flow.awaitConfirmation()
        #expect(r.flow.step == .failed(line: "Request refused: unknown key.") && r.flow.comparisonCode == nil)
        // The staged keys went, so that no commit adopts them, and Face ID's state saved for the pairing in force is back.
        try r.app.keys.commitPairing()
        #expect(try points(r.app.keys.current()) == points(enrolled))
        #expect(try r.app.store.meta(.pairing, as: Pairing.self) == pairing("aaaaaaaaaaaa") && r.app.pairing == pairing("aaaaaaaaaaaa"))
        #expect(try r.app.store.meta(.faceIDState, as: Data.self) == Data([9]))
    }

    @Test func aLaterPairingEndsTheConnectionOfThePairingItReplaces() async throws {
        let (r, _) = try await laterRig()
        let old = try #require(r.app.client)
        await r.flow.handle(invite())
        r.fake.confirmPairing()
        await r.flow.awaitConfirmation()
        #expect(r.flow.step == .paired && r.app.client !== old)
        // The old pairing's client signs nothing more: its token closed.
        let sent = r.fake.requests.count
        await #expect(throws: GatewayError.notPaired) { try await old.call(.openItems()) }
        #expect(r.fake.requests.count == sent)
    }

    @Test func aRevocationOfThePairingInForceLeavesALaterPairingToComplete() async throws {
        let (r, _) = try await laterRig()
        await r.flow.handle(invite())
        let body = try pairBody(r.fake)
        // hera revokes the pairing in force while John walks to the terminal: its keys go and the store is wiped.
        r.fake.script("GET", "/v1/sync", status: 403, json: refusal(403, "device_revoked", "This device was revoked."))
        await r.app.networkChanged()
        #expect(try r.app.route == .pairing && r.app.pairing == nil && r.app.store.meta(.pairing, as: Pairing.self) == nil)
        r.fake.confirmPairing()
        await r.flow.awaitConfirmation()
        #expect(r.flow.step == .paired && r.app.route == .stream && r.app.pairing == pairing(paired))
        #expect(try points(r.app.keys.current()) == [point(body, "sig_key"), point(body, "roster_key")])
        #expect(try r.app.store.meta(.faceIDState, as: Data.self) == Data([1, 2]) && r.app.store.meta(.knownDevices, as: [String].self) == [])
    }

    @Test func anAttemptThatFailsAfterARevocationPutsNoFaceIDStateIntoTheWipedStore() async throws {
        let (r, _) = try await laterRig()
        await r.flow.handle(invite())
        r.fake.script("GET", "/v1/sync", status: 403, json: refusal(403, "device_revoked", "This device was revoked."))
        await r.app.networkChanged()
        r.fake.script("GET", "/v1/sync", status: 401, json: refusal(401, "unknown_key", "Request refused: unknown key."))
        await r.flow.awaitConfirmation()
        #expect(r.flow.step == .failed(line: "Request refused: unknown key."))
        // The wipe took the state the revoked pairing saved; the attempt gives back nothing of it.
        #expect(try r.app.store.meta(.faceIDState, as: Data.self) == nil)
    }

    // MARK: The pairing in force as hera takes a later one (ruling 10b; review 1 of Task 31)

    /// A later pairing in front, on `Holding`: the foreground's sync went, and the live loop's first is held on its way, so
    /// that the connection of the pairing in force cannot stop, nor a revocation of it get past `stopTalking()`, until the
    /// test lets that sync through. Also the `sig` record the keychain holds for the pairing in force.
    func heldLiveRig() async throws -> (Rig, Holding, Data?) {
        let (r, _) = try await laterRig(holding: ("/v1/sync", 1))
        let held = try #require(r.held)
        // A foreground compares Face ID's enrolment with the one the pairing saved, as a launch does (F24): the enrolment is the
        // saved one, so that no `faceid` alarm makes the link a rekey.
        r.face.change(to: Data([9]))
        await r.app.foreground()
        try await held.arrived()
        return (r, held, try r.secrets.read(KeySlot.sig.rawValue))
    }

    /// Whether the later pairing has been kept: `.paired`, or the keychain's `sig` record no longer `enrolled`'s.
    func kept(_ r: Rig, over enrolled: Data?) throws -> Bool {
        try r.flow.step == .paired || r.secrets.read(KeySlot.sig.rawValue) != enrolled
    }

    @Test func aRevocationOnItsWayWhenHeraTakesALaterPairingEndsBeforeTheKeysAreKept() async throws {
        let (r, held, enrolled) = try await heldLiveRig()
        await r.flow.handle(invite())
        let body = try pairBody(r.fake)
        let staged = [try point(body, "sig_key"), try point(body, "roster_key")]
        // hera revokes the pairing in force, whose revocation waits in `stopTalking()` for the live loop.
        r.fake.script("GET", "/v1/sync", status: 403, json: refusal(403, "device_revoked", "This device was revoked."))
        let revoking = Task { await r.app.networkChanged() }
        try await until { r.app.route == .pairing && r.app.pairing == nil }
        // Meanwhile hera takes the later pairing: its keys wait for the revocation's discard and wipe.
        r.fake.confirmPairing()
        let waiting = Task { await r.flow.awaitConfirmation() }
        try await until { polled(r.fake) }
        #expect(try await !comesTrue { try kept(r, over: enrolled) })
        held.release()
        await revoking.value
        await waiting.value
        // The keys hera took and the pairing kept for them outlast the revocation, which discarded only the revoked keys.
        #expect(r.flow.step == .paired && r.app.route == .stream && r.app.pairing == pairing(paired))
        #expect(try r.app.store.meta(.pairing, as: Pairing.self) == pairing(paired) && points(r.app.keys.current()) == staged)
        #expect(try r.app.store.meta(.keysToDiscard, as: Bool.self) == nil)
        let last = try #require(requests(r.fake, to: "/v1/sync").last)
        #expect(keyId(last) == "\(paired).sig" && signed(last, by: staged[0]))
    }

    @Test func aLaterPairingIsKeptOnlyOnceTheConnectionItReplacesHasStopped() async throws {
        let (r, held, enrolled) = try await heldLiveRig()
        await r.flow.handle(invite())
        let body = try pairBody(r.fake)
        r.fake.confirmPairing()
        let waiting = Task { await r.flow.awaitConfirmation() }
        try await until { polled(r.fake) }
        // A sync of the pairing in force is on its way: whatever it does as it ends, as wipe the store at a revocation it
        // meets, it does before the keys hera took are committed and the pairing kept.
        #expect(try await !comesTrue { try kept(r, over: enrolled) })
        held.release()
        await waiting.value
        #expect(r.flow.step == .paired && r.app.route == .stream && r.app.pairing == pairing(paired))
        #expect(try points(r.app.keys.current()) == [point(body, "sig_key"), point(body, "roster_key")])
        #expect(try r.app.store.meta(.pairing, as: Pairing.self) == pairing(paired))
    }

    @Test func aRevocationTheReplacedConnectionReportedLateRevokesNoLaterPairing() async throws {
        let (r, held, enrolled) = try await heldLiveRig()
        await r.flow.handle(invite())
        let body = try pairBody(r.fake)
        let staged = [try point(body, "sig_key"), try point(body, "roster_key")]
        // Two syncs meet hera's revocation of the pairing in force. The engine wipes the store at each and then reports it;
        // the badge holds both reports until both are ready, and the main actor takes neither until both are on their way.
        // So the app takes the first, which revokes and waits for the live loop, with the second queued behind it.
        r.badge.holdClearings()
        for _ in 0..<2 {
            r.fake.script("GET", "/v1/sync", status: 403, json: refusal(403, "device_revoked", "This device was revoked."))
        }
        let revoking = [Task { await r.app.networkChanged() }, Task { await r.app.networkChanged() }]
        try await until { r.badge.heldClearings == 2 }
        r.badge.releaseClearings()
        usleep(50_000)
        try await until { r.app.route == .pairing && r.app.pairing == nil }
        r.fake.confirmPairing()
        let waiting = Task { await r.flow.awaitConfirmation() }
        try await until { polled(r.fake) }
        #expect(try await !comesTrue { try kept(r, over: enrolled) })
        // hera's confirmation goes first once the revocation ends; the second report comes after, from a connection gone.
        held.release()
        for task in revoking { await task.value }
        await waiting.value
        #expect(r.flow.step == .paired && r.app.route == .stream && r.app.pairing == pairing(paired) && r.app.client != nil)
        #expect(try r.app.store.meta(.pairing, as: Pairing.self) == pairing(paired) && points(r.app.keys.current()) == staged)
    }

    @Test func aLinkWhileTheKeysHeraTookAreKeptIsLeftAlone() async throws {
        let secrets = FlakySecrets()
        let (r, _) = try await laterRig(secrets: secrets)
        await r.flow.handle(invite())
        let body = try pairBody(r.fake)
        secrets.failSigWrites(1)
        r.fake.confirmPairing()
        r.sleeper.holdNextPoll()
        let waiting = Task { await r.flow.awaitConfirmation() }
        try await until { r.sleeper.holding }
        // hera took the device and its commit threw: a link now replaces nothing, so the keys hera holds are never dropped.
        await r.flow.handle(invite(code: "AAAAAAAAAAAAAAAAAAAAAA"))
        #expect(requests(r.fake, to: "/v1/pair").count == 1)
        r.sleeper.release()
        await waiting.value
        #expect(try r.flow.step == .paired && points(r.app.keys.current()) == [point(body, "sig_key"), point(body, "roster_key")])
    }

    @Test func aCommitThatThrowsIsRetriedNeverDropped() async throws {
        let secrets = FlakySecrets()
        let r = try rig(secrets: secrets)
        try r.app.store.setMeta(.pairing, pairing("aaaaaaaaaaaa"))
        _ = try r.app.keys.current()
        await r.flow.handle(invite())
        let body = try pairBody(r.fake)
        secrets.failSigWrites(2)
        r.fake.confirmPairing()
        await r.flow.awaitConfirmation()
        // Two commits threw, each followed by a 2 s wait; the third adopted the keys hera holds.
        #expect(r.flow.step == .paired && r.sleeper.waits.filter { $0 == .seconds(2) }.count == 2)
        #expect(try points(r.app.keys.current()) == [point(body, "sig_key"), point(body, "roster_key")])
        #expect(r.app.pairing == pairing(paired))
    }

    @Test func aPairingKnowsHerasWholeRoster() async throws {
        let r = try rig()
        try r.app.store.setMeta(.pairing, pairing("aaaaaaaaaaaa"))
        try r.app.store.setMeta(.knownDevices, ["aaaaaaaaaaaa"])
        _ = try r.app.keys.current()
        await r.app.launched()
        await r.flow.handle(invite())
        let roster = [device("aaaaaaaaaaaa"), device("bbbbbbbbbbbb"), device(paired)]
        r.fake.confirmPairing()
        r.fake.script("GET", "/v1/sync", status: 200, json: syncBody(roster: roster))
        await r.flow.awaitConfirmation()
        #expect(r.flow.step == .paired)
        #expect(try r.app.store.meta(.knownDevices, as: [String].self) == ["7c1e2b9a40d3", "aaaaaaaaaaaa", "bbbbbbbbbbbb"])
        // The next sync's roster raises no `unseen` for a device enrolled before the pairing.
        r.fake.script("GET", "/v1/sync", status: 200, json: syncBody(roster: roster, head: 1012))
        await r.app.networkChanged()
        #expect(try r.app.store.alarms().isEmpty)
    }

    // MARK: A rekey (C6.4, C6.5, §13.3)

    /// An app paired as `paired` whose Face ID enrolment changed since: `launched()` raised `faceid`.
    func rekeyRig() async throws -> (Rig, DeviceKeys) {
        let r = try rig(face: Data([2]))
        try r.app.store.setMeta(.pairing, pairing(paired))
        try r.app.store.setMeta(.faceIDState, Data([1]))
        let enrolled = try r.app.keys.current()
        await r.app.launched()
        #expect(r.app.alarms.map(\.id) == ["faceid"])
        return (r, enrolled)
    }

    @Test func aRekeyKeepsTheSigAndEndsOnceTheRosterHoldsTheNewRosterKey() async throws {
        let (r, enrolled) = try await rekeyRig()
        await r.flow.handle(invite())
        let body = try pairBody(r.fake)
        let post = try #require(requests(r.fake, to: "/v1/pair").last)
        #expect(body["rekey"] as? String == paired && keyId(post) == "\(paired).sig" && signed(post, by: enrolled.sig.publicKeyX963))
        let rosterKey = try point(body, "roster_key")
        #expect(try point(body, "sig_key") == enrolled.sig.publicKeyX963 && rosterKey != enrolled.roster.publicKeyX963)
        // hera keeps the device active: its syncs succeed, with the old roster key until the terminal confirms.
        r.fake.confirmPairing()
        r.fake.script("GET", "/v1/sync", status: 200, json: syncBody(roster: [device(paired)]))
        r.sleeper.stopPolls(1)
        await r.flow.awaitConfirmation()
        #expect(r.flow.step == .waiting(line: "Confirm the code on hera."))
        r.fake.script("GET", "/v1/sync", status: 200, json: syncBody(roster: [device(paired, rosterKey: SHA256.hash(data: rosterKey).hex)]))
        await r.flow.awaitConfirmation()
        #expect(r.flow.step == .paired && r.app.route == .stream && r.app.pairing == pairing(paired))
        #expect(try r.app.keys.current().sig.publicKeyX963 == enrolled.sig.publicKeyX963 && r.app.keys.current().roster.publicKeyX963 == rosterKey)
        // The alarm is acknowledged, the new enrolment saved, and a rekey leaves the known devices alone.
        #expect(try r.app.alarms.isEmpty && r.app.store.alarms().map(\.id) == ["faceid"])
        #expect(try r.app.store.meta(.faceIDState, as: Data.self) == Data([2]) && r.app.store.meta(.knownDevices, as: [String].self) == nil)
        // A change of Face ID after the rekey raises an alarm of its own (ruling carried to Task 31).
        r.face.change(to: Data([3]))
        await r.app.launched()
        #expect(r.app.alarms.map(\.id) == ["faceid:1"])
    }

    @Test func aRekeyHeraNeverConfirmsEndsTenMinutesAfterItsPost() async throws {
        let (r, _) = try await rekeyRig()
        await r.flow.handle(invite())
        r.fake.confirmPairing()
        r.fake.script("GET", "/v1/sync", status: 200, json: syncBody(roster: [device(paired)]))
        r.sleeper.stopPolls(1)
        await r.flow.awaitConfirmation()
        #expect(r.flow.step == .waiting(line: "Confirm the code on hera."))
        let polls = requests(r.fake, to: "/v1/sync").count
        r.clock.advance(by: 600)
        await r.flow.awaitConfirmation()
        #expect(r.flow.step == .failed(line: "Pairing code invalid or expired: run agent-inbox pair again."))
        #expect(requests(r.fake, to: "/v1/sync").count == polls && r.app.alarms.map(\.id) == ["faceid"])
        #expect(try r.app.store.meta(.faceIDState, as: Data.self) == Data([1]))
    }

    @Test func aFaceIDAlarmJohnAcknowledgedStillMakesTheLinkARekey() async throws {
        let (r, _) = try await rekeyRig()
        try r.app.store.acknowledge(alarmId: "faceid", at: WireTime(date: t0))
        await r.flow.handle(invite())
        #expect(try pairBody(r.fake)["rekey"] as? String == paired)
    }

    @Test func aLinkForAnotherGatewayIsNoRekey() async throws {
        let (r, _) = try await rekeyRig()
        try r.app.store.setMeta(.pairing, Pairing(
            gateway: "hera", env: .dev, lan: lan, wg: HostPort(host: "10.100.0.1", port: 7444),
            pin: String(repeating: "a", count: 64), deviceId: paired, name: "Simulator", keysEnrolled: true))
        await r.flow.handle(invite())
        #expect(try pairBody(r.fake)["rekey"] is NSNull)
    }

    // MARK: Lines (C4.6, C11.1, appendix A)

    @Test func linksTheBuildRefusesSendNothing() async throws {
        let device = try rig(env: .prod)
        await device.flow.handle(invite(env: "dev"))
        #expect(device.flow.step == .failed(line: "This code is for the development gateway."))
        let r = try rig()
        await r.flow.handle(invite(code: "short"))
        #expect(r.flow.step == .failed(line: "Pairing code invalid or expired: run agent-inbox pair again."))
        await r.flow.handle(invite(exp: 1_794_090_005))
        #expect(r.flow.step == .failed(line: "Pairing code invalid or expired: run agent-inbox pair again."))
        #expect(device.fake.requests.isEmpty && r.fake.requests.isEmpty && device.probe.asked.isEmpty && r.probe.asked.isEmpty)
    }

    @Test func herasRefusalIsShownAsItStandsAndTheStagedKeysGo() async throws {
        let r = try rig()
        try r.app.store.setMeta(.pairing, pairing("aaaaaaaaaaaa"))
        let enrolled = try r.app.keys.current()
        r.fake.script("POST", "/v1/pair", status: 401, json: refusal(401, "pair_code_invalid", "Pairing code invalid or expired: run agent-inbox pair again."))
        await r.flow.handle(invite())
        #expect(r.flow.step == .failed(line: "Pairing code invalid or expired: run agent-inbox pair again."))
        #expect(try points(r.app.keys.current()) == points(enrolled) && r.app.store.meta(.pairing, as: Pairing.self) == pairing("aaaaaaaaaaaa"))
    }

    @Test func noListenerAnsweringSaysWhy() async throws {
        func failed(reaches: Bool, _ errors: [(Listener, TransportError)]) async throws -> PairingStep {
            let r = try rig(reaches: reaches)
            for (listener, error) in errors { r.fake.fail(listener, with: error, times: 1) }
            await r.flow.handle(invite())
            return r.flow.step
        }
        let local = "Allow Local Network for Agent Inbox in Settings to reach hera at home."
        let silent = "Pairing failed: hera did not answer", foreign = "Pairing failed: certificate does not match the code"
        #expect(try await failed(reaches: false, [(.lan, .notConnected), (.wg, .notConnected)]) == .failed(line: local))
        #expect(try await failed(reaches: true, [(.lan, .notConnected), (.wg, .notConnected)]) == .failed(line: silent))
        // The pairing call goes once: a request that may have reached hera is not sent to the other listener.
        #expect(try await failed(reaches: true, [(.lan, .lost)]) == .failed(line: silent))
        #expect(try await failed(reaches: false, [(.lan, .notConnected), (.wg, .pinMismatch)]) == .failed(line: foreign))
        #expect(try await failed(reaches: true, [(.lan, .pinMismatch), (.wg, .notConnected)]) == .failed(line: foreign))
    }

    /// A poll no listener answers is asked again 2 s on, as long as hera keeps the pending device, and only the 10 minutes
    /// end the wait (ruling on Task 31's polls, Task 35b; this test pinned the end at the first such poll before it).
    @Test func aPollNoListenerAnswersIsAskedAgainUntilTenMinutesAfterThePost() async throws {
        let r = try rig()
        try r.app.store.setMeta(.pairing, pairing("aaaaaaaaaaaa"))
        _ = try r.app.keys.current()
        await r.flow.handle(invite())
        guard case .confirm(let code) = r.flow.step else { Issue.record("\(r.flow.step)"); return }
        let body = try pairBody(r.fake)
        // A blip of the network: the wait goes on, the code still shown, and its next poll asks again.
        r.fake.fail(.lan, with: .notConnected, times: 1)
        r.fake.fail(.wg, with: .lost, times: 1)
        r.sleeper.stopPolls(1)
        await r.flow.awaitConfirmation()
        #expect(r.flow.step == .confirm(code: code) && r.flow.comparisonCode == code)
        r.fake.confirmPairing()
        await r.flow.awaitConfirmation()
        #expect(try r.flow.step == .paired && points(r.app.keys.current()) == [point(body, "sig_key"), point(body, "roster_key")])

        let s = try rig()
        try s.app.store.setMeta(.pairing, pairing("aaaaaaaaaaaa"))
        let enrolled = try s.app.keys.current()
        await s.flow.handle(invite())
        s.fake.fail(.lan, with: .notConnected, times: 1)
        s.fake.fail(.wg, with: .notConnected, times: 1)
        s.sleeper.stopPolls(1)
        await s.flow.awaitConfirmation()
        s.clock.advance(by: 600)
        await s.flow.awaitConfirmation()
        #expect(s.flow.step == .failed(line: "Pairing code invalid or expired: run agent-inbox pair again."))
        #expect(try points(s.app.keys.current()) == points(enrolled))
    }

    // MARK: Links (§3.3, C6.1)

    @Test func aPairingLinkShowsPairingAndRunsTheFlow() async throws {
        let r = try rig()
        try r.app.store.setMeta(.pairing, pairing("aaaaaaaaaaaa"))
        _ = try r.app.keys.current()
        await r.app.launched()
        // Without a flow a pairing link changes nothing.
        await r.app.open(invite())
        #expect(r.app.route == .stream && r.fake.requests.isEmpty)
        r.app.pairingFlow = r.flow
        defer { r.app.pairingFlow = nil }
        r.sleeper.stopPolls(1)
        await r.app.open(invite())
        // The device keeps a pairing, so the link waits for John's Replace (ruling on Task 31's links, Task 35b).
        await r.app.answerPairingLink(invite(), replace: true)
        #expect(r.app.route == .pairing && r.flow.step == .waiting(line: "Confirm the code on hera."))
        r.fake.confirmPairing()
        await r.flow.awaitConfirmation()
        #expect(r.app.route == .stream && r.app.pairing == pairing(paired))
    }

    @Test func theSameLinkAgainIsLeftAloneAndAnotherReplacesTheAttempt() async throws {
        let r = try rig()
        try r.app.store.setMeta(.pairing, pairing("aaaaaaaaaaaa"))
        _ = try r.app.keys.current()
        await r.flow.handle(invite())
        let first = try pairBody(r.fake)
        await r.flow.handle(invite())
        #expect(requests(r.fake, to: "/v1/pair").count == 1)
        let other = invite(code: "AAAAAAAAAAAAAAAAAAAAAA")
        await r.flow.handle(other)
        let second = try pairBody(r.fake)
        #expect(requests(r.fake, to: "/v1/pair").count == 2 && second["code"] as? String == "AAAAAAAAAAAAAAAAAAAAAA")
        #expect(try point(second, "sig_key") != point(first, "sig_key"))
        r.fake.confirmPairing()
        await r.flow.awaitConfirmation()
        #expect(try r.flow.step == .paired && points(r.app.keys.current()) == [point(second, "sig_key"), point(second, "roster_key")])
    }

    @Test func anAttemptThatReplacedAnotherGivesBackFaceIDsStateWhenItFails() async throws {
        let (r, enrolled) = try await laterRig()
        await r.flow.handle(invite())
        await r.flow.handle(invite(code: "AAAAAAAAAAAAAAAAAAAAAA"))
        #expect(try r.app.store.meta(.faceIDState, as: Data.self) == Data([1, 2]))
        r.fake.script("GET", "/v1/sync", status: 401, json: refusal(401, "unknown_key", "Request refused: unknown key."))
        await r.flow.awaitConfirmation()
        #expect(r.flow.step == .failed(line: "Request refused: unknown key."))
        // The state the pairing in force saved, not the one the replaced attempt stored, and the keys it enrolled.
        #expect(try r.app.store.meta(.faceIDState, as: Data.self) == Data([9]) && points(r.app.keys.current()) == points(enrolled))
    }

    // MARK: The pairing's edges (rulings on Task 31, Task 35b)

    @Test func aLinkThatDoesNotParseLeavesTheAttemptInFlight() async throws {
        let r = try rig()
        await r.flow.handle(invite())
        guard case .confirm(let code) = r.flow.step else { Issue.record("\(r.flow.step)"); return }
        let body = try pairBody(r.fake)
        // A malformed code and an expired one, opened while John compares the code: the attempt goes on as it was.
        await r.flow.handle(invite(code: "short"))
        await r.flow.handle(invite(exp: 1_794_090_005))
        #expect(r.flow.step == .confirm(code: code) && r.flow.comparisonCode == code)
        #expect(requests(r.fake, to: "/v1/pair").count == 1)
        r.fake.confirmPairing()
        await r.flow.awaitConfirmation()
        #expect(try r.flow.step == .paired && points(r.app.keys.current()) == [point(body, "sig_key"), point(body, "roster_key")])
    }

    @Test func keysARevocationCouldNotDiscardGoBeforeAPairingTakesAny() async throws {
        // A revocation whose discard failed left its keys in the keychain and its note in the store, and no pairing.
        let secrets = MemorySecretStore()
        let left = try KeyRing(store: secrets, factory: SoftwareKeyFactory()).current()
        let r = try rig(secrets: secrets)
        try r.app.store.setMeta(.keysToDiscard, true)
        await r.flow.handle(invite())
        let body = try pairBody(r.fake)
        // The revoked keys went first, and the pairing took keys of the ring's own, made then.
        #expect(try r.app.store.meta(.keysToDiscard, as: Bool.self) == nil)
        #expect(try point(body, "sig_key") != left.sig.publicKeyX963 && point(body, "roster_key") != left.roster.publicKeyX963)
        #expect(try points(r.app.keys.current()) == [point(body, "sig_key"), point(body, "roster_key")])
    }

    @Test func noLeftoverKeyIsDiscardedWhileACommitIsRetried() async throws {
        let secrets = FlakySecrets()
        let (r, _) = try await laterRig(secrets: secrets)
        await r.flow.handle(invite())
        let body = try pairBody(r.fake)
        // hera revokes the pairing in force while John walks to the terminal, and its keys cannot be discarded.
        secrets.failDeletes(1)
        r.fake.script("GET", "/v1/sync", status: 403, json: refusal(403, "device_revoked", "This device was revoked."))
        await r.app.networkChanged()
        let revoked = try secrets.read(KeySlot.sig.rawValue)
        #expect(try r.app.store.meta(.keysToDiscard, as: Bool.self) == true && revoked != nil)
        // hera takes the later pairing, whose commit throws and waits 2 s to try again: a foreground meanwhile discards
        // nothing, since the keychain may hold the keys hera took before their pairing is kept.
        secrets.failSigWrites(1)
        r.fake.confirmPairing()
        r.sleeper.holdNextPoll()
        let waiting = Task { await r.flow.awaitConfirmation() }
        try await until { r.sleeper.holding }
        await r.app.foreground()
        #expect(try secrets.read(KeySlot.sig.rawValue) == revoked && r.app.store.meta(.keysToDiscard, as: Bool.self) == true)
        r.sleeper.release()
        await waiting.value
        // Once the pairing is kept, its foreground lets the note go, and the keys hera took stay.
        #expect(try r.flow.step == .paired && points(r.app.keys.current()) == [point(body, "sig_key"), point(body, "roster_key")])
        #expect(try r.app.store.meta(.keysToDiscard, as: Bool.self) == nil)
    }

    @Test func aRekeyKeepsTheFlowAndTheUndoOfAWriteItTracks() async throws {
        let (r, _) = try await rekeyRig()
        await r.app.networkChanged()
        let flow = try #require(r.app.flow)
        let item = try #require(try r.app.store.item(id: "qna:2b3b5c56de32"))
        let held = await flow.write(.read, item: item)
        guard case .held(let holdId) = held else { Issue.record("\(held)"); return }
        #expect(flow.strip?.undoable == true)
        await r.flow.handle(invite())
        let rosterKey = try point(try pairBody(r.fake), "roster_key")
        r.fake.confirmPairing()
        r.fake.script("GET", "/v1/sync", status: 200, json: syncBody(roster: [device(paired, rosterKey: SHA256.hash(data: rosterKey).hex)]))
        await r.flow.awaitConfirmation()
        // The device, its `sig` and its listeners are the same: the connection stays, its flow with it, and the write's Undo.
        #expect(r.flow.step == .paired && r.app.route == .stream && r.app.flow === flow && flow.strip?.undoable == true)
        await r.app.undo()
        #expect(requests(r.fake, to: "/v1/holds/\(holdId)").count == 1 && flow.strip == nil)
    }

    @Test func aRevocationMetAsTheConnectionInForceEndsStillRunsItsCourse() async throws {
        let (r, enrolled) = try await laterRig()
        await r.flow.handle(invite())
        let body = try pairBody(r.fake)
        let staged = [try point(body, "sig_key"), try point(body, "roster_key")]
        // A sync of the pairing in force meets hera's revocation: the engine wipes the store and clears the badge, which is
        // held, so that its report comes once hera has taken the later pairing and the app is ending that connection.
        r.badge.holdClearings()
        r.fake.script("GET", "/v1/sync", status: 403, json: refusal(403, "device_revoked", "This device was revoked."))
        let revoking = Task { await r.app.networkChanged() }
        try await until { r.badge.heldClearings == 1 }
        r.fake.confirmPairing()
        let waiting = Task { await r.flow.awaitConfirmation() }
        try await until { polled(r.fake) && r.app.client == nil }
        r.badge.releaseClearings()
        await revoking.value
        await waiting.value
        // The revocation ran its course, its Positron text purged, before the keys hera took were kept, which stay.
        #expect(await r.app.positron.epoch == 1)
        #expect(r.flow.step == .paired && r.app.route == .stream && r.app.pairing == pairing(paired))
        #expect(try r.app.store.meta(.pairing, as: Pairing.self) == pairing(paired) && points(r.app.keys.current()) == staged)
        #expect(try points(r.app.keys.current()) != points(enrolled) && r.app.store.meta(.keysToDiscard, as: Bool.self) == nil)
    }

    // MARK: A link for another gateway (§13.1, §13.3; F7)

    /// An app paired as `aaaaaaaaaaaa` with a gateway whose pin is not the invite's, launched, with the keys it enrolled.
    func otherGatewayRig(directory: URL? = nil) async throws -> (Rig, DeviceKeys) {
        let r = try rig(directory: directory)
        try r.app.store.setMeta(.pairing, Pairing(
            gateway: "hera", env: .dev, lan: lan, wg: HostPort(host: "10.100.0.1", port: 7444), pin: String(repeating: "a", count: 64),
            deviceId: "aaaaaaaaaaaa", name: "Simulator", keysEnrolled: true))
        let enrolled = try r.app.keys.current()
        await r.app.launched()
        return (r, enrolled)
    }

    /// While a pairing is kept, a link whose pin is not the kept pairing's says so under the question, with the gateway and
    /// the listeners it names, as data; one with the kept pin asks the question alone.
    @Test func aLinkForAnotherGatewaySaysSoUnderTheQuestion() async throws {
        let (other, _) = try await otherGatewayRig()
        other.app.pairingFlow = other.flow
        defer { other.app.pairingFlow = nil }
        await other.app.open(invite())
        #expect(other.app.pairingLinkToConfirm == invite())
        #expect(other.app.pairingLinkWarning == Lines.differentGateway + "\n" + "hera · 192.168.1.10:7444 · 10.100.0.1:7444")
        #expect(Lines.differentGateway == "This code is for a different gateway. Replace the pairing only if you just ran agent-inbox pair on hera.")
        await other.app.answerPairingLink(invite(), replace: false)
        #expect(other.app.pairingLinkToConfirm == nil && other.app.pairingLinkWarning == nil)
        let (same, _) = try await laterRig()
        same.app.pairingFlow = same.flow
        defer { same.app.pairingFlow = nil }
        await same.app.open(invite())
        #expect(same.app.pairingLinkToConfirm == invite() && same.app.pairingLinkWarning == nil)
    }

    /// The first link that waits for John's answer stays until he gives it: a later one, even for another gateway, is let go,
    /// and asks nothing. Once he has answered, the next link asks.
    @Test func theFirstLinkWaitingForAnAnswerIsKept() async throws {
        let (r, _) = try await laterRig()
        r.app.pairingFlow = r.flow
        defer { r.app.pairingFlow = nil }
        let later = URL(string: "agentinbox://pair?v=1&env=dev&gw=mallory&code=\(code)&lan=192.168.1.66:7444&wg=10.100.0.66:7444&pin=\(String(repeating: "b", count: 64))&exp=1794090305")!
        await r.app.open(invite())
        await r.app.open(later)
        #expect(r.app.pairingLinkToConfirm == invite() && r.app.pairingLinkWarning == nil)
        await r.app.answerPairingLink(later, replace: false)
        #expect(r.app.pairingLinkToConfirm == invite())
        await r.app.answerPairingLink(invite(), replace: false)
        #expect(r.app.pairingLinkToConfirm == nil)
        await r.app.open(later)
        #expect(r.app.pairingLinkToConfirm == later)
        #expect(r.app.pairingLinkWarning == Lines.differentGateway + "\n" + "mallory · 192.168.1.66:7444 · 10.100.0.66:7444")
        #expect(requests(r.fake, to: "/v1/pair").isEmpty)
    }

    /// What the store holds of the gateway the device paired with before, with an outbox message, a draft, an audit
    /// checkpoint and a journal row of its own.
    func fill(_ r: Rig) async throws {
        await r.app.networkChanged()
        let chat = try #require(try r.app.store.item(id: "chat:48d63b54-1793914207"))
        try r.app.outbox.enqueueMessage(chat: chat, messageId: "m-queued", text: "Queued for hera.", givenAt: WireTime(date: t0), holdMs: 3000)
        try r.app.store.setDraft("A draft for hera.", chatId: chat.id)
        try r.app.store.setMeta(.audit, AuditCheckpoint(seq: 905, hash: String(repeating: "c", count: 64)))
        try r.app.store.record("a-journaled", kind: .answer, at: WireTime(date: t0))
        #expect(try !r.app.store.unreadItems().isEmpty && r.app.outbox.all().count == 1)
    }

    /// At the commit of a pairing whose pin is not the kept pairing's, nothing of the gateway the device leaves goes to the one
    /// it pairs with: the store, the outbox, the drafts, the audit checkpoint and the journal are wiped, as a revocation wipes
    /// them, and the Positron cache purged; the pairing, its Face ID state and hera's roster as the known devices are then kept.
    @Test func aPairingWithAnotherGatewayWipesTheStoreAtItsCommit() async throws {
        let (r, _) = try await otherGatewayRig()
        try await fill(r)
        await r.flow.handle(invite())
        // Until hera takes the device, the store stays as it was.
        r.sleeper.stopPolls(1)
        await r.flow.awaitConfirmation()
        #expect(try !r.app.store.unreadItems().isEmpty && r.app.outbox.all().count == 1)
        r.fake.confirmPairing()
        await r.flow.awaitConfirmation()
        #expect(r.flow.step == .paired && r.app.pairing == pairing(paired))
        #expect(try r.app.store.unreadItems().isEmpty && r.app.store.historyItems(since: WireTime(millis: 0)).isEmpty)
        #expect(try r.app.outbox.all().isEmpty && r.app.store.draft(chatId: "chat:48d63b54-1793914207") == nil)
        #expect(try r.app.store.meta(.audit, as: AuditCheckpoint.self) == nil && !r.app.store.contains("a-journaled"))
        #expect(try r.app.store.meta(.cursor, as: Int.self) == nil && r.app.store.meta(.lastSyncAt, as: WireTime.self) == nil)
        #expect(try r.app.store.meta(.pairing, as: Pairing.self) == pairing(paired) && r.app.store.meta(.knownDevices, as: [String].self) == [])
        #expect(try r.app.store.meta(.faceIDState, as: Data.self) == Data([1, 2]))
        #expect(await r.app.positron.epoch == 1)
        #expect(r.app.stream.displayedIDs.isEmpty && r.app.counts == nil && r.app.health == nil)
    }

    /// The re-review of slice B: the wipe for another gateway fails closed. When it throws, the attempt ends unpaired with
    /// `Lines.storeCouldNotOpen`, the new pairing is not kept, and nothing of the store goes to the gateway it would pair with.
    @Test func aWipeForAnotherGatewayThatFailsEndsTheAttemptUnpaired() async throws {
        let directory = FileManager.default.temporaryDirectory.appending(path: "PairingFlowContractTests-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: directory) }
        let (r, _) = try await otherGatewayRig(directory: directory)
        try await fill(r)
        // The store refuses to delete its items, as a database that cannot be written does.
        _ = try InboxStoreContractTests.sql(
            directory.appending(path: "inbox.sqlite").path(percentEncoded: false),
            "CREATE TRIGGER kept BEFORE DELETE ON item BEGIN SELECT RAISE(ABORT, 'kept'); END")
        await r.flow.handle(invite())
        r.fake.confirmPairing()
        await r.flow.awaitConfirmation()
        #expect(r.flow.step == .failed(line: Lines.storeCouldNotOpen))
        #expect(r.app.pairing == nil && r.app.client == nil)
        #expect(try r.app.store.meta(.pairing, as: Pairing.self) != pairing(paired))
        #expect(try !r.app.store.unreadItems().isEmpty && r.app.outbox.all().count == 1)
        let sent = r.fake.requests.count
        await r.app.foreground()
        #expect(r.fake.requests.count == sent, "nothing goes to the gateway it would have paired with")
        #expect(try r.app.outbox.all().count == 1)
        await r.app.background()
    }

    /// A pairing again with the same gateway, its pin the kept pairing's, keeps everything the store holds.
    @Test func aPairingWithTheSameGatewayKeepsTheStore() async throws {
        let (r, _) = try await laterRig()
        try await fill(r)
        await r.flow.handle(invite())
        r.fake.confirmPairing()
        await r.flow.awaitConfirmation()
        #expect(r.flow.step == .paired && r.app.pairing == pairing(paired))
        #expect(try !r.app.store.unreadItems().isEmpty && r.app.outbox.all().count == 1)
        #expect(try r.app.store.draft(chatId: "chat:48d63b54-1793914207") == "A draft for hera.")
        #expect(try r.app.store.meta(.audit, as: AuditCheckpoint.self)?.seq == 905 && r.app.store.contains("a-journaled"))
        #expect(await r.app.positron.epoch == 0)
    }

    /// The development gateway's link, its listeners on this Mac's loopback, pairs a Simulator build; a production code
    /// naming the loopback, or any listener outside hera's ranges, is `pair_code_invalid` and sends nothing.
    @Test func theDevelopmentGatewaysLoopbackLinkPairsAndNoOtherAddressDoes() async throws {
        func link(env: String, lan: String, wg: String) -> URL {
            URL(string: "agentinbox://pair?v=1&env=\(env)&gw=hera&code=\(code)&lan=\(lan)&wg=\(wg)&pin=\(pin)&exp=1794090305")!
        }
        let r = try rig()
        await r.flow.handle(link(env: "dev", lan: "127.0.0.1:7444", wg: "127.0.0.2:7444"))
        #expect(r.probe.asked == [HostPort(host: "127.0.0.1", port: 7444)] && requests(r.fake, to: "/v1/pair").count == 1)
        r.fake.confirmPairing()
        await r.flow.awaitConfirmation()
        #expect(r.flow.step == .paired && r.app.pairing?.lan == HostPort(host: "127.0.0.1", port: 7444))
        let device = try rig(env: .prod)
        await device.flow.handle(link(env: "prod", lan: "127.0.0.1:7443", wg: "10.100.0.1:7443"))
        #expect(device.flow.step == .failed(line: Lines.pairCodeInvalid))
        await device.flow.handle(link(env: "prod", lan: "192.168.1.10:7443", wg: "203.0.113.9:7443"))
        #expect(device.flow.step == .failed(line: Lines.pairCodeInvalid))
        #expect(device.fake.requests.isEmpty && device.probe.asked.isEmpty)
    }

    @Test func aPairingLinkWhileAPairingIsKeptAsksBeforeAnythingChanges() async throws {
        let (r, enrolled) = try await laterRig()
        r.app.pairingFlow = r.flow
        defer { r.app.pairingFlow = nil }
        let sent = r.fake.requests.count
        await r.app.open(invite())
        // Nothing goes, and nothing changes, until John answers `Replace this device's pairing?`.
        #expect(r.app.pairingLinkToConfirm == invite() && r.app.route == .stream && r.flow.step == .scan)
        #expect(try r.fake.requests.count == sent && r.probe.asked.isEmpty && points(r.app.keys.current()) == points(enrolled))
        // Cancel lets the link go.
        await r.app.answerPairingLink(invite(), replace: false)
        #expect(r.app.pairingLinkToConfirm == nil && r.app.route == .stream && r.fake.requests.count == sent)
        // Replace runs the flow on it.
        await r.app.open(invite())
        r.sleeper.stopPolls(1)
        await r.app.answerPairingLink(invite(), replace: true)
        #expect(r.app.pairingLinkToConfirm == nil && r.app.route == .pairing)
        #expect(r.flow.step == .waiting(line: "Confirm the code on hera.") && requests(r.fake, to: "/v1/pair").count == 1)
    }
}

// MARK: - Helpers

/// A clock a test moves.
final class PairingClock: Sendable {
    private let time: Mutex<Date>

    init(_ date: Date) {
        time = Mutex(date)
    }

    var now: Date {
        time.withLock { $0 }
    }

    func advance(by seconds: TimeInterval) {
        time.withLock { $0 += seconds }
    }
}

/// Face ID's enrolment, as `LAContext` would report it, which a test changes.
final class Enrolment: Sendable {
    private let state: Mutex<Data?>

    init(_ state: Data?) {
        self.state = Mutex(state)
    }

    var current: Data? {
        state.withLock { $0 }
    }

    func change(to state: Data?) {
        self.state.withLock { $0 = state }
    }
}

/// The platform's sleep. It records every wait; it ends at once, as a cancellation, every wait but the 2 s of a pairing's
/// poll or commit, so that the app's ticks and live loop stop at their first; a 2 s wait it ends or holds only when told,
/// else it passes at once.
final class Sleeper: Sendable {
    private struct State {
        var waits: [Duration] = []
        var stops = 0
        var holdNext = false
        var held: CheckedContinuation<Void, Never>?
    }

    private let state = Mutex(State())

    var waits: [Duration] {
        state.withLock { $0.waits }
    }

    /// Ends the next `n` 2 s waits.
    func stopPolls(_ n: Int) {
        state.withLock { $0.stops = n }
    }

    /// Holds the next 2 s wait until `release()`.
    func holdNextPoll() {
        state.withLock { $0.holdNext = true }
    }

    /// Whether a wait is held.
    var holding: Bool {
        state.withLock { $0.held != nil }
    }

    func release() {
        let held = state.withLock { state in
            defer { state.held = nil }
            return state.held
        }
        held?.resume()
    }

    func sleep(_ duration: Duration) async throws {
        enum Next { case stop, hold, pass }
        let next = state.withLock { state -> Next in
            state.waits.append(duration)
            guard duration == .seconds(2) else { return .stop }
            if state.stops > 0 {
                state.stops -= 1
                return .stop
            }
            guard state.holdNext else { return .pass }
            state.holdNext = false
            return .hold
        }
        switch next {
        case .stop: throw CancellationError()
        case .hold: await withCheckedContinuation { continuation in state.withLock { $0.held = continuation } }
        case .pass: await Task.yield()
        }
    }
}

/// The badge, which counts the requests for its permission, and holds each clearing of it while told to.
final class BadgeLog: BadgeSetter, Sendable {
    private struct State {
        var requests = 0
        var holdingClearings = false
        var held: [CheckedContinuation<Void, Never>] = []
    }

    private let state = Mutex(State())

    var requests: Int {
        state.withLock { $0.requests }
    }

    /// How many clearings are held.
    var heldClearings: Int {
        state.withLock { $0.held.count }
    }

    /// Holds each clearing of the badge from now on until `releaseClearings()`: the engine clears it at a revocation once it
    /// has wiped the store, and reports the revocation after.
    func holdClearings() {
        state.withLock { $0.holdingClearings = true }
    }

    /// Lets every clearing held go at once, and holds none from now on.
    func releaseClearings() {
        let held = state.withLock { state in
            state.holdingClearings = false
            defer { state.held = [] }
            return state.held
        }
        held.forEach { $0.resume() }
    }

    func set(_ count: Int) async {
        guard count == 0 else { return }
        await withCheckedContinuation { continuation in
            let holding = state.withLock { state in
                if state.holdingClearings { state.held.append(continuation) }
                return state.holdingClearings
            }
            if !holding { continuation.resume() }
        }
    }

    func requestAuthorization() async {
        state.withLock { $0.requests += 1 }
    }
}

/// The LAN probe: it answers `reaches`, and records each listener it is asked about and how many requests hera had seen by
/// then.
final class ProbeLog: LocalNetworkProbing, Sendable {
    let reaches: Bool
    let fake: FakeGateway
    private let log = Mutex<(asked: [HostPort], requestsSeen: [Int])>(([], []))

    init(reaches: Bool, fake: FakeGateway) {
        self.reaches = reaches
        self.fake = fake
    }

    var asked: [HostPort] {
        log.withLock { $0.asked }
    }

    var requestsSeen: [Int] {
        log.withLock { $0.requestsSeen }
    }

    func probe(_ endpoint: HostPort) async -> Bool {
        let seen = fake.requests.count
        log.withLock {
            $0.asked.append(endpoint)
            $0.requestsSeen.append(seen)
        }
        return reaches
    }
}

/// A `MemorySecretStore` whose next writes of `sig`, or next deletes, fail, as a keychain does while the device locks.
final class FlakySecrets: SecretStore, Sendable {
    struct Refused: Error {}

    private let secrets = MemorySecretStore()
    private let failures = Mutex(0)
    private let deleteFailures = Mutex(0)

    func failSigWrites(_ n: Int) {
        failures.withLock { $0 = n }
    }

    func failDeletes(_ n: Int) {
        deleteFailures.withLock { $0 = n }
    }

    func read(_ account: String) throws -> Data? {
        try secrets.read(account)
    }

    func write(_ account: String, _ data: Data) throws {
        let fail = account == "sig" && failures.withLock { failures in
            guard failures > 0 else { return false }
            failures -= 1
            return true
        }
        if fail { throw Refused() }
        try secrets.write(account, data)
    }

    func delete(_ account: String) throws {
        let fail = deleteFailures.withLock { failures in
            guard failures > 0 else { return false }
            failures -= 1
            return true
        }
        if fail { throw Refused() }
        try secrets.delete(account)
    }
}
