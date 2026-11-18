// The stillness of the stream's list (S5.7, read for the pointer the design
// adds in section 8; the screens' review, U13): a control of a row that
// starts a write takes nothing for a settle time after the row came to the
// place it stands at, so that a second press, aimed at the row that stood
// there a moment before, answers no other question.
//
// A row leaves the list at John's own tap (the `sending` mark), and at once
// when it is resolved elsewhere with no finger down; the rows below come up,
// and the next row's buttons stand where the pressed one's did. The screen
// tells this record, in each drawing, which place each item's row holds
// (placesOf); the record keeps since when; and for LIST_SETTLE_MS from then
// the row's controls that start a write are drawn waiting (waiting) and a
// press on one is not taken (takes). Opening a row, its menu and Copy id
// start no write and are never held.
//
// One of the row's own buttons stands at the same spot on every row, and
// shows under a pointer that hovers (the screens' review, U1). So a click by
// a pointer on one acts only if, besides, the pointer has really moved over
// that row since the row came to its place (pointer): a row that slid under a
// pointer at rest takes no click, however long it stands there. A press by
// the keyboard on the button that has the focus needs no such move, nor does
// the row's menu, which John opened on that row, nor a swipe.
//
// A key on the selected row is not held by a row's place: the selection is
// its item's, wherever the row stands, and is cleared when the row leaves
// (selection.ts).
//
// Time is the page's clock, handed in. Nothing here is drawn or timed: the
// screen draws again once a wait has had its time (waitsFor).
import type { ScreenRow, StreamScreenModel } from "./screen";

// How long a row's controls that start a write wait once the row has come to
// its place in the list: above the interval of a double click, so that its
// second click finds no live control on the row that moved up.
export const LIST_SETTLE_MS = 500;

// How a press that would start a write reached a row (S5.6; section 8).
//
// - button: one of the row's own buttons;
// - menu: an item of the row's menu;
// - swipe: a full swipe's release, or a tap on a button a swipe left;
// - key: a digit, Y, N or E on the selected row.
//
// `clicks` is the click's own count as the browser gives it (the event's
// `detail`): 0 for a press by the keyboard on the control that has the focus
// and for a swipe's release, 1 for a pointer's press, and more for the later
// clicks of a double click.
export type RowPress = { by: "button" | "menu" | "swipe"; clicks: number } | { by: "key" };

// An item's row and the place it is drawn at.
export interface PlacedRow { id: string; place: number }

// The place of each item's row in `screen`, counted down the list as it is
// drawn: the filter's bar where there is one, then each run's rows, a group's
// row and, while it is open, each row inside it. A row kept after its item
// left and the outbox's row hold a place and are no item's.
export function placesOf(screen: StreamScreenModel): PlacedRow[] {
  const placed: PlacedRow[] = [];
  let place = screen.filterBar === null ? 0 : 1;
  const walk = (rows: readonly ScreenRow[]): void => {
    for (const row of rows) {
      if (row.type === "item") placed.push({ id: row.itemId, place });
      place += 1;
      if (row.type === "group") walk(row.rows);
    }
  };
  for (const run of screen.runs) walk(run.rows);
  return placed;
}

// A row as last noted: its place, since when it holds it, and whether a
// pointer has moved over it since.
interface Still { place: number; since: number; moved: boolean }

export class RowStillness {
  // Each item's row as last noted, by the item's id.
  #rows: ReadonlyMap<string, Still> = new Map<string, Still>();
  // Where a pointer was last seen over the list; null before the first.
  #pointer: { x: number; y: number } | null = null;

  // Notes the rows of a drawing made at `nowMs`. A row at the place it held
  // in the drawing before keeps its time; any other, one drawn for the first
  // time among them, holds its place from now, with no pointer yet moved
  // over it. A clock that went back starts the time of a row that stays
  // again, so that no wait outlasts its length.
  note(rows: readonly PlacedRow[], nowMs: number): void {
    const next = new Map<string, Still>();
    for (const { id, place } of rows) {
      const before = this.#rows.get(id);
      const stays = before !== undefined && before.place === place;
      next.set(id, stays && before.since <= nowMs ? before : { place, since: nowMs, moved: stays && before.moved });
    }
    this.#rows = next;
  }

  // A pointer was seen over the list, moving or coming down, at the point
  // `x`, `y` of the window, over the row of the item `id` or over none. It
  // has really moved when the point is another than the last it was seen at:
  // the move an engine makes up after the layout changed, to say what now
  // lies under a pointer at rest, is at the same point, and so is the second
  // press of a double click. The first sight of a pointer is no move.
  pointer(id: string | null, x: number, y: number): void {
    const last = this.#pointer;
    this.#pointer = { x, y };
    if (id === null || last === null || (last.x === x && last.y === y)) return;
    const row = this.#rows.get(id);
    if (row !== undefined) row.moved = true;
  }

  // Whether the controls of the row of the item `id` that start a write wait
  // at `nowMs`, and are drawn so. A row that was not in the last drawing
  // waits: what is not drawn takes nothing.
  waiting(id: string, nowMs: number): boolean {
    const row = this.#rows.get(id);
    return row === undefined || !(nowMs - row.since >= LIST_SETTLE_MS);
  }

  // Whether `press` on the row of the item `id` may start a write at `nowMs`:
  // never on a row that was not in the last drawing; a key, wherever the row
  // stands; any other only once the row has stood at its place for the
  // settle time, and never as a later click of a double click, nor with a
  // count that is no number; and a pointer's click on one of the row's own
  // buttons only once the pointer has moved over the row at that place.
  takes(id: string, press: RowPress, nowMs: number): boolean {
    const row = this.#rows.get(id);
    if (row === undefined) return false;
    if (press.by === "key") return true;
    if (this.waiting(id, nowMs) || !(press.clicks <= 1)) return false;
    return press.by !== "button" || press.clicks === 0 || row.moved;
  }

  // How long from `nowMs` until the first of the waits that run has had its
  // time, when the screen is to be drawn again; null while no row waits.
  waitsFor(nowMs: number): number | null {
    let least: number | null = null;
    for (const row of this.#rows.values()) {
      const left = Math.min(LIST_SETTLE_MS - (nowMs - row.since), LIST_SETTLE_MS);
      if (left > 0 && (least === null || left < least)) least = left;
    }
    return least;
  }
}
