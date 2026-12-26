// The key map and the command palette across the screens (the design,
// section 8's key rows; S11; the look-and-feel addendum, section 7), against
// the fixture fleet, in both engines: `G` then a letter, from each screen that
// takes keys, and the letter that comes too late; `/`, which reaches the
// search of the list in front; `?`, whose sheet is the map's own help, and
// under which the page behind takes no key; a key of a text being composed,
// which is not read; the palette, which finds an action, a session by its id
// and an item by its id, and keeps no word typed into it; the palette's key
// inside a field, where a bare key is the field's text; a composer, whose
// keys with Control are the field's own and are kept from it by no listener
// of the page; Escape, which the History's list leaves to the browser and
// which goes back from the router review; Z on another screen than the one
// the write was made on; Cmd-1 to Cmd-3 where the page receives them; and a
// key held down, which acts once. In the phone projects, with no keyboard,
// the two sheets open from Settings' foot. And W7's Task 19, in the desktop
// projects: J moves the pass and the history's entry follows it, so that a
// reload shows the item the pass came to; and `G` then `F` and Cmd-3 return
// to the Fleet's list from a session's detail and from its pane, with one
// Back the way to that screen again. And its Task 39, the dashboard run's
// row 16: the chord that the key map gives the Fleet, pressed on another
// root, the stream and Settings, shows the Fleet, with one Back the way to
// that root again. And W7's Task 25, in the desktop
// projects: the key map's sheet names the pane's keys under `Pane`, opened
// over a pane wherever that pane was opened from, and the palette lists Back
// beside a pane and none on the stream's root; and the palette takes nothing
// that just arrived, by Return or by a click, until its settle time has
// passed.
//
// The palette takes nothing for SETTLE_MS after what it lists moved by an
// arrival, the fleet's first read after it opened among them: a test that
// takes an entry of a palette whose fleet may still be on its way waits for
// the sessions to be listed and lets that time pass first (`settledPalette`).
//
// A test that shows the History pairs a device of its own. hera gives a
// device ten pages of the history at once and one more every six seconds
// (gateway/agent_inbox/limits.py), a showing reads up to five of them while
// a day is long, as a whole run's is by the time it comes to this file, and
// every test's page is a new one, which reads them again: five such tests in
// a row on the worker's one device would spend one another's. The tests that
// never show the History use the worker's page.
//
// What the file types and leaves, in a project. Typed operations: one, in
// the desktop projects, the Reply that the send key sends once while it is
// held down, which is undone inside its hold, so that no pane is typed.
// One notice of dev-limited's is raised, marked read, undone and ended, and
// dev-menu's chat is opened, which types nothing. It leaves dev-menu's menu
// and dev-permission's dialog open, as it asked for them, no hold on
// dev-limited, no declared question standing, no device of its own active
// (the palette's settle test pairs one more, and reads the Fleet once on the
// worker's page for the sessions' ids),
// and the worker's profile under the hold of 5 s that its one test which
// undoes there sets.
import type { Locator, Page, TestInfo } from "@playwright/test";
import { G_PREFIX_MS, keyHelp } from "../src/core/app/keyMap";
import { expect, LIVE_WAIT_MS, test } from "./fixtures";
import { LIMITED, noNotice, noticeRow, openHealth, openHistory, openSettings, PROSE, raiseNotice, takeSettingsReports, toTheStream } from "./support/appPage";
import { openSessionChat, ownDevice } from "./support/chat";
import { readEnv } from "./support/env";
import { declareAtADialog, openForm } from "./support/fleet";
import { lastFleet, noteFleet, openFleet, openSession } from "./support/fleetPage";
import { asksAlone, ACT_WAIT_MS, HAND_MS, HOLD_S, itemWrites, letPass, member, onlyQuestions, open, openItem, openStream, question, ROW_START, ROW_WAIT_MS, rowButton, rowOf, SETTLE_MS, stopClock,
  takeSelectReports, waitedOut, watch, WRITE_WAIT_MS } from "./support/page";
import { holdBack } from "./support/parity";

// The sessions of the fleet whose questions the tests select, open and reply to, by their titles.
const MENU = "dev-menu";
const PERMISSION = "dev-permission";

// The client's own lines (C11; the design, section 8), each as it is composed.
const KEYS = "Keys";
const ANYWHERE = "Anywhere";
const OF_THE_STREAM = "Stream";
const OF_THE_FLEET = "Fleet";
const OF_THE_PANE = "Terminal view";
// The pane's group as the sheet draws it (W7's Task 25): each key's cap and what it does, in the map's order. The
// arrows are U+2193 and U+2191.
const PANE_ROWS: readonly (readonly [readonly string[], string])[] = [[["J"], "Next item"], [["\u2193"], "Next item"], [["K"], "Previous item"], [["\u2191"], "Previous item"],
  [["Return"], "Open"], [["O"], "Open"], [["C"], "Chat"], [["P"], "Terminal view"], [["I"], "Inspector"]];
const KEY_MAP = "Key map";
const INBOX = "Inbox";
const NEXT_ITEM = "Next item";
const MARKED_READ = "Marked read \u00B7 " + LIMITED;
const REPLIED = "Replied \u00B7 " + MENU;
// The page's title is the app's own (E16): the Inbox with its count, or `Positron item`, and no word of anything else.
// The count stands first since J224 (2026-12-14); until then the title read `Inbox (n)`.
const OWN_TITLE = /^(?:\(\d+\) )?(?:Inbox|Positron item)$/;

// The three lists, each by its route's name, which is its screen's test id and its path's one word.
type List = "stream" | "history" | "fleet";
// The letter after `G` and the list it goes to (section 8), in the order the brief walks them.
const AFTER_G: readonly (readonly [string, List])[] = [["r", "history"], ["f", "fleet"], ["i", "stream"]];
// Cmd and a digit, and the list it shows.
const COMMAND_DIGITS: readonly (readonly [string, List])[] = [["2", "history"], ["1", "stream"], ["3", "fleet"]];

// An item's path: `/item/` and its opaque tag (E16).
const ITEM_PATH = /^\/item\/[0-9a-f]{16}$/;
// The two sheets that stand over the app, each by the word its dialog carries.
const KEYS_SHEET = '[data-testid="sheet"][data-sheet="keys"]';
const PALETTE_SHEET = '[data-testid="sheet"][data-sheet="palette"]';
// The palette's entries for the Fleet, for the Inbox and for Back, by their ids: an action's is `action-` and its name.
const FLEET_ENTRY = "action-Fleet";
const INBOX_ENTRY = "action-Inbox";
const BACK_ENTRY = "action-Back";
// The palette's section of sessions, which the fleet's snapshot fills.
const SESSIONS_SECTION = '[data-testid="palette-section"][data-section="sessions"]';
// The word that finds the Fleet's action, and how much of a session's id finds the session.
const FLEET_WORD = "fleet";
const ID_PREFIX = 8;

// A device with no hold: nothing a test writes on it waits.
const NO_HOLD = 0;
// A test that pairs a device of its own, waits for the fleet's rows and walks the screens.
const KEYS_TEST_MS = 240_000;
// How long after `G` a letter comes too late (section 8): 2 s, which is past the time `G` waits for its letter (G_PREFIX_MS of core).
const LATE_LETTER_MS = 2_000;
// How long the test looks for a request that must not have gone.
const NOTHING_SENT_MS = 2_000;
// How many times a held key repeats before it is let go.
const HELD_REPEATS = 4;
// The Reply that the send key is asked to send.
const REPLY = "Keys, held and composed";
// What is typed into dev-menu's composer before its keys with Control are pressed, and those keys' letters: the
// line's start, the next line, and the rest of the line, as John's fields have them (the fix slice's M4).
const COMPOSED = "jk";
const FIELDS_OWN: readonly string[] = ["a", "n", "k"];
// The name, on a page's window, of the list of the keydowns it has heard (`recordKeydowns`).
const HEARD = "inboxE2eKeydowns";

function onAPhone(info: TestInfo): boolean {
  return info.project.name.endsWith("-phone");
}

// A hand's time before a key: a screen takes its keys once the frame that drew it is painted (support/page.ts, HAND_MS).
async function atHand(page: Page): Promise<void> {
  await page.waitForTimeout(HAND_MS);
}

// The page shows the list `list`: the root says so, the list's screen stands, and the path is the list's own.
async function shows(page: Page, list: List, when: string): Promise<void> {
  await expect(page.getByTestId("app"), when).toHaveAttribute("data-route", list);
  await expect(page.getByTestId(list), when).toBeVisible();
  await expect(page, when).toHaveURL((url) => url.pathname === "/" + list);
}

// The Fleet from whatever stands in front, by its entry of the navigation, once its first snapshot is drawn.
async function toTheFleet(page: Page): Promise<void> {
  await page.getByTestId("nav-fleet").click();
  await expect(page.getByTestId("fleet-header")).toContainText("hera ", { timeout: LIVE_WAIT_MS });
}

// The stream of `page`, live, with dev-menu's menu and dev-permission's dialog among its rows: two rows at the least,
// for a key to move a selection between. With `hold`, the page's writes are held for that many seconds.
async function twoQuestions(page: Page, hold?: number): Promise<void> {
  openForm(MENU);
  openForm(PERMISSION);
  await openStream(page, hold);
  await expect(question(page, MENU)).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(question(page, PERMISSION)).toBeVisible({ timeout: ROW_WAIT_MS });
}

// Where the stream's selection stands: the place of the selected row among the rows drawn, from 0, and -1 while none is selected.
function selectedAt(page: Page): Promise<number> {
  return page.getByTestId("row").evaluateAll((rows) => rows.findIndex((row) => row.getAttribute("data-selected") === "true"));
}

// A `keydown` made in the page and handed to what has the focus, as the browser hands the page one: for the presses
// that a test's keyboard cannot make, a key of a text being composed, and Cmd with a digit, which a tab's browser
// keeps. What the event itself says once every listener has heard it: whether it was kept from the browser, and
// whether its key is of a text being composed, as it was made.
function keydown(page: Page, made: { key: string; metaKey?: boolean; isComposing?: boolean }): Promise<{ prevented: boolean; composing: boolean }> {
  return page.evaluate((given) => {
    const event = new KeyboardEvent("keydown", { ...given, bubbles: true, cancelable: true });
    (document.activeElement ?? document.body).dispatchEvent(event);
    return { prevented: event.defaultPrevented, composing: event.isComposing };
  }, made);
}

interface Heard { key: string; control: boolean; meta: boolean; prevented: boolean }

// In the page: from now on each keydown that the window hears is kept, in order: its key, whether Control and
// whether Cmd was held, and whether any listener kept it from the browser, which is read a task later, once
// every listener has heard it.
function recordKeydowns(name: string): void {
  const heard: Heard[] = [];
  Reflect.set(window, name, heard);
  window.addEventListener("keydown", (event) => {
    setTimeout(() => { heard.push({ key: event.key, control: event.ctrlKey, meta: event.metaKey, prevented: event.defaultPrevented }); }, 0);
  }, true);
}

// The keydowns that the page has heard since they were recorded, but those of a modifier's own key.
async function heardBy(page: Page): Promise<Heard[]> {
  const kept: Heard[] = await page.evaluate((name): Heard[] => {
    const heard: unknown = Reflect.get(window, name);
    return Array.isArray(heard) ? heard : [];
  }, HEARD);
  return kept.filter((one) => one.key !== "Control" && one.key !== "Meta");
}

// The entry of the history in front, as the page reads it: its path, how many entries the history holds, and its state.
function entryOf(page: Page): Promise<{ path: string; entries: number; state: string }> {
  return page.evaluate(() => ({ path: location.pathname, entries: history.length, state: JSON.stringify(history.state) }));
}

// The key help as the sheet draws it: each group by its name under the map, with how many rows it holds.
function groupsDrawn(page: Page): Promise<(string | number | null)[][]> {
  return page.getByTestId("key-group").evaluateAll((groups) => groups.map((group) => [group.getAttribute("data-group"), group.querySelectorAll('[data-testid="key-row"]').length]));
}

// The rows of the group titled `title`, each as its keys' caps and what they do.
function rowsUnder(page: Page, title: string): Promise<[string[], string][]> {
  const group = page.getByTestId("key-group").filter({ has: page.getByTestId("key-group-title").getByText(title, { exact: true }) });
  return group.getByTestId("key-row").evaluateAll((rows) => rows.map((row): [string[], string] => [
    Array.from(row.querySelectorAll("kbd"), (cap) => cap.textContent ?? ""), row.querySelector('[data-testid="key-action"]')?.textContent ?? "",
  ]));
}

// What the page says of itself outside its screen: its path, with what follows it, its title, and the state of the entry in front.
function said(page: Page): Promise<{ path: string; query: string; fragment: string; title: string; state: unknown }> {
  return page.evaluate(() => {
    const state: unknown = history.state;
    return { path: location.pathname, query: location.search, fragment: location.hash, title: document.title, state };
  });
}

// While `word` stands in the palette's field it is in none of the three: the address, the title and the entry's state (P9).
async function keepsNoWord(page: Page, word: string): Promise<void> {
  const kept = await page.evaluate(() => ({ href: location.href, title: document.title, state: JSON.stringify(history.state) }));
  for (const [where, text] of Object.entries(kept)) expect(text.toLowerCase(), where + " while the palette's field holds " + word).not.toContain(word.toLowerCase());
}

// The entry of the palette that Return takes.
function highlighted(page: Page): Locator {
  return page.locator('[data-testid="palette-entry"][data-highlighted="true"]');
}

// The ids of the entries the palette lists, in the order drawn.
function entriesListed(page: Page): Promise<string[]> {
  return page.getByTestId("palette-entry").evaluateAll((all) => all.map((one) => one.getAttribute("data-entry") ?? ""));
}

// The open palette of `page`, with the fleet's sessions listed and the settle
// time of their arrival behind it (W7's Task 25): what is taken from here on
// is taken.
async function settledPalette(page: Page): Promise<void> {
  await expect(page.locator(SESSIONS_SECTION), "the fleet's sessions, listed").toBeVisible({ timeout: LIVE_WAIT_MS });
  await waitedOut(page, SETTLE_MS);
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

test("gThenALetterGoesToEachList", async ({ fresh, guard, browserName }, info) => {
  test.skip(onAPhone(info), "the desktop projects: a keyboard");
  test.setTimeout(KEYS_TEST_MS);
  openForm(MENU);
  const { page } = await ownDevice(fresh, NO_HOLD);
  // The screens the keys are pressed on, each reached from whatever stands in front.
  const origins: readonly (readonly [string, () => Promise<unknown>])[] = [
    ["the stream", () => toTheStream(page)],
    ["an item", async () => {
      await toTheStream(page);
      await open(page, question(page, MENU));
    }],
    ["the Fleet", () => toTheFleet(page)],
    ["Health", () => openHealth(page)],
    ["Settings", () => openSettings(page)],
  ];

  // `G` waits for its letter no longer than G_PREFIX_MS: past it F is the stream's own key, which is none, and nothing is pushed.
  expect(G_PREFIX_MS, "the time `G` waits for its letter").toBeLessThan(LATE_LETTER_MS);
  await atHand(page);
  const entries = await page.evaluate(() => history.length);
  await page.keyboard.press("g");
  await page.waitForTimeout(LATE_LETTER_MS);
  await page.keyboard.press("f");
  await shows(page, "stream", "G, a wait past its time, then F");
  expect(await page.evaluate(() => history.length), "the entries of the history after a letter that came too late").toBe(entries);

  // From each screen, `G` then R is the History, `G` then F the Fleet and `G` then I the stream.
  for (const [origin, reach] of origins) {
    for (const [letter, list] of AFTER_G) {
      await reach();
      await atHand(page);
      await page.keyboard.type("g" + letter);
      await shows(page, list, "G then " + letter.toUpperCase() + " on " + origin);
    }
  }
  // The first of those, from the stream, pushed the entry that the late letter did not.
  expect(await page.evaluate(() => history.length), "the entries of the history after the lists were gone to").toBeGreaterThan(entries);
  // Settings was drawn once for each letter.
  await takeSettingsReports(guard, browserName, AFTER_G.length);
});

test("slashReachesTheSearchOfTheListInFront", async ({ fresh }, info) => {
  test.skip(onAPhone(info), "the desktop projects: a keyboard");
  test.setTimeout(KEYS_TEST_MS);
  openForm(MENU);
  const { page } = await ownDevice(fresh, NO_HOLD);
  const ofTheHistory = page.getByTestId("history-search"), ofTheFleet = page.getByTestId("fleet-search");

  // On the stream: the History, with the focus in its search, which the key itself wrote nothing into.
  await atHand(page);
  await page.keyboard.press("/");
  await shows(page, "history", "/ on the stream");
  await expect(ofTheHistory).toBeFocused();
  await expect(ofTheHistory).toHaveValue("");

  // On an item: the same.
  await toTheStream(page);
  await open(page, question(page, MENU));
  await atHand(page);
  await page.keyboard.press("/");
  await shows(page, "history", "/ on an item");
  await expect(ofTheHistory).toBeFocused();
  await expect(ofTheHistory).toHaveValue("");

  // On the Fleet the focus goes to the Fleet's own search, and the Fleet stays.
  await toTheFleet(page);
  await atHand(page);
  await page.keyboard.press("/");
  await expect(ofTheFleet).toBeFocused();
  await expect(ofTheFleet).toHaveValue("");
  await shows(page, "fleet", "/ on the Fleet");

  // Typed into a field, `/` is a character.
  await page.keyboard.press("/");
  await expect(ofTheFleet).toHaveValue("/");
  await expect(ofTheFleet).toBeFocused();
  await shows(page, "fleet", "/ in the Fleet's search");
});

test("aQuestionMarkShowsTheHelpTheMapGenerates", async ({ page }, info) => {
  test.skip(onAPhone(info), "the desktop projects: a keyboard");
  await twoQuestions(page);
  const sheet = page.locator(KEYS_SHEET);
  await atHand(page);
  await page.keyboard.press("j");
  await expect.poll(() => selectedAt(page), "J selects the first row").toBe(0);

  // `?`: the sheet titled Keys, whose groups and rows are the map's own help.
  await page.keyboard.press("?");
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("heading", { level: 2 })).toHaveText(KEYS);
  await expect(page.getByTestId("key-map")).toBeVisible();
  expect(await groupsDrawn(page), "each group of the map's help, with as many rows").toEqual(keyHelp().map((group) => [group.group, group.rows.length]));
  const anywhere = await rowsUnder(page, ANYWHERE);
  expect(anywhere).toContainEqual([["?"], KEY_MAP]);
  expect(anywhere).toContainEqual([["G", "I"], INBOX]);
  expect(await rowsUnder(page, OF_THE_STREAM)).toContainEqual([["J"], NEXT_ITEM]);

  // With the sheet open J moves no selection, and Escape closes the sheet; then J moves on from where it stood.
  await page.keyboard.press("j");
  await expect(sheet).toBeVisible();
  expect(await selectedAt(page), "the selection under the open sheet").toBe(0);
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await page.keyboard.press("j");
  await expect.poll(() => selectedAt(page), "J, the sheet closed, goes on from the first row").toBe(1);
});

test("aKeyPressedWhileComposingIsNotRead", async ({ page, profile }, info) => {
  test.skip(onAPhone(info), "the desktop projects: a keyboard");
  const seen = watch(profile.context);
  await twoQuestions(page);
  const sheet = page.getByTestId("sheet"), field = page.getByTestId("sheet-text");
  await atHand(page);
  await page.keyboard.press("j");
  await expect.poll(() => selectedAt(page), "J selects the first row").toBe(0);

  // J as a key of a text being composed: the page does not read it, and the selection stands. The same event with
  // no composition is read as J.
  expect(await keydown(page, { key: "j", isComposing: true })).toEqual({ prevented: false, composing: true });
  expect(await selectedAt(page), "the selection after a composed J").toBe(0);
  expect(await keydown(page, { key: "j" })).toEqual({ prevented: true, composing: false });
  await expect.poll(() => selectedAt(page), "J with no composition goes on from the first row").toBe(1);

  // The send key and Escape are the composition's too (the pre-flight ruling on this task): under a Reply that holds
  // text, neither is read, nothing is sent and the sheet stands with its text.
  await openItem(page, MENU);
  await atHand(page);
  await page.keyboard.press("r");
  await expect(sheet).toHaveAttribute("data-sheet", "reply");
  await expect(field).toBeFocused();
  // The sheet opens on the item's draft, where an earlier test left one.
  await field.fill(REPLY);
  expect(await keydown(page, { key: "Enter", metaKey: true, isComposing: true })).toEqual({ prevented: false, composing: true });
  expect(await keydown(page, { key: "Escape", isComposing: true })).toEqual({ prevented: false, composing: true });
  await page.waitForTimeout(NOTHING_SENT_MS);
  await expect(sheet).toHaveAttribute("data-sheet", "reply");
  await expect(field).toHaveValue(REPLY);
  expect(itemWrites(seen), "nothing was written to any item").toEqual([]);
  // Escape with no composition, made the same way, is read: the sheet closes, with no draft left behind it.
  await field.fill("");
  expect(await keydown(page, { key: "Escape" })).toEqual({ prevented: true, composing: false });
  await expect(sheet).toHaveCount(0);
  expect(itemWrites(seen), "nothing was written to any item").toEqual([]);
});

test("thePaletteFindsAnActionASessionAndAnItemById", async ({ page }, info) => {
  test.skip(onAPhone(info), "the desktop projects: a keyboard");
  openForm(MENU);
  noteFleet(page);
  await openStream(page);
  const menu = question(page, MENU);
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  const item = (await menu.getAttribute("data-item")) ?? "";
  const sheet = page.locator(PALETTE_SHEET), field = page.getByTestId("palette-field");

  // Cmd-K: the palette, with the focus in its field. The first entry is the one Return takes, and the down arrow moves that by one.
  await atHand(page);
  await page.keyboard.press("Meta+k");
  await expect(sheet).toBeVisible();
  await expect(field).toBeFocused();
  const [first = "", second = ""] = await page.getByTestId("palette-entry").evaluateAll((all) => all.map((one) => one.getAttribute("data-entry") ?? ""));
  expect([first, second], "the palette lists two entries at the least").not.toContain("");
  await expect(highlighted(page)).toHaveAttribute("data-entry", first);
  await page.keyboard.press("ArrowDown");
  await expect(highlighted(page)).toHaveAttribute("data-entry", second);
  // On the stream's root Back goes nowhere, and the palette lists none (W7's Task 25).
  expect(await entriesListed(page), "the entries listed on the stream's root").not.toContain(BACK_ENTRY);
  // The palette asked the fleet for its snapshot as it opened, the page's first: nothing is taken until what it brought has stood for its settle time.
  await settledPalette(page);

  // An action by its name: the Fleet. The word is in the field alone; the page then stands at the Fleet's own path,
  // under an entry that holds nothing.
  await page.keyboard.type(FLEET_WORD);
  await expect(highlighted(page)).toHaveAttribute("data-entry", FLEET_ENTRY);
  await keepsNoWord(page, FLEET_WORD);
  await page.keyboard.press("Enter");
  await expect(sheet).toHaveCount(0);
  await shows(page, "fleet", "the Fleet's action taken");
  expect(await said(page)).toEqual({ path: "/fleet", query: "", fragment: "", title: expect.stringMatching(OWN_TITLE), state: { v: 1 } });

  // A session by the first characters of its id, as hera's snapshot serves it. Outside a field Ctrl-K opens the
  // palette as Cmd-K does. The page then shows that session's detail, whose entry holds the session's id and the
  // client's word for the screen, and nothing else.
  await expect(page.getByTestId("fleet-header")).toContainText("hera ", { timeout: LIVE_WAIT_MS });
  const sessions = (await lastFleet(page)).sessions, session = sessions.find((one) => one.title === PROSE)?.id ?? "";
  const prefix = session.slice(0, ID_PREFIX);
  expect(sessions.filter((one) => one.id.includes(prefix)).map((one) => one.id), "the sessions whose id holds " + prefix).toEqual([session]);
  await atHand(page);
  await page.keyboard.press("Control+k");
  await expect(field).toBeFocused();
  await page.keyboard.type(prefix);
  await expect(highlighted(page)).toHaveAttribute("data-entry", "session-" + session);
  await keepsNoWord(page, prefix);
  await page.keyboard.press("Enter");
  await expect(sheet).toHaveCount(0);
  await expect(page.getByTestId("session-detail")).toHaveAttribute("data-session", session);
  expect(await said(page)).toEqual({ path: "/fleet", query: "", fragment: "", title: expect.stringMatching(OWN_TITLE), state: { v: 1, session_id: session, view: "session" } });

  // An item by its id: its screen, at its tag's path, under an entry that holds the item's id and nothing else.
  await atHand(page);
  await page.keyboard.press("Meta+k");
  await expect(field).toBeFocused();
  await page.keyboard.type(item);
  await expect(highlighted(page)).toHaveAttribute("data-entry", "item-" + item);
  await keepsNoWord(page, item);
  await page.keyboard.press("Enter");
  await expect(sheet).toHaveCount(0);
  await expect(page.getByTestId("item")).toHaveAttribute("data-item", item);
  expect(await said(page)).toEqual({ path: expect.stringMatching(/^\/item\/[0-9a-f]{16}$/), query: "", fragment: "", title: expect.stringMatching(OWN_TITLE), state: { v: 1, item_id: item } });
});

// An arrow pressed at once after the palette opened moves its highlight: the palette tells the page's listener of itself in the
// commit that draws it and puts the focus in its field. Told after the paint, the listener knew of no palette for a frame, and the
// first arrow moved nothing (read on eight openings in a row here: lost on seven of them). Each opening: Cmd-K, the field focused,
// the down arrow with nothing waited for between, and the second entry is the highlighted one.
test("anArrowPressedAsThePaletteOpensMovesItsHighlight", async ({ page }, info) => {
  test.skip(onAPhone(info), "the desktop projects: a keyboard");
  openForm(MENU);
  noteFleet(page);
  await openStream(page);
  await expect(question(page, MENU)).toBeVisible({ timeout: ROW_WAIT_MS });
  const sheet = page.locator(PALETTE_SHEET), field = page.getByTestId("palette-field");
  const stood: (string | null)[] = [];
  for (let opening = 0; opening < 8; opening += 1) {
    await atHand(page);
    await page.keyboard.press("Meta+k");
    await expect(field).toBeFocused();
    await page.keyboard.press("ArrowDown");
    // Two frames, in which a move is drawn; what it lists is read in the same look.
    stood.push(await page.evaluate(() => new Promise<string | null>((done) => requestAnimationFrame(() => requestAnimationFrame(() => {
      const entries = [...document.querySelectorAll('[data-testid="palette-entry"]')];
      const at = entries.findIndex((one) => one.getAttribute("data-highlighted") === "true");
      done(at < 0 ? null : String(at));
    })))));
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
  }
  expect(stood, "where the highlight stands after the one arrow, opening by opening").toEqual(Array.from({ length: 8 }, () => "1"));
});

test("commandKWorksInsideAFieldAndABareKeyDoesNot", async ({ fresh }, info) => {
  test.skip(onAPhone(info), "the desktop projects: a keyboard");
  test.setTimeout(KEYS_TEST_MS);
  const { page } = await ownDevice(fresh, NO_HOLD);
  await openHistory(page);
  const search = page.getByTestId("history-search"), palette = page.locator(PALETTE_SHEET);

  // In the History's search a bare key is the field's text, and selects no row. The field is given the focus a hand's
  // time after the History was gone to: until its screen is painted the focus is owed to the root's heading, which takes it then.
  await atHand(page);
  await search.focus();
  await expect(search).toBeFocused();
  await page.keyboard.press("j");
  await expect(search).toHaveValue("j");
  await expect(page.locator('[data-testid="history-row"][data-selected="true"]')).toHaveCount(0);
  // Ctrl-K there is the field's own key, which deletes to the end of the line: the page opens nothing for it.
  await page.keyboard.press("Control+k");
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("j");
  await expect(palette).toHaveCount(0);
  // Cmd-K opens the palette from inside the field, whose text stands as it was typed.
  await page.keyboard.press("Meta+k");
  await expect(palette).toBeVisible();
  await expect(page.getByTestId("palette-field")).toBeFocused();
  await expect(search).toHaveValue("j");
  await page.keyboard.press("Escape");
  await expect(palette).toHaveCount(0);
});

test("aComposerKeepsItsKeysWithControl", async ({ fresh }, info) => {
  test.skip(onAPhone(info), "the desktop projects: a keyboard");
  test.setTimeout(KEYS_TEST_MS);
  const declared = await declareAtADialog();
  const { page } = await ownDevice(fresh, NO_HOLD);
  await asksAlone(page, MENU, declared);
  // dev-menu's chat, opened from its question's menu, which types nothing: its composer, with two letters in it.
  await expect(question(page, MENU)).toBeVisible({ timeout: ROW_WAIT_MS });
  await openSessionChat(page, MENU);
  const composer = page.getByTestId("composer"), palette = page.locator(PALETTE_SHEET);
  await atHand(page);
  await composer.focus();
  await expect(composer).toBeFocused();
  await page.keyboard.type(COMPOSED);
  await expect(composer).toHaveValue(COMPOSED);

  // Ctrl-A, Ctrl-N and Ctrl-K there are the field's own keys: no listener of the page keeps one from the browser,
  // which does with each what its field does, and the page opens nothing for Ctrl-K.
  const listed = page.locator('[data-testid="chat"][data-listed="true"]'), stood = await entryOf(page);
  await page.evaluate(recordKeydowns, HEARD);
  for (const letter of FIELDS_OWN) await page.keyboard.press("Control+" + letter);
  await expect.poll(() => heardBy(page), "the keydowns of the three keys, as the browser was left them")
    .toEqual(FIELDS_OWN.map((key) => ({ key, control: true, meta: false, prevented: false })));
  await expect(composer).toBeFocused();
  await expect(palette).toHaveCount(0);
  await expect(listed, "the chat stands as it stood").toBeVisible();
  expect(await entryOf(page), "the entry in front after the three keys").toEqual(stood);

  // Cmd-K from the same field is the page's: the palette opens, and that keydown is kept from the browser, which
  // the same record reads.
  await page.keyboard.press("Meta+k");
  await expect(palette).toBeVisible();
  await expect.poll(async () => (await heardBy(page)).at(-1), "the keydown of Cmd-K").toEqual({ key: "k", control: false, meta: true, prevented: true });
  await page.keyboard.press("Escape");
  await expect(palette).toHaveCount(0);
  // The composer is left empty: its draft is the device's own, and goes with the test's profile.
  await composer.fill("");
});

test("escapeIsTheBrowsersOnTheHistorysListAndGoesBackFromTheReview", async ({ fresh }, info) => {
  test.skip(onAPhone(info), "the desktop projects: a keyboard");
  test.setTimeout(KEYS_TEST_MS);
  const { page } = await ownDevice(fresh, NO_HOLD);

  // The History's list, the focus outside its search: Escape is not the History's. The page keeps the key from
  // no one, and the entry in front is the entry it was, at the same path, of as many entries, with the same state.
  await openHistory(page);
  await atHand(page);
  await expect(page.getByTestId("history-search")).not.toBeFocused();
  const before = await entryOf(page);
  await page.evaluate(recordKeydowns, HEARD);
  await page.keyboard.press("Escape");
  await expect.poll(() => heardBy(page), "the keydown of Escape on the History's list").toEqual([{ key: "Escape", control: false, meta: false, prevented: false }]);
  await page.waitForTimeout(HAND_MS);
  expect(await entryOf(page), "the entry in front after Escape on the History's list").toEqual(before);
  await shows(page, "history", "Escape on the History's list");

  // The router review, pushed over Health by Health's own button: Escape goes back, and Health stands again.
  await openHealth(page);
  await page.getByTestId("review-open").click();
  await expect(page.getByTestId("review")).toBeVisible();
  await atHand(page);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("review")).toHaveCount(0);
  await expect(page.getByTestId("health")).toBeVisible();
  await expect(page).toHaveURL((url) => url.pathname === "/health");
});

test("zUndoesOnEveryScreen", async ({ fresh }, info) => {
  test.skip(onAPhone(info), "the desktop projects: a keyboard");
  test.setTimeout(KEYS_TEST_MS);
  const reason = "e2e keys " + info.project.name + " " + String(Date.now());
  raiseNotice(reason);
  try {
    const { page, seen } = await ownDevice(fresh, HOLD_S);
    const notice = noticeRow(page, reason);
    await expect(notice).toBeVisible({ timeout: ROW_WAIT_MS });
    const id = (await notice.getAttribute("data-item")) ?? "", marks = "/v1/items/" + id + "/read";

    // The notice is marked read on the stream, by its row's own button under a pointer that hovers: it leaves, and hera holds the mark.
    await notice.hover();
    await rowButton(notice, "read").click();
    await expect(page.getByTestId("strip-line")).toHaveText(MARKED_READ);
    await expect(rowOf(page, id)).toHaveCount(0);
    await expect.poll(() => seen.responses("POST", marks).map((answer) => answer.status), { message: "hera took the mark", timeout: WRITE_WAIT_MS }).toEqual([202]);
    const hold = String(member(seen.responses("POST", marks)[0]?.json, "hold_id"));

    // `G` then R, and Z on the History, within the hold: hera cancels it.
    await page.keyboard.type("gr");
    await shows(page, "history", "G then R after the mark");
    await atHand(page);
    await page.keyboard.press("z");
    await expect.poll(() => seen.responses("DELETE", "/v1/holds/" + hold), { message: "Z on the History undoes the mark", timeout: WRITE_WAIT_MS })
      .toEqual([{ status: 200, json: expect.objectContaining({ state: "cancelled", target: id }) }]);

    // The notice is back in the stream.
    await page.keyboard.type("gi");
    await shows(page, "stream", "G then I after the undo");
    await expect(rowOf(page, id)).toBeVisible();
  } finally {
    noNotice();
  }
});

test("commandOneToThreeActWhereThePageReceivesThem", async ({ fresh }, info) => {
  test.skip(onAPhone(info), "the desktop projects: a keyboard");
  test.setTimeout(KEYS_TEST_MS);
  const { page } = await ownDevice(fresh, NO_HOLD);
  // A tab's browser keeps the real press for its own tabs: the event is made in the page, as an installed window hands it one.
  for (const [digit, list] of COMMAND_DIGITS) {
    await atHand(page);
    expect(await keydown(page, { key: digit, metaKey: true }), "Cmd-" + digit + " is kept from the browser").toEqual({ prevented: true, composing: false });
    await shows(page, list, "Cmd-" + digit);
  }
});

// W7's Task 19 (the plan's decision 7; John's J56): the history's entry
// follows the pass. J moves the pass on from the item a row opened: the
// entry in front takes the path and the id of the item now shown, and no
// entry is written. The row of the item the pass left behind is then
// another path's, a new entry, from which Back is the item the pass had come
// to; and a reload shows that item, with the list one Back away as before.
// It writes nothing: J leaves its item unread. Since J104 the pass goes on to the row under the one shown, in the
// list's order, and after the last to the first that is left; the list is held to its questions, so that the row
// it comes to is an item's and no chat's, whose screen is its own.
test("theEntryFollowsThePassAndAReloadShowsTheItemItCameTo", async ({ page, guard, browserName }, info) => {
  test.skip(onAPhone(info), "the desktop projects: a keyboard");
  await twoQuestions(page);
  await onlyQuestions(page);
  const item = page.getByTestId("item");
  const first = await open(page, question(page, MENU));
  const opened = await entryOf(page);
  expect(opened.path).toMatch(ITEM_PATH);
  expect(JSON.parse(opened.state), "the entry a row's open wrote").toEqual({ v: 1, item_id: first });

  // J: the pass shows another item, and the entry in front is that item's, in the same place of the history.
  await atHand(page);
  await page.keyboard.press("j");
  await expect(item, "J moves the pass on").not.toHaveAttribute("data-item", first);
  const second = (await item.getAttribute("data-item")) ?? "";
  expect(second, "the pass has another item to show").not.toBe("");
  await expect(async () => {
    const followed = await entryOf(page);
    expect(followed.path, "the path after J").toMatch(ITEM_PATH);
    expect([followed.path === opened.path, JSON.parse(followed.state), followed.entries]).toEqual([false, { v: 1, item_id: second }, opened.entries]);
  }, "the entry follows the pass, and J writes no entry").toPass({ timeout: WRITE_WAIT_MS });
  const followed = await entryOf(page);
  await expect(item, "the pass is the same one: the item stays as the entry follows").toHaveAttribute("data-item", second);

  // The row of the item the pass left behind: a new entry, and Back from it is the item the pass had come to.
  await rowOf(page, first).getByTestId("row-open").click({ position: ROW_START });
  await expect(item).toHaveAttribute("data-item", first);
  expect(await entryOf(page), "the row of the item behind the pass").toEqual({ path: opened.path, entries: opened.entries + 1, state: opened.state });
  await page.goBack();
  await expect(item, "Back from the row's entry").toHaveAttribute("data-item", second);
  expect([(await entryOf(page)).path, (await entryOf(page)).state]).toEqual([followed.path, followed.state]);

  // A reload shows the item the pass had come to, and the way back from it is the list still.
  await page.reload();
  await expect(item, "the item a reload shows").toHaveAttribute("data-item", second, { timeout: LIVE_WAIT_MS });
  expect([(await entryOf(page)).path, (await entryOf(page)).state]).toEqual([followed.path, followed.state]);
  await atHand(page);
  await page.keyboard.press("Escape");
  await shows(page, "stream", "Escape on the item a reload showed");
  await takeSelectReports(guard, browserName, 1);
});

// W7's Task 19 (W4's and W5's parked item): `G` then `F` and Cmd-3 did
// nothing while a detail or a pane stood on `/fleet`. Each goes to the
// Fleet's own list now, as the Fleet's entry of the navigation does
// (fleet-detail.spec.ts's case of this name): a new entry at the Fleet's
// path whose state holds nothing, from which one Back is the screen the
// keys were pressed on. The pane is left by its own way back, so that no
// read of it runs on. It types nothing and writes nothing.
test("theFleetsEntryReturnsToTheListFromADetailAndAPane", async ({ page }, info) => {
  test.skip(onAPhone(info), "the desktop projects: a keyboard");
  await openFleet(page);
  const detail = page.getByTestId("session-detail"), pane = page.getByTestId("pane");
  const id = await openSession(page, MENU);

  // The keys pressed while `screen` stands: the list alone, in a new entry; and one Back is that screen again.
  const returns = async (screen: Locator, what: string, press: () => Promise<unknown>, keys: string): Promise<void> => {
    await expect(screen, what).toHaveAttribute("data-session", id);
    const held = await entryOf(page);
    await atHand(page);
    await press();
    await expect(detail, keys + " on " + what).toHaveCount(0);
    await expect(pane, keys + " on " + what).toHaveCount(0);
    await shows(page, "fleet", keys + " on " + what);
    expect(JSON.parse((await entryOf(page)).state), "the entry " + keys + " wrote, from " + what).toEqual({ v: 1 });
    await page.goBack();
    await expect(screen, "one Back after " + keys + ", from " + what).toHaveAttribute("data-session", id);
    expect([(await entryOf(page)).path, (await entryOf(page)).state], "the entry Back returned to, " + what).toEqual([held.path, held.state]);
  };
  // A tab's browser keeps the real press of Cmd-3 for its own tabs: the event is made in the page, as an installed window hands it one.
  const typed = (): Promise<unknown> => page.keyboard.type("gf");
  const chord = async (): Promise<void> => {
    expect(await keydown(page, { key: "3", metaKey: true }), "Cmd-3 is kept from the browser").toEqual({ prevented: true, composing: false });
  };

  await returns(detail, "a session's detail", typed, "G then F");
  await returns(detail, "a session's detail", chord, "Cmd-3");
  await detail.getByTestId("detail-pane").click();
  await returns(pane, "a session's pane", typed, "G then F");
  await returns(pane, "a session's pane", chord, "Cmd-3");
  await page.getByTestId("pane-back").click();
  await expect(pane).toHaveCount(0);
  await expect(detail).toHaveAttribute("data-session", id);
  await page.getByTestId("detail-back").click();
  await expect(detail).toHaveCount(0);
});

// The dashboard run's row 16, its Cmd-3 (the native app's runbook (tag
// native-final), "Phase 2B's dashboard run"; W7's Task 39). The chord is read from the key map itself, by its own
// help: the one press, with Command held, that shows the Fleet on every
// screen. Pressed on another root, the stream and then Settings, it shows
// the Fleet's list in a new entry at the Fleet's path, and one Back is the
// root it was pressed on. The case above holds the same chord from a
// session's detail and from its pane. It types nothing and writes nothing;
// Settings is drawn twice, at its opening and at the way back to it.
test("theFleetsChordOpensTheFleetFromAnotherRoot", async ({ page, guard, browserName }, info) => {
  test.skip(onAPhone(info), "the desktop projects: a keyboard");
  const chords = keyHelp().flatMap((group) => (group.group === "anywhere" ? group.rows : []))
    .filter((row) => row.action.type === "showFleet" && row.presses.length === 1 && row.presses.every((press) => press.meta));
  expect(chords.map((row) => row.presses.map((press) => [press.key, press.meta, press.ctrl, press.alt, press.shift])), "the one chord that the key map gives the Fleet")
    .toEqual([[["3", true, false, false, false]]]);
  const key = chords[0]?.presses[0]?.key ?? "";

  await openStream(page);
  const app = page.getByTestId("app");
  const roots: readonly (readonly [string, () => Promise<void>])[] = [["stream", () => toTheStream(page)], ["settings", () => openSettings(page)]];
  for (const [root, reach] of roots) {
    await reach();
    await expect(app, "the root " + root).toHaveAttribute("data-route", root);
    const held = await entryOf(page);
    expect(held.path, "the path of the root " + root).toBe("/" + root);
    await atHand(page);
    // A tab's browser keeps the real press of Cmd and a digit for its own tabs: the event is made in the page, as an installed window hands it one.
    expect(await keydown(page, { key, metaKey: true }), "Cmd-" + key + " on " + root + " is kept from the browser").toEqual({ prevented: true, composing: false });
    await shows(page, "fleet", "Cmd-" + key + " on " + root);
    expect((await entryOf(page)).entries, "the chord wrote one entry, from " + root).toBe(held.entries + 1);
    await page.goBack();
    await expect(app, "one Back after Cmd-" + key + ", from " + root).toHaveAttribute("data-route", root);
    await expect(page.getByTestId(root), "the screen of the root " + root).toBeVisible();
    expect([(await entryOf(page)).path, (await entryOf(page)).state], "the entry Back returned to, " + root).toEqual([held.path, held.state]);
  }
  await takeSettingsReports(guard, browserName, 2);
});

// W7's Task 25: the key map knows the pane as a screen of its own, so the
// sheet of `?` draws the pane's keys under `Pane`, last, whatever screen it
// is opened over; here it is opened over a pane pushed over an item, and
// over a pane pushed over the Fleet's list. The palette, opened beside a
// pane, lists Back, which goes somewhere from there. Each pane is read for a
// moment, by one view; nothing is typed and nothing is written.
test("theKeySheetNamesThePanesKeysUnderPane", async ({ page }, info) => {
  test.skip(onAPhone(info), "the desktop projects: a keyboard");
  test.setTimeout(KEYS_TEST_MS);
  openForm(MENU);
  noteFleet(page);
  await openStream(page);
  const pane = page.getByTestId("pane"), sheet = page.locator(KEYS_SHEET), palette = page.locator(PALETTE_SHEET);

  // The sheet over the pane in front: every group of the map's help, the pane's among them under its own heading, with the map's own rows.
  const namesThePane = async (where: string): Promise<void> => {
    await atHand(page);
    await page.keyboard.press("?");
    await expect(sheet, where).toBeVisible();
    expect(await groupsDrawn(page), "each group of the map's help, " + where).toEqual(keyHelp().map((group) => [group.group, group.rows.length]));
    expect((await groupsDrawn(page)).map(([group]) => group), "the groups, " + where).toEqual(["anywhere", "stream", "item", "chat", "fleet", "pane"]);
    expect(await rowsUnder(page, OF_THE_PANE), "the pane's keys, " + where).toEqual(PANE_ROWS);
    expect(await rowsUnder(page, OF_THE_FLEET), "the Fleet's keys stand under their own group still, " + where).toContainEqual([["C"], "Chat"]);
    // Escape closes the sheet and nothing else: the pane stands.
    await page.keyboard.press("Escape");
    await expect(sheet, where).toHaveCount(0);
    await expect(pane, where).toBeVisible();
  };

  // A pane pushed over an item, by the item's key P.
  await openItem(page, MENU);
  await atHand(page);
  await page.keyboard.press("p");
  await expect(pane).toHaveAttribute("data-turn", "reading");
  await namesThePane("over a pane pushed over an item");
  // The palette beside that pane lists Back, and taking it goes back to the item.
  await page.keyboard.press("Meta+k");
  await expect(palette).toBeVisible();
  expect(await entriesListed(page), "the entries listed beside a pane").toContain(BACK_ENTRY);
  await settledPalette(page);
  await page.locator('[data-testid="palette-entry"][data-entry="' + BACK_ENTRY + '"]').click();
  await expect(palette).toHaveCount(0);
  await expect(pane).toHaveCount(0);
  await expect(page.getByTestId("item")).toBeVisible();

  // A pane pushed over the Fleet's list, from a session's detail.
  await toTheFleet(page);
  const id = await openSession(page, PROSE);
  await atHand(page);
  await page.keyboard.press("p");
  await expect(pane).toHaveAttribute("data-session", id);
  await expect(pane).toHaveAttribute("data-turn", "reading");
  await namesThePane("over a pane pushed over the Fleet's list");
  // Escape, the sheet closed, is the pane's way back.
  await page.keyboard.press("Escape");
  await expect(pane).toHaveCount(0);
  await expect(page.getByTestId("session-detail")).toHaveAttribute("data-session", id);
});

// W7's Task 25, the review's first failure mode: an entry that arrives under
// the highlight is taken by a Return or a click meant for what stood there.
// The palette asks the fleet for its snapshot as it opens; that read, the
// page's first, is held on its way to hera while John types what finds
// nothing yet. Released under a stopped clock, it brings the session, which
// is highlighted: Return at once takes nothing, and a click on the entry
// takes nothing; once the settle time has passed, Return takes it. The
// device is the test's own, its clock the test's from before its first page;
// the sessions' ids are read on the worker's page, which reads the Fleet
// once. Nothing is typed into a pane and nothing is written.
test("thePaletteTakesNothingThatJustArrived", async ({ page, fresh }, info) => {
  test.skip(onAPhone(info), "the desktop projects: a keyboard");
  test.setTimeout(KEYS_TEST_MS);
  await openFleet(page);
  const sessions = (await lastFleet(page)).sessions.map((one) => one.id);
  // The clock is the test's own from before the first page of the profile.
  await fresh.clock.install();
  const { page: own } = await ownDevice(fresh, NO_HOLD);
  const sheet = own.locator(PALETTE_SHEET), field = own.getByTestId("palette-field"), entries = own.getByTestId("palette-entry");

  // The palette's read of the fleet is held: it lists the actions and the items, and no session.
  const stood = await entryOf(own);
  const held = await holdBack(own, "GET", "/v1/fleet");
  await atHand(own);
  await own.keyboard.press("Meta+k");
  await expect(field).toBeFocused();
  await held.asked;
  await expect(own.locator(SESSIONS_SECTION)).toHaveCount(0);
  const listed = await entriesListed(own);
  expect(listed, "the palette lists the Inbox's action before the fleet has come").toContain(INBOX_ENTRY);
  // A session whose id's first characters are no other session's, and are in no entry listed: a chat's item carries its session's id.
  const session = sessions.find((id) => sessions.filter((other) => other.includes(id.slice(0, ID_PREFIX))).length === 1 && !listed.some((entry) => entry.includes(id.slice(0, ID_PREFIX)))) ?? "";
  expect(session, "a session that only the fleet's read lists, of " + JSON.stringify(sessions)).not.toBe("");
  await own.keyboard.type(session.slice(0, ID_PREFIX));
  await expect(entries, "nothing is found before the fleet has come").toHaveCount(0);

  // The page's clock stands from here on. The read is let go and lands: the session is listed under the text that found nothing, and is the entry Return takes.
  await stopClock(own);
  await held.release();
  const arrived = own.locator('[data-testid="palette-entry"][data-entry="session-' + session + '"]');
  await expect(arrived).toBeVisible({ timeout: ACT_WAIT_MS });
  await expect(highlighted(own)).toHaveAttribute("data-entry", "session-" + session);
  // Return at once, and a click on the entry: nothing is taken, for as long as the page's clock stands inside the settle time.
  await own.keyboard.press("Enter");
  await arrived.click();
  await field.focus();
  await own.waitForTimeout(NOTHING_SENT_MS);
  await expect(sheet, "the palette stands: nothing was taken").toBeVisible();
  await expect(own.getByTestId("session-detail")).toHaveCount(0);
  await shows(own, "stream", "Return and a click inside the settle time");
  expect(await entryOf(own), "the entry in front, nothing taken").toEqual(stood);
  await letPass(own, SETTLE_MS - 1);
  await own.keyboard.press("Enter");
  await expect(sheet, "the palette stands a millisecond before the settle time has passed").toBeVisible();

  // The settle time has passed: Return takes the highlighted entry, the session's detail.
  await letPass(own, 1);
  await own.clock.resume();
  await expect(highlighted(own)).toHaveAttribute("data-entry", "session-" + session);
  await own.keyboard.press("Enter");
  await expect(sheet).toHaveCount(0);
  await expect(own.getByTestId("session-detail")).toHaveAttribute("data-session", session);
  expect(JSON.parse((await entryOf(own)).state)).toEqual({ v: 1, session_id: session, view: "session" });
});

test("aKeyHeldDownActsOnce", async ({ page, profile }, info) => {
  test.skip(onAPhone(info), "the desktop projects: a keyboard");
  const seen = watch(profile.context);
  await twoQuestions(page, HOLD_S);
  const sheet = page.getByTestId("sheet"), undo = page.getByTestId("strip-undo");

  // J held down: the first row, however often the key repeats; pressed again, the second.
  await atHand(page);
  await page.keyboard.down("j");
  for (let repeat = 0; repeat < HELD_REPEATS; repeat += 1) await page.keyboard.down("j");
  await page.keyboard.up("j");
  await expect.poll(() => selectedAt(page), "J held down selects the first row").toBe(0);
  await page.keyboard.press("j");
  await expect.poll(() => selectedAt(page), "J pressed again goes on from the first row").toBe(1);

  // The send key held down under a Reply (the pre-flight ruling on this task): one Reply is sent, by Cmd-Return in
  // WebKit and by Ctrl-Return in Chromium, and its repeats send nothing more and open no sheet again.
  const menu = await openItem(page, MENU);
  await atHand(page);
  await page.keyboard.press("r");
  await expect(sheet).toHaveAttribute("data-sheet", "reply");
  await expect(page.getByTestId("sheet-text")).toBeFocused();
  // The sheet opens on the item's draft, where an earlier test left one.
  await page.getByTestId("sheet-text").fill(REPLY);
  const held = info.project.name.startsWith("chromium") ? "Control" : "Meta";
  await page.keyboard.down(held);
  await page.keyboard.down("Enter");
  for (let repeat = 0; repeat < HELD_REPEATS; repeat += 1) await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  await page.keyboard.up(held);
  await expect(page.getByTestId("strip-line")).toHaveText(REPLIED);
  await expect.poll(() => seen.bodies("POST", "/reply").map((body) => member(body, "text"))).toEqual([REPLY]);
  await expect(sheet).toHaveCount(0);
  // The Reply is undone inside its hold, and nothing else was written.
  await undo.click();
  await expect(undo).toHaveCount(0, { timeout: WRITE_WAIT_MS });
  await expect(page.getByTestId("item")).toHaveAttribute("data-item", menu);
  expect(itemWrites(seen), "the one Reply, and nothing else").toEqual(["/v1/items/" + menu + "/reply"]);
});

// On a phone, which has no keys to press (the browser says that nothing of it hovers and its pointer is coarse), Settings' foot offers the command
// palette, whose button is the one way to it there, and no key map, which would list keys he has not (J141; the lead's word of 2026-12-04). Until
// that day both stood there, and this case opened the key map's sheet by a tap as well.
test("onAPhoneSettingsOpensThePaletteAndOffersNoKeyMap", async ({ page, guard, browserName }, info) => {
  test.skip(!onAPhone(info), "the phone projects: no keyboard");
  await openStream(page);
  await openSettings(page);
  const palette = page.locator(PALETTE_SHEET);
  expect(await page.evaluate(() => window.matchMedia("(hover: none) and (pointer: coarse)").matches), "the project's browser says it has no keys").toBe(true);
  await expect(page.getByTestId("open-palette")).toBeVisible();
  await expect(page.getByTestId("open-key-map")).toHaveCount(0);
  await expect(page.locator(KEYS_SHEET)).toHaveCount(0);

  // `Command palette`: the palette, and a tap on an entry chooses it, here the Inbox.
  await page.getByTestId("open-palette").tap();
  await expect(palette).toBeVisible();
  await expect(page.getByTestId("palette")).toBeVisible();
  // The fleet's read, which the palette asked for as it opened, moves the entries under the finger: a tap is taken once they have stood for their settle time.
  await settledPalette(page);
  await page.locator('[data-testid="palette-entry"][data-entry="' + INBOX_ENTRY + '"]').tap();
  await expect(palette).toHaveCount(0);
  await shows(page, "stream", "the Inbox's entry tapped");
  await takeSettingsReports(guard, browserName, 1);
});
