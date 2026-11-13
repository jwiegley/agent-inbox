import AgentInboxCore
import SwiftUI

/// The command palette (§11), which ⌘K opens: any action the keys take where they were when it opened, any conductor, and any
/// item of the stream by its id or its title, found by the text typed into its field. Return takes the one highlighted, the
/// first found until ↓ or ↑ moves the highlight; a tap takes any. An action is done by the screen or the window that does it
/// once the palette has closed; a conductor opens its chat once hera holds it, as the conductors' screen opens it, or says
/// why it cannot; an item opens its screen, a chat's for a chat, as its row opens it.
///
/// The items are the stream's as the store holds them, a Positron item withheld, so that the palette keeps no Positron text
/// (C1.6, §13.13), and its title is the row's (`RowPresentation`). Views call `Lines` members and compose no text (C11.0).
struct CommandPaletteView: View {
    let app: InboxApp
    /// What the keys did where they were when the palette opened, the screen's commands, then the window's, chosen by a
    /// tap, `screen`, or by Return, `keyboard`, which an answer records as its path.
    let commands: @MainActor (KeyAction, AnswerPath) -> (@MainActor () -> Void)?
    /// Shows an item's screen or a chat, where the window shows what a row opens.
    let open: @MainActor (Destination) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var query = ""
    @State private var highlighted = 0
    /// The fleet's model, made from the pairing's client; `nil` without a pairing, which lists no conductor.
    @State private var conductors: ConductorsModel?
    /// Whether a chat is being opened, so that a second choice opens nothing more.
    @State private var opening = false
    @FocusState private var typing: Bool

    init(
        app: InboxApp, commands: @escaping @MainActor (KeyAction, AnswerPath) -> (@MainActor () -> Void)?,
        open: @escaping @MainActor (Destination) -> Void
    ) {
        self.app = app
        self.commands = commands
        self.open = open
        _conductors = State(initialValue: app.client.map { ConductorsModel(client: $0, offlineLine: { app.offlineLine }) })
    }

    var body: some View {
        let found = found()
        NavigationStack {
            ScrollViewReader { proxy in
                List {
                    if let line = conductors?.line {
                        Text(verbatim: line)
                            .font(.footnote)
                    }
                    section(Lines.actions, found, of: .action)
                    section(Lines.conductors, found, of: .conductor)
                    section(Lines.items, found, of: .item)
                }
                .onChange(of: highlighted) { _, place in
                    if found.indices.contains(place) { proxy.scrollTo(found[place].id) }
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
        .task { await conductors?.load() }
        .onAppear { typing = true }
        .onChange(of: query) {
            highlighted = 0
            // A key typed into the field reaches no responder of the window's: its edit is presence (CC-16).
            KeyActivity.noted()
        }
    }

    /// The field the palette finds by, which takes Return, ↓ and ↑.
    private func field(_ found: [Found]) -> some View {
        TextField(text: $query) {
            Text(verbatim: Lines.search)
        }
        .focused($typing)
        .autocorrectionDisabled()
        .textInputAutocapitalization(.never)
        .submitLabel(.go)
        .onSubmit {
            if found.indices.contains(highlighted) { choose(found[highlighted], by: .keyboard) }
        }
        .onKeyPress(.downArrow) {
            highlighted = min(highlighted + 1, max(found.count - 1, 0))
            return .handled
        }
        .onKeyPress(.upArrow) {
            highlighted = max(highlighted - 1, 0)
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

    /// The section of what was found of `kind`, under `title`, when anything of it was.
    @ViewBuilder
    private func section(_ title: String, _ found: [Found], of kind: Found.Kind) -> some View {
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

    /// What the palette has found for the text in its field, actions first, then conductors, then items; everything while
    /// the field is empty. An action is found by its name, a conductor by its name, and an item by its id, short or whole,
    /// or by its title.
    private func found() -> [Found] {
        let actions = KeyCommands.actions.filter { $0 != .palette && commands($0, .keyboard) != nil }.map(Found.action)
        let fleet = (conductors?.conductors ?? []).map(Found.conductor)
        let items = app.stream.rows.map { item in
            let row = RowPresentation.make(item: item, local: app.local, now: app.now(), timeZone: app.timeZone)
            return Found.item(item, title: row.title)
        }
        return (actions + fleet + items).filter { $0.matches(query) }
    }

    /// Takes `entry`, chosen by a tap, `screen`, or by Return, `keyboard` (ruling on Task 39's pointer path).
    private func choose(_ entry: Found, by path: AnswerPath) {
        switch entry {
        case .action(let action):
            dismiss()
            commands(action, path)?()
        case .conductor(let conductor):
            openChat(with: conductor)
        case .item(let item, _):
            dismiss()
            open(.of(item))
        }
    }

    /// Opens the chat with `conductor` once hera holds it (C3.4), else leaves the palette open with the model's line.
    private func openChat(with conductor: Conductor) {
        guard let conductors, !opening else { return }
        opening = true
        Task {
            let chatId = await conductors.openChat(conductor)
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
    /// An item of the stream, with its row's title.
    case item(Item, title: String)

    enum Kind {
        case action, conductor, item
    }

    var kind: Kind {
        switch self {
        case .action: .action
        case .conductor: .conductor
        case .item: .item
        }
    }

    var id: String {
        switch self {
        case .action(let action): "action-\(KeyCommands.title(of: action))"
        case .conductor(let conductor): "conductor-\(conductor.name)"
        case .item(let item, _): "item-\(item.id)"
        }
    }

    var title: String {
        switch self {
        case .action(let action): KeyCommands.title(of: action)
        case .conductor(let conductor): conductor.name
        case .item(_, let title): title
        }
    }

    /// What shows under the title: a conductor's line, and an item's id.
    var detail: String? {
        switch self {
        case .action: nil
        case .conductor(let c): Lines.conductor(role: c.role, host: c.host, running: c.running)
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
