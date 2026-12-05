// pi-warden's approval dialog, in a browser (John's word of 2026-12-04:
// "Another class of yes/no question I'm not seeing in the Inbox are when
// pi-warden asks me for approval to run a risky command."). In its confirm
// mode, the Positron hosts', pi-warden stops a risky call in a dialog of
// two rows, Yes and No, in the session's pane, and writes nothing to the
// session's record until it is answered. The gateway reads the pending
// call off the record and the dialog off the pane, makes an item of the
// two where they agree, and answers it there by an arrow at the most and
// Enter (its readers/wardenscreen.py, shape/wardendialog.py and
// executors/nativewarden.py). The page was not made for it: this spec
// holds what the page draws of it and what comes of each answer.
//
// THE SPEC NEEDS THE GATEWAY'S SIDE, agent-inbox 04a6a619: the reader, the
// shaper, the executor, the fixture `dev-fleet warden`, and the receipt's
// own code for a dialog seen closed. On a gateway without the fixture that
// is no command, and each case fails at its first line.
//
// The session is dev-warden. For the plain dialog and for two calls it is
// the gateway's own fixture (`wardenDialog` of support/fleet.ts), whose
// one command is short. For a long command and a wide one it is the
// suite's stand-in under the same name (`capturedDialog` of
// support/warden.ts): the record and the screen of the gateway's own
// captures of a real dialog, the screen drawn line for line by a pane that
// takes the dialog's keys (support/wardenDialogPane.mjs).
//
// What it holds, in every project it was run in. A dialog is the session's
// one row, a poll under the protected `!`, whose line is the command; its
// buttons are Yes and No in the danger's outline. Its screen has the
// dialog's title as the question, the command whole in the command's
// block, the two answers, and under them the dialog's own line of reasons;
// it has no Reply, no Chat and no More, since the dialog takes no text
// (J141: a control he cannot use is not drawn), and no control of the
// item's own is disabled. One press answers, with no second step: Yes goes
// under the device's hold with its Undo, the receipt is `\u2713 Recorded`,
// the pane's dialog is gone, the record holds the tool's own result, the
// row is gone, and Read names it as his answer. No, pressed on the row, is
// one arrow and Enter in the pane: the row leaves at once, and the record
// holds pi-warden's own words of a call that the user declined.
//
// Two calls held in one message are two dialogs, one after the other, and
// one row at a time. pi-warden writes nothing until the last is answered,
// so hera cannot say of the first Yes that it was recorded: its receipt is
// `Sent: the dialog closed`, final as it stands and in the strip's neutral
// tone, neither a warning nor a success; and the second call is then a row
// of its own. An answer at the terminal while the item
// is open closes it with nothing sent. A command that the dialog cut at
// 500 characters and one of 353 characters on one line are whole in the
// block, wrapped inside it, the cut said under it, with no sideways scroll
// of the page and both answers in reach. And with hera's Auto-approve on,
// a dialog is a row as before and is never answered.
//
// Each case ends the session, whatever became of it, and closes its dialog
// at the terminal first where one stands: a session ended over an open
// dialog leaves its item for hera to let go in her own time, a row that
// the cases after it would meet.
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { openHistory, takeSettingsReports, toTheStream } from "./support/appPage";
import { endWardenDialog, paneKeys, paneText, wardenDialog } from "./support/fleet";
import { itemWrites, LIST_SETTLE_MS, member, open, option, waitedOut, watch } from "./support/page";
import { capturedDialog, endWardenHold, WARDEN, wardenResults } from "./support/warden";
import { atTheStream, commandWhole, HOLD_WAIT_MS, inReach, leftOff, press, RECEIPT_WAIT_MS, recorded, tickAutoApprove, wardenRow, wardenRows } from "./support/wardenPage";

// The dialog's title, which is the item's question (the gateway's shape/wardendialog.py, ASK).
const ASK = "warden: allow this bash call?";
const YES = "Yes", NO = "No";
// The fixture's held commands, the first alone or both in one message, and the dialog's line of pi-warden's reasons (the gateway's devfleet/wardenpanes.py, COMMANDS and WHY).
const CLEAN = "git clean -fd", CLEAN_ALL = "git clean -fdx";
const WHY = "Why: destructive: git clean (removes untracked files)";
// What stands in the pane while a dialog is open: its line of the keys. And what the fixture's session says once its dialogs are answered.
const PANE_DIALOG = "enter select", DONE = "The fixture step is finished.";
// The page's word under a command that its producer cut (src/core/lines.ts, commandClipped).
const CLIPPED = "command clipped";
// hera's line of an item answered at its terminal.
const ANSWERED_THERE = "Answered at the terminal";
// hera's receipt of a Yes whose dialog she saw close while the record holds no result of the call yet (the gateway's vocab.py, `sent` with
// `dialog_closed`), which the page takes for final as it stands (`isSentForGood` of src/core/item/answerFlow.ts).
const CLOSED = "Sent: the dialog closed";
// How long a row that must not come is looked for, and how long a dialog stands under Auto-approve before it is taken for left alone.
const NO_ROW_MS = 8_000, STAYS_MS = 20_000;
// A test of the session: the pairing, the dialog read, the answer, and Read; the tests of two dialogs and of the two captures read two each.
const TEST_MS = 300_000, TWO_TEST_MS = 420_000;

// Whether dev-warden's pane shows a dialog; false where the session has no pane.
function dialogStands(): boolean {
  try {
    return paneText(WARDEN).includes(PANE_DIALOG);
  } catch {
    return false;
  }
}

// The dialog's row, once hera has read it: the session's one row, protected, whose line is `line`, with Yes and No (`wardenRow`).
function dialogRow(page: Page, line: string): Promise<Locator> {
  return wardenRow(page, line, [YES, NO]);
}

// The two answers of the dialog's screen.
function controls(page: Page): Locator[] {
  return [option(page, "1"), option(page, "2")];
}

// The dialog's screen, opened from its row: the dialog's title as its question, under the protected mark; its two answers in the danger's
// outline, neither recommended, both his to press; no Reply, no Chat, no More, nothing behind More options and no second step; under them
// the dialog's line of reasons; and no control of the item's own that cannot be pressed. The item's id.
async function dialogScreen(page: Page, row: Locator): Promise<string> {
  const id = await open(page, row);
  await expect(page.getByTestId("panel-question")).toHaveText(ASK);
  await expect(page.getByTestId("item-header")).toHaveText(/^POLL ! \u00B7 dev-warden \u00B7 hera \u00B7 /);
  // Whose question it is, where an item of its source would say that it waits at a menu.
  await expect(page.getByTestId("item-status")).toHaveText(/^Asked by pi-warden for \d+ min \u00B7 Pi \u00B7 dev-fleet$/);
  const answers = page.getByTestId("option");
  await expect(answers.locator(".item-option-label")).toHaveText([YES, NO]);
  // An answer takes no press for the settle time of a screen that has just come; then both can be pressed.
  await expect.poll(() => answers.evaluateAll((all) => all.map((one) => [one.classList.contains("btn--danger"), one.classList.contains("btn--primary"),
    one.getAttribute("data-key"), one.getAttribute("data-recommended"), (one as HTMLButtonElement).disabled])),
  "the two answers, each of the danger's outline, neither the look's primary one, both his to press").toEqual([[true, false, "1", "false", false], [true, false, "2", "false", false]]);
  for (const absent of ["escape-reply", "escape-chat", "escape-more", "more-options", "bar-confirm"]) await expect(page.getByTestId(absent), absent + " is not drawn").toHaveCount(0);
  await expect(page.getByTestId("item-context"), "the context comes with the item's whole reading").toHaveText(WHY, { timeout: HOLD_WAIT_MS });
  // Nothing of the item is dead. The bar's two chevrons are the pass's own, and one of them rests where the item is the pass's first or its last.
  await expect.poll(() => page.getByTestId("item").locator("button:disabled, input:disabled, select:disabled, [aria-disabled='true']")
    .evaluateAll((all) => all.map((one) => one.getAttribute("data-testid")).filter((name) => name !== "item-prev" && name !== "item-next")),
  "the controls of the item's screen that cannot be pressed").toEqual([]);
  return id;
}

// The session ended, whatever became of the test. Each dialog that stands in its pane is cancelled at the terminal first, as John would
// there, Escape, and its row given its time to leave, so that the case after this one meets no dialog of this one's.
async function ended(page: Page): Promise<void> {
  try {
    if (dialogStands()) {
      for (let dialogs = 0; dialogs < 2 && dialogStands(); dialogs += 1) {
        paneKeys(WARDEN, ["Escape"]);
        await page.waitForTimeout(1_000);
      }
      await expect.poll(() => dialogStands(), "the pane takes Escape").toBe(false);
      await toTheStream(page);
      await expect(wardenRows(page), "the row of a dialog cancelled at its terminal goes").toHaveCount(0, { timeout: HOLD_WAIT_MS });
    }
  } finally {
    endWardenDialog();
    endWardenHold();
  }
}

test("aDialogIsOneProtectedRowAndAScreenWithItsCommandAndItsReasonsAndYesIsRecorded", async ({ fresh }, info) => {
  test.setTimeout(TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const page = await atTheStream(fresh);
  const seen = watch(fresh);
  try {
    wardenDialog();
    const id = await dialogScreen(page, await dialogRow(page, CLEAN));
    await commandWhole(page, CLEAN, 1);
    await expect(page.getByTestId("panel-clipped")).toHaveCount(0);
    // One press answers: no second step stands between it and the hold of the device.
    await press(option(page, "1"), phone);
    await expect(page.getByTestId("strip-line")).toHaveText("Answered " + YES + " \u00B7 " + WARDEN);
    await expect(page.getByTestId("strip-undo")).toBeVisible();
    await recorded(page);
    expect([dialogStands(), paneText(WARDEN).includes(DONE)], "the pane: no dialog, and the session's closing words").toEqual([false, true]);
    expect(wardenResults(), "what the session's record gained: the tool's own result of the call").toEqual(["ran"]);
    expect(seen.bodies("POST", "/answer").map((body) => member(body, "choice")), "the answers written").toEqual(["1"]);
    await toTheStream(page);
    await expect(wardenRows(page)).toHaveCount(0);
    await page.waitForTimeout(NO_ROW_MS);
    await expect(wardenRows(page), "the rows of dev-warden's after its dialog was answered").toHaveCount(0);
    // Read names it as his own answer, and never as one that hera gave for him.
    await openHistory(page);
    const read = page.locator('[data-testid="history-row"][data-item="' + id + '"]');
    await expect(read, "the dialog's row of Read").toBeVisible({ timeout: HOLD_WAIT_MS });
    await expect(read.getByTestId("history-row-title")).toHaveText(WARDEN);
    expect((await read.getByTestId("history-reason").textContent()) ?? "").toMatch(new RegExp("^Answered: " + YES + " \u00B7 " + String.raw`\d+ s$`));
  } finally {
    await ended(page);
  }
});

test("noOnTheRowsOwnButtonGoesInOnePressAndIsRecordedAndTheRowLeavesAtOnce", async ({ fresh }, info) => {
  test.setTimeout(TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const page = await atTheStream(fresh);
  const seen = watch(fresh);
  try {
    wardenDialog();
    const row = await dialogRow(page, CLEAN);
    // A row that has just come to its place takes no write for the list's settle time.
    await waitedOut(page, LIST_SETTLE_MS);
    await press(row.getByTestId("row-options").getByRole("button").nth(1), phone);
    await expect(page.getByTestId("strip-line")).toHaveText("Answered " + NO + " \u00B7 " + WARDEN);
    await expect(wardenRows(page), "a row that he answered leaves at once").toHaveCount(0);
    await recorded(page);
    expect([dialogStands(), paneText(WARDEN).includes(DONE)], "the pane: no dialog, and the session's closing words").toEqual([false, true]);
    expect(wardenResults(), "what the session's record gained: pi-warden's own words of a declined call").toEqual(["declined"]);
    expect(seen.bodies("POST", "/answer").map((body) => member(body, "choice")), "the answers written").toEqual(["2"]);
    await page.waitForTimeout(NO_ROW_MS);
    await expect(wardenRows(page), "the rows of dev-warden's after its dialog was answered").toHaveCount(0);
  } finally {
    await ended(page);
  }
});

test("twoHeldCallsAreTwoDialogsOneRowAtATimeAndTheFirstYesIsSentAndFinalNotRecorded", async ({ fresh }, info) => {
  test.setTimeout(TWO_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const page = await atTheStream(fresh);
  try {
    wardenDialog({ two: true });
    const first = await dialogScreen(page, await dialogRow(page, CLEAN));
    await press(option(page, "1"), phone);
    const strip = page.getByTestId("strip"), line = page.getByTestId("strip-line");
    await expect(line).toHaveText("Answered " + YES + " \u00B7 " + WARDEN);
    // pi-warden writes nothing until the last dialog is answered: hera saw the first close, and cannot say more.
    await expect(line, "hera's receipt of a Yes whose call has no result yet").toHaveText(CLOSED, { timeout: RECEIPT_WAIT_MS });
    await expect(strip, "its tone: none, which reads neither as a failure nor as a success").toHaveAttribute("data-tone", "neutral");
    await expect(page.getByTestId("strip-undo")).toHaveCount(0);
    expect(wardenResults(), "the record, while the second dialog stands").toEqual([]);
    expect(paneText(WARDEN), "the pane: the second call's dialog").toContain(CLEAN_ALL);
    // The second call is a row of its own, and no other row of the session's stands beside it.
    await toTheStream(page);
    const second = await dialogScreen(page, await dialogRow(page, CLEAN_ALL));
    expect(second, "the second dialog's item is another").not.toBe(first);
    await commandWhole(page, CLEAN_ALL, 1);
    await press(option(page, "2"), phone);
    await expect(line).toHaveText("Answered " + NO + " \u00B7 " + WARDEN);
    await recorded(page);
    expect(wardenResults(), "what the session's record gained once the last dialog was answered: the first ran, the second was declined").toEqual(["ran", "declined"]);
    await toTheStream(page);
    await expect(wardenRows(page)).toHaveCount(0);
  } finally {
    await ended(page);
  }
});

test("aDialogAnsweredAtTheTerminalClosesTheOpenItemAndItsRowWithNothingSent", async ({ fresh }, info) => {
  test.setTimeout(TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const page = await atTheStream(fresh);
  const seen = watch(fresh);
  try {
    wardenDialog();
    await dialogScreen(page, await dialogRow(page, CLEAN));
    paneKeys(WARDEN, ["Down"]);
    paneKeys(WARDEN, ["Enter"]);
    await expect(page.getByTestId("item"), "the item's bar, once hera has read the record again").toHaveAttribute("data-bar", "resolved", { timeout: HOLD_WAIT_MS });
    await expect(page.getByTestId("bar-line")).toHaveText(ANSWERED_THERE);
    // The answers that stood under his eye stand there still, and take no press.
    const before = itemWrites(seen).length;
    expect(await page.getByTestId("option").evaluateAll((all) => all.map((one) => (one as HTMLButtonElement).disabled)), "the answers of a closed dialog, each inert").toEqual([true, true]);
    await press(option(page, "1"), phone, true);
    await page.waitForTimeout(1_500);
    expect(itemWrites(seen).slice(before), "what a press on an answer of a closed dialog wrote").toEqual([]);
    expect(wardenResults(), "the session's record holds what was answered at its terminal").toEqual(["declined"]);
    await toTheStream(page);
    await expect(wardenRows(page), "the row of a dialog answered at its terminal goes").toHaveCount(0, { timeout: HOLD_WAIT_MS });
    expect(seen.bodies("POST", "/answer"), "the answers written").toEqual([]);
  } finally {
    await ended(page);
  }
});

test("aCommandThatTheDialogCutAndAWideOneAreWholeInTheirBlockWithBothAnswersInReach", async ({ fresh }, info) => {
  test.setTimeout(TWO_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const page = await atTheStream(fresh);
  try {
    // 13 lines and 925 characters, which the dialog cuts at 500: the item has what the dialog shows, and says that it was cut.
    const long = capturedDialog("long-command");
    expect([long.length, long.split("\n").length], "the capture's long command").toEqual([925, 13]);
    const shown = long.slice(0, 500) + "\u2026";
    await dialogScreen(page, await dialogRow(page, shown));
    await commandWhole(page, shown, shown.split("\n").length);
    await expect(page.getByTestId("panel-clipped")).toHaveText(CLIPPED);
    await inReach(page, controls(page));
    // Yes, from the page, is Enter in the capture's own dialog.
    await press(option(page, "1"), phone);
    await recorded(page);
    expect(wardenResults(), "what the session's record gained").toEqual(["ran"]);
    await ended(page);
    // The list again, which the item's screen covers where the page is one pane.
    await toTheStream(page);
    // One line of 353 characters, which the pane wraps onto three: the item has it as one line, whole.
    const wide = capturedDialog("wide-command");
    expect([wide.length, wide.split("\n").length], "the capture's wide command").toEqual([353, 1]);
    const row = await dialogRow(page, wide);
    await dialogScreen(page, row);
    await commandWhole(page, wide, 2);
    await expect(page.getByTestId("panel-clipped")).toHaveCount(0);
    await inReach(page, controls(page));
    // No is one arrow and Enter there.
    await press(option(page, "2"), phone);
    await recorded(page);
    expect(wardenResults(), "what the session's record gained").toEqual(["declined"]);
  } finally {
    await ended(page);
  }
});

test("withAutoApproveOnADialogIsARowAsBeforeAndIsNeverAnswered", async ({ fresh, guard, browserName }) => {
  test.setTimeout(TEST_MS);
  const page = await atTheStream(fresh);
  try {
    await tickAutoApprove(page);
    wardenDialog();
    const row = await dialogRow(page, CLEAN);
    // It stands for longer than hera takes to approve a plain question of a session's own, and its dialog in the pane with it.
    await page.waitForTimeout(STAYS_MS);
    await expect(row).toHaveCount(1);
    expect([dialogStands(), wardenResults()], "the pane's dialog stands, and the record holds no result").toEqual([true, []]);
  } finally {
    try {
      await ended(page);
    } finally {
      await leftOff(page);
    }
  }
  await takeSettingsReports(guard, browserName, 2);
});
