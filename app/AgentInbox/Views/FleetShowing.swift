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

extension EnvironmentValues {
    /// Whether a fleet detail that this screen opens takes the screen's place: so in the iPad's detail column (`RootView`),
    /// where the detail becomes the column's own screen; not on a stack, the iPhone's or a window's own, where the detail
    /// is pushed over the screen.
    ///
    /// In that column the stack follows `path` only from the column's own screen: a change made while another screen lies
    /// over that one is not followed (the dialog plan's S2, which a chat pops itself for). A detail pushed over the item
    /// there could open neither its pane nor its chat, and went when the item's row left the list beside it. As the
    /// column's own screen it opens both over itself, and the list beside it is the way back to the item.
    @Entry var fleetDetailTakesColumn = false
    /// Whether the list beside this screen, in the iPad's content column, holds the keys (§11): the stream's does while the
    /// detail column shows no item and no chat. A fleet detail there then leaves the keys to it, so that one screen of the
    /// window holds them.
    @Entry var listBesideHoldsKeys = false
}

/// The way from an item to the detail of the session, or the steward, that asks it (§10.7): the item screen's header line
/// opens it in one tap.
enum FleetOpening {
    /// Opens the detail of the session that asks `item`: over the screen that asked, on `path`; or in that screen's place,
    /// as `path`'s only screen, when it `takesColumn`, as in the iPad's detail column
    /// (`EnvironmentValues.fleetDetailTakesColumn`).
    ///
    /// The snapshot is read first when none is held, since only a fleet that serves the sessions has a detail to show
    /// (C3.7): against an older gateway nothing opens and nothing is said. When that read failed, its line, hera's reason
    /// or the offline line, shows on `line` for 2 s. The detail opens only if the screen that asked is still the one on
    /// top once the read has ended, as when John did not go Back or open another item meanwhile.
    @MainActor
    static func detail(
        of item: Item, app: InboxApp, path: Binding<[Destination]>, line: TransientLine, takesColumn: Bool = false
    ) async {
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
        if takesColumn {
            path.wrappedValue = [destination]
        } else {
            path.wrappedValue.append(destination)
        }
    }

    /// Where the header of `item` leads: the detail of the session that asks it. A steward's question leads to the session
    /// of the fleet's Conductor of that name, where it has one, and any other item to its `asker.sessionId`'s; `nil` for an
    /// item neither names.
    @MainActor
    private static func destination(of item: Item, in fleet: FleetModel) -> Destination? {
        let stewards = item.asker.steward.flatMap(fleet.conductor)?.sessionId
        return (stewards ?? item.asker.sessionId).map(Destination.session)
    }
}
