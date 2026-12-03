// Reply on a steward's question (S6.4, S6.9, C3.3): the question above, the
// letters the steward takes as one segmented choice, each letter's label
// under it, and one field for the condition, which may only narrow the
// letter. Send answers with the letter and the condition, and waits for a
// letter; an empty condition sends the letter alone. StewardReplySheet.swift,
// carried as a drawing: what the sheet holds and what its Send does is
// core's (item/sheets.ts).
//
// The field keeps what was typed or pasted, a line break and a text past
// 300 characters among them: Send refuses such a condition with the line
// that says why, under the field, and nothing is cut. Return in the field
// sends, as a press on Send does (John's J115, of 2026-12-02;
// returnSends.ts), and does nothing while Send waits for a letter;
// Shift-Return is a line break, which Send refuses. Cmd-Return and
// Ctrl-Return send, from anywhere in the sheet, on a letter as in the field,
// by the page's one key listener (ui/keys.ts); Escape and Cancel close the
// sheet. A question pinned over a chat and a detail's panel open the same
// sheet (John's J60; ui/chat/PinnedQuestions.tsx), whose Send waits with
// their controls (`waits`).
//
// The field can hold a Positron item's typed words, which are never
// written to a store (J40): it says `autocomplete="off"`, so that the
// browser keeps nothing of it either with the entry it saves for a tab's
// restore (W5's fix wave, X16). Its spell checking and its capitals stay the
// browser's, since John writes sentences here. This rests on the engines'
// rule that a control whose autocomplete is off is left out of the saved
// form state. It is measured for Playwright's headless Chromium alone (the
// parity pass's Task 37, `noFieldsWordsAreKeptByTheBrowser` of
// e2e/parity.spec.ts): a word typed into the field stood in no file of the
// browser's own. What a desktop Chrome or a phone's browser keeps for its
// tab restore is John's to see (his row JD.11 of README.md).
import type { VNode } from "preact";
import type { ConditionSheet as Condition } from "../../core/item/sheets";
import * as L from "../../core/lines";
import type { ItemOption } from "../../core/wire/item";
import { signalOf } from "../cells";
import { Button } from "../look/Button";
import type { Busy } from "../look/Button";
import { describedBy, ReasonRoom } from "../look/Reason";
import { returnStep } from "./returnSends";
import { Sheet } from "./Sheet";

// The id of the line under the letters that says why Send cannot be pressed.
const LETTER_REASON_ID = "sheet-letter-reason";
// The id of the line under the field that says why a Send was refused.
const LINE_ID = "sheet-line-condition";

export interface ConditionSheetProps {
  // The sheet's value.
  sheet: Condition;
  // The question of the version on screen; null for an item that asks none.
  question: string | null;
  // The options of the version on screen, of which the enabled ones are the letters.
  options: readonly ItemOption[];
  // The control that opened the sheet.
  opener: HTMLElement | null;
  // The controls under the sheet wait, and Send with them: over a pinned question and over a detail's panel, for the settle time after what
  // they stand in moved, and while a write of that screen's is under way. An item's own screen says nothing here.
  waits?: Busy;
  // Send: the button's press, and Return in the field. Cmd-Return and Ctrl-Return are the page's key listener's, which asks the screen for the same.
  onSend: () => void;
  // Cancel, Escape, the scrim and the close button.
  onCancel: () => void;
}

export function ConditionSheet({ sheet, question, options, opener, waits, onSend, onCancel }: ConditionSheetProps): VNode {
  const state = signalOf(sheet.state).value;
  const letters = options.filter((option) => option.enabled);
  // Why Send cannot be pressed: no letter is chosen yet (the polish wave's audit 2, row 7).
  const why = state.letter === null ? L.chooseALetter : null;
  // Whether the Send button can be pressed in this drawing, by which Return in the field sends or does nothing (returnSends.ts).
  const canSend = state.letter !== null && !state.sending && (waits ?? false) === false;
  const keyed = (event: KeyboardEvent): void => {
    const step = returnStep(event, canSend);
    if (step === "leave") return;
    event.preventDefault();
    if (step === "send") onSend();
  };
  const typed = (event: Event): void => {
    const field = event.currentTarget;
    if (!(field instanceof HTMLTextAreaElement)) return;
    sheet.type(field.value);
    const kept = sheet.state.get().text;
    if (field.value !== kept) field.value = kept;
  };
  return (
    <Sheet kind="condition" title={L.replyWithCondition} opener={opener} focus="sheet-letter" onClose={onCancel} actions={[
      <Button key="cancel" testid="sheet-cancel" onClick={onCancel}>{L.cancel}</Button>,
      <Button key="send" variants={["primary"]} testid="sheet-send" disabled={state.letter === null} busy={state.sending || (waits ?? false)} describedBy={describedBy(LETTER_REASON_ID, why)}
        onClick={onSend}>{L.send}</Button>,
    ]}>
      <div class="item-sheet">
        {question !== null && <p class="quote" data-testid="sheet-question">{question}</p>}
        <div class="seg" role="group" aria-label={L.options}>
          {letters.map((option) => (
            <Button key={option.key} testid="sheet-letter" data={{ key: option.key }} pressed={state.letter === option.key} disabled={state.sending}
              onClick={() => sheet.choose(option.key)}>
              <span class="item-option-key">{option.key}</span>
            </Button>
          ))}
        </div>
        {/* Why Send cannot be pressed, under the letters, in a room that is kept: choosing a letter empties it and moves nothing under it. */}
        <ReasonRoom id={LETTER_REASON_ID} reason={why} testid="sheet-letter-reason" />
        <ul class="item-option-list">
          {letters.map((option) => (
            <li key={option.key} class="item-option-head">
              <span class="item-option-key">{option.key}</span>
              <span class="item-option-label">{option.label ?? option.key}</span>
            </li>
          ))}
        </ul>
        <div class="item-sheet-field">
          <label class="field-label" for="sheet-text-condition">{L.condition}</label>
          <textarea class="field" id="sheet-text-condition" data-testid="sheet-text" autocomplete="off" rows={2} value={state.text} readOnly={state.sending}
            aria-describedby={state.line !== null ? LINE_ID : undefined} aria-invalid={state.line !== null ? "true" : undefined} aria-busy={state.sending ? "true" : undefined}
            enterkeyhint="send" onKeyDown={keyed} onInput={typed} />
          {/* Why a Send was refused: in a region that stands in the sheet from the start, so that a reader of the page hears the line as it comes into
              it, and the field names the line as what says more of it (the polish wave's audit 2, row 12). */}
          <div role="status">
            {state.line !== null && <p class="field-status" id={LINE_ID} data-tone="danger" data-testid="sheet-line">{state.line}</p>}
          </div>
        </div>
      </div>
    </Sheet>
  );
}
