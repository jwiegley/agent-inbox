import AgentInboxCore
import SwiftUI

/// The filter sheet (§5.5): the stream narrowed by kind, host, group, steward or topic, or to risky items. Each choice applies
/// at once, so that the rows behind the sheet follow it, and a filter that narrows nothing is none. The kinds are the four the
/// contracts list and any other the stream holds; the hosts, groups, stewards and topics are those of the stream's items, as
/// the gateway sent them, read from the store as the sheet opens, unfiltered. A read that fails shows
/// `Lines.storeCouldNotBeRead` for 2 s, and the kinds alone (ruling on Task 32's reads, Task 35b). The filter bar then says
/// what the filter hides (`StreamModel.filterBar`).
struct FilterSheet: View {
    let app: InboxApp
    @Environment(\.dismiss) private var dismiss
    /// The items in the stream, which the choices come from.
    @State private var items: [Item] = []
    /// The line shown for 2 s when the items cannot be read.
    @State private var notice = TransientLine()

    private var stream: StreamModel {
        app.stream
    }

    /// The filter that narrows nothing.
    private static let none = StreamFilter(kinds: [], host: nil, group: nil, steward: nil, topic: nil, riskyOnly: false)
    private static let knownKinds: [ItemKind] = [.poll, .yesno, .chat, .notice]

    var body: some View {
        NavigationStack {
            List {
                Section {
                    ForEach(kinds, id: \.rawValue) { kind in
                        choice(Self.none.with { $0.kinds = [kind] }.label, selected: filter.kinds.contains(kind)) {
                            $0.kinds.formSymmetricDifference([kind])
                        }
                    }
                } header: {
                    Text(verbatim: Lines.kind)
                }
                pick(Lines.host, values(\.host), \.host, identifier: { "host-\($0)" })
                pick(Lines.group, values(\.group), \.group)
                pick(Lines.steward, values(\.steward), \.steward)
                pick(Lines.topic, values(\.topic), \.topic, label: { topic in Self.none.with { $0.topic = topic }.label })
                Section {
                    Toggle(isOn: Binding(get: { filter.riskyOnly }, set: { on in change { $0.riskyOnly = on } })) {
                        Text(verbatim: Lines.riskyOnly)
                    }
                }
                if let line = notice.text {
                    Text(verbatim: line)
                        .font(.footnote)
                }
            }
            .navigationTitle(Text(verbatim: Lines.filter))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button { dismiss() } label: { Text(verbatim: Lines.done) }
                }
            }
        }
        .onAppear(perform: read)
    }

    /// The stream's items from the store, or the 2 s line when they cannot be read.
    private func read() {
        do {
            items = try app.store.unreadItems()
        } catch {
            notice.show(Lines.storeCouldNotBeRead, sleep: app.sleep)
        }
    }

    /// The filter on the stream, or the one that narrows nothing.
    private var filter: StreamFilter {
        stream.filter ?? Self.none
    }

    /// The kinds to choose from: the contracts' four, then any other the stream holds, by name.
    private var kinds: [ItemKind] {
        Self.knownKinds + Set(items.map(\.kind)).filter { !$0.isKnown }.sorted { $0.rawValue < $1.rawValue }
    }

    /// The values the stream's items hold at `path`, each once, by name.
    private func values(_ path: KeyPath<Asker, String?>) -> [String] {
        Set(items.compactMap { $0.asker[keyPath: path] }).sorted()
    }

    private func values(_ path: KeyPath<Asker, String>) -> [String] {
        Set(items.map { $0.asker[keyPath: path] }).sorted()
    }

    /// A section of one-of choices, left out when the stream holds no value for it: a choice taken again is let go. A host's
    /// button carries the identifier `host-<host>`, and a choice with no `identifier` none.
    @ViewBuilder
    private func pick(
        _ title: String, _ values: [String], _ part: WritableKeyPath<StreamFilter, String?>,
        label: @escaping (String) -> String = { $0 }, identifier: ((String) -> String)? = nil
    ) -> some View {
        if !values.isEmpty {
            Section {
                ForEach(values, id: \.self) { value in
                    let button = choice(label(value), selected: filter[keyPath: part] == value) {
                        $0[keyPath: part] = $0[keyPath: part] == value ? nil : value
                    }
                    if let identifier {
                        button.accessibilityIdentifier(identifier(value))
                    } else {
                        button
                    }
                }
            } header: {
                Text(verbatim: title)
            }
        }
    }

    /// A choice's row, with a check mark while it is taken.
    private func choice(_ label: String, selected: Bool, toggle: @escaping (inout StreamFilter) -> Void) -> some View {
        Button {
            change(toggle)
        } label: {
            HStack {
                Text(verbatim: label)
                Spacer()
                Image(systemName: "checkmark")
                    .opacity(selected ? 1 : 0)
                    .accessibilityHidden(true)
            }
            .contentShape(Rectangle())
        }
        .foregroundStyle(.primary)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    /// Puts the filter `change` makes on the stream, or none when it narrows nothing.
    private func change(_ change: (inout StreamFilter) -> Void) {
        var changed = filter
        change(&changed)
        stream.filter = changed == Self.none ? nil : changed
    }
}

extension StreamFilter {
    /// This filter with `change` made to it. The sheet names a kind or a topic by the `label` of a filter of that part alone,
    /// `POLL` or `+ingest`, so that the sheet and the filter bar name a choice alike.
    fileprivate func with(_ change: (inout StreamFilter) -> Void) -> StreamFilter {
        var changed = self
        change(&changed)
        return changed
    }
}
