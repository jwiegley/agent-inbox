// The rows of the native runbooks that no spec held (the parity pass's Task
// 37), against the fixture fleet, in the projects each test names; and, last,
// what a browser itself keeps of a field's words (W5's X16, measured). Each
// test's comment names the rows it holds, by the ids that the parity table
// gives them (test/PARITY.md, the parity pass's Task 42).
//
// The two sweeps go through the app's own screens (SCREENS of
// support/look.ts, as the look's spec does): every control that a screen
// draws has a name, and Tab reaches every control of it. The others each
// stage one state: a window that lost the focus alone, a page loaded while
// it is hidden, a window made narrower and wider under an open sheet, Escape
// from a session's detail, a window too short for the panel and the context
// together, a pinned panel while John writes, Select, the refusals of a Chat
// and of a pane that no fixture gives, a diff past its cap, the notifier's
// segments of the freshness line, and hera's own log of its reads for the
// Fleet's rows.
//
// What the file types and leaves, in a project: one typed operation, the
// answer to the Positron poll that the test of the hidden page declares, on
// a device of that test's own; dev-permission's dialog answered in its pane;
// two notices marked read, under a hold of 5 s, which the worker's profile
// keeps as its setting; dev-permission's chat, which hera makes at the first
// of these runs and the stream holds from then on; in the desktop projects a
// device of the resize's own; and in `chromium-desktop` one device more,
// paired and revoked by the last test. A route of a test stands on the page
// or on its context, and the worker's profile outlives the test: each is
// ended in a `finally`.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join, relative, sep } from "node:path";
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { diffTruncated, done, hm, notificationsDown, notificationsLimited, select } from "../src/core/lines";
import { formatWireTime, parseWireTime } from "../src/core/wire/time";
import { fixture } from "../test/support/node";
import { expect, LIVE_WAIT_MS, paced, pairIn, takeLines, test, VISIBILITY } from "./fixtures";
import type { Guard } from "./fixtures";
import { LIMITED, noticeRow, openHealth, openHistory, openSettings, takeSettingsReports } from "./support/appPage";
import { openSessionChat } from "./support/chat";
import { objectOf, withItem } from "./support/digest";
import { readEnv } from "./support/env";
import { declare, openForm, paneKeys, paneText, scan } from "./support/fleet";
import { openFleet, openSession, paneRequests, setFleet, TOO_MANY_LINE } from "./support/fleetPage";
import { revoke, uniqueName } from "./support/gateway";
import { logEvents } from "./support/log";
import { SCREENS, screensFor } from "./support/look";
import type { Screen } from "./support/look";
import {
  ACT_WAIT_MS, alter, dump, HAND_MS, HOLD_S, itemWrites, live, member, open, openItem, openStream, option, question, RECORDED_WAIT_MS, ROW_WAIT_MS, rowOf,
  setVisibility, watch, WRITE_WAIT_MS,
} from "./support/page";
import type { Watched } from "./support/page";
import { holdBack, refuse, tabStops, unnamedControls } from "./support/parity";

// The fixture fleet's sessions that these tests ask through, by their titles.
const MENU = "dev-menu", PERMISSION = "dev-permission", POSITRON = "dev-positron", IDLE = "dev-idle";
// What a sweep is given for each screen: a row of the later screens is opened as John opens it, by a load of the
// stream, the navigation, a row and a control, and each of those has its own wait (as e2e/look.spec.ts gives it).
const ROW_MS = 30_000;
// The room of a test that waits for the fleet to page a question, for hera to say it twice, and for a pane to take an answer.
const FLEET_TEST_MS = 240_000;

// How many of the first characters of a control's markup a survey of support/parity.ts names it by.
const NAMED_BY_CHARS = 120;
// The page's tick, `TICK_MS` of src/main.tsx, which the entry keeps to itself; for how long a screen of a sweep
// must have begun no request before it counts as at rest, a tick and a half; and how long it has to come to that.
const PAGE_TICK_MS = 1_000;
const AT_REST_MS = PAGE_TICK_MS + PAGE_TICK_MS / 2;
const AT_REST_WITHIN_MS = 20_000;

// Every read of one of the router's cards, whole: the path ends with the item's id, so no write to the item is named.
const CARD_READS = "**/v1/items/qna:*";
// A Markdown context of one link, and where it leads.
const LINKED = "[fine](https://example.com/a)";
const LINKED_TO = "https://example.com/a";

// How long a window that lost the focus is watched for a cover and for a report of the device's leaving.
const BLURRED_MS = 2_000;

// The poll that the test of the hidden page declares for dev-positron, its words, and what the pane shows once it has taken option A.
const ASK = "Retry the fixture shard on lane nine?";
const DECLARATION: readonly string[] = ["--ask", ASK, "--option", "A|Retry it", "--option", "B|Skip it"];
const POLLS_WORDS: readonly string[] = ["lane nine", "Retry it", "Skip it"];
const RETRIED = "> Retry it";
// For how long a page that was loaded hidden is watched.
const HIDDEN_MS = 5_000;
// How long hera has to say a question just declared a second time (web/README.md, "The waits a spec respects"; the same time as e2e/positron.spec.ts gives it).
const SECOND_WORD_MS = 12_000;

// What John types into the Reply's sheet before the window changes its width, and the widths with the layout each has (the design, section 8).
const KEPT = "kept across a resize";
// The words of the History's search that the same case holds across the widths.
const SEARCHED = "fixture";
const RESIZED: readonly (readonly [number, string])[] = [[800, "two"], [390, "one"], [1440, "three"]];
// The name of the mark that the test puts on the item's own element, which an element made anew has not.
const MARKED = "e2eParityStood";
// The widths at which Escape is pressed: the three layouts, the widest first.
const ESCAPED_AT: readonly number[] = [1440, 800, 500];

// A phone on its side, too short for the panel and the context together, and the same window taller.
const SHORT = { width: 844, height: 390 }, TALLER = { width: 844, height: 600 };
// How far a box may hold more than it shows and still count as showing it whole, in CSS pixels.
const WHOLE_PX = 1;

// What dev-permission's pane shows while its dialog is open.
const DIALOG_OPEN = "Do you want to proceed?";

// The reasons of the two notices that Select marks read, and for how long the batch is held back on its way to hera.
const FIRST_HOLD = "first fixture hold", SECOND_HOLD = "second fixture hold";
const HELD_MS = 1_500;
const BATCH_PATH = "/v1/items/read";

// hera's refusal of a chat that it cannot open (C11.1 `chat_unavailable`), as a test's route answers with it, and
// the browser's own line in the console for it, whose words for 422 are Playwright's and not hera's server's.
const CHAT_REFUSED = { status: 422, code: "chat_unavailable", line: "Chat with this session in the pane for now." };
const UNPROCESSABLE_LINE = "Failed to load resource: the server responded with a status of 422 (Unprocessable Entity)";

// The two refusals of a pane: a host that hera cannot reach, and hera pacing the reads, with the wait it names in seconds.
const UNREACHABLE = { status: 503, code: "host_unreachable", line: "hera unreachable: answer when it is back." };
const PACED = { status: 429, code: "rate_limited", line: "Too many requests: wait 2 s.", retry_after_s: 2 };
const UNAVAILABLE_LINE = "Failed to load resource: the server responded with a status of 503 (Service Unavailable)";
// How many reads of the pane are awaited under each refusal, and how long that may take: a read each 2 s.
const REFUSED_READS = 3;
const REFUSED_WAIT_MS = 20_000;
// By how much a read may seem to begin early: both times are the test's own, taken as each request's event arrives.
const PACE_ROOM_MS = 250;
// Within how long the pane reads again once no route answers for hera.
const READS_AGAIN_MS = 5_000;

// The review's one read.
const REVIEW_READ = "**/v1/router";
const REVIEW_WAIT_MS = 30_000;

// What joins two segments of the freshness line: a middle dot between spaces (C10.2).
const JOINT = " \u00B7 ";
// Every sync of a page, and every opening of its stream.
const SYNCS = "**/v1/sync*";
const STREAMS = "**/v1/stream*";

// How long the Fleet is left untouched, and how far apart the reads of one session's last response stand at the
// least in hera's log. hera's floor is 60 s (FLOOR_S of gateway/agent_inbox/readers/said.py), counted from where a
// read began to run, and a line of the log is written where a read ended: two reads a floor apart, the first of
// which ran for longer than the second, as a session's first whole read does before the cheaper one that asks
// only whether its version moved, stand closer in the log than the floor by the difference. A read runs for its
// time limit at the most, 15 s on hera and 30 s through a remote (LIST_TIMEOUT_S and REMOTE_TIMEOUT_S of
// gateway/agent_inbox/readers/catalog.py). So of one session's lines, one and the next stand at least a floor
// less that limit apart, one and the second after it two floors less that limit, and so on; a second less for
// the two clocks. A reader with no floor is still found: the Fleet asks for its rows on screen every 30 s, so
// its lines would stand 30 s apart, under the 44 s of a session of hera's own; and for a remote's, whose one
// floor less its limit is 29 s, the third line would stand 60 s after the first, under the 89 s of two floors.
const UNTOUCHED_MS = 130_000;
const READ_FLOOR_MS = 60_000;
const READ_LIMIT_MS = { hera: 15_000, remote: 30_000 } as const;
const CLOCKS_MS = 1_000;
// The host that the log names for a session of hera's own (HERA of gateway/agent_inbox/readers/scanstate.py).
const HERA = "hera";
const LOG_TEST_MS = 240_000;
const SAID_READ = "fleet.said_read";
// The name, on a page's `window`, of what the recorder of the rows on screen keeps.
const ROWS_SEEN = "e2eParityRowsSeen";

// The word typed into each text field of the app, which no file of the browser's own may hold.
const MARKER = "zqxj-kept-nowhere";
// The directory of a Chromium profile under which the page's own database is kept.
const STORE_DIR = "IndexedDB";

// Whether `project` is one of the two with a phone's window and touch.
function phone(project: string): boolean {
  return project.endsWith("-phone");
}

// The row of SCREENS of that name.
function screen(name: string): Screen {
  const found = SCREENS.find((one) => one.name === name);
  if (found === undefined) throw new Error("no screen is named " + name);
  return found;
}

// The window of `page`, which a test that changes it gives back.
function windowOf(page: Page): { width: number; height: number } {
  const size = page.viewportSize();
  if (size === null) throw new Error("the page has no viewport of its own to change");
  return size;
}

// The keys of the options that `options` finds, in their order.
function keysOf(options: Locator): Promise<(string | null)[]> {
  return options.evaluateAll((all) => all.map((one) => one.getAttribute("data-key")));
}

// Whether `element` shows all that it holds: nothing of it is cut off by its own box, across or down.
function showsWhole(element: Element, room: number): boolean {
  return element.scrollWidth <= element.clientWidth + room && element.scrollHeight <= element.clientHeight + room;
}

// The command of the item `id` as hera last served it whole (C1.1 `command.text`); null until a read of it was answered.
function servedCommand(seen: Watched, id: string): string | null {
  const text = member(member(member(seen.responses("GET", "/v1/items/" + id).at(-1)?.json, "item"), "command"), "text");
  return typeof text === "string" ? text : null;
}

// A row of SCREENS brought in front of `page` for a sweep, and at rest: the stream with the fleet's rows drawn,
// since its heading stands before its first sync; and every row until the page has begun no request for a tick and
// a half. A screen begins the reads it makes as it is shown at the session's next tick, a detail's own read, the
// Fleet's of its rows on screen and the stream's of its rows' Positron text among them, and a sweep that left it
// sooner would leave by a load that falls on the first of them: WebKit then refuses the read and writes a line for
// it, which the guard takes for the load's own only where it has seen a read of that URL's form before
// (fixtures.ts, `cutByLoads`), and so not in a run that began with this file. At rest the screen has also drawn
// what those reads bring, which is what a survey of it is to read.
async function inFront(page: Page, one: Screen): Promise<void> {
  await one.open(page);
  if (one.name === "stream") await expect(question(page, MENU)).toBeVisible({ timeout: ROW_WAIT_MS });
  let last = Date.now();
  const began = (): void => { last = Date.now(); };
  page.on("request", began);
  try {
    await expect.poll(() => Date.now() - last, { message: "how long the screen `" + one.name + "` has begun no request, in ms", timeout: AT_REST_WITHIN_MS })
      .toBeGreaterThanOrEqual(AT_REST_MS);
  } finally {
    page.off("request", began);
  }
}

// The controls of the screen in front that Tab never reached (tabStops of support/parity.ts). While a modal sheet
// stands, the screen in front is the sheet: every control behind it is drawn and takes no focus, which is the
// sheet's own rule and the survey's to name, so of what the survey missed only the controls inside the open dialog
// count. A survey names a control by the first characters of its markup, and what stands inside the dialog is
// named in the same way here.
async function missedOnScreen(page: Page): Promise<string[]> {
  const { missed } = await tabStops(page);
  const sheet = page.locator("dialog[open]");
  if ((await sheet.count()) === 0) return missed;
  const within = await sheet.locator("*").evaluateAll((all, chars) => all.map((one) => one.outerHTML.slice(0, chars)), NAMED_BY_CHARS);
  return missed.filter((control) => within.includes(control));
}

// Each line of the browser's own that the guard holds for an answer the test staged is taken out of it, once the
// guard holds `expected` of them: a line reaches the guard a moment after its answer.
async function takeStaged(guard: Guard, line: string, expected: number): Promise<void> {
  await expect.poll(() => guard.console.filter((written) => written === line).length, "the browser's lines: " + line).toBe(expected);
  expect(takeLines(guard, line)).toBe(expected);
}

// The page is told that it is hidden and then that it is shown, at which it syncs anew.
async function syncedAnew(page: Page): Promise<void> {
  await setVisibility(page, "hidden");
  await expect(page.getByTestId("freshness")).toHaveAttribute("data-state", "hidden");
  await setVisibility(page, "visible");
}

// In the page, from its first document on: at each frame and at each change of the document, the session rows of
// the Fleet's list that stand in the box of the list's scroller, which is the box the page itself counts a row on
// screen in (as e2e/fleet.spec.ts records them). What is kept is the session of every row that stood there at any
// reading: a row is asked for once it is on screen, and a row that grows as its line comes pushes the rows under it
// out of the box.
function noteRowsOnScreen(name: string): void {
  const ever: Record<string, true> = {};
  Reflect.set(window, name, ever);
  const note = (): void => {
    const list = document.querySelector('[data-testid="fleet"]');
    const scroller = list === null ? null : list.closest(".scroll");
    if (list === null || scroller === null) return;
    const box = scroller.getBoundingClientRect();
    for (const row of list.querySelectorAll('[data-testid="session-row"]')) {
      const at = row.getBoundingClientRect(), id = row.getAttribute("data-session");
      if (id !== null && at.height > 0 && at.bottom >= box.top && at.top <= box.bottom) ever[id] = true;
    }
  };
  const frame = (): void => {
    note();
    requestAnimationFrame(frame);
  };
  new MutationObserver(note).observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
  requestAnimationFrame(frame);
}

// The sessions whose rows have stood on screen since the page's first document.
async function rowsEverOnScreen(page: Page): Promise<string[]> {
  const kept: unknown = await page.evaluate((name): unknown => Reflect.get(window, name), ROWS_SEEN);
  if (typeof kept !== "object" || kept === null) throw new Error("the page records no rows on screen: the recorder is added before the page is loaded");
  return Object.keys(kept);
}

// Every regular file under `directory`, at any depth, by its path: no link is followed, and a socket is no file.
function filesUnder(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return filesUnder(path);
    return entry.isFile() ? [path] : [];
  });
}

// The files under `directory` whose bytes hold `word`, as UTF-8 or as UTF-16, each by its path under the directory.
// A file that has gone since it was listed, or that cannot be read, is named with that, and holds nothing.
function filesHolding(directory: string, word: string): { holders: string[]; unread: string[] } {
  const spellings = [Buffer.from(word, "utf8"), Buffer.from(word, "utf16le")];
  const holders: string[] = [], unread: string[] = [];
  for (const path of filesUnder(directory)) {
    let bytes: Buffer;
    try {
      bytes = readFileSync(path);
    } catch {
      unread.push(relative(directory, path));
      continue;
    }
    if (spellings.some((spelt) => bytes.includes(spelt))) holders.push(relative(directory, path));
  }
  return { holders, unread };
}

// The records of the page's database that hold `word`, each as `<store>/<key>`, in order, from everything the page keeps (`dump`).
function recordsHolding(kept: string, word: string): string[] {
  const stores = member(JSON.parse(kept), "stores");
  if (typeof stores !== "object" || stores === null) throw new Error("the dump names no stores");
  return Object.entries(stores).flatMap(([name, records]) => {
    const held: unknown[] = Array.isArray(records) ? records : [];
    return held.filter((record) => JSON.stringify(record ?? null).includes(word)).map((record) => name + "/" + String(member(record, "key")));
  }).sort();
}

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

// ML.1, ML.2, ML.5, D.11, D.12. Every control that a screen of the app draws has a name: a button, a link, a
// field, a select, a checkbox, by the survey of support/parity.ts, on each row of SCREENS that the project shows,
// with dev-menu's menu open, so that the stream has its row and the item's screen and the inspector their question.
// On the stream a row's own control is named with its row's title, and the undo strip is a region that is read
// out politely as it changes.
test("everyControlHasANameOnEveryScreen", async ({ page, guard, browserName }, info) => {
  const rows = screensFor(info.project.name);
  test.setTimeout(rows.length * ROW_MS + 60_000);
  openForm(MENU);
  const swept: string[] = [];
  for (const one of rows) {
    await inFront(page, one);
    if (one.name === "stream") {
      const menu = question(page, MENU);
      const title = await menu.getByTestId("row-title").textContent();
      expect(title).toBe(MENU);
      expect(await menu.getByTestId("row-open").getAttribute("aria-label"), "the name of the row's own control").toContain(title);
      await expect(page.getByTestId("strip")).toHaveAttribute("aria-live", "polite");
    }
    expect(await unnamedControls(page), "the controls of the screen `" + one.name + "` that have no name").toEqual([]);
    swept.push(one.name);
  }
  expect(swept, "the screens that were surveyed").toEqual(rows.map((one) => one.name));
  // Settings as its row opened it: the engine's reports for its one select.
  await takeSettingsReports(guard, browserName, 1);
});

// KM.5, D.13. Tab reaches every control of every screen: on each row of SCREENS, no control that is drawn and
// enabled is left out of the round that Tab makes (Option-Tab too in WebKit, which passes a link over on Tab). A
// control behind a modal sheet is out of the keyboard's way by the sheet's own rule, so the two rows that are
// sheets over the stream, the key map and the palette, are surveyed as what they are: the controls of the sheet
// itself (missedOnScreen).
test("tabReachesEveryControlOnEveryScreen", async ({ page, guard, browserName }, info) => {
  test.skip(phone(info.project.name), "the desktop projects: a survey for a project with a keyboard");
  const rows = screensFor(info.project.name);
  test.setTimeout(rows.length * ROW_MS + 60_000);
  openForm(MENU);
  for (const one of rows) {
    await inFront(page, one);
    expect(await missedOnScreen(page), "the controls of the screen `" + one.name + "` that Tab never reached").toEqual([]);
  }
  await takeSettingsReports(guard, browserName, 1);
});

// D.36. A link is underlined: dev-menu's question read whole is hera's own with a Markdown context of one link (by
// `alter`, as e2e/hostile.spec.ts gives an item a context), and the one anchor that the context draws is told from
// the text about it by a line under it, and not by its colour alone.
test("aLinkIsUnderlined", async ({ page }) => {
  openForm(MENU);
  await openStream(page);
  const menu = question(page, MENU), context = page.getByTestId("item-context");
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  const id = (await menu.getAttribute("data-item")) ?? "";
  const end = await alter(page, CARD_READS, (answer) => (member(member(answer, "item"), "id") === id ? withItem(answer, { context_format: "markdown", context: LINKED }) : answer));
  try {
    await open(page, menu);
    await expect(context).toHaveAttribute("data-format", "markdown");
    const anchor = context.locator("a");
    await expect(anchor).toHaveCount(1);
    await expect(anchor).toHaveAttribute("href", LINKED_TO);
    await expect(anchor).toHaveText("fine");
    expect(await anchor.evaluate((link) => getComputedStyle(link).getPropertyValue("text-decoration-line")), "the anchor's computed text-decoration-line").toContain("underline");
  } finally {
    await end();
  }
});

// D.10, L.3. Losing the focus alone covers nothing: the window is told `blur`, as when another window takes the
// keyboard while this page stays in sight, and 2 s later the cover is not displayed, the line reads live, and the
// device has not said that it left the front.
test("losingTheFocusAloneCoversNothing", async ({ page, profile }) => {
  const seen = watch(profile.context);
  await openStream(page);
  const line = page.getByTestId("freshness"), cover = page.getByTestId("cover");
  await expect(cover).toBeHidden();
  await page.evaluate(() => { window.dispatchEvent(new Event("blur")); });
  await page.waitForTimeout(BLURRED_MS);
  await expect(cover).toBeHidden();
  await expect(page.getByTestId("app")).not.toHaveAttribute("data-covered", "true");
  await expect(line).toHaveAttribute("data-state", "live");
  expect(seen.bodies("POST", "/v1/presence").filter((body) => member(body, "foreground") === false), "the reports that the device left the front").toEqual([]);
});

// L.5. A page that is opened hidden asks for no text and is not in front: in a profile of the test's own, paired,
// with a Positron poll declared after its first page was closed, a new page is loaded whose document reads
// `hidden` from its first script on. Over 5 s it opens no stream, reads no item and reports no presence in front,
// and its document holds no word of the poll. Made visible, it goes live and fetches the row's text. The poll is
// then answered on its own screen, since a session's declared question stands until it is answered.
test("aPageOpenedHiddenAsksForNoTextAndIsNotInFront", async ({ fresh }) => {
  test.setTimeout(FLEET_TEST_MS);
  const seen = watch(fresh);
  const paired = await pairIn(fresh, uniqueName("hidden"));
  await paired.page.close();
  const id = "ask:" + declare(POSITRON, [...DECLARATION]);
  scan();

  // Every page of the profile that is loaded from now on reads `hidden` at its load: the script runs after the fixtures' own, which says `visible`.
  await fresh.addInitScript((name) => { Reflect.set(window, name, "hidden"); }, VISIBILITY);
  const page = await fresh.newPage();
  // What this page asks, and what it reports of its presence: the pairing's own page touched its controls, and reported that.
  const asked: URL[] = [], reported: unknown[] = [];
  page.on("request", (request) => {
    if (!URL.canParse(request.url())) return;
    const url = new URL(request.url());
    asked.push(url);
    if (request.method() === "POST" && url.pathname === "/v1/presence") reported.push(request.postDataJSON());
  });
  const itemReads = (): string[] => asked.filter((url) => url.pathname === "/v1/items" || url.pathname.startsWith("/v1/items/")).map((url) => url.pathname + url.search);
  const rowReads = (): string[] => asked.filter((url) => url.pathname === "/v1/items" && (url.searchParams.get("ids") ?? "").split(",").includes(id)).map((url) => url.search);
  page.setDefaultTimeout(ACT_WAIT_MS);
  await paced(page);
  await page.goto("/stream");
  expect(await page.evaluate(() => [document.visibilityState, document.hidden])).toEqual(["hidden", true]);
  await page.waitForTimeout(HIDDEN_MS);
  expect(asked.filter((url) => url.pathname === "/v1/stream").length, "the streams that a hidden page opened").toBe(0);
  expect(itemReads(), "the reads of an item that a hidden page made").toEqual([]);
  expect(reported.filter((body) => member(body, "foreground") === true), "the hidden page's reports that the device is in front").toEqual([]);
  const drawn = await page.evaluate(() => document.documentElement.outerHTML);
  for (const word of POLLS_WORDS) expect(drawn.includes(word), "the document of a hidden page holds: " + word).toBe(false);

  // Made visible: the page goes live, and the row asks for its text and reads it.
  await setVisibility(page, "visible");
  await live(page);
  const row = rowOf(page, id), title = row.getByTestId("row-title");
  await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
  await row.scrollIntoViewIfNeeded();
  await expect.poll(() => rowReads().length, { message: "the row asks for its text", timeout: ROW_WAIT_MS }).toBeGreaterThan(0);
  await expect(title).toHaveText(POSITRON, { timeout: ROW_WAIT_MS });
  // hera says a question just declared twice, and the row reads its text again at the second.
  await page.waitForTimeout(SECOND_WORD_MS);
  await expect(title).toHaveText(POSITRON, { timeout: ROW_WAIT_MS });
  await expect(row.getByTestId("row-line")).toHaveText(ASK);

  // The poll is answered, and the test ends once dev-positron's pane holds the answer.
  const before = paneText(POSITRON);
  await open(page, row);
  await option(page, "A").click();
  await expect.poll(() => seen.responses("POST", "/v1/items/" + id + "/answer").map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  await expect.poll(() => {
    const now = paneText(POSITRON);
    return now === before ? null : now.split("\n").filter((typed) => typed.startsWith("> ")).at(-1);
  }, { message: "dev-positron's pane holds its answer", timeout: RECORDED_WAIT_MS }).toBe(RETRIED);
});

// D.22, L.10. A resize across the layouts keeps the screen: dev-menu's question with its Reply's sheet open and a
// text typed; the window is made 800, 390 and 1,440 wide, and at each the app names that width's layout and the
// item's screen is the element that stood, with its sheet open and the text in it. The step from two panes to one
// was this test's finding, and the frame was mended for it: narrowed under 700 from a width of two panes, the
// item's screen was made anew, another element, and the sheet that was open over it was gone with no act of
// John's, since what stands over an item is that screen's own record (`ItemOver`, which
// src/ui/item/ItemScreen.tsx keeps for as long as it is mounted). Seen in a scratch run of thirteen resizes, in
// `chromium-desktop`: at each of the three steps from two panes to one (800 to 390 twice, and 700 to 699) and at
// no other, not from three panes to one, nor from one pane to two or to three. The pane that has the detail whole
// now has one key in every layout (src/ui/Frame.tsx; theWholePaneIsOneKeyedElementInEveryLayout of
// test/ui/item.test.ts), and every step here is read alike. The test pairs a device of its own, since the text it
// types is kept as a draft by the profile that typed it.
//
// The list's pane is held the same way (the whole-branch review's U2, the fix wave's Task 55): it and the frame's
// own detail pane have each a key of their own in every layout. The History's search is its screen's own, the
// words typed and what hera found for them, and a History made anew drops both: so, the sheet closed, the History
// is searched once, and through the same three widths its screen is the element that stood, searching still, with
// the words in its field and the rows it listed, and hera is asked for no search again. Without the keys the list's
// pane was made anew from two panes to one, and from one to three, where the sidebar took its place. And Settings,
// which stands in the frame's own detail pane, is the element that stood through the same widths: without that
// pane's key it was made anew from two panes to one, and without its scroller's from one pane to two, where the
// strip's room took the scroller's place; a quick reply half typed there went with it. WebKit says how often
// Settings was drawn, by its one select: once.
test("aResizeAcrossTheLayoutsKeepsTheScreen", async ({ fresh, guard, browserName }, info) => {
  test.skip(phone(info.project.name), "the desktop projects: a window that a hand resizes");
  openForm(MENU);
  const { page } = await pairIn(fresh, uniqueName("resize"));
  await openStream(page);
  const id = await openItem(page, MENU);
  const app = page.getByTestId("app"), item = page.getByTestId("item"), sheet = page.getByTestId("sheet"), field = page.getByTestId("sheet-text");
  const whole = windowOf(page);
  await expect(app).toHaveAttribute("data-layout", "three");
  await page.getByTestId("escape-reply").click();
  await expect(sheet).toHaveAttribute("data-sheet", "reply");
  await field.fill(KEPT);
  for (const [width, layout] of RESIZED) {
    const at = "at " + String(width) + " wide";
    await item.evaluate((element, name) => { Reflect.set(element, name, true); }, MARKED);
    await page.setViewportSize({ width, height: whole.height });
    await expect(app, at).toHaveAttribute("data-layout", layout);
    await expect(item, at).toHaveAttribute("data-item", id);
    await expect(item, at).toBeVisible();
    // The item's screen is the one that stood, with its sheet and the text in it.
    expect(await item.evaluate((element, name) => Reflect.get(element, name) === true, MARKED), at + ": the item's screen is the element that stood").toBe(true);
    await expect(sheet, at).toHaveAttribute("data-sheet", "reply");
    await expect(sheet, at).toBeVisible();
    await expect(field, at).toHaveValue(KEPT);
  }

  // The History, searched once: its screen, its words and its rows through the same widths.
  await page.getByTestId("sheet-cancel").click();
  await expect(sheet).toHaveCount(0);
  await openHistory(page);
  const history = page.getByTestId("history"), search = page.getByTestId("history-search");
  const searches: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (request.method() === "GET" && url.pathname === "/v1/history" && url.searchParams.has("q")) searches.push(url.search);
  });
  const found = page.waitForResponse((one) => one.request().method() === "GET" && /\/v1\/history\?q=/.test(one.url()), { timeout: WRITE_WAIT_MS });
  await search.fill(SEARCHED);
  expect((await found).status(), "hera's answer to the search").toBe(200);
  await expect(history).toHaveAttribute("data-searching", "true");
  await expect(page.getByTestId("history-progress")).toHaveCount(0, { timeout: REVIEW_WAIT_MS });
  // What the search lists: each row's item, in order, and the line of a search that found nothing, where that stands.
  const listed = (): Promise<{ rows: (string | null)[]; nothing: string | null }> => history.evaluate((screen) => ({
    rows: [...screen.querySelectorAll('[data-testid="history-row"]')].map((row) => row.getAttribute("data-item")),
    nothing: screen.querySelector('[data-testid="history-nothing"]')?.textContent ?? null,
  }));
  const before = await listed();
  for (const [width, layout] of RESIZED) {
    const at = "the History, at " + String(width) + " wide";
    await history.evaluate((element, name) => { Reflect.set(element, name, true); }, MARKED);
    await page.setViewportSize({ width, height: whole.height });
    await expect(app, at).toHaveAttribute("data-layout", layout);
    await expect(history, at).toBeVisible();
    expect(await history.evaluate((element, name) => Reflect.get(element, name) === true, MARKED), at + ": the History's screen is the element that stood").toBe(true);
    await expect(history, at).toHaveAttribute("data-searching", "true");
    await expect(search, at).toHaveValue(SEARCHED);
    expect(await listed(), at + ": what the search lists").toEqual(before);
  }
  expect(searches, "hera was asked for the one search").toHaveLength(1);

  // Settings: its screen through the same widths.
  await openSettings(page);
  const settings = page.getByTestId("settings");
  for (const [width, layout] of RESIZED) {
    const at = "Settings, at " + String(width) + " wide";
    await settings.evaluate((element, name) => { Reflect.set(element, name, true); }, MARKED);
    await page.setViewportSize({ width, height: whole.height });
    await expect(app, at).toHaveAttribute("data-layout", layout);
    await expect(settings, at).toBeVisible();
    expect(await settings.evaluate((element, name) => Reflect.get(element, name) === true, MARKED), at + ": Settings' screen is the element that stood").toBe(true);
  }
  // Settings was drawn once, as it was opened.
  await takeSettingsReports(guard, browserName, 1);
});

// D.43. Escape goes back at every width: at 1,440, 800 and 500 wide, a session's detail opened from its row of
// the Fleet goes at Escape, and the Fleet's list is in front; and the detail that an item's header opens (the
// asker's title, `item-asker`, which row15AnItemsHeaderOpensItsSessionOrItsSteward of e2e/fleet-detail.spec.ts
// presses) goes at Escape too, and the item is on screen again.
test("escapeGoesBackAtEveryWidth", async ({ page }, info) => {
  test.skip(phone(info.project.name), "the desktop projects: a keyboard's Escape");
  test.setTimeout(ESCAPED_AT.length * 2 * ROW_MS + 60_000);
  openForm(MENU);
  const detail = page.getByTestId("session-detail"), item = page.getByTestId("item");
  const whole = windowOf(page);
  try {
    for (const width of ESCAPED_AT) {
      const at = "at " + String(width) + " wide";
      await page.setViewportSize({ width, height: whole.height });

      // From the Fleet's row.
      await openFleet(page);
      await openSession(page, MENU);
      await page.waitForTimeout(HAND_MS);
      await page.keyboard.press("Escape");
      await expect(detail, at + ": the detail from the Fleet's row").toHaveCount(0);
      await expect(page.getByTestId("fleet"), at + ": the Fleet's list").toBeVisible();

      // From an item's header.
      await openStream(page);
      const id = await openItem(page, MENU);
      await page.getByTestId("item-asker").click();
      await expect(detail, at + ": the detail that the item's header opens").toBeVisible();
      await page.waitForTimeout(HAND_MS);
      await page.keyboard.press("Escape");
      await expect(detail, at + ": the detail from the item's header").toHaveCount(0);
      await expect(item, at).toHaveAttribute("data-item", id);
      await expect(item, at).toBeVisible();
    }
  } finally {
    await page.setViewportSize(whole);
  }
});

// D.37, ML.10. A short window puts the long panel behind its Context button: dev-permission's dialog in a window
// 844 by 390, as a phone on its side, offers the button, and its command is whole, every character that hera
// served and none cut off by its box; in the same window 600 tall the button is absent, and the command is whole.
test("aShortWindowPutsTheLongPanelBehindItsContextButton", async ({ page, profile }) => {
  openForm(PERMISSION);
  const seen = watch(profile.context);
  const whole = windowOf(page);
  const button = page.getByTestId("context-button"), command = page.getByTestId("panel-command");
  let served: string | null = null;
  const commandIsWhole = async (at: string): Promise<void> => {
    await expect(command, at).toBeVisible();
    expect(await command.textContent(), at + ": the command, against what hera served").toBe(served);
    expect(await command.evaluate(showsWhole, WHOLE_PX), at + ": the command's box shows all that it holds").toBe(true);
  };
  try {
    await page.setViewportSize(SHORT);
    await openStream(page);
    const id = await openItem(page, PERMISSION);
    await expect.poll(() => servedCommand(seen, id), "the command of the dialog as hera served it").not.toBeNull();
    served = servedCommand(seen, id);
    await expect(button, "the Context button in a window 390 tall").toBeVisible();
    await expect(page.getByTestId("item")).toHaveAttribute("data-context-behind", "true");
    await commandIsWhole("844 by 390");

    await page.setViewportSize(TALLER);
    await expect(button, "the Context button in a window 600 tall").toHaveCount(0);
    await expect(page.getByTestId("item")).toHaveAttribute("data-item", id);
    await commandIsWhole("844 by 600");
  } finally {
    await page.setViewportSize(whole);
  }
});

// D.19. The pinned panel collapses while he writes and keeps a command whole: dev-permission's dialog, pinned over
// its session's chat, shows its options and is whole; with `x` typed into the composer it is collapsed, and its
// command reads as it read before the key, every character. The page decides that John writes by the composer's
// focus (src/core/chat/writing.ts), and not by what the field holds: emptied, the composer still has the focus
// and the panel stays collapsed; once the focus has left it the panel is whole again, with its options. The
// dialog is answered in its pane at the end, whatever became of the test, so that the next spec finds none open.
test("thePinnedPanelCollapsesWhileHeWritesAndKeepsACommandWhole", async ({ page }) => {
  openForm(PERMISSION);
  try {
    await openStream(page);
    const dialog = question(page, PERMISSION);
    await expect(dialog).toBeVisible({ timeout: ROW_WAIT_MS });
    const id = (await dialog.getAttribute("data-item")) ?? "";
    await openSessionChat(page, PERMISSION);
    const pinned = page.locator('[data-testid="pinned"][data-item="' + id + '"]'), composer = page.getByTestId("composer");
    const options = pinned.getByTestId("option"), command = pinned.getByTestId("panel-command");
    await expect(pinned).toHaveAttribute("data-bar", "options", { timeout: WRITE_WAIT_MS });
    await expect(pinned, "the dialog's panel is whole").not.toHaveAttribute("data-collapsed");
    const keys = await keysOf(options);
    expect(keys.length, "the dialog's options, pinned over the composer").toBeGreaterThan(1);
    const whole = await command.textContent();
    expect(whole ?? "", "the dialog's command").not.toBe("");

    await composer.click();
    await composer.pressSequentially("x");
    await expect(composer).toHaveValue("x");
    await expect(pinned).toHaveAttribute("data-collapsed", "true");
    await expect(command).toBeVisible();
    expect(await command.textContent(), "the command of the collapsed panel, against the whole one's").toBe(whole);
    expect(await command.evaluate(showsWhole, WHOLE_PX), "the collapsed panel's command shows all that it holds").toBe(true);

    // As built: the composer emptied, he still writes while it has the focus; the focus gone, the panel is whole again.
    await composer.fill("");
    await expect(composer).toBeFocused();
    await expect(pinned).toHaveAttribute("data-collapsed", "true");
    await composer.blur();
    await expect(pinned, "the panel once John writes no longer").not.toHaveAttribute("data-collapsed");
    expect(await keysOf(options), "the options are back").toEqual(keys);
    expect(await command.textContent()).toBe(whole);
  } finally {
    if (paneText(PERMISSION).includes(DIALOG_OPEN)) paneKeys(PERMISSION, ["Enter"]);
    await expect.poll(() => paneText(PERMISSION), "dev-permission's pane has left its dialog").not.toContain(DIALOG_OPEN);
    scan();
  }
});

// Section 8's `POST /items/read`; D.26's picks. Select marks several notices read in one call: two notices of
// the test's own, a key withheld from dev-limited and one from dev-idle; Select, the two rows picked, Mark read.
// The one call names both ids. While it is on its way to hera, held back by the test, the two rows have left the
// list, as the rows of a write in flight do (S6.5), Select stands and its button waits; once hera holds the write
// the strip offers its Undo, which it names from the press on, and only then has Select ended (W7's Task 16).
// Both holds are ended, and a pass made, whatever became of the test.
test("selectMarksSeveralNoticesReadInOneCall", async ({ page, profile }) => {
  test.setTimeout(FLEET_TEST_MS);
  const seen = watch(profile.context);
  // Each hold begins now, whatever hold a test before left on either session.
  setFleet([LIMITED, "hold=none"]);
  setFleet([IDLE, "hold=none"]);
  scan();
  try {
    setFleet([LIMITED, "hold=" + FIRST_HOLD]);
    setFleet([IDLE, "hold=" + SECOND_HOLD]);
    scan();
    await openStream(page, HOLD_S);
    const first = noticeRow(page, FIRST_HOLD), second = noticeRow(page, SECOND_HOLD);
    await expect(first).toBeVisible({ timeout: ROW_WAIT_MS });
    await expect(second).toBeVisible({ timeout: ROW_WAIT_MS });
    const ids = [(await first.getAttribute("data-item")) ?? "", (await second.getAttribute("data-item")) ?? ""];
    const toggle = page.getByTestId("stream-select"), read = page.getByTestId("select-read"), boxes = page.getByTestId("select-box");

    await toggle.click();
    await expect(toggle).toHaveText(done);
    await expect(read, "Mark read with nothing picked").toBeDisabled();
    await first.getByTestId("select-box").check();
    await second.getByTestId("select-box").check();
    await expect(page.locator('[data-testid="select-box"]:checked'), "the two picks").toHaveCount(2);
    await expect(read).toBeEnabled();

    const held = await holdBack(page, "POST", BATCH_PATH);
    try {
      await read.click();
      await held.asked;
      // On its way to hera, the write is not held yet: its two rows have left the list, Select stands, and the button waits.
      await page.waitForTimeout(HELD_MS);
      expect(seen.responses("POST", BATCH_PATH), "the answers to a call that is held back").toEqual([]);
      await expect(first).toHaveCount(0);
      await expect(second).toHaveCount(0);
      await expect(toggle).toHaveText(done);
      await expect(read).toHaveAttribute("aria-busy", "true");
      await expect(read).toBeDisabled();
    } finally {
      await held.release();
    }

    // hera holds the write: one call, which named both notices; the strip offers Undo; and Select has ended.
    await expect.poll(() => seen.responses("POST", BATCH_PATH).map((answer) => answer.status), { message: "hera took the batch", timeout: WRITE_WAIT_MS }).toEqual([202]);
    const bodies = seen.bodies("POST", BATCH_PATH);
    expect(bodies).toHaveLength(1);
    const named: unknown = member(bodies[0], "ids");
    expect(Array.isArray(named) ? [...named].map(String).sort() : named, "the notices that the one call names").toEqual([...ids].sort());
    await expect(page.getByTestId("strip-undo")).toBeVisible();
    await expect(toggle).toHaveText(select);
    await expect(boxes).toHaveCount(0);
    await expect(read).toHaveCount(0);
    expect(itemWrites(seen), "the writes to items").toEqual([BATCH_PATH]);
  } finally {
    setFleet([LIMITED, "hold=none"]);
    setFleet([IDLE, "hold=none"]);
    scan();
  }
});

// FM.7, D.33. A chat that hera cannot open shows her line: Chat on dev-menu's question is refused by the test in
// hera's own form, `chat_unavailable`, and the line is read on the page's passing notice (`stream-line`), which is
// where the item's screen puts a refused Chat's line (the opener says it on the session's line; W4's E21, as
// noLineMovesAnOptionAsItComesAndGoes of e2e/item.spec.ts reads it). No chat opens, and the item is still on screen.
test("aChatHeraCannotOpenShowsHerLine", async ({ page, profile, guard }) => {
  openForm(MENU);
  const seen = watch(profile.context);
  await openStream(page);
  const id = await openItem(page, MENU);
  const item = page.getByTestId("item"), chat = page.getByTestId("escape-chat"), notice = page.getByTestId("stream-line");
  await expect(chat).toBeEnabled();
  const lift = await refuse(page, "POST", "/chat", CHAT_REFUSED.status, CHAT_REFUSED.code, CHAT_REFUSED.line);
  try {
    await chat.click();
    await expect(notice).toHaveText(CHAT_REFUSED.line);
    await expect(page.getByTestId("chat"), "no chat opens").toHaveCount(0);
    await expect(item).toHaveAttribute("data-item", id);
    await expect(item).toBeVisible();
    await expect(chat, "the item's Chat, once its write has its answer").toBeEnabled();
  } finally {
    await lift();
  }
  // The Chat was refused by the test and reached hera in no form: the page is where it was, at the item's own path.
  expect(seen.responses("POST", "/v1/items/" + id + "/chat").map((answer) => answer.status), "the one Chat, which the test refused").toEqual([CHAT_REFUSED.status]);
  expect(itemWrites(seen), "the writes to items").toEqual(["/v1/items/" + id + "/chat"]);
  await expect(page.getByTestId("chat")).toHaveCount(0);
  await takeStaged(guard, UNPROCESSABLE_LINE, 1);
});

// D.33. The pane's refusals show her lines: dev-menu's pane, open and reading. A read refused for a host out of
// reach, `host_unreachable`, puts hera's reason on the pane's own line (`pane-line` of src/ui/side/PaneScreen.tsx)
// and leaves the last text in place. A read refused for its pace, `rate_limited` with a wait of 2 s, changes
// nothing that is shown, and the page asks for the pane again no sooner than those 2 s after each such answer.
// Once no route answers for hera the pane is read again within 5 s. The 2 s that the refusal names are also the
// pane's own pace after any answer (PANE_EVERY_MS of src/core/side/pane.ts): what is held here is that a paced
// read is not asked again sooner and shows no line; that the wait kept is the one hera names is core's own test's
// (aRateLimitWaitsForRetryAfterAndChangesNothingShown of test/core/side/pane.test.ts).
test("thePanesRefusalsShowHerLines", async ({ page, guard }) => {
  test.setTimeout(FLEET_TEST_MS);
  const reads = paneRequests(page);
  await screen("pane").open(page);
  const text = page.getByTestId("pane").getByTestId("pane-text"), line = page.getByTestId("pane-line");
  const answered = (status: number): number => reads.statuses.filter((one) => one === status).length;
  await expect(line).toHaveCount(0);
  const before = await text.textContent();
  expect(before ?? "", "the pane's text before any refusal").not.toBe("");

  // A host out of reach: hera's reason, and the last text.
  const endUnreachable = await refuse(page, "GET", "/pane", UNREACHABLE.status, UNREACHABLE.code, UNREACHABLE.line);
  try {
    await expect(line).toHaveText(UNREACHABLE.line, { timeout: REFUSED_WAIT_MS });
    await expect.poll(() => answered(UNREACHABLE.status), { message: "the reads refused for the host", timeout: REFUSED_WAIT_MS }).toBeGreaterThanOrEqual(2);
    await expect(line).toHaveText(UNREACHABLE.line);
    expect(await text.textContent(), "the pane's text under the refusal").toBe(before);
  } finally {
    await endUnreachable();
  }
  // hera's own answer again: the line goes with the first read that works.
  await expect(line).toHaveCount(0, { timeout: REFUSED_WAIT_MS });

  // hera pacing the reads: nothing that is shown changes, and no read begins inside the wait.
  const endPacing = await refuse(page, "GET", "/pane", PACED.status, PACED.code, PACED.line, { retry_after_s: PACED.retry_after_s });
  let liftedAt = 0;
  try {
    await expect.poll(() => answered(PACED.status), { message: "the reads refused for their pace", timeout: REFUSED_WAIT_MS }).toBeGreaterThanOrEqual(REFUSED_READS);
    await expect(line, "a paced read shows no line").toHaveCount(0);
    expect(await text.textContent(), "the pane's text under the pacing").toBe(before);
  } finally {
    await endPacing();
    liftedAt = reads.statuses.length;
  }
  // The pane reads one at a time, so the nth answer is the nth request's: after each paced answer, when the next read began.
  const early: string[] = [];
  reads.statuses.forEach((status, at) => {
    const began = reads.times[at], next = reads.times[at + 1];
    if (status !== PACED.status || began === undefined || next === undefined) return;
    if (next - began < PACED.retry_after_s * 1_000 - PACE_ROOM_MS) early.push("read " + String(at + 1) + " began " + String(next - began) + " ms after the paced one before it");
  });
  expect(early, "the reads begun inside the 2 s that a refusal named, of the times " + reads.times.join(", ")).toEqual([]);

  // No route answers for hera now: the pane is read again, and shows its text.
  await expect.poll(() => reads.statuses.slice(liftedAt).includes(200), { message: "a read of the pane that hera served, once the route ended", timeout: READS_AGAIN_MS }).toBe(true);
  await expect(text).not.toBeEmpty();
  await expect(line).toHaveCount(0);
  // The browser wrote a line for each refusal that the test staged, and for nothing else.
  await takeStaged(guard, UNAVAILABLE_LINE, answered(UNREACHABLE.status));
  await takeStaged(guard, TOO_MANY_LINE, answered(PACED.status));
});

// D.32. A diff past its cap says so: the review that the page reads is the wire sample `router` with its first
// file's `diff_truncated` true (by `alter`, as e2e/review.spec.ts draws the sample), and that file reads the line.
test("aDiffPastItsCapSaysSo", async ({ page }) => {
  const sample = objectOf(JSON.parse(fixture("router")));
  const files: unknown = sample["files"];
  if (!Array.isArray(files) || files.length === 0) throw new Error("the sample router lists no files");
  const review = { ...sample, files: files.map((file: unknown, at) => (at === 0 ? { ...objectOf(file), diff_truncated: true } : file)) };
  const end = await alter(page, REVIEW_READ, () => review);
  try {
    await openStream(page);
    await openHealth(page);
    await page.getByTestId("review-open").click();
    await expect(page.getByTestId("review")).toBeVisible();
    await expect(page.getByTestId("review-file")).toHaveCount(files.length, { timeout: REVIEW_WAIT_MS });
    const truncated = page.getByTestId("review-truncated");
    await expect(truncated).toHaveCount(1);
    await expect(truncated).toHaveText(diffTruncated);
    expect(diffTruncated).toBe("Diff truncated at 256 KiB");
    await expect(page.getByTestId("review-file").first().getByTestId("review-truncated")).toHaveCount(1);
  } finally {
    await end();
  }
});

// G2C.10, G2C.12, the page's half. The freshness line says what the notifier says: each sync of the page is
// hera's own with the notifier of its health in one of three states (by `alter`), and the line reads the segment
// that src/core/lines.ts composes for it: down, with since when; limited to summaries, 300 of 500; and limited to
// health notices, 450 of 500. A sync's health is replaced by the first frame of the stream that follows it, so the
// stream's opening is held unanswered meanwhile, and the line reads the segments beside `Offline`.
test("theFreshnessLineSaysWhatTheNotifierSays", async ({ page }) => {
  await openStream(page);
  const line = page.getByTestId("freshness");
  const zone = await page.evaluate(() => new Intl.DateTimeFormat().resolvedOptions().timeZone);
  const since = formatWireTime(Date.now()), sinceMs = parseWireTime(since);
  if (sinceMs === null) throw new Error("the wire time that the test made is none");
  const limited = (mode: string, sent: number, limit: number): string => {
    const text = notificationsLimited(mode, sent, limit);
    if (text === null) throw new Error("no segment is composed for the mode " + mode);
    return text;
  };
  const stages: readonly (readonly [Record<string, unknown>, string])[] = [
    [{ state: "down", since, sent_today: 0, limit: 500, mode: "normal" }, notificationsDown(hm(sinceMs, zone))],
    [{ state: "ok", since: null, sent_today: 300, limit: 500, mode: "summaries" }, limited("summaries", 300, 500)],
    [{ state: "ok", since: null, sent_today: 450, limit: 500, mode: "health_only" }, limited("health_only", 450, 500)],
  ];
  // The three segments, as C10.2 words them.
  expect(stages.map(([, text]) => text)).toEqual([
    expect.stringMatching(/^Notifications down since \d\d:\d\d$/),
    "Notifications limited to summaries: 300 of 500 today",
    "Notifications limited to health notices: 450 of 500 today",
  ]);

  // The line's segments, each as its words: a segment after the first is drawn with the joint before it (freshnessParts of src/core/stream/freshness.ts).
  const segments = async (): Promise<string[]> => (await line.locator(".freshness-seg").allTextContents()).map((part) => (part.startsWith(JOINT) ? part.slice(JOINT.length) : part));
  let staged: Record<string, unknown> = {};
  const endSyncs = await alter(page, SYNCS, (answer) => {
    const sync = objectOf(answer), health = objectOf(sync["health"]), heras: unknown = health["notifier"];
    return { ...sync, health: { ...health, notifier: { ...(typeof heras === "object" && heras !== null ? objectOf(heras) : {}), ...staged } } };
  });
  const held = (): undefined => undefined;
  await page.route(STREAMS, held);
  try {
    for (const [notifier, text] of stages) {
      staged = notifier;
      await syncedAnew(page);
      await expect.poll(segments, { message: "the segments of the line, with: " + text, timeout: LIVE_WAIT_MS }).toContain(text);
      // And no segment of the notifier's beside it: the line says one thing of the notifications.
      expect((await segments()).filter((segment) => segment.startsWith("Notifications "))).toEqual([text]);
    }
  } finally {
    await endSyncs();
    await page.unroute(STREAMS, held);
    await syncedAnew(page);
    await live(page);
  }
  await expect(line).not.toContainText("Notifications limited");
});

// 2B.3's log, G2B.2. hera's log reads only the rows on screen, and none twice in a minute: the Fleet is left
// untouched for 130 s, and every line `fleet.said_read` that hera wrote meanwhile names a session whose row stood
// on screen, and no session's lines closer together than hera's floor of 60 s leaves them, a line being written
// where a read ended: each floor between two lines of a session, less one read's time limit and a second
// (READ_FLOOR_MS). The rows are noted from the page's first document on, and the time once the Fleet is drawn
// with a row's last line.
test("herasLogReadsOnlyTheRowsOnScreenAndNoneTwiceInAMinute", async ({ page }, info) => {
  test.skip(phone(info.project.name), "the desktop projects: one reading of hera's log for an engine");
  test.setTimeout(LOG_TEST_MS);
  await page.addInitScript(noteRowsOnScreen, ROWS_SEEN);
  await openFleet(page);
  await expect(page.getByTestId("session-last").first(), "a row's last line").toBeVisible({ timeout: LIVE_WAIT_MS });
  const since = Date.now();
  await page.waitForTimeout(UNTOUCHED_MS);
  const seen = await rowsEverOnScreen(page);
  expect(seen.length, "the session rows that stood on screen").toBeGreaterThan(0);

  const reads = logEvents(SAID_READ, since).map((entry) => ({ session: String(entry.session), remote: entry.host !== HERA, at: Date.parse(String(entry.at)) }));
  expect(reads.length, "hera's reads of a last response since the Fleet was drawn").toBeGreaterThan(0);
  expect([...new Set(reads.map((entry) => entry.session).filter((session) => !seen.includes(session)))], "the sessions that hera read whose row was never on screen").toEqual([]);
  const soon: string[] = [], ended = new Map<string, number[]>();
  for (const entry of reads) {
    const earlier = ended.get(entry.session) ?? [], limit = READ_LIMIT_MS[entry.remote ? "remote" : "hera"];
    earlier.forEach((before, place) => {
      // As many floors lie between the two lines as there are reads from the earlier one to this.
      const floors = earlier.length - place, apart = floors * READ_FLOOR_MS - limit - CLOCKS_MS;
      if (entry.at - before < apart) soon.push(entry.session + ": the line " + String(floors) + " after another stands " + String(entry.at - before) + " ms after it, under " + String(apart));
    });
    ended.set(entry.session, [...earlier, entry.at]);
  }
  expect(soon, "the sessions whose reads ended closer together in hera's log than its floor of 60 s allows").toEqual([]);
});

// The marker typed into `field`, key by key, and left there: the field holds it.
async function typeInto(field: Locator): Promise<void> {
  await field.click();
  await field.pressSequentially(MARKER);
  await expect(field).toHaveValue(MARKER);
}

// A device of the test's own in the profile that `open` opens: its context, its page at the stream, live, and its
// id. A pairing that fails closes the context.
async function ownProfile(open: () => Promise<BrowserContext>): Promise<{ context: BrowserContext; page: Page; deviceId: string }> {
  const context = await open();
  try {
    const paired = await pairIn(context, uniqueName("kept"));
    await openStream(paired.page);
    return { context, page: paired.page, deviceId: paired.deviceId };
  } catch (error) {
    await context.close();
    throw error;
  }
}

// W5's X16, which is no runbook row: what the browser itself keeps of a field's words, measured. A persistent
// Chromium profile on a directory of the test's own, paired; the marker is typed into each text field of the app
// and left there, none of it sent: the palette's field, the Reply's sheet of dev-menu's question, the History's
// search, the composer of dev-positron's chat, the Fleet's search, and the field of a new quick reply, which is
// then added, so that the store keeps it as John's setting. The context is closed, and every file under the
// profile's directory is read as bytes. The page's own database holds the marker where the design has it kept
// (7.3), in the settings and as the draft of the Reply on a personal item, and in no other record; and no file
// outside that database holds it: one that does is a finding, named by its path under the profile. What this
// measures is the headless Chromium that Playwright drives, whose profile was seen to hold no file of a session's
// restore and no database of saved form entries at all (2026-11-26: 67 files, the marker in the one log of the
// page's own IndexedDB): what a desktop Chrome or a phone's browser keeps for its own tab restore is not shown by
// it, and stays a look of John's.
test("noFieldsWordsAreKeptByTheBrowser", async ({ playwright }, info) => {
  test.skip(info.project.name !== "chromium-desktop", "chromium-desktop alone: a Chromium profile's files");
  test.setTimeout(FLEET_TEST_MS);
  openForm(MENU);
  const env = readEnv(), profiles = join(env.stateDir, "e2e-browsers");
  mkdirSync(profiles, { recursive: true, mode: 0o700 });
  const directory = mkdtempSync(join(profiles, "kept-"));
  let deviceId: string | null = null;
  try {
    const own = await ownProfile(() => playwright.chromium.launchPersistentContext(directory, {
      headless: true, baseURL: env.origin, viewport: info.project.use.viewport ?? null, hasTouch: false, serviceWorkers: "block",
    }));
    deviceId = own.deviceId;
    const { context, page } = own;
    const seen = watch(context);
    try {
      // The palette, over the stream: typed into and shut, nothing taken.
      await page.waitForTimeout(HAND_MS);
      await page.keyboard.press("Meta+k");
      await typeInto(page.getByTestId("palette-field"));
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("palette")).toHaveCount(0);

      // The Reply's sheet of dev-menu's question: typed into and cancelled.
      const menu = await openItem(page, MENU);
      await page.getByTestId("escape-reply").click();
      await expect(page.getByTestId("sheet")).toHaveAttribute("data-sheet", "reply");
      await typeInto(page.getByTestId("sheet-text"));
      await page.getByTestId("sheet-cancel").click();
      await expect(page.getByTestId("sheet")).toHaveCount(0);

      // The History's search.
      await openHistory(page);
      await typeInto(page.getByTestId("history-search"));
      await expect(page.getByTestId("history-progress")).toHaveCount(0, { timeout: REVIEW_WAIT_MS });

      // The composer of a Positron session's chat, opened from its detail on the Fleet with nothing typed by hera.
      await page.getByTestId("nav-fleet").click();
      await expect(page.getByTestId("fleet-header")).toContainText("hera ", { timeout: LIVE_WAIT_MS });
      await openSession(page, POSITRON);
      await page.getByTestId("detail-chat").click();
      await expect(page.locator('[data-testid="chat"][data-listed="true"]')).toBeVisible({ timeout: WRITE_WAIT_MS });
      await expect(page.getByTestId("chat")).toHaveAttribute("data-positron", "true");
      await typeInto(page.getByTestId("composer"));

      // The Fleet's search.
      await page.getByTestId("nav-fleet").click();
      await typeInto(page.getByTestId("fleet-search"));

      // The quick replies' editor: the one word that is saved, as the setting it is.
      await openSettings(page);
      await typeInto(page.getByTestId("reply-new"));
      await page.getByTestId("reply-add").click();
      await expect(page.getByTestId("reply-field")).toHaveValue(MARKER);
      // What the page's own database holds of the marker is what the design has it keep (7.3): the quick reply, in
      // John's settings, and the draft of the Reply on a personal item. Of the composer of a Positron chat it holds nothing.
      await expect.poll(async () => recordsHolding(await dump(page), MARKER), "the records of the page's database that hold the marker")
        .toEqual(["drafts/draft:" + menu, "settings/settings"]);
      // Nothing of it was sent: no write that the page made carried the marker, and none waits in its outbox.
      expect([...seen.bodies("POST", ""), ...seen.bodies("PUT", "")].filter((body) => JSON.stringify(body ?? null).includes(MARKER)), "the writes that carried the marker to hera")
        .toEqual([]);
      expect(JSON.parse(await dump(page)), "the page's outbox").toMatchObject({ stores: { outbox: [] } });
    } finally {
      await context.close();
    }

    const found = filesHolding(directory, MARKER);
    const inTheStore = (path: string): boolean => path.split(sep).includes(STORE_DIR);
    expect(found.unread, "the files of the profile that could not be read").toEqual([]);
    expect(found.holders.filter((path) => !inTheStore(path)), "the files of the browser's own, under the profile, that hold a field's words").toEqual([]);
    // The search is not blind: what the page itself keeps stands in the files of its own database.
    expect(found.holders.filter(inTheStore).length, "the files of the page's database that hold the marker").toBeGreaterThan(0);
  } finally {
    rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    if (deviceId !== null) revoke(deviceId);
  }
});
