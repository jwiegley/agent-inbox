// The question before `D-n undo` (S5.4; C11.1's `confirm_control`, C11.6):
// a steward's decision is undone only once John has confirmed it. The sheet
// asks in core's words, `Confirm: undo decision D-3.`, and offers the undo
// under its own name, `Undo D-3`, and Cancel, which has the focus as the
// sheet opens, so that Return never undoes by itself. It is the page's one
// confirmation (ui/chat/ConfirmDialog.tsx) under the History's ids.
//
// What is asked, of which item, and whether the undo waits are core's
// (UndoAsked of core/history/screen.ts): the question comes under John's
// pointer, where the row's own button stood, so its act is drawn waiting for
// a settle time after it opens, and core takes no press made then. The
// screen makes the undo only on the item core hands it. Cancel, Escape, the
// scrim and the close button send nothing. Once the sheet has closed, the
// button that asked has the focus again, where it still stands.
import type { VNode } from "preact";
import type { UndoQuestion } from "../../core/history/screen";
import { Confirmation } from "../chat/ConfirmDialog";
import type { ConfirmationIds } from "../chat/ConfirmDialog";

export interface UndoConfirmProps {
  // The question, as core's record gave it in this drawing.
  asked: UndoQuestion<HTMLElement>;
  // John confirmed: the screen asks core for the item, and makes the undo on it.
  onUndo: () => void;
  // Cancel, Escape, the scrim and the close button: nothing is sent.
  onCancel: () => void;
}

// The History's own ids.
const IDS: ConfirmationIds = { root: "history-confirm", question: "history-confirm-question", action: "history-confirm-undo", cancel: "history-confirm-cancel" };

export function UndoConfirm({ asked, onUndo, onCancel }: UndoConfirmProps): VNode {
  return Confirmation({ question: asked.question, action: asked.action, ids: IDS, waits: asked.waits, opener: asked.opener, onConfirm: onUndo, onCancel });
}
