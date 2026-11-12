import AgentInboxCore
import SwiftUI

/// The one-line text sheet (§6.4, §6.9, C3.3, CC-50): a Reply via `router-text`, which the router types into the question's
/// free-text row, or the text of a No, then chat. The question above, and a permission dialog's command whole in SF Mono;
/// one field, with the one-line hint and the draft's line under it.
///
/// The field is vertical, as the composer's is (`ComposerView`): it is backed by a text view, which keeps a pasted or dictated
/// line break as it came, where a one-line field would turn it into a space by itself, so that the break reaches
/// `ReplyText.refusal` and is refused at Send with every character kept (Review Focus 1). Return in the field is a line
/// break; only ⌘Return and Send send, and Esc cancels.
///
/// The text is the flow's (`AnswerFlow.sheetDraft(for:form:)`, `keepTyping`), so that an unsent text, a refused one or one
/// an Undo put back is there when the sheet opens again (§9.5). Send awaits the flow: once hera holds the write the sheet
/// closes and says so (`sent`), with the chat hera names for a No, then chat; anything else keeps it open on the draft's line.
struct ReplySheet: View {
    let item: Item
    let form: SheetDraft.Form
    let flow: AnswerFlow
    /// The write is held: `chatId` is the chat a No, then chat opened, `nil` for a Reply.
    let sent: @MainActor (_ chatId: String?) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    @State private var sending = false
    @FocusState private var typing: Bool

    var body: some View {
        NavigationStack {
            Form {
                if item.ask != nil || item.command != nil {
                    Section {
                        if let question = item.ask {
                            Text(verbatim: question)
                                .font(Theme.question)
                        }
                        if let command = item.command {
                            Text(verbatim: command.text)
                                .font(Theme.mono)
                        }
                    }
                }
                Section {
                    TextField(text: $text, axis: .vertical) {
                        Text(verbatim: placeholder)
                    }
                    .lineLimit(1...4)
                    .focused($typing)
                    .accessibilityIdentifier("reply-field")
                } footer: {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(verbatim: Lines.oneLineHint)
                        if let line {
                            Text(verbatim: line)
                                .accessibilityIdentifier("reply-line")
                        }
                    }
                }
            }
            // The sheet as one container the UI tests find, whose field, Send and line keep their own identifiers.
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("reply-sheet")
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
                    Button {
                        Task { await send() }
                    } label: {
                        Text(verbatim: Lines.send)
                    }
                    // ⌘Return sends, as it sends in a chat (§11); Return alone is a line break in the field.
                    .keyboardShortcut(.return, modifiers: .command)
                    .disabled(text.isEmpty || sending)
                    .accessibilityIdentifier("reply-send")
                }
            }
        }
        // At full height from the start, since the keyboard rises with it.
        .presentationDetents([.large])
        .onChange(of: text) { _, typed in flow.keepTyping(typed, for: item, form: form) }
        .onAppear {
            text = flow.sheetDraft(for: item, form: form)?.text ?? ""
            typing = true
        }
    }

    /// The field's placeholder: `Reply`, or the No, then chat sheet's prompt.
    private var placeholder: String {
        switch form {
        case .reply: Lines.reply
        case .noThenChat: Lines.noThenChatPrompt
        }
    }

    /// Why the draft was not sent, the device's line or the gateway's as it stands, `nil` for none.
    private var line: String? {
        guard let draft = flow.sheetDrafts[item.id], draft.form == form else { return nil }
        return draft.line
    }

    /// Sends the text through the flow, and closes the sheet once hera holds it.
    private func send() async {
        guard !text.isEmpty, !sending else { return }
        sending = true
        defer { sending = false }
        let chatId: String?
        let result: FlowResult
        switch form {
        case .reply:
            result = await flow.reply(item, text: text)
            chatId = nil
        case .noThenChat:
            let held = await flow.heldChat(on: item, text: text, asCommand: false)
            result = held.result
            chatId = held.chatId
        }
        guard case .held = result else { return }
        dismiss()
        sent(chatId)
    }
}
