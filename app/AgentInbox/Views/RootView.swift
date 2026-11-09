import AgentInboxCore
import SwiftUI

/// Where the stream leads (§5, §5.3, §5.4): an item's screen, a chat's, the read history, the health view, the conductors and
/// the settings. Each shows a placeholder until its screen lands (Tasks 33 to 36).
enum Destination: Hashable {
    case item(String), chat(String), history, health, conductors, settings

    /// Where `item` opens: a chat's screen for a chat, a `page:` chat among them (§7.1), else the item screen, which shows an
    /// item of a kind this build does not know as needing the pane.
    static func of(_ item: Item) -> Destination {
        item.kind == .chat ? .chat(item.id) : .item(item.id)
    }
}

/// The app's window: pairing while the app's route is pairing (§13.3), else the stream (§5) at the root of a navigation stack
/// over `Destination`. A link the app follows to an item opens its screen, or its chat's, over the stream, and one to the
/// stream goes back to it (C7.1), each time one comes (`InboxApp.routeRequests`): also when the route already names it, as
/// for a second link to an item John went back from, or the stream's while he is in an item he opened from its row.
struct RootView: View {
    let app: InboxApp
    @State private var path: [Destination] = []

    var body: some View {
        Group {
            if app.route == .pairing, let flow = app.pairingFlow {
                PairingView(app: app, flow: flow)
            } else {
                NavigationStack(path: $path) {
                    StreamView(app: app, path: $path)
                        .navigationDestination(for: Destination.self) { destination in
                            DestinationPlaceholder(app: app, destination: destination)
                        }
                }
            }
        }
        .onChange(of: app.routeRequests) { follow(app.route) }
    }

    /// Shows what `route` names: the stream alone, or the item or chat over it. Pairing is the window's other branch.
    private func follow(_ route: Route) {
        switch route {
        case .stream:
            path = []
        case .item(let id):
            path = [app.items(ids: [id]).first.map(Destination.of) ?? .item(id)]
        case .chat(let id):
            path = [.chat(id)]
        case .pairing:
            break
        }
    }
}

/// What a destination shows until its screen lands (Tasks 33 to 36): its title, the row's title of an item or a chat, as its
/// row shows it, and the destination's name otherwise.
private struct DestinationPlaceholder: View {
    let app: InboxApp
    let destination: Destination

    var body: some View {
        Color.clear
            .navigationTitle(Text(verbatim: title))
            .navigationBarTitleDisplayMode(.inline)
    }

    private var title: String {
        switch destination {
        case .item(let id), .chat(let id):
            app.items(ids: [id]).first.map {
                RowPresentation.make(item: $0, local: app.local, now: app.now(), timeZone: app.timeZone).title
            } ?? id
        case .history: Lines.history
        case .health: Lines.health
        case .conductors: Lines.conductors
        case .settings: Lines.settings
        }
    }
}
