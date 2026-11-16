import AgentInboxCore
import Network
import SwiftUI
import UIKit
import os

/// The app (§3.3): its windows over one `InboxApp`, the stream's (`RootView`) and, on the iPad, a chat's of its own, which a
/// chat's ⋯ opens with the chat's id (`ChatWindowView`, §11), and the Fleet's, which the Fleet's toolbar opens
/// (`FleetWindowView`), and the key map's commands in the menu bar (`KeyCommands`). It
/// launches the app's model before anything else reaches it, then tells it of each move to and from the front, each link that
/// opens the app, each change of network path, each touch and, on an iPhone and an iPad, each shake. Each window keeps its own
/// `Touches`, and is blurred whenever the front's rule covers it, so that the app switcher's snapshot shows nothing (§9.4).
/// On the Mac the stream's window opens at its default size, and the menu bar holds no Format and, in the Help macOS keeps
/// there, no entry of the app's (§11).
@main
struct AgentInboxApp: App {
    @State private var running = Running()
    @Environment(\.scenePhase) private var phase
    #if targetEnvironment(macCatalyst)
    /// Takes the Format and Help menus out of the Mac's main menu, which the commands below cannot.
    /// macOS still shows a Help of its own, with its search field alone (`MacMenus`).
    @UIApplicationDelegateAdaptor(MacMenus.self) private var menus
    #endif

    init() {
        #if DEBUG
        WindowOverrides.check()
        #endif
    }

    var body: some Scene {
        WindowGroup {
            AppWindow(running: running) { app in
                RootView(app: app)
                    .modifier(NarrowWhenAsked())
                    .modifier(StackWhenNarrowOnTheMac())
            }
            .rootOfWindow(.stream)
            .linksToTheOpenWindowOnTheMac()
        }
        .streamWindowDefaultSize()
        .commands {
            KeyCommands()
            // On the Mac the menu bar holds no Format menu, since nothing in the app formats text, and Help holds no entry
            // of the app's (§11).
            #if targetEnvironment(macCatalyst)
            CommandGroup(replacing: .textFormatting) {}
            CommandGroup(replacing: .help) {}
            #endif
        }
        .onChange(of: phase, initial: true) { _, phase in running.phaseChanged(to: phase) }
        // A chat's window: no link opens one, since the stream's window shows what a link names.
        WindowGroup(for: String.self) { $chatId in
            AppWindow(running: running) { app in
                if let chatId {
                    ChatWindowView(app: app, chatId: chatId)
                }
            }
            .rootOfWindow(.own)
        }
        .handlesExternalEvents(matching: [])
        // The Fleet's window, which `Open in New Window` in the Fleet's toolbar opens: no link opens one either.
        WindowGroup(id: FleetWindowView.windowID) {
            AppWindow(running: running) { app in
                FleetWindowView(app: app)
            }
            .rootOfWindow(.own)
        }
        .handlesExternalEvents(matching: [])
    }
}

extension View {
    /// On the Mac every link goes to the stream's window, one already open, so that no link opens another (C6.1); the iPhone
    /// and the iPad leave the window to the system, as before.
    func linksToTheOpenWindowOnTheMac() -> some View {
        #if targetEnvironment(macCatalyst)
        handlesExternalEvents(preferring: ["*"], allowing: ["*"])
        #else
        self
        #endif
    }
}

extension Scene {
    /// The stream's window on the Mac opens at 1280 x 820 pt, room for the three columns and the inspector (§11); the
    /// iPhone and the iPad size their windows themselves.
    func streamWindowDefaultSize() -> some Scene {
        #if targetEnvironment(macCatalyst)
        defaultSize(width: 1280, height: 820)
        #else
        self
        #endif
    }
}

/// A window over the app's model: what `content` draws of it once it is made, with the window's touches, and meanwhile the
/// line of a store that cannot open. It is blurred whenever the front's rule covers it, and hands each link it gets to the
/// model.
/// Each window keeps its own finger state, so that a lift in one window does not release the arrivals a finger still holds
/// in another (ruling on Task 38's touches): a finger down holds the stream by the window's own name, and its lift, or the
/// window's going, lets go of that hold alone (`StreamModel.setHolding(_:by:)`; the re-review of slice E).
private struct AppWindow<Content: View>: View {
    let running: Running
    @ViewBuilder let content: (InboxApp) -> Content
    @State private var touches = Touches()

    var body: some View {
        Group {
            // Without the model, a view in the window all the same, so that a link still reaches `Running`.
            if let app = running.app {
                content(app)
                    .environment(touches)
                    .observingTouches(touches) { app.touched(by: touches.fingerHolder) }
                    .background { LetGoAtTheLift(stream: app.stream, touches: touches) }
            } else if running.failed {
                Text(verbatim: Lines.storeCouldNotOpen)
                    .multilineTextAlignment(.center)
                    .padding()
            } else {
                Color.clear
            }
        }
        .modifier(BlurredUnlessActive())
        .onOpenURL { running.open($0) }
    }
}

/// Lets go of the stream's hold by the window's finger once the last finger lifts, and of that and of the window's scroll hold
/// when the window goes: a stream only covered by a pushed screen keeps its scroll hold (§5.7)
/// (`StreamModel.setHolding(_:by:)`; the re-review of slice E). It reads the touches itself, so that a touch redraws it
/// alone, as the stream's `HoldWhileTouched` does, and never the window's whole content.
private struct LetGoAtTheLift: View {
    let stream: StreamModel
    let touches: Touches

    var body: some View {
        Color.clear
            .onChange(of: touches.isDown) { _, down in
                if !down { stream.setHolding(false, by: touches.fingerHolder) }
            }
            .onDisappear {
                stream.setHolding(false, by: touches.fingerHolder)
                stream.setHolding(false, by: touches.scrollHolder)
            }
    }
}

/// The app's model and what reaches it from outside the window, made at launch. A store whose file is damaged never stops
/// that: `InboxApp` moves it aside and opens a fresh one. When the model cannot be made all the same, as when the store's
/// protection cannot be set, a migration fails on a full disk, a damaged store cannot be moved aside, or the locked device
/// keeps its file closed (§13.7), the error goes to the unified log, the window says `Lines.storeCouldNotOpen`, and the next
/// return to the front, or a link, tries again; the app never stops itself (ruling on Task 30's store, Task 30b; review 1 of
/// Task 30b). A link that comes while the model cannot be made is kept, the latest one, and opened once it is (ruling on
/// Task 30b's links, Task 35b).
@MainActor @Observable
private final class Running {
    private(set) var app: InboxApp?
    /// Whether the last try to make the model failed, so that the window says so.
    private(set) var failed = false
    @ObservationIgnored private var lifecycle: Lifecycle?
    /// The link that came while the model could not be made, which the model opens once it is.
    @ObservationIgnored private var linkWaiting: URL?

    /// Where a failed try notes its error, which names files and SQLite's result codes, never what the store holds.
    private static let log = Logger(subsystem: "com.newartisans.agentinbox", category: "launch")

    init() {
        make()
    }

    func phaseChanged(to phase: ScenePhase) {
        if app == nil, phase == .active { make() }
        lifecycle?.phaseChanged(to: phase)
    }

    func open(_ url: URL) {
        if app == nil { make() }
        guard let lifecycle else {
            linkWaiting = url
            return
        }
        lifecycle.open(url)
    }

    /// Makes the app's model and its lifecycle, unless the model cannot be made now, which is logged and shown.
    private func make() {
        let app: InboxApp
        do {
            app = try InboxApp(platform: AppPlatform.make())
        } catch {
            Self.log.error("The store could not open: \(String(describing: error), privacy: .public)")
            failed = true
            return
        }
        failed = false
        #if DEBUG
        AppPlatform.storeFixturePairing(in: app)
        #endif
        app.pairingFlow = PairingFlow(app: app, probe: AppPlatform.localNetworkProbe())
        self.app = app
        let lifecycle = Lifecycle(app: app)
        self.lifecycle = lifecycle
        if let link = linkWaiting {
            linkWaiting = nil
            lifecycle.open(link)
        }
    }
}

/// What reaches `InboxApp` from outside the window: `launched()` first, then each move to and from the front that the scene's
/// phase and, on a Mac, the screen's lock make (`FrontRule`), each link, each change of network path, each shake (Undo, §6.6;
/// none on a Mac, §11) that no item screen in front of the shaken window takes (`ShakeTakers`), and VoiceOver turning on or
/// off, which doubles a write's hold (§6.6). It also announces each new line of the strip to VoiceOver, once for the app,
/// however many strips its windows and screens draw (`announceStrip()`). Each scene phase it hears goes to the unified log,
/// so that a run on a Mac can read which phases Catalyst gives.
@MainActor
private final class Lifecycle {
    /// Where the scene's phases are noted, beside the screen lock's observer.
    private static let log = Logger(subsystem: "com.newartisans.agentinbox", category: "front")
    private let app: InboxApp
    private var launched = false
    /// The links that came before `launched()` ended, which follow it.
    private var linksBeforeLaunch: [URL] = []
    /// Moves the app to and from the front by the scene's phase and the screen's lock (`FrontRule`, §9.4, §11): on an iPhone
    /// and an iPad, a return to `.active` from `.inactive` alone, as after Notification Center, moves nothing; on a Mac,
    /// another app in front moves nothing, and the screen's lock leaves the front. It keeps what comes before the launch,
    /// and replays the lock before the phase.
    private let front: FrontDriver
    #if targetEnvironment(macCatalyst)
    private var screenLock: ScreenLockObserver?
    #endif
    private let paths = NWPathMonitor()
    private var lastPath: NWPath?
    /// The shakes, on an iPhone and an iPad: the Mac has none, and Undo there is the strip's button, Z or ⌘Z (§11).
    #if !targetEnvironment(macCatalyst)
    private var shakes: ShakeDetector?
    #endif
    private var voiceOver: (any NSObjectProtocol)?
    /// The strip's line last announced, so that only a new one is.
    private var stripAnnounced: String?

    init(app: InboxApp) {
        self.app = app
        front = FrontDriver(app: app, desktop: FrontRule.isDesktop)
        Task {
            await app.launched()
            launched = true
            front.launched().forEach(keep)
            linksBeforeLaunch.forEach(open)
            linksBeforeLaunch = []
        }
        // A shake the item screen in front of the shaken window takes goes back to the item it undid (F1); any other is
        // the plain Undo. The Mac makes no detector; UIWindow's `motionEnded` override stays all the same, so that
        // `WindowOverrides.check()` reads the same set of overrides on every platform.
        #if !targetEnvironment(macCatalyst)
        shakes = ShakeDetector { window in
            if ShakeTakers.take(in: window) { return }
            Task { await app.undo() }
        }
        #endif
        app.voiceOverRunning = UIAccessibility.isVoiceOverRunning
        voiceOver = NotificationCenter.default.addObserver(
            forName: UIAccessibility.voiceOverStatusDidChangeNotification, object: nil, queue: .main
        ) { _ in
            MainActor.assumeIsolated { app.voiceOverRunning = UIAccessibility.isVoiceOverRunning }
        }
        paths.pathUpdateHandler = { [weak self] path in
            Task { @MainActor in self?.pathChanged(to: path) }
        }
        paths.start(queue: DispatchQueue(label: "com.newartisans.agentinbox.paths"))
        #if targetEnvironment(macCatalyst)
        screenLock = ScreenLockObserver { [weak self] locked in self?.screenLocked(locked) }
        #endif
        announceStrip()
    }

    /// Announces each new line of the strip to VoiceOver, politely, after what it is saying: the advance moves VoiceOver's
    /// context to the next item, and the strip's line, its Undo and its outcome would go unheard (M54). The announcement is
    /// made here, once for the app, rather than by each strip drawn, since a strip stays alive under a pushed screen and an
    /// iPad's chat window draws its own (the re-review of slice E).
    private func announceStrip() {
        let text = withObservationTracking {
            app.flow?.strip?.text
        } onChange: { [weak self] in
            Task { @MainActor in self?.announceStrip() }
        }
        defer { stripAnnounced = text }
        guard let text, text != stripAnnounced else { return }
        var announcement = AttributedString(text)
        announcement.accessibilitySpeechAnnouncementPriority = .low
        AccessibilityNotification.Announcement(announcement).post()
    }

    isolated deinit {
        paths.cancel()
        voiceOver.map(NotificationCenter.default.removeObserver)
    }

    /// The scene's phase changed: the app came to the front from away, or left it, as `FrontRule` reads the phase.
    func phaseChanged(to phase: ScenePhase) {
        Self.log.info("scene phase \(String(describing: phase), privacy: .public)")
        front.phase(WindowPhase(phase)).map(keep)
    }

    /// The Mac's screen locked, `locked`, or unlocked: the lock leaves the front, and the unlock comes back to it unless the
    /// window is in the background (`FrontRule`).
    func screenLocked(_ locked: Bool) {
        front.screenLocked(locked).map(keep)
    }

    /// iOS may suspend the app soon after it leaves the front: the purge of Positron text and the stop of what talks to hera
    /// run under a background task, so that they end first (C1.6, §13.7; ruling on Task 26's replies after the purge, Task
    /// 30b).
    private func keep(_ step: FrontDriver.Step) {
        guard step.move == .leftFront else { return }
        let task = BackgroundTask(named: "Leaving the front")
        Task {
            await step.done.value
            task.end()
        }
    }

    func open(_ url: URL) {
        guard launched else {
            linksBeforeLaunch.append(url)
            return
        }
        Task { await app.open(url) }
    }

    /// Each path after the first the monitor reports, the one it starts with, that is another than the last (`differs`): the
    /// driver tells the app, unless on a Mac the app is out of the front, whose return relearns the path (`FrontDriver`).
    private func pathChanged(to path: NWPath) {
        defer { lastPath = path }
        guard launched, let lastPath, Self.differs(lastPath, path) else { return }
        front.networkChanged()
    }

    /// Whether `new` is another path than `old`: by its status, its gateways or its interfaces, or by `NWPath`'s own
    /// equality, so that a move from one Wi-Fi network to another with no path between them still makes the client relearn
    /// where hera is (§13.1; ruling on Task 30's path filter, Task 30b).
    private static func differs(_ old: NWPath, _ new: NWPath) -> Bool {
        old != new || old.status != new.status || old.gateways != new.gateways
            || old.availableInterfaces != new.availableInterfaces
    }
}

/// A background task (`UIApplication.beginBackgroundTask`): iOS lets the app run on while it is open, until `end()` or until
/// its time runs out, which ends it too.
@MainActor
private final class BackgroundTask {
    private var id = UIBackgroundTaskIdentifier.invalid

    init(named name: String) {
        id = UIApplication.shared.beginBackgroundTask(withName: name) { [weak self] in self?.end() }
    }

    /// Ends the task, once.
    func end() {
        guard id != .invalid else { return }
        UIApplication.shared.endBackgroundTask(id)
        id = .invalid
    }
}

/// A Debug build launched with `-AINarrowWindow YES` draws the stream's window at a compact width, as an iPad's narrow window
/// is, in Slide Over or a small Stage Manager window, where the columns collapse into the phone's stack (§11). It is how a UI
/// test reaches that stack, since XCUITest makes no such window. Any other build, or launch, draws the window as it is.
private struct NarrowWhenAsked: ViewModifier {
    func body(content: Content) -> some View {
        #if DEBUG
        if UserDefaults.standard.bool(forKey: "AINarrowWindow") {
            content.environment(\.horizontalSizeClass, .compact)
        } else {
            content
        }
        #else
        content
        #endif
    }
}

/// On the Mac, a stream window narrower than the three columns need (`SplitColumns`) is drawn at a compact width, so that the
/// columns collapse into the phone's stack with the stream in front, as an iPad's narrow window does (§11): Catalyst keeps a
/// regular width class at every width. The reader hands its whole size on, since it would otherwise place a screen that
/// does not fill it, as the pairing screen, at its top left. The iPhone and the iPad keep the system's width class.
private struct StackWhenNarrowOnTheMac: ViewModifier {
    func body(content: Content) -> some View {
        #if targetEnvironment(macCatalyst)
        GeometryReader { window in
            content
                .environment(\.horizontalSizeClass, SplitColumns.fit(width: window.size.width) ? .regular : .compact)
                .frame(width: window.size.width, height: window.size.height)
        }
        #else
        content
        #endif
    }
}

/// Blurs the window while the front's rule covers it (`FrontRule.covered`), so that the app switcher's snapshot shows nothing of
/// the inbox (§9.4): on an iPhone and an iPad whenever its scene is not active, on a Mac in the background and while the
/// screen is locked, not while another app is in front.
private struct BlurredUnlessActive: ViewModifier {
    @Environment(\.scenePhase) private var phase

    func body(content: Content) -> some View {
        content.blur(radius: FrontRule.covered(phase: phase) ? 24 : 0)
    }
}
