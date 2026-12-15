// A form answered whole (C8.30; J221, the owner's choice of 2026-12-14: "The
// page gets all of a form's questions up front: you tap through them with no
// wait, and one Submit sends them all in the background while you go on to
// the next item, with one Undo for the whole form"), in a browser, against
// the fixture fleet, in a phone's engine and a desktop's (CC-189).
//
// The form is dev-approve's own call of two questions (`dev-fleet own-call
// --choice-form`; support/wholeForm.ts), which hera serves as one item that
// says both. Each case pairs a device of its own, under a hold of HOLD_S,
// and takes the session away at its end:
// - the form from its row to its answers entered: the row answers nothing
//   and opens the item; each question that follows a press stands on screen
//   within NEXT_QUESTION_MS of the click, by the page's own clock, with
//   nothing sent; the page's review lists what he chose; Submit is one
//   write that names both answers, the screen leaves the form at that
//   press, the strip says so with its Undo, hera records it, and the pane
//   says what was chosen;
// - going back from the review to change an answer, and Undo inside the
//   hold: the form is back at its review with his answers, and nothing was
//   typed into the pane;
// - a page loaded anew in the middle begins the form again.
import type { Page } from "@playwright/test";
import { formStep } from "../src/core/lines";
import { expect, test } from "./fixtures";
import { readEnv } from "./support/env";
import { endOwnCall, ownCall, paneText } from "./support/fleet";
import { backToTheStream, HOLD_S, member, option, RECORDED_WAIT_MS, ROW_START, ROW_WAIT_MS, SETTLE_MS, waitedOut, WRITE_WAIT_MS } from "./support/page";
import { answersSent, answersTaken, atTheStream, BANNER_ASK, BANNERS, boxes, ENTERED_MS, NEXT_QUESTION_MS, NOTES, NOTES_ASK, OWN, ownRows, reviewed, REVIEW_ASK, SUBMIT, timeTheQuestion }
  from "./support/wholeForm";

// How long a case may take: hera's reading of the call, the page's waits, the answers' entering, and the fleet's taking the session away.
const FORM_TEST_MS = 240_000;
// How long nothing more is sent after a press, before the case says that there was nothing.
const NOTHING_SENT_MS = 1_500;
// The steps of the fleet's form: its two questions and the review.
const STEPS = 3;

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

// The fleet's form is asked, and its row opened: the item's id. The row says the form's step, offers no answer, and a press on it opens the item.
async function openTheForm(page: Page): Promise<string> {
  ownCall({ choice: "form" });
  const row = ownRows(page);
  await expect(row, "hera reads the call, and its item is a row").toHaveCount(1, { timeout: ROW_WAIT_MS });
  const id = (await row.getAttribute("data-item")) ?? "";
  await expect(row.getByTestId("row-line")).toHaveText(NOTES_ASK);
  await expect(row.getByTestId("row-mark").first()).toHaveText(formStep(1, STEPS, false));
  await expect(row.locator('[data-testid="row-action"][data-action^="answer:"]'), "the row offers no answer").toHaveCount(0);
  await expect(row.getByTestId("row-options"), "the row has no option's button").toHaveCount(0);
  await row.getByTestId("row-open").click({ position: ROW_START });
  await expect(page.getByTestId("item"), "the row opened the form's item").toHaveAttribute("data-item", id);
  await expect(page.getByTestId("panel-question")).toHaveText(NOTES_ASK);
  await expect(page.getByTestId("panel-step")).toHaveText(formStep(1, STEPS, false));
  return id;
}

// On the form's first question, the boxes of `keys` are checked and its Next pressed; the second question then stands. The time from the click to it, in the page.
async function answerTheBoxes(page: Page, keys: readonly string[]): Promise<number | null> {
  const item = page.getByTestId("item"), next = item.getByTestId("bar-submit");
  await waitedOut(page, SETTLE_MS);
  for (const key of keys) await item.locator('[data-testid="check-row"][data-key="' + key + '"]').click();
  await expect(next).toHaveText("Next " + String(keys.length));
  await expect(next).toBeEnabled();
  const took = await timeTheQuestion(page);
  await next.click();
  await expect(page.getByTestId("panel-question"), "the form's second question, on the same screen").toHaveText(BANNER_ASK);
  return took();
}

// On the form's second question, the option `key` is tapped; the review then stands. The time from the click to it, in the page.
async function answerTheBanner(page: Page, key: string): Promise<number | null> {
  await expect(page.getByTestId("panel-step")).toHaveText(formStep(2, STEPS, false));
  await expect(page.getByTestId("item").getByTestId("option")).toHaveText(BANNERS.map(([, label]) => new RegExp(label)));
  await expect(option(page, key)).toBeEnabled();
  const took = await timeTheQuestion(page);
  await option(page, key).click();
  await expect(page.getByTestId("panel-question"), "the page's review of the form").toHaveText(REVIEW_ASK);
  return took();
}

test("aWholeFormIsAnsweredOnItsScreenWithEachQuestionAtOnceAndOneSubmit", async ({ fresh, guard }, info) => {
  test.setTimeout(FORM_TEST_MS);
  const { page, seen } = await atTheStream(fresh, "form-whole");
  try {
    const id = await openTheForm(page);
    const formsScreen = page.locator('[data-testid="item"][data-item="' + id + '"]');
    expect(await boxes(page), "the first question's boxes").toEqual(NOTES.map(([key]) => [key, false]));

    // The boxes' Next: the second question stands on the same screen at once, and nothing was sent.
    const second = await answerTheBoxes(page, ["2", "3"]);
    console.log("measured [" + info.project.name + "] a whole form: its second question " + String(second) + " ms after the click on Next");
    expect(second, "the second question stood on screen after the click on Next").not.toBeNull();
    expect(second ?? NEXT_QUESTION_MS, "milliseconds from the click on Next to the second question").toBeLessThan(NEXT_QUESTION_MS);
    await expect(formsScreen, "the screen stayed on the form").toHaveCount(1);
    await expect(page.getByTestId("bar-changed")).toHaveCount(0);
    await expect(page.getByTestId("item").getByTestId("bar-checks"), "the second question has no box").toHaveCount(0);

    // Its option: the review stands at once, the page's own, and still nothing was sent.
    const review = await answerTheBanner(page, "2");
    console.log("measured [" + info.project.name + "] a whole form: its review " + String(review) + " ms after the click on the second question's option");
    expect(review, "the review stood on screen after the click on the option").not.toBeNull();
    expect(review ?? NEXT_QUESTION_MS, "milliseconds from the click on the option to the review").toBeLessThan(NEXT_QUESTION_MS);
    await expect(page.getByTestId("panel-step")).toHaveText(formStep(STEPS, STEPS, true));
    expect(await reviewed(page), "the review lists each question with what he chose").toEqual([["1. " + NOTES_ASK, "Beta ledger, Gamma index", true], ["2. " + BANNER_ASK, "Striped", true]]);
    const submit = page.getByTestId("item").getByTestId("option");
    await expect(submit).toHaveText([new RegExp(SUBMIT)]);
    await expect(submit).toHaveClass(/btn--primary/);
    await page.waitForTimeout(NOTHING_SENT_MS);
    expect(answersSent(seen), "nothing was sent while he answered").toEqual([]);

    // Submit: the screen leaves the form at the press, the strip says the one write with its Undo, and hera takes it.
    await expect(submit).toBeEnabled();
    await submit.click();
    await expect(formsScreen, "the screen went on from the form at his Submit").toHaveCount(0);
    await expect(page.getByTestId("strip-line")).toHaveText(new RegExp("^Submitting answers \u00B7 " + OWN));
    await expect(page.getByTestId("strip-undo")).toBeVisible();
    await expect.poll(() => answersTaken(seen), { message: "hera's word on the form's one write", timeout: WRITE_WAIT_MS }).toEqual([202]);
    const sent = answersSent(seen)[0], form = member(sent, "form");
    expect([member(sent, "choice"), "choices" in Object(sent), member(sent, "condition"), member(sent, "outbox"), member(sent, "path")], "the body beside its form")
      .toEqual([null, false, null, false, "screen"]);
    expect([member(form, "from"), member(form, "answers")], "the form's answers, from its first step").toEqual([1, [{ choices: ["2", "3"] }, { choice: "2" }]]);
    expect(String(member(form, "digest")), "the form's own digest").toMatch(/^[0-9a-f]{64}$/);

    // hera enters them in the pane's dialog and submits its review: her receipt on the strip, and the pane saying both answers.
    await expect(page.getByTestId("strip-line")).toHaveText(/Recorded$/, { timeout: HOLD_S * 1_000 + RECORDED_WAIT_MS + ENTERED_MS });
    await expect.poll(() => paneText(OWN), { message: "the pane says what was chosen", timeout: ENTERED_MS }).toContain("Noted: Beta ledger, Gamma index; Striped.");
    expect(answersSent(seen).length, "one write for the whole form").toBe(1);
    // The form is answered, and is no row any more.
    if (!(await page.getByTestId("stream").isVisible())) await backToTheStream(page);
    await expect(page.locator('[data-testid="row"][data-item="' + id + '"]'), "the form's row, its answers recorded").toHaveCount(0, { timeout: ROW_WAIT_MS });
    expect(guard.violations).toEqual([]);
  } finally {
    endOwnCall();
  }
});

test("anAnswerIsChangedFromTheReviewAndUndoBringsTheFormBackWithHisAnswers", async ({ fresh }, info) => {
  test.setTimeout(FORM_TEST_MS);
  const { page, seen } = await atTheStream(fresh, "form-undo");
  try {
    const id = await openTheForm(page);
    await answerTheBoxes(page, ["1"]);
    await answerTheBanner(page, "1");
    expect(await reviewed(page)).toEqual([["1. " + NOTES_ASK, "Alpha notes", true], ["2. " + BANNER_ASK, "Plain", true]]);

    // A press on his first answer goes back to its question, the box as he had it; another box and Next return to the review.
    const answer = page.locator('[data-testid="review-answer"][data-question="1"]');
    await expect(answer).toBeEnabled();
    const back = await timeTheQuestion(page);
    await answer.click();
    await expect(page.getByTestId("panel-question"), "back at the first question").toHaveText(NOTES_ASK);
    console.log("measured [" + info.project.name + "] a whole form: back at its first question " + String(await back()) + " ms after the click on the listed answer");
    expect(await back() ?? NEXT_QUESTION_MS, "milliseconds from the click on the listed answer to its question").toBeLessThan(NEXT_QUESTION_MS);
    expect(await boxes(page), "the boxes as he had checked them").toEqual([["1", true], ["2", false], ["3", false]]);
    await waitedOut(page, SETTLE_MS);
    await page.getByTestId("item").locator('[data-testid="check-row"][data-key="3"]').click();
    await page.getByTestId("item").getByTestId("bar-submit").click();
    await expect(page.getByTestId("panel-question"), "the review again").toHaveText(REVIEW_ASK);
    expect(await reviewed(page)).toEqual([["1. " + NOTES_ASK, "Alpha notes, Gamma index", true], ["2. " + BANNER_ASK, "Plain", true]]);
    expect(answersSent(seen), "nothing was sent while he answered").toEqual([]);

    // Submit, and Undo inside the hold: hera cancels the hold, and types nothing.
    const submit = page.getByTestId("item").getByTestId("option");
    await expect(submit).toBeEnabled();
    await submit.click();
    await expect(page.locator('[data-testid="item"][data-item="' + id + '"]'), "the screen went on from the form at his Submit").toHaveCount(0);
    await expect.poll(() => answersTaken(seen), { message: "hera's word on the form's one write", timeout: WRITE_WAIT_MS }).toEqual([202]);
    await page.getByTestId("strip-undo").click();
    await expect.poll(() => seen.responses("DELETE", "").filter((one) => one.status === 200).length, { message: "hera cancelled the hold", timeout: WRITE_WAIT_MS }).toBe(1);
    // The form is back, a row of the list where the list stands alone, and at its review with what he chose.
    const row = page.locator('[data-testid="row"][data-item="' + id + '"]');
    if (await page.getByTestId("stream").isVisible() && !(await page.locator('[data-testid="item"][data-item="' + id + '"]').isVisible())) {
      await expect(row, "the form is a row again").toHaveCount(1, { timeout: ROW_WAIT_MS });
      await row.getByTestId("row-open").click({ position: ROW_START });
    }
    await expect(page.getByTestId("item"), "the form's screen again").toHaveAttribute("data-item", id, { timeout: ROW_WAIT_MS });
    await expect(page.getByTestId("panel-question"), "at its review").toHaveText(REVIEW_ASK, { timeout: ROW_WAIT_MS });
    expect(await reviewed(page), "with his answers").toEqual([["1. " + NOTES_ASK, "Alpha notes, Gamma index", true], ["2. " + BANNER_ASK, "Plain", true]]);
    // Past the hold's time nothing was entered in the pane: its dialog stands at its first question, and the session said nothing.
    await page.waitForTimeout(HOLD_S * 1_000 + 2_000);
    const pane = paneText(OWN);
    expect([pane.includes("Noted:"), pane.includes(NOTES[0]?.[1] ?? "")], "the pane after the Undo: no answer noted, the first question's options on it").toEqual([false, true]);
    expect(answersSent(seen).length, "one write, which was undone").toBe(1);
  } finally {
    endOwnCall();
  }
});

test("aPageLoadedAnewInTheMiddleBeginsTheFormAgain", async ({ fresh }) => {
  test.setTimeout(FORM_TEST_MS);
  const { page, seen } = await atTheStream(fresh, "form-reload");
  try {
    const id = await openTheForm(page);
    await answerTheBoxes(page, ["2"]);
    await expect(page.getByTestId("panel-step")).toHaveText(formStep(2, STEPS, false));
    // Within the session, leaving the form for the list and coming back resumes at the question he has not answered: in one pane, where the list stands alone.
    if (!(await page.getByTestId("stream").isVisible())) {
      await backToTheStream(page);
      await page.locator('[data-testid="row"][data-item="' + id + '"]').getByTestId("row-open").click({ position: ROW_START });
      await expect(page.getByTestId("item"), "the form's screen again").toHaveAttribute("data-item", id);
      await expect(page.getByTestId("panel-question"), "resumed at the second question").toHaveText(BANNER_ASK);
    }
    // The page is loaded anew: what he answered was the page's memory alone, and the form asks from its first question, no box checked.
    await page.reload();
    await expect(page.getByTestId("item"), "the form's screen after the reload").toHaveAttribute("data-item", id, { timeout: ROW_WAIT_MS });
    await expect(page.getByTestId("panel-question"), "the first question again").toHaveText(NOTES_ASK, { timeout: ROW_WAIT_MS });
    await expect(page.getByTestId("panel-step")).toHaveText(formStep(1, STEPS, false));
    expect(await boxes(page), "no box checked").toEqual(NOTES.map(([key]) => [key, false]));
    expect(answersSent(seen), "nothing was sent").toEqual([]);
    // Nothing of his answer is in the browser's storage.
    const stored = await page.evaluate(() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]));
    expect(stored.includes("Beta ledger"), "his answer in the page's storage").toBe(false);
  } finally {
    endOwnCall();
  }
});
