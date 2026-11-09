import AgentInboxCore
import SwiftUI

/// The app's window: for now the stream's title (§5.1), which the screens of the later tasks replace. A touch going down holds
/// the stream's arrivals (`InboxApp.touched()`), and its lifting lets them in again (§5.7).
struct RootView: View {
    let app: InboxApp
    @Environment(Touches.self) private var touches

    var body: some View {
        Text(verbatim: app.stream.title)
            .onChange(of: touches.isDown) { _, isDown in
                if !isDown { app.stream.setHolding(false) }
            }
    }
}
