import AgentInboxCore
import SwiftUI

/// The iPad's inspector (§11), beside the detail column: the session of the item the stream has selected, its status line as
/// the item screen's header words it (`HeaderLines`), a minute at a time, over its pane, which reads every 2 s while it shows
/// and keeps its text in memory only (`PaneView`; C1.6, §13.13). An item that no session asks, as a notice of the gateway's
/// own, shows its status line alone, as does one whose pane the detail column shows on top already, and with nothing
/// selected the inspector is empty. Views call `Lines` members and
/// compose no text (C11.0).
struct InspectorView: View {
    let app: InboxApp
    /// The item or chat the detail column shows, whose row the stream has selected.
    let itemId: String?
    /// The pane the detail column shows on top, if any, pushed over the item: the inspector then draws no pane of that same
    /// session, so that one session is read once every 2 s, within hera's pane budget, not twice (M16).
    var detailPane: PaneSession?

    var body: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: 0) {
                if let item {
                    TimelineView(.everyMinute) { _ in
                        let status = HeaderLines.make(item: item, now: app.now(), timeZone: app.timeZone).status
                        if !status.isEmpty {
                            Text(verbatim: status)
                                .font(Theme.meta)
                                .foregroundStyle(Theme.secondary)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .padding(.horizontal)
                                .padding(.vertical, 8)
                                .accessibilityIdentifier("inspector-status")
                        }
                    }
                    if let session = PaneSession(of: item), session != detailPane {
                        // A pane of its own for each session, whose model reads that session.
                        PaneView(app: app, session: session)
                            .id(session)
                    }
                }
                Spacer(minLength: 0)
            }
        }
    }

    /// The selected item as the stream holds it, else, for one the stream no longer holds, as the store does.
    private var item: Item? {
        guard let itemId else { return nil }
        return app.stream.rows.first { $0.id == itemId } ?? app.items(ids: [itemId]).first
    }
}
