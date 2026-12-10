// The list while it is shown (J91, the owner's ruling of 2026-12-01, as
// J100 of 2026-12-02 turned it for the list; web/README.md, "The list since
// J91 and J100"), against the fixture fleet, in both engines and both
// sizes. Nothing is sorted into the list or put above a row while John
// looks at it: what comes stands at its end. And a row whose item he has
// dealt with, or that closed by another hand, is gone at once, at his
// press, with nothing greyed left in its place: the rows above it stand
// where they stood, those under it come up, and the frame around the list
// does not move. Each case draws the list, records the box of every row of
// it and of each control of its head, makes something happen (an arrival, a
// text that arrives, an answer of his own, an answer at the terminal, a
// change of a question), and holds to where it was, to half a CSS pixel,
// every box that the rule says stays. A box is read in the list's own
// coordinates, down from the top of what scrolls, so that a scroll between
// two readings changes none.
//
// The list is the fleet's as well as the test's: other sessions' items come
// and go while a case runs, which is why a case holds the rows above the
// one it acts on, and not the list whole, once a row has left.
//
// Each case is on a device of its own (`fresh`), which goes with it, and
// leaves the sessions it asked as a fresh fleet has them: dev-menu at its
// own menu, and no question of dev-prose's or dev-positron's open.
import type { Locator, Page, Route } from "@playwright/test";
import * as L from "../src/core/lines";
import { READY_WAIT_MS } from "../src/core/stream/stable";
import { expect, test } from "./fixtures";
import { ownDevice } from "./support/chat";
import { readEnv } from "./support/env";
import { answerMenuInThePane, declare, endOwnCall, fleet, menuOf, openForm, ownCall, paneHolds, paneKeys, paneText, scan, settleMenu, STRICT_TAKEN, typedIn, typedOnce } from "./support/fleet";
import { inbox } from "./support/gateway";
import { holdBack } from "./support/parity";
import {
  ACT_WAIT_MS, backToTheStream, HOLD_S, itemWrites, LIST_SETTLE_MS, listedIds, live, middleOf, nextOf, onlyQuestions, open, openListAnew, question, RECORDED_WAIT_MS, ROW_START, ROW_WAIT_MS,
  rowButton, rowOf, setVisibility, standInClipboard, takeSelectReports, waitedOut, watch, WRITE_WAIT_MS,
} from "./support/page";

// How long the notice's `Copied` has to go by itself: a success lapses after four seconds (core/notice.ts).
const NOTICE_GONE_MS = 10_000;
// How long the strip has to empty once its Undo was pressed: the outcome's own time, and the settle after it.
const STRIP_GONE_MS = 20_000;
// How many seconds a page is asked for, one question a second, and how long each answer may take, in the case that holds the page to answering.
const STAYS_S = 10;
const ANSWERS_MS = 3_000;
// How long a pane is left to show that an answer undone inside its hold of HOLD_S seconds was never typed.
const AFTER_UNDO_MS = 6_000;
// How long the list is given to close up after a row left it at his press, before what stands under his pointer is read: the slide's own time, twice over.
const CLOSED_UP_MS = 600;
// How long a case of this file may take: the fleet's own times, a card's and a pass's, more than once.
const STABLE_TEST_MS = 300_000;
// How long hera has to say a question just asked a second time (web/README.md, "hera says a question just declared twice"): the card of a fresh
// menu is withdrawn and made again under another id within seconds, and then served once more. A case that follows one question's row lets hera
// say all of it first, and takes the row that stands then.
const SECOND_WORD_MS = 12_000;
// How long hera has to say that it keeps an answer whose hold fell due under its switch: the hold itself, and a pass.
const KEPT_WAIT_MS = 30_000;
// How long hera's own tries have to land a kept answer once the switch is lifted: 5, 15 and 30 s lie between its first tries (C8.21).
const LANDED_WAIT_MS = 75_000;
// How far a box may stand from where it was recorded and still be the same box: half a CSS pixel, since a box's edges fall between pixels.
const SAME_PX = 0.5;
// A declared poll of dev-prose's, with an option that a tap answers, and what its pane types once it is taken.
const KEEP_OR_NOT: readonly string[] = ["--option", "A|Keep", "--option", "B|Let go", "--recommended", "A", "--blocking"];
const KEPT = "> Keep";
// A declared question of dev-positron's, and what its pane types once option A is taken.
const RETRY_OR_SKIP: readonly string[] = ["--option", "A|Retry it", "--option", "B|Skip it", "--blocking"];
const RETRIED = "> Retry it";

interface Box { x: number; y: number; width: number; height: number }

// In the page: the box of every row of the list and of each control of the
// list's head, by a name that says which it is: a row's is its item's id,
// of which the list draws one row at the most (J100; `#1` stays in the name
// and would tell a second). Each box is in the list's own coordinates.
function boxesInPage(): Record<string, Box> {
  const scroller = document.querySelector('[data-testid="stream"]')?.closest(".scroll") ?? null;
  const top = scroller?.getBoundingClientRect().top ?? 0, scrolled = scroller?.scrollTop ?? 0;
  const boxes: Record<string, Box> = {}, seen: Record<string, number> = {};
  const note = (name: string, el: Element): void => {
    const box = el.getBoundingClientRect();
    boxes[name] = { x: box.left, y: box.top - top + scrolled, width: box.width, height: box.height };
  };
  for (const el of document.querySelectorAll('[data-testid="row"]')) {
    const id = el.getAttribute("data-item") ?? "";
    seen[id] = (seen[id] ?? 0) + 1;
    note("row " + id + " #" + String(seen[id]), el);
    // What can be pressed in the row: each of its buttons, by its place in the row.
    el.querySelectorAll("button").forEach((button, place) => note("row " + id + " #" + String(seen[id]) + " button " + String(place), button));
  }
  for (const el of document.querySelectorAll(".stream-tools > button")) note("tool " + (el.getAttribute("data-testid") ?? ""), el);
  return boxes;
}

function boxes(page: Page): Promise<Record<string, Box>> {
  return page.evaluate(boxesInPage);
}

// Every box of `before` stands in `now` where it stood, of the size it had: the names of those that do not.
function moved(before: Record<string, Box>, now: Record<string, Box>): string[] {
  const off: string[] = [];
  for (const [name, was] of Object.entries(before)) {
    const is = now[name];
    if (is === undefined) off.push(name + ": gone");
    else if ((["x", "y", "width", "height"] as const).some((side) => Math.abs(is[side] - was[side]) > SAME_PX)) off.push(name + ": " + JSON.stringify(was) + " -> " + JSON.stringify(is));
  }
  return off;
}

// Ten minutes, the time after which a page on screen once let go of its Positron text for want of input (until J208), and how long a case
// then looks at an idle page before it reads it: some of the session's ticks, a second apart.
const TEN_MINUTES_MS = 600_000;
const IDLE_LOOK_MS = 3_000;

// Of `all`, the boxes of the list's rows themselves, and none of a control inside one: a row that stood without its text for a while has
// other controls meanwhile and is the same row at the same place.
function rowBoxes(all: Record<string, Box>): Record<string, Box> {
  return Object.fromEntries(Object.entries(all).filter(([name]) => /^row \S+ #\d+$/.test(name)));
}

// The name, on a page's `window`, of what the watch for rows without their text keeps.
const WITHHELD_SEEN = "__stableWithheld";

// In the page: from the first call on, the id of every item whose row is ever drawn without its text (`data-withheld`), in the order first
// seen; each call gives back those seen so far.
function everWithheld(page: Page): Promise<string[]> {
  return page.evaluate((name) => {
    const kept: unknown = Reflect.get(window, name);
    if (Array.isArray(kept)) return kept.map(String);
    const seen: string[] = [];
    Reflect.set(window, name, seen);
    const look = (): void => {
      for (const row of document.querySelectorAll('[data-testid="row"][data-withheld="true"]')) {
        const id = row.getAttribute("data-item") ?? row.getAttribute("data-was") ?? "";
        if (!seen.includes(id)) seen.push(id);
      }
    };
    new MutationObserver(look).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-withheld"] });
    look();
    return [...seen];
  }, WITHHELD_SEEN);
}

// The numbers the list says of itself, beside its rows: the heading's after `Inbox`, the sum of those its sections' heads read, and the rows
// of items it draws.
async function numbers(page: Page): Promise<{ title: number | null; heads: number; rows: number }> {
  const heads = await page.locator(".stream-list > li.run-head .run-head-count").evaluateAll((all) => all.reduce((sum, one) => sum + Number(one.textContent ?? ""), 0));
  return { title: await inboxCount(page), heads, rows: await page.locator('[data-testid="row"][data-item]').count() };
}

// In the page: the box of each part of the frame, in the window's own
// coordinates, by a name that says which it is: every pane, its bar, its
// scroller and how far that is scrolled, the freshness line, the foot band,
// and each entry of the navigation. The band's own lines are no part of it:
// they are what comes and goes.
function frameInPage(): Record<string, Box> {
  const boxes: Record<string, Box> = {};
  const note = (name: string, el: Element): void => {
    const box = el.getBoundingClientRect();
    boxes[name] = { x: box.left, y: box.top, width: box.width, height: box.height };
  };
  document.querySelectorAll(".col").forEach((pane, place) => {
    const name = "pane " + String(place) + " " + (pane.getAttribute("data-testid") ?? "");
    note(name, pane);
    pane.querySelectorAll(".bar, .scroll, .freshness, .panel").forEach((part, at) => note(name + " " + part.className.split(" ")[0] + " " + String(at), part));
    pane.querySelectorAll(".scroll").forEach((part, at) => { boxes[name + " scrolled " + String(at)] = { x: 0, y: part.scrollTop, width: 0, height: 0 }; });
  });
  document.querySelectorAll(".foot-band").forEach((band, place) => note("band " + String(place), band));
  document.querySelectorAll("nav a, nav button").forEach((entry, place) => note("nav " + String(place), entry));
  return boxes;
}

// Every box a case of the foot band holds to its place: the list's rows and controls (boxesInPage), and the frame's parts.
async function everyBox(page: Page): Promise<Record<string, Box>> {
  return { ...await page.evaluate(boxesInPage), ...await page.evaluate(frameInPage) };
}

// Whether the box of `inner` lies within that of `outer`, to half a CSS pixel; false where either is not drawn.
async function within(inner: Locator, outer: Locator): Promise<boolean> {
  const a = await inner.boundingBox(), b = await outer.boundingBox();
  if (a === null || b === null) return false;
  return a.x >= b.x - SAME_PX && a.y >= b.y - SAME_PX && a.x + a.width <= b.x + b.width + SAME_PX && a.y + a.height <= b.y + b.height + SAME_PX;
}

// The ids of the rows the list draws, in the order drawn, each with the section it stands in.
function drawn(page: Page): Promise<{ id: string; section: string }[]> {
  return page.evaluate(() => [...document.querySelectorAll('[data-testid="row"]')].map((el) => {
    // The list is one list, each section's head a row of it: a row's section is that of the last head before it.
    let at = el.closest(".stream-list > li");
    while (at !== null && !at.classList.contains("run-head")) at = at.previousElementSibling;
    return { id: el.getAttribute("data-item") ?? "", section: at?.getAttribute("data-section") ?? "" };
  }));
}

// The boxes of `all` that are the list's own controls, and those of the rows that stand above the row of the item `id`: what stays where it is
// when that row leaves (J100). The rows under it come up, and are no part of it.
function aboveAndTools(all: Record<string, Box>, id: string): Record<string, Box> {
  const row = all["row " + id + " #1"];
  if (row === undefined) throw new Error("the row of " + id + " was not recorded");
  return Object.fromEntries(Object.entries(all).filter(([name, box]) => name.startsWith("tool ") || (name.startsWith("row ") && box.y + box.height <= row.y + SAME_PX)));
}

// In the page: the box of each row of what was, by the id of the item that it was the row of, in the list's own coordinates, as boxesInPage's are.
function wasBoxesInPage(): Record<string, Box> {
  const scroller = document.querySelector('[data-testid="stream"]')?.closest(".scroll") ?? null;
  const top = scroller?.getBoundingClientRect().top ?? 0, scrolled = scroller?.scrollTop ?? 0;
  const boxes: Record<string, Box> = {};
  for (const el of document.querySelectorAll('[data-testid="row"][data-was]')) {
    const box = el.getBoundingClientRect();
    boxes[el.getAttribute("data-was") ?? ""] = { x: box.left, y: box.top - top + scrolled, width: box.width, height: box.height };
  }
  return boxes;
}

// What stands at the point `at` of the window, where a pointer rests: `row` and the item's id for a row, `was` and the id of the item it was of
// for a row of what was; `list` on the list where it is no row, a section's head or the room between two rows; and nothing off the list.
function standsAt(page: Page, at: { x: number; y: number }): Promise<string> {
  return page.evaluate(({ x, y }) => {
    const under = document.elementFromPoint(x, y), row = under?.closest('[data-testid="row"]') ?? null;
    if (row !== null) return row.hasAttribute("data-was") ? "was " + (row.getAttribute("data-was") ?? "") : "row " + (row.getAttribute("data-item") ?? "");
    return under !== null && under.closest(".stream-list") !== null ? "list" : "";
  }, at);
}

// The boxes of `before` that are a row's which `now` draws still, or one of its buttons, and those of the list's own controls.
function standing(before: Record<string, Box>, now: Record<string, Box>): Record<string, Box> {
  return Object.fromEntries(Object.entries(before).filter(([name]) => name.startsWith("tool ") || now[name.replace(/ button \d+$/, "")] !== undefined));
}

// No row of the item `id` is drawn, and none is greyed in its place: the list has no closed row at all (J100).
async function gone(page: Page, id: string, timeout: number): Promise<void> {
  await expect(rowOf(page, id), "the row of " + id + " is gone").toHaveCount(0, { timeout });
  await expect(page.locator('[data-testid="row-closed"], [data-closed], .row[aria-disabled="true"]'), "nothing greyed is kept in the list").toHaveCount(0);
}

// The number the page's heading reads after `Inbox`, the unread of the stream as John reads it; null where it reads none.
async function inboxCount(page: Page): Promise<number | null> {
  const found = /(\d+)/.exec(await page.getByTestId("stream-title").innerText());
  return found === null ? null : Number(found[1]);
}

// In the page: every line the strip reads from now on, in order. A line that stands between two of hera's words is one a poll may miss.
async function recordStrip(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const seen: string[] = [];
    Reflect.set(window, "e2eStripLines", seen);
    const note = (): void => {
      const line = document.querySelector('[data-testid="strip-line"]')?.textContent ?? "";
      if (line !== "" && seen.at(-1) !== line) seen.push(line);
    };
    new MutationObserver(note).observe(document.body, { subtree: true, childList: true, characterData: true });
    note();
  });
  return () => page.evaluate(() => {
    const seen: unknown = Reflect.get(window, "e2eStripLines");
    return Array.isArray(seen) ? seen.map(String) : [];
  });
}

// The last line dev-prose's or dev-positron's pane was typed, among those that begin `> `.
function lastTyped(pane: string): string | undefined {
  return pane.split("\n").filter((line) => line.startsWith("> ")).at(-1);
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

// An arrival comes at the end; John's own answer takes its row at once, at
// his press, before hera has said anything, and the heading's count with
// it (J100); the list's head does not move; and a list opened anew, by a
// load of the page, is sorted (his Refresh sorted it until J147).
test("anArrivalComesAtTheEndAnAnswerTakesItsRowAtThePressAndAListOpenedAnewIsSorted", async ({ fresh }) => {
  test.setTimeout(STABLE_TEST_MS);
  await answerMenuInThePane();
  openForm("dev-menu");
  const typed = typedIn("dev-prose");
  await new Promise((resolve) => setTimeout(resolve, SECOND_WORD_MS));
  const { page } = await ownDevice(fresh, 0);
  const menu = question(page, "dev-menu");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  const menuId = (await menu.getAttribute("data-item")) ?? "";
  expect((await drawn(page)).some((row) => row.section === "new"), "a list just opened has nothing under NEW").toBe(false);
  const opened = await boxes(page);

  // A question arrives while the list is shown: it stands last, under NEW, and nothing drawn moved.
  const asked = "ask:" + declare("dev-prose", ["--ask", "Keep the list where it is?", ...KEEP_OR_NOT]);
  scan();
  await expect(rowOf(page, asked)).toBeVisible({ timeout: ROW_WAIT_MS });
  const withArrival = await drawn(page);
  expect(withArrival.at(-1), "the arrival is the list's last row, under NEW").toEqual({ id: asked, section: "new" });
  await expect(page.getByTestId("section-new")).toHaveText(L.newRows);
  expect(moved(opened, await boxes(page)), "what was drawn before the arrival").toEqual([]);
  await expect(page.getByTestId("pill")).toHaveCount(0);

  // John answers the menu from its row, hera's answer to the request held back: the row is gone at his press, the heading counts one fewer, the
  // rows above it and the list's head stand where they stood, and nothing greyed is left.
  const before = await boxes(page), stays = aboveAndTools(before, menuId), count = await inboxCount(page);
  if (count === null) throw new Error("the heading reads no count");
  await waitedOut(page, LIST_SETTLE_MS);
  await menu.hover();
  const held = await holdBack(page, "POST", "/v1/items/" + menuId + "/answer");
  try {
    await rowButton(menu, "answer:1").click();
    await held.asked;
    await gone(page, menuId, ACT_WAIT_MS);
    await expect.poll(() => inboxCount(page), "the heading's count at the press, hera's answer still out").toBe(count - 1);
    expect(moved(stays, await boxes(page)), "the rows above the answered one, and the list's head").toEqual([]);
    // The rows that are left stand in the order they stood in: nothing was sorted for the one that went.
    const left = (await drawn(page)).map((row) => row.id), stood = withArrival.map((row) => row.id).filter((id) => id !== menuId);
    expect(left.filter((id) => stood.includes(id))).toEqual(stood.filter((id) => left.includes(id)));
  } finally {
    await held.release();
  }
  await paneHolds("dev-menu", STRICT_TAKEN);
  // hera has recorded it: the row stays gone, and the count never went back up.
  await gone(page, menuId, RECORDED_WAIT_MS);
  expect(await inboxCount(page), "the heading's count once hera has the answer").toBeLessThan(count);
  expect(moved(stays, await boxes(page)), "the rows above, once the answer is recorded").toEqual([]);

  // The arrival is answered where it stands, at the end, and is gone too. Once a declared question is answered the
  // fleet words its session's other rows anew, which may make one taller where it stands (web/README.md, "After an
  // answer to a declared question the fleet moves that session's rows about"): so what is held here is the order of
  // the rows that are left, and the list's head.
  const poll = rowOf(page, asked), ahead = (await drawn(page)).map((row) => row.id).filter((id) => id !== asked);
  await waitedOut(page, LIST_SETTLE_MS);
  await poll.hover();
  await rowButton(poll, "answer:A").click();
  await gone(page, asked, ACT_WAIT_MS);
  await typedOnce("dev-prose", typed, KEPT);
  const after = (await drawn(page)).map((row) => row.id);
  expect(after.filter((id) => ahead.includes(id)), "the rows that stood before the second answer, in their order").toEqual(ahead.filter((id) => after.includes(id)));

  // The page loaded anew: the list is opened sorted, with nothing under NEW; and its head stands where it stood. (His own Refresh did that
  // until J147; nothing waits on a fresh open now, and the list's head holds no such button.)
  const tools = Object.fromEntries(Object.entries(await boxes(page)).filter(([name]) => name.startsWith("tool ")));
  await openListAnew(page);
  await expect(page.getByTestId("row").first()).toBeVisible({ timeout: ROW_WAIT_MS });
  const sorted = await drawn(page);
  expect(sorted.filter((row) => row.section === "new"), "nothing under NEW in a list opened anew").toEqual([]);
  expect(sorted.map((row) => row.id)).not.toContain(menuId);
  expect(moved(tools, await boxes(page)), "the list's own controls").toEqual([]);
  // dev-menu is left at its own menu, as a fresh fleet has it.
  settleMenu();
});

// J100, for an answer John did not give here (the coordinator's call: "an
// entry that closes by another hand ... leaves at once too"): a question
// answered at the terminal is gone, with nothing kept where it stood.
test("aQuestionAnsweredAtTheTerminalIsGoneAtOnce", async ({ fresh }) => {
  test.setTimeout(STABLE_TEST_MS);
  await answerMenuInThePane();
  openForm("dev-menu");
  await new Promise((resolve) => setTimeout(resolve, SECOND_WORD_MS));
  const { page } = await ownDevice(fresh, 0);
  const menu = question(page, "dev-menu");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  const id = (await menu.getAttribute("data-item")) ?? "";
  const before = await boxes(page), stays = aboveAndTools(before, id);
  await answerMenuInThePane();
  await gone(page, id, ROW_WAIT_MS);
  expect(moved(stays, await boxes(page)), "the rows above it, and the list's head, once the question was answered at the terminal").toEqual([]);
  expect((await drawn(page)).some((row) => row.section === "new"), "nothing came to the list's end for it").toBe(false);
  // A press where its first answer stood answers nothing of it: no control of its item is there.
  const first = before["row " + id + " #1 button 1"];
  if (first === undefined) throw new Error("the row's first answer was not recorded");
  const at = await page.evaluate(({ x, y }) => {
    const scroller = document.querySelector('[data-testid="stream"]')?.closest(".scroll") ?? null;
    const top = (scroller?.getBoundingClientRect().top ?? 0) - (scroller?.scrollTop ?? 0);
    return document.elementFromPoint(x, y + top)?.closest("[data-item]")?.getAttribute("data-item") ?? null;
  }, { x: first.x + first.width / 2, y: first.y + first.height / 2 });
  expect(at, "what stands where the answer stood is no row of the item").not.toBe(id);
  settleMenu();
});

// J90 (C8.21) under J100: an answer hera could not deliver is kept as
// John's answer and tried again by hera itself. He has answered: the
// question has no row from his press on, and does not come back as one to
// be answered again while hera tries, nor once the answer has landed. The
// cause staged here is hera's own switch, set while the answer is in its
// hold: the hold falls due under it, nothing is typed, and the first try
// after the switch is lifted lands the answer.
//
// The switch is hera's for every answer, and does more to the list than
// keep this one. While it is set every other question can be answered at
// its terminal alone, and such an item is no row of the Inbox (J123): its
// row is one of what was, which stands where it stood, inert, while a
// pointer rests on the list under it, and leaves by itself where none
// rests on the list (J147), with the rows under it coming up. So what the
// case holds of the other rows is the rule and not that none goes: what
// stands under his pointer, which rests where he pressed, is what stood
// there once the list had closed up after his answer, a row as a row of
// what was in the same box where the switch took its question; a row above the
// answered one that is a row no more stands as a row of what was in its
// place, or has left with his pointer off the list; and every row above
// that is one still, and the list's own controls, stand where they stood.
// And a row of what was under the switch reads `Answer at the terminal`,
// its question waiting still: in this file's order there is one, above his
// pointer or under it; alone, in chromium-desktop, it has left.
// Until 2026-12-04 the case held that no row above moved, which was true
// only of the list that the cases before it in this file leave: dev-menu
// asked anew a minute after the fleet's start, so newer than
// dev-permission's question and above it, with no other question over it.
// Run alone, the two were asked in the fleet's first second,
// dev-permission's row stood first, and it left under the switch, his
// pointer 13 px under the list's end.
test("anAnswerHeraCouldNotDeliverLeavesNoRowAndLandsByHerasOwnTry", async ({ fresh }) => {
  test.setTimeout(STABLE_TEST_MS);
  await answerMenuInThePane();
  openForm("dev-menu");
  await new Promise((resolve) => setTimeout(resolve, SECOND_WORD_MS));
  const { page } = await ownDevice(fresh, HOLD_S);
  const menu = question(page, "dev-menu");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  const id = (await menu.getAttribute("data-item")) ?? "";
  const stays = aboveAndTools(await boxes(page), id), strip = await recordStrip(page);
  await waitedOut(page, LIST_SETTLE_MS);
  await menu.hover();
  const pressed = await middleOf(rowButton(menu, "answer:1"));
  await rowButton(menu, "answer:1").click();
  await gone(page, id, ACT_WAIT_MS);
  // The list has closed up after his answer, his pointer at rest where he pressed: what stands under it from here on, by no press of his.
  await waitedOut(page, CLOSED_UP_MS);
  const rested = await standsAt(page, pressed), settled = await boxes(page);
  expect(inbox(["disable"]).status, "agent-inbox disable, inside the answer's hold").toBe(0);
  // The rows above the answered one that are rows still, each where it stood, with the list's own controls; and each that is a row no more, hera's
  // switch having made its question one for its terminal, a row of what was where it stood, or gone with his pointer off the list.
  const held = async (when: string, switched: boolean): Promise<Record<string, Box>> => {
    const now = await boxes(page), was = await page.evaluate(wasBoxesInPage);
    // Under his pointer: what stood there. A row there whose question is now one for its terminal is that row still, as it was drawn, a row of what
    // was in the same box.
    const under = await standsAt(page, pressed), same = rested.replace(/^row /, "");
    expect(under.replace(/^was /, "row "), "what stands under his pointer " + when).toBe(rested);
    if (under !== rested) expect(moved({ row: settled["row " + same + " #1"] ?? { x: 0, y: 0, width: 0, height: 0 } }, { row: was[same] ?? { x: -1, y: -1, width: 0, height: 0 } }),
      "the row under his pointer, a row of what was in the box it stood in " + when).toEqual([]);
    for (const [name, box] of Object.entries(stays)) {
      const item = /^row (\S+) #1$/.exec(name)?.[1];
      if (item === undefined || now[name] !== undefined) continue;
      const left = was[item];
      if (left === undefined) expect(rested, "where his pointer rests, a row above him having left by itself " + when).toBe("");
      else expect(moved({ [name]: box }, { [name]: left }), "the row of what was, where its row stood " + when).toEqual([]);
    }
    const kept = standing(stays, now);
    expect(moved(kept, now), "the rows above it that are rows still, and the list's controls, " + when).toEqual([]);
    // Under the switch a row of what was is of a question that waits still, at its terminal: it says so, and never that it waits no longer.
    if (switched) expect(await page.locator('[data-testid="row"][data-was] [data-testid="row-stale"]').allTextContents(), "what each row of what was says " + when)
      .toEqual(Object.keys(was).map(() => L.answerInThePaneHeading));
    return kept;
  };
  let kept = stays;
  try {
    // hera keeps the answer, and says so by its receipt, which the strip in the foot band reads, with the option's label where her line has its key
    // (the lead's word of 2026-12-04: a key tells John nothing of what was answered): no row of the list does.
    await expect.poll(async () => (await strip()).some((line) => /^Answered Strict, not delivered yet: .+; trying again$/.test(line)),
      { message: "the strip reads the receipt of an answer hera keeps", timeout: KEPT_WAIT_MS }).toBe(true);
    expect(paneText("dev-menu"), "nothing was typed while answers were paused").not.toContain(STRICT_TAKEN);
    await gone(page, id, ACT_WAIT_MS);
    kept = await held("while hera tries again", true);
  } finally {
    expect(inbox(["enable"]).status, "agent-inbox enable").toBe(0);
  }
  // hera's own next try lands it: the pane is typed the choice, and the question is still no row. A question that the switch took from the list is
  // one of the Inbox again, and comes as an arrival does, at the list's end: no row above his answer comes back into its place.
  await expect.poll(() => paneText("dev-menu"), { message: "hera's next try typed the choice", timeout: LANDED_WAIT_MS }).toContain(STRICT_TAKEN);
  await gone(page, id, ACT_WAIT_MS);
  expect(moved(kept, await boxes(page)), "the rows above it that were rows still, and the list's controls, once the answer landed").toEqual([]);
  settleMenu();
});

// J90 (C8.21), when hera's tries end: the question has no row, as from his
// press (J100); ONE notice arrives at the end, which holds no word of the
// question; its screen reads the question's own
// words and the answer with its option's label from the item it names, over
// its two acts. The development fleet ends dev-menu's answers undelivered at
// once (`dev-fleet set dev-menu undelivered=at_terminal`), and delivers
// again once that is lifted. A device of the test's own, with no hold.
//
// The notice's row, opened; and what its screen reads of the question whose row read `asked`.
async function openNotDelivered(page: Page, id: string, asked: string): Promise<string> {
  const notices = page.locator('[data-testid="row"][data-item^="pipe:not-delivered:"]');
  await expect(notices, "one notice of the answer that was not delivered").toHaveCount(1, { timeout: RECORDED_WAIT_MS });
  await expect(rowOf(page, id), "the question is not given back to be answered again").toHaveCount(0);
  expect((await drawn(page)).at(-1), "the notice is an arrival: the list's last row, under NEW").toEqual({ id: await notices.getAttribute("data-item"), section: "new" });
  await expect(notices.getByTestId("row-line")).toHaveText(/^Your answer 1 to dev-menu was not delivered: /);
  await waitedOut(page, LIST_SETTLE_MS);
  const notice = await open(page, notices, "notice");
  await expect(page.getByTestId("bar-undelivered-question"), "the question's own words, read from the item the notice names").toHaveText(asked, { timeout: ACT_WAIT_MS });
  await expect(page.getByTestId("bar-undelivered-answer")).toHaveText(/^Your answer: 1 \u00B7 \S/);
  await expect(page.getByTestId("bar-redeliver")).toHaveText(L.tryAgain);
  await expect(page.getByTestId("bar-reanswer")).toHaveText(L.answerDifferently);
  await expect(page.getByTestId("bar-redeliver")).toBeEnabled({ timeout: ACT_WAIT_MS });
  return notice;
}

// dev-menu's question, asked anew, on a device of the test's own with no hold, answered `1` from its row while the
// fleet ends its answers undelivered: the page, the question's id and its row's words.
async function answeredUndelivered(fresh: Parameters<typeof ownDevice>[0]): Promise<{ page: Page; id: string; asked: string }> {
  await answerMenuInThePane();
  openForm("dev-menu");
  await new Promise((resolve) => setTimeout(resolve, SECOND_WORD_MS));
  const set = fleet(["set", "dev-menu", "undelivered=at_terminal"]);
  expect(set.status, set.stderr).toBe(0);
  const { page } = await ownDevice(fresh, 0);
  const menu = question(page, "dev-menu");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  const id = (await menu.getAttribute("data-item")) ?? "", asked = await menu.getByTestId("row-line").innerText();
  await waitedOut(page, LIST_SETTLE_MS);
  await menu.hover();
  await rowButton(menu, "answer:1").click();
  await gone(page, id, WRITE_WAIT_MS);
  return { page, id, asked };
}

test("tryAgainOnTheNoticeOfAnAnswerNotDeliveredDeliversTheSameAnswer", async ({ fresh }, info) => {
  test.setTimeout(STABLE_TEST_MS);
  try {
    const { page, id, asked } = await answeredUndelivered(fresh);
    const notice = await openNotDelivered(page, id, asked);
    expect(paneText("dev-menu"), "nothing was typed").not.toContain(STRICT_TAKEN);
    // The cause is lifted, and Try again has hera deliver the same answer: nothing is held, the band says so, and the
    // screen goes on from the notice once hera has taken the act, as after any act of his that closes an item (J104).
    expect(fleet(["set", "dev-menu", "undelivered=none"]).status).toBe(0);
    await page.getByTestId("bar-redeliver").click();
    await expect(page.getByTestId("stream-line")).toHaveText(L.tryingAgain, { timeout: ACT_WAIT_MS });
    await expect(page.getByTestId("strip-undo"), "an act of the notice is not held").toHaveCount(0);
    await expect(page.locator('[data-testid="item"][data-item="' + notice + '"]'), "the screen went on from the notice").toHaveCount(0, { timeout: ACT_WAIT_MS });
    await expect(page.getByTestId("bar-redeliver")).toHaveCount(0);
    await paneHolds("dev-menu", STRICT_TAKEN);
    // The notice left the list, and the question never came back as a row to answer.
    if (info.project.name.endsWith("-phone") && (await page.getByTestId("item").or(page.getByTestId("chat")).count()) > 0) await backToTheStream(page);
    await expect(rowOf(page, notice)).toHaveCount(0, { timeout: RECORDED_WAIT_MS });
    await expect(rowOf(page, id)).toHaveCount(0);
  } finally {
    fleet(["set", "dev-menu", "undelivered=none"]);
    settleMenu();
  }
});

test("answerDifferentlyOnTheNoticeOpensTheQuestionAgainAsAnArrival", async ({ fresh }, info) => {
  test.setTimeout(STABLE_TEST_MS);
  try {
    const { page, id, asked } = await answeredUndelivered(fresh);
    const notice = await openNotDelivered(page, id, asked);
    // Answer differently: the question is open again by his act, and the screen goes on from the notice once hera has
    // taken the act, as after any act of his that closes an item (J104), to the row the list has under it at that moment.
    await page.getByTestId("bar-reanswer").click();
    await expect(page.getByTestId("stream-line")).toHaveText(L.openAgain, { timeout: ACT_WAIT_MS });
    await expect(page.locator('[data-testid="item"][data-item="' + notice + '"]'), "the screen went on from the notice").toHaveCount(0, { timeout: ACT_WAIT_MS });
    expect(paneText("dev-menu"), "nothing was typed").not.toContain(STRICT_TAKEN);
    // The question is a row again: beside the item an arrival at the list's end, and not put back where it stood; in one pane, in the list he comes back to.
    const phone = info.project.name.endsWith("-phone");
    if (phone && (await page.getByTestId("item").or(page.getByTestId("chat")).count()) > 0) await backToTheStream(page);
    const again = rowOf(page, id);
    await expect(again).toBeVisible({ timeout: ROW_WAIT_MS });
    await expect(again, "one row of the question").toHaveCount(1);
    if (!phone) expect((await drawn(page)).at(-1), "the question opened again is the list's last row, under NEW").toEqual({ id, section: "new" });
    // Answered differently, with the cause lifted: this answer is delivered.
    expect(fleet(["set", "dev-menu", "undelivered=none"]).status).toBe(0);
    await waitedOut(page, LIST_SETTLE_MS);
    await again.hover();
    await rowButton(again, "answer:2").click();
    await paneHolds("dev-menu", "Using Permissive for the evaluation.");
  } finally {
    fleet(["set", "dev-menu", "undelivered=none"]);
    settleMenu();
  }
});

// Ten idle minutes change nothing of a list that is on screen (J207 and J208, John's words of 2026-12-09: "The Inbox currently has a badge
// with "5" on it, but the Inbox list in the middle is empty! ... It should *always* show me anything actionable, always."; and, of the
// Positron text that the page still dropped after ten minutes without input, his choice "Never drop it while visible": "while the page is on
// screen, work-session rows keep their full text and buttons however long you are away"). The page's own clock is moved on ten idle minutes
// and set back to the time it is, so that hera goes on taking its signatures, and the case makes no input of its own until it says so: every
// row stands where it stood with each of its controls, dev-positron's with its text and its answers; the heading's number and the sections'
// agree with the rows; a question that comes meanwhile, of a session that has no other row in the list (the fleet's own-call session,
// dev-approve, which is there only while its call waits), is a row at the list's end, whole, with its answers, and nothing above it moves;
// and his first press, on an answer of dev-positron's row, is taken as at any time, and its pane holds it.
test("afterTenIdleMinutesEveryRowStandsWholeAndAQuestionThatComesIsListedWithNoPress", async ({ fresh }) => {
  test.setTimeout(STABLE_TEST_MS);
  await fresh.clock.install();
  await answerMenuInThePane();
  openForm("dev-menu");
  const positron = "ask:" + declare("dev-positron", ["--ask", "Does this row keep its text through ten idle minutes?", ...RETRY_OR_SKIP]);
  scan();
  try {
    await new Promise((resolve) => setTimeout(resolve, SECOND_WORD_MS));
    const { page, seen } = await ownDevice(fresh, 0);
    const menu = question(page, "dev-menu"), works = rowOf(page, positron);
    await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
    const id = (await menu.getAttribute("data-item")) ?? "";
    await expect(works.getByTestId("row-title")).toHaveText("dev-positron", { timeout: ROW_WAIT_MS });
    await expect(works).not.toHaveAttribute("data-withheld", "true");
    await expect(works.locator('[data-testid="row-action"][data-action^="answer:"]')).toHaveCount(2);
    await waitedOut(page, LIST_SETTLE_MS);
    const before = await drawn(page), stood = await boxes(page), counted = await numbers(page);
    expect([counted.title, counted.heads], "the heading's number and the sections', beside the rows drawn").toEqual([counted.rows, counted.rows]);
    await everWithheld(page);

    // Ten idle minutes by the page's clock, and the clock set back to the time it is; then the time of some ticks. Nothing is other.
    await page.clock.fastForward(TEN_MINUTES_MS + 5_000);
    await page.clock.setSystemTime(new Date());
    await page.waitForTimeout(IDLE_LOOK_MS);
    await live(page);
    await expect(works.getByTestId("row-title"), "the Positron row keeps its text").toHaveText("dev-positron");
    await expect(works).not.toHaveAttribute("data-withheld", "true");
    await expect(works.locator('[data-testid="row-action"][data-action^="answer:"]'), "and its answers").toHaveCount(2);
    expect(await drawn(page), "the rows after ten idle minutes, in their order and their sections").toEqual(before);
    expect(moved(stood, await boxes(page)), "every box of the list after ten idle minutes, each row's controls among them").toEqual([]);
    expect(await numbers(page), "the numbers after ten idle minutes").toEqual(counted);

    // A question comes meanwhile: listed at the list's end, whole, with its answers, by no press of his.
    ownCall();
    const arrival = page.locator('[data-testid="row"][data-item]').filter({ has: page.getByTestId("row-title").and(page.getByText("dev-approve", { exact: true })) });
    await expect(arrival).toBeVisible({ timeout: ROW_WAIT_MS });
    const came = (await arrival.getAttribute("data-item")) ?? "";
    await expect(arrival).not.toHaveAttribute("data-withheld", "true");
    expect(await arrival.locator('[data-testid="row-action"][data-action^="answer:"]').count(), "the answers the arrival offers").toBeGreaterThan(0);
    expect(await drawn(page), "the list with what came: the rows that stood, then the arrival under NEW").toEqual([...before, { id: came, section: "new" }]);
    expect(moved(stood, await boxes(page)), "every box that stood, once the question came").toEqual([]);
    const now = await numbers(page);
    expect([now.title, now.heads, now.rows], "the numbers with what came").toEqual([counted.rows + 1, counted.rows + 1, counted.rows + 1]);
    expect(await everWithheld(page), "the rows that were ever drawn without their text").toEqual([]);
    expect(itemWrites(seen), "the page wrote nothing to an item meanwhile").toEqual([]);

    // His first press since before the ten minutes, on an answer of the Positron row: taken, and its pane holds it.
    const pane = paneText("dev-positron");
    await works.hover();
    await rowButton(works, "answer:A").click();
    await expect.poll(() => seen.responses("POST", "/v1/items/" + positron + "/answer").map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
    await expect.poll(() => {
      const text = paneText("dev-positron");
      return text === pane ? null : lastTyped(text);
    }, { message: "dev-positron's pane holds its answer", timeout: RECORDED_WAIT_MS }).toBe(RETRIED);
    await gone(page, positron, ACT_WAIT_MS);
    // And the list takes his next press as any list does: dev-menu's option.
    await waitedOut(page, LIST_SETTLE_MS);
    await rowOf(page, id).hover();
    await rowButton(rowOf(page, id), "answer:1").click();
    await paneHolds("dev-menu", STRICT_TAKEN);
  } finally {
    endOwnCall();
    settleMenu();
  }
});

// A Positron question that comes after ten idle minutes of a page on screen (J208): the page holds Positron text however long he is away, so
// the question's row comes as it does at any time, whole, with its session's title and its two answers, at the list's end, and at no moment
// without its text. Nothing above it moves, and the heading's number counts it. With no other input of his, his press on its answer is
// taken, and its pane holds it.
test("aPositronQuestionThatComesAfterTenIdleMinutesIsARowWithItsTextAndItsAnswers", async ({ fresh }) => {
  test.setTimeout(STABLE_TEST_MS);
  await fresh.clock.install();
  await answerMenuInThePane();
  openForm("dev-menu");
  try {
    await new Promise((resolve) => setTimeout(resolve, SECOND_WORD_MS));
    const { page, seen } = await ownDevice(fresh, 0);
    await expect(question(page, "dev-menu")).toBeVisible({ timeout: ROW_WAIT_MS });
    await expect(question(page, "dev-positron"), "no question of dev-positron's stands from before").toHaveCount(0);
    await waitedOut(page, LIST_SETTLE_MS);
    const before = await drawn(page), stood = await boxes(page), counted = await numbers(page);
    await everWithheld(page);

    // Ten idle minutes by the page's clock, and the clock set back to the time it is: the rows stand.
    await page.clock.fastForward(TEN_MINUTES_MS + 5_000);
    await page.clock.setSystemTime(new Date());
    await page.waitForTimeout(IDLE_LOOK_MS);
    await live(page);
    expect(await drawn(page), "the rows after ten idle minutes").toEqual(before);
    expect(moved(stood, await boxes(page)), "every box of the list after ten idle minutes").toEqual([]);

    // dev-positron asks: its row comes whole, at the list's end.
    const id = "ask:" + declare("dev-positron", ["--ask", "Retry the fixture shard on lane eleven?", ...RETRY_OR_SKIP]);
    scan();
    const row = rowOf(page, id);
    await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
    await expect(row.getByTestId("row-title")).toHaveText("dev-positron");
    await expect(row).not.toHaveAttribute("data-withheld", "true");
    await expect(row.locator('[data-testid="row-action"][data-action^="answer:"]')).toHaveCount(2);
    expect(await drawn(page), "the list with what came").toEqual([...before, { id, section: "new" }]);
    expect(moved(stood, await boxes(page)), "every box that stood, once the Positron row came").toEqual([]);
    const now = await numbers(page);
    expect([now.title, now.heads, now.rows], "the numbers with what came").toEqual([counted.rows + 1, counted.rows + 1, counted.rows + 1]);
    await page.waitForTimeout(2 * READY_WAIT_MS);
    await expect(row.getByTestId("row-title"), "and it keeps its text").toHaveText("dev-positron");
    expect(await everWithheld(page), "the rows that were ever drawn without their text").toEqual([]);
    expect(itemWrites(seen), "the page wrote nothing to an item meanwhile").toEqual([]);

    // His first press since before the ten minutes, on its answer: taken, and its pane holds it.
    const pane = paneText("dev-positron");
    await row.hover();
    await rowButton(row, "answer:A").click();
    await expect.poll(() => seen.responses("POST", "/v1/items/" + id + "/answer").map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
    await expect.poll(() => {
      const text = paneText("dev-positron");
      return text === pane ? null : lastTyped(text);
    }, { message: "dev-positron's pane holds its answer", timeout: RECORDED_WAIT_MS }).toBe(RETRIED);
    await gone(page, id, ACT_WAIT_MS);
  } finally {
    settleMenu();
  }
});

// What still drops the Positron text (J208, the rest of John's choice: "The text is still dropped when the page is hidden or the tab is put
// away"): a page that is hidden lets go of it at once, as before, and a page put away for ten minutes and shown again is as a page shown
// again was before. The page is told that it is hidden: under its cover dev-positron's row stands without its text, and no word of the
// question is drawn. The page's clock is moved on ten minutes while it is hidden and set back to the time it is. Shown again, the cover
// goes, the rows stand in their order, each row's box where it was, and dev-positron's text comes back into its row by itself; and his
// press on its answer is taken, and its pane holds it.
test("aPagePutAwayForTenMinutesDropsItsPositronTextAtOnceAndReadsItAgainWhenShown", async ({ fresh }) => {
  test.setTimeout(STABLE_TEST_MS);
  await fresh.clock.install();
  await answerMenuInThePane();
  openForm("dev-menu");
  const words = "Is the text of a page put away dropped at once";
  const positron = "ask:" + declare("dev-positron", ["--ask", words + "?", ...RETRY_OR_SKIP]);
  scan();
  try {
    await new Promise((resolve) => setTimeout(resolve, SECOND_WORD_MS));
    const { page, seen } = await ownDevice(fresh, 0);
    const works = rowOf(page, positron), cover = page.getByTestId("cover");
    await expect(question(page, "dev-menu")).toBeVisible({ timeout: ROW_WAIT_MS });
    await expect(works.getByTestId("row-title")).toHaveText("dev-positron", { timeout: ROW_WAIT_MS });
    await expect(works).not.toHaveAttribute("data-withheld", "true");
    await waitedOut(page, LIST_SETTLE_MS);
    const before = await drawn(page), stood = rowBoxes(await boxes(page));
    const holds = (): Promise<boolean> => page.evaluate((text) => document.documentElement.outerHTML.includes(text), words);
    expect(await holds(), "the page draws the question's words").toBe(true);

    // Hidden: covered, and the text gone at once, with no time passed.
    await setVisibility(page, "hidden");
    await expect(cover).toBeVisible();
    await expect(works.getByTestId("row-title"), "the Positron row under the cover").toHaveText(L.positronItem);
    await expect(works).toHaveAttribute("data-withheld", "true");
    expect(await holds(), "a hidden page draws the question's words").toBe(false);
    // Ten minutes by its clock, hidden, and the clock set back to the time it is: as it was.
    await page.clock.fastForward(TEN_MINUTES_MS + 5_000);
    await page.clock.setSystemTime(new Date());
    await page.waitForTimeout(IDLE_LOOK_MS);
    await expect(cover).toBeVisible();
    await expect(works).toHaveAttribute("data-withheld", "true");
    expect(await holds(), "a page put away for ten minutes draws the question's words").toBe(false);

    // Shown again: the cover goes, the rows stand, and the text comes back into its row by itself.
    await setVisibility(page, "visible");
    await expect(cover).toBeHidden();
    await live(page);
    await expect(works.getByTestId("row-title"), "the Positron row, its text back").toHaveText("dev-positron", { timeout: ACT_WAIT_MS });
    await expect(works).not.toHaveAttribute("data-withheld", "true");
    await expect(works.locator('[data-testid="row-action"][data-action^="answer:"]')).toHaveCount(2);
    expect(await drawn(page), "the rows of the page shown again, in their order and their sections").toEqual(before);
    expect(moved(stood, rowBoxes(await boxes(page))), "every row's box on the page shown again").toEqual([]);

    // His press on its answer is taken, and its pane holds it.
    const pane = paneText("dev-positron");
    await waitedOut(page, LIST_SETTLE_MS);
    await works.hover();
    await rowButton(works, "answer:A").click();
    await expect.poll(() => seen.responses("POST", "/v1/items/" + positron + "/answer").map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
    await expect.poll(() => {
      const text = paneText("dev-positron");
      return text === pane ? null : lastTyped(text);
    }, { message: "dev-positron's pane holds its answer", timeout: RECORDED_WAIT_MS }).toBe(RETRIED);
    await gone(page, positron, ACT_WAIT_MS);
  } finally {
    settleMenu();
  }
});

// J104 (the owner's word of 2026-12-02): "when I answer a question by
// tapping on an option, I want it to instantly go to the next item for me to
// answer that one (rather than prompting me to click a Next button, which
// really has no purpose being there)." dev-menu's question is answered from
// its own screen, under a hold, by the first press of a double click: the
// question under it in the list takes its place at the press, and the second
// press, which lands where an option of that question may stand, answers
// nothing, since the item that has just come takes no press for its settle
// time. Every part of the frame stands where it stood, of the size it had,
// while hera holds the answer, once it is recorded, and after the strip has
// gone; no Next stands anywhere; and nothing brings the screen back or on.
test("anAnswerOnTheItemsScreenShowsTheNextItemAndASecondPressAnswersNothing", async ({ fresh, guard, browserName }) => {
  test.setTimeout(STABLE_TEST_MS);
  await answerMenuInThePane();
  openForm("dev-menu");
  await new Promise((resolve) => setTimeout(resolve, SECOND_WORD_MS));
  const seen = watch(fresh);
  const { page } = await ownDevice(fresh, HOLD_S);
  await expect(question(page, "dev-menu")).toBeVisible({ timeout: ROW_WAIT_MS });
  // The pass walks the list under its filter, here the questions alone: the item it goes on to is the row under dev-menu's, and after the last the first.
  await onlyQuestions(page);
  const rows = await listedIds(page);
  const id = await open(page, question(page, "dev-menu"));
  const follows = nextOf(rows, id);
  const item = page.getByTestId("item"), chosen = item.locator('[data-testid="option"][data-key="1"]');
  const nexts = page.locator('[data-testid="bar-next"], [data-testid="band-next"], [data-testid="next-room"]');
  const strip = page.getByTestId("strip"), line = page.getByTestId("strip-line");
  // The frame's parts but what is the item's own, its scroller and its panel, which are another item's after the press.
  const frame = async (): Promise<Record<string, Box>> => Object.fromEntries(Object.entries(await page.evaluate(frameInPage))
    .filter(([name]) => !/^pane \d+ detail (?:scroll|scrolled|panel) /.test(name)));
  await expect(chosen).toBeEnabled({ timeout: WRITE_WAIT_MS });
  await expect(nexts, "a question that takes an answer offers no Next").toHaveCount(0);
  const before = await frame();
  const at = await chosen.boundingBox();
  if (at === null) throw new Error("the option has no box");
  const point = { x: at.x + at.width / 2, y: at.y + at.height / 2 };
  expect(Object.keys(before).length, "the parts of the frame recorded").toBeGreaterThan(3);
  try {
    await page.mouse.dblclick(point.x, point.y);
    await expect(page.getByTestId("strip-undo")).toBeVisible({ timeout: WRITE_WAIT_MS });
    await expect(line).toHaveText("Answered Strict \u00B7 dev-menu");
    await expect(page.locator('[data-testid="item"][data-item="' + id + '"]'), "the screen went on from the question at the press").toHaveCount(0);
    if (follows !== null) {
      await expect(item, "the question under it in the list").toHaveAttribute("data-item", follows);
      expect(moved(before, await frame()), "every part of the frame while hera holds the answer").toEqual([]);
    }
    await expect(nexts, "no Next after an answer").toHaveCount(0);
    await expect(line).toHaveText("\u2713 Recorded", { timeout: HOLD_S * 1000 + RECORDED_WAIT_MS });
    expect(itemWrites(seen), "the two presses wrote one answer, to the question they began on").toEqual(["/v1/items/" + id + "/answer"]);
    if (follows !== null) expect(moved(before, await frame()), "every part of the frame once the answer is recorded").toEqual([]);
    await expect(strip, "the strip empties").toBeEmpty({ timeout: STRIP_GONE_MS });
    if (follows !== null) {
      expect(moved(before, await frame()), "every part of the frame after the strip has gone").toEqual([]);
      await expect(item, "the screen is still the item it went on to").toHaveAttribute("data-item", follows);
    }
    expect(paneText("dev-menu"), "one answer reached the pane").toContain(STRICT_TAKEN);
    await takeSelectReports(guard, browserName, 1);
  } finally {
    settleMenu();
  }
});

// The page stays answering (the coordinator's word of 2026-12-02 13:22: a
// WebKit at a desktop's size, on the live site, drew the list with its NEW
// section and then answered nothing, its main thread busy). The stream is
// open on a device of the test's own, with no item opened, so that the place
// beside the list is empty where there is one; a blocking question arrives
// after the list's first drawing and stands under NEW. For ten seconds from
// then, second by second, the page answers a question put to it within
// ANSWERS_MS, its body holds words, the row stands, and nothing was written
// to the console or thrown. In every project.
test("theStreamWithAnArrivalAndNothingOpenedStaysAnsweringForTenSeconds", async ({ fresh, guard }, info) => {
  test.setTimeout(STABLE_TEST_MS);
  await answerMenuInThePane();
  openForm("dev-menu");
  const typed = typedIn("dev-prose");
  await new Promise((resolve) => setTimeout(resolve, SECOND_WORD_MS));
  const { page } = await ownDevice(fresh, 0);
  await expect(question(page, "dev-menu")).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(page.getByTestId("item")).toHaveCount(0);
  const asked = "ask:" + declare("dev-prose", ["--ask", "Keep the page answering for " + info.project.name + "?", ...KEEP_OR_NOT]);
  scan();
  const arrival = rowOf(page, asked);
  await expect(arrival).toBeVisible({ timeout: ROW_WAIT_MS });
  // The arrival stands under NEW, after every row that stood when it came; whatever stands after it came later and is under NEW too. (It was held
  // to be the list's last row; a Positron row never drawn whole is a new row once its text has come, 9d6803bd, and may come after it.)
  const rows = await drawn(page), at = rows.findIndex((row) => row.id === asked);
  expect([rows[at], rows.slice(at).filter((row) => row.section !== "new")], "the arrival under NEW, and what stands after it that is not").toEqual([{ id: asked, section: "new" }, []]);
  // What the page says of itself, or `null` where it has not answered in ANSWERS_MS.
  const asks = (): Promise<{ words: number; rows: number; row: boolean } | null> => Promise.race([
    page.evaluate((id) => ({ words: document.body.innerText.trim().length, rows: document.querySelectorAll('[data-testid="row"]').length,
      row: document.querySelector('[data-testid="row"][data-item="' + id + '"]') !== null }), asked),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), ANSWERS_MS)),
  ]);
  for (let second = 0; second <= STAYS_S; second += 1) {
    const said = await asks();
    expect(said, "the page answers, " + String(second) + " s after the arrival").not.toBeNull();
    expect([said !== null && said.words > 0, said !== null && said.rows > 0, said?.row], "the page holds its list, " + String(second) + " s after the arrival").toEqual([true, true, true]);
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  await expect(page.getByTestId("item"), "nothing was opened by itself").toHaveCount(0);
  expect([guard.errors, guard.console], "nothing thrown, and nothing written to the console").toEqual([[], []]);
  // The question is answered from its row, so that it stands for no later test.
  await waitedOut(page, LIST_SETTLE_MS);
  await arrival.hover();
  await rowButton(arrival, "answer:A").click();
  await typedOnce("dev-prose", typed, KEPT);
});

// J104 and J91, the coordinator's ruling of 2026-12-02: "the pane he is
// reading must not be taken from him by an Undo pressed for a different
// item: the row comes back into the list where it stood, the pane stays on
// what it shows." dev-permission's question stands open beside the list.
// dev-menu's is answered by its row's own button, inside a hold: its row is
// gone, and the item beside the list is dev-permission's still. The strip's
// Undo is pressed: dev-menu's row is back, and the item beside the list is
// dev-permission's still, with its options, for as long as he likes. Nothing
// reaches either pane. Where the row comes back is John's own later word:
// at the list's end, after every row that stood (the hard rule, J117,
// 2026-12-03: "Don't EVER insert new items above existing items"), and no
// longer where it stood.
test("anUndoOfAnAnswerFromAnotherRowPutsTheRowBackAndLeavesTheItemBesideIt", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: the list beside the item, and a pointer that hovers");
  test.setTimeout(STABLE_TEST_MS);
  await answerMenuInThePane();
  openForm("dev-menu");
  openForm("dev-permission");
  await new Promise((resolve) => setTimeout(resolve, SECOND_WORD_MS));
  const seen = watch(fresh);
  const { page } = await ownDevice(fresh, HOLD_S);
  const menu = question(page, "dev-menu"), item = page.getByTestId("item"), line = page.getByTestId("strip-line"), undo = page.getByTestId("strip-undo");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  const before = paneText("dev-menu");
  try {
    const beside = await open(page, question(page, "dev-permission"));
    const menuId = (await menu.getAttribute("data-item")) ?? "", rows = await listedIds(page);
    await waitedOut(page, LIST_SETTLE_MS);
    await menu.hover();
    await rowButton(menu, "answer:1").click();
    await gone(page, menuId, WRITE_WAIT_MS);
    await expect(line).toHaveText("Answered Strict \u00B7 dev-menu");
    await expect(item, "an answer from another row changes nothing beside the list").toHaveAttribute("data-item", beside);
    await expect.poll(() => seen.responses("POST", "/answer").map((one) => one.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
    // Undo, inside the hold: the row is back, at the list's end (J117), and the item beside the list is the one he was reading.
    await undo.click();
    await expect(rowOf(page, menuId)).toBeVisible({ timeout: WRITE_WAIT_MS });
    expect(await listedIds(page), "the rows that stood, in their order, and the row he answered after them").toEqual([...rows.filter((one) => one !== menuId), menuId]);
    await expect(item, "the Undo of another item's answer takes nothing from him").toHaveAttribute("data-item", beside);
    await expect(item).toHaveAttribute("data-bar", "options");
    await page.waitForTimeout(AFTER_UNDO_MS);
    await expect(item).toHaveAttribute("data-item", beside);
    expect(itemWrites(seen), "the one answer, undone inside its hold").toEqual(["/v1/items/" + menuId + "/answer"]);
    expect(paneText("dev-menu"), "nothing of the undone answer reaches the pane").toBe(before);
  } finally {
    settleMenu();
  }
});

// A question that changed, by an answer at the terminal to the step before it, leaves its row as it was (John's
// word of 2026-12-03: what he sees does not change under him; src/core/stream/stable.ts): the row that stood is a
// row of what was, where it stood and as tall, reading the first step's words and saying that it changed; the
// item's own row, with the second step's words, is at the list's end under NEW. The rows above do not move. Until
// that day the row read its new words where it stood (J100). e2e/still.spec.ts reads the same at every frame.
// Since J147 (2026-12-04: no Refresh, and a row of what was leaves by itself) such a row stands only while a pointer
// rests on it or under it: a mouse rests on the question's own row here, as his does on the question he reads.
test("aQuestionThatChangedLeavesItsRowAsItWasAndReadsItsNewWordsAtTheEnd", async ({ fresh }) => {
  test.setTimeout(STABLE_TEST_MS);
  await answerMenuInThePane();
  menuOf("form");
  try {
    await new Promise((resolve) => setTimeout(resolve, SECOND_WORD_MS));
    const { page } = await ownDevice(fresh, 0);
    const menu = question(page, "dev-menu");
    await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
    const id = (await menu.getAttribute("data-item")) ?? "";
    const firstStep = await menu.getByTestId("row-line").textContent();
    const at = await menu.boundingBox();
    if (at === null) throw new Error("the question's row has no box");
    await page.mouse.move(at.x + ROW_START.x, at.y + ROW_START.y);
    const before = await boxes(page), stays = aboveAndTools(before, id), stood = await menu.boundingBox();
    // The form's first question is answered in its pane: the item is at its second step, under the same id.
    paneKeys("dev-menu", ["Enter"]);
    scan();
    const was = page.locator('[data-testid="row"][data-was="' + id + '"]');
    await expect(was, "the row of what was").toBeVisible({ timeout: ROW_WAIT_MS });
    await expect(was.getByTestId("row-line"), "it reads the first step's words").toHaveText(firstStep ?? "");
    await expect(was.getByTestId("row-stale")).toHaveText(L.rowChanged);
    expect(await was.boundingBox(), "the row of what was stands where the row stood, as tall").toEqual(stood);
    const anew = rowOf(page, id);
    await expect(anew, "one row of the item").toHaveCount(1);
    await expect(anew.getByTestId("row-line"), "the item's row reads the second step's words").not.toHaveText(firstStep ?? "");
    await expect(page.locator('[data-testid="section-new"] ~ [data-testid="row"][data-item="' + id + '"]'), "the item's row came to the list's end").toHaveCount(1);
    expect(moved(stays, await boxes(page)), "the rows above it, and the list's head, once the question changed").toEqual([]);
  } finally {
    settleMenu();
  }
});

// Rule 2: a Positron row is drawn once, whole. While its text is on its way
// no row of it is drawn; once the text is in hand the row comes at the end,
// with its title and its options; and no row moved for it.
test("aPositronRowComesWholeAtTheEndAndNoRowGrows", async ({ fresh }) => {
  test.setTimeout(STABLE_TEST_MS);
  // The case before this one left dev-menu at a fresh menu, whose card hera withdraws and makes again within
  // seconds: a row that leaves moves the rows under it (J100), so the list is read once hera has said all of it.
  await new Promise((resolve) => setTimeout(resolve, SECOND_WORD_MS));
  const { page, seen } = await ownDevice(fresh, 0);
  await expect(page.getByTestId("row").first()).toBeVisible({ timeout: ROW_WAIT_MS });
  const before = await boxes(page);
  // The rows' reads of their text are held back from here on.
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => { release = resolve; });
  let asked = 0;
  const named = (url: URL): boolean => url.pathname === "/v1/items" && url.searchParams.has("ids");
  const held = async (route: Route): Promise<void> => {
    asked += 1;
    await released;
    await route.continue();
  };
  await page.route(named, held);
  const id = "ask:" + declare("dev-positron", ["--ask", "Retry the fixture shard on lane nine?", ...RETRY_OR_SKIP]);
  scan();
  try {
    // The item is in the stream and its text is asked for; no row of it is drawn, withheld or whole, and nothing moved.
    await expect.poll(() => asked, { message: "the row's text is asked for", timeout: ROW_WAIT_MS }).toBeGreaterThan(0);
    await page.waitForTimeout(1_000);
    expect((await drawn(page)).map((row) => row.id), "no row is drawn of an item whose text is on its way").not.toContain(id);
    expect(moved(before, await boxes(page)), "every box while the text is on its way").toEqual([]);
  } finally {
    release();
  }
  // The text is in hand: the row is the list's last, under NEW, with its session's title and its two answers.
  const row = rowOf(page, id);
  await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(row.getByTestId("row-title")).toHaveText("dev-positron");
  await expect(row.getByTestId("row-action").and(row.locator('[data-action^="answer:"]'))).toHaveCount(2);
  const now = await drawn(page);
  expect(now.filter((one) => one.id === id), "one row of the item, and that one whole").toEqual([{ id, section: "new" }]);
  expect(now.at(-1)?.id).toBe(id);
  expect(moved(before, await boxes(page)), "every box once the Positron row came").toEqual([]);
  await page.unroute(named, held);
  // The question is answered where it stands, and its pane takes the answer.
  const pane = paneText("dev-positron");
  await waitedOut(page, LIST_SETTLE_MS);
  await row.hover();
  await rowButton(row, "answer:A").click();
  await expect.poll(() => seen.responses("POST", "/v1/items/" + id + "/answer").map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  await expect.poll(() => {
    const text = paneText("dev-positron");
    return text === pane ? null : lastTyped(text);
  }, { message: "dev-positron's pane holds its answer", timeout: RECORDED_WAIT_MS }).toBe(RETRIED);
  // Its row is gone at the press (J100), and it was the last: every row drawn before it came stands where it stood.
  await gone(page, id, ACT_WAIT_MS);
  expect(moved(before, await boxes(page)), "every box after the answer").toEqual([]);
});

// J95 (the owner's ruling of 2026-12-01): a line that comes for a moment and
// goes again is drawn in the foot band, a room at the screen's foot that is
// there always, and nothing above it moves when the line comes, changes or
// goes. On the list, with a hold of five seconds: the band stands, empty.
// Copy id from the question's menu: the notice reads `Copied` inside the
// band, and goes by itself. An answer from the question's row: the strip
// stands inside the band with its Undo and the bar of its hold, and the
// answered row is gone meanwhile (J100); the Undo takes the answer back,
// the row is back at the list's end (the hard rule, J117, John's word of
// 2026-12-03; where it stood, until then), and the strip's words change and
// go; his Refresh sorts the list. At each step every box of the frame is
// where it was, the band's own among them, and so is every box of the list
// over the answered row; and once the list is sorted, every box of it.
// On a phone the item's own page has no navigation under it (J116, John's
// ruling of 2026-12-02: "On an item page the tab bar is not drawn"): its
// band is the list's, as wide and as high, and stands at the page's foot,
// which is lower than on the list by the navigation's height; and back on
// the list the band is where it stood there.
test("aLineThatPassesStandsInTheFootBandAndMovesNothing", async ({ fresh }, info) => {
  test.setTimeout(STABLE_TEST_MS);
  await answerMenuInThePane();
  openForm("dev-menu");
  try {
    await new Promise((resolve) => setTimeout(resolve, SECOND_WORD_MS));
    const { page, seen } = await ownDevice(fresh, HOLD_S);
    const menu = question(page, "dev-menu");
    await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
    const id = (await menu.getAttribute("data-item")) ?? "";
    const band = page.getByTestId("foot-band"), notice = band.getByTestId("stream-line"), strip = band.getByTestId("strip");
    await expect(band, "the one band of the page").toHaveCount(1);
    await expect(band).toBeVisible();
    await expect(page.getByTestId("stream-line"), "the notice is the band's, and stands nowhere else").toHaveCount(1);
    await expect(page.getByTestId("strip"), "the strip is the band's, and stands nowhere else").toHaveCount(1);
    await expect(notice).toHaveText("");
    await expect(strip).toBeEmpty();
    // The answer that is pressed below is brought into view before anything is held: a press on a button out of view
    // scrolls the list to it first, and the list then stands where it was scrolled to, through the answer and its Undo
    // (src/ui/look/extent.ts), which is elsewhere than it was held.
    await rowButton(menu, "answer:1").scrollIntoViewIfNeeded();
    await waitedOut(page, LIST_SETTLE_MS);
    let stood = await everyBox(page);
    expect(Object.keys(stood).filter((name) => name.startsWith("band ")), "the band is among what is held").toEqual(["band 0"]);

    // The notice: Copy id. With a pointer that hovers, from the row's own menu, on the list; under a finger, which
    // a row's More takes no touch of, from the menu of the item's own screen, which is then the one pane: its parts
    // are held as the list's are, and the list is come back to.
    const taken = await standInClipboard(page, true);
    if (info.project.name.endsWith("-phone")) {
      await open(page, menu);
      const onItem = await everyBox(page);
      const listBand = stood["band 0"]!, itemBand = onItem["band 0"]!;
      expect([itemBand.x, itemBand.width, itemBand.height], "the band on the item's page is as wide and as high as on the list").toEqual([listBand.x, listBand.width, listBand.height]);
      expect(itemBand.y + itemBand.height, "and stands at the page's foot, with no navigation under it (J116)").toBeCloseTo(page.viewportSize()?.height ?? 0, 0);
      expect(itemBand.y, "which is lower than on the list, by the navigation's height").toBeGreaterThan(listBand.y);
      await page.getByTestId("item-menu").click();
      await page.getByTestId("menu-copy").click();
      await expect(notice).toHaveText(L.copied, { timeout: ACT_WAIT_MS });
      await expect(page.getByTestId("menu-copy")).toHaveCount(0);
      expect(await within(notice, band), "the notice lies inside the band").toBe(true);
      expect(moved(onItem, await everyBox(page)), "every box of the item's screen while the notice shows").toEqual([]);
      await expect(notice, "the notice goes by itself").toHaveText("", { timeout: NOTICE_GONE_MS });
      expect(moved(onItem, await everyBox(page)), "every box of the item's screen once the notice has gone").toEqual([]);
      await backToTheStream(page);
      await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
      await rowButton(menu, "answer:1").scrollIntoViewIfNeeded();
      await waitedOut(page, LIST_SETTLE_MS);
      // The list is drawn anew at the return, and is held from here as it now stands, the answer in view; the band is where it was.
      const back = await everyBox(page);
      expect(back["band 0"], "the band, back on the list").toEqual(stood["band 0"]);
      stood = back;
    } else {
      await menu.hover();
      await menu.getByTestId("row-more").click();
      await menu.getByTestId("row-menu").locator('[data-testid="menu-item"][data-action="copy"]').click();
      await expect(notice).toHaveText(L.copied, { timeout: ACT_WAIT_MS });
      await expect(menu.getByTestId("row-menu")).toHaveCount(0);
      expect(await within(notice, band), "the notice lies inside the band").toBe(true);
      expect(moved(stood, await everyBox(page)), "every box while the notice shows").toEqual([]);
      await expect(notice, "the notice goes by itself").toHaveText("", { timeout: NOTICE_GONE_MS });
      expect(moved(stood, await everyBox(page)), "every box once the notice has gone").toEqual([]);
    }
    expect(await taken()).toEqual([id]);

    // The strip: an answer from the row, in its hold.
    await menu.hover();
    await rowButton(menu, "answer:1").click();
    await expect(strip.getByTestId("strip-undo")).toBeVisible({ timeout: WRITE_WAIT_MS });
    await expect(strip.getByTestId("strip-line")).not.toHaveText("");
    await gone(page, id, ACT_WAIT_MS);
    expect(await within(strip, band), "the strip lies inside the band, with its Undo and the bar of its hold").toBe(true);
    expect(await within(strip.getByTestId("strip-undo"), band), "the Undo lies inside the band").toBe(true);
    // The answered row is away, and the rows under it came up; the frame, the band among it, and the rows above stand where they stood.
    const frame = Object.fromEntries(Object.entries(stood).filter(([name]) => !name.startsWith("row ") && !name.includes(" scrolled ")));
    const firm = { ...frame, ...aboveAndTools(stood, id) };
    expect(moved(firm, await everyBox(page)), "the frame and the rows above while the strip offers its Undo").toEqual([]);
    // The strip's Undo is never covered (the ruling of 2026-12-01): a notice asked for while it stands, the Copy id of
    // another row with a pointer that hovers, waits, and what stands at the Undo's middle is the Undo still.
    const waits = !info.project.name.endsWith("-phone");
    if (waits) {
      const other = page.getByTestId("row").first(), again = await standInClipboard(page, true);
      await other.hover();
      await other.getByTestId("row-more").click();
      await other.getByTestId("row-menu").locator('[data-testid="menu-item"][data-action="copy"]').click();
      await expect.poll(again, { message: "the id was copied", timeout: ACT_WAIT_MS }).toHaveLength(1);
      await expect(notice, "the notice waits while the Undo stands").toHaveText("");
      await expect(strip.getByTestId("strip-undo")).toBeVisible();
      const at = await strip.getByTestId("strip-undo").boundingBox();
      if (at === null) throw new Error("the Undo has no box");
      expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest("[data-testid]")?.getAttribute("data-testid") ?? null,
        { x: at.x + at.width / 2, y: at.y + at.height / 2 }), "what stands at the Undo's middle").toBe("strip-undo");
      expect(moved(firm, await everyBox(page)), "the frame and the rows above while a notice waits behind the Undo").toEqual([]);
    }
    // Undo: the answer is taken back, the row is back at the list's end (J117), and the strip's words change and go.
    await strip.getByTestId("strip-undo").click();
    await expect(rowOf(page, id)).toBeVisible({ timeout: WRITE_WAIT_MS });
    expect((await listedIds(page)).at(-1), "the row he answered, back at the list's end").toBe(id);
    // The notice that waited is shown once the Undo has gone, inside the band, and goes by itself.
    if (waits) {
      await expect(notice).toHaveText(L.copied, { timeout: ACT_WAIT_MS });
      expect(await within(notice, band), "the notice that waited lies inside the band").toBe(true);
      await expect(notice, "the notice that waited goes by itself").toHaveText("", { timeout: NOTICE_GONE_MS });
    }
    expect(moved(firm, await everyBox(page)), "the frame and the rows above once the answer is undone").toEqual([]);
    await expect(strip, "the strip empties").toBeEmpty({ timeout: STRIP_GONE_MS });
    expect(moved(firm, await everyBox(page)), "the frame and the rows above once the strip is empty").toEqual([]);
    // The page loaded anew opens the list sorted, and with the answer brought into view as it was, every box stands where it stood before the answer.
    await openListAnew(page);
    await expect(rowButton(menu, "answer:1")).toBeVisible({ timeout: ROW_WAIT_MS });
    await rowButton(menu, "answer:1").scrollIntoViewIfNeeded();
    await waitedOut(page, LIST_SETTLE_MS);
    expect(moved(stood, await everyBox(page)), "every box once the list is opened anew").toEqual([]);
    expect(seen.responses("POST", "/v1/items/" + id + "/answer").map((answer) => answer.status), "the one answer, which was undone").toEqual([202]);
    expect(paneText("dev-menu"), "nothing reached the pane").not.toContain(STRICT_TAKEN);
  } finally {
    settleMenu();
  }
});
