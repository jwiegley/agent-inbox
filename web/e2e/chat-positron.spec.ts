// A Positron chat end to end (the design's P9, extended to a chat, and its
// section 8; C1.6), against the fixture fleet, in both engines: the chat of
// dev-positron, the fleet's one session of the Positron group. The text of
// such a chat is read from hera each time its screen shows it and lives in
// the page's memory alone. Its screen and the page are titled `Positron
// item`, whatever memory holds, and the session's title stands only over a
// message of the agent's; its entry of the history holds the chat's id and
// the client's own word `from`; after a reload nothing the page keeps holds
// a word of a message, of the message John had half written, of the question
// its session asked, of the session or of that session's pane, and the chat
// lists nothing until its text is read again; a page that is hidden is
// covered and drops what hera served of the chat, while John's own
// half-written message stays in the composer, in memory (John's ruling of
// 2026-11-18, the pre-flight's D2); a pane pushed over the chat keeps that
// half-written message too, in the chat's model, which the page keeps as it
// is while the pane stands in the chat's place (John's J59 of 2026-11-24;
// W7's Task 20), and through a hide of the page meanwhile, as a chat on
// screen keeps it (his J66 of 2026-11-25; the fix wave's Task 52); a message
// that could not be sent stays in the composer and never waits in the
// outbox, and a chat that is not listed sends nothing (the pre-flight's
// D30); and a Positron question pinned over the composer offers no answer
// until its text is read, and is then answered on the version John read,
// with that version's digest.
//
// What the page keeps is read from the page itself (`dump`): every record of
// its database, the cache storage, the title, the URL and the state of the
// history's entry. What it draws is read from its document (`drawn`). What a
// screen's script holds in its memory no test of a page can read: that is
// the unit tests' to hold. A read that a test holds back (`holdBack`) is
// held for a moment only, well inside the time a call of the client waits
// for its answer.
//
// The run has one fleet, which the four projects use one after another. The
// way into dev-positron's chat is the menu of a question of the session's,
// so each test declares one, and ends with it closed: a message of John's
// that is sent in the session's chat closes the session's declared question
// as answered by his own words (gateway/agent_inbox/declared.py, "John's own
// words"), and the last test answers its own on the pinned panel. Each test
// runs on a device of its own (ownDevice), under no hold, and ends once
// dev-positron's pane holds what it sent. In a project the file makes four
// typed operations: three messages and one answer, each typed into
// dev-positron's pane. One test declares no question and writes nothing to
// hera's sessions: `aPaneOverAPositronChatKeepsItsHalfTypedWords` opens the
// chat from the Fleet, by the session's detail and its Chat, which has hera
// open the session's chat, or make it, and types nothing (C3.4), and sends
// no message; and so does, in the desktop projects,
// `aDrawingOfTheItemsScreenAsThePaneGoesLosesNoHalfTypedWord`. The file
// leaves the session at its prompt, with no declared question open, nothing
// held and nothing waiting. And it leaves
// dev-positron's chat in the unread stream, in its rest run, as a Positron
// row: hera made the chat for the first test's call and each message and
// each reply keeps it there; nothing leaves it by Done for now, in any
// project, and the gateway keeps its store across the fleet's resets. So
// every page loaded at the stream after this file reads that row's text
// once, where the row stands in the list's box: one GET of
// `/v1/items?ids=` at the first tick after `live`, which the look's idle
// case lets pass before it listens (e2e/look.spec.ts, ROWS_TEXT_MS).
import type { Locator, Page, Route } from "@playwright/test";
import { seenKey } from "../src/core/store/marks";
import { isItemId, isSessionId } from "../src/core/wire/ids";
import { expect, LIVE_WAIT_MS, paced, test } from "./fixtures";
import type { Guard } from "./fixtures";
import { agentsAfter, message, ownDevice, recordLines, said, taps } from "./support/chat";
import { digestOf, HEX64 } from "./support/digest";
import { readEnv } from "./support/env";
import { declare, paneText, scan, typedIn, typedOnce } from "./support/fleet";
import { openSession } from "./support/fleetPage";
import {
  dump, FRAMES_MS, goOffline, goOnline, itemWrites, letPass, member, open, outbox, RECORDED_WAIT_MS, ROW_WAIT_MS, rowOf, setVisibility, stopClock, takeCutLines,
  WRITE_WAIT_MS,
} from "./support/page";
import type { Watched } from "./support/page";

// The session these tests chat with, the fleet's one session of the Positron group.
const POSITRON = "dev-positron";
// The question that each test declares for it, with its two options.
const ASK = "Retry the fixture shard on lane seven?";
const DECLARATION: readonly string[] = ["--ask", ASK, "--option", "A|Retry it", "--option", "B|Skip it"];
// What John writes: a message, the message he leaves half written, the message of the test that hides the page, and
// the message whose first send is cut on its way.
const STATUS_TEXT = "Lane seven status, please.";
const HALF_WRITTEN = "half a thought about lane seven";
const AGAIN_TEXT = "The status of lane seven, again.";
const CLEAR_TEXT = "Is lane seven clear?";
// Words of the messages, of the question, of its options and of the session, which nothing the page keeps may hold.
const WORDS: readonly string[] = ["lane seven", "Lane seven status", "half a thought", "Retry it", "Skip it", POSITRON];
// What dev-positron's pane shows once it has taken option A.
const RETRIED = "> Retry it";
// What the session replies to every message (`_ANY` of gateway/agent_inbox/devfleet/talkback.py).
const REPLY = "Noted.";
// What stands where a Positron chat's text is not held, and as its screen's and the page's title always (the design, section 8).
const POSITRON_ITEM = "Positron item";
// The lines under the composer (C11.7): of a message that was not sent and stays in the composer, and of a chat that is not listed.
const NOT_SENT = "Not sent \u00B7 Send";
const OFFLINE_OPENS = "Offline: opens when hera answers";
// hera's lines under a message on its way (C11.4), each as hera composed it.
const ON_ITS_WAY = /^(?:Sending|Saved|Sent; no reply matched yet|Sent \d{2}:\d{2}:\d{2})$/;
// A chat's id (C0.5), and the path of a chat's own address.
const CHAT_ID = /^chat:[0-9a-f]{8}-\d+$/;
const ITEM_PATH = /^\/item\/[0-9a-f]{16}$/;
// The fewest characters of a text that is searched for inside the strings of what the page keeps: a shorter one,
// as the session's reply `Noted.`, may stand inside another's words, and is searched for as a whole string.
const LONG_LINE = 10;
// What the pane's program draws before a line of the session's: `> ` before a line that was typed, the bullet
// before a response's first line, and the composer's prompt (gateway/agent_inbox/devfleet/panes.py, `composer`,
// `_said`). A stored message would hold the line without them.
const PANE_PREFIXES: readonly string[] = ["> ", "\u23FA ", "\u276F "];
// The lines that the fleet's programs draw in every session's pane alike, which are no word of dev-positron's: the
// response that every declared question begins with, which a personal session's question holds too and the page
// may rightly keep of it (`DECLARED_LEAD` of gateway/agent_inbox/devfleet/fleet.py), and the composer's footer.
const FLEETS_OWN: readonly string[] = ["Declared by the development fleet.", "\u23F5\u23F5 bypass permissions on (shift+tab to cycle)"];
// A line of the pane that is a rule and no words.
const RULE_LINE = /^[\u2500-\u257F]+$/;
// How long a hidden page is given before its reads are counted: two of the page's ticks (`TICK_MS` of
// src/main.tsx, 1 s), at which a page that read while hidden would begin its read, and a margin.
const HIDDEN_SETTLE_MS = 2_500;

// How long a screen has to read its text once the read that brings it is let go.
const TEXT_WAIT_MS = 10_000;
// How long hera has to say a question just declared a second time: its item comes at one revision and goes to the
// next within seconds, and a row whose text was read at the first is drawn withheld again at the second, until its
// text is read anew (web/README.md, "The waits a spec respects"; the same time as e2e/positron.spec.ts gives it).
const SECOND_WORD_MS = 12_000;
// How long the session has to reply to a message, and the reply to join the chat.
const REPLY_WAIT_MS = 60_000;
// How long a test looks for a request that must not have gone.
const NOTHING_SENT_MS = 2_000;
// A test waits for the fleet to page its question, for hera to say it twice, for the pane and for the session's reply.
const POSITRON_TEST_MS = 240_000;
// A width of a desktop's window that leaves the inspector no room beside the detail (INSPECTOR_FROM_EM of core/side/inspector.ts: from 1,376 it has).
const NO_INSPECTOR_PX = 1_350;
// How far a thing may stand outside a box and still count as within it, in CSS pixels.
const STILL_PX = 0.5;
// The POST of a message to a chat.
const POSTS = "**/v1/chats/*/messages";

// The agent's messages of the chat's list.
const AGENTS = '[data-testid="message"][data-from="agent"]';

// The question declared for dev-positron and paged: its item's id.
function ask(): string {
  const id = "ask:" + declare(POSITRON, [...DECLARATION]);
  scan();
  return id;
}

// The reads of the chat `chatId`: of the chat whole, and of a page of its messages.
function readsOf(chatId: string): (url: URL) => boolean {
  return (url) => url.pathname === "/v1/items/" + chatId || url.pathname === "/v1/chats/" + chatId + "/messages";
}

// The read of the item `id` whole.
function wholeReadsOf(id: string): (url: URL) => boolean {
  return (url) => url.pathname === "/v1/items/" + id;
}

// The reads of a page of the chat `chatId`'s messages, which a chat's own screen alone makes.
function pageReadsOf(chatId: string): (url: URL) => boolean {
  return (url) => url.pathname === "/v1/chats/" + chatId + "/messages";
}

interface Held {
  // How many reads have been held back or passed on so far.
  asked(): number;
  // Every read held goes on to hera, and every later one goes at once.
  letGo(): void;
}

// From now on each read of the page that `named` picks, a GET, waits,
// unanswered, until `letGo` is called, and then goes on to hera as it
// stands: what the page shows meanwhile is what it shows before the text has
// come. A write to the same path is passed on at once.
async function holdBack(page: Page, named: (url: URL) => boolean): Promise<Held> {
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => { release = resolve; });
  let asked = 0;
  await page.route(named, async (route) => {
    if (route.request().method() !== "GET") {
      await route.fallback();
      return;
    }
    asked += 1;
    await released;
    await route.continue();
  });
  return { asked: () => asked, letGo: () => { release(); } };
}

// The chat's screen once a page of the chat `id`'s messages has come.
function listedChat(page: Page, id: string): Locator {
  return page.locator('[data-testid="chat"][data-listed="true"][data-item="' + id + '"]');
}

// The question pinned over the composer for the item `id`, and its option of the key `key`.
function pinnedOf(page: Page, id: string): Locator {
  return page.locator('[data-testid="pinned"][data-item="' + id + '"]');
}
function pinnedOption(page: Page, id: string, key: string): Locator {
  return pinnedOf(page, id).getByTestId("option").and(page.locator('[data-key="' + key + '"]'));
}

// The chat's screen, and what stands in it: its title, its list, the composer, Send, and the line under the composer.
function chat(page: Page): { screen: Locator; title: Locator; list: Locator; composer: Locator; send: Locator; line: Locator } {
  return {
    screen: page.getByTestId("chat"), title: page.getByTestId("chat-title"), list: page.getByTestId("chat-list"), composer: page.getByTestId("composer"),
    send: page.getByTestId("send"), line: page.getByTestId("chat-line"),
  };
}

// The bodies of the messages that the context's pages posted so far, a message cut on its way among them, and what hera answered each, by its status.
function posted(seen: Watched): unknown[] {
  return seen.bodies("POST", "/messages");
}
function answered(seen: Watched): number[] {
  return seen.responses("POST", "/messages").map((answer) => answer.status);
}

// Everything the page draws, as its document's markup: the text and every
// attribute of every element, under the cover or not. What a field holds as
// its value is no part of it.
function drawn(page: Page): Promise<string> {
  return page.evaluate(() => document.documentElement.outerHTML);
}

// Every string that `value` holds, at any depth, a key of an object not among them.
function stringsOf(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (typeof value !== "object" || value === null) return [];
  return Object.values(value).flatMap(stringsOf);
}

// The lines of dev-positron's pane as a stored message would hold them: each without the white space about it and
// without what the pane's program draws before it (PANE_PREFIXES), of LONG_LINE characters or more, and none of
// the lines that the fleet's programs draw in every pane alike (FLEETS_OWN, a rule).
function paneLines(): string[] {
  const bare = (line: string): string => {
    const drawn = line.trim();
    const prefix = PANE_PREFIXES.find((one) => drawn.startsWith(one));
    return prefix === undefined ? drawn : drawn.slice(prefix.length).trim();
  };
  return paneText(POSITRON).split("\n").map(bare).filter((line) => line.length >= LONG_LINE && !FLEETS_OWN.includes(line) && !RULE_LINE.test(line));
}

// What the chat's list draws of its messages: the text of each message of the agent's, whole and line by line, and
// the id of every message, the agent's and John's.
interface Shown { texts: string[]; ids: string[] }

// What the chat's list draws now (Shown), which must hold a message of the agent's: read while the chat is listed,
// before the page is loaded again or hidden, for the search of what the page keeps after.
async function shownInTheList(page: Page): Promise<Shown> {
  const whole = await page.locator(AGENTS).getByTestId("message-text").evaluateAll((all) => all.map((one) => (one instanceof HTMLElement ? one.innerText : one.textContent ?? "")));
  const ids = await page.getByTestId("message").evaluateAll((all) => all.map((one) => one.getAttribute("data-message-id") ?? ""));
  const texts = new Set<string>();
  for (const text of whole) for (const one of [text, ...text.split("\n")]) if (one.trim() !== "") texts.add(one.trim());
  expect(texts.size, "the list draws a message of the agent's, with its text").toBeGreaterThan(0);
  expect(ids.filter((id) => id !== "").length, "each message of the list is drawn with its id").toBe(ids.length);
  return { texts: [...texts], ids };
}

// Whether `text` names the message `id`: it is the id, or holds it with no letter, digit or hyphen about it, so
// that `m-15` is not found in `m-150`.
function names(text: string, id: string): boolean {
  let from = text.indexOf(id);
  while (from !== -1) {
    const before = text[from - 1] ?? "", after = text[from + id.length] ?? "";
    if (!/[0-9A-Za-z-]/.test(before) && !/[0-9A-Za-z-]/.test(after)) return true;
    from = text.indexOf(id, from + 1);
  }
  return false;
}

// The store of the answer journal in what the page keeps, and the one kind a message's row is signed as there
// (src/core/security/journal.ts).
const JOURNAL = "journal";
const SIGNED_AS_A_MESSAGE = "message";

// Everything the page keeps (`dump`), which holds no word of the chat, of
// the question, of the session or of that session's pane, and, with
// `shown`, no text of a message of the agent's that the list drew and no id
// of a message it drew, but for John's own in his journal (below): as
// parsed JSON.
//
// A word of WORDS is searched for in the dump's text as it stands. A line
// of the pane and a text of a message may hold a quotation mark or a
// backslash, which the dump's JSON writes escaped: each is searched for as
// JSON writes it, and a text shorter than LONG_LINE as a whole string of
// the parsed dump, at any depth. An id is searched for in every string of
// the parsed dump, a record's key among them, and in the dump's text as it
// stands, where a key of an object is found too, as of a map kept by
// message id, which is no string of the parsed dump (stringsOf): an id is
// the surest sign that a message was stored.
//
// `signed` names the ids of `shown` that are messages John sent from this
// device, a Positron chat's too. Each of those the page keeps in one place
// and no other: as the key of one row of the store `journal`, whose value
// is `{ kind: "message", at }` with `at` a number and no other member. That
// is the answer journal (the design's 5.5 and 7.3): the client records every
// id this device signs under, before it signs the request, so that an id
// hera attributes to the device and the journal lacks shows the use of a
// copied key; it keeps the id and never a text. So such an id is searched
// for as every other id is, in what the page keeps less that one row, and
// is found nowhere there: in no other store, in no value, in no other key.
// The id of every other message drawn, the agent's and one John sent from
// another device, is found nowhere at all, the journal among the places.
async function keepsNoWord(page: Page, when: string, shown: Shown | null = null, signed: readonly string[] = []): Promise<unknown> {
  const kept = await dump(page);
  const parsed: unknown = JSON.parse(kept);
  const strings = stringsOf(parsed);
  const holds = (text: string): boolean =>
    (text.length >= LONG_LINE ? kept.includes(JSON.stringify(text).slice(1, -1)) : strings.some((one) => one.trim() === text));
  for (const text of WORDS) expect(kept.includes(text), "what the page keeps " + when + " holds: " + text).toBe(false);
  for (const line of paneLines()) expect(holds(line), "what the page keeps " + when + " holds the pane's line: " + line).toBe(false);
  for (const text of shown?.texts ?? []) expect(holds(text), "what the page keeps " + when + " holds the text of a message of the agent's: " + text).toBe(false);
  for (const id of signed) expect(shown?.ids ?? [], "the message " + id + ", which John sent from this device, is one the list drew").toContain(id);
  for (const id of shown?.ids ?? []) {
    if (!signed.includes(id)) {
      expect(strings.filter((one) => names(one, id)), "what the page keeps " + when + " names the message " + id).toEqual([]);
      expect(names(kept, id), "the text of what the page keeps " + when + " names the message " + id + ", as a key or in a value").toBe(false);
      continue;
    }
    // John's own message: its one row of the journal, in its exact shape, and nothing of the id anywhere else.
    const rows = recordsOf(parsed, JOURNAL).filter((one) => member(one, "key") === id);
    expect(rows, "the journal's rows under the message " + id + " " + when).toStrictEqual([{ key: id, value: { kind: SIGNED_AS_A_MESSAGE, at: expect.any(Number) } }]);
    const rest = lessTheRow(parsed, JOURNAL, id);
    expect(stringsOf(rest).filter((one) => names(one, id)), "what the page keeps " + when + " outside its journal's row names the message " + id).toEqual([]);
    expect(names(JSON.stringify(rest), id), "the text of what the page keeps " + when + " outside its journal's row names the message " + id + ", as a key or in a value").toBe(false);
  }
  return parsed;
}

// The records of the store `store` in what the page keeps, each with its key.
function recordsOf(kept: unknown, store: string): unknown[] {
  const records: unknown = member(member(kept, "stores"), store);
  if (!Array.isArray(records)) throw new Error("the dump names no store " + store);
  const all: unknown[] = records;
  return all;
}

// What the page keeps (`kept`, the parsed dump) less the records of the store `store` whose key is exactly `key`:
// every other store, every other record of that store, the caches, the title, the address and the state, as they stand.
function lessTheRow(kept: unknown, store: string, key: string): unknown {
  const stores: unknown = member(kept, "stores");
  if (typeof kept !== "object" || kept === null || typeof stores !== "object" || stores === null) throw new Error("the dump names no stores");
  return { ...kept, stores: { ...stores, [store]: recordsOf(kept, store).filter((one) => member(one, "key") !== key) } };
}

// The records of that store that name the chat `chatId`, in a key or in a value.
function ofTheChat(kept: unknown, store: string, chatId: string): unknown[] {
  return recordsOf(kept, store).filter((one) => JSON.stringify(one).includes(chatId));
}

// The mark of the last message seen that the page keeps of the chat `chatId`, as its record holds it; null while it keeps none.
async function seenMark(page: Page, chatId: string): Promise<unknown> {
  const kept: unknown = JSON.parse(await dump(page));
  return member(recordsOf(kept, "marks").find((one) => member(one, "key") === seenKey(chatId)), "value") ?? null;
}

// The question `id`, opened from its row once the row reads its session's
// title and its question, and goes on reading them once hera has said the
// question a second time: the item's screen shows it with its options.
async function openTheQuestion(page: Page, id: string): Promise<void> {
  const row = rowOf(page, id), title = row.getByTestId("row-title");
  await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
  await row.scrollIntoViewIfNeeded();
  await expect(title).toHaveText(POSITRON, { timeout: ROW_WAIT_MS });
  await page.waitForTimeout(SECOND_WORD_MS);
  await expect(title).toHaveText(POSITRON, { timeout: ROW_WAIT_MS });
  await expect(row.getByTestId("row-line")).toHaveText(ASK);
  await open(page, row);
}

// The chat of the session that asks the item on screen, opened from that
// item's menu (`Chat with the session`) and awaited until it is listed: the
// chat's id.
async function chatFromTheMenu(page: Page): Promise<string> {
  await page.getByTestId("item-menu").click();
  await page.getByTestId("menu-chat").click();
  const listed = page.locator('[data-testid="chat"][data-listed="true"]');
  await expect(listed, "dev-positron's chat, listed").toBeVisible({ timeout: WRITE_WAIT_MS });
  const id = (await listed.getAttribute("data-item")) ?? "";
  expect(id, "the chat's id").toMatch(CHAT_ID);
  return id;
}

// dev-positron's chat, opened with no question of the session's: from the
// Fleet, by the session's detail and its Chat, which has hera open the chat
// or make it and types nothing (C3.4), and awaited until it is listed: the
// session's id, and the chat's.
async function chatFromTheFleet(page: Page): Promise<{ session: string; chatId: string }> {
  await page.getByTestId("nav-fleet").click();
  await expect(page.getByTestId("fleet-header"), "the Fleet's own line names hera's sessions").toContainText("hera ", { timeout: LIVE_WAIT_MS });
  const session = await openSession(page, POSITRON);
  await page.getByTestId("detail-chat").click();
  const chatId = "chat:" + session;
  await expect(listedChat(page, chatId), "dev-positron's chat, listed").toBeVisible({ timeout: WRITE_WAIT_MS });
  expect(chatId, "the chat's id").toMatch(CHAT_ID);
  return { session, chatId };
}

// The question `id` stands pinned over the composer, its text read, with its options.
async function pinnedWithItsOptions(page: Page, id: string): Promise<void> {
  await expect(pinnedOf(page, id), "the session's question, pinned over the composer").toHaveAttribute("data-bar", "options", { timeout: TEXT_WAIT_MS });
}

// The question `id`, which stood pinned over the composer, is closed: hera
// took John's message in its session's chat for his answer, and its panel
// reads what it resolved on, or has left.
async function closedByJohnsWords(page: Page, id: string): Promise<void> {
  await expect.poll(() => pinnedOf(page, id).evaluateAll((panels) => (panels.length === 0 ? "gone" : panels[0]?.getAttribute("data-bar") ?? "none")),
    { message: "the declared question is resolved, or has left", timeout: RECORDED_WAIT_MS }).toMatch(/^(?:resolved|gone)$/);
}

// How far `part` stands outside the box of `frame`, above it or below it: 0 where it is within it.
async function outside(part: Locator, frame: Locator): Promise<number> {
  const inner = await part.boundingBox(), outer = await frame.boundingBox();
  if (inner === null || outer === null) throw new Error("what is measured is not drawn");
  return Math.max(0, outer.y - inner.y, inner.y + inner.height - (outer.y + outer.height));
}

// The lines that Chromium wrote for the requests a test cut are taken out of the guard: at least one there, and none in WebKit, which writes none.
function takeTheCut(guard: Guard, engine: string): void {
  const taken = takeCutLines(guard);
  if (engine === "chromium") expect(taken, "Chromium's lines for the requests that were cut").toBeGreaterThan(0);
  else expect(taken, "WebKit writes no line for a request that was cut").toBe(0);
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

test("noTextOfAPositronChatOutlivesItsScreen", async ({ fresh }) => {
  test.setTimeout(POSITRON_TEST_MS);
  const id = ask();
  const { page, seen } = await ownDevice(fresh, 0);
  await openTheQuestion(page, id);
  const chatId = await chatFromTheMenu(page);
  const { screen, title, composer } = chat(page);
  const newestAgent = page.locator(AGENTS).last();
  await pinnedWithItsOptions(page, id);

  // The screen and the page are titled `Positron item`, and the screen says that the chat is a Positron one.
  await expect(screen).toHaveAttribute("data-positron", "true");
  await expect(title).toHaveText(POSITRON_ITEM);
  await expect(page).toHaveTitle(POSITRON_ITEM);

  // A message: it shows, with one of hera's lines under it, and the session's reply joins after it, under the session's title.
  const lines = await recordLines(page);
  const typed = typedIn(POSITRON);
  const mine = await said(page, seen, STATUS_TEXT);
  await expect.poll(() => answered(seen), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  await expect(message(page, mine).getByTestId("message-text")).toHaveText(STATUS_TEXT);
  await expect.poll(() => lines.delivery(mine), { message: "the lines under the message", timeout: REPLY_WAIT_MS }).toContainEqual(expect.stringMatching(ON_ITS_WAY));
  await expect.poll(() => agentsAfter(page, mine), { message: "an agent message joins after John's", timeout: REPLY_WAIT_MS }).toBeGreaterThan(0);
  await expect(newestAgent.getByTestId("message-name")).toHaveText(POSITRON);
  await expect(title).toHaveText(POSITRON_ITEM);
  await expect(page).toHaveTitle(POSITRON_ITEM);
  await typedOnce(POSITRON, typed, "> " + STATUS_TEXT);
  await closedByJohnsWords(page, id);

  // Half a message is written and left. The entry of the history holds the chat's id and the client's own word, and
  // nothing the page keeps holds a word, with the chat on screen and its composer written in.
  await composer.fill(HALF_WRITTEN);
  await expect(composer).toHaveValue(HALF_WRITTEN);
  expect(await page.evaluate(() => history.state as unknown)).toEqual({ v: 1, item_id: chatId, from: "item" });
  // What the list draws, read before the reload: the session's reply among its texts, and John's message among its ids.
  const shown = await shownInTheList(page);
  expect(shown.texts, "the session's reply is drawn").toContain(REPLY);
  expect(shown.ids, "John's message is drawn").toContain(mine);
  await keepsNoWord(page, "while the chat is on screen", shown, [mine]);

  // After a reload the chat lists nothing and reads `Positron item`, and its composer is empty, until its text is read again.
  const reads = await holdBack(page, readsOf(chatId));
  await paced(page);
  await page.reload();
  await expect(screen).toHaveAttribute("data-item", chatId, { timeout: LIVE_WAIT_MS });
  await expect.poll(reads.asked, { message: "the chat is asked for again", timeout: LIVE_WAIT_MS }).toBeGreaterThan(0);
  await expect(screen).not.toHaveAttribute("data-listed");
  await expect(screen).toHaveAttribute("data-positron", "true");
  await expect(title).toHaveText(POSITRON_ITEM);
  await expect(page).toHaveTitle(POSITRON_ITEM);
  await expect(page.getByTestId("message")).toHaveCount(0);
  await expect(composer).toHaveValue("");

  // And nothing the page keeps holds a word of the messages, of the half-written one, of the question, of its
  // options, of its session or of that session's pane.
  const kept = await keepsNoWord(page, "after the reload", shown, [mine]);
  expect(member(kept, "title")).toBe(POSITRON_ITEM);
  expect(new URL(String(member(kept, "href"))).pathname).toMatch(ITEM_PATH);
  // The entry's state names the chat, and every string in it is the client's own word or has a form of C0.5's.
  const state = member(kept, "state");
  expect(member(state, "item_id")).toBe(chatId);
  for (const text of stringsOf(state)) expect(text === "item" || isItemId(text) || isSessionId(text), "a string of the history's state: " + text).toBe(true);
  // No draft and no waiting message of the chat is stored.
  expect(ofTheChat(kept, "drafts", chatId), "the drafts of the chat").toEqual([]);
  expect(ofTheChat(kept, "outbox", chatId), "the outbox's records of the chat").toEqual([]);

  // The text is read again: the chat lists its messages, under the same titles, and its composer is still empty.
  reads.letGo();
  await expect(listedChat(page, chatId)).toBeVisible({ timeout: TEXT_WAIT_MS });
  await expect(message(page, mine).getByTestId("message-text")).toHaveText(STATUS_TEXT);
  await expect(newestAgent.getByTestId("message-name")).toHaveText(POSITRON);
  await expect(title).toHaveText(POSITRON_ITEM);
  await expect(page).toHaveTitle(POSITRON_ITEM);
  await expect(composer).toHaveValue("");
  // Of the chat the page keeps the mark of the last message seen, a number and a time, and still no word.
  await expect.poll(() => seenMark(page, chatId), "the mark of the last message seen").toEqual({ seq: expect.any(Number), at: expect.any(Number) });
  await keepsNoWord(page, "once the chat is listed again", shown, [mine]);
});

test("hidingThePageDropsAPositronChatsText", async ({ fresh }) => {
  test.setTimeout(POSITRON_TEST_MS);
  const id = ask();
  const { page, seen } = await ownDevice(fresh, 0);
  await openTheQuestion(page, id);
  const chatId = await chatFromTheMenu(page);
  const { screen, list, composer } = chat(page);
  const cover = page.getByTestId("cover"), messages = page.getByTestId("message");
  await pinnedWithItsOptions(page, id);

  // The chat's messages on screen: one of John's, typed into the pane, and the session's reply after it.
  const typed = typedIn(POSITRON);
  const mine = await said(page, seen, AGAIN_TEXT);
  await expect.poll(() => agentsAfter(page, mine), { message: "an agent message joins after John's", timeout: REPLY_WAIT_MS }).toBeGreaterThan(0);
  await typedOnce(POSITRON, typed, "> " + AGAIN_TEXT);
  await closedByJohnsWords(page, id);
  await expect(message(page, mine).getByTestId("message-text")).toHaveText(AGAIN_TEXT);
  // Half a message is written and left, and the list stands at its end, where John's own acts took it.
  await composer.fill(HALF_WRITTEN);
  await expect(list).toHaveAttribute("data-at-end", "true");
  await expect(cover).toBeHidden();
  // What the list draws, read before the page is hidden: the session's reply among its texts, and John's message among its ids.
  const shown = await shownInTheList(page);
  expect(shown.texts, "the session's reply is drawn").toContain(REPLY);
  expect(shown.ids, "John's message is drawn").toContain(mine);

  // Hidden, the page is covered and the chat lists nothing: no message is in the document, and no word of one, of the
  // question or of the session is drawn or kept. A hidden page asks for no text.
  const reads = await holdBack(page, readsOf(chatId));
  await setVisibility(page, "hidden");
  await expect(cover).toBeVisible();
  await expect(messages).toHaveCount(0);
  await expect(screen).not.toHaveAttribute("data-listed");
  const hidden = await drawn(page);
  for (const text of WORDS) expect(hidden.includes(text), "what the hidden page draws holds: " + text).toBe(false);
  for (const id of shown.ids) expect(names(hidden, id), "what the hidden page draws names the message " + id).toBe(false);
  await keepsNoWord(page, "while it is hidden", shown, [mine]);
  // The hidden page is given its ticks before its reads are counted: a read that it made would be begun at one.
  await page.waitForTimeout(HIDDEN_SETTLE_MS);
  expect(reads.asked(), "a hidden page asks for no text").toBe(0);

  // Shown again, the chat lists nothing until the read it then makes has brought its text back; John's own
  // half-written message is in the composer still.
  await setVisibility(page, "visible");
  await expect(cover).toBeHidden();
  await expect.poll(reads.asked, { message: "the chat is asked for again", timeout: LIVE_WAIT_MS }).toBeGreaterThan(0);
  await expect(messages).toHaveCount(0);
  await expect(screen).not.toHaveAttribute("data-listed");
  await expect(composer).toHaveValue(HALF_WRITTEN);
  reads.letGo();
  await expect(listedChat(page, chatId)).toBeVisible({ timeout: TEXT_WAIT_MS });
  await expect(message(page, mine).getByTestId("message-text")).toHaveText(AGAIN_TEXT);
  // The chat is listed anew, and opens as a chat opens: the list stands at its end, the session's reply in sight.
  await expect(list).toHaveAttribute("data-at-end", "true");
  await expect.poll(() => outside(page.locator(AGENTS).last(), list), "the session's reply, within the list").toBeLessThanOrEqual(STILL_PX);
  await expect(composer).toHaveValue(HALF_WRITTEN);
  await keepsNoWord(page, "once it is shown again", shown, [mine]);
});

// W7's Task 20 (John's J59; Review Focus 2). A pane pushed over a chat
// stands in the chat's place, so the chat's own screen goes; the page keeps
// the chat's model meanwhile, and the screen that comes back is given it as
// it was: listed, before anything of the chat is read again, and with the
// words John had half typed, which no store ever held. A page that is hidden
// while the pane stands keeps them too, by the rule of a Positron chat on
// screen (John's J66 of 2026-11-25, which turns what Task 20 built for a
// hide; the fix wave's Task 52): what hera served of the chat goes at the
// hide, so back on the chat it is read anew, and the composer holds the
// words, which nothing the page keeps held at any time.
test("aPaneOverAPositronChatKeepsItsHalfTypedWords", async ({ fresh }) => {
  test.setTimeout(POSITRON_TEST_MS);
  const { page } = await ownDevice(fresh, 0);
  const { session, chatId } = await chatFromTheFleet(page);
  const { screen, composer } = chat(page);
  const pane = page.getByTestId("pane"), paneWords = page.getByTestId("pane-text"), cover = page.getByTestId("cover");
  await expect(screen).toHaveAttribute("data-positron", "true");

  // Half a message is written and left, and nothing the page keeps holds a word of it.
  await composer.fill(HALF_WRITTEN);
  await expect(composer).toHaveValue(HALF_WRITTEN);
  await keepsNoWord(page, "with half a message in the composer");

  // The pane, from the chat's bar: it stands in the chat's place, with the session's text.
  await page.getByTestId("chat-pane").click();
  await expect(pane).toHaveAttribute("data-session", session);
  await expect(screen).toHaveCount(0);
  await expect(paneWords).toHaveText(/[\p{L}\p{Nd}]/u, { timeout: LIVE_WAIT_MS });
  await keepsNoWord(page, "under the pane");

  // The pane is closed, with every read of the chat held back from here: the chat is listed all the same, as the
  // model that was kept lists it, and its composer holds the words. The screen then reads its model, as any does.
  const reads = await holdBack(page, readsOf(chatId));
  await page.getByTestId("pane-back").click();
  await expect(pane).toHaveCount(0);
  await expect(listedChat(page, chatId), "the chat, listed before anything of it is read again").toBeVisible();
  await expect(composer).toHaveValue(HALF_WRITTEN);
  await expect.poll(reads.asked, { message: "the chat's screen reads its model", timeout: LIVE_WAIT_MS }).toBeGreaterThan(0);
  await expect(listedChat(page, chatId)).toBeVisible();
  const read = page.waitForResponse((response) => response.request().method() === "GET" && readsOf(chatId)(new URL(response.url())));
  reads.letGo();
  await read;
  await expect(listedChat(page, chatId)).toBeVisible();
  await expect(composer).toHaveValue(HALF_WRITTEN);
  await keepsNoWord(page, "back on the chat");

  // The pane again, and the page hidden under it and shown: the pane reads its text anew. The hidden page draws no word
  // of the half-written message, keeps none, and asks nothing of the chat: neither the chat whole, which the item's
  // screen under the pane reads at the return, nor a page of its messages, which the chat's own screen alone reads.
  await page.getByTestId("chat-pane").click();
  await expect(pane).toHaveAttribute("data-session", session);
  await expect(paneWords).toHaveText(/[\p{L}\p{Nd}]/u, { timeout: LIVE_WAIT_MS });
  const wholes = await holdBack(page, wholeReadsOf(chatId)), pages = await holdBack(page, pageReadsOf(chatId));
  await setVisibility(page, "hidden");
  await expect(cover).toBeVisible();
  await expect(paneWords).toHaveCount(0);
  expect((await drawn(page)).includes(HALF_WRITTEN), "what the hidden page draws holds the half-written message").toBe(false);
  await keepsNoWord(page, "while it is hidden under the pane");
  await page.waitForTimeout(HIDDEN_SETTLE_MS);
  expect([wholes.asked(), pages.asked()], "a hidden page asks for no text of the chat").toEqual([0, 0]);
  wholes.letGo();
  await setVisibility(page, "visible");
  await expect(cover).toBeHidden();
  await expect(paneWords).toHaveText(/[\p{L}\p{Nd}]/u, { timeout: LIVE_WAIT_MS });
  expect(pages.asked(), "no page of a chat under the pane is read as the page is shown again").toBe(0);

  // Back on the chat, the pane left: the hide took what hera had served of it, so it lists nothing until the read its
  // screen then makes has brought the text back; and its composer holds the words through all of it, which nothing the
  // page keeps held at any time (J66).
  await page.getByTestId("pane-back").click();
  await expect(pane).toHaveCount(0);
  await expect(screen).toHaveAttribute("data-item", chatId);
  await expect.poll(pages.asked, { message: "the chat's messages are asked for again", timeout: LIVE_WAIT_MS }).toBeGreaterThan(0);
  await expect(screen).not.toHaveAttribute("data-listed");
  await expect(composer).toHaveValue(HALF_WRITTEN);
  pages.letGo();
  await expect(listedChat(page, chatId)).toBeVisible({ timeout: TEXT_WAIT_MS });
  await expect(composer).toHaveValue(HALF_WRITTEN);
  await keepsNoWord(page, "once the chat is shown again");
});

// The same keeping in the one moment where it could be lost (the first
// review of W7's Task 20; Review Focus 2): the pane has gone, the chat's
// screen is drawn again in its place, and that screen has not yet taken its
// model, which it does once the drawing is painted. A drawing of the item's
// screen in that moment, as a change of the stream, of the marks or of the
// window's width brings one, has that screen say what it had left to say
// first. The moment is held open here by the page's clock, which stands, a
// frame being a timer of that clock; and the drawing is brought by the
// window's width, which leaves the inspector no room, so that its button
// goes from the chat's bar. The chat is listed all the same, by the model
// that was kept and with every read of the chat held back, and its composer
// holds the words. In the desktop projects, where the inspector is offered.
test("aDrawingOfTheItemsScreenAsThePaneGoesLosesNoHalfTypedWord", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: the drawing is brought by a width that leaves the inspector no room");
  test.setTimeout(POSITRON_TEST_MS);
  await fresh.clock.install();
  const { page } = await ownDevice(fresh, 0);
  const { session, chatId } = await chatFromTheFleet(page);
  const { screen, composer } = chat(page);
  const pane = page.getByTestId("pane"), toggle = page.getByTestId("inspector-toggle");
  await expect(screen).toHaveAttribute("data-positron", "true");
  await composer.fill(HALF_WRITTEN);
  await expect(composer).toHaveValue(HALF_WRITTEN);
  await page.getByTestId("chat-pane").click();
  await expect(pane).toHaveAttribute("data-session", session);
  await expect(screen).toHaveCount(0);

  // The clock stands, and the pane is closed: the chat's screen is drawn, with the inspector's button in its bar, and has taken no model yet.
  const reads = await holdBack(page, readsOf(chatId));
  await stopClock(page);
  await page.getByTestId("pane-back").click();
  await expect(pane).toHaveCount(0);
  await expect(screen).toHaveCount(1);
  await expect(toggle).toBeVisible();
  await expect(screen, "the chat's screen takes its model once its drawing is painted, at a frame of the clock that stands").not.toHaveAttribute("data-listed");

  // The window is made narrower, and the item's screen is drawn again with the chat's: the model that was kept is the one the chat's screen takes.
  const height = page.viewportSize()?.height ?? 0;
  expect(height, "the window's height").toBeGreaterThan(0);
  await page.setViewportSize({ width: NO_INSPECTOR_PX, height });
  await expect(toggle).toHaveCount(0);
  await expect(listedChat(page, chatId), "the chat, listed before anything of it is read again").toBeVisible();
  await expect(composer).toHaveValue(HALF_WRITTEN);
  // The frames the page had owed pass: nothing that was left to say takes the model or a word of it.
  await letPass(page, FRAMES_MS);
  await expect(listedChat(page, chatId)).toBeVisible();
  await expect(composer).toHaveValue(HALF_WRITTEN);
  await keepsNoWord(page, "back on the chat, drawn again");

  // The clock runs again, and the screen's read of its model goes to hera: the chat stays listed, with the words.
  await page.clock.resume();
  await expect.poll(reads.asked, { message: "the chat's screen reads its model", timeout: LIVE_WAIT_MS }).toBeGreaterThan(0);
  const read = page.waitForResponse((response) => response.request().method() === "GET" && readsOf(chatId)(new URL(response.url())));
  reads.letGo();
  await read;
  await expect(listedChat(page, chatId)).toBeVisible();
  await expect(composer).toHaveValue(HALF_WRITTEN);
});

test("offlineAPositronMessageStaysInItsComposer", async ({ fresh, guard, browserName }) => {
  test.setTimeout(POSITRON_TEST_MS);
  const id = ask();
  const { page, seen } = await ownDevice(fresh, 0);
  await openTheQuestion(page, id);
  const chatId = await chatFromTheMenu(page);
  const { screen, composer, send, line } = chat(page);
  await pinnedWithItsOptions(page, id);
  const typed = typedIn(POSITRON);

  // The message's own request is cut on its way, hera in reach for everything else and the page never hidden (the
  // pre-flight's D30): the chat stays listed, the text stays in the composer under `Not sent`, and nothing of it is kept.
  const cut = async (route: Route): Promise<void> => {
    if (route.request().method() === "POST") await route.abort("internetdisconnected");
    else await route.fallback();
  };
  await page.route(POSTS, cut);
  const mine = await said(page, seen, CLEAR_TEXT);
  await expect(line).toHaveText(NOT_SENT);
  await expect(composer).toHaveValue(CLEAR_TEXT);
  await expect(screen).toHaveAttribute("data-listed", "true");
  await expect(message(page, mine), "a message that was not sent has no place in the list").toHaveCount(0);
  const kept = await keepsNoWord(page, "after the send that was cut");
  expect(recordsOf(kept, "outbox"), "no message of a Positron chat waits in the outbox").toEqual([]);
  expect(ofTheChat(kept, "drafts", chatId), "the drafts of the chat").toEqual([]);
  await page.unroute(POSTS, cut);

  // Out of hera's reach, which hides the page for a moment: the chat is not listed and says so, John's own text is
  // in the composer still (D2), and a tap on Send sends nothing and keeps nothing.
  await goOffline(page);
  await expect(screen).not.toHaveAttribute("data-listed");
  await expect(page.getByTestId("message")).toHaveCount(0);
  await expect(line).toHaveText(OFFLINE_OPENS);
  await expect(composer).toHaveValue(CLEAR_TEXT);
  await send.click();
  await expect(line).toHaveText(OFFLINE_OPENS);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(posted(seen), "a chat that is not listed sends nothing").toHaveLength(1);
  expect(await outbox(page), "and keeps nothing to send").toEqual([]);
  await expect(composer).toHaveValue(CLEAR_TEXT);

  // In reach again the chat lists, and nothing is sent by itself: the text waits in the composer, under its line.
  await goOnline(page);
  await expect(listedChat(page, chatId)).toBeVisible({ timeout: LIVE_WAIT_MS });
  await expect(composer).toHaveValue(CLEAR_TEXT);
  await expect(line).toHaveText(NOT_SENT);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(posted(seen), "nothing is sent by itself").toHaveLength(1);
  expect(answered(seen)).toEqual([]);
  expect(typedIn(POSITRON), "nothing was typed into dev-positron's pane").toEqual(typed);

  // Send sends it, once, under the id its first send gave it, and each request names what the document listed at its own tap.
  await send.click();
  await expect.poll(() => answered(seen), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  await expect(composer).toHaveValue("");
  await typedOnce(POSITRON, typed, "> " + CLEAR_TEXT);
  const [first, second] = posted(seen);
  expect(posted(seen), "one request was cut, and one was sent").toHaveLength(2);
  expect(second).toEqual(expect.objectContaining({ message_id: mine, text: CLEAR_TEXT }));
  const tapped = await taps(page);
  expect(tapped, "the three taps on Send: cut, not listed, and sent").toHaveLength(3);
  expect(tapped[1], "the chat listed nothing at the second tap").toBeNull();
  expect([member(first, "shown_message_id"), member(second, "shown_message_id")]).toEqual([tapped[0], tapped[2]]);
  await closedByJohnsWords(page, id);
  takeTheCut(guard, browserName);
});

test("aPinnedPositronQuestionIsAnsweredOnlyOnceItsTextIsRead", async ({ fresh, guard }) => {
  test.setTimeout(POSITRON_TEST_MS);
  const id = ask();
  const { page, seen } = await ownDevice(fresh, 0);
  await openTheQuestion(page, id);
  const answers = (): { status: number; json: unknown }[] => seen.responses("POST", "/v1/items/" + id + "/answer");
  const wholes = (): { status: number; json: unknown }[] => seen.responses("GET", "/v1/items/" + id);

  // The chat's panel reads its question whole by itself: from here on that read is held back.
  const reads = await holdBack(page, wholeReadsOf(id));
  await chatFromTheMenu(page);
  const pinned = pinnedOf(page, id);
  await expect(pinned, "the declared poll, pinned over the composer").toBeVisible();
  await expect(pinned).toHaveAttribute("data-positron", "true");
  await expect.poll(reads.asked, { message: "the pinned question is asked for whole", timeout: LIVE_WAIT_MS }).toBeGreaterThan(0);
  // Before its text has come the panel reads `Positron item`, with no question and no option, and nothing is written.
  await expect(pinned).toHaveAttribute("data-bar", "loading");
  await expect(pinned.getByTestId("bar-loading")).toHaveText(POSITRON_ITEM);
  await expect(pinned.getByTestId("panel-question")).toHaveCount(0);
  await expect(pinned.getByTestId("option")).toHaveCount(0);
  expect(itemWrites(seen), "nothing is written to an item whose text has not come").toEqual([]);

  // Its text read, the panel shows the question with its options, and a tap on A is taken by hera, with the digest
  // of the item as hera served it whole to the page.
  const before = wholes().length;
  reads.letGo();
  await expect(pinned).toHaveAttribute("data-bar", "options", { timeout: TEXT_WAIT_MS });
  await expect(pinned.getByTestId("panel-question")).toHaveText(ASK);
  await expect.poll(() => wholes().length, "the item was read whole").toBeGreaterThan(before);
  const served = wholes().at(-1)?.json;
  const typed = typedIn(POSITRON);
  await pinnedOption(page, id, "A").click();
  await expect.poll(() => answers().map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  const [body] = seen.bodies("POST", "/v1/items/" + id + "/answer");
  expect([member(body, "choice"), member(body, "path")]).toEqual(["A", "screen"]);
  const digest = member(body, "display_digest");
  expect(digest, "the digest of the answer").toEqual(expect.stringMatching(HEX64));
  expect(digest, "the digest of the item as hera served it").toBe(await digestOf(served));
  // The session's pane takes the answer, once; and the development assertion held for every version shown.
  await typedOnce(POSITRON, typed, RETRIED);
  expect(guard.violations).toEqual([]);
});
