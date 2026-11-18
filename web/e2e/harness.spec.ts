// The proof of what the stream's and the item's end-to-end tests stand on
// beyond the foundation's harness: the fixture fleet answers its commands and
// shows its panes (support/fleet.ts); a page is cut off from hera and let
// back, told that it is hidden and that it is shown, and given a clock of the
// test's own (support/page.ts); and a test's route answers for a page of a
// context of the fixtures, in both engines, since such a page is controlled
// by no service worker (fixtures.ts, `pageWorker`).
import type { Page } from "@playwright/test";
import { expect, LIVE_WAIT_MS, paced, pairIn, takeLines, test, UNAUTHORIZED_LINE } from "./fixtures";
import { readEnv } from "./support/env";
import { fleet, paneText, scan } from "./support/fleet";
import { uniqueName } from "./support/gateway";
import { goOffline, goOnline, setVisibility, takeCutLines } from "./support/page";

// The fleet's five panes, in the order `dev-fleet status` names them.
const PANES: readonly string[] = ["dev-menu", "dev-prose", "conductor-dev-steward", "dev-permission", "dev-positron"];

// How far the test's clock is set back: more than the 600 s of the outbox's rule (the design, 7.5).
const SET_BACK_MS = 700_000;
// How near the page's clock must read to what the test set.
const CLOCK_WITHIN_MS = 5_000;

// The worker's page at the stream, once its line reads live.
async function openLive(page: Page): Promise<void> {
  await paced(page);
  await page.goto("/stream");
  await expect(page.getByTestId("freshness")).toHaveAttribute("data-state", "live", { timeout: LIVE_WAIT_MS });
}

test("theFleetAnswersItsCommands", () => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
  const status = fleet(["status"]);
  expect(status.status, status.stderr).toBe(0);
  const said: unknown = JSON.parse(status.stdout);
  expect(said).toMatchObject({ sessions: PANES.length, titles: PANES });
  expect(paneText("dev-menu")).toContain("Which policy should be used for this");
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
