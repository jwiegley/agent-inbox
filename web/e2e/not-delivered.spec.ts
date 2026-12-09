// A session's own question whose answer was not delivered comes back
// (CC-167), in a browser, against the fixture fleet.
//
// Once hera's tries of an answer have ended and the session still stands
// in its call, she serves the question again: open, in the stream, with
// the earlier answer still on it, its receipt `undelivered` and her line.
// The page lets the row back in as an arrival at the list's end, moving no
// row that stands; the row and its screen's head say why it is back, hera's
// line and what he had answered; and an answer made again is an ordinary
// answer, which hera takes.
//
// Every case is the whole sequence on the fleet's own session, dev-ask
// (support/ask.ts), and nothing rides on a stand-in: `dev-fleet set dev-ask
// undelivered=at_terminal` ends the next answer not delivered at once, a
// tap's and a typed Reply's, and the question is back within a round of
// hera's reader, with no notice; in the last case the session ends its call
// and asks again while his Reply is on its way.
import type { Locator } from "@playwright/test";
import { expect, test } from "./fixtures";
import { ASK, askedDevice, askRows, endAsk, pressReply } from "./support/ask";
import { readEnv } from "./support/env";
import { fleet } from "./support/fleet";
import { HOLD_S, LIST_SETTLE_MS, ROW_START, ROW_WAIT_MS, rowOf, sectionOf, SETTLE_MS, waitedOut, WRITE_WAIT_MS } from "./support/page";
import { watchRows } from "./support/still";

// hera's line for the receipt of an answer that the fleet ends not delivered at the terminal (the gateway's vocabulary).
const NOT_DELIVERED = "Not delivered: answer at the terminal";
// hera's line for an answer that met a call that was over (the gateway's vocabulary).
const CHANGED = "That question changed or was answered locally. No input sent.";
// What he types.
const SAID = "Use the staging lock, and keep the index.";
// How long a case may take; how long hera may take to end an answer's tries and to bring the question back, a hold and a round of her reader; how
// long she may take to deliver an answer; and how long a list is read after what was awaited has come.
const BACK_TEST_MS = 300_000, BACK_MS = (HOLD_S + 40) * 1_000, TAKEN_MS = (HOLD_S + 30) * 1_000, AFTER_MS = 3_000;

// The notices the list shows.
function notices(row: Locator): Promise<number> {
  return row.page().locator('[data-testid="stream"] [data-testid="row"][data-kind="notice"]').count();
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

// The session is taken away after each case, and the fleet's word for its answers is the plain one again.
test.afterEach(() => {
  if (readEnv().fleet) endAsk();
});

// The whole sequence. dev-ask asks a question with three options, and the
// fleet is told to end the next tap's answer not delivered. He answers by
// the row's own button: the row leaves at his press and the strip says the
// answer with its Undo. The tries end: the strip says hera's line, and the
// question's row is back, the same item's, at the list's end under NEW, no
// row that stood having moved, and with no notice of it. The row says why
// it is back and what he had answered, and its options are his to press
// again. Its screen says the same at its head. Answered again there, with
// the fleet's word plain, hera takes the answer and delivers it: `Recorded`,
// and the row is gone and stays gone.
test("aQuestionWhoseAnswerWasNotDeliveredComesBackSaysWhyAndTakesANewAnswer", async ({ fresh }, info) => {
  test.setTimeout(BACK_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const { page, seen, id } = await askedDevice(fresh, ["--options"]);
  const told = fleet(["set", ASK, "undelivered=at_terminal"]);
  expect(told.status, "dev-fleet set dev-ask undelivered=at_terminal").toBe(0);
  const row = rowOf(page, id);
  await expect(row).toBeVisible();
  await expect(row.getByTestId("row-not-delivered")).toHaveCount(0);
  await waitedOut(page, LIST_SETTLE_MS);
  const before = await notices(row);
  const first = row.locator('[data-testid="row-action"][data-action="answer:1"]'), label = ((await first.textContent()) ?? "").trim();
  expect(label, "the first option's words").not.toBe("");

  // His answer: the row leaves at his press, and the strip says it with its Undo.
  if (!phone) await row.hover();
  await first.click();
  await expect(row, "the row, answered").toHaveCount(0, { timeout: WRITE_WAIT_MS });
  await expect(page.getByTestId("strip-undo")).toBeVisible({ timeout: WRITE_WAIT_MS });
  await expect(page.getByTestId("strip-line")).toHaveText("Answered " + label + " \u00B7 " + ASK);
  // The list as it stands once it has closed up after the row.
  await waitedOut(page, LIST_SETTLE_MS);
  const endRows = await watchRows(page);

  // The tries end: hera's line on the strip, and the question's row is back.
  await expect(page.getByTestId("strip-line")).toHaveText(NOT_DELIVERED, { timeout: BACK_MS });
  await expect(row, "the row of the question that came back").toBeVisible({ timeout: BACK_MS });
  await page.waitForTimeout(AFTER_MS);
  const came = await endRows();
  expect(came.frames, "the frames read").toBeGreaterThan(10);
  expect([came.moved, came.came, came.last.at(-1)], "what moved of the rows that stood, what came, and the list's last row").toEqual([[], [id], id]);
  expect(await sectionOf(row), "the section of the row that came back").toBe("new");
  expect(await notices(row), "the notices listed").toBe(before);
  // The row says why it is back and what he had answered; its options are his to press again.
  const why = NOT_DELIVERED + " \u00B7 Your answer: 1 \u00B7 " + label;
  await expect(row.getByTestId("row-not-delivered")).toHaveText(why);
  await waitedOut(page, LIST_SETTLE_MS);
  await expect(row.locator('[data-testid="row-action"][data-action^="answer:"]')).toHaveCount(3);
  await expect(row.locator('[data-testid="row-action"][data-action^="answer:"]:disabled')).toHaveCount(0);

  // Its screen says the same at its head, over the options.
  await row.getByTestId("row-open").click({ position: ROW_START });
  const item = page.locator('[data-testid="item"][data-item="' + id + '"]');
  await expect(item).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(item.getByTestId("item-not-delivered")).toHaveText(why);
  await expect(item.getByTestId("item-not-delivered")).toHaveAttribute("data-said", "true");
  await expect(item.getByTestId("option")).toHaveCount(3);

  // Answered again, the fleet's word plain: an ordinary answer, which hera takes and delivers.
  expect(fleet(["set", ASK, "undelivered=none"]).status, "dev-fleet set dev-ask undelivered=none").toBe(0);
  await waitedOut(page, SETTLE_MS);
  const second = item.locator('[data-testid="option"][data-key="2"]'), other = ((await second.locator(".item-option-label").textContent()) ?? "").trim();
  await second.click();
  await expect(page.getByTestId("strip-line")).toHaveText("Answered " + other + " \u00B7 " + ASK, { timeout: WRITE_WAIT_MS });
  await expect(page.getByTestId("strip-line")).toContainText("Recorded", { timeout: TAKEN_MS });
  await expect(rowOf(page, id), "the row, its question answered").toHaveCount(0);
  // And it stays gone past a round of hera's reader.
  await page.waitForTimeout(15_000);
  await expect(rowOf(page, id), "the row, a round later").toHaveCount(0);
  await expect.poll(() => seen.responses("POST", "/answer").map((answer) => answer.status), "hera's answers to his two answers").toEqual([202, 202]);
});

// Words of his own that were not delivered. dev-ask asks a question with no
// options, and the fleet is told to end the next answer not delivered. He
// types his answer into the field and sends it: one Reply, held, which the
// strip says with its Undo; the tries end, the strip says hera's line, and
// the question's row is back, saying why, with `(text)` for what he had
// answered, and offering Reply. Reply opens the item with the field holding
// the focus and his words in it, as hera serves them on the item's answer,
// the head saying why and no line of refusal under the field. Sent again,
// with the fleet's word plain, hera takes them: she types them into the
// session's form, and the strip says `Recorded`.
test("theWordsOfAnAnswerThatWasNotDeliveredStandInTheFieldOfTheQuestionThatCameBack", async ({ fresh }, info) => {
  test.setTimeout(BACK_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const { page, seen, id } = await askedDevice(fresh);
  expect(fleet(["set", ASK, "undelivered=at_terminal"]).status, "dev-fleet set dev-ask undelivered=at_terminal").toBe(0);
  const row = rowOf(page, id);
  await expect(row).toBeVisible();
  await waitedOut(page, LIST_SETTLE_MS);
  await pressReply(page, row, phone);
  const item = page.locator('[data-testid="item"][data-item="' + id + '"]'), field = item.getByTestId("bar-text");
  await expect(field).toBeFocused();
  await page.keyboard.type(SAID);
  await waitedOut(page, SETTLE_MS);
  await item.getByTestId("bar-send").click();
  await expect(page.getByTestId("strip-undo")).toBeVisible({ timeout: WRITE_WAIT_MS });
  await expect(page.getByTestId("strip-line")).toHaveText("Replied \u00B7 " + ASK);
  // The tries end: hera's line, and the question is back, saying why.
  await expect(page.getByTestId("strip-line")).toHaveText(NOT_DELIVERED, { timeout: BACK_MS });
  if (phone && (await page.getByTestId("item").count()) > 0) await page.getByTestId("item").getByTestId("item-back").click();
  const why = NOT_DELIVERED + " \u00B7 Your answer: (text)";
  await expect(row.getByTestId("row-not-delivered")).toHaveText(why, { timeout: BACK_MS });
  await waitedOut(page, LIST_SETTLE_MS);
  await pressReply(page, row, phone);
  await expect(item).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(item.getByTestId("item-not-delivered")).toHaveText(why);
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(SAID, { timeout: WRITE_WAIT_MS });
  await expect(item.getByTestId("bar-text-line")).toHaveCount(0);
  // Sent again, the fleet's word plain: hera takes it.
  expect(fleet(["set", ASK, "undelivered=none"]).status, "dev-fleet set dev-ask undelivered=none").toBe(0);
  await waitedOut(page, SETTLE_MS);
  await expect(item.getByTestId("bar-send")).toBeEnabled();
  await item.getByTestId("bar-send").click();
  await expect(page.getByTestId("strip-line")).toHaveText("Replied \u00B7 " + ASK, { timeout: WRITE_WAIT_MS });
  await expect(page.getByTestId("strip-line")).toContainText("Recorded", { timeout: TAKEN_MS });
  await expect(rowOf(page, id), "the row, its question answered").toHaveCount(0);
  await expect.poll(() => seen.responses("POST", "/reply").map((answer) => answer.status), "hera's answers to the two Replies").toEqual([202, 202]);
  expect(seen.bodies("POST", "/reply").map((body) => (body as Record<string, unknown>)["text"]), "the text of each Reply").toEqual([SAID, SAID]);
});

// A Reply that meets a call that is over. He has typed his answer into the
// question's field when the session ends its call and asks the same
// question again: hera makes a new item of the new call, and the old one
// stands a round longer. He sends: the Reply goes to the old item, hera
// types nothing, and her line says so. The new question's row is on the
// list; Reply opens it with the field holding the focus, his words in it
// and her line under them, so that he reads what became of them. Sent from
// there, hera takes them: `Recorded`, and the row is gone.
test("aReplyThatMeetsACallThatIsOverKeepsHisWordsForTheQuestionTheSessionAsksAgain", async ({ fresh }, info) => {
  test.setTimeout(BACK_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const { page, seen, id } = await askedDevice(fresh);
  const row = rowOf(page, id);
  await expect(row).toBeVisible();
  await waitedOut(page, LIST_SETTLE_MS);
  await pressReply(page, row, phone);
  const first = page.locator('[data-testid="item"][data-item="' + id + '"]');
  await expect(first.getByTestId("bar-text")).toBeFocused();
  await page.keyboard.type(SAID);
  await waitedOut(page, SETTLE_MS);
  // The session ends its call and asks again; he sends before hera's reader has looked.
  fleet(["pi-ask", "--end"]);
  expect(fleet(["pi-ask"]).status, "dev-fleet pi-ask, again").toBe(0);
  await first.getByTestId("bar-send").click();
  await expect(page.getByTestId("strip-line")).toHaveText(CHANGED, { timeout: BACK_MS });
  // The screen went on from the old question at his Send: he is left on no screen of a call that is over.
  await expect(first, "the old question's screen").toHaveCount(0);
  if (phone && (await page.getByTestId("item").count()) > 0) await page.getByTestId("item").getByTestId("item-back").click();
  // The question the session asks now: another item's row.
  let next = "";
  await expect.poll(async () => {
    next = (await askRows(page)).find((one) => one !== id) ?? "";
    return next;
  }, { message: "the row of the question asked again", timeout: ROW_WAIT_MS }).not.toBe("");
  const again = rowOf(page, next);
  await expect(again).toBeVisible();
  await waitedOut(page, LIST_SETTLE_MS);
  await pressReply(page, again, phone);
  const item = page.locator('[data-testid="item"][data-item="' + next + '"]'), field = item.getByTestId("bar-text");
  await expect(item).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(SAID, { timeout: WRITE_WAIT_MS });
  await expect(item.getByTestId("bar-text-line")).toHaveText(CHANGED);
  await waitedOut(page, SETTLE_MS);
  await expect(item.getByTestId("bar-send")).toBeEnabled();
  await item.getByTestId("bar-send").click();
  await expect(page.getByTestId("strip-line")).toHaveText("Replied \u00B7 " + ASK, { timeout: WRITE_WAIT_MS });
  await expect(page.getByTestId("strip-line")).toContainText("Recorded", { timeout: TAKEN_MS });
  await expect(rowOf(page, next), "the row, its question answered").toHaveCount(0);
  expect(seen.bodies("POST", "/reply").map((body) => (body as Record<string, unknown>)["text"]), "the text of each Reply").toEqual([SAID, SAID]);
});
