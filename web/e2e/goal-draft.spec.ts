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
import { expect, pairIn, test } from "./fixtures";
import { openHistory, toTheStream } from "./support/appPage";
import { endGoalDraft, goalDraft, paneKeys, paneText } from "./support/fleet";
import { uniqueName } from "./support/gateway";
import { open, openStream, option, RECORDED_WAIT_MS, takeCutLines, watch } from "./support/page";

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
// What the strip says of an answer whose call got no reply, which hera may hold all the same (C11.2).
const UNCERTAIN = "Uncertain: check the session";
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
// device cannot tell, so the strip says `Uncertain: check the session` and the draft's row is out of the list while she may still take the request.
// She cannot once its minute is up; and on a page that stays live, never hidden and never loaded anew, the row is back then, the answer his to
// give again, which makes the goal. Before, nothing let go of such an answer while the stream stayed live, since an item that hera does not change
// brings no frame and a live stream no sync's page: the question had left his Inbox for as long as the page stood (measured for 300 s).
test("aConfirmWhoseCallGotNoReplyIsHisToGiveAgainOnAPageThatStaysLive", async ({ fresh, guard }) => {
  test.setTimeout(GOAL_TEST_MS + LET_GO_MS);
  const page = await atTheStream(fresh);
  const seen = watch(fresh);
  const answers = (): number => seen.paths("POST").filter((path) => path.endsWith("/answer")).length;
  try {
    goalDraft();
    await draftScreen(page, await draftRow(page), NEW_DRAFT);
    // The one call of his Confirm is cut on its way: nothing of it reaches hera.
    await page.route((url) => url.pathname.endsWith("/answer"), (route) => route.abort("connectionreset"), { times: 1 });
    await option(page, "1").click();
    await expect(page.getByTestId("strip-line")).toHaveText(UNCERTAIN);
    await toTheStream(page);
    await expect(goalRows(page), "out of the list while hera may hold the answer").toHaveCount(0);
    expect([answers(), paneText(GOAL).includes(PANE_DIALOG)], "one call, and hera has nothing of it: the dialog stands").toEqual([1, true]);
    // The page stays as it is. Its minute up, the row is back, with its three answers.
    await expect(goalRows(page), "the draft is a row again once hera can take that request no more").toHaveCount(1, { timeout: LET_GO_MS });
    expect([answers(), paneText(GOAL).includes(PANE_DIALOG)], "nothing was sent again by itself").toEqual([1, true]);
    await draftScreen(page, await draftRow(page), NEW_DRAFT);
    await answeredBy(page, 1, CREATED, PANE_CREATED);
    expect(answers(), "his second Confirm is the one answer hera has").toBe(2);
    // Chromium writes its own line for the call that was cut; WebKit and Firefox write none.
    expect(takeCutLines(guard)).toBeLessThanOrEqual(1);
  } finally {
    await ended(page);
  }
});
