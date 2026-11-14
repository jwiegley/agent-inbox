import AgentInboxCore
import SwiftUI

/// The Fleet in a window of its own (§11), which `Open in New Window` in the Fleet's toolbar opens on the iPad and the
/// Mac, so that John can watch the fleet beside the stream: the Fleet at the root of a stack of its own, with the sort
/// and the keys' selection the columns give it, and what it opens pushed over it, a session's or a steward's detail, a
/// topic, a chat and the pane, each holding the keys while it is on top, as on the iPhone. Done, in the Fleet's toolbar
/// here, closes the window, and so does a revocation, which wipes what it shows (§13.7). While the scene is not active,
/// the window is covered as the main one is (C1.6, §13.13). The window holds nothing of the fleet: its screens draw the
/// fleet's model, which every purge of Positron text empties.
///
/// The window has its own keys, as a chat's window has: ⌘K opens the palette on the commands of the screen the keys are
/// in, whose items and chats open over that screen here, `?` the key map, Escape closes either, and Z or ⌘Z undoes
/// John's latest write. The stream's screens, search, the sidebar's entries and the inspector are the main window's, and
/// do nothing here.
struct FleetWindowView: View {
    /// The id of the Fleet's window group, which `Open in New Window` opens by.
    static let windowID = "fleet"

    let app: InboxApp
    /// What lies over the Fleet on the window's stack. The Fleet itself is always the stack's root.
    @State private var pushed: [Destination] = []
    /// The sheet a key opened over the window: the key map or the palette.
    @State private var keySheet: KeySheet?
    /// The window's commands, which the keys and the menu bar read as they act.
    @State private var windowCommands = WindowCommands()
    @Environment(\.dismissWindow) private var dismissWindow
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        NavigationStack(path: $pushed) {
            FleetView(app: app, path: path, columns: true, close: { dismissWindow() })
                .navigationDestination(for: Destination.self) { destination in
                    DestinationScreen(app: app, destination: destination, path: path)
                }
        }
        .onChange(of: app.route) { _, route in
            if route == .pairing { dismissWindow() }
        }
        .environment(\.windowKeys, windowKeys)
        .focusedSceneValue(\.windowKeys, windowKeys)
        .sheet(item: $keySheet) { sheet in
            KeySheetContent(sheet: sheet, app: app, windowCommand: windowCommand) { pushed.append($0) }
        }
        .background(SceneCover(covered: FrontRule.covered(phase: scenePhase)))
        #if targetEnvironment(macCatalyst)
        .background(WindowSizeLimits(minimum: WindowSizeLimits.fleet))
        #endif
    }

    /// The window's path as its screens take it: the Fleet first, as the stream's path begins with the screen over the
    /// stream, then what is pushed over it. A screen that empties the path, as an item's pager does at Review, goes back
    /// to the Fleet, which stays the root.
    private var path: Binding<[Destination]> {
        Binding(
            get: { [.fleet] + pushed },
            set: { path in pushed = path.first == .fleet ? Array(path.dropFirst()) : path })
    }

    /// The window's own commands, which its screens' keys and the menu bar reach.
    private var windowKeys: WindowKeys {
        WindowKeys(windowCommands, windowCommand)
    }

    /// What the Fleet's window does of the key map's actions: ⌘K, the palette on `screen`'s commands; `?`, the key map;
    /// Escape, the sheet a key opened; Z or ⌘Z, John's latest write undone. Nothing while it pairs.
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
