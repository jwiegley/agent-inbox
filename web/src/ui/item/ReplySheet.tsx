// The one-line text sheet (S6.4, S6.9, C3.3; the design, section 8): a
// Reply, which the router types into the question's free-text row, or the
// text of a No, then chat. The question above the field, as John read it;
// over the field of a No, then chat what it asks for; under it the one-line
// hint and, where a Send was refused, why, the device's line or hera's as it
// stands, which a reader of the page hears as it comes. ReplySheet.swift,
// carried as a drawing: what the sheet holds and what its Send does is
// core's (item/sheets.ts).
//
// The field is a text area, since 2,000 characters do not fit a line, and it
// keeps a pasted line break as it came: the break reaches the rule that
// refuses it with every character kept, and is never stripped. Its text is
// the sheet's own value, written back where the value differs from what was
// typed, so that what John sees is what is sent. Return in the field is a
// line break; Cmd-Return, Ctrl-Return and Send send, and Escape and Cancel
// close the sheet with the text kept. While a Send is out the field takes no
// typing, so that the text on screen is the one on its way.
//
// hera's question whether a text goes as a command stands in the place of
// the line, with its Yes and its No.
import type { VNode } from "preact";
import type { TextSheet } from "../../core/item/sheets";
import * as L from "../../core/lines";
import { signalOf } from "../cells";
import { Button } from "../look/Button";
import { Sheet, sendsFromField } from "./Sheet";

export interface ReplySheetProps {
  // Which of the two it is: a Reply, or a No, then chat.
  kind: "reply" | "no-then-chat";
  // The sheet's value.
  sheet: TextSheet;
  // The question of the version on screen; null for an item that asks none.
  question: string | null;
  // The control that opened the sheet.
  opener: HTMLElement | null;
  // Send, Cmd-Return and Ctrl-Return.
  onSend: () => void;
  // John's answer to hera's question whether the text goes as a command.
  onCommand: (yes: boolean) => void;
  // Cancel, Escape, the scrim and the close button: the sheet closes, the text kept.
  onCancel: () => void;
}

export function ReplySheet({ kind, sheet, question, opener, onSend, onCommand, onCancel }: ReplySheetProps): VNode {
  const state = signalOf(sheet.state).value;
  const chat = kind === "no-then-chat";
  const fieldId = "sheet-text-" + kind, hintId = "sheet-hint-" + kind;
  // A Reply's field is named by its word; a No, then chat's by the prompt over it.
  const name = chat ? undefined : L.reply;
  const refused = !state.asksCommand && state.line !== null;
  // The text as the field has it is the sheet's to take; what the sheet kept of it is what the field shows.
  const typed = (event: Event): void => {
    const field = event.currentTarget;
    if (!(field instanceof HTMLTextAreaElement)) return;
    sheet.type(field.value);
    const kept = sheet.state.get().text;
    if (field.value !== kept) field.value = kept;
  };
  const keyed = (event: KeyboardEvent): void => {
    if (!sendsFromField(event)) return;
    event.preventDefault();
    onSend();
  };
  return (
    <Sheet kind={kind} title={chat ? L.chatAfterNo : L.reply} opener={opener} focus="sheet-text" onClose={onCancel} actions={[
      <Button key="cancel" testid="sheet-cancel" onClick={onCancel}>{L.cancel}</Button>,
      <Button key="send" variants={["primary"]} testid="sheet-send" disabled={state.text === ""} busy={state.sending} onClick={onSend}>{L.send}</Button>,
    ]}>
      <div class="item-sheet">
        {question !== null && <p class="quote" data-testid="sheet-question">{question}</p>}
        <div class="item-sheet-field">
          {chat && <label class="field-label" for={fieldId} data-testid="sheet-prompt">{L.noThenChatPrompt}</label>}
          <textarea class="field" id={fieldId} data-testid="sheet-text" rows={3} value={state.text} readOnly={state.sending} aria-label={name} aria-describedby={hintId}
            aria-invalid={refused ? "true" : undefined} aria-busy={state.sending ? "true" : undefined} onInput={typed} onKeyDown={keyed} />
          <p class="field-label" id={hintId} data-testid="sheet-hint">{L.oneLineHint}</p>
          {refused && <p class="field-status" data-tone="danger" role="status" data-testid="sheet-line">{state.line}</p>}
        </div>
        {state.asksCommand && (
          <div class="quote" data-tone="attention">
            <p role="status" data-testid="sheet-command">{state.line ?? L.sendAsCommand}</p>
            <div class="item-sheet-acts">
              <Button testid="sheet-command-yes" onClick={() => onCommand(true)}>{L.yes}</Button>
              <Button testid="sheet-command-no" onClick={() => onCommand(false)}>{L.no}</Button>
            </div>
          </div>
        )}
      </div>
    </Sheet>
  );
}
