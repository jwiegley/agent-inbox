// A real Pi's question through Pi's question bridge, answered from a paired browser (gateway/tests/question_fleet.py).
//
// A question of one choice, with nothing typed, no note and no skip, is answered at one tap (CC-222; John's J245 of
// 2026-12-20: "It should only need a click of "Allow once", on a button within the inbox list or the right-side
// entry."): hera gives its item its options, the row draws them as buttons and the item's screen as its answer bar,
// and a press is the answer of one option, under the device's hold with its Undo, which hera delivers through the
// bridge. pi-warden's question of a bash call is such a question, protected, Allow once and Deny. Since CC-226 (his
// J252 of 2026-12-21: "I want *any* poll question to always operate in the same, optimal fashion where the buttons are
// in the inbox and clicking an answer instantly begins sending it in the background and moves me then to the next
// item") so is a question of one choice that takes typed words too, as pi-ask-user's do by default: one tap sends its
// choice alone, and on the item's screen `Submit custom response` opens a box for his words alone, whose Send sends them
// (his word of the same day: "It asks for an option selection OR an explanatory text"). Any other question, and any
// series, is a form that is asked one question at a time, as any is (CC-245, CC-246; his J270 of 2026-12-23: "There
// should only be one approach here."): a series of questions of one choice is question-series.spec.ts's, and here is
// one of a question of several choices and one that only his words answer. The bridge's editor is `Answer with a note`
// alone, of the one question it stands on.
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { readEnv } from "./support/env";
import { answersListed, answersSent, answersTaken, atTheStream, boxes, holdTheRead } from "./support/wholeForm";
import { openForm } from "./support/fleet";
import { AT_ONCE_MS, dump, LIST_SETTLE_MS, listedIds, nextOf, onlyQuestions, option, ROW_START, ROW_WAIT_MS, SETTLE_MS, setVisibility, takeSelectReports, timeTheAdvance, waitedOut,
  WRITE_WAIT_MS } from "./support/page";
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

// The row of the fixture's question whose line is `ask` and that came after `before`, the ids the list held as the case
// began: a question that a case before left under the same words is no row of this one's.
async function newRowOf(page: Page, ask: string, before: readonly string[]): Promise<Locator> {
  const fresh = '[data-testid="row"][data-item]' + before.filter((id) => id !== "").map((id) => ':not([data-item="' + id + '"])').join("");
  const row = page.locator(fresh).filter({ hasText: ask });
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

// A call of two questions that no tap answers whole (the fixture's `mixed`, and `private`, the same of a Positron session): one that takes
// several of its options, with a note where he gives one, and one that only his words answer. It is asked one question at a time (CC-246;
// John's J270): the first by its boxes, whose Next goes on, or by the note's editor of that question alone; the second by the box of his
// words, which stands there at once, and whose Send sends both in the bridge's one write (J255: there is no Review step). Until CC-246 the
// bridge's editor asked both at once.
for (const mode of ["mixed", "private"]) {
  test(`Pi broker: ${mode} answer from a paired browser`, async ({ fresh, guard }, info) => {
    test.skip(!readEnv().fleet || !process.env.AGENT_INBOX_ASK_LIVE_EXT, "requires fixture fleet and managed Pi package");
    test.setTimeout(150_000);
    const phone = info.project.name.endsWith("-phone");
    const { page, seen } = await atTheStream(fresh, "broker");
    try {
      const before = await listedIds(page);
      fixture(mode);
      const row = await newRowOf(page, "Pick a sample", before);
      await expect(row.getByTestId("row-mark").first()).toHaveText("Question 1 of 2");
      await expect(row.getByTestId("row-options"), "a question that takes several has no button on its row").toHaveCount(0);
      await row.getByTestId("row-open").click({ position: ROW_START });
      const item = page.getByTestId("item"), step = page.getByTestId("panel-step"), editor = page.getByTestId("direct-questions"), box = page.getByTestId("direct-text");
      await expect(step).toHaveText("Question 1 of 2", { timeout: ROW_WAIT_MS });
      // Its boxes, and beside them what it allows: a skip and a note, and no words of his own.
      await expect.poll(() => boxes(page), { timeout: ROW_WAIT_MS }).toEqual([["1", false], ["2", false]]);
      await expect(page.getByTestId("skip-answer")).toBeVisible();
      for (const absent of ["custom-response", "direct-questions", "direct-text"]) await expect(page.getByTestId(absent), absent + " is not drawn").toHaveCount(0);
      if (mode === "private") {
        await expect(page.getByTestId("panel-question")).toContainText("private-probe-prompt");
        expect(await dump(page)).not.toContain("private-probe-");
      }
      await waitedOut(page, LIST_SETTLE_MS);
      await press(item.locator('[data-testid="check-row"][data-key="1"]'), phone);
      await press(item.getByTestId("bar-submit"), phone);
      // The second question, with the box of his words at once: no Cancel, there being no bar under it, and the skip.
      await expect(page.getByTestId("panel-question")).toHaveText("Sample notes");
      await expect(step).toHaveText("Question 2 of 2");
      await expect(box.getByRole("button")).toHaveText(["Skip this question", "Send to Pi"]);
      expect(await answersListed(page)).toEqual([["1. " + (mode === "private" ? "Pick a sample private-probe-prompt" : "Pick a sample"), "Alpha", true]]);
      // The question that came has the focus, as any form's, and not the box; R gives it, as at any question that only his words answer, and
      // Escape takes it away and stays on the item.
      const field = box.getByLabel(/Your answer/), id = String(await item.getAttribute("data-item"));
      await expect(page.getByTestId("panel-question")).toBeFocused();
      await page.keyboard.press("r");
      await expect(field).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(field).not.toBeFocused();
      await expect(item).toHaveAttribute("data-item", id);
      await expect(field, "the key that gave the focus typed nothing").toHaveValue("");
      // Back to the first by his answer, for a note: the box he checked is checked, and the note's editor opens on that choice.
      await waitedOut(page, LIST_SETTLE_MS);
      await press(page.getByTestId("review-answer"), phone);
      await expect(step).toHaveText("Question 1 of 2");
      expect(await boxes(page)).toEqual([["1", true], ["2", false]]);
      await waitedOut(page, LIST_SETTLE_MS);
      await press(page.getByTestId("answer-with-note"), phone);
      await expect(editor.getByRole("button")).toHaveText(["Alpha", "Beta", "Cancel", "Clear answers", "Next"]);
      await expect(editor.getByRole("button", { name: "Alpha" })).toHaveAttribute("aria-pressed", "true");
      await editor.getByRole("button", { name: "Beta" }).click();
      const note = mode === "private" ? "private-probe-comment" : "Both samples", text = mode === "private" ? "private-probe-answer\nLine two" : "Line one\nLine two";
      await editor.getByLabel(/Optional comment/).fill(note);
      await editor.getByTestId("send-direct").click();
      await expect(step).toHaveText("Question 2 of 2");
      await expect(page.getByTestId("review-answer")).toHaveText("Alpha, Beta \u00B7 " + note);
      await field.fill(text);
      expect(answersSent(seen), "choosing and typing send nothing").toHaveLength(0);
      if (mode === "private") expect(await dump(page)).not.toContain("private-probe-");
      await box.getByTestId("send-direct").click();
      await expect.poll(() => answersTaken(seen), { timeout: WRITE_WAIT_MS }).toEqual([202]);
      await expect.poll(() => fixture("result"), { timeout: 30_000, intervals: [2000] }).toContain(text);
      if (mode === "private") {
        await expect.poll(() => fixture("privacy"), { timeout: 30_000 }).toBe("recorded and withheld");
        expect(await dump(page)).not.toContain("private-probe-");
      }
      expect(answersSent(seen)).toHaveLength(1);
      expect(answersSent(seen)[0]).toMatchObject({ choice: null, path: "screen", form: { v: 1, answers: [{ choices: ["1", "2"], comment: note }, { text }] } });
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

// Opened from its row, a question of one is asked at once off the row's copy, before hera's answer to the item's read has come (CC-246): its
// options stand and nothing else was said, where `Answer at the terminal` stood until then, and a press is his answer, sent once the item is read.
test("Pi broker: a question of one choice stands at once while the item is read, and a press then is his answer", async ({ fresh, guard }, info) => {
  test.skip(!readEnv().fleet || !process.env.AGENT_INBOX_ASK_LIVE_EXT, "requires fixture fleet and managed Pi package");
  test.setTimeout(150_000);
  const phone = info.project.name.endsWith("-phone");
  const { page, seen } = await atTheStream(fresh, "broker");
  let release: () => void = () => undefined;
  try {
    const before = await listedIds(page);
    fixture("freeform");
    const row = await newRowOf(page, "Pick a sample", before);
    const read = await holdTheRead(page);
    release = read.release;
    await row.getByTestId("row-open").click({ position: ROW_START });
    await expect.poll(() => barOptions(page), { timeout: ROW_WAIT_MS }).toEqual([["Alpha", false, "1"], ["Beta", false, "2"]]);
    await expect(page.getByTestId("custom-response"), "what it allows beside them comes with the read").toHaveCount(0);
    await waitedOut(page, LIST_SETTLE_MS);
    await press(option(page, "2"), phone);
    expect(await read.bars(), "the bar was its options from the first").toEqual(expect.arrayContaining(["options"]));
    expect(await read.bars()).not.toContain("needsPane");
    await waitedOut(page, LIST_SETTLE_MS);
    expect(answersSent(seen), "nothing goes before the item is read").toHaveLength(0);
    release();
    await expect.poll(() => answersTaken(seen), { timeout: WRITE_WAIT_MS }).toEqual([202]);
    await expect.poll(() => fixture("result"), { timeout: RESULT_WAIT_MS, intervals: [2000] }).toContain("User answered: Beta");
    oneOptionSent(seen, "2");
    expect(guard.violations).toEqual([]);
  } finally {
    release();
    fixture("stop");
  }
});

// But a risky or protected one waits for that read, which brings what it decides: over pi-warden's question no Allow once is live, and none is
// drawn, before the call it asks about stands on the screen.
test("Pi broker: pi-warden's question has no button on its screen before the call it asks about is read", async ({ fresh, guard }, info) => {
  test.skip(!readEnv().fleet || !process.env.AGENT_INBOX_ASK_LIVE_EXT, "requires fixture fleet and managed Pi package");
  test.setTimeout(150_000);
  const phone = info.project.name.endsWith("-phone");
  const { page, seen } = await atTheStream(fresh, "broker");
  let release: () => void = () => undefined;
  try {
    fixture("warden");
    const row = await rowOf(page, WARDEN_ASK);
    const read = await holdTheRead(page);
    release = read.release;
    await row.getByTestId("row-open").click({ position: ROW_START });
    await expect(page.getByTestId("panel-question")).toHaveText(WARDEN_ASK);
    await waitedOut(page, LIST_SETTLE_MS);
    await expect(option(page, "1")).toHaveCount(0);
    await expect(page.getByTestId("direct-review")).toHaveCount(0);
    release();
    await expect.poll(() => barOptions(page), { timeout: ROW_WAIT_MS }).toEqual([["Allow once", true, "1"], ["Deny", true, "2"]]);
    await expect(page.getByTestId("direct-review")).toContainText(WARDEN_CALL);
    await waitedOut(page, LIST_SETTLE_MS);
    await press(option(page, "2"), phone);
    await expect.poll(() => answersTaken(seen), { timeout: WRITE_WAIT_MS }).toEqual([202]);
    await expect.poll(() => fixture("result"), { timeout: RESULT_WAIT_MS, intervals: [2000] }).toBe("denied and did not run");
    expect(guard.violations).toEqual([]);
  } finally {
    release();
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

// A question of one choice that also allows his typed words (the fixture's `freeform`: Alpha and Beta, and a typed answer),
// answered at one tap on its row (CC-226; J252): the row's buttons are its options, a tap answers it under the row's hold
// and Undo with that choice alone, and the item leaves the list at once. Submit custom response is no button of the row.
test("Pi broker: a question of one choice that takes typed words too is answered at one tap on its row", async ({ fresh, guard }, info) => {
  test.skip(!readEnv().fleet || !process.env.AGENT_INBOX_ASK_LIVE_EXT, "requires fixture fleet and managed Pi package");
  test.setTimeout(150_000);
  const phone = info.project.name.endsWith("-phone");
  const { page, seen } = await atTheStream(fresh, "broker");
  try {
    const before = await listedIds(page);
    fixture("freeform");
    const row = await newRowOf(page, "Pick a sample", before);
    await expect.poll(() => rowButtons(row), { timeout: ROW_WAIT_MS }).toEqual([["Alpha", "btn", "answer:1"], ["Beta", "btn", "answer:2"]]);
    await expect(row.getByText("Submit custom response"), "his typed words are the item screen's, and no button of the row").toHaveCount(0);
    await waitedOut(page, LIST_SETTLE_MS);
    await press(row.getByTestId("row-options").locator('[data-action="answer:2"]'), phone);
    await expect(page.getByTestId("strip-line")).toHaveText(/^Answered Beta \u00B7 /);
    await expect(page.getByTestId("strip-undo")).toBeVisible();
    await expect(row, "the item left the list while its answer is held").toHaveCount(0);
    await expect.poll(() => answersTaken(seen), { timeout: WRITE_WAIT_MS }).toEqual([202]);
    await expect.poll(() => fixture("result"), { timeout: RESULT_WAIT_MS, intervals: [2000] }).toContain("User answered: Beta");
    oneOptionSent(seen, "2");
    await expect(page.getByTestId("direct-questions"), "no editor was drawn").toHaveCount(0);
    expect(guard.violations).toEqual([]);
  } finally {
    fixture("stop");
  }
});

// A box that tells him to type words in the chat has them as a button after its own options, on its row and on its screen
// (CC-274; John's J281); a press answers the box with what comes next, and hera types the words once that turn is over.
test("Pi broker: words that a question asks him to type in the chat are a button after its options", async ({ fresh, guard }, info) => {
  test.skip(!readEnv().fleet || !process.env.AGENT_INBOX_ASK_LIVE_EXT, "requires fixture fleet and managed Pi package");
  test.setTimeout(150_000);
  const phone = info.project.name.endsWith("-phone");
  const { page, seen } = await atTheStream(fresh, "broker");
  try {
    const before = await listedIds(page);
    fixture("told");
    const row = await newRowOf(page, "Pick a sample", before);
    await expect.poll(() => rowButtons(row), { timeout: ROW_WAIT_MS }).toEqual([
      ["Alpha", "btn", "answer:1"], ["Beta", "btn", "answer:2"], ["Send: I approve the sample.", "btn", "answer:3"]]);
    await row.getByTestId("row-open").click({ position: ROW_START });
    await expect.poll(() => barOptions(page), { timeout: ROW_WAIT_MS }).toEqual([
      ["Alpha", false, "1"], ["Beta", false, "2"], ["Send: I approve the sample.", false, "3"]]);
    await waitedOut(page, LIST_SETTLE_MS);
    await press(page.locator('[data-testid="option"][data-key="3"]'), phone);
    await expect.poll(() => answersTaken(seen), { timeout: WRITE_WAIT_MS }).toEqual([202]);
    await expect.poll(() => fixture("result"), { timeout: RESULT_WAIT_MS, intervals: [2000] })
      .toContain("User answered: I will send it as a chat message. Please end this turn and wait for it.");
    oneOptionSent(seen, "3");
    expect(guard.violations).toEqual([]);
  } finally {
    fixture("stop");
  }
});

// The same question answered at one tap on its screen: its answer bar of its options, Submit custom response after them,
// and no editor; a press sends the choice alone, under the hold and its Undo, and the screen goes on at once to the
// list's top row, as from any answer (J104, J223), while the answer is still held. dev-menu's question stands in the
// list for it to go to.
test("Pi broker: a question of one choice that takes typed words too is answered at one tap on its screen, which goes on", async ({ fresh, guard, browserName }, info) => {
  test.skip(!readEnv().fleet || !process.env.AGENT_INBOX_ASK_LIVE_EXT, "requires fixture fleet and managed Pi package");
  test.setTimeout(150_000);
  const { page, seen } = await atTheStream(fresh, "broker");
  try {
    openForm("dev-menu");
    const before = await listedIds(page);
    fixture("freeform");
    const row = await newRowOf(page, "Pick a sample", before);
    await onlyQuestions(page);
    await expect(row).toHaveCount(1);
    const id = await row.getAttribute("data-item");
    if (id === null) throw new Error("the question's row names no item");
    await expect.poll(async () => nextOf(await listedIds(page), id), { message: "another question stands in the list", timeout: ROW_WAIT_MS }).not.toBeNull();
    await waitedOut(page, LIST_SETTLE_MS);
    const follows = nextOf(await listedIds(page), id);
    await row.getByTestId("row-open").click({ position: ROW_START });
    const item = page.getByTestId("item");
    await expect(item).toHaveAttribute("data-item", id);
    await expect(item).toHaveAttribute("data-bar", "options", { timeout: ROW_WAIT_MS });
    await expect.poll(() => barOptions(page), { timeout: ROW_WAIT_MS }).toEqual([["Alpha", false, "1"], ["Beta", false, "2"]]);
    await expect(page.getByTestId("custom-response")).toHaveText("Submit custom response");
    for (const absent of ["direct-questions", "direct-text", "review-direct", "send-direct", "answer-with-note", "skip-answer"])
      await expect(page.getByTestId(absent), absent + " is not drawn").toHaveCount(0);
    await expect(option(page, "2")).toBeEnabled();
    const took = await timeTheAdvance(page, id);
    await option(page, "2").click();
    // At the press the screen shows the list's top row, while the strip holds the answer with its Undo: it is sent in the background.
    await expect(item, "the screen went on from the question at the press").toHaveAttribute("data-item", String(follows));
    await expect(page.getByTestId("strip-line")).toHaveText(/^Answered Beta \u00B7 /);
    await expect(page.getByTestId("strip-undo")).toBeVisible();
    const ms = await took();
    console.log("measured [" + info.project.name + "] a bridge question that takes typed words: the next item " + String(ms) + " ms after the click");
    expect(ms, "the next item stood on screen after the click").not.toBeNull();
    expect(ms ?? AT_ONCE_MS, "milliseconds from the click to the next item").toBeLessThan(AT_ONCE_MS);
    await expect.poll(() => answersTaken(seen), { timeout: WRITE_WAIT_MS }).toEqual([202]);
    await expect.poll(() => fixture("result"), { timeout: RESULT_WAIT_MS, intervals: [2000] }).toContain("User answered: Beta");
    oneOptionSent(seen, "2");
    await expect(item, "and it stays where the press took it").toHaveAttribute("data-item", String(follows));
    // The filter was drawn once: WebKit's own reports of its two selects are taken out of the guard (support/page.ts).
    await takeSelectReports(guard, browserName, 1);
    expect(guard.violations).toEqual([]);
  } finally {
    fixture("stop");
  }
});

// CC-278, John's J282, on the phone projects: the box of `Submit custom response` has the focus inside his very tap, which is what raises an iPhone's
// keyboard; its type is a field's, 16 px, under which iOS would zoom the page and leave it so; and the page put away, which draws the box anew,
// leaves the new one without the focus, for his next tap to give.
test("Pi broker: on a phone Submit custom response gives its box the focus inside the tap and never while the page is hidden", async ({ fresh, guard }, info) => {
  test.skip(!readEnv().fleet || !process.env.AGENT_INBOX_ASK_LIVE_EXT, "requires fixture fleet and managed Pi package");
  test.skip(!info.project.name.endsWith("-phone"), "the phone projects: a keyboard on the screen");
  test.setTimeout(150_000);
  const { page } = await atTheStream(fresh, "broker");
  try {
    const before = await listedIds(page);
    fixture("freeform");
    await (await newRowOf(page, "Pick a sample", before)).getByTestId("row-open").click({ position: ROW_START });
    const control = page.getByTestId("custom-response"), field = page.getByTestId("direct-text").getByLabel(/Your answer/);
    await expect(control).toBeEnabled({ timeout: ROW_WAIT_MS });
    // The task after the click's own: whatever the page did inside the tap is done by then, and nothing that waits for a frame is.
    await page.evaluate(() => {
      Reflect.set(window, "__focusedBy", []);
      document.addEventListener("focusin", (event) => (Reflect.get(window, "__focusedBy") as unknown[]).push([(event.target as Element).tagName, document.visibilityState]));
      document.addEventListener("click", () => {
        const channel = new MessageChannel();
        channel.port1.onmessage = () => Reflect.set(window, "__afterClick", document.activeElement?.tagName);
        channel.port2.postMessage(null);
      }, { capture: true, once: true });
    });
    await control.tap();
    await expect(field).toBeFocused();
    // Written once, by the task after the click's, which may come after the test's own look.
    await expect.poll(() => page.evaluate(() => Reflect.get(window, "__afterClick") as unknown), { message: "what has the focus as the click's task ends" }).toBe("TEXTAREA");
    expect(await field.evaluate((element) => getComputedStyle(element).fontSize)).toBe("16px");
    await setVisibility(page, "hidden");
    await waitedOut(page, SETTLE_MS);
    await setVisibility(page, "visible");
    await waitedOut(page, SETTLE_MS);
    await expect(field).toBeVisible();
    await expect(field).not.toBeFocused();
    const taken = await page.evaluate(() => (Reflect.get(window, "__focusedBy") as [string, string][]).filter(([tag]) => tag === "TEXTAREA"));
    expect(taken.map(([, visibility]) => visibility), "the focus was given once, by his tap").toEqual(["visible"]);
    await field.tap();
    await expect(field).toBeFocused();
    await page.keyboard.type("Gamma");
    await page.getByTestId("send-direct").tap();
    await expect.poll(() => fixture("result"), { timeout: RESULT_WAIT_MS, intervals: [2000] }).toContain("Gamma");
    expect(guard.violations).toEqual([]);
  } finally {
    fixture("stop");
  }
});

// The same question answered in his own words (John's word of 2026-12-21: "Only if I select the "Submit custom response"
// button should I then receive a text box in which to give that response and submit it."): the press puts the box of his
// words in the answer bar's place, a field, Cancel and Send and nothing else, its field taking the focus; Send sends his
// words alone, at once, under the hold and its Undo, with no Review (J255), and the screen goes on as from any answer.
test("Pi broker: Submit custom response sends his own words alone from a box with Cancel and Send and nothing else", async ({ fresh, guard }, info) => {
  test.skip(!readEnv().fleet || !process.env.AGENT_INBOX_ASK_LIVE_EXT, "requires fixture fleet and managed Pi package");
  test.setTimeout(150_000);
  const phone = info.project.name.endsWith("-phone");
  const { page, seen } = await atTheStream(fresh, "broker");
  try {
    const before = await listedIds(page);
    fixture("freeform");
    const row = await newRowOf(page, "Pick a sample", before);
    const id = await row.getAttribute("data-item");
    await row.getByTestId("row-open").click({ position: ROW_START });
    const item = page.getByTestId("item");
    await expect(item).toHaveAttribute("data-bar", "options", { timeout: ROW_WAIT_MS });
    await expect.poll(() => barOptions(page), { timeout: ROW_WAIT_MS }).toEqual([["Alpha", false, "1"], ["Beta", false, "2"]]);
    await expect(page.getByTestId("direct-text"), "no box until he asks for it").toHaveCount(0);
    const control = page.getByTestId("custom-response");
    await expect(control).toBeEnabled();
    await press(control, phone);
    const box = page.getByTestId("direct-text");
    await expect(box).toBeVisible();
    const field = box.getByLabel(/Your answer/);
    await expect(field, "the box's field takes the focus").toBeFocused();
    // The box stands in the bar's place: its field, Cancel and Send and nothing else, no option to tick and no Review.
    await expect(page.getByTestId("option"), "no answer bar under the box").toHaveCount(0);
    await expect(box.getByRole("button")).toHaveText(["Cancel", "Send to Pi"]);
    for (const absent of ["direct-questions", "review-direct", "custom-response"]) await expect(page.getByTestId(absent), absent + " is not drawn").toHaveCount(0);
    const send = box.getByTestId("send-direct");
    await expect(send, "no words yet").toBeDisabled();
    const words = "Gamma, as I said in the plan";
    await field.fill(words);
    expect(answersSent(seen), "typing sends nothing").toHaveLength(0);
    await press(send, phone);
    await expect.poll(() => answersTaken(seen), { timeout: WRITE_WAIT_MS }).toEqual([202]);
    await expect(page.getByTestId("strip-undo")).toBeVisible();
    await expect(item, "the screen went on from the question").not.toHaveAttribute("data-item", String(id));
    await expect.poll(() => fixture("result"), { timeout: RESULT_WAIT_MS, intervals: [2000] }).toContain(words);
    const sent = answersSent(seen);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ choice: null, path: "screen", outbox: false, form: { v: 1, answers: [{ text: words }] } });
    expect((sent[0] as { form: { answers: unknown[] } }).form.answers, "his words alone: no choice, no note").toEqual([{ text: words }]);
    expect(guard.violations).toEqual([]);
  } finally {
    fixture("stop");
  }
});

// Cancel under the box of his words (the second round of CC-226): the answer bar comes back in the box's place, its options
// and Submit custom response, and nothing is sent; the box comes again empty at a press; and an option then answers at a
// tap with that choice alone, as ever.
test("Pi broker: Cancel under Submit custom response brings the options back and sends nothing", async ({ fresh, guard }, info) => {
  test.skip(!readEnv().fleet || !process.env.AGENT_INBOX_ASK_LIVE_EXT, "requires fixture fleet and managed Pi package");
  test.setTimeout(150_000);
  const phone = info.project.name.endsWith("-phone");
  const { page, seen } = await atTheStream(fresh, "broker");
  try {
    const before = await listedIds(page);
    fixture("freeform");
    const row = await newRowOf(page, "Pick a sample", before);
    await row.getByTestId("row-open").click({ position: ROW_START });
    const item = page.getByTestId("item");
    await expect(item).toHaveAttribute("data-bar", "options", { timeout: ROW_WAIT_MS });
    await expect.poll(() => barOptions(page), { timeout: ROW_WAIT_MS }).toEqual([["Alpha", false, "1"], ["Beta", false, "2"]]);
    await press(page.getByTestId("custom-response"), phone);
    const box = page.getByTestId("direct-text");
    await box.getByLabel(/Your answer/).fill("Gamma, after all");
    await expect(page.getByTestId("option"), "no answer bar under the box").toHaveCount(0);
    await press(box.getByTestId("cancel-direct"), phone);
    // The bar is back in the box's place, its options and its control, and nothing was sent.
    await expect(box).toHaveCount(0);
    await expect.poll(() => barOptions(page), { timeout: ROW_WAIT_MS }).toEqual([["Alpha", false, "1"], ["Beta", false, "2"]]);
    await expect(page.getByTestId("custom-response")).toBeVisible();
    await waitedOut(page, LIST_SETTLE_MS);
    expect(answersSent(seen), "Cancel sends nothing").toHaveLength(0);
    // The box comes again at a press, empty, and goes again at its Cancel.
    await press(page.getByTestId("custom-response"), phone);
    await expect(box.getByLabel(/Your answer/), "the words went with the box").toHaveValue("");
    await press(box.getByTestId("cancel-direct"), phone);
    await expect(box).toHaveCount(0);
    // An option of the bar answers at a tap as ever: that choice alone.
    await press(option(page, "2"), phone);
    await expect.poll(() => answersTaken(seen), { timeout: WRITE_WAIT_MS }).toEqual([202]);
    await expect.poll(() => fixture("result"), { timeout: RESULT_WAIT_MS, intervals: [2000] }).toContain("User answered: Beta");
    oneOptionSent(seen, "2");
    expect(guard.violations).toEqual([]);
  } finally {
    fixture("stop");
  }
});

// CC-236 (John's J253 and J256): the box of his words is kept and answered by the keyboard as the Reply's sheet is (J115).
// Escape lets the box go, and he stays on the item, his words kept for the box's next coming; a second Escape goes back.
// Cmd-Return (or Ctrl-Return) in the box sends his words.
test("Pi broker: Escape lets the box of his words go and keeps them, a second Escape goes back, and the send key sends them", async ({ fresh, guard }, info) => {
  test.skip(!readEnv().fleet || !process.env.AGENT_INBOX_ASK_LIVE_EXT, "requires fixture fleet and managed Pi package");
  test.setTimeout(150_000);
  const phone = info.project.name.endsWith("-phone");
  const { page, seen } = await atTheStream(fresh, "broker");
  try {
    const before = await listedIds(page);
    fixture("freeform");
    const row = await newRowOf(page, "Pick a sample", before);
    const id = String(await row.getAttribute("data-item"));
    await row.getByTestId("row-open").click({ position: ROW_START });
    const item = page.getByTestId("item");
    await expect(item).toHaveAttribute("data-item", id, { timeout: ROW_WAIT_MS });
    await expect.poll(() => barOptions(page), { timeout: ROW_WAIT_MS }).toEqual([["Alpha", false, "1"], ["Beta", false, "2"]]);
    const at = page.url();
    await press(page.getByTestId("custom-response"), phone);
    const box = page.getByTestId("direct-text"), field = box.getByLabel(/Your answer/);
    await expect(field).toBeFocused();
    const words = "Gamma, kept through Escape";
    await field.fill(words + " ");
    // Escape: the box goes, the bar comes back, and he is still on the item; nothing was sent.
    await page.keyboard.press("Escape");
    await expect(box).toHaveCount(0);
    await expect(page.getByTestId("custom-response")).toBeVisible();
    await expect(item).toHaveAttribute("data-item", id);
    expect(page.url(), "the first Escape does not go back").toBe(at);
    // A second Escape goes back, as ever.
    await page.keyboard.press("Escape");
    await expect.poll(() => page.url(), { timeout: WRITE_WAIT_MS }).not.toBe(at);
    expect(answersSent(seen), "Escape sends nothing").toHaveLength(0);
    // The item again: the box comes back with his words.
    const again = page.locator('[data-testid="row"][data-item="' + id + '"]');
    await again.getByTestId("row-open").click({ position: ROW_START });
    await expect(item).toHaveAttribute("data-item", id, { timeout: ROW_WAIT_MS });
    await waitedOut(page, LIST_SETTLE_MS);
    await press(page.getByTestId("custom-response"), phone);
    await expect(field, "his words were kept, as he typed them").toHaveValue(words + " ");
    await field.focus();
    // The send key sends them, trimmed.
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect.poll(() => answersTaken(seen), { timeout: WRITE_WAIT_MS }).toEqual([202]);
    await expect.poll(() => fixture("result"), { timeout: RESULT_WAIT_MS, intervals: [2000] }).toContain(words);
    expect(answersSent(seen)[0]).toMatchObject({ choice: null, path: "screen", form: { v: 1, answers: [{ text: words }] } });
    expect(guard.violations).toEqual([]);
  } finally {
    fixture("stop");
  }
});

// CC-236: Return in the box sends his words, Shift-Return makes a line break in them, and a space after the last word, which
// an iPhone's keyboard puts there by itself, keeps nothing from going: they are sent trimmed. His Undo of them sent brings
// the item back with his words still in the box, as he typed them, when he opens it again. Cancel then drops them.
test("Pi broker: Return sends the box of his words, and after his Undo the box still holds them", async ({ fresh, guard }, info) => {
  test.skip(!readEnv().fleet || !process.env.AGENT_INBOX_ASK_LIVE_EXT, "requires fixture fleet and managed Pi package");
  test.setTimeout(150_000);
  const phone = info.project.name.endsWith("-phone");
  const { page, seen } = await atTheStream(fresh, "broker");
  try {
    const before = await listedIds(page);
    fixture("freeform");
    const row = await newRowOf(page, "Pick a sample", before);
    const id = String(await row.getAttribute("data-item"));
    await row.getByTestId("row-open").click({ position: ROW_START });
    const item = page.getByTestId("item");
    await expect(item).toHaveAttribute("data-item", id, { timeout: ROW_WAIT_MS });
    await expect.poll(() => barOptions(page), { timeout: ROW_WAIT_MS }).toEqual([["Alpha", false, "1"], ["Beta", false, "2"]]);
    await press(page.getByTestId("custom-response"), phone);
    const box = page.getByTestId("direct-text"), field = box.getByLabel(/Your answer/);
    await expect(field).toBeFocused();
    await expect(field).toHaveAttribute("enterkeyhint", "send");
    await field.pressSequentially("Gamma");
    await page.keyboard.press("Shift+Enter");
    await field.pressSequentially("then Delta ");
    const words = "Gamma\nthen Delta";
    await expect(field).toHaveValue(words + " ");
    expect(answersSent(seen), "Shift-Return sends nothing").toHaveLength(0);
    await page.keyboard.press("Enter");
    await expect.poll(() => answersTaken(seen), { timeout: WRITE_WAIT_MS }).toEqual([202]);
    expect(answersSent(seen)[0]).toMatchObject({ choice: null, form: { v: 1, answers: [{ text: words }] } });
    // His Undo, within the hold: the item is back, and the box at its press holds his words.
    await page.getByTestId("strip-undo").click();
    await expect(item).toHaveAttribute("data-item", id, { timeout: WRITE_WAIT_MS });
    await expect(page.getByTestId("custom-response")).toBeEnabled({ timeout: WRITE_WAIT_MS });
    await waitedOut(page, LIST_SETTLE_MS);
    await press(page.getByTestId("custom-response"), phone);
    await expect(field, "his words came back with the item").toHaveValue(words + " ");
    // Cancel drops them: the box comes again empty.
    await press(box.getByTestId("cancel-direct"), phone);
    await expect(box).toHaveCount(0);
    await waitedOut(page, LIST_SETTLE_MS);
    await press(page.getByTestId("custom-response"), phone);
    await expect(field, "Cancel dropped them").toHaveValue("");
    await press(box.getByTestId("cancel-direct"), phone);
    await waitedOut(page, LIST_SETTLE_MS);
    // An option answers it, and that is what Pi hears: the undone words never went.
    await press(option(page, "1"), phone);
    await expect.poll(() => answersTaken(seen), { timeout: WRITE_WAIT_MS }).toEqual([202, 202]);
    await expect.poll(() => fixture("result"), { timeout: RESULT_WAIT_MS, intervals: [2000] }).toContain("User answered: Alpha");
    expect(guard.violations).toEqual([]);
  } finally {
    fixture("stop");
  }
});

// CC-236: a tap on a Pi poll's row while the page is only on its way to hera, its first sync held back as a phone's
// network holds it, waits for the arrival and is sent, as any other question's tap is (app/arrival.ts). The row's copy
// lacks the bridge's block, so the item is read whole first; until CC-236 that read refused at once with `Offline:
// answer it when hera is reachable.`, and the tap was lost. The sync is held until the press is made and said to wait.
test("Pi broker: a tap on a Pi poll's row while the page arrives waits and is sent", async ({ fresh, guard }, info) => {
  test.skip(!readEnv().fleet || !process.env.AGENT_INBOX_ASK_LIVE_EXT, "requires fixture fleet and managed Pi package");
  test.setTimeout(150_000);
  const phone = info.project.name.endsWith("-phone");
  const { page, seen } = await atTheStream(fresh, "broker");
  let release: () => void = () => undefined;
  try {
    const before = await listedIds(page);
    fixture("single");
    const row = await newRowOf(page, "Pick a sample", before);
    const id = String(await row.getAttribute("data-item"));
    await expect.poll(() => rowButtons(row), { timeout: ROW_WAIT_MS }).toEqual([["Alpha", "btn", "answer:1"], ["Beta", "btn", "answer:2"]]);
    // A new document whose syncs are held: the row is drawn from the cache, and the page is not live.
    const pressed = new Promise<void>((resolve) => { release = resolve; });
    await page.route("**/v1/sync*", async (route) => {
      await pressed;
      await route.continue();
    });
    await page.reload({ waitUntil: "domcontentloaded" });
    const beta = page.locator('[data-testid="row"][data-item="' + id + '"]').getByTestId("row-options").locator('[data-action="answer:2"]');
    await expect(beta).toBeEnabled({ timeout: ROW_WAIT_MS });
    await waitedOut(page, LIST_SETTLE_MS); // a list that has just been drawn takes no press (Firefox was quick enough to meet it)
    await press(beta, phone);
    await expect(page.getByTestId("strip-line")).toHaveText(/^Waiting for hera \u00B7 Beta \u00B7 /);
    expect(answersSent(seen), "nothing goes while the page is on its way").toHaveLength(0);
    release();
    await expect.poll(() => answersTaken(seen), { timeout: WRITE_WAIT_MS }).toEqual([202]);
    await expect.poll(() => fixture("result"), { timeout: RESULT_WAIT_MS, intervals: [2000] }).toContain("User answered: Beta");
    oneOptionSent(seen, "2");
    expect(guard.violations).toEqual([]);
  } finally {
    release();
    fixture("stop");
  }
});

// CC-236: over the session's chat, the pinned panel of a Pi question offers its options and no Submit custom response,
// Answer with a note or Skip this question, none of which a pinned panel answers: they are its own screen's, as a
// steward's More is. Until CC-236 they were drawn there, and did nothing.
test("Pi broker: a Pi question pinned over its session's chat draws no control that does nothing there", async ({ fresh, guard }) => {
  test.skip(!readEnv().fleet || !process.env.AGENT_INBOX_ASK_LIVE_EXT, "requires fixture fleet and managed Pi package");
  test.setTimeout(150_000);
  const { page } = await atTheStream(fresh, "broker");
  try {
    const before = await listedIds(page);
    fixture("freeform");
    const row = await newRowOf(page, "Pick a sample", before);
    const id = String(await row.getAttribute("data-item"));
    await row.getByTestId("row-open").click({ position: ROW_START });
    const item = page.getByTestId("item");
    await expect(item).toHaveAttribute("data-item", id, { timeout: ROW_WAIT_MS });
    await expect(page.getByTestId("custom-response"), "its own screen offers it").toBeVisible({ timeout: ROW_WAIT_MS });
    await page.getByTestId("item-menu").click();
    await page.getByTestId("menu-chat").click();
    const pinned = page.locator('[data-testid="pinned"][data-item="' + id + '"]');
    await expect(pinned).toBeVisible({ timeout: WRITE_WAIT_MS });
    await expect(pinned.getByTestId("option")).toHaveCount(2);
    for (const dead of ["custom-response", "answer-with-note", "skip-answer"]) await expect(pinned.getByTestId(dead), dead).toHaveCount(0);
    expect(guard.violations).toEqual([]);
  } finally {
    fixture("stop");
  }
});
