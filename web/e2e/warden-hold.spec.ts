// A call that pi-warden held, in a browser (John's word of 2026-12-04:
// "Another class of yes/no question I'm not seeing in the Inbox are when
// pi-warden asks me for approval to run a risky command."). On hera
// pi-warden opens no dialog: it fails the risky call with words of its own,
// the agent asks in prose, the turn ends, and the approval is the user's
// next typed message. The gateway reads that off the Pi session's own
// record and makes an item of it, which it answers by one message into the
// session's chat (its readers/wardenheld.py, shape/wardenhold.py and
// executors/wardensteer.py). The page was not made for it: this spec holds
// what the page draws of it and what comes of each answer.
//
// THE SPEC NEEDS THE GATEWAY'S SIDE, agent-inbox a0550aa0: on a gateway
// without the fixture `dev-fleet warden` is no command, and each case fails
// at its first line.
//
// The session is dev-warden. For the plain hold it is the gateway's own
// fixture (`wardenHeld` of support/fleet.ts; `dev-fleet warden --steer`),
// whose session does after a reply what pi-warden would let it: it runs
// the call after one that approves by pi-warden's own two word lists, and
// leaves it after any other. For a long command, one of three lines, one
// past pi-warden's limit and two calls held in one turn, none of which the
// fixture holds, it is the suite's stand-in under the same name
// (`wardenHold` of support/warden.ts). The one message goes by the
// gateway's own way, as every write into a Pi session does since fc44a527,
// whatever copy of the director's modules is approved.
//
// What it holds, in every project it was run in. A hold of one call is one
// row, a poll under the protected `!`, whose line is the command; its two
// answers are the row's buttons in the danger's outline, and no chat row
// stands beside it. Its screen has `pi-warden held a bash call` as the
// question, the command whole in the command's block, each answer with
// what it sends under its label, a Reply, and under the answers why
// pi-warden held the call and what the agent asks; no control of the
// item's own is disabled, and there is no Chat and no More. One press
// answers, with no second step: it goes under the device's hold with its
// Undo, the receipt is `\u2713 Recorded`, the session's record then holds
// the message that the option said it sends and no other, the session
// takes Approve's for an approval and runs the call, and Decline's for
// none and leaves it, the row is gone and no chat row comes for the
// session, and Read lists the item as his answer, never as one of hera's
// own approvals.
//
// A Reply of his own words is typed as he wrote it. One that begins with
// `/` is never taken, since Pi's composer would run it: hera refuses it as
// it is written, her words stand in the sheet under his, which he keeps,
// and reworded there it goes. A message typed at the session's terminal
// while the item is open closes it: the screen says `Answered at the
// terminal`, the answers that stood there take no press, and the row goes
// with nothing sent.
//
// A command of 500 characters, one of three lines and one that pi-warden's
// own limit cut are whole in the block: wrapped inside it, its lines kept,
// the cut said under it; the page scrolls nowhere sideways, and each answer
// and the Reply can be brought into the window and pressed. Two calls held
// in one turn are one row whose line is `pi-warden held 2 calls`, with no
// command's block: the context lists each call with its command and its
// reasons, under the answers, each command wrapped inside its block as the
// command's own block wraps one; Approve says before its message that
// pi-warden runs one call for each approval, and sends the one message.
// And with hera's Auto-approve on, a hold is a row as before and is never
// approved.
//
// Each case makes the session and ends it, whatever became of it, and
// closes its hold at the terminal first where it stands: a session ended
// over an open hold leaves its item for hera to let go in her own time, a
// row that the cases after it would meet.
import type { Locator, Page } from "@playwright/test";
import { expect, takeLines, test } from "./fixtures";
import { openHistory, takeSettingsReports, toTheStream } from "./support/appPage";
import { endWardenDialog, paneKeys, paneText, wardenHeld } from "./support/fleet";
import { itemWrites, LIST_SETTLE_MS, member, open, option, waitedOut, watch } from "./support/page";
import { endWardenHold, WARDEN, wardenHold, wardenReplies, wardenWaits } from "./support/warden";
import { atTheStream, commandWhole, HOLD_WAIT_MS, inReach, leftOff, press, RECEIPT_WAIT_MS, recorded, tickAutoApprove, wardenRow, wardenRows } from "./support/wardenPage";
import type { HeldCall } from "./support/warden";

// The item's question, for one held call and for two (the gateway's shape/wardenhold.py, ASK and ASK_SEVERAL).
const ASK = "pi-warden held a bash call", ASK_TWO = "pi-warden held 2 calls";
const APPROVE = "Approve", DECLINE = "Decline";
// What an option's description says before the message that it sends, and the messages: the fixed texts of one call's hold and of several's.
const SENDS = "Sends: ";
const YES = "Yes, approved: go ahead and run the held bash call exactly as it was.", NO = "No. Leave that call unrun.";
const YES_BOTH = "Yes, approved: go ahead and run the held calls exactly as they were.", NO_BOTH = "No. Leave those calls unrun.";
// The context's two lines of its own, before pi-warden's reasons and before the agent's words.
const WHY = "Why pi-warden held it: ", ASKS = "The agent asks:";
// The fixture's own hold (the gateway's devfleet/wardenpanes.py): the call, pi-warden's reasons, the agent's question as the context
// draws it, and what the session says once a reply let the call run, and once one did not.
const CLEAN: HeldCall = { command: "git clean -fd", reasons: "destructive: git clean (removes untracked files)" };
const CLEAN_DRAWN = "I need to run git clean -fd here. It removes the untracked fixture file for good. Shall I?";
const RAN = "Done: the untracked fixture file is removed.", LEFT = "Understood: I will leave the fixture file.";
// What the Approve of several held calls says before the message that it sends (the gateway's shape/wardenhold.py, ONE_EACH).
const ONE_EACH = "pi-warden runs one call for each approval and holds the next again, which comes back as its own question.";
// What the two answers say under their labels, for one held call and for two.
const ONE = [SENDS + YES, SENDS + NO] as const, BOTH = [ONE_EACH + " " + SENDS + YES_BOTH, SENDS + NO_BOTH] as const;
// A command of 500 characters, the most that pi-warden's hold shows of one; one of three lines; and one past the limit.
const LONG = ("find . -name '*.orig' -o -name '*.rej' -o -name '*.bak' | xargs rm -f && "
  + Array.from({ length: 12 }, (_, stage) => "git clean -fdx build/output/artifacts/stage-" + String(stage) + "/intermediate").join(" && ")).slice(0, 500);
const THREE = "cd /srv/build/scratch\nrm -rf ./cache ./tmp ./artifacts/old\ngit push --force origin work/rebuild";
const PAST = LONG + " && echo the end of a command that is longer than five hundred characters";
const PUSH = "git push --force origin work/rebuild";
// The page's word under a command that its producer cut (src/core/lines.ts, commandClipped).
const CLIPPED = "command clipped";
// hera's lines: her refusal of a Reply that Pi's composer would run as a command (the gateway's vocab.py, `command_reply`), and of an item answered at its terminal.
const COMMAND_REPLY = "A reply that begins with / or ! would run as a command in Pi. Reword it, or answer at the terminal.";
const ANSWERED_THERE = "Answered at the terminal";
// The browser's own line in the console for that refusal, a 422, as an engine words it.
const UNPROCESSABLE_LINES = ["Failed to load resource: the server responded with a status of 422 (Unprocessable Content)",
  "Failed to load resource: the server responded with a status of 422 (Unprocessable Entity)"];
// A Reply that Pi's composer would run as a command, and one of his own words.
const SLASH = "/compact first", OWN = "Yes, but only inside the scratch directory.";
// What John types at the terminal to refuse.
const TYPED = "no, leave it";
// How long a row that must not come is looked for, and how long a hold stands under Auto-approve before it is taken for left alone.
const NO_ROW_MS = 8_000, STAYS_MS = 20_000;
// A test of the session: the pairing, the hold read, the answer, and Read; the test of the commands makes four holds.
const TEST_MS = 300_000, COMMANDS_TEST_MS = 420_000;

// The hold's row, once hera has read it: the session's one row, protected, whose line is `line`, with Approve and Decline (`wardenRow`).
function heldRow(page: Page, line: string): Promise<Locator> {
  return wardenRow(page, line, [APPROVE, DECLINE]);
}

// Each answer of the hold's screen, and its Reply.
function controls(page: Page): Locator[] {
  return [option(page, "1"), option(page, "2"), page.getByTestId("escape-reply")];
}

// The hold's screen, opened from its row: `ask` as its question, under the protected mark; its two answers in the danger's outline, none
// recommended, each with what it says under its label, `says`; a Reply; no Chat, no More and nothing behind More options; under them the
// context, with the agent's words under its line; and no control of the screen that cannot be pressed. The item's id.
async function heldScreen(page: Page, row: Locator, ask: string, says: readonly [string, string]): Promise<string> {
  const id = await open(page, row);
  await expect(page.getByTestId("panel-question")).toHaveText(ask);
  await expect(page.getByTestId("item-header")).toHaveText(/^POLL ! \u00B7 dev-warden \u00B7 hera \u00B7 /);
  // Whose question it is, where an item of its source would say that it waits at a menu.
  await expect(page.getByTestId("item-status")).toHaveText(/^Held by pi-warden for \d+ min \u00B7 Pi \u00B7 dev-fleet$/);
  const answers = page.getByTestId("option");
  await expect(answers.locator(".item-option-label")).toHaveText([APPROVE, DECLINE]);
  await expect(answers.locator(".item-option-detail"), "each answer says what it sends").toHaveText([...says]);
  // An answer takes no press for the settle time of a screen that has just come; then both can be pressed.
  await expect.poll(() => answers.evaluateAll((all) => all.map((one) => [one.classList.contains("btn--danger"), one.classList.contains("btn--primary"),
    one.getAttribute("data-key"), one.getAttribute("data-recommended"), (one as HTMLButtonElement).disabled])),
  "the two answers, each of the danger's outline, neither the look's primary one, both his to press").toEqual([[true, false, "1", "false", false], [true, false, "2", "false", false]]);
  await expect(page.getByTestId("escape-reply")).toBeEnabled();
  for (const absent of ["escape-chat", "escape-more", "more-options", "bar-confirm"]) await expect(page.getByTestId(absent), absent + " is not drawn").toHaveCount(0);
  await expect(page.getByTestId("item-context"), "the context comes with the item's whole reading").toContainText(ASKS, { timeout: HOLD_WAIT_MS });
  // Nothing of the item is dead. The bar's two chevrons are the pass's own, and one of them rests where the item is the pass's first or its last.
  await expect.poll(() => page.getByTestId("item").locator("button:disabled, input:disabled, select:disabled, [aria-disabled='true']")
    .evaluateAll((all) => all.map((one) => one.getAttribute("data-testid")).filter((name) => name !== "item-prev" && name !== "item-next")),
  "the controls of the item's screen that cannot be pressed").toEqual([]);
  return id;
}

// The session ended, whatever became of the test. Where its hold stands still, it is refused at the terminal first, as John would there, and its
// row given its time to leave, so that the case after this one meets no hold of this one's.
async function ended(page: Page): Promise<void> {
  try {
    if (wardenWaits()) {
      paneKeys(WARDEN, ["no", "Enter"]);
      await expect.poll(() => wardenWaits(), "the stand-in records the line typed at its terminal").toBe(false);
      await toTheStream(page);
      await expect(wardenRows(page), "the row of a hold answered at its terminal goes").toHaveCount(0, { timeout: HOLD_WAIT_MS });
    }
  } finally {
    endWardenDialog();
    endWardenHold();
  }
}

test("aHeldCallIsOneProtectedRowAndAScreenThatSaysWhatEachAnswerSendsAndApproveIsRecorded", async ({ fresh }, info) => {
  test.setTimeout(TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const page = await atTheStream(fresh);
  const seen = watch(fresh);
  try {
    wardenHeld();
    const row = await heldRow(page, CLEAN.command);
    const id = await heldScreen(page, row, ASK, ONE);
    await commandWhole(page, CLEAN.command, 1);
    await expect(page.getByTestId("panel-clipped")).toHaveCount(0);
    const context = page.getByTestId("item-context");
    await expect(context).toContainText(WHY + CLEAN.reasons);
    await expect(context).toContainText(CLEAN_DRAWN);
    // One press answers: no second step stands between it and the hold of the device.
    await press(option(page, "1"), phone);
    await expect(page.getByTestId("strip-line")).toHaveText("Answered " + APPROVE + " \u00B7 " + WARDEN);
    await expect(page.getByTestId("strip-undo")).toBeVisible();
    await recorded(page);
    expect(wardenReplies(), "what the session's record gained: the one message that Approve said it sends").toEqual([YES]);
    await expect.poll(() => paneText(WARDEN), "the session took the message for an approval, as pi-warden reads one, and ran the call").toContain(RAN);
    expect(seen.bodies("POST", "/answer").map((body) => member(body, "choice")), "the answers written").toEqual(["1"]);
    // The row has left, and nothing comes in its place: no chat row for the session's next words.
    await toTheStream(page);
    await expect(wardenRows(page)).toHaveCount(0);
    await page.waitForTimeout(NO_ROW_MS);
    await expect(wardenRows(page), "the rows of dev-warden's after its hold was answered").toHaveCount(0);
    // Read names it as his own answer, and never as one that hera approved for him.
    await openHistory(page);
    const read = page.locator('[data-testid="history-row"][data-item="' + id + '"]');
    await expect(read, "the hold's row of Read").toBeVisible({ timeout: HOLD_WAIT_MS });
    await expect(read.getByTestId("history-row-title")).toHaveText(WARDEN);
    expect((await read.getByTestId("history-reason").textContent()) ?? "").toMatch(new RegExp("^Answered: " + APPROVE + " \u00B7 " + String.raw`\d+ s$`));
  } finally {
    await ended(page);
  }
});

test("declineOnTheRowsOwnButtonGoesInOnePressAndIsRecordedAndTheRowLeavesAtOnce", async ({ fresh }, info) => {
  test.setTimeout(TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const page = await atTheStream(fresh);
  const seen = watch(fresh);
  try {
    wardenHeld();
    const row = await heldRow(page, CLEAN.command);
    // A row that has just come to its place takes no write for the list's settle time.
    await waitedOut(page, LIST_SETTLE_MS);
    await press(row.getByTestId("row-options").getByRole("button").nth(1), phone);
    await expect(page.getByTestId("strip-line")).toHaveText("Answered " + DECLINE + " \u00B7 " + WARDEN);
    await expect(wardenRows(page), "a row that he answered leaves at once").toHaveCount(0);
    await recorded(page);
    expect(wardenReplies(), "what the session's record gained: the one message that Decline said it sends").toEqual([NO]);
    await expect.poll(() => paneText(WARDEN), "the session took the message for no approval, as pi-warden reads one, and left the call").toContain(LEFT);
    expect(seen.bodies("POST", "/answer").map((body) => member(body, "choice")), "the answers written").toEqual(["2"]);
    await page.waitForTimeout(NO_ROW_MS);
    await expect(wardenRows(page), "the rows of dev-warden's after its hold was answered").toHaveCount(0);
  } finally {
    await ended(page);
  }
});

test("aReplyThatBeginsWithASlashIsRefusedInItsSheetWithHisWordsKeptAndRewordedItGoes", async ({ fresh, guard }, info) => {
  test.setTimeout(TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const page = await atTheStream(fresh);
  const seen = watch(fresh);
  try {
    wardenHeld();
    const id = await heldScreen(page, await heldRow(page, CLEAN.command), ASK, ONE);
    const line = page.getByTestId("strip-line"), text = page.getByTestId("sheet-text");
    await press(page.getByTestId("escape-reply"), phone);
    await text.fill(SLASH);
    await press(page.getByTestId("sheet-send"), phone);
    // hera refuses it as it is written: her words stand in the sheet under his, which he keeps, and nothing is held, sent or typed.
    await expect(page.getByTestId("sheet-line"), "hera's refusal of a Reply that Pi's composer would run").toHaveText(COMMAND_REPLY);
    await expect(text).toHaveValue(SLASH);
    await expect(page.getByTestId("sheet-send")).toBeEnabled();
    await expect(line, "the strip, of a Reply that was not taken").toHaveCount(0);
    await expect(page.getByTestId("item"), "the screen stays on the hold's item").toHaveAttribute("data-item", id);
    expect(wardenReplies(), "nothing was typed into the session").toEqual([]);
    // Reworded there, it goes as he wrote it.
    await text.fill(OWN);
    await press(page.getByTestId("sheet-send"), phone);
    await expect(line).toHaveText("Replied \u00B7 " + WARDEN);
    await expect(page.getByTestId("sheet")).toHaveCount(0);
    await recorded(page);
    expect(wardenReplies(), "what the session's record gained: his own words, and the refused Reply never").toEqual([OWN]);
    await expect.poll(() => seen.responses("POST", "/reply").map((response) => response.status), "hera's answers to the two Replies").toEqual([422, 202]);
    await toTheStream(page);
    await expect(wardenRows(page)).toHaveCount(0);
  } finally {
    await ended(page);
  }
  // The refusal is one line of the browser's own in the console, where the engine writes one.
  expect(UNPROCESSABLE_LINES.reduce((taken, own) => taken + takeLines(guard, own), 0), "the console's lines of hera's 422").toBeLessThanOrEqual(1);
});

test("aMessageTypedAtTheTerminalClosesTheOpenItemAndItsRowWithNothingSent", async ({ fresh }, info) => {
  test.setTimeout(TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const page = await atTheStream(fresh);
  const seen = watch(fresh);
  try {
    wardenHeld();
    await heldScreen(page, await heldRow(page, CLEAN.command), ASK, ONE);
    paneKeys(WARDEN, [TYPED, "Enter"]);
    await expect(page.getByTestId("item"), "the item's bar, once hera has read the record again").toHaveAttribute("data-bar", "resolved", { timeout: HOLD_WAIT_MS });
    await expect(page.getByTestId("bar-line")).toHaveText(ANSWERED_THERE);
    // The answers that stood under his eye stand there still, and take no press.
    const before = itemWrites(seen).length;
    expect(await page.getByTestId("option").evaluateAll((all) => all.map((one) => (one as HTMLButtonElement).disabled)), "the answers of a closed hold, each inert").toEqual([true, true]);
    await press(option(page, "1"), phone, true);
    await page.waitForTimeout(1_500);
    expect(itemWrites(seen).slice(before), "what a press on an answer of a closed hold wrote").toEqual([]);
    expect(wardenReplies(), "the session's record holds what was typed at its terminal, and nothing of hera's").toEqual([TYPED]);
    await toTheStream(page);
    await expect(wardenRows(page), "the row of a hold answered at its terminal goes").toHaveCount(0, { timeout: HOLD_WAIT_MS });
    expect(seen.bodies("POST", "/answer"), "the answers written").toEqual([]);
  } finally {
    await ended(page);
  }
});

test("aLongCommandAThreeLineOneAndACutOneAreWholeInTheirBlockWithTheAnswersInReach", async ({ fresh }) => {
  test.setTimeout(COMMANDS_TEST_MS);
  const page = await atTheStream(fresh);
  try {
    // 500 characters on one line.
    expect(LONG.length).toBe(500);
    wardenHold([{ command: LONG, reasons: "destructive: git clean (removes untracked files); destructive: rm -f" }], "I need to clear the stale build outputs. Nothing of it can be brought back. Shall I?");
    await heldScreen(page, await heldRow(page, LONG), ASK, ONE);
    await commandWhole(page, LONG, 2);
    await expect(page.getByTestId("panel-clipped")).toHaveCount(0);
    await inReach(page, controls(page));
    await ended(page);
    // Three lines, each kept.
    wardenHold([{ command: THREE, reasons: "destructive: rm -rf; destructive: force push" }], "This clears the cache and overwrites the branch. Shall I?");
    await heldScreen(page, await heldRow(page, THREE), ASK, ONE);
    await commandWhole(page, THREE, 3);
    await inReach(page, controls(page));
    await ended(page);
    // Past pi-warden's limit: its first 500 characters and the mark of the cut, and the page says that it was cut.
    wardenHold([{ command: PAST, reasons: "destructive: rm -f" }], "Shall I?");
    await heldScreen(page, await heldRow(page, LONG + "\u2026"), ASK, ONE);
    await commandWhole(page, LONG + "\u2026", 2);
    await expect(page.getByTestId("panel-clipped")).toHaveText(CLIPPED);
    await inReach(page, controls(page));
    await ended(page);
    // Two calls, one of them long: each command in the context, whole, in a block that stands inside the window.
    wardenHold([{ command: LONG, reasons: "destructive: rm -f" }, { command: PUSH, reasons: "destructive: force push" }], "Shall I run both?");
    await heldScreen(page, await heldRow(page, ASK_TWO), ASK_TWO, BOTH);
    const blocks = page.getByTestId("item-context").locator("pre");
    expect(await blocks.evaluateAll((all) => all.map((one) => one.textContent)), "the commands of the two calls").toEqual([LONG, PUSH]);
    expect(await blocks.evaluateAll((all) => all.every((one) => { const box = one.getBoundingClientRect(); return box.left >= 0 && box.right <= window.innerWidth; })), "each command's block inside the window").toBe(true);
    // A hold's commands wrap inside their blocks, as the command's own block does: nothing of one is reached by a sideways scroll of its box.
    expect(await blocks.evaluateAll((all) => all.map((one) => one.scrollWidth <= one.clientWidth)), "each command's block as wide as its words wrapped").toEqual([true, true]);
    const drawn = await blocks.evaluateAll((all) => all.map((one) => { const range = document.createRange(); range.selectNodeContents(one); return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size; }));
    expect([(drawn[0] ?? 0) >= 2, drawn[1]], "the long command drawn on several lines, the short one on its one").toEqual([true, 1]);
    await inReach(page, controls(page));
  } finally {
    await ended(page);
  }
});

test("twoHeldCallsAreOneRowWhoseContextListsBothUnderTheAnswersAndApproveSendsTheOneMessage", async ({ fresh }, info) => {
  test.setTimeout(TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const page = await atTheStream(fresh);
  try {
    wardenHold([{ command: THREE, reasons: "destructive: rm -rf" }, { command: PUSH, reasons: "destructive: force push" }],
      "Two steps here cannot be undone: the cache is removed and the branch is overwritten. Shall I run both?");
    // The row's line is the question, since the item names no one command.
    await heldScreen(page, await heldRow(page, ASK_TWO), ASK_TWO, BOTH);
    await expect(page.getByTestId("panel-command"), "a command's block, for a hold of two calls").toHaveCount(0);
    const context = page.getByTestId("item-context");
    expect(await context.locator("pre").evaluateAll((all) => all.map((one) => one.textContent)), "the commands of the two calls, each in its block").toEqual([THREE, PUSH]);
    // Short lines are drawn as they were written: three lines and one, none wrapped, and no block scrolls sideways in itself.
    expect(await context.locator("pre").evaluateAll((all) => all.map((one) => { const range = document.createRange(); range.selectNodeContents(one);
      return [new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size, one.scrollWidth <= one.clientWidth]; })), "each block's lines, and that it is no wider than its box").toEqual([[3, true], [1, true]]);
    expect(await context.locator("p").allTextContents(), "the context: each call under its number with pi-warden's reasons, then the agent's words").toEqual([
      "1. bash", WHY + "destructive: rm -rf", "2. bash", WHY + "destructive: force push", ASKS, "Two steps here cannot be undone: the cache is removed and the branch is overwritten. Shall I run both?"]);
    // The answers stand over what they answer (J121, J124: the answers, and then what the question says).
    const order = await page.evaluate(() => {
      const top = (id: string): number => document.querySelector('[data-testid="' + id + '"]')?.getBoundingClientRect().top ?? Number.NaN;
      return top("escape-reply") < top("item-context");
    });
    expect(order, "the context under the answers and the Reply").toBe(true);
    await inReach(page, controls(page));
    await press(option(page, "1"), phone);
    await expect(page.getByTestId("strip-line")).toHaveText("Answered " + APPROVE + " \u00B7 " + WARDEN);
    await recorded(page);
    expect(wardenReplies(), "what the session's record gained: the one message for both calls").toEqual([YES_BOTH]);
  } finally {
    await ended(page);
  }
});

test("withAutoApproveOnAHoldIsARowAsBeforeAndIsNeverApproved", async ({ fresh, guard, browserName }) => {
  test.setTimeout(TEST_MS);
  const page = await atTheStream(fresh);
  try {
    await tickAutoApprove(page);
    wardenHeld();
    const row = await heldRow(page, CLEAN.command);
    // It stands for longer than hera takes to approve a plain question of a session's own, and nothing is typed into the session.
    await page.waitForTimeout(STAYS_MS);
    await expect(row).toHaveCount(1);
    expect(wardenReplies(), "what hera typed into a session whose hold is his alone").toEqual([]);
  } finally {
    try {
      await ended(page);
    } finally {
      await leftOff(page);
    }
  }
  await takeSettingsReports(guard, browserName, 2);
});
