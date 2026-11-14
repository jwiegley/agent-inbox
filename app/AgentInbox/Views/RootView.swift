import AgentInboxCore
import SwiftUI
import UIKit

/// Where the stream leads (§5, §5.3, §5.4, §6.9, §7.8, §10.1, §10.5, §10.6, §12.1, §14.3): an item's screen, a chat's, the
/// read history, the health view, the Fleet, the settings, a session's pane, a review, a session's detail, a steward's and
/// a topic's screen. An item opens the item screen's pager and a chat its screen; the history is its screen, which
/// `search` opens with its search field in use (⌕); the pane opens from an item's row, its screen, a chat and a session's
/// detail, the router's and the builds' reviews from the health view, and a session's detail, named by the session's id,
/// or a steward's, named by the steward's name, from the header of an item it asks (§10.7), over that item's screen, and
/// from its row in the Fleet, as a topic's screen, named by its channel without the `+`, opens from its row there.
enum Destination: Hashable {
    case item(String), chat(String), history, search, health, fleet, settings
    case pane(PaneSession), review(ReviewModel.Kind), session(String), steward(String), topic(String)

    /// Where `item` opens: a chat's screen for a chat, a `page:` chat among them (§7.1), else the item screen, which shows an
    /// item of a kind this build does not know as needing the pane.
    static func of(_ item: Item) -> Destination {
        item.kind == .chat ? .chat(item.id) : .item(item.id)
    }
}

/// The app's window: pairing while the app's route is pairing (§13.3); else, on the iPhone, the stream (§5) at the root of a
/// navigation stack over `Destination`, and on the iPad the three columns (§11). A link the app follows to an item opens its
/// screen, or its chat's, over the stream, and one to the stream goes back to it (C7.1), each time one comes
/// (`InboxApp.routeRequests`): also when the route already names it, as for a second link to an item John went back from, or
/// the stream's while he is in an item he opened from its row. A pairing link that comes while the device keeps a pairing
/// asks `Lines.confirmReplacePairing` over whatever is shown, and only Replace goes on with it (`InboxApp.pairingLinkToConfirm`;
/// ruling on Task 31's links, Task 35b).
///
/// The iPad's columns are a `NavigationSplitView`: the sidebar (`SidebarView`); the content column, the screen of the entry
/// picked there, the stream, the history or the Fleet; and the detail column, what they open: an item's pager, a chat, a
/// session's pane or its detail, a steward's detail, a topic, the health view, the settings or a review, with what those
/// open pushed over it. `path` is the
/// iPhone's stack and the iPad's detail column alike, whose first destination is the column's screen, so that the screens there
/// go on as they do on the iPhone. The column's stack is bound to the destination pushed over that screen alone, and each
/// screen pushed there presents the next of `path` itself (`PushedScreen`), since the stack reads `path` only while the
/// column's own screen is the one on top. A screen of the content column takes as its path itself alone
/// (`columnPath(_:)`), as its column always shows it; what it opens over itself goes to the sidebar's entry for it, as the
/// history, a search and the Fleet do, or to the detail column, in place of what it showed (`show(_:)`), a row opened
/// from the stream a new pass each time. The stream's selection follows the item or chat the detail shows (`shown`), which
/// the pager tells as it moves
/// (§5.7), so that an answer moves the selection to the next item with the detail. The Fleet's follows the session, the
/// steward or the topic the detail shows. One screen holds the keys (`columnKeys`): an item or a chat on top of the
/// detail column, else the stream or the Fleet beside it. The
/// inspector, beside the detail column, shows the selected item's status line, its session's word and last response,
/// and its pane (`InspectorView`). In a narrow window, in Slide Over or a small Stage
/// Manager window, or a Mac window narrower than the columns need (`SplitColumns`), the columns collapse into one stack with
/// the stream in front (`preferredCompactColumn`), and what it
/// opens comes in over it; Back from it is the phone's Back, which leaves the detail empty (`emptyTheDetailBehind()`), and
/// an empty detail never stays in front (`giveAnEmptyFrontBack()`).
///
/// While the scene is not active, as when the app switcher takes its snapshot, the scene is covered whole, so that no
/// Positron text shows there: the screens drop the text they hold only at `.background`, after the snapshot (C1.6,
/// §13.13; ruling on Task 32's cover, Task 35b). On a Mac the cover lies over it only in the background and while the screen
/// is locked, and another app in front leaves it in sight (`FrontRule`, §9.4, §11). The cover is a window of its own
/// (`SceneCover`), above the window and every sheet, dialog and menu presented in it, such as the sheet of every option, a
/// steward's reply and the context from AX3 up, which a cover drawn in the window would lie under (review 1 of Task 35b).
struct RootView: View {
    let app: InboxApp
    /// The iPhone's stack over the stream, and the iPad's detail column: its first destination the column's screen, the rest
    /// pushed over it.
    @State private var path: [Destination] = []
    /// The iPad's sidebar entry, whose screen the content column shows.
    @State private var section: SidebarSection = .inbox
    /// Whether the history the content column shows opens with its search field in use, as ⌕ opens it (§5.4).
    @State private var searching = false
    /// The item the pager in the iPad's detail column shows, as it last told.
    @State private var pagerShows: String?
    /// Counts the rows the stream opened in the detail column: each is the column's screen anew, the pager a new pass (§5.7).
    @State private var opened = 0
    @State private var columns: NavigationSplitViewVisibility = .all
    @State private var compactColumn: NavigationSplitViewColumn = .content
    @State private var inspecting = false
    /// The sheet a key opened over the window: the key map or the palette.
    @State private var keySheet: KeySheet?
    /// The window's commands, which the keys and the menu bar read as they act.
    @State private var windowCommands = WindowCommands()
    @Environment(\.scenePhase) private var scenePhase
    /// The window's width class: compact in a narrow window, where the iPad's columns collapse into one stack.
    @Environment(\.horizontalSizeClass) private var sizeClass

    var body: some View {
        Group {
            if app.route == .pairing, let flow = app.pairingFlow {
                PairingView(app: app, flow: flow)
            } else if UIDevice.current.userInterfaceIdiom == .pad {
                split
            } else {
                stack
            }
        }
        .environment(\.windowKeys, windowKeys)
        .focusedSceneValue(\.windowKeys, windowKeys)
        .sheet(item: $keySheet) { sheet in
            KeySheetContent(sheet: sheet, app: app, windowCommand: { windowCommand($0, from: $1) }, open: show)
        }
        .onChange(of: app.routeRequests) { follow(app.route) }
        .background(SceneCover(covered: FrontRule.covered(phase: scenePhase)))
        #if targetEnvironment(macCatalyst)
        .background(WindowSizeLimits(minimum: WindowSizeLimits.stream))
        #endif
        .confirmationDialog(
            Text(verbatim: Lines.confirmReplacePairing), isPresented: replacingPairing, titleVisibility: .visible,
            presenting: app.pairingLinkToConfirm
        ) { link in
            Button(role: .destructive) {
                Task { await app.answerPairingLink(link, replace: true) }
            } label: {
                Text(verbatim: Lines.replace)
            }
            Button(role: .cancel) {
                Task { await app.answerPairingLink(link, replace: false) }
            } label: {
                Text(verbatim: Lines.cancel)
            }
        } message: { _ in
            // A link whose pin is not the kept pairing's says so, with the gateway and listeners it names (F7).
            if let warning = app.pairingLinkWarning {
                Text(verbatim: warning)
            }
        }
    }

    /// The iPhone's stack: the stream at its root, and what it opens over it.
    private var stack: some View {
        NavigationStack(path: $path) {
            StreamView(app: app, path: $path, shown: nil)
                .navigationDestination(for: Destination.self) { destination in
                    DestinationScreen(app: app, destination: destination, path: $path)
                }
        }
    }

    // MARK: The iPad's columns (§11)

    /// The sidebar, the content column and the detail column, side by side even in portrait, with the inspector beside them.
    private var split: some View {
        NavigationSplitView(columnVisibility: $columns, preferredCompactColumn: $compactColumn) {
            SidebarView(app: app, section: sidebarSection)
                .navigationSplitViewColumnWidth(min: SplitColumns.sidebar, ideal: 200, max: 320)
        } content: {
            // Wide enough for the stream's title and its three buttons beside it, which a narrower column puts in an overflow
            // menu.
            content
                .environment(\.stripShownBeside, detailDrawsStrip)
                .navigationSplitViewColumnWidth(min: SplitColumns.content, ideal: 380, max: 560)
        } detail: {
            NavigationStack(path: $path.firstPushed) {
                Group {
                    if let screen = path.first {
                        DestinationScreen(app: app, destination: screen, path: $path) { pagerShows = $0 }
                            .id(DetailScreenID(destination: screen, opened: opened))
                            .toolbar { inspectorToggle }
                            // A chat opened beside the Fleet or the history goes back to them at Done for now or
                            // Next, as the iPhone's goes back to the screen under it; only one beside the stream goes on
                            // to the pass's next item (ruling on Task 38's conductor chat).
                            .environment(\.chatGoesOnToThePass, section == .inbox)
                    }
                }
                .navigationDestination(for: Destination.self) { destination in
                    PushedScreen(app: app, destination: destination, depth: 1, path: $path)
                }
            }
            // Beside the stream and the Fleet, a session's detail, a steward's and a topic leave the keys to the list
            // (§11).
            .environment(\.columnKeys, columnKeys)
            .inspector(isPresented: $inspecting) {
                // Made only while it shows, so that its pane reads nothing, and puts no Copy in the bar, while it is hidden.
                if inspecting {
                    InspectorView(app: app, itemId: shown, detailPane: detailPane)
                }
            }
        }
        .navigationSplitViewStyle(.balanced)
        .onChange(of: path.first) { _, screen in
            if case .item(let id)? = screen { pagerShows = id }
            // A detail left empty in front, as Review leaves it, gives a narrow window's stack back to the stream.
            giveAnEmptyFrontBack()
        }
        .onChange(of: compactColumn) {
            emptyTheDetailBehind()
            // So does a detail that comes in front empty, as when Back's pop is put back after the detail was emptied.
            giveAnEmptyFrontBack()
        }
        // iPadOS flips a regular window to compact and back for the app switcher's snapshot as the app leaves the front: only
        // a change while the scene is active is a window that narrowed (ruling on Task 38's size-class flip).
        .onChange(of: sizeClass) {
            if scenePhase == .active { emptyTheDetailBehind() }
        }
    }

    /// In a narrow window the columns are the phone's stack (§11), and the detail column keeps a screen only while it is in
    /// front. Back from the detail's screen, to the stream or past it to the sidebar, moves the column in front and pops
    /// nothing of the detail's stack, since that screen is the column's own; it empties the detail, as the phone's Back pops its
    /// stack, and so does a window that narrows with another column in front. The stream then draws the strip and its Undo
    /// again, and selects no row (`detailDrawsStrip`, `shown`), and the pager or chat that showed there goes, as on the phone.
    private func emptyTheDetailBehind() {
        guard sizeClass == .compact, compactColumn != .detail, !path.isEmpty else { return }
        path = []
    }

    /// A narrow window's stack never rests on an empty detail column, which shows a Back button and nothing else: with the
    /// detail in front and no screen in it, the stream comes in front (`SplitColumns.frontGoesBackToTheStream`). Asked as
    /// the detail's screen changes and as the column in front does, since `emptyTheDetailBehind()` empties the detail while
    /// Back's pop still runs, and the split view has been seen to settle on the detail again after it.
    private func giveAnEmptyFrontBack() {
        guard SplitColumns.frontGoesBackToTheStream(detailInFront: compactColumn == .detail, detailEmpty: path.isEmpty)
        else { return }
        compactColumn = .content
    }

    /// The content column: the screen of the sidebar's entry.
    @ViewBuilder
    private var content: some View {
        switch section {
        case .inbox:
            StreamView(app: app, path: columnPath(nil), shown: shown, beside: DetailBeside(keys: columnKeys, path: $path))
        case .read:
            HistoryView(app: app, path: columnPath(searching ? .search : .history), searching: searching)
        case .fleet(let part):
            FleetView(
                app: app, path: columnPath(.fleet), part: part, shown: path.first, columns: true,
                beside: DetailBeside(keys: columnKeys, path: $path))
        }
    }

    /// The path a screen of the content column takes, `screen` alone, as its column always shows it; `nil` for the stream,
    /// the root of the iPhone's stack. Each destination the screen puts over itself shows where the iPad shows it
    /// (`show(_:)`), and the path stays the screen alone.
    private func columnPath(_ screen: Destination?) -> Binding<[Destination]> {
        let alone = screen.map { [$0] } ?? []
        return Binding(
            get: { alone },
            set: { opened in
                guard opened.count > alone.count, let destination = opened.last else { return }
                show(destination)
            })
    }

    /// Shows what a screen of the content column opened over itself: the history, its search or the Fleet in that
    /// column, as their sidebar entries show them, the Fleet at its top; anything else, a session's or a steward's detail
    /// and a topic among it, in the detail column, in place of what it showed, as a new screen, though it named the same,
    /// so that a row opened again begins a new pass (§5.7).
    private func show(_ destination: Destination) {
        switch destination {
        case .history, .search:
            searching = destination == .search
            section = .read
        case .fleet:
            searching = false
            section = .fleet(.needsYou)
        case .item, .chat, .pane, .health, .settings, .review, .session, .steward, .topic:
            path = [destination]
            opened += 1
            compactColumn = .detail
        }
    }

    /// The sidebar's selection: a pick there shows its entry's screen, the history without its search field in use, in front
    /// of a narrow window's stack.
    private var sidebarSection: Binding<SidebarSection?> {
        Binding(
            get: { section },
            set: { picked in
                guard let picked else { return }
                searching = false
                section = picked
                compactColumn = .content
            })
    }

    /// The item or chat the detail column shows, whose row is the stream's selection: the item the pager shows, or the chat;
    /// `nil` for any other screen there, and while the column is empty, as a narrow window's is behind the stream.
    private var shown: String? {
        switch path.first {
        case .item?: pagerShows
        case .chat(let id)?: id
        default: nil
        }
    }

    /// The pane the detail column shows on top, pushed over its item, if any, whose session the inspector then does not read
    /// a second time (M16).
    private var detailPane: PaneSession? {
        guard case .pane(let session)? = path.last else { return nil }
        return session
    }

    /// Who holds the keys in the columns (`SplitColumns.keys`; §11), by the screen on top of the detail column beside
    /// the content column's: an item or a chat on top holds them itself; under any other screen the stream or the
    /// Fleet beside it does, and its C and P go to the session or the steward whose detail is on top; in a narrow
    /// window the screen in front holds them. The stream and the Fleet are told, and so are the screens of the detail
    /// column, so that one screen holds the keys.
    private var columnKeys: SplitColumns.Keys {
        let list: SplitColumns.ListScreen = switch section {
        case .inbox: .stream
        case .read: .history
        case .fleet: .fleet
        }
        let top: SplitColumns.DetailTop = switch path.last {
        case nil: .none
        case .item?: .item
        case .chat?: .chat
        case .session(let id)?: .session(id)
        case .steward(let name)?: .steward(name)
        case .topic?: .topic
        default: .other
        }
        return SplitColumns.keys(list: list, top: top, compact: sizeClass == .compact)
    }

    /// Whether the screen on top of the detail column draws the strip, an item's pager, a chat, a session's detail or a
    /// steward's, which the content column's screen then leaves to it (`StripView`). A narrow window's detail holds no
    /// screen behind the stream, which then draws its own (`emptyTheDetailBehind()`).
    private var detailDrawsStrip: Bool {
        switch path.last {
        case .item?, .chat?, .session?, .steward?: true
        default: false
        }
    }

    /// The detail column's control that shows and hides the inspector.
    @ToolbarContentBuilder
    private var inspectorToggle: some ToolbarContent {
        ToolbarItem(placement: .topBarTrailing) {
            Button {
                inspecting.toggle()
            } label: {
                Label { Text(verbatim: Lines.inspector) } icon: { Image(systemName: "sidebar.trailing") }
            }
            .accessibilityIdentifier("inspector-button")
        }
    }

    // MARK: The keys (§11)

    /// The window's own commands, which the screens' keys and the menu bar reach.
    private var windowKeys: WindowKeys {
        WindowKeys(windowCommands) { action, screen in windowCommand(action, from: screen) }
    }

    /// What the window does of the key map's actions, `nil` for what it does not do, and for everything while it pairs: ⌘K
    /// opens the palette, on the commands of `screen`, the screen the keys were in, and the window's; `?` the key map, and
    /// Escape closes either; `/` and ⌘F the history's search; ⌘1, ⌘2 and ⌘3 the stream, the read history and the Fleet,
    /// as the sidebar's entries show them; ⌥⌘I the iPad's inspector; and Z or ⌘Z undo John's latest write.
    private func windowCommand(_ action: KeyAction, from screen: KeyResponder?) -> (@MainActor () -> Void)? {
        guard app.route != .pairing else { return nil }
        switch action {
        case .palette: return { keySheet = .palette(screen) }
        case .keyMap: return { keySheet = .keyMap }
        case .escape:
            guard keySheet != nil else { return nil }
            return { keySheet = nil }
        case .search: return { go(to: .search) }
        case .showInbox: return { go(to: nil) }
        case .showRead: return { go(to: .history) }
        case .showFleet: return { go(to: .fleet) }
        case .inspector:
            guard UIDevice.current.userInterfaceIdiom == .pad else { return nil }
            return { inspecting.toggle() }
        case .undo: return app.undoCommand()
        default: return nil
        }
    }

    /// Shows the stream, `nil`, the history, its search or the Fleet: on the iPad in the content column, as the
    /// sidebar's entries show them, the Fleet at its top, beside what the detail shows; on the iPhone at the root of its
    /// stack, the Fleet alone over the stream, and the search over the screen shown, as ⌕ opens it.
    private func go(to screen: Destination?) {
        guard UIDevice.current.userInterfaceIdiom != .pad else {
            searching = screen == .search
            section = switch screen {
            case .history?, .search?: .read
            case .fleet?: .fleet(.needsYou)
            default: .inbox
            }
            compactColumn = .content
            return
        }
        switch screen {
        case .search?:
            if path.last != .search { path.append(.search) }
        default:
            path = screen.map { [$0] } ?? []
        }
    }

    // MARK: Links and pairing

    /// Whether a pairing link waits for John's answer; the dialog's closing without one, as by a tap outside it, is Cancel.
    private var replacingPairing: Binding<Bool> {
        Binding(
            get: { app.pairingLinkToConfirm != nil },
            set: { shown in
                guard !shown, let link = app.pairingLinkToConfirm else { return }
                Task { await app.answerPairingLink(link, replace: false) }
            })
    }

    /// Shows what `route` names: the stream alone, or the item or chat over it, which on the iPad is the stream beside it.
    /// Pairing is the window's other branch.
    private func follow(_ route: Route) {
        switch route {
        case .stream:
            path = []
            section = .inbox
            compactColumn = .content
        case .item(let id):
            path = [app.items(ids: [id]).first.map(Destination.of) ?? .item(id)]
            section = .inbox
            compactColumn = .detail
        case .chat(let id):
            path = [.chat(id)]
            section = .inbox
            compactColumn = .detail
        case .pairing:
            break
        }
    }
}

extension [Destination] {
    /// What the iPad's detail column's stack is bound to of the window's path: the destination pushed over the column's own
    /// screen, alone (`SplitColumns.firstPushed(of:)`). The stack sets it as it pushes and pops there, which keeps the
    /// column's screen, and what lies further up while the stack sets what it already has
    /// (`SplitColumns.path(_:settingFirstPushed:)`).
    fileprivate var firstPushed: [Destination] {
        get { SplitColumns.firstPushed(of: self) }
        set { self = SplitColumns.path(self, settingFirstPushed: newValue) }
    }
}

/// A screen pushed in the iPad's detail column, `destination`, `depth` screens over the column's own, which presents the
/// destination after it in `path`, if any, over itself, as such a screen itself (`SplitColumns.next(after:at:in:)`).
///
/// In that column the stack follows a change of the path it is bound to only while the column's own screen is the one on
/// top: under a pushed screen that screen is out of the window and reads nothing (iOS 26.4.1 Simulator), so that a
/// destination a pushed screen appended to the path, as a session's detail its pane or its chat, was never shown, and a
/// write that took one off left its screen where it was (the dialog plan's S2, which a chat pops itself for). So the stack
/// is bound to the first pushed destination alone (`firstPushed`), and each pushed screen, which is in the window while it
/// is on top, presents the next. Back from that one, the system's or the screen's own `dismiss`, cuts `path` after this
/// screen (`SplitColumns.path(_:cutAfter:at:)`).
private struct PushedScreen: View {
    let app: InboxApp
    let destination: Destination
    let depth: Int
    @Binding var path: [Destination]

    var body: some View {
        DestinationScreen(app: app, destination: destination, path: $path)
            .navigationDestination(item: next) { next in
                PushedScreen(app: app, destination: next, depth: depth + 1, path: $path)
            }
    }

    /// The destination this screen presents over itself, the one after its own in `path`. The system sets it to `nil` once
    /// the screen presented has gone, which cuts `path` after this screen.
    private var next: Binding<Destination?> {
        Binding(
            get: { SplitColumns.next(after: destination, at: depth, in: path) },
            set: { next in
                guard next == nil else { return }
                let cut = SplitColumns.path(path, cutAfter: destination, at: depth)
                if cut != path { path = cut }
            })
    }
}

/// What a key opens over the window (§11): the key map, or the palette with the commands of the screen the keys were in.
enum KeySheet: Identifiable {
    case keyMap
    case palette(KeyResponder?)

    var id: String {
        switch self {
        case .keyMap: "key-map"
        case .palette: "palette"
        }
    }
}

/// The sheet a key opened over a window, the stream's or a window of its own (`windowOfItsOwn`): the key map, or the
/// palette on the commands of the screen the keys were in, then the window's (`windowCommand`), whose items and chats open
/// where the window shows them (`open`).
struct KeySheetContent: View {
    let sheet: KeySheet
    let app: InboxApp
    let windowCommand: @MainActor (KeyAction, KeyResponder?) -> (@MainActor () -> Void)?
    let open: @MainActor (Destination) -> Void

    var body: some View {
        switch sheet {
        case .keyMap:
            KeyMapView()
        case .palette(let screen):
            CommandPaletteView(app: app, commands: { screen?.command($0, by: $1) ?? windowCommand($0, nil) }, open: open)
        }
    }
}

/// The identity of the iPad's detail column's screen: its destination, and how many rows the stream had opened there when it
/// showed, so that another item or chat, as a link names one, and a row opened again are each a screen of their own, the
/// pager a new pass (§5.7). A link to the item the pager opened on keeps it, which shows that item (C7.1).
private struct DetailScreenID: Hashable {
    let destination: Destination
    let opened: Int
}

/// The screen of a destination, where the window shows it: on the iPhone's stack, in the iPad's detail column, and in a
/// chat's window, or the Fleet's, of its own.
struct DestinationScreen: View {
    let app: InboxApp
    let destination: Destination
    @Binding var path: [Destination]
    /// Told each item an item's pager shows, as it comes (`ItemPagerView.showing`).
    var showing: @MainActor (_ id: String?) -> Void = { _ in }

    var body: some View {
        switch destination {
        case .item(let id):
            ItemPagerView(app: app, first: id, path: $path, showing: showing)
        case .chat(let id):
            ChatView(app: app, chatId: id, path: $path)
        case .history:
            HistoryView(app: app, path: $path, searching: false)
        case .search:
            HistoryView(app: app, path: $path, searching: true)
        case .health:
            HealthView(app: app, path: $path)
        case .fleet:
            FleetView(app: app, path: $path)
        case .settings:
            SettingsView(app: app)
        case .pane(let session):
            PaneView(app: app, session: session)
        case .review(let kind):
            ReviewView(app: app, kind: kind)
        case .session(let id):
            SessionDetailView(app: app, sessionId: id, path: $path)
        case .steward(let name):
            StewardDetailView(app: app, name: name, path: $path)
        case .topic(let channel):
            TopicView(app: app, channel: channel, path: $path)
        }
    }
}

/// A chat in a window of its own (§11), which a chat's ⋯ opens on the iPad, so that John can answer and watch a pane
/// together: the chat's screen at the root of a stack of its own, which takes the pane it opens. Going on from the chat, by
/// Done for now or Next, closes the window, whose stream is the main window's. What every window of its own does, it does
/// as the Fleet's (`windowOfItsOwn`): it closes at a revocation, is covered while its scene is not active, and has its own
/// keys (ruling on Task 39's chat window), whose palette opens items and chats over the chat here.
struct ChatWindowView: View {
    let app: InboxApp
    let chatId: String
    /// The window's stack, the chat first, as on the iPhone's stream; once it no longer begins with the chat, the window
    /// closes.
    @State private var path: [Destination]

    init(app: InboxApp, chatId: String) {
        self.app = app
        self.chatId = chatId
        _path = State(initialValue: [.chat(chatId)])
    }

    var body: some View {
        NavigationStack(path: pushed) {
            ChatView(app: app, chatId: chatId, path: $path)
                .navigationDestination(for: Destination.self) { destination in
                    DestinationScreen(app: app, destination: destination, path: $path)
                }
        }
        .windowOfItsOwn(app, closed: path.first != .chat(chatId)) { path.append($0) }
        #if targetEnvironment(macCatalyst)
        .background(WindowSizeLimits(minimum: WindowSizeLimits.chat))
        #endif
    }

    /// What the window's stack pushes over the chat.
    private var pushed: Binding<[Destination]> {
        Binding(
            get: { Array(path.dropFirst()) },
            set: { pushed in path = [.chat(chatId)] + pushed })
    }
}

extension View {
    /// Makes the view, a stack at a window's root, a window of its own beside the stream's (§11), a chat's
    /// (`ChatWindowView`) or the Fleet's (`FleetWindowView`): the one place that says what such a window does, so that
    /// each does it as the other.
    ///
    /// The window closes once its screen says so, `closed`, as a chat's does once John has gone on from the chat, and
    /// at a revocation, when the app's route turns to pairing, which wipes what it shows (§13.7); and what it holds
    /// closes it by `closeWindow`, as the Fleet's Done does. Each close is the window root's (`rootOfWindow(_:)`),
    /// which asks the system to destroy the window's scene session and never rests on SwiftUI's `dismissWindow` alone.
    /// While its scene is not active it is covered as the main window is (`SceneCover`; C1.6, §13.13). And it has its
    /// own keys: ⌘K opens the palette on the commands of the screen the keys are in, whose items and chats open over
    /// that screen here (`push`), `?` the key map, Escape closes either, and Z or ⌘Z undoes John's latest write. The
    /// stream's screens, search, the sidebar's entries and the inspector are the main window's, and do nothing here.
    func windowOfItsOwn(
        _ app: InboxApp, closed: Bool = false, push: @escaping @MainActor (Destination) -> Void
    ) -> some View {
        modifier(WindowOfItsOwn(app: app, closed: closed, push: push))
    }
}

/// `windowOfItsOwn(_:closed:push:)`.
private struct WindowOfItsOwn: ViewModifier {
    let app: InboxApp
    let closed: Bool
    let push: @MainActor (Destination) -> Void
    /// The sheet a key opened over the window: the key map or the palette.
    @State private var keySheet: KeySheet?
    /// The window's commands, which the keys and the menu bar read as they act.
    @State private var windowCommands = WindowCommands()
    @Environment(\.closeWindow) private var closeWindow
    @Environment(\.scenePhase) private var scenePhase

    func body(content: Content) -> some View {
        content
            .onChange(of: closed) { _, closed in
                if closed { closeWindow() }
            }
            .onChange(of: app.route) { _, route in
                if route == .pairing { closeWindow() }
            }
            .environment(\.windowKeys, windowKeys)
            .focusedSceneValue(\.windowKeys, windowKeys)
            .sheet(item: $keySheet) { sheet in
                KeySheetContent(sheet: sheet, app: app, windowCommand: windowCommand, open: push)
            }
            .background(SceneCover(covered: FrontRule.covered(phase: scenePhase)))
    }

    /// The window's own commands, which its screens' keys and the menu bar reach.
    private var windowKeys: WindowKeys {
        WindowKeys(windowCommands, windowCommand)
    }

    /// What the window does of the key map's actions: ⌘K, the palette on `screen`'s commands; `?`, the key map; Escape,
    /// the sheet a key opened; Z or ⌘Z, John's latest write undone. Nothing while it pairs.
    private func windowCommand(_ action: KeyAction, from screen: KeyResponder?) -> (@MainActor () -> Void)? {
        guard app.route != .pairing else { return nil }
        switch action {
        case .palette: return { keySheet = .palette(screen) }
        case .keyMap: return { keySheet = .keyMap }
        case .escape:
            guard keySheet != nil else { return nil }
            return { keySheet = nil }
        case .undo: return app.undoCommand()
        default: return nil
        }
    }
}

/// While `covered`, a window of the system's background over the whole scene of the view it is set on, identified
/// `inactive-cover`. Its level is above an alert's, so that it lies over the scene's window and over every sheet, dialog
/// and menu presented in that window, which a view drawn in the window, as an overlay, lies under (review 1 of Task 35b).
/// It is shown only while `covered`, never made the key window, and let go once the view is not covered or leaves its
/// window. Each scene of an iPad has its own cover: the stream's window (`RootView`), and a chat's and the Fleet's
/// (`windowOfItsOwn`).
struct SceneCover: UIViewRepresentable {
    let covered: Bool

    func makeUIView(context: Context) -> Anchor {
        let anchor = Anchor()
        anchor.isUserInteractionEnabled = false
        return anchor
    }

    func updateUIView(_ anchor: Anchor, context: Context) {
        anchor.covered = covered
    }

    /// An empty view in the scene's window, which shows the cover on the window's scene while `covered`, from when it joins
    /// the window.
    final class Anchor: UIView {
        var covered = false {
            didSet { apply() }
        }
        private var cover: UIWindow?

        override func didMoveToWindow() {
            super.didMoveToWindow()
            apply()
        }

        private func apply() {
            guard covered, let scene = window?.windowScene else {
                cover?.isHidden = true
                cover = nil
                return
            }
            guard cover == nil else { return }
            let controller = UIViewController()
            controller.view.backgroundColor = .systemBackground
            controller.view.isAccessibilityElement = true
            controller.view.accessibilityIdentifier = "inactive-cover"
            let cover = UIWindow(windowScene: scene)
            cover.windowLevel = .alert + 1
            cover.rootViewController = controller
            cover.isHidden = false
            self.cover = cover
        }
    }
}

/// Where Chat on an item leads (§6.9, C3.3, C3.4), from its row or its screen, as `EscapeAction.chat(for:)` decides it: a
/// chat's own screen, a `page:` chat's among them; the chat hera opens for the item, `POST /v1/items/{id}/chat` unheld, which
/// also corrects a full-swipe answer to it (§5.6); or Chat about this, a held Chat (`AnswerFlow.heldChat(on:text:asCommand:)`),
/// whose strip says it is held, with its Undo, and whose session's chat opens once hera holds it. A refusal shows on the
/// screen's line for 2 s: hera's as it stands, such as `Chat with this session in the pane for now.`, the device's own, or
/// the offline line when no listener answered. A 2xx that cannot be read, or a pairing that has ended, opens nothing and
/// says nothing, and so do No, then chat, whose sheet only the item screen and a chat's pinned bar open, and an item
/// without a Chat the app carries.
///
/// A chat is pushed only while the app is in front (`InboxApp.mayPushChat`; M21), so that a call that comes back after the
/// app left the front opens no chat that would load Positron text after the purge; the strip's line is then all.
enum ChatOpening {
    case opened(Destination)
    case refused(String)
    case nothing

    /// The chats last pushed for a Positron item, by id, whose screen is titled `Positron item` until anything of the chat is
    /// loaded (`RowPresentation.navigationTitleBeforeLoading(positron:)`; M23). Ids alone, never text.
    @MainActor private static var positronChats: Set<String> = []

    /// Whether the chat `chatId` was last pushed for a Positron item (`push`), which its screen's title takes before anything
    /// of the chat is loaded (M23).
    @MainActor
    static func askedByPositron(_ chatId: String) -> Bool {
        positronChats.contains(chatId)
    }

    /// Chat on `item` for the screen that asked: its chat's screen goes on `path`, unless it is the screen shown already, as
    /// for Chat about this on a question pinned in its own session's chat, which then stays as it is, or the screen that asked
    /// is no longer the one on top once the call comes back, as when John went Back or opened another item meanwhile, when
    /// the strip's line is all (M9); and a refusal, or the offline line, shows on `line` for 2 s. Every screen that offers
    /// Chat opens it through here, so that they open it alike. Returns whether hera holds a Chat about this it placed, which
    /// the item screen's time log closes as answered (M11).
    @MainActor
    @discardableResult
    static func chat(from item: Item, app: InboxApp, path: Binding<[Destination]>, line: TransientLine) async -> Bool {
        let asking = path.wrappedValue.last
        let held = EscapeAction.chat(for: item) == .heldChat
        switch await open(item, app: app) {
        case .opened(let destination):
            if path.wrappedValue.last == asking, asking != destination {
                push(destination, heldOn: held ? item.id : nil, positron: item.positron, app: app, path: path)
            }
            return held
        case .refused(let text):
            line.show(text, sleep: app.sleep)
            return false
        case .nothing:
            return false
        }
    }

    /// Pushes `destination` on `path`, while the app is in front (`InboxApp.mayPushChat`; M21). A chat asked for a Positron
    /// item, `positron`, is titled `Positron item` until it loads (M23). A chat a held Chat on the item `heldOn` opened over
    /// that item's screen is kept for the chat's screen to take as it appears (`InboxApp.heldChatPushed`), so that the Undo of
    /// that held Chat on it takes the screen back to the item, whichever item of the pass the pager shows (`ChatView`); any
    /// other push keeps none.
    @MainActor
    static func push(
        _ destination: Destination, heldOn itemId: String?, positron: Bool, app: InboxApp, path: Binding<[Destination]>
    ) {
        guard app.mayPushChat else { return }
        if case .chat(let chatId) = destination {
            if positron { positronChats.insert(chatId) } else { positronChats.remove(chatId) }
        }
        if case .chat(let chatId) = destination, let itemId, case .item = path.wrappedValue.last {
            app.heldChatPushed = HeldChatReturn(itemId: itemId, chatId: chatId)
        } else {
            app.heldChatPushed = nil
        }
        path.wrappedValue.append(destination)
    }

    @MainActor
    private static func open(_ item: Item, app: InboxApp) async -> ChatOpening {
        switch EscapeAction.chat(for: item) {
        case .ownChat: return .opened(.chat(item.id))
        case .openChat: return await openUnheld(item, app: app)
        case .heldChat: return await hold(item, app: app)
        default: return .nothing
        }
    }

    /// The chat hera opens for `item` at once, unheld (C3.4).
    @MainActor
    private static func openUnheld(_ item: Item, app: InboxApp) async -> ChatOpening {
        guard let client = app.client else { return .nothing }
        do {
            let opened = try await client.call(.chatFromItem(itemId: item.id))
            app.chatOpened(itemId: item.id)
            return .opened(.chat(opened.chatId))
        } catch GatewayError.refused(_, let body) {
            return .refused(body.error.reason)
        } catch GatewayError.transport {
            return .refused(Lines.offline(lastSynced: app.lastHeard.map { Lines.hm($0, app.timeZone) }))
        } catch {
            return .nothing
        }
    }

    /// Chat about this on `item`, held (C3.3): the session's chat hera's 202 names, or the flow's refusal. An outcome the
    /// device cannot tell is the strip's to say.
    @MainActor
    private static func hold(_ item: Item, app: InboxApp) async -> ChatOpening {
        guard let flow = app.flow else { return .nothing }
        let held = await flow.heldChat(on: item, text: nil, asCommand: false)
        switch held.result {
        case .held: return held.chatId.map { .opened(.chat($0)) } ?? .nothing
        case .refused(let line): return .refused(line)
        case .queued, .uncertain: return .nothing
        }
    }
}

extension InboxApp {
    /// When the device last heard hera, `nil` when it never has.
    var lastHeard: Date? {
        switch connection {
        case .live(let lastHeard): lastHeard
        case .offline(let lastSynced): lastSynced
        }
    }
}
