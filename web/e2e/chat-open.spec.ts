// The ways a chat comes to stand on screen besides its row, in a browser
// (J226 of 2026-12-16, John's word: "it should never start at the top of
// that history"; the audit of that day, finding 11: the opening by Back, by
// a link and by a card had no browser case of its own). Against the fixture
// fleet, in every project:
//
// - by its address, `/item/<tag>`, as a link opens it: loaded in the tab
//   that had the chat open and scrolled back, and in a second tab of the
//   device that never drew it;
// - by the browser's Back: from the stream that a card's press had put over
//   the chat, where the page stays loaded and draws the chat's screen anew,
//   and from the stream loaded in the chat's place, where the browser loads
//   the chat's entry anew;
// - by a card's path: what the page's service worker tells an open page when
//   a notification is pressed (`{ t: "open", path }`; src/sw/push.ts,
//   `onClick`), with the stream in front, and with another root in front.
//
// Each time the chat stands at its end, by the measures of
// `aLongChatOpenedFromItsRowStandsAtItsEnd` of chat-scroll.spec.ts, whose
// own checks they are, written out here again so that this file changes no
// line of that one: the list says so, its offset is within the rule's slack
// of the end of what it draws, the newest message's foot stands in the list
// over the pinned bottom, and the chat's first message is above the list.
// Before each opening John has scrolled the list back, so that a screen
// which only kept its place would not pass: a screen drawn anew opens at its
// end, whatever the one before it showed.
//
// Not held here, and no ruling of John's: a page that is hidden and shown
// again with the chat's screen still drawn keeps the list where it stood
// (web/README.md, "What did not change"). A browser that gave Back a page
// kept whole in its back-forward cache would do the same, since nothing is
// drawn anew there; none of the suite's engines does, and the case of Back
// says so by the `pageshow` it reads.
//
// The stage is dev-prose's chat, brought into the stream by a question of
// the session's that a pass pages, and made long before it is first read
// (longChat). The card's path is told to the page as the worker posts it:
// the file blocks the worker, as every file does that changes what hera
// answers, since WebKit hands the requests of a page under a worker to no
// route of a test; that a press on a card reaches the worker and the worker
// tells a window is notify-here.spec.ts's and push.spec.ts's to hold.
//
// What the file types and leaves, in a project: nothing typed into a pane;
// dev-prose says three things more, one for each case, each the fleet's own
// act (`later`); three devices paired; dev-prose's chat in the stream under
// a question of the session's, as chat-scroll.spec.ts leaves it.
import type { BrowserContext, Page, TestInfo } from "@playwright/test";
import { SLACK_PX } from "../src/core/chat/scroll";
import { expect, isPhone, LIVE_WAIT_MS, measured, paced, test } from "./fixtures";
import { openSettings, takeSettingsReports, toTheStream } from "./support/appPage";
import { BEFORE_FROM, box, chatRow, linkOfTheChat, listedChat, listTop, longChat, message, openChat, ownDevice, touchScroll, wheel } from "./support/chat";
import { readEnv } from "./support/env";
import { later, scan } from "./support/fleet";
import { ACT_WAIT_MS, live, ROW_WAIT_MS } from "./support/page";

const PROSE = "dev-prose";
// The chat is made long: thirty messages of the test's before hera's and eight after them.
const BEFORE = 30;
const AFTER = 8;
// How far one gesture of John's scrolls the list back, in CSS pixels.
const GESTURE_PX = 200;
// How often the list's offset is read, and at the most how many times, until two readings agree.
const REST_MS = 100;
const MOST_RESTS = 50;
// A case stages a fleet's act, a pairing and several loads.
const LONG_TEST_MS = 240_000;
// The name under which a page notes whether its last `pageshow` was of a page kept whole by the browser.
const KEPT_WHOLE = "inboxE2eKeptWhole";

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

interface Stage {
  page: Page;
  // The chat's id, and its own address, `/item/<tag>`.
  chatId: string;
  address: string;
  // Ends the route that makes the chat long, on the stage's page.
  restore: () => Promise<void>;
}

// dev-prose's chat on a device of the test's own that never drew it: in the
// stream under a question the session asks now, long from its first read
// on, opened from its row, and standing at its end.
async function opened(fresh: BrowserContext, info: TestInfo, how: string): Promise<Stage> {
  later(PROSE, "Where does this chat open " + how + ", " + info.project.name + "?", { unposted: true });
  scan();
  const { page } = await ownDevice(fresh, 0);
  await expect(chatRow(page, PROSE)).toBeVisible({ timeout: ROW_WAIT_MS });
  const chatId = (await chatRow(page, PROSE).getAttribute("data-item")) ?? "";
  const restore = await longChat(page, { before: BEFORE, after: AFTER });
  try {
    await openChat(page, PROSE);
    const address = linkOfTheChat(page);
    expect(address, "the chat's own address").toMatch(/^\/item\/[0-9a-f]{16}$/);
    await standsAtItsEnd(page, "opened from its row");
    return { page, chatId, address, restore };
  } catch (error) {
    await restore();
    throw error;
  }
}

// The list's offset once two readings of it, REST_MS apart, agree.
async function atRest(page: Page): Promise<number> {
  let last = await listTop(page);
  for (let turn = 0; turn < MOST_RESTS; turn += 1) {
    await page.waitForTimeout(REST_MS);
    const now = await listTop(page);
    if (now === last) return now;
    last = now;
  }
  throw new Error("the chat's list did not come to rest in " + String(MOST_RESTS * REST_MS) + " ms");
}

// John scrolls the list back, by the project's gesture: it stands away from its end, and says so.
async function scrolledBack(page: Page, info: TestInfo): Promise<void> {
  if (isPhone(info)) await touchScroll(page, -GESTURE_PX);
  else await wheel(page, -GESTURE_PX);
  await atRest(page);
  await expect(page.getByTestId("chat-list"), "the list stands away from its end, where John scrolled").not.toHaveAttribute("data-at-end");
}

// The list stands at its end, as John finds a chat that he opens (J226),
// by the measures of chat-scroll.spec.ts: the list says so; its offset is
// within the rule's slack of the end of what it draws; it scrolls, its top
// more than its own height above what shows; the newest message's foot
// stands in the list's box, and the end of what the list draws at the
// list's lower edge, over the pinned bottom. And the chat's first message,
// where a chat that John had never opened stood until that day, is above
// the list.
async function standsAtItsEnd(page: Page, what: string): Promise<void> {
  const list = page.getByTestId("chat-list");
  await expect(page.getByTestId("message"), what + ": the chat is long, the test's messages beside hera's").not.toHaveCount(0);
  expect(await page.getByTestId("message").count(), what + ": the messages listed").toBeGreaterThanOrEqual(BEFORE + AFTER + 1);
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
  const first = await box(message(page, "m-" + String(BEFORE_FROM)));
  expect(first.y + first.height, what + ": the chat's first message, above the list's top").toBeLessThan(frame.y);
}

// What the page's service worker tells an open page when a card is pressed (src/sw/push.ts, `onClick`): the card's path, as a
// message of the worker's, which the page hears on its worker container and checks by its own rule (routeToldByWorker).
async function cardPressed(page: Page, path: string): Promise<void> {
  await page.evaluate((told) => {
    navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { t: "open", path: told } }));
  }, path);
}

// The stream in front and no chat's screen drawn: the chat's screen is gone from the document, not hidden in it.
async function noChatDrawn(page: Page, what: string): Promise<void> {
  await expect(page.getByTestId("stream"), what + ": the stream is shown").toBeVisible({ timeout: ACT_WAIT_MS });
  await expect(page.getByTestId("chat"), what + ": no chat's screen is drawn").toHaveCount(0);
}

test("aChatOpenedByItsAddressStandsAtItsEnd", async ({ fresh }, info) => {
  test.setTimeout(LONG_TEST_MS);
  const stage = await opened(fresh, info, "by its link");
  const { page, chatId, address } = stage;
  try {
    // The tab that has the chat open, scrolled back, follows the chat's link: the page is loaded anew at the address.
    await scrolledBack(page, info);
    await paced(page);
    await page.goto(address);
    await expect(listedChat(page, chatId), "the chat, loaded by its address").toBeVisible({ timeout: LIVE_WAIT_MS });
    await standsAtItsEnd(page, "loaded by its address in the tab that had scrolled it back");
    expect(linkOfTheChat(page), "the page stands at the chat's address").toBe(address);

    // A second tab of the device, which never drew the chat, opens the link.
    const second = await fresh.newPage();
    second.setDefaultTimeout(ACT_WAIT_MS);
    const restoreSecond = await longChat(second, { before: BEFORE, after: AFTER });
    try {
      await paced(second);
      await second.goto(address);
      await expect(listedChat(second, chatId), "the chat, in a second tab at its address").toBeVisible({ timeout: LIVE_WAIT_MS });
      await standsAtItsEnd(second, "opened by its address in a tab that never drew it");
    } finally {
      await restoreSecond();
      await second.close();
    }
  } finally {
    await stage.restore();
  }
});

test("aChatComeBackToByTheBrowsersBackStandsAtItsEnd", async ({ fresh }, info) => {
  test.setTimeout(LONG_TEST_MS);
  // Each page notes whether it was shown as one the browser kept whole (its back-forward cache), which draws nothing anew.
  await fresh.addInitScript((name) => {
    window.addEventListener("pageshow", (event) => { Reflect.set(window, name, event.persisted); });
  }, KEPT_WHOLE);
  const stage = await opened(fresh, info, "by Back");
  const { page, chatId, address } = stage;
  try {
    // With the page loaded throughout: John has scrolled back; a card's press puts the stream in front, a new entry over the
    // chat's, and the chat's screen is gone; the browser's Back draws it anew.
    await scrolledBack(page, info);
    await cardPressed(page, "/stream");
    await noChatDrawn(page, "after the press on a card of the stream's");
    await page.goBack();
    await expect(listedChat(page, chatId), "the chat, come back to by Back").toBeVisible({ timeout: LIVE_WAIT_MS });
    expect(linkOfTheChat(page), "Back stands at the chat's address").toBe(address);
    await standsAtItsEnd(page, "come back to by Back, the page loaded throughout");

    // With a load between: scrolled back again, the stream is loaded in the chat's place, and Back loads the chat's entry.
    await scrolledBack(page, info);
    await paced(page);
    await page.goto("/stream");
    await live(page);
    await noChatDrawn(page, "the stream, loaded in the chat's place");
    await paced(page);
    await page.goBack();
    await expect(listedChat(page, chatId), "the chat, come back to by Back over a load").toBeVisible({ timeout: LIVE_WAIT_MS });
    expect(linkOfTheChat(page), "Back over a load stands at the chat's address").toBe(address);
    // The engine loaded the entry anew: a page it had kept whole would stand where it stood, which is no opening (the head of this file).
    const keptWhole: unknown = await page.evaluate((name) => Reflect.get(window, name) as unknown, KEPT_WHOLE);
    measured("Back over a load: the page was " + (keptWhole === true ? "kept whole by the browser" : "loaded anew"));
    expect(keptWhole, "the page that Back shows was loaded anew, not kept whole").toBe(false);
    await standsAtItsEnd(page, "come back to by Back over a load");
  } finally {
    await stage.restore();
  }
});

test("aChatOpenedByACardsPathStandsAtItsEnd", async ({ fresh, guard, browserName }, info) => {
  test.setTimeout(LONG_TEST_MS);
  const stage = await opened(fresh, info, "by a card");
  const { page, chatId, address } = stage;
  try {
    // John has scrolled the chat back and left it for the stream's root: no chat's screen is drawn. A press on the chat's card
    // tells the page the chat's path, and the page opens it.
    await scrolledBack(page, info);
    await toTheStream(page);
    await noChatDrawn(page, "at the stream's root");
    await cardPressed(page, address);
    await expect(listedChat(page, chatId), "the chat, opened by its card's path").toBeVisible({ timeout: LIVE_WAIT_MS });
    expect(linkOfTheChat(page), "the page stands at the card's path").toBe(address);
    await standsAtItsEnd(page, "opened by a card's path with the stream in front");

    // The same with another root in front, Settings: scrolled back again, left, and the card pressed there.
    await scrolledBack(page, info);
    await openSettings(page);
    await expect(page.getByTestId("chat"), "at Settings no chat's screen is drawn").toHaveCount(0);
    await cardPressed(page, address);
    await expect(listedChat(page, chatId), "the chat, opened by its card's path from Settings").toBeVisible({ timeout: LIVE_WAIT_MS });
    await standsAtItsEnd(page, "opened by a card's path with Settings in front");

    // A path that names no item of the page's opens nothing of a chat, and the chat that stands is left as it is.
    await cardPressed(page, address + "/more");
    await cardPressed(page, "/item/not-a-tag");
    await expect(listedChat(page, chatId)).toBeVisible();
    await standsAtItsEnd(page, "after two paths out of form");
    // Settings was drawn once: WebKit's own report of its one select is taken out of the guard (support/page.ts, takeSelectReports).
    await takeSettingsReports(guard, browserName, 1);
  } finally {
    await stage.restore();
  }
});
