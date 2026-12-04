// A row keeps its box while what it is drawn of is not what it stood in
// (John's word of 2026-12-03: what he sees does not change under him).
//
// Two rows are drawn of less, or of other words, than they stood in:
//
// - a Positron row whose text is away (`data-withheld`). The page lets go
//   of every Positron text when it is put away (C1.6), and asks for it
//   again when it is shown. Since the list stands through that
//   (core/stream/stable.ts), such a row is drawn of its first line alone
//   when he has the list before him again, and of its text a moment later:
//   it was shorter by its line and its options meanwhile, and every row
//   under it stood higher and then came down as the text returned, under
//   his finger, each time he brought the page back with such a row over
//   others;
// - a row that offers no answer and reads otherwise than when it came to
//   stand (`data-held`; stable.ts's `held`): a chat's whose session said
//   more, a notice's whose word moved. Its line is one line or two by its
//   words, and the row a line taller or shorter with it: every row under
//   it moved by a line (read in `webkit-phone`: a chat's row 104 px to
//   127 px four seconds after his answer to its session's poll).
//
// So the height a row has while it is drawn whole and as it came to stand
// is kept here, a number by the row and nothing of its text; and a row
// that is drawn without its text, or held, is held to that height, by one
// custom property that the one module that may write a style writes on the
// row (viewport.ts's setKept), which the sheet makes that row's least
// height, and for a held row its greatest too (stream.css). The text then
// comes into room that is there already, the held row reads what fits its
// box, and no row under either moves. A row drawn whole and not held is
// measured anew, and carries its height for when it is. The stream lets go of a held row
// where the list is opened anew, and where the screen lets go of its box
// (J147; StreamScreen.tsx's sweep, the stable list's `unhold`): where the
// row lies wholly under a pointer at rest, or none rests on the list, so
// that what its growing moves is nothing a pointer is on. What stands under
// his pointer is changed by nothing but his own act on it (his word of
// 2026-12-03, the second of that day).
//
// A row of what was (stable.ts) is another row than its item's own, which
// may stand at the list's end: it is kept by itself, and held, until it
// has been measured, by what its item's row had.
//
// A height is of the width the list had: where that changes, as at a turn
// of the phone, the screen forgets every one (`forget`).
import { setKept } from "../viewport";

// What is read of a row: the name its height is kept by, and the one it is
// held by where none is kept by that, null for none; whether it is to be
// held, its text away or its words others than it stood in; and how tall
// it is drawn.
export interface KeptRow { name: string; else: string | null; hold: boolean; height: () => number }

// What each row is held to after a drawing, by `kept`, the heights kept so
// far: a row that is to be held to the height kept for it, 0 for none; any
// other to 0, which holds it to nothing. The first value for each row, in
// the rows' order.
export function heldTo(rows: readonly KeptRow[], kept: ReadonlyMap<string, number>): number[] {
  return rows.map((row) => (row.hold ? kept.get(row.name) ?? (row.else === null ? undefined : kept.get(row.else)) ?? 0 : 0));
}

// What was last written on each row, so that a drawing that holds a row to what it is held to already writes nothing.
const written = new WeakMap<Element, number>();

// Called once a drawing is in the page, before the browser paints it: each
// row of the list `list` that is to be held is held as heldTo says; and each
// of the others is measured, its height kept, and written on the row too.
//
// A row carries the height it has from then on, whether it is held or not:
// the sheet reads it only on a row that is to be held, and such a row is
// told so by the drawing itself (`data-withheld`, `data-held`). So a row
// whose text goes is held from the first layout of that drawing, with no
// write of this module between the drawing and that layout. Without it, a
// layout that came before this module ran laid the row out short; a list
// scrolled near its end was then shorter than where its scroller stood, the
// scroller was brought back, and stayed there once the row was held: every
// row stood lower by what the row had lost (read in webkit-phone,
// 2026-12-03: a page put away and shown again with a Positron row over
// others, the scroller from 71 to 2, every row 69 px lower, in no frame a
// row of another height).
//
// And the scroller is put back where it stood before the drawing, `stood`
// (scrolledBefore, read while the page still held the list as it was last
// drawn), where it stands higher once the rows are held. A drawing in which
// a row's text goes can be laid out, by another part's own reading of a box
// in the same drawing, before the row is as tall as it is held to; a list
// scrolled near its end is then shorter for that one layout than where its
// scroller stands, and the scroller is brought back by what is missing. The
// list is as long as before once the rows are held, so the scroller is
// given the place it had. Nothing scrolls a list up in a drawing but that:
// his own scroll is no part of a drawing, and what the screen itself scrolls
// to, an arrival's row or the row he comes back to, it scrolls to after this.
export function keepBoxes(list: Element | null, kept: Map<string, number>, stood: number | null = null): void {
  if (list === null) return;
  const drawn = [...list.querySelectorAll<HTMLElement>("li.row")];
  if (drawn.length === 0) return;
  const rows = drawn.map((row) => {
    const was = row.getAttribute("data-was");
    return {
      name: was === null ? row.getAttribute("data-item") ?? "" : "was " + was, else: was,
      hold: row.getAttribute("data-withheld") === "true" || row.getAttribute("data-held") === "true",
      height: (): number => row.getBoundingClientRect().height,
    };
  });
  const write = (row: HTMLElement | undefined, px: number): boolean => {
    if (row === undefined || (written.get(row) ?? 0) === px) return false;
    written.set(row, px);
    setKept(px, row);
    return true;
  };
  // Those that are held first, by what is kept: a row made in this drawing, as a row of what was, has nothing written on it yet.
  heldTo(rows, kept).forEach((px, at) => {
    if (rows[at]?.hold === true) write(drawn[at], px);
  });
  // The rows are held: a scroller that the drawing brought back is given the place it had. Where the list is truly shorter now, the browser brings it back again.
  const scroller = stood === null ? null : list.closest(".scroll");
  if (scroller !== null && stood !== null && scroller.scrollTop < stood) scroller.scrollTop = stood;
  // Then the others, each as tall as it is: read all, and only then written, so that the reading is one layout.
  const heights = rows.map((row) => (row.hold ? 0 : row.height()));
  rows.forEach((row, at) => {
    if (row.hold) return;
    const height = heights[at] ?? 0;
    kept.set(row.name, height);
    write(drawn[at], height);
  });
}

// The list's width changed: no height kept is the row's any more.
export function forget(kept: Map<string, number>): void {
  kept.clear();
}

// Where the scroller of the list `list` stands, read in a drawing while the page still holds the list as it was last drawn; null with no list or no scroller.
export function scrolledBefore(list: Element | null): number | null {
  return list?.closest(".scroll")?.scrollTop ?? null;
}

