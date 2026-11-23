// The proof of what the end-to-end tests of the history, Health, Settings,
// the installed app, updates and web push stand on beyond the earlier
// harness, once in each engine, in the desktop projects: the gateway serves
// a copy of the bundle that is the run's own, which a test replaces with a
// second bundle of the same sources and puts back (support/bundle.ts); a
// page comes under the real worker, whose state and cache a test reads
// (support/worker.ts); a second profile is a device of its own, which its
// test's end revokes, and the alarm it raised on the worker's profile, a
// new device's, is acknowledged before the next test begins (fixtures.ts,
// support/alarms.ts, support/appPage.ts);
// and the fleet's fake push service issues a subscription, takes what hera
// sends to it and says what it took, while a stubbed browser subscribes
// there and a push handed to the worker shows its card (support/push.ts).
//
// The file's name sorts after chat-harness.spec.ts on purpose: it allows the
// worker, and the files that do run in a group of their own, which is the
// last of a project only while the project's first file allows none.
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { listFiles } from "../test/support/node";
import { expect, LIVE_WAIT_MS, paced, test, WORKER_WAIT_MS } from "./fixtures";
import { alarmIds, openHealth, openHistory, openSettings, secondProfile, syncNow, takeSettingsReports } from "./support/appPage";
import { backToFirstBundle, bundleOf, secondBundle, serveBundle, serveFirstBundle } from "./support/bundle";
import { readEnv } from "./support/env";
import { inbox, PUSH_PORT, webRoot } from "./support/gateway";
import { dump, member, WRITE_WAIT_MS } from "./support/page";
import { answerWith, cards, deliver, newFakeSubscription, pushCalls, stubPush, tapCard, workerBadge } from "./support/push";
import { apiFromWorker, cacheContents, takeOfflineLines, untilControlled, wholeOffline, workerState } from "./support/worker";

test.use({ pageWorker: "allow" });

test.beforeEach(({}, info) => {
  test.skip(info.project.name.endsWith("-phone"), "once in each engine, in the desktop projects");
  test.skip(!readEnv().fleet, "the run has no fixture fleet (INBOX_E2E_NO_FLEET=1)");
});

const BUNDLE_ID = /^[0-9a-f]{64}$/;
// The client's own build, which no test may change, and the list it was stamped with.
const DIST = join(webRoot, "dist");
const DIST_LIST = join(DIST, "build.json");
// The index's mark of its bundle, as the stamp writes it.
function mark(bundle: string): string {
  return '<meta name="inbox-bundle" content="' + bundle + '">';
}

// What the run's gateway answers `GET <path>` with, which must be 200: its text.
async function served(path: string): Promise<string> {
  const answer = await fetch(readEnv().origin + path, { signal: AbortSignal.timeout(WRITE_WAIT_MS) });
  expect(answer.status, "GET " + path).toBe(200);
  return answer.text();
}

// The bundle that the gateway's `build.json` names now.
async function servedBundle(): Promise<unknown> {
  const list: unknown = JSON.parse(await served("/build.json"));
  return member(list, "bundle");
}

// The paths that the worker's cache of `bundle` holds: the index under its key and the files the build lists, sorted.
function cachedPaths(): string[] {
  const list: unknown = JSON.parse(readFileSync(DIST_LIST, "utf8"));
  const files: unknown = member(list, "files");
  if (!Array.isArray(files)) throw new Error(DIST_LIST + " lists no files");
  return ["/index.html", ...files.map(String)].sort();
}

// The page at the stream, once its line reads live.
async function openLive(page: Page): Promise<void> {
  await paced(page);
  await page.goto("/stream");
  await expect(page.getByTestId("freshness")).toHaveAttribute("data-state", "live", { timeout: LIVE_WAIT_MS });
}

// The state of each device of the roster by its id, as the terminal lists them (`devices`: id, state, platform, name).
function rosterStates(): Map<string, string> {
  const listed = inbox(["devices"]);
  expect(listed.status, listed.stderr).toBe(0);
  return new Map(listed.stdout.trimEnd().split("\n").map((line) => {
    const [id = "", state = ""] = line.split("  ");
    return [id, state];
  }));
}

test("theGatewayServesTheRunsOwnCopyOfTheBundle", async () => {
  const env = readEnv();
  expect(env.webRoot).toBe(join(env.stateDir, "web"));
  // The copy is the build, file for file, and the gateway serves it: its list names the bundle the run began with.
  expect(listFiles(env.webRoot)).toEqual(listFiles(DIST));
  expect(member(JSON.parse(readFileSync(DIST_LIST, "utf8")), "bundle")).toBe(env.bundle);
  expect(await servedBundle()).toBe(env.bundle);
  expect(await served("/")).toContain(mark(env.bundle));
});

// The two tests that serve the second bundle. Each puts the first back in a
// `finally` of its own; and after each, whatever became of it, the first
// bundle is served once more: a test that Playwright timed out may never
// reach its `finally`, and the second bundle left served would fail every
// later spec of the run, which compares against the bundle the run began
// with. The copy is file work and one question to the gateway, and needs no
// page.
test.describe("the second bundle, served and put back", () => {
  test.afterEach(() => serveFirstBundle());

  test("aSecondBundleIsAnotherBundleOfTheSameSources", async () => {
    const env = readEnv();
    const before = readFileSync(DIST_LIST, "utf8"), stampedAt = statSync(DIST_LIST).mtimeMs, files = listFiles(DIST);
    const second = secondBundle();
    expect(second.bundle).toMatch(BUNDLE_ID);
    expect(second.bundle).not.toBe(env.bundle);
    // It is made once in a run: asked for again, it is the same directory and the same bundle.
    expect(secondBundle()).toEqual(second);
    try {
      await serveBundle(second.dir);
      expect(await servedBundle()).toBe(second.bundle);
      expect(await served("/sw.js")).toContain(second.bundle);
      expect(await served("/")).toContain(mark(second.bundle));
      expect(listFiles(env.webRoot)).toEqual(listFiles(second.dir));
    } finally {
      await serveFirstBundle();
    }
    expect(await servedBundle()).toBe(env.bundle);
    const worker = await served("/sw.js");
    expect(worker).toContain(env.bundle);
    expect(worker).not.toContain(second.bundle);
    expect(listFiles(env.webRoot)).toEqual(files);
    // And the client's own build was never touched: its list is the text it was, written when it was.
    expect(readFileSync(DIST_LIST, "utf8")).toBe(before);
    expect(statSync(DIST_LIST).mtimeMs).toBe(stampedAt);
    expect(listFiles(DIST)).toEqual(files);
  });

  test("aPageIsBroughtBackToTheFirstBundle", async ({ fresh }) => {
    // On a device of the test's own: what a page keeps of a bundle it once loaded stays out of the worker's profile.
    const env = readEnv(), second = secondBundle();
    const { page } = await secondProfile(fresh);
    await untilControlled(page);
    expect(await bundleOf(page)).toBe(env.bundle);
    try {
      await serveBundle(second.dir);
      // A navigation takes the network's index while hera answers: the next load is the second bundle's page.
      await paced(page);
      await page.reload();
      await expect.poll(() => bundleOf(page).catch(() => null), { timeout: WORKER_WAIT_MS }).toBe(second.bundle);
    } finally {
      await backToFirstBundle(page);
    }
    expect(await bundleOf(page)).toBe(env.bundle);
    expect(await workerState(page)).toEqual({ controlled: true, active: env.origin + "/sw.js", waiting: false });
    expect(await cacheContents(page)).toEqual([{ name: "inbox-" + env.bundle, paths: cachedPaths() }]);
    expect(await servedBundle()).toBe(env.bundle);
  });
});

test("aPageComesUnderItsWorker", async ({ page }) => {
  const env = readEnv();
  await openLive(page);
  await untilControlled(page);
  expect(await workerState(page)).toEqual({ controlled: true, active: env.origin + "/sw.js", waiting: false });
  await expect(page.getByTestId("freshness")).toHaveAttribute("data-state", "live", { timeout: LIVE_WAIT_MS });
  // The worker's one cache holds the index and the files that the build lists, put at its install.
  expect(await cacheContents(page)).toEqual([{ name: "inbox-" + env.bundle, paths: cachedPaths() }]);
  expect(await bundleOf(page)).toBe(env.bundle);
  // A load under the worker: the page's calls to hera are answered, and none of them by the worker.
  const api = apiFromWorker(page);
  await paced(page);
  await page.reload();
  await expect(page.getByTestId("freshness")).toHaveAttribute("data-state", "live", { timeout: LIVE_WAIT_MS });
  expect(api.stop()).toEqual([]);
});

test("aControlledPageIsCutOffWholeAndLetBack", async ({ fresh, guard }) => {
  // The whole context off the network, its navigations too: a load is the worker's to answer, from its cache, and
  // the page that it brings is the app, which says that it is offline.
  const env = readEnv();
  const { page } = await secondProfile(fresh);
  await untilControlled(page);
  const line = page.getByTestId("freshness");
  await wholeOffline(fresh, true);
  try {
    expect(await page.evaluate(() => navigator.onLine)).toBe(false);
    await page.reload();
    expect(await bundleOf(page)).toBe(env.bundle);
    await expect(line).toHaveText(/^Offline/, { timeout: LIVE_WAIT_MS });
  } finally {
    await wholeOffline(fresh, false);
  }
  expect(await page.evaluate(() => navigator.onLine)).toBe(true);
  await syncNow(page);
  // What the engine wrote of the requests that found no network is the test's own doing.
  takeOfflineLines(guard);
});

// The second profile's device and the alarm it raised on the worker's
// profile, left by the first of these two tests for the second: what the end
// of a test and the beginning of the next do with them is the second's to read.
test.describe.serial("a second profile, and the test after it", () => {
  let left: string | null = null;

  test("aSecondProfileIsADeviceOfItsOwn", async ({ page, profile, fresh, guard, browserName }) => {
    await openLive(page);
    await expect(page.getByTestId("freshness")).toHaveAttribute("data-alarms", "0");
    const second = await secondProfile(fresh);
    expect(second.deviceId).not.toBe(profile.deviceId);
    expect(rosterStates().get(second.deviceId)).toBe("active");
    await expect(second.page.getByTestId("health")).toBeVisible();
    // The worker's profile learns of the pairing it did not make, and says so: one alarm, the new device's.
    await syncNow(page);
    await expect(page.getByTestId("freshness")).toHaveAttribute("data-alarms", "1", { timeout: LIVE_WAIT_MS });
    await openHealth(page);
    expect(await alarmIds(page)).toEqual(["device:" + second.deviceId]);
    // The other two roots open by their entries too.
    await openHistory(page);
    await openSettings(page);
    await takeSettingsReports(guard, browserName, 1);
    left = second.deviceId;
  });

  test("everyTestBeginsWithNoStandingAlarmOfANewDevice", async ({ page }) => {
    if (left === null) throw new Error("the test before this one left no device: the two run together, in their order");
    // The profile of the test before was closed and its device revoked at that test's end.
    expect(rosterStates().get(left)).toBe("revoked");
    // The alarm stood in the store when this test began, and was acknowledged before its page ran the client.
    await openLive(page);
    await expect(page.getByTestId("freshness")).toHaveAttribute("data-alarms", "0");
    await openHealth(page);
    expect(await alarmIds(page)).toEqual([]);
    const kept: unknown = member(member(JSON.parse(await dump(page)), "stores"), "audit");
    if (!Array.isArray(kept)) throw new Error("the dump names no store audit");
    const records = new Map(kept.map((record: unknown) => [member(record, "key"), member(record, "value")]));
    expect(records.get("alarm:device:" + left)).toMatchObject({ id: "device:" + left, kind: "newDevice", device_id: left, acknowledged_at: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/) });
    expect(records.get("acknowledged")).toContain(left);
  });
});

test("theFakePushServiceIssuesASubscriptionAndRecordsNothingYet", async () => {
  expect(readEnv().push).toBe(true);
  expect(readEnv().pushPid).toBeGreaterThan(0);
  // A subscription that is issued is no call: the record is what it was. (It is `[]` until hera has sent something:
  // a run's projects share the one fake, so a project after the first may find what a spec of web push left there.)
  const before = pushCalls();
  const issued = newFakeSubscription();
  expect(issued.endpoint).toMatch(new RegExp("^http://127\\.0\\.0\\.1:" + String(PUSH_PORT) + "/push/[A-Za-z0-9_-]{22}$"));
  expect(issued.p256dh).toHaveLength(87);
  expect(issued.auth).toHaveLength(22);
  expect(newFakeSubscription().endpoint).not.toBe(issued.endpoint);
  expect(pushCalls()).toEqual(before);
});

test("aStubbedBrowserSubscribesAtTheFakeAndAPushShowsItsCard", async ({ fresh, guard, browserName }) => {
  const env = readEnv();
  await stubPush(fresh);
  const { page } = await secondProfile(fresh);
  await untilControlled(page);
  await openSettings(page);
  const block = page.getByTestId("push");
  await expect(block).toHaveAttribute("data-view", "off", { timeout: LIVE_WAIT_MS });
  // The stub hands the page a subscription of the fake's, hera takes it, and Settings reads it on.
  const before = pushCalls().length;
  await page.getByTestId("push-toggle").click();
  await expect(block).toHaveAttribute("data-view", "on", { timeout: WRITE_WAIT_MS });
  // A reload finds the subscription in force: it is kept in the test's own process.
  await paced(page);
  await page.reload();
  await openSettings(page);
  await expect(block).toHaveAttribute("data-view", "on", { timeout: LIVE_WAIT_MS });
  // hera's test push reaches the fake, which opens it and records its payload, answered as it was told to answer.
  answerWith(201);
  await page.getByTestId("push-test").click();
  await expect.poll(() => pushCalls().length, { timeout: WRITE_WAIT_MS }).toBe(before + 1);
  const call = pushCalls().at(-1);
  expect(call).toMatchObject({ status: 201, problem: null, payload: { v: 1, kind: "test", path: "/stream" } });
  expect(typeof call?.topic).toBe("string");
  expect(typeof call?.urgency).toBe("string");
  // Settings was drawn twice, before the reload and after it.
  await takeSettingsReports(guard, browserName, 2);
  // Chromium alone hands a push to a worker and a card's tap to its click.
  if (browserName !== "chromium") return;
  const payload = call?.payload ?? {};
  await deliver(page, payload);
  await expect.poll(() => cards(page), { timeout: WRITE_WAIT_MS }).toHaveLength(1);
  const [card] = await cards(page);
  expect(card).toMatchObject({ tag: payload["tag"], body: payload["body"], data: { path: "/stream" } });
  // The push carried the count for the app's badge, which the worker set, or cleared for a count of 0.
  expect(await workerBadge(page)).toBe(payload["badge"]);
  await tapCard(fresh, card?.tag ?? "");
  await expect(page).toHaveURL(env.origin + "/stream", { timeout: WRITE_WAIT_MS });
  await expect.poll(() => cards(page), { timeout: WRITE_WAIT_MS }).toEqual([]);
});
