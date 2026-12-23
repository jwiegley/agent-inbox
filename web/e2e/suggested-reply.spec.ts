// A reply that an agent tells John to send word for word, in a browser (CC-234; John's J264 of 2026-12-22: "turn
// this into a question and show it to me as a poll: to either send the exact approval text it's asking for or to stay
// blocked. And in addition to sending the approval, submitting that text should also, as a second message afterward,
// send the text `/goal-resume`"; and his J265, which made it every such request of any session). The gateway reads the
// session's newest message, a turn's end that says `Please reply:` and quotes the reply, and makes a poll of it (its
// suggested.py, shape/suggestedask.py); a reply goes as one message, and `/goal-resume` only once that message's turn
// has ended, ten seconds after its last answer at the soonest (executors/suggestedsend.py, executors/goalresume.py).
//
// The session is dev-warden in its third form (`wardenSuggests` of support/fleet.ts; `dev-fleet warden --suggest`):
// after a held call, its goal paused, it asks for `Approve cleaning the fixture store in `~/fixture-fleet`.`. Its pane
// runs a turn of three seconds for what is typed, and takes `/goal-resume` as pi-goal-x does, the goal's continuation
// event and no message of the user's; one entered while a turn runs is written down as early.
//
// What it holds, in every project it was run in. The request is one row, a risky poll under its `!`, whose line is
// its question, with its two answers as the row's buttons, `Send: <the reply>` and `Stay blocked`. One press on the
// first sends the reply, which the session's record then holds as the user's message, and once the turn that it
// began has ended, and only then, `/goal-resume`: the record holds the reply, the turn's end and the goal resumed, in
// that order, and nothing early. `Stay blocked` sends nothing at all, and no row of the session comes back. On the
// item's screen the answers have no line under them, and his own words sit behind `Submit custom response`, in the
// place of Reply: it opens the sheet of his words, whose Cancel sends nothing and whose Send sends them, and
// `/goal-resume` follows their turn as it follows a reply's. They may have several lines, which go as one message.
//
// Each case makes the session and ends it, whatever became of it.
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { endWardenDialog, wardenSuggests } from "./support/fleet";
import { LIST_SETTLE_MS, open, option, waitedOut, watch } from "./support/page";
import { endWardenHold, suggestedKinds } from "./support/warden";
import { atTheStream, HOLD_WAIT_MS, press, RECEIPT_WAIT_MS, wardenRows } from "./support/wardenPage";

// The fixture's request (the gateway's devfleet/wardenpanes.py): the reply that it quotes, what the session says once
// the reply's turn has run, and the item's question and answers (shape/suggestedask.py).
const REPLY = "Approve cleaning the fixture store in `~/fixture-fleet`.";
const SEND = "Send: " + REPLY, STAY = "Stay blocked";
const TURN_DONE = "Cleaned: the fixture store is tidy.";
const ASK = "Send the reply that the agent asks for?";
const CUSTOM = "Submit custom response";
const OWN = "Approve it, but only the fixture store.";
// How long the reply's turn and the step that follows it are given: the turn's three seconds, the ten after its last
// answer, the reader's rounds and a tick, and the direct route's own wait for a prompt that a command never writes.
const FOLLOW_MS = 90_000;
// How long a session that must gain nothing is watched, and a test's whole time.
const NOTHING_MS = 10_000, TEST_MS = 300_000;

// The request's row, once hera has read it: dev-warden's one row, a risky poll's under its `!`, whose line is its
// question, its buttons the reply's and Stay blocked's.
async function requestRow(page: Page): Promise<Locator> {
  const row = wardenRows(page);
  await expect(row, "hera reads the request, and its poll is the session's one row").toHaveCount(1, { timeout: HOLD_WAIT_MS });
  await expect(row).toHaveAttribute("data-kind", "poll");
  await expect(row.getByTestId("row-bang")).toHaveCount(1);
  await expect(row.getByTestId("row-open")).toHaveAccessibleName(/^Poll, blocking, risky, dev-warden, /);
  expect(await row.getByTestId("row-line").textContent(), "the row's line: its question, as any poll's").toBe(ASK);
  const buttons = row.getByTestId("row-options").getByRole("button");
  await expect(buttons).toHaveText([SEND, STAY]);
  expect(await buttons.evaluateAll((all) => all.map((one) => one.getAttribute("data-action"))), "each a tap's answer").toEqual(["answer:1", "answer:2"]);
  return row;
}

// The session ended, whatever became of the test.
function ended(): void {
  endWardenDialog();
  endWardenHold();
}

test("aRequestForAReplyIsAPollWhoseRowSendsTheReplyAtOneTapAndGoalResumeFollowsItsTurn", async ({ fresh }, info) => {
  test.setTimeout(TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const page = await atTheStream(fresh);
  const seen = watch(fresh);
  try {
    wardenSuggests();
    const row = await requestRow(page);
    await waitedOut(page, LIST_SETTLE_MS);
    await press(row.getByTestId("row-options").getByRole("button").nth(0), phone);
    // The strip cuts a long label to its first words, as it cuts any (`Answered Send: Approve cleaning the\u2026 \u00B7 dev-warden`).
    await expect(page.getByTestId("strip-line")).toHaveText(/^Answered Send: Approve .+ \u00B7 dev-warden$/);
    await expect(page.getByTestId("strip-line")).toHaveText("\u2713 Recorded", { timeout: RECEIPT_WAIT_MS });
    expect(seen.bodies("POST", "/answer").map((body) => (body as { choice?: unknown }).choice), "the answers written").toEqual(["1"]);
    await expect.poll(() => suggestedKinds(), { message: "the reply, its turn's end, and then the goal resumed, nothing early", timeout: FOLLOW_MS })
      .toEqual([["user", REPLY], ["assistant", TURN_DONE], ["resumed", "active"]]);
    await page.waitForTimeout(NOTHING_MS);
    expect(suggestedKinds(), "each sent once").toEqual([["user", REPLY], ["assistant", TURN_DONE], ["resumed", "active"]]);
  } finally {
    ended();
  }
});

test("stayBlockedOnTheRowSendsNothingAtAll", async ({ fresh }, info) => {
  test.setTimeout(TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const page = await atTheStream(fresh);
  try {
    wardenSuggests();
    const row = await requestRow(page);
    await waitedOut(page, LIST_SETTLE_MS);
    await press(row.getByTestId("row-options").getByRole("button").nth(1), phone);
    await expect(page.getByTestId("strip-line")).toHaveText("Answered " + STAY + " \u00B7 dev-warden");
    await expect(page.getByTestId("strip-line")).toHaveText("\u2713 Nothing sent", { timeout: RECEIPT_WAIT_MS });
    await expect(wardenRows(page).filter({ has: page.getByTestId("row-options") }), "the poll's row has gone").toHaveCount(0, { timeout: HOLD_WAIT_MS });
    await page.waitForTimeout(NOTHING_MS);
    expect(suggestedKinds(), "what the session's record gained").toEqual([]);
    await expect(wardenRows(page), "no row of the session comes back for its message, its chat's neither").toHaveCount(0);
  } finally {
    ended();
  }
});

test("hisOwnWordsSitBehindSubmitCustomResponseWhoseCancelSendsNothingAndWhoseSendGoesThenGoalResume", async ({ fresh }, info) => {
  test.setTimeout(TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const page = await atTheStream(fresh);
  try {
    wardenSuggests();
    const row = await requestRow(page);
    await open(page, row);
    await expect(page.getByTestId("panel-question")).toHaveText(ASK);
    await expect(page.getByTestId("option").locator(".item-option-label")).toHaveText([SEND, STAY]);
    await expect(page.getByTestId("option").locator(".item-option-detail"), "no line under an answer").toHaveCount(0);
    await expect(page.getByTestId("escape-reply"), "no Reply beside it").toHaveCount(0);
    const custom = page.getByTestId("custom-response");
    await expect(custom).toHaveText(CUSTOM);
    await press(custom, phone);
    await expect(page.getByTestId("sheet-text")).toBeVisible();
    await page.getByTestId("sheet-text").fill(OWN);
    await press(page.getByTestId("sheet-cancel"), phone);
    await expect(page.getByTestId("sheet-text")).toHaveCount(0);
    await page.waitForTimeout(NOTHING_MS / 2);
    expect(suggestedKinds(), "Cancel sends nothing").toEqual([]);
    await expect(option(page, "1")).toBeVisible();
    await press(custom, phone);
    await page.getByTestId("sheet-text").fill(OWN);
    await press(page.getByTestId("sheet-send"), phone);
    await expect.poll(() => suggestedKinds(), { message: "his words, their turn's end, and then the goal resumed", timeout: FOLLOW_MS })
      .toEqual([["user", OWN], ["assistant", TURN_DONE], ["resumed", "active"]]);
  } finally {
    ended();
  }
});

// Since CC-239 his own words may have several lines: the gateway sends them as a chat's message, at most 4,000 characters with their line breaks
// (CC-234's third round). In the projects that have keys Shift-Return makes the line break and Return sends; on a phone the text goes into the
// field whole, and its Send sends. hera is sent both lines in one call, the session's record holds them as ONE message of his, and `/goal-resume`
// follows its turn.
test("hisOwnWordsMayHaveTwoLinesWhichGoAsOneMessage", async ({ fresh }, info) => {
  test.setTimeout(TEST_MS);
  const phone = info.project.name.endsWith("-phone"), FIRST = "Approve it.", SECOND = "But only the fixture store.", BOTH = FIRST + "\n" + SECOND;
  const page = await atTheStream(fresh);
  const seen = watch(fresh);
  try {
    wardenSuggests();
    const row = await requestRow(page);
    await open(page, row);
    await press(page.getByTestId("custom-response"), phone);
    const field = page.getByTestId("sheet-text");
    await expect(page.getByTestId("sheet-hint")).toHaveText("At most 4,000 characters");
    if (phone) {
      await field.fill(BOTH);
      await press(page.getByTestId("sheet-send"), phone);
    } else {
      await field.pressSequentially(FIRST);
      await page.keyboard.press("Shift+Enter");
      await field.pressSequentially(SECOND);
      await expect(field, "Shift-Return's line break is in his words").toHaveValue(BOTH);
      await page.keyboard.press("Enter");
    }
    await expect(field, "sent, the sheet has closed").toHaveCount(0);
    await expect.poll(() => seen.bodies("POST", "/reply").map((body) => (body as { text?: unknown }).text), { message: "both lines, in one call" }).toEqual([BOTH]);
    await expect(page.getByTestId("strip-line")).toHaveText("\u2713 Recorded", { timeout: RECEIPT_WAIT_MS });
    await expect.poll(() => suggestedKinds(), { message: "his two lines, one message, their turn's end, and then the goal resumed", timeout: FOLLOW_MS })
      .toEqual([["user", BOTH], ["assistant", TURN_DONE], ["resumed", "active"]]);
  } finally {
    ended();
  }
});
