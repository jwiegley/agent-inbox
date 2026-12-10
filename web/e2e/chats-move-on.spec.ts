// A reply made in a chat that stands in the pass parks the chat and the pane goes on (J210), in a browser, against
// the fixture fleet (src/core/chat/goOn.ts, `repliesPark` and `answerTaken`; src/ui/chat/ChatScreen.tsx; the
// model's `park`, src/core/chat/model.ts). John, 2026-12-09 (J206): "I never want to be held waiting while
// transmission is going on, especially when that transmission work almost always succeeds. If it doesn't succeed,
// then it can return back to the inbox as something I need to review." Asked whether Send too should go on, he chose
// "Everything moves on, Send too".
//
// So, in a chat opened from its row: a typed Send, the Send key, a quick reply of his and Send and next each say
// `park` to hera (C3.4, CC-180), and the pane has left the chat within a second of the press, for the pass's next
// item or for the stream's route; the chat's row has left the list; the message goes its way; and the chat is a row
// again at the session's reply, or where the message did not reach its session. What is on its way keeps its Undo
// on the strip of the screen that follows, and his Undo brings the chat back as it stood (CC-181), his words in
// its composer. An option of a question pinned over
// the composer is an answer to an item: it parks nothing, and the pane goes on once the flow has taken it. A send
// that hera refuses keeps him in the chat with her line. And a chat pushed over an item's screen is as it was:
// nothing parks, and Send stays in it (the keys of such a chat are chat.spec.ts's, `theKeysOfAChat`).
//
// What the file types and leaves, in a project. Into dev-prose's pane two lines, the typed message and the quick
// reply, each answered by the session, which brings dev-prose's chat back into the stream, where the file found it;
// the message that is undone is typed nowhere, and hera's cancel brings the chat back.
// Into dev-menu's pane the one key that answers its menu, which the last case opens again. In dev-menu's chat two
// or three messages of his stay held under their Send again, the session being at its menu, and that chat stands in
// the stream as a row, as chat.spec.ts leaves it: the file is named to run after that one. Each case is on a device
// of its own (`ownDevice`).
import type { Locator, Page } from "@playwright/test";
import { expect, takeLines, test } from "./fixtures";
import { agentsAfter, atTheList, chatRow, giveReplies, message, openSessionChat, ownDevice, reopened, rowLeft, said } from "./support/chat";
import { CONFLICT_LINE } from "./support/digest";
import { readEnv } from "./support/env";
import { MENU_OPEN, openForm, paneHolds, paneText, queueOff, queueOn, STRICT_TAKEN, typedIn, typedOnce } from "./support/fleet";
import { ACT_WAIT_MS, backToTheStream, HOLD_S, member, question, RECORDED_WAIT_MS, ROW_START, ROW_WAIT_MS, rowOf, saidBy, WRITE_WAIT_MS } from "./support/page";
import type { Watched } from "./support/page";
import { refuse } from "./support/parity";

// The sessions of the fleet whose chats the cases reply in: one that answers every message, and one at its menu.
const PROSE = "dev-prose", MENU = "dev-menu";
// What he writes, and his own quick reply.
const TYPED = "Go on with the buffered path", REPLY = "Agreed, go on.", AT_THE_MENU = "Which lane is next", PUSHED = "Kept in the chat it was written in",
  REFUSED = "A reply that hera refuses", UNDONE = "Taken back before it went";
// hera's lines (C11.4, the gateway's vocabulary): under a message that agent-deck refused at a menu, and her refusal as a case stands it in.
const NOT_SENT_AT_A_MENU = "Not sent: a menu or a draft is open in the session";
// The hold of his own setting, in seconds: the build's default, and what he keeps (src/core/store/settings.ts, `hold_seconds`).
const HIS_HOLD_S = 3;
// How soon after the press the pane must have left the chat, and how long a case looks at a pane that must stay.
const ON_WITHIN_MS = 1_000, STAYS_MS = 2_000;
// How long a control of the chat's bottom is left to settle before a press on it (src/core/chat/still.ts), with room.
const SETTLED_MS = 900;
// How long the session has to reply, and the reply to bring its chat back; and a case that waits for the fleet more than once.
const REPLY_WAIT_MS = 60_000, MOVES_TEST_MS = 240_000;
// How long a row has to leave a list that stands beside the pane while the hold that took it out still runs: well inside a hold of HOLD_S.
const LEFT_IN_HOLD_MS = 2_000;
// How long a chat that came back is watched for staying: a tick of hera's engine and more (TICK_S of gateway/agent_inbox/engine.py).
const STANDS_MS = 7_000;

// The bodies of the messages that the context's pages posted so far, and what hera answered each, by its status.
function posted(seen: Watched): unknown[] {
  return seen.bodies("POST", "/messages");
}
function answered(seen: Watched): number[] {
  return seen.responses("POST", "/messages").map((answer) => answer.status);
}

// The screen of the chat `id`, and the question pinned over a chat's composer for the item `item` with its option `key`.
function chatOf(page: Page, id: string): Locator {
  return page.locator('[data-testid="chat"][data-item="' + id + '"]');
}
function pinnedOf(page: Page, item: string): Locator {
  return page.locator('[data-testid="pinned"][data-item="' + item + '"]');
}
function pinnedOption(page: Page, item: string, key: string): Locator {
  return pinnedOf(page, item).getByTestId("option").and(page.locator('[data-key="' + key + '"]'));
}

// The chat of the session `title`, which stands as a row, opened from that row and listed: a chat that stands in the pass. Its id.
async function openFromItsRow(page: Page, title: string): Promise<string> {
  const found = chatRow(page, title);
  await expect(found, "the row of the chat of " + title).toBeVisible({ timeout: ROW_WAIT_MS });
  const id = (await found.getAttribute("data-item")) ?? "";
  await found.getByTestId("row-open").click({ position: ROW_START });
  await expect(chatOf(page, id).and(page.locator('[data-listed="true"]')), "the chat of " + title + ", listed").toBeVisible({ timeout: ACT_WAIT_MS });
  return id;
}

// What the page keeps of a press and of the pane's leaving a chat, each by the page's own clock, null until it happened.
interface Followed { pressedAt: number | null; leftAt: number | null }
const FOLLOWED = "__movesOn";

// In the page, from now on: when his next press began, whichever event says it first, and when the document first
// held no screen of the chat `id` after it, read at each change of the document.
function followInPage({ name, id }: { name: string; id: string }): void {
  const kept: Followed = { pressedAt: null, leftAt: null };
  Reflect.set(window, name, kept);
  const pressed = (): void => {
    kept.pressedAt ??= performance.now();
  };
  for (const type of ["pointerdown", "mousedown", "touchstart", "keydown"]) document.addEventListener(type, pressed, { capture: true });
  const note = (): void => {
    if (kept.pressedAt === null || kept.leftAt !== null) return;
    if (document.querySelector('[data-testid="chat"][data-item="' + id + '"]') === null) kept.leftAt = performance.now();
  };
  new MutationObserver(note).observe(document.body, { subtree: true, childList: true, attributes: true });
}

// The page follows its next press and the leaving of the chat `id` from now on: what it has kept, whenever asked.
async function follow(page: Page, id: string): Promise<() => Promise<Followed>> {
  await page.evaluate(followInPage, { name: FOLLOWED, id });
  return () => page.evaluate((name) => Reflect.get(window, name) as Followed, FOLLOWED);
}

// The pane went on from the chat `id` within a second of the press that `read` followed, and what stands now is a
// screen of the pass or the stream, and no screen of that chat.
async function wentOn(page: Page, read: () => Promise<Followed>, id: string): Promise<void> {
  await expect.poll(async () => (await read()).leftAt, { message: "the pane has left the chat", timeout: WRITE_WAIT_MS }).not.toBeNull();
  const { pressedAt, leftAt } = await read();
  expect((leftAt ?? Infinity) - (pressedAt ?? 0), "ms from his press to the pane's leaving the chat").toBeLessThan(ON_WITHIN_MS);
  await expect(chatOf(page, id)).toHaveCount(0);
  await expect(page.getByTestId("item").or(page.getByTestId("chat")).or(page.getByTestId("stream")).first(), "a screen of the pass, or the stream").toBeVisible();
}

// The pane stayed in the chat `id`: no leaving was followed for `STAYS_MS` after the press, and the chat's screen stands.
async function stayed(page: Page, read: () => Promise<Followed>, id: string): Promise<void> {
  await page.waitForTimeout(STAYS_MS);
  expect((await read()).leftAt, "the pane never left the chat").toBeNull();
  await expect(chatOf(page, id)).toBeVisible();
}

// dev-menu's chat as a row of the Inbox, the session at its open menu: its id. Where the stream holds no such row,
// one message is written in the chat pushed over the menu's item, which parks nothing, hera holds unsent at the
// menu, and brings a chat that she has just made into her stream (C3.4); the page is then back at the list.
async function menusChatAsARow(page: Page, seen: Watched): Promise<string> {
  await expect(question(page, MENU), "dev-menu's question").toBeVisible({ timeout: ROW_WAIT_MS });
  const found = chatRow(page, MENU);
  if ((await found.count()) === 0) {
    await openSessionChat(page, MENU);
    await said(page, seen, PUSHED);
    await expect.poll(() => answered(seen).at(-1), { timeout: WRITE_WAIT_MS }).toBe(202);
    await page.getByTestId("chat-back").click();
    await backToTheStream(page);
  }
  await expect(found, "dev-menu's chat, a row of the Inbox").toBeVisible({ timeout: RECORDED_WAIT_MS });
  return (await found.getAttribute("data-item")) ?? "";
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

// A chat pushed over an item's screen is as it was (J210's third point): he opened it to write, its way back is the
// item, and a Send in it parks nothing and stays. dev-menu is at its menu, so hera holds the message unsent and
// nothing is typed. The case comes first: in a fleet just started its message is what brings dev-menu's chat into
// the stream, where the two cases of that chat find it.
test("aSendInAChatPushedOverAnItemParksNothingAndStaysInIt", async ({ fresh }) => {
  openForm(MENU);
  const { page, seen } = await ownDevice(fresh, 0);
  await expect(question(page, MENU), "dev-menu's question").toBeVisible({ timeout: ROW_WAIT_MS });
  await openSessionChat(page, MENU);
  const id = (await page.getByTestId("chat").getAttribute("data-item")) ?? "";
  const pane = paneText(MENU);
  expect(pane, "the menu stands in the pane").toContain(MENU_OPEN);
  await page.getByTestId("composer").fill(PUSHED);
  const read = await follow(page, id);
  await page.getByTestId("send").click();
  await expect.poll(() => answered(seen), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  expect(posted(seen)).toEqual([expect.objectContaining({ text: PUSHED, park: false })]);
  const sent = String(member(posted(seen)[0], "message_id"));
  await stayed(page, read, id);
  // The message stands in the chat he is in, with hera's line for it, and the chat is a row of the stream.
  await expect(message(page, sent).getByTestId("delivery-line")).toHaveText(NOT_SENT_AT_A_MENU, { timeout: RECORDED_WAIT_MS });
  expect(paneText(MENU), "nothing was typed into dev-menu's pane").toBe(pane);
  await page.getByTestId("chat-back").click();
  await backToTheStream(page);
  await expect(chatRow(page, MENU)).toBeVisible({ timeout: RECORDED_WAIT_MS });
});

// The typed Send, from the chat's row. dev-prose is set to queue, so that its reply comes when the case says: the
// pane goes on within a second of the press, the message says `park`, the chat's row has left the list and stays
// out while the session works, the line is typed into its pane, and the reply brings the chat back as a row, with
// his message and the session's answer in it.
test("aTypedSendFromAChatsRowParksItAndThePaneGoesOnAndTheReplyBringsTheChatBack", async ({ fresh }, info) => {
  test.setTimeout(MOVES_TEST_MS);
  const { page, seen } = await ownDevice(fresh, 0);
  const id = await openFromItsRow(page, PROSE);
  const typed = typedIn(PROSE), text = TYPED + ", " + info.project.name + ".";
  queueOn(PROSE);
  let sent: string;
  try {
    await page.getByTestId("composer").fill(text);
    const read = await follow(page, id);
    await page.getByTestId("send").click();
    await wentOn(page, read, id);
    await expect.poll(() => answered(seen), { timeout: WRITE_WAIT_MS }).toEqual([202]);
    expect(posted(seen)).toEqual([expect.objectContaining({ text, park: true })]);
    sent = String(member(posted(seen)[0], "message_id"));
    // The chat's row has left the list, and stays out while the session works on what he wrote.
    await rowLeft(page, id);
    await typedOnce(PROSE, typed, "> " + text);
    await page.waitForTimeout(STAYS_MS);
    await expect(rowOf(page, id), "the chat stays out while the session works").toHaveCount(0);
  } finally {
    queueOff(PROSE);
  }
  // The session's reply brings the chat back as a row, once, with what was said in it.
  await reopened(page, id, REPLY_WAIT_MS);
  await expect(message(page, sent)).toBeVisible();
  await expect.poll(() => agentsAfter(page, sent), { message: "the session's reply stands after his message", timeout: RECORDED_WAIT_MS }).toBeGreaterThan(0);
  expect(posted(seen), "one press sent one message").toHaveLength(1);
});

// A quick reply of his does the same, under the hold of his own setting, 3 s (the lead's word of 2026-12-09: the
// quick replies and the chips are what he presses most): the pane has left the chat within a second of the press,
// the hold still running; the strip of the screen that follows says the message and offers its Undo; the row is out
// of the list meanwhile; the word is typed once the hold is over; and the session's reply brings the chat back.
test("aQuickReplyFromAChatsRowParksItAndGoesOnWithItsUndoOnTheStripThatFollows", async ({ fresh }) => {
  test.setTimeout(MOVES_TEST_MS);
  const { page, seen } = await ownDevice(fresh, HIS_HOLD_S);
  await giveReplies(page, [REPLY]);
  const id = await openFromItsRow(page, PROSE);
  const typed = typedIn(PROSE);
  const reply = page.locator('[data-testid="reply"][data-word="' + REPLY + '"]');
  await expect(reply, "his own reply, over the composer").toBeVisible();
  await page.waitForTimeout(SETTLED_MS);
  const read = await follow(page, id);
  await reply.click();
  await wentOn(page, read, id);
  await expect.poll(() => answered(seen), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  expect(posted(seen)).toEqual([expect.objectContaining({ text: REPLY, park: true, hold_ms: HIS_HOLD_S * 1_000 })]);
  // What is on its way keeps its Undo on the strip of the screen that follows.
  await expect(page.getByTestId("strip-line")).toHaveText("Message to " + PROSE);
  await expect(page.getByTestId("strip-undo")).toBeVisible();
  await expect(chatOf(page, id)).toHaveCount(0);
  await rowLeft(page, id);
  // The hold over, the word is typed, once, and the reply brings the chat back.
  await typedOnce(PROSE, typed, "> " + REPLY);
  await expect(rowOf(page, id), "the chat's row, back at the session's reply").toBeVisible({ timeout: REPLY_WAIT_MS });
  expect(posted(seen), "one press sent one message").toHaveLength(1);
});

// His Undo of a parked message, pressed on the strip of the screen that follows, inside the hold (J210's fourth
// point; CC-181): hera cancels the hold and puts the chat back as it stood before the message parked it, a row
// again; the pane stays where he is; nothing is typed into the session; and opened from its row, the chat lists no
// such message and its composer holds his words.
test("hisUndoOfAParkedMessageBringsTheChatBackAsARowWithHisWordsInItsComposer", async ({ fresh }, info) => {
  test.setTimeout(MOVES_TEST_MS);
  const { page, seen } = await ownDevice(fresh, HOLD_S);
  const id = await openFromItsRow(page, PROSE);
  const typed = typedIn(PROSE), text = UNDONE + ", " + info.project.name + ".";
  await page.getByTestId("composer").fill(text);
  const read = await follow(page, id);
  await page.getByTestId("send").click();
  await wentOn(page, read, id);
  // Undo first, inside the hold: before it stand only the strip's line and, where the list is beside the pane, the row's leaving.
  await expect(page.getByTestId("strip-line")).toHaveText("Message to " + PROSE);
  if (await page.getByTestId("stream").isVisible()) await expect(rowOf(page, id), "the chat's row has left the list, inside the hold").toHaveCount(0, { timeout: LEFT_IN_HOLD_MS });
  await page.getByTestId("strip-undo").click();
  expect(answered(seen)).toEqual([202]);
  expect(posted(seen)).toEqual([expect.objectContaining({ text, park: true, hold_ms: HOLD_S * 1_000 })]);
  const sent = String(member(posted(seen)[0], "message_id")), hold = String(member(seen.responses("POST", "/messages")[0]?.json, "hold_id"));
  await expect.poll(() => seen.responses("DELETE", "/v1/holds/" + hold), { message: "hera cancelled the hold", timeout: WRITE_WAIT_MS })
    .toEqual([{ status: 200, json: expect.objectContaining({ state: "cancelled" }) }]);
  // The pane stays where he is, and the chat is a row again: opened from it, his words are the composer's, and no message of them stands in the list.
  await expect(chatOf(page, id), "the pane does not go back to the chat by itself").toHaveCount(0);
  await reopened(page, id, RECORDED_WAIT_MS);
  await expect(page.getByTestId("composer")).toHaveValue(text);
  await expect(message(page, sent)).toHaveCount(0);
  // Past the hold's time nothing was typed into the pane, and the chat is in the stream still.
  await page.waitForTimeout(HOLD_S * 1_000 + STAYS_MS);
  expect(typedIn(PROSE), "nothing was typed into dev-prose's pane").toEqual(typed);
  await page.getByTestId("composer").fill("");
  await atTheList(page);
  await expect(rowOf(page, id), "the chat that his Undo brought back stays a row").toBeVisible();
  expect(posted(seen), "one press sent one message").toHaveLength(1);
});

// A message that cannot be delivered: dev-menu is at its menu, where agent-deck's stand-in types nothing. Sent from
// the chat's row, by the Send key where the project has a keyboard and by Send on a phone, it parks the chat and
// the pane goes on; the row is out of the list through the hold; and once hera has tried, the chat is back as a row
// (CC-180, `back_undelivered`) and stays, with the message in it under hera's line and its Send again.
test("aParkedMessageThatDoesNotReachItsSessionBringsTheChatBackAsARowWithItsLine", async ({ fresh }, info) => {
  test.setTimeout(MOVES_TEST_MS);
  openForm(MENU);
  const { page, seen } = await ownDevice(fresh, HOLD_S);
  const id = await menusChatAsARow(page, seen);
  const before = posted(seen).length;
  await rowOf(page, id).getByTestId("row-open").click({ position: ROW_START });
  await expect(chatOf(page, id).and(page.locator('[data-listed="true"]'))).toBeVisible({ timeout: ACT_WAIT_MS });
  const pane = paneText(MENU);
  expect(pane, "the menu stands in the pane").toContain(MENU_OPEN);
  const text = AT_THE_MENU + ", " + info.project.name + "?";
  await page.getByTestId("composer").fill(text);
  const read = await follow(page, id);
  if (info.project.name.endsWith("-phone")) await page.getByTestId("send").click();
  else await page.keyboard.press(info.project.name.startsWith("chromium") ? "Control+Enter" : "Meta+Enter");
  await wentOn(page, read, id);
  await expect.poll(() => answered(seen).length, { timeout: WRITE_WAIT_MS }).toBe(before + 1);
  expect([answered(seen).at(-1), posted(seen).at(-1)]).toEqual([202, expect.objectContaining({ text, park: true })]);
  const sent = String(member(posted(seen).at(-1), "message_id"));
  await rowLeft(page, id);
  // hera's try ends at the menu: the chat is back, and stays.
  await expect(rowOf(page, id), "the chat's row, back since the message was not sent").toBeVisible({ timeout: RECORDED_WAIT_MS });
  await page.waitForTimeout(STANDS_MS);
  await reopened(page, id, RECORDED_WAIT_MS);
  await expect(message(page, sent).getByTestId("delivery-line")).toHaveText(NOT_SENT_AT_A_MENU, { timeout: RECORDED_WAIT_MS });
  await expect(message(page, sent).getByTestId("send-again")).toBeVisible();
  expect(paneText(MENU), "nothing was typed into dev-menu's pane: its menu stands as it stood").toBe(pane);
});

// A send that hera refuses keeps him in the chat, with her line and his words (J210's third point). The refusal is
// the case's own, in hera's form: the message said `park`, and since she refused it nothing is parked, the chat's
// row standing where it stood.
test("aSendThatHeraRefusesKeepsHimInTheChatWithItsLine", async ({ fresh, guard }) => {
  const BUSY = "Not sent: the session is busy";
  const { page, seen } = await ownDevice(fresh, 0);
  const id = await openFromItsRow(page, PROSE);
  const typed = typedIn(PROSE);
  const lift = await refuse(page, "POST", "/messages", 409, "session_busy", BUSY);
  try {
    await page.getByTestId("composer").fill(REFUSED);
    const read = await follow(page, id);
    await page.getByTestId("send").click();
    await expect.poll(() => answered(seen), { timeout: WRITE_WAIT_MS }).toEqual([409]);
    expect(posted(seen)).toEqual([expect.objectContaining({ text: REFUSED, park: true })]);
    await expect(page.getByTestId("chat-line")).toHaveText(BUSY);
    await stayed(page, read, id);
    await expect(page.getByTestId("composer")).toHaveValue(REFUSED);
  } finally {
    await lift();
  }
  expect(takeLines(guard, CONFLICT_LINE)).toBe(1);
  // Nothing went, and the chat is a row still. The words he did not send are taken out of the composer again.
  expect(typedIn(PROSE), "nothing was typed into dev-prose's pane").toEqual(typed);
  await page.getByTestId("composer").fill("");
  await atTheList(page);
  await expect(rowOf(page, id)).toBeVisible();
  expect(posted(seen)).toHaveLength(1);
});

// An option of a question pinned over the composer, answered in a chat that stands in the pass: the answer goes as
// ever, to the item, by the path `screen`; the pane goes on once the flow has taken it; nothing parks, so the
// chat's row stands; and the session takes the answer. The menu is then opened again, as the file found it.
test("aPinnedOptionAnsweredInAChatOfThePassGoesOnAndTheAnswerIsRecorded", async ({ fresh }) => {
  test.setTimeout(MOVES_TEST_MS);
  openForm(MENU);
  try {
    const { page, seen } = await ownDevice(fresh, 0);
    const id = await menusChatAsARow(page, seen);
    const item = (await question(page, MENU).getAttribute("data-item")) ?? "";
    const before = posted(seen).length;
    await rowOf(page, id).getByTestId("row-open").click({ position: ROW_START });
    await expect(chatOf(page, id).and(page.locator('[data-listed="true"]'))).toBeVisible({ timeout: ACT_WAIT_MS });
    await expect(pinnedOf(page, item)).toBeVisible();
    const option = pinnedOption(page, item, "1");
    await expect(option).toBeVisible();
    const word = await saidBy(option);
    await page.waitForTimeout(SETTLED_MS);
    const read = await follow(page, id);
    await option.click();
    await wentOn(page, read, id);
    await expect.poll(() => seen.responses("POST", "/answer").map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
    expect(seen.bodies("POST", "/answer").map((body) => [member(body, "choice"), member(body, "path")])).toEqual([["1", "screen"]]);
    await expect(page.getByTestId("strip-line")).toHaveText("Answered " + word + " \u00B7 " + MENU);
    // It was an answer and no message: nothing more was posted to the chat, nothing left it, and its row stands.
    expect(posted(seen)).toHaveLength(before);
    expect(seen.paths("POST").filter((path) => path.endsWith("/done"))).toEqual([]);
    await atTheList(page);
    await expect(rowOf(page, id), "the chat's row stands: an answer parks nothing").toBeVisible();
    // The session has taken the answer.
    await expect.poll(() => paneText(MENU), { message: "dev-menu's pane has left its menu", timeout: RECORDED_WAIT_MS }).not.toContain(MENU_OPEN);
    await paneHolds(MENU, STRICT_TAKEN);
  } finally {
    openForm(MENU);
  }
});
