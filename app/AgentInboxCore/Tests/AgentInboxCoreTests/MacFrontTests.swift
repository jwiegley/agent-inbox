import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// 2026-11-07T22:20:05Z, the fixtures' now.
private let t0 = Date(timeIntervalSince1970: 1_794_090_005)

/// A desktop's front (§9.4, §11, §13.13, C1.6, CC-16): on a Mac a key press is a touch, for presence and the filter's idle
/// clock, and holds no arrivals; another app in front covers nothing, the background and the screen lock cover the window,
/// and Positron text goes after 10 minutes with no click or key press in the app.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20).
@MainActor @Suite struct MacFrontTests {
    let pairing = Pairing(
        gateway: "hera", env: .prod, lan: HostPort(host: "192.168.1.10", port: 7443),
        wg: HostPort(host: "10.100.0.1", port: 7443), pin: String(repeating: "a", count: 64), deviceId: "7c1e2b9a40d3",
        name: "Mac", keysEnrolled: true)
    let positronId = "qna:7d0e4b1c9a2f"
    let chatId = "chat:48d63b54-1793914207"

    func platform(
        _ transport: any HTTPTransport, platformName: String = "macos", idlePurgeAfter: TimeInterval? = nil,
        now: @escaping @Sendable () -> Date,
        sleep: @escaping @Sendable (Duration) async throws -> Void = { _ in throw CancellationError() }
    ) -> Platform {
        Platform(
            secrets: MemorySecretStore(), keyFactory: SoftwareKeyFactory(), transport: { _ in transport }, badge: Recorder(),
            protector: NoProtection(), storeDirectory: nil, build: BuildReport(commit: "dev", profileExpiresAt: nil),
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

    func fake(_ now: @escaping @Sendable () -> Date = { t0 }) -> FakeGateway {
        FakeGateway(now: now)
    }

    func bodies(_ fake: FakeGateway, to path: String) -> [String] {
        fake.requests.filter { $0.path == path }.map { String(decoding: $0.body, as: UTF8.self) }
    }

    // MARK: Presence (CC-16)

    /// A key press reports presence as a touch does, at most once every 10 s while in front, and holds no arrivals: no key
    /// is a finger on the list (§5.7).
    @Test func keysReportPresenceAsTouchesDoAndHoldNothing() async throws {
        let clock = TestClock(), f = fake { clock.now }
        let a = try await launched(platform(f, platformName: "macos", now: { clock.now }))
        await a.foreground()
        a.keyed()
        clock.advance(5)
        a.keyed()
        clock.advance(10)
        a.keyed()
        #expect(!a.stream.isHolding)
        await a.background()
        #expect(bodies(f, to: "/v1/presence") == [
            #"{"foreground":true,"touched_at":"2026-11-07T22:20:05.000Z"}"#,
            #"{"foreground":true,"touched_at":"2026-11-07T22:20:20.000Z"}"#,
            #"{"foreground":false,"touched_at":null}"#,
        ])
    }

    /// A key press anywhere in the app reaches the app last made, which makes itself the keys' app as it is made
    /// (`KeyActivity`): it restarts the filter's idle clock, as a touch does (§5.5, CC-16). Nothing waits between the making
    /// and the press, so that no other app is made meanwhile.
    @Test func aKeyPressReachesTheAppLastMade() throws {
        let clock = TestClock()
        let a = try InboxApp(platform: platform(fake { clock.now }, now: { clock.now }))
        #expect(KeyActivity.app === a)
        a.stream.filter = StreamFilter(kinds: [], host: "andoria-08", group: nil, steward: nil, topic: nil, riskyOnly: false)
        clock.advance(300)
        KeyActivity.noted()
        a.stream.expireFilter(now: clock.now.addingTimeInterval(300))
        #expect(a.stream.filter != nil)
        a.stream.expireFilter(now: clock.now.addingTimeInterval(600))
        #expect(a.stream.filter == nil)
    }

    /// A field's write is John's own edit, a key press, only when it changes the text (`KeyActivity.wrote(_:over:)`): a write
    /// of the text the field holds already, as a field may echo what the app put there, restarts no clock, and a write that
    /// changes it restarts the filter's as a key does (CC-16). Nothing waits between the making and the writes.
    @Test func aFieldsWriteIsAKeyOnlyWhenItChangesTheText() throws {
        let clock = TestClock()
        let a = try InboxApp(platform: platform(fake { clock.now }, now: { clock.now }))
        let filter = StreamFilter(kinds: [], host: "andoria-08", group: nil, steward: nil, topic: nil, riskyOnly: false)
        a.stream.filter = filter
        clock.advance(300)
        KeyActivity.wrote("kept", over: "kept")
        a.stream.expireFilter(now: clock.now.addingTimeInterval(299))
        #expect(a.stream.filter != nil)
        a.stream.expireFilter(now: clock.now.addingTimeInterval(300))
        #expect(a.stream.filter == nil)                // 600 s after the filter was set: the unchanged write was no key
        a.stream.filter = filter
        clock.advance(300)
        KeyActivity.wrote("kept, and more", over: "kept")
        a.stream.expireFilter(now: clock.now.addingTimeInterval(599))
        #expect(a.stream.filter != nil)                // the changed write was one
        a.stream.expireFilter(now: clock.now.addingTimeInterval(600))
        #expect(a.stream.filter == nil)
    }

    /// A key restarts the filter's idle clock where a touch started it (§5.5): 600 s after the touch, with a key between, the
    /// filter stands, and it goes 600 s after the key.
    @Test func aKeyRestartsTheFiltersIdleClock() async throws {
        let clock = TestClock(), ticks = Ticks(), f = fake { clock.now }
        let a = try await launched(platform(f, now: { clock.now }, sleep: { _ in try await ticks.sleep() }))
        await a.foreground()
        try await ticks.sleeping()
        a.stream.filter = StreamFilter(kinds: [], host: "andoria-08", group: nil, steward: nil, topic: nil, riskyOnly: false)
        a.touched(by: "w")
        a.stream.setHolding(false, by: "w")
        clock.advance(300); try await ticks.step()
        a.keyed()
        clock.advance(300); try await ticks.step()
        #expect(a.stream.filter != nil)                // 600 s after the touch, 300 s after the key
        clock.advance(299); try await ticks.step()
        #expect(a.stream.filter != nil)
        clock.advance(1); try await ticks.step()
        #expect(a.stream.filter == nil)
        await a.background()
    }

    /// John's own edit of a chat's composer is a key press, since a key typed into a field reaches no responder of the
    /// window's: it ends an idle purge and tells hera that John is here. Text the app itself puts in the composer is none:
    /// the stored draft a load brings and what the flow puts back leave an idled Mac idled and tell hera nothing, and so does
    /// the field's write of that same text back, which changes nothing (CC-16, §13.13).
    @Test func onlyJohnsOwnEditOfTheComposerIsAKey() async throws {
        let clock = TestClock(), ticks = Ticks(), f = fake { clock.now }
        let a = try await launched(platform(f, idlePurgeAfter: 600, now: { clock.now }, sleep: { _ in try await ticks.sleep() }))
        await a.networkChanged()
        await a.foreground()
        try await ticks.sleeping()
        let chat = try #require(Fixtures.streamBasicItems().first { $0.id == chatId })
        try a.store.setDraft("kept", chatId: chatId)
        let model = try #require(a.chatModel(for: chat))
        clock.advance(600); try await ticks.step()
        #expect(!a.mayShowPositronText && bodies(f, to: "/v1/presence").isEmpty)
        await model.load()
        #expect(model.draft == "kept")
        model.takeBack(text: "put back", line: nil)
        #expect(model.draft == "put back\nkept")
        #expect(!a.mayShowPositronText && bodies(f, to: "/v1/presence").isEmpty)
        model.typed(model.draft)
        #expect(model.draft == "put back\nkept" && !a.mayShowPositronText && bodies(f, to: "/v1/presence").isEmpty)
        model.typed("put back\nkept, and more")
        #expect(model.draft == "put back\nkept, and more" && a.mayShowPositronText)
        await a.background()
        #expect(bodies(f, to: "/v1/presence") == [
            #"{"foreground":true,"touched_at":"2026-11-07T22:30:05.000Z"}"#,
            #"{"foreground":false,"touched_at":null}"#,
        ])
    }

    /// A key press in the app is a touch on any device with a hardware keyboard, an iPad's as a Mac's, and out of the front
    /// tells hera nothing (CC-16, §9.2).
    @Test func anIPadsKeyIsATouchAsAMacsIs() async throws {
        let clock = TestClock(), f = fake { clock.now }
        let a = try await launched(platform(f, platformName: "ipados", now: { clock.now }))
        a.keyed()
        await a.foreground()
        a.keyed()
        #expect(!a.stream.isHolding)
        await a.background()
        #expect(bodies(f, to: "/v1/presence") == [
            #"{"foreground":true,"touched_at":"2026-11-07T22:20:05.000Z"}"#,
            #"{"foreground":false,"touched_at":null}"#,
        ])
    }

    // MARK: The cover and the front (§9.4, §11)

    @Test func theIPhoneKeepsItsRules() {
        var r = FrontRule(desktop: false)
        #expect(r.phase(.inactive) == nil && r.phase(.active) == .cameToFront && r.phase(.inactive) == nil)
        #expect(r.phase(.background) == .leftFront)
        #expect(r.phase(.active) == .cameToFront && r.phase(.background) == .leftFront)   // a second visit
        // A launch into the background leaves the front, as every `.background` does.
        var launch = FrontRule(desktop: false)
        #expect(launch.phase(.background) == .leftFront)
        // The iPhone's lock is a background: the screen's lock moves nothing and holds nothing back.
        var locked = FrontRule(desktop: false)
        #expect(locked.screenLocked(true) == nil && locked.phase(.active) == .cameToFront)
        #expect(locked.screenLocked(false) == nil && locked.screenLocked(true) == nil)
        #expect(FrontRule.covered(phase: .inactive, locked: false, desktop: false))
        #expect(!FrontRule.covered(phase: .active, locked: false, desktop: false))
    }

    @Test func anotherAppInFrontCoversNothingOnTheMac() {
        var r = FrontRule(desktop: true)
        #expect(r.phase(.inactive) == .cameToFront && r.phase(.active) == nil && r.phase(.inactive) == nil)
        #expect(!FrontRule.covered(phase: .inactive, locked: false, desktop: true))
        #expect(FrontRule.showsPositronText(phase: .inactive, locked: false, desktop: true))
        #expect(FrontRule.covered(phase: .background, locked: false, desktop: true))
    }

    @Test func aScreenLockLeavesTheFrontAndAnUnlockComesBack() {
        var r = FrontRule(desktop: true)
        #expect(r.phase(.active) == .cameToFront)
        #expect(r.screenLocked(true) == .leftFront && r.screenLocked(true) == nil)
        #expect(FrontRule.covered(phase: .active, locked: true, desktop: true))
        // While the screen is locked, no phase brings the app to the front.
        #expect(r.phase(.inactive) == nil && r.phase(.active) == nil)
        #expect(r.screenLocked(false) == .cameToFront)
        #expect(r.phase(.background) == .leftFront)
        #expect(r.screenLocked(true) == nil && r.screenLocked(false) == nil)
    }

    /// A lock read as a Mac's app starts is told only when it was read as locked and the unlock can be heard: told with no
    /// unlock to follow, it would keep the app out of the front until its next launch, since no phase comes to the front
    /// while the screen is locked.
    @Test func aLockReadAtLaunchIsToldOnlyWhereTheUnlockCanBeHeard() {
        #expect(FrontRule.tellsLockAtLaunch(locked: true, hearsUnlock: true))
        #expect(!FrontRule.tellsLockAtLaunch(locked: true, hearsUnlock: false))
        for hears in [true, false] {
            #expect(!FrontRule.tellsLockAtLaunch(locked: false, hearsUnlock: hears))
            #expect(!FrontRule.tellsLockAtLaunch(locked: nil, hearsUnlock: hears))
        }
        var told = FrontRule(desktop: true)
        #expect(told.screenLocked(true) == nil && told.phase(.inactive) == nil && told.phase(.active) == nil && !told.isInFront)
    }

    /// The rule tells whether the app is in front: not after the screen's lock, nor after the background, on a Mac; and on an
    /// iPhone not after the background.
    @Test func theRuleTellsWhetherTheAppIsInFront() {
        var mac = FrontRule(desktop: true)
        #expect(!mac.isInFront)
        _ = mac.phase(.inactive)
        #expect(mac.isInFront)
        _ = mac.screenLocked(true)
        #expect(!mac.isInFront)
        _ = mac.screenLocked(false)
        #expect(mac.isInFront)
        _ = mac.phase(.background)
        #expect(!mac.isInFront)
        var phone = FrontRule(desktop: false)
        _ = phone.phase(.active)
        #expect(phone.isInFront)
        _ = phone.phase(.background)
        #expect(!phone.isInFront)
    }

    /// A lock heard before the window's first phase, as the launch replays it, keeps the app out of the front until the
    /// unlock, which then brings it.
    @Test func aLockBeforeTheFirstPhaseDefersTheFront() {
        var r = FrontRule(desktop: true)
        #expect(r.screenLocked(true) == nil)
        #expect(r.phase(.active) == nil && r.phase(.inactive) == nil)
        #expect(r.screenLocked(false) == .cameToFront)
    }

    // MARK: The driver of the front (§9.4, §11, C1.6, CC-16)

    /// A lock while the Mac is in front purges its Positron text and tells hera John left; a phase while the screen stays
    /// locked moves nothing and sends nothing; the unlock comes back to the front.
    @Test func aScreenLockPurgesTheTextAndReportsAbsence() async throws {
        let clock = TestClock(), f = fake { clock.now }
        let a = try await launched(platform(f, now: { clock.now }))
        let driver = FrontDriver(app: a, desktop: true)
        #expect(driver.launched().isEmpty)
        await driver.phase(.active)?.done.value
        a.keyed()
        await a.positron.store([Fixtures.streamBasicItems()[1].withText(from: "positron-text")], epoch: a.positron.epoch)
        let purges = a.positronPurges
        let lock = try #require(driver.screenLocked(true))
        await lock.done.value
        #expect(lock.move == .leftFront)
        #expect(await a.positron.count == 0 && a.positronPurges == purges + 1 && !a.mayShowPositronText)
        #expect(bodies(f, to: "/v1/presence").last == #"{"foreground":false,"touched_at":null}"#)
        let sent = f.requests.count
        #expect(driver.phase(.inactive) == nil && driver.phase(.active) == nil)
        #expect(f.requests.count == sent)
        let unlock = try #require(driver.screenLocked(false))
        await unlock.done.value
        #expect(unlock.move == .cameToFront && a.mayShowPositronText)
        await driver.phase(.background)?.done.value
    }

    /// What comes before the launch ends waits for it, the lock replayed before the phase: a window shown behind a locked
    /// screen stays out of the front until the unlock.
    @Test func theLaunchReplaysTheLockBeforeThePhase() async throws {
        let clock = TestClock(), f = fake { clock.now }
        let a = try await launched(platform(f, now: { clock.now }))
        let driver = FrontDriver(app: a, desktop: true)
        #expect(driver.phase(.active) == nil && driver.screenLocked(true) == nil)
        #expect(driver.launched().isEmpty && !a.mayShowPositronText)
        let unlock = try #require(driver.screenLocked(false))
        await unlock.done.value
        #expect(unlock.move == .cameToFront && a.mayShowPositronText)
        await driver.phase(.background)?.done.value
        // Without a lock, the phase heard before the launch comes to the front once it ends.
        let b = try await launched(platform(fake { clock.now }, now: { clock.now }))
        let other = FrontDriver(app: b, desktop: true)
        _ = other.phase(.inactive)
        let steps = other.launched()
        #expect(steps.map(\.move) == [.cameToFront])
        for step in steps { await step.done.value }
        #expect(b.mayShowPositronText)
        await other.phase(.background)?.done.value
    }

    /// The iPhone's moves through the driver are slice 1's: `.active` from away comes to the front, `.inactive` moves
    /// nothing, each `.background` leaves it, and the screen's lock moves nothing.
    @Test func theIPhonesDriverMovesAsBefore() async throws {
        let clock = TestClock(), f = fake { clock.now }
        let a = try await launched(platform(f, platformName: "ios", now: { clock.now }))
        let driver = FrontDriver(app: a, desktop: false)
        _ = driver.launched()
        var moves: [FrontMove?] = []
        for phase in [WindowPhase.inactive, .active, .inactive, .background, .active] {
            let step = driver.phase(phase)
            await step?.done.value
            moves.append(step?.move)
        }
        #expect(moves == [nil, .cameToFront, nil, .leftFront, .cameToFront] && a.mayShowPositronText)
        #expect(driver.screenLocked(true) == nil && a.mayShowPositronText)
        await driver.phase(.background)?.done.value
        #expect(!a.mayShowPositronText)
    }

    /// A Mac out of the front, its screen locked, the app hidden or its window minimised, leaves a change of network path to
    /// its return, whose `foreground()` relearns the path and syncs; in front, another app's included, the change syncs. Before
    /// the launch has ended nothing goes.
    @Test func aMacOutOfTheFrontLeavesANetworkChangeToItsReturn() async throws {
        let clock = TestClock(), f = fake { clock.now }
        let a = try await launched(platform(f, now: { clock.now }))
        let driver = FrontDriver(app: a, desktop: true)
        #expect(driver.networkChanged() == nil)
        _ = driver.launched()
        #expect(driver.networkChanged() == nil)
        await driver.phase(.inactive)?.done.value
        try await #require(driver.networkChanged()).value
        await driver.screenLocked(true)?.done.value
        let sent = f.requests.count
        #expect(driver.networkChanged() == nil && f.requests.count == sent)
        await driver.screenLocked(false)?.done.value
        await driver.phase(.background)?.done.value
        let syncs = f.requests.filter { $0.path == "/v1/sync" }.count
        #expect(driver.networkChanged() == nil && f.requests.filter { $0.path == "/v1/sync" }.count == syncs)
    }

    /// An iPhone's network change syncs and sends the outbox whether or not the app is in front, as in slice 1: out of the
    /// front, only in the moments before iOS suspends it.
    @Test func anIPhonesNetworkChangeSyncsOutOfTheFrontAsBefore() async throws {
        let clock = TestClock(), f = fake { clock.now }
        let a = try await launched(platform(f, platformName: "ios", now: { clock.now }))
        let driver = FrontDriver(app: a, desktop: false)
        _ = driver.launched()
        await driver.phase(.active)?.done.value
        await driver.phase(.background)?.done.value
        let syncs = f.requests.filter { $0.path == "/v1/sync" }.count
        await driver.networkChanged()?.value
        #expect(f.requests.filter { $0.path == "/v1/sync" }.count == syncs + 1)
    }

    // MARK: A reply sheet at the purges (C1.6, §13.13)

    /// A Reply or No, then chat sheet on a Positron item closes at each of the Mac's purges: the idle purge, the screen's
    /// lock and the background. Each purge drops the text typed into such a sheet from the flow and counts in
    /// `positronPurges`, which the screens hear, and the screen that opened the sheet then asks whether it closes
    /// (`InboxApp.sheetClosesAtPurge(on:)`): a sheet on a Positron item does, and so does one opened on an item that has
    /// turned Positron since, though the purge has dropped its draft by then; a personal item's sheet stays, with its text.
    @Test func aPositronReplySheetClosesAtEachOfTheMacsPurges() async throws {
        let clock = TestClock(), ticks = Ticks(), f = fake { clock.now }
        let a = try await launched(platform(f, idlePurgeAfter: 600, now: { clock.now }, sleep: { _ in try await ticks.sleep() }))
        await a.networkChanged()
        let driver = FrontDriver(app: a, desktop: true)
        #expect(driver.launched().isEmpty)
        await driver.phase(.active)?.done.value
        try await ticks.sleeping()
        let flow = try #require(a.flow), items = Fixtures.streamBasicItems()
        let positron = try #require(items.first { $0.id == positronId }).withText(from: "positron-text")
        let personal = try #require(items.first { $0.id == "qna:2b3b5c56de32" })
        // Personal when its sheet opened, and Positron by a later sync: the sheet still holds the item as it opened on.
        let asOpened = try #require(items.first { $0.id == "qna:9f3c0d1e2a4b" })
        var turned = asOpened
        turned.positron = true
        #expect(positron.positron && !personal.positron && !asOpened.positron)
        // A Positron item whose row has left the store, as after a resync: the sheet's own item still closes it.
        var gone = positron
        gone.id = "qna:0d0d0d0d0d0d"
        #expect(!flow.isPositronNow(gone.id))
        func type() throws {
            flow.keepTyping("Retry it.", for: positron, form: .reply)
            flow.keepTyping("Both.", for: personal, form: .reply)
            flow.keepTyping("Not on this host.", for: asOpened, form: .noThenChat)
            try a.store.upsert(items: [turned])
            flow.itemsChanged([turned])
            #expect(flow.sheetDrafts[positronId]?.positron == true && flow.sheetDrafts[asOpened.id]?.positron == true)
            #expect(flow.sheetDrafts[personal.id]?.positron == false && a.mayShowPositronText)
        }
        func purged(since purges: Int, _ purge: Comment) throws {
            #expect(a.positronPurges == purges + 1, purge)
            #expect(flow.sheetDrafts[positronId] == nil && flow.sheetDrafts[asOpened.id] == nil, purge)
            #expect(a.sheetClosesAtPurge(on: positron) && a.sheetClosesAtPurge(on: asOpened), purge)
            #expect(a.sheetClosesAtPurge(on: gone), purge)
            #expect(!a.sheetClosesAtPurge(on: personal) && flow.sheetDrafts[personal.id]?.text == "Both.", purge)
            #expect(try a.store.draft(chatId: personal.id) == "Both.", purge)
        }
        try type()
        var purges = a.positronPurges
        clock.advance(600); try await ticks.step()
        #expect(!a.mayShowPositronText)
        try purged(since: purges, "the idle purge")
        a.keyed()
        try type()
        purges = a.positronPurges
        await driver.screenLocked(true)?.done.value
        try purged(since: purges, "the screen's lock")
        await driver.screenLocked(false)?.done.value
        try type()
        purges = a.positronPurges
        await driver.phase(.background)?.done.value
        try purged(since: purges, "the background")
    }

    // MARK: The idle purge (§13.13, C1.6)

    @Test func idlePurgeComesAtTenMinutesAndNotBefore() async throws {
        let clock = TestClock(), ticks = Ticks(), f = fake { clock.now }
        let a = try await launched(platform(f, platformName: "macos", idlePurgeAfter: 600, now: { clock.now },
                                            sleep: { _ in try await ticks.sleep() }))
        await a.foreground()
        try await ticks.sleeping()
        await a.positron.store([Fixtures.streamBasicItems()[1].withText(from: "positron-text")], epoch: a.positron.epoch)
        let purges = a.positronPurges
        clock.advance(599); try await ticks.step()
        #expect(await a.positron.count == 1 && a.mayShowPositronText)
        clock.advance(1); try await ticks.step()
        #expect(await a.positron.count == 0 && !a.mayShowPositronText && a.positronPurges == purges + 1)
        #expect(bodies(f, to: "/v1/presence").isEmpty)  // the idle purge reports nothing
        await a.background()
    }

    @Test func aKeyAfterTheIdlePurgeLetsTheTextBack() async throws {
        let clock = TestClock(), ticks = Ticks(), f = fake { clock.now }
        let a = try await launched(platform(f, platformName: "macos", idlePurgeAfter: 600, now: { clock.now },
                                            sleep: { _ in try await ticks.sleep() }))
        await a.foreground()
        try await ticks.sleeping()
        clock.advance(600); try await ticks.step()
        #expect(!a.mayShowPositronText)
        a.keyed()
        #expect(a.mayShowPositronText)
        clock.advance(599); try await ticks.step()
        #expect(a.mayShowPositronText)                 // the clock counts from the key
        await a.background()
    }

    /// Coming to the front is John's doing, as a click is: the text may show again, and the idle clock starts afresh.
    @Test func comingToTheFrontEndsTheIdlePurge() async throws {
        let clock = TestClock(), ticks = Ticks(), f = fake { clock.now }
        let a = try await launched(platform(f, platformName: "macos", idlePurgeAfter: 600, now: { clock.now },
                                            sleep: { _ in try await ticks.sleep() }))
        await a.foreground()
        try await ticks.sleeping()
        clock.advance(600); try await ticks.step()
        #expect(!a.mayShowPositronText)
        await a.background()
        #expect(!a.mayShowPositronText)
        await a.foreground()
        #expect(a.mayShowPositronText)
        await a.background()
    }

    /// A click ends the idle purge as a key does, holds the stream's arrivals as a touch does, and the purge comes again
    /// 600 s after it.
    @Test func aClickAfterTheIdlePurgeLetsTheTextBack() async throws {
        let clock = TestClock(), ticks = Ticks(), f = fake { clock.now }
        let a = try await launched(platform(f, platformName: "macos", idlePurgeAfter: 600, now: { clock.now },
                                            sleep: { _ in try await ticks.sleep() }))
        await a.foreground()
        try await ticks.sleeping()
        clock.advance(600); try await ticks.step()
        #expect(!a.mayShowPositronText)
        a.touched(by: "w")
        #expect(a.mayShowPositronText && a.stream.isHolding)
        a.stream.setHolding(false, by: "w")
        clock.advance(599); try await ticks.step()
        #expect(a.mayShowPositronText)                 // the clock counts from the click
        clock.advance(1); try await ticks.step()
        #expect(!a.mayShowPositronText)
        await a.background()
    }

    /// A Positron item read whole while the app has idled is shown withheld and kept nowhere, so that a link opened from
    /// outside puts no text back into memory; after a key the next read keeps it. Leaving the front purges once more.
    @Test func aWholeFetchedWhileIdledKeepsNoPositronText() async throws {
        let clock = TestClock(), ticks = Ticks(), f = fake { clock.now }
        let a = try await launched(platform(f, platformName: "macos", idlePurgeAfter: 600, now: { clock.now },
                                            sleep: { _ in try await ticks.sleep() }))
        await a.networkChanged()
        await a.foreground()
        try await ticks.sleeping()
        clock.advance(600); try await ticks.step()
        #expect(!a.mayShowPositronText)
        #expect(await a.whole(positronId)?.withheld == true)
        #expect(await a.wholeOrLine(positronId).item?.withheld == true)
        #expect(await a.positron.count == 0)
        a.keyed()
        #expect(await a.whole(positronId)?.withheld == false)
        #expect(await a.positron.count == 1)
        let purges = a.positronPurges
        await a.background()
        #expect(await a.positron.count == 0 && a.positronPurges == purges + 1)
    }

    /// A Positron chat opened while the app has idled, as by a link from outside, fetches nothing and holds no text: the
    /// model refuses it itself. After a key its next load fetches the text.
    @Test func aPositronChatOpenedWhileIdledHoldsNoText() async throws {
        let clock = TestClock(), ticks = Ticks(), f = fake { clock.now }
        let a = try await launched(platform(f, platformName: "macos", idlePurgeAfter: 600, now: { clock.now },
                                            sleep: { _ in try await ticks.sleep() }))
        await a.networkChanged()
        await a.foreground()
        try await ticks.sleeping()
        clock.advance(600); try await ticks.step()
        var chat = try #require(Fixtures.streamBasicItems().first { $0.id == chatId })
        chat.positron = true
        let model = try #require(a.chatModel(for: chat.withheldForm()))
        await model.load()
        #expect(model.entries.isEmpty && model.title == "Positron item")
        #expect(f.requests.filter { $0.path == "/v1/chats/\(chatId)/messages" }.isEmpty)
        a.keyed()
        await model.load()
        #expect(f.requests.filter { $0.path == "/v1/chats/\(chatId)/messages" }.count == 1)
        await a.background()
    }

    @Test func anIPhoneNeverIdles() async throws {
        let clock = TestClock(), ticks = Ticks(), f = fake { clock.now }
        let a = try await launched(platform(f, platformName: "ios", idlePurgeAfter: nil, now: { clock.now },
                                            sleep: { _ in try await ticks.sleep() }))
        await a.foreground()
        try await ticks.sleeping()
        await a.positron.store([Fixtures.streamBasicItems()[1].withText(from: "positron-text")], epoch: a.positron.epoch)
        clock.advance(3_600); try await ticks.step()
        #expect(await a.positron.count == 1 && a.mayShowPositronText)
        await a.background()
    }
}
