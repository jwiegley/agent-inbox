// The page's policy as the browser holds the shell to it (the design, 6.1 and
// 7.3), in the four projects, on the worker's paired page: nothing is asked of
// another origin (P5); every route runs under the header with no violation,
// and a string given to a markup sink is refused (P2); nothing is kept but in
// the one database and the worker's one cache, which holds nothing (7.3); and
// the URL, the title and history.state hold a route, the client's own word
// and a count, and no more (P9, as far as the shell goes). What a test runs
// in the page is a plain function given to page.evaluate, and nothing of src/.
import type { Page, Request } from "@playwright/test";
import { expect, test } from "./fixtures";
import type { Guard } from "./fixtures";
import { readEnv } from "./support/env";

// How long the paired page has to go live, and the worker to become active.
const LIVE_WAIT_MS = 30_000;
const WORKER_WAIT_MS = 30_000;

// The routes of the shell, each path with the name that the page gives it (`data-route`).
const ROUTES: readonly (readonly [string, string])[] = [
  ["/stream", "stream"], ["/history", "history"], ["/fleet", "fleet"], ["/health", "health"], ["/settings", "settings"],
  ["/item/0000000000000000", "item"],
];
// The five entries of the frame, each with the path it leads to.
const ENTRIES: readonly (readonly [string, string])[] = [
  ["nav-history", "/history"], ["nav-fleet", "/fleet"], ["nav-health", "/health"], ["nav-settings", "/settings"], ["nav-stream", "/stream"],
];

// The two directives of the header that Trusted Types stand on (6.1, E11).
const REQUIRE_TRUSTED_TYPES = "require-trusted-types-for 'script'";
const ONE_POLICY = "trusted-types inbox";

// A report of the page's own `securitypolicyviolation` event as the guard
// keeps it, the directive and what was blocked; and the one of a guarded sink
// that was given a string.
const REPORT = /^[a-z-]+ \S*$/;
const SINK_REFUSED = "require-trusted-types-for trusted-types-sink";

// The title: the client's own word, and the count of what is unread once hera has sent one above 0.
const TITLE = /^Inbox( \(\d+\))?$/;

const CLEAN: Guard = { violations: [], foreign: [], errors: [] };

// The gateway gives one address 300 requests a minute, with bursts of 60
// (gateway/README.md, "Limits"), and answers 429 beyond them. A load of the
// page is six requests at the most: the page, its script, its style sheet, the
// sync, the stream and the worker's script. These tests load the page route
// after route, so each load waits until 1,500 ms have passed since the one
// before it, in which the address earns more than the load spends.
const BETWEEN_LOADS_MS = 1_500;
let lastLoadAt = 0;

async function paced(page: Page): Promise<void> {
  const wait = lastLoadAt + BETWEEN_LOADS_MS - Date.now();
  if (wait > 0) await page.waitForTimeout(wait);
  lastLoadAt = Date.now();
}

// The paired page at `path`, once it shows that route and its line reads live.
async function openLive(page: Page, path: string, route: string): Promise<void> {
  await paced(page);
  await page.goto(path);
  await settled(page, route);
}

async function settled(page: Page, route: string): Promise<void> {
  await expect(page.getByTestId("app")).toHaveAttribute("data-route", route);
  await expect(page.getByTestId("freshness")).toHaveAttribute("data-state", "live", { timeout: LIVE_WAIT_MS });
}

// In the page: markup, as a string, assigned to an element that was made here
// and is never attached. The name of what was thrown, or `assigned`.
function assignMarkup(): string {
  const made = document.createElement("div");
  try {
    made.innerHTML = "<b>bold</b>";
    return "assigned";
  } catch (thrown) {
    return thrown instanceof Error ? thrown.name : String(thrown);
  }
}

interface Kept { local: number; session: number; cookie: string; databases: (string | undefined)[]; caches: { name: string; entries: number }[] }

// In the page: everything a script of the origin can find kept, once the
// worker is active (its install opens the cache) or `within` ms have passed.
async function whatIsKept(within: number): Promise<Kept> {
  if ("serviceWorker" in navigator)
    await Promise.race([navigator.serviceWorker.ready, new Promise((lapsed) => { setTimeout(lapsed, within); })]);
  const kept: { name: string; entries: number }[] = [];
  for (const name of await caches.keys()) kept.push({ name, entries: (await (await caches.open(name)).keys()).length });
  return {
    local: localStorage.length, session: sessionStorage.length, cookie: document.cookie,
    databases: (await indexedDB.databases()).map((database) => database.name), caches: kept,
  };
}

// In the page: what the browser's history and its title hold of this page.
function whatTheBrowserKeeps(): { path: string; search: string; hash: string; title: string; state: unknown } {
  return { path: location.pathname, search: location.search, hash: location.hash, title: document.title, state: history.state };
}

test("thePageAsksNothingOfAnotherOrigin", async ({ page, profile, guard }) => {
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
});

test("everyRouteOfTheShellRunsUnderThePolicyWithNoViolation", async ({ page, guard }) => {
  for (const [path, route] of ROUTES) {
    await paced(page);
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
    const directives = (response?.headers()["content-security-policy"] ?? "").split(";").map((directive) => directive.trim());
    expect(directives, path).toContain(REQUIRE_TRUSTED_TYPES);
    expect(directives, path).toContain(ONE_POLICY);
    await settled(page, route);
    await expect(page.getByTestId("app"), path).toHaveAttribute("data-phase", "paired");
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
    await expect.poll(() => guard.violations.filter((line) => REPORT.test(line)), "the reports of the page's violations").toEqual([SINK_REFUSED]);
    for (const line of guard.violations.splice(0)) if (!REPORT.test(line)) expect(line).toContain(REQUIRE_TRUSTED_TYPES);
  } else {
    // An engine without Trusted Types refuses nothing here: P1 and `script-src 'self'` are what holds there.
    expect(hasTT).toBe(false);
    guard.violations.length = 0;
  }
});

test("nothingIsWrittenOutsideTheOneDatabase", async ({ page, profile }) => {
  await openLive(page, "/stream", "stream");
  await page.getByTestId("nav-settings").click();
  await expect(page.getByTestId("device-storage")).toBeVisible();
  const kept = await page.evaluate(whatIsKept, WORKER_WAIT_MS);
  expect(kept).toEqual({ local: 0, session: 0, cookie: "", databases: ["inbox"], caches: [{ name: "inbox-" + readEnv().bundle, entries: 0 }] });
  expect(await profile.context.cookies(), "the profile's cookies, those no script can read among them").toEqual([]);
});

test("theUrlTheTitleAndTheStateHoldNoWord", async ({ page }) => {
  // Each route as a page that was loaded there: the entry's state is the browser's own, which is nothing.
  for (const [path, route] of ROUTES) {
    await openLive(page, path, route);
    await expect(page, path).toHaveTitle(TITLE);
    expect(await page.evaluate(whatTheBrowserKeeps), path).toEqual({ path, search: "", hash: "", title: expect.stringMatching(TITLE), state: null });
  }
  // Each root as its entry leads to it: a new entry of the history, whose state holds nothing yet.
  for (const [entry, path] of ENTRIES) {
    await page.getByTestId(entry).click();
    await expect(page).toHaveURL(new RegExp(path + "$"));
    expect(await page.evaluate(whatTheBrowserKeeps), entry).toEqual({ path, search: "", hash: "", title: expect.stringMatching(TITLE), state: { v: 1 } });
  }
});
