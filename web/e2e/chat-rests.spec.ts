// The chat's bottom under a resting pointer, in a browser (core/chat/ground.ts;
// the lead's word of 2026-12-04, on John's own: "If there is a button under
// my cursor, there should never, ever, be any way in which the content under
// that cursor can change without me explicitly changing it"), against the
// fixture fleet.
//
// What comes to a chat's bottom by hera's word, a question pinned over the
// composer, the chat's own chips, and Next in Done for now's place, came at
// once, under whatever rested there, and took no press for the settle time.
// It now comes, goes and changes only where no pointer rests on the ground
// that the change would take, cover or move; while one rests there the parts
// stand as they stood, and a part that is no longer what it shows is inert.
// A finger is no resting pointer.
//
// Staged in dev-prose's chat, which the fleet's own prose question makes a
// row, on a device of the test's own. hera's word is put into the answer of
// the page's own sync, kept back until the test gives it (the one seam the
// suite has for an item that changes while a screen shows it): the chat's own
// item, as hera served it, with other chips or out of the stream, and a poll
// of the chat's session, the wire's sample under an id of the test's own,
// open and then answered elsewhere. hera holds no such poll, so a press that
// reached her would be refused, and the page's guard would say so: no test
// here presses a control of it that is live.
//
// What is held, in the desktop projects, where the pointer is a mouse:
//
// - a question's panel does not come while the mouse rests on the strip of
//   the list that it would cover: the element under the mouse is the one
//   that was there, where it was, and the bottom is as tall as it was; it
//   comes when the mouse has left that ground, and at once where the mouse
//   rests high in the list, which it leaves as it is;
// - and the list itself is left as it is under that mouse (CC-213;
//   core/chat/scroll.ts), in a chat made long enough to scroll (longChat),
//   which the chat as the fleet has it is not: a list that stands at its end
//   is not brought to its end again while the mouse rests on it, when the
//   panel comes, when the question is answered elsewhere and its panel is
//   shorter, the list then standing over a gap, nor when a message joins,
//   which is staged as an event of the page's own sync; what stands under
//   the mouse is the element that was there, where it was, and the list's
//   offset is what it was. The list goes to its end once the mouse has left
//   it, and not at a move within it. A list John wheeled back is left where
//   he reads, under the mouse and after it has left, as it ever was;
// - and the room held at the foot of one chat's list is not left under the
//   chat that a key goes on to, which the screen draws into the same list;
// - a question answered elsewhere keeps its options where they stood while
//   the mouse rests on one, a press on it writes nothing, and its resolved
//   line comes when the mouse has left;
// - the chat's chips come at once where the mouse rests far from them; other
//   words do not take the place of a chip the mouse rests on, a press on it
//   sends nothing, and they come when the mouse has left; and the control
//   under the composer, which the same word of hera's changed, changed
//   meanwhile, the mouse resting on none of its ground;
// - Next does not take Done for now's place under a mouse that rests on that
//   button, a press on it writes nothing and leaves nothing, and Next comes
//   when the mouse has left the button.
//
// And in the phone projects: after a finger's tap on the strip that the
// panel covers, and with a mouse told of there besides, as a test's click
// tells of one, the panel comes at once: a device that says nothing of it
// hovers has no pointer at rest.
//
// What his own answer brings is no such change, whenever hera brings it, and comes under a mouse left where it
// pressed: held by e2e/chat.spec.ts, where a menu of the fleet's own is answered in earnest (the case after row 10;
// row 10 itself; and the chip's case), since hera holds no poll of this file's.
//
// And the bottom's wait on a phone (J139): hera's chips take no tap for the
// rest time, 600 ms, where they took one from the settle time's end, 300 ms.
//
// The devices write nothing: no message is sent, nothing is typed into a
// pane, and no item is written to. But for the one case that goes on from a
// chat to the next (audit 56's F1): it needs a second chat as a row, and
// where the stream holds none of dev-menu's it says one message in that
// chat, which hera holds unsent at the session's open menu and types
// nowhere.
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { HIS_MS } from "../src/core/chat/ground";
import { SLACK_PX, USER_SCROLL_QUIET_MS } from "../src/core/chat/scroll";
import { SETTLE_MS } from "../src/core/settle";
import { REST_MS } from "../src/core/stream/stillness";
import { formatWireTime } from "../src/core/wire/time";
import { fixture } from "../test/support/node";
import { expect, LIVE_WAIT_MS, paced, test } from "./fixtures";
import { PROSE, SYNCS } from "./support/appPage";
import { answered, box, chatRow, listedChat, listTop, longChat, openChat, openSessionChat, ownDevice, pinnedOf, said, served, wheel } from "./support/chat";
import { digestOf, objectOf } from "./support/digest";
import { readEnv } from "./support/env";
import { openForm } from "./support/fleet";
import { ACT_WAIT_MS, alter, backToTheStream, itemWrites, question, RECORDED_WAIT_MS, rowOf, ROW_WAIT_MS, setVisibility, stopClock, WRITE_WAIT_MS } from "./support/page";
import type { Watched } from "./support/page";

// The poll of the test's own: the wire's sample under this id, tag and router row.
const POLL = "qna:c0ffee51de00", POLL_TAG = "c0ffee51de000001", POLL_ROUTER = "c0ffee51de00";
// hera's line for a question that was answered, as the wire's sample of one has it.
const ANSWERED = "answered";
// How long a test looks at a thing that must not have changed: longer than the bottom's settle time and the list's rest.
const HELD_MS = 900;
// How far above the bottom's top the pointer rests on the list, in CSS pixels: inside the strip that a panel covers.
const INTO_THE_STRIP_PX = 12;
// How far from the list's top the pointer rests where it rests far from the bottom.
const FROM_THE_TOP_PX = 30;
const RESTS_TEST_MS = 240_000;
// The session whose chat the pass goes on to, or from, beside dev-prose's: it stands at its open menu, and types nothing.
const MENU = "dev-menu";
// What a case says in dev-menu's chat where that chat is no row yet.
const FOR_A_ROW = "For a second chat in the list.";
// How many messages of the test's own stand before hera's in a chat made long: more than the list shows of them, in every project.
const LONG = 12;
// The message that joins a long chat by hera's word: an id that no run's log comes to, and none of longChat's.
const JOINS = "m-500000001";
// How far John wheels a long chat back, in CSS pixels; how long after it a test goes on, his scroll's quiet time and a margin;
// and how near two offsets of the list are that are one, a part of a pixel.
const WHEELED_BACK_PX = 400;
const AFTER_A_SCROLL_MS = USER_SCROLL_QUIET_MS + 1_000;
const STILL_PX = 0.5;

// The syncs of a page in the test's hands. `say` names the items that the
// next sync brings after hera's own events, each under its own digest and a
// seq above every one the page holds, and after them the chat messages that
// it brings, each under such a seq as its own too; that sync is asked for by
// `sync`, as a page that was hidden and is shown asks, and its answer is
// kept back until `give`. An item hera does not hold is read whole from what
// a sync last brought of it.
interface Staged { say(items: readonly Record<string, unknown>[], messages?: readonly Record<string, unknown>[]): void; sync(): Promise<void>; give(): void; end(): Promise<void> }
async function staged(page: Page): Promise<Staged> {
  let items: readonly Record<string, unknown>[] = [], messages: readonly Record<string, unknown>[] = [], asked = 0, above = 0;
  let give: () => void = () => undefined;
  let given = Promise.resolve();
  const digested = async (item: Record<string, unknown>): Promise<Record<string, unknown>> => ({ ...item, display_digest: await digestOf({ item }) });
  const whole = new Map<string, Record<string, unknown>>();
  const endSyncs = await alter(page, SYNCS, async (answer) => {
    asked += 1;
    await given;
    const sync = objectOf(answer), events = sync["events"], next = Number(sync["next"]);
    const said = await Promise.all(items.map(async (item) => {
      above = Math.max(above, next) + 1;
      // What hera would answer a read of the item whole is this version from now on, and not before: a page that is
      // shown again reads its pinned questions whole, and would else hold the version before its sync brought it.
      if (String(item["id"]) === POLL) whole.set(POLL, item);
      return { seq: above, at: sync["server_time"], type: "item", data: { ...(await digested(item)), seq: above, context: null } };
    }));
    const joined = messages.map((message) => {
      above = Math.max(above, next) + 1;
      return { seq: above, at: sync["server_time"], type: "message", data: { ...message, seq: above } };
    });
    items = [];
    messages = [];
    return { ...sync, events: [...(Array.isArray(events) ? events : []), ...said, ...joined] };
  });
  const named = (url: URL): Record<string, unknown> | undefined => (url.pathname.startsWith("/v1/items/") ? whole.get(decodeURIComponent(url.pathname.slice("/v1/items/".length))) : undefined);
  const joined = (url: URL): boolean => named(url) !== undefined;
  await page.route(joined, async (route) => {
    const item = named(new URL(route.request().url()));
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ item: item === undefined ? null : await digested(item) }) });
  });
  const line = page.getByTestId("freshness");
  return {
    say: (now, joining = []) => {
      items = now;
      messages = joining;
      given = new Promise<void>((go) => {
        give = go;
      });
    },
    sync: async () => {
      const before = asked;
      await setVisibility(page, "hidden");
      await expect(line).toHaveAttribute("data-state", "hidden");
      await setVisibility(page, "visible");
      await expect.poll(() => asked, { message: "the page asked for its sync", timeout: LIVE_WAIT_MS }).toBeGreaterThan(before);
    },
    give: () => give(),
    end: async () => {
      give();
      await page.unroute(joined);
      await endSyncs();
    },
  };
}

// dev-prose's chat on a device of the test's own, its composer empty, with the syncs in the test's hands: the chat
// as hera served it, and versions of it and of the test's poll to say, each a `rev` above the one before. With
// `long` the chat is long enough to scroll: LONG messages of the test's own stand before hera's (longChat), from
// the read that a load of the page makes, and the chat opens at its end; the staging's end ends that too, and
// `short` ends it before then, once. The opening is his own, and so is what comes to the list in his own time
// after it (HIS_MS), which no mouse at rest holds back: the long chat is handed on once twice that time has passed.
//
// With `on`, the chat is the one of the session `on.title`, on a device that the case has staged itself, at the
// list: it is long from its first read on and opened from its row with no load after, so that it stands in the pass
// as John comes to it, and the control under its composer is whatever that chat has.
interface Stage {
  page: Page; seen: Watched; stage: Staged; id: string;
  short(): Promise<void>;
  chatWith(over: Record<string, unknown>, quickReplies?: readonly string[]): Record<string, unknown>;
  poll(answered: boolean): Record<string, unknown>;
}
async function inTheChat(fresh: BrowserContext, long: boolean = false, on: { page: Page; seen: Watched; title: string } | null = null): Promise<Stage> {
  const { page, seen } = on ?? await ownDevice(fresh, 0);
  let ended = false, endLong: () => Promise<void> = () => Promise.resolve();
  const short = async (): Promise<void> => {
    if (ended) return;
    ended = true;
    await endLong();
  };
  if (long && on !== null) endLong = await longChat(page, { before: LONG, after: 0 });
  await openChat(page, on?.title ?? PROSE);
  const chat = page.getByTestId("chat");
  const id = (await chat.getAttribute("data-item")) ?? "";
  if (long) {
    if (on === null) {
      endLong = await longChat(page, { before: LONG, after: 0 });
      await paced(page);
      await page.reload();
      await expect(listedChat(page, id)).toBeVisible({ timeout: LIVE_WAIT_MS });
    }
    await expect(page.getByTestId("chat-list"), "a chat opens at its end").toHaveAttribute("data-at-end", "true");
    expect(await listTop(page), "the long chat scrolls").toBeGreaterThan(0);
    await page.waitForTimeout(2 * HIS_MS);
  }
  await expect(page.getByTestId("composer")).toHaveValue("");
  if (on === null) await expect(chat, "the chat is in the stream, its composer empty").toHaveAttribute("data-bottom", "doneForNow", { timeout: ACT_WAIT_MS });
  const heras = served(seen, id), first = Number(heras["rev"]);
  const sample = objectOf(JSON.parse(fixture("c17-poll")) as unknown), resolved = objectOf(JSON.parse(fixture("answered")) as unknown);
  let turn = 0;
  const syncs = await staged(page);
  return {
    page, seen, id, short, stage: { ...syncs, end: async () => {
      await syncs.end();
      await short();
    } },
    chatWith: (over, quickReplies) => {
      turn += 1;
      const part = objectOf(heras["chat"]);
      return { ...heras, rev: first + turn, chat: quickReplies === undefined ? part : { ...part, quick_replies: quickReplies }, ...over };
    },
    poll: (answered) => {
      turn += 1;
      const open = {
        ...sample, id: POLL, tag: POLL_TAG, rev: turn, since: new Date().toISOString(), asker: objectOf(heras["asker"]),
        native: { ...objectOf(sample["native"]), router_id: POLL_ROUTER },
      };
      if (!answered) return open;
      return { ...open, state: resolved["state"], stream: null, reason: resolved["reason"], answer: resolved["answer"], native: { ...objectOf(open["native"]), router_status: ANSWERED } };
    },
  };
}

// What stands under the point `at` of the window: the element there, by its test id, its tag and its words, and its box.
function under(page: Page, at: { x: number; y: number }): Promise<unknown> {
  return page.evaluate(({ x, y }) => {
    const found = document.elementFromPoint(x, y);
    if (found === null) return null;
    const box = found.getBoundingClientRect();
    return [found.getAttribute("data-testid"), found.tagName, found.textContent, box.left, box.top, box.width, box.height];
  }, at);
}

// The mouse rests at `at`, and the page hears so. The staging asks for a sync by telling the page that it was hidden
// and is shown, and a hidden page lays its cover over everything: an engine may tell that as the pointer's leaving
// the chat, some frames later, and tells its coming back with no move. A hand that rests leaves nothing. So after
// each such sync, and before hera's word is given, the mouse is moved a pixel and back, inside the ground it rests on.
async function rests(page: Page, at: { x: number; y: number }): Promise<void> {
  await page.mouse.move(at.x + 1, at.y);
  await page.mouse.move(at.x, at.y);
}

// The middle of `locator`'s box.
async function middle(locator: Locator): Promise<{ x: number; y: number }> {
  const at = await box(locator);
  return { x: at.x + at.width / 2, y: at.y + at.height / 2 };
}

// A point high in the chat's list at which a message's text stands: in the first text whose top is under the list's
// top, a little under that text's top and at its middle. A point between two messages has the list itself under it,
// whose box is another once the bottom takes a part of it or gives one back, though nothing moved.
async function highOnAMessage(page: Page): Promise<{ x: number; y: number }> {
  const at = await page.getByTestId("chat-list").evaluate((list, inTheText) => {
    const top = list.getBoundingClientRect().top;
    for (const text of list.querySelectorAll('[data-testid="message-text"]')) {
      const box = text.getBoundingClientRect();
      if (box.top >= top && box.height >= 2 * inTheText) return { x: box.left + box.width / 2, y: box.top + inTheText };
    }
    return null;
  }, INTO_THE_STRIP_PX);
  if (at === null) throw new Error("no message's text begins under the top of the chat's list");
  return at;
}

// How far the chat's list stands from its end, in CSS pixels: what it draws under the lower edge of what shows, the room
// held at its foot among it; under 0 never, and 0 for a list that stands at the very end of all it draws.
function shortOfEnd(page: Page): Promise<number> {
  return page.getByTestId("chat-list").evaluate((list) => list.scrollHeight - list.clientHeight - list.scrollTop);
}

// A message of the agent's that joins the chat `chatId` by hera's word, as she spells one (C2.2), under the test's own id and with the time it is made at.
function joining(chatId: string, text: string): Record<string, unknown> {
  return {
    chat_id: chatId, message_id: JOINS, seq: 0, rev: 1, from: "agent", via: null, device_id: null, at: formatWireTime(Date.now()), text, format: "plain",
    ask: null, binding: null, divider: null, after_other_input: false, delivery: null, withheld: false,
  };
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

test("aPinnedQuestionComesAndChangesOnlyWhereNoPointerRestsOnItsGround", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a mouse");
  test.setTimeout(RESTS_TEST_MS);
  const { page, seen, stage, poll } = await inTheChat(fresh);
  const bottom = page.getByTestId("chat-bottom"), list = page.getByTestId("chat-list"), panel = pinnedOf(page, POLL);
  try {
    // The mouse rests on the list, just over the bottom: on the strip that a panel would cover.
    const was = await box(bottom), lists = await box(list);
    const strip = { x: was.x + was.width / 2, y: was.y - INTO_THE_STRIP_PX }, high = { x: strip.x, y: lists.y + FROM_THE_TOP_PX };
    await page.mouse.move(strip.x, strip.y);
    const stood = await under(page, strip);
    stage.say([poll(false)]);
    await stage.sync();
    await rests(page, strip);
    stage.give();
    // The question is the page's: its row is in the list beside the chat. And nothing came to the bottom.
    await expect(rowOf(page, POLL), "the poll's row, beside the chat").toBeVisible({ timeout: ACT_WAIT_MS });
    await page.waitForTimeout(HELD_MS);
    await expect(panel, "no panel came under the resting mouse").toHaveCount(0);
    expect(await under(page, strip), "what stands under the mouse").toEqual(stood);
    expect(await box(bottom), "the bottom's box").toEqual(was);
    // The mouse moves within that ground: nothing comes. It leaves the ground, for the list's head: the panel comes.
    await page.mouse.move(strip.x + 40, strip.y - 2);
    await page.waitForTimeout(HELD_MS);
    await expect(panel).toHaveCount(0);
    await page.mouse.move(high.x, high.y);
    await expect(panel, "the panel, once the mouse has left its ground").toBeVisible({ timeout: ACT_WAIT_MS });
    await expect(panel).toHaveAttribute("data-bar", "options");
    const taller = await box(bottom);
    expect(taller.y, "the bottom's top, with the panel").toBeLessThan(was.y - INTO_THE_STRIP_PX);

    // Answered elsewhere while the mouse rests on its first option: the options stand, and take nothing.
    const option = panel.getByTestId("option").first();
    const on = await middle(option);
    await page.mouse.move(on.x, on.y);
    const options = await panel.getByTestId("option").count(), optionStood = await under(page, on), written = itemWrites(seen).length;
    stage.say([poll(true)]);
    await stage.sync();
    await rests(page, on);
    stage.give();
    await expect(rowOf(page, POLL), "the answered poll has left the list beside the chat").toHaveCount(0, { timeout: ACT_WAIT_MS });
    await page.waitForTimeout(HELD_MS);
    await expect(panel, "the panel as it stood, under the resting mouse").toHaveAttribute("data-bar", "options");
    await expect(panel.getByTestId("option")).toHaveCount(options);
    expect(await under(page, on), "what stands under the mouse").toEqual(optionStood);
    expect(await box(bottom), "the bottom's box").toEqual(taller);
    await page.mouse.click(on.x, on.y);
    await page.waitForTimeout(HELD_MS);
    expect(itemWrites(seen).slice(written), "a press on the option that is no longer one wrote nothing").toEqual([]);
    await expect(panel).toHaveAttribute("data-bar", "options");
    // The mouse leaves: the panel says that the question is resolved.
    await page.mouse.move(high.x, high.y);
    await expect(panel, "the panel, once the mouse has left").toHaveAttribute("data-bar", "resolved", { timeout: ACT_WAIT_MS });
    await expect(panel.getByTestId("option")).toHaveCount(0);
    expect(itemWrites(seen).slice(written), "nothing was written to any item").toEqual([]);
  } finally {
    await stage.end();
  }
});

test("aPanelComesAtOnceWhereTheMouseRestsFarFromItsGround", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a mouse");
  test.setTimeout(RESTS_TEST_MS);
  const { page, stage, poll } = await inTheChat(fresh);
  try {
    const list = page.getByTestId("chat-list");
    const initial = await list.evaluate((el) => ({ content: el.scrollHeight, visible: el.clientHeight }));
    expect(initial.content, "the short chat fits before the panel").toBeLessThanOrEqual(initial.visible);
    const lists = await box(list);
    const high = { x: lists.x + lists.width / 2, y: lists.y + FROM_THE_TOP_PX };
    await page.mouse.move(high.x, high.y);
    const stood = await under(page, high);
    expect(await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('[data-testid="message"]'), high),
      "a message is under the pointer").toBe(true);
    stage.say([poll(false)]);
    await stage.sync();
    await rests(page, high);
    stage.give();
    await expect(pinnedOf(page, POLL), "the panel, with the mouse at rest far over it").toBeVisible({ timeout: ACT_WAIT_MS });
    expect(await under(page, high), "what stands under the mouse after the panel arrives").toEqual(stood);
  } finally {
    await stage.end();
  }
});

// CC-213, at the list's end. The chat is long and stands at its end; the mouse rests high in the list. The panel comes
// at once, the mouse being far from its ground, and takes a part of what the list showed: the list is not brought to
// its end again, the element under the mouse is the one that was there, where it was, and the list says that it stands
// at its end no longer, its newest message being out of sight. A move of the mouse within the list brings nothing. The
// mouse leaves the list, for the chat's bar: the list goes to its end. Then, the mouse at rest high in the list again,
// the question is answered elsewhere, and its panel is shorter by its options: a browser would bring a list at its end
// back by that, every row lower, and under the mouse the list stands where it stood, over the room held at its foot,
// until the mouse has left.
test("aPanelLeavesAListAtItsEndAsItIsUnderAMouseAtRestAndTheListGoesToItsEndOnceTheMouseHasLeftIt", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a mouse");
  test.setTimeout(RESTS_TEST_MS);
  const { page, stage, poll } = await inTheChat(fresh, true);
  const list = page.getByTestId("chat-list"), bottom = page.getByTestId("chat-bottom"), panel = pinnedOf(page, POLL);
  try {
    const lists = await box(list), high = await highOnAMessage(page);
    const away = { x: high.x, y: lists.y / 2 };
    await page.mouse.move(high.x, high.y);
    const stood = await under(page, high), top = await listTop(page), was = await box(bottom);
    expect(await shortOfEnd(page), "the list at its end").toBeLessThanOrEqual(SLACK_PX);
    stage.say([poll(false)]);
    await stage.sync();
    await rests(page, high);
    stage.give();
    await expect(panel, "the panel, with the mouse at rest far over it").toBeVisible({ timeout: ACT_WAIT_MS });
    const taller = await box(bottom);
    expect(taller.y, "the bottom's top, with the panel: it took a part of what the list showed").toBeLessThan(was.y - SLACK_PX);
    await page.waitForTimeout(HELD_MS);
    expect(await under(page, high), "what stands under the mouse, in a list at its end").toEqual(stood);
    expect(await listTop(page), "the list's offset, under the mouse at rest").toBe(top);
    await expect(list, "its newest message is out of sight, and the list says so").not.toHaveAttribute("data-at-end");
    expect(await shortOfEnd(page), "short of its end by what the panel took").toBeGreaterThan(SLACK_PX);
    // The mouse moves within the list: nothing. It leaves the list: the list goes to its end.
    await page.mouse.move(high.x + 40, high.y + 2);
    await page.waitForTimeout(HELD_MS);
    expect(await listTop(page), "the list's offset, after a move within the list").toBe(top);
    await page.mouse.move(away.x, away.y);
    await expect(list, "the list, once the mouse has left it").toHaveAttribute("data-at-end", "true", { timeout: ACT_WAIT_MS });
    expect(await shortOfEnd(page), "at its end").toBeLessThanOrEqual(SLACK_PX);
    expect(await listTop(page), "further down than it stood").toBeGreaterThan(top + SLACK_PX);

    // Answered elsewhere, the mouse at rest high in the list again: the panel loses its options, and the list keeps its place over a gap.
    const again = await highOnAMessage(page);
    await page.mouse.move(again.x, again.y);
    const stoodAgain = await under(page, again), topAgain = await listTop(page);
    stage.say([poll(true)]);
    await stage.sync();
    await rests(page, again);
    stage.give();
    await expect(panel, "the panel says that the question is resolved").toHaveAttribute("data-bar", "resolved", { timeout: ACT_WAIT_MS });
    expect((await box(bottom)).y, "the bottom's top, the options gone: more of the list shows").toBeGreaterThan(taller.y + SLACK_PX);
    await page.waitForTimeout(HELD_MS);
    expect(await under(page, again), "what stands under the mouse, in a list of which more came to show").toEqual(stoodAgain);
    expect(Math.abs(await listTop(page) - topAgain), "the list's offset, under the mouse at rest").toBeLessThan(STILL_PX);
    await page.mouse.move(away.x, away.y);
    await expect.poll(async () => (await listTop(page)) < topAgain - SLACK_PX && (await shortOfEnd(page)) <= SLACK_PX,
      { message: "the list at the end of what it draws, the room let go, once the mouse has left it", timeout: ACT_WAIT_MS }).toBe(true);
    await expect(list).toHaveAttribute("data-at-end", "true");
  } finally {
    await stage.end();
  }
});

// CC-213, away from the list's end: a list John wheeled back is left where he reads, as it ever was, under the mouse
// and once it has left. The precondition is asserted: the list scrolls, and does not stand at its end.
test("aPanelLeavesAListThatJohnWheeledBackWhereHeReadsUnderAMouseAtRestAndAfter", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a mouse");
  test.setTimeout(RESTS_TEST_MS);
  const { page, stage, poll } = await inTheChat(fresh, true);
  const list = page.getByTestId("chat-list");
  try {
    await wheel(page, -WHEELED_BACK_PX);
    await page.waitForTimeout(AFTER_A_SCROLL_MS);
    const top = await listTop(page);
    expect(top, "the list is scrolled").toBeGreaterThan(0);
    await expect(list, "and does not stand at its end").not.toHaveAttribute("data-at-end");
    expect(await shortOfEnd(page), "nor near it").toBeGreaterThan(WHEELED_BACK_PX / 2);
    const lists = await box(list), high = await highOnAMessage(page);
    await page.mouse.move(high.x, high.y);
    const stood = await under(page, high);
    stage.say([poll(false)]);
    await stage.sync();
    await rests(page, high);
    stage.give();
    await expect(pinnedOf(page, POLL), "the panel, with the mouse at rest far over it").toBeVisible({ timeout: ACT_WAIT_MS });
    await page.waitForTimeout(HELD_MS);
    expect(await under(page, high), "what stands under the mouse, in a list away from its end").toEqual(stood);
    expect(await listTop(page), "the list's offset, under the mouse at rest").toBe(top);
    await page.mouse.move(high.x, lists.y / 2);
    await page.waitForTimeout(HELD_MS);
    expect(await listTop(page), "the list's offset, once the mouse has left: where he reads").toBe(top);
    await expect(list).not.toHaveAttribute("data-at-end");
  } finally {
    await stage.end();
  }
});

// CC-213, a message that joins. The chat is long and stands at its end; the mouse rests high in the list. A message of
// the agent's joins by hera's word, an event of the page's own sync: it is in the document, under what shows, the list
// is not taken to it, and what stands under the mouse is what stood there. The chat has no pill of its own: that the
// list no longer says `data-at-end` is its sign that a message joined out of sight. The mouse leaves the list: the list
// goes to its end, the message in sight.
test("aMessageThatJoinsLeavesAListAtItsEndAsItIsUnderAMouseAtRestUntilTheMouseHasLeftIt", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a mouse");
  test.setTimeout(RESTS_TEST_MS);
  const { page, stage, id } = await inTheChat(fresh, true);
  const list = page.getByTestId("chat-list"), joined = page.locator('[data-message-id="' + JOINS + '"]');
  try {
    const lists = await box(list), high = await highOnAMessage(page);
    await page.mouse.move(high.x, high.y);
    const stood = await under(page, high), top = await listTop(page);
    expect(await shortOfEnd(page), "the list at its end").toBeLessThanOrEqual(SLACK_PX);
    stage.say([], [joining(id, "A message that joins under the mouse, " + info.project.name + ".")]);
    await stage.sync();
    await rests(page, high);
    stage.give();
    await expect(joined, "the message joins the list").toHaveCount(1, { timeout: ACT_WAIT_MS });
    await page.waitForTimeout(HELD_MS);
    expect(await under(page, high), "what stands under the mouse, in a list at its end").toEqual(stood);
    expect(await listTop(page), "the list's offset, under the mouse at rest").toBe(top);
    await expect(list, "the message joined under what shows, and the list says so").not.toHaveAttribute("data-at-end");
    const foot = lists.y + lists.height;
    expect((await box(joined)).y, "the message's top, at the foot of what shows or under it").toBeGreaterThan(foot - SLACK_PX - 1);
    await page.mouse.move(high.x, lists.y / 2);
    await expect(list, "the list, once the mouse has left it").toHaveAttribute("data-at-end", "true", { timeout: ACT_WAIT_MS });
    expect(await shortOfEnd(page), "at its end").toBeLessThanOrEqual(SLACK_PX);
    const joinedAt = await box(joined);
    expect(joinedAt.y + joinedAt.height, "the message's foot, in sight").toBeLessThanOrEqual(foot + 1);
  } finally {
    await stage.end();
  }
});

// CC-213, the room across two chats (audit 56's F1). The screen keeps the list's element when a key takes it on to
// the next chat of the pass, and that chat's own scroll is attached to it: a room held at the list's foot for the
// first chat, left there, stood under the second for good, which then opened at its end over that much of nothing.
// Two chats stand next to each other in the list, dev-prose's and dev-menu's, in whichever order hera has them; the
// first is made long and opened from its row. A question's panel comes while the mouse is off the list, which
// follows it; the mouse comes to rest high in the list, the question is answered elsewhere, and the room is held:
// the list's end is taller than its own height, and the list stands where it stood. Then J, by the keyboard, the
// mouse where it rests: the next chat is drawn, the list's end has its own height again, and the list stands at the
// end of what it draws, before the mouse has left and after.
test("aRoomHeldUnderOneChatIsNotLeftUnderTheChatThatAKeyGoesOnTo", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a mouse");
  test.setTimeout(RESTS_TEST_MS);
  openForm(MENU);
  const { page, seen } = await ownDevice(fresh, 0);
  // dev-menu's chat as a row: where the stream holds none, one message said in the chat pushed over the menu's item brings it there (C3.4).
  await expect(question(page, MENU), "dev-menu's question").toBeVisible({ timeout: ROW_WAIT_MS });
  if ((await chatRow(page, MENU).count()) === 0) {
    await openSessionChat(page, MENU);
    await said(page, seen, FOR_A_ROW);
    await expect.poll(() => answered(seen).at(-1), { timeout: WRITE_WAIT_MS }).toBe(202);
    // Back to the menu's item, which the chat was pushed over, and from it to the list.
    await page.getByTestId("chat-back").click();
    await backToTheStream(page);
  }
  await expect(chatRow(page, MENU), "dev-menu's chat, a row of the Inbox").toBeVisible({ timeout: RECORDED_WAIT_MS });
  // The list is loaded again, so that both chats stand in their section, neither under what came since the page was opened.
  await paced(page);
  await page.reload();
  await expect(chatRow(page, MENU)).toBeVisible({ timeout: LIVE_WAIT_MS });
  await expect(chatRow(page, PROSE)).toBeVisible({ timeout: LIVE_WAIT_MS });
  const ids = { [PROSE]: (await chatRow(page, PROSE).getAttribute("data-item")) ?? "", [MENU]: (await chatRow(page, MENU).getAttribute("data-item")) ?? "" };
  const listed = await page.locator('[data-testid="row"][data-item]').evaluateAll((rows) => rows.map((row) => row.getAttribute("data-item") ?? ""));
  const places = { [PROSE]: listed.indexOf(ids[PROSE]), [MENU]: listed.indexOf(ids[MENU]) };
  expect(Math.abs(places[PROSE] - places[MENU]), "the two chats stand next to each other in the list").toBe(1);
  const from = places[PROSE] < places[MENU] ? PROSE : MENU, to = from === PROSE ? MENU : PROSE;

  const { stage, poll, short } = await inTheChat(fresh, true, { page, seen, title: from });
  const list = page.getByTestId("chat-list"), bottom = page.getByTestId("chat-bottom"), panel = pinnedOf(page, POLL);
  const endHeight = (): Promise<number> => page.getByTestId("chat-end").evaluate((end) => end.getBoundingClientRect().height);
  try {
    const lists = await box(list), away = { x: lists.x + lists.width / 2, y: lists.y / 2 };
    const own = await endHeight();
    // The panel comes with the mouse on the chat's bar: the list follows it.
    await page.mouse.move(away.x, away.y);
    stage.say([poll(false)]);
    await stage.sync();
    await rests(page, away);
    stage.give();
    await expect(panel, "the panel").toBeVisible({ timeout: ACT_WAIT_MS });
    await expect(list, "the list followed the panel, no mouse at rest on it").toHaveAttribute("data-at-end", "true");
    const taller = await box(bottom);
    // The mouse rests high in the list; the question is answered elsewhere, and the room is held. The list's offset is
    // read once the mouse rests again after the sync was asked for: the cover of a page told that it is hidden may be
    // told to the list as the mouse's leaving (`rests`), which brings an end that a late change of the bottom left owed.
    const high = await highOnAMessage(page);
    await page.mouse.move(high.x, high.y);
    await page.waitForTimeout(2 * HIS_MS);
    stage.say([poll(true)]);
    await stage.sync();
    await rests(page, high);
    const top = await listTop(page);
    stage.give();
    await expect(panel, "the panel says that the question is resolved").toHaveAttribute("data-bar", "resolved", { timeout: ACT_WAIT_MS });
    expect((await box(bottom)).y, "the bottom's top, the options gone: more of the list shows").toBeGreaterThan(taller.y + SLACK_PX);
    await page.waitForTimeout(HELD_MS);
    expect(Math.abs((await listTop(page)) - top), "the list's offset, under the mouse at rest").toBeLessThan(STILL_PX);
    expect(await endHeight(), "the list's end, with the room held over its own height").toBeGreaterThan(own + SLACK_PX);

    // J: the pass goes on to the chat that stands next, drawn into the same list. The first chat's long page is ended first.
    await short();
    await page.keyboard.press("j");
    await expect(listedChat(page, ids[to]), "the chat of " + to + ", which the key went on to").toBeVisible({ timeout: ACT_WAIT_MS });
    await expect(page.locator('[data-message-id^="m-8000000"]'), "none of the first chat's long page").toHaveCount(0);
    await page.waitForTimeout(HELD_MS);
    expect(await endHeight(), "the list's end under the next chat: its own height, no room").toBe(own);
    expect(await shortOfEnd(page), "the next chat, at the end of what it draws").toBeLessThanOrEqual(SLACK_PX);
    await expect(list).toHaveAttribute("data-at-end", "true");
    await page.mouse.move(away.x, away.y);
    await page.waitForTimeout(HELD_MS);
    expect(await endHeight(), "and once the mouse has left").toBe(own);
    expect(await shortOfEnd(page)).toBeLessThanOrEqual(SLACK_PX);
  } finally {
    await stage.end();
  }
});

test("theChatsChipsComeAndChangeOnlyWhereNoPointerRestsOnTheirGround", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a mouse");
  test.setTimeout(RESTS_TEST_MS);
  const { page, seen, stage, chatWith } = await inTheChat(fresh);
  const chat = page.getByTestId("chat"), chips = page.getByTestId("chip");
  try {
    // The mouse rests far from the bottom: hera's chips come at once.
    const lists = await box(page.getByTestId("chat-list"));
    const high = { x: lists.x + lists.width / 2, y: lists.y + FROM_THE_TOP_PX };
    await page.mouse.move(high.x, high.y);
    stage.say([chatWith({}, ["Yes", "No"])]);
    await stage.sync();
    await rests(page, high);
    stage.give();
    await expect(chips, "hera's chips").toHaveText(["Yes", "No"], { timeout: ACT_WAIT_MS });

    // The mouse rests on the first chip. hera's next word has other chips, and the chat out of the stream.
    const on = await middle(chips.first());
    await page.mouse.move(on.x, on.y);
    const stood = await under(page, on), posted = seen.paths("POST").length;
    stage.say([chatWith({ stream: null }, ["Keep", "Drop"])]);
    await stage.sync();
    await rests(page, on);
    stage.give();
    // That word is the page's: the control under the composer, which stands on other ground, is Next now.
    await expect(chat, "the chat is out of the stream").toHaveAttribute("data-bottom", "next", { timeout: ACT_WAIT_MS });
    await expect(page.getByTestId("chat-next"), "Next, whose ground the mouse does not rest on").toBeVisible();
    await page.waitForTimeout(HELD_MS);
    await expect(chips, "the chips as they stood, under the resting mouse").toHaveText(["Yes", "No"]);
    expect(await under(page, on), "what stands under the mouse").toEqual(stood);
    await page.mouse.click(on.x, on.y);
    await page.waitForTimeout(HELD_MS);
    expect(seen.paths("POST").slice(posted).filter((path) => !path.endsWith("/presence")), "a press on the chip that is no longer one sent nothing").toEqual([]);
    await expect(chips).toHaveText(["Yes", "No"]);
    // The mouse leaves: the chips are hera's newest.
    await page.mouse.move(high.x, high.y);
    await expect(chips, "the chips, once the mouse has left").toHaveText(["Keep", "Drop"], { timeout: ACT_WAIT_MS });
  } finally {
    await stage.end();
  }
});

test("nextDoesNotTakeDoneForNowsPlaceUnderAMouseThatRestsOnIt", async ({ fresh }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects: a mouse");
  test.setTimeout(RESTS_TEST_MS);
  const { page, seen, stage, id, chatWith } = await inTheChat(fresh);
  const chat = page.getByTestId("chat"), done = page.getByTestId("done-for-now"), next = page.getByTestId("chat-next");
  try {
    const on = await middle(done);
    await page.mouse.move(on.x, on.y);
    const stood = await under(page, on), posted = seen.paths("POST").length;
    stage.say([chatWith({ stream: null })]);
    await stage.sync();
    await rests(page, on);
    stage.give();
    await expect(chat, "the chat is out of the stream").toHaveAttribute("data-bottom", "next", { timeout: ACT_WAIT_MS });
    await page.waitForTimeout(HELD_MS);
    await expect(done, "Done for now as it stood, under the resting mouse").toBeVisible();
    await expect(next).toHaveCount(0);
    expect(await under(page, on), "what stands under the mouse").toEqual(stood);
    await page.mouse.click(on.x, on.y);
    await page.waitForTimeout(HELD_MS);
    expect(seen.paths("POST").slice(posted).filter((path) => !path.endsWith("/presence")), "a press on the button that is no longer Done for now wrote nothing").toEqual([]);
    await expect(chat, "and left nothing").toHaveAttribute("data-item", id);
    // The mouse leaves the button: Next stands there.
    const lists = await box(page.getByTestId("chat-list"));
    await page.mouse.move(lists.x + lists.width / 2, lists.y + FROM_THE_TOP_PX);
    await expect(next, "Next, once the mouse has left the button").toBeVisible({ timeout: ACT_WAIT_MS });
    await expect(done).toHaveCount(0);
  } finally {
    await stage.end();
  }
});

test("aFingerIsNoRestingPointerAndAPanelComesUnderWhereItTapped", async ({ fresh }, info) => {
  test.skip(!info.project.name.endsWith("-phone"), "the phone projects: a finger");
  test.setTimeout(RESTS_TEST_MS);
  const { page, stage, poll } = await inTheChat(fresh);
  try {
    const was = await box(page.getByTestId("chat-bottom"));
    const strip = { x: was.x + was.width / 2, y: was.y - INTO_THE_STRIP_PX };
    await page.touchscreen.tap(strip.x, strip.y);
    // And a mouse told of on such a device, as a test's click is made of one, is no pointer at rest either: the
    // device says that nothing of it hovers and its one pointer is coarse.
    expect(await page.evaluate(() => matchMedia("(hover: none) and (pointer: coarse)").matches), "the phone project's device").toBe(true);
    stage.say([poll(false)]);
    await stage.sync();
    await rests(page, strip);
    stage.give();
    await expect(pinnedOf(page, POLL), "the panel, over the strip that the finger tapped").toBeVisible({ timeout: ACT_WAIT_MS });
    expect((await box(page.getByTestId("chat-bottom"))).y, "the bottom's top, with the panel").toBeLessThan(was.y - INTO_THE_STRIP_PX);
  } finally {
    await stage.end();
  }
});

// J139 for a chat's bottom on a phone (the lead's word of 2026-12-04): a finger is no resting pointer, and what
// guards a tap there is the bottom's wait. What hera's word moved waits the rest time, 600 ms, as a row that another
// hand brought under a finger does in the list, and no longer the settle time, 300 ms, which is his own act's. hera's
// chips, staged in the answer of the page's own sync, come under a clock that stands: they are drawn waiting; at the
// settle time's end they wait still, and a finger's tap on one sends nothing; a millisecond short of the rest time
// they wait; and at its end they take a tap. None is given them then: the case writes nothing.
test("onAPhoneHerasChipsTakeNoTapForTheRestTimeAndNotTheSettleTimeAlone", async ({ fresh }, info) => {
  test.skip(!info.project.name.endsWith("-phone"), "the phone projects: a finger");
  test.setTimeout(RESTS_TEST_MS);
  // The clock is the test's own from before the first page of the profile.
  await fresh.clock.install();
  const { page, seen, stage, chatWith } = await inTheChat(fresh);
  const chips = page.getByTestId("chip");
  try {
    expect([SETTLE_MS, REST_MS]).toEqual([300, 600]);
    stage.say([chatWith({}, ["Yes", "No"])]);
    await stage.sync();
    await stopClock(page);
    stage.give();
    await expect(chips, "hera's chips").toHaveText(["Yes", "No"], { timeout: ACT_WAIT_MS });
    await expect(chips.first(), "drawn waiting as they come").toBeDisabled();
    const posted = seen.paths("POST").length;
    // The settle time has passed: his own act's time, and not the time of what came by hera's word.
    await page.clock.runFor(SETTLE_MS);
    await expect(chips.first(), "waiting still at the settle time's end").toBeDisabled();
    const on = await middle(chips.first());
    await page.touchscreen.tap(on.x, on.y);
    await page.clock.runFor(REST_MS - SETTLE_MS - 1);
    await expect(chips.first(), "waiting a millisecond short of the rest time").toBeDisabled();
    expect(seen.paths("POST").slice(posted).filter((path) => !path.endsWith("/presence")), "the tap inside the rest time sent nothing").toEqual([]);
    await page.clock.runFor(1);
    await expect(chips.first(), "at the rest time's end the chip takes a tap").toBeEnabled();
    await expect(chips.last()).toBeEnabled();
    expect(seen.paths("POST").slice(posted).filter((path) => !path.endsWith("/presence")), "and nothing was sent in all").toEqual([]);
  } finally {
    await page.clock.resume();
    await stage.end();
  }
});
