// The one-line text sheet (S6.4, S6.9, C3.3; the design, section 8): a
// Reply, which the router types into the question's free-text row, or the
// text of a No, then chat. The question above the field, as John read it;
// over the field of a No, then chat what it asks for; under it the one-line
// hint and, where a Send was refused, why, the device's line or hera's as it
// stands, which a reader of the page hears as it comes, since the region it
// comes into stands in the sheet from the start. What the sheet holds and
// what its Send does is core's (item/sheets.ts).
//
// One text is not held to one line: his own words on a poll of suggested
// replies (`Submit custom response`; CC-234, CC-239), which go into the
// session as a chat's message. They have the composer's rule and its line
// breaks (`replyRefusalOn` of core/item/replyText.ts), and all else here is
// as for any Reply.
//
// The field is a text area, since 2,000 characters do not fit a line, and it
// keeps a pasted line break as it came: the break reaches the rule that
// refuses it with every character kept, and is never stripped. Its text is
// the sheet's own value, written back where the value differs from what was
// typed, so that what John sees is what is sent. Return in the field sends,
// as a press on Send does (John's J115, of 2026-12-02: the text is one line
// by rule, and a phone has no Cmd-Return; returnSends.ts): the field hears
// that one key itself, and tells a phone's keyboard that its Return is
// Send. Shift-Return is a line break, which Send then refuses with its
// line, as it refuses a pasted one, where the text is one line by rule.
// Cmd-Return and Ctrl-Return send too, from anywhere in the sheet, by the
// page's one key listener (ui/keys.ts), and Escape and Cancel close the
// sheet with the text kept. While a Send is out the field takes no typing,
// so that the text on screen is the one on its way.
//
// The field can hold a Positron item's typed words, which are never
// written to a store (J40): it says `autocomplete="off"`, so that the
// browser keeps nothing of it either with the entry it saves for a tab's
// restore (W5's fix wave, X16). Its spell checking and its capitals stay the
// browser's, since John writes sentences here. What this rests on, and how
// far it is measured, is said at the chat's composer (ui/chat/Composer.tsx).
//
// hera's question whether a text goes as a command stands in the place of
// the line, with its Yes and its No.
import type { VNode } from "preact";
import type { TextSheet } from "../../core/item/sheets";
import * as L from "../../core/lines";
import { signalOf } from "../cells";
import { Button } from "../look/Button";
import { returnStep } from "./returnSends";
import { Sheet } from "./Sheet";

export interface ReplySheetProps {
  // Which of the two it is: a Reply, or a No, then chat.
  kind: "reply" | "no-then-chat";
  // The sheet's value.
  sheet: TextSheet;
  // The question of the version on screen; null for an item that asks none.
  question: string | null;
  // The control that opened the sheet.
  opener: HTMLElement | null;
  // Send: the button's press (`screen`), and Return in the field (`keyboard`). Cmd-Return and Ctrl-Return are the page's key listener's, which
  // asks the screen for the same by the key. A key sends no risky form of the item's screen (item/screenModel.ts, `answerWords`).
  onSend: (path: "screen" | "keyboard") => void;
  // John's answer to hera's question whether the text goes as a command.
  onCommand: (yes: boolean) => void;
  // Cancel, Escape, the scrim and the close button: the sheet closes, the text kept.
  onCancel: () => void;
}

export function ReplySheet({ kind, sheet, question, opener, onSend, onCommand, onCancel }: ReplySheetProps): VNode {
  const state = signalOf(sheet.state).value;
  const chat = kind === "no-then-chat";
  const fieldId = "sheet-text-" + kind, hintId = "sheet-hint-" + kind, lineId = "sheet-line-" + kind;
  // A Reply's field is named by its word; a No, then chat's by the prompt over it.
  const name = chat ? undefined : L.reply;
  const refused = !state.asksCommand && state.line !== null;
  // Whether the Send button can be pressed in this drawing, by which Return in the field sends or does nothing (returnSends.ts).
  const canSend = state.text !== "" && !state.sending;
  const keyed = (event: KeyboardEvent): void => {
    const step = returnStep(event, canSend);
    if (step === "leave") return;
    event.preventDefault();
    if (step === "send") onSend("keyboard");
  };
  // The text as the field has it is the sheet's to take; what the sheet kept of it is what the field shows.
  const typed = (event: Event): void => {
    const field = event.currentTarget;
    if (!(field instanceof HTMLTextAreaElement)) return;
    sheet.type(field.value);
    const kept = sheet.state.get().text;
    if (field.value !== kept) field.value = kept;
  };
  return (
    <Sheet kind={kind} title={chat ? L.chatAfterNo : L.reply} opener={opener} focus="sheet-text" onClose={onCancel} actions={[
      <Button key="cancel" testid="sheet-cancel" onClick={onCancel}>{L.cancel}</Button>,
      <Button key="send" variants={["primary"]} testid="sheet-send" disabled={state.text === ""} busy={state.sending} onClick={() => onSend("screen")}>{L.send}</Button>,
    ]}>
      <div class="item-sheet">
        {question !== null && <p class="quote" data-testid="sheet-question">{question}</p>}
        <div class="item-sheet-field">
          {chat && <label class="field-label" for={fieldId} data-testid="sheet-prompt">{L.noThenChatPrompt}</label>}
          <textarea class="field" id={fieldId} data-testid="sheet-text" autocomplete="off" rows={3} value={state.text} readOnly={state.sending} aria-label={name} aria-describedby={refused ? hintId + " " + lineId : hintId}
            aria-invalid={refused ? "true" : undefined} aria-busy={state.sending ? "true" : undefined} enterkeyhint="send" onKeyDown={keyed} onInput={typed} />
          <p class="field-label" id={hintId} data-testid="sheet-hint">{sheet.hint}</p>
          {/* Why a Send was refused: in a region that stands in the sheet from the start, so that a reader of the page hears the line as it comes into
              it, and the field names the line as what says more of it (the polish wave's audit 2, row 12). */}
          <div role="status">
            {refused && <p class="field-status" id={lineId} data-tone="danger" data-testid="sheet-line">{state.line}</p>}
          </div>
        </div>
        {/* hera's question, in a region that stands from the start too: empty, it takes no room (item.css). */}
        <div role="status">
          {state.asksCommand && (
            <div class="quote" data-tone="attention">
              <p data-testid="sheet-command">{state.line ?? L.sendAsCommand}</p>
              <div class="item-sheet-acts">
                <Button testid="sheet-command-yes" onClick={() => onCommand(true)}>{L.yes}</Button>
                <Button testid="sheet-command-no" onClick={() => onCommand(false)}>{L.no}</Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </Sheet>
  );
}
