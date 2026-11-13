import AgentInboxCore
import SwiftUI

/// The chat's composer (§7.2): one field that grows to six lines as John writes, and Send beside it, the primary control once
/// the field holds text. Dictation is the keyboard's own microphone, one tap away. The field keeps John's text as he wrote
/// it; what hera would refuse, the chat's model refuses before anything goes (`ChatModel.send()`). Whether the field is
/// focused, John writing, is the chat screen's (`composing`), which collapses its pinned questions meanwhile.
struct ComposerView: View {
    @Binding var draft: String
    let composing: FocusState<Bool>.Binding
    let send: @MainActor () -> Void

    var body: some View {
        HStack(alignment: .bottom, spacing: 8) {
            TextField(text: $draft, axis: .vertical) {
                Text(verbatim: Lines.message)
            }
            .lineLimit(1...6)
            .focused(composing)
            .padding(.horizontal, 14)
            .padding(.vertical, 11)
            .frame(minHeight: 44)
            .background(.fill.tertiary, in: .rect(cornerRadius: 22))
            // The field is a line of text tall, its capsule 44 pt: a tap anywhere on the capsule puts John in the field (§15).
            .contentShape(.rect(cornerRadius: 22))
            .simultaneousGesture(TapGesture().onEnded { composing.wrappedValue = true })
            // A key typed into the field reaches no responder of the window's: its edit is presence (CC-16).
            .onChange(of: draft) { KeyActivity.noted() }
            .accessibilityIdentifier("composer")
            Button(action: send) {
                Label {
                    Text(verbatim: Lines.send)
                } icon: {
                    Image(systemName: "arrow.up")
                }
                .labelStyle(.iconOnly)
                .font(.body.weight(.semibold))
                .frame(width: 30, height: 30)
            }
            .buttonStyle(.borderedProminent)
            .buttonBorderShape(.circle)
            .disabled(draft.isEmpty)
            .accessibilityIdentifier("send")
        }
    }
}
