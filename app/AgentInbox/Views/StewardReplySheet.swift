import AgentInboxCore
import SwiftUI

/// Reply on a steward question (§6.4, §6.9, C3.3, CC-19): the question above, a segmented picker of the letters the steward
/// takes, each with its label beside it, and one field for the condition, which may only narrow the letter. `Send` answers
/// with the letter and the condition, as `<q-id> <letter> <condition>` reaches the steward; it waits for a letter. The
/// condition is kept to one line of at most 300 characters as it is typed, so that the flow never gets one hera would refuse
/// (CC-24): what comes after a line break, or past the 300th code point, is not taken, and nothing is cut inside a character.
/// An empty condition sends the letter alone.
struct StewardReplySheet: View {
    let item: Item
    /// Answers the item with the letter and the condition, `nil` for none.
    let send: @MainActor (_ key: String, _ condition: String?) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var key: String?
    @State private var condition = ""
    @FocusState private var typing: Bool

    /// The longest condition, in code points (CC-24); hera counts no more of a text than its code points.
    private static let conditionLimit = 300

    var body: some View {
        NavigationStack {
            Form {
                if let question = item.ask {
                    Section {
                        Text(verbatim: question)
                            .font(Theme.question)
                    }
                }
                Section {
                    Picker(selection: $key) {
                        ForEach(letters, id: \.key) { option in
                            Text(verbatim: option.key).tag(Optional(option.key))
                        }
                    } label: {
                        EmptyView()
                    }
                    .pickerStyle(.segmented)
                    ForEach(letters, id: \.key) { option in
                        HStack(alignment: .firstTextBaseline, spacing: 8) {
                            Text(verbatim: option.key)
                                .font(.body.monospaced().weight(.semibold))
                            Text(verbatim: option.label ?? option.key)
                        }
                    }
                }
                Section {
                    TextField(text: $condition) {
                        Text(verbatim: Lines.condition)
                    }
                    .focused($typing)
                    .onSubmit(sendIfReady)
                    .accessibilityIdentifier("condition")
                }
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button {
                        dismiss()
                    } label: {
                        Text(verbatim: Lines.cancel)
                    }
                    .keyboardShortcut(.cancelAction)
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(action: sendIfReady) {
                        Text(verbatim: Lines.send)
                    }
                    // ⌘Return sends a reply, as it sends in a chat (§11).
                    .keyboardShortcut(.return, modifiers: .command)
                    .disabled(key == nil)
                }
            }
        }
        // At full height from the start, since the keyboard rises with it: a sheet that grew for the keyboard would move the
        // letters under the finger choosing one.
        .presentationDetents([.large])
        .onChange(of: condition) { _, typed in
            // A key typed into the field reaches no responder of the window's: its edit is presence (CC-16).
            KeyActivity.noted()
            let kept = Self.kept(typed)
            if kept != typed { condition = kept }
        }
        .onAppear { typing = true }
    }

    /// The options the steward takes: the enabled ones, in the producer's order.
    private var letters: [ItemOption] {
        (item.options ?? []).filter(\.enabled)
    }

    private func sendIfReady() {
        guard let key else { return }
        dismiss()
        send(key, condition.isEmpty ? nil : condition)
    }

    /// The part of `typed` that a condition takes: its first line, and of that the whole characters within the first 300 code
    /// points.
    private static func kept(_ typed: String) -> String {
        let line = typed.prefix { !$0.isNewline }
        var points = 0
        var end = line.startIndex
        for index in line.indices {
            points += line[index].unicodeScalars.count
            guard points <= conditionLimit else { break }
            end = line.index(after: index)
        }
        return String(line[..<end])
    }
}
