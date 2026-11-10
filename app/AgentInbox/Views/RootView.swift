import AgentInboxCore
import SwiftUI

/// Where the stream leads (§5, §5.3, §5.4): an item's screen, a chat's, the read history, the health view, the conductors and
/// the settings. An item opens the item screen's pager and a chat its screen; the history is its screen, which `search` opens
/// with its search field in use (⌕); each other shows a placeholder until its screen lands (Task 36).
enum Destination: Hashable {
    case item(String), chat(String), history, search, health, conductors, settings

    /// Where `item` opens: a chat's screen for a chat, a `page:` chat among them (§7.1), else the item screen, which shows an
    /// item of a kind this build does not know as needing the pane.
    static func of(_ item: Item) -> Destination {
        item.kind == .chat ? .chat(item.id) : .item(item.id)
    }
}

/// The app's window: pairing while the app's route is pairing (§13.3), else the stream (§5) at the root of a navigation stack
/// over `Destination`. A link the app follows to an item opens its screen, or its chat's, over the stream, and one to the
/// stream goes back to it (C7.1), each time one comes (`InboxApp.routeRequests`): also when the route already names it, as
/// for a second link to an item John went back from, or the stream's while he is in an item he opened from its row. A
/// pairing link that comes while the device keeps a pairing asks `Lines.confirmReplacePairing` over whatever is shown, and
/// only Replace goes on with it (`InboxApp.pairingLinkToConfirm`; ruling on Task 31's links, Task 35b).
///
/// While the scene is not active, as when the app switcher takes its snapshot, the window is covered whole, so that no
/// Positron text shows there: the screens drop the text they hold only at `.background`, after the snapshot (C1.6,
/// §13.13; ruling on Task 32's cover, Task 35b).
struct RootView: View {
    let app: InboxApp
    @State private var path: [Destination] = []
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        Group {
            if app.route == .pairing, let flow = app.pairingFlow {
                PairingView(app: app, flow: flow)
            } else {
                NavigationStack(path: $path) {
                    StreamView(app: app, path: $path)
                        .navigationDestination(for: Destination.self) { destination in
                            switch destination {
                            case .item(let id):
                                ItemPagerView(app: app, first: id, path: $path)
                            case .chat(let id):
                                ChatView(app: app, chatId: id, path: $path)
                            case .history:
                                HistoryView(app: app, path: $path, searching: false)
                            case .search:
                                HistoryView(app: app, path: $path, searching: true)
                            default:
                                DestinationPlaceholder(app: app, destination: destination)
                            }
                        }
                }
            }
        }
        .onChange(of: app.routeRequests) { follow(app.route) }
        .overlay {
            if scenePhase != .active {
                Rectangle()
                    .fill(.background)
                    .ignoresSafeArea()
                    .accessibilityElement()
                    .accessibilityIdentifier("inactive-cover")
            }
        }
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
        }
    }

    /// Whether a pairing link waits for John's answer; the dialog's closing without one, as by a tap outside it, is Cancel.
    private var replacingPairing: Binding<Bool> {
        Binding(
            get: { app.pairingLinkToConfirm != nil },
            set: { shown in
                guard !shown, let link = app.pairingLinkToConfirm else { return }
                Task { await app.answerPairingLink(link, replace: false) }
            })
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

/// Where Chat on an item leads (§6.9, C3.4), from its row or its screen: a chat's own screen, a `page:` chat's among them;
/// else the chat hera opens for the item, `POST /v1/items/{id}/chat`, which also corrects a full-swipe answer to it (§5.6);
/// else the line to show for 2 s: hera's refusal as it stands, such as `Chat with this session in the pane for now.`, or the
/// offline line when no listener answered. A 2xx that cannot be read, or a pairing that has ended, opens nothing and says
/// nothing.
enum ChatOpening {
    case opened(Destination)
    case refused(String)
    case nothing

    /// Chat on `item` for the screen that asked: its chat's screen goes on `path`, and hera's refusal, or the offline line,
    /// shows on `line` for 2 s. Every screen that offers Chat opens it through here, so that they open it alike.
    @MainActor
    static func chat(from item: Item, app: InboxApp, path: Binding<[Destination]>, line: TransientLine) async {
        switch await open(item, app: app) {
        case .opened(let destination): path.wrappedValue.append(destination)
        case .refused(let text): line.show(text, sleep: app.sleep)
        case .nothing: break
        }
    }

    @MainActor
    private static func open(_ item: Item, app: InboxApp) async -> ChatOpening {
        if item.kind == .chat { return .opened(.chat(item.id)) }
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

/// What a destination shows until its screen lands (Task 36): its title, the destination's name. An item, a chat and the
/// history have their screens and never come here; for an item or a chat it would show the row's title.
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
        case .search: Lines.search
        case .health: Lines.health
        case .conductors: Lines.conductors
        case .settings: Lines.settings
        }
    }
}
