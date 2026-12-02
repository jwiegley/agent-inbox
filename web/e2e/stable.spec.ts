// The list stands still while it is shown (J91, the owner's ruling of
// 2026-12-01; web/README.md, "The list stands still since J91"), against
// the fixture fleet, in both engines and both sizes: what is on the screen
// for John to press never moves, never changes its size, never has anything
// put above it. Each case draws the list, records the box of every row of
// it and of each control of its head, makes something happen (an arrival, a
// text that arrives, an answer of his own, an answer at the terminal, a
// change of a question), and holds every box it recorded to where it was,
// to half a CSS pixel. A box is read in the list's own coordinates, down
// from the top of what scrolls, so that a scroll between two readings
// changes none.
//
// The list is the fleet's as well as the test's: other sessions' items come
// and go while a case runs. Under the rule that changes nothing a case
// holds: what comes stands after what was drawn, and what goes stays where
// it stood.
//
// Each case is on a device of its own (`fresh`), which goes with it, and
// leaves the sessions it asked as a fresh fleet has them: dev-menu at its
// own menu, and no question of dev-prose's or dev-positron's open.
import type { Locator, Page, Route } from "@playwright/test";
import * as L from "../src/core/lines";
import { expect, test } from "./fixtures";
import { ownDevice } from "./support/chat";
import { readEnv } from "./support/env";
import { answerMenuInThePane, declare, fleet, menuOf, openForm, paneHolds, paneKeys, paneText, scan, settleMenu, STRICT_TAKEN, typedIn, typedOnce } from "./support/fleet";
import { inbox } from "./support/gateway";
import {
  ACT_WAIT_MS, backToTheStream, HOLD_S, LIST_SETTLE_MS, open, question, RECORDED_WAIT_MS, ROW_WAIT_MS, rowButton, rowOf, standInClipboard, waitedOut, WRITE_WAIT_MS,
} from "./support/page";

// How long the notice's `Copied` has to go by itself: a success lapses after four seconds (core/notice.ts).
const NOTICE_GONE_MS = 10_000;
// How long the strip has to empty once its Undo was pressed: the outcome's own time, and the settle after it.
const STRIP_GONE_MS = 20_000;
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

// In the page: the box of every row of the list, live or closed, and of each
// control of the list's head, by a name that says which it is: a row's is
// its item's id and which row of that item it is, counted down the list, so
// that a row closed where it stood has the name its live row had. Each box
// is in the list's own coordinates.
function boxesInPage(): Record<string, Box> {
  const scroller = document.querySelector('[data-testid="stream"]')?.closest(".scroll") ?? null;
  const top = scroller?.getBoundingClientRect().top ?? 0, scrolled = scroller?.scrollTop ?? 0;
  const boxes: Record<string, Box> = {}, seen: Record<string, number> = {};
  const note = (name: string, el: Element): void => {
    const box = el.getBoundingClientRect();
    boxes[name] = { x: box.left, y: box.top - top + scrolled, width: box.width, height: box.height };
  };
  for (const el of document.querySelectorAll('[data-testid="row"], [data-testid="row-closed"]')) {
    const id = el.getAttribute("data-item") ?? el.getAttribute("data-closed") ?? "";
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

// In the page: the box of every part of an item's screen, in the window's own
// coordinates, by its place: each part of the screen, each block of what
// scrolls and of the panel, and each control he can press, the hidden ones
// of a bar kept in its place among them. What comes and goes in the foot
// band, its lines, the strip's Undo and Next, is no part of it.
function itemInPage(): Record<string, Box> {
  const boxes: Record<string, Box> = {};
  const note = (name: string, el: Element): void => {
    const box = el.getBoundingClientRect();
    boxes[name] = { x: box.left, y: box.top, width: box.width, height: box.height };
  };
  const item = document.querySelector('[data-testid="item"]');
  if (item === null) return boxes;
  [...item.children].filter((part) => !part.matches(".item-next, dialog")).forEach((part, at) => note("part " + String(at), part));
  item.querySelectorAll(".item-scroll > *").forEach((block, at) => note("block " + String(at), block));
  item.querySelectorAll(".panel > *").forEach((block, at) => note("panel " + String(at), block));
  [...item.querySelectorAll("button, a, summary")].filter((control) => control.closest(".foot-band, .item-next, dialog") === null)
    .forEach((control, at) => note("control " + String(at), control));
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

// The ids of the rows the list draws, live and closed, in the order drawn, each with whether it is closed and the section it stands in.
function drawn(page: Page): Promise<{ id: string; closed: boolean; section: string }[]> {
  return page.evaluate(() => [...document.querySelectorAll('[data-testid="row"], [data-testid="row-closed"]')].map((el) => ({
    id: el.getAttribute("data-item") ?? el.getAttribute("data-closed") ?? "", closed: el.getAttribute("data-testid") === "row-closed",
    section: el.closest("section")?.getAttribute("data-section") ?? "",
  })));
}

// The row closed in place for the item `id`.
function closedRow(page: Page, id: string) {
  return page.locator('[data-testid="row-closed"][data-closed="' + id + '"]');
}

// The last line dev-prose's or dev-positron's pane was typed, among those that begin `> `.
function lastTyped(pane: string): string | undefined {
  return pane.split("\n").filter((line) => line.startsWith("> ")).at(-1);
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

// Rules 1, 3, 5 and 7: an arrival comes at the end; John's own answer leaves
// its row where it is; the list's head does not move; and his Refresh sorts
// the list anew, without the closed rows.
test("anArrivalComesAtTheEndAnAnswerLeavesItsRowInPlaceAndRefreshSortsTheList", async ({ fresh }) => {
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
  expect(withArrival.at(-1), "the arrival is the list's last row, under NEW").toEqual({ id: asked, closed: false, section: "new" });
  await expect(page.getByTestId("section-new")).toHaveText(L.newRows);
  expect(moved(opened, await boxes(page)), "what was drawn before the arrival").toEqual([]);
  await expect(page.getByTestId("pill")).toHaveCount(0);

  // John answers the menu from its row: the row stays where it is, in the box it had, every control of it off.
  const before = await boxes(page);
  await waitedOut(page, LIST_SETTLE_MS);
  await menu.hover();
  await rowButton(menu, "answer:1").click();
  await expect(closedRow(page, menuId)).toBeVisible({ timeout: WRITE_WAIT_MS });
  expect(moved(before, await boxes(page)), "every box as the answer is on its way").toEqual([]);
  await expect(rowOf(page, menuId), "the answered row is no row of its item's any more").toHaveCount(0);
  expect(await closedRow(page, menuId).locator("button:not(:disabled)").count(), "a closed row has no live control").toBe(0);
  await paneHolds("dev-menu", STRICT_TAKEN);
  // hera has recorded it: the row is closed for good, under hera's reason, where it stood.
  await expect(closedRow(page, menuId)).not.toHaveAttribute("data-pending", "true", { timeout: RECORDED_WAIT_MS });
  await expect(closedRow(page, menuId).getByTestId("row-closed-line")).not.toHaveText("");
  expect(moved(before, await boxes(page)), "every box once the answer is recorded").toEqual([]);

  // The arrival is answered where it stands, at the end, and stays there too.
  const poll = rowOf(page, asked);
  await poll.hover();
  await rowButton(poll, "answer:A").click();
  await expect(closedRow(page, asked)).toBeVisible({ timeout: WRITE_WAIT_MS });
  await typedOnce("dev-prose", typed, KEPT);
  expect(moved(before, await boxes(page)), "every box after the second answer").toEqual([]);

  // His own Refresh: the list is sorted anew, without the closed rows and with nothing under NEW; and its head stands where it stood.
  const tools = Object.fromEntries(Object.entries(await boxes(page)).filter(([name]) => name.startsWith("tool ")));
  await page.getByTestId("stream-refresh").click();
  await expect(page.getByTestId("row-closed")).toHaveCount(0);
  const sorted = await drawn(page);
  expect(sorted.filter((row) => row.section === "new" || row.closed), "nothing closed and nothing under NEW after a Refresh").toEqual([]);
  expect(sorted.map((row) => row.id)).not.toContain(menuId);
  expect(moved(tools, await boxes(page)), "the list's own controls").toEqual([]);
  // dev-menu is left at its own menu, as a fresh fleet has it.
  settleMenu();
});

// Rule 3, for an answer John did not give here: a question answered at the
// terminal stays where it is, closed, under hera's line.
test("aQuestionAnsweredAtTheTerminalStaysWhereItIsClosed", async ({ fresh }) => {
  test.setTimeout(STABLE_TEST_MS);
  await answerMenuInThePane();
  openForm("dev-menu");
  await new Promise((resolve) => setTimeout(resolve, SECOND_WORD_MS));
  const { page } = await ownDevice(fresh, 0);
  const menu = question(page, "dev-menu");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  const id = (await menu.getAttribute("data-item")) ?? "";
  const before = await boxes(page);
  await answerMenuInThePane();
  await expect(closedRow(page, id)).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(rowOf(page, id)).toHaveCount(0);
  await expect(closedRow(page, id).getByTestId("row-closed-line")).toHaveText(/^(?:Answered at the terminal|Question gone)/);
  await expect(closedRow(page, id)).toHaveAttribute("aria-disabled", "true");
  expect(await closedRow(page, id).locator("button:not(:disabled)").count()).toBe(0);
  expect(moved(before, await boxes(page)), "every box once the question was answered at the terminal").toEqual([]);
  // A press where its first answer stood reaches nothing that answers.
  const first = before["row " + id + " #1 button 1"];
  if (first === undefined) throw new Error("the row's first answer was not recorded");
  const at = await page.evaluate(({ x, y }) => {
    const scroller = document.querySelector('[data-testid="stream"]')?.closest(".scroll") ?? null;
    const top = (scroller?.getBoundingClientRect().top ?? 0) - (scroller?.scrollTop ?? 0);
    const under = document.elementFromPoint(x, y + top);
    return under?.closest("button")?.disabled ?? null;
  }, { x: first.x + first.width / 2, y: first.y + first.height / 2 });
  expect(at, "what stands where the answer stood takes no press").not.toBe(false);
  settleMenu();
});

// J90 (C8.21) under rule 3: an answer hera could not deliver is kept as
// John's answer and tried again by hera itself. Its row stays where it is,
// closed, and its line follows the answer's receipt: `Answered 1, not
// delivered yet: {reason}; trying again` while hera tries, and the line the
// answer landed on once it has. The question never comes back as a row to be
// answered again, and nothing moves for either line. The cause staged here is
// hera's own switch, set while the answer is in its hold: the hold falls due
// under it, nothing is typed, and the first try after the switch is lifted
// lands the answer.
test("anAnswerHeraCouldNotDeliverReadsSoOnItsRowUntilItLands", async ({ fresh }) => {
  test.setTimeout(STABLE_TEST_MS);
  await answerMenuInThePane();
  openForm("dev-menu");
  await new Promise((resolve) => setTimeout(resolve, SECOND_WORD_MS));
  const { page } = await ownDevice(fresh, HOLD_S);
  const menu = question(page, "dev-menu");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  const id = (await menu.getAttribute("data-item")) ?? "";
  const before = await boxes(page);
  await waitedOut(page, LIST_SETTLE_MS);
  await menu.hover();
  await rowButton(menu, "answer:1").click();
  await expect(closedRow(page, id)).toBeVisible({ timeout: WRITE_WAIT_MS });
  const line = closedRow(page, id).getByTestId("row-closed-line");
  expect(inbox(["disable"]).status, "agent-inbox disable, inside the answer's hold").toBe(0);
  try {
    await expect(line, "the row reads the receipt of an answer hera keeps").toHaveText(/^Answered 1, not delivered yet: .+; trying again$/, { timeout: KEPT_WAIT_MS });
    expect(paneText("dev-menu"), "nothing was typed while answers were paused").not.toContain(STRICT_TAKEN);
    await expect(rowOf(page, id), "the question is not given back to be answered again").toHaveCount(0);
    expect(await closedRow(page, id).locator("button:not(:disabled)").count(), "the kept answer's row has no live control").toBe(0);
    expect(moved(before, await boxes(page)), "every box while hera tries again").toEqual([]);
  } finally {
    expect(inbox(["enable"]).status, "agent-inbox enable").toBe(0);
  }
  // hera's own next try lands it: the pane is typed the choice, and the row reads the line it landed on, where it stood.
  await expect.poll(() => paneText("dev-menu"), { message: "hera's next try typed the choice", timeout: LANDED_WAIT_MS }).toContain(STRICT_TAKEN);
  await expect(line, "the row follows the receipt to the line the answer landed on").not.toHaveText(/not delivered/, { timeout: LANDED_WAIT_MS });
  await expect(line).not.toHaveText("");
  await expect(rowOf(page, id)).toHaveCount(0);
  expect(moved(before, await boxes(page)), "every box once the answer landed").toEqual([]);
  settleMenu();
});

// J90 (C8.21), when hera's tries end: the question's row stays closed where
// it stood, under `Not delivered: {reason}`; ONE notice arrives at the end,
// which holds no word of the question; its screen reads the question's own
// words and the answer with its option's label from the item it names, over
// its two acts. The development fleet ends dev-menu's answers undelivered at
// once (`dev-fleet set dev-menu undelivered=at_terminal`), and delivers
// again once that is lifted. A device of the test's own, with no hold.
//
// The notice's row, opened; and what its screen reads of the question whose row read `asked`.
async function openNotDelivered(page: Page, id: string, asked: string): Promise<string> {
  const line = closedRow(page, id).getByTestId("row-closed-line");
  await expect(line, "the answered row reads that hera could not deliver").toHaveText(/^Not delivered: /, { timeout: RECORDED_WAIT_MS });
  await expect(rowOf(page, id), "the question is not given back to be answered again").toHaveCount(0);
  const notices = page.locator('[data-testid="row"][data-item^="pipe:not-delivered:"]');
  await expect(notices, "one notice of the answer that was not delivered").toHaveCount(1, { timeout: ROW_WAIT_MS });
  expect((await drawn(page)).at(-1), "the notice is an arrival: the list's last row, under NEW").toEqual({ id: await notices.getAttribute("data-item"), closed: false, section: "new" });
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
  await expect(closedRow(page, id)).toBeVisible({ timeout: WRITE_WAIT_MS });
  return { page, id, asked };
}

test("tryAgainOnTheNoticeOfAnAnswerNotDeliveredDeliversTheSameAnswer", async ({ fresh }, info) => {
  test.setTimeout(STABLE_TEST_MS);
  try {
    const { page, id, asked } = await answeredUndelivered(fresh);
    const notice = await openNotDelivered(page, id, asked);
    expect(paneText("dev-menu"), "nothing was typed").not.toContain(STRICT_TAKEN);
    // The cause is lifted, and Try again has hera deliver the same answer: nothing is held, the screen stays on the notice, and the band says so.
    expect(fleet(["set", "dev-menu", "undelivered=none"]).status).toBe(0);
    await page.getByTestId("bar-redeliver").click();
    await expect(page.getByTestId("stream-line")).toHaveText(L.tryingAgain, { timeout: ACT_WAIT_MS });
    await expect(page.getByTestId("strip-undo"), "an act of the notice is not held").toHaveCount(0);
    await paneHolds("dev-menu", STRICT_TAKEN);
    await expect(page.getByTestId("item"), "the screen stays on the notice").toHaveAttribute("data-item", notice);
    await expect(page.getByTestId("item"), "the notice is closed by its act").toHaveAttribute("data-bar", "resolved", { timeout: RECORDED_WAIT_MS });
    await expect(page.getByTestId("bar-redeliver")).toHaveCount(0);
    // The question never came back as a row to answer.
    if (info.project.name.endsWith("-phone")) await backToTheStream(page);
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
    // Answer differently: the question is open again by his act. The screen stays on the notice and brings no question under his finger.
    await page.getByTestId("bar-reanswer").click();
    await expect(page.getByTestId("stream-line")).toHaveText(L.openAgain, { timeout: ACT_WAIT_MS });
    await expect(page.getByTestId("item"), "the screen stays on the notice").toHaveAttribute("data-item", notice);
    await expect(page.getByTestId("option").first(), "no option of the question comes onto the notice's screen").toBeHidden();
    expect(paneText("dev-menu"), "nothing was typed").not.toContain(STRICT_TAKEN);
    // The question is a live row again: beside the item an arrival at the list's end, the closed row where it stood; in one pane, in the list he comes back to.
    const phone = info.project.name.endsWith("-phone");
    if (phone) await backToTheStream(page);
    const again = rowOf(page, id);
    await expect(again).toBeVisible({ timeout: ROW_WAIT_MS });
    if (!phone) {
      await expect(closedRow(page, id), "the row he answered stays closed where it stood").toHaveCount(1);
      expect((await drawn(page)).at(-1), "the question opened again is the list's last row, under NEW").toEqual({ id, closed: false, section: "new" });
    }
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

// The idle cover (the ruling of 2026-12-01 under J91): "An idle-purged list
// is covered, his tap on the cover only lifts it, and what he then sees is a
// fresh open, sorted, with text. His first tap after a purge must never land
// on a row." The page's own clock is moved on ten idle minutes and set back
// to the time it is, so that hera goes on taking its signatures: the list's
// place then holds the cover and no row; a press aimed at the point where an
// option of dev-menu's row stood lands on the cover, answers nothing and
// opens nothing; and the list is drawn anew, with nothing closed and nothing
// under NEW.
test("anIdlePurgedListIsCoveredAndHisFirstPressOnlyShowsItAnew", async ({ fresh }, info) => {
  test.setTimeout(STABLE_TEST_MS);
  await fresh.clock.install();
  await answerMenuInThePane();
  openForm("dev-menu");
  try {
    await new Promise((resolve) => setTimeout(resolve, SECOND_WORD_MS));
    const { page, seen } = await ownDevice(fresh, 0);
    const menu = question(page, "dev-menu"), cover = page.getByTestId("stream-cover");
    await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
    const id = (await menu.getAttribute("data-item")) ?? "";
    await expect(cover, "a list that is in use has no cover").toHaveCount(0);
    const at = await rowButton(menu, "answer:1").boundingBox();
    if (at === null) throw new Error("the option has no box");
    const point = { x: at.x + at.width / 2, y: at.y + at.height / 2 };
    // Ten idle minutes by the page's clock, and the clock set back to the time it is.
    await page.clock.fastForward(10 * 60_000 + 5_000);
    await page.clock.setSystemTime(new Date());
    await expect(cover).toBeVisible({ timeout: ACT_WAIT_MS });
    await expect(cover).toHaveText(L.listIdle);
    await expect(page.locator('[data-testid="row"], [data-testid="row-closed"]'), "no row stands under the cover").toHaveCount(0);
    const under = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest("[data-testid]")?.getAttribute("data-testid") ?? null, point);
    expect(under, "what stands where the option stood").toBe("stream-cover");
    // His first press, aimed at that option: it shows the list, and does nothing else.
    if (info.project.name.endsWith("-phone")) await page.touchscreen.tap(point.x, point.y);
    else await page.mouse.click(point.x, point.y);
    await expect(cover, "the press lifted the cover").toHaveCount(0);
    await expect(rowOf(page, id), "the list is drawn anew, dev-menu's question in it").toBeVisible({ timeout: ROW_WAIT_MS });
    expect((await drawn(page)).filter((row) => row.closed || row.section === "new"), "a fresh open: nothing closed, nothing under NEW").toEqual([]);
    await expect(page.getByTestId("item"), "the press opened no item").toHaveCount(0);
    await page.waitForTimeout(1_000);
    expect(seen.bodies("POST", "/answer"), "the press answered nothing").toEqual([]);
    expect(paneText("dev-menu"), "nothing reached the pane").not.toContain(STRICT_TAKEN);
    // The list takes his next press as any list does.
    await waitedOut(page, LIST_SETTLE_MS);
    await rowOf(page, id).hover();
    await rowButton(rowOf(page, id), "answer:1").click();
    await paneHolds("dev-menu", STRICT_TAKEN);
  } finally {
    settleMenu();
  }
});

// The ruling on the pass under J91 (2026-12-01): "after his own answer the
// item page stays as it is, inert, with the receipt, and goes on only at his
// own Next." dev-menu's question is answered from its own screen, under a
// hold: every part of the screen, every block of it and every control stands
// where it stood at the press, of the size it had, while hera holds the
// answer, once it is recorded, and after the strip has gone; the options he
// pressed among are kept in their place, unseen, and take no press; the
// screen is the same item's throughout; and only his Next, in the foot
// band, goes on.
test("anAnswerOnTheItemsScreenMovesNothingAndOnlyNextGoesOn", async ({ fresh }) => {
  test.setTimeout(STABLE_TEST_MS);
  await answerMenuInThePane();
  openForm("dev-menu");
  await new Promise((resolve) => setTimeout(resolve, SECOND_WORD_MS));
  const { page } = await ownDevice(fresh, HOLD_S);
  const id = await open(page, question(page, "dev-menu"));
  const item = page.getByTestId("item"), chosen = item.locator('[data-testid="option"][data-key="1"]'), next = page.getByTestId("band-next");
  const strip = page.getByTestId("strip"), line = page.getByTestId("strip-line");
  const every = async (): Promise<Record<string, Box>> => ({ ...await page.evaluate(itemInPage), ...await page.evaluate(frameInPage) });
  await expect(chosen).toBeEnabled({ timeout: WRITE_WAIT_MS });
  await expect(next, "a question that takes an answer offers no Next").toHaveCount(0);
  const before = await every();
  const at = await chosen.boundingBox();
  if (at === null) throw new Error("the option has no box");
  const point = { x: at.x + at.width / 2, y: at.y + at.height / 2 };
  expect(Object.keys(before).filter((name) => name.startsWith("control ")).length, "the controls recorded").toBeGreaterThan(2);
  try {
    await chosen.click();
    await expect(page.getByTestId("strip-undo")).toBeVisible({ timeout: WRITE_WAIT_MS });
    expect(moved(before, await every()), "every box while hera holds the answer").toEqual([]);
    await expect(item).toHaveAttribute("data-item", id);
    await expect(item.getByTestId("option").first(), "no option is shown on the answered item").toBeHidden();
    await expect(next).toBeVisible();
    expect(await within(next, page.getByTestId("foot-band")), "Next stands inside the foot band").toBe(true);
    // A second press where the option stood, the second of a double tap, reaches nothing that answers.
    const under = await page.evaluate(({ x, y }) => {
      const el = document.elementFromPoint(x, y);
      return el === null ? "nothing" : el.closest("button") === null ? "no button" : el.closest("[inert]") !== null ? "inert" : "a live button";
    }, point);
    expect(["nothing", "no button", "inert"], "what stands where the option stood: " + under).toContain(under);
    await page.mouse.click(point.x, point.y);
    await expect(line).toHaveText("\u2713 Recorded", { timeout: HOLD_S * 1000 + RECORDED_WAIT_MS });
    expect(moved(before, await every()), "every box once the answer is recorded").toEqual([]);
    await expect(strip, "the strip empties").toBeEmpty({ timeout: STRIP_GONE_MS });
    expect(moved(before, await every()), "every box after the strip has gone").toEqual([]);
    await expect(item, "the screen is the answered item's still").toHaveAttribute("data-item", id);
    await expect(item.getByTestId("bar-line")).not.toHaveText("");
    expect(paneText("dev-menu"), "one answer reached the pane").toContain(STRICT_TAKEN);
    // His Next goes on.
    await next.click();
    await expect(item).not.toHaveAttribute("data-item", id);
  } finally {
    settleMenu();
  }
});

// Rule 4: a question that changed, by an answer at the terminal to the step
// before it, is closed where it stands, and the new version is a row of its
// own at the end.
test("aQuestionThatChangedIsClosedInPlaceAndItsNewVersionComesAtTheEnd", async ({ fresh }) => {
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
    const before = await boxes(page);
    // The form's first question is answered in its pane: the item is at its second step, under the same id.
    paneKeys("dev-menu", ["Enter"]);
    scan();
    await expect(closedRow(page, id)).toBeVisible({ timeout: ROW_WAIT_MS });
    await expect(closedRow(page, id).getByTestId("row-closed-line")).toHaveText(L.rowChanged);
    await expect(closedRow(page, id).getByTestId("row-line"), "the closed row keeps the words John read").toHaveText(firstStep ?? "");
    await expect(rowOf(page, id)).toBeVisible({ timeout: ROW_WAIT_MS });
    const now = await drawn(page);
    expect(now.filter((row) => row.id === id).map((row) => [row.closed, row.section])).toEqual([[true, "questions"], [false, "new"]]);
    expect(now.at(-1)?.id, "the new version is the list's last row").toBe(id);
    await expect(rowOf(page, id).getByTestId("row-line")).not.toHaveText(firstStep ?? "");
    expect(moved(before, await boxes(page)), "every box once the question changed").toEqual([]);
  } finally {
    settleMenu();
  }
});

// Rule 2: a Positron row is drawn once, whole. While its text is on its way
// no row of it is drawn; once the text is in hand the row comes at the end,
// with its title and its options; and no row moved for it.
test("aPositronRowComesWholeAtTheEndAndNoRowGrows", async ({ fresh }) => {
  test.setTimeout(STABLE_TEST_MS);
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
  expect(now.filter((one) => one.id === id), "one row of the item, and that one whole").toEqual([{ id, closed: false, section: "new" }]);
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
  expect(moved(before, await boxes(page)), "every box after the answer").toEqual([]);
});

// J95 (the owner's ruling of 2026-12-01): a line that comes for a moment and
// goes again is drawn in the foot band, a room at the screen's foot that is
// there always, and nothing above it moves when the line comes, changes or
// goes. On the list, with a hold of five seconds: the band stands, empty.
// Copy id from the question's menu: the notice reads `Copied` inside the
// band, and goes by itself. An answer from the question's row: the strip
// stands inside the band with its Undo and the bar of its hold; the Undo
// takes the answer back, and the strip's words change and go. At each step
// every box of the frame and of the list is where it was, the band's own
// among them, and the list is scrolled as far as it was.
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
      expect(onItem["band 0"], "the band stands on the item's screen where it stands on the list").toEqual(stood["band 0"]);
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
      await waitedOut(page, LIST_SETTLE_MS);
      // The list is drawn anew at the return, and is held from here as it now stands; the band is where it was.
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
    await expect(closedRow(page, id)).toHaveAttribute("data-pending", "true");
    expect(await within(strip, band), "the strip lies inside the band, with its Undo and the bar of its hold").toBe(true);
    expect(await within(strip.getByTestId("strip-undo"), band), "the Undo lies inside the band").toBe(true);
    expect(moved(stood, await everyBox(page)), "every box while the strip offers its Undo").toEqual([]);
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
      expect(moved(stood, await everyBox(page)), "every box while a notice waits behind the Undo").toEqual([]);
    }
    // Undo: the answer is taken back, the row is live again where it stood, and the strip's words change and go.
    await strip.getByTestId("strip-undo").click();
    await expect(rowOf(page, id)).toBeVisible({ timeout: WRITE_WAIT_MS });
    // The notice that waited is shown once the Undo has gone, inside the band, and goes by itself.
    if (waits) {
      await expect(notice).toHaveText(L.copied, { timeout: ACT_WAIT_MS });
      expect(await within(notice, band), "the notice that waited lies inside the band").toBe(true);
      await expect(notice, "the notice that waited goes by itself").toHaveText("", { timeout: NOTICE_GONE_MS });
    }
    expect(moved(stood, await everyBox(page)), "every box once the answer is undone").toEqual([]);
    await expect(strip, "the strip empties").toBeEmpty({ timeout: STRIP_GONE_MS });
    expect(moved(stood, await everyBox(page)), "every box once the strip is empty").toEqual([]);
    expect(seen.responses("POST", "/v1/items/" + id + "/answer").map((answer) => answer.status), "the one answer, which was undone").toEqual([202]);
    expect(paneText("dev-menu"), "nothing reached the pane").not.toContain(STRICT_TAKEN);
  } finally {
    settleMenu();
  }
});
