// Updates end to end (the design, 9.3, 7.8 and section 11's two pages for
// updates; Review Focus 1 and 2; John's ruling of 2026-12-03), against the
// fixture fleet, in both engines, with two bundles of the same sources
// served in turn (support/bundle.ts): a page whose tab has something over
// its root reads `Update ready` and offers Reload in Settings and in Health,
// and its Reload takes the new bundle and the new worker; a tab with nothing
// to lose reloads by itself, once, while it is hidden, its list standing
// where it stood, and in the moment after it was shown again unless an
// input of his came first, on the stream's root and on an item's page
// alike, which then shows that item; a field that holds text keeps a tab,
// whichever screen's; a tab he looks at reloads for nothing by itself, the
// stream's root included, and `Update ready` beside its freshness line is
// the one press that reloads it, whose coming moves nothing; but a shown
// tab that he leaves alone for two minutes, with nothing to lose, reloads
// by itself (J209, 2026-12-09), a pointer that moves beginning the two
// minutes anew and a draft in a chat's composer keeping the tab, from the
// stream, a chat and the Fleet alike, each of which it then stands on; a
// page loaded
// from the worker's kept index of the earlier build loads itself anew, once,
// in the moment after its load (in Chromium); a navigation
// takes the new bundle's index from the network whatever the old worker's
// cache holds; of two tabs, the one that holds a draft in a sheet stays
// where it is through the other's Reload, keeps its draft, and takes the
// update at its own; an answer in its hold keeps a tab from reloading;
// Reload asks before it drops a Positron draft; and a Reload whose takeover
// outlasts the wait it is given, the first bundle's worker being kept busy,
// still loads the page, on the new bundle (W7's Task 40, in Chromium).
//
// The ruling ("If there is a button under my cursor, there should never,
// ever, be any way in which the content under that cursor can change without
// me explicitly changing it") changed one rule this file held: until it, a
// tab on the stream's root with nothing to lose reloaded by itself whenever
// it heard of another bundle, shown or not, and a tab on any other route
// never did. And J209 turned one rule of that ruling's: a shown tab reloaded
// for nothing by itself, however long he left it, and a fix served on
// 2026-12-09 never reached the tab he had in front.
//
// How a page hears of the other bundle. A page that is live hears it by
// itself, in the `health` frame that hera sends when its stream next wakes,
// 15 s at the latest (C2.4), and a page that syncs hears it in that sync. A
// page that is hidden has no stream, and looks at hera's build list a
// moment after it was hidden and every 20 s from then (`HIDE_LOOK_MS` and
// `HIDDEN_LOOK_MS` of src/core/app/inboxApp.ts); shown again, it looks at
// once, and syncs. So that no test's page hears while the test is
// still on its way to it, the bundle is replaced while the page is put
// away, as a phone lies in a pocket while the build session rebuilds:
// hidden, its stream ended. Shown again, it hears then (`servedWhileAway`),
// within the 20 s of its first look in every test but the one that waits
// for that look. The pages that are left open and shown meanwhile, the
// second tab's, which holds a sheet, and the one John looks at, are held to
// what they read by their streams alone.
//
// Each test pairs a device of its own, so that what a page keeps of the
// second bundle, its worker, its cache and the record of the bundle it
// reloaded for, goes with the test's profile and never stands on the
// worker's. Each ends, whatever became of it, with the first bundle served
// again and its page brought back to it (`backToFirstBundle`): every spec
// after this one stands on the first. And after each test, whatever became
// of that end, the first bundle is served once more, by the file's own
// `afterEach`: a test that Playwright timed out may never reach its own
// end, and a restoration that failed after a body that failed is not told,
// and either would leave the second bundle served to every later spec of
// the run, which compares against the bundle the run began with. The copy
// is file work and one question to the gateway, and needs no page.
//
// The file allows the worker (the pre-flight ruling F20), and its name sorts
// after chat-harness.spec.ts, so that the files that allow one stay each
// project's last group.
//
// What the file types and leaves, in a project. Typed operations: one in a
// phone project, the answer to a poll declared for dev-prose, `> Keep` in its
// pane; two in a desktop project, that answer and one message to
// dev-positron, typed into its pane after its hold. Fifteen devices paired in
// chromium-desktop, fourteen in webkit-desktop and thirteen in a phone project, each revoked with its
// profile. It leaves dev-menu's menu open, as it asked for it, no declared
// question standing, dev-positron at its prompt, and the first bundle served.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { BrowserContext, Locator, Page, Route } from "@playwright/test";
import { expect, paced, takeLines, test, UNAUTHORIZED_LINE, WORKER_WAIT_MS } from "./fixtures";
import type { Guard } from "./fixtures";
import { declaredPoll, keepRecorded, markWindow, openHealth, openSettings, PROSE, sameWindow, secondProfile, takeSettingsReports, toTheStream } from "./support/appPage";
import { backToFirstBundle, bundleOf, secondBundle, serveBundle, serveFirstBundle } from "./support/bundle";
import { openChat, ownDevice, said } from "./support/chat";
import { readEnv } from "./support/env";
import { declare, openForm, scan, typedIn, typedOnce } from "./support/fleet";
import { webRoot } from "./support/gateway";
import {
  ACT_WAIT_MS, CHANGED_SETTLE_MS, dump, HOLD_S, listedIds, live, member, open, openItem, openStream, outbox, RECORDED_WAIT_MS, ROW_WAIT_MS, putAway, rowOf, setVisibility, shownAtHisHand, waitedOut, WRITE_WAIT_MS,
} from "./support/page";
import { freshnessWords } from "./support/parity";
import { addressPerMinute } from "./support/restart";
import { cacheContents, untilControlled, workerState } from "./support/worker";

test.use({ pageWorker: "allow" });

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

// Whatever became of a test, and of its own end: the run's gateway serves the first bundle to the test after it.
test.afterEach(() => serveFirstBundle());

// The lines of 9.3 that a page shows (the contracts' C11.7 and the design's own words): the freshness line's
// segment, which beside the whole line is the button that reloads, the control, and the question before a Positron draft is dropped.
const UPDATE_READY = "Update ready";
const RELOAD = "Reload";
const RELOAD_DROPS_DRAFT = "Reload and lose the Positron draft?";
// The strip's line for A of the poll that the hold's test answers (C11), which names the option by its label, `Keep` (support/appPage.ts).
const ANSWERED_A = "Answered Keep \u00B7 " + PROSE;

// The sessions of the fleet that the two tabs' test and the Positron test ask through, by their titles.
const MENU = "dev-menu";
const POSITRON = "dev-positron";
// What the second tab writes into the Reply's sheet and leaves there.
const DRAFT = "keep this draft";
// The question declared for dev-positron, whose menu is the way into that session's chat, with its two options.
const POSITRON_ASK = "Rebuild the fixture bundle on lane nine?";
const POSITRON_DECLARATION: readonly string[] = ["--ask", POSITRON_ASK, "--option", "A|Rebuild it", "--option", "B|Leave it"];
// What John sends in dev-positron's chat, and what he then leaves half written in its composer.
const MESSAGE = "Lane nine can wait for the rebuild.";
const HALF_WRITTEN = "half a thought about lane nine";

// The worker's script, the build's list, and the key that the worker keeps the index under (9.2).
const WORKER_SCRIPT = "/sw.js";
const BUILD_LIST = "build.json";
const INDEX_KEY = "/index.html";
// The client's own build, the bundle a run begins with.
const DIST = join(webRoot, "dist");
// The record of the bundle a tab last reloaded for by itself: its store and its key (src/core/store/marks.ts).
const MARKS = "marks";
const RELOADED = "reloaded";
// The store and the key of John's settings (src/core/store/settings.ts).
const SETTINGS = "settings";
// The name, on a page's window, of the function by which the page tells the test of itself (`tellings`), and
// what is told: a word of a control's `aria-busy`, a state of the worker that waited, and a load of the page.
const TOLD = "inboxE2eTold";
const BUSY = "busy ";
const WORKER = "worker ";
const LOADED = "loaded";

// How long a page has to stand on the next bundle once it was told to reload: the takeover that a Reload waits
// for first, 5 s at the most (`TAKEOVER_MS` of src/ports.ts), and the load.
const RELOAD_WAIT_MS = 30_000;
// That wait, as src/ports.ts has it, which exports none of its constants: how long a takeover is waited for at the most.
const TAKEOVER_MS = 5_000;
// A file of a build that no bundle holds, by a name that a build's file may have: a worker answers a request for
// it from the network, its cache lacking it (`cached` of src/sw/rules.ts).
const KEPT_BUSY = "/assets/kept-busy.js";
// How long a live page has to hear of another bundle by its stream alone: hera says it when the stream next
// wakes, by its keepalive at the latest, 15 s (C2.4; `keepalive_s` of gateway/agent_inbox/context.py).
const HERAS_WAKE_MS = 15_000;
const HEARD_WAIT_MS = HERAS_WAKE_MS + 15_000;
// How long hera has to record an answer after a hold of HOLD_S seconds.
const RECEIPT_WAIT_MS = HOLD_S * 1_000 + RECORDED_WAIT_MS;
// How long hera has to say a Positron question just declared a second time: its row, read at the first
// revision, is drawn withheld again at the second until its text is read anew (the same time as
// e2e/chat-positron.spec.ts gives it).
const SECOND_WORD_MS = 12_000;
// What a test of this file asks of hera beyond the loads that `paced` counts (fixtures.ts): a worker's install,
// eleven requests, twice, the second bundle's and the first's again at the test's end, and the loads that its
// page makes by itself with their syncs, some forty requests in all. hera gives one address so many requests a
// minute and answers 429 beyond them; so each test ends by letting the address earn those forty back before the
// next test pairs its browser. The wait is the limit's own: forty requests at what the run's gateway gives an
// address a minute as its gateway.toml stands (addressPerMinute of support/restart.ts), which is 800 ms at the
// run's 3,000 and would be 8 s at production's 300, the number the wait was first written for.
const SPENT_REQUESTS = 40;
function earnedBackMs(): number {
  return Math.ceil(SPENT_REQUESTS * 60_000 / addressPerMinute());
}
// Chromium's own line in the console for a request that was refused at the socket, as a route of a test refuses one.
const REFUSED_LINE = "Failed to load resource: net::ERR_CONNECTION_REFUSED";
// How often a hidden page looks at hera's build list (`HIDDEN_LOOK_MS` of src/core/app/inboxApp.ts), and how long
// a page that was shown again may still reload by itself (`SHOWN_GRACE_MS` of src/core/app/unseen.ts).
const HIDDEN_LOOK_MS = 20_000;
const SHOWN_GRACE_MS = 1_000;
// The heights of a window that a test tries, tallest first, until the stream's list is taller than its pane by
// LIST_DOWN_LEAST; and how far the test then scrolls that list down at the most, in px. The fleet's questions
// are few, dev-menu's among them, and how many the Inbox lists is the gateway's to say.
const LOW_WINDOWS: readonly number[] = [320, 260, 220, 190, 160];
const LIST_DOWN_LEAST = 24;
const LIST_DOWN = 60;
// What a test types into the field of a new quick reply, in Settings, and leaves there.
const HALF_A_REPLY = "Go ahead, and";
// For how long a shown page must be left alone before it reloads by itself (`IDLE_RELOAD_MS` of src/core/app/unseen.ts),
// and how far short of that, and past it, a case puts the page's clock: the rest is the machine's own time.
const IDLE_RELOAD_MS = 120_000;
const LEFT_SHORT_MS = 1_500;
// What a case writes into the composer of dev-prose's chat and leaves there.
const CHAT_DRAFT = "Keep the index as it is, and";
// How often J is pressed at the most to bring the selection to a row of the stream.
const J_MOST = 40;
// A test pairs a browser, installs two workers and loads its page several times; the tests that wait for the
// fleet, for a hold and for a pane take longer.
const UPDATE_TEST_MS = 240_000;
const FLEET_TEST_MS = 360_000;

interface Bundle { dir: string; bundle: string }

// What the worker's cache of the bundle in `dir` must be: the one cache, under the bundle's name, with the index
// under its key and the files that the bundle's list names, sorted.
function cacheOf(dir: string): { name: string; paths: string[] } {
  const list: unknown = JSON.parse(readFileSync(join(dir, BUILD_LIST), "utf8"));
  const bundle = member(list, "bundle"), files = member(list, "files");
  if (typeof bundle !== "string" || !Array.isArray(files)) throw new Error(join(dir, BUILD_LIST) + " is no list of a build");
  return { name: "inbox-" + bundle, paths: [INDEX_KEY, ...files.map(String)].sort() };
}

// A device of the test's own, its page on Health, live, under its worker, which is the first bundle's with none
// waiting behind it, and whose one cache is the first bundle's.
async function ownPage(fresh: BrowserContext): Promise<Page> {
  const { page } = await secondProfile(fresh);
  page.setDefaultTimeout(ACT_WAIT_MS);
  await untilControlled(page);
  await live(page);
  expect(await bundleOf(page)).toBe(readEnv().bundle);
  expect(await workerState(page)).toEqual({ controlled: true, active: readEnv().origin + WORKER_SCRIPT, waiting: false });
  expect(await cacheContents(page)).toEqual([cacheOf(DIST)]);
  return page;
}

// The bundle of `dir` served while `page` is put away (`putAway`), and the page shown again with John at it: hidden,
// the page ends its stream, and its look at hera's build list as it is hidden, which is over before the bundle is
// served, finds the bundle it is; shown, it looks again and syncs, and hears the bundle now served. It is shown under his pointer (`shownAtHisHand`), so that it
// reloads for nothing by itself in the moment after the showing, whatever its route: what the page does with what
// it heard, and so what the caller awaits, is the test's.
async function servedWhileAway(page: Page, dir: string): Promise<void> {
  await putAway(page);
  await serveBundle(dir);
  await shownAtHisHand(page);
}

// The page is the bundle `bundle`'s within RELOAD_WAIT_MS: it was loaded again, by itself or by its Reload. While
// a load is under way the page has no document to read, which is read as no bundle yet.
async function loadedInto(page: Page, bundle: string): Promise<void> {
  await expect.poll(() => bundleOf(page).catch(() => null), { message: "the bundle of the page, loaded again", timeout: RELOAD_WAIT_MS }).toBe(bundle);
}

// The page stands on the second bundle and on nothing of the first: it is live and reads no update, a worker
// controls it and none waits, and the origin's one cache is the second bundle's, whole. The first bundle's
// cache is deleted by the second's worker as it becomes active (9.2), so the one cache says whose worker is.
async function onTheSecondAlone(page: Page, second: Bundle): Promise<void> {
  await live(page);
  expect(await bundleOf(page)).toBe(second.bundle);
  await expect(page.getByTestId("freshness")).toHaveAttribute("data-update", "current");
  await expect.poll(() => freshnessWords(page)).not.toContain(UPDATE_READY);
  await expect.poll(() => cacheContents(page), { message: "the caches of the origin", timeout: WORKER_WAIT_MS }).toEqual([cacheOf(second.dir)]);
  await expect.poll(() => workerState(page), { message: "the page's worker", timeout: WORKER_WAIT_MS }).toEqual({ controlled: true, active: readEnv().origin + WORKER_SCRIPT, waiting: false });
}

// A worker of the page's registration has installed and waits behind the active one, within the time an
// install has, and the page, whose window the test marked before (`markWindow`), was not loaded again as it
// came to wait: that is the moment a tab with nothing to lose reloads at (9.3). A page that was loaded again
// ends the wait at once, since the worker it reloaded for waits no more.
async function aWorkerWaits(page: Page): Promise<void> {
  const waits = (): Promise<boolean> => workerState(page).then((state) => state.waiting, () => false);
  const same = (): Promise<boolean> => sameWindow(page).catch(() => false);
  await expect.poll(async () => (await waits()) || !(await same()), { message: "a worker waits behind the active one, or the page was loaded again", timeout: WORKER_WAIT_MS }).toBe(true);
  expect(await sameWindow(page), "the page was not loaded again as the worker came to wait").toBe(true);
}

// The page reads that an update is ready, and has not been loaded again for it: its line says so, and its bundle is the first. The line's words are read whole
// (`freshnessWords`): on an item's page in one column the line is its dot and one word in the bar (J116), and says the rest in its name.
async function readsUpdateReady(page: Page, within: number = ACT_WAIT_MS): Promise<void> {
  const line = page.getByTestId("freshness");
  await expect(line).toHaveAttribute("data-update", "ready", { timeout: within });
  await expect.poll(() => freshnessWords(page)).toContain(UPDATE_READY);
  expect(await bundleOf(page)).toBe(readEnv().bundle);
}

// What a page tells the test of itself from now on, in the order it comes, kept in the test's process, since
// the page that tells it is loaded again a moment later: a list that grows. The page tells by the function
// that the test puts on its window (TOLD), which a load of the page keeps there; and each load of the page's
// own frame, as its request is made, joins the list as LOADED. Once for a page.
async function tellings(page: Page): Promise<string[]> {
  const told: string[] = [];
  await page.exposeFunction(TOLD, (word: string) => { told.push(word); });
  page.on("request", (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) told.push(LOADED);
  });
  return told;
}

// As `tellings`, each word with when it came to the test, in milliseconds of the test's own clock. Once for a
// page, and in the place of `tellings`.
async function timedTellings(page: Page): Promise<{ word: string; at: number }[]> {
  const told: { word: string; at: number }[] = [];
  await page.exposeFunction(TOLD, (word: string) => { told.push({ word, at: Date.now() }); });
  page.on("request", (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) told.push({ word: LOADED, at: Date.now() });
  });
  return told;
}

// In the page: from now on each word that `aria-busy` of the control `testid` takes is told to the test, after
// `said`, with `none` for no word.
function tellBusy(p: { testid: string; said: string; binding: string }): void {
  const control = document.querySelector('[data-testid="' + p.testid + '"]');
  if (control === null) throw new Error("the page draws no control " + p.testid);
  new MutationObserver(() => {
    const tell: unknown = Reflect.get(window, p.binding);
    if (typeof tell === "function") tell(p.said + (control.getAttribute("aria-busy") ?? "none"));
  }).observe(control, { attributes: true, attributeFilter: ["aria-busy"] });
}

// In the page: from now on each state that the worker which waits now comes to is told to the test, after
// `said`. It throws where none waits.
async function tellTakeover(p: { said: string; binding: string }): Promise<void> {
  const waiting = (await navigator.serviceWorker.getRegistration())?.waiting ?? null;
  if (waiting === null) throw new Error("no worker of the page's registration waits");
  waiting.addEventListener("statechange", () => {
    const tell: unknown = Reflect.get(window, p.binding);
    if (typeof tell === "function") tell(p.said + waiting.state);
  });
}

// The page's control `testid` tells the test each word of its `aria-busy` from now on, into `told`'s list.
async function busyTold(page: Page, testid: string): Promise<void> {
  await page.evaluate(tellBusy, { testid, said: BUSY, binding: TOLD });
}

// The record of the store `store` of the page's database under `key`, as the page keeps it now; undefined for none.
async function kept(page: Page, store: string, key: string): Promise<unknown> {
  const records: unknown = member(member(JSON.parse(await dump(page)), "stores"), store);
  if (!Array.isArray(records)) throw new Error("the dump names no store " + store);
  return member(records.find((record: unknown) => member(record, "key") === key), "value");
}

// In the page: the bundle that the index kept under `key` in the cache `name` carries in its mark; null where
// the cache keeps no such index, or the index no mark.
async function cachedIndexBundle(p: { name: string; key: string }): Promise<string | null> {
  const index = await caches.match(p.key, { cacheName: p.name });
  if (index === undefined) return null;
  return /<meta name="inbox-bundle" content="([0-9a-f]{64})">/.exec(await index.text())?.[1] ?? null;
}

// A test's end: the first bundle is served again and `page` brought back to it, the other
// pages of its profile closed first, since a page that an old worker still controls keeps that worker's
// registration from being replaced. The page is shown before, with John at it (`shownAtHisHand`), where it still
// answers, a page whose load never ended being given ACT_WAIT_MS to: a page that he looks at reloads for nothing
// by itself, whatever it hears of the bundle served again, and so is loaded by nothing but the helper's own
// loads; a hidden page looks at hera's build list, and would be loaded again by itself for the first bundle
// while the helper is at work on it. (Until 2026-12-03 it was the other way about: a tab on the stream's root
// reloaded as it heard, shown or not, a hidden page heard nothing, and this end put the page away.) And the
// address is let earn back what the test spent of hera's limit (earnedBackMs).
async function backToTheFirst(page: Page, others: readonly Page[] = []): Promise<void> {
  for (const other of others) await other.close();
  let late: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([shownAtHisHand(page).catch(() => undefined), new Promise((lapsed) => { late = setTimeout(lapsed, ACT_WAIT_MS); })]);
  clearTimeout(late);
  await backToFirstBundle(page);
  await page.waitForTimeout(earnedBackMs());
}

// What a test does once the second bundle may be served, `body`, and the test's end whatever became of it
// (`backToTheFirst`, with `page` and the `others` as they are then), as a `finally` has it. Where the body
// failed, the test fails by the body's failure, and what its end came to besides is not told.
async function endingOnTheFirst(page: Page, others: readonly Page[], body: () => Promise<void>): Promise<void> {
  try {
    await body();
  } catch (failure) {
    await backToTheFirst(page, others).catch(() => undefined);
    throw failure;
  }
  await backToTheFirst(page, others);
}

// The row of the item `id` selected by J, with the focus in it, as a key that writes from the stream needs it
// (web/README.md, "The waits a spec respects"): J is pressed until the selection stands on that row.
async function selectedByJ(page: Page, id: string): Promise<Locator> {
  const row = rowOf(page, id), selected = page.locator('[data-testid="row"][data-selected="true"]');
  for (let presses = 0; presses < J_MOST; presses += 1) {
    if ((await selected.count()) === 1 && (await selected.getAttribute("data-item")) === id) break;
    await page.keyboard.press("j");
  }
  await expect(row).toHaveAttribute("data-selected", "true");
  await expect(row.getByTestId("row-open")).toBeFocused();
  return row;
}

// The question declared for dev-positron and paged: its item's id.
function askPositron(): string {
  const id = "ask:" + declare(POSITRON, [...POSITRON_DECLARATION]);
  scan();
  return id;
}

// dev-positron's chat, opened as e2e/chat-positron.spec.ts opens it: the declared question `id` is opened from
// its row once the row reads its session's title and its question, and goes on reading them once hera has said
// the question a second time; and the session's chat from that item's menu (`Chat with the session`), awaited
// until it is listed.
async function positronChat(page: Page, id: string): Promise<void> {
  const row = rowOf(page, id), title = row.getByTestId("row-title");
  await expect(row).toBeVisible({ timeout: ROW_WAIT_MS });
  await row.scrollIntoViewIfNeeded();
  await expect(title).toHaveText(POSITRON, { timeout: ROW_WAIT_MS });
  await page.waitForTimeout(SECOND_WORD_MS);
  await expect(title).toHaveText(POSITRON, { timeout: ROW_WAIT_MS });
  await expect(row.getByTestId("row-line")).toHaveText(POSITRON_ASK);
  await open(page, row);
  await page.getByTestId("item-menu").click();
  await page.getByTestId("menu-chat").click();
  await expect(page.locator('[data-testid="chat"][data-listed="true"]'), "dev-positron's chat, listed").toBeVisible({ timeout: WRITE_WAIT_MS });
}

test("updateReadyShowsAndReloadTakesTheNewBundle", async ({ fresh, guard, browserName }) => {
  test.setTimeout(UPDATE_TEST_MS);
  const env = readEnv(), second = secondBundle();
  const page = await ownPage(fresh);
  await endingOnTheFirst(page, [], async () => {
    // Settings in front, and John at the page: it reloads for nothing by itself.
    await openSettings(page);
    await expect(page.getByTestId("freshness")).toHaveAttribute("data-update", "current");
    await expect(page.getByTestId("settings-reload")).toHaveCount(0);
    await markWindow(page);

    // The second bundle is served, and the page's next sync names it: the line says so, and Settings offers Reload.
    await servedWhileAway(page, second.dir);
    await live(page);
    await readsUpdateReady(page);
    await expect(page.getByTestId("settings-reload")).toHaveText(RELOAD);
    // And the freshness line's own control stands beside the line: at the end of the list's line beside Settings, and of the line's room over it in one column.
    await updateInItsPlace(page);
    // The page asked its worker to look, and the second bundle's worker installed beside the first's, and waits:
    // its cache stands beside the first's, each whole, and the page is the page it was.
    await aWorkerWaits(page);
    expect(await cacheContents(page)).toEqual([cacheOf(DIST), cacheOf(second.dir)].sort((one, other) => (one.name < other.name ? -1 : 1)));
    expect(await bundleOf(page)).toBe(env.bundle);

    // Health offers the same Reload. Pressed, it loads the page again: the second bundle's, under the second
    // bundle's worker, with the first's cache gone, no update to read and no Reload offered.
    await openHealth(page);
    await expect(page.getByTestId("health-reload")).toHaveText(RELOAD);
    const told = await tellings(page);
    await busyTold(page, "health-reload");
    await page.evaluate(tellTakeover, { said: WORKER, binding: TOLD });
    await page.getByTestId("health-reload").click();
    await loadedInto(page, second.bundle);
    expect(await sameWindow(page), "the page was loaded again").toBe(false);
    // The button was drawn waiting from the tap; and the page was loaded only once the worker that waited had
    // taken over, which is what the Reload waits for. A load begun in the instant the takeover is told is
    // handed to the worker that is being stopped for it, and was seen in Chromium never to end (web/README.md,
    // "Updates with two bundles").
    expect(told[0], "what the page told first after the tap").toBe(BUSY + "true");
    expect(told.indexOf(WORKER + "activated"), "the worker that waited became the active one").toBeGreaterThan(0);
    expect(told.indexOf(LOADED), "the load came after the takeover").toBeGreaterThan(told.indexOf(WORKER + "activated"));
    await expect(page.getByTestId("health")).toBeVisible();
    await onTheSecondAlone(page, second);
    await expect(page.getByTestId("health-reload")).toHaveCount(0);
    // Settings was drawn once.
    await takeSettingsReports(guard, browserName, 1);
  });
});

// The stream's root with nothing over it, no sheet, no hold and an empty outbox: a tab that has nothing to lose.
// Its window is marked, and it has no record of a reload yet.
async function onTheRootWithNothingToLose(page: Page): Promise<void> {
  await openStream(page);
  await expect(page.getByTestId("sheet")).toHaveCount(0);
  await expect(page.getByTestId("strip-undo")).toHaveCount(0);
  expect(await outbox(page)).toEqual([]);
  expect(await kept(page, MARKS, RELOADED), "the record of a reload, before any").toBeUndefined();
  await markWindow(page);
}

// In the page: the box of each part of the list's pane that a reader's eye or a pointer rests on, by a name: the
// pane, its bar, its freshness line, its scroller, the foot band, and each row of the stream by its item.
function listBoxes(): Record<string, [number, number, number, number]> {
  const boxes: Record<string, [number, number, number, number]> = {};
  const put = (name: string, element: Element | null): void => {
    if (element === null) return;
    const box = element.getBoundingClientRect();
    boxes[name] = [box.left, box.top, box.width, box.height];
  };
  const pane = document.querySelector('[data-testid="list"]');
  put("pane", pane);
  put("bar", pane?.querySelector(".bar") ?? null);
  put("line", document.querySelector('[data-testid="freshness"]'));
  put("scroller", pane?.querySelector(".scroll") ?? null);
  put("band", document.querySelector('[data-testid="foot-band"]'));
  for (const row of document.querySelectorAll('[data-testid="row"]')) put("row " + (row.getAttribute("data-item") ?? ""), row);
  return boxes;
}

// The update's control stands in its own place, beside the line and over nothing of it: after the line's end,
// within the line's height, and inside the window; and it is the one control at its own middle.
async function updateInItsPlace(page: Page): Promise<void> {
  const update = page.getByTestId("freshness-update");
  await expect(update).toBeVisible();
  await expect(update).toHaveText(UPDATE_READY);
  const line = await page.getByTestId("freshness").boundingBox(), box = await update.boundingBox(), width = page.viewportSize()?.width ?? 0;
  if (line === null || box === null) throw new Error("the line or the update's control has no box");
  expect(box.x, "the control begins where the line has ended").toBeGreaterThanOrEqual(line.x + line.width);
  expect(box.x + box.width, "the control ends inside the window").toBeLessThanOrEqual(width);
  expect([box.y >= line.y, box.y + box.height <= line.y + line.height + 0.5], "the control stands within the line's height").toEqual([true, true]);
  expect(await update.evaluate((button) => {
    const box = button.getBoundingClientRect();
    return document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2) === button;
  }), "the control is what a press at its middle reaches").toBe(true);
}

test("aHiddenTabOnTheStreamsRootReloadsByItself", async ({ fresh }) => {
  test.setTimeout(UPDATE_TEST_MS);
  const env = readEnv(), second = secondBundle();
  // dev-menu's question stands, so that the Inbox lists a row at the least.
  openForm(MENU);
  const page = await ownPage(fresh);
  await endingOnTheFirst(page, [], async () => {
    await onTheRootWithNothingToLose(page);
    // The window made low, until the list is taller than its pane, and the list scrolled down by what it then allows, LIST_DOWN at the most.
    const scroller = page.locator('[data-testid="list"] > .scroll'), width = page.viewportSize()?.width ?? 390;
    let room = 0;
    for (const height of LOW_WINDOWS) {
      await page.setViewportSize({ width, height });
      room = await scroller.evaluate((list) => list.scrollHeight - list.clientHeight);
      if (room >= LIST_DOWN_LEAST) break;
    }
    expect(room, "how far the list can be scrolled in the lowest window, in px").toBeGreaterThanOrEqual(LIST_DOWN_LEAST);
    const down = Math.min(room, LIST_DOWN);
    await scroller.evaluate((list, to) => { list.scrollTop = to; }, down);
    expect(await scroller.evaluate((list) => list.scrollTop)).toBe(down);

    // Put away, and left there: with no click and no showing the page hears of the second bundle by its own look
    // at hera's build list, 20 s after it was hidden at the latest, and is the second bundle's page.
    await putAway(page);
    await serveBundle(second.dir);
    await expect.poll(() => bundleOf(page).catch(() => null), { message: "the bundle of the hidden page, loaded again by itself", timeout: HIDDEN_LOOK_MS + RELOAD_WAIT_MS })
      .toBe(second.bundle);
    expect(await sameWindow(page), "the page was loaded again").toBe(false);
    await expect(page).toHaveURL(env.origin + "/stream");
    await expect(page.getByTestId("stream")).toBeVisible();
    await onTheSecondAlone(page, second);
    await expect(page.getByTestId("freshness-update")).toHaveCount(0);
    // The list stands where it stood: its rows are as many, and the page put it back as they were drawn.
    await expect.poll(() => scroller.evaluate((list) => list.scrollTop), { message: "how far the list is scrolled on the page that was loaded" }).toBe(down);
    // And it recorded the bundle it reloaded for, by which it does so once (9.3).
    expect(await kept(page, MARKS, RELOADED)).toEqual({ bundle: second.bundle, at: expect.any(Number) });
  });
});

// John's ruling of 2026-12-03. The page he looks at is on the stream's root with nothing to lose, which until the
// ruling reloaded by itself as it heard: it hears by its stream, its worker comes to wait, and it stays the page it
// was, with every box of the list's pane where it stood. `Update ready` has come beside the line, in the place the
// line keeps free, and is the one press that reloads.
test("aTabHeLooksAtReloadsForNothingByItselfAndUpdateReadyIsOnePress", async ({ fresh }) => {
  test.setTimeout(UPDATE_TEST_MS);
  const env = readEnv(), second = secondBundle();
  const page = await ownPage(fresh);
  await endingOnTheFirst(page, [], async () => {
    await onTheRootWithNothingToLose(page);
    await expect(page.getByTestId("freshness-update")).toHaveCount(0);
    const before = await page.evaluate(listBoxes);
    expect(Object.keys(before), "the parts of the list's pane that were measured").toEqual(expect.arrayContaining(["pane", "bar", "line", "scroller"]));

    // The second bundle is served while the page is shown and live: it hears by its stream, and reloads for nothing.
    await serveBundle(second.dir);
    await readsUpdateReady(page, HEARD_WAIT_MS);
    await aWorkerWaits(page);
    await page.waitForTimeout(2 * SHOWN_GRACE_MS);
    expect(await sameWindow(page), "the page he looks at was not loaded again").toBe(true);
    expect(await kept(page, MARKS, RELOADED), "the record of a reload, the page having made none").toBeUndefined();

    // The control came, and moved nothing: each part that stood before stands where it stood.
    await updateInItsPlace(page);
    const after = await page.evaluate(listBoxes);
    for (const [name, box] of Object.entries(before)) if (name in after) expect(after[name], "the box of " + name + ", the update's control drawn").toEqual(box);
    expect(Object.keys(after).filter((name) => !name.startsWith("row ")), "the parts of the pane").toEqual(Object.keys(before).filter((name) => !name.startsWith("row ")));

    // One press: the second bundle's page, on the route it was on.
    const told = await tellings(page);
    await busyTold(page, "freshness-update");
    await page.getByTestId("freshness-update").click();
    await loadedInto(page, second.bundle);
    expect(told[0], "what the page told first after the press").toBe(BUSY + "true");
    expect(await sameWindow(page), "the page was loaded again").toBe(false);
    await expect(page).toHaveURL(env.origin + "/stream");
    await onTheSecondAlone(page, second);
    await expect(page.getByTestId("freshness-update")).toHaveCount(0);
    // His own Reload neither reads nor writes the record.
    expect(await kept(page, MARKS, RELOADED)).toBeUndefined();
  });
});

// A page that a browser suspended while it was hidden hears of nothing until it is shown: shown again, with no
// pointer on it and no input of his, it looks at hera's build list at once and is the second bundle's page.
test("aTabShownAgainReloadsBeforeHeCanHaveAPointerOnIt", async ({ fresh }) => {
  test.setTimeout(UPDATE_TEST_MS);
  const env = readEnv(), second = secondBundle();
  const page = await ownPage(fresh);
  await endingOnTheFirst(page, [], async () => {
    await onTheRootWithNothingToLose(page);
    // No pointer rests on the page: the test's own is taken off it.
    await page.mouse.move(-10, -10);
    expect(await page.evaluate(() => document.querySelector(":hover") === null), "nothing of the page is under a pointer").toBe(true);

    await putAway(page);
    await serveBundle(second.dir);
    await setVisibility(page, "visible").catch(() => undefined);
    await loadedInto(page, second.bundle);
    expect(await sameWindow(page), "the page was loaded again").toBe(false);
    await expect(page).toHaveURL(env.origin + "/stream");
    await onTheSecondAlone(page, second);
    expect(await kept(page, MARKS, RELOADED)).toEqual({ bundle: second.bundle, at: expect.any(Number) });
  });
});

// The same showing with his pointer moving over the page as it is shown: the page stays the page it was, reads
// `Update ready` and offers its one press; and once he has put it away again it reloads by itself.
test("aTabShownAgainUnderHisPointerStaysAndReloadsOnceItIsPutAway", async ({ fresh }) => {
  test.setTimeout(UPDATE_TEST_MS);
  const env = readEnv(), second = secondBundle();
  const page = await ownPage(fresh);
  await endingOnTheFirst(page, [], async () => {
    await onTheRootWithNothingToLose(page);
    await putAway(page);
    await serveBundle(second.dir);
    await shownAtHisHand(page);
    await live(page);
    await readsUpdateReady(page);
    await page.waitForTimeout(2 * SHOWN_GRACE_MS);
    expect(await sameWindow(page), "the page under his pointer was not loaded again").toBe(true);
    await updateInItsPlace(page);
    expect(await kept(page, MARKS, RELOADED), "the record of a reload, the page having made none").toBeUndefined();

    // Put away again: its look as it is hidden, a moment after, is the tab's own moment.
    await setVisibility(page, "hidden").catch(() => undefined);
    await loadedInto(page, second.bundle);
    expect(await sameWindow(page), "the page was loaded again").toBe(false);
    await expect(page).toHaveURL(env.origin + "/stream");
    await onTheSecondAlone(page, second);
  });
});

// A cold start that hera did not answer in time. The worker answers a navigation with the network's index, and with
// the index it keeps where the network fails it or is late (9.2): after a deploy that is an earlier build's page.
// Here the second bundle is served, and the worker's own request for the page's address is failed once, at a route
// of the test's: the page that is loaded is the first bundle's, from the worker's cache. It was loaded in front,
// with no pointer on it: it looks at hera's build list at its start, hears of the second bundle, and loads itself
// anew in the moment after its load, into the second bundle's page, and no further. Chromium alone: WebKit hands
// no request of a worker's to a route of a test.
test("aPageLoadedFromTheWorkersKeptIndexOfAnEarlierBuildLoadsItselfAnewOnce", async ({ fresh, guard }, info) => {
  test.skip(info.project.name !== "chromium-desktop", "chromium-desktop alone: a request of the worker's own failed by a route, which WebKit hands to none");
  test.setTimeout(UPDATE_TEST_MS);
  const env = readEnv(), second = secondBundle();
  const page = await ownPage(fresh);
  // The worker's own request for the stream's address is failed, once, as a gateway that is being started fails it; every other request goes its way.
  let failed = 0;
  const asked: string[] = [];
  const failOnce = async (route: Route): Promise<void> => {
    const byWorker = route.request().serviceWorker() !== null;
    asked.push(byWorker ? "worker" : "page");
    if (byWorker && failed === 0) {
      failed += 1;
      await route.abort("connectionrefused");
      return;
    }
    await route.fallback();
  };
  await endingOnTheFirst(page, [], async () => {
    await onTheRootWithNothingToLose(page);
    await page.mouse.move(-10, -10);
    await fresh.route((url) => url.pathname === "/stream", failOnce);
    try {
      // The second bundle is served under the page, which is shown and reloads for nothing by itself; and the page is opened anew.
      await serveBundle(second.dir);
      const told = await tellings(page);
      await paced(page);
      await page.goto("/stream").catch(() => undefined);
      await loadedInto(page, second.bundle);
      // Two loads: the one the test made, which the worker answered with its kept index, and the page's own.
      expect([failed, told.filter((word) => word === LOADED).length], "the worker's requests that were failed, and the loads of the page").toEqual([1, 2]);
      expect(asked.slice(0, 2), "who asked for the address at the two loads").toEqual(["worker", "worker"]);
      await expect(page).toHaveURL(env.origin + "/stream");
      await onTheSecondAlone(page, second);
      expect(await kept(page, MARKS, RELOADED)).toEqual({ bundle: second.bundle, at: expect.any(Number) });
    } finally {
      await fresh.unroute((url) => url.pathname === "/stream", failOnce).catch(() => undefined);
      await fresh.unrouteAll({ behavior: "ignoreErrors" }).catch(() => undefined);
    }
  });
  // The one request that the test failed is the test's own doing, where the browser wrote a line for it.
  takeLines(guard, REFUSED_LINE);
});

// Since the ruling a tab reloads by itself on every route, while he cannot have a pointer on it: on an item's
// page, shown again with no input of his, the page is the second bundle's, at the item's own address, with that
// item on its screen.
test("aTabOnAnItemsPageReloadsByItselfAndShowsThatItem", async ({ fresh }) => {
  test.setTimeout(FLEET_TEST_MS);
  const second = secondBundle();
  openForm(MENU);
  const page = await ownPage(fresh);
  await endingOnTheFirst(page, [], async () => {
    await openStream(page);
    const item = await openItem(page, MENU), address = page.url();
    expect(new URL(address).pathname).toMatch(/^\/item\/[0-9a-f]{16}$/);
    expect(await outbox(page)).toEqual([]);
    await markWindow(page);
    await page.mouse.move(-10, -10);
    expect(await page.evaluate(() => document.querySelector(":hover") === null), "nothing of the page is under a pointer").toBe(true);

    await putAway(page);
    await serveBundle(second.dir);
    await setVisibility(page, "visible").catch(() => undefined);
    await loadedInto(page, second.bundle);
    expect(await sameWindow(page), "the page was loaded again").toBe(false);
    await expect(page).toHaveURL(address);
    await expect(page.getByTestId("item")).toHaveAttribute("data-item", item, { timeout: ROW_WAIT_MS });
    await onTheSecondAlone(page, second);
  });
});

// A field that holds text keeps a tab, whichever screen's it is: in Settings, a quick reply half written, which
// no store holds until it is added. (The History's search is no such field: the page empties it as it is put
// away.) Shown again with no input of his, the page stays, reads `Update ready`, and the field holds what he
// typed; emptied and put away, it is the second bundle's page, on Settings. Settings draws another field beside
// it that holds text throughout, the question of its Why link, the default's words: text that the page put there
// keeps no tab (typedText of src/ports.ts), and while it did this case was red.
test("aFieldThatHoldsTextKeepsATabFromReloadingByItself", async ({ fresh, guard, browserName }) => {
  test.setTimeout(UPDATE_TEST_MS);
  const env = readEnv(), second = secondBundle();
  const page = await ownPage(fresh);
  await endingOnTheFirst(page, [], async () => {
    await openSettings(page);
    const reply = page.getByTestId("reply-new");
    await reply.fill(HALF_A_REPLY);
    await expect(reply).toHaveValue(HALF_A_REPLY);
    await expect(page.getByTestId("why-text"), "the field of the Why link's question, which the page filled").not.toHaveValue("");
    await markWindow(page);
    await page.mouse.move(-10, -10);
    expect(await page.evaluate(() => document.querySelector(":hover") === null), "nothing of the page is under a pointer").toBe(true);

    await putAway(page);
    await serveBundle(second.dir);
    await setVisibility(page, "visible");
    await live(page);
    await readsUpdateReady(page);
    await page.waitForTimeout(2 * SHOWN_GRACE_MS);
    expect(await sameWindow(page), "the page whose field holds text was not loaded again").toBe(true);
    await expect(reply).toHaveValue(HALF_A_REPLY);

    // The field emptied, and the page put away: its look as it is hidden is the tab's own moment.
    await reply.fill("");
    await setVisibility(page, "hidden").catch(() => undefined);
    await loadedInto(page, second.bundle);
    expect(await sameWindow(page), "the page was loaded again").toBe(false);
    await expect(page).toHaveURL(env.origin + "/settings");
    await expect(page.getByTestId("settings")).toBeVisible();
    await onTheSecondAlone(page, second);
    // Settings was drawn twice: before the page was put away, and by the load.
    await openHealth(page);
    await takeSettingsReports(guard, browserName, 2);
  });
});

// J209, John's choice of 2026-12-09: a tab that is shown reloads itself for a new version once he has given it no
// input for two minutes (`IDLE_RELOAD_MS` of src/core/app/unseen.ts) and it has nothing to lose. The three cases
// below move the page's own clock (`fresh.clock.install()`, which lets it run, and `fastForward`), so that two
// minutes are a moment of the machine's: the page counts its time by `Date.now()`, and its timer is its window's.
// A page whose clock is ahead of hera's signs what hera refuses, 60 s being all it allows: the calls it makes in
// that time, a touch reported among them, are answered 401, and the lines that a browser writes for those are
// the cases' own doing and taken out of the guard. Its look at hera's build list is signed by nothing, and is
// answered. Once the page has been loaded again its clock is the machine's again.

// An input of John's now, a pointer that moves over the page: a mouse's, where the project has one, moved to a
// place of the page it was not at, and on a phone the event that a pointer's move is. The page's clock at it.
async function pointerMoved(page: Page, phone: boolean, to: number): Promise<number> {
  if (phone) await page.evaluate(() => { document.dispatchEvent(new Event("pointermove")); });
  else await page.mouse.move(to, to);
  return page.evaluate(() => Date.now());
}

// The page's clock is put on to `ms` after `since`, the time of an input of his, with nothing of his in between.
async function leftAloneSince(page: Page, since: number, ms: number): Promise<void> {
  const more = since + ms - (await page.evaluate(() => Date.now()));
  if (more > 0) await page.clock.fastForward(more);
}

// The page was loaded again and is the second bundle's; its clock, which the case moved, is the machine's again,
// and the page is live on the second bundle, reads no update and offers none. Whose worker controls it by then is
// not asked: the page lets the second bundle's worker in once it hears hera name its bundle, and Chromium lets a
// worker take over only once the one before it has been idle, which the calls of a page whose clock was ahead put
// off past any wait of a case (the cases above this ruling's hold the takeover).
async function reloadedByItselfInto(page: Page, second: Bundle): Promise<void> {
  await loadedInto(page, second.bundle);
  expect(await sameWindow(page), "the page was loaded again").toBe(false);
  await page.clock.setSystemTime(new Date());
  await live(page);
  expect(await bundleOf(page)).toBe(second.bundle);
  await expect(page.getByTestId("freshness")).toHaveAttribute("data-update", "current");
  await expect.poll(() => freshnessWords(page)).not.toContain(UPDATE_READY);
  await expect(page.getByTestId("freshness-update")).toHaveCount(0);
}

// A case of this ruling's, `body`, on a page whose clock it moves: whatever became of it, the page's clock is the
// machine's again before the case's end brings the page back to the first bundle, and the 401 that hera gave the
// page while its clock was ahead are taken out of the guard.
async function withItsClockMoved(page: Page, guard: Guard, body: () => Promise<void>): Promise<void> {
  try {
    await endingOnTheFirst(page, [], async () => {
      try {
        await body();
      } finally {
        await page.clock.setSystemTime(new Date()).catch(() => undefined);
      }
    });
  } finally {
    takeLines(guard, UNAUTHORIZED_LINE);
  }
}

// The stream's root, shown, with nothing to lose, the second bundle served under it. It reads `Update ready`, and
// one second short of two minutes after his last input it is the page it was, with no record of a reload. A
// pointer moves over it then: past the two minutes of the first input it is still the page it was. One second
// short of two minutes after that move, the same; and a little over the two minutes, with nothing pressed, it is
// the second bundle's page, at the stream, the list holding the rows it held, and the record written.
test("aShownTabHeLeavesAloneForTwoMinutesReloadsByItselfAndAPointerThatMovesBeginsTheTimeAnew", async ({ fresh, guard }, info) => {
  test.setTimeout(UPDATE_TEST_MS);
  const env = readEnv(), second = secondBundle(), phone = info.project.name.endsWith("-phone");
  // dev-menu's question stands, so that the Inbox lists a row at the least.
  openForm(MENU);
  await fresh.clock.install();
  const page = await ownPage(fresh);
  await withItsClockMoved(page, guard, async () => {
    await onTheRootWithNothingToLose(page);
    await expect(page.getByTestId("row").first()).toBeVisible({ timeout: ROW_WAIT_MS });
    const rows = await listedIds(page);
    expect(rows.length, "the rows of the list").toBeGreaterThan(0);

    // The second bundle is served while the page is shown and live: it hears by its stream.
    await serveBundle(second.dir);
    await readsUpdateReady(page, HEARD_WAIT_MS);
    await updateInItsPlace(page);

    // His last input, and 1:59 after it: the page he looks at, `Update ready` beside its line.
    const first = await pointerMoved(page, phone, 200);
    await leftAloneSince(page, first, IDLE_RELOAD_MS - LEFT_SHORT_MS);
    expect(await sameWindow(page), "the page, a second short of two minutes after his input").toBe(true);
    expect(await kept(page, MARKS, RELOADED), "the record of a reload, the page having made none").toBeUndefined();
    await readsUpdateReady(page);

    // A pointer moves: the two minutes begin anew, and those of his first input pass with nothing loaded.
    const moved = await pointerMoved(page, phone, 260);
    await page.waitForTimeout(2 * LEFT_SHORT_MS);
    expect(await sameWindow(page), "the page, past two minutes after his first input and seconds after his pointer moved").toBe(true);
    await leftAloneSince(page, moved, IDLE_RELOAD_MS - LEFT_SHORT_MS);
    expect(await sameWindow(page), "the page, a second short of two minutes after his pointer moved").toBe(true);
    expect(await kept(page, MARKS, RELOADED), "the record of a reload, the page having made none").toBeUndefined();
    await updateInItsPlace(page);

    // A little over the two minutes, with nothing pressed: the second bundle's page, at the stream, with its rows.
    await reloadedByItselfInto(page, second);
    await expect(page).toHaveURL(env.origin + "/stream");
    await expect(page.getByTestId("stream")).toBeVisible();
    await expect.poll(() => listedIds(page), { message: "the rows of the list on the page that was loaded", timeout: ROW_WAIT_MS }).toEqual(expect.arrayContaining(rows));
    expect(await kept(page, MARKS, RELOADED)).toEqual({ bundle: second.bundle, at: expect.any(Number) });
  });
});

// A draft keeps it. dev-prose's chat in front, a draft in its composer, the second bundle served under the page:
// two minutes and more after his last input the page has looked at hera's build list, and is the page it was,
// its composer holding the draft, `Update ready` in its line. The composer emptied, which is an input of his, and
// two minutes after that with nothing pressed, it is the second bundle's page, at the chat's own address, the
// chat on its screen.
test("aDraftInAChatsComposerKeepsAShownTabHeLeavesAloneAndItReloadsOnceTheDraftIsGone", async ({ fresh, guard }, info) => {
  test.setTimeout(FLEET_TEST_MS);
  const second = secondBundle(), phone = info.project.name.endsWith("-phone");
  await fresh.clock.install();
  const page = await ownPage(fresh);
  await withItsClockMoved(page, guard, async () => {
    await openStream(page);
    await openChat(page, PROSE);
    const chat = page.getByTestId("chat"), composer = page.getByTestId("composer");
    const id = (await chat.getAttribute("data-item")) ?? "", address = page.url();
    await composer.fill(CHAT_DRAFT);
    await expect(composer).toHaveValue(CHAT_DRAFT);
    await markWindow(page);

    await serveBundle(second.dir);
    await readsUpdateReady(page, HEARD_WAIT_MS);

    // Two minutes and more after his last input: the page looks at hera's build list, and stays, since it holds a draft.
    const looks: string[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname === "/" + BUILD_LIST) looks.push(request.url());
    });
    const first = await pointerMoved(page, phone, 200);
    await leftAloneSince(page, first, IDLE_RELOAD_MS + LEFT_SHORT_MS);
    await expect.poll(() => looks.length, { message: "the looks at hera's build list that the page made once it was left alone", timeout: ACT_WAIT_MS }).toBeGreaterThan(0);
    await page.waitForTimeout(2 * LEFT_SHORT_MS);
    expect(await sameWindow(page), "the page that holds a draft, two minutes and more after his input").toBe(true);
    expect(await kept(page, MARKS, RELOADED), "the record of a reload, the page having made none").toBeUndefined();
    await expect(composer).toHaveValue(CHAT_DRAFT);
    await readsUpdateReady(page);

    // The composer emptied, which is his input: a second short of two minutes after it the page stands, and a little over them it is loaded again.
    await composer.fill("");
    const emptied = await page.evaluate(() => Date.now());
    await leftAloneSince(page, emptied, IDLE_RELOAD_MS - LEFT_SHORT_MS);
    expect(await sameWindow(page), "the page, a second short of two minutes after the composer was emptied").toBe(true);
    await reloadedByItselfInto(page, second);
    await expect(page).toHaveURL(address);
    await expect(page.locator('[data-testid="chat"][data-item="' + id + '"]'), "the chat, on the page that was loaded").toBeVisible({ timeout: ROW_WAIT_MS });
    await expect(page.getByTestId("composer")).toHaveValue("");
  });
});

// The Fleet in front: left alone for two minutes, the page is loaded again and stands on the Fleet, its list drawn.
test("aShownTabOnTheFleetHeLeavesAloneReloadsByItselfAndStandsOnTheFleet", async ({ fresh, guard }, info) => {
  test.setTimeout(UPDATE_TEST_MS);
  const env = readEnv(), second = secondBundle(), phone = info.project.name.endsWith("-phone");
  await fresh.clock.install();
  const page = await ownPage(fresh);
  await withItsClockMoved(page, guard, async () => {
    await openStream(page);
    await page.getByTestId("nav-fleet").click();
    await expect(page.getByTestId("fleet-header")).toContainText("hera ", { timeout: ROW_WAIT_MS });
    await markWindow(page);
    await serveBundle(second.dir);
    await readsUpdateReady(page, HEARD_WAIT_MS);

    const last = await pointerMoved(page, phone, 200);
    await leftAloneSince(page, last, IDLE_RELOAD_MS - LEFT_SHORT_MS);
    expect(await sameWindow(page), "the page, a second short of two minutes after his input").toBe(true);
    await reloadedByItselfInto(page, second);
    await expect(page).toHaveURL(env.origin + "/fleet");
    await expect(page.getByTestId("fleet-header")).toContainText("hera ", { timeout: ROW_WAIT_MS });
  });
});

test("aNewBundleIsWhatTheNextNavigationLoads", async ({ fresh }) => {
  test.setTimeout(UPDATE_TEST_MS);
  const env = readEnv(), second = secondBundle(), first = cacheOf(DIST);
  const page = await ownPage(fresh);
  await endingOnTheFirst(page, [], async () => {
    // The page is put away, and has heard nothing yet: no sync and no frame names the second bundle to it, its
    // look at hera's build list as it was hidden found the first, and its next comes 20 s after that one, by when
    // the navigation below has been made.
    await putAway(page);
    await serveBundle(second.dir);
    expect(await bundleOf(page)).toBe(env.bundle);
    expect(await workerState(page)).toMatchObject({ controlled: true, waiting: false });
    // The first bundle's worker is the active one, and its own cache stands as it stood, whole, the index it keeps
    // the first bundle's (Review Focus 1): read before the navigation, since the worker of the page that the
    // navigation brings is asked to take over as soon as it comes to wait, and deletes this cache then (9.2), in
    // WebKit before the test has read anything of the page that was loaded.
    expect(await cacheContents(page), "the first bundle's cache, while its worker is the active one").toEqual([first]);
    expect(await page.evaluate(cachedIndexBundle, { name: first.name, key: INDEX_KEY }), "the bundle of the index that the first worker's cache keeps").toBe(env.bundle);

    // The next navigation: the first bundle's worker answers it, with the network's index, which is the second
    // bundle's, at once, whatever index its own cache keeps.
    await paced(page);
    const answer = await page.goto("/history");
    expect(await bundleOf(page)).toBe(second.bundle);
    expect(answer?.fromServiceWorker(), "the navigation was the worker's to answer").toBe(true);
    await expect(page.getByTestId("history")).toBeVisible();
    await live(page);

    // The second bundle's worker installs for the page that is its own, and takes over at the page's word, with
    // no load and with nothing more heard of hera: the page has heard hera name its own bundle, and asks a
    // worker that comes to wait to take over by that bundle's name, which this worker is of (W7's Task 29). The
    // test makes no sync for it. On Health, which asks hera nothing of its own when it is shown.
    await openHealth(page);
    await markWindow(page);
    await onTheSecondAlone(page, second);
    expect(await sameWindow(page), "the page was not loaded again").toBe(true);
  });
});

test("theOtherTabKeepsItsDraftAndReadsUpdateReady", async ({ fresh, guard, browserName }) => {
  test.setTimeout(FLEET_TEST_MS);
  const second = secondBundle();
  openForm(MENU);
  const one = await ownPage(fresh);
  const others: Page[] = [];
  await endingOnTheFirst(one, others, async () => {
    // The second tab of the same browser: dev-menu's question on its screen, its Reply's sheet open, a draft in it.
    const other = await fresh.newPage();
    others.push(other);
    await openStream(other);
    expect(await workerState(other)).toMatchObject({ controlled: true, waiting: false });
    const item = await openItem(other, MENU);
    const sheet = other.getByTestId("sheet"), field = other.getByTestId("sheet-text");
    await other.getByTestId("escape-reply").click();
    await field.fill(DRAFT);
    await expect(field).toHaveValue(DRAFT);
    await markWindow(other);

    // The first tab shows Settings. The second bundle is served, the first tab hears of it, and its worker waits.
    await openSettings(one);
    await markWindow(one);
    await servedWhileAway(one, second.dir);
    await live(one);
    await readsUpdateReady(one);
    await aWorkerWaits(one);
    // The second tab hears of it by its stream alone, and stays: so it knows of the update when the worker that
    // controls it changes, which is the moment a tab with nothing to lose reloads at (7.8).
    await readsUpdateReady(other, HEARD_WAIT_MS);
    expect(await sameWindow(other), "the second tab was not loaded again as it read of the update").toBe(true);

    // Reload in the first tab: its button is drawn waiting from the tap, and the tab is the second bundle's.
    const told = await tellings(one);
    await busyTold(one, "settings-reload");
    await one.getByTestId("settings-reload").click();
    await loadedInto(one, second.bundle);
    expect(told[0], "what the first tab told first after the tap").toBe(BUSY + "true");
    await expect(one.getByTestId("settings")).toBeVisible();
    await onTheSecondAlone(one, second);

    // The second tab was not loaded again, though the worker that controls it changed: it is the first bundle's
    // page still, under the second bundle's worker, its sheet open with its draft, and its line reads that an
    // update is ready.
    await expect.poll(() => workerState(other), { message: "the second tab's worker", timeout: WORKER_WAIT_MS }).toMatchObject({ controlled: true, waiting: false });
    expect(await sameWindow(other), "the second tab was not loaded again").toBe(true);
    await expect(sheet).toBeVisible();
    await expect(field).toHaveValue(DRAFT);
    await readsUpdateReady(other);

    // Then its own: the sheet closed, Settings, Reload, which is drawn waiting at the tap too. It is the second
    // bundle's page, and the item's Reply opens on the draft.
    await other.getByTestId("sheet-cancel").click();
    await expect(sheet).toHaveCount(0);
    await openSettings(other);
    const toldToo = await tellings(other);
    await busyTold(other, "settings-reload");
    await other.getByTestId("settings-reload").click();
    await loadedInto(other, second.bundle);
    // No worker waits now, so the load follows the tap at once, and the two are told in no fixed order.
    expect(toldToo, "what the second tab told after the tap").toContain(BUSY + "true");
    await expect(other.getByTestId("settings")).toBeVisible();
    await onTheSecondAlone(other, second);
    await toTheStream(other);
    expect(await openItem(other, MENU)).toBe(item);
    await other.getByTestId("escape-reply").click();
    await expect(field).toHaveValue(DRAFT);
    await other.getByTestId("sheet-cancel").click();
    await expect(sheet).toHaveCount(0);
    expect(await bundleOf(one)).toBe(second.bundle);
    // Settings was drawn four times: in each tab before its Reload, and by the load after it. The first tab
    // leaves it for Health, so that the loads which bring it back to the first bundle draw it no more.
    await openHealth(one);
    await takeSettingsReports(guard, browserName, 4);
  });
});

test("anAnswerWithinItsHoldKeepsTheTabFromReloading", async ({ fresh }, info) => {
  test.setTimeout(FLEET_TEST_MS);
  const second = secondBundle();
  const poll = declaredPoll("Keep the fixture bundle for " + info.project.name + "?");
  const page = await ownPage(fresh);
  await endingOnTheFirst(page, [], async () => {
    // The stream's root, under a hold of HOLD_S seconds, the poll's row in it.
    await openStream(page, HOLD_S);
    await expect(rowOf(page, poll)).toBeVisible({ timeout: ROW_WAIT_MS });
    // A row that was drawn anew for another version takes no key for the changed row's settle time.
    await waitedOut(page, CHANGED_SETTLE_MS);
    const typed = typedIn(PROSE);
    const row = await selectedByJ(page, poll);
    await markWindow(page);

    // An answer on the stream: the digit 1 takes the poll's first option, and the strip offers Undo.
    const line = page.getByTestId("strip-line"), undo = page.getByTestId("strip-undo");
    await page.keyboard.press("1");
    await expect(line).toHaveText(ANSWERED_A);
    await expect(undo).toBeVisible();
    await expect(row).toHaveCount(0);

    // Within the hold the second bundle is served and the page hears of it: its worker comes to wait, which is
    // the moment a tab with nothing to lose reloads at, and the strip still offers Undo then. The tab stays.
    await servedWhileAway(page, second.dir);
    await aWorkerWaits(page);
    await expect(undo, "the strip offers Undo still, the worker waiting").toBeVisible();

    // The hold runs out and hera records the answer, which the pane takes: the page is the page it was, of the
    // first bundle, and reads that an update is ready.
    await keepRecorded(page, typed, RECEIPT_WAIT_MS);
    expect(await sameWindow(page), "the page was not loaded again").toBe(true);
    await readsUpdateReady(page);
  });
});

// A Reload past the takeover's cap (W7's Task 40; what W5 parked as `the takeover past its wait, staged in
// Chromium`). John's Reload asks the waiting worker to take over and waits for that, TAKEOVER_MS at the most, and
// then loads the page whatever the takeover came to (`#go` of src/core/app/update.ts). A worker that was told to
// take over does so only once the active one has no event left to answer: here the first bundle's worker is kept
// at one. The page asks for a file of a build that no cache holds, which that worker answers from the network, and
// the worker's own request for it is held open by a route of the test's, for as long as the test says. With the
// second bundle served, the page reading `Update ready` and the second bundle's worker waiting, Reload is pressed:
// the button is drawn waiting from the tap; the worker that waits does not take over; TAKEOVER_MS later, and no
// sooner, the page is loaded all the same; and that load ends, on the second bundle, within RELOAD_WAIT_MS of the
// tap, the page live on it and reading no update, with the second bundle's worker waiting still behind the
// first's, which answered the load. Chromium alone: WebKit hands no request of a controlled page, and none of its
// worker's, to a route of a test.
test("reloadAfterTheTakeoversCapStillLoads", async ({ fresh }, info) => {
  test.skip(info.project.name !== "chromium-desktop", "chromium-desktop alone: a request of the worker's own held open by a route, which WebKit hands to none");
  test.setTimeout(UPDATE_TEST_MS);
  const second = secondBundle();
  const page = await ownPage(fresh);
  // Every request for KEPT_BUSY waits, unanswered, until the test lets go, and is then answered with nothing, where
  // whoever asked is still there: who asked, the page or a worker, in the order they asked.
  let letGo: () => void = () => undefined;
  const released = new Promise<void>((resolve) => { letGo = resolve; });
  const askedBy: string[] = [];
  await fresh.route((url) => url.pathname === KEPT_BUSY, async (route) => {
    askedBy.push(route.request().serviceWorker() === null ? "page" : "worker");
    await released;
    await route.fulfill({ status: 204 }).catch(() => undefined);
  });
  await endingOnTheFirst(page, [], async () => {
    try {
      // Health in front, as `ownPage` leaves it: the tab reloads for nothing by itself, and Health asks hera nothing of its own.
      await expect(page.getByTestId("health")).toBeVisible();
      await markWindow(page);
      await servedWhileAway(page, second.dir);
      await live(page);
      await readsUpdateReady(page);
      await expect(page.getByTestId("health-reload")).toHaveText(RELOAD);
      await aWorkerWaits(page);

      // The first bundle's worker is given a request to answer that it cannot end: its own request for the file stands at the route.
      await page.evaluate((path) => { void fetch(path).then(() => undefined, () => undefined); }, KEPT_BUSY);
      await expect.poll(() => askedBy, { message: "the worker's own request for the file stands at the route", timeout: ACT_WAIT_MS }).toEqual(["worker"]);

      // Reload: each word of the button's `aria-busy`, each state of the worker that waits, and the load, each with when it came.
      const told = await timedTellings(page);
      await busyTold(page, "health-reload");
      await page.evaluate(tellTakeover, { said: WORKER, binding: TOLD });
      const pressedAt = Date.now();
      await page.getByTestId("health-reload").click();
      await loadedInto(page, second.bundle);
      const stoodAt = Date.now(), words = told.map((one) => one.word), loaded = told.find((one) => one.word === LOADED);
      test.info().annotations.push({ type: "what the page told after the tap, each in ms after it, and when it stood on the second bundle",
        description: [...told.map((one) => one.word + " +" + String(one.at - pressedAt)), "stood +" + String(stoodAt - pressedAt)].join(" | ") });
      expect(await sameWindow(page), "the page was loaded again").toBe(false);
      // The button was drawn waiting from the tap, and the worker that waited had not taken over when the page was
      // loaded: the load came at the end of the wait that a takeover is given, and no sooner.
      expect(words[0], "what the page told first after the tap").toBe(BUSY + "true");
      expect(words, "the load of the page").toContain(LOADED);
      expect(words.slice(0, words.indexOf(LOADED)), "what the worker that waited came to before the load").not.toContain(WORKER + "activated");
      expect((loaded?.at ?? Number.NaN) - pressedAt, "how long after the tap the page was loaded, in ms: no sooner than the takeover's wait").toBeGreaterThanOrEqual(TAKEOVER_MS);
      expect(stoodAt - pressedAt, "how long after the tap the page stood on the second bundle, in ms").toBeLessThan(RELOAD_WAIT_MS);

      // The page that was loaded is the second bundle's, live, and reads no update; Health offers no Reload.
      await expect(page.getByTestId("health")).toBeVisible();
      await live(page);
      expect(await bundleOf(page)).toBe(second.bundle);
      await expect(page.getByTestId("freshness")).toHaveAttribute("data-update", "current");
      await expect(page.getByTestId("health-reload")).toHaveCount(0);
      expect(askedBy, "the one request for the file, the worker's own, held to the end").toEqual(["worker"]);
      // And the takeover has still not come: the second bundle's worker waits behind the first's, which answered
      // the load with the network's index, and each of the two caches stands, whole.
      expect(await workerState(page), "the page's worker, the request still held").toEqual({ controlled: true, active: readEnv().origin + WORKER_SCRIPT, waiting: true });
      expect(await cacheContents(page)).toEqual([cacheOf(DIST), cacheOf(second.dir)].sort((one, other) => (one.name < other.name ? -1 : 1)));
    } finally {
      // The request is let go before the page is brought back to the first bundle, whatever became of the test.
      letGo();
    }
  });
});

test("reloadAsksBeforeItDropsAPositronDraft", async ({ fresh, guard, browserName }, info) => {
  test.skip(info.project.name.endsWith("-phone"), "the desktop projects");
  test.setTimeout(FLEET_TEST_MS);
  const env = readEnv(), second = secondBundle();
  const question = askPositron();
  const { page, seen } = await ownDevice(fresh, HOLD_S);
  await untilControlled(page);
  await live(page);
  await endingOnTheFirst(page, [], async () => {
    // The hold doubled, as Settings sets it: a message's hold then lasts 10 s, the most hera takes.
    await openSettings(page);
    await page.getByTestId("double-hold").check();
    await expect.poll(() => kept(page, SETTINGS, SETTINGS), { message: "the record of the settings", timeout: WRITE_WAIT_MS }).toMatchObject({ hold_seconds: HOLD_S, double_hold: true });
    await toTheStream(page);

    // dev-positron's chat on screen, and the second bundle served: the tab reads that an update is ready.
    await positronChat(page, question);
    const composer = page.getByTestId("composer");
    await servedWhileAway(page, second.dir);
    await live(page);
    await readsUpdateReady(page);
    await expect(page.locator('[data-testid="chat"][data-listed="true"]'), "dev-positron's chat, listed again").toBeVisible({ timeout: WRITE_WAIT_MS });
    await markWindow(page);

    // A message is sent, and while hera holds it John writes half of another: the chat's draft, which no store
    // keeps. The page keeps a Positron chat's composer off its screen only while a message of the chat is in
    // its hold, so what follows is done inside that hold.
    const typed = typedIn(POSITRON);
    await said(page, seen, MESSAGE);
    await expect.poll(() => seen.responses("POST", "/messages").map((answer) => answer.status), { timeout: WRITE_WAIT_MS }).toEqual([202]);
    await composer.fill(HALF_WRITTEN);
    await expect(composer).toHaveValue(HALF_WRITTEN);

    // Reload, in Health, asks first, in the lines' words, and Cancel keeps the page and the text.
    const reload = page.getByTestId("health-reload"), ask = page.getByTestId("reload-ask");
    await page.getByTestId("nav-health").click();
    await reload.click();
    await expect(ask).toBeVisible();
    await expect(page.getByTestId("reload-question")).toHaveText(RELOAD_DROPS_DRAFT);
    await expect(page.getByTestId("reload-confirm")).toHaveText(RELOAD);
    await page.getByTestId("reload-cancel").click();
    await expect(ask).toHaveCount(0);
    expect(await sameWindow(page), "the page was not loaded again at Cancel").toBe(true);
    expect(await bundleOf(page)).toBe(env.bundle);
    await page.goBack();
    await expect(composer).toHaveValue(HALF_WRITTEN);

    // Reload again, and its confirmation: the second bundle's page.
    await page.getByTestId("nav-health").click();
    await reload.click();
    await expect(ask).toBeVisible();
    await page.getByTestId("reload-confirm").click();
    await loadedInto(page, second.bundle);
    expect(await sameWindow(page), "the page was loaded again").toBe(false);
    await onTheSecondAlone(page, second);

    // hera sends the message on once its hold is over, whatever page asked for it: the pane takes it.
    await typedOnce(POSITRON, typed, "> " + MESSAGE);
    // Settings was drawn once.
    await takeSettingsReports(guard, browserName, 1);
  });
});
