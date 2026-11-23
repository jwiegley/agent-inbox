// The service worker's rules as a page under the worker meets them (the
// design, 9.2; 6.1's P8; Review Focus 1), against the fixture fleet, in both
// engines, each test on a page that its worker controls: the worker's one
// cache is the build's files and the index, and nothing else; no call to
// hera is ever answered by the worker or kept in its cache, whatever screen
// asked it; the build's files come to the page from the worker, and the
// worker's own script and the build's list from the network alone; and no
// cached response holds anything of the key or of the database.
//
// Whether a worker gave an answer is the engine's own word for it
// (`fromServiceWorker`), whether the network gave it is read from the server
// that the answer names, and what reached hera from the context's requests
// and answers (`watch`), each of which Playwright reports for a controlled
// page in both engines.
//
// The test of the calls pairs a device of its own: it shows the History,
// whose pages hera gives a device ten of at once, and it answers a poll.
// The other three read the worker's own profile and write nothing.
//
// The file allows the worker (the pre-flight ruling F20), and its name sorts
// after chat-harness.spec.ts, so that the files that allow one stay each
// project's last group.
//
// What the file types and leaves, in a project. One typed operation, on a
// device of its own: the answer to a poll declared for dev-prose, `> Keep`
// in its pane, awaited by `typedOnce`. It leaves no declared question
// standing, the served bundle as it was, and the worker's profile with its
// worker, its cache and its settings as it found them.
import type { Page, Response } from "@playwright/test";
import { expect, paced, test } from "./fixtures";
import { answered, declaredPoll, HEX64, openHealth, openHistory, openSettings, PROSE, secondProfile, takeSettingsReports, toTheStream } from "./support/appPage";
import { readEnv } from "./support/env";
import { typedIn } from "./support/fleet";
import { ACT_WAIT_MS, dump, HAND_MS, HOLD_S, live, member, openStream, RECORDED_WAIT_MS, ROW_WAIT_MS, rowOf, watch, WRITE_WAIT_MS } from "./support/page";
import type { Watched } from "./support/page";
import { apiFromWorker, cacheContents, untilControlled, workerState } from "./support/worker";

test.use({ pageWorker: "allow" });

test.beforeEach(() => {
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

// The key that the worker keeps the index under (9.2's install row), which no route of the gateway serves.
const INDEX_KEY = "/index.html";
// The two files that 9.2 gives to the network alone.
const WORKER_SCRIPT = "/sw.js";
const BUILD_LIST = "/build.json";
// The manifest and the icons that the build lists beside its hashed assets (9.1).
const MANIFEST = "/manifest.webmanifest";
const ICONS: readonly string[] = ["/icons/apple-touch-icon.png", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/icon-maskable-512.png"];
const SCRIPT = /^\/assets\/[^/]+\.js$/;
const SHEET = /^\/assets\/[^/]+\.css$/;
// Every path of hera's API.
const API = /^\/v1(?:\/|$)/;

// The word the test of the calls searches the history for, and the one read it comes to (C3.2).
const WORD = "zebra";
const SEARCH_ASKED = "/v1/history?q=zebra&limit=200";
// A device with no hold: what it writes takes effect at hera's next tick.
const NO_HOLD = 0;
// How long hera has to record a write, a hold of the device's own before it or none.
const RECEIPT_WAIT_MS = HOLD_S * 1_000 + RECORDED_WAIT_MS;
// How long hera has to answer the review's read, which runs git.
const REVIEW_WAIT_MS = 30_000;
// The test of the calls pairs a browser, waits for the fleet and ends once a pane holds its answer.
const CALLS_TEST_MS = 300_000;

interface BuildList { bundle: string; files: string[] }

// The build's list as the run's gateway serves it now, asked by the test itself and through no worker.
async function servedList(page: Page): Promise<BuildList> {
  const answer = await page.request.get(BUILD_LIST);
  expect(answer.status(), "GET " + BUILD_LIST).toBe(200);
  const list: unknown = await answer.json();
  const bundle = member(list, "bundle"), files = member(list, "files");
  if (typeof bundle !== "string" || !Array.isArray(files)) throw new Error("the served " + BUILD_LIST + " is no list of a build");
  return { bundle, files: files.map(String) };
}

// What the worker's cache of the bundle `list` must be: the one cache, under the bundle's name, with the index and the listed files, sorted.
function cacheOf(list: BuildList): { name: string; paths: string[] }[] {
  return [{ name: "inbox-" + list.bundle, paths: [INDEX_KEY, ...list.files].sort() }];
}

// The page at the stream, live, and under its worker, which is the run's own script with none waiting behind it.
async function underItsWorker(page: Page): Promise<void> {
  await paced(page);
  await page.goto("/stream");
  await live(page);
  await untilControlled(page);
  await live(page);
  expect(await workerState(page)).toEqual({ controlled: true, active: readEnv().origin + WORKER_SCRIPT, waiting: false });
}

// hera's answers to the calls of `method` whose path ends with `pathEnds`, once there is one: the statuses they carry, each once.
async function reached(seen: Watched, method: string, pathEnds: string, within: number = ACT_WAIT_MS): Promise<number[]> {
  await expect.poll(() => seen.responses(method, pathEnds).length, { message: "hera answered " + method + " " + pathEnds, timeout: within }).toBeGreaterThan(0);
  return [...new Set(seen.responses(method, pathEnds).map((answer) => answer.status))];
}

// The words a test's declaration asks, each project's its own.
function askOf(project: string): string {
  return "Keep the fixture worker for " + project + "?";
}

interface Given { path: string; worker: boolean; network: boolean }

// From now on, every answer that `page` is given for a path of the origin:
// the path, whether the engine says that a service worker gave it
// (`fromServiceWorker`), and whether it names the server it came from, which
// an answer of the network does and no other: not one the worker gave from
// its cache, and not one the engine gave from its own memory of an earlier
// load. An answer joins a moment after it came, once its server was asked for.
function answersTo(page: Page): { all(): Given[]; stop(): void } {
  const origin = readEnv().origin, seen: Given[] = [];
  const note = (response: Response): void => {
    const url = response.url();
    if (!URL.canParse(url) || new URL(url).origin !== origin) return;
    const worker = response.fromServiceWorker();
    void response.serverAddr().then((server) => { seen.push({ path: new URL(url).pathname, worker, network: server !== null }); }, () => undefined);
  };
  page.on("response", note);
  return { all: () => [...seen], stop: () => { page.off("response", note); } };
}

// In the page: each of `paths` asked for by the page itself, a `fetch` of its own, and read to its end; the statuses, in order.
async function fetchEach(paths: string[]): Promise<number[]> {
  const statuses: number[] = [];
  for (const path of paths) {
    const answer = await fetch(path);
    await answer.arrayBuffer();
    statuses.push(answer.status);
  }
  return statuses;
}

interface Searched { read: { cache: string; path: string; length: number }[]; found: { path: string; needle: string }[] }

// In the page: every response of every cache of the origin, read as text and
// searched for each of `needles`. What was read, each with its length, and
// every place a needle was found.
async function searchCaches(needles: string[]): Promise<Searched> {
  const searched: Searched = { read: [], found: [] };
  for (const name of await caches.keys()) {
    const cache = await caches.open(name);
    for (const request of await cache.keys()) {
      const kept = await cache.match(request), path = new URL(request.url).pathname;
      const text = kept === undefined ? "" : await kept.text();
      searched.read.push({ cache: name, path, length: text.length });
      for (const needle of needles) if (text.includes(needle)) searched.found.push({ path, needle });
    }
  }
  return searched;
}

test("theWorkersCacheIsTheBuildsFilesAndTheIndex", async ({ page }) => {
  await underItsWorker(page);
  const list = await servedList(page);
  expect(list.bundle).toBe(readEnv().bundle);
  // 9.2's install row: the hashed assets, the manifest and the icons, and the index under its key.
  expect(list.files).toEqual(expect.arrayContaining([MANIFEST, ...ICONS]));
  expect(list.files.filter((file) => SCRIPT.test(file)).length, "the build's scripts").toBeGreaterThan(0);
  expect(list.files.filter((file) => SHEET.test(file)).length, "the build's style sheets").toBeGreaterThan(0);
  const kept = await cacheContents(page);
  expect(kept).toEqual(cacheOf(list));
  // And nothing that 9.2 keeps from a cache: no path of the API, and neither file of the network's alone.
  const paths = kept.flatMap((cache) => cache.paths);
  expect(paths.filter((path) => API.test(path) || path === WORKER_SCRIPT || path === BUILD_LIST)).toEqual([]);
});

test("anApiCallIsNeverServedFromTheCache", async ({ fresh, guard, browserName }, info) => {
  test.setTimeout(CALLS_TEST_MS);
  const poll = declaredPoll(askOf(info.project.name));
  const { page } = await secondProfile(fresh);
  await untilControlled(page);
  await openStream(page, NO_HOLD);
  expect(await workerState(page)).toMatchObject({ controlled: true, waiting: false });
  const list = await servedList(page), before = await cacheContents(page);
  expect(before).toEqual(cacheOf(list));
  await expect(rowOf(page, poll)).toBeVisible({ timeout: ROW_WAIT_MS });
  const typed = typedIn(PROSE);

  // From here on: what hera answered each call of the context, and every answer that a worker gave to one.
  const seen = watch(fresh), api = apiFromWorker(page);
  // A load under the worker: the sync and the stream.
  await paced(page);
  await page.reload();
  await live(page);
  expect(await reached(seen, "GET", "/v1/sync")).toEqual([200]);
  expect(await reached(seen, "GET", "/v1/stream")).toEqual([200]);

  // The History, and a search of hera: the one read that the word comes to, which hera answers and no worker.
  await openHistory(page);
  expect(await reached(seen, "GET", "/v1/history")).toEqual([200]);
  await page.waitForTimeout(HAND_MS);
  const searched = page.waitForResponse((response) => URL.canParse(response.url()) && new URL(response.url()).pathname + new URL(response.url()).search === SEARCH_ASKED,
    { timeout: ACT_WAIT_MS });
  await page.getByTestId("history-search").fill(WORD);
  const found = await searched;
  expect([found.request().method(), found.status(), found.fromServiceWorker()]).toEqual(["GET", 200, false]);
  await expect(page.getByTestId("history")).toHaveAttribute("data-searching", "true");

  // Health, which asks nothing of its own, and the review, pushed over it.
  await openHealth(page);
  await page.getByTestId("review-open").click();
  await expect(page.getByTestId("review")).toBeVisible();
  expect(await reached(seen, "GET", "/v1/router", REVIEW_WAIT_MS)).toEqual([200]);
  await page.getByTestId("review-back").click();
  await expect(page.getByTestId("health")).toBeVisible();

  // Settings, whose push block asks hera for this browser's state where the browser has web push at all.
  await openSettings(page);
  if (browserName === "chromium") expect(await reached(seen, "GET", "/v1/push")).toEqual([200]);
  await takeSettingsReports(guard, browserName, 1);

  // The Fleet.
  await page.getByTestId("nav-fleet").click();
  await expect(page.getByTestId("fleet-header"), "the Fleet's own line names hera's sessions").toContainText("hera ", { timeout: ACT_WAIT_MS });
  expect(await reached(seen, "GET", "/v1/fleet")).toEqual([200]);

  // And an answer.
  await toTheStream(page);
  await answered(page, poll, typed, RECEIPT_WAIT_MS);
  expect(await reached(seen, "POST", "/v1/items/" + poll + "/answer", WRITE_WAIT_MS)).toEqual([202]);

  // No answer to any call came from a worker, every read was answered 200 to its end, and the cache is what it was.
  expect(api.stop(), "the calls to hera that a worker answered").toEqual([]);
  for (const path of ["/v1/sync", "/v1/stream", "/v1/history", "/v1/router", "/v1/fleet"]) expect(await reached(seen, "GET", path), "the answers to GET " + path).toEqual([200]);
  const after = await cacheContents(page);
  expect(after).toEqual(before);
  expect(after.flatMap((cache) => cache.paths).filter((path) => API.test(path)), "the paths of the API in the worker's cache").toEqual([]);
});

test("theBuildsFilesComeFromTheWorker", async ({ page, browserName }) => {
  await underItsWorker(page);
  const list = await servedList(page), answers = answersTo(page);
  const own = [...list.files, WORKER_SCRIPT, BUILD_LIST];
  try {
    // A load under the worker, and then each file asked for by the page itself, a `fetch` of its own.
    await paced(page);
    await page.reload();
    await live(page);
    expect(await page.evaluate(fetchEach, own)).toEqual(own.map(() => 200));
    await expect.poll(() => own.filter((path) => !answers.all().some((answer) => answer.path === path)), "the files whose answer the page has not been given yet").toEqual([]);
    await expect.poll(() => answers.all().some((answer) => answer.path === "/stream"), "the load's own answer").toBe(true);
  } finally {
    answers.stop();
  }
  const given = (path: string): Given[] => answers.all().filter((answer) => answer.path === path);
  // The navigation is the worker's to answer (9.2: the network's index within 3 s, else the cached one).
  expect(given("/stream").map((answer) => answer.worker)).toEqual([true]);
  // The hashed assets, the icons and the manifest: never the network. The page's own request for each is the
  // worker's, from its cache. In Chromium so is every request of the load; WebKit gives a load its script and its
  // sheet from its own memory of the load before, with no worker and no server named, which asks nobody.
  expect(list.files.some((file) => file.startsWith("/assets/")) && list.files.some((file) => file.startsWith("/icons/"))).toBe(true);
  for (const file of list.files) {
    expect(given(file).filter((answer) => answer.network), "the answers to " + file + " that came from the network").toEqual([]);
    expect(given(file).filter((answer) => answer.worker).length, "the answers to " + file + " that the worker gave").toBeGreaterThan(0);
    if (browserName === "chromium") expect(given(file).filter((answer) => !answer.worker), "the answers to " + file + " that no worker gave").toEqual([]);
  }
  // The worker's own script and the build's list: the network's, every time.
  for (const file of [WORKER_SCRIPT, BUILD_LIST]) {
    expect(given(file).length, "the answers to " + file).toBeGreaterThan(0);
    expect(given(file).filter((answer) => answer.worker || !answer.network), "the answers to " + file + " that were not the network's").toEqual([]);
  }
});

test("nothingOfTheKeyOrTheDatabaseIsInTheCache", async ({ page, profile }) => {
  const env = readEnv();
  await underItsWorker(page);
  // The items of the stream, by their ids, as the page draws them and as its cache store keeps them.
  await expect(page.getByTestId("row").first()).toBeVisible({ timeout: ROW_WAIT_MS });
  const drawn = await page.getByTestId("row").evaluateAll((rows) => rows.map((row) => row.getAttribute("data-item") ?? ""));
  const kept: unknown = JSON.parse(await dump(page));
  const records = (store: string): { key: unknown; value: unknown }[] => {
    const found: unknown = member(member(kept, "stores"), store);
    if (!Array.isArray(found)) throw new Error("the dump names no store " + store);
    return found.map((record: unknown) => ({ key: member(record, "key"), value: member(record, "value") }));
  };
  const cached = records("cache").map((record) => String(record.key)).filter((key) => key.startsWith("item:")).map((key) => key.slice("item:".length));
  const items = [...new Set([...drawn, ...cached])].filter((id) => id !== "");
  expect(items.length, "the items the page holds").toBeGreaterThan(0);
  // The key: the device's id, its public point as the store keeps it, and its fingerprint as Health shows it.
  const [key] = records("key");
  const point = member(key?.value, "point");
  expect(member(key?.value, "device_id")).toBe(profile.deviceId);
  expect(typeof point === "string" && point.length > 0, "the key's public point, as the store keeps it").toBe(true);
  await openHealth(page);
  const fingerprint = (await page.getByTestId("this-device").getByTestId("device-fingerprint").textContent()) ?? "";
  expect(fingerprint).toMatch(HEX64);

  // Every cached response is read, and holds none of them. The search does find what is there: the bundle's id,
  // which the index carries and no other file of the build does.
  const searched = await page.evaluate(searchCaches, [profile.deviceId, String(point), fingerprint, ...items, env.bundle]);
  expect(searched.found).toEqual([{ path: INDEX_KEY, needle: env.bundle }]);
  expect(searched.read.map((one) => one.path).sort()).toEqual(cacheOf(await servedList(page))[0]?.paths);
  expect(searched.read.filter((one) => one.length === 0), "the cached responses that read as nothing").toEqual([]);
});
