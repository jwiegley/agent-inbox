// A frame recorder for the page, and what it makes of the frames (John's
// word of 2026-12-02: the page flickers as he presses its buttons). It is a
// probe's helper and no spec's: e2e/flicker/flicker.probe.ts drives it, under
// a configuration of its own, and no run of the suite loads it.
//
// In the page, at every animation frame while a window is open, each element
// that carries a `data-testid` and stands in the window with a box is read:
// its box, its words, its opacity, whether the engine counts it visible, and
// its look, which is its colours, its outline, its shadow and its weight.
// A frame keeps only what changed since the frame before: an element that
// came, one whose reading changed, one that went. Beside them it keeps how
// many elements the document gained and lost in that frame, by a
// MutationObserver, the tallest scroll height, and every CSS transition and
// animation that started. An element is known twice over: by a number that
// is the DOM node's own, for as long as that node lives, and by a key, the
// path of test ids down to it with what tells one row or option from
// another. A key that is drawn by another node from one frame to the next is
// a subtree that was mounted anew.
//
// A window opens `LEAD_MS` before a press and closes some seconds after it.
// What is made of it, here in Node (`flickers`), is a list of the things an
// eye would call a flicker, each with when it began after the press and how
// long it lasted:
//
// - `gone-back`: a key that was drawn, was not drawn, and was drawn again
//   within `BACK_MS`; `transient`: one that was not there before the press,
//   came, and went again within `BACK_MS`;
// - `text-flip`: words that read A, then B, then A again within `BACK_MS`,
//   or that passed through nothing between two readings;
// - `rect-bounce`: a box that moved or changed size and came back, and
//   `look-flip`: a look that changed and came back;
// - `staged`: the page's answer to the press drawn over several frames, with
//   which frames and how far apart, where one frame would have held it;
// - `dim`: controls drawn at part of their strength, as a disabled button
//   is, and at full strength within `BACK_MS`: a control that waits a moment
//   before it takes a press, drawn as one that cannot be pressed;
// - `shift`: a frame in which elements that stayed moved. One such frame
//   after a press is the page's answer to it; more than one, apart, is a
//   layout that settled in steps;
// - `remount`: a key drawn by another node at the same place with the same
//   words; and `churn`, a frame in which the document lost and gained many
//   elements at once;
// - `rows`: a frame in which a list's rows in view came, went or were drawn
//   by new nodes, with how many of how many: an update that is one row's
//   and replaces every row's nodes shows here;
// - `fade`: a transition or an animation that started.
//
// The reading costs time in the page, some milliseconds a frame where the
// document holds a few hundred test ids, so the frames of a window come a
// little further apart than the screen's own: the times are the page's
// `performance.now()`, and say what happened in which order and for about
// how long. Nothing here writes to hera or touches what the page keeps.
import type { Locator, Page } from "@playwright/test";

// How long before a press its window opens, how long a state may last and
// still be told as one that came back (the eye calls the shorter of them a
// flicker, and the longer a blink), how far a box may move and count as
// still, and how long after its first frame a press's answer is one answer.
export const LEAD_MS = 150;
export const BACK_MS = 1_500;
const STILL_PX = 0.75;
// The opacity from which an element is at its full strength.
const FULL = 0.95;
const ANSWER_MS = 1_000;

// One element as read in one frame: its box, its opacity, whether the engine
// counts it visible, its words, and its look as a place in the recording's `looks`.
export interface Reading { x: number; y: number; w: number; h: number; opacity: number; visible: boolean; text: string; look: number }

// One frame: the page's time, the elements that came or changed (by node),
// the nodes that went, the elements the document gained and lost, where the
// largest loss was, and the document's scroll height.
export interface Frame { t: number; set: [number, Reading][]; gone: number[]; added: number; removed: number; where: string; scroll: number }

// A transition or an animation that started: when, which event, on which key, which property or name, and its length as the sheet gives it.
export interface Started { t: number; type: string; key: string; name: string; length: string }

// A window's recording: the press's label, the page's time at the press,
// every frame from the window's opening, the key of each node, the pressed
// element's key where one was named, what started, and each look read.
export interface Recording { label: string; pressed: number; frames: Frame[]; keys: Record<number, string>; target: string | null; started: Started[]; looks: string[]; engine: string }

// One thing an eye would call a flicker.
export interface Flicker { kind: string; atMs: number; forMs: number; key: string; what: string }

// The recorder put into the page, once for a document: it reads nothing until a window is opened.
export async function installRecorder(page: Page): Promise<void> {
  await page.evaluate(() => {
    if (Reflect.get(window, "__frames") !== undefined) return;
    const ids = new WeakMap<Element, number>(), keys: Record<number, string> = {}, looks: string[] = [], lookAt = new Map<string, number>();
    const lookOf = (sheet: CSSStyleDeclaration): number => {
      const look = [
        sheet.color, sheet.backgroundColor, sheet.borderTopWidth === "0px" ? "" : sheet.borderTopWidth + " " + sheet.borderTopColor, sheet.outlineStyle === "none" ? "" : sheet.outlineWidth + " " + sheet.outlineColor,
        sheet.boxShadow === "none" ? "" : sheet.boxShadow, sheet.fontWeight, sheet.textDecorationLine === "none" ? "" : sheet.textDecorationLine,
      ].join(" | ");
      let at = lookAt.get(look);
      if (at === undefined) {
        at = looks.length;
        looks.push(look);
        lookAt.set(look, at);
      }
      return at;
    };
    const state = {
      next: 1, last: new Map<number, string>(), frames: [] as unknown[], started: [] as unknown[], open: false, added: 0, removed: 0, where: "", most: 0,
      label: "", pressed: 0, target: null as string | null,
    };
    const TELLS = ["data-item", "data-closed", "data-key", "data-action", "data-section", "data-message-id", "data-root", "data-kind", "data-sheet", "data-word"];
    const part = (one: Element): string => {
      const id = one.getAttribute("data-testid") ?? "";
      for (const name of TELLS) {
        const value = one.getAttribute(name);
        if (value !== null && value !== "") return id + "[" + value.slice(0, 40) + "]";
      }
      return id;
    };
    const keyOf = (one: Element): string => {
      const parts: string[] = [];
      for (let at: Element | null = one; at !== null; at = at.parentElement) if (at.hasAttribute("data-testid")) parts.unshift(part(at));
      return parts.slice(-5).join("/");
    };
    const idOf = (one: Element): number => {
      let id = ids.get(one);
      if (id === undefined) {
        id = state.next;
        state.next += 1;
        ids.set(one, id);
        keys[id] = keyOf(one);
      }
      return id;
    };
    const sized = (node: Node): number => (node instanceof Element ? 1 + node.querySelectorAll("*").length : 0);
    new MutationObserver((records) => {
      if (!state.open) return;
      for (const record of records) {
        let lost = 0;
        for (const node of record.addedNodes) state.added += sized(node);
        for (const node of record.removedNodes) lost += sized(node);
        state.removed += lost;
        if (lost > state.most && record.target instanceof Element) {
          state.most = lost;
          const holder = record.target.closest("[data-testid]");
          state.where = holder === null ? record.target.tagName.toLowerCase() : keyOf(holder);
        }
      }
    }).observe(document.documentElement, { subtree: true, childList: true });
    for (const type of ["transitionrun", "animationstart"]) document.addEventListener(type, (event) => {
      if (!state.open || !(event.target instanceof Element)) return;
      const holder = event.target.closest("[data-testid]"), sheet = getComputedStyle(event.target);
      const name = event instanceof TransitionEvent ? event.propertyName : event instanceof AnimationEvent ? event.animationName : "";
      state.started.push({
        t: performance.now(), type, key: (holder === null ? "" : keyOf(holder)) + " <" + event.target.tagName.toLowerCase() + "." + String(event.target.getAttribute("class") ?? "").split(" ")[0] + ">",
        name, length: type === "transitionrun" ? sheet.transitionDuration : sheet.animationDuration,
      });
    }, true);
    const read = (): void => {
      if (!state.open) return;
      const high = window.innerHeight, wide = window.innerWidth, now = new Map<number, string>();
      const set: unknown[] = [], gone: number[] = [];
      for (const one of document.querySelectorAll("[data-testid]")) {
        const box = one.getBoundingClientRect();
        if (box.width <= 0 || box.height <= 0 || box.bottom <= 0 || box.top >= high || box.right <= 0 || box.left >= wide) continue;
        const sheet = getComputedStyle(one), half = (n: number): number => Math.round(n * 2) / 2;
        const seen = typeof one.checkVisibility === "function" ? one.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : sheet.visibility !== "hidden";
        // The words of an element that holds no other test id are its whole text; of one that does, the text of its own nodes.
        let text = "";
        if (one.querySelector("[data-testid]") === null) text = one.textContent ?? "";
        else for (const node of one.childNodes) if (node.nodeType === Node.TEXT_NODE) text += node.textContent ?? "";
        const reading = { x: half(box.left), y: half(box.top), w: half(box.width), h: half(box.height), opacity: Number(sheet.opacity), visible: seen, text: text.replace(/\s+/g, " ").trim().slice(0, 100), look: lookOf(sheet) };
        const id = idOf(one), as = JSON.stringify(reading);
        now.set(id, as);
        if (state.last.get(id) !== as) set.push([id, reading]);
      }
      for (const id of state.last.keys()) if (!now.has(id)) gone.push(id);
      state.last = now;
      state.frames.push({ t: performance.now(), set, gone, added: state.added, removed: state.removed, where: state.where, scroll: document.documentElement.scrollHeight });
      state.added = 0;
      state.removed = 0;
      state.where = "";
      state.most = 0;
      requestAnimationFrame(read);
    };
    Reflect.set(window, "__frames", {
      open: (label: string): void => {
        state.label = label;
        state.frames = [];
        state.started = [];
        state.last = new Map();
        state.pressed = 0;
        state.target = null;
        state.open = true;
        requestAnimationFrame(read);
      },
      press: (target: Element | null): void => {
        state.pressed = performance.now();
        state.target = target === null ? null : keyOf(target.closest("[data-testid]") ?? target);
      },
      close: (): unknown => {
        state.open = false;
        return { label: state.label, pressed: state.pressed, frames: state.frames, keys, target: state.target, started: state.started, looks };
      },
    });
  });
}

// What a press is: something done to the page, or to the fleet behind it.
export interface Press {
  // The element that is pressed, where the press is one on the page: what moves inside it is its own answer, and no shift.
  on?: Locator;
  // The press itself.
  act: () => Promise<void> | void;
  // How long after the press the window stays open, in ms.
  ms?: number;
  // Pictures of the page, each taken about so many ms after the press and written where `path` says. A picture costs the page
  // some frames, so a window with pictures is for showing a state that lasts, and not for timing it.
  shots?: { atMs: readonly number[]; path: (atMs: number) => string };
}

// One window: opened, the press made `LEAD_MS` later, and closed `ms` after
// it. The page must hold the recorder (installRecorder), which a load takes
// away: a press that loads another document is not one for this.
export async function recordPress(page: Page, label: string, press: Press): Promise<Recording> {
  await installRecorder(page);
  await page.evaluate((name) => {
    const recorder: unknown = Reflect.get(window, "__frames");
    (recorder as { open: (label: string) => void }).open(name);
  }, label);
  await page.waitForTimeout(LEAD_MS);
  const mark = (target: Element | null): void => {
    const recorder: unknown = Reflect.get(window, "__frames");
    (recorder as { press: (target: Element | null) => void }).press(target);
  };
  if (press.on === undefined) await page.evaluate(() => {
    const recorder: unknown = Reflect.get(window, "__frames");
    (recorder as { press: (target: Element | null) => void }).press(null);
  });
  else await press.on.evaluate(mark);
  const began = Date.now(), whole = press.ms ?? 3_000;
  await press.act();
  for (const atMs of press.shots === undefined ? [] : [...press.shots.atMs].sort((a, b) => a - b)) {
    await page.waitForTimeout(Math.max(0, atMs - (Date.now() - began)));
    await page.screenshot({ path: press.shots?.path(atMs), animations: "allow", caret: "initial" });
  }
  await page.waitForTimeout(Math.max(0, whole - (Date.now() - began)));
  const taken: unknown = await page.evaluate(() => {
    const recorder: unknown = Reflect.get(window, "__frames");
    return (recorder as { close: () => unknown }).close();
  });
  const browser = page.context().browser();
  return { ...(taken as Omit<Recording, "engine">), engine: browser === null ? "" : browser.browserType().name() };
}

// The words of a placeholder: nothing, an ellipsis, or a line that says it is loading.
const PLACEHOLDER = /^(?:|\u2026|\.\.\.|Loading\b.*|Reading\b.*)$/;

function moved(a: Reading, b: Reading): boolean {
  return Math.abs(a.x - b.x) > STILL_PX || Math.abs(a.y - b.y) > STILL_PX || Math.abs(a.w - b.w) > STILL_PX || Math.abs(a.h - b.h) > STILL_PX;
}

function shown(reading: Reading | undefined): boolean {
  return reading !== undefined && reading.visible && reading.opacity > 0.05;
}

// The keys whose words are a clock's: they change by themselves, and no press makes them.
const CLOCK = /(?:^|\/)(?:freshness|health-freshness|row-age|item-status|session-age|conductor-line)$/;

// The keys that are a list's rows: the stream's, live and closed, the Fleet's and the History's.
const ROW = /(?:^|\/)(?:row|row-closed|session-row|conductor-row|history-row)(?:\[[^\]]*\])?$/;

// What differs between two looks, part by part.
const PARTS = ["colour", "ground", "border", "outline", "shadow", "weight", "line"];
function differ(a: string, b: string): string {
  const from = a.split(" | "), to = b.split(" | "), said: string[] = [];
  PARTS.forEach((name, at) => {
    if (from[at] !== to[at]) said.push(name + " " + (from[at] === "" ? "none" : from[at] ?? "") + " -> " + (to[at] === "" ? "none" : to[at] ?? ""));
  });
  return said.join("; ");
}

// The shortest keys of `keys`: one that lies under another of them is left out, so that a subtree is named by its top.
function tops(keys: readonly string[]): string[] {
  const all = [...new Set(keys)].sort((a, b) => a.length - b.length), kept: string[] = [];
  for (const key of all) if (!kept.some((top) => key.startsWith(top + "/"))) kept.push(key);
  return kept;
}

// What an eye would call a flicker in `recording`, in the order it began.
export function flickers(recording: Recording): Flicker[] {
  const { frames, keys, pressed, target } = recording;
  const found: Flicker[] = [];
  const after = (t: number): number => Math.round(t - pressed);
  // Each frame whole: every node drawn in it, with its reading.
  const whole: Map<number, Reading>[] = [];
  let state = new Map<number, Reading>();
  for (const frame of frames) {
    state = new Map(state);
    for (const [id, reading] of frame.set) state.set(id, reading);
    for (const id of frame.gone) state.delete(id);
    whole.push(state);
  }
  const keyOf = (id: number): string => keys[id] ?? "?";
  const own = (key: string): boolean => target !== null && (key === target || key.startsWith(target + "/"));
  // Each key through the frames: whether it is drawn, by which nodes, where, and with which words.
  interface Drawn { nodes: string; text: string; box: Reading | null; faint: number }
  const byKey = new Map<string, (Drawn | null)[]>();
  whole.forEach((nodes, at) => {
    const here = new Map<string, { ids: number[]; texts: string[]; box: Reading; faint: number }>();
    for (const [id, reading] of nodes) {
      if (!shown(reading)) continue;
      const key = keyOf(id), one = here.get(key);
      if (one === undefined) here.set(key, { ids: [id], texts: [reading.text], box: reading, faint: reading.opacity });
      else {
        one.ids.push(id);
        one.texts.push(reading.text);
        one.faint = Math.min(one.faint, reading.opacity);
      }
    }
    for (const [key, one] of here) {
      let line = byKey.get(key);
      if (line === undefined) {
        line = frames.map(() => null);
        byKey.set(key, line);
      }
      line[at] = { nodes: one.ids.join(","), text: one.texts.join(" | "), box: one.ids.length === 1 ? one.box : null, faint: one.faint };
    }
  });
  const time = (at: number): number => frames[at]?.t ?? 0;
  const first = frames.findIndex((frame) => frame.t >= pressed);
  const remounted: { at: number; key: string }[] = [];
  // The keys drawn faint from one frame and at full strength from another, by the two frames.
  const lit = new Map<string, { from: number; to: number; faint: number; keys: string[] }>();
  for (const [key, line] of byKey) {
    let faintFrom: number | null = null, faintest = 1;
    line.forEach((drawn, at) => {
      if (drawn === null || drawn.faint >= FULL) {
        if (drawn !== null && faintFrom !== null && faintFrom >= first && time(at) - time(faintFrom) <= BACK_MS) {
          const name = String(faintFrom) + ">" + String(at), had = lit.get(name);
          if (had === undefined) lit.set(name, { from: faintFrom, to: at, faint: faintest, keys: [key] });
          else had.keys.push(key);
        }
        faintFrom = null;
        faintest = 1;
      } else {
        if (faintFrom === null) faintFrom = at;
        faintest = Math.min(faintest, drawn.faint);
      }
    });
    // Runs of the same state, as [from, to) with what was drawn.
    const runs: { from: number; to: number; drawn: Drawn | null }[] = [];
    line.forEach((drawn, at) => {
      const run = runs.at(-1), same = run !== undefined && (run.drawn === null) === (drawn === null);
      if (same && run !== undefined) run.to = at + 1;
      else runs.push({ from: at, to: at + 1, drawn });
    });
    runs.forEach((run, place) => {
      const before = runs[place - 1], next = runs[place + 1];
      if (before === undefined || next === undefined || run.from < first) return;
      const lasted = time(run.to) - time(run.from);
      if (lasted > BACK_MS) return;
      if (run.drawn === null) found.push({ kind: "gone-back", atMs: after(time(run.from)), forMs: Math.round(lasted), key, what: "not drawn for " + String(run.to - run.from) + " frame(s), then drawn again" });
      else if (place === 1 && before.drawn === null && before.from === 0) found.push({ kind: "transient", atMs: after(time(run.from)), forMs: Math.round(lasted), key, what: "came and went: " + JSON.stringify(run.drawn.text.slice(0, 60)) });
    });
    // Words and boxes, among the frames where the key is drawn by one node.
    const texts: { at: number; text: string }[] = [], boxes: { at: number; box: Reading }[] = [], worn: { at: number; look: number }[] = [];
    line.forEach((drawn, at) => {
      if (drawn === null) return;
      if (texts.at(-1)?.text !== drawn.text) texts.push({ at, text: drawn.text });
      if (drawn.box !== null && worn.at(-1)?.look !== drawn.box.look) worn.push({ at, look: drawn.box.look });
      const last = boxes.at(-1);
      if (drawn.box !== null && (last === undefined || moved(last.box, drawn.box))) boxes.push({ at, box: drawn.box });
      const was = line[at - 1];
      if (was !== null && was !== undefined && was.nodes !== drawn.nodes && was.text === drawn.text && was.nodes.split(",").length === drawn.nodes.split(",").length && at >= first)
        remounted.push({ at, key });
    });
    for (let place = 1; place + 1 < texts.length; place += 1) {
      const a = texts[place - 1], b = texts[place], c = texts[place + 1];
      if (a === undefined || b === undefined || c === undefined || b.at < first || CLOCK.test(key)) continue;
      const lasted = time(c.at) - time(b.at);
      if (lasted > BACK_MS) continue;
      if (a.text === c.text) found.push({ kind: "text-flip", atMs: after(time(b.at)), forMs: Math.round(lasted), key, what: JSON.stringify(a.text.slice(0, 40)) + " -> " + JSON.stringify(b.text.slice(0, 40)) + " -> back" });
      else if (PLACEHOLDER.test(b.text) && a.text !== "" && c.text !== "") found.push({ kind: "text-flip", atMs: after(time(b.at)), forMs: Math.round(lasted), key, what: "through " + JSON.stringify(b.text) + " between " + JSON.stringify(a.text.slice(0, 30)) + " and " + JSON.stringify(c.text.slice(0, 30)) });
    }
    for (let place = 1; place + 1 < worn.length; place += 1) {
      const a = worn[place - 1], b = worn[place], c = worn[place + 1];
      if (a === undefined || b === undefined || c === undefined || b.at < first) continue;
      const lasted = time(c.at) - time(b.at);
      if (lasted <= BACK_MS && a.look === c.look) found.push({ kind: "look-flip", atMs: after(time(b.at)), forMs: Math.round(lasted), key, what: differ(recording.looks[a.look] ?? "", recording.looks[b.look] ?? "") + ", and back" });
    }
    for (let place = 1; place + 1 < boxes.length; place += 1) {
      const a = boxes[place - 1], b = boxes[place], c = boxes[place + 1];
      if (a === undefined || b === undefined || c === undefined || b.at < first || own(key)) continue;
      const lasted = time(c.at) - time(b.at);
      if (lasted <= BACK_MS && !moved(a.box, c.box)) found.push({ kind: "rect-bounce", atMs: after(time(b.at)), forMs: Math.round(lasted), key, what: "by " + String(b.box.x - a.box.x) + "," + String(b.box.y - a.box.y) + " size " + String(b.box.w - a.box.w) + "," + String(b.box.h - a.box.h) + ", and back" });
    }
  }
  for (const one of lit.values()) found.push({
    kind: "dim", atMs: after(time(one.from)), forMs: Math.round(time(one.to) - time(one.from)), key: one.keys[0] ?? "",
    what: String(one.keys.length) + " control(s) drawn at " + String(one.faint) + " of their strength, then at full: " + one.keys.map((key) => key.split("/").at(-1) ?? key).slice(0, 6).join(", ") + (one.keys.length > 6 ? ", and " + String(one.keys.length - 6) + " more" : ""),
  });
  // A subtree mounted anew is named by its top, once for each frame it happened in.
  for (const at of [...new Set(remounted.map((one) => one.at))].sort((a, b) => a - b)) {
    const here = remounted.filter((one) => one.at === at).map((one) => one.key);
    for (const key of tops(here)) found.push({ kind: "remount", atMs: after(time(at)), forMs: 0, key, what: String(here.filter((one) => one === key || one.startsWith(key + "/")).length) + " key(s) drawn by new nodes, the same words in their places" });
  }
  // The rows of a list, frame by frame: how many in view came, went, or were drawn by other nodes than in the frame before.
  const rowLines = [...byKey].filter(([key]) => ROW.test(key));
  frames.forEach((frame, at) => {
    if (at < first || at === 0) return;
    let stood = 0, anew = 0, came = 0, went = 0;
    for (const [, line] of rowLines) {
      const was = line[at - 1] ?? null, now = line[at] ?? null;
      if (was !== null && now !== null) {
        stood += 1;
        if (was.nodes !== now.nodes) anew += 1;
      } else if (now !== null) came += 1;
      else if (was !== null) went += 1;
    }
    if (anew + came + went > 0) found.push({
      kind: "rows", atMs: after(frame.t), forMs: 0, key: "",
      what: "of " + String(stood + went) + " row(s) in view, " + String(anew) + " drawn by new nodes, " + String(went) + " went and " + String(came) + " came; the document lost " + String(frame.removed) + " elements and gained " + String(frame.added),
    });
  });
  // The frames in which elements that stayed moved, joined where they follow one another.
  const steps: { from: number; to: number; count: number; far: number; key: string }[] = [];
  whole.forEach((nodes, at) => {
    const was = whole[at - 1];
    if (was === undefined || at < first) return;
    let count = 0, far = 0, example = "";
    for (const [id, reading] of nodes) {
      const before = was.get(id), key = keyOf(id);
      if (before === undefined || !shown(before) || !shown(reading) || !moved(before, reading) || own(key)) continue;
      count += 1;
      const by = Math.max(Math.abs(reading.x - before.x), Math.abs(reading.y - before.y), Math.abs(reading.w - before.w), Math.abs(reading.h - before.h));
      if (by > far) {
        far = by;
        example = key;
      }
    }
    if (count === 0) return;
    const last = steps.at(-1);
    if (last !== undefined && last.to === at) {
      last.to = at + 1;
      last.count = Math.max(last.count, count);
      if (far > last.far) {
        last.far = far;
        last.key = example;
      }
    } else steps.push({ from: at, to: at + 1, count, far, key: example });
  });
  steps.forEach((step, place) => found.push({
    kind: "shift", atMs: after(time(step.from)), forMs: Math.round(time(step.to - 1) - time(step.from)), key: step.key,
    what: "step " + String(place + 1) + " of " + String(steps.length) + ": " + String(step.count) + " element(s) that stayed moved, by up to " + String(step.far) + " px, over " + String(step.to - step.from) + " frame(s)",
  }));
  frames.forEach((frame, at) => {
    if (at >= first && frame.removed >= 20 && frame.added >= 20)
      found.push({ kind: "churn", atMs: after(frame.t), forMs: 0, key: frame.where, what: String(frame.removed) + " elements out and " + String(frame.added) + " in, in one frame" });
  });
  // The frames of the press's answer: from the first frame after the press in
  // which anything drawn changed, each frame within `ANSWER_MS` of it that
  // changed something too. More than one is an answer drawn in steps.
  // A frame in which only a clock's words changed is none of them, nor one in which only the pressed element changed its look.
  const changed: number[] = [];
  frames.forEach((frame, at) => {
    const before = whole[at - 1];
    if (at < first || before === undefined) return;
    const real = frame.gone.length > 0 || frame.set.some(([id, reading]) => {
      const was = before.get(id), key = keyOf(id);
      if (was === undefined) return true;
      if (CLOCK.test(key)) return false;
      if (moved(was, reading) || was.visible !== reading.visible || was.opacity !== reading.opacity || was.text !== reading.text) return true;
      return was.look !== reading.look && !own(key);
    });
    if (real) changed.push(at);
  });
  const began = changed[0];
  if (began !== undefined) {
    const answer = changed.filter((at) => time(at) - time(began) <= ANSWER_MS);
    if (answer.length > 1) found.push({
      kind: "staged", atMs: after(time(began)), forMs: Math.round(time(answer.at(-1) ?? began) - time(began)), key: target ?? "", what: "the answer was drawn in " + String(answer.length) + " frames, at " + answer.map((at) => String(after(time(at)))).join(", ") + " ms",
    });
  }
  const fades = new Map<string, Started & { count: number }>();
  for (const one of recording.started) {
    if (one.t < pressed) continue;
    const name = one.type + " " + one.name + " " + one.length + " " + one.key, had = fades.get(name);
    if (had === undefined) fades.set(name, { ...one, count: 1 });
    else had.count += 1;
  }
  for (const one of fades.values()) found.push({ kind: "fade", atMs: after(one.t), forMs: Math.round(Number.parseFloat(one.length) * 1000) || 0, key: one.key, what: one.type + " of " + one.name + " (" + one.length + ")" + (one.count > 1 ? ", " + String(one.count) + " times" : "") });
  return found.sort((a, b) => a.atMs - b.atMs);
}

// What a window held besides: how many frames, how far apart at the most, and when the document last changed after the press.
export function shape(recording: Recording): { frames: number; widestGapMs: number; lastChangeMs: number; elementsOut: number; elementsIn: number } {
  const { frames, pressed } = recording;
  let widest = 0, last = 0, out = 0, into = 0;
  frames.forEach((frame, at) => {
    const before = frames[at - 1];
    if (before !== undefined) widest = Math.max(widest, frame.t - before.t);
    if (frame.t < pressed) return;
    if (frame.set.length > 0 || frame.gone.length > 0) last = frame.t - pressed;
    out += frame.removed;
    into += frame.added;
  });
  return { frames: frames.length, widestGapMs: Math.round(widest), lastChangeMs: Math.round(last), elementsOut: out, elementsIn: into };
}

// A window told frame by frame, for a reader: at each frame after the press
// in which anything drawn changed, the time, the keys that came and the keys
// that went, each named by its top, the keys whose words changed with the
// words, how many that stayed moved, how many changed their strength and
// how many their look (with the first of each), and what the document lost
// and gained.
export function story(recording: Recording): string[] {
  const { frames, keys, pressed, looks } = recording;
  const lines: string[] = [];
  let state = new Map<number, Reading>();
  let drawn = new Set<string>();
  const few = (all: readonly string[], most = 6): string => {
    const named = tops(all);
    return named.slice(0, most).join(", ") + (named.length > most ? ", and " + String(named.length - most) + " more" : "");
  };
  frames.forEach((frame, at) => {
    const was = state;
    state = new Map(state);
    for (const [id, reading] of frame.set) state.set(id, reading);
    for (const id of frame.gone) state.delete(id);
    const now = new Set<string>();
    for (const [id, reading] of state) if (shown(reading)) now.add(keys[id] ?? "?");
    const came = [...now].filter((key) => !drawn.has(key)), went = [...drawn].filter((key) => !now.has(key));
    const words: string[] = [], shifted: string[] = [], dressed: string[] = [], faded: string[] = [];
    for (const [id, reading] of frame.set) {
      const before = was.get(id), key = keys[id] ?? "?";
      if (before === undefined || !shown(before) || !shown(reading)) continue;
      if (before.text !== reading.text) words.push(key + " " + JSON.stringify(before.text.slice(0, 40)) + " -> " + JSON.stringify(reading.text.slice(0, 40)));
      if (moved(before, reading)) shifted.push(key + " by " + String(reading.x - before.x) + "," + String(reading.y - before.y) + " size " + String(reading.w - before.w) + "," + String(reading.h - before.h));
      if (before.opacity !== reading.opacity) faded.push(key + " " + String(before.opacity) + " -> " + String(reading.opacity));
      if (before.look !== reading.look) dressed.push(key + " (" + differ(looks[before.look] ?? "", looks[reading.look] ?? "") + ")");
    }
    if (at > 0 && frame.t >= pressed && (came.length > 0 || went.length > 0 || words.length > 0 || shifted.length > 0 || dressed.length > 0 || faded.length > 0 || frame.removed + frame.added >= 20))
      lines.push(String(Math.round(frame.t - pressed)).padStart(6) + " ms  +" + String(came.length) + " -" + String(went.length) + "  dom -" + String(frame.removed) + " +" + String(frame.added)
        + (came.length > 0 ? "  came: " + few(came) : "") + (went.length > 0 ? "  went: " + few(went) : "")
        + (words.length > 0 ? "  words: " + words.slice(0, 3).join("; ") + (words.length > 3 ? "; and " + String(words.length - 3) + " more" : "") : "")
        + (shifted.length > 0 ? "  moved " + String(shifted.length) + ": " + shifted.slice(0, 2).join("; ") : "")
        + (faded.length > 0 ? "  strength " + String(faded.length) + ": " + faded.slice(0, 2).join("; ") : "")
        + (dressed.length > 0 ? "  look " + String(dressed.length) + ": " + dressed.slice(0, 2).join("; ") : ""));
    drawn = now;
  });
  return lines;
}
