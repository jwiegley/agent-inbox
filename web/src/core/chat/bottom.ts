// What the chat's pinned bottom decides beside its model (the system
// design's S7.2; the look-and-feel addendum, 4.5 and 12.2 rule 7): the
// composer's rows, what leaving the chat writes, whether Not a question is
// offered, and the one write of the bottom's own that is under way. A
// screen draws these and calls `run`; it decides nothing.
//
// The composer grows with its lines, from one row to six, by the field's
// `rows`: no script sets a height (4.5). A line is what a line feed ends,
// and since 2026-11-30 a row that a long line takes as it wraps counts as
// one too: the screen measures how many rows the text takes in the field
// (`wrappedRows`, of what ui/chat/composerFit.ts reads there), and the
// field has the greater of the two counts, to the same six. Past them the
// field scrolls in itself, as a text area does.
//
// A control of the bottom that starts a write, Send, a chip, a quick reply,
// a confirmation's Send, and on a question pinned over the composer an
// option and Chat about this, is held from the press until the write has
// its answer, whatever that is (`BottomWrites`): the write is begun inside
// the press, after the tap was taken where the write takes one, and one
// press begins one write. That the
// controls wait once the bottom has moved is the model's own (still.ts), in
// its view.
import { Cell } from "../observe";
import { isChatId } from "../wire/item";
import type { ChatView } from "./model";

// The most rows the composer grows to (S7.2).
export const COMPOSER_ROWS = 6;

// The rows of a composer that holds `text`: one for each of its lines, or
// the rows the text takes in the field as it wraps (`wrapped`), where that
// is more, from 1 to COMPOSER_ROWS. With no measure the lines alone count.
export function composerRows(text: string, wrapped: number = 1): number {
  let lines = 1;
  for (let at = text.indexOf("\n"); at !== -1 && lines < COMPOSER_ROWS; at = text.indexOf("\n", at + 1)) lines += 1;
  return wrapped > lines ? Math.min(COMPOSER_ROWS, Math.floor(wrapped)) : lines;
}

// The rows a field's text takes as it wraps, of the height of the field's
// content (`scrollHeight`, read while the field has one row), the padding
// above and below it and one line's height, each in CSS pixels: the nearest
// whole number of lines, since a field of one row is as tall as its least
// height where that is more than a line. 1 where a measure cannot be read.
export function wrappedRows(scrollHeight: number, padding: number, lineHeight: number): number {
  const rows = Math.round((scrollHeight - padding) / lineHeight);
  return Number.isFinite(rows) && rows > 1 ? rows : 1;
}

// What leaving the item `id` writes (C3.3, C3.4): `done`, Done for now, for a chat, and `read`, Mark read, for an item that is no chat by its id.
export function leaveWord(id: string): "done" | "read" {
  return isChatId(id) ? "done" : "read";
}

// Whether the bottom offers Not a question: under a bar that needs the
// pane, of an item that is no chat by its id. hera takes no such mark for
// a chat (C3.3).
export function offersNotAQuestion(view: Pick<ChatView, "id" | "bottom">): boolean {
  return view.bottom.type === "needsPane" && !isChatId(view.id);
}

// The one write of the bottom's own that is under way.
export class BottomWrites {
  // Moves on whenever the bottom is to be drawn again for the write's sake.
  readonly changes = new Cell<number>(0);

  #busy = false;
  #gone = false;

  // Whether a write of the bottom's is under way: the controls that start one are drawn waiting.
  get busy(): boolean {
    return this.#busy;
  }

  // Begins `write`, a write that a control of the bottom starts, unless
  // another is under way: then nothing is begun. The controls are held from
  // here, before anything is waited for, until the write has its answer,
  // whatever that is; what the write throws is the caller's.
  async run(write: () => Promise<unknown>): Promise<void> {
    if (this.#gone || this.#busy) return;
    this.#busy = true;
    this.#tell();
    try {
      await write();
    } finally {
      this.#busy = false;
      this.#tell();
    }
  }

  // The screen has gone: no write is begun, and nothing is told.
  gone(): void {
    this.#gone = true;
  }

  #tell(): void {
    if (!this.#gone) this.changes.set(this.changes.get() + 1);
  }
}
