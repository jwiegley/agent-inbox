// What John sees does not change under him (his word of 2026-12-03, from his phone: "If I see an option presented
// to me on the screen, what I see should never ever change until I've answered or moved on. This means that any new
// or changed items should always be inserted at the end, never at the position I'm currently viewing"). A watch on
// the Inbox's list, read at every animation frame, as the flicker probe reads the page: each row's box in the
// window, its words and the label of each of its controls; and what became of the rows that stood when the watch
// began. A row's controls may be drawn waiting meanwhile, or disabled in a row of what was (src/ui/stream/Row.tsx's
// WasRow), which changes no label and moves nothing, and is not read as a change.
import type { Page } from "@playwright/test";

// One row in one frame: its item, the top and the height of its box, its words, and its controls' labels.
type RowRead = [id: string, top: number, height: number, words: string, labels: string];

// One frame: when, its rows, and what each row of what was says became of its item, by the item.
interface FrameRead { t: number; rows: RowRead[]; stale: Record<string, string> }

const KEPT = "__stillRows";

// In the page: from the next animation frame on, each frame's reading of the list is kept until it is taken.
function begin(name: string): void {
  const frames: FrameRead[] = [];
  Reflect.set(window, name, frames);
  const since = performance.now();
  const read = (): void => {
    if (Reflect.get(window, name) !== frames) return;
    const rows: RowRead[] = [], stale: Record<string, string> = {};
    for (const row of document.querySelectorAll('[data-testid="stream"] [data-testid="row"]')) {
      const box = row.getBoundingClientRect();
      const words = (row.querySelector('[data-testid="row-title"]')?.textContent ?? "") + " | " + (row.querySelector('[data-testid="row-line"]')?.textContent ?? "");
      // The options under a row's lines, each by its label. The buttons at a row's end are no part of this: they are
      // icons that take no room and are unseen until a pointer hovers (base.css, .row-actions), and a row of what was has none.
      const labels = [...row.querySelectorAll('[data-testid="row-options"] [data-testid="row-action"]')].map((one) => (one.getAttribute("data-action") ?? "") + "=" + (one.textContent ?? "").trim()).join(", ");
      // A row of what was says whose it was (`data-was`), and is read under that item: it is the row that stood. Its
      // item's own row, where the item has one again, stands after it and is read as another.
      const was = row.getAttribute("data-was"), id = was ?? row.getAttribute("data-item") ?? "";
      rows.push([rows.some((one) => one[0] === id) ? id + " (anew)" : id, Math.round(box.top * 10) / 10, Math.round(box.height * 10) / 10, words, labels]);
      if (was !== null) stale[id] = (row.getAttribute("data-stale") ?? "") + ": " + (row.querySelector('[data-testid="row-stale"]')?.textContent ?? "");
    }
    frames.push({ t: Math.round(performance.now() - since), rows, stale });
    requestAnimationFrame(read);
  };
  requestAnimationFrame(read);
}

function taken(name: string): FrameRead[] {
  const kept: unknown = Reflect.get(window, name);
  Reflect.set(window, name, null);
  return Array.isArray(kept) ? kept.map((one: FrameRead) => ({ t: one.t, rows: one.rows.map((row): RowRead => [row[0], row[1], row[2], row[3], row[4]]), stale: { ...one.stale } })) : [];
}

// What a watch saw: `frames`, how many frames were read; `stood`, the rows of its first frame, by their items in the
// list's order; `changed`, each change of a row that stood, in a line: its box moved or resized, its words or a
// control's label read otherwise, or the row went, or the order of the rows that stood changed; `came`, the items of
// the rows that came since, in the order they stand in at the end; `last`, every row's item at the end, in order;
// and `stale`, what each row of what was says became of its item, at the end. `moved` are those of `changed` that
// are of a row's box or of the rows' order, and not of what a row reads alone.
export interface Watched { frames: number; stood: string[]; changed: string[]; moved: string[]; came: string[]; last: string[]; stale: Record<string, string> }

// The watch begins on the list of `page`; the function given back ends it and says what it saw. A frame that draws
// no row of the list at all, as one in which the list is out of the page, is a change of every row that stood.
export async function watchRows(page: Page): Promise<() => Promise<Watched>> {
  await page.evaluate(begin, KEPT);
  // Two frames are read before anything is done to the page, so that what stood is what was painted.
  await page.evaluate(() => new Promise<void>((done) => { requestAnimationFrame(() => requestAnimationFrame(() => done())); }));
  return async (): Promise<Watched> => {
    const frames = await page.evaluate(taken, KEPT);
    const first = frames[0];
    if (first === undefined) throw new Error("the watch read no frame");
    const stood = first.rows.map((row) => row[0]), changed: string[] = [], moved: string[] = [];
    const was = new Map(first.rows.map((row) => [row[0], row]));
    const gone = new Set<string>();
    for (const frame of frames) {
      const now = new Map(frame.rows.map((row) => [row[0], row]));
      const order = frame.rows.map((row) => row[0]).filter((id) => was.has(id) && !gone.has(id));
      const expected = stood.filter((id) => !gone.has(id));
      for (const id of expected) {
        const before = was.get(id), row = now.get(id);
        if (before === undefined) continue;
        if (row === undefined) {
          changed.push(String(frame.t) + " ms: the row of " + id + " is not drawn");
          moved.push(String(frame.t) + " ms: the row of " + id + " is not drawn");
          gone.add(id);
          continue;
        }
        const what: string[] = [];
        if (Math.abs(before[1] - row[1]) > 0.5) what.push("its top " + String(before[1]) + " -> " + String(row[1]));
        if (Math.abs(before[2] - row[2]) > 0.5) what.push("its height " + String(before[2]) + " -> " + String(row[2]));
        if (what.length > 0) moved.push(String(frame.t) + " ms: the row of " + id + ": " + what.join("; "));
        if (before[3] !== row[3]) what.push("its words [" + before[3] + "] -> [" + row[3] + "]");
        if (before[4] !== row[4]) what.push("its controls [" + before[4] + "] -> [" + row[4] + "]");
        if (what.length > 0) {
          changed.push(String(frame.t) + " ms: the row of " + id + ": " + what.join("; "));
          was.set(id, row);
        }
      }
      if (order.join(" ") !== expected.filter((id) => !gone.has(id)).join(" ")) {
        changed.push(String(frame.t) + " ms: the order of the rows that stood: " + order.join(" "));
        moved.push(String(frame.t) + " ms: the order of the rows that stood: " + order.join(" "));
      }
    }
    const end = frames.at(-1)?.rows.map((row) => row[0]) ?? [];
    return { frames: frames.length, stood, changed: [...new Set(changed)], moved: [...new Set(moved)], came: end.filter((id) => !stood.includes(id)), last: end, stale: frames.at(-1)?.stale ?? {} };
  };
}
