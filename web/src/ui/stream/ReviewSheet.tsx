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
// The list is one function of its props; the sheet around it reads the
// outbox through the flow, and is the look's shell opened as a modal dialog.
import { useSignal } from "@preact/signals";
import type { VNode } from "preact";
import { useEffect } from "preact/hooks";
import type { AnswerFlow } from "../../core/item/answerFlow";
import * as L from "../../core/lines";
import type { OutboxEntry } from "../../core/store/outbox";
import { Button } from "../look/Button";
import { SheetShell } from "../look/SheetShell";
import { useModal } from "./FilterSheet";

export interface ReviewListProps {
  // The answers that wait, oldest first.
  entries: readonly OutboxEntry[];
  // Each waiting answer's line, by its item's id, as the flow's marks give it.
  lines: ReadonlyMap<string, string>;
  // The ids of the answers whose Send or Discard is under way, whose buttons wait.
  acting: ReadonlySet<string>;
  // What the last Send came to, where that is not hera's taking it; null for nothing to say.
  line: string | null;
  onSend: (answerId: string) => void;
  onDiscard: (answerId: string) => void;
  // Done: the sheet is closed.
  onDone: () => void;
}

export function ReviewList({ entries, lines, acting, line, onSend, onDiscard, onDone }: ReviewListProps): VNode {
  return (
    <div class="stream-review" data-testid="review-sheet">
      <ul class="stream-review-list">
        {entries.map((entry) => {
          const given = lines.get(entry.target);
          const busy = acting.has(entry.id);
          return (
            <li class="stream-review-entry" key={entry.id} data-testid="review-entry" data-answer={entry.id}>
              <p class="row-name">{entry.title}</p>
              {given !== undefined && <p class="row-line">{given}</p>}
              <div class="stream-review-acts">
                <Button variants={["primary"]} testid="review-send" busy={busy} onClick={() => onSend(entry.id)}>{L.send}</Button>
                <Button variants={["danger"]} testid="review-discard" busy={busy} onClick={() => onDiscard(entry.id)}>{L.discard}</Button>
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
}

export function ReviewSheet({ flow, lines, onClose }: ReviewSheetProps): VNode {
  const dialog = useModal(onClose);
  const entries = useSignal<readonly OutboxEntry[]>([]);
  const acting = useSignal<ReadonlySet<string>>(new Set<string>());
  const line = useSignal<string | null>(null);

  // The answers as the outbox holds them now. After a Send or a Discard the
  // sheet closes once none is left; as it opens it lists what there is.
  const read = async (closeWhenEmpty: boolean): Promise<void> => {
    const waiting = await flow.review();
    entries.value = waiting;
    if (closeWhenEmpty && waiting.length === 0) onClose();
  };
  useEffect(() => {
    void read(false);
  }, [flow]);

  // One act on the answer `id`: its buttons wait from the press, before anything is asked of the flow.
  const during = async (id: string, act: () => Promise<void>): Promise<void> => {
    acting.value = new Set([...acting.value, id]);
    try {
      await act();
    } finally {
      acting.value = new Set([...acting.value].filter((one) => one !== id));
    }
    await read(true);
  };
  const send = (id: string): void => {
    void during(id, async () => {
      const result = await flow.sendReviewed(id);
      line.value = result.type === "held" ? null : result.type === "queued" ? L.queued : result.line;
    });
  };
  const discard = (id: string): void => {
    void during(id, () => flow.discardReviewed(id));
  };

  return (
    <SheetShell kind="review" title={L.notSent} onClose={onClose} dialogRef={dialog}>
      <ReviewList entries={entries.value} lines={lines} acting={acting.value} line={line.value} onSend={send} onDiscard={discard} onDone={onClose} />
    </SheetShell>
  );
}
