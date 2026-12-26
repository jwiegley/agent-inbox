// Where a chat's list stands in a browser (the system design's S7.2; the
// design, section 8 and 7.8), against the fixture fleet, in both engines:
//
// - after a scroll of John's, by the wheel or by a finger, a message that
//   joins at the list's end moves nothing, and a click at the place where
//   Send again stood hits Send again (the chat plan's Review Focus 4: the
//   native Mac build put the list back after a scroll by wheel, and a click
//   then missed Send again);
// - a scroll by a key is John's too, and so is a finger that rests on the
//   list, and the mouse held on the list's scroll bar (W7's Task 23);
// - under a mouse at rest on the list, which holds back what hera brings
//   (CC-213; chat-rests.spec.ts), what is John's own is followed: the message
//   he sends again, however late hera answers, a key he types, and a key the
//   chat takes;
// - a chat opens at its end and keeps its end in sight, as a message joins
//   and as the window grows shorter, the on-screen keyboard's stand-in, and
//   taller again;
// - a chat with messages John has not seen opens at its end as any other
//   does, whatever a browser kept of what he had seen, and so does a long
//   chat that he opens from its row for the first time (J226 of 2026-12-16;
//   until then such a chat opened at its first unread message, which in a
//   chat he had never opened was its top);
// - in a window too short for a whole pinned question, the composer's
//   panel and the list together, the pinned panels scroll in a region of
//   their own, and the composer, Send and the way out stay in the pane
//   (the fix wave's ruling W12);
// - John's focus in the composer brings the end into sight;
// - a draft that wraps leaves a list at its end at its true end, as it grows
//   and as it shrinks, by a row and by several at once (CC-218);
// - the place is kept when earlier messages come above what John reads, and
//   when a folded message is opened;
// - no step of the undo strip moves a message of the list (the pre-flight
//   ruling D5);
// - on a phone, no line that comes and goes above the list moves it: the
//   passing notice, and the freshness line as its words grow past one line
//   (W7's Task 17);
// - the chat is laid out at the three widths;
// - and a chat opens in a second tab by its tag.
//
// The stage of the tests that scroll is dev-menu's chat, made long
// (heldInALongChat). The fleet has one way for a session to say more into
// its own chat with no prompt before it, a prose question that a pass pages,
// and it pages one for dev-prose and dev-positron alone: dev-menu asks by
// its menu. So the message that joins while a test watches is one that a
// second tab of the same device sends into the chat (joins): hera holds it
// unsent while the session's menu is open, with nothing typed, and it
// reaches the first tab by its stream, at the list's end. In the two tests
// of Send again the menu is answered in the pane first, so that the joining
// message is typed and the session's reply, a message of the agent's, joins
// after it.
//
// The case of the scroll bar is staged in dev-prose's chat, made long, where
// the session says more by the fleet's own act, with nothing typed into a
// pane and no second tab to press in while the first holds its mouse down.
//
// The run has one fleet, which the four projects use one after another: each
// test asserts requests, ids and where things stand, never a chat's whole
// content, runs on a device of its own (ownDevice), and ends with its own
// write settled. In a project the file makes nine typed operations: six
// messages in dev-menu's chat, of which five are held unsent at its menu and
// one is typed into its pane, one Send again, typed there too, one answer of
// its menu by the bar pinned over the composer, and one message in
// dev-prose's chat, typed into that pane; dev-prose says one thing more for
// the chat that is opened from its row, and in a desktop project three
// besides, each the fleet's own act (`later`). It leaves
// dev-menu at an open menu, four messages of John's held in its chat with
// their Send again, and dev-prose's chat in the stream under a question of
// the session's.
import type { BrowserContext, Locator, Page, Route, TestInfo } from "@playwright/test";
import { COMPOSER_ROWS } from "../src/core/chat/bottom";
import { HIS_MS } from "../src/core/chat/ground";
import { EARLIER_AT_PX, SLACK_PX, USER_SCROLL_QUIET_MS } from "../src/core/chat/scroll";
import { OUTCOME_MS } from "../src/core/item/strip";
import { formatWireTime, parseWireTime } from "../src/core/wire/time";
import { FIT_CLASS } from "../src/ui/chat/composerFit";
import { fixture } from "../test/support/node";
import { expect, isPhone, LIVE_WAIT_MS, paced, takeLines, test } from "./fixtures";
import {
  AFTER_FROM, agentsAfter, BEFORE_FROM, box, chatRow, listedChat, listTop, longChat, message, openChat, openSessionChat, ownDevice, reopened, REPLY_WAIT_MS, said, touchScroll, wheel,
} from "./support/chat";
import { readEnv } from "./support/env";
import { atItsPrompt, declareAtADialog, later, openForm, scan, typedIn, typedOnce } from "./support/fleet";
import {
  asksAlone, ACT_WAIT_MS, alter, dump, FRAMES_MS, HOLD_S, letPass, member, openStream, RECORDED_WAIT_MS, ROW_WAIT_MS, setHold, SETTLE_MS, stopClock, WRITE_WAIT_MS,
} from "./support/page";
import type { Watched } from "./support/page";
import { movedSince, noticeInTheBand, outsideTheWindow, refuse, SCANNER_SILENT, standsAtRest, unheardFreshness, whatStands } from "./support/parity";

// The sessions of the fleet that these tests chat with.
const MENU = "dev-menu";
const PROSE = "dev-prose";
// hera's line under a message that agent-deck refused at an open menu (C11.4).
const NOT_SENT_AT_A_MENU = "Not sent: a menu or a draft is open in the session";
// What a test says into a chat that lists no message yet, so that the long chat has a message of hera's to stand beside.
const FIRST_TEXT = "A first message, for the chat to hold.";

// How many messages of the test's own stand before hera's and after them in the long chat.
const BEFORE = 30;
const AFTER = 8;
// The last of those that stand after hera's: a message that joins at the list's end stands after it.
const LAST_AFTER = "m-" + String(AFTER_FROM + AFTER - 1);

// How long after a scroll of John's a test goes on: for as long as he still
// scrolls by the list's own rule (USER_SCROLL_QUIET_MS), and a margin.
const QUIET_MARGIN_MS = 1_000;
const AFTER_A_SCROLL_MS = USER_SCROLL_QUIET_MS + QUIET_MARGIN_MS;
// How far apart two reads of the page are that find it at rest, and how many reads a test makes before it gives up.
const REST_MS = 100;
const MOST_RESTS = 50;
// How far one gesture moves the list at the most, in CSS pixels, how much of
// the list's height a finger's way may take, and how many gestures a test
// makes before it gives up.
const GESTURE_PX = 200;
const FINGERS_WAY = 0.6;
const MOST_GESTURES = 80;
// How far a finger that rests on the list drifts, in CSS pixels, and in how many moves, a frame apart.
const DRIFT_PX = 20;
const DRIFT_MOVES = 4;
const FRAME_MS = 16;
// The identifier of the finger that rests on the list.
const FINGER = 43;
// Where the mouse comes down for the list's scroll bar, in CSS pixels: so
// far inside the list's right edge, and so far above its foot, where the
// bar's thumb stands in a list at its end; how far up it is then drawn with
// its button down, and in how many moves.
const BAR_INSET_PX = 4;
const BAR_FOOT_PX = 12;
const DRAG_PX = 200;
const DRAG_MOVES = 10;

// How far a thing may stand from where it stood and still count as not
// moved; and how near its place a row is kept when earlier messages come
// above it. In CSS pixels.
const STILL_PX = 0.5;
const KEPT_PX = 1;
// A draft that wraps: the words he types into the composer, a piece at a time, until it has this many rows; the most
// pieces a composer of any width here takes for them; and the letters typed after them, one at a time.
const DRAFT_WORDS = "words of a draft that wraps, ";
const DRAFT_ROWS = 5;
const MOST_DRAFT_PIECES = 80;
const DRAFT_LETTERS = "and on";
// The height of a window that stands in for one with the on-screen keyboard open, in CSS pixels.
const KEYBOARD_PX = 480;
// A phone's window so short that one whole pinned question, the composer's panel and the list's least height are
// more than it holds: the window in which the pinned bottom's foot was measured 45.75 CSS pixels under the window's,
// in both phone engines, before the pinned panels were given a region of their own to scroll in.
const SHORT_WINDOW = { width: 390, height: KEYBOARD_PX };
// The least height the chat's list keeps, in rem: the sixth of the screen's rows (`.chat` of src/styles/chat.css).
const LEAST_LIST_REM = 4.5;
// The window between 700 and 1,099 CSS pixels wide, and the widest: the list beside the detail, and the sidebar with them.
const TWO_COLUMNS = { width: 800, height: 900 };
const THREE_COLUMNS = { width: 1440, height: 900 };

// How long a message has to reach a second tab, and a message sent in one tab to join the list of another.
const SECOND_TAB_WAIT_MS = 15_000;
// A test that waits for the fleet more than once: a pass, a pane and a reply.
const LONG_TEST_MS = 240_000;
// How long John's scroll back to near the list's top may take before the earlier messages are asked for: a dozen
// gestures, each of which took some 2 s in Chromium's phone project on a loaded machine at background priority
// (seen: ten gestures in 19.8 s, where one action's 20 s then ran out with the list still 380 CSS pixels down).
const SCROLLED_BACK_WAIT_MS = 90_000;
// How much later than the newest message a page has read a joining message is sent, so that it is the chat's newest.
const AFTER_THE_NEWEST_MS = 1_000;

// The database of the client and its store of marks (src/core/store/marks.ts), and the key under which that store
// kept the mark of the last message seen of a chat until J226: the client writes and reads none any more.
const DATABASE = "inbox";
const MARKS = "marks";
const seenKey = (chatId: string): string => "seen:" + chatId;

// Every call under a chat's messages, and the read of the messages placed before one.
const MESSAGES = "**/v1/chats/*/messages*";
const EARLIER = "**/v1/chats/*/messages*before=*";
// A Send again of a chat's message; and for how long a test keeps hera's answer to one back: three times the time
// for which what follows an act of John's is his own by that act alone (HIS_MS of src/core/chat/ground.ts).
const RESENDS = "**/v1/chats/*/messages/*/resend";
const LATE_MS = 3 * HIS_MS;
// The numbers in the ids of the messages that a test of its own long chat
// puts before hera's, and of those it serves as the earlier page: ids that
// no run's log comes to, and none of longChat's.
const OWN_FROM = 700_000_001;
const EARLIER_FROM = 600_000_001;
// The seq of each of them: below every seq of hera's own in a chat, whose
// first in a fleet is 5; and the least that hera takes as `before`.
const OWN_SEQ = 1;
// How many lines a message of the test's has, how many a message has that
// the list folds, how far apart their times are, and how long before hera's
// oldest message the test's own stand.
const LINES = 6;
const TALL_LINES = 20;
const APART_MS = 1_000;
const LONG_BEFORE_MS = 3_600_000;
// How many messages of its own a test puts before hera's, and how many the earlier page brings.
const OWN = 12;
const EARLIER_COUNT = 20;

// hera's refusal of a Chat it cannot open, by its code and its line (C11), and the browser's own line in the console for that status
// as a test's route answers with it, whose words for 422 are Playwright's and not hera's server's.
const CHAT_REFUSED = { status: 422, code: "chat_unavailable", line: "Chat with this session at its terminal for now." };
const UNPROCESSABLE_LINE = "Failed to load resource: the server responded with a status of 422 (Unprocessable Entity)";
// How long the page's passing notice has to go: it stands for 2 s, and the session takes it away at its next tick, a second apart.
const NOTICE_GONE_MS = 8_000;

const DESKTOP_ONLY = "the desktop projects: a wheel, a mouse and a keyboard";
const PHONE_ONLY = "the phone projects: a finger";

// The seq of the mark of the last message seen that the page's store holds of the chat `chatId`; null while it holds none,
// as it does of every chat unless a test wrote one (writeSeen).
async function seenMark(page: Page, chatId: string): Promise<number | null> {
  const kept: unknown = JSON.parse(await dump(page));
  const marks = member(member(kept, "stores"), MARKS);
  const mark = (Array.isArray(marks) ? marks : []).find((one: unknown) => member(one, "key") === seenKey(chatId));
  const seq = member(member(mark, "value"), "seq");
  return typeof seq === "number" ? seq : null;
}

// The mark of the last message seen of the chat `chatId` written as `seq`,
// in the form the client kept one until J226 (`{ seq, at }` under seenKey),
// through the page's own IndexedDB: what a browser that was paired before
// that day still holds.
async function writeSeen(page: Page, chatId: string, seq: number): Promise<void> {
  await page.evaluate(async ({ database, store, key, mark }) => {
    const db = await new Promise<IDBDatabase>((opened, failed) => {
      const request = indexedDB.open(database);
      request.addEventListener("success", () => { opened(request.result); });
      request.addEventListener("error", () => { failed(request.error ?? new Error("the database could not be opened")); });
    });
    try {
      const tx = db.transaction(store, "readwrite");
      const done = new Promise<void>((committed, failed) => {
        tx.addEventListener("complete", () => { committed(); });
        tx.addEventListener("abort", () => { failed(tx.error ?? new Error("the mark could not be written")); });
      });
      tx.objectStore(store).put({ seq: mark, at: Date.now() }, key);
      await done;
    } finally {
      db.close();
    }
  }, { database: DATABASE, store: MARKS, key: seenKey(chatId), mark: seq });
}

// The messages of every page of a chat's messages that the context's pages have read so far, as the pages were answered.
function messagesRead(seen: Watched): unknown[] {
  return seen.responses("GET", "/messages").flatMap((answer) => {
    const messages = member(answer.json, "messages");
    return Array.isArray(messages) ? messages : [];
  });
}

// The time of the newest of them, in milliseconds; 0 where none was read.
function newestRead(seen: Watched): number {
  let newest = 0;
  for (const one of messagesRead(seen)) {
    const at = member(one, "at");
    const time = typeof at === "string" ? parseWireTime(at) : null;
    if (time !== null) newest = Math.max(newest, time);
  }
  return newest;
}

// The seq under which the pages last read the message `id`; null where no page read it.
function seqRead(seen: Watched, id: string): number | null {
  let seq: number | null = null;
  for (const one of messagesRead(seen)) {
    const read = member(one, "seq");
    if (member(one, "message_id") === id && typeof read === "number") seq = read;
  }
  return seq;
}

// The ids of the list's messages, in the document's order.
function order(page: Page): Promise<string[]> {
  return page.getByTestId("message").evaluateAll((all) => all.map((one) => one.getAttribute("data-message-id") ?? ""));
}

// What `read` gives of the page once two reads of it REST_MS apart are the same.
async function rested(page: Page, read: () => Promise<number>): Promise<number> {
  let last = await read();
  for (let turn = 0; turn < MOST_RESTS; turn += 1) {
    await page.waitForTimeout(REST_MS);
    const now = await read();
    if (now === last) return now;
    last = now;
  }
  throw new Error("what was read of the page did not come to rest in " + String(MOST_RESTS * REST_MS) + " ms");
}

// The list's offset once it is at rest: a wheel's or a key's scroll has run out.
function atRest(page: Page): Promise<number> {
  return rested(page, () => listTop(page));
}

// One gesture of John's on the list, by the project: a finger drawn along it
// in a phone project and the wheel turned in a desktop one, down the list
// for a number above 0 and back for one below; and the list at rest after it.
async function gesture(page: Page, phone: boolean, deltaY: number): Promise<void> {
  if (phone) await touchScroll(page, deltaY);
  else await wheel(page, deltaY);
  await atRest(page);
}

// The list scrolled by John's gesture, in steps, until `target` lies in the middle third of the list.
async function scrolledTo(page: Page, phone: boolean, target: Locator): Promise<void> {
  const list = page.getByTestId("chat-list");
  for (let turn = 0; turn < MOST_GESTURES; turn += 1) {
    const frame = await box(list), at = await box(target);
    const off = at.y + at.height / 2 - (frame.y + frame.height / 2);
    if (Math.abs(off) <= frame.height / 6) return;
    await gesture(page, phone, Math.sign(off) * Math.min(Math.abs(off), GESTURE_PX, frame.height * FINGERS_WAY));
  }
  throw new Error("the list did not come to where its target lies in its middle third, in " + String(MOST_GESTURES) + " gestures");
}

// A press where John aims: a tap of the finger in a phone project, a click of the mouse in a desktop one.
async function press(page: Page, phone: boolean, at: { x: number; y: number }): Promise<void> {
  if (phone) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
}

function middle(at: { x: number; y: number; width: number; height: number }): { x: number; y: number } {
  return { x: at.x + at.width / 2, y: at.y + at.height / 2 };
}

// The sample of a plain message of the agent's that ends with no question
// (test/fixtures/wire/chat-messages.json), as a message of the test's own in
// the chat `chatId`: `m-<number>`, written at `at`, of `lines` lines that
// name it, bound to no discussion.
function ownMessage(chatId: string, number: number, at: number, lines: number): Record<string, unknown> {
  const messages: unknown = member(JSON.parse(fixture("chat-messages")), "messages");
  const sample: unknown = (Array.isArray(messages) ? messages : [])
    .find((one: unknown) => member(one, "from") === "agent" && member(one, "format") === "plain" && member(one, "ask") === null);
  if (typeof sample !== "object" || sample === null) throw new Error("the sample chat-messages holds no plain message of the agent's that asks nothing");
  const id = "m-" + String(number);
  const text = Array.from({ length: lines }, (_, line) => "Line " + String(line + 1) + " of " + String(lines) + " of the test's message " + id + ".").join("\n");
  return { ...sample, chat_id: chatId, message_id: id, seq: OWN_SEQ, rev: 1, at: formatWireTime(at), text, binding: null };
}

// From now on the chat `chatId` that the page reads holds messages of the
// test's own before hera's: one for each member of `lines`, of that many
// lines, `m-700000001` the oldest, a second apart and all an hour and more
// before hera's oldest. With `earlier`, hera's page is said to have more
// before it, and the read of what stands before the oldest is answered, once
// `earlier.open` has resolved, with EARLIER_COUNT older messages of the
// test's, `m-600000001` the oldest, and no more. Each read is the page's
// own, signed, and reaches hera (alter). The function given back ends both routes.
async function ownLongChat(page: Page, chatId: string, lines: readonly number[], earlier: { open: Promise<void> } | null): Promise<() => Promise<void>> {
  let from: number | null = null;
  const whole = await alter(page, MESSAGES, (json) => {
    const heras = member(json, "messages");
    if (typeof json !== "object" || json === null || !Array.isArray(heras)) return json;
    if (from === null) {
      let oldest = Date.now();
      for (const one of heras) {
        const at = member(one, "at");
        const time = typeof at === "string" ? parseWireTime(at) : null;
        if (time !== null) oldest = Math.min(oldest, time);
      }
      from = oldest - LONG_BEFORE_MS;
    }
    const base = from;
    const put = lines.map((count, at) => ownMessage(chatId, OWN_FROM + at, base + at * APART_MS, count));
    return { ...json, messages: [...heras, ...put.reverse()], more: earlier !== null };
  });
  if (earlier === null) return whole;
  // The later route is asked first: it answers the reads that name `before`, and the other every read besides.
  const before = await alter(page, EARLIER, async (json) => {
    await earlier.open;
    if (typeof json !== "object" || json === null || from === null) return json;
    const base = from;
    const put = Array.from({ length: EARLIER_COUNT }, (_, at) => ownMessage(chatId, EARLIER_FROM + at, base - (EARLIER_COUNT - at) * APART_MS, LINES));
    return { ...json, messages: put.reverse(), more: false };
  });
  return async () => {
    await before();
    await whole();
  };
}

interface Stage {
  page: Page;
  // What the pages of the device ask and are answered.
  seen: Watched;
  // The chat's id, and its own address, `/item/<tag>`.
  chatId: string;
  address: string;
  // The id of the message of John's that the stage sent and hera holds unsent; empty where the stage sent none.
  held: string;
  // Ends the route that makes the chat long.
  restore: () => Promise<void>;
}

// The stage of the tests that scroll: dev-menu's chat, on a device of the
// test's own under no hold, listed, long and at its end.
//
// The session's menu is open, and the chat is opened from the menu of its
// question. With `says`, that text is sent in it, which hera holds unsent
// for the open menu, so that John's message reads `Not sent: a menu or a
// draft is open in the session` with Send again; a test that needs no such
// message says one only where the chat lists none at all, since the long
// chat stands beside a message of hera's. With `answered`, the menu is then
// answered in the pane, so that the session is at its prompt, and takes and
// answers what is sent to it. Then the chat is made long (longChat, or
// `long`), and loaded again: the held message stands eight messages above
// the list's end in a chat that scrolls, and the list stands at its end, as
// every chat that opens does (J226), though the page keeps no mark of a
// message John has seen of it. In a desktop project the mouse is then put on
// the chat's bar, off the list: it stood where the stage last pressed, which
// is in the list of the chat loaded again, and an engine that tells a page
// of a mouse that has not moved (Firefox, after the load) has it at rest on
// the list, which then follows nothing that hera brings (CC-213;
// chat-rests.spec.ts). A test that wheels the list puts the mouse on it.
async function heldInALongChat(
  fresh: BrowserContext,
  p: { says: string | null; answered?: boolean; long?: (page: Page, chatId: string) => Promise<() => Promise<void>> },
): Promise<Stage> {
  const declared = await declareAtADialog();
  const { page, seen } = await ownDevice(fresh, 0);
  await asksAlone(page, MENU, declared);
  await openSessionChat(page, MENU);
  const chatId = (await page.getByTestId("chat").getAttribute("data-item")) ?? "";
  const address = (await page.getByTestId("chat-new-window").getAttribute("href")) ?? "";
  const empty = (await page.getByTestId("message").count()) === 0;
  let held = "";
  if (p.says !== null || empty) {
    held = await said(page, seen, p.says ?? FIRST_TEXT);
    await expect(message(page, held).getByTestId("delivery-line")).toHaveText(NOT_SENT_AT_A_MENU, { timeout: RECORDED_WAIT_MS });
    await expect(message(page, held).getByTestId("send-again")).toBeVisible();
  }
  if (p.answered === true) {
    atItsPrompt();
    later(MENU, "The policy is settled.", { unposted: true });
  }
  const restore = await (p.long ?? ((one: Page) => longChat(one, { before: BEFORE, after: AFTER })))(page, chatId);
  try {
    await paced(page);
    await page.reload();
    await expect(listedChat(page, chatId)).toBeVisible({ timeout: LIVE_WAIT_MS });
    await expect(page.getByTestId("chat-list"), "a chat opens at its end").toHaveAttribute("data-at-end", "true");
    if (!isPhone(test.info())) {
      const frame = await box(page.getByTestId("chat-list"));
      await page.mouse.move(frame.x + frame.width / 2, frame.y / 2);
    }
  } catch (error) {
    await restore();
    throw error;
  }
  return { page, seen, chatId, address, held, restore };
}

// A second tab of the stage's device, at the chat's own address, its chat listed: the tab that a joining message is sent from.
async function secondTab(fresh: BrowserContext, stage: Stage): Promise<Page> {
  const second = await fresh.newPage();
  second.setDefaultTimeout(ACT_WAIT_MS);
  await paced(second);
  await second.goto(stage.address);
  await expect(listedChat(second, stage.chatId)).toBeVisible({ timeout: LIVE_WAIT_MS });
  return second;
}

// A message joins at the list's end while the test watches: `words`, sent
// from the second tab once the clock is past the newest message that a page
// has read, so that it is the chat's newest; awaited until the stage's page
// holds it in its document, after every message the list held. Its id.
async function joins(stage: Stage, second: Page, words: string): Promise<string> {
  const wait = newestRead(stage.seen) + AFTER_THE_NEWEST_MS - Date.now();
  if (wait > 0) await second.waitForTimeout(wait);
  const id = await said(second, stage.seen, words);
  await expect(message(stage.page, id), "the message joins the list of the first tab").toHaveCount(1, { timeout: SECOND_TAB_WAIT_MS });
  const listed = await order(stage.page);
  expect(listed.indexOf(id), "the message joined at the list's end").toBeGreaterThan(listed.indexOf(LAST_AFTER));
  return id;
}

// A finger comes down on the middle of the list and rests there, as the
// first half of touchScroll's gesture has it, with no lift: it drifts by
// DRIFT_PX, down the list, and then lies still. In Chromium the touch is the
// engine's own, through a DevTools session, and the engine begins a scroll
// by that drift, of the few pixels by which the drift is more than it takes
// for a touch to begin to scroll at all, which is awaited: a touch that
// never moved would be a long press to the engine. In WebKit the list is
// sent the events, and its offset is not moved (web/README.md, "WebKit's
// touch scroll is dispatched events"). Either way the list is left within
// what counts as its end. The function given back lifts the finger, once.
async function fingerDown(page: Page): Promise<() => Promise<void>> {
  const list = page.getByTestId("chat-list");
  const at = middle(await box(list));
  const y = (move: number): number => at.y + (DRIFT_PX * move) / DRIFT_MOVES;
  let lifted = false;
  if (test.info().project.use.browserName === "chromium") {
    const before = await listTop(page);
    const devtools = await page.context().newCDPSession(page);
    await devtools.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: at.x, y: y(0), id: FINGER }] });
    for (let move = 1; move <= DRIFT_MOVES; move += 1) {
      await page.waitForTimeout(FRAME_MS);
      await devtools.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: at.x, y: y(move), id: FINGER }] });
    }
    await expect.poll(() => listTop(page), "the finger's drift began a scroll").toBeLessThan(before);
    return async () => {
      if (lifted) return;
      lifted = true;
      try {
        await devtools.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      } finally {
        await devtools.detach();
      }
    };
  }
  const finger = (move: number): { identifier: number; clientX: number; clientY: number } => ({ identifier: FINGER, clientX: at.x, clientY: y(move) });
  const touching = (move: number): object => ({ touches: [finger(move)], targetTouches: [finger(move)], changedTouches: [finger(move)] });
  await list.dispatchEvent("touchstart", touching(0));
  for (let move = 1; move <= DRIFT_MOVES; move += 1) await list.dispatchEvent("touchmove", touching(move));
  return async () => {
    if (lifted) return;
    lifted = true;
    await list.dispatchEvent("touchend", { touches: [], targetTouches: [], changedTouches: [finger(DRIFT_MOVES)] });
  };
}

// What stands in the page at one moment, for the case that holds Send again still under the undo strip.
interface Stood {
  // The undo strip: `E` while it holds nothing, `U` its line with Undo, `B` the bar of the hold besides, `L` its line alone.
  strip: "E" | "U" | "B" | "L";
  // Where Send again stands under the message, as `x y width height`; empty where it is not drawn.
  again: string;
  // How far the chat's list is scrolled.
  top: number;
}

// Every state of the page from now on, as `Stood`, in order: one is read
// after each change of the document and each scroll of the list, and kept
// where it differs from the one before. The function given back reads once
// more and gives them all.
async function watchWhatStands(page: Page, held: string): Promise<() => Promise<Stood[]>> {
  const kept = await page.evaluateHandle((id) => {
    const seen: Stood[] = [];
    const list = document.querySelector('[data-testid="chat-list"]');
    const read = (): Stood => {
      const strip = document.querySelector('[data-testid="strip"]');
      const line = strip?.querySelector('[data-testid="strip-line"]') ?? null, undo = strip?.querySelector('[data-testid="strip-undo"]') ?? null;
      const bar = strip?.querySelector("progress") ?? null;
      const at = document.querySelector('[data-testid="message"][data-message-id="' + id + '"] [data-testid="send-again"]')?.getBoundingClientRect() ?? null;
      return {
        strip: line === null ? "E" : undo === null ? "L" : bar === null ? "U" : "B",
        again: at === null ? "" : [at.x, at.y, at.width, at.height].join(" "),
        top: list?.scrollTop ?? 0,
      };
    };
    let last = "";
    const note = (): void => {
      const one = read(), text = JSON.stringify(one);
      if (text === last) return;
      last = text;
      seen.push(one);
    };
    new MutationObserver(note).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    list?.addEventListener("scroll", note, { passive: true });
    note();
    return { seen, note };
  }, held);
  return () => kept.evaluate((one) => {
    one.note();
    return one.seen;
  });
}

// How far the list's offset is from the end of what it draws, in CSS pixels: 0 at its true end.
function shortOfItsEnd(page: Page): Promise<number> {
  return page.getByTestId("chat-list").evaluate((element) => element.scrollHeight - element.clientHeight - element.scrollTop);
}

// The rows the composer has, by its attribute.
async function composerRows(page: Page): Promise<number> {
  return Number(await page.getByTestId("composer").getAttribute("rows"));
}

// He types DRAFT_WORDS into the composer, which has the focus and holds `draft`, a piece at a time, until the
// composer has `rows` rows, or one more where a piece ran over a row that was nearly full; `each` is asked after each
// piece, with the rows the composer had before it. It gives what the composer then holds.
async function typedToRows(page: Page, draft: string, rows: number, each: (before: number) => Promise<void>): Promise<string> {
  const composer = page.getByTestId("composer");
  let holds = draft;
  for (let piece = 0; piece < MOST_DRAFT_PIECES && (await composerRows(page)) < rows; piece += 1) {
    const before = await composerRows(page);
    await page.keyboard.type(DRAFT_WORDS);
    holds += DRAFT_WORDS;
    await expect(composer).toHaveValue(holds);
    await each(before);
  }
  expect(await composerRows(page), "the composer's rows, of a draft that wraps").toBeGreaterThanOrEqual(rows);
  return holds;
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

// The chat plan's Review Focus 4, by the project's own gesture and press.
// The stage, with the menu answered in the pane. Send again is brought to
// the middle third of the list by John's scroll, and where it stands is
// noted once he scrolls no more. A message joins at the list's end, typed
// into the session, and the session's reply after it: the list and Send
// again stand where they stood. A press at the place noted then hits Send
// again, and the list goes to its end by that act of John's, and keeps it
// through what the act brings, the message sent again and its lines. hera's
// answer to the Send again is kept back for LATE_MS, longer than his act
// alone is fresh: the message joins at her 202, a write of the list's being
// on its way until then, and is his own whenever it comes. The session's
// reply to it is hera's word: under a finger, which rests nowhere, the list
// follows it; under the mouse, which rests on the list where it pressed,
// the reply joins under what shows and the list goes to its end once the
// mouse has left it (CC-213; chat-rests.spec.ts).
async function aPressAfterAScrollHitsSendAgain(fresh: BrowserContext, info: TestInfo): Promise<void> {
  test.setTimeout(LONG_TEST_MS);
  const phone = isPhone(info);
  const text = "Held above the list's end, " + info.project.name + ".";
  const words = "More while John reads, " + info.project.name + ".";
  const stage = await heldInALongChat(fresh, { says: text, answered: true });
  const { page, seen } = stage;
  const late = async (route: Route): Promise<void> => {
    await new Promise((go) => { setTimeout(go, LATE_MS); });
    await route.fallback();
  };
  await page.route(RESENDS, late);
  try {
    const second = await secondTab(fresh, stage);
    const list = page.getByTestId("chat-list"), again = message(page, stage.held).getByTestId("send-again");
    await scrolledTo(page, phone, again);
    await expect(list, "the list stands away from its end").not.toHaveAttribute("data-at-end");
    await page.waitForTimeout(AFTER_A_SCROLL_MS);
    const top = await listTop(page), b = await box(again);

    // A message joins, and the session's reply to it: both at the list's end, which is out of sight.
    let typed = typedIn(MENU);
    const joined = await joins(stage, second, words);
    await typedOnce(MENU, typed, "> " + words);
    await expect.poll(() => agentsAfter(page, joined), { message: "the session's reply joins after the message", timeout: REPLY_WAIT_MS }).toBeGreaterThan(0);
    expect(await listTop(page), "nothing put the list back").toBe(top);
    expect(await box(again), "Send again stands where it stood, to the pixel").toEqual(b);
    await expect(list).not.toHaveAttribute("data-at-end");

    // The press, at the place noted before the messages joined.
    await expect(again, "Send again takes a press").toBeEnabled();
    typed = typedIn(MENU);
    await press(page, phone, middle(b));
    await expect.poll(() => seen.bodies("POST", "/resend"), "one Send again went").toHaveLength(1);
    await expect(list, "John's own act took the list to its end").toHaveAttribute("data-at-end", "true");

    // The Send again is settled: hera took it, the session's pane holds its text, once, and the session's reply has joined.
    await expect.poll(() => seen.responses("POST", "/resend").map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
    const resent = String(member(seen.bodies("POST", "/resend")[0], "resend_id"));
    await typedOnce(MENU, typed, "> " + text);
    await expect.poll(() => agentsAfter(page, resent), { message: "the session's reply to the message sent again joins", timeout: REPLY_WAIT_MS }).toBeGreaterThan(0);
    expect(seen.bodies("POST", "/resend")).toHaveLength(1);
    // And the list kept its end through all that his act brought, the message sent again and its lines: that message
    // stands over the reply, which is hera's. Under the mouse at rest where it pressed the reply is out of sight, and
    // the list says so; the mouse leaves the list, for the chat's bar, and the list goes to its end.
    if (!phone) {
      await expect(list, "the reply joined under what shows, the mouse at rest on the list").not.toHaveAttribute("data-at-end");
      const frame = await box(list), sent = await box(message(page, resent));
      expect(sent.y + sent.height, "the message sent again, in sight: his act's own").toBeLessThanOrEqual(frame.y + frame.height + STILL_PX);
      await page.mouse.move(frame.x + frame.width / 2, frame.y / 2);
    }
    await expect(list).toHaveAttribute("data-at-end", "true");
    await expect.poll(() => list.evaluate((element) => Math.abs(element.scrollHeight - element.clientHeight - element.scrollTop)), "the list's offset against its end")
      .toBeLessThanOrEqual(STILL_PX);
  } finally {
    await page.unroute(RESENDS, late);
    await stage.restore();
  }
}

test("afterAWheelScrollAClickOnSendAgainHitsSendAgain", async ({ fresh }, info) => {
  test.skip(isPhone(info), DESKTOP_ONLY);
  await aPressAfterAScrollHitsSendAgain(fresh, info);
});

test("afterATouchScrollATapOnSendAgainHitsSendAgain", async ({ fresh }, info) => {
  test.skip(!isPhone(info), PHONE_ONLY);
  await aPressAfterAScrollHitsSendAgain(fresh, info);
});

test("aScrollByKeyIsJohnsToo", async ({ fresh, browserName }, info) => {
  test.skip(isPhone(info), DESKTOP_ONLY);
  const stage = await heldInALongChat(fresh, { says: null });
  const { page } = stage;
  try {
    const second = await secondTab(fresh, stage);
    const list = page.getByTestId("chat-list");
    const end = await listTop(page);
    await page.bringToFront();
    await list.focus();
    await page.keyboard.press("PageUp");
    await page.keyboard.press("PageUp");
    await page.waitForTimeout(AFTER_A_SCROLL_MS);
    const top = await atRest(page);
    expect(top, "PageUp scrolls the focused list back, in " + browserName).toBeLessThan(end);
    await joins(stage, second, "More after a key, " + info.project.name + ".");
    expect(await listTop(page), "nothing put the list back").toBe(top);
    await expect(list).not.toHaveAttribute("data-at-end");
  } finally {
    await stage.restore();
  }
});

// W7's Task 23, for John's report that the list jumped to its end while he
// dragged the scroll bar. dev-prose's chat, made long, at its end. The mouse
// comes down four CSS pixels inside the list's right edge, near its foot,
// and is drawn up by 200 with its button down. Where an engine draws a bar
// there the list is scrolled back by it; where it draws none the press
// lands on the list's own padding and the list stays at its end: either way
// the pointer is held on the list's element itself, and the list is at rest
// where the drag put it. Neither of Playwright's headless engines draws one
// (seen in both desktop projects: the list's box is as wide as what it
// holds, and the list stood at its end after the drag), so what this case
// holds in a browser is the pointer held on the list's element; that a real
// bar's press and lift reach the page so is John's to see on the Mac.
// With the button still down the session says more, and a pass pages it: the
// message joins the document, at the list's end; the list's offset is what
// it was, and the list says that it stands at its end no longer. The lift
// keeps no move for later. And the lift was heard: the list goes to its end
// at John's focus in the composer, and what the session says next is
// followed.
//
// The chat has no pill of its own; that the list no longer says `data-at-end`
// is its sign that a message joined out of sight, as under a finger.
test("draggingTheScrollBarWhileTheSessionSaysMoreLeavesTheListWhereHePutIt", async ({ fresh }, info) => {
  test.skip(isPhone(info), DESKTOP_ONLY);
  test.setTimeout(LONG_TEST_MS);
  // The chat is brought into the unread stream, by a question of the session's that a pass pages, and opened from its row.
  later(PROSE, "Which bar do you drag, " + info.project.name + "?", { unposted: true });
  scan();
  const { page, seen } = await ownDevice(fresh, 0);
  await openChat(page, PROSE);
  const chatId = (await page.getByTestId("chat").getAttribute("data-item")) ?? "";
  const restore = await longChat(page, { before: BEFORE, after: AFTER });
  try {
    await paced(page);
    await page.reload();
    await expect(listedChat(page, chatId)).toBeVisible({ timeout: LIVE_WAIT_MS });
    const list = page.getByTestId("chat-list");
    await expect(list, "a chat opens at its end").toHaveAttribute("data-at-end", "true");
    // The session says `words`, once the clock is past the newest message the page has read, so that it is the chat's
    // newest; a pass pages it, and the page holds it in its document after every message the list held.
    const says = async (words: string): Promise<void> => {
      const wait = newestRead(seen) + AFTER_THE_NEWEST_MS - Date.now();
      if (wait > 0) await page.waitForTimeout(wait);
      later(PROSE, words, { unposted: true });
      scan();
      const joined = page.getByTestId("message").filter({ hasText: words });
      await expect(joined, "the message joins the list").toHaveCount(1, { timeout: ROW_WAIT_MS });
      const listed = await order(page);
      expect(listed.indexOf((await joined.getAttribute("data-message-id")) ?? ""), "the message joined at the list's end").toBeGreaterThan(listed.indexOf(LAST_AFTER));
    };

    const frame = await box(list);
    const at = { x: frame.x + frame.width - BAR_INSET_PX, y: frame.y + frame.height - BAR_FOOT_PX };
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    let down = true;
    const lift = async (): Promise<void> => {
      if (!down) return;
      down = false;
      await page.mouse.up();
    };
    try {
      await page.mouse.move(at.x, at.y - DRAG_PX, { steps: DRAG_MOVES });
      await page.waitForTimeout(AFTER_A_SCROLL_MS);
      const top = await atRest(page);
      await says("More while the bar is held, " + info.project.name + "?");
      expect(await listTop(page), "the list while the mouse is down: where the drag put it").toBe(top);
      await expect(list, "the message joined under what shows, and the list was not taken to it").not.toHaveAttribute("data-at-end");
      await lift();
      await page.waitForTimeout(AFTER_A_SCROLL_MS);
      expect(await listTop(page), "the list after the lift: no move was kept for later").toBe(top);
      await expect(list).not.toHaveAttribute("data-at-end");
    } finally {
      await lift();
    }

    // The lift was heard: the list is the screen's to move again.
    await page.getByTestId("composer").click();
    await expect(list, "John's own act took the list to its end").toHaveAttribute("data-at-end", "true");
    await atRest(page);
    await says("And more once the bar is let go, " + info.project.name + "?");
    await expect(list, "what the session says next is followed").toHaveAttribute("data-at-end", "true");
    await expect.poll(() => list.evaluate((element) => Math.abs(element.scrollHeight - element.clientHeight - element.scrollTop)), "the list's offset against its end")
      .toBeLessThanOrEqual(STILL_PX);
  } finally {
    await restore();
  }
});

test("aMessageThatJoinsUnderJohnsFingerDoesNotMoveTheList", async ({ fresh }, info) => {
  test.skip(!isPhone(info), PHONE_ONLY);
  const stage = await heldInALongChat(fresh, { says: null });
  const { page } = stage;
  try {
    const second = await secondTab(fresh, stage);
    const list = page.getByTestId("chat-list");
    // The list stands at its end, and a finger comes down on it and rests: only the finger holds the list.
    const lift = await fingerDown(page);
    try {
      const top = await atRest(page);
      await expect(list, "the list still stands at its end, under the finger").toHaveAttribute("data-at-end", "true");
      await joins(stage, second, "More under the finger, " + info.project.name + ".");
      expect(await listTop(page), "the list while the finger is down").toBe(top);
      await lift();
      await page.waitForTimeout(AFTER_A_SCROLL_MS);
      expect(await listTop(page), "the list after the lift: no move was kept for later").toBe(top);
      await expect(list, "the message joined under what shows, and the list was not taken to it").not.toHaveAttribute("data-at-end");
    } finally {
      await lift();
    }
  } finally {
    await stage.restore();
  }
});

test("aChatOpensAtItsEndAndKeepsItsEndInSight", async ({ fresh }, info) => {
  const stage = await heldInALongChat(fresh, { says: null });
  const { page } = stage;
  try {
    const second = await secondTab(fresh, stage);
    const chat = page.getByTestId("chat"), list = page.getByTestId("chat-list"), bottom = page.getByTestId("chat-bottom"), composer = page.getByTestId("composer");
    const root = page.locator("html");
    // How far the foot of `part` stands under the foot of `frame`, or under its top: above 0 where it stands out of it.
    const under = async (part: Locator, frame: Locator, edge: "foot" | "top"): Promise<number> => {
      const inner = await box(part), outer = await box(frame);
      return inner.y + inner.height - (edge === "foot" ? outer.y + outer.height : outer.y);
    };
    // The stage: the list at its end, and the end of what it draws within its box.
    const end = await box(page.getByTestId("chat-end")), frame = await box(list);
    expect(end.y, "the list's end, within the list").toBeGreaterThanOrEqual(frame.y);
    // The list's offset at its end is a whole number of pixels and the list's own foot is not, where the bottom under it holds a field of
    // one line (41.2 CSS pixels with a fine pointer, where 44 was a control's least): half a pixel for that, besides STILL_PX for the boxes.
    expect(end.y + end.height, "the list's end, within the list").toBeLessThanOrEqual(frame.y + frame.height + 2 * STILL_PX);

    // A message joins: the list is brought to its end again, and the message is in sight.
    const joined = await joins(stage, second, "More at the end, " + info.project.name + ".");
    await expect.poll(() => under(message(page, joined), list, "foot"), "the new message's foot, at or above the list's").toBeLessThanOrEqual(STILL_PX);
    await expect(list).toHaveAttribute("data-at-end", "true");

    // The on-screen keyboard's stand-in. A keyboard comes while John writes,
    // so the composer takes the focus first, which collapses the question
    // pinned over it, and the list is at rest again; then the window grows
    // shorter. The page reads a window that lost so much under a focused
    // field as a keyboard (ui/viewport.ts), and says so on its root, by
    // which it is seen to have measured the window.
    const height = async (): Promise<number> => (await box(list)).height;
    const size = page.viewportSize();
    if (size === null) throw new Error("the window has no size");
    await composer.click();
    await expect(chat).toHaveAttribute("data-writing", "true");
    await expect(page.getByTestId("pinned")).toHaveAttribute("data-collapsed", "true");
    const writing = await rested(page, height);
    await expect(list).toHaveAttribute("data-at-end", "true");
    await page.setViewportSize({ width: size.width, height: KEYBOARD_PX });
    await expect(root).toHaveAttribute("data-keyboard", "open");
    const short = await rested(page, height);
    expect(short, "the list is shorter than it was").toBeLessThan(writing);
    expect(short, "the list shows something of its end").toBeGreaterThan(0);
    // The end stays in sight, over the pinned bottom, which ends within the window with its composer and Send.
    await expect.poll(() => under(page.getByTestId("message").last(), bottom, "top"), "the last message's foot, at or above the bottom's top").toBeLessThanOrEqual(STILL_PX);
    await expect(list).toHaveAttribute("data-at-end", "true");
    for (const part of [composer, page.getByTestId("send"), bottom]) {
      const at = await box(part);
      expect(at.y, "within the shorter window").toBeGreaterThanOrEqual(0);
      expect(at.y + at.height, "within the shorter window").toBeLessThanOrEqual(KEYBOARD_PX + STILL_PX);
    }

    // The first height again: the list is as tall as it was, and at its very end, with no gap under the last message.
    await page.setViewportSize(size);
    await expect(root).not.toHaveAttribute("data-keyboard");
    await expect.poll(height, "the list is as tall as it was").toBe(writing);
    await expect.poll(() => list.evaluate((element) => Math.abs(element.scrollHeight - element.clientHeight - element.scrollTop)), "the list's offset against its end")
      .toBeLessThanOrEqual(STILL_PX);
    await expect(list).toHaveAttribute("data-at-end", "true");
  } finally {
    await stage.restore();
  }
});

// The fix wave's ruling W12 (S7.2: the pinned bottom holds the composer, and
// the messages keep their room). In a window too short for a whole pinned
// question, the composer's panel and the list together, the pinned panels
// give up the room: they scroll in a region of their own (`chat-pins`),
// while the composer, Send and the way out stay in the chat's pane and the
// list keeps its least height. Held with the question whole, no field
// having the focus, and again with the composer focused and the question
// collapsed, which keeps its whole bar.
test("thePinnedPanelsScrollInThemselvesAndTheComposerStaysInThePane", async ({ fresh }, info) => {
  test.skip(!isPhone(info), PHONE_ONLY);
  const stage = await heldInALongChat(fresh, { says: null });
  const { page } = stage;
  try {
    const chat = page.getByTestId("chat"), list = page.getByTestId("chat-list"), bottom = page.getByTestId("chat-bottom"), pins = page.getByTestId("chat-pins");
    const composer = page.getByTestId("composer"), panel = page.getByTestId("pinned");
    await expect(panel, "one question is pinned over the composer").toHaveCount(1);
    await expect(panel, "the question is whole").not.toHaveAttribute("data-collapsed");
    await expect(chat, "the bottom offers the way out").toHaveAttribute("data-bottom", "doneForNow");
    await page.setViewportSize(SHORT_WINDOW);
    const least = LEAST_LIST_REM * (await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize)));

    const bounded = async (state: string): Promise<void> => {
      // The page takes its height at the window's `resize` event, a frame after the window's own number has
      // changed (src/ui/viewport.ts): the pane is awaited within the window, and the bottom at rest, before
      // anything is measured.
      await expect.poll(async () => {
        const at = await box(chat);
        return at.y + at.height;
      }, state + ": the chat's pane, within the window").toBeLessThanOrEqual(SHORT_WINDOW.height + STILL_PX);
      await rested(page, async () => (await box(bottom)).y);
      // The composer, Send and the way out, and the whole bottom with them, within the chat's pane.
      const pane = await box(chat);
      for (const [name, part] of [["composer", composer], ["send", page.getByTestId("send")], ["done-for-now", page.getByTestId("done-for-now")], ["chat-bottom", bottom]] as const) {
        const at = await box(part);
        expect(at.y, state + ": the top of " + name + ", within the pane").toBeGreaterThanOrEqual(pane.y);
        expect(at.y + at.height, state + ": the foot of " + name + ", within the pane").toBeLessThanOrEqual(pane.y + pane.height + STILL_PX);
      }
      // The list keeps its least height, and ends where the bottom begins.
      const messages = await box(list), under = await box(bottom);
      expect(messages.height, state + ": the list's height").toBeGreaterThanOrEqual(least - STILL_PX);
      expect(Math.abs(messages.y + messages.height - under.y), state + ": the list's foot against the bottom's top").toBeLessThanOrEqual(STILL_PX);
      // The pinned panels hold more than their region shows, and the region scrolls: the question's last option is
      // brought into it. In this window the region is lower than one option (seen: 65 CSS pixels against 77), so
      // the option is in the region once it shows as much of itself as the region can show, and a press at the
      // middle of what shows lands on it.
      const heights = await pins.evaluate((element) => ({ whole: element.scrollHeight, shown: element.clientHeight }));
      expect(heights.whole, state + ": the pinned panels hold more than their region shows").toBeGreaterThan(heights.shown);
      const last = panel.getByTestId("option").last();
      await last.scrollIntoViewIfNeeded();
      const option = await box(last), region = await box(pins);
      const top = Math.max(option.y, region.y), foot = Math.min(option.y + option.height, region.y + region.height);
      // The region's offset is a whole number of pixels and neither box's edge is (a line of the look's type is 21.75 CSS pixels), so at the
      // offset nearest its own the option can stand up to half a pixel short of the region's edge, besides the half that STILL_PX allows
      // the boxes' own rounding (seen in WebKit: 0.69 of a pixel).
      expect(foot - top, state + ": how much of the last option shows in the region").toBeGreaterThanOrEqual(Math.min(option.height, region.height) - 2 * STILL_PX);
      expect(foot, state + ": what shows of the last option, within the pane").toBeLessThanOrEqual(pane.y + pane.height + STILL_PX);
      const hit = await last.evaluate((element, at) => element.contains(document.elementFromPoint(at.x, at.y)), { x: option.x + option.width / 2, y: (top + foot) / 2 });
      expect(hit, state + ": a press at the middle of what shows lands on the last option").toBe(true);
    };

    await bounded("the question whole, no focus");
    await composer.click();
    await expect(composer).toBeFocused();
    await expect(chat).toHaveAttribute("data-writing", "true");
    await expect(panel).toHaveAttribute("data-collapsed", "true");
    await bounded("the composer focused, the question collapsed");
  } finally {
    await stage.restore();
  }
});

// The list stands at its end, as John finds a chat that he opens (J226):
// the list says so; it scrolls, its top more than its own height above what
// shows; its offset is within the rule's slack of the end of what it draws
// (SLACK_PX of core/chat/scroll.ts, within which a list stands at its end and
// is moved no further); the newest message's foot stands in the list's box,
// and the end of what the list draws at the list's lower edge, over the
// pinned bottom.
async function standsAtItsEnd(page: Page, what: string): Promise<void> {
  const list = page.getByTestId("chat-list");
  await expect(list, what + ": the list says that it stands at its end").toHaveAttribute("data-at-end", "true");
  await expect.poll(() => list.evaluate((element) => Math.abs(element.scrollHeight - element.clientHeight - element.scrollTop)), what + ": the list's offset against its end")
    .toBeLessThanOrEqual(SLACK_PX);
  const frame = await box(list), newest = await box(page.getByTestId("message").last()), end = await box(page.getByTestId("chat-end"));
  expect(await listTop(page), what + ": the list scrolls, and its top is more than a list's height above what shows").toBeGreaterThan(frame.height);
  expect(newest.y + newest.height, what + ": the newest message's foot, under the list's top").toBeGreaterThan(frame.y);
  expect(newest.y + newest.height, what + ": the newest message's foot, at or above the list's").toBeLessThanOrEqual(frame.y + frame.height + SLACK_PX);
  expect(Math.abs(end.y + end.height - (frame.y + frame.height)), what + ": the end of what the list draws, against the list's lower edge").toBeLessThanOrEqual(SLACK_PX);
  const bottom = await box(page.getByTestId("chat-bottom"));
  expect(newest.y + newest.height, what + ": the newest message's foot, at or above the pinned bottom's top").toBeLessThanOrEqual(bottom.y + SLACK_PX);
}

// J226, John's word of 2026-12-16: "when I select chat questions, they still
// start at the beginning of the conversation, and I have to scroll all the
// way down to the bottom to see what's actually being asked of me ... it
// should never start at the top of that history." Until that day a chat with
// an agent message that John had not seen opened at the first of them, and
// was left there whatever joined (this case was `aChatOpensAtItsFirstUnreadMessage`).
// The same long chat, twice. First as the page has it by itself: it keeps no
// mark of a message seen, so that every message was unread by the old rule,
// which opened such a chat at its top. Then with a mark of the old form set
// by hand at the tenth of the thirty messages put before hera's, as a browser
// paired before that day still holds one: the old rule opened the chat with
// the eleventh at the list's top. Each time the chat opens at its end; the
// mark is read by nothing and written by nothing; and a message that joins
// is followed, the list being at its end.
test("aChatWithUnreadMessagesOpensAtItsEnd", async ({ fresh }, info) => {
  const stage = await heldInALongChat(fresh, { says: null });
  const { page, seen, chatId } = stage;
  try {
    const second = await secondTab(fresh, stage);
    const list = page.getByTestId("chat-list");
    // Both tabs have drawn the chat listed, and the page keeps no mark of it.
    expect(await seenMark(page, chatId), "the page's mark of the last message seen: none is written").toBeNull();
    await standsAtItsEnd(page, "a chat of which the page keeps no mark");

    // The mark is set at the tenth of the thirty messages put before hera's,
    // with the seq that longChat gave it. The first message above it is the
    // first after it that carries a higher seq: the eleventh, wherever
    // hera's lowest seq left longChat a seq for each.
    const mark = seqRead(seen, "m-" + String(BEFORE_FROM + 9));
    if (mark === null) throw new Error("the page read no tenth message of the thirty put before hera's");
    const unread = Array.from({ length: BEFORE - 10 }, (_, at) => "m-" + String(BEFORE_FROM + 10 + at)).find((id) => (seqRead(seen, id) ?? 0) > mark);
    if (unread === undefined) throw new Error("none of the messages after the tenth carries a seq above its own: hera's lowest seq leaves longChat no room");
    await writeSeen(page, chatId, mark);
    await paced(page);
    await page.reload();
    await expect(listedChat(page, chatId)).toBeVisible({ timeout: LIVE_WAIT_MS });

    // The chat opens at its end, and the message at which it opened until J226 is out of sight, above the list.
    await standsAtItsEnd(page, "a chat with a mark kept at its tenth message");
    const first = await box(message(page, unread));
    expect(first.y + first.height, "the first message above the mark, above the list's top").toBeLessThan((await box(list)).y);
    // The mark is as the test wrote it: nothing notes the chat seen.
    expect(await seenMark(page, chatId), "the mark that the test wrote").toBe(mark);

    // A message joins: the list stood at its end, so it is brought to its end again, and the message is in sight.
    const joined = await joins(stage, second, "More at the end of what was unread, " + info.project.name + ".");
    await expect.poll(async () => {
      const at = await box(message(page, joined)), frame = await box(list);
      return at.y + at.height - (frame.y + frame.height);
    }, "the new message's foot, at or above the list's").toBeLessThanOrEqual(STILL_PX);
    await expect(list).toHaveAttribute("data-at-end", "true");
    expect(await seenMark(page, chatId), "the mark that the test wrote, after the message joined").toBe(mark);
  } finally {
    await stage.restore();
  }
});

// J226, as John met it: a chat of the Inbox that he selects from its row,
// on a device that has never drawn it, so that nothing was ever marked seen
// of it. The chat is long from its first read on (longChat, set before the
// row is pressed), and is opened by the row's own control: in the pane
// beside the list where the window is wide, and as the whole screen on a
// phone. It stands at its end at its first drawing, with no reload and no
// mark, and John's own scroll back is left where he put it.
test("aLongChatOpenedFromItsRowStandsAtItsEnd", async ({ fresh }, info) => {
  test.setTimeout(LONG_TEST_MS);
  // The chat is brought into the unread stream, by a question of the session's that a pass pages.
  later(PROSE, "Where does this chat open, " + info.project.name + "?", { unposted: true });
  scan();
  const { page } = await ownDevice(fresh, 0);
  await expect(chatRow(page, PROSE)).toBeVisible({ timeout: ROW_WAIT_MS });
  const chatId = (await chatRow(page, PROSE).getAttribute("data-item")) ?? "";
  const restore = await longChat(page, { before: BEFORE, after: AFTER });
  try {
    await openChat(page, PROSE);
    const list = page.getByTestId("chat-list");
    await expect(page.getByTestId("message"), "the chat is long: the test's messages beside hera's").not.toHaveCount(0);
    expect(await page.getByTestId("message").count()).toBeGreaterThanOrEqual(BEFORE + AFTER + 1);
    await standsAtItsEnd(page, "a long chat opened from its row for the first time");
    expect(await seenMark(page, chatId), "the page's mark of the last message seen: none is written").toBeNull();
    // The first of the thirty, where the chat opened until J226, is far above the list.
    const first = await box(message(page, "m-" + String(BEFORE_FROM)));
    expect(first.y + first.height, "the chat's first message, above the list's top").toBeLessThan((await box(list)).y);
    // He scrolls up for the history: the list is left where he put it, at its end no longer.
    await gesture(page, isPhone(info), -GESTURE_PX);
    await expect(list, "the list stands away from its end, where John scrolled").not.toHaveAttribute("data-at-end");
    const top = await atRest(page);
    await page.waitForTimeout(AFTER_A_SCROLL_MS);
    expect(await listTop(page), "the list stays where John reads").toBe(top);
  } finally {
    await restore();
  }
});

test("focusingTheComposerBringsTheEndIntoSight", async ({ fresh }, info) => {
  const stage = await heldInALongChat(fresh, { says: null });
  const { page } = stage;
  try {
    const list = page.getByTestId("chat-list"), composer = page.getByTestId("composer");
    await gesture(page, isPhone(info), -GESTURE_PX);
    await expect(list, "the list stands away from its end").not.toHaveAttribute("data-at-end");
    await composer.click();
    await expect(composer).toBeFocused();
    await expect(list, "John's focus in the composer took the list to its end").toHaveAttribute("data-at-end", "true");
  } finally {
    await stage.restore();
  }
});

// CC-218: a draft that wraps leaves a list at its end at its true end, with a mouse or with none (the mouse stands on
// the chat's bar in a desktop project, where the stage put it, and a phone project has none; under a mouse at rest
// on the list it is `whatJohnDoesByTheKeyboardIsFollowedUnderAMouseAtRest`). The fault: the composer's rows are
// measured with the composer itself set to one row and given its rows back (src/ui/chat/composerFit.ts), and nothing
// kept the composer's cell as tall as it was meanwhile. For that moment the bottom was shorter and the list taller
// by the rows the composer had grown, a browser bounded the offset of a list at its end in that layout, and the list
// stood short of its end by those rows from the next letter on, the last lines of its newest message behind the
// composer; the bound's scroll event then read as a scroll of John's, and the list was followed no more.
//
// John takes the composer and types a draft into it, a piece at a time, until the composer has DRAFT_ROWS rows, and
// then DRAFT_LETTERS a letter at a time, of which most change no row and one may begin the next, by the width of the
// project's composer. He takes a piece out again by Backspace, and then the whole draft at once, a composer of one
// row again; and puts the whole draft in at once, as a paste does, from one row to all its rows in one input. After
// every step the list stands at the end of what it draws to a pixel, says that it stands at its end, and its newest
// message ends over the bottom. Beside the composer stands the one field that keeps its cell while it is measured
// (src/ui/chat/Composer.tsx), with the composer's rows and no words, in the composer's own box to half a pixel, and
// no node comes to the composer's row or leaves it at any step: a node put in at a letter ends the run of typing
// that an undo takes back in Chromium (audit-59's F1; e2e/chat.spec.ts holds the undo). And the measure's count is
// the composer's own: the draft, put in once more, takes as many rows by the composer's own box. Nothing is sent,
// and the composer is left empty.
test("aDraftThatWrapsLeavesAListAtItsEndAtItsTrueEnd", async ({ fresh }) => {
  const stage = await heldInALongChat(fresh, { says: null });
  const { page } = stage;
  try {
    const list = page.getByTestId("chat-list"), composer = page.getByTestId("composer"), newest = page.getByTestId("message").last();
    const atItsTrueEnd = async (after: string): Promise<void> => {
      expect(await rested(page, () => shortOfItsEnd(page)), "the list's offset against its true end, after " + after).toBeLessThanOrEqual(KEPT_PX);
      await expect(list, "the list says that it stands at its end, after " + after).toHaveAttribute("data-at-end", "true");
      const frame = await box(list), last = await box(newest);
      expect(last.y + last.height, "the newest message's foot against the list's, after " + after).toBeLessThanOrEqual(frame.y + frame.height + KEPT_PX);
      // The field that keeps the composer's cell: one, with the composer's rows and no words; and no node came to the composer's row or left it.
      expect(await page.locator("." + FIT_CLASS).evaluateAll((all) => all.map((one) => [(one as HTMLTextAreaElement).value, (one as HTMLTextAreaElement).rows])),
        "the field that keeps the composer's cell, after " + after).toEqual([["", await composerRows(page)]]);
      expect(await nodesMoved(), "the nodes that came to the composer's row or left it, after " + after).toBe(0);
      // It stands where the composer stands, in the composer's own cell: as wide and as tall, to half a pixel.
      const field = await box(composer), fit = await page.locator("." + FIT_CLASS).evaluate((one) => {
        const at = one.getBoundingClientRect();
        return { x: at.x, y: at.y, width: at.width, height: at.height };
      });
      expect(Math.max(Math.abs(fit.x - field.x), Math.abs(fit.y - field.y), Math.abs(fit.width - field.width), Math.abs(fit.height - field.height)),
        "the field that keeps the composer's cell against the composer's own box, after " + after + ": " + JSON.stringify([fit, field])).toBeLessThanOrEqual(STILL_PX);
    };
    // From here on every node that comes to the composer's row, or leaves it, is counted.
    const moved = await page.locator(".chat-compose").evaluateHandle((row) => {
      const seen = { count: 0 };
      new MutationObserver((records) => {
        for (const one of records) seen.count += one.addedNodes.length + one.removedNodes.length;
      }).observe(row, { childList: true, subtree: true });
      return seen;
    });
    const nodesMoved = (): Promise<number> => moved.evaluate((seen) => seen.count);
    await composer.focus();
    await expect(composer).toBeFocused();
    await atItsTrueEnd("his focus in the composer");

    // The draft grows, a row at a time, and then by letters, the list asked of after each.
    let draft = await typedToRows(page, "", DRAFT_ROWS, (before) => atItsTrueEnd("a piece typed into a draft of " + String(before) + " rows"));
    for (const letter of DRAFT_LETTERS) {
      const before = await composerRows(page);
      await page.keyboard.type(letter);
      draft += letter;
      await expect(composer).toHaveValue(draft);
      await atItsTrueEnd("the letter " + JSON.stringify(letter) + " typed into a draft of " + String(before) + " rows");
    }
    // The rows of the whole draft: DRAFT_ROWS, or a row more where the pieces or the letters ran over a row's end; no more than the composer grows to.
    const rows = await composerRows(page);
    expect([rows >= DRAFT_ROWS, rows <= COMPOSER_ROWS], "the rows of the draft: " + String(rows)).toEqual([true, true]);

    // It shrinks: by a piece, and then to nothing at once.
    for (let letter = 0; letter < DRAFT_WORDS.length; letter += 1) await page.keyboard.press("Backspace");
    await expect(composer).toHaveValue(draft.slice(0, -DRAFT_WORDS.length));
    await atItsTrueEnd("a piece taken out of the draft");
    await composer.selectText();
    await page.keyboard.press("Backspace");
    await expect(composer).toHaveValue("");
    expect(await composerRows(page), "the rows of an empty composer").toBe(1);
    await atItsTrueEnd("the whole draft taken out at once");

    // And grows by every row at once, as at a paste.
    await page.keyboard.insertText(draft);
    await expect(composer).toHaveValue(draft);
    expect(await composerRows(page), "the rows of the draft put in at once").toBe(rows);
    await atItsTrueEnd("the whole draft put in at once");
    await composer.selectText();
    await page.keyboard.press("Backspace");
    await expect(composer).toHaveValue("");
    await atItsTrueEnd("the draft taken out again");

    // The rows are the composer's own count of its text: what the composer itself says of the draft while it has one
    // row, which is how the rows were measured until CC-218. That reading moves the list, so nothing is asked of the
    // list after it.
    await page.keyboard.insertText(draft);
    await expect(composer).toHaveValue(draft);
    expect(await composerRows(page), "the rows of the draft put in again").toBe(rows);
    const own = await composer.evaluate((element) => {
      const field = element as HTMLTextAreaElement, style = getComputedStyle(field), had = field.rows;
      field.rows = 1;
      const height = field.scrollHeight;
      field.rows = had;
      return Math.round((height - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)) / parseFloat(style.lineHeight));
    });
    expect(Math.min(own, COMPOSER_ROWS), "the rows the draft takes in the composer's own box, to the most the composer grows to").toBe(rows);
    await composer.selectText();
    await page.keyboard.press("Backspace");
    await expect(composer).toHaveValue("");
  } finally {
    await stage.restore();
  }
});

// CC-213, what is his own by the keyboard. The mouse rests on the list of a long chat that stands at its end, and
// John works with the keyboard alone, so that the mouse stays where it rests; each step is taken once the time of
// the act before it has passed (HIS_MS), so that it stands by itself. The composer takes the focus, which collapses
// the question pinned over it. He types a letter, and the bottom gives up what stands under an empty composer: the
// list shows more, and stands at the end of what it draws, further up by what it gained, with no room held at its
// foot as there would be for a change of hera's. He takes the letter out again, that part comes back over a list
// that shows less, and the list keeps its end: each key he types is his own. Escape takes the focus out, the pinned question stands whole again over a list that
// shows less still, and the list keeps its end: a key the chat takes is his own. A mouse at rest holds back what
// hera brings (chat-rests.spec.ts), and nothing of his. Nothing is sent, and the composer is left empty.
//
// Between the letter and Escape he types a draft that wraps, to DRAFT_ROWS rows, and takes it out at once (CC-218):
// the composer grows over a list that shows less with each row, and the list stands at its true end after every
// piece, to a pixel and with no room held, under the mouse that rests on it, and again over the composer of one row.
// Until CC-218 the draft of this case was one letter: the composer's rows are measured with the composer itself set
// to one row (src/ui/chat/composerFit.ts), and with nothing to keep the composer's cell meanwhile that laid the list
// out taller for a moment, and a browser then bounded the offset of a list at its end, mouse or none, which the rule
// read as a scroll of John's (read at the base of CC-213 in chromium-desktop: a list at its end stood 116 CSS pixels
// short of it after a draft of five rows).
test("whatJohnDoesByTheKeyboardIsFollowedUnderAMouseAtRest", async ({ fresh }, info) => {
  test.skip(isPhone(info), DESKTOP_ONLY);
  const stage = await heldInALongChat(fresh, { says: null });
  const { page } = stage;
  try {
    const chat = page.getByTestId("chat"), list = page.getByTestId("chat-list"), composer = page.getByTestId("composer"), pinned = page.getByTestId("pinned");
    const shortOfEnd = (): Promise<number> => list.evaluate((element) => element.scrollHeight - element.clientHeight - element.scrollTop);
    const height = async (): Promise<number> => (await box(list)).height;
    const atItsEnd = async (after: string): Promise<void> => {
      await page.waitForTimeout(2 * HIS_MS);
      await expect(list, "the list keeps its end after " + after).toHaveAttribute("data-at-end", "true");
      expect(await shortOfEnd(), "the list's offset against its end, after " + after).toBeLessThanOrEqual(SLACK_PX);
    };
    const at = middle(await box(list));
    await page.mouse.move(at.x, at.y);
    await page.waitForTimeout(2 * HIS_MS);
    await composer.focus();
    await expect(chat).toHaveAttribute("data-writing", "true");
    await expect(pinned).toHaveAttribute("data-collapsed", "true");
    await atItsEnd("his focus in the composer");
    const writing = await rested(page, height), top = await atRest(page);

    // A letter, and the letter taken out: what stands under an empty composer goes and comes back.
    await page.keyboard.type("x");
    await expect(composer).toHaveValue("x");
    const typed = await rested(page, height);
    expect(typed, "the list shows more over a composer that holds text").toBeGreaterThan(writing + SLACK_PX);
    await atItsEnd("the letter he typed");
    expect(Math.abs(top - (await atRest(page)) - (typed - writing)), "the list's offset is less by what the list gained: its true end, and no room").toBeLessThanOrEqual(KEPT_PX);
    await page.keyboard.press("Backspace");
    await expect(composer).toHaveValue("");
    expect(await rested(page, height), "the list shows less over an empty composer").toBeLessThan(typed - SLACK_PX);
    await atItsEnd("the letter he took out");

    // A draft that wraps, typed under the mouse at rest, and taken out at once: the list keeps its true end through every row (CC-218).
    const atItsTrueEnd = async (after: string): Promise<void> => {
      expect(await rested(page, () => shortOfItsEnd(page)), "the list's offset against its true end, after " + after).toBeLessThanOrEqual(KEPT_PX);
    };
    const oneRow = await rested(page, height);
    await typedToRows(page, "", DRAFT_ROWS, (before) => atItsTrueEnd("a piece typed into a draft of " + String(before) + " rows"));
    expect(await rested(page, height), "the list shows less over a composer of " + String(await composerRows(page)) + " rows").toBeLessThan(oneRow - SLACK_PX);
    await atItsEnd("the draft he typed");
    await atItsTrueEnd("the time of his last key");
    await composer.selectText();
    await page.keyboard.press("Backspace");
    await expect(composer).toHaveValue("");
    expect(await composerRows(page), "the rows of an empty composer").toBe(1);
    await atItsTrueEnd("the draft he took out");
    await atItsEnd("the draft he took out");

    // Escape: the focus leaves the composer, and the pinned question stands whole again.
    const empty = await rested(page, height);
    await page.keyboard.press("Escape");
    await expect(chat).not.toHaveAttribute("data-writing");
    await expect(pinned).not.toHaveAttribute("data-collapsed");
    expect(await rested(page, height), "the list shows less under the question that stands whole").toBeLessThan(empty - SLACK_PX);
    await atItsEnd("the key that took the focus out");
  } finally {
    await stage.restore();
  }
});

test("thePlaceIsKeptWhenEarlierMessagesComeAbove", async ({ fresh }, info) => {
  test.setTimeout(LONG_TEST_MS);
  const phone = isPhone(info);
  // hera's first page is said to have more before it, and the read of what stands before is held back until the test has measured.
  let open: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => { open = resolve; });
  const stage = await heldInALongChat(fresh, {
    says: null, long: (page, chatId) => ownLongChat(page, chatId, Array.from({ length: OWN }, () => LINES), { open: opened }),
  });
  const { page } = stage;
  try {
    const asked = page.waitForRequest((request) => request.method() === "GET" && new URL(request.url()).searchParams.has("before"), { timeout: SCROLLED_BACK_WAIT_MS });
    // John scrolls back, by the project's gesture, until the list is near its top: the earlier messages are asked for.
    for (let turn = 0; turn < MOST_GESTURES && (await listTop(page)) >= EARLIER_AT_PX; turn += 1) await gesture(page, phone, -GESTURE_PX);
    expect(await listTop(page), "the list was scrolled to near its top").toBeLessThan(EARLIER_AT_PX);
    await asked;
    await page.waitForTimeout(AFTER_A_SCROLL_MS);
    await atRest(page);
    const before = await order(page);
    const [first = ""] = before;
    const stood = await box(message(page, first));

    // The earlier messages come, above what John reads: the first message that was drawn stands where it stood.
    open();
    const earlier = Array.from({ length: EARLIER_COUNT }, (_, at) => "m-" + String(EARLIER_FROM + at));
    await expect.poll(() => order(page), "the twenty earlier messages are drawn above the rest").toEqual([...earlier, ...before]);
    const stands = await box(message(page, first));
    expect(Math.abs(stands.y - stood.y), "the first message that was drawn, against where it stood").toBeLessThanOrEqual(KEPT_PX);
    expect(Math.abs(stands.x - stood.x)).toBeLessThanOrEqual(KEPT_PX);
    expect(Math.abs(stands.width - stood.width)).toBeLessThanOrEqual(KEPT_PX);
    expect(Math.abs(stands.height - stood.height)).toBeLessThanOrEqual(KEPT_PX);
    const last = await box(message(page, earlier[earlier.length - 1] ?? ""));
    expect(last.y + last.height, "the twenty are above it").toBeLessThanOrEqual(stands.y + KEPT_PX);
  } finally {
    open();
    await stage.restore();
  }
});

// A folded message opened where John reads, as the plan's body has it; the
// name says what the body can fail for. No delivery line changes under it
// here: that a list away from its end is not moved by what joins below is
// the cases' above.
test("aShowMoreWhereJohnReadsLeavesTheReadingInPlace", async ({ fresh }, info) => {
  const phone = isPhone(info);
  // The fourth of the test's own messages has twenty lines, which the list folds: it is not the agent's newest.
  const tall = 3;
  const stage = await heldInALongChat(fresh, {
    says: null, long: (page, chatId) => ownLongChat(page, chatId, Array.from({ length: OWN }, (_, at) => (at === tall ? TALL_LINES : LINES)), null),
  });
  const { page } = stage;
  try {
    const list = page.getByTestId("chat-list"), folded = message(page, "m-" + String(OWN_FROM + tall)), more = folded.getByTestId("show-more");
    await expect(folded).toHaveAttribute("data-folded", "true");
    await scrolledTo(page, phone, more);
    await expect(list, "the list stands away from its end").not.toHaveAttribute("data-at-end");
    await page.waitForTimeout(AFTER_A_SCROLL_MS);
    const top = await listTop(page), stood = await box(folded);
    await press(page, phone, middle(await box(more)));
    await expect(folded).not.toHaveAttribute("data-folded");
    await expect(more).toHaveCount(0);
    const stands = await box(folded);
    expect(stands.height, "the message is drawn whole").toBeGreaterThan(stood.height);
    expect(stands.y, "the top of the message that was opened").toBe(stood.y);
    expect(await listTop(page)).toBe(top);
  } finally {
    await stage.restore();
  }
});

// The pre-flight ruling D5: what stands above the chat's list takes no room
// from it. The undo strip stood in a room of its own between the bar and the
// list, and since J95 stands in the foot band, the screen's last row, whose
// room is there always, so none of its steps, its coming, the bar of its hold, its
// Undo's going, the outcome and its emptying, moves a message, and Send
// again under a message of John's stands still under the finger throughout.
// With the list scrolled away from its end and Send again in view, the
// session's question is answered in the bar pinned over the composer, under
// a hold, and the page's clock stopped: every state of the page from before
// the tap until the strip has emptied holds Send again where it stood.
test("theUndoStripMovesNoSendAgainOfTheList", async ({ fresh }, info) => {
  test.setTimeout(LONG_TEST_MS);
  const phone = isPhone(info);
  // The clock is the test's own from before the first page of the profile.
  await fresh.clock.install();
  const stage = await heldInALongChat(fresh, { says: "Held under the strip, " + info.project.name + "." });
  const { page, seen, chatId } = stage;
  try {
    const list = page.getByTestId("chat-list"), again = message(page, stage.held).getByTestId("send-again");
    const line = page.getByTestId("strip-line"), undo = page.getByTestId("strip-undo");
    // The answer is held, so that the strip offers its Undo for a while.
    await setHold(page, HOLD_S);
    await expect(listedChat(page, chatId)).toBeVisible({ timeout: LIVE_WAIT_MS });
    await expect(list).toHaveAttribute("data-at-end", "true");
    const pinned = page.getByTestId("pinned");
    await expect(pinned).toHaveCount(1);
    const menu = (await pinned.getAttribute("data-item")) ?? "";
    const option = pinned.getByTestId("option").and(page.locator('[data-key="A"]'));
    await expect(option).toBeVisible();
    atItsPrompt();
    const typed = typedIn(MENU);
    await scrolledTo(page, phone, again);
    await expect(list, "the list stands away from its end").not.toHaveAttribute("data-at-end");
    await page.waitForTimeout(AFTER_A_SCROLL_MS);

    // The page's clock stands, the bottom's controls having stood for their settle time.
    await stopClock(page);
    await letPass(page, SETTLE_MS);
    const stood = await watchWhatStands(page, stage.held);
    await option.click();
    await letPass(page, FRAMES_MS);
    // The strip comes with its Undo, and then the bar of its hold, once hera has taken the answer.
    await expect(undo).toBeVisible();
    await expect(page.getByTestId("strip").locator("progress")).toBeVisible({ timeout: WRITE_WAIT_MS });
    // The hold ends by hera's word; the strip holds nothing, then the outcome, then nothing.
    await expect(undo).toHaveCount(0, { timeout: WRITE_WAIT_MS });
    await expect(line).toBeVisible({ timeout: RECORDED_WAIT_MS });
    for (let turn = 0; turn < 10 && (await line.count()) > 0; turn += 1) await letPass(page, OUTCOME_MS);
    await expect(line).toHaveCount(0);
    await page.clock.resume();

    const states = await stood();
    const [first] = states;
    if (first === undefined) throw new Error("no state of the page was read");
    const said = JSON.stringify(states);
    expect(first.again, "Send again is drawn, before the tap").not.toBe("");
    states.forEach((state, turn) => {
      const about = "state " + String(turn) + " (" + state.strip + ") of " + said;
      expect(state.again, about + ": where Send again stands").toBe(first.again);
      expect(state.top, about + ": the list's offset").toBe(first.top);
    });
    expect(states.map((state) => state.strip).join(""), "the strip's steps, of " + said).toMatch(/^E+U*B+E*L+E+$/);
    await expect(list).not.toHaveAttribute("data-at-end");

    // The one answer went by the pinned bar, and the session took it in its pane.
    expect(seen.bodies("POST", "/v1/items/" + menu + "/answer").map((body) => [member(body, "choice"), member(body, "path")])).toEqual([["A", "screen"]]);
    await typedOnce(MENU, typed, "> Keep");
  } finally {
    await stage.restore();
  }
});

// Under 700 no line above the chat's list moves it (W7's Task 17; the pre-flight ruling D5, which the undo strip's
// room already held to). The frame pins the freshness line, the notice and a failed pairing's line in the one
// pane, over the chat, and each took a row of the chat's grid there: the notice's coming took its height from the
// list, whose every message, with Undo and Send again under John's own, then stood elsewhere under the finger, and
// so did a freshness line whose words wrapped. Task 17 laid the notice over the top of the list; since J95 it
// stands in the foot band, under the chat's bottom, and the freshness line kept a row of one height, over which a
// line that wrapped lay; since J116 a chat's page has no such row, and the line is its dot and one word in the bar's
// end, a control of one size. The stage is dev-menu's
// chat, long and at its end, with the session's question pinned over the composer: Chat about this on that
// question, which in the session's own chat opens nothing, is refused by the test in hera's own form, whose line
// the page shows as its passing notice for 2 s; and the page's syncs are given a health that says the scanner
// silent and the notifications down, by which the freshness line gains two segments, in its name. The list's box and
// its last message's are read before, while and after each line stands.
test("noLineAboveTheChatsListMovesIt", async ({ fresh, guard }, info) => {
  test.skip(!isPhone(info), "the phone projects: one pane, in which the lines stand over the chat");
  test.setTimeout(LONG_TEST_MS);
  const stage = await heldInALongChat(fresh, { says: null });
  const { page, seen } = stage;
  try {
    const list = page.getByTestId("chat-list"), notice = page.getByTestId("stream-line"), pinned = page.getByTestId("pinned");
    await expect(pinned).toHaveCount(1);
    const menu = (await pinned.getAttribute("data-item")) ?? "", chat = pinned.getByTestId("escape-chat");
    await expect(chat).toBeEnabled();
    const last = (await page.getByTestId("message").last().getAttribute("data-message-id")) ?? "";
    const watched = '[data-testid="chat-list"], [data-testid="message"][data-message-id="' + last + '"]';
    const scroller = '[data-testid="chat-list"]';
    const before = await standsAtRest(page, watched, scroller);
    expect(Object.keys(before.boxes), "the list and its last message, of " + JSON.stringify(before)).toEqual(["chat-list", "message"]);
    expect(outsideTheWindow(before), "what reaches outside the window").toEqual([]);
    expect([before.notice, before.noticeHeight], "no notice stands yet").toEqual(["", 0]);

    // The passing notice: hera's refusal of the Chat, staged by the test, comes and is gone 2 s on.
    const lift = await refuse(page, "POST", "/v1/items/" + menu + "/chat", CHAT_REFUSED.status, CHAT_REFUSED.code, CHAT_REFUSED.line);
    try {
      await chat.click();
      await expect(notice).toHaveText(CHAT_REFUSED.line);
      const under = await whatStands(page, watched, scroller);
      expect([under.notice, under.noticeHeight > 0], "the notice stands, with its height, in the reading of the list").toEqual([CHAT_REFUSED.line, true]);
      // It stands in the foot band, under the chat's bottom, and the band is where it stood (J95).
      expect(noticeInTheBand(before, under), "the notice inside the band, and the band where it stood, of " + JSON.stringify([before, under])).toBe(true);
      expect(movedSince(before, under), "what moved as the notice came, from " + JSON.stringify(before)).toEqual([]);
      await expect(notice).toHaveText("", { timeout: NOTICE_GONE_MS });
      await expect(chat).toBeEnabled();
      expect(movedSince(before, await whatStands(page, watched)), "what moved as the notice went, from " + JSON.stringify(before)).toEqual([]);
    } finally {
      await lift();
    }
    expect(seen.responses("POST", "/v1/items/" + menu + "/chat").map((answer) => answer.status), "the one Chat, which the test refused").toEqual([CHAT_REFUSED.status]);
    await expect(list).toHaveAttribute("data-at-end", "true");

    // The freshness line: two segments more. On a chat's page the line is its dot and one word in the bar's end
    // (J116, John's ruling of 2026-12-02), a control of one size whatever the line says: the segments are said in
    // its name and drawn nowhere, and its box is the one it had. The page does not hear its stream throughout,
    // which the chat's bottom says of itself in each of the three readings.
    const line = await unheardFreshness(page);
    try {
      const drawn = page.getByTestId("freshness");
      await expect(drawn).toHaveText("Offline");
      const short = await standsAtRest(page, watched), shortBox = await drawn.boundingBox();
      await line.longer();
      await expect(drawn).toHaveAttribute("aria-label", new RegExp(SCANNER_SILENT));
      await expect(drawn, "the bar draws the line's first word and no more").toHaveText("Offline");
      const long = await standsAtRest(page, watched);
      expect([long.freshnessHeight, await drawn.boundingBox()], "the line's control stands as it stood with two segments more, of " + JSON.stringify([short, long])).toEqual([short.freshnessHeight, shortBox]);
      expect(movedSince(short, long), "what moved as the freshness line grew, from " + JSON.stringify(short)).toEqual([]);
      await line.shorter();
      const again = await standsAtRest(page, watched);
      expect([again.freshnessHeight, await drawn.boundingBox()], "and with the two gone").toEqual([short.freshnessHeight, shortBox]);
      expect(movedSince(short, again), "what moved as the freshness line shrank, from " + JSON.stringify(short)).toEqual([]);
    } finally {
      await line.end();
    }
    // The browser wrote its one line for the refusal that the test staged.
    expect(takeLines(guard, UNPROCESSABLE_LINE), "the browser's line for the staged refusal").toBe(1);
  } finally {
    await stage.restore();
  }
});

test("theChatIsLaidOutAtTheThreeWidths", async ({ fresh }, info) => {
  openForm(MENU);
  const { page } = await ownDevice(fresh, 0);
  await openSessionChat(page, MENU);
  const app = page.getByTestId("app"), chat = page.getByTestId("chat"), detail = page.getByTestId("detail");
  // What holds at every width: the pinned bottom ends within the window, the list ends where the bottom begins, and the document is no wider than the window.
  const laidOut = async (layout: string): Promise<{ width: number; height: number }> => {
    await expect(app).toHaveAttribute("data-layout", layout);
    const size = page.viewportSize();
    if (size === null) throw new Error("the window has no size");
    const bottom = await box(page.getByTestId("chat-bottom")), list = await box(page.getByTestId("chat-list"));
    expect(bottom.y + bottom.height, layout + ": the bottom's foot, within the window").toBeLessThanOrEqual(size.height + STILL_PX);
    expect(Math.abs(list.y + list.height - bottom.y), layout + ": the list's foot against the bottom's top").toBeLessThanOrEqual(STILL_PX);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), layout + ": the document's width").toBeLessThanOrEqual(size.width);
    await expect(detail.getByTestId("chat"), layout + ": the chat stands in the detail").toHaveCount(1);
    return size;
  };
  if (isPhone(info)) {
    // One column: the chat is the window's whole, and the stream is not drawn. The bottom navigation, which the look
    // draws across the foot of every root's screen of this layout (the look-and-feel addendum, 3.1), is not drawn
    // under a chat's page nor under an item's (J116, John's ruling of 2026-12-02: "On an item page the tab bar is not
    // drawn (Back returns to the list, where it is)"); the chat's own Back stands in its bar.
    const size = await laidOut("one");
    await expect(app).toHaveAttribute("data-pushed", "true");
    await expect(page.getByTestId("nav")).toBeHidden();
    await expect(page.getByTestId("chat-back")).toBeVisible();
    expect(await box(chat)).toEqual({ x: 0, y: 0, width: size.width, height: size.height });
    await expect(page.getByTestId("stream")).toHaveCount(0);
    await expect(page.getByTestId("list")).toHaveCount(0);
    await expect(page.getByTestId("sidebar")).toHaveCount(0);
    return;
  }
  // Two columns, from 700: the list and the detail, the chat in the detail.
  await page.setViewportSize(TWO_COLUMNS);
  await laidOut("two");
  await expect(page.getByTestId("list")).toBeInViewport();
  await expect(detail).toBeInViewport();
  await expect(page.getByTestId("sidebar")).toHaveCount(0);
  // Three, from 1,100: the sidebar beside them.
  await page.setViewportSize(THREE_COLUMNS);
  await laidOut("three");
  await expect(page.getByTestId("sidebar")).toBeInViewport();
  await expect(page.getByTestId("list")).toBeInViewport();
  await expect(detail).toBeInViewport();
});

// The design's 7.8 and D14: a chat's own address, by its tag, opens it in a
// tab of its own, between turns too. Since J210 a message sent in the first
// tab, where the chat was opened from its row, parks the chat and takes that
// tab's pane on (src/core/chat/goOn.ts, `repliesPark`); the second tab, at
// the chat's own address, keeps the chat on screen, and the session's reply
// joins there, and brings the chat back as a row in the first. dev-prose's
// chat is brought into the unread stream first, by a question of the
// session's that a pass pages, and back into it at the end, for the tests
// after this one, which open it from its row.
test("aChatOpensInASecondTabByItsTag", async ({ fresh }, info) => {
  test.setTimeout(LONG_TEST_MS);
  later(PROSE, "Which tab do you read this in, " + info.project.name + "?", { unposted: true });
  scan();
  const { page, seen } = await ownDevice(fresh, 0);
  await openChat(page, PROSE);
  const chat = page.getByTestId("chat"), composer = page.getByTestId("composer"), link = page.getByTestId("chat-new-window");
  const id = (await chat.getAttribute("data-item")) ?? "";
  const address = (await link.getAttribute("href")) ?? "";
  expect(address).toMatch(/\/item\/[0-9a-f]{16}$/);
  await expect(link).toHaveAttribute("target", "_blank");

  // A second tab at that address shows the same chat, listed.
  const second = await fresh.newPage();
  second.setDefaultTimeout(ACT_WAIT_MS);
  await paced(second);
  await second.goto(address);
  await expect(listedChat(second, id)).toBeVisible({ timeout: LIVE_WAIT_MS });

  // A message sent in the first shows in the second. The session takes it in its pane, and its reply joins in the
  // second, which shows the chat still; the first's pane went on from the chat as hera took the message.
  const typed = typedIn(PROSE);
  const text = "Read in both tabs, " + info.project.name + ".";
  const sent = await said(page, seen, text);
  expect(member(seen.bodies("POST", "/messages")[0], "park"), "the message parks its chat").toBe(true);
  await expect(message(second, sent), "the message, in the second tab").toHaveCount(1, { timeout: SECOND_TAB_WAIT_MS });
  await expect(message(second, sent).getByTestId("message-text")).toHaveText(text);
  await expect(listedChat(page, id), "the first tab's pane went on from the chat").toHaveCount(0);
  await typedOnce(PROSE, typed, "> " + text);
  await expect.poll(() => agentsAfter(second, sent), { message: "the session's reply joins, in the second tab", timeout: REPLY_WAIT_MS }).toBeGreaterThan(0);
  // The reply brought the chat back as a row in the first: opened from it, the reply stands after the message there too.
  await reopened(page, id, REPLY_WAIT_MS);
  await expect.poll(() => agentsAfter(page, sent), { message: "the session's reply joins, in the first tab", timeout: REPLY_WAIT_MS }).toBeGreaterThan(0);

  // Done for now in the first, which the bottom offers again once the composer has changed (S7.2): the unread stream holds the chat no more.
  await composer.fill("x");
  await expect(chat).toHaveAttribute("data-bottom", "send");
  await composer.fill("");
  await expect(chat).toHaveAttribute("data-bottom", "doneForNow", { timeout: RECORDED_WAIT_MS });
  // From the press on, the chat may be out of the stream: whatever becomes of the checks that follow, it is brought back in the `finally`.
  try {
    await page.getByTestId("done-for-now").click();
    await expect.poll(() => seen.responses("POST", "/done").map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
    await openStream(page);
    await expect(chatRow(page, PROSE), "the chat's row has left the stream").toHaveCount(0, { timeout: RECORDED_WAIT_MS });
    await second.close();

    // A third tab at the address: the chat shows again, read by its tag, and offers Next, there being nothing to leave.
    const third = await fresh.newPage();
    third.setDefaultTimeout(ACT_WAIT_MS);
    await paced(third);
    await third.goto(address);
    await expect(listedChat(third, id)).toBeVisible({ timeout: LIVE_WAIT_MS });
    await expect(third.getByTestId("chat")).toHaveAttribute("data-bottom", "next");
    await expect(message(third, sent)).toHaveCount(1);
  } finally {
    // The session asks again, and a pass pages it: the chat is a row of the stream again, for the tests after this
    // one, which open it from its row, and where a check above failed too.
    later(PROSE, "And which tab now, " + info.project.name + "?", { unposted: true });
    scan();
  }
  await expect(chatRow(page, PROSE), "the chat's row is back in the stream").toBeVisible({ timeout: ROW_WAIT_MS });
});
