// The review of the answers not sent (S9.5; the design, 7.5): the outbox's
// answers too old to go by themselves, which wait under `Not sent ({n}) \u00B7
// Review` for John. Each is listed under its asker's title with the line the
// flow gives it, `Answer {key}, given {HH:MM} offline`, and with Send, which
// sends it as an outbox answer goes, and Discard, which takes it out unsent
// so that its item can be answered again. What a Send comes to that is not
// hera's taking it stands under the list, as it stands; the sheet closes
// once nothing is left in it. NotSentSheet.swift, carried, over every run's
// answers at once.
//
// The list is one function of its props; the sheet around it is the look's
// shell opened as a modal dialog, by the one hook of every sheet
// (ui/look/useModal.ts), and draws what core's review holds
// (stream/review.ts): the answers that wait, whether the sheet's buttons
// wait, and the line. That review reads the outbox through the flow, sends
// and discards through it, and keeps the whole sheet waiting from a press
// until a settle after the list was drawn anew, so that no entry moves under
// John's finger with a live button on it.
import type { VNode } from "preact";
import { useEffect, useMemo, useRef } from "preact/hooks";
import type { AnswerFlow } from "../../core/item/answerFlow";
import * as L from "../../core/lines";
import type { OutboxEntry } from "../../core/store/outbox";
import { Review } from "../../core/stream/review";
import { signalOf } from "../cells";
import { Button } from "../look/Button";
import { SheetShell } from "../look/SheetShell";
import { useModal } from "../look/useModal";

export interface ReviewListProps {
  // The answers that wait, newest first (J94).
  entries: readonly OutboxEntry[];
  // Each waiting answer's line, by its item's id, as the flow's marks give it.
  lines: ReadonlyMap<string, string>;
  // The sheet waits: every entry's Send and Discard wait, and Done does not.
  waiting: boolean;
  // What the last Send came to, where that is not hera's taking it; null for nothing to say.
  line: string | null;
  onSend: (answerId: string) => void;
  onDiscard: (answerId: string) => void;
  // Done: the sheet is closed.
  onDone: () => void;
}

export function ReviewList({ entries, lines, waiting, line, onSend, onDiscard, onDone }: ReviewListProps): VNode {
  return (
    <div class="stream-review" data-testid="review-sheet">
      <ul class="stream-review-list">
        {entries.map((entry) => {
          const given = lines.get(entry.target);
          return (
            <li class="stream-review-entry" key={entry.id} data-testid="review-entry" data-answer={entry.id}>
              <p class="row-name">{entry.title}</p>
              {given !== undefined && <p class="row-line">{given}</p>}
              <div class="stream-review-acts">
                <Button variants={["primary"]} testid="review-send" busy={waiting} onClick={() => onSend(entry.id)}>{L.send}</Button>
                <Button variants={["danger"]} testid="review-discard" busy={waiting} onClick={() => onDiscard(entry.id)}>{L.discard}</Button>
              </div>
            </li>
          );
        })}
      </ul>
      {line !== null && <p class="field-status" role="status">{line}</p>}
      <div class="sheet-actions">
        <Button testid="review-done" onClick={onDone}>{L.done}</Button>
      </div>
    </div>
  );
}

export interface ReviewSheetProps {
  // The flow of the pairing in force, of which the sheet asks the review and its two acts.
  flow: Pick<AnswerFlow, "review" | "sendReviewed" | "discardReviewed">;
  // Each waiting answer's line, by its item's id: the device's marks' `reviewLines`.
  lines: ReadonlyMap<string, string>;
  onClose: () => void;
  // The sheet is about to close itself by hera's word, once she has answered the Send of the last answer, some time after his press: said
  // before `onClose` is asked for, so that the list it uncovers holds its rows as one that came by no press of his (stream/stillness.ts).
  onLateClose?: () => void;
}

export function ReviewSheet({ flow, lines, onClose, onLateClose }: ReviewSheetProps): VNode {
  const dialog = useRef<HTMLDialogElement>(null);
  useModal(dialog, onClose);
  // The newest `onClose`, which the review asks once nothing is left in it; and the newest `onLateClose`, told first where that close follows hera's answer.
  const close = useRef(onClose);
  close.current = onClose;
  const late = useRef(onLateClose);
  late.current = onLateClose;
  const review = useMemo(() => new Review({
    flow, setTimeout: (fn, ms) => window.setTimeout(fn, ms), clearTimeout: (id) => {
      if (typeof id === "number") window.clearTimeout(id);
    }, onEmpty: (byHera) => {
      if (byHera) late.current?.();
      close.current();
    },
  }), [flow]);
  // As it opens it lists what there is; and a sheet that goes draws nothing more, leaves no timer and closes nothing.
  useEffect(() => {
    void review.open();
    return () => review.gone();
  }, [review]);
  const state = signalOf(review.state).value;

  return (
    <SheetShell kind="review" title={L.notSent} onClose={onClose} dialogRef={dialog}>
      <ReviewList entries={state.entries} lines={lines} waiting={state.waiting} line={state.line} onSend={(id) => void review.send(id)} onDiscard={(id) => void review.discard(id)} onDone={onClose} />
    </SheetShell>
  );
}
