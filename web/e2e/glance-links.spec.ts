// The two links of a paused or blocked Pi session's line of the fleet's summary, Resume and Why, in a browser,
// against the fixture fleet (src/core/stream/glance.ts, src/ui/stream/FleetGlance.tsx, `InboxSession.quickSay`).
// John, 2026-12-09 (J198): "When the inbox is empty and I see the indicators that show me whether all of the
// current sessions are active or paused or stopped, I want to be able to click on those lines. If it's a PI
// session that's paused, clicking on it sends goal resume. If it's a PI session that's blocked, clicking on it
// sends some predefined text ... I just want to be able to very quickly just click on items and resume them or
// send that question if they happen to be PI sessions". Minutes on (J199): "for all of the blocked and the paused
// I would like there to be two links next to the session name. One is the resume link to send the goal resume
// command, and the other is a Y link which sends that question I told you asking why are you blocked or paused and
// what can I do to help you continue work on the goal". And (J200): "This is the text for the "why" question,
// although it should be customizable in the Settings". And in the last three cases Resume all (J266), which presses
// every line's Resume at once: in the summary's head, in the Fleet's and from the command palette.
//
// WHAT IS THE FLEET'S AND WHAT IS STOOD IN (support/glancePage.ts). No session of the fixture fleet has a goal, so
// a goal that reads paused or blocked is stood in on the page's own read of the fleet. The Pi session of the two
// cases that type is the fleet's own, dev-warden at its prompt (`wardenHeld`): its chat, the message hera takes
// and parks the chat by (CC-180), the line typed into its pane and written to its record, and the session's
// answer are all real; and so is the delivery that fails in the third, by the fleet's own one-use switch
// (`failNextSend`). In the other cases the sessions are the fleet's that have no pane to type into, made Pi's on
// the same read, and the message is taken by the test in hera's place (`takeMessages`): the chat is hera's own
// there too. Each case stands on a device of its own whose Inbox lists only what
// the case declares (`ownList`), but the first and the third, which let the pressed session's chat through, to hold
// what a press makes of the Inbox itself.
//
// What the file types and leaves, in a project: two lines into dev-warden's pane in the first case and two in the
// second, each answered by the session, and none in the third, whose one send the fleet's switch fails. The session's
// answer brings its chat into hera's stream, where it would
// stand as a row for every spec after this one, hera keeping it when the session is taken away (seen 2026-12-09:
// the row stood 90 s after `dev-fleet warden --end`), and so does the chat that a delivery which failed brings
// back: so each of the three cases ends by leaving that chat with Done for now, from its own row, on a page that
// lists it, and dev-warden is then taken away whole. A chat is opened with dev-idle, with dev-doorbell and with
// dev-remote-shell, which hera makes closed and out of her stream, and nothing is typed into any of them. The case of
// the Fleet's Resume all declares a question for dev-prose and answers it at its end, which types the answer there.
// The page's clock is the test's own in the case of a line that comes under his pointer, and the machine's again at
// its end.
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { expect, LIVE_WAIT_MS, pairIn, takeLines, test } from "./fixtures";
import { answered, declaredPoll, openSettings, PROSE, takeSettingsReports, toTheStream } from "./support/appPage";
import { readEnv } from "./support/env";
import { endWardenDialog, typedIn, wardenHeld } from "./support/fleet";
import { logLines } from "./support/log";
import { boxes, everyFrame, failNextSend, glanceOf, lineBoxes, lineOf, linkOf, ownList, saidOf, standIn, takeMessages, titles, watched } from "./support/glancePage";
import type { Standing, StoodIn, Taken } from "./support/glancePage";
import { uniqueName } from "./support/gateway";
import { FRAMES_MS, letPass, middleOf, openStream, RECORDED_WAIT_MS, ROW_START, ROW_WAIT_MS, rowOf, stopClock, watch, WRITE_ID, WRITE_WAIT_MS } from "./support/page";
import { leastTarget } from "./support/look";
import { refuse } from "./support/parity";
import { WARDEN, wardenReplies } from "./support/warden";

const LINKS_TEST_MS = 300_000;
// How long hera may take to list a session the fleet has just started, and the page to read that (the gateway's README, its development section).
const LISTED_WAIT_MS = 90_000;
// How long the page may take to draw by a stand-in a case has changed: its next read of the fleet, every 30 s, and a load's worth more.
const NEXT_READ_MS = 60_000;
// The sessions of the fleet that have no pane, which the cases that type nothing make Pi's.
const IDLE = "dev-idle", DOORBELL = "dev-doorbell";
// pi-goal-x's command, and John's question (J200), as the links send them.
const GOAL_RESUME = "/goal-resume";
const WHY = "Why are you blocked, or paused? What is needed and how can I help you to continue?";
// What a line says of a press: on its way, taken, and for how long that stands; and how long a line must have stood before a link takes a press.
const SENDING = "Sending\u2026", SENT = "Sent", SAID_MS = 20_000, STILL_MS = 600;
// hera's refusal of a message to a session that stands in a question, as her vocabulary has it (CC-170).
const UNDER_QUESTION = "A question is open in the session: answer it first.";
const UNPROCESSABLE_LINES = ["Failed to load resource: the server responded with a status of 422 (Unprocessable Entity)",
  "Failed to load resource: the server responded with a status of 422 (Unprocessable Content)"];
// How long after hera took a press a case looks at what the Inbox made of it: the chat hera opens is in her next frame, tens of milliseconds on, and the
// fixture session's answer some seconds on.
const SETTLED_MS = 500;
// How long the second case looks, on the worker's page, for the row of the chat its session answered in.
const LEFT_WAIT_MS = 30_000;
// What dev-warden says after a line that answers no held call (the gateway's devfleet/wardenpanes.py, `replied`).
const NOTED = "Noted.";
// How long a case looks for a request that must not have been made.
const NOTHING_SENT_MS = 1_500;

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

// A device of the case's own on `fresh`, whose Inbox lists nothing but what begins with `mine` and the chats of the
// sessions `chatsOf` names, at the summary of the fleet with `of` stood in, and with `still` no line of it changing
// for what a session does meanwhile: the page, live, and its stand-ins.
async function atTheSummary(fresh: BrowserContext, mine: string, of: Record<string, StoodIn>, chatsOf: readonly string[] = [], still: boolean = false): Promise<{ page: Page; standing: Standing }> {
  await ownList(fresh, mine, chatsOf);
  const { page } = await pairIn(fresh, uniqueName("links"));
  const standing = await standIn(page, new Map(Object.entries(of)), still);
  await openStream(page);
  await expect(page.getByTestId("stream-clear")).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(glanceOf(page)).toBeVisible({ timeout: LIVE_WAIT_MS });
  return { page, standing };
}

// A press at the middle of `control`: a finger's tap in the phone projects, a mouse's click in the others.
async function press(_page: Page, control: Locator, phone: boolean): Promise<void> {
  if (phone) await control.tap();
  else await control.click();
}

// A press at a point of the window, whatever stands there: a finger's tap, or the mouse's click where it rests.
async function pressAt(page: Page, point: { x: number; y: number }, phone: boolean): Promise<void> {
  if (phone) await page.touchscreen.tap(point.x, point.y);
  else await page.mouse.click(point.x, point.y);
}

// The chat `chatId`, which stands as a row of the Inbox of `page`, left with Done for now from its own screen: the
// row is opened, the chat's bottom offers Done for now, and one press of it takes the row out. Where no such row
// comes within `within` ms, nothing is done: hera holds the chat out of her stream already.
async function leftForNow(page: Page, chatId: string, within: number): Promise<void> {
  const row = page.locator('[data-testid="row"][data-item="' + chatId + '"]');
  try {
    await expect(row).toBeVisible({ timeout: within });
  } catch {
    return;
  }
  await row.getByTestId("row-open").click({ position: ROW_START });
  await leftFromItsScreen(page, row);
}

// The chat whose screen `page` shows, and whose row of the Inbox is `row`, left with Done for now: one press of the
// bottom's Done for now, once it takes one, and the row is gone. Where the bottom offers Next in its place, hera
// holds the chat out of her stream already, and nothing is asked of her.
async function leftFromItsScreen(page: Page, row: Locator): Promise<void> {
  const chat = page.getByTestId("chat"), done = page.getByTestId("done-for-now");
  await expect(chat).toHaveAttribute("data-bottom", /^(?:doneForNow|next)$/, { timeout: RECORDED_WAIT_MS });
  await expect.poll(async () => (await chat.getAttribute("data-bottom")) === "next" || await done.isEnabled(), { message: "the chat's bottom takes a press", timeout: RECORDED_WAIT_MS }).toBe(true);
  if ((await chat.getAttribute("data-bottom")) === "next") return;
  await done.click();
  await expect(row, "the chat's row, left for now").toHaveCount(0, { timeout: WRITE_WAIT_MS });
  // The hold of the device over, hera has closed the chat.
  await page.waitForTimeout(4_000);
}

// The bodies of the messages `seen` noted, in order, and the chats they went to.
function messages(seen: ReturnType<typeof watch>): { bodies: unknown[]; chats: string[] } {
  return { bodies: seen.bodies("POST", "/messages"), chats: seen.paths("POST").filter((path) => path.endsWith("/messages")).map((path) => decodeURIComponent(path.split("/")[3] ?? "")) };
}

// The first form's fault, seen in a browser on 2026-12-09: hera's taking of a message brought its chat into the
// stream, so one press made a chat row of the session, the Inbox was empty no longer, and the summary left with
// every other line's links before he could press a second. Here the pressed session's chat is let through to the
// Inbox as hera serves it. One press of Why on the fleet's own Pi session: the message says `park`, and no Done for
// now follows it; the line says Sending and then Sent, the summary never leaves the document and the Inbox lists
// no row meanwhile; the question is typed into the session's pane and stands in its record; and when the session
// has answered, its chat is a row of the Inbox, which is where the answer is read. In one column the summary gives
// way to it as to any row; beside the list it stays, as it stays though any item comes (J201). And that row, which
// he has not read, is taken away by no Resume (CC-239): pressed by the line's own link beside the list, or in one
// column by the Fleet's Resume all, the message parks nothing, and the row is there in every frame of the press.
test("aPressLeavesTheInboxEmptyAndTheSummaryStandingAndTheSessionsAnswerComesAsItsChatsRow", async ({ fresh }, info) => {
  test.setTimeout(LINKS_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  wardenHeld();
  try {
    const { page, standing } = await atTheSummary(fresh, "Keep the fixture links of " + info.project.name + " real at " + String(Date.now()), { [WARDEN]: { goal: "blocked" } }, [WARDEN]);
    const seen = watch(fresh);
    const line = lineOf(page, WARDEN);
    await expect(linkOf(line, "why"), "the fleet's Pi session, listed, with its goal stood in").toBeVisible({ timeout: LISTED_WAIT_MS });
    await expect(page.getByTestId("row"), "the Inbox lists nothing").toHaveCount(0);
    await page.waitForTimeout(STILL_MS + 400);
    const read = await watched(page, WARDEN);
    await press(page, linkOf(line, "why"), phone);
    await expect(saidOf(line)).toHaveText(SENT, { timeout: WRITE_WAIT_MS });
    // His question reaches the session: typed into its pane, and written to its record as his message. The machine's time when the record first held it.
    await expect.poll(() => wardenReplies(), { message: "the session's record holds his question, once", timeout: WRITE_WAIT_MS, intervals: [50] }).toEqual([WHY]);
    const typedAt = Date.now();
    // Half a second on, with the session's answer still to come: the line's two words, the summary never gone, and no row of the Inbox.
    await page.waitForTimeout(SETTLED_MS);
    expect(await read(), "from the press to hera's taking").toEqual({ said: [SENDING, SENT], gone: false, rows: 0, rowAt: null });
    // What hera was sent.
    const id = standing.ids.get(WARDEN) ?? "";
    expect(seen.bodies("POST", "/v1/chats")).toEqual([{ session: id, write_id: expect.stringMatching(WRITE_ID) }]);
    expect(messages(seen)).toEqual({ bodies: [{ message_id: expect.stringMatching(WRITE_ID), text: WHY, as_command: false, confirm: null, hold_ms: 0, shown_message_id: null,
      park: true }], chats: ["chat:" + id] });
    // hera parks the chat as she takes the message: the page asks for no Done for now, and no call of the press was refused.
    expect([seen.bodies("POST", "/done"), seen.responses("POST", "/messages").map((answer) => answer.status)]).toEqual([[], [202]]);
    // The session answers: its chat is a row of the Inbox. In one column the summary gives way to it; beside the list it stays (J201).
    const row = page.locator('[data-testid="row"][data-item="chat:' + id + '"]');
    await expect(row, "the session's answer, as its chat's row").toBeVisible({ timeout: ROW_WAIT_MS });
    await expect(glanceOf(page), phone ? "no summary under a list that has a row" : "the summary stays beside the list").toHaveCount(phone ? 0 : 1);
    // And that row came only after his question had been typed: it is the answer's, and no row of the press's own making.
    expect(((await read()).rowAt ?? 0) > typedAt, "the Inbox's first row came after the question was typed").toBe(true);
    expect(wardenReplies()).toEqual([WHY]);
    // He has not read it, and resumes the goal: the row stays.
    if (phone) await page.getByTestId("nav-fleet").click();
    const resume = phone ? resumeAllOf(page) : linkOf(line, "resume");
    await expect(resume).toBeVisible({ timeout: LIVE_WAIT_MS });
    await page.waitForTimeout(STILL_MS + 400);
    const stood = await everyFrame(page, '[data-testid="row"][data-item="chat:' + id + '"]');
    await press(page, resume, phone);
    await expect.poll(() => seen.responses("POST", "/messages").map((answer) => answer.status), { message: "hera took the command too", timeout: WRITE_WAIT_MS }).toEqual([202, 202]);
    expect(messages(seen).bodies[1]).toEqual({ message_id: expect.stringMatching(WRITE_ID), text: GOAL_RESUME, as_command: true, confirm: null, hold_ms: 0, shown_message_id: null, park: false });
    if (phone) await toTheStream(page);
    await expect(row, "the answer that he has not read").toBeVisible();
    if (!phone) expect((await stood()).stood, "the row in each frame: never without one").not.toContain("");
    await expect.poll(() => wardenReplies(), { message: "the session's record holds both", timeout: WRITE_WAIT_MS }).toEqual([WHY, GOAL_RESUME]);
    // The chat is left for now once it has the session's answer to that too, so that no row of it stands in hera's stream for the specs after this one.
    await row.getByTestId("row-open").click({ position: ROW_START });
    await expect(page.getByTestId("chat").locator('[data-testid="message"][data-from="agent"]').last()).toContainText(NOTED, { timeout: ROW_WAIT_MS });
    await leftFromItsScreen(page, row);
    await standing.end();
  } finally {
    endWardenDialog();
  }
});

// A line that hera took and that did not reach its session (CC-180): he pressed a link and was told that it was
// sent, and must learn that it did not go. The fleet's one-use switch is armed for its own Pi session, so that the
// next line typed into its pane fails with nothing typed. One press of Resume: hera takes the message, the line
// says Sent, and no row stands; then the delivery fails, and hera brings the chat back into her stream: it is a
// row of the Inbox, though its agent has said nothing, the session's record holds no message of his, and the
// chat's own screen says under his line, in hera's words, that it was not delivered.
test("aLineThatDidNotReachItsSessionBringsItsChatBackAsARowWithHerasWordUnderIt", async ({ fresh }, info) => {
  test.setTimeout(LINKS_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  wardenHeld();
  try {
    const { page, standing } = await atTheSummary(fresh, "Keep the fixture links of " + info.project.name + " undelivered at " + String(Date.now()), { [WARDEN]: { goal: "paused" } }, [WARDEN]);
    const seen = watch(fresh);
    const line = lineOf(page, WARDEN);
    await expect(linkOf(line, "resume"), "the fleet's Pi session, listed, with its goal stood in").toBeVisible({ timeout: LISTED_WAIT_MS });
    await expect(page.getByTestId("row"), "the Inbox lists nothing").toHaveCount(0);
    const id = standing.ids.get(WARDEN) ?? "";
    failNextSend(id);
    await page.waitForTimeout(STILL_MS + 400);
    const read = await watched(page, WARDEN);
    await press(page, linkOf(line, "resume"), phone);
    await expect(saidOf(line)).toHaveText(SENT, { timeout: WRITE_WAIT_MS });
    expect((await read()).said, "hera took the message").toEqual([SENDING, SENT]);
    expect([messages(seen).bodies.map((body) => [(body as Record<string, unknown>)["text"], (body as Record<string, unknown>)["park"]]), seen.responses("POST", "/messages").map((answer) => answer.status)])
      .toEqual([[[GOAL_RESUME, true]], [202]]);
    // The delivery fails: the chat is a row, and nothing was typed.
    const row = page.locator('[data-testid="row"][data-item="chat:' + id + '"]');
    try {
      await expect(row, "the chat of a line that did not go, as a row").toBeVisible({ timeout: ROW_WAIT_MS });
    } catch (error) {
      // What hera's own log says of the chat and of the send, for whoever reads the failure.
      const said = logLines().filter((line) => JSON.stringify(line).includes(id) || String(line["event"]).startsWith("park.")).slice(-25).map((line) => JSON.stringify(line));
      throw new Error((error instanceof Error ? error.message : String(error)) + "\nhera's log of the session, its newest lines:\n" + said.join("\n") + "\nthe session's record holds: " + JSON.stringify(wardenReplies()));
    }
    expect(wardenReplies(), "the session's record holds no message of his").toEqual([]);
    // Its own screen says so under his line, in hera's words.
    await row.getByTestId("row-open").click({ position: ROW_START });
    const said = page.getByTestId("chat").getByTestId("delivery-line").last();
    await expect(said, "hera's word under his line").toBeVisible({ timeout: RECORDED_WAIT_MS });
    const word = (await said.textContent()) ?? "";
    info.annotations.push({ type: "measured", description: "hera's word under a line that did not reach its session: " + word });
    console.log("glance-links, " + info.project.name + ", hera's word under a line that did not reach its session: " + word);
    expect(word, "it says that the line did not go, and never that it was sent").toMatch(/^(?:Not sent|Held|Not delivered)/);
    await expect(page.getByTestId("chat")).toContainText(GOAL_RESUME);
    // The chat is left for now, so that no row of it stands in hera's stream for the specs after this one.
    await leftFromItsScreen(page, row);
    await standing.end();
  } finally {
    endWardenDialog();
  }
});

// (a) A paused Pi session's line has two links after its title, Resume and then Why, and so has a blocked one's.
// On the fleet's own Pi session, whose goal is stood in as paused: one press of Resume sends `/goal-resume` once,
// as a command and with no hold, to that session's chat, and the line says Sending and then Sent; a second press
// of Resume while the line says so sends nothing; a press of Why is taken, and sends his question as no command.
// Both lines are typed into the session's pane and stand in its record, in that order.
test("aPausedAndABlockedPiSessionsLinesHaveResumeAndWhyAndEachPressSendsItsLineOnceToThatSession", async ({ fresh, page: workers }, info) => {
  test.setTimeout(LINKS_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  wardenHeld();
  try {
    const { page, standing } = await atTheSummary(fresh, "Keep the fixture links of " + info.project.name + " at " + String(Date.now()),
      { [WARDEN]: { goal: "paused" }, [IDLE]: { tool: "pi", goal: "blocked" } });
    const seen = watch(fresh);
    const paused = lineOf(page, WARDEN), blocked = lineOf(page, IDLE);
    await expect(linkOf(paused, "resume"), "the fleet's Pi session, listed, with its goal stood in").toBeVisible({ timeout: LISTED_WAIT_MS });
    // Each line: its colour, its word, and exactly two links, Resume and then Why, after the title and before the word.
    for (const [line, colour, word] of [[paused, "yellow", "Paused"], [blocked, "red", "Blocked"]] as const) {
      await expect(line).toHaveAttribute("data-colour", colour);
      await expect(line.locator(".glance-word")).toContainText(word);
      await expect(line.getByTestId("fleet-glance-link")).toHaveText(["Resume", "Why"]);
      expect(await line.getByTestId("fleet-glance-link").evaluateAll((links) => links.map((link) => [link.tagName, link.getAttribute("data-act"), (link as HTMLButtonElement).type])))
        .toEqual([["BUTTON", "resume", "button"], ["BUTTON", "why", "button"]]);
    }
    const stand = await boxes(page);
    for (const title of [WARDEN, IDLE]) {
      const parts = stand[title] ?? {}, right = (name: string): number => (parts[name]?.[0] ?? Number.NaN) + (parts[name]?.[2] ?? Number.NaN);
      expect((parts["resume"]?.[0] ?? 0) >= right("title") && (parts["why"]?.[0] ?? 0) >= right("resume") && (parts["word"]?.[0] ?? 0) >= right("why"),
        title + ": title, Resume, Why, word, in that order: " + JSON.stringify(parts)).toBe(true);
    }
    await page.waitForTimeout(STILL_MS + 400);
    const id = standing.ids.get(WARDEN) ?? "";
    const read = await watched(page, WARDEN);

    // Resume, once.
    await press(page, linkOf(paused, "resume"), phone);
    await expect(saidOf(paused)).toHaveText(SENT, { timeout: WRITE_WAIT_MS });
    expect((await read()).said).toEqual([SENDING, SENT]);
    const resume = { message_id: expect.stringMatching(WRITE_ID), text: GOAL_RESUME, as_command: true, confirm: null, hold_ms: 0, shown_message_id: null, park: true };
    expect(messages(seen)).toEqual({ bodies: [resume], chats: ["chat:" + id] });
    expect(seen.bodies("POST", "/v1/chats")).toEqual([{ session: id, write_id: expect.stringMatching(WRITE_ID) }]);
    await expect.poll(() => wardenReplies(), { message: "the session's record holds the command, once", timeout: WRITE_WAIT_MS }).toEqual([GOAL_RESUME]);

    // A second press of Resume while the line says Sent: nothing.
    await press(page, linkOf(paused, "resume"), phone);
    await page.waitForTimeout(NOTHING_SENT_MS);
    expect(messages(seen).bodies, "a second press of Resume sent nothing").toHaveLength(1);
    expect(wardenReplies()).toEqual([GOAL_RESUME]);
    await expect(saidOf(paused)).toHaveText(SENT);

    // Why is taken: his question, as no command.
    await press(page, linkOf(paused, "why"), phone);
    await expect.poll(() => messages(seen).bodies.length, { message: "the press of Why sent one message more", timeout: WRITE_WAIT_MS }).toBe(2);
    expect(messages(seen)).toEqual({ bodies: [resume, { message_id: expect.stringMatching(WRITE_ID), text: WHY, as_command: false, confirm: null, hold_ms: 0, shown_message_id: null,
      park: true }], chats: ["chat:" + id, "chat:" + id] });
    await expect.poll(() => wardenReplies(), { message: "the session's record holds both, in his order", timeout: WRITE_WAIT_MS }).toEqual([GOAL_RESUME, WHY]);
    await expect(saidOf(paused)).toHaveText(SENT, { timeout: WRITE_WAIT_MS });
    // The summary stood throughout, hera refused no call, and no Done for now was asked: each message parks its chat.
    expect((await read()).gone, "the summary never left the document").toBe(false);
    expect(seen.bodies("POST", "/done"), "the Done for nows asked").toEqual([]);
    expect(seen.responses("POST", "/messages").map((answer) => answer.status)).toEqual([202, 202]);
    await standing.end();
    // The session's answers brought its chat into hera's stream, which this device's list leaves out: it is left for now on the worker's own
    // page, which lists every row of the fleet's, so that none of it stands for the specs after this one.
    await openStream(workers);
    await leftForNow(workers, "chat:" + id, LEFT_WAIT_MS);
  } finally {
    endWardenDialog();
  }
});

// (b) The Why link's question is the device's setting. As the settings stand it is John's own text; written anew
// in Settings, it is the next press's text; and Use the default gives John's text back. The session is one with no
// pane, made Pi's on the page's read, and the message is taken in hera's place.
test("theWhyLinkSendsTheQuestionOfTheSettingsAndTheDefaultIsJohnsOwn", async ({ fresh, guard, browserName }, info) => {
  test.setTimeout(LINKS_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const OWN = "What stops you?\nAnd what do you need of me?";
  const { page, standing } = await atTheSummary(fresh, "Keep the fixture links of " + info.project.name + " set at " + String(Date.now()), { [IDLE]: { tool: "pi", goal: "paused" } });
  const { taken, end } = await takeMessages(page);
  const line = lineOf(page, IDLE);
  // One press of Why at the summary, once its lines have stood; and what it sent.
  const asks = async (sent: number): Promise<unknown> => {
    await expect(linkOf(line, "why")).toBeVisible({ timeout: LIVE_WAIT_MS });
    await page.waitForTimeout(STILL_MS + 400);
    await press(page, linkOf(line, "why"), phone);
    await expect.poll(() => taken.length, { message: "the press of Why sent a message", timeout: WRITE_WAIT_MS }).toBe(sent);
    await expect(saidOf(line)).toHaveText(SENT, { timeout: WRITE_WAIT_MS });
    return [taken[sent - 1]?.chat, taken[sent - 1]?.body["text"], taken[sent - 1]?.body["as_command"]];
  };
  const chat = "chat:" + (standing.ids.get(IDLE) ?? "");
  expect(await asks(1), "as the settings stand: John's own question, to the letter").toEqual([chat, WHY, false]);

  await openSettings(page);
  const field = page.getByTestId("why-text");
  await expect(field).toHaveValue(WHY);
  await field.fill(OWN);
  await field.press("Tab");
  await toTheStream(page);
  expect(await asks(2), "the question he wrote in Settings").toEqual([chat, OWN, false]);

  await openSettings(page);
  await expect(field).toHaveValue(OWN);
  await page.getByTestId("why-default").click();
  await expect(field).toHaveValue(WHY);
  await toTheStream(page);
  expect(await asks(3), "the default again").toEqual([chat, WHY, false]);
  // Resume is the command whatever the setting says.
  await press(page, linkOf(line, "resume"), phone);
  await expect.poll(() => taken.length, { timeout: WRITE_WAIT_MS }).toBe(4);
  expect([taken[3]?.body["text"], taken[3]?.body["as_command"]]).toEqual([GOAL_RESUME, true]);
  await end();
  await standing.end();
  await takeSettingsReports(guard, browserName, 2);
});

// (c) No other line has a link. Every state is stood in on a session made Pi's, so that only its line's word keeps
// the links from it: one that works, one at rest and one that asks, with no goal; one in error whose goal is
// paused, which reads Error; a goal that has failed, one out of its budget, and one that waits by its own schedule.
// And a goal that reads paused or blocked on a session that is no Pi's, Claude's as hera serves it and Codex's.
// A conductor's session has no line at all, paused and Pi's though it is made. One Pi session whose goal reads
// paused stands beside them, on the fleet's remote: its line has the two links, and they are the summary's only.
test("noOtherLineHasALink", async ({ fresh }, info) => {
  test.setTimeout(LINKS_TEST_MS);
  const none: Record<string, [StoodIn, string, string]> = {
    "dev-running": [{ tool: "pi" }, "green", "Working"], [DOORBELL]: [{ tool: "pi" }, "grey", "Idle"], "dev-menu": [{ tool: "pi" }, "yellow", "Needs you"],
    "dev-auth": [{ tool: "pi", goal: "paused" }, "red", "Error"], "dev-limited": [{ tool: "pi", goal: "failed" }, "red", "Failed"],
    "dev-workflow": [{ tool: "pi", goal: "budget_limited" }, "yellow", "Budget limited"], "dev-hooklag": [{ tool: "pi", goal: "active", waits: true }, "yellow", "Waiting"],
    "dev-exited": [{ tool: "pi", goal: "active" }, "red", "Error"],
    [IDLE]: [{ goal: "paused" }, "yellow", "Paused"], "dev-positron": [{ goal: "blocked" }, "red", "Blocked"], "dev-stalled": [{ tool: "codex", goal: "blocked" }, "red", "Blocked"],
  };
  const { page, standing } = await atTheSummary(fresh, "Keep the fixture links of " + info.project.name + " few at " + String(Date.now()),
    { ...Object.fromEntries(Object.entries(none).map(([title, [stood]]) => [title, stood])), "dev-remote-shell": { tool: "pi", goal: "paused" },
      "conductor-dev-ops": { tool: "pi", goal: "paused" } });
  await expect(lineOf(page, "dev-remote-shell").getByTestId("fleet-glance-link"), "the one paused Pi session").toHaveText(["Resume", "Why"], { timeout: LIVE_WAIT_MS });
  // Each of the others reads as its state has it, and has no link.
  const read = await page.locator('[data-testid="fleet-glance-line"]').evaluateAll((lines) => Object.fromEntries(lines.map((line) => [line.querySelector(".glance-title")?.textContent ?? "",
    [line.getAttribute("data-colour"), line.querySelector(".glance-word")?.lastChild?.textContent ?? "", line.querySelectorAll("button, a, [role='button'], [tabindex]").length]])));
  expect(Object.fromEntries(Object.keys(none).map((title) => [title, read[title] ?? null]))).toEqual(Object.fromEntries(Object.entries(none).map(([title, [, colour, word]]) => [title, [colour, word, 0]])));
  // The summary's links are the one line's two, whatever else it lists; and a conductor's session has no line.
  expect(Object.entries(read).filter(([, [, , controls]]) => controls !== 0).map(([title, [, , controls]]) => [title, controls])).toEqual([["dev-remote-shell", 2]]);
  await expect(page.getByTestId("fleet-glance-link")).toHaveCount(2);
  expect(Object.keys(read).filter((title) => title.startsWith("conductor-")), "a conductor's session with a line").toEqual([]);
  expect(Object.keys(read).length, "the summary's lines").toBeGreaterThan(12);
  await standing.end();
});

// (d) A message hera refuses: the line says her reason, as she gave it, where it said Sent; no line and no link
// stands anywhere else than it stood; and the same link takes a new press at once. hera's refusal is stood in, in
// her own form and words, for a session that stands in a question (`chat_under_question`); the chat the press
// made is hera's own, closed and out of her stream as she makes one, and nothing more is asked of it.
test("aLineHeraRefusesSaysHerReasonMovesNothingAndTakesANewPress", async ({ fresh, guard }, info) => {
  test.setTimeout(LINKS_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const { page, standing } = await atTheSummary(fresh, "Keep the fixture links of " + info.project.name + " refused at " + String(Date.now()), { [IDLE]: { tool: "pi", goal: "blocked" } });
  const seen = watch(fresh);
  const line = lineOf(page, IDLE);
  await expect(linkOf(line, "why")).toBeVisible({ timeout: LIVE_WAIT_MS });
  await page.waitForTimeout(STILL_MS + 400);
  const stood = await boxes(page);
  const lift = await refuse(page, "POST", "/messages", 422, "chat_under_question", UNDER_QUESTION);
  try {
    await press(page, linkOf(line, "why"), phone);
    await expect(saidOf(line)).toHaveText(UNDER_QUESTION, { timeout: WRITE_WAIT_MS });
    await expect(saidOf(line)).toHaveAttribute("role", "status");
    const under = await boxes(page);
    expect(lineBoxes(under), "no line changed its height or its place").toEqual(lineBoxes(stood));
    for (const part of ["title", "resume", "why"]) expect(under[IDLE]?.[part], "the line's " + part + " stands where it stood").toEqual(stood[IDLE]?.[part]);
    expect(Object.fromEntries(Object.entries(under).filter(([title]) => title !== IDLE)), "every other line, part for part").toEqual(Object.fromEntries(Object.entries(stood).filter(([title]) => title !== IDLE)));
    // The same link, pressed again at once: taken, and refused again.
    await press(page, linkOf(line, "why"), phone);
    await expect.poll(() => seen.bodies("POST", "/messages").length, { message: "a new press of the same link is taken", timeout: WRITE_WAIT_MS }).toBe(2);
    await expect(saidOf(line)).toHaveText(UNDER_QUESTION, { timeout: WRITE_WAIT_MS });
    expect(seen.bodies("POST", "/messages").map((body) => [(body as Record<string, unknown>)["text"], (body as Record<string, unknown>)["as_command"]])).toEqual([[WHY, false], [WHY, false]]);
  } finally {
    await lift();
  }
  // The browser wrote its one line for each refusal, in whichever words its engine has, and nothing else.
  expect(UNPROCESSABLE_LINES.reduce((sum, said) => sum + takeLines(guard, said), 0), "the browser's lines for the two refusals").toBe(2);
  expect(seen.bodies("POST", "/done"), "no Done for now follows a line hera refused").toEqual([]);
  await standing.end();
});

// (e) What comes and goes on a line moves nothing. A line whose title is far longer than its room, in a window 375
// px wide in the phone projects: the title ends in its ellipsis, and the links, the word and the host stand whole
// inside the window. Two presses on Resume at one point, a moment apart, as a finger that taps twice: the line says
// Sent, ONE message went and it is the command, and no link has moved from under the finger, the title is as wide
// as it was, and no line has another height or place. When the line says nothing again, every part of every line
// stands where it stood. The session's tool turned from Pi's, the line loses its links, and turned back, has them
// again: each time no line has another height or place, and with the links back every part is where it was.
test("aLinesWordAndItsLinksComeAndGoAndNoLinkOrLineMoves", async ({ fresh }, info) => {
  test.setTimeout(LINKS_TEST_MS + SAID_MS + 2 * NEXT_READ_MS);
  const phone = info.project.name.endsWith("-phone");
  const LONG = "a-session-whose-title-is-far-longer-than-its-line-" + "and-then-some-".repeat(24) + "end";
  const { page, standing } = await atTheSummary(fresh, "Keep the fixture links of " + info.project.name + " still at " + String(Date.now()), { [IDLE]: { tool: "pi", goal: "paused", title: LONG } });
  if (phone) await page.setViewportSize({ width: 375, height: 812 });
  const { taken, end } = await takeMessages(page);
  const line = lineOf(page, LONG);
  await expect(linkOf(line, "resume")).toBeVisible({ timeout: LIVE_WAIT_MS });
  await page.waitForTimeout(STILL_MS + 400);
  // The long title is cut by its ellipsis, and the links, the word and the host are whole and inside the window.
  const cut = await line.evaluate((own) => {
    const title = own.querySelector(".glance-title") as HTMLElement;
    const whole = (name: string): boolean => {
      const el = own.querySelector(name) as HTMLElement, box = el.getBoundingClientRect();
      return el.scrollWidth <= el.clientWidth + 1 && box.left >= 0 && box.right <= window.innerWidth && box.width > 10;
    };
    return { cut: title.scrollWidth > title.clientWidth, overflow: getComputedStyle(title).textOverflow, title: title.getBoundingClientRect().width,
      whole: ['[data-act="resume"]', '[data-act="why"]', ".glance-word", ".glance-host"].map(whole), width: window.innerWidth,
      sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth };
  });
  expect(cut, "the long title's line").toMatchObject({ cut: true, overflow: "ellipsis", whole: [true, true, true, true], sideways: false, ...(phone ? { width: 375 } : {}) });
  expect(cut.title, "the title keeps some room").toBeGreaterThan(40);
  const stood = await boxes(page);
  const resume = stood[LONG]?.["resume"] ?? [];
  const point = { x: (resume[0] ?? 0) + (resume[2] ?? 0) / 2, y: (resume[1] ?? 0) + (resume[3] ?? 0) / 2 };

  // Two presses at one point.
  await pressAt(page, point, phone);
  await page.waitForTimeout(250);
  await pressAt(page, point, phone);
  await expect(saidOf(line)).toHaveText(SENT, { timeout: WRITE_WAIT_MS });
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(taken.map((one) => [one.body["text"], one.body["as_command"]]), "two presses at one point sent one message, the command").toEqual([[GOAL_RESUME, true]]);
  const said = await boxes(page);
  expect(lineBoxes(said), "no line changed its height or its place as the line said Sent").toEqual(lineBoxes(stood));
  for (const part of ["title", "resume", "why"]) expect(said[LONG]?.[part], "the line's " + part + " stands where it stood").toEqual(stood[LONG]?.[part]);
  expect(Object.fromEntries(Object.entries(said).filter(([title]) => title !== LONG))).toEqual(Object.fromEntries(Object.entries(stood).filter(([title]) => title !== LONG)));
  // What the line says stands inside the line and the window.
  const word = await saidOf(line).evaluate((own) => {
    const box = own.getBoundingClientRect(), of = (own.closest('[data-testid="fleet-glance-line"]') as HTMLElement).getBoundingClientRect();
    return box.width > 20 && box.left >= of.left && box.right <= Math.min(of.right, window.innerWidth) + 0.5 && box.top >= of.top - 0.5 && box.bottom <= of.bottom + 0.5;
  });
  expect(word, "the line's word of the press, inside its line").toBe(true);

  // The word goes: every part of every line is where it stood.
  await expect(saidOf(line)).toHaveText("", { timeout: SAID_MS + 10_000 });
  expect(await boxes(page), "every part of every line, once the line says nothing").toEqual(stood);

  // The links go and come: no line has another height or place.
  standing.of.set(IDLE, { tool: "claude", goal: "paused", title: LONG });
  await expect(line.getByTestId("fleet-glance-link"), "the line of a session that is no Pi's").toHaveCount(0, { timeout: NEXT_READ_MS });
  expect(lineBoxes(await boxes(page)), "no line changed its height or its place as the links went").toEqual(lineBoxes(stood));
  standing.of.set(IDLE, { tool: "pi", goal: "paused", title: LONG });
  await expect(line.getByTestId("fleet-glance-link"), "the line of a Pi session again").toHaveCount(2, { timeout: NEXT_READ_MS });
  expect(await boxes(page), "every part of every line, with the links back").toEqual(stood);
  await end();
  await standing.end();
});

// (e) A line that comes under his pointer takes no press at once, and then sends to its own session. Two Pi sessions
// whose goals read paused, titled alike but for two letters turned round, so that their links stand at the same
// place across: one is listed, and the pointer rests on its Resume. The fleet changes, the other is listed over it,
// and the first stands a line lower: the Resume under the pointer is now the other session's. A press within 600
// ms of that sends nothing, to either, on that link or on the head's Resume all, which the second goal has brought.
// After the 600 ms a press there sends the command to the session whose line is under the pointer now, and never to
// the one whose line it was. The page's clock is the test's own, stopped from before the change, so that the 600 ms
// are the page's and no machine's.
test("aLineThatComesUnderHisPointerTakesNoPressAtOnceAndThenSendsToItsOwnSession", async ({ fresh }, info) => {
  test.setTimeout(LINKS_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const WAS = "glance-links-ba", CAME = "glance-links-ab";
  await fresh.clock.install();
  const { page, standing } = await atTheSummary(fresh, "Keep the fixture links of " + info.project.name + " under a pointer at " + String(Date.now()), { [IDLE]: { tool: "pi", goal: "paused", title: WAS } });
  const seen = watch(fresh);
  const { taken, end } = await takeMessages(page);
  try {
    await expect(linkOf(lineOf(page, WAS), "resume")).toBeVisible({ timeout: LIVE_WAIT_MS });
    await page.waitForTimeout(STILL_MS + 400);
    const stood = await boxes(page);
    const resume = stood[WAS]?.["resume"] ?? [];
    const point = { x: (resume[0] ?? 0) + (resume[2] ?? 0) / 2, y: (resume[1] ?? 0) + (resume[3] ?? 0) / 2 };
    // The pointer comes to rest on the link, in the projects that have one.
    if (!phone) await page.mouse.move(point.x, point.y);
    // The other session is listed: the page's clock is stopped, and moved on until its next read of the fleet has drawn the new line.
    standing.of.set(DOORBELL, { tool: "pi", goal: "paused", title: CAME });
    await stopClock(page);
    let came = false;
    for (let passed = 0; passed <= 45_000 && !came; passed += FRAMES_MS) {
      await letPass(page, FRAMES_MS);
      came = (await titles(page)).includes(CAME);
    }
    expect(came, "the other session's line came within the page's next read of the fleet").toBe(true);
    const under = await boxes(page);
    expect(under[CAME]?.["resume"], "the Resume under the pointer is the other session's, at the place the first one's stood").toEqual(stood[WAS]?.["resume"]);
    expect((under[WAS]?.["line"]?.[1] ?? 0) > (stood[WAS]?.["line"]?.[1] ?? 0), "the first session's line stands lower").toBe(true);

    // A press at once: nothing, to either session.
    if (phone) await page.touchscreen.tap(point.x, point.y);
    else {
      await page.mouse.down();
      await page.mouse.up();
    }
    await letPass(page, FRAMES_MS);
    await page.waitForTimeout(NOTHING_SENT_MS);
    await letPass(page, FRAMES_MS);
    expect([seen.bodies("POST", "/v1/chats"), taken], "a press within 600 ms of the move sent nothing").toEqual([[], []]);
    await expect(page.getByTestId("fleet-glance-said").filter({ hasText: /./ }), "no line says anything of a press").toHaveCount(0);
    // Nor does Resume all, which has just come into the head with the second goal to resume, take a press at once (J266).
    await expect(resumeAllOf(page)).toBeVisible();
    await pressAt(page, await middleOf(resumeAllOf(page)), phone);
    if (!phone) await page.mouse.move(point.x, point.y);
    await letPass(page, FRAMES_MS);
    await page.waitForTimeout(NOTHING_SENT_MS);
    await letPass(page, FRAMES_MS);
    expect([seen.bodies("POST", "/v1/chats"), taken], "a press on Resume all within 600 ms of its coming sent nothing").toEqual([[], []]);

    // After the 600 ms: the press goes to the session whose line is under the pointer.
    await letPass(page, STILL_MS);
    if (phone) await page.touchscreen.tap(point.x, point.y);
    else {
      await page.mouse.down();
      await page.mouse.up();
    }
    for (let passed = 0; passed <= 10_000 && taken.length === 0; passed += FRAMES_MS) {
      await letPass(page, FRAMES_MS);
      await page.waitForTimeout(50);
    }
    const [idle, doorbell] = [standing.ids.get(IDLE) ?? "", standing.ids.get(DOORBELL) ?? ""];
    expect([idle !== "", doorbell !== "", idle !== doorbell]).toEqual([true, true, true]);
    expect(seen.bodies("POST", "/v1/chats"), "the chat hera was asked for: the session's whose line is under the pointer").toEqual([{ session: doorbell, write_id: expect.stringMatching(WRITE_ID) }]);
    expect(taken.map((one) => [one.chat, one.body["text"], one.body["as_command"]])).toEqual([["chat:" + doorbell, GOAL_RESUME, true]]);
    for (let passed = 0; passed <= 5_000 && (await saidOf(lineOf(page, CAME)).textContent()) !== SENT; passed += FRAMES_MS) await letPass(page, FRAMES_MS);
    await expect(saidOf(lineOf(page, CAME))).toHaveText(SENT);
    await expect(saidOf(lineOf(page, WAS)), "the first session's line says nothing").toHaveText("");
  } finally {
    // The clock the machine's again.
    await page.clock.setSystemTime(Date.now());
    await page.clock.resume();
    await end();
    await standing.end();
  }
});

// (f) Reach. Each link is a button of its own name, which says what it does and of which session; a line's word of
// its last press is a status. In the desktop projects each link is reached by Tab, in the lines' order and Resume
// before Why, Enter presses one and Space another. In the phone projects each link's box and the room between the
// two are measured, at the project's own width and at 375 px, and said in the test's annotations and on its output:
// the numbers are the report's, and no size is held here but that a link is as high as its line's text.
test("eachLinkIsNamedForWhatItDoesReachedByTabAndPressedByEnterAndSpace", async ({ fresh }, info) => {
  test.setTimeout(LINKS_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  const { page, standing } = await atTheSummary(fresh, "Keep the fixture links of " + info.project.name + " in reach at " + String(Date.now()),
    { [IDLE]: { tool: "pi", goal: "paused" }, [DOORBELL]: { tool: "pi", goal: "blocked" } });
  const { taken, end } = await takeMessages(page);
  const blocked = lineOf(page, DOORBELL), paused = lineOf(page, IDLE);
  await expect(linkOf(paused, "why")).toBeVisible({ timeout: LIVE_WAIT_MS });
  await expect(linkOf(blocked, "resume")).toHaveAccessibleName("Resume the goal: " + DOORBELL);
  await expect(linkOf(blocked, "why")).toHaveAccessibleName("Ask why it is blocked: " + DOORBELL);
  await expect(linkOf(paused, "resume")).toHaveAccessibleName("Resume the goal: " + IDLE);
  await expect(linkOf(paused, "why")).toHaveAccessibleName("Ask why it is paused: " + IDLE);
  for (const line of [blocked, paused]) {
    await expect(line.getByRole("button")).toHaveCount(2);
    await expect(saidOf(line), "the line's word of a press is a status that is there before any press").toHaveAttribute("role", "status");
  }
  await page.waitForTimeout(STILL_MS + 400);
  if (phone) {
    for (const width of [info.project.use.viewport?.width ?? 390, 375]) {
      await page.setViewportSize({ width, height: 812 });
      await page.waitForTimeout(300);
      const measured = await paused.evaluate((own) => {
        const box = (name: string): DOMRect => (own.querySelector(name) as HTMLElement).getBoundingClientRect();
        const resume = box('[data-act="resume"]'), why = box('[data-act="why"]'), line = own.getBoundingClientRect(), next = own.nextElementSibling?.getBoundingClientRect() ?? null;
        const round = (n: number): number => Math.round(n * 100) / 100;
        return { resume: [round(resume.width), round(resume.height)], why: [round(why.width), round(why.height)], between: round(why.left - resume.right), line: round(line.height),
          pitch: next === null ? null : round(next.top - line.top) };
      });
      const said = "at " + String(width) + " px: Resume " + measured.resume.join(" by ") + ", Why " + measured.why.join(" by ") + ", " + String(measured.between) + " between them; the line is "
        + String(measured.line) + " high, and the next line begins " + String(measured.pitch) + " under it";
      info.annotations.push({ type: "measured", description: said });
      console.log("glance-links, " + info.project.name + ", " + said);
      expect(measured.resume[1] ?? 0, "a link is as high as its line's text").toBeGreaterThan(15);
      expect(measured.between).toBeGreaterThan(0);
    }
  } else {
    // By Tab, in the lines' order: the blocked session's two, then the paused one's.
    await linkOf(blocked, "resume").focus();
    const focused = (): Promise<(string | null)[]> => page.evaluate(() => {
      const el = document.activeElement;
      return [el?.getAttribute("data-act") ?? null, el?.closest('[data-testid="fleet-glance-line"]')?.querySelector(".glance-title")?.textContent ?? null];
    });
    expect(await focused()).toEqual(["resume", DOORBELL]);
    const order: (string | null)[][] = [];
    for (let presses = 0; presses < 3; presses += 1) {
      await page.keyboard.press("Tab");
      order.push(await focused());
    }
    expect(order, "Tab, three times from the first link").toEqual([["why", DOORBELL], ["resume", IDLE], ["why", IDLE]]);
    // Space on the paused session's Why, and Enter on its Resume.
    await page.keyboard.press("Space");
    await expect.poll(() => taken.length, { message: "Space pressed the link", timeout: WRITE_WAIT_MS }).toBe(1);
    await expect(saidOf(paused)).toHaveText(SENT, { timeout: WRITE_WAIT_MS });
    await page.keyboard.press("Shift+Tab");
    expect(await focused()).toEqual(["resume", IDLE]);
    await page.keyboard.press("Enter");
    await expect.poll(() => taken.length, { message: "Enter pressed the link", timeout: WRITE_WAIT_MS }).toBe(2);
    const chat = "chat:" + (standing.ids.get(IDLE) ?? "");
    expect(taken.map((one) => [one.chat, one.body["text"], one.body["as_command"]])).toEqual([[chat, WHY, false], [chat, GOAL_RESUME, true]]);
  }
  await end();
  await standing.end();
});

// Resume all (John's J266 of 2026-12-22, his choice: "One press resumes every blocked or paused goal, on all hosts, except those with a question
// waiting for you."): one button, in the head of the summary and in the Fleet's, and an entry of the command palette. The sessions are the fleet's
// two that have no pane to type into and one of its remote's, made Pi's with a stopped goal on the page's read, and each message is taken in hera's
// place.
const REMOTE = "dev-remote-shell";
const STOPPED: Record<string, StoodIn> = { [IDLE]: { tool: "pi", goal: "paused" }, [DOORBELL]: { tool: "pi", goal: "blocked" }, [REMOTE]: { tool: "pi", goal: "paused" } };
// And one whose goal stands stopped still while the session is at work, as on the answer he has just given: no press of Resume all takes it.
const AT_WORK = "dev-running", WITH_ONE_AT_WORK: Record<string, StoodIn> = { ...STOPPED, [AT_WORK]: { tool: "pi", goal: "paused", status: "working" } };
// The stopped goals have gone on and stopped anew, at this moment: only then, or after two minutes, does Resume all offer one that hera took a Resume to.
function stoppedAnew(standing: Standing): void {
  const since = new Date().toISOString();
  for (const [title, as] of Object.entries(STOPPED)) standing.of.set(title, { ...as, since });
}
// hera's refusal of a chat with a session that can be spoken with at its terminal alone.
const AT_ITS_TERMINAL = "Chat with this session at its terminal for now.";
const resumeAllOf = (page: Page): Locator => page.getByTestId("resume-all");

// To whom each of `taken` went, by the title of its session, in the order of the titles, with what it said and whether as a command.
function sentTo(taken: readonly Taken[], standing: Standing): unknown[] {
  const titled = new Map([...standing.ids].map(([title, id]) => ["chat:" + id, title]));
  return taken.map((one) => [titled.get(one.chat) ?? one.chat, one.body["text"], one.body["as_command"]]).sort();
}
const RESUMED = [IDLE, DOORBELL, REMOTE].sort().map((title) => [title, GOAL_RESUME, true]);

// (g) In the summary's head. With two lines or more to resume it is drawn at the end of the head's one line, on the phone 375 px wide too, whose
// counts stand whole, and it is as large as any control for the page's pointer. Two presses at one point, as a finger that taps twice, send ONE
// message to each of the three sessions, the command, and none to the one at work; each line says Sending and then Sent of its own; the strip says
// nothing besides. The button is then gone, its room kept, and it stays away though the lines say nothing any more, until the goals stop anew: no part
// of the summary has stood anywhere else in any frame that the page drew meanwhile. With one line alone to resume it is not drawn: the line has its
// own link, as the line of the session at work has.
test("oneResumeAllSendsEachStoppedGoalItsOwnResumeOnceAndNothingMovesAsTheButtonGoesAndComes", async ({ fresh }, info) => {
  test.setTimeout(LINKS_TEST_MS + SAID_MS + 2 * NEXT_READ_MS);
  const phone = info.project.name.endsWith("-phone");
  const { page, standing } = await atTheSummary(fresh, "Keep the fixture links of " + info.project.name + " all at once at " + String(Date.now()), WITH_ONE_AT_WORK, [], true);
  if (phone) await page.setViewportSize({ width: 375, height: 812 });
  const { taken, end } = await takeMessages(page);
  const button = resumeAllOf(page);
  await expect(button).toBeVisible({ timeout: LIVE_WAIT_MS });
  await expect(button).toHaveAccessibleName("Resume all goals");
  await page.waitForTimeout(STILL_MS + 400);
  const head = await page.getByTestId("fleet-glance").evaluate((own) => {
    const counts = own.querySelector<HTMLElement>('[data-testid="fleet-glance-head"]'), all = own.querySelector('[data-testid="resume-all"]'), line = own.querySelector('[data-testid="fleet-glance-line"]');
    const [a, b, c] = [counts, all, line].map((el) => el?.getBoundingClientRect() ?? new DOMRect());
    const words = document.createRange();
    if (all !== null) words.selectNodeContents(all);
    return { whole: counts !== null && counts.scrollWidth <= counts.clientWidth, beside: (a?.right ?? 0) <= words.getBoundingClientRect().left,
      atTheEnd: Math.abs(words.getBoundingClientRect().right - (c?.right ?? 0)) < 1, over: (b?.bottom ?? 1) <= (c?.top ?? 0), size: [b?.width ?? 0, b?.height ?? 0],
      sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth };
  });
  const least = await leastTarget(page);
  expect({ ...head, size: head.size.every((side) => side >= least) }, JSON.stringify(head)).toEqual({ whole: true, beside: true, atTheEnd: true, over: true, size: true, sideways: false });
  const point = await middleOf(button);
  const read = await everyFrame(page, ".glance-head, .resume-all, .glance-line, .glance-title, .glance-line .glance-link, .glance-word, .glance-host");
  const said = await watched(page, IDLE);

  await pressAt(page, point, phone);
  await page.waitForTimeout(250);
  await pressAt(page, point, phone);
  for (const title of Object.keys(STOPPED)) await expect(saidOf(lineOf(page, title)), title).toHaveText(SENT, { timeout: WRITE_WAIT_MS });
  await expect(button, "with nothing left to resume the button is not drawn").toBeHidden();
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(sentTo(taken, standing), "two presses at one point sent each session the command once").toEqual(RESUMED);
  expect((await said()).said).toEqual([SENDING, SENT]);
  await expect(page.getByTestId("strip-line"), "the lines say it, and nothing else does").toHaveCount(0);

  // The lines' time over, they say nothing and the button stays away: hera may not have read yet that a goal goes on. One that stops anew is his to resume.
  for (const title of Object.keys(STOPPED)) await expect(saidOf(lineOf(page, title)), title).toHaveText("", { timeout: SAID_MS + 10_000 });
  await page.waitForTimeout(NOTHING_SENT_MS);
  await expect(button).toBeHidden();
  stoppedAnew(standing);
  await expect(button).toBeVisible({ timeout: NEXT_READ_MS });
  await page.waitForTimeout(STILL_MS);
  const frames = await read();
  expect(frames.stood, "in " + String(frames.frames) + " frames every part stood where it stood").toHaveLength(1);
  expect(frames.offered, "drawn, gone, drawn again").toEqual([true, false, true]);
  expect(frames.frames).toBeGreaterThan(50);
  info.annotations.push({ type: "measured", description: String(frames.frames) + " frames from before the press until the button was back, one standing" });

  // One line alone to resume: it has its own link, and the head no button.
  standing.of.set(DOORBELL, { tool: "pi", goal: "active" });
  standing.of.set(REMOTE, { tool: "claude", goal: "paused" });
  await expect(button, "one line alone, beside the one at work").toBeHidden({ timeout: NEXT_READ_MS });
  for (const title of [IDLE, AT_WORK]) await expect(linkOf(lineOf(page, title), "resume"), title).toBeVisible();
  await end();
  await standing.end();
});

// (h) In the Fleet's head, while the Inbox lists a row: the question of a session whose goal is stopped too, which the press leaves out. Two
// presses at one point send each of the other three its command once, and nothing to the one at work. The head says so in the room of its one line for
// its time, and the button is gone until the goals stop anew; and no part of the Fleet's head, its search or its first rows has stood anywhere else in
// any frame. Then one of the three is refused: the head says to how many Resume was sent, and the strip which did not go and why, with nothing to open;
// and the button stands again at once, for that one.
test("theFleetsHeadResumesTheStoppedGoalsWhileTheInboxListsARowAndLeavesOutTheSessionThatAsks", async ({ fresh, guard }, info) => {
  test.setTimeout(LINKS_TEST_MS + SAID_MS + NEXT_READ_MS);
  const phone = info.project.name.endsWith("-phone"), mine = "Keep the fixture goals of " + info.project.name + " stopped at " + String(Date.now()) + "?";
  const asked = declaredPoll(mine);
  await ownList(fresh, mine);
  const { page } = await pairIn(fresh, uniqueName("links"));
  const standing = await standIn(page, new Map(Object.entries({ ...WITH_ONE_AT_WORK, [PROSE]: { tool: "pi", goal: "blocked" } })), true);
  const { taken, end } = await takeMessages(page);
  await openStream(page);
  await expect(rowOf(page, asked), "the Inbox lists the question").toBeVisible({ timeout: ROW_WAIT_MS });
  await page.getByTestId("nav-fleet").click();
  const button = resumeAllOf(page), head = page.locator(".fleet-under [role=status]");
  await expect(button).toBeVisible({ timeout: LIVE_WAIT_MS });
  await expect(button).toHaveAccessibleName("Resume all goals");
  // The search under it takes every press on its own box.
  const search = await page.getByTestId("fleet-search").boundingBox(), across = await middleOf(button);
  expect(await page.evaluate(([x, y]) => document.elementFromPoint(x ?? 0, y ?? 0)?.getAttribute("data-testid"), [across.x, (search?.y ?? 0) + 1])).toBe("fleet-search");
  await page.waitForTimeout(STILL_MS + 400);
  const point = await middleOf(button);
  const read = await everyFrame(page, '.fleet-header, .fleet-under, .fleet-line, .resume-all, .fleet-search, [data-testid="fleet-section-title"], [data-testid="session-row"]');

  await pressAt(page, point, phone);
  await page.waitForTimeout(250);
  await pressAt(page, point, phone);
  await expect(head).toHaveText("Resume sent to 3 goals", { timeout: WRITE_WAIT_MS });
  await expect(button).toBeHidden();
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(sentTo(taken, standing), "each stopped goal's session once, and nothing to the one that asks and the one at work").toEqual(RESUMED);
  await expect(page.getByTestId("strip-line")).toHaveCount(0);
  await expect(head, "the head's word leaves by itself").toHaveText("", { timeout: SAID_MS + 10_000 });
  await page.waitForTimeout(NOTHING_SENT_MS);
  await expect(button, "hera may not have read yet that a goal goes on").toBeHidden();
  stoppedAnew(standing);
  await expect(button).toBeVisible({ timeout: NEXT_READ_MS });
  const frames = await read();
  expect(frames.stood, "in " + String(frames.frames) + " frames every part stood where it stood").toHaveLength(1);
  expect(frames.offered, "drawn, gone, drawn again").toEqual([true, false, true]);

  // One of the three is refused, in hera's own form.
  const refused = standing.ids.get(DOORBELL) ?? "";
  await page.route((url) => url.pathname.endsWith(refused + "/messages"), (route) => route.fulfill({ status: 422, contentType: "application/json",
    body: JSON.stringify({ error: { code: "chat_unavailable", reason: AT_ITS_TERMINAL, args: {}, retry_after_s: null } }) }));
  await pressAt(page, point, phone);
  await expect(head).toHaveText("Resume sent to 2 of 3 goals", { timeout: WRITE_WAIT_MS });
  await expect(page.getByTestId("strip-line")).toHaveText("Not sent \u00B7 Resume \u00B7 " + DOORBELL + " \u00B7 " + AT_ITS_TERMINAL);
  await expect(page.getByTestId("strip")).toHaveAttribute("data-tone", "danger");
  await expect(page.getByTestId("strip-open"), "there is nothing to open").toHaveCount(0);
  await expect(button, "what did not go can be pressed again").toBeVisible();
  expect(sentTo(taken, standing)).toHaveLength(5);
  expect(UNPROCESSABLE_LINES.reduce((sum, said) => sum + takeLines(guard, said), 0), "the browser's line for the refusal").toBe(1);
  await end();
  await standing.end();
  // The question is answered, so that it stands in no list after this.
  const typed = typedIn(PROSE);
  await toTheStream(page);
  await answered(page, asked, typed);
});

// (i) From the command palette, wherever he stands: by its key, or by the button at Settings' foot where there are no keys. `Resume all goals` is
// found by its first letters, and taken it sends each session its command once and leaves the page where it stands. Opened again while nothing is
// left to resume, the palette lists no such entry.
test("resumeAllGoalsIsAnEntryOfThePaletteWhileThereIsOneToResume", async ({ fresh, guard, browserName }, info) => {
  test.setTimeout(LINKS_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  await ownList(fresh, "Keep the fixture palette of " + info.project.name + " at " + String(Date.now()));
  const { page } = await pairIn(fresh, uniqueName("links"));
  const standing = await standIn(page, new Map(Object.entries(STOPPED)), true);
  const { taken, end } = await takeMessages(page);
  await openStream(page);
  await openSettings(page);
  const sheet = page.locator('[data-testid="sheet"][data-sheet="palette"]'), entry = page.locator('[data-testid="palette-entry"][data-entry="action-Resume all goals"]');
  const typed = async (): Promise<void> => {
    if (phone) await page.getByTestId("open-palette").tap();
    else await page.keyboard.press("ControlOrMeta+k");
    await expect(page.getByTestId("palette-field")).toBeFocused();
    await expect(page.locator('[data-testid="palette-section"][data-section="sessions"]'), "the fleet's read has come").toBeVisible({ timeout: LIVE_WAIT_MS });
    await page.getByTestId("palette-field").fill("resu");
  };
  await typed();
  await expect(entry).toBeVisible();
  await expect(entry).toHaveText("Resume all goals");
  await expect(entry, "Return takes it").toHaveAttribute("data-highlighted", "true");
  // Nothing is taken in the settle time after the fleet's read moved what is listed.
  await page.waitForTimeout(STILL_MS + 400);
  if (phone) await entry.tap();
  else await page.keyboard.press("Enter");
  await expect(sheet).toHaveCount(0);
  await expect.poll(() => taken.length, { message: "one message to each", timeout: WRITE_WAIT_MS }).toBe(3);
  expect(sentTo(taken, standing)).toEqual(RESUMED);
  await expect(page.getByTestId("settings"), "he stays where he stood").toBeVisible();
  await expect(page.getByTestId("strip-line")).toHaveCount(0);

  await typed();
  await expect(entry, "nothing is left to resume").toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  expect(taken).toHaveLength(3);
  await end();
  await standing.end();
  await takeSettingsReports(guard, browserName, 1);
});
