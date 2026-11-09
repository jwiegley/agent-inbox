import AgentInboxCore
import SwiftUI

/// The app's window: pairing while the app's route is pairing (§13.3), and otherwise, for now, the stream's title (§5.1),
/// which the screens of the later tasks replace. A touch going down holds the stream's arrivals (`InboxApp.touched()`), and
/// its lifting lets them in again (§5.7).
struct RootView: View {
    let app: InboxApp
    @Environment(Touches.self) private var touches

    var body: some View {
        Group {
            if app.route == .pairing, let flow = app.pairingFlow {
                PairingView(app: app, flow: flow)
            } else {
                Text(verbatim: app.stream.title)
            }
        }
        .onChange(of: touches.isDown) { _, isDown in
            if !isDown { app.stream.setHolding(false) }
        }
    }
}
