// What is left of the handover's run (gateway/README.md) since CC-271, against the fixture fleet: in a chat that a
// discussion binds, every message of John's goes by the direct route, whatever the chat's newest message is, and
// what the session says more reaches the chat still. Each row is a test named for it:
//
// - row 3: a later message of the discussion's brings a chat that was left for now back;
// - row 1: a reply under that message is typed bare;
// - row 6: a reply under a prose question's page, which the director does not hold, is typed bare.
//
// Rows 2, 4 and 7 were of a reply that the director's queue held, or that waited for a turn of the inbox's own in it,
// and went with that queue's submit.
//
// The rows need a dev-prose that nothing has written to, and each builds on
// the one before: so the fleet is started again as new before the first, the
// tests run in their order, and the file sorts last of the ordinary files
// and runs in one project, chromium-desktop, the last of a run. What both
// engines must prove, that a request names what the document listed at its
// click, is e2e/handover.spec.ts, in the four projects. The file ends with the
// loop running and a pass made.
//
// The gateway keeps its store through a reset of the fleet: dev-prose's chat
// keeps what the run's specs left in it, and the new fleet's messages join
// them. So every row asserts requests, ids and hera's lines, and a message of
// the session's by words that this file alone has it say. Each row runs under
// no hold, on a device of its own (ownDevice).
import type { Locator, Page, TestInfo } from "@playwright/test";
import { expect, LIVE_WAIT_MS, paced, test } from "./fixtures";
import { agentIds, agentsAfter, chatRow, message, openChat, ownDevice, posted, recordLines, reopened, REPLY_WAIT_MS, said, say, taps } from "./support/chat";
import { readEnv } from "./support/env";
import { bind, later, paneText, restartFleet, resumeLoop, scan, typedIn, typedOnce } from "./support/fleet";
import { member, ROW_WAIT_MS, WRITE_WAIT_MS } from "./support/page";
import type { Watched } from "./support/page";

// The one project these rows run in: the last of a run.
const ONLY = "chromium-desktop";
// The session whose chat a discussion binds.
const PROSE = "dev-prose";

// What John writes, row by row, as the runbook has it.
const ROW1_TEXT = "Append speed most.";
const ROW6_TEXT = "Yes, compact them.";
// What the session says: row 3's later message, and row 6's question, which no row of the director's carries. The
// first ends in a question (J82): a bound chat is brought back to the stream only by an agent's message that asks
// something. It does not open as a yes/no does, so that no quick reply is offered for it.
const ROW3_LATER = "The index is rebuilt. What should it be checked against?";
const ROW6_QUESTION = "Shall I compact the old segments?";

// hera's lines under a message (C11.4): of a discussion's turn that was typed, and of a message held before anything was.
const SENT_LINE = /^Sent \d\d:\d\d:\d\d$/;
const HELD = "Held: nothing sent";
// The lead that the director gives a turn from the inbox, and the word before John's own.
const LEAD = "John replied in the agent inbox for this session.";
const JOHNS = "John:";
// What the row of a chat that hera closed for an answer in the pane reads (C11.5).
const ANSWERED_IN_THE_PANE = "Answered at the terminal";

// Within how long a later message brings the chat's row back (the runbook's row 3).
const BACK_WAIT_MS = 15_000;
// How long after a pass a row is read for what the pass must not have brought.
const AFTER_A_PASS_MS = 8_000;
// hera reads the fleet's stores and the pass of its scanner's stand-in every 5 s (gateway/agent_inbox/engine.py,
// TICK_S); and how long it is given to take a pass before the discussion is bound: three of its ticks.
const HERA_TICK_MS = 5_000;
const PASS_TAKEN_MS = 3 * HERA_TICK_MS;
// How long the page waits before it reads the chat anew for the opening: a device has 30 reads of an item a minute.
const READ_AGAIN_MS = 10_000;
// A row waits for the fleet several times: a pass, a pane and a reply.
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

// The chat's row, back in the stream after it had left.
async function theChatsRowIsBack(page: Page): Promise<void> {
  await expect(chatRow(page, PROSE), "the chat's row is back in the stream").toBeVisible({ timeout: BACK_WAIT_MS });
}

// The gateway's row 3, seen apart; the app's row 3.
test("row3ALaterMessageBringsTheChatBackToTheStream", async ({ fresh }) => {
  const { page, seen } = await ownDevice(fresh, 0);
  await openChat(page, PROSE);
  await opening(page, seen, []);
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

test("row1AReplyUnderADiscussionsMessageIsTypedBare", async ({ fresh }) => {
  const { page, seen } = await ownDevice(fresh, 0);
  await openChat(page, PROSE);
  const chat = (await page.getByTestId("chat").getAttribute("data-item")) ?? "";
  const shown = await newestSaying(page, ROW3_LATER);
  const lines = await recordLines(page), typed = typedIn(PROSE);
  const id = await said(page, seen, ROW1_TEXT);
  expect(member(posted(seen)[0], "shown_message_id")).toBe(shown);
  expect(await taps(page), "the one tap, and the message that the document listed at it").toEqual([shown]);
  // Since J210 a reply in a chat that was opened from its row parks it, and the pane goes on once hera took the
  // message (src/core/chat/goOn.ts, `repliesPark`).
  expect(member(posted(seen)[0], "park"), "the reply parks its chat").toBe(true);
  await expect(page.locator('[data-testid="chat"][data-item="' + chat + '"]'), "the pane went on from the chat").toHaveCount(0);
  // The pane's prompt is John's words alone, with no lead of the director's and no context.
  await typedOnce(PROSE, typed, "> " + ROW1_TEXT);
  expect(pane(), "no lead of the director's").not.toContain(squeezed(LEAD));
  // The session's reply brings the chat back as a row, and stands after John's message.
  await reopened(page, chat, REPLY_WAIT_MS);
  await expect.poll(() => agentsAfter(page, id), { message: "the session's reply joins after John's message", timeout: REPLY_WAIT_MS }).toBeGreaterThan(0);
  expect(await lines.delivery(id), "the message was never held").not.toContain(HELD);
  expect(posted(seen)).toHaveLength(1);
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
