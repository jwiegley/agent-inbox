// What stands over the stream's list (S5.5, S5.6, S9.5; the design, section
// 8): the filter, the review of the answers not sent, and the menu of a row,
// one at a time. The stream's screen opens and shuts them here, draws what
// `drawn` gives it, and keeps no such state of its own: under any of them
// only Escape reaches the list (section 8), and what says so to the page's
// key listener is this record's `covers`, plain code that a test runs (the
// screens' review, U18).
//
// A row's menu is the menu of the version of the row it was opened on, and
// of a row that is drawn (stillness.ts's menuStands): once the row is drawn
// anew for another version, or is no longer drawn, the menu covers nothing,
// and the next drawing lets go of it for good, so that it does not open
// again by itself when the row comes back.
//
// A sheet among them, the review in every layout and the filter in one
// column (screen.ts's standsAsSheet), is a modal dialog, which the browser
// draws above the cover of a hidden page: the drawing that covers the root
// draws none, and lets go of it, so that none opens again by itself when
// the page is shown. A panel of the list's own, the filter's beside a detail
// and a row's menu, stays under the cover.
//
// Letting go in `drawn` changes no cell: the drawing that asked is the one
// that draws without it. An open and a shut move `changes` on, by which a
// screen that reads it is drawn again.
import type { Layout } from "../app/layout";
import { Cell } from "../observe";
import { standsAsSheet } from "./screen";
import { menuStands } from "./stillness";
import type { OpenMenu } from "./stillness";

// Where the focus stands as the screen comes to give it back to the control
// that opened what stood over the list: `nowhere` while no element of the
// page has it, the control that had it having gone with what shut; else
// `elsewhere`, that control itself among the rest.
export type FocusAtShut = "nowhere" | "elsewhere";

// Whether the control that opened what stood over the list takes the focus
// back: only where the shutting left the focus nowhere. The screen comes to
// it once the page is painted, a frame after the shut, and a focus that was
// put elsewhere in that frame is John's: a row's, by a key that selected it
// (the selection would else stay on a row that takes no digit, the focus on
// the Filter's button), or that of a control he pressed to shut a panel.
export function focusGoesBack(where: FocusAtShut): boolean {
  return where === "nowhere";
}

// By which hand what stood over the list was shut: a key, as Escape and an
// entry chosen by Return, or a pointer, as a press outside it, a press on an
// entry, and the wheel that scrolled the list under it before either.
export type Hand = "key" | "pointer";

// Whether the control that takes the focus back is brought into view with
// it: after a key, yes, since the keyboard's place must be seen; after a
// pointer, no. A list can be scrolled while a row's menu stands open, and
// the control that opened the menu then stands out of view: the focus given
// to it with nothing said brought the list back to that row as the menu
// shut, a move of the list that no press asked for (John's report of the
// page jumping; the coordinator's word of 2026-12-03).
export function openerComesIntoView(by: Hand): boolean {
  return by === "key";
}

// Where the focus stands, of what a screen reads off the page as it comes to
// give the focus back: `active`, the element that has the focus, null for
// none, and `body`, the page's body, which has it once the element that had
// it has gone from the page. It is the one reading for the stream's screen
// and for an item's, whose menu gives its opener the focus back by the rule
// above; the elements are the page's, and are only compared here.
export function focusAtShut(active: object | null, body: object | null): FocusAtShut {
  return active === null || active === body ? "nowhere" : "elsewhere";
}

// What stands over the list, by its kind: a sheet, which is a modal dialog; a row's menu; or a panel of the list's own, the filter's beside a detail.
export type OverKind = "sheet" | "menu" | "panel";

// What a drawing shows over the list: whether the filter is open, whether the review is, and the id of the item whose row's menu is open, null for none.
export interface StreamOverDrawn { filter: boolean; review: boolean; menu: string | null }

export class StreamOver {
  // Counts the opens and the shuts.
  readonly changes = new Cell(0);

  #filter = false;
  #review = false;
  // The row's menu that is open, with the version of the row it was opened on; null for none.
  #menu: OpenMenu | null = null;
  readonly #movesOf: (id: string) => number | null;

  // `movesOf` gives how many times the version of an item's row had moved at
  // the last drawing, null for a row that was not in it (RowStillness's
  // movesOf).
  constructor(movesOf: (id: string) => number | null) {
    this.#movesOf = movesOf;
  }

  // The filter's button: opens the filter, in place of whatever stands over the list, or shuts it. It says whether the filter is open afterwards.
  toggleFilter(): boolean {
    const open = !this.#filter;
    this.#clear();
    this.#filter = open;
    this.#moved();
    return open;
  }

  // A row's More, or the context menu on it: opens the menu of the row of
  // the item `id`, whose version has moved `moves` times (the drawn stream's
  // digestMovesOf), in place of whatever stands over the list, or shuts that
  // row's menu where it stands. It says whether the menu is open afterwards.
  toggleMenu(id: string, moves: number): boolean {
    const open = this.#standing() !== id;
    this.#clear();
    if (open) this.#menu = { id, moves };
    this.#moved();
    return open;
  }

  // The outbox's row: opens the review, in place of whatever stands over the list.
  review(): void {
    this.#clear();
    this.#review = true;
    this.#moved();
  }

  // The list is opened anew while its rows stay drawn (stable.ts,
  // `reopen(true)`): a row's menu is of the list as it was drawn before, and
  // goes with it, as it went when a fresh open made every row anew. The
  // filter and the review stay as they are. The screen calls it in the
  // drawing that asks for that open, before it asks what stands (`drawn`),
  // so no change is told.
  reopened(): void {
    this.#menu = null;
  }

  // Shuts what stands over the list, if anything is open.
  shut(): void {
    if (!this.#filter && !this.#review && this.#menu === null) return;
    this.#clear();
    this.#moved();
  }

  // Whether anything stands over the list: under it only Escape reaches the
  // list (section 8). It is asked at each press, and of the rows as they
  // were last drawn: a menu whose row has been drawn anew for another
  // version, or is not drawn, covers nothing.
  covers(): boolean {
    return this.#filter || this.#review || this.#standing() !== null;
  }

  // What stands over the list now, by its kind in the layout `layout`; null
  // for nothing. It is asked at a press, as `covers` is and of the same rows,
  // and is null exactly where that is false: the review is a sheet in every
  // layout, the filter a sheet in one column and a panel beside a detail
  // (standsAsSheet), and a row's menu a menu while it stands. Escape's order
  // on the stream is said of it (escapeOrder of ui/keys.ts).
  kind(layout: Layout): OverKind | null {
    const open = this.#review ? "review" : this.#filter ? "filter" : null;
    if (open !== null) return standsAsSheet(open, layout) ? "sheet" : "panel";
    return this.#standing() === null ? null : "menu";
  }

  // What stands over the list in a drawing, `hidden` while the page is
  // hidden and the root covered, in the layout `layout`. It is asked once
  // the rows' writes are told of the drawing, so that a menu is judged by
  // the rows this drawing shows. A sheet under the cover, and a menu that
  // stands no more, is let go of here, for good.
  drawn(hidden: boolean, layout: Layout): StreamOverDrawn {
    if (hidden && standsAsSheet("filter", layout)) this.#filter = false;
    if (hidden && standsAsSheet("review", layout)) this.#review = false;
    if (this.#standing() === null) this.#menu = null;
    return { filter: this.#filter, review: this.#review, menu: this.#menu?.id ?? null };
  }

  // The id of the item whose row's menu stands now; null for none.
  #standing(): string | null {
    const menu = this.#menu;
    return menu !== null && menuStands(menu, this.#movesOf(menu.id)) ? menu.id : null;
  }

  #clear(): void {
    this.#filter = false;
    this.#review = false;
    this.#menu = null;
  }

  #moved(): void {
    this.changes.set(this.changes.get() + 1);
  }
}
