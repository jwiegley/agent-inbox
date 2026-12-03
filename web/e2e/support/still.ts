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
// are of a row's box or of the rows' order, and not of what a row reads alone; and `tops`, where each row that stood
// had the top of its box in the first frame, by its item.
export interface Watched { frames: number; stood: string[]; changed: string[]; moved: string[]; came: string[]; last: string[]; stale: Record<string, string>;
  tops: Record<string, number> }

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
    return { frames: frames.length, stood, changed: [...new Set(changed)], moved: [...new Set(moved)], came: end.filter((id) => !stood.includes(id)), last: end, stale: frames.at(-1)?.stale ?? {},
      tops: Object.fromEntries(first.rows.map((row) => [row[0], row[1]])) };
  };
}

// The same watch for an item's own page: every control of its pinned panel, the options and the buttons under them,
// each by its place among them, with its box in the window and its words, at every animation frame; and the box of
// what the item's bar says now, where the screen lays that over its head (`item-was`, src/ui/item/ItemScreen.tsx).
type ControlRead = [name: string, top: number, left: number, height: number, words: string];
interface PanelFrame { t: number; controls: ControlRead[]; was: [top: number, bottom: number, words: string] | null }

const KEPT_PANEL = "__stillPanel";

function beginPanel(name: string): void {
  const frames: PanelFrame[] = [];
  Reflect.set(window, name, frames);
  const since = performance.now();
  const read = (): void => {
    if (Reflect.get(window, name) !== frames) return;
    const controls: ControlRead[] = [];
    document.querySelectorAll('[data-testid="item"] [data-testid="panel"] button').forEach((one, at) => {
      const box = one.getBoundingClientRect();
      controls.push([String(at) + " " + (one.getAttribute("data-testid") ?? ""), Math.round(box.top * 10) / 10, Math.round(box.left * 10) / 10, Math.round(box.height * 10) / 10,
        (one.textContent ?? "").trim()]);
    });
    const over = document.querySelector('[data-testid="item-was"] > *'), box = over?.getBoundingClientRect();
    frames.push({ t: Math.round(performance.now() - since), controls,
      was: over === null || box === undefined ? null : [Math.round(box.top * 10) / 10, Math.round(box.bottom * 10) / 10, (over.textContent ?? "").trim()] });
    requestAnimationFrame(read);
  };
  requestAnimationFrame(read);
}

function takenPanel(name: string): PanelFrame[] {
  const kept: unknown = Reflect.get(window, name);
  Reflect.set(window, name, null);
  return Array.isArray(kept) ? kept.map((one: PanelFrame) => ({ t: one.t, controls: one.controls.map((row): ControlRead => [row[0], row[1], row[2], row[3], row[4]]),
    was: one.was === null ? null : [one.was[0], one.was[1], one.was[2]] })) : [];
}

// What a watch of an item's panel saw: `frames`, how many were read; `stood`, the controls of its first frame, each
// with its words; `changed`, each change of a control that stood, in a line: its box moved or resized, its words
// read otherwise, or it is not drawn; `covered`, each frame's line in which what is laid over the screen's head
// reaches down to a control of the panel; and `said`, the words laid over the head at the end, null with none.
export interface WatchedPanel { frames: number; stood: string[]; changed: string[]; covered: string[]; said: string | null }

export async function watchPanel(page: Page): Promise<() => Promise<WatchedPanel>> {
  await page.evaluate(beginPanel, KEPT_PANEL);
  await page.evaluate(() => new Promise<void>((done) => { requestAnimationFrame(() => requestAnimationFrame(() => done())); }));
  return async (): Promise<WatchedPanel> => {
    const frames = await page.evaluate(takenPanel, KEPT_PANEL);
    const first = frames[0];
    if (first === undefined) throw new Error("the watch read no frame");
    const was = new Map(first.controls.map((one) => [one[0], one]));
    const changed: string[] = [], covered: string[] = [];
    for (const frame of frames) {
      const now = new Map(frame.controls.map((one) => [one[0], one]));
      for (const [name, before] of was) {
        const one = now.get(name);
        if (one === undefined) {
          changed.push(String(frame.t) + " ms: " + name + " is not drawn");
          was.delete(name);
          continue;
        }
        const what: string[] = [];
        if (Math.abs(before[1] - one[1]) > 0.5) what.push("its top " + String(before[1]) + " -> " + String(one[1]));
        if (Math.abs(before[2] - one[2]) > 0.5) what.push("its left " + String(before[2]) + " -> " + String(one[2]));
        if (Math.abs(before[3] - one[3]) > 0.5) what.push("its height " + String(before[3]) + " -> " + String(one[3]));
        if (before[4] !== one[4]) what.push("its words [" + before[4] + "] -> [" + one[4] + "]");
        if (what.length > 0) {
          changed.push(String(frame.t) + " ms: " + name + ": " + what.join("; "));
          was.set(name, one);
        }
      }
      for (const name of now.keys()) if (!first.controls.some((one) => one[0] === name)) changed.push("a control came: " + name);
      const over = frame.was;
      if (over !== null) for (const one of frame.controls) if (one[1] < over[1] && one[1] + one[3] > over[0]) covered.push(String(frame.t) + " ms: " + one[0]);
    }
    return { frames: frames.length, stood: first.controls.map((one) => one[0] + ": " + one[4]), changed: [...new Set(changed)], covered, said: frames.at(-1)?.was?.[2] ?? null };
  };
}

// The rule as John gave it (2026-12-03, a hard stop: "If there is a button under my cursor, there should never, ever,
// be any way in which the content under that cursor can change without me explicitly changing it"): a watch on one
// point of the window, where a pointer rests. At every animation frame, what stands there: the control, by its test
// id and its act; the row or the screen it is of, by its item; its words; where its box is; whether it takes a press;
// and whether it is the element that stood there in the frame before. A frame in which the page is under the cover
// of a page that is put away is not read: nothing is shown him then.
type UnderRead = [of: string, control: string, words: string, top: number, left: number, takes: boolean, same: boolean];
interface UnderFrame { t: number; under: UnderRead | null }

const KEPT_UNDER = "__stillUnder";

function beginUnder(at: { name: string; x: number; y: number }): void {
  const frames: UnderFrame[] = [];
  Reflect.set(window, at.name, frames);
  const since = performance.now();
  let last: Element | null = null;
  const read = (): void => {
    if (Reflect.get(window, at.name) !== frames) return;
    const hit = document.elementFromPoint(at.x, at.y);
    // A page that is put away is under its cover and shows him nothing: such a frame is not read.
    if (hit?.closest('[data-testid="cover"]') != null) {
      requestAnimationFrame(read);
      return;
    }
    const control = hit?.closest("button, a, input, select, textarea, summary") ?? hit ?? null;
    if (control === null) frames.push({ t: Math.round(performance.now() - since), under: null });
    else {
      const row = control.closest('[data-testid="row"]'), screen = control.closest('[data-testid="item"], [data-testid="chat"], dialog');
      const of = row !== null ? "row " + (row.getAttribute("data-item") ?? "was " + (row.getAttribute("data-was") ?? ""))
        : screen !== null ? (screen.getAttribute("data-testid") ?? screen.tagName.toLowerCase()) + " " + (screen.getAttribute("data-item") ?? "") : "page";
      const box = control.getBoundingClientRect();
      frames.push({ t: Math.round(performance.now() - since), under: [of, (control.getAttribute("data-testid") ?? control.tagName.toLowerCase()) + " " + (control.getAttribute("data-action") ?? control.getAttribute("data-key") ?? ""),
        (control.textContent ?? "").trim(), Math.round(box.top * 10) / 10, Math.round(box.left * 10) / 10, !(control instanceof HTMLButtonElement && control.disabled), control === last || last === null] });
    }
    last = control;
    requestAnimationFrame(read);
  };
  requestAnimationFrame(read);
}

function takenUnder(name: string): UnderFrame[] {
  const kept: unknown = Reflect.get(window, name);
  Reflect.set(window, name, null);
  return Array.isArray(kept) ? kept.map((one: UnderFrame) => ({ t: one.t, under: one.under === null ? null : [...one.under] as UnderRead })) : [];
}

// What a watch of one point saw: `frames`, how many were read; `stood`, what stood there in the first, in a line;
// `changed`, each change of what stands there, in a line: another row's or another screen's, another control,
// other words, or a box elsewhere; `replaced`, the frames in which the element there is another than in the frame
// before, though it may read the same; and `takes`, whether what stands there at the end takes a press. A control
// that only waits, or that stands disabled in a row of what was, reads the same and stands where it stood: that is
// no change, and `takes` says it.
export interface WatchedPoint { frames: number; stood: string; changed: string[]; replaced: number[]; takes: boolean }

// The watch begins on the point (`x`, `y`) of the window of `page`; the function given back ends it and says what it saw.
export async function watchPoint(page: Page, x: number, y: number): Promise<() => Promise<WatchedPoint>> {
  await page.evaluate(beginUnder, { name: KEPT_UNDER, x, y });
  await page.evaluate(() => new Promise<void>((done) => { requestAnimationFrame(() => requestAnimationFrame(() => done())); }));
  return async (): Promise<WatchedPoint> => {
    const frames = await page.evaluate(takenUnder, KEPT_UNDER);
    const first = frames[0];
    if (first === undefined) throw new Error("the watch read no frame");
    const said = (under: UnderRead | null): string => (under === null ? "nothing" : under[0] + " | " + under[1] + " | " + under[2]);
    const changed: string[] = [], replaced: number[] = [];
    let was = first.under;
    for (const frame of frames) {
      const now = frame.under;
      const what: string[] = [];
      if (said(was) !== said(now)) what.push("[" + said(was) + "] -> [" + said(now) + "]");
      else if (was !== null && now !== null && (Math.abs(was[3] - now[3]) > 0.5 || Math.abs(was[4] - now[4]) > 0.5)) what.push("its box " + String(was[3]) + "," + String(was[4]) + " -> " + String(now[3]) + "," + String(now[4]));
      if (what.length > 0) changed.push(String(frame.t) + " ms: " + what.join("; "));
      if (now !== null && !now[6]) replaced.push(frame.t);
      was = now;
    }
    return { frames: frames.length, stood: said(first.under), changed, replaced, takes: frames.at(-1)?.under?.[5] ?? false };
  };
}

