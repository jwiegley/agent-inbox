import AgentInboxCore
import SwiftUI
import UIKit
import os

/// A screen's commands (§11): for each `KeyAction`, the closure that does it there now, `nil` where it does nothing. The
/// stream, an item's pager and a chat each keep one, which they give their commands as they are drawn, and a key or a command
/// of the menu bar reads it as it acts. One function answers both whether an action can be done, which enables its
/// command, and what doing it does, so that a key and its command do the same.
@MainActor
final class ScreenCommands {
    var command: @MainActor (_ action: KeyAction) -> (@MainActor () -> Void)? = { _ in nil }
    /// How the command running now was chosen: by a key, `keyboard`, or by a tap or a click in the palette, `screen`, which an
    /// answer records as its path, so that the time log does not count a click as the keyboard (§6.12; ruling on Task 39's
    /// pointer path). A command of the menu bar is `keyboard`'s: UIKit says nothing of what chose it, and an answer records
    /// `screen` only on a pointer's own evidence (the re-review of slice E). It is `keyboard` but while such a command runs.
    private(set) var chosenBy: AnswerPath = .keyboard

    /// `run`, chosen by `path`, which `chosenBy` says while it runs.
    fileprivate func run(_ run: @MainActor () -> Void, by path: AnswerPath) {
        chosenBy = path
        defer { chosenBy = .keyboard }
        run()
    }
}

/// A screen's commands as its keys and the menu bar take them (`takesKeys`): its `ScreenCommands`, which a key or a command
/// reads as it acts, and which of the menu bar's actions (`KeyCommands.actions`) they did something for as the screen was
/// last drawn, which enables the menu bar's commands. Two are equal while they are one screen's and enable the same
/// commands, so that the menu bar, which iPadOS builds again at each change of what it shows, changes only then: built again
/// at each drawing of a screen, it let a key's ⇧ or ⌘ go now and then.
struct KeyResponder: Equatable {
    private let commands: ScreenCommands
    private let enabled: [Bool]

    /// `commands`, given `command` as the screen's commands now.
    @MainActor
    init(_ commands: ScreenCommands, _ command: @escaping @MainActor (KeyAction) -> (@MainActor () -> Void)?) {
        commands.command = command
        self.commands = commands
        enabled = KeyCommands.actions.map { command($0) != nil }
    }

    /// What `action` does on the screen now, `nil` for nothing, chosen by `path`: a key's or the menu bar's, or a tap's or a
    /// click's in the palette (`ScreenCommands.chosenBy`).
    @MainActor
    func command(_ action: KeyAction, by path: AnswerPath = .keyboard) -> (@MainActor () -> Void)? {
        guard let run = commands.command(action) else { return nil }
        guard path != .keyboard else { return run }
        let commands = commands
        return { commands.run(run, by: path) }
    }

    /// Whether `action` did something on the screen as it was last drawn.
    func enables(_ action: KeyAction) -> Bool {
        KeyCommands.actions.firstIndex(of: action).map { enabled[$0] } ?? false
    }

    static func == (a: KeyResponder, b: KeyResponder) -> Bool {
        a.commands === b.commands && a.enabled == b.enabled
    }
}

/// The window's own commands (§11), whichever screen the keys are in: the palette, the key map, search, the sidebar's
/// entries, the inspector, Undo, and Escape on the sheet the keys opened. `screen` is the screen the keys are in, whose
/// commands the palette offers. RootView keeps one.
@MainActor
final class WindowCommands {
    var command: @MainActor (_ action: KeyAction, _ screen: KeyResponder?) -> (@MainActor () -> Void)? = { _, _ in nil }
}

/// The window's commands as the keys and the menu bar take them: its `WindowCommands`, read as a key or a command acts, and
/// which of the menu bar's actions they did something for as the window was last drawn; equal as `KeyResponder`s are.
struct WindowKeys: Equatable {
    private let commands: WindowCommands
    private let enabled: [Bool]

    /// `commands`, given `command` as the window's commands now.
    @MainActor
    init(
        _ commands: WindowCommands,
        _ command: @escaping @MainActor (KeyAction, KeyResponder?) -> (@MainActor () -> Void)?
    ) {
        commands.command = command
        self.commands = commands
        enabled = KeyCommands.actions.map { command($0, nil) != nil }
    }

    /// What `action` does for the window now, the keys being in `screen`, `nil` for nothing.
    @MainActor
    func command(_ action: KeyAction, _ screen: KeyResponder?) -> (@MainActor () -> Void)? {
        commands.command(action, screen)
    }

    /// Whether `action` did something for the window as it was last drawn.
    func enables(_ action: KeyAction) -> Bool {
        KeyCommands.actions.firstIndex(of: action).map { enabled[$0] } ?? false
    }

    static func == (a: WindowKeys, b: WindowKeys) -> Bool {
        a.commands === b.commands && a.enabled == b.enabled
    }
}

extension FocusedValues {
    /// The item screen or chat in front of its window's stack, on the iPhone or in the iPad's detail column, or in a chat's
    /// window: the screen the menu bar's commands act on while it shows.
    @Entry var itemKeys: KeyResponder?
    /// The stream, while nothing is pushed over it: the screen the menu bar's commands act on while no item screen or chat
    /// is in front.
    @Entry var streamKeys: KeyResponder?
    /// The window's own commands, those of the scene in front.
    @Entry var windowKeys: WindowKeys?
    /// The Send of the text sheet presented over the window, while one is and has text to send (`SheetSend`).
    @Entry var sheetSend: SheetSend?
}

/// A text sheet's Send, which ⌘Return is while the sheet is presented (§11). The menu bar's Send holds ⌘Return, and a key
/// the menu bar holds reaches no button of a sheet: on the Mac the sheet's own shortcut never fired, and ⌘Return sent
/// nothing from it (seen on hera under macOS 27.2). So the sheet hands its Send to the menu bar's command, which sends by
/// it while the sheet is up.
struct SheetSend: Equatable {
    private let token: UUID
    let send: @MainActor () -> Void

    @MainActor
    init(token: UUID, _ send: @escaping @MainActor () -> Void) {
        self.token = token
        self.send = send
    }

    static func == (a: SheetSend, b: SheetSend) -> Bool {
        a.token == b.token
    }
}

extension EnvironmentValues {
    /// The window's own commands, which a screen's keys reach for what is the window's to do.
    @Entry var windowKeys: WindowKeys?
    /// Who holds the keys in the window (`SplitColumns.keys`; §11), as `RootView` says it of the iPad's columns to the
    /// screens of the detail column: where the list beside them holds the keys, a session's detail, a steward's and a
    /// topic leave them to it, so that one screen holds them. On the iPhone's stack and in a window of its own it is
    /// a stack's, and the screen on top holds them.
    @Entry var columnKeys = SplitColumns.Keys.stack
}

/// The detail column beside a list of the content column, the stream or the Fleet, as the list's keys take it (§11):
/// who holds the keys in the columns (`SplitColumns.keys`), and the column's path, the window's, on which the list's C
/// and P push the chat and the pane of the session or the steward whose detail is on top there
/// (`FleetOpening.keyCommand`). The iPhone's lists and the Fleet in its own window have none.
struct DetailBeside {
    let keys: SplitColumns.Keys
    let path: Binding<[Destination]>
}

extension InboxApp {
    /// Z and ⌘Z (§6.6, §11): John's latest write undone through `undo()`, never the flow's own, while the strip offers its
    /// Undo; `nil` while it offers none. `undone` is told the strip's target and what became of the Undo once it is asked,
    /// as the strip's own Undo tells the item screen's pager, which goes back to the item.
    func undoCommand(
        then undone: (@MainActor (_ target: String, _ outcome: UndoOutcome) -> Void)? = nil
    ) -> (@MainActor () -> Void)? {
        guard let strip = flow?.strip, strip.undoable else { return nil }
        return {
            Task {
                let outcome = await self.undo()
                undone?(strip.target, outcome)
            }
        }
    }
}

// MARK: The keys of a screen

extension View {
    /// The keys of a screen (§11): the stream's, `context.listFocused`, or an item screen's or a chat's. Each key pressed is
    /// `KeyMap.action` in `context`, which `screen` does where it does anything there, else the window (`windowKeys`).
    /// `front` says that the screen is on top of its stack, and `active` that the keys act on it: it is in front, and on the
    /// iPad no item screen or chat shows beside it.
    ///
    /// The keys reach the screen in three ways. While it is active and none of its text fields is typing, it holds UIKit's
    /// first responder (`KeyCatcher`), which takes the presses that reach it, for in the iOS 26.4.1 Simulator SwiftUI's
    /// keyboard focus, which `onKeyPress` needs, was given neither to a screen of buttons nor to the screen of the iPad's
    /// detail column; the presses no responder took reach it through its window, as each does while UIKit's focus is on a
    /// control of the toolbar. While it is in front, the menu bar's commands act on it (`KeyCommands`). And `onKeyPress` takes
    /// the keys that a focused view in it lets go, as its composer does Escape and ⌘Z. A key acts as it goes down, and
    /// `onKeyPress` takes no repeat of it; while a sheet, a dialog or a menu is presented over the window, only Escape acts,
    /// for the window.
    func takesKeys(in context: KeyContext, front: Bool, active: Bool, screen: KeyResponder) -> some View {
        modifier(TakesKeys(context: context, front: front, active: active, screen: screen))
    }
}

/// `takesKeys(in:front:active:screen:)`.
private struct TakesKeys: ViewModifier {
    let context: KeyContext
    let front: Bool
    let active: Bool
    let screen: KeyResponder
    @Environment(\.windowKeys) private var window

    func body(content: Content) -> some View {
        content
            .background { KeyCatcher(active: active && !context.textFieldActive, command: command) }
            .focusedSceneValue(context.listFocused ? \.streamKeys : \.itemKeys, front ? screen : nil)
            .onKeyPress(phases: .down) { press in
                guard let key = press.keyMapKey, let run = command(for: key, press.keyMapModifiers, presenting: false) else {
                    return .ignored
                }
                run()
                return .handled
            }
    }

    /// What `key`, held with `modifiers`, does here, `nil` for nothing. While something is presented over the window, only
    /// Escape does anything, and only for the window.
    private func command(
        for key: String, _ modifiers: KeyModifiers, presenting: Bool
    ) -> (@MainActor () -> Void)? {
        guard let action = KeyMap.action(key: key, modifiers: modifiers, context: context) else { return nil }
        guard !presenting else { return action == .escape ? window?.command(action, screen) : nil }
        return screen.command(action) ?? window?.command(action, screen)
    }
}

/// A screen's hold on the keys (§11): a view that, while `active`, is its window's catcher, to which the window gives every
/// press no responder took (`UIWindow.pressesBegan`), and becomes the first responder, unless a text field or text view is
/// being typed in (`Typing`). It does what `command` says each key pressed does, by the key map's name for the key, given
/// whether a sheet, a dialog or a menu is presented over its window, and a press it does nothing with goes on along the
/// responder chain. It claims the window and the responder as it joins a window and at each update while it is active, as
/// after a sheet whose field typed has closed, and lets both go once it is not active or leaves the window.
private struct KeyCatcher: UIViewRepresentable {
    let active: Bool
    let command: @MainActor (_ key: String, _ modifiers: KeyModifiers, _ presenting: Bool) -> (@MainActor () -> Void)?

    func makeUIView(context: Context) -> CatcherView {
        CatcherView()
    }

    func updateUIView(_ view: CatcherView, context: Context) {
        view.command = command
        view.active = active
        view.claim()
    }

    final class CatcherView: UIView {
        var command: (@MainActor (String, KeyModifiers, Bool) -> (@MainActor () -> Void)?)?
        var active = false
        /// The presses taken, whose ends go no further either.
        private var taken: Set<UIPress> = []

        /// Each window's catcher, the one of the screen the keys act on there.
        private static let catchers = NSMapTable<UIWindow, CatcherView>.weakToWeakObjects()

        /// The catcher of the screen the keys act on in `window`, if any.
        static func catcher(in window: UIWindow) -> CatcherView? {
            catchers.object(forKey: window)
        }

        override init(frame: CGRect) {
            _ = Typing.watch
            super.init(frame: frame)
        }

        @available(*, unavailable)
        required init?(coder: NSCoder) {
            fatalError("init(coder:) is not used")
        }

        override var canBecomeFirstResponder: Bool {
            active
        }

        override func willMove(toWindow newWindow: UIWindow?) {
            super.willMove(toWindow: newWindow)
            if let window, newWindow !== window { letGo(of: window) }
        }

        override func didMoveToWindow() {
            super.didMoveToWindow()
            claim()
        }

        /// While active, becomes its window's catcher and the first responder, unless a text field or text view is being
        /// typed in (`Typing`) or something is presented over the window; once not active, lets both go.
        func claim() {
            guard let window else { return }
            guard active else {
                letGo(of: window)
                if isFirstResponder { resignFirstResponder() }
                return
            }
            CatcherView.catchers.setObject(self, forKey: window)
            // Under a sheet, a dialog or a menu presented over the window the responder is theirs: their own keys, as a
            // sheet's Escape and ⌘Return, act there, and the presses that reach the window still give Escape to the window
            // (ruling on Task 39's sheets).
            guard !isFirstResponder, !Typing.watch.isTyping(in: window),
                  window.rootViewController?.presentedViewController == nil
            else { return }
            becomeFirstResponder()
        }

        private func letGo(of window: UIWindow) {
            if CatcherView.catcher(in: window) === self { CatcherView.catchers.removeObject(forKey: window) }
        }

        /// Does what each of `presses` does here, and gives back those that do nothing.
        func take(_ presses: Set<UIPress>) -> Set<UIPress> {
            let presenting = window?.rootViewController?.presentedViewController != nil
            var left: Set<UIPress> = []
            for each in presses {
                if let key = each.key, let name = key.keyMapName,
                   let run = command?(name, key.keyMapModifiers, presenting) {
                    run()
                    taken.insert(each)
                } else {
                    left.insert(each)
                }
            }
            return left
        }

        /// The ends of `presses`, but those of the presses taken, which go no further.
        func ends(of presses: Set<UIPress>) -> Set<UIPress> {
            let left = presses.subtracting(taken)
            taken.subtract(presses)
            return left
        }

        override func pressesBegan(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
            // A press is presence, whatever it does (CC-16).
            KeyActivity.noted()
            let left = take(presses)
            if !left.isEmpty { super.pressesBegan(left, with: event) }
        }

        override func pressesEnded(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
            let left = ends(of: presses)
            if !left.isEmpty { super.pressesEnded(left, with: event) }
        }

        override func pressesCancelled(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
            let left = ends(of: presses)
            if !left.isEmpty { super.pressesCancelled(left, with: event) }
        }
    }
}

extension UIWindow {
    /// A press that no responder took reaches the window, as each does while UIKit's focus is on a control of the toolbar,
    /// whose responders are not the screen's: the catcher of the screen the keys act on here (`KeyCatcher`) does what it
    /// does there, and the presses it does nothing with go on to the application, whose menu bar's commands take theirs. In
    /// the iOS 26.4.1 Simulator that focus came now and then to the iPad's toolbar once an item showed in the detail column,
    /// with no key pressed to move it. While a text field or text view in the window is being typed in (`Typing`), the
    /// presses go on as they came: the keys are its, and the screen's own `onKeyPress` has those it lets go. UIKit
    /// implements the presses' methods on UIResponder alone, so that these override UIResponder's, as `motionEnded` does for
    /// the shake (`ShakeDetector`).
    override open func pressesBegan(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        // A press is presence, whatever it does, a field's typing included (CC-16).
        KeyActivity.noted()
        let catcher = Typing.watch.isTyping(in: self) ? nil : KeyCatcher.CatcherView.catcher(in: self)
        let left = catcher?.take(presses) ?? presses
        if !left.isEmpty { super.pressesBegan(left, with: event) }
    }

    override open func pressesEnded(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        let left = KeyCatcher.CatcherView.catcher(in: self)?.ends(of: presses) ?? presses
        if !left.isEmpty { super.pressesEnded(left, with: event) }
    }

    override open func pressesCancelled(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        let left = KeyCatcher.CatcherView.catcher(in: self)?.ends(of: presses) ?? presses
        if !left.isEmpty { super.pressesCancelled(left, with: event) }
    }
}

#if DEBUG
/// The overrides of `UIWindow` above, and `motionEnded` for the shake (`ShakeDetector`), stand on UIKit implementing these
/// methods on UIResponder alone, so that each overrides UIResponder's and calls it through `super`. Were a later UIKit to give
/// UIWindow its own, the override would shadow it, and nothing would say so: a Debug build checks at launch that UIWindow
/// holds one implementation of each, this app's (ruling on Task 39's presses override).
@MainActor
enum WindowOverrides {
    static func check() {
        let selectors = [
            #selector(UIResponder.pressesBegan(_:with:)), #selector(UIResponder.pressesEnded(_:with:)),
            #selector(UIResponder.pressesCancelled(_:with:)), #selector(UIResponder.motionEnded(_:with:)),
        ]
        var count: UInt32 = 0
        guard let methods = class_copyMethodList(UIWindow.self, &count) else { return }
        defer { free(methods) }
        let names = (0..<Int(count)).map { method_getName(methods[$0]) }
        for selector in selectors {
            let held = names.filter { $0 == selector }.count
            assert(held == 1, "UIWindow holds \(held) implementations of \(selector): UIKit now implements it on UIWindow")
        }
    }
}
#endif

/// Where a screen notes the window it is in (`WindowReader`), read as UIKit's notifications come, never drawn from.
@MainActor
final class WindowPlace {
    weak var window: UIWindow?
}

/// An empty view that notes in `place` the window it is in, as it joins and leaves one.
struct WindowReader: UIViewRepresentable {
    let place: WindowPlace

    func makeUIView(context: Context) -> Reader {
        let reader = Reader()
        reader.place = place
        reader.isUserInteractionEnabled = false
        return reader
    }

    func updateUIView(_ reader: Reader, context: Context) {
        reader.place = place
        place.window = reader.window
    }

    final class Reader: UIView {
        var place: WindowPlace?

        override func didMoveToWindow() {
            super.didMoveToWindow()
            place?.window = window
        }
    }
}

// MARK: A window of its own (§11)

/// Closes the window a view is in, a chat's of its own or the Fleet's (`rootOfWindow(_:)`). Outside such a window it
/// does nothing.
struct CloseWindowAction {
    fileprivate var close: (@MainActor () -> Void)?

    @MainActor
    func callAsFunction() {
        close?()
    }
}

extension EnvironmentValues {
    /// Closes the window of its own that the view is in (`CloseWindowAction`); nothing in the stream's window.
    @Entry var closeWindow = CloseWindowAction()
}

/// Which of the app's windows a view is the root of: the stream's, or one of its own, a chat's or the Fleet's.
enum WindowKind: String {
    case stream, own
}

extension View {
    /// Makes the view the root of a window of `kind`, set on what each of the app's window groups draws.
    ///
    /// A window of its own gets the action that closes it (`closeWindow`), which the views reach through the
    /// environment, so that their files stay SwiftUI's alone. Closing does three things. The window draws nothing more,
    /// at once, so that nothing of it is read or shown from then on. The system is asked to destroy the window's scene
    /// session (`UIApplication.requestSceneSessionDestruction`), so that the window goes and is not restored at the
    /// next launch. And SwiftUI is asked to dismiss the window. `dismissWindow` alone was seen to leave the window, in
    /// the iOS 26.4.1 Simulator, in one order of the app's launches, and the window then came back at every launch;
    /// and a scene whose destruction was asked stayed connected in the background, its views still there, for more
    /// than a minute (the ruling on the dashboard's UI baseline, U1).
    ///
    /// A closed window that is still there draws its screens again (`WindowClosing`): when the system refuses the
    /// destruction, and when its scene becomes active again, as for the same chat opened again while its scene
    /// lingers. It would else stay blank for good, with no Done.
    ///
    /// In a Debug build launched under a fixture, the root also tells `OneWindowAtAFixturesLaunch` that its window has
    /// come, and a window the system restored beside the launch's one draws nothing, whatever its scene then does, and
    /// is closed.
    func rootOfWindow(_ kind: WindowKind) -> some View {
        modifier(WindowRoot(kind: kind))
    }
}

/// `rootOfWindow(_:)`.
private struct WindowRoot: ViewModifier {
    let kind: WindowKind
    /// The window the root is in, whose scene's session a close destroys.
    @State private var place = WindowPlace()
    /// Whether the window has been closed and draws nothing, as Core decides it.
    @State private var closing = WindowClosing()
    @Environment(\.dismissWindow) private var dismissWindow
    @Environment(\.scenePhase) private var scenePhase

    func body(content: Content) -> some View {
        Group {
            if closing.drawsNothing {
                Color.clear
            } else {
                content
            }
        }
        .environment(\.closeWindow, kind == .own ? CloseWindowAction(close: { close() }) : CloseWindowAction())
        .background(WindowJoin(kind: kind, place: place, restoredBesideTheLaunchs: { close(discarding: true) }))
        .onChange(of: scenePhase) { _, phase in
            closing.scene(became: WindowPhase(phase))
        }
    }

    /// Closes the window: nothing more is drawn, and its scene's session is destroyed. `discarding`, the window is one
    /// a fixture's launch does not keep, which stays blank whatever comes; any other draws again if the system refuses
    /// the destruction, which its handler hears wherever the system calls it, and takes to the main actor.
    private func close(discarding: Bool = false) {
        if discarding {
            closing.discard()
        } else {
            closing.close()
        }
        if let session = place.window?.windowScene?.session {
            let closing = $closing
            UIApplication.shared.requestSceneSessionDestruction(session, options: nil) { @Sendable _ in
                Task { @MainActor in closing.wrappedValue.destructionRefused() }
            }
        }
        dismissWindow()
    }
}

/// An empty view that notes in `place` the window the root of a window of `kind` is in, as it joins and leaves one, and
/// that calls `restoredBesideTheLaunchs` when the window is one the system restored beside the one a fixture's launch
/// keeps (`OneWindowAtAFixturesLaunch`).
private struct WindowJoin: UIViewRepresentable {
    let kind: WindowKind
    let place: WindowPlace
    let restoredBesideTheLaunchs: @MainActor () -> Void

    func makeUIView(context: Context) -> Joined {
        let joined = Joined()
        joined.isUserInteractionEnabled = false
        return joined
    }

    func updateUIView(_ joined: Joined, context: Context) {
        joined.kind = kind
        joined.place = place
        joined.restoredBesideTheLaunchs = restoredBesideTheLaunchs
        joined.join()
    }

    final class Joined: UIView {
        var kind = WindowKind.stream
        var place: WindowPlace?
        var restoredBesideTheLaunchs: (@MainActor () -> Void)?
        /// The window last told of, so that each is told once.
        private weak var told: UIWindow?

        override func didMoveToWindow() {
            super.didMoveToWindow()
            join()
        }

        /// Notes the window, and tells the launch of a window it has not told of yet.
        func join() {
            guard let place else { return }
            place.window = window
            guard let window, window !== told, window.windowScene != nil else { return }
            told = window
            #if DEBUG
            if let session = window.windowScene?.session, OneWindowAtAFixturesLaunch.joined(kind, session) {
                restoredBesideTheLaunchs?()
            }
            #endif
        }
    }
}

#if DEBUG
/// A launch under a fixture (`-AIFixture`) begins with one window, the stream's (the ruling on the dashboard's UI
/// baseline, U1), so that a window of its own that one UI test left open, as when it failed before its Done, can never
/// fail the tests after it.
///
/// iPadOS keeps an app's scene sessions across its launches, and in the iOS 26.4.1 Simulator a launch restored the one
/// used last alone: after a test that left the Fleet's window open, every later launch began with that window, and
/// with no stream. So, as the launch's first window is drawn: when it is the stream's, every other session is
/// destroyed; when it is a window of its own, the system is asked for a new stream window first, the restored window
/// draws nothing and is closed, and the other sessions are destroyed once the stream's window has come. A session the
/// system no longer knows refuses its destruction, which changes nothing. Windows the app opens after that are left
/// alone.
@MainActor
enum OneWindowAtAFixturesLaunch {
    private enum Stage {
        case launching, waitingForTheStream, settled
    }

    private static var stage = Stage.launching
    /// The sessions found beside the stream's window at the launch, by their identifiers: a window of one of them that
    /// still comes draws nothing.
    private static var restored: Set<String> = []
    /// Where each step is noted: kinds and counts, never what a window holds.
    private static let log = Logger(subsystem: "com.newartisans.agentinbox", category: "windows")

    /// The root of a window of `kind` joined the window of the scene whose session is `session`. Returns whether the
    /// window is one the system restored beside the one the launch keeps, which then draws nothing and is closed.
    static func joined(_ kind: WindowKind, _ session: UISceneSession) -> Bool {
        guard UserDefaults.standard.string(forKey: "AIFixture") != nil else { return false }
        let application = UIApplication.shared
        switch (kind, stage) {
        case (_, .settled):
            return restored.contains(session.persistentIdentifier)
        case (.stream, _):
            stage = .settled
            let others = application.openSessions.filter { $0 !== session }
            restored = Set(others.map(\.persistentIdentifier))
            log.notice("a fixture's launch keeps the stream's window and destroys \(others.count) other sessions")
            for other in others {
                application.requestSceneSessionDestruction(other, options: nil, errorHandler: nil)
            }
            return false
        case (.own, .launching):
            stage = .waitingForTheStream
            log.notice("a fixture's launch restored a window of its own first, and asks for the stream's")
            application.requestSceneSessionActivation(nil, userActivity: nil, options: nil) { error in
                log.error("no stream window came: \(String(describing: error), privacy: .public)")
            }
            return true
        case (.own, .waitingForTheStream):
            return true
        }
    }
}
#endif

/// The text field or text view being typed in, whose keys are its own (§11), as UIKit's notifications tell of each that
/// begins and ends editing: UIKit does not make the first responder public, and an action sent to it goes, while UIKit's
/// focus is on a control, to that control instead. Its watch begins with the first catcher.
@MainActor
final class Typing: NSObject {
    static let watch = Typing()
    private weak var field: UIView?

    private override init() {
        super.init()
        let center = NotificationCenter.default
        for name in [UITextField.textDidBeginEditingNotification, UITextView.textDidBeginEditingNotification] {
            center.addObserver(self, selector: #selector(began(_:)), name: name, object: nil)
        }
        for name in [UITextField.textDidEndEditingNotification, UITextView.textDidEndEditingNotification] {
            center.addObserver(self, selector: #selector(ended(_:)), name: name, object: nil)
        }
    }

    @objc private func began(_ note: Notification) {
        field = note.object as? UIView
    }

    @objc private func ended(_ note: Notification) {
        if field === note.object as? UIView { field = nil }
    }

    /// Whether a text field or text view in `window` is being typed in, or, for `nil`, in any window.
    func isTyping(in window: UIWindow? = nil) -> Bool {
        guard let field, field.isFirstResponder else { return false }
        return window == nil || field.window === window
    }
}

// MARK: The keys' names

extension UIKey {
    /// The key as the key map names it (`KeyMap`): `return`, `space`, `escape`, `upArrow` and `downArrow` by name; else the
    /// characters it typed (`KeyNames`), and with ⌘ or ⌥ held the key itself, since ⌥ types another character.
    fileprivate var keyMapName: String? {
        switch keyCode {
        case .keyboardReturnOrEnter, .keypadEnter: return "return"
        case .keyboardSpacebar: return "space"
        case .keyboardEscape: return "escape"
        case .keyboardUpArrow: return "upArrow"
        case .keyboardDownArrow: return "downArrow"
        default: break
        }
        let typed = modifierFlags.contains(.command) || modifierFlags.contains(.alternate) || characters.isEmpty
            ? charactersIgnoringModifiers : characters
        return KeyNames.name(typed, shift: modifierFlags.contains(.shift))
    }

    /// The modifiers held, as the key map takes them.
    fileprivate var keyMapModifiers: KeyModifiers {
        KeyModifiers(modifierFlags)
    }
}

extension KeyModifiers {
    /// The modifiers UIKit's `flags` hold, as the key map takes them: ⇧, ⌘ and ⌥.
    fileprivate init(_ flags: UIKeyModifierFlags) {
        self = []
        if flags.contains(.shift) { insert(.shift) }
        if flags.contains(.command) { insert(.command) }
        if flags.contains(.alternate) { insert(.option) }
    }
}

extension KeyPress {
    /// The key as the key map names it, as `UIKey.keyMapName` names it.
    fileprivate var keyMapKey: String? {
        switch key {
        case .return: return "return"
        case .space: return "space"
        case .escape: return "escape"
        case .upArrow: return "upArrow"
        case .downArrow: return "downArrow"
        default: break
        }
        let typed = modifiers.contains(.command) || modifiers.contains(.option) || characters.isEmpty
            ? String(key.character) : characters
        return KeyNames.name(typed, shift: modifiers.contains(.shift))
    }

    /// The modifiers held, as the key map takes them: ⇧, ⌘ and ⌥.
    fileprivate var keyMapModifiers: KeyModifiers {
        var held: KeyModifiers = []
        if modifiers.contains(.shift) { held.insert(.shift) }
        if modifiers.contains(.command) { held.insert(.command) }
        if modifiers.contains(.option) { held.insert(.option) }
        return held
    }
}

/// The key map's name for the characters a key typed (`KeyMap`): one character, a letter in lower case whatever ⇧ or Caps
/// Lock made of it, a digit, `/` or `?` as typed; and `?` for ⇧/, which a keyboard reports either as `?` or as `/` with ⇧
/// held, as the Simulator's synthesized keys do. `nil` for anything else.
private enum KeyNames {
    static func name(_ typed: String, shift: Bool) -> String? {
        if typed == "/", shift { return "?" }
        return typed.count == 1 ? typed.lowercased() : nil
    }
}

// MARK: Paging the context (§11: Space, ⇧Space)

/// The turns of the page that Space and ⇧Space have asked of an item's screen, each counted, so that two alike are two.
struct PageTurn: Equatable {
    private(set) var count = 0
    private(set) var up = false

    mutating func turn(up: Bool) {
        count += 1
        self.up = up
    }
}

extension View {
    /// Pages the scroll view this is set on down, or up, by the height it shows less a line, at each turn `turn` counts,
    /// stopping at the ends of its content.
    func pagedByKeys(_ turn: PageTurn) -> some View {
        modifier(KeyPaging(turn: turn))
    }
}

/// `pagedByKeys(_:)`.
private struct KeyPaging: ViewModifier {
    let turn: PageTurn
    @State private var position = ScrollPosition()
    @State private var page = PageGeometry()

    func body(content: Content) -> some View {
        content
            .scrollPosition($position)
            .onScrollGeometryChange(for: PageGeometry.self) { geometry in
                PageGeometry(geometry)
            } action: { _, geometry in
                page = geometry
            }
            .onChange(of: turn) { _, turn in
                withAnimation(Theme.advance) { position.scrollTo(y: page.top(afterTurningUp: turn.up)) }
            }
    }
}

/// Where a scroll view stands, as a page turn takes it: the top of what shows, in the content's own coordinates, the height
/// that shows between the scroll view's insets, and the content's height. `ScrollGeometry`'s container is that height
/// already, the scroll view's frame less the navigation bar's inset and the pinned panel's, and its bounds share it; only
/// its visible rect is the whole frame. In the iOS 26.4.1 Simulator on the iPad at AX3, a probe read a container of
/// 355.5 pt under insets of 86 and 934.5 pt, a visible rect of 1376 pt, the frame; taking the insets off the container
/// again made each page 44 pt (review 1 of Task 39, measured by `testSpaceAndShiftSpacePageTheText`).
private struct PageGeometry: Equatable {
    var top: CGFloat = 0
    var shown: CGFloat = 0
    var height: CGFloat = 0

    /// What is kept on screen from one page to the next.
    private static let overlap: CGFloat = 44

    init() {}

    init(_ geometry: ScrollGeometry) {
        top = geometry.contentOffset.y + geometry.contentInsets.top
        shown = geometry.containerSize.height
        height = geometry.contentSize.height
    }

    /// The top of the next page, or of the page before, within the content.
    func top(afterTurningUp up: Bool) -> CGFloat {
        let step = max(shown - Self.overlap, Self.overlap)
        let last = max(height - shown, 0)
        return min(max(up ? top - step : top + step, 0), last)
    }
}

// MARK: The menu bar (§11)

/// Every action of the key map in the menu bar, which iPadOS shows when it is revealed (§11, r2 F8): Go holds the moves and
/// the window's screens, Item what is done to the item shown. Each command acts on the screen in front, an item screen or
/// a chat, else the stream (`itemKeys`, `streamKeys`), or on the window (`WindowKeys`), and is enabled only where its action
/// does something; while a sheet, a dialog or a menu is presented over the window, only Escape acts.
///
/// The commands carry the key map's letters, digits, `?`, Space and ⇧Space, and its ⌘ keys but ⌘Z, which stays a text
/// field's undo; a text field being typed in keeps what it types. A key reaches a command only when no responder has taken
/// it, and the catcher of the screen the keys act on takes those its screen does something with, as the first responder or
/// through its window (`KeyCatcher`), so that a key acts once. The other keys are the screens' alone (`takesKeys`), since a
/// command has one: the arrows, J's and K's other keys; `/`, ⌘F's; and Return and Escape, which XCTest could not deliver to
/// try them as commands.
struct KeyCommands: Commands {
    @FocusedValue(\.itemKeys) private var item
    @FocusedValue(\.streamKeys) private var stream
    @FocusedValue(\.windowKeys) private var window
    @FocusedValue(\.sheetSend) private var sheetSend

    var body: some Commands {
        CommandMenu(Text(verbatim: Lines.goMenu)) {
            command(.showInbox, "1")
            command(.showRead, "2")
            command(.showFleet, "3")
            Divider()
            command(.next, "j", [])
            command(.previous, "k", [])
            command(.open, "o", [])
            command(.escape)
            Divider()
            command(.search, "f")
            command(.palette, "k")
            command(.inspector, "i", [.command, .option])
            command(.keyMap, "?", [])
        }
        CommandMenu(Text(verbatim: Lines.itemMenu)) {
            Menu {
                ForEach(0..<9, id: \.self) { index in
                    command(.choose(index: index), KeyEquivalent(Character(String(index + 1))), [])
                }
            } label: {
                Text(verbatim: Lines.chooseOption)
            }
            command(.yes, "y", [])
            command(.no, "n", [])
            command(.confirm)
            Divider()
            command(.reply, "r", [])
            command(.chat, "c", [])
            command(.pane, "p", [])
            command(.markReadOrDone, "e", [])
            Divider()
            command(.pageDown, .space, [])
            command(.pageUp, .space, .shift)
            Divider()
            command(.undo, "z", [])
            command(.send, .return)
            command(.sendAndNext, .return, [.command, .shift])
        }
    }

    /// The command of `action`, with the key `key` held with `modifiers` when it has one, enabled while the screen in front
    /// or the window did something with it as each was last drawn. The focused values are read in `body` alone; what they
    /// hold is read as the command acts, which then does what the screen or the window does at that moment, unless
    /// something is presented over the window and the action is not Escape, or its key is a bare one and a text field or
    /// text view is being typed in (`Typing`), whose key it is. A bare key takes no automatic repeat. An answer a command
    /// gives records `keyboard`, however it was chosen: UIKit tells no pointer behind a command of the menu bar, and a
    /// press whose key the menu matched may reach no window before the command runs, so the device records `screen` only
    /// on a pointer's own evidence, the palette's tap (the re-review of slice E).
    private func command(_ action: KeyAction, _ key: KeyEquivalent? = nil, _ modifiers: EventModifiers = .command)
        -> some View
    {
        let screen = item ?? stream, window = window, bare = key != nil && modifiers.isSubset(of: .shift)
        // While a text sheet is up with text to send, Send is the sheet's (`SheetSend`).
        let sheetSend = action == .send ? sheetSend : nil
        return Button {
            // A command is a key press, whether or not the screen takes it: presence (CC-16).
            KeyActivity.noted()
            if let sheetSend, KeyCommands.presenting { return sheetSend.send() }
            guard action == .escape || !KeyCommands.presenting, !(bare && Typing.watch.isTyping()) else { return }
            (screen?.command(action) ?? window?.command(action, screen))?()
        } label: {
            Text(verbatim: KeyCommands.title(of: action))
        }
        .keyboardShortcut(key.map { KeyboardShortcut($0, modifiers: modifiers) })
        // A bare key held down acts once: a held digit must not answer each item the pass brings (ruling on Task 39's
        // repeats).
        .buttonRepeatBehavior(bare ? .disabled : .automatic)
        .disabled(sheetSend == nil && !(screen?.enables(action) ?? false) && !(window?.enables(action) ?? false))
    }

    /// Whether a sheet, a dialog or a menu is presented over the key window of the scene in front, as `KeyCatcher` asks of
    /// its own window.
    @MainActor
    private static var presenting: Bool {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let window = scenes.first { $0.activationState == .foregroundActive && $0.keyWindow != nil }?.keyWindow
        return window?.rootViewController?.presentedViewController != nil
    }

    /// What the menu bar and the palette call `action`.
    nonisolated static func title(of action: KeyAction) -> String {
        switch action {
        case .next: Lines.nextItem
        case .previous: Lines.previousItem
        case .open: RowAction.open.accessibilityName
        case .choose(let index): Lines.option(index + 1)
        case .yes: Lines.yes
        case .no: Lines.no
        case .confirm: Lines.confirm
        case .reply: Lines.reply
        case .chat: RowAction.chat.accessibilityName
        case .pane: Lines.pane
        case .markReadOrDone: Lines.markReadOrDone
        case .pageDown: Lines.pageDown
        case .pageUp: Lines.pageUp
        case .undo: Lines.undo
        case .send: Lines.send
        case .sendAndNext: Lines.sendAndNext
        case .palette: Lines.commandPalette
        case .search: Lines.search
        case .showInbox: Lines.inboxTitle(unread: nil, unreachable: [:])
        case .showRead: Lines.read
        case .showFleet: Lines.fleet
        case .inspector: Lines.inspector
        case .escape: Lines.back
        case .keyMap: Lines.keyMap
        }
    }

    /// Every action of the menu bar, in its order. The palette lists those of them that can be done, but its own.
    nonisolated static let actions: [KeyAction] = [
        .showInbox, .showRead, .showFleet, .next, .previous, .open, .escape, .search, .palette, .inspector, .keyMap,
    ] + (0..<9).map { KeyAction.choose(index: $0) } + [
        .yes, .no, .confirm, .reply, .chat, .pane, .markReadOrDone, .pageDown, .pageUp, .undo, .send, .sendAndNext,
    ]
}

