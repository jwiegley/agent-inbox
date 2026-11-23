// The proof of what the stream's and the item's end-to-end tests stand on
// beyond the foundation's harness: the fixture fleet answers its commands and
// shows its panes (support/fleet.ts); a page is cut off from hera and let
// back, told that it is hidden and that it is shown, and given a clock of the
// test's own (support/page.ts); and a test's route answers for a page of a
// context of the fixtures, in both engines, since such a page is controlled
// by no service worker (fixtures.ts, `pageWorker`). And a dump of what a
// page keeps names every store of a paired page, and is refused for a page
// that keeps no database, since a test searches a dump for what must be
// absent from it. And the one line of WebKit's that the fixtures keep from
// the guard is kept from it for a read that a load cut, and for nothing
// else: a write's line and the line's text outside a load fail their test.
import type { Page, Route } from "@playwright/test";
import { cutByALoad, cutByLoads, expect, LIVE_WAIT_MS, paced, pairIn, takeLines, test, UNAUTHORIZED_LINE } from "./fixtures";
import { readEnv } from "./support/env";
import { fleet, openForm, paneText, scan } from "./support/fleet";
import { uniqueName } from "./support/gateway";
import { dump, goOffline, goOnline, setVisibility, takeCutLines } from "./support/page";

// The fleet's five panes, in the order `dev-fleet status` names them.
const PANES: readonly string[] = ["dev-menu", "dev-prose", "conductor-dev-steward", "dev-permission", "dev-positron"];

// How far the test's clock is set back: more than the 600 s of the outbox's rule (the design, 7.5).
const SET_BACK_MS = 700_000;
// How near the page's clock must read to what the test set.
const CLOCK_WITHIN_MS = 5_000;

// The nine stores of the database `inbox` (src/core/store/db.ts), by name in order.
const STORES: readonly string[] = ["audit", "cache", "drafts", "journal", "key", "marks", "outbox", "settings", "timing"];
// A path of the gateway's origin that a test's own route answers with a page that runs nothing of the client.
const BARE_PATH = "/e2e-harness-bare";

// How long a test holds a load's document back: longer than the first of the delays after which a page whose
// stream ended syncs again (src/core/net/reconnect.ts, 1 s), so that the page the load leaves begins a sync while
// the load is under way; and shorter than that delay and the next together (3 s), after which it would begin another.
const SLOW_LOAD_MS = 2_000;
// A path of the gateway's origin that the page left by the slow load is made to begin a POST to, inside that load:
// a write, which hera serves under no such path and which WebKit refuses before it is sent. The page sends one
// such POST before the load, which hera refuses: the fixtures then know the path for one that is written to.
const WRITE_PATH = "/e2e-harness-write";
// The browser's line in the console for an answer of hera's that refuses, whatever its status.
const REFUSED_LINE = /^Failed to load resource: the server responded with a status of 4\d\d /;
// WebKit's line for a request that a load cut, as the guard reads it for the URL `url` (fixtures.ts, CUT_BY_A_LOAD):
// Playwright cuts the engine's line at its first colon, the one after the URL's scheme, into an error's name and
// its message, the message beginning two characters on. An error thrown in a page under that name and that
// message is read by the guard as the same text, in either engine.
function cutLineOf(url: string): { name: string; message: string } {
  const colon = url.indexOf(":");
  return { name: "Fetch API cannot load " + url.slice(0, colon), message: url.slice(colon + 2) + " due to access control checks." };
}

// The names, in order, of the members of what `under` names in a dump, which must be an object.
function namesOf(dumped: unknown, under: string): string[] {
  const held: unknown = typeof dumped === "object" && dumped !== null ? Reflect.get(dumped, under) : undefined;
  if (typeof held !== "object" || held === null) throw new Error("the dump holds no " + under);
  return Object.keys(held);
}

// The worker's page at the stream, once its line reads live.
async function openLive(page: Page): Promise<void> {
  await paced(page);
  await page.goto("/stream");
  await expect(page.getByTestId("freshness")).toHaveAttribute("data-state", "live", { timeout: LIVE_WAIT_MS });
}

test("theFleetAnswersItsCommands", async () => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
  const status = fleet(["status"]);
  expect(status.status, status.stderr).toBe(0);
  const said: unknown = JSON.parse(status.stdout);
  expect(said).toMatchObject({ sessions: PANES.length, titles: PANES });
  // The test asks for dev-menu's menu itself: a spec that ran before this one may have left the one before it answered.
  openForm("dev-menu");
  await expect.poll(() => paneText("dev-menu"), "dev-menu's pane shows its menu").toContain("Which policy should be used for this");
  scan();
});

test("aPageGoesOfflineAndComesBack", async ({ page, guard }) => {
  await openLive(page);
  const line = page.getByTestId("freshness");
  await goOffline(page);
  await expect(line).toHaveText(/^Offline \u00B7 last synced \d\d:\d\d/);
  await goOnline(page);
  await expect(line).toHaveAttribute("data-state", "live");
  // What the engine wrote of the requests that were cut is the test's own doing.
  takeCutLines(guard);
});

test("aHiddenPageStopsItsStream", async ({ page }) => {
  await openLive(page);
  const line = page.getByTestId("freshness"), cover = page.getByTestId("cover");
  await expect(cover).toBeHidden();
  await setVisibility(page, "hidden");
  expect(await page.evaluate(() => [document.visibilityState, document.hidden])).toEqual(["hidden", true]);
  await expect(line).toHaveAttribute("data-state", "hidden");
  await expect(cover).toBeVisible();
  await setVisibility(page, "visible");
  expect(await page.evaluate(() => [document.visibilityState, document.hidden])).toEqual(["visible", false]);
  await expect(line).toHaveAttribute("data-state", "live", { timeout: LIVE_WAIT_MS });
  await expect(cover).toBeHidden();
});

test("aTestsClockIsItsOwn", async ({ fresh, guard }) => {
  await fresh.clock.install();
  const { page } = await pairIn(fresh, uniqueName("clock"));
  const back = Date.now() - SET_BACK_MS;
  await page.clock.setSystemTime(back);
  const read = await page.evaluate(() => Date.now());
  expect(Math.abs(read - back), "how far the page's clock is from the time the test set").toBeLessThan(CLOCK_WITHIN_MS);
  await page.clock.setSystemTime(Date.now());
  expect(Math.abs(await page.evaluate(() => Date.now()) - Date.now()), "how far the page's clock is from now").toBeLessThan(CLOCK_WITHIN_MS);
  // The page signs a sync by the clock that was set back to now, and hera accepts it.
  const line = page.getByTestId("freshness");
  await goOffline(page);
  await goOnline(page);
  await expect(line).toHaveAttribute("data-state", "live");
  takeCutLines(guard);
  // A request that the page signed in the moment its clock was 700 s back was refused as stale: that too was the test's doing.
  takeLines(guard, UNAUTHORIZED_LINE);
});

test("aRouteAnswersForAPageOfADefaultContext", async ({ page }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "once in each engine, in the desktop projects");
  await openLive(page);
  // The page is loaded again under the route: a worker that the first load had registered would control this one.
  let syncs = 0;
  await page.route((url) => url.pathname === "/v1/sync", async (route) => {
    syncs += 1;
    await route.continue();
  });
  await paced(page);
  await page.reload();
  await expect(page.getByTestId("freshness")).toHaveAttribute("data-state", "live", { timeout: LIVE_WAIT_MS });
  expect(syncs, "the syncs of the page that the test's route was called for").toBeGreaterThanOrEqual(1);
  // And no worker stands over the page: none is registered, and none controls it.
  const workers = await page.evaluate(async () => "serviceWorker" in navigator
    ? { registered: (await navigator.serviceWorker.getRegistrations()).length, controlled: navigator.serviceWorker.controller !== null }
    : { registered: 0, controlled: false });
  expect(workers).toEqual({ registered: 0, controlled: false });
});

test("aLoadThatIsSlowInComingLeavesNoErrorOfThePageItLeaves", async ({ page, guard, browserName }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "once in each engine, in the desktop projects");
  await openLive(page);
  const write = readEnv().origin + WRITE_PATH;
  // In WebKit the page first sends a POST to a path of the test's own, with no load under way: it is sent, and
  // hera refuses it, with the browser's line for that in the console, which is the test's own doing.
  if (browserName === "webkit") {
    expect(await page.evaluate(async (url) => (await fetch(url, { method: "POST" })).status, write), "hera's answer to a POST that it serves no path for").toBeGreaterThanOrEqual(400);
    await expect.poll(() => guard.console.filter((line) => REFUSED_LINE.test(line)).length, "the browser's line for hera's refusal").toBe(1);
    guard.console.splice(0, guard.console.length, ...guard.console.filter((line) => !REFUSED_LINE.test(line)));
  }
  // The page is sent to Health, and the document of that load is held back by the test's route. In WebKit the page
  // that is left is made to begin the same write inside the load, as a client would that sent an answer while it
  // reloaded.
  const held = async (route: Route): Promise<void> => {
    if (browserName === "webkit") await page.evaluate((url) => { void fetch(url, { method: "POST" }).catch(() => undefined); }, write);
    await new Promise((passed) => { setTimeout(passed, SLOW_LOAD_MS); });
    await route.continue();
  };
  const ofHealth = (url: URL): boolean => url.pathname === "/health";
  await page.route(ofHealth, held);
  try {
    await paced(page);
    await page.goto("/health");
  } finally {
    await page.unroute(ofHealth, held);
  }
  await expect(page.getByTestId("freshness")).toHaveAttribute("data-state", "live", { timeout: LIVE_WAIT_MS });
  // WebKit stopped the stream of the page that was left as the load began, and refused the sync which that page
  // began a delay later, inside the load, with its line for it as an error of the page: the fixtures took that line
  // for the load's own, and nothing else, and the guard holds no error. In Chromium the load left no line.
  const syncs = cutByLoads().filter((url) => new URL(url).pathname === "/v1/sync");
  expect(cutByLoads().length, "every line the fixtures took names a sync of the page that was left: " + cutByLoads().join(" ")).toBe(syncs.length);
  if (browserName === "webkit") expect(syncs.length, "WebKit's lines for the syncs that the load cut").toBeGreaterThan(0);
  else expect(syncs, "Chromium writes no line for a request that a load cut").toEqual([]);
  // The write that the same load cut is no read, by the requests of its path that the fixtures saw sent: its line,
  // the same but for its URL, is in the guard's errors, where it fails any test that leaves it. This test takes it
  // out again.
  if (browserName === "webkit") {
    await expect.poll(() => guard.errors.map((error) => cutByALoad(error)?.href ?? error), "WebKit's line for the write that the load cut, kept by the guard").toEqual([write]);
    guard.errors.splice(0);
  }
  expect(guard.errors, "the errors thrown in the page").toEqual([]);
});

test("theLinesTextOutsideALoadStillFailsATest", async ({ page, guard }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "once in each engine, in the desktop projects");
  const synced = page.waitForRequest((request) => request.method() === "GET" && new URL(request.url()).pathname === "/v1/sync", { timeout: LIVE_WAIT_MS });
  await openLive(page);
  // WebKit's line, word for word as the guard reads it, for the sync that this page made since its load, a read
  // of this origin, thrown by the page in a task of its own while no load of the page is under way: nothing takes
  // it for a load's, in the engine whose rule it is or in the other, and the guard keeps it. Left there it fails
  // this test as it fails any, so it is taken out.
  const url = new URL((await synced).url()).href, taken = cutByLoads().length;
  await page.evaluate((line) => {
    setTimeout(() => {
      const thrown = new Error(line.message);
      thrown.name = line.name;
      throw thrown;
    }, 0);
  }, cutLineOf(url));
  await expect.poll(() => guard.errors.length, "the errors that the guard keeps").toBe(1);
  expect(guard.errors.map((error) => cutByALoad(error)?.href ?? error), "the line names the sync, as the rule reads it").toEqual([url]);
  expect(cutByLoads().length, "the lines that the fixtures took for a load's").toBe(taken);
  guard.errors.splice(0);
});

test("aPairedPagesDumpNamesWhatItKeeps", async ({ page, profile }) => {
  await openLive(page);
  const dumped: unknown = JSON.parse(await dump(page));
  expect(namesOf(dumped, "stores"), "the stores of the database inbox").toEqual(STORES);
  expect(dumped).toMatchObject({
    // The key that hera took at the pairing: the CryptoKey by its type alone, beside the device it is the key of.
    stores: { key: expect.arrayContaining([{ key: "active", value: expect.objectContaining({ private_key: "CryptoKey private", device_id: profile.deviceId }) }]) },
    // No worker stands over the page, so nothing has made a cache.
    caches: [],
    title: expect.stringMatching(/^Inbox(?: \(\d+\))?$/),
    href: readEnv().origin + "/stream",
  });
  expect(dumped, "the dump names the state of the history's entry").toHaveProperty("state");
});

test("aDumpIsRefusedForAPageThatKeepsNoDatabase", async ({ fresh }) => {
  // A page of the gateway's origin that never ran the client: the test's route answers for it, and hera hears nothing.
  const page = await fresh.newPage();
  await page.route((url) => url.pathname === BARE_PATH, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>Bare</title>" }));
  await paced(page);
  await page.goto(BARE_PATH);
  await expect(dump(page), "a dump of a page without the database reads nothing, and says so").rejects.toThrow(/keeps no database inbox/);
  // And the dump made none: a database that the dump had opened would be an empty one of the client's name.
  expect(await page.evaluate(async () => (await indexedDB.databases()).map((one) => one.name))).toEqual([]);
});
