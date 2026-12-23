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
// What the session of a pairing does is session.test.ts's, and what it does
// with its fleet sessionFleet.test.ts's; here, that the app makes it, feeds
// it and closes it. What the watch of a pairing checks is watch.test.ts's;
// here, that the app makes it, starts it, hands it each change, asks its
// engine's pages from its checkpoint, shows its alarms and stops it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppEnv, InboxApp } from "../../../src/core/app/inboxApp";
import { carried, listedCarried } from "../../../src/core/app/nav";
import { POLL_MS } from "../../../src/core/app/pairingFlow";
import { generateKey } from "../../../src/core/crypto/key";
import type { KeyStore, NewKey } from "../../../src/core/crypto/key";
import { contentDigest, signatureBase, verify } from "../../../src/core/crypto/sign";
import { updateIsReady } from "../../../src/core/health/controls";
import { ItemCopies } from "../../../src/core/item/copies";
import { itemsCouldNotBeRead } from "../../../src/core/lines";
import { STREAM_IDLE_MS } from "../../../src/core/net/stream";
import { AUDIT_PAGE_GAP_MS, faultReport } from "../../../src/core/net/sync";
import type { SyncChange } from "../../../src/core/net/sync";
import type { HerePort } from "../../../src/core/notifyHere";
import type { PushPort } from "../../../src/core/push";
import { autoApproveDrawn } from "../../../src/core/settings/autoApprove";
import { notifyDrawn } from "../../../src/core/settings/notify";
import { chainBroken, chainRewound, newDevice, stranger } from "../../../src/core/security/alarms";
import { START } from "../../../src/core/security/audit";
import { SecurityState } from "../../../src/core/security/state";
import type { Cache } from "../../../src/core/store/cache";
import { DraftStore } from "../../../src/core/store/drafts";
import { Outbox } from "../../../src/core/store/outbox";
import { DEFAULT_SETTINGS, SettingsStore } from "../../../src/core/store/settings";
import { STORES, commitPairing, committed, openDb, requested } from "../../../src/core/store/db";
import { connectionSegment, freshnessSegments, freshnessText } from "../../../src/core/stream/freshness";
import { DecodeError } from "../../../src/core/wire/decode";
import { decodeDevice } from "../../../src/core/wire/device";
import { decodeHealth } from "../../../src/core/wire/health";
import { fromBase64Url } from "../../../src/core/wire/hex";
import { decodeItem } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import type { AuditPage, AuditSummary } from "../../../src/core/wire/sync";
import { formatWireTime, parseWireTime } from "../../../src/core/wire/time";
import { BUNDLE, GONE, keyId, makeApp as appOver, pairedAs as benchPairedAs, setUp as newBench } from "../../support/app";
import type { AppBench } from "../../support/app";
import { TestClock, settle } from "../../support/clock";
import { IDS, fleetBody } from "../../support/fleetSamples";
import { GENERATOR_B64URL, GENERATOR_FINGERPRINT, T0, scalarOneKey } from "../../support/keys";
import { closableTab } from "../../support/locks";
import type { TestLocks } from "../../support/locks";
import { fixture, sha256Hex } from "../../support/node";
import { itemEvent, refusal, sseOf, syncPage } from "../../support/pages";
import { ORIGIN } from "../../support/scriptedFetch";
import type { Answer, ScriptedFetch, SentRequest, StreamScript } from "../../support/scriptedFetch";
import { A1, auditPage, chain, dev } from "../../support/security";

// The one-time code of vector P1.
const CODE = "day6-mTEWr8OgGabwfPAjg";
// The device id hera gives a pairing here, and the one of a pairing made before it.
const DEVICE = "7c1e2b9a40d3";
const EARLIER = "aaaaaaaaaaaa";
const GENERATOR = fromBase64Url(GENERATOR_B64URL)!;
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
// What an engine whose cache is fresh asks first, the open items, which the bench's hera answers with none at a head
// of 0 (net/sync.ts: no replay of the past); the sync that follows it, from that head; and the poll of a pairing that waits.
const OPEN_ITEMS = "/v1/items?state=open";
const FIRST_SYNC = "/v1/sync?after=0&limit=500&audit_after=0&build=" + BUNDLE;
const POLL_SYNC = "/v1/sync?after=0&limit=1&audit_after=0&build=" + BUNDLE;
const DAY_MS = 86_400_000;

// The bench of test/support/app.ts that a test stands on, and its parts by their own names.
let bench: AppBench;
let f: ScriptedFetch;
let clock: TestClock;
// The browser's storage: every connection to it is one tab's or window's.
let factory: IDBFactory;
let db: IDBDatabase;
// The browser's Web Locks: every app a test makes is a tab or a window of it.
let locks: TestLocks;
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
  bench = await newBench();
  ({ f, clock, factory, db, locks, keys, cache, streams, streamOf, mismatches, faults } = bench);
  closed = new Set();
}

// An app over the bench, with `over` in place of its parts: the page as a browser opens it.
function makeApp(over: Partial<AppEnv> = {}): InboxApp {
  const app = appOver(bench, over);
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
function pairedAs(deviceId: string, key: NewKey): Promise<void> {
  return benchPairedAs(bench, deviceId, key);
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

// A page of C2.4 whose audit page is `audit`.
function auditedPage(p: Parameters<typeof syncPage>[0], audit: AuditPage): Answer {
  return { status: 200, json: { ...(syncPage(p) as object), audit } };
}

// A `roster` event of the log (C2.1) at `seq`, as the stream's frame: the device as the roster now holds it.
function rosterFrame(seq: number, device: unknown): string {
  return sseOf({ seq, at: "2026-11-07T22:20:05.000Z", type: "roster", data: device });
}

// The alarms the app holds: each one's id and its line.
function alarmsOf(app: InboxApp): [string, string][] {
  return app.alarms.get().map((alarm) => [alarm.id, alarm.text]);
}

// What the store `audit` keeps under `key`.
function auditKept(key: string): Promise<unknown> {
  return requested(db.transaction("audit").objectStore("audit").get(key));
}

// A change of the engine that carries `p` and nothing else.
function changeOf(p: Partial<SyncChange>): SyncChange {
  return { items: [], snapshots: [], unread: [], messages: [], holds: [], counts: null, health: null, roster: null, fleet: null, audit: null, serverTime: null,
    resynced: false, revoked: false, ...p };
}

// The page every sync is answered with unless a test says otherwise: the sample c17-poll, and the head at its seq.
const ONE_ITEM = (): Answer => page({ events: [itemEvent(1001, "c17-poll")], next: 1001, head: 1001 });

// A promise a test settles when it chooses.
function gate<T>(): { promise: Promise<T>; open: (value: T) => void } {
  let open: (value: T) => void = () => {};
  const promise = new Promise<T>((resolve) => { open = resolve; });
  return { promise, open };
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

// A second window of the browser: an app over a connection of its own to the same database, with `over` in place of its parts.
async function secondWindow(over: Partial<AppEnv> = {}): Promise<InboxApp> {
  return makeApp({ db: await openDb(factory), ...over });
}

// The browser's side of web push in a browser that holds no subscription.
// `calls` is given each call the app and its model of push make of it, in
// order: `current` and `unsubscribe`. The closing of the device's cards is
// not counted here (sessionApp.test.ts holds it).
function pushPortOf(calls: string[]): PushPort {
  return {
    supported: true, ios: false, standalone: false,
    permission: () => "default",
    requestPermission: async () => "default",
    current: async () => { calls.push("current"); return null; },
    subscribe: async () => { throw new Error("no test here subscribes"); },
    unsubscribe: async () => { calls.push("unsubscribe"); },
    closeCards: async () => {},
  };
}

// hera's answer to `GET /v1/push` while the device holds no subscription.
const NO_PUSH: Answer = { status: 200, json: { vapid_public_key: "B" + "A".repeat(86), subscription: null } };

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

  // John's word of 2026-12-14, of the app opened for the first time: it "seemed to read every single item in the entire
  // history from the beginning, one by one, and it took about 30 seconds". hera's log held 91,019 events of fifteen days.
  it("aFirstOpenReadsTheOpenItemsAndWalksNothingOfTheLog", async () => {
    await pairedAs(DEVICE, await testKey());
    f.on("GET", "/v1/items", { status: 200, json: { items: [parseJson(fixture("c17-poll")), parseJson(fixture("prose-yesno"))], head: 91_019 } });
    // A page from 0 would bring the log's oldest events, an item answered long ago among them.
    f.on("GET", "/v1/sync", (sent) => (sent.query.startsWith("after=91019&") ? page({ next: 91_019, head: 91_019 }) : page({ events: [itemEvent(500, "answered")], next: 500, head: 91_019 })));
    const app = makeApp();
    await app.start(true);
    await settle();
    expect(asked()).toEqual([OPEN_ITEMS, "/v1/sync?after=91019&limit=500&audit_after=0&build=" + BUNDLE, "/v1/stream?after=91019"]);
    const session = app.session.get()!;
    expect([app.syncState.get(), [...session.stream.orderedIds].sort(), session.synced.get(), await cache.cursor()]).toEqual([{ name: "live" }, [POLL, YESNO], true, 91_019]);
    // Nothing of the past was handed to the read history, which reads hera's own pages.
    expect(session.history.view.get().days).toEqual([]);
    expect(faults).toEqual([]);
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
    expect([asked(), app.syncState.get()]).toEqual([[OPEN_ITEMS, FIRST_SYNC, "/v1/stream?after=1001"], { name: "live" }]);
    // Back out of the front: the stream is given up, and a frame hera sends after it moves nothing.
    app.setVisible(false);
    expect([streams[0]!.cancelled, app.syncState.get()]).toEqual([true, { name: "hidden" }]);
    streams[0]!.push(sseOf(itemEvent(1002, "prose-yesno")));
    await settle();
    // hera is told that the page left the front (CC-16), and nothing else is asked.
    expect([await cache.cursor(), asked().slice(3)]).toEqual([1001, ["/v1/presence?"]]);
    // A page shown and hidden again before anything went asks nothing of the sync, and says again that it left.
    app.setVisible(true);
    app.setVisible(false);
    await settle();
    expect([asked().slice(3), app.syncState.get(), clock.pending]).toEqual([["/v1/presence?", "/v1/presence?"], { name: "hidden" }, 0]);
    expect(f.requests.slice(3).map((sent) => new TextDecoder().decode(sent.body))).toEqual(Array(2).fill('{"foreground":false,"touched_at":null}'));
  });

  // J224, over the engine itself (core/notifyHere.ts): the page's own notifications are raised for what the live stream brings and, when
  // the round ends, for what a catch-up brings after the page was away; and for nothing its first sync brings. The app hands each pairing's
  // session the port the page's start made.
  it("thePageRaisesANotificationForARowOfTheLiveStreamAndOfACatchUpAndForNoneItsFirstSyncBrings", async () => {
    await pairedAs(DEVICE, await testKey());
    await new SettingsStore(db).write({ ...DEFAULT_SETTINGS, quick_replies: [], notify_here: true });
    const raised: { title: string; body: string; tag: string; data: unknown }[] = [];
    const herePort: HerePort = { supported: true, known: Promise.resolve(), ios: false, permission: () => "granted", requestPermission: async () => "granted", looking: () => false, watch: () => () => undefined,
      show: async (card) => void raised.push(card), closeWhere: async () => undefined, closeTagged: async () => undefined };
    f.on("GET", "/v1/sync", ONE_ITEM());
    const app = makeApp({ herePort });
    await app.start(true);
    await settle();
    const session = app.session.get()!;
    // The row the first sync brought raises nothing.
    expect([app.syncState.get(), session.notify?.view.get(), session.stream.listedItems.map((item) => item.id), raised]).toEqual([{ name: "live" }, "on", [POLL], []]);
    // A frame of the live stream that brings a row raises one, with the row's words, under the item's own tag and route.
    streams[0]!.push(sseOf(itemEvent(1002, "prose-yesno")));
    await settle();
    const came = session.stored(YESNO)!;
    expect(session.stream.listedItems.map((item) => item.id).sort()).toEqual([POLL, YESNO]);
    expect(raised).toEqual([{ title: came.asker.title, body: came.ask, tag: came.tag, data: { path: "/item/" + came.tag, by: "page" } }]);
    // Hidden, the engine gives its stream up (7.4), and the page's listener hears of nothing: shown again, what the engine's sync brings is
    // a catch-up's row, which raises when the round ends, hera heard again (the page is shown and not looked at).
    app.setVisible(false);
    f.on("GET", "/v1/sync", page({ events: [itemEvent(1003, "clio-notice")], next: 1003, head: 1003 }));
    app.setVisible(true);
    await settle();
    expect([app.syncState.get(), session.stream.listedItems.length, raised.map((card) => card.tag)])
      .toEqual([{ name: "live" }, 3, [came.tag, decodeItem(parseJson(fixture("clio-notice"))).tag]]);
    // And a page that is handed no port has no model.
    await setUp();
    await pairedAs(DEVICE, await testKey());
    f.on("GET", "/v1/sync", ONE_ITEM());
    const bare = makeApp();
    await bare.start(true);
    await settle();
    expect(bare.session.get()?.notify).toBeNull();
  });

  // J238 (John, 2026-12-17: "It sounds like it should either be neither selected or one selected, but never both"), over the app's own wiring:
  // a browser that was left with both on, the page's own switch and a subscription of web push, raises no notification of its own while it holds
  // the subscription, and has nothing written for it. The session asks the push model of its pairing, which asks the browser at that moment.
  it("aBrowserLeftWithBothOnRaisesNoNotificationOfItsOwnWhileItHoldsThePushSubscriptionAndHasNothingWritten", async () => {
    await pairedAs(DEVICE, await testKey());
    await new SettingsStore(db).write({ ...DEFAULT_SETTINGS, quick_replies: [], notify_here: true });
    const raised: string[] = [];
    const herePort: HerePort = { supported: true, known: Promise.resolve(), ios: false, permission: () => "granted", requestPermission: async () => "granted", looking: () => false, watch: () => () => undefined,
      show: async (card) => void raised.push(card.tag), closeWhere: async () => undefined, closeTagged: async () => undefined };
    const KEY = "B" + "A".repeat(86), ENDPOINT = "http://127.0.0.1:7446/push/tok";
    let mine: { endpoint: string; p256dh: string; auth: string; serverKey: string } | null = { endpoint: ENDPOINT, p256dh: "p".repeat(87), auth: "a".repeat(22), serverKey: KEY };
    const asked: string[] = [];
    const pushPort: PushPort = { supported: true, ios: false, standalone: false, permission: () => "granted", requestPermission: async () => "granted",
      current: async () => { asked.push("current"); return mine; }, subscribe: async () => { throw new Error("no test here subscribes"); },
      unsubscribe: async () => { asked.push("unsubscribe"); mine = null; }, closeCards: async () => {} };
    const HERS: Answer = { status: 200, json: { vapid_public_key: KEY, subscription: { host: "127.0.0.1", endpoint_sha256: sha256Hex(ENDPOINT), created_at: "2026-11-07T22:20:10.000Z",
      last_ok_at: null, state: "ok" } } };
    f.on("GET", "/v1/push", HERS);
    f.on("PUT", "/v1/push/subscription", HERS);
    f.on("GET", "/v1/sync", ONE_ITEM());
    const app = makeApp({ herePort, pushPort });
    await app.start(true);
    await settle();
    const session = app.session.get()!;
    // Both read on, each by its own model: web push's subscription is registered, and the page's own switch is as the settings have it.
    expect([app.syncState.get(), app.push.get()?.view.get().name, app.push.get()?.holding.get(), session.notify?.view.get()]).toEqual([{ name: "live" }, "on", true, "on"]);
    // A row of the live stream raises nothing: the card is hera's. The browser was asked for it, then.
    const before = asked.length;
    streams[0]!.push(sseOf(itemEvent(1002, "prose-yesno")));
    await settle();
    expect([session.stream.listedItems.map((item) => item.id).sort(), raised, asked.slice(before)]).toEqual([[POLL, YESNO], [], ["current"]]);
    // Nothing was written for it, and nothing ended.
    expect([(await new SettingsStore(db).read())?.notify_here, session.settings.get().notify_here, mine !== null, asked.includes("unsubscribe")]).toEqual([true, true, true, false]);
    // The subscription is ended elsewhere, by another tab's choice: the next row raises the page's own.
    mine = null;
    streams[0]!.push(sseOf(itemEvent(1003, "clio-notice")));
    await settle();
    expect(raised).toEqual([decodeItem(parseJson(fixture("clio-notice"))).tag]);
  });

  // J224 and the design's 7.4 as amended on 2026-12-14: while the page's own notifications are on, a hidden page listens to the stream
  // (net/listen.ts), for its notifications alone. The engine stands hidden as it does today, and its cursor where it stood: shown again,
  // it syncs from there, and its events bring the session what the listener looked at.
  describe("a hidden page whose notifications are on", () => {
    const COUNTS_FRAME = 'event: counts\ndata: {"unread": 2, "blocking": 1, "rest": 1, "badge": 1, "check": 0, "unreachable": {}}\n\n';
    // The browser's notifications, as a test writes them: what stands raised, by tag, every raise in order, and the permission, which a test changes.
    function browser(): { port: HerePort; standing: Map<string, unknown>; raised: string[]; permit: (state: "default" | "granted" | "denied") => void } {
      const standing = new Map<string, unknown>(), raised: string[] = [];
      let permission: "default" | "granted" | "denied" = "granted";
      const port: HerePort = { supported: true, known: Promise.resolve(), ios: false, permission: () => permission, requestPermission: async () => permission, looking: () => false, watch: () => () => undefined,
        show: async (card) => {
          raised.push(card.tag);
          standing.set(card.tag, card);
        },
        closeWhere: async (gone) => {
          // This browser says nothing of what a notification holds: the model is handed the tag alone.
          for (const tag of [...standing.keys()]) if (gone(tag, null)) standing.delete(tag);
        },
        closeTagged: async (tags) => {
          for (const tag of tags) standing.delete(tag);
        } };
      return { port, standing, raised, permit: (state) => { permission = state; } };
    }
    // The page paired, its switch as `on` in the settings, started shown and live on the one poll: what hera was asked so far is three calls.
    // `over` is what a test hands the app in place of a part of the bench's.
    async function liveWith(port: HerePort | null, on: boolean, over: Partial<AppEnv> = {}): Promise<InboxApp> {
      await pairedAs(DEVICE, await testKey());
      await new SettingsStore(db).write({ ...DEFAULT_SETTINGS, quick_replies: [], notify_here: on });
      f.on("GET", "/v1/sync", ONE_ITEM());
      const app = port === null ? makeApp(over) : makeApp({ herePort: port, ...over });
      await app.start(true);
      await settle();
      expect([asked(), app.syncState.get()]).toEqual([[OPEN_ITEMS, FIRST_SYNC, "/v1/stream?after=1001"], { name: "live" }]);
      return app;
    }
    // What hera was asked after those three, in order, a presence report left out.
    const since = (): string[] => asked().slice(3).filter((call) => call !== "/v1/presence?");

    it("itListensToTheStreamFromTheCachesCursorAndTheEngineStandsHiddenWhereItStood", async () => {
      const here = browser();
      const app = await liveWith(here.port, true);
      const session = app.session.get()!;
      app.setVisible(false);
      await settle();
      // The engine has given its stream up, as today, and says hidden; hera is told that he left; and one stream more is asked, from the cursor.
      expect([app.syncState.get(), streams[0]!.cancelled, asked().slice(3).sort(), clock.pending > 0]).toEqual([{ name: "hidden" }, true, ["/v1/presence?", "/v1/stream?after=1001"], true]);
      expect(f.requests.slice(3).filter((sent) => sent.path === "/v1/presence").map((sent) => new TextDecoder().decode(sent.body))).toEqual(['{"foreground":false,"touched_at":null}']);
      // Its replay over, a row comes: one notification. A chat's message and a hold beside it are read by nobody.
      const before = JSON.stringify([session.stream.view.get(), session.changes.get(), app.counts.get(), app.connection.get(), app.unreadable.get()]);
      // Every record of every store, the journal's among them: a hidden page that listens writes to none.
      const kept = async (): Promise<string> => JSON.stringify(await Promise.all(STORES.map(async (name) => {
        const store = db.transaction(name).objectStore(name);
        return [name, await requested(store.getAllKeys()), (await requested(store.getAll())).map((record) => (record instanceof CryptoKey ? "key" : record))];
      })), (_key, value: unknown) => (value instanceof CryptoKey ? "key" : value));
      const stored = await kept();
      streams[1]!.push(COUNTS_FRAME + sseOf(itemEvent(1002, "prose-yesno"))
        + sseOf({ seq: 1003, at: "2026-11-07T22:20:05.000Z", type: "hold", data: { hold_id: "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b" } }));
      await settle();
      const came = decodeItem(parseJson(fixture("prose-yesno")));
      expect([here.raised, [...here.standing.values()]]).toEqual([[came.tag], [{ title: came.asker.title, body: came.ask, tag: came.tag, data: { path: "/item/" + came.tag, by: "page" } }]]);
      // Nothing of it reached the cache, the cursor, the session or the app's cells; and hera was asked nothing more.
      expect([await cache.cursor(), session.stored(YESNO), session.stream.orderedIds, app.syncState.get(), since()]).toEqual([1001, null, [POLL], { name: "hidden" }, ["/v1/stream?after=1001"]]);
      expect(JSON.stringify([session.stream.view.get(), session.changes.get(), app.counts.get(), app.connection.get(), app.unreadable.get()])).toBe(before);
      // It leaves while the page is hidden: its notification is closed. Another comes: one more.
      streams[1]!.push(sseOf(itemEvent(1004, "prose-yesno", { stream: null, state: "answered" })));
      await settle();
      expect([...here.standing.keys()]).toEqual([]);
      streams[1]!.push(sseOf(itemEvent(1005, "clio-notice")));
      await settle();
      const notice = decodeItem(parseJson(fixture("clio-notice")));
      expect([here.raised, [...here.standing.keys()]]).toEqual([[came.tag, notice.tag], [notice.tag]]);
      expect(await kept(), "what the stores hold once the hidden page has listened").toBe(stored);

      // Shown again: the listening ends, and the engine syncs from its own cursor, which never moved, exactly as a page hidden today does.
      // hera's log brings it what the listener looked at, the hold between them, and the session takes it by its one path.
      f.on("GET", "/v1/sync", page({ events: [itemEvent(1002, "prose-yesno"), itemEvent(1004, "prose-yesno", { stream: null, state: "answered" }), itemEvent(1005, "clio-notice")],
        next: 1005, head: 1005 }));
      app.setVisible(true);
      await settle();
      expect([streams[1]!.cancelled, since().slice(1), app.syncState.get(), await cache.cursor()])
        .toEqual([true, ["/v1/sync?after=1001&limit=500&audit_after=0&build=" + BUNDLE, "/v1/stream?after=1005"], { name: "live" }, 1005]);
      expect([[...session.stream.orderedIds].sort(), session.stored(YESNO)?.state]).toEqual([[POLL, notice.id].sort(), "answered"]);
      // Nothing was raised anew for what the sync brought, and the one that stood stands.
      expect([here.raised, [...here.standing.keys()], faults]).toEqual([[came.tag, notice.tag], [notice.tag], []]);
    });

    // John's report of 2026-12-17: "there was no badge on the Inbox tab, but when I clicked the tab, it immediately showed one entry in the
    // Inbox". The number the title and the tab's icon carry is the root's to ask of core (`carried` over `listedCarried`, as
    // src/ui/App.tsx calls them): under a hidden page that listens it is the number of rows the listener has made known (the session's
    // `hiddenListed`), which rises with a row that comes and falls with one that leaves, while the list's own stands at the number of
    // the hiding. Shown again, the engine's own sync brings the rows, and the number is the list's once the engine is heard: over the
    // app's real engine, every number the title is given through the showing is recorded, and it is one number.
    it("theCountOfAHiddenPageFollowsItsListenerAndIsTheListsOwnOnceTheEngineIsHeardAnew", async () => {
      const here = browser();
      const app = await liveWith(here.port, true);
      const session = app.session.get()!;
      const titled = (): { title: string; icon: number } =>
        carried(true, session.shownCounts.get(), listedCarried(session.hiddenListed.get(), session.stream.view.get().listed), false);
      const reads = (): unknown[] => [session.hiddenListed.get(), session.stream.view.get().listed, titled()];
      expect(reads()).toEqual([null, 1, { title: "(1) Inbox", icon: 1 }]);
      app.setVisible(false);
      await settle();
      // Hidden, and nothing has come: the number is the list's.
      expect(reads()).toEqual([null, 1, { title: "(1) Inbox", icon: 1 }]);
      // A row comes, in the replay of the listener's first stream, which raises nothing: the title and the icon count it.
      streams[1]!.push(sseOf(itemEvent(1002, "prose-yesno")));
      await settle();
      expect([here.raised, ...reads()]).toEqual([[], 2, 1, { title: "(2) Inbox", icon: 2 }]);
      // It leaves, and the row the page listed as it was hidden is answered elsewhere: the count falls to none, under the list's own.
      streams[1]!.push(COUNTS_FRAME + sseOf(itemEvent(1003, "prose-yesno", { stream: null, state: "answered" })));
      await settle();
      expect(reads()).toEqual([1, 1, { title: "(1) Inbox", icon: 1 }]);
      streams[1]!.push(sseOf(itemEvent(1004, "c17-poll", { stream: null, state: "answered" })));
      await settle();
      expect(reads()).toEqual([0, 1, { title: "Inbox", icon: 0 }]);
      // Another comes: one row, which is no row of the list the page holds.
      streams[1]!.push(sseOf(itemEvent(1005, "clio-notice")));
      await settle();
      const notice = decodeItem(parseJson(fixture("clio-notice")));
      expect([...reads(), session.stream.orderedIds]).toEqual([1, 1, { title: "(1) Inbox", icon: 1 }, [POLL]]);
      // And the question that left is asked again: two rows, where the list the page holds has the one of its hiding.
      streams[1]!.push(sseOf(itemEvent(1006, "prose-yesno", { rev: 9 })));
      await settle();
      expect(reads()).toEqual([2, 1, { title: "(2) Inbox", icon: 2 }]);

      // Shown again: the engine syncs from its own cursor, and its events bring what the listener looked at. The number the title is
      // given, read at every change of either cell it is made of, is one number from the showing on, and the list's own at its end:
      // never the 1 of the hiding, which the list's own number is until the sync's page has come.
      const given: number[] = [];
      const ends = [session.hiddenListed.subscribe(() => void given.push(titled().icon)), session.stream.view.subscribe(() => void given.push(titled().icon))];
      f.on("GET", "/v1/sync", page({ events: [itemEvent(1002, "prose-yesno"), itemEvent(1003, "prose-yesno", { stream: null, state: "answered" }),
        itemEvent(1004, "c17-poll", { stream: null, state: "answered" }), itemEvent(1005, "clio-notice"), itemEvent(1006, "prose-yesno", { rev: 9 })], next: 1006, head: 1006 }));
      app.setVisible(true);
      await settle();
      expect([app.syncState.get(), ...reads(), [...session.stream.orderedIds].sort()]).toEqual([{ name: "live" }, null, 2, { title: "(2) Inbox", icon: 2 }, [YESNO, notice.id].sort()]);
      expect([given.length > 0, [...new Set(given)]]).toEqual([true, [2]]);
      for (const end of ends) end();
      // Live, the list's own number is the one carried: a row that comes is counted by it.
      streams.at(-1)!.push(sseOf(itemEvent(1007, "c17-poll", { rev: 9 })));
      await settle();
      expect([...reads(), faults]).toEqual([null, 3, { title: "(3) Inbox", icon: 3 }, []]);
    });

    // A background tab's stream is asked anew often. What the next stream replays, the rows of the gap, raises once its replay is over
    // (the lead's word of 2026-12-14: a row missed in a gap of two seconds is a hole).
    it("aListenersStreamThatEndsIsAskedAgainAndTheRowsOfTheGapRaiseWhenItsReplayIsOver", async () => {
      const here = browser();
      const app = await liveWith(here.port, true);
      app.setVisible(false);
      await settle();
      // The replay of its first stream raises nothing, then or when it is over: the page meets those rows as known when it is shown.
      streams[1]!.push(sseOf(itemEvent(1002, "clio-notice")) + COUNTS_FRAME);
      await settle();
      expect(here.raised).toEqual([]);
      streams[1]!.end();
      await settle();
      await clock.advance(1_000);
      expect(since()).toEqual(["/v1/stream?after=1001", "/v1/stream?after=1002"]);
      // The next stream's replay is the gap's: its row raises once the replay is over.
      streams[2]!.push(sseOf(itemEvent(1003, "prose-yesno")));
      await settle();
      expect(here.raised).toEqual([]);
      streams[2]!.push(COUNTS_FRAME);
      await settle();
      expect([here.raised, app.syncState.get(), await cache.cursor()]).toEqual([[decodeItem(parseJson(fixture("prose-yesno"))).tag], { name: "hidden" }, 1001]);
    });

    // Condition 3: with the switch off, with the permission not granted, and with no port at all, hidden is what it is today: the one
    // report of his leaving, and nothing else, however long.
    it("withTheSwitchOffOrThePermissionNotGrantedAHiddenPageAsksHeraNothingAsToday", async () => {
      for (const [name, on, permission] of [["the switch off", false, "granted"], ["the permission withdrawn", true, "denied"], ["the permission never given", true, "default"],
        ["no port", true, null]] as const) {
        await setUp();
        const here = browser();
        const app = await liveWith(permission === null ? null : here.port, on);
        // Withdrawn in the browser since the page was loaded: it is read as the page goes hidden, not only at his press.
        if (permission !== null) here.permit(permission);
        app.setVisible(false);
        await settle();
        await clock.advance(120_000);
        expect([asked().slice(3), app.syncState.get(), streams.length, clock.pending], name).toEqual([["/v1/presence?"], { name: "hidden" }, 1, 0]);
        expect(app.session.get()?.notify?.view.get() ?? null, name).toBe(permission === null ? null : on && permission === "denied" ? "blocked" : "off");
        // Nothing listens, so the session has no count of its own: the title and the tab's icon carry the list's number, as they did
        // (John's report of 2026-12-17; a tab that holds no stream in the background counts nothing there).
        expect([app.session.get()?.hiddenListed.get(), app.session.get()?.stream.view.get().listed], name).toEqual([null, 1]);
        app.setVisible(true);
        await settle();
        expect([since(), app.syncState.get()], name).toEqual([["/v1/sync?after=1001&limit=500&audit_after=0&build=" + BUNDLE, "/v1/stream?after=1001"], { name: "live" }]);
      }
    });

    it("theListeningFollowsTheSwitchWhileThePageIsHiddenAndEndsAsThePageIsUnloaded", async () => {
      const here = browser();
      const app = await liveWith(here.port, true);
      const session = app.session.get()!;
      app.setVisible(false);
      await settle();
      expect([since(), streams[1]!.cancelled]).toEqual([["/v1/stream?after=1001"], false]);
      // Turned off, as another tab of the browser may turn it: the stream is given up, and nothing more is asked.
      await session.notify!.turnOff();
      await settle();
      await clock.advance(60_000);
      expect([streams[1]!.cancelled, since(), clock.pending]).toEqual([true, ["/v1/stream?after=1001"], 0]);
      // Turned on again while hidden, as in another tab: it does NOT begin to listen in the middle of its hiding (the review of
      // 2026-12-15). The shared cache's cursor may have been moved by that tab's engine since this page's rows were last said, and a row
      // that came between would be raised as new. It listens from its next hiding.
      await session.saveSettings({ ...session.settings.get(), notify_here: true });
      await settle();
      await clock.advance(60_000);
      expect([session.notify?.view.get(), since(), clock.pending]).toEqual(["on", ["/v1/stream?after=1001"], 0]);
      app.setVisible(true);
      await settle();
      const shown = since().length;
      app.setVisible(false);
      await settle();
      expect([since().slice(shown), streams.at(-1)!.cancelled]).toEqual([["/v1/stream?after=1001"], false]);
      // The page is on its way out: the unload would cut the request, so it is given up first, and none is begun.
      const listening = streams.at(-1)!, calls = since().length;
      app.leaving();
      await settle();
      await clock.advance(60_000);
      expect([listening.cancelled, since().length, clock.pending]).toEqual([true, calls, 0]);
      // A page whose pairing ends while it listens gives the stream up with the rest: here its database is taken by a later build's tab.
      app.setVisible(true);
      await settle();
      app.setVisible(false);
      await settle();
      const last = streams.at(-1)!;
      expect(last.cancelled).toBe(false);
      factory.open("inbox", 9_999);
      await settle();
      expect([last.cancelled, app.session.get()]).toEqual([true, null]);
    });

    it("aPageThatOpensHiddenListensWithoutASyncAndRaisesNothingForWhatItsStreamReplays", async () => {
      await pairedAs(DEVICE, await testKey());
      await new SettingsStore(db).write({ ...DEFAULT_SETTINGS, quick_replies: [], notify_here: true });
      const here = browser();
      f.on("GET", "/v1/sync", ONE_ITEM());
      // On a cache no sync has filled it listens to nothing: hera would answer the cursor 0 with her whole log.
      const fresh = makeApp({ herePort: here.port });
      await fresh.start(false);
      await settle();
      expect([fresh.syncState.get(), asked(), clock.pending]).toEqual([{ name: "hidden" }, [], 0]);
      // On the cache of an earlier visit, which holds the poll, it listens from that cache's cursor.
      await setUp();
      await pairedAs(DEVICE, await testKey());
      await new SettingsStore(db).write({ ...DEFAULT_SETTINGS, quick_replies: [], notify_here: true });
      await plantCache(T0 - 60_000);
      const app = makeApp({ herePort: here.port });
      await app.start(false);
      await settle();
      expect([app.syncState.get(), asked(), app.session.get()?.stream.orderedIds]).toEqual([{ name: "hidden" }, ["/v1/stream?after=1001"], [POLL]]);
      // What the stream replays is what a sync would find: nothing is raised for it. What comes after its counts is live.
      streams[0]!.push(sseOf(itemEvent(1002, "prose-yesno")) + COUNTS_FRAME);
      await settle();
      expect(here.raised).toEqual([]);
      streams[0]!.push(sseOf(itemEvent(1003, "clio-notice")));
      await settle();
      expect(here.raised).toEqual([decodeItem(parseJson(fixture("clio-notice"))).tag]);
      expect([await cache.cursor(), app.session.get()?.stream.orderedIds]).toEqual([1001, [POLL]]);
    });

    // The review of 2026-12-15, its finding 4: the permission is read as the page goes hidden and at his press. Withdrawn in the browser
    // while the page listens, it is read again at the next item the stream brings: nothing is raised, the switch reads blocked, and the
    // stream, which was open for the notifications alone, is given up then and not at the next hiding.
    it("aPermissionWithdrawnWhileItListensEndsTheListeningAtTheNextItemAndRaisesNothing", async () => {
      const here = browser();
      const app = await liveWith(here.port, true);
      const session = app.session.get()!;
      app.setVisible(false);
      await settle();
      streams[1]!.push(COUNTS_FRAME + sseOf(itemEvent(1002, "prose-yesno")));
      await settle();
      const came = decodeItem(parseJson(fixture("prose-yesno")));
      expect([here.raised, session.notify?.view.get(), streams[1]!.cancelled]).toEqual([[came.tag], "on", false]);
      here.permit("denied");
      streams[1]!.push(sseOf(itemEvent(1003, "clio-notice")));
      await settle();
      await clock.advance(120_000);
      expect([here.raised, session.notify?.view.get(), streams[1]!.cancelled, since(), clock.pending]).toEqual([[came.tag], "blocked", true, ["/v1/stream?after=1001"], 0]);
      // Shown again, it is the page it is today; given back in the browser, the next hiding listens again.
      f.on("GET", "/v1/sync", page({ events: [itemEvent(1002, "prose-yesno"), itemEvent(1003, "clio-notice")], next: 1003, head: 1003 }));
      app.setVisible(true);
      await settle();
      expect([app.syncState.get(), here.raised, faults]).toEqual([{ name: "live" }, [came.tag], []]);
      here.permit("granted");
      const calls = since().length;
      app.setVisible(false);
      await settle();
      expect([since().slice(calls), session.notify?.view.get()]).toEqual([["/v1/stream?after=1003"], "on"]);
    });

    // The review's missing case of order: as the page is shown the listener's stream is given up BEFORE the engine is told of the
    // showing, so that the engine's first word, and the sync it asks, never stand beside a stream of the listener's that still tells
    // rows. The order is read at the engine's first word of the showing. What follows from the listening's end is held beside it: the
    // engine's sync is a catch-up to the notifier, even where the listener's first stream had not ended its replay, whose round raises
    // nothing, and five rows the listener never saw raise ONE card of their count.
    it("shownAgainTheListeningIsEndedBeforeTheEngineIsToldSoThatItsSyncIsACatchUp", async () => {
      const here = browser();
      const app = await liveWith(here.port, true);
      app.setVisible(false);
      await settle();
      expect(streams[1]!.cancelled).toBe(false);
      const order: string[] = [];
      // The engine's first word of the showing, said as it is told of it, and its request, which follows.
      const unsubscribe = app.syncState.subscribe((state) => void order.push("the engine says " + state.name + " with the listener's stream " + (streams[1]!.cancelled ? "given up" : "open")));
      f.on("GET", "/v1/sync", () => {
        order.push("the sync is asked with the listener's stream " + (streams[1]!.cancelled ? "given up" : "open"));
        return page({ events: [1, 2, 3, 4, 5].map((n) => itemEvent(1001 + n, "prose-yesno", { id: "qna:4a5b6c7d8e0" + n, tag: "4a5b6c7d8e9f000" + n })), next: 1006, head: 1006 });
      });
      app.setVisible(true);
      order.push("shown, the listener's stream is " + (streams[1]!.cancelled ? "given up" : "open"));
      // An item that comes in the very moment of the showing, on the stream the listener had: a stopped listener tells none of it.
      streams[1]!.push(sseOf(itemEvent(1002, "clio-notice")));
      await settle();
      unsubscribe();
      expect(order.slice(0, 3)).toEqual(["the engine says syncing with the listener's stream given up", "shown, the listener's stream is given up",
        "the sync is asked with the listener's stream given up"]);
      expect([here.raised, [...here.standing.values()], app.syncState.get(), app.session.get()?.stream.orderedIds.length, faults]).toEqual([["inbox-caught-up"],
        [{ title: "Agent inbox", body: "5 new items are waiting", tag: "inbox-caught-up", data: { path: "/stream", by: "page" } }], { name: "live" }, 6, []]);
    });

    // Audit 48, finding 1. A listening that threw is over, and the listener reads as one that does not listen (audit 47, finding 5):
    // so the showing that follows found no listening to end, told the session of none, and where the throw came before hera was first
    // heard by the listener, in the round that raises nothing, the sync of that showing gathered nothing either: the rows that came
    // while nothing listened raised no card. Here the page's timer throws as the listener sets its 45 s, at the asking of its first
    // stream and at a chunk of a stream that is live. Either way the throw is told once, hera is asked no stream more for that
    // hiding, and five rows that the sync of the next showing brings raise ONE card of their count; and the hiding after that listens anew.
    it("aListeningThatThrewLeavesTheSyncOfTheNextShowingACatchUp", async () => {
      for (const moment of ["before hera was heard", "once hera was heard"] as const) {
        await setUp();
        const here = browser();
        // The page's timer throws once, at the next 45 s that are set after `breaks`: the stream reader's own (net/stream.ts).
        let breaks = false, threw = 0;
        const app = await liveWith(here.port, true, { setTimeout: (run, ms) => {
          if (breaks && ms === STREAM_IDLE_MS) {
            breaks = false;
            threw += 1;
            throw new Error("the page's timer is gone");
          }
          return clock.setTimeout(run, ms);
        } });
        if (moment === "before hera was heard") breaks = true;
        app.setVisible(false);
        await settle();
        if (moment === "once hera was heard") {
          // Its first stream's replay is over, and a row of the live stream raises at once; then the timer throws at the next chunk.
          streams[1]!.push(COUNTS_FRAME + sseOf(itemEvent(1002, "clio-notice")));
          await settle();
          expect([here.raised, threw, faults], moment).toEqual([[decodeItem(parseJson(fixture("clio-notice"))).tag], 0, []]);
          breaks = true;
          streams[1]!.push(": hera is here\n\n");
          await settle();
        }
        const heard = here.raised.length, asking = since().length;
        // The listening is over, and told once; nothing more is asked of hera for the rest of that hiding.
        expect([threw, faults, since(), app.syncState.get()], moment).toEqual([1, ["internal"], moment === "before hera was heard" ? [] : ["/v1/stream?after=1001"], { name: "hidden" }]);
        await clock.advance(120_000);
        expect([since().length, faults.length, here.raised.length], moment).toEqual([asking, 1, heard]);
        // Shown again: what the engine's sync brings is a catch-up's, though no listening was left for the showing to end.
        // hera's log holds the row the listener looked at, where it looked at one, and five it never saw.
        const seen = moment === "once hera was heard" ? [itemEvent(1002, "clio-notice")] : [];
        f.on("GET", "/v1/sync", page({ events: [...seen, ...[1, 2, 3, 4, 5].map((n) => itemEvent(1002 + n, "prose-yesno", { id: "qna:4a5b6c7d8e0" + n, tag: "4a5b6c7d8e9f000" + n }))], next: 1007, head: 1007 }));
        app.setVisible(true);
        await settle();
        expect([here.raised.slice(heard), here.standing.get("inbox-caught-up"), app.syncState.get(), faults], moment).toEqual([["inbox-caught-up"],
          { title: "Agent inbox", body: "5 new items are waiting", tag: "inbox-caught-up", data: { path: "/stream", by: "page" } }, { name: "live" }, ["internal"]]);
        // And the next hiding begins another listening, from the cursor the cache now holds.
        const streamsAsked = streams.length;
        app.setVisible(false);
        await settle();
        expect([streams.length - streamsAsked, since().at(-1), streams.at(-1)!.cancelled, faults], moment).toEqual([1, "/v1/stream?after=1007", false, ["internal"]]);
      }
    });

    // The review's missing case: hidden, shown and hidden again with nothing between. One stream of the listener's is open at the end,
    // every other is given up, and a row is raised once.
    it("hiddenShownAndHiddenAgainAtOnceItListensOnOneStreamAndRaisesARowOnce", async () => {
      const here = browser();
      const app = await liveWith(here.port, true);
      const came = decodeItem(parseJson(fixture("prose-yesno")));
      for (const settled of [false, true]) {
        const from = streams.length;
        app.setVisible(false);
        if (settled) await settle();
        app.setVisible(true);
        if (settled) await settle();
        app.setVisible(false);
        await settle();
        await clock.advance(5_000);
        const open = streams.slice(from).filter((body) => !body.cancelled);
        expect([open.length, app.syncState.get()], settled ? "settled between" : "at once").toEqual([1, { name: "hidden" }]);
        // Every open stream is told the row, were there more than one: it is raised once.
        const before = here.raised.length;
        for (const body of open) body.push(COUNTS_FRAME + sseOf(itemEvent(settled ? 1004 : 1002, "prose-yesno", { rev: settled ? 4 : 2 })));
        await settle();
        expect(here.raised.slice(before), settled ? "settled between" : "at once").toEqual([came.tag]);
        // It leaves again, so that the next round's is a row anew; and the page is shown, its sync finding the same.
        for (const body of open) body.push(sseOf(itemEvent(settled ? 1005 : 1003, "prose-yesno", { stream: null, state: "answered" })));
        await settle();
        expect([...here.standing.keys()]).toEqual([]);
        const head = settled ? 1005 : 1003;
        f.on("GET", "/v1/sync", page({ events: [itemEvent(head, "prose-yesno", { stream: null, state: "answered" })], next: head, head }));
        app.setVisible(true);
        await settle();
        expect([app.syncState.get(), streams.slice(from).filter((body) => !body.cancelled).length, faults]).toEqual([{ name: "live" }, 1, []]);
      }
      expect(here.raised).toEqual([came.tag, came.tag]);
    });

    // The review's missing case: hera refuses the listener's stream with a 401 or a 429. It is asked again at the delays that climb to
    // the bound of thirty seconds (the review's finding 6, which stands), nothing is raised, and hera is asked nothing else: no sync, no
    // pairing call, and the pairing stands.
    it("a401AndA429FromTheListenersStreamAreAskedAgainAtTheBoundAndNothingElseIsAsked", async () => {
      for (const refused of [{ status: 401, json: refusal("bad_signature", "The request's signature was not taken.") },
        { status: 429, json: { error: { code: "rate_limited", reason: "Too many requests: wait 60 s.", args: {}, retry_after_s: 60 } } }]) {
        await setUp();
        const here = browser();
        const app = await liveWith(here.port, true);
        f.on("GET", "/v1/stream", refused);
        app.setVisible(false);
        await settle();
        for (const wait of [1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000, 30_000]) await clock.advance(wait);
        expect(since(), String(refused.status)).toEqual(new Array(9).fill("/v1/stream?after=1001"));
        await clock.advance(29_999);
        expect(since(), String(refused.status)).toHaveLength(9);
        await clock.advance(1);
        expect(since(), String(refused.status)).toHaveLength(10);
        expect([here.raised, app.phase.get(), app.syncState.get(), app.session.get()?.notify?.view.get(), faults], String(refused.status)).toEqual([[], "paired", { name: "hidden" }, "on", []]);
      }
    });

    // CC-206 (audit 51, finding 2). The count of a hidden tab (CC-204) stood on the listener, and the listener on `notify_here`; choosing
    // `Always, by web push` turns `notify_here` off, so under that choice nothing listened, and the title and the tab's icon carried the
    // number of the hiding: John's report of 2026-12-17 again ("there was no badge on the Inbox tab, but when I clicked the tab, it
    // immediately showed one entry"). A hidden page listens while either choice but `Off` holds: under web push, where the browser says
    // as the page goes hidden that it holds a subscription, for its count alone. It raises no card of its own (J238's never-both).
    describe("and one whose choice is web push listens for its count alone (CC-206)", () => {
      const KEY = "B" + "A".repeat(86), ENDPOINT = "http://127.0.0.1:7446/push/tok";
      const SUB = { endpoint: ENDPOINT, p256dh: "p".repeat(87), auth: "a".repeat(22), serverKey: KEY };
      const HERS: Answer = { status: 200, json: { vapid_public_key: KEY, subscription: { host: "127.0.0.1", endpoint_sha256: sha256Hex(ENDPOINT), created_at: "2026-11-07T22:20:10.000Z",
        last_ok_at: null, state: "ok" } } };
      const NO_ROW: Answer = { status: 200, json: { vapid_public_key: KEY, subscription: null } };
      type Held = typeof SUB | null;
      // The browser's side of web push, as a test writes it: what it holds, how often it was asked, what its next answer rejects with, and
      // a gate a test may put before its next answer, which is then of what the browser held as it was asked.
      function pushBrowser(mine: Held): { port: PushPort; says: { mine: Held; asked: number; fails: Error | null; waits: Promise<void> | null } } {
        const says: { mine: Held; asked: number; fails: Error | null; waits: Promise<void> | null } = { mine, asked: 0, fails: null, waits: null };
        const port: PushPort = { supported: true, ios: false, standalone: false, permission: () => "granted", requestPermission: async () => "granted",
          current: async () => {
            says.asked += 1;
            const failed = says.fails, waits = says.waits, held = says.mine;
            says.fails = null;
            says.waits = null;
            if (waits !== null) await waits;
            if (failed !== null) throw failed;
            return held;
          },
          subscribe: async () => { throw new Error("no test here subscribes"); },
          unsubscribe: async () => { says.mine = null; }, closeCards: async () => {} };
        return { port, says };
      }
      // The page paired, `notify_here` as `on`, started shown and live on the one poll, its push opened by that sync on what the browser holds.
      async function liveUnder(here: HerePort, on: boolean, push: ReturnType<typeof pushBrowser>): Promise<InboxApp> {
        await pairedAs(DEVICE, await testKey());
        await new SettingsStore(db).write({ ...DEFAULT_SETTINGS, quick_replies: [], notify_here: on });
        f.on("GET", "/v1/push", push.says.mine === null ? NO_ROW : HERS);
        f.on("PUT", "/v1/push/subscription", HERS);
        f.on("GET", "/v1/sync", ONE_ITEM());
        const app = makeApp({ herePort: here, pushPort: push.port });
        await app.start(true);
        await settle();
        expect([app.syncState.get(), app.push.get()?.view.get().name, app.session.get()?.notify?.view.get()]).toEqual([{ name: "live" }, push.says.mine === null ? "off" : "on", on ? "on" : "off"]);
        return app;
      }
      // The streams hera was asked for, the engine's and the listener's, in order.
      const streamsAsked = (): string[] => asked().filter((call) => call.startsWith("/v1/stream?"));
      // What the title and the tab's icon are given, as the root asks core for it.
      const titled = (app: InboxApp): unknown[] => {
        const session = app.session.get()!;
        return [session.hiddenListed.get(), session.stream.view.get().listed, carried(true, session.shownCounts.get(), listedCarried(session.hiddenListed.get(), session.stream.view.get().listed), false)];
      };

      it("itListensThoughThePagesOwnAreOffAndItsTitleCountsWhatComesAndItRaisesNothing", async () => {
        const here = browser(), push = pushBrowser(SUB);
        const app = await liveUnder(here.port, false, push);
        const asks = push.says.asked;
        app.setVisible(false);
        await settle();
        // The browser was asked, once, as the page went hidden, and holds a subscription: one stream more, from the cursor.
        expect([push.says.asked - asks, streamsAsked()]).toEqual([1, ["/v1/stream?after=1001", "/v1/stream?after=1001"]]);
        expect([streams[0]!.cancelled, streams[1]!.cancelled, app.syncState.get()]).toEqual([true, false, { name: "hidden" }]);
        expect(titled(app)).toEqual([null, 1, { title: "(1) Inbox", icon: 1 }]);
        // A question arrives while the tab is in the background, live, its stream's replay over: the count rises, and no card is the page's.
        streams[1]!.push(COUNTS_FRAME + sseOf(itemEvent(1002, "prose-yesno")));
        await settle();
        expect([titled(app), here.raised, [...here.standing.keys()], app.session.get()?.notify?.view.get()]).toEqual([[2, 1, { title: "(2) Inbox", icon: 2 }], [], [], "off"]);
        // It is answered elsewhere: the count falls. Another comes: it rises. Nothing of it is the page's to raise.
        streams[1]!.push(sseOf(itemEvent(1003, "prose-yesno", { stream: null, state: "answered" })));
        await settle();
        expect(titled(app)).toEqual([1, 1, { title: "(1) Inbox", icon: 1 }]);
        streams[1]!.push(sseOf(itemEvent(1004, "clio-notice")));
        await settle();
        expect([titled(app), here.raised]).toEqual([[2, 1, { title: "(2) Inbox", icon: 2 }], []]);
        // Shown again: the listening ends, the engine's sync brings the rows, and the number is the list's own.
        f.on("GET", "/v1/sync", page({ events: [itemEvent(1002, "prose-yesno"), itemEvent(1003, "prose-yesno", { stream: null, state: "answered" }), itemEvent(1004, "clio-notice")],
          next: 1004, head: 1004 }));
        app.setVisible(true);
        await settle();
        expect([streams[1]!.cancelled, app.syncState.get(), titled(app), here.raised, faults]).toEqual([true, { name: "live" }, [null, 2, { title: "(2) Inbox", icon: 2 }], [], []]);
        // Nothing was written for it: the switch is off, as the choice of web push left it.
        expect([(await new SettingsStore(db).read())?.notify_here, push.says.mine !== null]).toEqual([false, true]);
      });

      it("underOffNothingListensThoughTheBrowserIsAskedAndHeraIsAskedNothing", async () => {
        const here = browser(), push = pushBrowser(null);
        const app = await liveUnder(here.port, false, push);
        const asks = push.says.asked, calls = asked().length;
        app.setVisible(false);
        await settle();
        await clock.advance(120_000);
        // The browser said that it holds none: no stream, no timer, and the one report of his leaving.
        expect([push.says.asked - asks, asked().slice(calls), streams.length, clock.pending, titled(app)]).toEqual([1, ["/v1/presence?"], 1, 0, [null, 1, { title: "(1) Inbox", icon: 1 }]]);
        // The switch turned on and off again in another tab, in the middle of this hiding: a page that does not listen begins nothing
        // then, whatever the browser holds, so the browser is not asked.
        const session = app.session.get()!;
        await session.saveSettings({ ...session.settings.get(), notify_here: true });
        await session.saveSettings({ ...session.settings.get(), notify_here: false });
        await settle();
        expect([push.says.asked - asks, streams.length, session.notify?.view.get()]).toEqual([1, 1, "off"]);
        // And at each hiding it is asked anew: a subscription made since, in another tab, is found at the next.
        app.setVisible(true);
        await settle();
        push.says.mine = SUB;
        app.setVisible(false);
        await settle();
        expect([push.says.asked - asks, streamsAsked().length, streams.at(-1)!.cancelled]).toEqual([2, 3, false]);
      });

      // A browser that was left with both on: it listens as one whose own are on, at once and with nothing asked for that, and counts; and
      // the card of a row that comes is hera's, the notifier having asked the browser before it would raise.
      it("aBrowserLeftWithBothOnListensAndCountsAndRaisesNothing", async () => {
        const here = browser(), push = pushBrowser(SUB);
        const app = await liveUnder(here.port, true, push);
        const asks = push.says.asked;
        app.setVisible(false);
        await settle();
        expect([streamsAsked().length, streams[1]!.cancelled, push.says.asked - asks]).toEqual([2, false, 0]);
        streams[1]!.push(COUNTS_FRAME + sseOf(itemEvent(1002, "prose-yesno")));
        await settle();
        expect([titled(app), here.raised, push.says.asked - asks]).toEqual([[2, 1, { title: "(2) Inbox", icon: 2 }], [], 1]);
      });

      it("aPageThatOpensHiddenListensFromItsCachesCursorOnceTheBrowserHasSaidThatItHoldsOne", async () => {
        await pairedAs(DEVICE, await testKey());
        await plantCache(T0 - 60_000);
        const here = browser(), push = pushBrowser(SUB);
        const app = makeApp({ herePort: here.port, pushPort: push.port });
        await app.start(false);
        await settle();
        // No sync, and nothing asked of hera for web push: the browser alone was asked.
        expect([app.syncState.get(), asked(), push.says.asked, app.push.get()?.view.get().name]).toEqual([{ name: "hidden" }, ["/v1/stream?after=1001"], 1, "off"]);
        streams[0]!.push(COUNTS_FRAME + sseOf(itemEvent(1002, "prose-yesno")));
        await settle();
        expect([titled(app), here.raised]).toEqual([[2, 1, { title: "(2) Inbox", icon: 2 }], []]);
      });

      it("anAnswerThatComesOnceThePageIsShownAgainBeginsNothing", async () => {
        const here = browser(), push = pushBrowser(SUB);
        const app = await liveUnder(here.port, false, push);
        let answer: () => void = () => undefined;
        push.says.waits = new Promise<void>((resolve) => { answer = resolve; });
        app.setVisible(false);
        await settle();
        expect(streamsAsked()).toHaveLength(1);
        // He comes back before the browser has answered: the engine's own sync and stream say everything from here.
        app.setVisible(true);
        await settle();
        const open = streamsAsked().length;
        answer();
        await settle();
        await clock.advance(5_000);
        expect([streamsAsked().length, app.syncState.get(), streams.filter((body) => !body.cancelled).length, faults]).toEqual([open, { name: "live" }, 1, []]);
        // And an answer that a later hiding's own has overtaken: asked while the browser held a subscription, which another tab ended
        // before the page was hidden again. This hiding's answer is no, and the late yes of the hiding before it begins nothing.
        push.says.waits = new Promise<void>((resolve) => { answer = resolve; });
        app.setVisible(false);
        await settle();
        app.setVisible(true);
        await settle();
        const shown = streamsAsked().length, asks = push.says.asked;
        push.says.mine = null;
        app.setVisible(false);
        await settle();
        expect([push.says.asked - asks, streamsAsked().length - shown]).toEqual([1, 0]);
        answer();
        await settle();
        await clock.advance(5_000);
        expect([streamsAsked().length - shown, streams.filter((body) => !body.cancelled).length, app.syncState.get(), faults]).toEqual([0, 0, { name: "hidden" }, []]);
      });

      // The choice is moved in another tab while this one is hidden and listens: the settings' record tells it, and it asks the browser
      // before it would give its stream up.
      it("aChoiceMovedInAnotherTabWhileItListensIsFollowedByWhatTheBrowserThenHolds", async () => {
        // From the page's own to web push: the subscription is made first, the switch turned off after it. It listens on, for its count.
        const here = browser(), push = pushBrowser(null);
        const app = await liveUnder(here.port, true, push);
        const session = app.session.get()!;
        app.setVisible(false);
        await settle();
        expect([streamsAsked().length, streams[1]!.cancelled]).toEqual([2, false]);
        push.says.mine = SUB;
        await session.saveSettings({ ...session.settings.get(), notify_here: false });
        await settle();
        expect([session.notify?.view.get(), streams[1]!.cancelled, streamsAsked().length]).toEqual(["off", false, 2]);
        streams[1]!.push(COUNTS_FRAME + sseOf(itemEvent(1002, "prose-yesno")));
        await settle();
        expect([titled(app), here.raised]).toEqual([[2, 1, { title: "(2) Inbox", icon: 2 }], []]);
        // From the page's own to Off: the browser holds none, and the stream is given up.
        await setUp();
        const other = browser(), none = pushBrowser(null);
        const second = await liveUnder(other.port, true, none);
        second.setVisible(false);
        await settle();
        expect(streams[1]!.cancelled).toBe(false);
        await second.session.get()!.saveSettings({ ...second.session.get()!.settings.get(), notify_here: false });
        await settle();
        await clock.advance(60_000);
        expect([streams[1]!.cancelled, streamsAsked().length, clock.pending]).toEqual([true, 2, 0]);
      });

      // Audit 51, finding 5: the question is asked before every card the page raises and at every hiding. One rejection of it marked
      // web push `unsupported` until the page was loaded again. Now it is no for that one question: the page raises that one card, since
      // a possible double beats silence, and the next card, the next hiding and Settings are as they were.
      it("aQuestionTheBrowserRejectsOnceIsNoForThatOnceAndWebPushStandsAsItWas", async () => {
        const here = browser(), push = pushBrowser(SUB);
        const app = await liveUnder(here.port, true, push);
        const session = app.session.get()!, model = app.push.get()!;
        const came = decodeItem(parseJson(fixture("prose-yesno"))), notice = decodeItem(parseJson(fixture("clio-notice")));
        // The question of this one row is rejected: the page raises its own card for it.
        push.says.fails = new Error("Error retrieving push subscription.");
        streams[0]!.push(sseOf(itemEvent(1002, "prose-yesno")));
        await settle();
        expect([here.raised, model.view.get().name, model.holding.get(), faults]).toEqual([[came.tag], "on", true, []]);
        // The later notification is hera's again: the browser is asked, holds one, and the page raises nothing.
        streams[0]!.push(sseOf(itemEvent(1003, "clio-notice")));
        await settle();
        expect([here.raised, session.stream.listedItems.map((item) => item.tag).includes(notice.tag)]).toEqual([[came.tag], true]);
        // Settings offers web push still, chosen, and an open of it reads hera as ever.
        await app.openPush();
        const drawn = notifyDrawn({ view: model.view.get(), line: model.line.get(), busy: model.busy.get(), holding: model.holding.get() }, session.notify!.view.get(), false)!;
        expect([drawn.chosen, drawn.options.map((option) => [option.choice, option.disabled]), drawn.none]).toEqual(["always", [["off", false], ["open", false], ["always", false]], null]);
        // A hiding whose question is rejected listens all the same here, the page's own being on; with them off, it does not for that
        // hiding, and does at the next.
        await session.saveSettings({ ...session.settings.get(), notify_here: false });
        await settle();
        const before = streamsAsked().length;
        push.says.fails = new Error("Error retrieving push subscription.");
        app.setVisible(false);
        await settle();
        expect([streamsAsked().length - before, model.view.get().name]).toEqual([0, "on"]);
        f.on("GET", "/v1/sync", page({ events: [], next: 1003, head: 1003 }));
        app.setVisible(true);
        await settle();
        app.setVisible(false);
        await settle();
        expect([streamsAsked().length - before, streams.at(-1)!.cancelled, model.view.get().name]).toEqual([2, false, "on"]);
      });

      // Audit 51, finding 1, at the app: on iOS and iPadOS a page in the background is suspended, so nothing listens there, under either
      // choice, and the browser is not asked for it.
      it("onIosNothingListensUnderEitherChoice", async () => {
        for (const on of [true, false]) {
          await setUp();
          const here = browser(), push = pushBrowser(SUB);
          const app = await liveUnderIos({ ...here.port, ios: true }, on, { ...push.port, ios: true, standalone: true });
          const asks = push.says.asked;
          app.setVisible(false);
          await settle();
          await clock.advance(120_000);
          expect([app.session.get()?.notify?.view.get(), streamsAsked().length, push.says.asked - asks, clock.pending, here.raised], String(on)).toEqual(["unsupported", 1, 0, 0, []]);
        }
      });
      async function liveUnderIos(here: HerePort, on: boolean, port: PushPort): Promise<InboxApp> {
        await pairedAs(DEVICE, await testKey());
        await new SettingsStore(db).write({ ...DEFAULT_SETTINGS, quick_replies: [], notify_here: on });
        f.on("GET", "/v1/push", HERS);
        f.on("PUT", "/v1/push/subscription", HERS);
        f.on("GET", "/v1/sync", ONE_ITEM());
        const app = makeApp({ herePort: here, pushPort: port });
        await app.start(true);
        await settle();
        expect([app.syncState.get(), app.push.get()?.view.get().name]).toEqual([{ name: "live" }, "on"]);
        return app;
      }
    });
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
    expect(asked()).toEqual([OPEN_ITEMS, FIRST_SYNC]);
    // Nothing of the stale cache is left: what it holds is hera's open items, none, as they were read a moment ago.
    expect(await cache.read()).toEqual({ cursor: 0, items: [], counts: null, health: null, roster: null, syncedAt: clock.now() });
  });

  // J272 (CC-249): the first open of a build that knows the flag, on the cache of the build before it, which kept a flagged session's question without
  // hera's stamp. The cache is begun anew, once, and nothing else of his goes with it.
  it("aCacheOfTheBuildBeforeTheFlagIsBegunAnewOnceAndNothingOfHisOwnGoesWithIt", async () => {
    await pairedAs(DEVICE, await testKey());
    await plantCache(T0 - 60_000);
    const { session_flags: _none, ...before } = decodeHealth({});
    await plant("cache", "health", before);
    // An answer that waits for his review, a draft, his settings, and which items he has opened.
    await new Outbox(db, DEVICE).enqueueAnswer(new ItemCopies().show(decodeItem(parseJson(fixture("c17-poll")))), { key: "1", condition: null, path: "screen",
      answerId: "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", givenAt: formatWireTime(T0 - 1_200_000), holdMs: 3_000, tried: false });
    await new DraftStore(db).set(YESNO, "the second approach", { positron: false });
    await new SettingsStore(db).write({ ...DEFAULT_SETTINGS, hold_seconds: 2 });
    await plant("marks", "opened:" + POLL, { at: T0 - 5_000 });
    const own = async (): Promise<unknown[]> => Promise.all(["outbox", "drafts", "settings", "marks"].map((store) => requested(db.transaction(store).objectStore(store).getAll())));
    const his = await own();
    expect(his.map((kept) => (kept as unknown[]).length)).toEqual([1, 1, 1, 1]);

    const poll = parseJson(fixture("c17-poll")) as { asker: object };
    f.on("GET", "/v1/items", { status: 200, json: { items: [{ ...poll, asker: { ...poll.asker, flagged: true } }, parseJson(fixture("prose-yesno"))], head: 1_002 } });
    f.on("GET", "/v1/sync", page({ next: 1_002, head: 1_002, health: { session_flags: true } }));
    const app = makeApp();
    await app.start(true);
    await settle();
    expect(asked().slice(0, 2)).toEqual([OPEN_ITEMS, "/v1/sync?after=1002&limit=500&audit_after=0&build=" + BUNDLE]);
    expect([app.syncState.get(), app.session.get()!.stream.listedItems.map((one) => one.id), await own()]).toEqual([{ name: "live" }, [YESNO], his]);
    // The next open goes on from what this build has kept.
    app.setVisible(false);
    await settle();
    const from = f.requests.length;
    await (await secondWindow()).start(true);
    await settle();
    expect([asked().slice(from).filter((path) => path.startsWith("/v1/items") || path.startsWith("/v1/sync")), await own()]).toEqual([["/v1/sync?after=1002&limit=500&audit_after=0&build=" + BUNDLE], his]);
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
    expect(asked()).toEqual([POLL_SYNC, OPEN_ITEMS, FIRST_SYNC, "/v1/stream?after=1001"]);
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
    expect([asked().slice(2), (await keys.active())?.deviceId, await keys.pending()]).toEqual([[POLL_SYNC, OPEN_ITEMS, FIRST_SYNC, "/v1/stream?after=1001"], DEVICE, null]);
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
  // The gateway that is live until the next switch has no Auto-approve: its health says nothing of it, and its
  // `GET /v1/settings` is 404. The pairing's model then knows nothing, Settings draws no block of it
  // (`autoApproveDrawn`), and the page asks that gateway neither call, when Settings shows and at a press.
  it("aGatewayWithoutAutoApproveIsAskedNothingAndSettingsDrawsNoBox", async () => {
    await pairedAs(DEVICE, await testKey());
    f.on("GET", "/v1/sync", page({ next: 1001, head: 1001, health: { at: "2026-11-07T22:20:05.000Z" } }));
    f.on("GET", "/v1/settings", { status: 404, text: "404: Not Found" });
    f.on("POST", "/v1/settings/auto-approve", { status: 404, text: "404: Not Found" });
    const app = makeApp();
    await app.start(true);
    await settle();
    const model = app.autoApprove.get()!;
    expect([app.syncState.get().name, app.health.get()?.auto_approve, model.known.get()]).toEqual(["live", null, null]);
    const drawn = (): unknown => autoApproveDrawn({ known: model.known.get(), atOpening: true, busy: model.busy.get(), line: model.line.get(), heard: true, offlineLine: "Offline" });
    expect(drawn()).toBeNull();
    await model.open();
    await model.set(true);
    streams[0]!.push('event: health\ndata: {"at":"2026-11-07T22:20:20.000Z"}\n\n');
    await settle();
    expect([drawn(), model.line.get(), f.requests.filter((request) => request.path.startsWith("/v1/settings"))]).toEqual([null, null, []]);
  });

  // hera's Auto-approve (John's word of 2026-12-03) is one for every device: the pairing's model hears it of every health
  // snapshot, the sync's and a frame's, so that the box on a second device follows a change made on the first.
  it("herAutoApproveReachesItsModelByTheSyncAndByAHealthFrame", async () => {
    await pairedAs(DEVICE, await testKey());
    const off = { enabled: false, changed_at: null, changed_by: null }, on = { enabled: true, changed_at: "2026-11-07T22:20:20.000Z", changed_by: "0f0e0d0c0b0a" };
    f.on("GET", "/v1/sync", page({ next: 1001, head: 1001, health: { at: "2026-11-07T22:20:05.000Z", auto_approve: off } }));
    const app = makeApp();
    expect(app.autoApprove.get()).toBeNull();
    await app.start(true);
    await settle();
    const model = app.autoApprove.get()!;
    expect([model.known.get(), app.health.get()?.auto_approve]).toEqual([off, off]);
    // Another device turned it on: hera's frame says so, and nothing is asked.
    streams[0]!.push("event: health\ndata: " + JSON.stringify({ at: "2026-11-07T22:20:20.000Z", auto_approve: on }) + "\n\n");
    await settle();
    expect([model.known.get(), app.autoApprove.get() === model, f.requests.filter((request) => request.path.startsWith("/v1/settings"))]).toEqual([on, true, []]);
    // A snapshot that says nothing of it leaves what was heard.
    streams[0]!.push('event: health\ndata: {"at":"2026-11-07T22:20:40.000Z"}\n\n');
    await settle();
    expect([model.known.get(), app.health.get()?.auto_approve]).toEqual([on, null]);
  });

  // Its second box, "Auto-allow even for risky operations" (J247; CC-222), reaches a model of its own the same ways, and a gateway that
  // has none says nothing of it, so that the box is never drawn there.
  it("theSecondBoxReachesItsOwnModelByTheSyncAndByAHealthFrame", async () => {
    await pairedAs(DEVICE, await testKey());
    const off = { enabled: false, changed_at: null, changed_by: null }, on = { enabled: true, changed_at: "2026-11-07T22:20:20.000Z", changed_by: "0f0e0d0c0b0a" };
    f.on("GET", "/v1/sync", page({ next: 1001, head: 1001, health: { at: "2026-11-07T22:20:05.000Z", auto_approve: on, auto_approve_protected: off } }));
    const app = makeApp();
    expect(app.autoApproveProtected.get()).toBeNull();
    await app.start(true);
    await settle();
    const first = app.autoApprove.get()!, second = app.autoApproveProtected.get()!;
    expect([first === second, first.known.get(), second.known.get(), app.health.get()?.auto_approve_protected]).toEqual([false, on, off, off]);
    streams[0]!.push("event: health\ndata: " + JSON.stringify({ at: "2026-11-07T22:20:21.000Z", auto_approve: on, auto_approve_protected: on }) + "\n\n");
    await settle();
    expect([first.known.get(), second.known.get(), f.requests.filter((request) => request.path.startsWith("/v1/settings"))]).toEqual([on, on, []]);
    const drawn = (): unknown => autoApproveDrawn({ known: second.known.get(), atOpening: true, busy: false, line: null, heard: true, offlineLine: "Offline" });
    expect(drawn()).toEqual({ checked: true, disabled: false, busy: false, line: null, attention: false });
    // A snapshot that says nothing of it leaves what was heard.
    streams[0]!.push('event: health\ndata: {"at":"2026-11-07T22:20:40.000Z"}\n\n');
    await settle();
    expect([second.known.get(), app.health.get()?.auto_approve_protected]).toEqual([on, null]);
    // Settings shown: Auto-approve's read, the one call, brings the second box's value too.
    const later = { enabled: false, changed_at: "2026-11-07T22:20:50.000Z", changed_by: "0f0e0d0c0b0a" };
    f.on("GET", "/v1/settings", { status: 200, json: { auto_approve: on, auto_approve_protected: later } });
    await first.open();
    expect([second.known.get(), f.requests.filter((request) => request.path.startsWith("/v1/settings")).map((request) => request.method + " " + request.path)])
      .toEqual([later, ["GET /v1/settings"]]);
  });

  it("aGatewayWithoutTheSecondBoxLeavesItsModelKnowingNothing", async () => {
    await pairedAs(DEVICE, await testKey());
    const on = { enabled: true, changed_at: "2026-11-07T22:20:20.000Z", changed_by: "0f0e0d0c0b0a" };
    f.on("GET", "/v1/sync", page({ next: 1001, head: 1001, health: { at: "2026-11-07T22:20:05.000Z", auto_approve: on } }));
    f.on("POST", "/v1/settings/auto-approve-protected", { status: 404, text: "404: Not Found" });
    const app = makeApp();
    await app.start(true);
    await settle();
    const second = app.autoApproveProtected.get()!;
    await second.open();
    await second.set(true);
    expect([app.autoApprove.get()!.known.get(), second.known.get(), second.line.get(), f.requests.filter((request) => request.path.startsWith("/v1/settings"))])
      .toEqual([on, null, null, []]);
  });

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

  // W7's Task 14 (the read-limit review's minor). An event the engine could
  // not read may name no item, and then no change says which item hera
  // changed: the session is told the engine's count at each change of it,
  // and lets every copy it read before go (app/itemReads.ts, `forget`), so
  // that the next opening of an item asks hera.
  it("anEventTheEngineCouldNotReadEndsTheCopiesTheSessionHolds", async () => {
    await pairedAs(DEVICE, await testKey());
    f.on("GET", "/v1/sync", ONE_ITEM());
    f.on("GET", "/v1/items/" + POLL, { status: 200, json: { item: decodeItem(parseJson(fixture("c17-poll"))) } });
    const app = makeApp();
    await app.start(true);
    await settle();
    const session = app.session.get()!;
    const reads = (): number => f.requests.filter((sent) => sent.method === "GET" && sent.path === "/v1/items/" + POLL).length;
    expect([app.syncState.get().name, (await session.whole(POLL)).item?.id, (await session.whole(POLL)).item?.id, reads()], "a copy that landed is given again")
      .toEqual(["live", POLL, POLL, 1]);
    // A frame the engine can read ends nothing.
    streams[0]!.push('event: counts\ndata: {"unread": 0, "blocking": 0, "rest": 0, "badge": 0, "check": 0, "unreachable": {}}\n\n');
    await settle();
    await session.whole(POLL);
    expect(reads()).toBe(1);
    // An `item` event whose data cannot be read, and which names no item.
    streams[0]!.push("id: 1002\nevent: item\ndata: {\n\n");
    await settle();
    expect(app.unreadable.get()).toBe(1);
    expect([(await session.whole(POLL)).item?.id, reads()], "the copy read before the event was let go").toEqual([POLL, 2]);
    await session.whole(POLL);
    expect(reads()).toBe(2);
    expect(faults).toEqual([]);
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
    // The app badge, as the browser's port takes it: every count it was set to.
    const badges: number[] = [];
    const app = makeApp({ db: flaky, badge: { set: (count) => { badges.push(count); } } });
    await app.start(true);
    await settle();
    // The wipe failed: the pairing is as it was, and the engine waits out its delay.
    expect([app.phase.get(), app.device.get()?.deviceId, app.counts.get(), app.syncState.get()]).toEqual(["paired", DEVICE, KEPT, { name: "backoff", untilMs: T0 + 1_000 }]);
    expect([(await keys.active())?.deviceId, await cache.cursor(), f.requests.length]).toEqual([DEVICE, 1001, 1]);
    // The badge is as it was too: the cache's counts set none, and a wipe that failed clears none.
    expect(badges).toEqual([]);
    // The next sync, which hera refuses in the same way and the device still signs, wipes again.
    await clock.advance(1_000);
    expect([f.requests.length, keyId(f.requests[1]!), app.phase.get(), app.device.get()]).toEqual([2, DEVICE + ".sig", "unpaired", null]);
    expect(await recordCounts()).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0]);
    // The wipe that worked cleared the badge (the Swift's `badges == [1, 0]`, whose 1 is a first sync's that this case has none of).
    expect(badges).toEqual([0]);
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
    f.on("GET", "/v1/push", NO_PUSH);
    const one = makeApp();
    // Window two is handed the browser's side of push, and reads it once for the pairing it opens on.
    const pushCalls: string[] = [];
    const two = await secondWindow({ pushPort: pushPortOf(pushCalls) });
    await one.start(true);
    await two.start(true);
    await settle();
    expect([one.syncState.get(), two.syncState.get(), one.device.get()?.deviceId, two.device.get()?.deviceId]).toEqual([{ name: "live" }, { name: "live" }, EARLIER, EARLIER]);
    expect(pushCalls).toEqual(["current"]);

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
    // It wiped nothing, so the browser's push subscription, the later pairing's by now, was not its to end (the
    // pre-flight ruling F17): it read push again for the device it goes on as, and asked the browser for nothing else.
    expect([two.push.get() === null, pushCalls]).toEqual([false, ["current", "current"]]);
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
    f.on("GET", "/v1/push", NO_PUSH);
    // Each window is handed the browser's side of push: what each asked of it, in order.
    const pushOne: string[] = [], pushTwo: string[] = [];
    const one = makeApp({ pushPort: pushPortOf(pushOne) });
    const two = await secondWindow({ pushPort: pushPortOf(pushTwo) });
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
    // The window that made the wipe ended the browser's push subscription, the revoked device's (E4).
    expect([pushOne, pushTwo]).toEqual([["current"], ["current", "unsubscribe"]]);
    // Window one reads the same revocation after it, and finds no key of that device to wipe for:
    // what the stores hold by then is not its to empty, and the pending key stays.
    await plant("settings", "kept", 1);
    closeStream(openStreams(EARLIER)[0]!);
    await clock.advance(1_000);
    expect([one.phase.get(), one.device.get(), one.syncState.get(), one.pairing.step.get()]).toEqual(["unpaired", null, NO_STATE, WAITING]);
    expect(await recordCounts()).toEqual([1, 0, 0, 0, 0, 0, 0, 1, 0]);
    // It made no wipe, and so ended no subscription (the pre-flight ruling F17).
    expect([pushOne, one.push.get()]).toEqual([["current"], null]);
    // hera takes the later pairing, and window one completes it.
    f.on("GET", "/v1/sync", syncBy({ [EARLIER]: REVOKED, [DEVICE]: ONE_ITEM() }));
    await clock.advance(POLL_MS);
    expect([one.pairing.step.get(), one.phase.get(), one.device.get()?.deviceId, (await keys.active())?.deviceId]).toEqual([{ name: "paired" }, "paired", DEVICE, DEVICE]);
    // The pairing hera took starts clean: whatever the browser still held is ended before push is read for it.
    expect(pushOne).toEqual(["current", "unsubscribe", "current"]);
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

  // A window that asked to be paired again (J51) asked it of the pairing it
  // then ran under: once it runs under the key another window paired, the
  // pairing screen it asked for stands no more.
  it("aWindowThatAskedToPairAgainLetsItGoOnceItRunsUnderAnotherWindowsPairing", async () => {
    const { two } = await oneRepairsBesideTwo();
    await two.askPairAgain();
    expect([two.device.get()?.deviceId, two.pairAgain.get()]).toEqual([EARLIER, true]);
    closeStream(openStreams(EARLIER)[0]!);
    await clock.advance(1_000);
    expect([two.phase.get(), two.device.get()?.deviceId, two.pairAgain.get()]).toEqual(["paired", DEVICE, false]);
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

  // A window looks at the key at each sync it begins; a sync that was on its
  // way when another window paired the browser again begins none. Its page
  // is the replaced device's, and the stores are its successor's: the cache
  // was emptied under the engine, so the app looks before the engine takes
  // its place there (sync.ts, `onMoved`). Nothing of the page is written,
  // nothing more is signed as the replaced device, and the window goes on as
  // the device the database names. The same look at a revocation another
  // window read is `aSyncOnItsWayWhenHeraRevokesNeitherSignsNorWritesAfterIt`.
  it("aSyncOnItsWayWhenAnotherWindowPairsAgainIsNeitherKeptNorAskedAgain", async () => {
    await pairedAs(EARLIER, await generateKey());
    const held = gate<Answer>();
    f.on("GET", "/v1/sync", syncBy({ [EARLIER]: held.promise, [DEVICE]: page({ events: [itemEvent(2001, "prose-yesno")], next: 2001, head: 2001 }) }));
    const one = makeApp();
    await one.start(true);
    await settle();
    expect([one.device.get()?.deviceId, one.syncState.get(), asked()]).toEqual([EARLIER, { name: "syncing" }, [OPEN_ITEMS, FIRST_SYNC]]);
    // Another window's pairing is committed: every other store is emptied, and the later device's key is the active one.
    await pairedAs(DEVICE, await testKey());
    // The replaced device's page arrives.
    held.open(ONE_ITEM());
    await settle();
    expect([one.device.get()?.deviceId, one.syncState.get(), await cache.item(POLL), await cache.cursor()]).toEqual([DEVICE, { name: "live" }, null, 2001]);
    expect(f.requests.slice(2).map((sent) => [keyId(sent), sent.path + "?" + sent.query]))
      .toEqual([[DEVICE + ".sig", OPEN_ITEMS], [DEVICE + ".sig", FIRST_SYNC], [DEVICE + ".sig", "/v1/stream?after=2001"]]);
    expect(faults).toEqual([]);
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
    // After the poll hera answered: the open items, a sync from their head and a stream, signed by the new key.
    expect(asked()).toEqual(["/v1/pair?", POLL_SYNC, POLL_SYNC, OPEN_ITEMS, FIRST_SYNC, "/v1/stream?after=1001"]);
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
    expect([asked().slice(polled), hidden.syncState.get()]).toEqual([[OPEN_ITEMS, FIRST_SYNC, "/v1/stream?after=1001"], { name: "live" }]);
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
    expect([app.pairing.step.get(), asked(), app.phase.get()]).toEqual([{ name: "ready", replacing: true }, [OPEN_ITEMS, FIRST_SYNC, "/v1/stream?after=1001"], "paired"]);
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
    // The engine in force is the new pairing's, from hera's open items, over a cache that holds nothing of the old one.
    const after = f.requests.slice(atTheWipe[0]!.sent);
    expect(after.map((sent) => [keyId(sent), sent.path + "?" + sent.query])).toEqual([[DEVICE + ".sig", OPEN_ITEMS], [DEVICE + ".sig", FIRST_SYNC], [DEVICE + ".sig", "/v1/stream?after=2001"]]);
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
    expect(f.requests.slice(sent).map((asks) => [keyId(asks), asks.path + "?" + asks.query])).toEqual([[DEVICE + ".sig", OPEN_ITEMS], [DEVICE + ".sig", FIRST_SYNC], [DEVICE + ".sig", "/v1/stream?after=0"]]);
    expect(await cache.read()).toMatchObject({ cursor: 0, items: [] });
  });

  // K2 of the closing wave: hera took the device, and the pending record is another attempt's by then.
  it("aCommitThatFindsAnotherKeyLeavesThePairingInForceRunning", async () => {
    const pushCalls: string[] = [];
    f.on("GET", "/v1/push", NO_PUSH);
    const app = await liveAsEarlier({ pushPort: pushPortOf(pushCalls) });
    const before = app.push.get();
    expect([before === null, pushCalls]).toEqual([false, ["current"]]);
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
    // The browser's push subscription was never ended (the pre-flight ruling F17): the device is paired as it was. Push
    // has a model again, which read the browser once more after its first sync.
    expect([app.push.get() === null, app.push.get() === before, pushCalls]).toEqual([false, false, ["current", "current"]]);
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
    expect(signedBy(DEVICE).slice(1).map((sent) => sent.path + "?" + sent.query)).toEqual([POLL_SYNC, OPEN_ITEMS, FIRST_SYNC, "/v1/stream?after=1001"]);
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
    // What the page writes of it: the engine is the source, and the report names it.
    const written: string[] = [];
    const app = makeApp({ onFault: (kind, error, source) => { faults.push(kind); written.push(source + "|" + faultReport(kind, error, source)); } });
    await app.start(true);
    await settle();
    expect([app.phase.get(), app.syncState.get().name, app.connection.get().fault]).toEqual(["paired", "backoff", "decode"]);
    await clock.advance(1_000);
    expect([app.connection.get().fault, faults]).toEqual(["decode", ["decode"]]);
    await clock.advance(2_000);
    expect([app.syncState.get().name, app.connection.get().fault, faults]).toEqual(["live", null, ["decode"]]);
    expect(written).toEqual(["sync|sync fault (decode): GatewayError: GET /v1/sync: keyNotFound at next"]);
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
    // The page opens with nothing, as on an empty cache, which is a fresh one: the open items are read, and the sync from their head brings the item again.
    expect([app.phase.get(), app.syncState.get().name, app.connection.get().fault]).toEqual(["paired", "live", null]);
    expect(asked().slice(0, 2)).toEqual([OPEN_ITEMS, FIRST_SYNC]);
    expect((await cache.read()).items.map((kept) => kept.id)).toEqual(["qna:2b3b5c56de32"]);
    // The key was no part of what was emptied.
    expect((await keys.active())?.deviceId).toBe(EARLIER);
    expect(faults).toEqual([]);
  });

  it("aDatabaseTakenByALaterBuildClosesThePageAndTellsItToReload", async () => {
    const written: string[] = [];
    const app = await liveAsEarlier({ onFault: (kind, error, source) => { faults.push(kind); written.push(faultReport(kind, error, source)); } });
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
    // The page's own fault, and no word of the engine's in its report.
    expect(written).toEqual(["page fault (internal): VersionError"]);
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

  // hera's clock, which the pairing's engine measures at each sync that reaches her head, is the one its session reads her times through
  // (src/core/net/herasClock.ts; the lead's word of 2026-12-04). A browser whose clock is 8 s ahead of hera's: her page says 22:19:57 where the
  // device reads T0, 22:20:05. A hold that she then ends 3 s on by her clock, at 22:20:00, ends 3 s on by the device's, and its Undo is offered
  // until then; read as the device's own time it was 5 s past as it arrived.
  it("theSessionReadsAHoldsEndByTheClockItsEngineMeasured", async () => {
    await pairedAs(DEVICE, await testKey());
    f.on("GET", "/v1/sync", page({ events: [itemEvent(1001, "c17-poll")], next: 1001, head: 1001, serverTime: "2026-11-07T22:19:57.000Z" }));
    const app = makeApp();
    await app.start(true);
    await settle();
    const session = app.session.get()!;
    expect([app.syncState.get().name, session.stream.orderedIds]).toEqual(["live", [POLL]]);
    f.on("POST", "/v1/items/" + POLL + "/read", { status: 202, json: { hold_id: "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", due_at: "2026-11-07T22:20:00.000Z",
      op: "read", target: POLL, answer_id: null, message_id: null, replayed: false, receipt: null } });
    expect((await session.flow.write({ type: "read" }, new ItemCopies().show(session.stored(POLL)!))).type).toBe("held");
    expect(session.flow.strip.get()).toMatchObject({ undoable: true, untilMs: T0 + 3000 });
    session.tick(clock.now());
    expect(session.flow.strip.get()?.undoable).toBe(true);
  });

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
    // The stream is the cache's before hera has answered, and hera is not yet heard: the engine is on its way to her, and a write made
    // there waits for it (app/arrival.ts). Until 2026-12-04 it was refused at once with `Offline`, a moment before hera answered. The
    // item is marked from the press, and nothing is said or sent.
    expect([session.stream.orderedIds, session.synced.get()]).toEqual([[POLL], true]);
    const poll = new ItemCopies().show(session.stored(POLL)!);
    f.on("POST", "/v1/items/" + POLL + "/read", held(POLL));
    const early = session.flow.write({ type: "read" }, poll);
    await settle();
    const reads = (): number => f.requests.filter((request) => request.method === "POST" && request.path === "/v1/items/" + POLL + "/read").length;
    expect([session.arriving, [...session.flow.marks.get().sending], session.flow.strip.get(), reads()]).toEqual([true, [POLL], null, 0]);
    // A page of the sync, then a frame of the stream, each after the app's own cells. The engine is live: the write that waited goes, and
    // the poll he marked read is no row of the list.
    first.open(page({ events: [itemEvent(1050, "prose-yesno")], next: 1050, head: 1050 }));
    await settle();
    expect([(await early).type, session.arriving, reads()]).toEqual(["held", false, 1]);
    expect([app.counts.get(), [...session.stream.orderedIds].sort()]).toEqual([COUNTS, [YESNO]]);
    streams[0]!.push(sseOf(itemEvent(1051, "c17-poll", { stream: null, state: "answered" })));
    await settle();
    expect([session.stored(POLL)?.state, session.stream.orderedIds]).toEqual(["answered", [YESNO]]);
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

  // The review of 2026-12-14 (C1.6; CC-195), through the app's own wiring: hera answers the cursor of a page opened anew
  // with 410, and the poll the cache held, a personal item when John typed a draft and a condition for it, has turned
  // Positron and left the stream meanwhile. The open items say nothing of it; the engine asks hera of it by its id, the
  // cache gives its words up, and the session holds it as the Positron item it is.
  it("aResyncLeavesNoWordOfAnItemThatTurnedPositronWhileThePageWasAway", async () => {
    await pairedAs(DEVICE, await testKey());
    await plantCache(T0 - 60_000);
    await plant("drafts", "draft:" + POLL, "Rename only the staging columns");
    await plant("drafts", "condition:" + POLL, "only on the staging lock");
    const turned = { ...(parseJson(fixture("c17-poll")) as object), positron: true, stream: null, state: "resolved_elsewhere", seq: 2990, rev: 2 };
    f.on("GET", "/v1/sync", (sent) => (sent.query.startsWith("after=1001&")
      ? { status: 410, json: { error: { code: "resync", reason: "Too far behind: reloading.", args: { oldest: 1500, head: 3000 }, retry_after_s: null } } }
      : page({ next: 3000, head: 3000 })));
    f.on("GET", "/v1/items", (sent) => ({ status: 200, json: sent.query === "state=open" ? { items: [], head: 3000 } : { items: [turned] } }));
    const app = makeApp();
    await app.start(true);
    await settle();
    expect(asked()).toEqual(["/v1/sync?after=1001&limit=500&audit_after=0&build=" + BUNDLE, OPEN_ITEMS, "/v1/sync?after=3000&limit=500&audit_after=0&build=" + BUNDLE,
      "/v1/items?ids=" + POLL, "/v1/stream?after=3000"]);
    const session = app.session.get()!;
    expect([app.syncState.get(), session.stream.orderedIds, faults]).toEqual([{ name: "live" }, [], []]);
    expect([session.stored(POLL)?.positron, session.stored(POLL)?.withheld, session.stored(POLL)?.superseded, session.stored(POLL)?.ask]).toEqual([true, true, false, null]);
    expect(await requested(db.transaction("drafts").objectStore("drafts").getAllKeys())).toEqual([]);
    for (const store of STORES) {
      const text = JSON.stringify(await requested(db.transaction(store).objectStore(store).getAll()));
      for (const words of ["staging columns", "staging lock", "ares-pipeline", "Write the migration"]) expect(text, store + ": " + words).not.toContain(words);
    }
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
    expect([app.syncState.get(), session.stream.orderedIds]).toEqual([{ name: "live" }, [POLL]]);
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
    expect(session.stream.orderedIds).toEqual([POLL]);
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
    expect([session.stream.orderedIds, session.stored(POLL)?.id, session.counts?.unread]).toEqual([[POLL], POLL, 2]);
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
    expect(await session.flow.answer(new ItemCopies().show(session.stored(POLL)!), "1", null, "screen")).toEqual({ type: "refused", line: "Answer at the terminal." });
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

// The device's three checks (the design's 5.5; security/watch.ts) for the
// pairing in force: one watch, made and started with the pairing's session
// and engine, handed each of the engine's changes, asked by the engine where
// the audit stands, and stopped where the pairing ends.
describe("the watch of the pairing in force (5.5)", () => {
  const SECOND_SYNC = "/v1/sync?after=1001&limit=500&audit_after=2&build=" + BUNDLE;
  const syncs = (): string[] => asked().filter((path) => path.startsWith("/v1/sync?"));
  // The `audit_after` of each sync so far, in order.
  const auditAsks = (): number[] => syncs().map((path) => Number(/&audit_after=(\d+)&/.exec(path)?.[1]));
  // The alarms the store `audit` keeps, standing or acknowledged, by their keys.
  const alarmsKept = async (): Promise<string[]> =>
    (await requested(db.transaction("audit").objectStore("audit").getAllKeys())).map(String).filter((key) => key.startsWith("alarm:"));

  // hera's answer to every `GET /v1/sync` from here on, with the audit as
  // gateway/agent_inbox/audit.py serves it (`audit_summaries`): the first
  // `limit` records after the `audit_after` asked with, the head, and `more`
  // while more remain. `audit` gives hera's audit as it stands at each
  // request. The sample c17-poll comes with the first page of events, and
  // `serverTime` gives the time of the n-th answer where a test reads it.
  function heraServes(audit: () => AuditSummary[], limit: number, serverTime?: (n: number) => string): void {
    let answered = 0;
    f.on("GET", "/v1/sync", (sent) => {
      answered += 1;
      const first = /^after=0&/.test(sent.query);
      const after = Number(/&audit_after=(\d+)&/.exec(sent.query)?.[1]);
      const all = audit();
      const rows = all.filter((record) => record.seq > after);
      const time = serverTime?.(answered);
      return auditedPage({ events: first ? [itemEvent(1001, "c17-poll")] : [], next: 1001, head: 1001, roster: [dev(DEVICE)], ...(time === undefined ? {} : { serverTime: time }) },
        auditPage(rows.slice(0, limit), { head: all[all.length - 1]?.seq ?? 0, more: rows.length > limit }));
    });
  }

  // Review Focus 5, and the alarm of SyncEngineContractTests.theLiveLoopAppliesEachFrameAndReportsIt:
  // a device that turns up active in a `roster` event while the stream is live.
  it("aRosterEventOnTheStreamRaisesItToo", async () => {
    await pairedAs(DEVICE, await testKey());
    f.on("GET", "/v1/sync", page({ events: [itemEvent(1001, "c17-poll")], next: 1001, head: 1001, roster: [dev(DEVICE, { name: "Phone Safari" })] }));
    const app = makeApp();
    expect([app.watch.get(), app.alarms.get()]).toEqual([null, []]);
    await app.start(true);
    await settle();
    // The first roster is the seed, and raises nothing.
    expect([app.syncState.get(), app.watch.get() === null, app.alarms.get()]).toEqual([{ name: "live" }, false, []]);
    // A device that is still pending is not enrolled yet.
    streams[0]!.push(rosterFrame(1002, dev("dddddddddddd", { state: "pending", awaiting: ["terminal"] })));
    await settle();
    expect([app.alarms.get(), app.roster.get()?.map((device) => device.state)]).toEqual([[], ["active", "pending"]]);
    streams[0]!.push(rosterFrame(1003, dev("dddddddddddd")));
    await settle();
    expect(alarmsOf(app)).toEqual([["device:dddddddddddd", "New device paired: Mac Chrome (web), 14:02"]]);
    expect(app.alarms.get()).toBe(app.watch.get()!.alarms.get());
    // It stands through every later change, and in the store, for the next open of the page.
    streams[0]!.push(rosterFrame(1004, dev("dddddddddddd", { name: "Mac Chrome 2" })));
    streams[0]!.push(sseOf(itemEvent(1005, "prose-yesno")));
    await settle();
    expect([alarmsOf(app).length, (await new SecurityState(db).standing()).map((alarm) => alarm.id), faults]).toEqual([1, ["device:dddddddddddd"], []]);
    app.setVisible(false);
    f.on("GET", "/v1/sync", { hang: true });
    const reopened = makeApp();
    await reopened.start(true);
    await settle();
    expect(alarmsOf(reopened)).toEqual([["device:dddddddddddd", "New device paired: Mac Chrome (web), 14:02"]]);
  });

  it("theSyncAsksFromTheCheckpointTheWatchHolds", async () => {
    await pairedAs(DEVICE, await testKey());
    const records = await chain(1, 2);
    // hera serves the records after the seq it is asked from, and none once the device has them.
    f.on("GET", "/v1/sync", (sent) => auditedPage({ events: sent.query.includes("after=0&") ? [itemEvent(1001, "c17-poll")] : [], next: 1001, head: 1001 },
      auditPage(sent.query.includes("audit_after=0") ? records : [], { head: 2 })));
    const app = makeApp();
    await app.start(true);
    await settle();
    expect([app.syncState.get(), syncs(), app.alarms.get()]).toEqual([{ name: "live" }, [FIRST_SYNC], []]);
    // What the watch kept of the page: the checkpoint at its head, and hera's time on it.
    const state = new SecurityState(db);
    expect([await state.checkpoint(), await state.verifiedAtMs()]).toEqual([{ seq: 2, hash: records[1]!.hash }, parseWireTime("2026-11-07T22:20:05.311Z")]);
    closeStream(streams[0]!);
    await clock.advance(1_000);
    expect([app.syncState.get(), syncs(), app.alarms.get()]).toEqual([{ name: "live" }, [FIRST_SYNC, SECOND_SYNC], []]);
    // So does the page's next open, with a watch of its own.
    app.setVisible(false);
    const reopened = makeApp();
    await reopened.start(true);
    await settle();
    expect(syncs()).toEqual([FIRST_SYNC, SECOND_SYNC, SECOND_SYNC]);
  });

  // The engine and the watch joined on the healthy path of an audit longer
  // than a page, which every newly paired browser on a hera with more than
  // 1,000 audit records takes at its first sync (the fix wave's X5; the
  // pre-flight's F6): each page is asked with the checkpoint that the check
  // of the page before it verified. That holds only while the watch is
  // handed a change inside the engine's `onChange`, so that its `auditAfter`
  // waits for that change's check: handed it on the session's chain instead,
  // the engine reads a checkpoint that did not move and ends the sync in its
  // delay (AuditStalled), `backoff` from the first open.
  it("aHealthyAuditOfSeveralPagesIsVerifiedPageByPage", async () => {
    await pairedAs(DEVICE, await testKey());
    const records = await chain(1, 7);
    const times = ["2026-11-07T22:20:01.000Z", "2026-11-07T22:20:02.000Z", "2026-11-07T22:20:03.000Z"];
    heraServes(() => records, 3, (n) => times[n - 1] ?? "2026-11-07T22:21:00.000Z");
    const app = makeApp();
    await app.start(true);
    await settle();
    // Each further page waits its gap (W7's Task 28): one request so far, and the sync still on its way.
    expect([app.syncState.get().name, syncs()]).toEqual(["syncing", [FIRST_SYNC]]);
    await clock.advance(2 * AUDIT_PAGE_GAP_MS);
    expect([app.syncState.get().name, syncs()]).toEqual(["live",
      [FIRST_SYNC, "/v1/sync?after=1001&limit=500&audit_after=3&build=" + BUNDLE, "/v1/sync?after=1001&limit=500&audit_after=6&build=" + BUNDLE]]);
    expect([app.alarms.get(), faults, streams.length]).toEqual([[], [], 1]);
    // The checkpoint at the audit's head, and the verified time hera's on the page that reached it, the last.
    const state = new SecurityState(db);
    expect([await state.checkpoint(), await state.verifiedAtMs(), await state.floor()]).toEqual([{ seq: 7, hash: records[6]!.hash }, parseWireTime(times[2]!), 7]);
  });

  // What John ruled of the fix wave's X3 (J50 of 2026-11-23, "Adopt it, and
  // list it"; W7's Task 47; C2.4).
  //
  // Until he acknowledges a break everything is as it was built: the break
  // keeps the checkpoint, so every sync asks the audit again from it, hera
  // serves the same first 1,000 records after it, and the sync ends there
  // (M1): no link past the break is verified, only those 1,000 records are
  // held to the journal, and an answer recorded in this device's name more
  // than 1,000 records past the checkpoint, the use of a copied key, raises
  // nothing while the break stands. The alarm that stands says so.
  //
  // His Acknowledge adopts the broken record, its seq and its hash as hera
  // served it, as the checkpoint. The next sync asks from it; a record that
  // does not link on from it is a second break, an alarm of its own; and
  // once the chain holds to its head the stranger past the first page is
  // raised. The alarms he acknowledged are listed, the later first.
  describe("an audit longer than a page, with a stranger past it (X3)", () => {
    const STRANGE = "bbbbbbbb-0000-4000-8000-000000000002";

    // A browser whose first sync verified hera's two records, the checkpoint
    // and the floor at 2, and whose stream is open; then hera's audit as it
    // stands from there on: 1,010 records, record 1,005 an answer in this
    // device's name that it never signed, and record 3's hash wrong where
    // `broken`.
    async function overTheLongAudit(broken: boolean): Promise<InboxApp> {
      await pairedAs(DEVICE, await testKey());
      let hera = await chain(1, 2);
      heraServes(() => hera, 1000);
      const app = makeApp();
      await app.start(true);
      await settle();
      expect([app.syncState.get(), await auditKept("checkpoint"), await auditKept("floor"), auditAsks()]).toEqual([{ name: "live" }, { seq: 2, hash: hera[1]!.hash }, 2, [0]]);
      hera = (await chain(1, 1010)).map((record) => {
        if (record.seq === 1005) return { ...record, device_id: DEVICE, answer_id: STRANGE };
        return broken && record.seq === 3 ? { ...record, hash: "ab".repeat(32) } : record;
      });
      return app;
    }

    // The stream ends, and the sync that follows its delay has run.
    async function nextSync(app: InboxApp): Promise<void> {
      closeStream(streams[streams.length - 1]!);
      await settle();
      const state = app.syncState.get();
      expect(state.name).toBe("backoff");
      if (state.name === "backoff") await clock.advance(state.untilMs - clock.now());
      await settle();
    }

    it("underABreakAStrangerMoreThanAPagePastTheCheckpointRaisesNothing", async () => {
      const app = await overTheLongAudit(true);
      await nextSync(app);
      await nextSync(app);
      // Each sync asked the one page after the checkpoint, and no other; the break's alarm stands and is the one alarm kept.
      expect([auditAsks(), alarmsOf(app), app.syncState.get(), await alarmsKept()])
        .toEqual([[0, 2, 2], [["chain:3", "The audit chain broke at record 3."]], { name: "live" }, ["alarm:chain:3"]]);
    });

    // Record 3 carries the hash `ab...` where hera's own record 4 links on
    // from record 3's true hash: so the record adopted at the first
    // acknowledgement does not link to the next, which is a break of its own.
    it("afterItsAcknowledgementTheChecksGoOnPastTheBreakAndTheStrangerIsRaised", async () => {
      const app = await overTheLongAudit(true);
      await nextSync(app);
      await nextSync(app);
      await app.acknowledge("chain:3");
      expect([alarmsOf(app), await auditKept("checkpoint")]).toEqual([[], { seq: 3, hash: "ab".repeat(32) }]);
      expect(app.acknowledgedAlarms.get().map((alarm) => alarm.id)).toEqual(["chain:3"]);
      // The sync asked from the adopted record, and met the second break: an alarm of its own.
      await nextSync(app);
      expect([auditAsks(), alarmsOf(app), app.syncState.get()]).toEqual([[0, 2, 2, 3], [["chain:4", "The audit chain broke at record 4."]], { name: "live" }]);
      await app.acknowledge("chain:4");
      await nextSync(app);
      // The second page of that sync waits its gap (W7's Task 28).
      await clock.advance(AUDIT_PAGE_GAP_MS);
      // The chain is verified to its head, and the stranger past the first page is raised.
      expect(auditAsks()).toEqual([0, 2, 2, 3, 4, 1004]);
      expect(alarmsOf(app)).toEqual([["stranger:" + STRANGE, "An action was recorded in your Mac Chrome's name that it did not take."]]);
      expect((await new SecurityState(db).checkpoint()).seq).toBe(1010);
      expect(await alarmsKept()).toEqual(["alarm:chain:3", "alarm:chain:4", "alarm:stranger:" + STRANGE]);
      // The later acknowledged first: the test's clock moved between the two, by the sync's delay.
      expect(app.acknowledgedAlarms.get().map((alarm) => alarm.id)).toEqual(["chain:4", "chain:3"]);
      expect(faults).toEqual([]);
    });

    // The control: with record 3 intact the same stranger is raised, by the second page of the same sync.
    it("withNoBreakThatStrangerIsRaised", async () => {
      const app = await overTheLongAudit(false);
      await nextSync(app);
      // The second page waits its gap (W7's Task 28).
      await clock.advance(AUDIT_PAGE_GAP_MS);
      expect([auditAsks(), app.syncState.get(), faults]).toEqual([[0, 2, 1002], { name: "live" }, []]);
      expect(alarmsOf(app)).toEqual([["stranger:" + STRANGE, "An action was recorded in your Mac Chrome's name that it did not take."]]);
      expect([(await new SecurityState(db).checkpoint()).seq, await alarmsKept()]).toEqual([1010, ["alarm:stranger:" + STRANGE]]);
    });
  });

  // The sum of the engine's rule and the watch's, as the Swift's `catchUp`
  // has it (SyncEngineContractTests' aBreakWhileTheAuditHasMoreEndsTheSync,
  // with its values: record 1 with the hash of record 2, an audit head of 2
  // and `more`). A break keeps the checkpoint, so asking again would bring the
  // same records: the check of the page verified none, the sync ends as it
  // did after its one request, and the page is live under its standing alarm.
  it("aBrokenChainWithMoreIsLiveUnderItsStandingAlarm", async () => {
    await pairedAs(DEVICE, await testKey());
    const wrong = [{ ...(await chain(1, 1))[0]!, hash: A1.h2 }];
    f.on("GET", "/v1/sync", auditedPage({ events: [itemEvent(1001, "c17-poll")], next: 1001, head: 1001 }, auditPage(wrong, { head: 2, more: true })));
    const app = makeApp();
    await app.start(true);
    await settle();
    expect([app.syncState.get(), alarmsOf(app), syncs()]).toEqual([{ name: "live" }, [["chain:1", "The audit chain broke at record 1."]], [FIRST_SYNC]]);
    // No fault, and no line of the connection's: the alarm says what stands.
    expect([faults, app.connection.get().fault, streams.length]).toEqual([[], null, 1]);
    expect(connectionSegment(app.syncState.get().name, app.connection.get(), clock.now(), "America/Los_Angeles")).toBe("Live \u00B7 synced 0 s ago");
    expect([await new SecurityState(db).checkpoint(), await new SecurityState(db).verifiedAtMs()]).toEqual([START, null]);
    // The sync after the stream asks the same records, finds the same break, raises nothing new, and is live again.
    closeStream(streams[0]!);
    await clock.advance(1_000);
    expect(syncs()).toEqual([FIRST_SYNC, "/v1/sync?after=1001&limit=500&audit_after=0&build=" + BUNDLE]);
    expect([app.syncState.get(), alarmsOf(app).length, streams.length, faults]).toEqual([{ name: "live" }, 1, 2, []]);
    expect(await new SecurityState(db).checkpoint()).toEqual(START);
  });

  // The mid-stream ruling M3: a check whose write the store refuses is told
  // and shown as the session's faults are, the `internal` fault whose line
  // says to reload, where it was dropped without a word. Nothing of that
  // change was written, so the next sync brings the same records, and its
  // check raises the alarm the first had found.
  it("aCheckTheStoreRefusesIsToldAndShownAsThePagesOwnFault", async () => {
    await pairedAs(DEVICE, await testKey());
    const records = await chain(1, 3);
    records[1] = { ...records[1]!, hash: "ab".repeat(32) };
    f.on("GET", "/v1/sync", auditedPage({ events: [itemEvent(1001, "c17-poll")], next: 1001, head: 1001 }, auditPage(records)));
    const refused = new Error("the store refused the write");
    vi.spyOn(SecurityState.prototype, "commit").mockRejectedValueOnce(refused);
    const told: unknown[] = [], written: string[] = [];
    const app = makeApp({ onFault: (kind, error, source) => { faults.push(kind); told.push(error); written.push(faultReport(kind, error, source)); } });
    await app.start(true);
    await settle();
    expect([faults, told, app.connection.get().fault, alarmsOf(app)]).toEqual([["internal"], [refused], "internal", []]);
    // The watch's own work is no part of the engine: the report says the page's.
    expect(written).toEqual(["page fault (internal): Error"]);
    expect(await new SecurityState(db).standing()).toEqual([]);
    app.setVisible(false);
    await settle();
    expect(connectionSegment(app.syncState.get().name, app.connection.get(), clock.now(), "UTC")).toBe("This page stopped on an error. Reload it.");
    // The next sync asks the same records, and what its check finds is kept and shown; nothing more is told.
    app.setVisible(true);
    await settle();
    expect(syncs()).toEqual([FIRST_SYNC, "/v1/sync?after=1001&limit=500&audit_after=0&build=" + BUNDLE]);
    expect([faults, alarmsOf(app)]).toEqual([["internal"], [["chain:2", "The audit chain broke at record 2."]]]);
  });

  it("aRevocationStopsTheWatchAndTheWipeTakesItsStores", async () => {
    await pairedAs(DEVICE, await testKey());
    const records = await chain(1, 2);
    f.on("GET", "/v1/sync", auditedPage({ events: [itemEvent(1001, "c17-poll")], next: 1001, head: 1001, roster: [dev(DEVICE)] }, auditPage(records)));
    const app = makeApp();
    await app.start(true);
    await settle();
    streams[0]!.push(rosterFrame(1002, dev("dddddddddddd")));
    await settle();
    const watch = app.watch.get()!;
    expect([alarmsOf(app).length, await auditKept("checkpoint"), await auditKept("acknowledged")]).toEqual([1, { seq: 2, hash: records[1]!.hash }, [DEVICE]]);
    // hera revokes the device: the stream ends, and the sync after it is refused.
    f.on("GET", "/v1/sync", REVOKED);
    closeStream(streams[0]!);
    await clock.advance(1_000);
    expect([app.phase.get(), app.watch.get(), app.alarms.get(), watch.alarms.get()]).toEqual(["unpaired", null, [], []]);
    expect(await recordCounts()).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0]);
    // The watch of the pairing that ended checks and writes nothing more, and no acknowledgement reaches it.
    watch.took(changeOf({ audit: auditPage(await chain(3, 4)), roster: [dev(DEVICE), dev("eeeeeeeeeeee")], serverTime: "2026-11-07T22:20:05.000Z" }));
    await watch.idle();
    await watch.acknowledge("device:dddddddddddd");
    await app.acknowledge("device:dddddddddddd");
    expect([await recordCounts(), watch.alarms.get(), app.alarms.get(), faults]).toEqual([[0, 0, 0, 0, 0, 0, 0, 0, 0], [], [], []]);
  });

  // hera revokes the device while a page's check is still on its way: here
  // the stream's opening is refused, a thousand links being checked
  // meanwhile. What that check writes is behind it before the wipe.
  it("aCheckOnItsWayAtARevocationIsWipedWithTheRest", async () => {
    await pairedAs(DEVICE, await testKey());
    const records = await chain(1, 1000);
    f.on("GET", "/v1/sync", auditedPage({ events: [itemEvent(1001, "c17-poll")], next: 1001, head: 1001, roster: [dev(DEVICE)] }, auditPage(records)));
    f.on("GET", "/v1/stream", REVOKED);
    // The checkpoint as it stood each time a transaction over every store was opened, as the wipe's is.
    const atTheWipe: Promise<unknown>[] = [];
    const app = makeApp({ db: watched(db, (stores) => { if (overAll(stores)) atTheWipe.push(auditKept("checkpoint")); }) });
    await app.start(true);
    await settle();
    expect(await Promise.all(atTheWipe)).toEqual([{ seq: 1000, hash: records[999]!.hash }]);
    expect([app.phase.get(), app.watch.get(), app.alarms.get(), asked()]).toEqual(["unpaired", null, [], [OPEN_ITEMS, FIRST_SYNC, "/v1/stream?after=1001"]]);
    expect(await recordCounts()).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0]);
  });

  // A pairing that replaces the one in force: the watch that ends writes
  // nothing into the stores of the pairing hera took, whose own watch begins
  // from nothing: its first page is asked from record 0, and its first roster
  // is its seed.
  it("aReplacingPairingStopsTheOldWatchAndTheNewOneBeginsFromNothing", async () => {
    await pairedAs(EARLIER, await generateKey());
    const records = await chain(1, 2);
    const earlier = auditedPage({ events: [itemEvent(1001, "c17-poll")], next: 1001, head: 1001, roster: [dev(EARLIER)] }, auditPage(records));
    f.on("GET", "/v1/sync", syncBy({ [EARLIER]: earlier, [DEVICE]: PENDING }));
    const app = makeApp();
    await app.start(true);
    await settle();
    streams[0]!.push(rosterFrame(1002, dev("dddddddddddd")));
    await settle();
    const old = app.watch.get()!;
    expect([app.device.get()?.deviceId, alarmsOf(app).length, await auditKept("checkpoint")]).toEqual([EARLIER, 1, { seq: 2, hash: records[1]!.hash }]);
    await app.offerCode(CODE);
    await toConfirm(app);
    const roster = [dev(DEVICE), dev(EARLIER), dev("dddddddddddd")];
    f.on("GET", "/v1/sync", syncBy({ [EARLIER]: earlier, [DEVICE]: page({ events: [itemEvent(2001, "prose-yesno")], next: 2001, head: 2001, roster }) }));
    await clock.advance(POLL_MS);
    expect([app.phase.get(), app.device.get()?.deviceId, app.syncState.get()]).toEqual(["paired", DEVICE, { name: "live" }]);
    expect([app.watch.get() === null, app.watch.get() === old, old.alarms.get(), app.alarms.get()]).toEqual([false, false, [], []]);
    expect(signedBy(DEVICE).map((sent) => sent.path + "?" + sent.query).filter((path) => !path.includes("limit=1&"))).toEqual([OPEN_ITEMS, FIRST_SYNC, "/v1/stream?after=2001"]);
    expect([await auditKept("checkpoint"), await auditKept("floor"), await auditKept("acknowledged"), await auditKept("alarm:device:dddddddddddd")])
      .toEqual([{ seq: 0, hash: "0".repeat(64) }, 0, [DEVICE, EARLIER, "dddddddddddd"], undefined]);
    // What the old watch is still handed changes none of it.
    old.took(changeOf({ audit: auditPage(records), roster: [...roster, dev("eeeeeeeeeeee")] }));
    await old.idle();
    expect([await auditKept("checkpoint"), await auditKept("alarm:device:eeeeeeeeeeee"), app.alarms.get()]).toEqual([{ seq: 0, hash: "0".repeat(64) }, undefined, []]);
  });

  // J51: a rewound audit's alarm takes no acknowledgement and stands, the
  // page live under it (J44), until the browser is paired anew. The new
  // pairing's commit empties the store `audit` with the rest (commitPairing),
  // so the new device's watch begins from nothing, as in the test above: its
  // first page is asked from record 0, the restored audit is verified to its
  // head, and no alarm of the old pairing is kept, standing or acknowledged.
  it("aRewindsAlarmStandsUntilANewPairingWhichVerifiesTheRestoredAuditToItsHead", async () => {
    await pairedAs(EARLIER, await generateKey());
    const records = await chain(1, 4);
    // hera's audit as it stands, and whether hera has taken the new device.
    let heras = records, taken = false;
    f.on("GET", "/v1/sync", (sent) => {
      const device = (keyId(sent) ?? "").replace(/\.sig$/, "");
      if (device === DEVICE && !taken) return PENDING;
      const after = Number(/&audit_after=(\d+)&/.exec(sent.query)?.[1]);
      const seq = device === DEVICE ? 2001 : 1001;
      return auditedPage({ events: /^after=0&/.test(sent.query) ? [itemEvent(seq, device === DEVICE ? "prose-yesno" : "c17-poll")] : [], next: seq, head: seq,
        roster: device === DEVICE ? [dev(DEVICE), dev(EARLIER)] : [dev(EARLIER)] }, auditPage(heras.filter((record) => record.seq > after), { head: heras.length }));
    });
    const app = makeApp();
    await app.start(true);
    await settle();
    expect([app.syncState.get(), app.alarms.get(), await auditKept("checkpoint")]).toEqual([{ name: "live" }, [], { seq: 4, hash: records[3]!.hash }]);
    // hera's audit is restored to its first three records: the sync that follows the stream's end finds it.
    heras = records.slice(0, 3);
    closeStream(streams[0]!);
    await clock.advance(1_000);
    const rewound: [string, string][] = [["rewind:4", "The audit ends before this device's checkpoint at record 4. Pair this browser again."]];
    expect([alarmsOf(app), app.syncState.get(), faults]).toEqual([rewound, { name: "live" }, []]);
    // The press that an Acknowledge would be does nothing: the alarm stands, and the checkpoint is where it was.
    await app.acknowledge("rewind:4");
    expect([alarmsOf(app), await auditKept("checkpoint")]).toEqual([rewound, { seq: 4, hash: records[3]!.hash }]);
    expect(await auditKept("alarm:rewind:4")).toMatchObject({ id: "rewind:4", kind: "chainRewound", acknowledged_at: null });
    // The alarm's own control asks for the pairing screen, and a link pasted there is a code offered.
    expect(app.pairAgain.get()).toBe(false);
    await app.askPairAgain();
    expect(app.pairAgain.get()).toBe(true);
    await app.offerCode(CODE);
    expect([app.pairing.step.get(), app.pairAgain.get(), alarmsOf(app)]).toEqual([{ name: "ready", replacing: true }, true, rewound]);
    await toConfirm(app);
    taken = true;
    await clock.advance(POLL_MS);
    expect([app.phase.get(), app.device.get()?.deviceId, app.syncState.get()]).toEqual(["paired", DEVICE, { name: "live" }]);
    expect([app.pairAgain.get(), app.alarms.get(), faults]).toEqual([false, [], []]);
    // The browser starts clean at the restored audit's head: nothing of the old pairing's checks is kept.
    expect([await auditKept("checkpoint"), await auditKept("floor"), await auditKept("alarm:rewind:4")]).toEqual([{ seq: 3, hash: records[2]!.hash }, 3, undefined]);
    expect(signedBy(DEVICE).map((sent) => sent.path + "?" + sent.query).filter((path) => !path.includes("limit=1&")).slice(0, 2)).toEqual([OPEN_ITEMS, FIRST_SYNC]);
    expect(await alarmsKept()).toEqual([]);
  });

  it("askingToPairAgainDoesNothingWithoutAPairingAndIsLetGoAtARevocation", async () => {
    // Without a pairing there is nothing to pair again, and the pairing screen stands already.
    const unpaired = makeApp();
    expect(unpaired.pairAgain.get()).toBe(false);
    await unpaired.askPairAgain();
    expect(unpaired.pairAgain.get()).toBe(false);
    await unpaired.start(true);
    await settle();
    await unpaired.askPairAgain();
    expect([unpaired.phase.get(), unpaired.pairAgain.get()]).toEqual(["unpaired", false]);
    // With one, it is asked and let go by John's own two presses.
    await setUp();
    await pairedAs(DEVICE, await testKey());
    f.on("GET", "/v1/sync", ONE_ITEM());
    const app = makeApp();
    await app.start(true);
    await settle();
    await app.askPairAgain();
    expect([app.phase.get(), app.pairAgain.get()]).toEqual(["paired", true]);
    app.leavePairAgain();
    expect(app.pairAgain.get()).toBe(false);
    // And asked again, it goes with the pairing it was asked of: hera revokes the device.
    await app.askPairAgain();
    expect(app.pairAgain.get()).toBe(true);
    f.on("GET", "/v1/sync", REVOKED);
    closeStream(streams[0]!);
    await clock.advance(1_000);
    expect([app.phase.get(), app.pairAgain.get()]).toEqual(["unpaired", false]);
  });

  it("aListenerOfTheAlarmsThatThrowsIsToldAndShownAsTheInternalFaultAndTheChecksGoOn", async () => {
    await pairedAs(DEVICE, await testKey());
    f.on("GET", "/v1/sync", page({ events: [itemEvent(1001, "c17-poll")], next: 1001, head: 1001, roster: [dev(DEVICE)] }));
    const told: unknown[] = [], whose: string[] = [];
    const app = makeApp({ onFault: (kind, error, source) => { faults.push(kind); told.push(error); whose.push(source); } });
    await app.start(true);
    await settle();
    const thrown = new Error("a listener threw");
    app.alarms.subscribe(() => { throw thrown; });
    streams[0]!.push(rosterFrame(1002, dev("dddddddddddd")));
    await settle();
    // Told once, and shown as the fault whose line says to reload: the alarm the listener was to draw may not be drawn.
    expect([faults, told, alarmsOf(app).length, app.connection.get().fault, app.syncState.get()]).toEqual([["internal"], [thrown], 1, "internal", { name: "live" }]);
    // The checks go on all the same, and the fault stands whatever the engine says next.
    streams[0]!.push(rosterFrame(1003, dev("eeeeeeeeeeee")));
    await settle();
    expect([faults, alarmsOf(app).map(([id]) => id)]).toEqual([["internal", "internal"], ["device:dddddddddddd", "device:eeeeeeeeeeee"]]);
    // A listener of the app's own cells: the page's fault, each time, and none of the engine's.
    expect(whose).toEqual(["page", "page"]);
    await clock.advance(5_000);
    streams[0]!.push(sseOf(itemEvent(1004, "prose-yesno")));
    await settle();
    expect([app.connection.get().fault, app.connection.get().lastHeardMs]).toEqual(["internal", T0 + 5_000]);
    // The pairing's end is not stopped by that listener either.
    f.on("GET", "/v1/sync", REVOKED);
    closeStream(streams[0]!);
    await clock.advance(1_000);
    expect([app.phase.get(), app.watch.get(), app.alarms.get(), app.connection.get(), app.syncState.get()]).toEqual(["unpaired", null, [], NO_CONNECTION, NO_STATE]);
  });
});

// InboxAppContractTests.swift's two tests of the alarms, with an alarm of a
// new device where the Swift has the one of a Face ID change, which no
// browser raises (the design's 5.5). An alarm is raised in the store before
// the page opens, where the Swift raises it before its launch.
describe("InboxAppContractTests.swift", () => {
  const AT = formatWireTime(T0);
  const LA = "America/Los_Angeles";

  it("anAlarmJohnAcknowledgedNoLongerStands", async () => {
    await pairedAs(DEVICE, await testKey());
    const state = new SecurityState(db);
    await state.commit({ raise: [chainBroken(7, AT)] });
    f.on("GET", "/v1/sync", ONE_ITEM());
    const app = makeApp();
    await app.start(true);
    await settle();
    expect([app.syncState.get(), alarmsOf(app)]).toEqual([{ name: "live" }, [["chain:7", "The audit chain broke at record 7."]]]);
    // Acknowledged in the store, as another tab of the browser does it: it stands here until this tab's next change.
    await state.acknowledge("chain:7", AT);
    expect(alarmsOf(app).length).toBe(1);
    streams[0]!.push('event: counts\ndata: {"unread": 0, "blocking": 0, "rest": 0, "badge": 0, "check": 0, "unreachable": {}}\n\n');
    await settle();
    expect(app.alarms.get()).toEqual([]);
  });

  // Acknowledge, in Health: the store notes when, and the alarm leaves `alarms` at once, with no sync between and nothing
  // sent; the other alarms stand.
  it("anAlarmAcknowledgedLeavesTheAlarmsAtOnce", async () => {
    await pairedAs(DEVICE, await testKey());
    await new SecurityState(db).commit({ raise: [chainBroken(7, AT), newDevice(dev("dddddddddddd"), AT, T0, LA)] });
    // hera answers no sync here, as the Swift's rig answers none.
    f.on("GET", "/v1/sync", { hang: true });
    const app = makeApp();
    await app.start(true);
    await settle();
    const sent = f.requests.length;
    expect(alarmsOf(app).map(([id]) => id)).toEqual(["chain:7", "device:dddddddddddd"]);
    await clock.advance(5_000);
    await app.acknowledge("chain:7");
    expect(alarmsOf(app).map(([id]) => id)).toEqual(["device:dddddddddddd"]);
    expect([await auditKept("alarm:chain:7"), await auditKept("alarm:device:dddddddddddd")])
      .toMatchObject([{ acknowledged_at: formatWireTime(T0 + 5_000) }, { acknowledged_at: null }]);
    // The device's own alarm too, and with it the device is one this browser alarms on no more.
    await app.acknowledge("device:dddddddddddd");
    expect([app.alarms.get(), await auditKept("acknowledged")]).toEqual([[], ["dddddddddddd"]]);
    // One that does not stand changes nothing, and nothing was sent to hera by any of it.
    await app.acknowledge("chain:7");
    await app.acknowledge("chain:8");
    expect([app.alarms.get(), f.requests.length]).toEqual([[], sent]);
  });

  // The freshness line on the app as a whole. The app has no line of its
  // own: the page composes it where it draws it (src/ui/FreshnessLine.tsx),
  // from core's segments over the app's cells and its own clock, and
  // `freshness` composes it here from the same cells in the same way
  // (test/ui/health.test.ts pins that hand-over in the component's source).
  const STALE: Answer = { status: 401, json: refusal("signature_stale", "Request refused: this device's clock is off by more than a minute.") };
  const CLOCK = "This device's clock differs from hera's by more than a minute.";
  const SERVED = "c".repeat(64);
  // The health of the sample stream-basic, the Swift fake's: clio unreachable since 21:02. `more` stands beside its own keys.
  const basicHealth = (more: object = {}): unknown => ({ ...(JSON.parse(fixture("stream-basic")) as { health: object }).health, ...more });

  function freshness(app: InboxApp): string {
    return freshnessText(freshnessSegments({
      state: app.syncState.get().name, connection: app.connection.get(), alarms: app.alarms.get().length, health: app.health.get(), counts: app.counts.get(),
      updateReady: updateIsReady(app.update.state.get()), nowMs: clock.now(), timeZone: LA,
    }));
  }

  // Answers each request with the next of `answers`, in their order, and every later one with the last.
  function inTurn(...answers: Answer[]): () => Answer {
    let next = 0;
    return () => {
      const answer = answers[Math.min(next, answers.length - 1)]!;
      next += 1;
      return answer;
    };
  }

  // Three things differ from the Swift's line, each by the design. The
  // build's segment is `Update ready` (9.3): a browser has no profile to
  // expire, and learns of another bundle from hera's health alone, so it
  // reads nothing of the build before a sync brings one. A request refused
  // for its clock shows the device's own line (7.4), where the Swift shows
  // hera's reason. And the line has no segment for what could not be read
  // (C10.2 lists none): the count is the app's cell `unreadable`, whose
  // words are `itemsCouldNotBeRead`.
  it("freshnessReadsTheConnectionTheRefusalTheBuildAndWhatCouldNotBeRead", async () => {
    await pairedAs(DEVICE, await testKey());
    // No answer at first; then hera refuses for the clock; then it serves, with clio unreachable and another bundle than the page's own.
    f.on("GET", "/v1/sync", inTurn({ fail: true }, STALE,
      page({ events: [itemEvent(1001, "c17-poll")], next: 1001, head: 1001, health: basicHealth({ web: { bundle: SERVED, origin: ORIGIN } }) })));
    const app = makeApp();
    await app.start(true);
    await settle();
    expect(freshness(app)).toBe("Offline");
    await clock.advance(1_000);
    expect(freshness(app)).toBe(CLOCK);
    await clock.advance(2_000);
    expect(freshness(app)).toBe("Live \u00B7 synced 0 s ago \u00B7 clio unreachable 1h \u00B7 Update ready");
    // An event of the stream that cannot be read, the Swift's: counted, and said in the count's own words.
    streams[0]!.push(sseOf({ seq: 1013, at: "2026-11-07T22:20:05.000Z", type: "item", data: { id: 7 } }));
    await settle();
    expect([freshness(app), itemsCouldNotBeRead(app.unreadable.get())])
      .toEqual(["Live \u00B7 synced 0 s ago \u00B7 clio unreachable 1h \u00B7 Update ready", "1 item could not be read"]);
    expect(faults).toEqual([]);
  });

  // The sync and the stream are one loop here (7.4): a sync is the engine's
  // own, made when its stream ends, where the Swift asks for one by a network
  // change under a stream that stays open. So the refusal stands until the
  // next sync reaches head and the stream is open again, and a frame of that
  // stream is then heard as the Swift's is.
  it("aRefusalGivesWayOnceTheStreamIsHeardAgain", async () => {
    await pairedAs(DEVICE, await testKey());
    const served = page({ events: [itemEvent(1001, "c17-poll")], next: 1001, head: 1001, health: basicHealth() });
    f.on("GET", "/v1/sync", inTurn(served, STALE, served));
    const app = makeApp();
    await app.start(true);
    await settle();
    expect(freshness(app)).toBe("Live \u00B7 synced 0 s ago \u00B7 clio unreachable 1h");
    // The stream ends, and the sync that follows is refused for the clock.
    closeStream(streams[0]!);
    await clock.advance(1_000);
    expect(freshness(app)).toBe(CLOCK + " \u00B7 clio unreachable 1h");
    // It stands while hera is not heard, and gives way once the next sync has reached head and the stream is open.
    await clock.advance(1_999);
    expect(freshness(app)).toBe(CLOCK + " \u00B7 clio unreachable 1h");
    await clock.advance(1);
    expect([freshness(app), streams.length]).toEqual(["Live \u00B7 synced 0 s ago \u00B7 clio unreachable 1h", 2]);
    await clock.advance(5_000);
    expect(freshness(app)).toBe("Live \u00B7 synced 5 s ago \u00B7 clio unreachable 1h");
    streams[1]!.push(sseOf({ seq: 1013, at: "2026-11-07T22:20:06.000Z", type: "fleet2", data: {} }));
    await settle();
    expect(freshness(app)).toBe("Live \u00B7 synced 0 s ago \u00B7 clio unreachable 1h");
  });

  // Five alarms raised in the store before the page opens, of the four kinds
  // a browser has: a second break stands where the Swift has the alarm of a
  // Face ID change (5.1). hera answers no sync, as the Swift's rig answers
  // none, so the line's first segment is the never-synced `Offline`.
  //
  // The Swift's two rounds of acknowledgement are pressed as it presses
  // them, and the counts are the web's (J51): a rewound
  // audit's alarm takes no acknowledgement and stands until a new pairing,
  // so the line never comes down to the Swift's bare `Offline`. The first
  // round leaves two, the rewind's and the last, the stranger's; the second,
  // on the first that stands, is on the rewind's own and leaves both; and
  // with the stranger's acknowledged the one that stands is the rewind's.
  it("theFreshnessLineCountsTheAlarmsThatStand", async () => {
    await pairedAs(DEVICE, await testKey());
    await new SecurityState(db).commit({ raise: [chainBroken(7, AT), chainRewound(9, AT), stranger("6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", "iPhone", AT),
      newDevice(dev("9f2a3b4c5d6e", { name: "iPad" }), AT, T0, LA), chainBroken(11, AT)] });
    f.on("GET", "/v1/sync", { hang: true });
    const app = makeApp();
    await app.start(true);
    await settle();
    expect(app.alarms.get().length).toBe(5);
    expect(freshness(app)).toBe("Offline \u00B7 5 alarms");
    for (const alarm of app.alarms.get().slice(0, -1)) await app.acknowledge(alarm.id);
    expect(freshness(app)).toBe("Offline \u00B7 2 alarms");
    expect(app.alarms.get().map((alarm) => alarm.id)).toEqual(["rewind:9", "stranger:6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b"]);
    await app.acknowledge(app.alarms.get()[0]!.id);
    expect(freshness(app)).toBe("Offline \u00B7 2 alarms");
    await app.acknowledge("stranger:6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b");
    expect([freshness(app), app.alarms.get().map((alarm) => alarm.id)]).toEqual(["Offline \u00B7 1 alarm", ["rewind:9"]]);
  });

  // An engine is one loop, so no two syncs of one page are ever out (7.4):
  // the sync that is on its way when hera revokes is another window's of the
  // browser, over the same database (7.8). The second window meets the
  // revocation and wipes; the first window's page of the sync then arrives,
  // with an item and a cursor to keep. What the Swift test holds, holds: the
  // key is gone, no item is kept and the cursor reads 0, and the first
  // window ends unpaired.
  //
  // And it signs nothing and writes nothing after the revocation: its page
  // finds the cache emptied under it, and before its engine takes its place
  // in the cache again the app looks at the database's key (the engine's
  // `onMoved`), finds none, and ends what worked for the pairing. The
  // parity pass's Task 2 (W7) found this test's gap and mended it: until
  // then the engine took its place at once, which gave the emptied store a
  // new `epoch`, and asked for its sync again under the key it held in
  // memory, the revoked device's, the look at the key being made only where
  // the engine's state turns to `syncing`, which it already was.
  it("aSyncOnItsWayWhenHeraRevokesNeitherSignsNorWritesAfterIt", async () => {
    await pairedAs(DEVICE, await testKey());
    const held = gate<Answer>();
    // The first window's sync is held on its way; hera refuses every sync after it.
    f.on("GET", "/v1/sync", ((answers) => () => answers.shift() ?? REVOKED)([held.promise] as (Answer | Promise<Answer>)[]));
    const one = makeApp();
    await one.start(true);
    await settle();
    expect([one.phase.get(), one.syncState.get(), asked()]).toEqual(["paired", { name: "syncing" }, [OPEN_ITEMS, FIRST_SYNC]]);
    // hera revokes the device: the second window's sync is refused, and it wipes the browser's stores. Its cache is the
    // one the first window's read of the open items confirmed, so it begins with a sync.
    const two = await secondWindow();
    await two.start(true);
    await settle();
    expect([two.phase.get(), await recordCounts(), asked().slice(2)]).toEqual(["unpaired", [0, 0, 0, 0, 0, 0, 0, 0, 0], [FIRST_SYNC]]);
    // The first window's page arrives.
    held.open(ONE_ITEM());
    await settle();
    // The Swift's three: no key, no item and no cursor; and the window is unpaired, with no session.
    expect([await keys.active(), await keys.pending(), await cache.cursor(), await cache.item(POLL)]).toEqual([null, null, 0, null]);
    expect([one.phase.get(), one.device.get(), one.session.get(), one.syncState.get(), one.counts.get()]).toEqual(["unpaired", null, null, NO_STATE, null]);
    // No request after the revocation, and the stores are empty: the store `cache` holds no key, an engine's `epoch` least of all.
    expect(f.requests.slice(3).map((sent) => [keyId(sent), sent.path + "?" + sent.query])).toEqual([]);
    expect([await requested(db.transaction("cache").objectStore("cache").getAllKeys()), await recordCounts()]).toEqual([[], [0, 0, 0, 0, 0, 0, 0, 0, 0]]);
    // Nothing of the old pairing asks again, whatever the page does, and nothing is written.
    one.setVisible(false);
    one.setVisible(true);
    one.online();
    await clock.advance(120_000);
    expect([f.requests.length, await recordCounts(), faults]).toEqual([3, [0, 0, 0, 0, 0, 0, 0, 0, 0], []]);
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
    old.rowsShown([IDS.ares]);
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
