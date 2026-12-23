// The flow's part in a chat (the design, 7.5, 7.7 point 4; C2.3, C3.4, C1.6):
// a hold the flow tracks for a write it did not send, a chat's Done for now,
// text put back, and a waiting message sent with the value its entry kept.
// Groups of tests, each named for where its tests come from.
//
// The first is the plan's own cases. The others are named for Swift files:
// an item is the item of that id as the sample of that name serves it; a
// moment is a number of milliseconds; the connection is a boolean; and
// hera's answers are scripted.
//
// How the cases stand:
// - What a message names is the tap's value, which only the record of what
//   the chat's list drew makes (7.7 point 2): a test enters a message with
//   the tap of a list that drew the messages it names, `tapOf`.
// - An open chat is its composer, registered with `chatOpened`, which takes
//   every text handed to it, with the line and with the id of a message that
//   came back out of the outbox, so that a send of the same text under that
//   id is a replay to hera (the pre-flight's D3).
// - The flow asks `heldAsPositron`, which the session answers, and is handed
//   the entries the cache's write removed (`messagesTurnedPositron`), as the
//   session hands them after each write. The tests answer the first from a
//   set and from the cache, and hand the second from the cache's
//   `takeTurnedPositron`.
// - A message is marked in the store as one a send of which was tried before
//   its POST (the residual round's C3), and such a message never moves to a
//   stored draft when its 600 s are over: it waits for its chat's composer.
// - There is one origin, so a lost call is one POST; and only hera's own
//   refusal, one with C0.6's code, is a refusal (R17).
// - The line an Undo shows while hera cannot be heard is `Offline`, and that
//   Undo is offered again while its hold stands (R17).
// - `track` is handed the chat, and composes the line itself, so that the
//   line can be withheld at a purge (the pre-flight's D2); the op `done` is
//   handed the chat likewise (D14).
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7".
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import { AnswerFlow } from "../../../src/core/item/answerFlow";
import type { CallResult, FlowDeps, FlowResult } from "../../../src/core/item/answerFlow";
import type { Strip, StripTone } from "../../../src/core/item/strip";
import * as L from "../../../src/core/lines";
import { GatewayClient } from "../../../src/core/net/client";
import { chatDone, postMessage } from "../../../src/core/net/endpoints";
import { LOCK_OUTBOX } from "../../../src/core/ports";
import { Cache } from "../../../src/core/store/cache";
import { committed, openDb, requested } from "../../../src/core/store/db";
import { DraftStore } from "../../../src/core/store/drafts";
import { Outbox, entriesOf } from "../../../src/core/store/outbox";
import type { OutboxEntry } from "../../../src/core/store/outbox";
import { decodeEvent } from "../../../src/core/wire/events";
import type { Hold } from "../../../src/core/wire/events";
import type { Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { isHerasOwn } from "../../../src/core/wire/refusal";
import { formatWireTime } from "../../../src/core/wire/time";
import type { HoldAccepted } from "../../../src/core/wire/writes";
import { handover, tapOf } from "../../support/chat";
import { TestClock, settle } from "../../support/clock";
import { GENERATOR_B64URL, T0, scalarOneKey } from "../../support/keys";
import { TestLocks } from "../../support/locks";
import { fixture } from "../../support/node";
import { item, itemEvent } from "../../support/pages";
import { ORIGIN, ScriptedFetch, withoutWriteId } from "../../support/scriptedFetch";
import type { Answer as Scripted, SentRequest } from "../../support/scriptedFetch";
import { DEVICE, accepted, answerOf, cancelled, holdOf, readOf, refuses, show, until } from "../../support/session";

// The items of stream-basic as a sync serves them (Fixtures.manifestItems).
const STREAM: Item[] = (parseJson(fixture("stream-basic")) as { events: { seq: number; item: string }[] }).events.map((entry) => {
  const event = decodeEvent(parseJson(JSON.stringify(itemEvent(entry.seq, entry.item, { context: null }))));
  if (event.payload.type !== "item") throw new Error("the sample " + entry.item + " did not read as an item");
  return event.payload.item;
});

// The item `id` of stream-basic, with the keys of `overrides` in place of its own.
function sample(id: string, overrides: Partial<Item> = {}): Item {
  const found = STREAM.find((one) => one.id === id);
  if (found === undefined) throw new Error("stream-basic has no item " + id);
  return { ...structuredClone(found), ...overrides };
}

// The plan's chat, archive-migrate's, its message call, John's message and hera's hold of it.
const CHAT = "chat:e6f7a8b9-1794060000", POST = "/v1/chats/" + CHAT + "/messages";
const M = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d";
const H = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b";
const ACCEPTED = { hold_id: H, due_at: "2026-11-07T22:24:08.000Z", op: "message", target: CHAT, answer_id: null, message_id: M, replayed: false };
const WORDS = "And the cache size?";

// The Swift tests' items of stream-basic: the chat a message of the outbox
// goes to, ingest-worker-3's; the steward's question that is ready; a notice;
// and the routine router card. And another chat, ares-pipeline's, which is
// the sample `prose-chat`, where the Swift gives the first chat its id.
const TALK = "chat:48d63b54-1793914207", OTHER = "chat:0a1b2c3d-1794000000", STQ = "stq:ingest-steward:ingest-2";
const NOTICE = "page:0123456789abcdef0123456789abcdef", POLL = "qna:2b3b5c56de32";
// The Swift tests' message id and hold id, and two ids more.
const A = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", G = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d";
const B = "1a9f6b63-4d2e-4c9f-8b88-6e3d9f2a7c21", C = "5d3e0b2f-9c4e-4a7b-8d2f-3e4a5b6c7d8e";

// The lines the cases name.
const NOT_SENT = "Not sent \u00B7 Send", QUEUED = "Queued: sends when hera answers", UNCERTAIN = "Uncertain: check the session";
const OFFLINE = "Offline", REVOKED = "This device was revoked.", NOTHING_TO_SEND = "Nothing to send.", TOO_LATE = "Too late to undo: already sent.";
const TO_ARCHIVE = "Message to archive-migrate \u00B7 Undo", TO_WORKER = "Message to ingest-worker-3 \u00B7 Undo";
// What a proxy between the page and hera answers for a gateway it cannot reach: a page of its own, and no body of C0.6's.
const BAD_GATEWAY = "<html><head><title>502 Bad Gateway</title></head><body><center><h1>502 Bad Gateway</h1></center><hr><center>nginx</center></body></html>";

const messagesOf = (chatId: string): string => "/v1/chats/" + chatId + "/messages";
const doneOf = (chatId: string): string => "/v1/chats/" + chatId + "/done";

// The same 202 as the flow is handed it once a model has read it.
function held(holdId: string, target: string, over: Partial<HoldAccepted> = {}): HoldAccepted {
  return { hold_id: holdId, due_at: "2026-11-07T22:20:08.000Z", op: "message", target, answer_id: null, message_id: A, replayed: false, receipt: null,
    chat_id: null, ...over };
}

// What an open chat's composer was handed: the text, the line under it, and the id it came back under.
type Back = [string, string | null, string | null];

// A flow over a scripted hera, a clock, and stores of its own.
interface World {
  f: ScriptedFetch;
  clock: TestClock;
  db: IDBDatabase;
  locks: TestLocks;
  outbox: Outbox;
  drafts: DraftStore;
  cache: Cache;
  flow: AnswerFlow;
  // What the flow reads at every write, changed between writes.
  knobs: { offline: boolean; holdMs: number };
  // The chats the session holds as Positron: what `heldAsPositron` answers from.
  positron: Set<string>;
  // What the flow handed to `onFault`.
  faults: unknown[];
  // How many times the flow has asked for a lock.
  asked: () => number;
}

// A world of its own: a real client for the device 7c1e2b9a40d3 over the
// scripted fetch, an outbox, drafts and a cache on a fresh database, a lock
// port, a hold of 3 s, hera heard, and the clock at T0 in UTC. `over` stands
// in place of the flow's own dependencies, and `on` makes the outbox or the
// drafts over the world's database where a test needs one it can stop.
async function world(over: Partial<FlowDeps> = {}, on: { outbox?: (db: IDBDatabase) => Outbox; drafts?: (db: IDBDatabase) => DraftStore } = {}): Promise<World> {
  const f = new ScriptedFetch(), clock = new TestClock(T0), knobs = { offline: false, holdMs: 3000 };
  const identity = { deviceId: DEVICE, privateKey: await scalarOneKey(), point: GENERATOR_B64URL };
  const client = new GatewayClient({ fetch: f.fetch, origin: ORIGIN, identity: async () => identity, now: clock.now, setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout });
  const db = await openDb(new IDBFactory());
  const outbox = on.outbox?.(db) ?? new Outbox(db, DEVICE), drafts = on.drafts?.(db) ?? new DraftStore(db), cache = new Cache(db);
  const locks = new TestLocks(), port = locks.port();
  const positron = new Set<string>(), faults: unknown[] = [];
  let asked = 0;
  const flow = new AnswerFlow({ client, outbox, drafts, locks: { request: (name, options, held) => {
    asked += 1;
    return port.request(name, options, held);
  } }, holdMs: () => knobs.holdMs, offline: () => knobs.offline, now: clock.now, timeZone: "UTC", deviceId: DEVICE,
    heldAsPositron: async (chatId) => positron.has(chatId), onFault: (error) => faults.push(error), ...over });
  await flow.start();
  return { f, clock, db, locks, outbox, drafts, cache, flow, knobs, positron, faults, asked: () => asked };
}

// The plan's fixtures, a world made afresh for each test.
let w: World;
let f: ScriptedFetch, clock: TestClock, flow: AnswerFlow, outbox: Outbox, drafts: DraftStore;

beforeEach(async () => {
  w = await world();
  ({ f, clock, flow, outbox, drafts } = w);
});

// The requests whose method is POST, and the parsed body of the i-th of them, from the end for a negative `i`.
const posts = (of: ScriptedFetch = f): SentRequest[] => of.requests.filter((request) => request.method === "POST");
const textOf = (request: SentRequest): string => new TextDecoder().decode(request.body);
const sentBody = (i: number): unknown => JSON.parse(textOf(posts().at(i)!));
const deletes = (of: ScriptedFetch = f): string[] => of.requests.filter((request) => request.method === "DELETE").map((request) => request.path);

// John's message to the plan's chat in the outbox, given at T0 with a hold of 3 s, on the tap `tap`.
const queue = (tap: ReturnType<typeof tapOf>, into: Outbox = outbox): Promise<void> =>
  into.enqueueMessage(item("chat-handover"), { messageId: M, text: WORDS, givenAt: "2026-11-07T22:20:05.000Z", holdMs: 3000, tap, tried: false });

// The Swift's `queueMessage`: `text` to ingest-worker-3's chat in `of`'s outbox under `id`, given now with a hold of 6 s, on a list that drew no message.
const queueMessage = (of: World, text: string = "Keep it greppable.", id: string = A, to: Item = sample(TALK)): Promise<void> =>
  of.outbox.enqueueMessage(to, { messageId: id, text, givenAt: formatWireTime(of.clock.now()), holdMs: 6000, tap: tapOf([]), tried: false });

// Every record of the store `outbox` of `db`, as IndexedDB holds it.
const recordsIn = (db: IDBDatabase): Promise<unknown[]> => requested(db.transaction("outbox").objectStore("outbox").getAll());

// Puts `value` under `key` of the store `outbox`, as no call of the outbox does.
async function plant(db: IDBDatabase, key: string, value: unknown): Promise<void> {
  const tx = db.transaction("outbox", "readwrite");
  tx.objectStore("outbox").put(value, key);
  await committed(tx);
}

// A message's record as `enqueueMessage` keeps it, of this device, with the keys of `over` in place of its own.
function record(id: string, target: string, text: string | null, at: number, over: Record<string, unknown> = {}): Record<string, unknown> {
  const entry: OutboxEntry = { id, kind: "message", target, key: null, condition: null, path: null, digest: null, text, title: target, run: "rest",
    given_at: formatWireTime(at), hold_ms: 3000, shown_message_id: null };
  return { ...entry, device_id: DEVICE, ...over };
}

// Registers a composer for `chatId` on `of`'s flow, and gives what it is handed and the function that ends it.
function opened(of: World, chatId: string): { back: Back[]; end: () => void } {
  const back: Back[] = [];
  return { back, end: of.flow.chatOpened(chatId, (text, line, id) => back.push([text, line, id])) };
}

// Holds every request of `method` to `path` until `open` is called, then answers each with `answer`.
function gate(of: ScriptedFetch, method: string, path: string, answer: Scripted): { open: () => void } {
  let open: () => void = () => {};
  const waited = new Promise<void>((resolve) => {
    open = resolve;
  });
  of.on(method, path, () => waited.then(() => answer));
  return { open: () => open() };
}

// Waits until `of` has been sent `count` requests: the call is out, at its gate or answered.
const arrived = (of: ScriptedFetch, count: number): Promise<void> => until(() => of.requests.length >= count);

const sending = (of: World): string[] => [...of.flow.marks.get().sending];
const queued = (of: World): string[] => [...of.flow.marks.get().queued];
const waiting = (of: World): string[] => [...of.flow.waitingMessages.get()];
const idsIn = async (of: Outbox): Promise<string[]> => (await of.all()).map((entry) => entry.id);
const heldId = (result: FlowResult): string | null => (result.type === "held" ? result.holdId : null);

// The strip of an outcome or a refusal: `text` on `target` for 2 s from `of`'s now, with no Undo.
function outcome(of: World, text: string, target: string, tone: StripTone = "neutral"): Strip {
  return { text, undoable: false, tone, target, untilMs: of.clock.now() + 2000, holdId: null };
}

// The hold `id` of `op` on `target`, placed by this device, in `state`, due 3 s from `of`'s now, with the keys of `over` in place of those.
function hold(of: World, id: string, op: string, target: string, state: string, over: Partial<Hold> = {}): Hold {
  return { hold_id: id, device_id: DEVICE, op, target, targets: null, state, due_at: formatWireTime(of.clock.now() + 3000), reason: null, ...over };
}

// Why hera dropped a hold: `text`, as it stands.
function because(of: World, text: string): Pick<Hold, "reason"> {
  return { reason: { code: "not_sent", text, at: formatWireTime(of.clock.now()) } };
}

// The seq of the next event a test writes into a cache.
let seq = 1100;

// Writes `chat` into `of`'s cache as an event of the stream, a Positron
// chat's withheld, as hera serves it; and tells the session's answer the same.
async function stored(of: World, chat: Item, positron: boolean): Promise<void> {
  seq += 1;
  await of.cache.applyEvent(seq, { item: positron ? { ...chat, positron: true, withheld: true } : chat }, await of.cache.stand());
  if (positron) of.positron.add(chat.id);
  else of.positron.delete(chat.id);
}

// Hands `of`'s flow what its cache's writes took out of the outbox, as the session does after each write.
const handOver = (of: World): void => of.flow.messagesTurnedPositron(entriesOf(of.cache.takeTurnedPositron(), DEVICE));

// An outbox whose mark of a send tried a test can stop: `fail` rejects it, as
// a store that cannot write, and `gone` finds the entry taken out meanwhile.
class MarkingOutbox extends Outbox {
  mode: "fail" | "gone" | null = null;

  override async markTried(id: string): Promise<boolean> {
    if (this.mode === "fail") throw new Error("kept");
    if (this.mode === "gone") await super.remove(id);
    return super.markTried(id);
  }
}

// An outbox whose move to a stored draft and whose taking a test can hold:
// each waits, once the store has answered, for the gate set for it.
class GatedOutbox extends Outbox {
  moving: Promise<void> | null = null;
  taking: Promise<void> | null = null;

  override async moveMessageToDraft(id: string): ReturnType<Outbox["moveMessageToDraft"]> {
    const moved = await super.moveMessageToDraft(id);
    if (this.moving !== null) await this.moving;
    return moved;
  }

  override async takeMessage(id: string): Promise<OutboxEntry | null> {
    const taken = await super.takeMessage(id);
    if (this.taking !== null) await this.taking;
    return taken;
  }
}

// Drafts whose read a test can hold: it waits, once the store has answered, for the gate set.
class GatedDrafts extends DraftStore {
  reading: Promise<void> | null = null;

  override async get(id: string): Promise<string | null> {
    const kept = await super.get(id);
    if (this.reading !== null) await this.reading;
    return kept;
  }
}

// Drafts whose write a test can stop: while `full`, a write rejects, as that
// of a store that cannot write (its quota, a transaction aborted), once the
// gate set for it has opened; `asked` counts the writes asked of them.
class FullDrafts extends DraftStore {
  full = false;
  stuck: Promise<void> | null = null;
  asked = 0;

  override async set(id: string, text: string | null, of: { positron: boolean }): Promise<void> {
    this.asked += 1;
    if (!this.full) return super.set(id, text, of);
    if (this.stuck !== null) await this.stuck;
    throw new Error("the store of drafts cannot write");
  }
}

// A gate a test opens: what waits for `shut` goes on once `open` is called.
function latch(): { shut: Promise<void>; open: () => void } {
  let open: () => void = () => {};
  const shut = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { shut, open: () => open() };
}

describe("The flow's part in a chat: the plan's own cases", () => {
  // An entry a build kept before the key was written reads as naming none
  // (store/outbox.ts), and goes with an explicit `null`: the key is never
  // left out of a body (7.7 point 5).
  it("anEntryKeptWithoutTheKeyReadsAsNamingNoneAndIsSentWithNull", async () => {
    await queue(tapOf(handover.slice(0, 2)));
    const older = { ...((await recordsIn(w.db))[0] as Record<string, unknown>) };
    delete older["shown_message_id"];
    await plant(w.db, M, older);
    expect(Object.hasOwn((await recordsIn(w.db))[0] as object, "shown_message_id")).toBe(false);
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    await flow.flush();
    expect(new TextDecoder().decode(f.requests.at(-1)!.body)).toBe('{"as_command":false,"confirm":null,"hold_ms":3000,"message_id":"' + M + '","park":false,"shown_message_id":null,"text":"And the cache size?"}');
  });

  it("aMessageOlderThanTenMinutesReturnsToItsComposer", async () => {
    await queue(tapOf(handover));
    await clock.advance(600_000);
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    await flow.flush();
    expect(f.requests).toEqual([]);                                  // 600 s old: it does not go by itself
    await flow.moveExpiredMessages(clock.now());
    expect([await outbox.all(), await drafts.get(CHAT)]).toEqual([[], "And the cache size?"]);       // no chat open: its stored draft
    const back: [string, string | null][] = [], ids: (string | null)[] = [];
    flow.chatOpened(CHAT, (text, line, id) => {
      back.push([text, line]);
      ids.push(id);
    });
    await queue(tapOf(handover)); await clock.advance(600_000); await flow.moveExpiredMessages(clock.now());
    expect(back).toEqual([["And the cache size?", "Not sent \u00B7 Send"]]);                          // the open chat's composer, and no second draft
    expect(await drafts.get(CHAT)).toBe("And the cache size?");
    // It comes back under its id, so that the same text sent again is a replay to hera (the pre-flight's D3).
    expect([ids, await outbox.all()]).toEqual([[M], []]);
  });

  // The pre-flight's D12: the flow's reading of the outbox at each tick finds
  // a message whose 600 s are over, and moves it back, once at a time: while
  // one move waits for the lock, the readings after it ask for no other.
  it("anExpiredMessageGoesBackAtTheNextReadingOfTheOutboxOnceAtATime", async () => {
    await queue(tapOf(handover));
    await clock.advance(599_999);
    await flow.refreshQueued();
    await settle();
    expect([await idsIn(outbox), await drafts.get(CHAT)], "a millisecond short of its 600 s it still goes by itself").toEqual([[M], null]);
    await clock.advance(1);
    // Another tab holds the lock.
    let free: () => void = () => {};
    const other = w.locks.port().request(LOCK_OUTBOX, { mode: "exclusive" }, () => new Promise<void>((resolve) => {
      free = resolve;
    }));
    const before = w.asked();
    for (let reading = 0; reading < 3; reading += 1) {
      await flow.refreshQueued();
      await settle();
    }
    expect([w.asked() - before, await idsIn(outbox)]).toEqual([1, [M]]);
    free();
    await other;
    await settle();
    expect([await outbox.all(), await drafts.get(CHAT), waiting(w)]).toEqual([[], "And the cache size?", []]);
  });

  // The pre-flight's D3 (3): a message a send of which was tried may be with
  // hera, and a stored draft keeps no id, so its text would go again as a
  // second message. It waits in the outbox until its chat's composer is
  // open, which takes it with its id; and the flow asks for no lock on its
  // account meanwhile.
  it("aMessageWhoseSendWasTriedWaitsInTheOutboxForItsComposerAndKeepsItsId", async () => {
    await queue(tapOf(handover));
    await outbox.markTried(M);
    await clock.advance(600_000);
    await flow.moveExpiredMessages(clock.now());
    expect([await idsIn(outbox), await drafts.get(CHAT)]).toEqual([[M], null]);
    const before = w.asked();
    await flow.refreshQueued();
    await settle();
    expect([w.asked() - before, await idsIn(outbox)]).toEqual([0, [M]]);
    const chat = opened(w, CHAT);
    await settle();
    expect(chat.back).toEqual([[WORDS, NOT_SENT, M]]);
    expect([await outbox.all(), await drafts.get(CHAT)]).toEqual([[], null]);
  });

  // hera's own refusal of the message itself says hera does not hold it: a
  // message tried goes to its chat's stored draft then (D3 (3)).
  it("aMessageHeraRefusedForItselfMayGoToTheStoredDraftThoughItWasTried", async () => {
    await queue(tapOf(handover));
    f.on("POST", POST, refuses(413, "text_too_long", "Too long: at most 4000 characters."));
    await flow.flush();
    expect([await outbox.all(), await drafts.get(CHAT)]).toEqual([[], WORDS]);
    expect(flow.strip.get()).toEqual(outcome(w, "Too long: at most 4000 characters.", CHAT));
  });

  // The pre-flight's D12: the ids of this device's messages in the outbox, as the flow last read it.
  it("theIdsOfTheMessagesThatWaitAreTheFlowsToTell", async () => {
    const told: string[][] = [];
    flow.waitingMessages.subscribe((ids) => told.push([...ids]));
    expect(waiting(w)).toEqual([]);
    await queue(tapOf(handover));
    await outbox.enqueueAnswer(show(sample(STQ)), { key: "A", condition: null, path: "screen", answerId: B, givenAt: formatWireTime(clock.now()), holdMs: 3000, tried: false });
    await flow.refreshQueued();
    await flow.refreshQueued();
    expect([waiting(w), queued(w), told], "an answer is no message, and a reading that finds the same tells nobody").toEqual([[M], [STQ], [[M]]]);
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    f.on("POST", answerOf(STQ), accepted(G, "answer", STQ));
    await flow.flush();
    expect([waiting(w), told]).toEqual([[], [[M], []]]);
    await queue(tapOf(handover));
    await flow.refreshQueued();
    flow.close();
    expect(waiting(w)).toEqual([]);
  });

  // W7's Task 22, its first review: a chat's chips wait while a message to that chat waits in the outbox, whichever model
  // or window put it there, so the flow says of a chat what its last reading of the outbox held for it. An answer is no
  // message, and a listener of `waitingMessages` is told once the flow answers by the reading it is told of.
  it("theFlowSaysOfAChatWhetherAMessageToItWaitsInTheOutbox", async () => {
    const of = (): boolean[] => [CHAT, TALK, STQ].map((id) => flow.messageWaitsFor(id));
    const told: boolean[][] = [];
    flow.waitingMessages.subscribe(() => told.push(of()));
    expect(of()).toEqual([false, false, false]);
    await queue(tapOf(handover));
    await outbox.enqueueAnswer(show(sample(STQ)), { key: "A", condition: null, path: "screen", answerId: B, givenAt: formatWireTime(clock.now()), holdMs: 3000, tried: false });
    expect(of(), "the outbox was not read since").toEqual([false, false, false]);
    await flow.refreshQueued();
    expect(of()).toEqual([true, false, false]);
    await queueMessage(w);
    await flow.refreshQueued();
    expect([of(), waiting(w).sort()]).toEqual([[true, true, false], [A, M]]);
    // The plan's chat's message leaves the outbox, as by another window's send: the next reading says so.
    await outbox.remove(M);
    expect(of()).toEqual([true, true, false]);
    await flow.refreshQueued();
    expect([of(), told]).toEqual([[false, true, false], [[true, false, false], [true, true, false], [false, true, false]]]);
    flow.close();
    expect(of()).toEqual([false, false, false]);
  });

  // The pre-flight's D11: what a failed call means is read in the flow's
  // `call` alone, which a chat's own calls go through.
  it("aCallSaysWhatItCameTo", async () => {
    const done = doneOf(CHAT), ask = (): Promise<CallResult<HoldAccepted>> => flow.call(() => chatDone(CHAT, 3000));
    f.on("POST", done, accepted(H, "done", CHAT));
    expect(await ask()).toMatchObject({ type: "accepted", value: { hold_id: H, op: "done", target: CHAT } });
    f.on("POST", done, refuses(503, "writes_disabled", "Answers paused on hera."));
    expect(await ask()).toMatchObject({ type: "refused", status: 503, refusal: { error: { code: "writes_disabled", reason: "Answers paused on hera." } } });
    // A proxy's answer under 500 is a refusal that is not hera's own; one of 500 or more is no answer.
    f.on("POST", done, { status: 404, text: BAD_GATEWAY });
    const proxys = await ask();
    expect([proxys.type, proxys.type === "refused" && isHerasOwn(proxys.refusal)]).toEqual(["refused", false]);
    f.on("POST", done, { status: 502, text: BAD_GATEWAY });
    expect(await ask()).toEqual({ type: "lost" });
    f.on("POST", done, { fail: true });
    expect(await ask()).toEqual({ type: "lost" });
    f.on("POST", done, { status: 202, json: { hold_id: 7 } });
    expect(await ask()).toEqual({ type: "unreadable" });
    const sent = f.requests.length;
    expect([await flow.call(() => chatDone(POLL, 3000)), f.requests.length], "a call that cannot be built is never sent").toEqual([{ type: "unsent" }, sent]);
    flow.close();
    expect([await ask(), f.requests.length]).toEqual([{ type: "dropped" }, sent]);
  });

  it("theFlowSaysItsHoldAndWhetherItIsClosed", () => {
    expect([flow.holdMs(), flow.closed]).toEqual([3000, false]);
    w.knobs.holdMs = 10_000;
    expect(flow.holdMs()).toBe(10_000);
    flow.close();
    expect(flow.closed).toBe(true);
  });

  // An open chat's composer takes the text, with the line and no id; else its
  // stored draft, before what the draft keeps, on a line of its own, when the
  // text is storable and the chat is not held as Positron. A text that is not
  // storable, a Positron chat's, reaches no store (C1.6): the flow keeps it
  // in memory for the composer the chat opens next, with no id, and hands it
  // out once (J47; W7, Task 20). So it keeps one that is storable by its
  // caller, whose chat the session holds as Positron by now (the
  // whole-branch review's C22; W7's fix wave, Task 52; the next test).
  it("textPutBackGoesToTheOpenComposerElseToTheStoredDraftElseIsKeptInMemory", async () => {
    await drafts.set(CHAT, "And the 2025 archive.", { positron: false });
    await flow.putTextBack("Keep it greppable.", CHAT, null, true);
    const kept = "Keep it greppable.\nAnd the 2025 archive.";
    expect(await drafts.get(CHAT)).toBe(kept);
    await flow.putTextBack("Never stored.", CHAT, null, false);
    w.positron.add(CHAT);
    await flow.putTextBack("Nor this.", CHAT, NOT_SENT, true);
    expect([await drafts.get(CHAT), flow.takeTextsBack(CHAT), flow.takeTextsBack(CHAT)]).toEqual([kept,
      [{ text: "Never stored.", id: null }, { text: "Nor this.", id: null }], []]);

    const chat = opened(w, CHAT);
    await flow.putTextBack("In memory.", CHAT, null, false);
    w.positron.delete(CHAT);
    await flow.putTextBack("Size least.", CHAT, NOT_SENT, true);
    expect([chat.back, await drafts.get(CHAT)]).toEqual([[["In memory.", null, null], ["Size least.", NOT_SENT, null]], kept]);
    // Another chat's composer takes nothing of this one, and a composer that has ended takes nothing more.
    const other = opened(w, TALK);
    chat.end();
    await flow.putTextBack("Last.", CHAT, null, true);
    expect([chat.back.length, other.back, await drafts.get(CHAT)]).toEqual([2, [], "Last.\n" + kept]);
    // A chat with no draft takes the text alone.
    await flow.putTextBack("First.", OTHER, null, true);
    expect(await drafts.get(OTHER)).toBe("First.");
  });

  // The whole-branch review's C22 (W7's fix wave, Task 52; John's J47). A
  // message that waited in the outbox for a personal chat is sent by the
  // flush, and hera holds it; its Undo puts the text back as one a draft may
  // keep. The chat's first Positron snapshot comes inside the hold, and John
  // presses Undo with the chat not open: no draft may keep the words now,
  // and the flow keeps them, in memory, as a Positron chat's, for the
  // composer the chat opens next. They are handed out once, no store holds
  // them, and a purge of Positron text takes them, as it takes every text
  // kept so. A composer of the chat that opened while the store was read
  // takes them itself, and a flow closed meanwhile keeps nothing.
  it("anUndoneMessageWhoseChatTurnedPositronInItsHoldIsKeptInMemoryForItsNextComposer", async () => {
    // The message goes from `of`'s outbox, hera holds it under H, the chat turns Positron, and John undoes it.
    const sentTurnedAndUndone = async (of: World, meanwhile: () => void = () => undefined): Promise<void> => {
      await queue(tapOf(handover), of.outbox);
      of.f.on("POST", POST, { status: 202, json: { ...ACCEPTED, due_at: "2026-11-07T22:20:08.000Z" } });
      of.f.on("DELETE", holdOf(H), cancelled(H, "message", CHAT));
      await of.flow.flush();
      expect([await of.outbox.all(), of.flow.strip.get()?.text, of.flow.strip.get()?.undoable]).toEqual([[], TO_ARCHIVE, true]);
      of.positron.add(CHAT);
      meanwhile();
      expect(await of.flow.undo()).toEqual({ type: "undone" });
      await settle();
    };
    await sentTurnedAndUndone(w);
    expect([flow.takeTextsBack(CHAT), flow.takeTextsBack(CHAT), await drafts.get(CHAT), await outbox.all(), w.faults]).toEqual([[{ text: WORDS, id: null }], [],
      null, [], []]);
    expect(await requested(w.db.transaction("drafts").objectStore("drafts").getAll())).toEqual([]);

    // A purge of Positron text takes them, as it does the words of a message undone in a chat that was Positron's from the first.
    const purged = await world();
    await sentTurnedAndUndone(purged);
    purged.flow.forgetPositronDrafts();
    expect([purged.flow.takeTextsBack(CHAT), await purged.drafts.get(CHAT)]).toEqual([[], null]);

    // The chat's composer, open at the Undo, takes them, with no line and no id, and nothing is kept beside it.
    const open = await world(), there = opened(open, CHAT);
    await sentTurnedAndUndone(open);
    expect([there.back, open.flow.takeTextsBack(CHAT), await open.drafts.get(CHAT)]).toEqual([[[WORDS, null, null]], [], null]);

    // A composer that opens while the store of drafts is read, and the chat is asked for, takes them itself: nothing is kept twice.
    let slow: GatedDrafts | null = null;
    const late = await world({}, { drafts: (db) => (slow = new GatedDrafts(db)) }), read = latch();
    slow!.reading = read.shut;
    const undoing = sentTurnedAndUndone(late);
    await until(() => late.f.requests.some((request) => request.method === "DELETE"));
    await settle();
    const came = opened(late, CHAT);
    read.open();
    await undoing;
    await settle();
    expect([came.back, late.flow.takeTextsBack(CHAT), await late.drafts.get(CHAT)]).toEqual([[[WORDS, null, null]], [], null]);

    // A flow closed while the store was read keeps nothing.
    let held: GatedDrafts | null = null;
    const closed = await world({}, { drafts: (db) => (held = new GatedDrafts(db)) }), reading = latch();
    held!.reading = reading.shut;
    const ending = sentTurnedAndUndone(closed);
    await until(() => closed.f.requests.some((request) => request.method === "DELETE"));
    await settle();
    closed.flow.close();
    reading.open();
    await ending;
    await settle();
    expect(closed.flow.takeTextsBack(CHAT)).toEqual([]);
  });

  // What the page's own notifications read of his writes (J224; core/notifyHere.ts, the review of 2026-12-15): a chat's own message
  // marks no item, held by hera or undone, as a More and a Digest mark none. So the chat that is a row again at its session's reply is
  // never taken for a row his own act gave back, however soon the reply comes.
  it("aChatsOwnMessageMarksNoItemWhileHeraHoldsItNorAtItsUndo", async () => {
    await queue(tapOf(handover), w.outbox);
    f.on("POST", POST, { status: 202, json: { ...ACCEPTED, due_at: "2026-11-07T22:20:08.000Z" } });
    f.on("DELETE", holdOf(H), cancelled(H, "message", CHAT));
    const seen: string[][] = [];
    const unsubscribe = flow.marks.subscribe((marks) => void seen.push([...marks.sending, ...marks.queued]));
    await flow.flush();
    expect([await outbox.all(), flow.strip.get()?.text, flow.strip.get()?.undoable, sending(w), queued(w)]).toEqual([[], TO_ARCHIVE, true, [], []]);
    expect(await flow.undo()).toEqual({ type: "undone" });
    await settle();
    unsubscribe();
    expect([sending(w), queued(w), seen.flat(), w.faults]).toEqual([[], [], [], []]);
  });

  it("aMessageWithNoTextLeavesTheOutboxAndTheFlushGoesOn", async () => {
    await plant(w.db, B, record(B, CHAT, null, clock.now()));
    await queue(tapOf(handover));
    expect(await idsIn(outbox)).toEqual([B, M]);
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    await flow.flush();
    expect([posts().length, sentBody(0), await outbox.all()]).toEqual([1, { message_id: M, text: WORDS, as_command: false, confirm: null, hold_ms: 3000,
      shown_message_id: "m-2004", park: false }, []]);
    expect(flow.strip.get()).toMatchObject({ text: TO_ARCHIVE, undoable: true, holdId: H });
  });

  // The flush's guards hold for a message as for an answer (the pre-flight's
  // D12; the residual round's C3): no POST is made of an entry whose mark the
  // store could not write, and the flush ends there; and one that left the
  // outbox since it was listed is not sent, and the flush goes on.
  it("aMessageGoesOnlyUnderTheMarkThatASendOfItWasTried", async () => {
    let made: MarkingOutbox | null = null;
    const g = await world({}, { outbox: (db) => (made = new MarkingOutbox(db, DEVICE)) });
    const failing = made!;
    await queueMessage(g, "first", A);
    await g.clock.advance(1000);
    await queueMessage(g, "second", B);
    failing.mode = "fail";
    await g.flow.flush();
    expect([g.f.requests, await idsIn(failing), g.flow.strip.get()]).toEqual([[], [A, B], outcome(g, QUEUED, TALK)]);

    failing.mode = "gone";
    g.f.on("POST", messagesOf(TALK), accepted(H, "message", TALK));
    await g.flow.flush();
    // Each was gone when its mark was asked for: neither is sent, and the flush went on from the first to the second.
    expect([g.f.requests, await idsIn(failing)]).toEqual([[], []]);

    failing.mode = null;
    await queueMessage(g, "third", C);
    await g.flow.flush();
    expect(posts(g.f).map((request) => (JSON.parse(textOf(request)) as { message_id: string }).message_id)).toEqual([C]);
    expect(await recordsIn(g.db)).toEqual([]);
  });

  // The 600 s are judged again for each entry as its turn comes (R12): a
  // message whose time ran out while an earlier one's call was out is not
  // sent, and goes back to its chat.
  it("aMessageNoLongerDueWhenItsTurnComesIsNotSentAndGoesBack", async () => {
    await queueMessage(w, "first", A);
    await queueMessage(w, "second", B);
    await clock.advance(599_000);
    const posted = gate(f, "POST", messagesOf(TALK), accepted(H, "message", TALK, { due_at: "2026-11-07T22:30:09.000Z" }));
    const flushing = flow.flush();
    await arrived(f, 1);
    await clock.advance(2000);
    posted.open();
    await flushing;
    await settle();
    expect(posts().map((request) => (JSON.parse(textOf(request)) as { text: string }).text)).toEqual(["first"]);
    expect([await outbox.all(), await drafts.get(TALK)]).toEqual([[], "second"]);
  });

  // Only hera's own word removes a message (R17): what a proxy answers
  // outside 2xx says nothing of it. The entry is kept, nothing goes back, the
  // flush ends, and the strip says the message still waits.
  it("aProxysAnswerNeverRemovesAMessage", async () => {
    for (const status of [404, 502]) {
      const g = await world(), chat = opened(g, TALK);
      g.f.on("POST", messagesOf(TALK), { status, text: BAD_GATEWAY });
      await queueMessage(g, "first", A);
      await g.clock.advance(1000);
      await queueMessage(g, "second", B);
      await g.flow.flush();
      expect([posts(g.f).length, await idsIn(g.outbox), chat.back, waiting(g)], String(status)).toEqual([1, [A, B], [], [A, B]]);
      expect(g.flow.strip.get(), String(status)).toEqual(outcome(g, QUEUED, TALK));
    }
  });

  // The pre-flight's D31 (h): an entry whose stored `shown_message_id` is out
  // of form has no call: nothing is sent for it, no send of it is marked, the
  // flush passes over it and goes on, and at its 600 s end it goes back to
  // its chat, where the next Send is a new tap.
  it("aStoredShownMessageIdOutOfFormIsNeverSentAndGoesBackAtItsEnd", async () => {
    await plant(w.db, A, record(A, CHAT, "Out of form.", clock.now(), { shown_message_id: "m-0" }));
    await clock.advance(1000);
    await queueMessage(w, "Skip the slow ones.", B, item("prose-chat"));
    f.on("POST", messagesOf(OTHER), accepted(H, "message", OTHER));
    await flow.flush();
    expect([posts().map((request) => request.path), await idsIn(outbox)]).toEqual([[messagesOf(OTHER)], [A]]);
    expect((await recordsIn(w.db))[0]).not.toHaveProperty("tried");
    await clock.advance(600_000);
    await flow.moveExpiredMessages(clock.now());
    expect([await outbox.all(), await drafts.get(CHAT), posts().length]).toEqual([[], "Out of form.", 1]);
  });

  // An entry the cache's write took out of the outbox while its POST was out
  // is set aside: hera's 202 keeps it sent, and a refusal or no answer gives
  // its text back, once, in memory (C3.4).
  it("aMessageWhoseChatTurnsPositronWhileItIsOnItsWayIsSettledByHerasAnswer", async () => {
    // What the cache's write does, and the session after it: the entry leaves the store, and the flow is handed it.
    const turnsWhileOut = async (g: World, answer: Scripted, meanwhile: () => void = () => undefined): Promise<void> => {
      await queue(tapOf(handover), g.outbox);
      const posted = gate(g.f, "POST", POST, answer);
      const flushing = g.flow.flush();
      await arrived(g.f, 1);
      const entries = await g.outbox.all();
      await g.outbox.remove(M);
      g.positron.add(CHAT);
      g.flow.messagesTurnedPositron(entries);
      expect([g.flow.takeTextsBack(CHAT), g.flow.strip.get()], "nothing is given back while its call is out").toEqual([[], null]);
      meanwhile();
      posted.open();
      await flushing;
    };
    const took = await world();
    await turnsWhileOut(took, { status: 202, json: { ...ACCEPTED, due_at: "2026-11-07T22:20:08.000Z" } });
    expect([took.flow.takeTextsBack(CHAT), took.flow.strip.get()]).toEqual([[], { text: TO_ARCHIVE, undoable: true, tone: "neutral", target: CHAT,
      untilMs: T0 + 3000, holdId: H }]);
    // Its Undo puts the text back into no stored draft: the chat is Positron's now, and the words are kept in memory for its next composer,
    // with no id, once (C22; J47).
    took.f.on("DELETE", holdOf(H), cancelled(H, "message", CHAT));
    await took.flow.undo();
    await settle();
    expect([await took.drafts.get(CHAT), took.flow.takeTextsBack(CHAT), took.flow.takeTextsBack(CHAT)]).toEqual([null, [{ text: WORDS, id: null }], []]);

    const refusedIt = await world();
    await turnsWhileOut(refusedIt, refuses(422, "empty_text", NOTHING_TO_SEND));
    expect([refusedIt.flow.takeTextsBack(CHAT), refusedIt.flow.takeTextsBack(CHAT), await refusedIt.drafts.get(CHAT)]).toEqual([[{ text: WORDS, id: M }], [], null]);
    expect(refusedIt.flow.strip.get()).toEqual(outcome(refusedIt, NOTHING_TO_SEND, CHAT));

    const lost = await world(), chat = opened(lost, CHAT);
    await turnsWhileOut(lost, { fail: true });
    expect([chat.back, lost.flow.takeTextsBack(CHAT), lost.flow.strip.get()]).toEqual([[[WORDS, NOT_SENT, M]], [], outcome(lost, NOT_SENT, CHAT)]);

    // A purge of Positron text that came while the call was out takes nothing of John's own words (D2): the text is given back all the same,
    // in memory, and no store holds it.
    const purged = await world(), there = opened(purged, CHAT);
    await turnsWhileOut(purged, refuses(422, "empty_text", NOTHING_TO_SEND), () => purged.flow.forgetPositronDrafts());
    expect([there.back, purged.flow.takeTextsBack(CHAT), await purged.drafts.get(CHAT), await purged.outbox.all()]).toEqual([[[WORDS, NOT_SENT, M]], [], null,
      []]);

    // The same purge, and hera's 202: the hold's Undo puts the text back as it does with no purge.
    const undone = await world(), here = opened(undone, CHAT);
    undone.f.on("DELETE", holdOf(H), cancelled(H, "message", CHAT));
    await turnsWhileOut(undone, { status: 202, json: { ...ACCEPTED, due_at: "2026-11-07T22:20:08.000Z" } }, () => undone.flow.forgetPositronDrafts());
    expect([await undone.flow.undo(), here.back, await undone.drafts.get(CHAT)]).toEqual([{ type: "undone" }, [[WORDS, null, null]], null]);
    // With no purge, the Undo of such a hold reaches the chat's open composer, in memory.
    const kept = await world(), open = opened(kept, CHAT);
    kept.f.on("DELETE", holdOf(H), cancelled(H, "message", CHAT));
    await turnsWhileOut(kept, { status: 202, json: { ...ACCEPTED, due_at: "2026-11-07T22:20:08.000Z" } });
    expect([await kept.flow.undo(), open.back, await kept.drafts.get(CHAT)]).toEqual([{ type: "undone" }, [[WORDS, null, null]], null]);

    // hera's 202 came before the flow was handed the entry: it is dropped when it is handed over, never given back as not sent.
    const late = await world();
    await queue(tapOf(handover), late.outbox);
    const posted = gate(late.f, "POST", POST, { status: 202, json: ACCEPTED });
    const flushing = late.flow.flush();
    await arrived(late.f, 1);
    const entries = await late.outbox.all();
    await late.outbox.remove(M);
    posted.open();
    await flushing;
    late.flow.messagesTurnedPositron(entries);
    expect([late.flow.takeTextsBack(CHAT), late.flow.strip.get()?.text]).toEqual([[], TO_ARCHIVE]);
  });

  // The plan's decision 8 and J47 (W7, Task 20), which is the Swift flow's
  // rule: what the flow keeps for the next composer of a Positron chat is
  // memory of the page alone, and goes at a purge of Positron text. J40 is of
  // the words in an open composer, which the purge leaves there. A tracked
  // message hold of a Positron chat is left to its own end: its Undo puts its
  // text back after a purge as before one, and only its line reads as the
  // chat withheld, the title being hera's text. No store holds any of it. A
  // personal chat's hold is left as it is, and so is what the flow keeps of a
  // personal chat because the store refused its write.
  it("thePurgeTakesWhatTheFlowKeepsForAPositronChatsNextComposer", async () => {
    const entry = record(M, CHAT, WORDS, clock.now()) as unknown as OutboxEntry;
    flow.messagesTurnedPositron([entry]);
    flow.forgetPositronDrafts();
    expect([flow.takeTextsBack(CHAT), await drafts.get(CHAT)]).toEqual([[], null]);
    // An undone message's words, which no draft may keep (J47), go the same way; and the next ones kept are there until the next purge.
    await flow.putTextBack("Never stored.", CHAT, null, false);
    flow.forgetPositronDrafts();
    expect(flow.takeTextsBack(CHAT)).toEqual([]);
    await flow.putTextBack("Kept until a purge.", CHAT, null, false);
    expect([flow.takeTextsBack(CHAT), flow.takeTextsBack(CHAT)]).toEqual([[{ text: "Kept until a purge.", id: null }], []]);
    // An open composer takes what comes back, and a purge takes nothing from it.
    const there = opened(w, CHAT);
    await flow.putTextBack("To the composer.", CHAT, null, false);
    flow.forgetPositronDrafts();
    expect([there.back, flow.takeTextsBack(CHAT)]).toEqual([[["To the composer.", null, null]], []]);
    there.end();

    // A personal chat's text that the flow keeps only because the store refused its write is no Positron text: a purge leaves it,
    // beside a Positron chat's, which goes.
    class Full extends DraftStore {
      override set(): Promise<void> {
        return Promise.reject(new Error("the quota is reached"));
      }
    }
    const cramped = await world({}, { drafts: (db) => new Full(db) });
    await cramped.flow.putTextBack("A personal chat's words.", TALK, null, true);
    await cramped.flow.putTextBack("A Positron chat's words.", CHAT, null, false);
    cramped.flow.forgetPositronDrafts();
    expect([cramped.flow.takeTextsBack(TALK), cramped.flow.takeTextsBack(CHAT), cramped.faults]).toEqual([[{ text: "A personal chat's words.", id: null }], [], []]);

    // What the cache's write took out of the outbox for a chat that turned Positron, which the flow was not handed before the purge, goes
    // with the purge (the Swift flow takes it there itself): nothing is kept for the chat and the strip says nothing. One whose POST is
    // out is set aside as at any hand-over, and left to its call's return.
    const unheard = await world();
    unheard.flow.forgetPositronDrafts([entry]);
    expect([unheard.flow.takeTextsBack(CHAT), unheard.flow.strip.get(), await unheard.drafts.get(CHAT)]).toEqual([[], null, null]);
    const out = await world();
    await queue(tapOf(handover), out.outbox);
    const posted = gate(out.f, "POST", POST, refuses(422, "empty_text", NOTHING_TO_SEND));
    const sending = out.flow.flush();
    await arrived(out.f, 1);
    const removed = await out.outbox.all();
    await out.outbox.remove(M);
    out.positron.add(CHAT);
    out.flow.forgetPositronDrafts(removed);
    expect([out.flow.takeTextsBack(CHAT), out.flow.strip.get()], "nothing is given back while its call is out").toEqual([[], null]);
    posted.open();
    await sending;
    expect([out.flow.takeTextsBack(CHAT), out.flow.takeTextsBack(CHAT), await out.drafts.get(CHAT), await out.outbox.all()]).toEqual([[{ text: WORDS, id: M }], [],
      null, []]);

    const calls = { count: 0 };
    f.on("DELETE", holdOf(H), cancelled(H, "message", CHAT));
    flow.track(held(H, CHAT), item("chat-handover", { positron: true }), () => { calls.count += 1; });
    expect(flow.strip.get()?.text).toBe(TO_ARCHIVE);
    flow.forgetPositronDrafts();
    flow.withholdPositronTitles();
    expect(flow.strip.get()).toEqual({ text: "Message to Positron item \u00B7 Undo", undoable: true, tone: "neutral", target: CHAT, untilMs: T0 + 3000, holdId: H });
    expect([await flow.undo(), calls.count, flow.strip.get()]).toEqual([{ type: "undone" }, 1, null]);

    // A message taken out of the outbox for a chat held as Positron while a purge comes: it comes back once the purge is over, and is kept
    // for the chat's next composer until the next one.
    let made: GatedOutbox | null = null;
    const t = await world({}, { outbox: (db) => (made = new GatedOutbox(db, DEVICE)) }), gated = made!;
    await queue(tapOf(handover), gated);
    t.positron.add(CHAT);
    const take = latch();
    gated.taking = take.shut;
    const flushing = t.flow.flush();
    await settle();
    t.flow.forgetPositronDrafts();
    take.open();
    await flushing;
    expect([t.f.requests, await gated.all(), t.flow.takeTextsBack(CHAT), await t.drafts.get(CHAT), t.flow.strip.get()]).toEqual([[], [],
      [{ text: WORDS, id: M }], null, outcome(t, NOT_SENT, CHAT)]);

    // A chat that turns Positron inside the hold: the flow watches its snapshot, its line is withheld at the purge, and its Undo still puts the text back.
    const g = await world();
    g.f.on("DELETE", holdOf(H), cancelled(H, "message", CHAT));
    g.flow.track(held(H, CHAT), item("chat-handover"), () => { calls.count += 1; });
    expect([...g.flow.itemsToWatch]).toEqual([CHAT]);
    g.flow.itemsChanged([item("chat-handover", { positron: true, withheld: true })], null);
    g.flow.forgetPositronDrafts();
    g.flow.withholdPositronTitles();
    expect(g.flow.strip.get()?.text).toBe("Message to Positron item \u00B7 Undo");
    expect([await g.flow.undo(), calls.count]).toEqual([{ type: "undone" }, 2]);

    // A personal chat is untouched by a purge.
    const p = await world();
    p.f.on("DELETE", holdOf(H), cancelled(H, "message", CHAT));
    p.flow.track(held(H, CHAT), item("chat-handover"), () => { calls.count += 1; });
    p.flow.forgetPositronDrafts();
    p.flow.withholdPositronTitles();
    expect(p.flow.strip.get()?.text).toBe(TO_ARCHIVE);
    expect([await p.flow.undo(), calls.count]).toEqual([{ type: "undone" }, 3]);
  });

  // A hold hera drops runs no cancel: the message stays in its chat as its
  // delivery says (C2.3), and the strip shows the drop's reason for 2 s, of a
  // hold dropped before it applied and of one dropped after.
  it("aHoldDroppedShowsItsReasonAndCallsNothing", async () => {
    const calls = { count: 0 }, why = "Not sent: a menu or a draft is open in the session";
    flow.track(held(H, CHAT), item("chat-handover"), () => { calls.count += 1; });
    flow.holdsChanged([hold(w, H, "message", CHAT, "applied")], null);
    expect([flow.strip.get(), calls.count, [...flow.itemsToWatch]]).toEqual([null, 0, []]);
    flow.holdsChanged([hold(w, H, "message", CHAT, "dropped", because(w, why))], null);
    expect([flow.strip.get(), calls.count]).toEqual([outcome(w, why, CHAT), 0]);
    // The drop is told once.
    await clock.advance(2000);
    flow.tick(clock.now());
    flow.holdsChanged([hold(w, H, "message", CHAT, "dropped", because(w, why))], null);
    expect(flow.strip.get()).toBeNull();

    flow.track(held(G, CHAT, { due_at: "2026-11-07T22:20:12.000Z" }), item("chat-handover"), () => { calls.count += 1; });
    flow.holdsChanged([hold(w, G, "message", CHAT, "dropped", because(w, why))], null);
    expect([flow.strip.get(), calls.count]).toEqual([outcome(w, why, CHAT), 0]);
    expect((await flow.undo()).type, "nothing is left to undo").toBe("nothing");
  });

  // hera's own 404 to the Undo says hera holds nothing of the message: its
  // cancel runs, as a Reply's text goes back then; a 409 says the hold
  // applied, and nothing is cancelled.
  it("anUndoHeraHoldsNothingForRunsTheCancel", async () => {
    const calls = { count: 0 };
    f.on("DELETE", holdOf(H), refuses(404, "hold_not_found", "Nothing to undo."));
    flow.track(held(H, CHAT), item("chat-handover"), () => { calls.count += 1; });
    expect([await flow.undo(), calls.count, flow.strip.get()]).toEqual([{ type: "undone" }, 1, outcome(w, "Nothing to undo.", CHAT)]);
    const g = await world();
    g.f.on("DELETE", holdOf(H), refuses(409, "hold_applied", TOO_LATE));
    g.flow.track(held(H, CHAT), item("chat-handover"), () => { calls.count += 1; });
    expect([await g.flow.undo(), calls.count, g.flow.strip.get()]).toEqual([{ type: "refused", line: TOO_LATE }, 1, outcome(g, TOO_LATE, CHAT)]);
  });

  // With a short hold the stream can bring the hold's end before the 202
  // that names it: the end is kept while a message of the outbox is on its
  // way, so that no Undo is offered of a hold that has applied, and the drop
  // hera may still tell of it shows its reason.
  it("aHoldThatEndsBeforeAMessages202StillSettles", async () => {
    const why = "Not sent: a menu or a draft is open in the session";
    await queue(tapOf(handover));
    const posted = gate(f, "POST", POST, { status: 202, json: { ...ACCEPTED, due_at: "2026-11-07T22:20:08.000Z" } });
    const flushing = flow.flush();
    await arrived(f, 1);
    flow.holdsChanged([hold(w, H, "message", CHAT, "applied")], null);
    posted.open();
    await flushing;
    expect([flow.strip.get(), await outbox.all()]).toEqual([null, []]);
    flow.holdsChanged([hold(w, H, "message", CHAT, "dropped", because(w, why))], null);
    expect(flow.strip.get()).toEqual(outcome(w, why, CHAT));
  });

  // A chat's model sends its own message by `call`, and the flow tracks no
  // write for it until the model has the 202 in hand (`track`). With a hold
  // of 0 s the stream brings the hold's end before that, which is then the
  // ordinary order: the end is kept, so that no Undo is offered of a hold
  // that has applied, nothing watches its chat on, and the drop hera may
  // still tell of it shows its reason. A hold that ended dropped or
  // cancelled before it was tracked settles as it would have after; a hold
  // with nothing left to undo leaves another write's live Undo strip alone;
  // and the ends kept are the newest 32, whatever came since.
  it("aHoldThatEndsBeforeItIsTrackedStillSettles", async () => {
    const calls = { count: 0 }, why = "Not sent: a menu or a draft is open in the session";
    const cancel = (): void => {
      calls.count += 1;
    };
    const posted = gate(f, "POST", POST, { status: 202, json: { ...ACCEPTED, due_at: "2026-11-07T22:20:05.000Z" } });
    const posting = flow.call(() => postMessage(CHAT, { message_id: M, text: WORDS, as_command: false, confirm: null, hold_ms: 0, shown_message_id: null, park: false }, M));
    await arrived(f, 1);
    flow.holdsChanged([hold(w, H, "message", CHAT, "held"), hold(w, H, "message", CHAT, "applied")], null);
    posted.open();
    const reply = await posting;
    if (reply.type !== "accepted") throw new Error("hera's 202 did not read as one");
    flow.track(reply.value, item("chat-handover"), cancel);
    expect([flow.strip.get(), [...flow.itemsToWatch], (await flow.undo()).type, deletes()]).toEqual([null, [], "nothing", []]);
    flow.holdsChanged([hold(w, H, "message", CHAT, "dropped", because(w, why))], null);
    expect([flow.strip.get(), calls.count]).toEqual([outcome(w, why, CHAT), 0]);
    await clock.advance(2000);
    flow.tick(clock.now());

    // Dropped before it was tracked: its reason, and no cancel. Cancelled, as by an Undo in another window: its cancel runs.
    flow.holdsChanged([hold(w, G, "message", CHAT, "dropped", because(w, why))], null);
    flow.track(held(G, CHAT, { due_at: "2026-11-07T22:20:12.000Z" }), item("chat-handover"), cancel);
    expect([flow.strip.get(), calls.count, (await flow.undo()).type]).toEqual([outcome(w, why, CHAT), 0, "nothing"]);
    flow.holdsChanged([hold(w, B, "message", CHAT, "cancelled")], null);
    flow.track(held(B, CHAT, { due_at: "2026-11-07T22:20:12.000Z" }), item("chat-handover"), cancel);
    expect([calls.count, [...flow.itemsToWatch], (await flow.undo()).type, deletes()]).toEqual([1, [], "nothing", []]);

    const g = await world();
    g.f.on("POST", doneOf(CHAT), accepted(G, "done", CHAT));
    expect(heldId(await g.flow.write({ type: "done", chat: item("chat-handover") }, null))).toBe(G);
    const offered = g.flow.strip.get();
    g.flow.holdsChanged([hold(g, H, "message", CHAT, "applied")], null);
    g.flow.track(held(H, CHAT), item("chat-handover"), cancel);
    expect([offered?.undoable, offered?.holdId, g.flow.strip.get()]).toEqual([true, G, offered]);

    const k = await world();
    const others = (count: number): Hold[] => Array.from({ length: count }, (_, i) =>
      hold(k, "9b2d4f60-7a1c-4e3b-8d5f-" + String(i).padStart(12, "0"), "read", NOTICE, "applied"));
    k.flow.holdsChanged([hold(k, H, "message", CHAT, "applied"), ...others(31)], null);
    k.flow.track(held(H, CHAT), item("chat-handover"), cancel);
    expect(k.flow.strip.get(), "the newest 32").toBeNull();
    k.flow.holdsChanged([hold(k, G, "message", CHAT, "applied"), ...others(32)], null);
    k.flow.track(held(G, CHAT), item("chat-handover"), cancel);
    expect(k.flow.strip.get(), "an end older than those").toMatchObject({ text: TO_ARCHIVE, undoable: true, holdId: G });
  });

  // A store of drafts that does not take the write (its quota, a transaction
  // aborted) loses nothing of John's: the text is kept here, in memory, for
  // the composer the chat opens next, with its id where it came out of the
  // outbox and with none where it came back from a hold undone, and a
  // composer that opened while the store was asked takes it at once. It is a
  // personal chat's, which a purge leaves; and a closed flow keeps nothing.
  it("aTextTheStoreOfDraftsDoesNotTakeIsKeptForTheChatsNextComposer", async () => {
    let made: FullDrafts | null = null;
    const g = await world({}, { drafts: (db) => (made = new FullDrafts(db)) }), full = made!;
    full.full = true;
    // hera's own refusal of a message a send of which was tried, with no composer open: out of the outbox, and in no stored draft.
    await queue(tapOf(handover), g.outbox);
    g.f.on("POST", POST, refuses(413, "text_too_long", "Too long: at most 4000 characters."));
    await g.flow.flush();
    expect([await g.outbox.all(), await g.drafts.get(CHAT), g.flow.strip.get()]).toEqual([[], null, outcome(g, "Too long: at most 4000 characters.", CHAT)]);
    // A text put back, as on an Undo, after it.
    await g.flow.putTextBack("Size least.", CHAT, null, true);
    g.flow.forgetPositronDrafts();
    expect([g.flow.takeTextsBack(CHAT), g.flow.takeTextsBack(CHAT), g.faults]).toEqual([[{ text: WORDS, id: M }, { text: "Size least.", id: null }], [], []]);

    // The Undo of a message the flush sent puts its text back the same way.
    await queueMessage(g);
    g.f.on("POST", messagesOf(TALK), accepted(H, "message", TALK, { message_id: A }));
    g.f.on("DELETE", holdOf(H), cancelled(H, "message", TALK));
    await g.flow.flush();
    const asked = full.asked;
    expect(await g.flow.undo()).toEqual({ type: "undone" });
    await until(() => full.asked > asked);
    await settle();
    expect([g.flow.takeTextsBack(TALK), await g.drafts.get(TALK), g.faults]).toEqual([[{ text: "Keep it greppable.", id: null }], null, []]);

    // A composer that opened while the store was asked takes the text, with its line, and nothing is kept beside it.
    const first = latch();
    full.stuck = first.shut;
    const putting = g.flow.putTextBack("Came back.", OTHER, NOT_SENT, true);
    await until(() => full.asked > asked + 1);
    const chat = opened(g, OTHER);
    first.open();
    await putting;
    expect([chat.back, g.flow.takeTextsBack(OTHER)]).toEqual([[["Came back.", NOT_SENT, null]], []]);
    chat.end();

    // A flow closed while the store was asked keeps nothing.
    const second = latch();
    full.stuck = second.shut;
    const late = g.flow.putTextBack("Not kept.", OTHER, null, true);
    await until(() => full.asked > asked + 2);
    g.flow.close();
    second.open();
    await late;
    expect(g.flow.takeTextsBack(OTHER)).toEqual([]);
  });

  // A chat's Done for now on its way marks the chat `sending`, and keeps no
  // message of the chat back; and the message's hold, tracked at its 202,
  // leaves the newer write's Undo strip alone.
  it("aMessageGoesWhileItsChatsDoneForNowIsOnItsWay", async () => {
    const done = gate(f, "POST", doneOf(CHAT), accepted(G, "done", CHAT));
    const writing = flow.write({ type: "done", chat: item("chat-handover") }, null);
    await arrived(f, 1);
    expect(sending(w)).toEqual([CHAT]);
    await queue(tapOf(handover));
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    await flow.flush();
    expect([posts().map((request) => request.path), await outbox.all()]).toEqual([[doneOf(CHAT), POST], []]);
    expect(flow.strip.get()?.text).toBe("Done for now \u00B7 archive-migrate \u00B7 Undo");
    done.open();
    expect(await writing).toEqual({ type: "held", holdId: G });
  });

  // What opens and closes while a text is on its way back. A composer that
  // opens while the store's draft is read holds the draft as it read it, and
  // takes the text itself; one that opens while a message tried is found to
  // have no draft to go to takes it with its id; and a message taken out for
  // a composer that then closed is kept, with its id, for the composer the
  // chat opens next, and in no stored draft, since a send of it may have
  // been tried. It is a personal chat's, and a purge leaves it.
  it("aComposerThatOpensOrClosesWhileATextIsOnItsWayBackLosesNothing", async () => {
    let drafts0: GatedDrafts | null = null;
    const g = await world({}, { drafts: (db) => (drafts0 = new GatedDrafts(db)) }), gatedDrafts = drafts0!;
    await gatedDrafts.set(CHAT, "Typed before.", { positron: false });
    const read = latch();
    gatedDrafts.reading = read.shut;
    const putting = g.flow.putTextBack("Came back.", CHAT, null, true);
    await settle();
    const first = opened(g, CHAT);
    gatedDrafts.reading = null;
    read.open();
    await putting;
    expect([first.back, await g.drafts.get(CHAT)]).toEqual([[["Came back.", null, null]], "Typed before."]);

    let outbox0: GatedOutbox | null = null;
    const h = await world({}, { outbox: (db) => (outbox0 = new GatedOutbox(db, DEVICE)) }), gated = outbox0!;
    await queue(tapOf(handover), gated);
    await gated.markTried(M);
    await h.clock.advance(600_000);
    const move = latch();
    gated.moving = move.shut;
    const moving = h.flow.moveExpiredMessages(h.clock.now());
    await settle();
    const second = opened(h, CHAT);
    move.open();
    await moving;
    expect([second.back, await gated.all(), await h.drafts.get(CHAT)]).toEqual([[[WORDS, NOT_SENT, M]], [], null]);

    await queue(tapOf(handover), gated);
    await h.clock.advance(600_000);
    const take = latch();
    gated.taking = take.shut;
    const taking = h.flow.moveExpiredMessages(h.clock.now());
    await settle();
    second.end();
    take.open();
    await taking;
    h.flow.forgetPositronDrafts();
    expect([second.back.length, await gated.all(), await h.drafts.get(CHAT), h.flow.takeTextsBack(CHAT), h.flow.takeTextsBack(CHAT)]).toEqual([1, [], null,
      [{ text: WORDS, id: M }], []]);
  });

  // A replay whose hold hera keeps no longer (`due_at` null) is over: there is nothing to undo.
  it("aTrackedReplayWhoseHoldIsGoneOffersNoUndo", async () => {
    const calls = { count: 0 };
    flow.track(held(H, CHAT, { due_at: null, replayed: true }), item("chat-handover"), () => { calls.count += 1; });
    expect(flow.strip.get()).toEqual(outcome(w, TO_ARCHIVE, CHAT));
    expect([(await flow.undo()).type, calls.count, f.requests]).toEqual(["nothing", 0, []]);
  });

  // What a chat's composer or a hold's cancel throws is a fault of the page's own, and unwinds nothing of the flow.
  it("whatAComposerOrACancelThrowsIsThePagesFault", async () => {
    const boom = new Error("the composer threw"), bang = new Error("the cancel threw");
    flow.chatOpened(CHAT, () => {
      throw boom;
    });
    await queue(tapOf(handover));
    await clock.advance(600_000);
    await flow.moveExpiredMessages(clock.now());
    expect([w.faults, await outbox.all()]).toEqual([[boom], []]);
    f.on("DELETE", holdOf(H), cancelled(H, "message", CHAT));
    flow.track(held(H, CHAT, { due_at: "2026-11-07T22:30:08.000Z" }), item("chat-handover"), () => {
      throw bang;
    });
    expect([await flow.undo(), w.faults, flow.strip.get()]).toEqual([{ type: "undone" }, [boom, bang], null]);
  });

  // Where the session cannot say whether it holds a chat as Positron, what
  // asked ends there: nothing of the chat is sent or stored, the entry
  // waits, and the lock is free again. In the Undo of a message's hold it is
  // a fault of the page's own, and the Undo stands.
  it("whatTheSessionCannotSayOfAChatIsNeitherSentNorStored", async () => {
    const lookup = { fails: false }, down = new Error("the session cannot say");
    const g = await world({ heldAsPositron: async () => {
      if (lookup.fails) throw down;
      return false;
    } });
    await queue(tapOf(handover), g.outbox);
    lookup.fails = true;
    await expect(g.flow.flush()).rejects.toBe(down);
    await expect(g.flow.putTextBack("Came back.", CHAT, null, true)).rejects.toBe(down);
    expect([g.f.requests, await idsIn(g.outbox), await g.drafts.get(CHAT)]).toEqual([[], [M], null]);
    lookup.fails = false;
    g.f.on("POST", POST, { status: 202, json: { ...ACCEPTED, due_at: "2026-11-07T22:20:08.000Z" } });
    g.f.on("DELETE", holdOf(H), cancelled(H, "message", CHAT));
    await g.flow.flush();
    lookup.fails = true;
    expect(await g.flow.undo()).toEqual({ type: "undone" });
    await settle();
    expect([g.faults, await g.drafts.get(CHAT), await g.outbox.all()]).toEqual([[down], null, []]);
  });

  // CC-236. A message that did not go once he had left its chat is said on the strip behind a live Undo; and of two of one chat the last is said,
  // once, since the line leads to the chat, where the words of both are: a Positron chat's under their ids, for its next composer.
  it("ofTwoMessagesOfOneChatThatDidNotGoTheLastIsSaidAndTheWordsOfBothAreKept", async () => {
    const chat = item("chat-handover");
    flow.track(held(H, TALK), sample(TALK), () => undefined);
    flow.messageNotSent(chat, "Chat closed: open it again.", { text: "Noted, go on.", id: A });
    flow.messageNotSent(chat, "Confirm: close the topic.", { text: "Close it out", id: B });
    expect(flow.strip.get()).toMatchObject({ text: TO_WORKER, undoable: true });
    f.on("DELETE", holdOf(H), cancelled(H, "message", TALK));
    expect(await flow.undo()).toEqual({ type: "undone" });
    expect(flow.strip.get()).toMatchObject({ text: "Not sent \u00B7 message \u00B7 archive-migrate \u00B7 Confirm: close the topic.", tone: "danger", untilMs: null, opens: CHAT });
    await clock.advance(1_000);
    flow.acted(clock.now());
    expect(flow.strip.get()).toBeNull();
    expect(flow.takeTextsBack(CHAT)).toEqual([{ text: "Noted, go on.", id: A }, { text: "Close it out", id: B }]);
  });

  // J266, CC-239. A Resume of the Fleet's one press for all that did not go is said as a message that did not go is, by the goal's title and why; it leads
  // nowhere, since no chat of it is open; and a Positron session's title goes with the purge. One line a session, or for several that one reason stopped.
  it("aResumeThatDidNotGoIsSaidByItsGoalAsAMessageIsAndLeadsNowhere", async () => {
    flow.track(held(H, TALK), sample(TALK), () => undefined);
    flow.pressNotSent("Resume", { id: "s-1", title: "atlas", positron: false }, "A question is open in the session: answer it first.");
    flow.pressNotSent("Resume", { id: "s-2", title: "ares evals", positron: true }, "Chat with this session at its terminal for now.");
    flow.pressNotSent("Resume", { id: "s-1", title: "atlas", positron: false }, "Not sent: hera refused it.");
    // Behind a live Undo, and one line a session: the last word of it.
    expect(flow.strip.get()).toMatchObject({ text: TO_WORKER, undoable: true });
    f.on("DELETE", holdOf(H), cancelled(H, "message", TALK));
    expect(await flow.undo()).toEqual({ type: "undone" });
    expect(flow.strip.get()).toMatchObject({ text: "Not sent \u00B7 Resume \u00B7 ares evals \u00B7 Chat with this session at its terminal for now.", tone: "danger", untilMs: null, shut: true });
    flow.withholdPositronTitles();
    expect(flow.strip.get()?.text).toBe("Not sent \u00B7 Resume \u00B7 Positron item \u00B7 Chat with this session at its terminal for now.");
    // His next act has the next of them, as of any such line.
    await clock.advance(1_000);
    flow.acted(clock.now());
    expect(flow.strip.get()).toMatchObject({ text: "Not sent \u00B7 Resume \u00B7 atlas \u00B7 hera refused it.", shut: true });
    await clock.advance(1_000);
    flow.acted(clock.now());
    expect(flow.strip.get()).toBeNull();
  });

  // A flow whose pairing has ended keeps, writes and sends nothing of a chat.
  it("aClosedFlowKeepsAndWritesNothingOfAChat", async () => {
    await queue(tapOf(handover));
    const entries = await outbox.all();
    const chat = opened(w, CHAT);
    flow.messagesTurnedPositron([record(B, TALK, "Kept until the close.", clock.now()) as unknown as OutboxEntry]);
    flow.close();
    expect(flow.takeTextsBack(TALK), "what it kept goes at the close").toEqual([]);
    flow.track(held(H, CHAT), item("chat-handover"), () => undefined);
    expect(flow.strip.get()).toBeNull();
    const late = opened(w, TALK);
    flow.messagesTurnedPositron(entries);
    await flow.putTextBack("Not kept.", OTHER, null, true);
    await flow.putTextBack("Not handed over.", CHAT, null, true);
    flow.messageNotSent(item("chat-handover"), "Chat closed: open it again.", { text: "Nor this.", id: A });
    flow.pressNotSent("Resume", { id: "s-1", title: "atlas", positron: false }, "Chat with this session at its terminal for now.");
    expect(flow.strip.get()).toBeNull();
    await clock.advance(600_000);
    await flow.moveExpiredMessages(clock.now());
    await flow.flush();
    expect([chat.back, late.back, flow.takeTextsBack(CHAT), await drafts.get(OTHER), await idsIn(outbox), f.requests]).toEqual([[], [], [], null, [M], []]);
    expect(await flow.write({ type: "done", chat: item("chat-handover") }, null)).toEqual({ type: "refused", line: REVOKED });
  });

  // The pre-flight's D14: the chat's Done for now is refused while hera
  // cannot be reached, and a chat whose id is no chat's has no call.
  it("aDoneForNowTheDeviceCannotMakeIsRefused", async () => {
    w.knobs.offline = true;
    expect(await flow.write({ type: "done", chat: item("chat-handover") }, null)).toEqual({ type: "refused", line: OFFLINE });
    expect([flow.strip.get(), sending(w)]).toEqual([outcome(w, OFFLINE, CHAT), []]);
    w.knobs.offline = false;
    expect(await flow.write({ type: "done", chat: item("prose-page") }, null)).toEqual({ type: "refused", line: "Answer at the terminal." });
    expect([f.requests, sending(w)]).toEqual([[], []]);
    // A Positron chat's line is withheld at the purge, and its row leaves at once.
    f.on("POST", doneOf(CHAT), accepted(H, "done", CHAT));
    expect(heldId(await flow.write({ type: "done", chat: item("chat-handover", { positron: true }) }, null))).toBe(H);
    expect([flow.strip.get()?.text, sending(w)]).toEqual(["Done for now \u00B7 archive-migrate \u00B7 Undo", [CHAT]]);
    flow.withholdPositronTitles();
    expect(flow.strip.get()?.text).toBe("Done for now \u00B7 Positron item \u00B7 Undo");
  });
});

describe("AnswerFlowContractTests.swift", () => {
  // The Swift's row on a chat's Done for now, which this plan's `WriteOp` gains (the pre-flight's D14: the op is handed the chat).
  it("eachWriteCallsItsEndpointWithItsLine", async () => {
    f.on("POST", doneOf(TALK), accepted(H, "done", TALK));
    expect(await flow.write({ type: "done", chat: sample(TALK) }, null)).toEqual({ type: "held", holdId: H });
    const request = f.requests[0]!;
    // The body is the Swift's and, since W7's Task 8, the write's own id beside it (C3.1's `write_id`).
    expect([request.method, request.path, withoutWriteId(textOf(request))]).toEqual(["POST", doneOf(TALK), "{\"hold_ms\":3000}"]);
    // The held strip names its hold.
    expect(flow.strip.get()).toEqual({ text: "Done for now \u00B7 ingest-worker-3 \u00B7 Undo", undoable: true, tone: "neutral", target: TALK, untilMs: clock.now() + 3000,
      holdId: H });
    expect(sending(w)).toEqual([TALK]);
  });

  // The Swift's own lines on a Done for now, whose hold is dropped with its reason.
  it("holdsThatEndSettleTheirWrites", async () => {
    f.on("POST", doneOf(TALK), accepted(H, "done", TALK));
    expect(heldId(await flow.write({ type: "done", chat: sample(TALK) }, null))).toBe(H);
    expect(sending(w)).toEqual([TALK]);
    flow.holdsChanged([hold(w, H, "done", TALK, "dropped", because(w, "Not sent: gateway restarted"))], null);
    expect([sending(w), flow.strip.get()]).toEqual([[], outcome(w, "Not sent: gateway restarted", TALK)]);
  });

  // The Swift's row on a Done for now.
  it("aRefusedUndoSettlesTheWriteByHerasAnswer", async () => {
    for (const [status, code, reason] of [[409, "hold_applied", TOO_LATE], [404, "hold_not_found", "Nothing to undo."]] as const) {
      const g = await world(), label = "done " + status;
      g.f.on("POST", doneOf(TALK), accepted(H, "done", TALK));
      g.f.on("DELETE", holdOf(H), refuses(status, code, reason));
      expect(await g.flow.write({ type: "done", chat: sample(TALK) }, null), label).toEqual({ type: "held", holdId: H });
      expect(sending(g), label).toEqual([TALK]);
      await g.flow.undo();
      expect(g.flow.strip.get(), label).toEqual(outcome(g, reason, TALK));
      expect(sending(g), label + ": its items leave sending").toEqual([]);
      g.flow.holdsChanged([hold(g, H, "done", TALK, "applied")], null);
      await g.flow.undo();
      expect([sending(g), deletes(g.f).length], label + ": nothing is left to undo").toEqual([[], 1]);
    }
  });

  // The Swift's own lines on a Done for now, whose hold is dropped with no reason: nothing is left to show.
  it("aSettledWriteTakesItsUndoStripWithIt", async () => {
    w.knobs.holdMs = 5000;
    f.on("POST", readOf(NOTICE), accepted(G, "read", NOTICE, { due_at: "2026-11-07T22:20:10.000Z" }));
    await flow.write({ type: "read" }, show(sample(NOTICE)));
    w.knobs.holdMs = 1000;
    f.on("POST", answerOf(POLL), accepted(B, "answer", POLL, { due_at: "2026-11-07T22:20:06.000Z" }));
    expect(heldId(await flow.answer(show(sample(POLL)), "1", null, "screen"))).toBe(B);
    // An applied answer's line stays without its Undo, for the outcome to take its place (John's word of 2026-12-02; answerFlow.test.ts holds its life).
    flow.holdsChanged([hold(w, B, "answer", POLL, "applied")], null);
    expect([flow.strip.get()?.undoable, flow.strip.get()?.holdId, sending(w)]).toEqual([false, null, [NOTICE, POLL]]);
    f.on("POST", doneOf(TALK), accepted(H, "done", TALK));
    expect(heldId(await flow.write({ type: "done", chat: sample(TALK) }, null))).toBe(H);
    flow.holdsChanged([hold(w, H, "done", TALK, "dropped")], null);
    expect([flow.strip.get(), sending(w)]).toEqual([null, [NOTICE, POLL]]);
  });

  // The Swift's line on a message from the outbox: it leaves it.
  it("aTwoHundredTheDeviceCannotReadSettlesUncertain", async () => {
    f.on("POST", messagesOf(TALK), { status: 202, json: { hold_id: 7 } });
    await queueMessage(w);
    await flow.flush();
    expect([await outbox.all(), flow.strip.get()]).toEqual([[], outcome(w, UNCERTAIN, TALK, "warning")]);
  });

  // The Swift's `track(_:text:onCancel:)` is handed the line; here the flow
  // composes it from the chat (the pre-flight's D2). A lost DELETE leaves the
  // hold standing, so its Undo is offered again (R17).
  it("aTrackedWriteIsUndoneAndItsCancelRuns", async () => {
    const calls = { count: 0 }, tracked = held(G, TALK), chat = sample(TALK);
    f.on("DELETE", holdOf(G), cancelled(G, "message", TALK));
    flow.track(tracked, chat, () => { calls.count += 1; });
    // The tracked write's strip names its hold.
    expect(flow.strip.get()).toEqual({ text: TO_WORKER, undoable: true, tone: "neutral", target: TALK, untilMs: T0 + 3000, holdId: G });
    await flow.undo();
    expect([calls.count, flow.strip.get(), f.requests.map((request) => request.path)]).toEqual([1, null, [holdOf(G)]]);

    // The cancel's answer is lost; the hold's end says it was dropped.
    const g = await world();
    g.f.on("DELETE", holdOf(G), { fail: true });
    g.flow.track(tracked, chat, () => { calls.count += 1; });
    await g.flow.undo();
    expect([calls.count, g.flow.strip.get()?.text]).toEqual([1, OFFLINE]);
    g.flow.holdsChanged([hold(g, G, "message", TALK, "cancelled")], null);
    expect(calls.count).toBe(2);
    // The hold's own end says it was cancelled while hera's 200 is on its way: its cancel runs once, not twice.
    const h = await world();
    const deleting = gate(h.f, "DELETE", holdOf(G), cancelled(G, "message", TALK));
    h.flow.track(tracked, chat, () => { calls.count += 1; });
    const undoing = h.flow.undo();
    await arrived(h.f, 1);
    h.flow.holdsChanged([hold(h, G, "message", TALK, "cancelled")], null);
    deleting.open();
    await undoing;
    h.flow.holdsChanged([hold(h, G, "message", TALK, "cancelled")], null);
    expect([calls.count, deletes(h.f).length, h.flow.strip.get()]).toEqual([3, 1, null]);
  });

  // The Swift's lines on the two lines of a chat's held writes.
  it("theHoldAndTheStripsLines", () => {
    expect([L.doneForNow("t"), L.messageTo("ingest-worker-3")]).toEqual(["Done for now \u00B7 t \u00B7 Undo", "Message to ingest-worker-3 \u00B7 Undo"]);
  });

  // The outbox's messages, and text put back

  // A due message goes as its own body, with no `outbox` key: under its
  // stored message id and with its stored hold, whatever the setting now
  // says, to its chat. hera's 202 takes it out of the outbox and is tracked
  // as a fresh send's is. Its Undo puts the text back into its chat, with no
  // line, and with no id: hera has bound the old one.
  it("aDueMessageGoesUnderItsIdAndItsHoldAndItsUndoPutsItBack", async () => {
    f.on("POST", messagesOf(TALK), accepted(G, "message", TALK));
    f.on("DELETE", holdOf(G), cancelled(G, "message", TALK));
    const chat = opened(w, TALK);
    await queueMessage(w);
    await flow.flush();
    const sent = posts()[0]!;
    expect([posts().length, sent.path]).toEqual([1, messagesOf(TALK)]);
    expect(textOf(sent)).toBe("{\"as_command\":false,\"confirm\":null,\"hold_ms\":6000,\"message_id\":\"" + A + "\",\"park\":false,\"shown_message_id\":null,\"text\":\"Keep it greppable.\"}");
    expect([await outbox.all(), queued(w), sending(w), waiting(w)]).toEqual([[], [], [], []]);
    // The strip names the message's hold.
    expect(flow.strip.get()).toEqual({ text: TO_WORKER, undoable: true, tone: "neutral", target: TALK, untilMs: T0 + 3000, holdId: G });
    await flow.undo();
    await settle();
    expect([deletes(), flow.strip.get()]).toEqual([[holdOf(G)], null]);
    expect(chat.back).toEqual([["Keep it greppable.", null, null]]);
    expect([await flow.sendReviewed(A), posts().length]).toEqual([{ type: "refused", line: NOTHING_TO_SEND }, 1]);
  });

  it("aDueMessageCarriesTheMessageNamedAtItsTap", async () => {
    await queue(tapOf(handover.slice(0, 2)));                        // m-2002 was on screen at the tap
    await clock.advance(240_000);                                    // four minutes in a tunnel, in which the session said m-2004
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    await flow.flush();
    expect(sentBody(0)).toEqual({ message_id: M, text: "And the cache size?", as_command: false, confirm: null, hold_ms: 3000, shown_message_id: "m-2002", park: false });
    expect(await outbox.all()).toEqual([]);
    expect(flow.strip.get()).toMatchObject({ text: "Message to archive-migrate \u00B7 Undo", undoable: true, holdId: H });
    // The Swift's line: the body as it goes, the message named at the tap in its place.
    expect(textOf(posts()[0]!)).toBe("{\"as_command\":false,\"confirm\":null,\"hold_ms\":3000,\"message_id\":\"" + M + "\",\"park\":false,\"shown_message_id\":\"m-2002\",\"text\":\"And the cache size?\"}");
  });

  // A message hera refuses for itself (400, 404, 409, 413, 422) leaves the
  // outbox, and its text goes back to its chat with `Not sent \u00B7 Send`, under
  // its id; the strip shows hera's reason, and the flush goes on. Any other
  // refusal, or a call that gets no answer, keeps it in the outbox, puts
  // nothing back, and ends the flush.
  it("aMessageRefusedForItselfGoesBackToItsChatAndAnyOtherFailureKeepsIt", async () => {
    const answers = (g: World): Promise<void> => g.outbox.enqueueAnswer(show(sample(STQ)), { key: "A", condition: null, path: "screen", answerId: B,
      givenAt: formatWireTime(g.clock.now()), holdMs: 3000, tried: false });
    for (const status of [400, 404, 409, 413, 422]) {
      const g = await world(), chat = opened(g, TALK);
      g.f.on("POST", messagesOf(TALK), refuses(status, "text_too_long", "Too long: at most 4000 characters."));
      g.f.on("POST", answerOf(STQ), accepted(H, "answer", STQ));
      await queueMessage(g);
      await g.clock.advance(1000);
      await answers(g);
      await g.flow.flush();
      expect(chat.back, String(status)).toEqual([["Keep it greppable.", NOT_SENT, A]]);
      expect([await g.outbox.all(), posts(g.f).length, sending(g)], status + ": the flush goes on").toEqual([[], 2, [STQ]]);
    }
    for (const [status, code] of [[401, "signature_stale"], [403, "device_pending"], [429, "rate_limited"], [500, "internal"], [503, "writes_disabled"]] as const) {
      const g = await world(), chat = opened(g, TALK);
      g.f.on("POST", messagesOf(TALK), refuses(status, code, "Answers paused on hera."));
      await queueMessage(g);
      await g.clock.advance(1000);
      await answers(g);
      await g.flow.flush();
      expect([chat.back, posts(g.f).length, sending(g)], status + ": the flush ends").toEqual([[], 1, []]);
      expect([(await g.outbox.all()).length, g.flow.strip.get()], String(status)).toEqual([2, outcome(g, "Answers paused on hera.", TALK)]);
    }
    const g = await world(), chat = opened(g, TALK);
    g.f.on("POST", messagesOf(TALK), { fail: true });
    await queueMessage(g);
    await g.flow.flush();
    expect([chat.back, (await g.outbox.all()).length, g.flow.strip.get()?.text]).toEqual([[], 1, QUEUED]);
  });

  // With no open chat to take it, the flow puts the text into the chat's
  // stored draft itself, before the words the draft keeps, on a line of
  // their own. The Swift's second case, an open chat that answers that it
  // took nothing, has no counterpart: a composer here takes what it is handed.
  it("textNoOpenChatTakesGoesToItsStoredDraft", async () => {
    f.on("POST", messagesOf(TALK), refuses(422, "empty_text", NOTHING_TO_SEND));
    await drafts.set(TALK, "And the 2025 archive.", { positron: false });
    await queueMessage(w);
    await flow.flush();
    expect([await drafts.get(TALK), await outbox.all()]).toEqual(["Keep it greppable.\nAnd the 2025 archive.", []]);
  });
});

describe("AnswerFlowTests.swift", () => {
  // A message the outbox kept past its 600 s, whose chat the store holds as
  // Positron, goes back in memory only, for the chat's composer, never into
  // the chat's stored draft (C1.6); a personal chat's goes there as before.
  // A message the store's own write took out as its chat turned is handed on
  // by that write alone, once. The Swift calls its flow's `moveBack`; here
  // the move is `moveExpiredMessages`, and the first message, which the
  // outbox would refuse, is planted as a build before that refusal left it.
  it("anExpiredMessageOfAChatTheStoreHoldsAsPositronGoesBackInMemoryOnly", async () => {
    const chat = sample(TALK), old = clock.now() - 700_000;
    const said = (text: string, id: string): Promise<void> => outbox.enqueueMessage(chat, { messageId: id, text, givenAt: formatWireTime(old), holdMs: 3000, tap: tapOf([]), tried: false });
    await stored(w, chat, true);
    await expect(said("Migrate it.", A)).rejects.toMatchObject({ why: "positron" });
    await plant(w.db, A, record(A, TALK, "Migrate it.", old));
    await flow.moveExpiredMessages(clock.now());
    expect([await outbox.all(), await drafts.get(TALK)]).toEqual([[], null]);
    expect(flow.strip.get()).toEqual(outcome(w, NOT_SENT, TALK));
    expect([flow.takeTextsBack(TALK), flow.takeTextsBack(TALK)]).toEqual([[{ text: "Migrate it.", id: A }], []]);
    await flow.moveExpiredMessages(clock.now());
    expect(flow.takeTextsBack(TALK)).toEqual([]);

    await stored(w, chat, false);
    await said("Keep it greppable.", B);
    await flow.moveExpiredMessages(clock.now());
    expect([await outbox.all(), await drafts.get(TALK), flow.takeTextsBack(TALK)]).toEqual([[], "Keep it greppable.", []]);

    // The store's write takes a queued message out as the chat turns: a move back finds nothing.
    await drafts.set(TALK, null, { positron: false });
    await said("Size least.", C);
    await stored(w, chat, true);
    expect(await outbox.all()).toEqual([]);
    await flow.moveExpiredMessages(clock.now());
    expect(flow.takeTextsBack(TALK)).toEqual([]);
    handOver(w);
    expect([flow.takeTextsBack(TALK), await drafts.get(TALK)]).toEqual([[{ text: "Size least.", id: C }], null]);
  });

  // An outbox message whose chat the store holds as Positron is never sent
  // (C3.4), however it came to be there: the flush takes it out and gives
  // its text back in memory, with `Not sent \u00B7 Send` on the strip, and sends
  // another chat's.
  it("aMessageLeftInTheOutboxForAChatTheStoreHoldsAsPositronIsNeverSent", async () => {
    // The plan's case: queued, then the flow's heldAsPositron answers true for the chat.
    await queue(tapOf(handover));
    w.positron.add(CHAT);
    await flow.flush();
    expect([f.requests, await outbox.all(), await drafts.get(CHAT)]).toEqual([[], [], null]);
    expect([flow.takeTextsBack(CHAT), flow.takeTextsBack(CHAT)]).toEqual([[{ text: "And the cache size?", id: M }], []]);

    // The Swift's lines: another chat's message goes.
    const g = await world(), chat = sample(TALK), other = item("prose-chat");
    g.f.on("POST", messagesOf(OTHER), accepted(H, "message", OTHER, { due_at: "2026-11-07T22:20:08.123Z" }));
    await stored(g, chat, true);
    await stored(g, other, false);
    await plant(g.db, A, record(A, TALK, "Migrate it.", g.clock.now()));
    await g.outbox.enqueueMessage(other, { messageId: B, text: "Skip the slow ones.", givenAt: formatWireTime(g.clock.now()), holdMs: 3000, tap: tapOf([]), tried: false });
    expect(await idsIn(g.outbox)).toEqual([A, B]);
    await g.flow.flush();
    expect(g.f.requests.map((request) => request.path)).toEqual([messagesOf(OTHER)]);
    expect((JSON.parse(textOf(g.f.requests[0]!)) as { message_id: string }).message_id).toBe(B);
    expect([await g.outbox.all(), await g.drafts.get(TALK)]).toEqual([[], null]);
    expect([g.flow.takeTextsBack(TALK), g.flow.takeTextsBack(TALK)]).toEqual([[{ text: "Migrate it.", id: A }], []]);

    // Alone in the outbox: the strip says it was not sent.
    const h = await world();
    await stored(h, chat, true);
    await plant(h.db, C, record(C, TALK, "Size least.", h.clock.now()));
    await h.flow.flush();
    expect([await h.outbox.all(), h.flow.takeTextsBack(TALK)]).toEqual([[], [{ text: "Size least.", id: C }]]);
    expect(h.flow.strip.get()).toEqual(outcome(h, NOT_SENT, TALK));
  });

  // The flow is handed what the store removed from the outbox at a chat's
  // turn: each chat's texts go back to its composer in memory, oldest first,
  // and a flow whose pairing has ended takes them and keeps none. The Swift's
  // flow takes them from its store at each change and before a flush; here
  // the session hands them over after each write of the cache
  // (`messagesTurnedPositron`), so the Swift's three occasions are one call,
  // and its line on a wiped store is the cache's own.
  it("theFlowTakesWhatTheStoreRemovedAtEachChangeAndBeforeAFlush", async () => {
    const chat = sample(TALK), ids: string[] = [];
    // A message queued for the chat while it is personal, and the chat's turn to Positron after it.
    const queuedThenTurned = async (text: string): Promise<void> => {
      await stored(w, chat, false);
      ids.push("00000000-0000-4000-8000-00000000000" + String(ids.length));
      await queueMessage(w, text, ids.at(-1)!);
      await clock.advance(1000);
      await stored(w, chat, true);
      expect(await outbox.all()).toEqual([]);
    };
    await queuedThenTurned("One.");
    expect([flow.takeTextsBack(TALK), flow.strip.get()], "nothing until the flow is handed it").toEqual([[], null]);
    handOver(w);
    expect([flow.strip.get(), flow.takeTextsBack(TALK), await drafts.get(TALK)]).toEqual([outcome(w, NOT_SENT, TALK), [{ text: "One.", id: ids[0] }], null]);
    // Two that waited go back oldest first: into the open composer newest first, since it puts each before what it holds.
    await stored(w, chat, false);
    await queueMessage(w, "Two.", B);
    await clock.advance(1000);
    await queuedThenTurned("Three.");
    const talk = opened(w, TALK);
    handOver(w);
    expect([talk.back, flow.takeTextsBack(TALK)]).toEqual([[["Three.", NOT_SENT, ids[1]], ["Two.", NOT_SENT, B]], []]);
    talk.end();
    await stored(w, chat, false);
    await queueMessage(w, "Four.", C);
    await clock.advance(1000);
    await queuedThenTurned("Five.");
    handOver(w);
    expect(flow.takeTextsBack(TALK)).toEqual([{ text: "Four.", id: C }, { text: "Five.", id: ids[2] }]);
    // A newer write's Undo strip is left alone.
    f.on("POST", doneOf(OTHER), accepted(H, "done", OTHER, { due_at: "2026-11-07T22:40:08.000Z" }));
    await flow.write({ type: "done", chat: item("prose-chat") }, null);
    await queuedThenTurned("Six.");
    handOver(w);
    expect(flow.strip.get()?.text).toBe("Done for now \u00B7 ares-pipeline \u00B7 Undo");
    // The pairing ends while the flow keeps one text and the store another.
    await queuedThenTurned("Seven.");
    flow.close();
    handOver(w);
    expect([flow.takeTextsBack(TALK), w.cache.takeTurnedPositron()]).toEqual([[], []]);
  });
});
