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
import { LIST_SETTLE_MS, listedIds, middleOf, option, ROW_START, ROW_WAIT_MS, waitedOut, WRITE_WAIT_MS } from "./support/page";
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
    const places = await listedIds(page);
    for (const [number, key] of [[1, "2"], [2, "3"]] as const) {
      await waitedOut(page, LIST_SETTLE_MS);
      await press(button(row, key), phone);
      await rowReads(row, number === 1 ? 2 : 3);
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
