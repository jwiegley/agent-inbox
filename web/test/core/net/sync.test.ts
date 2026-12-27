// The sync engine (the design, 7.4; C2.4, C2.5): the states it takes and what
// moves it from each, a page and what it writes and reports, the resync after
// a 410, the stream's frames one by one, the delays, revocation, and the page
// hidden and shown again.
//
// Each test has an engine over a real Cache on a database of its own, a real
// GatewayClient over the scripted fetch, and the tests' clock. No test reaches
// a network or waits for real time.
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { itemsCouldNotBeRead } from "../../../src/core/lines";
import { GatewayClient, GatewayError } from "../../../src/core/net/client";
import type { Identity } from "../../../src/core/net/client";
import { HerasClock } from "../../../src/core/net/herasClock";
import { AUDIT_PAGE_GAP_MS, FAR_BEHIND_EVENTS, OwedUnsettled, SyncEngine, faultReport } from "../../../src/core/net/sync";
import type { FaultKind, SyncChange, SyncDeps } from "../../../src/core/net/sync";
import { Cache, cachedForm } from "../../../src/core/store/cache";
import type { Found, PageWrite, Stand } from "../../../src/core/store/cache";
import { committed, openDb, requested } from "../../../src/core/store/db";
import type { StoreName } from "../../../src/core/store/db";
import { conditionKey, draftKey } from "../../../src/core/store/drafts";
import { connectionSegment } from "../../../src/core/stream/freshness";
import { DecodeError } from "../../../src/core/wire/decode";
import { decodeDevice } from "../../../src/core/wire/device";
import type { Device } from "../../../src/core/wire/device";
import { decodeChatMessage, decodeHold } from "../../../src/core/wire/events";
import { decodeHealth } from "../../../src/core/wire/health";
import { decodeItem, hasUnknownValues, withheldForm } from "../../../src/core/wire/item";
import type { Item } from "../../../src/core/wire/item";
import { parseJson, parseJsonByParts } from "../../../src/core/wire/json";
import type { JsonObject, JsonValue } from "../../../src/core/wire/json";
import { decodeCounts } from "../../../src/core/wire/sync";
import { TestClock, settle } from "../../support/clock";
import { GENERATOR_B64URL, T0, scalarOneKey } from "../../support/keys";
import { fixture } from "../../support/node";
import { itemEvent, refusal, sseOf, syncPage } from "../../support/pages";
import { ORIGIN, ScriptedFetch, StreamScript } from "../../support/scriptedFetch";
import type { Answer } from "../../support/scriptedFetch";
import { wipeAll } from "../../support/stores";

const BUILD = "a".repeat(64);
const OWN = "7c1e2b9a40d3";
// The ids of the samples c17-poll, prose-yesno and answered, and the chat of MESSAGE.
const POLL = "qna:2b3b5c56de32";
const YESNO = "qna:4a5b6c7d8e9f";
const ANSWERED = "qna:e1e2e3e4e5e6";
const CHAT = "chat:48d63b54-1793914207";

// The counts and the audit page of every page syncPage makes, as the engine reads them.
const COUNTS = { unread: 2, blocking: 1, rest: 1, badge: 1, check: 0, unreachable: {} };
const AUDIT = { records: [], head: 0, more: false, base: { seq: 0, hash: "0".repeat(64) } };

// hera's refusals, as the contracts and the Swift tests spell them.
const STALE_LINE = "Request refused: this device's clock is off by more than a minute.";
const RESYNC: Answer = { status: 410, json: { error: { code: "resync", reason: "Too far behind: reloading.", args: { oldest: 900, head: 3000 }, retry_after_s: null } } };
const REVOKED: Answer = { status: 403, json: refusal("device_revoked", "This device was revoked.") };
const STALE: Answer = { status: 401, json: refusal("signature_stale", STALE_LINE) };
const NOT_FOUND: Answer = { status: 404, json: refusal("not_found", "Item not found.") };

// SyncEngineContractTests' message and hold, as the wire carries them.
const MESSAGE = {
  chat_id: CHAT, message_id: "m-1000", seq: 1000, rev: 1, from: "agent", via: null, device_id: null, at: "2026-11-07T22:29:50.000Z",
  text: "Shall I also migrate the 2025 archive now?", format: "markdown", ask: "Shall I also migrate the 2025 archive now?",
  binding: "9a8b7c6d5e4f3a2b1c0d9e8f", divider: null, after_other_input: false, delivery: null, withheld: false,
};
const HOLD = {
  hold_id: "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", device_id: OWN, op: "answer", target: POLL, targets: null, state: "held",
  due_at: "2026-11-07T22:20:08.123Z", reason: null,
};
const COUNTS_FRAME = 'event: counts\ndata: {"unread": 0, "blocking": 0, "rest": 0, "badge": 0, "check": 0, "unreachable": {}}\n\n';

let f: ScriptedFetch;
let clock: TestClock;
// The browser's storage: every connection to it is one tab's or window's.
let factory: IDBFactory;
let db: IDBDatabase;
let cache: Cache;
let identity: Identity;
let client: GatewayClient;
// The body of the stream that `GET /v1/stream` last answered with: each opening gets a body of its own.
let s: StreamScript;
let engine: SyncEngine;
// Every value the state cell took, by name.
let states: string[];
// Every change the engine reported, in order.
let changes: SyncChange[];
// How many times onRevoked was called.
let wipes: number;
// The ids onDigestMismatch was given, in order.
let mismatches: string[];
// Every fault onFault was told, in order: its kind, and what the page's console is given for it.
let faults: [FaultKind, string][];

// When the bench's cache was last confirmed, a minute before the tests' clock starts.
const CONFIRMED_AT = T0 - 60_000;

// Makes `of`, a cache that holds nothing, one that a sync has confirmed at
// hera's head of then, 0, as a resync leaves it there. Every bench begins on
// such a cache, so that its engine's first round is the catch-up from 0 that
// most tests here are about. A fresh cache, which no sync has confirmed, goes
// by the resync and asks no page from 0 (the head of sync.ts): the tests of
// that empty the bench's cache first (`cache.empty()`).
async function confirmed(of: Cache): Promise<void> {
  if ((await of.replaceAll([], 0, CONFIRMED_AT, await of.stand())) === null) throw new Error("the bench's cache was not confirmed");
}

// A bench of its own for a test, or for a second part of one: nothing of the last is kept.
async function setUp(): Promise<void> {
  f = new ScriptedFetch();
  clock = new TestClock();
  factory = new IDBFactory();
  db = await openDb(factory);
  cache = new Cache(db);
  await confirmed(cache);
  identity = { deviceId: OWN, privateKey: await scalarOneKey(), point: GENERATOR_B64URL };
  client = new GatewayClient({ fetch: f.fetch, origin: ORIGIN, identity: async () => identity, now: clock.now, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
  s = new StreamScript();
  f.on("GET", "/v1/stream", () => {
    s = new StreamScript();
    return { status: 200, stream: s };
  });
  states = [];
  changes = [];
  wipes = 0;
  mismatches = [];
  faults = [];
  engine = makeEngine();
}

// An engine over the bench, with `over` in place of its parts. It becomes the
// bench's engine, and the lists above are its own from then on.
function makeEngine(over: Partial<SyncDeps> = {}): SyncEngine {
  engine?.stop();
  states = [];
  changes = [];
  const made = new SyncEngine({
    client, cache, build: BUILD, lastSyncedMs: null,
    now: clock.now, sleep: clock.sleep, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout,
    onChange: (change) => { changes.push(change); },
    onRevoked: async () => { wipes += 1; },
    onFault: (kind, error) => { faults.push([kind, faultReport(kind, error)]); },
    // What the bench stands in for the owner's parts with: a clock of the engine's own, a cache that is still the key's,
    // a check of the audit that verified none, and no check of the served digests.
    clock: new HerasClock(), onMoved: async () => {}, auditAfter: async () => ({ seq: 0, verified: false }), checkDigests: () => false,
    onDigestMismatch: () => {},
    ...over,
  });
  made.state.subscribe((state) => { states.push(state.name); });
  engine = made;
  return made;
}

beforeEach(setUp);
afterEach(() => {
  engine.stop();
});

// A wire sample as the document it spells.
function sample(name: string): JsonObject {
  return parseJson(fixture(name)) as JsonObject;
}

// The sample as the engine reads it.
function item(name: string, overrides: JsonObject = {}): Item {
  return decodeItem({ ...sample(name), ...overrides });
}

// The snapshot that itemEvent(seq, name, overrides) carries, as the engine reads it.
function shot(seq: number, name: string, overrides: JsonObject = {}): Item {
  return item(name, { seq, ...overrides });
}

// The sample as the cache keeps it, which is what a reload reads back.
function keptForm(name: string): Item {
  const form = cachedForm(item(name));
  if (form === null) throw new Error("the wire sample " + name + " is in no run of the stream");
  return form;
}

// A page of C2.4 as hera's answer.
function page(p: Parameters<typeof syncPage>[0]): Answer {
  return { status: 200, json: syncPage(p) };
}

// SyncEngineContractTests' two audit records: the body's digest and the chain's hash of each.
const BODY1 = "2c8a995c328928f6b690413cb5e4c8070f65f275a7cc2aa573b9fd4fad0dae13";
const HASH1 = "a082696710ffad16784689a16a63a57d0b5fd400908122bb52781d1861b8c862";
const BODY2 = "b73f69eaf157bc399acb4b111cae77140471b00d64c716e47fc3cac75e4caff6";
const HASH2 = "23e197243b359ee3b640f5427dd928177819ec4f6b49b0953c7f2d2f66b7008b";

// An audit record's summary as SyncEngineContractTests.record makes it.
function auditRecord(seq: number, body: string, hash: string): JsonObject {
  return { seq, body_sha256: body, hash, op: "answer", device_id: null, answer_id: null, message_id: null };
}

// A page of C2.4 as hera's answer, with `audit` in place of syncPage's empty audit page: its records, none unless given, its head, and whether it has more.
function auditPage(p: Parameters<typeof syncPage>[0], audit: { records?: JsonObject[]; head: number; more?: boolean }): Answer {
  return { status: 200, json: { ...(syncPage(p) as object), audit: { records: audit.records ?? [], head: audit.head, more: audit.more ?? false, base: AUDIT.base } } };
}

// The answers in turn, one for each request; the last stands for every request after it.
function inTurn(...answers: Answer[]): () => Answer {
  let asked = 0;
  return () => {
    const answer = answers[Math.min(asked, answers.length - 1)];
    asked += 1;
    if (answer === undefined) throw new Error("no answer was scripted");
    return answer;
  };
}

// Every request so far, as its path and query.
function asked(): string[] {
  return f.requests.map((r) => r.path + "?" + r.query);
}

// The cursor each sync so far was asked from: the first item of its query.
function syncsAfter(): string[] {
  return f.requests.filter((r) => r.path === "/v1/sync").map((r) => r.query.split("&")[0] ?? "");
}

// A change that carries nothing but `over`.
function change(over: Partial<SyncChange> = {}): SyncChange {
  return { items: [], snapshots: [], unread: [], messages: [], holds: [], counts: null, health: null, roster: null, fleet: null, audit: null, serverTime: null, resynced: false,
    revoked: false, ...over };
}

// What a page of syncPage reports when it brings nothing but `over`.
function pageChange(over: Partial<SyncChange> = {}): SyncChange {
  return change({ counts: COUNTS, roster: [], audit: AUDIT, ...over });
}

// An event of the log as SyncEngineContractTests.event makes it.
function event(seq: number, type: string, data: unknown): unknown {
  return { seq, at: "2026-11-07T22:20:00.000Z", type, data };
}

// A device of the roster as SyncEngineContractTests.device makes it.
function device(id: string, name: string, state: string = "active"): JsonObject {
  return {
    device_id: id, name, platform: "ios", key_storage: "secure-enclave", state, awaiting: [], paired_at: "2026-11-07T20:00:00.000Z",
    revoked_at: null, approved_by: "terminal", sig_key_sha256: "1".repeat(64), roster_key_sha256: "2".repeat(64), build: null,
  };
}

// A frame of the stream from its lines, with the blank line that ends it.
function frame(...lines: string[]): string {
  return lines.join("\n") + "\n\n";
}

// The page made visible over a sync whose one page reaches `head`, and the stream open after it.
async function goLive(head: number = 1001, events: unknown[] = [itemEvent(1001, "c17-poll")]): Promise<void> {
  f.on("GET", "/v1/sync", page({ events, next: head, head }));
  engine.setVisible(true);
  await settle();
  expect(engine.state.get()).toEqual({ name: "live" });
}

// A write of another tab or window, or of an earlier open: an event stored by a writer that stands where the cache does.
async function stored(seq: number, change: { item?: Item; device?: Device }, by: Cache = cache): Promise<void> {
  await by.applyEvent(seq, change, await by.stand());
}

// Every record of the store `cache`, by its key.
async function records(): Promise<[string, unknown][]> {
  const store = db.transaction("cache").objectStore("cache");
  const [keys, values] = await Promise.all([requested(store.getAllKeys()), requested(store.getAll())]);
  return keys.map((key, index) => [String(key), values[index] as unknown]);
}

// The ids of the snapshots the cache holds.
async function cachedIds(): Promise<string[]> {
  return (await cache.read()).items.map((kept) => kept.id);
}

describe("the machine (7.4)", () => {
  it("the engine starts hidden, with the time of the last sync it was given and nothing heard", () => {
    expect(engine.state.get()).toEqual({ name: "hidden" });
    expect(engine.connection.get()).toEqual({ lastHeardMs: null, lastSyncedMs: null, refusalLine: null, clockOff: false, fault: null });
    expect(engine.unreadable.get()).toBe(0);
    // SyncEngineContractTests.revocationWipesClearsTheBadgeAndSaysSo's first line: the last sync of an earlier open.
    expect(makeEngine({ lastSyncedMs: 1_794_000_000_000 }).connection.get()).toEqual({ lastHeardMs: null, lastSyncedMs: 1_794_000_000_000, refusalLine: null, clockOff: false, fault: null });
    expect(f.requests).toEqual([]);
    expect(clock.pending).toBe(0);
  });

  it("theStatesFollow74", async () => {
    f.on("GET", "/v1/sync", { status: 200, json: syncPage({ events: [itemEvent(1001, "c17-poll")], next: 1001, head: 1001 }) });
    f.on("GET", "/v1/stream", { status: 200, stream: s });
    engine.setVisible(true); await settle();
    expect(states).toEqual(["syncing", "connecting", "live"]);
    expect(f.requests.map((r) => r.path + "?" + r.query)).toEqual(["/v1/sync?after=0&limit=500&audit_after=0&build=" + BUILD, "/v1/stream?after=1001"]);
    expect(engine.connection.get()).toEqual({ lastHeardMs: T0, lastSyncedMs: T0, refusalLine: null, clockOff: false, fault: null });
  });

  it("aDeadStreamLeavesLiveAndSyncsAgain", async () => {
    await goLive();
    const first = s;
    // No byte:
    await clock.advance(45_000);
    expect(engine.state.get()).toEqual({ name: "backoff", untilMs: T0 + 46_000 });     // the stream lived 45 s: the first delay, 1 s
    expect(first.cancelled).toBe(true);
    await clock.advance(1_000);
    expect(states.slice(-3)).toEqual(["syncing", "connecting", "live"]);               // the sync comes before the stream reopens
    expect(f.requests.map((r) => r.path)).toEqual(["/v1/sync", "/v1/stream", "/v1/sync", "/v1/stream"]);
    expect(s).not.toBe(first);
    expect(s.cancelled).toBe(false);
  });

  it("goingHiddenAbortsTheStreamAndVisibleSyncsFirst", async () => {
    await goLive();
    const before = engine.connection.get();
    await clock.advance(7_000);
    engine.setVisible(false);
    expect(engine.state.get()).toEqual({ name: "hidden" });
    await settle();
    expect(s.cancelled).toBe(true);
    expect(clock.pending).toBe(0);
    expect(engine.connection.get()).toBe(before);                                      // a hidden page is no news of hera
    expect(states).toEqual(["syncing", "connecting", "live", "hidden"]);
    engine.setVisible(false);                                                          // hidden already: nothing
    expect(states).toHaveLength(4);
    engine.setVisible(true);
    expect(engine.state.get()).toEqual({ name: "syncing" });
    await settle();
    expect(f.requests.map((r) => r.path)).toEqual(["/v1/sync", "/v1/stream", "/v1/sync", "/v1/stream"]);
    expect(states.slice(4)).toEqual(["syncing", "connecting", "live"]);
    engine.setVisible(true);                                                           // visible already: nothing
    await settle();
    expect(f.requests).toHaveLength(4);
  });

  it("a sync on its way when the page is hidden is given up, and the next begins as if it had never gone", async () => {
    f.on("GET", "/v1/sync", { hang: true });
    engine.setVisible(true);
    await settle();
    expect(engine.state.get()).toEqual({ name: "syncing" });
    engine.setVisible(false);
    await settle();
    expect(f.requests[0]?.init.signal?.aborted).toBe(true);
    expect([engine.state.get(), clock.pending, changes]).toEqual([{ name: "hidden" }, 0, []]);
    expect(engine.connection.get()).toEqual({ lastHeardMs: null, lastSyncedMs: null, refusalLine: null, clockOff: false, fault: null });
    f.on("GET", "/v1/sync", page({ next: 0, head: 0 }));
    engine.setVisible(true);
    await settle();
    expect(states).toEqual(["syncing", "hidden", "syncing", "connecting", "live"]);
  });

  it("a page hidden while it waits out a delay drops the wait, and syncs at once when it is shown", async () => {
    f.on("GET", "/v1/sync", { fail: true });
    engine.setVisible(true);
    await settle();
    expect(engine.state.get()).toEqual({ name: "backoff", untilMs: T0 + 1_000 });
    engine.setVisible(false);
    expect([engine.state.get(), clock.pending]).toEqual([{ name: "hidden" }, 0]);
    await clock.advance(60_000);
    expect(f.requests).toHaveLength(1);
    engine.setVisible(true);
    await settle();
    expect(f.requests).toHaveLength(2);
    // The delays start again with the page's return, as the Swift loop's do with each run.
    expect(engine.state.get()).toEqual({ name: "backoff", untilMs: T0 + 61_000 });
  });

  it("a page written as the page is hidden is still reported, and is no news of hera", async () => {
    // The page's write is on its way when the page goes hidden: it lands, and the cursor with it.
    class HidingCache extends Cache {
      override applyPage(write: PageWrite, at: Stand): Promise<Found> {
        engine.setVisible(false);
        return super.applyPage(write, at);
      }
    }
    cache = new HidingCache(db);
    makeEngine({ cache });
    f.on("GET", "/v1/sync", page({ events: [itemEvent(1001, "c17-poll")], next: 1001, head: 1001 }));
    engine.setVisible(true);
    await settle();
    expect(await cache.cursor()).toBe(1001);
    expect(changes).toEqual([pageChange({ items: [POLL], snapshots: [shot(1001, "c17-poll")], serverTime: "2026-11-07T22:20:05.311Z" })]);
    expect(engine.connection.get()).toEqual({ lastHeardMs: null, lastSyncedMs: null, refusalLine: null, clockOff: false, fault: null });
    expect([states, asked().length, clock.pending]).toEqual([["syncing", "hidden"], 1, 0]);
  });

  it("aPageHiddenWhileTheRoundReadsTheCacheStaysHiddenAndSyncsWhenItIsShown", async () => {
    // The round reads the cache before it takes `syncing`, and again, once its sync has reached head, before it takes
    // `connecting`: a page hidden during either read is hidden, and no state of that round comes after it.
    for (const read of ["owed", "syncedAt"]) {
      await setUp();
      let hides = true;
      const hideAt = (at: string): void => {
        if (!hides || at !== read) return;
        hides = false;
        engine.setVisible(false);
      };
      class HidingCache extends Cache {
        override syncedAt(): Promise<number | null> {
          hideAt("syncedAt");
          return super.syncedAt();
        }
        override owed(): Promise<string[]> {
          hideAt("owed");
          return super.owed();
        }
      }
      makeEngine({ cache: new HidingCache(db) });
      f.on("GET", "/v1/sync", page({ next: 0, head: 0 }));
      engine.setVisible(true);
      await settle();
      expect([states, engine.state.get(), clock.pending], read).toEqual([["syncing", "hidden"], { name: "hidden" }, 0]);
      expect(f.requests.filter((r) => r.path === "/v1/stream"), read).toEqual([]);
      engine.setVisible(true);
      await settle();
      expect(states.slice(2), read).toEqual(["syncing", "connecting", "live"]);
    }
  });

  it("stop ends everything, leaves the state as it is, and the engine does nothing more", async () => {
    await goLive();
    const [connection, reported] = [engine.connection.get(), changes.length];
    engine.stop();
    await settle();
    expect(s.cancelled).toBe(true);
    expect([engine.state.get(), clock.pending]).toEqual([{ name: "live" }, 0]);
    engine.setVisible(false);
    engine.setVisible(true);
    engine.online();
    await clock.advance(120_000);
    expect([engine.state.get(), f.requests.length, changes.length]).toEqual([{ name: "live" }, 2, reported]);
    expect(engine.connection.get()).toBe(connection);

    // In a delay: the wait is gone, and no sync follows it.
    await setUp();
    f.on("GET", "/v1/sync", { fail: true });
    engine.setVisible(true);
    await settle();
    engine.stop();
    expect(clock.pending).toBe(0);
    await clock.advance(120_000);
    expect([engine.state.get(), f.requests.length]).toEqual([{ name: "backoff", untilMs: T0 + 1_000 }, 1]);
  });
});

describe("a page (C2.4)", () => {
  it("catchUpLoopsUntilHead", async () => {
    f.on("GET", "/v1/sync", inTurn(page({ next: 500, head: 1012 }), page({ next: 1000, head: 1012 }), page({ next: 1012, head: 1012 })));
    engine.setVisible(true);
    await settle();
    expect(syncsAfter()).toEqual(["after=0", "after=500", "after=1000"]);
    expect(await cache.cursor()).toBe(1012);
    // A page short of head asks the next and is no change of state.
    expect(states).toEqual(["syncing", "connecting", "live"]);
  });

  // The first half of SyncEngineTests.appliesTheFixtureAndSetsTheBadge: the
  // log of the sample stream-basic, as the Swift's FakeGateway serves it. The
  // badge is W5's.
  it("appliesTheFixtureAndSetsTheBadge", async () => {
    const basic = parseJson(fixture("stream-basic")) as { events: { seq: number; item: string }[]; messages: { seq: number; message: string }[]; counts: JsonValue };
    const listed = (parseJson(fixture("chat-messages")) as { messages: JsonObject[] }).messages;
    const messages = basic.messages.map((entry) => event(entry.seq, "message", listed.find((message) => message["message_id"] === entry.message)));
    const items = basic.events.map((entry) => itemEvent(entry.seq, entry.item));
    f.on("GET", "/v1/sync", page({ events: [...messages, ...items], next: 1012, head: 1012, counts: basic.counts }));
    engine.setVisible(true);
    await settle();
    expect(engine.state.get()).toEqual({ name: "live" });
    const kept = await cache.read();
    expect([kept.items.length, kept.cursor, kept.counts?.badge]).toEqual([11, 1012, 6]);
    expect([changes.length, changes[0]?.items.length, changes[0]?.messages.length]).toEqual([1, 12, 3]);
  });

  it("unknownEventAdvancesCursor", async () => {
    const events = [
      { seq: 5, at: "2026-11-07T22:20:00.000Z", type: "fleet2", data: {} },
      { seq: 6, at: "2026-11-07T22:20:01.000Z", type: "item", data: { id: 7 } },
      { seq: 7, at: "2026-11-07T22:20:02.000Z", type: "item", data: sample("c17-poll") },
    ];
    f.on("GET", "/v1/sync", page({ events, next: 7, head: 7 }));
    engine.setVisible(true);
    await settle();
    expect(engine.state.get()).toEqual({ name: "live" });
    expect([await cache.cursor(), await cachedIds()]).toEqual([7, [POLL]]);
  });

  it("aPageWritesItsEventsAndSaysWhatItWrote", async () => {
    const events = [event(1, "item", sample("c17-poll")), event(2, "message", MESSAGE), event(3, "hold", HOLD), event(4, "roster", device("bbbbbbbbbbbb", "iPad"))];
    const counts = { unread: 0, blocking: 0, rest: 0, badge: 3, check: 0, unreachable: {} };
    f.on("GET", "/v1/sync", page({ events, next: 4, head: 4, roster: [device(OWN, "iPhone")], counts, health: {}, serverTime: "2026-11-07T22:20:05.000Z" }));
    engine.setVisible(true);
    await settle();
    expect(engine.state.get()).toEqual({ name: "live" });
    // A page that reaches head carries its server_time in its change.
    expect(changes).toEqual([change({
      items: [POLL], snapshots: [item("c17-poll")], messages: [decodeChatMessage(MESSAGE)], holds: [decodeHold(HOLD)], counts, health: decodeHealth({}),
      roster: [decodeDevice(device(OWN, "iPhone"))], audit: AUDIT, serverTime: "2026-11-07T22:20:05.000Z",
    })]);
    // The page's roster is the whole roster; its roster event is not read. A
    // message and a hold are the change's alone: the cache keeps neither (7.3).
    const kept = await cache.read();
    expect(kept.roster?.map((entry) => entry.device_id)).toEqual([OWN]);
    expect([kept.counts?.badge, kept.health, await cachedIds()]).toEqual([3, decodeHealth({}), [POLL]]);
  });

  it("two events of one item in a page name it once, and the later snapshot is the one kept", async () => {
    const events = [itemEvent(1, "c17-poll", { state: "marked_read" }), itemEvent(2, "c17-poll")];
    f.on("GET", "/v1/sync", page({ events, next: 2, head: 2 }));
    engine.setVisible(true);
    await settle();
    expect(changes[0]?.items).toEqual([POLL]);
    // Its snapshots are both, in the order they came.
    expect(changes[0]?.snapshots).toEqual([shot(1, "c17-poll", { state: "marked_read" }), shot(2, "c17-poll")]);
    expect((await cache.read()).items.map((kept) => kept.state)).toEqual(["open"]);
  });

  it("onlyThePageThatReachesHeadCarriesItsServerTime", async () => {
    f.on("GET", "/v1/sync", inTurn(page({ next: 1, head: 2, serverTime: "2026-11-07T22:21:06.000Z" }), page({ next: 2, head: 2, serverTime: "2026-11-07T22:21:07.000Z" })));
    engine.setVisible(true);
    await settle();
    expect(engine.state.get()).toEqual({ name: "live" });
    expect(changes.map((reported) => reported.serverTime)).toEqual([null, "2026-11-07T22:21:07.000Z"]);
    expect(changes.map((reported) => reported.counts)).toEqual([COUNTS, COUNTS]);      // each page still reports its change
  });

  it("a page short of head is written and reported, and is not yet a sync", async () => {
    f.on("GET", "/v1/sync", inTurn(page({ events: [itemEvent(1, "c17-poll")], next: 1, head: 2 }), { fail: true }, page({ next: 2, head: 2 })));
    engine.setVisible(true);
    await settle();
    expect(engine.state.get()).toEqual({ name: "backoff", untilMs: T0 + 1_000 });
    expect(changes).toEqual([pageChange({ items: [POLL], snapshots: [shot(1, "c17-poll")] })]);
    const kept = await cache.read();
    // The time kept is still the one the bench's cache was confirmed at: the page gave it none.
    expect([kept.cursor, kept.items.length, kept.syncedAt]).toEqual([1, 1, CONFIRMED_AT]);
    expect(engine.connection.get()).toEqual({ lastHeardMs: null, lastSyncedMs: null, refusalLine: null, clockOff: false, fault: null });
    // The sync after the delay goes on from where the first came to, and the page that reaches head is the sync.
    await clock.advance(1_000);
    expect(syncsAfter()).toEqual(["after=0", "after=1", "after=1"]);
    expect((await cache.read()).syncedAt).toBe(T0 + 1_000);
    expect(engine.connection.get()).toEqual({ lastHeardMs: T0 + 1_000, lastSyncedMs: T0 + 1_000, refusalLine: null, clockOff: false, fault: null });
  });

  it("the page's audit goes to its change, and each page is asked from the audit seq the device gives", async () => {
    const audit = {
      records: [{ seq: 905, body_sha256: "b73f69eaf157bc399acb4b111cae77140471b00d64c716e47fc3cac75e4caff6", hash: "23e197243b359ee3b640f5427dd928177819ec4f6b49b0953c7f2d2f66b7008b", op: "answer", device_id: OWN, answer_id: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", message_id: null, write_id: null }],
      head: 905, more: false, base: { seq: 0, hash: "0".repeat(64) },
    };
    let verified = 904;
    makeEngine({ auditAfter: async () => ({ seq: verified, verified: true }) });
    f.on("GET", "/v1/sync", () => {
      verified += 1;
      return { status: 200, json: { ...(syncPage({ next: verified - 904, head: 2 }) as JsonObject), audit } };
    });
    engine.setVisible(true);
    await settle();
    expect(asked().slice(0, 2)).toEqual(["/v1/sync?after=0&limit=500&audit_after=904&build=" + BUILD, "/v1/sync?after=1&limit=500&audit_after=905&build=" + BUILD]);
    expect(changes.map((reported) => reported.audit)).toEqual([audit, audit]);
  });

  it("whatCannotBeReadIsCountedAndShown", async () => {
    const events = [{ seq: "one" }, event(2, "item", { id: 7 }), event(3, "fleet2", {}), event(4, "item", sample("c17-poll"))];
    f.on("GET", "/v1/sync", inTurn(page({ events, next: 4, head: 4 }), RESYNC, page({ next: 3000, head: 3000 })));
    f.on("GET", "/v1/items", { status: 200, json: { items: [sample("c17-steward"), { id: 7 }], head: 3000 } });
    expect(engine.unreadable.get()).toBe(0);
    engine.setVisible(true);
    await settle();
    expect(engine.state.get()).toEqual({ name: "live" });
    expect(await cache.cursor()).toBe(4);
    expect(itemsCouldNotBeRead(engine.unreadable.get())).toBe("2 items could not be read");
    // A resync replaces what the skipped elements left stale, and counts its own.
    s.end();
    await clock.advance(1_000);
    expect(states.slice(3)).toEqual(["backoff", "syncing", "resyncing", "syncing", "connecting", "live"]);
    expect(await cache.cursor()).toBe(3000);
    expect(itemsCouldNotBeRead(engine.unreadable.get())).toBe("1 item could not be read");
    expect([itemsCouldNotBeRead(1), itemsCouldNotBeRead(12)]).toEqual(["1 item could not be read", "12 items could not be read"]);
  });

  it("aPageThatGoesNowhereEndsTheSync", async () => {
    f.on("GET", "/v1/sync", page({ next: 0, head: 9 }));
    engine.setVisible(true);
    await settle();
    expect(engine.state.get()).toEqual({ name: "backoff", untilMs: T0 + 1_000 });
    expect(f.requests).toHaveLength(1);
    // Asking again from the same cursor would loop, and nothing of such a page is kept.
    expect([changes, (await cache.read()).counts]).toEqual([[], null]);
  });

  // SyncEngineContractTests.aPageOvertakenOnItsWayIsReadAgainFromTheNewCursor, changed by 7.8: the Swift's cursor is
  // one process's own, so a cursor that moved meant this engine had the events. Here it means another tab stored
  // them, so the page is not written over the newer snapshot, and is still reported, from the engine's own place.
  it("aPageOvertakenOnItsWayIsReportedFromTheEnginesOwnPlace", async () => {
    const newer = sample("c17-poll");
    const older = { ...newer, state: "marked_read" };
    const badge = (n: number): JsonObject => ({ ...COUNTS, badge: n });
    let first = true;
    f.on("GET", "/v1/sync", async () => {
      if (!first) return page({ next: 30, head: 30, counts: badge(2) });
      first = false;
      // While the first page is on its way, another tab's stream stores the poll at seq 30 and moves the cursor there.
      await stored(30, { item: decodeItem(newer) });
      return page({ events: [event(20, "item", older)], next: 20, head: 30, counts: badge(1) });
    });
    engine.setVisible(true);
    await settle();
    expect(engine.state.get()).toEqual({ name: "live" });
    // The next page is asked from the engine's own place, not from the cursor the other tab moved, and so is the stream.
    expect(asked().map((request) => request.split("&")[0])).toEqual(["/v1/sync?after=0", "/v1/sync?after=20", "/v1/stream?after=30"]);
    // Neither page was written: the cache was past each, and keeps the newer snapshot and its own cursor.
    const kept = await cache.read();
    expect([kept.items.map((entry) => entry.state), kept.cursor, kept.counts]).toEqual([["open"], 30, null]);
    // Both were reported: the poll by its id, with the snapshot the page brought, which is older than the one the cache keeps.
    expect(changes).toEqual([
      pageChange({ items: [POLL], snapshots: [decodeItem(older)], counts: decodeCounts(badge(1)) }),
      pageChange({ counts: decodeCounts(badge(2)), serverTime: "2026-11-07T22:20:05.311Z" }),
    ]);
  });

  it("a page overtaken on its way that reached head is this engine's sync all the same", async () => {
    let first = true;
    f.on("GET", "/v1/sync", async () => {
      if (!first) return page({ next: 30, head: 30 });
      first = false;
      // hera's head was 20 when it read the page; another tab has the cursor at 30 before the page is back.
      await stored(30, { item: item("c17-poll") });
      return page({ events: [itemEvent(20, "prose-yesno")], next: 20, head: 20 });
    });
    engine.setVisible(true);
    await settle();
    // The engine has what hera held at its head, and its stream brings the rest from its own place.
    expect(asked().map((request) => request.split("&")[0])).toEqual(["/v1/sync?after=0", "/v1/stream?after=20"]);
    expect([await cachedIds(), await cache.cursor()]).toEqual([[POLL], 30]);
    expect(changes).toEqual([pageChange({ items: [YESNO], snapshots: [shot(20, "prose-yesno")], serverTime: "2026-11-07T22:20:05.311Z" })]);
    expect(engine.connection.get().lastSyncedMs).toBe(T0);
  });

  it("aDigestThatDiffersIsReportedWhileTheCheckIsOn", async () => {
    let on = true;
    makeEngine({ checkDigests: () => on, onDigestMismatch: (id) => { mismatches.push(id); } });
    // The poll with another digest than its own, the yes/no as served, and a
    // Positron item, withheld, which has no digest to compute.
    const changed = itemEvent(1, "c17-poll", { display_digest: "0".repeat(64) });
    f.on("GET", "/v1/sync", page({ events: [changed, itemEvent(2, "prose-yesno"), itemEvent(3, "c17-positron")], next: 3, head: 3 }));
    engine.setVisible(true);
    await settle();
    expect(mismatches).toEqual([POLL]);
    // A frame of the stream is checked as a page's item is.
    s.push(sseOf(itemEvent(4, "prose-yesno", { display_digest: "0".repeat(64) })));
    await settle();
    expect(mismatches).toEqual([POLL, YESNO]);
    // It is not looked for while the check is off, nor by an engine that was given none.
    on = false;
    s.push(sseOf(itemEvent(5, "c17-poll", { display_digest: "0".repeat(64) })));
    await settle();
    expect([await cache.cursor(), mismatches]).toEqual([5, [POLL, YESNO]]);
    await setUp();
    f.on("GET", "/v1/sync", page({ events: [changed], next: 1, head: 1 }));
    engine.setVisible(true);
    await settle();
    expect([engine.state.get(), mismatches]).toEqual([{ name: "live" }, []]);
  });
});

// W5's row N2 (C2.4 serves at most 1,000 audit summaries a page), as the
// Swift's `catchUp` has it: a page that reached head whose audit says it has
// more is followed by another while the device's checkpoint, `auditAfter`'s
// `seq`, has moved since the page was asked; by the delay when the page's
// check came to a checkpoint that did not move; and by the stream when the
// check came to none, the chain having broken or the audit ending before the
// checkpoint (`verified` false), under the alarm the device raised. The first
// two are SyncEngineContractTests' own. The checkpoint is the security
// watch's (W5's Task 7), which verifies a change's records inside onChange,
// before the engine asks for it again: here values the test moves the same
// way.
describe("an audit that has more (C2.4)", () => {
  // The Swift's checkpoint and its `verifiedAuditAt` are the watch's, and its
  // badge the badge port's: here the records each change carried, the place
  // each page was asked from, and the counts the cache keeps.
  it("aSyncGoesOnWhileTheAuditHasMore", async () => {
    const badge = (n: number): JsonObject => ({ unread: 0, blocking: 0, rest: 0, badge: n, check: 0, unreachable: {} });
    f.on("GET", "/v1/sync", inTurn(
      auditPage({ next: 1012, head: 1012, counts: badge(3) }, { records: [auditRecord(1, BODY1, HASH1)], head: 2, more: true }),
      auditPage({ next: 1012, head: 1012, counts: badge(4) }, { records: [auditRecord(2, BODY2, HASH2)], head: 2 }),
    ));
    let checkpoint = 0;
    makeEngine({
      auditAfter: async () => ({ seq: checkpoint, verified: true }),
      onChange: (reported) => {
        changes.push(reported);
        checkpoint = reported.audit?.records.at(-1)?.seq ?? checkpoint;
      },
    });
    engine.setVisible(true);
    await settle();
    // The second page waits its gap (W7's Task 28), which the Swift's engine has not: one request so far, and no state but `syncing`.
    expect([f.requests.map((r) => r.path), states]).toEqual([["/v1/sync"], ["syncing"]]);
    await clock.advance(AUDIT_PAGE_GAP_MS);
    expect(engine.state.get()).toEqual({ name: "live" });
    // The second page is asked from the same cursor with the new checkpoint, and the state is `syncing` throughout.
    expect(f.requests.filter((r) => r.path === "/v1/sync").map((r) => r.query.split("&").filter((part) => /^(?:audit_)?after=/.test(part))))
      .toEqual([["after=0", "audit_after=0"], ["after=1012", "audit_after=1"]]);
    expect(states).toEqual(["syncing", "connecting", "live"]);
    expect([changes.map((reported) => reported.audit?.records.map((kept) => kept.seq)), checkpoint]).toEqual([[[1], [2]], 2]);
    expect(changes.map((reported) => reported.audit?.records.map((kept) => kept.hash))).toEqual([[HASH1], [HASH2]]);
    expect(engine.connection.get().lastSyncedMs).toBe(T0 + AUDIT_PAGE_GAP_MS);
    expect([changes.map((reported) => reported.counts?.badge), (await cache.read()).counts?.badge]).toEqual([[3, 4], 4]);
  });

  // The Swift's third line, that `lastSyncAt` stays nil, is not carried: the
  // page at head is kept, with the time of its sync, before the audit's
  // `more` is read, and what says the audit was verified to its head is the
  // watch's `verifiedAtMs`. The page's check came to a
  // checkpoint, the one it began from (no record, no break): the page reads
  // `Offline` under no fault, and the next sync, after the delay, stalls in
  // the same way.
  it("anAuditWithMoreThatDoesNotMoveStallsTheSync", async () => {
    f.on("GET", "/v1/sync", auditPage({ next: 0, head: 0 }, { head: 2, more: true }));
    makeEngine({ auditAfter: async () => ({ seq: 0, verified: true }) });
    engine.setVisible(true);
    await settle();
    expect(engine.state.get()).toEqual({ name: "backoff", untilMs: T0 + 1_000 });
    expect(f.requests.map((r) => r.path)).toEqual(["/v1/sync"]);
    expect(states).toEqual(["syncing", "backoff"]);
    expect(faults).toEqual([]);
    expect(engine.connection.get()).toEqual({ lastHeardMs: T0, lastSyncedMs: T0, refusalLine: null, clockOff: false, fault: null });
    expect(connectionSegment(engine.state.get().name, engine.connection.get(), clock.now(), "America/Los_Angeles")).toBe("Offline \u00B7 last synced 14:20");
    await clock.advance(1_000);
    expect(f.requests.map((r) => r.path)).toEqual(["/v1/sync", "/v1/sync"]);
    expect(engine.state.get()).toEqual({ name: "backoff", untilMs: clock.now() + 2_000 });
    expect(faults).toEqual([]);
  });

  // The engine's half of the Swift's aBreakWhileTheAuditHasMoreEndsTheSync,
  // whose name stands on the watch's half (test/core/security/watch.test.ts)
  // and whose whole is the app's (test/core/app/inboxApp.test.ts): the check
  // of the page came to no checkpoint, so asking again would bring the same
  // records. The sync ends as it did, after one request, and the stream
  // opens: `.synced(head: 0)` in the Swift.
  it("a page at head whose audit has more ends the sync where its check verified none, and the stream opens", async () => {
    f.on("GET", "/v1/sync", auditPage({ next: 0, head: 0 }, { records: [auditRecord(1, BODY1, HASH2)], head: 2, more: true }));
    let asked = 0;
    makeEngine({ auditAfter: async () => { asked += 1; return { seq: 0, verified: asked < 2 }; } });
    engine.setVisible(true);
    await settle();
    expect(engine.state.get()).toEqual({ name: "live" });
    expect(f.requests.map((r) => r.path)).toEqual(["/v1/sync", "/v1/stream"]);
    expect(f.requests[0]?.query.split("&")[2]).toBe("audit_after=0");
    expect(states).toEqual(["syncing", "connecting", "live"]);
    expect([faults, asked]).toEqual([[], 2]);                                          // once before the page, once for its `more`
    expect(engine.connection.get()).toEqual({ lastHeardMs: T0, lastSyncedMs: T0, refusalLine: null, clockOff: false, fault: null });
  });

  // No checkpoint is no move whatever the seq says: a check that verified none ends the sync, and never asks again.
  it("a check that verified none ends the sync though another tab moved the checkpoint meanwhile", async () => {
    f.on("GET", "/v1/sync", auditPage({ next: 0, head: 0 }, { head: 2_000, more: true }));
    const stands = [{ seq: 0, verified: true }, { seq: 1_000, verified: false }];
    makeEngine({ auditAfter: async () => stands.shift() ?? { seq: 1_000, verified: false } });
    engine.setVisible(true);
    await settle();
    expect([engine.state.get(), f.requests.map((r) => r.path)]).toEqual([{ name: "live" }, ["/v1/sync", "/v1/stream"]]);
  });

  // A checkpoint that moved back is no move either.
  it("a checkpoint below the one a page was asked with stalls the sync as one that stood still does", async () => {
    f.on("GET", "/v1/sync", auditPage({ next: 4, head: 4 }, { head: 2_000, more: true }));
    const checkpoints = [1_000, 999];
    makeEngine({ auditAfter: async () => ({ seq: checkpoints.shift() ?? 999, verified: true }) });
    engine.setVisible(true);
    await settle();
    expect(engine.state.get()).toEqual({ name: "backoff", untilMs: T0 + 1_000 });
    expect(f.requests.map((r) => r.path + "?" + (r.query.split("&")[2] ?? ""))).toEqual(["/v1/sync?audit_after=1000"]);
  });

  // `more` is the audit's alone to say, and only of a page that reached head: a page short of it is followed by the next page as ever.
  it("a page short of head whose audit has more is followed from its next, whatever the checkpoint does", async () => {
    f.on("GET", "/v1/sync", inTurn(auditPage({ next: 5, head: 9 }, { head: 2, more: true }), auditPage({ next: 9, head: 9 }, { head: 2 })));
    let asked = 0;
    makeEngine({ auditAfter: async () => { asked += 1; return { seq: 0, verified: true }; } });
    engine.setVisible(true);
    await settle();
    expect(engine.state.get()).toEqual({ name: "live" });
    expect(syncsAfter()).toEqual(["after=0", "after=5"]);
    expect(asked).toBe(2);                                                             // once before each page, and never for a `more` that was not read
  });

  // W7's Task 28. C3.1 gives a device 600 signed requests a minute with
  // bursts of 120 (the gateway's DEVICE_PER_MINUTE and DEVICE_BURST), which is
  // one request each 100 ms once a burst is spent. A browser's first
  // verification of a long audit asks page after page, 1,000 records each:
  // 300 pages asked as fast as hera answers would spend the burst and be
  // refused. So after a page whose audit has more the engine waits
  // AUDIT_PAGE_GAP_MS before the next, which keeps the verification under
  // what the bucket takes back, whatever its length.
  //
  // The one test here whose pages come from a client of the test's own and
  // not through the signing client: it answers each sync from the script,
  // read by the endpoint's own decoder, and leaves the stream to the bench's
  // client. 300 signatures say nothing of the pace, and cost this test more
  // than its limit on a loaded machine.
  it("theAuditsPagesArePacedUnderTheDevicesBudget", async () => {
    const PAGES = 300, DEVICE_PER_MINUTE = 600;
    const times: number[] = [];
    const askedFrom: string[] = [];
    let checkpoint = 0;
    makeEngine({
      client: {
        call: async (endpoint) => {
          times.push(clock.now());
          askedFrom.push(endpoint.query.map(([name, value]) => name + "=" + value).filter((part) => /^(?:audit_)?after=/.test(part)).join("&"));
          const served = auditPage({ next: 0, head: 0 }, { records: [auditRecord(times.length, BODY1, HASH1)], head: PAGES, more: times.length < PAGES });
          return endpoint.decode(parseJsonByParts(JSON.stringify("json" in served ? served.json : null)));
        },
        open: (endpoint, signal) => client.open(endpoint, signal),
      },
      auditAfter: async () => ({ seq: checkpoint, verified: true }),
      onChange: (reported) => { checkpoint = reported.audit?.records.at(-1)?.seq ?? checkpoint; },
    });
    engine.setVisible(true);
    await clock.advance((PAGES - 1) * 150);
    expect([engine.state.get(), times.length, checkpoint, faults]).toEqual([{ name: "live" }, PAGES, PAGES, []]);
    // Each page from the same cursor, and from the checkpoint the page before it brought the device to.
    expect(askedFrom).toEqual(times.map((_, index) => "after=0&audit_after=" + String(index)));
    // The test's clock between any two pages: at least 150 ms, which is longer than the 100 ms a request costs the bucket.
    const gaps = times.slice(1).map((time, index) => time - (times[index] ?? Number.NaN));
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(150);
    expect([AUDIT_PAGE_GAP_MS, AUDIT_PAGE_GAP_MS > 60_000 / DEVICE_PER_MINUTE]).toEqual([150, true]);
    // The sync was one sync throughout, and the stream opened after its last page.
    expect(states).toEqual(["syncing", "connecting", "live"]);
  });

  // The gap is the loop's own wait: a page hidden inside it leaves no timer
  // and asks no further page, and shown again it syncs at once, from the
  // checkpoint the device kept.
  it("aPageHiddenInsideTheGapAsksNothingMoreAndShownAgainGoesOnFromTheKeptCheckpoint", async () => {
    f.on("GET", "/v1/sync", inTurn(
      auditPage({ next: 0, head: 0 }, { records: [auditRecord(1, BODY1, HASH1)], head: 2, more: true }),
      auditPage({ next: 0, head: 0 }, { records: [auditRecord(2, BODY2, HASH2)], head: 2 }),
    ));
    let checkpoint = 0;
    makeEngine({
      auditAfter: async () => ({ seq: checkpoint, verified: true }),
      onChange: (reported) => { checkpoint = reported.audit?.records.at(-1)?.seq ?? checkpoint; },
    });
    engine.setVisible(true);
    await clock.advance(AUDIT_PAGE_GAP_MS - 1);
    expect([f.requests.map((r) => r.path), clock.pending]).toEqual([["/v1/sync"], 1]);
    engine.setVisible(false);
    expect(clock.pending).toBe(0);                                                     // the gap's timer went with the loop
    await clock.advance(1_000);
    expect([f.requests.map((r) => r.path), clock.pending, states, faults]).toEqual([["/v1/sync"], 0, ["syncing", "hidden"], []]);
    engine.setVisible(true);
    await settle();
    expect([engine.state.get(), f.requests.map((r) => r.path + "?" + (r.query.split("&")[2] ?? ""))])
      .toEqual([{ name: "live" }, ["/v1/sync?audit_after=0", "/v1/sync?audit_after=1", "/v1/stream?"]]);
  });

  // The engine's half of the Swift's
  // lastSyncAtWaitsForTheAuditToBeVerifiedToItsHead, whose name stands on the
  // watch's half (test/core/security/watch.test.ts), with the Swift's values:
  // hera refuses the audit's second page for the device's rate. Where the
  // Swift's test advances its clock and asks its engine for the next sync,
  // this engine waits hera's `retry_after_s` itself, in the delay's state and
  // under hera's line as for any refused sync, and then asks the same page
  // again from the checkpoint the device kept. hera's wait is none of the
  // engine's own delays (reconnect.ts), which a refusal of any other sync
  // still waits (failuresGoOfflineAndOnlyASuccessClearsTheRefusal).
  it("aRefusalMidVerificationResumesFromTheKeptCheckpoint", async () => {
    const limited: Answer = { status: 429, json: { error: { code: "rate_limited", reason: "Too many requests: wait 5 s.", args: {}, retry_after_s: 5 } } };
    const answers = inTurn(
      auditPage({ next: 0, head: 0 }, { records: [auditRecord(1, BODY1, HASH1)], head: 2, more: true }),
      limited,
      limited,
      auditPage({ next: 0, head: 0 }, { records: [auditRecord(2, BODY2, HASH2)], head: 2 }),
      limited,
      auditPage({ next: 0, head: 0 }, { head: 2 }),
    );
    const times: number[] = [];
    f.on("GET", "/v1/sync", () => {
      times.push(clock.now() - T0);
      return answers();
    });
    let checkpoint = 0;
    makeEngine({
      auditAfter: async () => ({ seq: checkpoint, verified: true }),
      onChange: (reported) => { checkpoint = reported.audit?.records.at(-1)?.seq ?? checkpoint; },
    });
    engine.setVisible(true);
    await clock.advance(150);
    expect([times, checkpoint]).toEqual([[0, 150], 1]);
    expect(engine.state.get()).toEqual({ name: "backoff", untilMs: T0 + 150 + 5_000 });
    expect(engine.connection.get()).toEqual({ lastHeardMs: T0, lastSyncedMs: T0, refusalLine: "Too many requests: wait 5 s.", clockOff: false, fault: null });
    // The page asked after hera's wait is the verification's still: refused again, it waits hera's time again.
    await clock.advance(4_999);
    expect(times).toEqual([0, 150]);
    await clock.advance(1);
    expect([times, engine.state.get()]).toEqual([[0, 150, 5_150], { name: "backoff", untilMs: T0 + 5_150 + 5_000 }]);
    await clock.advance(5_000);
    expect([times, checkpoint, engine.state.get(), faults]).toEqual([[0, 150, 5_150, 10_150], 2, { name: "live" }, []]);
    expect(engine.connection.get()).toEqual({ lastHeardMs: T0 + 10_150, lastSyncedMs: T0 + 10_150, refusalLine: null, clockOff: false, fault: null });
    // Every page of it from the same cursor, and the refused one from the checkpoint the device kept.
    expect(f.requests.filter((r) => r.path === "/v1/sync").map((r) => r.query.split("&").filter((part) => /^(?:audit_)?after=/.test(part))))
      .toEqual([["after=0", "audit_after=0"], ["after=0", "audit_after=1"], ["after=0", "audit_after=1"], ["after=0", "audit_after=1"]]);
    expect(states).toEqual(["syncing", "backoff", "syncing", "backoff", "syncing", "connecting", "live"]);
    // hera's waits took none of the engine's own delays: the stream's end waits the first of them, and a refusal of
    // the sync after it, which is no page of a verification, the second and not hera's 5 s.
    s.end();
    await settle();
    expect(engine.state.get()).toEqual({ name: "backoff", untilMs: T0 + 10_150 + 1_000 });
    await clock.advance(1_000);
    expect(engine.state.get()).toEqual({ name: "backoff", untilMs: T0 + 11_150 + 2_000 });
    await clock.advance(2_000);
    expect([engine.state.get(), times]).toEqual([{ name: "live" }, [0, 150, 5_150, 10_150, 11_150, 13_150]]);
  });
});

// The closing wave's S2 (the whole-branch review, bytes 1): a page is read
// part by part, so a value the wire does not carry stops no catch-up.
describe("a page with a stray value (C0.2, C2.4)", () => {
  it("aStrayNumberInAPageCostsItsEventAndNeverThePage", async () => {
    // An event of a type this build does not list, holding a ratio; an item
    // whose notification holds one; and a float under keys no type names.
    const events = [
      itemEvent(1001, "c17-poll"),
      { seq: 1002, at: "2026-11-07T22:20:05.123Z", type: "future", data: { ratio: 0.5, snowflake: 1309876543210987654 } },
      itemEvent(1003, "prose-yesno", { notified: { count: 1.5 } }),
      itemEvent(1004, "answered", { zz_load: 0.25 }),
    ];
    f.on("GET", "/v1/sync", { status: 200, json: { ...(syncPage({ events, next: 1004, head: 1004, health: { load: 0.5 } }) as object), zz_extra: 1.25 } });
    engine.setVisible(true);
    await settle();
    // One sync, and the stream after it: the page was read, and the cursor is past every event of it.
    expect(states).toEqual(["syncing", "connecting", "live"]);
    expect(asked()).toEqual(["/v1/sync?after=0&limit=500&audit_after=0&build=" + BUILD, "/v1/stream?after=1004"]);
    expect([await cache.cursor(), await cachedIds()]).toEqual([1004, [POLL]]);
    // The item that could not be read is counted, and is the only loss.
    expect(engine.unreadable.get()).toBe(1);
    expect(changes).toEqual([pageChange({
      items: [POLL, YESNO, ANSWERED], snapshots: [shot(1001, "c17-poll"), shot(1004, "answered")], unread: [YESNO], health: decodeHealth({}),
      serverTime: "2026-11-07T22:20:05.311Z",
    })]);
  });

  it("aStrayNumberInAnOpenItemStopsNoResync", async () => {
    // The resync reads the open items one by one too: a float under a key no type names costs nothing, and one an item keeps costs that item.
    const open = { items: [{ ...sample("c17-poll"), zz_load: 0.5 }, { ...sample("prose-yesno"), notified: { count: 1.5 } }], head: 3000 };
    f.on("GET", "/v1/sync", inTurn(RESYNC, page({ next: 3000, head: 3000 })));
    f.on("GET", "/v1/items", { status: 200, json: open });
    engine.setVisible(true);
    await settle();
    expect(states).toEqual(["syncing", "resyncing", "syncing", "connecting", "live"]);
    expect([await cache.cursor(), await cachedIds(), engine.unreadable.get()]).toEqual([3000, [POLL], 1]);
  });

  it("aStrayNumberInAStreamedEventCostsWhatItCostsInAPage", async () => {
    await goLive(1000, []);
    s.push(sseOf(itemEvent(1001, "c17-poll", { zz_load: 0.5 })));
    s.push(sseOf(itemEvent(1002, "prose-yesno", { notified: { count: 1.5 } })));
    await settle();
    expect([await cache.cursor(), await cachedIds(), engine.unreadable.get()]).toEqual([1002, [POLL], 1]);
    expect(engine.state.get()).toEqual({ name: "live" });
  });
});

describe("the resync (C2.5; 7.3)", () => {
  it("a410FromTheSyncOrTheStreamResyncsWithoutReadingAnyHistory", async () => {
    const open: Answer = { status: 200, json: { items: [sample("c17-poll"), sample("answered"), { id: 7 }], head: 2000 } };
    // What the cache held before: an item hera no longer lists, at a cursor too far behind.
    await stored(12, { item: item("prose-yesno") });
    f.on("GET", "/v1/sync", inTurn(RESYNC, page({ next: 2000, head: 2000 })));
    f.on("GET", "/v1/items", open);
    engine.setVisible(true);
    await settle();
    expect(states).toEqual(["syncing", "resyncing", "syncing", "connecting", "live"]);
    expect(asked()).toEqual([
      "/v1/sync?after=12&limit=500&audit_after=0&build=" + BUILD, "/v1/items?state=open",
      "/v1/sync?after=2000&limit=500&audit_after=0&build=" + BUILD, "/v1/stream?after=2000",   // the cursor is the open items' head before the next page
    ]);
    expect(await cachedIds()).toEqual([POLL]);                                         // the answered item is in no run of the stream
    expect(engine.unreadable.get()).toBe(1);
    expect(changes).toEqual([
      change({ items: [POLL, ANSWERED], snapshots: [item("c17-poll"), item("answered")], resynced: true }),
      pageChange({ serverTime: "2026-11-07T22:20:05.311Z" }),
    ]);
    expect(f.requests.some((r) => r.path === "/v1/history")).toBe(false);

    // The same with the 410 from the stream, before it starts.
    await setUp();
    let openings = 0;
    f.on("GET", "/v1/sync", inTurn(page({ events: [itemEvent(1001, "prose-yesno")], next: 1001, head: 1001 }), page({ next: 2000, head: 2000 })));
    f.on("GET", "/v1/stream", () => {
      openings += 1;
      if (openings === 1) return RESYNC;
      s = new StreamScript();
      return { status: 200, stream: s };
    });
    f.on("GET", "/v1/items", open);
    engine.setVisible(true);
    await settle();
    expect(states).toEqual(["syncing", "connecting", "resyncing", "syncing", "connecting", "live"]);
    expect(asked()).toEqual([
      "/v1/sync?after=0&limit=500&audit_after=0&build=" + BUILD, "/v1/stream?after=1001", "/v1/items?state=open",
      "/v1/sync?after=2000&limit=500&audit_after=0&build=" + BUILD, "/v1/stream?after=2000",
    ]);
    expect([await cachedIds(), engine.unreadable.get()]).toEqual([[POLL], 1]);
    expect(changes[1]).toEqual(change({ items: [POLL, ANSWERED], snapshots: [item("c17-poll"), item("answered")], resynced: true }));
    expect(f.requests.some((r) => r.path === "/v1/history")).toBe(false);
    expect(engine.connection.get()).toEqual({ lastHeardMs: T0, lastSyncedMs: T0, refusalLine: null, clockOff: false, fault: null });
  });

  it("aSecondResyncInOneSyncIsARefusal", async () => {
    f.on("GET", "/v1/sync", RESYNC);
    f.on("GET", "/v1/items", { status: 200, json: { items: [], head: 3000 } });
    engine.setVisible(true);
    await settle();
    expect(states).toEqual(["syncing", "resyncing", "syncing", "backoff"]);
    expect(engine.connection.get().refusalLine).toBe("Too far behind: reloading.");
    expect(f.requests.map((r) => r.path)).toEqual(["/v1/sync", "/v1/items", "/v1/sync"]);   // the Swift's fourth read the history
    // The sync after the delay is another sync, and may resync again.
    await clock.advance(1_000);
    expect(states.slice(4)).toEqual(["syncing", "resyncing", "syncing", "backoff"]);
  });

  it("a 410 from the stream after the sync's own is a second one, and is a refusal too", async () => {
    f.on("GET", "/v1/sync", inTurn(RESYNC, page({ next: 3000, head: 3000 })));
    f.on("GET", "/v1/items", { status: 200, json: { items: [], head: 3000 } });
    f.on("GET", "/v1/stream", RESYNC);
    engine.setVisible(true);
    await settle();
    expect(states).toEqual(["syncing", "resyncing", "syncing", "connecting", "backoff"]);
    expect(engine.connection.get().refusalLine).toBe("Too far behind: reloading.");
    expect(f.requests.map((r) => r.path)).toEqual(["/v1/sync", "/v1/items", "/v1/sync", "/v1/stream"]);
  });

  it("a resync that hera refuses, or that brings no answer, backs off with nothing replaced", async () => {
    await stored(12, { item: item("prose-yesno") });
    f.on("GET", "/v1/sync", RESYNC);
    f.on("GET", "/v1/items", inTurn({ fail: true }, NOT_FOUND));
    engine.setVisible(true);
    await settle();
    expect(states).toEqual(["syncing", "resyncing", "backoff"]);
    expect([engine.connection.get().refusalLine, await cachedIds(), await cache.cursor(), changes]).toEqual([null, [YESNO], 12, []]);
    await clock.advance(1_000);
    expect(states.slice(3)).toEqual(["syncing", "resyncing", "backoff"]);
    expect(engine.connection.get().refusalLine).toBe("Item not found.");
  });

  // SR1 of the residual round, the case beside the probe: hera's own log has gone back, as after a restore.
  // The stored cursor is where this engine stands, above hera's head, and the gateway answers it 410; the
  // replacement at the lower head is the only way out, and the cursor goes back with it.
  it("aResyncWhereHerasOwnLogWentBackTakesTheCursorToHerasHead", async () => {
    await stored(5000, { item: item("prose-yesno") });
    f.on("GET", "/v1/sync", (sent) => (sent.query.startsWith("after=5000&") ? RESYNC : page({ next: 100, head: 100 })));
    f.on("GET", "/v1/items", { status: 200, json: { items: [sample("c17-poll")], head: 100 } });
    engine.setVisible(true);
    await settle();
    expect([engine.state.get().name, await cache.cursor(), await cachedIds(), syncsAfter()]).toEqual(["live", 100, [POLL], ["after=5000", "after=100"]]);
    expect([changes[0], faults]).toEqual([change({ items: [POLL], snapshots: [item("c17-poll")], resynced: true }), []]);
  });
});

// John's word of 2026-12-14: the app, opened for the first time, "seemed to read every single item in the entire
// history from the beginning, one by one, and it took about 30 seconds". hera's log is seldom compacted, so a cursor
// of 0 was answered with every event it ever wrote. The engine goes by the resync in two places (the head of sync.ts).
describe("no replay of the past (the head of sync.ts)", () => {
  const SYNC_FROM = (after: number): string => "/v1/sync?after=" + String(after) + "&limit=500&audit_after=0&build=" + BUILD;
  const OPEN: Answer = { status: 200, json: { items: [sample("c17-poll"), sample("answered"), { id: 7 }], head: 91_019 } };

  it("aFreshCacheBeginsByTheResyncAndAsksNoPageFrom0", async () => {
    // A cache that no sync has confirmed, at 0: a new pairing's, or one the seven days emptied.
    await cache.empty();
    expect([await cache.cursor(), await cache.syncedAt()]).toEqual([0, null]);
    f.on("GET", "/v1/items", OPEN);
    f.on("GET", "/v1/sync", (sent) => (sent.query.startsWith("after=91019&") ? page({ next: 91_019, head: 91_019 }) : page({ events: [itemEvent(500, "prose-yesno")], next: 500, head: 91_019 })));
    engine.setVisible(true);
    await settle();
    expect(states).toEqual(["syncing", "resyncing", "syncing", "connecting", "live"]);
    // The open items first, then one page from their head: the log's 91,019 events are never walked.
    expect(asked()).toEqual(["/v1/items?state=open", SYNC_FROM(91_019), "/v1/stream?after=91019"]);
    expect(changes).toEqual([
      change({ items: [POLL, ANSWERED], snapshots: [item("c17-poll"), item("answered")], resynced: true }),
      pageChange({ serverTime: "2026-11-07T22:20:05.311Z" }),
    ]);
    expect([await cache.cursor(), await cachedIds(), await cache.syncedAt(), engine.unreadable.get(), faults]).toEqual([91_019, [POLL], T0, 1, []]);
    expect(engine.connection.get()).toEqual({ lastHeardMs: T0, lastSyncedMs: T0, refusalLine: null, clockOff: false, fault: null });
  });

  it("aFreshCacheOfAnEngineThatWasHandedItsPlaceResyncsToo", async () => {
    // The app hands the engine the place its page read the cache at (SyncDeps.at): a fresh cache's is the cursor 0 under the epoch that read gave it.
    await cache.empty();
    makeEngine({ at: await cache.stand() });
    f.on("GET", "/v1/items", OPEN);
    f.on("GET", "/v1/sync", page({ next: 91_019, head: 91_019 }));
    engine.setVisible(true);
    await settle();
    expect([states, asked()]).toEqual([["syncing", "resyncing", "syncing", "connecting", "live"], ["/v1/items?state=open", SYNC_FROM(91_019), "/v1/stream?after=91019"]]);
  });

  it("aHeraWhoseHeadIs0IsResyncedOnceAndNotRoundAfterRound", async () => {
    await cache.empty();
    f.on("GET", "/v1/items", { status: 200, json: { items: [], head: 0 } });
    f.on("GET", "/v1/sync", page({ next: 0, head: 0 }));
    engine.setVisible(true);
    await settle();
    expect(states).toEqual(["syncing", "resyncing", "syncing", "connecting", "live"]);
    expect([await cache.cursor(), await cache.syncedAt()]).toEqual([0, T0]);
    // The stream ends, round after round: the cache at 0 is one a sync has confirmed, and each round is a catch-up from 0.
    for (const delay of [1_000, 2_000, 4_000]) {
      s.end();
      await settle();
      await clock.advance(delay);
      expect(engine.state.get().name).toBe("live");
    }
    expect(asked().filter((sent) => !sent.startsWith("/v1/stream"))).toEqual(["/v1/items?state=open", SYNC_FROM(0), SYNC_FROM(0), SYNC_FROM(0), SYNC_FROM(0)]);
    expect(states.filter((name) => name === "resyncing")).toHaveLength(1);
    // And so for an engine made anew over that cache, as at the page's next open.
    makeEngine({ lastSyncedMs: T0 });
    engine.setVisible(true);
    await settle();
    expect(states).toEqual(["syncing", "connecting", "live"]);
  });

  it("aFreshCachesResyncThatFailsBacksOffAndIsMadeAgainOnlyAfterEachDelay", async () => {
    await cache.empty();
    f.on("GET", "/v1/items", inTurn({ fail: true }, NOT_FOUND, { fail: true }, OPEN));
    f.on("GET", "/v1/sync", page({ next: 91_019, head: 91_019 }));
    engine.setVisible(true);
    await settle();
    // hera gave no answer: the delay, with nothing replaced, nothing reported, and no page asked from 0.
    expect([states, engine.state.get(), asked(), changes, await cache.syncedAt()]).toEqual([["syncing", "resyncing", "backoff"], { name: "backoff", untilMs: T0 + 1_000 }, ["/v1/items?state=open"], [], null]);
    await clock.advance(999);
    expect(asked()).toHaveLength(1);
    await clock.advance(1);
    // hera's refusal: its line, and the next delay of the climb.
    expect([states.slice(3), engine.state.get(), asked().length, engine.connection.get().refusalLine]).toEqual([["syncing", "resyncing", "backoff"], { name: "backoff", untilMs: T0 + 3_000 }, 2, "Item not found."]);
    await clock.advance(2_000);
    expect([engine.state.get(), asked().length]).toEqual([{ name: "backoff", untilMs: T0 + 7_000 }, 3]);
    await clock.advance(4_000);
    // One resync for each round, and never a walk: the fourth comes, and the engine is live from its head.
    expect([engine.state.get().name, asked()]).toEqual(["live", ["/v1/items?state=open", "/v1/items?state=open", "/v1/items?state=open", "/v1/items?state=open", SYNC_FROM(91_019), "/v1/stream?after=91019"]]);
    expect(faults).toEqual([]);
  });

  it("aFreshCachesResyncIsItsRoundsOne: a 410 after it is a refusal, and waits the delay", async () => {
    await cache.empty();
    f.on("GET", "/v1/items", { status: 200, json: { items: [], head: 3000 } });
    f.on("GET", "/v1/sync", RESYNC);
    engine.setVisible(true);
    await settle();
    expect(states).toEqual(["syncing", "resyncing", "syncing", "backoff"]);
    expect([f.requests.map((r) => r.path), engine.connection.get().refusalLine]).toEqual([["/v1/items", "/v1/sync"], "Too far behind: reloading."]);
    // The round after the delay stands at the open items' head, in a cache that is fresh no longer: its 410 is answered by a resync, once.
    await clock.advance(1_000);
    expect(states.slice(4)).toEqual(["syncing", "resyncing", "syncing", "backoff"]);
    expect(f.requests.map((r) => r.path).slice(2)).toEqual(["/v1/sync", "/v1/items", "/v1/sync"]);
  });

  it("aCatchUpThatFindsItselfFarBehindGoesByTheResyncAndKeepsNothingOfThePage", async () => {
    // A device that ran before: the poll at cursor 1000, confirmed. hera's head is 2,001 events on, one more than a catch-up walks.
    await stored(1000, { item: item("prose-yesno") });
    const head = 1000 + FAR_BEHIND_EVENTS + 1;
    f.on("GET", "/v1/sync", (sent) => (sent.query.startsWith("after=1000&")
      ? page({ events: [itemEvent(1001, "answered"), event(1002, "message", MESSAGE), event(1003, "hold", HOLD), { seq: 1004, type: "item", data: { id: 7 } }], next: 1500, head })
      : page({ next: head, head })));
    f.on("GET", "/v1/items", { status: 200, json: { items: [sample("c17-poll")], head } });
    engine.setVisible(true);
    await settle();
    expect(states).toEqual(["syncing", "resyncing", "syncing", "connecting", "live"]);
    // One page says how far the head is; then the open items, and one page from their head.
    expect(asked()).toEqual([SYNC_FROM(1000), "/v1/items?state=open", SYNC_FROM(head), "/v1/stream?after=" + String(head)]);
    // Nothing of the page that was not kept is reported, counted or written: no snapshot, message or hold of the past.
    expect(changes).toEqual([change({ items: [POLL], snapshots: [item("c17-poll")], resynced: true }), pageChange({ serverTime: "2026-11-07T22:20:05.311Z" })]);
    expect([await cache.cursor(), await cachedIds(), engine.unreadable.get(), faults]).toEqual([head, [POLL], 0, []]);
    expect(engine.connection.get()).toEqual({ lastHeardMs: T0, lastSyncedMs: T0, refusalLine: null, clockOff: false, fault: null });
  });

  it("aCatchUpNoFurtherBehindThanTheBoundWalksTheLog", async () => {
    await stored(1000, { item: item("prose-yesno") });
    const head = 1000 + FAR_BEHIND_EVENTS;
    f.on("GET", "/v1/sync", (sent) => {
      const after = Number(/^after=(\d+)&/.exec(sent.query)?.[1]);
      return page({ events: after === 1000 ? [itemEvent(1001, "c17-poll")] : [], next: Math.min(after + 500, head), head });
    });
    engine.setVisible(true);
    await settle();
    expect(states).toEqual(["syncing", "connecting", "live"]);
    expect(asked()).toEqual([SYNC_FROM(1000), SYNC_FROM(1500), SYNC_FROM(2000), SYNC_FROM(2500), "/v1/stream?after=3000"]);
    expect([await cachedIds(), changes[0]]).toEqual([[POLL, YESNO], pageChange({ items: [POLL], snapshots: [shot(1001, "c17-poll")] })]);
  });

  // The review of 2026-12-14: a desktop tab hidden overnight is some 2,000 events behind most mornings, and its page may still track a write of
  // his, answered as he left, that only the log's events settle: a hold's end and the item's later versions, which a resync does not bring.
  it("anEngineThatHasOnceReachedHeadWalksTheLogHoweverFarBehindItFindsItself", async () => {
    await stored(1000, { item: item("prose-yesno") });
    let head = 1000;
    f.on("GET", "/v1/sync", (sent) => {
      const after = Number(/^after=(\d+)&/.exec(sent.query)?.[1]);
      return page({ events: after === 1000 && head > 1000 ? [itemEvent(1001, "c17-poll"), event(1002, "hold", HOLD)] : [], next: Math.min(after + 500, head), head });
    });
    engine.setVisible(true);
    await settle();
    expect([engine.state.get().name, syncsAfter()]).toEqual(["live", ["after=1000"]]);
    // Hidden, and shown again 8,000 events on: four times what a first catch-up walks.
    engine.setVisible(false);
    head = 9000;
    engine.setVisible(true);
    await settle();
    // Every page is asked, none is the open items', and what the log says of a hold and of an item is reported.
    expect(states.slice(-3)).toEqual(["syncing", "connecting", "live"]);
    expect(f.requests.some((r) => r.path === "/v1/items")).toBe(false);
    expect(syncsAfter().slice(1)).toEqual(Array.from({ length: 16 }, (_, n) => "after=" + String(1000 + n * 500)));
    expect(changes[1]).toEqual(pageChange({ items: [POLL], snapshots: [shot(1001, "c17-poll")], holds: [decodeHold(HOLD)] }));
    expect([await cache.cursor(), await cachedIds(), changes.some((one) => one.resynced)]).toEqual([9000, [POLL, YESNO], false]);
  });

  it("aPageThatReachesAHeadFarOnIsTakenAsItIs", async () => {
    // The seqs of the log need not be the page's events one by one: a page that reached head leaves nothing to walk, however far its head lies.
    await stored(1000, { item: item("prose-yesno") });
    f.on("GET", "/v1/sync", page({ events: [itemEvent(90_000, "c17-poll")], next: 90_000, head: 90_000 }));
    engine.setVisible(true);
    await settle();
    expect([states, asked(), await cachedIds()]).toEqual([["syncing", "connecting", "live"], [SYNC_FROM(1000), "/v1/stream?after=90000"], [POLL, YESNO]]);
  });

  it("aRoundThatHasResyncedWalksHoweverFar: a second resync waits for the delay", async () => {
    // hera answers the stored cursor 410, and the page asked from the open items' head finds the head far on already.
    await stored(12, { item: item("prose-yesno") });
    f.on("GET", "/v1/items", { status: 200, json: { items: [sample("c17-poll")], head: 2000 } });
    f.on("GET", "/v1/sync", (sent) => {
      const after = Number(/^after=(\d+)&/.exec(sent.query)?.[1]);
      return after === 12 ? RESYNC : page({ next: Math.min(after + 500, 4500), head: 4500 });
    });
    engine.setVisible(true);
    await settle();
    expect(states).toEqual(["syncing", "resyncing", "syncing", "connecting", "live"]);
    expect(asked()).toEqual([SYNC_FROM(12), "/v1/items?state=open", SYNC_FROM(2000), SYNC_FROM(2500), SYNC_FROM(3000), SYNC_FROM(3500), SYNC_FROM(4000), "/v1/stream?after=4500"]);
  });

  it("aResyncFromFarBehindThatFailsBacksOffWithTheCacheAsItWas", async () => {
    await stored(1000, { item: item("prose-yesno") });
    f.on("GET", "/v1/sync", (sent) => (sent.query.startsWith("after=1000&") ? page({ events: [itemEvent(1001, "c17-poll")], next: 1500, head: 9000 }) : page({ next: 9000, head: 9000 })));
    f.on("GET", "/v1/items", inTurn({ fail: true }, { status: 200, json: { items: [sample("c17-poll")], head: 9000 } }));
    engine.setVisible(true);
    await settle();
    expect([states, engine.state.get(), await cache.cursor(), await cachedIds(), changes, faults]).toEqual([["syncing", "resyncing", "backoff"], { name: "backoff", untilMs: T0 + 1_000 }, 1000, [YESNO], [], []]);
    // After the delay the catch-up finds itself far behind again, and the resync comes.
    await clock.advance(1_000);
    expect([engine.state.get().name, asked()]).toEqual(["live", [SYNC_FROM(1000), "/v1/items?state=open", SYNC_FROM(1000), "/v1/items?state=open", SYNC_FROM(9000), "/v1/stream?after=9000"]]);
    expect([await cache.cursor(), await cachedIds()]).toEqual([9000, [POLL]]);
  });

  it("aHiddenPageShownAgainMayResyncAgain", async () => {
    // The one resync is a round's, until its delay; a new visible spell begins anew, also where the last was hidden
    // on the sync that followed its resync, before any delay. The engine has not yet reached head, so its place far
    // behind still goes by the resync.
    await stored(1000, { item: item("prose-yesno") });
    let head = 9000;
    let hangs = true;
    f.on("GET", "/v1/sync", (sent) => {
      const after = Number(/^after=(\d+)&/.exec(sent.query)?.[1]);
      if (after === 9000 && hangs) return { hang: true };
      return page({ next: after === head ? head : after + 500, head });
    });
    f.on("GET", "/v1/items", () => ({ status: 200, json: { items: [], head } }));
    engine.setVisible(true);
    await settle();
    expect([engine.state.get().name, await cache.cursor(), syncsAfter()]).toEqual(["syncing", 9000, ["after=1000", "after=9000"]]);
    engine.setVisible(false);
    head = 20_000;
    hangs = false;
    engine.setVisible(true);
    await settle();
    expect([engine.state.get().name, await cache.cursor(), syncsAfter()]).toEqual(["live", 20_000, ["after=1000", "after=9000", "after=9000", "after=20000"]]);
  });

  it("aCacheEmptiedAfterTheRoundsResyncIsResyncedOnceMoreAndNeverWalked", async () => {
    // hera answers the stored cursor 410; and as the page that follows the resync is written, another window empties the stores.
    await stored(12, { item: item("prose-yesno") });
    class EmptiedOnce extends Cache {
      #done = false;
      override async applyPage(write: PageWrite, at: Stand): Promise<Found> {
        if (!this.#done) {
          this.#done = true;
          await wipeAll(db);
        }
        return super.applyPage(write, at);
      }
    }
    makeEngine({ cache: new EmptiedOnce(db) });
    f.on("GET", "/v1/sync", (sent) => (sent.query.startsWith("after=12&") ? RESYNC : sent.query.startsWith("after=3000&") ? page({ next: 3000, head: 3000 }) : page({ events: [itemEvent(1, "answered")], next: 500, head: 3000 })));
    f.on("GET", "/v1/items", { status: 200, json: { items: [sample("c17-poll")], head: 3000 } });
    engine.setVisible(true);
    await settle();
    // The emptied cache is a fresh one: it is read from the open items again, with no delay, and no page is asked from 0.
    expect(asked()).toEqual([SYNC_FROM(12), "/v1/items?state=open", SYNC_FROM(3000), "/v1/items?state=open", SYNC_FROM(3000), "/v1/stream?after=3000"]);
    expect([engine.state.get().name, await cache.cursor(), await cachedIds(), faults]).toEqual(["live", 3000, [POLL], []]);
  });
});

describe("the stream's messages (C2.4)", () => {
  it("theLiveLoopAppliesEachFrameAndReportsIt", async () => {
    const counts = { unread: 0, blocking: 0, rest: 0, badge: 2, check: 0, unreachable: {} };
    f.on("GET", "/v1/sync", page({ next: 10, head: 10, roster: [device(OWN, "iPhone")], counts }));
    engine.setVisible(true);
    await settle();
    const mallory = device("bbbbbbbbbbbb", "Mallory's iPad");
    const revoked = device("bbbbbbbbbbbb", "Mallory's iPad", "revoked");
    await clock.advance(20_000);
    for (const text of [
      sseOf(event(11, "item", sample("c17-poll"))),
      frame("event: counts", 'data: {"unread": 1, "blocking": 1, "rest": 0, "badge": 5, "check": 0, "unreachable": {}}'),
      frame(": keepalive 2026-11-07T22:20:20.000Z"),
      sseOf(event(12, "message", MESSAGE)),
      sseOf(event(13, "hold", HOLD)),
      sseOf(event(14, "roster", mallory)),
      sseOf(event(15, "item", { id: 7 })),
      frame("id: 16", "event: fleet2", "data: {}"),
      frame("event: health", "data: {}"),
      // A counts frame that cannot be read changes nothing; a log event that cannot be read is counted and passed.
      frame("event: counts", "data: {}"),
      frame("id: 17", "event: hold", "data: not JSON"),
      sseOf(event(18, "roster", revoked)),
    ]) s.push(text);
    await settle();
    const own = decodeDevice(device(OWN, "iPhone"));
    expect(changes.slice(1)).toEqual([
      change({ items: [POLL], snapshots: [item("c17-poll")] }), change({ counts: { unread: 1, blocking: 1, rest: 0, badge: 5, check: 0, unreachable: {} } }),
      change({ messages: [decodeChatMessage(MESSAGE)] }), change({ holds: [decodeHold(HOLD)] }),
      change({ roster: [own, decodeDevice(mallory)] }),
      change(), change(), change({ health: decodeHealth({}) }), change(), change(),
      change({ roster: [own, decodeDevice(revoked)] }),
    ]);
    expect(f.requests.map((r) => r.path)).toEqual(["/v1/sync", "/v1/stream"]);
    expect(f.requests[1]?.query).toBe("after=10");
    const kept = await cache.read();
    expect([kept.cursor, kept.items.map((entry) => entry.id)]).toEqual([18, [POLL]]);
    expect(kept.roster?.map((entry) => entry.device_id + " " + entry.state)).toEqual([OWN + " active", "bbbbbbbbbbbb revoked"]);
    // Where the Swift stores the frames' counts and health, here nothing of either is stored (7.4): the page's stand.
    expect([kept.counts?.badge, kept.health]).toEqual([2, null]);
    expect(itemsCouldNotBeRead(engine.unreadable.get())).toBe("2 items could not be read");
    expect(engine.connection.get()).toEqual({ lastHeardMs: clock.now(), lastSyncedMs: T0, refusalLine: null, clockOff: false, fault: null });
    // The stream ends: the first delay.
    s.end();
    await settle();
    expect(engine.state.get()).toEqual({ name: "backoff", untilMs: clock.now() + 1_000 });
  });

  it("aFrameWhoseWriteFailsLeavesTheCursorWhereItWas", async () => {
    // A cache whose next write of an event is refused, once.
    class FailingCache extends Cache {
      failNext = false;
      override applyEvent(seq: number, write: { item?: Item; device?: Device }, at: Stand): Promise<Found> {
        if (!this.failNext) return super.applyEvent(seq, write, at);
        this.failNext = false;
        return Promise.reject(new Error("the store refused the write"));
      }
    }
    const failing = new FailingCache(db);
    cache = failing;
    makeEngine({ cache });
    await goLive();
    expect(await cache.cursor()).toBe(1001);
    const first = s;
    failing.failNext = true;
    first.push(sseOf(itemEvent(1002, "prose-yesno")));
    await settle();
    expect(first.cancelled).toBe(true);                                                // the stream is given up, not read on
    expect(engine.state.get()).toEqual({ name: "backoff", untilMs: T0 + 1_000 });
    expect(await cache.cursor()).toBe(1001);
    expect(changes).toHaveLength(1);                                                   // the page's alone: none for 1002
    await clock.advance(1_000);
    expect(asked().slice(2)).toEqual(["/v1/sync?after=1001&limit=500&audit_after=0&build=" + BUILD, "/v1/stream?after=1001"]);
    // hera replays what follows the cursor, and nothing was lost.
    s.push(sseOf(itemEvent(1002, "prose-yesno")));
    await settle();
    expect([await cache.cursor(), await cachedIds(), changes.at(-1)]).toEqual([1002, [POLL, YESNO], change({ items: [YESNO], snapshots: [shot(1002, "prose-yesno")] })]);
  });

  it("countsAndHealthFramesAreReportedAndNeverStored", async () => {
    f.on("GET", "/v1/sync", page({ events: [itemEvent(1001, "c17-poll")], next: 1001, head: 1001, health: { at: "2026-11-07T22:20:05.000Z" } }));
    engine.setVisible(true);
    await settle();
    s.push('event: counts\ndata: {"unread":45,"blocking":13,"rest":32,"badge":10,"check":1,"unreachable":{"clio":11}}\n\n');
    await settle();
    expect(changes.at(-1)).toEqual(change({ counts: { unread: 45, blocking: 13, rest: 32, badge: 10, check: 1, unreachable: { clio: 11 } } }));
    s.push('event: health\ndata: {"at":"2026-11-07T22:20:20.000Z"}\n\n');
    await settle();
    expect(changes.at(-1)).toEqual(change({ health: decodeHealth({ at: "2026-11-07T22:20:20.000Z" }) }));
    s.push('event: fleet\ndata: {"fleet_rev":13,"at":"2026-11-07T22:10:10.000Z"}\n\n');
    await settle();
    expect(changes.at(-1)).toEqual(change({ fleet: { fleet_rev: 13, at: "2026-11-07T22:10:10.000Z" } }));
    const kept = await cache.read();
    expect([kept.counts?.unread, kept.health?.at, kept.cursor]).toEqual([2, "2026-11-07T22:20:05.000Z", 1001]);   // the page's still, and the cursor has not moved
    expect(engine.state.get()).toEqual({ name: "live" });
  });

  // FleetAppContractTests.swift's case on the engine (C2.4, CC-52): a `fleet`
  // frame is its change's `fleet` and nothing else, written nowhere and
  // moving no cursor, and one that cannot be read changes nothing and is not
  // counted.
  it("theEngineReportsAFleetFrameAndStoresNoneOfIt", async () => {
    await goLive(10, []);
    const kept = await records();
    s.push(frame("event: fleet", 'data: {"fleet_rev":13,"at":"2026-11-07T22:10:10.000Z"}'));
    s.push(frame("event: fleet", "data: {}"));
    s.push(frame("event: fleet", "data: not JSON"));
    await settle();
    expect(changes.slice(1)).toEqual([change({ fleet: { fleet_rev: 13, at: "2026-11-07T22:10:10.000Z" } }), change(), change()]);
    expect([await cache.cursor(), await records(), engine.unreadable.get(), engine.state.get()]).toEqual([10, kept, 0, { name: "live" }]);
  });

  it("aStreamedEventTheDeviceCannotUseStillMovesTheCursor", async () => {
    // A type this build does not list is passed silently; a log event that cannot be read is passed and counted.
    const rows: [string, number][] = [
      [frame("id: 11", "event: fleet2", "data: {}"), 0],
      [frame("id: 11", "event: item", "data: not JSON"), 1],
      [sseOf(event(11, "fleet2", {})).replace("event: fleet2", "event: item"), 0],    // an event of the log whose own type is not listed
      [sseOf(event(11, "item", { id: 7 })), 1],
    ];
    for (const [text, unreadable] of rows) {
      await setUp();
      await goLive(10, []);
      s.push(text);
      await settle();
      expect([await cache.cursor(), changes.at(-1), changes.length]).toEqual([11, change(), 2]);
      expect(engine.unreadable.get()).toBe(unreadable);
    }
  });

  it("a frame of another name moves the cursor only to an id that is a whole number", async () => {
    await goLive(10, []);
    for (const id of ["12x", "-13", "1.5", "", "9007199254740993", "1e3", "0x20", " 15", "+16"]) s.push(frame("id: " + id, "event: fleet2", "data: {}"));
    await settle();
    expect(await cache.cursor()).toBe(10);
    s.push(frame("id: 14", "event: fleet2", "data: {}"));
    await settle();
    expect(await cache.cursor()).toBe(14);
    // One that is behind the cursor moves nothing back.
    s.push(frame("id: 12", "event: fleet2", "data: {}"));
    await settle();
    expect([await cache.cursor(), engine.state.get()]).toEqual([14, { name: "live" }]);
  });

  it("everyFrameAndCommentIsHeard", async () => {
    await goLive(0, []);
    expect(engine.connection.get().lastHeardMs).toBe(T0);
    // Ten seconds pass before each: the frames are heard at +10 and +20, the comment at +30.
    for (const [text, heard] of [[COUNTS_FRAME, 10_000], [COUNTS_FRAME, 20_000], [frame(": keepalive 2026-11-07T22:20:35.000Z"), 30_000]] as const) {
      await clock.advance(10_000);
      s.push(text);
      await settle();
      expect(engine.connection.get()).toEqual({ lastHeardMs: T0 + heard, lastSyncedMs: T0, refusalLine: null, clockOff: false, fault: null });
    }
    // The second sync is refused: when the device last heard hera stands.
    f.on("GET", "/v1/sync", NOT_FOUND);
    s.end();
    await clock.advance(1_000);
    expect(engine.connection.get()).toEqual({ lastHeardMs: T0 + 30_000, lastSyncedMs: T0, refusalLine: "Item not found.", clockOff: false, fault: null });
  });

  it("theStreamLeavesAloneWhatASyncAlreadyApplied", async () => {
    const newer = sample("c17-poll");
    const older = { ...newer, state: "marked_read" };
    await goLive(20, [event(20, "item", newer)]);
    s.push(sseOf(event(19, "item", older)));
    s.push(sseOf(event(20, "message", MESSAGE)));
    await settle();
    const kept = await cache.read();
    expect([kept.items.map((entry) => entry.state), kept.cursor]).toEqual([["open"], 20]);
    // Where the Swift reports a change that carries nothing, here nothing is reported.
    expect(changes).toHaveLength(1);
    expect(engine.state.get()).toEqual({ name: "live" });
  });
});

// The closing wave's S3 (the whole-branch review, engine 2 and 4): the cache
// is every tab's of the browser, so an engine reports by its own place, and
// a write is conditional on where its writer stands.
describe("two tabs on one database (7.8)", () => {
  // A tab or window of the browser: a connection of its own to the same
  // database, and over it a cache, a client, a stream and an engine of its
  // own, as the same device.
  interface Tab {
    f: ScriptedFetch;
    cache: Cache;
    engine: SyncEngine;
    changes: SyncChange[];
    // The body of the stream this tab last opened.
    stream: () => StreamScript;
    // The cursor each of its syncs was asked from.
    syncsAfter: () => string[];
  }
  let tabs: Tab[];

  async function tab(): Promise<Tab> {
    const own = new ScriptedFetch();
    const kept = new Cache(await openDb(factory));
    const reported: SyncChange[] = [];
    let body = new StreamScript();
    own.on("GET", "/v1/stream", () => {
      body = new StreamScript();
      return { status: 200, stream: body };
    });
    const made = new SyncEngine({
      client: new GatewayClient({ fetch: own.fetch, origin: ORIGIN, identity: async () => identity, now: clock.now, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout }),
      cache: kept, build: BUILD, lastSyncedMs: null,
      now: clock.now, sleep: clock.sleep, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout,
      onChange: (reportedChange) => { reported.push(reportedChange); },
      onRevoked: async () => {},
      onFault: (kind, error) => { faults.push([kind, faultReport(kind, error)]); },
      clock: new HerasClock(), onMoved: async () => {}, auditAfter: async () => ({ seq: 0, verified: false }), checkDigests: () => false,
      onDigestMismatch: () => {},
    });
    const one: Tab = {
      f: own, cache: kept, engine: made, changes: reported, stream: () => body,
      syncsAfter: () => own.requests.filter((r) => r.path === "/v1/sync").map((r) => r.query.split("&")[0] ?? ""),
    };
    tabs.push(one);
    return one;
  }

  beforeEach(() => {
    tabs = [];
  });
  afterEach(() => {
    for (const one of tabs) one.engine.stop();
  });

  // Two tabs, in the order asked for: `first` is the one whose writes land first.
  async function two(order: "a first" | "b first"): Promise<[Tab, Tab]> {
    const a = await tab(), b = await tab();
    return order === "a first" ? [a, b] : [b, a];
  }

  const ROSTER_DEVICE = device("bbbbbbbbbbbb", "iPad");
  // What hera sends on every stream: an item, a message, a device of the roster, and a second item.
  const FRAMES = [sseOf(itemEvent(1001, "c17-poll")), sseOf(event(1002, "message", MESSAGE)), sseOf(event(1003, "roster", ROSTER_DEVICE)), sseOf(itemEvent(1004, "prose-yesno"))];
  const FRAME_CHANGES = [
    change({ items: [POLL], snapshots: [shot(1001, "c17-poll")] }), change({ messages: [decodeChatMessage(MESSAGE)] }),
    change({ roster: [decodeDevice(ROSTER_DEVICE)] }), change({ items: [YESNO], snapshots: [shot(1004, "prose-yesno")] }),
  ];

  for (const order of ["a first", "b first"] as const) {
    it("eachEventOfTheStreamIsReportedInBothTabsWhicheverWroteIt, " + order, async () => {
      const [first, second] = await two(order);
      for (const one of [first, second]) {
        one.f.on("GET", "/v1/sync", page({ next: 1000, head: 1000 }));
        one.engine.setVisible(true);
      }
      await settle();
      expect([first.engine.state.get().name, second.engine.state.get().name]).toEqual(["live", "live"]);
      // hera writes each frame to both streams: the first tab's has settled before the second's arrives.
      for (const text of FRAMES) first.stream().push(text);
      await settle();
      for (const text of FRAMES) second.stream().push(text);
      await settle();
      // The first wrote every event; the second wrote none, and reported each all the same.
      expect(first.changes.slice(1)).toEqual(FRAME_CHANGES);
      expect(second.changes.slice(1)).toEqual(FRAME_CHANGES);
      const kept = await cache.read();
      expect([kept.cursor, kept.items.map((entry) => entry.id), kept.roster?.map((entry) => entry.device_id)]).toEqual([1004, [POLL, YESNO], ["bbbbbbbbbbbb"]]);
      expect(faults).toEqual([]);
    });

    it("eachEventIsReportedInBothTabsWhenTheFramesArriveTogether, " + order, async () => {
      const [first, second] = await two(order);
      for (const one of [first, second]) {
        one.f.on("GET", "/v1/sync", page({ next: 1000, head: 1000 }));
        one.engine.setVisible(true);
      }
      await settle();
      // Frame by frame to both, with nothing settled between: whichever transaction is first writes.
      for (const text of FRAMES) {
        first.stream().push(text);
        second.stream().push(text);
      }
      await settle();
      expect(first.changes.slice(1)).toEqual(FRAME_CHANGES);
      expect(second.changes.slice(1)).toEqual(FRAME_CHANGES);
      expect([await cache.cursor(), await cachedIds()]).toEqual([1004, [POLL, YESNO]]);
    });

    it("aPageOvertakenByTheOtherTabIsReportedAndNotWrittenAgain, " + order, async () => {
      const [first, second] = await two(order);
      const events = [itemEvent(1001, "c17-poll"), event(1002, "message", MESSAGE), itemEvent(1003, "prose-yesno")];
      const whole = page({ events, next: 1003, head: 1003 });
      // Both ask from 0. The second's page is held on its way until the first's has landed.
      let release = (): void => {};
      const held = new Promise<void>((resolve) => { release = resolve; });
      first.f.on("GET", "/v1/sync", whole);
      second.f.on("GET", "/v1/sync", async () => {
        await held;
        return whole;
      });
      second.engine.setVisible(true);
      await settle();
      first.engine.setVisible(true);
      await settle();
      expect([first.engine.state.get().name, await cache.cursor()]).toEqual(["live", 1003]);
      const written = await records();
      release();
      await settle();
      // The second tab reports the page it asked for, items and message, asks for no page again, and wrote nothing.
      const reported = pageChange({
        items: [POLL, YESNO], snapshots: [shot(1001, "c17-poll"), shot(1003, "prose-yesno")], messages: [decodeChatMessage(MESSAGE)], serverTime: "2026-11-07T22:20:05.311Z",
      });
      expect(first.changes).toEqual([reported]);
      expect(second.changes).toEqual([reported]);
      expect([second.syncsAfter(), second.engine.state.get().name]).toEqual([["after=0"], "live"]);
      expect(second.f.requests.at(-1)?.query).toBe("after=1003");
      expect(await records()).toEqual(written);
    });

    it("aPageTheOtherTabHasPartOfIsWrittenFromWhereTheCacheStands, " + order, async () => {
      const [first, second] = await two(order);
      // The first tab takes 1001 alone, and its stream stays silent; the second's page, asked from 0, brings 1001 to 1003.
      first.f.on("GET", "/v1/sync", page({ events: [itemEvent(1001, "c17-poll", { ask: "the newer snapshot" })], next: 1001, head: 1001 }));
      let release = (): void => {};
      const held = new Promise<void>((resolve) => { release = resolve; });
      second.f.on("GET", "/v1/sync", async () => {
        await held;
        return page({ events: [itemEvent(1001, "c17-poll", { ask: "the older snapshot" }), event(1002, "message", MESSAGE), itemEvent(1003, "prose-yesno")], next: 1003, head: 1003 });
      });
      second.engine.setVisible(true);
      await settle();
      first.engine.setVisible(true);
      await settle();
      expect(await cache.cursor()).toBe(1001);
      release();
      await settle();
      // What the cache had is left as the first tab wrote it, and what it lacked is written; the second reports its whole page.
      const kept = await cache.read();
      expect([kept.cursor, kept.items.map((entry) => entry.id + " " + String(entry.ask))]).toEqual([1003, [POLL + " the newer snapshot", YESNO + " " + String(item("prose-yesno").ask)]]);
      // Its snapshots are the page's own: the poll's is the older one, which the cache does not keep.
      expect(second.changes).toEqual([pageChange({
        items: [POLL, YESNO], snapshots: [shot(1001, "c17-poll", { ask: "the older snapshot" }), shot(1003, "prose-yesno")],
        messages: [decodeChatMessage(MESSAGE)], serverTime: "2026-11-07T22:20:05.311Z",
      })]);
      expect(second.syncsAfter()).toEqual(["after=0"]);
    });

    it("aResyncInOneTabIsAReloadInTheOther, " + order, async () => {
      // What the cache held before: an item hera no longer lists, at a cursor too far behind.
      await stored(12, { item: item("prose-yesno") });
      const [first, second] = await two(order);
      const open: Answer = { status: 200, json: { items: [sample("c17-poll")], head: 2000 } };
      let release = (): void => {};
      const held = new Promise<void>((resolve) => { release = resolve; });
      for (const one of [first, second]) one.f.on("GET", "/v1/sync", (sent) => (sent.query.startsWith("after=12&") ? RESYNC : page({ next: 2001, head: 2001, events: sent.query.startsWith("after=2000&") ? [itemEvent(2001, "c17-poll", { stream: null, state: "answered" })] : [] })));
      first.f.on("GET", "/v1/items", open);
      second.f.on("GET", "/v1/items", async () => {
        await held;
        return open;
      });
      // Both meet the 410. The second's open items are held on their way; the first replaces the cache, syncs on, and
      // takes event 2001, by which the poll leaves the stream.
      second.engine.setVisible(true);
      await settle();
      first.engine.setVisible(true);
      await settle();
      expect([first.engine.state.get().name, await cache.cursor(), await cachedIds()]).toEqual(["live", 2001, []]);
      expect(first.changes.map((reported) => [reported.items, reported.resynced])).toEqual([[[POLL], true], [[POLL], false]]);
      // The second's open items arrive late, read at head 2000 with the poll still open. Its replacement is not made:
      // the cache is another epoch's. It reloads from the cache, and goes on from the stored cursor.
      release();
      await settle();
      expect([await cache.cursor(), await cachedIds()]).toEqual([2001, []]);
      expect(second.changes[0]).toEqual(change({ items: [], counts: decodeCounts(COUNTS), roster: [], resynced: true }));
      expect(second.syncsAfter()).toEqual(["after=12", "after=2001"]);
      expect(second.engine.state.get().name).toBe("live");
      expect(faults).toEqual([]);
    });
  }

  // SR1 of the residual round (S3, the cursor never moves back), the re-reviewer's probe: one tab's open
  // items are on their way, read at head 1002 with the poll open, when the other tab's stream brings 1003,
  // by which the poll is answered and leaves the stream.
  for (const order of ["the stream's event first", "the replacement first"] as const) {
    it("aResyncNeverTakesTheCursorBackFromAnotherTabsStream, " + order, async () => {
      await stored(12, {});
      const a = await tab(), b = await tab();
      const answered = itemEvent(1003, "c17-poll", { stream: null, state: "answered" });
      // A meets the 410 at cursor 12, and its open items are held on their way. Its next sync finds no network,
      // so that what the cache holds is what its resync left there.
      let release = (): void => {};
      const held = new Promise<void>((resolve) => { release = resolve; });
      a.f.on("GET", "/v1/sync", (sent) => (sent.query.startsWith("after=12&") ? RESYNC : { fail: true }));
      a.f.on("GET", "/v1/items", async () => {
        await held;
        return { status: 200, json: { items: [sample("c17-poll")], head: 1002 } };
      });
      a.engine.setVisible(true);
      await settle();
      expect(a.engine.state.get().name).toBe("resyncing");
      // B syncs to 1002 with the poll open, and is live.
      b.f.on("GET", "/v1/sync", (sent) => (sent.query.startsWith("after=12&")
        ? page({ events: [itemEvent(1001, "c17-poll")], next: 1002, head: 1002 })
        : page({ events: sent.query.startsWith("after=1002&") ? [answered] : [], next: 1003, head: 1003 })));
      b.engine.setVisible(true);
      await settle();
      expect([b.engine.state.get().name, await cache.cursor(), await cachedIds()]).toEqual(["live", 1002, [POLL]]);

      if (order === "the stream's event first") {
        b.stream().push(sseOf(answered));
        await settle();
        expect([await cache.cursor(), await cachedIds()]).toEqual([1003, []]);
        // A's open items land. The cache is past their head, by another writer: the replacement is not made.
        // A reloads from the cache, says so, and goes on from the stored cursor.
        release();
        await settle();
        expect([await cache.cursor(), await cachedIds()]).toEqual([1003, []]);
        expect(a.changes).toEqual([change({ items: [], counts: decodeCounts(COUNTS), roster: [], resynced: true })]);
        expect([a.syncsAfter(), a.engine.state.get().name]).toEqual([["after=12", "after=1003"], "backoff"]);
        expect([b.engine.state.get().name, b.changes.at(-1), b.syncsAfter()]).toEqual(["live", change({ items: [POLL], snapshots: [shot(1003, "c17-poll", { stream: null, state: "answered" })] }), ["after=12"]]);
      } else {
        // A's open items land first: the cursor is at their head, nothing is taken back, and the cache is replaced.
        release();
        await settle();
        expect([await cache.cursor(), await cachedIds(), a.changes]).toEqual([1002, [POLL], [change({ items: [POLL], snapshots: [item("c17-poll")], resynced: true })]]);
        // B's stream then brings 1003 into a cache that is another epoch's: B writes nothing by its old
        // place, reloads, and reads 1003 again from the stored cursor.
        b.stream().push(sseOf(answered));
        await settle();
        expect([await cache.cursor(), await cachedIds()]).toEqual([1003, []]);
        expect([b.engine.state.get().name, b.syncsAfter()]).toEqual(["live", ["after=12", "after=1002"]]);
        expect(b.changes.slice(-2).map((reported) => [reported.items, reported.resynced])).toEqual([[[POLL], true], [[POLL], false]]);
      }
      expect(faults).toEqual([]);
    });
  }

  it("aTabShownAgainSyncsFromItsOwnPlaceAndReportsWhatItMissed", async () => {
    const a = await tab(), b = await tab();
    for (const one of [a, b]) {
      one.f.on("GET", "/v1/sync", page({ next: 1000, head: 1000 }));
      one.engine.setVisible(true);
    }
    await settle();
    // B is hidden; A's stream brings an item and a message, which the cache keeps no trace of.
    b.engine.setVisible(false);
    a.stream().push(sseOf(itemEvent(1001, "c17-poll")));
    a.stream().push(sseOf(event(1002, "message", MESSAGE)));
    await settle();
    expect(await cache.cursor()).toBe(1002);
    // Shown again, B asks from its own place, where a cursor shared with A would have told it nothing.
    b.f.on("GET", "/v1/sync", (sent) => page({ events: sent.query.startsWith("after=1000&") ? [itemEvent(1001, "c17-poll"), event(1002, "message", MESSAGE)] : [], next: 1002, head: 1002 }));
    b.engine.setVisible(true);
    await settle();
    expect(b.syncsAfter()).toEqual(["after=0", "after=1000"]);
    expect(b.changes.at(-1)).toEqual(pageChange({
      items: [POLL], snapshots: [shot(1001, "c17-poll")], messages: [decodeChatMessage(MESSAGE)], serverTime: "2026-11-07T22:20:05.311Z",
    }));
    expect(b.f.requests.at(-1)?.query).toBe("after=1002");
  });

  it("anEngineBeginsFromThePlaceItsPageReadTheCacheAt", async () => {
    // A tab opens on the cache at cursor 1001. Before its engine's first round, another tab's stream stores 1002 and a
    // message at 1003, of which the cache keeps no trace.
    await stored(1001, { item: item("c17-poll") });
    const opened = await cache.stand();
    await stored(1002, { item: item("prose-yesno") });
    await stored(1003, {});
    makeEngine({ at: opened });
    f.on("GET", "/v1/sync", (sent) => page({ events: sent.query.startsWith("after=1001&") ? [itemEvent(1002, "prose-yesno"), event(1003, "message", MESSAGE)] : [], next: 1003, head: 1003 }));
    engine.setVisible(true);
    await settle();
    // It asks from where its page read, not from the cursor as it stands, and so reports what the page never saw.
    expect(syncsAfter()).toEqual(["after=1001"]);
    expect(changes).toEqual([pageChange({
      items: [YESNO], snapshots: [shot(1002, "prose-yesno")], messages: [decodeChatMessage(MESSAGE)], serverTime: "2026-11-07T22:20:05.311Z",
    })]);
    expect([engine.state.get().name, await cache.cursor()]).toEqual(["live", 1003]);
    // Where the cache was replaced whole between the page's read and the first round, the first write finds it so.
    await setUp();
    await stored(1001, { item: item("c17-poll") });
    const before = await cache.stand();
    await cache.replaceAll([item("prose-yesno")], 2000, T0, before);
    makeEngine({ at: before });
    f.on("GET", "/v1/sync", (sent) => page({ next: sent.query.startsWith("after=1001&") ? 1500 : 2000, head: 2000 }));
    engine.setVisible(true);
    await settle();
    expect(syncsAfter()).toEqual(["after=1001", "after=2000"]);
    expect(changes[0]).toEqual(change({ items: [YESNO], snapshots: [keptForm("prose-yesno")], resynced: true }));
    expect([engine.state.get().name, await cachedIds()]).toEqual(["live", [YESNO]]);
  });

  it("aCacheEmptiedUnderALiveStreamIsNeverJumped", async () => {
    const a = await tab();
    a.f.on("GET", "/v1/sync", page({ events: [itemEvent(1001, "c17-poll")], next: 1001, head: 1001 }));
    a.engine.setVisible(true);
    await settle();
    expect([a.engine.state.get().name, await cachedIds()]).toEqual(["live", [POLL]]);
    // Another window empties the stores, as a revocation it read or a later pairing's commit does; the cursor reads 0.
    await wipeAll(db);
    a.f.on("GET", "/v1/items", { status: 200, json: { items: [sample("c17-poll"), sample("prose-yesno")], head: 1002 } });
    a.f.on("GET", "/v1/sync", page({ next: 1002, head: 1002 }));
    // The next event of A's stream would have set the cursor to 1002 over a cache without the poll, for good.
    a.stream().push(sseOf(itemEvent(1002, "prose-yesno")));
    await settle();
    // Nothing was written into the emptied cache by the old place: A took its place again, and said so. The emptied
    // cache is a fresh one, which no sync has confirmed: A read the open items, and asked no page from 0 (the head of sync.ts).
    expect(a.changes.slice(1, 4)).toEqual([
      change({ resynced: true }),
      change({ items: [POLL, YESNO], snapshots: [item("c17-poll"), item("prose-yesno")], resynced: true }),
      pageChange({ serverTime: "2026-11-07T22:20:05.311Z" }),
    ]);
    expect(a.syncsAfter()).toEqual(["after=0", "after=1002"]);
    expect(a.f.requests.filter((r) => r.path === "/v1/items").map((r) => r.query)).toEqual(["state=open"]);
    expect([await cache.cursor(), await cachedIds(), a.engine.state.get().name]).toEqual([1002, [POLL, YESNO], "live"]);
    expect(faults).toEqual([]);
  });

  it("aCacheReplacedAgainAndAgainWaitsADelayBeforeItsSecondReload", async () => {
    const a = await tab();
    // A cache that is emptied each time a page is written: every round ends in a cache that moved.
    class Emptied extends Cache {
      override async applyPage(write: PageWrite, at: Stand): Promise<Found> {
        await wipeAll(db);
        return super.applyPage(write, at);
      }
    }
    const made = new SyncEngine({
      client: new GatewayClient({ fetch: a.f.fetch, origin: ORIGIN, identity: async () => identity, now: clock.now, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout }),
      cache: new Emptied(db), build: BUILD, lastSyncedMs: null,
      now: clock.now, sleep: clock.sleep, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout,
      onChange: () => {}, onRevoked: async () => {}, onFault: () => {},
      clock: new HerasClock(), onMoved: async () => {}, auditAfter: async () => ({ seq: 0, verified: false }), checkDigests: () => false,
      onDigestMismatch: () => {},
    });
    a.f.on("GET", "/v1/sync", page({ next: 5, head: 5 }));
    // The emptied cache is a fresh one, and the round that reloads on it reads the open items before its sync.
    a.f.on("GET", "/v1/items", { status: 200, json: { items: [], head: 5 } });
    made.setVisible(true);
    await settle();
    // One reload without a delay, and then the delay: two syncs, and no more until it has passed.
    expect([a.syncsAfter(), made.state.get()]).toEqual([["after=0", "after=5"], { name: "backoff", untilMs: T0 + 1_000 }]);
    made.stop();
  });

  // A cache that moved under the engine may mean that the key it signs under
  // is the database's no more: another window read a revocation and wiped,
  // or paired the browser again (7.8). So the engine's owner is asked before
  // the engine takes its place again, which writes an epoch into an emptied
  // store, and before the sync that follows is signed. An engine its owner
  // stopped there writes nothing and asks hera nothing (the parity pass's
  // Task 2, W7).
  it("anEngineWhoseCacheMovedAsksItsOwnerBeforeItTakesItsPlaceAgain", async () => {
    const cacheKeys = (): Promise<IDBValidKey[]> => requested(db.transaction("cache").objectStore("cache").getAllKeys());
    // What the owner found each time it was asked: the engine's state, how many changes it had reported, how many requests it had sent, and the cache's keys.
    let found: unknown[] = [];
    let stops = true;
    const onMoved = async (): Promise<void> => {
      found.push([engine.state.get().name, changes.length, f.requests.length, await cacheKeys()]);
      if (stops) engine.stop();
    };
    // A sync page is on its way when another window empties the stores, as a revocation it read does.
    let open: (answer: Answer) => void = () => {};
    const held = new Promise<Answer>((resolve) => { open = resolve; });
    makeEngine({ onMoved });
    f.on("GET", "/v1/sync", () => held);
    engine.setVisible(true);
    await settle();
    expect([engine.state.get().name, f.requests.length]).toEqual(["syncing", 1]);
    await wipeAll(db);
    open(page({ events: [itemEvent(1001, "c17-poll")], next: 1001, head: 1001 }));
    await settle();
    // Asked once, with nothing written. Stopped there, the engine takes no place, reports nothing and signs nothing, then or later.
    expect(found).toEqual([["syncing", 0, 1, []]]);
    expect([f.requests.length, await cacheKeys(), changes, faults]).toEqual([1, [], [], []]);
    await clock.advance(120_000);
    expect([f.requests.length, await cacheKeys(), changes, faults]).toEqual([1, [], [], []]);

    // An owner that lets the engine go on, under a live stream: it is asked once, before the place is taken, and the reload is as it was.
    await setUp();
    found = [];
    stops = false;
    makeEngine({ onMoved });
    f.on("GET", "/v1/sync", page({ events: [itemEvent(1001, "c17-poll")], next: 1001, head: 1001 }));
    engine.setVisible(true);
    await settle();
    expect([engine.state.get().name, asked().length]).toEqual(["live", 2]);
    await wipeAll(db);
    // The emptied cache is a fresh one: once the place is taken, the open items are read, and no page from 0.
    const OPEN: Answer = { status: 200, json: { items: [sample("c17-poll"), sample("prose-yesno")], head: 1002 } };
    f.on("GET", "/v1/items", OPEN);
    f.on("GET", "/v1/sync", page({ next: 1002, head: 1002 }));
    s.push(sseOf(itemEvent(1002, "prose-yesno")));
    await settle();
    expect(found).toEqual([["live", 1, 2, []]]);
    expect(changes.slice(1)).toEqual([
      change({ resynced: true }),
      change({ items: [POLL, YESNO], snapshots: [item("c17-poll"), item("prose-yesno")], resynced: true }),
      pageChange({ serverTime: "2026-11-07T22:20:05.311Z" }),
    ]);
    expect([syncsAfter(), await cache.cursor(), await cachedIds(), engine.state.get().name, faults]).toEqual([["after=0", "after=1002"], 1002, [POLL, YESNO], "live", []]);

    // What the owner rejects with is the `internal` fault: no place is taken and nothing is asked before the delay, after which the owner is asked again.
    await setUp();
    let asks = 0;
    makeEngine({ onMoved: async () => {
      asks += 1;
      if (asks === 1) throw new Error("the owner could not say");
    } });
    f.on("GET", "/v1/sync", page({ events: [itemEvent(1001, "c17-poll")], next: 1001, head: 1001 }));
    f.on("GET", "/v1/items", OPEN);
    engine.setVisible(true);
    await settle();
    await wipeAll(db);
    s.push(sseOf(itemEvent(1002, "prose-yesno")));
    await settle();
    expect([asks, engine.state.get(), asked().slice(2), await cacheKeys(), faults])
      .toEqual([1, { name: "backoff", untilMs: T0 + 1_000 }, [], [], [["internal", "sync fault (internal): Error"]]]);
    f.on("GET", "/v1/sync", page({ next: 1002, head: 1002 }));
    await clock.advance(1_000);
    expect([asks, syncsAfter(), changes[1], engine.state.get().name]).toEqual([2, ["after=0", "after=1002"], change({ resynced: true }), "live"]);
  });
});

// The closing wave's S6 (the whole-branch review, engine 7).
describe("the stream's opening (7.4)", () => {
  it("liveIsEnteredOnlyOnA200OfTheEventStreamType", async () => {
    // A proxy answers the stream's request 200 with a page of its own: the line must never read live over it.
    f.on("GET", "/v1/sync", page({ next: 1000, head: 1000 }));
    f.on("GET", "/v1/stream", { status: 200, text: "<html>It works</html>" });
    engine.setVisible(true);
    await settle();
    expect(states).toEqual(["syncing", "connecting", "backoff"]);
    // And none of the other answers of 2xx is a stream: after the delay the same.
    f.on("GET", "/v1/stream", () => ({ status: 204 }));
    await clock.advance(1_000);
    expect(states).toEqual(["syncing", "connecting", "backoff", "syncing", "connecting", "backoff"]);
    f.on("GET", "/v1/stream", () => ({ status: 200, stream: new StreamScript(), type: "application/json" }));
    await clock.advance(2_000);
    expect(states.filter((name) => name === "live")).toEqual([]);
    // The stream itself opens live.
    f.on("GET", "/v1/stream", () => ({ status: 200, stream: new StreamScript() }));
    await clock.advance(4_000);
    expect(engine.state.get()).toEqual({ name: "live" });
  });
});

describe("refusals and failures (7.4)", () => {
  it("revocationCallsTheWipeAndEndsUnpaired", async () => {
    const order: string[] = [];
    const deps: Partial<SyncDeps> = {
      onRevoked: async () => {
        wipes += 1;
        order.push("the wipe begins");
        await wipeAll(db);
        order.push("the wipe is done");
      },
      onChange: (reported) => {
        changes.push(reported);
        order.push(reported.revoked ? "revoked" : "changed");
      },
    };
    await stored(5, { item: item("c17-poll") });
    makeEngine({ ...deps, lastSyncedMs: 1_794_000_000_000 });
    f.on("GET", "/v1/sync", REVOKED);
    engine.setVisible(true);
    await settle();
    expect([wipes, order]).toEqual([1, ["the wipe begins", "the wipe is done", "revoked"]]);
    expect(changes).toEqual([change({ revoked: true })]);
    expect([states, clock.pending]).toEqual([["syncing", "unpaired"], 0]);
    // What the device last synced went with the store.
    expect(engine.connection.get()).toEqual({ lastHeardMs: null, lastSyncedMs: null, refusalLine: null, clockOff: false, fault: null });
    expect([await cache.cursor(), await cachedIds()]).toEqual([0, []]);
    // Unpaired for good: nothing is sent, whatever the page does.
    engine.setVisible(true);
    engine.online();
    engine.setVisible(false);
    engine.setVisible(true);
    await clock.advance(120_000);
    expect([f.requests.length, engine.state.get(), wipes]).toEqual([1, { name: "unpaired" }, 1]);

    // The same from the stream.
    await setUp();
    order.length = 0;
    makeEngine(deps);
    f.on("GET", "/v1/sync", page({ events: [itemEvent(1001, "c17-poll"), { seq: "one" }], next: 1001, head: 1001 }));
    f.on("GET", "/v1/stream", () => {
      // What the sync counted as unreadable, and when it reached head, go with the store.
      order.push("unreadable " + String(engine.unreadable.get()) + ", synced " + String(engine.connection.get().lastSyncedMs === T0));
      return REVOKED;
    });
    engine.setVisible(true);
    await settle();
    expect([wipes, order]).toEqual([1, ["changed", "unreadable 1, synced true", "the wipe begins", "the wipe is done", "revoked"]]);
    expect(changes.at(-1)).toEqual(change({ revoked: true }));
    expect([states, clock.pending]).toEqual([["syncing", "connecting", "unpaired"], 0]);
    expect([engine.connection.get().lastSyncedMs, engine.unreadable.get()]).toEqual([null, 0]);
    engine.setVisible(true);
    engine.online();
    await clock.advance(120_000);
    expect([f.requests.map((r) => r.path), engine.state.get()]).toEqual([["/v1/sync", "/v1/stream"], { name: "unpaired" }]);
  });

  it("a wipe in hand when the page is hidden is still reported when it ends, and a page shown meanwhile waits for it", async () => {
    let finish = (): void => undefined;
    makeEngine({ onRevoked: () => new Promise<void>((resolve) => { wipes += 1; finish = resolve; }) });
    f.on("GET", "/v1/sync", REVOKED);
    engine.setVisible(true);
    await settle();
    expect([wipes, engine.state.get()]).toEqual([1, { name: "syncing" }]);
    engine.setVisible(false);
    engine.setVisible(true);
    await settle();
    // The loop that was aborted has the wipe in hand still: the next has not begun.
    expect([f.requests.length, states]).toEqual([1, ["syncing", "hidden", "syncing"]]);
    finish();
    await settle();
    // The stores are empty whatever the page shows: the device is unpaired, and the loop that waited never runs.
    expect([states.at(-1), changes, f.requests.length, wipes]).toEqual(["unpaired", [change({ revoked: true })], 1, 1]);

    // One that fails after the page was hidden is that loop's end, without a delay; the next loop syncs.
    await setUp();
    let fail = (): void => undefined;
    makeEngine({ onRevoked: () => new Promise<void>((_resolve, reject) => { wipes += 1; fail = () => { reject(new Error("the wipe failed")); }; }) });
    f.on("GET", "/v1/sync", inTurn(REVOKED, page({ next: 0, head: 0 })));
    engine.setVisible(true);
    await settle();
    engine.setVisible(false);
    engine.setVisible(true);
    await settle();
    expect(f.requests).toHaveLength(1);
    fail();
    await settle();
    expect(states).toEqual(["syncing", "hidden", "syncing", "connecting", "live"]);
    expect([f.requests.map((r) => r.path), changes.map((reported) => reported.revoked), clock.pending]).toEqual([["/v1/sync", "/v1/sync", "/v1/stream"], [false], 1]);
  });

  it("aWipeThatFailsIsNotReportedAndTheNextSyncWipesAgain", async () => {
    let tableAway = true;
    makeEngine({
      onRevoked: async () => {
        wipes += 1;
        if (tableAway) throw new Error("the wipe failed");
        await wipeAll(db);
      },
    });
    const counts = { unread: 1, blocking: 0, rest: 1, badge: 1, check: 0, unreachable: {} };
    f.on("GET", "/v1/sync", inTurn(page({ events: [itemEvent(1, "c17-poll")], next: 1, head: 1, counts }), REVOKED));
    engine.setVisible(true);
    await settle();
    expect(engine.state.get()).toEqual({ name: "live" });

    // The stream ends, and the sync after it is refused: the wipe fails.
    s.end();
    await clock.advance(1_000);
    expect(wipes).toBe(1);
    expect(engine.state.get()).toEqual({ name: "backoff", untilMs: T0 + 3_000 });
    expect(changes.map((reported) => reported.revoked)).toEqual([false]);
    // Neither hera's line nor offline: the store, which could not be wiped.
    expect(engine.connection.get()).toEqual({ lastHeardMs: T0, lastSyncedMs: T0, refusalLine: null, clockOff: false, fault: "store" });
    expect([await cachedIds(), await cache.cursor()]).toEqual([[POLL], 1]);

    // With the store back, the next sync is refused in the same way, and the wipe works.
    tableAway = false;
    await clock.advance(2_000);
    expect(wipes).toBe(2);
    expect(changes.map((reported) => reported.revoked)).toEqual([false, true]);
    expect(changes.at(-1)).toEqual(change({ revoked: true }));
    expect(engine.connection.get()).toEqual({ lastHeardMs: null, lastSyncedMs: null, refusalLine: null, clockOff: false, fault: null });
    expect([await cachedIds(), await cache.cursor(), engine.state.get()]).toEqual([[], 0, { name: "unpaired" }]);
    expect(f.requests.map((r) => r.path)).toEqual(["/v1/sync", "/v1/stream", "/v1/sync", "/v1/sync"]);
    expect(clock.pending).toBe(0);
  });

  it("aClockRefusalShowsTheClockMarkAndBacksOff", async () => {
    f.on("GET", "/v1/sync", inTurn(STALE, page({ next: 0, head: 0 })));
    engine.setVisible(true);
    await settle();
    expect(engine.connection.get()).toEqual({ lastHeardMs: null, lastSyncedMs: null, refusalLine: null, clockOff: true, fault: null });
    expect(engine.state.get()).toEqual({ name: "backoff", untilMs: T0 + 1_000 });
    await clock.advance(1_000);
    expect(engine.state.get()).toEqual({ name: "live" });
    expect(engine.connection.get()).toEqual({ lastHeardMs: T0 + 1_000, lastSyncedMs: T0 + 1_000, refusalLine: null, clockOff: false, fault: null });

    // The same refusal of the stream: the mark, and the delay.
    await setUp();
    f.on("GET", "/v1/sync", page({ next: 0, head: 0 }));
    f.on("GET", "/v1/stream", STALE);
    engine.setVisible(true);
    await settle();
    expect(states).toEqual(["syncing", "connecting", "backoff"]);
    expect(engine.connection.get()).toEqual({ lastHeardMs: T0, lastSyncedMs: T0, refusalLine: null, clockOff: true, fault: null });
  });

  it("failuresGoOfflineAndOnlyASuccessClearsTheRefusal", async () => {
    const limited: Answer = { status: 429, json: { error: { code: "rate_limited", reason: "Too many requests: wait 5 s.", args: {}, retry_after_s: 5 } } };
    const never = { lastHeardMs: null, lastSyncedMs: null };
    // hera refuses for the clock, then for the rate; then no answer comes; then one that cannot be read; then a page.
    f.on("GET", "/v1/sync", inTurn(STALE, limited, { fail: true }, { status: 200, json: { events: [] } }, page({ next: 0, head: 0 }), { fail: true }));
    expect(engine.connection.get()).toEqual({ ...never, refusalLine: null, clockOff: false, fault: null });
    engine.setVisible(true);
    await settle();
    expect(engine.connection.get()).toEqual({ ...never, refusalLine: null, clockOff: true, fault: null });
    await clock.advance(1_000);
    // hera's line takes the clock mark's place: the last refusal is the one shown.
    expect(engine.connection.get()).toEqual({ ...never, refusalLine: "Too many requests: wait 5 s.", clockOff: false, fault: null });
    await clock.advance(2_000);
    expect(engine.connection.get()).toEqual({ ...never, refusalLine: "Too many requests: wait 5 s.", clockOff: false, fault: null });
    await clock.advance(4_000);
    // The answer that cannot be read is a fault, which leaves hera's line as it was.
    expect(engine.connection.get()).toEqual({ ...never, refusalLine: "Too many requests: wait 5 s.", clockOff: false, fault: "decode" });
    expect(engine.state.get()).toEqual({ name: "backoff", untilMs: T0 + 15_000 });
    await clock.advance(8_000);
    const synced = clock.now();
    expect(engine.state.get()).toEqual({ name: "live" });
    expect(engine.connection.get()).toEqual({ lastHeardMs: synced, lastSyncedMs: synced, refusalLine: null, clockOff: false, fault: null });
    await clock.advance(5_000);
    s.fail();
    await settle();
    await clock.advance(16_000);
    expect(states.slice(-3)).toEqual(["backoff", "syncing", "backoff"]);
    expect(engine.connection.get()).toEqual({ lastHeardMs: synced, lastSyncedMs: synced, refusalLine: null, clockOff: false, fault: null });
    expect(changes).toHaveLength(1);
  });

  it("aDeviceWithoutAnIdSendsNothing", async () => {
    identity = { ...identity, deviceId: null };
    engine.setVisible(true);
    await settle();
    expect(engine.state.get()).toEqual({ name: "backoff", untilMs: T0 + 1_000 });
    expect(f.requests).toEqual([]);
  });

  it("a cache that cannot be read backs off, and nothing is sent from a cursor that is not known", async () => {
    class UnreadableCache extends Cache {
      override stand(): Promise<Stand> {
        return Promise.reject(new Error("the store could not be read"));
      }
    }
    makeEngine({ cache: new UnreadableCache(db) });
    engine.setVisible(true);
    await settle();
    expect([engine.state.get(), f.requests.length]).toEqual([{ name: "backoff", untilMs: T0 + 1_000 }, 0]);
  });
});

// The closing wave's S1 (the parked finding of Task 17, with the whole-branch
// review's engine 5): a failure that is no refusal and no silence of hera's
// sets a fault on the connection, is told once for the console, and leaves
// the engine at its delays; a sync that reaches head clears it.
describe("faults (7.4)", () => {
  // A cache whose writes of a page are refused while `broken`.
  class BrokenCache extends Cache {
    broken = true;
    override applyPage(write: PageWrite, at: Stand): Promise<Found> {
      return this.broken ? Promise.reject(new DOMException("The transaction was aborted.", "AbortError")) : super.applyPage(write, at);
    }
  }

  it("aStoreThatFailsSetsTheStoreFaultAndASuccessClearsIt", async () => {
    const broken = new BrokenCache(db);
    makeEngine({ cache: broken });
    f.on("GET", "/v1/sync", page({ events: [itemEvent(1001, "c17-poll")], next: 1001, head: 1001 }));
    engine.setVisible(true);
    await settle();
    // Not offline, and not a refusal: the store. The engine waits out its delay as after any failure.
    expect(engine.state.get()).toEqual({ name: "backoff", untilMs: T0 + 1_000 });
    expect(engine.connection.get()).toEqual({ lastHeardMs: null, lastSyncedMs: null, refusalLine: null, clockOff: false, fault: "store" });
    expect(faults).toEqual([["store", "sync fault (store): AbortError"]]);
    // It tries again, fails again, and the fault that stands is not told a second time.
    await clock.advance(1_000);
    expect(engine.state.get()).toEqual({ name: "backoff", untilMs: T0 + 3_000 });
    expect([syncsAfter(), faults.length, engine.connection.get().fault]).toEqual([["after=0", "after=0"], 1, "store"]);
    // The store works again: the sync reaches head, and the fault is gone.
    broken.broken = false;
    await clock.advance(2_000);
    expect(engine.state.get()).toEqual({ name: "live" });
    expect(engine.connection.get()).toEqual({ lastHeardMs: T0 + 3_000, lastSyncedMs: T0 + 3_000, refusalLine: null, clockOff: false, fault: null });
    // A fault that comes back is told again.
    broken.broken = true;
    s.end();
    await clock.advance(4_000);
    expect(faults.map(([kind]) => kind)).toEqual(["store", "store"]);
  });

  it("anAnswerThatCannotBeReadSetsTheDecodeFault", async () => {
    // A page whose own keys cannot be read; text that is no JSON; a page that goes nowhere; a stream that is none.
    f.on("GET", "/v1/sync", inTurn({ status: 200, json: { events: [] } }, { status: 200, text: "<html>" }, page({ next: 0, head: 9 }), page({ next: 0, head: 0 })));
    f.on("GET", "/v1/stream", inTurn({ status: 200, text: "<html>It works</html>" }, { status: 200, stream: new StreamScript() }));
    engine.setVisible(true);
    await settle();
    expect([engine.state.get().name, engine.connection.get().fault]).toEqual(["backoff", "decode"]);
    expect(faults).toEqual([["decode", "sync fault (decode): GatewayError: GET /v1/sync: keyNotFound at next"]]);
    await clock.advance(1_000);
    await clock.advance(2_000);
    expect([engine.state.get().name, engine.connection.get().fault, faults.length]).toEqual(["backoff", "decode", 1]);
    // The page is read and reaches head, which clears the fault; then the stream's answer is no stream, and sets it again.
    await clock.advance(4_000);
    expect(states.slice(-3)).toEqual(["syncing", "connecting", "backoff"]);
    expect(engine.connection.get()).toEqual({ lastHeardMs: T0 + 7_000, lastSyncedMs: T0 + 7_000, refusalLine: null, clockOff: false, fault: "decode" });
    expect(faults.map(([, text]) => text)).toEqual(["sync fault (decode): GatewayError: GET /v1/sync: keyNotFound at next", "sync fault (decode): GatewayError: GET /v1/stream: not an event stream"]);
    await clock.advance(8_000);
    expect([engine.state.get().name, engine.connection.get().fault]).toEqual(["live", null]);
  });

  // What a proxy answers `GET /v1/stream` with: 200, and a page of its own.
  function proxied(): Answer {
    const body = new StreamScript();
    body.push("<html>It works</html>");
    body.end();
    return { status: 200, stream: body, type: "text/html" };
  }

  // SR3 of the residual round (S1), the re-reviewer's probe: a proxy answers /v1/stream with a page of its
  // own, round after round, while every sync reaches head. The sync cleared the fault each round, so it
  // was written to the console at every retry and the line read Offline during each attempt.
  it("aStandingFaultOfTheStreamIsToldOnceAndStandsAcrossTheRetries", async () => {
    f.on("GET", "/v1/sync", page({ next: 1000, head: 1000 }));
    f.on("GET", "/v1/stream", proxied);
    // The fault as the connection held it at each change of the connection or of the state, from the first
    // time it was set, and the freshness line's first segment as it then read.
    const seen: (FaultKind | null)[] = [];
    const lines = new Set<string>();
    const look = (): void => {
      const fault = engine.connection.get().fault;
      if (fault === null && seen.length === 0) return;
      seen.push(fault);
      lines.add(connectionSegment(engine.state.get().name, engine.connection.get(), clock.now(), "America/Los_Angeles"));
    };
    engine.connection.subscribe(look);
    engine.state.subscribe(look);
    engine.setVisible(true);
    await settle();
    // Ten rounds: the first, and one after each of nine delays.
    for (const delay of [1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000, 30_000, 30_000]) await clock.advance(delay);
    expect([f.requests.filter((r) => r.path === "/v1/stream").length, syncsAfter().length, states.filter((name) => name === "live")]).toEqual([10, 10, []]);
    expect(faults).toEqual([["decode", "sync fault (decode): GatewayError: GET /v1/stream: not an event stream"]]);
    expect([seen.length > 20, [...new Set(seen)], [...lines]]).toEqual([true, ["decode"], ["hera's answer could not be read."]]);
    // Each sync reached head all the same, and says when.
    expect(engine.connection.get()).toEqual({ lastHeardMs: clock.now(), lastSyncedMs: clock.now(), refusalLine: null, clockOff: false, fault: "decode" });

    // A stream that opens ends the fault, on entering `live`.
    f.on("GET", "/v1/stream", () => {
      s = new StreamScript();
      return { status: 200, stream: s };
    });
    await clock.advance(30_000);
    expect([engine.state.get().name, engine.connection.get().fault, faults.length]).toEqual(["live", null, 1]);
    // One that comes back is told again, once.
    f.on("GET", "/v1/stream", proxied);
    s.end();
    await clock.advance(30_000);
    await clock.advance(30_000);
    expect([engine.connection.get().fault, faults.map(([kind]) => kind)]).toEqual(["decode", ["decode", "decode"]]);

    // A fault of the sync's own half beside it is cleared by a sync that reaches head, as before; the
    // stream's stands under it all the while, and neither is told again while it is the same.
    seen.length = 0;
    f.on("GET", "/v1/sync", inTurn({ status: 200, text: "<html>" }, page({ next: 1000, head: 1000 })));
    await clock.advance(30_000);
    expect([engine.connection.get().fault, faults.length]).toEqual(["decode", 2]);
    await clock.advance(30_000);
    expect([engine.connection.get().fault, faults.length, [...new Set(seen)]]).toEqual(["decode", 2, ["decode"]]);
    f.on("GET", "/v1/stream", () => {
      s = new StreamScript();
      return { status: 200, stream: s };
    });
    await clock.advance(30_000);
    expect([engine.state.get().name, engine.connection.get().fault, faults.length]).toEqual(["live", null, 2]);
  });

  // SR3: what else ends a fault of the stream's half, and what does not.
  it("aFaultOfTheStreamStandsUnderAnotherAndEndsWithTheEngine", async () => {
    // A fault of another kind that the sync's half sets over it is told, and shown while it stands; the sync
    // that reaches head ends that one alone, and the stream's fault under it is not told a second time.
    let throws = false;
    makeEngine({
      onChange: () => {
        if (throws) throw new Error("a listener of the changes threw");
      },
    });
    f.on("GET", "/v1/sync", page({ next: 1000, head: 1000 }));
    f.on("GET", "/v1/stream", proxied);
    engine.setVisible(true);
    await settle();
    expect([engine.connection.get().fault, faults.map(([kind]) => kind)]).toEqual(["decode", ["decode"]]);
    throws = true;
    await clock.advance(1_000);
    expect([engine.connection.get().fault, faults.map(([kind]) => kind)]).toEqual(["internal", ["decode", "internal"]]);
    throws = false;
    await clock.advance(2_000);
    expect([engine.state.get().name, engine.connection.get().fault, faults.map(([kind]) => kind)]).toEqual(["backoff", "decode", ["decode", "internal"]]);

    // An engine that is stopped keeps no fault of a stream it will not ask for again; nor does one hera revoked.
    await setUp();
    f.on("GET", "/v1/sync", page({ next: 1000, head: 1000 }));
    f.on("GET", "/v1/stream", proxied);
    engine.setVisible(true);
    await settle();
    await clock.advance(1_000);
    expect(engine.connection.get().fault).toBe("decode");
    engine.stop();
    expect(engine.connection.get().fault).toBeNull();
    await setUp();
    f.on("GET", "/v1/sync", inTurn(page({ next: 1000, head: 1000 }), page({ next: 1000, head: 1000 }), REVOKED));
    f.on("GET", "/v1/stream", proxied);
    engine.setVisible(true);
    await settle();
    await clock.advance(1_000);
    expect([engine.connection.get().fault, faults.length]).toEqual(["decode", 1]);
    await clock.advance(2_000);
    expect([engine.state.get().name, engine.connection.get().fault, wipes]).toEqual(["unpaired", null, 1]);
  });

  // SR3: the same for a fault a frame set, the store failing under the stream: the next round's sync does not clear it.
  it("aFaultAFrameSetStandsUntilAStreamOpensAgain", async () => {
    class FailingCache extends Cache {
      failNext = false;
      override applyEvent(seq: number, write: { item?: Item; device?: Device }, at: Stand): Promise<Found> {
        if (!this.failNext) return super.applyEvent(seq, write, at);
        this.failNext = false;
        return Promise.reject(new DOMException("The quota has been exceeded.", "QuotaExceededError"));
      }
    }
    const failing = new FailingCache(db);
    cache = failing;
    makeEngine({ cache });
    await goLive();
    failing.failNext = true;
    s.push(sseOf(itemEvent(1002, "prose-yesno")));
    await settle();
    expect([engine.state.get().name, engine.connection.get().fault]).toEqual(["backoff", "store"]);
    // The next round's sync reaches head, and its stream is slow to open: the fault stands until it has.
    let open = (): void => {};
    const opening = new Promise<void>((resolve) => { open = resolve; });
    f.on("GET", "/v1/stream", async () => {
      await opening;
      s = new StreamScript();
      return { status: 200, stream: s };
    });
    await clock.advance(1_000);
    expect([engine.state.get().name, engine.connection.get().lastSyncedMs, engine.connection.get().fault]).toEqual(["connecting", T0 + 1_000, "store"]);
    open();
    await settle();
    expect([engine.state.get().name, engine.connection.get().fault, faults.length]).toEqual(["live", null, 1]);
  });

  it("aRefusalAndNoAnswerAreNoFault", async () => {
    f.on("GET", "/v1/sync", inTurn({ fail: true }, NOT_FOUND, { hang: true }));
    engine.setVisible(true);
    await settle();
    await clock.advance(1_000);
    await clock.advance(2_000 + 15_000);
    expect(engine.connection.get()).toEqual({ lastHeardMs: null, lastSyncedMs: null, refusalLine: "Item not found.", clockOff: false, fault: null });
    expect(faults).toEqual([]);
    // Nor is a device without an id, or a client that has ended.
    await setUp();
    identity = { ...identity, deviceId: null };
    engine.setVisible(true);
    await settle();
    expect([engine.state.get().name, engine.connection.get().fault, faults]).toEqual(["backoff", null, []]);
  });

  it("anErrorOfAListenerSetsTheInternalFaultAndTheEngineRetries", async () => {
    let breakNext = true;
    makeEngine({
      onChange: (reported) => {
        if (breakNext) {
          breakNext = false;
          throw new TypeError("a screen's own error");
        }
        changes.push(reported);
      },
    });
    f.on("GET", "/v1/sync", inTurn(page({ events: [itemEvent(1001, "c17-poll")], next: 1001, head: 1001 }), page({ next: 1001, head: 1001 })));
    engine.setVisible(true);
    await settle();
    expect(engine.state.get()).toEqual({ name: "backoff", untilMs: T0 + 1_000 });
    expect(engine.connection.get().fault).toBe("internal");
    // The console is given the error's name and never its message, which may hold anything.
    expect(faults).toEqual([["internal", "sync fault (internal): TypeError"]]);
    // The page was written before its listener failed, so the next sync reads on from it; it reaches head, and the fault is gone.
    await clock.advance(1_000);
    expect(syncsAfter()).toEqual(["after=0", "after=1001"]);
    expect([engine.state.get().name, engine.connection.get().fault]).toEqual(["live", null]);
  });

  it("aThrowOutsideTheRoundNeverEndsTheLoop", async () => {
    // A listener of the state that throws at the first `backoff`, which is set outside the round's own try (the reviewer's probe).
    let thrown = 0;
    engine.state.subscribe((state) => {
      if (state.name === "backoff" && thrown === 0) {
        thrown += 1;
        throw new Error("a screen's effect");
      }
    });
    f.on("GET", "/v1/sync", { fail: true });
    engine.setVisible(true);
    await settle();
    expect([engine.state.get(), engine.connection.get().fault]).toEqual([{ name: "backoff", untilMs: T0 + 1_000 }, "internal"]);
    expect(faults).toEqual([["internal", "sync fault (internal): Error"]]);
    // The loop lives: it waits its delays and asks again, as long as the page is visible.
    await clock.advance(1_000);
    await clock.advance(2_000);
    await clock.advance(4_000);
    expect(f.requests.length).toBe(4);
    expect(engine.state.get()).toEqual({ name: "backoff", untilMs: T0 + 15_000 });
    // And a listener that throws when the page is shown does not keep the loop from starting.
    await setUp();
    engine.state.subscribe((state) => {
      if (state.name === "syncing") throw new Error("a screen's effect");
    });
    f.on("GET", "/v1/sync", page({ next: 0, head: 0 }));
    engine.setVisible(true);
    await settle();
    expect(f.requests.length).toBeGreaterThan(0);
    expect(faults).toEqual([["internal", "sync fault (internal): Error"]]);
    // online() and a hiding whose listeners throw reach their caller with nothing thrown.
    engine.state.subscribe(() => { throw new Error("every time"); });
    expect(() => { engine.online(); engine.setVisible(false); engine.setVisible(true); }).not.toThrow();
  });

  it("aFrameWhoseWriteFailsSetsTheStoreFault", async () => {
    class FailingCache extends Cache {
      failNext = false;
      override applyEvent(seq: number, write: { item?: Item; device?: Device }, at: Stand): Promise<Found> {
        if (!this.failNext) return super.applyEvent(seq, write, at);
        this.failNext = false;
        return Promise.reject(new DOMException("The quota has been exceeded.", "QuotaExceededError"));
      }
    }
    const failing = new FailingCache(db);
    cache = failing;
    makeEngine({ cache });
    await goLive();
    failing.failNext = true;
    s.push(sseOf(itemEvent(1002, "prose-yesno")));
    await settle();
    expect([engine.state.get().name, engine.connection.get().fault]).toEqual(["backoff", "store"]);
    expect(faults).toEqual([["store", "sync fault (store): QuotaExceededError"]]);
    await clock.advance(1_000);
    expect([engine.state.get().name, engine.connection.get().fault]).toEqual(["live", null]);
  });

  it("aWipeThatRejectsSetsTheStoreFault", async () => {
    let fails = true;
    makeEngine({
      onRevoked: async () => {
        wipes += 1;
        if (fails) throw new DOMException("The transaction was aborted.", "AbortError");
        await wipeAll(db);
      },
    });
    f.on("GET", "/v1/sync", REVOKED);
    engine.setVisible(true);
    await settle();
    expect([engine.state.get().name, engine.connection.get().fault, engine.connection.get().refusalLine]).toEqual(["backoff", "store", null]);
    expect(faults).toEqual([["store", "sync fault (store): AbortError"]]);
    fails = false;
    await clock.advance(1_000);
    expect([engine.state.get().name, engine.connection.get().fault, wipes]).toEqual(["unpaired", null, 2]);
  });

  it("aPageHiddenOrAnEngineStoppedSetsNoFault", async () => {
    // What a hiding aborts fails for no reason of its own.
    const broken = new BrokenCache(db);
    makeEngine({ cache: broken });
    f.on("GET", "/v1/sync", { hang: true });
    engine.setVisible(true);
    await settle();
    engine.setVisible(false);
    await settle();
    expect([engine.state.get().name, engine.connection.get().fault, faults]).toEqual(["hidden", null, []]);
  });

  it("whatTheConsoleIsGivenHoldsNoValue", async () => {
    // The kind, the error's name, and a message only where the error is one whose message holds a place and never a value (C1.6).
    expect(faultReport("decode", new GatewayError("decoding", null, null, "GET /v1/sync: typeMismatch at counts.unread"))).toBe("sync fault (decode): GatewayError: GET /v1/sync: typeMismatch at counts.unread");
    expect(faultReport("store", new DecodeError("dataCorrupted", "cursor"))).toBe("sync fault (store): DecodeError: dataCorrupted at cursor");
    expect(faultReport("internal", new TypeError("Positron text that no log may hold"))).toBe("sync fault (internal): TypeError");
    expect(faultReport("internal", "Positron text that no log may hold")).toBe("sync fault (internal): string");
    expect(faultReport("store", null)).toBe("sync fault (store): object");
    // Whose fault it is: the engine's unless the caller says the page's own, of which the same holds. A push manager's
    // rejection read `sync fault (internal): AbortError` until 2026-12-04, and was looked for in the engine first.
    const rejected = new DOMException("Error retrieving push subscription.", "AbortError");
    expect([faultReport("internal", rejected), faultReport("internal", rejected, "sync"), faultReport("internal", rejected, "page")])
      .toEqual(["sync fault (internal): AbortError", "sync fault (internal): AbortError", "page fault (internal): AbortError"]);
    expect(faultReport("store", new DecodeError("dataCorrupted", "cursor"), "page")).toBe("page fault (store): DecodeError: dataCorrupted at cursor");
    expect(faultReport("internal", "Positron text that no log may hold", "page")).toBe("page fault (internal): string");
    // SR4 of the residual round: a place holds no key of a dictionary, which is data too, as a host's name
    // is. A page whose counts cannot be read for one host's rows names the dictionary, and not the host.
    f.on("GET", "/v1/sync", page({ next: 5, head: 5, counts: { ...COUNTS, unreachable: { "a-host-name": "3" } } }));
    engine.setVisible(true);
    await settle();
    expect(faults).toEqual([["decode", "sync fault (decode): GatewayError: GET /v1/sync: typeMismatch at counts.unreachable"]]);
    // And so for a record of the cache, which the same report is given for.
    await setUp();
    await db.transaction("cache", "readwrite").objectStore("cache").put({ ...COUNTS, unreachable: { "a-host-name": "3" } }, "counts");
    const unread = await cache.read().then(() => null, (error: unknown) => error);
    expect(faultReport("store", unread)).toBe("sync fault (store): DecodeError: typeMismatch at counts.unreachable");
  });
});

// The closing wave's S5 (the whole-branch review, bytes 4): an update to a
// kept item that cannot be read must not leave the old snapshot standing and
// answerable.
describe("an update that cannot be read (C0.2)", () => {
  // The kept snapshots, each by its id and whether it needs the pane.
  async function keptItems(): Promise<[string, boolean][]> {
    return (await cache.read()).items.map((kept) => [kept.id, hasUnknownValues(kept)]);
  }

  it("aStreamedUpdateThatCannotBeReadLeavesTheKeptItemNeedingThePane", async () => {
    await goLive(1001, [itemEvent(1001, "c17-poll"), itemEvent(1000, "prose-yesno")]);
    expect(await keptItems()).toEqual([[POLL, false], [YESNO, false]]);
    // hera sends the poll's next snapshot with one key of a wrong type.
    s.push(sseOf(itemEvent(1002, "c17-poll", { ask: 7 })));
    await settle();
    // The cursor is past it, it is counted, and the kept poll is no longer shown as one that can be answered.
    expect([await cache.cursor(), engine.unreadable.get()]).toEqual([1002, 1]);
    expect(await keptItems()).toEqual([[POLL, true], [YESNO, false]]);
    // The change names the poll, for the screen to read it again, and carries no snapshot of it.
    expect(changes.at(-1)).toEqual(change({ items: [POLL], unread: [POLL] }));
    // A snapshot that can be read takes its place.
    s.push(sseOf(itemEvent(1003, "c17-poll")));
    await settle();
    expect(await keptItems()).toEqual([[POLL, false], [YESNO, false]]);
    // One that names no item, or an item the cache does not keep, marks nothing and is counted all the same.
    s.push(sseOf(event(1004, "item", { id: 7 })));
    s.push(sseOf(itemEvent(1005, "answered", { ask: 7 })));
    await settle();
    expect([await cache.cursor(), engine.unreadable.get(), await keptItems()]).toEqual([1005, 3, [[POLL, false], [YESNO, false]]]);
    expect(changes.slice(-2)).toEqual([change(), change({ items: [ANSWERED], unread: [ANSWERED] })]);
  });

  // SR2 of the residual round (S5), the re-reviewer's probe: the update's data is whole, and its envelope
  // cannot be read. The cursor moved past it, and the kept snapshot stood open and unmarked.
  it("aStreamedUpdateWhoseEnvelopeCannotBeReadLeavesTheKeptItemNeedingThePane", async () => {
    await goLive(1001, [itemEvent(1001, "c17-poll"), itemEvent(1000, "prose-yesno")]);
    expect(await keptItems()).toEqual([[POLL, false], [YESNO, false]]);
    // hera sends the poll answered and out of the stream, in an event whose `at` is no time of the wire's.
    s.push(sseOf({ ...(itemEvent(1002, "c17-poll", { stream: null, state: "answered" }) as object), at: "2026-11-07 22:20:05" }));
    await settle();
    // The cursor is past it and it is counted once, as before; the kept poll now needs the pane, and the change names it.
    expect([await cache.cursor(), engine.unreadable.get()]).toEqual([1002, 1]);
    expect(await keptItems()).toEqual([[POLL, true], [YESNO, false]]);
    expect(changes.at(-1)).toEqual(change({ items: [POLL], unread: [POLL] }));
    // A later update that can be read clears the mark.
    s.push(sseOf(itemEvent(1003, "c17-poll")));
    await settle();
    expect(await keptItems()).toEqual([[POLL, false], [YESNO, false]]);
    // An envelope whose seq cannot be read: the frame's `id:` still spells where the cursor goes.
    s.push(sseOf({ ...(itemEvent(1004, "prose-yesno") as object), seq: "1004" }));
    await settle();
    expect([await cache.cursor(), engine.unreadable.get(), await keptItems()]).toEqual([1004, 2, [[POLL, false], [YESNO, true]]]);
    expect(changes.at(-1)).toEqual(change({ items: [YESNO], unread: [YESNO] }));
    // What names no kept item marks nothing, and is counted as before: an event of another type whatever
    // its data holds, data that names no item, and an item the cache does not keep.
    s.push(sseOf({ seq: 1005, at: "yesterday", type: "message", data: { id: POLL } }));
    s.push(sseOf({ seq: 1006, at: "yesterday", type: "item", data: { id: 7 } }));
    s.push(sseOf({ ...(itemEvent(1007, "answered") as object), at: "yesterday" }));
    await settle();
    expect([await cache.cursor(), engine.unreadable.get(), await keptItems()]).toEqual([1007, 5, [[POLL, false], [YESNO, true]]]);
    expect(changes.slice(-3)).toEqual([change(), change(), change({ items: [ANSWERED], unread: [ANSWERED] })]);
    // A frame that is no log event's is no update of an item, whatever its data spells; and an event the
    // engine has taken already, sent again, marks nothing over the snapshot that came after it.
    s.push(frame("id: 1008", "event: counts", "data: " + JSON.stringify({ ...(itemEvent(1008, "c17-poll") as object), at: "yesterday" })));
    s.push(sseOf({ ...(itemEvent(1002, "c17-poll") as object), at: "yesterday" }));
    // Nor does data that is no JSON name anything.
    s.push(frame("id: 1009", "event: item", 'data: {"type": "item", "data": {"id": "' + POLL + '"}'));
    await settle();
    expect([await cache.cursor(), engine.unreadable.get(), await keptItems()]).toEqual([1009, 7, [[POLL, false], [YESNO, true]]]);
    expect(changes.slice(-3)).toEqual([change(), change(), change()]);
    expect([engine.state.get().name, faults]).toEqual(["live", []]);
  });

  // W7's Task 15 (W2's record): the same update, its envelope not to be read,
  // on a frame whose `id:` spells no seq: none at all, an empty one, and text
  // that is no whole number. Nothing says where the cursor would go, so such
  // a frame is passed over: the cursor stays, what the cache keeps of the
  // item it names is not marked, and the change names nothing; it is counted,
  // as every event of the log that cannot be read is. hera's gateway writes
  // `id:` on every event of the log (reads.py), so such a frame is not
  // hera's, and the item's next event marks or replaces what is kept: here
  // the same data under the id that spells its seq.
  it("aLiveFrameWhoseIdSpellsNoSeqIsPassedOver", async () => {
    await goLive(1001, [itemEvent(1001, "c17-poll"), itemEvent(1000, "prose-yesno")]);
    expect(await keptItems()).toEqual([[POLL, false], [YESNO, false]]);
    const data = "data: " + JSON.stringify({ ...(itemEvent(1002, "c17-poll", { stream: null, state: "answered" }) as object), at: "2026-11-07 22:20:05" });
    const frames = [frame("event: item", data), frame("id: ", "event: item", data), frame("id: 1002x", "event: item", data), frame("id: -1002", "event: item", data),
      frame("id: 1e3", "event: item", data), frame("id: 9007199254740993", "event: item", data)];
    for (const text of frames) s.push(text);
    await settle();
    expect([await cache.cursor(), engine.unreadable.get(), await keptItems()]).toEqual([1001, 6, [[POLL, false], [YESNO, false]]]);
    expect(changes.slice(-6)).toEqual([change(), change(), change(), change(), change(), change()]);
    expect([engine.state.get().name, faults]).toEqual(["live", []]);
    // Under the id that spells its seq the same data moves the cursor, marks the kept poll and names it.
    s.push(frame("id: 1002", "event: item", data));
    await settle();
    expect([await cache.cursor(), engine.unreadable.get(), await keptItems()]).toEqual([1002, 7, [[POLL, true], [YESNO, false]]]);
    expect(changes.at(-1)).toEqual(change({ items: [POLL], unread: [POLL] }));
  });

  // SR2: the same in a page, where such an event was null, and named no item.
  it("aPagesUpdateWhoseEnvelopeCannotBeReadLeavesTheKeptItemNeedingThePane", async () => {
    await stored(10, { item: item("c17-poll") });
    await stored(11, { item: item("prose-yesno") });
    const spoiled = (made: unknown, envelope: object): unknown => ({ ...(made as object), ...envelope });
    // The poll's later event has a number for its `at`. The yes/no's first has no time of the wire's, and its second can be read.
    const events = [
      spoiled(itemEvent(12, "c17-poll", { stream: null, state: "answered" }), { at: 1794090005 }),
      spoiled(itemEvent(13, "prose-yesno", { ask: "Never read" }), { at: "yesterday" }),
      itemEvent(14, "prose-yesno", { ask: "Read again?" }),
    ];
    f.on("GET", "/v1/sync", page({ events, next: 14, head: 14 }));
    engine.setVisible(true);
    await settle();
    expect(engine.state.get()).toEqual({ name: "live" });
    // The count is as it was, one for each event that could not be read.
    expect([await cache.cursor(), engine.unreadable.get()]).toEqual([14, 2]);
    expect(await keptItems()).toEqual([[POLL, true], [YESNO, false]]);
    expect((await cache.read()).items[1]?.ask).toBe("Read again?");
    // The change names both, each once, in the order they came, and carries the one snapshot that could be read.
    expect(changes).toEqual([pageChange({ items: [POLL, YESNO], snapshots: [shot(14, "prose-yesno", { ask: "Read again?" })], unread: [POLL],
      serverTime: "2026-11-07T22:20:05.311Z" })]);
    // A readable snapshot and then an event whose seq cannot be read either, in one page: the page's own
    // snapshot is kept, and marked; and an event of another type, or one that names no item, marks nothing.
    f.on("GET", "/v1/sync", page({
      events: [
        itemEvent(15, "prose-yesno", { ask: "And again?" }),
        spoiled(itemEvent(16, "prose-yesno"), { seq: -16 }),
        { seq: 17, at: "yesterday", type: "hold", data: { id: POLL } },
        { seq: 18, at: "yesterday", type: "item", data: { ask: "x" } },
      ],
      next: 18, head: 18,
    }));
    s.end();
    await clock.advance(1_000);
    expect([await cache.cursor(), engine.unreadable.get(), await keptItems()]).toEqual([18, 5, [[POLL, true], [YESNO, true]]]);
    expect((await cache.read()).items[1]?.ask).toBe("And again?");
    // The change says so (the fix wave's ruling R3): the item has a snapshot in it, and its latest word could not be read.
    expect(changes.at(-1)).toEqual(pageChange({ items: [YESNO], snapshots: [shot(15, "prose-yesno", { ask: "And again?" })], unread: [YESNO],
      serverTime: "2026-11-07T22:20:05.311Z" }));
    // A later update that can be read clears the mark, in a page as on the stream.
    f.on("GET", "/v1/sync", page({ events: [itemEvent(19, "c17-poll"), itemEvent(20, "prose-yesno")], next: 20, head: 20 }));
    s.end();
    await clock.advance(2_000);
    expect([await cache.cursor(), await keptItems()]).toEqual([20, [[POLL, false], [YESNO, false]]]);
  });

  it("aPagesUpdateThatCannotBeReadLeavesTheKeptItemNeedingThePane", async () => {
    await stored(10, { item: item("c17-poll") });
    await stored(11, { item: item("prose-yesno") });
    // The poll's later snapshot cannot be read. The yes/no's first cannot, and its second can.
    const events = [itemEvent(12, "c17-poll", { since: "yesterday" }), itemEvent(13, "prose-yesno", { ask: 7 }), itemEvent(14, "prose-yesno", { ask: "Read again?" })];
    f.on("GET", "/v1/sync", page({ events, next: 14, head: 14 }));
    engine.setVisible(true);
    await settle();
    expect(engine.state.get()).toEqual({ name: "live" });
    expect([await cache.cursor(), engine.unreadable.get()]).toEqual([14, 2]);
    expect(await keptItems()).toEqual([[POLL, true], [YESNO, false]]);
    expect((await cache.read()).items[1]?.ask).toBe("Read again?");
    // The change names both, each once, in the order they came, and carries the one snapshot that could be read.
    // The poll's latest word could not be read; the yes/no's, an update that could not be read and then one that could, was.
    expect(changes).toEqual([pageChange({ items: [POLL, YESNO], snapshots: [shot(14, "prose-yesno", { ask: "Read again?" })], unread: [POLL],
      serverTime: "2026-11-07T22:20:05.311Z" })]);
    // A readable snapshot and then one that cannot be read, in one page: the page's own snapshot is kept, and marked.
    f.on("GET", "/v1/sync", page({ events: [itemEvent(15, "prose-yesno", { ask: "And again?" }), itemEvent(16, "prose-yesno", { ask: 7 })], next: 16, head: 16 }));
    s.end();
    await clock.advance(1_000);
    expect(await keptItems()).toEqual([[POLL, true], [YESNO, true]]);
    expect((await cache.read()).items[1]?.ask).toBe("And again?");
    // The change carries the snapshot that could be read, and says that it is not the item's latest word (the
    // fix wave's ruling R3, the review's S3): a screen that took the snapshot alone would leave it answerable.
    expect(changes.at(-1)).toEqual(pageChange({ items: [YESNO], snapshots: [shot(15, "prose-yesno", { ask: "And again?" })], unread: [YESNO],
      serverTime: "2026-11-07T22:20:05.311Z" }));
  });
});

// The closing wave's S7 (the whole-branch review, engine 6, 9 and 10).
describe("what the review left open in the engine (7.3, 7.4)", () => {
  it("theClockLineAndARefusalsLineClearEachOther", async () => {
    const limited: Answer = { status: 429, json: { error: { code: "rate_limited", reason: "Too many requests: wait 5 s.", args: {}, retry_after_s: 5 } } };
    f.on("GET", "/v1/sync", inTurn(STALE, limited, STALE, NOT_FOUND));
    engine.setVisible(true);
    await settle();
    expect([engine.connection.get().clockOff, engine.connection.get().refusalLine]).toEqual([true, null]);
    // The clock is corrected, and the next sync is refused for its rate: the clock's line must not stand beside hera's.
    await clock.advance(1_000);
    expect([engine.connection.get().clockOff, engine.connection.get().refusalLine]).toEqual([false, "Too many requests: wait 5 s."]);
    // And the other way.
    await clock.advance(2_000);
    expect([engine.connection.get().clockOff, engine.connection.get().refusalLine]).toEqual([true, null]);
    await clock.advance(4_000);
    expect([engine.connection.get().clockOff, engine.connection.get().refusalLine]).toEqual([false, "Item not found."]);
  });

  // Puts a record into the store `cache` as no call of the cache would.
  async function plant(key: string, value: unknown): Promise<void> {
    const tx = db.transaction("cache", "readwrite");
    tx.objectStore("cache").put(value, key);
    await new Promise<void>((resolve) => { tx.addEventListener("complete", () => resolve()); });
  }

  it("aCacheRecordThatCannotBeReadEmptiesTheCacheAndTheEngineBuildsItAgain", async () => {
    // What an earlier open left: the poll at cursor 1001, and beside it the key of the pairing, which is no part of the cache.
    await stored(1001, { item: item("c17-poll") });
    const keys = db.transaction("key", "readwrite");
    keys.objectStore("key").put({ device_id: OWN }, "active");
    for (const [key, value] of [["cursor", "1001"], ["cursor", -1], ["epoch", 7]] as const) {
      await plant(key, value);
      makeEngine();
      f.requests.length = 0;
      f.on("GET", "/v1/items", { status: 200, json: { items: [sample("c17-poll"), sample("prose-yesno")], head: 1002 } });
      f.on("GET", "/v1/sync", page({ next: 1002, head: 1002 }));
      engine.setVisible(true);
      await settle();
      // The cache was emptied, which the engine says as a resync's change, and built again with no delay and no fault:
      // from hera's open items, the emptied cache being a fresh one, and by no page from 0 (the head of sync.ts).
      expect(states, key).toEqual(["syncing", "resyncing", "syncing", "connecting", "live"]);
      expect(asked().slice(0, 2), key).toEqual(["/v1/items?state=open", "/v1/sync?after=1002&limit=500&audit_after=0&build=" + BUILD]);
      expect(changes, key).toEqual([
        change({ resynced: true }),
        change({ items: [POLL, YESNO], snapshots: [item("c17-poll"), item("prose-yesno")], resynced: true }),
        pageChange({ serverTime: "2026-11-07T22:20:05.311Z" }),
      ]);
      expect([await cache.cursor(), await cachedIds(), faults], key).toEqual([1002, [POLL, YESNO], []]);
      // The key is never the cache's to empty.
      const kept: unknown = await requested(db.transaction("key").objectStore("key").get("active"));
      expect(kept, key).toEqual({ device_id: OWN });
    }
  });

  it("aRosterThatCannotBeReadUnderTheStreamEmptiesTheCacheToo", async () => {
    await goLive();
    await plant("roster", { not: "a roster" });
    f.on("GET", "/v1/items", { status: 200, json: { items: [sample("c17-poll")], head: 1002 } });
    f.on("GET", "/v1/sync", page({ next: 1002, head: 1002, roster: [device("bbbbbbbbbbbb", "iPad")] }));
    const first = s;
    s.push(sseOf(event(1002, "roster", device("bbbbbbbbbbbb", "iPad"))));
    await settle();
    // The stream is given up, the cache emptied and built again from hera's open items, and the roster is the page's.
    expect(first.cancelled).toBe(true);
    expect(states.slice(-4)).toEqual(["resyncing", "syncing", "connecting", "live"]);
    expect(syncsAfter()).toEqual(["after=0", "after=1002"]);
    expect([(await cache.read()).roster?.map((entry) => entry.device_id), await cachedIds(), faults]).toEqual([["bbbbbbbbbbbb"], [POLL], []]);
  });

  it("anItemRecordThatCannotBeReadDoesNotEndTheStreamAtARosterEvent", async () => {
    // The roster's path reads the roster alone: a snapshot a later build cannot read costs a roster event nothing.
    await goLive();
    await plant("item:" + POLL, { id: 7 });
    s.push(sseOf(event(1002, "roster", device("bbbbbbbbbbbb", "iPad"))));
    await settle();
    expect([engine.state.get().name, await cache.cursor()]).toEqual(["live", 1002]);
    expect(changes.at(-1)).toEqual(change({ roster: [decodeDevice(device("bbbbbbbbbbbb", "iPad"))] }));
  });

  it("aCacheThatStaysUnreadableIsTheStoreFault", async () => {
    // A cache whose stand can never be read, and whose emptying changes nothing.
    class Unreadable extends Cache {
      emptied = 0;
      override stand(): Promise<Stand> {
        return Promise.reject(new DecodeError("dataCorrupted", "cursor"));
      }
      override async empty(): Promise<void> {
        this.emptied += 1;
      }
    }
    const unreadable = new Unreadable(db);
    makeEngine({ cache: unreadable });
    engine.setVisible(true);
    await settle();
    // Emptied once, read again at once, and then the fault and the delay: no round turns in place.
    expect([unreadable.emptied, engine.state.get(), engine.connection.get().fault, f.requests.length]).toEqual([1, { name: "backoff", untilMs: T0 + 1_000 }, "store", 0]);
    expect(faults).toEqual([["store", "sync fault (store): DecodeError: dataCorrupted at cursor"]]);
  });

  it("everyPageOfACatchUpKeepsTheTimeItWasRead", async () => {
    // A page short of head carries the time it was read, by which the cache of a catch-up that never reached head is aged (cache.ts).
    // Such a cache is past 0 with no sync confirmed: what a build before the resync of a fresh cache left of a first catch-up.
    await cache.empty();
    await stored(100, {});
    f.on("GET", "/v1/sync", inTurn(page({ events: [itemEvent(500, "c17-poll")], next: 500, head: 1012 }), { hang: true }));
    engine.setVisible(true);
    await settle();
    expect(syncsAfter()).toEqual(["after=100", "after=500"]);
    expect([await cache.cursor(), (await cache.read()).syncedAt]).toEqual([500, null]);
    // The page is closed before the catch-up reaches head, and opened the next day: the page it applied is kept.
    engine.stop();
    expect(await cache.pruneStale(T0 + 86_400_000)).toBe(false);
    expect([await cache.cursor(), await cachedIds()]).toEqual([500, [POLL]]);
  });
});

// What W2 needs of a change (its plan's row N1): the cache drops an item that
// has left the stream, so the row that reads a departed item's reason (S5.7),
// the bar that reads who answered (S6.8) and the strip's outcome need the
// snapshot itself, as hera served it.
describe("the snapshots of a change (S5.7, S6.8)", () => {
  const IN_PANE = { stream: null, state: "resolved_elsewhere", reason: { code: "answered_in_pane", text: "Answered in the pane: 2", at: "2026-11-07T22:21:00.000Z" } };

  it("aChangeCarriesTheSnapshotsItWrote", async () => {
    // A page: every snapshot it brought, in its order, the one of an item that is in no run of the stream among them.
    await goLive(1002, [itemEvent(1001, "c17-poll"), itemEvent(1002, "answered")]);
    expect(changes).toHaveLength(1);
    expect(changes[0]?.items).toEqual(["qna:2b3b5c56de32", "qna:e1e2e3e4e5e6"]);
    expect(changes[0]?.snapshots.map((snapshot) => snapshot.id)).toEqual(["qna:2b3b5c56de32", "qna:e1e2e3e4e5e6"]);
    expect(changes[0]?.snapshots[1]?.reason?.text).toBe("Answered 2 \u00B7 9 s");
    // As served: the context the cache never keeps is the snapshot's still.
    expect(changes[0]?.snapshots).toEqual([shot(1001, "c17-poll"), shot(1002, "answered")]);
    expect([changes[0]?.snapshots[0]?.context === null, (await cache.item(POLL))?.context]).toEqual([false, null]);
    expect(await cachedIds()).toEqual([POLL]);

    // Live: the poll leaves the stream, and its last snapshot is the change's though the cache has dropped the item.
    s.push(sseOf(itemEvent(1003, "c17-poll", IN_PANE)));
    await settle();
    expect(changes.at(-1)).toEqual(change({ items: [POLL], snapshots: [shot(1003, "c17-poll", IN_PANE)] }));
    expect(changes.at(-1)?.snapshots[0]?.reason).toEqual({ code: "answered_in_pane", text: "Answered in the pane: 2", at: "2026-11-07T22:21:00.000Z" });
    expect(await cache.item("qna:2b3b5c56de32")).toBeNull();

    // A counts frame wrote no item.
    s.push(COUNTS_FRAME);
    await settle();
    expect(changes.at(-1)?.snapshots).toEqual([]);
    expect(changes.at(-1)).toEqual(change({ counts: { unread: 0, blocking: 0, rest: 0, badge: 0, check: 0, unreachable: {} } }));

    // A resync: the open items that could be read, in hera's order.
    f.on("GET", "/v1/sync", inTurn(RESYNC, page({ next: 3000, head: 3000 })));
    f.on("GET", "/v1/items", { status: 200, json: { items: [sample("c17-steward"), { id: 7 }, sample("prose-yesno")], head: 3000 } });
    s.end();
    await clock.advance(1_000);
    expect(engine.state.get()).toEqual({ name: "live" });
    const resynced = changes.filter((reported) => reported.resynced);
    expect(resynced).toEqual([change({ items: ["stq:nix-steward:nix-4", YESNO], snapshots: [item("c17-steward"), item("prose-yesno")], resynced: true })]);
  });

  // The pre-flight's ruling on N1: a change names an item whose snapshot could
  // not be read (C0.2), and so its items are more than its snapshots' ids.
  it("anUpdateThatCannotBeReadIsNamedAndBringsNoSnapshot", async () => {
    // In a page: the poll's snapshot can be read, the yes/no's cannot, and the answered item's envelope cannot.
    const events = [
      itemEvent(1001, "c17-poll"), itemEvent(1002, "prose-yesno", { ask: 7 }),
      { ...(itemEvent(1003, "answered") as object), at: "yesterday" },
    ];
    await goLive(1003, events);
    expect(changes).toEqual([pageChange({ items: [POLL, YESNO, ANSWERED], snapshots: [shot(1001, "c17-poll")], unread: [YESNO, ANSWERED],
      serverTime: "2026-11-07T22:20:05.311Z" })]);
    // Every item named with no snapshot is among those whose latest word could not be read.
    const first = changes[0];
    expect(first?.items.filter((id) => !first.snapshots.some((snapshot) => snapshot.id === id))).toEqual(first?.unread);
    // On the stream: the poll's next snapshot cannot be read, and then one can.
    s.push(sseOf(itemEvent(1004, "c17-poll", { ask: 7 })));
    await settle();
    expect(changes.at(-1)).toEqual(change({ items: [POLL], unread: [POLL] }));
    expect((await cache.item(POLL))?.superseded).toBe(true);
    s.push(sseOf(itemEvent(1005, "c17-poll", { rev: 3 })));
    await settle();
    expect(changes.at(-1)).toEqual(change({ items: [POLL], snapshots: [shot(1005, "c17-poll", { rev: 3 })] }));
    expect((await cache.item(POLL))?.superseded).toBe(false);
  });

  // The ruling's third source of a resync's change: the cache was replaced or
  // emptied under the engine, which reports what the cache holds now, in the
  // form the cache keeps.
  it("aReloadsChangeCarriesWhatTheCacheKeeps", async () => {
    await stored(1001, { item: item("c17-poll") });
    const before = await cache.stand();
    // Another tab's resync replaces the cache: the poll with its context, the Positron item, and the yes/no, whose update could then not be read.
    const now = await cache.replaceAll([item("c17-poll", { rev: 2 }), item("c17-positron"), item("prose-yesno")], 2000, T0, before);
    if (now === null) throw new Error("the replacement was not made");
    await cache.applyEvent(2001, { superseded: YESNO }, now);
    makeEngine({ at: before });
    f.on("GET", "/v1/sync", (sent) => page({ next: sent.query.startsWith("after=1001&") ? 1500 : 2001, head: 2001 }));
    engine.setVisible(true);
    await settle();
    expect(syncsAfter()).toEqual(["after=1001", "after=2001"]);
    const kept = (await cache.read()).items;
    expect(kept.map((entry) => [entry.id, entry.context, entry.superseded])).toEqual([[POLL, null, false], [YESNO, null, true], ["qna:7d0e4b1c9a2f", null, false]]);
    expect(changes[0]).toEqual(change({ items: [POLL, YESNO, "qna:7d0e4b1c9a2f"], snapshots: kept, resynced: true }));
    expect(changes[0]?.snapshots[0]).toEqual({ ...keptForm("c17-poll"), rev: 2 });
    // A cache that was emptied under the engine holds nothing to carry.
    await setUp();
    await goLive();
    await wipeAll(db);
    f.on("GET", "/v1/sync", page({ next: 1001, head: 1001 }));
    s.push(sseOf(itemEvent(1002, "prose-yesno")));
    await settle();
    expect(changes[1]).toEqual(change({ resynced: true }));
  });
});

describe("the delays (C2.4)", () => {
  it("theDelaysClimbAndOnlineSkipsTheRest", async () => {
    f.on("GET", "/v1/sync", { fail: true });
    engine.setVisible(true);
    await settle();
    for (const delay of [1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000]) {
      expect(engine.state.get()).toEqual({ name: "backoff", untilMs: clock.now() + delay });
      await clock.advance(delay);
    }
    expect(engine.state.get()).toEqual({ name: "backoff", untilMs: clock.now() + 30_000 });
    expect(f.requests).toHaveLength(8);
    await clock.advance(5_000);
    expect(clock.pending).toBe(1);
    engine.online();
    expect(engine.state.get()).toEqual({ name: "syncing" });                           // at once
    expect(clock.pending).toBe(0);                                                     // the pending sleep is gone
    await settle();
    expect(f.requests).toHaveLength(9);
    // Being online proves nothing: the next failure waits the next delay.
    expect(engine.state.get()).toEqual({ name: "backoff", untilMs: clock.now() + 30_000 });
    expect(states.slice(-3)).toEqual(["backoff", "syncing", "backoff"]);
  });

  it("online changes nothing but a delay", async () => {
    engine.online();
    expect([engine.state.get(), f.requests.length]).toEqual([{ name: "hidden" }, 0]);
    await goLive();
    engine.online();
    await settle();
    expect([engine.state.get(), f.requests.length, states]).toEqual([{ name: "live" }, 2, ["syncing", "connecting", "live"]]);
  });

  it("aStreamThatLivedAMinuteStartsTheDelaysAgain", async () => {
    f.on("GET", "/v1/sync", inTurn({ fail: true }, { fail: true }, page({ next: 0, head: 0 })));
    engine.setVisible(true);
    await settle();
    expect(engine.state.get()).toEqual({ name: "backoff", untilMs: T0 + 1_000 });
    await clock.advance(1_000);
    expect(engine.state.get()).toEqual({ name: "backoff", untilMs: T0 + 3_000 });
    await clock.advance(2_000);
    expect(engine.state.get()).toEqual({ name: "live" });
    // A frame every 30 s keeps the stream open a minute.
    for (let frames = 0; frames < 2; frames += 1) {
      await clock.advance(30_000);
      s.push(COUNTS_FRAME);
      await settle();
    }
    s.end();
    await settle();
    expect(engine.state.get()).toEqual({ name: "backoff", untilMs: clock.now() + 1_000 });

    // One that lived less goes on to the next delay.
    await setUp();
    f.on("GET", "/v1/sync", inTurn({ fail: true }, { fail: true }, page({ next: 0, head: 0 })));
    engine.setVisible(true);
    await clock.advance(3_000);
    await clock.advance(30_000);
    s.push(COUNTS_FRAME);
    await clock.advance(29_999);
    s.end();
    await settle();
    expect(engine.state.get()).toEqual({ name: "backoff", untilMs: clock.now() + 4_000 });
  });
});

// hera's clock, which the engine measures (src/core/net/herasClock.ts; the lead's word of 2026-12-04): at each sync page that reaches hera's head,
// from the device's clock as the page was asked for and as it arrived and hera's `server_time` on it; before the page is reported, so that what
// hears the report compares that page's own times by it. The device's clock here is the engine's own `now`, which the test sets: hera answers
// `tripMs` after she is asked.
describe("the engine measures hera's clock at each page that reaches her head", () => {
  // A time of hera's that a test puts on the device's clock: a hold's end by her clock.
  const DUE = T0 + 5_000;
  // The device's clock: `ms` it reads now, which hera's answer to a sync finds `tripMs` later.
  let device: { ms: number; tripMs: number };
  // hera's answer to each sync in turn, the last for every sync after it, each arriving `tripMs` after it was asked for.
  function served(...answers: Answer[]): void {
    const next = inTurn(...answers);
    f.on("GET", "/v1/sync", () => {
      device.ms += device.tripMs;
      return next();
    });
  }
  // An engine whose clock reads `aheadMs` more than hera's T0, with `over` in place of its other parts.
  function engineAhead(aheadMs: number, tripMs: number, over: Partial<SyncDeps> = {}): SyncEngine {
    device = { ms: T0 + aheadMs, tripMs };
    return makeEngine({ now: () => device.ms, ...over });
  }
  const HERA_T0 = "2026-11-07T22:20:05.000Z";

  it("aHeadPageMeasuresTheDeviceAheadOrBehindByWhatItShowsForCertain", async () => {
    // Ahead: asked at T0 + 8000 and answered at T0 + 8300 by the device, with hera's clock at T0. Ahead by 8000 for certain.
    engineAhead(8_000, 300);
    expect(engine.clock.onDevice(DUE), "before any sync").toBe(DUE);
    served(page({ next: 4, head: 4, serverTime: HERA_T0 }));
    engine.setVisible(true);
    await settle();
    expect([engine.state.get().name, engine.clock.onDevice(DUE)]).toEqual(["live", DUE + 8_000]);
    // Behind: asked at T0 - 8000 and answered at T0 - 7700. Behind by 7700 for certain.
    await setUp();
    engineAhead(-8_000, 300);
    served(page({ next: 4, head: 4, serverTime: HERA_T0 }));
    engine.setVisible(true);
    await settle();
    expect(engine.clock.onDevice(DUE)).toBe(DUE - 7_700);
    // A clock that is right: hera's time lies between the asking and the arrival, and nothing is moved, however slow the page.
    await setUp();
    engineAhead(-1_500, 4_000);
    served(page({ next: 4, head: 4, serverTime: HERA_T0 }));
    engine.setVisible(true);
    await settle();
    expect(engine.clock.onDevice(DUE)).toBe(DUE);
  });

  it("measuresBeforeThePageIsReportedAndOnlyAtAPageThatReachesHead", async () => {
    // What the report's hearer reads of hera's time as each change comes.
    const heard: [string | null, number][] = [];
    engineAhead(8_000, 100, { onChange: (change) => { heard.push([change.serverTime, engine.clock.onDevice(DUE)]); } });
    // Two pages: the first is short of head, and measures nothing, whatever its `server_time`; the second reaches it.
    served(page({ next: 1, head: 2, serverTime: "2026-11-07T22:19:05.000Z" }), page({ next: 2, head: 2, serverTime: "2026-11-07T22:20:05.100Z" }));
    engine.setVisible(true);
    await settle();
    // The second page was asked for at T0 + 8100 and came at T0 + 8200 with hera at T0 + 100: ahead by 8000 to 8100.
    expect(heard.slice(0, 2)).toEqual([[null, DUE], ["2026-11-07T22:20:05.100Z", DUE + 8_000]]);
  });

  it("measuresAgainAtEachLaterHeadPageAndKeepsOneClockForItsOwner", async () => {
    // The owner's clock, handed in: the engine measures into it, and keeps no other.
    const owners = new HerasClock();
    engineAhead(8_000, 20, { clock: owners });
    expect(engine.clock).toBe(owners);
    served(page({ next: 4, head: 4, serverTime: HERA_T0 }));
    engine.setVisible(true);
    await settle();
    expect(owners.onDevice(DUE)).toBe(DUE + 8_000);
    // Hidden and shown again, with the device's clock set right meanwhile: the next head page excludes what was held, and takes its place.
    engine.setVisible(false);
    await settle();
    device.ms = T0 + 60_000;
    served(page({ next: 4, head: 4, serverTime: "2026-11-07T22:21:05.010Z" }));
    engine.setVisible(true);
    await settle();
    expect([engine.state.get().name, owners.onDevice(DUE)]).toEqual(["live", DUE]);
  });

  // hera refuses the sync of a device more than a minute off (C4.3): no page comes, nothing is measured, and the connection says the clock differs,
  // as before the page measured anything.
  it("aSyncRefusedForTheClockMeasuresNothing", async () => {
    engineAhead(90_000, 20);
    served(STALE);
    engine.setVisible(true);
    await settle();
    expect([engine.connection.get().clockOff, engine.clock.onDevice(DUE)]).toEqual([true, DUE]);
  });
});

// The fault of the review of 2026-12-14 (C1.6; CC-195): a resync replaces the
// cache from the open items, and of an item that left the stream in the
// events it passed over hera says nothing there. A walk is handed that
// item's snapshot and sweeps for it (store/cache.ts); the resync asks hera of
// every item whose words the stores hold and it did not bring
// (`GET /v1/items?ids=`), and keeps the words of none but those hera names
// as items that are not Positron's.
describe("a resync and the words of an item it did not bring (C1.6; CC-195)", () => {
  // The sample chat-handover's chat, and the sample c17-steward's question.
  const HANDOVER = "chat:e6f7a8b9-1794060000", STEWARD = "stq:nix-steward:nix-4";
  const M1 = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", M2 = "7d3e9c1a-5b2f-4e8d-9a6c-1f2e3d4c5b6a", A1 = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10";
  const WORDS = ["half a thought", "WAITING WORDS", "only on gpu-3", "the asker's title"];
  const SYNC_FROM = (after: number): string => "/v1/sync?after=" + String(after) + "&limit=500&audit_after=0&build=" + BUILD;
  // The chat as hera holds it once it has turned Positron and left the stream, served by `?ids=` with its words (C1.6).
  const turned = { ...sample("chat-handover"), positron: true, stream: null, state: "resolved_elsewhere", seq: 2990, rev: 2 };

  async function put(name: StoreName, key: string, value: unknown): Promise<void> {
    const tx = db.transaction(name, "readwrite");
    tx.objectStore(name).put(value, key);
    await committed(tx);
  }

  function keysOf(name: StoreName): Promise<IDBValidKey[]> {
    return requested(db.transaction(name).objectStore(name).getAllKeys());
  }

  function recordsOf(name: StoreName): Promise<unknown[]> {
    return requested(db.transaction(name).objectStore(name).getAll());
  }

  // A record of the outbox as the outbox keeps it: a message with its words, or an answer under the title its item had.
  function waiting(id: string, target: string, kind: "message" | "answer"): unknown {
    const message = kind === "message";
    return {
      id, kind, target, key: message ? null : "1", condition: null, path: message ? null : "screen", digest: message ? null : "d".repeat(64),
      text: message ? "WAITING WORDS " + id : null, title: message ? target : "the asker's title", run: "rest", given_at: "2026-11-07T22:20:05.000Z",
      hold_ms: 5000, shown_message_id: message ? "m-2004" : null, device_id: OWN,
    };
  }

  // The cache at 12 with the chat in the stream as a personal chat; the chat's draft and a message that waits for it;
  // and hera, which answers the cursor 410, lists `open` as the open items, and answers `?ids=` with `byIds`.
  async function away(open: unknown[], byIds: Answer | (() => Answer)): Promise<void> {
    await cache.applyPage({ items: [item("chat-handover")], next: 12, counts: decodeCounts(COUNTS), health: null, roster: [], syncedAt: T0 }, await cache.stand());
    await put("drafts", draftKey(HANDOVER), "half a thought");
    await put("outbox", M1, waiting(M1, HANDOVER, "message"));
    f.on("GET", "/v1/sync", (sent) => (sent.query.startsWith("after=12&") ? RESYNC : page({ next: 3000, head: 3000 })));
    f.on("GET", "/v1/items", (sent) => (sent.query === "state=open" ? { status: 200, json: { items: open, head: 3000 } } : typeof byIds === "function" ? byIds() : byIds));
  }

  // The stream ends, and the round after its delay, however long that is by now, has come to its own stream.
  async function nextRound(): Promise<void> {
    s.end();
    await settle();
    const state = engine.state.get();
    if (state.name !== "backoff") throw new Error("the stream's end began no delay: " + state.name);
    await clock.advance(state.untilMs - clock.now());
    await settle();
  }

  // No store holds any of the words.
  async function holdsNoWords(): Promise<void> {
    const all = JSON.stringify([await recordsOf("cache"), await recordsOf("drafts"), await recordsOf("outbox")]);
    for (const words of WORDS) expect(all, words).not.toContain(words);
  }

  it("aResyncSweepsTheDraftAndTheWaitingMessageOfAnItemThatTurnedPositronAndLeftTheStream", async () => {
    await away([], { status: 200, json: { items: [turned] } });
    engine.setVisible(true);
    await settle();
    expect(engine.state.get()).toEqual({ name: "live" });
    // The words that John typed for the chat while it was a personal one are in no store.
    expect([await keysOf("drafts"), await keysOf("outbox")]).toEqual([[], []]);
    await holdsNoWords();
    // hera was asked of the chat once the catch-up had reached her head, before the stream opened, in the state of the sync.
    expect(asked()).toEqual([SYNC_FROM(12), "/v1/items?state=open", SYNC_FROM(3000), "/v1/items?ids=" + HANDOVER, "/v1/stream?after=3000"]);
    expect(states).toEqual(["syncing", "resyncing", "syncing", "connecting", "live"]);
    // Nothing is owed any more; the message the sweep removed waits in memory for whoever gives its text back (the session).
    expect(await cache.owed()).toEqual([]);
    expect(cache.takeTurnedPositron()).toEqual([waiting(M1, HANDOVER, "message")]);
    // The settling's change is the third, after the resync's and the page's: the chat's snapshot in its withheld form,
    // so that the session holds it as the Positron chat it is. The read served its words (C1.6); the change carries none.
    expect(changes).toHaveLength(3);
    expect([changes[0]?.resynced, changes[0]?.snapshots, changes[2]?.resynced, changes[2]?.items]).toEqual([true, [], false, [HANDOVER]]);
    expect(changes[2]?.snapshots).toEqual([withheldForm(decodeItem(turned))]);
    expect([changes[2]?.snapshots[0]?.positron, changes[2]?.snapshots[0]?.withheld, changes[2]?.snapshots[0]?.stream]).toEqual([true, true, null]);
    for (const words of ["archive-migrate", "Migrate tonight without those three?", "local/archive-migrate"]) {
      expect(JSON.stringify(turned)).toContain(words);
      expect(JSON.stringify(changes), words).not.toContain(words);
    }
  });

  it("onlyTheWordsOfAnItemHeraNamesAsPersonalStay", async () => {
    // Three items left the stream while the page was away, and the stores hold words of each: the chat's draft and
    // its message, the condition of the steward's letter sheet, and the title an answer to the poll was entered under.
    await put("drafts", conditionKey(STEWARD), "only on gpu-3");
    await put("outbox", A1, waiting(A1, POLL, "answer"));
    // hera names the chat as a personal one, out of the stream; an element she serves cannot be read; and the third she does not name.
    await away([], { status: 200, json: { items: [{ ...sample("chat-handover"), stream: null, state: "resolved_elsewhere", seq: 2990, rev: 2 }, { id: 7 }] } });
    engine.setVisible(true);
    await settle();
    expect(asked()).toEqual([SYNC_FROM(12), "/v1/items?state=open", SYNC_FROM(3000), "/v1/items?ids=" + [HANDOVER, POLL, STEWARD].join(","), "/v1/stream?after=3000"]);
    // The chat's words stay. The condition is gone, and the answer waits on under its item's id.
    expect(await keysOf("drafts")).toEqual([draftKey(HANDOVER)]);
    expect(await recordsOf("outbox")).toEqual([{ ...(waiting(A1, POLL, "answer") as object), title: POLL }, waiting(M1, HANDOVER, "message")]);
    expect([await cache.owed(), cache.takeTurnedPositron()]).toEqual([[], []]);
    // The change names no item: hera named none as Positron's.
    expect([changes.length, changes[2]?.items, changes[2]?.snapshots]).toEqual([3, [], []]);
  });

  it("aResyncThatBringsTheItemAsksNothingOfIt", async () => {
    // The chat is still open, and the open items say what it is: nothing is owed, and hera is asked nothing more.
    await away([sample("chat-handover")], NOT_FOUND);
    engine.setVisible(true);
    await settle();
    expect(asked()).toEqual([SYNC_FROM(12), "/v1/items?state=open", SYNC_FROM(3000), "/v1/stream?after=3000"]);
    expect([await keysOf("drafts"), await keysOf("outbox"), await cache.owed(), changes.length]).toEqual([[draftKey(HANDOVER)], [M1], [], 2]);
  });

  it("aReadHeraDoesNotAnswerLeavesTheWordsOwedAndTheNextRoundAsksAgain", async () => {
    // hera fails the read, then refuses it for the device's rate, then answers.
    await away([], inTurn({ fail: true }, { status: 429, json: refusal("rate_limited", "Slow down: retry in 2 s.") }, { status: 200, json: { items: [turned] } }));
    engine.setVisible(true);
    await settle();
    // The round goes on to the stream all the same, with no fault set and no line of a refusal: the list stays in the store.
    // The read that failed is told, once, by the class of what failed it and how many ids stay owed (audit-49, F3:
    // until 2026-12-18 it was told nowhere, and this case held it so).
    const UNANSWERED: [FaultKind, string] = ["internal", "sync fault (internal): OwedUnsettled(transport, 1 owed)"];
    const REFUSED: [FaultKind, string] = ["internal", "sync fault (internal): OwedUnsettled(refused 429, 1 owed)"];
    expect([engine.state.get(), faults, engine.connection.get().fault, engine.connection.get().refusalLine]).toEqual([{ name: "live" }, [UNANSWERED], null, null]);
    expect([await cache.owed(), await keysOf("drafts"), await keysOf("outbox"), changes.length]).toEqual([[HANDOVER], [draftKey(HANDOVER)], [M1], 2]);
    // The stream ends; the next round catches up from the cursor, with no resync, and asks again. hera refuses this one, which is another class, and is told.
    s.end();
    await settle();
    await clock.advance(1_000);
    expect([engine.state.get(), faults, engine.connection.get().fault, engine.connection.get().refusalLine]).toEqual([{ name: "live" }, [UNANSWERED, REFUSED], null, null]);
    expect([await cache.owed(), await keysOf("drafts")]).toEqual([[HANDOVER], [draftKey(HANDOVER)]]);
    // And a page opened anew on that cache, whose engine has the list from the store alone, settles it at its first head, and is told nothing.
    makeEngine();
    engine.setVisible(true);
    await settle();
    expect(asked().slice(5)).toEqual([SYNC_FROM(3000), "/v1/items?ids=" + HANDOVER, "/v1/stream?after=3000", SYNC_FROM(3000), "/v1/items?ids=" + HANDOVER, "/v1/stream?after=3000"]);
    expect([await cache.owed(), await keysOf("drafts"), await keysOf("outbox")]).toEqual([[], [], []]);
    expect(changes.at(-1)?.snapshots).toEqual([withheldForm(decodeItem(turned))]);
    expect(faults).toEqual([UNANSWERED, REFUSED]);
    await holdsNoWords();
    // What was told holds no word of the item, of hera's refusal or of the chat's id.
    for (const [, line] of faults) for (const words of [...WORDS, "Slow down", "rate_limited", HANDOVER, "e6f7a8b9"]) expect(line, words).not.toContain(words);
    // Settled, the list is asked of no more: a later round reads the store and asks hera nothing.
    s.end();
    await settle();
    await clock.advance(1_000);
    expect(asked().slice(11)).toEqual([SYNC_FROM(3000), "/v1/stream?after=3000"]);
  });

  it("aPageHiddenWhileHeraIsAskedSettlesNothing", async () => {
    let release: (answer: Answer) => void = () => {};
    await away([], () => ({ status: 200, json: { items: [turned] } }));
    f.on("GET", "/v1/items", (sent) => (sent.query === "state=open" ? { status: 200, json: { items: [], head: 3000 } } : new Promise<Answer>((resolve) => { release = resolve; })));
    engine.setVisible(true);
    await settle();
    expect(engine.state.get()).toEqual({ name: "syncing" });
    engine.setVisible(false);
    release({ status: 200, json: { items: [turned] } });
    await settle();
    expect([engine.state.get(), await cache.owed(), await keysOf("drafts"), changes.length]).toEqual([{ name: "hidden" }, [HANDOVER], [draftKey(HANDOVER)], 2]);
    // The read was ended by the page's own abort, which is no failure of it: nothing is told.
    expect(faults).toEqual([]);
  });

  // What a read that settled nothing is told as (OwedUnsettled; audit-49, F3): the class of what failed it, never its message.
  it("theClassOfAnUnsettledReadIsTheCallsKindAndStatusOrTheErrorsNameAndNeverAMessage", () => {
    const said = (cause: unknown, count: number): string => faultReport("internal", new OwedUnsettled(cause, count));
    expect(said(new GatewayError("refused", 401, null), 3)).toBe("sync fault (internal): OwedUnsettled(refused 401, 3 owed)");
    expect(said(new GatewayError("transport"), 1)).toBe("sync fault (internal): OwedUnsettled(transport, 1 owed)");
    // A decoding failure's message names a call and a place, and a refusal's may be given one: neither is said.
    expect(said(new GatewayError("decoding", null, null, "GET /v1/items: items[0].title of WAITING WORDS"), 51)).toBe("sync fault (internal): OwedUnsettled(decoding, 51 owed)");
    expect(said(new TypeError("half a thought"), 2)).toBe("sync fault (internal): OwedUnsettled(TypeError, 2 owed)");
    expect(said("half a thought", 2)).toBe("sync fault (internal): OwedUnsettled(string, 2 owed)");
    // The count is the error's own too, and the cause is kept on it for a debugger, outside the report.
    const told = new OwedUnsettled(new GatewayError("transport"), 7);
    expect([told.count, told.cause instanceof GatewayError, told instanceof Error]).toEqual([7, true, true]);
  });

  it("anAnswerThatCannotBeReadIsToldAsADecodingAndSetsNoFault", async () => {
    // hera answers the read with what is no list of items: the page cannot say which of the ids she named.
    await away([], { status: 200, json: { items: "half a thought" } });
    engine.setVisible(true);
    await settle();
    expect([engine.state.get(), engine.connection.get().fault, faults]).toEqual([{ name: "live" }, null, [["decode", "sync fault (decode): OwedUnsettled(decoding, 1 owed)"]]]);
    expect([await cache.owed(), await keysOf("drafts"), await keysOf("outbox")]).toEqual([[HANDOVER], [draftKey(HANDOVER)], [M1]]);
  });

  it("whatTheListenerOfFaultsThrowsAtAnUnsettledReadFailsNoRound", async () => {
    await away([], { fail: true });
    let told = 0;
    makeEngine({ onFault: () => { told += 1; throw new Error("the console is gone"); } });
    engine.setVisible(true);
    await settle();
    // Told once, and the round went on to its stream with no fault of its own for what the listener threw.
    expect([told, engine.state.get(), engine.connection.get().fault, await cache.owed()]).toEqual([1, { name: "live" }, null, [HANDOVER]]);
  });

  it("aReadThatFailsTheSameWayRoundAfterRoundIsToldOnceAndAnewAfterASettlingThatWentThrough", async () => {
    const UNANSWERED: [FaultKind, string] = ["internal", "sync fault (internal): OwedUnsettled(transport, 1 owed)"];
    const POLL_OWED = "qna:000000000001";
    // hera fails the read twice, answers it, and fails it for good from then on.
    await away([], inTurn({ fail: true }, { fail: true }, { status: 200, json: { items: [turned] } }, { fail: true }));
    engine.setVisible(true);
    await settle();
    expect(faults).toEqual([UNANSWERED]);
    // The next round's read fails as the last did, with as many ids owed: nothing more is told, and nothing is set.
    await nextRound();
    expect([engine.state.get(), engine.connection.get().fault, faults, await cache.owed()]).toEqual([{ name: "live" }, null, [UNANSWERED], [HANDOVER]]);
    // The round after it settles the list.
    await nextRound();
    expect([engine.state.get(), faults, await cache.owed(), await keysOf("drafts")]).toEqual([{ name: "live" }, [UNANSWERED], [], []]);
    // A draft of another item, and a second resync that does not bring it: its read fails as the first did, and is told anew.
    await put("drafts", draftKey(POLL_OWED), "half a thought");
    f.on("GET", "/v1/sync", inTurn(RESYNC, page({ next: 3000, head: 3000 })));
    await nextRound();
    expect([engine.state.get(), engine.connection.get().fault, faults, await cache.owed()]).toEqual([{ name: "live" }, null, [UNANSWERED, UNANSWERED], [POLL_OWED]]);
  });

  // What is left out is a repeat of the last line told, and of no line before it (audit-57, L1): the engine keeps the one name.
  it("aFailureThatAlternatesIsToldAtEveryRoundSinceEachLineIsAnotherThanTheLastTold", async () => {
    const UNANSWERED: [FaultKind, string] = ["internal", "sync fault (internal): OwedUnsettled(transport, 1 owed)"];
    const REFUSED: [FaultKind, string] = ["internal", "sync fault (internal): OwedUnsettled(refused 429, 1 owed)"];
    const refused: Answer = { status: 429, json: refusal("rate_limited", "Slow down: retry in 2 s.") };
    // hera fails the read, refuses it, fails it and refuses it, round after round, and no settling comes between.
    await away([], inTurn({ fail: true }, refused, { fail: true }, refused));
    engine.setVisible(true);
    await settle();
    expect(faults).toEqual([UNANSWERED]);
    await nextRound();
    expect(faults).toEqual([UNANSWERED, REFUSED]);
    await nextRound();
    expect(faults).toEqual([UNANSWERED, REFUSED, UNANSWERED]);
    await nextRound();
    expect([engine.state.get(), engine.connection.get().fault, faults, await cache.owed()]).toEqual([{ name: "live" }, null, [UNANSWERED, REFUSED, UNANSWERED, REFUSED], [HANDOVER]]);
    // And the fifth round's, refused as the fourth's was, is the repeat that is left out.
    await nextRound();
    expect(faults).toEqual([UNANSWERED, REFUSED, UNANSWERED, REFUSED]);
  });

  // The line is known by its count as by its class (audit-57, L2): the same failure of fewer ids is another line.
  it("theSameClassWithAnotherCountIsAnotherLineAndIsTold", async () => {
    const POLL_OWED = "qna:000000000001";
    await put("drafts", draftKey(POLL_OWED), "half a thought");
    await away([], { fail: true });
    engine.setVisible(true);
    await settle();
    expect([faults, await cache.owed()]).toEqual([[["internal", "sync fault (internal): OwedUnsettled(transport, 2 owed)"]], [HANDOVER, POLL_OWED]]);
    // Another tab's engine settles one of the two meanwhile (7.8). The next round's read fails as the last did, of the one id left.
    await cache.settleOwed([POLL_OWED], [POLL_OWED]);
    await nextRound();
    expect([engine.state.get(), engine.connection.get().fault, await cache.owed()]).toEqual([{ name: "live" }, null, [HANDOVER]]);
    expect(faults).toEqual([["internal", "sync fault (internal): OwedUnsettled(transport, 2 owed)"], ["internal", "sync fault (internal): OwedUnsettled(transport, 1 owed)"]]);
    // And that line's own repeat is left out.
    await nextRound();
    expect(faults).toHaveLength(2);
  });

  it("theCountIsOfTheReadThatFailedAndOfEveryReadAfterItWhichIsNotMade", async () => {
    // A hundred and ten polls with a draft each beside the chat: a hundred and eleven ids, three reads' worth. hera answers the first and refuses the second.
    const polls = Array.from({ length: 110 }, (_, index) => "qna:" + String(index).padStart(12, "0"));
    for (const id of polls) await put("drafts", draftKey(id), "half a thought");
    const reads: number[] = [];
    await away([], { status: 200, json: { items: [] } });
    f.on("GET", "/v1/items", (sent) => {
      if (sent.query === "state=open") return { status: 200, json: { items: [], head: 3000 } };
      reads.push(sent.query.slice("ids=".length).split(",").length);
      return reads.length === 1 ? { status: 200, json: { items: [] } } : { status: 503, json: refusal("unavailable", "hera is restarting.") };
    });
    engine.setVisible(true);
    await settle();
    // The first fifty are settled, hera naming none. The fifty of the second read and the eleven that were to follow stay owed: sixty-one, which is the
    // count told, in one line; the third read is not made.
    expect(reads).toEqual([50, 50]);
    expect([engine.state.get(), engine.connection.get().fault, engine.connection.get().refusalLine, (await cache.owed()).length]).toEqual([{ name: "live" }, null, null, 61]);
    expect(faults).toEqual([["internal", "sync fault (internal): OwedUnsettled(refused 503, 61 owed)"]]);
  });

  it("aListSettledElsewhereIsOwedNoMoreAndAFailureAfterItIsToldAnew", async () => {
    const UNANSWERED: [FaultKind, string] = ["internal", "sync fault (internal): OwedUnsettled(transport, 1 owed)"];
    const POLL_OWED = "qna:000000000001";
    await away([], { fail: true });
    engine.setVisible(true);
    await settle();
    expect([faults, await cache.owed()]).toEqual([[UNANSWERED], [HANDOVER]]);
    // Another tab's engine settles the list meanwhile (7.8): the next round finds nothing owed, and asks hera nothing of it.
    await cache.settleOwed([HANDOVER], []);
    const before = asked().length;
    await nextRound();
    expect([asked().slice(before), faults, await cache.owed()]).toEqual([[SYNC_FROM(3000), "/v1/stream?after=3000"], [UNANSWERED], []]);
    // A draft of another item, and a second resync that does not bring it: its read fails as the first did, and is told, since what was told of is over.
    await put("drafts", draftKey(POLL_OWED), "half a thought");
    f.on("GET", "/v1/sync", inTurn(RESYNC, page({ next: 3000, head: 3000 })));
    await nextRound();
    expect([engine.state.get(), engine.connection.get().fault, faults, await cache.owed()]).toEqual([{ name: "live" }, null, [UNANSWERED, UNANSWERED], [POLL_OWED]]);
  });

  it("moreIdsThanOneReadTakesAreAskedInTurnAndAnIdThatIsNoItemsIsSweptUnasked", async () => {
    // Sixty polls with a draft each, and a draft under a key that names no item: hera could be asked nothing of it.
    const polls = Array.from({ length: 60 }, (_, index) => "qna:" + String(index).padStart(12, "0"));
    for (const id of polls) await put("drafts", draftKey(id), "half a thought");
    await put("drafts", draftKey("no item's id"), "half a thought");
    // hera names the first poll of each read as a personal item, and no other.
    const reads: string[][] = [];
    await away([], { status: 200, json: { items: [] } });
    f.on("GET", "/v1/items", (sent) => {
      if (sent.query === "state=open") return { status: 200, json: { items: [], head: 3000 } };
      const ids = sent.query.slice("ids=".length).split(",");
      reads.push(ids);
      return { status: 200, json: { items: [{ ...sample("c17-poll"), id: ids[0], stream: null, state: "answered" }] } };
    });
    engine.setVisible(true);
    await settle();
    // The ids in their order, fifty at a time: the chat is the first of the first read, and the eleven left the second.
    const owed = [HANDOVER, ...polls];
    expect(reads).toEqual([owed.slice(0, 50), owed.slice(50)]);
    expect([await keysOf("drafts"), await cache.owed()]).toEqual([[draftKey(HANDOVER), draftKey(owed[50] ?? "")], []]);
    // One change for the id that was not asked, and one for each read.
    expect(changes).toHaveLength(5);
  });
});
