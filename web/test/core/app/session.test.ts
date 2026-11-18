// One session for a pairing (the design, 7.3, 7.4, D14, P9 and section 8):
// the stream fed by the sync, the item read whole, the tag resolved, the
// swipes' log, the purge of Positron text, presence and the tick. Groups of
// tests, each named for where its tests come from.
//
// The first is the plan's own cases; the second this client's own, on what
// the session tells the flow, the stream and the time log; and the third the
// coordinator's rulings on the session. The two after them are a Swift
// file's tests translated, each under its Swift name, on a session where the
// Swift has its app:
// - The Swift's gateway is its fake, which syncs, holds and serves what
//   became of an answer. Here the session is handed each change as the
//   engine would report it (net/sync.ts), built from the wire samples, and
//   hera's answers to the session's own calls are scripted.
// - The app is brought to the front and sent back where the page is made
//   visible and hidden, and a sync the Swift asks for by a network change is
//   a change handed in. `Live` is the engine's state, told by
//   connectionChanged.
// - The Swift's item handed to a swipe is the version a screen's copies show
//   of it. Its `undo()` of the app is the flow's own, which tells the session
//   of the write it takes.
// - A lost call is one POST where the Swift counts two listeners'.
// - There is no store of every item: what the Swift reads from its store is
//   `stored`, the session's snapshot, or the cache where the test says so.
// - The Swift's count of the Positron cache is read by what `whole` gives
//   while the page is hidden: nothing is stored then, so it gives the
//   cache's copy, and none once the cache is empty.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7".
import { IDBFactory } from "fake-indexeddb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanHistoryState, pageTitle } from "../../../src/core/app/routes";
import { InboxSession } from "../../../src/core/app/session";
import { answerBar } from "../../../src/core/item/answerBar";
import { ItemCopies } from "../../../src/core/item/copies";
import type { Shown } from "../../../src/core/item/copies";
import { hm } from "../../../src/core/lines";
import { GatewayClient } from "../../../src/core/net/client";
import type { Connection, SyncChange } from "../../../src/core/net/sync";
import { mergeDisplay } from "../../../src/core/positron/merge";
import { Cache } from "../../../src/core/store/cache";
import type { CacheSnapshot } from "../../../src/core/store/cache";
import { STORES, openDb, requested } from "../../../src/core/store/db";
import { DraftStore } from "../../../src/core/store/drafts";
import { OUTBOX_WINDOW_MS, Outbox } from "../../../src/core/store/outbox";
import { DEFAULT_SETTINGS, SettingsStore } from "../../../src/core/store/settings";
import type { TimingRecord } from "../../../src/core/store/timing";
import { navigationTitle, presentRow } from "../../../src/core/stream/row";
import { rowActions, rowKeyAnswer } from "../../../src/core/stream/rowActions";
import { decodeEvent } from "../../../src/core/wire/events";
import type { Hold } from "../../../src/core/wire/events";
import { decodeHealth } from "../../../src/core/wire/health";
import { newUuid } from "../../../src/core/wire/ids";
import { decodeItem, withheldForm } from "../../../src/core/wire/item";
import type { Answer, Item, ItemOption, Receipt } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { decodeCounts } from "../../../src/core/wire/sync";
import { formatWireTime } from "../../../src/core/wire/time";
import { TestClock, settle } from "../../support/clock";
import { GENERATOR_B64URL, T0, scalarOneKey } from "../../support/keys";
import { TestChannel, TestLocks } from "../../support/locks";
import { fixture } from "../../support/node";
import { itemEvent, refusal } from "../../support/pages";
import { ScriptedFetch } from "../../support/scriptedFetch";
import type { Answer as Scripted, SentRequest } from "../../support/scriptedFetch";

const ORIGIN = "http://127.0.0.1:7444";
const DEVICE = "7c1e2b9a40d3";

// A decoded sample, with the keys of `overrides` in place of its own.
function item(name: string, overrides: Partial<Item> = {}): Item {
  return { ...decodeItem(parseJson(fixture(name))), ...overrides };
}

// What the sample stream-basic holds: its events, and the counts and the health its sync serves.
const BASIC = JSON.parse(fixture("stream-basic")) as { events: { seq: number; item: string }[]; counts: unknown; health: unknown };

// The items of stream-basic as a sync serves them, in the order of its
// events: each event's sample with the event's seq as its own and no context
// (Fixtures.streamBasicItems).
const STREAM: Item[] = BASIC.events.map((entry) => {
  const event = decodeEvent(parseJson(JSON.stringify(itemEvent(entry.seq, entry.item, { context: null }))));
  if (event.payload.type !== "item") throw new Error("the sample " + entry.item + " did not read as an item");
  return event.payload.item;
});
const COUNTS = decodeCounts(parseJson(JSON.stringify(BASIC.counts)));
const HEALTH = decodeHealth(parseJson(JSON.stringify(BASIC.health)));

// The item `id` of stream-basic, with the keys of `overrides` in place of its own.
function sample(id: string, overrides: Partial<Item> = {}): Item {
  const found = STREAM.find((one) => one.id === id);
  if (found === undefined) throw new Error("the sample has no item " + id);
  return { ...structuredClone(found), ...overrides };
}

// The Swift tests' items of stream-basic, by their ids: the routine poll (0),
// the Positron poll (1), the risky permission dialog (3), the steward's
// question that is ready (4), clio's menu (6) and the stall's notice (7).
const POLL = "qna:2b3b5c56de32", POSITRON = "qna:7d0e4b1c9a2f", PERMISSION = "qna:9f3c0d1e2a4b", STQ = "stq:ingest-steward:ingest-2";
const MENU = "qna:c1c2c3c4c5c6", NOTICE = "page:0123456789abcdef0123456789abcdef", STEWARD = "stq:nix-steward:nix-4";
const POLL_TAG = "2805c8d5d9dfcc11", STEWARD_TAG = "9c2d4e6f8a0b1c3d";

// The Positron poll once its text is fetched: stream-basic's, with the text
// set of the sample `positron-text`, the context `context`, and a Reply
// enabled.
function fetchedPositron(context: string | null = null): Item {
  const text = JSON.parse(fixture("positron-text")) as { title: string; ask: string; options: ItemOption[] };
  const withheld = sample(POSITRON);
  return { ...withheld, withheld: false, ask: text.ask, options: text.options, context, asker: { ...withheld.asker, title: text.title },
    escapes: { ...withheld.escapes, reply: { enabled: true, via: "router-text", reason: null } } };
}

// The version of `of` a screen has shown: the first version a screen's copies keep of it.
const show = (of: Item): Shown<Item> => new ItemCopies().show(of);

// A change that carries `part` and nothing else, as the engine makes one (net/sync.ts).
function change(part: Partial<SyncChange> = {}): SyncChange {
  return { items: [], snapshots: [], unread: [], messages: [], holds: [], counts: null, health: null, roster: null, fleet: null, audit: null, serverTime: null,
    resynced: false, revoked: false, ...part };
}

// The change of a sync page that reaches hera's head with `items`, served at T0, with the keys of `over` in place of those.
function page(items: Item[], over: Partial<SyncChange> = {}): SyncChange {
  return change({ items: [...new Set(items.map((one) => one.id))], snapshots: items, counts: COUNTS, health: HEALTH, roster: [],
    serverTime: formatWireTime(T0), ...over });
}

// The change of a frame of the stream that brings `items`.
function frame(...items: Item[]): SyncChange {
  return change({ items: items.map((one) => one.id), snapshots: items });
}

const NO_CACHE: CacheSnapshot = { cursor: 0, items: [], counts: null, health: null, roster: null, syncedAt: null };
const CONNECTION: Connection = { lastHeardMs: T0, lastSyncedMs: T0, refusalLine: null, clockOff: false, fault: null };

// The paths of the calls the cases script.
const answerOf = (id: string): string => "/v1/items/" + id + "/answer";
const readOf = (id: string): string => "/v1/items/" + id + "/read";
const wholeOf = (id: string): string => "/v1/items/" + id;
const holdOf = (id: string): string => "/v1/holds/" + id;
const ITEMS = "/v1/items", PRESENCE = "/v1/presence", BATCH = "/v1/items/read";
const H = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", H2 = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d";

// The lines the cases name.
const POLL_READ = "Marked read \u00B7 ares-pipeline \u00B7 Undo", RECORDED = "\u2713 Recorded";

// hera's 202 for a write of `op` on `target`: the hold `holdId`, due 3 s after T0, with no receipt, and the keys of `over` in place of those.
function accepted(holdId: string, op: string, target: string, over: Record<string, unknown> = {}): Scripted {
  return { status: 202, json: { hold_id: holdId, due_at: "2026-11-07T22:20:08.000Z", op, target, answer_id: null, message_id: null, replayed: false,
    receipt: null, ...over } };
}

// The 200 of `DELETE /v1/holds/{id}`.
function cancelled(holdId: string, op: string, target: string): Scripted {
  return { status: 200, json: { hold_id: holdId, state: "cancelled", op, target } };
}

// C1.2's Answer of this device under `receipt`, with the keys of `over` in place of its own.
function answerOfDevice(answerId: string | null, receipt: Receipt, over: Partial<Answer> = {}): Answer {
  return { answer_id: answerId, by: "app", device_id: DEVICE, via: null, path: "swipe", choice: "1", condition: null, text: null,
    given_at: "2026-11-07T22:20:05.000Z", hold_id: null, due_at: null, receipt, decision: null, ...over };
}

// The hold `id` of `op` on `target`, placed by this device, in `state`, due 3 s after T0, with the keys of `over` in place of those.
function hold(id: string, op: string, target: string, state: string, over: Partial<Hold> = {}): Hold {
  return { hold_id: id, device_id: DEVICE, op, target, targets: null, state, due_at: "2026-11-07T22:20:08.000Z", reason: null, ...over };
}

// A browser's one page, with a session of its own over a scripted hera.
interface Bench {
  db: IDBDatabase;
  f: ScriptedFetch;
  clock: TestClock;
  locks: TestLocks;
  channel: TestChannel;
  cache: Cache;
  settings: SettingsStore;
  session: InboxSession;
  // The ids the session's check of the served digests found, in order.
  mismatches: string[];
}

// A session over `db`, a fresh database unless one is given, on a scripted
// hera that takes every presence report, the clock at T0 in UTC, and the
// device 7c1e2b9a40d3; started on `snapshot`, an empty cache unless given.
// `prepare` runs on the database before the session is made. C5.1's check of
// the served digests is on while `checkDigests` says so, and off without it.
async function bench(on: { db?: IDBDatabase; snapshot?: CacheSnapshot; clock?: TestClock; prepare?: (db: IDBDatabase) => Promise<void>;
  checkDigests?: () => boolean } = {}): Promise<Bench> {
  const db = on.db ?? await openDb(new IDBFactory());
  const f = new ScriptedFetch(), clock = on.clock ?? new TestClock(T0), locks = new TestLocks(), channel = new TestChannel();
  f.on("POST", PRESENCE, { status: 204 });
  if (on.prepare !== undefined) await on.prepare(db);
  const identity = { deviceId: DEVICE, privateKey: await scalarOneKey(), point: GENERATOR_B64URL };
  const client = new GatewayClient({ fetch: f.fetch, origin: ORIGIN, identity: async () => identity, now: clock.now, setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout });
  const cache = new Cache(db), settings = new SettingsStore(db);
  const mismatches: string[] = [];
  const session = new InboxSession({ db, client, cache, settings, locks: locks.port(), channel: channel.port(), deviceId: DEVICE, timeZone: "UTC",
    now: clock.now, checkDigests: on.checkDigests, onDigestMismatch: (itemId) => { mismatches.push(itemId); } });
  await session.start(on.snapshot ?? NO_CACHE);
  return { db, f, clock, locks, channel, cache, settings, session, mismatches };
}

// The page is visible and hera is heard.
async function live(b: Bench): Promise<void> {
  b.session.setVisible(true);
  b.session.connectionChanged("live", CONNECTION);
  await settle();
}

// A bench whose page is visible, hera heard, and stream-basic synced.
async function following(on: Parameters<typeof bench>[0] = {}): Promise<Bench> {
  const b = await bench(on);
  await live(b);
  await b.session.changed(page(STREAM));
  await settle();
  return b;
}

// Holds every request of `method` to `path` until `open` is called, then
// answers each with `answer`: a test acts while a call is out, with no sleep.
function gate(f: ScriptedFetch, method: string, path: string, answer: Scripted): { open: () => void } {
  let open: () => void = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  f.on(method, path, () => opened.then(() => answer));
  return { open: () => open() };
}

// Waits until `ready` holds, a turn of Node's loop at a time. The bound,
// 10 s of the machine's own time, only ends a test that would hang.
async function until(ready: () => boolean): Promise<void> {
  const deadline = performance.now() + 10_000;
  while (!ready()) {
    if (performance.now() > deadline) throw new Error("waited 10 s");
    await new Promise((resolve) => setImmediate(resolve));
  }
}

// The requests `f` was sent of `method` to `path`, and the body of each as its JSON spells it.
const sentTo = (f: ScriptedFetch, method: string, path: string): SentRequest[] => f.requests.filter((request) => request.method === method && request.path === path);
const bodyOf = (request: SentRequest): Record<string, unknown> => JSON.parse(new TextDecoder().decode(request.body)) as Record<string, unknown>;
const bodiesTo = (f: ScriptedFetch, path: string): Record<string, unknown>[] => sentTo(f, "POST", path).map(bodyOf);
const deletes = (f: ScriptedFetch): string[] => f.requests.filter((request) => request.method === "DELETE").map((request) => request.path);

// The session's marks and rows, as arrays.
const sending = (b: Bench): string[] => [...b.session.local.get().sending];
const queued = (b: Bench): string[] => [...b.session.local.get().queued];
const displayed = (b: Bench): string[] => b.session.stream.displayedIds;
const generation = (b: Bench): number => b.session.stream.view.get().generation;

// Every record of the store `name`, and the time log's records.
const recordsOf = (db: IDBDatabase, name: string): Promise<unknown[]> => requested(db.transaction(name).objectStore(name).getAll());
const logged = (b: Bench): Promise<TimingRecord[]> => b.session.timing.records(0);

// Keeps an answer `key` to `to` in the outbox of `db`, given at `givenAtMs` by the path `path`, as an earlier visit left it.
function waiting(to: Item, givenAtMs: number, path: "swipe" | "screen" = "swipe"): (db: IDBDatabase) => Promise<void> {
  return (db) => new Outbox(db, DEVICE).enqueueAnswer(show(to), { key: "1", condition: null, path, answerId: newUuid(), givenAt: formatWireTime(givenAtMs), holdMs: 3000 });
}

// A spy a failed case left on a store's prototype is taken off before the next case.
afterEach(() => {
  vi.restoreAllMocks();
});

describe("one session for a pairing: the plan's own cases", () => {
  // Review Focus 4.
  it("noStoreHoldsPositronTextAfterEveryFlowOfThisPlan", async () => {
    const b = await bench();
    await live(b);
    await b.session.changed(page([sample(POLL), sample(POSITRON)]));
    const rowCopy = fetchedPositron(), whole = fetchedPositron("SHARD CONTEXT WORDS");
    b.f.on("GET", ITEMS, { status: 200, json: { items: [rowCopy] } });
    b.f.on("GET", wholeOf(POSITRON), { status: 200, json: { item: whole } });

    // The row comes on screen, and the next tick fetches its text.
    b.session.rowAppeared(POSITRON);
    b.session.tick(b.clock.now());
    await settle();
    expect(sentTo(b.f, "GET", ITEMS).map((request) => request.query)).toEqual(["ids=" + POSITRON]);
    expect(b.session.rowCopies.get().get(POSITRON)).toMatchObject({ withheld: false, ask: "Retry the shard on gpu-7?", asker: { title: "pos-train" } });
    // John opens it: the item whole, the opened mark, and the time log's opening and close.
    const read = await b.session.whole(POSITRON);
    expect(read).toMatchObject({ live: true, item: { withheld: false, context: "SHARD CONTEXT WORDS", options: [{ label: "Retry" }, { label: "Skip" }] } });
    const fetched = read.item!;
    await b.session.markOpened(POSITRON);
    b.session.timing.opened(fetched);
    await b.session.timing.closed(POSITRON, "left", null, null);
    // Offline: an answer refused, a Reply typed, kept and refused, and a personal item's answer queued.
    b.session.connectionChanged("backoff", CONNECTION);
    expect(await b.session.flow.answer(show(fetched), "1", null, "screen")).toEqual({ type: "refused", line: "Offline: answer it when hera is reachable." });
    b.session.flow.keepTyping("Skip gpu-7 and retry the shard on gpu-3", fetched, "reply");
    expect(await b.session.flow.reply(show(fetched), "Skip gpu-7 and retry the shard on gpu-3")).toEqual({ type: "refused", line: "Not sent \u00B7 Send" });
    expect(b.session.flow.sheetDraft(fetched, "reply")).toMatchObject({ text: "Skip gpu-7 and retry the shard on gpu-3", positron: true });
    expect(await b.session.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    await settle();

    // Every record of every one of the nine stores, as JSON: the stores hold what the flows left, and no word of the Positron item.
    expect(STORES).toHaveLength(9);
    const kept = new Map<string, string>();
    for (const name of STORES) kept.set(name, JSON.stringify(await recordsOf(b.db, name)));
    for (const [name, text] of kept) for (const word of ["pos-train", "Retry", "Skip", "gpu-7", "SHARD"]) expect(text, name + " holds " + word).not.toContain(word);
    expect(JSON.parse(kept.get("marks")!)).toEqual([{ at: T0 }]);
    expect(JSON.parse(kept.get("timing")!)).toMatchObject([{ item_id: POSITRON, kind: "poll", risk: "protected", outcome: "left" }]);
    expect(JSON.parse(kept.get("outbox")!)).toMatchObject([{ kind: "answer", target: POLL, key: "1", title: "ares-pipeline" }]);
    expect(JSON.parse(kept.get("drafts")!)).toEqual([]);

    // The purge: the rows' copies, the whole copy and the Positron draft go.
    const purges = b.session.purges.get();
    b.session.purge();
    expect(b.session.purges.get()).toBe(purges + 1);
    expect(b.session.rowCopies.get().size).toBe(0);
    expect(b.session.flow.sheetDraft(fetched, "reply")).toBeNull();
    // The text cache counts 0: a page that is hidden stores nothing, and what a read gives it is the cache's copy.
    b.session.setVisible(false);
    expect((await b.session.whole(POSITRON)).item).toBeNull();
  });

  // The fix wave's ruling R4 (the review's S9; the design, 7.3 and P9): the
  // store `drafts` never holds a Positron item's draft. A personal item's
  // sheet draft is mirrored to the store; the flow deletes it when the item
  // turns Positron only while it holds that draft in memory, which it does
  // not after a reload, in a tab opened since, or in another tab than the one
  // John typed in. So the session deletes the store's draft itself as it
  // takes a snapshot that turns the item Positron, whatever memory holds: in
  // a change, at the start, at a resync and where a link's tag opens the item.
  it("aStoredDraftLeavesTheStoreWhenItsItemTurnsPositronWhateverMemoryHolds", async () => {
    const WORDS = "Rename only the staging columns";
    // The poll as hera serves it once its session is Positron's: withheld, a `rev` on.
    const turned = (id: string): Item => withheldForm(sample(id, { positron: true, seq: sample(id).seq + 100, rev: sample(id).rev + 1 }));
    // A page where John typed a draft on each of the personal items `ids`, and left: the drafts are in the store.
    const typed = async (...ids: string[]): Promise<IDBDatabase> => {
      const a = await bench();
      await live(a);
      await a.session.changed(page(ids.map((id) => sample(id))));
      for (const id of ids) a.session.flow.keepTyping(WORDS, sample(id), "reply");
      await settle();
      expect(await recordsOf(a.db, "drafts")).toEqual(ids.map(() => WORDS));
      return a.db;
    };

    // In a change, after a reload: a second session over the same database, whose flow holds no draft.
    let db = await typed(POLL, MENU);
    let b = await bench({ db });
    await live(b);
    expect([[...b.session.flow.itemsToWatch], await recordsOf(db, "drafts")]).toEqual([[], [WORDS, WORDS]]);
    await b.session.changed(page([turned(POLL), sample(MENU)]));
    await settle();
    expect([b.session.stored(POLL)?.positron, b.session.stored(POLL)?.withheld, b.session.flow.sheetDraft(b.session.stored(POLL)!, "reply")]).toEqual([true, true, null]);
    // The Positron item's draft is gone; the personal item's stays, and is the sheet's.
    expect(await new DraftStore(db).get(POLL)).toBeNull();
    expect([await new DraftStore(db).get(MENU), await recordsOf(db, "drafts")]).toEqual([WORDS, [WORDS]]);
    // It is deleted as the item turns, not again at each later snapshot of the Positron item.
    const sets = vi.spyOn(DraftStore.prototype, "set");
    await b.session.changed(frame({ ...turned(POLL), seq: turned(POLL).seq + 1, rev: turned(POLL).rev + 1 }));
    await settle();
    expect(sets).not.toHaveBeenCalled();
    sets.mockRestore();

    // At the start, from a cache that already holds the item as a Positron one.
    db = await typed(POLL);
    b = await bench({ db, snapshot: { ...NO_CACHE, items: [turned(POLL)], syncedAt: T0 } });
    await settle();
    expect([b.session.stored(POLL)?.positron, await recordsOf(db, "drafts")]).toEqual([true, []]);

    // At a resync.
    db = await typed(POLL);
    b = await bench({ db });
    await live(b);
    await b.session.changed(change({ items: [POLL], snapshots: [turned(POLL)], resynced: true }));
    await settle();
    expect(await recordsOf(db, "drafts")).toEqual([]);

    // Where a link's tag opens the item, read from hera.
    db = await typed(POLL);
    b = await bench({ db });
    await live(b);
    b.f.on("GET", ITEMS, { status: 200, json: { item: turned(POLL) } });
    expect(await b.session.resolveTag(POLL_TAG)).toEqual({ type: "item", id: POLL, tag: POLL_TAG });
    await settle();
    expect(await recordsOf(db, "drafts")).toEqual([]);
  });

  it("aTagThePageDoesNotHoldIsReadFromHera", async () => {
    const b = await bench();
    await live(b);
    // The cache holds c17-poll, which the session has not yet been told of.
    await b.cache.applyPage({ items: [sample(POLL)], next: 1001, counts: COUNTS, health: null, roster: [], syncedAt: T0 }, await b.cache.stand());
    expect(b.session.stored(POLL)).toBeNull();
    expect(await b.session.resolveTag(POLL_TAG)).toEqual({ type: "item", id: POLL, tag: POLL_TAG });
    // And now the session does, and the cache is not read again.
    expect(b.session.stored(POLL)?.id).toBe(POLL);
    await b.cache.empty();
    expect(await b.session.resolveTag(POLL_TAG)).toEqual({ type: "item", id: POLL, tag: POLL_TAG });
    expect(b.f.requests).toEqual([]);

    const steward = item("c17-steward", { context: null });
    b.f.on("GET", ITEMS, (request) => (request.query === "tag=" + STEWARD_TAG ? { status: 200, json: { item: steward } }
      : { status: 404, json: refusal("unknown_tag", "No item for that link.") }));
    expect(await b.session.resolveTag(STEWARD_TAG)).toEqual({ type: "item", id: STEWARD, tag: STEWARD_TAG });
    expect(b.session.stored(STEWARD)).toEqual(steward);
    expect(await b.session.resolveTag("ffffffffffffffff")).toEqual({ type: "noItem" });
    expect(sentTo(b.f, "GET", ITEMS).map((request) => request.query)).toEqual(["tag=" + STEWARD_TAG, "tag=ffffffffffffffff"]);
    // hera answers a tag with an item that carries another tag: the link opens no item, and that item is not kept (D14).
    const other = item("notice-stall", { context: null });
    b.f.on("GET", ITEMS, { status: 200, json: { item: other } });
    expect(other.tag).not.toBe("dddddddddddddddd");
    expect(await b.session.resolveTag("dddddddddddddddd"), "another tag's item").toEqual({ type: "offline" });
    expect([b.session.stored(other.id), b.session.stored(STEWARD)?.id]).toEqual([null, STEWARD]);
    expect(sentTo(b.f, "GET", ITEMS).at(-1)?.query).toBe("tag=dddddddddddddddd");
    b.f.on("GET", ITEMS, { fail: true });
    expect(await b.session.resolveTag("eeeeeeeeeeeeeeee")).toEqual({ type: "offline" });
    // A tag out of form names no item, and nothing is asked.
    const asked = b.f.requests.length;
    expect(await b.session.resolveTag("Shall I pin?")).toEqual({ type: "noItem" });
    expect(b.f.requests).toHaveLength(asked);
  });

  // Review Focus 4.
  it("thePositronScreenIsTitledPositronItemAndItsStateHoldsItsIdAlone", () => {
    const fetched = fetchedPositron("SHARD CONTEXT WORDS");
    expect(pageTitle(9, true)).toBe("Positron item");
    expect(navigationTitle(fetched)).toBe("Positron item");                              // its text fetched or not
    expect(navigationTitle(sample(POSITRON))).toBe("Positron item");
    expect(cleanHistoryState({ v: 1, item_id: "qna:7d0e4b1c9a2f", title: "pos-train", ask: "Retry the shard on gpu-7?" })).toEqual({ v: 1, item_id: "qna:7d0e4b1c9a2f" });
  });

  it("aRowResolvedElsewhereKeepsItsReasonForTheScreen", async () => {
    const b = await bench();
    await live(b);
    await b.session.changed(page([sample(POLL)]));
    const read = generation(b);
    expect(displayed(b)).toEqual([POLL]);
    await b.session.changed(frame(sample(POLL, { seq: 1013, rev: 2, state: "answered", stream: null,
      reason: { code: "answered_pane", text: "Answered in the pane: 2", at: "2026-11-07T22:20:09.000Z" } })));
    expect(displayed(b)).toEqual([]);
    expect([...b.session.stream.departedSince(read)]).toEqual([POLL]);
    expect(b.session.stored(POLL)!.reason!.text).toBe("Answered in the pane: 2");
  });

  // 7.4: a first open with an empty cache shows no rows until the first sync ends, and never the empty stream's line before it.
  it("theStreamIsNotUpdatedBeforeAFirstSyncEndsOnAnEmptyCache", async () => {
    const b = await bench();
    await live(b);
    expect([generation(b), b.session.synced.get()]).toEqual([0, false]);
    // The first page of a catch-up, short of hera's head.
    await b.session.changed(page([sample(POLL)], { serverTime: null }));
    expect([generation(b), displayed(b), b.session.synced.get()]).toEqual([0, [], false]);
    expect(b.session.stored(POLL)?.id).toBe(POLL);
    await b.session.changed(page([sample(STQ)]));
    expect([generation(b), displayed(b), b.session.synced.get()]).toEqual([1, [POLL, STQ], true]);
    expect(b.session.stream.view.get().title).toBe("Inbox 11 \u00B7 2 on clio");

    // A cache a sync has confirmed is shown at the start, with what it held.
    const kept = await bench({ snapshot: { cursor: 1001, items: [sample(POLL)], counts: COUNTS, health: HEALTH, roster: [], syncedAt: T0 - 60_000 } });
    expect([generation(kept), displayed(kept), kept.session.synced.get()]).toEqual([1, [POLL], true]);
  });

  // A snapshot older than the one held, as another tab's later event leaves it behind, takes no place (7.8).
  it("anOlderSnapshotNeverTakesTheNewerOnesPlace", async () => {
    const b = await following();
    await b.session.changed(frame(sample(POLL, { seq: 1020, rev: 3, stream: null, state: "answered" })));
    await b.session.changed(frame(sample(POLL, { seq: 1015, rev: 2 })));
    expect([b.session.stored(POLL)?.seq, displayed(b).includes(POLL)]).toEqual([1020, false]);
  });

  // The session keeps the newest snapshot of the last 200 items that left the stream.
  it("theLastTwoHundredItemsOutOfTheStreamKeepTheirSnapshots", async () => {
    const b = await following();
    const left = (n: number): Item => sample(POLL, { id: "qna:" + n.toString(16).padStart(12, "0"), tag: n.toString(16).padStart(16, "0"), seq: 2000 + n, stream: null, state: "answered" });
    for (let n = 1; n <= 201; n += 1) await b.session.changed(frame(left(n)));
    expect(b.session.stored(left(1).id)).toBeNull();
    expect(b.session.stored(left(2).id)?.seq).toBe(2002);
    expect(b.session.stored(left(201).id)?.seq).toBe(2201);
    // stream-basic's answered poll, out of the stream from the first, went before them.
    expect(b.session.stored("qna:e1e2e3e4e5e6")).toBeNull();
    expect(b.session.stored(POLL)?.stream).toBe("blocking");
  });

  // A snapshot is kept in its withheld form whatever hera sent (C1.6), as the cache keeps it.
  it("aPositronSnapshotIsKeptWithheldWhateverHeraSent", async () => {
    const b = await following();
    await b.session.changed(frame({ ...fetchedPositron("SHARD CONTEXT WORDS"), seq: 1013 }));
    expect(b.session.stored(POSITRON)).toMatchObject({ withheld: true, ask: null, context: null, options: null, asker: { title: null } });
  });

  it("aReadOfOneItemWaitsOutA429AndGivesNothingOnAnyOtherFailure", async () => {
    const b = await following();
    const answers: Scripted[] = [
      { status: 429, json: { error: { code: "rate_limited", reason: "Too many requests: wait 5 s.", args: {}, retry_after_s: 5 } } },
      { status: 200, json: { item: item("c17-poll") } },
    ];
    b.f.on("GET", wholeOf(POLL), () => answers.shift() ?? { fail: true });
    let read: { item: Item | null; live: boolean } | null = null;
    void b.session.whole(POLL).then((came) => {
      read = came;
    });
    await settle();
    // The caller still waits; a tick before the 5 s are over asks nothing.
    await b.clock.advance(4_000);
    b.session.tick(b.clock.now());
    await settle();
    expect([read, sentTo(b.f, "GET", wholeOf(POLL)).length]).toEqual([null, 1]);
    await b.clock.advance(1_000);
    b.session.tick(b.clock.now());
    await settle();
    expect(read).toMatchObject({ live: true, item: { id: POLL, context: item("c17-poll").context } });
    expect(sentTo(b.f, "GET", wholeOf(POLL))).toHaveLength(2);

    b.f.on("GET", wholeOf(POLL), { status: 404, json: refusal("unknown_item", "No such item.") });
    expect(await b.session.whole(POLL)).toEqual({ item: null, live: true });
    b.f.on("GET", wholeOf(POLL), { fail: true });
    expect(await b.session.whole(POLL)).toEqual({ item: null, live: false });
    // hera's answer for another item is none.
    b.f.on("GET", wholeOf(POLL), { status: 200, json: { item: item("c17-steward") } });
    expect(await b.session.whole(POLL)).toEqual({ item: null, live: false });
    // An id out of form is never asked for.
    const asked = b.f.requests.length;
    expect(await b.session.whole("Shall I pin?")).toEqual({ item: null, live: false });
    expect(b.f.requests).toHaveLength(asked);
  });

  it("theTagOfAnItemIsTheSessionsTheCachesOrHeras", async () => {
    const b = await following();
    expect(await b.session.tagOf(POLL)).toBe(POLL_TAG);
    // An item the cache holds, which the session has not been told of.
    const cached = sample(POLL, { id: "qna:0a0b0c0d0e0f", tag: "0a0b0c0d0e0f0a0b" });
    await b.cache.applyPage({ items: [cached], next: 1001, counts: COUNTS, health: null, roster: [], syncedAt: T0 }, await b.cache.stand());
    expect(b.session.stored(cached.id)).toBeNull();
    expect(await b.session.tagOf(cached.id)).toBe("0a0b0c0d0e0f0a0b");
    expect(b.f.requests).toEqual([]);
    b.f.on("GET", wholeOf("qna:e1e2e3e4e5e7"), { status: 200, json: { item: item("answered", { id: "qna:e1e2e3e4e5e7", tag: "67c00ae649a44b05" }) } });
    expect(await b.session.tagOf("qna:e1e2e3e4e5e7")).toBe("67c00ae649a44b05");
    b.f.on("GET", wholeOf("qna:e1e2e3e4e5e8"), { fail: true });
    expect(await b.session.tagOf("qna:e1e2e3e4e5e8")).toBeNull();
    // hera answers for another item than the one asked for: its tag is not this item's, and no path is written with it.
    b.f.on("GET", wholeOf("qna:e1e2e3e4e5e9"), { status: 200, json: { item: item("answered", { id: "qna:e1e2e3e4e5e7", tag: "67c00ae649a44b05" }) } });
    expect(await b.session.tagOf("qna:e1e2e3e4e5e9"), "another id's item").toBeNull();
    expect(sentTo(b.f, "GET", wholeOf("qna:e1e2e3e4e5e9"))).toHaveLength(1);
  });

  // The rows' Positron text is fetched only while hera is heard and the page is visible, and never kept across a purge.
  it("theRowsFetchTheirPositronTextOnlyWhileLiveAndVisible", async () => {
    const b = await following();
    const answer = gate(b.f, "GET", ITEMS, { status: 200, json: { items: [fetchedPositron()] } });
    b.session.rowAppeared(POSITRON);
    b.session.rowAppeared(POLL);
    b.session.connectionChanged("backoff", CONNECTION);
    b.session.tick(b.clock.now());
    await settle();
    expect(b.f.requests).toEqual([]);
    b.session.connectionChanged("live", CONNECTION);
    b.session.tick(b.clock.now());
    await until(() => b.f.requests.length === 1);
    // The page is hidden while the fetch is out: what it brings is dropped.
    b.session.setVisible(false);
    answer.open();
    await settle();
    expect(b.session.rowCopies.get().size).toBe(0);
    // Nothing reached the text cache. A read of the item whole that hera
    // answers while the page is hidden stores nothing and gives what the
    // cache holds: null, unless the rows' reply was kept under the epoch
    // after the purge, which would give the row's copy here.
    b.f.on("GET", wholeOf(POSITRON), { status: 200, json: { item: fetchedPositron("SHARD CONTEXT WORDS") } });
    expect(await b.session.whole(POSITRON), "nothing reached the text cache").toEqual({ item: null, live: true });
    expect(sentTo(b.f, "GET", wholeOf(POSITRON))).toHaveLength(1);
    // Back in front, the row's text is asked for again, at the pace, and kept.
    b.session.setVisible(true);
    await b.clock.advance(2_000);
    b.session.tick(b.clock.now());
    await settle();
    expect(sentTo(b.f, "GET", ITEMS)).toHaveLength(2);
    expect([...b.session.rowCopies.get().keys()]).toEqual([POSITRON]);
    // A row that has gone asks for nothing.
    b.session.purge();
    b.session.rowDisappeared(POSITRON);
    await b.clock.advance(2_000);
    b.session.tick(b.clock.now());
    await settle();
    expect(sentTo(b.f, "GET", ITEMS)).toHaveLength(2);
  });

  // Section 8: after ten minutes with no key and no pointer the Positron text goes, once, and comes back only after John's next input.
  it("tenIdleMinutesPurgeAndTheTextWaitsForTheNextInput", async () => {
    const b = await following();
    b.f.on("GET", ITEMS, { status: 200, json: { items: [fetchedPositron()] } });
    b.f.on("GET", wholeOf(POSITRON), { status: 200, json: { item: fetchedPositron("SHARD CONTEXT WORDS") } });
    b.session.rowAppeared(POSITRON);
    b.session.tick(b.clock.now());
    await settle();
    expect(b.session.rowCopies.get().size).toBe(1);
    const purges = b.session.purges.get();
    await b.clock.advance(599_000);
    b.session.tick(b.clock.now());
    expect(b.session.purges.get()).toBe(purges);
    await b.clock.advance(1_000);
    b.session.tick(b.clock.now());
    expect([b.session.purges.get(), b.session.rowCopies.get().size]).toEqual([purges + 1, 0]);
    // Idle still: no fetch, no second purge, and a read of the item keeps nothing.
    await b.clock.advance(5_000);
    b.session.tick(b.clock.now());
    await settle();
    expect([b.session.purges.get(), sentTo(b.f, "GET", ITEMS).length]).toEqual([purges + 1, 1]);
    expect((await b.session.whole(POSITRON)).item).toBeNull();
    b.session.inputNoted();
    b.session.tick(b.clock.now());
    await settle();
    expect([sentTo(b.f, "GET", ITEMS).length, b.session.rowCopies.get().size]).toEqual([2, 1]);
    expect((await b.session.whole(POSITRON)).item?.context).toBe("SHARD CONTEXT WORDS");
  });

  // D14's two lines are shown through `line`, for 2 s.
  it("thePassingLineEndsAfterTwoSeconds", async () => {
    const b = await following();
    b.session.line.set("No item for that link.");
    await b.clock.advance(1_999);
    b.session.tick(b.clock.now());
    expect(b.session.line.get()).toBe("No item for that link.");
    await b.clock.advance(1);
    b.session.tick(b.clock.now());
    expect(b.session.line.get()).toBeNull();
    // A second line begins its own 2 s.
    b.session.line.set("Offline: that item opens when hera answers.");
    await b.clock.advance(1_000);
    b.session.line.set("No item for that link.");
    await b.clock.advance(1_500);
    b.session.tick(b.clock.now());
    expect(b.session.line.get()).toBe("No item for that link.");
  });

  // The theme is the theme controller's key of the one settings record: what the session writes never puts an older theme back.
  it("theSessionsSettingsKeepTheThemeTheStoreHolds", async () => {
    const b = await bench();
    await b.settings.write({ ...(await b.settings.read()), theme: "dark" });
    await b.session.saveSettings({ ...b.session.settings.get(), hold_seconds: 5 });
    expect(await b.settings.read()).toEqual({ ...DEFAULT_SETTINGS, quick_replies: [], hold_seconds: 5, theme: "dark" });
    expect(b.session.settings.get()).toMatchObject({ hold_seconds: 5, theme: "dark" });
  });
});

describe("one session for a pairing: what the flow, the stream and the log are told", () => {
  // The flow is shown the holds each change brought, and the snapshots of the items it watches though no write marks them.
  it("theFlowIsShownTheHoldsAndTheItemsItWatches", async () => {
    const b = await following();
    // A hold hera dropped shows its reason, and the item is no longer sending.
    b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
    await b.session.swipeAnswer(show(sample(POLL)), "1", false);
    expect(sending(b)).toEqual([POLL]);
    await b.session.changed(change({ holds: [hold(H, "answer", POLL, "dropped", { reason: { code: "not_sent_restart", text: "Not sent: gateway restarted",
      at: "2026-11-07T22:20:06.000Z" } })] }));
    expect([sending(b), b.session.flow.strip.get()?.text, displayed(b).includes(POLL)]).toEqual([[], "Not sent: gateway restarted", true]);

    // A steward's letter settles on `sent`, and its item is watched on for the receipt the steward's turn leaves.
    b.f.on("POST", answerOf(STQ), accepted(H2, "answer", STQ));
    await b.session.flow.answer(show(sample(STQ)), "A", null, "screen");
    const answerId = String(bodiesTo(b.f, answerOf(STQ))[0]!.answer_id);
    const letter = (seq: number, state: string, text: string): Item => sample(STQ, { seq, rev: seq - 1000, state: "answered", stream: null,
      answer: answerOfDevice(answerId, { state, code: null, text, at: null }, { path: "screen", choice: "A" }) });
    await b.session.changed(frame(letter(1013, "sent", "Sent \u00B7 the steward applies it at its next turn")));
    expect([sending(b), b.session.flow.strip.get()?.text]).toEqual([[], "Sent \u00B7 the steward applies it at its next turn"]);
    await b.clock.advance(2_000);
    b.session.tick(b.clock.now());
    expect(b.session.flow.strip.get()).toBeNull();
    await b.session.changed(frame(letter(1014, "applied", "\u2713 Applied")));
    expect(b.session.flow.strip.get()).toMatchObject({ text: "\u2713 Applied", tone: "success" });
  });

  // The stream is given the snapshot of an item its own write took out of the stream, so that one settled there is let go, and its return is an arrival.
  it("anItemSettledOutOfTheStreamUnderItsOwnWriteComesBackAsAnArrival", async () => {
    const b = await following();
    b.session.stream.setHolding(true);
    b.f.on("POST", readOf(NOTICE), accepted(H, "read", NOTICE));
    await b.session.flow.write({ type: "read" }, show(sample(NOTICE)));
    await b.session.changed(frame(sample(NOTICE, { seq: 1013, rev: 2, state: "held", stream: null })));
    expect([sending(b), displayed(b).includes(NOTICE)]).toEqual([[NOTICE], false]);
    // The hold applies: the notice is read, out of the stream, and the write has settled.
    await b.session.changed(change({ items: [NOTICE], snapshots: [sample(NOTICE, { seq: 1015, rev: 3, state: "read", stream: null })],
      holds: [hold(H, "read", NOTICE, "applied")] }));
    expect([sending(b), [...b.session.stream.awaitingReturn]]).toEqual([[], []]);
    // Marked unread elsewhere, it comes back: an arrival like any other, held behind the pill.
    await b.session.changed(frame(sample(NOTICE, { seq: 1017, rev: 4 })));
    expect([displayed(b).includes(NOTICE), b.session.stream.view.get().pill]).toEqual([false, "1 new \u2191"]);
  });

  // A snapshot hera has replaced with one that could not be read says nothing of what hera took.
  it("aSupersededSnapshotIsNotShownToTheFlow", async () => {
    const b = await following();
    const posted = gate(b.f, "POST", answerOf(POLL), { fail: true });
    const swipe = b.session.swipeAnswer(show(sample(POLL)), "1", false);
    await until(() => b.f.requests.length === 1);
    await b.session.flow.undo();
    posted.open();
    await swipe;
    expect(sending(b)).toEqual([POLL]);
    // hera updates the item in a form this build cannot read, and a sync a minute on reaches its head.
    await b.session.changed(change({ items: [POLL], unread: [POLL] }));
    await b.clock.advance(61_000);
    await b.session.changed(page([], { serverTime: formatWireTime(T0 + 61_000) }));
    expect(sending(b), "the old snapshot, without the answer, is no word of hera's").toEqual([POLL]);
    await b.session.changed(page([sample(POLL, { seq: 1014, rev: 2 })], { serverTime: formatWireTime(T0 + 62_000) }));
    expect(sending(b)).toEqual([]);
  });

  // The same where the two came in one page of a catch-up (the fix wave's
  // ruling R3, the review's S3): the page brought a snapshot of the item that
  // could be read and then an update of it that could not, so the change
  // carries the snapshot and names the item among those whose latest word
  // was not read. That snapshot is no word of hera's either.
  it("aSnapshotWhoseLaterUpdateInItsPageCouldNotBeReadIsNotShownToTheFlow", async () => {
    const b = await following();
    const posted = gate(b.f, "POST", answerOf(POLL), { fail: true });
    const swipe = b.session.swipeAnswer(show(sample(POLL)), "1", false);
    await until(() => b.f.requests.length === 1);
    await b.session.flow.undo();
    posted.open();
    await swipe;
    expect(sending(b)).toEqual([POLL]);
    await b.clock.advance(61_000);
    await b.session.changed(page([sample(POLL, { seq: 1050, rev: 2 })], { unread: [POLL], serverTime: formatWireTime(T0 + 61_000) }));
    expect(b.session.stored(POLL)).toMatchObject({ rev: 2, superseded: true });
    expect(sending(b), "the snapshot the page brought, without the answer, is no word of hera's").toEqual([POLL]);
    await b.session.changed(page([sample(POLL, { seq: 1052, rev: 3 })], { serverTime: formatWireTime(T0 + 62_000) }));
    expect(sending(b)).toEqual([]);
  });

  // The design, 7.6 item 5: the engine checks each item a sync brings, and the
  // session each item it reads from hera itself, which is what the item's
  // screen and a Positron row show.
  it("theDevelopmentCheckCoversEachItemTheSessionReadsItself", async () => {
    const wrong = "0".repeat(64);
    let on = true;
    const b = await following({ checkDigests: () => on });
    // The item read whole: a digest that is not its own is told, and hera's own is not.
    b.f.on("GET", wholeOf(POLL), { status: 200, json: { item: item("c17-poll", { display_digest: wrong }) } });
    expect((await b.session.whole(POLL)).item?.id).toBe(POLL);
    await settle();
    expect(b.mismatches).toEqual([POLL]);
    b.f.on("GET", wholeOf(POLL), { status: 200, json: { item: item("c17-poll") } });
    await b.session.whole(POLL);
    await settle();
    expect(b.mismatches).toEqual([POLL]);
    // The rows' Positron text.
    b.f.on("GET", ITEMS, { status: 200, json: { items: [{ ...fetchedPositron(), display_digest: wrong }] } });
    b.session.rowAppeared(POSITRON);
    b.session.tick(b.clock.now());
    await settle();
    expect([...b.session.rowCopies.get().keys()]).toEqual([POSITRON]);
    expect(b.mismatches).toEqual([POLL, POSITRON]);
    // While the check is off, as against a production gateway, nothing is told.
    on = false;
    b.f.on("GET", wholeOf(POLL), { status: 200, json: { item: item("c17-poll", { display_digest: wrong }) } });
    await b.session.whole(POLL);
    await settle();
    expect(b.mismatches).toEqual([POLL, POSITRON]);
    // The item a link's tag names, which the page did not hold.
    const linked = await bench({ checkDigests: () => true });
    await live(linked);
    linked.f.on("GET", ITEMS, { status: 200, json: { item: item("c17-steward", { context: null, display_digest: wrong }) } });
    expect(await linked.session.resolveTag(STEWARD_TAG)).toEqual({ type: "item", id: STEWARD, tag: STEWARD_TAG });
    await settle();
    expect(linked.mismatches).toEqual([STEWARD]);
    // And a session that was given no check tells nothing.
    const plain = await following();
    plain.f.on("GET", wholeOf(POLL), { status: 200, json: { item: item("c17-poll", { display_digest: wrong }) } });
    expect((await plain.session.whole(POLL)).item?.id).toBe(POLL);
    await settle();
    expect(plain.mismatches).toEqual([]);
  });

  // The rows' fetch checks every item it read, whether or not it keeps it
  // (C5.1; the design, 7.6 item 5): the two rules met in one line when the
  // fix rounds were merged, the check of what the session reads itself and
  // the dropping of what came of an item that was marked while its fetch was
  // out (the closing review's n4). A Positron row is marked as superseded
  // while its read is out, and hera's answer serves it under a digest that
  // is not its own: the mismatch is told, and the copy is kept nowhere. Were
  // only the kept items checked, nothing would be told of this one.
  it("anItemTheRowsFetchReadIsCheckedThoughItIsNotKept", async () => {
    const wrong = "0".repeat(64);
    const b = await following({ checkDigests: () => true });
    const answer = gate(b.f, "GET", ITEMS, { status: 200, json: { items: [{ ...fetchedPositron(), display_digest: wrong }] } });
    b.session.rowAppeared(POSITRON);
    b.session.tick(b.clock.now());
    await until(() => sentTo(b.f, "GET", ITEMS).length === 1);
    // The mark comes while the read is out.
    await b.session.changed(change({ items: [POSITRON], unread: [POSITRON] }));
    expect([b.session.marksOf(POSITRON), b.mismatches]).toEqual([1, []]);
    answer.open();
    await settle();
    expect(b.mismatches, "the item read is checked, though it was marked since").toEqual([POSITRON]);
    // Nothing of it is kept: the row has no copy, and neither has the text cache, which a read of the withheld form passes over.
    expect(b.session.rowCopies.get().has(POSITRON)).toBe(false);
    b.f.on("GET", wholeOf(POSITRON), { status: 200, json: { item: sample(POSITRON) } });
    expect((await b.session.whole(POSITRON)).item).toBeNull();
    // An item of the same answer that was not marked is checked and kept, as before.
    const plain = await following({ checkDigests: () => true });
    plain.f.on("GET", ITEMS, { status: 200, json: { items: [{ ...fetchedPositron(), display_digest: wrong }] } });
    plain.session.rowAppeared(POSITRON);
    plain.session.tick(plain.clock.now());
    await settle();
    expect([plain.mismatches, [...plain.session.rowCopies.get().keys()]]).toEqual([[POSITRON], [POSITRON]]);
  });

  // The time log counts only while the page is visible: the session starts hidden, and tells the log of each showing and hiding.
  it("theTimeLogCountsOnlyWhileThePageIsVisible", async () => {
    const b = await bench();
    await b.session.changed(page(STREAM));
    b.session.timing.opened(sample(POLL));
    await b.clock.advance(5_000);
    b.session.setVisible(true);
    await b.clock.advance(3_000);
    b.session.setVisible(false);
    await b.clock.advance(7_000);
    await b.session.timing.closed(POLL, "left", null, null);
    expect((await logged(b)).map((record) => record.active_ms)).toEqual([3_000]);
  });

  // S5.6: the verdict is read again after a swipe answer, so the full swipe goes off with the answer that tips it.
  it("theFullSwipeIsJudgedAgainAfterEachSwipeAnswer", async () => {
    const b = await following();
    const ids = Array.from({ length: 49 }, (_, n) => "qna:" + (n + 1).toString(16).padStart(12, "0"));
    for (const id of ids) await b.session.timing.swipeAnswered(sample(POLL, { id }), "1", true);
    await b.session.timing.corrected(ids[0]!);
    await b.session.timing.corrected(ids[1]!);
    expect(b.session.fullSwipe.get(), "49 answers are too few to judge").toBe(true);
    b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
    await b.session.swipeAnswer(show(sample(POLL)), "1", true);
    expect(b.session.fullSwipe.get(), "2 of 50 corrected").toBe(false);
    expect(b.session.settings.get()).toMatchObject({ full_swipe: "automatic", full_swipe_trip_corrected: 2, full_swipe_trip_answers: 50 });
    // A swipe that is no full swipe counts in neither number, and the trip stands.
    expect(rowActions(sample(STQ), b.session.local.get(), b.session.fullSwipe.get(), false).leadingFullSwipe).toBe(false);
  });

  // The design, 7.8: all tabs of a browser are one device on one database,
  // and nothing tells a tab of what another tab wrote to the outbox. So the
  // tick reads the outbox again, and a row says that its answer waits, or
  // waits no more, a second after another tab made it so (found by
  // e2e/tabs.spec.ts: a second tab offered a question's answers while the
  // first tab's answer to it waited).
  it("anAnswerAnotherTabKeptMarksItsRowAtTheNextTick", async () => {
    const b = await following();
    b.session.connectionChanged("backoff", CONNECTION);
    // Another tab of the browser, offline as this one is, keeps an answer in the one database: it is the one device, with that device's outbox.
    const others = new Outbox(b.db, DEVICE);
    await waiting(sample(POLL), T0, "screen")(b.db);
    await settle();
    expect(queued(b), "nothing has told this tab").toEqual([]);
    b.session.tick(b.clock.now());
    await settle();
    expect(queued(b)).toEqual([POLL]);
    expect(rowActions(sample(POLL), b.session.local.get(), b.session.fullSwipe.get(), false).leading, "the row offers Open alone, and no second answer")
      .toEqual([{ type: "open" }]);
    // The other tab sends it, and it leaves the database: this tab's row waits no more.
    for (const entry of await others.all()) await others.remove(entry.id);
    b.session.tick(b.clock.now());
    await settle();
    expect(queued(b)).toEqual([]);
    // The reading sends nothing: an answer goes at a flush, under its lock.
    expect(b.f.requests).toEqual([]);
  });

  // The tick reads the outbox as every other reading of this device does
  // (store/outbox.ts): an entry given under another device, which a window on
  // an ended pairing left in the one database, is none of this tab's, and
  // marks no row; and an entry of which another tab has tried a send is
  // still in the store, and still reads as waiting.
  it("theTicksReadingListsATriedEntryAndNoOtherDevices", async () => {
    const b = await following();
    b.session.connectionChanged("backoff", CONNECTION);
    await new Outbox(b.db, "0a1b2c3d4e5f").enqueueAnswer(show(sample(POLL)), { key: "1", condition: null, path: "screen", answerId: newUuid(),
      givenAt: formatWireTime(T0), holdMs: 3000 });
    b.session.tick(b.clock.now());
    await settle();
    expect([queued(b), await recordsOf(b.db, "outbox")]).toEqual([[], [expect.objectContaining({ device_id: "0a1b2c3d4e5f" })]]);
    // This device's own tab keeps one, and tries a send of it that is not yet answered.
    const others = new Outbox(b.db, DEVICE);
    await waiting(sample(POLL), T0, "screen")(b.db);
    const [mine] = await others.all();
    expect(await others.markTried(mine!.id)).toBe(true);
    b.session.tick(b.clock.now());
    await settle();
    expect(queued(b)).toEqual([POLL]);
    expect(b.f.requests).toEqual([]);
  });

  // One reading of the outbox at a time: a tick that comes while one is on its way asks for no second.
  it("aTickWhileTheOutboxIsBeingReadAsksForNoSecondReading", async () => {
    const b = await following();
    let opened = 0;
    const transaction = b.db.transaction.bind(b.db);
    b.db.transaction = (...args: Parameters<IDBDatabase["transaction"]>) => {
      if (args[0] === "outbox") opened += 1;
      return transaction(...args);
    };
    const readsOf = async (ticks: number): Promise<number> => {
      opened = 0;
      for (let n = 0; n < ticks; n += 1) b.session.tick(b.clock.now());
      await settle();
      return opened;
    };
    const one = await readsOf(1);
    expect(one, "a tick reads the outbox").toBeGreaterThan(0);
    expect(await readsOf(3), "three ticks in one turn read it once").toBe(one);
    expect(await readsOf(1), "and the tick after the reading has ended reads it again").toBe(one);
  });

  // The tick's reading is taken at the tick's own time, so 7.5's 600 s are
  // judged at each tick as they are at a flush: an answer that waits while
  // hera cannot be reached reads `queued` and nothing else for 600 s after
  // its tap, and at the first tick 600 s or more after it the answer heads
  // its run for review and its item's bar reads its line, with no flush, no
  // change of the stream and no tap between. Before the tick read the
  // outbox, the review row came only at the next flush or the next write of
  // this tab to its outbox.
  it("aWaitingAnswerHeadsItsRunForReviewAtTheFirstTick600SAfterItsTap", async () => {
    // The answer is this tab's own, kept at T0 by an earlier visit, and hera is not heard: the page is shown its stream, and nothing flushes.
    const b = await bench({ prepare: waiting(sample(POLL), T0, "screen") });
    b.session.setVisible(true);
    b.session.connectionChanged("backoff", CONNECTION);
    await b.session.changed(page(STREAM));
    await settle();
    const heads = (): unknown[] => b.session.stream.view.get().blocking.filter((row) => row.type === "notSent");
    const lines = (): [string, string][] => [...b.session.local.get().reviewLines];
    expect([queued(b), heads(), lines()]).toEqual([[POLL], [], []]);
    // One millisecond inside the 600 s: the answer still goes by itself, and nothing is under review.
    await b.clock.advance(OUTBOX_WINDOW_MS - 1);
    b.session.tick(b.clock.now());
    await settle();
    expect([queued(b), heads(), lines()]).toEqual([[POLL], [], []]);
    // At 600 s to the millisecond it goes only on John's Send: the tick alone puts it under the review.
    await b.clock.advance(1);
    b.session.tick(b.clock.now());
    await settle();
    expect(b.session.stream.view.get().blocking[0]).toEqual({ type: "notSent", run: "blocking", count: 1 });
    expect(lines()).toEqual([[POLL, "Answer 1, given " + hm(T0, "UTC") + " offline"]]);
    expect(queued(b)).toEqual([POLL]);
    // The reading sent nothing, and the answer is kept as it was.
    expect(sentTo(b.f, "POST", answerOf(POLL))).toEqual([]);
    expect(await recordsOf(b.db, "outbox")).toHaveLength(1);
  });
});

describe("one session for a pairing: the coordinator's rulings", () => {
  // S5, SR2: an update of an item that could not be read leaves the old snapshot unanswerable on screen.
  it("anItemUpdatedInAFormThatCannotBeReadNeedsThePaneUntilASnapshotThatCanBeRead", async () => {
    const b = await following();
    const before = b.session.stored(POLL)!;
    expect(rowActions(before, b.session.local.get(), true, false).leading[0]).toMatchObject({ type: "answer", key: "1" });
    // The change names the item, brings no snapshot of it, and says that its latest word could not be read.
    await b.session.changed(change({ items: [POLL], unread: [POLL] }));
    const held = b.session.stored(POLL)!;
    expect(held.superseded).toBe(true);
    expect(presentRow(held, b.session.local.get(), b.clock.now(), "UTC").marks).toEqual([{ kind: "needsPane" }]);
    expect(rowActions(held, b.session.local.get(), true, false).leading).toEqual([{ type: "open" }]);
    expect(answerBar(held, null, "standard", b.session.local.get())).toEqual({ type: "needsPane", reason: "Answer in the pane." });
    expect(await b.session.flow.answer(show(held), "1", null, "screen")).toEqual({ type: "refused", line: "Answer in the pane." });
    expect(b.session.stream.rows.find((row) => row.id === POLL)?.superseded).toBe(true);
    expect(b.f.requests).toEqual([]);
    // The next snapshot that can be read clears it.
    await b.session.changed(frame(sample(POLL, { seq: 1014, rev: 2 })));
    const now = b.session.stored(POLL)!;
    expect(now.superseded).toBe(false);
    expect(answerBar(now, null, "standard", b.session.local.get()).type).toBe("options");
    // An item out of the stream is marked the same way.
    await b.session.changed(change({ items: ["qna:e1e2e3e4e5e6"], unread: ["qna:e1e2e3e4e5e6"] }));
    expect(b.session.stored("qna:e1e2e3e4e5e6")?.superseded).toBe(true);
  });

  // The fix wave's ruling R3 (the review's S3). A page of a catch-up carries
  // every event since the cursor, so a snapshot of an item that could be read
  // and then an update of it that could not come in one change: the engine
  // reports the snapshot, and names the item in `unread`. The session takes
  // the snapshot and then marks it, as it marks one a frame of the stream
  // could not bring: the row offers Open alone, the bar needs the pane and
  // the flow refuses. The other order, an update that could not be read and
  // then a snapshot that could, leaves the item clear.
  it("aSnapshotFollowedInItsPageByAnUpdateThatCannotBeReadNeedsThePane", async () => {
    const b = await following();
    await b.session.changed(page([sample(POLL, { seq: 1050, rev: 2 })], { unread: [POLL] }));
    const held = b.session.stored(POLL)!;
    expect([held.seq, held.rev, held.superseded]).toEqual([1050, 2, true]);
    expect(presentRow(held, b.session.local.get(), b.clock.now(), "UTC").marks).toEqual([{ kind: "needsPane" }]);
    expect(rowActions(held, b.session.local.get(), true, false).leading).toEqual([{ type: "open" }]);
    expect(rowKeyAnswer(held, b.session.local.get(), false, { type: "choose", index: 0 })).toBeNull();
    expect(answerBar(held, null, "standard", b.session.local.get())).toEqual({ type: "needsPane", reason: "Answer in the pane." });
    expect(await b.session.flow.answer(show(held), "1", null, "screen")).toEqual({ type: "refused", line: "Answer in the pane." });
    expect(b.session.stream.rows.find((row) => row.id === POLL)?.superseded).toBe(true);
    expect(b.f.requests).toEqual([]);
    // The other order in one page: the update that could not be read came first, and the snapshot is the item's latest word.
    await b.session.changed(page([sample(POLL, { seq: 1053, rev: 3 })]));
    const now = b.session.stored(POLL)!;
    expect([now.rev, now.superseded, answerBar(now, null, "standard", b.session.local.get()).type]).toEqual([3, false, "options"]);
    // An item out of the stream is marked the same way, and one the session does not hold is passed over.
    const gone = sample(NOTICE, { seq: 1054, rev: 3, state: "read", stream: null });
    await b.session.changed(page([gone], { unread: [NOTICE, "qna:0000000000ff"] }));
    expect([b.session.stored(NOTICE)?.superseded, b.session.stored("qna:0000000000ff")]).toEqual([true, null]);
  });

  // The residual round's C5 (R2's residue). A copy with its text that a row
  // holds, or the text cache, was read before the item's latest word, when
  // that word could not be read: each mark of the item lets go of both, so
  // that the row shows the marked snapshot, which offers Open alone, whatever
  // `rev` the copy had; the text is asked for again; and what a fetch begun
  // before the mark brings back is not kept, for the row or for a read of
  // the item whole.
  it("aCopyReadBeforeAnUpdateThatCannotBeReadIsLetGoByTheRowsAndTheTextCache", async () => {
    const b = await following();
    const shownOnTheRow = (): Item => mergeDisplay(b.session.stored(POSITRON)!, b.session.rowCopies.get().get(POSITRON) ?? null);
    // What the row shows: its `rev`, whether its text is there, and whether it is the marked snapshot, which takes no answer.
    const onTheRow = (): unknown[] => [shownOnTheRow().rev, shownOnTheRow().withheld, shownOnTheRow().superseded];
    expect(b.session.marksOf(POSITRON)).toBe(0);
    await b.session.changed(change({ items: [POSITRON], unread: [POSITRON] }));
    expect([b.session.marksOf(POSITRON), b.session.stored(POSITRON)!.superseded, b.session.stored(POSITRON)!.rev]).toEqual([1, true, 1]);
    // The row's read, made after that mark, brings the later version, with its text: the row shows it.
    b.f.on("GET", ITEMS, { status: 200, json: { items: [{ ...fetchedPositron(), rev: 2 }] } });
    b.session.rowAppeared(POSITRON);
    b.session.tick(b.clock.now());
    await settle();
    expect([b.session.rowCopies.get().get(POSITRON)?.rev, onTheRow()]).toEqual([2, [2, false, false]]);
    // hera now holds a third version, which cannot be read either. The reply to the row's next read stands at a gate.
    const third = gate(b.f, "GET", ITEMS, { status: 200, json: { items: [{ ...fetchedPositron(), rev: 3 }] } });
    await b.session.changed(change({ items: [POSITRON], unread: [POSITRON] }));
    expect([b.session.marksOf(POSITRON), b.session.rowCopies.get().has(POSITRON), onTheRow()]).toEqual([2, false, [1, true, true]]);
    expect(rowActions(shownOnTheRow(), b.session.local.get(), true, false).leading).toEqual([{ type: "open" }]);
    // The text cache let its copy go too: a read whose answer is the withheld form, which the cache passes over, gives what the cache holds.
    b.f.on("GET", wholeOf(POSITRON), { status: 200, json: { item: sample(POSITRON) } });
    expect((await b.session.whole(POSITRON)).item, "the text cache holds no copy of it either").toBeNull();
    // The text is asked for again, at the pace; a mark that comes while that read is out leaves nothing of it kept.
    await b.clock.advance(2_000);
    b.session.tick(b.clock.now());
    await until(() => sentTo(b.f, "GET", ITEMS).length === 2);
    await b.session.changed(change({ items: [POSITRON], unread: [POSITRON] }));
    third.open();
    await settle();
    expect([b.session.rowCopies.get().has(POSITRON), onTheRow()]).toEqual([false, [1, true, true]]);
    // And it is asked for once more: that read, begun after the latest mark, is kept.
    await b.clock.advance(2_000);
    b.session.tick(b.clock.now());
    await settle();
    expect([sentTo(b.f, "GET", ITEMS).length, b.session.rowCopies.get().get(POSITRON)?.rev, onTheRow()]).toEqual([3, 3, [3, false, false]]);
  });

  // The same for a read of the item whole: one begun before a mark gives
  // nothing and keeps nothing, a personal item's and a Positron item's alike;
  // one begun after it gives what hera sent.
  it("aWholeReadBegunBeforeAnUpdateThatCannotBeReadGivesNothing", async () => {
    const b = await following();
    for (const [id, served] of [[POLL, { ...sample(POLL), context: "POLL CONTEXT", rev: 2 }], [POSITRON, { ...fetchedPositron("SHARD CONTEXT"), rev: 2 }]] as const) {
      const held = gate(b.f, "GET", wholeOf(id), { status: 200, json: { item: served } });
      const reading = b.session.whole(id);
      await until(() => sentTo(b.f, "GET", wholeOf(id)).length === 1);
      await b.session.changed(change({ items: [id], unread: [id] }));
      held.open();
      expect(await reading, id).toEqual({ item: null, live: true });
      b.f.on("GET", wholeOf(id), { status: 404, json: refusal("not_found", "Item not found.") });
      expect((await b.session.whole(id)).item, id + ": nothing of the first read was kept").toBeNull();
      b.f.on("GET", wholeOf(id), { status: 200, json: { item: served } });
      expect((await b.session.whole(id)).item, id).toMatchObject({ rev: 2, withheld: false });
    }
  });

  it("aResyncMakesTheStreamExactlyWhatItBroughtAndSyncedWaitsForTheNextHead", async () => {
    const b = await following();
    const read = generation(b);
    expect([b.session.synced.get(), displayed(b).length]).toEqual([true, 11]);
    // After a 410: the open items hera lists, which a catch-up follows.
    await b.session.changed(change({ items: [POLL, STQ], snapshots: [sample(POLL), sample(STQ)], resynced: true }));
    expect(displayed(b)).toEqual([POLL, STQ]);
    expect(b.session.synced.get()).toBe(false);
    expect(b.session.stream.departedSince(read).size).toBe(9);
    // What the stream held besides is kept among the items out of it, and is not to be answered from.
    expect(b.session.stored(MENU)).toMatchObject({ id: MENU, superseded: true });
    await b.session.changed(page([]));
    expect(b.session.synced.get()).toBe(true);
    // A cache emptied under the engine reports nothing: the stream is empty, and no sync has ended on it.
    await b.session.changed(change({ resynced: true }));
    expect([displayed(b), b.session.synced.get()]).toEqual([[], false]);
    expect(b.session.stored(POLL)?.superseded).toBe(true);
  });

  it("anAnswerWhoseDigestResolvesAfterTheCloseWritesNothing", async () => {
    const b = await bench();
    await b.session.changed(page(STREAM));
    // Offline, the answer goes to the outbox, whose entry waits for the digest of the version shown.
    const answering = b.session.flow.answer(show(sample(POLL)), "1", null, "screen");
    const draftsEnded = vi.spyOn(DraftStore.prototype, "end");
    void b.session.close();
    expect(await answering).toEqual({ type: "refused", line: "This device was revoked." });
    // What the marks and the time log are asked after the close is refused
    // by the stores themselves: the mark stands in memory alone. A draft
    // typed after it never reaches its store, since the closed flow keeps
    // none; so the session's ending of the drafts' store is held on the
    // store itself, which the close ended once and which then refuses a write
    // before it asks anything of the database (pre-flight ruling 8).
    await b.session.markOpened(POLL);
    b.session.flow.keepTyping("Rename only", sample(POLL), "reply");
    b.session.timing.opened(sample(POLL));
    await b.session.timing.closed(POLL, "left", null, null).catch(() => undefined);
    await expect(b.session.timing.swipeAnswered(sample(POLL), "1", true)).rejects.toThrow("ended");
    expect(draftsEnded).toHaveBeenCalledTimes(1);
    const sessionsDrafts = draftsEnded.mock.contexts[0] as DraftStore;
    await expect(sessionsDrafts.set(POLL, "Rename only", { positron: false })).rejects.toThrow("ended");
    await expect(sessionsDrafts.remove(POLL)).rejects.toThrow("ended");
    draftsEnded.mockRestore();
    await settle();
    for (const name of ["outbox", "marks", "drafts", "timing"]) expect(await recordsOf(b.db, name), name).toEqual([]);
    expect(b.f.requests).toEqual([]);
  });
});

describe("InboxAppTests.swift", () => {
  it("foregroundSyncsAndLinksFindTheirItems", async () => {
    const b = await following();
    expect(b.session.stream.view.get().title).toBe("Inbox 11 \u00B7 2 on clio");
    expect(await b.session.resolveTag(POLL_TAG)).toEqual({ type: "item", id: POLL, tag: POLL_TAG });
    b.f.on("GET", ITEMS, { status: 404, json: refusal("unknown_tag", "No item for that link.") });
    expect(await b.session.resolveTag("ffffffffffffffff")).toEqual({ type: "noItem" });
  });

  it("backgroundForgetsPositronAndReportsAbsence", async () => {
    const b = await following();
    b.f.on("GET", wholeOf(POSITRON), { status: 200, json: { item: fetchedPositron("Shard 12 failed twice.") } });
    expect((await b.session.whole(POSITRON)).item?.withheld).toBe(false);
    const purges = b.session.purges.get();
    b.session.setVisible(false);
    await settle();
    expect(b.session.purges.get()).toBe(purges + 1);
    const last = b.f.requests[b.f.requests.length - 1]!;
    expect([last.method, last.path, bodyOf(last)]).toEqual(["POST", PRESENCE, { foreground: false, touched_at: null }]);
    expect((await b.session.whole(POSITRON)).item, "the cache holds no copy").toBeNull();
  });

  it("wholeItemsKeepPositronTextOutOfTheStore", async () => {
    const b = await following();
    await b.cache.applyPage({ items: STREAM, next: 1012, counts: COUNTS, health: null, roster: [], syncedAt: T0 }, await b.cache.stand());
    b.f.on("GET", wholeOf(POLL), { status: 200, json: { item: item("c17-poll") } });
    b.f.on("GET", wholeOf(POSITRON), { status: 200, json: { item: fetchedPositron("Shard 12 failed twice.") } });
    // A personal item's context comes with the read. The cache keeps none (7.3), where the Swift's store saves it.
    expect((await b.session.whole(POLL)).item?.context).toBe(item("c17-poll").context);
    expect((await b.cache.item(POLL))?.context).toBeNull();
    expect((await b.session.whole(POSITRON)).item?.withheld).toBe(false);
    expect((await b.cache.item(POSITRON))?.withheld).toBe(true);
    expect(b.session.stored(POSITRON)?.withheld).toBe(true);
  });

  it("undoingAFullSwipeCountsAsACorrection", async () => {
    const b = await following();
    b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
    b.f.on("DELETE", holdOf(H), cancelled(H, "answer", POLL));
    expect(await b.session.swipeAnswer(show(sample(POLL)), "1", true)).toEqual({ type: "held", holdId: H });
    expect(await b.session.flow.undo()).toEqual({ type: "undone" });
    await settle();
    expect((await logged(b))[0]?.corrected).toBe(true);
  });

  it("queuedAnswersGoWhenASyncSucceeds", async () => {
    const b = await following();
    b.session.connectionChanged("backoff", CONNECTION);
    expect(await b.session.swipeAnswer(show(sample(POLL)), "1", false)).toEqual({ type: "queued" });
    expect(await recordsOf(b.db, "outbox")).toHaveLength(1);
    expect(b.f.requests).toEqual([]);
    b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
    b.session.connectionChanged("live", CONNECTION);
    await settle();
    expect(bodiesTo(b.f, answerOf(POLL)).map((body) => body.outbox)).toEqual([true]);
    expect(await recordsOf(b.db, "outbox")).toEqual([]);
  });
});

describe("InboxAppContractTests.swift", () => {
  // The hold's doubling is the setting `double_hold` (E17), where the native app asks whether VoiceOver runs.
  it("settingsAreKeptAndVoiceOverDoublesTheHold", async () => {
    const b = await following();
    expect(b.session.settings.get()).toEqual(DEFAULT_SETTINGS);
    const chosen = { ...DEFAULT_SETTINGS, quick_replies: [], hold_seconds: 2, full_swipe: "off" as const, double_hold: true };
    await b.session.saveSettings(chosen);
    b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
    await b.session.swipeAnswer(show(sample(POLL)), "1", false);
    expect(bodiesTo(b.f, answerOf(POLL)).map((body) => body.hold_ms)).toEqual([4000]);
    const reopened = await bench({ db: b.db });
    expect(reopened.session.settings.get()).toEqual(chosen);
  });

  it("aChangeTheLiveLoopReportsSendsTheOutboxsDueAnswers", async () => {
    const b = await following();
    const answers: Scripted[] = [{ fail: true }, accepted(H, "answer", POLL)];
    b.f.on("POST", answerOf(POLL), () => answers.shift() ?? { fail: true });
    expect(await b.session.swipeAnswer(show(sample(POLL)), "1", false)).toEqual({ type: "queued" });
    expect(await recordsOf(b.db, "outbox")).toHaveLength(1);
    // A frame the stream brings, of a type this build passes over.
    await b.session.changed(change());
    await settle();
    expect(await recordsOf(b.db, "outbox")).toEqual([]);
    const sent = bodiesTo(b.f, answerOf(POLL));
    expect(sent.map((body) => body.outbox)).toEqual([false, true]);
    expect(sent[1]!.answer_id).toBe(sent[0]!.answer_id);
  });

  it("aChangeAppliedWhileNotInFrontFlushesNothing", async () => {
    const b = await bench({ prepare: waiting(sample(POLL), T0 - 60_000) });
    b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
    await b.session.changed(page(STREAM));
    await b.session.changed(frame(sample(POLL, { seq: 1013 })));
    await settle();
    expect([sentTo(b.f, "POST", answerOf(POLL)).length, (await recordsOf(b.db, "outbox")).length]).toEqual([0, 1]);
    await live(b);
    expect(sentTo(b.f, "POST", answerOf(POLL))).toHaveLength(1);
    // A page just hidden, which the engine has not yet left `live` for: a change it had on its way flushes nothing either.
    await waiting(sample(MENU), T0, "screen")(b.db);
    b.f.on("POST", answerOf(MENU), accepted(H2, "answer", MENU));
    b.session.setVisible(false);
    await b.session.changed(frame(sample(POLL, { seq: 1014 })));
    await settle();
    expect(sentTo(b.f, "POST", answerOf(MENU))).toEqual([]);
    b.session.setVisible(true);
    await b.session.changed(frame(sample(POLL, { seq: 1015 })));
    await settle();
    expect(sentTo(b.f, "POST", answerOf(MENU))).toHaveLength(1);
  });

  it("aForegroundSendsTheOutboxsDueAnswersBeforeItEnds", async () => {
    const b = await bench({ prepare: waiting(sample(POLL), T0 - 60_000) });
    expect(queued(b)).toEqual([POLL]);
    b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
    await live(b);
    expect([await recordsOf(b.db, "outbox"), queued(b)]).toEqual([[], []]);
    expect(bodiesTo(b.f, answerOf(POLL)).map((body) => body.outbox)).toEqual([true]);
  });

  it("anOldOutboxAnswerHeadsItsRunAndWaitsForReview", async () => {
    const b = await following({ prepare: waiting(sample(POLL), T0 - 700_000) });
    expect(b.session.stream.view.get().blocking[0]).toEqual({ type: "notSent", run: "blocking", count: 1 });
    expect(queued(b)).toEqual([POLL]);
    expect(sentTo(b.f, "POST", answerOf(POLL))).toEqual([]);
    // Its item's bar reads its line under the review.
    expect([...b.session.local.get().reviewLines]).toEqual([[POLL, "Answer 1, given " + hm(T0 - 700_000, "UTC") + " offline"]]);
  });

  // The Swift's flow passes over an answer refused for its host until the
  // health reports the host back or the app comes to the front. This flow
  // passes over it for the flush that met the refusal, and the next flush
  // tries it again (item/answerFlow.ts), so each change while hera is heard
  // asks once more, where the Swift's sync asks nothing: the answer waits
  // either way, and goes once hera takes it.
  it("anAnswerRefusedForItsHostWaitsForTheNextForeground", async () => {
    const unreachable: Scripted = { status: 503, json: { error: { code: "host_unreachable", reason: "clio unreachable: answer when it is back.", args: { host: "clio" },
      retry_after_s: null } } };
    const b = await bench({ prepare: waiting(sample(MENU), T0, "screen") });
    b.f.on("POST", answerOf(MENU), unreachable);
    await live(b);
    expect([sentTo(b.f, "POST", answerOf(MENU)).length, queued(b)]).toEqual([1, [MENU]]);
    await b.session.changed(page(STREAM));
    await settle();
    expect([sentTo(b.f, "POST", answerOf(MENU)).length, queued(b)], "the next flush tries it again").toEqual([2, [MENU]]);
    b.session.setVisible(false);
    b.session.connectionChanged("hidden", CONNECTION);
    b.f.on("POST", answerOf(MENU), accepted(H, "answer", MENU));
    await live(b);
    expect([sentTo(b.f, "POST", answerOf(MENU)).length, queued(b)]).toEqual([3, []]);
  });

  it("anUndoneAnswerWhoseCallWasLostEndsWhenASyncAMinuteOnShowsHeraNeverHadIt", async () => {
    const b = await following();
    const posted = gate(b.f, "POST", answerOf(POLL), { fail: true });
    const swipe = b.session.swipeAnswer(show(sample(POLL)), "1", false);
    await until(() => b.f.requests.length === 1);
    expect(await b.session.flow.undo()).toEqual({ type: "waiting" });
    posted.open();
    await swipe;
    expect([sending(b), displayed(b).includes(POLL)]).toEqual([[POLL], false]);
    await b.clock.advance(30_000);
    await b.session.changed(page([sample(POLL)], { serverTime: formatWireTime(T0 + 30_000) }));
    expect([sending(b), displayed(b).includes(POLL)], "a sync 30 s on keeps it").toEqual([[POLL], false]);
    await b.clock.advance(30_000);
    await b.session.changed(page([sample(POLL)], { serverTime: formatWireTime(T0 + 60_000) }));
    expect([sending(b), displayed(b).includes(POLL)]).toEqual([[], true]);
  });

  it("anUndoneAnswerWhoseCallWasLostWaitsForTheLastPageOfACatchUp", async () => {
    const minuteOn = "2026-11-07T22:21:06.000Z";
    const b = await bench();
    await live(b);
    await b.session.changed(page([sample(POLL)]));
    const posted = gate(b.f, "POST", answerOf(POLL), { fail: true });
    const swipe = b.session.swipeAnswer(show(sample(POLL)), "1", false);
    await until(() => b.f.requests.length === 1);
    expect(await b.session.flow.undo()).toEqual({ type: "waiting" });
    posted.open();
    await swipe;
    expect(sending(b), "the Undo waits for a sync").toEqual([POLL]);
    const answerId = String(bodiesTo(b.f, answerOf(POLL))[0]!.answer_id);

    const held = sample(POLL, { seq: 1003, rev: 2, state: "held", stream: null, answer: answerOfDevice(answerId,
      { state: "held", code: null, text: "Answered 1 \u00B7 ares-pipeline \u00B7 Undo", at: null }, { hold_id: H, due_at: "2026-11-07T22:21:10.000Z" }) });
    b.f.on("DELETE", holdOf(H), cancelled(H, "answer", POLL));
    // The first page of the catch-up, served a minute on and short of hera's head: the item it leaves cannot yet show the answer.
    await b.session.changed(change({ counts: { ...COUNTS, badge: 5 }, roster: [] }));
    await settle();
    expect([sending(b), deletes(b.f)], "a page short of head keeps the write, however late hera served it").toEqual([[POLL], []]);
    // The page that reaches head shows the answer held, and the DELETE goes.
    await b.session.changed(page([held], { serverTime: minuteOn }));
    await settle();
    expect([sending(b), deletes(b.f)]).toEqual([[], [holdOf(H)]]);
  });

  it("anUndoGivenBeforeTheReplyToAnAcceptedAnswerWasLostDeletesItsHoldByTheItem", async () => {
    const b = await following();
    const posted = gate(b.f, "POST", answerOf(POLL), { fail: true });
    const swipe = b.session.swipeAnswer(show(sample(POLL)), "1", false);
    await until(() => b.f.requests.length === 1);
    await b.session.flow.undo();
    posted.open();
    await swipe;
    expect([sending(b), deletes(b.f)], "the Undo waits for a sync").toEqual([[POLL], []]);
    // hera took the answer: the sync after the loss brings the hold's event and the item that holds the answer together.
    const answerId = String(bodiesTo(b.f, answerOf(POLL))[0]!.answer_id);
    const held = sample(POLL, { seq: 1014, rev: 2, state: "held", stream: null, answer: answerOfDevice(answerId, { state: "held", code: null, text: null, at: null },
      { hold_id: H, due_at: "2026-11-07T22:20:08.000Z" }) });
    b.f.on("DELETE", holdOf(H), cancelled(H, "answer", POLL));
    await b.session.changed(page([held], { holds: [hold(H, "answer", POLL, "held")] }));
    await settle();
    expect([sending(b), deletes(b.f)]).toEqual([[], [holdOf(H)]]);
    // The Undo gave the item back.
    await b.session.changed(page([sample(POLL, { seq: 1016, rev: 3 })], { holds: [hold(H, "answer", POLL, "cancelled")] }));
    expect([b.session.stored(POLL)?.state, displayed(b).includes(POLL)]).toEqual(["open", true]);
  });

  it("anUndoGivenBeforeTheReplyToAnAcceptedAnswerWasLostDeletesTheHoldItsEventNamed", async () => {
    const b = await following();
    const posted = gate(b.f, "POST", answerOf(POLL), { fail: true });
    const swipe = b.session.swipeAnswer(show(sample(POLL)), "1", false);
    await until(() => b.f.requests.length === 1);
    // The stream pushes the hold's event first, as hera announces a hold before the item it holds, while the call is out.
    await b.session.changed(change({ holds: [hold(H, "answer", POLL, "held")] }));
    const answerId = String(bodiesTo(b.f, answerOf(POLL))[0]!.answer_id);
    await b.session.changed(frame(sample(POLL, { seq: 1014, rev: 2, state: "held", stream: null, answer: answerOfDevice(answerId,
      { state: "held", code: null, text: null, at: null }, { hold_id: H, due_at: "2026-11-07T22:20:08.000Z" }) })));
    expect(b.session.stored(POLL)?.state).toBe("held");
    b.f.on("DELETE", holdOf(H), cancelled(H, "answer", POLL));
    await b.session.flow.undo();
    posted.open();
    await swipe;
    await settle();
    expect([sending(b), deletes(b.f)]).toEqual([[], [holdOf(H)]]);
  });

  it("anUndoneBatchReadBringsItsNoticeBackToTheStream", async () => {
    const b = await following();
    b.f.on("POST", BATCH, accepted(H, "read-batch", NOTICE));
    b.f.on("DELETE", holdOf(H), cancelled(H, "read-batch", NOTICE));
    expect(await b.session.flow.write({ type: "readBatch", ids: [NOTICE] }, null)).toEqual({ type: "held", holdId: H });
    // hera takes the notice `held`, out of the stream, while its hold lasts.
    await b.session.changed(frame(sample(NOTICE, { seq: 1013, rev: 2, state: "held", stream: null })));
    expect(displayed(b).includes(NOTICE)).toBe(false);
    b.session.stream.setHolding(true);
    expect(await b.session.flow.undo()).toEqual({ type: "undone" });
    await b.session.changed(change({ items: [NOTICE], snapshots: [sample(NOTICE, { seq: 1015, rev: 3 })], holds: [hold(H, "read-batch", NOTICE, "cancelled", { targets: [NOTICE] })] }));
    // Shown again at once, though the list holds its arrivals: the device's own mark lifted is no arrival.
    expect([b.session.stored(NOTICE)?.state, displayed(b).includes(NOTICE), b.session.stream.view.get().pill]).toEqual(["open", true, null]);
  });

  it("onlyASwipeTheFlowTakesIsLogged", async () => {
    const b = await following();
    expect((await b.session.swipeAnswer(show(sample(PERMISSION)), "1", true)).type).toBe("refused");
    expect([await logged(b), b.session.flow.strip.get()?.text]).toEqual([[], "Risky: answer it on the item screen."]);
    b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
    await b.session.swipeAnswer(show(sample(POLL)), "1", true);
    expect(await logged(b)).toMatchObject([{ item_id: POLL, key: "1", path: "swipe", full_swipe: true, corrected: false }]);
    expect(b.f.requests.map((request) => request.path)).toEqual([answerOf(POLL)]);
  });

  it("anUndoWhileTheSwipeIsOnItsWayCountsOnceTheAnswerIsLogged", async () => {
    const b = await following();
    const posted = gate(b.f, "POST", answerOf(POLL), accepted(H, "answer", POLL));
    b.f.on("DELETE", holdOf(H), cancelled(H, "answer", POLL));
    const swipe = b.session.swipeAnswer(show(sample(POLL)), "1", true);
    await until(() => b.f.requests.length === 1);
    expect(b.session.flow.strip.get()?.undoable).toBe(true);
    expect(await b.session.flow.undo()).toEqual({ type: "waiting" });
    expect(await logged(b)).toEqual([]);
    posted.open();
    await swipe;
    await settle();
    expect(await logged(b)).toMatchObject([{ full_swipe: true, corrected: true }]);
    expect(deletes(b.f)).toEqual([holdOf(H)]);
  });

  // A second swipe refused while the first is still out leaves the first's Undo counted: swipes are known by their answers, not by their items.
  it("aSecondSwipeRefusedWhileTheFirstIsOutKeepsTheFirstsCorrection", async () => {
    const b = await following();
    const posted = gate(b.f, "POST", answerOf(POLL), accepted(H, "answer", POLL));
    b.f.on("DELETE", holdOf(H), cancelled(H, "answer", POLL));
    const swipe = b.session.swipeAnswer(show(sample(POLL)), "1", true);
    await until(() => b.f.requests.length === 1);
    await b.session.flow.undo();
    expect((await b.session.swipeAnswer(show(sample(POLL)), "2", true)).type).toBe("refused");
    expect(await logged(b), "the refused second swipe writes no record").toEqual([]);
    posted.open();
    await swipe;
    await settle();
    expect(await logged(b)).toMatchObject([{ key: "1", full_swipe: true, corrected: true }]);
  });

  // The verdict is read again after each swipe answer and each correction,
  // where the Swift judges at each update of its stream: so the last of the
  // 60 answers is a swipe through the session, and the second correction an
  // Undo of it.
  it("aFullSwipeTripLastsUntilTheSettingChanges", async () => {
    const clock = new TestClock(T0);
    const b = await following({ clock });
    expect([b.session.fullSwipe.get(), b.session.settings.get().full_swipe_tripped_at]).toEqual([true, null]);
    const ids = Array.from({ length: 59 }, (_, n) => "qna:" + (n + 1).toString(16).padStart(12, "0"));
    for (const id of ids) await b.session.timing.swipeAnswered(sample(POLL, { id }), "1", true);
    expect(await b.session.timing.corrected(ids[0]!)).toBe(true);
    b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
    b.f.on("DELETE", holdOf(H), cancelled(H, "answer", POLL));
    await b.session.swipeAnswer(show(sample(POLL)), "1", true);
    expect(b.session.fullSwipe.get(), "1 of 60 corrected").toBe(true);
    await b.session.flow.undo();
    await settle();
    expect([b.session.fullSwipe.get(), b.session.settings.get().full_swipe_tripped_at], "2 of 60 corrected").toEqual([false, "2026-11-07T22:20:05.000Z"]);
    const tripped = { ...DEFAULT_SETTINGS, quick_replies: [], full_swipe_tripped_at: "2026-11-07T22:20:05.000Z", full_swipe_trip_corrected: 2, full_swipe_trip_answers: 60 };
    expect(await b.settings.read()).toEqual(tripped);

    await clock.advance(31 * 86_400_000);
    const reopened = await bench({ db: b.db, clock });
    expect(await logged(reopened), "the records have aged out").toEqual([]);
    expect([reopened.session.fullSwipe.get(), reopened.session.settings.get()]).toEqual([false, tripped]);
    await reopened.session.saveSettings({ ...reopened.session.settings.get(), full_swipe: "on" });
    expect([reopened.session.fullSwipe.get(), reopened.session.settings.get().full_swipe_tripped_at]).toEqual([true, null]);
    await reopened.session.saveSettings({ ...reopened.session.settings.get(), full_swipe: "automatic" });
    expect([reopened.session.fullSwipe.get(), reopened.session.settings.get().full_swipe_tripped_at]).toEqual([true, null]);
    expect(await reopened.settings.read()).toEqual({ ...DEFAULT_SETTINGS, quick_replies: [] });
    await reopened.session.saveSettings({ ...reopened.session.settings.get(), full_swipe: "off" });
    expect([reopened.session.fullSwipe.get(), reopened.session.settings.get().full_swipe_tripped_at]).toEqual([false, null]);
  });

  it("johnsOwnAnswerLeavesTheStreamAsHis", async () => {
    const b = await following();
    const read = generation(b);
    expect(displayed(b).includes(POLL)).toBe(true);
    b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
    await b.session.swipeAnswer(show(sample(POLL)), "1", false);
    expect(displayed(b).includes(POLL)).toBe(false);
    await b.session.changed(page([sample(POLL, { seq: 1013, rev: 2, state: "held", stream: null })]));
    expect([b.session.stored(POLL)?.state, b.session.stream.departedSince(read).has(POLL)]).toEqual(["held", false]);
  });

  it("aRowResolvedElsewhereStaysDepartedThroughTheChangeThatSettlesJohnsAnswer", async () => {
    const b = await following();
    const read = generation(b);
    expect(displayed(b).includes(STQ)).toBe(true);
    b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
    await b.session.swipeAnswer(show(sample(POLL)), "1", false);
    const answerId = String(bodiesTo(b.f, answerOf(POLL))[0]!.answer_id);
    // One sync brings John's answer recorded and the steward's question read on another device.
    await b.clock.advance(4_000);
    await b.session.changed(page([
      sample(POLL, { seq: 1013, rev: 2, state: "answered", stream: null, answer: answerOfDevice(answerId, { state: "recorded", code: null, text: RECORDED, at: null }) }),
      sample(STQ, { seq: 1014, rev: 2, state: "read", stream: null, reason: { code: "read", text: "Read on iPad", at: "2026-11-07T22:20:08.000Z" } }),
    ], { holds: [hold(H, "answer", POLL, "applied")], serverTime: formatWireTime(T0 + 4_000) }));
    expect(sending(b)).toEqual([]);
    expect([...b.session.stream.departedSince(read)]).toEqual([STQ]);
  });

  // A live answer whose call was lost waits in the outbox, its item no
  // longer `sending`. hera took it all the same, and its frames come after:
  // the hold's, which names no answer id and is no answer's by itself, and
  // the item's, which names the hold under the answer's id. The session
  // shows the flow the item of every answer in the outbox, so the answer
  // learns its hold, and John's Undo under the Queued strip sends its DELETE
  // at once, with no further change. The page is hidden, so that no flush
  // sends the entry again meanwhile.
  it("theFlowIsShownTheItemOfALostAnswerThatWaitsInTheOutbox", async () => {
    const b = await following();
    b.f.on("POST", answerOf(POLL), { fail: true });
    b.f.on("DELETE", holdOf(H), cancelled(H, "answer", POLL));
    expect(await b.session.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    const answerId = String(bodiesTo(b.f, answerOf(POLL))[0]?.answer_id);
    expect([sending(b), queued(b)]).toEqual([[], [POLL]]);
    b.session.setVisible(false);
    await b.session.changed(change({ holds: [hold(H, "answer", POLL, "held")] }));
    await b.session.changed(frame(sample(POLL, { seq: 1013, rev: 2, state: "held", stream: null,
      answer: answerOfDevice(answerId, { state: "held", code: null, text: null, at: null }, { path: "screen", hold_id: H, due_at: "2026-11-07T22:20:08.000Z" }) })));
    expect(sentTo(b.f, "POST", answerOf(POLL))).toHaveLength(1);
    expect(await b.session.flow.undo()).toEqual({ type: "waiting" });
    await until(() => deletes(b.f).length === 1);
    expect(deletes(b.f)).toEqual([holdOf(H)]);
  });

  // An answer queued while hera could not be reached keeps its asker's
  // title in the outbox. When a change then shows the item as a Positron
  // item, the session shows the flow that snapshot, the item being one whose
  // answer waits, and the title leaves the store: the entry is titled by its
  // item's id (C1.6; the design, 7.3).
  it("aQueuedAnswersTitleLeavesTheStoreWhenItsItemTurnsPositron", async () => {
    const b = await following();
    b.session.connectionChanged("backoff", CONNECTION);
    expect(await b.session.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    expect(await recordsOf(b.db, "outbox")).toMatchObject([{ target: POLL, title: "ares-pipeline" }]);
    await b.session.changed(frame(withheldForm(sample(POLL, { seq: 1013, rev: 2, positron: true }))));
    await b.session.flow.refreshQueued();
    expect(await recordsOf(b.db, "outbox")).toMatchObject([{ target: POLL, key: "1", title: POLL }]);
    expect(JSON.stringify(await recordsOf(b.db, "outbox"))).not.toContain("ares-pipeline");
  });

  it("aRowResolvedElsewhereReachesTheScreenThoughTheFlushUpdatesTheStreamFirst", async () => {
    const b = await following();
    const read = generation(b);
    expect([...b.session.stream.departedSince(read)]).toEqual([]);
    b.f.on("POST", answerOf(POLL), { fail: true });
    expect(await b.session.swipeAnswer(show(sample(POLL)), "1", false)).toEqual({ type: "queued" });
    expect([(await recordsOf(b.db, "outbox")).length, queued(b)]).toEqual([1, [POLL]]);
    // The change that brings the row resolved elsewhere starts the flush, which marks the answer as sending before the screen reads.
    const taken = gate(b.f, "POST", answerOf(POLL), accepted(H, "answer", POLL));
    await b.session.changed(frame(sample(STQ, { seq: 1013, rev: 2, state: "read", stream: null, reason: { code: "read", text: "Read on iPad", at: "2026-11-07T22:20:08.000Z" } })));
    await until(() => sending(b).includes(POLL));
    expect(displayed(b).includes(STQ)).toBe(false);
    expect([...b.session.stream.departedSince(read)]).toEqual([STQ]);
    expect([...b.session.stream.departedSince(generation(b))]).toEqual([]);
    taken.open();
    await settle();
    expect([await recordsOf(b.db, "outbox"), sending(b)]).toEqual([[], [POLL]]);
  });

  // The route and its count of requests are the screen's (ui/App.tsx): here,
  // that each link is resolved for itself, and nothing of an earlier answer
  // is remembered for a tag hera did not know.
  it("eachLinkIsARequestOfItsOwn", async () => {
    const b = await following();
    expect(await b.session.resolveTag(POLL_TAG)).toEqual({ type: "item", id: POLL, tag: POLL_TAG });
    expect(await b.session.resolveTag(POLL_TAG)).toEqual({ type: "item", id: POLL, tag: POLL_TAG });
    b.f.on("GET", ITEMS, { status: 404, json: refusal("unknown_tag", "No item for that link.") });
    expect(await b.session.resolveTag("ffffffffffffffff")).toEqual({ type: "noItem" });
    expect(await b.session.resolveTag("ffffffffffffffff")).toEqual({ type: "noItem" });
    expect(sentTo(b.f, "GET", ITEMS).map((request) => request.query)).toEqual(["tag=ffffffffffffffff", "tag=ffffffffffffffff"]);
  });

  it("touchesReportPresenceAtMostEveryTenSecondsWhileInFront", async () => {
    const b = await bench();
    b.session.inputNoted();
    await b.clock.advance(30_000);
    b.session.setVisible(true);
    await settle();
    b.session.inputNoted();
    b.session.inputNoted();
    await b.clock.advance(10_000);
    b.session.inputNoted();
    // The reports go in one chain, so they reach hera in the order they were made, the leaving last.
    b.session.setVisible(false);
    await settle();
    expect(bodiesTo(b.f, PRESENCE)).toEqual([
      { foreground: true, touched_at: "2026-11-07T22:20:35.000Z" },
      { foreground: true, touched_at: "2026-11-07T22:20:45.000Z" },
      { foreground: false, touched_at: null },
    ]);
  });

  it("eachTickEndsTheStripAndTheFilterOnTime", async () => {
    const b = await following();
    b.session.stream.setFilter({ kinds: [], host: "andoria-08", group: null, steward: null, topic: null, riskyOnly: false });
    b.f.on("POST", readOf(POLL), accepted(H, "read", POLL));
    await b.session.flow.write({ type: "read" }, show(sample(POLL)));
    expect(b.session.flow.strip.get()?.text).toBe(POLL_READ);
    await b.clock.advance(3_000);
    b.session.tick(b.clock.now());
    expect([b.session.flow.strip.get(), b.session.stream.view.get().filter === null]).toEqual([null, false]);
    await b.clock.advance(597_000);
    b.session.tick(b.clock.now());
    expect(b.session.stream.view.get().filter).toBeNull();
    // A key or a pointer restarts the filter's idle clock.
    b.session.stream.setFilter({ kinds: [], host: "andoria-08", group: null, steward: null, topic: null, riskyOnly: false });
    await b.clock.advance(599_000);
    b.session.inputNoted();
    await b.clock.advance(1_000);
    b.session.tick(b.clock.now());
    expect(b.session.stream.view.get().filter).not.toBeNull();
    await b.clock.advance(599_000);
    b.session.tick(b.clock.now());
    expect(b.session.stream.view.get().filter).toBeNull();
  });

  // The Swift's strip goes when it names a Positron item. Here its text is
  // replaced, `Positron item` in the title's place, and it keeps its Undo
  // (the plan, Task 22: the purge).
  it("aPositronTitleLeavesTheStripWhenTheAppLeavesTheFront", async () => {
    const b = await following();
    b.f.on("POST", readOf(POSITRON), accepted(H, "read", POSITRON));
    b.f.on("POST", readOf(POLL), accepted(H2, "read", POLL));
    await b.session.flow.write({ type: "read" }, show(fetchedPositron()));
    expect(b.session.flow.strip.get()?.text).toBe("Marked read \u00B7 pos-train \u00B7 Undo");
    b.session.setVisible(false);
    expect(b.session.flow.strip.get()).toMatchObject({ text: "Marked read \u00B7 Positron item \u00B7 Undo", undoable: true, holdId: H });

    b.session.setVisible(true);
    await b.session.flow.write({ type: "read" }, show(sample(POLL)));
    b.session.setVisible(false);
    expect(b.session.flow.strip.get()?.text).toBe(POLL_READ);
  });

  it("aPositronItemReadAcrossAPurgeIsNotKept", async () => {
    const b = await following();
    const held = gate(b.f, "GET", wholeOf(POSITRON), { status: 200, json: { item: fetchedPositron("Shard 12 failed twice.") } });
    const reading = b.session.whole(POSITRON);
    await until(() => b.f.requests.length === 1);
    b.session.setVisible(false);
    b.session.setVisible(true);
    held.open();
    // The read began before the purge: its copy is not kept, though the page is in front again.
    expect((await reading).item).toBeNull();
    b.session.setVisible(false);
    expect((await b.session.whole(POSITRON)).item, "the cache holds no copy").toBeNull();
    // A read begun since is kept.
    b.session.setVisible(true);
    expect((await b.session.whole(POSITRON)).item?.withheld).toBe(false);
  });

  // A revocation ends the session: the copies the cache held go, and a whole
  // item read when hera revoked the device, whose reply comes back after, is
  // not kept.
  it("aRevocationLeavesThePositronCacheEmpty", async () => {
    const b = await following();
    b.f.on("GET", wholeOf(POSITRON), { status: 200, json: { item: fetchedPositron("Shard 12 failed twice.") } });
    expect((await b.session.whole(POSITRON)).item?.withheld).toBe(false);
    const held = gate(b.f, "GET", wholeOf(POSITRON), { status: 200, json: { item: fetchedPositron("Shard 12 failed twice.") } });
    const reading = b.session.whole(POSITRON);
    await until(() => b.f.requests.length === 2);
    const purges = b.session.purges.get();
    expect(b.locks.held("front").shared).toBe(1);
    void b.session.close();
    expect(b.session.purges.get()).toBe(purges + 1);
    await settle();
    // The voice has stopped: the tab holds no part of the device's presence, and says nothing of its leaving.
    expect([b.locks.held("front"), sentTo(b.f, "POST", PRESENCE)]).toEqual([{ exclusive: 0, shared: 0 }, []]);
    held.open();
    expect(await reading).toEqual({ item: null, live: false });
    expect(await b.session.whole(POSITRON)).toEqual({ item: null, live: false });
    expect(b.f.requests).toHaveLength(2);
  });

  // The Swift's strip goes at the purge; here its text is replaced (the test above).
  it("aPositronTitleLeavesTheFlowsLinesWhenTheAppLeavesTheFront", async () => {
    const b = await following();
    const held = gate(b.f, "POST", readOf(POSITRON), accepted(H, "read", POSITRON));
    const fetched = fetchedPositron();
    const marking = b.session.flow.write({ type: "read" }, show(fetched));
    await until(() => b.f.requests.length === 1);
    expect(await b.session.flow.answer(show(fetched), "1", null, "screen")).toEqual({ type: "refused", line: "Marked read \u00B7 pos-train \u00B7 Undo" });
    b.session.setVisible(false);
    expect(b.session.flow.strip.get()?.text).toBe("Marked read \u00B7 Positron item \u00B7 Undo");
    expect(await b.session.flow.answer(show(fetched), "1", null, "screen")).toEqual({ type: "refused", line: "Marked read \u00B7 Positron item \u00B7 Undo" });
    held.open();
    await marking;
  });

  it("aPositronItemReadWholeOutOfFrontIsNotKept", async () => {
    const b = await bench();
    await b.session.changed(page(STREAM));
    b.f.on("GET", wholeOf(POSITRON), { status: 200, json: { item: fetchedPositron("Shard 12 failed twice.") } });
    // The page shows the stored snapshot, withheld, where the Swift's `whole` gives it back.
    expect((await b.session.whole(POSITRON)).item).toBeNull();
    expect(b.session.stored(POSITRON)?.withheld).toBe(true);
    await live(b);
    expect((await b.session.whole(POSITRON)).item?.withheld).toBe(false);
  });

  it("localIsTheMarksTheStreamGot", async () => {
    const b = await following();
    expect([sending(b), queued(b)]).toEqual([[], []]);
    const posted = gate(b.f, "POST", answerOf(POLL), accepted(H, "answer", POLL));
    const swipe = b.session.swipeAnswer(show(sample(POLL)), "1", false);
    await until(() => b.f.requests.length === 1);
    expect(sending(b)).toEqual([POLL]);
    expect(b.session.local.get().sendingLines.get(POLL)).toBe("Sending 1");
    posted.open();
    await swipe;
    expect(sending(b), "held, its receipt not yet final").toEqual([POLL]);
    const answerId = String(bodiesTo(b.f, answerOf(POLL))[0]!.answer_id);
    await b.clock.advance(4_000);
    await b.session.changed(page([sample(POLL, { seq: 1013, rev: 2, state: "answered", stream: null,
      answer: answerOfDevice(answerId, { state: "recorded", code: null, text: RECORDED, at: null }) })], { holds: [hold(H, "answer", POLL, "applied")] }));
    expect(sending(b)).toEqual([]);
  });

  it("anItemOpenedLosesItsUnopenedDotAtOnce", async () => {
    const b = await following();
    const row = (): boolean => presentRow(sample(POLL), b.session.local.get(), T0, "UTC").unopened;
    expect([row(), b.session.local.get().opened.has(POLL)]).toEqual([true, false]);
    const updates = generation(b);
    const marking = b.session.markOpened(POLL);
    expect([row(), b.session.local.get().opened.has(POLL)], "no sync comes between").toEqual([false, true]);
    expect(generation(b)).toBe(updates + 1);
    await marking;
    expect(await requested(b.db.transaction("marks").objectStore("marks").getAllKeys())).toEqual(["opened:" + POLL]);
    expect(b.f.requests, "nothing goes to hera").toEqual([]);
    await b.session.markOpened(POLL);
    expect([b.session.local.get().opened.has(POLL), generation(b)], "opening it again changes nothing").toEqual([true, updates + 1]);
    // A page opened later reads the mark at its start, and one opened once the mark's 30 days are over finds none.
    const reopened = await bench({ db: b.db });
    expect(reopened.session.local.get().opened.has(POLL)).toBe(true);
    const later = new TestClock(T0 + 30 * 86_400_000 + 1);
    const aged = await bench({ db: b.db, clock: later });
    expect([aged.session.local.get().opened.has(POLL), await recordsOf(b.db, "marks")]).toEqual([false, []]);
  });
});
