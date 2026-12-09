// A task list's whole review in a browser (CC-176; John's choice of
// 2026-12-08, "One Confirm"): the ONE item that hera makes of pi-goal-x's
// paged review where she can tell it beforehand, on the fleet's Pi session
// that is stopped in that review, dev-goal (`dev-fleet goal-tasks`;
// support/goalReview.ts). One Confirm of his has her turn every page at the
// terminal, each checked against what the item showed.
//
// THE SPEC NEEDS THE GATEWAY'S SIDE (CC-176's five commits, to 4fb9fc23): on
// a gateway without them `dev-fleet goal-tasks` is no command, and each case
// fails at its first line.
//
// What it holds, in each engine:
// - The item: a risky poll's row, `Task list confirmation`, with its two
//   answers in the danger's outline; on its own screen the review in one
//   block that WRAPS inside its box, each line under its own indent, with
//   nothing of it dropped and nothing to drag sideways, at the project's
//   window and at a phone's smallest, 375 by 667; and the answers pinned
//   over what scrolls, each in the window and under its own middle. So for
//   a review of three pages, of eighteen, and of 240 lines with lines of 80
//   characters and more (a stand-in).
// - Confirm of three pages: `Answered Confirm task list` under its hold,
//   then `Recorded`; the pane says that the list is set; Read names the
//   answer by its label.
// - Confirm of eighteen pages that the pane draws slowly, some twenty
//   seconds: the strip says hera's `Confirming: page N of 18`, each word in
//   the place of the one before, with no empty strip between the hold and
//   `Recorded`, and no row of the list moves or reads otherwise meanwhile;
//   on a second device whose screen shows the item, the line over its head
//   says the same, the answers stand where they stood and take no press,
//   the Next beside that line stands at one place whatever the line reads,
//   and the review he may be reading is scrolled by nothing.
// - Keep current tasks: one answer, and the pane says that the list stays.
// - A walk that stops (`--differs-at 3`): hera's line of it, `Stopped at
//   page 3 of 18: nothing was confirmed. ...`, in the strip in the danger's
//   tone, whole, with no control, from the moment she stops until he acts,
//   through the seconds in which no row of that review stands; page 3's own
//   item then comes to the list's end and moves no row, is drawn as a
//   page's item always was, nothing of it marked as a review's, and its
//   Next page brings page 4's. The second device's screen of the closed
//   review says her line and not `Superseded`, and so does Read.
// - A review that ended at its terminal under her walk (a stand-in, since
//   no command of the fleet ends one so): her line of that, the same way.
//
// Each case ends the session, whatever became of it, and first keeps a
// review that still stands in the pane, at its terminal, by Escape, as John
// would there: a session ended over an open review leaves its item for hera
// to let go in her own time, a row that the cases after it would meet.
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { expect, pairIn, test } from "./fixtures";
import { openHistory, toTheStream } from "./support/appPage";
import { readEnv } from "./support/env";
import { paneKeys, paneText } from "./support/fleet";
import { uniqueName } from "./support/gateway";
import {
  ASK, CONFIRM, endGoalTasks, endsAtTheTerminal, finishedAt, GOAL, goalTasks, KEEP, longReview, measureBlock, NEXT_PAGE, pagesSaid, PANE_KEPT, PANE_SET, RECORDED, reviewLines,
  rowsChanged, sentence, stoppedAt, stripSaid, turning, watchWalk,
} from "./support/goalReview";
import type { BlockRead, WalkFrame } from "./support/goalReview";
import { LIST_SETTLE_MS, open, openStream, option, RECORDED_WAIT_MS, SETTLE_MS, waitedOut } from "./support/page";

// What stands in the pane while the review is open: its line of the keys' first words (the gateway's devfleet/panes.py, TASKS_HINT).
const PANE_DIALOG = "Enter to select";
// The strip's line of each answer in its hold.
const ANSWERED = "Answered " + CONFIRM + " \u00B7 " + GOAL, ANSWERED_KEEP = "Answered " + KEEP + " \u00B7 " + GOAL, ANSWERED_NEXT = "Answered " + NEXT_PAGE + " \u00B7 " + GOAL;
// hera's receipt of a page's own Next page: she saw the page's dialog gone, and says no more (the gateway's vocab.py, `dialog_closed`).
const PAGE_TURNED = "Sent: the dialog closed";
// How long hera is given to read the review off the session's record and its pane, and to let go of a row.
const GOAL_WAIT_MS = 60_000;
// How long she is given to answer in the pane after the device's hold, a look before each key, and to read what came of it.
const RECEIPT_WAIT_MS = 5_000 + GOAL_WAIT_MS + RECORDED_WAIT_MS;
// How long her walk of the long review that the pane draws slowly may take, the hold before it and what follows it with it: seventeen pages 0.8 s late each.
const WALK_WAIT_MS = 120_000;
// A case: the pairing, the review read, the walk and what follows.
const GOAL_TEST_MS = 360_000;
// For how long a watch reads on after what was awaited has come.
const AFTER_MS = 3_000;
// A phone's smallest window that the page is held to.
const SMALL = { width: 375, height: 667 };
// The lines of the stand-in's review, as long as hera serves one, and the pages she would say it has.
const LONG = reviewLines(240), LONG_PAGES = 59;

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

// The rows of the list that are dev-goal's items; with `but`, those of them that are not that item's.
function goalRows(page: Page, but?: string): Locator {
  return page.locator('[data-testid="row"][data-item]' + (but === undefined ? "" : ':not([data-item="' + but + '"])'))
    .filter({ has: page.getByTestId("row-title").and(page.getByText(GOAL, { exact: true })) });
}

// A device of the test's own, paired in `fresh`, at the stream, live, whose list holds no row of dev-goal's.
async function atTheStream(fresh: BrowserContext): Promise<Page> {
  const { page } = await pairIn(fresh, uniqueName("goal"));
  await openStream(page);
  await expect(goalRows(page), "no review of dev-goal's stands from before").toHaveCount(0, { timeout: GOAL_WAIT_MS });
  return page;
}

// The review's row, once hera has read it: ONE row, a risky poll's under its `!`, whose line is the dialog's title and whose buttons are the
// review's two answers, each in the danger's outline.
async function reviewRow(page: Page): Promise<Locator> {
  const row = goalRows(page);
  await expect(row, "hera reads the review, and it is one row").toHaveCount(1, { timeout: GOAL_WAIT_MS });
  await expect(row.getByTestId("row-line")).toHaveText(ASK);
  await expect(row.getByTestId("row-bang")).toHaveCount(1);
  const buttons = row.getByTestId("row-options").getByRole("button");
  await expect(buttons).toHaveText([CONFIRM, KEEP]);
  expect(await buttons.evaluateAll((all) => all.map((one) => [one.className, one.getAttribute("data-action")])), "the row's answers, each of the danger's outline")
    .toEqual([["btn btn--danger", "answer:1"], ["btn btn--danger", "answer:2"]]);
  return row;
}

// The review's own screen, opened from its row: the dialog's title as its question; its context the review in a block that hangs, marked as a
// review's, with hera's sentence of its `pages` pages under it; and its two answers, each enabled, in the danger's outline. The item's id.
async function reviewScreen(page: Page, row: Locator, pages: number): Promise<string> {
  const id = await open(page, row);
  await expect(page.getByTestId("panel-question")).toHaveText(ASK);
  const context = page.getByTestId("item-context");
  await expect(context).toHaveAttribute("data-format", "markdown");
  await expect(context).toHaveAttribute("data-review", "true");
  await expect(context.locator("pre")).toHaveAttribute("data-hang", "true");
  await expect(context.locator("p").last()).toHaveText(sentence(pages));
  const answers = page.getByTestId("option");
  await expect(answers.locator(".item-option-label")).toHaveText([CONFIRM, KEEP]);
  // An answer takes no press for the settle time of a screen that has just come; then each can be pressed.
  await expect.poll(() => answers.evaluateAll((all) => all.map((one) => [one.classList.contains("btn--danger"), one.getAttribute("data-key"), (one as HTMLButtonElement).disabled])),
    "the two answers, each of the danger's outline and his to press").toEqual([[true, "1", false], [true, "2", false]]);
  return id;
}

// What was measured, noted with the test and in the run's own output.
function measured(what: string): void {
  test.info().annotations.push({ type: "measured", description: what });
  console.log("measured [" + test.info().project.name + "] " + what);
}

// The block `read` wraps inside its box and hangs: it is drawn a line an element and treats its white space as a block that wraps; neither it,
// nor the item's scroller, nor the page is wider than its box or scrolled sideways; its text is `lines`, character for character; and every
// line's rest begins where its indent ends, as many characters in as the line has spaces before it, is drawn in lines none of which begins
// before that or ends past the box, and is as tall as the lines it is drawn in. How many of its lines are drawn in more than one is given back.
function wrapsAndHangs(read: BlockRead, lines: readonly string[], what: string): number {
  expect([read.hung, read.whiteSpace], what + ": the block hangs and wraps").toEqual([true, "pre-wrap"]);
  expect([read.pageWider, read.scrollerWider, read.scrollWidth <= read.clientWidth, read.sideways], what + ": nothing is wider than its box, and nothing is scrolled sideways")
    .toEqual([false, false, true, [0, 0, 0, 0, 0]]);
  expect(read.text, what + ": the block's text is the review, with nothing dropped").toBe(lines.join("\n"));
  expect(read.lines.length, what + ": a line an element").toBe(lines.length);
  const faults: string[] = [];
  read.lines.forEach((line, at) => {
    const text = lines[at] ?? "", indent = /^[ \t]*/.exec(text)?.[0].length ?? 0;
    const said = "line " + String(at + 1) + " (" + JSON.stringify(text.slice(0, 24)) + ")";
    if (line.indent !== indent) faults.push(said + ": its indent is " + String(line.indent) + " characters, not " + String(indent));
    if (Math.abs(line.indentEnds - indent * read.ch) > 1) faults.push(said + ": its indent ends at " + String(line.indentEnds) + ", not at " + String(indent * read.ch));
    if (Math.abs(line.restBegins - line.indentEnds) > 0.6) faults.push(said + ": its rest begins at " + String(line.restBegins) + ", its indent ends at " + String(line.indentEnds));
    if (line.least < line.restBegins - 0.6) faults.push(said + ": a part of it begins at " + String(line.least) + ", before its indent's end at " + String(line.restBegins));
    // A blank at the end of a drawn line hangs past the box's edge, unseen, and is in the line's reading: so one character more is no fault.
    if (line.greatest > read.inner + read.ch + 0.6) faults.push(said + ": it reaches " + String(line.greatest) + ", past the box's " + String(read.inner));
    if (Math.abs(line.height - line.drawn * read.lineHeight) > 1.5) faults.push(said + ": it is " + String(line.height) + " tall in " + String(line.drawn) + " lines of " + String(read.lineHeight));
    // What fits in the box in one line is drawn in one; what does not, in more. A line within a character of the box's width may be either.
    if ((text.length * read.ch <= read.inner) !== (line.drawn === 1) && Math.abs(text.length * read.ch - read.inner) > read.ch)
      faults.push(said + ": " + String(text.length) + " characters of " + String(read.ch) + " in a box of " + String(read.inner) + " are drawn in " + String(line.drawn) + " lines");
  });
  expect(faults, what + ": each line under its own indent, inside the box").toEqual([]);
  return read.lines.filter((line) => line.drawn > 1).length;
}

// What stands of each answer of the item's panel: its key, its box, whether it takes a press, whether it stands whole inside the window, and
// whether it is the control under its own middle; with whether the panel is pinned over what scrolls or flows in it, the panel's box, and the
// height of what scrolls under it.
interface Pinned { flows: boolean; panel: number[]; scrolls: number; answers: { key: string; top: number; left: number; width: number; height: number; takes: boolean; inWindow: boolean; under: boolean }[] }

function pinned(page: Page): Promise<Pinned> {
  return page.evaluate(() => {
    const item = document.querySelector('[data-testid="item"]'), panel = item?.querySelector('[data-testid="panel"]') ?? null, scroller = item?.querySelector(".item-scroll") ?? null;
    const box = panel?.getBoundingClientRect();
    return { flows: item?.getAttribute("data-flow") === "true", panel: box === undefined ? [] : [Math.round(box.left), Math.round(box.top), Math.round(box.width), Math.round(box.height)],
      scrolls: scroller?.clientHeight ?? 0,
      answers: [...(item?.querySelectorAll('[data-testid="panel"] [data-testid="option"]') ?? [])].map((one) => {
        const at = one.getBoundingClientRect(), hit = document.elementFromPoint(at.left + at.width / 2, at.top + at.height / 2);
        return { key: one.getAttribute("data-key") ?? "", top: Math.round(at.top), left: Math.round(at.left), width: Math.round(at.width), height: Math.round(at.height),
          takes: one instanceof HTMLButtonElement && !one.disabled, inWindow: at.top >= 0 && at.left >= 0 && at.bottom <= window.innerHeight && at.right <= window.innerWidth,
          under: hit !== null && one.contains(hit) };
      }) };
  });
}

// The answers of the item in front stand where the page's rules put a risky item's (J124): pinned over what scrolls, each whole in the window,
// the control under its own middle and his to press; and they stand so with the review scrolled to its end. What was measured is noted as `what`.
async function answersStandPinned(page: Page, what: string): Promise<void> {
  const before = await pinned(page);
  expect(before.flows, what + ": the panel is pinned over what scrolls").toBe(false);
  expect(before.answers.map((one) => [one.key, one.takes, one.inWindow, one.under]), what + ": each answer whole in the window, under its own middle, his to press")
    .toEqual([["1", true, true, true], ["2", true, true, true]]);
  await page.locator('[data-testid="item"] .item-scroll').evaluate((one) => { one.scrollTop = one.scrollHeight; });
  const after = await pinned(page);
  expect(after.answers, what + ": the answers stand where they stood with the review scrolled to its end").toEqual(before.answers);
  await page.locator('[data-testid="item"] .item-scroll').evaluate((one) => { one.scrollTop = 0; });
  const size = page.viewportSize();
  measured(what + ", window " + String(size?.width) + "x" + String(size?.height) + ": panel pinned at top " + String(before.panel[1]) + ", " + String(before.panel[3]) + " high; answers at "
    + before.answers.map((one) => String(one.top) + " (" + String(one.height) + " high)").join(" and ") + "; " + String(before.scrolls) + " px of the review scroll under it");
}

// Read's row of the item `id`, which has left the Inbox.
async function readRow(page: Page, id: string): Promise<Locator> {
  await toTheStream(page);
  await openHistory(page);
  const row = page.locator('[data-testid="history-row"][data-item="' + id + '"]');
  await expect(row, "the review's row of Read").toBeVisible({ timeout: GOAL_WAIT_MS });
  await expect(row.getByTestId("history-row-title")).toHaveText(GOAL);
  return row;
}

// The session ended, whatever became of the test. Where the review still stands in the pane it is kept at its terminal first, by Escape, and
// its rows given their time to leave `page`'s list.
async function ended(page: Page): Promise<void> {
  try {
    let pane = "";
    try {
      pane = paneText(GOAL);
    } catch {
      // The session is not there: nothing stands in its pane.
    }
    if (pane.includes(PANE_DIALOG)) {
      paneKeys(GOAL, ["Escape"]);
      await expect.poll(() => paneText(GOAL), "the pane takes Escape").toContain(PANE_KEPT);
      await toTheStream(page);
      await expect(goalRows(page), "the row of a review kept at its terminal goes").toHaveCount(0, { timeout: GOAL_WAIT_MS });
    }
  } finally {
    endGoalTasks();
  }
}

// The frames of `frames` in which the strip's line is `line`.
const saying = (frames: readonly WalkFrame[], line: string): WalkFrame[] => frames.filter((frame) => frame.strip.line === line);

test("aReviewOfThreePagesIsOneItemWhoseBlockWrapsAndOneConfirmRecordsIt", async ({ fresh }) => {
  test.setTimeout(GOAL_TEST_MS);
  const page = await atTheStream(fresh);
  try {
    expect(goalTasks(), "the review's pages").toBe(3);
    const id = await reviewScreen(page, await reviewRow(page), 3);
    // The block, as the fleet's own review is: its lines as the block's text has them, each under its own indent.
    const read = await measureBlock(page);
    wrapsAndHangs(read, read.text.split("\n"), "the review of three pages");
    expect(read.text.split("\n").some((line) => line.startsWith("  - ")), "a subtask stands two spaces under its task").toBe(true);
    await answersStandPinned(page, "three pages");
    // One Confirm: under its hold, then hera turns the three pages and says what came of it.
    expect(paneText(GOAL), "the pane's review stands until he answers").toContain(PANE_DIALOG);
    const strip = page.getByTestId("strip"), line = page.getByTestId("strip-line");
    await option(page, "1").click();
    await expect(line).toHaveText(ANSWERED);
    await expect(page.getByTestId("strip-undo")).toBeVisible();
    await expect(line).toHaveText(RECORDED, { timeout: RECEIPT_WAIT_MS });
    await expect(strip).toHaveAttribute("data-tone", "success");
    await expect.poll(() => paneText(GOAL), "the pane says that the list is set").toContain(PANE_SET);
    expect(paneText(GOAL), "the review is gone from the pane").not.toContain(PANE_DIALOG);
    await expect(goalRows(page), "ONE item: no page of the review is an item of its own").toHaveCount(0);
    // Read names what he answered by its label, with hera's time after it.
    const row = await readRow(page, id);
    expect((await row.getByTestId("history-reason").textContent()) ?? "").toMatch(new RegExp("^Answered: " + CONFIRM + " \u00B7 " + String.raw`\d+ s$`));
  } finally {
    await ended(page);
  }
});

test("keepCurrentTasksIsOneAnswerAndTheListStays", async ({ fresh }) => {
  test.setTimeout(GOAL_TEST_MS);
  const page = await atTheStream(fresh);
  try {
    goalTasks();
    const id = await reviewScreen(page, await reviewRow(page), 3);
    const strip = page.getByTestId("strip"), line = page.getByTestId("strip-line");
    await option(page, "2").click();
    await expect(line).toHaveText(ANSWERED_KEEP);
    await expect(line).toHaveText(RECORDED, { timeout: RECEIPT_WAIT_MS });
    await expect(strip).toHaveAttribute("data-tone", "success");
    await expect.poll(() => paneText(GOAL), "the pane says that the list stays").toContain(PANE_KEPT);
    expect(paneText(GOAL), "nothing was set").not.toContain(PANE_SET);
    const row = await readRow(page, id);
    expect((await row.getByTestId("history-reason").textContent()) ?? "").toMatch(new RegExp("^Answered: " + KEEP + " \u00B7 " + String.raw`\d+ s$`));
  } finally {
    await ended(page);
  }
});

// A review as long as hera serves one, on a stand-in, since the fleet's longest has no line over 64 characters: 240 lines, tasks of 110
// characters and more, subtasks two and four spaces under them, a blank line, and one word of 120 characters. At the project's own window and
// at a phone's smallest. No answer of a stand-in is pressed.
test("aReviewOfTwoHundredAndFortyLongLinesWrapsUnderEachLinesIndentWithItsAnswersInReach", async ({ fresh }) => {
  test.setTimeout(GOAL_TEST_MS);
  await longReview(fresh, LONG, LONG_PAGES);
  const page = await atTheStream(fresh);
  try {
    goalTasks(["--long"]);
    await reviewScreen(page, await reviewRow(page), LONG_PAGES);
    expect([LONG.length, LONG.filter((line) => line.length >= 80).length > 200, LONG.some((line) => line.startsWith("    - ")), LONG.includes("")],
      "the stand-in's review: 240 lines, most of 80 characters and more, a subtask of a subtask, a blank line").toEqual([240, true, true, true]);
    const own = page.viewportSize();
    for (const size of [own, SMALL]) {
      if (size === null) throw new Error("the page has no window");
      await page.setViewportSize(size);
      const what = "240 lines at " + String(size.width) + "x" + String(size.height);
      await expect.poll(async () => (await measureBlock(page)).window, what + ": the window is that size").toEqual([size.width, size.height]);
      const read = await measureBlock(page);
      const wrapped = wrapsAndHangs(read, LONG, what);
      // A window of a phone's width wraps every long line; the widest desktop's column still wraps the lines past its measure.
      expect(wrapped, what + ": its long lines are carried on, and none is cut").toBeGreaterThan(size.width < 700 ? 200 : 0);
      measured(what + ": the block " + String(read.clientWidth) + " px inside holds " + String(read.scrollWidth) + " px, " + String(Math.floor(read.inner / read.ch)) + " characters a line; "
        + String(wrapped) + " of 240 lines wrap; the page and the screen are no wider than the window");
      await answersStandPinned(page, "240 lines");
    }
    if (own !== null) await page.setViewportSize(own);
  } finally {
    await ended(page);
  }
});

// Eighteen pages that the pane draws 0.8 s late each. He confirms from the list, where he stays; a second device has the review's own screen
// in front, scrolled into the review.
test("oneConfirmOfEighteenPagesSaysEachPageInTheSamePlaceAndMovesNothing", async ({ fresh, page: second }) => {
  test.setTimeout(GOAL_TEST_MS);
  const page = await atTheStream(fresh);
  await openStream(second);
  try {
    expect(goalTasks(["--long", "--slow"]), "the review's pages").toBe(18);
    const row = await reviewRow(page);
    const id = (await row.getAttribute("data-item")) ?? "";
    // The second device: the review's own screen, its block wrapped, scrolled into the review, the mouse over what he reads.
    expect(await reviewScreen(second, goalRows(second), 18)).toBe(id);
    const read = await measureBlock(second);
    wrapsAndHangs(read, read.text.split("\n"), "the review of eighteen pages");
    expect(read.text.split("\n").length, "the whole review is in the one block").toBeGreaterThan(30);
    await answersStandPinned(second, "eighteen pages");
    const scrolled = await second.locator('[data-testid="item"] .item-scroll').evaluate((one) => {
      one.scrollTop = Math.min(150, one.scrollHeight - one.clientHeight);
      return Math.round(one.scrollTop * 10) / 10;
    });
    const reading = await second.getByTestId("item-context").boundingBox();
    if (reading !== null) await second.mouse.move(reading.x + reading.width / 2, Math.max(reading.y, 0) + 20);
    // The first: at the list. The row's own controls take a press once the list has settled.
    await waitedOut(page, LIST_SETTLE_MS);
    const seenSecond = await watchWalk(second), seen = await watchWalk(page);
    await row.locator('[data-testid="row-action"][data-action="answer:1"]').click();
    await expect(page.getByTestId("strip-line")).toHaveText(RECORDED, { timeout: WALK_WAIT_MS });
    await expect.poll(() => paneText(GOAL), "the pane says that the list is set").toContain(PANE_SET);
    await page.waitForTimeout(AFTER_MS);
    const frames = await seen(), framesSecond = await seenSecond();

    // The strip, on the device that answered: his answer under its hold, then each page hera is at, then what came of it; and never empty between.
    const said = stripSaid(frames), pages = pagesSaid(said);
    expect([said[0], said[1], said.at(-2), said.at(-1)], "the strip, from his press to the outcome's going: " + JSON.stringify(said)).toEqual([null, ANSWERED, RECORDED, null]);
    expect(said.slice(2, -2), "between them, nothing but her word of each page, in their order").toEqual(pages.map((at) => turning(at, 18)));
    expect([pages[0], pages.at(-1), pages.every((at, index) => index === 0 || at > (pages[index - 1] ?? 0)), pages.length >= 12],
      "the pages she said, from the second to the last, each after the one before: " + JSON.stringify(pages)).toEqual([2, 18, true, true]);
    // Each word in the place of the one before: the strip's box, and the line's box in it, are one from the hold's end to the outcome's going.
    const walking = frames.filter((frame) => frame.strip.line !== null && !frame.strip.undo);
    expect([...new Set(walking.map((frame) => JSON.stringify([frame.strip.box, frame.strip.lineBox])))], "the strip's box and its line's, through the walk").toHaveLength(1);
    // And the line is where it stood beside its Undo: the strip begins at the same corner, and the line at the same in it, as tall as it was.
    const held = frames.find((frame) => frame.strip.undo), after = walking[0];
    expect([held?.strip.box.slice(0, 2), held?.strip.lineBox?.slice(0, 2), held?.strip.lineBox?.[3]], "and the line is where it stood beside its Undo")
      .toEqual([after?.strip.box.slice(0, 2), after?.strip.lineBox?.slice(0, 2), after?.strip.lineBox?.[3]]);
    expect([...new Set(walking.map((frame) => [frame.strip.line === RECORDED, frame.strip.tone, frame.strip.open].join(" ")))].sort(), "her words in no tone, the outcome a success, no control")
      .toEqual(["false neutral false", "true success false"]);
    // Nothing else moves: no row of the list but the review's own, which left at his press; and the Inbox is counted once, at that press.
    expect(rowsChanged(frames, [id]), "no row moved or read otherwise while she walked").toEqual([]);
    expect([...new Set(frames.map((frame) => frame.title))].length, "the page's title changed once, at his press").toBe(2);
    measured("the walk on the device that answered: " + String(pages.length) + " of 17 pages said in " + String((saying(frames, RECORDED)[0]?.t ?? 0) - (saying(frames, turning(pages[0] ?? 2, 18))[0]?.t ?? 0))
      + " ms, the line at " + JSON.stringify(after?.strip.lineBox) + " in the strip at " + JSON.stringify(after?.strip.box) + " throughout");

    // The second device, whose screen shows the item: the bar he saw is kept, and the line over its head says hera's words, each in the place of the one before.
    const over = framesSecond.filter((frame) => frame.item?.was != null);
    const lines: string[] = [];
    for (const frame of over) if (lines.at(-1) !== frame.item?.was) lines.push(frame.item?.was ?? "");
    const pagesSecond = pagesSaid(lines);
    expect([pagesSecond.at(-1), pagesSecond.every((at, index) => index === 0 || at > (pagesSecond[index - 1] ?? 0)), pagesSecond.length >= 12], "the pages its line said: " + JSON.stringify(lines))
      .toEqual([18, true, true]);
    expect(lines.at(-1) ?? "", "and what it says at the end").toMatch(new RegExp("^Answered: " + CONFIRM + " \u00B7 " + String.raw`\d+ s$`));
    expect([...new Set(over.map((frame) => JSON.stringify([frame.item?.wasBox?.slice(0, 2), frame.item?.wasBox?.[3]])))], "that line begins at one place and is one line tall, throughout").toHaveLength(1);
    // The item's screen stands: the same item, its answers where they stood and taking no press once it was answered, the review where he had it.
    expect([...new Set(framesSecond.map((frame) => frame.item?.id))], "the screen shows the review throughout").toEqual([id]);
    expect([...new Set(framesSecond.map((frame) => JSON.stringify(frame.item?.answers.map((one) => [one[0], ...one.slice(2)]))))], "its two answers stand where they stood").toHaveLength(1);
    expect(framesSecond.filter((frame) => frame.item?.bar !== "options" && frame.item?.answers.some((one) => !one[1])).map((frame) => frame.t), "and none takes a press once the item is answered").toEqual([]);
    expect([...new Set(framesSecond.map((frame) => JSON.stringify([frame.item?.context, frame.item?.scroll])))], "the review stands where he had scrolled it, " + String(scrolled)).toHaveLength(1);
    expect(framesSecond[0]?.item?.scroll, "which is where the test left it").toBe(scrolled);
    expect(rowsChanged(framesSecond, [id]), "no row of its list moved or read otherwise").toEqual([]);
    // The Next beside that line stands at one place while the line reads `Answered`, `Sending`, each page and what came of it: no control moves under a pointer.
    const nexts = [...new Set(over.map((frame) => frame.item?.next))];
    expect([nexts.length, typeof nexts[0]], "the Next beside the line stood at one place, whatever the line read: " + JSON.stringify(nexts)).toEqual([1, "number"]);
    expect(new Set(lines.map((one) => one.length)).size, "though the line was of several lengths").toBeGreaterThan(3);
    measured("the second device's screen: its line at " + JSON.stringify(over[0]?.item?.wasBox?.slice(0, 2)) + " said " + String(pagesSecond.length) + " pages; the Next beside it stood at left "
      + JSON.stringify(nexts) + " throughout; the review stayed scrolled at " + String(scrolled));
  } finally {
    await ended(page);
  }
});

// A page that is not as the item showed it: hera turns to it and stops. He confirmed from the list and stays there, acting on nothing, until the
// page's own item is listed.
test("aWalkThatStopsSaysSoUntilHeActsAndThePagesOwnItemsFollow", async ({ fresh, page: second }) => {
  test.setTimeout(GOAL_TEST_MS);
  const STOPPED = stoppedAt(3, 18);
  const page = await atTheStream(fresh);
  await openStream(second);
  try {
    expect(goalTasks(["--long", "--differs-at", "3"]), "the review's pages").toBe(18);
    const row = await reviewRow(page);
    const id = (await row.getAttribute("data-item")) ?? "";
    expect(await reviewScreen(second, goalRows(second), 18)).toBe(id);
    const reading = await second.getByTestId("item-context").boundingBox();
    if (reading !== null) await second.mouse.move(reading.x + reading.width / 2, Math.max(reading.y, 0) + 20);
    await waitedOut(page, LIST_SETTLE_MS);
    const seenSecond = await watchWalk(second), seen = await watchWalk(page);
    await row.locator('[data-testid="row-action"][data-action="answer:1"]').click();
    const line = page.getByTestId("strip-line"), strip = page.getByTestId("strip");
    await expect(line).toHaveText(STOPPED, { timeout: RECEIPT_WAIT_MS });
    // Her line, at the moment she stops: in the danger's tone, every word of it drawn, and no control beside it.
    await expect(strip).toHaveAttribute("data-tone", "danger");
    expect(await line.evaluate((one) => [one.scrollHeight <= one.clientHeight, one.scrollWidth <= one.clientWidth]), "the line is whole: nothing of it is cut").toEqual([true, true]);
    await expect(strip.getByRole("button")).toHaveCount(0);
    // Nothing is pressed and no key is typed. Page 3's own item comes, up to ten seconds on.
    const pageRow = goalRows(page, id);
    await expect(pageRow, "page 3's own item is listed").toHaveCount(1, { timeout: GOAL_WAIT_MS });
    await page.waitForTimeout(AFTER_MS);
    await expect(line, "her line stands still, with that item listed").toHaveText(STOPPED);
    const frames = await seen(), framesSecond = await seenSecond();

    // The strip: his answer, her word of the page she turned, and her line of the stop, which stands in every frame from then on.
    const said = stripSaid(frames);
    expect([said[0], said[1], said.at(-1)], "the strip, from his press: " + JSON.stringify(said)).toEqual([null, ANSWERED, STOPPED]);
    expect(said.slice(2, -1).filter((one) => one !== turning(2, 18)), "between them, nothing but her word of the page she turned").toEqual([]);
    const stopped = saying(frames, STOPPED), pageId = (await pageRow.getAttribute("data-item")) ?? "";
    const came = frames.find((frame) => frame.rows.some((one) => one[0] === pageId));
    expect([came?.strip.line, came?.strip.tone, came?.strip.open, came?.strip.undo], "her line stands as page 3's item comes").toEqual([STOPPED, "danger", false, false]);
    expect([...new Set(stopped.map((frame) => JSON.stringify([frame.strip.tone, frame.strip.open, frame.strip.undo, frame.strip.box, frame.strip.lineBox])))], "and it stands in one place, in the danger's tone, with no control")
      .toHaveLength(1);
    // It took the place of the line before it: the strip's box is one from the hold's end on, and the line begins at the same edge.
    const walking = frames.filter((frame) => frame.strip.line !== null && !frame.strip.undo);
    expect([...new Set(walking.map((frame) => JSON.stringify([frame.strip.box, frame.strip.lineBox?.[0], frame.strip.lineBox?.[2]])))], "the strip's box, and the line's edges in it, from the hold's end on").toHaveLength(1);
    // The gap, in which no row of that review stood: the list showed nothing of it, and nothing else moved; page 3's item came at the list's end.
    expect(rowsChanged(frames, [id]), "no row moved or read otherwise, at the stop or at the item's coming").toEqual([]);
    expect(frames.at(-1)?.rows.at(-1)?.[0], "page 3's item is the list's last row").toBe(pageId);
    measured("the stop: her line stood from " + String(stopped[0]?.t) + " ms; page 3's item was listed at " + String(came?.t) + " ms, " + String((came?.t ?? 0) - (stopped[0]?.t ?? 0))
      + " ms on; the line's box " + JSON.stringify(stopped[0]?.strip.lineBox) + " in the strip's " + JSON.stringify(stopped[0]?.strip.box) + ", "
      + String(Math.round((stopped[0]?.strip.lineBox?.[3] ?? 0) / 21.75)) + " lines");

    // The second device's screen of the review, which hera closed: the line over its head is hers of the stop, whole, over no answer of the panel.
    const last = framesSecond.at(-1)?.item;
    expect([last?.id, last?.was], "the closed review's own screen says her line, and not the reason it closed under").toEqual([id, STOPPED]);
    expect((last?.wasBox?.[1] ?? 0) + (last?.wasBox?.[3] ?? 0), "that line ends over the first answer").toBeLessThanOrEqual(last?.answers[0]?.[3] ?? 0);
    expect(framesSecond.filter((frame) => frame.item?.was === "Superseded").length, "in no frame does it read Superseded").toBe(0);
    expect([...new Set(framesSecond.filter((frame) => frame.item?.was != null).map((frame) => frame.item?.next))].length, "the Next beside it stood at one place through every line").toBe(1);
    expect([...new Set(framesSecond.map((frame) => JSON.stringify([frame.item?.answers.map((one) => [one[0], ...one.slice(2)]), frame.item?.context, frame.item?.scroll])))],
      "its answers and the review stand where they stood").toHaveLength(1);
    measured("the second device's screen at the stop: her line's box " + JSON.stringify(last?.wasBox) + ", the first answer at top " + String(last?.answers[0]?.[3]));

    // At a phone's smallest window the line is whole too: no press and no key has been made, and it stands.
    const own = page.viewportSize();
    await page.setViewportSize(SMALL);
    await expect(line).toHaveText(STOPPED);
    await expect.poll(() => line.evaluate((one) => [window.innerWidth, one.scrollHeight <= one.clientHeight, one.scrollWidth <= one.clientWidth, one.getBoundingClientRect().bottom <= window.innerHeight]),
      "the line is whole at 375 wide, inside the window").toEqual([SMALL.width, true, true, true]);
    measured("the stop at 375x667: her line's box " + JSON.stringify(await line.evaluate((one) => { const box = one.getBoundingClientRect(); return [box.left, box.top, box.width, box.height].map((n) => Math.round(n * 10) / 10); })));
    if (own !== null) await page.setViewportSize(own);

    // His act ends the line: he opens page 3's item. It is drawn as a page's item was before: hera writes its lines as a list, in no block, and
    // nothing of it is marked as a review's or drawn a line an element.
    await waitedOut(page, LIST_SETTLE_MS);
    await open(page, pageRow);
    await expect(line, "the line went at his act").toHaveCount(0);
    await expect(page.getByTestId("panel-question")).toHaveText(ASK);
    const context = page.getByTestId("item-context");
    await expect(context, "page 3 says which page it is").toContainText("Page 3 of 18:");
    expect([await context.getAttribute("data-review"), await context.locator("pre[data-hang]").count(), await context.locator(".md-line").count()],
      "a page's own item is no whole review").toEqual([null, 0, 0]);
    await expect(page.getByTestId("option").locator(".item-option-label")).toHaveText([NEXT_PAGE, KEEP]);
    // Next page, a page an item: page 4's own item follows.
    await waitedOut(page, SETTLE_MS);
    await option(page, "1").click();
    await expect(line).toHaveText(ANSWERED_NEXT);
    await expect(line).toHaveText(PAGE_TURNED, { timeout: RECEIPT_WAIT_MS });
    await toTheStream(page);
    const fourth = goalRows(page, pageId);
    await expect(fourth, "page 4's own item is listed").toHaveCount(1, { timeout: GOAL_WAIT_MS });
    await open(page, fourth);
    await expect(page.getByTestId("item-context")).toContainText("Page 4 of 18:");
    // Read says of the whole review what its screen said: her line of the stop.
    const closed = await readRow(page, id);
    await expect(closed.getByTestId("history-reason")).toHaveText(STOPPED);
    await closed.getByTestId("row-open").click();
    await expect(page.getByTestId("item")).toHaveAttribute("data-item", id);
    await expect(page.getByTestId("bar-line")).toHaveText(STOPPED);
    await expect(page.getByTestId("option")).toHaveCount(0);
  } finally {
    await ended(page);
  }
});

// No command of the fleet ends a review at its terminal under hera's walk. So the walk is the fleet's own, of the long review drawn slowly, and
// from the page she says she is at third the item is served as she closes one that was kept there under her (support/goalReview.ts).
test("aReviewThatEndedAtItsTerminalUnderTheWalkSaysSoTheSameWay", async ({ fresh }) => {
  test.setTimeout(GOAL_TEST_MS);
  const FINISHED = finishedAt(3, 18, "was kept");
  const tagOf = await endsAtTheTerminal(fresh, 3);
  const page = await atTheStream(fresh);
  try {
    goalTasks(["--long", "--slow"]);
    const row = await reviewRow(page);
    const id = (await row.getAttribute("data-item")) ?? "";
    await waitedOut(page, LIST_SETTLE_MS);
    const seen = await watchWalk(page);
    await row.locator('[data-testid="row-action"][data-action="answer:1"]').click();
    const line = page.getByTestId("strip-line"), strip = page.getByTestId("strip");
    await expect(line).toHaveText(FINISHED, { timeout: RECEIPT_WAIT_MS });
    await expect(strip).toHaveAttribute("data-tone", "danger");
    expect(await line.evaluate((one) => [one.scrollHeight <= one.clientHeight, one.scrollWidth <= one.clientWidth]), "the line is whole: nothing of it is cut").toEqual([true, true]);
    await expect(strip.getByRole("button")).toHaveCount(0);
    // It stands, through more than the time an outcome has, with nothing pressed.
    await page.waitForTimeout(2 * AFTER_MS);
    const frames = await seen();
    const said = stripSaid(frames);
    expect([said[0], said[1], said.at(-1)], "the strip, from his press: " + JSON.stringify(said)).toEqual([null, ANSWERED, FINISHED]);
    expect(said.slice(2, -1).filter((one) => one !== turning(2, 18)), "between them, nothing but her word of the page she turned").toEqual([]);
    expect([...new Set(saying(frames, FINISHED).map((frame) => JSON.stringify([frame.strip.tone, frame.strip.open, frame.strip.undo, frame.strip.box, frame.strip.lineBox])))],
      "it stands in one place, in the danger's tone, with no control").toHaveLength(1);
    expect(rowsChanged(frames, [id]), "no row moved or read otherwise").toEqual([]);
    // The closed review's own screen, opened by the link to its tag: her line, and no answer.
    await page.goto("/item/" + String(tagOf(id)));
    await expect(page.getByTestId("item")).toHaveAttribute("data-item", id, { timeout: GOAL_WAIT_MS });
    await expect(page.getByTestId("item")).toHaveAttribute("data-bar", "resolved");
    await expect(page.getByTestId("bar-line")).toHaveText(FINISHED);
    await expect(page.getByTestId("option")).toHaveCount(0);
    // The fleet's own walk, which nothing ended, is let run out before the session is taken away.
    await expect.poll(() => paneText(GOAL), { message: "the fleet's walk ran to its end", timeout: WALK_WAIT_MS }).toContain(PANE_SET);
  } finally {
    await ended(page);
  }
});
