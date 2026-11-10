import AgentInboxCore
import SwiftUI
import UIKit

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
/// While the scene is not active, as when the app switcher takes its snapshot, the scene is covered whole, so that no
/// Positron text shows there: the screens drop the text they hold only at `.background`, after the snapshot (C1.6,
/// §13.13; ruling on Task 32's cover, Task 35b). The cover is a window of its own (`SceneCover`), above the window and every
/// sheet, dialog and menu presented in it, such as the sheet of every option, a steward's reply and the context from AX3
/// up, which a cover drawn in the window would lie under (review 1 of Task 35b).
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
                            case .health:
                                DestinationPlaceholder(title: Lines.health)
                            case .conductors:
                                DestinationPlaceholder(title: Lines.conductors)
                            case .settings:
                                DestinationPlaceholder(title: Lines.settings)
                            }
                        }
                }
            }
        }
        .onChange(of: app.routeRequests) { follow(app.route) }
        .background(SceneCover(covered: scenePhase != .active))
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

/// While `covered`, a window of the system's background over the whole scene of the view it is set on, identified
/// `inactive-cover`. Its level is above an alert's, so that it lies over the scene's window and over every sheet, dialog
/// and menu presented in that window, which a view drawn in the window, as an overlay, lies under (review 1 of Task 35b).
/// It is shown only while `covered`, never made the key window, and let go once the view is not covered or leaves its
/// window. Each scene of an iPad has its own `RootView`, and so its own cover.
private struct SceneCover: UIViewRepresentable {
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

/// What a destination with no screen yet shows until its screen lands (Task 36): its `title`, the destination's name. Only
/// the health view, the conductors and the settings come here (ruling on Task 34's placeholder, Task 35b).
private struct DestinationPlaceholder: View {
    let title: String

    var body: some View {
        Color.clear
            .navigationTitle(Text(verbatim: title))
            .navigationBarTitleDisplayMode(.inline)
    }
}
