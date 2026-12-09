// The write controls of a chat's list (the system design's S7.7 and S6.6):
// under a message of John's, Undo while the strip's Undo is that message's
// hold, and Send again where hera offers it; and when those controls take a
// tap. `ChatView.undoable(_:)` of ChatView.swift, carried, which the native
// screen kept in its view; the wait and the one write at a time are this
// client's own.
//
// The stillness. The two controls stand in one place, at the end of the line
// under a message. When a message's hold ends and hera holds it unsent, Send
// again comes where Undo stood a moment before; when a message is sent, its
// Undo comes at the list's end, where the Send again of the message before
// it may have stood. So no write control of the list takes a tap for
// SETTLE_MS after the controls the list offers changed, their first drawing
// among them, so that a tap meant for what stood under the finger never acts
// on what took its place; and none takes one while a write of the list's is
// under way, so that one tap starts one write. And the controls stand where
// the list's scroll leaves them: whenever a step of the list's scroll left
// its rows elsewhere on screen, or changed its box, every control stands
// elsewhere, or where a control of the bottom stood, and the wait begins
// anew (`moved`). That is so when the screen itself moves the list, to its
// end as a message joins or at an act of John's, and when the browser
// bounds the list's offset by itself, as its box grows because the bottom
// shrank or its content shrinks, with no assignment made. Which step is
// such a move is decided here, of two measures of where the rows stand
// (`placesMoved`), which the list's adapter takes (ui/chat/listScroll.ts).
// A scroll of John's is no such move: he put the controls where they are;
// only a size that changed under it is one (`changed`), the list's box or
// the height of what it draws, neither of which his scroll can change.
//
// And the bottom. The list's box is what the bottom leaves it, so the
// controls also follow the clock of the chat's bottom (`follow`): whenever
// the bottom says that it moved, they wait with it. That is a backstop and
// not the rule: the clock hears only the moves core announces, and not a
// panel that wraps anew or the on-screen keyboard, which the measures see.
//
// The screen keeps one record while it shows a chat, asks it in each drawing
// what stands under each message and whether the controls wait (`drawn`),
// draws that, begins every write of the list's through it (`run`), and tells
// it when the list's rows moved (`moved`). The record says when to draw again
// (`changes`): when a wait begins by a move or has had its time, and when a
// write begins and ends.
import { offersUndoOfHold } from "../item/strip";
import type { Strip } from "../item/strip";
import { Cell } from "../observe";
import type { ChatMessage } from "../wire/events";
import type { ChatEntry } from "./entries";
import { BottomStill } from "./still";

// A place nearer than this to another is the same place, in pixels. A row's
// box is whole pixels and an offset may hold a fraction of one, so the
// arithmetic of a place can differ from what the list reads by a hair; a
// real change of a place is a pixel or more.
export const SAME_PLACE_PX = 0.5;

// Where the list's rows stand, as its scroll measures them at the end of a
// step: the height of the list that shows, the height of all it draws, and
// for each row it draws, by the id of its entry, its top under the top of
// what shows, which is its top in what the list draws less the list's
// offset.
export interface Places { height: number; contentHeight: number; rows: ReadonlyMap<string, number> }

// Whether the list's box changed from `before` to `after`: another height of
// it shows. Then rows are uncovered, or covered, where the bottom's edge
// stood, though no row moved. False where nothing was measured before.
export function boxChanged(before: Places | null, after: Places): boolean {
  return before !== null && Math.abs(after.height - before.height) >= SAME_PLACE_PX;
}

// Whether a size of the list changed from `before` to `after`: its box
// (`boxChanged`), or the height of all it draws. It is what is asked of a
// scroll of John's, which can change neither. Where the list draws another
// height under a scroll event taken for his, the browser may have bounded
// the offset for it, as when content shrank that no layout read first, and
// the rows then stand where no scroll of his put them; content that grew is
// told as well, the safe side. False where nothing was measured before.
export function changed(before: Places | null, after: Places): boolean {
  return before !== null && (boxChanged(before, after) || Math.abs(after.contentHeight - before.contentHeight) >= SAME_PLACE_PX);
}

// Whether the step from `before` to `after` left the list's rows elsewhere
// on screen: its box changed, or a row drawn in both stands SAME_PLACE_PX or
// more from where it stood. Rows that came or went moved none of those that
// stayed. False where nothing was measured before: there is nothing to have
// moved from, and a control's first drawing begins its own wait.
export function placesMoved(before: Places | null, after: Places): boolean {
  if (before === null) return false;
  if (boxChanged(before, after)) return true;
  for (const [id, was] of before.rows) {
    const is = after.rows.get(id);
    if (is !== undefined && Math.abs(is - was) >= SAME_PLACE_PX) return true;
  }
  return false;
}

// The controls under one message.
export interface RowControls { undo: boolean; sendAgain: boolean }

const NO_CONTROLS: RowControls = { undo: false, sendAgain: false };

// What stands under `message` in the chat `chatId` while the flow's strip is
// `strip`. Only a message of John's that carries a delivery has a control.
//
// - Undo: the message is in its hold, and the strip offers the Undo of that
//   very hold, of a write to this chat. The strip's Undo undoes John's newest
//   write, so only then does it undo this message (S6.6).
// - Send again: hera offers it, `delivery.resend` (C2.2), which is true only
//   for a message held before anything was typed. Not while the chat takes
//   no text, `takesNoText`: hera refuses a Send again to a chat she marks,
//   as while its session stands in a question (CC-170), and a control he
//   cannot use is not drawn (J123); it is offered again once the mark is off.
export function rowControls(message: ChatMessage, strip: Strip | null, chatId: string, takesNoText = false): RowControls {
  const delivery = message.delivery;
  if (message.from !== "john" || delivery === null) return NO_CONTROLS;
  const undo = delivery.state === "in_hold" && strip !== null && strip.target === chatId && offersUndoOfHold(strip, delivery.hold_id);
  return { undo, sendAgain: delivery.resend && !takesNoText };
}

// What a drawing of the list is told: the controls under each message that
// has one, by its `message_id`, and whether every one of them waits. The
// controls are one map for as long as the list offers the same ones, so
// that a drawing which offers nothing new hands the list nothing new.
export interface ListDrawn { rows: ReadonlyMap<string, RowControls>; waits: boolean; settles: boolean }

// What the record is given: the page's clock, in milliseconds, and its timers.
export interface ListControlsDeps {
  now: () => number;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (id: unknown) => void;
}

export class ListControls {
  // Moves on whenever the list is to be drawn again for the controls' sake.
  readonly changes = new Cell<number>(0);

  readonly #deps: ListControlsDeps;
  // The clock of the wait: the bottom's rule (still.ts), kept for the list.
  readonly #still: BottomStill;
  // Which message offered which control at the last drawing, as one text, and as the map every drawing is given until they change.
  #face = "[]";
  #rows: ReadonlyMap<string, RowControls> = new Map();
  // A write of the list's is under way.
  #busy = false;
  // The timer by which the list is drawn again once the wait has had its time.
  #settling: { id: unknown } | null = null;
  #gone = false;

  constructor(deps: ListControlsDeps) {
    this.#deps = deps;
    this.#still = new BottomStill(deps.now);
  }

  // A drawing of the list `entries` of the chat `chatId`, the flow's strip
  // being `strip`: what stands under each message, and whether the controls
  // wait. Controls that are not the ones last drawn begin the wait anew; a
  // list left with none has nothing to hold. The list is told to draw again
  // once the wait is over, by one timer, which is set again while a later
  // change still holds the controls.
  drawn(entries: readonly ChatEntry[], strip: Strip | null, chatId: string, takesNoText = false): ListDrawn {
    const rows = new Map<string, RowControls>();
    for (const entry of entries) {
      if (entry.type !== "message") continue;
      const offered = rowControls(entry.message, strip, chatId, takesNoText);
      if (offered.undo || offered.sendAgain) rows.set(entry.message.message_id, offered);
    }
    const face = JSON.stringify([...rows].map(([id, offered]) => [id, offered.undo, offered.sendAgain]));
    if (face !== this.#face) {
      this.#face = face;
      this.#rows = rows;
      if (rows.size > 0) this.#still.moved();
    }
    const settling = rows.size > 0 && this.#still.waits();
    if (settling && this.#settling === null && !this.#gone) {
      this.#settling = { id: this.#deps.setTimeout(() => {
        this.#settling = null;
        this.#tell();
      }, Math.max(0, this.#still.until - this.#deps.now())) };
    }
    return { rows: this.#rows, waits: settling || this.#busy, settles: settling && !this.#busy };
  }

  // What the list draws stands elsewhere than a moment ago, or its box is
  // another: the screen moved the list, the browser bounded it, or the
  // bottom under it moved. While the list offers a control, the wait begins
  // anew from now, so that a tap takes nothing at once, and the list is told
  // to draw again, waiting; a list that offers none has nothing to hold.
  moved(): void {
    if (this.#gone || this.#face === "[]") return;
    this.#still.moved();
    this.#tell();
  }

  // Follows `still`, the clock of the chat's bottom: from now on each move
  // of the bottom is a move of the list's controls too (`moved`). The
  // function returned ends that, as when the screen goes or takes another
  // chat's model.
  follow(still: BottomStill): () => void {
    return still.watch(() => this.moved());
  }

  // Begins `write`, a write that a control of the list starts, unless the
  // controls wait or another write of the list's is under way: then nothing
  // is begun. The controls are held from here, before anything is waited
  // for, until the write has its answer, whatever that is; what the write
  // throws is the caller's.
  async run(write: () => Promise<unknown>): Promise<void> {
    if (this.#gone || this.#busy || this.#still.waits()) return;
    this.#busy = true;
    this.#tell();
    try {
      await write();
    } finally {
      this.#busy = false;
      this.#tell();
    }
  }

  // The screen has gone: no timer is kept, no write is begun, and nothing is told.
  gone(): void {
    this.#gone = true;
    if (this.#settling !== null) this.#deps.clearTimeout(this.#settling.id);
    this.#settling = null;
  }

  #tell(): void {
    if (!this.#gone) this.changes.set(this.changes.get() + 1);
  }
}
