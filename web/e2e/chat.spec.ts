// The runbook's dialog run, its rows that are the chat's own (app/README.md:
// "Phase 2A's dialog run", rows 7 to 11), against the fixture fleet, in both
// engines: a prose question's chat, a message sent in it and the reply that
// joins; a queued message, which reads hera's line; a message into a session
// at its menu, which is not sent; that menu answered in the bar pinned over
// the composer, and the message sent again; and Chat with the session, which
// opens a chat that leaving writes nothing for. And beside them what a chat
// sends and keeps: the first message of a chat that lists no agent message,
// which names null and never leaves the key out; a chip's word; the two
// confirmations hera asks for, of which a confirmed command keeps its id and
// its first tap's value; a personal chat's draft across a reload; the chat's
// keys; the Undo of a held Chat, which returns to its item; and Done for now
// from a chat's row by E. And, in the desktop projects, the four held
// presses of the fix wave (W11, W21): while John writes, a press that a hand
// holds on a pinned option, a chip, Send again and a message's Undo is taken
// by that control. web/README.md, "The W3 runbook rows", names the row each
// test stands for.
//
// The run has one fleet, which the four projects use one after another, and
// what one test sent stays sent. So each test asks for what it needs first,
// asserts requests, ids and hera's lines and never a chat's whole content,
// and ends with its own write settled: undone inside its hold, held by hera
// with nothing typed, or typed and seen in the pane. Each runs under no hold,
// unless it undoes, and on a device of its own (ownDevice).
//
// What the file types and leaves, in a project (web/README.md, "A whole run
// with W3 in it"). Typed operations: ten to thirteen in a phone project and
// sixteen to nineteen in a desktop one, as its three sends that hera
// refuses with a 422 are counted or not; the four more of a desktop project
// are the held presses, an answer of dev-menu's menu, a chip's word, a Send
// again and a message that is undone. Into dev-prose's pane two lines are
// typed, row 7's message and the chip's word, and in a desktop project the
// held chip's word besides; into dev-menu's pane one, row 10's Send again.
// It leaves dev-menu at an open menu, with messages of John's held in its
// chat under their Send again; dev-prose's chat in the stream; dev-limited's
// chat out of it and no hold on that session; the steward's question open;
// and no declared question of its own, the held chip's poll having ended
// with the session's reply.
import type { Locator, Page, Request } from "@playwright/test";
import { isUuid } from "../src/core/wire/ids";
import { formatWireTime, parseWireTime } from "../src/core/wire/time";
import { fixture } from "../test/support/node";
import { expect, LIVE_WAIT_MS, paced, takeLines, test } from "./fixtures";
import { agentIds, agentsAfter, box, chatRow, message, openChat, openSessionChat, own, ownDevice, recordLines, said, say, taps } from "./support/chat";
import { readEnv } from "./support/env";
import { declare, fleet, later, laterSoon, MENU_OPEN, openForm, paneHolds, paneText, scan, STRICT_TAKEN, times, typedIn, typedOnce } from "./support/fleet";
import {
  alter, dump, HAND_MS, HOLD_S, itemWrites, member, open, openItem, question, RECORDED_WAIT_MS, ROW_WAIT_MS, rowOf, SETTLE_MS, waitedOut, WRITE_WAIT_MS,
} from "./support/page";
import type { Watched } from "./support/page";

// The sessions of the fleet that these tests chat with, by their titles, and the pane of the steward's.
const PROSE = "dev-prose";
const MENU = "dev-menu";
const LIMITED = "dev-limited";
const STEWARD_PANE = "conductor-dev-steward";
// The steward's question, which the fleet asks once.
const STEWARD_QUESTION = "stq:dev-steward:dev-1";

// What John writes: row 7's message, row 9's, the first message of an empty chat, a command, a steward's control, and a draft.
const ROW7_TEXT = "Append speed matters more here.";
const ROW9_TEXT = "Which policy did the last run use?";
const EMPTY_TEXT = "Are you there?";
const COMMAND = "/status";
const CONTROL = "pause";
const DRAFT = "half a thought, kept";
// The reasons of the holds that make dev-limited's notices: row 11's, as the runbook has it, and the empty chat's own.
const ROW11_REASON = "the composer holds a draft";
const EMPTY_REASON = "the composer holds a second draft";

// hera's lines under a message (C11.4), each as hera composed it: for one on its way; for one that a working session
// queued; for one that agent-deck refused at a menu; and for one sent by the direct route.
const ON_ITS_WAY = /^(?:Sending|Saved|Sent; no reply matched yet|Sent \d{2}:\d{2}:\d{2})$/;
const QUEUED_LINE = "Queued; the session is working";
const NOT_SENT_AT_A_MENU = "Not sent: a menu or a draft is open in the session";
const SENT_NO_REPLY = "Sent; no reply matched yet";
// hera's line under a message to a session that the fleet only lists: the stand-in for agent-deck has no pane to
// type into and refuses the send, and hera holds the message with nothing sent.
const HELD_UNSENT = "Held: nothing sent";
// The browser's own line in the console for hera's 422, which a message that needs a confirmation is answered with.
const UNPROCESSABLE_LINE = "Failed to load resource: the server responded with a status of 422 (Unprocessable Content)";

// The least weight of type that reads as bold.
const BOLD = 600;
// How long the session has to reply to a message, and how long a test looks for a request that must not have gone.
const REPLY_WAIT_MS = 60_000;
const NOTHING_SENT_MS = 2_000;
// How long after an Undo a pane is read again: longer than the hold that was undone.
const AFTER_UNDO_MS = 8_000;
// How long a row has to leave the list while the hold that took it out still runs: with a hand's time after it,
// well inside the 5 s of a test that undoes (HOLD_S).
const LEFT_IN_HOLD_MS = 2_000;
// A test that waits for the fleet more than once: a pass, a hold's end, a pane and a reply.
const LONG_TEST_MS = 240_000;
// Every read of a page of a chat's messages.
const MESSAGES = "**/v1/chats/*/messages*";
// How long a held press stays down between its down and its up: a hand's press, and several of the frames in which
// the page draws what a blur or a press began. A press that Playwright's `click()` makes is down and up at once,
// before any such drawing, and shows nothing of what a drawing between the two does to the control under it.
const HELD_PRESS_MS = 150;

// The agent's messages of the chat's list.
const AGENTS = '[data-testid="message"][data-from="agent"]';

// The chat's screen once a page of its messages has come.
function listed(page: Page): Locator {
  return page.locator('[data-testid="chat"][data-listed="true"]');
}

// The question pinned over the composer for the item `id`, and its option of the key `key`.
function pinnedOf(page: Page, id: string): Locator {
  return page.locator('[data-testid="pinned"][data-item="' + id + '"]');
}
function pinnedOption(page: Page, id: string, key: string): Locator {
  return pinnedOf(page, id).getByTestId("option").and(page.locator('[data-key="' + key + '"]'));
}

// The bodies of the messages that the context's pages posted so far, and of their Send agains.
function posted(seen: Watched): unknown[] {
  return seen.bodies("POST", "/messages");
}
function resent(seen: Watched): unknown[] {
  return seen.bodies("POST", "/resend");
}

// The paths of the Done for nows that the context's pages sent so far.
function dones(seen: Watched): string[] {
  return seen.paths("POST").filter((path) => path.endsWith("/done"));
}

// What hera answered each message posted so far, by its status.
function answered(seen: Watched): number[] {
  return seen.responses("POST", "/messages").map((answer) => answer.status);
}

// The id that hera's answer to the context's `count`th write to a path that ends with `pathEnds` gives its hold, once that answer has come.
async function holdOf(seen: Watched, pathEnds: string, count: number): Promise<string> {
  await expect.poll(() => seen.responses("POST", pathEnds).length, { timeout: WRITE_WAIT_MS }).toBeGreaterThanOrEqual(count);
  return String(member(seen.responses("POST", pathEnds)[count - 1]?.json, "hold_id"));
}

// hera's word that the hold `hold` was cancelled, awaited: what it answered the page's Undo of it.
async function cancelled(seen: Watched, hold: string): Promise<void> {
  await expect.poll(() => seen.responses("DELETE", "/v1/holds/" + hold), { message: "hera cancelled the hold " + hold, timeout: WRITE_WAIT_MS })
    .toEqual([{ status: 200, json: expect.objectContaining({ state: "cancelled" }) }]);
}

// Whether a request is a message's: a POST to a chat's messages.
function isMessage(request: Request): boolean {
  return request.method() === "POST" && new URL(request.url()).pathname.endsWith("/messages");
}

// The chat of the session that asks the item on screen, opened from that item's menu, and awaited until it is listed.
async function chatFromTheMenu(page: Page): Promise<void> {
  await page.getByTestId("item-menu").click();
  await page.getByTestId("menu-chat").click();
  await expect(listed(page), "the chat of the item's session, listed").toBeVisible({ timeout: WRITE_WAIT_MS });
}

// dev-menu's chat, opened from the menu of its question, which must be open: the question's id, once the chat shows
// it pinned over the composer with its options.
async function openMenusChat(page: Page): Promise<string> {
  const asked = question(page, MENU);
  await expect(asked).toBeVisible({ timeout: ROW_WAIT_MS });
  const id = (await asked.getAttribute("data-item")) ?? "";
  await openSessionChat(page, MENU);
  await expect(pinnedOf(page, id)).toBeVisible();
  for (const key of ["1", "2"]) await expect(pinnedOption(page, id, key)).toBeVisible();
  return id;
}

// dev-menu's pane while its menu is open, whole, as a test reads it before it acts: the pane it holds to itself
// where it says that nothing was typed there. The pane draws a typed line (`> `) only once its menu is answered:
// while the menu stands, a key moves the menu's selection or writes into its input row, neither of which typedIn
// reads, so the lines that typedIn gives are none before and none after whatever was typed.
function menusPane(): string {
  const pane = paneText(MENU);
  expect(pane, "the menu stands in the pane").toContain(MENU_OPEN);
  return pane;
}

// Row 9's message sent in dev-menu's chat while the session's menu is open: its id, once it reads hera's line for a
// message that agent-deck refused at a menu, with Send again, and nothing was typed into the pane.
async function saidAtTheMenu(page: Page, seen: Watched): Promise<string> {
  const pane = menusPane();
  const id = await said(page, seen, ROW9_TEXT);
  await expect(message(page, id).getByTestId("delivery-line")).toHaveText(NOT_SENT_AT_A_MENU, { timeout: RECORDED_WAIT_MS });
  await expect(message(page, id).getByTestId("send-again")).toBeVisible();
  expect(paneText(MENU), "nothing was typed into dev-menu's pane: its menu stands as it stood").toBe(pane);
  return id;
}

// A notice of the test's own for dev-limited: a key withheld from it for `reason`, in a hold that begins now, and
// the pass that pages it. The test ends the hold in a `finally`.
function withhold(reason: string): void {
  fleet(["set", LIMITED, "hold=none"]);
  scan();
  const set = fleet(["set", LIMITED, "hold=" + reason]);
  expect(set.status, set.stderr).toBe(0);
  scan();
}

// The notice of dev-limited's hold for `reason`, opened from its row: its id.
function openNotice(page: Page, reason: string): Promise<string> {
  return open(page, page.locator('[data-testid="row"][data-kind="notice"]').filter({ hasText: reason }).last(), "notice");
}

// A message sent in dev-limited's chat, which is on screen, pushed over the notice `notice`, and the chat then left
// out of the stream, so that the next test finds it so: the message's id. The fleet only lists the session, so
// nothing is typed anywhere, the session never replies, and the message reads hera's line for one that it holds
// unsent.
//
// A chat that hera had made empty comes into the stream as its first message is sent (C3.4), and is then left by
// Done for now. After a send the bottom offers Next until the composer changes (S7.2), so the composer is written
// in and emptied before the bottom is read, each drawing awaited. A chat that was left for now before stays out of
// the stream whatever John sends in it: only the agent's reply brings such a chat back (S7.3). Its bottom offers
// Next still, and nothing is written for it. `made` says that hera made the chat in this test, so that Done for
// now must come.
async function saidAndLeft(page: Page, seen: Watched, notice: string, made: boolean): Promise<string> {
  const id = await said(page, seen, EMPTY_TEXT);
  await expect(message(page, id).getByTestId("delivery-line")).toHaveText(HELD_UNSENT, { timeout: RECORDED_WAIT_MS });
  const chat = page.getByTestId("chat"), composer = page.getByTestId("composer");
  await composer.fill("x");
  await expect(chat).toHaveAttribute("data-bottom", "send");
  await composer.fill("");
  await expect(chat).toHaveAttribute("data-bottom", made ? "doneForNow" : /^(?:doneForNow|next)$/, { timeout: RECORDED_WAIT_MS });
  if ((await chat.getAttribute("data-bottom")) === "next") {
    expect(dones(seen), "no Done for now was sent for a chat out of the stream").toEqual([]);
    return id;
  }
  await page.getByTestId("done-for-now").click();
  await expect.poll(() => seen.responses("POST", "/done").map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  // The chat was pushed over the notice, and going on from it is the way back.
  await expect(page.getByTestId("item")).toHaveAttribute("data-item", notice);
  return id;
}

// Whether hera made a chat for one of the context's calls so far: `POST /v1/chats` answered `created` true.
function madeAChat(seen: Watched): boolean {
  return seen.responses("POST", "/v1/chats").some((answer) => member(answer.json, "created") === true);
}

// The sample of a message that a working session queued (test/fixtures/wire/chat-messages.json): John's, `sent`,
// with hera's line for it and no Send again.
function queuedSample(): Record<string, unknown> {
  const messages: unknown = member(JSON.parse(fixture("chat-messages")), "messages");
  const found: unknown = (Array.isArray(messages) ? messages : []).find((one: unknown) => member(member(one, "delivery"), "line") === QUEUED_LINE);
  if (typeof found !== "object" || found === null) throw new Error("the sample chat-messages holds no message that reads: " + QUEUED_LINE);
  return { ...found };
}

// `sample` as the last message of the chat whose page of messages `heras` is, which must hold one: of that chat, a
// second after hera's newest, and under a seq below hera's lowest, so that the chat's mark of the last message
// seen stays what it would be without it.
function asTheLast(sample: Record<string, unknown>, heras: readonly unknown[]): Record<string, unknown> {
  const chatId = member(heras[0], "chat_id");
  let newest = -Infinity, lowest = Infinity;
  for (const one of heras) {
    const at = member(one, "at"), seq = member(one, "seq");
    const time = typeof at === "string" ? parseWireTime(at) : null;
    if (time === null || typeof seq !== "number") continue;
    newest = Math.max(newest, time);
    lowest = Math.min(lowest, seq);
  }
  if (typeof chatId !== "string" || lowest === Infinity) throw new Error("hera's page of messages holds none whose chat, time and seq can be read");
  return { ...sample, chat_id: chatId, at: formatWireTime(newest + 1_000), seq: Math.max(0, lowest - 1) };
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

test("row7AProseQuestionsChat", async ({ fresh }) => {
  const { page, seen } = await ownDevice(fresh, 0);
  await openChat(page, PROSE);
  const lines = await recordLines(page);
  // The question that made the chat a row stands in a message of the agent's, set apart, in bold.
  const ask = page.locator(AGENTS).getByTestId("message-ask").first();
  await expect(ask).toBeVisible();
  expect(await ask.evaluate((element) => Number(getComputedStyle(element).fontWeight)), "the question's weight of type").toBeGreaterThanOrEqual(BOLD);

  const id = await said(page, seen, ROW7_TEXT);
  await expect.poll(() => answered(seen), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  await expect.poll(async () => (await lines.strip()).map(([line]) => line), "the strip's lines").toContain("Message to " + PROSE);
  // What the message names is what the document listed at the tap.
  const tapped = await taps(page);
  expect(tapped).toHaveLength(1);
  expect(member(posted(seen)[0], "shown_message_id")).toBe(tapped[0]);
  // The message reads one of hera's lines for a message on its way, and the session's reply joins after it.
  await expect.poll(() => lines.delivery(id), { message: "the lines under the message", timeout: REPLY_WAIT_MS }).toContainEqual(expect.stringMatching(ON_ITS_WAY));
  await expect.poll(() => agentsAfter(page, id), { message: "an agent message joins after John's", timeout: REPLY_WAIT_MS }).toBeGreaterThan(0);
  expect(posted(seen)).toHaveLength(1);
});

test("row8AQueuedMessageReadsHerasLine", async ({ fresh }) => {
  // The fleet's stand-in for agent-deck queues nothing: the row is drawn from a sample, put on hera's own page of
  // the chat's messages as John's last. It is made once, so that a page read again brings the same message.
  const sample = queuedSample();
  expect(member(sample, "from")).toBe("john");
  expect(member(sample, "delivery")).toEqual(expect.objectContaining({ state: "sent", line: QUEUED_LINE, resend: false }));
  const id = String(member(sample, "message_id"));
  let put: Record<string, unknown> | null = null;
  const { page } = await ownDevice(fresh, 0);
  const restore = await alter(page, MESSAGES, (json) => {
    const heras = member(json, "messages");
    if (typeof json !== "object" || json === null || !Array.isArray(heras)) return json;
    put ??= asTheLast(sample, heras);
    return { ...json, messages: [put, ...heras] };
  });
  try {
    await openChat(page, PROSE);
    await expect(own(page)).toHaveAttribute("data-message-id", id);
    await expect(message(page, id).getByTestId("delivery-line")).toHaveText(QUEUED_LINE);
    await expect(message(page, id).getByTestId("send-again")).toHaveCount(0);
  } finally {
    await restore();
  }
});

test("row9AMessageIntoASessionAtItsMenuIsNotSent", async ({ fresh }) => {
  openForm(MENU);
  const { page, seen } = await ownDevice(fresh, 0);
  await openMenusChat(page);
  await saidAtTheMenu(page, seen);
  expect(answered(seen), "hera took the message, and held it").toEqual([202]);
  expect(member(posted(seen)[0], "shown_message_id")).toBe((await taps(page)).at(-1));
});

test("row10AnsweredInThePinnedBarThenSentAgain", async ({ fresh }) => {
  test.setTimeout(LONG_TEST_MS);
  openForm(MENU);
  const { page, seen } = await ownDevice(fresh, 0);
  const menu = await openMenusChat(page);
  // Row 9's message, where the chat holds it as John's newest: not sent at the menu, and offering Send again. A run
  // of this test alone finds none, and sends its own.
  const kept = own(page);
  const stands = (await kept.getByTestId("send-again").count()) === 1 && (await kept.getByTestId("delivery-line").allTextContents())[0] === NOT_SENT_AT_A_MENU;
  const first = stands ? (await kept.getAttribute("data-message-id")) ?? "" : await saidAtTheMenu(page, seen);
  const lines = await recordLines(page);

  // The menu is answered in the bar pinned over the composer, as on the item's own screen.
  await pinnedOption(page, menu, "1").click();
  await expect.poll(async () => (await lines.strip()).map(([line]) => line), "the strip's lines").toContain("Answered 1 \u00B7 " + MENU);
  await expect.poll(() => seen.responses("POST", "/answer").map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  expect(seen.bodies("POST", "/answer").map((body) => [member(body, "choice"), member(body, "path")])).toEqual([["1", "screen"]]);
  await expect.poll(() => pinnedOf(page, menu).evaluateAll((panels) => (panels.length === 0 ? "gone" : panels[0]?.getAttribute("data-bar") ?? "none")),
    { message: "the pinned question is resolved, or has left", timeout: RECORDED_WAIT_MS }).toMatch(/^(?:resolved|gone)$/);
  // The session has taken the answer, and is at its prompt.
  await expect.poll(() => paneText(MENU), { message: "dev-menu's pane has left its menu", timeout: RECORDED_WAIT_MS }).not.toContain(MENU_OPEN);
  await paneHolds(MENU, STRICT_TAKEN);

  // Send again on the message that was not sent: a new message of John's, which goes by the direct route.
  const typed = typedIn(MENU);
  await message(page, first).getByTestId("send-again").click();
  await expect.poll(() => seen.responses("POST", "/resend").map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  await expect.poll(() => lines.strip(), "the strip's lines, each with whether Undo stood beside it").toContainEqual(["Message to " + MENU, true]);
  const tapped = await taps(page);
  expect(tapped.length, "a tap was recorded at Send again").toBeGreaterThan(0);
  const again = resent(seen)[0];
  expect(again).toEqual({ resend_id: expect.any(String), hold_ms: 0, shown_message_id: tapped[tapped.length - 1] });
  const second = String(member(again, "resend_id"));
  expect(isUuid(second), "the Send again's id is a UUID of the device's").toBe(true);
  await expect(message(page, second)).toBeVisible();
  await expect.poll(() => lines.delivery(second), { message: "the lines under the new message", timeout: RECORDED_WAIT_MS }).toContain(SENT_NO_REPLY);
  await expect.poll(() => agentsAfter(page, second), { message: "an agent message joins after the new one", timeout: REPLY_WAIT_MS }).toBeGreaterThan(0);
  await expect(message(page, first).getByTestId("send-again")).toHaveCount(0);
  expect(resent(seen)).toHaveLength(1);
  // The session's pane was typed the message, once.
  await typedOnce(MENU, typed, "> " + ROW9_TEXT);
});

test("row11ChatWithTheSessionOpensAChatWithNextAndLeavingWritesNothing", async ({ fresh }) => {
  test.setTimeout(LONG_TEST_MS);
  withhold(ROW11_REASON);
  try {
    const { page, seen } = await ownDevice(fresh, 0);
    const notice = await openNotice(page, ROW11_REASON);
    await chatFromTheMenu(page);
    // A chat that waits on nothing: it lists no message of the agent's, and offers Next.
    await expect(page.getByTestId("chat")).toHaveAttribute("data-bottom", "next");
    expect(await agentIds(page), "the chat lists no agent message").toEqual([]);
    // Back, and nothing was written for the leaving.
    await page.getByTestId("chat-back").click();
    await expect(page.getByTestId("item")).toHaveAttribute("data-item", notice);
    await page.waitForTimeout(NOTHING_SENT_MS);
    expect(dones(seen), "no Done for now was sent").toEqual([]);
    // In that chat again: a message, and the chat left out of the stream, by Done for now where the message brought it in.
    const made = madeAChat(seen);
    await chatFromTheMenu(page);
    await saidAndLeft(page, seen, notice, made);
    expect(answered(seen)).toEqual([202]);
  } finally {
    fleet(["set", LIMITED, "hold=none"]);
  }
});

test("anEmptyChatsFirstMessageNamesNullExplicitly", async ({ fresh }) => {
  test.setTimeout(LONG_TEST_MS);
  withhold(EMPTY_REASON);
  try {
    const { page, seen } = await ownDevice(fresh, 0);
    const notice = await openNotice(page, EMPTY_REASON);
    await chatFromTheMenu(page);
    // dev-limited's chat lists no message of the agent's, whoever sent in it before: the fleet only lists the session.
    expect(await agentIds(page), "the chat lists no agent message").toEqual([]);
    const [request] = await Promise.all([page.waitForRequest(isMessage), saidAndLeft(page, seen, notice, madeAChat(seen))]);
    // The key is in the body as it was sent, with null, and is not left out.
    expect(request.postData(), "the body of the message, as sent").toContain('"shown_message_id":null');
    const tapped = await taps(page);
    expect(tapped.length).toBeGreaterThan(0);
    expect(tapped[tapped.length - 1]).toBeNull();
    expect(answered(seen)).toEqual([202]);
  } finally {
    fleet(["set", LIMITED, "hold=none"]);
  }
});

test("aChipSendsItsWord", async ({ fresh }, info) => {
  test.setTimeout(LONG_TEST_MS);
  const { page, seen } = await ownDevice(fresh, 0);
  await openChat(page, PROSE);
  const chips = page.getByTestId("chips"), composer = page.getByTestId("composer");
  // The session asks a yes/no question, in words of this project's own, and a pass pages it: the chat's newest message.
  const asked = "Shall I run the evaluation again, " + info.project.name + "?";
  later(PROSE, asked, { unposted: true });
  scan();
  await expect(page.locator(AGENTS).filter({ hasText: asked }).last()).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(chips).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(page.getByTestId("chip")).toHaveText(["Yes", "No"]);
  // The chips are gone while the composer holds text, and back once it holds none.
  await composer.fill("x");
  await expect(chips).toHaveCount(0);
  await composer.fill("");
  await expect(chips).toBeVisible();

  const typed = typedIn(PROSE);
  const newest = (await agentIds(page)).at(-1);
  await page.locator('[data-testid="chip"][data-word="Yes"]').click();
  await expect.poll(() => answered(seen), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  const tapped = await taps(page);
  expect(tapped, "the one tap, and the question the document listed at it").toEqual([newest]);
  expect(posted(seen)).toEqual([expect.objectContaining({ text: "Yes", shown_message_id: tapped[0] })]);
  // The word is typed into the session, whose reply asks nothing with a yes or a no: the chips are gone.
  await typedOnce(PROSE, typed, "> Yes");
  await expect(chips).toHaveCount(0, { timeout: REPLY_WAIT_MS });
});

test("aConfirmedCommandKeepsItsIdAndItsFirstTapsValue", async ({ fresh, guard }, info) => {
  test.setTimeout(LONG_TEST_MS);
  const { page, seen } = await ownDevice(fresh, HOLD_S);
  await openChat(page, PROSE);
  const typed = typedIn(PROSE);
  const confirm = page.getByTestId("confirm"), composer = page.getByTestId("composer");

  // hera asks whether the text goes as a command, and binds nothing. Cancel sends nothing, and the composer keeps the text.
  await say(page, COMMAND);
  await expect(confirm).toHaveAttribute("data-prompt", "command");
  await expect(page.getByTestId("confirm-question")).toHaveText("Send as a command?");
  await expect.poll(() => answered(seen)).toEqual([422]);
  await page.getByTestId("confirm-cancel").click();
  await expect(confirm).toHaveCount(0);
  await expect(composer).toHaveValue(COMMAND);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(posted(seen)).toHaveLength(1);

  // Sent again from the composer, a new tap; and while hera's question stands, the session says more.
  await page.getByTestId("send").click();
  await expect(confirm).toHaveAttribute("data-prompt", "command");
  await expect.poll(() => answered(seen)).toEqual([422, 422]);
  const more = "One more thing, " + info.project.name + "?";
  const saying = laterSoon(PROSE, more);
  await expect(page.locator(AGENTS).filter({ hasText: more }).last()).toBeVisible({ timeout: ROW_WAIT_MS });
  await saying;
  // The confirmation's Send is no tap of the list's: the message goes again under its id, as a command, with what
  // its own tap took, which is no longer the newest agent message that the document lists.
  await page.getByTestId("confirm-send").click();
  // Undo first, inside the hold: between hera's 202 and the press stands the reading of the hold's id and nothing
  // else, so that no load on the machine lets the hold's 5 s run out and the command be typed into the pane. hera
  // cancels the hold; what was sent is read after.
  const hold = await holdOf(seen, "/messages", 3);
  await page.getByTestId("strip-undo").click();
  await cancelled(seen, hold);
  await expect.poll(() => answered(seen), { timeout: WRITE_WAIT_MS }).toEqual([422, 422, 202]);
  const [, asked, confirmed] = posted(seen);
  const tapped = await taps(page);
  expect(tapped).toHaveLength(2);
  expect(member(asked, "shown_message_id")).toBe(tapped[1]);
  expect(confirmed).toEqual(expect.objectContaining({
    message_id: member(asked, "message_id"), text: COMMAND, as_command: true, shown_message_id: member(asked, "shown_message_id"),
  }));
  expect(member(asked, "as_command")).toBe(false);
  expect((await agentIds(page)).at(-1), "the newest agent message in the document by then").not.toBe(tapped[1]);

  // The text is the composer's again, and nothing of it reaches the pane.
  await expect(composer).toHaveValue(COMMAND);
  await page.waitForTimeout(AFTER_UNDO_MS);
  expect(typedIn(PROSE), "nothing was typed into dev-prose's pane").toEqual(typed);
  // hera's two 422s are the test's own doing.
  expect(takeLines(guard, UNPROCESSABLE_LINE)).toBe(2);
});

test("aStewardsControlAsksWithItsEffect", async ({ fresh, guard }) => {
  const { page, seen } = await ownDevice(fresh, 0);
  await open(page, rowOf(page, STEWARD_QUESTION));
  await chatFromTheMenu(page);
  const typed = typedIn(STEWARD_PANE);
  const confirm = page.getByTestId("confirm"), composer = page.getByTestId("composer");
  // A steward's control is asked about by what it does.
  await say(page, CONTROL);
  await expect(confirm).toHaveAttribute("data-prompt", "control");
  await expect(page.getByTestId("confirm-question")).toHaveText(/^Confirm: pause dev-steward/);
  await expect.poll(() => answered(seen)).toEqual([422]);
  // It is never confirmed here: the steward stays as the specs after this one need it.
  await page.getByTestId("confirm-cancel").click();
  await expect(confirm).toHaveCount(0);
  await expect(composer).toHaveValue(CONTROL);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(posted(seen)).toHaveLength(1);
  expect(typedIn(STEWARD_PANE), "nothing was typed into the steward's pane").toEqual(typed);
  // hera's 422 is the test's own doing.
  expect(takeLines(guard, UNPROCESSABLE_LINE)).toBe(1);
});

test("aPersonalChatsDraftSurvivesAReload", async ({ fresh }) => {
  openForm(MENU);
  const { page } = await ownDevice(fresh, 0);
  await openSessionChat(page, MENU);
  const composer = page.getByTestId("composer");
  const id = (await page.getByTestId("chat").getAttribute("data-item")) ?? "";
  // The records of the store of drafts, each with its key, and everything else the page keeps, as one text.
  const kept = async (): Promise<{ drafts: unknown[]; rest: string }> => {
    const all: unknown = JSON.parse(await dump(page));
    const stores = member(all, "stores"), drafts = member(stores, "drafts");
    if (typeof all !== "object" || all === null || typeof stores !== "object" || stores === null || !Array.isArray(drafts))
      throw new Error("the dump names no store drafts");
    const records: unknown[] = drafts;
    return { drafts: records, rest: JSON.stringify({ ...all, stores: { ...stores, drafts: [] } }) };
  };
  const ofTheChat = async (): Promise<unknown[]> => (await kept()).drafts.filter((one) => String(member(one, "key")).includes(id));

  await composer.fill(DRAFT);
  await expect.poll(ofTheChat, "the draft is stored").toEqual([{ key: "draft:" + id, value: DRAFT }]);
  await paced(page);
  await page.reload();
  await expect(listed(page)).toBeVisible({ timeout: LIVE_WAIT_MS });
  await expect(composer).toHaveValue(DRAFT);
  // The page keeps the text under the chat's draft, and nowhere else.
  const after = await kept();
  expect(after.drafts.filter((one) => JSON.stringify(one).includes(DRAFT))).toEqual([{ key: "draft:" + id, value: DRAFT }]);
  expect(after.rest).not.toContain(DRAFT);
  // The composer emptied, the store holds no record of the chat.
  await composer.fill("");
  await expect.poll(ofTheChat, "the draft is gone from the store").toEqual([]);
});

test("theKeysOfAChat", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a keyboard");
  test.setTimeout(LONG_TEST_MS);
  openForm(MENU);
  const { page, seen } = await ownDevice(fresh, HOLD_S);
  const menu = await openMenusChat(page);
  const pane = menusPane();
  const lines = await recordLines(page);
  // The newest agent message that the document lists now, null for none: what a message sent now names. The session
  // is at its menu throughout, and says nothing.
  const shown = async (): Promise<string | null> => (await agentIds(page)).at(-1) ?? null;
  const chat = page.getByTestId("chat"), item = page.getByTestId("item"), composer = page.getByTestId("composer"), line = page.getByTestId("strip-line");
  const sendKey = info.project.name.startsWith("chromium") ? "Control+Enter" : "Meta+Enter";
  const sendAndNextKey = info.project.name.startsWith("chromium") ? "Control+Shift+Enter" : "Meta+Shift+Enter";

  // A digit and Y answer no question pinned over the composer.
  await page.waitForTimeout(HAND_MS);
  await page.keyboard.press("1");
  await page.keyboard.press("y");
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(itemWrites(seen), "no key answered the pinned question").toEqual([]);
  await expect(pinnedOf(page, menu)).toHaveAttribute("data-bar", "options");

  // C puts the focus in the composer, where J is a letter of the draft, and Escape takes the focus out.
  await page.keyboard.press("c");
  await expect(composer).toBeFocused();
  await page.keyboard.press("j");
  await expect(composer).toHaveValue("j");
  await expect(chat).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(composer).not.toBeFocused();
  await expect(chat).toBeVisible();

  // With text in the composer, Cmd-Return, and Ctrl-Return as it does, sends one message.
  const sent = "The send key sends this, " + info.project.name + ".";
  await composer.fill(sent);
  const atTheFirst = await shown();
  await page.keyboard.press(sendKey);
  await expect(line).toHaveText("Message to " + MENU);
  await expect.poll(() => answered(seen), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  const first = String(member(posted(seen)[0], "message_id"));
  expect(posted(seen)).toEqual([expect.objectContaining({ text: sent, shown_message_id: atTheFirst })]);
  // After its hold the message is not sent, the session being at its menu, and the chat is in the stream.
  await expect(message(page, first).getByTestId("delivery-line")).toHaveText(NOT_SENT_AT_A_MENU, { timeout: RECORDED_WAIT_MS });
  await expect(chatRow(page, MENU)).toBeVisible({ timeout: RECORDED_WAIT_MS });
  expect(posted(seen), "one press sent one message").toHaveLength(1);

  // With the composer empty and unfocused, E is Done for now, held with its Undo, and leaves the chat; Z brings the
  // chat's row back. After a send the bottom offers Next until the composer changes.
  await composer.fill("x");
  await composer.fill("");
  await page.keyboard.press("Escape");
  await expect(composer).not.toBeFocused();
  await expect(chat).toHaveAttribute("data-bottom", "doneForNow", { timeout: RECORDED_WAIT_MS });
  await waitedOut(page, SETTLE_MS);
  await page.keyboard.press("e");
  // Z first, inside the hold: between hera's 202 and the key stand the reading of the hold's id, the row's leaving,
  // which is given a time well inside the hold, and a hand's time, so that no load on the machine lets the hold's
  // 5 s run out before the Undo. What the strip read while the hold ran is the recorder's (recordLines), and where
  // the screen went is read after.
  const done = await holdOf(seen, "/done", 1);
  await expect(chatRow(page, MENU), "the chat's row has left the list, inside the hold").toHaveCount(0, { timeout: LEFT_IN_HOLD_MS });
  await page.waitForTimeout(HAND_MS);
  await page.keyboard.press("z");
  await cancelled(seen, done);
  expect(await lines.strip(), "the strip's lines, each with whether Undo stood beside it").toContainEqual(["Done for now \u00B7 " + MENU, true]);
  await expect(chat).toHaveCount(0);
  await expect(item).toHaveAttribute("data-item", menu);
  await expect(chatRow(page, MENU)).toBeVisible({ timeout: WRITE_WAIT_MS });

  // With text in the composer, Cmd-Shift-Return sends, and the screen goes on once hera holds the message: here
  // back to the item that the chat was opened over.
  await chatFromTheMenu(page);
  const last = "The send-and-next key sends this, " + info.project.name + ".";
  await composer.fill(last);
  const atTheLast = await shown();
  await page.keyboard.press(sendAndNextKey);
  await expect.poll(() => answered(seen), { timeout: WRITE_WAIT_MS }).toEqual([202, 202]);
  await expect(chat).toHaveCount(0);
  await expect(item).toHaveAttribute("data-item", menu);
  expect(posted(seen)[1]).toEqual(expect.objectContaining({ text: last, shown_message_id: atTheLast }));
  expect(posted(seen)).toHaveLength(2);
  // Once the second hold is over nothing was typed into the pane, where the menu still stands.
  await expect(page.getByTestId("strip-undo")).toHaveCount(0, { timeout: RECORDED_WAIT_MS });
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(paneText(MENU), "nothing was typed into dev-menu's pane: its menu stands as it stood").toBe(pane);
  expect(itemWrites(seen), "nothing was written to an item").toEqual([]);
});

test("anUndoOfAHeldChatReturnsToItsItem", async ({ fresh }) => {
  openForm(MENU);
  const { page, seen } = await ownDevice(fresh, HOLD_S);
  const pane = menusPane();
  const id = await openItem(page, MENU);
  // Chat about this is held, and the session's chat is pushed over the item once hera has taken it.
  await page.getByTestId("escape-chat").click();
  await expect(page.getByTestId("strip-line")).toHaveText("Chat \u00B7 " + MENU);
  await expect(page.getByTestId("chat")).toHaveAttribute("data-item", /^chat:[0-9a-f]{8}-\d+$/, { timeout: WRITE_WAIT_MS });
  const hold = await holdOf(seen, "/chat", 1);
  // Undo inside the hold: the item's screen is back, its question open, and the pane as it was.
  await page.getByTestId("strip-undo").click();
  await expect(page.getByTestId("chat")).toHaveCount(0, { timeout: WRITE_WAIT_MS });
  await expect(page.getByTestId("item")).toHaveAttribute("data-item", id);
  await expect(page.getByTestId("item")).toHaveAttribute("data-bar", "options");
  await cancelled(seen, hold);
  await page.waitForTimeout(AFTER_UNDO_MS);
  expect(paneText(MENU), "nothing was typed into dev-menu's pane: its menu stands as it stood").toBe(pane);
});

// The pre-flight ruling D16: Done for now from the stream is a row's write, which E makes only with the focus
// inside the selected row and the row in view; with the focus elsewhere E selects, and writes nothing.
test("eOnAChatsRowIsDoneForNowOnlyWithTheFocusInsideIt", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a keyboard");
  const { page, seen } = await ownDevice(fresh, HOLD_S);
  const chat = chatRow(page, PROSE), control = chat.getByTestId("row-open"), selected = page.locator('[data-testid="row"][data-selected="true"]');
  await expect(chat).toBeVisible({ timeout: ROW_WAIT_MS });
  const id = (await chat.getAttribute("data-item")) ?? "";
  // J until the chat's row is the selected one, which gives it the focus.
  const rows = await page.getByTestId("row").count();
  for (let presses = 0; presses < rows; presses += 1) {
    if ((await selected.count()) === 1 && (await selected.getAttribute("data-item")) === id) break;
    await page.keyboard.press("j");
  }
  await expect(rowOf(page, id)).toHaveAttribute("data-selected", "true");
  await expect(control).toBeFocused();

  // The focus on the Filter's button, outside every row: E only selects, the row has the focus again, and nothing is sent.
  await page.getByTestId("filter-open").focus();
  await expect(rowOf(page, id)).toHaveAttribute("data-selected", "true");
  await page.keyboard.press("e");
  await expect(control).toBeFocused();
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(dones(seen), "E with the focus outside the row sent no Done for now").toEqual([]);

  // With the focus inside the row, and the row in view, E is Done for now: one request, held, with its Undo.
  await page.keyboard.press("e");
  await expect(page.getByTestId("strip-line")).toHaveText("Done for now \u00B7 " + PROSE);
  await expect(page.getByTestId("strip-undo")).toBeVisible();
  const hold = await holdOf(seen, "/done", 1);
  expect(seen.responses("POST", "/done").map((answer) => answer.status)).toEqual([202]);
  await expect(rowOf(page, id), "the chat's row has left the list").toHaveCount(0, { timeout: WRITE_WAIT_MS });
  // Undo brings the row back.
  await page.getByTestId("strip-undo").click();
  await cancelled(seen, hold);
  await expect(rowOf(page, id)).toBeVisible({ timeout: WRITE_WAIT_MS });
  expect(dones(seen), "one press sent one Done for now").toHaveLength(1);
});

// The pre-flight ruling's F3, as the fix wave widened it (W11, W21): while John writes, a press on a control of the
// chat's bottom, or on a write control of its list, is taken by that control. The composer has the focus, so the
// question pinned over it is collapsed; a mouse press on a button takes the focus from the composer, and were
// writing to end at that blur, the panel would open out a frame later, the bottom grow, the list move and its
// controls wait, all between the press's down and its up: the press would be taken by nothing. So each press here
// is HELD, the mouse down for HELD_PRESS_MS at the box read before it, and the panel is read between the down and
// the up. Each case runs on a device of its own, in the desktop projects, which have a mouse.

// A press held on `on`, where it stood before the press: the mouse moved to the middle of its box, down, held for
// HELD_PRESS_MS, and up at the same point. What `data-collapsed` says of `panel` between the down and the up is
// given back, read once: `true` while the panel is collapsed, null once it is whole.
async function heldPress(page: Page, on: Locator, panel: Locator): Promise<string | null> {
  const at = await box(on);
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await page.mouse.down();
  try {
    await page.waitForTimeout(HELD_PRESS_MS);
    return await panel.getAttribute("data-collapsed");
  } finally {
    await page.mouse.up();
  }
}

// John writes in the chat on screen, under the question pinned for the item `id`: the composer takes the focus by
// a click, the panel is collapsed, the list stands at its end, and the bottom's wait for that collapse is over.
// The pinned panel.
async function writesUnder(page: Page, id: string): Promise<Locator> {
  const chat = page.getByTestId("chat"), composer = page.getByTestId("composer"), panel = pinnedOf(page, id);
  await composer.click();
  await expect(composer).toBeFocused();
  await expect(chat).toHaveAttribute("data-writing", "true");
  await expect(panel).toHaveAttribute("data-collapsed", "true");
  await expect(page.getByTestId("chat-list")).toHaveAttribute("data-at-end", "true");
  await waitedOut(page, SETTLE_MS);
  return panel;
}

test("aHeldPressOnACollapsedPanelsOptionAnswersItWhileJohnWrites", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a mouse");
  test.setTimeout(LONG_TEST_MS);
  openForm(MENU);
  const { page, seen } = await ownDevice(fresh, 0);
  const menu = await openMenusChat(page);
  const panel = await writesUnder(page, menu);

  const collapsed = await heldPress(page, pinnedOption(page, menu, "1"), panel);
  await expect.poll(() => seen.responses("POST", "/answer").map((answer) => answer.status), { message: "the held press answered", timeout: WRITE_WAIT_MS }).toEqual([202]);
  expect(collapsed, "the panel was collapsed still between the press's down and its up").toBe("true");
  expect(seen.bodies("POST", "/answer").map((body) => [member(body, "choice"), member(body, "path")])).toEqual([["1", "screen"]]);
  // The session took the answer in its pane, once: it has left its menu and says what it took.
  await expect.poll(() => paneText(MENU), { message: "dev-menu's pane has left its menu", timeout: RECORDED_WAIT_MS }).not.toContain(MENU_OPEN);
  await paneHolds(MENU, STRICT_TAKEN);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(itemWrites(seen), "one press, one write").toHaveLength(1);
  expect(times(paneText(MENU), STRICT_TAKEN), "the pane says once what it took").toBe(1);
});

test("aHeldPressOnAChipSendsItOnceWhileJohnWrites", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a mouse");
  test.setTimeout(LONG_TEST_MS);
  // The session asks a yes/no question, which a pass pages into its chat: hera's chips. Then it declares a question
  // of another kind, a poll, which is pinned over the composer of its chat and adds no message to the chat, so
  // that the chat's newest message is the yes/no question still. The declared ask ends with no question mark, so
  // that no pass pages it as a prose question of its own.
  const asked = "Shall I hold this press down, " + info.project.name + "?";
  later(PROSE, asked, { unposted: true });
  scan();
  const { page, seen } = await ownDevice(fresh, 0);
  await expect(chatRow(page, PROSE)).toBeVisible({ timeout: ROW_WAIT_MS });
  const poll = "ask:" + declare(PROSE, ["--ask", "Which lane is read while the press is held, " + info.project.name + ".", "--option", "A|The first", "--option", "B|The second"]);
  scan();
  await openChat(page, PROSE);
  await expect(page.locator(AGENTS).filter({ hasText: asked }).last()).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(pinnedOf(page, poll)).toBeVisible({ timeout: ROW_WAIT_MS });
  // The session's pane asks the yes/no question no more, and the pass after the declaration found it gone: at
  // the tick that reads that pass hera takes the chat out of the stream, as for a question answered in the pane
  // (gateway/agent_inbox/withdrawal.py, the rule of a question gone), and the bottom offers Next where it offered
  // Done for now. That is a move of the bottom at a time of hera's own, after which the chips wait: it is awaited
  // before the press, so that the press meets no move but one it would cause itself (seen once without this: the
  // move fell inside the press, and the chip took nothing, as it must). The chips stay, the chat's newest message
  // being the yes/no question still.
  await expect(page.getByTestId("chat"), "the chat has left the stream").toHaveAttribute("data-bottom", "next", { timeout: ROW_WAIT_MS });
  await expect(page.getByTestId("chip")).toHaveText(["Yes", "No"]);
  const panel = await writesUnder(page, poll);

  const typed = typedIn(PROSE);
  const newest = (await agentIds(page)).at(-1);
  const collapsed = await heldPress(page, page.locator('[data-testid="chip"][data-word="Yes"]'), panel);
  await expect.poll(() => answered(seen), { message: "the held press sent the chip's word", timeout: WRITE_WAIT_MS }).toEqual([202]);
  expect(collapsed, "the panel was collapsed still between the press's down and its up").toBe("true");
  expect(posted(seen)).toEqual([expect.objectContaining({ text: "Yes", shown_message_id: newest })]);
  expect(await taps(page), "the one tap, and the question the document listed at it").toEqual([newest]);
  // The word is typed into the session, once.
  await typedOnce(PROSE, typed, "> Yes");
  expect(posted(seen), "one press, one message").toHaveLength(1);
  expect(itemWrites(seen), "nothing was written to the pinned question").toEqual([]);
  // The session has said more since it declared its question, so the declaration ends by hera's own rule, and the
  // question leaves the chat's bottom or stands there resolved: the test leaves no question of its own open.
  await expect.poll(() => pinnedOf(page, poll).evaluateAll((panels) => (panels.length === 0 ? "gone" : panels[0]?.getAttribute("data-bar") ?? "none")),
    { message: "the declared question has left, or is resolved", timeout: ROW_WAIT_MS }).toMatch(/^(?:resolved|gone)$/);
  // And the session's reply to the word has brought the chat back into the stream, for the tests that open it from its row.
  await expect(chatRow(page, PROSE), "the chat is a row of the stream again").toBeVisible({ timeout: ROW_WAIT_MS });
});

test("aHeldPressOnSendAgainResendsWhileJohnWrites", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a mouse");
  test.setTimeout(LONG_TEST_MS);
  openForm(MENU);
  const { page, seen } = await ownDevice(fresh, 0);
  const menu = await openMenusChat(page);
  // A message of John's that was not sent at the menu, offering Send again: his newest, where the chat holds one
  // and it stands in the list's box, as after the tests before this one; a run of this test alone sends its own.
  const kept = own(page);
  const stands = (await kept.getByTestId("send-again").count()) === 1 && (await kept.getByTestId("delivery-line").allTextContents())[0] === NOT_SENT_AT_A_MENU;
  const first = stands ? (await kept.getAttribute("data-message-id")) ?? "" : await saidAtTheMenu(page, seen);
  const before = posted(seen).length;
  const panel = await writesUnder(page, menu);
  const again = message(page, first).getByTestId("send-again");
  await expect(again).toBeInViewport();
  await expect(again, "Send again takes a press").toBeEnabled();
  const pane = menusPane();

  const collapsed = await heldPress(page, again, panel);
  await expect.poll(() => seen.responses("POST", "/resend").map((answer) => answer.status), { message: "the held press sent again", timeout: WRITE_WAIT_MS }).toEqual([202]);
  expect(collapsed, "the panel was collapsed still between the press's down and its up").toBe("true");
  const tapped = await taps(page);
  expect(resent(seen)).toEqual([{ resend_id: expect.any(String), hold_ms: 0, shown_message_id: tapped.at(-1) ?? null }]);
  // The session is at its menu still: hera holds the new message as it held the first, and nothing is typed.
  const second = String(member(resent(seen)[0], "resend_id"));
  await expect(message(page, second).getByTestId("delivery-line")).toHaveText(NOT_SENT_AT_A_MENU, { timeout: RECORDED_WAIT_MS });
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(resent(seen), "one press, one Send again").toHaveLength(1);
  expect(posted(seen), "and no message beside it").toHaveLength(before);
  expect(paneText(MENU), "nothing was typed into dev-menu's pane: its menu stands as it stood").toBe(pane);
});

test("aHeldPressOnAMessagesUndoUndoesItWhileJohnWrites", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a mouse");
  test.setTimeout(LONG_TEST_MS);
  openForm(MENU);
  const { page, seen } = await ownDevice(fresh, HOLD_S);
  const menu = await openMenusChat(page);
  const panel = await writesUnder(page, menu);
  const pane = menusPane();
  const composer = page.getByTestId("composer");
  const sendKey = info.project.name.startsWith("chromium") ? "Control+Enter" : "Meta+Enter";

  // Sent by the key, so that the focus stays in the composer: the message is held, with its Undo under it.
  const text = "Taken back by a held press, " + info.project.name + ".";
  await composer.fill(text);
  await page.keyboard.press(sendKey);
  // The Undo first, inside the hold: between hera's 202 and the press stand the hold's id and the control's own
  // wait, and nothing else.
  const hold = await holdOf(seen, "/messages", 1);
  const id = String(member(posted(seen)[0], "message_id"));
  const undo = message(page, id).getByTestId("message-undo");
  await expect(undo, "the message's Undo takes a press").toBeEnabled();
  const collapsed = await heldPress(page, undo, panel);
  await cancelled(seen, hold);
  expect(collapsed, "the panel was collapsed still between the press's down and its up").toBe("true");
  await expect(composer, "the text is the composer's again").toHaveValue(text);
  // Once the hold would have ended, nothing was typed, and the one message was never sent again.
  await page.waitForTimeout(AFTER_UNDO_MS);
  expect(paneText(MENU), "nothing was typed into dev-menu's pane: its menu stands as it stood").toBe(pane);
  expect(seen.paths("DELETE").filter((path) => path.startsWith("/v1/holds/")), "one press, one Undo").toEqual(["/v1/holds/" + hold]);
  expect(posted(seen), "one message, undone").toHaveLength(1);
});
