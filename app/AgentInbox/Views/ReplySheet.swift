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
/// an Undo put back is there when the sheet opens again (§9.5). Send awaits the flow: a Reply goes as a held Reply, and a No,
/// then chat's text as a held Chat (`AnswerFlow.heldChat(on:text:asCommand:)`), which, when hera asks whether a text whose
/// first non-blank character is `!` or `/` goes as a command, asks John `Send as a command?` and goes again on Yes; the
/// line under the field, which would repeat the question, is cleared as the question is asked, so that it is gone however
/// the question closes: its Cancel, a tap outside its popover, Escape (M12, R8). Once hera holds the write the sheet closes
/// and says so (`sent`), with the chat hera names for a No, then chat; after an outcome the device cannot tell
/// (`uncertain`) it closes and says nothing, since the text may have been typed, and the strip and the item say Uncertain
/// (M16), as it does on hera's replay of a write whose receipt is final and keeps the text, the receipt's line on the
/// strip (R1); anything else keeps it open on the draft's line, hera's as it stands, `placeholder_text`, `use_answer_bar`
/// and a control's `Confirm: {effect}.` among them, for which the sheet asks nothing, since a control goes by the
/// steward's chat (C3.3), which VoiceOver hears as it appears (M12). After hera's `Item changed: look again.` the flow reads
/// the item again, and the sheet shows and sends against the item as it then stands, the text kept
/// (`AnswerFlow.sheetItem(for:)`). While the send is out
/// the field takes no typing, so that the text on screen is the one on its way (S3, M19); Cancel still closes the sheet,
/// and the strip then says what became of the send.
///
/// The sheet holds its text in its own state, so a sheet on a Positron item does not outlive a purge of Positron text: the
/// screen that opened it closes it at the background, the Mac's idle purge and its screen's lock
/// (`InboxApp.sheetClosesAtPurge(on:)`, `forgetsPositronText`), and the flow drops the draft (C1.6, §13.13).
struct ReplySheet: View {
    let item: Item
    let form: SheetDraft.Form
    let flow: AnswerFlow
    /// The write is held: `chatId` is the chat a No, then chat opened, `nil` for a Reply.
    let sent: @MainActor (_ chatId: String?) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    @State private var sending = false
    /// Whether hera took the sheet's write and the sheet is closing: it sends nothing more while it goes.
    @State private var taken = false
    /// Whether hera asked whether the No, then chat's text goes as a command (C11.1 `confirm_command`).
    @State private var askingCommand = false
    @FocusState private var typing: Bool
    /// Names this sheet's Send to the menu bar's command, so that it is one value while the sheet is up.
    @State private var sendToken = UUID()

    var body: some View {
        // The item as it stands: the one the sheet opened on, or hera's copy read again after `item_changed`.
        let item = flow.sheetItem(for: item)
        return NavigationStack {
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
                    // The field writes John's own edits, each a key press, since a key typed into a field reaches no
                    // responder of the window's (`notingKeys`, CC-16); the draft `onAppear` puts there is none.
                    TextField(text: $text.notingKeys, axis: .vertical) {
                        Text(verbatim: placeholder)
                    }
                    .lineLimit(1...4)
                    .typedAsWrittenOnTheMac()
                    .focused($typing)
                    .disabled(sending)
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
                        Task { await send(asCommand: false) }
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
        .confirmationDialog(Text(verbatim: Lines.sendAsCommand), isPresented: $askingCommand, titleVisibility: .visible) {
            Button {
                Task { await send(asCommand: true) }
            } label: {
                Text(verbatim: Lines.yes)
            }
            Button(role: .cancel) {
                // Nothing to clear: the question's line went as it was asked (R8).
            } label: {
                Text(verbatim: Lines.cancel)
            }
        }
        // ⌘Return is the menu bar's Send, which sends by the sheet's while it is up with text to send (`SheetSend`), and
        // no longer once its write is taken: a repeat of the key while the sheet goes would send the text again, and the
        // refusal of that would keep the text just sent as a draft.
        .focusedSceneValue(
            \.sheetSend,
            text.isEmpty || sending || taken ? nil : SheetSend(token: sendToken) { Task { await send(asCommand: false) } })
        // At full height from the start, since the keyboard rises with it.
        .presentationDetents([.large])
        .onChange(of: text) { _, typed in flow.keepTyping(typed, for: item, form: form) }
        // The draft's line is the only word of a refused Send in the sheet: VoiceOver hears it as it appears (§15; M12).
        .onChange(of: line) { _, shown in
            if let shown { AccessibilityNotification.Announcement(shown).post() }
        }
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

    /// Sends the text through the flow, a No, then chat's `asCommand` once John has said Yes to `Send as a command?`, and
    /// closes the sheet once hera holds it.
    private func send(asCommand: Bool) async {
        guard !text.isEmpty, !sending, !taken else { return }
        sending = true
        defer { sending = false }
        let item = flow.sheetItem(for: item)
        let chatId: String?
        let result: FlowResult
        switch form {
        case .reply:
            result = await flow.reply(item, text: text)
            chatId = nil
        case .noThenChat:
            let held = await flow.heldChat(on: item, text: text, asCommand: asCommand)
            askingCommand = held.asksCommand
            // The question is the dialog's: the draft's line would repeat it under the field, and stay after it (R8).
            if held.asksCommand { flow.clearSheetLine(of: item.id) }
            result = held.result
            chatId = held.chatId
        }
        switch result {
        case .held:
            taken = true
            dismiss()
            sent(chatId)
        case .uncertain:
            taken = true
            dismiss()
        case .queued, .refused:
            break
        }
    }
}
