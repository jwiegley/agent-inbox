// The app's test fixture: a browser's one storage, with the scripted hera at
// the development gateway's loopback origin, the tests' clock, the browser's
// locks and its channel (`setUp`); an app over them, the page as a browser
// opens it (`makeApp`); and the browser as a pairing hera took left it
// (`pairedAs`). The tests of the app use it (test/core/app/inboxApp.test.ts),
// and those of what stands on an app.
import { IDBFactory } from "fake-indexeddb";
import { InboxApp } from "../../src/core/app/inboxApp";
import type { AppEnv } from "../../src/core/app/inboxApp";
import { KeyStore } from "../../src/core/crypto/key";
import type { NewKey } from "../../src/core/crypto/key";
import { Cache } from "../../src/core/store/cache";
import { commitPairing, openDb } from "../../src/core/store/db";
import { TestClock } from "./clock";
import { T0 } from "./keys";
import { TestChannel, TestLocks } from "./locks";
import { ORIGIN, ScriptedFetch, StreamScript } from "./scriptedFetch";
import type { SentRequest } from "./scriptedFetch";

export const BUNDLE = "a".repeat(64);
// The flow of a page that is gone, which a record planted here names as the one that made it.
export const GONE = "a-page-that-is-gone";
const DAY_MS = 86_400_000;

// hera's answer to `GET /v1/items?state=open` while nothing is open and its log holds no event.
export const NO_OPEN_ITEMS = { status: 200, json: { items: [], head: 0 } } as const;

// What every app of a test stands on.
export interface AppBench {
  f: ScriptedFetch;
  clock: TestClock;
  // The browser's storage: every connection to it is one tab's or window's.
  factory: IDBFactory;
  db: IDBDatabase;
  // The browser's Web Locks: every app a test makes is a tab or a window of it.
  locks: TestLocks;
  // The channel between those tabs and windows.
  channel: TestChannel;
  keys: KeyStore;
  cache: Cache;
  // The body of each stream that `GET /v1/stream` answered with, in order: each opening gets a body of its own.
  streams: StreamScript[];
  // The device that opened each of them, in the same order.
  streamOf: string[];
  // The ids onDigestMismatch was given, in order.
  mismatches: string[];
  // The kind of each fault onFault was told, in order.
  faults: string[];
}

// The key id a request was signed under, as its `Signature-Input` names it; null for a request that names none.
export function keyId(sent: SentRequest): string | null {
  return /keyid="([^"]+)"/.exec(sent.headers["signature-input"] ?? "")?.[1] ?? null;
}

// A bench of its own for a test, or for a second part of one: nothing of the last is kept.
export async function setUp(): Promise<AppBench> {
  const f = new ScriptedFetch();
  const factory = new IDBFactory();
  const db = await openDb(factory);
  const streams: StreamScript[] = [], streamOf: string[] = [];
  // hera takes every presence report (CC-16): a page that leaves the front says so.
  f.on("POST", "/v1/presence", { status: 204 });
  // hera's open items, which an engine on a fresh cache reads before its
  // first sync (net/sync.ts: no replay of the past): none, at a head of 0, so
  // that the sync which follows is asked from 0 and brings whatever page a
  // test scripts for it. A test that is about the open items scripts its own.
  f.on("GET", "/v1/items", NO_OPEN_ITEMS);
  f.on("GET", "/v1/stream", (sent) => {
    const body = new StreamScript();
    streams.push(body);
    streamOf.push((keyId(sent) ?? "").replace(/\.sig$/, ""));
    return { status: 200, stream: body };
  });
  return { f, clock: new TestClock(), factory, db, locks: new TestLocks(), channel: new TestChannel(), keys: new KeyStore(db), cache: new Cache(db),
    streams, streamOf, mismatches: [], faults: [] };
}

// An app over the bench `b`, with `over` in place of its parts: the page as a browser opens it.
export function makeApp(b: AppBench, over: Partial<AppEnv> = {}): InboxApp {
  return new InboxApp({
    db: b.db, fetch: b.f.fetch, origin: ORIGIN, bundle: BUNDLE, timeZone: "America/Los_Angeles",
    now: b.clock.now, sleep: b.clock.sleep, setTimeout: b.clock.setTimeout, clearTimeout: b.clock.clearTimeout,
    storage: null,
    locks: b.locks.port(),
    channel: b.channel.port(),
    onDigestMismatch: (itemId) => { b.mismatches.push(itemId); },
    onFault: (kind) => { b.faults.push(kind); },
    // A page with no service worker, no push and no app badge, whose reload does nothing, and that shows the stream's root.
    worker: null,
    pushPort: null,
    badge: null,
    reload: () => {},
    screen: () => ({ route: "stream", overRoot: false, sheetOpen: false }),
    ...over,
  });
}

// The browser of the bench `b` as a pairing hera took left it: `key` is the
// active key of `deviceId`. The commit empties every other store, so a test
// plants its cache after this.
export async function pairedAs(b: AppBench, deviceId: string, key: NewKey): Promise<void> {
  await b.keys.stage(key, GONE);
  await b.keys.accepted({ point: key.point, flow: GONE }, deviceId, T0 - DAY_MS, "239620");
  const made = await commitPairing(b.db, deviceId);
  if (made !== "promoted") throw new Error("the pairing was not committed: " + made);
}
