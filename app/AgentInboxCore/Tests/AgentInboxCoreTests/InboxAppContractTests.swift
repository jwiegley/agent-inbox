import CryptoKit
import Foundation
import Synchronization
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// 2026-11-07T22:20:05Z, the fixtures' now.
private let t0 = Date(timeIntervalSince1970: 1_794_090_005)

/// What `InboxAppTests` leaves open about the composition root (§5.5 to §5.7, §6.5, §6.6, §7.5, §9.5, §13.1, §13.3, §13.7,
/// §14.3, C1.6, C2.4, C10.2, CC-16, CC-23, PP-9): a revocation, also one that meets a sync, a read, a write or a chat message
/// on its way, the pairing's token, the old flow let go, keys it could not discard, and a store that cannot open; the listener
/// order relearnt; the freshness line; the settings and VoiceOver's hold; the outbox's flushes, old answers and expired
/// messages; an Undo whose call was lost, also over a catch-up of two pages; the time log's swipe records and corrections, by
/// answer; the device's `sending` mark on the stream, and `local`; the refresh request; links and presence; the ticks and the
/// live loop; Positron text and titles at background; whole items; the prune; the alarms; this device's keys, the stored
/// items, the chat models, closed chats, the messages the open chats a change names get, and the offline line every open chat
/// loses at each change.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20).
@MainActor @Suite struct InboxAppContractTests {
    let poll = "qna:2b3b5c56de32"
    let positronId = "qna:7d0e4b1c9a2f"
    let pairing = Pairing(
        gateway: "hera", env: .prod, lan: HostPort(host: "192.168.1.10", port: 7443),
        wg: HostPort(host: "10.100.0.1", port: 7443), pin: String(repeating: "a", count: 64), deviceId: "7c1e2b9a40d3",
        name: "iPhone", keysEnrolled: true)
    let revokedBody = #"{"error": {"code": "device_revoked", "reason": "This device was revoked.", "args": {}, "retry_after_s": null}}"#
    let staleBody = #"""
        {"error": {"code": "signature_stale", "reason": "Request refused: this device's clock is off by more than a minute.", "args": {}, "retry_after_s": null}}
        """#
    let stale = "Request refused: this device's clock is off by more than a minute."
    /// The agent's message `m-2000` in the discussion chat (item 8), the first event after the fixture's head.
    let archiveMigrated = #"""
        {"seq": 1013, "at": "2026-11-07T22:30:00.000Z", "type": "message", "data": {"chat_id": "chat:48d63b54-1793914207", "message_id": "m-2000", "seq": 1013, "rev": 1, "from": "agent", "via": null, "device_id": null, "at": "2026-11-07T22:30:00.000Z", "text": "Archive migrated.", "format": "plain", "ask": null, "binding": "9a8b7c6d5e4f3a2b1c0d9e8f", "divider": null, "after_other_input": false, "delivery": null, "withheld": false}}
        """#

    func platform(
        _ transport: any HTTPTransport, secrets: any SecretStore = MemorySecretStore(), directory: URL? = nil,
        expires: Date? = nil, now: @escaping @Sendable () -> Date = { t0 },
        sleep: @escaping @Sendable (Duration) async throws -> Void = { _ in throw CancellationError() }
    ) -> Platform {
        Platform(
            secrets: secrets, keyFactory: SoftwareKeyFactory(), transport: { _ in transport }, badge: Recorder(),
            protector: NoProtection(), storeDirectory: directory,
            build: BuildReport(commit: "dev", profileExpiresAt: expires.map(WireTime.init(date:))), deviceName: "iPhone",
            model: "iPhone17,1", os: "26.4", platformName: "ios", env: .prod, biometryState: { nil }, now: now, timeZone: .gmt,
            sleep: sleep)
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

    /// The discussion chat's messages the fixture's log carries, which every sync from its start stores, in their place order
    /// (M46).
    let fixtureMessages = ["m-995", "7d3e9c1a-5b2f-4e8d-9a6c-1f2e3d4c5b6a", "m-999"]

    func fake(_ now: @escaping @Sendable () -> Date = { t0 }) -> FakeGateway {
        FakeGateway(now: now)
    }

    /// The `index`th item of `stream-basic.json`: 0 the routine poll, 1 the Positron poll, 3 the risky permission dialog, 4
    /// and 6 routine polls, 8 the discussion chat, 9 a prose page, 11 an answered poll out of the stream.
    func item(_ index: Int) -> Item {
        Fixtures.streamBasicItems()[index]
    }

    func records(_ app: InboxApp) throws -> [TimingRecord] {
        try app.timing.records(since: WireTime(millis: 0))
    }

    func requests(_ fake: FakeGateway, to path: String) -> [HTTPRequest] {
        fake.requests.filter { $0.path == path }
    }

    func bodies(_ fake: FakeGateway, to path: String) -> [String] {
        requests(fake, to: path).map { String(decoding: $0.body, as: UTF8.self) }
    }

    /// A foreground whose live loop has opened the stream, so that the loop makes no request until the stream ends.
    func inFrontAndFollowing(_ app: InboxApp, _ fake: FakeGateway) async throws {
        await app.foreground()
        try await until { !requests(fake, to: "/v1/stream").isEmpty }
    }

    /// Waits, 2 ms at a time and for at most 60 s, until `ready` holds, for what the app does in a task of its own. The bound
    /// only ends a test that would hang; under load a shorter one failed tests falsely (F27).
    func until(_ ready: () throws -> Bool) async throws {
        let deadline = ContinuousClock.now + .seconds(60)
        while try !ready() {
            try #require(ContinuousClock.now < deadline, "waited 60 s")
            try await Task.sleep(for: .milliseconds(2))
        }
    }

    // MARK: Revocation (§13.7, C4.4)

    /// M30: a damaged store moved aside goes at the launch that finds it 7 days old, and every one at a revocation's wipe.
    @Test func brokenStoresGoAtLaunchOnceAWeekOldAndAllAtARevocation() async throws {
        let f = fake(), directory = FileManager.default.temporaryDirectory.appending(path: "InboxAppContractTests-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: directory) }
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        // t0 is 2026-11-07T22:20:05Z.
        let old = "inbox.sqlite.20261030T222005.000Z.broken", fresh = "inbox.sqlite.20261106T222005.000Z.broken"
        for name in [old, old + "-wal", fresh] {
            try Data("x".utf8).write(to: directory.appending(path: name))
        }
        func broken() throws -> [String] {
            try FileManager.default.contentsOfDirectory(atPath: directory.path(percentEncoded: false)).filter { $0.contains(".broken") }
        }
        let a = try await launched(platform(f, directory: directory))
        #expect(try broken() == [fresh])
        await a.networkChanged()
        f.script("GET", "/v1/sync", status: 403, json: revokedBody)
        await a.networkChanged()
        try await until { try broken().isEmpty }
        #expect(a.route == .pairing)
    }

    @Test func aRevocationForgetsTheKeysAndShowsPairing() async throws {
        let f = fake(), secrets = MemorySecretStore()
        let a = try await launched(platform(f, secrets: secrets))
        await a.networkChanged()
        #expect(try secrets.read("sig") != nil && a.counts != nil && a.stream.title == "Inbox 11 · 2 on clio")
        f.script("GET", "/v1/sync", status: 403, json: revokedBody)
        await a.networkChanged()
        #expect(a.route == .pairing && a.flow == nil && a.client == nil && a.pairing == nil && a.counts == nil)
        #expect(try secrets.read("sig") == nil && secrets.read("roster") == nil)
        #expect(try a.store.meta(.pairing, as: Pairing.self) == nil && a.stream.title == "Inbox" && a.stream.displayedIDs.isEmpty)
        // Nothing of the old pairing stays in memory: its rows did not depart, the pairing ended (ruling on Task 30's edges,
        // Task 30b), and the screen has none to take (review 1 of Task 32).
        #expect(a.stream.departed.isEmpty && a.stream.departed(since: 0).isEmpty && a.local == LocalState())
        let sent = f.requests.count
        await a.networkChanged()
        await a.foreground()
        #expect(f.requests.count == sent)
    }

    /// Ruling on Task 30b's chat (Task 35b): a chat's model kept from before a revocation refuses a message with `This device
    /// was revoked.`, though the connection then reads offline, and keeps nothing of it in the outbox.
    @Test func aChatWhosePairingHasEndedRefusesAMessageItWouldKeepOffline() async throws {
        let t = ScriptedTransport()
        let a = try await launched(platform(t))
        let chat = try #require(a.chatModel(for: item(8)))
        t.on("GET", "/v1/sync", status: 403, json: revokedBody)
        await a.networkChanged()
        try await until { a.route == .pairing }
        #expect(a.connection == .offline(lastSynced: nil))
        chat.draft = "Status?"
        await chat.send()
        #expect(chat.line == "This device was revoked.")
        #expect(try a.outbox.all().isEmpty)
    }

    /// Once `revoked()` begins, nothing of the old pairing reaches hera or the store (ruling on Task 30's revocation, Task
    /// 30b): a flow write and a presence post made then, through the old flow and client, are refused before anything is
    /// signed, so no key is asked for, and none made again, after the discard; and the reply of a whole item's read on its
    /// way is dropped, so nothing is written after the wipe.
    @Test func onceARevocationBeginsNothingOfTheOldPairingSignsOrWrites() async throws {
        let t = ScriptedTransport(), secrets = MemorySecretStore()
        let a = try await launched(platform(t, secrets: secrets))
        let flow = try #require(a.flow), client = try #require(a.client)
        let whole = String(decoding: Fixtures.data("c17-poll"), as: UTF8.self)
        t.on("GET", "/v1/items/\(poll)", status: 200, json: #"{"item": \#(whole)}"#)
        let reading = t.gate("GET", "/v1/items/\(poll)")
        let read = Task { await a.whole(poll) }
        try await reading.arrived()
        _ = try a.keys.current()
        t.on("GET", "/v1/sync", status: 403, json: revokedBody)
        await a.networkChanged()
        try await until { a.route == .pairing }
        try await until { try secrets.read("sig") == nil }
        let sent = t.sent.count
        #expect(await flow.answer(item(0), key: "1", condition: nil, path: .swipe) == .refused(line: "This device was revoked."))
        _ = await flow.write(.read, item: item(0))
        await #expect(throws: GatewayError.notPaired) {
            _ = try await client.call(.presence(PresenceBody(foreground: true, touchedAt: WireTime(date: t0))))
        }
        a.touched()
        reading.open()
        _ = await read.value
        #expect(t.sent.count == sent, "nothing more was sent")
        #expect(try secrets.read("sig") == nil && secrets.read("roster") == nil, "no key was asked for, so none was made again")
        #expect(try a.outbox.all().isEmpty && a.store.item(id: poll) == nil && a.store.context(for: poll) == nil)
        #expect(try records(a).isEmpty && a.store.unreadItems().isEmpty)
        #expect(flow.sending.isEmpty && flow.strip == nil)
    }

    /// A chat message on its way when hera revokes the device is not kept: the reply, dropped, puts nothing in the outbox or
    /// the store after the wipe, and the chat says why (C11.1's `device_revoked` line; ruling on Task 30's revocation, Task
    /// 30b).
    @Test func aChatMessageOnItsWayWhenTheDeviceIsRevokedIsNotKept() async throws {
        let f = fake(), chatId = item(8).id
        let held = Holding(f, holding: "/v1/chats/\(chatId)/messages")
        let a = try await launched(platform(held))
        await a.networkChanged()
        let chat = try #require(a.chatModel(for: item(8)))
        chat.draft = "Migrate it."
        let sending = Task { await chat.send() }
        try await held.arrived()
        f.script("GET", "/v1/sync", status: 403, json: revokedBody)
        await a.networkChanged()
        #expect(a.route == .pairing)
        held.release(failing: .lost)
        await sending.value
        #expect(try a.outbox.all().isEmpty && a.store.draft(chatId: chatId) == nil)
        #expect(chat.line == "This device was revoked.")
    }

    /// The old flow goes with its pairing: nothing keeps it in memory once revocation has let go of it, its own watcher of
    /// the marks included (ruling on Task 30's watcher, Task 30b).
    @Test func theOldFlowGoesWithItsPairing() async throws {
        let f = fake()
        let a = try await launched(platform(f))
        await a.networkChanged()
        weak let old = a.flow
        #expect(old != nil)
        f.script("GET", "/v1/sync", status: 403, json: revokedBody)
        await a.networkChanged()
        try await until { a.route == .pairing && old == nil }
    }

    /// A SecretStore whose deletes fail while `failing` is set, as a keychain that will not give up an item can.
    final class StubbornSecrets: SecretStore, @unchecked Sendable {
        let kept = MemorySecretStore()
        var failing = false
        struct Refused: Error {}
        func read(_ account: String) throws -> Data? { try kept.read(account) }
        func write(_ account: String, _ data: Data) throws { try kept.write(account, data) }
        func delete(_ account: String) throws {
            if failing { throw Refused() }
            try kept.delete(account)
        }
    }

    /// Keys a revocation could not discard are noted in the store, after its wipe, and discarded at the next launch or
    /// foreground that can, while no pairing is stored; a pairing stored since has made its own keys, and the note goes
    /// without a discard (ruling on Task 30's discard, Task 30b).
    @Test func keysARevocationCouldNotDiscardGoAtTheNextLaunchOrForeground() async throws {
        let directory = FileManager.default.temporaryDirectory.appending(path: "inbox-app-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: directory) }
        let f = fake(), secrets = StubbornSecrets()
        let a = try await launched(platform(f, secrets: secrets, directory: directory))
        await a.networkChanged()
        #expect(try secrets.read("sig") != nil)
        secrets.failing = true
        f.script("GET", "/v1/sync", status: 403, json: revokedBody)
        await a.networkChanged()
        try await until { try a.store.meta(.keysToDiscard, as: Bool.self) == true }
        #expect(try a.route == .pairing && secrets.read("sig") != nil, "the discard failed")
        await a.foreground()
        #expect(try secrets.read("sig") != nil && a.store.meta(.keysToDiscard, as: Bool.self) == true, "it fails again")
        secrets.failing = false
        await a.foreground()
        #expect(try secrets.read("sig") == nil && a.store.meta(.keysToDiscard, as: Bool.self) == nil)

        // At the next launch.
        try a.keys.discard()
        _ = try a.keys.current()
        try a.store.setMeta(.keysToDiscard, true)
        let relaunched = try await launched(platform(fake(), secrets: secrets, directory: directory), paired: false)
        #expect(try secrets.read("sig") == nil && relaunched.store.meta(.keysToDiscard, as: Bool.self) == nil)

        // A pairing stored since keeps its keys.
        _ = try relaunched.keys.current()
        try relaunched.store.setMeta(.keysToDiscard, true)
        let paired = try await launched(platform(fake(), secrets: secrets, directory: directory))
        #expect(try secrets.read("sig") != nil && paired.store.meta(.keysToDiscard, as: Bool.self) == nil)
    }

    /// A store that cannot open, its file damaged, is moved aside as `inbox.sqlite.{time}.broken`, its write-ahead log and
    /// shared memory with it, and the app opens on a fresh one, which holds no pairing; the keys, in the keychain, stay
    /// (ruling on Task 30's store, Task 30b).
    @Test func aStoreThatCannotOpenIsMovedAsideAndTheAppOpens() async throws {
        let directory = FileManager.default.temporaryDirectory.appending(path: "inbox-app-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: directory) }
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        for name in ["inbox.sqlite", "inbox.sqlite-wal", "inbox.sqlite-shm"] {
            try Data("not a database: \(name)".utf8).write(to: directory.appending(path: name))
        }
        let secrets = MemorySecretStore()
        _ = try KeyRing(store: secrets, factory: SoftwareKeyFactory()).current()
        let a = try InboxApp(platform: platform(fake(), secrets: secrets, directory: directory))
        await a.launched()
        #expect(a.route == .pairing && a.flow == nil)
        let names = Set(try FileManager.default.contentsOfDirectory(atPath: directory.path(percentEncoded: false)))
        let broken = "inbox.sqlite.20261107T222005.000Z.broken"
        #expect(names.isSuperset(of: ["inbox.sqlite", broken, broken + "-wal", broken + "-shm"]), "\(names.sorted())")
        let moved = try Data(contentsOf: directory.appending(path: broken))
        #expect(moved == Data("not a database: inbox.sqlite".utf8))
        try a.store.setMeta(.pairing, pairing)
        #expect(try a.store.meta(.pairing, as: Pairing.self) == pairing && secrets.read("sig") != nil)
    }

    /// Ruling on Task 30b's store (Task 35b): the write-ahead log and the shared memory move aside before the database, so
    /// that a move that fails leaves the damaged database with its own log, never a fresh one beside the old one's log.
    @Test func aDamagedStoresLogMovesAsideBeforeItsDatabase() throws {
        let directory = FileManager.default.temporaryDirectory.appending(path: "inbox-app-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: directory) }
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        for name in ["inbox.sqlite", "inbox.sqlite-wal", "inbox.sqlite-shm"] {
            try Data("not a database: \(name)".utf8).write(to: directory.appending(path: name))
        }
        // The log's place aside is taken, so that its move fails.
        let broken = "inbox.sqlite.20261107T222005.000Z.broken"
        try Data("in the way".utf8).write(to: directory.appending(path: broken + "-wal"))
        #expect(throws: (any Error).self) { try InboxApp(platform: platform(fake(), directory: directory)) }
        let names = Set(try FileManager.default.contentsOfDirectory(atPath: directory.path(percentEncoded: false)))
        #expect(names == ["inbox.sqlite", "inbox.sqlite-wal", "inbox.sqlite-shm", broken + "-wal"], "\(names.sorted())")
        #expect(try Data(contentsOf: directory.appending(path: "inbox.sqlite")) == Data("not a database: inbox.sqlite".utf8))
    }

    @Test func aSyncOnItsWayWhenHeraRevokesNeitherSignsNorWritesAfterIt() async throws {
        let f = fake(), secrets = MemorySecretStore()
        let held = Holding(f, holding: "/v1/sync", after: 1)
        let a = try await launched(platform(held, secrets: secrets))
        await a.networkChanged()
        let late = Task { await a.networkChanged() }
        try await held.arrived()
        f.script("GET", "/v1/sync", status: 403, json: revokedBody)
        let revoking = Task { await a.networkChanged() }
        try await until { a.route == .pairing }
        held.release()
        await late.value
        await revoking.value
        #expect(try secrets.read("sig") == nil && a.store.unreadItems().isEmpty && a.store.cursor() == 0)
    }

    @Test func aRevocationTheLiveLoopMeetsShowsPairing() async throws {
        let f = fake(), secrets = MemorySecretStore()
        let held = Holding(f, holding: "/v1/sync", after: 1)
        let a = try await launched(platform(held, secrets: secrets))
        await a.foreground()
        try await held.arrived()
        f.script("GET", "/v1/sync", status: 403, json: revokedBody)
        held.release()
        try await until { a.route == .pairing }
        try await until { try secrets.read("sig") == nil }
        #expect(try a.flow == nil && a.client == nil && a.counts == nil && a.store.unreadItems().isEmpty)
    }

    // MARK: The listener order (§13.1, §14.3)

    @Test func eachForegroundAndNetworkChangeTriesTheLANFirstAgain() async throws {
        let f = fake()
        let a = try await launched(platform(f))
        let client = try #require(a.client)
        f.fail(.lan, with: .notConnected, times: 1)
        await a.networkChanged()
        #expect(await client.isHome == false)
        await a.networkChanged()
        #expect(await client.isHome)
        f.fail(.lan, with: .notConnected, times: 1)
        await a.networkChanged()
        #expect(await client.isHome == false)
        await a.foreground()
        #expect(await client.isHome)
    }

    /// A sync runs before any write after launch and after a network change (Task 12's carried rule): a write made while the
    /// sync of the first foreground, or of a network change, is relearning the listener order waits for that read, and goes
    /// where it found hera, so that away from home it never waits on the LAN (§13.1).
    @Test func aWriteWhileTheSyncRelearnsTheOrderGoesWhereItFoundHera() async throws {
        for networkChange in [false, true] {
            let f = fake()
            // The first foreground's sync is the first; a network change's comes after one that found hera on WireGuard.
            let held = Holding(f, holding: "/v1/sync", after: networkChange ? 2 : 0)
            let a = try await launched(platform(held))
            if networkChange {
                f.fail(.lan, with: .notConnected, times: 1)
                await a.networkChanged()
            }
            let relearning = Task {
                if networkChange { await a.networkChanged() } else { await a.foreground() }
            }
            try await held.arrived()
            let client = try #require(a.client), answerId = Ids.newUUID()
            let body = AnswerBody(
                answerId: answerId, choice: "1", condition: nil, displayDigest: String(repeating: "a", count: 64),
                givenAt: WireTime(date: t0), holdMs: 3000, outbox: false, path: .swipe)
            let write = Task { try await client.call(.answer(itemId: poll, body: body)) }
            // The journal takes the answer's id before its listener is chosen.
            try await until { try a.store.contains(answerId) }
            held.release(failing: .notConnected)
            await relearning.value
            _ = try await write.value
            let after = networkChange ? "a network change" : "launch"
            #expect(held.listeners(to: "/v1/items/\(poll)/answer") == [.wg], "after \(after)")
        }
    }

    // MARK: The freshness line (C10.2)

    @Test func freshnessReadsTheConnectionTheRefusalTheBuildAndWhatCouldNotBeRead() async throws {
        let f = fake()
        let a = try await launched(platform(f, expires: t0 - 86_400))
        #expect(a.freshness == "Offline · Build expired")
        f.script("GET", "/v1/sync", status: 401, json: staleBody)
        await a.networkChanged()
        #expect(a.freshness == "\(stale) · Build expired")
        f.emit(#"{"seq": 1013, "at": "2026-11-07T22:20:05.000Z", "type": "item", "data": {"id": 7}}"#)
        await a.networkChanged()
        #expect(a.freshness == "Live · synced 0 s ago · clio unreachable 1h · Build expired · 1 item could not be read")
    }

    @Test func aRefusalGivesWayOnceTheStreamIsHeardAgain() async throws {
        let f = fake()
        let a = try await launched(platform(f))
        try await inFrontAndFollowing(a, f)
        f.script("GET", "/v1/sync", status: 401, json: staleBody)
        await a.networkChanged()
        #expect(a.freshness == "\(stale) · clio unreachable 1h")
        f.emit(#"{"seq": 1013, "at": "2026-11-07T22:20:06.000Z", "type": "fleet2", "data": {}}"#)
        try await until { a.freshness == "Live · synced 0 s ago · clio unreachable 1h" }
    }

    // MARK: Settings and the hold (§6.6)

    @Test func settingsAreKeptAndVoiceOverDoublesTheHold() async throws {
        let directory = FileManager.default.temporaryDirectory.appending(path: "inbox-app-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: directory) }
        let f = fake()
        let a = try await launched(platform(f, directory: directory))
        #expect(a.settings == Settings())
        a.settings = Settings(holdSeconds: 2, fullSwipe: .off)
        a.voiceOverRunning = true
        await a.networkChanged()
        await a.swipeAnswer(item(0), key: "1", full: false)
        #expect(bodies(f, to: "/v1/items/\(poll)/answer").last?.contains(#""hold_ms":4000"#) == true)
        let relaunched = try InboxApp(platform: platform(fake(), directory: directory))
        #expect(relaunched.settings == Settings(holdSeconds: 2, fullSwipe: .off))
    }

    // MARK: The outbox (§9.5)

    @Test func aChangeTheLiveLoopReportsSendsTheOutboxsDueAnswers() async throws {
        let f = fake()
        let a = try await launched(platform(f))
        try await inFrontAndFollowing(a, f)
        f.fail(.lan, with: .lost, times: 1)
        f.fail(.wg, with: .lost, times: 1)
        await a.swipeAnswer(item(0), key: "1", full: false)
        #expect(try a.outbox.all().count == 1)
        f.emit(#"{"seq": 1013, "at": "2026-11-07T22:20:06.000Z", "type": "fleet2", "data": {}}"#)
        try await until { try a.outbox.all().isEmpty }
        #expect(bodies(f, to: "/v1/items/\(poll)/answer").map { $0.contains(#""outbox":true"#) } == [true])
    }

    /// M37: a foreground whose network change the app's background overtook stops there: no sync, no live loop, nothing
    /// after the background's stop.
    @Test func aForegroundOvertakenByTheBackgroundSyncsNothing() async throws {
        let f = fake()
        let a = try await launched(platform(f))
        let syncs = requests(f, to: "/v1/sync").count
        let coming = Task.immediate { await a.foreground() }
        await a.background()
        await coming.value
        #expect(requests(f, to: "/v1/sync").count == syncs && requests(f, to: "/v1/stream").isEmpty)
    }

    /// M37: while the app is not in front, a change applied, as from the sync an item link makes, starts no flush: the
    /// outbox's due answers wait for the foreground, or for a network change, which sends them itself.
    @Test func aChangeAppliedWhileNotInFrontFlushesNothing() async throws {
        let f = fake()
        let a = try await launched(platform(f)) { app in
            try app.outbox.enqueueAnswer(
                item: item(0), key: "1", condition: nil, path: .swipe, answerId: Ids.newUUID(), givenAt: WireTime(date: t0 - 60),
                holdMs: 3000)
        }
        await a.open(URL(string: "agentinbox://item/2805c8d5d9dfcc11")!)
        f.emit(archiveMigrated)
        await a.open(URL(string: "agentinbox://item/2805c8d5d9dfcc11")!)
        try await Task.sleep(for: .milliseconds(200))
        #expect(try requests(f, to: "/v1/items/\(poll)/answer").isEmpty && a.outbox.all().count == 1)
        await a.networkChanged()
        #expect(requests(f, to: "/v1/items/\(poll)/answer").count == 1)
    }

    @Test func aForegroundSendsTheOutboxsDueAnswersBeforeItEnds() async throws {
        let f = fake()
        let a = try await launched(platform(f)) { app in
            try app.outbox.enqueueAnswer(
                item: item(0), key: "1", condition: nil, path: .swipe, answerId: Ids.newUUID(), givenAt: WireTime(date: t0 - 60),
                holdMs: 3000)
        }
        await a.foreground()
        #expect(try a.outbox.all().isEmpty && a.flow?.queued == [])
        #expect(bodies(f, to: "/v1/items/\(poll)/answer").map { $0.contains(#""outbox":true"#) } == [true])
    }

    /// John pulls the stream down (§5; the stream screen, Task 32): one sync, the screens brought into step with it, and the
    /// outbox's due answers sent once hera has answered. The listener hera last answered on is kept, unlike at a network
    /// change, so that away from home the pull waits on no LAN attempt (§13.1). Without a pairing nothing goes.
    @Test func aSyncJohnAsksForCatchesUpAndSendsTheOutbox() async throws {
        let f = fake()
        let a = try await launched(platform(f)) { app in
            try app.outbox.enqueueAnswer(
                item: item(0), key: "1", condition: nil, path: .swipe, answerId: Ids.newUUID(), givenAt: WireTime(date: t0 - 60),
                holdMs: 3000)
        }
        #expect(a.counts == nil && a.stream.title == "Inbox")
        f.fail(.lan, with: .notConnected, times: 1)
        await a.syncRequested()
        #expect(a.stream.title == "Inbox 11 · 2 on clio" && a.connection == .live(lastHeard: t0))
        #expect(try a.outbox.all().isEmpty && a.flow?.queued == [])
        #expect(bodies(f, to: "/v1/items/\(poll)/answer").map { $0.contains(#""outbox":true"#) } == [true])
        let client = try #require(a.client)
        #expect(await client.isHome == false)
        await a.syncRequested()
        #expect(await client.isHome == false, "the pull keeps the listener hera answered on")
        #expect(requests(f, to: "/v1/sync").count == 2)

        let unpairedGateway = fake()
        let unpaired = try await launched(platform(unpairedGateway), paired: false)
        await unpaired.syncRequested()
        #expect(unpairedGateway.requests.isEmpty)
    }

    @Test func anOldOutboxAnswerHeadsItsRunAndWaitsForReview() async throws {
        let f = fake()
        let a = try await launched(platform(f)) { app in
            try app.outbox.enqueueAnswer(
                item: item(0), key: "1", condition: nil, path: .swipe, answerId: Ids.newUUID(), givenAt: WireTime(date: t0 - 700),
                holdMs: 3000)
        }
        await a.foreground()
        #expect(a.stream.blocking.first == .notSent(run: .blocking, count: 1) && a.flow?.queued == [poll])
        #expect(requests(f, to: "/v1/items/\(poll)/answer").isEmpty)
        // M12: its item's bar reads its line under the review.
        let given = Lines.hm(t0 - 700, a.timeZone)
        #expect(a.local.reviewLines == [poll: "Answer 1, given \(given) offline"])
    }

    /// Ruling on F10: an outbox answer hera refuses with a 503 for its host stays, and the flush passes over it, at every
    /// sync's flush too, until the app comes to the front again, which tries it again.
    @Test func anAnswerRefusedForItsHostWaitsForTheNextForeground() async throws {
        let f = fake(), clio = item(6), path = "/v1/items/\(item(6).id)/answer"
        let unreachable = #"{"error": {"code": "host_unreachable", "reason": "clio unreachable: answer when it is back.", "args": {"host": "clio"}, "retry_after_s": null}}"#
        f.script("POST", path, status: 503, json: unreachable)
        f.script("POST", path, status: 503, json: unreachable)
        let a = try await launched(platform(f)) { app in
            try app.outbox.enqueueAnswer(
                item: clio, key: "1", condition: nil, path: .screen, answerId: Ids.newUUID(), givenAt: WireTime(date: t0),
                holdMs: 3000)
        }
        await a.foreground()
        #expect(requests(f, to: path).count == 1 && a.flow?.queued == [clio.id])
        await a.networkChanged()
        #expect(requests(f, to: path).count == 1, "a sync's flush passes over it")
        await a.foreground()
        #expect(requests(f, to: path).count == 2 && a.flow?.queued == [clio.id])
    }

    @Test func expiredMessagesGoBackToTheirChats() async throws {
        let chat = item(8)
        func keep(_ app: InboxApp) throws {
            try app.outbox.enqueueMessage(
                chat: chat, messageId: Ids.newUUID(), text: "Migrate it.", givenAt: WireTime(date: t0 - 700), holdMs: 3000)
        }
        let closed = try await launched(platform(fake()), prepare: keep)
        await closed.foreground()
        #expect(try closed.outbox.all().isEmpty && closed.store.draft(chatId: chat.id) == "Migrate it.")

        let opened = try await launched(platform(fake()), prepare: keep)
        let model = try #require(opened.chatModel(for: chat))
        await opened.foreground()
        #expect(try opened.outbox.all().isEmpty && model.draft == "Migrate it." && model.line == Lines.notSentSend)
    }

    /// Round FR, FR1 (C1.6, C3.4), through the app: a message that waits in the outbox for a chat that turns Positron is
    /// never sent. The sync that brings the chat's Positron snapshot takes it out of the outbox, and its text goes back
    /// into the chat's open composer with `Not sent · Send`, in memory only, the strip saying so; with no screen of the
    /// chat open the flow keeps it for the composer until the chat opens, or until the app's next purge of Positron text.
    @Test func aQueuedMessageOfAChatThatTurnsPositronGoesBackToItsComposerAndIsNeverSent() async throws {
        let chat = item(8), session = String(chat.id.dropFirst("chat:".count)), path = "/v1/chats/\(chat.id)/messages"
        func keep(_ app: InboxApp) throws {
            try app.outbox.enqueueMessage(
                chat: chat, messageId: Ids.newUUID(), text: "Migrate it.", givenAt: WireTime(date: t0 - 5), holdMs: 3000)
        }
        func turned() -> FakeGateway {
            let f = fake()
            f.catalogLists(session: session, title: "ingest-worker-3", positron: true)
            return f
        }
        func nothingStoredOrSent(_ app: InboxApp, _ f: FakeGateway) throws -> Bool {
            try app.outbox.all().isEmpty && app.store.draft(chatId: chat.id) == nil
                && app.store.item(id: chat.id)?.positron == true && requests(f, to: path).allSatisfy { $0.method != "POST" }
        }
        let f = turned()
        let opened = try await launched(platform(f), prepare: keep)
        let model = try #require(opened.chatModel(for: chat))
        await opened.foreground()
        try await until { model.draft == "Migrate it." }
        #expect(model.line == Lines.notSentSend && model.navigationTitle == Lines.positronItem)
        #expect(opened.flow?.strip?.text == Lines.notSentSend && opened.flow?.strip?.undoable == false)
        #expect(try nothingStoredOrSent(opened, f))

        let g = turned()
        let closed = try await launched(platform(g), prepare: keep)
        await closed.foreground()
        try await until { closed.flow?.strip?.text == Lines.notSentSend }
        #expect(try nothingStoredOrSent(closed, g))
        let late = try #require(closed.chatModel(for: chat))
        await late.load()
        #expect(late.draft == "Migrate it." && late.line == Lines.notSentSend)
        #expect(try nothingStoredOrSent(closed, g))

        let h = turned()
        let purged = try await launched(platform(h), prepare: keep)
        await purged.foreground()
        try await until { purged.flow?.strip?.text == Lines.notSentSend }
        await purged.background()
        let gone = try #require(purged.chatModel(for: chat))
        await gone.load()
        #expect(gone.draft == "" && gone.line == nil)
        #expect(try nothingStoredOrSent(purged, h))
    }

    /// An answer John undid before its call was lost waits for a sync: one served a minute after the request began that shows
    /// the item without the answer ends it, and one served sooner keeps it, since hera may not have taken the request yet. The
    /// app gives the flow the `server_time` of the sync page that reaches hera's head with the stored item (ruling on Task
    /// 25b's I-2, Task 30b).
    @Test func anUndoneAnswerWhoseCallWasLostEndsWhenASyncAMinuteOnShowsHeraNeverHadIt() async throws {
        let clock = TestClock(), f = fake { clock.now }
        let held = Holding(f, holding: "/v1/items/\(poll)/answer")
        let a = try await launched(platform(held, now: { clock.now }))
        await a.networkChanged()
        let chat = try #require(a.chatModel(for: item(8)))
        await chat.load()
        let answered = item(0)
        let swipe = Task { await a.swipeAnswer(answered, key: "1", full: false) }
        try await held.arrived()
        await a.undo()
        f.fail(.wg, with: .lost, times: 1)
        held.release(failing: .lost)
        await swipe.value
        #expect(a.flow?.sending == [poll] && !a.stream.displayedIDs.contains(poll))
        clock.advance(30)
        f.emit(archiveMigrated)
        await a.networkChanged()
        // The chat gets its message only from the change, after the flow: the change has then been applied.
        try await until { chat.entries.map(\.id) == fixtureMessages + ["m-2000"] }
        #expect(a.flow?.sending == [poll] && !a.stream.displayedIDs.contains(poll), "a sync 30 s on keeps it")
        clock.advance(30)
        await a.networkChanged()
        try await until { a.flow?.sending == [] }
        #expect(a.stream.displayedIDs.contains(poll))
    }

    /// A catch-up of two pages is one sync. hera took the answer John undid, though its reply was lost, and a catch-up a
    /// minute on brings it on its second page: the first page, served a minute after the request, keeps the write, since the
    /// stored item it leaves cannot yet show the answer; the page that reaches head shows the answer held, and the DELETE
    /// goes (ruling on Task 25b's I-2, Task 30b; review 1 of Task 30b). Each page waits at a gate, so that the first page's
    /// change reaches the flow before the second page is stored.
    @Test func anUndoneAnswerWhoseCallWasLostWaitsForTheLastPageOfACatchUp() async throws {
        typealias Sync = SyncEngineContractTests
        let holdId = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", minuteOn = "2026-11-07T22:21:06.000Z"
        let t = ScriptedTransport()
        t.on("GET", "/v1/sync", status: 200, json: Sync.page([Sync.event(1, "item", Sync.fixture("c17-poll"))], next: 1, head: 1))
        let a = try await launched(platform(t))
        await a.networkChanged()
        let answered = try #require(a.items(ids: [poll]).first)
        let posted = t.gate("POST", "/v1/items/\(poll)/answer")
        t.fail(.lan, with: .lost)
        t.fail(.wg, with: .lost)
        let swipe = Task { await a.swipeAnswer(answered, key: "1", full: false) }
        try await posted.arrived()
        await a.undo()
        posted.open()
        await swipe.value
        #expect(a.flow?.sending == [poll], "the Undo waits for a sync")
        let post = try #require(t.sent.first { $0.request.method == "POST" }?.request)
        let answerId = try #require((try JSONSerialization.jsonObject(with: post.body) as? [String: Any])?["answer_id"] as? String)

        var held = try WireCoding.decoder.decode(Item.self, from: Data(Sync.fixture("c17-poll").utf8))
        held.seq = 3
        held.rev = 2
        held.state = .held
        held.stream = nil
        held.answer = Answer(
            answerId: answerId, by: .app, deviceId: pairing.deviceId, via: nil, path: "swipe", choice: "1", condition: nil,
            text: nil, givenAt: WireTime(date: t0), holdId: holdId, dueAt: WireTime(string: "2026-11-07T22:21:10.000Z"),
            receipt: Receipt(state: .held, code: nil, text: "Answered 1 · ares-pipeline · Undo", at: nil), decision: nil)
        let heldEvent = Sync.event(3, "item", String(decoding: try WireCoding.encoder.encode(held), as: UTF8.self))
        let first = t.gate("GET", "/v1/sync")
        t.on("GET", "/v1/sync", status: 200, json: Sync.page(
            [Sync.event(2, "message", Sync.message)], next: 2, head: 3, badge: 5, serverTime: minuteOn))
        t.on("GET", "/v1/sync", status: 200, json: Sync.page([heldEvent], next: 3, head: 3, badge: 6, serverTime: minuteOn))
        t.on("DELETE", "/v1/holds/\(holdId)", status: 200,
             json: #"{"hold_id": "\#(holdId)", "state": "cancelled", "op": "answer", "target": "\#(poll)"}"#)
        let catchingUp = Task { await a.networkChanged() }
        try await first.arrived()
        let second = t.gate("GET", "/v1/sync")
        first.open()
        try await second.arrived()
        // The first page's change has reached the flow once the app shows its counts: `refresh` takes both at once.
        try await until { a.counts?.badge == 5 }
        #expect(a.flow?.sending == [poll], "a page short of head keeps the write, however late hera served it")
        #expect(t.sent.allSatisfy { $0.request.method != "DELETE" })
        second.open()
        await catchingUp.value
        try await until { a.flow?.sending == [] }
        #expect(t.sent.map(\.request).filter { $0.method == "DELETE" }.map(\.path) == ["/v1/holds/\(holdId)"])
    }

    /// F25: hera took the answer, and its reply was lost after it; John's Undo, given before any reply, DELETEs the hold hera
    /// placed. Here the app learns the hold by the item path alone: no stream is open, and the sync after the loss brings the
    /// hold's `held` event and the item that holds the answer together, the item read first (`InboxApp.refresh`).
    @Test func anUndoGivenBeforeTheReplyToAnAcceptedAnswerWasLostDeletesItsHoldByTheItem() async throws {
        let f = fake()
        let held = Holding(f, holding: "/v1/items/\(poll)/answer", accepting: true)
        let a = try await launched(platform(held))
        await a.networkChanged()
        let swipe = Task { await a.swipeAnswer(item(0), key: "1", full: false) }
        try await held.arrived()
        await a.undo()
        f.fail(.wg, with: .lost, times: 1)
        held.release(failing: .lost)
        await swipe.value
        #expect(a.flow?.sending == [poll] && !f.requests.contains { $0.method == "DELETE" }, "the Undo waits for a sync")
        let placed = try #require(try await heraHolds(f).first { $0.hold.state == .held && $0.hold.target == poll }?.hold)
        await a.networkChanged()
        try await until { a.flow?.sending == [] }
        #expect(f.requests.filter { $0.method == "DELETE" }.map(\.path) == ["/v1/holds/\(placed.holdId)"])
        var cancelled = placed
        cancelled.state = .cancelled
        #expect(try await heraHolds(f).last?.hold == cancelled)
        await a.networkChanged()
        #expect(try a.store.item(id: poll)?.state == .open)
    }

    /// F25: as above, but the app follows the stream, which pushes the hold's `held` event first, as hera announces a hold
    /// before the item it holds: the flow learns the hold from the event while the call is out, and the Undo given before any
    /// reply DELETEs it once the reply is lost.
    @Test func anUndoGivenBeforeTheReplyToAnAcceptedAnswerWasLostDeletesTheHoldItsEventNamed() async throws {
        let f = fake()
        let held = Holding(f, holding: "/v1/items/\(poll)/answer", accepting: true)
        let a = try await launched(platform(held))
        try await inFrontAndFollowing(a, f)
        let swipe = Task { await a.swipeAnswer(item(0), key: "1", full: false) }
        try await held.arrived()
        try await until { try a.store.item(id: poll)?.state == .held }
        let placed = try #require(try await heraHolds(f).first { $0.hold.state == .held && $0.hold.target == poll })
        #expect(try a.store.item(id: poll)?.seq == placed.seq + 1, "the hold's event came first")
        await a.undo()
        f.fail(.wg, with: .lost, times: 1)
        held.release(failing: .lost)
        await swipe.value
        try await until { a.flow?.sending == [] }
        #expect(f.requests.filter { $0.method == "DELETE" }.map(\.path) == ["/v1/holds/\(placed.hold.holdId)"])
        #expect(try await heraHolds(f).last?.hold.state == .cancelled)
        await a.background()
    }

    /// F26: hera takes a Mark read's notice `held`, out of the stream, while its hold lasts; an Undo gives it back, and the
    /// stream shows it again at once though the list holds its arrivals, since it is the device's own mark lifted, not an
    /// arrival (§5.7; ruling on Task 16's holding).
    @Test func anUndoneBatchReadBringsItsNoticeBackToTheStream() async throws {
        let f = fake()
        let a = try await launched(platform(f))
        try await inFrontAndFollowing(a, f)
        let notice = item(7)
        let flow = try #require(a.flow)
        _ = await flow.write(.readBatch([notice.id]), item: nil)
        try await until { try a.store.item(id: notice.id)?.state == .held }
        #expect(!a.stream.displayedIDs.contains(notice.id))
        a.stream.setHolding(true)
        await a.undo()
        try await until { try a.store.item(id: notice.id)?.state == .open }
        try await until { a.stream.displayedIDs.contains(notice.id) }
        #expect(a.stream.pill == nil)
        await a.background()
    }

    /// The `hold` events hera's log holds, each with the seq of its event, read by a sync of the fake's own.
    func heraHolds(_ f: FakeGateway) async throws -> [(seq: Int, hold: Hold)] {
        let request = HTTPRequest(method: "GET", path: "/v1/sync", query: "after=0&audit_after=0&build=dev", headers: [:],
                                  body: Data())
        let page = try WireCoding.decoder.decode(SyncResponse.self, from: try await f.send(request, via: .lan, timeout: .seconds(1)).body)
        return page.events.compactMap(\.value).compactMap { event in
            if case .hold(let hold) = event.payload { (event.seq, hold) } else { nil }
        }
    }

    // MARK: The time log (§5.6)

    @Test func onlyASwipeTheFlowTakesIsLogged() async throws {
        let a = try await launched(platform(fake()))
        await a.networkChanged()
        await a.swipeAnswer(item(3), key: "1", full: true)
        #expect(try records(a).isEmpty && a.flow?.strip?.text == "Risky: answer it on the item screen.")
        await a.swipeAnswer(item(0), key: "1", full: true)
        let record = try #require(try records(a).first)
        #expect(record.itemId == poll && record.key == "1" && record.path == "swipe" && record.fullSwipe && !record.corrected)
    }

    @Test func chatOpenedAndADecisionUndoneCorrectAFullSwipeWithinTenMinutes() async throws {
        let clock = TestClock()
        let a = try await launched(platform(fake { clock.now }, now: { clock.now }))
        await a.networkChanged()
        // M21: each answer is one of its item's options, as hera refuses any other (the steward's question's are A and B).
        for (index, key) in [(0, "1"), (4, "A"), (6, "1")] {
            await a.swipeAnswer(item(index), key: key, full: true)
        }
        a.chatOpened(itemId: item(0).id)
        a.decisionUndone(itemId: item(4).id)
        clock.advance(601)
        a.chatOpened(itemId: item(6).id)
        let corrected = Dictionary(uniqueKeysWithValues: try records(a).map { ($0.itemId, $0.corrected) })
        #expect(corrected == [item(0).id: true, item(4).id: true, item(6).id: false])
    }

    @Test func anUndoWhileTheSwipeIsOnItsWayCountsOnceTheAnswerIsLogged() async throws {
        let held = Holding(fake(), holding: "/v1/items/\(poll)/answer")
        let a = try await launched(platform(held))
        await a.networkChanged()
        let answered = item(0)
        let swipe = Task { await a.swipeAnswer(answered, key: "1", full: true) }
        try await held.arrived()
        #expect(a.flow?.strip?.undoable == true)
        await a.undo()
        #expect(try records(a).isEmpty)
        held.release()
        await swipe.value
        let record = try #require(try records(a).first)
        #expect(record.fullSwipe && record.corrected)
        #expect(held.gateway.requests.contains { $0.method == "DELETE" })
    }

    /// Under `.automatic`, the first update at which the rule turns the full swipe off records the trip, and the full swipe
    /// stays off while it stands: across a reload of the settings and once the records it rests on have aged out, until John
    /// changes the setting, which clears it. `fullSwipeEnabled` follows each (ruling on Task 27's verdict, Task 30b).
    @Test func aFullSwipeTripLastsUntilTheSettingChanges() async throws {
        let directory = FileManager.default.temporaryDirectory.appending(path: "inbox-app-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: directory) }
        let clock = TestClock()
        let a = try await launched(platform(fake { clock.now }, directory: directory, now: { clock.now }))
        await a.networkChanged()
        #expect(a.fullSwipeEnabled && a.settings.fullSwipeTrippedAt == nil)
        let ids = (1...60).map { "qna:" + String(format: "%012x", $0) }
        for id in ids {
            var answered = item(0)
            answered.id = id
            try a.timing.swipeAnswered(answered, key: "1", full: true)
        }
        try a.timing.corrected(itemId: ids[0])
        await a.networkChanged()
        #expect(a.fullSwipeEnabled, "1 of 60 corrected")
        try a.timing.corrected(itemId: ids[1])
        await a.networkChanged()
        #expect(!a.fullSwipeEnabled && a.settings.fullSwipeTrippedAt == t0, "2 of 60 corrected")
        #expect(try a.store.meta(.settings, as: Settings.self) == Settings(
            holdSeconds: 3, fullSwipe: .automatic, fullSwipeTrippedAt: t0, fullSwipeTripCorrected: 2, fullSwipeTripAnswers: 60))

        clock.advance(31 * 86_400)
        let relaunched = try await launched(platform(fake { clock.now }, directory: directory, now: { clock.now }))
        await relaunched.networkChanged()
        #expect(try relaunched.timing.records(since: WireTime(millis: 0)).isEmpty, "the records have aged out")
        #expect(!relaunched.fullSwipeEnabled && relaunched.settings.fullSwipeTrippedAt == t0)
        #expect(relaunched.fullSwipeTripLine() == "Full swipe turned off: 2 of 60 corrected", "the counts kept with the trip")
        relaunched.settings.fullSwipe = .on
        #expect(relaunched.fullSwipeEnabled && relaunched.settings.fullSwipeTrippedAt == nil)
        relaunched.settings.fullSwipe = .automatic
        #expect(relaunched.fullSwipeEnabled && relaunched.settings.fullSwipeTrippedAt == nil)
        #expect(try relaunched.store.meta(.settings, as: Settings.self) == Settings())
        relaunched.settings.fullSwipe = .off
        #expect(!relaunched.fullSwipeEnabled && relaunched.settings.fullSwipeTrippedAt == nil)
    }

    /// The settings' line while a trip stands (ruling on Task 27's verdict, Task 30b; Task 36): `Full swipe turned off: {n} of
    /// {m} corrected`, of the full-swipe answers in the records the verdict that tripped read, the log's last 30 days, so that
    /// an answer given another way counts in neither number and one older than the window in neither; none before the trip,
    /// and none once John changes the setting, until a verdict trips it again.
    @Test func theSettingsSayWhyTheFullSwipeTurnedOff() async throws {
        let clock = TestClock()
        let a = try await launched(platform(fake { clock.now }, now: { clock.now }))
        /// `n` swipe answers, to the items numbered from `first`, full swipes or not; their ids.
        func answered(_ n: Int, from first: Int, full: Bool) throws -> [String] {
            try (first..<first + n).map { number in
                var answer = item(0)
                answer.id = "qna:" + String(format: "%012x", number)
                try a.timing.swipeAnswered(answer, key: "1", full: full)
                return answer.id
            }
        }
        let early = try answered(1, from: 1, full: true)
        try a.timing.corrected(itemId: early[0])
        clock.advance(31 * 86_400)
        let ids = try answered(60, from: 100, full: true)
        _ = try answered(3, from: 200, full: false)
        #expect(a.fullSwipeTripLine() == nil)
        try a.timing.corrected(itemId: ids[0])
        try a.timing.corrected(itemId: ids[1])
        await a.networkChanged()
        #expect(!a.fullSwipeEnabled && a.settings.fullSwipeTrippedAt != nil)
        #expect(a.fullSwipeTripLine() == "Full swipe turned off: 2 of 60 corrected")
        a.settings.fullSwipe = .on
        #expect(a.fullSwipeEnabled && a.fullSwipeTripLine() == nil)
        // A trip kept beside On, as settings assigned whole keep it when the setting stays On, turns nothing off.
        a.settings = Settings(holdSeconds: 3, fullSwipe: .on, fullSwipeTrippedAt: clock.now)
        #expect(a.settings.fullSwipeTrippedAt != nil && a.fullSwipeEnabled && a.fullSwipeTripLine() == nil)
        a.settings.fullSwipe = .off
        #expect(a.fullSwipeTripLine() == nil)
        // The records still hold more than 2% corrected, so Automatic trips again at once, and the line says so.
        a.settings.fullSwipe = .automatic
        #expect(!a.fullSwipeEnabled && a.fullSwipeTripLine() == "Full swipe turned off: 2 of 60 corrected")
    }

    /// The line gives the counts of the verdict that tripped, kept with the trip, so that it keeps saying why the full swipe
    /// turned off while the records it rests on age out of the window, as they do once the full swipe is off and no full-swipe
    /// answer adds to them; a trip kept without its counts, as by a build before they were kept, keeps the full swipe off and
    /// gives no line (review 1 of Task 36).
    @Test func theTripsLineKeepsTheCountsThatTrippedIt() async throws {
        let clock = TestClock()
        let a = try await launched(platform(fake { clock.now }, now: { clock.now }))
        /// `n` full-swipe answers, to the items numbered from `first`; their ids.
        func answered(_ n: Int, from first: Int) throws -> [String] {
            try (first..<first + n).map { number in
                var answer = item(0)
                answer.id = "qna:" + String(format: "%012x", number)
                try a.timing.swipeAnswered(answer, key: "1", full: true)
                return answer.id
            }
        }
        let early = try answered(19, from: 1)
        try a.timing.corrected(itemId: early[0])
        try a.timing.corrected(itemId: early[1])
        clock.advance(86_400)
        _ = try answered(41, from: 100)
        await a.networkChanged()
        #expect(!a.fullSwipeEnabled && a.fullSwipeTripLine() == "Full swipe turned off: 2 of 60 corrected")
        #expect(a.settings.fullSwipeTripCorrected == 2 && a.settings.fullSwipeTripAnswers == 60)

        // The early answers, the two corrected among them, have left the window, which now holds 0 corrected of 41.
        clock.advance(29 * 86_400 + 43_200)
        await a.networkChanged()
        let window = try a.timing.records(since: WireTime(date: clock.now.addingTimeInterval(-30 * 86_400)))
        #expect(window.count == 41 && window.allSatisfy { $0.fullSwipe && !$0.corrected })
        #expect(!a.fullSwipeEnabled && a.fullSwipeTripLine() == "Full swipe turned off: 2 of 60 corrected")
        // Then every record has left it.
        clock.advance(31 * 86_400)
        await a.networkChanged()
        #expect(try a.timing.records(since: WireTime(date: clock.now.addingTimeInterval(-30 * 86_400))).isEmpty)
        #expect(!a.fullSwipeEnabled && a.fullSwipeTripLine() == "Full swipe turned off: 2 of 60 corrected")

        // A trip kept without its counts, the setting still Automatic.
        a.settings = Settings(holdSeconds: 3, fullSwipe: .automatic, fullSwipeTrippedAt: clock.now)
        #expect(!a.fullSwipeEnabled && a.settings.fullSwipeTrippedAt != nil && a.fullSwipeTripLine() == nil)
    }

    // MARK: The stream (§5.7)

    @Test func johnsOwnAnswerLeavesTheStreamAsHis() async throws {
        let a = try await launched(platform(fake()))
        await a.networkChanged()
        #expect(a.stream.displayedIDs.contains(poll))
        await a.swipeAnswer(item(0), key: "1", full: false)
        #expect(!a.stream.displayedIDs.contains(poll))
        await a.networkChanged()
        #expect(try a.store.item(id: poll)?.state == .held && !a.stream.departed.contains(poll))
    }

    /// A row resolved elsewhere stays `departed` (§5.7) after the sync that brought it, whose change also settles John's
    /// answer: neither the update the flow's `sending` mark then asks for nor the update after the sync of the app's own
    /// shows the stream again with the same, which would empty `departed`, the last update's departures, though nothing left.
    @Test func aRowResolvedElsewhereStaysDepartedThroughTheChangeThatSettlesJohnsAnswer() async throws {
        let f = fake()
        let a = try await launched(platform(f))
        await a.networkChanged()
        let chat = try #require(a.chatModel(for: item(8)))
        await chat.load()
        let elsewhere = item(4).id
        #expect(a.stream.displayedIDs.contains(elsewhere))
        f.emit(archiveMigrated)
        await a.swipeAnswer(item(0), key: "1", full: false)
        let client = try #require(a.client)
        _ = try await client.call(.read(itemId: elsewhere, body: ReadBody(read: true, reason: "read", holdMs: 0)))
        f.advance(to: t0 + 4)
        await a.networkChanged()
        // The chat gets its message only from the change, after the stream: the change has then been applied.
        try await until { chat.entries.map(\.id) == fixtureMessages + ["m-2000"] }
        await Task.yield()
        #expect(a.flow?.sending == [] && a.stream.departed == [elsewhere])
    }

    /// A row resolved elsewhere reaches the stream screen though the outbox's flush, which the change that brought it starts,
    /// updates the stream again before the screen reads: the flush's `sending` mark replaces `departed`, and
    /// `departed(since:)` still gives the row (§5.7; Task 30's review, the ruling carried to Task 32, review 1 of Task 32; the
    /// read by generation, ruling on Task 32's departures, Task 35b).
    @Test func aRowResolvedElsewhereReachesTheScreenThoughTheFlushUpdatesTheStreamFirst() async throws {
        let f = fake()
        let a = try await launched(platform(f))
        await a.networkChanged()
        let read = a.stream.generation
        #expect(a.stream.departed(since: read).isEmpty)
        f.fail(.lan, with: .lost, times: 1)
        f.fail(.wg, with: .lost, times: 1)
        await a.swipeAnswer(item(0), key: "1", full: false)
        #expect(try a.outbox.all().count == 1)
        try await until { a.local.queued == [poll] }
        let elsewhere = item(4).id
        let client = try #require(a.client)
        _ = try await client.call(.read(itemId: elsewhere, body: ReadBody(read: true, reason: "read", holdMs: 0)))
        f.advance(to: t0 + 4)
        await a.networkChanged()
        try await until { a.local.sending.contains(poll) }
        #expect(try a.outbox.all().isEmpty && !a.stream.displayedIDs.contains(elsewhere))
        #expect(a.stream.departed.isEmpty)
        #expect(a.stream.departed(since: read) == [elsewhere])
        #expect(a.stream.departed(since: a.stream.generation).isEmpty)
    }

    // MARK: The refresh request (§14.3, CC-23)

    @Test func aRefreshHeraRefusedWaitsSixHoursAndOneWithNoAnswerGoesAgain() async throws {
        let refused = fake()
        refused.script("POST", "/v1/refresh", status: 429, json: #"""
            {"error": {"code": "refresh_too_soon", "reason": "A refresh was asked for in the last 6 hours.", "args": {}, "retry_after_s": null}}
            """#)
        let a = try await launched(platform(refused, expires: t0 + 86_400))
        await a.foreground()
        await a.foreground()
        #expect(requests(refused, to: "/v1/refresh").count == 1)

        let unanswered = fake()
        let held = Holding(unanswered, holding: "/v1/refresh")
        let b = try await launched(platform(held, expires: t0 + 86_400))
        let first = Task { await b.foreground() }
        try await held.arrived()
        held.release(failing: .lost)
        await first.value
        #expect(requests(unanswered, to: "/v1/refresh").isEmpty)
        await b.foreground()
        #expect(requests(unanswered, to: "/v1/refresh").count == 1)
    }

    /// A refresh refused 401, as `signature_stale` is when the device's clock is wrong, is no answer hera judged: no time is
    /// kept, so the next foreground asks again (M4).
    @Test func aRefreshRefused401KeepsNoTimeAndGoesAgain() async throws {
        let f = fake()
        f.script("POST", "/v1/refresh", status: 401, json: staleBody)
        let a = try await launched(platform(f, expires: t0 + 86_400))
        await a.foreground()
        #expect(requests(f, to: "/v1/refresh").count == 1)
        #expect(try a.store.meta(.lastRefreshRequestAt, as: WireTime.self) == nil)
        await a.foreground()
        #expect(requests(f, to: "/v1/refresh").count == 2)
        #expect(try a.store.meta(.lastRefreshRequestAt, as: WireTime.self) == WireTime(date: t0))
    }

    // MARK: Face ID and the roster's acts (§13.3; F24)

    /// Keys whose `roster` signature throws, as a key a change of the enrolled faces invalidated does; `sig` signs.
    struct RosterCannotSignFactory: KeyFactory {
        struct Invalidated: Error {}
        struct Key: SigningKey {
            let publicKeyX963: Data
            func signature(for message: Data) async throws -> Data { throw Invalidated() }
        }
        var storage: KeyStorageKind { .software }
        func make(_ slot: KeySlot) throws -> (key: any SigningKey, persisted: Data) {
            let (key, persisted) = try SoftwareKeyFactory().make(slot)
            return (slot == .roster ? Key(publicKeyX963: key.publicKeyX963) : key, persisted)
        }
        func restore(_ slot: KeySlot, from persisted: Data) throws -> any SigningKey {
            let key = try SoftwareKeyFactory().restore(slot, from: persisted)
            return slot == .roster ? Key(publicKeyX963: key.publicKeyX963) : key
        }
    }

    /// Face ID's enrolment, which a test changes.
    final class Enrolment: Sendable {
        private let state = Mutex<Data?>(Data([1]))
        var current: Data? {
            get { state.withLock { $0 } }
            set { state.withLock { $0 = newValue } }
        }
    }

    /// A change of the enrolled faces while the app stays suspended is noted at the next foreground, as at a launch: the
    /// `faceid` alarm stands then (F24). The roster model the app makes reads the enrolment when its key cannot sign: before
    /// the change it says it could not sign, and after it that Face ID changed. Nothing goes to hera.
    @Test func aFaceIDChangeIsNotedAtTheForegroundAndTheRosterSaysWhyItCouldNotSign() async throws {
        let f = fake(), enrolment = Enrolment()
        let platform = Platform(
            secrets: MemorySecretStore(), keyFactory: RosterCannotSignFactory(), transport: { _ in f }, badge: Recorder(),
            protector: NoProtection(), storeDirectory: nil, build: BuildReport(commit: "dev", profileExpiresAt: nil),
            deviceName: "iPhone", model: "iPhone17,1", os: "26.4", platformName: "ios", env: .prod,
            biometryState: { enrolment.current }, now: { t0 }, timeZone: .gmt, sleep: { _ in throw CancellationError() })
        let a = try await launched(platform) { try $0.store.setMeta(.faceIDState, Data([1])) }
        await a.foreground()
        #expect(a.alarms.isEmpty)
        let roster = try #require(a.rosterModel())
        #expect(await !roster.resetBreaker() && roster.line == Lines.rosterCouldNotSign && a.alarms.isEmpty)
        enrolment.current = Data([2])
        await a.background()
        await a.foreground()
        #expect(a.alarms.map(\.id) == ["faceid"] && a.alarms.first?.text == Lines.faceIDChanged)
        #expect(await !roster.resetBreaker() && roster.line == Lines.faceIDChanged)
        #expect(requests(f, to: "/v1/breaker/reset").isEmpty)
    }

    /// The roster model reads the enrolment itself: a change it finds when its key cannot sign raises the alarm at once.
    @Test func aRosterActThatFindsFaceIDChangedRaisesTheAlarm() async throws {
        let f = fake(), enrolment = Enrolment()
        let platform = Platform(
            secrets: MemorySecretStore(), keyFactory: RosterCannotSignFactory(), transport: { _ in f }, badge: Recorder(),
            protector: NoProtection(), storeDirectory: nil, build: BuildReport(commit: "dev", profileExpiresAt: nil),
            deviceName: "iPhone", model: "iPhone17,1", os: "26.4", platformName: "ios", env: .prod,
            biometryState: { enrolment.current }, now: { t0 }, timeZone: .gmt, sleep: { _ in throw CancellationError() })
        let a = try await launched(platform) { try $0.store.setMeta(.faceIDState, Data([1])) }
        enrolment.current = nil
        let roster = try #require(a.rosterModel())
        #expect(await !roster.approve(Device(
            deviceId: "bbbbbbbbbbbb", name: "iPad", platform: "ipados", keyStorage: "secure-enclave", state: .pending,
            awaiting: ["device"], pairedAt: nil, revokedAt: nil, approvedBy: nil, sigKeySha256: "", rosterKeySha256: "", build: nil)))
        #expect(roster.line == Lines.faceIDChanged && a.alarms.map(\.id) == ["faceid"])
        #expect(try a.store.alarms().map(\.id) == ["faceid"])
    }

    // MARK: Links, presence, ticks and the live loop (§5.5, §6.5, C2.4, CC-16)

    @Test func linksWaitForAPairing() async throws {
        let f = fake()
        let a = try await launched(platform(f), paired: false)
        await a.open(URL(string: "agentinbox://item/2805c8d5d9dfcc11")!)
        await a.open(URL(string: "agentinbox://stream")!)
        await a.networkChanged()
        #expect(a.route == .pairing && f.requests.isEmpty && a.flow == nil && a.chatModel(for: item(8)) == nil)
    }

    /// Each link is a request of its own, though it names where the route already points: a second link to an item, as after
    /// John went back from it, and a link to the stream while he is in an item he opened from its row, leave `route` as it is
    /// and move `routeRequests` on, so that the window follows each one (C7.1; review 1 of Task 32). An unknown tag opens the
    /// stream, a request too. A link with no pairing to follow it moves nothing.
    @Test func eachLinkIsARequestOfItsOwn() async throws {
        let a = try await launched(platform(fake()))
        await a.networkChanged()
        let before = a.routeRequests
        await a.open(URL(string: "agentinbox://item/2805c8d5d9dfcc11")!)
        #expect(a.route == .item(poll) && a.routeRequests == before + 1)
        await a.open(URL(string: "agentinbox://item/2805c8d5d9dfcc11")!)
        #expect(a.route == .item(poll) && a.routeRequests == before + 2)
        await a.open(URL(string: "agentinbox://stream")!)
        await a.open(URL(string: "agentinbox://stream")!)
        #expect(a.route == .stream && a.routeRequests == before + 4)
        await a.open(URL(string: "agentinbox://item/ffffffffffffffff")!)
        #expect(a.route == .stream && a.routeRequests == before + 5)

        let unpaired = try await launched(platform(fake()), paired: false)
        let waiting = unpaired.routeRequests
        #expect(unpaired.route == .pairing && waiting > 0)
        await unpaired.open(URL(string: "agentinbox://item/2805c8d5d9dfcc11")!)
        await unpaired.open(URL(string: "agentinbox://stream")!)
        #expect(unpaired.route == .pairing && unpaired.routeRequests == waiting)
    }

    @Test func touchesReportPresenceAtMostEveryTenSecondsWhileInFront() async throws {
        let clock = TestClock(), f = fake { clock.now }
        let a = try await launched(platform(f, now: { clock.now }))
        a.touched()
        clock.advance(30)
        await a.foreground()
        a.touched()
        a.touched()
        clock.advance(10)
        a.touched()
        // The reports go in one chain, so they reach hera in the order they were made, the background's last (the re-review of
        // slice A restores the order this pinned before). The background's report, awaited, is the barrier, with no wait of a
        // fixed length (M49): a report the touch between the two had started would show as one more.
        await a.background()
        #expect(bodies(f, to: "/v1/presence") == [
            #"{"foreground":true,"touched_at":"2026-11-07T22:20:35.000Z"}"#,
            #"{"foreground":true,"touched_at":"2026-11-07T22:20:45.000Z"}"#,
            #"{"foreground":false,"touched_at":null}"#,
        ])
    }

    @Test func eachTickEndsTheStripAndTheFilterOnTime() async throws {
        let clock = TestClock(), ticks = Ticks()
        let a = try await launched(platform(fake { clock.now }, now: { clock.now }, sleep: { _ in try await ticks.sleep() }))
        await a.foreground()
        try await ticks.sleeping()
        a.stream.filter = StreamFilter(kinds: [], host: "andoria-08", group: nil, steward: nil, topic: nil, riskyOnly: false)
        let flow = try #require(a.flow)
        _ = await flow.write(.read, item: item(0))
        #expect(flow.strip?.text == "Marked read · ares-pipeline · Undo")
        clock.advance(3)
        try await ticks.step()
        #expect(flow.strip == nil && a.stream.filter != nil)
        clock.advance(597)
        try await ticks.step()
        #expect(a.stream.filter == nil)
        await a.background()
    }

    @Test func theLiveLoopStopsWhenTheAppLeavesTheFront() async throws {
        let f = fake()
        let a = try await launched(platform(f))
        await a.foreground()
        f.emit(#"{"seq": 1013, "at": "2026-11-07T22:20:06.000Z", "type": "fleet2", "data": {}}"#)
        try await until { try a.store.cursor() == 1013 }
        await a.background()
        // The live loop's stream is closed once background() returns, so nothing can bring the next event; no wait of a fixed
        // length decides it (M49).
        #expect(f.openStreams == 0)
        f.emit(#"{"seq": 1014, "at": "2026-11-07T22:20:07.000Z", "type": "fleet2", "data": {}}"#)
        #expect(try a.store.cursor() == 1013)
    }

    // MARK: Positron text (C1.6)

    @Test func aPositronTitleLeavesTheStripWhenTheAppLeavesTheFront() async throws {
        let a = try await launched(platform(fake()))
        await a.foreground()
        let flow = try #require(a.flow)
        _ = await flow.write(.read, item: item(1).withText(from: "positron-text"))
        #expect(flow.strip?.text == "Marked read · pos-train · Undo")
        await a.background()
        #expect(flow.strip == nil)

        await a.foreground()
        _ = await flow.write(.read, item: item(0))
        await a.background()
        #expect(flow.strip?.text == "Marked read · ares-pipeline · Undo")
    }

    /// A whole Positron item whose read began before the app left the front, and whose reply comes back once it is in front
    /// again, is not kept: the cache's epoch has moved on with the purge (ruling on Task 26's replies after the purge, Task
    /// 30b). A read begun since is kept.
    @Test func aPositronItemReadAcrossAPurgeIsNotKept() async throws {
        let held = Holding(fake(), holding: "/v1/items/\(positronId)")
        let a = try await launched(platform(held))
        await a.foreground()
        let reading = Task { await a.whole(positronId) }
        try await held.arrived()
        await a.background()
        await a.foreground()
        held.release()
        #expect(await reading.value?.withheld == true)
        #expect(await a.positron.count == 0)
        #expect(await a.whole(positronId)?.withheld == false)
        #expect(await a.positron.count == 1)
    }

    /// Revocation leaves no Positron text in memory (§13.7, C1.6): the copies the cache held go, and a whole item read when
    /// hera revoked the device, whose reply comes back after, is not kept (ruling on Task 26's replies after the purge, Task
    /// 30b).
    @Test func aRevocationLeavesThePositronCacheEmpty() async throws {
        let f = fake()
        let held = Holding(f, holding: "/v1/items/\(positronId)", after: 1)
        let a = try await launched(platform(held))
        await a.foreground()
        #expect(await a.whole(positronId)?.withheld == false)
        #expect(await a.positron.count == 1)
        let reading = Task { await a.whole(positronId) }
        try await held.arrived()
        f.script("GET", "/v1/sync", status: 403, json: revokedBody)
        await a.networkChanged()
        #expect(a.route == .pairing)
        // M36: a sync that met the revocation returns once the revocation has run its course, its purge included, however
        // the change that reports it and the sync's return are ordered (this waited for the purge before).
        #expect(await a.positron.count == 0)
        held.release()
        _ = await reading.value
        #expect(await a.positron.count == 0)
    }

    /// The lines of the flow's writes that name a Positron item's title, the line a second answer to it is refused with,
    /// read `Positron item` once the app has left the front, as the strip goes (C1.6; ruling on Task 30's Positron lines,
    /// Task 30b).
    @Test func aPositronTitleLeavesTheFlowsLinesWhenTheAppLeavesTheFront() async throws {
        let held = Holding(fake(), holding: "/v1/items/\(positronId)/read")
        let a = try await launched(platform(held))
        await a.foreground()
        let flow = try #require(a.flow), fetched = item(1).withText(from: "positron-text")
        let marking = Task { await flow.write(.read, item: fetched) }
        try await held.arrived()
        #expect(await flow.answer(fetched, key: "1", condition: nil, path: .screen) == .refused(line: "Marked read · pos-train · Undo"))
        await a.background()
        #expect(flow.strip == nil)
        #expect(await flow.answer(fetched, key: "1", condition: nil, path: .screen)
            == .refused(line: "Marked read · Positron item · Undo"))
        held.release()
        _ = await marking.value
    }

    @Test func aPositronItemReadWholeOutOfFrontIsNotKept() async throws {
        let a = try await launched(platform(fake()))
        await a.networkChanged()
        #expect(await a.whole(positronId)?.withheld == true)
        #expect(await a.positron.count == 0)
        await a.foreground()
        #expect(await a.whole(positronId)?.withheld == false)
        #expect(await a.positron.count == 1)
    }

    // MARK: Whole items, the prune and the alarms (C3.2, PP-9, §13.7, §12.9)

    @Test func aWholeItemKeepsItsContextOfflineAndAConductorsChatIsStored() async throws {
        let f = fake()
        let a = try await launched(platform(f))
        await a.networkChanged()
        #expect(await a.whole(poll)?.context != nil)
        f.fail(.lan, with: .notConnected, times: 1)
        f.fail(.wg, with: .notConnected, times: 1)
        let offline = try #require(await a.whole(poll))
        #expect(try offline.context != nil && offline.context == a.store.context(for: poll)?.text)

        let client = try #require(a.client)
        let opened = try await client.call(.openChat(session: "0d1e2c3f-1793990000"))
        #expect(try a.store.item(id: opened.chatId) == nil)
        #expect(await a.whole(opened.chatId)?.id == opened.chatId)
        try a.store.setDraft("Status?", chatId: opened.chatId)
        try a.store.prune(now: WireTime(date: t0))
        #expect(try a.store.draft(chatId: opened.chatId) == "Status?")
    }

    /// Ruling on Task 34's chat that cannot be loaded (Task 35b): a chat the store holds no snapshot of, which hera does not
    /// give, comes with the line its screen shows: hera's refusal as it stands, or the offline line when no listener answered.
    @Test func aChatHeraDoesNotGiveComesWithTheLineToShow() async throws {
        let f = fake()
        let a = try await launched(platform(f))
        await a.networkChanged()
        let unknown = "chat:0f0e0d0c-1793000000"
        let refused = await a.wholeOrLine(unknown)
        #expect(refused.item == nil && refused.line == "Item not found.")
        f.fail(.lan, with: .notConnected, times: 1)
        f.fail(.wg, with: .notConnected, times: 1)
        let offline = await a.wholeOrLine(unknown)
        #expect(offline.item == nil && offline.line == "Offline · last synced 22:20")

        let client = try #require(a.client)
        let opened = try await client.call(.openChat(session: "0d1e2c3f-1793990000"))
        let found = await a.wholeOrLine(opened.chatId)
        #expect(found.item?.id == opened.chatId && found.line == nil)
        #expect(await a.whole(unknown) == nil)
    }

    /// Ruling on Task 35's history (Task 35b): InboxApp counts each time it brings the screens into step with the store, at a
    /// sync of its own and after a change from hera, which the history reads the store again on, rather than watching its
    /// cursor: once the update has come, the item that left the stream is in the store's history.
    @Test func eachChangeTheStoreTakesIsAnUpdateTheHistoryReadsAgainOn() async throws {
        let f = fake()
        let a = try await launched(platform(f))
        let launched = a.updates
        await a.networkChanged()
        #expect(a.updates > launched)
        let before = a.updates
        let elsewhere = item(4).id
        #expect(try !a.store.historyItems(since: WireTime(millis: 0)).contains { $0.id == elsewhere })
        let client = try #require(a.client)
        _ = try await client.call(.read(itemId: elsewhere, body: ReadBody(read: true, reason: "read", holdMs: 0)))
        f.advance(to: t0 + 4)
        await a.networkChanged()
        try await until { a.updates > before && !a.stream.displayedIDs.contains(elsewhere) }
        #expect(try a.store.historyItems(since: WireTime(millis: 0)).contains { $0.id == elsewhere })
    }

    @Test func eachForegroundPrunesTheStore() async throws {
        let a = try await launched(platform(fake()))
        var old = item(11)
        old.id = "qna:aaaaaaaaaaaa"
        old.tag = "aaaaaaaaaaaaaaaa"
        old.reason = Reason(code: "answered", text: "Answered 1 · 3 s", at: WireTime(date: t0 - 31 * 86_400))
        try a.store.upsert(items: [old])
        await a.foreground()
        #expect(try a.store.item(id: old.id) == nil)
    }

    @Test func anAlarmJohnAcknowledgedNoLongerStands() async throws {
        let a = try await launched(platform(fake())) { app in
            try app.store.raise(.chainBroken(seq: 7, at: WireTime(date: t0)))
        }
        #expect(a.alarms.map(\.id) == ["chain:7"])
        try a.store.acknowledge(alarmId: "chain:7", at: WireTime(date: t0))
        await a.networkChanged()
        #expect(a.alarms.isEmpty)
    }

    /// Acknowledge, in the health view (Task 36): the store notes when, and the alarm leaves `alarms` at once, with no sync
    /// between and nothing sent; the other alarms stand.
    @Test func anAlarmAcknowledgedLeavesTheAlarmsAtOnce() async throws {
        let f = fake()
        let a = try await launched(platform(f)) { app in
            try app.store.raise(.chainBroken(seq: 7, at: WireTime(date: t0)))
            try app.store.raise(.faceIDChanged(at: WireTime(date: t0)))
        }
        let sent = f.requests.count
        let chain = try #require(a.alarms.first)
        #expect(a.alarms.map(\.id) == ["chain:7", "faceid"] && chain.id == "chain:7")
        a.acknowledge(chain)
        #expect(a.alarms.map(\.id) == ["faceid"])
        #expect(try a.store.alarms().map(\.acknowledgedAt) == [WireTime(date: t0), nil])
        #expect(f.requests.count == sent)
    }

    /// F2: the freshness line counts every alarm that stands, of each kind, slices A's rewound audit and B's Face ID change
    /// among them, as its second segment, and an acknowledged one no longer.
    @Test func theFreshnessLineCountsTheAlarmsThatStand() async throws {
        let device = Device(
            deviceId: "9f2a3b4c5d6e", name: "iPad", platform: "ipados", keyStorage: "secure-enclave", state: .active,
            awaiting: [], pairedAt: nil, revokedAt: nil, approvedBy: nil, sigKeySha256: "", rosterKeySha256: "", build: nil)
        let a = try await launched(platform(fake())) { app in
            try app.store.raise(.chainBroken(seq: 7, at: WireTime(date: t0)))
            try app.store.raise(.chainRewound(seq: 9, at: WireTime(date: t0)))
            try app.store.raise(
                .stranger(id: "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", deviceName: "iPhone", at: WireTime(date: t0)))
            try app.store.raise(.unseen(device, at: WireTime(date: t0)))
            try app.store.raise(.faceIDChanged(at: WireTime(date: t0)))
        }
        #expect(a.alarms.count == 5)
        // The rig's fake answers no sync here, so the line's first segment is the never-synced `Offline`.
        #expect(a.freshness == "Offline · 5 alarms")
        for alarm in a.alarms.dropLast() { a.acknowledge(alarm) }
        #expect(a.freshness == "Offline · 1 alarm")
        a.acknowledge(try #require(a.alarms.first))
        #expect(a.freshness == "Offline")
    }

    // MARK: This device, items and chats

    @Test func thisDeviceSummarisesItsKeys() async throws {
        let a = try await launched(platform(fake()))
        let summary = try #require(await a.thisDevice())
        let keys = try a.keys.current()
        #expect(summary.keyStorage == .software)
        #expect(summary.sigFingerprint == String(SHA256.hash(data: keys.sig.publicKeyX963).hex.prefix(16)))
        #expect(summary.rosterFingerprint == String(SHA256.hash(data: keys.roster.publicKeyX963).hex.prefix(16)))
        #expect(summary.sigFingerprint.count == 16 && summary.sigFingerprint != summary.rosterFingerprint)
    }

    @Test func itemsComeInTheirOrderAndEachChatHasOneModel() async throws {
        let a = try await launched(platform(fake()))
        await a.networkChanged()
        #expect(a.items(ids: [item(6).id, "qna:000000000000", poll]).map(\.id) == [item(6).id, poll])
        let chat = try #require(a.chatModel(for: item(8)))
        #expect(a.chatModel(for: item(8)) === chat && a.chatModel(for: item(9)) !== chat)
    }

    /// A chat whose screen closed lets its model go once no hold of its is pending: at once when none is, and once its hold
    /// has ended when one is, so that its own Undo still reaches it meanwhile; opening the chat again keeps the model (ruling
    /// on Task 30's chat models, Task 30b).
    @Test func aClosedChatsModelGoesOnceNoHoldOfItsIsPending() async throws {
        let clock = TestClock(), f = fake { clock.now }
        let a = try await launched(platform(f, now: { clock.now }))
        await a.networkChanged()
        let chat = item(8)
        weak let first = a.chatModel(for: chat)
        #expect(first != nil)
        a.chatClosed(chat.id)
        #expect(first == nil, "no hold pending: it goes at once")

        var model = try #require(a.chatModel(for: chat))
        weak let second = model
        model.draft = "Migrate it."
        await model.send()
        #expect(a.flow?.strip?.text == "Message to ingest-worker-3 · Undo")
        a.chatClosed(chat.id)
        #expect(a.chatModel(for: chat) === second, "its hold is pending: it stays, and opening it again keeps it")
        a.chatClosed(chat.id)
        model = try #require(a.chatModel(for: item(9)))
        clock.advance(4)
        f.advance(to: clock.now)
        await a.networkChanged()
        try await until { second == nil }
    }

    /// Two windows of an iPad can show one chat (§11): both screens take its one model, which `InboxApp` keeps, as it keeps
    /// every model it tells hera's changes to, while either screen is open, and lets go once both have closed.
    @Test func aChatOnTwoScreensKeepsItsModelUntilBothHaveClosed() async throws {
        let a = try await launched(platform(fake()))
        await a.networkChanged()
        let chat = item(8)
        weak let model = a.chatModel(for: chat)
        #expect(model != nil && a.chatModel(for: chat) === model, "both screens take the one model")
        a.chatClosed(chat.id)
        #expect(model != nil, "the other screen still shows the chat")
        a.chatClosed(chat.id)
        #expect(model == nil, "both have closed, and no hold of its is pending")
    }

    /// A change re-reads the stored messages of the open chats it names, by an item or a message, and of no other, so that
    /// the work per change does not grow with every chat opened (ruling on Task 30's chat models, Task 30b).
    @Test func aChangeReReadsOnlyTheChatsItNames() async throws {
        let f = fake()
        let a = try await launched(platform(f))
        await a.networkChanged()
        let named = try #require(a.chatModel(for: item(8)))
        await named.load()
        let other = try #require(a.chatModel(for: item(9)))
        await other.load()
        #expect(named.entries.map(\.id) == fixtureMessages && other.entries.isEmpty)
        let note = #"""
            {"chat_id": "\#(item(9).id)", "message_id": "m-3000", "seq": 900, "rev": 1, "from": "agent", "via": null, "device_id": null, "at": "2026-11-07T22:19:00.000Z", "text": "Read it.", "format": "plain", "ask": null, "binding": null, "divider": null, "after_other_input": false, "delivery": null, "withheld": false}
            """#
        let message = try WireCoding.decoder.decode(ChatMessage.self, from: Data(note.utf8))
        try a.store.apply(SyncBatch(
            items: [], messages: [message], holds: [], roster: nil, next: try a.store.cursor(), counts: nil, health: nil,
            audit: nil))
        f.emit(archiveMigrated)
        await a.networkChanged()
        try await until { named.entries.map(\.id) == fixtureMessages + ["m-2000"] }
        #expect(other.entries.isEmpty, "a change that names neither its item nor its messages leaves it as it was")
    }

    /// A change clears the offline line of every open chat, one it does not name included, since it heard hera; it gives
    /// stored messages only to the chats it names. A personal chat whose Send again found hera unreachable says so until the
    /// next change, not until a change names it (ruling on the chat's lines, Task 25b; ruling on Task 30's chat models, Task
    /// 30b; review 1 of Task 30b).
    @Test func aChangeClearsTheOfflineLineOfAChatItDoesNotName() async throws {
        let f = fake()
        let a = try await launched(platform(f))
        await a.networkChanged()
        let chat = try #require(a.chatModel(for: item(8)))
        await chat.load()
        f.fail(.lan, with: .lost, times: 1)
        f.fail(.wg, with: .lost, times: 1)
        await a.networkChanged()
        #expect(a.connection == .offline(lastSynced: t0))
        await chat.resend("m-1000")
        #expect(chat.line == "Offline · last synced 22:20")
        let note = #"""
            {"chat_id": "\#(item(8).id)", "message_id": "m-3000", "seq": 900, "rev": 1, "from": "agent", "via": null, "device_id": null, "at": "2026-11-07T22:19:00.000Z", "text": "Read it.", "format": "plain", "ask": null, "binding": null, "divider": null, "after_other_input": false, "delivery": null, "withheld": false}
            """#
        let message = try WireCoding.decoder.decode(ChatMessage.self, from: Data(note.utf8))
        try a.store.apply(SyncBatch(
            items: [], messages: [message], holds: [], roster: nil, next: try a.store.cursor(), counts: nil, health: nil,
            audit: nil))
        await a.networkChanged()
        try await until { chat.line == nil }
        #expect(chat.entries.map(\.id) == fixtureMessages, "a change that names neither its item nor its messages gives it none")
    }

    /// A second swipe refused while the first is still out leaves the first's Undo counted: swipes are known by their answers,
    /// not by their items (ruling on Task 30's swipes, Task 30b).
    @Test func aSecondSwipeRefusedWhileTheFirstIsOutKeepsTheFirstsCorrection() async throws {
        let held = Holding(fake(), holding: "/v1/items/\(poll)/answer")
        let a = try await launched(platform(held))
        await a.networkChanged()
        let swipe = Task { await a.swipeAnswer(item(0), key: "1", full: true) }
        try await held.arrived()
        await a.undo()
        await a.swipeAnswer(item(0), key: "2", full: true)
        #expect(try records(a).isEmpty, "the refused second swipe writes no record")
        held.release()
        await swipe.value
        let record = try #require(try records(a).first)
        #expect(try records(a).count == 1 && record.key == "1" && record.fullSwipe && record.corrected)
    }

    /// `local` is the device's own marks as the stream last got them: an answer on its way, then nothing once a sync settles
    /// it (Task 32 builds the rows on it).
    @Test func localIsTheMarksTheStreamGot() async throws {
        let clock = TestClock(), f = fake { clock.now }
        let held = Holding(f, holding: "/v1/items/\(poll)/answer")
        let a = try await launched(platform(held, now: { clock.now }))
        await a.networkChanged()
        #expect(a.local.sending.isEmpty && a.local.queued.isEmpty)
        let swipe = Task { await a.swipeAnswer(item(0), key: "1", full: false) }
        try await held.arrived()
        try await until { a.local.sending == [poll] }
        held.release()
        await swipe.value
        #expect(a.local.sending == [poll], "held, its receipt not yet final")
        clock.advance(4)
        f.advance(to: clock.now)
        await a.networkChanged()
        try await until { a.local.sending.isEmpty }
    }

    @Test func anItemOpenedLosesItsUnopenedDotAtOnce() async throws {
        let f = fake()
        let a = try await launched(platform(f))
        await a.networkChanged()
        let row = { RowPresentation.make(item: item(0), local: a.local, now: t0, timeZone: .gmt) }
        #expect(row().unopened && !a.local.opened.contains(poll))
        let requestsBefore = f.requests.count
        a.markOpened(poll)
        #expect(a.local.opened.contains(poll) && !row().unopened, "no sync comes between")
        #expect(try a.store.openedIds().contains(poll))
        #expect(f.requests.count == requestsBefore, "nothing goes to hera")
        a.markOpened(poll)
        #expect(a.local.opened.contains(poll), "opening it again changes nothing")
    }

    /// F12: after a `410 resync`, an open chat pages its messages back from `GET /v1/chats/{id}/messages`, so that the
    /// conversation the resync emptied from the store comes back.
    @Test func anOpenChatIsRefilledAfterAResync() async throws {
        let f = fake()
        let a = try await launched(platform(f))
        // A refill starts only while the app is in front (the re-review of slice A): the app comes to the front first.
        await a.foreground()
        let chat = try #require(a.chatModel(for: item(8)))
        await chat.load()
        f.script("GET", "/v1/sync", status: 410, json: #"{"error": {"code": "resync", "reason": "Too far behind: reloading.", "args": {"oldest": 900, "head": 1012}, "retry_after_s": null}}"#)
        await a.networkChanged()
        try await until { chat.entries.contains { $0.id == "m-1000" } }
        #expect(requests(f, to: "/v1/chats/\(item(8).id)/messages").count >= 1)
        #expect(try a.store.messages(chatId: item(8).id).contains { $0.messageId == "m-1000" })
        await a.background()
    }

    /// The re-review of slice A (M37): the background's stop ends a chat's refill on its way, leaving the chat to be refilled;
    /// out of the front, a change starts no refill; back in front, hera heard refills the chat.
    @Test func aChatsRefillStartsOnlyInFrontAndStopsWithTheBackground() async throws {
        let f = fake(), path = "/v1/chats/\(item(8).id)/messages", h = Holding(f, holding: path, cancellable: true)
        let a = try await launched(platform(h))
        await a.foreground()
        let chat = try #require(a.chatModel(for: item(8)))
        await chat.load()
        f.script("GET", "/v1/sync", status: 410, json: #"{"error": {"code": "resync", "reason": "Too far behind: reloading.", "args": {"oldest": 900, "head": 1012}, "retry_after_s": null}}"#)
        await a.networkChanged()
        try await h.arrived()
        await a.background()
        #expect(try a.store.refillEpoch(chatId: item(8).id) != nil && a.store.messages(chatId: item(8).id).isEmpty)
        f.emit(archiveMigrated)
        await a.networkChanged()
        // The chat gets its message only from the change, after hera heard: the change has then been applied. The 200 ms
        // check is of something that must not happen (F27).
        try await until { chat.entries.contains { $0.id == "m-2000" } }
        try await Task.sleep(for: .milliseconds(200))
        #expect(h.listeners(to: path).count == 1, "no refill starts out of the front")
        await a.foreground()
        try await until { chat.entries.contains { $0.id == "m-1000" } }
        #expect(h.listeners(to: path).count == 2)
        #expect(try a.store.refillEpoch(chatId: item(8).id) == nil)
        await a.background()
    }

    /// The re-review of the residual round: a chat whose last screen closes while its refill is on its way has that refill
    /// stopped with its model, so that nothing goes on paging and writing for a model nobody holds; the chat is left to be
    /// refilled. The 200 ms check is of something that must not happen (F27): the held page, let through, written all the same.
    @Test func aChatClosedWhileItsRefillRunsStopsTheRefill() async throws {
        let f = fake(), path = "/v1/chats/\(item(8).id)/messages", h = Holding(f, holding: path)
        let a = try await launched(platform(h))
        await a.foreground()
        let chat = try #require(a.chatModel(for: item(8)))
        await chat.load()
        f.script("GET", "/v1/sync", status: 410, json: #"{"error": {"code": "resync", "reason": "Too far behind: reloading.", "args": {"oldest": 900, "head": 1012}, "retry_after_s": null}}"#)
        await a.networkChanged()
        try await h.arrived()
        a.chatClosed(item(8).id)
        h.release()
        try await Task.sleep(for: .milliseconds(200))
        #expect(try a.store.refillEpoch(chatId: item(8).id) != nil && a.store.messages(chatId: item(8).id).isEmpty)
        await a.background()
    }

    /// F22 (as amended): a resync and the refill after it, end to end against the fake with nothing scripted. A cursor above
    /// hera's head is hera's own 410 `resync` (M23); the resync takes the open items and the head and empties the stored
    /// messages, and the discussion chat, opened, pages its messages back from `GET /v1/chats/{id}/messages`: the three the
    /// log carries and the three only that call serves, in their place order (M24, M46).
    @Test func aResyncTheFakeAsksForIsFollowedByTheChatsRefill() async throws {
        let f = fake()
        let a = try await launched(platform(f))
        // A refill starts only while the app is in front (the re-review of slice A): the app comes to the front first.
        await a.foreground()
        #expect(try a.store.messages(chatId: item(8).id).map(\.messageId).sorted() == fixtureMessages.sorted())
        try a.store.apply(SyncBatch(
            items: [], messages: [], holds: [], roster: nil, next: 2000, counts: nil, health: nil, audit: nil))
        await a.networkChanged()
        try await until { try a.store.cursor() == 1012 }
        #expect(requests(f, to: "/v1/items").contains { $0.query == "state=open" }, "the resync read the open items")
        #expect(try a.store.messages(chatId: item(8).id).isEmpty, "the resync emptied the stored messages")
        let chat = try #require(a.chatModel(for: item(8)))
        await chat.load()
        let all = ["m-995", "7d3e9c1a-5b2f-4e8d-9a6c-1f2e3d4c5b6a", "m-999", "m-996", "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", "m-1000"]
        try await until { chat.entries.map(\.id) == all }
        #expect(requests(f, to: "/v1/chats/\(item(8).id)/messages").count == 1)
        #expect(try a.store.messages(chatId: item(8).id).count == 6)
        await a.background()
    }

    @Test func everyOpenChatGetsItsMessagesAfterEachChange() async throws {
        let f = fake()
        let a = try await launched(platform(f))
        await a.networkChanged()
        let chat = try #require(a.chatModel(for: item(8)))
        await chat.load()
        #expect(chat.entries.map(\.id) == fixtureMessages)
        f.emit(archiveMigrated)
        await a.networkChanged()
        try await until { chat.entries.map(\.id) == fixtureMessages + ["m-2000"] }
    }
}

/// The fake gateway, with the `after + 1`th request to `path` held on its way until the test lets it through, or fails it.
/// It notes the listener of every attempt.
final class Holding: HTTPTransport, Sendable {
    private struct State {
        var seen = 0
        var arrived = false
        var outcome: Result<Void, TransportError>?
        var waiting: CheckedContinuation<Result<Void, TransportError>, Never>?
        var attempts: [(path: String, listener: Listener)] = []
    }

    let gateway: FakeGateway
    private let path: String
    private let after: Int
    private let accepting: Bool
    private let cancellable: Bool
    private let state = Mutex(State())

    /// With `accepting`, hera takes the held request before it is held, so that a release `failing` loses hera's reply to a
    /// request hera accepted, as a connection that drops after the request went does (F25). With `cancellable`, a task
    /// cancelled while its request is held stops waiting (`hold()`); without it, the request ends only at `release`, as one
    /// whose end the app must wait for.
    init(_ gateway: FakeGateway, holding path: String, after: Int = 0, accepting: Bool = false, cancellable: Bool = false) {
        self.gateway = gateway
        self.path = path
        self.after = after
        self.accepting = accepting
        self.cancellable = cancellable
    }

    func send(_ request: HTTPRequest, via listener: Listener, timeout: Duration) async throws -> HTTPResponse {
        state.withLock { $0.attempts.append((request.path, listener)) }
        guard holds(request) else { return try await gateway.send(request, via: listener, timeout: timeout) }
        if accepting {
            let response = try await gateway.send(request, via: listener, timeout: timeout)
            try await hold().get()
            return response
        }
        try await hold().get()
        return try await gateway.send(request, via: listener, timeout: timeout)
    }

    /// The listeners the attempts to `path` went to, in order, those that failed or are held included.
    func listeners(to path: String) -> [Listener] {
        state.withLock { $0.attempts.filter { $0.path == path }.map(\.listener) }
    }

    func lines(_ request: HTTPRequest, via listener: Listener) async throws
        -> (status: Int, body: Data?, lines: AsyncThrowingStream<String, any Error>)
    {
        try await gateway.lines(request, via: listener)
    }

    /// Returns once the held request has arrived; fails after 60 s, a bound for a hung test only (F27).
    func arrived() async throws {
        let deadline = ContinuousClock.now + .seconds(60)
        while !state.withLock({ $0.arrived }) {
            try #require(ContinuousClock.now < deadline, "no request to \(path) within 60 s")
            try await Task.sleep(for: .milliseconds(1))
        }
    }

    /// Lets the held request through to the gateway, or, with `failing`, fails it there as a listener would.
    func release(failing error: TransportError? = nil) {
        let outcome: Result<Void, TransportError> = error.map { .failure($0) } ?? .success(())
        let waiting = state.withLock { state in
            state.outcome = outcome
            defer { state.waiting = nil }
            return state.waiting
        }
        waiting?.resume(returning: outcome)
    }

    /// Whether `request` is the one to hold.
    private func holds(_ request: HTTPRequest) -> Bool {
        state.withLock { state in
            guard request.path == path else { return false }
            state.seen += 1
            return state.seen == after + 1
        }
    }

    /// Waits for `release`. With `cancellable`, a task cancelled while it waits stops waiting and throws `CancellationError`,
    /// as a cancelled call on the network does, so that the app's stop of a request held here ends (the re-review of
    /// slice A).
    private func hold() async throws -> Result<Void, TransportError> {
        let cancellable = self.cancellable
        let outcome = await withTaskCancellationHandler {
            await withCheckedContinuation { continuation in
                let outcome = state.withLock { state in
                    state.arrived = true
                    let stopped = cancellable && Task.isCancelled
                    if state.outcome == nil && !stopped { state.waiting = continuation }
                    return state.outcome ?? (stopped ? .failure(.lost) : nil)
                }
                if let outcome { continuation.resume(returning: outcome) }
            }
        } onCancel: {
            guard cancellable else { return }
            state.withLock { state in
                defer { state.waiting = nil }
                return state.waiting
            }?.resume(returning: .failure(.lost))
        }
        if cancellable { try Task.checkCancellation() }
        return outcome
    }
}

/// A sleep the test drives: each sleep lasts until the test ends it with `step()`, or its task is cancelled.
final class Ticks: Sendable {
    private struct State {
        var begun = 0
        var sleeping: CheckedContinuation<Void, any Error>?
    }

    private let state = Mutex(State())

    func sleep() async throws {
        try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { continuation in
                state.withLock { state in
                    state.begun += 1
                    state.sleeping = continuation
                }
                if Task.isCancelled { wake(throwing: CancellationError()) }
            }
        } onCancel: {
            wake(throwing: CancellationError())
        }
    }

    /// Returns once a sleep is under way; fails after 60 s, a bound for a hung test only (F27).
    func sleeping() async throws {
        try await until { $0.sleeping != nil }
    }

    /// Ends the sleep under way, and returns once the next has begun: the tick between them has run.
    func step() async throws {
        try await sleeping()
        let begun = state.withLock { $0.begun }
        wake()
        try await until { $0.begun > begun && $0.sleeping != nil }
    }

    private func wake(throwing error: (any Error)? = nil) {
        guard let sleeping = state.withLock({ state in
            defer { state.sleeping = nil }
            return state.sleeping
        }) else { return }
        if let error { sleeping.resume(throwing: error) } else { sleeping.resume() }
    }

    private func until(_ ready: (State) -> Bool) async throws {
        let deadline = ContinuousClock.now + .seconds(60)
        while !state.withLock({ ready($0) }) {
            try #require(ContinuousClock.now < deadline, "the ticks did not move within 60 s")
            try await Task.sleep(for: .milliseconds(1))
        }
    }
}
