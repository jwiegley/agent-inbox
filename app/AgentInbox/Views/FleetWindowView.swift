import AgentInboxCore
import SwiftUI

/// The Fleet in a window of its own (§11), which `Open in New Window` in the Fleet's toolbar opens on the iPad and the
/// Mac, so that John can watch the fleet beside the stream: the Fleet at the root of a stack of its own, with the sort
/// and the keys' selection the columns give it, and what it opens pushed over it, a session's or a steward's detail, a
/// topic, a chat and the pane, each holding the keys while it is on top, as on the iPhone. Done, in the Fleet's toolbar
/// here, closes the window. The window holds nothing of the fleet: its screens draw the fleet's model, which every
/// purge of Positron text empties.
///
/// What every window of its own does, it does as a chat's (`windowOfItsOwn`): it closes at a revocation, is covered
/// while its scene is not active, and has its own keys, whose palette opens items and chats over the screen on top
/// here.
struct FleetWindowView: View {
    /// The id of the Fleet's window group, which `Open in New Window` opens by.
    static let windowID = "fleet"

    let app: InboxApp
    /// What lies over the Fleet on the window's stack. The Fleet itself is always the stack's root.
    @State private var pushed: [Destination] = []
    @Environment(\.dismissWindow) private var dismissWindow

    var body: some View {
        NavigationStack(path: $pushed) {
            FleetView(app: app, path: path, columns: true, close: { dismissWindow() })
                .navigationDestination(for: Destination.self) { destination in
                    DestinationScreen(app: app, destination: destination, path: path)
                }
        }
        .windowOfItsOwn(app) { pushed.append($0) }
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
}
