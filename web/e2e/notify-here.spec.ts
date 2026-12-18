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
// registration. What it types and leaves, in a project: seven operations,
// `> Keep` four times in dev-prose's pane and three times in dev-positron's,
// each the answer to a poll that a test declared; four devices paired, each
// revoked with its profile; no declared question standing.
//
// And, since the audit of 2026-12-16 (finding 3), what a page loaded anew
// does with what an earlier page raised: a notification of a session's
// words under the tag of a row that is a Positron one now goes, and one of
// the two fixed lines stands (the file's last case).
import type { Page } from "@playwright/test";
import { expect, LIVE_WAIT_MS, paced, pairIn, test } from "./fixtures";
import { answered, declaredPoll, keepRecorded, openSettings, PROSE, takeSettingsReports, toTheStream } from "./support/appPage";
import { readEnv } from "./support/env";
import { declare, scan, typedIn, typedOnce } from "./support/fleet";
import { uniqueName } from "./support/gateway";
import { lookAway, notificationsOf, press } from "./support/notifyHere";
import type { Notifications, RaisedCard } from "./support/notifyHere";
import { answerPath, dump, kept, LIST_SETTLE_MS, live, member, open, openStream, option, RECORDED_WAIT_MS, ROW_WAIT_MS, rowButton, rowOf, SECOND_WORD_MS, setVisibility,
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

// The notifications that stand, awaited until they are `count`.
async function standing(notes: Notifications, page: Page, count: number): Promise<RaisedCard[]> {
  await expect.poll(async () => (await notes.cards(page)).length, { message: "the notifications that stand", timeout: CARD_WAIT_MS }).toBe(count);
  return notes.cards(page);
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
  expect(await standing(notes, page, 0), "the notifications once the Positron item is a row no more").toEqual([]);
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
