// The box of a session's question, as hera's reader sees it, has three faces
// (CC-168, CC-196), in a browser, against the fixture fleet's own session for
// them, dev-ask (support/ask.ts).
//
// - At its list: the options enabled and the Reply on. The row is any
//   question's, its options its buttons.
// - At its editor of a typed answer, empty: no list is there to choose from,
//   and hera types the label of the option he taps as his answer (John's
//   J237 of 2026-12-17: "Yes, send the label as text"). The row is as it was
//   at the list, its options its buttons; the item's screen has the options
//   to press and, in the room over them, one line: `A tap is sent as your
//   typed answer`. A tap is taken, typed into the editor and recorded.
// - Its editor holding words: every option and the Reply disabled with her
//   reason, `Something is typed in the question's box: answer at the
//   terminal`. The row is the question, its options listed under that
//   reason, and Open: a row he can only open (J189), whose line says where
//   it is answered.
//
// The same item changes between the faces as the reader looks, a round
// after the pane does. From the list to the empty editor nothing that he can
// press changes: the bar's options stand where they stood in every frame,
// and the line comes in room that was there. From the list to an editor
// that holds words the list holds its rules (J117): a row that offered
// answers and offers otherwise is drawn as it was, inert, where it stood,
// with `Changed: see the end`, and its new form comes at the list's end.
// And a tap aimed at an option of a box that has just gone to its editor
// answers the question with that option's words, at once where hera's
// reader has looked by the time the tap's hold ends, and else at his second
// tap, the first having come back `Not delivered: the box is at its typed
// answer; reply in words` (CC-167).
//
// Nothing here rides on a stand-in: every item is hera's own, every answer
// and Reply is hers to take, and the box is moved between its faces by keys
// typed into the session's pane, as a hand at the terminal moves it.
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { ASK, askedDevice, controlsOf, endAsk } from "./support/ask";
import { readEnv } from "./support/env";
import { paneKeys } from "./support/fleet";
import { answersOf, HOLD_S, itemWrites, LIST_SETTLE_MS, middleOf, RECORDED, ROW_START, ROW_WAIT_MS, rowOf, SETTLE_MS, waitedOut, WRITE_WAIT_MS } from "./support/page";
import { onlyItsAge, watchPanel, watchPoint, watchRows } from "./support/still";

// hera's reason for every option and the Reply of a box whose editor holds words (the gateway's vocabulary), and the page's line over the
// options of a box at its editor, empty (src/core/lines.ts).
const HOLDS = "Something is typed in the question's box: answer at the terminal", TYPED = "A tap is sent as your typed answer";
// Her line for the receipt of a tap that found the box at its editor, as the question that came back says it.
const NOT_DELIVERED = "Not delivered: the box is at its typed answer; reply in words";
// The fixture's three options.
const OPTIONS = ["The scratch store", "The archive store", "Both stores"];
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

// The box at its editor, empty. The row is a poll's, tagged so, with its
// three options as its buttons, no option listed in words, no mark that
// sends him to his keyboard or to the terminal, and nothing disabled. The
// item's screen has the three options, each to press; over them, in the
// room that every options bar keeps there, the one line that says what a
// tap does; no field in the answers' place; and its Reply. A tap on the
// second option is taken: hera types that option's label into the box's
// editor, the session takes it as his typed answer, and the strip says
// `Recorded`, which she says only of a record that holds his words.
test("aBoxAtItsTypedAnswerKeepsItsOptionsUnderOneLineAndATapIsTypedAsItsLabel", async ({ fresh }) => {
  test.setTimeout(FACES_TEST_MS);
  const { page, seen, id } = await askedDevice(fresh, ["--options", "--editor"]);
  const row = rowOf(page, id);
  await expect(row).toBeVisible();
  await expect(row.getByTestId("row-kind")).toHaveText("POLL");
  await expect(row.locator('[data-testid="row-listed-option"], [data-testid="row-listed-reason"]')).toHaveCount(0);
  await expect(row.getByTestId("row-mark").filter({ hasText: /^type an answer$|answer at the terminal/ })).toHaveCount(0);
  await waitedOut(page, LIST_SETTLE_MS);
  expect((await controlsOf(row)).filter(([, , off]) => off), "the row's disabled controls").toEqual([]);

  await row.getByTestId("row-open").click({ position: ROW_START });
  const item = page.locator('[data-testid="item"][data-item="' + id + '"]'), bar = item.getByTestId("bar");
  await expect(item).toBeVisible({ timeout: ROW_WAIT_MS });
  // hera's reader has looked: the line that says what a tap does, once, in the room over the options.
  const line = bar.getByTestId("bar-offline-room").getByTestId("bar-typed-taps");
  await expect(line).toHaveText([TYPED], { timeout: FACE_MS });
  await expect(bar.locator('[data-testid="option"] .item-option-label')).toHaveText(OPTIONS);
  await expect(bar.locator('[data-testid="option"]:not(:disabled)')).toHaveCount(3);
  await expect(item.locator('[data-testid="option-reason"], [data-testid="bar-options-reason"], [data-testid="bar-text"], [data-testid="bar-offline"]')).toHaveCount(0);
  await expect(bar).not.toHaveAttribute("data-words", "true");
  await expect(item.getByTestId("escape-reply")).toBeVisible();
  const [lineBox, optionsBox] = [await line.boundingBox(), await bar.getByTestId("bar-options").boundingBox()];
  expect((lineBox?.y ?? 0) + (lineBox?.height ?? 0) <= (optionsBox?.y ?? 0) + 0.5, "the line over the options").toBe(true);

  await waitedOut(page, SETTLE_MS);
  await bar.locator('[data-testid="option"][data-key="2"]').click();
  await expect(page.getByTestId("strip-undo")).toBeVisible({ timeout: WRITE_WAIT_MS });
  await expect(page.getByTestId("strip-line")).toHaveText("Answered " + (OPTIONS[1] ?? "") + " \u00B7 " + ASK);
  await expect(page.getByTestId("strip-line")).toContainText(RECORDED, { timeout: TAKEN_MS });
  await expect(rowOf(page, id), "the row, its question answered").toHaveCount(0);
  expect(seen.responses("POST", "/answer").map((answer) => answer.status), "hera's answers to the tap").toEqual([202]);
  expect(itemWrites(seen).filter((path) => !path.endsWith("/seen") && !path.endsWith("/answer")), "the other writes to any item").toEqual([]);
});

// The box with words in its editor. The row is the question, its three
// options listed under hera's reason, which says that it is answered at the
// terminal, and Mark read at its end, with no Open since J253 (its own
// control opens it): no Reply, no option's button, nothing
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
  expect(await controlsOf(row), "the row's controls").toEqual([["row-open", null, false], ["row-action", "read", false], ["row-action", "flag", false], ["row-more", null, false]]);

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

// The box goes from its list to its editor, empty, while the item's screen
// is shown, a mouse at rest on its first option. In every frame each control
// of the panel stands where it stood and reads as it read, the option under
// the mouse among them; no row of the list moves, and none is drawn as a
// row of what was: the question offers what it offered. What comes is the
// one line over the options, in room that was there. A press of the mouse
// where it rests then answers with that option: hera types its label.
test("aBoxThatGoesToItsEmptyEditorUnderHisPointerMovesNothingAndAPressThereIsTyped", async ({ fresh }, info) => {
  test.setTimeout(FACES_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const { page, seen, id } = await askedDevice(fresh, ["--options"]);
  const row = rowOf(page, id);
  await expect(answersOf(row).or(row.getByTestId("row-open")).first()).toBeVisible();
  await waitedOut(page, LIST_SETTLE_MS);
  await row.getByTestId("row-open").click({ position: ROW_START });
  const item = page.locator('[data-testid="item"][data-item="' + id + '"]'), bar = item.getByTestId("bar"), first = bar.locator('[data-testid="option"][data-key="1"]');
  await expect(first).toBeEnabled({ timeout: ROW_WAIT_MS });
  await expect(bar.getByTestId("bar-typed-taps")).toHaveCount(0);
  await waitedOut(page, LIST_SETTLE_MS);
  const at = await middleOf(first), stood = await first.boundingBox();
  if (!phone) await page.mouse.move(at.x, at.y);
  await waitedOut(page, LIST_SETTLE_MS);
  const endPoint = await watchPoint(page, at.x, at.y), endPanel = await watchPanel(page), endRows = phone ? null : await watchRows(page);

  // A hand at the terminal: the pointer goes round to the box's last row, and Enter opens its editor.
  paneKeys(ASK, ["Up", "Enter"]);
  await expect(bar.getByTestId("bar-typed-taps"), "the line, once hera's reader has looked").toHaveText([TYPED], { timeout: FACE_MS });
  await page.waitForTimeout(AFTER_MS);
  const point = await endPoint(), panel = await endPanel(), rows = endRows === null ? null : await endRows();
  expect(panel.frames, "the frames read").toBeGreaterThan(10);
  expect([panel.changed, panel.covered], "what changed of the panel's controls, and what was laid over them").toEqual([[], []]);
  expect([point.changed, point.replaced.length, point.takes], "what changed under the mouse, and whether it takes his press").toEqual([[], 0, true]);
  expect(await first.boundingBox(), "the first option's box").toEqual(stood);
  if (rows !== null) {
    expect([rows.moved, rows.came, Object.keys(rows.stale)], "the rows that moved or came, and the rows of what was").toEqual([[], [], []]);
    expect(rows.changed.filter((one) => !onlyItsAge(one)), "what changed of the rows that stood").toEqual([]);
  }
  await expect(page.locator('[data-testid="stream"] [data-testid="row"][data-was="' + id + '"]')).toHaveCount(0);

  // A press where the mouse rests, and a tap there on a phone, answers with the first option, typed.
  if (phone) await first.click();
  else {
    await page.mouse.down();
    await page.mouse.up();
  }
  await expect(page.getByTestId("strip-line")).toHaveText("Answered " + (OPTIONS[0] ?? "") + " \u00B7 " + ASK, { timeout: WRITE_WAIT_MS });
  await expect(page.getByTestId("strip-line")).toContainText(RECORDED, { timeout: TAKEN_MS });
  await expect(rowOf(page, id), "the row, its question answered").toHaveCount(0);
  expect(seen.responses("POST", "/answer").map((answer) => answer.status), "hera's answers to the press").toEqual([202]);
});

// The box goes from its list to an editor that holds words while the list
// is shown, a mouse at rest on the row's first option. Until hera's reader
// has looked, the row is as it was. Then, in every frame, the point under
// the mouse reads as it read and stands where it stood: the row is drawn as
// it was, a row of what was that takes no press, with `Changed: see the
// end`; no row that stood moves; and the question's new form is the list's
// last row, with its options listed under hera's reason and its own control
// as its act, Mark read at its end (and Open before it until J253). A press
// of the mouse where it rests answers nothing. On a phone no
// pointer rests, and the row of what was leaves by itself, moving no row
// above it.
test("aBoxWhoseEditorTakesWordsUnderHisPointerMovesNothingAndItsNewFormComesAtTheListsEnd", async ({ fresh }, info) => {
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

  // A hand at the terminal: the pointer goes round to the box's last row, Enter opens its editor, and a letter is typed there.
  paneKeys(ASK, ["Up", "Enter", "x"]);
  const anew = facing(page, id, HOLDS);
  await expect(anew, "the question's new form").toBeVisible({ timeout: FACE_MS });
  await page.waitForTimeout(AFTER_MS);
  const point = await endPoint(), rows = await endRows();
  expect(rows.frames, "the frames read").toBeGreaterThan(10);
  expect(rows.moved.filter((one) => !one.includes(id)), "what moved of the other rows that stood").toEqual([]);
  expect(await listedOf(anew), "what the new form lists").toEqual({ labels: OPTIONS, reasons: [HOLDS] });
  await waitedOut(page, LIST_SETTLE_MS);
  expect((await controlsOf(anew)).map(([, action, off]) => [action, off]), "the new form's controls").toEqual([[null, false], ["read", false], ["flag", false], [null, false]]);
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
// option on the list's row before hera's reader has looked. hera takes the
// answer. Where her reader has looked by the time the tap's hold ends, she
// types the option's label and it is recorded. Where it has not, she types
// nothing: the strip says her line, and the question comes back with it,
// his answer named, its options its buttons still; its screen then says
// what a tap does, and his second tap is typed and recorded. Either way the
// question is answered by the option he tapped, as his words, and no word
// is typed by him.
test("aTapAtABoxThatHasJustGoneToItsTypedAnswerIsTypedAtOnceOrAtItsSecondTry", async ({ fresh }, info) => {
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
  const strip = page.getByTestId("strip-line");
  await expect(strip).toHaveText("Answered " + (OPTIONS[0] ?? "") + " \u00B7 " + ASK, { timeout: WRITE_WAIT_MS });
  await expect(strip).toHaveText(new RegExp(RECORDED + "|^" + NOT_DELIVERED + "$"), { timeout: TAKEN_MS });
  const typedAtOnce = ((await strip.textContent()) ?? "").includes(RECORDED);
  if (!typedAtOnce) {
    const back = rowOf(page, id).filter({ has: page.getByTestId("row-not-delivered") });
    await expect(back, "the question, back").toBeVisible({ timeout: TAKEN_MS });
    await expect(back.getByTestId("row-not-delivered")).toHaveText(NOT_DELIVERED + " \u00B7 Your answer: 1 \u00B7 " + (OPTIONS[0] ?? ""));
    await expect(back.locator('[data-testid="row-listed-option"], [data-testid="row-listed-reason"]')).toHaveCount(0);
    await waitedOut(page, LIST_SETTLE_MS);
    await back.getByTestId("row-open").click({ position: ROW_START });
    const item = page.locator('[data-testid="item"][data-item="' + id + '"]');
    await expect(item.getByTestId("bar-typed-taps")).toHaveText([TYPED], { timeout: FACE_MS });
    await waitedOut(page, SETTLE_MS);
    await item.locator('[data-testid="bar"] [data-testid="option"][data-key="1"]').click();
    await expect(strip).toHaveText("Answered " + (OPTIONS[0] ?? "") + " \u00B7 " + ASK, { timeout: WRITE_WAIT_MS });
    await expect(strip).toContainText(RECORDED, { timeout: TAKEN_MS });
  }
  await expect(rowOf(page, id), "the row, its question answered").toHaveCount(0);
  expect([seen.responses("POST", "/answer").map((answer) => answer.status), seen.responses("POST", "/reply").map((answer) => answer.status)], "hera's answers to his taps, and to no Reply")
    .toEqual([typedAtOnce ? [202] : [202, 202], []]);
});
