// What the chat's end-to-end tests ask of a page beyond support/page.ts: the
// capabilities of the router copy that the run approved, as a sync names
// them; a chat's row found and its chat opened, from the stream or from an
// item's menu; a message written and sent, and what the chat lists read off
// the document; the newest agent message that the document listed at each
// sending click, recorded in the page before the page's own listener hears
// the click (the design, 7.7: what a message names is what the list showed
// at the tap); a chat made long, by hera's own page with messages of the
// test's put beside hera's; and the list scrolled as John scrolls it, by a
// wheel and by a touch.
//
// Nothing here writes to hera but `say`, whose message is typed into the
// session's pane: the test that calls it counts it (web/README.md, "hera
// paces a device").
import { expect, test } from "@playwright/test";
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { formatWireTime, parseWireTime } from "../../src/core/wire/time";
import { LIVE_WAIT_MS, paced } from "../fixtures";
import { ACT_WAIT_MS, alter, member, openItem, row, ROW_START, ROW_WAIT_MS, WRITE_WAIT_MS } from "./page";

// A message of the chat's list, by who wrote it (`data-from`).
function messagesFrom(page: Page, from: "agent" | "john"): Locator {
  return page.locator('[data-testid="message"][data-from="' + from + '"]');
}

// The chat's screen once a page of its messages has come: of the chat `id`, or of whichever chat stands.
function listedChat(page: Page, id?: string): Locator {
  return page.locator('[data-testid="chat"][data-listed="true"]' + (id === undefined ? "" : '[data-item="' + id + '"]'));
}

// The capabilities of the approved router copy (C8.9), each by its name
// (`r1`, `r2`, `r6`, `r8`, `no_then_chat`, `handover`): the
// `health.router_copy.capabilities` of the first sync that the page makes
// after it is loaded again, paced. The page must be the client's already. A
// sync that was refused, or that names no capabilities, is thrown.
export async function capabilities(page: Page): Promise<Record<string, boolean>> {
  await paced(page);
  const [synced] = await Promise.all([
    page.waitForResponse((response) => response.request().method() === "GET" && new URL(response.url()).pathname === "/v1/sync", { timeout: LIVE_WAIT_MS }),
    page.reload(),
  ]);
  const read = synced.ok() ? member(member(member(await synced.json(), "health"), "router_copy"), "capabilities") : undefined;
  if (typeof read !== "object" || read === null)
    throw new Error("the first sync after the reload, answered " + String(synced.status()) + ", names no capabilities of the router copy");
  const carried: Record<string, boolean> = {};
  for (const [name, value] of Object.entries(read)) {
    if (typeof value !== "boolean") throw new Error("the router copy's capability " + name + " is no boolean");
    carried[name] = value;
  }
  return carried;
}

// The row of the chat of the session `title`: the last row of that title whose kind is `chat`.
export function chatRow(page: Page, title: string): Locator {
  return row(page, title, ["chat"]);
}

// The chat of the session `title` opened from its row, by the row's own
// control at the row's start, and awaited until the chat's screen shows that
// row's chat, listed: a page of its messages has come.
export async function openChat(page: Page, title: string): Promise<void> {
  const found = chatRow(page, title);
  await expect(found).toBeVisible({ timeout: ROW_WAIT_MS });
  const id = (await found.getAttribute("data-item")) ?? "";
  await found.getByTestId("row-open").click({ position: ROW_START });
  await expect(listedChat(page, id), "the chat of " + title + ", listed").toBeVisible({ timeout: ACT_WAIT_MS });
}

// The chat of the session that asks the question of `itemTitle`, opened
// from that item's menu (`Chat with the session`), which has hera open or
// make the session's chat, and awaited until the chat's screen is listed.
export async function openSessionChat(page: Page, itemTitle: string): Promise<void> {
  await openItem(page, itemTitle);
  await page.getByTestId("item-menu").click();
  await page.getByTestId("menu-chat").click();
  await expect(listedChat(page), "the chat of the session of " + itemTitle + ", listed").toBeVisible({ timeout: WRITE_WAIT_MS });
}

// `text` written into the composer and sent by Send: one message, which hera types into the session.
export async function say(page: Page, text: string): Promise<void> {
  await page.getByTestId("composer").fill(text);
  await page.getByTestId("send").click();
}

// John's newest message in the chat's list: the last the document holds.
export function own(page: Page): Locator {
  return messagesFrom(page, "john").last();
}

// The `data-message-id` of each message of the agent's that the document holds now, in the document's order.
export function agentIds(page: Page): Promise<string[]> {
  return messagesFrom(page, "agent").evaluateAll((messages) => messages.map((message) => message.getAttribute("data-message-id") ?? ""));
}

// The name, on a page's `window`, of the list that the recorder of taps keeps.
const TAPS = "__taps";
// The controls whose click sends in a chat, by test id: Send, a chip, one of John's own replies, and Send again.
const SENDING: readonly string[] = ["send", "chip", "reply", "send-again"];
// The contexts that have the recorder as an init script.
const recorded = new WeakSet<BrowserContext>();

// In the page: the recorder of taps, made once for a document, and its list
// emptied where the document has it already. At each click whose target is
// inside a control that sends, in the capture phase at the document, and so
// before any listener of the page's own, it notes the `data-message-id` of
// the last message of the agent's that the document holds at that moment,
// or null where it holds none. A disabled control takes no click, and so
// notes nothing.
function recordIn(p: { name: string; sending: string[] }): void {
  const kept: unknown = Reflect.get(window, p.name);
  if (Array.isArray(kept)) {
    kept.length = 0;
    return;
  }
  const noted: (string | null)[] = [];
  Reflect.set(window, p.name, noted);
  const controls = p.sending.map((id) => '[data-testid="' + id + '"]').join(", ");
  document.addEventListener("click", (event) => {
    if (!(event.target instanceof Element) || event.target.closest(controls) === null) return;
    const agents = document.querySelectorAll('[data-testid="message"][data-from="agent"]');
    noted.push(agents[agents.length - 1]?.getAttribute("data-message-id") ?? null);
  }, true);
}

// From now on every page of `context` records its taps (`taps`), and no page
// of it holds a tap of before: the recorder becomes an init script of the
// context, once, however often this is called, so that a document takes it
// as it is made, before the client runs; and each page that is open already
// takes it now, or has its list emptied. A test calls this at its start,
// since the worker's profile outlives the test.
export async function recordTaps(context: BrowserContext): Promise<void> {
  const p = { name: TAPS, sending: [...SENDING] };
  if (!recorded.has(context)) {
    await context.addInitScript(recordIn, p);
    recorded.add(context);
  }
  await Promise.all(context.pages().map((page) => page.evaluate(recordIn, p)));
}

// What the page's document recorded since it was made, or since the last
// recordTaps: for each click on a control that sends, in order, the id of
// the newest agent message that the document listed at that click, or null.
export async function taps(page: Page): Promise<(string | null)[]> {
  const kept: unknown = await page.evaluate((name): unknown => Reflect.get(window, name), TAPS);
  if (!Array.isArray(kept)) throw new Error("the page records no taps: recordTaps(context) comes before the page is loaded");
  return kept.map((one: unknown) => (typeof one === "string" ? one : null));
}

// Every call under a chat's messages: the read of a page of them, which longChat changes, and the writes, which it hands on as they are.
const MESSAGES = "**/v1/chats/*/messages*";
// The numbers in the ids of the first message that longChat puts before
// hera's and of the first that it puts after them: `m-800000001` on, and
// `m-900000001` on. hera's own ids are `m-` and a seq of its event log,
// which counts from 1 (C2.2), so a fleet's first messages are `m-5` and
// `m-15`: an id of the test's must be one that no run's log comes to.
export const BEFORE_FROM = 800_000_001;
export const AFTER_FROM = 900_000_001;
// How many lines each of longChat's messages has, and how far apart their times are.
const LINES = 6;
const APART_MS = 1_000;

// A message of the agent's, of the test's own making, as hera spells one (C2.2): plain text of LINES lines, which name the message.
function made(chatId: string, id: string, seq: number, at: number): Record<string, unknown> {
  const text = Array.from({ length: LINES }, (_, line) => "Line " + String(line + 1) + " of " + String(LINES) + " of the test's message " + id + ".").join("\n");
  return {
    chat_id: chatId, message_id: id, seq, rev: 1, from: "agent", via: null, device_id: null, at: formatWireTime(at), text, format: "plain",
    ask: null, binding: null, divider: null, after_other_input: false, delivery: null, withheld: false,
  };
}

// The messages that longChat puts beside `heras`, the messages of a page of
// hera's, which must hold one: `before` of them, from `m-800000001`, the
// oldest, on, their times one second apart and all before hera's oldest,
// and `after` of them, from `m-900000001` on, their times one second apart
// and all after hera's newest. Each carries a `seq` below the lowest that
// the page holds, so that the newest seq the chat lists stays hera's, and
// the mark of the last message seen, which is a seq, is what it would be
// without them. The seq is a message's own where hera's lowest leaves the
// room; where it does not, as in a new fleet, whose first message has the
// seq 5, the oldest of them share 0. The list orders by time before seq
// (`ordered`, src/core/chat/entries.ts), and each has a time of its own.
function beside(heras: readonly unknown[], p: { before: number; after: number }): { before: unknown[]; after: unknown[] } {
  const chatId = member(heras[0], "chat_id");
  let oldest = Infinity, newest = -Infinity, lowest = Infinity;
  for (const message of heras) {
    const at = member(message, "at"), seq = member(message, "seq");
    const time = typeof at === "string" ? parseWireTime(at) : null;
    if (time === null || typeof seq !== "number") continue;
    oldest = Math.min(oldest, time);
    newest = Math.max(newest, time);
    lowest = Math.min(lowest, seq);
  }
  if (typeof chatId !== "string" || lowest === Infinity)
    throw new Error("longChat: hera's page of messages holds none whose chat, time and seq can be read, to put the test's beside");
  const under = lowest - (p.before + p.after);
  const seq = (place: number): number => Math.max(0, under + place);
  return {
    before: Array.from({ length: p.before }, (_, at) => made(chatId, "m-" + String(BEFORE_FROM + at), seq(at), oldest - (p.before - at) * APART_MS)),
    after: Array.from({ length: p.after }, (_, at) => made(chatId, "m-" + String(AFTER_FROM + at), seq(p.before + at), newest + (at + 1) * APART_MS)),
  };
}

// From now on the chat that the page reads is long: each page of a chat's
// messages is hera's own (the request is the page's, signed, and reaches
// hera, by `alter`) with `before` agent messages of the test's put before
// hera's and `after` put after them (`beside`), newest first as hera lists a
// page. The test's messages are made once, beside the first page that holds
// a message of hera's, and are the same in every page after it, so that a
// page read again, or an earlier one, brings no second copy of them: the
// route serves the messages of one chat. A page that holds none, read
// before any that did, is thrown for. The writes under a chat's messages
// pass through as hera answers them. The function given back ends the route.
export function longChat(page: Page, p: { before: number; after: number }): Promise<() => Promise<void>> {
  let put: { before: unknown[]; after: unknown[] } | null = null;
  return alter(page, MESSAGES, (json) => {
    const heras = member(json, "messages");
    if (typeof json !== "object" || json === null || !Array.isArray(heras)) return json;
    put ??= beside(heras, p);
    return { ...json, messages: [...[...put.after].reverse(), ...heras, ...[...put.before].reverse()] };
  });
}

// The middle of the chat's list, a point of the window.
async function middleOfList(page: Page): Promise<{ x: number; y: number }> {
  const at = await box(page.getByTestId("chat-list"));
  return { x: at.x + at.width / 2, y: at.y + at.height / 2 };
}

// The chat's list scrolled by the wheel, in a desktop project: the mouse
// moved over the middle of the list, then the wheel turned by `deltaY` CSS
// pixels, down the list for a number above 0 and back for one below.
export async function wheel(page: Page, deltaY: number): Promise<void> {
  const at = await middleOfList(page);
  await page.mouse.move(at.x, at.y);
  await page.mouse.wheel(0, deltaY);
}

// How many moves a touch makes between its start and its lift, how long
// each move takes, a frame's time, and how long the finger rests before it
// lifts, so that the engine takes the lift for no flick and scrolls no
// further by itself.
const TOUCH_MOVES = 10;
const TOUCH_MOVE_MS = 16;
const TOUCH_REST_MS = 150;
// The identifier of the finger that touchScroll draws.
const FINGER = 41;

// The chat's list scrolled by a touch, in a phone project: a finger down on
// the list, TOUCH_MOVES moves and a lift, the finger drawn up the list by
// `deltaY` CSS pixels for a number above 0, which scrolls down the list, and
// drawn down it for one below. The finger's way is centred on the list's
// middle.
//
// In Chromium the touch is the engine's own, given through a DevTools
// session (`Input.dispatchTouchEvent`), and the engine scrolls by it: by
// `deltaY` less what it takes for a touch to begin to scroll at all, some
// 15 CSS pixels. Playwright's WebKit has no such door: there the list is
// sent `touchstart`, `touchmove` and `touchend` as dispatched events, and
// its offset is moved by a tenth of `deltaY` after each move, as the engine
// would move it, so that the page hears a touch and then the scroll events
// of that touch. That a finger on a real phone does the same is John's own
// row (web/README.md).
export async function touchScroll(page: Page, deltaY: number): Promise<void> {
  const list = page.getByTestId("chat-list");
  const middle = await middleOfList(page);
  const x = middle.x, from = middle.y + deltaY / 2;
  const y = (move: number): number => from - (deltaY * move) / TOUCH_MOVES;
  if (test.info().project.use.browserName === "chromium") {
    const devtools = await page.context().newCDPSession(page);
    try {
      await devtools.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y: from, id: FINGER }] });
      for (let move = 1; move <= TOUCH_MOVES; move += 1) {
        await page.waitForTimeout(TOUCH_MOVE_MS);
        await devtools.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y(move), id: FINGER }] });
      }
      await page.waitForTimeout(TOUCH_REST_MS);
      await devtools.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } finally {
      await devtools.detach();
    }
    return;
  }
  const finger = (move: number): { identifier: number; clientX: number; clientY: number } => ({ identifier: FINGER, clientX: x, clientY: y(move) });
  const touching = (move: number): object => ({ touches: [finger(move)], targetTouches: [finger(move)], changedTouches: [finger(move)] });
  await list.dispatchEvent("touchstart", touching(0));
  for (let move = 1; move <= TOUCH_MOVES; move += 1) {
    await list.dispatchEvent("touchmove", touching(move));
    await list.evaluate((element, by) => { element.scrollTop += by; }, deltaY / TOUCH_MOVES);
  }
  await list.dispatchEvent("touchend", { touches: [], targetTouches: [], changedTouches: [finger(TOUCH_MOVES)] });
}

// The offset of the chat's list: its `scrollTop`.
export function listTop(page: Page): Promise<number> {
  return page.getByTestId("chat-list").evaluate((element) => element.scrollTop);
}

// Where `locator`'s one element stands in the window, which it must be drawn in.
export async function box(locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  const at = await locator.boundingBox();
  if (at === null) throw new Error("the element whose box is asked for is not drawn");
  return at;
}
