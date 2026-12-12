// The handover's run (gateway/README.md, "The handover's run", rows 1 to 4, 6
// and 7; the native app's runbook (tag native-final), "The handover's run",
// rows 1 to 6), against the fixture fleet, with hera as the judge of what a message names: in a chat
// that a discussion binds, a reply is typed only under the message that the
// chat's list showed at the tap (the design, 7.7; the contracts' C3.4, C8.4,
// CC-74), and a reply under a message that the director does not hold goes
// by the direct route (CC-75). Each row is a test named for it:
//
// - row 1: a reply at once after the discussion's opening is typed under it;
// - rows 2 and 3: a reply that waited while the session said more is held,
//   and Send again, tapped with the newer message on screen, goes under it;
//   the send of the reply that hera takes is made only once the chat on
//   screen lists what the session said meanwhile, in row 4 too, so that
//   neither row can pass because the flush came before the page had learned
//   of that message;
// - row 3: a later message brings a chat that was left for now back;
// - row 4: the message shown after a hold is the chat's newest, and a reply
//   under it is typed under it;
// - row 6: a reply under a prose question's page, which the director does
//   not hold, is typed bare;
// - row 7: the same while a turn of the discussion is unsettled is held,
//   and goes once that turn has settled.
//
// The gateway's row 5, its log's `handover.held` lines, is the gateway's own
// test (gateway/tests/test_e2e_handover.py), and no page shows it.
//
// The rows need a dev-prose that nothing has written to, and each builds on
// the one before: so the fleet is started again as new before the first, the
// tests run in their order, and the file sorts last of the ordinary files
// and runs in one project, chromium-desktop, the last of a run. What both
// engines must prove of the handover, that a request names what the
// document listed at its click, is e2e/handover.spec.ts, in the four
// projects. The fleet is started again once more for row 7, and the file
// ends with the loop running and a pass made.
//
// The gateway keeps its store through a reset of the fleet: dev-prose's chat
// keeps what the run's specs left in it, and the new fleet's messages join
// them. So every row asserts requests, ids and hera's lines, and a message of
// the session's by words that this file alone has it say. Each row runs under
// no hold, on a device of its own (ownDevice).
import type { Locator, Page, Route, TestInfo } from "@playwright/test";
import { expect, LIVE_WAIT_MS, paced, test } from "./fixtures";
import type { Guard } from "./fixtures";
import { syncNow } from "./support/appPage";
import { agentIds, agentsAfter, chatRow, message, openChat, ownDevice, posted, recordLines, reopened, REPLY_WAIT_MS, resent, said, say, taps } from "./support/chat";
import type { Recorded } from "./support/chat";
import { readEnv } from "./support/env";
import { bind, later, paneText, pauseLoop, restartFleet, resumeLoop, scan, typedIn, typedOnce } from "./support/fleet";
import { goOffline, goOnline, member, outbox, RECORDED_WAIT_MS, ROW_WAIT_MS, takeCutLines, WRITE_WAIT_MS } from "./support/page";
import type { Watched } from "./support/page";

// The one project these rows run in: the last of a run.
const ONLY = "chromium-desktop";
// The session whose chat a discussion binds.
const PROSE = "dev-prose";

// What John writes, row by row, as the runbook has it.
const ROW1_TEXT = "Append speed most.";
const STALE_TEXT = "And the cache size?";
const ROW4_HELD_TEXT = "Keep two segments?";
const ROW4_TEXT = "Keep three, not two.";
const ROW6_TEXT = "Yes, compact them.";
const ROW7_FIRST_TEXT = "Speed first.";
const ROW7_TEXT = "Not yet, leave them.";
// What the session says: row 2's later message; row 3's; row 4's later message and the message shown after its
// hold; and the questions of rows 6 and 7, which no row of the director's carries.
// Each of the four ends in a question (J82): a bound chat is kept in the stream, and brought back to it, only by
// an agent's message that asks something, and these cases need the chat's row there after each. None opens as a
// yes/no does, so that no quick reply is offered for one.
const ROW2_LATER = "The segment merge is done too. What should come after it?";
const ROW3_LATER = "The index is rebuilt. What should it be checked against?";
const ROW4_LATER = "The manifest is written. Where should it be kept?";
const ROW4_SHOWN = "Two or three segments per day would both fit. Which number do you want?";
const ROW6_QUESTION = "Shall I compact the old segments?";
const ROW7_QUESTION = "Shall I leave the old segments?";

// hera's lines under a message (C11.4): of a discussion's turn that was typed; of a turn that waits for the
// discussion's worker; of a message held before anything was typed; and of one sent by the direct route.
const SENT_LINE = /^Sent \d\d:\d\d:\d\d$/;
const SAVED = "Saved";
const HELD = "Held: nothing sent";
const SENT_NO_REPLY = "Sent; no reply matched yet";
// The lines of a discussion's turn that is on its way, and so not settled.
const ON_ITS_WAY = /^(?:Saved|Sending|Sent \d\d:\d\d:\d\d)$/;
// The lead that the director gives a turn from the inbox, and the words before the message a turn answers and before John's own.
const LEAD = "John replied in the agent inbox for this session.";
const CONTEXT = "Question/context:";
const JOHNS = "John:";
// What the row of a chat that hera closed for an answer in the pane reads (C11.5).
const ANSWERED_IN_THE_PANE = "Answered at the terminal";

// How long hera and the discussion's worker have to type a turn or to hold it: the worker runs every 5 s.
const TURN_WAIT_MS = 30_000;
// Within how long a later message brings the chat's row back (the runbook's row 3).
const BACK_WAIT_MS = 15_000;
// For how long row 7's held message is read: the runbook's fifteen seconds.
const HELD_FOR_MS = 15_000;
// How long after a pass a row is read for what the pass must not have brought.
const AFTER_A_PASS_MS = 8_000;
// hera reads the fleet's stores and the pass of its scanner's stand-in every 5 s (gateway/agent_inbox/engine.py,
// TICK_S); and how long it is given to take a pass before the discussion is bound: three of its ticks.
const HERA_TICK_MS = 5_000;
const PASS_TAKEN_MS = 3 * HERA_TICK_MS;
// How long the page waits before it reads the chat anew for the opening: a device has 30 reads of an item a minute.
const READ_AGAIN_MS = 10_000;
// A row waits for the fleet several times: a pass, the worker, a pane and a reply. Row 7 starts the fleet again besides.
const ROW_MS = 300_000;
const RESTART_MS = 180_000;

const AGENTS = '[data-testid="message"][data-from="agent"]';

// Whether the rows run in this project of this run.
function runsHere(info: TestInfo): boolean {
  return readEnv().fleet && info.project.name === ONLY;
}

// The fleet as new, with dev-prose bound a discussion that has a main-channel surface (gateway/README.md, "The
// development gateway", steps 5 and 8).
//
// The new fleet's dev-prose asks its first question again, and a pass made before the bind pages it as a prose
// question. Where that question had left the pane of the fleet before, as it has once anything was written to the
// session, hera takes it for a new asking and puts a message of its own into the chat, at the time of the tick
// that read the pass. The opening is at the time of the bind. So hera is given its ticks between the pass and the
// bind: a bind made at once would leave the prose question's message, which the director does not hold, as the
// chat's newest, after the opening, and a reply written then would go by the direct route.
async function newFleetWithADiscussion(): Promise<void> {
  await restartFleet();
  scan();
  await new Promise((taken) => { setTimeout(taken, PASS_TAKEN_MS); });
  bind(PROSE, { channel: true });
}

// The agent's messages of the chat on screen whose text is `text`.
function saying(page: Page, text: string): Locator {
  return page.locator(AGENTS).filter({ hasText: text });
}

// The newest agent message of the chat as hera's last page of its messages lists it, newest first: its id, and the
// discussion that it is a message of, null for a message that the director does not hold. Null while the context
// has read no such page.
function herasNewest(seen: Watched): { id: string; binding: unknown } | null {
  const messages = member(seen.responses("GET", "/messages").at(-1)?.json, "messages");
  const newest: unknown = (Array.isArray(messages) ? messages : []).find((one: unknown) => member(one, "from") === "agent");
  return newest === undefined ? null : { id: String(member(newest, "message_id")), binding: member(newest, "binding") };
}

// The opening of the discussion that the fleet was just bound, once it is the newest agent message of the chat on
// screen: a message of a discussion's, by hera's own page of the chat's messages, that is none of `before`, the
// agent's messages that the chat listed before the bind. hera shows the opening at its tick after the bind, and
// the page takes it from its stream, which says nothing of a message's discussion: so the page reads the chat anew,
// by a reload, until the page of messages that it last read ends with such a message, and the list with the same
// one. It reads no more often than a device's reads of an item allow. The opening's id.
async function opening(page: Page, seen: Watched, before: readonly string[]): Promise<string> {
  await expect.poll(async () => (await agentIds(page)).filter((id) => !before.includes(id)).length, {
    message: "the chat lists an agent message that it did not list before the bind", timeout: ROW_WAIT_MS,
  }).toBeGreaterThan(0);
  let found = "";
  await expect(async () => {
    const newest = herasNewest(seen);
    const shown = (await agentIds(page)).at(-1);
    if (newest !== null && typeof newest.binding === "string" && !before.includes(newest.id) && shown === newest.id) {
      found = newest.id;
      return;
    }
    await paced(page);
    await page.reload();
    await expect(page.getByTestId("chat")).toHaveAttribute("data-listed", "true", { timeout: LIVE_WAIT_MS });
    throw new Error("the chat's newest agent message is not the opening of the discussion just bound: the page of messages that was last read ends with " +
      JSON.stringify(newest) + ", and the list with " + String(shown));
  }, "the discussion's opening is the chat's newest agent message").toPass({ timeout: ROW_WAIT_MS, intervals: [READ_AGAIN_MS] });
  return found;
}

// A pane draws a prompt of several lines as one line, which the terminal breaks wherever its columns end: so a
// prompt's words are looked for with every white space taken out, of the pane and of the words.
function squeezed(text: string): string {
  return text.replace(/\s+/g, "");
}
function pane(): string {
  return squeezed(paneText(PROSE));
}

// dev-prose's pane, awaited until it holds `text`, whatever line breaks the terminal put into it.
async function paneSays(text: string): Promise<void> {
  await expect.poll(pane, { message: "the pane of " + PROSE + " holds: " + text, timeout: RECORDED_WAIT_MS }).toContain(squeezed(text));
}

// The line under John's message `id`, and its Send again.
function lineOf(page: Page, id: string): Locator {
  return message(page, id).getByTestId("delivery-line");
}
function sendAgainOf(page: Page, id: string): Locator {
  return message(page, id).getByTestId("send-again");
}

// John's message `id` was typed as a turn of its discussion: awaited until hera reads it so, and never held, nor
// sent by the direct route. hera reads a turn from the director's store at its own tick, and a message that has its
// reply reads no line (C11.4): so the message comes to read `Sent {time}`, as the runbook saw it, or, where hera's
// first read after the worker's send finds the session's reply already, to read no line at all, with the reply
// after it in the list. `lines` is the page's record of the lines under John's messages.
async function typedAsATurn(page: Page, lines: Recorded, id: string): Promise<void> {
  await expect.poll(async () => {
    const read = await lines.delivery(id);
    if (read.some((line) => SENT_LINE.test(line))) return "sent";
    const replied = (await lineOf(page, id).count()) === 0 && (await agentsAfter(page, id)) > 0;
    return replied ? "replied" : "read so far: " + read.join(", ");
  }, { message: "hera reads the message as a turn that was typed", timeout: TURN_WAIT_MS }).toMatch(/^(?:sent|replied)$/);
  const read = await lines.delivery(id);
  expect(read, "the message was never held").not.toContain(HELD);
  expect(read, "nor sent by the direct route").not.toContain(SENT_NO_REPLY);
}

// The page is cut off from hera, and `text` is sent in the chat on screen: it waits in the outbox, with what the
// document listed at the click. Since J210 the outbox's keeping is a taking, as hera's 202 is: the pane goes on
// from the chat, whose row stands, since nothing parks a chat before hera has the message (handover.spec.ts). The
// newest agent message that the document listed at the click.
async function queuedOffline(page: Page, text: string): Promise<string | undefined> {
  const sentIn = (await page.getByTestId("chat").getAttribute("data-item")) ?? "";
  await goOffline(page);
  const shown = (await agentIds(page)).at(-1);
  await say(page, text);
  await expect.poll(() => outbox(page), "the outbox keeps the message").toHaveLength(1);
  expect((await outbox(page))[0]).toMatchObject({ kind: "message", text, shown_message_id: shown });
  await expect(page.locator('[data-testid="chat"][data-item="' + sentIn + '"]'), "the pane went on from the chat once the outbox kept the message").toHaveCount(0);
  return shown;
}

// What a send of a message meets while the sends alone are kept cut off: what every call meets without a network.
function cutOff(route: Route): Promise<void> {
  return route.abort("internetdisconnected");
}

// The message that waited goes once hera answers again: its id, with `shown` as what every send of it names.
//
// hera is in reach again for everything but the send: the sends of a message alone (POST of the chat's
// `/messages`) stay cut off, by a route of the page's own, until the chat, opened from its row again, lists the
// session's message `newer`, which hera's chat took while the page was cut off. A send that got no answer keeps its entry, and ends
// its flush. Then the sends are let through, and the message goes at the page's next flush, after a sync
// (syncNow), by a request that is made anew: so the send that hera takes is made with the later message on
// screen, and the row cannot pass because the flush came before the page had learned of that message, when a send
// that named whatever the chat listed at its own moment would have named the tap's message too.
async function sentFromTheOutbox(page: Page, seen: Watched, text: string, shown: string | undefined, newer: string): Promise<string> {
  const sends = (url: URL): boolean => url.pathname.endsWith("/messages");
  const cut = (route: Route): Promise<void> => (route.request().method() === "POST" ? cutOff(route) : route.fallback());
  const answers = (): number[] => seen.responses("POST", "/messages").map((answer) => answer.status);
  const before = posted(seen).length;
  await page.route(sends, cut);
  try {
    await goOnline(page);
    await openChat(page, PROSE);
    await expect(saying(page, newer), "the chat lists the later message, the send held back: " + newer).toHaveCount(1, { timeout: ROW_WAIT_MS });
    expect(answers(), "no send of the message has an answer while the sends are cut off").toEqual([]);
  } finally {
    await page.unroute(sends, cut);
  }
  await syncNow(page);
  await expect.poll(answers, { message: "hera takes the message that waited", timeout: WRITE_WAIT_MS }).toEqual([202]);
  const made = posted(seen).slice(before);
  expect(shown, "the chat listed a message of the agent's at the tap").toBeDefined();
  expect(made.length, "the sends of the message: those that were cut off, and the one that hera took").toBeGreaterThan(1);
  expect(made, "every send names the newest agent message that the chat listed at the tap").toEqual(made.map(() => expect.objectContaining({ text, shown_message_id: shown })));
  return String(member(made.at(-1), "message_id"));
}

// The one agent message of the chat on screen whose text is `text`, once the chat lists it, and as its newest: its id.
async function newestSaying(page: Page, text: string): Promise<string> {
  await expect(saying(page, text), "the chat lists the message once: " + text).toHaveCount(1, { timeout: ROW_WAIT_MS });
  const id = (await saying(page, text).getAttribute("data-message-id")) ?? "";
  await expect.poll(async () => (await agentIds(page)).at(-1), "it is the chat's newest agent message: " + text).toBe(id);
  return id;
}

// The name, on a page's `window`, of whether its stream has read ANSWERED_IN_THE_PANE.
const ANSWERED_NOTED = "__answeredInThePane";

// From now on the page notes, at each change of its document, whether the stream reads that an item was answered
// in the pane, in a row's line or anywhere else of the list, until the page is loaded again. The function given
// back says whether it ever did.
async function noteAnsweredInThePane(page: Page): Promise<() => Promise<boolean>> {
  await page.evaluate(({ name, words }) => {
    Reflect.set(window, name, false);
    const note = (): void => {
      if (document.querySelector('[data-testid="stream"]')?.textContent?.includes(words) === true) Reflect.set(window, name, true);
    };
    new MutationObserver(note).observe(document.body, { subtree: true, childList: true, characterData: true });
    note();
  }, { name: ANSWERED_NOTED, words: ANSWERED_IN_THE_PANE });
  return async () => (await page.evaluate((name): unknown => Reflect.get(window, name), ANSWERED_NOTED)) === true;
}

// Chromium's lines for the requests that goOffline cut, taken out of the guard: the rows run in Chromium alone.
function takeTheCut(guard: Guard): void {
  expect(takeCutLines(guard), "Chromium's lines for the requests that were cut").toBeGreaterThan(0);
}

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({}, info) => {
  if (!runsHere(info)) return;
  test.setTimeout(RESTART_MS);
  await newFleetWithADiscussion();
});

test.beforeEach(({}, info) => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
  test.skip(info.project.name !== ONLY, "the runbook's rows need a fleet as new and their own order: they run in " + ONLY + " alone");
  test.setTimeout(ROW_MS);
});

// The file ends with the loop running, and a pass made (the pre-flight ruling D18): the worker files run after it.
test.afterAll(({}, info) => {
  if (!runsHere(info)) return;
  resumeLoop();
  scan();
});

test("row1AReplyUnderTheOpeningIsTypedUnderIt", async ({ fresh }) => {
  const { page, seen } = await ownDevice(fresh, 0);
  await openChat(page, PROSE);
  const chat = (await page.getByTestId("chat").getAttribute("data-item")) ?? "";
  const shown = await opening(page, seen, []);
  const lines = await recordLines(page);
  // At once: the reply is bound by what it names, and by no time that has passed since the opening.
  const id = await said(page, seen, ROW1_TEXT);
  expect(member(posted(seen)[0], "shown_message_id")).toBe(shown);
  expect(await taps(page), "the one tap, and the opening that the document listed at it").toEqual([shown]);
  // Since J210 a reply in a chat that was opened from its row parks it, and the pane goes on once hera took the
  // message (src/core/chat/goOn.ts, `repliesPark`).
  expect(member(posted(seen)[0], "park"), "the reply parks its chat").toBe(true);
  await expect(page.locator('[data-testid="chat"][data-item="' + chat + '"]'), "the pane went on from the chat").toHaveCount(0);
  // The pane's prompt: the director's lead, the opening as its context, and John's words.
  await paneSays(LEAD);
  await paneSays(CONTEXT);
  await paneSays(JOHNS + " " + ROW1_TEXT);
  // The session's reply brings the chat back as a row. Opened from it, hera reads the message as a turn that was
  // typed, and the reply stands after it.
  await reopened(page, chat, REPLY_WAIT_MS);
  await typedAsATurn(page, lines, id);
  await expect.poll(() => agentsAfter(page, id), { message: "the session's reply joins after John's message", timeout: REPLY_WAIT_MS }).toBeGreaterThan(0);
  expect(await lines.delivery(id), "the message was never held").not.toContain(HELD);
  expect(posted(seen)).toHaveLength(1);
});

// The gateway's rows 2 and 3; the app's row 2.
test("row2AStaleReplyIsHeldAndSendAgainGoesUnderTheNewerMessage", async ({ fresh, guard }) => {
  const { page, seen } = await ownDevice(fresh, 0);
  await openChat(page, PROSE);
  const lines = await recordLines(page);
  // A message is written under the session's reply, and waits in the outbox while the session says more.
  const reply = await queuedOffline(page, STALE_TEXT);
  later(PROSE, ROW2_LATER);
  const id = await sentFromTheOutbox(page, seen, STALE_TEXT, reply, ROW2_LATER);

  // The director holds the reply: the session has moved past the message it names. Nothing of it is typed.
  await expect(lineOf(page, id)).toHaveText(HELD, { timeout: TURN_WAIT_MS });
  await expect(sendAgainOf(page, id)).toBeVisible();
  expect(pane(), "nothing of the held message is on the pane").not.toContain(squeezed(STALE_TEXT));
  // The later message is in the chat, once, as its newest agent message: the message shown after the hold repeats it, and makes none.
  const newer = await newestSaying(page, ROW2_LATER);

  // Send again, tapped with the later message on screen, names it, and is typed under it.
  await sendAgainOf(page, id).click();
  await expect.poll(() => seen.responses("POST", "/resend").map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  expect(resent(seen)).toEqual([{ resend_id: expect.any(String), hold_ms: 0, shown_message_id: newer }]);
  expect(await taps(page), "the two taps: Send, and Send again").toEqual([reply, newer]);
  const again = String(member(resent(seen)[0], "resend_id"));
  await typedAsATurn(page, lines, again);
  await paneSays(CONTEXT + " " + ROW2_LATER);
  await paneSays(JOHNS + " " + STALE_TEXT);
  expect(pane().lastIndexOf(squeezed(JOHNS + " " + STALE_TEXT)), "John's words stand after the later message, their context")
    .toBeGreaterThan(pane().lastIndexOf(squeezed(CONTEXT + " " + ROW2_LATER)));
  // The row ends once the session's reply has joined, and the chat holds the later message once still.
  await expect.poll(() => agentsAfter(page, again), { message: "the session's reply joins after the new message", timeout: REPLY_WAIT_MS }).toBeGreaterThan(0);
  await expect(saying(page, ROW2_LATER)).toHaveCount(1);
  takeTheCut(guard);
});

// The chat's row, back in the stream after it had left.
async function theChatsRowIsBack(page: Page): Promise<void> {
  await expect(chatRow(page, PROSE), "the chat's row is back in the stream").toBeVisible({ timeout: BACK_WAIT_MS });
}

// The gateway's row 3, seen apart; the app's row 3.
test("row3ALaterMessageBringsTheChatBackToTheStream", async ({ fresh }) => {
  const { page, seen } = await ownDevice(fresh, 0);
  await openChat(page, PROSE);
  // The chat is left for now: its row leaves the stream.
  await page.getByTestId("done-for-now").click();
  await expect.poll(() => seen.responses("POST", "/done").map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  await expect(chatRow(page, PROSE), "the chat's row has left the stream").toHaveCount(0, { timeout: WRITE_WAIT_MS });
  // The session says more: the chat's row is back, and its chat holds the message once, as its newest.
  later(PROSE, ROW3_LATER);
  await theChatsRowIsBack(page);
  await openChat(page, PROSE);
  await newestSaying(page, ROW3_LATER);
});

// The gateway's row 4; the app's row 4.
test("row4AMessageShownAfterAHoldIsAnswered", async ({ fresh, guard }) => {
  const { page, seen } = await ownDevice(fresh, 0);
  await openChat(page, PROSE);
  const chat = (await page.getByTestId("chat").getAttribute("data-item")) ?? "";
  const lines = await recordLines(page);
  // A message waits in the outbox while the session says more twice, the second time with nothing posted.
  const stale = await queuedOffline(page, ROW4_HELD_TEXT);
  later(PROSE, ROW4_LATER);
  later(PROSE, ROW4_SHOWN, { unposted: true });
  const held = await sentFromTheOutbox(page, seen, ROW4_HELD_TEXT, stale, ROW4_LATER);
  await expect(lineOf(page, held)).toHaveText(HELD, { timeout: TURN_WAIT_MS });

  // The later message joins, and after it the session's current message, shown after the hold: the chat's newest.
  await expect(saying(page, ROW4_LATER), "the later message joins the chat, once").toHaveCount(1, { timeout: ROW_WAIT_MS });
  const newest = await newestSaying(page, ROW4_SHOWN);
  const laterId = (await saying(page, ROW4_LATER).getAttribute("data-message-id")) ?? "";
  const listed = await agentIds(page);
  expect(listed.indexOf(newest), "the message shown after the hold stands after the later message").toBeGreaterThan(listed.indexOf(laterId));

  // A reply written under it names it, and is typed with it as its context.
  const id = await said(page, seen, ROW4_TEXT);
  expect(member(posted(seen).at(-1), "shown_message_id")).toBe(newest);
  expect((await taps(page)).at(-1), "the tap of the reply, and the message shown after the hold").toBe(newest);
  // The reply parks the chat, and the pane goes on (J210): what was typed is read off the pane, and the chat is
  // opened again from the row that the session's reply brings back.
  expect(member(posted(seen).at(-1), "park"), "the reply parks its chat").toBe(true);
  await expect(page.locator('[data-testid="chat"][data-item="' + chat + '"]'), "the pane went on from the chat").toHaveCount(0);
  await paneSays(CONTEXT + " " + ROW4_SHOWN);
  await paneSays(JOHNS + " " + ROW4_TEXT);
  expect(pane(), "nothing of the held message is on the pane").not.toContain(squeezed(ROW4_HELD_TEXT));
  await reopened(page, chat, REPLY_WAIT_MS);
  await typedAsATurn(page, lines, id);
  await expect.poll(() => agentsAfter(page, id), { message: "the session's reply joins after the reply", timeout: REPLY_WAIT_MS }).toBeGreaterThan(0);
  takeTheCut(guard);
});

// The gateway's row 6; the app's row 5.
test("row6AReplyUnderAMessageTheDirectorDoesNotHoldGoesByTheDirectRoute", async ({ fresh }) => {
  const { page, seen } = await ownDevice(fresh, 0);
  await openChat(page, PROSE);
  const chat = (await page.getByTestId("chat").getAttribute("data-item")) ?? "";
  const lines = await recordLines(page);
  const everAnswered = await noteAnsweredInThePane(page);

  // The session asks a question that no row of the director's carries, and a pass pages it: a prose question's
  // message, the chat's newest.
  later(PROSE, ROW6_QUESTION, { unposted: true });
  scan();
  const question = await newestSaying(page, ROW6_QUESTION);

  // A reply under it goes by the direct route: typed bare, one line, with no lead of the director's.
  const typed = typedIn(PROSE);
  const id = await said(page, seen, ROW6_TEXT);
  expect(member(posted(seen)[0], "shown_message_id")).toBe(question);
  expect(await taps(page)).toEqual([question]);
  // The reply parks the chat, and the pane goes on (J210), so hera's line for a message sent by the direct route,
  // which stands only until the reply is matched, is under no message on screen. What the route typed is read off
  // the pane: John's words alone, once, and nowhere after the director's word for them.
  expect(member(posted(seen)[0], "park"), "the reply parks its chat").toBe(true);
  await expect(page.locator('[data-testid="chat"][data-item="' + chat + '"]'), "the pane went on from the chat").toHaveCount(0);
  await typedOnce(PROSE, typed, "> " + ROW6_TEXT);
  expect(pane(), "the reply was typed with no lead of the director's").not.toContain(squeezed(JOHNS + " " + ROW6_TEXT));
  // The session's reply brings the chat back as a row: opened from it, the reply stands after John's.
  await reopened(page, chat, REPLY_WAIT_MS);
  await expect.poll(() => agentsAfter(page, id), { message: "the session's reply joins after the reply", timeout: REPLY_WAIT_MS }).toBeGreaterThan(0);
  expect(await lines.delivery(id), "the reply was sent by the direct route, and by no turn of the discussion")
    .not.toContainEqual(expect.stringMatching(SENT_LINE));

  // A pass reads the session's request, which is the gateway's own send: the chat stays open, and in the stream.
  scan();
  await page.waitForTimeout(AFTER_A_PASS_MS);
  await expect(chatRow(page, PROSE)).toBeVisible();
  expect(await everAnswered(), "the stream never read: " + ANSWERED_IN_THE_PANE).toBe(false);
});

// The gateway's row 7; the app's row 6.
test("row7ADirectReplyWaitsForTheDiscussionsOwnWriter", async ({ fresh }) => {
  const { page, seen } = await ownDevice(fresh, 0);
  await openChat(page, PROSE);
  const chat = (await page.getByTestId("chat").getAttribute("data-item")) ?? "";
  const before = await agentIds(page);
  // The fleet as new again, with its discussion, and the chat read anew: its newest agent message is the new opening.
  await newFleetWithADiscussion();
  const shown = await opening(page, seen, before);
  const lines = await recordLines(page);
  const typed = typedIn(PROSE);

  let first = "", second = "";
  pauseLoop();
  try {
    // A message under the opening, which no worker takes up: its turn stays as it was received. The message parks
    // the chat, and the pane goes on (J210).
    first = await said(page, seen, ROW7_FIRST_TEXT);
    expect(posted(seen)[0]).toEqual(expect.objectContaining({ shown_message_id: shown, park: true }));
    await expect(page.locator('[data-testid="chat"][data-item="' + chat + '"]'), "the pane went on from the chat").toHaveCount(0);
    // The session asks a question that the director does not hold, which brings the chat back as a row: opened
    // from it, the first message reads that it is saved, and the question is the chat's newest; and a reply under it.
    later(PROSE, ROW7_QUESTION, { unposted: true });
    scan();
    await reopened(page, chat, ROW_WAIT_MS);
    await expect(lineOf(page, first)).toHaveText(SAVED, { timeout: WRITE_WAIT_MS });
    const question = await newestSaying(page, ROW7_QUESTION);
    second = await said(page, seen, ROW7_TEXT);
    expect(posted(seen)[1]).toEqual(expect.objectContaining({ shown_message_id: question, park: true }));
    // The direct route types nothing while a turn of the discussion is unsettled: held, for as long as it is read.
    // A message that did not reach its session brings its chat back as a row, for him to review: it is read there.
    await reopened(page, chat, TURN_WAIT_MS);
    await expect(lineOf(page, second)).toHaveText(HELD, { timeout: TURN_WAIT_MS });
    await page.waitForTimeout(HELD_FOR_MS);
    await expect(lineOf(page, second)).toHaveText(HELD);
    await expect(sendAgainOf(page, second)).toBeVisible();
    expect((await lines.delivery(second)).at(-1), "the reply read nothing after: " + HELD).toBe(HELD);
    await expect(lineOf(page, first), "the first message's turn still waits").toHaveText(SAVED);
    expect(typedIn(PROSE), "nothing was typed into the pane").toEqual(typed);
    expect(pane(), "nothing of the held reply is on the pane").not.toContain(squeezed(ROW7_TEXT));
  } finally {
    resumeLoop();
  }

  // Once the first message's turn has settled, Send again under the reply goes, by the direct route, typed bare.
  await expect.poll(async () => (await lineOf(page, first).allTextContents())[0] ?? "", { message: "the first message's turn has settled", timeout: REPLY_WAIT_MS })
    .not.toMatch(ON_ITS_WAY);
  const settled = typedIn(PROSE);
  await sendAgainOf(page, second).click();
  await expect.poll(() => seen.responses("POST", "/resend").map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  const again = String(member(resent(seen)[0], "resend_id"));
  await expect.poll(() => lines.delivery(again), { message: "the lines under the new message", timeout: TURN_WAIT_MS }).toContain(SENT_NO_REPLY);
  await typedOnce(PROSE, settled, "> " + ROW7_TEXT);
});
