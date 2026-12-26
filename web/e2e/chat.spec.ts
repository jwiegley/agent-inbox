// The runbook's dialog run, its rows that are the chat's own (the native
// app's runbook (tag native-final): "Phase 2A's dialog run", rows 7 to 11),
// against the fixture fleet, in both engines: a prose question's chat, a message sent in it and the reply that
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
// by that control. And last, the parity pass's Task 24: the menu of the
// chat's bar, More, whose Copy id copies the chat's id; and, by John's J60,
// a menu of seven options pinned over the composer, answered from More
// options. And its Task 31, case 46 of the reviews' list: neither menu of a
// chat, its row's in the stream nor its bar's, offers Not a question. And
// its Task 32: case 38, Chat from a row while hera is slow to answer, which
// pushes no chat once John has opened another row or gone to Settings; and
// what the ruling D16 still owed a browser, Done for now by the trailing
// swipe on a chat's row and by the full swipe. And its Task 34, what W3 left
// to a browser: under the page's stopped clock, a chip and a pinned option
// take no tap for the settle time after the bottom changed.
// web/README.md, "The W3 runbook rows", names the row each test stands for.
//
// The run has one fleet, which the four projects use one after another, and
// what one test sent stays sent. So each test asks for what it needs first,
// asserts requests, ids and hera's lines and never a chat's whole content,
// and ends with its own write settled: undone inside its hold, held by hera
// with nothing typed, or typed and seen in the pane. Each runs under no hold,
// unless it undoes, and on a device of its own (ownDevice).
//
// What the file types and leaves, in a project (web/README.md, "A whole run
// with W3 in it"). Typed operations: eleven to fourteen in a phone project
// and seventeen to twenty in a desktop one, as its three sends that hera
// refuses with a 422 are counted or not; the four more of a desktop project
// are the held presses, an answer of dev-menu's menu, a chip's word, a Send
// again and a message that is undone. Into dev-prose's pane three lines are
// typed, row 7's message, row 8's and the chip's word, and in a desktop
// project the held chip's word besides; into dev-menu's pane one, row 10's
// Send again. Row 8 sets dev-prose to queue and ends the queue itself, so
// that its message has the session's reply as row 7's has.
// The last test, the menu of seven, types one more: the sixth option, into
// dev-menu's pane, and then brings dev-menu back to its own menu.
// The parity pass's two cases of Task 32 type nothing: two Done for nows,
// each undone inside its hold, and three Chats that open dev-prose's chat
// and are no holds. A run of the swipe's case alone first writes one message
// in dev-menu's chat, which hera holds unsent at the session's menu.
// Its case of Task 34, the bottom's wait, types one line in every project:
// a chip's word, into dev-prose's pane.
// Since J210 a reply made in a chat that was opened from its row parks the
// chat and the pane goes on (src/core/chat/goOn.ts, `repliesPark`;
// e2e/chats-move-on.spec.ts holds it): rows 7 and 8 and the confirmed
// command send from dev-prose's row, and read the chat again from the row
// that the reply brings back, or by its link, and after the command's Undo
// from the row that hera's cancel brings back (CC-181). The cases of
// dev-menu's chat open it
// over the menu's item, where nothing parks and a Send stays.
// It leaves dev-menu at an open menu, with messages of John's held in its
// chat under their Send again; dev-prose's chat in the stream; dev-limited's
// chat out of it and no hold on that session; the steward's question open;
// and no declared question of its own, the held chip's poll having ended
// with the session's reply.
import type { Locator, Page, Request } from "@playwright/test";
import { REST_MS } from "../src/core/stream/stillness";
import { SWIPE_BUTTON_PX } from "../src/core/stream/swipe";
import { isUuid } from "../src/core/wire/ids";
import { formatWireTime, parseWireTime } from "../src/core/wire/time";
import { expect, LIVE_WAIT_MS, paced, takeLines, test, UNAVAILABLE_LINE } from "./fixtures";
import { openSettings, SYNCS, takeSettingsReports, toTheStream } from "./support/appPage";
import { agentIds, agentsAfter, answered, box, chatRow, linkOfTheChat, message, openChat, openChatByLink, openSessionChat, own, ownDevice, pinnedOf, pinnedOption, posted, recordLines, reopened, REPLY_WAIT_MS, resent, rowLeft, said, say, taps } from "./support/chat";
import { readEnv } from "./support/env";
import {
  answerMenuInThePane, declare, fleet, later, laterSoon, MENU_OPEN, menuOf, openForm, paneHolds, paneText, queueOff, queueOn, scan, settleMenu, STEWARD_QUESTION, STRICT_TAKEN, times, typedIn,
  typedOnce,
} from "./support/fleet";
import {
  ACT_WAIT_MS, alter, backToTheStream, cancelled, dump, FRAMES_MS, HAND_MS, HOLD_S, itemWrites, letPass, LIST_SETTLE_MS, member, middleOf, noticeSaid, open, openByLink, openItem, question,
  RECORDED_WAIT_MS, ROW_WAIT_MS, rowButton, rowOf, saidBy, setVisibility, SETTLE_MS, standInClipboard, stopClock, swipe, waitedOut, WRITE_WAIT_MS,
} from "./support/page";
import type { Watched } from "./support/page";
import { holdBack } from "./support/parity";

// The sessions of the fleet that these tests chat with, by their titles, and the pane of the steward's.
const PROSE = "dev-prose";
const MENU = "dev-menu";
const LIMITED = "dev-limited";
const STEWARD_PANE = "conductor-dev-steward";

// What John writes: row 7's message, row 8's, row 9's, the first message of an empty chat, a command, a steward's control, and a draft.
const ROW7_TEXT = "Append speed matters more here.";
const ROW8_TEXT = "Keep the buffered path while you work.";
const ROW9_TEXT = "Which policy did the last run use?";
const EMPTY_TEXT = "Are you there?";
const COMMAND = "/status";
const CONTROL = "pause";
const DRAFT = "half a thought, kept";
// The reasons of the holds that make dev-limited's notices: row 11's, as the runbook has it, and the empty chat's own.
const REFUSED_TEXT = "A message that hera refuses";
const ROW11_REASON = "the composer holds a draft";
const EMPTY_REASON = "the composer holds a second draft";

// hera's lines under a message (C11.4), each as hera composed it: for one on its way, which is support/chat.ts's
// ON_ITS_WAY; for one that a working session queued; for one that agent-deck refused at a menu; and for one sent by
// the direct route.
const QUEUED_LINE = "Queued; the session is working";
const NOT_SENT_AT_A_MENU = "Not sent: a menu or a draft is open in the session";
const SENT_NO_REPLY = "Sent; no reply matched yet";
// hera's line under a message to a session that the fleet only lists: the stand-in for agent-deck has no pane to
// type into and refuses the send in words that do not say so, and hera holds the message as one that may have landed.
const HELD_UNCERTAIN = "Held: input may have landed; check the session";
// The browser's own line in the console for hera's 422, which a message that needs a confirmation is answered with.
const UNPROCESSABLE_LINE = "Failed to load resource: the server responded with a status of 422 (Unprocessable Content)";

// The least weight of type that reads as bold.
const BOLD = 600;
// How long a test looks for a request that must not have gone.
const NOTHING_SENT_MS = 2_000;
// How long after an Undo a pane is read again: longer than the hold that was undone.
const AFTER_UNDO_MS = 8_000;
// How long a row has to leave the list while the hold that took it out still runs: with a hand's time after it,
// well inside the 5 s of a test that undoes (HOLD_S).
const LEFT_IN_HOLD_MS = 2_000;
// A test that waits for the fleet more than once: a pass, a hold's end, a pane and a reply.
const LONG_TEST_MS = 240_000;
// How long a held press stays down between its down and its up: a hand's press, and several of the frames in which
// the page draws what a blur or a press began. A press that Playwright's `click()` makes is down and up at once,
// before any such drawing, and shows nothing of what a drawing between the two does to the control under it.
const HELD_PRESS_MS = 150;
// How far past one button's width a swipe goes that is to leave its edge's buttons standing, in CSS pixels.
const PAST_A_BUTTON_PX = 28;
// Two entries of a menu, by the words John reads: the mark no chat takes, and the entry every menu holds.
const NOT_A_QUESTION = "Not a question", COPY_ID = "Copy id";

// The agent's messages of the chat's list.
const AGENTS = '[data-testid="message"][data-from="agent"]';
// How long after the first tap of a double tap the second lands, of the page's clock, and how far inside a box a tap is aimed, in CSS pixels.
const DOUBLE_TAP_MS = 150;
const INSIDE_PX = 4;
// Every read of a chat's messages.
const MESSAGES_OF_A_CHAT = "**/v1/chats/*/messages*";
// The folded message of the test's own: an id that no run's log comes to (hera's are `m-` and a seq of its log), an
// hour before hera's oldest, thirteen lines of Markdown, the first longer than any column and ending in a link.
const FOLDED_ID = "m-500000001";
const FOLDED_BEFORE_MS = 3_600_000;
const FOLDED_LABEL = "the archive layouts", FOLDED_HOST = "example.com", FOLDED_ADDRESS = "https://example.com/archive-layouts";
const FOLDED_LEAD = "A line of the test's own that is longer than any column of the page, so that its end is cut where the column ends. ".repeat(4) + "See ";
const FOLDED_FIRST = FOLDED_LEAD + FOLDED_LABEL + ".";
const FOLDED_TEXT = [FOLDED_LEAD + "[" + FOLDED_LABEL + "](" + FOLDED_ADDRESS + ").", ...Array.from({ length: 12 }, (_, at) => "Line " + String(at + 2) + " of thirteen.")].join("\n\n");

// The chat's screen once a page of its messages has come.
function listed(page: Page): Locator {
  return page.locator('[data-testid="chat"][data-listed="true"]');
}

// The question pinned over the composer for the item `id`, and its option of the key `key`.
// The mouse leaves the chat's bottom, for the head of its list. Since 2026-12-04 the bottom takes the rule of the
// resting pointer (src/core/chat/ground.ts, held by e2e/chat-rests.spec.ts): what hera's word changes there by no
// act of his, as a declared question that ends by hera's own rule, is held back while a mouse rests on the ground
// of that change, as it may where a test has just clicked. A test that then waits for such a word to show moves
// the mouse off that ground first, as a man does who looks for what comes next. What his own answer brings needs
// none of it: the line a question resolves on after he answered by it, and what becomes of the chips after he sent
// a word by one, come under the mouse left where it pressed (row 10, the chip's case, and the case after row 10).
// Nothing in a phone project: on a device that says nothing of it hovers, no pointer rests, whatever a test's
// click is made of.
//
// The screen may be another by then. A reply made in a chat that stands in the pass parks the chat and takes the
// screen on (J210), since J223 (John's word of 2026-12-14) to the list's top row, a question's own screen where the
// list has a question: until then the row under the chat was shown, another chat's as the fleet's list stands, and
// these cases read its list. The mouse leaves for the head of whichever screen stands, the chat's list or the item.
async function mouseLeavesTheBottom(page: Page): Promise<void> {
  if (test.info().project.name.endsWith("-phone")) return;
  const head = await box(page.getByTestId("chat-list").or(page.getByTestId("item")).first());
  await page.mouse.move(head.x + head.width / 2, head.y + 24);
}

// The paths of the Done for nows that the context's pages sent so far.
function dones(seen: Watched): string[] {
  return seen.paths("POST").filter((path) => path.endsWith("/done"));
}

// The id that hera's answer to the context's `count`th write to a path that ends with `pathEnds` gives its hold, once that answer has come.
async function holdOf(seen: Watched, pathEnds: string, count: number): Promise<string> {
  await expect.poll(() => seen.responses("POST", pathEnds).length, { timeout: WRITE_WAIT_MS }).toBeGreaterThanOrEqual(count);
  return String(member(seen.responses("POST", pathEnds)[count - 1]?.json, "hold_id"));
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

// What dev-menu's menu of seven asks (`menuOf("seven")`; `_SEVEN_ASK` of gateway/agent_inbox/devfleet/fleet.py).
const SEVEN_ASKS = "Which lane should the evaluation run first?";

// The id of dev-menu's question once its row reads the seven's question. hera reads the router's store every 5 s
// (TICK_S of gateway/agent_inbox/engine.py), so for as long after `answerMenuInThePane()` and `menuOf("seven")`
// the stream still lists the item of dev-menu's own menu of two, which was just answered in its pane: a device
// that comes live before that tick would take that item's id for the seven's, and find two options pinned and
// then none (the whole run of 2026-11-27, chromium-phone). The row is the seven's once it reads the seven's words.
async function sevenAsked(page: Page): Promise<string> {
  const asked = question(page, MENU);
  await expect(asked.getByTestId("row-line"), "the row of what " + MENU + " asks now: its menu of seven").toHaveText(SEVEN_ASKS, { timeout: ROW_WAIT_MS });
  return (await asked.getAttribute("data-item")) ?? "";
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
  return open(page, page.locator('[data-testid="row"][data-item][data-kind="notice"]').filter({ hasText: reason }).last(), "notice");
}

// A message sent in dev-limited's chat, which is on screen, pushed over the notice `notice`, and the chat then left
// out of the stream, so that the next test finds it so: the message's id. The fleet only lists the session, so
// nothing is typed anywhere, the session never replies, and the message reads hera's line for a send whose outcome
// agent-deck's stand-in leaves open.
//
// A chat that hera had made empty comes into the stream as its first message is sent (C3.4), and is then left by
// Done for now. After a send the bottom offers Next until the composer changes (S7.2), so the composer is written
// in and emptied before the bottom is read, each drawing awaited. A chat that was left for now before stays out of
// the stream whatever John sends in it: only the agent's reply brings such a chat back (S7.3). Its bottom offers
// Next still, and nothing is written for it. `made` says that hera made the chat in this test, so that Done for
// now must come.
async function saidAndLeft(page: Page, seen: Watched, notice: string, made: boolean): Promise<string> {
  const id = await said(page, seen, EMPTY_TEXT);
  await expect(message(page, id).getByTestId("delivery-line")).toHaveText(HELD_UNCERTAIN, { timeout: RECORDED_WAIT_MS });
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

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

test("row7AProseQuestionsChat", async ({ fresh }) => {
  const { page, seen } = await ownDevice(fresh, 0);
  await openChat(page, PROSE);
  const chat = (await page.getByTestId("chat").getAttribute("data-item")) ?? "";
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
  // Since J210 a Send from a chat that was opened from its row parks it, and the pane goes on: the chat's row leaves
  // the list, and hera's line for a message on its way is under no message on screen (the dashboard reads it,
  // fleet.spec.ts). The session's reply brings the chat back as a row; opened from it again, the reply stands
  // after his message.
  expect(member(posted(seen)[0], "park")).toBe(true);
  await rowLeft(page, chat);
  await reopened(page, chat, REPLY_WAIT_MS);
  await expect.poll(() => agentsAfter(page, id), { message: "an agent message joins after John's", timeout: REPLY_WAIT_MS }).toBeGreaterThan(0);
  expect(posted(seen)).toHaveLength(1);
});

// A send that hera refuses with a switch's 503, the answer the test's own: the path's pause for a router that
// changed (C11.1's `router_drift`), as hera words it since J99 (vocab.py's REFUSALS). Its reason reads whole by the
// field, the field keeps the text, and since the pause does not end by itself the reason stands there with Send off,
// in this chat and in the next one opened, before a word is typed.
const DRIFT_REASON = "This cannot be sent from the inbox: the director's router is not approved on hera. Use the session's terminal.";

test("aSendHeraRefusesReadsItsReasonByTheField", async ({ fresh, guard }) => {
  const { page, seen } = await ownDevice(fresh, 0);
  await openChat(page, PROSE);
  const composer = page.getByTestId("composer"), send = page.getByTestId("send"), standing = page.getByTestId("chat-standing");
  await expect(standing).toHaveCount(0);
  await page.route("**/v1/chats/*/messages", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    await route.fulfill({ status: 503, contentType: "application/json",
      body: JSON.stringify({ error: { code: "router_drift", reason: DRIFT_REASON, args: { path: "conductor" }, retry_after_s: null } }) });
  });
  await say(page, REFUSED_TEXT);
  await expect.poll(() => answered(seen), { timeout: WRITE_WAIT_MS }).toEqual([503]);
  // The reason stands by the field, once, and the text is John's still.
  await expect(standing).toHaveText(DRIFT_REASON);
  await expect(standing).toBeVisible();
  await expect(page.getByTestId("chat-line")).toHaveText("");
  await expect(composer).toHaveValue(REFUSED_TEXT);
  // Whole: no part of it is cut at the column's end, at a phone's width too, and it stands right under the field.
  expect(await standing.evaluate((element) => [element.scrollWidth <= element.clientWidth, element.scrollHeight <= element.clientHeight,
    getComputedStyle(element).textOverflow]), "the reason is cut nowhere").toEqual([true, true, "clip"]);
  const field = await box(composer), said = await box(standing);
  expect(said.y - (field.y + field.height), "the reason stands right under the field").toBeLessThan(24);
  expect(said.y + said.height, "the reason is on the screen").toBeLessThanOrEqual(page.viewportSize()?.height ?? 0);
  // Send is off while it stands, and described by it: nothing more goes.
  await expect(send).toBeDisabled();
  await expect(send).toHaveAttribute("aria-describedby", "chat-standing");
  await page.waitForTimeout(NOTHING_SENT_MS);
  await expect(standing).toHaveText(DRIFT_REASON);
  expect(posted(seen)).toHaveLength(1);
  expect(takeLines(guard, UNAVAILABLE_LINE)).toBe(1);
});

// The composer grows with its text as it wraps, and not by line feeds alone (John's item of 2026-11-30: a long line
// showed its second row cut in half on a phone). A line that wraps is shown whole, on as many rows as it takes; past
// six rows the field keeps its height and scrolls in itself; and emptied it is one row again. Nothing is sent.
test("aLongLineGrowsTheComposerAndIsCutNowhere", async ({ fresh, browserName }, info) => {
  const { page, seen } = await ownDevice(fresh, 0);
  await openChat(page, PROSE);
  const composer = page.getByTestId("composer");
  // What the field shows of its text: its rows, and whether its content is taller than its box.
  const shown = (): Promise<{ rows: number; cut: boolean; height: number }> => composer.evaluate((element) => {
    const field = element as HTMLTextAreaElement;
    return { rows: field.rows, cut: field.scrollHeight > field.clientHeight, height: field.getBoundingClientRect().height };
  });
  await expect(composer).toHaveAttribute("rows", "1");
  const one = await shown();
  try {
    // A line that wraps at a phone's width, and at any width once it is said twice: the composer is no wider than a column of reading
    // (--measure, 36rem in the Agenda look), in which the line said four times would be the field's six rows whole.
    const line = "Reply with the single word PONG and nothing else, and say nothing more than that. ";
    await composer.fill(info.project.name.endsWith("-phone") ? line.trim() : line.repeat(2).trim());
    await expect.poll(async () => (await shown()).rows, "the rows of a line that wraps").toBeGreaterThan(1);
    const wrapped = await shown();
    expect([wrapped.rows < 6, wrapped.cut, wrapped.height > one.height], "a wrapped line is whole, on rows of its own: " + JSON.stringify(wrapped)).toEqual([true, false, true]);
    // A line feed is a row as before, beside the rows of what wraps.
    await composer.fill("one\ntwo");
    await expect(composer).toHaveAttribute("rows", "2");
    expect((await shown()).cut).toBe(false);
    // Far more than six rows: the field stops at six, and scrolls in itself.
    await composer.fill(line.repeat(40).trim());
    await expect(composer).toHaveAttribute("rows", "6");
    const full = await shown();
    expect([full.cut, full.height > wrapped.height, full.height < one.height * 6], "six rows, and the rest scrolls: " + JSON.stringify(full)).toEqual([true, true, true]);
    // By what the engine computes for the field, where it computes the field's own scrolling there. Firefox scrolls a
    // textarea by a box of its own inside the field and computes `visible` for the field itself, whatever it does
    // (probed 2026-12-04: the same text, 1,284 px in a box of 147, went to its end by the field's own scroll, by a
    // wheel over it and under a caret put at its end, as in Chromium): there the case failed on the computed word
    // alone, and what the field does is asked instead.
    if (browserName !== "firefox")
      expect(await composer.evaluate((element) => getComputedStyle(element).overflowY), "the field scrolls in itself").toMatch(/^(?:auto|scroll)$/);
    // And by what it does under a mouse, in the desktop projects, Firefox among them: from its start, a wheel over the field moves its text and not the page.
    if (!info.project.name.endsWith("-phone")) {
      await composer.evaluate((element) => { element.scrollTop = 0; });
      const field = await box(composer);
      await page.mouse.move(field.x + field.width / 2, field.y + field.height / 2);
      await page.mouse.wheel(0, 200);
      await expect.poll(() => composer.evaluate((element) => element.scrollTop), "a wheel over the field scrolls its text").toBeGreaterThan(0);
      expect(await page.evaluate(() => [window.scrollY, document.scrollingElement?.scrollTop ?? 0]), "and not the page").toEqual([0, 0]);
    }
    const bottom = await box(page.getByTestId("chat-bottom"));
    expect(bottom.y, "the bottom stands on the screen").toBeGreaterThan(0);
  } finally {
    // The draft is the store's until the composer is emptied.
    await composer.fill("");
  }
  await expect(composer).toHaveAttribute("rows", "1");
  expect((await shown()).height).toBe(one.height);
  expect(posted(seen)).toHaveLength(0);
});

// An undo in the composer takes back what he typed as the engine groups it, and as it did before the composer's rows
// were measured otherwise (CC-218; audit-59's F1). An engine takes a run of typing back at one undo. Chromium ends
// such a run at any change of the page's nodes or of a field's text made while he types: the first form of CC-218's
// measure put a field of its own into the page at each letter and took it out again, and Cmd-Z then took a draft
// back a letter at a press, seventeen presses for the phrase here. The measure now changes the composer's `rows`
// alone (src/ui/chat/composerFit.ts), which ends no run.
//
// What is held is what each engine did at dda5e257, read there in the five projects on 2026-12-19, of a phrase typed
// into an empty composer on a device of the test's own: in Chromium the first undo leaves the phrase's first letter,
// with which the bottom gives up what stands under an empty composer, and the second leaves nothing; in WebKit and
// in Firefox the first leaves nothing. Twice: a phrase of one row; and a draft that wraps over several rows, typed
// straight after, so that the measure counted new rows and the composer grew while the run was open. The chord is
// the platform's own, Cmd with Z on the Mac and Ctrl elsewhere. Nothing is sent, and the composer is left empty.
test("anUndoInTheComposerTakesBackWhatHeTypedAsItDid", async ({ fresh, browserName }) => {
  const { page, seen } = await ownDevice(fresh, 0);
  await openChat(page, PROSE);
  const composer = page.getByTestId("composer");
  // What the composer holds once two readings of it 100 ms apart are the same.
  const held = async (): Promise<string> => {
    for (let last = await composer.inputValue(), turn = 0; turn < 50; turn += 1) {
      await page.waitForTimeout(100);
      const now = await composer.inputValue();
      if (now === last) return now;
      last = now;
    }
    throw new Error("what the composer holds did not come to rest");
  };
  // He types `phrase` into the empty composer and undoes until it is empty again, three times at the most: what it held after each undo.
  // `typed` is asked once the phrase stands, before the first undo.
  const undone = async (phrase: string, typed: () => Promise<void> = async () => undefined): Promise<string[]> => {
    await expect(composer).toHaveValue("");
    await composer.click();
    await expect(composer).toBeFocused();
    await page.keyboard.type(phrase);
    await expect(composer).toHaveValue(phrase);
    await typed();
    const after: string[] = [];
    for (let press = 0; press < 3 && (after.length === 0 || after[after.length - 1] !== ""); press += 1) {
      await page.keyboard.press("ControlOrMeta+z");
      after.push(await held());
    }
    return after;
  };
  // By the engine, as each did at dda5e257.
  const left = (phrase: string): string[] => (browserName === "chromium" ? [phrase.slice(0, 1), ""] : [""]);
  const phrase = "hello world again", wraps = "words of a draft that wraps, ".repeat(8).trim();
  try {
    expect(await undone(phrase), "what each undo left of a phrase of one row").toEqual(left(phrase));
    await expect(composer).toHaveAttribute("rows", "1");
    // A draft that wraps: the rows were counted anew as he typed, and the composer grew by them, before the undo.
    expect(await undone(wraps, async () => {
      expect(Number(await composer.getAttribute("rows")), "the rows of the draft that wraps").toBeGreaterThan(2);
    }), "what each undo left of a draft that wraps").toEqual(left(wraps));
    await expect(composer).toHaveAttribute("rows", "1");
  } finally {
    // The draft is the store's until the composer is emptied.
    await composer.fill("");
  }
  expect(posted(seen)).toHaveLength(0);
});

// At a large type in a narrow pane Send does not lie over the composer (CC-218; audit-59's F2). The composer and
// Send are the one row of a grid. Where that row is narrower than Send and the composer's least together, as in a
// pane beside the list at a root type of 32 pixels, a first column of `minmax(0, 1fr)` was given nothing and Send
// its whole width, over the composer; the column is `1fr`, whose least is what the composer needs, and Send shrinks
// as it did in the flex row the grid took the place of (read at dda5e257: the composer 50 pixels wide, Send beside
// it). Staged as a reader's own type is: the root's size set and the window told that it changed size, at which the
// page reads its type anew. In the two windows audit-59 read, 1024 by 700 and 760 by 600, with a draft of one letter
// and one that fills the composer's rows; in the second the pane leaves the row no width at all, at dda5e257 as
// now, and the two stand beside each other all the same. The desktop projects: a phone has one pane, as wide as its
// window. Nothing is sent.
test("atALargeTypeInANarrowPaneSendDoesNotLieOverTheComposer", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a pane beside the list");
  const { page, seen } = await ownDevice(fresh, 0);
  await openChat(page, PROSE);
  const composer = page.getByTestId("composer"), send = page.getByTestId("send");
  const whole = page.viewportSize();
  const typeOf = (px: string): Promise<void> => page.evaluate((size) => {
    document.documentElement.style.fontSize = size;
    window.dispatchEvent(new Event("resize"));
  }, px);
  try {
    for (const size of [{ width: 1024, height: 700 }, { width: 760, height: 600 }]) {
      await page.setViewportSize(size);
      await typeOf("32px");
      await expect(page.getByTestId("app")).toHaveAttribute("data-type", "large");
      for (const draft of ["x", "a draft that fills the rows of a composer this narrow"]) {
        await composer.fill(draft);
        await expect(composer).toHaveValue(draft);
        await page.waitForTimeout(FRAMES_MS);
        const where = JSON.stringify(size) + ", " + JSON.stringify(draft);
        const field = await box(composer), button = await box(send);
        expect(field.width, "the composer's width: " + where).toBeGreaterThan(0);
        expect(button.x, "Send begins where the composer ends, or after it: " + where).toBeGreaterThanOrEqual(field.x + field.width - 0.5);
      }
      await composer.fill("");
    }
  } finally {
    await composer.fill("");
    await typeOf("");
    if (whole !== null) await page.setViewportSize(whole);
  }
  expect(posted(seen)).toHaveLength(0);
});

test("row8AQueuedMessageReadsHerasLine", async ({ fresh }) => {
  test.setTimeout(LONG_TEST_MS);
  const { page, seen } = await ownDevice(fresh, 0);
  await openChat(page, PROSE);
  const chat = (await page.getByTestId("chat").getAttribute("data-item")) ?? "", link = linkOfTheChat(page);
  const typed = typedIn(PROSE);
  // dev-prose is set to queue, as a Claude session whose turn is running: agent-deck's stand-in takes the message
  // into the pane, answers that the session queued it, and the session says nothing while the queue stands.
  queueOn(PROSE);
  let id: string;
  try {
    id = await said(page, seen, ROW8_TEXT);
    await expect.poll(() => answered(seen), { timeout: WRITE_WAIT_MS }).toEqual([202]);
    // Since J210 the Send parked the chat and the pane went on: the chat has no row while the session works. It is
    // opened by the link to its tag, as a notification's link opens a chat, to read what hera says of the message.
    await rowLeft(page, chat);
    await openChatByLink(page, link, chat);
    // hera's own line for it, which stands while the session works, with no Send again; and the line was typed.
    await expect(message(page, id).getByTestId("delivery-line")).toHaveText(QUEUED_LINE, { timeout: RECORDED_WAIT_MS });
    await expect(message(page, id).getByTestId("send-again")).toHaveCount(0);
    await typedOnce(PROSE, typed, "> " + ROW8_TEXT);
    expect(await agentsAfter(page, id), "the session has said nothing after the message while it queues").toBe(0);
    await expect(own(page)).toHaveAttribute("data-message-id", id);
  } finally {
    queueOff(PROSE);
  }
  // The queue ended, the session's turn ends with it: its reply joins after the message, as after any sent message.
  await expect.poll(() => agentsAfter(page, id), { message: "an agent message joins after John's", timeout: REPLY_WAIT_MS }).toBeGreaterThan(0);
  expect(posted(seen)).toHaveLength(1);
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
  const said = await saidBy(pinnedOption(page, menu, "1"));
  await pinnedOption(page, menu, "1").click();
  await expect.poll(async () => (await lines.strip()).map(([line]) => line), "the strip's lines").toContain("Answered " + said + " \u00B7 " + MENU);
  await expect.poll(() => seen.responses("POST", "/answer").map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  expect(seen.bodies("POST", "/answer").map((body) => [member(body, "choice"), member(body, "path")])).toEqual([["1", "screen"]]);
  // The mouse is left where it pressed: what his own answer brings comes under it (src/core/chat/ground.ts, `answered`).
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

// What his own answer brings comes where it comes, and waits the rest time from its coming (the lead's ruling of
// 2026-12-04 on J129 and J139; src/core/chat/ground.ts, `answered`; src/core/chat/still.ts). dev-menu's menu is
// answered by its first option, pinned over the composer of the session's chat, and the pointer is left where it
// pressed: a mouse in the desktop projects, which rests there on the panel's own ground, and a finger's tap in the
// phone ones.
//
// hera's word that the question is resolved comes seconds later, by the stream, at a time of her own. So that the
// time of its coming is known, the page is told that it is hidden, which ends its stream, until the session has
// taken the answer and a pass has read its pane; shown again it asks for a sync, whose answer carries that word and
// is kept back until the page's clock stands (the seam of e2e/chat-rests.spec.ts). A hidden page lays its cover
// over everything, which an engine may tell as the mouse's leaving: a hand that rests leaves nothing, so the mouse
// is moved a pixel and back where it rests, inside the panel, before the word is given. Then, with nothing else
// moved: the line the question resolved on stands in the panel with its Next, drawn waiting. A press on Next 300 ms
// after its coming is not taken, the chat standing as it stood; a millisecond short of the rest time Next waits
// still; at 600 ms it is ready; and a press at 700 ms is taken, the chat being left. Before the ruling the desktop
// projects failed at the line's coming: it was held back until the mouse had left the panel.
test("whatHisAnswerOnAPinnedOptionBringsComesUnderThePointerLeftThereAndWaitsTheRestTime", async ({ fresh }, info) => {
  test.setTimeout(LONG_TEST_MS);
  // The clock is the test's own from before the first page of the profile.
  await fresh.clock.install();
  openForm(MENU);
  const { page, seen } = await ownDevice(fresh, 0);
  const menu = await openMenusChat(page);
  const chat = page.getByTestId("chat"), panel = pinnedOf(page, menu), next = panel.getByTestId("bar-next"), line = page.getByTestId("freshness");
  const chatId = (await chat.getAttribute("data-item")) ?? "";
  const finger = info.project.name.endsWith("-phone");
  const press = async (at: { x: number; y: number }): Promise<void> => {
    if (finger) await page.touchscreen.tap(at.x, at.y);
    else await page.mouse.click(at.x, at.y);
  };
  // The syncs from here on: one that lists the menu out of the stream is kept back until `give`.
  let give: () => void = () => undefined, asked = 0, carried = false;
  const given = new Promise<void>((go) => { give = go; });
  const endSyncs = await alter(page, SYNCS, async (answer) => {
    asked += 1;
    const events = member(answer, "events");
    const lists = Array.isArray(events) && events.some((event: unknown) => {
      const data = member(event, "data");
      return member(event, "type") === "item" && member(data, "id") === menu && member(data, "stream") === null;
    });
    if (lists) {
      carried = true;
      await given;
    }
    return answer;
  });
  try {
    expect([SETTLE_MS, REST_MS]).toEqual([300, 600]);
    await expect(pinnedOption(page, menu, "1")).toBeEnabled({ timeout: ACT_WAIT_MS });
    const pressed = await middleOf(pinnedOption(page, menu, "1"));
    await press(pressed);
    await expect.poll(() => seen.responses("POST", "/answer").map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
    await expect(panel, "the line of his answer on its way stands in the options' place").toHaveAttribute("data-bar", "settled");
    // The page hears nothing of hera until the session has taken the answer and a pass has read that.
    await setVisibility(page, "hidden");
    await expect(line).toHaveAttribute("data-state", "hidden");
    await expect.poll(() => paneText(MENU), { message: "dev-menu's pane has left its menu", timeout: RECORDED_WAIT_MS }).not.toContain(MENU_OPEN);
    await paneHolds(MENU, STRICT_TAKEN);
    scan();
    const before = asked;
    await setVisibility(page, "visible");
    await expect.poll(() => asked, { message: "the page asked for its sync", timeout: LIVE_WAIT_MS }).toBeGreaterThan(before);
    await expect.poll(() => carried, { message: "the sync lists the menu out of the stream", timeout: LIVE_WAIT_MS }).toBe(true);
    await expect(panel, "her word is kept back still").toHaveAttribute("data-bar", "settled");
    // The mouse rests where it pressed, and the page hears so; the clock stands; and her word comes.
    if (!finger) {
      await page.mouse.move(pressed.x + 1, pressed.y);
      await page.mouse.move(pressed.x, pressed.y);
    }
    await stopClock(page);
    give();
    await expect(panel, "the line it resolved on comes by itself, under the pointer left where it pressed").toHaveAttribute("data-bar", "resolved", { timeout: ACT_WAIT_MS });
    await expect(next, "with its Next").toBeVisible();
    await expect(next, "drawn waiting as it comes").toBeDisabled();
    await expect(next).toHaveAttribute("aria-busy", "true");
    // 300 ms after its coming a press on Next is not taken.
    await page.clock.runFor(SETTLE_MS);
    await expect(next, "waiting still at the settle time's end").toBeDisabled();
    await press(await middleOf(next));
    await page.clock.runFor(REST_MS - SETTLE_MS - 1);
    await expect(next, "waiting a millisecond short of the rest time").toBeDisabled();
    await expect(chat, "the press at 300 ms left the chat where it stood").toHaveAttribute("data-item", chatId);
    await expect(panel).toHaveAttribute("data-bar", "resolved");
    await page.clock.runFor(1);
    await expect(next, "at the rest time's end Next takes a press").toBeEnabled();
    // And one at 700 ms is taken: the chat is left.
    await page.clock.runFor(100);
    await press(await middleOf(next));
    await page.clock.resume();
    await expect(page.locator('[data-testid="chat"][data-item="' + chatId + '"]'), "Next was taken").toHaveCount(0, { timeout: ACT_WAIT_MS });
    expect(seen.responses("POST", "/answer"), "one answer in all").toHaveLength(1);
  } finally {
    await page.clock.resume();
    give();
    await endSyncs();
  }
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
  // The mouse is left on the chip it pressed: what becomes of the chips at the session's next message is what his word brought.
  await expect(chips).toHaveCount(0, { timeout: REPLY_WAIT_MS });
});

// Since J210 the chat, opened from its row, is one whose replies park it: the confirmed message keeps the park its
// first send had, and the pane goes on once hera has taken it. Its Undo is then pressed on the strip of the screen
// that follows, and hera's cancel puts the chat back as it stood before the message parked it (CC-181): a row
// again, which opens to the chat with the text in its composer.
test("aConfirmedCommandKeepsItsIdAndItsFirstTapsValue", async ({ fresh, guard }, info) => {
  test.setTimeout(LONG_TEST_MS);
  const { page, seen } = await ownDevice(fresh, HOLD_S);
  await openChat(page, PROSE);
  const chat = (await page.getByTestId("chat").getAttribute("data-item")) ?? "";
  const screen = page.locator('[data-testid="chat"][data-item="' + chat + '"]');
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
  await expect(screen, "hera's question, and its Cancel, keep him in the chat").toBeVisible();

  // Sent again from the composer, a new tap; and while hera's question stands, the session says more.
  await page.getByTestId("send").click();
  await expect(confirm).toHaveAttribute("data-prompt", "command");
  await expect.poll(() => answered(seen)).toEqual([422, 422]);
  const more = "One more thing, " + info.project.name + "?";
  const saying = laterSoon(PROSE, more);
  await expect(page.locator(AGENTS).filter({ hasText: more }).last()).toBeVisible({ timeout: ROW_WAIT_MS });
  await saying;
  const newest = (await agentIds(page)).at(-1);
  // The confirmation's Send is no tap of the list's: the message goes again under its id, as a command, with what
  // its own tap took, which is no longer the newest agent message that the document lists. It parks the chat, as
  // its first send said, and the pane goes on.
  await page.getByTestId("confirm-send").click();
  // Undo first, inside the hold: between hera's 202 and the press stand the reading of the hold's id and the
  // pane's going on, so that no load on the machine lets the hold's 5 s run out and the command be typed into the
  // pane. hera cancels the hold; what was sent is read after.
  const hold = await holdOf(seen, "/messages", 3);
  await expect(screen, "the pane went on from the chat once hera took the confirmed message").toHaveCount(0);
  await page.getByTestId("strip-undo").click();
  await cancelled(seen, hold);
  await expect.poll(() => answered(seen), { timeout: WRITE_WAIT_MS }).toEqual([422, 422, 202]);
  const [, asked, confirmed] = posted(seen);
  const tapped = await taps(page);
  expect(tapped).toHaveLength(2);
  expect(member(asked, "shown_message_id")).toBe(tapped[1]);
  expect(confirmed).toEqual(expect.objectContaining({
    message_id: member(asked, "message_id"), text: COMMAND, as_command: true, shown_message_id: member(asked, "shown_message_id"), park: true,
  }));
  expect([member(asked, "as_command"), member(asked, "park")]).toEqual([false, true]);
  expect(newest, "the newest agent message in the document at the confirmation").not.toBe(tapped[1]);

  // His words have their place again: the chat is a row once more, and opened from it the text is the composer's.
  // Nothing of it reaches the pane.
  await reopened(page, chat, RECORDED_WAIT_MS);
  await expect(composer).toHaveValue(COMMAND);
  await page.waitForTimeout(AFTER_UNDO_MS);
  expect(typedIn(PROSE), "nothing was typed into dev-prose's pane").toEqual(typed);
  // hera's two 422s are the test's own doing.
  expect(takeLines(guard, UNPROCESSABLE_LINE)).toBe(2);
});

test("aStewardsControlAsksWithItsEffect", async ({ fresh, guard }) => {
  const { page, seen } = await ownDevice(fresh, 0);
  // The steward's question is no row of the Inbox since J125 (John's word of 2026-12-03: "Just omit all conductor and steward messages
  // altogether"): it is opened by the link to its tag, as a notification's link and the steward's own screen in the Fleet open it.
  await expect(page.getByTestId("stream")).not.toHaveAttribute("data-gathering", "true", { timeout: ROW_WAIT_MS });
  await expect(rowOf(page, STEWARD_QUESTION)).toHaveCount(0);
  await openByLink(page, STEWARD_QUESTION);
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

// A swipe on `row` from its trailing edge, a little past one button's width and short of a full one: lifted, it
// commits nothing and leaves that edge's buttons standing, each a tap's.
async function trailingButtons(row: Locator): Promise<void> {
  const at = await box(row);
  const lift = await swipe(row, at.x + at.width - 40, -(SWIPE_BUTTON_PX + PAST_A_BUTTON_PX));
  await expect(row).toHaveAttribute("data-swiping", "true");
  await expect(row.getByTestId("swipe-label"), "a swipe short of a full one names nothing").toHaveCount(0);
  await lift();
  await expect(row.getByTestId("swipe-action").first()).toBeVisible();
}

// What the pre-flight ruling D16 still owed a browser (S5.6, C3.4; `rowActions` of src/core/stream/rowActions.ts):
// Done for now from a chat's row by a finger. A swipe from the trailing edge of dev-prose's chat's row, short of a
// full one, sends nothing and leaves that edge's buttons, Done for now, Chat and Flag; a tap on Done for now is one POST
// of `done`, held, under which the strip reads its line with Undo and the row leaves, and Undo brings the row
// back. And a chat that asks nothing closes by a full swipe: dev-menu's own chat, which the session's question is
// no item of, and which stands in the stream once John has written in it. The full swipe from its trailing edge
// names Done for now before the finger lifts, and the lift is one POST of `done` for that chat, under the same
// strip, which Undo takes back too. The device is the test's own.
test("aSwipeOnAChatsRowIsDoneForNow", async ({ fresh }, info) => {
  test.skip(!info.project.name.endsWith("-phone"), "the phone projects: a finger");
  test.setTimeout(LONG_TEST_MS);
  openForm(MENU);
  const { page, seen } = await ownDevice(fresh, HOLD_S);
  const prose = chatRow(page, PROSE), menus = chatRow(page, MENU), line = page.getByTestId("strip-line"), undo = page.getByTestId("strip-undo");
  await expect(prose).toBeVisible({ timeout: ROW_WAIT_MS });
  // dev-menu's chat stands in the stream where a test before wrote in it; a run of this test alone writes its own
  // message there, which hera holds unsent while the session's menu is open.
  if ((await menus.count()) === 0) {
    await openMenusChat(page);
    await saidAtTheMenu(page, seen);
    await page.getByTestId("chat-back").click();
    await expect(page.getByTestId("chat")).toHaveCount(0);
    await backToTheStream(page);
  }
  await expect(menus).toBeVisible({ timeout: ROW_WAIT_MS });
  const proseId = (await prose.getAttribute("data-item")) ?? "", menuId = (await menus.getAttribute("data-item")) ?? "";
  expect([proseId, menuId], "the two rows are chats'").toEqual([expect.stringMatching(/^chat:/), expect.stringMatching(/^chat:/)]);
  const done = (id: string): string => "/v1/chats/" + id + "/done";
  // The chat of `id` was left by the test's `count`th Done for now, under `title`: one request more, held, the
  // strip's line with Undo, and the row gone; and Undo, by a finger's tap, brings the row back.
  const leftAndBack = async (id: string, title: string, count: number, sent: readonly string[]): Promise<void> => {
    await expect(line).toHaveText("Done for now \u00B7 " + title);
    await expect(undo).toBeVisible();
    const hold = await holdOf(seen, "/done", count);
    expect(seen.responses("POST", "/done").map((answer) => answer.status)).toEqual(sent.map(() => 202));
    expect(dones(seen), "one POST of done for each chat that was left").toEqual(sent);
    await expect(rowOf(page, id), "the chat's row has left the list").toHaveCount(0, { timeout: WRITE_WAIT_MS });
    await undo.tap();
    await cancelled(seen, hold);
    await expect(rowOf(page, id)).toBeVisible({ timeout: WRITE_WAIT_MS });
  };

  // The trailing swipe, short of a full one, and a tap on the button it leaves.
  await waitedOut(page, LIST_SETTLE_MS);
  await trailingButtons(prose);
  expect(await prose.getByTestId("swipe-action").evaluateAll((all) => all.map((one) => one.getAttribute("data-action"))), "the buttons at the trailing edge").toEqual(["done", "chat", "flag"]);
  expect(dones(seen), "the swipe itself sent nothing").toEqual([]);
  await prose.locator('[data-testid="swipe-action"][data-action="done"]').tap();
  await leftAndBack(proseId, PROSE, 1, [done(proseId)]);

  // The full swipe, on the chat that asks nothing: it names what lifting the finger does, and the lift does it.
  await waitedOut(page, LIST_SETTLE_MS);
  const at = await box(menus);
  const lift = await swipe(menus, at.x + at.width - 40, -(Math.ceil(at.width * 0.6) + 8));
  await expect(menus.getByTestId("swipe-label")).toHaveText("Done for now");
  expect(dones(seen), "nothing is sent before the finger lifts").toEqual([done(proseId)]);
  await lift();
  await leftAndBack(menuId, MENU, 2, [done(proseId), done(menuId)]);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(dones(seen), "two chats left, two requests").toHaveLength(2);
});

// Case 38 of the reviews' list (S6.9; `stillWhere` of src/core/stream/screen.ts). Chat from a row types nothing:
// hera is asked for the chat, and its screen is pushed when hera has answered, which may take seconds. It is
// pushed only where the page still stands where the press was made. Chat is pressed on the row of dev-prose's
// chat, by the row's own button under a pointer and, on a phone, by the button that a swipe from the trailing edge
// leaves, with the call held back on its way to hera each time. Once with dev-menu's question opened meanwhile,
// and once with Settings: hera's answer then lands, and no chat is pushed over what John is looking at, the item
// or Settings, nor a second entry made for it. And once with nothing opened meanwhile, where the same answer
// pushes the chat. Nothing is written but the three calls. The device is the test's own.
test("chatFromARowWithHeraDelayedPushesNoChatOnceHeLeft", async ({ fresh, guard, browserName }, info) => {
  test.setTimeout(LONG_TEST_MS);
  const phone = info.project.name.endsWith("-phone");
  openForm(MENU);
  const { page, seen } = await ownDevice(fresh, 0);
  const row = chatRow(page, PROSE), other = question(page, MENU), chat = page.getByTestId("chat"), item = page.getByTestId("item");
  await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(other).toBeVisible({ timeout: ROW_WAIT_MS });
  const id = (await row.getAttribute("data-item")) ?? "", path = "/v1/items/" + id + "/chat";
  const opened = (): number[] => seen.responses("POST", path).map((answer) => answer.status);
  const entries = (): Promise<number> => page.evaluate(() => history.length);
  // Chat, pressed on the row, which has stood at its place for the list's settle time.
  const pressChat = async (): Promise<void> => {
    await waitedOut(page, LIST_SETTLE_MS);
    if (phone) {
      await trailingButtons(row);
      await row.locator('[data-testid="swipe-action"][data-action="chat"]').tap();
    } else {
      await row.hover();
      await rowButton(row, "chat").click();
    }
  };
  // hera's answer to the test's `count`th Chat has landed, and the page has had the time in which it would push the chat.
  const landed = async (count: number): Promise<void> => {
    await expect.poll(opened, { message: "hera's answers to the Chats that were let go", timeout: WRITE_WAIT_MS }).toEqual(Array.from({ length: count }, () => 200));
    await page.waitForTimeout(NOTHING_SENT_MS);
  };

  // Another row opened meanwhile: dev-menu's question stays on screen, in the one entry that opening it made.
  let held = await holdBack(page, "POST", path);
  let stood = { url: "", entries: 0 }, otherId = "";
  try {
    await pressChat();
    await held.asked;
    otherId = await open(page, other);
    stood = { url: page.url(), entries: await entries() };
  } finally {
    await held.release();
  }
  await landed(1);
  await expect(chat, "no chat is pushed over the item that John opened meanwhile").toHaveCount(0);
  await expect(item).toHaveAttribute("data-item", otherId);
  expect({ url: page.url(), entries: await entries() }, "where the page stands once hera has answered").toEqual(stood);

  // Settings opened meanwhile: it stays on screen.
  await backToTheStream(page);
  held = await holdBack(page, "POST", path);
  try {
    await pressChat();
    await held.asked;
    await openSettings(page);
    stood = { url: page.url(), entries: await entries() };
  } finally {
    await held.release();
  }
  await landed(2);
  await expect(chat, "no chat is pushed over Settings").toHaveCount(0);
  await expect(page.getByTestId("settings")).toBeVisible();
  expect({ url: page.url(), entries: await entries() }, "where the page stands once hera has answered").toEqual(stood);

  // And with nothing opened meanwhile, the same answer pushes the chat.
  await toTheStream(page);
  held = await holdBack(page, "POST", path);
  try {
    await pressChat();
    await held.asked;
    await page.waitForTimeout(NOTHING_SENT_MS);
    await expect(chat, "no chat stands while hera has not answered").toHaveCount(0);
  } finally {
    await held.release();
  }
  await landed(3);
  await expect(chat).toHaveAttribute("data-item", id);
  expect(itemWrites(seen), "the three Chats, and no other write to an item").toEqual([path, path, path]);
  // Settings was drawn once, with its one select.
  await takeSettingsReports(guard, browserName, 1);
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

// The question `asked`, which dev-prose said and a pass paged, has reached its chat: the chat's row in the stream
// reads it. A case that has the session ask, and then declare a question, makes a second pass after the
// declaration, in which the pane asks the first question no more; and hera reads a pass at its next tick, one
// every 5 s. Where the second pass was written before that tick, hera never saw the first question paged, and the
// chat never took it. The chat's row being in the stream said that hera had read it, while the chat was out of the
// stream before the case began. Since J82 the chat may stand there already, brought back by the session's reply
// to a message of John's in a case before (the gateway's rule 10), and its row says nothing of the pass: so the
// row's line is awaited, which is the chat's newest question (the integration pass of J82 met this in a whole run
// of the file in chromium-desktop, `aHeldPressOnAChipSendsItOnceWhileJohnWrites` waiting for a message that never
// came, and the four cases after it for a chat's row that the declaration left open kept out).
async function pagedInto(page: Page, asked: string): Promise<void> {
  await expect(chatRow(page, PROSE).getByTestId("row-line"), "the chat's row reads the question that the pass paged").toContainText(asked, { timeout: ROW_WAIT_MS });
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
  await pagedInto(page, asked);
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
  await mouseLeavesTheBottom(page);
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

// The chat's bar's More (the parity pass's Task 24): it opens the chat's menu, which holds Flag (J272), Copy id and no
// Not a question, with the focus on Copy id, which writes nothing; a press elsewhere shuts it, and so does Escape,
// which hands the focus back to More; Copy id shuts it and hands the clipboard the chat's own id. Nothing of it writes
// to hera; what Flag there does is e2e/flag.spec.ts's. What the page writes to the clipboard is kept by the test, and
// goes nowhere else.
test("theChatsBarsMoreOpensItsMenuAndCopyIdCopiesTheChatsId", async ({ fresh }, info) => {
  const { page, seen } = await ownDevice(fresh, 0);
  await page.evaluate(() => {
    const copied: string[] = [];
    Reflect.set(window, "e2eCopied", copied);
    const writeText = (written: string): Promise<void> => {
      copied.push(written);
      return Promise.resolve();
    };
    const clipboard: Clipboard | undefined = navigator.clipboard;
    if (clipboard === undefined) Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    else Object.defineProperty(clipboard, "writeText", { configurable: true, value: writeText });
  });
  const copies = (): Promise<unknown> => page.evaluate((): unknown => Reflect.get(window, "e2eCopied"));
  await openChat(page, PROSE);
  const chat = page.getByTestId("chat"), more = page.getByTestId("chat-more"), menu = page.getByTestId("chat-bar").locator(".menu"), copy = page.getByTestId("chat-menu-copy");
  const id = (await chat.getAttribute("data-item")) ?? "";
  expect(id, "the chat's own id").toMatch(/^chat:/);
  const written = (): string[] => seen.paths("POST").filter((path) => path !== "/v1/presence");
  const before = written();
  await expect(more).toHaveAttribute("aria-expanded", "false");
  await expect(menu).toHaveCount(0);

  // More opens the menu: its entries, Copy id in view and with the focus, and nothing that marks the chat as no question.
  await more.click();
  await expect(more).toHaveAttribute("aria-expanded", "true");
  // Its entries are a menu's items to a reader of the page (the polish wave's audit 2, row 9).
  await expect(menu.getByRole("menuitem")).toHaveText(["Flag", "Copy id"]);
  await expect(copy).toBeInViewport({ ratio: 1 });
  await expect(copy).toBeFocused();
  await expect(menu).not.toContainText("Not a question");
  // A press anywhere else shuts it.
  await page.getByTestId("chat-title").click();
  await expect(menu).toHaveCount(0);
  await expect(more).toHaveAttribute("aria-expanded", "false");
  if (!info.project.name.endsWith("-phone")) {
    // A keyboard: Escape shuts the menu and leaves the chat, and More has the focus again.
    await more.click();
    await expect(copy).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(chat).toHaveAttribute("data-item", id);
    await expect(more).toBeFocused();
  }

  // Copy id: the menu shuts, and the clipboard was handed the chat's id, once.
  await more.click();
  await copy.click();
  await expect(menu).toHaveCount(0);
  await expect.poll(copies, "what Copy id put on the clipboard").toEqual([id]);
  await expect(chat).toHaveAttribute("data-item", id);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(written(), "nothing of the menu wrote to hera").toEqual(before);
});

// Case 46 of the reviews' list (C3.3: hera takes no read of a chat, which leaves with Done for now). A chat has had
// no item-screen menu since W3, whose own screen stands in the item's place, so the case reads the two menus a
// chat has: its row's menu in the stream, opened by the row's More under a pointer that hovers, and the menu of the
// chat's bar's More. Neither holds an entry `Not a question`, by its words or, on the row, by its action; each holds
// `Copy id`, so that neither is read empty. Nothing of it writes to hera.
test("noMenuOfAChatOffersNotAQuestion", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a pointer that hovers");
  const { page, seen } = await ownDevice(fresh, 0);
  const row = chatRow(page, PROSE), entries = row.getByTestId("row-menu").getByTestId("menu-item");
  await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
  expect((await row.getAttribute("data-item")) ?? "", "the row is a chat's").toMatch(/^chat:/);
  const written = (): string[] => seen.paths("POST").filter((path) => path !== "/v1/presence");
  const before = written();

  // The chat's row's menu, in the stream.
  await row.hover();
  await row.getByTestId("row-more").click();
  await expect(row.getByTestId("row-menu")).toBeVisible();
  const ofTheRow = await entries.allTextContents(), actions = await entries.evaluateAll((all) => all.map((one) => one.getAttribute("data-action")));
  await page.keyboard.press("Escape");
  await expect(row.getByTestId("row-menu")).toHaveCount(0);

  // The chat's own screen has no menu of an item's screen, and its bar's More opens the chat's menu.
  await openChat(page, PROSE);
  await expect(page.getByTestId("item-menu"), "a chat's screen draws no item-screen menu").toHaveCount(0);
  const more = page.getByTestId("chat-more"), menu = page.getByTestId("chat-bar").locator(".menu");
  await more.click();
  await expect(more).toHaveAttribute("aria-expanded", "true");
  const ofTheBar = await menu.getByRole("menuitem").allTextContents();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);

  expect({ row: ofTheRow.includes(COPY_ID), bar: ofTheBar.includes(COPY_ID) }, "each menu was read with its entries: " + JSON.stringify({ ofTheRow, ofTheBar }))
    .toEqual({ row: true, bar: true });
  expect({ row: ofTheRow.includes(NOT_A_QUESTION), bar: ofTheBar.includes(NOT_A_QUESTION) }, "which menu of a chat offers Not a question: " + JSON.stringify({ ofTheRow, ofTheBar }))
    .toEqual({ row: false, bar: false });
  expect(actions, "the row's menu holds no action of that mark").not.toContain("noise");
  expect(written(), "nothing of either menu wrote to hera").toEqual(before);
});

// John's J62 (2026-11-24; the parity pass's Task 49): Copy id of the chat's menu says what became of the copy on the
// page's notice, as a row's and an item's do: `Copied`, in the success tone, for the passing line's 2 s. dev-prose's
// chat is opened from its row, which writes nothing; the clipboard is the test's own stand-in, and what the notice
// said is recorded from before the press.
test("copyIdOnAChatsMenuSaysCopiedOnTheNotice", async ({ fresh }) => {
  const { page, seen } = await ownDevice(fresh, 0);
  await openChat(page, PROSE);
  const chat = page.getByTestId("chat"), copy = page.getByTestId("chat-menu-copy");
  const id = (await chat.getAttribute("data-item")) ?? "";
  expect(id, "the chat's own id").toMatch(/^chat:/);
  const written = (): string[] => seen.paths("POST").filter((path) => path !== "/v1/presence");
  const before = written();
  const taken = await standInClipboard(page, true), told = await noticeSaid(page);
  await page.getByTestId("chat-more").click();
  await copy.click();
  await expect(copy, "the menu is shut").toHaveCount(0);
  await expect.poll(taken, "what Copy id put on the clipboard").toEqual([id]);
  await expect.poll(told, { message: "what the notice said, from before the press", timeout: ACT_WAIT_MS }).toEqual([["", "neutral"], ["Copied", "success"], ["", "neutral"]]);
  await expect(chat).toHaveAttribute("data-item", id);
  expect(written(), "nothing of it wrote to hera").toEqual(before);
});

// John's J60 (2026-11-24; the parity pass's Task 24): a question of more than four options shows four on its pinned
// panel and More options, as on its own screen. dev-menu's menu of seven is pinned over its session's chat; the
// sheet lists all seven, and a tap on the sixth, which only the sheet lists, answers with the key hera served for
// it, by the path `screen`, once. The seven is one call of the session's, opened in place of its menu: whatever
// stands in the pane afterwards, dev-menu is brought back to its own menu.
test("aPinnedMenuOfSevenAnswersItsSixthFromMoreOptions", async ({ fresh }) => {
  test.setTimeout(LONG_TEST_MS);
  // dev-menu's menu, where a test before left one open, is answered in its pane: the seven opens only then.
  await answerMenuInThePane();
  menuOf("seven");
  try {
    const { page, seen } = await ownDevice(fresh, 0);
    const id = await sevenAsked(page);
    await openSessionChat(page, MENU);
    const panel = pinnedOf(page, id), shown = panel.getByTestId("option"), sheet = page.getByTestId("sheet"), every = sheet.getByTestId("sheet-option");
    const keysOf = (options: Locator): Promise<(string | null)[]> => options.evaluateAll((all) => all.map((one) => one.getAttribute("data-key")));
    await expect(panel).toHaveAttribute("data-bar", "options");
    await expect(shown).toHaveCount(4);
    const lines = await recordLines(page);

    // More options takes its press once the panel's controls wait no more, which its options say: they share the bottom's one clock.
    await expect(shown.first()).toBeEnabled();
    await panel.getByTestId("more-options").click();
    await expect(sheet).toHaveAttribute("data-sheet", "more-options");
    await expect(every).toHaveCount(7);
    const sixth = every.nth(5), key = (await sixth.getAttribute("data-key")) ?? "";
    expect(key, "the key hera served for the sixth option").not.toBe("");
    expect(await keysOf(shown), "the sixth option stands in the sheet alone").not.toContain(key);
    expect(seen.bodies("POST", "/answer"), "opening the sheet answered nothing").toEqual([]);

    // The sixth, tapped: the sheet closes, and the question is answered once, with that key.
    const said = await saidBy(sixth);
    await sixth.click();
    await expect(sheet).toHaveCount(0);
    await expect.poll(() => seen.responses("POST", "/answer").map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
    expect(seen.paths("POST").filter((path) => path.endsWith("/answer"))).toEqual(["/v1/items/" + id + "/answer"]);
    expect(seen.bodies("POST", "/answer").map((body) => [member(body, "choice"), member(body, "path")])).toEqual([[key, "screen"]]);
    await expect.poll(async () => (await lines.strip()).map(([line]) => line), "the strip's lines").toContain("Answered " + said + " \u00B7 " + MENU);
    await expect.poll(() => pinnedOf(page, id).evaluateAll((panels) => (panels.length === 0 ? "gone" : panels[0]?.getAttribute("data-bar") ?? "none")),
      { message: "the pinned question is resolved, or has left", timeout: RECORDED_WAIT_MS }).toMatch(/^(?:resolved|gone)$/);
    await page.waitForTimeout(NOTHING_SENT_MS);
    expect(itemWrites(seen), "one tap, one write").toHaveLength(1);
  } finally {
    settleMenu();
  }
});

// The whole-branch review's U1 (the fix wave's Task 55; Review Focus 1). Under 700 the sheet of every option
// stands at the window's foot, over the button that opened it, so the second tap of a double tap on More options
// lands on whichever option stands there. dev-menu's menu of seven is pinned over its session's chat, on a device
// of the test's own under a hold of 0 s, with which an answer is sent at once. The sheet is opened once by hand, to
// read where its options stand, and closed; the point of the taps is inside both the button and one of those
// options. Under the page's stopped clock More options is tapped there, and 150 ms of that clock later, inside the
// wait that the sheet's opening began (`moreOptions` of src/core/chat/questions.ts), the same point is tapped
// again: the sheet stands by then with that option under the tap, drawn waiting, and no answer is posted. Once the
// settle time was let pass one tap there answers, with that option's key, once. With the sheet's opening no longer
// told the bottom's clock it fails at the second tap, which answers. The seven is one call of the session's:
// whatever stands in the pane afterwards, dev-menu is brought back to its own menu.
test("aDoubleTapOnMoreOptionsAnswersNothing", async ({ fresh }, info) => {
  test.skip(!info.project.name.endsWith("-phone"), "the phone projects: a finger, and the sheet at the window's foot, over its button");
  test.setTimeout(LONG_TEST_MS);
  // The clock is the test's own from before the first page of the profile.
  await fresh.clock.install();
  // dev-menu's menu, where a test before left one open, is answered in its pane: the seven opens only then.
  await answerMenuInThePane();
  menuOf("seven");
  try {
    const { page, seen } = await ownDevice(fresh, 0);
    const id = await sevenAsked(page);
    await openSessionChat(page, MENU);
    const panel = pinnedOf(page, id), shown = panel.getByTestId("option"), more = panel.getByTestId("more-options");
    const sheet = page.getByTestId("sheet"), every = sheet.getByTestId("sheet-option");
    const answers = (): unknown[] => seen.bodies("POST", "/answer");
    await expect(panel).toHaveAttribute("data-bar", "options");
    await expect(shown).toHaveCount(4);
    await expect(shown.first()).toBeEnabled();
    await expect(more).toBeEnabled();

    // Where the sheet's options stand: the sheet opened once, by hand, and closed. The button waits with the options meanwhile.
    const button = await box(more);
    await more.click();
    await expect(sheet).toHaveAttribute("data-sheet", "more-options");
    await expect(every).toHaveCount(7);
    await expect(every.first()).toBeEnabled();
    const stand = await every.evaluateAll((all) => all.map((one) => {
      const at = one.getBoundingClientRect();
      return { key: one.getAttribute("data-key") ?? "", left: at.left, right: at.right, top: at.top, bottom: at.bottom };
    }));
    await sheet.getByTestId("sheet-close").click();
    await expect(sheet).toHaveCount(0);
    await expect(more).toBeEnabled();
    expect(answers(), "opening the sheet and closing it answered nothing").toEqual([]);
    // The point of the taps: the middle of what the button and an option of the sheet share.
    const said = "of " + JSON.stringify({ button, stand });
    const shared = stand.flatMap((one) => {
      const left = Math.max(one.left, button.x), right = Math.min(one.right, button.x + button.width);
      const top = Math.max(one.top, button.y), bottom = Math.min(one.bottom, button.y + button.height);
      return right - left >= 2 * INSIDE_PX && bottom - top >= 2 * INSIDE_PX ? [{ key: one.key, x: (left + right) / 2, y: (top + bottom) / 2 }] : [];
    })[0];
    if (shared === undefined) throw new Error("no option of the sheet stands over More options, " + said);
    const point = { x: shared.x, y: shared.y }, key = shared.key;
    // What stands at the point of the taps: More options, or an option of the sheet, by its key with whether it is disabled and what `aria-busy` says.
    const under = (): Promise<{ more: true } | { option: string | null; disabled: boolean; busy: string | null } | null> => page.evaluate((at) => {
      const hit = document.elementFromPoint(at.x, at.y);
      const answer = hit?.closest('[data-testid="sheet-option"]') ?? null;
      if (answer !== null) return { option: answer.getAttribute("data-key"), disabled: answer instanceof HTMLButtonElement && answer.disabled, busy: answer.getAttribute("aria-busy") };
      return hit?.closest('[data-testid="more-options"]') === null || hit === null ? null : { more: true as const };
    }, point);
    expect(await under(), "More options stands under the first tap, " + said).toEqual({ more: true });

    // The page's clock stands from here on. The first tap opens the sheet; 150 ms of the page's clock later it
    // stands, inside the wait its opening began, with an option where the button stood.
    await stopClock(page);
    await page.touchscreen.tap(point.x, point.y);
    await letPass(page, DOUBLE_TAP_MS);
    await expect(sheet).toHaveAttribute("data-sheet", "more-options");
    await expect(every).toHaveCount(7);
    expect(await under(), "an option of the sheet stands under the second tap, " + said).toEqual(expect.objectContaining({ option: key }));
    // The second tap, at the same point: no answer is posted, and the option is drawn waiting still.
    await page.touchscreen.tap(point.x, point.y);
    await page.waitForTimeout(NOTHING_SENT_MS);
    expect(answers(), "the second tap of a double tap on More options, where an option of its sheet stands").toEqual([]);
    expect(itemWrites(seen), "nothing was written to any item").toEqual([]);
    await expect(sheet, "the sheet stands: its option took no tap").toHaveAttribute("data-sheet", "more-options");
    expect(await under(), "the option under the taps, inside the wait").toEqual({ option: key, disabled: true, busy: "true" });

    // Once the wait has had its time, one tap at that point answers, with that option's key, by the screen's path.
    await letPass(page, SETTLE_MS);
    await expect(sheet.locator('[data-testid="sheet-option"][data-key="' + key + '"]')).toBeEnabled();
    await page.touchscreen.tap(point.x, point.y);
    await expect.poll(() => seen.responses("POST", "/answer").map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
    expect(seen.paths("POST").filter((path) => path.endsWith("/answer"))).toEqual(["/v1/items/" + id + "/answer"]);
    expect(answers().map((body) => [member(body, "choice"), member(body, "path")])).toEqual([[key, "screen"]]);
    await expect(sheet).toHaveCount(0);
    await page.clock.resume();
    await expect.poll(() => pinnedOf(page, id).evaluateAll((panels) => (panels.length === 0 ? "gone" : panels[0]?.getAttribute("data-bar") ?? "none")),
      { message: "the pinned question is resolved, or has left", timeout: RECORDED_WAIT_MS }).toMatch(/^(?:resolved|gone)$/);
    expect(itemWrites(seen), "one tap, one write").toHaveLength(1);
  } finally {
    settleMenu();
  }
});

// The ruling on the parity pass's Task 15's finding (2026-11-24), built by the fix wave's Task 55 (P3: what is
// drawn names what is opened). A folded message's line is one line, cut where its column ends; an anchor there
// could have its host cut off, and would then not name what it opens. So in a folded line a link is the words of
// its label and no anchor, and the message opened whole draws the live anchor, its host after it. dev-prose's
// chat is given one message of the test's own, older than hera's (each read is the page's own, signed, and
// reaches hera: `alter`): Markdown of thirteen lines, which the list folds, whose first line is longer than any
// column of the page and holds a link at its end. Folded, that line's box is narrower than its words, it holds
// the label's words and no anchor, and no host is drawn; opened by Show more, the one anchor stands with the
// label for its text, the address the message wrote, and its host after it.
test("aFoldedLineLongerThanItsColumnHoldsNoAnchorAndTheOpenMessageDrawsItWithItsHost", async ({ fresh }) => {
  const { page } = await ownDevice(fresh, 0);
  const end = await alter(page, MESSAGES_OF_A_CHAT, (json) => {
    const heras = member(json, "messages");
    if (typeof json !== "object" || json === null || !Array.isArray(heras)) return json;
    // A page that holds no message is hera's answer to the page before the test's own message, which the list asks for
    // once that message, the chat's oldest, is scrolled into view in a chat longer than one page: it goes back as served.
    if (heras.length === 0) return json;
    const times = heras.flatMap((one: unknown) => {
      const at = member(one, "at"), time = typeof at === "string" ? parseWireTime(at) : null;
      return time === null ? [] : [time];
    });
    const chatId = member(heras[0], "chat_id");
    if (times.length === 0 || typeof chatId !== "string") throw new Error("hera's page of messages holds none to put the test's before");
    const folded = {
      chat_id: chatId, message_id: FOLDED_ID, seq: 1, rev: 1, from: "agent", via: null, device_id: null, at: formatWireTime(Math.min(...times) - FOLDED_BEFORE_MS),
      text: FOLDED_TEXT, format: "markdown", ask: null, binding: null, divider: null, after_other_input: false, delivery: null, withheld: false,
    };
    // The test's message is the chat's oldest, so nothing is earlier than this page (as `ownLongChat` of chat-scroll.spec.ts says of its own).
    return { ...json, messages: [...heras, folded], more: false };
  });
  try {
    await openChat(page, PROSE);
    const folded = message(page, FOLDED_ID), first = folded.locator('[data-testid="message-text"] > p').first();
    const anchors = folded.locator("a"), hosts = folded.locator(".md-host");
    await expect(folded).toHaveAttribute("data-folded", "true");
    await first.scrollIntoViewIfNeeded();
    // Folded: the first line is cut, it holds the label's words, and nothing of the message is an anchor or names a host.
    expect(await first.evaluate((line) => line.scrollWidth > line.clientWidth), "the folded line is longer than its column").toBe(true);
    expect(await first.textContent(), "the folded line's words").toBe(FOLDED_FIRST);
    await expect(anchors, "a folded line holds no anchor").toHaveCount(0);
    await expect(hosts, "and names no host").toHaveCount(0);
    // Opened: the live anchor, with its label, its address and its host after it.
    await folded.getByTestId("show-more").click();
    await expect(folded).not.toHaveAttribute("data-folded");
    await expect(anchors).toHaveCount(1);
    await expect(anchors).toHaveText(FOLDED_LABEL);
    await expect(anchors).toHaveAttribute("href", FOLDED_ADDRESS);
    await expect(hosts).toHaveText([FOLDED_HOST]);
    expect(await anchors.evaluate((anchor) => anchor.nextElementSibling?.className ?? null), "the host stands directly after its anchor").toBe("md-host");
  } finally {
    await end();
  }
});

// The bottom's wait, under the page's stopped clock (the parity pass's Task 34; what W3 left to a browser: the
// pre-flight ruling D4, `BottomStill` of src/core/chat/still.ts, one clock for everything under the chat's list).
// dev-prose's chat with hera's chips under its newest message, a yes/no question, and a poll that the session
// declared pinned over the composer, as the held chip's case stages the two. The bottom then changes by John's own
// hand: the composer takes the focus, and the pinned panel is collapsed, which moves everything that stands there.
// A tap on the chip Yes and one on the pinned option A, each at the control's own point and inside that wait, send
// nothing and answer nothing, and both are drawn waiting for as long as the clock stands. The taps end John's
// writing in no project, a mouse's click and a finger's tap alike (the finding of the task that built this case,
// mended by the fix wave's Task 55). Once the settle time was let pass both take a press, and one press on the
// chip is one message, its word, which the session's pane takes. Nothing is written to the pinned question, whose
// declaration ends by hera's own rule once the session has said more. A finger's tap in the phone projects and a
// mouse's click in the desktop ones, on a device of the test's own, whose clock is the test's.
test("aChipAndAPinnedOptionTakeNoTapForTheSettleTimeAfterTheBottomChanged", async ({ fresh }, info) => {
  test.setTimeout(LONG_TEST_MS);
  // The clock is the test's own from before the first page of the profile.
  await fresh.clock.install();
  const asked = "Shall I wait out the settle time, " + info.project.name + "?";
  later(PROSE, asked, { unposted: true });
  scan();
  const { page, seen } = await ownDevice(fresh, 0);
  await expect(chatRow(page, PROSE)).toBeVisible({ timeout: ROW_WAIT_MS });
  await pagedInto(page, asked);
  const poll = "ask:" + declare(PROSE, ["--ask", "Which lane waits while the bottom settles, " + info.project.name + ".", "--option", "A|The first", "--option", "B|The second"]);
  scan();
  await openChat(page, PROSE);
  const chat = page.getByTestId("chat"), composer = page.getByTestId("composer"), panel = pinnedOf(page, poll);
  const yes = page.locator('[data-testid="chip"][data-word="Yes"]'), first = pinnedOption(page, poll, "A");
  await expect(page.locator(AGENTS).filter({ hasText: asked }).last()).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(panel).toBeVisible({ timeout: ROW_WAIT_MS });
  // hera takes the chat out of the stream once the pass after the declaration finds the yes/no question gone from
  // the pane, and the bottom then offers Next: a move of the bottom at a time of hera's own, awaited before the
  // clock is stopped, as the held chip's case awaits it.
  await expect(chat, "the chat has left the stream").toHaveAttribute("data-bottom", "next", { timeout: ROW_WAIT_MS });
  await expect(page.getByTestId("chip")).toHaveText(["Yes", "No"]);
  await expect(yes).toBeEnabled();
  await expect(first).toBeEnabled();
  const typed = typedIn(PROSE);
  const newest = (await agentIds(page)).at(-1);
  // A tap at the middle of `control`, whatever state it is drawn in: a finger's on a phone, a mouse's click elsewhere.
  const finger = info.project.name.endsWith("-phone");
  const tapAt = async (control: Locator): Promise<void> => {
    const at = await middleOf(control);
    if (finger) await page.touchscreen.tap(at.x, at.y);
    else await page.mouse.click(at.x, at.y);
  };
  // `control` is drawn waiting: disabled, and saying that it is busy.
  const waits = async (control: Locator, what: string): Promise<void> => {
    await expect(control, what).toBeDisabled();
    await expect(control, what).toHaveAttribute("aria-busy", "true");
  };

  // The page's clock stands from here on. The composer takes the focus, and the pinned panel is collapsed: the bottom changed.
  await stopClock(page);
  await composer.click();
  await letPass(page, FRAMES_MS);
  await expect(composer).toBeFocused();
  await expect(chat).toHaveAttribute("data-writing", "true");
  await expect(panel).toHaveAttribute("data-collapsed", "true");
  // A tap on the chip and one on the pinned option, inside the wait: no message is sent, and nothing is answered.
  await tapAt(yes);
  await tapAt(first);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(posted(seen), "a tap on a chip inside the bottom's wait").toEqual([]);
  expect(itemWrites(seen), "a tap on a pinned option inside the bottom's wait").toEqual([]);
  await waits(yes, "the chip, while the clock stands inside the wait");
  await waits(first, "the pinned option, while the clock stands inside the wait");

  // What the taps did to John's writing, by the order in which an engine tells of each. A control that waits is
  // drawn disabled and takes no focus, so the tap on the chip took the focus from the composer to nothing. A
  // mouse's press does that while it is down (pointerdown, the composer's blur, pointerup), and core's record
  // keeps John writing through a blur under a press on the bottom (`blurred` of src/core/chat/writing.ts). A
  // finger's tap does it once the finger was lifted (pointerdown, pointerup, the blur), in WebKit and in Chromium
  // alike: the record keeps the lifted press noted for a tap's time (`released`, `TAP_MS`), so that this blur is
  // its tap's own too. In every project John still writes and the panel stays collapsed: no control of the bottom
  // moved under the pointer or the finger. With the lift forgetting the press at once, as it did, the phone
  // projects fail here: writing ended, and the panel opened out a frame later, under the finger.
  await letPass(page, FRAMES_MS);
  await expect(composer, "the tap on the chip took the focus from the composer").not.toBeFocused();
  const how = finger ? "a finger's tap" : "a mouse's click";
  await expect(chat, how + " on a chip that is drawn waiting left John writing").toHaveAttribute("data-writing", "true");
  await expect(panel, "the pinned panel stayed collapsed under it").toHaveAttribute("data-collapsed", "true");

  // Once the wait has had its time both take a press, and one press on the chip sends its word.
  await letPass(page, SETTLE_MS);
  await expect(yes).toBeEnabled();
  await expect(first).toBeEnabled();
  await yes.click();
  await expect.poll(() => answered(seen), { message: "the chip sent its word", timeout: WRITE_WAIT_MS }).toEqual([202]);
  expect(posted(seen)).toEqual([expect.objectContaining({ text: "Yes", shown_message_id: newest })]);
  // The word is typed into the session, once, and nothing was written to the pinned question.
  await page.clock.resume();
  await typedOnce(PROSE, typed, "> Yes");
  expect(posted(seen), "one press, one message").toHaveLength(1);
  expect(itemWrites(seen), "nothing was written to the pinned question").toEqual([]);
  // The session has said more since it declared its question, so the declaration ends by hera's own rule, and the
  // question leaves the chat's bottom or stands there resolved: the test leaves no question of its own open.
  await mouseLeavesTheBottom(page);
  await expect.poll(() => pinnedOf(page, poll).evaluateAll((panels) => (panels.length === 0 ? "gone" : panels[0]?.getAttribute("data-bar") ?? "none")),
    { message: "the declared question has left, or is resolved", timeout: ROW_WAIT_MS }).toMatch(/^(?:resolved|gone)$/);
  // And the session's reply to the word has brought the chat back into the stream, for the tests that open it from its row. The way back is that of
  // the screen the pass went on to at his word, an item's or a chat's.
  await page.getByTestId("item-back").or(page.getByTestId("chat-back")).click();
  await expect(chatRow(page, PROSE), "the chat is a row of the stream again").toBeVisible({ timeout: ROW_WAIT_MS });
});
