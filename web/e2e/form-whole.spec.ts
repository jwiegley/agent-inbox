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
// - a double tap, two presses 150 ms apart at one point, on the boxes' Next
//   and on the second question's option: each answers its own question and
//   never the one that came, nor presses the review's Submit;
// - a page loaded anew in the middle begins the form again;
// - the row of a form whose first question takes one option (J239; the
//   fleet's form with its questions the other way about, `--choice-last`):
//   the row has that question's options as buttons, each named as opening
//   the form; a tap on one sends nothing and opens the form at its second
//   question; the review lists the tapped option as his answer; and Submit
//   is the one write, which names both. Where the list stands beside the
//   form, its row follows the form (J251): the second question, then the
//   review with its Submit;
// - the row follows the form a question at a time (J251): a double click on
//   the first question's option on the row answers that question alone and
//   brings `Question 2 of 2` to the row, which takes several and has no
//   button; an answer on the form's screen brings the review's Submit
//   answers to the row; and the row's Submit is the one write, which the
//   fleet's form receives whole;
// - and the same on the form whose first question takes several: its answer
//   on the form's screen brings the second question's buttons to the row,
//   and a double click on the one that a Submit answers comes under answers
//   that question and never presses Submit; the row's Submit then sends the
//   form whole.
import type { Locator, Page } from "@playwright/test";
import { formStep } from "../src/core/lines";
import { REST_MS } from "../src/core/stream/stillness";
import { expect, test } from "./fixtures";
import { readEnv } from "./support/env";
import { endOwnCall, ownCall, paneText } from "./support/fleet";
import { backToTheStream, HOLD_S, LIST_SETTLE_MS, member, middleOf, option, RECORDED_WAIT_MS, rowButton, ROW_START, ROW_WAIT_MS, SETTLE_MS, waitedOut, WRITE_WAIT_MS } from "./support/page";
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

// The design's review focus 5, in a browser: he taps twice where he meant to tap once. The question that comes at the
// first press stands where the one he answered stood, and its controls wait their settle time (SETTLE_MS): the second
// press, SECOND_PRESS_MS after the first and at the same point, answers nothing of it. On the boxes' Next that leaves
// the second question unanswered; on the second question's option it leaves the review standing, its Submit not
// pressed, and nothing sent. So that the second press meets a control of what came wherever the layout puts one
// there, the form is first walked once, a press at a time, for the places of its controls, and the page loaded anew,
// which begins the form again; each double tap is then made at a point that the control he answers by shares with
// one of what comes, or at its middle where they share none. Each press is read in the page as it comes down: its
// time, the question on screen, and the control under it.
interface Placed { readonly key: string | null; readonly kind: string; readonly x: number; readonly y: number; readonly width: number; readonly height: number }

function placed(controls: Locator): Promise<Placed[]> {
  return controls.evaluateAll((all) => all.map((one) => {
    const box = one.getBoundingClientRect();
    return { key: one.getAttribute("data-key"), kind: one.getAttribute("data-testid") ?? "", x: box.x, y: box.y, width: box.width, height: box.height };
  }));
}

// A point of `mine` that one of `coming` holds too, the middle of what they share where that is ROOM px or more each way, and which of them; the middle of `mine` when none does.
function sharedPoint(mine: Placed, coming: readonly Placed[]): { x: number; y: number; with: string | null } {
  const ROOM = 6;
  for (const other of coming) {
    const left = Math.max(mine.x, other.x), right = Math.min(mine.x + mine.width, other.x + other.width);
    const top = Math.max(mine.y, other.y), bottom = Math.min(mine.y + mine.height, other.y + other.height);
    if (right - left >= ROOM && bottom - top >= ROOM) return { x: (left + right) / 2, y: (top + bottom) / 2, with: other.kind };
  }
  return { x: mine.x + mine.width / 2, y: mine.y + mine.height / 2, with: null };
}

test("aDoubleTapAnswersOneQuestionOfTheFormAndNotTheOneThatComes", async ({ fresh }, info) => {
  test.setTimeout(FORM_TEST_MS);
  const phone = info.project.name.includes("phone");
  // From his press to the second press at the same point: inside the settle time of the question that came.
  const SECOND_PRESS_MS = 150;
  const { page, seen } = await atTheStream(fresh, "form-twice");
  try {
    const id = await openTheForm(page);
    const item = page.getByTestId("item"), next = item.getByTestId("bar-submit"), second = item.locator('[data-testid="check-row"][data-key="2"]');
    // The form walked once for where its controls stand: the boxes' Next, the second question's options, and the review's listed answers and Submit.
    await waitedOut(page, SETTLE_MS);
    await second.click();
    await expect(next).toBeEnabled();
    const [nextAt] = await placed(next);
    await next.click();
    await expect(page.getByTestId("panel-question")).toHaveText(BANNER_ASK);
    const optionsAt = await placed(item.getByTestId("option"));
    await waitedOut(page, SETTLE_MS);
    await option(page, "1").click();
    await expect(page.getByTestId("panel-question")).toHaveText(REVIEW_ASK);
    const reviewAt = await placed(item.locator('[data-testid="option"], [data-testid="review-answer"]'));
    if (nextAt === undefined || optionsAt.length !== BANNERS.length || reviewAt.length !== 3) throw new Error("the form's controls were not found: " + JSON.stringify([nextAt, optionsAt, reviewAt]));
    // The page loaded anew begins the form again, nothing answered.
    await page.reload();
    await expect(page.getByTestId("item"), "the form's screen after the reload").toHaveAttribute("data-item", id, { timeout: ROW_WAIT_MS });
    await expect(page.getByTestId("panel-question"), "the first question again").toHaveText(NOTES_ASK, { timeout: ROW_WAIT_MS });
    await waitedOut(page, SETTLE_MS);
    await second.click();
    await expect(next).toBeEnabled();
    expect((await placed(next))[0], "Next stands where it stood").toEqual(nextAt);
    // In the page: each press as it comes down, with its time, the question on screen, and what stood under it.
    await page.evaluate(() => {
      const kept: [number, string][] = [];
      Reflect.set(window, "__formTaps", kept);
      window.addEventListener("pointerdown", (event) => {
        const control = document.elementFromPoint(event.clientX, event.clientY)?.closest("button, label") ?? null;
        const asked = document.querySelector('[data-testid="panel-step"]')?.textContent ?? "no step";
        const off = control instanceof HTMLButtonElement && control.disabled;
        kept.push([performance.now(), asked + ": " + (control?.getAttribute("data-testid") ?? "no control") + (off ? " disabled" : "")]);
      }, { capture: true });
    });
    const taps = (): Promise<[number, string][]> => page.evaluate(() => Reflect.get(window, "__formTaps") as [number, string][]);
    // Two presses at one point, the second SECOND_PRESS_MS after the first: a finger's on a phone, a mouse's elsewhere.
    const twice = async (x: number, y: number): Promise<void> => {
      const press = async (): Promise<void> => {
        if (phone) await page.touchscreen.tap(x, y);
        else {
          await page.mouse.move(x, y);
          await page.mouse.down();
          await page.mouse.up();
        }
      };
      await press();
      await page.waitForTimeout(SECOND_PRESS_MS);
      await press();
    };

    // Twice on the boxes' Next: the second question stands, and stays: the second press answered nothing of it.
    const onNext = sharedPoint(nextAt, optionsAt);
    await twice(onNext.x, onNext.y);
    await expect(page.getByTestId("panel-question"), "the second question, at his first press").toHaveText(BANNER_ASK);
    let made = await taps();
    const first = Math.round((made[1]?.[0] ?? 0) - (made[0]?.[0] ?? 0));
    expect(made[0]?.[1], "what his first press landed on").toBe(formStep(1, STEPS, false) + ": bar-submit");
    test.skip(first >= SETTLE_MS - 40, "the second press came " + String(first) + " ms after the first: this machine cannot press inside the settle time now");
    console.log("measured [" + info.project.name + "] a double tap on Next" + (onNext.with === null ? ", which shares no point with an option of the question that comes" : "") + ": the second press " + String(first) + " ms after the first, on " + String(made[1]?.[1]));
    // The second press met the question that came, its option waiting, or nothing of it under the point.
    expect(made[1]?.[1], "what a second press " + String(first) + " ms after his Next landed on").toBe(formStep(2, STEPS, false) + (onNext.with === null ? ": no control" : ": option disabled"));
    await page.waitForTimeout(NOTHING_SENT_MS);
    await expect(page.getByTestId("panel-step"), "the second question still, unanswered").toHaveText(formStep(2, STEPS, false));
    await expect(page.getByTestId("panel-question")).toHaveText(BANNER_ASK);

    // Twice on an option of the second question, one that a control of the review will stand under where there is one: the review stands, and stays.
    const chosen = optionsAt.find((one) => sharedPoint(one, reviewAt).with !== null) ?? optionsAt[0];
    const label = BANNERS.find(([key]) => key === chosen?.key)?.[1];
    if (chosen === undefined || chosen.key === null || label === undefined) throw new Error("no option of the second question to press");
    const onOption = sharedPoint(chosen, reviewAt);
    await expect(option(page, chosen.key)).toBeEnabled();
    await twice(onOption.x, onOption.y);
    await expect(page.getByTestId("panel-question"), "the review, at his first press").toHaveText(REVIEW_ASK);
    made = await taps();
    const then = Math.round((made[3]?.[0] ?? 0) - (made[2]?.[0] ?? 0));
    expect(made[2]?.[1], "what his third press landed on").toBe(formStep(2, STEPS, false) + ": option");
    test.skip(then >= SETTLE_MS - 40, "the second press came " + String(then) + " ms after the first: this machine cannot press inside the settle time now");
    console.log("measured [" + info.project.name + "] a double tap on the option " + chosen.key + (onOption.with === null ? ", which shares no point with a control of the review" : "") + ": the second press " + String(then) + " ms after the first, on " + String(made[3]?.[1]));
    // The second press met the review, its Submit or its listed answer waiting, or nothing of it under the point.
    expect(made[3]?.[1], "what a second press " + String(then) + " ms after his answer landed on").toBe(formStep(STEPS, STEPS, true) + (onOption.with === null ? ": no control" : ": " + onOption.with + " disabled"));
    await page.waitForTimeout(NOTHING_SENT_MS);
    await expect(page.getByTestId("panel-step"), "the review still").toHaveText(formStep(STEPS, STEPS, true));
    await expect(page.locator('[data-testid="item"]'), "the screen is the form's still").toHaveCount(1);
    // One answer for each question, each the one he pressed on, and nothing was sent.
    expect(await reviewed(page), "what the four presses answered").toEqual([["1. " + NOTES_ASK, "Beta ledger", true], ["2. " + BANNER_ASK, label, true]]);
    expect(answersSent(seen), "nothing was sent").toEqual([]);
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
    // That nothing of his answers reaches a store is the unit cases' to hold, over every store of the page's database
    // (test/core/item/formScreen.test.ts, `memory only`): the cache holds this form's item with its options' words, as
    // of any personal item, so that no reading of the stores from here could tell an answer of his from them.
  } finally {
    endOwnCall();
  }
});

// J239 (John, 2026-12-17, of a form's row that listed its options in plain words and took no tap: "Why even show me
// the names of the options on the left in the inbox pane if they're not going to be clickable?"; his choice: "The
// option names become buttons. A tap opens the form's screen with that option already chosen for its first question;
// you answer the rest and Submit there"). The form is the fleet's with the question that takes one option first.
test("aTapOnAnOptionOfAFormsRowOpensTheFormWithItChosenAndSubmitSendsBothAnswers", async ({ fresh, guard }) => {
  test.setTimeout(FORM_TEST_MS);
  const { page, seen } = await atTheStream(fresh, "form-row");
  try {
    ownCall({ choice: "last" });
    const row = ownRows(page);
    await expect(row, "hera reads the call, and its item is a row").toHaveCount(1, { timeout: ROW_WAIT_MS });
    const id = (await row.getAttribute("data-item")) ?? "";
    // The row reads the form's first question, and has that question's options as buttons under its own words.
    await expect(row.getByTestId("row-line")).toHaveText(BANNER_ASK);
    await expect(row.getByTestId("row-mark").first()).toHaveText(formStep(1, STEPS, false));
    const buttons = row.locator('[data-testid="row-options"] [data-testid="row-action"]');
    await expect(buttons, "the first question's options, as buttons").toHaveText(BANNERS.map(([, label]) => label));
    // Each is named as what it does: it opens the form with the option chosen, and answers nothing.
    expect(await buttons.evaluateAll((all) => all.map((one) => [one.getAttribute("data-action"), one.getAttribute("aria-label")])), "what a screen reader hears of each")
      .toEqual(BANNERS.map(([key, label]) => ["answer:" + key, "Open the form with " + key + ": " + label + " chosen"]));
    await expect(row.getByTestId("row-listed"), "no option is listed in plain words: each shown can be pressed").toHaveCount(0);

    // A tap on Striped, once the row has stood its settle time: the form's screen, at its second question, and nothing sent.
    await waitedOut(page, LIST_SETTLE_MS);
    await row.hover();
    await expect(rowButton(row, "answer:2")).toBeEnabled();
    await rowButton(row, "answer:2").click();
    await expect(page.getByTestId("item"), "the tap opened the form's item").toHaveAttribute("data-item", id);
    await expect(page.getByTestId("panel-question"), "the form's second question: the first is answered").toHaveText(NOTES_ASK);
    await expect(page.getByTestId("panel-step")).toHaveText(formStep(2, STEPS, false));
    expect(await boxes(page), "the second question's boxes, none checked").toEqual(NOTES.map(([key]) => [key, false]));
    await page.waitForTimeout(NOTHING_SENT_MS);
    expect(answersSent(seen), "the tap sent nothing").toEqual([]);
    // Where the list stands beside the form, the row follows it where it stands (J251): the second question, which takes several, so that it
    // has no button and lists its options in words.
    const beside = page.getByTestId("stream").locator('[data-testid="row"][data-item="' + id + '"]');
    if (await page.getByTestId("stream").isVisible()) {
      await expect(beside.getByTestId("row-mark").first(), "the row beside the form, at the form's second question").toHaveText(formStep(2, STEPS, false));
      await expect(beside.getByTestId("row-line")).toHaveText(NOTES_ASK);
      await expect(beside.locator('[data-testid="row-options"] [data-testid="row-action"]'), "no button of a question that takes several").toHaveCount(0);
      await expect(beside.getByTestId("row-listed-option")).toHaveText(NOTES.map(([, label]) => label));
      await expect(page.locator('[data-was="' + id + '"]'), "no row of what was came of the tap").toHaveCount(0);
    }

    // He answers the rest there: a box and Next, and the review lists the row's option as his answer to the first question.
    await waitedOut(page, SETTLE_MS);
    await page.getByTestId("item").locator('[data-testid="check-row"][data-key="2"]').click();
    const next = page.getByTestId("item").getByTestId("bar-submit");
    await expect(next).toBeEnabled();
    await next.click();
    await expect(page.getByTestId("panel-question"), "the page's review of the form").toHaveText(REVIEW_ASK);
    expect(await reviewed(page), "the review lists the tapped option and the box").toEqual([["1. " + BANNER_ASK, "Striped", true], ["2. " + NOTES_ASK, "Beta ledger", true]]);
    expect(answersSent(seen), "nothing was sent before Submit").toEqual([]);
    // And the row beside it is at the review too, with its one button.
    if (await page.getByTestId("stream").isVisible()) {
      await expect(beside.getByTestId("row-mark").first(), "the row beside the form, at its review").toHaveText(formStep(STEPS, STEPS, true));
      await expect(beside.locator('[data-testid="row-options"] [data-testid="row-action"]')).toHaveText([SUBMIT]);
    }

    // Submit: one write that names both answers, the row's first, and hera takes it.
    const submit = page.getByTestId("item").getByTestId("option");
    await expect(submit).toHaveText([new RegExp(SUBMIT)]);
    await expect(submit).toBeEnabled();
    await submit.click();
    await expect(page.locator('[data-testid="item"][data-item="' + id + '"]'), "the screen went on from the form at his Submit").toHaveCount(0);
    await expect.poll(() => answersTaken(seen), { message: "hera's word on the form's one write", timeout: WRITE_WAIT_MS }).toEqual([202]);
    const sent = answersSent(seen)[0], form = member(sent, "form");
    expect([member(sent, "choice"), "choices" in Object(sent), member(sent, "path")], "the body beside its form").toEqual([null, false, "screen"]);
    expect([member(form, "from"), member(form, "answers")], "the form's answers, from its first step").toEqual([1, [{ choice: "2" }, { choices: ["2"] }]]);
    // hera enters them in the pane's dialog and submits its review: her receipt on the strip, and the pane saying both answers.
    await expect(page.getByTestId("strip-line")).toHaveText(/Recorded$/, { timeout: HOLD_S * 1_000 + RECORDED_WAIT_MS + ENTERED_MS });
    await expect.poll(() => paneText(OWN), { message: "the pane says what was chosen", timeout: ENTERED_MS }).toContain("Noted: Striped; Beta ledger.");
    expect(answersSent(seen).length, "one write for the whole form").toBe(1);
    // The form is answered, and is no row any more.
    if (!(await page.getByTestId("stream").isVisible())) await backToTheStream(page);
    await expect(page.locator('[data-testid="row"][data-item="' + id + '"]'), "the form's row, its answers recorded").toHaveCount(0, { timeout: ROW_WAIT_MS });
    expect(guard.violations).toEqual([]);
  } finally {
    endOwnCall();
  }
});

// J251 (John, 2026-12-21: "Once I click to select something for question one, the inbox item should actually update to
// show question two of four with the buttons for those questions. And I can still, as always, select that item and read
// the full context for answering those questions on the right-hand side"): the row follows the form a question at a
// time, from the draft that the form's screen keeps, to its review's Submit answers, which is the form's one write. The
// fleet's two forms each have one question of boxes, which no row's button answers: the row reads it with no button,
// and it is answered on the form's screen.

// From his press to the second press of a double click at the same point: inside the list's rest time (REST_MS) that
// the row's new step waits, and inside the settle time (SETTLE_MS) of the form's screen that a press opens in one pane.
const SECOND_PRESS_MS = 150;

// Two presses at the point `at`, the second SECOND_PRESS_MS after the first: a finger's on a phone, a mouse's
// elsewhere. What each came down on, read in the page as it came down: its time by the page's clock, and the control
// under it by its test id, its action and its words, `disabled` after a disabled one; `no control` where none stood.
async function pressedTwice(page: Page, phone: boolean, at: { x: number; y: number }): Promise<[number, string][]> {
  await page.evaluate(() => {
    const kept: [number, string][] = [];
    Reflect.set(window, "__rowPresses", kept);
    window.addEventListener("pointerdown", (event) => {
      const control = document.elementFromPoint(event.clientX, event.clientY)?.closest("button, label") ?? null;
      const off = control instanceof HTMLButtonElement && control.disabled;
      const said = control === null ? "no control" : [control.getAttribute("data-testid") ?? control.tagName, control.getAttribute("data-action") ?? "", control.textContent?.trim() ?? ""].join(" ");
      kept.push([performance.now(), said + (off ? " disabled" : "")]);
    }, { capture: true });
  });
  const press = async (): Promise<void> => {
    if (phone) await page.touchscreen.tap(at.x, at.y);
    else {
      await page.mouse.move(at.x, at.y);
      await page.mouse.down();
      await page.mouse.up();
    }
  };
  await press();
  await page.waitForTimeout(SECOND_PRESS_MS);
  await press();
  return page.evaluate(() => Reflect.get(window, "__rowPresses") as [number, string][]);
}

// The rows of the list where it stands: beside the form's screen, or alone once the screen's way back is taken.
async function theList(page: Page): Promise<void> {
  if (!(await page.getByTestId("stream").isVisible())) await backToTheStream(page);
}

// The form's row in the list reads `step` of the fleet's form, `ask` its line, with the buttons `buttons` and the options listed in words `listed`.
async function rowReads(row: Locator, step: string, ask: string, buttons: readonly string[], listed: readonly string[]): Promise<void> {
  await expect(row.getByTestId("row-mark").first(), "the form's row, at " + step).toHaveText(step);
  await expect(row.getByTestId("row-line")).toHaveText(ask);
  await expect(row.locator('[data-testid="row-options"] [data-testid="row-action"]'), "the row's buttons at " + step).toHaveText([...buttons]);
  await expect(row.getByTestId("row-listed-option"), "the options the row lists in words at " + step).toHaveText([...listed]);
}

// The row's Submit answers, pressed once the row has stood its rest time: the one write of the form, which hera takes and enters in the pane's
// dialog, every answer `answers` from its first step, and the pane says `noted`.
async function rowSubmits(page: Page, row: Locator, seen: Parameters<typeof answersSent>[0], answers: unknown[], noted: string): Promise<void> {
  await waitedOut(page, REST_MS);
  await row.hover();
  const submit = rowButton(row, "answer:1");
  await expect(submit).toHaveText(SUBMIT);
  await expect(submit).toHaveClass(/btn--primary/);
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect(page.getByTestId("strip-line")).toHaveText(new RegExp("^Submitting answers \u00B7 " + OWN));
  await expect(page.getByTestId("strip-undo")).toBeVisible();
  await expect.poll(() => answersTaken(seen), { message: "hera's word on the form's one write, from its row", timeout: WRITE_WAIT_MS }).toEqual([202]);
  const sent = answersSent(seen)[0], form = member(sent, "form");
  expect([member(sent, "choice"), "choices" in Object(sent), member(sent, "path")], "the body beside its form").toEqual([null, false, "screen"]);
  expect([member(form, "from"), member(form, "answers")], "the form's answers, from its first step").toEqual([1, answers]);
  await expect(page.getByTestId("strip-line")).toHaveText(/Recorded$/, { timeout: HOLD_S * 1_000 + RECORDED_WAIT_MS + ENTERED_MS });
  await expect.poll(() => paneText(OWN), { message: "the pane says what was chosen", timeout: ENTERED_MS }).toContain(noted);
  expect(answersSent(seen).length, "one write for the whole form").toBe(1);
}

test("aDoubleClickOnTheFirstQuestionsOptionOnTheRowAnswersItAloneAndTheRowsSubmitSendsTheForm", async ({ fresh, guard }, info) => {
  test.setTimeout(FORM_TEST_MS);
  const phone = info.project.name.includes("phone");
  const { page, seen } = await atTheStream(fresh, "form-follow");
  try {
    ownCall({ choice: "last" });
    const row = ownRows(page);
    await expect(row, "hera reads the call, and its item is a row").toHaveCount(1, { timeout: ROW_WAIT_MS });
    const id = (await row.getAttribute("data-item")) ?? "";
    await rowReads(row, formStep(1, STEPS, false), BANNER_ASK, BANNERS.map(([, label]) => label), []);

    // A double click on Striped, once the row has stood its settle time.
    await waitedOut(page, LIST_SETTLE_MS);
    await row.hover();
    await expect(rowButton(row, "answer:2")).toBeEnabled();
    const made = await pressedTwice(page, phone, await middleOf(rowButton(row, "answer:2")));
    const apart = Math.round((made[1]?.[0] ?? 0) - (made[0]?.[0] ?? 0));
    expect(made[0]?.[1], "what his first press came down on").toBe("row-action answer:2 Striped");
    test.skip(apart >= (phone ? SETTLE_MS : REST_MS) - 40, "the second press came " + String(apart) + " ms after the first: this machine cannot press inside the wait now");
    console.log("measured [" + info.project.name + "] a double click on the row's first question: the second press " + String(apart) + " ms after the first, on " + String(made[1]?.[1]));
    // The first press kept Striped and opened the form at its second question; the second answered nothing of it, and nothing was sent.
    await expect(page.getByTestId("item"), "the first press opened the form").toHaveAttribute("data-item", id);
    await expect(page.getByTestId("panel-step")).toHaveText(formStep(2, STEPS, false));
    await expect(page.getByTestId("panel-question")).toHaveText(NOTES_ASK);
    await page.waitForTimeout(NOTHING_SENT_MS);
    expect(await boxes(page), "no box of the second question checked").toEqual(NOTES.map(([key]) => [key, false]));
    expect(answersSent(seen), "nothing was sent").toEqual([]);

    // The row reads the second question, `Question 2 of 2`: it takes several, so it has no button and lists its options in words.
    await theList(page);
    await rowReads(row, formStep(2, STEPS, false), NOTES_ASK, [], NOTES.map(([, label]) => label));
    await expect(page.locator('[data-was="' + id + '"]'), "no row of what was came of the press").toHaveCount(0);

    // He answers it on the form's screen, opened from the row where the list stands alone; the row then offers the review's Submit answers.
    if (!(await page.getByTestId("item").isVisible())) {
      await row.getByTestId("row-open").click({ position: ROW_START });
      await expect(page.getByTestId("panel-step"), "the row opened the form at the question it reads").toHaveText(formStep(2, STEPS, false));
    }
    await waitedOut(page, SETTLE_MS);
    await page.getByTestId("item").locator('[data-testid="check-row"][data-key="2"]').click();
    await page.getByTestId("item").getByTestId("bar-submit").click();
    await expect(page.getByTestId("panel-question"), "the page's review of the form").toHaveText(REVIEW_ASK);
    expect(await reviewed(page), "the review: Striped from the row, Beta ledger from the screen").toEqual([["1. " + BANNER_ASK, "Striped", true], ["2. " + NOTES_ASK, "Beta ledger", true]]);
    await theList(page);
    await rowReads(row, formStep(STEPS, STEPS, true), REVIEW_ASK, [SUBMIT], []);
    expect(answersSent(seen), "nothing was sent before the row's Submit").toEqual([]);

    // The row's Submit: the one write, which hera enters whole in the fleet's form.
    await rowSubmits(page, row, seen, [{ choice: "2" }, { choices: ["2"] }], "Noted: Striped; Beta ledger.");
    await theList(page);
    await expect(page.locator('[data-testid="row"][data-item="' + id + '"]'), "the form's row, its answers recorded").toHaveCount(0, { timeout: ROW_WAIT_MS });
    expect(guard.violations).toEqual([]);
  } finally {
    endOwnCall();
  }
});

test("anAnswerOnTheFormsScreenBringsTheNextQuestionsButtonsToTheRowAndADoubleClickOnItsOptionNeverPressesSubmit", async ({ fresh, guard }, info) => {
  test.setTimeout(FORM_TEST_MS);
  const phone = info.project.name.includes("phone");
  const { page, seen } = await atTheStream(fresh, "form-follow-last");
  try {
    // The fleet's form whose first question takes several: its row has no button, and opens the form.
    const id = await openTheForm(page);
    await answerTheBoxes(page, ["2", "3"]);
    await expect(page.getByTestId("panel-step")).toHaveText(formStep(2, STEPS, false));
    // The answer on the form's screen brings the second question to the row, with its buttons, each opening the form with its option chosen.
    await theList(page);
    const row = ownRows(page);
    await rowReads(row, formStep(2, STEPS, false), BANNER_ASK, BANNERS.map(([, label]) => label), []);
    expect(await row.locator('[data-testid="row-options"] [data-testid="row-action"]').evaluateAll((all) => all.map((one) => one.getAttribute("aria-label"))), "what a screen reader hears")
      .toEqual(BANNERS.map(([key, label]) => "Open the form with " + key + ": " + label + " chosen"));

    // A double click on Plain, the button where the review's Submit answers comes: the second press presses no Submit.
    await waitedOut(page, REST_MS);
    await row.hover();
    await expect(rowButton(row, "answer:1")).toBeEnabled();
    const made = await pressedTwice(page, phone, await middleOf(rowButton(row, "answer:1")));
    const apart = Math.round((made[1]?.[0] ?? 0) - (made[0]?.[0] ?? 0));
    expect(made[0]?.[1], "what his first press came down on").toBe("row-action answer:1 Plain");
    test.skip(apart >= (phone ? SETTLE_MS : REST_MS) - 40, "the second press came " + String(apart) + " ms after the first: this machine cannot press inside the wait now");
    console.log("measured [" + info.project.name + "] a double click on the row's last question: the second press " + String(apart) + " ms after the first, on " + String(made[1]?.[1]));
    // Beside the form the second press met the row's Submit that came where Plain stood, which took no press.
    if (!phone) expect(made[1]?.[1], "what his second press came down on").toMatch(/^row-action answer:1 Submit answers/);
    await page.waitForTimeout(NOTHING_SENT_MS);
    expect(answersSent(seen), "nothing was sent").toEqual([]);
    await expect(page.getByTestId("panel-question"), "the form's screen at its review").toHaveText(REVIEW_ASK);
    expect(await reviewed(page), "one answer for each question, the row's Plain the second").toEqual([["1. " + NOTES_ASK, "Beta ledger, Gamma index", true], ["2. " + BANNER_ASK, "Plain", true]]);
    await theList(page);
    await rowReads(row, formStep(STEPS, STEPS, true), REVIEW_ASK, [SUBMIT], []);

    // The row's Submit, once it has stood: the one write, which hera enters whole in the fleet's form.
    await rowSubmits(page, row, seen, [{ choices: ["2", "3"] }, { choice: "1" }], "Noted: Beta ledger, Gamma index; Plain.");
    await theList(page);
    await expect(page.locator('[data-testid="row"][data-item="' + id + '"]'), "the form's row, its answers recorded").toHaveCount(0, { timeout: ROW_WAIT_MS });
    expect(guard.violations).toEqual([]);
  } finally {
    endOwnCall();
  }
});
