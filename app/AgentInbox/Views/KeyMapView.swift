import AgentInboxCore
import SwiftUI

/// The key map (§11), which `?` shows: each row of `KeyMap.rows`, its keys over what they do, read by VoiceOver as one.
/// Done, or Escape, closes it. Views call `Lines` members and `KeyMap`'s table, and compose no text (C11.0).
struct KeyMapView: View {
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List(Array(KeyMap.rows.enumerated()), id: \.offset) { _, row in
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: row.keys)
                        .font(.body.weight(.semibold))
                    Text(verbatim: row.action)
                        .font(.subheadline)
                        .foregroundStyle(Theme.secondary)
                }
                .padding(.vertical, 2)
                .accessibilityElement(children: .combine)
            }
            .navigationTitle(Text(verbatim: Lines.keyMap))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button {
                        dismiss()
                    } label: {
                        Text(verbatim: Lines.done)
                    }
                    .keyboardShortcut(.cancelAction)
                }
            }
        }
    }
}
