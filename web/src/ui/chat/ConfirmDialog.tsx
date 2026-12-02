// The confirmation hera asks for before a message goes (the system design's
// S7.4; C3.4, C11.1; the look-and-feel addendum, 4.6): that a text goes as
// a command, `Send as a command?`, or a steward's control by what it does,
// `Confirm: {effect}.` It is the look's one sheet, of a kind of its own: a
// modal dialog, under which no control and no key of the chat takes
// anything but Escape.
//
// It asks in core's words (core/chat/over.ts), and offers Send, which sends
// the message it asks about again, confirmed, and Cancel, which has the
// focus as the sheet opens, so that Return confirms nothing by itself.
// Send takes no tap of the list's: the message keeps what its first tap
// took (the design, 7.7 point 4). Cancel, Escape, the scrim and the close
// button send nothing, and the composer keeps its text.
//
// The sheet comes by hera's answer, a moment after John's tap on Send or on
// a chip, and no press of his opens it; under 700 pixels its Send stands
// where the bottom's controls stood. So its Send waits with the bottom
// (core/chat/still.ts): while the view says the bottom's controls wait it
// is drawn as waiting and takes no press, and the model takes none either.
// Cancel starts no write and does not wait.
//
// Whether it stands, and that it goes under the root's cover, is core's
// record's (core/chat/over.ts): the screen draws it while that record says
// so. Once it has closed the browser gives the focus back to what had it.
//
// The sheet itself is one component for every question the page asks
// before a write goes (Confirmation): a question, the name of its act, the
// test ids of its parts and whether the act waits. The chat's confirmation
// is that component under the chat's own ids and words; the History's
// question before `D-n undo` is another use of it (ui/history/UndoConfirm.tsx).
// Each caller's wait is decided in core, and handed in.
import type { VNode } from "preact";
import type { ChatPrompt } from "../../core/chat/model";
import { promptQuestion } from "../../core/chat/over";
import * as L from "../../core/lines";
import { Sheet } from "../item/Sheet";
import { Button } from "../look/Button";

// The test ids of a confirmation's parts: its body, the question in it, its act and its Cancel.
export interface ConfirmationIds { root: string; question: string; action: string; cancel: string }

export interface ConfirmationProps {
  // What is asked: a line of core/lines.ts, or hera's own words in one.
  question: string;
  // The name of the act that confirms.
  action: string;
  ids: ConfirmationIds;
  // Which of a caller's questions this is, in the client's own word, where the caller has more than one; the body says it.
  prompt?: string;
  // The act waits, as core says, and takes no press. Every such wait is a
  // settle time, begun as the question opened or as what it stands over
  // moved (core/app/asked.ts; a chat's bottom): no write is behind it, and
  // the act is drawn as ready meanwhile (Button.tsx, `settling`).
  waits: boolean;
  // The control that asked, which takes the focus back; without one, the browser's own return stands.
  opener?: HTMLElement | null;
  // John confirmed.
  onConfirm: () => void;
  // Cancel, Escape, the scrim and the close button: nothing is sent.
  onCancel: () => void;
}

// A confirmation: the look's one sheet, of the kind `confirm`, named
// `Confirm`. It opens with the focus on Cancel, so that Return confirms
// nothing by itself; its act is the risky one, and waits while its caller
// says so; Cancel starts no write and never waits.
export function Confirmation(props: ConfirmationProps): VNode {
  return (
    <Sheet kind="confirm" title={L.confirm} opener={props.opener ?? null} focus={props.ids.cancel} onClose={props.onCancel} actions={[
      <Button key="cancel" testid={props.ids.cancel} onClick={props.onCancel}>{L.cancel}</Button>,
      <Button key="confirm" variants={["danger"]} testid={props.ids.action} busy={props.waits && "settling"} onClick={props.onConfirm}>{props.action}</Button>,
    ]}>
      <div data-testid={props.ids.root} data-prompt={props.prompt}>
        <p data-testid={props.ids.question}>{props.question}</p>
      </div>
    </Sheet>
  );
}

export interface ConfirmDialogProps {
  // What hera asks John to confirm.
  prompt: ChatPrompt;
  // The bottom's controls that start a write wait, as the chat's view says: Send waits with them.
  waits: boolean;
  // John confirmed: the message goes again, confirmed.
  onSend: () => void;
  // Cancel, Escape, the scrim and the close button: nothing is sent.
  onCancel: () => void;
}

// The chat's own ids.
const CHAT: ConfirmationIds = { root: "confirm", question: "confirm-question", action: "confirm-send", cancel: "confirm-cancel" };

export function ConfirmDialog({ prompt, waits, onSend, onCancel }: ConfirmDialogProps): VNode {
  return Confirmation({ question: promptQuestion(prompt), action: L.send, ids: CHAT, prompt: prompt.type, waits, onConfirm: onSend, onCancel });
}
