// The page's service worker as a test reads it: whether a worker controls
// the page, which script is active and whether another waits; the caches of
// the origin and what each holds; the calls to hera that a worker answered,
// of which there must be none; and the whole context taken off the network.
// Only a spec whose file allows the worker has one to read
// (`test.use({ pageWorker: "allow" })`, fixtures.ts).
import type { BrowserContext, Page, Response } from "@playwright/test";
import { expect, paced, takeLines, WORKER_WAIT_MS } from "../fixtures";
import type { Guard } from "../fixtures";
import { dump, member, takeCutLines } from "./page";

export interface WorkerState {
  controlled: boolean;    // whether a worker controls the page
  active: string | null;  // the script of the registration's active worker, null where there is none
  waiting: boolean;       // whether a worker of the registration is installed and waits to take over
}

// In the page: the state of its registration, and whether the page is controlled.
async function stateNow(): Promise<WorkerState> {
  if (!("serviceWorker" in navigator)) return { controlled: false, active: null, waiting: false };
  const registration = await navigator.serviceWorker.getRegistration();
  return {
    controlled: navigator.serviceWorker.controller !== null,
    active: registration?.active?.scriptURL ?? null,
    waiting: (registration?.waiting ?? null) !== null,
  };
}

// The page's worker as it stands now.
export function workerState(page: Page): Promise<WorkerState> {
  return page.evaluate(stateNow);
}

// In the page, given to page.evaluate: whether its registration has an active worker within `within` ms.
export async function readyWithin(within: number): Promise<boolean> {
  if (!("serviceWorker" in navigator)) return false;
  return Promise.race([
    navigator.serviceWorker.ready.then(() => true),
    new Promise<boolean>((lapsed) => { setTimeout(() => { lapsed(false); }, within); }),
  ]);
}

// In the page: whether a worker controls it.
function controlledNow(): boolean {
  return "serviceWorker" in navigator && navigator.serviceWorker.controller !== null;
}

// The page is controlled by its worker: its registration's worker is awaited
// until it is active, and a page that was loaded before there was one, which
// no worker then controls (the worker claims no page), is loaded once more.
// The page is where it was, loaded anew or not: what the caller awaits of it
// after, its line among it, is the caller's.
export async function untilControlled(page: Page): Promise<void> {
  expect(await page.evaluate(readyWithin, WORKER_WAIT_MS), "the page's worker became active").toBe(true);
  if (!(await page.evaluate(controlledNow))) {
    await paced(page);
    await page.reload();
  }
  await expect.poll(() => page.evaluate(controlledNow), { message: "a worker controls the page", timeout: WORKER_WAIT_MS }).toBe(true);
}

// Each cache of the origin with the paths of its keys, the caches by name
// and the paths sorted. They are read from the page's dump (support/page.ts),
// which holds the one reading of the cache storage: so the page must keep
// the database `inbox`, as a paired page does.
export async function cacheContents(page: Page): Promise<{ name: string; paths: string[] }[]> {
  const kept: unknown = member(JSON.parse(await dump(page)), "caches");
  if (!Array.isArray(kept)) throw new Error("the dump names no caches");
  const found = kept.map((cache: unknown) => {
    const name: unknown = member(cache, "name"), keys: unknown = member(cache, "keys");
    if (typeof name !== "string" || !Array.isArray(keys)) throw new Error("the dump holds a cache that is none");
    return { name, paths: keys.map((url: unknown) => new URL(String(url)).pathname).sort() };
  });
  return found.sort((one, other) => (one.name < other.name ? -1 : one.name > other.name ? 1 : 0));
}

// From now on, the URL of every answer to the page whose path begins `/v1/`
// and that a service worker gave: `stop()` ends the watch and gives them, of
// which there must be none (the design, 9.2: the worker never answers a call).
export function apiFromWorker(page: Page): { stop(): string[] } {
  const seen: string[] = [];
  const note = (response: Response): void => {
    const url = response.url();
    if (URL.canParse(url) && new URL(url).pathname.startsWith("/v1/") && response.fromServiceWorker()) seen.push(url);
  };
  page.on("response", note);
  return {
    stop: () => {
      page.off("response", note);
      return seen;
    },
  };
}

// The whole context off the network, or on it again: its navigations and its
// worker's requests too, where `goOffline` (support/page.ts) cuts the calls
// to hera alone, by a route, which WebKit hands no request of a controlled
// page to.
export async function wholeOffline(context: BrowserContext, off: boolean): Promise<void> {
  await context.setOffline(off);
}

// WebKit's own line in the console for a request that found the context
// offline (measured with Playwright 1.64.1's build); Chromium's are the lines
// of a cut (support/page.ts, takeCutLines).
const WEBKIT_OFFLINE_LINE = "Failed to load resource: WebKit encountered an internal error";

// Every line that the guard's `console` holds for a request made while the
// whole context was offline is taken out of it, and their number given
// back: a test calls it at its end, since a line arrives a moment after its
// request. A line of anything else stays, and fails the test.
export function takeOfflineLines(guard: Guard): number {
  return takeCutLines(guard) + takeLines(guard, WEBKIT_OFFLINE_LINE);
}

// The same taking, held to what each engine writes, for a test whose page did ask while the context was offline:
// Chromium and WebKit each write a line for such a request, so at least one is taken there. Firefox writes none
// that a test can hear: it tells a request that found no network to its own Network panel and never to the page's
// console, and Playwright's `console` event carries the console's messages alone (measured 2026-12-18 with
// Playwright 1.64.1's Firefox, in e2e/offline.spec.ts, the file four times over: in each run of its two cases
// that ask hera offline the page's calls were sent and failed, its line read `Offline`, and the guard held no
// line at the test's end, where both had failed until then for the one they took). The guard writes Firefox's line
// for an answer that is an error (fixtures.ts, `watch`), and none for a request that had no answer: so in Firefox
// none is taken, and a line that it did write for such a request would fail the test here.
export function takeTheOffline(guard: Guard, engine: string): void {
  const taken = takeOfflineLines(guard);
  if (engine === "firefox") expect(taken, "Firefox writes no line for a request that found no network").toBe(0);
  else expect(taken, "the engine's lines for the requests that found no network").toBeGreaterThan(0);
}
