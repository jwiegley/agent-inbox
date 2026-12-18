// The fixtures of every end-to-end spec: the browser's profiles, which are
// persistent contexts on directories of the run's own, their pages under no
// service worker unless a spec's file allows one, and reading their
// visibility from the test; the pairing of one with
// no one at the terminal; and the guard, which fails a test whose page broke a
// rule of the policy, asked another origin for anything, threw, or wrote an
// error to the console. And what more than one spec needs beside them: the
// one clock that paces the loads of a run against the gateway's limit by
// address, the pace of a device's showings of the History against the pages
// that hera gives it, the waits, and the trial of a markup sink with the
// report that the guard keeps of it. And two things that keep one test's
// pairings out of the next: a profile has its devices revoked when it is
// closed, a test's own
// and the worker's alike, and the alarm of a new device that stands on the
// worker's profile, and no other alarm, is acknowledged before each test's
// page runs the client. And the watch of the fixture fleet's loop: a test of
// a run with a fleet begins only while the loop's process is there. And two
// small things of a test itself: whether its project is a phone's, and a
// measurement noted with it.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test as base, expect } from "@playwright/test";
import type { BrowserContext, BrowserType, ConsoleMessage, Page, Request, Response, TestInfo, ViewportSize } from "@playwright/test";
import { ALARM_STORE, acknowledgeNewDevices } from "./support/alarms";
import { readEnv } from "./support/env";
import { isLoop, revoke, startPair, uniqueName } from "./support/gateway";

export interface Profile { context: BrowserContext; deviceId: string }
// `console` holds every message of the console whose type is `error`, in the
// order they were written, whatever wrote them: the page's own code, or the
// browser for an answer that refuses or a rule of the policy that it enforced.
export interface Guard { violations: string[]; foreign: string[]; errors: string[]; console: string[] }

// The guard of the test that runs now. A worker runs one test at a time, and
// the worker's own profile outlives each test, so what a context sees goes to
// whichever test is running, and to none between two tests.
let current: Guard | null = null;

// What hera answered 429 to during the test that runs now, which the guard's
// failure names beside the browser's line for it, since that line names
// neither the call nor the limit: the call, hera's own answer, which says
// the limit by its code and the wait it asks, and what the worker's contexts
// had asked of hera in the minute before, since hera gives a device 30 reads
// of an item a minute, the rows on screen among them, and the run's gateway
// an address 3,000 requests (gateway/agent_inbox/limits.py; the setup's
// `address_per_minute`). A note changes no verdict: the test fails by the
// guard's lists, as before.
interface Refused { call: string; before: string; said: string }
let refused: Refused[] = [];
// Each request of each context of the worker in the last minute: when, by which context, and what.
const MINUTE_MS = 60_000;
const asked: { at: number; context: number; method: string; path: string }[] = [];
let contexts = 0;
// The number that `asked` knows each watched context by.
const serials = new WeakMap<BrowserContext, number>();

// A request of the context `context`, kept for a minute.
function noteAsked(context: number, method: string, url: URL): void {
  const now = Date.now();
  while (asked.length > 0 && now - (asked[0]?.at ?? now) > MINUTE_MS) asked.shift();
  asked.push({ at: now, context, method, path: url.pathname + url.search });
}

// What the minute before now holds: the requests of the context `context`, its reads of an item whole and of the rows on screen among them, and the requests of every context.
function minuteBefore(context: number): string {
  const now = Date.now(), within = asked.filter((one) => now - one.at <= MINUTE_MS), own = within.filter((one) => one.context === context);
  const reads = own.filter((one) => one.method === "GET" && one.path.startsWith("/v1/items"));
  const whole = reads.filter((one) => /^\/v1\/items\/[^/?]+$/.test(one.path)).length;
  return "in the minute before, its context asked " + String(own.length) + " times, " + String(whole) + " reads of an item whole and " + String(reads.length - whole)
    + " of the rows on screen or of a tag among them; every context of the worker, " + String(within.length) + " times";
}

// The notes of the answers of 429, for the guard's failure: empty where there was none.
function refusedLines(): string {
  return refused.map((one) => "\n  hera answered 429 to " + one.call + (one.said === "" ? "" : ": " + one.said) + "; " + one.before).join("");
}

// The console messages that count as a violation: the browser's own report of
// a refused load or sink, and the page's line for a digest that differs (C5.1).
const NAMED: readonly string[] = ["Content Security Policy", "Trusted Type", "C5.1:"];
const BINDING = "inboxViolation";

// A report of the page's own `securitypolicyviolation` event as watch() keeps
// it in the guard: the directive and what was blocked. And the report of a
// guarded sink that was given a string.
const REPORT = /^[a-z-]+ \S*$/;
export const SINK_REFUSED = "require-trusted-types-for trusted-types-sink";
// An engine's own line in the console for a refusal of the policy: each names
// the trusted value that a sink was not given, the policy that was not made,
// or the policy itself.
const REFUSAL = /Trusted(?:HTML|Script|ScriptURL|TypePolicy)\b|Trusted Type|Content Security Policy/;

// WebKit's line for a request that a page begins while a load of that page
// is under way, which is from the load's own request until its document has
// come. WebKit stops the requests of the page that is left as the load
// begins, its stream among them, and refuses each one the page begins after
// that, with no request sent, writing this line for it as an error of the
// page; the same load leaves no line in Chromium. So a page left by a load
// whose document is in coming for longer than the first delay of the page's
// reconnection (src/core/net/reconnect.ts, 1 s) begins its next sync inside
// the load, and a page that polls, as the Fleet's, begins a read there
// whenever the load falls on one (seen in the whole run of 2026-11-22 for
// both, in two tests of e2e/look.spec.ts, while the machine was loaded; and
// of a page at the stream with the next document held back for 1.6 s and
// for 3.5 s, five times of five, and never with one held back for 0.6 s or
// not at all, three times; a page just loaded at the Fleet, its first reads
// still to begin, met it once with no document held back). The line is the
// engine's, for the test's own load, and says nothing of the page that is
// loaded. Playwright reads a console error of WebKit's whose source is the
// page's code as an error thrown in the page, and cuts it at its first
// colon, which is the one after the URL's scheme: the scheme is read before
// that colon, and the rest of the URL after it, with one slash or two.
const CUT_BY_A_LOAD = /^Fetch API cannot load ([a-z]+): ?\/{1,2}(\S+) due to access control checks\.$/;

// The URL named by an error of a page that is WebKit's line for a request
// cut by a load (CUT_BY_A_LOAD); null for any other error, and for such a
// line whose URL cannot be read.
export function cutByALoad(error: string): URL | null {
  const found = CUT_BY_A_LOAD.exec(error);
  if (found === null) return null;
  const url = String(found[1]) + "://" + String(found[2]);
  return URL.canParse(url) ? new URL(url) : null;
}

// The pages a load of which is under way: from the request of a load of the
// page's own frame until that frame has a document again, or the load failed.
const loading = new WeakSet<Page>();

// The shapes of URL that the worker's contexts have asked the gateway for,
// each with the methods it was asked by: a shape is a URL's path and whether
// it carries a query, and a request is counted as the `request` listener of
// watch() saw it sent. WebKit's line names a URL and no method, and a page
// left by a load may have begun a write there as well as a read: the line is
// the load's own only for a read, which the page makes again once it is
// loaded, where a write that the engine refused is John's answer lost. The
// call that the line names is itself never seen: WebKit sends no request for
// a call that it refuses and Playwright reports none (seen 2026-11-23 with
// Playwright 1.64.1's WebKit: of a sync and of a POST that one load cut,
// neither was reported as a request). So its method is taken from the
// requests of its shape that were sent before it. hera serves one path by
// more than one method, a chat's messages, which the client reads with a
// query and writes without one (gateway/agent_inbox/api; `messages` of
// src/core/net/endpoints.ts): the query's presence tells the two apart.
//
// The page is not made to tell of its own calls. That was tried, with
// `fetch` wrapped by a script of each document, told through a function of
// the test's and then through a line of the console: with either, a page
// under its service worker that a load left went on syncing beside the page
// that was loaded, for as long as the test looked (e2e/look.spec.ts,
// anIdlePageAsksOnlyForItsStream, three whole runs of three in webkit-phone,
// and none without the script).
const askedBy = new Map<string, Set<string>>();

// The shape of `url`: its path, and a question mark where it carries a query.
function shapeOf(url: URL): string {
  return url.pathname + (url.search === "" ? "" : "?");
}

// A request of the gateway's origin, as it was sent: its method joins those of its URL's shape.
function noteShape(method: string, url: URL): void {
  const shape = shapeOf(url);
  askedBy.set(shape, (askedBy.get(shape) ?? new Set<string>()).add(method));
}

// Whether the call that WebKit's line names by `url` is known for a read:
// requests of its shape were sent before, and every one of them by GET. A
// shape that was never asked for is no read, and one that a POST, a PUT or a
// DELETE was sent for is none either.
function knownForARead(url: URL): boolean {
  const methods = askedBy.get(shapeOf(url));
  return methods !== undefined && methods.size === 1 && methods.has("GET");
}

// The lines that the guard of the test that runs now did not keep, each
// WebKit's own for a read of the gateway's origin that a page began while a
// load of it was under way (CUT_BY_A_LOAD, knownForARead): the URLs they
// name, in order. No other error of a page is kept from the guard: not this
// line in Chromium, not one that names another origin, not one of a page
// that no load is under way for, and not one for a call that is not known
// for a read, a POST's, a PUT's or a DELETE's among them, which stays in the
// guard's errors and fails its test.
let cut: string[] = [];
export function cutByLoads(): readonly string[] {
  return cut;
}

// A gateway gives one address 1,200 requests a minute, with bursts of 240
// (ADDRESS_PER_MINUTE of gateway/agent_inbox/config.py), and answers 429
// beyond them; a page that was loaded then is hera's refusal as text. Every
// test of a run comes from one address, so the run's own gateway is given
// more by its gateway.toml, 3,000 a minute with bursts of 600
// (`address_per_minute`, which the development gateway alone reads;
// global-setup.ts). A load of the page is six requests at the most: the
// page, its script, its style sheet, the sync, the stream and the worker's
// script. So a load that is one of many in a row waits until 150 ms have
// passed since the load before it, in which the address earns 7.5 requests,
// more than the load spends.
//
// The clock is one for the worker, and the run has one worker
// (playwright.config.ts): a worker loads this module once, whichever specs it
// runs. `paced` moves it, and so does watch(), at every load of a page in a
// context of these fixtures, paced or not: a paced load therefore keeps its
// distance from the pairing of the worker's profile and from the last load of
// the spec before it, as from the load before it in its own spec.
//
// The first load of a profile whose pages may register the worker costs more
// than six requests: the worker installs then, and its install asks for the
// build's list, the index and every file of the list, some fifteen requests
// with the manifest and the icon that such a page asks for. So that load
// moves the clock on by the 300 ms in which the address earns fifteen, and
// pairIn's own load is a paced one: a spec that pairs profile after profile
// under the worker keeps inside the limit by that alone.
const BETWEEN_LOADS_MS = 150;
const WORKER_INSTALL_MS = 300;
let lastLoadAt = 0;

// Before a load of `page` (`goto` or `reload`) that is one of many in a row:
// waits until BETWEEN_LOADS_MS have passed since the last load of the worker.
export async function paced(page: Page): Promise<void> {
  const wait = lastLoadAt + BETWEEN_LOADS_MS - Date.now();
  if (wait > 0) await page.waitForTimeout(wait);
  lastLoadAt = Date.now();
}

// hera gives a device ten pages of its history at once and one more every
// 6 s (HISTORY_PER_MINUTE and HISTORY_BURST of gateway/agent_inbox/limits.py),
// and answers 429 beyond them, for which the browser writes a line that the
// guard fails a test by. A showing of the History reads one page, and goes
// on by the cursor for up to five while the rows of a page left the stream
// today (HISTORY_PAGES_AT_ONCE of src/core/history/model.ts): on a new fleet
// that is one page, and late in a whole run, whose every item left the
// stream today, five. So a device that shows the History from one freshly
// loaded document after another, as the worker's own does where a spec walks
// the routes or sweeps the screens, spends its ten pages in two showings (the
// whole run of 2026-11-27: e2e/policy.spec.ts in chromium-phone, behind the
// sweeps of e2e/look.spec.ts). So does a device of a test's own that shows
// the History, searches it, and shows it again after a purge: five pages, one
// and five inside two seconds (the whole run of 2026-11-28:
// e2e/offline.spec.ts in chromium-desktop). The History's model reads again
// by itself only 60 s after its last read began, which hera's pace has
// earned back by then: what spends the ten is a showing in a new document,
// by a load or in the next test's page, and a showing after a purge.
//
// So every shared way to the History waits here first: `openHistory` of
// support/appPage.ts, the row `history` of SCREENS (support/look.ts), and
// the specs that press the entry or load the path themselves
// (e2e/policy.spec.ts, e2e/look.spec.ts); and a test that has the History
// shown again after a purge calls this before the page is shown.
//
// A device that has asked for fewer than five pages in the last minute has
// six of its ten to spend at the least, since a minute earns ten: a showing's
// five fit. What a context asked is in `asked`, by its number, every request
// of it as watch() saw it sent, which is when hera counts it, a search's
// page and a page whose request was aborted among them.
const HISTORY_PATH = "/v1/history";
const HISTORY_PAGES_A_SHOWING = 5;
// How long past the minute a wait ends, so that the page it waited out is a minute old by hera's clock too.
const PAST_THE_MINUTE_MS = 250;

// When the context numbered `context` asked for each page of the history within the minute before `now`, the oldest first.
function historyAsked(context: number, now: number): number[] {
  return asked.filter((one) => one.context === context && one.method === "GET" && one.path.split("?")[0] === HISTORY_PATH && now - one.at < MINUTE_MS).map((one) => one.at);
}

// Before `page` shows the History, by a load at its path, by a press of its
// entry, or by being shown again after a purge with the History in front:
// waits until the page's context has asked hera for fewer than
// five pages of the history in the last minute, a minute at the most where
// nothing asks meanwhile. The time waited is the pacing's and none of the
// test's: the test's limit is moved on by as much. A context that these
// fixtures do not watch has no record, and nothing is waited for.
export async function historyPaced(page: Page): Promise<void> {
  const context = serials.get(page.context());
  if (context === undefined) return;
  // Two waits at the most: a context that still asks for five pages in each minute while this waits is at fault (a
  // read tried again and again), and the wait would otherwise never end, with no limit of the test's to end it.
  for (let waits = 0; ; waits += 1) {
    const now = Date.now(), pages = historyAsked(context, now);
    if (pages.length < HISTORY_PAGES_A_SHOWING) return;
    if (waits === 2) throw new Error("historyPaced: after two waits the context still asked for " + String(pages.length) + " pages of the history in the last minute");
    // Once the fifth newest of them is a minute old, four are left.
    const wait = (pages[pages.length - HISTORY_PAGES_A_SHOWING] ?? now) + MINUTE_MS + PAST_THE_MINUTE_MS - now;
    base.info().setTimeout(base.info().timeout + wait);
    await page.waitForTimeout(wait);
  }
}

// The contexts whose whole network is taken now, which `wholeOffline` of support/worker.ts says as it takes it and
// gives it back: the one way a test takes a context's network.
const offline = new WeakSet<BrowserContext>();
export function networkTaken(context: BrowserContext, off: boolean): void {
  if (off) offline.add(context);
  else offline.delete(context);
}

// What Playwright's Firefox says of a request that failed because its context was offline (`request.failure()`),
// and the line that the guard writes for it there, in the form of the other engines' own (`watch`, below).
const FIREFOX_OFFLINE = "NS_ERROR_OFFLINE";
export const FIREFOX_OFFLINE_LINE = "Failed to load resource: " + FIREFOX_OFFLINE;

// Every page of `context`, now and later, reports to the guard, and each load of one moves the clock of `paced`:
// the first load of a context that `installs`, one whose pages may register the worker, by the install's worth more.
async function watch(context: BrowserContext, origin: string, installs: boolean, engine: string): Promise<void> {
  await context.exposeBinding(BINDING, (_source, directive: string, blocked: string) => {
    current?.violations.push(directive + " " + blocked);
  });
  await context.addInitScript((binding) => {
    document.addEventListener("securitypolicyviolation", (event) => {
      const report: unknown = Reflect.get(window, binding);
      if (typeof report === "function") report(event.violatedDirective, event.blockedURI);
    });
  }, BINDING);
  context.on("console", (message) => {
    const text = message.text();
    if (NAMED.some((name) => text.includes(name))) current?.violations.push(text);
    if (message.type() === "error") current?.console.push(text);
  });
  const serial = ++contexts;
  serials.set(context, serial);
  let first = installs;
  context.on("request", (request) => {
    if (request.isNavigationRequest()) {
      lastLoadAt = Date.now() + (first ? WORKER_INSTALL_MS : 0);
      first = false;
      const page = loadedPage(request);
      if (page !== null) loading.add(page);
    }
    if (!URL.canParse(request.url()) || new URL(request.url()).origin !== origin) current?.foreign.push(request.url());
    else {
      noteAsked(serial, request.method(), new URL(request.url()));
      noteShape(request.method(), new URL(request.url()));
    }
  });
  // Chromium and WebKit write a line to the console for each answer that is an error, which the guard holds until the
  // test that brought the answer about takes it (`takeLines`); Firefox writes none. So that a spec holds in Firefox what
  // it holds in the other two, and that an answer no test expects fails there too, the guard writes that line itself for
  // a Firefox: the words the other engines use, with the answer's status and its text.
  //
  // Nor does Firefox write a line for a request that found no network, which Chromium and WebKit each do where the
  // whole context is offline (support/worker.ts, `wholeOffline`): that line is a test's one proof that its page did
  // ask while there was no network. So the guard writes it too, FIREFOX_OFFLINE_LINE, for each request of a context
  // whose network is taken (`networkTaken`) that Playwright tells as failed for that, no load of a document among
  // them, of which no engine writes that line. A call that a route cut (`goOffline` of support/page.ts) gets none,
  // as in WebKit: such a line would be none of Chromium's cut lines that `takeTheCut` takes, and would stand in the
  // guard and fail the test at its end. So the
  // context's own state is asked, and not the failure's name alone, which is the same for both (measured 2026-12-18
  // with Playwright 1.64.1's Firefox: every call of e2e/offline.spec.ts's pages under `wholeOffline`, and every
  // call that `goOffline` cut in e2e/handover.spec.ts, failed as NS_ERROR_OFFLINE; a stream that the page itself
  // let go, under either, as NS_BINDING_ABORTED).
  if (engine === "firefox") {
    context.on("response", (response) => {
      if (response.status() >= 400) current?.console.push("Failed to load resource: the server responded with a status of " + String(response.status()) + " (" + response.statusText() + ")");
    });
    context.on("requestfailed", (request) => {
      if (offline.has(context) && !request.isNavigationRequest() && request.failure()?.errorText === FIREFOX_OFFLINE) current?.console.push(FIREFOX_OFFLINE_LINE);
    });
  }
  context.on("response", (response) => {
    if (response.status() !== 429 || current === null || !URL.canParse(response.url())) return;
    const url = new URL(response.url());
    const noted: Refused = { call: response.request().method() + " " + url.pathname + url.search, before: minuteBefore(serial), said: "" };
    refused.push(noted);
    // hera's answer is read a moment later, where the page still stands: its `error` names the code and `retry_after_s`.
    void response.text().then((body) => { noted.said = body.replace(/\s+/g, " ").slice(0, 300); }, (fault: unknown) => { noted.said = "(its answer was not read: " + String(fault).slice(0, 120) + ")"; });
  });
  // A load is over once its frame has a document again, and once its request has failed.
  const follow = (page: Page): void => {
    page.on("framenavigated", (frame) => {
      if (frame === page.mainFrame()) loading.delete(page);
    });
  };
  context.pages().forEach(follow);
  context.on("page", follow);
  context.on("requestfailed", (request) => {
    const page = request.isNavigationRequest() ? loadedPage(request) : null;
    if (page !== null) loading.delete(page);
  });
  context.on("weberror", (thrown) => {
    const error = String(thrown.error()), page = thrown.page(), url = cutByALoad(error);
    if (engine === "webkit" && url !== null && url.origin === origin && page !== null && loading.has(page) && knownForARead(url)) cut.push(url.href);
    else current?.errors.push(error);
  });
}

// The page whose own frame `request` loads a document for; null for the request of a frame inside a page, and for one whose frame cannot be told.
function loadedPage(request: Request): Page | null {
  try {
    const frame = request.frame(), page = frame.page();
    return frame === page.mainFrame() ? page : null;
  } catch {
    return null;
  }
}

// The name, on a page's `window`, of what its `document.visibilityState` reads.
export const VISIBILITY = "inboxE2eVisibility";

// Every page of `context`, now and later, reads `document.visibilityState`
// and `document.hidden` from a value that the test sets (setVisibility,
// support/page.ts), `visible` at each load: a headless engine tells no page
// that it is hidden. The two are redefined on the prototype, so that a
// property a test puts on the document itself, and takes away again, still
// reads as the test left it.
async function settableVisibility(context: BrowserContext): Promise<void> {
  await context.addInitScript((name) => {
    Reflect.set(window, name, "visible");
    Object.defineProperty(Document.prototype, "visibilityState", { configurable: true, get: (): unknown => Reflect.get(window, name) });
    Object.defineProperty(Document.prototype, "hidden", { configurable: true, get: (): boolean => Reflect.get(window, name) === "hidden" });
  }, VISIBILITY);
}

// Every page of `context`, now and later, has no `PushManager`: it reads as
// a browser without web push, and the client asks nothing of one. It is for
// the two engines whose build for Playwright has a `PushManager` with no
// push service behind it. In WebKit a page that asked it for its
// subscription, as the client does once a pairing is in force and its worker
// is active, was loaded anew by the engine and then answered nothing more, a
// test's `evaluate` among it (seen 2026-11-22 with Playwright 1.64.1's
// WebKit, on a profile whose pages may register the worker: under `block` no
// worker becomes ready, and the client never reaches the manager). In
// Firefox the same question is rejected with the engine's own `AbortError`,
// `Error retrieving push subscription.`, at each open of a paired page and
// each showing of Settings. Until 2026-12-04 the client told that to its
// console as a fault of its own (`sync fault (internal): AbortError`), and
// the guard failed the test for the line (traced that day from
// e2e/look.spec.ts, whose file allows the worker: no abort of the page's own
// making, and nothing of the sync engine's); since then it reads such a
// manager as no web push at all (src/core/push.ts), which one case holds
// with the engine's own manager given back. A spec of web push gives the
// context a manager of its own (`stubPush`, support/push.ts).
//
// The engine's own manager is kept under a name of the fixtures' own, which
// the client reads nowhere, for the one case that asks it what a Firefox
// with no push service answers (`withEnginesPushManager`).
const ENGINES_PUSH = "__inboxE2eEnginesPushManager";
async function withoutPushManager(context: BrowserContext): Promise<void> {
  await context.addInitScript((kept) => {
    Reflect.set(window, kept, Reflect.get(window, "PushManager"));
    Reflect.deleteProperty(window, "PushManager");
  }, ENGINES_PUSH);
}

// Every page of `context` opened from now on has the engine's own
// `PushManager` again, where the fixtures took it away: for a case whose
// subject is what the client does with a manager that rejects, in Firefox.
// Never for a WebKit profile, whose manager ends the page (above).
export async function withEnginesPushManager(context: BrowserContext): Promise<void> {
  if (context.browser()?.browserType().name() === "webkit") throw new Error("WebKit's own PushManager ends the page that asks it: no test gives it back");
  await context.addInitScript((kept) => {
    const own: unknown = Reflect.get(window, kept);
    if (own !== undefined) Reflect.set(window, "PushManager", own);
  }, ENGINES_PUSH);
}

interface Opened { context: BrowserContext; close(): Promise<void> }

// Whether a page of the fixtures' contexts may register the client's service
// worker. `block` is every spec's, unless its file says otherwise: WebKit
// hands the requests of a page that a worker controls to no route of a test,
// though the worker listens for no fetch, so a test's interception would
// silently not happen there. Under `block` Playwright answers the page's
// registration itself, with a warning in the console and no worker, and the
// page runs on without one, as it does in a browser that gives it none. A
// spec whose subject is the worker asks for `allow` at the top of its file:
// `test.use({ pageWorker: "allow" })`. It is an option of the worker's
// scope, since the worker's own profile is opened with it, and Playwright
// takes such an option for a whole file and for no group of tests: the
// files that allow run in a worker of their own, after the others of their
// project, with a profile that is paired for them.
export type PageWorker = "allow" | "block";

// A persistent context of the project's browser on a new directory under the
// run's state directory, with the project's viewport and touch, headless, its
// base URL the gateway's origin, and its pages' service worker allowed or
// blocked. `close` closes it and removes the directory.
async function open(browser: BrowserType, use: { viewport?: ViewportSize | null; hasTouch?: boolean }, kind: string, pageWorker: PageWorker): Promise<Opened> {
  const env = readEnv();
  const profiles = join(env.stateDir, "e2e-browsers");
  mkdirSync(profiles, { recursive: true, mode: 0o700 });
  const directory = mkdtempSync(join(profiles, kind + "-"));
  const remove = (): void => rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  try {
    const context = await browser.launchPersistentContext(directory, {
      headless: true, baseURL: env.origin, viewport: use.viewport ?? null, hasTouch: use.hasTouch ?? false, serviceWorkers: pageWorker,
    });
    try {
      await watch(context, env.origin, pageWorker === "allow", browser.name());
      await settableVisibility(context);
      if (browser.name() === "webkit" || browser.name() === "firefox") await withoutPushManager(context);
    } catch (error) {
      await context.close();
      throw error;
    }
    return { context, close: async () => { await context.close(); remove(); } };
  } catch (error) {
    remove();
    throw error;
  }
}

// The browser's own line in the console for an answer of hera's that refuses,
// the same in both engines: for 403, which is `device_pending` to each
// question of a page that waits for the terminal, asked every 2 s, and
// `device_revoked` to a device that was revoked; and for 401, which a pairing
// code that hera does not know is answered with. And for 404, 502 and 503,
// each as a spec's own case has hera, or a route of the test's, answer.
export const FORBIDDEN_LINE = "Failed to load resource: the server responded with a status of 403 (Forbidden)";
export const UNAUTHORIZED_LINE = "Failed to load resource: the server responded with a status of 401 (Unauthorized)";
export const NOT_FOUND_LINE = "Failed to load resource: the server responded with a status of 404 (Not Found)";
export const BAD_GATEWAY_LINE = "Failed to load resource: the server responded with a status of 502 (Bad Gateway)";
export const UNAVAILABLE_LINE = "Failed to load resource: the server responded with a status of 503 (Service Unavailable)";

// Every `line` that the guard's `console` holds is taken out of it, and their
// number given back: for a test whose own doing made hera refuse, which
// names the line it expects. A line of anything else stays, and fails the test.
export function takeLines(guard: Guard, line: string): number {
  const kept = guard.console.filter((written) => written !== line);
  const taken = guard.console.length - kept.length;
  guard.console.splice(0, guard.console.length, ...kept);
  return taken;
}

// The line of `pair-code` (C11.7): its first words, then the six digits as `239 620`.
const CONFIRM = /^Confirm on hera: (\d{3} \d{3})$/;

// How long a page has to go live, whether it was loaded paired or the
// terminal has just confirmed it: the pending key asks hera every 2 s, and the
// first sync and the stream follow its commit. And how long a page's service
// worker has to become active.
export const LIVE_WAIT_MS = 30_000;
export const WORKER_WAIT_MS = 30_000;

// The six digits that the page shows while hera waits, as `239 620`: the text of `pair-code` after its first words.
export async function pairCode(page: Page): Promise<string> {
  const line = page.getByTestId("pair-code");
  await expect(line).toHaveText(CONFIRM);
  return CONFIRM.exec((await line.textContent()) ?? "")?.[1] ?? "";
}

// The device id in Health's block for this device, as the page shows it now; null while that block does not stand.
export async function shownDeviceId(page: Page): Promise<string | null> {
  const [id] = await page.getByTestId("this-device").getByTestId("device-id").allTextContents();
  return id ?? null;
}

// The devices that were paired in each context, by their ids, in the order
// they were paired: pairIn notes its own, and a test that pairs a context by
// hand, with `startPair`, notes what it paired (noteDevice).
const pairedIn = new WeakMap<BrowserContext, string[]>();

// The device `deviceId` was paired in `context`. A profile of a test's own
// revokes what was noted for it once it is closed (`fresh`, below), so that
// no test leaves an active device behind: a device that reads active raises
// an alarm on every other browser that has not acknowledged it (the design,
// 5.5), and would stand in the freshness line of a later test's page.
export function noteDevice(context: BrowserContext, deviceId: string): void {
  pairedIn.set(context, [...(pairedIn.get(context) ?? []), deviceId]);
}

// Section 11's pairing with no one at the terminal: `pair --name <name>` is
// started, and its link opened in a new page of `context`; the page's button
// is pressed, which is Replace where the profile is paired already; the six
// digits that the page shows and the six of the terminal's question must be
// the same; the question is answered yes; and the page is awaited until it
// runs as the device that the terminal printed and that device's first sync
// has gone live. A pairing that fails on its way ends its process.
//
// The line's `live` alone would not show that: where the profile was paired
// already, the pairing before goes on working, live, under the pairing's
// screen until the page's next question to hera, up to 2 s after the terminal
// has printed, takes the new device. So the page is first moved to Health,
// whose entry stands once the pairing's screen is gone, and Health's block
// for this device is read until it shows the terminal's device: the page
// sets that and the state of the new device's engine in one step, so the
// `live` awaited after it is the new pairing's. The page is left on Health.
// The device is noted for its context (noteDevice).
//
// The pairing's own refusals are no fault of the test it runs in: each line
// that this page's console wrote for a question refused while hera waited is
// taken out of the guard's `console` again, one for one. Any other error of
// the pairing's page stays there, and fails the test.
export async function pairIn(context: BrowserContext, name: string): Promise<{ page: Page; deviceId: string }> {
  const pairing = startPair(name);
  try {
    const page = await context.newPage();
    let pending = 0;
    const count = (message: ConsoleMessage): void => {
      if (message.type() === "error" && message.text() === FORBIDDEN_LINE) pending += 1;
    };
    page.on("console", count);
    // A Firefox writes no such line: the guard writes it for each refusal (`watch`), so they are counted where it does.
    const refused = (response: Response): void => {
      if (response.status() === 403) pending += 1;
    };
    const firefox = context.browser()?.browserType().name() === "firefox";
    if (firefox) page.on("response", refused);
    const link = await pairing.link();
    await paced(page);
    await page.goto(link);
    await page.getByTestId("pair-button").or(page.getByTestId("pair-replace")).click();
    const code = await pairCode(page);
    expect(await pairing.shown(), "the terminal's comparison code is the page's").toBe(code);
    const deviceId = await pairing.confirm();
    noteDevice(context, deviceId);
    await page.getByTestId("nav-health").click({ timeout: LIVE_WAIT_MS });
    await expect.poll(() => shownDeviceId(page), { message: "the page runs as the device that the terminal printed", timeout: LIVE_WAIT_MS }).toBe(deviceId);
    await expect(page.getByTestId("freshness")).toHaveAttribute("data-state", "live", { timeout: LIVE_WAIT_MS });
    page.off("console", count);
    if (firefox) page.off("response", refused);
    for (; pending > 0; pending -= 1) {
      const at = current?.console.indexOf(FORBIDDEN_LINE) ?? -1;
      if (at >= 0) current?.console.splice(at, 1);
    }
    return { page, deviceId };
  } catch (error) {
    pairing.kill();
    throw error;
  }
}

// The reports of the page's violation events that `guard` holds must be
// exactly `reports`, in their order; they arrive a moment after the page's
// code has run, so they are awaited. Everything the guard holds of violations
// is then taken out of it, and the console's lines among it are given back:
// an engine may write a line of its own for a refusal, beside the event. The
// engine's lines for those refusals leave the guard's `console` with them; an
// error of the console that is no refusal of the policy stays there.
export async function takeViolations(guard: Guard, reports: readonly string[]): Promise<string[]> {
  await expect.poll(() => guard.violations.filter((line) => REPORT.test(line)), "the reports of the page's violations").toEqual(reports);
  guard.console.splice(0, guard.console.length, ...guard.console.filter((line) => !REFUSAL.test(line)));
  return guard.violations.splice(0).filter((line) => !REPORT.test(line));
}

// In the page, given to page.evaluate: markup, as a string, assigned to an
// element that was made here and is never attached. The name of what was
// thrown, or `assigned`. It is what no source of the client may do.
export function assignMarkup(): string {
  const made = document.createElement("div");
  try {
    made.innerHTML = "<b>bold</b>";
    return "assigned";
  } catch (thrown) {
    return thrown instanceof Error ? thrown.name : String(thrown);
  }
}

// The path of the gateway's origin at which a page reaches the origin's
// database with none of the client's code: the build's list, which is JSON.
const BARE_PATH = "/build.json";
// What one request earns back of the run's gateway's limit by address, 3,000 a minute.
const ONE_REQUEST_MS = 20;

// WebKit's report of its own viewer: it shows a file that is no page as text,
// in an element that it styles by an attribute of its own making, and the
// policy that the gateway sends with every answer refuses that attribute.
const VIEWER_REPORT = "style-src-attr inline";

// Before a test's page runs the client: the alarms of new devices that
// stand on the worker's profile are acknowledged (acknowledgeNewDevices of
// support/alarms.ts), through the page itself, loaded at BARE_PATH. So
// every test begins with a freshness line that counts no device's alarm,
// whatever device the tests before it paired beside this profile. An alarm
// of any other kind is left exactly as it is: a broken or rewound chain or
// a stranger's answer that the product raised on this profile, by a fault
// or by a test, stands in the next test's page, and a spec that raises one
// raises it on a device of its own or clears it itself through the page's
// own Acknowledge, which a rewound chain's alarm has not. The page is left at
// that path. Its load is one request of the address's limit and no load of
// the client, so the clock of `paced` is moved by one request's worth and
// no further. In WebKit (`engine`) the load leaves the viewer's one report
// and the engine's one line for it in the guard, which are the fixture's
// own doing and no page's of the client: they are awaited and taken out
// again, exactly those.
async function quiet(page: Page, engine: string, guard: Guard): Promise<void> {
  const before = lastLoadAt, violations = guard.violations.length, lines = guard.console.length;
  await page.goto(BARE_PATH);
  await page.evaluate(acknowledgeNewDevices, { ...ALARM_STORE, at: new Date().toISOString() });
  if (engine === "webkit") {
    await expect.poll(() => [guard.violations.length - violations, guard.console.length - lines], "what WebKit's viewer of " + BARE_PATH + " left in the guard").toEqual([2, 1]);
    const [line] = guard.console.splice(lines, 1);
    expect(line, "the engine's own line for its viewer's style").toMatch(REFUSAL);
    expect(guard.violations.splice(violations, 2).sort(), "the viewer's report, and the engine's line for it").toEqual([line, VIEWER_REPORT].sort());
  }
  lastLoadAt = Math.max(before, Date.now() - BETWEEN_LOADS_MS + ONE_REQUEST_MS);
}

// The line a test fails by where the fixture fleet's loop is gone: it names the process that the run's file names.
function loopGone(pid: number): string {
  return "the fixture fleet's loop is gone (pid " + String(pid) + "): every later test of this run would fail for it";
}

// The watch of the fixture fleet's loop, which the automatic fixture
// `loopAlive` makes before each test of a run with a fleet: the loop's
// process is looked for by the process id that the run's file names and by
// nothing else (`ps -p <pid>`, isLoop of support/gateway.ts, which reads the
// exit status and the command line and no letter of a state), and where it
// is gone this throws the line that names it. A loop says a pass that fails
// and goes on, and ends by itself at the fifth in a row (gateway/README.md,
// step 3); a fleet without its loop asks nothing and types nothing, so that
// every test after its end would fail for it, or pass against a fleet that
// stands still. A run without a fleet has no loop, and nothing is looked for.
export function loopMustRun(): void {
  const env = readEnv();
  if (env.fleet && !isLoop(env.loopPid, env.stateDir)) throw new Error(loopGone(env.loopPid));
}

// The spec file whose cases the run last began, with its project, kept in the run's state directory: a run has
// more worker processes than one, one after another, and a worker that takes over in the middle of a file, as
// after a case that failed, is not at a file's start.
const SPEC_BEGUN = "e2e-spec-begun";
// How long hera has to list the fleet's prose sessions as they were put back, once she has read their pass: a
// tick or two, and some 10 s for a declared poll that was left standing, whose session she reads again at most
// that often (C8.12).
const BEGAN_WAIT_MS = 40_000;
// How long the whole of it may take beside that wait: a profile opened and paired, its stream loaded, and a pass
// read by hera, which is her tick's to do.
const BEGAN_FIXTURE_MS = BEGAN_WAIT_MS + 110_000;

// Whether `info`'s test is the first of its spec file that this run begins in its project; and the file is then
// the one last begun.
function firstOfItsFile(info: TestInfo): boolean {
  const kept = join(readEnv().stateDir, SPEC_BEGUN), now = info.project.name + "\n" + info.file;
  if (existsSync(kept) && readFileSync(kept, "utf8") === now) return false;
  writeFileSync(kept, now, { mode: 0o600 });
  return true;
}

// Before the first test of each spec file, in a run with a fleet: the fleet's two sessions that take prose are
// put back as a fleet just started has them (`prosePutBackOn` of support/began.ts; `prosePutBack` of
// support/fleet.ts says what the files of one run left under each other). Sessions that stand as they began are
// not touched and nothing is opened for them: a file run alone begins as it always did. Else hera's part is
// awaited on a device of the fixture's own, paired for it and revoked after it as a test's own profile is
// (`fresh`), until its Inbox lists the two as the fleet began them: a case that reads the list at once would else
// read the rows of the file before it for the seconds they still stand.
//
// A fleet that hera does not come to list so in BEGAN_WAIT_MS fails no test here: what a session's chat is after
// every file of the suite is not this fixture's to say (a discussion bound to it, a chat he put down), and a
// case that needs the list so says it itself (e2e/still.spec.ts). It is noted with the test and in the run's
// output, with what was read last, so that a red case after it is read with that in hand. That one wait is all
// that is so excused: a step of the putting back that is not done fails the test it is made before (a command of
// the fleet's that failed, a pane that drew no composer, a pass that hera did not read, a Done for now that she
// did not take; `prosePutBackOn` of support/began.ts), as the pairing and the stream's opening do. And each
// time the two were put back the run's output has a line of it, `fleet [<project>] <the sessions> put back`,
// with the file.
async function putBackAtAFilesStart(browser: BrowserType, info: TestInfo): Promise<void> {
  // Read as they are called: the files under support take their waits from this file.
  const { prosePutBackOn, proseStandsAsItBegan } = await import("./support/began");
  const { listsProseAsItBegan, openStream } = await import("./support/page");
  if (proseStandsAsItBegan()) return;
  const opened = await open(browser, info.project.use, "began", "block");
  try {
    const { page } = await pairIn(opened.context, uniqueName("began"));
    // At the stream, live, under no hold: what the device writes there, a chat put down, takes effect at hera's next tick.
    await openStream(page, 0);
    const put = await prosePutBackOn(page);
    try {
      if (put.said) await listsProseAsItBegan(page, put.began, BEGAN_WAIT_MS);
      console.log("fleet [" + info.project.name + "] " + put.changed.join(" and ") + " put back as the fleet began, before " + info.titlePath[0]);
    } catch (error) {
      const what = "the fixture fleet's prose sessions were put back as the fleet began them, and hera did not come to list them so: "
        + String(error).replace(/\s+/g, " ").slice(0, 600);
      info.annotations.push({ type: "fleet", description: what });
      console.log("fleet [" + info.project.name + "] " + what);
    }
  } finally {
    try {
      await opened.close();
    } finally {
      for (const deviceId of pairedIn.get(opened.context) ?? []) revoke(deviceId);
    }
  }
}

// Before every test of a run with a fleet, and before the test acts: a prose session's pane that shows many
// typed lines, all of one word, is started again (`oneWordPanesAnew` of support/fleet.ts; `oneWordOnly` of
// support/typed.ts says why), and the run's output has a line of it. It is done here and by no reading of a pane:
// `typedIn` is what a test reads before it acts and after, where it says that nothing was typed, and a reading
// that started the pane again would say so of a pane that was typed that word eight times over.
async function oneWordPanesBegunAnew(info: TestInfo): Promise<void> {
  const { oneWordPanesAnew } = await import("./support/fleet");
  for (const title of oneWordPanesAnew())
    console.log("fleet [" + info.project.name + "] the pane of " + title + ", whose typed lines were all of one word, started again before " + info.titlePath.slice(1).join(" > "));
}

export const test = base.extend<{ fresh: BrowserContext; guard: Guard; loopAlive: void; proseBegan: void }, { profile: Profile; pageWorker: PageWorker }>({
  // No worker over a page, unless the spec's file allows it (PageWorker, above).
  pageWorker: ["block", { option: true, scope: "worker" }],

  // The worker's own profile, paired once, before the first test that uses it. The devices that were paired in it,
  // the worker's own by its id among them, are revoked once it is closed, as a test's own profile's are (`fresh`,
  // below), whatever became of the worker and of the close: no worker leaves an active device in hera's roster.
  profile: [async ({ playwright, browserName, pageWorker }, use, worker) => {
    const opened = await open(playwright[browserName], worker.project.use, "profile", pageWorker);
    try {
      const paired = await pairIn(opened.context, uniqueName("pw"));
      await paired.page.close();
      await use({ context: opened.context, deviceId: paired.deviceId });
    } finally {
      try {
        await opened.close();
      } finally {
        for (const deviceId of pairedIn.get(opened.context) ?? []) revoke(deviceId);
      }
    }
  }, { scope: "worker" }],

  // On every test, before it begins: in a run with a fleet, the fleet's loop must be there (loopMustRun).
  loopAlive: [async ({}, use) => {
    loopMustRun();
    await use();
  }, { auto: true }],

  // On every test, before it begins, and after the guard is made, which the pairing of the fixture's own device writes to as any pairing does: in a run with a
  // fleet, at the first test of a spec file, the fleet's prose sessions are as a fleet just started has them (putBackAtAFilesStart), and at every test no pane
  // of theirs shows many typed lines of one word (oneWordPanesBegunAnew). Its time is its own, and none of the test's.
  proseBegan: [async ({ playwright, browserName, guard, loopAlive }, use, info) => {
    void guard;
    void loopAlive;
    if (readEnv().fleet) {
      if (firstOfItsFile(info)) await putBackAtAFilesStart(playwright[browserName], info);
      await oneWordPanesBegunAnew(info);
    }
    await use();
  }, { auto: true, timeout: BEGAN_FIXTURE_MS }],

  // On every test. Whatever is left in one of the four lists fails the test,
  // unless the test emptied the list itself after asserting on it.
  guard: [async ({}, use) => {
    const guard: Guard = { violations: [], foreign: [], errors: [], console: [] };
    current = guard;
    refused = [];
    cut = [];
    try {
      await use(guard);
    } finally {
      current = null;
    }
    expect(guard, "the page broke its policy, asked another origin, threw, or wrote an error to the console" + refusedLines())
      .toEqual({ violations: [], foreign: [], errors: [], console: [] });
  }, { auto: true }],

  // A new page of the worker's profile, on which no alarm of a new device stands (quiet). The guard is named so that it is torn down after the page.
  page: async ({ profile, guard, browserName }, use) => {
    const page = await profile.context.newPage();
    try {
      await quiet(page, browserName, guard);
      await use(page);
    } finally {
      await page.close();
    }
  },

  // A profile of the test's own, unpaired, closed and removed after the test. The devices that were paired in it are
  // revoked once it is closed, so that none of its pages hears of it, and whatever became of the test and of the close.
  fresh: async ({ playwright, browserName, guard, pageWorker }, use, info) => {
    const opened = await open(playwright[browserName], info.project.use, "fresh", pageWorker);
    try {
      await use(opened.context);
    } finally {
      try {
        await opened.close();
      } finally {
        for (const deviceId of pairedIn.get(opened.context) ?? []) revoke(deviceId);
      }
    }
  },
});

export { expect };

// Whether the test runs in one of the two projects with a phone's window and touch.
export function isPhone(info: TestInfo): boolean {
  return info.project.name.endsWith("-phone");
}

// What was measured, noted with the test and in the run's own output.
export function measured(what: string): void {
  test.info().annotations.push({ type: "measured", description: what });
  console.log("measured [" + test.info().project.name + "] " + what);
}
