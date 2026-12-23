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
// - one of John's own quick replies names what the document listed at its
//   tap, as a chip does;
// - and since J253 his own reply goes at once, asked nothing of a command:
//   one that reads as a command goes as one, and a command's confirmation
//   that hera asks of one all the same is given by the page at once and
//   never drawn; but a steward's control's confirmation is drawn, and nothing
//   goes until he gives it (the coordinator's ruling on the review of CC-227;
//   the design's SEC-1). Where he has left the chat before that question
//   comes, the strip says that the message did not go, and the reply is the
//   chat's draft (CC-236).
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
import { expect, LIVE_WAIT_MS, paced, takeLines, test } from "./fixtures";
import { syncNow } from "./support/appPage";
import { agentIds, agentsAfter, answered, atTheList, chatRow, giveReplies, openChat, ownDevice, posted, reopened, REPLY_WAIT_MS, rowLeft, taps } from "./support/chat";
import { objectOf } from "./support/digest";
import { readEnv } from "./support/env";
import { later, laterSoon, scan, typedIn, typedOnce } from "./support/fleet";
import { backToTheStream, goOffline, goOnline, member, openStream, outbox, ROW_START, ROW_WAIT_MS, takeTheCut, WRITE_WAIT_MS } from "./support/page";
import type { Watched } from "./support/page";

// The session these tests chat with.
const PROSE = "dev-prose";
// What John writes while the page is cut off (the native app's runbook (tag native-final), "The handover's run", row 2), and his own quick reply.
const QUEUED_TEXT = "And the cache size?";
const REPLY = "Noted, go on.";
// Quick replies of his own (J253): one that reads as a command, its first character `/`; one in a steward's grammar of
// controls (C8.6), which hera confirms by its effect (C11.6); and one that the page's rule reads as no command. hera's
// questions of the last two are staged, in her own form (dev-prose is no steward's session, and her rule is the page's).
const COMMAND_REPLY = "/status";
const CONTROL_REPLY = "pause";
const CONTROL_EFFECT = "pause dev-prose: it stops nudging and offering";
const ASKED_REPLY = "Status, please.";
// The window's own note of whether a chat's confirmation (ConfirmDialog.tsx) was drawn at any moment.
const CONFIRM_DRAWN = "__inboxConfirmDrawn";
// The browser's line for hera's question as the test stages it (the guard writes it itself for a Firefox, fixtures.ts): a route's 422
// carries Playwright's words for its status, where hera's own carries `Unprocessable Content`.
const STAGED_LINE = "Failed to load resource: the server responded with a status of 422 (Unprocessable Entity)";
// The line under the composer (C11.7) of a chat that is not listed.
const OFFLINE_OPENS = "Offline: opens when hera answers";
// How often a message is sent while one of the session's is on its way.
const ROUNDS = 3;
// How long a test looks for a request that must not have gone, and for a second send of a message that went once.
const NOTHING_SENT_MS = 2_000;
const QUIET_MS = 5_000;
// A test that waits for the fleet more than once: a pass, a pane and the page live again.
const LONG_TEST_MS = 240_000;

// The chat's screen, and what stands in it: the composer, Send, and the line under the composer.
function chat(page: Page): { screen: Locator; composer: Locator; send: Locator; line: Locator } {
  return { screen: page.getByTestId("chat"), composer: page.getByTestId("composer"), send: page.getByTestId("send"), line: page.getByTestId("chat-line") };
}

// The newest agent message that the document lists now: what a message sent now names. The chat must list one.
async function newestShown(page: Page): Promise<string> {
  const newest = (await agentIds(page)).at(-1);
  if (newest === undefined) throw new Error("the chat lists no message of the agent's");
  return newest;
}

// The page is cut off from hera, and QUEUED_TEXT is sent in the chat on
// screen, which was opened from its row and stays listed through the cut:
// the message waits in the outbox with the value of its tap, and nothing was
// asked of hera. The outbox's one record, and the newest agent message that
// the document listed at the click.
//
// Since J210 the outbox's keeping is a taking, as hera's 202 is: the pane
// has gone on from the chat, and the list is on screen at the end. The
// chat's row stands in it, since nothing parks a chat before hera has the
// message. The line under the composer, `Queued: sends when hera answers`,
// is no longer on screen after such a send (the model's is the unit tests':
// test/core/chat/modelSend.test.ts).
async function queuedOffline(page: Page, seen: Watched): Promise<{ entry: unknown; id: string; shown: string }> {
  const { screen, composer, send } = chat(page);
  await goOffline(page);
  await expect(screen, "a personal chat stays listed while hera cannot be reached").toHaveAttribute("data-listed", "true");
  const sentIn = (await screen.getAttribute("data-item")) ?? "";
  const shown = await newestShown(page);
  await composer.fill(QUEUED_TEXT);
  await send.click();
  await expect.poll(() => outbox(page), "the outbox keeps the message").toHaveLength(1);
  const [entry] = await outbox(page);
  expect(entry).toMatchObject({ kind: "message", text: QUEUED_TEXT, shown_message_id: shown });
  expect(await taps(page), "the one tap, and the newest agent message the document listed at it").toEqual([shown]);
  const id = String(member(entry, "id"));
  await expect(page.locator('[data-testid="chat"][data-item="' + sentIn + '"]'), "the pane went on from the chat once the outbox kept the message").toHaveCount(0);
  await atTheList(page);
  await expect(chatRow(page, PROSE), "the chat's row stands: nothing parks a chat before hera has the message").toBeVisible();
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
  const { screen, composer, send } = chat(page);
  const raced = (await screen.getAttribute("data-item")) ?? "";
  const text = (round: number): string => "Round " + String(round) + " of the race, " + info.project.name + ".";
  const question = (round: number): string => "What of round " + String(round) + ", " + info.project.name + "?";
  // hera took the round's message, the session's pane holds it, and the session's reply has joined the list: the
  // round's write is settled, and nothing of it is still on its way to the list when the next round begins. hera
  // pages no question of a session while a send of its own to that session waits for its reply.
  //
  // Since J210 each Send from this chat, which was opened from its row, parks it, and the pane goes on: the chat's
  // row leaves the list, the session's reply brings it back, and the chat is opened from its row again, where the
  // reply is read and the next round is written.
  const settled = async (round: number, typed: readonly string[]): Promise<void> => {
    await expect.poll(() => answered(seen), { message: "hera took the message of round " + String(round), timeout: ROW_WAIT_MS })
      .toEqual(Array.from({ length: round }, () => 202));
    await rowLeft(page, raced);
    await typedOnce(PROSE, typed, "> " + text(round));
    const id = String(member(posted(seen)[round - 1], "message_id"));
    await reopened(page, raced, REPLY_WAIT_MS);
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

// 7.7's point 4, for the outbox; the native app's runbook, "The handover's run", row 2's first half.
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
    // The pane went on at the outbox's keeping (J210): the chat, a row still, is opened again, to read what its document lists.
    await openChat(page, PROSE);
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

  // The pane went on at the outbox's keeping (J210): the chat, a row still, is opened again, cut off as the page is.
  const { screen, line } = chat(page);
  await chatRow(page, PROSE).getByTestId("row-open").click({ position: ROW_START });
  await expect(screen).toBeVisible();
  // The page is loaded again, still cut off: its files load, since only the calls to hera are cut. The chat is
  // not listed, and says so under its composer; the outbox keeps the message as it was, with its tap's value.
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

// From now on the window notes whether a chat's confirmation (ConfirmDialog.tsx, the test id `confirm`) is put into the
// document at any moment, however briefly it would stand: each node the document gains is looked at as it comes.
async function watchConfirm(page: Page): Promise<void> {
  await page.evaluate((name) => {
    Reflect.set(window, name, document.querySelector('[data-testid="confirm"]') !== null);
    new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node instanceof Element && (node.matches('[data-testid="confirm"]') || node.querySelector('[data-testid="confirm"]') !== null)) Reflect.set(window, name, true);
        }
      }
    }).observe(document.documentElement, { childList: true, subtree: true });
  }, CONFIRM_DRAWN);
}

// Whether a confirmation was drawn since `watchConfirm`.
async function confirmDrawn(page: Page): Promise<boolean> {
  return (await page.evaluate((name): unknown => Reflect.get(window, name), CONFIRM_DRAWN)) === true;
}

// hera's question `asked`, staged for the first send of a message alone (a POST of a chat's `/messages`), as a 422 in her
// own form (C0.6; C11.1's `confirm_control` with C11.6's effect, or `confirm_command`): that request reaches hera in no
// form, and every later one goes on to her as the page made it. Her question comes once `after` has, where it is given. The
// function that is given back ends the route.
async function askOnce(page: Page, asked: { code: string; reason: string; args: Record<string, string> }, after: Promise<void> = Promise.resolve()): Promise<() => Promise<void>> {
  const sends = (url: URL): boolean => url.pathname.endsWith("/messages");
  let staged = false;
  const ask = async (route: Route): Promise<void> => {
    if (route.request().method() !== "POST" || staged) return route.fallback();
    staged = true;
    await after;
    return route.fulfill({ status: 422, contentType: "application/json", body: JSON.stringify({ error: { ...asked, retry_after_s: null } }) });
  };
  await page.route(sends, ask);
  return () => page.unroute(sends, ask);
}

// J253 (John, 2026-12-21: "I want pressing the button to immediately send that text"): his own quick reply that reads as
// a command goes at once, and as one, `as_command` at its first send, which hera takes; no confirmation is drawn at any
// moment, and the session's pane holds the reply once.
test("aQuickReplyThatReadsAsACommandGoesAtOnceAsOne", async ({ fresh }) => {
  test.setTimeout(LONG_TEST_MS);
  const { page, seen } = await ownDevice(fresh, 0);
  await giveReplies(page, [COMMAND_REPLY]);
  await openChat(page, PROSE);
  const typed = typedIn(PROSE);
  const reply = page.locator('[data-testid="reply"][data-word="' + COMMAND_REPLY + '"]');
  await expect(reply, "his own reply, over the composer").toBeVisible();
  await watchConfirm(page);
  await reply.click();
  await expect.poll(() => answered(seen), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  expect(posted(seen)).toEqual([expect.objectContaining({ text: COMMAND_REPLY, as_command: true, confirm: null })]);
  await typedOnce(PROSE, typed, "> " + COMMAND_REPLY);
  expect(await confirmDrawn(page), "a confirmation, drawn at any moment").toBe(false);
  await expect(page.getByTestId("confirm")).toHaveCount(0);
});

// The coordinator's ruling on the review of CC-227 (the design's SEC-1): his list serves every chat, and a reply that is a
// steward's control there is asked of him by its effect, which his press never saw. hera's question of `pause`, staged for
// its first send alone, stands over the chat; nothing more is sent while it does; and once he confirms it, the same message
// goes again under its id, with its first tap's value and `confirm` naming the control, which hera takes, and the pane holds
// the reply once.
test("aStewardsControlInAQuickReplyIsAskedOfHimAndNothingGoesUntilHeConfirms", async ({ fresh, guard }) => {
  test.setTimeout(LONG_TEST_MS);
  const { page, seen } = await ownDevice(fresh, 0);
  await giveReplies(page, [CONTROL_REPLY]);
  await openChat(page, PROSE);
  const typed = typedIn(PROSE);
  const reply = page.locator('[data-testid="reply"][data-word="' + CONTROL_REPLY + '"]'), confirm = page.getByTestId("confirm");
  await expect(reply, "his own reply, over the composer").toBeVisible();
  const lift = await askOnce(page, { code: "confirm_control", reason: "Confirm: " + CONTROL_EFFECT + ".", args: { control: CONTROL_REPLY, effect: CONTROL_EFFECT } });
  try {
    await reply.click();
    await expect(confirm).toHaveAttribute("data-prompt", "control", { timeout: WRITE_WAIT_MS });
    await expect(page.getByTestId("confirm-question")).toHaveText("Confirm: " + CONTROL_EFFECT + ".");
    await page.waitForTimeout(NOTHING_SENT_MS);
    expect(answered(seen), "nothing more is sent while the question stands").toEqual([422]);
    expect(typedIn(PROSE), "nothing was typed into dev-prose's pane").toEqual(typed);
    await page.getByTestId("confirm-send").click();
    await expect.poll(() => answered(seen), { timeout: WRITE_WAIT_MS }).toEqual([422, 202]);
  } finally {
    await lift();
  }
  const [asked, confirmed] = posted(seen).map((body) => objectOf(body));
  expect(asked).toEqual(expect.objectContaining({ text: CONTROL_REPLY, as_command: false, confirm: null }));
  expect(confirmed, "the same message, confirmed by him, under its id and with its first tap's value").toEqual({ ...asked, confirm: CONTROL_REPLY });
  await typedOnce(PROSE, typed, "> " + CONTROL_REPLY);
  await expect(confirm).toHaveCount(0);
  // hera's staged question is the test's own doing.
  await expect.poll(() => guard.console, "the browser's line for the staged question").toContain(STAGED_LINE);
  expect(takeLines(guard, STAGED_LINE)).toBe(1);
});

// J253: where hera's rule reads a command in his own reply that the page's does not, her question is answered by the page at
// once: the same message goes again under its id, with its first tap's value and `as_command`, which hera takes; nothing is
// drawn at any moment, and the pane holds the reply once. Her question is staged for the first send alone.
test("aCommandHeraReadsInAQuickReplyIsConfirmedAtOnceAndNeverDrawn", async ({ fresh, guard }) => {
  test.setTimeout(LONG_TEST_MS);
  const { page, seen } = await ownDevice(fresh, 0);
  await giveReplies(page, [ASKED_REPLY]);
  await openChat(page, PROSE);
  const typed = typedIn(PROSE);
  const reply = page.locator('[data-testid="reply"][data-word="' + ASKED_REPLY + '"]');
  await expect(reply, "his own reply, over the composer").toBeVisible();
  await watchConfirm(page);
  const lift = await askOnce(page, { code: "confirm_command", reason: "Send as a command?", args: {} });
  try {
    await reply.click();
    await expect.poll(() => answered(seen), { timeout: WRITE_WAIT_MS }).toEqual([422, 202]);
  } finally {
    await lift();
  }
  const [asked, confirmed] = posted(seen).map((body) => objectOf(body));
  expect(asked).toEqual(expect.objectContaining({ text: ASKED_REPLY, as_command: false, confirm: null }));
  expect(confirmed, "the same message, as a command, under its id and with its first tap's value").toEqual({ ...asked, as_command: true });
  await typedOnce(PROSE, typed, "> " + ASKED_REPLY);
  expect(await confirmDrawn(page), "a confirmation, drawn at any moment").toBe(false);
  await expect(page.getByTestId("confirm")).toHaveCount(0);
  // hera's staged question is the test's own doing.
  await expect.poll(() => guard.console, "the browser's line for the staged question").toContain(STAGED_LINE);
  expect(takeLines(guard, STAGED_LINE)).toBe(1);
});

// CC-236. He taps a quick reply and leaves the chat before hera has answered. Her question of a steward's control, staged and
// held back until he has left, is asked of no one: the strip says that the message did not go, naming the chat, its Open
// opens the chat again, and his reply stands in the composer. Until CC-236 the reply went with the chat's model, without a
// word. Nothing was typed into the session's pane.
test("aQuickReplyRefusedOnceHeHasLeftItsChatIsSaidOnTheStripAndStandsInTheComposer", async ({ fresh, guard }) => {
  test.setTimeout(LONG_TEST_MS);
  const { page, seen } = await ownDevice(fresh, 0);
  await giveReplies(page, [CONTROL_REPLY]);
  await openChat(page, PROSE);
  const typed = typedIn(PROSE);
  const reply = page.locator('[data-testid="reply"][data-word="' + CONTROL_REPLY + '"]');
  await expect(reply, "his own reply, over the composer").toBeVisible();
  let hasLeft: () => void = () => undefined;
  const lift = await askOnce(page, { code: "confirm_control", reason: "Confirm: " + CONTROL_EFFECT + ".", args: { control: CONTROL_REPLY, effect: CONTROL_EFFECT } },
    new Promise<void>((resolve) => { hasLeft = resolve; }));
  try {
    await reply.click();
    await expect.poll(() => posted(seen).length, { timeout: WRITE_WAIT_MS }).toBe(1);
    await backToTheStream(page);
    hasLeft();
    await expect(page.getByTestId("strip-line")).toHaveText("Not sent \u00B7 message \u00B7 " + PROSE + " \u00B7 Confirm: " + CONTROL_EFFECT + ".", { timeout: WRITE_WAIT_MS });
    await expect(page.getByTestId("confirm"), "nothing is asked of a man who is not there").toHaveCount(0);
    const open = page.getByTestId("strip-open");
    await expect(open).toBeEnabled();
    await open.click();
    await expect(chat(page).composer).toHaveValue(CONTROL_REPLY);
    await expect(page.getByTestId("strip-line")).toHaveCount(0);
    expect(answered(seen), "nothing more was sent").toEqual([422]);
    expect(typedIn(PROSE), "nothing was typed into dev-prose's pane").toEqual(typed);
  } finally {
    hasLeft();
    await lift();
  }
  // hera's staged question is the test's own doing.
  await expect.poll(() => guard.console, "the browser's line for the staged question").toContain(STAGED_LINE);
  expect(takeLines(guard, STAGED_LINE)).toBe(1);
});
