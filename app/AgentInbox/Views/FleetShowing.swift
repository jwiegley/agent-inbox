import AgentInboxCore
import SwiftUI

extension View {
    /// Makes the screen a fleet view (C2.4), one that shows `what`: the one way a screen tells the fleet's model that it is
    /// shown, so that the snapshot is read while it is, and a session's or a steward's detail with it (C3.7).
    ///
    /// While the window shows Positron text (`InboxApp.showsPositronText(at:)`) the screen is counted as shown
    /// (`FleetModel.show(_:)`), and it is counted again after each of the app's purges, which empty the model
    /// (`InboxApp.positronPurges`), so that what it draws is read again. It is no longer counted (`FleetModel.hide(_:)`) once
    /// the window may not show Positron text, and once the screen goes, as under a screen pushed over it.
    ///
    /// The screen holds nothing of the fleet for itself: it draws the model, which the app empties at every purge of
    /// Positron text (C1.6, §13.13). So it never forgets the model, and takes no `forgetsPositronText`, which also acts when
    /// this window alone goes to the background and would then empty the model another window still shows.
    func showsFleet(_ app: InboxApp, _ what: FleetShown) -> some View {
        modifier(FleetShowing(app: app, what: what))
    }
}

/// `showsFleet(_:_:)`.
private struct FleetShowing: ViewModifier {
    let app: InboxApp
    let what: FleetShown
    @Environment(\.scenePhase) private var scenePhase
    /// What the screen is counted as showing, and in which model.
    @State private var counted = FleetCount()

    func body(content: Content) -> some View {
        content
            .task(id: Following(what: what, shows: app.showsPositronText(at: scenePhase), purges: app.positronPurges)) {
                await follow()
            }
            .onDisappear { counted.hide() }
    }

    /// What the showing follows: what the screen shows, whether the window shows Positron text, and the purges, after each
    /// of which the model, emptied, is told of the screen again.
    private struct Following: Equatable {
        let what: FleetShown
        let shows: Bool
        let purges: Int
    }

    /// Counts the screen as shown while the window shows Positron text, which reads the snapshot and the screen's detail,
    /// and as shown no longer otherwise. What was counted before goes first, so that the screen is counted once however
    /// often this runs. A task cancelled before it began, as that of a screen that has gone, counts nothing.
    private func follow() async {
        counted.hide()
        guard !Task.isCancelled, app.showsPositronText(at: scenePhase), let fleet = app.fleet else { return }
        counted.show(what, in: fleet)
        await fleet.show(what)
    }
}

/// What a fleet view is counted as showing, and in which model, so that it is hidden there exactly once: when the window may
/// no longer show Positron text, when the screen goes, and when the screen's state goes without the screen having been told
/// that it went. The model is the one the screen was counted in, which a later pairing's is not.
@MainActor
private final class FleetCount {
    private var shown: (what: FleetShown, fleet: FleetModel)?

    /// The screen is about to be counted as showing `what` in `fleet` (`FleetModel.show(_:)`).
    func show(_ what: FleetShown, in fleet: FleetModel) {
        shown = (what, fleet)
    }

    /// The screen shows nothing any more: what it was counted as showing is hidden, once.
    func hide() {
        guard let shown else { return }
        self.shown = nil
        shown.fleet.hide(shown.what)
    }

    isolated deinit {
        hide()
    }
}

/// The way from an item to the detail of the session, or the steward, that asks it (§10.7): the item screen's header line
/// opens it in one tap.
enum FleetOpening {
    /// Opens the detail of the steward, or the session, that asks `item`, over the screen that asked, on `path`.
    ///
    /// The snapshot is read first when none is held, since only a fleet that serves the sessions has a detail to show
    /// (C3.7): against an older gateway nothing opens and nothing is said. When that read failed, its line, hera's reason
    /// or the offline line, shows on `line` for 2 s. The detail is pushed only if the screen that asked is still the one on
    /// top once the read has ended, as when John did not go Back or open another item meanwhile.
    @MainActor
    static func detail(of item: Item, app: InboxApp, path: Binding<[Destination]>, line: TransientLine) async {
        guard let fleet = app.fleet else { return }
        let asking = path.wrappedValue.last
        if fleet.snapshot == nil {
            await fleet.refresh()
            if fleet.snapshot == nil, let refusal = fleet.line {
                line.show(refusal, sleep: app.sleep)
            }
        }
        guard fleet.servesSessions, let destination = destination(of: item, in: fleet), path.wrappedValue.last == asking
        else { return }
        path.wrappedValue.append(destination)
    }

    /// Where the header of `item` leads: an item whose `asker.steward` names a Conductor of the fleet's leads to that
    /// steward's detail, whether or not the steward has a session, and any other item to the detail of its
    /// `asker.sessionId`'s session; `nil` for an item that names neither.
    @MainActor
    private static func destination(of item: Item, in fleet: FleetModel) -> Destination? {
        if let steward = item.asker.steward, fleet.conductor(steward) != nil {
            return .steward(steward)
        }
        return item.asker.sessionId.map(Destination.session)
    }
}
