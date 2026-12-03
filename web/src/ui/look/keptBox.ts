// A row keeps its box while its text is away (John's word of 2026-12-03: what
// he sees does not change under him).
//
// The page lets go of every Positron text when it is put away (C1.6), and
// asks for it again when it is shown. Since the list stands through that
// (core/stream/stable.ts), a Positron row is drawn of its first line alone
// when he has the list before him again, and of its text a moment later:
// it was shorter by its line and its options meanwhile, and every row under
// it stood higher and then came down as the text returned, under his
// finger, each time he brought the page back with such a row over others.
//
// So the height a Positron row has while it is drawn whole is kept here, a
// number by the row's item and nothing of its text; and a row of that item
// that is drawn without its text is held to that height, by one custom
// property that the one module that may write a style writes on the row
// (viewport.ts's setKept), which the sheet makes that row's least height
// (stream.css). The text then comes into room that is there already,
// and no row under it moves. A row drawn whole is held to nothing, and
// measured anew.
//
// A height is of the width the list had: where that changes, as at a turn
// of the phone, the screen forgets every one (`forget`).
import { setKept } from "../viewport";

// What is read of a row: whose it is, by its item's id; whether its text is away; and how tall it is drawn.
export interface KeptRow { id: string; withheld: boolean; height: () => number }

// What each row is held to after a drawing, by `kept`, the heights kept so
// far: a row whose text is away to the height kept for its item, 0 for none;
// a row that is whole to 0, which holds it to nothing. The first value for
// each row, in the rows' order.
export function heldTo(rows: readonly KeptRow[], kept: ReadonlyMap<string, number>): number[] {
  return rows.map((row) => (row.withheld ? kept.get(row.id) ?? 0 : 0));
}

// Called once a drawing is in the page, before the browser paints it: each
// Positron row of the list `list` is held as heldTo says, and each of them
// that is whole is then measured, held to nothing, and its height kept.
export function keepBoxes(list: Element | null, kept: Map<string, number>): void {
  if (list === null) return;
  const drawn = [...list.querySelectorAll<HTMLElement>('li.row[data-positron="true"]')];
  if (drawn.length === 0) return;
  const rows = drawn.map((row) => ({
    id: row.getAttribute("data-item") ?? row.getAttribute("data-was") ?? "", withheld: row.getAttribute("data-withheld") === "true",
    height: (): number => row.getBoundingClientRect().height,
  }));
  heldTo(rows, kept).forEach((px, at) => {
    const row = drawn[at];
    if (row !== undefined) setKept(px, row);
  });
  for (const row of rows) if (!row.withheld) kept.set(row.id, row.height());
}

// The list's width changed: no height kept is the row's any more.
export function forget(kept: Map<string, number>): void {
  kept.clear();
}
