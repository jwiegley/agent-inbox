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
import type { VNode } from "preact";
import type { ChatPrompt } from "../../core/chat/model";
import { promptQuestion } from "../../core/chat/over";
import * as L from "../../core/lines";
import { Sheet } from "../item/Sheet";
import { Button } from "../look/Button";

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

export function ConfirmDialog({ prompt, waits, onSend, onCancel }: ConfirmDialogProps): VNode {
  return (
    <Sheet kind="confirm" title={L.confirm} opener={null} focus="confirm-cancel" onClose={onCancel} actions={[
      <Button key="cancel" testid="confirm-cancel" onClick={onCancel}>{L.cancel}</Button>,
      <Button key="send" variants={["danger"]} testid="confirm-send" busy={waits} onClick={onSend}>{L.send}</Button>,
    ]}>
      <div data-testid="confirm" data-prompt={prompt.type}>
        <p data-testid="confirm-question">{promptQuestion(prompt)}</p>
      </div>
    </Sheet>
  );
}
