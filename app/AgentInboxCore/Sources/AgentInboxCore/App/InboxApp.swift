import CryptoKit
import Foundation
import Observation
import Synchronization
import os

/// What the app runs on (§3.3, §13.1, §13.3, §13.7): where it keeps its keys and its store, how it reaches hera, what the build
/// and the device are, and its clock. The app target's `AppPlatform` makes the app's; the tests and the fixture mode make their
/// own.
public struct Platform: Sendable {
    /// Where `KeyRing` keeps the device's keys: the keychain on a device, a Mac's login keychain under its build's service
    /// (C4.4, C4.6).
    public let secrets: any SecretStore
    /// Makes the keys: in the Secure Enclave on a device and a Mac, in software in the Simulator (§13.3).
    public let keyFactory: any KeyFactory
    /// The transport to the two listeners a pairing names, pinned to its certificate (§13.1).
    public let transport: @Sendable (Pairing) -> any HTTPTransport
    /// Sets the app's badge to hera's count, and asks once for permission to (§9.8).
    public let badge: any BadgeSetter
    /// Protects the store's directory before SQLite creates any file there (§13.7).
    public let protector: any FileProtector
    /// The store's directory; `nil` keeps the store in memory, as the tests and the fixture mode do.
    public let storeDirectory: URL?
    /// The commit and the profile's end that the build reports with every sync (C9.4).
    public let build: BuildReport
    /// The device's name (a Mac's host name, `PlatformNames.deviceName`), its model identifier (`iPhone17,1`, `Mac16,10`),
    /// its system version (`26.4`, a Mac's macOS version), and `ios`, `ipados`, `macos` or `simulator`, as pairing sends them
    /// (C6.2).
    public let deviceName: String
    public let model: String
    public let os: String
    public let platformName: String
    /// The gateway the build pairs with: `prod` on a device, `dev` in the Simulator, and a Mac's Debug build `dev` and its
    /// Release build `prod` (C4.6).
    public let env: GatewayEnv
    /// Face ID's enrolment now, or a Mac's Touch ID's, `nil` while no face or finger is enrolled (§13.3).
    public let biometryState: @Sendable () -> Data?
    /// A Mac's paired companions now, Apple Watch among them, `nil` without one, and `nil` on an iPhone or an iPad (C4.4).
    public let companionState: @Sendable () -> Data?
    /// How long the app stays in front with no click or key press in it before its Positron text goes (`InboxApp.idle()`):
    /// 600 s on a Mac, whose window stays in sight when John has gone (§13.13, C1.6); `nil` on an iPhone and an iPad, which
    /// never idle.
    public let idlePurgeAfter: TimeInterval?
    public let now: @Sendable () -> Date
    /// The zone the device's own times show in: the device's, `.current`, in the app (C11.0; ruling on Task 18).
    public let timeZone: TimeZone
    /// How the app waits: between its ticks, and before the live loop opens the stream again.
    public let sleep: @Sendable (Duration) async throws -> Void

    public init(
        secrets: any SecretStore, keyFactory: any KeyFactory, transport: @escaping @Sendable (Pairing) -> any HTTPTransport,
        badge: any BadgeSetter, protector: any FileProtector, storeDirectory: URL?, build: BuildReport, deviceName: String,
        model: String, os: String, platformName: String, env: GatewayEnv, biometryState: @escaping @Sendable () -> Data?,
        companionState: @escaping @Sendable () -> Data? = { nil }, idlePurgeAfter: TimeInterval? = nil,
        now: @escaping @Sendable () -> Date, timeZone: TimeZone, sleep: @escaping @Sendable (Duration) async throws -> Void
    ) {
        self.secrets = secrets
        self.keyFactory = keyFactory
        self.transport = transport
        self.badge = badge
        self.protector = protector
        self.storeDirectory = storeDirectory
        self.build = build
        self.deviceName = deviceName
        self.model = model
        self.os = os
        self.platformName = platformName
        self.env = env
        self.biometryState = biometryState
        self.companionState = companionState
        self.idlePurgeAfter = idlePurgeAfter
        self.now = now
        self.timeZone = timeZone
        self.sleep = sleep
    }

    /// Whether the platform is a Mac's, `macos` (`PlatformNames.mac`).
    public var isMac: Bool {
        platformName == PlatformNames.mac
    }

    /// The enrolment that guards a `roster` key made under `rosterGuard` now, which pairing saves and each launch and
    /// foreground compares (§13.3, C4.4): `biometryState()` for Face ID or a Mac's Touch ID, `companionState()` for Apple
    /// Watch approval, and `nil` for the login password, whose change invalidates no key.
    public func enrolmentState(of rosterGuard: RosterGuard) -> Data? {
        switch rosterGuard {
        case .biometry: biometryState()
        case .companion: companionState()
        case .userPresence: nil
        }
    }
}

/// Where the app is: pairing, the stream, an item, or a chat.
public enum Route: Equatable, Sendable {
    case pairing, stream, item(String), chat(String)
}

/// This device as the settings show it: where its keys live, and the first 16 hex of the SHA-256 of each key's 65-byte
/// point, the start of the roster's `sig_key_sha256` and `roster_key_sha256` (C6.5).
public struct DeviceSummary: Equatable, Sendable {
    public let keyStorage: KeyStorageKind
    public let sigFingerprint: String
    public let rosterFingerprint: String

    public init(keyStorage: KeyStorageKind, sigFingerprint: String, rosterFingerprint: String) {
        self.keyStorage = keyStorage
        self.sigFingerprint = sigFingerprint
        self.rosterFingerprint = rosterFingerprint
    }
}

/// The app's composition root and its life (§3.3, §12.6): the store and the models over it, the client, sync engine and
/// answer flow of the stored pairing, and what runs from launch, through each foreground and background, to a revocation.
///
/// The gateway decides every state and every number (C1.1, C2.6). After each change the engine reports, and after each sync
/// of the app's own, the screens get what the store then holds, with the device's own marks: the stream, the counts, the
/// health, the roster and the alarms; and the flow, with every stored item it marks as sending and the holds the change
/// brought. After each change, every chat opened hears that hera was heard, and each one the change names gets its stored
/// messages (§7.5).
///
/// Every swipe answer and every Undo in the app goes through here, so that the time log sees each one (§5.6).
///
/// The fleet (§10) is the stored pairing's too: its model is made with the client and goes with it, hears the stream's `fleet`
/// frames, the foreground, each reconnection and the ticks, and is emptied at every purge of Positron text (C1.6, C2.4). The
/// app waits for none of its reads.
///
/// Every call of the stored pairing carries its token (`PairingToken`), which closes as a revocation begins: from then on the
/// pairing's client, flow and identity refuse each call before anything is signed, and drop every reply, so that nothing signs
/// after the keys are discarded or writes after the wipe (ruling on Task 30's revocation, Task 30b).
@MainActor @Observable
public final class InboxApp {
    /// Where the app's model notes what failed that the screens cannot say: ids, routes and error types, never an item's text.
    private static let log = Logger(subsystem: "com.newartisans.agentinbox", category: "app")

    /// Pairing while no pairing is stored or after a revocation; else the stream, or the item an Open link named. Each time
    /// it is set, `routeRequests` moves on.
    public private(set) var route: Route = .stream {
        didSet { routeRequests += 1 }
    }
    /// How many times the app has been sent somewhere, `route` set: by each link, and by a launch without a pairing, a
    /// pairing hera took and a revocation. The window follows each one, though `route` already names where it points, as for
    /// a link to the stream while John is in an item he opened from its row, or a second link to an item he went back from
    /// (C7.1; review 1 of Task 32).
    public private(set) var routeRequests = 0
    /// How many times the screens have been brought into step with the store: at launch, at a pairing hera took, and after
    /// each change from hera and each sync of the app's own. A screen that reads the store for itself, as the history does,
    /// reads it again at each, rather than watching the store's cursor (ruling on Task 35's history, Task 35b).
    public private(set) var updates = 0
    public let stream: StreamModel
    /// John's answers and other writes; set with `client`, once a pairing is stored.
    public private(set) var flow: AnswerFlow?
    /// The Positron items' text, in memory while the app is in front (C1.6).
    public let positron: PositronTextCache
    /// Counts the purges of the Positron text: each time the app leaves the front and each idle purge (`idle()`). The screens
    /// that hold Positron text of their own drop it at each change (C1.6, §13.13).
    public private(set) var positronPurges = 0
    /// Whether the screens may show and fetch Positron text: while the app is in front and has not idled (C1.6, §13.13).
    public var mayShowPositronText: Bool {
        inFront && !idled
    }
    /// Whether the app is in front and has idled there (`idle()`), which only a platform that idles does, a Mac: its
    /// Positron text and the fleet are gone until a touch or a key press, and the Fleet says so in its list
    /// (`Lines.hiddenWhileIdle`).
    public var idledInFront: Bool {
        inFront && idled
    }
    public let store: InboxStore
    public let outbox: Outbox
    public let timing: TimingLog
    public let keys: KeyRing
    public let platform: Platform
    /// The platform's clock, zone, sleep and build, which the models take.
    public let now: @Sendable () -> Date
    public let timeZone: TimeZone
    public let sleep: @Sendable (Duration) async throws -> Void
    public let build: BuildReport
    /// The client of the stored pairing; set with `flow`.
    public private(set) var client: GatewayClient?
    /// The fleet as the dashboard holds it (§10), in memory only (C1.6); set with `client`, and emptied and let go with it, so
    /// that a revocation leaves none.
    public private(set) var fleet: FleetModel?
    /// The stored pairing, and the counts, health and roster that hera last sent: read at launch and after each change.
    public private(set) var pairing: Pairing?
    public private(set) var counts: Counts?
    public private(set) var health: Health?
    public private(set) var roster: [Device] = []
    /// Whether the app hears hera, as the engine last said: after each sync, each change and each tick.
    public private(set) var connection: ConnectionState
    /// The device's alarms that stand, those John has not acknowledged, earliest raised first.
    public private(set) var alarms: [DeviceAlarm] = []
    /// John's settings, kept in the store as they change. A change of the full-swipe setting clears its trip and the trip's
    /// counts (ruling on Task 27's verdict, Task 30b), and `fullSwipeEnabled` follows at once.
    public var settings: Settings {
        didSet {
            // One assignment, made only when there is a trip to clear: under `@Observable` each assignment made here runs
            // these observers again, whose verdict may record a new trip, with its counts, which a later one would undo.
            if settings.fullSwipe != oldValue.fullSwipe, settings != settings.withoutTrip {
                settings = settings.withoutTrip
            }
            try? store.setMeta(.settings, settings)
            judgeFullSwipe()
        }
    }
    /// Whether a row's leading full swipe answers (§5.6): `FullSwipeRule.enabled(records:settings:)` over the time log's last
    /// 30 days, judged at each update of the stream and each change of the settings. The first time `.automatic` judges it off,
    /// the trip is recorded in `settings`, and it stays off until John changes the setting (ruling on Task 27's verdict, Task
    /// 30b). It governs the leading edge only.
    public private(set) var fullSwipeEnabled = true
    /// The device's own marks as the stream last got them: the `LocalState` `updateStream()` feeds `StreamModel.update`, read
    /// by the screens, so that none builds them again (ruling on Task 30's edges, Task 30b).
    public private(set) var local = LocalState()
    /// Whether VoiceOver runs, which doubles every write's hold (§6.6).
    public var voiceOverRunning = false
    /// The pairing the app target sets up, with its Local Network probe, which a pairing link runs (`open(_:)`, Task 31).
    /// The flow holds the app and the app holds the flow, so that the two live as long as the app runs.
    public var pairingFlow: PairingFlow?
    /// The held Chat whose chat was just pushed over the item screen it was asked on, until that chat's screen takes it as it
    /// first appears (`HeldChatReturn`); `nil` while none waits. Each push from an item screen's Chat sets it anew, to `nil`
    /// for a chat opened unheld, so that no chat's screen takes an older one.
    @ObservationIgnored public var heldChatPushed: HeldChatReturn?
    /// A pairing link that came while the device keeps a pairing, which waits for John's answer to
    /// `Lines.confirmReplacePairing` before anything of the pairing in force, or of an attempt in flight, is touched
    /// (`answerPairingLink(_:replace:)`); `nil` while none waits. A link from anywhere can be a pairing link, as an `https`
    /// link that redirects to `agentinbox://pair` (ruling on Task 31's links, Task 35b).
    public private(set) var pairingLinkToConfirm: URL?
    /// What the question about `pairingLinkToConfirm` says under `Lines.confirmReplacePairing` (ruling on F7):
    /// `Lines.differentGateway` and the link's gateway and listeners (`Lines.pairingLinkGateway(_:)`), one under the other,
    /// when the link's pin is not the kept pairing's, or the kept pairing cannot be read; `nil` while the pins are the same,
    /// when the question stays as it is, and for a link the build cannot read, which Replace then refuses with its line.
    public private(set) var pairingLinkWarning: String?
    /// Whether the pairing flow is committing the keys hera has taken and keeping their pairing, retried while either throws:
    /// meanwhile no leftover key is discarded (`discardKeysLeftOver()`), since the keychain may then hold the keys hera took
    /// before the pairing kept for them is stored (ruling on Task 31's commit, Task 35b).
    var committingPairing = false

    /// hera's line for the last sync it refused, `nil` once a sync succeeds (the engine's).
    private var lastRefusalLine: String?
    /// `{n} items could not be read`, for what the syncs skipped (the engine's).
    private var unreadableLine: String?

    @ObservationIgnored private var engine: SyncEngine?
    /// Where the engine reports its changes, which `applying` applies one at a time and in order.
    @ObservationIgnored private var reports: AsyncStream<SyncChange>.Continuation?
    @ObservationIgnored private var applying: Task<Void, Never>?
    @ObservationIgnored private var live: Task<Void, Never>?
    @ObservationIgnored private var ticking: Task<Void, Never>?
    @ObservationIgnored private var flushing: Task<Void, Never>?
    /// The fleet's reads on their way (`tick()`), which may wait on hera for the snapshot, a detail or the rows' lines: no
    /// tick starts them again until they have ended. The fleet's clock moves at every tick meanwhile.
    @ObservationIgnored private var fleetTicking: Task<Void, Never>?
    @ObservationIgnored private var syncing: [UUID: Task<SyncOutcome, Never>] = [:]
    /// The token of the stored pairing, which every call of it carries; closed once `revoked()` begins.
    @ObservationIgnored private var token: PairingToken?
    /// The rest of the revocation on its way, from the wait for its pairing's syncs to the wipe (`revoked()`), which a later
    /// pairing hera has taken lets end before its keys are committed (`endPairingInForce(before:)`).
    @ObservationIgnored private var revocation: Task<Void, Never>?
    /// Notes a revocation the engine of the connection in force reports, as it reports it, so that one it meets while a
    /// later pairing ends that connection, whose report the app no longer takes, still runs its course
    /// (`endPairingInForce(before:)`).
    @ObservationIgnored private var revocationNote: RevocationNote?
    /// One model per chat opened, kept while its screen is open, and once it has closed while a hold of its is pending, so
    /// that the hold settles into it and text the flow puts back reaches it (rulings on text put back into a chat, Task 25b,
    /// and on Task 30's chat models, Task 30b).
    @ObservationIgnored private var chats: [String: ChatModel] = [:]
    /// How many screens show each chat now, each counted from its `chatModel(for:)` to its `chatClosed(_:)`: two windows of an
    /// iPad can show one chat, and its model stays while either does (§11).
    @ObservationIgnored private var chatScreens: [String: Int] = [:]
    /// The chats whose screens have all closed while a hold of theirs was pending: their models go once none is.
    @ObservationIgnored private var closedChats: Set<String> = []
    @ObservationIgnored private var presence = PresenceThrottle()
    /// The last presence report on its way: each waits for the one before it, so that hera hears them in the order John made
    /// them, and never hears him in front after he has left (`report(_:via:)`; the re-review of slice A).
    @ObservationIgnored private var presenceReport: Task<Void, Never>?
    /// Whether the app is in front, which `mayShowPositronText` reads.
    private var inFront = false
    /// Whether the app has idled in front (`idle()`) since its coming to the front, a touch or a key press, which end it.
    private var idled = false
    /// When John last did something in the app: its coming to the front, a touch, or a key press (CC-16, §11).
    @ObservationIgnored private var lastActivityAt: Date?
    /// Whether a screen may push a chat now: only while the app is in front, so that a call that comes back after the app
    /// left the front opens no chat that would load Positron text after the purge (C1.6). The views ask it before a push
    /// that follows an awaited call.
    public var mayPushChat: Bool {
        inFront
    }
    /// Counts each coming to and leaving the front, and each revocation, so that a foreground that waited can tell that the
    /// app has left the front since.
    @ObservationIgnored private var visits = 0
    /// The `Not sent` counts the stream last got.
    @ObservationIgnored private var notSent: [StreamRun: Int] = [:]
    /// What the stream was last shown with, so that it is never shown the same again: that update would only empty
    /// `StreamModel.departed`, the last update's departures, though nothing left (§5.7). The stream screen reads every
    /// update's with `StreamModel.departed(since:)`.
    @ObservationIgnored private var streamInput: StreamInput?
    /// The swipe answers on their way, by `answer_id`, and those of them John undid before they came back (ruling on Task
    /// 30's swipes, Task 30b).
    @ObservationIgnored private var swipes: Set<String> = []
    @ObservationIgnored private var undoneSwipes: Set<String> = []

    /// Opens the store, in memory when `platform.storeDirectory` is `nil`, and builds the models over it. A store whose file
    /// is damaged is moved aside and a fresh one opened (`openStore(in:platform:)`); any other failure to open it throws.
    public init(platform: Platform) throws {
        self.platform = platform
        now = platform.now
        timeZone = platform.timeZone
        sleep = platform.sleep
        build = platform.build
        store = try platform.storeDirectory.map { try Self.openStore(in: $0, platform: platform) } ?? InboxStore.inMemory()
        outbox = Outbox(store: store)
        timing = TimingLog(store: store, now: platform.now)
        keys = KeyRing(store: platform.secrets, factory: platform.keyFactory)
        positron = PositronTextCache()
        stream = StreamModel(now: platform.now)
        settings = (try? store.meta(.settings, as: Settings.self)) ?? Settings()
        connection = .offline(lastSynced: (try? store.meta(.lastSyncAt, as: WireTime.self))?.date)
        judgeFullSwipe()
        KeyActivity.app = self
    }

    isolated deinit {
        reports?.finish()
        for task in [applying, live, ticking, flushing].compactMap({ $0 }) {
            task.cancel()
        }
        for task in syncing.values {
            task.cancel()
        }
    }

    // MARK: The app's life

    /// Prunes the store (§13.7), clears the stream's filter (§5.5), raises `faceid` when Face ID's enrolment differs from the
    /// one saved at pairing (§13.3), discards the keys a revocation could not (`discardKeysLeftOver()`), and shows the stream
    /// from the store, or pairing when no pairing is stored.
    public func launched() async {
        try? store.prune(now: WireTime(date: now()))
        stream.filter = nil
        noteFaceIDChange()
        discardKeysLeftOver()
        if let pairing = try? store.meta(.pairing, as: Pairing.self) {
            if engine == nil { connect(pairing) }
        } else {
            route = .pairing
        }
        refresh()
    }

    /// The app came to the front: Face ID's enrolment is compared with the one saved at pairing, as at a launch, since the app
    /// may have stayed suspended across a change of it (§13.3; F24); the time log runs again and the app ticks; the flush tries
    /// again every scope a refusal had it pass over (`AnswerFlow.cameToFront()`; ruling on F10); it prunes the store, forgets
    /// which listener answered last, so that a read relearns the order and `isHome` can turn true (§13.1, §14.3), and syncs.
    /// The sync's first read is that read, and a write made meanwhile waits for it (`GatewayClient.call`). Then the fleet
    /// hears that the app came to the front, which reads the snapshot while a fleet view is shown (C2.4), in a task of its
    /// own that nothing here waits for; the app follows hera live, sends the outbox's due entries once hera has answered,
    /// moves expired chat messages back to their chats, and asks for a refresh when `RefreshPolicy` says so (§9.5, §12.6,
    /// §14.3). It stops wherever the app left the front meanwhile. First, with or without a pairing, it discards the keys a
    /// revocation could not (`discardKeysLeftOver()`).
    public func foreground() async {
        visits += 1
        let visit = visits
        inFront = true
        if idled { idled = false }
        lastActivityAt = now()
        noteFaceIDChange()
        try? timing.resumed()
        startTicking()
        discardKeysLeftOver()
        flow?.cameToFront()
        guard let client else { return }
        try? store.prune(now: WireTime(date: now()))
        await client.networkChanged()
        // The background may have run its stop during that hop: nothing more starts (M37).
        guard visit == visits else { return }
        let outcome = await sync()
        guard visit == visits else { return }
        Task { [weak fleet] in await fleet?.cameToFront() }
        startLive()
        if outcome?.caughtUp == true { await flushOutbox() }
        guard visit == visits else { return }
        moveExpiredMessages()
        await requestRefreshIfDue(client)
    }

    /// The app left the front: the ticks and the time log stop, the Positron text in memory goes (C1.6), the titles in the
    /// flow's lines and the fleet with it, and the screens' with `positronPurges`, the live loop, the syncs and the flush on
    /// their way stop, as before the device locks (§13.7), and then hera hears that John left (CC-16). A network change after
    /// it still syncs and flushes (`networkChanged()`): on an iPhone and an iPad in the moments before iOS suspends the app;
    /// a Mac's driver sends none while the app is out of the front (`FrontDriver.networkChanged()`).
    public func background() async {
        visits += 1
        let visit = visits
        inFront = false
        ticking?.cancel()
        ticking = nil
        try? timing.paused()
        await forgetPositronText()
        positronPurges += 1
        guard visit == visits else { return }
        await stopTalking()
        guard visit == visits, let client else { return }
        await report(presence.leftForeground(), via: client).value
    }

    /// The device's network path changed: the next request tries the LAN first again (§13.1), and a sync relearns the order.
    /// A write made meanwhile waits for the sync's first read (`GatewayClient.call`). Once hera has answered, the app sends
    /// the outbox's due entries.
    public func networkChanged() async {
        guard let client else { return }
        await client.networkChanged()
        await syncRequested()
    }

    /// John pulled the stream down (§5): one sync, the screens brought into step with it, and, once hera has answered, the
    /// outbox's due entries sent (§9.5). The listener order stays as it is, unlike at a network change, so that away from
    /// home the pull waits on no LAN attempt (§13.1). Without a pairing nothing goes.
    public func syncRequested() async {
        if await sync()?.caughtUp == true { await flushOutbox() }
    }

    /// Follows a link to the app (C7.1, C2.4): an item's syncs first, then shows the item whose tag it names, or the stream
    /// when none has it; the stream's shows the stream. Without a pairing, or once the sync has met a revocation, both are
    /// left for pairing. A pairing link shows pairing and runs `pairingFlow` on it: `handle(_:)`, then `awaitConfirmation()`
    /// (C6; Task 31); while the device keeps a pairing, it first waits for John to answer `Lines.confirmReplacePairing`
    /// (`pairingLinkToConfirm`), and nothing else happens until he does (ruling on Task 31's links, Task 35b). Without a flow
    /// it is left alone.
    public func open(_ url: URL) async {
        switch DeepLink.parse(url) {
        case .item(let tag):
            await sync()
            guard pairing != nil else { return }
            if let item = try? store.item(tag: tag) {
                route = .item(item.id)
            } else {
                route = .stream
            }
        case .stream:
            guard pairing != nil else { return }
            route = .stream
        case .pair(let link):
            guard let pairingFlow else { return }
            if keepsAPairing || anotherAttemptRunsOnAMac(than: link) {
                // The first link waits for John's answer, and later ones are let go until he gives it (F7).
                guard pairingLinkToConfirm == nil else { return }
                pairingLinkWarning = warning(for: link)
                pairingLinkToConfirm = link
                return
            }
            await pair(link, with: pairingFlow)
        case nil:
            break
        }
    }

    /// John answered `Lines.confirmReplacePairing` for `link`, the pairing link the question asked about
    /// (`pairingLinkToConfirm`), which no longer waits: Replace shows pairing and runs the flow on it, as a link does while
    /// no pairing is kept; Cancel lets it go, and the pairing in force, and any attempt in flight, stay as they were. The
    /// answer names its link, so that whichever of a dialog's button and its closing comes first, Replace goes on.
    public func answerPairingLink(_ link: URL, replace: Bool) async {
        if pairingLinkToConfirm == link {
            pairingLinkToConfirm = nil
            pairingLinkWarning = nil
        }
        guard replace, let pairingFlow else { return }
        await pair(link, with: pairingFlow)
    }

    /// Shows pairing and runs `flow` on the pairing link `link`.
    private func pair(_ link: URL, with flow: PairingFlow) async {
        route = .pairing
        await flow.handle(link)
        await flow.awaitConfirmation()
    }

    /// Whether a pairing attempt runs on a Mac for another link than `link`: on a Mac, any process can open or paste a link
    /// with no tap, so that a link while a pairing is in progress waits for John's answer, as while one is kept (C6.1, §13.3).
    /// A link the build refuses at now, malformed, expired or another environment's, is none to ask about: the flow lets it
    /// go and leaves the attempt as it is (`PairingFlow.handle(_:)`).
    private func anotherAttemptRunsOnAMac(than link: URL) -> Bool {
        guard platform.isMac, let running = pairingFlow?.linkInFlight, running != link else { return false }
        return (try? PairingInvite.parse(link, now: now(), buildEnv: platform.env)) != nil
    }

    /// The warning under the question about `link` (`pairingLinkWarning`): `nil` when the link names the kept pairing's pin,
    /// or when it cannot be read for this build, at now. On a Mac while an attempt runs and no pairing is kept, the link's
    /// gateway and listeners, after `Lines.differentGateway` when its pin is not the attempt's.
    private func warning(for link: URL) -> String? {
        guard let invite = try? PairingInvite.parse(link, now: now(), buildEnv: platform.env) else { return nil }
        if !keepsAPairing, platform.isMac, let running = pairingFlow?.linkInFlight {
            let pin = try? PairingInvite.parse(running, now: now(), buildEnv: platform.env).pin
            let gateway = Lines.pairingLinkGateway(invite)
            return pin == invite.pin ? gateway : Lines.differentGateway + "\n" + gateway
        }
        guard (try? keptPairing())?.pin != invite.pin else { return nil }
        return Lines.differentGateway + "\n" + Lines.pairingLinkGateway(invite)
    }

    /// The pairing the device keeps: the one in force, else the one the store holds; `nil` for none. Throws when the store
    /// cannot be read.
    private func keptPairing() throws -> Pairing? {
        if let pairing { return pairing }
        return try store.meta(.pairing, as: Pairing.self)
    }

    /// Whether the device keeps a pairing: the one in force, or one the store holds, as before the launch connects it. A store
    /// that cannot be read is taken to hold one, so that no link replaces a pairing unasked.
    private var keepsAPairing: Bool {
        if pairing != nil { return true }
        do {
            return try store.meta(.pairing, as: Pairing.self) != nil
        } catch {
            return true
        }
    }

    /// A touch went down: it restarts the filter's idle clock (§5.5) and the idle purge's, ending an idle purge
    /// (`mayShowPositronText`), holds the stream's arrivals for `holder`, the window's touches, until that window lets them go
    /// (`StreamModel.setHolding(_:by:)`, §5.7), and, at most once every 10 s, tells hera that John is here (CC-16).
    public func touched(by holder: String = "") {
        noteActivity(holding: holder)
    }

    /// A key went down in the app, from the keyboard or a command of the menu bar, on any device with a hardware keyboard: a
    /// touch for presence, the filter's idle clock and the idle purge's, as `touched(by:)` is, that holds no arrivals, since
    /// no finger is on the list (CC-16, §5.5, §9.2, §11).
    public func keyed() {
        noteActivity(holding: nil)
    }

    /// John did something in the app, a touch or a key press: the filter's idle clock and the idle purge's restart, an idle
    /// purge ends, the stream's arrivals are held for `holder` when a finger is on the list, and, at most once every 10 s
    /// while in front, hera hears that John is here (CC-16).
    private func noteActivity(holding holder: String?) {
        let at = now()
        stream.touched(at: at)
        lastActivityAt = at
        if idled { idled = false }
        if let holder { stream.setHolding(true, by: holder) }
        guard inFront, let client, let body = presence.touched(at: at) else { return }
        report(body, via: client)
    }

    /// Sends the presence report `body` once every report made before it has gone, one chain of them, so that they reach hera
    /// in the order they were made: the background's report, made last, is the last hera hears (CC-16; the re-review of
    /// slice A). Returns the report on its way.
    @discardableResult
    private func report(_ body: PresenceBody, via client: GatewayClient) -> Task<Void, Never> {
        let before = presenceReport
        let task = Task {
            await before?.value
            _ = try? await client.call(.presence(body))
        }
        presenceReport = task
        return task
    }

    // MARK: Items and chats

    /// The item `id` whole, read with `GET /v1/items/{id}` (C3.2): a personal item's context is saved for it, and its
    /// snapshot too when none is stored, as for a chat opened this way, so that a mark or a draft has its item (PP-9); a
    /// Positron item's whole copy goes into the cache and nowhere else (C1.6). Returns the copy to show: the newer of the
    /// stored snapshot, with the context saved for its `rev`, and the copy with the text (`PositronMerge`); `nil` when the
    /// item is neither stored nor fetched. A Positron copy that comes back while the app is out of front is dropped, and so is
    /// one whose read began before the cache was last purged, though the app is in front again (the epoch the read carries;
    /// ruling on Task 26's replies after the purge, Task 30b). A copy that comes back once its pairing has ended is dropped,
    /// and nothing of it is kept (ruling on Task 30's revocation, Task 30b).
    public func whole(_ id: String) async -> Item? {
        await wholeOrLine(id).item
    }

    /// `whole(_:)`, and when it gives no copy, the line that says why, for a screen that has nothing else to show, as a chat
    /// the store holds no snapshot of (ruling on Task 34's chat that cannot be loaded, Task 35b): hera's `error.reason` as it
    /// stands, or the offline line when no listener answered. `line` is `nil` beside a copy, with no pairing or once it has
    /// ended, and for an answer that could not be read.
    public func wholeOrLine(_ id: String) async -> (item: Item?, line: String?) {
        var fetched: Item?, line: String?
        let epoch = await positron.epoch
        if let client {
            do {
                let item = try await client.call(.item(id: id)).item
                if item.id == id, self.client === client {
                    fetched = item
                    if !item.positron {
                        keepWhole(item)
                    } else if mayShowPositronText {
                        await positron.store([item], epoch: epoch)
                    }
                } else if item.id != id {
                    Self.log.error("GET /v1/items/\(id, privacy: .public) answered another item, \(item.id, privacy: .public)")
                }
            } catch GatewayError.refused(_, let refusal) {
                line = refusal.error.reason
            } catch GatewayError.transport {
                line = AnswerFlow.offlineLine(connection, timeZone: timeZone)
            } catch {
                // A 2xx that cannot be read, or a pairing that has ended: the screen shows nothing and says nothing, and the
                // log says why (ruling on Task 35b's wholeOrLine). The error names codes and types, never the item's text.
                Self.log.error(
                    "GET /v1/items/\(id, privacy: .public) failed: \(String(describing: type(of: error)), privacy: .public)")
            }
            if self.client !== client { line = nil }
        }
        let shown = await shown(id, fetched: fetched)
        return (shown, shown == nil ? line : nil)
    }

    /// The model of `chat`'s screen, one per chat id, kept until every screen that took it has closed and no hold of its is
    /// pending (`chatClosed(_:)`); `nil` without a flow. Each call counts one screen more, which its `chatClosed(_:)` counts
    /// off. A chat opened again before its model went keeps it.
    public func chatModel(for chat: Item) -> ChatModel? {
        guard let flow, let client else { return nil }
        chatScreens[chat.id, default: 0] += 1
        closedChats.remove(chat.id)
        if let model = chats[chat.id] { return model }
        let model = ChatModel(
            chat: chat, client: client, store: store, flow: flow, outbox: outbox, now: now, timeZone: timeZone,
            inFront: { [weak self] in self?.inFront ?? false },
            mayShowPositronText: { [weak self] in self?.mayShowPositronText ?? false },
            keyed: { [weak self] in self?.keyed() })
        chats[chat.id] = model
        return model
    }

    /// A screen of the chat `id` that took its model closed. Once the last such screen has, the model goes once no hold of its
    /// is pending, at once when none is, else at the first change or sync once the last of them has settled, so that its own
    /// Undo still reaches it meanwhile (ruling on Task 30's chat models, Task 30b). While another window shows the chat, its
    /// model stays, and keeps hearing hera's changes for it (§11).
    public func chatClosed(_ id: String) {
        let open = (chatScreens[id] ?? 0) - 1
        chatScreens[id] = open > 0 ? open : nil
        guard open <= 0 else { return }
        closedChats.insert(id)
        releaseClosedChats()
    }

    /// The stored snapshots of `ids`, in their order; an id with none is left out.
    public func items(ids: [String]) -> [Item] {
        ids.compactMap { try? store.item(id: $0) }
    }

    /// John opened the item `id` on its screen: the store notes it, and the stream gets it at once, so that the item's row
    /// loses its unopened dot then rather than at the next change from hera (§5.2). Nothing goes to hera. Opening an item
    /// again changes nothing.
    public func markOpened(_ id: String) {
        try? store.markOpened(id)
        updateStream()
    }

    // MARK: Answers from the list and corrections (§5.6)

    /// Answers `item` with `key` from a swipe, through the flow (path `swipe`), under an `answer_id` made here, and logs the
    /// answer in the time log unless the flow refused it, or the pairing ended while it was on its way. `full` marks a full
    /// swipe, which the full-swipe rule counts.
    public func swipeAnswer(_ item: Item, key: String, full: Bool) async {
        guard let flow else { return }
        let answerId = Ids.newUUID()
        swipes.insert(answerId)
        let result = await flow.answer(item, key: key, condition: nil, path: .swipe, answerId: answerId)
        swipes.remove(answerId)
        let undone = undoneSwipes.remove(answerId) != nil
        guard self.flow === flow else { return }
        if case .refused = result { return }
        try? timing.swipeAnswered(item, key: key, full: full)
        if undone { corrected(item.id) }
    }

    /// Undoes John's latest write through the flow, and counts it as a correction of a full-swipe answer to the item the
    /// strip names, within 10 minutes of it: at once, or, while that swipe answer's call is still out, once its record is
    /// written. A swipe answer is known by its `answer_id`, so that a second swipe on the item, refused meanwhile, leaves the
    /// first's correction counted (ruling on Task 30's swipes, Task 30b). Returns what became of it (`UndoOutcome`; M8).
    @discardableResult
    public func undo() async -> UndoOutcome {
        guard let flow else { return .nothing }
        if let strip = flow.strip, strip.undoable {
            if let answerId = flow.stripAnswerId, swipes.contains(answerId) {
                undoneSwipes.insert(answerId)
            } else {
                corrected(strip.target)
            }
        }
        return await flow.undo()
    }

    /// Chat opened on the item `itemId`: a correction of a full-swipe answer to it within 10 minutes.
    public func chatOpened(itemId: String) {
        corrected(itemId)
    }

    /// `D-n undo` of the decision the item `itemId` made: a correction of a full-swipe answer to it within 10 minutes.
    public func decisionUndone(itemId: String) {
        corrected(itemId)
    }

    // MARK: What the screens show

    /// The freshness line (§5.3, C10.2): `FreshnessLine` over the connection, hera's refusal while it is the last request's
    /// (the connection went offline with it and nothing was heard since), the alarms that stand (`alarms`, every kind of
    /// them: the chain's, a stranger answer, an unseen device, Face ID's change and a rewound audit), the stored health and
    /// counts, and the days the build's profile has left, `Build expired` in place of 0 once it has ended (ruling on an
    /// ended profile, Task 18), in the segment of the build's kind (ruling on Task 30's freshness line, Task 30b); then `{n}
    /// items could not be read` while the syncs skip anything (appendix A).
    public var freshness: String {
        let at = now()
        let daysLeft = build.profileExpiresAt.map { BuildExpiry.daysLeft(expires: $0.date, now: at) }
        var segments = FreshnessLine.kindedSegments(
            connection: connection, refusal: refusalLine, alarms: alarms.count, health: health, counts: counts,
            buildDaysLeft: daysLeft, now: at, timeZone: timeZone)
        if daysLeft == 0, let expiry = segments.firstIndex(where: { $0.kind == .buildExpires }) {
            segments[expiry].text = Lines.buildExpired
        }
        var texts = segments.map(\.text)
        if let unreadableLine { texts.append(unreadableLine) }
        return FreshnessLine.text(texts)
    }

    /// hera's refusal while it is the last request's: the line of the last sync hera refused, as it stands (C11.0), while
    /// the connection is not live, and `nil` once hera is heard again. The freshness line begins with it, and so does the
    /// Fleet's header (§10.1).
    public var refusalLine: String? {
        connection.isLive ? nil : lastRefusalLine
    }

    /// This device's key storage and key fingerprints, `nil` when its keys cannot be read.
    public func thisDevice() async -> DeviceSummary? {
        guard let held = try? await Self.current(keys) else { return nil }
        return DeviceSummary(
            keyStorage: held.storage, sigFingerprint: Self.fingerprint(held.sig),
            rosterFingerprint: Self.fingerprint(held.roster))
    }

    /// The settings' line while `.automatic` has turned the full swipe off and the trip stands (ruling on Task 27's verdict,
    /// Task 30b): `Full swipe turned off: {n} of {m} corrected`, the counts of the verdict that tripped, kept with the trip
    /// (`Settings.fullSwipeTripCorrected`, `Settings.fullSwipeTripAnswers`). It reads no records, so that it gives the reason
    /// the full swipe turned off however the records age out of the window since, and whether the store can read them now
    /// (review 1 of Task 36). `nil` while no trip stands, and for a trip kept without its counts.
    public func fullSwipeTripLine() -> String? {
        guard settings.fullSwipe == .automatic, settings.fullSwipeTrippedAt != nil,
              let corrected = settings.fullSwipeTripCorrected, let answers = settings.fullSwipeTripAnswers
        else { return nil }
        return Lines.fullSwipeTripped(n: corrected, m: answers)
    }

    /// John acknowledged `alarm` (§12.9, §13.3): the store notes when, and it leaves `alarms` at once, rather than at the next
    /// change from hera. A store that cannot be written leaves it standing.
    public func acknowledge(_ alarm: DeviceAlarm) {
        guard (try? store.acknowledge(alarmId: alarm.id, at: WireTime(date: now()))) != nil else { return }
        alarms.removeAll { $0.id == alarm.id }
    }

    /// The roster's acts for the pairing in force (C3.6), `nil` without one: signed through its client as this device, an
    /// approval recorded first in the store's known devices (F13), and a `roster` key that could not sign read against the
    /// enrolment of its guard, whose change raises the `faceid` alarm and shows the guard's own line (F24, C4.4). A key under
    /// Apple Watch approval, which a change of the Mac's companions does not invalidate, signs nothing once they differ from
    /// those saved at pairing (`companionChangedSincePairing`).
    public func rosterModel() -> RosterModel? {
        guard let client, let pairing else { return nil }
        return RosterModel(
            client: client, ownDeviceId: pairing.deviceId, knownDevices: store,
            faceIDChanged: { [weak self] in self?.noteFaceIDChange() ?? false },
            refuseBeforeSigning: { [weak self] in self?.companionChangedSincePairing ?? true },
            changedLine: rosterGuardChangedLine,
            offlineLine: { [weak self] in self?.offlineLine ?? Lines.offline(lastSynced: nil) })
    }

    /// C11.7's `Offline · last synced {time}` for the connection as it stands, the one line the flow, the chats and the side
    /// models show for a call that no answer that could be read came back from (M13; `AnswerFlow.offlineLine(_:timeZone:)`).
    public var offlineLine: String {
        AnswerFlow.offlineLine(connection, timeZone: timeZone)
    }

    // MARK: Pairing and revocation

    /// Builds the client, the sync engine, the flow and the fleet model of `pairing`, with its token, and applies what the
    /// engine reports from now on.
    private func connect(_ pairing: Pairing) {
        let token = PairingToken()
        let client = GatewayClient(
            transport: platform.transport(pairing), identity: PairedDevice(id: pairing.deviceId, ring: keys, token: token),
            journal: store, now: now, token: token)
        let (reported, reports) = AsyncStream.makeStream(of: SyncChange.self)
        let note = RevocationNote()
        let engine = SyncEngine(
            client: client, store: store, build: build, deviceName: pairing.name, badge: platform.badge, now: now, sleep: sleep,
            onChange: { change in
                if change.revoked { note.note() }
                reports.yield(change)
            })
        let flow = AnswerFlow(
            client: client, outbox: outbox,
            holdMs: { [weak self] in self?.holdMs ?? HoldPolicy.holdMs(seconds: Settings().holdSeconds, voiceOver: false) },
            connection: { [weak self] in self?.connection ?? .offline(lastSynced: nil) }, now: now, timeZone: timeZone,
            deviceId: pairing.deviceId)
        flow.putBack = { [weak self] chatId, text, line in
            guard let chat = self?.chats[chatId] else { return false }
            chat.takeBack(text: text, line: line)
            return true
        }
        // hera's 409 `item_changed` on a Reply or a held Chat: the flow reads the item again, whole, as a screen does.
        flow.readAgain = { [weak self] id in await self?.whole(id) }
        self.pairing = pairing
        self.token = token
        self.client = client
        self.engine = engine
        self.flow = flow
        fleet = FleetModel(
            client: client, now: now,
            offlineLine: { [weak self] in self?.offlineLine ?? Lines.offline(lastSynced: nil) },
            mayRead: { [weak self] in self?.mayShowPositronText ?? false })
        self.reports = reports
        revocationNote = note
        applying = Task { [weak self] in
            for await change in reported {
                await self?.apply(change, from: engine)
            }
        }
        watchMarks(of: flow)
    }

    /// hera has taken a later pairing, or a rekey, whose keys the pairing flow commits next (`PairingFlow`, Task 31), and
    /// `next` is the pairing it keeps for them. A revocation of the pairing in force on its way ends first, its keys discarded
    /// and the store wiped.
    ///
    /// When `next` is the pairing in force itself, as a rekey's is whose code names the same listeners, the connection stays:
    /// the device's id, its `sig` and its gateway are the same, so its flow keeps every write it tracks, with its Undo, and
    /// only a revocation closes a flow (ruling on Task 31's rekey, Task 35b). Otherwise the connection of the pairing in force
    /// goes as at a revocation, the store and the keys staying, and its syncs, live loop and flush stop; a revocation that
    /// one of them met meanwhile, whose report the app no longer takes once the connection has gone, then runs its course,
    /// keys, wipe and purge, as `revoked()` does (ruling on Task 31's hand-over, Task 35b).
    ///
    /// So nothing of the pairing in force discards the keys the flow then commits or wipes the pairing it keeps for them
    /// (ruling 10b): neither the revocation's discard and wipe, nor the engine's own wipe at a revocation that a sync on its
    /// way meets. Nothing of it begins afterwards: without its connection it syncs no more, and what its engine reported
    /// reaches no later connection (`apply(_:from:)`).
    func endPairingInForce(before next: Pairing) async {
        await revocation?.value
        guard engine != nil, pairing != next else { return }
        visits += 1
        let note = revocationNote
        dropConnection()
        await stopTalking()
        if note?.isNoted == true { await forgetRevocation() }
    }

    /// hera has taken a later pairing, `next`, whose keys the pairing flow commits next, and the pairing in force has ended
    /// (`endPairingInForce(before:)`). When `next`'s pin is not the kept pairing's, or the kept pairing cannot be read, the
    /// device is pairing with another gateway, and nothing of the one it leaves goes to it (ruling on F7): the store is wiped
    /// as a revocation wipes it, its items, chats, outbox, drafts, audit checkpoint and journal with every other table, the
    /// damaged stores moved aside with it, and the Positron cache purged; the screens show nothing of it, from now on. With
    /// the same pin, as a rekey's and a pairing again with the same hera, everything stays. Without a kept pairing there is
    /// nothing to wipe. The keys stay: the flow commits the ones hera took next.
    ///
    /// A wipe that throws is thrown, before anything else changes, so that the flow ends the attempt unpaired and nothing of
    /// the store goes to the gateway it would pair with (the re-review of slice B).
    func forgetAnotherGateway(before next: Pairing) async throws {
        do {
            guard let kept = try store.meta(.pairing, as: Pairing.self), kept.pin != next.pin else { return }
        } catch {
            // A kept pairing that cannot be read counts as another gateway's.
        }
        try store.wipe()
        if let directory = platform.storeDirectory { try? InboxStore.removeBrokenStores(in: directory, before: nil) }
        timing.discardOpenings()
        counts = nil
        health = nil
        roster = []
        alarms = []
        connection = .offline(lastSynced: nil)
        stream.filter = nil
        show(StreamInput(items: [], counts: nil, health: nil, local: LocalState()))
        stream.clearDeparted()
        await positron.purge()
    }

    /// The pairing flow stored a pairing hera has taken (`PairingFlow`, Task 31), once the pairing in force had ended
    /// (`endPairingInForce(before:)`, which runs again here and finds nothing to end): the stored pairing's client, engine
    /// and flow are built, unless its connection stands, as a rekey's does, and the app shows the stream from the store. While
    /// the app is in front it then catches up as a foreground does, else the next foreground does that; last, it asks once
    /// for the badge (§9.8).
    ///
    /// Returns `false` when the stored pairing cannot be read back: the app then shows pairing, for the flow's line, rather
    /// than a window with no connection (ruling on Task 31's completion, Task 35b).
    func completePairing() async -> Bool {
        guard let pairing = try? store.meta(.pairing, as: Pairing.self) else {
            route = .pairing
            return false
        }
        await endPairingInForce(before: pairing)
        if engine == nil { connect(pairing) }
        route = .stream
        refresh()
        if inFront { await foreground() }
        await platform.badge.requestAuthorization()
        return true
    }

    /// hera revoked the device, and the engine wiped the store (§13.7): the pairing's connection goes at once
    /// (`dropConnection()`), so that nothing of the pairing signs, sends or keeps anything from now on, and every reply on its
    /// way is dropped; then the revocation runs its course (`forgetRevocation()`). It reacts once, and only to the engine's
    /// `.revoked` or a change's `revoked`.
    private func revoked() async {
        guard engine != nil else { return }
        visits += 1
        dropConnection()
        await forgetRevocation()
    }

    /// A revocation's course once its pairing's connection has gone (`revoked()`, and `endPairingInForce(before:)` for one
    /// the ending connection met): the app shows pairing at once, its stream empty and nothing in it departed. The rest is
    /// `revocation` while it runs (`forgetRevokedPairing()`), so that a later pairing hera takes meanwhile lets it end before
    /// its keys are committed, and the discard and the wipe never follow that commit (`endPairingInForce(before:)`; ruling
    /// 10b). Nothing of the old pairing stays in memory.
    private func forgetRevocation() async {
        ticking?.cancel()
        ticking = nil
        counts = nil
        health = nil
        roster = []
        alarms = []
        connection = .offline(lastSynced: nil)
        stream.filter = nil
        show(StreamInput(items: [], counts: nil, health: nil, local: LocalState()))
        stream.clearDeparted()
        route = .pairing
        // Started at once, so that it runs here up to its first wait, as it would inline.
        let rest = Task.immediate { await self.forgetRevokedPairing() }
        revocation = rest
        await rest.value
        if revocation == rest { revocation = nil }
    }

    /// A revocation's rest, once its pairing's connection has gone (`revoked()`): once every sync and the live loop have
    /// stopped, the keys go and the store is wiped again of anything a sync on its way wrote since; keys that cannot be
    /// discarded are noted in the store, after the wipe, for the next launch or foreground (`discardKeysLeftOver()`), and the
    /// Positron cache is purged.
    private func forgetRevokedPairing() async {
        await stopTalking()
        let discarded = (try? keys.discard()) != nil
        try? store.wipe()
        if let directory = platform.storeDirectory { try? InboxStore.removeBrokenStores(in: directory, before: nil) }
        if !discarded { try? store.setMeta(.keysToDiscard, true) }
        timing.discardOpenings()
        await positron.purge()
    }

    /// The connection of the pairing in force goes, at once: its token closes and its flow with it, so that nothing of it
    /// signs, sends or keeps anything from now on and every reply on its way is dropped; its client, engine, flow and
    /// pairing, its chats' models, its swipes and its engine's lines go, and what its engine reported is applied no more,
    /// what it reported before and has yet to be taken included (`apply(_:from:)`). Its fleet model is emptied and let go,
    /// so that a view that still holds it shows nothing of the fleet and a read on its way keeps nothing (C1.6). What is on
    /// its way stops at `stopTalking()`; the store and the keys stay.
    private func dropConnection() {
        token?.close()
        flow?.close()
        token = nil
        engine = nil
        client = nil
        flow = nil
        fleet?.forget()
        fleet = nil
        fleetTicking = nil
        pairing = nil
        chats = [:]
        chatScreens = [:]
        closedChats = []
        reports?.finish()
        reports = nil
        applying?.cancel()
        applying = nil
        lastRefusalLine = nil
        unreadableLine = nil
        swipes = []
        undoneSwipes = []
        revocationNote = nil
    }

    /// Discards the keys a revocation could not (`MetaKey.keysToDiscard`), unless a pairing is stored, which has made its own
    /// since, and then only the note goes. A discard that fails again, or a store that cannot be read, keeps the note for the
    /// next launch, foreground or pairing (ruling on Task 30's discard, Task 30b). Nothing is discarded while the pairing flow
    /// commits the keys hera has taken (`committingPairing`), which the keychain may hold before their pairing is stored
    /// (ruling on Task 31's commit, Task 35b). Returns whether keys may be left to discard: the note stands, or the store
    /// cannot say, or a commit kept it from running; a pairing then takes fresh keys (`PairingFlow.handle(_:)`).
    @discardableResult
    func discardKeysLeftOver() -> Bool {
        guard !committingPairing else { return true }
        do {
            guard try store.meta(.keysToDiscard, as: Bool.self) == true else { return false }
            if try store.meta(.pairing, as: Pairing.self) == nil { try keys.discard() }
            try store.setMeta(.keysToDiscard, nil as Bool?)
            return false
        } catch {
            // The store or the keychain failed: the note stays.
            return true
        }
    }

    // MARK: Syncs and changes

    /// Syncs once, then brings the app into step with the store and the engine; `nil` without a pairing, and when the sync
    /// was stopped, as when the app leaves the front, or the pairing went while it ran. A sync whose pairing went because a
    /// revocation began, which the change that reports it may have begun first, returns once that revocation has run its
    /// course, its discard, wipe and purge included (M36).
    @discardableResult
    private func sync() async -> SyncOutcome? {
        guard let engine else { return nil }
        let id = UUID()
        let task = Task { await engine.syncNow() }
        syncing[id] = task
        let outcome = await task.value
        syncing[id] = nil
        guard !task.isCancelled, self.engine === engine else {
            if self.engine !== engine { await revocation?.value }
            return nil
        }
        if outcome == .revoked {
            await revoked()
        } else {
            await readEngine()
            refresh()
        }
        return outcome
    }

    /// Applies one change that `reporter`, the engine of the connection in force, reported (§12.6): a revocation; else the
    /// store pruned after a resync (§13.7), the engine's state read, the screens brought into step, every chat whose model is
    /// kept told that hera was heard, so that its offline line goes (ruling on the chat's lines, Task 25b), each of them that
    /// the change names, by its item or one of its messages, given its stored messages again, every one after a resync
    /// (ruling on Task 30's chat models, Task 30b; review 1 of Task 30b), and the outbox flushed while it holds due entries
    /// (§9.5). The stream's `fleet` frame, when the change carries one, goes to the fleet model, in a task of its own: the
    /// read of the snapshot it may start holds up no later change (C2.4).
    ///
    /// A change of an engine whose connection has gone is not applied, before or after it waits: a stream that has finished
    /// still gives what was reported into it before, so the changes behind one that takes long, as a revocation does, come
    /// once a later pairing's connection may stand, which they must not revoke or bring into step (review 1 of Task 31).
    private func apply(_ change: SyncChange, from reporter: SyncEngine) async {
        guard engine === reporter else { return }
        if change.revoked {
            await revoked()
            return
        }
        if change.resynced { try? store.prune(now: WireTime(date: now())) }
        await readEngine()
        guard engine === reporter else { return }
        if let frame = change.fleet {
            Task { [weak fleet] in await fleet?.frame(frame) }
        }
        refresh(holds: change.holds, serverTime: change.serverTime)
        let named = change.items.union(change.messages)
        for (chatId, chat) in chats {
            chat.heardHera()
            if change.resynced || named.contains(chatId), let messages = try? store.messages(chatId: chatId) {
                chat.messagesChanged(messages)
            }
        }
        if hasDueEntries { startFlush() }
    }

    /// Reads the engine's connection, its last refusal and its unreadable count after each sync, change and tick, since a
    /// sync the live loop makes reports no outcome (ruling on Task 15). A connection that comes back live flushes the outbox
    /// while it holds due entries (§9.5), and the fleet hears of the reconnection, which reads the snapshot while a fleet view
    /// is shown (C2.4), in a task of its own that no caller waits for.
    private func readEngine() async {
        guard let engine else { return }
        let heard = await engine.connection
        let refusal = await engine.lastRefusalLine
        let unreadable = await engine.unreadableLine
        guard self.engine === engine else { return }
        let cameBack = !connection.isLive && heard.isLive
        if connection != heard { connection = heard }
        if lastRefusalLine != refusal { lastRefusalLine = refusal }
        if unreadableLine != unreadable { unreadableLine = unreadable }
        if cameBack, hasDueEntries { startFlush() }
        if cameBack {
            Task { [weak fleet] in await fleet?.reconnected() }
        }
    }

    /// Brings the screens into step with the store: the counts, the health, the roster and the alarms; the flow, with the
    /// stored snapshot of every item it marks as sending, changed or not, in the stream or out of it, so that an Undo that
    /// waits for a sync learns its fate (rulings on Task 23's lost Undo, Task 25b), of every item it keeps a sheet draft
    /// for, so that a draft whose Reply hera took though its call was lost goes (C3.3), and of every item it watches
    /// (`AnswerFlow.itemsToWatch`), so that a lost Chat about this hera took is learned (S6) and a steward's applied
    /// receipt shows once its turn has come (RR1), with `serverTime`, the `server_time`
    /// of the sync page the change applied when that page reached hera's head, `nil` for any other (`SyncChange.serverTime`;
    /// ruling on Task 25b's I-2, Task 30b), and `holds`, with the same `serverTime`, by which a write other than an answer
    /// whose Undo waits learns that hera holds nothing of it (ruling on F23); then the models of the chats closed whose holds
    /// have all settled go, and the stream; then `updates` moves on. When the store cannot be read, as while the device locks
    /// (§13.7; ruling on Task 11), what the screens show stays as it is.
    private func refresh(holds: [Hold] = [], serverTime: WireTime? = nil) {
        do {
            let counts = try store.meta(.counts, as: Counts.self)
            let health = try store.meta(.health, as: Health.self)
            let roster = try store.meta(.roster, as: [Device].self) ?? []
            let alarms = try store.alarms().filter { $0.acknowledgedAt == nil }
            let marked = try flow.map { flow in
                try Set(flow.sending).union(flow.sheetDrafts.keys).union(flow.itemsToWatch).sorted()
                    .compactMap { try store.item(id: $0) }
            } ?? []
            if self.counts != counts { self.counts = counts }
            if self.health != health { self.health = health }
            if self.roster != roster { self.roster = roster }
            if self.alarms != alarms { self.alarms = alarms }
            flow?.healthChanged(health)
            flow?.itemsChanged(marked, serverTime: serverTime)
        } catch {
            // The store could not be read: what the screens show stays until the next change.
        }
        flow?.holdsChanged(holds, serverTime: serverTime)
        releaseClosedChats()
        updateStream()
        updates += 1
    }

    /// Lets go of the model of each chat whose screen has closed and that no pending hold names.
    private func releaseClosedChats() {
        for id in closedChats where flow?.holdsPending(on: id) != true {
            chats[id]?.cancelRefill()
            chats[id] = nil
            closedChats.remove(id)
        }
    }

    /// Shows the stream as the store and the device's marks give it now (§5): the items in the unread stream, the counts and
    /// the health, and `sending`, `queued` (every outbox answer's item, those waiting for review among them), `Not sent` and
    /// the items opened; and judges the full swipe once more.
    private func updateStream() {
        judgeFullSwipe()
        do {
            // The items the stream waits to see come back are read too, so that it lets go of one settled out of the stream
            // (`StreamModel.awaitingReturn`; the re-review of slice D).
            let unread = try store.unreadItems(), inStream = Set(unread.map(\.id))
            let items = unread + stream.awaitingReturn.subtracting(inStream).sorted().compactMap { try? store.item(id: $0) }
            let opened = try store.openedIds()
            let at = WireTime(date: now())
            notSent = try outbox.notSentCounts(now: at)
            let reviewLines = try outbox.review(now: at).reduce(into: [String: String]()) { lines, entry in
                guard let key = entry.key, lines[entry.target] == nil else { return }
                lines[entry.target] = Lines.notSentAnswer(key: key, givenAt: Lines.hm(entry.givenAt.date, timeZone))
            }
            let local = LocalState(
                sending: flow?.sending ?? [], queued: flow?.queued ?? [], notSent: notSent, opened: opened,
                sendingLines: flow?.sendingLines ?? [:], reviewLines: reviewLines)
            show(StreamInput(items: items, counts: counts, health: health, local: local))
        } catch {
            // As in `refresh`: the stream stays as it is until the store can be read.
        }
    }

    /// Updates the stream with `input`, unless the stream was last shown with the same: a sync of the app's own brings the
    /// screens into step after the engine's change did, and the same update again would empty `departed` (ids only, replaced
    /// by every update) though nothing left (§5.7).
    private func show(_ input: StreamInput) {
        guard input != streamInput else { return }
        streamInput = input
        if local != input.local { local = input.local }
        stream.update(items: input.items, counts: input.counts, health: input.health, local: input.local)
    }

    /// Shows the stream again each time the flow's `sending`, `queued` or `sendingLines` changes, in an update of its own as
    /// soon as it changes (ruling on Task 20b), so that a row John just answered leaves as his own before any snapshot that
    /// settles it arrives, and never reads as resolved elsewhere (`StreamModel.departed`). A change the stream has been shown
    /// since, as when a change from hera settles a write, which `refresh` shows at once, needs no update, nor a read of the
    /// store. It holds the flow weakly, so that it keeps no flow in memory once its pairing has gone (ruling on Task 30's
    /// watcher, Task 30b).
    private func watchMarks(of flow: AnswerFlow) {
        withObservationTracking {
            _ = flow.sending
            _ = flow.queued
            _ = flow.sendingLines
        } onChange: { [weak self, weak flow] in
            Task { @MainActor [weak self, weak flow] in
                guard let self, let flow, self.flow === flow else { return }
                let shown = streamInput?.local
                if flow.sending != shown?.sending || flow.queued != shown?.queued
                    || flow.sendingLines != shown?.sendingLines {
                    updateStream()
                }
                watchMarks(of: flow)
            }
        }
    }

    // MARK: The outbox (§9.5, §12.6)

    /// Sends the outbox's due entries through the flow, one flush at a time: a call while one runs waits for that one.
    private func flushOutbox() async {
        if let flushing {
            await flushing.value
            return
        }
        guard let flow, hasDueEntries else { return }
        let task = Task { await flow.flush() }
        flushing = task
        await task.value
        if flushing == task { flushing = nil }
    }

    /// Starts a flush of the outbox, while the app is in front: one asked for meanwhile waits for the foreground, whose own
    /// flush sends it, or for a network change, which flushes itself (`syncRequested()`), so that nothing goes after the
    /// background's stop (M37).
    private func startFlush() {
        guard inFront else { return }
        Task { await flushOutbox() }
    }

    /// Whether the outbox holds an entry that goes by itself once hera answers.
    private var hasDueEntries: Bool {
        !((try? outbox.due(now: WireTime(date: now()))) ?? []).isEmpty
    }

    /// Moves each chat message the outbox has kept past its 600 s back into its chat with `Not sent · Send`, through the
    /// flow's move back: into the chat's open model, else its stored draft, in the same write that takes it out of the outbox
    /// (ruling on text put back into a chat, Task 25b; M35). A message the store cannot move stays, to be moved at the next
    /// try.
    private func moveExpiredMessages() {
        guard let flow, let expired = try? outbox.expiredMessages(now: WireTime(date: now())) else { return }
        for entry in expired {
            guard let text = entry.text else {
                try? outbox.remove(id: entry.id)
                continue
            }
            flow.moveBack(entry, text: text, line: Lines.notSentSend)
        }
    }

    // MARK: Running while in front

    /// Follows hera live (C2.4), unless the loop runs already.
    private func startLive() {
        guard live == nil, let engine else { return }
        live = Task { await engine.runLive() }
    }

    /// Ticks every second on the platform's sleep while the app is in front.
    private func startTicking() {
        guard ticking == nil else { return }
        ticking = Task { [weak self] in
            while let sleep = self?.sleep {
                do {
                    try await sleep(.seconds(1))
                } catch {
                    return
                }
                await self?.tick()
            }
        }
    }

    /// One tick: the strip's time and the filter's idle time (§5.5, §6.5), the engine's state, the outbox's answers that have
    /// aged into `Not sent ({n}) · Review`, its messages that have aged past going by themselves (§9.5), and, where the
    /// platform idles, the idle purge once `idlePurgeAfter` has passed in front with no click or key press (§13.13, C1.6).
    /// Last the fleet's tick in its two parts. Its clock moves at every tick (`FleetModel.clockMoved()`), whatever read is
    /// on its way, so that the fleet's ages go on and its values grey at their 90 s while hera does not answer (C3.7).
    /// Its reads, of the snapshot, the shown details and the rows on screen when they are due (C2.4, C3.7), go in a task
    /// of their own, so that a slow hera holds up no tick; none starts while the task before has not ended.
    private func tick() async {
        let at = now()
        flow?.tick(now: at)
        stream.expireFilter(now: at)
        await readEngine()
        if let counts = try? outbox.notSentCounts(now: WireTime(date: at)), counts != notSent { updateStream() }
        moveExpiredMessages()
        if let after = platform.idlePurgeAfter, inFront, !idled, let lastActivityAt,
           at.timeIntervalSince(lastActivityAt) >= after {
            await idle()
        }
        fleet?.clockMoved()
        if fleetTicking == nil, let fleet {
            fleetTicking = Task { [weak self, weak fleet] in
                await fleet?.readDue(now: at)
                // A connection that went meanwhile let the task go itself, and a later one's task is not this one's to end.
                if let self, let fleet, self.fleet === fleet { self.fleetTicking = nil }
            }
        }
    }

    /// The app has stayed in front with no click or key press in it for `Platform.idlePurgeAfter`, as a Mac's window does when
    /// John has gone from it: the Positron text goes as at the background, the titles in the flow's lines and the fleet with
    /// it, and the screens' with `positronPurges`, and `mayShowPositronText` turns false until a touch, a key press or the
    /// next coming to the front (§13.13, C1.6). Nothing else stops: the ticks, the live stream and the presence reports go on,
    /// and hera hears nothing of it.
    public func idle() async {
        idled = true
        await forgetPositronText()
        positronPurges += 1
    }

    /// Whether a sheet a screen opened on `item`, a Reply's, a No, then chat's or a steward's letters, closes at a purge of
    /// Positron text (C1.6, §13.13), since the text typed into it is the item's: when the item it opened on is Positron,
    /// or the item is Positron now though it was not then (`AnswerFlow.isPositronNow`), which the stored snapshot still
    /// says once the purge has dropped the sheet's draft. A personal item's sheet stays open, with its text. The screens ask
    /// at each purge they hear: the background, the Mac's idle purge and its screen's lock.
    public func sheetClosesAtPurge(on item: Item) -> Bool {
        item.positron || flow?.isPositronNow(item.id) == true
    }

    /// Stops the live loop, the syncs, the flush and the chats' refills on their way, and waits for each to end, so that
    /// nothing more reaches hera or the store until the next foreground.
    private func stopTalking() async {
        let running = [live, flushing].compactMap { $0 }
        let syncs = Array(syncing.values)
        live = nil
        running.forEach { $0.cancel() }
        syncs.forEach { $0.cancel() }
        for task in running {
            await task.value
        }
        for task in syncs {
            _ = await task.value
        }
        for chat in chats.values {
            await chat.stopRefilling()
        }
    }

    /// Drops the Positron text the app holds (C1.6, §13.13): the fleet, every session's alike, first and before anything
    /// here waits, so that it is empty as soon as the purge begins and a read of it on its way keeps nothing
    /// (`FleetModel.forget()`); the titles in the flow's lines (`withholdPositronTitles()`), the flow's Positron sheet drafts
    /// and the text its writes carry (`forgetPositronDrafts()`), the strip when it names a Positron item, the cache, and
    /// every open chat's.
    private func forgetPositronText() async {
        fleet?.forget()
        flow?.withholdPositronTitles()
        flow?.forgetPositronDrafts()
        if let flow, let target = flow.strip?.target, await isPositron(target), flow.strip?.target == target {
            flow.clearStrip()
        }
        await positron.purge()
        for chat in chats.values {
            chat.forgetPositronText()
        }
    }

    /// Whether `id` is a Positron item's or chat's, as the store or the cache knows it.
    private func isPositron(_ id: String) async -> Bool {
        if (try? store.item(id: id))?.positron == true { return true }
        return await positron.item(id) != nil
    }

    /// Asks hera to build the app again when `RefreshPolicy` says so (§14.3, C3.5), and keeps the time whenever hera answered,
    /// a refusal (`not_home`, `refresh_running`, `refresh_too_soon`, CC-23) included, so that the device asks again no sooner
    /// than 6 hours on; with no answer it asks again at the next foreground, and with a 401, a signature hera did not take, as
    /// `signature_stale` from a device whose clock is wrong, hera judged no request, and the device keeps no time (M4).
    private func requestRefreshIfDue(_ client: GatewayClient) async {
        guard let expires = build.profileExpiresAt else { return }
        let at = now()
        let asked = (try? store.meta(.lastRefreshRequestAt, as: WireTime.self))?.date
        guard RefreshPolicy.shouldRequest(expires: expires.date, now: at, isHome: await client.isHome, lastRequestedAt: asked)
        else { return }
        do {
            _ = try await client.call(.refresh(RefreshBody(profileExpiresAt: expires)))
        } catch GatewayError.refused(status: 401, _) {
            return
        } catch GatewayError.refused {
            // hera answered, and refused.
        } catch {
            return
        }
        guard self.client === client else { return }
        try? store.setMeta(.lastRefreshRequestAt, WireTime(date: at))
    }

    // MARK: Helpers

    /// The store in `directory`. One whose file is damaged, so that it can never open as it stands (`InboxStore.isDamaged`),
    /// is moved aside as `inbox.sqlite.{time}.broken`, its write-ahead log and shared memory with it, `{time}` the platform's
    /// now in C0.3's form without its dashes and colons, and a fresh one opened in its place: the device pairs and resyncs
    /// again, and the keys, in the keychain, stay (ruling on Task 30's store, Task 30b). The log and the shared memory move
    /// first, so that a move that fails leaves the database with its own log, and never a fresh database beside the old one's
    /// log, which SQLite would read as the fresh one's (ruling on Task 30b's store, Task 35b). Any other failure, as a
    /// protection that cannot be set or a file the locked device keeps closed (§13.7), throws, leaving the files as they are.
    /// Once a store is open, the damaged stores moved aside 7 days or more before go (M30); a revocation's wipe takes the
    /// others (`forgetRevokedPairing()`).
    private static func openStore(in directory: URL, platform: Platform) throws -> InboxStore {
        let store = try openOrMoveAside(in: directory, platform: platform)
        let week = platform.now().addingTimeInterval(-TimeInterval(Self.brokenStoreDays * 86_400))
        try? InboxStore.removeBrokenStores(in: directory, before: week)
        return store
    }

    /// How long a damaged store moved aside is kept, in days: retention's days for content (§13.7; M30).
    private static let brokenStoreDays = 7

    /// The store in `directory`, a damaged one moved aside first (`openStore(in:platform:)`).
    private static func openOrMoveAside(in directory: URL, platform: Platform) throws -> InboxStore {
        do {
            return try InboxStore.open(at: directory, protector: platform.protector)
        } catch where InboxStore.isDamaged(error) {
            let files = FileManager.default
            let stamp = WireTime(date: platform.now()).string.filter { $0 != "-" && $0 != ":" }
            for suffix in ["-wal", "-shm", ""] {
                let file = directory.appending(path: "inbox.sqlite" + suffix)
                guard files.fileExists(atPath: file.path(percentEncoded: false)) else { continue }
                try files.moveItem(at: file, to: directory.appending(path: "inbox.sqlite.\(stamp).broken" + suffix))
            }
            return try InboxStore.open(at: directory, protector: platform.protector)
        }
    }

    /// Raises `faceid` when the enrolment of the saved guard (`MetaKey.rosterGuard`, `biometry` when none is saved) differs
    /// from the one saved at pairing (§13.3, C4.4), under the id of the enrolment saved (`faceIDEpoch`), so that it is raised
    /// once for that enrolment, and again for the next, and shows it among the alarms at once, with the guard's own line
    /// (`rosterGuardChangedLine`); and says whether it differs. Before a pairing nothing is saved, and there is nothing to
    /// compare; nor is there under the login password, which saves no enrolment. It runs at each launch and foreground, and
    /// when a roster act's key could not sign (`rosterModel()`; F24). Under Apple Watch approval the first change seen is
    /// also kept (`MetaKey.companionChanged`), since no alarm is kept for good.
    @discardableResult
    private func noteFaceIDChange() -> Bool {
        guard let saved = try? store.meta(.faceIDState, as: Data.self),
              BiometryWatch.changed(saved: saved, current: platform.enrolmentState(of: savedRosterGuard))
        else { return false }
        if savedRosterGuard == .companion, !companionChangeKept { try? store.setMeta(.companionChanged, true) }
        try? store.raise(.faceIDChanged(at: WireTime(date: now()), epoch: faceIDEpoch, text: rosterGuardChangedLine))
        if let standing = try? store.alarms().filter({ $0.acknowledgedAt == nil }), standing != alarms { alarms = standing }
        return true
    }

    /// The guard of the `roster` key the pairing in force enrolled (`MetaKey.rosterGuard`): `biometry` when none is saved, as
    /// for a pairing made before the guard existed, or when the store cannot be read.
    private var savedRosterGuard: RosterGuard {
        (try? store.meta(.rosterGuard, as: RosterGuard.self)) ?? .biometry
    }

    /// The line for a change of the saved guard's enrolment: Face ID's, a Mac's Touch ID's or Apple Watch's
    /// (`Lines.rosterGuardChanged(_:mac:)`), and Face ID's for a guard with no enrolment, which never changes.
    private var rosterGuardChangedLine: String {
        Lines.rosterGuardChanged(savedRosterGuard, mac: platform.isMac) ?? Lines.faceIDChanged
    }

    /// The epoch of the Face ID enrolment saved at pairing (`MetaKey.faceIDEpoch`), which numbers its `faceid` alarm; 0 when
    /// none is stored or the store cannot be read.
    private var faceIDEpoch: Int {
        (try? store.meta(.faceIDEpoch, as: Int.self)) ?? 0
    }

    /// Whether the `faceid` alarm was raised for the Face ID enrolment saved at pairing, acknowledged or not, and is still
    /// kept: the enrolment has changed since the pairing or rekey that saved it, which makes a pairing link for the same
    /// gateway a rekey (`guardChangedSincePairing`; C6.4; Task 31).
    var faceIDChangedSincePairing: Bool {
        let id = DeviceAlarm.faceIDId(epoch: faceIDEpoch)
        return ((try? store.alarms()) ?? []).contains { $0.id == id }
    }

    /// Whether the `roster` key is under Apple Watch approval and the Mac's companions differ from those saved at pairing:
    /// now, raising the `faceid` alarm, or at any time since the pairing or rekey that saved them, acknowledged or not, by
    /// the change kept at its first sighting (`MetaKey.companionChanged`) or the alarm of the epoch
    /// (`faceIDChangedSincePairing`), which the retention prunes once acknowledged. No form of the companion guard is
    /// invalidated by such a change, as Touch ID's and Face ID's are, so the roster's acts refuse it themselves until a
    /// re-pairing saves the companions anew (§13.3, C4.4).
    var companionChangedSincePairing: Bool {
        guard savedRosterGuard == .companion else { return false }
        return noteFaceIDChange() || companionChangeKept || faceIDChangedSincePairing
    }

    /// Whether the saved guard's enrolment has changed since the pairing or rekey that saved it, so that a pairing link for
    /// the same gateway is a rekey (C6.4): the `faceid` alarm of the epoch says so (`faceIDChangedSincePairing`), and under
    /// Apple Watch approval so does the change kept beside it (`MetaKey.companionChanged`), which outlives the acknowledged
    /// alarm, pruned after 30 days. The roster refuses its acts for as long as that change is kept
    /// (`companionChangedSincePairing`), and the way back stays the same link from `agent-inbox pair --rekey`, never a
    /// second enrolment that would leave the first on hera's roster.
    var guardChangedSincePairing: Bool {
        faceIDChangedSincePairing || (savedRosterGuard == .companion && companionChangeKept)
    }

    /// Whether a change of the Mac's companions since the pairing is kept (`MetaKey.companionChanged`).
    private var companionChangeKept: Bool {
        (try? store.meta(.companionChanged, as: Bool.self)) == true
    }

    /// A pairing or a rekey has saved Face ID's enrolment anew, at `.paired` (§13.3; Task 31): when the `faceid` alarm was
    /// raised for the enrolment it replaced, that alarm is acknowledged, if it stands, and the epoch moves on, so that a change
    /// of the new enrolment raises an alarm of its own, as one per device would not once acknowledged (ruling carried to Task
    /// 31). A change of the Mac's companions kept since the enrolment it replaced (`MetaKey.companionChanged`) is forgotten,
    /// whether or not its alarm is still kept. It can be made again: once the epoch has moved on, its alarm is not raised
    /// yet. Throws when the store does.
    func faceIDEnrolmentReplaced() throws {
        try store.setMeta(.companionChanged, nil as Bool?)
        let epoch = try store.meta(.faceIDEpoch, as: Int.self) ?? 0
        let id = DeviceAlarm.faceIDId(epoch: epoch)
        guard let raised = try store.alarms().first(where: { $0.id == id }) else { return }
        if raised.acknowledgedAt == nil { try store.acknowledge(alarmId: id, at: WireTime(date: now())) }
        try store.setMeta(.faceIDEpoch, epoch + 1)
    }

    /// Keeps what the store may of `item`, a personal item fetched whole: its snapshot when none is stored, and its context.
    private func keepWhole(_ item: Item) {
        if (try? store.item(id: item.id)) == nil { try? store.upsert(items: [item]) }
        if let context = item.context {
            try? store.saveContext(context, format: item.contextFormat, for: item.id, rev: item.rev)
        }
    }

    /// The copy of `id` to show: the newer of the stored snapshot, with the context saved for its `rev`, and the copy with the
    /// text, which is the one just fetched for a personal item and the cache's for a Positron item.
    private func shown(_ id: String, fetched: Item?) async -> Item? {
        let whole: Item?
        if let fetched, !fetched.positron {
            whole = fetched
        } else {
            whole = await positron.item(id)
        }
        guard var stored = try? store.item(id: id) else { return whole }
        if let saved = try? store.context(for: id), saved.rev == stored.rev {
            stored.context = saved.text
            stored.contextFormat = saved.format
        }
        return PositronMerge.display(stored, cached: whole)
    }

    private func corrected(_ itemId: String) {
        try? timing.corrected(itemId: itemId)
    }

    /// Judges the full swipe over the time log's last 30 days (§5.6): under `.automatic`, the first verdict that turns it off
    /// is recorded as the trip, now, which keeps it off until John changes the setting (ruling on Task 27's verdict, Task
    /// 30b), with the counts of the records that verdict read, which the settings' line gives (review 1 of Task 36). A log
    /// the store cannot read judges as an empty one, which trips nothing. Under `.on`, `.off` or a trip recorded, the verdict
    /// reads no records, and the log is not read, at each update of the stream as it is judged (ruling on Task 30b's verdict,
    /// Task 35b).
    private func judgeFullSwipe() {
        var records: [TimingRecord] = []
        if settings.fullSwipe == .automatic, settings.fullSwipeTrippedAt == nil {
            records = (try? timing.records(since: fullSwipeWindowStart)) ?? []
        }
        let enabled = FullSwipeRule.enabled(records: records, settings: settings)
        if !enabled, settings.fullSwipe == .automatic, settings.fullSwipeTrippedAt == nil {
            // One assignment, so that the trip and its counts are kept, and stored, together.
            let tally = FullSwipeRule.tally(records)
            var tripped = settings
            tripped.fullSwipeTrippedAt = now()
            tripped.fullSwipeTripCorrected = tally.corrected
            tripped.fullSwipeTripAnswers = tally.answers
            settings = tripped
        }
        if fullSwipeEnabled != enabled { fullSwipeEnabled = enabled }
    }

    /// Where the records the full-swipe rule judges begin: 30 days before now, as long as the store keeps them (§5.6, §13.7).
    private var fullSwipeWindowStart: WireTime {
        WireTime(millis: WireTime(date: now()).millis - Retention.metadata)
    }

    /// The `hold_ms` a write made now carries (§6.6).
    private var holdMs: Int {
        HoldPolicy.holdMs(seconds: settings.holdSeconds, voiceOver: voiceOverRunning)
    }

    /// The keys `ring` holds, read off the main actor: restoring them may wait on the Secure Enclave.
    @concurrent
    nonisolated private static func current(_ ring: KeyRing) async throws -> DeviceKeys {
        try ring.current()
    }

    /// The first 16 hex of the SHA-256 of `key`'s 65-byte point.
    nonisolated private static func fingerprint(_ key: any SigningKey) -> String {
        String(SHA256.hash(data: key.publicKeyX963).hex.prefix(16))
    }
}

extension InboxApp {
    /// The store and the time log, for the package's tests.
    var storeForTests: InboxStore { store }
    var timingForTests: TimingLog { timing }
}

/// What `StreamModel.update` is given: the items, the counts, the health and the device's own marks.
private struct StreamInput: Equatable {
    var items: [Item]
    var counts: Counts?
    var health: Health?
    var local: LocalState
}

/// Whether the engine of one connection has reported a revocation (`SyncChange.revoked`), noted on the engine's executor as
/// it reports it, before the sync that met it ends: so that once that sync has stopped, the app knows of the revocation
/// whether or not it still takes the engine's reports (`InboxApp.endPairingInForce(before:)`).
private final class RevocationNote: Sendable {
    private let noted = Mutex(false)

    var isNoted: Bool {
        noted.withLock { $0 }
    }

    func note() {
        noted.withLock { $0 = true }
    }
}

/// The device as its pairing names it, signing with the key ring's keys (C4.4): `sig` alone through `KeyRing.signingKey()`
/// for every call but the three roster calls, which alone restore `roster` too, so that a `roster` key a change of Face ID's
/// enrolment has made unusable stops only those (§13.3; ruling on Task 15b). It asks the ring only while the pairing's token
/// is open (`PairingToken.whileOpen`), so that no key is asked for, and none made again, once a revocation has begun.
private struct PairedDevice: DeviceIdentity {
    let id: String
    let ring: KeyRing
    let token: PairingToken

    func deviceId() async -> String? {
        id
    }

    func keys() async throws -> DeviceKeys {
        try token.whileOpen { try ring.current() }
    }

    func signingKey() async throws -> any SigningKey {
        try token.whileOpen { try ring.signingKey() }
    }
}

extension SyncOutcome {
    /// Whether the sync caught up with hera.
    fileprivate var caughtUp: Bool {
        switch self {
        case .synced, .resynced: true
        case .pending, .revoked, .refused, .offline: false
        }
    }
}

extension ConnectionState {
    fileprivate var isLive: Bool {
        if case .live = self { true } else { false }
    }
}
