// The outbox's flush under its lock, and the review of old answers (the
// design, 7.5, 7.8; S9.5; C3.1, C3.3): one tab sends an entry, a replay keeps
// its answer id and its `given_at`, and an answer 600 s old goes only on
// John's tap. Groups of tests, each named for where its tests come from.
//
// The first is the plan's own cases. Each of the others but the last is a
// Swift file's tests translated, each under its Swift name, as
// answerFlow.test.ts translates them: an item the Swift takes from a manifest
// by id is the item of that id as the sample of that name serves it; a moment
// is a number of milliseconds; the Swift's item handed to `answer` is the
// version a screen's copies show of it; its connection is a boolean; and
// hera's answers are scripted. The helpers are that file's, copied. The last
// group is this client's own.
//
// Where the web test differs from the Swift's, each for a rule of the web's:
// - There is one origin, so a lost call is one POST where the Swift counts
//   two listeners'.
// - The flush runs under the lock `outbox` and waits for it, where the
//   Swift's flow lets one flush run at a time: a flush asked for while an
//   entry is on its way from the review waits for the lock, and finds the
//   entry gone.
// - A scope a refusal names (a host, a session, a write path) is passed over
//   for the flush that met it, and the next flush tries it again, where the
//   Swift passes it over until the health reports it back or the app comes
//   to the front. What the flow knows of an entry's host and session it
//   learned at the tap, in this page; the Swift reads its store.
// - A chat's message in the outbox goes in the flush as the Swift's does
//   (W3, Task 8). Its own tests are flowMessages.test.ts's; here a message
//   is planted as the record its entering keeps.
// - The line an Undo shows while hera cannot be heard is `Offline`, where
//   the Swift's is `Offline \u00B7 last synced 14:20`.
// - A store that cannot remove is an Outbox whose `remove` and `take` reject,
//   where the Swift adds a trigger to SQLite.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7", the check mark "\u2713".
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import { AnswerFlow } from "../../../src/core/item/answerFlow";
import type { FlowDeps } from "../../../src/core/item/answerFlow";
import { ItemCopies } from "../../../src/core/item/copies";
import type { Shown } from "../../../src/core/item/copies";
import type { Strip, StripTone } from "../../../src/core/item/strip";
import { GatewayClient } from "../../../src/core/net/client";
import type { Identity } from "../../../src/core/net/client";
import { LOCK_OUTBOX } from "../../../src/core/ports";
import { committed, openDb, requested } from "../../../src/core/store/db";
import { DraftStore } from "../../../src/core/store/drafts";
import { OUTBOX_WINDOW_MS, Outbox } from "../../../src/core/store/outbox";
import type { OutboxEntry } from "../../../src/core/store/outbox";
import { decodeEvent } from "../../../src/core/wire/events";
import type { Hold } from "../../../src/core/wire/events";
import { newUuid } from "../../../src/core/wire/ids";
import { decodeItem, withheldForm } from "../../../src/core/wire/item";
import type { Answer, Item, Receipt } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { formatWireTime } from "../../../src/core/wire/time";
import { TestClock, settle } from "../../support/clock";
import { GENERATOR_B64URL, T0, scalarOneKey } from "../../support/keys";
import { TestLocks } from "../../support/locks";
import { fixture } from "../../support/node";
import { itemEvent, refusal } from "../../support/pages";
import { ScriptedFetch } from "../../support/scriptedFetch";
import type { Answer as Scripted } from "../../support/scriptedFetch";

const ORIGIN = "http://127.0.0.1:7444";
const DEVICE = "7c1e2b9a40d3";
const LA = "America/Los_Angeles";

// A decoded sample, with the keys of `overrides` in place of its own.
function item(name: string, overrides: Partial<Item> = {}): Item {
  return { ...decodeItem(parseJson(fixture(name))), ...overrides };
}

// The items of the sample `name` as a sync serves them, in the order of its
// events: each event's sample with the event's seq as its own and no context
// (Fixtures.manifestItems).
function manifest(name: string): Item[] {
  return (parseJson(fixture(name)) as { events: { seq: number; item: string }[] }).events.map((entry) => {
    const event = decodeEvent(parseJson(JSON.stringify(itemEvent(entry.seq, entry.item, { context: null }))));
    if (event.payload.type !== "item") throw new Error("the sample " + entry.item + " did not read as an item");
    return event.payload.item;
  });
}

const STREAM = manifest("stream-basic"), DECLARED = manifest("declared-basic");

// The item `id` of `items`, with the keys of `overrides` in place of its own.
function from(items: Item[], id: string, overrides: Partial<Item> = {}): Item {
  const found = items.find((one) => one.id === id);
  if (found === undefined) throw new Error("the sample has no item " + id);
  return { ...structuredClone(found), ...overrides };
}

// The item `id` of stream-basic, with the keys of `overrides` in place of its own.
function sample(id: string, overrides: Partial<Item> = {}): Item {
  return from(STREAM, id, overrides);
}

// The item `id` of stream-basic as another asker's: the keys of `asker` in place of its own asker's.
function askedBy(id: string, asker: Partial<Item["asker"]>): Item {
  const it = sample(id);
  return { ...it, asker: { ...it.asker, ...asker } };
}

// The Swift tests' items of stream-basic, by their ids: the routine router
// card, ares-pipeline's; the steward's question that is ready; clio's menu,
// routine; and the chat a message of the outbox goes to, ingest-worker-3's.
const POLL = "qna:2b3b5c56de32", STQ = "stq:ingest-steward:ingest-2", MENU = "qna:c1c2c3c4c5c6", CHAT = "chat:48d63b54-1793914207";
// The risky yes or no of stream-basic, whose answer never waits in the outbox.
const YESNO = "qna:4a5b6c7d8e9f";
// The session ares-pipeline asks in.
const POLL_SESSION = "0a1b2c3d-1794000000";

// The version of `of` a screen has shown: the first version a screen's copies keep of it.
const show = (of: Item): Shown<Item> => new ItemCopies().show(of);

// The poll's answer call, the ids the cases name, and hera's 202 for the plan's answer.
const ANSWER = "/v1/items/qna:2b3b5c56de32/answer";
const A = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", B = "1a9f6b63-4d2e-4c9f-8b88-6e3d9f2a7c21";
const H = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", H2 = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", H3 = "5d3e0b2f-9c4e-4a7b-8d2f-3e4a5b6c7d8e";
const ACCEPTED = { hold_id: H, due_at: "2026-11-07T22:20:08.000Z", op: "answer", target: "qna:2b3b5c56de32", answer_id: A, message_id: null, replayed: false,
  receipt: { state: "held", code: null, text: "Answered 1 \u00B7 ares-pipeline \u00B7 Undo", at: "2026-11-07T22:20:05.000Z" } };

// The lines the cases name more than once.
const UNCERTAIN = "Uncertain: check the session", OFFLINE = "Offline", QUEUED = "Queued: sends when hera answers";
const RECORDED = "\u2713 Recorded", POLL_LINE = "Answered 1 \u00B7 ares-pipeline \u00B7 Undo", NOTHING_TO_SEND = "Nothing to send.";
const PAUSED_ON_HERA = "Answers paused on hera.", CLIO_UNREACHABLE = "clio unreachable: answer when it is back.";
// What a proxy between the page and hera answers for a gateway it cannot reach: a page of its own, and no body of C0.6's.
const BAD_GATEWAY = "<html><head><title>502 Bad Gateway</title></head><body><center><h1>502 Bad Gateway</h1></center><hr><center>nginx</center></body></html>";

// The path of the answer call of the item `id`, and of the Undo of the hold `id`.
const answerOf = (id: string): string => "/v1/items/" + id + "/answer";
const holdOf = (id: string): string => "/v1/holds/" + id;

// hera's 202 for an answer under the hold `holdId`, due 3 s after T0, with no receipt, and the keys of `over` in place of those.
function accepted(holdId: string, over: Record<string, unknown> = {}): Scripted {
  return { status: 202, json: { hold_id: holdId, due_at: "2026-11-07T22:20:08.000Z", op: "answer", target: POLL, answer_id: null, message_id: null,
    replayed: false, receipt: null, ...over } };
}

// The 200 of `DELETE /v1/holds/{id}`.
function cancelled(holdId: string, target: string = POLL): Scripted {
  return { status: 200, json: { hold_id: holdId, state: "cancelled", op: "answer", target } };
}

// hera's refusal of `status`, with C0.6's body for `code` and `reason`.
function refuses(status: number, code: string, reason: string): Scripted {
  return { status, json: refusal(code, reason) };
}

// A 503 of C11.1's that names `args`.
function paused(code: string, reason: string, args: Record<string, string>): Scripted {
  return { status: 503, json: { error: { code, reason, args, retry_after_s: null } } };
}

// hera's 429 that asks for 5 s.
const RATE_LIMITED: Scripted = { status: 429, json: { error: { code: "rate_limited", reason: "Too many requests: wait 5 s.", args: {}, retry_after_s: 5 } } };

// What the tabs of one browser share: its database, its locks, hera, the clock and the device's identity.
interface Browser { db: IDBDatabase; locks: TestLocks; f: ScriptedFetch; clock: TestClock; identity: Identity }

async function browser(at: number = T0): Promise<Browser> {
  return { db: await openDb(new IDBFactory()), locks: new TestLocks(), f: new ScriptedFetch(), clock: new TestClock(at),
    identity: { deviceId: DEVICE, privateKey: await scalarOneKey(), point: GENERATOR_B64URL } };
}

// A flow of its own in `on`, not yet started: a tab's, with a client, an
// outbox, drafts and a lock port of its own over the browser's one database,
// one lock manager and one hera. `over` stands in place of the flow's own
// dependencies.
function flowIn(on: Browser, over: Partial<FlowDeps> = {}): AnswerFlow {
  const client = new GatewayClient({ fetch: on.f.fetch, origin: ORIGIN, identity: async () => on.identity, now: on.clock.now,
    setTimeout: on.clock.setTimeout, clearTimeout: on.clock.clearTimeout });
  return new AnswerFlow({ client, outbox: new Outbox(on.db, over.deviceId ?? DEVICE), drafts: new DraftStore(on.db), locks: on.locks.port(), holdMs: () => 3000,
    offline: () => false, now: on.clock.now, timeZone: "UTC", deviceId: DEVICE, ...over });
}

// A flow over a scripted hera, a clock, and stores of its own.
interface World {
  f: ScriptedFetch;
  clock: TestClock;
  db: IDBDatabase;
  locks: TestLocks;
  outbox: Outbox;
  flow: AnswerFlow;
  // What the flow reads at every write, changed between writes.
  knobs: { offline: boolean; holdMs: number };
}

// A world of its own, or one more tab of the browser `on`: a flow, started,
// with a hold of 3 s, hera heard, and the clock at T0 in UTC. `over` stands
// in place of the flow's own dependencies.
async function world(over: Partial<FlowDeps> = {}, on?: Browser): Promise<World> {
  const within = on ?? await browser();
  const knobs = { offline: false, holdMs: 3000 };
  const outbox = over.outbox ?? new Outbox(within.db, over.deviceId ?? DEVICE);
  const flow = flowIn(within, { outbox, holdMs: () => knobs.holdMs, offline: () => knobs.offline, ...over });
  await flow.start();
  return { f: within.f, clock: within.clock, db: within.db, locks: within.locks, outbox, flow, knobs };
}

// An outbox a test can stop: while `keep` is set it removes nothing, as a store that cannot write.
class KeepingOutbox extends Outbox {
  keep = false;

  override async remove(id: string): Promise<void> {
    if (this.keep) throw new Error("kept");
    return super.remove(id);
  }

  override async take(id: string): Promise<boolean> {
    if (this.keep) throw new Error("kept");
    return super.take(id);
  }
}

// An outbox whose mark of a send tried a test can stop: each `markTried`
// waits for `gate` when one is set, before it asks anything of the store, or
// for `written`, once the store holds the mark, and rejects while `fail` is
// set, as a store that cannot write.
class MarkingOutbox extends Outbox {
  gate: Promise<void> | null = null;
  written: Promise<void> | null = null;
  fail = false;
  // How many marks were asked for, and how many the store has answered.
  asked = 0;
  answered = 0;

  override async markTried(id: string): Promise<boolean> {
    this.asked += 1;
    if (this.gate !== null) await this.gate;
    if (this.fail) throw new Error("kept");
    const marked = await super.markTried(id);
    this.answered += 1;
    if (this.written !== null) await this.written;
    return marked;
  }
}

// A world whose outbox a test can stop.
async function keeping(over: Partial<FlowDeps> = {}): Promise<World & { kept: KeepingOutbox }> {
  const on = await browser(), kept = new KeepingOutbox(on.db, DEVICE);
  return { ...(await world({ outbox: kept, ...over }, on)), kept };
}

// Every record of the store `outbox` of `db`, as IndexedDB holds it.
const recordsIn = (db: IDBDatabase): Promise<unknown[]> => requested(db.transaction("outbox").objectStore("outbox").getAll());

// Puts `value` under `key` of the store `outbox`, as no call of the outbox does.
async function plant(db: IDBDatabase, key: string, value: unknown): Promise<void> {
  const tx = db.transaction("outbox", "readwrite");
  tx.objectStore("outbox").put(value, key);
  await committed(tx);
}

// A message to the sample's chat waiting in the outbox, given at `at` under
// `id`: the record its entering keeps, planted.
async function message(db: IDBDatabase, text: string, id: string, at: number): Promise<void> {
  const entry: OutboxEntry = { id, kind: "message", target: CHAT, key: null, condition: null, path: null, digest: null, text, title: "ingest-worker-3",
    run: "rest", given_at: formatWireTime(at), hold_ms: 3000, shown_message_id: null };
  await plant(db, id, { ...entry, device_id: DEVICE });
}

// The body of the request `i` that `f` was sent.
function bodyOf(f: ScriptedFetch, i: number): Record<string, unknown> {
  return JSON.parse(new TextDecoder().decode(f.requests[i]!.body)) as Record<string, unknown>;
}

// The POSTs `f` was sent, in order, as their places among its requests; their
// paths; how many went to `path`; and the paths of its DELETEs.
const posts = (f: ScriptedFetch): number[] => f.requests.flatMap((request, i) => (request.method === "POST" ? [i] : []));
const postPaths = (f: ScriptedFetch): string[] => posts(f).map((i) => f.requests[i]!.path);
const posted = (f: ScriptedFetch, path: string): number => postPaths(f).filter((one) => one === path).length;
const deletes = (f: ScriptedFetch): string[] => f.requests.filter((request) => request.method === "DELETE").map((request) => request.path);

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

// Waits until `ready` holds, a turn of Node's loop at a time, so that a test
// acts once a request has gone and while its answer is on its way, with no
// sleep. The bound, 10 s of the machine's own time, only ends a test that
// would hang.
async function until(ready: () => boolean): Promise<void> {
  const deadline = performance.now() + 10_000;
  while (!ready()) {
    if (performance.now() > deadline) throw new Error("waited 10 s");
    await new Promise((resolve) => setImmediate(resolve));
  }
}

// Waits until `f` has been sent `count` requests: the call is out, at its gate or answered.
const arrived = (f: ScriptedFetch, count: number): Promise<void> => until(() => f.requests.length >= count);

// The marks of a flow, as arrays, and what its outbox holds: the ids and the targets, oldest first.
const sendingOf = (flow: AnswerFlow): string[] => [...flow.marks.get().sending];
const queuedOf = (flow: AnswerFlow): string[] => [...flow.marks.get().queued];
const sending = (w: World): string[] => sendingOf(w.flow);
const queued = (w: World): string[] => queuedOf(w.flow);
const idsIn = async (outbox: Outbox): Promise<string[]> => (await outbox.all()).map((entry) => entry.id);
const targetsIn = async (outbox: Outbox): Promise<string[]> => (await outbox.all()).map((entry) => entry.target);

// The id of the one entry `w`'s outbox holds.
async function onlyId(w: World): Promise<string> {
  const ids = await idsIn(w.outbox);
  if (ids.length !== 1 || ids[0] === undefined) throw new Error("the outbox holds " + String(ids.length) + " entries");
  return ids[0];
}

// The strip of an outcome or a refusal: `text` on `target` for 2 s from `w`'s now, with no Undo.
function outcome(w: World, text: string, target: string, tone: StripTone = "neutral"): Strip {
  return { text, undoable: false, tone, target, untilMs: w.clock.now() + 2000, holdId: null };
}

// The Queued strip on `target`, with Undo for 2 s from `w`'s now.
function queuedStrip(w: World, target: string): Strip {
  return { text: QUEUED, undoable: true, tone: "neutral", target, untilMs: w.clock.now() + 2000, holdId: null };
}

// The item `id` of stream-basic out of the stream, with the app's answer `answerId` standing at `state`, whose line is `text`.
function settled(id: string, answerId: string | null, state: string, text: string | null): Item {
  const receipt: Receipt = { state, code: null, text, at: null };
  const answer: Answer = { answer_id: answerId, by: "app", device_id: DEVICE, via: null, path: "screen", choice: "1", choices: null, condition: null, text: null,
    given_at: "2026-11-07T22:20:05.000Z", hold_id: null, due_at: null, receipt, decision: null };
  return { ...sample(id, { stream: null }), answer };
}

// The item `id` of stream-basic holding the app's answer `answerId` in its hold `holdId`, due 3 s from `w`'s now, as a sync shows it.
function heldAnswer(w: World, id: string, answerId: string, holdId: string): Item {
  const held = settled(id, answerId, "held", POLL_LINE);
  return { ...held, state: "held", answer: held.answer === null ? null : { ...held.answer, hold_id: holdId, due_at: formatWireTime(w.clock.now() + 3000) } };
}

// The answer hold `id` on `target`, placed by this device, in `state`, due 3 s from `w`'s now.
function hold(w: World, id: string, target: string, state: string): Hold {
  return { hold_id: id, device_id: DEVICE, op: "answer", target, targets: null, state, due_at: formatWireTime(w.clock.now() + 3000), reason: null };
}

// hera holds the answer `answerId` to `id` under `holdId`: its two frames as
// hera sends them, each a change of its own, the hold's and then the item's,
// which names the answer id beside the hold. A hold alone is never taken for
// an answer (the design, 7.8), where the Swift's flow takes it from the
// hold's frame.
function heraHolds(w: World, id: string, answerId: string, holdId: string): void {
  w.flow.holdsChanged([hold(w, holdId, id, "held")], null);
  w.flow.itemsChanged([heldAnswer(w, id, answerId, holdId)], null);
}

// hera's `server_time` `seconds` after `w`'s now, when the requests of a test began.
const syncedAfter = (w: World, seconds: number): string => formatWireTime(w.clock.now() + seconds * 1000);

// An answer to the poll whose call got no answer, queued, under a hera that answers nothing else yet.
async function queuedAnswer(over: Partial<FlowDeps> = {}): Promise<World> {
  const w = await world(over);
  w.f.on("POST", ANSWER, { fail: true });
  expect(await w.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
  return w;
}

describe("the outbox's flush: the plan's own cases", () => {
  let on: Browser;
  let f: ScriptedFetch;
  let clock: TestClock;
  let outbox: Outbox;
  let flow: AnswerFlow;
  let offline: boolean;
  let version: Shown<Item>;
  const sentBody = (i: number): Record<string, unknown> => bodyOf(f, i);
  // A flow of its own over the same database, the same locks (a port each) and the same hera.
  const tab = (): AnswerFlow => flowIn(on, { offline: () => offline, newId: () => A });

  beforeEach(async () => {
    offline = false;
    on = await browser();
    ({ f, clock } = on);
    outbox = new Outbox(on.db, DEVICE);
    flow = tab();
    await flow.start();
    version = new ItemCopies().show(item("c17-poll"));
  });

  it("twoTabsThatFlushTogetherSendEachEntryOnce", async () => {
    const a = tab(), b = tab();
    offline = true;
    expect(await a.answer(version, "1", null, "screen")).toEqual({ type: "queued" });
    await b.start();
    expect([...b.marks.get().queued]).toEqual(["qna:2b3b5c56de32"]);                    // the second tab reads the one database
    offline = false;
    f.on("POST", ANSWER, { status: 202, json: { ...ACCEPTED, replayed: false } });
    await Promise.all([a.flush(), b.flush(), a.flush()]);
    const sent = f.requests.filter((r) => r.method === "POST" && r.path === ANSWER);
    expect(sent.length).toBe(1);
    expect(JSON.parse(new TextDecoder().decode(sent[0]!.body))).toMatchObject({ answer_id: A, outbox: true, given_at: "2026-11-07T22:20:05.000Z" });
    expect(await outbox.all()).toEqual([]);
  });

  // The strip reads the flush's own line while the answer is on its way, so
  // it is read at a gate; hera's 202 then puts its receipt's line there, as
  // for any answer (C11.0).
  it("aLostAnswerGoesAgainUnderTheSameAnswerIdAndGivenAt", async () => {
    f.on("POST", ANSWER, { fail: true });                                                // the 202 is lost on its way back
    expect(await flow.answer(version, "1", null, "screen")).toEqual({ type: "queued" });
    await clock.advance(5_000);
    const again = gate(f, "POST", ANSWER, { status: 202, json: { ...ACCEPTED, replayed: true } });
    const flushing = flow.flush();
    await arrived(f, 2);
    expect(flow.strip.get()!.text).toBe("Sending 1, given 22:20 offline");
    again.open();
    await flushing;
    const [first, second] = [sentBody(0), sentBody(1)];
    expect([second.answer_id, second.given_at, second.display_digest, second.choice, second.path]).toEqual([first.answer_id, first.given_at, first.display_digest, "1", "screen"]);
    expect([first.outbox, second.outbox]).toEqual([false, true]);
    expect(f.requests[1]!.headers["signature-input"]).not.toBe(f.requests[0]!.headers["signature-input"]);   // signed afresh, 5 s later
    expect(flow.strip.get()).toMatchObject({ text: "Answered 1 \u00B7 ares-pipeline \u00B7 Undo", holdId: H });
    expect(await outbox.all()).toEqual([]);
  });

  it("anOldAnswerGoesOnlyOnJohnsTap", async () => {
    offline = true; await flow.answer(version, "1", null, "screen"); offline = false;
    await clock.advance(OUTBOX_WINDOW_MS);
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    await flow.flush();
    expect(f.requests).toEqual([]);                                                     // 600 s old: it does not go by itself
    expect(flow.marks.get().notSent).toEqual({ blocking: 1, rest: 0 });
    expect(flow.marks.get().reviewLines.get("qna:2b3b5c56de32")).toBe("Answer 1, given 22:20 offline");
    expect((await flow.review()).map((e) => e.id)).toEqual([A]);
    expect(await flow.sendReviewed(A)).toEqual({ type: "held", holdId: H });
    expect([f.requests.length, (await outbox.all()).length, flow.marks.get().notSent]).toEqual([1, 0, { blocking: 0, rest: 0 }]);
  });
});

describe("AnswerFlowTests.swift", () => {
  it("lostAcceptanceReusesAnswerId", async () => {
    const w = await queuedAnswer();
    expect([w.flow.strip.get()?.text, (await w.outbox.all()).length]).toEqual([QUEUED, 1]);
    w.f.on("POST", ANSWER, { status: 202, json: { hold_id: H, due_at: "2026-11-07T22:20:08.123Z", op: "answer", target: POLL, answer_id: null,
      message_id: null, replayed: true } });
    await w.flow.flush();
    const sent = posts(w.f).map((i) => bodyOf(w.f, i));
    expect([new Set(sent.map((body) => body.answer_id)).size, sent.at(-1)?.outbox]).toEqual([1, true]);
    expect(sent.length).toBe(2);
    expect(await w.outbox.all()).toEqual([]);
  });

  // An answer queued by a lost call, then flushed into hera's `answer`: how many entries the outbox then holds.
  async function queuedThenFlushed(answer: Scripted): Promise<number> {
    const w = await queuedAnswer();
    w.f.on("POST", ANSWER, answer);
    await w.flow.flush();
    return (await w.outbox.all()).length;
  }

  it("flushKeepsTheEntryOnAStaleClock", async () => {
    expect(await queuedThenFlushed(refuses(401, "signature_stale", "Request refused: this device's clock is off by more than a minute."))).toBe(1);
  });

  it("flushKeepsTheEntryWhenRateLimited", async () => {
    expect(await queuedThenFlushed(RATE_LIMITED)).toBe(1);
  });

  // The Swift opens its store's directory a second time; here a second
  // outbox and a second flow are made over the database an earlier visit
  // wrote, and hera's 202 is scripted where the Swift's fake gateway takes
  // the answer.
  it("reopenedOutboxSendsOnce", async () => {
    const on = await browser(), earlier = new Outbox(on.db, DEVICE);
    await earlier.enqueueAnswer(show(sample(POLL)), { key: "1", condition: null, path: "screen", answerId: A, givenAt: "2026-11-07T22:19:05.000Z", holdMs: 3000, tried: false });
    await earlier.enqueueAnswer(show(sample(STQ)), { key: "A", condition: null, path: "screen", answerId: newUuid(), givenAt: "2026-11-07T22:08:25.000Z", holdMs: 3000, tried: false });
    const w = await world({}, on);
    w.f.on("POST", ANSWER, accepted(H));
    await w.flow.flush();
    await w.flow.flush();
    const sent = posts(w.f).map((i) => bodyOf(w.f, i));
    expect(sent.length).toBe(1);
    expect([sent[0]?.outbox, sent[0]?.answer_id, sent[0]?.given_at]).toEqual([true, A, "2026-11-07T22:19:05.000Z"]);
    expect((await w.outbox.reading(w.clock.now())).review.map((entry) => entry.target)).toEqual([STQ]);
  });
});

describe("AnswerFlowContractTests.swift", () => {
  // Two answers queued by lost calls, the poll's and, a second later, the steward's question's.
  async function twoQueued(): Promise<World> {
    const w = await world();
    w.f.on("POST", ANSWER, { fail: true });
    w.f.on("POST", answerOf(STQ), { fail: true });
    expect(await w.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    await w.clock.advance(1000);
    expect(await w.flow.answer(show(sample(STQ)), "A", null, "screen")).toEqual({ type: "queued" });
    return w;
  }

  // The message is planted as the record its entering will keep, where the Swift enters it.
  it("aReopenedOutboxMarksItsItemsQueued", async () => {
    const on = await browser(), earlier = new Outbox(on.db, DEVICE);
    await earlier.enqueueAnswer(show(sample(POLL)), { key: "1", condition: null, path: "screen", answerId: newUuid(), givenAt: formatWireTime(on.clock.now()), holdMs: 3000, tried: false });
    await message(on.db, "hi", newUuid(), on.clock.now());
    const w = await world({}, on);
    expect(queued(w)).toEqual([POLL]);
    expect(await w.flow.answer(show(sample(POLL)), "2", null, "screen")).toEqual({ type: "refused", line: QUEUED });
    expect(w.f.requests).toEqual([]);
  });

  // An answer John took back on its way that hera did not say it holds, and
  // that the store keeps: it still waits, and the strip says so, with Undo.
  // A send of the entry was tried, which its record says (the residual
  // round's C3), so the Undo that then takes it out is not said undone, as
  // the Swift's is: the answer is one hera may hold, its item `sending` and
  // the strip `Offline`, until a sync a minute on shows no such answer.
  it("anAnswerTakenBackOnItsWayThatTheStoreKeepsStillWaits", async () => {
    const w = await keeping();
    w.f.on("POST", ANSWER, { fail: true });
    expect(await w.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    const sent = gate(w.f, "POST", ANSWER, refuses(503, "writes_disabled", PAUSED_ON_HERA));
    w.kept.keep = true;
    const flushing = w.flow.flush();
    await arrived(w.f, 2);
    await w.flow.undo();
    sent.open();
    await flushing;
    expect([(await w.kept.all()).length, queued(w), sending(w)]).toEqual([1, [POLL], []]);
    expect(w.flow.strip.get()).toEqual(queuedStrip(w, POLL));
    w.kept.keep = false;
    expect(await w.flow.undo()).toEqual({ type: "waiting" });
    expect([await w.kept.all(), queued(w), sending(w), w.flow.strip.get()]).toEqual([[], [], [POLL], outcome(w, OFFLINE, POLL)]);
    w.flow.itemsChanged([sample(POLL)], syncedAfter(w, 60));
    expect([sending(w), deletes(w.f)]).toEqual([[], []]);

    // Lost on its way: the same.
    const on = await browser(), other = new KeepingOutbox(on.db, DEVICE);
    await other.enqueueAnswer(show(sample(POLL)), { key: "1", condition: null, path: "screen", answerId: A, givenAt: formatWireTime(on.clock.now()), holdMs: 3000, tried: false });
    const g = await world({ outbox: other }, on);
    const reviewed = gate(g.f, "POST", ANSWER, { fail: true });
    other.keep = true;
    const tapped = g.flow.sendReviewed(A);
    await arrived(g.f, 1);
    await g.flow.undo();
    reviewed.open();
    expect(await tapped).toEqual({ type: "queued" });
    // hera may hold the answer, so its write stays and its item `sending` until a sync decides.
    expect([await idsIn(other), queued(g), sending(g)]).toEqual([[A], [POLL], [POLL]]);
    expect(g.flow.strip.get()).toEqual(queuedStrip(g, POLL));
    other.keep = false;
    expect(await g.flow.undo()).toEqual({ type: "waiting" });
    expect([await other.all(), queued(g), g.flow.strip.get()]).toEqual([[], [], outcome(g, OFFLINE, POLL)]);
    // Only a sync served a minute after the request began drops the write.
    g.flow.itemsChanged([sample(POLL)], syncedAfter(g, 60));
    expect(sending(g)).toEqual([]);
  });

  it("anOutboxAnswerUndoneOnItsWayWhoseRequestIsLostWaitsForASync", async () => {
    const w = await queuedAnswer();
    const sent = gate(w.f, "POST", ANSWER, { fail: true });
    w.f.on("DELETE", holdOf(H), cancelled(H));
    const flushing = w.flow.flush();
    await arrived(w.f, 2);
    await w.flow.undo();
    sent.open();
    await flushing;
    expect([await w.outbox.all(), queued(w), sending(w)]).toEqual([[], [], [POLL]]);
    expect(w.flow.strip.get()).toMatchObject({ text: OFFLINE, undoable: false });
    heraHolds(w, POLL, String(bodyOf(w.f, 0).answer_id), H);
    await until(() => sending(w).length === 0);
    expect(deletes(w.f)).toEqual([holdOf(H)]);
  });

  it("aRefusalOfTheItemRemovesItsEntryAndTheFlushGoesOn", async () => {
    const w = await twoQueued();
    w.f.on("POST", ANSWER, refuses(409, "item_changed", "Item changed: look again."));
    w.f.on("POST", answerOf(STQ), accepted(H, { target: STQ }));
    await w.flow.flush();
    expect([await w.outbox.all(), queued(w), sending(w), posts(w.f).length]).toEqual([[], [], [STQ], 4]);
  });

  it("anyOtherFailureKeepsEveryEntryAndEndsTheFlush", async () => {
    const others: [number, string, string][] = [[403, "device_pending", "Confirm the code on hera."], [500, "internal", "Gateway error: nothing sent."],
      [503, "writes_disabled", PAUSED_ON_HERA], [410, "resync", "Too far behind: reloading."]];
    for (const [status, code, reason] of others) {
      const w = await twoQueued();
      // The steward question's Queued strip, with its Undo, has gone, which the flush's line would not replace.
      await w.clock.advance(2000);
      w.f.on("POST", ANSWER, refuses(status, code, reason));
      await w.flow.flush();
      expect([(await w.outbox.all()).length, queued(w), sending(w), posts(w.f).length], String(status)).toEqual([2, [POLL, STQ], [], 3]);
      expect(w.flow.strip.get(), String(status)).toEqual(outcome(w, reason, POLL));
    }
    // No answer at all: the same, and the strip says the answer still waits.
    const w = await twoQueued();
    await w.clock.advance(2000);
    await w.flow.flush();
    expect([(await w.outbox.all()).length, posts(w.f).length]).toEqual([2, 3]);
    expect(w.flow.strip.get()).toEqual(outcome(w, QUEUED, POLL));
  });

  // The marks are what the outbox held when it was last read, so the flow
  // reads it again once the 600 s are over, where the Swift's reads its
  // store at the tap.
  it("aSecondAnswerToAnItemWaitingForReviewNamesItsReviewLine", async () => {
    const w = await queuedAnswer({ timeZone: LA });
    expect(await w.flow.answer(show(sample(POLL)), "2", null, "screen")).toEqual({ type: "refused", line: QUEUED });
    await w.clock.advance(600_000);
    await w.flow.refreshQueued();
    expect(await w.flow.answer(show(sample(POLL)), "2", null, "screen")).toEqual({ type: "refused", line: "Answer 1, given 14:20 offline" });
    expect([queued(w), posts(w.f).length]).toEqual([[POLL], 1]);
  });

  // A 503 that concerns only its target, `host_unreachable`, `target_paused`
  // or `router_drift`, keeps its entry, and the flush passes over it and
  // every later entry in the scope it names, its item's host, its item's
  // session or the write path, and goes on to the next. Any other 503 ends
  // the flush. The entries passed over keep their order, a chat's messages
  // too: the second is not sent before the first. Here a scope is passed
  // over for the one flush, and the next tries it again, where the Swift
  // waits for the health to report the path back.
  it("aRefusalForItsTargetPassesOverItsScopeAndTheFlushGoesOn", async () => {
    const clioPath = answerOf(MENU), stqPath = answerOf(STQ), chatPath = "/v1/chats/" + CHAT + "/messages";
    // The clio poll asks in the poll's session, so that a pause of that session reaches it.
    const clio = askedBy(MENU, { session_id: POLL_SESSION });
    const w = await world();
    w.knobs.offline = true;
    for (const [target, key] of [[clio, "1"], [sample(POLL), "1"], [sample(STQ), "A"]] as const) {
      expect(await w.flow.answer(show(target), key, null, "screen")).toEqual({ type: "queued" });
      await w.clock.advance(1000);
    }
    await message(w.db, "first", A, w.clock.now());
    await w.clock.advance(1000);
    await message(w.db, "second", B, w.clock.now());
    w.knobs.offline = false;

    // clio is unreachable: its entry stays, and the rest go on; the discussion path is paused, so the chat's first message
    // stays and its second is not sent before it.
    w.f.on("POST", clioPath, paused("host_unreachable", CLIO_UNREACHABLE, { host: "clio" }));
    w.f.on("POST", ANSWER, accepted(H));
    w.f.on("POST", stqPath, accepted(H2, { target: STQ }));
    w.f.on("POST", chatPath, paused("router_drift", "Answers paused on discussion until you approve the refresh.", { path: "discussion" }));
    await w.flow.flush();
    expect([posted(w.f, clioPath), posted(w.f, ANSWER), posted(w.f, stqPath), posted(w.f, chatPath)]).toEqual([1, 1, 1, 1]);
    expect([await targetsIn(w.outbox), queued(w)]).toEqual([[MENU, CHAT, CHAT], [MENU]]);
    // The next flush tries clio again, and the chat's messages go, in their order.
    w.f.on("POST", clioPath, accepted(H3, { target: MENU }));
    w.f.on("POST", chatPath, accepted("7e4f1c3a-0d5f-4b8c-9e3a-4f5b6c7d8e9f", { op: "message", target: CHAT }));
    await w.flow.flush();
    const texts = posts(w.f).filter((i) => w.f.requests[i]!.path === chatPath).map((i) => bodyOf(w.f, i).text);
    expect([posted(w.f, clioPath), texts, await targetsIn(w.outbox)]).toEqual([2, ["first", "first", "second"], []]);

    // A host the refusal does not name is the item's own: the later entry on clio is not sent in that flush.
    const h = await world();
    h.knobs.offline = true;
    for (const [target, key] of [[sample(MENU), "1"], [askedBy(STQ, { host: "clio" }), "A"], [sample(POLL), "1"]] as const) {
      expect(await h.flow.answer(show(target), key, null, "screen")).toEqual({ type: "queued" });
      await h.clock.advance(1000);
    }
    h.knobs.offline = false;
    h.f.on("POST", clioPath, paused("host_unreachable", CLIO_UNREACHABLE, {}));
    h.f.on("POST", ANSWER, accepted(H));
    await h.flow.flush();
    expect([postPaths(h.f), await targetsIn(h.outbox)]).toEqual([[clioPath, ANSWER], [MENU, STQ]]);

    // A session paused: the poll's session reaches the clio poll, whatever its host; the next flush tries it again.
    const g = await world();
    g.knobs.offline = true;
    for (const target of [sample(POLL), clio, sample(STQ)]) {
      await g.flow.answer(show(target), target.id === STQ ? "A" : "1", null, "screen");
      await g.clock.advance(1000);
    }
    g.knobs.offline = false;
    g.f.on("POST", ANSWER, paused("target_paused", "Answers to ares-pipeline paused after a refusal: check the pane.", { title: "ares-pipeline" }));
    g.f.on("POST", stqPath, accepted(H, { target: STQ }));
    await g.flow.flush();
    expect([postPaths(g.f), await targetsIn(g.outbox)]).toEqual([[ANSWER, stqPath], [POLL, MENU]]);
    g.f.on("POST", ANSWER, paused("writes_disabled", PAUSED_ON_HERA, {}));
    await g.flow.flush();
    expect(postPaths(g.f), "any other 503 ends the flush").toEqual([ANSWER, stqPath, ANSWER]);
  });

  // A flush's strip and its outcomes, and an Undo's late refusal or offline
  // line, never replace a newer write's live Undo strip, and that strip's
  // Undo still undoes its own write.
  it("aFlushOrALateUndoLineLeavesANewerWritesUndoStripAlone", async () => {
    const live = H, flushed = H2, clioPath = answerOf(MENU);
    const w = await world();
    w.knobs.offline = true;
    expect(await w.flow.answer(show(sample(MENU)), "1", null, "screen")).toEqual({ type: "queued" });
    await w.clock.advance(3000);
    w.knobs.offline = false;
    w.f.on("POST", answerOf(STQ), accepted(live, { target: STQ, due_at: "2026-11-07T22:20:14.000Z" }));
    w.f.on("DELETE", holdOf(live), cancelled(live, STQ));
    expect(await w.flow.answer(show(sample(STQ)), "A", null, "screen")).toEqual({ type: "held", holdId: live });
    const shown = w.flow.strip.get();
    expect(shown).toMatchObject({ undoable: true, holdId: live });

    w.f.on("POST", clioPath, paused("host_unreachable", CLIO_UNREACHABLE, { host: "clio" }));
    await w.flow.flush();
    expect(w.flow.strip.get(), "a refusal of the flush's").toEqual(shown);
    w.f.on("POST", clioPath, accepted(flushed, { target: MENU, due_at: "2026-11-07T22:20:12.000Z" }));
    await w.flow.flush();
    expect([w.flow.strip.get(), posted(w.f, clioPath)], "the flush's own strip").toEqual([shown, 2]);
    await w.flow.undo();
    expect(deletes(w.f), "the strip's Undo undoes the write it shows").toEqual([holdOf(live)]);

    // An Undo's late refusal and its lost DELETE leave a newer write's strip alone.
    for (const reply of ["refused", "lost"]) {
      const first = H3, u = await world();
      u.f.on("POST", ANSWER, accepted(first, { due_at: "2026-11-07T22:20:14.000Z" }));
      u.f.on("POST", answerOf(STQ), accepted(live, { target: STQ, due_at: "2026-11-07T22:20:14.000Z" }));
      const deleting = gate(u.f, "DELETE", holdOf(first), reply === "lost" ? { fail: true } : refuses(409, "hold_applied", "Too late to undo: already sent."));
      await u.flow.answer(show(sample(POLL)), "1", null, "screen");
      const undoing = u.flow.undo();
      await arrived(u.f, 2);
      await u.flow.answer(show(sample(STQ)), "A", null, "screen");
      const newer = u.flow.strip.get();
      deleting.open();
      await undoing;
      expect(u.flow.strip.get(), reply).toEqual(newer);
      expect(newer?.holdId, reply).toBe(live);
    }
  });

  // An entry John sent from the review a moment before, still on its way,
  // never goes twice. Here the lock holds the flush back until the review's
  // send has ended, and it then finds the entry gone, where the Swift's flush
  // passes over an entry on its way.
  it("theFlushPassesOverAnEntryTheReviewHasOnItsWay", async () => {
    const w = await world();
    w.knobs.offline = true;
    expect(await w.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    const id = await onlyId(w);
    w.knobs.offline = false;
    const sent = gate(w.f, "POST", ANSWER, accepted(H));
    const reviewing = w.flow.sendReviewed(id);
    await arrived(w.f, 1);
    const flushing = w.flow.flush();
    await settle();
    expect([posts(w.f).length, w.locks.held(LOCK_OUTBOX)], "the flush sends nothing for it").toEqual([1, { exclusive: 1, shared: 0 }]);
    sent.open();
    expect(await reviewing).toEqual({ type: "held", holdId: H });
    await flushing;
    expect([posts(w.f).length, await w.outbox.all()]).toEqual([1, []]);
  });

  it("theFlushSaysWhatItSendsAndWaitsOutRetryAfter", async () => {
    const w = await queuedAnswer({ timeZone: LA });
    const id = await onlyId(w);
    w.f.on("POST", ANSWER, RATE_LIMITED);
    await w.flow.flush();
    expect(w.flow.strip.get()?.text).toBe("Too many requests: wait 5 s.");
    w.f.on("POST", ANSWER, accepted(H));
    await w.clock.advance(4000);
    await w.flow.flush();
    expect(posts(w.f).length, "not before retry_after_s").toBe(2);
    await w.clock.advance(1000);
    const sent = gate(w.f, "POST", ANSWER, accepted(H));
    const flushing = w.flow.flush();
    await arrived(w.f, 3);
    expect(w.flow.strip.get()).toEqual({ text: "Sending 1, given 14:20 offline", undoable: true, tone: "neutral", target: POLL, untilMs: null, holdId: null });
    sent.open();
    await flushing;
    expect([posts(w.f).length, bodyOf(w.f, 2).answer_id, await w.outbox.all(), sending(w)]).toEqual([3, id, [], [POLL]]);
    w.flow.itemsChanged([settled(POLL, id, "recorded", RECORDED)], null);
    expect([sending(w), w.flow.strip.get()?.text]).toEqual([[], RECORDED]);
  });

  it("anAnswerUndoneOnItsWayFromTheOutboxDoesNotWaitAgain", async () => {
    const w = await queuedAnswer();
    const sent = gate(w.f, "POST", ANSWER, refuses(503, "writes_disabled", PAUSED_ON_HERA));
    const flushing = w.flow.flush();
    await arrived(w.f, 2);
    await w.flow.undo();
    sent.open();
    await flushing;
    expect([await w.outbox.all(), queued(w), sending(w), w.flow.strip.get(), posts(w.f).length]).toEqual([[], [], [], null, 2]);
  });

  // An answer John undid never goes from the outbox. When the store keeps
  // its entry, the flow remembers the answer as undone for the pairing's
  // life: a later flush sends nothing for it, and takes it out once the store
  // lets it.
  it("aQueuedAnswerJohnUndidNeverGoesFromTheOutbox", async () => {
    const w = await keeping();
    w.f.on("POST", ANSWER, { fail: true });
    expect(await w.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    w.kept.keep = true;
    await w.flow.undo();
    expect([(await w.kept.all()).length, queued(w)], "the store kept it").toEqual([1, [POLL]]);
    await w.clock.advance(3000);
    w.f.on("POST", ANSWER, accepted(H));
    await w.flow.flush();
    expect(posts(w.f).length, "the flush sends nothing for it").toBe(1);
    w.kept.keep = false;
    await w.flow.flush();
    // The answer's call was lost, so its Undo waits for a sync, its item `sending` till then.
    expect([await w.kept.all(), queued(w), posts(w.f).length, sending(w)]).toEqual([[], [], 1, [POLL]]);
  });

  it("anAnswerJohnUndidIsNotSentFromTheReview", async () => {
    const w = await keeping();
    w.f.on("POST", ANSWER, { fail: true });
    expect(await w.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    const id = await onlyId(w);
    w.kept.keep = true;
    await w.flow.undo();
    expect([(await w.kept.all()).length, queued(w)], "the store kept it").toEqual([1, [POLL]]);
    w.f.on("POST", ANSWER, accepted(H));
    w.kept.keep = false;
    expect(await w.flow.sendReviewed(id)).toEqual({ type: "refused", line: NOTHING_TO_SEND });
    expect([posts(w.f).length, await w.kept.all(), queued(w), sending(w)]).toEqual([1, [], [], [POLL]]);
  });

  // The same for an answer from the outbox that John undid on its way: its
  // entry leaves at the Undo, and when the store keeps it and the request is
  // lost, the next flush does not send it again, so that a sync showing the
  // first request held cannot have the stale Undo delete an answer sent anew.
  it("anOutboxAnswerJohnUndidOnItsWayIsNotSentAgain", async () => {
    const w = await queuedAnswer();
    const sent = gate(w.f, "POST", ANSWER, accepted(H));
    w.f.on("DELETE", holdOf(H), cancelled(H));
    const flushing = w.flow.flush();
    await arrived(w.f, 2);
    await w.flow.undo();
    expect([await w.outbox.all(), queued(w)], "the entry leaves at the Undo").toEqual([[], []]);
    sent.open();
    await flushing;
    expect([deletes(w.f), sending(w)]).toEqual([[holdOf(H)], []]);

    const g = await keeping();
    g.f.on("POST", ANSWER, { fail: true });
    expect(await g.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    const again = gate(g.f, "POST", ANSWER, { fail: true });
    g.kept.keep = true;
    const resending = g.flow.flush();
    await arrived(g.f, 2);
    await g.flow.undo();
    again.open();
    await resending;
    expect([(await g.kept.all()).length, sending(g)], "the store kept it, and the write waits for a sync").toEqual([1, [POLL]]);
    await g.clock.advance(3000);
    g.f.on("POST", ANSWER, accepted(H));
    await g.flow.flush();
    expect(posts(g.f).length, "the next flush does not send it again").toBe(2);
  });

  it("anOldAnswerGoesOnlyOnJohnsTap", async () => {
    const w = await queuedAnswer();
    const id = await onlyId(w);
    await w.clock.advance(600_000);
    await w.flow.flush();
    expect([posts(w.f).length, (await w.outbox.reading(w.clock.now())).review.map((entry) => entry.id)]).toEqual([1, [id]]);
    w.f.on("POST", ANSWER, accepted(H, { due_at: "2026-11-07T22:30:08.000Z" }));
    expect(await w.flow.sendReviewed(id)).toEqual({ type: "held", holdId: H });
    expect(bodyOf(w.f, posts(w.f).at(-1)!)).toMatchObject({ answer_id: id, outbox: true, given_at: "2026-11-07T22:20:05.000Z" });
    expect([await w.outbox.all(), queued(w), sending(w)]).toEqual([[], [], [POLL]]);
    expect(await w.flow.sendReviewed(id)).toEqual({ type: "refused", line: NOTHING_TO_SEND });
  });

  // John's Discard under `Not sent ({n}) \u00B7 Review` takes the answer out of
  // the outbox unsent, and its item is no longer queued, so that it can be
  // answered again. An answer sent from the review a moment before, still on
  // its way, stays: it may reach hera. The Swift's Discard says whether the
  // answer left; here the outbox is read.
  it("anOldAnswerJohnDiscardsNeverGoesAndItsItemCanBeAnsweredAgain", async () => {
    const w = await queuedAnswer();
    const id = await onlyId(w);
    await w.clock.advance(600_000);
    expect(queued(w)).toEqual([POLL]);
    await w.flow.discardReviewed(id);
    expect([await w.outbox.all(), queued(w), posts(w.f).length]).toEqual([[], [], 1]);
    await w.flow.discardReviewed(id);
    await w.flow.flush();
    expect(posts(w.f).length, "a discarded answer never goes").toBe(1);
    await message(w.db, "Keep it greppable.", A, w.clock.now());
    await w.flow.discardReviewed(A);
    expect((await w.outbox.all()).length, "a message is no answer").toBe(1);
    w.f.on("POST", ANSWER, accepted(H, { due_at: "2026-11-07T22:30:08.000Z" }));
    expect(await w.flow.answer(show(sample(POLL)), "2", null, "screen"), "its item can be answered again").toEqual({ type: "held", holdId: H });

    const g = await queuedAnswer();
    const other = await onlyId(g);
    await g.clock.advance(600_000);
    const sent = gate(g.f, "POST", ANSWER, accepted(H, { due_at: "2026-11-07T22:40:08.000Z" }));
    const tapped = g.flow.sendReviewed(other);
    await arrived(g.f, 2);
    await g.flow.discardReviewed(other);
    expect([await idsIn(g.outbox), queued(g)]).toEqual([[other], [POLL]]);
    sent.open();
    expect(await tapped).toEqual({ type: "held", holdId: H });
    expect([await g.outbox.all(), queued(g)]).toEqual([[], []]);
  });

  // An answer without its key, its path or its digest cannot be sent: it
  // leaves the outbox with nothing shown, so that its item is not queued for
  // ever, and the flush goes on. The record is put back without the field,
  // where the Swift removes it from the row's JSON.
  it("anAnswerEntryThatCannotBeSentLeavesTheOutbox", async () => {
    for (const field of ["key", "path", "digest"]) {
      const on = await browser(), earlier = new Outbox(on.db, DEVICE);
      on.f.on("POST", answerOf(STQ), accepted(H, { target: STQ }));
      await earlier.enqueueAnswer(show(sample(POLL)), { key: "1", condition: null, path: "screen", answerId: A, givenAt: formatWireTime(on.clock.now()), holdMs: 3000, tried: false });
      await on.clock.advance(1000);
      await earlier.enqueueAnswer(show(sample(STQ)), { key: "A", condition: null, path: "screen", answerId: newUuid(), givenAt: formatWireTime(on.clock.now()), holdMs: 6000, tried: false });
      const broken: Record<string, unknown> = { ...(await requested(on.db.transaction("outbox").objectStore("outbox").get(A)) as Record<string, unknown>) };
      delete broken[field];
      await plant(on.db, A, broken);
      const w = await world({ timeZone: LA }, on);
      expect(queued(w), field).toEqual([POLL, STQ]);
      await w.flow.flush();
      expect([posts(w.f).length, w.f.requests[0]?.path, bodyOf(w.f, 0).hold_ms], field).toEqual([1, answerOf(STQ), 6000]);
      expect([await w.outbox.all(), queued(w), sending(w)], field).toEqual([[], [], [STQ]]);
      expect(w.flow.strip.get()?.text, field).toBe("Sending A, given 14:20 offline");
    }
  });

  // The lines of three Swift tests on an answer the flush sends from the outbox.

  // A 2xx the device cannot read: the answer leaves the outbox, and waits for its receipt.
  it("aTwoHundredTheDeviceCannotReadSettlesUncertain", async () => {
    const w = await queuedAnswer();
    w.f.on("POST", ANSWER, { status: 202, json: { hold_id: 7 } });
    await w.flow.flush();
    expect([await w.outbox.all(), queued(w), sending(w), w.flow.strip.get()?.text]).toEqual([[], [], [POLL], UNCERTAIN]);
  });

  // The hold hera reports while the flush's call is out is undone once the Undo waits for a sync, and the entry leaves the outbox.
  it("aHoldReportedWhileTheCallIsOutIsUndoneOnceTheUndoWaits", async () => {
    const w = await queuedAnswer();
    const sent = gate(w.f, "POST", ANSWER, { fail: true });
    w.f.on("DELETE", holdOf(H), cancelled(H));
    const flushing = w.flow.flush();
    await arrived(w.f, 2);
    await w.flow.undo();
    heraHolds(w, POLL, String(bodyOf(w.f, 0).answer_id), H);
    sent.open();
    await flushing;
    await until(() => sending(w).length === 0);
    expect([await w.outbox.all(), queued(w), deletes(w.f)]).toEqual([[], [], [holdOf(H)]]);
  });

  // From the outbox the bar's line is `Sending {key}`, not the strip's offline line.
  it("theFlowCarriesTheBarsLineForEachItemOnItsWay", async () => {
    const w = await queuedAnswer({ timeZone: LA });
    await w.clock.advance(2000);
    const sent = gate(w.f, "POST", ANSWER, accepted(H));
    const flushing = w.flow.flush();
    await arrived(w.f, 2);
    expect([[...w.flow.marks.get().sendingLines], w.flow.strip.get()?.text]).toEqual([[[POLL, "Sending 1"]], "Sending 1, given 14:20 offline"]);
    sent.open();
    await flushing;
  });
});

describe("DeclaredPollContractTests.swift", () => {
  const ROUTINE = "ask:7a1c5e9d-2b4f-4c6a-8d0e-1f3a5b7c9d2e";
  const PAUSED_LINE = "Answers paused on conductor until you approve the refresh.";

  // A queued answer to a declared poll is in the scope of the conductor
  // path's pause, named by the refusal or not. The path is passed over for
  // the flush that met its pause, and the next flush tries it, where the
  // Swift waits for the health to report the path back. In the second half
  // the steward's answer waits behind the poll's, so that the path the
  // refusal did not name is seen to be passed over.
  it("aQueuedDeclaredAnswerWaitsWithItsPath", async () => {
    const stqPath = answerOf(STQ), askPath = answerOf(ROUTINE);
    const w = await world();
    w.knobs.offline = true;
    // The outbox sends by `given_at` and breaks a tie by a random id, so the second is given a second later.
    expect(await w.flow.answer(show(sample(STQ)), "A", null, "screen")).toEqual({ type: "queued" });
    await w.clock.advance(1000);
    expect(await w.flow.answer(show(from(DECLARED, ROUTINE)), "B", null, "screen")).toEqual({ type: "queued" });
    await w.clock.advance(1000);
    w.knobs.offline = false;

    // The steward's answer names the path paused: the poll's, on the same path, is not sent.
    w.f.on("POST", stqPath, paused("router_drift", PAUSED_LINE, { path: "conductor" }));
    await w.flow.flush();
    expect([posted(w.f, stqPath), posted(w.f, askPath)]).toEqual([1, 0]);
    w.f.on("POST", stqPath, accepted(H2, { target: STQ }));
    w.f.on("POST", askPath, accepted(H, { target: ROUTINE }));
    await w.flow.flush();
    expect([postPaths(w.f), await w.outbox.all()]).toEqual([[stqPath, stqPath, askPath], []]);

    // A refusal of the poll's own answer that names no path: its scope was the path all the same.
    const g = await world();
    g.knobs.offline = true;
    expect(await g.flow.answer(show(from(DECLARED, ROUTINE)), "B", null, "screen")).toEqual({ type: "queued" });
    await g.clock.advance(1000);
    expect(await g.flow.answer(show(sample(STQ)), "A", null, "screen")).toEqual({ type: "queued" });
    await g.clock.advance(1000);
    g.knobs.offline = false;
    g.f.on("POST", askPath, paused("router_drift", PAUSED_LINE, {}));
    await g.flow.flush();
    expect([postPaths(g.f), await targetsIn(g.outbox)]).toEqual([[askPath], [ROUTINE, STQ]]);
    g.f.on("POST", askPath, accepted(H, { target: ROUTINE }));
    g.f.on("POST", stqPath, accepted(H2, { target: STQ }));
    await g.flow.flush();
    expect([postPaths(g.f), await g.outbox.all()]).toEqual([[askPath, askPath, stqPath], []]);
  });
});

describe("the outbox's flush: this client's own", () => {
  // An entry leaves the outbox on hera's own refusal of its item or its
  // answer, and on no other's (the design, 7.5 and section 4): what a proxy
  // answers outside 2xx brings no body of C0.6's, so no code, and says
  // nothing of the item. The entry is kept, the flush ends, and the strip
  // says the answer still waits, `Queued: sends when hera answers`, never
  // `Not sent`. hera's own 404 `not_found` removes its entry, and the flush
  // goes on.
  it("aProxysAnswerNeverRemovesAnEntryFromTheOutbox", async () => {
    const twoQueued = async (): Promise<World> => {
      const w = await world();
      w.f.on("POST", ANSWER, { fail: true });
      w.f.on("POST", answerOf(STQ), { fail: true });
      expect(await w.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
      await w.clock.advance(1000);
      expect(await w.flow.answer(show(sample(STQ)), "A", null, "screen")).toEqual({ type: "queued" });
      // The steward question's Queued strip, with its Undo, has gone, which the flush's line would not replace.
      await w.clock.advance(2000);
      return w;
    };
    for (const status of [400, 404, 409, 413, 422, 502, 504]) {
      const w = await twoQueued();
      w.f.on("POST", ANSWER, { status, text: BAD_GATEWAY });
      w.f.on("POST", answerOf(STQ), accepted(H, { target: STQ }));
      await w.flow.flush();
      expect([await targetsIn(w.outbox), queued(w), sending(w), posts(w.f).length], String(status)).toEqual([[POLL, STQ], [POLL, STQ], [], 3]);
      expect(w.flow.strip.get(), String(status)).toEqual(outcome(w, QUEUED, POLL));
      // The next flush sends it again, under its id.
      w.f.on("POST", ANSWER, accepted(H2));
      await w.flow.flush();
      expect([await targetsIn(w.outbox), bodyOf(w.f, 3).answer_id], String(status)).toEqual([[], bodyOf(w.f, 0).answer_id]);
    }

    // hera's own word on the item: the entry goes, its line shows, and the flush goes on to the next.
    const w = await twoQueued();
    w.f.on("POST", ANSWER, refuses(404, "not_found", "Item not found."));
    w.f.on("POST", answerOf(STQ), accepted(H, { target: STQ }));
    await w.flow.flush();
    expect([await targetsIn(w.outbox), queued(w), sending(w), posts(w.f).length]).toEqual([[], [], [STQ], 4]);

    // From the review, John's Send of an entry a proxy answers: it still waits.
    const old = await twoQueued();
    await old.clock.advance(OUTBOX_WINDOW_MS);
    const [first] = await old.flow.review();
    old.f.on("POST", ANSWER, { status: 404, text: BAD_GATEWAY });
    expect(await old.flow.sendReviewed(first!.id)).toEqual({ type: "queued" });
    expect(await targetsIn(old.outbox)).toEqual([POLL, STQ]);
  });

  // While one tab's flush has an entry on its way it holds the lock, and a
  // second tab's flush waits, sends nothing, and reads the outbox again when
  // its turn comes.
  it("aSecondTabsFlushWaitsForTheLockAndFindsTheEntryGone", async () => {
    const on = await browser();
    const a = await world({ newId: () => A }, on), b = await world({}, on);
    a.knobs.offline = true;
    expect(await a.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    a.knobs.offline = false;
    await b.flow.refreshQueued();
    expect(queued(b)).toEqual([POLL]);
    const sent = gate(on.f, "POST", ANSWER, accepted(H));
    const first = a.flow.flush();
    await arrived(on.f, 1);
    const second = b.flow.flush();
    await settle();
    expect([on.f.requests.length, on.locks.held(LOCK_OUTBOX)]).toEqual([1, { exclusive: 1, shared: 0 }]);
    sent.open();
    await Promise.all([first, second]);
    expect([on.f.requests.length, on.locks.held(LOCK_OUTBOX), await a.outbox.all()]).toEqual([1, { exclusive: 0, shared: 0 }, []]);
    // The tab that sent it tracks it; the other only reads that it has gone.
    expect([sending(a), queued(a), sending(b), queued(b)]).toEqual([[POLL], [], [], []]);
  });

  // An answer queued at the tap in window A, which window B, live, sent
  // within the 2 s of A's Queued strip: hera holds it, and A's Undo is never
  // said undone. The entry is gone when A takes it, so the answer is one hera
  // may hold: its item is `sending`, the Undo waits, and the DELETE goes once
  // hera's frames name the hold under the answer's id.
  it("anUndoOfAQueuedAnswerAnotherWindowSentIsNeverSaidUndone", async () => {
    const on = await browser();
    const a = await world({ newId: () => A }, on), b = await world({}, on);
    a.knobs.offline = true;
    expect(await a.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    expect(a.flow.strip.get()).toEqual(queuedStrip(a, POLL));
    on.f.on("POST", ANSWER, accepted(H, { answer_id: A }));
    on.f.on("DELETE", holdOf(H), cancelled(H));
    await on.clock.advance(500);
    await b.flow.flush();
    expect([postPaths(on.f), await idsIn(a.outbox)]).toEqual([[ANSWER], []]);
    expect(await a.flow.undo()).toEqual({ type: "waiting" });
    expect([sending(a), queued(a), deletes(on.f), a.flow.strip.get()]).toEqual([[POLL], [], [], outcome(a, OFFLINE, POLL)]);
    expect(await a.flow.answer(show(sample(POLL)), "2", null, "screen"), "a second answer is refused meanwhile").toEqual({ type: "refused", line: "Sending 1" });
    heraHolds(a, POLL, A, H);
    await until(() => sending(a).length === 0);
    expect(deletes(on.f)).toEqual([holdOf(H)]);

    // The entry gone with nothing sent, as by a Discard in another window: a sync a minute on that shows no such answer lets it go, and no sooner.
    const other = await browser();
    const g = await world({ newId: () => A }, other);
    g.knobs.offline = true;
    expect(await g.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    await new Outbox(other.db, DEVICE).remove(A);
    expect(await g.flow.undo()).toEqual({ type: "waiting" });
    g.flow.itemsChanged([sample(POLL)], syncedAfter(g, 59));
    expect(sending(g)).toEqual([POLL]);
    g.flow.itemsChanged([sample(POLL)], syncedAfter(g, 60));
    expect([sending(g), other.f.requests]).toEqual([[], []]);
  });

  // The same while window B's send is still on its way: the entry is in the
  // store, with the mark B wrote before its POST, so A knows a send of it
  // was tried. A takes the entry out and treats the answer as one hera may
  // hold.
  it("anUndoOfAQueuedAnswerWhileAnotherWindowSendsItIsNeverSaidUndone", async () => {
    const on = await browser();
    const a = await world({ newId: () => A }, on), b = await world({}, on);
    a.knobs.offline = true;
    expect(await a.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    const sent = gate(on.f, "POST", ANSWER, accepted(H, { answer_id: A }));
    on.f.on("DELETE", holdOf(H), cancelled(H));
    await on.clock.advance(500);
    const flushing = b.flow.flush();
    await arrived(on.f, 1);
    expect([await idsIn(a.outbox), on.locks.held(LOCK_OUTBOX)]).toEqual([[A], { exclusive: 1, shared: 0 }]);
    expect(await a.flow.undo()).toEqual({ type: "waiting" });
    expect([await idsIn(a.outbox), sending(a), queued(a), deletes(on.f)]).toEqual([[], [POLL], [], []]);
    sent.open();
    await flushing;
    heraHolds(a, POLL, A, H);
    await until(() => sending(a).length === 0);
    expect(deletes(on.f)).toEqual([holdOf(H)]);
  });

  // The residual round's C6 (a). The write that stands for an answer queued
  // at the tap is kept through the 2 s of its Queued strip though this window
  // has read the outbox meanwhile and found its entry gone, another window
  // having sent it: were it let go then, the strip would clear, the Undo
  // would find nothing, no DELETE would go, and hera would type the answer.
  // The reading is a review's, or simply another offline tap in this window.
  it("aQueuedWriteWhoseEntryHasGoneIsKeptThroughItsStripSoThatItsUndoReachesHera", async () => {
    const on = await browser();
    const a = await world({ newId: () => A }, on), b = await world({}, on);
    a.knobs.offline = true;
    expect(await a.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    const tapped = queuedStrip(a, POLL);
    on.f.on("POST", ANSWER, accepted(H, { answer_id: A }));
    on.f.on("DELETE", holdOf(H), cancelled(H));
    await on.clock.advance(500);
    await b.flow.flush();
    await a.flow.refreshQueued();
    expect([await idsIn(a.outbox), queued(a), a.flow.strip.get()]).toEqual([[], [], tapped]);
    expect(await a.flow.undo()).toEqual({ type: "waiting" });
    heraHolds(a, POLL, A, H);
    await until(() => deletes(on.f).length === 1);
    expect([deletes(on.f), sending(a)]).toEqual([[holdOf(H)], []]);
    // Past its strip's 2 s such a write is let go at the next reading: nothing would settle it.
    const late = await browser();
    const g = await world({ newId: () => A }, late), h = await world({}, late);
    g.knobs.offline = true;
    expect(await g.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    late.f.on("POST", ANSWER, accepted(H, { answer_id: A }));
    await h.flow.flush();
    await late.clock.advance(2000);
    await g.flow.refreshQueued();
    expect([await g.flow.undo(), deletes(late.f)]).toEqual([{ type: "nothing" }, []]);
  });

  // The same reading through another offline tap in the window, on another
  // item: the Undo takes the newer answer back, undone, and the next Undo,
  // still inside the first answer's 2 s, finds its write and reaches hera.
  it("anotherOfflineTapInsideTheStripsTimeLosesNoUndoOfTheFirst", async () => {
    const on = await browser();
    const fresh = [A, B];
    const a = await world({ newId: () => fresh.shift() ?? newUuid() }, on), b = await world({}, on);
    a.knobs.offline = true;
    expect(await a.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    on.f.on("POST", ANSWER, accepted(H, { answer_id: A }));
    on.f.on("DELETE", holdOf(H), cancelled(H));
    await on.clock.advance(500);
    await b.flow.flush();
    expect(await a.flow.answer(show(sample(MENU)), "1", null, "screen")).toEqual({ type: "queued" });
    expect(a.flow.strip.get()).toEqual(queuedStrip(a, MENU));
    expect(await a.flow.undo()).toEqual({ type: "undone" });
    expect(await a.flow.undo()).toEqual({ type: "waiting" });
    heraHolds(a, POLL, A, H);
    await until(() => deletes(on.f).length === 1);
    expect([deletes(on.f), postPaths(on.f), await a.outbox.all()]).toEqual([[holdOf(H)], [ANSWER], []]);
  });

  // Window B's send of the entry was lost before John's Undo in window A: the
  // entry is still in the store and the lock is free again, but hera may
  // have taken the answer. The entry carries the mark B wrote before its
  // POST, so A's Undo is never said undone: the entry leaves, the item is
  // `sending`, and the DELETE goes once hera's frames name the hold under the
  // answer's id. No window sends the answer again.
  it("anUndoOfAQueuedAnswerWhoseSendAnotherWindowLostIsNeverSaidUndone", async () => {
    const on = await browser();
    const a = await world({ newId: () => A }, on), b = await world({}, on);
    a.knobs.offline = true;
    expect(await a.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    on.f.on("POST", ANSWER, { fail: true });
    on.f.on("DELETE", holdOf(H), cancelled(H));
    await on.clock.advance(500);
    await b.flow.flush();
    expect([postPaths(on.f), await idsIn(a.outbox), on.locks.held(LOCK_OUTBOX)]).toEqual([[ANSWER], [A], { exclusive: 0, shared: 0 }]);
    expect(await a.flow.undo()).toEqual({ type: "waiting" });
    expect([await idsIn(a.outbox), sending(a), queued(a), deletes(on.f), a.flow.strip.get()]).toEqual([[], [POLL], [], [], outcome(a, OFFLINE, POLL)]);
    heraHolds(a, POLL, A, H);
    await until(() => sending(a).length === 0);
    expect(deletes(on.f)).toEqual([holdOf(H)]);
    on.f.on("POST", ANSWER, accepted(H2));
    await Promise.all([a.flow.flush(), b.flow.flush()]);
    expect(postPaths(on.f)).toEqual([ANSWER]);
  });

  // The lock `outbox` is held by window B's flush of ANOTHER entry, the
  // steward's question's, when John undoes the poll's answer in window A. No
  // send of the poll's entry was tried, and none will be: the Undo takes it
  // out at the tap and says undone, without waiting for the flush, which
  // then finds it gone and sends nothing for it.
  it("anUndoOfAQueuedAnswerIsUndoneWhileAFlushOfAnotherEntryHoldsTheLock", async () => {
    const on = await browser();
    const a = await world({}, on), b = await world({}, on);
    a.knobs.offline = true;
    expect(await a.flow.answer(show(sample(STQ)), "A", null, "screen")).toEqual({ type: "queued" });
    // The steward question's Queued strip, and its Undo, are over.
    await on.clock.advance(3000);
    expect(await a.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    const sent = gate(on.f, "POST", answerOf(STQ), accepted(H, { target: STQ }));
    on.f.on("POST", ANSWER, accepted(H2));
    const flushing = b.flow.flush();
    await arrived(on.f, 1);
    expect([postPaths(on.f), on.locks.held(LOCK_OUTBOX)]).toEqual([[answerOf(STQ)], { exclusive: 1, shared: 0 }]);
    expect(await a.flow.undo()).toEqual({ type: "undone" });
    expect([await targetsIn(a.outbox), sending(a), a.flow.strip.get(), on.locks.held(LOCK_OUTBOX)]).toEqual([[STQ], [], null, { exclusive: 1, shared: 0 }]);
    sent.open();
    await flushing;
    await a.flow.refreshQueued();
    expect([postPaths(on.f), deletes(on.f), await a.outbox.all(), queued(a), sending(a)]).toEqual([[answerOf(STQ)], [], [], [], []]);
  });

  // The mark and the taking are the store's own transactions, one after the
  // other. Window B's flush has read the entry and is about to mark it when
  // John's Undo in window A takes it out, unmarked: A says undone, so B must
  // not send it. B's mark finds the entry gone, and no POST is made.
  it("anEntryTakenBackBeforeItsSendIsMarkedIsNotSent", async () => {
    const on = await browser(), marking = new MarkingOutbox(on.db, DEVICE);
    const a = await world({ newId: () => A }, on), b = await world({ outbox: marking }, on);
    a.knobs.offline = true;
    expect(await a.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    let open: () => void = () => {};
    marking.gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    on.f.on("POST", ANSWER, accepted(H, { answer_id: A }));
    const flushing = b.flow.flush();
    await until(() => marking.asked === 1);
    expect([sending(b), b.flow.strip.get()?.text]).toEqual([[POLL], "Sending 1, given 22:20 offline"]);
    expect(await a.flow.undo()).toEqual({ type: "undone" });
    open();
    await flushing;
    expect([on.f.requests, await recordsIn(on.db), sending(b), queued(b), b.flow.strip.get(), sending(a), queued(a)]).toEqual([[], [], [], [], null, [], []]);
  });

  // A send whose mark the store cannot write is not made: without the mark,
  // an Undo in another window would say undone of an answer on its way. The
  // entry is kept and still waits, which the strip says, and the flush ends
  // there; from the review, John's Send says the same. Once the store
  // writes, the entry goes, under its id.
  it("aSendWhoseMarkCannotBeWrittenIsNotMade", async () => {
    const on = await browser(), marking = new MarkingOutbox(on.db, DEVICE);
    const fresh = [A, B];
    const w = await world({ outbox: marking, newId: () => fresh.shift() ?? newUuid() }, on);
    w.knobs.offline = true;
    expect(await w.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    await w.clock.advance(1000);
    expect(await w.flow.answer(show(sample(STQ)), "A", null, "screen")).toEqual({ type: "queued" });
    // The steward question's Queued strip, with its Undo, has gone, which the flush's line would not replace.
    await w.clock.advance(2000);
    w.knobs.offline = false;
    w.f.on("POST", ANSWER, accepted(H, { answer_id: A }));
    w.f.on("POST", answerOf(STQ), accepted(H2, { target: STQ }));
    marking.fail = true;
    await w.flow.flush();
    expect([w.f.requests, await targetsIn(w.outbox), queued(w), sending(w), marking.asked]).toEqual([[], [POLL, STQ], [POLL, STQ], [], 1]);
    expect(w.flow.strip.get()).toEqual(outcome(w, QUEUED, POLL));
    expect(await w.flow.sendReviewed(A)).toEqual({ type: "queued" });
    expect([w.f.requests, await targetsIn(w.outbox)]).toEqual([[], [POLL, STQ]]);
    marking.fail = false;
    await w.flow.flush();
    expect([postPaths(w.f), bodyOf(w.f, 0).answer_id, await w.outbox.all()]).toEqual([[ANSWER, answerOf(STQ)], A, []]);
  });

  // John's Undo while the mark of an entry's send is being written, its
  // strip already reading that it is on its way: the POST is not made, though
  // the store holds the mark, the entry leaves the outbox, and the item is
  // neither `sending` nor queued.
  it("anUndoWhileTheMarkIsWrittenStopsTheSend", async () => {
    const on = await browser(), marking = new MarkingOutbox(on.db, DEVICE);
    const w = await world({ outbox: marking, newId: () => A }, on);
    w.knobs.offline = true;
    expect(await w.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    w.knobs.offline = false;
    let open: () => void = () => {};
    marking.written = new Promise<void>((resolve) => {
      open = resolve;
    });
    w.f.on("POST", ANSWER, accepted(H, { answer_id: A }));
    const flushing = w.flow.flush();
    await until(() => marking.answered === 1);
    expect((await recordsIn(w.db)).map((record) => (record as { tried?: unknown }).tried)).toEqual([true]);
    expect(w.flow.strip.get()).toMatchObject({ text: "Sending 1, given 22:20 offline", undoable: true });
    expect(await w.flow.undo()).toEqual({ type: "waiting" });
    open();
    await flushing;
    expect([w.f.requests, await recordsIn(w.db), sending(w), queued(w), w.flow.strip.get()]).toEqual([[], [], [], [], null]);
    marking.written = null;
    await w.flow.flush();
    expect(w.f.requests).toEqual([]);
  });

  // With the entry there and no send of it tried, nobody sent it and nobody
  // will: undone. The Undo asks for no lock.
  it("anUndoOfAQueuedAnswerNoSendWasTriedOfIsUndone", async () => {
    const on = await browser();
    const a = await world({ newId: () => A }, on), b = await world({}, on);
    a.knobs.offline = true;
    expect(await a.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    expect(await a.flow.undo()).toEqual({ type: "undone" });
    expect([await idsIn(a.outbox), sending(a), queued(a), a.flow.strip.get(), on.locks.held(LOCK_OUTBOX)]).toEqual([[], [], [], null, { exclusive: 0, shared: 0 }]);
    on.f.on("POST", ANSWER, accepted(H));
    await b.flow.flush();
    expect(on.f.requests).toEqual([]);
  });

  // A window still on a pairing that another window replaced closes its
  // session only at its next sync, and an answer John taps there meanwhile
  // lands in the store the new pairing owns (the design, 7.5: a new pairing
  // empties the outbox). The entry carries the device it was given under: the
  // new device's flow never lists it, sends it by a flush or from the review,
  // or counts it, and the next start of a session takes it out, with a
  // record that names no device at all.
  it("anEntryOfAnotherDeviceIsNeverSentAndGoesAtTheNextStart", async () => {
    const NEXT = "aaaaaaaaaaaa";
    const on = await browser();
    const next: Browser = { ...on, identity: { ...on.identity, deviceId: NEXT } };
    const b = await world({ deviceId: NEXT }, next);                                    // the new pairing's window, started first
    const a = await world({ newId: () => A }, on);                                      // the old pairing's, not yet closed
    a.knobs.offline = true;
    expect(await a.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    const whole: OutboxEntry = { id: B, kind: "answer", target: MENU, key: "1", condition: null, path: "screen", digest: "0".repeat(64), text: null,
      title: "clio-menu", run: "blocking", given_at: formatWireTime(on.clock.now()), hold_ms: 3000, shown_message_id: null };
    await plant(on.db, B, whole);                                                       // a whole entry that names no device
    on.f.on("POST", ANSWER, accepted(H));
    on.f.on("POST", answerOf(MENU), accepted(H2, { target: MENU }));
    await b.flow.flush();
    expect([on.f.requests, queued(b), (await recordsIn(on.db)).length]).toEqual([[], [], 2]);
    await on.clock.advance(OUTBOX_WINDOW_MS);
    expect([await b.flow.review(), b.flow.marks.get().notSent]).toEqual([[], { blocking: 0, rest: 0 }]);
    expect([await b.flow.sendReviewed(A), await b.flow.sendReviewed(B)]).toEqual([{ type: "refused", line: NOTHING_TO_SEND }, { type: "refused", line: NOTHING_TO_SEND }]);
    expect(on.f.requests).toEqual([]);
    // The old window follows the key at its next sync: its session closes, and one starts for the new device.
    a.flow.close();
    const c = await world({ deviceId: NEXT }, next);
    expect([await recordsIn(on.db), queued(c), on.f.requests]).toEqual([[], [], []]);
  });

  // The item of each answer that waits in the outbox is one the flow must be
  // shown at each sync (`itemsToWatch`), though no write makes it `sending`:
  // a hold alone is no answer's, so the item's frame, which names the hold
  // under the answer's id, is what tells a lost answer under the Queued strip
  // that hera holds it. Shown that frame, the answer keeps the hold, and its
  // Undo's DELETE goes at once.
  it("theItemOfAnAnswerInTheOutboxIsShownToTheFlow", async () => {
    const w = await world();
    expect([...w.flow.itemsToWatch]).toEqual([]);
    w.knobs.offline = true;
    expect(await w.flow.answer(show(sample(STQ)), "A", null, "screen")).toEqual({ type: "queued" });
    expect([...w.flow.itemsToWatch]).toEqual([STQ]);
    w.knobs.offline = false;
    w.f.on("POST", ANSWER, { fail: true });
    w.f.on("DELETE", holdOf(H), cancelled(H));
    expect(await w.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    expect([sending(w), [...w.flow.itemsToWatch].sort()]).toEqual([[], [POLL, STQ].sort()]);
    heraHolds(w, POLL, String(bodyOf(w.f, 0).answer_id), H);
    expect(await w.flow.undo()).toEqual({ type: "waiting" });
    await until(() => sending(w).length === 0);
    expect(deletes(w.f)).toEqual([holdOf(H)]);
    await w.flow.discardReviewed((await onlyId(w)));
    expect([...w.flow.itemsToWatch]).toEqual([]);
  });

  // An answer waits in the outbox under the title its asker had when John
  // gave it. A sync then shows the item as a Positron item: the title is
  // text the store may not hold (C1.6; the design, 7.3), so the entry's
  // title is rewritten to the item's id, in the store and in what the review
  // lists. The answer itself still waits, and a personal item's entry is
  // left as it is.
  it("anOutboxEntrysTitleGoesWhenItsItemTurnsPositron", async () => {
    const w = await world({ newId: () => A });
    w.knobs.offline = true;
    expect(await w.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    expect((await recordsIn(w.db)).map((record) => (record as { title: string }).title)).toEqual(["ares-pipeline"]);
    w.flow.itemsChanged([sample(POLL)], null);
    await w.flow.refreshQueued();
    expect((await w.outbox.all()).map((entry) => entry.title), "a personal item's title stays").toEqual(["ares-pipeline"]);
    w.flow.itemsChanged([withheldForm(sample(POLL, { positron: true }))], null);
    await w.flow.refreshQueued();
    expect(JSON.stringify(await recordsIn(w.db))).not.toContain("ares-pipeline");
    await w.clock.advance(OUTBOX_WINDOW_MS);
    expect([(await w.flow.review()).map((entry) => [entry.id, entry.title]), queued(w)]).toEqual([[[A, POLL]], [POLL]]);
  });

  // An offline tap on an item whose answer another window has put into the
  // outbox since this window last read it: the outbox takes one answer to an
  // item, and the tap is refused with the line of the answer that waits,
  // `Queued: sends when hera answers`, or its line under the review once it
  // is 600 s old, as a second answer is refused wherever this window knew of
  // the first. C11.1's `risky_outbox` line is a risky, a protected or a
  // Positron answer's, and is not said of a routine one.
  it("anOfflineTapOnAnItemAnotherWindowQueuedSaysWhatWaits", async () => {
    const on = await browser();
    const a = await world({}, on), b = await world({}, on);
    a.knobs.offline = true;
    b.knobs.offline = true;
    expect(await b.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    expect(queued(a), "this window has not read the outbox since").toEqual([]);
    expect(await a.flow.answer(show(sample(POLL)), "2", null, "screen")).toEqual({ type: "refused", line: QUEUED });
    expect([a.flow.strip.get(), queued(a), (await a.outbox.all()).map((entry) => entry.key)]).toEqual([outcome(a, QUEUED, POLL), [POLL], ["1"]]);

    const later = await browser();
    const g = await world({}, later), h = await world({}, later);
    g.knobs.offline = true;
    h.knobs.offline = true;
    expect(await h.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    await later.clock.advance(OUTBOX_WINDOW_MS);
    expect(await g.flow.answer(show(sample(POLL)), "2", null, "screen")).toEqual({ type: "refused", line: "Answer 1, given 22:20 offline" });
    expect([g.flow.strip.get(), (await g.outbox.all()).map((entry) => entry.key)]).toEqual([outcome(g, "Answer 1, given 22:20 offline", POLL), ["1"]]);
  });

  // A tab whose turn comes second sends what the first could not, under the same answer id.
  it("theTabWhoseTurnComesSecondSendsWhatTheFirstCouldNot", async () => {
    const on = await browser();
    const a = await world({ newId: () => A }, on), b = await world({}, on);
    a.knobs.offline = true;
    await a.flow.answer(show(sample(POLL)), "1", null, "screen");
    a.knobs.offline = false;
    let asked = 0;
    on.f.on("POST", ANSWER, () => {
      asked += 1;
      return asked === 1 ? { fail: true } : accepted(H);
    });
    await Promise.all([a.flow.flush(), b.flow.flush()]);
    expect(posts(on.f).map((i) => [bodyOf(on.f, i).answer_id, bodyOf(on.f, i).outbox])).toEqual([[A, true], [A, true]]);
    expect([await a.outbox.all(), sending(b)]).toEqual([[], [POLL]]);
    await a.flow.refreshQueued();
    expect(queued(a)).toEqual([]);
  });

  // The flush reads each entry again before it sends it: one that left the
  // outbox while an earlier entry was on its way, here by John's Discard, is
  // passed over.
  it("anEntryThatLeftWhileTheFlushWasUnderWayIsNotSent", async () => {
    const w = await world();
    w.knobs.offline = true;
    await w.flow.answer(show(sample(POLL)), "1", null, "screen");
    await w.clock.advance(1000);
    await w.flow.answer(show(sample(STQ)), "A", null, "screen");
    w.knobs.offline = false;
    const [, later] = await idsIn(w.outbox);
    const sent = gate(w.f, "POST", ANSWER, accepted(H));
    w.f.on("POST", answerOf(STQ), accepted(H2, { target: STQ }));
    const flushing = w.flow.flush();
    await arrived(w.f, 1);
    await w.flow.discardReviewed(later!);
    sent.open();
    await flushing;
    expect([postPaths(w.f), await w.outbox.all(), sending(w), queued(w)]).toEqual([[ANSWER], [], [POLL], []]);
  });

  // The 600 s are judged again for each entry as the flush reads it again,
  // not once for the flush: an entry that was due when the flush began, and
  // is 600 s old once an earlier entry's slow call is back, does not go by
  // itself. It is left in the outbox for John's review.
  it("anEntryNoLongerDueWhenItsTurnComesWaitsForTheReview", async () => {
    const w = await world();
    w.knobs.offline = true;
    expect(await w.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    await w.clock.advance(5_000);
    expect(await w.flow.answer(show(sample(MENU)), "1", null, "screen")).toEqual({ type: "queued" });
    w.knobs.offline = false;
    await w.clock.advance(594_000);                                                     // the poll's answer is 599 s old, the menu's 594 s
    expect((await w.outbox.due(w.clock.now())).map((entry) => entry.target)).toEqual([POLL, MENU]);
    w.f.on("POST", ANSWER, async () => {
      await w.clock.advance(10_000);                                                    // hera takes 10 s over the first
      return accepted(H);
    });
    w.f.on("POST", answerOf(MENU), accepted(H2, { target: MENU }));
    await w.flow.flush();
    expect([postPaths(w.f), await targetsIn(w.outbox)], "the menu's answer, 604 s old at its turn, is not sent").toEqual([[ANSWER], [MENU]]);
    expect([(await w.flow.review()).map((entry) => entry.target), w.flow.marks.get().notSent, queued(w)]).toEqual([[MENU], { blocking: 1, rest: 0 }, [MENU]]);
  });

  // A lost answer under the Queued strip keeps the hold hera reported while
  // its call was out, and the write a flush sends it again by takes that hold
  // over: when John undoes the replay and its call is lost too, the Undo's
  // DELETE goes at once, to that hold.
  it("theHoldReportedForALostCallIsUndoneWhenItsReplayIsUndone", async () => {
    const w = await world();
    const first = gate(w.f, "POST", ANSWER, { fail: true });
    w.f.on("DELETE", holdOf(H), cancelled(H));
    const answering = w.flow.answer(show(sample(POLL)), "1", null, "screen");
    await arrived(w.f, 1);
    heraHolds(w, POLL, String(bodyOf(w.f, 0).answer_id), H);
    first.open();
    expect(await answering).toEqual({ type: "queued" });
    const again = gate(w.f, "POST", ANSWER, { fail: true });
    const flushing = w.flow.flush();
    await arrived(w.f, 2);
    await w.flow.undo();
    again.open();
    await flushing;
    await settle();
    expect([deletes(w.f), sending(w), queued(w), await w.outbox.all()]).toEqual([[holdOf(H)], [], [], []]);
  });

  // An entry goes as it was kept: its condition, its path and the hold of its tap, whatever the setting is when it goes.
  it("anEntryGoesWithTheConditionThePathAndTheHoldOfItsTap", async () => {
    const w = await world({ newId: () => A });
    w.knobs.offline = true;
    w.knobs.holdMs = 5000;
    expect(await w.flow.answer(show(sample(STQ)), "A", "only the first table", "keyboard")).toEqual({ type: "queued" });
    w.knobs.offline = false;
    w.knobs.holdMs = 1000;
    await w.clock.advance(7000);
    w.f.on("POST", answerOf(STQ), accepted(H, { target: STQ }));
    await w.flow.flush();
    expect(bodyOf(w.f, 0)).toMatchObject({ answer_id: A, choice: "A", condition: "only the first table", given_at: "2026-11-07T22:20:05.000Z", hold_ms: 5000,
      outbox: true, path: "keyboard" });
    expect(w.f.requests[0]?.headers["signature-input"]).toContain("created=" + String((T0 + 7000) / 1000));   // signed when it is sent
  });

  // hera took an answer whose entry the store then keeps: the answer is on
  // its way, so no flush sends its entry again, and Send in the review is
  // refused with the answer's line.
  it("anEntryTheStoreKeepsAfterIts202IsNotSentAgain", async () => {
    const w = await keeping({ newId: () => A });
    w.knobs.offline = true;
    await w.flow.answer(show(sample(POLL)), "1", null, "screen");
    w.knobs.offline = false;
    await w.clock.advance(2000);
    w.kept.keep = true;
    w.f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    await w.flow.flush();
    expect([await idsIn(w.kept), sending(w), queued(w), posts(w.f).length]).toEqual([[A], [POLL], [POLL], 1]);
    await w.flow.flush();
    expect(posts(w.f).length).toBe(1);
    expect(await w.flow.sendReviewed(A)).toEqual({ type: "refused", line: POLL_LINE });
    expect(posts(w.f).length).toBe(1);
  });

  // An entry whose request cannot be built was never sent: it is kept, the
  // flush goes on to the next, and Send in the review says to answer in the
  // pane; John's Discard takes it out.
  it("anEntryWhoseRequestCannotBeBuiltIsKeptAndTheFlushGoesOn", async () => {
    const on = await browser(), earlier = new Outbox(on.db, DEVICE);
    const unbuilt: OutboxEntry = { id: A, kind: "answer", target: "no such family", key: "1", condition: null, path: "screen", digest: "0".repeat(64), text: null,
      title: "ares-pipeline", run: "blocking", given_at: formatWireTime(on.clock.now()), hold_ms: 3000, shown_message_id: null };
    await plant(on.db, A, { ...unbuilt, device_id: DEVICE });
    await on.clock.advance(1000);
    await earlier.enqueueAnswer(show(sample(STQ)), { key: "A", condition: null, path: "screen", answerId: B, givenAt: formatWireTime(on.clock.now()), holdMs: 3000, tried: false });
    const w = await world({}, on);
    await w.clock.advance(2000);
    w.f.on("POST", answerOf(STQ), accepted(H, { target: STQ }));
    await w.flow.flush();
    expect([postPaths(w.f), await idsIn(w.outbox), sending(w)]).toEqual([[answerOf(STQ)], [A], [STQ]]);
    expect(await w.flow.sendReviewed(A)).toEqual({ type: "refused", line: "Answer at the terminal." });
    expect([posts(w.f).length, await idsIn(w.outbox)]).toEqual([1, [A]]);
    await w.flow.discardReviewed(A);
    expect([await w.outbox.all(), queued(w)]).toEqual([[], []]);
  });

  // The flow learns an item's host and session at the tap. Of an entry an
  // earlier visit left it knows neither, so each such entry is tried by
  // itself: hera refuses each for its own target, each is kept, and the flush
  // goes on.
  it("anEntryOfAnEarlierVisitIsInNoHostsScope", async () => {
    const on = await browser(), earlier = new Outbox(on.db, DEVICE);
    const targets: [Item, string][] = [[sample(MENU), "1"], [askedBy(STQ, { host: "clio" }), "A"], [sample(POLL), "1"]];
    for (const [target, key] of targets) {
      await earlier.enqueueAnswer(show(target), { key, condition: null, path: "screen", answerId: newUuid(), givenAt: formatWireTime(on.clock.now()), holdMs: 3000, tried: false });
      await on.clock.advance(1000);
    }
    const w = await world({}, on);
    w.f.on("POST", answerOf(MENU), paused("host_unreachable", CLIO_UNREACHABLE, { host: "clio" }));
    w.f.on("POST", answerOf(STQ), paused("host_unreachable", CLIO_UNREACHABLE, { host: "clio" }));
    w.f.on("POST", ANSWER, accepted(H));
    await w.flow.flush();
    expect([postPaths(w.f), await targetsIn(w.outbox)]).toEqual([[answerOf(MENU), answerOf(STQ), ANSWER], [MENU, STQ]]);
  });

  // The review lists the answers that wait for John, oldest first, as the
  // marks count them: no answer that still goes by itself, and no message.
  it("theReviewListsTheOldAnswersOldestFirst", async () => {
    const on = await browser(), earlier = new Outbox(on.db, DEVICE), now = on.clock.now();
    await earlier.enqueueAnswer(show(sample(STQ)), { key: "A", condition: null, path: "screen", answerId: B, givenAt: formatWireTime(now - 650_000), holdMs: 3000, tried: false });
    await earlier.enqueueAnswer(show(sample(POLL)), { key: "1", condition: null, path: "screen", answerId: A, givenAt: formatWireTime(now - 700_000), holdMs: 3000, tried: false });
    await earlier.enqueueAnswer(show(sample(MENU)), { key: "1", condition: null, path: "screen", answerId: H3, givenAt: formatWireTime(now - 60_000), holdMs: 3000, tried: false });
    await message(on.db, "an old message", H2, now - 700_000);
    const w = await world({}, on);
    expect((await w.flow.review()).map((entry) => entry.id)).toEqual([A, B]);
    expect([[...w.flow.marks.get().reviewLines], w.flow.marks.get().notSent]).toEqual([[[POLL, "Answer 1, given 22:08 offline"], [STQ, "Answer A, given 22:09 offline"]],
      { blocking: 2, rest: 0 }]);
    // What another tab took out since is gone from the next reading.
    await earlier.remove(A);
    expect((await w.flow.review()).map((entry) => entry.id)).toEqual([B]);
    expect(w.flow.marks.get().notSent).toEqual({ blocking: 1, rest: 0 });
  });

  // A closed flow sends and keeps nothing: no flush, no send from the
  // review, no discard; and a flush whose call is out when the pairing ends
  // drops what comes back and leaves the entry to the pairing's end.
  it("aClosedFlowFlushesNothing", async () => {
    const w = await queuedAnswer();
    const id = await onlyId(w);
    const sent = gate(w.f, "POST", ANSWER, accepted(H));
    const flushing = w.flow.flush();
    await arrived(w.f, 2);
    w.flow.close();
    sent.open();
    await flushing;
    expect([sending(w), queued(w), w.flow.strip.get(), await idsIn(w.outbox)]).toEqual([[], [], null, [id]]);
    await w.flow.flush();
    expect(await w.flow.sendReviewed(id)).toEqual({ type: "refused", line: "This device was revoked." });
    await w.flow.discardReviewed(id);
    expect([posts(w.f).length, await idsIn(w.outbox), await w.flow.review(), w.locks.held(LOCK_OUTBOX)]).toEqual([2, [id], [], { exclusive: 0, shared: 0 }]);
  });

  // Every window of the browser is this device, and a hold names no answer
  // id (the design, 7.8; C2.3): a hold alone is never taken for an answer.
  // Window A's answer is lost and its Undo waits for a sync; John then
  // answers the item again in window B, which hera holds. The frames reach
  // both windows as hera sends them, the hold's and then the item's, each a
  // change of its own: A's waiting Undo sends no DELETE for B's hold, at
  // once or ten minutes on, and A lets its own answer go once a sync served a
  // minute after its request shows the item under B's answer.
  it("aWaitingUndoNeverCancelsAnotherWindowsAnswerToTheItem", async () => {
    const on = await browser();
    const a = await world({}, on), b = await world({}, on);
    on.f.on("POST", ANSWER, { fail: true });
    expect(await a.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    expect(await a.flow.undo()).toEqual({ type: "waiting" });
    on.f.on("POST", ANSWER, accepted(H2));
    on.f.on("DELETE", holdOf(H2), cancelled(H2));
    expect(await b.flow.answer(show(sample(POLL)), "2", null, "screen")).toEqual({ type: "held", holdId: H2 });
    const [first, second] = posts(on.f).map((i) => String(bodyOf(on.f, i).answer_id));
    expect(second).not.toBe(first);
    const frames = (): void => {
      for (const w of [b, a]) {
        w.flow.holdsChanged([hold(w, H2, POLL, "held")], null);
        w.flow.itemsChanged([heldAnswer(w, POLL, second!, H2)], null);
      }
    };
    frames();
    await settle();
    expect([deletes(on.f), sending(a), sending(b), b.flow.strip.get()?.holdId]).toEqual([[], [POLL], [POLL], H2]);
    await on.clock.advance(600_000);
    frames();
    await settle();
    expect([deletes(on.f), sending(a)], "no head sync has come on the live stream, and the stale Undo is still not the other answer's").toEqual([[], [POLL]]);
    a.flow.itemsChanged([settled(POLL, second!, "recorded", RECORDED)], syncedAfter(a, 0));
    a.flow.holdsChanged([], syncedAfter(a, 0));
    expect([deletes(on.f), sending(a)]).toEqual([[], []]);
  });

  // The same with no Undo waiting: a lost answer that may not wait does not
  // adopt the hold of the answer John then gave in another window. An Undo in
  // the first window therefore has no hold to name, and the first answer is
  // let go, its item no longer `sending`, once a sync a minute on shows the
  // item under the other answer.
  it("aLostAnswerNeverAdoptsAnotherWindowsHold", async () => {
    const on = await browser();
    const a = await world({}, on), b = await world({}, on);
    on.f.on("POST", answerOf(YESNO), { fail: true });
    expect(await a.flow.answer(show(sample(YESNO)), "1", null, "screen")).toEqual({ type: "uncertain", line: UNCERTAIN });
    on.f.on("POST", answerOf(YESNO), accepted(H2, { target: YESNO }));
    on.f.on("DELETE", holdOf(H2), cancelled(H2, YESNO));
    expect(await b.flow.answer(show(sample(YESNO)), "2", null, "screen")).toEqual({ type: "held", holdId: H2 });
    // The first window's answer was tried twice (the flow's `again`): the other window's is the browser's third POST.
    const second = String(bodyOf(on.f, posts(on.f)[2]!).answer_id);
    a.flow.holdsChanged([hold(a, H2, YESNO, "held")], null);
    expect(await a.flow.undo(), "the hold is not its own: its Undo waits for a sync").toEqual({ type: "waiting" });
    a.flow.itemsChanged([heldAnswer(a, YESNO, second, H2)], null);
    a.flow.holdsChanged([hold(a, H2, YESNO, "applied")], null);
    await settle();
    expect([deletes(on.f), sending(a)]).toEqual([[], [YESNO]]);
    a.flow.itemsChanged([settled(YESNO, second, "recorded", RECORDED)], syncedAfter(a, 60));
    a.flow.holdsChanged([], syncedAfter(a, 60));
    expect([deletes(on.f), sending(a)]).toEqual([[], []]);
  });

  // The flush's 202 names the hold its strip's Undo undoes, as a tap's does.
  it("anAnswerSentFromTheOutboxIsUndoneInItsHold", async () => {
    const w = await world({ newId: () => A });
    w.knobs.offline = true;
    await w.flow.answer(show(sample(POLL)), "1", null, "screen");
    w.knobs.offline = false;
    await w.clock.advance(2000);
    w.f.on("POST", ANSWER, { status: 202, json: { ...ACCEPTED, due_at: "2026-11-07T22:20:10.000Z" } });
    w.f.on("DELETE", holdOf(H), cancelled(H));
    await w.flow.flush();
    expect(w.flow.strip.get()).toEqual({ text: POLL_LINE, undoable: true, tone: "neutral", target: POLL, untilMs: T0 + 5000, holdId: H });
    expect(await w.flow.undo()).toEqual({ type: "undone" });
    expect([deletes(w.f), sending(w), queued(w), w.flow.strip.get()]).toEqual([[holdOf(H)], [], [], null]);
  });
});
