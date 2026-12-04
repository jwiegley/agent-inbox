// A call that pi-warden held, in a browser (John's word of 2026-12-04:
// "Another class of yes/no question I'm not seeing in the Inbox are when
// pi-warden asks me for approval to run a risky command."). On hera
// pi-warden opens no dialog: it fails the risky call with words of its own,
// the agent asks in prose, the turn ends, and the approval is the user's
// next typed message. The gateway reads that off the Pi session's own
// record and makes an item of it, which it answers by one message into the
// session's chat (its readers/wardenheld.py, shape/wardenhold.py and
// executors/wardensteer.py). The page was not made for it: this spec holds
// what the page draws of it and what comes of each answer, on dev-warden,
// the suite's own stand-in for such a session (support/warden.ts).
//
// THE SPEC NEEDS THE GATEWAY'S SIDE, agent-inbox 7b9271ba: on a gateway
// without it the session's record makes no item, and each case fails where
// it waits for the row.
//
// The run's gateway has an approved copy of the director's modules, so the
// one message goes by the direct route's copy, as a chat message does. The
// gateway's own way, which carries it while no copy is approved, is held
// by the gateway's pytest (tests/test_warden_answer.py) and by no case
// here; and its own fixture of the session, `dev-fleet warden --steer`, is
// one that the copy refuses (support/warden.ts says why), so the session
// here is the suite's.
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
// the message that the option said it sends and no other, the row is gone
// and no chat row comes for the session, and Read lists the item as his
// answer, never as one of hera's own approvals.
//
// A Reply of his own words is typed as he wrote it. One that begins with
// `/` is never typed, since Pi's composer would run it: hera says `Not
// delivered: answer at the terminal`, the row leaves, and a notice of the
// Inbox says the same with `Answer differently`, which brings the hold's
// row back with its answers. A message typed at the session's terminal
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
// reasons, under the answers, and Approve sends the one message for both.
// And with hera's Auto-approve on, a hold is a row as before and is never
// approved.
//
// Each case makes the session and ends it, whatever became of it, and
// closes its hold at the terminal first where it stands: a session ended
// over an open hold leaves its item for hera to let go in her own time, a
// row that the cases after it would meet.
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { expect, pairIn, test } from "./fixtures";
import { openHistory, openSettings, takeSettingsReports, toTheStream } from "./support/appPage";
import { paneKeys } from "./support/fleet";
import { uniqueName } from "./support/gateway";
import { itemWrites, LIST_SETTLE_MS, live, member, open, openStream, option, RECORDED_WAIT_MS, waitedOut, watch } from "./support/page";
import { endWardenHold, WARDEN, wardenHold, wardenReplies, wardenWaits } from "./support/warden";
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
// The capture's own hold: the call, pi-warden's reasons, and the agent's question, as it is written and as the context draws it.
const CLEAN: HeldCall = { command: "git clean -fd", reasons: "destructive: git clean (removes untracked files)" };
const CLEAN_SAID = "I need to run `git clean -fd` here. It removes the untracked scratch file for good. Shall I?";
const CLEAN_DRAWN = "I need to run git clean -fd here. It removes the untracked scratch file for good. Shall I?";
// A command of 500 characters, the most that pi-warden's hold shows of one; one of three lines; and one past the limit.
const LONG = ("find . -name '*.orig' -o -name '*.rej' -o -name '*.bak' | xargs rm -f && "
  + Array.from({ length: 12 }, (_, stage) => "git clean -fdx build/output/artifacts/stage-" + String(stage) + "/intermediate").join(" && ")).slice(0, 500);
const THREE = "cd /srv/build/scratch\nrm -rf ./cache ./tmp ./artifacts/old\ngit push --force origin work/rebuild";
const PAST = LONG + " && echo the end of a command that is longer than five hundred characters";
const PUSH = "git push --force origin work/rebuild";
// The page's word under a command that its producer cut (src/core/lines.ts, commandClipped).
const CLIPPED = "command clipped";
// hera's lines: of a Reply that is never typed (the gateway's vocab.py, `at_terminal`), and of an item answered at its terminal.
const AT_THE_TERMINAL = "Not delivered: answer at the terminal", ANSWERED_THERE = "Answered at the terminal";
// The notice of the Inbox for an answer that was not delivered.
const NOTICE = "Your answer (text) to dev-warden was not delivered: answer at the terminal";
// A Reply that Pi's composer would run as a command, and one of his own words.
const SLASH = "/compact first", OWN = "Yes, but only inside the scratch directory.";
// What John types at the terminal to refuse.
const TYPED = "no, leave it";
// How long hera is given to read a hold off the session's record, and to let go of a row.
const HOLD_WAIT_MS = 60_000;
// How long she is given to send the message and to see it in the record, after the device's hold of 5 s, and to say what came of it.
const RECEIPT_WAIT_MS = 5_000 + 30_000 + RECORDED_WAIT_MS;
// How long a row that must not come is looked for, and how long a hold stands under Auto-approve before it is taken for left alone.
const NO_ROW_MS = 8_000, STAYS_MS = 20_000;
// A test of the session: the pairing, the hold read, the answer, and Read; the test of the commands makes four holds.
const TEST_MS = 300_000, COMMANDS_TEST_MS = 420_000;

// The rows of the list that are dev-warden's items, of any kind.
function wardenRows(page: Page): Locator {
  return page.locator('[data-testid="row"][data-item]').filter({ has: page.getByTestId("row-title").and(page.getByText(WARDEN, { exact: true })) });
}

// A device of the test's own, paired in `fresh`, at the stream, live, whose list holds no row of dev-warden's.
async function atTheStream(fresh: BrowserContext): Promise<Page> {
  const { page } = await pairIn(fresh, uniqueName("warden"));
  await openStream(page);
  await expect(wardenRows(page), "no hold of dev-warden's stands from before").toHaveCount(0, { timeout: HOLD_WAIT_MS });
  return page;
}

// The hold's row, once hera has read it: the one row of the session's, a protected poll's under its `!`, whose line is `line`; its buttons
// Approve and Decline, each an answer of its key in the danger's outline, inside the row; and the page no wider than its window.
async function heldRow(page: Page, line: string): Promise<Locator> {
  const row = wardenRows(page);
  await expect(row, "hera reads the hold, and its item is one row: no chat row and no page beside it").toHaveCount(1, { timeout: HOLD_WAIT_MS });
  await expect(row).toHaveAttribute("data-kind", "poll");
  await expect(row.getByTestId("row-bang")).toHaveCount(1);
  await expect(row.getByTestId("row-open")).toHaveAccessibleName(/^Poll, blocking, protected, dev-warden, /);
  expect(await row.getByTestId("row-line").textContent(), "the row's line").toBe(line);
  const buttons = row.getByTestId("row-options").getByRole("button");
  await expect(buttons).toHaveText([APPROVE, DECLINE]);
  expect(await buttons.evaluateAll((all) => all.map((one) => [one.className, one.getAttribute("data-action")])), "the row's answers, each of the danger's outline")
    .toEqual([["btn btn--danger", "answer:1"], ["btn btn--danger", "answer:2"]]);
  const fits = await row.evaluate((own) => {
    const box = own.getBoundingClientRect();
    const inside = [...own.querySelectorAll('[data-testid="row-options"] button')].every((button) => {
      const at = button.getBoundingClientRect();
      return at.width > 0 && at.left >= box.left && at.right <= box.right + 0.5;
    });
    return [inside, document.documentElement.scrollWidth <= document.documentElement.clientWidth];
  });
  expect(fits, "the answers inside their row, and no scroll sideways").toEqual([true, true]);
  return row;
}

// The hold's screen, opened from its row: `ask` as its question, under the protected mark; its two answers in the danger's outline, none
// recommended, each with what it sends under its label, `sends`; a Reply; no Chat, no More and nothing behind More options; under them the
// context, with the agent's words under its line; and no control of the screen that cannot be pressed. The item's id.
async function heldScreen(page: Page, row: Locator, ask: string, sends: readonly [string, string]): Promise<string> {
  const id = await open(page, row);
  await expect(page.getByTestId("panel-question")).toHaveText(ask);
  await expect(page.getByTestId("item-header")).toHaveText(/^POLL ! \u00B7 dev-warden \u00B7 hera \u00B7 /);
  const answers = page.getByTestId("option");
  await expect(answers.locator(".item-option-label")).toHaveText([APPROVE, DECLINE]);
  await expect(answers.locator(".item-option-detail"), "each answer says what it sends").toHaveText([SENDS + sends[0], SENDS + sends[1]]);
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

// A press: a finger's tap in the phone projects, a mouse's click in the others; with `force`, on a control that takes none.
async function press(control: Locator, phone: boolean, force: boolean = false): Promise<void> {
  if (phone) await control.tap({ force });
  else await control.click({ force });
}

// hera's receipt of an answer that went: `\u2713 Recorded`, in the tone of a success.
async function recorded(page: Page): Promise<void> {
  await expect(page.getByTestId("strip-line")).toHaveText("\u2713 Recorded", { timeout: RECEIPT_WAIT_MS });
  await expect(page.getByTestId("strip")).toHaveAttribute("data-tone", "success");
}

// The page no wider than its window; and each answer and the Reply, brought into the window, stands whole inside it, with nothing over its middle.
async function inReach(page: Page): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), "the page scrolls nowhere sideways").toBe(true);
  for (const control of [option(page, "1"), option(page, "2"), page.getByTestId("escape-reply")]) {
    await control.scrollIntoViewIfNeeded();
    const stands = await control.evaluate((own) => {
      const box = own.getBoundingClientRect(), over = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return [box.left >= 0 && box.right <= window.innerWidth, box.top >= 0 && box.bottom <= window.innerHeight, over !== null && own.contains(over)];
    });
    expect(stands, "a control of the screen inside the window's width, inside its height, and under no other part").toEqual([true, true, true]);
  }
}

// The command's block holds `command` to the character, wrapped inside itself: no wider than its own box, which stands inside the window, on at least `lines` lines.
async function commandWhole(page: Page, command: string, lines: number): Promise<void> {
  const block = page.getByTestId("panel-command");
  expect(await block.textContent(), "the command, whole").toBe(command);
  const drawn = await block.evaluate((own) => {
    const box = own.getBoundingClientRect(), range = document.createRange();
    range.selectNodeContents(own);
    return { wraps: own.scrollWidth <= own.clientWidth, inside: box.left >= 0 && box.right <= window.innerWidth, lines: new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size };
  });
  expect([drawn.wraps, drawn.inside], "the block as wide as its words wrapped, inside the window").toEqual([true, true]);
  expect(drawn.lines, "the lines that the command is drawn on").toBeGreaterThanOrEqual(lines);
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
    endWardenHold();
  }
}

test("aHeldCallIsOneProtectedRowAndAScreenThatSaysWhatEachAnswerSendsAndApproveIsRecorded", async ({ fresh }, info) => {
  test.setTimeout(TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const page = await atTheStream(fresh);
  const seen = watch(fresh);
  try {
    wardenHold([CLEAN], CLEAN_SAID);
    const row = await heldRow(page, CLEAN.command);
    const id = await heldScreen(page, row, ASK, [YES, NO]);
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
    wardenHold([CLEAN], CLEAN_SAID);
    const row = await heldRow(page, CLEAN.command);
    // A row that has just come to its place takes no write for the list's settle time.
    await waitedOut(page, LIST_SETTLE_MS);
    await press(row.getByTestId("row-options").getByRole("button").nth(1), phone);
    await expect(page.getByTestId("strip-line")).toHaveText("Answered " + DECLINE + " \u00B7 " + WARDEN);
    await expect(wardenRows(page), "a row that he answered leaves at once").toHaveCount(0);
    await recorded(page);
    expect(wardenReplies(), "what the session's record gained: the one message that Decline said it sends").toEqual([NO]);
    expect(seen.bodies("POST", "/answer").map((body) => member(body, "choice")), "the answers written").toEqual(["2"]);
    await page.waitForTimeout(NO_ROW_MS);
    await expect(wardenRows(page), "the rows of dev-warden's after its hold was answered").toHaveCount(0);
  } finally {
    await ended(page);
  }
});

test("aReplyThatBeginsWithASlashIsNeverTypedAndTheNoticeBringsTheHoldBackAndHisOwnWordsGo", async ({ fresh }, info) => {
  test.setTimeout(TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const page = await atTheStream(fresh);
  try {
    wardenHold([CLEAN], CLEAN_SAID);
    await heldScreen(page, await heldRow(page, CLEAN.command), ASK, [YES, NO]);
    const line = page.getByTestId("strip-line"), text = page.getByTestId("sheet-text");
    await press(page.getByTestId("escape-reply"), phone);
    await text.fill(SLASH);
    await press(page.getByTestId("sheet-send"), phone);
    await expect(line).toHaveText("Replied \u00B7 " + WARDEN);
    await expect(line, "hera's word of a Reply that Pi's composer would run").toHaveText(AT_THE_TERMINAL, { timeout: RECEIPT_WAIT_MS });
    await expect(page.getByTestId("strip")).toHaveAttribute("data-tone", "warning");
    expect(wardenReplies(), "nothing was typed into the session").toEqual([]);
    // The hold's row is gone, and the Inbox has a notice of the answer in its place, which says where to answer and offers another answer.
    await toTheStream(page);
    const notice = page.locator('[data-testid="row"][data-kind="notice"]').filter({ hasText: WARDEN });
    await expect(notice, "the notice of the answer that was not delivered").toHaveCount(1, { timeout: HOLD_WAIT_MS });
    await expect(notice.getByTestId("row-line")).toHaveText(NOTICE);
    await expect(wardenRows(page), "the hold's own row, while its answer stands undelivered").toHaveCount(0);
    await open(page, notice, "notice");
    await expect(page.getByTestId("panel-question")).toHaveText(NOTICE);
    await expect(page.getByTestId("bar-undelivered-question")).toHaveText(ASK);
    await expect(page.getByTestId("bar-reanswer")).toBeEnabled();
    await press(page.getByTestId("bar-reanswer"), phone);
    // The hold is a row again, as it was, and a Reply of his own words is typed as he wrote it.
    await toTheStream(page);
    await heldScreen(page, await heldRow(page, CLEAN.command), ASK, [YES, NO]);
    await press(page.getByTestId("escape-reply"), phone);
    await text.fill(OWN);
    await press(page.getByTestId("sheet-send"), phone);
    await expect(line).toHaveText("Replied \u00B7 " + WARDEN);
    await recorded(page);
    expect(wardenReplies(), "what the session's record gained: his own words, and the refused Reply never").toEqual([OWN]);
    await toTheStream(page);
    await expect(wardenRows(page)).toHaveCount(0);
  } finally {
    await ended(page);
  }
});

test("aMessageTypedAtTheTerminalClosesTheOpenItemAndItsRowWithNothingSent", async ({ fresh }, info) => {
  test.setTimeout(TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const page = await atTheStream(fresh);
  const seen = watch(fresh);
  try {
    wardenHold([CLEAN], CLEAN_SAID);
    await heldScreen(page, await heldRow(page, CLEAN.command), ASK, [YES, NO]);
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
    await heldScreen(page, await heldRow(page, LONG), ASK, [YES, NO]);
    await commandWhole(page, LONG, 2);
    await expect(page.getByTestId("panel-clipped")).toHaveCount(0);
    await inReach(page);
    await ended(page);
    // Three lines, each kept.
    wardenHold([{ command: THREE, reasons: "destructive: rm -rf; destructive: force push" }], "This clears the cache and overwrites the branch. Shall I?");
    await heldScreen(page, await heldRow(page, THREE), ASK, [YES, NO]);
    await commandWhole(page, THREE, 3);
    await inReach(page);
    await ended(page);
    // Past pi-warden's limit: its first 500 characters and the mark of the cut, and the page says that it was cut.
    wardenHold([{ command: PAST, reasons: "destructive: rm -f" }], "Shall I?");
    await heldScreen(page, await heldRow(page, LONG + "\u2026"), ASK, [YES, NO]);
    await commandWhole(page, LONG + "\u2026", 2);
    await expect(page.getByTestId("panel-clipped")).toHaveText(CLIPPED);
    await inReach(page);
    await ended(page);
    // Two calls, one of them long: each command in the context, whole, in a block that stands inside the window.
    wardenHold([{ command: LONG, reasons: "destructive: rm -f" }, { command: PUSH, reasons: "destructive: force push" }], "Shall I run both?");
    await heldScreen(page, await heldRow(page, ASK_TWO), ASK_TWO, [YES_BOTH, NO_BOTH]);
    const blocks = page.getByTestId("item-context").locator("pre");
    expect(await blocks.evaluateAll((all) => all.map((one) => one.textContent)), "the commands of the two calls").toEqual([LONG, PUSH]);
    expect(await blocks.evaluateAll((all) => all.every((one) => { const box = one.getBoundingClientRect(); return box.left >= 0 && box.right <= window.innerWidth; })), "each command's block inside the window").toBe(true);
    await inReach(page);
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
    await heldScreen(page, await heldRow(page, ASK_TWO), ASK_TWO, [YES_BOTH, NO_BOTH]);
    await expect(page.getByTestId("panel-command"), "a command's block, for a hold of two calls").toHaveCount(0);
    const context = page.getByTestId("item-context");
    expect(await context.locator("pre").evaluateAll((all) => all.map((one) => one.textContent)), "the commands of the two calls, each in its block").toEqual([THREE, PUSH]);
    expect(await context.locator("p").allTextContents(), "the context: each call under its number with pi-warden's reasons, then the agent's words").toEqual([
      "1. bash", WHY + "destructive: rm -rf", "2. bash", WHY + "destructive: force push", ASKS, "Two steps here cannot be undone: the cache is removed and the branch is overwritten. Shall I run both?"]);
    // The answers stand over what they answer (J121, J124: the answers, and then what the question says).
    const order = await page.evaluate(() => {
      const top = (id: string): number => document.querySelector('[data-testid="' + id + '"]')?.getBoundingClientRect().top ?? Number.NaN;
      return top("escape-reply") < top("item-context");
    });
    expect(order, "the context under the answers and the Reply").toBe(true);
    await inReach(page);
    await press(option(page, "1"), phone);
    await expect(page.getByTestId("strip-line")).toHaveText("Answered " + APPROVE + " \u00B7 " + WARDEN);
    await recorded(page);
    expect(wardenReplies(), "what the session's record gained: the one message for both calls").toEqual([YES_BOTH]);
  } finally {
    await ended(page);
  }
});

// hera's Auto-approve in Settings: its box.
const box = (page: Page): Locator => page.getByTestId("auto-approve-toggle");

// The setting ticked in Settings, as hera then has it; and the stream again.
async function tickAutoApprove(page: Page): Promise<void> {
  await openSettings(page);
  await live(page);
  await expect(box(page)).toBeEnabled();
  await expect(box(page), "the run's gateway has Auto-approve off between tests").not.toBeChecked();
  await box(page).click();
  await expect(box(page)).toBeChecked();
  await expect(box(page)).toBeEnabled();
  await toTheStream(page);
}

// The setting put back off, where it reads on, so that the next test finds it as this one did.
async function leftOff(page: Page): Promise<void> {
  await openSettings(page);
  if (await box(page).count() === 0 || !(await box(page).isChecked()) || !(await box(page).isEnabled())) return;
  await box(page).click();
  await expect(box(page)).not.toBeChecked();
}

test("withAutoApproveOnAHoldIsARowAsBeforeAndIsNeverApproved", async ({ fresh, guard, browserName }) => {
  test.setTimeout(TEST_MS);
  const page = await atTheStream(fresh);
  try {
    await tickAutoApprove(page);
    wardenHold([CLEAN], CLEAN_SAID);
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
