// The chat's composer (the system design's S7.2; the look-and-feel addendum,
// 4.5; the design, section 8): one field that grows with its lines, from one
// row to six, and Send beside it. ComposerView.swift, carried as a drawing.
//
// The field is a text area of the look's field. Return in it starts a new
// line, since a message may hold several: nothing here hears a key, and the
// two chords that send are the page's one key listener's (ui/keys.ts). Its
// rows are its lines', by the `rows` attribute, as core counts them: no
// script sets a height. Dictation is the keyboard's own microphone, and
// nothing is built for it.
//
// Beside the field, in the same cell of the row's grid (chat.css), stands a
// second text area of the look's field that is no field of John's: it holds
// no words, ever, has the rows the composer has, is read only, out of the
// Tab key's order and hidden from a reader's software, and the sheet draws
// nothing of it (`FIT_CLASS` of composerFit.ts). It keeps the cell as tall
// as the composer was drawn while the screen measures the draft with the
// composer at one row (CC-218): nothing around the composer is then laid
// out otherwise, and the chat's list keeps its offset. It is drawn with the
// composer and changes with it by its `rows` alone.
//
// Its text is the model's draft. What John types goes to the model at each
// input (`onTyped`), and what the model kept of it is written back where it
// differs from what was typed, so that what he sees is what is sent. Its
// focus is John's act, and its blur is handed on with its event, which says
// what took the focus: whether he writes is core's to decide of both
// (core/chat/writing.ts). The field says that it is the composer
// (`data-part`, read by part.ts).
//
// The field can hold a Positron chat's typed words, which are never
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
//
// Send takes a press only while the bottom offers it, and is drawn waiting
// while a send of the bottom's is under way, and while core says that Send
// itself waits: the model has just joined a text to one the composer held
// (chat/model.ts). Its press is handed in whole: the listener that takes
// what the list had drawn, first (tap.ts). While a switch of hera's stands
// against the chat's sends (`standing`; core/chat/standing.ts) Send is
// disabled, and described by the reason, which the bottom draws by the
// field under STANDING_ID.
//
// It is a function of its props and keeps nothing.
import type { Ref, VNode } from "preact";
import { composerRows } from "../../core/chat/bottom";
import * as L from "../../core/lines";
import { Button } from "../look/Button";

export interface ComposerProps {
  // The composer's text, the model's draft.
  draft: string;
  // Whether the bottom offers Send: the composer holds text.
  sendable: boolean;
  // A write of the bottom's own is under way.
  sending: boolean;
  // Send waits, as the model's view says: a text was just joined to one the composer held.
  sendWaits: boolean;
  // Whether a reason stands against the chat's sends: Send is off, and described by it.
  standing: boolean;
  // The rows the draft takes in the field as it wraps, as the screen measured them (composerFit.ts); with none given the lines alone count.
  wrapped?: number;
  // The field's element, for the screen that puts the focus in it and takes it out.
  fieldRef?: Ref<HTMLTextAreaElement>;
  // John's edit of the field: hands the model the field's text, and gives back what the model kept of it.
  onTyped: (text: string) => string;
  // The field took the focus; and lost it, with the blur's event, which names what took it.
  onFocus: () => void;
  onBlur: (event: FocusEvent) => void;
  // Send's press: the tap's own listener.
  onSend: () => void;
}

// The id of the standing reason's element, which describes Send while it is drawn.
export const STANDING_ID = "chat-standing";

export function Composer(props: ComposerProps): VNode {
  // An accessible name is a line of core's, handed to its attribute as a variable.
  const name = L.message;
  // The text as the field has it is the model's to take; what the model kept of it is what the field shows.
  const typed = (event: Event): void => {
    const field = event.currentTarget;
    if (field === null || !("value" in field) || typeof field.value !== "string") return;
    const kept = props.onTyped(field.value);
    if (field.value !== kept) field.value = kept;
  };
  const rows = composerRows(props.draft, props.wrapped);
  return (
    <div class="chat-compose">
      <textarea class="field" data-testid="composer" data-part="composer" autocomplete="off" rows={rows} value={props.draft} aria-label={name}
        ref={props.fieldRef} onInput={typed} onFocus={props.onFocus} onBlur={props.onBlur} />
      <textarea class="field chat-fit" autocomplete="off" rows={rows} readOnly tabIndex={-1} aria-hidden="true" />
      <Button variants={["primary"]} icon="send" testid="send" disabled={!props.sendable || props.standing} busy={props.sending || (props.sendWaits && "settling")}
        describedBy={props.standing ? STANDING_ID : undefined} onClick={props.onSend}>{L.send}</Button>
    </div>
  );
}
