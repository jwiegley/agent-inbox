// The app with no network at all (the design, 9.2's last paragraph, 7.4 and
// 7.5; section 8, "A tag that the page does not hold"), against the fixture
// fleet, in both engines, each test on a device of its own whose page its
// worker controls: the shell loads from the worker's cache and the stream
// draws from the database, a routine answer given then waits and goes once
// when hera answers; each screen says what it can of what the device keeps,
// and that hera is not heard; and the screens of this phase go under the
// cover, a search's words with them, where the page draws no row of the
// History and no commit or diff of the review, which is read from hera anew
// once the page is shown.
//
// The network is taken from the whole context (`wholeOffline`): its
// navigations and its worker's requests fail as on a device with no
// network, where `goOffline` cuts the calls to hera alone, by a route,
// which WebKit hands no request of a controlled page to. A page that is
// loaded then is the worker's to answer, from its cache.
//
// Each test pairs a device of its own: a context that a failed test left
// offline would be every later test's on the worker's profile, and the last
// test shows the History.
//
// The file allows the worker (the pre-flight ruling F20), and its name sorts
// after chat-harness.spec.ts, so that the files that allow one stay each
// project's last group.
//
// What the file types and leaves, in a project. One typed operation, on a
// device of its own: option 1 of dev-menu's menu, given offline and sent
// once hera answers, which the pane takes. Three devices paired and revoked
// with their profiles. It leaves dev-menu at its prompt with no card, no
// declared question standing, and the served bundle as it was.
import type { BrowserContext, Page } from "@playwright/test";
import { expect, historyPaced, LIVE_WAIT_MS, test } from "./fixtures";
import { HEX64, openHealth, openHistory, openSettings, secondProfile, STORAGE_LINES, takeSettingsReports } from "./support/appPage";
import { bundleOf } from "./support/bundle";
import { recordLines } from "./support/chat";
import { readEnv } from "./support/env";
import { openForm, paneHolds, STRICT_TAKEN } from "./support/fleet";
import { atRest } from "./support/look";
import {
  ACT_WAIT_MS, answersOf, answerWaits, backToTheStream, dump, goOnline, HAND_MS, kept, live, member, open, openListAnew, openStream, option, outbox, question, ROW_WAIT_MS, rowOf, SECOND_WORD_MS,
  setVisibility, watch, WRITE_WAIT_MS,
} from "./support/page";
import { freshnessWords } from "./support/parity";
import { takeOfflineLines, untilControlled, wholeOffline, workerState } from "./support/worker";

test.use({ pageWorker: "allow" });

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

// The session of the fleet whose menu the first test answers, by its title.
const MENU = "dev-menu";

// The lines of C11.7 and C11.1 that a page shows while hera is not heard.
const OFFLINE_SINCE = /^Offline \u00B7 last synced \d\d:\d\d/;
const OFFLINE = /^Offline/;
const OFFLINE_SENDS = "Offline: sends within 10 min of reconnecting";
const QUEUED = "Queued: sends when hera answers";
const NOTHING_TO_SHOW = "Nothing to show while hera is unreachable";
const OFFLINE_THAT_ITEM = "Offline: that item opens when hera answers.";
// Health's line for the time of its snapshot (C10.2), with its seconds.
const AS_OF = /^as of \d\d:\d\d:\d\d$/;
// The item's route under a tag in form that names no item of any cache.
const NO_SUCH_ITEM = "/item/0000000000000000";
// A notification tag (C7.1).
const TAG = /^[0-9a-f]{16}$/;
// The word typed into the History's search before the page is hidden.
const WORD = "zebra";

// A device with no hold: what it writes takes effect at hera's next tick.
const NO_HOLD = 0;
// A test pairs a browser, waits for the fleet and for a page that finds hera again, and the first ends once a pane holds its answer.
const OFFLINE_TEST_MS = 300_000;
// How long hera has to answer the review's read, which runs git (the time e2e/review.spec.ts gives it).
const REVIEW_WAIT_MS = 30_000;

// A device of the test's own, at the stream, live, with no hold, its page under its worker.
async function ownDevice(fresh: BrowserContext): Promise<{ page: Page; deviceId: string }> {
  const { page, deviceId } = await secondProfile(fresh);
  await untilControlled(page);
  await openStream(page, NO_HOLD);
  expect(await workerState(page)).toEqual({ controlled: true, active: readEnv().origin + "/sw.js", waiting: false });
  return { page, deviceId };
}

// The ids of the items whose rows the stream draws now, in the order drawn.
async function drawn(page: Page): Promise<string[]> {
  const ids = await page.getByTestId("row").evaluateAll((rows) => rows.map((row) => row.getAttribute("data-item")));
  return ids.map((id) => id ?? "");
}

// The page, whose context is off the network, loaded again: the worker answers the load from its cache, and the
// page that comes is the client's, of the run's bundle, paired, which says that hera is not heard and since when.
async function loadedOffline(page: Page, path?: string): Promise<void> {
  if (path === undefined) await page.reload();
  else await page.goto(path);
  expect(await bundleOf(page)).toBe(readEnv().bundle);
  await expect(page.getByTestId("app")).toHaveAttribute("data-phase", "paired");
  // The line's words whole: on an item's page in one column they are the name of the dot and word in its bar (J116).
  await expect.poll(() => freshnessWords(page), { message: "the line says since when hera is not heard", timeout: LIVE_WAIT_MS }).toMatch(OFFLINE_SINCE);
}

// In the page: a wire time as the page's own zone reads its clock, HH:MM:SS.
function clockOf(at: string): string {
  return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(new Date(at));
}

// Every read of the history that `page` makes from now on, each as its query, as it was sent.
function historyReads(page: Page): () => string[] {
  const asked: string[] = [];
  page.on("request", (request) => {
    const url = request.url();
    if (request.method() === "GET" && URL.canParse(url) && new URL(url).pathname === "/v1/history") asked.push(new URL(url).search);
  });
  return () => [...asked];
}

// Every read of the router review that `page` makes from now on: how many so far.
function reviewReads(page: Page): () => number {
  let asked = 0;
  page.on("request", (request) => {
    const url = request.url();
    if (request.method() === "GET" && URL.canParse(url) && new URL(url).pathname === "/v1/router") asked += 1;
  });
  return () => asked;
}

// What hera served that a purge takes from the page (the design, 7.3): the rows of the History, and the commits
// and the files, with their diffs, of the router review. Each by its test id.
const PURGED: readonly string[] = ["history-row", "review-commit", "review-file"];

// How many of each of PURGED the page draws now, in that order.
function drawnOfHeras(page: Page): Promise<number[]> {
  return Promise.all(PURGED.map((testid) => page.getByTestId(testid).count()));
}

// The page is told that it is hidden, and its cover stands over the screen `screen`: under it the page draws no
// row of the History and no commit and no file of the review, whatever it drew of them before, which is given
// back, in PURGED's order.
async function putAway(page: Page, screen: string): Promise<number[]> {
  const cover = page.getByTestId("cover");
  await expect(page.getByTestId(screen)).toBeVisible();
  await expect(cover).toBeHidden();
  const before = await drawnOfHeras(page);
  await setVisibility(page, "hidden");
  await expect(cover, "the cover over " + screen).toBeVisible();
  await expect(page.getByTestId("app")).toHaveAttribute("data-covered", "true");
  for (const testid of PURGED) await expect(page.getByTestId(testid), "under the cover over " + screen + ", the page's " + testid).toHaveCount(0);
  return before;
}

// The page is told that it is shown again: the cover is gone, the screen `screen` stands, and the page is live.
async function shownAgain(page: Page, screen: string): Promise<void> {
  await setVisibility(page, "visible");
  await expect(page.getByTestId("cover")).toBeHidden();
  await expect(page.getByTestId(screen)).toBeVisible();
  await live(page);
}

test("theShellLoadsOfflineAndTheStreamDrawsFromTheDatabase", async ({ fresh, guard }) => {
  test.setTimeout(OFFLINE_TEST_MS);
  openForm(MENU);
  const seen = watch(fresh);
  const { page } = await ownDevice(fresh);
  const menu = question(page, MENU);
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  // The card is made twice (the gateway's own), and while the list is shown what comes or changes stands at its
  // end (J91). Once that is over the page is loaded anew, which opens the list sorted, as a load from the database will draw it.
  await page.waitForTimeout(SECOND_WORD_MS);
  await openListAnew(page);
  await expect(menu).toBeVisible({ timeout: ROW_WAIT_MS });
  await expect(answersOf(menu), "the row of a routine question offers its answers").not.toHaveCount(0);
  const id = (await menu.getAttribute("data-item")) ?? "";
  const rows = await drawn(page);
  expect(rows, "the rows of the stream as the page is put away").toContain(id);

  // The page is put away, as a phone is: its stream ends, and nothing changes its database from here. Its list is
  // one the page opens anew when it is shown again (J91), and is read of the page no more until then.
  const reported = seen.responses("POST", "/v1/presence").length;
  await setVisibility(page, "hidden");
  await expect(page.getByTestId("freshness")).toHaveAttribute("data-state", "hidden");
  // The page tells hera that the device left the front (CC-16), and that report is let land before the page is
  // loaded again: WebKit refuses a call that a load cuts, and the guard takes a write so refused for an answer lost
  // (web/README.md, the line of WebKit's that is kept from the guard), which this report, met by the load on a
  // loaded machine, was not.
  await expect.poll(() => seen.responses("POST", "/v1/presence").length, { message: "hera's answer to the report that the device left the front", timeout: WRITE_WAIT_MS })
    .toBeGreaterThan(reported);

  await wholeOffline(fresh, true);
  try {
    // Opened again with no network: the shell, and the same rows, from the database.
    await loadedOffline(page);
    await expect.poll(() => drawn(page), "the rows of the stream, drawn from the database").toEqual(rows);
    await expect(page.getByTestId("stream-clear")).toHaveCount(0);

    // A routine answer waits on the device, and nothing is sent.
    const strip = await recordLines(page);
    await open(page, rowOf(page, id));
    await expect(page.getByTestId("bar-offline")).toHaveText(OFFLINE_SENDS);
    await option(page, "1").click();
    await expect.poll(async () => (await strip.strip()).map(([line]) => line), "the strip after the tap").toContain(QUEUED);
    await expect.poll(() => outbox(page), "the outbox keeps the answer").toEqual([expect.objectContaining({ kind: "answer", target: id, key: "1" })]);
    await backToTheStream(page);
    await answerWaits(page, id);
    expect(seen.bodies("POST", "/answer"), "nothing is sent while there is no network").toEqual([]);
  } finally {
    await wholeOffline(fresh, false);
  }

  // The network is back: the window is told `online`, at which the page skips the rest of the delay it waits out
  // (7.4; `goOnline` of support/page.ts, whose own route was never set here), it is live, and the answer reaches
  // hera, once.
  await goOnline(page);
  await expect.poll(() => seen.responses("POST", "/v1/items/" + id + "/answer").map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
  await paneHolds(MENU, STRICT_TAKEN);
  await expect.poll(() => outbox(page), "the outbox once the answer has gone").toEqual([]);
  expect(seen.bodies("POST", "/answer")).toHaveLength(1);
  // What the engine wrote of the requests that found no network is the test's own doing: the page did ask.
  expect(takeOfflineLines(guard), "the engine's lines for the requests that found no network").toBeGreaterThan(0);
});

test("whatEachScreenShowsOffline", async ({ fresh, guard, browserName }) => {
  test.setTimeout(OFFLINE_TEST_MS);
  const env = readEnv();
  const { page, deviceId } = await ownDevice(fresh);
  await expect(page.getByTestId("row").first()).toBeVisible({ timeout: ROW_WAIT_MS });

  await wholeOffline(fresh, true);
  try {
    await loadedOffline(page);
    // An item that the cache holds and the stream draws, and no chat, whose tag opens the chat's own screen: its id,
    // and its tag as the cache keeps it.
    const id = (await page.locator('[data-testid="row"]:not([data-kind="chat"])').first().getAttribute("data-item", { timeout: ACT_WAIT_MS })) ?? "";
    const tag = member(await kept(page, "cache", "item:" + id), "tag");
    expect(typeof tag === "string" && TAG.test(tag), "the tag of the cached item " + id).toBe(true);
    const health = await kept(page, "cache", "health");

    // The History keeps nothing on the device (7.3): no row, and the list's own line.
    await openHistory(page);
    await expect(page.getByTestId("history-line")).toHaveText(NOTHING_TO_SHOW, { timeout: ACT_WAIT_MS });
    await expect(page.getByTestId("history-row")).toHaveCount(0);

    // Health: the snapshot of the last sync, which the cache keeps, with the time it is of; and this device.
    await openHealth(page);
    await expect(page.getByTestId("health-freshness")).toHaveText(OFFLINE_SINCE);
    const at = member(health, "at");
    expect(typeof at, "the time of the cached snapshot").toBe("string");
    await expect(page.getByTestId("health-as-of")).toHaveText("as of " + (await page.evaluate(clockOf, String(at))));
    await expect(page.getByTestId("health-as-of")).toHaveText(AS_OF);
    await expect(page.locator('[data-testid="health-section"][data-section="gateway"] [data-testid="health-row"][data-row="env"] [data-testid="health-value"]'))
      .toHaveText(String(member(member(health, "gateway"), "env")));
    expect(await page.getByTestId("health-section").count(), "the sections of the cached snapshot").toBeGreaterThan(1);
    const device = page.getByTestId("this-device");
    await expect(device.getByTestId("device-id")).toHaveText(deviceId);
    await expect(device.getByTestId("device-fingerprint")).toHaveText(HEX64);
    await expect(device.getByTestId("device-storage")).toBeVisible();
    expect(STORAGE_LINES).toContain(await device.getByTestId("device-storage").textContent());
    await expect(device.getByTestId("device-bundle")).toHaveText(env.bundle);

    // The review is hera's to serve: its read fails, and the screen says the connection's line.
    await page.getByTestId("review-open").click();
    await expect(page.getByTestId("review")).toBeVisible();
    await expect(page.getByTestId("review-line")).toHaveText(OFFLINE, { timeout: ACT_WAIT_MS });
    await expect(page.getByTestId("review-commit")).toHaveCount(0);
    await page.getByTestId("review-back").click();
    await expect(page.getByTestId("health")).toBeVisible();

    // Settings, whole: every setting is the device's own. Web push alone asks hera: where the browser has it, its
    // choice among the notifications' waits under the connection's line, beside `Off`, which does not wait (J238).
    // Elsewhere the block holds the two choices that browser has, `Off` and the page's own, which ask hera nothing,
    // under no line: the file allows the worker, through which a page raises its own.
    await openSettings(page);
    for (const part of ["theme-setting", "hold", "full-swipe", "quick-replies", "roster", "settings-storage", "ha-path", "install-hint"])
      await expect(page.getByTestId(part), "Settings' " + part).toBeVisible();
    await expect(page.locator('[data-testid="device-row"][data-own="true"]')).toHaveAttribute("data-device", deviceId);
    expect(STORAGE_LINES).toContain(await page.getByTestId("settings-storage").textContent());
    const notifications = page.getByTestId("notifications"), always = page.getByTestId("notify-always");
    await expect(notifications).toBeVisible();
    if (browserName === "chromium") {
      await expect(page.getByTestId("notify-line")).toHaveText(OFFLINE, { timeout: ACT_WAIT_MS });
      await expect(notifications).toHaveAttribute("data-push", "unknown");
      await expect(always).toBeDisabled();
      await expect(page.getByTestId("notify-off")).toBeEnabled();
      await expect(page.getByTestId("notify-none")).toHaveCount(0);
    } else {
      await expect(notifications).toHaveAttribute("data-push", "unsupported");
      await expect(notifications.getByRole("radio")).toHaveText(["Off", "While an Inbox tab is open"]);
      await expect(page.getByTestId("notify-off")).toBeEnabled();
      await expect(page.getByTestId("notify-none")).toHaveCount(0);
      await expect(page.getByTestId("notify-line")).toHaveCount(0);
    }
    expect(await always.count(), "the choice of web push, which only a browser with web push draws").toBe(browserName === "chromium" ? 1 : 0);
    await takeSettingsReports(guard, browserName, 1);

    // The Fleet is kept in memory only (C1.6): the list's own line.
    await page.getByTestId("nav-fleet").click();
    await expect(page.getByTestId("fleet")).toBeVisible();
    await expect(page.getByTestId("fleet-line")).toHaveText(NOTHING_TO_SHOW, { timeout: ACT_WAIT_MS });
    // The Fleet's line stands before its first read of hera has begun: the screen begins that read at the session's
    // next tick, and it draws the line of a hera that is not heard at once. The load below would fall on that read,
    // the first of the Fleet's in this worker: WebKit refuses a read that a page begins while a load of it is under
    // way and writes a line for it, which the guard takes for the load's own only where it has seen a read of that
    // path before (fixtures.ts, `cutByLoads`; measured 2026-12-18 in webkit-desktop, six runs: the load began 13 ms
    // after the Fleet was drawn, the read was refused inside it in four, each of which failed by that line, and
    // was sent before it in the two that passed). So the screen is left at rest, its read begun and failed.
    await atRest(page, "fleet");

    // A link to an item of the cache opens that item, from the cache.
    await loadedOffline(page, "/item/" + String(tag));
    await expect(page.getByTestId("item")).toHaveAttribute("data-item", id);
    await expect(page).toHaveURL(env.origin + "/item/" + String(tag));

    // A link to an item that no cache holds: the stream, with its line.
    await loadedOffline(page, NO_SUCH_ITEM);
    await expect(page.getByTestId("stream-line")).toHaveText(OFFLINE_THAT_ITEM, { timeout: ACT_WAIT_MS });
    await expect(page).toHaveURL(env.origin + "/stream");
    await expect(page.getByTestId("app")).toHaveAttribute("data-route", "stream");
  } finally {
    await wholeOffline(fresh, false);
  }
  await goOnline(page);
  expect(takeOfflineLines(guard), "the engine's lines for the requests that found no network").toBeGreaterThan(0);
});

test("theNewScreensGoUnderTheCoverAndASearchsWordsGoWithIt", async ({ fresh, guard, browserName }) => {
  test.setTimeout(OFFLINE_TEST_MS);
  const { page } = await ownDevice(fresh);
  const reads = historyReads(page), reviews = reviewReads(page);
  // What the page drew of hera's before each time it was put away, which is noted with the test: a count of none
  // there says that the purge had nothing to take, and the check under the cover nothing to find.
  const drew: string[] = [];
  const away = async (screen: string): Promise<void> => {
    drew.push(screen + ": " + (await putAway(page, screen)).map((count, at) => String(count) + " " + String(PURGED[at])).join(", "));
  };

  // The History, with a word in its search, which hera was asked for.
  await openHistory(page);
  const field = page.getByTestId("history-search");
  await page.waitForTimeout(HAND_MS);
  await field.fill(WORD);
  await expect(page.getByTestId("history")).toHaveAttribute("data-searching", "true", { timeout: ACT_WAIT_MS });
  await expect.poll(() => reads().filter((query) => query.includes("q=" + WORD)).length, { message: "the search asks hera", timeout: ACT_WAIT_MS }).toBe(1);

  // Under the cover the History reads nothing; shown again, its word went with the purge, and it reads its page
  // again, with no search among what it asks. That is a second showing on the one device, behind the first and the
  // search: late in a whole run, where a showing reads five pages, the three are eleven pages inside two seconds, of
  // which hera gives a device ten (the whole run of 2026-11-28, in chromium-desktop: the fifth page of the second
  // showing was answered 429). So the page stays under its cover until the device has the pages for it
  // (`historyPaced`), which on a new fleet, where a showing reads one page, is no wait at all.
  await away("history");
  const asked = reads().length;
  // The words are gone at the hide itself, and are looked for before the pacing's wait as well as after it: a purge
  // that came only some seconds after the hide would else pass behind a wait of up to a minute.
  await expect(field).toHaveValue("");
  expect(await dump(page), "what the page keeps, at the hide").not.toContain(WORD);
  await historyPaced(page);
  expect(reads().length, "the History's reads while the page was hidden").toBe(asked);
  await shownAgain(page, "history");
  await expect(field).toHaveValue("");
  await expect(page.getByTestId("history")).not.toHaveAttribute("data-searching", "true");
  await expect.poll(() => reads().length, { message: "the History reads its page again", timeout: ACT_WAIT_MS }).toBeGreaterThan(asked);
  expect(reads().slice(asked).filter((query) => query.includes("q=")), "the searches asked after the page was shown again").toEqual([]);
  expect(await dump(page), "what the page keeps, after a search").not.toContain(WORD);

  // Health, the review over it, and Settings.
  await openHealth(page);
  await away("health");
  await shownAgain(page, "health");
  // The review, once hera has answered its read, which runs git: under the cover its commits and its diffs are
  // gone from the page, and shown again it is read from hera anew, once.
  const answered = page.waitForResponse((answer) => answer.request().method() === "GET" && new URL(answer.url()).pathname === "/v1/router", { timeout: REVIEW_WAIT_MS });
  await page.getByTestId("review-open").click();
  await expect(page.getByTestId("review")).toBeVisible();
  const served = await answered;
  expect(served.status(), "hera's answer to the review's read").toBe(200);
  // As many commits and files as hera served are drawn, as e2e/review.spec.ts holds: what the cover is to take.
  const review: unknown = await served.json(), commits: unknown = member(review, "commits"), files: unknown = member(review, "files");
  if (!Array.isArray(commits) || !Array.isArray(files)) throw new Error("hera's review lists no commits or no files");
  // The count has a floor: with no file served the cover would have nothing of the review to take, and the check
  // under it nothing to find.
  expect(files.length, "the files of hera's review, which the cover is to take").toBeGreaterThan(0);
  await expect(page.getByTestId("review-commit")).toHaveCount(commits.length, { timeout: ACT_WAIT_MS });
  await expect(page.getByTestId("review-file")).toHaveCount(files.length);
  await expect(page.getByTestId("review-line")).toHaveCount(0);
  const read = reviews();
  await away("review");
  expect(reviews(), "the review's reads while the page was hidden").toBe(read);
  await shownAgain(page, "review");
  await expect.poll(reviews, { message: "the review is read again once the page is shown", timeout: REVIEW_WAIT_MS }).toBe(read + 1);
  await page.getByTestId("review-back").click();
  await openSettings(page);
  await away("settings");
  await shownAgain(page, "settings");
  test.info().annotations.push({ type: "what the page drew of hera's before each hide", description: drew.join(" | ") });
  // Settings was drawn once.
  await takeSettingsReports(guard, browserName, 1);
});
