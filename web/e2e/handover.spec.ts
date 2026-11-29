// The handover in a browser (the design, 7.7; the contracts' C3.4, CC-74),
// against the fixture fleet, in both engines: what a message names is the
// newest agent message that the chat's list had drawn at the tap, and it is
// kept with the message from that moment. Each test reads what the page sent
// off the wire, and holds it against what the document listed at the very
// click, which a recorder in the page notes before the page's own listener
// hears the click (support/chat.ts, recordTaps):
//
// - a message sent while a message of the session's is on its way to the
//   list names what the document listed at its click, at three moments of
//   that way: before the message has come, at the drawing that lists it,
//   and once it stands in the list;
// - a message that waited in the outbox goes with the value of its tap,
//   though hera's chat has taken a newer message since, which the document
//   lists before the send that hera takes is made, and across a reload;
// - a chat that is not listed takes no send, and keeps nothing of one;
// - two tabs send a message that waited once;
// - and one of John's own quick replies names what the document listed at
//   its tap, as a chip does.
//
// What hera then does with the name, in a chat that a discussion binds, is
// e2e/zzz-handover-rows.spec.ts. Here dev-prose is bound to none, whatever
// its chat holds by then: every message goes by the direct route, is typed
// bare into the session's pane, and its test ends once the pane holds it.
//
// The run has one fleet, which the four projects use one after another: each
// test asserts requests, ids and hera's lines, never the chat's whole
// content, and runs under no hold on a device of its own (ownDevice).
import type { Locator, Page, Route } from "@playwright/test";
import { expect, LIVE_WAIT_MS, paced, test } from "./fixtures";
import type { Guard } from "./fixtures";
import { syncNow } from "./support/appPage";
import { agentIds, agentsAfter, message, openChat, ownDevice, taps } from "./support/chat";
import { readEnv } from "./support/env";
import { later, laterSoon, scan, typedIn, typedOnce } from "./support/fleet";
import { goOffline, goOnline, live, member, openStream, outbox, ROW_WAIT_MS, takeCutLines, WRITE_WAIT_MS } from "./support/page";
import type { Watched } from "./support/page";

// The session these tests chat with.
const PROSE = "dev-prose";
// What John writes while the page is cut off (app/README.md, "The handover's run", row 2), and his own quick reply.
const QUEUED_TEXT = "And the cache size?";
const REPLY = "Noted, go on.";
// The lines under the composer (C11.7): of a message that waits in the outbox, and of a chat that is not listed.
const QUEUED = "Queued: sends when hera answers";
const OFFLINE_OPENS = "Offline: opens when hera answers";
// How often a message is sent while one of the session's is on its way.
const ROUNDS = 3;
// How long the session has to reply, and the reply to join the chat.
const REPLY_WAIT_MS = 60_000;
// How long a test looks for a request that must not have gone, and for a second send of a message that went once.
const NOTHING_SENT_MS = 2_000;
const QUIET_MS = 5_000;
// A test that waits for the fleet more than once: a pass, a pane and the page live again.
const LONG_TEST_MS = 240_000;
// The database of the client and the store and key of John's settings (src/core/store/settings.ts).
const DATABASE = "inbox";
const SETTINGS = "settings";

// The chat's screen, and what stands in it: the composer, Send, and the line under the composer.
function chat(page: Page): { screen: Locator; composer: Locator; send: Locator; line: Locator } {
  return { screen: page.getByTestId("chat"), composer: page.getByTestId("composer"), send: page.getByTestId("send"), line: page.getByTestId("chat-line") };
}

// The bodies of the messages that the context's pages posted so far, and what hera answered each, by its status.
function posted(seen: Watched): unknown[] {
  return seen.bodies("POST", "/messages");
}
function answered(seen: Watched): number[] {
  return seen.responses("POST", "/messages").map((answer) => answer.status);
}

// The newest agent message that the document lists now: what a message sent now names. The chat must list one.
async function newestShown(page: Page): Promise<string> {
  const newest = (await agentIds(page)).at(-1);
  if (newest === undefined) throw new Error("the chat lists no message of the agent's");
  return newest;
}

// The page is cut off from hera, and QUEUED_TEXT is sent in the chat on
// screen, which stays listed through the cut: the message waits in the
// outbox with the value of its tap, the line under the composer says so, the
// list shows no message of its id, and nothing was asked of hera. The
// outbox's one record, and the newest agent message that the document listed
// at the click.
async function queuedOffline(page: Page, seen: Watched): Promise<{ entry: unknown; id: string; shown: string }> {
  const { screen, composer, send, line } = chat(page);
  await goOffline(page);
  await expect(screen, "a personal chat stays listed while hera cannot be reached").toHaveAttribute("data-listed", "true");
  const shown = await newestShown(page);
  await composer.fill(QUEUED_TEXT);
  await send.click();
  await expect(line).toHaveText(QUEUED);
  await expect.poll(() => outbox(page), "the outbox keeps the message").toHaveLength(1);
  const [entry] = await outbox(page);
  expect(entry).toMatchObject({ kind: "message", text: QUEUED_TEXT, shown_message_id: shown });
  expect(await taps(page), "the one tap, and the newest agent message the document listed at it").toEqual([shown]);
  const id = String(member(entry, "id"));
  await expect(message(page, id), "a message that waits in the outbox has no place in the list").toHaveCount(0);
  await expect(composer).toHaveValue("");
  expect(posted(seen), "nothing is sent while hera cannot be reached").toEqual([]);
  return { entry, id, shown };
}

// hera took the message `id` once, with `shown` as what it names: one POST
// of the context's pages, answered 202, its body the message's as the
// outbox kept it.
async function sentOnce(seen: Watched, id: string, shown: string): Promise<void> {
  await expect.poll(() => answered(seen), { message: "hera took the message that waited", timeout: WRITE_WAIT_MS }).toEqual([202]);
  expect(posted(seen)).toEqual([expect.objectContaining({ message_id: id, text: QUEUED_TEXT, shown_message_id: shown })]);
}

// What a send of a message meets while the sends alone are kept cut off: what every call meets without a network.
function cutOff(route: Route): Promise<void> {
  return route.abort("internetdisconnected");
}

// From now on the sends of a message alone (POST of a chat's `/messages`) stay cut off for `page`, whatever becomes
// of goOffline's cut: a route of the page's own, which stands before its context's. So hera is in reach again for
// everything but the send, and the page learns what hera's chat took meanwhile while its message still waits: a
// send that got no answer keeps its entry, and ends its flush. The function that is given back ends it; the
// message then goes at the page's next flush, as after a sync (syncNow), by a request that is made anew.
async function keepSendsCutOff(page: Page): Promise<() => Promise<void>> {
  const sends = (url: URL): boolean => url.pathname.endsWith("/messages");
  const cut = (route: Route): Promise<void> => (route.request().method() === "POST" ? cutOff(route) : route.fallback());
  await page.route(sends, cut);
  return () => page.unroute(sends, cut);
}

// The lines that Chromium wrote for the requests a test cut are taken out of the guard: at least one there, and none in WebKit, which writes none.
function takeTheCut(guard: Guard, engine: string): void {
  const taken = takeCutLines(guard);
  if (engine === "chromium") expect(taken, "Chromium's lines for the requests that were cut").toBeGreaterThan(0);
  else expect(taken, "WebKit writes no line for a request that was cut").toBe(0);
}

// John's own quick replies set to `replies`, as Settings' editor will set
// them (a later plan's): the record `settings` of the store `settings` is
// written with them through the page's own IndexedDB, John's other settings
// kept, and the page is loaded again, paced, so that it reads the record.
async function giveReplies(page: Page, replies: readonly string[]): Promise<void> {
  await page.evaluate(async ({ database, settings, words }) => {
    const asked = <T>(request: IDBRequest<T>): Promise<T> => new Promise((found, failed) => {
      request.addEventListener("success", () => { found(request.result); });
      request.addEventListener("error", () => { failed(request.error ?? new Error("the database could not be read")); });
    });
    const db = await asked(indexedDB.open(database));
    try {
      const tx = db.transaction(settings, "readwrite"), store = tx.objectStore(settings);
      const done = new Promise<void>((committed, failed) => {
        tx.addEventListener("complete", () => { committed(); });
        tx.addEventListener("abort", () => { failed(tx.error ?? new Error("the settings could not be written")); });
      });
      const kept: unknown = await asked<unknown>(store.get(settings));
      store.put({ ...(typeof kept === "object" && kept !== null ? kept : {}), quick_replies: words }, settings);
      await done;
    } finally {
      db.close();
    }
  }, { database: DATABASE, settings: SETTINGS, words: [...replies] });
  await paced(page);
  await page.reload();
  await live(page);
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

// In the page: Send pressed at the very change of the document that lists more of the agent's messages than
// `count`, inside the observer's own callback, which runs once the drawing that brought the message is done and
// before anything else of the page does. The promise resolves then, with whether Send took no press: a Send
// that is disabled, or that is not there.
function pressAtTheDrawing(count: number): Promise<{ disabled: boolean }> {
  return new Promise((pressed) => {
    const watcher = new MutationObserver(() => {
      if (document.querySelectorAll('[data-testid="message"][data-from="agent"]').length <= count) return;
      watcher.disconnect();
      const send = document.querySelector('[data-testid="send"]');
      const takes = send instanceof HTMLButtonElement && !send.disabled;
      if (takes) send.click();
      pressed({ disabled: !takes });
    });
    watcher.observe(document.body, { subtree: true, childList: true });
  });
}

// Review Focus 1 of the chat plan. No test can hold a message in the page's
// memory and stop the drawing before a click (the plan's open decision 4):
// this is the invariant under a race, and the proof of the frame itself is
// the unit tests' (test/core/chat/drawn.test.ts, model.test.ts). The session
// says a question of each round's own, a pass pages it, and Send is pressed
// at another moment of its way to the list each time: at once, before the
// message can have come; at the very drawing that lists a new message of
// the agent's, where a record of the list that was written after the
// document would still name the one before; and once the round's question
// stands in the list.
test("whatWasSentIsWhatTheDomListedAtTheClick", async ({ fresh }, info) => {
  test.setTimeout(LONG_TEST_MS);
  const { page, seen } = await ownDevice(fresh, 0);
  await openChat(page, PROSE);
  const { composer, send } = chat(page);
  const text = (round: number): string => "Round " + String(round) + " of the race, " + info.project.name + ".";
  const question = (round: number): string => "What of round " + String(round) + ", " + info.project.name + "?";
  // hera took the round's message, the session's pane holds it, and the session's reply has joined the list: the
  // round's write is settled, and nothing of it is still on its way to the list when the next round begins. hera
  // pages no question of a session while a send of its own to that session waits for its reply.
  const settled = async (round: number, typed: readonly string[]): Promise<void> => {
    await expect.poll(() => answered(seen), { message: "hera took the message of round " + String(round), timeout: ROW_WAIT_MS })
      .toEqual(Array.from({ length: round }, () => 202));
    await typedOnce(PROSE, typed, "> " + text(round));
    const id = String(member(posted(seen)[round - 1], "message_id"));
    await expect.poll(() => agentsAfter(page, id), { message: "the session's reply to round " + String(round) + " joins", timeout: REPLY_WAIT_MS }).toBeGreaterThan(0);
  };

  // Round 1: the message is written and sent while the session speaks, and neither is waited for before the click.
  let typed = typedIn(PROSE);
  await Promise.all([
    laterSoon(PROSE, question(1)),
    (async (): Promise<void> => {
      await composer.fill(text(1));
      await send.click();
    })(),
  ]);
  await settled(1, typed);

  // Round 2: Send is pressed in the page, at the drawing that first lists another message of the agent's.
  typed = typedIn(PROSE);
  await composer.fill(text(2));
  const before = await agentIds(page);
  const [pressed] = await Promise.all([page.evaluate(pressAtTheDrawing, before.length), laterSoon(PROSE, question(2))]);
  expect(pressed, "Send took the press that was made at the drawing").toEqual({ disabled: false });
  await settled(2, typed);

  // Round 3: Send is pressed once the round's own question stands in the list.
  typed = typedIn(PROSE);
  await laterSoon(PROSE, question(3));
  await expect(page.locator('[data-testid="message"][data-from="agent"]').filter({ hasText: question(3) })).toBeVisible({ timeout: ROW_WAIT_MS });
  await composer.fill(text(3));
  await send.click();
  await settled(3, typed);

  // Each request names the newest agent message that the document listed at its own click.
  const tapped = await taps(page);
  expect(tapped).toHaveLength(ROUNDS);
  expect(posted(seen).map((body) => [member(body, "text"), member(body, "shown_message_id")])).toEqual(tapped.map((shown, at) => [text(at + 1), shown]));
  // The chat listed a message of the agent's at each click; the second names one that the list did not hold a
  // drawing before; and the third another than the first, the round's question standing in the list by then.
  expect(tapped.every((shown) => shown !== null)).toBe(true);
  expect(before, "the message named at the second click was drawn at that click").not.toContain(tapped[1]);
  expect(tapped[2]).not.toBe(tapped[0]);
});

// 7.7's point 4, for the outbox; app/README.md, "The handover's run", row 2's first half.
test("aMessageQueuedOfflineCarriesTheValueOfItsTap", async ({ fresh, guard, browserName }, info) => {
  test.setTimeout(LONG_TEST_MS);
  const { page, seen } = await ownDevice(fresh, 0);
  await openChat(page, PROSE);
  const typed = typedIn(PROSE);
  const { id, shown } = await queuedOffline(page, seen);

  // With the page still cut off, hera's chat takes a newer message: the session asks, and a pass pages it.
  later(PROSE, "Which cache do you mean, " + info.project.name + "?", { unposted: true });
  scan();
  // hera is in reach again for everything but the send, which alone is held back, cut off, until the document
  // lists the newer message: the send that hera takes is made only after it, so that the case cannot pass because
  // the flush came before the page had learned of that message, when a send that named whatever the chat listed
  // at its own moment would have named the tap's message too.
  const letThrough = await keepSendsCutOff(page);
  try {
    await goOnline(page);
    await expect.poll(() => newestShown(page), { message: "the newest agent message that the document lists, the send held back", timeout: ROW_WAIT_MS }).not.toBe(shown);
    expect(answered(seen), "no send of the message has an answer while the sends are cut off").toEqual([]);
  } finally {
    await letThrough();
  }
  // The page's next flush, at a sync: the message goes, and hera takes it once. Every send of it, those that were
  // cut and the one that hera took, names what the document listed at its tap, though the document listed a newer
  // message when the last of them was made.
  await syncNow(page);
  await expect.poll(() => answered(seen), { message: "hera took the message that waited", timeout: WRITE_WAIT_MS }).toEqual([202]);
  expect(await newestShown(page), "the document lists the newer message still").not.toBe(shown);
  const sends = posted(seen);
  expect(sends.length, "the sends of the message: those that were cut off, and the one that hera took").toBeGreaterThan(1);
  expect(sends, "every send names the newest agent message that the document listed at the tap")
    .toEqual(sends.map(() => expect.objectContaining({ message_id: id, text: QUEUED_TEXT, shown_message_id: shown })));
  await typedOnce(PROSE, typed, "> " + QUEUED_TEXT);
  await expect.poll(() => outbox(page), "the outbox once the message has gone").toEqual([]);
  await page.waitForTimeout(QUIET_MS);
  expect(answered(seen), "hera took one request for the message").toEqual([202]);
  expect(posted(seen), "and nothing was sent after it").toHaveLength(sends.length);
  takeTheCut(guard, browserName);
});

test("aQueuedMessageKeepsItsValueAcrossAReload", async ({ fresh, guard, browserName }) => {
  test.setTimeout(LONG_TEST_MS);
  const { page, seen } = await ownDevice(fresh, 0);
  await openChat(page, PROSE);
  const typed = typedIn(PROSE);
  const { entry, id, shown } = await queuedOffline(page, seen);

  // The page is loaded again, still cut off: its files load, since only the calls to hera are cut. The chat is
  // not listed, and says so under its composer; the outbox keeps the message as it was, with its tap's value.
  const { screen, line } = chat(page);
  await paced(page);
  await page.reload();
  await expect(screen).toBeVisible({ timeout: LIVE_WAIT_MS });
  await expect(line).toHaveText(OFFLINE_OPENS);
  await expect(screen, "a chat that hera has not answered for since the page loaded is not listed").not.toHaveAttribute("data-listed");
  expect(await outbox(page)).toEqual([entry]);
  expect(posted(seen), "nothing is sent while hera cannot be reached").toEqual([]);

  // hera answers again: the message goes as it was kept before the reload, and once.
  await goOnline(page);
  await sentOnce(seen, id, shown);
  await typedOnce(PROSE, typed, "> " + QUEUED_TEXT);
  await expect.poll(() => outbox(page), "the outbox once the message has gone").toEqual([]);
  await page.waitForTimeout(QUIET_MS);
  expect(posted(seen), "hera was sent one request for the message").toHaveLength(1);
  takeTheCut(guard, browserName);
});

// 7.7's point 6.
test("aChatNotListedTakesNoSend", async ({ fresh, guard, browserName }, info) => {
  test.setTimeout(LONG_TEST_MS);
  const { page, seen } = await ownDevice(fresh, 0);
  await openChat(page, PROSE);
  const typed = typedIn(PROSE);
  const { screen, composer, send, line } = chat(page);
  // Cut off, and loaded again: the chat is not listed.
  await goOffline(page);
  await paced(page);
  await page.reload();
  await expect(screen).toBeVisible({ timeout: LIVE_WAIT_MS });
  await expect(line).toHaveText(OFFLINE_OPENS);
  await expect(screen).not.toHaveAttribute("data-listed");

  // A text is written and Send pressed: nothing is asked of hera, the outbox keeps nothing, and the composer keeps the text.
  const text = "Not while the chat is unlisted, " + info.project.name + ".";
  await composer.fill(text);
  await send.click();
  await expect(line).toHaveText(OFFLINE_OPENS);
  await page.waitForTimeout(NOTHING_SENT_MS);
  expect(posted(seen), "a chat that is not listed sends nothing").toEqual([]);
  expect(await outbox(page), "and keeps nothing to send").toEqual([]);
  await expect(composer).toHaveValue(text);
  // The click was made on a document that listed no message, and nothing was sent with it.
  expect(await taps(page)).toEqual([null]);

  // hera answers again: the chat lists, and Send then sends the text, with what the document lists at that tap.
  await goOnline(page);
  await expect(screen).toHaveAttribute("data-listed", "true", { timeout: LIVE_WAIT_MS });
  await expect(composer).toHaveValue(text);
  await send.click();
  await expect.poll(() => answered(seen), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  const tapped = await taps(page);
  expect(tapped).toHaveLength(2);
  expect(tapped[1], "the chat lists a message of the agent's by then").not.toBeNull();
  expect(posted(seen)).toEqual([expect.objectContaining({ text, shown_message_id: tapped[1] })]);
  await typedOnce(PROSE, typed, "> " + text);
  takeTheCut(guard, browserName);
});

// 7.8: nothing new is coordinated for a chat; the lock of the outbox keeps one message from two sends.
test("twoTabsSendAQueuedMessageOnce", async ({ fresh, guard, browserName }) => {
  test.setTimeout(LONG_TEST_MS);
  const { page, seen } = await ownDevice(fresh, 0);
  const second = await fresh.newPage();
  await openStream(second);
  await openChat(page, PROSE);
  await openChat(second, PROSE);
  const typed = typedIn(PROSE);

  // Both tabs lose hera: the cut is the context's, and each page's open stream ends. In the first a message is sent, and waits.
  await goOffline(second);
  const { entry, id, shown } = await queuedOffline(page, seen);
  expect(await outbox(second), "the second tab's outbox is the first's").toEqual([entry]);

  // Both find hera again, together: one of them sends the message, under the id it was kept by.
  await Promise.all([goOnline(page), goOnline(second)]);
  await sentOnce(seen, id, shown);
  await typedOnce(PROSE, typed, "> " + QUEUED_TEXT);
  await expect.poll(() => outbox(page), "the outbox once the message has gone").toEqual([]);
  await page.waitForTimeout(QUIET_MS);
  expect(posted(seen), "hera was sent one request for the message").toHaveLength(1);
  takeTheCut(guard, browserName);
});

// The pre-flight ruling D22: one of John's own quick replies is a tap that sends, as a chip is.
test("aQuickReplyNamesWhatTheDomListedAtItsTap", async ({ fresh }) => {
  test.setTimeout(LONG_TEST_MS);
  const { page, seen } = await ownDevice(fresh, 0);
  await giveReplies(page, [REPLY]);
  await openChat(page, PROSE);
  const typed = typedIn(PROSE);
  const reply = page.locator('[data-testid="reply"][data-word="' + REPLY + '"]');
  await expect(page.getByTestId("reply"), "John's own replies, over the composer").toHaveText([REPLY]);
  const newest = await newestShown(page);
  await reply.click();
  await expect.poll(() => answered(seen), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  const tapped = await taps(page);
  expect(tapped, "the one tap, and the newest agent message the document listed at it").toEqual([newest]);
  expect(posted(seen)).toEqual([expect.objectContaining({ text: REPLY, shown_message_id: tapped[0] })]);
  await typedOnce(PROSE, typed, "> " + REPLY);
});
