// The box of a session's question, as hera's reader sees it, has three faces
// (CC-168), in a browser, against the fixture fleet's own session for them,
// dev-ask (support/ask.ts).
//
// - At its list: the options enabled and the Reply on. The row is any
//   question's, its options its buttons.
// - At its editor of a typed answer, empty: hera's reader saw no list to
//   choose from, so every option is disabled with her one reason, `The box
//   is at its typed answer: reply in words`, and the Reply is on. The row
//   lists the options, each label whole, under that reason said once, has
//   the mark `type an answer`, and offers Reply first, as the row of a
//   question with no option does; its screen shows the options, readable
//   and none to press, their one reason once under them, and under that
//   the field of his answer with its Send.
// - Its editor holding words: every option and the Reply disabled with her
//   other reason, `Something is typed in the question's box: answer at the
//   terminal`. The row is the question, its options listed under that
//   reason, and Open: a row he can only open (J189), whose line says where
//   it is answered.
//
// The same item changes between the faces as the reader looks, a round
// after the pane does. The list holds its rules through that (J117): a row
// that offered answers and offers otherwise is drawn as it was, inert,
// where it stood, with `Changed: see the end`, and its new form comes at
// the list's end. And a tap aimed at an option of a box that has just gone
// to its editor is taken by hera and not delivered; the question then comes
// back saying so, `Not delivered: the box is at its typed answer; reply in
// words`, with Reply as its act (CC-167).
//
// Nothing here rides on a stand-in: every item is hera's own, every answer
// and Reply is hers to take, and the box is moved between its faces by keys
// typed into the session's pane, as a hand at the terminal moves it.
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { ASK, askedDevice, controlsOf, endAsk, pressReply } from "./support/ask";
import { readEnv } from "./support/env";
import { paneKeys } from "./support/fleet";
import { HOLD_S, itemWrites, LIST_SETTLE_MS, middleOf, ROW_START, ROW_WAIT_MS, rowOf, SETTLE_MS, waitedOut, WRITE_WAIT_MS } from "./support/page";
import { onlyItsAge, watchPoint, watchRows } from "./support/still";

// hera's reason for every option of a box at its editor, empty, and for every option and the Reply of one whose editor holds words (the gateway's vocabulary).
const OPEN = "The box is at its typed answer: reply in words", HOLDS = "Something is typed in the question's box: answer at the terminal";
// Her line for the receipt of a tap that found the box at its editor, as the question that came back says it.
const NOT_DELIVERED = "Not delivered: the box is at its typed answer; reply in words";
// The fixture's three options, and what he types.
const OPTIONS = ["The scratch store", "The archive store", "Both stores"], SAID = "Use the staging lock, and keep the index.";
// How long a case may take; how long hera's reader may take to see the box's new face, a round and a tick; how long she may take to deliver an
// answer or to end its tries, a hold and a round; and how long a list is read after what was awaited has come.
const FACES_TEST_MS = 300_000, FACE_MS = 40_000, TAKEN_MS = (HOLD_S + 40) * 1_000, AFTER_MS = 3_000;

// The options a row lists in words, and the one reason under them.
async function listedOf(row: Locator): Promise<{ labels: string[]; reasons: string[] }> {
  return { labels: await row.getByTestId("row-listed-option").allTextContents(), reasons: await row.getByTestId("row-listed-reason").allTextContents() };
}

// The row of the item `id` at the face whose options are listed under `reason`: the item's own row, and no row of what was.
function facing(page: Page, id: string, reason: string): Locator {
  return rowOf(page, id).filter({ has: page.getByTestId("row-listed-reason").and(page.getByText(reason, { exact: true })) });
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

// The session is taken away after each case, whatever the case came to.
test.afterEach(() => {
  if (readEnv().fleet) endAsk();
});

// The box at its editor, empty. The row has no option's button and no mark
// for its terminal: it lists the three options, each label whole, under
// hera's reason, said once, and has the mark `type an answer`; Reply is its
// first act, then Open and Mark read, none disabled. Reply opens the item
// with the field holding the focus; the bar shows the three options, each
// whole and none to press, the reason once under them and under none of
// them, and then the field with its Send; what scrolls lists them no second
// time. His words go by the field's Send: hera types them into the box's
// editor, the session takes them, and the strip says `Recorded`.
test("aBoxAtItsTypedAnswerIsARowThatListsItsOptionsUnderOneReasonAndTakesHisWords", async ({ fresh }, info) => {
  test.setTimeout(FACES_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const { page, seen, id } = await askedDevice(fresh, ["--options", "--editor"]);
  const row = rowOf(page, id);
  await expect(row).toBeVisible();
  await expect(row.getByTestId("row-listed-reason")).toHaveText(OPEN, { timeout: FACE_MS });
  expect(await listedOf(row), "what the row lists").toEqual({ labels: OPTIONS, reasons: [OPEN] });
  await expect(row.locator('[data-testid="row-options"], [data-testid="row-action"][data-action^="answer:"]')).toHaveCount(0);
  await expect(row.getByTestId("row-mark").filter({ hasText: /^type an answer$/ })).toHaveCount(1);
  await expect(row.getByTestId("row-mark").filter({ hasText: "answer at the terminal" })).toHaveCount(0);
  await waitedOut(page, LIST_SETTLE_MS);
  expect(await controlsOf(row), "the row's controls").toEqual([["row-open", null, false], ["row-action", "reply", false], ["row-action", "open", false], ["row-action", "read", false],
    ["row-more", null, false]]);

  await pressReply(page, row, phone);
  const item = page.locator('[data-testid="item"][data-item="' + id + '"]'), field = item.getByTestId("bar-text");
  await expect(item).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(field).toBeFocused();
  await expect(item.getByTestId("bar")).toHaveAttribute("data-words", "true");
  // The options, each whole and none to press; their one reason once, under them and over the field; no Reply, no Chat, and no second list of them.
  await expect(item.getByTestId("bar").locator('[data-testid="option"] .item-option-label')).toHaveText(OPTIONS);
  await expect(item.locator('[data-testid="option"]:not(:disabled)')).toHaveCount(0);
  await expect(item.getByTestId("bar-options-reason")).toHaveText([OPEN]);
  await expect(item.locator('[data-testid="option-reason"], [data-testid="item-options"], [data-testid="escape-reply"], [data-testid="escape-chat"]')).toHaveCount(0);
  const [optionsBox, reasonBox, fieldBox] = [await item.getByTestId("bar-options").boundingBox(), await item.getByTestId("bar-options-reason").boundingBox(), await field.boundingBox()];
  expect([(optionsBox?.y ?? 0) < (reasonBox?.y ?? 0), (reasonBox?.y ?? 0) < (fieldBox?.y ?? 0)], "the options over their reason, and the reason over the field").toEqual([true, true]);

  await page.keyboard.type(SAID);
  await waitedOut(page, SETTLE_MS);
  await item.getByTestId("bar-send").click();
  await expect(page.getByTestId("strip-undo")).toBeVisible({ timeout: WRITE_WAIT_MS });
  await expect(page.getByTestId("strip-line")).toHaveText("Replied \u00B7 " + ASK);
  await expect(page.getByTestId("strip-line")).toContainText("Recorded", { timeout: TAKEN_MS });
  await expect(rowOf(page, id), "the row, its question answered").toHaveCount(0);
  expect(seen.responses("POST", "/reply").map((answer) => answer.status), "hera's answers to the Reply").toEqual([202]);
  expect(itemWrites(seen).filter((path) => !path.endsWith("/seen") && !path.endsWith("/reply")), "the other writes to any item").toEqual([]);
});

// The box with words in its editor. The row is the question, its three
// options listed under hera's reason, which says that it is answered at the
// terminal, and Open and Mark read: no Reply, no option's button, nothing
// disabled. Its screen has every option where an answer's button stands,
// none to press, with the reason; no field, no Reply and no Chat; and the
// terminal's view, which he can press. Nothing is written.
test("aBoxWhoseEditorHoldsWordsIsARowHeCanOnlyOpenThatSaysWhereItIsAnswered", async ({ fresh }) => {
  test.setTimeout(FACES_TEST_MS);
  const { page, seen, id } = await askedDevice(fresh, ["--options", "--words"]);
  const row = rowOf(page, id);
  await expect(row).toBeVisible();
  await expect(row.getByTestId("row-listed-reason")).toHaveText(HOLDS, { timeout: FACE_MS });
  expect(await listedOf(row), "what the row lists").toEqual({ labels: OPTIONS, reasons: [HOLDS] });
  await expect(row.locator('[data-testid="row-options"], [data-testid="row-action"][data-action^="answer:"]')).toHaveCount(0);
  await waitedOut(page, LIST_SETTLE_MS);
  expect(await controlsOf(row), "the row's controls").toEqual([["row-open", null, false], ["row-action", "open", false], ["row-action", "read", false], ["row-more", null, false]]);

  await row.getByTestId("row-open").click({ position: ROW_START });
  const item = page.locator('[data-testid="item"][data-item="' + id + '"]');
  await expect(item).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(item.getByTestId("option")).toHaveCount(3);
  await expect(item.locator('[data-testid="option"]:not(:disabled)')).toHaveCount(0);
  await expect(item.getByTestId("option-reason").first()).toHaveText(HOLDS);
  await expect(item.locator('[data-testid="bar-text"], [data-testid="escape-reply"], [data-testid="escape-chat"], [data-testid="composer"]')).toHaveCount(0);
  await expect(item.getByTestId("item-pane")).toBeEnabled();
  expect(itemWrites(seen).filter((path) => !path.endsWith("/seen")), "the writes to any item").toEqual([]);
});

// The box goes from its list to its editor while the list is shown, a mouse
// at rest on the row's first option. Until hera's reader has looked, the row
// is as it was. Then, in every frame, the point under the mouse reads as it
// read and stands where it stood: the row is drawn as it was, a row of what
// was that takes no press, with `Changed: see the end`; no row that stood
// moves; and the question's new form is the list's last row, with its
// options listed under hera's reason and Reply as its first act. A press of
// the mouse where it rests answers nothing. On a phone no pointer rests, and
// the row of what was leaves by itself, moving no row above it.
test("aBoxThatGoesToItsTypedAnswerUnderHisPointerMovesNothingAndItsNewFormComesAtTheListsEnd", async ({ fresh }, info) => {
  test.setTimeout(FACES_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const { page, seen, id } = await askedDevice(fresh, ["--options"]);
  const row = rowOf(page, id);
  await expect(row.locator('[data-testid="row-action"][data-action^="answer:"]')).toHaveCount(3);
  await waitedOut(page, LIST_SETTLE_MS);
  const at = await middleOf(row.locator('[data-testid="row-action"][data-action="answer:1"]'));
  if (!phone) await page.mouse.move(at.x, at.y);
  await waitedOut(page, LIST_SETTLE_MS);
  const endPoint = await watchPoint(page, at.x, at.y), endRows = await watchRows(page);

  // A hand at the terminal: the pointer goes round to the box's last row, and Enter opens its editor.
  paneKeys(ASK, ["Up", "Enter"]);
  const anew = facing(page, id, OPEN);
  await expect(anew, "the question's new form").toBeVisible({ timeout: FACE_MS });
  await page.waitForTimeout(AFTER_MS);
  const point = await endPoint(), rows = await endRows();
  expect(rows.frames, "the frames read").toBeGreaterThan(10);
  expect(rows.moved.filter((one) => !one.includes(id)), "what moved of the other rows that stood").toEqual([]);
  expect(await listedOf(anew), "what the new form lists").toEqual({ labels: OPTIONS, reasons: [OPEN] });
  await waitedOut(page, LIST_SETTLE_MS);
  expect((await controlsOf(anew)).map(([, action, off]) => [action, off]), "the new form's controls").toEqual([[null, false], ["reply", false], ["open", false], ["read", false], [null, false]]);
  if (!phone) {
    // Under the mouse: the same control with the same words at the same place in every frame. Once, it is the row of what was's own, the
    // option's button as it stood, which takes no press; nothing else of what stands there changes.
    const became = "[row " + id + " | row-action answer:1 | " + (OPTIONS[0] ?? "") + "] -> [row was " + id + " | row-action answer:1 | " + (OPTIONS[0] ?? "") + "]";
    expect([point.changed.filter((one) => !onlyItsAge(one)).map((one) => one.replace(/^\d+ ms: /, "")), point.replaced.length, point.takes],
      "what changed under the mouse, in how many frames another element stood there, and whether it takes his press").toEqual([[became], 1, false]);
    // The row he had before him stands as it was, a row of what was, and says what became of it; the new form is the list's last row.
    const was = page.locator('[data-testid="stream"] [data-testid="row"][data-was="' + id + '"]');
    await expect(was).toHaveCount(1);
    await expect(was.getByTestId("row-stale")).toHaveText("Changed: see the end");
    expect(rows.last.at(-1), "the list's last row, as the watch names the new row of an item whose earlier row stands as it was").toBe(id + " (anew)");
    // A press where the mouse rests answers nothing.
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(AFTER_MS);
  }
  expect(itemWrites(seen).filter((path) => !path.endsWith("/seen")), "the writes to any item").toEqual([]);
});

// A tap that crosses the change: the box goes to its editor, and he taps an
// option before hera's reader has looked. hera takes the answer, finds the
// box at its typed answer, and types nothing: the strip says her line, and
// the question comes back with it, his answer named, its options listed
// under her reason and Reply as its first act. His words then go by the
// field, into the box's editor, and are recorded.
test("aTapAtABoxThatHasJustGoneToItsTypedAnswerComesBackSayingSoAndHisWordsAnswerIt", async ({ fresh }, info) => {
  test.setTimeout(FACES_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const { page, seen, id } = await askedDevice(fresh, ["--options"]);
  const row = rowOf(page, id);
  const first = row.locator('[data-testid="row-action"][data-action="answer:1"]');
  await expect(first).toBeVisible();
  await waitedOut(page, LIST_SETTLE_MS);
  paneKeys(ASK, ["Up", "Enter"]);
  if (!phone) await row.hover();
  await first.click();
  await expect(page.getByTestId("strip-line")).toHaveText("Answered " + (OPTIONS[0] ?? "") + " \u00B7 " + ASK, { timeout: WRITE_WAIT_MS });
  await expect(page.getByTestId("strip-line")).toHaveText(NOT_DELIVERED, { timeout: TAKEN_MS });
  const back = facing(page, id, OPEN);
  await expect(back, "the question, back at its new face").toBeVisible({ timeout: TAKEN_MS });
  await expect(back.getByTestId("row-not-delivered")).toHaveText(NOT_DELIVERED + " \u00B7 Your answer: 1 \u00B7 " + (OPTIONS[0] ?? ""));
  expect(await listedOf(back), "what the row lists").toEqual({ labels: OPTIONS, reasons: [OPEN] });
  await waitedOut(page, LIST_SETTLE_MS);
  await pressReply(page, back, phone);
  const item = page.locator('[data-testid="item"][data-item="' + id + '"]'), field = item.getByTestId("bar-text");
  await expect(item).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(field).toBeFocused();
  await page.keyboard.type(SAID);
  await waitedOut(page, SETTLE_MS);
  await item.getByTestId("bar-send").click();
  await expect(page.getByTestId("strip-line")).toHaveText("Replied \u00B7 " + ASK, { timeout: WRITE_WAIT_MS });
  await expect(page.getByTestId("strip-line")).toContainText("Recorded", { timeout: TAKEN_MS });
  await expect(rowOf(page, id), "the row, its question answered").toHaveCount(0);
  expect([seen.responses("POST", "/answer").map((answer) => answer.status), seen.responses("POST", "/reply").map((answer) => answer.status)], "hera's answers to the tap and to the Reply")
    .toEqual([[202], [202]]);
});
