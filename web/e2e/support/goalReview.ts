// What the cases of a task list's whole review share (CC-176; John's choice
// of 2026-12-08, "One Confirm"; e2e/goal-review.spec.ts).
//
// The fleet's part: `dev-fleet goal-tasks` stops dev-goal, the fleet's one
// Pi session with a pane, in the review that pi-goal-x's `set_goal_tasks`
// shows a page at a time (gateway/README.md, "The development gateway"), of
// three pages, or with `--long` of eighteen over the goal's own tasks; with
// `--slow` the pane draws each next page 0.8 s late, and with `--differs-at`
// one page is not as the session's record says, at which hera's walk stops.
// The development gateway reads the review itself, makes ONE item of it, and
// at his Confirm turns every page in the pane.
//
// Two stand-ins, for what that session cannot bring about, each on the open
// item's way to the page as support/typedRow.ts has it, with nothing of the
// gateway or of the fleet changed:
// - a review as long as hera serves one, 240 lines, with lines of 80
//   characters and more, a word of 120, subtasks two and four spaces under
//   their tasks and a blank line (`longReview`). An answer from the page
//   would carry the digest of the item as changed, so no case presses an
//   answer of it;
// - a review that ended at its terminal under hera's walk
//   (`endsAtTheTerminal`): no command of the fleet ends a review under a
//   walk, so from the page hera says she is at, the item is served as she
//   closes it then, `refused` under `review_finished`, and stays so.
//
// And a watch on the page at every animation frame (`watchWalk`), as
// support/still.ts watches a list: the strip's line and its box, the rows of
// the list, and of the item's screen in front its line, its answers, its
// block and how far it is scrolled. A frame is kept only where it reads
// otherwise than the one before.
import type { BrowserContext, Page } from "@playwright/test";
import { digestOf } from "./digest";
import { fleet } from "./fleet";
import { standsIn, standsInBy } from "./typedRow";

// The fleet's session, the item's question and its two answers (the gateway's vocab.py, TASKS_TITLE and TASKS_ROWS).
export const GOAL = "dev-goal";
export const ASK = "Task list confirmation";
export const CONFIRM = "Confirm task list", KEEP = "Keep current tasks", NEXT_PAGE = "Next page";
// hera's receipts (vocab.py): a page turned, the review confirmed or kept, and the walk's two ends that confirm nothing.
export const RECORDED = "\u2713 Recorded";
export const turning = (page: number, pages: number): string => "Confirming: page " + String(page) + " of " + String(pages);
export const stoppedAt = (page: number, pages: number): string =>
  "Stopped at page " + String(page) + " of " + String(pages) + ": nothing was confirmed. Go on a page at a time, or finish at the terminal";
export const finishedAt = (page: number, pages: number, what: "was confirmed" | "was kept" | "ended"): string =>
  "Stopped at page " + String(page) + " of " + String(pages) + ": the review " + what + " at the terminal";
// Her sentence under the review's block, of a review of `pages` pages (the gateway's shape/goalask.py).
export const sentence = (pages: number): string =>
  "This review has " + String(pages) + " pages at the terminal. Confirm turns each page that is left there, checked against what is shown here before its key, and confirms the last.";
// What the pane says once its review is confirmed, and once it is kept (the gateway's devfleet/panes.py, TASKS_REPLIES).
export const PANE_SET = "The task list is set.", PANE_KEPT = "The task list stays as it was.";

// A fresh review of dev-goal's (`dev-fleet goal-tasks` with `flags`): how many pages it has, as the command says. The fleet refuses while a
// dialog of the session's is open, which is thrown.
export function goalTasks(flags: readonly string[] = []): number {
  const done = fleet(["goal-tasks", ...flags]);
  const told = /a task list waits for its review \((\d+) pages/.exec(done.stdout);
  if (done.status !== 0 || told === null) throw new Error("dev-fleet goal-tasks " + flags.join(" ") + " failed; it printed:\n" + done.stdout + done.stderr);
  return Number(told[1]);
}

// dev-goal taken away whole, whatever stands in its pane; nothing where there is none.
export function endGoalTasks(): void {
  const done = fleet(["goal-tasks", "--end"]);
  if (done.status !== 0) throw new Error("dev-fleet goal-tasks --end failed; it printed:\n" + done.stdout + done.stderr);
}

// What the id of the call begins with on a whole review's item, and on a page's own (the gateway's shape/goalask.py).
const WHOLE = "pi-goal-tasks:";

// Whether `value` is an item of a whole review as hera serves it.
function isReview(value: Record<string, unknown>): boolean {
  const native: unknown = value["native"];
  const call: unknown = typeof native === "object" && native !== null ? Reflect.get(native, "tool_use_id") : null;
  return typeof value["id"] === "string" && value["kind"] === "poll" && typeof call === "string" && call.startsWith(WHOLE);
}

// The lines of a made-up review of `count` lines: the goal's tasks with their progress, a blank line, and the proposed list, whose tasks are
// lines of 80 characters and more, each third with a subtask two spaces under it and each ninth with one four under that; and one line that is
// a single word of 120 characters, as a path or a hash is.
export function reviewLines(count: number): string[] {
  const lines = ["Current completion gate: enabled", "- \"t1\": \"Write the index page\" [complete] evidence: \"written, and read through twice on a phone and beside a list\"",
    "- \"t2\": \"Run the fixture's checks\" [pending]", "  - \"t2a\": \"Check the links\" [pending]", "", "Proposed completion gate: enabled"];
  for (let at = 1; lines.length < count - 1; at += 1) {
    lines.push("- \"s" + String(at) + "\": \"Made-up step " + String(at) + " of a plan whose every step is said at length, so that a line of it is longer than a phone is wide\"");
    if (at % 3 === 0 && lines.length < count - 1)
      lines.push("  - \"s" + String(at) + "a\": \"A made-up subtask of step " + String(at) + ", two spaces under it, and long enough to be carried on under its own indent\"");
    if (at % 9 === 0 && lines.length < count - 1)
      lines.push("    - \"s" + String(at) + "a1\": \"A subtask of that subtask, four spaces in, which wraps under the fourth column and no other\"");
  }
  lines.push("- \"last\": \"" + "x".repeat(120) + "\"");
  return lines;
}

// The context hera serves of a review whose lines are `lines`, of `pages` pages: the call's summary, the review in a fence, and her sentence.
export function reviewContext(lines: readonly string[], pages: number): string {
  return ["A long plan", "```text\n" + lines.join("\n") + "\n```", sentence(pages)].join("\n\n");
}

// For every page of `context` loaded from now on: the open review of dev-goal's shows `lines` in its block, as a review of `pages` pages.
export function longReview(context: BrowserContext, lines: readonly string[], pages: number): Promise<void> {
  return standsIn(context, GOAL, (whole) => (isReview(whole) ? { ...whole, context: reviewContext(lines, pages), context_format: "markdown" } : whole));
}

// The page that hera's receipt says she is at, `Confirming: page 4 of 18`; null for any other line.
function pageAt(text: unknown): [number, number] | null {
  const said = typeof text === "string" ? /^Confirming: page (\d+) of (\d+)$/.exec(text) : null;
  return said === null ? null : [Number(said[1]), Number(said[2])];
}

// For every page of `context` loaded from now on: a whole review that hera walks is served, from the moment she says she is at the page
// `page` or past it, as she closes one that was kept at its terminal under her walk, and stays so whatever she says of it after: out of the
// stream under the reason of an item answered at its terminal, his answer `refused` under `review_finished` with her line of that page.
// Given back: the tag of such an item, by its id, once it was served so, by which its own screen is opened; null until then.
export async function endsAtTheTerminal(context: BrowserContext, page: number): Promise<(id: string) => string | null> {
  const ended = new Map<string, { text: string; at: unknown; tag: unknown }>();
  const walk = async (one: unknown): Promise<unknown> => {
    if (Array.isArray(one)) return Promise.all(one.map(walk));
    if (typeof one !== "object" || one === null) return one;
    const whole = Object.fromEntries(Object.entries(one));
    const answer: unknown = whole["answer"], id: unknown = whole["id"];
    if (!isReview(whole) || typeof id !== "string" || typeof answer !== "object" || answer === null)
      return Object.fromEntries(await Promise.all(Object.entries(whole).map(async ([key, held]): Promise<[string, unknown]> => [key, await walk(held)])));
    const served: unknown = Reflect.get(answer, "receipt"), receipt = typeof served === "object" && served !== null ? served : {};
    const at = pageAt(Reflect.get(receipt, "text"));
    if (!ended.has(id) && at !== null && at[0] >= page) ended.set(id, { text: finishedAt(page, at[1], "was kept"), at: Reflect.get(receipt, "at"), tag: whole["tag"] });
    const end = ended.get(id);
    if (end === undefined) return whole;
    const item = { ...whole, state: "resolved_elsewhere", stream: null, reason: { code: "answered_in_pane", text: "Answered at the terminal", at: end.at },
      answer: { ...answer, receipt: { state: "refused", code: "review_finished", text: end.text, at: end.at } } };
    return { ...item, display_digest: await digestOf({ item }) };
  };
  await standsInBy(context, walk);
  return (id) => {
    const tag = ended.get(id)?.tag;
    return typeof tag === "string" ? tag : null;
  };
}

// One reading of the page: the strip, the list's rows, and the item's screen in front.
export interface WalkFrame {
  // When, in milliseconds since the watch began.
  t: number;
  // The strip's line and its tone; whether it offers its Undo, and the control that opens an item; the region's box and the line's, each left, top, width, height.
  strip: { line: string | null; tone: string | null; undo: boolean; open: boolean; box: number[]; lineBox: number[] | null };
  // Each row of the list: its item, its top and height, its title and its line, and whether each of its answers takes a press.
  rows: [id: string, top: number, height: number, title: string, line: string, answers: string][];
  // The item's screen in front, null for none: its item and its bar; the line over its head while the bar he saw is kept, with that line's box; each
  // answer of its panel by its key, whether it is disabled, and its box; the Next beside the line, by its left edge; the box of its context and how far its scroller is scrolled.
  item: { id: string; bar: string; was: string | null; wasBox: number[] | null; line: string | null; answers: [key: string, off: boolean, left: number, top: number, width: number, height: number][];
    next: number | null; context: number[] | null; scroll: number | null } | null;
  // The page's title, which counts the Inbox.
  title: string;
}

const KEPT = "__goalWalk";

// In the page: from the next animation frame on, each frame's reading that differs from the one before is kept until it is taken.
function begin(name: string): void {
  const frames: WalkFrame[] = [];
  Reflect.set(window, name, frames);
  const since = performance.now();
  let last = "";
  const tenth = (n: number): number => Math.round(n * 10) / 10;
  const box = (el: Element): number[] => {
    const b = el.getBoundingClientRect();
    return [tenth(b.left), tenth(b.top), tenth(b.width), tenth(b.height)];
  };
  const read = (): void => {
    if (Reflect.get(window, name) !== frames) return;
    const strip = document.querySelector('[data-testid="strip"]'), line = strip?.querySelector('[data-testid="strip-line"]') ?? null;
    const item = document.querySelector('[data-testid="item"]');
    const over = item?.querySelector('[data-testid="item-was"] [data-testid="bar-line"]') ?? null, next = item?.querySelector('[data-testid="item-was"] [data-testid="bar-next"]') ?? null;
    const context = item?.querySelector('[data-testid="item-context"]') ?? null, scroller = item?.querySelector(".item-scroll") ?? null;
    const frame: Omit<WalkFrame, "t"> = {
      strip: { line: line?.textContent ?? null, tone: strip?.getAttribute("data-tone") ?? null, undo: strip?.querySelector('[data-testid="strip-undo"]') != null,
        open: strip?.querySelector('[data-testid="strip-open"]') != null, box: strip == null ? [] : box(strip), lineBox: line === null ? null : box(line) },
      rows: [...document.querySelectorAll('[data-testid="stream"] [data-testid="row"]')].map((row) => {
        const b = row.getBoundingClientRect();
        return [row.getAttribute("data-item") ?? "was " + (row.getAttribute("data-was") ?? ""), tenth(b.top), tenth(b.height), row.querySelector('[data-testid="row-title"]')?.textContent ?? "",
          row.querySelector('[data-testid="row-line"]')?.textContent ?? "",
          [...row.querySelectorAll('[data-testid="row-options"] [data-testid="row-action"]')].map((one) => (one.getAttribute("data-action") ?? "") + (one instanceof HTMLButtonElement && one.disabled ? " off" : "")).join(", ")];
      }),
      item: item === null ? null : {
        id: item.getAttribute("data-item") ?? "", bar: item.getAttribute("data-bar") ?? "", was: over?.textContent ?? null, wasBox: over === null ? null : box(over),
        line: item.querySelector('[data-testid="panel"] [data-testid="bar-line"]')?.textContent ?? null,
        answers: [...item.querySelectorAll('[data-testid="panel"] [data-testid="option"]')].map((one) => [one.getAttribute("data-key") ?? "", one instanceof HTMLButtonElement && one.disabled, ...box(one)] as [string, boolean, number, number, number, number]),
        next: next === null ? null : tenth(next.getBoundingClientRect().left), context: context === null ? null : box(context), scroll: scroller === null ? null : tenth(scroller.scrollTop),
      },
      title: document.title,
    };
    const now = JSON.stringify(frame);
    if (now !== last) {
      frames.push({ t: Math.round(performance.now() - since), ...frame });
      last = now;
    }
    requestAnimationFrame(read);
  };
  requestAnimationFrame(read);
}

// The watch begins on `page`; the function given back says what it has kept so far, oldest first, and with `end` ends it.
export async function watchWalk(page: Page): Promise<(end?: boolean) => Promise<WalkFrame[]>> {
  await page.evaluate(begin, KEPT);
  // Two frames are read before anything is done to the page, so that what stood is what was painted.
  await page.evaluate(() => new Promise<void>((done) => { requestAnimationFrame(() => requestAnimationFrame(() => done())); }));
  return (end = true) => page.evaluate(({ name, ends }) => {
    const kept: unknown = Reflect.get(window, name);
    if (ends) Reflect.set(window, name, null);
    return Array.isArray(kept) ? JSON.parse(JSON.stringify(kept)) as WalkFrame[] : [];
  }, { name: KEPT, ends: end });
}

// The lines the strip said, in their order, each once for as long as it stood: null where it was empty.
export function stripSaid(frames: readonly WalkFrame[]): (string | null)[] {
  const said: (string | null)[] = [];
  for (const frame of frames) if (said.length === 0 || said[said.length - 1] !== frame.strip.line) said.push(frame.strip.line);
  return said;
}

// The pages that `lines` say hera was at, in their order.
export function pagesSaid(lines: readonly (string | null)[]): number[] {
  return lines.flatMap((line) => {
    const at = pageAt(line);
    return at === null ? [] : [at[0]];
  });
}

// Each change of a row that stood in the first of `frames`, in a line: its box moved or resized, its title, its line or an answer of it read
// otherwise, it is not drawn, or the rows that stood stand in another order. A row's answers that only wait, or stand disabled, are no change
// of what he sees and are not read. The rows of the items `but` are left out, as a row that leaves at his own press is.
export function rowsChanged(frames: readonly WalkFrame[], but: readonly string[] = []): string[] {
  const first = frames[0];
  if (first === undefined) throw new Error("the watch read no frame");
  const stood = first.rows.filter((row) => !but.includes(row[0])), changed: string[] = [];
  const said = (row: WalkFrame["rows"][number]): string => [row[1], row[2], row[3], row[4], row[5].replaceAll(" off", "")].join(" | ");
  for (const frame of frames) {
    const now = new Map(frame.rows.map((row) => [row[0], row]));
    for (const row of stood) {
      const one = now.get(row[0]);
      if (one === undefined) changed.push(String(frame.t) + " ms: the row of " + row[0] + " is not drawn");
      else if (said(one) !== said(row)) changed.push(String(frame.t) + " ms: the row of " + row[0] + ": [" + said(row) + "] -> [" + said(one) + "]");
    }
    const order = frame.rows.map((row) => row[0]).filter((id) => stood.some((row) => row[0] === id));
    if (order.join(" ") !== stood.map((row) => row[0]).join(" ")) changed.push(String(frame.t) + " ms: the order of the rows that stood: " + order.join(" "));
  }
  return [...new Set(changed)];
}

// What the block of the review on the item's screen in front measures (`measureBlock`).
export interface BlockRead {
  // The window, and whether the page or the item's scroller is wider than its box or scrolled sideways.
  window: [number, number]; pageWider: boolean; scrollerWider: boolean; sideways: number[];
  // The block: whether it is drawn a line an element; its text; its box's inner width and the width of what it holds; how it treats white space.
  hung: boolean; text: string; clientWidth: number; scrollWidth: number; whiteSpace: string;
  // Each line of a block that hangs: the characters of its indent; where its indent ends and its rest begins, from the block's left edge; the least left edge
  // and the greatest right edge of the rest's drawn lines, from the same, a blank at a line's end that hangs past the box's edge among them; how many
  // lines it is drawn in; and its height.
  lines: { indent: number; indentEnds: number; restBegins: number; least: number; greatest: number; drawn: number; height: number }[];
  // The block's inner width from its left edge, a character's width, and a line's height.
  inner: number; ch: number; lineHeight: number;
}

// The block of the review on the item's screen in front of `page`, measured.
export function measureBlock(page: Page): Promise<BlockRead> {
  return page.evaluate(() => {
    const root = document.documentElement, item = document.querySelector('[data-testid="item"]'), scroller = item?.querySelector(".item-scroll") ?? null;
    const pre = item?.querySelector('[data-testid="item-context"] pre') ?? null;
    if (pre === null) throw new Error("the item in front has no block");
    const style = getComputedStyle(pre), edge = pre.getBoundingClientRect().left + pre.clientLeft + parseFloat(style.paddingLeft);
    const probe = document.createElement("span");
    probe.textContent = "0".repeat(20);
    pre.append(probe);
    const ch = probe.getBoundingClientRect().width / 20, lineHeight = parseFloat(style.lineHeight);
    probe.remove();
    const lines = [...pre.querySelectorAll(".md-line")].map((line) => {
      const indent = line.querySelector(".md-indent"), rest = line.querySelector(".md-rest");
      if (indent === null || rest === null) throw new Error("a line of the block has not its two parts");
      const range = document.createRange();
      range.selectNodeContents(rest);
      const rects = [...range.getClientRects()].filter((one) => one.width > 0);
      const tops = new Set(rects.map((one) => Math.round(one.top)));
      return { indent: (indent.textContent ?? "").length, indentEnds: indent.getBoundingClientRect().right - edge, restBegins: rest.getBoundingClientRect().left - edge,
        least: rects.length === 0 ? rest.getBoundingClientRect().left - edge : Math.min(...rects.map((one) => one.left)) - edge,
        greatest: rects.length === 0 ? rest.getBoundingClientRect().left - edge : Math.max(...rects.map((one) => one.right)) - edge, drawn: Math.max(1, tops.size), height: line.getBoundingClientRect().height };
    });
    return { window: [window.innerWidth, window.innerHeight] as [number, number], pageWider: root.scrollWidth > window.innerWidth, scrollerWider: scroller === null || scroller.scrollWidth > scroller.clientWidth,
      sideways: [window.scrollX, root.scrollLeft, document.body.scrollLeft, scroller?.scrollLeft ?? -1, pre.scrollLeft],
      hung: pre.getAttribute("data-hang") === "true", text: pre.textContent ?? "", clientWidth: pre.clientWidth, scrollWidth: pre.scrollWidth, whiteSpace: style.whiteSpace,
      lines, inner: pre.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight), ch, lineHeight };
  });
}
