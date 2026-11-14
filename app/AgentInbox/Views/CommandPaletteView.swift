import AgentInboxCore
import SwiftUI

/// The command palette (§11), which ⌘K opens: any action the keys take where they were when it opened, any conductor, any
/// session of the fleet, and any item of the stream by its id or its title, found by the text typed into its field. Return
/// takes the one highlighted, the first found until ↓ or ↑ moves the highlight; a tap takes any. The highlight is held
/// by the entry's id (`PaletteHighlight`), so that what the fleet's read lists before an entry never moves Return to
/// another one. An action is done by the
/// screen or the window that does it once the palette has closed; a conductor opens its chat once hera holds it
/// (`FleetModel.openChat(session:)`), or the palette stays open and the model's line says why it cannot; a session opens
/// its detail; an item opens its screen, a chat's for a chat, as its row opens it.
///
/// The conductors and the sessions are the fleet's as its model holds them (`InboxApp.fleet`): the palette is a fleet view
/// (`showsFleet`), so the snapshot is read as it opens, and without a pairing it lists neither. The sessions show only
/// while the snapshot serves them, which an older gateway's does not (C3.7 "An older gateway"). The palette draws the
/// model and holds nothing of the fleet itself, so a session's title, a Positron session's too, goes with the model at
/// every purge of Positron text (C1.6, §13.13). The items are the stream's as the store holds them, a Positron item
/// withheld, so that the palette keeps no Positron text of its own, and an item's title is its row's (`RowPresentation`).
/// Views call `Lines` members and compose no text (C11.0).
struct CommandPaletteView: View {
    let app: InboxApp
    /// What the keys did where they were when the palette opened, the screen's commands, then the window's, chosen by a
    /// tap, `screen`, or by Return, `keyboard`, which an answer records as its path.
    let commands: @MainActor (KeyAction, AnswerPath) -> (@MainActor () -> Void)?
    /// Shows an item's screen or a chat, where the window shows what a row opens.
    let open: @MainActor (Destination) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var query = ""
    /// The entry Return takes, held by its id (`PaletteHighlight`).
    @State private var highlight = PaletteHighlight()
    /// Whether a chat is being opened, so that a second choice opens nothing more.
    @State private var opening = false
    @FocusState private var typing: Bool

    var body: some View {
        let found = found()
        let ids = found.map(\.id)
        // Where the highlighted entry stands in what is found now, resolved at each drawing.
        let highlighted = highlight.place(in: ids)
        NavigationStack {
            ScrollViewReader { proxy in
                List {
                    if let line = app.fleet?.line {
                        Text(verbatim: line)
                            .font(.footnote)
                    }
                    section(Lines.actions, found, of: .action, highlighted: highlighted)
                    section(Lines.conductors, found, of: .conductor, highlighted: highlighted)
                    section(Lines.sessions, found, of: .session, highlighted: highlighted)
                    section(Lines.items, found, of: .item, highlighted: highlighted)
                }
                .onChange(of: highlight.id) { _, id in
                    if let id { proxy.scrollTo(id) }
                }
            }
            .safeAreaBar(edge: .top) { field(found) }
            .navigationTitle(Text(verbatim: Lines.commandPalette))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button {
                        dismiss()
                    } label: {
                        Text(verbatim: Lines.cancel)
                    }
                    .keyboardShortcut(.cancelAction)
                }
            }
        }
        .showsFleet(app, .fleet)
        .onAppear { typing = true }
        // What is found, or the text it is found by, changed: a new text highlights the first found, and the same text
        // keeps the entry that was highlighted wherever the fleet's arrival has moved it.
        .onChange(of: Finding(query: query, ids: ids), initial: true) { _, finding in
            highlight.found(finding.ids, for: finding.query)
        }
    }

    /// What the highlight follows: the text in the field and the ids of what it finds.
    private struct Finding: Equatable {
        let query: String
        let ids: [String]
    }

    /// The field the palette finds by, which takes Return, ↓ and ↑.
    private func field(_ found: [Found]) -> some View {
        TextField(text: $query.notingKeys) {
            Text(verbatim: Lines.search)
        }
        .focused($typing)
        .autocorrectionDisabled()
        .textInputAutocapitalization(.never)
        .submitLabel(.go)
        .onSubmit {
            if let place = highlight.place(in: found.map(\.id)) { choose(found[place], by: .keyboard) }
        }
        .onKeyPress(.downArrow) {
            highlight.move(down: true, in: found.map(\.id))
            return .handled
        }
        .onKeyPress(.upArrow) {
            highlight.move(down: false, in: found.map(\.id))
            return .handled
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 11)
        .frame(minHeight: 44)
        .background(.fill.tertiary, in: .rect(cornerRadius: 22))
        .padding(.horizontal)
        .padding(.bottom, 8)
        .accessibilityIdentifier("palette-field")
    }

    /// The section of what was found of `kind`, under `title`, when anything of it was; the entry at `highlighted` in
    /// `found` is the one Return takes.
    @ViewBuilder
    private func section(_ title: String, _ found: [Found], of kind: Found.Kind, highlighted: Int?) -> some View {
        let places = found.indices.filter { found[$0].kind == kind }
        if !places.isEmpty {
            Section {
                ForEach(places, id: \.self) { place in
                    row(found[place], highlighted: place == highlighted)
                }
            } header: {
                Text(verbatim: title)
            }
        }
    }

    private func row(_ entry: Found, highlighted: Bool) -> some View {
        Button {
            choose(entry, by: .screen)
        } label: {
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: entry.title)
                    .foregroundStyle(Color.primary)
                if let detail = entry.detail {
                    Text(verbatim: detail)
                        .font(Theme.meta)
                        .foregroundStyle(Theme.secondary)
                }
            }
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            .contentShape(Rectangle())
        }
        .listRowBackground(highlighted ? Color.accentColor.opacity(0.15) : nil)
        .accessibilityAddTraits(highlighted ? .isSelected : [])
        .accessibilityIdentifier("palette-\(entry.id)")
        .id(entry.id)
    }

    // MARK: What it finds

    /// What the palette has found for the text in its field, actions first, then conductors, then sessions, then items;
    /// everything while the field is empty. An action is found by its name, a conductor by its name, a session by its
    /// title, or by its id when it has none, and an item by its id, short or whole, or by its title. The conductors are
    /// the snapshot's, and the sessions too while it serves them (C3.7).
    private func found() -> [Found] {
        let actions = KeyCommands.actions.filter { $0 != .palette && commands($0, .keyboard) != nil }.map(Found.action)
        let snapshot = app.fleet?.snapshot
        let conductors = (snapshot?.conductors ?? []).map(Found.conductor)
        let sessions = (snapshot?.sessions ?? []).map(Found.session)
        let items = app.stream.rows.map { item in
            let row = RowPresentation.make(item: item, local: app.local, now: app.now(), timeZone: app.timeZone)
            return Found.item(item, title: row.title)
        }
        return (actions + conductors + sessions + items).filter { $0.matches(query) }
    }

    /// Takes `entry`, chosen by a tap, `screen`, or by Return, `keyboard` (ruling on Task 39's pointer path).
    private func choose(_ entry: Found, by path: AnswerPath) {
        switch entry {
        case .action(let action):
            dismiss()
            commands(action, path)?()
        case .conductor(let conductor):
            openChat(with: conductor)
        case .session(let session):
            dismiss()
            open(.session(session.id))
        case .item(let item, _):
            dismiss()
            open(.of(item))
        }
    }

    /// Opens the chat with `conductor` once hera holds it (C3.4; `FleetModel.openChat(session:)`), else leaves the palette
    /// open with the model's line.
    private func openChat(with conductor: Conductor) {
        guard let fleet = app.fleet, !opening else { return }
        opening = true
        Task {
            let chatId = await fleet.openChat(session: conductor.sessionId)
            opening = false
            guard let chatId else { return }
            dismiss()
            open(.chat(chatId))
        }
    }
}

/// One thing the palette found.
private enum Found: Identifiable {
    case action(KeyAction)
    case conductor(Conductor)
    /// A session of the fleet, as the snapshot lists it.
    case session(FleetSession)
    /// An item of the stream, with its row's title.
    case item(Item, title: String)

    enum Kind {
        case action, conductor, session, item
    }

    var kind: Kind {
        switch self {
        case .action: .action
        case .conductor: .conductor
        case .session: .session
        case .item: .item
        }
    }

    var id: String {
        switch self {
        case .action(let action): "action-\(KeyCommands.title(of: action))"
        case .conductor(let conductor): "conductor-\(conductor.name)"
        case .session(let session): "session-\(session.id)"
        case .item(let item, _): "item-\(item.id)"
        }
    }

    var title: String {
        switch self {
        case .action(let action): KeyCommands.title(of: action)
        case .conductor(let conductor): conductor.name
        case .session(let session): session.title ?? session.id
        case .item(_, let title): title
        }
    }

    /// What shows under the title: a conductor's line, a session's host, and an item's id.
    var detail: String? {
        switch self {
        case .action: nil
        case .conductor(let c): Lines.conductor(role: c.role, host: c.host, running: c.running)
        case .session(let session): session.host
        case .item(let item, _): item.id
        }
    }

    /// Whether `query` finds this: everything for an empty one; else its title, or an item's id, holds it, in any case.
    func matches(_ query: String) -> Bool {
        guard !query.isEmpty else { return true }
        if title.localizedCaseInsensitiveContains(query) { return true }
        if case .item(let item, _) = self { return item.id.localizedCaseInsensitiveContains(query) }
        return false
    }
}
