import CryptoKit
import Foundation
import Synchronization
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// 2026-11-07T22:20:05Z, the fixtures' now.
private let t0 = Date(timeIntervalSince1970: 1_794_090_005)

/// What `InboxAppTests` leaves open about the composition root (§5.5 to §5.7, §6.5, §6.6, §7.5, §9.5, §13.1, §13.3, §13.7,
/// §14.3, C1.6, C2.4, C10.2, CC-16, CC-23, PP-9): a revocation, also one that meets a sync on its way; the listener order
/// relearnt; the freshness line; the settings and VoiceOver's hold; the outbox's flushes, old answers and expired messages; an
/// Undo whose call was lost; the time log's swipe records and corrections; the device's `sending` mark on the stream; the
/// refresh request; links and presence; the ticks and the live loop; Positron text at background; whole items; the prune;
/// the alarms; this device's keys, the stored items, the chat models, and the messages every open chat gets.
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

    /// Waits, 2 ms at a time and for at most 5 s, until `ready` holds, for what the app does in a task of its own.
    func until(_ ready: () throws -> Bool) async throws {
        let deadline = ContinuousClock.now + .seconds(5)
        while try !ready() {
            try #require(ContinuousClock.now < deadline, "waited 5 s")
            try await Task.sleep(for: .milliseconds(2))
        }
    }

    // MARK: Revocation (§13.7, C4.4)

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
        let sent = f.requests.count
        await a.networkChanged()
        await a.foreground()
        #expect(f.requests.count == sent)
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

    /// An answer John undid before its call was lost waits for a sync: one served a minute after the request began that shows
    /// the item without the answer ends it, and one served sooner keeps it, since hera may not have taken the request yet. The
    /// app gives the flow each sync page's `server_time` with the stored item (ruling on Task 25b's I-2, Task 30b).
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
        try await until { chat.entries.map(\.id) == ["m-2000"] }
        #expect(a.flow?.sending == [poll] && !a.stream.displayedIDs.contains(poll), "a sync 30 s on keeps it")
        clock.advance(30)
        await a.networkChanged()
        try await until { a.flow?.sending == [] }
        #expect(a.stream.displayedIDs.contains(poll))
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
        for index in [0, 4, 6] {
            await a.swipeAnswer(item(index), key: "1", full: true)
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
        #expect(try a.store.meta(.settings, as: Settings.self)?.fullSwipeTrippedAt == t0)

        clock.advance(31 * 86_400)
        let relaunched = try await launched(platform(fake { clock.now }, directory: directory, now: { clock.now }))
        await relaunched.networkChanged()
        #expect(try relaunched.timing.records(since: WireTime(millis: 0)).isEmpty, "the records have aged out")
        #expect(!relaunched.fullSwipeEnabled && relaunched.settings.fullSwipeTrippedAt == t0)
        relaunched.settings.fullSwipe = .on
        #expect(relaunched.fullSwipeEnabled && relaunched.settings.fullSwipeTrippedAt == nil)
        relaunched.settings.fullSwipe = .automatic
        #expect(relaunched.fullSwipeEnabled && relaunched.settings.fullSwipeTrippedAt == nil)
        #expect(try relaunched.store.meta(.settings, as: Settings.self) == Settings())
        relaunched.settings.fullSwipe = .off
        #expect(!relaunched.fullSwipeEnabled && relaunched.settings.fullSwipeTrippedAt == nil)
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
    /// shows the stream again with the same, which would empty `departed` before the screen read it.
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
        try await until { chat.entries.map(\.id) == ["m-2000"] }
        await Task.yield()
        #expect(a.flow?.sending == [] && a.stream.departed == [elsewhere])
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

    // MARK: Links, presence, ticks and the live loop (§5.5, §6.5, C2.4, CC-16)

    @Test func linksWaitForAPairing() async throws {
        let f = fake()
        let a = try await launched(platform(f), paired: false)
        await a.open(URL(string: "agentinbox://item/2805c8d5d9dfcc11")!)
        await a.open(URL(string: "agentinbox://stream")!)
        await a.networkChanged()
        #expect(a.route == .pairing && f.requests.isEmpty && a.flow == nil && a.chatModel(for: item(8)) == nil)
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
        try await until { requests(f, to: "/v1/presence").count >= 2 }
        try await Task.sleep(for: .milliseconds(100))
        #expect(bodies(f, to: "/v1/presence") == [
            #"{"foreground":true,"touched_at":"2026-11-07T22:20:35.000Z"}"#,
            #"{"foreground":true,"touched_at":"2026-11-07T22:20:45.000Z"}"#,
        ])
        await a.background()
        #expect(bodies(f, to: "/v1/presence").last == #"{"foreground":false,"touched_at":null}"#)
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
        f.emit(#"{"seq": 1014, "at": "2026-11-07T22:20:07.000Z", "type": "fleet2", "data": {}}"#)
        try await Task.sleep(for: .milliseconds(200))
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
        // The change that reports the revocation may run `revoked()` past the sync's return: wait for its purge.
        let deadline = ContinuousClock.now + .seconds(5)
        while await a.positron.count != 0 {
            try #require(ContinuousClock.now < deadline, "the revocation left the cache full for 5 s")
            try await Task.sleep(for: .milliseconds(2))
        }
        held.release()
        _ = await reading.value
        #expect(await a.positron.count == 0)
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

    @Test func everyOpenChatGetsItsMessagesAfterEachChange() async throws {
        let f = fake()
        let a = try await launched(platform(f))
        await a.networkChanged()
        let chat = try #require(a.chatModel(for: item(8)))
        await chat.load()
        #expect(chat.entries.isEmpty)
        f.emit(archiveMigrated)
        await a.networkChanged()
        try await until { chat.entries.map(\.id) == ["m-2000"] }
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
    private let state = Mutex(State())

    init(_ gateway: FakeGateway, holding path: String, after: Int = 0) {
        self.gateway = gateway
        self.path = path
        self.after = after
    }

    func send(_ request: HTTPRequest, via listener: Listener, timeout: Duration) async throws -> HTTPResponse {
        state.withLock { $0.attempts.append((request.path, listener)) }
        if holds(request) { try await hold().get() }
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

    /// Returns once the held request has arrived; fails after 5 s.
    func arrived() async throws {
        let deadline = ContinuousClock.now + .seconds(5)
        while !state.withLock({ $0.arrived }) {
            try #require(ContinuousClock.now < deadline, "no request to \(path) within 5 s")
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

    private func hold() async -> Result<Void, TransportError> {
        await withCheckedContinuation { continuation in
            let outcome = state.withLock { state in
                state.arrived = true
                if state.outcome == nil { state.waiting = continuation }
                return state.outcome
            }
            if let outcome { continuation.resume(returning: outcome) }
        }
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

    /// Returns once a sleep is under way; fails after 5 s.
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
        let deadline = ContinuousClock.now + .seconds(5)
        while !state.withLock({ ready($0) }) {
            try #require(ContinuousClock.now < deadline, "the ticks did not move within 5 s")
            try await Task.sleep(for: .milliseconds(1))
        }
    }
}
