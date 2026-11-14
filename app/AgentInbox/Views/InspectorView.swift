import AgentInboxCore
import SwiftUI

/// The iPad's inspector (§11), beside the detail column: the session of the item the stream has selected. First its status
/// line as the item screen's header words it (`HeaderLines`), a minute at a time; then, from the session's detail (§10.6),
/// its word and reason and its last response (`InspectorSession`); then its pane, which reads every 2 s while it shows and
/// keeps its text in memory only (`PaneView`; C1.6, §13.13). An item that no session asks, as a notice of the gateway's
/// own, shows its status line alone; one whose pane the detail column shows on top already shows no second pane; and with
/// nothing selected the inspector is empty.
///
/// The session's detail is asked for only once the selection has rested on the session for 1 s, so that J and K over the
/// stream ask hera for no detail on their way. Against an older gateway, whose fleet serves no sessions (C3.7), the
/// inspector is the status line and the pane, as it was. Views call `Lines` members and compose no text (C11.0).
struct InspectorView: View {
    let app: InboxApp
    /// The item or chat the detail column shows, whose row the stream has selected.
    let itemId: String?
    /// The pane the detail column shows on top, if any, pushed over the item: the inspector then draws no pane of that same
    /// session, so that one session is read once every 2 s, within hera's pane budget, not twice (M16).
    var detailPane: PaneSession?

    /// The session the selection has rested on for `restsFor`, by its id: the one whose detail the inspector shows.
    @State private var rested: String?

    /// How long the selection rests on a session before the inspector asks for its detail.
    private static let restsFor: Duration = .seconds(1)

    var body: some View {
        let item = self.item
        let session = item.flatMap(PaneSession.init(of:))
        // The session whose detail shows: the one the selection has rested on, while it is still the selected item's.
        let detailed = session.flatMap { rested == $0.sessionId ? $0.sessionId : nil }
        let inspected = detailed.flatMap(listed)
        return NavigationStack {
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
                    if let detailed {
                        // There from the rest on, whatever the fleet serves, so that the session's detail is read.
                        VStack(spacing: 0) {
                            if let inspected, let fleet = app.fleet {
                                InspectorSession(app: app, fleet: fleet, session: inspected)
                            }
                        }
                        .showsFleet(app, .session(detailed))
                    }
                    if let session, session != detailPane {
                        // A pane of its own for each session, whose model reads that session.
                        PaneView(app: app, session: session)
                            .id(session)
                    }
                }
                // The session's word and last response scroll in the room they are given, the pane's beside them, so
                // that nothing is left to push up.
                if inspected == nil {
                    Spacer(minLength: 0)
                }
            }
        }
        .task(id: session?.sessionId) { await rest(on: session?.sessionId) }
    }

    /// The selected item as the stream holds it, else, for one the stream no longer holds, as the store does.
    private var item: Item? {
        guard let itemId else { return nil }
        return app.stream.rows.first { $0.id == itemId } ?? app.items(ids: [itemId]).first
    }

    /// The session `id` as the fleet has it, its detail's copy before the snapshot's, while the fleet serves the sessions;
    /// `nil` against an older gateway, before the fleet is read, and for a session it does not list, when the inspector
    /// is as it was.
    private func listed(_ id: String) -> FleetSession? {
        guard let fleet = app.fleet, fleet.servesSessions else { return nil }
        return fleet.sessionDetails[id]?.session ?? fleet.session(id)
    }

    /// Notes that the selection has rested on the session `id` once it has stayed there for `restsFor`; a selection that
    /// has moved to another session, or to none, rests on nothing until then. The task that runs this is the selected
    /// session's: a selection that moves on first cancels it, and the session passed over is never asked for.
    private func rest(on id: String?) async {
        guard rested != id else { return }
        rested = nil
        guard let id else { return }
        do {
            try await app.sleep(Self.restsFor)
        } catch {
            return
        }
        rested = id
    }
}

/// What the inspector shows of a session from its detail (§11, §10.6): its word and its reason as hera gives them
/// (`inspector-word`), two texts read as one element, with `as of {time}` while they are grey, which no colour says alone
/// (§15); then `Last response {time}` over its last response (`inspector-last-response`), drawn as the session's detail
/// draws it (`LastResponseView`), once the detail is read. It scrolls in the room the inspector gives it. It draws the
/// fleet's model and holds nothing of the fleet itself, so every purge of Positron text empties it with the model (C1.6).
private struct InspectorSession: View {
    let app: InboxApp
    let fleet: FleetModel
    let session: FleetSession

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                AtEachTick(fleet: fleet) {
                    if let row {
                        word(row)
                    }
                }
                if let detail = fleet.sessionDetails[session.id] {
                    LastResponseView(
                        app: app, fleet: fleet, sessionId: session.id, detail: detail, identifier: "inspector-last-response")
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal)
            .padding(.vertical, 8)
        }
    }

    /// The session's row as the Fleet shows it (`FleetRow`), for its word, its reason and its grey; `nil` while no snapshot
    /// is held to judge them by.
    private var row: FleetRow? {
        guard let clock = fleet.clock(now: app.now()) else { return nil }
        return FleetRow.make(
            session: session, host: fleet.snapshot?.hosts?.first { $0.host == session.host }, read: nil, readAt: nil,
            clock: clock, timeZone: app.timeZone)
    }

    /// The word, none for a status this build does not know, over the reason, and `as of {time}` while they are grey.
    private func word(_ row: FleetRow) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Group {
                if let word = row.word {
                    Text(verbatim: word)
                        .font(.headline)
                }
                Text(verbatim: row.reason)
                    .font(.body)
            }
            .foregroundStyle(row.grey ? Theme.secondary : .primary)
            if let asOf = row.asOf {
                Text(verbatim: asOf)
                    .font(Theme.meta)
                    .foregroundStyle(Theme.secondary)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("inspector-word")
    }
}
