import Foundation
import Testing
@testable import AgentInboxCore
import AgentInboxFixtures

/// A Mac's pairing (C6.1, C4.6): by a link opened or pasted, its Debug build the development gateway's and its Release build
/// production's.
@MainActor @Suite struct MacPairingTests {
    let pin = "2b985badf1bac8293f6b92e8c0acc1139bc5a5ecbbf97a6271dcf0d4f6c68af6"
    /// The link `env`'s gateway prints: the development gateway's listens on this Mac's loopback, production's on hera's
    /// private addresses, since a production link naming the loopback is malformed (`HostPort.isAnAddressHeraCanHave`).
    func link(_ env: String) -> String {
        let (lan, wg) = env == "dev" ? ("127.0.0.1:7445", "127.0.0.1:7445") : ("192.168.1.10:7443", "10.100.0.1:7443")
        return "agentinbox://pair?v=1&env=\(env)&gw=hera&code=day6-mTEWr8OgGabwfPAjg&lan=\(lan)&wg=\(wg)&pin=\(pin)&exp=1794090305"
    }

    /// A Mac's flow over `fake`, run by `InboxApp.open(_:)` as the app's is; its sleep ends `awaitConfirmation()` after its
    /// first poll instead of polling a frozen clock for ever.
    func flow(_ fake: FakeGateway, env: GatewayEnv, platformName: String, keyFactory: any KeyFactory = SoftwareKeyFactory(),
              companionState: @escaping @Sendable () -> Data? = { nil }) throws -> PairingFlow {
        let p = Platform(secrets: MemorySecretStore(), keyFactory: keyFactory, transport: { _ in fake }, badge: Recorder(), protector: NoProtection(),
                         storeDirectory: nil, build: BuildReport(commit: "dev", profileExpiresAt: nil), deviceName: "Mac", model: "Mac16,10", os: "26.2",
                         platformName: platformName, env: env, biometryState: { nil }, companionState: companionState,
                         now: { Date(timeIntervalSince1970: 1_794_090_005) }, timeZone: .gmt, sleep: { _ in throw CancellationError() })
        let a = try InboxApp(platform: p)
        let f = PairingFlow(app: a, probe: Granted())
        a.pairingFlow = f
        return f
    }

    /// A paired Mac Debug build over `fake`, built as `InboxAppTests.app` builds its own: `prepare` runs on the store before
    /// `launched()` reads it.
    func app(_ fake: FakeGateway, keyFactory: any KeyFactory = SoftwareKeyFactory(), companionState: @escaping @Sendable () -> Data?,
             prepare: (InboxApp) throws -> Void) async throws -> InboxApp {
        let p = Platform(secrets: MemorySecretStore(), keyFactory: keyFactory, transport: { _ in fake }, badge: Recorder(), protector: NoProtection(),
                         storeDirectory: nil, build: BuildReport(commit: "dev", profileExpiresAt: nil), deviceName: "Mac", model: "Mac16,10", os: "26.2",
                         platformName: "macos", env: .dev, biometryState: { nil }, companionState: companionState,
                         now: { Date(timeIntervalSince1970: 1_794_090_005) }, timeZone: .gmt, sleep: { _ in throw CancellationError() })
        let a = try InboxApp(platform: p)
        try a.store.setMeta(.pairing, Pairing(gateway: "hera", env: .dev, lan: HostPort(host: "127.0.0.1", port: 7445),
            wg: HostPort(host: "127.0.0.1", port: 7445), pin: pin, deviceId: "7c1e2b9a40d3", name: "Mac", keysEnrolled: true))
        try prepare(a)
        await a.launched()
        return a
    }

    @Test func aPastedLinkIsTrimmedAndOtherTextIsNoPairingLink() {
        let l = link("dev")
        #expect(DeepLink.pastedPairingLink("  \(l)\n") == URL(string: l))
        #expect(DeepLink.pastedPairingLink("\t\(l)\r\n") == URL(string: l))
        #expect(DeepLink.pastedPairingLink("agentinbox://stream") == nil)
        #expect(DeepLink.pastedPairingLink("") == nil)
        #expect(DeepLink.pastedPairingLink("hera% agent-inbox --env dev pair --name Mac\n\(l)") == nil)
        #expect(DeepLink.pastedPairingLink(String(l.prefix(60)) + "\n" + String(l.dropFirst(60))) == nil)
    }
    @Test func pastedTextThatIsNoLinkSaysSo() async throws {
        let f = try flow(FakeGateway(now: { Date(timeIntervalSince1970: 1_794_090_005) }), env: .dev, platformName: "macos")
        await f.pasted("hello")
        #expect(f.step == .failed(line: "Not a pairing link."))
    }
    /// Text that is no link, pasted while an attempt runs, leaves the attempt as it is.
    @Test func pastedTextWhileAPairingRunsLeavesIt() async throws {
        let f = try flow(FakeGateway(now: { Date(timeIntervalSince1970: 1_794_090_005) }), env: .dev, platformName: "macos")
        await f.pasted(link("dev"))
        let step = f.step, code = f.comparisonCode
        await f.pasted("hello")
        #expect(f.step == step && f.comparisonCode == code && code != nil)
    }
    @Test func aPastedLinkPairsAsAnOpenedOneDoes() async throws {
        let fake = FakeGateway(now: { Date(timeIntervalSince1970: 1_794_090_005) })
        let f = try flow(fake, env: .dev, platformName: "macos")
        await f.pasted(" \(link("dev"))\n")
        // `InboxApp.open` ran `handle` and then one poll of `awaitConfirmation`, which FakeGateway answers `device_pending`.
        #expect(f.step == .waiting(line: "Confirm the code on hera.") && f.comparisonCode != nil)
        let pair = try #require(fake.requests.first { $0.path == "/v1/pair" })
        let body = try JSONSerialization.jsonObject(with: pair.body) as! [String: Any]
        #expect(body["platform"] as? String == "macos")
    }
    @Test func aMacDebugBuildRefusesAProductionCode() async throws {
        let f = try flow(FakeGateway(now: { Date(timeIntervalSince1970: 1_794_090_005) }), env: .dev, platformName: "macos")
        await f.handle(URL(string: link("prod"))!)
        #expect(f.step == .failed(line: "This code is for production: pair the Mac's Release build."))
    }
    @Test func aMacReleaseBuildRefusesADevelopmentCode() async throws {
        let f = try flow(FakeGateway(now: { Date(timeIntervalSince1970: 1_794_090_005) }), env: .prod, platformName: "macos")
        await f.handle(URL(string: link("dev"))!)
        #expect(f.step == .failed(line: "This code is for the development gateway."))
    }
    /// The gateway that answers the pairing must be the build's own, whatever the link said: a Release build whose link was
    /// edited, answered by the development gateway, stops, and keeps nothing.
    @Test func aReleaseBuildAnsweredByTheDevelopmentGatewayStops() async throws {
        let fake = FakeGateway(now: { Date(timeIntervalSince1970: 1_794_090_005) })   // it answers "env": "dev"
        let f = try flow(fake, env: .prod, platformName: "macos")
        await f.handle(URL(string: link("prod"))!)
        #expect(fake.requests.contains { $0.path == "/v1/pair" })
        #expect(f.step == .failed(line: Lines.codeForTheDevelopmentGateway))
        #expect(try f.app.store.meta(.pairing, as: Pairing.self) == nil && f.app.store.meta(.rosterGuard, as: RosterGuard.self) == nil)
    }
    @Test func aMacDeclaresItsGuardAndSavesItsState() async throws {
        let fake = FakeGateway(now: { Date(timeIntervalSince1970: 1_794_090_005) })
        let f = try flow(fake, env: .dev, platformName: "macos", keyFactory: GuardedSoftware(rosterGuard: .companion),
                         companionState: { Data([7]) })
        await f.handle(URL(string: link("dev"))!)
        let body = try JSONSerialization.jsonObject(with: fake.requests.last!.body) as! [String: Any]
        #expect(body["roster_guard"] as? String == "companion")
        #expect(try f.app.store.meta(.rosterGuard, as: RosterGuard.self) == .companion)
        #expect(try f.app.store.meta(.faceIDState, as: Data.self) == Data([7]))
    }
    @Test func aChangedWatchRaisesItsOwnLine() async throws {
        let a = try await app(FakeGateway(now: { Date(timeIntervalSince1970: 1_794_090_005) }), companionState: { Data([8]) }) {
            try $0.store.setMeta(.rosterGuard, RosterGuard.companion)
            try $0.store.setMeta(.faceIDState, Data([7]))
        }
        #expect(a.alarms.map(\.text) == ["Apple Watch changed: re-pair to approve or revoke devices"])
    }
    /// The roster's line for a key that could not sign after its guard's enrolment changed names that guard, as the alarm
    /// does: a Mac's Touch ID, or Apple Watch. Only the Watch's change is kept beside its alarm: Touch ID's kills the key.
    @Test func aMacsRosterNamesTheGuardThatChanged() async throws {
        for (rosterGuard, line) in [(RosterGuard.biometry, Lines.touchIDChanged), (.companion, Lines.appleWatchChanged)] {
            let a = try await app(FakeGateway(now: { Date(timeIntervalSince1970: 1_794_090_005) }),
                                  keyFactory: InboxAppContractTests.RosterCannotSignFactory(), companionState: { Data([8]) }) {
                try $0.store.setMeta(.rosterGuard, rosterGuard)
                try $0.store.setMeta(.faceIDState, Data([7]))
            }
            #expect(a.alarms.map(\.text) == [line])
            #expect(try a.store.meta(.companionChanged, as: Bool.self) == (rosterGuard == .companion ? true : nil))
            let roster = try #require(a.rosterModel())
            #expect(await !roster.resetBreaker() && roster.line == line)
        }
    }
    /// A Mac whose Watch changed and that can now make its `roster` key under the login password alone rekeys under it: the
    /// pair body declares it, and the store saves it.
    @Test func aMacsRekeyDeclaresAndSavesTheGuardItsNewKeyIsMadeUnder() async throws {
        let fake = FakeGateway(now: { Date(timeIntervalSince1970: 1_794_090_005) })
        let f = try flow(fake, env: .dev, platformName: "macos", keyFactory: RecordingGuards([.userPresence]),
                         companionState: { Data([8]) })
        try f.app.store.setMeta(.pairing, Pairing(gateway: "hera", env: .dev, lan: HostPort(host: "127.0.0.1", port: 7445),
            wg: HostPort(host: "127.0.0.1", port: 7445), pin: pin, deviceId: "7c1e2b9a40d3", name: "Mac", keysEnrolled: true))
        try f.app.store.setMeta(.rosterGuard, RosterGuard.companion)
        try f.app.store.setMeta(.faceIDState, Data([7]))
        await f.app.launched()
        #expect(f.app.alarms.map(\.text) == [Lines.appleWatchChanged])
        await f.handle(URL(string: link("dev"))!)
        let pair = try #require(fake.requests.last { $0.path == "/v1/pair" })
        let body = try JSONSerialization.jsonObject(with: pair.body) as! [String: Any]
        #expect(body["rekey"] as? String == "7c1e2b9a40d3" && body["roster_guard"] as? String == "user-presence")
        #expect(try f.app.store.meta(.rosterGuard, as: RosterGuard.self) == .userPresence)
    }
    /// A `roster` key under Apple Watch approval has no form that a change of the Mac's companions invalidates, so once the
    /// companions differ from those saved at pairing, now or at any time since, acknowledged or not, the roster's acts refuse
    /// before they sign: nothing reaches hera, and the roster shows the Watch's line, until a re-pairing. The change is kept
    /// beside the alarm, so that the refusal outlives the acknowledged alarm, which the retention prunes after 30 days.
    @Test func aChangedWatchStopsTheRosterBeforeItSigns() async throws {
        final class Companions: @unchecked Sendable { var state = Data([8]) }
        let companions = Companions()
        let fake = FakeGateway(now: { Date(timeIntervalSince1970: 1_794_090_005) })
        let a = try await app(fake, companionState: { companions.state }) {
            try $0.store.setMeta(.rosterGuard, RosterGuard.companion)
            try $0.store.setMeta(.faceIDState, Data([7]))
        }
        let other = Device(
            deviceId: "0a1b2c3d4e5f", name: "iPad", platform: "ipados", keyStorage: "secure-enclave", state: .pending,
            awaiting: ["device"], pairedAt: nil, revokedAt: nil, approvedBy: nil, sigKeySha256: String(repeating: "a", count: 64),
            rosterKeySha256: String(repeating: "b", count: 64), build: nil)
        let roster = try #require(a.rosterModel())
        func refusesAll() async throws {
            #expect(await !roster.approve(other) && roster.line == Lines.appleWatchChanged)
            #expect(await !roster.revoke(other) && roster.line == Lines.appleWatchChanged)
            #expect(await !roster.resetBreaker() && roster.line == Lines.appleWatchChanged)
            #expect(!fake.requests.contains { $0.path.hasPrefix("/v1/devices/") || $0.path == "/v1/breaker/reset" })
            #expect(try a.store.meta(.knownDevices, as: [String].self)?.contains(other.deviceId) != true)
        }
        try await refusesAll()
        // Acknowledged, and the companions back as they were saved: the change since the pairing still stops it.
        a.acknowledge(try #require(a.alarms.first))
        companions.state = Data([7])
        try await refusesAll()
        // Past the retention's window the acknowledged alarm is pruned, and the change still stops it.
        try a.store.prune(now: WireTime(date: Date(timeIntervalSince1970: 1_794_090_005 + 31 * 86_400)))
        #expect(try a.store.alarms().isEmpty && !a.faceIDChangedSincePairing)
        try await refusesAll()
        // A re-pairing, which saves the companions anew, is the way back.
        try a.faceIDEnrolmentReplaced()
        #expect(await roster.resetBreaker())
        #expect(fake.requests.filter { $0.path == "/v1/breaker/reset" }.count == 1)
    }
    /// The way back from a changed Watch is a rekey, however long the Mac waits for it (C6.4): once the acknowledged alarm
    /// is pruned, the change kept beside it still makes a pairing link for the same gateway a rekey, whose pair body names
    /// the device, where a plain pairing would enrol a second device and leave the first on hera's roster to revoke.
    @Test func aRekeyLinkAfterTheAlarmIsPrunedIsStillARekey() async throws {
        final class Companions: @unchecked Sendable { var state = Data([8]) }
        let companions = Companions()
        let fake = FakeGateway(now: { Date(timeIntervalSince1970: 1_794_090_005) })
        let f = try flow(fake, env: .dev, platformName: "macos", keyFactory: GuardedSoftware(rosterGuard: .companion),
                         companionState: { companions.state })
        try f.app.store.setMeta(.pairing, Pairing(gateway: "hera", env: .dev, lan: HostPort(host: "127.0.0.1", port: 7445),
            wg: HostPort(host: "127.0.0.1", port: 7445), pin: pin, deviceId: "7c1e2b9a40d3", name: "Mac", keysEnrolled: true))
        try f.app.store.setMeta(.rosterGuard, RosterGuard.companion)
        try f.app.store.setMeta(.faceIDState, Data([7]))
        await f.app.launched()
        f.app.acknowledge(try #require(f.app.alarms.first))
        companions.state = Data([7])
        try f.app.store.prune(now: WireTime(date: Date(timeIntervalSince1970: 1_794_090_005 + 31 * 86_400)))
        #expect(try f.app.store.alarms().isEmpty && !f.app.faceIDChangedSincePairing && f.app.companionChangedSincePairing)
        await f.handle(URL(string: link("dev"))!)
        let pair = try #require(fake.requests.last { $0.path == "/v1/pair" })
        let body = try JSONSerialization.jsonObject(with: pair.body) as! [String: Any]
        #expect(body["rekey"] as? String == "7c1e2b9a40d3" && body["roster_guard"] as? String == "companion")
    }
    /// Under Touch ID or Face ID a change kills the key and nothing is kept beside the alarm: with no alarm for the saved
    /// enrolment, a link for the same gateway is a plain pairing, as it always was.
    @Test func aLinkWithNoChangeKeptIsAPlainPairing() async throws {
        let fake = FakeGateway(now: { Date(timeIntervalSince1970: 1_794_090_005) })
        let f = try flow(fake, env: .dev, platformName: "macos")
        try f.app.store.setMeta(.pairing, Pairing(gateway: "hera", env: .dev, lan: HostPort(host: "127.0.0.1", port: 7445),
            wg: HostPort(host: "127.0.0.1", port: 7445), pin: pin, deviceId: "7c1e2b9a40d3", name: "Mac", keysEnrolled: true))
        // A change kept under another guard, as a store left by an earlier companion pairing could hold, counts for nothing.
        try f.app.store.setMeta(.rosterGuard, RosterGuard.biometry)
        try f.app.store.setMeta(.companionChanged, true)
        await f.app.launched()
        #expect(!f.app.guardChangedSincePairing)
        await f.handle(URL(string: link("dev"))!)
        let pair = try #require(fake.requests.last { $0.path == "/v1/pair" })
        let body = try JSONSerialization.jsonObject(with: pair.body) as! [String: Any]
        #expect(body["rekey"] is NSNull || body["rekey"] == nil)
    }
    @Test func aMacsRosterUnderTouchIDStillSigns() async throws {
        let fake = FakeGateway(now: { Date(timeIntervalSince1970: 1_794_090_005) })
        let a = try await app(fake, companionState: { Data([8]) }) {
            try $0.store.setMeta(.rosterGuard, RosterGuard.biometry)
        }
        let roster = try #require(a.rosterModel())
        _ = await roster.resetBreaker()
        #expect(fake.requests.contains { $0.path == "/v1/breaker/reset" })
    }
    /// A Mac whose Touch ID is enrolled but out of reach, whose Secure Enclave cannot make a Touch ID key now, stops the
    /// pairing and says so, and posts nothing.
    @Test func touchIDOutOfReachStopsThePairing() async throws {
        struct Unreachable: KeyFactory {
            var storage: KeyStorageKind { .software }
            func make(_ slot: KeySlot) throws -> (key: any SigningKey, persisted: Data) {
                guard slot == .sig else { throw TouchIDUnavailable() }
                return try SoftwareKeyFactory().make(slot)
            }
            func restore(_ slot: KeySlot, from persisted: Data) throws -> any SigningKey {
                try SoftwareKeyFactory().restore(slot, from: persisted)
            }
        }
        let fake = FakeGateway(now: { Date(timeIntervalSince1970: 1_794_090_005) })
        let f = try flow(fake, env: .dev, platformName: "macos", keyFactory: Unreachable())
        await f.handle(URL(string: link("dev"))!)
        #expect(f.step == .failed(line: Lines.touchIDUnavailable))
        #expect(!fake.requests.contains { $0.path == "/v1/pair" })
    }
    /// A rekey under a weaker guard than the one it replaces names both beside the code, until the attempt ends; one under
    /// the same guard names nothing.
    @Test func aRekeyUnderAWeakerGuardSaysSo() async throws {
        for (made, notice) in [(RosterGuard.userPresence, Optional(Lines.rosterGuardWeakened(.userPresence, was: .companion))),
                               (.companion, nil)] {
            let fake = FakeGateway(now: { Date(timeIntervalSince1970: 1_794_090_005) })
            let f = try flow(fake, env: .dev, platformName: "macos", keyFactory: RecordingGuards([made]),
                             companionState: { Data([8]) })
            try f.app.store.setMeta(.pairing, Pairing(gateway: "hera", env: .dev, lan: HostPort(host: "127.0.0.1", port: 7445),
                wg: HostPort(host: "127.0.0.1", port: 7445), pin: pin, deviceId: "7c1e2b9a40d3", name: "Mac", keysEnrolled: true))
            try f.app.store.setMeta(.rosterGuard, RosterGuard.companion)
            try f.app.store.setMeta(.faceIDState, Data([7]))
            await f.app.launched()
            #expect(f.guardNotice == nil)
            await f.handle(URL(string: link("dev"))!)
            guard case .confirm = f.step else { Issue.record("\(f.step)"); continue }
            #expect(f.guardNotice == notice)
            fake.script("GET", "/v1/sync", status: 403, json: #"{"error": {"code": "device_revoked", "reason": "This device was revoked.", "args": {}, "retry_after_s": null}}"#)
            await f.awaitConfirmation()
            #expect(f.guardNotice == nil)
        }
    }
    @Test func aPairingWithAnotherGatewayKeepsItsGuardThroughTheWipe() async throws {
        let fake = FakeGateway(now: { Date(timeIntervalSince1970: 1_794_090_005) })
        let f = try flow(fake, env: .dev, platformName: "macos", keyFactory: GuardedSoftware(rosterGuard: .companion),
                         companionState: { Data([7]) })
        // A kept pairing whose pin is not the link's: hera's confirmation wipes the store (`forgetAnotherGateway(before:)`).
        try f.app.store.setMeta(.pairing, Pairing(gateway: "hera", env: .dev, lan: HostPort(host: "127.0.0.1", port: 7445),
            wg: HostPort(host: "127.0.0.1", port: 7445), pin: String(repeating: "0", count: 64), deviceId: "000000000000",
            name: "Mac", keysEnrolled: true))
        await f.handle(URL(string: link("dev"))!)
        fake.confirmPairing()
        await f.awaitConfirmation()
        #expect(f.step == .paired)
        #expect(try f.app.store.meta(.rosterGuard, as: RosterGuard.self) == .companion)
        #expect(try f.app.store.meta(.faceIDState, as: Data.self) == Data([7]))
    }
    @Test func aFailedAttemptPutsBackTheGuardKeptBefore() async throws {
        let fake = FakeGateway(now: { Date(timeIntervalSince1970: 1_794_090_005) })
        let f = try flow(fake, env: .dev, platformName: "macos", keyFactory: GuardedSoftware(rosterGuard: .companion))
        try f.app.store.setMeta(.rosterGuard, RosterGuard.userPresence)
        await f.handle(URL(string: link("dev"))!)                  // a matching 202: the attempt's guard is saved
        #expect(try f.app.store.meta(.rosterGuard, as: RosterGuard.self) == .companion)
        fake.script("GET", "/v1/sync", status: 403, json: #"{"error": {"code": "device_revoked", "reason": "This device was revoked.", "args": {}, "retry_after_s": null}}"#)
        await f.awaitConfirmation()                                 // hera refuses: the attempt ends unpaired
        guard case .failed = f.step else { Issue.record("\(f.step)"); return }
        #expect(try f.app.store.meta(.rosterGuard, as: RosterGuard.self) == .userPresence)
    }
    /// On a Mac, where any process can open or paste a link with no tap, a link that comes while a pairing is in progress
    /// waits for John's answer, with the link's gateway and listeners under the question, and the attempt goes on until he
    /// gives it; the confirm step shows the attempt's gateway beside its code.
    @Test func aLinkWhileAMacPairsWaitsForJohn() async throws {
        let fake = FakeGateway(now: { Date(timeIntervalSince1970: 1_794_090_005) })
        let f = try flow(fake, env: .dev, platformName: "macos")
        await f.app.open(URL(string: link("dev"))!)
        #expect(f.comparisonCode != nil && f.linkGateway == "hera · 127.0.0.1:7445 · 127.0.0.1:7445")
        let posts = fake.requests.filter { $0.path == "/v1/pair" }.count
        let other = URL(string: link("dev").replacingOccurrences(of: "day6-mTEWr8OgGabwfPAjg", with: "day6-AAAAAAAAAAAAAAAAA"))!
        await f.app.open(other)
        #expect(f.app.pairingLinkToConfirm == other && f.app.pairingLinkWarning == "hera · 127.0.0.1:7445 · 127.0.0.1:7445")
        #expect(fake.requests.filter { $0.path == "/v1/pair" }.count == posts && f.comparisonCode != nil)
        await f.app.answerPairingLink(other, replace: false)
        #expect(f.app.pairingLinkToConfirm == nil && f.comparisonCode != nil)
    }
    /// A link the build refuses, expired, malformed or another environment's, that comes while a Mac pairs asks nothing: it
    /// names nothing to replace the attempt with, which goes on as it was, as it does on an iPhone.
    @Test func aRefusedLinkWhileAMacPairsAsksNothing() async throws {
        let expired = link("dev").replacingOccurrences(of: "exp=1794090305", with: "exp=1794090004")
        let malformed = link("dev").replacingOccurrences(of: "&pin=\(pin)", with: "")
        for refused in [expired, malformed, link("prod")] {
            let fake = FakeGateway(now: { Date(timeIntervalSince1970: 1_794_090_005) })
            let f = try flow(fake, env: .dev, platformName: "macos")
            await f.app.open(URL(string: link("dev"))!)
            let step = f.step, code = f.comparisonCode, posts = fake.requests.filter { $0.path == "/v1/pair" }.count
            #expect(code != nil && posts == 1 && refused != link("dev"))
            await f.app.open(URL(string: refused)!)
            #expect(f.app.pairingLinkToConfirm == nil && f.app.pairingLinkWarning == nil, "\(refused)")
            #expect(f.step == step && f.comparisonCode == code, "\(refused)")
            #expect(fake.requests.filter { $0.path == "/v1/pair" }.count == posts, "\(refused)")
        }
    }
    /// An iPhone's flow is as it was: a second link replaces the attempt in progress, and the confirm step names no gateway.
    @Test func aLinkWhileAnIPhonePairsReplacesTheAttempt() async throws {
        let fake = FakeGateway(now: { Date(timeIntervalSince1970: 1_794_090_005) })
        let f = try flow(fake, env: .dev, platformName: "ios")
        await f.app.open(URL(string: link("dev"))!)
        #expect(f.linkGateway == nil)
        let posts = fake.requests.filter { $0.path == "/v1/pair" }.count
        let other = URL(string: link("dev").replacingOccurrences(of: "day6-mTEWr8OgGabwfPAjg", with: "day6-AAAAAAAAAAAAAAAAA"))!
        await f.app.open(other)
        #expect(f.app.pairingLinkToConfirm == nil && fake.requests.filter { $0.path == "/v1/pair" }.count == posts + 1)
    }
    @Test func theMacsLinesAreTheContractsRows() {
        #expect(Lines.pasteHint == "Paste the pairing link from agent-inbox pair on hera.")
        #expect(Lines.paste == "Paste" && Lines.notAPairingLink == "Not a pairing link.")
    }
}
