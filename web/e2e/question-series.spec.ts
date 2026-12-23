// A series of questions through Pi's question bridge, a real Pi's (gateway/tests/question_fleet.py, `series`: a call of
// three questions of one choice each, his own words and a skip allowed of each, as pi-ask-user gives them by default),
// answered from a paired browser one question at a time (CC-246; John's J270 of 2026-12-23: "Each question should be its
// own card, and if that question is a poll-type question, then the buttons for that card should also appear in the inbox
// pane. As soon as I select one answer, it should move the card to the next question and the inbox entry to the next set
// of buttons. [...] There should only be one approach here."). hera serves it as a form (CC-245), and it is answered as
// any form of several questions is (form-whole.spec.ts), on its row and on its screen; the one write is the bridge's.
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { readEnv } from "./support/env";
import { openForm } from "./support/fleet";
import { backToTheStream, LIST_SETTLE_MS, listedIds, middleOf, nextOf, onlyQuestions, option, ROW_START, ROW_WAIT_MS, takeSelectReports, waitedOut, WRITE_WAIT_MS } from "./support/page";
import { press } from "./support/wardenPage";
import { answersListed, answersSent, answersTaken, atTheStream } from "./support/wholeForm";

function fixture(action: string): string {
  const env = readEnv(), cwd = join(env.repoRoot, "gateway");
  return execFileSync(join(cwd, ".venv/bin/python"), ["-m", "tests.question_fleet", env.stateDir, action], { cwd, encoding: "utf8", timeout: 40_000 }).trim();
}

// The series' questions and their options, in order, and the call's heading.
const ASKED = [["Which colour?", ["Red", "Blue"]], ["Which size?", ["Small", "Large", "Any"]], ["Which day?", ["Monday", "Friday"]]] as const;
const HEADING = "Three things to settle";
const CASE_MS = 180_000;
// How long the answers may take to come back from Pi, after the device's hold of 5 s.
const RESULT_WAIT_MS = 30_000;

type Seen = Parameters<typeof answersSent>[0];
const step = (number: number): string => "Question " + String(number) + " of 3";
const buttons = (row: Locator): Locator => row.getByTestId("row-options").getByRole("button");
const button = (row: Locator, key: string): Locator => row.getByTestId("row-options").locator('[data-action="answer:' + key + '"]');

// The series is asked: its row, which reads its first question; and the item's id.
async function asked(page: Page, action = "series"): Promise<{ row: Locator; id: string }> {
  const before = (await listedIds(page)).filter((id) => id !== "");
  fixture(action);
  const fresh = page.locator('[data-testid="row"][data-item]' + before.map((id) => ':not([data-item="' + id + '"])').join("")).filter({ has: page.getByTestId("row-mark") });
  await expect(fresh, "hera reads the call, and its item is a row").toHaveCount(1, { timeout: ROW_WAIT_MS });
  const id = String(await fresh.getAttribute("data-item"));
  return { row: page.locator('[data-testid="row"][data-item="' + id + '"]'), id };
}

// The row reads the question `number` of the series: its line, its step and its buttons, those and no other.
async function rowReads(row: Locator, number: 1 | 2 | 3): Promise<void> {
  const [words, titles] = ASKED[number - 1]!;
  await expect(row.getByTestId("row-line")).toHaveText(words);
  await expect(row.getByTestId("row-mark").first()).toHaveText(step(number));
  await expect(buttons(row)).toHaveText([...titles]);
}

// The screen asks the question `number`: its step, its words and its options, and beside them his own words and the skip.
async function screenAsks(page: Page, number: 1 | 2 | 3): Promise<void> {
  const [words, titles] = ASKED[number - 1]!;
  await expect(page.getByTestId("panel-question")).toHaveText(words, { timeout: ROW_WAIT_MS });
  await expect(page.getByTestId("panel-step")).toHaveText(step(number));
  await expect(page.getByTestId("option")).toHaveText(titles.map((title) => new RegExp(title)));
  await expect(page.getByTestId("custom-response")).toHaveText("Submit custom response");
  await expect(page.getByTestId("skip-answer")).toHaveText("Skip this question");
  await expect(page.getByTestId("direct-questions"), "never every question at once").toHaveCount(0);
}

async function opened(page: Page, row: Locator, id: string): Promise<void> {
  await row.getByTestId("row-open").click({ position: ROW_START });
  await expect(page.getByTestId("item")).toHaveAttribute("data-item", id);
  await expect(page.getByTestId("item")).toHaveAttribute("data-bar", "options", { timeout: ROW_WAIT_MS });
}

// Where the list stands beside the item, its row follows the screen and the screen the row; in one pane the list is the way back.
async function listOf(page: Page): Promise<void> {
  if (!(await page.getByTestId("stream").isVisible())) await backToTheStream(page);
}

// The one write of the series: `answers`, one for each question, as the bridge takes them; and Pi's own words of what it heard.
async function writtenOnce(seen: Seen, answers: unknown[], heard: readonly string[], writes = 1): Promise<void> {
  await expect.poll(() => answersTaken(seen), { timeout: WRITE_WAIT_MS }).toEqual(Array(writes).fill(202));
  const sent = answersSent(seen);
  expect(sent).toHaveLength(writes);
  expect(sent.at(-1)).toMatchObject({ choice: null, path: "screen", outbox: false, form: { v: 1, answers } });
  await expect.poll(() => fixture("result"), { timeout: RESULT_WAIT_MS, intervals: [2000] }).toContain("User answered");
  const result = fixture("result");
  for (const line of heard) expect(result).toContain(line);
}

const skipped = (): void => {
  test.skip(!readEnv().fleet || !process.env.AGENT_INBOX_ASK_LIVE_EXT, "requires fixture fleet and managed Pi package");
  test.setTimeout(CASE_MS);
};

test("Pi series: it is answered wholly from its row, whose buttons change at each press, by one write that one Undo takes back", async ({ fresh, guard }, info) => {
  skipped();
  const phone = info.project.name.endsWith("-phone");
  const { page, seen } = await atTheStream(fresh, "series");
  try {
    const { row, id } = await asked(page);
    await rowReads(row, 1);
    let places = await listedIds(page);
    for (const [number, key] of [[1, "2"], [2, "3"]] as const) {
      await waitedOut(page, LIST_SETTLE_MS);
      await press(button(row, key), phone);
      // The press opens the series at its next question, as any form's does (J239): beside the list, or, in one pane, in its place.
      await screenAsks(page, number === 1 ? 2 : 3);
      await listOf(page);
      await rowReads(row, number === 1 ? 2 : 3);
      // In one pane the way back opens the list anew, where a question that came last takes its own place (J91): it moves no more after that.
      if (phone && number === 1) places = await listedIds(page);
      expect(await listedIds(page), "no row moved").toEqual(places);
    }
    expect(answersSent(seen), "nothing is sent before the last").toHaveLength(0);
    await waitedOut(page, LIST_SETTLE_MS);
    await press(button(row, "1"), phone);
    await expect(page.getByTestId("strip-line")).toHaveText(/^Submitting answers \u00B7 /);
    await expect.poll(() => answersTaken(seen), { timeout: WRITE_WAIT_MS }).toEqual([202]);
    await expect(row, "the row left while its answers are held").toHaveCount(0);
    // His Undo: the row is back at its last question, and its answer sends every one of them again.
    await page.getByTestId("strip-undo").click();
    await expect(row).toHaveCount(1, { timeout: WRITE_WAIT_MS });
    await rowReads(row, 3);
    await waitedOut(page, LIST_SETTLE_MS);
    await press(button(row, "2"), phone);
    await writtenOnce(seen, [{ choices: ["2"] }, { choices: ["3"] }, { choices: ["2"] }], ["3 of 3", "Which colour? \u2192 Blue", "Which size? \u2192 Any", "Which day? \u2192 Friday"], 2);
    await expect(page.locator('[data-testid="item"][data-item="' + id + '"]')).toHaveCount(0);
    expect(guard.violations).toEqual([]);
  } finally {
    fixture("stop");
  }
});

test("Pi series: its screen asks one question at a time, lists his answers and sends at the last, and Undo gives all back", async ({ fresh, guard }, info) => {
  skipped();
  const phone = info.project.name.endsWith("-phone");
  const { page, seen } = await atTheStream(fresh, "series");
  try {
    const { row, id } = await asked(page);
    await opened(page, row, id);
    await screenAsks(page, 1);
    await expect(page.getByTestId("item-context")).toContainText(HEADING);
    await waitedOut(page, LIST_SETTLE_MS);
    await press(option(page, "1"), phone);
    await screenAsks(page, 2);
    expect(await answersListed(page)).toEqual([["1. Which colour?", "Red", true]]);
    await waitedOut(page, LIST_SETTLE_MS);
    await press(option(page, "2"), phone);
    await screenAsks(page, 3);
    // Back to the first by its answer in the list, and changed: the form goes on to the last question again.
    await waitedOut(page, LIST_SETTLE_MS);
    await press(page.getByTestId("review-answer").first(), phone);
    await screenAsks(page, 1);
    await expect(option(page, "1")).toHaveAttribute("aria-pressed", "true");
    await waitedOut(page, LIST_SETTLE_MS);
    await press(option(page, "2"), phone);
    await screenAsks(page, 3);
    expect(await answersListed(page)).toEqual([["1. Which colour?", "Blue", true], ["2. Which size?", "Large", true]]);
    expect(answersSent(seen), "nothing is sent before the last").toHaveLength(0);
    await waitedOut(page, LIST_SETTLE_MS);
    await press(option(page, "1"), phone);
    await expect(page.locator('[data-testid="item"][data-item="' + id + '"]'), "the screen went on at the press").toHaveCount(0);
    await expect.poll(() => answersTaken(seen), { timeout: WRITE_WAIT_MS }).toEqual([202]);
    await page.getByTestId("strip-undo").click();
    await expect(page.getByTestId("item")).toHaveAttribute("data-item", id, { timeout: WRITE_WAIT_MS });
    await screenAsks(page, 3);
    expect(await answersListed(page)).toEqual([["1. Which colour?", "Blue", true], ["2. Which size?", "Large", true]]);
    await expect(option(page, "1")).toHaveAttribute("aria-pressed", "true");
    await waitedOut(page, LIST_SETTLE_MS);
    await press(option(page, "1"), phone);
    await writtenOnce(seen, [{ choices: ["2"] }, { choices: ["2"] }, { choices: ["1"] }], ["3 of 3", "Which colour? \u2192 Blue", "Which size? \u2192 Large", "Which day? \u2192 Monday"], 2);
    expect(guard.violations).toEqual([]);
  } finally {
    fixture("stop");
  }
});

// Opened from its row the series asks its first question at once, before hera's answer to the item's read has come, as any form does: the bar says
// nothing else meanwhile, and what the question allows beside its options comes after them, which stay where they stood.
test("Pi series: its first question stands at once while the item is read, and nothing moves as the read comes", async ({ fresh, guard }, info) => {
  skipped();
  const phone = info.project.name.endsWith("-phone");
  const { page, seen } = await atTheStream(fresh, "series");
  let release: () => void = () => undefined;
  try {
    const { row, id } = await asked(page);
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.route("**/v1/items/page*", async (route) => {
      if (route.request().method() === "GET") await held;
      await route.continue();
    });
    await page.evaluate(() => {
      const bars: string[] = [];
      Reflect.set(window, "__bars", bars);
      new MutationObserver(() => {
        const bar = document.querySelector('[data-testid="item"]')?.getAttribute("data-bar");
        if (bar != null && bars.at(-1) !== bar) bars.push(bar);
      }).observe(document.body, { subtree: true, childList: true, attributes: true });
    });
    await row.getByTestId("row-open").click({ position: ROW_START });
    await expect(page.getByTestId("item")).toHaveAttribute("data-item", id);
    await expect(page.getByTestId("panel-question")).toHaveText(ASKED[0][0]);
    await expect(page.getByTestId("option")).toHaveText(ASKED[0][1].map((title) => new RegExp(title)));
    await expect(page.getByTestId("skip-answer"), "the read has not come").toHaveCount(0);
    const stood = await option(page, "2").boundingBox();
    release();
    await screenAsks(page, 1);
    expect(await option(page, "2").boundingBox(), "the option stands where it stood").toEqual(stood);
    expect(await page.evaluate(() => Reflect.get(window, "__bars")), "the bar was its options from the first").toEqual(["options"]);
    await waitedOut(page, LIST_SETTLE_MS);
    for (const [key, next] of [["1", 2], ["1", 3]] as const) {
      await press(option(page, key), phone);
      await screenAsks(page, next);
      await waitedOut(page, LIST_SETTLE_MS);
    }
    await press(option(page, "1"), phone);
    await writtenOnce(seen, [{ choices: ["1"] }, { choices: ["1"] }, { choices: ["1"] }], ["3 of 3"]);
    expect(guard.violations).toEqual([]);
  } finally {
    release();
    fixture("stop");
  }
});

test("Pi series: a question answered on the screen, the next on the row and the last on the screen again are one write", async ({ fresh, guard }, info) => {
  skipped();
  const phone = info.project.name.endsWith("-phone");
  const { page, seen } = await atTheStream(fresh, "series");
  try {
    const { row, id } = await asked(page);
    await opened(page, row, id);
    await screenAsks(page, 1);
    await waitedOut(page, LIST_SETTLE_MS);
    await press(option(page, "1"), phone);
    await screenAsks(page, 2);
    await listOf(page);
    await rowReads(row, 2);
    await waitedOut(page, LIST_SETTLE_MS);
    await press(button(row, "3"), phone);
    // Beside the list the screen goes on with the row; in one pane the press opens the series, at its next question.
    await expect(page.getByTestId("item")).toHaveAttribute("data-item", id);
    await screenAsks(page, 3);
    expect(await answersListed(page)).toEqual([["1. Which colour?", "Red", true], ["2. Which size?", "Any", true]]);
    expect(answersSent(seen)).toHaveLength(0);
    await waitedOut(page, LIST_SETTLE_MS);
    await press(option(page, "2"), phone);
    await writtenOnce(seen, [{ choices: ["1"] }, { choices: ["3"] }, { choices: ["2"] }], ["3 of 3", "Which size? \u2192 Any"]);
    expect(guard.violations).toEqual([]);
  } finally {
    fixture("stop");
  }
});

// His own words, in the middle and at the end: the box in the bar's place, of several lines, whose Return goes on to the next question and at
// the last sends; trimmed as they are sent, and back in their box after his Undo.
test("Pi series: a custom response goes on in the middle and sends at the end, and Undo keeps his words", async ({ fresh, guard }, info) => {
  skipped();
  const phone = info.project.name.endsWith("-phone");
  const { page, seen } = await atTheStream(fresh, "series");
  try {
    const { row, id } = await asked(page);
    await opened(page, row, id);
    await waitedOut(page, LIST_SETTLE_MS);
    await press(option(page, "2"), phone);
    await screenAsks(page, 2);
    await waitedOut(page, LIST_SETTLE_MS);
    await press(page.getByTestId("custom-response"), phone);
    const box = page.getByTestId("direct-text"), field = box.getByLabel(/Your answer/);
    await expect(field, "the box's field takes the focus").toBeFocused();
    await expect(page.getByTestId("panel-step"), "the step stands over the box").toHaveText(step(2));
    await expect(box.getByRole("button")).toHaveText(["Cancel", "Next"]);
    await field.pressSequentially("Whatever fits.");
    await page.keyboard.press("Shift+Enter");
    await field.pressSequentially("Ask Ada. ");
    await page.keyboard.press("Enter");
    // The next question with its own bar, and nothing sent.
    await screenAsks(page, 3);
    await expect(box).toHaveCount(0);
    expect(await answersListed(page)).toEqual([["1. Which colour?", "Blue", true], ["2. Which size?", "Whatever fits.\nAsk Ada.", true]]);
    expect(answersSent(seen)).toHaveLength(0);
    // The last in his words too: Send says so, and sends.
    await waitedOut(page, LIST_SETTLE_MS);
    await press(page.getByTestId("custom-response"), phone);
    await expect(field, "the box of this question is empty").toHaveValue("");
    await expect(box.getByRole("button")).toHaveText(["Cancel", "Send to Pi"]);
    await field.fill("Any day but Sunday");
    await press(box.getByTestId("send-direct"), phone);
    const answers = [{ choices: ["2"] }, { text: "Whatever fits.\nAsk Ada." }, { text: "Any day but Sunday" }];
    await expect.poll(() => answersTaken(seen), { timeout: WRITE_WAIT_MS }).toEqual([202]);
    expect(answersSent(seen)[0]).toMatchObject({ choice: null, form: { v: 1, answers } });
    // His Undo: the last question, his words behind the control that is drawn as his answer; and the one in the middle has its own.
    await page.getByTestId("strip-undo").click();
    await expect(page.getByTestId("item")).toHaveAttribute("data-item", id, { timeout: WRITE_WAIT_MS });
    await screenAsks(page, 3);
    await expect(page.getByTestId("custom-response")).toHaveAttribute("aria-pressed", "true");
    await waitedOut(page, LIST_SETTLE_MS);
    await press(page.getByTestId("review-answer").nth(1), phone);
    await screenAsks(page, 2);
    await waitedOut(page, LIST_SETTLE_MS);
    await press(page.getByTestId("custom-response"), phone);
    await expect(field, "as he typed them").toHaveValue("Whatever fits.\nAsk Ada. ");
    await field.fill("Medium");
    await press(box.getByTestId("send-direct"), phone);
    await screenAsks(page, 3);
    await waitedOut(page, LIST_SETTLE_MS);
    await press(page.getByTestId("custom-response"), phone);
    await expect(field).toHaveValue("Any day but Sunday");
    await press(box.getByTestId("send-direct"), phone);
    await writtenOnce(seen, [{ choices: ["2"] }, { text: "Medium" }, { text: "Any day but Sunday" }], ["3 of 3", "Which size? \u2192 Medium", "Which day? \u2192 Any day but Sunday"], 2);
    expect(guard.violations).toEqual([]);
  } finally {
    fixture("stop");
  }
});

test("Pi series: Skip this question goes on, and at the last question sends", async ({ fresh, guard }, info) => {
  skipped();
  const phone = info.project.name.endsWith("-phone");
  const { page, seen } = await atTheStream(fresh, "series");
  try {
    const { row, id } = await asked(page);
    await opened(page, row, id);
    await screenAsks(page, 1);
    await waitedOut(page, LIST_SETTLE_MS);
    await press(page.getByTestId("skip-answer"), phone);
    await screenAsks(page, 2);
    expect(await answersListed(page)).toEqual([["1. Which colour?", "Skipped", true]]);
    await waitedOut(page, LIST_SETTLE_MS);
    await press(option(page, "1"), phone);
    await screenAsks(page, 3);
    expect(answersSent(seen)).toHaveLength(0);
    await waitedOut(page, LIST_SETTLE_MS);
    await press(page.getByTestId("skip-answer"), phone);
    await writtenOnce(seen, [{ skip: true }, { choices: ["1"] }, { skip: true }], ["1 of 3", "Which colour? \u2192 (skipped)", "Which size? \u2192 Small"]);
    expect(guard.violations).toEqual([]);
  } finally {
    fixture("stop");
  }
});

// What he answered, and what he typed and did not send, stand through a step to another item and back; the list's row reads the same question.
test("Pi series: his answers and his words stand through a step to another item and back", async ({ fresh, guard, browserName }, info) => {
  skipped();
  const phone = info.project.name.endsWith("-phone");
  const { page, seen } = await atTheStream(fresh, "series");
  try {
    openForm("dev-menu");
    const { row, id } = await asked(page);
    await onlyQuestions(page);
    await expect(row).toHaveCount(1);
    await expect.poll(async () => nextOf(await listedIds(page), id), { message: "another question stands in the list", timeout: ROW_WAIT_MS }).not.toBeNull();
    await opened(page, row, id);
    await waitedOut(page, LIST_SETTLE_MS);
    await press(option(page, "2"), phone);
    await screenAsks(page, 2);
    await waitedOut(page, LIST_SETTLE_MS);
    await press(page.getByTestId("custom-response"), phone);
    const field = page.getByTestId("direct-text").getByLabel(/Your answer/);
    await field.fill("Between the two");
    await page.getByTestId("item-next").click();
    await expect(page.getByTestId("item")).not.toHaveAttribute("data-item", id);
    await page.getByTestId("item-prev").click();
    await expect(page.getByTestId("item")).toHaveAttribute("data-item", id);
    await screenAsks(page, 2);
    expect(await answersListed(page)).toEqual([["1. Which colour?", "Blue", true]]);
    await waitedOut(page, LIST_SETTLE_MS);
    await press(page.getByTestId("custom-response"), phone);
    await expect(field).toHaveValue("Between the two");
    await press(page.getByTestId("send-direct"), phone);
    await screenAsks(page, 3);
    await waitedOut(page, LIST_SETTLE_MS);
    await press(option(page, "2"), phone);
    await writtenOnce(seen, [{ choices: ["2"] }, { text: "Between the two" }, { choices: ["2"] }], ["3 of 3"]);
    await takeSelectReports(guard, browserName, 1);
    expect(guard.violations).toEqual([]);
  } finally {
    fixture("stop");
  }
});

// Two presses at one point, `apart` ms between them: a finger's two taps, or a mouse's double click, whose second click counts 2.
async function twice(page: Page, phone: boolean, control: Locator, apart: number): Promise<void> {
  const at = await middleOf(control);
  if (phone) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
  await page.waitForTimeout(apart);
  if (phone) await page.touchscreen.tap(at.x, at.y);
  else {
    await page.mouse.down({ clickCount: 2 });
    await page.mouse.up({ clickCount: 2 });
  }
}

// A double click answers one question, on the row and on the screen, and never the one that comes, nor sends: at once, and, of a mouse's, past
// the settle time too, by the click's count (`REST_MS` on the row; the screen's own rule).
test("Pi series: a double click answers one question and never the next, on its row and on its screen", async ({ fresh, guard }, info) => {
  skipped();
  const phone = info.project.name.endsWith("-phone");
  const { page, seen } = await atTheStream(fresh, "series");
  try {
    const { row, id } = await asked(page);
    await waitedOut(page, LIST_SETTLE_MS);
    await twice(page, phone, button(row, "1"), 150);
    await waitedOut(page, LIST_SETTLE_MS);
    await listOf(page);
    await rowReads(row, 2);
    await opened(page, row, id);
    await screenAsks(page, 2);
    expect(await answersListed(page)).toEqual([["1. Which colour?", "Red", true]]);
    // Skip stands at the last question where it stood at this one: its second press there would send the series.
    await waitedOut(page, LIST_SETTLE_MS);
    await twice(page, phone, page.getByTestId("skip-answer"), 150);
    await screenAsks(page, 3);
    await waitedOut(page, LIST_SETTLE_MS);
    await screenAsks(page, 3);
    expect(answersSent(seen), "nothing was sent").toHaveLength(0);
    if (!phone) {
      await press(page.getByTestId("review-answer").nth(1), phone);
      await screenAsks(page, 2);
      await waitedOut(page, LIST_SETTLE_MS);
      await twice(page, phone, page.getByTestId("skip-answer"), LIST_SETTLE_MS);
      await screenAsks(page, 3);
      await expect(page.getByTestId("item").or(page.getByTestId("notice")).first()).toBeVisible();
      expect(answersSent(seen), "nor by its second click past the settle time").toHaveLength(0);
    }
    await waitedOut(page, LIST_SETTLE_MS);
    await press(option(page, "1"), phone);
    await writtenOnce(seen, [{ choices: ["1"] }, { skip: true }, { choices: ["1"] }], ["2 of 3"]);
    expect(guard.violations).toEqual([]);
  } finally {
    fixture("stop");
  }
});
