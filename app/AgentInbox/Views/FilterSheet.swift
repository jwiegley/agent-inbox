import AgentInboxCore
import SwiftUI

/// The filter sheet (§5.5): the stream narrowed by kind, host, group, steward or topic, or to risky items. Each choice applies
/// at once, so that the rows behind the sheet follow it, and a filter that narrows nothing is none. The kinds are the four the
/// contracts list and any other the stream holds; the hosts, groups, stewards and topics are those of the stream's items, as
/// the gateway sent them. The filter bar then says what the filter hides (`StreamModel.filterBar`).
struct FilterSheet: View {
    let stream: StreamModel
    /// The items in the stream, which the choices come from.
    let items: [Item]
    @Environment(\.dismiss) private var dismiss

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
            }
            .navigationTitle(Text(verbatim: Lines.filter))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button { dismiss() } label: { Text(verbatim: Lines.done) }
                }
            }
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
    /// button carries the identifier `host-<host>`.
    @ViewBuilder
    private func pick(
        _ title: String, _ values: [String], _ part: WritableKeyPath<StreamFilter, String?>,
        label: @escaping (String) -> String = { $0 }, identifier: ((String) -> String)? = nil
    ) -> some View {
        if !values.isEmpty {
            Section {
                ForEach(values, id: \.self) { value in
                    choice(label(value), selected: filter[keyPath: part] == value) {
                        $0[keyPath: part] = $0[keyPath: part] == value ? nil : value
                    }
                    .accessibilityIdentifier(identifier?(value) ?? "")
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
