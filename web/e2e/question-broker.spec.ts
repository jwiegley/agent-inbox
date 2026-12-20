// A real Pi's question through Pi's question bridge, answered from a paired browser (gateway/tests/question_fleet.py).
//
// A question of one choice, with nothing typed, no note and no skip, is answered at one tap (CC-222; John's J245 of
// 2026-12-20: "It should only need a click of "Allow once", on a button within the inbox list or the right-side
// entry."): hera gives its item its options, the row draws them as buttons and the item's screen as its answer bar,
// and a press is the answer of one option, under the device's hold with its Undo, which hera delivers through the
// bridge. pi-warden's question of a bash call is such a question, protected, Allow once and Deny. A question of any
// other shape keeps the bridge's editor: choices, words and a note, then Review and Send to Pi.
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { readEnv } from "./support/env";
import { answersSent, answersTaken, atTheStream } from "./support/wholeForm";
import { dump, LIST_SETTLE_MS, option, ROW_START, ROW_WAIT_MS, waitedOut, WRITE_WAIT_MS } from "./support/page";
import { press } from "./support/wardenPage";

function fixture(action: string): string {
  const env = readEnv(), cwd = join(env.repoRoot, "gateway");
  return execFileSync(join(cwd, ".venv/bin/python"), ["-m", "tests.question_fleet", env.stateDir, action],
    { cwd, encoding: "utf8", timeout: 40_000 }).trim();
}

// pi-warden's question of the fixture's bash call (gateway/tests/question_fleet.py, `warden`), and what its screen says of the call.
const WARDEN_ASK = "warden: allow this bash call?";
const WARDEN_CALL = "printf x >> question_fixture";
const WARDEN_EXPIRES = "Remote decision expires after 5 minutes.";
// How long the answer may take to come back from Pi, after the device's hold of 5 s, as the result's own wait polls it.
const RESULT_WAIT_MS = 30_000;

// The row of the fixture's question, whose line is `ask`, once hera has read it.
async function rowOf(page: Page, ask: string): Promise<Locator> {
  const row = page.getByTestId("row").filter({ hasText: ask });
  await expect(row).toHaveCount(1, { timeout: ROW_WAIT_MS });
  return row;
}

// The row's option buttons: their words, their look and what each answers, in order.
function rowButtons(row: Locator): Promise<[string, string, string | null][]> {
  return row.getByTestId("row-options").getByRole("button").evaluateAll((all) => all.map((one): [string, string, string | null] =>
    [(one.textContent ?? "").trim(), one.className, one.getAttribute("data-action")]));
}

// The answer bar's options on the item's screen: their words, whether each is of the danger's outline, and its key.
function barOptions(page: Page): Promise<[string, boolean, string | null][]> {
  return page.getByTestId("option").evaluateAll((all) => all.map((one): [string, boolean, string | null] =>
    [(one.querySelector(".item-option-label")?.textContent ?? "").trim(), one.classList.contains("btn--danger"), one.getAttribute("data-key")]));
}

// The one answer the page sent: one option's, by the screen's path, and no editor's whole answer.
function oneOptionSent(seen: Parameters<typeof answersSent>[0], key: string): void {
  const sent = answersSent(seen);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ choice: key, path: "screen", outbox: false, condition: null });
  expect(Object.keys(sent[0] as object), "no editor's form in a tap's answer").not.toContain("form");
}

// The question of a shape that one tap does not answer: the bridge's editor, its choices, its words and a note, then Review and Send.
for (const mode of ["mixed", "private"]) {
  test(`Pi broker: ${mode} answer from a paired browser`, async ({ fresh, guard }) => {
    test.skip(!readEnv().fleet || !process.env.AGENT_INBOX_ASK_LIVE_EXT, "requires fixture fleet and managed Pi package");
    test.setTimeout(150_000);
    const { page, seen } = await atTheStream(fresh, "broker");
    try {
      fixture(mode);
      const row = page.getByTestId("row").filter({ hasText: "Pick a sample" });
      await expect(row).toHaveCount(1, { timeout: ROW_WAIT_MS });
      await row.getByTestId("row-open").click({ position: ROW_START });
      const editor = page.getByTestId("direct-questions");
      await expect(editor).toBeVisible({ timeout: ROW_WAIT_MS });
      await editor.getByRole("button", { name: "Beta" }).click();
      const text = mode === "private" ? "private-probe-answer\nLine two" : "Line one\nLine two";
      await editor.getByRole("button", { name: "Alpha" }).click();
      await editor.getByLabel(/Optional comment/).fill(mode === "private" ? "private-probe-comment" : "Both samples");
      await editor.getByLabel(/Your answer/).fill(text);
      await editor.getByTestId("review-direct").click();
      expect(answersSent(seen)).toHaveLength(0);
      if (mode === "private") {
        await expect(editor).toContainText("private-probe-prompt");
        expect(await dump(page)).not.toContain("private-probe-");
      }
      await editor.getByTestId("send-direct").click();
      await expect.poll(() => answersTaken(seen), { timeout: WRITE_WAIT_MS }).toEqual([202]);
      await expect.poll(() => fixture("result"), { timeout: 30_000, intervals: [2000] }).toContain(text);
      if (mode === "private") {
        await expect.poll(() => fixture("privacy"), { timeout: 30_000 }).toBe("recorded and withheld");
        expect(await dump(page)).not.toContain("private-probe-");
      }
      expect(answersSent(seen)).toHaveLength(1);
      expect(guard.violations).toEqual([]);
    } finally {
      fixture("stop");
    }
  });
}

// A question of one choice (the fixture's `single`: Alpha and Beta, no typed answer), answered at one tap on its row.
test("Pi broker: a question of one choice is answered at one tap on its row", async ({ fresh, guard }, info) => {
  test.skip(!readEnv().fleet || !process.env.AGENT_INBOX_ASK_LIVE_EXT, "requires fixture fleet and managed Pi package");
  test.setTimeout(150_000);
  const phone = info.project.name.endsWith("-phone");
  const { page, seen } = await atTheStream(fresh, "broker");
  try {
    fixture("single");
    const row = await rowOf(page, "Pick a sample");
    // Its options are the row's buttons, routine ones, each answering its own key.
    await expect.poll(() => rowButtons(row), { timeout: ROW_WAIT_MS }).toEqual([["Alpha", "btn", "answer:1"], ["Beta", "btn", "answer:2"]]);
    await waitedOut(page, LIST_SETTLE_MS);
    await press(row.getByTestId("row-options").locator('[data-action="answer:2"]'), phone);
    // The row's own hold and Undo, as for any answer from a row.
    await expect(page.getByTestId("strip-line")).toHaveText(/^Answered Beta \u00B7 /);
    await expect(page.getByTestId("strip-undo")).toBeVisible();
    await expect.poll(() => answersTaken(seen), { timeout: WRITE_WAIT_MS }).toEqual([202]);
    await expect.poll(() => fixture("result"), { timeout: RESULT_WAIT_MS, intervals: [2000] }).toContain("User answered: Beta");
    oneOptionSent(seen, "2");
    await expect(page.getByTestId("direct-questions"), "no editor was drawn").toHaveCount(0);
    expect(guard.violations).toEqual([]);
  } finally {
    fixture("stop");
  }
});

// The same question answered at one tap on its screen: the answer bar of its options, and no editor, no Review and no Send.
test("Pi broker: a question of one choice is answered at one tap on its screen", async ({ fresh, guard }, info) => {
  test.skip(!readEnv().fleet || !process.env.AGENT_INBOX_ASK_LIVE_EXT, "requires fixture fleet and managed Pi package");
  test.setTimeout(150_000);
  const phone = info.project.name.endsWith("-phone");
  const { page, seen } = await atTheStream(fresh, "broker");
  try {
    fixture("single");
    const row = await rowOf(page, "Pick a sample");
    await row.getByTestId("row-open").click({ position: ROW_START });
    await expect(page.getByTestId("item")).toHaveAttribute("data-bar", "options", { timeout: ROW_WAIT_MS });
    await expect.poll(() => barOptions(page), { timeout: ROW_WAIT_MS }).toEqual([["Alpha", false, "1"], ["Beta", false, "2"]]);
    for (const absent of ["direct-questions", "review-direct", "send-direct"]) await expect(page.getByTestId(absent), absent + " is not drawn").toHaveCount(0);
    await press(option(page, "2"), phone);
    await expect.poll(() => answersTaken(seen), { timeout: WRITE_WAIT_MS }).toEqual([202]);
    await expect(page.getByTestId("strip-line")).toHaveText(/^Answered Beta \u00B7 /);
    await expect.poll(() => fixture("result"), { timeout: RESULT_WAIT_MS, intervals: [2000] }).toContain("User answered: Beta");
    oneOptionSent(seen, "2");
    expect(guard.violations).toEqual([]);
  } finally {
    fixture("stop");
  }
});

// pi-warden's question of a bash call through the bridge, protected: Allow once at one tap on its row, in the danger's outline, and the call runs.
test("Pi broker: pi-warden's Allow once is one tap on its row", async ({ fresh, guard }, info) => {
  test.skip(!readEnv().fleet || !process.env.AGENT_INBOX_ASK_LIVE_EXT, "requires fixture fleet and managed Pi package");
  test.setTimeout(150_000);
  const phone = info.project.name.endsWith("-phone");
  const { page, seen } = await atTheStream(fresh, "broker");
  try {
    fixture("warden");
    const row = await rowOf(page, WARDEN_ASK);
    await expect(row.getByTestId("row-bang"), "the protected mark").toHaveCount(1);
    await expect.poll(() => rowButtons(row), { timeout: ROW_WAIT_MS }).toEqual([["Allow once", "btn btn--danger", "answer:1"], ["Deny", "btn btn--danger", "answer:2"]]);
    await waitedOut(page, LIST_SETTLE_MS);
    await press(row.getByTestId("row-options").locator('[data-action="answer:1"]'), phone);
    await expect(page.getByTestId("strip-line")).toHaveText(/^Answered Allow once \u00B7 /);
    await expect(page.getByTestId("strip-undo")).toBeVisible();
    await expect.poll(() => answersTaken(seen), { timeout: WRITE_WAIT_MS }).toEqual([202]);
    await expect.poll(() => fixture("result"), { timeout: RESULT_WAIT_MS, intervals: [2000] }).toBe("allowed and ran");
    oneOptionSent(seen, "1");
    expect(guard.violations).toEqual([]);
  } finally {
    fixture("stop");
  }
});

// The same question answered at one tap on its screen: its answer bar of Allow once and Deny, the call it decides as the bridge's review says
// it, its notice as its context, and no editor. Deny, and the call does not run.
test("Pi broker: pi-warden's question is answered at one tap on its screen", async ({ fresh, guard }, info) => {
  test.skip(!readEnv().fleet || !process.env.AGENT_INBOX_ASK_LIVE_EXT, "requires fixture fleet and managed Pi package");
  test.setTimeout(150_000);
  const phone = info.project.name.endsWith("-phone");
  const { page, seen } = await atTheStream(fresh, "broker");
  try {
    fixture("warden");
    const row = await rowOf(page, WARDEN_ASK);
    await row.getByTestId("row-open").click({ position: ROW_START });
    await expect(page.getByTestId("item")).toHaveAttribute("data-bar", "options", { timeout: ROW_WAIT_MS });
    await expect.poll(() => barOptions(page), { timeout: ROW_WAIT_MS }).toEqual([["Allow once", true, "1"], ["Deny", true, "2"]]);
    await expect(page.getByTestId("panel-question")).toHaveText(WARDEN_ASK);
    await expect(page.getByTestId("direct-review")).toContainText(WARDEN_CALL);
    await expect(page.getByTestId("item-context")).toContainText(WARDEN_EXPIRES);
    for (const absent of ["direct-questions", "review-direct", "send-direct"]) await expect(page.getByTestId(absent), absent + " is not drawn").toHaveCount(0);
    await press(option(page, "2"), phone);
    await expect.poll(() => answersTaken(seen), { timeout: WRITE_WAIT_MS }).toEqual([202]);
    await expect(page.getByTestId("strip-line")).toHaveText(/^Answered Deny \u00B7 /);
    await expect.poll(() => fixture("result"), { timeout: RESULT_WAIT_MS, intervals: [2000] }).toBe("denied and did not run");
    oneOptionSent(seen, "2");
    expect(guard.violations).toEqual([]);
  } finally {
    fixture("stop");
  }
});
