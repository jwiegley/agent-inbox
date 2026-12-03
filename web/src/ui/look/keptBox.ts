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
// held to nothing, and measured anew. The stream lets go of a held row
// where the list is opened anew, and at no press of his: what stands under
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
// row of the list `list` is held as heldTo says, and each of them that is
// to be held to nothing is then measured, and its height kept.
export function keepBoxes(list: Element | null, kept: Map<string, number>): void {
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
  heldTo(rows, kept).forEach((px, at) => {
    const row = drawn[at];
    if (row === undefined || (written.get(row) ?? 0) === px) return;
    written.set(row, px);
    setKept(px, row);
  });
  for (const row of rows) if (!row.hold) kept.set(row.name, row.height());
}

// The list's width changed: no height kept is the row's any more.
export function forget(kept: Map<string, number>): void {
  kept.clear();
}
