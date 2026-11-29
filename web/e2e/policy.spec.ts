// The page's policy as the browser holds the shell to it (the design, 6.1 and
// 7.3), in the four projects, on the worker's paired page: nothing is asked of
// another origin (P5); every route runs under the header with no violation,
// and a string given to a markup sink is refused (P2); nothing is kept but in
// the one database and the worker's one cache, which holds the build's files
// and the index and nothing else (7.3, 9.2); and
// the URL, the title and history.state hold a route, the client's own word
// and a count, and no more (P9, as far as the shell goes). What a test runs
// in the page is a plain function given to page.evaluate, and nothing of src/.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page, Request } from "@playwright/test";
import { assignMarkup, expect, historyPaced, LIVE_WAIT_MS, paced, SINK_REFUSED, takeLines, takeViolations, test, WORKER_WAIT_MS } from "./fixtures";
import type { Guard } from "./fixtures";
import { takeSettingsReports } from "./support/appPage";
import { readEnv } from "./support/env";
import { member } from "./support/page";
import { cacheContents } from "./support/worker";

// The item's route as these tests ask for it: under a tag in form that names no item. The page asks hera for the
// item of the tag, hera answers 404, and the page shows the stream in the route's place, with its line (D14).
const NO_SUCH_ITEM = "/item/0000000000000000";
// The stream's line for a link that opens no item, and the browser's own line in the console for hera's 404.
const NO_ITEM_LINE = "No item for that link.";
const NOT_FOUND_LINE = "Failed to load resource: the server responded with a status of 404 (Not Found)";
// The routes of the shell, each path with the name that the page gives it (`data-route`).
const ROUTES: readonly (readonly [string, string])[] = [
  ["/stream", "stream"], ["/history", "history"], ["/fleet", "fleet"], ["/health", "health"], ["/settings", "settings"],
  [NO_SUCH_ITEM, "item"],
];
// The five entries of the frame, each with the path it leads to.
const ENTRIES: readonly (readonly [string, string])[] = [
  ["nav-history", "/history"], ["nav-fleet", "/fleet"], ["nav-health", "/health"], ["nav-settings", "/settings"], ["nav-stream", "/stream"],
];

// The two directives of the header that Trusted Types stand on (6.1, E11).
const REQUIRE_TRUSTED_TYPES = "require-trusted-types-for 'script'";
const ONE_POLICY = "trusted-types inbox";

// The title: the client's own word, and the count of what is unread once hera has sent one above 0.
const TITLE = /^Inbox( \(\d+\))?$/;

const CLEAN: Guard = { violations: [], foreign: [], errors: [], console: [] };

// The page's own worker is part of what is held to the policy here: it is
// registered through the one policy, asks for its script, and opens the one
// cache. So these tests run on a profile whose pages may register it.
test.use({ pageWorker: "allow" });

// The route whose screen reads pages of hera's history as it is shown, and the entry of the frame that leads to it.
const HISTORY_ROUTE = "history", HISTORY_ENTRY = "nav-history";

// Before a load of the page at the route `route`, one of many in a row: the
// load is paced against the gateway's limit by address (`paced`,
// fixtures.ts), and one that shows the History against the pages of the
// history that hera gives a device (`historyPaced`): these tests show it
// from one freshly loaded document after another, on the worker's one device.
async function beforeLoad(page: Page, route: string): Promise<void> {
  if (route === HISTORY_ROUTE) await historyPaced(page);
  await paced(page);
}

// The paired page at `path`, once it shows that route and its line reads live.
async function openLive(page: Page, path: string, route: string): Promise<void> {
  await beforeLoad(page, route);
  await page.goto(path);
  await settled(page, route);
}

async function settled(page: Page, route: string): Promise<void> {
  await expect(page.getByTestId("app")).toHaveAttribute("data-route", route);
  await expect(page.getByTestId("freshness")).toHaveAttribute("data-state", "live", { timeout: LIVE_WAIT_MS });
}

// The page that was loaded at NO_SUCH_ITEM, once it has left that route: it shows the stream, with the line of a
// link that opens no item, at the stream's own path, live. hera's 404 for the tag is the test's own doing: the
// browser's line for it is taken out of the guard, the one of it.
async function leftForTheStream(page: Page, guard: Guard): Promise<void> {
  await expect(page.getByTestId("stream-line")).toHaveText(NO_ITEM_LINE, { timeout: LIVE_WAIT_MS });
  await expect(page).toHaveURL(/\/stream$/);
  await settled(page, "stream");
  await expect.poll(() => guard.console, "the browser's line for hera's 404").toContain(NOT_FOUND_LINE);
  expect(takeLines(guard, NOT_FOUND_LINE)).toBe(1);
}

interface Kept { local: number; session: number; cookie: string; databases: (string | undefined)[]; caches: string[] }

// In the page: everything a script of the origin can find kept, by name, once
// the worker is active (its install fills the cache) or `within` ms have passed.
async function whatIsKept(within: number): Promise<Kept> {
  if ("serviceWorker" in navigator)
    await Promise.race([navigator.serviceWorker.ready, new Promise((lapsed) => { setTimeout(lapsed, within); })]);
  return {
    local: localStorage.length, session: sessionStorage.length, cookie: document.cookie,
    databases: (await indexedDB.databases()).map((database) => database.name), caches: await caches.keys(),
  };
}

// The key that the worker keeps the index under (src/sw/rules.ts, INDEX_KEY), which no route of the gateway serves.
const INDEX_KEY = "/index.html";

// What the worker's cache must hold: the index under its key and the files that the served build lists, sorted.
function buildsPaths(): string[] {
  const files: unknown = member(JSON.parse(readFileSync(join(readEnv().webRoot, "build.json"), "utf8")), "files");
  if (!Array.isArray(files)) throw new Error("the served build lists no files");
  return [INDEX_KEY, ...files.map(String)].sort();
}

// In the page: what the browser's history and its title hold of this page.
function whatTheBrowserKeeps(): { path: string; search: string; hash: string; title: string; state: unknown } {
  return { path: location.pathname, search: location.search, hash: location.hash, title: document.title, state: history.state };
}

test("thePageAsksNothingOfAnotherOrigin", async ({ page, profile, guard, browserName }) => {
  // Every request of the profile, the worker's own among them: no other page of it is open.
  const origin = readEnv().origin, asked: string[] = [];
  const noted = (request: Request): void => { asked.push(request.url()); };
  profile.context.on("request", noted);
  try {
    await openLive(page, "/stream", "stream");
    await page.getByTestId("nav-settings").click();
    await expect(page).toHaveURL(/\/settings$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/stream$/);
    await paced(page);
    await page.reload();
    await settled(page, "stream");
  } finally {
    profile.context.off("request", noted);
  }
  // What was asked is what a page asks: the page itself, the sync and the stream, each twice at the least, since
  // it loaded and reloaded, and its one script and its style sheet, which an engine may keep from the first load.
  const paths = asked.filter((url) => URL.canParse(url)).map((url) => new URL(url).pathname);
  const times = (wanted: RegExp): number => paths.filter((path) => wanted.test(path)).length;
  for (const wanted of [/^\/stream$/, /^\/v1\/sync$/, /^\/v1\/stream$/]) expect(times(wanted), String(wanted)).toBeGreaterThanOrEqual(2);
  for (const wanted of [/^\/assets\/[^/]+\.js$/, /^\/assets\/[^/]+\.css$/]) expect(times(wanted), String(wanted)).toBeGreaterThanOrEqual(1);
  expect(asked.filter((url) => !URL.canParse(url) || new URL(url).origin !== origin), "requests of another origin").toEqual([]);
  expect(asked.filter((url) => /^(?:data|blob):/i.test(url)), "requests of data: or blob:").toEqual([]);
  expect(guard.foreign).toEqual([]);
  // Settings was drawn once, with its one select, which WebKit reports as a style of the engine's own making.
  await takeSettingsReports(guard, browserName, 1);
});

test("everyRouteOfTheShellRunsUnderThePolicyWithNoViolation", async ({ page, guard, browserName }) => {
  for (const [path, route] of ROUTES) {
    await beforeLoad(page, route);
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
    const directives = (response?.headers()["content-security-policy"] ?? "").split(";").map((directive) => directive.trim());
    expect(directives, path).toContain(REQUIRE_TRUSTED_TYPES);
    expect(directives, path).toContain(ONE_POLICY);
    // The item's route, asked for under a tag that names no item, is answered under the policy as every other, and then left for the stream.
    if (path === NO_SUCH_ITEM) await leftForTheStream(page, guard);
    else await settled(page, route);
    await expect(page.getByTestId("app"), path).toHaveAttribute("data-phase", "paired");
    // Settings' one select is the one thing an engine reports here, WebKit alone, of its own making: exactly that is taken.
    if (route === "settings") {
      await expect(page.getByTestId("settings")).toBeVisible();
      await takeSettingsReports(guard, browserName, 1);
    }
    expect(guard, path).toEqual(CLEAN);
  }
});

test("anInnerHtmlAssignmentIsRefusedWhereTheEngineHasTrustedTypes", async ({ page, guard, browserName }) => {
  await openLive(page, "/stream", "stream");
  const hasTT = await page.evaluate(() => "trustedTypes" in globalThis);
  const assigned = await page.evaluate(assignMarkup);
  test.info().annotations.push({ type: "measured", description: "Trusted Types: " + String(hasTT) + "; markup assigned as a string: " + assigned });
  if (browserName === "chromium" || hasTT) {
    expect(assigned, "what the assignment threw").toBe("TypeError");
    // The one report of the page's violation event, which comes a moment after the assignment; an
    // engine may write a line of its own to the console beside it, which names the same directive.
    for (const line of await takeViolations(guard, [SINK_REFUSED])) expect(line).toContain(REQUIRE_TRUSTED_TYPES);
  } else {
    // An engine without Trusted Types refuses nothing here: P1 and `script-src 'self'` are what holds there.
    expect(hasTT).toBe(false);
    guard.violations.length = 0;
  }
});

test("nothingIsWrittenOutsideTheOneDatabase", async ({ page, profile }) => {
  await openLive(page, "/stream", "stream");
  // The browser has said by now whether the storage is persistent: Health's block for this device shows its line.
  await page.getByTestId("nav-health").click();
  await expect(page.getByTestId("device-storage")).toBeVisible();
  const kept = await page.evaluate(whatIsKept, WORKER_WAIT_MS);
  expect(kept).toEqual({ local: 0, session: 0, cookie: "", databases: ["inbox"], caches: ["inbox-" + readEnv().bundle] });
  // The one cache holds what the worker put at its install, the index and the build's files, and nothing since:
  // no answer of hera's, no file of another build, nothing a page asked for at run time (9.2).
  expect(await cacheContents(page)).toEqual([{ name: "inbox-" + readEnv().bundle, paths: buildsPaths() }]);
  expect(await profile.context.cookies(), "the profile's cookies, those no script can read among them").toEqual([]);
});

test("theUrlTheTitleAndTheStateHoldNoWord", async ({ page, guard, browserName }) => {
  // Each route as a page that was loaded there: the entry's state is the browser's own, which is nothing.
  for (const [path, route] of ROUTES) {
    if (path === NO_SUCH_ITEM) {
      // The item's route under a tag that names no item is left for the stream, in the same entry of the history:
      // what the browser then keeps is the stream's path and the state the page writes there, which holds no word.
      await paced(page);
      await page.goto(path);
      await leftForTheStream(page, guard);
      await expect(page, path).toHaveTitle(TITLE);
      expect(await page.evaluate(whatTheBrowserKeeps), path).toEqual({ path: "/stream", search: "", hash: "", title: expect.stringMatching(TITLE), state: { v: 1 } });
      continue;
    }
    await openLive(page, path, route);
    await expect(page, path).toHaveTitle(TITLE);
    expect(await page.evaluate(whatTheBrowserKeeps), path).toEqual({ path, search: "", hash: "", title: expect.stringMatching(TITLE), state: null });
  }
  // Each root as its entry leads to it: a new entry of the history, whose state holds nothing yet.
  for (const [entry, path] of ENTRIES) {
    // The History's entry shows it anew, from a document that has read none of its pages.
    if (entry === HISTORY_ENTRY) await historyPaced(page);
    await page.getByTestId(entry).click();
    await expect(page).toHaveURL(new RegExp(path + "$"));
    expect(await page.evaluate(whatTheBrowserKeeps), entry).toEqual({ path, search: "", hash: "", title: expect.stringMatching(TITLE), state: { v: 1 } });
  }
  // Settings was drawn twice, as the route it was loaded at and as its entry led to it: its one select, twice.
  await takeSettingsReports(guard, browserName, 2);
});
