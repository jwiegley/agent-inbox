// The session's test fixture: a browser's one page, with a session of its own
// over a scripted hera (`bench`, `live`, `following`), the items of the sample
// stream-basic as a sync serves them and the changes that bring them, hera's
// scripted answers to a write and to its Undo, and what a case reads of the
// requests hera was sent, of the session's marks and of the stores. The tests
// of the session use it (test/core/app/session.test.ts), and those of what
// stands on a session.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7", the check mark "\u2713".
import { IDBFactory } from "fake-indexeddb";
import { InboxSession } from "../../src/core/app/session";
import { ItemCopies } from "../../src/core/item/copies";
import type { Shown } from "../../src/core/item/copies";
import { GatewayClient } from "../../src/core/net/client";
import type { HerePort } from "../../src/core/notifyHere";
import type { Connection, SyncChange } from "../../src/core/net/sync";
import { Cache } from "../../src/core/store/cache";
import type { CacheSnapshot } from "../../src/core/store/cache";
import { openDb, requested } from "../../src/core/store/db";
import { SettingsStore } from "../../src/core/store/settings";
import type { TimingRecord } from "../../src/core/store/timing";
import { decodeEvent } from "../../src/core/wire/events";
import type { Hold } from "../../src/core/wire/events";
import { decodeHealth } from "../../src/core/wire/health";
import type { Answer, Item, ItemOption, Receipt } from "../../src/core/wire/item";
import { parseJson } from "../../src/core/wire/json";
import { decodeCounts } from "../../src/core/wire/sync";
import { formatWireTime } from "../../src/core/wire/time";
import { TestClock, settle } from "./clock";
import { GENERATOR_B64URL, T0, scalarOneKey } from "./keys";
import { TestChannel, TestLocks } from "./locks";
import { fixture } from "./node";
import { itemEvent, refusal } from "./pages";
import { ORIGIN, ScriptedFetch } from "./scriptedFetch";
import type { Answer as Scripted, SentRequest } from "./scriptedFetch";

export const DEVICE = "7c1e2b9a40d3";

// What the sample stream-basic holds: its events, and the counts and the health its sync serves.
const BASIC = JSON.parse(fixture("stream-basic")) as { events: { seq: number; item: string }[]; counts: unknown; health: unknown };

// A sample as a row of the Inbox. Since John's words of 2026-12-03 five of
// stream-basic's eleven samples are no rows of the Inbox as the sample
// serves them: the permission dialog and the prose page, which hera marks
// `needs_pane` (J123: "I should never see entries in the inbox that I cannot
// interact with, unless they are critical notices"); and the stall's notice,
// which a conductor says, and the two stewards' questions (J125: "messages
// from stewards or conductors are just uninteresting", and an hour on: "Just
// omit all conductor and steward messages altogether"). A test whose subject
// is another rule takes all eleven as rows: the mark gone, as hera serves
// the item once it can be answered here, and the asker's conductor and
// steward gone, which is all the list reads of them. A steward's question
// keeps its `source` and its escapes, which are what its bar, its letter
// sheet and its Drop read: those cases hold the screen a link to such an
// item still opens, on a row hera does not serve. The rule itself is held on
// the samples as they are (test/core/stream/model.test.ts).
export function listable(one: Item): Item {
  const marks = one.marks.needs_pane === null ? one.marks : { ...one.marks, needs_pane: null };
  const theirs = one.asker.conductor !== null || one.asker.steward !== null;
  return { ...one, marks, asker: theirs ? { ...one.asker, conductor: null, steward: null } : one.asker };
}

// The items of stream-basic as a sync serves them, in the order of its
// events: each event's sample with the event's seq as its own and no context
// (Fixtures.streamBasicItems).
export const SERVED: Item[] = BASIC.events.map((entry) => {
  const event = decodeEvent(parseJson(JSON.stringify(itemEvent(entry.seq, entry.item, { context: null }))));
  if (event.payload.type !== "item") throw new Error("the sample " + entry.item + " did not read as an item");
  return event.payload.item;
});

// The same eleven, each as a row of the Inbox (`listable`): what the benches
// here sync and their cases name, so that a case of the session, the flow or
// a screen has every sample in the list it walks. `SERVED` is the sample as
// it is.
export const STREAM: Item[] = SERVED.map(listable);
export const COUNTS = decodeCounts(parseJson(JSON.stringify(BASIC.counts)));
export const HEALTH = decodeHealth(parseJson(JSON.stringify(BASIC.health)));

// The item `id` of stream-basic, with the keys of `overrides` in place of its own.
export function sample(id: string, overrides: Partial<Item> = {}): Item {
  const found = STREAM.find((one) => one.id === id);
  if (found === undefined) throw new Error("the sample has no item " + id);
  return { ...structuredClone(found), ...overrides };
}

// The Swift tests' items of stream-basic, by their ids: the routine poll (0),
// the Positron poll (1), the risky permission dialog (3), the steward's
// question that is ready (4), clio's menu (6) and the stall's notice (7).
export const POLL = "qna:2b3b5c56de32", POSITRON = "qna:7d0e4b1c9a2f", PERMISSION = "qna:9f3c0d1e2a4b", STQ = "stq:ingest-steward:ingest-2";
export const MENU = "qna:c1c2c3c4c5c6", NOTICE = "page:0123456789abcdef0123456789abcdef", STEWARD = "stq:nix-steward:nix-4";
export const POLL_TAG = "2805c8d5d9dfcc11", STEWARD_TAG = "9c2d4e6f8a0b1c3d";

// The Positron poll once its text is fetched: stream-basic's, with the text
// set of the sample `positron-text`, the context `context`, and a Reply
// enabled.
export function fetchedPositron(context: string | null = null): Item {
  const text = JSON.parse(fixture("positron-text")) as { title: string; ask: string; options: ItemOption[] };
  const withheld = sample(POSITRON);
  return { ...withheld, withheld: false, ask: text.ask, options: text.options, context, asker: { ...withheld.asker, title: text.title },
    escapes: { ...withheld.escapes, reply: { enabled: true, via: "router-text", reason: null } } };
}

// The version of `of` a screen has shown: the first version a screen's copies keep of it.
export const show = (of: Item): Shown<Item> => new ItemCopies().show(of);

// A change that carries `part` and nothing else, as the engine makes one (net/sync.ts).
export function change(part: Partial<SyncChange> = {}): SyncChange {
  return { items: [], snapshots: [], unread: [], messages: [], holds: [], counts: null, health: null, roster: null, fleet: null, audit: null, serverTime: null,
    resynced: false, revoked: false, ...part };
}

// The change of a sync page that reaches hera's head with `items`, served at T0, with the keys of `over` in place of those.
export function page(items: Item[], over: Partial<SyncChange> = {}): SyncChange {
  return change({ items: [...new Set(items.map((one) => one.id))], snapshots: items, counts: COUNTS, health: HEALTH, roster: [],
    serverTime: formatWireTime(T0), ...over });
}

// The change of a frame of the stream that brings `items`.
export function frame(...items: Item[]): SyncChange {
  return change({ items: items.map((one) => one.id), snapshots: items });
}

export const NO_CACHE: CacheSnapshot = { cursor: 0, items: [], counts: null, health: null, roster: null, syncedAt: null };
export const CONNECTION: Connection = { lastHeardMs: T0, lastSyncedMs: T0, refusalLine: null, clockOff: false, fault: null };

// The paths of the calls the cases script.
export const answerOf = (id: string): string => "/v1/items/" + id + "/answer";
export const readOf = (id: string): string => "/v1/items/" + id + "/read";
export const wholeOf = (id: string): string => "/v1/items/" + id;
export const holdOf = (id: string): string => "/v1/holds/" + id;
export const ITEMS = "/v1/items", PRESENCE = "/v1/presence", BATCH = "/v1/items/read";
export const H = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", H2 = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d";

// The lines the cases name.
export const POLL_READ = "Marked read \u00B7 ares-pipeline \u00B7 Undo", RECORDED = "\u2713 Recorded";

// hera's 202 for a write of `op` on `target`: the hold `holdId`, due 3 s after T0, with no receipt, and the keys of `over` in place of those.
export function accepted(holdId: string, op: string, target: string, over: Record<string, unknown> = {}): Scripted {
  return { status: 202, json: { hold_id: holdId, due_at: "2026-11-07T22:20:08.000Z", op, target, answer_id: null, message_id: null, replayed: false,
    receipt: null, ...over } };
}

// The 200 of `DELETE /v1/holds/{id}`.
export function cancelled(holdId: string, op: string, target: string): Scripted {
  return { status: 200, json: { hold_id: holdId, state: "cancelled", op, target } };
}

// hera's refusal of `status`, with C0.6's body for `code` and `reason`.
export function refuses(status: number, code: string, reason: string): Scripted {
  return { status, json: refusal(code, reason) };
}

// C1.2's Answer of this device under `receipt`, with the keys of `over` in place of its own.
export function answerOfDevice(answerId: string | null, receipt: Receipt, over: Partial<Answer> = {}): Answer {
  return { answer_id: answerId, by: "app", device_id: DEVICE, via: null, path: "swipe", choice: "1", choices: null, condition: null, text: null,
    given_at: "2026-11-07T22:20:05.000Z", hold_id: null, due_at: null, receipt, decision: null, ...over };
}

// The hold `id` of `op` on `target`, placed by this device, in `state`, due 3 s after T0, with the keys of `over` in place of those.
export function hold(id: string, op: string, target: string, state: string, over: Partial<Hold> = {}): Hold {
  return { hold_id: id, device_id: DEVICE, op, target, targets: null, state, due_at: "2026-11-07T22:20:08.000Z", reason: null, ...over };
}

// A browser's one page, with a session of its own over a scripted hera.
export interface Bench {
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
  // What the session handed to `onFault`, in order.
  faults: unknown[];
}

// A session over `db`, a fresh database unless one is given, on a scripted
// hera that takes every presence report, the clock at T0, in UTC unless
// `timeZone` names another zone, and the device 7c1e2b9a40d3; started on
// `snapshot`, an empty cache unless given. `prepare` runs on the database
// before the session is made. C5.1's check of the served digests is on while
// `checkDigests` says so, and off without it. The session's timers and its
// sleep are the clock's. Its locks and its channel are a browser's of its
// own, unless `locks` and `channel` give another page's: the session is then
// a second tab of that page's browser, with a port of its own on each.
// `here` is the browser's side of the notifications the page raises by
// itself (core/notifyHere.ts); left out, the session has no such model.
export async function bench(on: { db?: IDBDatabase; snapshot?: CacheSnapshot; clock?: TestClock; prepare?: (db: IDBDatabase) => Promise<void>;
  checkDigests?: () => boolean; timeZone?: string; locks?: TestLocks; channel?: TestChannel; rowsAtOnce?: boolean; here?: HerePort } = {}): Promise<Bench> {
  const db = on.db ?? await openDb(new IDBFactory());
  const f = new ScriptedFetch(), clock = on.clock ?? new TestClock(T0), locks = on.locks ?? new TestLocks(), channel = on.channel ?? new TestChannel();
  f.on("POST", PRESENCE, { status: 204 });
  if (on.prepare !== undefined) await on.prepare(db);
  const identity = { deviceId: DEVICE, privateKey: await scalarOneKey(), point: GENERATOR_B64URL };
  const client = new GatewayClient({ fetch: f.fetch, origin: ORIGIN, identity: async () => identity, now: clock.now, setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout });
  const cache = new Cache(db), settings = new SettingsStore(db);
  const mismatches: string[] = [], faults: unknown[] = [];
  const session = new InboxSession({ db, client, cache, settings, locks: locks.port(), channel: channel.port(), deviceId: DEVICE, timeZone: on.timeZone ?? "UTC",
    now: clock.now, sleep: clock.sleep, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout, checkDigests: on.checkDigests,
    onDigestMismatch: (itemId) => { mismatches.push(itemId); }, onFault: (error) => { faults.push(error); },
    // Only the rows on screen are asked for their Positron text, at the tick, unless a test says `rowsAtOnce`: a test of another matter scripts no read for rows it does not look at.
    rowsAtOnce: on.rowsAtOnce === true,
    // The browser's side of the page's own notifications (J224), where a test hands one: without it the session raises nothing, as before.
    here: on.here ?? null });
  await session.start(on.snapshot ?? NO_CACHE);
  return { db, f, clock, locks, channel, cache, settings, session, mismatches, faults };
}

// The page is visible and hera is heard.
export async function live(b: Bench): Promise<void> {
  b.session.setVisible(true);
  b.session.connectionChanged("live", CONNECTION);
  await settle();
}

// A bench whose page is visible, hera heard, and stream-basic synced.
export async function following(on: Parameters<typeof bench>[0] = {}): Promise<Bench> {
  const b = await bench(on);
  await live(b);
  await b.session.changed(page(STREAM));
  await settle();
  return b;
}

// Holds every request of `method` to `path` until `open` is called, then
// answers each with `answer`: a test acts while a call is out, with no sleep.
export function gate(f: ScriptedFetch, method: string, path: string, answer: Scripted): { open: () => void } {
  let open: () => void = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  f.on(method, path, () => opened.then(() => answer));
  return { open: () => open() };
}

// Waits until `ready` holds, a turn of Node's loop at a time. The bound,
// 10 s of the machine's own time, only ends a test that would hang.
export async function until(ready: () => boolean): Promise<void> {
  const deadline = performance.now() + 10_000;
  while (!ready()) {
    if (performance.now() > deadline) throw new Error("waited 10 s");
    await new Promise((resolve) => setImmediate(resolve));
  }
}

// The requests `f` was sent of `method` to `path`, and the body of each as its JSON spells it.
export const sentTo = (f: ScriptedFetch, method: string, path: string): SentRequest[] => f.requests.filter((request) => request.method === method && request.path === path);
export const bodyOf = (request: SentRequest): Record<string, unknown> => JSON.parse(new TextDecoder().decode(request.body)) as Record<string, unknown>;
export const bodiesTo = (f: ScriptedFetch, path: string): Record<string, unknown>[] => sentTo(f, "POST", path).map(bodyOf);
export const deletes = (f: ScriptedFetch): string[] => f.requests.filter((request) => request.method === "DELETE").map((request) => request.path);

// The session's marks and rows, as arrays.
export const sending = (b: Bench): string[] => [...b.session.local.get().sending];
export const queued = (b: Bench): string[] => [...b.session.local.get().queued];
export const displayed = (b: Bench): string[] => b.session.stream.orderedIds;
export const generation = (b: Bench): number => b.session.stream.view.get().generation;

// Every record of the store `name`, and the time log's records.
export const recordsOf = (db: IDBDatabase, name: string): Promise<unknown[]> => requested(db.transaction(name).objectStore(name).getAll());
export const logged = (b: Bench): Promise<TimingRecord[]> => b.session.timing.records(0);
