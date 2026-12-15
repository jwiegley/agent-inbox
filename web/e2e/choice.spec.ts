// A question of which several options may be chosen (CC-179; J202, John's word of 2026-12-09: "a set of
// checkboxes where I check all of the items that I want ... and then a submit button that submits the items that
// I've checked"), in a browser, against the fixture fleet.
//
// On the fleet's own session, dev-approve, with nothing on a stand-in (`dev-fleet own-call --choice` and
// `--choice-form`; hera reads the call, serves it with `select` `many`, and checks the boxes in the pane's own
// dialog):
// - the question of three boxes: its row, its screen's boxes and Submit, the answer of several as the page sends
//   it, its Undo inside the hold, and the answer delivered: hera's receipt, and the pane saying what was chosen;
// - the form, which its own screen asks whole (J221): its question of boxes, whose button is the step's Next; its
//   question of one option; the page's review, whose Submit is the one write of both answers; and the dialog's
//   review, which hera submits;
// - a Submit whose reply is lost: sent once more with the same body, and delivered once;
// - boxes already checked at the terminal when his answer comes: the question is back with hera's line of it and his
//   box, and is delivered once the terminal's box is cleared;
// - a dialog that moved at the terminal between hera's two looks: the question is back with her line of that;
// - an answer of two boxes that stops after its first at the terminal, and one after whose first key the pane cannot be
//   read (the fixture's `--fault stuck` and `--fault dark`): the question is back with her line of each, his boxes
//   checked still, and the pane's dialog is not submitted.
// On the fleet's question served to the page without its `select`, as a page from before such questions reads it: one
// option answered alone is refused by hera with her own words, the pane is not answered, and the page loaded anew
// has the boxes, by which it is answered.
// On a stand-in (support/choice.ts), for what that session cannot draw, four options of two lines each and one
// that cannot be chosen: that checking a box moves nothing, the option that is off, the order of Tab, and that
// Submit is in reach in a phone's smallest window. It sends nothing.
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { expect, pairIn, takeLines, test } from "./fixtures";
import { formStep } from "../src/core/lines";
import { oneAskedAsBefore, SEVERAL_ASK, SEVERAL_OPTIONS, severalAsked } from "./support/choice";
import { readEnv } from "./support/env";
import { endOwnCall, ownCall, paneKeys, paneText } from "./support/fleet";
import { uniqueName } from "./support/gateway";
import { backToTheStream, HOLD_S, loseAnswerOnce, openStream, option, RECORDED_WAIT_MS, ROW_START, ROW_WAIT_MS, SETTLE_MS, takeCutLines, waitedOut, watch, WRITE_WAIT_MS } from "./support/page";
import type { Watched } from "./support/page";

// The fleet's session that asks, and whose question stands in for what its own cannot draw.
const OWN = "dev-approve";
// The fleet's question of boxes and its three options, and its form's second question and two options (the gateway's `devfleet.fleet`).
const NOTES_ASK = "Which of the fixture notes shall the index keep, of the three that the last run left in the scratch store?";
const NOTES: readonly (readonly [key: string, label: string, description: string])[] = [["1", "Alpha notes", "The first fixture page."], ["2", "Beta ledger", "The second fixture page."],
  ["3", "Gamma index", "The third fixture page."]];
const BANNER_ASK = "And which banner shall the index page take, of the two that the fixture theme has?";
// hera's lines of an answer that met boxes already checked at its terminal, and of one whose dialog changed there between her two looks
// (the gateway's `vocab`, `boxes_checked` and `dialog_moved`), as the receipt of an answer that was not delivered says them.
const BOXES_CHECKED = /^Not delivered: boxes are already checked at the terminal/;
const DIALOG_MOVED = /^Not delivered: the dialog changed at the terminal while it was read/;
// Her lines of an answer that stopped with a box checked at the terminal, and of one after whose key the pane could not be read
// (`boxes_left`, `box_unseen`).
const BOXES_LEFT = /^Not delivered: stopped with 1 checked; finish or clear it at the terminal/;
const BOX_UNSEEN = /^Not delivered: a box may be checked; finish or clear it at the terminal/;
// Her words for one option answered alone to a question that takes several (`page_outdated`, 422).
const PAGE_OUTDATED = "This question takes several options. Reload the page to answer it.";
// What a browser's own line for hera's 422 begins with; the status's name after it is the engine's.
const REFUSED_422 = "Failed to load resource: the server responded with a status of 422";
// How long hera may take beyond a receipt's own wait to check the boxes in the pane's dialog and see the call answered.
const DELIVERED_MS = 40_000;
// How long a case may take: hera's reading of the call, the page's waits, an answer's delivery, and the fleet's taking the session away.
const CHOICE_TEST_MS = 240_000;
// The row's mark of such a question (src/core/lines.ts).
const MARK = "choose several";
// A phone's smallest window that the page is held to.
const SMALL = { width: 375, height: 667 };

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

// The rows of dev-approve's questions.
function ownRows(page: Page): Locator {
  return page.locator('[data-testid="row"][data-item]').filter({ has: page.getByTestId("row-title").and(page.getByText(OWN, { exact: true })) });
}

// A device of the test's own, paired in `fresh`, at the stream, under a hold of HOLD_S, whose list holds no row of dev-approve's; and what its pages ask.
async function atTheStream(fresh: BrowserContext): Promise<{ page: Page; seen: Watched }> {
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("choice"));
  await openStream(page, HOLD_S);
  await expect(ownRows(page), "no question of dev-approve's stands from before").toHaveCount(0, { timeout: ROW_WAIT_MS });
  return { page, seen };
}

// The boxes of the item's bar, each by its key and whether it is checked, in order.
function boxes(page: Page): Promise<[string | null, boolean][]> {
  return page.locator('[data-testid="item"] [data-testid="check"]').evaluateAll((all) => all.map((one): [string | null, boolean] => [one.getAttribute("data-key"), one instanceof HTMLInputElement && one.checked]));
}

// The name, on a page's `window`, of what the watch of the bar's layout keeps.
const LAID = "__choiceLaid";

// In the page: from now on, at every animation frame in which the item's bar has boxes, how the bar is laid out: whether the item's
// panel is pinned or flows, the box of every line of the group and of Submit. Each layout that a frame read is kept once.
function watchLaid(name: string): void {
  const stood: string[] = [];
  Reflect.set(window, name, stood);
  const read = (): void => {
    if (Reflect.get(window, name) !== stood) return;
    const lines = [...document.querySelectorAll('[data-testid="item"] [data-testid="check-row"], [data-testid="item"] [data-testid="bar-submit"]')];
    if (lines.length > 0) {
      const laid = (document.querySelector('[data-testid="item"]')?.getAttribute("data-flow") === "true" ? "flows " : "pinned ") + lines.map((one) => {
        const box = one.getBoundingClientRect();
        return [box.left, box.top, box.width, box.height].map((part) => Math.round(part * 10) / 10).join(",");
      }).join(" | ");
      if (!stood.includes(laid)) stood.push(laid);
    }
    requestAnimationFrame(read);
  };
  requestAnimationFrame(read);
}

// The layouts of the bar that the watch read since it began, and the watch ended.
async function laidSince(page: Page): Promise<string[]> {
  await page.evaluate(() => new Promise<void>((done) => { requestAnimationFrame(() => requestAnimationFrame(() => done())); }));
  return page.evaluate((name) => {
    const stood: unknown = Reflect.get(window, name);
    Reflect.set(window, name, null);
    return Array.isArray(stood) ? stood.map(String) : [];
  }, LAID);
}

// Where Submit stands: its box, whether it is whole inside the window, whether it is the control under its own middle, whether it takes a
// press, and whether anything of the page or of the item's own scroller is scrolled.
function submitStands(page: Page): Promise<{ top: number; bottom: number; inWindow: boolean; under: boolean; takes: boolean; scrolled: number[]; flows: boolean }> {
  return page.evaluate(() => {
    const submit = document.querySelector('[data-testid="item"] [data-testid="bar-submit"]');
    if (submit === null) throw new Error("the bar has no Submit");
    const box = submit.getBoundingClientRect(), hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return { top: Math.round(box.top), bottom: Math.round(box.bottom), inWindow: box.top >= 0 && box.left >= 0 && box.bottom <= window.innerHeight && box.right <= window.innerWidth,
      under: hit !== null && submit.contains(hit), takes: submit instanceof HTMLButtonElement && !submit.disabled,
      scrolled: [window.scrollY, document.documentElement.scrollTop, document.querySelector('[data-testid="item"] .item-scroll')?.scrollTop ?? 0],
      flows: document.querySelector('[data-testid="item"]')?.getAttribute("data-flow") === "true" };
  });
}

// The bodies of the answers that the page sent, as it sent them.
function answersSent(seen: Watched): unknown[] {
  return seen.bodies("POST", "/answer");
}

// The statuses of hera's answers to the answers that the page sent.
function answersTaken(seen: Watched): number[] {
  return seen.responses("POST", "/answer").map((answer) => answer.status);
}

// The fleet's question of boxes, from its row to its answer delivered. hera serves it with `select` `many`; the row has the mark and no
// answer's button; the screen is a group of three boxes named by the question, none checked, and Submit off. A press on a line, an
// option's digit and Space on a focused box check and clear, and send nothing. Submit sends one answer of the checked keys, in order,
// which hera takes; his Undo inside the hold is hers to take too, and the question is back with his boxes. Submit again, with a
// keyboard by the send key made on a focused box, and the answer is delivered: her receipt on the strip, and the pane saying the two that were chosen. On a phone, where Submit stands is measured in
// the project's window and in its smallest.
test("aChoiceOfSeveralOfTheFleetsSessionIsCheckedBoxByBoxSubmittedUndoneAndDelivered", async ({ fresh }, info) => {
  test.setTimeout(CHOICE_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const { page, seen } = await atTheStream(fresh);
  try {
    ownCall({ choice: "question" });
    // Its row: the question and the mark that several may be chosen; no button that answers.
    const row = ownRows(page);
    await expect(row, "hera reads the call, and its item is a row").toHaveCount(1, { timeout: ROW_WAIT_MS });
    const id = (await row.getAttribute("data-item")) ?? "";
    await expect(row.getByTestId("row-line")).toHaveText(NOTES_ASK);
    await expect(row.getByTestId("row-mark").filter({ hasText: new RegExp("^" + MARK + "$") })).toHaveCount(1);
    await expect(row.locator('[data-testid="row-action"][data-action^="answer:"]')).toHaveCount(0);

    // Its screen: a group named by the question, a box for each option with its label and its description, none checked; Submit off.
    await row.getByTestId("row-open").click({ position: ROW_START });
    const item = page.getByTestId("item"), group = item.getByTestId("bar-checks"), submit = item.getByTestId("bar-submit");
    await expect(item).toHaveAttribute("data-bar", "options");
    await expect(page.getByRole("group", { name: NOTES_ASK })).toHaveCount(1);
    expect(await boxes(page), "the boxes as the screen opens").toEqual(NOTES.map(([key]) => [key, false]));
    for (const [key, label, description] of NOTES) {
      const line = group.locator('[data-testid="check-row"][data-key="' + key + '"]');
      await expect(line.locator(".item-option-label")).toHaveText(label);
      await expect(line.locator(".item-option-detail")).toHaveText(description);
      await expect(page.getByRole("checkbox", { name: new RegExp(label) })).toHaveCount(1);
    }
    await expect(item.getByTestId("option")).toHaveCount(0);
    await expect(submit).toHaveText("Submit");
    await expect(submit).toBeDisabled();
    await waitedOut(page, SETTLE_MS);

    // A press on a line checks its box and sends nothing; Submit says how many are checked.
    await group.locator('[data-testid="check-row"][data-key="1"]').click();
    await group.locator('[data-testid="check-row"][data-key="3"] .item-option-label').click();
    expect(await boxes(page)).toEqual([["1", true], ["2", false], ["3", true]]);
    await expect(submit).toHaveText("Submit 2");
    await expect(submit).toHaveAccessibleName("Submit: 2 options chosen");
    await expect(submit).toBeEnabled();
    // An option's digit checks its box, and a second press of it clears it; Space on the box that has the focus does the same: no key answers.
    if (!phone) {
      await page.keyboard.press("2");
      expect(await boxes(page), "after the digit 2").toEqual([["1", true], ["2", true], ["3", true]]);
      await expect(submit).toHaveText("Submit 3");
      await page.keyboard.press("2");
      await group.locator('[data-testid="check"][data-key="2"]').focus();
      await page.keyboard.press("Space");
      expect((await boxes(page))[1], "after Space on the second box").toEqual(["2", true]);
      await page.keyboard.press("Space");
      expect(await boxes(page), "after the digit and Space, each twice").toEqual([["1", true], ["2", false], ["3", true]]);
    }
    // Where Submit stands, with three options of one line each: in the project's window and, on a phone, in its smallest.
    const said = (size: unknown, of: Awaited<ReturnType<typeof submitStands>>): void => {
      const words = "the fleet's question, Submit in " + JSON.stringify(size) + ": y " + String(of.top) + " to " + String(of.bottom) + ", the panel " + (of.flows ? "flows as one page" : "pinned");
      info.annotations.push({ type: "measured", description: words });
      console.log("measured [" + info.project.name + "] " + words);
    };
    const stands = await submitStands(page);
    said(page.viewportSize(), stands);
    expect([stands.inWindow, stands.under, stands.takes, stands.scrolled], "Submit in the project's window: " + JSON.stringify(stands)).toEqual([true, true, true, [0, 0, 0]]);
    if (phone) {
      const own = page.viewportSize();
      await page.setViewportSize(SMALL);
      await waitedOut(page, SETTLE_MS);
      const small = await submitStands(page);
      said(SMALL, small);
      expect([small.inWindow, small.under, small.takes, small.scrolled], "Submit in the small window: " + JSON.stringify(small)).toEqual([true, true, true, [0, 0, 0]]);
      if (own !== null) await page.setViewportSize(own);
      await waitedOut(page, SETTLE_MS);
    }
    await page.waitForTimeout(1_000);
    expect(answersSent(seen), "nothing is sent by a box").toEqual([]);

    // Submit: one answer, of the options checked, in the options' order, and of no one option; hera takes it.
    await submit.click();
    await expect(page.getByTestId("strip-line")).toHaveText(/^Answered Alpha notes, Gamma index/);
    await expect.poll(() => answersTaken(seen), { message: "hera's word on the answer", timeout: WRITE_WAIT_MS }).toEqual([202]);
    const body = answersSent(seen)[0];
    expect([Reflect.get(Object(body), "choices"), Reflect.get(Object(body), "choice"), Reflect.get(Object(body), "condition"), Reflect.get(Object(body), "path")], "the answer's choices, its choice, its condition and its path")
      .toEqual([["1", "3"], null, null, "screen"]);

    // His Undo, inside the hold: hera undoes it, and the question's screen has his boxes as he had them.
    const undo = page.getByTestId("strip-undo");
    await expect(undo).toBeVisible();
    await undo.click();
    await expect.poll(() => seen.responses("DELETE", "").filter((answer) => answer.status === 200).length, { message: "hera's word on the Undo", timeout: WRITE_WAIT_MS }).toBe(1);
    if (!phone) await expect(row, "the row, the answer undone").toHaveCount(1, { timeout: ROW_WAIT_MS });
    await expect(async () => {
      if ((await item.getAttribute("data-item").catch(() => null)) !== id && await row.isVisible()) await row.getByTestId("row-open").click({ position: ROW_START });
      await expect(item).toHaveAttribute("data-item", id, { timeout: 2_000 });
    }, "the question's screen, the answer undone").toPass({ timeout: ROW_WAIT_MS });
    await expect(submit).toHaveText("Submit 2");
    expect(await boxes(page), "the boxes, the answer undone").toEqual([["1", true], ["2", false], ["3", true]]);
    await page.waitForTimeout((HOLD_S + 2) * 1_000);
    expect([answersSent(seen).length, paneText(OWN).includes("Noted:")], "the answers sent past the hold's end, and whether the pane was answered").toEqual([1, false]);

    // Submit again: the answer is delivered. hera checks the two boxes in the pane's dialog and submits it; her receipt says so, and the pane what was chosen.
    // On a phone by his press; with a keyboard by the send key, Return with Ctrl, made on a box that has the focus, as in a field.
    await waitedOut(page, SETTLE_MS);
    if (phone) await submit.click();
    else {
      await group.locator('[data-testid="check"][data-key="3"]').focus();
      await page.keyboard.press("Control+Enter");
    }
    await expect.poll(() => answersTaken(seen), { message: "hera's word on the second answer", timeout: WRITE_WAIT_MS }).toEqual([202, 202]);
    expect([Reflect.get(Object(answersSent(seen)[1]), "choices"), Reflect.get(Object(answersSent(seen)[1]), "path")], "the second answer's choices and its path").toEqual([["1", "3"], phone ? "screen" : "keyboard"]);
    await expect(page.getByTestId("strip-line")).toHaveText(/Recorded$/, { timeout: HOLD_S * 1_000 + RECORDED_WAIT_MS + DELIVERED_MS });
    await expect.poll(() => paneText(OWN), { message: "the pane says what was chosen", timeout: DELIVERED_MS }).toContain("Noted: Alpha notes, Gamma index.");
    if (!phone) await expect(row, "the row, its question answered").toHaveCount(0, { timeout: ROW_WAIT_MS });
    expect(answersSent(seen).length, "the answers sent in all").toBe(2);
  } finally {
    endOwnCall();
  }
});

// The fleet's form: a question of boxes, a question of one option, and the review. hera says both questions on the form's item
// (C8.30), so its screen asks them itself (J221, the owner's choice of 2026-12-14: "you tap through them with no wait, and one Submit
// sends them all"): the question of boxes is drawn as the question of boxes is, with the step's Next where that has Submit, and its
// Next sends nothing and shows the second question on the same screen; that one is drawn with its buttons and no box, and its tap
// shows the page's review. Submit there is one write, which names the checked keys for the first question (`choices`) and one option
// for the second (`choice`); hera enters both in the pane's dialog and submits its review, and the pane says both answers. Until J221
// each question was an answer of its own, and from J223 the screen went on from the form at each of them (form-whole.spec.ts holds the
// rest of the whole form's rule).
test("aFormsQuestionOfBoxesAndItsQuestionOfOneOptionGoInOneWriteAndItsReviewIsSubmitted", async ({ fresh }) => {
  test.setTimeout(CHOICE_TEST_MS);
  const { page, seen } = await atTheStream(fresh);
  try {
    ownCall({ choice: "form" });
    const row = ownRows(page);
    await expect(row, "hera reads the call, and its item is a row").toHaveCount(1, { timeout: ROW_WAIT_MS });
    const id = (await row.getAttribute("data-item")) ?? "";
    await expect(row.getByTestId("row-line")).toHaveText(NOTES_ASK);
    await expect(row.getByTestId("row-mark").first()).toHaveText(formStep(1, 3, false));
    await expect(row.locator('[data-testid="row-action"][data-action^="answer:"]')).toHaveCount(0);
    await row.getByTestId("row-open").click({ position: ROW_START });
    const item = page.getByTestId("item"), group = item.getByTestId("bar-checks"), next = item.getByTestId("bar-submit");
    const formsScreen = page.locator('[data-testid="item"][data-item="' + id + '"]'), stream = page.getByTestId("stream");
    await expect(page.getByTestId("panel-step")).toHaveText(formStep(1, 3, false));
    expect(await boxes(page), "the question's boxes").toEqual(NOTES.map(([key]) => [key, false]));
    await expect(next).toHaveText("Next");
    await expect(next).toBeDisabled();
    await waitedOut(page, SETTLE_MS);
    await group.locator('[data-testid="check-row"][data-key="2"]').click();
    await expect(next).toHaveText("Next 1");
    await expect(next).toHaveAccessibleName("Next: 1 option chosen");
    await next.click();

    // At his Next the same screen asks the form's second question: a question of one option, with its two buttons and no box, under no
    // `Changed, show new version`. Nothing was sent.
    await expect(page.getByTestId("panel-question"), "the form's second question, on the same screen").toHaveText(BANNER_ASK);
    await expect(formsScreen, "the screen stayed on the form").toHaveCount(1);
    await expect(page.getByTestId("bar-changed")).toHaveCount(0);
    await expect(page.getByTestId("panel-step")).toHaveText(formStep(2, 3, false));
    await expect(item.getByTestId("bar-checks")).toHaveCount(0);
    await expect(item.getByTestId("option")).toHaveText([/Plain/, /Striped/]);
    expect(answersSent(seen), "the boxes' Next sent nothing").toEqual([]);
    await expect(option(page, "2")).toBeEnabled({ timeout: ROW_WAIT_MS });
    await option(page, "2").click();

    // The page's review, and its Submit: one write, which names the checked keys for the first question and one option for the second.
    await expect(page.getByTestId("panel-step"), "the page's review of the form").toHaveText(formStep(3, 3, true));
    expect(answersSent(seen), "the option's tap sent nothing").toEqual([]);
    const submit = item.getByTestId("option");
    await expect(submit).toHaveText([/Submit answers/]);
    await expect(submit).toBeEnabled({ timeout: ROW_WAIT_MS });
    await submit.click();
    await expect(formsScreen, "the screen went on from the form at his Submit").toHaveCount(0);
    await expect.poll(() => answersTaken(seen), { message: "hera's word on the form's one write", timeout: WRITE_WAIT_MS }).toEqual([202]);
    const sent = Object(answersSent(seen)[0]), form = Object(Reflect.get(sent, "form"));
    expect([Reflect.get(sent, "choice"), "choices" in sent, Reflect.get(form, "from"), Reflect.get(form, "answers")], "the write's choice, whether it names choices beside its form, and its form")
      .toEqual([null, false, 1, [{ choices: ["2"] }, { choice: "2" }]]);

    // hera enters both and submits the review: the pane says both answers, and no screen has come back to the form.
    await expect.poll(() => paneText(OWN), { message: "the pane says what was chosen", timeout: HOLD_S * 1_000 + ROW_WAIT_MS + DELIVERED_MS }).toContain("Noted: Beta ledger; Striped.");
    await expect(formsScreen, "the screen stayed away from the form").toHaveCount(0);
    expect(answersSent(seen).length, "one write for the whole form, and none of his for the dialog's review").toBe(1);
    // The fixture's call is ended two seconds after the pane's word, not at once: the pane says it up to half a second before hera has
    // read the submit in the session's record, and ending the call takes that record away, which would leave the review unconfirmed
    // (a real record only gains lines).
    await page.waitForTimeout(2_000);
    // The form is answered, and is no row any more: nothing of it is left for him to check. In one pane the list is come back to first.
    if (!(await stream.isVisible())) await backToTheStream(page);
    await expect(stream).toBeVisible({ timeout: ROW_WAIT_MS });
    await expect(page.locator('[data-testid="row"][data-item="' + id + '"]'), "the form's row, its answers recorded").toHaveCount(0, { timeout: ROW_WAIT_MS });
  } finally {
    endOwnCall();
  }
});

// The reply to his Submit is lost on its way back: hera has the answer, and the page heard nothing. An answer of several waits in no
// outbox, so the page sends it once more at once, and the second body is the first, byte for byte, `choices` among it, under the one
// answer id: hera replays what she holds and acts once. The answer is delivered once, and the pane says what was chosen.
test("aSubmitWhoseReplyIsLostGoesAgainWithTheSameBodyAndIsDeliveredOnce", async ({ fresh, guard }) => {
  test.setTimeout(CHOICE_TEST_MS);
  const { page, seen } = await atTheStream(fresh);
  try {
    ownCall({ choice: "question" });
    const row = ownRows(page);
    await expect(row, "hera reads the call, and its item is a row").toHaveCount(1, { timeout: ROW_WAIT_MS });
    await expect(row.getByTestId("row-line"), "the row is the new question's").toHaveText(NOTES_ASK);
    await row.getByTestId("row-open").click({ position: ROW_START });
    const item = page.getByTestId("item"), submit = item.getByTestId("bar-submit");
    await expect(submit).toBeVisible();
    await waitedOut(page, SETTLE_MS);
    await item.locator('[data-testid="check-row"][data-key="1"]').click();
    await item.locator('[data-testid="check-row"][data-key="2"]').click();
    await expect(submit).toHaveText("Submit 2");
    const lost = loseAnswerOnce(page, "/answer");
    await submit.click();
    const first = (await lost).body;
    await expect.poll(() => answersSent(seen).length, { message: "the answer, sent once more", timeout: WRITE_WAIT_MS }).toBe(2);
    const [one, two] = answersSent(seen);
    expect([Reflect.get(Object(one), "choices"), Reflect.get(Object(one), "choice")], "the first body's choices and its choice").toEqual([["1", "2"], null]);
    expect([JSON.stringify(two), JSON.stringify(first)], "the second body, and the one hera took first").toEqual([JSON.stringify(one), JSON.stringify(one)]);
    // The lost request has no answer here: the one answer is the second's, and hera says that it is the first's again.
    await expect.poll(() => seen.responses("POST", "/answer"), { message: "hera's word on the answer sent again", timeout: WRITE_WAIT_MS })
      .toEqual([{ status: 202, json: expect.objectContaining({ replayed: true, answer_id: Reflect.get(Object(one), "answer_id") }) }]);
    await expect(page.getByTestId("strip-line")).toHaveText(/Recorded$/, { timeout: HOLD_S * 1_000 + RECORDED_WAIT_MS + DELIVERED_MS });
    await expect.poll(() => paneText(OWN), { message: "the pane says what was chosen", timeout: DELIVERED_MS }).toContain("Noted: Alpha notes, Beta ledger.");
    expect(answersSent(seen).length, "the answers sent in all").toBe(2);
    // The browser's own line for the one reply that was lost is the test's doing: at the most one, and none in WebKit.
    expect(takeCutLines(guard)).toBeLessThanOrEqual(1);
  } finally {
    endOwnCall();
  }
});

// A box is checked at the terminal before his answer comes: the pane's own dialog has its second box checked, by a key typed there,
// when he submits the first. hera does not add his to it. The answer ends at once, not delivered, and the question comes back while its
// call waits: her line of it is on its row and in the head of its screen, with what he had answered, and his box is checked still. The
// box at the terminal cleared, by the same key there, his Submit of the same box is delivered.
test("anAnswerThatMeetsBoxesCheckedAtTheTerminalComesBackWithHerasLineAndHisBoxAndIsThenDelivered", async ({ fresh }, info) => {
  test.setTimeout(CHOICE_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const { page, seen } = await atTheStream(fresh);
  try {
    ownCall({ choice: "question" });
    const row = ownRows(page);
    await expect(row, "hera reads the call, and its item is a row").toHaveCount(1, { timeout: ROW_WAIT_MS });
    await expect(row.getByTestId("row-line"), "the row is the new question's").toHaveText(NOTES_ASK);
    const id = (await row.getAttribute("data-item")) ?? "";
    await row.getByTestId("row-open").click({ position: ROW_START });
    const item = page.getByTestId("item"), submit = item.getByTestId("bar-submit");
    await expect(submit).toBeVisible();
    await waitedOut(page, SETTLE_MS);
    await item.locator('[data-testid="check-row"][data-key="1"]').click();
    await expect(submit).toHaveText("Submit 1");
    // At the terminal, the second option's digit: its box is checked there.
    paneKeys(OWN, ["2"]);
    await page.waitForTimeout(1_000);
    await submit.click();
    await expect.poll(() => answersTaken(seen), { message: "hera's word on the answer", timeout: WRITE_WAIT_MS }).toEqual([202]);

    // The question is back: on a phone the list is come back to, where its row says her line and what he had answered.
    const back = page.locator('[data-testid="row"][data-item="' + id + '"]');
    await expect(async () => {
      if (phone && !(await page.getByTestId("stream").isVisible()) && await page.getByTestId("item-back").isVisible()) await page.getByTestId("item-back").click();
      await expect(back.getByTestId("row-not-delivered")).toHaveText(BOXES_CHECKED, { timeout: 2_000 });
    }, "her line on the row of the question that came back").toPass({ timeout: HOLD_S * 1_000 + RECORDED_WAIT_MS + DELIVERED_MS });
    await expect(back.getByTestId("row-not-delivered")).toContainText("Your answer: 1 \u00B7 Alpha notes");
    expect(paneText(OWN).includes("Noted:"), "the pane's dialog was not submitted").toBe(false);
    const read = "what he reads of boxes checked at the terminal, on the row: " + String(await back.getByTestId("row-not-delivered").textContent());
    info.annotations.push({ type: "read", description: read });
    console.log("read [" + info.project.name + "] " + read);

    // Its screen: her line in the head, and his box as he had it.
    await expect(async () => {
      if ((await item.getAttribute("data-item").catch(() => null)) !== id && await back.isVisible()) await back.getByTestId("row-open").click({ position: ROW_START });
      await expect(item).toHaveAttribute("data-item", id, { timeout: 2_000 });
    }, "the screen of the question that came back").toPass({ timeout: ROW_WAIT_MS });
    await expect(item.getByTestId("item-not-delivered")).toHaveText(BOXES_CHECKED);
    await expect(submit).toHaveText("Submit 1");
    expect(await boxes(page), "his boxes on the question that came back").toEqual([["1", true], ["2", false], ["3", false]]);

    // The box at the terminal cleared, by its digit there: his Submit is delivered.
    paneKeys(OWN, ["2"]);
    await waitedOut(page, SETTLE_MS);
    await expect(submit).toBeEnabled();
    await submit.click();
    await expect.poll(() => answersTaken(seen), { message: "hera's word on the second answer", timeout: WRITE_WAIT_MS }).toEqual([202, 202]);
    await expect(page.getByTestId("strip-line")).toHaveText(/Recorded$/, { timeout: HOLD_S * 1_000 + RECORDED_WAIT_MS + DELIVERED_MS });
    await expect.poll(() => paneText(OWN), { message: "the pane says what was chosen", timeout: DELIVERED_MS }).toContain("Noted: Alpha notes.");
    expect(answersSent(seen).length, "the answers sent in all").toBe(2);
  } finally {
    endOwnCall();
  }
});

// The dialog changes at the terminal while hera reads it: she looks at it twice, a second and a half apart, before her first key, and
// the pointer is moved there between her looks, by Up typed into the pane, which goes round the dialog's rows. She sends no key. The
// answer ends at once, not delivered, and he reads her line of it on the row of the question that came back, his box checked still.
test("anAnswerWhoseDialogMovedAtTheTerminalWhileItWasReadComesBackWithHerasLineOfIt", async ({ fresh }, info) => {
  test.setTimeout(CHOICE_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const { page, seen } = await atTheStream(fresh);
  try {
    ownCall({ choice: "question" });
    const row = ownRows(page);
    await expect(row, "hera reads the call, and its item is a row").toHaveCount(1, { timeout: ROW_WAIT_MS });
    await expect(row.getByTestId("row-line"), "the row is the new question's").toHaveText(NOTES_ASK);
    const id = (await row.getAttribute("data-item")) ?? "";
    await row.getByTestId("row-open").click({ position: ROW_START });
    const item = page.getByTestId("item"), submit = item.getByTestId("bar-submit");
    await expect(submit).toBeVisible();
    await waitedOut(page, SETTLE_MS);
    await item.locator('[data-testid="check-row"][data-key="3"]').click();
    await submit.click();
    await expect.poll(() => answersTaken(seen), { message: "hera's word on the answer", timeout: WRITE_WAIT_MS }).toEqual([202]);
    // From his press through the hold and her two looks: the pointer moves a row every 600 ms, round four rows, so that two looks a second
    // and a half apart never find it where it was.
    const back = page.locator('[data-testid="row"][data-item="' + id + '"]');
    const said = page.locator('[data-testid="strip-line"], [data-testid="row-not-delivered"], [data-testid="item-not-delivered"]').filter({ hasText: DIALOG_MOVED }).first();
    for (let moved = 0; moved < 60 && !(await said.isVisible()); moved += 1) {
      paneKeys(OWN, ["Up"]);
      await page.waitForTimeout(600);
    }
    await expect(async () => {
      if (phone && !(await page.getByTestId("stream").isVisible()) && await page.getByTestId("item-back").isVisible()) await page.getByTestId("item-back").click();
      await expect(back.getByTestId("row-not-delivered")).toHaveText(DIALOG_MOVED, { timeout: 2_000 });
    }, "her line on the row of the question that came back").toPass({ timeout: RECORDED_WAIT_MS + DELIVERED_MS });
    const read = "what he reads of a dialog that moved at the terminal, on the row: " + String(await back.getByTestId("row-not-delivered").textContent());
    info.annotations.push({ type: "read", description: read });
    console.log("read [" + info.project.name + "] " + read);
    expect(paneText(OWN).includes("Noted:"), "the pane's dialog was not submitted").toBe(false);
    await expect(async () => {
      if ((await item.getAttribute("data-item").catch(() => null)) !== id && await back.isVisible()) await back.getByTestId("row-open").click({ position: ROW_START });
      await expect(item).toHaveAttribute("data-item", id, { timeout: 2_000 });
    }, "the screen of the question that came back").toPass({ timeout: ROW_WAIT_MS });
    await expect(item.getByTestId("item-not-delivered")).toHaveText(DIALOG_MOVED);
    expect(await boxes(page), "his boxes on the question that came back").toEqual([["1", false], ["2", false], ["3", true]]);
    expect(answersSent(seen).length, "the answers sent").toBe(1);
  } finally {
    endOwnCall();
  }
});

// The question whose answer ended not delivered is back while its call waits: its row says `line` of hers, and the head of its screen,
// which is opened, says it too. On a phone the list is come back to first. Given back: what the row says of it, whole.
async function backWith(page: Page, id: string, phone: boolean, line: RegExp): Promise<string> {
  const back = page.locator('[data-testid="row"][data-item="' + id + '"]'), item = page.getByTestId("item");
  await expect(async () => {
    if (phone && !(await page.getByTestId("stream").isVisible()) && await page.getByTestId("item-back").isVisible()) await page.getByTestId("item-back").click();
    await expect(back.getByTestId("row-not-delivered")).toHaveText(line, { timeout: 2_000 });
  }, "her line on the row of the question that came back").toPass({ timeout: HOLD_S * 1_000 + RECORDED_WAIT_MS + DELIVERED_MS });
  const said = String(await back.getByTestId("row-not-delivered").textContent());
  await expect(async () => {
    if ((await item.getAttribute("data-item").catch(() => null)) !== id && await back.isVisible()) await back.getByTestId("row-open").click({ position: ROW_START });
    await expect(item).toHaveAttribute("data-item", id, { timeout: 2_000 });
  }, "the screen of the question that came back").toPass({ timeout: ROW_WAIT_MS });
  await expect(item.getByTestId("item-not-delivered")).toHaveText(line);
  return said;
}

// An answer of two boxes stops after its first at the terminal: in the fixture's pane every digit is lost once a box is checked
// (`--fault stuck`), so hera's first digit checks its box and her second turns nothing. She stops there and does not submit. The answer
// ends not delivered; the question comes back, its row and the head of its screen saying her line with her count of what stands checked
// at the terminal, and his two boxes are checked still.
test("anAnswerOfTwoBoxesThatStopsAfterItsFirstAtTheTerminalComesBackWithHerasCountAndHisBoxes", async ({ fresh }, info) => {
  test.setTimeout(CHOICE_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const { page, seen } = await atTheStream(fresh);
  try {
    ownCall({ choice: "question", fault: "stuck" });
    const row = ownRows(page);
    await expect(row, "hera reads the call, and its item is a row").toHaveCount(1, { timeout: ROW_WAIT_MS });
    await expect(row.getByTestId("row-line"), "the row is the new question's").toHaveText(NOTES_ASK);
    const id = (await row.getAttribute("data-item")) ?? "";
    await row.getByTestId("row-open").click({ position: ROW_START });
    const item = page.getByTestId("item"), submit = item.getByTestId("bar-submit");
    await expect(submit).toBeVisible();
    await waitedOut(page, SETTLE_MS);
    await item.locator('[data-testid="check-row"][data-key="1"]').click();
    await item.locator('[data-testid="check-row"][data-key="3"]').click();
    await expect(submit).toHaveText("Submit 2");
    await submit.click();
    await expect.poll(() => answersTaken(seen), { message: "hera's word on the answer", timeout: WRITE_WAIT_MS }).toEqual([202]);
    const said = await backWith(page, id, phone, BOXES_LEFT);
    expect(said, "what he had answered, beside her line").toContain("Your answer: 1, 3 \u00B7 Alpha notes, Gamma index");
    const read = "what he reads of an answer that stopped with a box checked at the terminal, on the row: " + said;
    info.annotations.push({ type: "read", description: read });
    console.log("read [" + info.project.name + "] " + read);
    await expect(submit).toHaveText("Submit 2");
    expect(await boxes(page), "his boxes on the question that came back").toEqual([["1", true], ["2", false], ["3", true]]);
    expect(paneText(OWN).includes("Noted:"), "the pane's dialog was not submitted").toBe(false);
    expect(answersSent(seen).length, "the answers sent").toBe(1);
  } finally {
    endOwnCall();
  }
});

// The pane cannot be read after hera's first key: the fixture's pane is drawn empty from the first digit on (`--fault dark`), the dialog
// standing behind it as it was left. She cannot see whether her key checked a box, sends no other, and does not submit. The answer ends
// not delivered; the question comes back, its row and the head of its screen saying her line of it, and his box is checked still.
test("anAnswerAfterWhoseFirstKeyThePaneCannotBeReadComesBackWithHerasLineAndHisBox", async ({ fresh }, info) => {
  test.setTimeout(CHOICE_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const { page, seen } = await atTheStream(fresh);
  try {
    ownCall({ choice: "question", fault: "dark" });
    const row = ownRows(page);
    await expect(row, "hera reads the call, and its item is a row").toHaveCount(1, { timeout: ROW_WAIT_MS });
    await expect(row.getByTestId("row-line"), "the row is the new question's").toHaveText(NOTES_ASK);
    const id = (await row.getAttribute("data-item")) ?? "";
    await row.getByTestId("row-open").click({ position: ROW_START });
    const item = page.getByTestId("item"), submit = item.getByTestId("bar-submit");
    await expect(submit).toBeVisible();
    await waitedOut(page, SETTLE_MS);
    await item.locator('[data-testid="check-row"][data-key="2"]').click();
    await expect(submit).toHaveText("Submit 1");
    await submit.click();
    await expect.poll(() => answersTaken(seen), { message: "hera's word on the answer", timeout: WRITE_WAIT_MS }).toEqual([202]);
    const said = await backWith(page, id, phone, BOX_UNSEEN);
    expect(said, "what he had answered, beside her line").toContain("Your answer: 2 \u00B7 Beta ledger");
    const read = "what he reads of an answer after whose key the pane could not be read, on the row: " + said;
    info.annotations.push({ type: "read", description: read });
    console.log("read [" + info.project.name + "] " + read);
    await expect(submit).toHaveText("Submit 1");
    expect(await boxes(page), "his boxes on the question that came back").toEqual([["1", false], ["2", true], ["3", false]]);
    expect(paneText(OWN).includes("Noted:"), "the pane's dialog was not submitted").toBe(false);
    expect(answersSent(seen).length, "the answers sent").toBe(1);
  } finally {
    endOwnCall();
  }
});

// A page from before such questions answers one option alone: the fleet's question of boxes is served to this page without its
// `select` (support/choice.ts), so it draws the options as an ordinary question's, and his press on the first sends that one `choice`.
// hera refuses it, 422, with her own words, which he reads; the pane is not answered. The page loaded anew, the question hera's own
// again, has the boxes, and his Submit of one is delivered.
test("oneOptionAnsweredAloneToAQuestionOfSeveralIsRefusedWithHerasWordsAndThePageLoadedAnewAnswersIt", async ({ fresh, guard }, info) => {
  test.setTimeout(CHOICE_TEST_MS);
  const before = await oneAskedAsBefore(fresh, OWN);
  const { page, seen } = await atTheStream(fresh);
  try {
    ownCall({ choice: "question" });
    const row = ownRows(page);
    await expect(row, "hera reads the call, and its item is a row").toHaveCount(1, { timeout: ROW_WAIT_MS });
    await expect(row.getByTestId("row-line"), "the row is the new question's").toHaveText(NOTES_ASK);
    const id = (await row.getAttribute("data-item")) ?? "";
    await row.getByTestId("row-open").click({ position: ROW_START });
    const item = page.getByTestId("item");
    await expect(item).toHaveAttribute("data-item", id);
    await expect(item.getByTestId("bar-checks"), "no boxes on the page from before").toHaveCount(0);
    await expect(option(page, "1")).toBeEnabled({ timeout: ROW_WAIT_MS });
    await waitedOut(page, SETTLE_MS);
    await option(page, "1").click();
    await expect.poll(() => answersTaken(seen), { message: "hera's word on the one option", timeout: WRITE_WAIT_MS }).toEqual([422]);
    const sent = Object(answersSent(seen)[0]);
    expect([Reflect.get(sent, "choice"), "choices" in sent], "the answer's choice, and whether its body names choices").toEqual(["1", false]);
    // Her words are the strip's, after what he pressed. The screen has gone on, as after any answer; the question is open still.
    await expect(page.getByTestId("strip-line")).toHaveText("Not sent \u00B7 Alpha notes \u00B7 " + OWN + " \u00B7 " + PAGE_OUTDATED, { timeout: WRITE_WAIT_MS });
    await page.waitForTimeout(3_000);
    expect(paneText(OWN).includes("Noted:"), "the pane's dialog was not answered").toBe(false);
    expect(answersSent(seen).length, "the answers sent by the page from before").toBe(1);
    // Where the list is beside the screen, its row stands as it was: a refusal is no answer that was not delivered, and the row says none.
    if (!info.project.name.endsWith("-phone")) {
      await expect(row).toHaveCount(1);
      await expect(row.getByTestId("row-not-delivered")).toHaveCount(0);
    }
    // The browser's own line for hera's 422 is the test's doing: one at the most, by whatever name the engine gives the status.
    const refused = [...new Set(guard.console.filter((line) => line.startsWith(REFUSED_422)))];
    expect(refused.map((line) => takeLines(guard, line)).reduce((sum, taken) => sum + taken, 0), "the browser's lines for hera's 422").toBeLessThanOrEqual(1);

    // The page loaded anew, as her words say, with the question hera's own again: the boxes, and his Submit of one is delivered.
    before.on = false;
    await page.reload();
    const again = page.locator('[data-testid="row"][data-item="' + id + '"]');
    await expect(async () => {
      if ((await item.getAttribute("data-item", { timeout: 1_000 }).catch(() => null)) !== id) {
        if (await again.isVisible()) await again.getByTestId("row-open").click({ position: ROW_START });
        else if (await page.getByTestId("item-back").isVisible()) await page.getByTestId("item-back").click();
      }
      await expect(item).toHaveAttribute("data-item", id, { timeout: 2_000 });
    }, "the question's screen on the page loaded anew").toPass({ timeout: ROW_WAIT_MS + DELIVERED_MS });
    const submit = item.getByTestId("bar-submit");
    await expect(submit).toBeVisible();
    expect(await boxes(page), "the boxes on the page loaded anew").toEqual([["1", false], ["2", false], ["3", false]]);
    await waitedOut(page, SETTLE_MS);
    await item.locator('[data-testid="check-row"][data-key="1"]').click();
    await expect(submit).toHaveText("Submit 1");
    await submit.click();
    await expect.poll(() => answersTaken(seen), { message: "hera's word on the answer of the page loaded anew", timeout: WRITE_WAIT_MS }).toEqual([422, 202]);
    await expect(page.getByTestId("strip-line")).toHaveText(/Recorded$/, { timeout: HOLD_S * 1_000 + RECORDED_WAIT_MS + DELIVERED_MS });
    await expect.poll(() => paneText(OWN), { message: "the pane says what was chosen", timeout: DELIVERED_MS }).toContain("Noted: Alpha notes.");
  } finally {
    endOwnCall();
  }
});

// Checking a box changes that box's mark and Submit's words, and moves nothing: the bar stands in one layout from its first frame, through
// every box he checks and clears, by a press and by a digit. An option that cannot be chosen has its box off and hera's reason under
// it, which describes it; a press on its line and its digit change nothing, and it is never counted. Tab goes from box to box, past
// the one that is off, and then to Submit. Submit is inside the window, the control under its own middle, with nothing scrolled: in the
// project's own window, and on a phone in its smallest (375 by 667), where four options of two lines each still leave it on screen.
test("theBoxesStandStillWhileHeChecksThemAndSubmitIsInReachInAPhonesSmallestWindow", async ({ fresh, browserName }, info) => {
  test.setTimeout(CHOICE_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  await severalAsked(fresh, OWN, ["4"]);
  const { page, seen } = await atTheStream(fresh);
  try {
    ownCall();
    const row = ownRows(page);
    await expect(row, "hera reads the call, and its item is a row").toHaveCount(1, { timeout: ROW_WAIT_MS });
    await page.evaluate(watchLaid, LAID);
    await row.getByTestId("row-open").click({ position: ROW_START });
    const item = page.getByTestId("item"), group = item.getByTestId("bar-checks"), submit = item.getByTestId("bar-submit");
    const line = (key: string): Locator => group.locator('[data-testid="check-row"][data-key="' + key + '"]');
    await expect(submit).toBeVisible();
    await waitedOut(page, SETTLE_MS);

    // For a reader of the page: a group of four checkboxes, the fourth off and described by hera's reason.
    await expect(page.getByRole("group", { name: SEVERAL_ASK }).getByRole("checkbox")).toHaveCount(SEVERAL_OPTIONS.length);
    const fourth = group.locator('[data-testid="check"][data-key="4"]');
    await expect(fourth).toBeDisabled();
    await expect(fourth).toHaveAccessibleDescription("Not offered for this branch");
    await expect(group.getByTestId("option-reason")).toHaveText(["Not offered for this branch"]);

    // Boxes checked and cleared, by a press on a line and by a digit; the line that is off, and its digit, change nothing.
    await line("1").click();
    await line("2").click();
    await line("1").click();
    await line("4").click({ force: true });
    if (!phone) {
      await page.keyboard.press("3");
      await page.keyboard.press("4");
    } else await line("3").click();
    expect(await boxes(page), "the boxes after his presses").toEqual([["1", false], ["2", true], ["3", true], ["4", false]]);
    await expect(submit).toHaveText("Submit 2");
    await line("3").click();
    await expect(submit).toHaveText("Submit 1");
    const laid = await laidSince(page);
    expect(laid.length, "the layouts of the bar from its first frame through every box he checked: " + laid.join(" ; ")).toBe(1);

    // Tab: from the first box to the second and the third, past the one that is off, and then to Submit. Safari's Tab goes to fields
    // alone unless the system is set otherwise, so the engine that has it is left out.
    if (!phone && browserName !== "webkit") {
      await group.locator('[data-testid="check"][data-key="1"]').focus();
      const focused = (): Promise<string> => page.evaluate(() => (document.activeElement?.getAttribute("data-testid") ?? "") + ":" + (document.activeElement?.getAttribute("data-key") ?? ""));
      const order: string[] = [];
      for (let press = 0; press < 3; press += 1) {
        await page.keyboard.press("Tab");
        order.push(await focused());
      }
      expect(order, "what Tab comes to from the first box").toEqual(["check:2", "check:3", "bar-submit:"]);
    }

    // Submit: in reach, with nothing scrolled.
    const stands = await submitStands(page);
    expect([stands.inWindow, stands.under, stands.takes, stands.scrolled], "Submit in the project's window: " + JSON.stringify(stands)).toEqual([true, true, true, [0, 0, 0]]);
    const said = (size: unknown, of: typeof stands): void => {
      const words = "Submit in " + JSON.stringify(size) + ": y " + String(of.top) + " to " + String(of.bottom) + ", the panel " + (of.flows ? "flows as one page" : "pinned");
      info.annotations.push({ type: "measured", description: words });
      console.log("measured [" + info.project.name + "] " + words);
    };
    said(page.viewportSize(), stands);
    if (phone) {
      await page.setViewportSize(SMALL);
      await waitedOut(page, SETTLE_MS);
      const small = await submitStands(page);
      said(SMALL, small);
      expect([small.inWindow, small.under, small.takes, small.scrolled], "Submit in the small window: " + JSON.stringify(small)).toEqual([true, true, true, [0, 0, 0]]);
      // And there too a box he checks moves nothing.
      await page.evaluate(watchLaid, LAID);
      await line("1").click();
      await line("3").click();
      await expect(submit).toHaveText("Submit 3");
      const smallLaid = await laidSince(page);
      expect(smallLaid.length, "the layouts of the bar in the small window: " + smallLaid.join(" ; ")).toBe(1);
    }
    expect(answersSent(seen), "nothing is sent by a box").toEqual([]);
  } finally {
    endOwnCall();
  }
});
