// The proof of what the chat's end-to-end tests stand on beyond W2's harness
// (support/chat.ts, and what support/fleet.ts gained for them): the router
// copy that the run approved carries the handover, without which no test of
// what a message names means anything (the chat plan's row X9); a prose
// question of the fleet is a chat's row, and its chat opens listed; the
// recorder of taps reads the document at a sending click, before the page's
// own listener hears it; the fleet's loop is held still and let go on, read
// by the state of its process; and a chat is made long enough to scroll, by
// hera's own page with messages of the test's put beside hera's, and is then
// scrolled as John scrolls it, by the wheel in the desktop projects and by a
// touch in the phone ones. And, of the run itself (the parity plan's Task 6):
// a loop that is gone fails the test that meets it, by the line of the
// fixtures' check, and the two files that the teardown leaves for the
// acceptance run are a copy of the run's file and the loop's one line.
//
// The run has one fleet, which the four projects use one after another: the
// one message this file sends, in each project, is typed into dev-prose's
// pane, and the test that sends it ends once the pane holds it and the chat,
// which the message parked and the session's reply brought back, lists it.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { expect, loopMustRun, test } from "./fixtures";
import { leaveForAcceptance } from "./global-teardown";
import {
  agentIds, BEFORE_FROM, box, capabilities, chatRow, listTop, longChat, openChat, own, recordTaps, reopened, REPLY_WAIT_MS, say, taps, touchScroll, wheel,
} from "./support/chat";
import { readEnv } from "./support/env";
import { loopState, pauseLoop, resumeLoop, scan, typedIn, typedOnce } from "./support/fleet";
import { endLoop, startLoop } from "./support/gateway";
import { ACT_WAIT_MS, openStream, ROW_WAIT_MS } from "./support/page";

// The line of the first test where the approved copy lacks the handover (the chat plan's row X9).
const NO_HANDOVER = "AGENT_INBOX_DIALOG_COMMIT names a router copy without the handover: see row X9 of the chat plan";
// The session whose prose question is a chat's row.
const PROSE = "dev-prose";
// How many messages of the test's own stand before hera's in the long chat.
const BEFORE = 30;
// How far the long chat is scrolled back, in CSS pixels: a wheel's notches, or a finger's way.
const SCROLLED_PX = 400;
// How long the loop's process has to show what a signal did to it: a signal is taken a moment after it is sent.
const LOOP_STATE_WAIT_MS = 5_000;
// The first letter of a process's state in `ps` while a signal holds it stopped.
const STOPPED = /^T/;

// What `act` threw, as its message; null where it threw nothing.
function thrownBy(act: () => void): string | null {
  try {
    act();
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

test("theApprovedCopyCarriesTheHandover", async ({ page }) => {
  await openStream(page);
  const carried = await capabilities(page);
  expect(carried["handover"], NO_HANDOVER).toBe(true);
  expect(carried).toMatchObject({ r1: true, r2: true, r6: true, r8: true, handover: true });
});

test("aProseQuestionIsAChatsRow", async ({ page }) => {
  await openStream(page);
  await expect(chatRow(page, PROSE)).toBeVisible({ timeout: ROW_WAIT_MS });
  await openChat(page, PROSE);
  // The chat lists the question that made it a row: a message of the agent's that carries what it asks. It is the
  // chat's last message only in a fleet that nothing has written to: after a project that sent this file's message,
  // the last is the session's reply to it, which asks nothing.
  const asking = page.locator('[data-testid="message"][data-from="agent"]').filter({ has: page.getByTestId("message-ask") });
  await expect(asking.first()).toBeVisible();
});

test("theTapsRecorderSeesTheDomAtTheClick", async ({ page, profile }, info) => {
  // The recorder first, and the page loaded after it: a document takes the recorder as it is made.
  await recordTaps(profile.context);
  await openStream(page);
  await openChat(page, PROSE);
  const chat = (await page.getByTestId("chat").getAttribute("data-item")) ?? "";
  expect(await taps(page), "no tap before the test's own").toEqual([]);
  const listed = await agentIds(page);
  expect(listed.length, "the chat lists a message of the agent's").toBeGreaterThan(0);
  const typed = typedIn(PROSE);
  const text = "The harness asks nothing, " + info.project.name;
  await say(page, text);
  expect(await taps(page), "the one tap, and the newest agent message the document listed at it").toEqual([listed.at(-1)]);
  // Since J210 a Send from a chat that was opened from its row parks it, and the pane goes on once hera took the
  // message (src/core/chat/goOn.ts, `repliesPark`): the record of the tap stands on the screen that follows.
  await expect(page.locator('[data-testid="chat"][data-item="' + chat + '"]'), "the pane went on from the chat").toHaveCount(0, { timeout: ACT_WAIT_MS });
  expect(await taps(page), "the record, read on the screen that follows").toEqual([listed.at(-1)]);
  // The message is the test's one write: the session's pane holds it, and the session's reply brings the chat back
  // as a row. Opened from it, John's newest message is the one that was sent.
  await typedOnce(PROSE, typed, "> " + text);
  await reopened(page, chat, REPLY_WAIT_MS);
  await expect(own(page).getByTestId("message-text")).toHaveText(text, { timeout: ACT_WAIT_MS });
});

// What this shows is what the two signals did to the loop's own process: stopped, by its state in `ps`, and then
// stopped no more, with a pass by hand ending beside it. It does NOT show that nothing ticks: SIGSTOP stops the
// loop's process and no child of it, so a pass or a tick that the loop had begun (`dev-scan`, `dev-tick`) runs on
// to its end under a loop in the state `T`. That the hold works for a whole pass is row 7's proof
// (zzz-handover-rows.spec.ts, row7ADirectReplyWaitsForTheDiscussionsOwnWriter: a message stays `Saved` for 15 s).
// The loop is let go on in a `finally`: a throw between the two signals would leave the run's one loop stopped for
// every file after this one.
test("theLoopHoldsStillAndGoesOn", async () => {
  pauseLoop();
  try {
    await expect.poll(loopState, { message: "the loop's process is stopped", timeout: LOOP_STATE_WAIT_MS }).toMatch(STOPPED);
  } finally {
    resumeLoop();
  }
  await expect.poll(loopState, { message: "the loop's process goes on", timeout: LOOP_STATE_WAIT_MS }).not.toMatch(STOPPED);
  scan();
});

// The check is the automatic fixture's own (`loopAlive` of fixtures.ts), called here as the fixture calls it before
// each test: with the loop ended it throws the line that names the process, and with a loop started again, whose
// process the run's file then names, it throws nothing. The loop is started again in a `finally`: a throw before it
// would leave the run without a loop for every file after this one.
test("aDeadLoopFailsTheTestThatMeetsItByName", async () => {
  const before = readEnv().loopPid;
  expect(thrownBy(loopMustRun), "the loop runs, as the fixture found before this test").toBeNull();
  try {
    await endLoop();
    expect(thrownBy(loopMustRun)).toBe("the fixture fleet's loop is gone (pid " + String(before) + "): every later test of this run would fail for it");
  } finally {
    startLoop();
  }
  expect(readEnv().loopPid, "the run's file names the new loop").not.toBe(before);
  expect(thrownBy(loopMustRun), "the new loop runs").toBeNull();
});

// What the teardown leaves where INBOX_ACCEPTANCE_OUT names a directory, written here by the teardown's own function
// into a directory of the test's: `run.json`, which parses to the run's file as readEnv() reads it, and `loop`, one
// line, `alive <pid>` while `ps` shows the loop of that file and `gone <pid>` once it is ended.
test("theTeardownsTwoFilesAreACopyOfTheRunsFileAndTheLoopsOneLine", async () => {
  const env = readEnv();
  const out = mkdtempSync(join(env.stateDir, "e2e-acceptance-"));
  const read = (name: string): string => readFileSync(join(out, name), "utf8");
  try {
    leaveForAcceptance(out);
    expect(JSON.parse(read("run.json"))).toEqual(env);
    expect(read("loop")).toBe("alive " + String(env.loopPid) + "\n");
    try {
      await endLoop();
      leaveForAcceptance(out);
      expect(JSON.parse(read("run.json")), "the run's file still names the loop that is gone").toEqual(env);
      expect(read("loop")).toBe("gone " + String(env.loopPid) + "\n");
    } finally {
      startLoop();
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("aLongChatScrolls", async ({ page }, info) => {
  await openStream(page);
  const restore = await longChat(page, { before: BEFORE, after: 0 });
  try {
    await openChat(page, PROSE);
    const list = page.getByTestId("chat-list");
    expect(await page.getByTestId("message").count(), "the messages the chat lists").toBeGreaterThan(BEFORE);
    expect((await agentIds(page)).slice(0, BEFORE), "the test's own messages stand first, in their order")
      .toEqual(Array.from({ length: BEFORE }, (_, at) => "m-" + String(BEFORE_FROM + at)));
    const heights = await list.evaluate((element) => ({ whole: element.scrollHeight, shown: element.clientHeight }));
    expect(heights.whole, "the list holds more than it shows").toBeGreaterThan(heights.shown);
    // What it shows is the engine's whole number of pixels for a box that need not be one (seen: 674.97 against 675, the composer under the
    // list being a field of 33.2 CSS pixels with a fine pointer in the Agenda look): the two agree to the half pixel a rounding takes.
    expect((await box(list)).height, "the list's box is what it shows").toBeGreaterThanOrEqual(heights.shown - 0.5);
    // And it scrolls as John scrolls it, by a wheel or by a finger: back, from where it opened, or on where it opened at its top.
    const from = await listTop(page);
    const by = from >= SCROLLED_PX ? -SCROLLED_PX : SCROLLED_PX;
    if (info.project.name.endsWith("-phone")) await touchScroll(page, by);
    else await wheel(page, by);
    if (by < 0) await expect.poll(() => listTop(page), "the list was scrolled back").toBeLessThan(from);
    else await expect.poll(() => listTop(page), "the list was scrolled on").toBeGreaterThan(from);
  } finally {
    await restore();
  }
});
