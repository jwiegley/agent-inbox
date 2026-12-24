// The notifications a loaded page raises by itself, in a browser (J224;
// John, 2026-12-14: "I also want you to use browser notifications so that
// when that page is loaded and running in Firefox, I will receive
// notifications about new inbox entries when they appear";
// src/core/notifyHere.ts), against the fixture fleet. The switch in
// Settings, since J238 (2026-12-17) the choice `While an Inbox tab is open`
// of the one setting `Notifications` (src/core/settings/notify.ts), where a
// checkbox of its own stood: not chosen until he presses it, asked for from
// the press and kept for the browser; and then, with the switch on: the rows the page found raise
// nothing; a row that comes while he looks at the page raises nothing; one
// that comes while the page is shown and has no focus raises one
// notification, a personal item's with its row's words and a Positron
// item's with no word of it; a second tab that loads raises nothing again;
// a press on one opens its item; and it goes when its item is opened, and
// when the item is a row no more.
//
// What a browser's notifications are here is support/notifyHere.ts's to
// say: in Chromium and WebKit a spy that keeps what the page asked the
// browser to show, since neither headless engine keeps a notification; in
// Firefox the browser's own list. A press on a notification is the worker's
// to answer, and only Chromium hands a test its workers: the press is held
// there, and in the other engines the item is opened from its row.
//
// "Not looking" is held here two ways. A page that is shown and has no
// focus: a headless engine gives every page the focus, so the document is
// made to say it has none. And a page that is hidden: no headless engine
// hides a tab, so the page is told that it is hidden as every case of a
// hidden page here tells it (setVisibility of support/page.ts, which sets
// what `document.visibilityState` reads and dispatches `visibilitychange`).
// A hidden page's engine follows no stream (7.4); while the switch is on the
// page listens to the stream all the same, for its notifications alone
// (src/core/net/listen.ts), and its line reads hidden throughout.
//
// The file allows the worker: a notification is raised through the page's
// registration. What it types and leaves, in a project: eleven operations,
// `> Keep` seven times in dev-prose's pane and four times in dev-positron's,
// each the answer to a poll that a test declared; seven devices paired, each
// revoked with its profile; no declared question standing, and no
// subscription of web push, the last case having turned its own off.
//
// And, since the audit of 2026-12-16 (finding 3), what a page loaded anew
// does with what an earlier page raised: a notification of a session's
// words under the tag of a row that is a Positron one now goes, and one of
// the two fixed lines stands.
//
// And, since John's report of 2026-12-17, what a hidden page that listens
// says on its tab: its title and its tab's icon count the rows as they come
// and go, before the page is shown (the file's fifth case).
//
// And, since audit 51 of 2026-12-17 (finding 2; CC-206), that the same holds
// where his choice is `Always, by web push`: under it the page's own switch
// is off, so the hidden page listened to nothing and its tab said the number
// of its hiding. The browser's push is the stub's of push.spec.ts
// (support/push.ts), which subscribes at the fleet's fake push service (the
// file's last case).
//
// And, since John's J272 of 2026-12-23 (CC-249), that nothing of a session he
// has flagged raises one ("I won't get notifications about them"): a case of
// its own, before the one of web push.
import type { Page } from "@playwright/test";
import { expect, LIVE_WAIT_MS, paced, pairIn, test } from "./fixtures";
import { answered, declaredPoll, keepRecorded, openSettings, PROSE, takeSettingsReports, toTheStream } from "./support/appPage";
import { proseAsItBegan } from "./support/began";
import { chatRow, openChat } from "./support/chat";
import { readEnv } from "./support/env";
import { declare, scan, typedIn, typedOnce } from "./support/fleet";
import { openFleet, openSession } from "./support/fleetPage";
import { uniqueName } from "./support/gateway";
import { lookAway, notificationsOf, press } from "./support/notifyHere";
import { stubPush } from "./support/push";
import type { Notifications, RaisedCard } from "./support/notifyHere";
import { answerPath, dump, kept, LIST_SETTLE_MS, live, member, open, openStream, option, RECORDED_WAIT_MS, ROW_WAIT_MS, rowButton, rowOf, SECOND_WORD_MS, setVisibility, SETTLE_MS,
  waitedOut, watch, WRITE_WAIT_MS } from "./support/page";
import { untilControlled } from "./support/worker";

test.use({ pageWorker: "allow" });

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

// The setting's name, the words of its choices, the line of a refused permission, and the two fixed lines of a Positron item's notification.
const NAME = "Notifications", OFF = "Off", LABEL = "While an Inbox tab is open";
const BLOCKED = "Notifications are blocked for this site in the browser's settings";
// The line under the choice, chosen or not: what raises them and when, and what it costs while it is chosen.
const SAYS = "The page raises them itself while a tab of it is open and you are looking elsewhere. "
  + "That tab stays connected to hera in the background, and no notification leaves this device.";
const FIXED_TITLE = "Agent inbox", POSITRON_ITEM = "Positron item";
// A notification's tag (C7.1).
const TAG = /^[0-9a-f]{16}$/;
// What dev-positron's pane takes of the answer A to a poll declared with these options.
const KEEP_OR_NOT: readonly string[] = ["--option", "A|Keep", "--option", "B|Let go"];
const KEPT = "> Keep";
// How long a notification has to be raised, or taken away, once the page has what it follows from.
const CARD_WAIT_MS = 20_000;

// The setting's block, the choice of the page's own notifications and the choice of none, on Settings. The block says the view of the page's own
// model (`data-here`) and the choice that holds (`data-choice`).
const block = (page: Page) => page.getByTestId("notifications"), box = (page: Page) => page.getByTestId("notify-open"), none = (page: Page) => page.getByTestId("notify-off");

// The page of a device of the test's own, at the stream, live and under its worker, with the context's notifications.
async function paired(fresh: Parameters<typeof pairIn>[0], name: string): Promise<{ page: Page; notes: Notifications }> {
  const notes = await notificationsOf(fresh);
  const { page } = await pairIn(fresh, uniqueName(name));
  await openStream(page);
  await untilControlled(page);
  await live(page);
  return { page, notes };
}

// The switch pressed on, from Settings, and the page back at the stream.
async function turnedOn(page: Page): Promise<void> {
  await openSettings(page);
  await expect(block(page)).toHaveAttribute("data-here", "off", { timeout: LIVE_WAIT_MS });
  await box(page).click();
  await expect(block(page)).toHaveAttribute("data-here", "on");
  await expect(block(page)).toHaveAttribute("data-choice", "open");
  await toTheStream(page);
  await live(page);
}

// The notifications that stand, awaited until they are `count`. They are read each by its title and its body, so
// that a count that is never reached says which stood: a Positron item's is its two fixed lines and no word of it.
// (Until 2026-12-18 the number alone was read, and a run that found one too many said nothing of whose it was:
// the long order of that day, once, in webkit-desktop, one standing where none was to stand after both answers. On
// 2026-12-23 the words said it in chromium-desktop: dev-prose's chat, back with the session's next question; `gone`.)
async function standing(notes: Notifications, page: Page, count: number): Promise<RaisedCard[]> {
  await expect.poll(async () => (await notes.cards(page)).map((card) => card.title + " | " + card.body), { message: "the notifications that stand", timeout: CARD_WAIT_MS }).toHaveLength(count);
  return notes.cards(page);
}

// None of `cards` stands any more, awaited: each by its tag, whatever else stands. dev-prose asks its next question about 3 s after an answer
// to it, and while he looks away its chat, a row again, raises a notification of its own, as any row that comes: a slow run finds that one here.
async function gone(notes: Notifications, page: Page, cards: readonly RaisedCard[], message: string): Promise<void> {
  const tags = cards.map((card) => card.tag);
  await expect.poll(async () => (await notes.cards(page)).filter((card) => tags.includes(card.tag)).map((card) => card.title + " | " + card.body), { message, timeout: CARD_WAIT_MS }).toEqual([]);
}

test("theSwitchIsOffUntilHePressesItAsksFromThePressAndIsKeptForTheBrowser", async ({ fresh, guard, browserName }) => {
  const { page, notes } = await paired(fresh, "notify");
  // Which notifications the test reads: the browser's own in Firefox, the spy's in the two engines that keep none (support/notifyHere.ts).
  expect(notes.prompts() === null, "the notifications read are the browser's own").toBe(browserName === "firefox");
  await openSettings(page);
  // One setting, under its name, a group of radios of which `Off` is the one chosen; the page's own choice under its words, with the line that
  // says what it means; and nothing was asked of the browser.
  await expect(block(page)).toHaveAttribute("data-here", "off", { timeout: LIVE_WAIT_MS });
  await expect(block(page)).toHaveAttribute("data-choice", "off");
  await expect(block(page).getByRole("radiogroup", { name: NAME })).toBeVisible();
  await expect(block(page).getByRole("radio", { name: OFF })).toBeChecked();
  await expect(block(page).getByRole("radio", { name: LABEL })).not.toBeChecked();
  await expect(none(page)).toHaveText(OFF);
  await expect(box(page)).toHaveText(LABEL);
  await expect(box(page)).not.toBeChecked();
  await expect(page.getByTestId("notify-line")).toHaveCount(0);
  await expect(page.getByTestId("notify-open-says")).toHaveText(SAYS);
  // The two checkboxes that stood here are gone.
  await expect(page.getByTestId("notify-here-toggle")).toHaveCount(0);
  await expect(page.getByTestId("push-toggle")).toHaveCount(0);
  const before = notes.prompts();
  expect(member(await kept(page, "settings", "settings"), "notify_here") ?? false, "the setting before his press").toBe(false);
  // His press asks the permission, once, and the switch is on and kept: the one boolean of this browser's settings.
  await box(page).click();
  await expect(block(page)).toHaveAttribute("data-here", "on");
  await expect(block(page)).toHaveAttribute("data-choice", "open");
  await expect(box(page)).toBeChecked();
  await expect(none(page)).not.toBeChecked();
  if (before !== null) expect(notes.prompts(), "the prompts of his one press").toBe(before + 1);
  await expect.poll(async () => member(await kept(page, "settings", "settings"), "notify_here"), "the setting once he pressed").toBe(true);
  // A reload of the page reads it on.
  await paced(page);
  await page.reload();
  await expect(block(page)).toHaveAttribute("data-here", "on", { timeout: LIVE_WAIT_MS });
  await expect(box(page)).toBeChecked();
  // `Off` pressed, it is off, and kept off; nothing more was asked.
  await none(page).click();
  await expect(block(page)).toHaveAttribute("data-here", "off");
  await expect(block(page)).toHaveAttribute("data-choice", "off");
  await expect(box(page)).not.toBeChecked();
  await expect(none(page)).toBeChecked();
  await expect.poll(async () => member(await kept(page, "settings", "settings"), "notify_here"), "the setting once he turned it off").toBe(false);
  if (before !== null) expect(notes.prompts()).toBe(before + 1);
  let drawings = 2;
  // A browser that refuses the permission says so in the block, and a press there leaves it off (the spy's engines: a granted permission of a
  // browser's own is not a test's to take back).
  if (before !== null) {
    await notes.permit("denied");
    await paced(page);
    await page.reload();
    drawings += 1;
    await expect(block(page)).toHaveAttribute("data-here", "blocked", { timeout: LIVE_WAIT_MS });
    await expect(page.getByTestId("notify-line")).toHaveText(BLOCKED);
    // What the choice means stands all the same (J238: each choice and its line stay in sight).
    await expect(page.getByTestId("notify-open-says")).toHaveText(SAYS);
    await box(page).click();
    await expect(block(page)).toHaveAttribute("data-here", "blocked");
    await expect(block(page)).toHaveAttribute("data-choice", "off");
    await expect(box(page)).not.toBeChecked();
    await expect(none(page)).toBeChecked();
    expect(member(await kept(page, "settings", "settings"), "notify_here")).toBe(false);
  }
  expect(await notes.cards(page), "no notification was raised by any of it").toEqual([]);
  await takeSettingsReports(guard, browserName, drawings);
});

test("aRowThatComesWhileHeIsAwayRaisesOneNotificationWhichGoesWhenItsItemIsOpenedOrLeaves", async ({ fresh, guard, browserName }, info) => {
  test.setTimeout(420_000);
  const phone = info.project.name.endsWith("-phone");
  const seen = watch(fresh);
  const { page, notes } = await paired(fresh, "notify");
  expect(notes.prompts() === null, "the notifications read are the browser's own").toBe(browserName === "firefox");
  await turnedOn(page);
  // The rows the page found raised nothing.
  expect(await notes.cards(page), "the notifications once the list is drawn").toEqual([]);

  // He looks at the page: a row that comes raises nothing. It is answered, so that it stands for no later step.
  let typed = typedIn(PROSE);
  const looked = declaredPoll("Does a row that comes while he looks at the page stay quiet?");
  await expect(rowOf(page, looked)).toBeVisible({ timeout: ROW_WAIT_MS });
  await page.waitForTimeout(SECOND_WORD_MS);
  expect(await notes.cards(page), "the notifications while he looks at the page").toEqual([]);
  await answered(page, looked, typed);
  await toTheStream(page);
  await live(page);
  expect(await notes.cards(page), "his own answer raised nothing").toEqual([]);

  // He looks away: the page is shown and has no focus. A personal session's question comes: one notification, with its row's words, under
  // the item's own tag, whose data names the item's route and that the page raised it.
  await lookAway(page, true);
  typed = typedIn(PROSE);
  const ask = "Does a row that comes while he is away tell him?";
  const personal = declaredPoll(ask);
  const [card] = await standing(notes, page, 1);
  if (card === undefined) throw new Error("no notification stands");
  expect(card).toEqual({ title: PROSE, body: ask, tag: expect.stringMatching(TAG), data: { path: "/item/" + card.tag, by: "page" }, options: ["body", "data", "tag"] });
  await expect(rowOf(page, personal)).toBeVisible({ timeout: ROW_WAIT_MS });
  // hera says a question just declared a second time, seconds later: the row it is raises nothing more.
  await page.waitForTimeout(SECOND_WORD_MS);
  expect(await notes.cards(page), "the notifications once hera has said the question twice").toEqual([card]);

  // A Positron session's question comes: one more, of the two fixed lines, with no word of the question or of its session.
  const positronAsk = "Keep the fixture shard quiet in a notification?";
  const typedPositron = typedIn("dev-positron");
  const positron = "ask:" + declare("dev-positron", ["--ask", positronAsk, ...KEEP_OR_NOT]);
  scan();
  const both = await standing(notes, page, 2);
  const fixed = both.find((one) => one.tag !== card.tag);
  if (fixed === undefined) throw new Error("the second notification has the first one's tag");
  expect(fixed).toEqual({ title: FIXED_TITLE, body: POSITRON_ITEM, tag: expect.stringMatching(TAG), data: { path: "/item/" + fixed.tag, by: "page" }, options: ["body", "data", "tag"] });
  for (const word of ["dev-positron", positronAsk, "fixture", "shard", "Keep", "Let go"]) expect(JSON.stringify(fixed).includes(word), "the Positron notification holds: " + word).toBe(false);
  await expect(rowOf(page, positron)).toBeVisible({ timeout: ROW_WAIT_MS });
  await page.waitForTimeout(SECOND_WORD_MS);

  // A second tab of the browser loads the list: the rows it finds raise nothing again, and the two stand as they were.
  const second = await fresh.newPage();
  await openStream(second);
  await expect(rowOf(second, personal)).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(rowOf(second, positron)).toBeVisible({ timeout: ROW_WAIT_MS });
  expect(await notes.cards(page), "the notifications once a second tab has loaded").toEqual(both);
  await second.close();

  // The personal one is pressed (Chromium, where the worker is a test's to reach), or its item opened from its row: the page shows that
  // item, and its notification is gone. The other stands.
  const item = page.getByTestId("item");
  if (browserName === "chromium") {
    await press(fresh, page, card);
    await expect(page).toHaveURL(readEnv().origin + "/item/" + card.tag, { timeout: WRITE_WAIT_MS });
    await expect(item).toHaveAttribute("data-item", personal, { timeout: LIVE_WAIT_MS });
    await expect(item).toHaveAttribute("data-bar", "options");
  } else {
    await open(page, rowOf(page, personal));
  }
  await expect(item).toContainText(ask);
  expect(await standing(notes, page, 1), "the notifications once he has the personal item open").toEqual([fixed]);
  // It is answered, so that no declared question is left standing.
  await option(page, "A").click();
  await keepRecorded(page, typed, RECORDED_WAIT_MS);
  await toTheStream(page);
  await live(page);

  // The Positron item is a row no more: answered from its row where a pointer rests on one, with its item never opened; on a phone from its
  // screen. Its notification is gone.
  const row = rowOf(page, positron);
  await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
  if (phone) {
    await open(page, row);
    await option(page, "A").click();
  } else {
    await expect(rowButton(row, "answer:A")).toBeVisible({ timeout: ROW_WAIT_MS });
    await waitedOut(page, LIST_SETTLE_MS);
    await row.hover();
    await rowButton(row, "answer:A").click();
    await expect(row).toHaveCount(0, { timeout: WRITE_WAIT_MS });
  }
  await expect.poll(() => seen.responses("POST", answerPath(positron)).map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  await gone(notes, page, both, "the notifications of the two questions once the Positron item is a row no more");
  await typedOnce("dev-positron", typedPositron, KEPT);

  // Nothing of a notification is kept by the page: the switch alone.
  const dumped = await dump(page);
  expect([dumped.includes('"by":"page"'), dumped.includes(FIXED_TITLE)], "what the page keeps holds a notification's data, or its fixed title").toEqual([false, false]);
  expect(member(await kept(page, "settings", "settings"), "notify_here")).toBe(true);
  await lookAway(page, false);
  await takeSettingsReports(guard, browserName, 1);
});

// The design's 7.4 as amended for J224: a hidden page whose switch is on still learns of a row that comes. The page is told that it is
// hidden; its line says so, and stays so; a personal question and a Positron one are declared, and each raises its notification, the
// Positron one with no word of it. Shown again, the page syncs and draws both rows, raises nothing anew, and the two notifications stand
// until their items are opened. Both are answered, so that no declared question is left standing.
test("aHiddenPageIsToldOfTheRowsThatComeAndRaisesNothingAnewWhenItIsShownAgain", async ({ fresh, guard, browserName }) => {
  test.setTimeout(420_000);
  const seen = watch(fresh);
  const { page, notes } = await paired(fresh, "notify");
  await turnedOn(page);
  expect(await notes.cards(page), "the notifications once the list is drawn").toEqual([]);
  const line = page.getByTestId("freshness");

  // The page is hidden: its engine gives the stream up, and its line says hidden.
  await setVisibility(page, "hidden");
  await expect(line).toHaveAttribute("data-state", "hidden");
  const typed = typedIn(PROSE), typedPositron = typedIn("dev-positron");
  const ask = "Does a hidden tab tell him of a row that comes?";
  const personal = declaredPoll(ask);
  const [card] = await standing(notes, page, 1);
  if (card === undefined) throw new Error("no notification stands");
  expect(card).toEqual({ title: PROSE, body: ask, tag: expect.stringMatching(TAG), data: { path: "/item/" + card.tag, by: "page" }, options: ["body", "data", "tag"] });
  const positronAsk = "Keep the fixture shard quiet while the tab is hidden?";
  const positron = "ask:" + declare("dev-positron", ["--ask", positronAsk, ...KEEP_OR_NOT]);
  scan();
  const both = await standing(notes, page, 2);
  const fixed = both.find((one) => one.tag !== card.tag);
  if (fixed === undefined) throw new Error("the second notification has the first one's tag");
  expect(fixed).toEqual({ title: FIXED_TITLE, body: POSITRON_ITEM, tag: expect.stringMatching(TAG), data: { path: "/item/" + fixed.tag, by: "page" }, options: ["body", "data", "tag"] });
  for (const word of ["dev-positron", positronAsk, "fixture", "shard", "Keep", "Let go"]) expect(JSON.stringify(fixed).includes(word), "the Positron notification holds: " + word).toBe(false);
  // hera says each question a second time, seconds later: nothing more is raised, and the page is hidden still, its list as it was.
  await page.waitForTimeout(SECOND_WORD_MS);
  expect(await notes.cards(page), "the notifications once hera has said both twice").toEqual(both);
  await expect(line).toHaveAttribute("data-state", "hidden");
  await expect(page.locator('[data-testid="row"][data-item="' + personal + '"]'), "the hidden page draws no row of what it only listened to").toHaveCount(0);
  // Nothing the hidden page keeps holds a word of the Positron question, which no store may hold; nor is a notification kept.
  const hiddenDump = await dump(page);
  expect([hiddenDump.includes(positronAsk), hiddenDump.includes('"by":"page"')], "what the hidden page keeps holds the Positron ask, or a notification").toEqual([false, false]);
  const raised = notes.raises();

  // Shown again: the page syncs, draws both rows, and raises nothing for them; the two notifications stand.
  await setVisibility(page, "visible");
  await live(page);
  await expect(rowOf(page, personal)).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(rowOf(page, positron)).toBeVisible({ timeout: ROW_WAIT_MS });
  expect(await notes.cards(page), "the notifications once the page is shown again").toEqual(both);
  if (raised !== null) expect([raised, notes.raises()], "the notifications raised while hidden, and once it is shown").toEqual([2, 2]);

  // Each goes as its item is opened, and each item is answered.
  await open(page, rowOf(page, personal));
  expect(await standing(notes, page, 1)).toEqual([fixed]);
  await option(page, "A").click();
  await keepRecorded(page, typed, RECORDED_WAIT_MS);
  await toTheStream(page);
  await live(page);
  await open(page, rowOf(page, positron));
  expect(await standing(notes, page, 0)).toEqual([]);
  await option(page, "A").click();
  await expect.poll(() => seen.responses("POST", answerPath(positron)).map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  await typedOnce("dev-positron", typedPositron, KEPT);
  await takeSettingsReports(guard, browserName, 1);
});

// The audit of 2026-12-16, finding 3 (C1.6; src/core/notifyHere.ts, "Taken away"; `#takeStock`). A page's own notification of a personal
// item says its session's title and its question's line, and a page holds no memory of what the page before it raised, nor of the words:
// until that audit, a card raised with a session's words for an item that had turned Positron since, and was a row still, stood through a
// reload. First the page is loaded anew with what it raised itself: the personal row's card and the Positron row's two fixed lines both
// stand, since neither holds a word that may not be shown. The fleet has no session that turns Positron in a run, so the card of an
// earlier page that held the item as a personal one is the test's own: under the tag of the Positron row, in the place of the two fixed
// lines, a notification of words the test made up is raised through the page's own registration, with the page's mark. Then the page is
// loaded anew again: that card is gone, with no word of it left; the card of the personal row stands as it was; both rows are drawn; and
// neither load raised anything. Both questions are answered, so that no declared question is left standing.

// How long a page that is live and under its worker is given to have looked over what stands raised, where the test expects it to close nothing.
const STOCK_WAIT_MS = 3_000;
// The words of the card the test raises in an earlier page's name: its own, and no session's.
const EARLIER_TITLE = "a-title-from-before-the-turn", EARLIER_BODY = "A line asked before the turn, which no page may keep showing?";

// In the page: a notification raised through the page's own registration, as a page raises its own (browserHere of src/ports.ts).
async function raise(card: { title: string; body: string; tag: string; data: unknown }): Promise<void> {
  const registration = await navigator.serviceWorker.getRegistration();
  if (registration === undefined) throw new Error("the page has no registration to raise through");
  await registration.showNotification(card.title, { body: card.body, tag: card.tag, data: card.data });
}

test("aPageLoadedAnewTakesAwayWhatAnEarlierPageRaisedUnderAPositronRowsTag", async ({ fresh, guard, browserName }, info) => {
  test.setTimeout(420_000);
  const phone = info.project.name.endsWith("-phone");
  const seen = watch(fresh);
  const { page, notes } = await paired(fresh, "notify-load");
  await turnedOn(page);
  expect(await notes.cards(page), "the notifications once the list is drawn").toEqual([]);

  // He looks away. A personal question and a Positron one come: each raises its notification, the Positron one the two fixed lines.
  await lookAway(page, true);
  const typedPersonal = typedIn(PROSE);
  const ask = "Does a personal row keep its notification through a reload, " + info.project.name + "?";
  const personal = declaredPoll(ask);
  const [card] = await standing(notes, page, 1);
  if (card === undefined) throw new Error("no notification stands");
  expect(card).toMatchObject({ title: PROSE, body: ask, tag: expect.stringMatching(TAG) });
  const typedPositron = typedIn("dev-positron");
  const positron = "ask:" + declare("dev-positron", ["--ask", "Keep the fixture shard through a reload?", ...KEEP_OR_NOT]);
  scan();
  const both = await standing(notes, page, 2);
  const fixed = both.find((one) => one.tag !== card.tag);
  if (fixed === undefined) throw new Error("the second notification has the first one's tag");
  expect(fixed).toMatchObject({ title: FIXED_TITLE, body: POSITRON_ITEM, tag: expect.stringMatching(TAG), data: { path: "/item/" + fixed.tag, by: "page" } });
  await expect(rowOf(page, personal)).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(rowOf(page, positron)).toBeVisible({ timeout: ROW_WAIT_MS });

  // The page is loaded anew with what it raised itself: both stand, the Positron row's two fixed lines among them, and nothing is raised.
  const raisedFirst = notes.raises();
  await paced(page);
  await page.reload();
  await live(page);
  await expect(rowOf(page, personal)).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(rowOf(page, positron)).toBeVisible({ timeout: ROW_WAIT_MS });
  // The page has taken stock once hera is heard and its registration known: a moment is waited out, in which a closing would show.
  await page.waitForTimeout(STOCK_WAIT_MS);
  expect((await notes.cards(page)).map((one) => [one.title, one.body, one.tag]).sort(), "the notifications after a load of what the page raised itself")
    .toEqual([[card.title, card.body, card.tag], [FIXED_TITLE, POSITRON_ITEM, fixed.tag]].sort());
  expect(notes.raises(), "the notifications raised, by the first load").toBe(raisedFirst);

  // What a page before this one raised while it held that item as a personal one: a card of a session's words under the item's own
  // tag, with the page's mark. It takes the fixed card's place, as any notification of a tag takes the place of the one before it.
  const earlier = { title: EARLIER_TITLE, body: EARLIER_BODY, tag: fixed.tag, data: { path: "/item/" + fixed.tag, by: "page" } };
  await page.evaluate(raise, earlier);
  await expect.poll(async () => (await notes.cards(page)).find((one) => one.tag === fixed.tag)?.body, { message: "the earlier page's card stands under the Positron row's tag", timeout: CARD_WAIT_MS })
    .toBe(EARLIER_BODY);
  expect(await notes.cards(page), "the notifications before the load").toHaveLength(2);
  const raisedBefore = notes.raises();

  // The page is loaded anew. It finds the item a Positron row: the card under its tag says other than the two fixed lines, and
  // goes, and no word of it stands; the personal row's card is as it was; both rows are drawn; and the load raised nothing.
  await paced(page);
  await page.reload();
  await live(page);
  await expect(rowOf(page, personal)).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(rowOf(page, positron)).toBeVisible({ timeout: ROW_WAIT_MS });
  const left = await standing(notes, page, 1);
  expect(left.map((one) => [one.title, one.body, one.tag]), "the notifications after the load").toEqual([[card.title, card.body, card.tag]]);
  for (const word of [EARLIER_TITLE, EARLIER_BODY]) expect(JSON.stringify(await notes.cards(page)).includes(word), "a notification still holds: " + word).toBe(false);
  expect(notes.raises(), "the notifications raised, by the load").toBe(raisedBefore);
  expect(await block(page).count(), "Settings is not in front").toBe(0);

  // Both questions are answered, so that no declared question is left standing: the personal one on its screen, and the Positron
  // one from its row where a pointer rests on one, on a phone from its screen. Each notification goes with its row.
  await open(page, rowOf(page, personal));
  await option(page, "A").click();
  await keepRecorded(page, typedPersonal, RECORDED_WAIT_MS);
  await toTheStream(page);
  await live(page);
  const row = rowOf(page, positron);
  await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
  if (phone) {
    await open(page, row);
    await option(page, "A").click();
  } else {
    await expect(rowButton(row, "answer:A")).toBeVisible({ timeout: ROW_WAIT_MS });
    await waitedOut(page, LIST_SETTLE_MS);
    await row.hover();
    await rowButton(row, "answer:A").click();
    await expect(row).toHaveCount(0, { timeout: WRITE_WAIT_MS });
  }
  await expect.poll(() => seen.responses("POST", answerPath(positron)).map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  expect(await standing(notes, page, 0), "the notifications once both items are rows no more").toEqual([]);
  await typedOnce("dev-positron", typedPositron, KEPT);
  await takeSettingsReports(guard, browserName, 1);
});

// John's report of 2026-12-17: "I was in Firefox and there was no badge on the Inbox tab, but when I clicked the tab, it immediately
// showed one entry in the Inbox." His switch was on, so the tab listened in the background, and raised its notification; but the title
// and the tab's icon carried the number of rows the list held as the page was hidden, and a hidden page's list is given nothing. They
// now carry the number of rows the listener has made known (the session's `hiddenListed`; `listedCarried` of src/core/app/nav.ts).
//
// The Inbox here is the fleet's own, whose other rows come and go by the fleet's timing, and this file's pages stand under the worker,
// where WebKit hands a test's route none of a page's requests, so no case here can list its own rows alone (`ownList` of
// support/glancePage.ts). The number that is right is therefore read from a second tab of the same device, which is shown, follows the
// stream with its engine and draws its list: the hidden tab's title and the address of its icon are held to that tab's, which is the
// very drawing where the count is the same.
//
// - A poll is declared while the first tab is hidden: the second tab draws its row, and the hidden tab's title and icon come to read
//   what the second tab's read, with a count, while its line reads hidden and it draws no row of the poll.
// - Shown again, it draws the row. Every title the tab was given from the showing until then is kept: each is the title it had as it
//   was shown or the one it has once it is live. A page that took its list's own number at the showing fell to the number of its
//   hiding first, and rose again within the sync.
// - Hidden again, with the poll answered in the second tab: the hidden tab's title and icon follow the second tab's down.
// - Shown again, the row is gone, and the two tabs agree still.

// The tab's icon, by its link (index.html); the link's address while it names the page's own drawing, a PNG of a canvas; and the number
// a title carries, 0 where it carries none.
const TAB_ICON = 'head link[rel="icon"]';
const DRAWING = /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/;
const countIn = (title: string): number => Number(/^\((\d+)\) /.exec(title)?.[1] ?? "0");
// What a tab says on the browser's tab strip: its title and the address of its icon.
const saidBy = async (page: Page): Promise<[string, string | null]> => [await page.title(), await page.locator(TAB_ICON).getAttribute("href")];
// How long a hidden tab has to say what a shown one says: a frame of the stream, a drawing of the root, and the icon's, which the root
// asks for after the frame that follows its drawing, or 100 ms on where the browser draws no frame of a hidden page.
const TAB_WAIT_MS = 20_000;

// The tab `hidden` says what the shown tab `shown` says, awaited; what they both say then. Where they differ, the two titles are told,
// and whether it is the icons alone that differ.
async function agreed(hidden: Page, shown: Page, message: string): Promise<[string, string | null]> {
  await expect.poll(async () => {
    const [one, other] = [await saidBy(hidden), await saidBy(shown)];
    if (one[0] === other[0] && one[1] === other[1]) return "agreed";
    return "the tab's title: " + one[0] + "; the shown tab's: " + other[0] + (one[0] === other[0] ? "; their icons differ" : "");
  }, { message, timeout: TAB_WAIT_MS }).toBe("agreed");
  return saidBy(hidden);
}

// In the page: every title the document is given from now on is kept on `window`, under `name`, in order.
function keepTitles(name: string): void {
  const kept: string[] = [];
  Reflect.set(window, name, kept);
  const title = document.querySelector("title");
  if (title === null) throw new Error("the document has no title to watch");
  new MutationObserver(() => void kept.push(document.title)).observe(title, { childList: true, characterData: true, subtree: true });
}
const TITLES = "inboxE2eTitlesKept";

test("aHiddenPagesTitleAndIconCountTheRowsThatComeAndGoBeforeItIsShown", async ({ fresh, guard, browserName }) => {
  test.setTimeout(420_000);
  const { page } = await paired(fresh, "notify-count");
  await turnedOn(page);
  const line = page.getByTestId("freshness");
  const ask = "Does a hidden tab count a row that comes, " + test.info().project.name + " at " + String(Date.now()) + "?";

  // The page is hidden: its engine gives the stream up, and its line says hidden. A second tab of the device is opened, and shown.
  await setVisibility(page, "hidden");
  await expect(line).toHaveAttribute("data-state", "hidden");
  const second = await fresh.newPage();
  await openStream(second);
  await agreed(page, second, "the hidden tab says what the shown one says, before anything came");

  // A question comes. The shown tab draws its row; the hidden tab draws none, says hidden, and its title and its icon count the row.
  const typed = typedIn(PROSE);
  const poll = declaredPoll(ask);
  await expect(rowOf(second, poll)).toBeVisible({ timeout: ROW_WAIT_MS });
  const [risen, risenIcon] = await agreed(page, second, "the hidden tab's title and icon count the row that came, as the shown tab's do");
  expect(countIn(risen), "the count in the hidden tab's title, with the row that came: " + risen).toBeGreaterThan(0);
  expect(risenIcon, "the hidden tab's icon is the page's drawing of that count").toMatch(DRAWING);
  await expect(line).toHaveAttribute("data-state", "hidden");
  await expect(rowOf(page, poll), "the hidden page draws no row of what it only listened to").toHaveCount(0);

  // Shown again: the page syncs and draws the row. Every title it is given on the way is the one it was shown with or the one it has
  // once the row is drawn: it never falls to the number of its hiding between the two.
  await page.evaluate(keepTitles, TITLES);
  await setVisibility(page, "visible");
  await live(page);
  await expect(rowOf(page, poll)).toBeVisible({ timeout: ROW_WAIT_MS });
  const [shown] = await agreed(page, second, "shown again, the tab says what the other says");
  const given = await page.evaluate((name) => Reflect.get(window, name) as string[], TITLES);
  expect(given.filter((title) => title !== risen && title !== shown), "the titles given from the showing to the list, between " + risen + " and " + shown).toEqual([]);

  // Hidden again, and the question is answered in the other tab: the hidden tab's title and icon follow that tab's, whose row is gone.
  await setVisibility(page, "hidden");
  await expect(line).toHaveAttribute("data-state", "hidden");
  await open(second, rowOf(second, poll));
  await option(second, "A").click();
  await keepRecorded(second, typed, RECORDED_WAIT_MS);
  await toTheStream(second);
  await live(second);
  await expect(rowOf(second, poll)).toHaveCount(0, { timeout: WRITE_WAIT_MS });
  await agreed(page, second, "the hidden tab's title and icon count the row no longer, as the shown tab's do");
  await expect(line).toHaveAttribute("data-state", "hidden");

  // Shown again, the row is gone, and the two tabs say the same.
  await setVisibility(page, "visible");
  await live(page);
  await expect(rowOf(page, poll)).toHaveCount(0, { timeout: ROW_WAIT_MS });
  await agreed(page, second, "shown again with the row gone, the tab says what the other says");
  await second.close();
  await takeSettingsReports(guard, browserName, 1);
});

// Audit 51, finding 2 (CC-206). With `Always, by web push` chosen the page's own switch is off (J238's never-both), and the hidden
// page's listener stood on that switch: a question that came while the tab was in the background left its title and its icon at the
// number of its hiding, and a row appeared when he pressed the tab, which is his report of 2026-12-17 again. Under web push a hidden
// page listens too, for that count alone: the tab says what a shown tab says, and the page raises no notification of its own, the
// card being hera's to send. The line under the choice says that an open tab stays connected for it.
const ALWAYS_SAYS = "hera sends them through this browser's push service (Mozilla's for Firefox, Apple's for Safari, Google's for Chrome), "
  + "encrypted to this browser, even with no Inbox tab open. An Inbox tab that is open stays connected to hera in the background, to keep its count current.";

// John's J272 of 2026-12-23 (CC-249): "If any further notifications or messages come through for that one, they won't show up. I won't get
// notifications about them, and they won't show up in the inbox." He flags dev-prose on its chat's screen and looks away. What the session asks then
// comes to the page and is no row and no notification, while another session's question, asked after it, raises its one. The flag taken off, on
// another page of the browser, the question that came under it is a row, and is told as any that comes; the session's chat, a row again too, is
// told by neither page: the first had it as a row before the flag, and the other found it flagged as it was loaded. Both questions are answered,
// so that no declared question is left standing.
test("aFlaggedSessionRaisesNothingWhileAnotherDoesAndIsNewsAgainOnceItsFlagGoes", async ({ fresh, guard, browserName }) => {
  test.setTimeout(420_000);
  const { page, notes } = await paired(fresh, "flagged");
  await turnedOn(page);
  await proseAsItBegan(page);
  expect(await notes.cards(page), "the notifications once the list is drawn").toEqual([]);
  // The flag taken off by the toggle of the session's own screen, on a page of its own, which he looks at no more than at the first: with any page of
  // the Inbox looked at none is raised.
  const unflag = async (): Promise<void> => {
    const second = await fresh.newPage();
    try {
      await openFleet(second);
      await openSession(second, PROSE);
      const toggle = second.getByTestId("detail-flag");
      await expect(toggle).toHaveText("Unflag");
      await lookAway(second, true);
      await toggle.click();
      await expect(toggle).toHaveText("Flag", { timeout: WRITE_WAIT_MS });
    } finally {
      await second.close();
    }
  };
  let flagged = false;
  try {
    await openChat(page, PROSE);
    await waitedOut(page, SETTLE_MS);
    await page.getByTestId("chat-flag").click();
    flagged = true;
    await expect(page.getByTestId("strip-line")).toHaveText("Flagged \u00B7 " + PROSE);
    await expect(page.getByTestId("strip-undo"), "the hold is over").toHaveCount(0, { timeout: WRITE_WAIT_MS });
    await toTheStream(page);
    await live(page);
    await lookAway(page, true);

    const typed = typedIn(PROSE), typedPositron = typedIn("dev-positron");
    const ask = "Does a question of a flagged session stay quiet?", under = declaredPoll(ask);
    await expect.poll(async () => (await dump(page)).includes(ask), { message: "the page has what the session asked under the flag", timeout: ROW_WAIT_MS }).toBe(true);
    const positron = "ask:" + declare("dev-positron", ["--ask", "Is another session's question told meanwhile?", ...KEEP_OR_NOT]);
    scan();
    const [other] = await standing(notes, page, 1);
    if (other === undefined) throw new Error("no notification stands");
    expect([other.title, other.body], "the one that stands is the other session's").toEqual([FIXED_TITLE, POSITRON_ITEM]);
    await expect(rowOf(page, positron)).toBeVisible({ timeout: ROW_WAIT_MS });
    await page.waitForTimeout(SECOND_WORD_MS);
    expect(await notes.cards(page), "the notifications once hera has said both questions twice").toEqual([other]);
    await expect(rowOf(page, under)).toHaveCount(0);

    await unflag();
    flagged = false;
    const told = (await standing(notes, page, 2)).find((one) => one.tag !== other.tag);
    expect([told?.title, told?.body], "what came under the flag is told once the flag has gone").toEqual([PROSE, ask]);
    await expect(rowOf(page, under)).toBeVisible({ timeout: ROW_WAIT_MS });
    await expect(chatRow(page, PROSE)).toBeVisible();
    await page.waitForTimeout(2_000);
    // The spy lists the oldest first, where a second raise of the Positron card would move it to the end; Firefox lists by a number of its own
    // (support/notifyHere.ts, `cards`), so there the two are compared in the order of their titles.
    const titles = (await notes.cards(page)).map((card) => card.title);
    expect(browserName === "firefox" ? titles.sort() : titles, "and nothing more is").toEqual([FIXED_TITLE, PROSE]);

    // He is back, and answers both: neither notification stands.
    await lookAway(page, false);
    await answered(page, under, typed);
    await toTheStream(page);
    await live(page);
    await open(page, rowOf(page, positron));
    await option(page, "A").click();
    await typedOnce("dev-positron", typedPositron, KEPT);
    expect(await standing(notes, page, 0), "the notifications once both are answered").toEqual([]);
  } finally {
    if (flagged) await unflag();
  }
  await takeSettingsReports(guard, browserName, 1);
});


test("aHiddenPageUnderWebPushCountsTheRowThatComesAndRaisesNothingOfItsOwn", async ({ fresh, guard, browserName }) => {
  test.setTimeout(420_000);
  // The context's notifications first, then the stub of web push, whose word of the permission is the later one and reads granted.
  const notes = await notificationsOf(fresh);
  await stubPush(fresh);
  const { page } = await pairIn(fresh, uniqueName("notify-push-count"));
  await openStream(page);
  await untilControlled(page);
  await live(page);
  const line = page.getByTestId("freshness"), always = page.getByTestId("notify-always");
  const ask = "Does a hidden tab under web push count a row that comes, " + test.info().project.name + " at " + String(Date.now()) + "?";

  // He chooses `Always, by web push`: the browser subscribes, hera registers, and the page's own switch is off, as it was.
  await openSettings(page);
  await expect(block(page)).toHaveAttribute("data-push", "off", { timeout: LIVE_WAIT_MS });
  await expect(page.getByTestId("notify-always-says")).toHaveText(ALWAYS_SAYS);
  await expect(always).toBeEnabled();
  await always.click();
  await expect(block(page)).toHaveAttribute("data-push", "on", { timeout: WRITE_WAIT_MS });
  await expect(block(page)).toHaveAttribute("data-choice", "always");
  await expect(block(page)).toHaveAttribute("data-here", "off");
  await expect(always).toBeChecked();
  expect(member(await kept(page, "settings", "settings"), "notify_here") ?? false, "the page's own switch under web push").toBe(false);
  await toTheStream(page);
  await live(page);

  // The page is hidden: its engine gives the stream up, and its line says hidden. A second tab of the device is opened, and shown.
  await setVisibility(page, "hidden");
  await expect(line).toHaveAttribute("data-state", "hidden");
  const second = await fresh.newPage();
  await openStream(second);
  await agreed(page, second, "the hidden tab says what the shown one says, before anything came");

  // A question comes. The shown tab draws its row; the hidden tab draws none, says hidden, and its title and its icon count the row.
  const typed = typedIn(PROSE);
  const poll = declaredPoll(ask);
  await expect(rowOf(second, poll)).toBeVisible({ timeout: ROW_WAIT_MS });
  const [risen, risenIcon] = await agreed(page, second, "under web push the hidden tab's title and icon count the row that came, as the shown tab's do");
  expect(countIn(risen), "the count in the hidden tab's title, with the row that came: " + risen).toBeGreaterThan(0);
  expect(risenIcon, "the hidden tab's icon is the page's drawing of that count").toMatch(DRAWING);
  await expect(line).toHaveAttribute("data-state", "hidden");
  await expect(rowOf(page, poll), "the hidden page draws no row of what it only listened to").toHaveCount(0);
  // Neither tab raised a notification of the page's own for it, then or a while after: the card of that row is hera's.
  await waitedOut(second, SECOND_WORD_MS);
  expect(await notes.cards(page), "the notifications of the page's own that stand").toEqual([]);
  const raises = notes.raises();
  if (raises !== null) expect(raises, "the notifications the pages raised").toBe(0);
  expect(member(await kept(page, "settings", "settings"), "notify_here") ?? false, "the page's own switch, the row having come").toBe(false);

  // Shown again: the page syncs and draws the row, and says what the other tab says.
  await setVisibility(page, "visible");
  await live(page);
  await expect(rowOf(page, poll)).toBeVisible({ timeout: ROW_WAIT_MS });
  await agreed(page, second, "shown again, the tab says what the other says");

  // Hidden again, and the question is answered in the other tab: the hidden tab's title and icon follow that tab's, whose row is gone.
  await setVisibility(page, "hidden");
  await expect(line).toHaveAttribute("data-state", "hidden");
  await open(second, rowOf(second, poll));
  await option(second, "A").click();
  await keepRecorded(second, typed, RECORDED_WAIT_MS);
  await toTheStream(second);
  await live(second);
  await expect(rowOf(second, poll)).toHaveCount(0, { timeout: WRITE_WAIT_MS });
  await agreed(page, second, "under web push the hidden tab's title and icon count the row no longer, as the shown tab's do");
  await second.close();

  // Shown again, he chooses `Off`: the subscription is ended, and under `Off` a hidden page listens to nothing, as before.
  await setVisibility(page, "visible");
  await live(page);
  await openSettings(page);
  await expect(block(page)).toHaveAttribute("data-push", "on", { timeout: LIVE_WAIT_MS });
  await expect(none(page)).toBeEnabled();
  await none(page).click();
  await expect(block(page)).toHaveAttribute("data-push", "off", { timeout: WRITE_WAIT_MS });
  await expect(block(page)).toHaveAttribute("data-choice", "off");
  expect(await page.evaluate(async () => (await (await navigator.serviceWorker.ready).pushManager.getSubscription()) === null), "the browser's subscription, once he chose Off").toBe(true);
  expect(await notes.cards(page), "the notifications that stand at the end").toEqual([]);
  // Settings was drawn twice, for the choice and for its end.
  await takeSettingsReports(guard, browserName, 2);
});
