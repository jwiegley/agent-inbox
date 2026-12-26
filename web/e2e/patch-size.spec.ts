// A Codex approval of a patch as large as hera serves one whole, and the
// form she serves of one that is larger, in a browser (J196, John's answer
// of 2026-12-08: a patch is shown whole, with its Yes and its No, up to 400
// lines and 40,000 characters, "on the condition" that the page is first
// proven to draw and scroll an item of that size and to keep its answers in
// reach on the phone).
//
// On the fleet's own Codex session, dev-codex, with nothing on a stand-in
// (`dev-fleet codex --approval --patch-lines`; CC-177): a patch of 400
// lines, each of 99 characters, which hera shows whole and the inbox
// answers; and one of 401, which she cuts at 400 and marks for its
// terminal. On a stand-in (support/patch.ts), for what that session cannot
// draw: a patch of 40,000 characters with lines of 320 among its 400 and
// two files of long paths, and a command whose directory is one word of
// 170 characters. The open question of dev-approve is given the approval's
// shape on its way to the page; an answer would carry the digest of the
// item as changed, so no case presses an answer of a stand-in.
//
// What is held of a patch shown whole, the fleet's and the stand-in's:
// - its row shows the question and no line of the patch or of its files;
// - the item's screen is drawn at once: the time from his press to the
//   frame after the one the patch is in, and the longest frame meanwhile,
//   each under a bound, and each measured and noted with the test;
// - the answers stand pinned over what scrolls, on the phone too, and at a
//   phone's smallest window: they keep their places while the patch is
//   scrolled to its end, and each is the control under its own middle;
// - a wheel over the patch, and a finger on it, scrolls the screen; the
//   patch scrolls sideways in itself, to the end of its longest line, and
//   the page never does;
// - each file's whole path is drawn whole, wrapped inside the screen;
// - a step to the next item and back is as quick, and the panel stands
//   still from its first frame.
// Of the fleet's patch besides: its row comes at the list's end and moves
// no row; his Yes on the item's screen is one hera delivers into Codex's
// dialog; and the row leaves with no row over it moved.
// Of the fleet's patch of 401 lines: no answer of it takes a press; her
// line of what is not shown stands in the item's head, over the place
// where it is answered and over the patch, and stays there while the patch
// is scrolled; and under the patch as she wrote it.
// And of an approval of a command: the directory it runs in, a whole path
// in a code span, is drawn whole and wrapped inside the screen.
import type { BrowserContext, Locator, Page, TestInfo } from "@playwright/test";
import { expect, pairIn, test } from "./fixtures";
import { readEnv } from "./support/env";
import { codexPatch, endCodex, endOwnCall, openForm, ownCall } from "./support/fleet";
import { uniqueName } from "./support/gateway";
import { dump, LIST_SETTLE_MS, member, openByLink, openListAnew, openStream, question, RECORDED_WAIT_MS, ROW_START, ROW_WAIT_MS, rowOf, SETTLE_MS, waitedOut } from "./support/page";
import { AT_THE_TERMINAL, COMMAND, COMMAND_ASK, commandAsked, notShown, PATCH_ASK, PATCH_FILES, PATCH_NO, PATCH_YES, patchAsked, patchLines } from "./support/patch";
import { movedOver, onlyItsAge, watchPanel, watchRows } from "./support/still";

// The fleet's Codex session, which asks an approval of a patch of a given size (`dev-fleet codex --approval --patch-lines`); the session
// whose question stands in for what that patch cannot draw; and the session whose menu is the question beside either, stepped to and from.
const CODEX = "dev-codex", OWN = "dev-approve", MENU = "dev-menu";
// The one file that the fleet's patch adds, by its whole path, as Codex's dialog draws it (the gateway's `devfleet.codexpanes`).
const FLEET_FILE = "/home/dev/made-up-project/made-up/fixture-notes.txt";
// For how long a list is read after what was awaited has come, and how long hera may take beyond a receipt's own wait to deliver an answer
// into Codex's dialog and see it taken.
const STILL_MS = 3_000, DELIVERED_MS = 30_000;
// The most that hera serves of a patch whole (J196).
const LINES_MOST = 400, CHARS_MOST = 40_000;
// How long a case may take: hera's reading of the call, the page's waits, and the fleet's taking the session away.
const PATCH_TEST_MS = 240_000;
// The most that a screen may take from his press to the frame after the one its content is in, and the longest frame meanwhile: at once, to a
// hand, on a machine that runs other work beside the test. What was measured is noted with each test.
const DRAWN_MS = 500, FRAME_MS = 300;
// For how long after a screen is drawn its frames are still read.
const AFTER_MS = 500;
// A phone's smallest window that the page is held to (its one column from 357 wide; item.css).
const SMALL = { width: 375, height: 667 };
// The least height of what scrolls under the pinned panel: a dozen lines of a patch.
const SCROLLS_LEAST = 180;
// The directory of the stand-in's command: made up, one word of 170 characters with no blank to break at.
const DIRECTORY = "/home/dev/made-up/a-project-with-a-long-name/packages/notification-preferences/src/components/settings/panels/advanced/generated/fixtures/2026-12-08/"
  + "a-directory-with-a-long-name";

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

// The rows of the questions that the session titled `title` asks.
function rowsOf(page: Page, title: string): Locator {
  return page.locator('[data-testid="row"][data-item]').filter({ has: page.getByTestId("row-title").and(page.getByText(title, { exact: true })) });
}

// A device of the test's own, paired in `fresh`, at the stream, whose list holds no row of the session titled `title`.
async function atTheStream(fresh: BrowserContext, title: string): Promise<Page> {
  const { page } = await pairIn(fresh, uniqueName("patch"));
  await openStream(page);
  await expect(rowsOf(page, title), "no question of " + title + " stands from before").toHaveCount(0, { timeout: ROW_WAIT_MS });
  return page;
}

// The fleet's patch of `count` lines, from its first to its last: it adds one made-up file, each of whose lines is 99 characters with its mark
// (the gateway's `devfleet.codexpanes.patch_of`).
function fleetPatch(count: number): string[] {
  const body = Array.from({ length: count - 3 }, (_, at) => "+" + ("A made-up line of the fixture's notes, number " + String(at + 1) + ". ").padEnd(98, "."));
  return ["*** Begin Patch", "*** Add File: made-up/fixture-notes.txt", ...body, "*** End Patch"];
}

// What a drawing took: `ms` from the press to the frame after the one in which what was awaited is in the document; `gap`, the longest time
// between two frames from the press until AFTER_MS after that; `long`, the long tasks of that time where the engine reports them; and `stood`,
// each layout of the item's pinned panel that a frame read from the drawing on: where it is pinned or flows, and the box of each control of it.
interface Drawn { ms: number; gap: number; long: number[]; stood: string[] }

const KEPT = "__patchDrawn";

// In the page: the next press timed until `selector` is drawn, as Drawn says.
function beginDrawn(asked: { name: string; selector: string; after: number }): void {
  const kept: { at: number | null; seen: number | null; painted: number | null; gap: number; long: number[]; stood: string[]; done: boolean } =
    { at: null, seen: null, painted: null, gap: 0, long: [], stood: [], done: false };
  Reflect.set(window, asked.name, kept);
  const pressed = (): void => {
    kept.at = performance.now();
    document.removeEventListener("click", pressed, true);
  };
  document.addEventListener("click", pressed, true);
  let tasks: PerformanceObserver | null = null;
  try {
    tasks = new PerformanceObserver((list) => {
      for (const one of list.getEntries()) if (kept.at !== null && one.startTime + one.duration >= kept.at) kept.long.push(Math.round(one.duration));
    });
    tasks.observe({ type: "longtask" });
  } catch {
    tasks = null;
  }
  let last: number | null = null;
  const frame = (now: number): void => {
    if (kept.at !== null && last !== null && now > kept.at) kept.gap = Math.max(kept.gap, now - last);
    last = now;
    if (kept.at !== null && kept.seen !== null && kept.painted === null) kept.painted = now;
    if (kept.at !== null && kept.seen === null && document.querySelector(asked.selector) !== null) kept.seen = now;
    if (kept.seen !== null) {
      const item = document.querySelector('[data-testid="item"]');
      const boxes = [...document.querySelectorAll('[data-testid="item"] [data-testid="panel"] button')].map((one) => {
        const box = one.getBoundingClientRect();
        return [Math.round(box.top), Math.round(box.left), Math.round(box.height)].join(",");
      });
      const layout = (item?.getAttribute("data-flow") === "true" ? "flows " : "pinned ") + boxes.join(" | ");
      if (!kept.stood.includes(layout)) kept.stood.push(layout);
    }
    if (kept.painted !== null && now - kept.painted > asked.after) {
      tasks?.disconnect();
      kept.done = true;
      return;
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

// `press` made on `page` and timed until `selector` is drawn, the measures noted with the test as `what`.
async function timed(page: Page, what: string, selector: string, press: () => Promise<void>): Promise<Drawn> {
  await page.evaluate(beginDrawn, { name: KEPT, selector, after: AFTER_MS });
  await press();
  const read = (): Promise<{ at: number; painted: number; gap: number; long: number[]; stood: string[]; done: boolean } | null> => page.evaluate((name) => {
    const kept: unknown = Reflect.get(window, name);
    return typeof kept === "object" && kept !== null ? JSON.parse(JSON.stringify(kept)) : null;
  }, KEPT);
  await expect.poll(async () => (await read())?.done, "the drawing of " + what + " is read to its end").toBe(true);
  const kept = await read();
  if (kept === null) throw new Error("the page kept no measure of " + what);
  const drawn = { ms: Math.round(kept.painted - kept.at), gap: Math.round(kept.gap), long: kept.long, stood: kept.stood };
  const said = what + ": " + String(drawn.ms) + " ms to its frame, longest frame " + String(drawn.gap) + " ms, long tasks " + JSON.stringify(drawn.long);
  test.info().annotations.push({ type: "measured", description: said });
  console.log("measured [" + test.info().project.name + "] " + said);
  return drawn;
}

// A drawing that was at once, and whose panel stood in one layout from its first frame.
function atOnce(drawn: Drawn, what: string): void {
  expect(drawn.ms, what + ", from the press to its frame").toBeLessThanOrEqual(DRAWN_MS);
  expect(drawn.gap, what + ", its longest frame").toBeLessThanOrEqual(FRAME_MS);
  expect(drawn.stood.length, what + ", the layouts of its panel: " + drawn.stood.join(" ; ")).toBe(1);
}

// What stands of each answer of the item's panel: its words, its box, whether it takes a press, whether it stands whole inside the window, and
// whether it is the control under its own middle, which nothing covers.
type Answer = { words: string; top: number; left: number; width: number; height: number; takes: boolean; inWindow: boolean; under: boolean };

function answers(page: Page): Promise<Answer[]> {
  return page.locator('[data-testid="item"] [data-testid="panel"] [data-testid="option"]').evaluateAll((all) => all.map((one) => {
    const box = one.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return { words: (one.textContent ?? "").trim(), top: Math.round(box.top), left: Math.round(box.left),
      width: Math.round(box.width), height: Math.round(box.height), takes: one instanceof HTMLButtonElement && !one.disabled && one.getAttribute("aria-disabled") !== "true",
      inWindow: box.top >= 0 && box.left >= 0 && box.bottom <= window.innerHeight && box.right <= window.innerWidth, under: hit !== null && one.contains(hit) };
  }));
}

// How the page and the item's scroller stand sideways, and the scroller's own place: the page's and the scroller's scroll are 0 and neither is
// wider than its box where nothing of the item reaches past the screen's side.
function sideways(page: Page): Promise<{ page: number[]; wider: boolean; scroller: number; scrollerWider: boolean }> {
  return page.evaluate(() => {
    const root = document.documentElement, scroller = document.querySelector('[data-testid="item"] .item-scroll');
    return { page: [window.scrollX, window.scrollY, root.scrollLeft, root.scrollTop, document.body.scrollLeft, document.body.scrollTop], wider: root.scrollWidth > window.innerWidth,
      scroller: scroller?.scrollLeft ?? -1, scrollerWider: scroller === null || scroller.scrollWidth > scroller.clientWidth };
  });
}

const STILL = { page: [0, 0, 0, 0, 0, 0], wider: false, scroller: 0, scrollerWider: false };

// The item's scroller put at its end, or at its top.
async function scrolled(page: Page, to: "end" | "top"): Promise<void> {
  await page.locator('[data-testid="item"] .item-scroll').evaluate((one, end) => { one.scrollTop = end ? one.scrollHeight : 0; }, to === "end");
  await page.evaluate(() => new Promise<void>((done) => { requestAnimationFrame(() => requestAnimationFrame(() => done())); }));
}

// Where `found` stands against what scrolls: its box, the scroller's, and whether it is whole inside the scroller's box, where he sees it.
function placeOf(found: Locator): Promise<{ top: number; bottom: number; left: number; right: number; inView: boolean }> {
  return found.evaluate((one) => {
    const box = one.getBoundingClientRect(), view = one.closest(".item-scroll")?.getBoundingClientRect() ?? new DOMRect(0, 0, window.innerWidth, window.innerHeight);
    return { top: box.top, bottom: box.bottom, left: box.left, right: box.right, inView: box.top >= view.top - 1 && box.bottom <= view.bottom + 1 && box.left >= view.left - 1 && box.right <= view.right + 1 };
  });
}

// A path in a code span of the context, drawn whole and wrapped inside the context's box: its text, and every line's box of it against the
// box of the context, which is itself no wider than what shows of it.
async function wrapsInside(context: Locator, code: Locator, path: string): Promise<void> {
  await expect(code).toHaveText(path);
  const read = await code.evaluate((one) => {
    const within = one.closest('[data-testid="item-context"]');
    const box = within?.getBoundingClientRect() ?? new DOMRect();
    const clips = (el: Element | null): boolean => {
      for (let at = el; at !== null && at !== within?.parentElement; at = at.parentElement) {
        const style = getComputedStyle(at);
        if (style.textOverflow === "ellipsis" || style.whiteSpace === "nowrap") return true;
      }
      return false;
    };
    return { lines: [...one.getClientRects()].map((line) => [line.left >= box.left - 0.5, line.right <= box.right + 0.5, line.width > 0]), right: box.right, window: window.innerWidth,
      wider: within === null || within.scrollWidth > within.clientWidth, clips: clips(one) };
  });
  expect(read.lines.length, "the lines that " + path + " is drawn in").toBeGreaterThan(0);
  expect(read.lines.filter((line) => line.includes(false)), "the lines of " + path + " that reach past the context's box").toEqual([]);
  expect([read.wider, read.clips, read.right <= read.window], "the context is no wider than its box, cuts no line, and ends inside the window").toEqual([false, false, true]);
  await expect(context).toBeVisible();
}

// The id of the open question that the session titled `title` asks, as the page's store holds it: a question that is no row of the Inbox is found so.
async function questionOf(page: Page, title: string): Promise<string> {
  const idIn = (value: unknown): string | null => {
    if (typeof value !== "object" || value === null) return null;
    if (!Array.isArray(value) && member(member(value, "asker"), "title") === title && member(value, "kind") === "poll" && member(value, "stream") !== null && member(value, "stream") !== undefined
      && typeof member(value, "id") === "string") return String(member(value, "id"));
    for (const inner of Object.values(value)) {
      const found = idIn(inner);
      if (found !== null) return found;
    }
    return null;
  };
  const found = async (): Promise<string | null> => idIn(JSON.parse(await dump(page)));
  await expect.poll(found, { message: "the page's store holds the open question of " + title, timeout: ROW_WAIT_MS }).not.toBeNull();
  return String(await found());
}

// What is held of a patch shown whole, from its row `row` of the item `id` in a list that holds dev-menu's question too: `of.text`, the
// patch as hera shows it, `of.files`, its files' whole paths, `of.wider`, by how much at the least the patch is wider than its box, and
// `of.what`, its name in what is measured. The list is opened anew, the item opened from its row, read to its end and stepped from and to;
// at the end the item's screen stands, its patch at its top, in the project's own window.
async function readWhole(page: Page, info: TestInfo, browserName: string, row: Locator, id: string, of: { what: string; text: string; files: readonly string[]; wider: number }): Promise<void> {
  const phone = info.project.name.endsWith("-phone");
  // The list opened anew, sorted: the row stands among the questions, beside another, which the item's screen steps to.
  await openListAnew(page);
  await expect(row).toHaveCount(1, { timeout: ROW_WAIT_MS });
  const listed = await page.locator('[data-testid="stream"] [data-testid="row"][data-item]').evaluateAll((all) => all.map((one) => [one.getAttribute("data-item") ?? "", one.getAttribute("data-kind") ?? ""]));
  const place = listed.findIndex(([listedId]) => listedId === id), asks = (at: number): boolean => ["poll", "yesno"].includes(listed[at]?.[1] ?? "");
  expect(asks(place + 1) || asks(place - 1), "a question stands beside the row in the list: " + JSON.stringify(listed)).toBe(true);
  const forward = asks(place + 1);
  await waitedOut(page, LIST_SETTLE_MS);

  // The item's screen, from his press: at once, and the panel in one layout from its first frame.
  const block = page.getByTestId("item-context").locator("pre");
  atOnce(await timed(page, of.what + ", opened", '[data-testid="item"] [data-testid="item-context"] pre', () => row.getByTestId("row-open").click({ position: ROW_START })), "the item's screen");
  const item = page.getByTestId("item");
  await expect(item).toHaveAttribute("data-item", id);
  await expect(item).toHaveAttribute("data-bar", "options");
  expect(await block.textContent(), "the patch, every character of it").toBe(of.text);
  await expect(page.getByTestId("item-not-shown"), "a patch shown whole has no line of what is not shown").toHaveCount(0);

  // The answers: pinned over what scrolls, each inside the window, taking a press, and the control under its own middle.
  await waitedOut(page, SETTLE_MS);
  await expect(item).not.toHaveAttribute("data-flow", "true");
  const before = await answers(page);
  expect(before.map((one) => [one.words.includes(PATCH_YES) || one.words.includes(PATCH_NO), one.takes, one.inWindow, one.under]), "the two answers").toEqual([[true, true, true, true], [true, true, true, true]]);
  expect(await sideways(page), "the page and what scrolls, sideways").toEqual(STILL);

  // The patch scrolled to its end, and sideways in itself to the end of its longest line: the panel's controls keep their places. A wheel
  // over the patch, and a finger on it where the engine lets a test move one (Chromium's), scrolls the screen up and down, and the patch
  // sideways in itself: the patch is every line of what scrolls, so a scroll that it kept to itself would move nothing.
  const end = await watchPanel(page);
  const scroller = item.locator(".item-scroll");
  const atEnd = (): Promise<boolean> => scroller.evaluate((one) => one.scrollTop + one.clientHeight >= one.scrollHeight - 1);
  const view = await scroller.boundingBox();
  const over = { x: Math.round((view?.x ?? 0) + (view?.width ?? 0) / 2), y: Math.round((view?.y ?? 0) + (view?.height ?? 0) * 0.75) };
  expect(await block.evaluate((one, at) => one.contains(document.elementFromPoint(at.x, at.y)), over), "the patch is what stands under the pointer").toBe(true);
  if (!phone) {
    await page.mouse.move(over.x, over.y);
    for (let turn = 0; turn < 80 && !(await atEnd()); turn += 1) {
      await page.mouse.wheel(0, 2_000);
      await page.waitForTimeout(50);
    }
    expect(await atEnd(), "a wheel down over the patch scrolls the screen to the patch's end").toBe(true);
    // An engine gives a wheel's turns to what the first of them scrolled for a moment after it (Firefox, a second and a half), or until
    // the pointer moves: both, before the wheel is turned the other way.
    await page.mouse.move(over.x + 8, over.y - 8);
    await page.waitForTimeout(1_700);
    expect(await block.evaluate((one, at) => one.contains(document.elementFromPoint(at.x, at.y)), { x: over.x + 8, y: over.y - 8 }), "the patch is under the pointer at its end").toBe(true);
    await page.mouse.wheel(600, 0);
    await expect.poll(() => block.evaluate((one) => one.scrollLeft), "a wheel sideways over the patch scrolls the patch").toBeGreaterThan(0);
    expect(await sideways(page), "the page and what scrolls, sideways, the patch wheeled sideways").toEqual(STILL);
  } else if (browserName === "chromium") {
    const touch = await page.context().newCDPSession(page), at = over;
    const from = await scroller.evaluate((one) => one.scrollTop);
    await touch.send("Input.synthesizeScrollGesture", { ...at, yDistance: -250, gestureSourceType: "touch", speed: 1_200 });
    await expect.poll(() => scroller.evaluate((one) => one.scrollTop), "a finger drawn up over the patch scrolls the screen").toBeGreaterThan(from + 100);
    await touch.send("Input.synthesizeScrollGesture", { ...at, xDistance: -200, gestureSourceType: "touch", speed: 1_200 });
    await expect.poll(() => block.evaluate((one) => one.scrollLeft), "a finger drawn sideways over the patch scrolls the patch").toBeGreaterThan(50);
    expect(await sideways(page), "the page and what scrolls, sideways, the patch drawn sideways").toEqual(STILL);
    await touch.detach();
    await scrolled(page, "end");
  } else await scrolled(page, "end");
  expect(await scroller.evaluate((one) => [one.scrollTop + one.clientHeight >= one.scrollHeight - 1, one.scrollHeight > 10 * one.clientHeight]), "what scrolls is at its end, many screens down").toEqual([true, true]);
  const foot = await placeOf(block);
  expect(foot.bottom, "the patch's last line is over the foot of what scrolls").toBeLessThanOrEqual((await scroller.evaluate((one) => one.getBoundingClientRect().bottom)) + 1);
  const wide = await block.evaluate((one) => {
    const most = one.scrollWidth - one.clientWidth;
    one.scrollLeft = most;
    return { most, at: one.scrollLeft };
  });
  expect([wide.most > of.wider, Math.abs(wide.at - wide.most) <= 1], "the patch is wider than its box and scrolls in itself to its longest line's end").toEqual([true, true]);
  expect(await sideways(page), "the page and what scrolls, sideways, the patch scrolled both ways").toEqual(STILL);
  await page.waitForTimeout(AFTER_MS);
  const still = await end();
  expect(still.frames, "the frames read while the patch was scrolled").toBeGreaterThan(5);
  expect(still.changed, "the panel's controls while the patch was scrolled").toEqual([]);
  expect(await answers(page), "the answers, the patch at its end").toEqual(before);

  // Each file's whole path: drawn whole, wrapped inside the screen.
  await block.evaluate((one) => { one.scrollLeft = 0; });
  await scrolled(page, "top");
  const context = page.getByTestId("item-context");
  await expect(context.locator("li code")).toHaveCount(of.files.length);
  for (const [at, path] of of.files.entries()) await wrapsInside(context, context.locator("li code").nth(at), path);

  // A step to another item and back: each at once, and the panel in one layout from its first frame; the answers where they stood.
  const away = page.getByTestId(forward ? "item-next" : "item-prev"), back = page.getByTestId(forward ? "item-prev" : "item-next");
  await expect(away).toBeEnabled();
  const left = await timed(page, "the step from " + of.what, '[data-testid="item"][data-item]:not([data-item="' + id + '"]) [data-testid="item-top"]', () => away.click());
  expect([left.ms <= DRAWN_MS, left.gap <= FRAME_MS], "the step away: " + JSON.stringify(left)).toEqual([true, true]);
  await expect(back).toBeEnabled();
  atOnce(await timed(page, "the step to " + of.what, '[data-testid="item"][data-item="' + id + '"] [data-testid="item-context"] pre', () => back.click()), "the step back");
  await waitedOut(page, SETTLE_MS);
  expect(await answers(page), "the answers, the item come back to").toEqual(before);

  // A phone's smallest window: the answers are pinned still, in reach, with room for the patch under them.
  if (phone) {
    await page.setViewportSize(SMALL);
    await waitedOut(page, SETTLE_MS);
    await expect(item).not.toHaveAttribute("data-flow", "true");
    const small = await answers(page);
    expect(small.map((one) => [one.takes, one.inWindow, one.under]), "the two answers in a window of " + JSON.stringify(SMALL)).toEqual([[true, true, true], [true, true, true]]);
    const room = await scroller.evaluate((one) => one.clientHeight);
    info.annotations.push({ type: "measured", description: "what scrolls under the panel in " + JSON.stringify(SMALL) + ": " + String(room) + " px" });
    console.log("measured [" + info.project.name + "] what scrolls under the panel in " + JSON.stringify(SMALL) + ": " + String(room) + " px");
    expect(room, "the height of what scrolls under the panel").toBeGreaterThanOrEqual(SCROLLS_LEAST);
    await scrolled(page, "end");
    expect(await answers(page), "the answers in the small window, the patch at its end").toEqual(small);
    expect(await sideways(page), "the page and what scrolls, sideways, in the small window").toEqual(STILL);
    const own = info.project.use.viewport;
    if (own !== null && own !== undefined) await page.setViewportSize(own);
    await waitedOut(page, SETTLE_MS);
  }
  await scrolled(page, "top");
}

// hera's own item of the fleet's Codex session, a patch of 400 lines, a little under 40,000 characters: nothing of it on a stand-in. Its row
// comes at the list's end and moves no row; the item is read whole (`readWhole`); and his Yes, pressed on the item's screen, is one hera
// takes and delivers into Codex's dialog, at which the row leaves and no row over it moves.
test("aPatchOf400LinesOfTheFleetsCodexSessionIsReadWholeAndHisYesIsDelivered", async ({ fresh, browserName }, info) => {
  test.setTimeout(PATCH_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const lines = fleetPatch(LINES_MOST);
  openForm(MENU);
  openForm("dev-permission");
  const page = await atTheStream(fresh, CODEX);
  try {
    // What the fleet asks stands in the list before anything is watched: hera reads each call by herself, some seconds after the fleet is up.
    for (const title of [MENU, "dev-permission"]) await expect(question(page, title)).toBeVisible({ timeout: ROW_WAIT_MS });
    await waitedOut(page, LIST_SETTLE_MS);
    const endRows = await watchRows(page);
    expect(codexPatch(LINES_MOST), "the characters of the fleet's patch of 400 lines").toBe(lines.join("\n").length);
    expect(lines.join("\n").length, "a little under the most characters that hera shows").toBeLessThanOrEqual(CHARS_MOST);
    // Its row comes, at the list's end, and no row that stood moves or reads otherwise but for its age.
    const row = rowsOf(page, CODEX);
    await expect(row, "hera reads the call, and its item is a row").toHaveCount(1, { timeout: ROW_WAIT_MS });
    const id = (await row.getAttribute("data-item")) ?? "";
    await page.waitForTimeout(STILL_MS);
    const came = await endRows();
    expect(came.frames, "the frames read").toBeGreaterThan(10);
    expect([came.changed.filter((one) => !onlyItsAge(one)), came.moved, came.came, came.last.slice(0, came.stood.length), came.last.at(-1)],
      "what changed of the rows that stood, what moved, what came, the rows that stood in their order, and the list's last row").toEqual([[], [], [id], came.stood, id]);
    // The question, and no line of the patch or of its file; no taller than a row of two answers is.
    await expect(row.getByTestId("row-line")).toHaveText(PATCH_ASK);
    const said = await row.innerText();
    expect(["Begin Patch", "made-up", "fixture", "Files:"].filter((part) => said.includes(part)), "what the row says of the patch").toEqual([]);
    expect((await row.boundingBox())?.height ?? 0, "the row's height").toBeLessThanOrEqual(phone ? 180 : 150);

    await readWhole(page, info, browserName, row, id, { what: "the fleet's item of 400 lines", text: lines.join("\n"), files: [FLEET_FILE], wider: 100 });

    // His Yes, a press on the item's own screen: hera takes it and delivers it. Beside the list, the row leaves and no row over it moves.
    const item = page.getByTestId("item"), seen = phone ? null : await watchRows(page);
    await item.getByTestId("panel").getByTestId("option").and(page.locator('[data-key="1"]')).click();
    await expect(page.getByTestId("strip-line")).toHaveText(/^Answered Yes, proceed/);
    await expect(page.getByTestId("strip-line")).toHaveText(/Recorded$/, { timeout: RECORDED_WAIT_MS + DELIVERED_MS });
    if (seen !== null) {
      await expect(rowOf(page, id), "the row, its question answered").toHaveCount(0, { timeout: ROW_WAIT_MS });
      await page.waitForTimeout(STILL_MS);
      const left = await seen();
      expect(movedOver(left, id), "what moved of the rows over it").toEqual([]);
      expect(left.last.filter((one) => left.stood.includes(one)), "the rows that stood, without it, in their order").toEqual(left.stood.filter((one) => one !== id));
    }
  } finally {
    endCodex();
  }
});

// The same of a patch as large as hera shows one by its characters, 40,000 of them, with lines of 320 among its 400: on a stand-in
// (support/patch.ts), since the fleet's patch has lines of 99 characters and is a little under that many. The patch is wider than its box by
// more than a thousand pixels, and scrolls in itself to its longest line's end.
test("aPatchOf40000CharactersWithLinesOf320IsDrawnAtOnceAndItsAnswersStayInReachWhileItIsRead", async ({ fresh, browserName }, info) => {
  test.setTimeout(PATCH_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const lines = patchLines(LINES_MOST, CHARS_MOST);
  expect([lines.length, lines.join("\n").length, Math.max(...lines.map((line) => line.length))], "the made patch: its lines, its characters, its longest line").toEqual([LINES_MOST, CHARS_MOST, 320]);
  await patchAsked(fresh, OWN, lines);
  openForm(MENU);
  const page = await atTheStream(fresh, OWN);
  try {
    ownCall();
    // Its row: the question, and no line of the patch or of its files; no taller than a row of two answers is.
    const row = rowsOf(page, OWN);
    await expect(row, "hera reads the call, and its item is a row").toHaveCount(1, { timeout: ROW_WAIT_MS });
    const id = (await row.getAttribute("data-item")) ?? "";
    await expect(row.getByTestId("row-line")).toHaveText(PATCH_ASK);
    const said = await row.innerText();
    expect(["Begin Patch", "of the patch", "made-up", "Files:"].filter((part) => said.includes(part)), "what the row says of the patch").toEqual([]);
    expect((await row.boundingBox())?.height ?? 0, "the row's height").toBeLessThanOrEqual(phone ? 180 : 150);
    await readWhole(page, info, browserName, row, id, { what: "the item of 40,000 characters", text: lines.join("\n"), files: PATCH_FILES, wider: 1_000 });
  } finally {
    endOwnCall();
  }
});

// hera's own item of the fleet's Codex session, a patch of 401 lines, which she cuts at 400 and marks for its terminal: nothing on a stand-in.
test("aPatchOf401LinesOfTheFleetsCodexSessionIsForItsTerminalAndSaysWhatIsNotShownOverThePatch", async ({ fresh }, info) => {
  test.setTimeout(PATCH_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const lines = fleetPatch(LINES_MOST + 1), line = notShown(LINES_MOST, LINES_MOST + 1);
  const page = await atTheStream(fresh, CODEX);
  try {
    expect(codexPatch(LINES_MOST + 1), "the characters of the fleet's patch of 401 lines").toBe(lines.join("\n").length);
    // No row of the Inbox: an item for its terminal (J123). It is opened by the link to it, as its notification opens it.
    const id = await questionOf(page, CODEX);
    await page.waitForTimeout(LIST_SETTLE_MS);
    await expect(rowsOf(page, CODEX), "the item for its terminal is no row").toHaveCount(0);
    await openByLink(page, id, "needsPane");
    const item = page.getByTestId("item"), context = page.getByTestId("item-context"), block = context.locator("pre");
    await expect(page.getByTestId("panel-question")).toHaveText(PATCH_ASK);
    await expect(page.getByTestId("bar-reason")).toHaveText(AT_THE_TERMINAL);
    await expect(page.getByTestId("bar-pane")).toBeEnabled();
    // No answer takes a press: the panel has none, and the two that the screen lists are words, each said to be off, with her reason once.
    await expect(item.getByTestId("panel").getByTestId("option")).toHaveCount(0);
    await expect(item.getByTestId("bar-confirm")).toHaveCount(0);
    expect(await item.locator("button, a, [role='button']").evaluateAll((all, labels) => all.map((one) => (one.textContent ?? "").trim()).filter((words) => labels.some((label) => words.includes(label))), [PATCH_YES, PATCH_NO]),
      "the controls of the screen that say an answer").toEqual([]);
    expect(await item.getByTestId("item-options").locator("li").evaluateAll((all) => all.map((one) => one.getAttribute("data-enabled"))), "the answers as the screen lists them").toEqual(["false", "false"]);
    await expect(item.getByTestId("item-options-reason")).toHaveText(AT_THE_TERMINAL);

    // Its file, by its whole path, inside the screen; the patch's first 400 lines and the line that stands for the rest.
    await expect(context.locator("li code")).toHaveCount(1);
    await wrapsInside(context, context.locator("li code"), FLEET_FILE);
    expect(await block.textContent(), "the patch as it is cut").toBe([...lines.slice(0, LINES_MOST), "..."].join("\n"));

    // hera's line of what is not shown: in the head, inside the window, over the place where the item is answered and over the patch.
    const head = page.getByTestId("item-not-shown");
    await expect(head).toHaveText(line);
    await expect(item).not.toHaveAttribute("data-flow", "true");
    const place = async (): Promise<number[]> => {
      const box = await head.boundingBox();
      return box === null ? [] : [box.x, box.y, box.width, box.height].map(Math.round);
    };
    const first = await place(), reason = await page.getByTestId("bar-reason").boundingBox(), patch = await block.boundingBox(), view = page.viewportSize();
    expect(first.length, "the line's box").toBe(4);
    expect([first[1]! >= 0 && first[1]! + first[3]! <= (view?.height ?? 0), first[0]! >= 0 && first[0]! + first[2]! <= (view?.width ?? 0)], "the line is inside the window").toEqual([true, true]);
    expect([first[1]! + first[3]! <= Math.round(reason?.y ?? 0) + 1, first[1]! + first[3]! <= Math.round(patch?.y ?? 0) + 1], "the line is over the bar's reason and over the patch").toEqual([true, true]);
    expect(await sideways(page), "the page and what scrolls, sideways").toEqual(STILL);

    // The patch scrolled to its end: her line still stands in the head where it stood, and under the patch as she wrote it, in view.
    await scrolled(page, "end");
    expect(await place(), "the line in the head, the patch at its end").toEqual(first);
    const under = context.locator("p").last();
    await expect(under).toHaveText(line);
    expect((await placeOf(under)).inView, "her line under the patch is in view at the end").toBe(true);
    expect(await item.locator(".item-scroll").evaluate((one) => one.scrollHeight > 10 * one.clientHeight), "the patch is many screens long").toBe(true);
    expect(await sideways(page), "the page and what scrolls, sideways, at the end").toEqual(STILL);
    if (phone) {
      await page.setViewportSize(SMALL);
      await waitedOut(page, SETTLE_MS);
      await scrolled(page, "top");
      const box = await head.boundingBox();
      expect(box !== null && box.y >= 0 && box.y + box.height <= SMALL.height && box.y + box.height <= ((await block.boundingBox())?.y ?? 0) + 1, "the line in the small window: inside it, over the patch").toBe(true);
    }
  } finally {
    endCodex();
  }
});

// On a stand-in: the fleet's command runs in a directory of 25 characters, which no screen has to wrap.
test("aCommandApprovalsDirectoryIsDrawnWholeAndWrapsInsideTheScreen", async ({ fresh }, info) => {
  test.setTimeout(PATCH_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  await commandAsked(fresh, OWN, DIRECTORY);
  const page = await atTheStream(fresh, OWN);
  try {
    ownCall();
    const row = rowsOf(page, OWN);
    await expect(row, "hera reads the call, and its item is a row").toHaveCount(1, { timeout: ROW_WAIT_MS });
    await row.getByTestId("row-open").click({ position: ROW_START });
    const item = page.getByTestId("item"), context = page.getByTestId("item-context");
    await expect(item).toHaveAttribute("data-bar", "options");
    await expect(page.getByTestId("panel-question")).toHaveText(COMMAND_ASK);
    await expect(page.getByTestId("panel-command")).toHaveText(COMMAND);
    await expect(context.locator("p").last()).toHaveText("Directory: " + DIRECTORY);
    await wrapsInside(context, context.locator("p code"), DIRECTORY);
    expect(await context.locator("p code").evaluate((one) => one.getClientRects().length), "the lines the directory is drawn in").toBeGreaterThan(phone ? 3 : 1);
    expect(await sideways(page), "the page and what scrolls, sideways").toEqual(STILL);
    if (phone) {
      await page.setViewportSize(SMALL);
      await waitedOut(page, SETTLE_MS);
      await wrapsInside(context, context.locator("p code"), DIRECTORY);
      expect(await sideways(page), "the page and what scrolls, sideways, in the small window").toEqual(STILL);
    }
  } finally {
    endOwnCall();
  }
});
