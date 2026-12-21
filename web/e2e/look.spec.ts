// The look's shared assertions on the shell and on the pairing screen (the
// look-and-feel addendum, 10.2; the look plan's Review Focus 1, 3 and 4), in
// the four projects: what only a browser can say of the app's own screens.
// A page left alone asks for nothing but its stream; no width scrolls the
// page; the one navigation is laid out three ways and never moved; the
// current root is named, and the focus goes to its heading only when wide;
// the title, the badge and the counts agree, and a badge is read with its
// unit; the shell meets the floors of contrast in both themes; a stored theme
// is on the root before anything is drawn, and the metas follow the choice;
// the stores hold what the design lists; the policy admits the one write of
// the CSSOM; the cover is opaque and over everything; the focus survives the
// freshness line's tick; a fault of the page's own, raised while hera is
// heard, has the line say to reload where `Live` would stand (case 45 of the
// reviews' list, by the parity pass's Task 33); and the console holds nothing
// a test did not provoke.
// And the screenshot matrix (10.2): the table of e2e/screenshots/README.md
// names a shot for every screen of the app, for the two steps of the pairing,
// for the gallery and for each of its page states; with INBOX_SHOTS=1 each is
// opened and drawn into the four files that its row links to, for the eye.
//
// The screens are the table SCREENS of e2e/support/look.ts, to which a task
// that adds a screen adds its row (the addendum, 12.2, rule 11): the five
// roots and the router review, and, since the parity pass, an item, a chat,
// a session's detail, a steward's, a topic, a pane, the inspector, the key
// map's sheet and the palette. A test that opens every screen opens the
// rows its project can show (screensFor): a phone project has no inspector,
// and a run without the fixture fleet none of the rows of its sessions. Of
// those tests the four that stay on no row for a tick of the page bring
// each row to rest before they read it and leave it (atRest of
// support/look.ts, as the sweeps of parity.spec.ts do): a row left sooner
// is left by a load that falls on the row's first read, which WebKit
// refuses with a line of its own. The fifth leaves each row alone for 30 s.
// Each test stands alone, on a new page of the worker's paired profile, or
// on the unpaired screen of a profile of its own (`fresh`). What a test runs
// in the page is a plain function given to page.evaluate, and nothing of
// src/.
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { BrowserContext, Page } from "@playwright/test";
import { ROW_FETCH_PACE_MS } from "../src/core/positron/rowFetch";
import { READY_WAIT_MS } from "../src/core/stream/stable";
import { fixture } from "../test/support/node";
import { expect, FORBIDDEN_LINE, historyPaced, LIVE_WAIT_MS, NOT_FOUND_LINE, paced, pairCode, pairIn, takeLines, takeViolations, test } from "./fixtures";
import type { Guard } from "./fixtures";
import { syncNow, takeSettingsReports } from "./support/appPage";
import { readEnv } from "./support/env";
import { unregistered } from "./support/bundle";
import { digestOf, objectOf } from "./support/digest";
import { galleryStates, openGallery } from "./support/gallery";
import { startPair, uniqueName } from "./support/gateway";
import {
  atRest, backgroundAlpha, BOUNDARY_FLOOR, consoleIs, contrast, cssomAdmitted, drawn, fits, focusKept, idle, leastTarget, phone, ring, screen, SCREENS, screensFor, setTheme, shoot,
  shooting, shotFile, SHOT_REFUSAL, SHOT_THEMES, SHOT_WINDOWS, SHOTS_DIR, stores,
} from "./support/look";
import { join as joined, live, longStream, member, ofOpenItems, openStream, ROW_WAIT_MS, SELECT_REPORT } from "./support/page";
import { armFaults, provokeFault } from "./support/parity";

// The five entries of the one navigation, in their order: each one's test id, the path it leads to and the label it shows.
const ENTRIES: readonly { testid: string; path: string; label: string }[] = [
  { testid: "nav-stream", path: "/stream", label: "Inbox" },
  { testid: "nav-history", path: "/history", label: "Read" },
  { testid: "nav-fleet", path: "/fleet", label: "Fleet" },
  { testid: "nav-health", path: "/health", label: "Health" },
  { testid: "nav-settings", path: "/settings", label: "Settings" },
];
// The entry of them that shows the History.
const HISTORY_ENTRY = "nav-history";
// The item's route as this spec asks for it: under a tag in form that names no item. The page asks hera for the
// item of the tag, hera answers 404, and the page shows the stream in the route's place, with its line (D14).
const NO_SUCH_ITEM = "/item/0000000000000000";
// The stream's line for a link that opens no item.
const NO_ITEM_LINE = "No item for that link.";
// The two routes that are no root's, each path with the name the page gives it (`data-route`).
const OTHER_ROUTES: readonly (readonly [string, string])[] = [[NO_SUCH_ITEM, "item"], ["/pair", "pair"]];

// How long a page is left alone, in seconds (10.2).
const IDLE_S = 30;
// The page's tick: `TICK_MS` of src/main.tsx, which the entry keeps to itself.
const PAGE_TICK_MS = 1_000;
// How long a page that has gone live is given before it is left alone: the one read by which the stream's rows
// fetch their Positron text. A withheld Positron row inside the list's box is read once, at the session's first
// tick after `live` (GET /v1/items?ids=), and no sooner than the rows' own pace after a read before it
// (ROW_FETCH_PACE_MS): so the pace and two ticks. A run's fleet holds such a row whenever a spec before this one
// left it there, as chat-positron.spec.ts leaves dev-positron's chat. It is one read and no poll: a page that
// asks again after it still fails, nothing being allowed while the page is left alone.
const ROWS_TEXT_MS = ROW_FETCH_PACE_MS + 2 * PAGE_TICK_MS;
// What a test that opens every row of its project is given for each row: a row of the later screens is opened as
// John opens it, by a load of the stream, the navigation, a row and a control, and each of those has its own wait.
const ROW_MS = 30_000;

const THEMES = ["light", "dark"] as const;
// The page's background in each theme, as an engine computes it, and the two values the index gives the theme-color metas.
const BACKGROUND = { light: "rgb(245, 245, 242)", dark: "rgb(21, 23, 26)" } as const;
const SYSTEM_METAS = ["#f5f5f2", "#15171a"];

// What the Inbox entry's badge counts, read out after its digits (C11.12; CC-139: the rows the Inbox lists).
const BADGE_UNIT = "waiting";

// What a test plants on the window: a mark that a load of the page would lose, and the theme the root had at the mount.
const MARK = "inboxLookMark";
const AT_MOUNT = "inboxLookThemeAtMount";

// The sync and the stream, among the requests of a page.
const SYNC = (url: URL): boolean => url.pathname === "/v1/sync";
const STREAM = (url: URL): boolean => url.pathname === "/v1/stream";

// Settings draws one select, the full swipe's, and WebKit reports each select
// it draws as a style of the engine's own making (support/appPage.ts,
// takeSettingsReports). So each test below that draws Settings says how
// often it drew it, and takes exactly those reports out of the guard: a
// report of anything else, and one more or fewer of these, still fails it.
// A window that goes through the five widths and back draws Settings once,
// as it was opened: it stands in the frame's own detail pane, in the one
// column under 700 and beside the list from there, and that pane has one
// key in every layout (the whole-branch review's U2). Before the key it was
// drawn anew at each crossing of 700, twice in such a sweep, in the phones'
// projects as in the desktops' (seen 2026-11-22).

// One test of this spec counts the cache that the page's own worker opens
// (theStoresHoldExactlyWhatTheSpecLists), and Playwright takes an option of
// the worker's scope for a whole file only: so the spec runs on profiles
// whose pages may register the worker, and a test of it that answers the
// page's own requests loads the page with no worker over it first (loadedAnew).
test.use({ pageWorker: "allow" });

// The pairing screen: a new page of an unpaired profile, once it says that the browser is not paired.
async function pairingScreen(fresh: BrowserContext): Promise<Page> {
  const page = await fresh.newPage();
  await paced(page);
  await page.goto("/");
  await expect(page.getByTestId("unpaired")).toBeVisible();
  return page;
}

// The page's window at `width`, its height kept, once the app's root names `layout`.
async function widened(page: Page, width: number, layout: string): Promise<void> {
  const whole = page.viewportSize();
  if (whole === null) throw new Error("the project gives no viewport");
  await page.setViewportSize({ width, height: whole.height });
  await expect(page.getByTestId("app")).toHaveAttribute("data-layout", layout);
}

interface Box { top: number; bottom: number; left: number; right: number; width: number; height: number }

interface Laid {
  window: [number, number];
  nav: Box;
  entries: { box: Box; icon: Box; label: Box }[];
  // Whether the brand, its mark and its name are each displayed.
  brand: boolean;
  mark: boolean;
  name: boolean;
  sidebar: Box | null;
  // How many nav elements the document holds, and whether `noted` is the first child of the app's root.
  navs: number;
  first: boolean;
}

// In the page: how the navigation `noted` is laid out now.
function laidOut(noted: Element): Laid {
  const box = (element: Element): Box => {
    const rect = element.getBoundingClientRect();
    return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, width: rect.width, height: rect.height };
  };
  // An element that is not displayed, by itself or by what holds it, has no box at all.
  const displayed = (selector: string): boolean => (noted.querySelector(selector)?.getClientRects().length ?? 0) > 0;
  const inside = (entry: Element, selector: string): Box => {
    const found = entry.querySelector(selector);
    if (found === null) throw new Error("an entry of the navigation holds no " + selector);
    return box(found);
  };
  const sidebar = document.querySelector('[data-testid="sidebar"]');
  return {
    window: [window.innerWidth, window.innerHeight],
    nav: box(noted),
    entries: [...noted.querySelectorAll(".nav-entry")].map((entry) => ({ box: box(entry), icon: inside(entry, ".icon"), label: inside(entry, ".nav-label") })),
    brand: displayed('[data-testid="brand"]'),
    mark: displayed('[data-testid="brand"] .icon'),
    name: displayed(".nav-brand-name"),
    sidebar: sidebar === null ? null : box(sidebar),
    navs: document.querySelectorAll("nav").length,
    first: document.querySelector('[data-testid="app"]')?.firstElementChild === noted,
  };
}

// In the page: where the document, the body and every scroller of a pane stand, down and across.
function scrolled(): number[] {
  const at = [document.documentElement, document.body, ...document.querySelectorAll(".scroll")];
  return at.flatMap((element) => [element.scrollTop, element.scrollLeft]);
}

// In the page: the record under `p.key` of the store `p.store` of the
// database `inbox`, as it is kept now; null where there is none. The database
// is opened as it stands: an opening that would make or change it is given up.
async function keptRecord(p: { store: string; key: string }): Promise<unknown> {
  const db = await new Promise<IDBDatabase>((opened, failed) => {
    const request = indexedDB.open("inbox");
    request.onupgradeneeded = () => { request.transaction?.abort(); };
    request.onsuccess = () => { opened(request.result); };
    request.onerror = () => { failed(request.error ?? new Error("the database could not be opened")); };
  });
  try {
    return await new Promise<unknown>((done, failed) => {
      const request: IDBRequest<unknown> = db.transaction(p.store).objectStore(p.store).get(p.key);
      request.onsuccess = () => { done(request.result ?? null); };
      request.onerror = () => { failed(request.error ?? new Error("the store could not be read")); };
    });
  } finally {
    db.close();
  }
}

// The theme that the store's settings hold now; nothing where no settings are kept.
async function keptTheme(page: Page): Promise<unknown> {
  return member(await page.evaluate(keptRecord, { store: "settings", key: "settings" }), "theme");
}

// The `unread` and the `badge` of the counts that the store's cache holds now: those of the page's last sync.
async function keptCounts(page: Page): Promise<{ unread: unknown; badge: unknown }> {
  const counts = await page.evaluate(keptRecord, { store: "cache", key: "counts" });
  return { unread: member(counts, "unread"), badge: member(counts, "badge") };
}

// On Settings: the choice `theme` pressed, and awaited until its button says so and the store's record holds it.
async function choose(page: Page, theme: "system" | "light" | "dark"): Promise<void> {
  const button = page.getByTestId("theme-" + theme);
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => keptTheme(page), "the theme that the store's record holds").toBe(theme);
}

interface Themed { attribute: string | null; pressed: (string | null)[]; metas: string[]; background: string }

// In the page: the root's theme, the choices that say they are pressed, the two metas' contents and the root's own background.
function themed(): Themed {
  return {
    attribute: document.documentElement.getAttribute("data-theme"),
    pressed: [...document.querySelectorAll('[data-testid="theme-setting"] [aria-pressed="true"]')].map((button) => button.getAttribute("data-testid")),
    metas: [...document.querySelectorAll('meta[name="theme-color"]')].map((meta) => meta.getAttribute("content") ?? ""),
    background: getComputedStyle(document.documentElement).backgroundColor,
  };
}

// From now on every opening of the page's stream waits, unanswered. The
// stream's first frame is hera's own counts, which would take the place of a
// sync's: while the stream waits, the page's counts are those of its last sync.
async function holdStream(page: Page): Promise<void> {
  await page.route(STREAM, () => undefined);
}

// The gallery opened in a page with no service worker over it. The gallery's
// files are handed to the page by a test's routes (support/gallery.ts), and
// the worker answers a controlled page's requests for `/assets/` itself: by
// its cache, and for a file that is not there by asking the gateway, which
// has no file of the gallery's (seen in Chromium, where the gallery's sheet
// then came as hera's 404). So the worker's registration is removed first,
// in the page as it stands, which is a page of the origin; the app's own
// start registers the worker anew at its next load.
async function galleryWithoutWorker(page: Page, options?: Parameters<typeof openGallery>[1]): Promise<void> {
  // By the helper that also keeps the document from registering after the removal (`unregistered` of support/bundle.ts):
  // a page whose start registers its worker a moment after a bare removal would bring the registration back.
  await page.evaluate(unregistered);
  await openGallery(page, options);
}

// The page loaded again with no service worker over it, so that the routes
// of the test stand over its requests: WebKit passes the requests of a page
// that a worker controls by a test's routes, though the worker listens for
// none. The worker's registration is removed first, and the page that loads
// then is controlled by none; its own start registers the worker anew, for
// the load after it, so this is done before each load that a route is to answer.
async function loadedAnew(page: Page): Promise<void> {
  // By the helper that also keeps the document from registering after the removal (`unregistered` of support/bundle.ts):
  // a page whose start registers its worker a moment after a bare removal would bring the registration back.
  await page.evaluate(unregistered);
  await paced(page);
  await page.reload();
}

// From now on every answer to a sync of the page is hera's own, with its
// counts' `unread` and `badge` replaced. An answer that is no sync's page, a refusal, is passed on as it is.
async function replaceCounts(page: Page, counts: { unread: number; badge: number }): Promise<void> {
  await page.unroute(SYNC);
  await page.route(SYNC, async (route) => {
    const response = await route.fetch();
    const body: unknown = response.status() === 200 ? await response.json() : null;
    if (typeof body !== "object" || body === null) {
      await route.fulfill({ response });
      return;
    }
    const had: unknown = Reflect.get(body, "counts");
    await route.fulfill({ response, json: { ...body, counts: { ...(typeof had === "object" ? had : null), ...counts } } });
  });
}

// The page loaded again, and awaited until its sync is made and kept with those counts.
async function syncedWith(page: Page, counts: { unread: number; badge: number }): Promise<void> {
  await loadedAnew(page);
  await expect.poll(() => keptCounts(page), "the counts of the page's last sync, as the store keeps them").toEqual(counts);
}

// The page as hera would have it: nothing of it is answered by the test any
// more, and it is loaded again, so that its sync keeps hera's own counts.
async function unheld(page: Page): Promise<void> {
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await paced(page);
  await page.reload();
  await live(page);
}

// The focus moved by the keyboard until `testid` has it. Tab moves it; where
// an engine passes a link over on Tab, as WebKit does on a Mac, it reaches one
// with the Option key held. Each key is pressed as often as the page has
// controls that take the focus, and once more: the stream's rows have their
// own buttons, so the way round a page is as long as its list.
async function tabTo(page: Page, testid: string): Promise<void> {
  const focused = (): Promise<string | null> => page.evaluate(() => document.activeElement?.getAttribute("data-testid") ?? null);
  const stops = await page.locator("a[href], button, input, select, textarea, [tabindex]").count();
  for (const key of ["Tab", "Alt+Tab"]) {
    for (let presses = 0; presses <= stops; presses += 1) {
      if (await focused() === testid) return;
      await page.keyboard.press(key);
    }
  }
  expect(await focused(), "what the keyboard brought the focus to").toBe(testid);
}

test("anIdlePageAsksOnlyForItsStream", async ({ page, guard, browserName }, info) => {
  // A screen that polls is no quiet one: its own test names its reads to idle.
  const quiet = screensFor(info.project.name).filter((one) => one.quiet);
  // Each screen is left alone for its 30 s, after a load that is paced and awaited until it is live, and after the
  // one read of its rows' Positron text that such a load may make (ROWS_TEXT_MS): the test's time is counted from
  // the rows it idles.
  test.setTimeout(quiet.length * (IDLE_S * 1_000 + LIVE_WAIT_MS + ROWS_TEXT_MS) + 60_000);
  const left: string[] = [];
  for (const one of quiet) {
    await one.open(page);
    await live(page);
    await page.waitForTimeout(ROWS_TEXT_MS);
    await idle(page, IDLE_S);
    left.push(one.name);
  }
  // Four of the five roots are quiet, each of them, and the router review over Health: the History and the review
  // each read once, as they are shown, and their rows are ready only after that read. So are an item's screen and
  // a chat's, each of which reads once as it is shown, and the two sheets over the stream, of which the palette
  // asks for the fleet's snapshot once, as it opens. The Fleet is not quiet: it reads its snapshot and its rows'
  // lines while it is shown, and the dashboard's own run names those reads to `idle`; and neither is a side screen
  // over it, a pane or the inspector, each of which reads on while it stands (the rows of SCREENS say what).
  // The rows that were left alone, in the table's order: an item and a chat only where the run has the fixture fleet.
  const ofTheFleet = readEnv().fleet ? ["item", "chat"] : [];
  expect(left).toEqual(["stream", "history", "health", "review", ...ofTheFleet, "keys", "palette", "settings"]);
  await takeSettingsReports(guard, browserName, 1);
});

test("noWidthScrollsThePage", async ({ page, fresh, guard, browserName }, info) => {
  const rows = screensFor(info.project.name);
  test.setTimeout(rows.length * ROW_MS + 60_000);
  for (const one of rows) {
    await one.open(page);
    await atRest(page, one.name);
    await fits(page);
  }
  await fits(await pairingScreen(fresh));
  // Settings as it was opened, and never anew: its pane is the frame's own detail pane, which has one key in every layout
  // (src/ui/Frame.tsx; the whole-branch review's U2), so its screen is the one that stood through the five widths and back.
  // Before that key it was made anew each of the two times its window crossed 700, and this count was 3.
  await takeSettingsReports(guard, browserName, 1);
});

test("theOneNavigationIsLaidOutThreeWaysAndNeverMoved", async ({ page }) => {
  await screen("stream").open(page);
  const noted = await page.getByTestId("nav").elementHandle();
  if (noted === null) throw new Error("the page has no navigation");
  try {
    // Under 700: a bar across the foot, with no brand.
    await widened(page, 390, "one");
    const bar = await page.evaluate(laidOut, noted);
    expect([bar.nav.left, bar.nav.width, bar.nav.bottom]).toEqual([0, bar.window[0], bar.window[1]]);
    expect(bar.entries).toHaveLength(5);
    for (const entry of bar.entries) expect(entry.box.height).toBeGreaterThanOrEqual(52);
    expect(bar.brand).toBe(false);
    expect([bar.navs, bar.first]).toEqual([1, true]);

    // From 700: a rail at the left, the mark over its entries and no name.
    await widened(page, 800, "two");
    const rail = await page.evaluate(laidOut, noted);
    expect([rail.nav.left, rail.nav.top, rail.nav.width, rail.nav.height]).toEqual([0, 0, 76, rail.window[1]]);
    expect(rail.entries).toHaveLength(5);
    for (const entry of rail.entries) expect(entry.box.height).toBeGreaterThanOrEqual(56);
    expect([rail.mark, rail.name]).toEqual([true, false]);
    expect([rail.navs, rail.first]).toEqual([1, true]);

    // From 1,100: the head of the sidebar, with the pane sidebar under it, each entry one line, and the brand's name.
    await widened(page, 1200, "three");
    const least = await leastTarget(page);
    const head = await page.evaluate(laidOut, noted);
    expect([head.nav.left, head.nav.top, head.nav.width]).toEqual([0, 0, 160]);
    expect(head.sidebar).not.toBeNull();
    expect([head.sidebar?.left, head.sidebar?.top, head.sidebar?.width, head.sidebar?.bottom]).toEqual([0, head.nav.bottom, 160, head.window[1]]);
    expect(head.entries).toHaveLength(5);
    for (const entry of head.entries) {
      // An entry there is a control's least height, which follows the pointer (--control-min).
      expect(entry.box.height).toBe(least);
      // The icon, and after it the label, the two on one line.
      expect(entry.label.left).toBeGreaterThanOrEqual(entry.icon.right);
      expect(entry.label.top).toBeLessThan(entry.icon.bottom);
      expect(entry.icon.top).toBeLessThan(entry.label.bottom);
    }
    expect([head.mark, head.name]).toEqual([true, true]);
    expect([head.navs, head.first]).toEqual([1, true]);
  } finally {
    await noted.dispose();
  }
});

test("theCurrentRootIsNamedAndFocusGoesToTheHeadingOnlyWhenWide", async ({ page, guard, browserName }, info) => {
  // From Settings, the last of the five, each entry in its order is a change of root.
  await screen("settings").open(page);
  await page.evaluate((name) => { Reflect.set(window, name, true); }, MARK);
  const title = page.locator("#root-title");
  for (const entry of ENTRIES) {
    // The History reads pages of hera's history as it is shown, on the device that this file's sweeps show it on: its showing waits its turn.
    if (entry.testid === HISTORY_ENTRY) await historyPaced(page);
    await page.getByTestId(entry.testid).click();
    // The heading's name: the stream's heading carries its counts after it.
    await expect(title.locator(".display")).toHaveText(entry.label);
    // It alone is the current one, the URL is its path, and nothing was loaded: the mark is still on the window.
    const current = await page.locator("nav [aria-current]").evaluateAll((all) => all.map((one) => [one.getAttribute("data-testid"), one.getAttribute("aria-current")]));
    expect(current, entry.testid).toEqual([[entry.testid, "page"]]);
    expect(new URL(page.url()).pathname).toBe(entry.path);
    expect(await page.evaluate((name) => Reflect.get(window, name) === true, MARK), entry.testid + ": the page was not loaded anew").toBe(true);
    if (phone(info.project.name)) {
      // In one column the focus is not moved to the heading.
      await page.evaluate(drawn);
      expect(await page.evaluate(() => document.activeElement?.id ?? ""), entry.testid).not.toBe("root-title");
    } else {
      // At 700 or wider the focus goes to the heading, and nothing is scrolled to bring it there.
      await expect(title, entry.testid).toBeFocused();
      const at = await page.evaluate(scrolled);
      expect(at.length, entry.testid).toBeGreaterThan(4);
      expect(at.every((offset) => offset === 0), entry.testid + ": no scroller moved").toBe(true);
    }
  }
  // Settings as the test began on it, and again as the last entry led back to it.
  await takeSettingsReports(guard, browserName, 2);
});

// The rows the Inbox lists, on its own screen: an item's row each, and no row of what was.
const LISTED = '[data-testid="stream"] [data-testid="row"][data-item]';
// The tab's icon, by its link.
const TAB_ICON = 'head link[rel="icon"]';

// Where a page's init script keeps what the page gives the app badge (`recordAppBadge`).
const APP_BADGE = "inboxE2eAppBadge";

// In the page, before its own script: the Badging API's two calls are the test's, in every engine, so that every
// project's page has an app badge to set, Firefox's among them, which has no such API, and no call reaches an engine's
// own; each count the page sets is kept in order, 0 for each clearing (`browserBadge` of src/ports.ts calls the one or
// the other). Nothing of the page's own code is changed.
function recordAppBadge(name: string): void {
  const given: (number | null)[] = [];
  Reflect.set(globalThis, name, given);
  Object.defineProperty(navigator, "setAppBadge", { configurable: true, value: (count?: number): Promise<void> => {
    given.push(typeof count === "number" ? count : null);
    return Promise.resolve();
  } });
  Object.defineProperty(navigator, "clearAppBadge", { configurable: true, value: (): Promise<void> => {
    given.push(0);
    return Promise.resolve();
  } });
}

// What the page now shown has given the app badge since it was loaded, in order.
async function appBadgeOf(page: Page): Promise<(number | null)[]> {
  const given: unknown = await page.evaluate((name) => Reflect.get(globalThis, name), APP_BADGE);
  return Array.isArray(given) ? given.map((one): number | null => (typeof one === "number" ? one : null)) : [];
}

// J126 (John, 2026-12-03, with a screenshot of an empty list under a badge of 1: "If the inbox is empty, there should
// be no content on the right and no badge"): the badge and the page's title are counted from the rows the Inbox
// lists, where they were hera's badge count, which counts an item answered and held, one that needs its terminal and
// what a steward says. So the three agree whatever hera counts: her counts are replaced on the way to the page, and
// the title and the badge say the number of the list's rows; and a device of the test's own, to which her syncs
// carry her counts and no item, and her list of the open items none either, which a newly paired device reads before
// its first sync (net/sync.ts), has the word alone for its title, and no badge.
// J250 (John, 2026-12-20: "it wasn't showing me a badge"; CC-224): and the app badge, the Dock's or a home screen's,
// is given the title's number too, never hera's: the list's rows on the one page, and none on the other.
test("theTitleTheBadgeAndTheCountsAgree", async ({ page, fresh }) => {
  const badge = page.getByTestId("nav-badge-stream");
  // Every load of the page from here on keeps what it gives the app badge.
  await page.addInitScript(recordAppBadge, APP_BADGE);
  await screen("stream").open(page);
  await holdStream(page);
  try {
    // The count of the list's rows, and neither hera's badge count nor her unread one, is the title's and the entry's.
    await replaceCounts(page, { unread: 44, badge: 9 });
    await syncedWith(page, { unread: 44, badge: 9 });
    await expect(page.locator(LISTED).first()).toBeVisible({ timeout: LIVE_WAIT_MS });
    // The rows are read once, as soon as the list draws one, and the title and the badge are held to that number:
    // nothing here waits for the three to come to agree. (Behind a file that left a declared poll of dev-positron
    // standing the title read `(4)` over three rows, on every project, 2026-12-18: a Positron item's row is kept
    // off the list for up to READY_WAIT_MS where its text does not come, src/core/stream/stable.ts, and the title
    // counted it meanwhile. That was audit-53's Q4(a), fixed the same day: no number counts a row before it is
    // drawn, which theNumbersCountAPositronRowFromTheFrameThatDrawsItAndNotBefore holds, below. No
    // such poll stands as this file begins: the fixtures put the fleet's prose sessions back before each spec
    // file, `proseBegan` of fixtures.ts; where hera does not come to list them so, this read fails, red and not green.)
    const listed = await page.locator(LISTED).count();
    expect([44, 9], "the fixture lists another number of rows than the two hera's counts were made to say").not.toContain(listed);
    await expect(page).toHaveTitle("(" + String(listed) + ") Inbox");                    // the count first (J224; `Inbox (n)` until then)
    await expect(badge).toHaveText(new RegExp("^" + String(listed) + " "));
    // And the tab's icon carries a count too, the page's own drawing (J228; src/ui/tabIcon.ts): which count, the device below says.
    await expect(page.locator(TAB_ICON)).toHaveAttribute("href", /^data:image\/png;base64,/);
    // And the app badge was given that number last, as the title was, and neither of hera's two at any time since the load (J250).
    await expect.poll(async () => (await appBadgeOf(page)).at(-1), "the number the app badge was given last").toBe(listed);
    const given = await appBadgeOf(page);
    expect(given.filter((count) => count === 44 || count === 9), "hera's numbers among what the app badge was given: " + JSON.stringify(given)).toEqual([]);
  } finally {
    await unheld(page);
  }

  // With no row to count the title is the word alone, and no badge is drawn, though hera counts nine.
  let emptied = 0;
  await fresh.route(SYNC, async (route) => {
    const response = await route.fetch();
    const body: unknown = response.status() === 200 ? await response.json() : null;
    if (typeof body !== "object" || body === null) {
      await route.fulfill({ response });
      return;
    }
    const had: unknown = Reflect.get(body, "counts");
    emptied += 1;
    await route.fulfill({ response, json: { ...body, events: [], counts: { ...(typeof had === "object" ? had : null), unread: 44, badge: 9 } } });
  });
  let listedNone = 0;
  await fresh.route(ofOpenItems, async (route) => {
    const response = await route.fetch();
    const body: unknown = response.status() === 200 ? await response.json() : null;
    if (typeof body !== "object" || body === null) {
      await route.fulfill({ response });
      return;
    }
    listedNone += 1;
    await route.fulfill({ response, json: { ...body, items: [] } });
  });
  // Every page of the device's own keeps what it gives the app badge too.
  await fresh.addInitScript(recordAppBadge, APP_BADGE);
  const { page: own } = await pairIn(fresh, uniqueName("look"));
  await openStream(own);
  await expect.poll(() => emptied, "the device's syncs, each answered with hera's counts made nine and with no item").toBeGreaterThan(0);
  expect(listedNone, "the device's reads of the open items, each answered with none").toBeGreaterThan(0);
  await expect(own.locator(LISTED)).toHaveCount(0);
  await expect(own).toHaveTitle("Inbox");
  // The tab's icon is the page's own, as served, though hera counts nine: its count is the title's, the list's rows, and never hers (J228).
  await expect(own.locator(TAB_ICON)).toHaveAttribute("href", "/icons/icon-192.png");
  await expect(own.getByTestId("nav-badge-stream")).toHaveCount(0);
  await expect(own.getByTestId("nav-stream")).not.toHaveAttribute("aria-describedby");
  // And the app badge was given none, though hera counts nine: each thing it was given is a clearing (J250; CC-224).
  const ownGiven = await appBadgeOf(own);
  expect(ownGiven.length, "the page gave the app badge nothing").toBeGreaterThan(0);
  expect(ownGiven.filter((count) => count !== 0), "what the app badge was given beside its clearing: " + JSON.stringify(ownGiven)).toEqual([]);
  // A badge set behind the page's back, as the worker sets it at a push while the page hears nothing, is put right at the page's next
  // sync: the title's number is given again as hera's counts are heard, though it has not changed.
  await own.evaluate((count) => navigator.setAppBadge(count), 7);
  expect((await appBadgeOf(own)).at(-1), "the test's own setting").toBe(7);
  await syncNow(own);
  await expect.poll(async () => (await appBadgeOf(own)).at(-1), "the number the app badge was given after the page's sync").toBe(0);
});

// What the numbers of one frame say beside the rows it draws: when it was read, by the page's clock; whether the list
// says that it gathers; how many rows of items the list draws, and whether the row of the test's Positron item is one
// of them, and drawn without its text; the number of the page's title, of the Inbox entry's badge and of the list's
// heading, 0 where one reads none; the sum of the numbers the sections' heads read; the questions' own, null
// where that head is not drawn; and what the tab's icon is, `own` for the page's icon as served and else a mark of
// the drawing its link names, the same for the same drawing.
interface NumbersFrame { t: number; gathering: boolean; rows: number; own: "none" | "withheld" | "whole"; title: number; badge: number; heading: number; heads: number;
  questions: number | null; icon: string }

// Where a page keeps those frames, and the moment its rows' text was first asked for.
const NUMBERS = "__lookNumbers";
const TEXT_ASKED = "__lookTextAsked";

// In the page, from its start: at every animation frame in which the Inbox's list is in the page, what its numbers
// say and what it draws, read in one turn, so that a frame is what was painted together.
function beginNumbers(at: { name: string; id: string }): void {
  const frames: NumbersFrame[] = [];
  Reflect.set(window, at.name, frames);
  const number = (text: string | null | undefined): number => {
    const found = /(\d+)/.exec(text ?? "");
    return found === null ? 0 : Number(found[1]);
  };
  // A mark of the address the icon's link names: thirty-two bits of it, as text.
  const mark = (address: string): string => {
    let sum = 0x811c9dc5;
    for (let at = 0; at < address.length; at += 1) sum = Math.imul(sum ^ address.charCodeAt(at), 0x01000193);
    return (sum >>> 0).toString(16);
  };
  const read = (): void => {
    const list = document.querySelector('[data-testid="stream"]');
    if (list !== null) {
      const address = document.querySelector('head link[rel="icon"]')?.getAttribute("href") ?? "";
      const rows = [...list.querySelectorAll('[data-testid="row"][data-item]')];
      const own = rows.find((row) => row.getAttribute("data-item") === at.id);
      const heads = [...list.querySelectorAll(".stream-list > li.run-head .run-head-count")];
      const questions = list.querySelector('[data-testid="section-questions"] .run-head-count');
      frames.push({
        t: Math.round(performance.now()), gathering: list.getAttribute("data-gathering") === "true", rows: rows.length,
        own: own === undefined ? "none" : own.getAttribute("data-withheld") === "true" ? "withheld" : "whole",
        title: number(/^\((\d+)\) /.exec(document.title)?.[1]), badge: number(document.querySelector('[data-testid="nav-badge-stream"]')?.textContent),
        heading: number(document.querySelector('[data-testid="stream-title"]')?.textContent), heads: heads.reduce((sum, one) => sum + number(one.textContent), 0),
        questions: questions === null ? null : number(questions.textContent), icon: address.startsWith("data:") ? mark(address) : "own",
      });
    }
    requestAnimationFrame(read);
  };
  requestAnimationFrame(read);
}

// audit-53, Q4(a), fixed 2026-12-18 (CC-217; J126: what the numbers say and what the list shows agree). The list
// keeps a Positron item's row off its drawing until the row's text is in hand, READY_WAIT_MS at the most
// (src/core/stream/stable.ts), and until that day the title, the badge, the list's heading and the questions' head
// counted the item from hera's word of it: each stood one over the rows drawn for 1.5 to 3 s, at every fresh
// drawing of a list that held such an item whose text did not come at once. Now the list tells the model which rows
// it keeps off, and no number counts one before its row is drawn.
//
// On a device of the test's own, two questions are joined to its syncs, which hera holds none of: a plain poll, so
// that the questions' head is drawn, and a Positron one, as hera serves such an item, without its text (the wire
// samples `c17-poll` and `c17-positron`; a Positron row is known here by its item's id and by `data-withheld`, and
// by no word, since the page holds none of it). Every read of the rows' text is kept back, so that the Positron
// row's text is on its way for as long as the list waits. The page is loaded with no worker over it and the Inbox
// opened by its entry, with no second load, so that the routes stand over the page's requests in WebKit too. From
// the page's start every animation frame is read: its numbers and its rows in one turn.
//
// In no frame that draws the list does a number say another count than the rows drawn, from before the Positron
// row is there, through the frame that first draws it, without its text, to the end; and the frames in which the
// row was kept off while its text was asked for are many, each with the questions' head drawn, so that the lead
// would have been seen in them (it was, with the fix taken out: every one of those frames read one over its rows).
//
// And the tab's icon carries the title's count in the same frame (J228; audit-60's F2, fixed 2026-12-18): from the
// first frame in which the icon is a drawing, each count of the title has one drawing of the icon under it, in
// every frame, and each count its own. Until then the root told the icon after the paint, and as the title went
// from 5 to 4 and back the icon stood a frame behind it, the drawing of the other count under the title.
test("theNumbersCountAPositronRowFromTheFrameThatDrawsItAndNotBefore", async ({ fresh }) => {
  test.setTimeout(180_000);
  const sample = (name: string): Record<string, unknown> => {
    const read: unknown = JSON.parse(fixture(name));
    return objectOf(read);
  };
  // The poll under the digest that is its own by the client's function (C5.1); the Positron item as the sample has it, since an item served
  // without its text has no digest that the client can make, and none is checked.
  const poll = sample("c17-poll"), positron = sample("c17-positron");
  const plain = { ...poll, display_digest: await digestOf({ item: poll }) };
  const id = String(positron["id"]);
  const { page: own } = await pairIn(fresh, uniqueName("look"));
  // Every read of the rows' text waits, unanswered, until the case lets it go; the page notes when the first was asked.
  let letGo: () => void = () => undefined;
  const released = new Promise<void>((resolve) => { letGo = resolve; });
  let asked = 0;
  await own.route((url) => url.pathname === "/v1/items" && url.searchParams.has("ids"), async (route) => {
    asked += 1;
    await own.evaluate((name) => {
      if (Reflect.get(window, name) === undefined) Reflect.set(window, name, Math.round(performance.now()));
    }, TEXT_ASKED).catch(() => undefined);
    await released;
    await route.continue().catch(() => undefined);
  });
  const end = await joined(own, [plain, positron]);
  await own.addInitScript(beginNumbers, { name: NUMBERS, id });
  try {
    await loadedAnew(own);
    await live(own);
    await own.getByTestId("nav-stream").click();
    const row = own.locator('[data-testid="stream"] [data-testid="row"][data-item="' + id + '"]');
    await expect(row, "the Positron row, drawn once it has been waited for").toBeVisible({ timeout: ROW_WAIT_MS });
    await expect(row, "without its text, which never came").toHaveAttribute("data-withheld", "true");
    expect(asked, "the reads of the rows' text that were kept back").toBeGreaterThan(0);
    // A second more, with the row drawn.
    await own.waitForTimeout(1_000);
    const { frames, textAsked } = await own.evaluate(({ numbers, text }) => {
      const kept: unknown = Reflect.get(window, numbers), at: unknown = Reflect.get(window, text);
      return { frames: Array.isArray(kept) ? (kept as NumbersFrame[]).map((one) => ({ ...one })) : [], textAsked: typeof at === "number" ? at : null };
    }, { numbers: NUMBERS, text: TEXT_ASKED });
    expect(textAsked, "when the row's text was first asked for, by the page's clock").not.toBeNull();
    // The frames that draw the list: it gathers no more, and has a row.
    const drawn = frames.filter((one) => !one.gathering && one.rows > 0);
    const said = (one: NumbersFrame): string => String(one.t) + " ms: " + String(one.rows) + " rows, the title " + String(one.title) + ", the badge " + String(one.badge)
      + ", the heading " + String(one.heading) + ", the heads " + String(one.heads);
    // Every number is the count of the rows drawn; a head counts no row that is not drawn (a row under NEW whose section has no head is in none).
    expect(drawn.filter((one) => one.title !== one.rows || one.badge !== one.rows || one.heading !== one.rows || one.heads > one.rows).map(said),
      "the frames in which a number says another count than the rows the list draws").toEqual([]);
    // The row was kept off while its text was asked for, in frames that drew the list with the questions' head: the frames the lead stood in.
    const first = drawn.find((one) => one.own !== "none");
    if (first === undefined) throw new Error("no frame drew the Positron row");
    const kept = drawn.filter((one) => one.own === "none" && one.t >= (textAsked ?? 0) && one.t < first.t);
    expect(kept.length, "the frames that drew the list while the Positron row was kept off it").toBeGreaterThan(20);
    expect((kept.at(-1)?.t ?? 0) - (kept[0]?.t ?? 0), "how long those frames span, of the list's wait of " + String(READY_WAIT_MS) + " ms").toBeGreaterThan(500);
    expect(kept.filter((one) => one.questions === null).length, "those of them without the questions' head").toBe(0);
    // And the row came without its text, the numbers with it in that frame: as many more in each number as there are more rows than in the frame
    // before, the one row or, where the fleet had a Positron row of its own waiting as long, that one too; and one more under the questions' head.
    const before = kept.at(-1);
    if (before === undefined) throw new Error("no frame before the Positron row's first");
    const more = first.rows - before.rows;
    expect(more, "the rows that came in the frame that first draws the row").toBeGreaterThanOrEqual(1);
    expect([first.own, first.title - before.title, first.badge - before.badge, first.heading - before.heading, (first.questions ?? 0) - (before.questions ?? 0)],
      "the frame that first draws the row, against the one before it").toEqual(["withheld", more, more, more, 1]);
    // The tab's icon, from the first frame in which it is a drawing: one drawing under each count of the title, and each count its own.
    const badged = frames.slice(Math.max(0, frames.findIndex((one) => one.icon !== "own")));
    expect(badged[0]?.icon ?? "own", "whether the icon came to be a drawing").not.toBe("own");
    const icons = new Map<number, Set<string>>();
    for (const one of badged) icons.set(one.title, (icons.get(one.title) ?? new Set<string>()).add(one.icon));
    expect([icons.has(before.title), icons.has(first.title), icons.size >= 2], "the counts the title carried: with the row kept off, and with it").toEqual([true, true, true]);
    expect([...icons].filter(([, drawings]) => drawings.size !== 1).map(([count, drawings]) => "under " + String(count) + ": " + String(drawings.size) + " drawings"),
      "the counts of the title under which the icon was another count's drawing in some frame").toEqual([]);
    expect(new Set([...icons.values()].flatMap((drawings) => [...drawings])).size, "each count's drawing is its own").toBe(icons.size);
  } finally {
    letGo();
    await end();
  }
});

// The badge says its number with its unit, and the entry is described by it. The number is the count of the rows
// the Inbox lists (J126). A count of three digits is the list's own too: a device of the test's own is given 128
// notices over what the fleet asks (longStream), which hera holds none of and nothing is written to.
test("aBadgeIsSpokenWithItsUnit", async ({ page, fresh }) => {
  const badge = page.getByTestId("nav-badge-stream"), entry = page.getByTestId("nav-stream");
  await screen("stream").open(page);
  await expect(page.getByTestId("stream")).toBeVisible();
  // As the list stands now: the page takes a sync's rows a moment after the store has them, so the two are read until they agree.
  const agree = async (): Promise<boolean> => {
    const listed = await page.locator(LISTED).count(), shown = await badge.count() === 0 ? null : await badge.textContent();
    return listed === 0 ? shown === null : shown === String(listed) + " " + BADGE_UNIT;
  };
  await expect.poll(agree, "the badge is the count of the list's rows, with its unit").toBe(true);
  if (await page.locator(LISTED).count() === 0) {
    await expect(badge).toHaveCount(0);
    await expect(entry).not.toHaveAttribute("aria-describedby");
  } else {
    await expect(badge).toHaveText(/^\d+ waiting$/);
    await expect(badge).toHaveAttribute("id", "nav-badge-stream");
    await expect(entry).toHaveAttribute("aria-describedby", "nav-badge-stream");
  }

  // A count of three digits: read whole, within its entry on a phone, and nothing is pushed off the page.
  const { page: own } = await pairIn(fresh, uniqueName("look"));
  const end = await longStream(own, 128);
  try {
    // Loaded anew with no worker over it, so that the device's sync is the page's own request and the long list joins it.
    await loadedAnew(own);
    await openStream(own);
    const long = own.getByTestId("nav-badge-stream"), holderOf = own.getByTestId("nav-stream");
    await expect.poll(() => own.locator(LISTED).count(), { message: "the rows the long list draws", timeout: ROW_WAIT_MS }).toBeGreaterThanOrEqual(128);
    const listed = await own.locator(LISTED).count();
    expect(String(listed), "a count of three digits").toHaveLength(3);
    await expect(long).toHaveText(String(listed) + " " + BADGE_UNIT);
    await expect(holderOf).toHaveAttribute("aria-describedby", "nav-badge-stream");
    const whole = own.viewportSize();
    if (whole === null) throw new Error("the project gives no viewport");
    await widened(own, 390, "one");
    const [count, holder] = [await long.boundingBox(), await holderOf.boundingBox()];
    if (count === null || holder === null) throw new Error("the badge or its entry has no box");
    expect(count.x, "the badge's left").toBeGreaterThanOrEqual(holder.x);
    expect(count.x + count.width, "the badge's right").toBeLessThanOrEqual(holder.x + holder.width);
    expect(count.y, "the badge's top").toBeGreaterThanOrEqual(holder.y);
    expect(count.y + count.height, "the badge's foot").toBeLessThanOrEqual(holder.y + holder.height);
    await own.setViewportSize(whole);
    await fits(own);
  } finally {
    await end();
  }
});

test("theShellMeetsTheFloors", async ({ page, fresh, guard, browserName }, info) => {
  const rows = screensFor(info.project.name);
  test.setTimeout(rows.length * ROW_MS + 60_000);
  const held = async (shown: Page, what: string): Promise<void> => {
    for (const theme of THEMES) {
      await setTheme(shown, theme);
      const found = await contrast(shown);
      expect(found.failures, theme + ": " + what).toEqual([]);
      expect(found.measured, theme + ": " + what).toBeGreaterThan(0);
    }
  };
  for (const one of rows) {
    await one.open(page);
    await live(page);
    await atRest(page, one.name);
    await held(page, one.name);
  }
  await held(await pairingScreen(fresh), "the pairing screen");
  await takeSettingsReports(guard, browserName, 1);
});

test("aStoredThemeIsOnTheRootBeforeAnythingIsDrawn", async ({ page, guard, browserName }) => {
  await screen("settings").open(page);
  try {
    await choose(page, "dark");
    // From the next load on: once the app's place first holds anything, the root's theme is noted.
    await page.addInitScript((name) => {
      const watch = new MutationObserver(() => {
        if ((document.getElementById("app")?.childNodes.length ?? 0) === 0) return;
        watch.disconnect();
        Reflect.set(window, name, document.documentElement.getAttribute("data-theme") ?? "none");
      });
      watch.observe(document, { childList: true, subtree: true });
    }, AT_MOUNT);
    await page.emulateMedia({ colorScheme: "light" });
    await paced(page);
    await page.reload();
    await expect(page.getByTestId("root-title")).toHaveText("Settings");
    expect(await page.evaluate((name) => Reflect.get(window, name) ?? null, AT_MOUNT), "the root's theme when the app was first drawn").toBe("dark");
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(BACKGROUND.dark);
  } finally {
    await choose(page, "system");
  }
  // Settings as it was opened, and as the load after it drew it.
  await takeSettingsReports(guard, browserName, 2);
});

test("theMetasFollowTheChoiceAndComeBack", async ({ page, profile, guard, browserName }) => {
  const second = await profile.context.newPage();
  try {
    await screen("settings").open(second);
    await screen("settings").open(page);
    try {
      for (const theme of ["dark", "light"] as const) {
        await choose(page, theme);
        // The attribute, the one choice pressed, and both metas at the root's own background.
        expect(await page.evaluate(themed), theme).toEqual({
          attribute: theme, pressed: ["theme-" + theme], metas: [BACKGROUND[theme], BACKGROUND[theme]], background: BACKGROUND[theme],
        });
        expect(await keptTheme(page), theme).toBe(theme);
        if (theme !== "dark") continue;
        // Another page of the browser, loaded again, shows the choice that this one made.
        await paced(second);
        await second.reload();
        await expect(second.getByTestId("theme-dark")).toHaveAttribute("aria-pressed", "true");
        expect(await second.evaluate(themed), "the second page").toEqual({
          attribute: "dark", pressed: ["theme-dark"], metas: [BACKGROUND.dark, BACKGROUND.dark], background: BACKGROUND.dark,
        });
      }
      await choose(page, "system");
      expect(await page.evaluate(themed), "system").toMatchObject({ attribute: null, pressed: ["theme-system"], metas: SYSTEM_METAS });
      expect(await keptTheme(page), "system").toBe("system");
    } finally {
      await choose(page, "system");
    }
  } finally {
    await second.close();
  }
  // Settings on each of the two pages, and on the second as it was loaded again.
  await takeSettingsReports(guard, browserName, 3);
});

test("theStoresHoldExactlyWhatTheSpecLists", async ({ page, guard, browserName }, info) => {
  const rows = screensFor(info.project.name);
  test.setTimeout(rows.length * ROW_MS + 60_000);
  // Every route, the screens last, and of them Settings last, where a theme is chosen and put back.
  for (const [path, route] of OTHER_ROUTES) {
    await paced(page);
    await page.goto(path);
    if (path !== NO_SUCH_ITEM) {
      await expect(page.getByTestId("app"), path).toHaveAttribute("data-route", route);
      continue;
    }
    // The item's route under a tag that names no item is left for the stream, with its line; hera's 404 for the
    // tag is the test's own doing, and the browser's line for it is taken out of the guard.
    await expect(page.getByTestId("stream-line"), path).toHaveText(NO_ITEM_LINE, { timeout: LIVE_WAIT_MS });
    await expect(page.getByTestId("app"), path).toHaveAttribute("data-route", "stream");
    await expect.poll(() => guard.console, "the browser's line for hera's 404").toContain(NOT_FOUND_LINE);
    expect(takeLines(guard, NOT_FOUND_LINE)).toBe(1);
  }
  for (const one of rows) {
    await one.open(page);
    await atRest(page, one.name);
  }
  await expect(page.getByTestId("app")).toHaveAttribute("data-route", "settings");
  try {
    await choose(page, "dark");
  } finally {
    await choose(page, "system");
  }
  await stores(page);
  await takeSettingsReports(guard, browserName, 1);
});

test("theOneCssomWriteIsAdmitted", async ({ fresh, guard }) => {
  const page = await pairingScreen(fresh);
  await cssomAdmitted(page, guard, page.getByTestId("pair-paste"));
});

test("theCoverIsOpaqueAndOverEverything", async ({ page }) => {
  await screen("stream").open(page);
  await live(page);
  const cover = page.getByTestId("cover"), line = page.getByTestId("freshness");
  await expect(cover).toBeHidden();

  // The page is told that it is hidden, as the system tells one that goes to the background.
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(cover).toBeVisible();
  await expect(line).toHaveAttribute("data-state", "hidden");
  const over = await cover.evaluate((element) => {
    const rect = element.getBoundingClientRect(), centre = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);
    return {
      box: [rect.left, rect.top, rect.width, rect.height], window: [0, 0, window.innerWidth, window.innerHeight],
      holdsTheCentre: centre !== null && element.contains(centre),
    };
  });
  expect(over.box).toEqual(over.window);
  expect(await backgroundAlpha(page, cover)).toBe(1);
  expect(over.holdsTheCentre).toBe(true);

  // Told that it is visible again, it draws no cover and goes live again.
  await page.evaluate(() => {
    Reflect.deleteProperty(document, "visibilityState");
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(await page.evaluate(() => document.visibilityState)).toBe("visible");
  await expect(cover).toBeHidden();
  expect(await cover.evaluate((element) => getComputedStyle(element).display)).toBe("none");
  await live(page);
});

test("focusSurvivesTheFreshnessLinesTick", async ({ page }) => {
  await screen("stream").open(page);
  await live(page);
  const entry = page.getByTestId("nav-settings"), line = page.getByTestId("freshness");
  await tabTo(page, "nav-settings");
  await focusKept(page, async () => {
    // The line counts its seconds: its text changes, and with it the line is drawn again.
    const before = (await line.textContent()) ?? "";
    await expect(line).not.toHaveText(before);
  });
  // The ring that the keyboard's focus draws, against the bar behind it.
  const drawnRing = await ring(page, entry);
  expect([drawnRing.visible, drawnRing.style, drawnRing.width]).toEqual([true, "solid", "2px"]);
  expect(drawnRing.ratio).toBeGreaterThanOrEqual(BOUNDARY_FLOOR);
});

// The line of a page that stopped on an error (C11.7), the page's own report of the fault that the test raises, and how `Live` begins.
const STOPPED = "This page stopped on an error. Reload it.";
const FAULT_REPORT = "page fault (internal): QuotaExceededError";
const LIVE_LINE = /^Live \u00B7 /;

// Case 45 of the reviews' list (C11.7; the design, 7.4; `connectionSegment` of src/core/stream/freshness.ts). A
// fault of the page's own, an error thrown inside a sync's own work, stops what the page does with hera's answers
// while its engine goes on syncing: the state stays `live`, and a line that read `Live` would say that the stream
// can be trusted. So the first segment reads the reload line in its place, on every root, until the page is loaded
// again. On a device of the test's own, whose pages can be made to fault (armFaults): the line reads `Live`; the
// fault is raised while hera is heard (provokeFault: the device's check of a sync's audit page is refused its
// write); and the line's first segment is the reload line, under the state `live` and its filled dot, still a
// link to Health, through its tick and on Health and on the stream alike. A reload ends it: the line reads `Live`
// again. The page reported the one fault to its console, which the test takes out.
test("aFaultWhileLiveReadsTheReloadLine", async ({ fresh, guard }) => {
  await armFaults(fresh);
  const { page } = await pairIn(fresh, uniqueName("faulted"));
  await openStream(page);
  const line = page.getByTestId("freshness"), first = line.locator(".freshness-seg").first();
  await expect(first).toHaveText(LIVE_LINE);

  await provokeFault(page);
  await expect(first).toHaveText(STOPPED, { timeout: LIVE_WAIT_MS });
  await expect(line, "the engine goes on, live").toHaveAttribute("data-state", "live");
  expect(await line.evaluate((element) => [element.tagName, element.getAttribute("href")]), "the line is the link to Health still").toEqual(["A", "/health"]);
  // The line's tick draws it again, and it reads the same: no count of seconds stands where the reload line does.
  await page.waitForTimeout(2 * PAGE_TICK_MS);
  await expect(first).toHaveText(STOPPED);
  await expect(line).toHaveAttribute("data-state", "live");
  // On another root, and back on the stream: the fault is the page's, and its line stands wherever the page is.
  await line.click();
  await expect(page.getByTestId("health")).toBeVisible();
  await expect(page.getByTestId("freshness").locator(".freshness-seg").first()).toHaveText(STOPPED);
  await page.getByTestId("nav-stream").click();
  await expect(page.getByTestId("stream")).toBeVisible();
  await expect(first).toHaveText(STOPPED);
  await expect(line).toHaveAttribute("data-state", "live");
  await expect.poll(() => guard.console, "the page's report of its fault").toEqual([FAULT_REPORT]);
  expect(guard.errors).toEqual([]);
  guard.console.length = 0;

  // A reload ends it.
  await paced(page);
  await page.reload();
  await expect(line).toHaveAttribute("data-state", "live", { timeout: LIVE_WAIT_MS });
  await expect(first).toHaveText(LIVE_LINE);
});

test("theConsoleIsWhatTheTestProvoked", async ({ page, guard, browserName }, info) => {
  const rows = screensFor(info.project.name);
  test.setTimeout(rows.length * ROW_MS + 60_000);
  for (const one of rows) {
    await one.open(page);
    await live(page);
    await atRest(page, one.name);
  }
  await paced(page);
  await page.reload();
  await live(page);
  // Settings as the last of the screens, and as the reload drew it: the engine's own reports for its select, and nothing of the page's.
  await expect(page.getByTestId("settings")).toBeVisible();
  await takeSettingsReports(guard, browserName, 2);
  consoleIs(guard, []);
});

// The table of the shots, e2e/screenshots/README.md, and the words of its
// head: the shot's name, a link for each of the two widths under each of the
// two themes, and what the shot must show.
const SHOTS_TABLE = join(SHOTS_DIR, "README.md");
const SHOTS_HEAD: readonly string[] = ["Shot", "390 light", "390 dark", "1440 light", "1440 dark", "Must show"];

// The shots that are no state of the gallery, in the table's order: the
// screens of the app, the pairing screen before its button is pressed and
// while hera waits with the code, and the gallery whole.
const PAIRING_SHOT = "pairing", CODE_SHOT = "pairing-code", GALLERY_SHOT = "gallery";
const OWN_SHOTS: readonly string[] = [...SCREENS.map((one) => one.name), PAIRING_SHOT, CODE_SHOT, GALLERY_SHOT];

// A row of the table: the shot's name, the file each of its four links names, and its sentence.
interface ShotRow { name: string; links: string[]; sentence: string }

// The table as the file has it: the cells of its head, and its rows. A line
// of the table begins and ends with a bar; the line under the head is its
// rule. A name is written as code, and a link as `[words](file)`.
function shotsTable(): { head: string[]; rows: ShotRow[] } {
  const lines = readFileSync(SHOTS_TABLE, "utf8").split("\n").filter((line) => line.startsWith("|"));
  const [head, , ...rows] = lines.map((line) => line.split("|").slice(1, -1).map((cell) => cell.trim()));
  if (head === undefined) throw new Error(SHOTS_TABLE + " holds no table");
  return {
    head,
    rows: rows.map((cells) => ({
      name: /^`([^`]+)`$/.exec(cells[0] ?? "")?.[1] ?? "",
      links: cells.slice(1, -1).map((cell) => /^\[[^\]]+\]\(([^)]+)\)$/.exec(cell)?.[1] ?? ""),
      sentence: cells.at(-1) ?? "",
    })),
  };
}

// The pairing screen of an unpaired profile, opened by the link of a pairing
// of its own, and shot under `name`: as it stands before anything is sent,
// with its one button; or, for the code's shot, once the button was pressed
// and hera waits for the terminal, with the comparison code. The pairing is
// never confirmed: its process is ended, and the page closed.
async function shootPairing(fresh: BrowserContext, guard: Guard, name: string): Promise<void> {
  const pairing = startPair(uniqueName("shot")), page = await fresh.newPage();
  try {
    await paced(page);
    await page.goto(await pairing.link());
    await expect(page.getByTestId("pair-button")).toBeVisible();
    if (name === CODE_SHOT) {
      await page.getByTestId("pair-button").click();
      await pairCode(page);
    }
    await shoot(page, name);
  } finally {
    pairing.kill();
    await page.close();
  }
  // The page asked hera while it waited, and the browser wrote down each refusal: they are the shot's own.
  takeLines(guard, FORBIDDEN_LINE);
}

test("theShotsTableNamesEveryPageStateOfTheGallery", async ({ page }) => {
  const table = shotsTable();
  expect(table.head).toEqual(SHOTS_HEAD);
  await galleryWithoutWorker(page);
  const pages = (await galleryStates(page)).filter((state) => state.page).map((state) => state.id);
  expect(pages.length).toBeGreaterThan(0);
  // A row for each screen, the two of the pairing, the gallery, and then each state that is a page, in the gallery's order; and no other.
  expect(table.rows.map((row) => row.name)).toEqual([...OWN_SHOTS, ...pages]);
  for (const row of table.rows) {
    // Its four links are the four files that `shoot` writes under its name, in the head's order; and it says what they must show.
    expect(row.links, row.name).toEqual(SHOT_WINDOWS.flatMap((size) => SHOT_THEMES.map((theme) => shotFile(row.name, size.width, theme))));
    expect(row.sentence, row.name).toMatch(/^[A-Z].*\.$/);
  }
});

// Made only where INBOX_SHOTS is 1 (web/README.md, "The look"): the pictures
// are for the eye, and are never compared by pixel.
(shooting() ? test : test.skip)("theScreenshotMatrix", async ({ page, fresh, guard, browserName }) => {
  test.skip(!readEnv().fleet, "seven rows of the table are screens of the fixture fleet's sessions (INBOX_E2E_NO_FLEET=1)");
  const rows = shotsTable().rows;
  // How many pictures the table asks for: four of each row.
  const pictures = rows.length * SHOT_WINDOWS.length * SHOT_THEMES.length;
  test.setTimeout(rows.length * ROW_MS);
  // The pictures of an earlier run go first, so that a file found at the end is one that this run wrote.
  for (const file of readdirSync(SHOTS_DIR)) if (file.endsWith(".png")) rmSync(join(SHOTS_DIR, file));
  await galleryWithoutWorker(page);
  const pages = (await galleryStates(page)).filter((state) => state.page).map((state) => state.id);
  // What WebKit's guard is owed, in the order it is left there: for each picture the one refusal of the tool's own
  // style element, the pictures of one window and then those of the other; and Settings' one select, which the
  // engine reports each time it draws it (takeSettingsReports): as its row opens it, as the second window draws it
  // anew, and as the window that is given back draws it anew, Settings standing in the one column under 700 and in
  // the detail's from there.
  const ofAWindow = SHOT_THEMES.map(() => SHOT_REFUSAL.report);
  const owed: string[] = [];
  for (const { name } of rows) {
    owed.push(...(name === "settings" ? [SELECT_REPORT, ...ofAWindow, SELECT_REPORT, ...ofAWindow, SELECT_REPORT] : SHOT_WINDOWS.flatMap(() => ofAWindow)));
    const own = SCREENS.find((one) => one.name === name);
    if (own !== undefined) {
      // A screen that only a wide window shows is opened in the wider of the two windows a shot is drawn in,
      // whatever the project's own: its switch stays as it was turned, so the picture at 390 is of the page without
      // it, and the one at 1,440 of the page with it. The page is given back its window after.
      const had = page.viewportSize(), [, wide] = SHOT_WINDOWS;
      if (own.desktopOnly === true) await page.setViewportSize(wide);
      await own.open(page);
      await live(page);
      await shoot(page, name);
      if (own.desktopOnly === true && had !== null) await page.setViewportSize(had);
    } else if (name === PAIRING_SHOT || name === CODE_SHOT) {
      await shootPairing(fresh, guard, name);
    } else if (name === GALLERY_SHOT) {
      // Every state that is no page: the gallery scrolls in a box of its own, and the shot holds the whole of it.
      await galleryWithoutWorker(page);
      await shoot(page, name, page.locator("main"));
    } else {
      expect(pages, "the row " + name + " is no screen, no step of the pairing and no page state of the gallery").toContain(name);
      await galleryWithoutWorker(page, { state: name });
      await shoot(page, name);
    }
  }
  // Every link of the table's file names a file that is there now.
  const links = [...readFileSync(SHOTS_TABLE, "utf8").matchAll(/\]\(([^)]+)\)/g)].map((found) => found[1] ?? "");
  expect(links).toHaveLength(pictures);
  for (const link of links) expect(existsSync(join(SHOTS_DIR, link)), link).toBe(true);
  // What the pictures themselves left in the guard, in WebKit alone: for each
  // picture the one refusal of the tool's own style element and the engine's
  // one line for it; with them the engine's reports for Settings' select,
  // each with a line of its own; and nothing else. In Chromium a picture
  // leaves nothing, and a select none.
  if (browserName === "webkit") {
    expect(owed.filter((report) => report === SHOT_REFUSAL.report)).toHaveLength(pictures);
    const lines = await takeViolations(guard, owed);
    expect(lines, "the engine's own line for each report").toHaveLength(owed.length);
    expect(lines.filter((line) => line === SHOT_REFUSAL.line).length, "the engine's line for each picture").toBeGreaterThanOrEqual(pictures);
  }
});
