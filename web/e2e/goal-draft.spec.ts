// A Pi session's goal draft in a browser (the contracts' C8.23, CC-124): the
// item that the gateway makes of pi-goal-x's `propose_goal_draft` dialog, so
// that John confirms, refines or cancels a draft from the Inbox, on the one
// session of the fixture fleet that is stopped in that dialog, dev-goal
// (`goalDraft` of support/fleet.ts; `dev-fleet goal-draft`).
//
// THE SPEC NEEDS THE GATEWAY'S SIDE: the reader, the shaper, the executor and
// the fixture of github work/gw-goal-1. On a gateway without them `dev-fleet
// goal-draft` is no command, and each case fails at its first line.
//
// What it holds, in both engines. A new goal's draft is a row of a risky
// poll, under its `!`, with the dialog's three rows as its buttons, each in
// the danger's outline; and on its own screen the dialog's header as its
// question, the draft as its context (the objective, the tasks, the budget,
// whether the goal continues by itself, the auditor), the same three answers
// in the danger's outline, none recommended, and neither Reply nor Chat,
// since the dialog takes no text (J141: a control he cannot use is not
// drawn). Confirm, pressed there, goes as any answer under its hold, `Answered
// Confirm \u2014 create this goal\u2026 \u00B7 dev-goal` with its Undo, and the receipt then
// says what the session's own record says came of it, `\u2713 Goal created`, in
// the tone of a success; the pane's dialog is gone and says so; the row
// leaves; and Read names what he answered by the row's label, with hera's
// time after it. Cancel the same way: `\u2713 Draft discarded`, and Read's row and
// the bar of the item it opens say `Answered: Cancel \u2014 discard this draft \u00B7
// N s`. And a draft that changes the running goal says so first, in the
// draft itself, `Changes the running goal`, which the dialog's own rows do
// not; its Continue chatting keeps the draft, `\u2713 Draft kept for refining`.
//
// Each case ends the session, whatever became of it, and answers its draft
// first: a session ended over an open draft leaves its item for hera to let
// go in her own time, a row that the cases after it would meet. What is
// typed into dev-goal's pane is hera's alone, Down, Up and Enter; but for a
// case that failed with its dialog still open, whose draft the test then
// cancels at the terminal, Escape, as John would there (`ended`).
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { HEARD_MARGIN_MS } from "../src/core/item/answerFlow";
import { expect, pairIn, takeLines, test, UNAUTHORIZED_LINE } from "./fixtures";
import { openHistory, toTheStream } from "./support/appPage";
import { endGoalDraft, goalDraft, paneKeys, paneText, times } from "./support/fleet";
import { uniqueName } from "./support/gateway";
import {
  backToTheStream, FRAMES_MS, letPass, listedIds, LIST_SETTLE_MS, live, loseAnswerOnce, member, open, openStream, option, pressAtRest, RECORDED_WAIT_MS, ROW_START, ROW_WAIT_MS,
  setVisibility, SETTLE_MS, stopClock, takeCutLines, watch,
} from "./support/page";

const GOAL = "dev-goal";
// The dialog's header, which is the item's question.
const ASK = "Confirm Goal Draft";
// The dialog's three rows, as the item's options name them (the gateway's executors/goalbox.py), and as the strip and Read say each: its first line, whole
// up to 28 characters and cut at a word past that (`optionSaid` of src/core/lines.ts).
const LABELS = ["Confirm \u2014 create this goal now", "Continue chatting \u2014 keep refining", "Cancel \u2014 discard this draft"];
const SAID = ["Confirm \u2014 create this goal\u2026", "Continue chatting \u2014 keep\u2026", "Cancel \u2014 discard this draft"];
// hera's receipts for the three rows of a new goal's draft (the gateway's vocab.py).
const CREATED = "\u2713 Goal created", KEPT = "\u2713 Draft kept for refining", DISCARDED = "\u2713 Draft discarded";
// What the fixture's pane says once its dialog has taken each row (the gateway's devfleet/panes.py).
const PANE_CREATED = "\u2713 Goal created and focused.", PANE_KEPT = "What should I revise in the draft?", PANE_CANCELLED = "The draft was cancelled.";
// What stands in the pane while the dialog is open: its line of the keys' first words.
const PANE_DIALOG = "Enter select";
// The fixture's drafts as the item's context says them (devfleet/fleet.py's GOAL_DRAFTS, shaped by shape/goaldraft.py).
const NEW_DRAFT = ["Tidy the fixture store.", "The store holds one index file.", "The fixture tests pass.", "Tasks", "t1: Write the fixture index", "t2: Run the fixture tests",
  "Budget: none", "Auto-continue: no", "Auditor on"];
const TWEAK_FIRST = "Changes the running goal";
const TWEAK_DRAFT = ["Tidy the fixture store and list it.", "The index lists every fixture.", "t3: List every fixture in the index", "Auditor on"];
// How long hera is given to read the draft off the session's record and its pane, and to let go of a row.
const GOAL_WAIT_MS = 60_000;
// How long she is given to answer in the pane, a look before each key, after the device's hold of 5 s, and to read what came of it.
const RECEIPT_WAIT_MS = 5_000 + GOAL_WAIT_MS + RECORDED_WAIT_MS;
// A test of the session: the pairing, the draft read, the answer and Read.
const GOAL_TEST_MS = 300_000;
// What the strip says of a Confirm whose call got no reply, while the device cannot tell whether hera has it; and once hera, heard a minute on,
// never took it (`answerNoReply` and `answerNotSent` of src/core/lines.ts).
const NO_REPLY = "No reply from hera \u00B7 " + SAID[0] + " \u00B7 " + GOAL + " \u00B7 it may not have been sent";
const NEVER_REACHED = "Not sent \u00B7 " + SAID[0] + " \u00B7 " + GOAL + " \u00B7 it did not reach hera: the question is back in the list";
// hera's refusal at her door of a request signed by a clock that is off, as the middleware words it (the gateway's vocab.py), and the strip's line of
// a Confirm she refused so.
const CLOCK_OFF = "Request refused: this device's clock is off by more than a minute.";
const NOT_SENT = "Not sent \u00B7 " + SAID[0] + " \u00B7 " + GOAL + " \u00B7 " + CLOCK_OFF;
// What the strip says while a Confirm that hera's door refused for its rate waits the second she named, with its Undo (`answerWaitingToSend`).
const WAITING_TO_SEND = "Waiting to send \u00B7 " + SAID[0] + " \u00B7 " + GOAL;
// And while its press waits for the page's arrival at hera.
const WAITING_FOR_HERA = "Waiting for hera \u00B7 " + SAID[0] + " \u00B7 " + GOAL;
// The device's own refusal of an answer that may not wait while hera is not heard (C11.1's `risky_outbox` line), and the strip's line of a Confirm
// refused so once its press had waited for the page's arrival.
const OFFLINE_RISKY = "Offline: answer it when hera is reachable.";
const NOT_SENT_OFFLINE = "Not sent \u00B7 " + SAID[0] + " \u00B7 " + GOAL + " \u00B7 " + OFFLINE_RISKY;
// The page's line for a press on a control that waits its settle time (src/core/lines.ts, `notTaken`).
const NOT_TAKEN = "Not taken. Press again.";
// The list's line for a press that a pointer at rest made on a row another hand brought there (src/core/lines.ts, `listMoved`).
const LIST_MOVED = "The list moved. Press again.";
// How long a live page takes to let go of such an answer that hera never took: the minute in which she could still take the request, the margin
// past it, her stream's keep-alive of 15 s (C2.4), by which she is heard after it, and the page's tick; and as much again for a loaded host.
const LET_GO_MS = 2 * (60_000 + HEARD_MARGIN_MS + 15_000 + 1_000);

// The rows of the list that are dev-goal's items.
function goalRows(page: Page): Locator {
  return page.locator('[data-testid="row"][data-item]').filter({ has: page.getByTestId("row-title").and(page.getByText(GOAL, { exact: true })) });
}

// A device of the test's own, paired in `fresh`, at the stream, live, whose list holds no row of dev-goal's.
async function atTheStream(fresh: BrowserContext): Promise<Page> {
  const { page } = await pairIn(fresh, uniqueName("goal"));
  await openStream(page);
  await expect(goalRows(page), "no draft of dev-goal's stands from before").toHaveCount(0, { timeout: GOAL_WAIT_MS });
  return page;
}

// The draft's row, once hera has read it: a risky poll's under its `!`, whose line is the dialog's header and whose buttons are the dialog's three rows, each
// an answer of its key in the danger's outline.
async function draftRow(page: Page): Promise<Locator> {
  const row = goalRows(page);
  await expect(row, "hera reads the draft, and its item is a row").toHaveCount(1, { timeout: GOAL_WAIT_MS });
  await expect(row.getByTestId("row-line")).toHaveText(ASK);
  await expect(row.getByTestId("row-bang")).toHaveCount(1);
  const buttons = row.getByTestId("row-options").getByRole("button");
  await expect(buttons).toHaveText(LABELS);
  expect(await buttons.evaluateAll((all) => all.map((one) => [one.className, one.getAttribute("data-action")])), "the row's answers, each of the danger's outline")
    .toEqual(LABELS.map((_, at) => ["btn btn--danger", "answer:" + String(at + 1)]));
  return row;
}

// The draft's own screen, opened from its row: the dialog's header as its question, its context as Markdown holding each of `draft`, and the dialog's three
// rows as its answers, each enabled, none recommended, in the danger's outline; with no Reply, no Chat and nothing behind More options. The item's id.
async function draftScreen(page: Page, row: Locator, draft: readonly string[]): Promise<string> {
  const id = await open(page, row);
  await expect(page.getByTestId("panel-question")).toHaveText(ASK);
  const context = page.getByTestId("item-context");
  await expect(context).toHaveAttribute("data-format", "markdown");
  for (const words of draft) await expect(context, "the draft says: " + words).toContainText(words);
  const answers = page.getByTestId("option");
  await expect(answers.locator(".item-option-label")).toHaveText(LABELS);
  // An answer takes no press for the settle time of a screen that has just come; then each can be pressed.
  await expect.poll(() => answers.evaluateAll((all) => all.map((one) => [one.classList.contains("btn--danger"), one.classList.contains("btn--primary"),
    one.getAttribute("data-key"), one.getAttribute("data-recommended"), (one as HTMLButtonElement).disabled])),
  "the three answers, each of the danger's outline, none the look's primary one, and each his to press").toEqual(LABELS.map((_, at) => [true, false, String(at + 1), "false", false]));
  for (const absent of ["escape-reply", "escape-chat", "escape-more", "more-options"]) await expect(page.getByTestId(absent), absent + " is not drawn").toHaveCount(0);
  return id;
}

// The row `key` of the dialog, pressed on the draft's own screen: it goes under the device's hold, said by its label with its Undo; hera's receipt is then
// `receipt`, in the tone of a success; and the pane, whose dialog hera answered, says `pane` and shows no dialog.
async function answeredBy(page: Page, key: number, receipt: string, pane: string): Promise<void> {
  const strip = page.getByTestId("strip"), line = page.getByTestId("strip-line");
  expect(paneText(GOAL), "the pane's dialog stands until he answers").toContain(PANE_DIALOG);
  await option(page, String(key)).click();
  await expect(line).toHaveText("Answered " + SAID[key - 1] + " \u00B7 " + GOAL);
  await expect(page.getByTestId("strip-undo")).toBeVisible();
  await expect(line).toHaveText(receipt, { timeout: RECEIPT_WAIT_MS });
  await expect(strip).toHaveAttribute("data-tone", "success");
  await expect.poll(() => paneText(GOAL), "the pane says what its dialog took").toContain(pane);
  expect(paneText(GOAL), "the dialog is gone from the pane").not.toContain(PANE_DIALOG);
}

// Read's row of the item `id`, which has left the Inbox: hera's line of his answer with the label of the row `key` in its key's place and her time after it.
async function readRow(page: Page, id: string, key: number): Promise<Locator> {
  await toTheStream(page);
  await expect(goalRows(page), "the answered draft is no row of the Inbox").toHaveCount(0, { timeout: GOAL_WAIT_MS });
  await openHistory(page);
  const row = page.locator('[data-testid="history-row"][data-item="' + id + '"]');
  await expect(row, "the draft's row of Read").toBeVisible({ timeout: GOAL_WAIT_MS });
  await expect(row.getByTestId("history-row-title")).toHaveText(GOAL);
  expect((await row.getByTestId("history-reason").textContent()) ?? "").toMatch(new RegExp("^Answered: " + SAID[key - 1] + " \u00B7 " + String.raw`\d+ s$`));
  return row;
}

// The session ended, whatever became of the test. Where the test left the dialog open, as only a failed one does, the draft is cancelled at its terminal
// first, and its row given its time to leave, so that the case after this one meets no draft of this one's.
async function ended(page: Page): Promise<void> {
  try {
    if (paneText(GOAL).includes(PANE_DIALOG)) {
      paneKeys(GOAL, ["Escape"]);
      await expect.poll(() => paneText(GOAL), "the pane takes Escape").toContain(PANE_CANCELLED);
      await toTheStream(page);
      await expect(goalRows(page), "the row of a draft cancelled at its terminal goes").toHaveCount(0, { timeout: GOAL_WAIT_MS });
    }
  } finally {
    endGoalDraft();
  }
}

test("aGoalDraftIsARiskyRowAndAnItemWithItsDraftAndConfirmMakesTheGoal", async ({ fresh }) => {
  test.setTimeout(GOAL_TEST_MS);
  const page = await atTheStream(fresh);
  try {
    goalDraft();
    const id = await draftScreen(page, await draftRow(page), NEW_DRAFT);
    await answeredBy(page, 1, CREATED, PANE_CREATED);
    await readRow(page, id, 1);
  } finally {
    await ended(page);
  }
});

test("cancelDiscardsTheDraftAndReadAndTheItemsBarNameIt", async ({ fresh }) => {
  test.setTimeout(GOAL_TEST_MS);
  const page = await atTheStream(fresh);
  try {
    goalDraft();
    const id = await draftScreen(page, await draftRow(page), NEW_DRAFT);
    await answeredBy(page, 3, DISCARDED, PANE_CANCELLED);
    expect(paneText(GOAL), "no goal was made").not.toContain(PANE_CREATED);
    // The item's own screen, opened from its row of Read: its bar says the row's words, and offers no answer.
    const row = await readRow(page, id, 3);
    const said = (await row.getByTestId("history-reason").textContent()) ?? "";
    await row.getByTestId("row-open").click();
    await expect(page.getByTestId("item")).toHaveAttribute("data-item", id);
    await expect(page.getByTestId("bar-line")).toHaveText(said);
    await expect(page.getByTestId("option")).toHaveCount(0);
  } finally {
    await ended(page);
  }
});

test("aDraftThatChangesTheRunningGoalSaysSoFirstAndContinueKeepsIt", async ({ fresh }) => {
  test.setTimeout(GOAL_TEST_MS);
  const page = await atTheStream(fresh);
  try {
    goalDraft({ form: "tweak" });
    const id = await draftScreen(page, await draftRow(page), [TWEAK_FIRST, ...TWEAK_DRAFT]);
    // The draft's first words, set apart: before the objective, and before anything else of the context.
    const context = page.getByTestId("item-context");
    await expect(context.locator("strong").first()).toHaveText(TWEAK_FIRST);
    expect(((await context.innerText()).trim().split("\n")[0] ?? "").trim(), "the context's first line").toBe(TWEAK_FIRST);
    // A tweak that names no budget keeps its goal's, and says nothing of it or of going on by itself.
    for (const unsaid of ["Budget:", "Auto-continue:"]) await expect(context, "the tweak does not say: " + unsaid).not.toContainText(unsaid);
    await answeredBy(page, 2, KEPT, PANE_KEPT);
    await readRow(page, id, 2);
  } finally {
    await ended(page);
  }
});

// John, 2026-12-05: "For `omlx-titan`, in agent-inbox I selected 'Confirm goal', but this selection never actually happened in the session." A
// Confirm whose call gets no reply, the connection reset before hera has the request: she holds nothing, and the dialog stands in the pane. The
// device cannot tell, so the strip says that hera gave no reply and the answer may not have been sent, of this answer and this session, and the
// draft's row is out of the list while she may still take the request.
// (The page tries once more at once, which is how most such presses become the answer, below; here that try is cut too.)
// She cannot once its minute is up; and on a page that stays live, never hidden and never loaded anew, the row is back then, the answer his to
// give again, which makes the goal, and the strip says that it did not reach hera and that the question is back. Before, nothing let go of such an answer while the stream stayed live, since an item that hera does not change
// brings no frame and a live stream no sync's page: the question had left his Inbox for as long as the page stood (measured for 300 s).
test("aConfirmWhoseCallGotNoReplyIsHisToGiveAgainOnAPageThatStaysLive", async ({ fresh, guard }) => {
  test.setTimeout(GOAL_TEST_MS + LET_GO_MS);
  const page = await atTheStream(fresh);
  const seen = watch(fresh);
  const answers = (): number => seen.paths("POST").filter((path) => path.endsWith("/answer")).length;
  try {
    goalDraft();
    await draftScreen(page, await draftRow(page), NEW_DRAFT);
    // The call of his Confirm is cut on its way, and so is the one more try the page makes at once (`again` of answerFlow.ts): nothing of
    // either reaches hera.
    await page.route((url) => url.pathname.endsWith("/answer"), (route) => route.abort("connectionreset"), { times: 2 });
    await option(page, "1").click();
    // The strip says what the device knows, of the answer and its session, and goes on saying it.
    await expect(page.getByTestId("strip-line")).toHaveText(NO_REPLY);
    await expect(page.getByTestId("strip")).toHaveAttribute("data-tone", "danger");
    await toTheStream(page);
    await expect(goalRows(page), "out of the list while hera may hold the answer").toHaveCount(0);
    expect([answers(), paneText(GOAL).includes(PANE_DIALOG)], "two calls, and hera has nothing of either: the dialog stands").toEqual([2, true]);
    // The page stays as it is. Its minute up, the row is back, with its three answers.
    await expect(goalRows(page), "the draft is a row again once hera can take that request no more").toHaveCount(1, { timeout: LET_GO_MS });
    expect([answers(), paneText(GOAL).includes(PANE_DIALOG)], "nothing more was sent by itself").toEqual([2, true]);
    // And the strip says so: not sent, and the question back. The click that took him to the list was made inside the first line's rest, or ended it:
    // either way this one is hera's own word, come since.
    await expect(page.getByTestId("strip-line")).toHaveText(NEVER_REACHED);
    await draftScreen(page, await draftRow(page), NEW_DRAFT);
    await answeredBy(page, 1, CREATED, PANE_CREATED);
    expect(answers(), "his second Confirm is the one answer hera has").toBe(3);
    // Chromium writes its own line for each call that was cut; WebKit and Firefox write none.
    expect(takeCutLines(guard)).toBeLessThanOrEqual(2);
  } finally {
    await ended(page);
  }
});

// The same word of his, and the gateway's own records of it: no hold, no answer and no audit row for his first press, which is what a refusal at
// hera's door leaves. The strip said `Answered` and the screen went on to the next item, as it does for an answer taken; 30 ms later the strip
// read hera's reason alone, of no item, in the neutral tone, and was empty 3 s on. Now it says that the answer was NOT sent, which answer of which
// session's, and why, in the danger's tone, and stands for as long as he does nothing; and the one control in the strip's place opens that item
// again, where the answer is his to give.
test("aConfirmThatHeraRefusesAtHerDoorIsSaidPlainlyUntilHisNextActAndItsItemOpensFromTheStrip", async ({ fresh, guard }) => {
  test.setTimeout(GOAL_TEST_MS);
  const page = await atTheStream(fresh);
  const seen = watch(fresh);
  const statuses = (): number[] => seen.responses("POST", "/answer").map((answer) => answer.status);
  const strip = page.getByTestId("strip"), line = page.getByTestId("strip-line"), opens = page.getByTestId("strip-open");
  try {
    goalDraft();
    const id = await draftScreen(page, await draftRow(page), NEW_DRAFT);
    await page.route((url) => url.pathname.endsWith("/answer"), (route) => route.fulfill({ status: 401, contentType: "application/json",
      body: JSON.stringify({ error: { code: "signature_stale", reason: CLOCK_OFF, args: {}, retry_after_s: null } }) }), { times: 1 });
    await option(page, "1").click();
    await expect(line).toHaveText(NOT_SENT);
    await expect(strip).toHaveAttribute("data-tone", "danger");
    await expect(page.getByTestId("strip-undo"), "no Undo: nothing was sent").toHaveCount(0);
    await expect(page.locator('[data-testid="item"][data-item="' + id + '"]'), "the screen went on from the draft at his press").toHaveCount(0);
    expect([statuses(), paneText(GOAL).includes(PANE_DIALOG)], "hera refused it, and the dialog stands").toEqual([[401], true]);
    // It stands: twice as long as the line stood before, with nothing done, it reads the same.
    await page.waitForTimeout(6_000);
    await expect(line).toHaveText(NOT_SENT);
    await expect(opens, "the control that opens the draft again, his to press").toBeEnabled();
    // The control: the draft's own screen again, and the line gone with the press.
    await opens.click();
    await expect(page.getByTestId("item")).toHaveAttribute("data-item", id);
    await expect(line).toHaveCount(0);
    await expect(page.getByTestId("item")).toHaveAttribute("data-bar", "options");
    await answeredBy(page, 1, CREATED, PANE_CREATED);
    expect(statuses(), "his second Confirm is the one answer hera has").toEqual([401, 202]);
    // Chromium and WebKit write their own line for the refusal; Firefox writes none.
    expect(takeLines(guard, UNAUTHORIZED_LINE)).toBeLessThanOrEqual(1);
  } finally {
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await ended(page);
  }
});

// And the row of such a Confirm, given by the row's own button with the pointer left where it pressed (J117, J139): the row leaves at his press and
// is back once hera has refused, here a second later, by no press of his: at the list's end, as every row that comes back (the stable list's hard
// rule), which is where it stood here, the draft having been the list's last row, and so under the pointer. So it takes no press from the pointer at rest: none for
// its settle time, when nothing is sent and nothing said yet; and past that, inside its rest time, the list says `The list moved. Press again.` and
// sends nothing. His next press is then his answer. The page's clock is the test's, so that each press falls where it is meant to.
test("theRowOfAConfirmThatHeraRefusedIsBackAtTheListsEndAndTakesNoPressFromAPointerAtRest", async ({ fresh, guard }) => {
  test.setTimeout(GOAL_TEST_MS);
  await fresh.clock.install();
  const page = await atTheStream(fresh);
  const seen = watch(fresh);
  const statuses = (): number[] => seen.responses("POST", "/answer").map((answer) => answer.status);
  const sent = (): number => seen.paths("POST").filter((path) => path.endsWith("/answer")).length;
  let stopped = false;
  try {
    goalDraft();
    const row = await draftRow(page);
    const id = (await row.getAttribute("data-item")) ?? "";
    const confirm = row.locator('[data-testid="row-action"][data-action="answer:1"]');
    await expect(confirm).toBeEnabled();
    const box = await confirm.boundingBox();
    if (box === null) throw new Error("the row's Confirm is not drawn");
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    const under = (): Promise<string | null> => page.evaluate(([px, py]) => document.elementFromPoint(px ?? 0, py ?? 0)?.closest('[data-testid="row"]')?.getAttribute("data-item") ?? null, [x, y]);
    // hera refuses when the test lets her.
    let refuse: () => void = () => undefined;
    const let_ = new Promise<void>((go) => { refuse = go; });
    await page.route((url) => url.pathname.endsWith("/answer"), async (route) => {
      await let_;
      await route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ error: { code: "signature_stale", reason: CLOCK_OFF, args: {}, retry_after_s: null } }) });
    }, { times: 1 });
    await page.mouse.move(x - 40, y - 20);
    await page.mouse.move(x, y, { steps: 3 });
    await stopClock(page);
    stopped = true;
    await pressAtRest(page);
    await letPass(page, FRAMES_MS);
    await expect(goalRows(page), "the row leaves at his press").toHaveCount(0);
    // A second on, his hand where it was, hera refuses: the row is back where it stood, under the pointer.
    await letPass(page, 1_000);
    refuse();
    await expect.poll(statuses).toEqual([401]);
    await letPass(page, FRAMES_MS);
    await expect(goalRows(page), "the row is back").toHaveCount(1);
    expect(await under(), "at the list's end, where it stood, under the pointer").toBe(id);
    await expect(page.getByTestId("strip-line")).toHaveText(NOT_SENT);
    // At once, the pointer at rest: nothing is sent.
    await pressAtRest(page);
    await letPass(page, FRAMES_MS);
    expect(sent(), "a press inside the row's settle time").toBe(1);
    // Past its settle time and inside its rest: nothing is sent, and the list says why.
    await letPass(page, LIST_SETTLE_MS);
    await pressAtRest(page);
    await letPass(page, FRAMES_MS);
    expect(sent(), "a press of the pointer at rest inside the row's rest time").toBe(1);
    await expect(page.getByTestId("stream-line")).toHaveText(LIST_MOVED);
    // The clock the machine's again; his next press is his answer, and hera takes it.
    await page.clock.resume();
    stopped = false;
    await pressAtRest(page);
    await expect.poll(statuses, { timeout: RECEIPT_WAIT_MS }).toEqual([401, 202]);
    await expect(page.getByTestId("strip-line")).toHaveText(CREATED, { timeout: RECEIPT_WAIT_MS });
    expect(takeLines(guard, UNAUTHORIZED_LINE)).toBeLessThanOrEqual(1);
  } finally {
    if (stopped) await page.clock.resume();
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await ended(page);
  }
});

// The cure for most of these presses (the lead's ruling of 2026-12-05): a Confirm whose call gets no reply is tried once more at once, under the
// same answer id and `given_at`, and that try is the answer. Here the first call is cut before hera has it, as a connection that the proxy had
// just closed loses a POST: the second reaches her, the strip never says that anything was lost, and the goal is made. Before, the one call was
// all, the strip said `Uncertain: check the session`, and the draft left the list with hera holding nothing.
test("aConfirmWhoseCallGotNoReplyGoesAgainAtOnceAndMakesTheGoal", async ({ fresh, guard }) => {
  test.setTimeout(GOAL_TEST_MS);
  const page = await atTheStream(fresh);
  const seen = watch(fresh);
  const sent = (): unknown[] => seen.bodies("POST", "/answer");
  try {
    goalDraft();
    await draftScreen(page, await draftRow(page), NEW_DRAFT);
    const said: string[] = [];
    await page.exposeFunction("stripSaid", (line: string) => { said.push(line); });
    await page.evaluate(() => {
      const note = (): void => {
        const line = document.querySelector('[data-testid="strip-line"]')?.textContent ?? "";
        if (line !== "") void (Reflect.get(window, "stripSaid") as (line: string) => Promise<void>)(line);
      };
      new MutationObserver(note).observe(document.querySelector('[data-testid="strip"]') ?? document.body, { subtree: true, childList: true, characterData: true });
    });
    await page.route((url) => url.pathname.endsWith("/answer"), (route) => route.abort("connectionreset"), { times: 1 });
    await option(page, "1").click();
    await expect(page.getByTestId("strip-line")).toHaveText(CREATED, { timeout: RECEIPT_WAIT_MS });
    await expect.poll(() => paneText(GOAL), "the pane says what its dialog took").toContain(PANE_CREATED);
    // Two calls, the same answer: its id, the moment of his press, and no answer of the outbox's.
    expect(sent().map((body) => [member(body, "answer_id"), member(body, "given_at"), member(body, "outbox")])).toEqual([
      [member(sent()[0], "answer_id"), member(sent()[0], "given_at"), false], [member(sent()[0], "answer_id"), member(sent()[0], "given_at"), false]]);
    expect(seen.responses("POST", "/answer").map((answer) => answer.status), "hera had the second alone, and took it").toEqual([202]);
    // What the strip said on the way: that it was answered, in its hold; that it was sent again, where a drawing caught that; and the receipt. Never
    // that it was not sent, or that hera gave no reply.
    const allowed = ["Answered " + SAID[0] + " \u00B7 " + GOAL, "Sending again \u00B7 " + SAID[0] + " \u00B7 " + GOAL, CREATED];
    expect(said.filter((line) => !allowed.includes(line)), "every line the strip said").toEqual([]);
    expect(said).toContain("Answered " + SAID[0] + " \u00B7 " + GOAL);
    expect(takeCutLines(guard)).toBeLessThanOrEqual(1);
  } finally {
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await ended(page);
  }
});

// And where hera HAD the first call and only her reply was lost: the second, under the same answer id, is replayed by her (C3.1, `replayed`), and
// she acts once. The fixture's gateway is hera's own code: the goal is made once, in the pane, by a draft that is risky.
test("aConfirmWhoseReplyWasLostIsReplayedByHeraAndTheGoalIsMadeOnce", async ({ fresh, guard }) => {
  test.setTimeout(GOAL_TEST_MS);
  const page = await atTheStream(fresh);
  const seen = watch(fresh);
  try {
    goalDraft();
    await draftScreen(page, await draftRow(page), NEW_DRAFT);
    const lost = loseAnswerOnce(page, "/answer");
    await option(page, "1").click();
    await lost;
    await expect(page.getByTestId("strip-line")).toHaveText(CREATED, { timeout: RECEIPT_WAIT_MS });
    await expect.poll(() => paneText(GOAL), "the pane says what its dialog took").toContain(PANE_CREATED);
    const sent = seen.bodies("POST", "/answer");
    expect(sent.map((body) => member(body, "answer_id")), "two calls under one answer id").toEqual([member(sent[0], "answer_id"), member(sent[0], "answer_id")]);
    const answered = seen.responses("POST", "/answer");
    expect([answered.at(-1)?.status, member(answered.at(-1)?.json, "replayed")], "hera's answer to the second: the first's, replayed").toEqual([202, true]);
    expect(times(paneText(GOAL), PANE_CREATED), "the goal is made once").toBe(1);
    expect(takeCutLines(guard)).toBeLessThanOrEqual(1);
  } finally {
    await ended(page);
  }
});

// And hera's door, which refuses a device that asks too much in a minute and names the second to wait (429 `rate_limited`): the page waits it out,
// the strip saying so with its Undo, and sends the same answer once more, which hera takes. Before, the refusal's line passed in the strip and the
// draft was his to answer again, if he saw it.
test("aConfirmThatHerasDoorRefusesForItsRateWaitsHerSecondAndGoesOnceMore", async ({ fresh, guard }) => {
  test.setTimeout(GOAL_TEST_MS);
  const page = await atTheStream(fresh);
  const seen = watch(fresh);
  try {
    goalDraft();
    await draftScreen(page, await draftRow(page), NEW_DRAFT);
    await page.route((url) => url.pathname.endsWith("/answer"), (route) => route.fulfill({ status: 429, contentType: "application/json",
      body: JSON.stringify({ error: { code: "rate_limited", reason: "Too many requests: wait 2 s.", args: { n: 2 }, retry_after_s: 2 } }) }), { times: 1 });
    await option(page, "1").click();
    await expect(page.getByTestId("strip-line")).toHaveText(WAITING_TO_SEND);
    await expect(page.getByTestId("strip-undo"), "his Undo stands while it waits").toBeVisible();
    expect(seen.paths("POST").filter((path) => path.endsWith("/answer")), "nothing more goes before hera's two seconds are up").toHaveLength(1);
    await expect(page.getByTestId("strip-line")).toHaveText(CREATED, { timeout: RECEIPT_WAIT_MS });
    await expect.poll(() => paneText(GOAL), "the pane says what its dialog took").toContain(PANE_CREATED);
    const sent = seen.bodies("POST", "/answer");
    expect([sent.length, member(sent[1], "answer_id")], "once more, the same answer").toEqual([2, member(sent[0], "answer_id")]);
    expect(seen.responses("POST", "/answer").map((answer) => answer.status)).toEqual([429, 202]);
    // The browser's own line for the staged 429, where it writes one.
    const refused = guard.console.filter((written) => /status of 429/.test(written));
    expect(refused.length).toBeLessThanOrEqual(1);
    guard.console.splice(0, guard.console.length, ...guard.console.filter((written) => !/status of 429/.test(written)));
  } finally {
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await ended(page);
  }
});

// The third way a press of his ended with no answer and no word (the browser runs of 2026-12-05): on a control inside its settle time, which is
// disabled and drawn as ready, so that the press gives no click. The draft's screen is opened under the test's own clock, which stands inside the
// options' settle time for as long as the test likes. A pointer that comes down on Confirm and is cancelled, as a finger's is that begins a scroll,
// says nothing; nor does a mouse dragged off across more than a tremor. A press does: the page's notice line reads `Not taken. Press again.`,
// nothing is sent, and Confirm is drawn as it was. On a phone the press is a finger's tap, and the tap that opened the screen, with the mouse
// events an engine makes up after it, said nothing. Its settle time over, the same control takes his press.
test("aPressOnAnOptionInsideItsSettleTimeIsToldNotTakenAndAScrollsPointerIsNot", async ({ fresh }, info) => {
  test.setTimeout(GOAL_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  await fresh.clock.install();
  const page = await atTheStream(fresh);
  const seen = watch(fresh);
  const sent = (): number => seen.paths("POST").filter((path) => path.endsWith("/answer")).length;
  const notice = page.getByTestId("stream-line"), confirm = option(page, "1");
  // How Confirm is drawn: whether it takes a press, and the mark of a control that waits and is drawn as ready.
  const drawn = (): Promise<unknown[]> => confirm.evaluate((button) => [(button as HTMLButtonElement).disabled, button.getAttribute("data-settling"), button.className]);
  let stopped = false;
  try {
    goalDraft();
    const row = await draftRow(page);
    const id = (await row.getAttribute("data-item")) ?? "";
    const opener = await row.getByTestId("row-open").boundingBox();
    if (opener === null) throw new Error("the row's own control is not drawn");
    await page.mouse.move(opener.x + ROW_START.x, opener.y + ROW_START.y);
    await stopClock(page);
    stopped = true;
    if (phone) await page.touchscreen.tap(opener.x + ROW_START.x, opener.y + ROW_START.y);
    else await pressAtRest(page);
    await letPass(page, FRAMES_MS);
    await expect(page.getByTestId("item")).toHaveAttribute("data-item", id);
    await expect(confirm).toBeVisible();
    const waiting = await drawn();
    expect(waiting.slice(0, 2), "Confirm waits its settle time, drawn as ready").toEqual([true, "true"]);
    await expect(notice, "the press that opened the screen said nothing").toHaveText("");
    const box = await confirm.boundingBox();
    if (box === null) throw new Error("Confirm is not drawn");
    const x = box.x + box.width / 2, y = box.y + box.height / 2;

    // A finger that comes down on it and begins a scroll: the engine cancels the pointer. Nothing is said.
    await confirm.evaluate((button, [px, py]) => {
      const at = { bubbles: true, cancelable: true, composed: true, pointerId: 41, pointerType: "touch", isPrimary: true, button: 0, clientX: px, clientY: py };
      button.dispatchEvent(new PointerEvent("pointerdown", at));
      button.dispatchEvent(new PointerEvent("pointercancel", at));
    }, [x, y]);
    await letPass(page, 20);
    await expect(notice).toHaveText("");
    // A mouse that comes down on it and is dragged off across more than a tremor. Nothing is said.
    if (!phone) {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 4, y + 40, { steps: 2 });
      await page.mouse.up();
      await letPass(page, 20);
      await expect(notice).toHaveText("");
      await page.mouse.move(x, y);
    }

    // His press: told, and nothing sent; the control as it was.
    if (phone) await page.touchscreen.tap(x, y);
    else await pressAtRest(page);
    await letPass(page, 20);
    await expect(notice).toHaveText(NOT_TAKEN);
    expect([sent(), await drawn()], "nothing is sent, and Confirm is drawn as it was").toEqual([0, waiting]);

    // Its settle time over, the clock the machine's again: the same control takes his press, and hera takes the answer.
    await letPass(page, SETTLE_MS);
    await expect(confirm).toBeEnabled();
    await page.clock.resume();
    stopped = false;
    await answeredBy(page, 1, CREATED, PANE_CREATED);
    expect(sent()).toBe(1);
  } finally {
    if (stopped) await page.clock.resume();
    await ended(page);
  }
});

// The durable word (the lead's ruling of 2026-12-05): the strip's line of an answer that did not go ends at his next act, and a man answering fast
// acts before he reads it. So the row that comes back says `Not sent`, in the danger's colour, until he opens the item or answers it. The draft is
// read before the page is loaded anew, so that the list's fresh open sorts its row among the questions, with rows under it. Confirm, by the row's
// own button, is refused at hera's door a second on: the row left at his press and the rows under it closed up, by his act; it is back at the
// list's END (J117: no row comes above a row that stands), so that what stands under his pointer does not change at its return; it reads `Not
// sent` in its first line and is no taller than it was. He opens it: the word goes, and the row is the row it was, with no row of what was in
// its place. There the answer is his to give, and makes the goal.
test("theRowOfAnAnswerThatDidNotGoComesBackAtTheEndSayingNotSentUntilHeOpensIt", async ({ fresh, guard }, info) => {
  test.setTimeout(GOAL_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("goal"));
  await openStream(page);
  const statuses = (): number[] => seen.responses("POST", "/answer").map((answer) => answer.status);
  const word = page.getByTestId("row-not-sent");
  try {
    await expect(goalRows(page), "no draft of dev-goal's stands from before").toHaveCount(0, { timeout: GOAL_WAIT_MS });
    goalDraft();
    await draftRow(page);
    // The list opened anew, by a reload: the draft's row is sorted among the questions, and is not the last.
    await page.reload();
    await live(page);
    const row = await draftRow(page);
    const id = (await row.getAttribute("data-item")) ?? "";
    const before = await listedIds(page);
    expect(before.indexOf(id), "the draft's row has rows under it, of " + JSON.stringify(before)).toBeLessThan(before.length - 1);
    await expect(word, "no row says it before").toHaveCount(0);
    const confirm = row.locator('[data-testid="row-action"][data-action="answer:1"]');
    await expect(confirm).toBeEnabled();
    await row.scrollIntoViewIfNeeded();
    const tall = (await row.boundingBox())?.height ?? 0;
    const box = await confirm.boundingBox();
    if (box === null) throw new Error("the row's Confirm is not drawn");
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    const under = (): Promise<string | null> => page.evaluate(([px, py]) => document.elementFromPoint(px ?? 0, py ?? 0)?.closest('[data-testid="row"]')?.getAttribute("data-item") ?? null, [x, y]);
    // hera refuses when the test lets her.
    let refuse: () => void = () => undefined;
    const held = new Promise<void>((go) => { refuse = go; });
    await page.route((url) => url.pathname.endsWith("/answer"), async (route) => {
      await held;
      await route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ error: { code: "signature_stale", reason: CLOCK_OFF, args: {}, retry_after_s: null } }) });
    }, { times: 1 });
    await page.mouse.move(x - 40, y - 20);
    await page.mouse.move(x, y, { steps: 3 });
    await pressAtRest(page);
    await expect(goalRows(page), "the row leaves at his press").toHaveCount(0);
    // The rows under it have closed up, by his act: a second on, what stands under his pointer is another row, or the list's ground.
    await page.waitForTimeout(1_000);
    const stood = await under();
    expect(stood, "what came under his pointer at his own press").not.toBe(id);
    refuse();
    await expect.poll(statuses).toEqual([401]);
    await expect(goalRows(page), "the row is back").toHaveCount(1);
    await expect(word).toHaveText("Not sent");
    // At the end, and nothing under his pointer changed by its coming; the same rows as before, the draft's the last.
    expect(await listedIds(page)).toEqual([...before.filter((one) => one !== id), id]);
    expect(await under(), "what stands under his pointer after the row came back").toBe(stood);
    // The word is the row's own, in its first line, in the danger's colour; and the row is as tall as it was.
    const back = goalRows(page);
    await expect(back.getByTestId("row-not-sent")).toHaveCount(1);
    expect(await word.evaluate((el) => [el.parentElement?.className, el.getAttribute("data-tone"), getComputedStyle(el).color === getComputedStyle(document.querySelector('[data-testid="row-bang"]') ?? el).color]))
      .toEqual(["stream-row-head", "danger", true]);
    await back.scrollIntoViewIfNeeded();
    expect(Math.abs(((await back.boundingBox())?.height ?? 0) - tall), "the row is no taller with the word").toBeLessThanOrEqual(1);
    // It stands while he does other things on the page: a click on the list's ground ends the strip's line, and not the row's word.
    await page.waitForTimeout(700);
    await page.getByTestId("stream-title").click();
    await expect(page.getByTestId("strip-line")).toHaveCount(0);
    await expect(word).toHaveText("Not sent");
    // He opens it: the word goes, and no row of what was stands for the row that bore it. Beside the item, in two columns and three, the list is as
    // it was, the same rows in the same order. In one column his way back to the list opens it anew, sorted, as every return to it does: the
    // draft's row is where it was sorted at first.
    await open(page, back);
    if (phone) await backToTheStream(page);
    await expect(word).toHaveCount(0);
    expect([await listedIds(page), await page.locator('[data-testid="row"][data-was]').count()]).toEqual([phone ? before : [...before.filter((one) => one !== id), id], 0]);
    // And there the answer is his to give.
    if (phone) await open(page, goalRows(page));
    await expect(page.getByTestId("item")).toHaveAttribute("data-item", id);
    await answeredBy(page, 1, CREATED, PANE_CREATED);
    expect(statuses()).toEqual([401, 202]);
    expect(takeLines(guard, UNAUTHORIZED_LINE)).toBeLessThanOrEqual(1);
  } finally {
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await ended(page);
  }
});

// The five seconds before that line (the lead's ruling of 2026-12-05): a press that waits for the page's arrival took the screen on from its item
// and left the strip empty for as long as it waited. The strip says so now, `Waiting for hera`, of the answer and its session, with its Undo. His
// Undo ends the wait with nothing sent: the screen is back on the draft, and past the arrival's five seconds nothing has gone, nothing says `Not
// sent`, and the dialog stands in its pane. Then the same press again, and hera heard while it waits: the line gives way to the answer's own, the
// one answer hera has, and the goal is made.
test("aConfirmThatWaitsForThePagesArrivalSaysSoOnTheStripAndHisUndoEndsItWithNothingSent", async ({ fresh }) => {
  test.setTimeout(GOAL_TEST_MS);
  const page = await atTheStream(fresh);
  const seen = watch(fresh);
  const sent = (): number => seen.paths("POST").filter((path) => path.endsWith("/answer")).length;
  const line = page.getByTestId("strip-line"), undo = page.getByTestId("strip-undo"), item = page.getByTestId("item");
  let hear: () => void = () => undefined;
  // The page put away and shown again while hera does not answer the sync a shown page asks: it is on its way to her until `hear` is called.
  const onItsWay = async (): Promise<void> => {
    await setVisibility(page, "hidden");
    const heard = new Promise<void>((go) => { hear = go; });
    await page.route("**/v1/sync*", async (route) => {
      await heard;
      await route.continue();
    });
    await setVisibility(page, "visible");
    await expect(page.getByTestId("cover")).toBeHidden();
    await expect(option(page, "1")).toBeEnabled();
  };
  try {
    goalDraft();
    const id = await draftScreen(page, await draftRow(page), NEW_DRAFT);
    await onItsWay();
    await option(page, "1").click();
    await expect(line).toHaveText(WAITING_FOR_HERA);
    await expect(undo, "his Undo stands while it waits").toBeVisible();
    await expect(page.getByTestId("strip")).toHaveAttribute("data-tone", "neutral");
    await expect(page.locator('[data-testid="item"][data-item="' + id + '"]'), "the screen went on from the draft at his press").toHaveCount(0);
    expect(sent()).toBe(0);
    // His Undo, inside the wait: the line goes, and the draft is on screen again, his to answer.
    await undo.click();
    await expect(line).toHaveCount(0);
    await expect(item).toHaveAttribute("data-item", id);
    await expect(item).toHaveAttribute("data-bar", "options");
    // Past the arrival's five seconds: nothing went, nothing is said of an answer that did not go, and the dialog stands.
    await page.waitForTimeout(7_000);
    expect([sent(), paneText(GOAL).includes(PANE_DIALOG)], "nothing was sent, and the dialog stands").toEqual([0, true]);
    await expect(line).toHaveCount(0);
    for (const word of ["row-not-sent", "item-not-sent", "strip-open"]) await expect(page.getByTestId(word), word + " is not drawn").toHaveCount(0);
    await expect(item).toHaveAttribute("data-item", id);
    hear();
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await live(page);
    // The press again, the page on its way once more, and hera heard while it waits: the answer goes, and the strip says it as any answer's.
    await onItsWay();
    await option(page, "1").click();
    await expect(line).toHaveText(WAITING_FOR_HERA);
    await expect(undo).toBeVisible();
    expect(sent()).toBe(0);
    hear();
    await expect(line).toHaveText("Answered " + SAID[0] + " \u00B7 " + GOAL);
    await expect(undo).toBeVisible();
    await expect(line).toHaveText(CREATED, { timeout: RECEIPT_WAIT_MS });
    await expect.poll(() => paneText(GOAL), "the pane says what its dialog took").toContain(PANE_CREATED);
    expect(sent(), "the one answer hera has").toBe(1);
  } finally {
    hear();
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await ended(page);
  }
});

// And the item's own screen (the lead's ruling of 2026-12-05): the row's word goes as he opens the item, and in one column no row is in sight when
// his pass comes to it, so that he cannot tell whether he answered it. Its head says `Your earlier answer was not sent.`, in the danger's colour, as
// its last line, over the answers. The draft is sorted among the questions by a reload, opened, and its Confirm refused at hera's door once the
// screen has gone on to the item after it. In one column he comes back to it by the pass's own chevron; beside the list, by its row, which
// stands at the list's end. The line is of no set time and of no act on the page: it stands while the strip's line goes at his click, and no
// answer under it moves. He leaves the item and comes back: that screen says nothing of the answer, which he has read of. There the answer is his
// to give, and makes the goal.
test("theScreenOfAnItemWhoseAnswerDidNotGoSaysSoInItsHeadUntilHeLeavesIt", async ({ fresh, guard }, info) => {
  test.setTimeout(GOAL_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const seen = watch(fresh);
  const { page } = await pairIn(fresh, uniqueName("goal"));
  await openStream(page);
  const statuses = (): number[] => seen.responses("POST", "/answer").map((answer) => answer.status);
  const item = page.getByTestId("item"), said = page.getByTestId("item-not-sent");
  const shown = (): Promise<string | null> => item.getAttribute("data-item");
  // The pass's own chevron, pressed until the screen shows `id`, at the most once for each row of `rows`.
  const by = async (chevron: string, id: string, rows: number): Promise<void> => {
    for (let n = 0; n < rows && (await shown()) !== id; n += 1) {
      const from = (await shown()) ?? "";
      await page.getByTestId(chevron).click();
      await expect(item).not.toHaveAttribute("data-item", from);
    }
    await expect(item).toHaveAttribute("data-item", id);
  };
  try {
    await expect(goalRows(page), "no draft of dev-goal's stands from before").toHaveCount(0, { timeout: GOAL_WAIT_MS });
    goalDraft();
    await draftRow(page);
    await page.reload();
    await live(page);
    const row = await draftRow(page);
    const before = await listedIds(page);
    const id = await draftScreen(page, row, NEW_DRAFT);
    expect(before.indexOf(id), "the draft's row has rows under it, of " + JSON.stringify(before)).toBeLessThan(before.length - 1);
    await expect(said, "the head of an item he has answered nothing on says nothing").toHaveCount(0);
    // hera refuses when the test lets her: the screen has gone on by then.
    let refuse: () => void = () => undefined;
    const held = new Promise<void>((go) => { refuse = go; });
    await page.route((url) => url.pathname.endsWith("/answer"), async (route) => {
      await held;
      await route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ error: { code: "signature_stale", reason: CLOCK_OFF, args: {}, retry_after_s: null } }) });
    }, { times: 1 });
    await option(page, "1").click();
    await expect(item, "the screen went on from the draft at his press").not.toHaveAttribute("data-item", id);
    const next = (await shown()) ?? "";
    expect(next, "to the item after it").not.toBe("");
    refuse();
    await expect.poll(statuses).toEqual([401]);
    await expect(page.getByTestId("strip-line")).toHaveText(NOT_SENT);
    await expect(said, "nothing comes into the head of the item he reads").toHaveCount(0);
    // He comes to the draft again: in one column by the pass's chevron, with no row in sight; beside the list by its row, whose word goes.
    if (phone) {
      await expect(page.getByTestId("row")).toHaveCount(0);
      await by("item-prev", id, before.length);
    } else {
      await expect(goalRows(page).getByTestId("row-not-sent")).toHaveText("Not sent");
      await open(page, goalRows(page));
    }
    await expect(item).toHaveAttribute("data-item", id);
    await expect(said).toHaveText("Your earlier answer was not sent.");
    await expect(said).toBeVisible();
    await expect(page.getByTestId("row-not-sent"), "the row's word went at the opening").toHaveCount(0);
    await expect(item).toHaveAttribute("data-bar", "options");
    // The head's last line, in the danger's colour, over the answers.
    expect(await said.evaluate((el) => {
      const probe = document.createElement("span");
      probe.style.color = "var(--danger)";
      el.parentElement?.append(probe);
      const danger = getComputedStyle(probe).color;
      probe.remove();
      return [el.parentElement?.className, el.nextElementSibling === null, getComputedStyle(el).color === danger];
    })).toEqual(["item-head", true, true]);
    const first = option(page, "1");
    await expect(first).toBeEnabled();
    const lineBox = await said.boundingBox(), answer = await first.boundingBox();
    if (lineBox === null || answer === null) throw new Error("the line or the first answer is not drawn");
    expect(lineBox.y + lineBox.height, "the line stands over the answers").toBeLessThanOrEqual(answer.y + 1);
    // It is of no set time and of no act on the page: three seconds on and after a click on the question, which ends the strip's line, it reads
    // the same, and the first answer stands where it stood.
    await page.waitForTimeout(3_000);
    await page.getByTestId("panel-question").click();
    await expect(page.getByTestId("strip-line")).toHaveCount(0);
    await expect(said).toHaveText("Your earlier answer was not sent.");
    expect(await first.boundingBox(), "no answer moved").toEqual(answer);
    // He leaves it and comes back: the next screen of it says nothing of that answer.
    if (phone) {
      await by("item-next", next, 1);
      await expect(said).toHaveCount(0);
      await by("item-prev", id, before.length);
    } else {
      await open(page, page.locator('[data-testid="row"][data-item="' + next + '"]'));
      await expect(said).toHaveCount(0);
      await open(page, goalRows(page));
    }
    await expect(item).toHaveAttribute("data-item", id);
    await expect(item).toHaveAttribute("data-bar", "options");
    await expect(said, "said once, on the screen he left").toHaveCount(0);
    // And there the answer is his to give.
    await answeredBy(page, 1, CREATED, PANE_CREATED);
    expect(statuses()).toEqual([401, 202]);
    expect(takeLines(guard, UNAUTHORIZED_LINE)).toBeLessThanOrEqual(1);
  } finally {
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await ended(page);
  }
});

// The last way found for a press to look taken and come to nothing (the browser run of 2026-12-05): the page shown again while hera cannot be
// reached. A press made then waits for the page's arrival, 5 s at the most (src/core/app/arrival.ts), with its item marked as a write's is, so the
// screen goes on from it at the press; where hera is still not heard then, an answer that may not wait is refused by the device itself. That
// refusal read `Offline: answer it when hera is reachable.` for 2 s, of no item, five seconds after the press and under the item that followed.
// It is said now as any answer that did not go: the line names the answer and its session and stands, with the control that opens the item, and
// the draft's row says `Not sent`. Nothing was sent. hera heard again, the draft is opened from the strip and answered.
test("aConfirmPressedWhileHeraIsNotHeardAndRefusedAfterItsWaitIsSaidPlainlyAndItsRowMarked", async ({ fresh }, info) => {
  test.setTimeout(GOAL_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const page = await atTheStream(fresh);
  const seen = watch(fresh);
  const sent = (): number => seen.paths("POST").filter((path) => path.endsWith("/answer")).length;
  const strip = page.getByTestId("strip"), line = page.getByTestId("strip-line"), opens = page.getByTestId("strip-open");
  let hear: () => void = () => undefined;
  try {
    goalDraft();
    const id = await draftScreen(page, await draftRow(page), NEW_DRAFT);
    // Put away and shown again, and hera does not answer the sync a shown page asks: the page is on its way to her for as long as the test holds it.
    await setVisibility(page, "hidden");
    const heard = new Promise<void>((go) => { hear = go; });
    await page.route("**/v1/sync*", async (route) => {
      await heard;
      await route.continue();
    });
    await setVisibility(page, "visible");
    await expect(page.getByTestId("cover")).toBeHidden();
    await expect(option(page, "1")).toBeEnabled();
    await option(page, "1").click();
    await expect(page.locator('[data-testid="item"][data-item="' + id + '"]'), "the screen goes on from the draft at his press").toHaveCount(0);
    // Its wait over, hera still not heard: said plainly, and it stands.
    await expect(line).toHaveText(NOT_SENT_OFFLINE, { timeout: 15_000 });
    await expect(strip).toHaveAttribute("data-tone", "danger");
    await expect(page.getByTestId("strip-undo")).toHaveCount(0);
    expect([sent(), paneText(GOAL).includes(PANE_DIALOG)], "nothing was sent, and the dialog stands").toEqual([0, true]);
    await page.waitForTimeout(4_000);
    await expect(line).toHaveText(NOT_SENT_OFFLINE);
    // Beside the item, the list shows the draft's row again, with its word.
    if (!phone) await expect(goalRows(page).getByTestId("row-not-sent")).toHaveText("Not sent");
    // hera is heard again; the strip's control opens the draft, and there the answer is his to give.
    hear();
    await live(page);
    await expect(opens).toBeEnabled();
    await opens.click();
    await expect(page.getByTestId("item")).toHaveAttribute("data-item", id);
    await expect(page.getByTestId("item")).toHaveAttribute("data-bar", "options");
    await expect(line).toHaveCount(0);
    await answeredBy(page, 1, CREATED, PANE_CREATED);
    expect(sent()).toBe(1);
  } finally {
    hear();
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await ended(page);
  }
});
