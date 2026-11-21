// The app's wiring (the design, 5.2 to 5.4, 7.3, 7.4 and 7.6 item 5): the page
// opens on its cache and syncs while it is visible, a browser without a key
// is unpaired and sends nothing, a pairing hera takes ends with the stream
// open, a pairing that replaces another stops everything of the old one
// before the stores are wiped, a revocation leaves nothing of its device
// behind, and a window follows the key the browser's other windows left in
// the database.
//
// Each test has an app over a database of its own, the scripted fetch at the
// development gateway's loopback origin, and the tests' clock. No test
// reaches a network or waits for real time. The key a tap makes is the
// contracts' test key of scalar 1, WebCrypto's generateKey being stood in
// for, so that its fingerprint and its comparison code are known: 734394 for
// CODE under that key and that origin (pairing.test.ts).
//
// InboxAppTests.swift, InboxAppContractTests.swift and
// PairingFlowContractTests.swift are the Swift files these tests translate
// from, with the two cases of FleetAppContractTests.swift that need the app
// itself; the port ledger says which Swift test each web test holds. A test
// under a Swift test's name is that test on this app. What the session of a
// pairing does is session.test.ts's, and what it does with its fleet
// sessionFleet.test.ts's; here, that the app makes it, feeds it and closes
// it.
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InboxApp } from "../../../src/core/app/inboxApp";
import type { AppEnv } from "../../../src/core/app/inboxApp";
import { POLL_MS } from "../../../src/core/app/pairingFlow";
import { KeyStore, generateKey } from "../../../src/core/crypto/key";
import type { NewKey } from "../../../src/core/crypto/key";
import { contentDigest, signatureBase, verify } from "../../../src/core/crypto/sign";
import { ItemCopies } from "../../../src/core/item/copies";
import { Cache } from "../../../src/core/store/cache";
import { STORES, commitPairing, committed, openDb, requested } from "../../../src/core/store/db";
import { connectionSegment } from "../../../src/core/stream/freshness";
import { DecodeError } from "../../../src/core/wire/decode";
import { decodeDevice } from "../../../src/core/wire/device";
import { decodeHealth } from "../../../src/core/wire/health";
import { fromBase64Url } from "../../../src/core/wire/hex";
import { decodeItem } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { TestClock, settle } from "../../support/clock";
import { IDS, fleetBody } from "../../support/fleetSamples";
import { GENERATOR_B64URL, GENERATOR_FINGERPRINT, T0, scalarOneKey } from "../../support/keys";
import { TestChannel, TestLocks, closableTab } from "../../support/locks";
import { fixture } from "../../support/node";
import { itemEvent, refusal, sseOf, syncPage } from "../../support/pages";
import { ScriptedFetch, StreamScript } from "../../support/scriptedFetch";
import type { Answer, SentRequest } from "../../support/scriptedFetch";

const ORIGIN = "http://127.0.0.1:7444";
const BUNDLE = "a".repeat(64);
// The one-time code of vector P1.
const CODE = "day6-mTEWr8OgGabwfPAjg";
// The device id hera gives a pairing here, and the one of a pairing made before it.
const DEVICE = "7c1e2b9a40d3";
const EARLIER = "aaaaaaaaaaaa";
const GENERATOR = fromBase64Url(GENERATOR_B64URL)!;
// The flow of a page that is gone, which a record planted here names as the one that made it.
const GONE = "a-page-that-is-gone";
// The ids of the samples c17-poll and prose-yesno.
const POLL = "qna:2b3b5c56de32";
const YESNO = "qna:4a5b6c7d8e9f";

const ACCEPTED = { device_id: "7c1e2b9a40d3", state: "pending", awaiting: ["terminal"], comparison_code: "734394", gateway: "hera", env: "dev" };
const PENDING: Answer = { status: 403, json: refusal("device_pending", "Confirm the code on hera.") };
const REVOKED: Answer = { status: 403, json: refusal("device_revoked", "This device was revoked.") };
const WAITING = { name: "confirm", code: "734 394", line: "Confirm the code on hera." };

// The counts of every page syncPage makes, and the ones a cache is planted with here.
const COUNTS = { unread: 2, blocking: 1, rest: 1, badge: 1, check: 0, unreachable: {} };
const KEPT = { unread: 7, blocking: 3, rest: 4, badge: 3, check: 0, unreachable: {} };
// What the cells read while no pairing is in force.
const NO_STATE = { name: "unpaired" };
const NO_CONNECTION = { lastHeardMs: null, lastSyncedMs: null, refusalLine: null, clockOff: false, fault: null };
// The first sync of an engine whose cache is empty, and the poll of a pairing that waits.
const FIRST_SYNC = "/v1/sync?after=0&limit=500&audit_after=0&build=" + BUNDLE;
const POLL_SYNC = "/v1/sync?after=0&limit=1&audit_after=0&build=" + BUNDLE;
const DAY_MS = 86_400_000;

let f: ScriptedFetch;
let clock: TestClock;
// The browser's storage: every connection to it is one tab's or window's.
let factory: IDBFactory;
let db: IDBDatabase;
// The browser's Web Locks: every app a test makes is a tab or a window of it.
let locks: TestLocks;
// The channel between those tabs and windows.
let channel: TestChannel;
let keys: KeyStore;
let cache: Cache;
// The body of each stream that `GET /v1/stream` answered with, in order: each opening gets a body of its own.
let streams: StreamScript[];
// The device that opened each of them, in the same order.
let streamOf: string[];
// The streams hera closed, by closeStream.
let closed: Set<StreamScript>;
// The ids onDigestMismatch was given, in order.
let mismatches: string[];
// The kind of each fault onFault was told, in order.
let faults: string[];
// Every app a test made, to be hidden when the test ends.
let apps: InboxApp[];

// A bench of its own for a test, or for a second part of one: nothing of the last is kept.
async function setUp(): Promise<void> {
  f = new ScriptedFetch();
  clock = new TestClock();
  factory = new IDBFactory();
  db = await openDb(factory);
  locks = new TestLocks();
  channel = new TestChannel();
  keys = new KeyStore(db);
  cache = new Cache(db);
  streams = [];
  streamOf = [];
  closed = new Set();
  // hera takes every presence report (CC-16): a page that leaves the front says so.
  f.on("POST", "/v1/presence", { status: 204 });
  f.on("GET", "/v1/stream", (sent) => {
    const body = new StreamScript();
    streams.push(body);
    streamOf.push((keyId(sent) ?? "").replace(/\.sig$/, ""));
    return { status: 200, stream: body };
  });
  mismatches = [];
  faults = [];
}

// An app over the bench, with `over` in place of its parts: the page as a browser opens it.
function makeApp(over: Partial<AppEnv> = {}): InboxApp {
  const app = new InboxApp({
    db, fetch: f.fetch, origin: ORIGIN, bundle: BUNDLE, timeZone: "America/Los_Angeles",
    now: clock.now, sleep: clock.sleep, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout,
    storage: null,
    locks: locks.port(),
    channel: channel.port(),
    onDigestMismatch: (itemId) => { mismatches.push(itemId); },
    onFault: (kind) => { faults.push(kind); },
    ...over,
  });
  apps.push(app);
  return app;
}

beforeEach(async () => {
  apps = [];
  await setUp();
});
afterEach(() => {
  for (const app of apps) app.setVisible(false);
  vi.restoreAllMocks();
});

// The contracts' test key, as a pairing makes one.
async function testKey(): Promise<NewKey> {
  return { privateKey: await scalarOneKey(), point: GENERATOR_B64URL };
}

// From here on a tap makes the contracts' test key: WebCrypto's generateKey
// answers with it, and afterEach puts the real one back.
function tapsMakeTheTestKey(): void {
  const made = async (): Promise<CryptoKeyPair> => ({
    privateKey: await scalarOneKey(),
    publicKey: await crypto.subtle.importKey("raw", GENERATOR, { name: "ECDSA", namedCurve: "P-256" }, true, ["verify"]),
  });
  vi.spyOn(crypto.subtle, "generateKey").mockImplementation(made as unknown as typeof crypto.subtle.generateKey);
}

// The browser as a pairing hera took left it: `key` is the active key of
// `deviceId`. The commit empties every other store, so a test plants its
// cache after this.
async function pairedAs(deviceId: string, key: NewKey): Promise<void> {
  await keys.stage(key, GONE);
  await keys.accepted({ point: key.point, flow: GONE }, deviceId, T0 - DAY_MS, "239620");
  expect(await commitPairing(db, deviceId)).toBe("promoted");
}

// The cache as a sync that reached head at `syncedAt` left it: the sample c17-poll, the cursor 1001 and KEPT.
async function plantCache(syncedAt: number): Promise<void> {
  await cache.applyPage({ items: [decodeItem(parseJson(fixture("c17-poll")))], next: 1001, counts: KEPT, health: null, roster: [], syncedAt }, await cache.stand());
}

async function plant(store: string, key: string, value: unknown): Promise<void> {
  const tx = db.transaction(store, "readwrite");
  tx.objectStore(store).put(value, key);
  await committed(tx);
}

// How many records each of the nine stores holds, in STORES' order.
function recordCounts(): Promise<number[]> {
  return Promise.all(STORES.map((store) => requested(db.transaction(store).objectStore(store).count())));
}

// A page of C2.4 as hera's answer.
function page(p: Parameters<typeof syncPage>[0]): Answer {
  return { status: 200, json: syncPage(p) };
}

// The page every sync is answered with unless a test says otherwise: the sample c17-poll, and the head at its seq.
const ONE_ITEM = (): Answer => page({ events: [itemEvent(1001, "c17-poll")], next: 1001, head: 1001 });

// A promise a test settles when it chooses.
function gate<T>(): { promise: Promise<T>; open: (value: T) => void } {
  let open: (value: T) => void = () => {};
  const promise = new Promise<T>((resolve) => { open = resolve; });
  return { promise, open };
}

function keyId(sent: SentRequest): string | null {
  return /keyid="([^"]+)"/.exec(sent.headers["signature-input"] ?? "")?.[1] ?? null;
}

// hera's answer to `GET /v1/sync` by the device that signed it, each device its own.
function syncBy(answers: { [device: string]: Answer | Promise<Answer> }): (sent: SentRequest) => Answer | Promise<Answer> {
  return (sent) => {
    const answer = answers[(keyId(sent) ?? "").replace(/\.sig$/, "")];
    if (answer === undefined) throw new Error("no answer was scripted for " + String(keyId(sent)));
    return answer;
  };
}

// Whether what was sent verifies under the generator over C4.2's base, rebuilt from the request as it went.
async function verifies(sent: SentRequest): Promise<boolean> {
  const digest = sent.headers["content-digest"], input = sent.headers["signature-input"], signature = sent.headers["signature"];
  if (digest === undefined || input === undefined || signature === undefined || !input.startsWith("inbox=")) return false;
  if (digest !== await contentDigest(new Uint8Array(sent.body))) return false;
  return verify(signatureBase(sent.method, sent.path, sent.query, digest, input.slice("inbox=".length)), signature, GENERATOR);
}

// Every request so far, as its path and query.
function asked(): string[] {
  return f.requests.map((sent) => sent.path + "?" + sent.query);
}

// The requests `deviceId` signed.
function signedBy(deviceId: string): SentRequest[] {
  return f.requests.filter((sent) => keyId(sent) === deviceId + ".sig");
}

// The database, but that `hears` is told of every transaction as it is opened,
// with the stores it is over, and refuses it by throwing.
function watched(real: IDBDatabase, hears: (stores: string[]) => void): IDBDatabase {
  return new Proxy(real, {
    get(target, name) {
      if (name === "transaction") {
        return (stores: string | string[], mode?: IDBTransactionMode): IDBTransaction => {
          hears(Array.isArray(stores) ? stores : [stores]);
          return target.transaction(stores, mode);
        };
      }
      const value: unknown = Reflect.get(target, name, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

// Whether a transaction is over all nine stores, as a wipe's and a pairing's commit are and no other.
function overAll(stores: string[]): boolean {
  return stores.length === STORES.length;
}

// The streams `deviceId` opened that are still open: the page has not given them up, and hera has not closed them.
function openStreams(deviceId: string): StreamScript[] {
  return streams.filter((body, i) => streamOf[i] === deviceId && !body.cancelled && !closed.has(body));
}

// hera closes a stream, as at a revocation, or as any stream may end.
function closeStream(body: StreamScript): void {
  closed.add(body);
  body.end();
}

// A second window of the browser: an app over a connection of its own to the same database.
async function secondWindow(): Promise<InboxApp> {
  return makeApp({ db: await openDb(factory) });
}

// Brings `app` to the wait of a pairing: the link's code, the tap, hera's 202. The polls are answered by the rule in force.
async function toConfirm(app: InboxApp): Promise<void> {
  tapsMakeTheTestKey();
  f.on("POST", "/v1/pair", { status: 202, json: ACCEPTED });
  await app.offerCode(CODE);
  void app.pairing.pair();
  await settle();
  expect(app.pairing.step.get()).toMatchObject({ name: "confirm", code: "734 394" });
}

// An app paired as EARLIER under a key of its own, visible, its stream open
// and the sample c17-poll in its cache. Every sync EARLIER signs is answered
// with that page, and every poll of the pairing that follows `device_pending`.
async function liveAsEarlier(over: Partial<AppEnv> = {}): Promise<InboxApp> {
  await pairedAs(EARLIER, await generateKey());
  f.on("GET", "/v1/sync", syncBy({ [EARLIER]: ONE_ITEM(), [DEVICE]: PENDING }));
  const app = makeApp(over);
  await app.start(true);
  await settle();
  expect([app.phase.get(), app.syncState.get(), app.device.get()?.deviceId]).toEqual(["paired", { name: "live" }, EARLIER]);
  return app;
}

describe("the start (7.3, 7.4)", () => {
  // InboxAppTests.unpairedGoesToPairing, and the line of InboxAppContractTests.linksWaitForAPairing that sends nothing.
  it("aBrowserWithoutAKeyIsUnpairedAndSendsNothing", async () => {
    const app = makeApp();
    expect(app.phase.get()).toBe("starting");
    await app.start(true);
    expect(app.phase.get()).toBe("unpaired");
    expect([app.device.get(), app.counts.get(), app.health.get(), app.roster.get(), app.persistent.get(), app.unreadable.get()]).toEqual([null, null, null, null, null, 0]);
    expect([app.syncState.get(), app.connection.get(), app.pairing.step.get()]).toEqual([NO_STATE, NO_CONNECTION, { name: "idle" }]);
    // InboxAppContractTests.linksWaitForAPairing: without a pairing there is no session, so no link is resolved and no flow answers.
    expect(app.session.get()).toBeNull();
    // Neither the front and back nor the network's return finds anything to ask with.
    app.setVisible(false);
    app.setVisible(true);
    app.online();
    await clock.advance(60_000);
    expect([f.requests, clock.pending, app.syncState.get()]).toEqual([[], 0, NO_STATE]);
  });

  // The first line of InboxAppTests.foregroundSyncsAndLinksFindTheirItems, and InboxAppContractTests.thisDeviceSummarisesItsKeys.
  it("aPairedBrowserOpensOnItsCacheThenSyncs", async () => {
    await pairedAs(DEVICE, await testKey());
    await plantCache(T0 - 60_000);
    const held = gate<Answer>();
    f.on("GET", "/v1/sync", () => held.promise);
    const app = makeApp();
    await app.start(true);
    await settle();
    // Before hera has answered anything: the cache, and a sync on its way.
    expect([app.phase.get(), app.counts.get()!.unread, app.syncState.get()]).toEqual(["paired", 7, { name: "syncing" }]);
    expect([app.counts.get(), app.health.get(), app.roster.get()]).toEqual([KEPT, null, []]);
    expect(app.connection.get()).toEqual({ lastHeardMs: null, lastSyncedMs: T0 - 60_000, refusalLine: null, clockOff: false, fault: null });
    expect(app.device.get()).toEqual({ deviceId: DEVICE, fingerprint: GENERATOR_FINGERPRINT, bundle: BUNDLE });
    expect(asked()).toEqual(["/v1/sync?after=1001&limit=500&audit_after=0&build=" + BUNDLE]);
    held.open(page({ events: [itemEvent(1002, "prose-yesno")], next: 1002, head: 1002 }));
    await settle();
    expect([app.syncState.get(), app.counts.get(), app.connection.get().lastSyncedMs]).toEqual([{ name: "live" }, COUNTS, T0]);
    expect(asked().slice(1)).toEqual(["/v1/stream?after=1002"]);
    for (const sent of f.requests) expect([keyId(sent), await verifies(sent)]).toEqual([DEVICE + ".sig", true]);
    expect((await cache.read()).items.map((kept) => kept.id).sort()).toEqual([POLL, YESNO]);
  });

  // InboxAppContractTests.theLiveLoopStopsWhenTheAppLeavesTheFront and aForegroundOvertakenByTheBackgroundSyncsNothing are its last two parts.
  it("aHiddenPageOpensWithoutAStream", async () => {
    await pairedAs(DEVICE, await testKey());
    f.on("GET", "/v1/sync", ONE_ITEM());
    const app = makeApp();
    await app.start(false);
    await settle();
    expect([app.phase.get(), app.syncState.get(), f.requests, clock.pending]).toEqual(["paired", { name: "hidden" }, [], 0]);
    app.setVisible(true);
    await settle();
    expect([asked(), app.syncState.get()]).toEqual([[FIRST_SYNC, "/v1/stream?after=1001"], { name: "live" }]);
    // Back out of the front: the stream is given up, and a frame hera sends after it moves nothing.
    app.setVisible(false);
    expect([streams[0]!.cancelled, app.syncState.get()]).toEqual([true, { name: "hidden" }]);
    streams[0]!.push(sseOf(itemEvent(1002, "prose-yesno")));
    await settle();
    // hera is told that the page left the front (CC-16), and nothing else is asked.
    expect([await cache.cursor(), asked().slice(2)]).toEqual([1001, ["/v1/presence?"]]);
    // A page shown and hidden again before anything went asks nothing of the sync, and says again that it left.
    app.setVisible(true);
    app.setVisible(false);
    await settle();
    expect([asked().slice(2), app.syncState.get(), clock.pending]).toEqual([["/v1/presence?", "/v1/presence?"], { name: "hidden" }, 0]);
    expect(f.requests.slice(2).map((sent) => new TextDecoder().decode(sent.body))).toEqual(Array(2).fill('{"foreground":false,"touched_at":null}'));
  });

  // InboxAppContractTests.eachForegroundPrunesTheStore, at each open of the page as 7.3 has it.
  it("aStaleCacheIsEmptiedBeforeAnythingIsShown", async () => {
    await pairedAs(DEVICE, await testKey());
    await plantCache(T0 - 8 * DAY_MS);
    expect((await cache.read()).counts).toEqual(KEPT);
    f.on("GET", "/v1/sync", { hang: true });
    const app = makeApp();
    await app.start(true);
    await settle();
    expect([app.phase.get(), app.counts.get(), app.roster.get(), app.connection.get().lastSyncedMs]).toEqual(["paired", null, null, null]);
    expect(asked()).toEqual([FIRST_SYNC]);
    expect(await cache.read()).toEqual({ cursor: 0, items: [], counts: null, health: null, roster: null, syncedAt: null });
  });

  it("aWaitInterruptedByAReloadResumesAtTheStart", async () => {
    // A pending key posted 30 s ago with its code, and no pairing in force; then the same beside one.
    for (const inForce of [false, true]) {
      await setUp();
      if (inForce) await pairedAs(EARLIER, await generateKey());
      await keys.stage(await testKey(), GONE);
      await keys.accepted({ point: GENERATOR_B64URL, flow: GONE }, DEVICE, T0 - 30_000, "734394");
      f.on("GET", "/v1/sync", syncBy({ [EARLIER]: ONE_ITEM(), [DEVICE]: PENDING }));
      const app = makeApp();
      await app.start(true);
      await settle();
      expect([app.phase.get(), app.pairing.step.get()], String(inForce)).toEqual([inForce ? "paired" : "unpaired", WAITING]);
      // Polling: at once, and every 2 s after an answer, signed by the pending key under hera's id for it.
      expect(signedBy(DEVICE).map((sent) => sent.path + "?" + sent.query), String(inForce)).toEqual([POLL_SYNC]);
      await clock.advance(POLL_MS);
      expect(signedBy(DEVICE).length, String(inForce)).toBe(2);
      for (const sent of signedBy(DEVICE)) expect(await verifies(sent), String(inForce)).toBe(true);
      expect([(await keys.pending())?.deviceId, (await keys.active())?.deviceId ?? null], String(inForce)).toEqual([DEVICE, inForce ? EARLIER : null]);
    }
  });

  // K5 of the closing wave: the tab was discarded while John was at hera, and is opened again after the 600 s.
  it("aTabReopenedAfterTheLapseIsPairedWhereHeraTookTheDevice", async () => {
    await keys.stage(await testKey(), GONE);
    await keys.accepted({ point: GENERATOR_B64URL, flow: GONE }, DEVICE, T0 - 660_000, "734394");
    f.on("GET", "/v1/sync", ONE_ITEM());
    const app = makeApp();
    const steps: string[] = [];
    app.pairing.step.subscribe((step) => { steps.push(step.name); });
    await app.start(true);
    await settle();
    // hera was asked once, as the pending device, and had taken it: the key is committed and the stream opens.
    expect([steps, app.phase.get(), app.device.get()?.deviceId, app.syncState.get()]).toEqual([["paired"], "paired", DEVICE, { name: "live" }]);
    expect(asked()).toEqual([POLL_SYNC, FIRST_SYNC, "/v1/stream?after=1001"]);
    expect([(await keys.active())?.deviceId, await keys.pending()]).toEqual([DEVICE, null]);

    // Where hera still holds the device pending, the key is dropped with the lapse's line, after that one question.
    await setUp();
    await keys.stage(await testKey(), GONE);
    await keys.accepted({ point: GENERATOR_B64URL, flow: GONE }, DEVICE, T0 - 660_000, "734394");
    f.on("GET", "/v1/sync", PENDING);
    const lapsed = makeApp();
    await lapsed.start(true);
    await settle();
    expect([lapsed.phase.get(), lapsed.pairing.step.get(), asked(), await keys.pending()]).toEqual(["unpaired", { name: "failed", line: "Pairing lapsed: run agent-inbox pair again." }, [POLL_SYNC], null]);
  });

  // KR4 of the residual round: the tab is opened again after the 600 s and its first request finds no
  // network. That is no answer of hera's: the key is kept, and hera is asked on while the page is shown.
  it("aTabReopenedAfterTheLapseWithNoNetworkKeepsItsKeyAndAsksWhileItIsShown", async () => {
    await keys.stage(await testKey(), GONE);
    await keys.accepted({ point: GENERATOR_B64URL, flow: GONE }, DEVICE, T0 - 660_000, "734394");
    f.on("GET", "/v1/sync", { fail: true });
    const app = makeApp();
    const steps: string[] = [];
    app.pairing.step.subscribe((step) => { steps.push(step.name); });
    await app.start(true);
    await clock.advance(POLL_MS);
    expect([app.phase.get(), steps, asked(), (await keys.pending())?.deviceId]).toEqual(["unpaired", [], [POLL_SYNC, POLL_SYNC], DEVICE]);
    expect(locks.held("pairing")).toEqual({ exclusive: 1, shared: 0 });
    // Hidden, the page asks no more, however long, and holds the browser's one pairing no more (L1): the key is kept.
    app.setVisible(false);
    await clock.advance(30 * POLL_MS);
    expect([asked().length, clock.pending, (await keys.pending())?.deviceId, locks.held("pairing")]).toEqual([2, 0, DEVICE, { exclusive: 0, shared: 0 }]);
    // Shown again with hera in reach, it asks at once: hera had taken the device, and the page is paired.
    f.on("GET", "/v1/sync", ONE_ITEM());
    app.setVisible(true);
    await settle();
    expect([steps, app.phase.get(), app.device.get()?.deviceId, app.syncState.get()]).toEqual([["paired"], "paired", DEVICE, { name: "live" }]);
    expect([asked().slice(2), (await keys.active())?.deviceId, await keys.pending()]).toEqual([[POLL_SYNC, FIRST_SYNC, "/v1/stream?after=1001"], DEVICE, null]);
  });

  // What stands where InboxAppContractTests.aStoreThatCannotOpenIsMovedAsideAndTheAppOpens stood: the page opens all the same.
  it("aStoreOrAKeyThatCannotBeReadOpensUnpaired", async () => {
    await pairedAs(DEVICE, await testKey());
    await plantCache(T0 - 60_000);
    const refusing = watched(db, () => {
      throw new DOMException("The database refused the transaction.", "UnknownError");
    });
    const app = makeApp({ db: refusing });
    await app.start(true);
    await settle();
    expect([app.phase.get(), app.device.get(), app.counts.get(), app.pairing.step.get(), f.requests]).toEqual(["unpaired", null, null, { name: "idle" }, []]);

    // So does a key whose point is not a point's: it reads as no key, and nothing is signed with it.
    await setUp();
    await plant("key", "active", { private_key: await scalarOneKey(), point: "not-a-point", device_id: DEVICE, posted_at: null, code: null });
    await plantCache(T0 - 60_000);
    const odd = makeApp();
    await odd.start(true);
    await settle();
    expect([odd.phase.get(), odd.device.get(), odd.counts.get(), odd.syncState.get(), f.requests]).toEqual(["unpaired", null, null, NO_STATE, []]);
  });
});

describe("the engine's changes (7.4, 7.6 item 5)", () => {
  it("countsAndHealthOfAFrameReachTheCells", async () => {
    await pairedAs(DEVICE, await testKey());
    const phone = {
      device_id: DEVICE, name: "Phone Safari", platform: "web", key_storage: "webcrypto", state: "active", awaiting: [], paired_at: "2026-11-07T20:00:00.000Z",
      revoked_at: null, approved_by: "terminal", sig_key_sha256: GENERATOR_FINGERPRINT, roster_key_sha256: null, build: null,
    };
    f.on("GET", "/v1/sync", page({ events: [itemEvent(1001, "c17-poll")], next: 1001, head: 1001, roster: [phone], health: { at: "2026-11-07T22:20:05.000Z" } }));
    const app = makeApp();
    await app.start(true);
    await settle();
    // The page's own first.
    expect([app.counts.get(), app.health.get(), app.roster.get()]).toEqual([COUNTS, decodeHealth({ at: "2026-11-07T22:20:05.000Z" }), [decodeDevice(phone)]]);
    const none = { unread: 0, blocking: 0, rest: 0, badge: 0, check: 0, unreachable: {} };
    streams[0]!.push('event: counts\ndata: {"unread": 0, "blocking": 0, "rest": 0, "badge": 0, "check": 0, "unreachable": {}}\n\n');
    await settle();
    expect([app.counts.get(), app.health.get()?.at]).toEqual([none, "2026-11-07T22:20:05.000Z"]);
    streams[0]!.push('event: health\ndata: {"at":"2026-11-07T22:20:20.000Z"}\n\n');
    await settle();
    expect([app.counts.get(), app.health.get()]).toEqual([none, decodeHealth({ at: "2026-11-07T22:20:20.000Z" })]);
    // A change that carries neither leaves both, and the roster, as they were.
    streams[0]!.push(sseOf(itemEvent(1002, "prose-yesno")));
    await settle();
    expect([app.counts.get(), app.health.get()?.at, app.roster.get(), await cache.cursor()]).toEqual([none, "2026-11-07T22:20:20.000Z", [decodeDevice(phone)], 1002]);
    // The engine's own cells are the app's: every frame is heard, and one that cannot be read is counted.
    await clock.advance(5_000);
    streams[0]!.push("id: 1003\nevent: item\ndata: {\n\n");
    await settle();
    expect([app.connection.get().lastHeardMs, app.unreadable.get()]).toEqual([T0 + 5_000, 1]);
  });

  it("theDigestCheckRunsOnlyAgainstADevelopmentGateway", async () => {
    const wrong = "0".repeat(64);
    const cases: [string | null, string | null, string[]][] = [
      ["dev", wrong, [POLL]],
      ["prod", wrong, []],
      // No health at all is no development gateway; and hera's own digest differs from nothing.
      [null, wrong, []],
      ["dev", null, []],
    ];
    for (const [env, digest, found] of cases) {
      await setUp();
      await pairedAs(DEVICE, await testKey());
      const event = digest === null ? itemEvent(1001, "c17-poll") : itemEvent(1001, "c17-poll", { display_digest: digest });
      const health = env === null ? null : { gateway: { env, commit: null, started_at: null } };
      f.on("GET", "/v1/sync", page({ events: [event], next: 1001, head: 1001, health }));
      const app = makeApp();
      await app.start(true);
      await settle();
      expect([app.syncState.get(), app.health.get()?.gateway?.env ?? null], String(env)).toEqual([{ name: "live" }, env]);
      expect(mismatches, String(env) + " " + String(digest)).toEqual(found);
      // The session's own reads are checked under the same rule: here the item read whole.
      const whole = { ...decodeItem(parseJson(fixture("c17-poll"))), ...(digest === null ? {} : { display_digest: digest }) };
      f.on("GET", "/v1/items/" + POLL, { status: 200, json: { item: whole } });
      expect((await app.session.get()?.whole(POLL))?.item?.id, String(env)).toBe(POLL);
      await settle();
      expect(mismatches, "read whole: " + String(env) + " " + String(digest)).toEqual([...found, ...found]);
    }
  });
});

describe("revocation (5.3)", () => {
  // InboxAppContractTests.aRevocationForgetsTheKeysAndShowsPairing and aRevocationTheLiveLoopMeetsShowsPairing.
  it("revocationWipesEveryStoreEndsTheClientAndShowsUnpaired", async () => {
    await pairedAs(DEVICE, await testKey());
    await plantCache(T0 - 60_000);
    for (const store of STORES) if (store !== "key" && store !== "cache") await plant(store, "kept", 1);
    expect((await recordCounts()).every((records) => records > 0)).toBe(true);
    const held = gate<Answer>();
    f.on("GET", "/v1/sync", () => held.promise);
    const app = makeApp();
    await app.start(true);
    await settle();
    expect([app.phase.get(), app.counts.get(), app.device.get()?.deviceId]).toEqual(["paired", KEPT, DEVICE]);
    held.open(REVOKED);
    await settle();
    expect(await recordCounts()).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect([app.phase.get(), app.device.get(), app.counts.get(), app.health.get(), app.roster.get(), app.unreadable.get()]).toEqual(["unpaired", null, null, null, null, 0]);
    expect([app.syncState.get(), app.connection.get()]).toEqual([NO_STATE, NO_CONNECTION]);
    // Nothing of the old pairing asks again, whatever the page does.
    f.on("GET", "/v1/sync", ONE_ITEM());
    app.setVisible(false);
    app.setVisible(true);
    app.online();
    await clock.advance(120_000);
    expect([f.requests.length, clock.pending, app.syncState.get()]).toEqual([1, 0, NO_STATE]);
  });

  // SyncEngineRevocationTests.aWipeThatFailsIsNotReportedAndTheNextSyncWipesAgain, with the app's own wipe.
  it("aWipeThatFailsIsPassedToTheEngineAndTheNextSyncWipesAgain", async () => {
    await pairedAs(DEVICE, await testKey());
    await plantCache(T0 - 60_000);
    let refusals = 1;
    const flaky = watched(db, (stores) => {
      if (!overAll(stores) || refusals === 0) return;
      refusals -= 1;
      throw new DOMException("The database refused the transaction.", "UnknownError");
    });
    f.on("GET", "/v1/sync", REVOKED);
    const app = makeApp({ db: flaky });
    await app.start(true);
    await settle();
    // The wipe failed: the pairing is as it was, and the engine waits out its delay.
    expect([app.phase.get(), app.device.get()?.deviceId, app.counts.get(), app.syncState.get()]).toEqual(["paired", DEVICE, KEPT, { name: "backoff", untilMs: T0 + 1_000 }]);
    expect([(await keys.active())?.deviceId, await cache.cursor(), f.requests.length]).toEqual([DEVICE, 1001, 1]);
    // The next sync, which hera refuses in the same way and the device still signs, wipes again.
    await clock.advance(1_000);
    expect([f.requests.length, keyId(f.requests[1]!), app.phase.get(), app.device.get()]).toEqual([2, DEVICE + ".sig", "unpaired", null]);
    expect(await recordCounts()).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0]);
    await clock.advance(120_000);
    expect([f.requests.length, clock.pending]).toEqual([2, 0]);
  });

  // PairingFlowContractTests.aRevocationOfThePairingInForceLeavesALaterPairingToComplete (K3 of the closing
  // wave): the wipe takes the stores and the revoked device's key, and leaves the pending key and its wait.
  it("aRevocationOfThePairingInForceLeavesALaterPairingToComplete", async () => {
    const app = await liveAsEarlier();
    await toConfirm(app);
    expect([(await keys.pending())?.deviceId, (await keys.active())?.deviceId]).toEqual([DEVICE, EARLIER]);
    // hera revokes the pairing in force while John walks to the terminal: its key goes and the stores are wiped.
    f.on("GET", "/v1/sync", syncBy({ [EARLIER]: REVOKED, [DEVICE]: PENDING }));
    streams[0]!.end();
    await clock.advance(1_000);
    expect([app.phase.get(), app.device.get(), app.syncState.get(), await keys.active()]).toEqual(["unpaired", null, NO_STATE, null]);
    // What is left is the pending key alone, and its wait goes on.
    expect(await recordCounts()).toEqual([1, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect([app.pairing.step.get(), (await keys.pending())?.deviceId]).toEqual([WAITING, DEVICE]);
    // hera takes the later pairing, and it completes: the key of the pairing's body is the active one, and the stream opens.
    f.on("GET", "/v1/sync", syncBy({ [EARLIER]: REVOKED, [DEVICE]: ONE_ITEM() }));
    const revokedAt = f.requests.length;
    await clock.advance(POLL_MS);
    expect([app.pairing.step.get(), app.phase.get(), app.device.get()?.deviceId, app.syncState.get()]).toEqual([{ name: "paired" }, "paired", DEVICE, { name: "live" }]);
    expect([(await keys.active())?.deviceId, (await keys.active())?.point, await keys.pending()]).toEqual([DEVICE, GENERATOR_B64URL, null]);
    expect((await cache.read()).items.map((kept) => kept.id)).toEqual([POLL]);
    // Nothing was signed as the revoked device after its revocation.
    await clock.advance(120_000);
    expect(f.requests.slice(revokedAt).filter((sent) => keyId(sent) === EARLIER + ".sig")).toEqual([]);
  });

  // PairingFlowContractTests.aRevocationOnItsWayWhenHeraTakesALaterPairingEndsBeforeTheKeysAreKept: hera's
  // revocation of the pairing in force and its taking of the later one are read in the same turn.
  it("aRevocationOnItsWayWhenHeraTakesALaterPairingEndsBeforeTheKeysAreKept", async () => {
    const app = await liveAsEarlier();
    await toConfirm(app);
    f.on("GET", "/v1/sync", syncBy({ [EARLIER]: REVOKED, [DEVICE]: ONE_ITEM() }));
    streams[0]!.end();
    // The poll and the old device's sync after its delay fall due together.
    await clock.advance(POLL_MS);
    // The key hera took outlasts the revocation, which deleted only the revoked device's.
    expect([app.pairing.step.get(), app.phase.get(), app.device.get()?.deviceId, app.syncState.get()]).toEqual([{ name: "paired" }, "paired", DEVICE, { name: "live" }]);
    expect([(await keys.active())?.deviceId, (await keys.active())?.point, await keys.pending()]).toEqual([DEVICE, GENERATOR_B64URL, null]);
    const last = f.requests[f.requests.length - 1]!;
    expect([keyId(last), await verifies(last)]).toEqual([DEVICE + ".sig", true]);
  });

  // K3, the reviewers' probe: a second window still runs as the device a later pairing replaced, and reads its revocation.
  it("aRevocationReadInAnotherWindowLeavesTheLaterPairingAlone", async () => {
    await pairedAs(EARLIER, await generateKey());
    const later = page({ events: [itemEvent(2001, "prose-yesno")], next: 2001, head: 2001 });
    f.on("GET", "/v1/sync", syncBy({ [EARLIER]: ONE_ITEM(), [DEVICE]: PENDING }));
    const one = makeApp();
    const two = await secondWindow();
    await one.start(true);
    await two.start(true);
    await settle();
    expect([one.syncState.get(), two.syncState.get(), one.device.get()?.deviceId, two.device.get()?.deviceId]).toEqual([{ name: "live" }, { name: "live" }, EARLIER, EARLIER]);

    // In window one John pairs the browser again, and hera takes the new device.
    await one.offerCode(CODE);
    expect(one.pairing.step.get()).toEqual({ name: "ready", replacing: true });
    await toConfirm(one);
    f.on("GET", "/v1/sync", syncBy({ [EARLIER]: ONE_ITEM(), [DEVICE]: later }));
    await clock.advance(POLL_MS);
    expect([one.phase.get(), one.device.get()?.deviceId, one.syncState.get(), (await keys.active())?.deviceId]).toEqual(["paired", DEVICE, { name: "live" }, DEVICE]);
    expect((await cache.read()).items.map((kept) => kept.id)).toEqual([YESNO]);
    await plant("settings", "kept", 1);

    // The terminal then revokes the older entry of the same name (E8): its streams end, and its next sync is refused.
    f.on("GET", "/v1/sync", syncBy({ [EARLIER]: REVOKED, [DEVICE]: later }));
    for (const body of openStreams(EARLIER)) closeStream(body);
    await clock.advance(1_000);
    // Nothing was wiped: the key and the stores are the later pairing's.
    expect([(await keys.active())?.deviceId, (await keys.active())?.point]).toEqual([DEVICE, GENERATOR_B64URL]);
    const records = await recordCounts();
    expect([records[0], records[1]! > 0, records[7]]).toEqual([1, true, 1]);
    expect((await cache.read()).items.map((kept) => kept.id)).toEqual([YESNO]);
    // Window two stopped its engine, read the key again, and goes on as the later device.
    expect([two.phase.get(), two.device.get(), two.syncState.get()]).toEqual(["paired", { deviceId: DEVICE, fingerprint: GENERATOR_FINGERPRINT, bundle: BUNDLE }, { name: "live" }]);
    expect([one.phase.get(), one.device.get()?.deviceId, one.syncState.get()]).toEqual(["paired", DEVICE, { name: "live" }]);
    expect(openStreams(DEVICE).length).toBe(2);
    // Nothing more is signed as the revoked device, and a window opened afresh is paired.
    const sent = f.requests.length;
    await clock.advance(120_000);
    expect(f.requests.slice(sent).filter((asks) => keyId(asks) === EARLIER + ".sig")).toEqual([]);
    const reloaded = await secondWindow();
    await reloaded.start(false);
    expect([reloaded.phase.get(), reloaded.device.get()?.deviceId]).toEqual(["paired", DEVICE]);
  });

  // K3: two windows of the revoked device, one of them on its way to a later pairing.
  it("aRevocationMetByTwoWindowsWipesOnceAndLeavesThePendingKey", async () => {
    await pairedAs(EARLIER, await generateKey());
    f.on("GET", "/v1/sync", syncBy({ [EARLIER]: ONE_ITEM(), [DEVICE]: PENDING }));
    const one = makeApp();
    const two = await secondWindow();
    // Window one's stream is the first to open, and window two's the second.
    await one.start(true);
    await settle();
    await two.start(true);
    await settle();
    await toConfirm(one);
    // hera revokes the device both windows run as. Window two reads it first.
    f.on("GET", "/v1/sync", syncBy({ [EARLIER]: REVOKED, [DEVICE]: PENDING }));
    closeStream(openStreams(EARLIER)[1]!);
    await clock.advance(1_000);
    expect([two.phase.get(), two.device.get(), await keys.active(), (await keys.pending())?.deviceId]).toEqual(["unpaired", null, null, DEVICE]);
    expect(await recordCounts()).toEqual([1, 0, 0, 0, 0, 0, 0, 0, 0]);
    // Window one reads the same revocation after it, and finds no key of that device to wipe for:
    // what the stores hold by then is not its to empty, and the pending key stays.
    await plant("settings", "kept", 1);
    closeStream(openStreams(EARLIER)[0]!);
    await clock.advance(1_000);
    expect([one.phase.get(), one.device.get(), one.syncState.get(), one.pairing.step.get()]).toEqual(["unpaired", null, NO_STATE, WAITING]);
    expect(await recordCounts()).toEqual([1, 0, 0, 0, 0, 0, 0, 1, 0]);
    // hera takes the later pairing, and window one completes it.
    f.on("GET", "/v1/sync", syncBy({ [EARLIER]: REVOKED, [DEVICE]: ONE_ITEM() }));
    await clock.advance(POLL_MS);
    expect([one.pairing.step.get(), one.phase.get(), one.device.get()?.deviceId, (await keys.active())?.deviceId]).toEqual([{ name: "paired" }, "paired", DEVICE, DEVICE]);
  });
});

// K6 of the closing wave: the database is every window's, and the key a window runs under may stop being its active one.
describe("the key another window changed (7.8)", () => {
  // Two windows live as EARLIER; in the first John pairs the browser again and hera takes DEVICE. The old
  // device is not revoked, and hera answers it as before.
  async function oneRepairsBesideTwo(): Promise<{ one: InboxApp; two: InboxApp }> {
    await pairedAs(EARLIER, await generateKey());
    f.on("GET", "/v1/sync", syncBy({ [EARLIER]: ONE_ITEM(), [DEVICE]: PENDING }));
    const one = makeApp();
    const two = await secondWindow();
    await one.start(true);
    await two.start(true);
    await settle();
    await one.offerCode(CODE);
    await toConfirm(one);
    f.on("GET", "/v1/sync", syncBy({ [EARLIER]: ONE_ITEM(), [DEVICE]: page({ events: [itemEvent(2001, "prose-yesno")], next: 2001, head: 2001 }) }));
    await clock.advance(POLL_MS);
    expect([one.device.get()?.deviceId, one.syncState.get(), (await keys.active())?.deviceId]).toEqual([DEVICE, { name: "live" }, DEVICE]);
    return { one, two };
  }

  it("aWindowRestartsUnderTheDatabasesKeyAtItsNextSync", async () => {
    const { one, two } = await oneRepairsBesideTwo();
    // Window two still runs as the device the pairing replaced, its stream open.
    expect([two.phase.get(), two.device.get()?.deviceId, two.syncState.get(), openStreams(EARLIER).length]).toEqual(["paired", EARLIER, { name: "live" }, 1]);
    // Its stream ends, as any stream may: at the sync that follows it reads that the active key is another's.
    closeStream(openStreams(EARLIER)[0]!);
    await clock.advance(1_000);
    expect([two.phase.get(), two.device.get(), two.syncState.get()]).toEqual(["paired", { deviceId: DEVICE, fingerprint: GENERATOR_FINGERPRINT, bundle: BUNDLE }, { name: "live" }]);
    expect([openStreams(EARLIER).length, openStreams(DEVICE).length, (await keys.active())?.deviceId]).toEqual([0, 2, DEVICE]);
    // From then on it signs as the database's device and no other.
    const sent = f.requests.length;
    for (const body of openStreams(DEVICE)) closeStream(body);
    await clock.advance(1_000);
    expect(f.requests.slice(sent).map(keyId)).toEqual([DEVICE + ".sig", DEVICE + ".sig", DEVICE + ".sig", DEVICE + ".sig"]);
    expect([one.device.get()?.deviceId, one.syncState.get(), two.syncState.get()]).toEqual([DEVICE, { name: "live" }, { name: "live" }]);
  });

  it("aWindowRestartsUnderTheDatabasesKeyWhenItIsShownAgain", async () => {
    const { two } = await oneRepairsBesideTwo();
    two.setVisible(false);
    await settle();
    // Hidden, it asks nothing and is as it was.
    expect([two.device.get()?.deviceId, two.syncState.get()]).toEqual([EARLIER, { name: "hidden" }]);
    two.setVisible(true);
    await settle();
    expect([two.phase.get(), two.device.get()?.deviceId, two.syncState.get()]).toEqual(["paired", DEVICE, { name: "live" }]);
    expect([openStreams(EARLIER).length, openStreams(DEVICE).length]).toEqual([0, 2]);
  });

  it("aWindowWhoseKeyIsGoneFromTheDatabaseIsUnpairedWhenItIsShownAgain", async () => {
    await pairedAs(EARLIER, await generateKey());
    f.on("GET", "/v1/sync", ONE_ITEM());
    const one = makeApp();
    const two = await secondWindow();
    await one.start(true);
    await two.start(false);
    await settle();
    expect([two.phase.get(), two.syncState.get()]).toEqual(["paired", { name: "hidden" }]);
    // hera revokes the device; the visible window reads it and wipes.
    f.on("GET", "/v1/sync", REVOKED);
    closeStream(openStreams(EARLIER)[0]!);
    await clock.advance(1_000);
    expect([one.phase.get(), await keys.active()]).toEqual(["unpaired", null]);
    // The other window, shown days later, finds no key it could run under, whatever hera answers or does not.
    f.on("GET", "/v1/sync", { hang: true });
    two.setVisible(true);
    await settle();
    expect([two.phase.get(), two.device.get(), two.counts.get(), two.syncState.get()]).toEqual(["unpaired", null, null, NO_STATE]);
    const sent = f.requests.length;
    await clock.advance(120_000);
    expect([f.requests.length, clock.pending]).toEqual([sent, 0]);
  });

  it("anUnpairedWindowOpensOnTheKeyAnotherWindowPairedWhenItIsShownAgain", async () => {
    f.on("GET", "/v1/sync", PENDING);
    const one = makeApp();
    const two = await secondWindow();
    await one.start(true);
    await two.start(true);
    await toConfirm(one);
    f.on("GET", "/v1/sync", ONE_ITEM());
    await clock.advance(POLL_MS);
    expect([one.phase.get(), two.phase.get()]).toEqual(["paired", "unpaired"]);
    two.setVisible(false);
    two.setVisible(true);
    await settle();
    expect([two.phase.get(), two.device.get()?.deviceId, two.syncState.get(), two.pairing.step.get()]).toEqual(["paired", DEVICE, { name: "live" }, { name: "idle" }]);
  });

  it("aWindowThatReadsTheSameKeyGoesOnAsItWas", async () => {
    const app = await liveAsEarlier();
    const engineStreams = streams.length;
    app.setVisible(false);
    app.setVisible(true);
    await settle();
    streams[streams.length - 1]!.end();
    await clock.advance(1_000);
    // Each visible spell and each sync read the key, found it the one in force, and restarted nothing:
    // one stream for each spell and each sync, each opened after the cursor the one before it left.
    expect([app.phase.get(), app.device.get()?.deviceId, app.syncState.get(), streams.length - engineStreams]).toEqual(["paired", EARLIER, { name: "live" }, 2]);
    expect(asked().filter((path) => path.startsWith("/v1/sync")).map((path) => /after=(\d+)/.exec(path)?.[1])).toEqual(["0", "1001", "1001"]);
  });
});

describe("a pairing hera takes (5.2, 5.4)", () => {
  // PairingFlowContractTests.aPairingThatEndsInFrontCatchesUpAtOnce, and pairedTakesTheDeviceAsTheAppsPairingAndShowsTheStream
  // for the page that was hidden meanwhile.
  it("aPairingEndsWithTheStreamOpen", async () => {
    f.on("GET", "/v1/sync", PENDING);
    const app = makeApp();
    await app.start(true);
    await toConfirm(app);
    expect([app.phase.get(), app.device.get(), app.syncState.get()]).toEqual(["unpaired", null, NO_STATE]);
    f.on("GET", "/v1/sync", ONE_ITEM());
    await clock.advance(POLL_MS);
    expect([app.phase.get(), app.pairing.step.get(), app.syncState.get()]).toEqual(["paired", { name: "paired" }, { name: "live" }]);
    expect(app.device.get()).toEqual({ deviceId: "7c1e2b9a40d3", fingerprint: GENERATOR_FINGERPRINT, bundle: BUNDLE });
    // After the poll hera answered: a sync from cursor 0 and a stream, signed by the new key.
    expect(asked()).toEqual(["/v1/pair?", POLL_SYNC, POLL_SYNC, FIRST_SYNC, "/v1/stream?after=1001"]);
    for (const sent of f.requests.slice(3)) expect([keyId(sent), await verifies(sent)]).toEqual([DEVICE + ".sig", true]);
    expect([app.counts.get(), (await keys.active())?.deviceId, await keys.pending()]).toEqual([COUNTS, DEVICE, null]);

    // The page as it last was: one that went out of the front meanwhile is paired, and syncs when it is shown again.
    await setUp();
    f.on("GET", "/v1/sync", PENDING);
    const hidden = makeApp();
    await hidden.start(true);
    await toConfirm(hidden);
    hidden.setVisible(false);
    f.on("GET", "/v1/sync", ONE_ITEM());
    await clock.advance(POLL_MS);
    expect([hidden.phase.get(), hidden.device.get()?.deviceId, hidden.syncState.get()]).toEqual(["paired", DEVICE, { name: "hidden" }]);
    const polled = f.requests.length;
    await clock.advance(60_000);
    expect(f.requests.length).toBe(polled);
    hidden.setVisible(true);
    await settle();
    expect([asked().slice(polled), hidden.syncState.get()]).toEqual([[FIRST_SYNC, "/v1/stream?after=1001"], { name: "live" }]);
  });

  // PairingFlowContractTests.aLaterPairingEndsTheConnectionOfThePairingItReplaces, and the app's half of
  // aPairingLinkShowsPairingAndRunsTheFlow: a link on a paired browser asks before anything changes.
  it("aReplacingPairingStopsTheOldStreamBeforeTheStoresAreWiped", async () => {
    // What stood when the commit's transaction was opened: whether the old stream had been given up, how
    // many records the cache still held, and how many requests had gone.
    const atTheWipe: { cancelled: boolean; cached: Promise<number>; sent: number }[] = [];
    const app = await liveAsEarlier({
      db: watched(db, (stores) => {
        if (overAll(stores)) atTheWipe.push({ cancelled: streams[0]!.cancelled, cached: requested(db.transaction("cache").objectStore("cache").count()), sent: f.requests.length });
      }),
    });
    await app.offerCode(CODE);
    expect([app.pairing.step.get(), f.requests.length, app.phase.get()]).toEqual([{ name: "ready", replacing: true }, 2, "paired"]);
    await toConfirm(app);
    // While hera waits the pairing in force is as it was, its stream open.
    await clock.advance(POLL_MS);
    expect([app.phase.get(), app.device.get()?.deviceId, app.syncState.get(), streams[0]!.cancelled, atTheWipe]).toEqual(["paired", EARLIER, { name: "live" }, false, []]);

    f.on("GET", "/v1/sync", syncBy({ [EARLIER]: ONE_ITEM(), [DEVICE]: page({ events: [itemEvent(2001, "prose-yesno")], next: 2001, head: 2001 }) }));
    await clock.advance(POLL_MS);
    expect(atTheWipe.length).toBe(1);
    // At the commit the old stream had been given up, and the cache was not yet empty.
    expect([atTheWipe[0]!.cancelled, (await atTheWipe[0]!.cached) > 0]).toEqual([true, true]);
    expect([app.phase.get(), app.device.get(), app.syncState.get()]).toEqual(["paired", { deviceId: DEVICE, fingerprint: GENERATOR_FINGERPRINT, bundle: BUNDLE }, { name: "live" }]);
    // The engine in force is the new pairing's, from cursor 0, over a cache that holds nothing of the old one.
    const after = f.requests.slice(atTheWipe[0]!.sent);
    expect(after.map((sent) => [keyId(sent), sent.path + "?" + sent.query])).toEqual([[DEVICE + ".sig", FIRST_SYNC], [DEVICE + ".sig", "/v1/stream?after=2001"]]);
    expect([(await cache.read()).items.map((kept) => kept.id), streams.length, streams[1]!.cancelled]).toEqual([[YESNO], 2, false]);
    // Nothing is signed as the old device again, however long the page stays open.
    await clock.advance(120_000);
    expect(f.requests.slice(atTheWipe[0]!.sent).filter((sent) => keyId(sent) === EARLIER + ".sig")).toEqual([]);
  });

  // PairingFlowContractTests.aLaterPairingIsKeptOnlyOnceTheConnectionItReplacesHasStopped: here what the old
  // connection has in hand as hera takes the later pairing is a frame of its stream, read and not yet written.
  it("aLaterPairingIsKeptOnlyOnceTheConnectionItReplacesHasStopped", async () => {
    // Opened by the old engine's read of the cursor for the frame, so that hera's answer to the poll comes
    // while that frame is in hand.
    const taken = gate<Answer>();
    let armed = false;
    const app = await liveAsEarlier({
      db: watched(db, (stores) => {
        if (!armed || stores.length !== 1 || stores[0] !== "cache") return;
        armed = false;
        taken.open(page({ next: 0, head: 0 }));
      }),
    });
    await toConfirm(app);
    f.on("GET", "/v1/sync", syncBy({ [EARLIER]: ONE_ITEM(), [DEVICE]: taken.promise }));
    await clock.advance(POLL_MS);
    expect([app.pairing.step.get().name, streams[0]!.cancelled]).toEqual(["confirm", false]);
    const sent = f.requests.length;
    armed = true;
    streams[0]!.push(sseOf(itemEvent(1002, "prose-yesno")));
    await settle();
    expect([armed, app.phase.get(), app.device.get()?.deviceId, app.syncState.get()]).toEqual([false, "paired", DEVICE, { name: "live" }]);
    // The frame of the pairing that ended wrote nothing into the stores of the one hera took: its cursor is
    // 0 and its cache empty, as the commit left them.
    expect(f.requests.slice(sent).map((asks) => [keyId(asks), asks.path + "?" + asks.query])).toEqual([[DEVICE + ".sig", FIRST_SYNC], [DEVICE + ".sig", "/v1/stream?after=0"]]);
    expect(await cache.read()).toMatchObject({ cursor: 0, items: [] });
  });

  // K2 of the closing wave: hera took the device, and the pending record is another attempt's by then.
  it("aCommitThatFindsAnotherKeyLeavesThePairingInForceRunning", async () => {
    const app = await liveAsEarlier();
    await toConfirm(app);
    // Another tab's tap staged its own key over the pending record.
    await keys.stage(await generateKey(), "another-tab");
    f.on("GET", "/v1/sync", syncBy({ [EARLIER]: ONE_ITEM(), [DEVICE]: page({ next: 0, head: 0 }) }));
    await clock.advance(POLL_MS);
    // Nothing was committed: the attempt ends with its line, and the pairing in force works again.
    expect(app.pairing.step.get()).toEqual({ name: "failed", line: "Pairing failed: this device's keys could not be used" });
    expect([app.phase.get(), app.device.get()?.deviceId, app.syncState.get(), (await keys.active())?.deviceId]).toEqual(["paired", EARLIER, { name: "live" }, EARLIER]);
    expect([(await keys.pending())?.flow, (await cache.read()).items.map((kept) => kept.id)]).toEqual(["another-tab", [POLL]]);
    // The stream it had was given up before the commit was tried, and a new one is open.
    expect([streams.length, streams[0]!.cancelled, streams[1]!.cancelled]).toEqual([2, true, false]);
  });

  // K4 of the closing wave, the reviewers' probe: John opens the pairing link a second time while the first tab waits.
  it("aPairingLinkOpenedInASecondWindowLeavesTheFirstToComplete", async () => {
    f.on("GET", "/v1/sync", PENDING);
    const one = makeApp();
    await one.start(true);
    await toConfirm(one);
    const record = await keys.pending();
    const sent = f.requests.length;
    // The second window, as the page starts: the start, which finds a wait that is not its own, then the link's code.
    const two = await secondWindow();
    await two.start(true);
    await two.offerCode(CODE);
    expect([two.phase.get(), two.pairing.step.get()]).toEqual(["unpaired", { name: "failed", line: "Pairing is under way in another window of this browser." }]);
    expect([await keys.pending(), f.requests.length - sent, one.pairing.step.get()]).toEqual([record, 0, WAITING]);
    // John compares the code in the first window and answers at hera: that window is paired.
    f.on("GET", "/v1/sync", ONE_ITEM());
    await clock.advance(POLL_MS);
    expect([one.pairing.step.get(), one.phase.get(), one.device.get()?.deviceId, one.syncState.get()]).toEqual([{ name: "paired" }, "paired", DEVICE, { name: "live" }]);
    expect([(await keys.active())?.deviceId, await keys.pending(), locks.held("pairing")]).toEqual([DEVICE, null, { exclusive: 0, shared: 0 }]);
  });

  // KR3 of the residual round, the re-reviewer's probe: the window that pairs is closed after the second
  // found its lock held, and John confirms at hera. The window still open looks again when it is shown.
  it("aWaitWhoseOwnWindowWasClosedIsTakenUpByTheWindowStillOpenWhenItIsShown", async () => {
    f.on("GET", "/v1/sync", PENDING);
    // The first window, which will be closed: its timers stand still from then on, and the browser lets go of its locks.
    const tab = closableTab(locks);
    const one = makeApp({ locks: tab.port, sleep: new TestClock().sleep });
    await one.start(true);
    await toConfirm(one);
    const two = await secondWindow();
    await two.start(true);
    await two.offerCode(CODE);
    const ELSEWHERE = { name: "failed", line: "Pairing is under way in another window of this browser." };
    expect(two.pairing.step.get()).toEqual(ELSEWHERE);
    // Shown again while the first window still pairs, it finds the lock held as before.
    two.setVisible(false);
    two.setVisible(true);
    await settle();
    expect([two.pairing.step.get(), signedBy(DEVICE).length, locks.held("pairing")]).toEqual([ELSEWHERE, 1, { exclusive: 1, shared: 0 }]);

    // The first window is closed, and is no window of the test's from here on. John confirms at hera.
    tab.close();
    apps.splice(apps.indexOf(one), 1);
    f.on("GET", "/v1/sync", ONE_ITEM());
    await clock.advance(120_000);
    expect([two.pairing.step.get(), two.phase.get(), signedBy(DEVICE).length, (await keys.pending())?.deviceId]).toEqual([ELSEWHERE, "unpaired", 1, DEVICE]);
    // The window still open is hidden and shown: it takes the wait up, asks hera, and is paired.
    two.setVisible(false);
    await settle();
    expect([two.pairing.step.get(), signedBy(DEVICE).length]).toEqual([ELSEWHERE, 1]);
    two.setVisible(true);
    await settle();
    expect([two.pairing.step.get(), two.phase.get(), two.device.get()?.deviceId, two.syncState.get()]).toEqual([{ name: "paired" }, "paired", DEVICE, { name: "live" }]);
    expect([(await keys.active())?.deviceId, await keys.pending(), locks.held("pairing")]).toEqual([DEVICE, null, { exclusive: 0, shared: 0 }]);
    expect(signedBy(DEVICE).slice(1).map((sent) => sent.path + "?" + sent.query)).toEqual([POLL_SYNC, FIRST_SYNC, "/v1/stream?after=1001"]);
  });

  it("storageSaysWhetherItPersists", async () => {
    // The browser's storage manager, whose two functions work only as its own members.
    const storage = {
      granted: false,
      asked: 0,
      async persist(): Promise<boolean> {
        this.asked += 1;
        this.granted = true;
        return true;
      },
      async persisted(): Promise<boolean> {
        return this.granted;
      },
    };
    f.on("GET", "/v1/sync", PENDING);
    const app = makeApp({ storage });
    expect(app.persistent.get()).toBeNull();
    await app.start(true);
    expect([app.persistent.get(), storage.asked]).toEqual([false, 0]);
    // Nothing is asked of the browser before the tap.
    await app.offerCode(CODE);
    expect([app.persistent.get(), storage.asked]).toEqual([false, 0]);
    await toConfirm(app);
    expect([app.persistent.get(), storage.asked]).toEqual([true, 1]);

    // A browser without the API: nothing is known, and the tap still pairs.
    await setUp();
    f.on("GET", "/v1/sync", PENDING);
    const without = makeApp({ storage: null });
    await without.start(true);
    await toConfirm(without);
    f.on("GET", "/v1/sync", ONE_ITEM());
    await clock.advance(POLL_MS);
    expect([without.persistent.get(), without.phase.get(), without.device.get()?.deviceId]).toEqual([null, "paired", DEVICE]);
  });
});

// The closing wave's S1: the engine's fault reaches the page.
describe("a fault of the engine (7.4)", () => {
  it("theEnginesFaultReachesThePagesConnectionAndItsConsoleOnce", async () => {
    await pairedAs(EARLIER, await generateKey());
    // hera answers with a page whose own keys cannot be read, twice, and then with one that can.
    let asked = 0;
    f.on("GET", "/v1/sync", () => {
      asked += 1;
      return asked <= 2 ? { status: 200, json: { events: [] } } : ONE_ITEM();
    });
    const app = makeApp();
    await app.start(true);
    await settle();
    expect([app.phase.get(), app.syncState.get().name, app.connection.get().fault]).toEqual(["paired", "backoff", "decode"]);
    await clock.advance(1_000);
    expect([app.connection.get().fault, faults]).toEqual(["decode", ["decode"]]);
    await clock.advance(2_000);
    expect([app.syncState.get().name, app.connection.get().fault, faults]).toEqual(["live", null, ["decode"]]);
  });
});

// The closing wave's S7 (the whole-branch review, engine 6 and 11).
describe("a cache that cannot be read, and a database a later build has taken (7.3)", () => {
  it("aCacheThatCannotBeReadAtTheOpenIsEmptiedAndBuiltAgain", async () => {
    await pairedAs(EARLIER, await generateKey());
    await plantCache(T0 - 60_000);
    // A snapshot as an older build kept it, which this build's decoder refuses.
    await plant("cache", "item:qna:2b3b5c56de32", { id: "qna:2b3b5c56de32", seq: 1001 });
    await expect(cache.read()).rejects.toBeInstanceOf(DecodeError);
    f.on("GET", "/v1/sync", ONE_ITEM());
    const app = makeApp();
    await app.start(true);
    await settle();
    // The page opens with nothing, as on an empty cache, and the first sync, from 0, brings the item again.
    expect([app.phase.get(), app.syncState.get().name, app.connection.get().fault]).toEqual(["paired", "live", null]);
    expect(asked()[0]).toBe(FIRST_SYNC);
    expect((await cache.read()).items.map((kept) => kept.id)).toEqual(["qna:2b3b5c56de32"]);
    // The key was no part of what was emptied.
    expect((await keys.active())?.deviceId).toBe(EARLIER);
    expect(faults).toEqual([]);
  });

  it("aDatabaseTakenByALaterBuildClosesThePageAndTellsItToReload", async () => {
    const app = await liveAsEarlier();
    const before = f.requests.length;
    // Another tab opens with a later build, whose database is version 2: this page's connection closes for it (db.ts).
    const later = factory.open("inbox", 2);
    await new Promise<void>((resolve, reject) => {
      later.addEventListener("success", () => resolve());
      later.addEventListener("error", () => reject(later.error));
    });
    await settle();
    // Nothing of the engine runs on a closed database: the pairing in force is ended, and the line says to reload.
    expect(() => db.transaction("cache")).toThrow();
    expect([app.syncState.get(), app.connection.get()]).toEqual([NO_STATE, { ...NO_CONNECTION, fault: "internal" }]);
    expect(app.session.get()).toBeNull();
    expect(connectionSegment(app.syncState.get().name, app.connection.get(), clock.now(), "UTC")).toBe("This page stopped on an error. Reload it.");
    expect(faults).toEqual(["internal"]);
    expect(openStreams(EARLIER)).toEqual([]);
    // It stays so: the page shown again, or the network back, asks nothing and opens nothing on the closed database.
    app.setVisible(false);
    app.setVisible(true);
    app.online();
    await clock.advance(60_000);
    expect([f.requests.length, app.connection.get().fault, faults]).toEqual([before, "internal", ["internal"]]);
    later.result.close();
  });
});

describe("the session of the pairing in force (7.3, 7.4)", () => {
  // hera's 202 for a Mark read of the item `target`.
  const held = (target: string): Answer => ({ status: 202, json: { hold_id: "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", due_at: "2026-11-07T22:20:08.000Z", op: "read",
    target, answer_id: null, message_id: null, replayed: false, receipt: null } });

  it("theSessionOpensOnTheCacheHearsEachChangeAndClosesWithItsPairing", async () => {
    await pairedAs(DEVICE, await testKey());
    await plantCache(T0 - 60_000);
    const first = gate<Answer>();
    f.on("GET", "/v1/sync", () => first.promise);
    const app = makeApp();
    expect(app.session.get()).toBeNull();
    await app.start(true);
    await settle();
    const session = app.session.get()!;
    // The stream is the cache's before hera has answered, and hera is not yet heard: a write is refused there.
    expect([session.stream.displayedIds, session.synced.get()]).toEqual([[POLL], true]);
    const poll = new ItemCopies().show(session.stored(POLL)!);
    expect(await session.flow.write({ type: "read" }, poll)).toEqual({ type: "refused", line: "Offline" });
    // A page of the sync, then a frame of the stream, each after the app's own cells.
    first.open(page({ events: [itemEvent(1050, "prose-yesno")], next: 1050, head: 1050 }));
    await settle();
    expect([app.counts.get(), [...session.stream.displayedIds].sort()]).toEqual([COUNTS, [POLL, YESNO].sort()]);
    streams[0]!.push(sseOf(itemEvent(1051, "c17-poll", { stream: null, state: "answered" })));
    await settle();
    expect([session.stored(POLL)?.state, session.stream.displayedIds]).toEqual(["answered", [YESNO]]);
    // The engine's state is the session's: hera is heard now, and the write goes.
    f.on("POST", "/v1/items/" + YESNO + "/read", held(YESNO));
    const yesno = new ItemCopies().show(session.stored(YESNO)!);
    expect((await session.flow.write({ type: "read" }, yesno)).type).toBe("held");
    // The page's visibility is the session's: hidden, its Positron text goes.
    const purges = session.purges.get();
    app.setVisible(false);
    expect(session.purges.get()).toBe(purges + 1);
    await settle();
    // A revocation ends the session with its pairing, and the cell holds none.
    f.on("GET", "/v1/sync", REVOKED);
    app.setVisible(true);
    await settle();
    expect([app.phase.get(), app.session.get()]).toEqual(["unpaired", null]);
    expect(await session.flow.write({ type: "read" }, yesno)).toEqual({ type: "refused", line: "This device was revoked." });
    expect(await recordCounts()).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0]);
  });

  // InboxAppContractTests.onceARevocationBeginsNothingOfTheOldPairingSignsOrWrites: a flow write, a presence report and
  // the reply of a whole item's read on its way, each through the session of the pairing hera revoked, sign and write nothing.
  it("onceARevocationBeginsNothingOfTheOldPairingSignsOrWrites", async () => {
    await pairedAs(DEVICE, await testKey());
    await plantCache(T0 - 60_000);
    f.on("GET", "/v1/sync", page({ next: 1001, head: 1001 }));
    const app = makeApp();
    await app.start(true);
    await settle();
    const session = app.session.get()!;
    expect([app.syncState.get(), session.stream.displayedIds]).toEqual([{ name: "live" }, [POLL]]);
    const poll = new ItemCopies().show(session.stored(POLL)!);
    const reading = gate<Answer>();
    f.on("GET", "/v1/items/" + POLL, () => reading.promise);
    const read = session.whole(POLL);
    await settle();
    // hera revokes the device: the stream ends, and the sync after it is refused.
    f.on("GET", "/v1/sync", REVOKED);
    closeStream(streams[0]!);
    await clock.advance(1_000);
    expect([app.phase.get(), app.session.get(), await recordCounts()]).toEqual(["unpaired", null, [0, 0, 0, 0, 0, 0, 0, 0, 0]]);
    const sent = f.requests.length;
    expect(await session.flow.answer(poll, "1", null, "swipe")).toEqual({ type: "refused", line: "This device was revoked." });
    expect(await session.swipeAnswer(poll, "1", true)).toEqual({ type: "refused", line: "This device was revoked." });
    expect(await session.flow.write({ type: "read" }, poll)).toEqual({ type: "refused", line: "This device was revoked." });
    await session.markOpened(POLL);
    session.setVisible(true);
    session.inputNoted();
    session.tick(clock.now());
    reading.open({ status: 200, json: { item: JSON.parse(fixture("c17-poll")) as unknown } });
    expect(await read).toEqual({ item: null, live: false });
    await settle();
    expect(f.requests.length, "nothing more was sent").toBe(sent);
    expect(await recordCounts()).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect([session.flow.marks.get().sending.size, session.flow.strip.get()]).toEqual([0, null]);
  });

  // The session takes a change outside the engine's guard: what it rejects with is told as the engine's own fault would be.
  it("aChangeTheSessionRejectsIsToldAsAnInternalFault", async () => {
    await pairedAs(DEVICE, await testKey());
    f.on("GET", "/v1/sync", ONE_ITEM());
    const app = makeApp();
    await app.start(true);
    await settle();
    const session = app.session.get()!;
    expect(session.stream.displayedIds).toEqual([POLL]);
    vi.spyOn(session, "changed").mockRejectedValueOnce(new Error("the session's own"));
    streams[0]!.push(sseOf(itemEvent(1050, "prose-yesno")));
    await settle();
    expect([faults, session.stored(YESNO)]).toEqual([["internal"], null]);
    // The change after it is taken all the same.
    streams[0]!.push(sseOf(itemEvent(1051, "c17-poll", { stream: null, state: "answered" })));
    await settle();
    expect([faults, session.stored(POLL)?.state]).toEqual([["internal"], "answered"]);
  });

  // The fix wave's ruling R7 (the review's M12). A change the session failed
  // to take is gone from its memory until a reload, so the app's connection
  // takes the `internal` fault, whose line says to reload, and keeps it
  // whatever the engine's own connection says afterwards, while that pairing
  // is in force: the engine knows nothing of the session's fault, and would
  // clear it at its next word.
  it("aChangeTheSessionRejectsSetsTheFaultWhoseLineSaysToReload", async () => {
    await pairedAs(DEVICE, await testKey());
    f.on("GET", "/v1/sync", ONE_ITEM());
    const app = makeApp();
    await app.start(true);
    await settle();
    const session = app.session.get()!;
    expect([app.syncState.get().name, app.connection.get().fault]).toEqual(["live", null]);
    vi.spyOn(session, "changed").mockRejectedValueOnce(new Error("the session's own"));
    streams[0]!.push(sseOf(itemEvent(1050, "prose-yesno")));
    await settle();
    expect([faults, app.connection.get().fault]).toEqual([["internal"], "internal"]);
    // hera is heard again, a second on: the engine's connection moves, with no fault of its own, and the app's keeps the session's.
    await clock.advance(1_000);
    streams[0]!.push(sseOf(itemEvent(1051, "c17-poll", { stream: null, state: "answered" })));
    await settle();
    expect([session.stored(POLL)?.state, app.connection.get().lastHeardMs, app.connection.get().fault]).toEqual(["answered", clock.now(), "internal"]);
    // The line is the one that tells John to reload, in every state but `live`, whose own line stands before any fault's (stream/freshness.ts).
    app.setVisible(false);
    await settle();
    expect(app.syncState.get().name).toBe("hidden");
    expect(connectionSegment(app.syncState.get().name, app.connection.get(), clock.now(), "UTC")).toBe("This page stopped on an error. Reload it.");
    // Told once, and it stands through the page's coming back.
    app.setVisible(true);
    await settle();
    expect([faults, app.connection.get().fault]).toEqual([["internal"], "internal"]);
  });

  // The other half of the ruling: a listener of one of the app's cells that
  // throws, as the engine's change sets the cell, keeps the change from no
  // one. The session is handed it all the same; what the listener threw is
  // the engine's `internal` fault, as before.
  it("aChangeReachesTheSessionThoughAListenerOfACellThrows", async () => {
    await pairedAs(DEVICE, await testKey());
    f.on("GET", "/v1/sync", ONE_ITEM());
    const app = makeApp();
    let thrown = 0;
    app.counts.subscribe((counts) => {
      if (counts === null) return;
      thrown += 1;
      throw new Error("a listener's own");
    });
    await app.start(true);
    await settle();
    const session = app.session.get()!;
    // The first page set the counts, whose listener threw; the session has the page's item, counts and all.
    expect(thrown).toBe(1);
    expect([session.stream.displayedIds, session.stored(POLL)?.id, session.counts?.unread]).toEqual([[POLL], POLL, 2]);
    expect(faults).toEqual(["internal"]);
  });

  // The fix wave's ruling R19 (the review's M2). A listener of one of the
  // answer flow's cells that throws, as a tap sets the cell, does not unwind
  // the tap: the answer goes. What it threw is a fault of the page's own,
  // told as the `internal` fault and shown as one, as a change the session
  // rejects is.
  it("aListenerOfTheFlowsCellsThatThrowsIsToldAsTheInternalFaultAndTheAnswerGoes", async () => {
    await pairedAs(DEVICE, await testKey());
    f.on("GET", "/v1/sync", ONE_ITEM());
    f.on("POST", "/v1/items/" + POLL + "/answer", { status: 202, json: { hold_id: "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", due_at: "2026-11-07T22:20:08.000Z",
      op: "answer", target: POLL, answer_id: null, message_id: null, replayed: false, receipt: null } });
    const app = makeApp();
    await app.start(true);
    await settle();
    const session = app.session.get()!;
    expect([app.syncState.get().name, faults, app.connection.get().fault]).toEqual(["live", [], null]);
    let thrown = 0;
    session.flow.strip.subscribe(() => {
      thrown += 1;
      if (thrown === 1) throw new Error("a listener's own");
    });
    const poll = new ItemCopies().show(session.stored(POLL)!);
    expect((await session.flow.answer(poll, "1", null, "screen")).type).toBe("held");
    expect(f.requests.filter((sent) => sent.method === "POST" && sent.path.endsWith("/answer")).length).toBe(1);
    expect([thrown > 0, faults, app.connection.get().fault]).toEqual([true, ["internal"], "internal"]);
    expect([...session.flow.marks.get().sending]).toEqual([POLL]);
  });

  // The fix wave's ruling R3 (the review's S3), through the whole app, with
  // the real engine and the real cache: one page of a catch-up brings a
  // snapshot of the poll that can be read and then an update of it that
  // cannot. The cache marks its copy, and the session, told by the change's
  // `unread`, marks its own: the two agree, and the item takes no answer.
  it("aPageWithASnapshotThenAnUpdateThatCannotBeReadMarksTheSessionsCopyAsTheCaches", async () => {
    await pairedAs(DEVICE, await testKey());
    f.on("GET", "/v1/sync", page({ events: [itemEvent(1050, "c17-poll", { rev: 2 }), itemEvent(1051, "c17-poll", { rev: 3, since: "yesterday" })], next: 1051, head: 1051 }));
    const app = makeApp();
    await app.start(true);
    await settle();
    const session = app.session.get()!;
    expect([(await cache.item(POLL))?.superseded, (await cache.item(POLL))?.rev]).toEqual([true, 2]);
    expect([session.stored(POLL)?.superseded, session.stored(POLL)?.rev]).toEqual([true, 2]);
    expect(session.stream.rows.find((row) => row.id === POLL)?.superseded).toBe(true);
    const posts = f.requests.filter((r) => r.method === "POST" && r.path.startsWith("/v1/items/")).length;
    expect(await session.flow.answer(new ItemCopies().show(session.stored(POLL)!), "1", null, "screen")).toEqual({ type: "refused", line: "Answer in the pane." });
    expect(f.requests.filter((r) => r.method === "POST" && r.path.startsWith("/v1/items/")).length).toBe(posts);
    // The next snapshot that can be read, on the stream, clears both.
    streams[0]!.push(sseOf(itemEvent(1052, "c17-poll", { rev: 4 })));
    await settle();
    expect([(await cache.item(POLL))?.superseded, session.stored(POLL)?.superseded, session.stored(POLL)?.rev]).toEqual([false, false, 4]);
  });

  // A window that restarts under another key (7.8) closes the session of the key it ran under, and opens one for the database's.
  it("aPairingsSessionIsItsOwn", async () => {
    await pairedAs(EARLIER, await testKey());
    f.on("GET", "/v1/sync", ONE_ITEM());
    const app = makeApp();
    await app.start(true);
    await settle();
    const earlier = app.session.get()!;
    // Another window pairs the browser again: at its next showing the page restarts under the database's key.
    await keys.stage(await testKey(), GONE);
    await keys.accepted({ point: GENERATOR_B64URL, flow: GONE }, DEVICE, T0, "239620");
    expect(await commitPairing(db, DEVICE)).toBe("promoted");
    app.setVisible(false);
    app.setVisible(true);
    await settle();
    const later = app.session.get()!;
    expect([later === earlier, app.device.get()?.deviceId]).toEqual([false, DEVICE]);
    const poll = new ItemCopies().show(decodeItem(parseJson(fixture("c17-poll"))));
    expect(await earlier.flow.write({ type: "read" }, poll)).toEqual({ type: "refused", line: "This device was revoked." });
  });
});

// The fleet of a pairing is its session's (C1.6, S13.13): made with the
// pairing and gone with it. A revocation is the app's 403 path, and a pairing
// with another gateway is a pairing that replaces the one in force: both end
// the session, whose close empties its fleet. The app ticks no session, the
// page does, so a tick here is the session's own, handed its time.
describe("FleetAppContractTests.swift", () => {
  const FLEET = "/v1/fleet";
  const fleetReads = (): number => f.requests.filter((sent) => sent.path === FLEET).length;

  it("aRevocationLeavesNoFleet", async () => {
    await pairedAs(DEVICE, await testKey());
    f.on("GET", "/v1/sync", ONE_ITEM());
    f.on("GET", FLEET, { status: 200, json: fleetBody("fleet-full") });
    const app = makeApp();
    await app.start(true);
    await settle();
    const session = app.session.get()!, fleet = session.fleet;
    await fleet.show({ type: "fleet" });
    expect([fleet.isEmpty, fleet.state.get().snapshot?.fleet_rev]).toEqual([false, 12]);
    // hera revokes the device: the stream ends, and the sync after it is refused.
    f.on("GET", "/v1/sync", REVOKED);
    closeStream(streams[0]!);
    await clock.advance(1_000);
    expect([app.phase.get(), app.session.get(), fleet.isEmpty]).toEqual(["unpaired", null, true]);
    // Nothing of the fleet is read afterwards, by a view that is still shown or by a tick.
    const sent = f.requests.length;
    await fleet.refresh();
    session.tick(clock.now() + 30_000);
    await settle();
    expect([f.requests.length, fleet.isEmpty]).toEqual([sent, true]);
  });

  // The fleet's model of the pairing that ended is emptied and let go, a read
  // of it on its way keeps nothing, and the new pairing's model starts empty.
  // And the new model is ticked: the old model's read, held on its way across
  // the pairing, is not the new session's to wait behind.
  it("aPairingWithAnotherGatewayLeavesNoFleetAndTheNewOneIsTicked", async () => {
    const app = await liveAsEarlier();
    // hera's reads of the snapshot, the second of them held on its way.
    const held = gate<Answer>();
    let asked = 0;
    f.on("GET", FLEET, () => {
      asked += 1;
      return asked === 2 ? held.promise : { status: 200, json: fleetBody("fleet-full") };
    });
    const earlier = app.session.get()!, old = earlier.fleet;
    await old.show({ type: "fleet" });
    old.rowsShown([IDS.ares], "list");
    earlier.tick(clock.now() + 30_000);
    await settle();
    expect([old.isEmpty, fleetReads()]).toEqual([false, 2]);                      // the tick's read of the snapshot is held on its way

    await app.offerCode(CODE);
    await toConfirm(app);
    f.on("GET", "/v1/sync", syncBy({ [EARLIER]: ONE_ITEM(), [DEVICE]: page({ events: [itemEvent(2001, "prose-yesno")], next: 2001, head: 2001 }) }));
    await clock.advance(POLL_MS);
    const later = app.session.get()!, fresh = later.fleet;
    expect([app.device.get()?.deviceId, later === earlier, fresh === old]).toEqual([DEVICE, false, false]);
    expect([old.isEmpty, old.state.get().snapshot, old.state.get().reads.size, fresh.isEmpty, fresh.state.get().ticks]).toEqual([true, null, 0, true, 0]);
    held.open({ status: 200, json: fleetBody("fleet-full") });                    // the old model's read comes back
    await settle();
    await fresh.show({ type: "fleet" });
    expect([old.isEmpty, fresh.state.get().snapshot?.fleet_rev, fleetReads()]).toEqual([true, 12, 3]);
    // The new model's own 30 s read, by its session's tick.
    later.tick(clock.now() + 30_000);
    await settle();
    expect([fleetReads(), fresh.state.get().ticks > 0, old.isEmpty, app.session.get() === later]).toEqual([4, true, true, true]);
  });
});
