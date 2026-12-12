// A chat as its screen shows it, as far as it is read (the system design's
// S7.2, S7.5; the design's 7.3; C1.6, C3.2): its messages read from hera
// into memory, where reading resumes, the composer's draft, the stream's
// messages merged, and a Positron chat's text held only while it may be
// shown. Groups of tests, each named for where its tests come from.
//
// The first is the plan's own cases; the next two are the cases of the fix
// wave that followed the whole-branch review, on the stored draft and on a
// Positron chat's composer. Each of the others is a Swift file's tests
// translated, each under its Swift name: an item the Swift takes from a
// manifest by id is the sample of that id (`chat-discussion` is
// ingest-worker-3's chat, `prose-page` the page that is a chat by its kind,
// `notice-stall` the notice); a moment is a number of milliseconds; a Swift
// test changes an item in place where here the item is copied with the
// change; and hera's answers are scripted.
//
// Where the web test differs from the Swift's, each for a rule of the web's:
// - No store holds a chat's messages (the design, 7.3). What the Swift keeps
//   in its store before a chat opens, hera serves here as the chat's page,
//   and every load reads that page; what the Swift hands a model as the
//   store's whole list after a sync (`messagesChanged`) is here the messages
//   a change of the stream brought (`changed`). So a Swift expectation that a
//   personal chat asked hera nothing has no counterpart, and the Swift's five
//   tests of the refill after a resync come to two: a resync reads the chat
//   again, and a read that failed runs again once hera is heard.
// - A chat that is not listed says `Offline: opens when hera answers` under
//   its composer when its page got no answer (the design, 7.3), where the
//   Swift says `Offline` with the last sync's time; a chat that is listed
//   says the connection's line, which the session composes and a test stubs
//   (the pre-flight's D13).
// - A chat's snapshot has one source, what the session holds of it
//   (`stored`), and the item whole is read as the session reads it (`whole`);
//   a test answers both from maps, and `trail` tells the reads of the item
//   among the requests in the order they were made.
// - John's own edit of the composer is `typed`, where the Swift's tests set
//   `draft`.
// - A send, a chip, Send again and leaving are the model's next part
//   (sending in a chat), and the lines of a Swift test that make one are
//   translated there.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7".
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { entryId } from "../../../src/core/chat/entries";
import type { ChatEntry } from "../../../src/core/chat/entries";
import { ChatModel } from "../../../src/core/chat/model";
import type { ChatDeps, ChatView } from "../../../src/core/chat/model";
import { answerBar } from "../../../src/core/item/answerBar";
import { AnswerFlow } from "../../../src/core/item/answerFlow";
import { GatewayClient } from "../../../src/core/net/client";
import { SETTLE_MS } from "../../../src/core/settle";
import { REST_MS } from "../../../src/core/stream/stillness";
import { STORES, openDb, requested } from "../../../src/core/store/db";
import { DraftStore } from "../../../src/core/store/drafts";
import { MarksStore } from "../../../src/core/store/marks";
import { Outbox } from "../../../src/core/store/outbox";
import type { OutboxEntry } from "../../../src/core/store/outbox";
import { NO_MARKS } from "../../../src/core/stream/local";
import type { ChatMessage, Delivery } from "../../../src/core/wire/events";
import { decodeItem, withheldForm } from "../../../src/core/wire/item";
import type { ChatInfo, Item, Marks } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { handover, rawMessagesOf, tapOf } from "../../support/chat";
import { TestClock, settle } from "../../support/clock";
import { GENERATOR_B64URL, T0, scalarOneKey } from "../../support/keys";
import { TestLocks } from "../../support/locks";
import { fixture } from "../../support/node";
import { refusal } from "../../support/pages";
import { ScriptedFetch } from "../../support/scriptedFetch";
import type { Answer as Scripted } from "../../support/scriptedFetch";

const ORIGIN = "http://127.0.0.1:7444";
const DEVICE = "7c1e2b9a40d3";

// The plan's chat, archive-migrate's, and the call that reads its messages.
const CHAT = "chat:e6f7a8b9-1794060000", MESSAGES = "/v1/chats/" + CHAT + "/messages";
// The Swift tests' chat, ingest-worker-3's, and its call; the page that is a chat by its kind; and the prose chat.
const TALK = "chat:48d63b54-1793914207", TALK_MESSAGES = "/v1/chats/" + TALK + "/messages";
const PAGE = "page:fedcba9876543210fedcba9876543210", PROSE = "chat:0a1b2c3d-1794000000";
// John's message of the plan's chat, and two ids more.
const JOHNS = "8e9f0a1b-2c3d-4e4f-9a5b-6c7d8e9f0a1b";
const A = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", B = "1a9f6b63-4d2e-4c9f-8b88-6e3d9f2a7c21";

// The lines the cases name. The connection's line is the session's to compose (D13), and is stubbed.
const OPENS = "Offline: opens when hera answers", OFFLINE = "Offline \u00B7 last synced 22:20", NOT_SENT = "Not sent \u00B7 Send";
const REVOKED = "This device was revoked.", IN_THE_PANE = "Answer at the terminal.";
const WORKING = "Working \u00B7 running tests \u00B7 6m";
// What a proxy between the page and hera answers of its own: a page, and no body of C0.6's.
const PROXYS_PAGE = "<html><head><title>502 Bad Gateway</title></head><body><center><h1>502 Bad Gateway</h1></center></body></html>";

// A change that brings nothing.
const NOTHING = { messages: [], resynced: false, unread: false };

// A decoded sample, with the keys of `overrides` in place of its own.
function item(name: string, overrides: Partial<Item> = {}): Item {
  return { ...decodeItem(parseJson(fixture(name))), ...overrides };
}

// `of` with the keys of `over` in place of its chat part's, and of its marks'.
const withChat = (of: Item, over: Partial<ChatInfo>): Item => ({ ...of, chat: of.chat === null ? null : { ...of.chat, ...over } });
const withMarks = (of: Item, over: Partial<Marks>): Item => ({ ...of, marks: { ...of.marks, ...over } });
const withTitle = (of: Item, title: string | null): Item => ({ ...of, asker: { ...of.asker, title } });

// The answer of `GET /v1/chats/{id}/messages`: `messages` and whether older ones remain.
const page = (messages: unknown[], more: boolean = false): Scripted => ({ status: 200, json: { messages, more } });

// `2026-11-07T22:{minute}:00.000Z`.
const time = (minute: number): string => "2026-11-07T22:" + String(minute).padStart(2, "0") + ":00.000Z";

// A message of the chat TALK as ChatModelContractTests.swift's `message`
// builds one: the agent's at 22:02 with the text `text`, in Markdown for the
// agent and plain for anyone else, unless `p` says otherwise.
function message(id: string, seq: number, p: { at?: string; from?: string; via?: string | null; text?: string | null; divider?: string | null;
  delivery?: Delivery | null; rev?: number } = {}): ChatMessage {
  const from = p.from ?? "agent";
  return { chat_id: TALK, message_id: id, seq, rev: p.rev ?? 1, from, via: p.via ?? null, device_id: null, at: p.at ?? time(2),
    text: p.text === undefined ? "text" : p.text, format: from === "agent" ? "markdown" : "plain", ask: null, binding: null, divider: p.divider ?? null,
    after_other_input: false, delivery: p.delivery ?? null, withheld: false };
}

// A delivery in `state`, with `line` under it.
function delivery(state: string, line: string | null = null): Delivery {
  return { state, wait: null, line, hold_id: null, due_at: null, saved_at: null, sent_at: null, replied_at: null, resend: false };
}

// `of` as the stream brings a Positron chat's message: withheld, without its text and its ask (C1.6).
const withheld = (of: ChatMessage): ChatMessage => ({ ...of, text: null, ask: null, withheld: true });

// The entries of `messages`, none folded, as a chat that lists them shows them.
const shown = (messages: ChatMessage[]): ChatEntry[] => messages.map((one) => ({ type: "message", message: one, folded: false }));

// A message's record as the outbox holds one, for the entries the cache's write of a Positron snapshot hands on.
function waiting(id: string, target: string, text: string): OutboxEntry {
  return { id, kind: "message", target, key: null, condition: null, path: null, digest: null, text, title: target, run: "rest",
    given_at: "2026-11-07T22:20:05.000Z", hold_ms: 3000, shown_message_id: null };
}

// The test's own world, made afresh for each test: a scripted hera behind a
// real client, the three stores and W2's flow on a database of their own,
// what the session answers a model from, and the clock at T0 in UTC.
let f: ScriptedFetch, clock: TestClock, db: IDBDatabase;
let marks: MarksStore, drafts: DraftStore, outbox: Outbox, flow: AnswerFlow;
// The flags the session answers from, the snapshots behind `stored`, the items behind `whole`, and how often each item was marked.
let offline: boolean, mayShow: boolean;
let snapshots: Map<string, Item>, wholes: Map<string, Item>, marked: Map<string, number>;
// How many requests had been made at each read of an item whole, with the item's id; what each such read waits for
// before it answers, null for nothing; and how often an input was noted.
let reads: { at: number; id: string }[], wholeHeld: Promise<void> | null, noted: number;
let deps: ChatDeps;

async function flowOver(over: { drafts?: DraftStore } = {}): Promise<AnswerFlow> {
  const identity = { deviceId: DEVICE, privateKey: await scalarOneKey(), point: GENERATOR_B64URL };
  const client = new GatewayClient({ fetch: f.fetch, origin: ORIGIN, identity: async () => identity, now: clock.now, setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout });
  const made = new AnswerFlow({ client, outbox, drafts: over.drafts ?? drafts, locks: new TestLocks().port(), holdMs: () => 3000, offline: () => offline,
    now: clock.now, timeZone: "UTC", deviceId: DEVICE });
  await made.start();
  return made;
}

beforeEach(async () => {
  f = new ScriptedFetch();
  clock = new TestClock(T0);
  db = await openDb(new IDBFactory());
  marks = new MarksStore(db, clock.now);
  drafts = new DraftStore(db);
  outbox = new Outbox(db, DEVICE);
  offline = false;
  mayShow = true;
  snapshots = new Map();
  wholes = new Map();
  marked = new Map();
  reads = [];
  wholeHeld = null;
  noted = 0;
  flow = await flowOver();
  deps = { flow, outbox, drafts, marks, stored: (id) => snapshots.get(id) ?? null,
    whole: async (id) => {
      reads.push({ at: f.requests.length, id });
      if (wholeHeld !== null) await wholeHeld;
      return { item: wholes.get(id) ?? null, live: !offline };
    },
    marksOf: (id) => marked.get(id) ?? 0, offline: () => offline, offlineLine: () => OFFLINE, mayShowPositronText: () => mayShow, now: clock.now,
    timeZone: "UTC", inputNoted: () => {
      noted += 1;
    }, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout };
});

// A model of `chat` over the test's world, loaded unless `load` is false.
async function open(chat: Item, load: boolean = true): Promise<ChatModel> {
  const model = new ChatModel(chat, deps);
  if (load) await model.load();
  return model;
}

const view = (of: ChatModel): ChatView => of.view.get();
const ids = (of: ChatModel): string[] => view(of).entries.map(entryId);

// What was asked of hera, in the order it was asked: each request's path, and `/v1/items/{id}` for each read of an item whole.
function trail(): string[] {
  const told: string[] = [];
  let next = 0;
  const readsUpTo = (count: number): void => {
    for (; next < reads.length && reads[next]!.at <= count; next += 1) told.push("/v1/items/" + reads[next]!.id);
  };
  f.requests.forEach((request, index) => {
    readsUpTo(index);
    told.push(request.path);
  });
  readsUpTo(f.requests.length);
  return told;
}

// Every record of the store `name` of the test's database, read in one transaction.
const recordsOf = (name: string): Promise<unknown[]> => requested(db.transaction(name).objectStore(name).getAll());

// What every store of the test's database holds, as one text.
async function stored(): Promise<string> {
  let text = "";
  for (const name of STORES) text += JSON.stringify(await recordsOf(name));
  return text;
}

// Holds every request of `method` to `path` until `open` is called, then answers each with `answer`.
function gate(method: string, path: string, answer: Scripted): { open: () => void } {
  let release: () => void = () => {};
  const waited = new Promise<void>((resolve) => {
    release = resolve;
  });
  f.on(method, path, () => waited.then(() => answer));
  return { open: () => release() };
}

describe("the plan's own cases", () => {
  it("aChatIsReadFromHeraIntoMemoryAndOpensAtItsFirstUnreadMessage", async () => {
    await marks.setLastSeen(CHAT, 2001);
    f.on("GET", MESSAGES, page(rawMessagesOf(CHAT)));
    const model = new ChatModel(item("chat-handover"), deps);
    expect(model.view.get()).toMatchObject({ listed: false, entries: [], title: "archive-migrate", navigationTitle: "archive-migrate", bottom: { type: "doneForNow" }, leaveTitle: "Done for now" });
    const views: ChatView[] = [];
    model.view.subscribe((next) => views.push(next));
    await model.load();
    const v = model.view.get();
    expect([v.listed, v.more, v.entries.map(entryId), v.firstUnreadId]).toEqual([true, false, ["m-2001", "m-2002", "8e9f0a1b-2c3d-4e4f-9a5b-6c7d8e9f0a1b", "m-2004"], "m-2002"]);
    // The first view that lists the chat says where reading resumes, and the load set the view that once.
    expect(views.map((one) => [one.listed, one.firstUnreadId])).toEqual([[true, "m-2002"]]);
    expect([v.quickReplies, v.liveLine, v.line]).toEqual([["Yes", "No"], null, null]);
    expect(f.requests.map((r) => r.path + "?" + r.query)).toEqual([MESSAGES + "?limit=200"]);
    for (const name of STORES) expect(JSON.stringify(await recordsOf(name)), name).not.toContain("41 GB");    // no message reaches a store (7.3)
    await model.markSeen();
    expect(await marks.lastSeen(CHAT)).toBe(2004);
    // The view is the model's one value: what it holds of the chat, and no confirmation asked.
    expect([v.id, v.positron, v.prompt, v.draft, model.chat.id]).toEqual([CHAT, false, null, "", CHAT]);
  });

  it("aChatNotListedSaysSoAndIsReadAgainOnceHeraIsHeard", async () => {
    f.on("GET", MESSAGES, { fail: true });
    const model = new ChatModel(item("chat-handover"), deps);
    await model.load();
    expect(model.view.get()).toMatchObject({ listed: false, entries: [], line: "Offline: opens when hera answers" });
    f.on("GET", MESSAGES, page(rawMessagesOf(CHAT)));
    model.heardHera(); await settle();
    expect(model.view.get()).toMatchObject({ listed: true, line: null });
    f.on("GET", MESSAGES, { status: 503, json: refusal("host_unreachable", "hera unreachable: not sent.") });
    model.changed({ messages: [], resynced: true, unread: false }); await settle();
    expect(model.view.get()).toMatchObject({ listed: true, line: "hera unreachable: not sent." });            // what it listed stays; the line says why it is not newer
    expect(ids(model)).toEqual(["m-2001", "m-2002", JOHNS, "m-2004"]);
    // hera heard again: the line goes at once, and the read that failed runs again.
    f.on("GET", MESSAGES, page(rawMessagesOf(CHAT)));
    model.heardHera();
    expect(view(model).line).toBeNull();
    await settle();
    expect(f.requests).toHaveLength(4);
    // Once a read has come, hera heard again reads nothing more.
    model.heardHera(); await settle();
    expect(f.requests).toHaveLength(4);
  });

  // Where reading resumes is said with the page that first lists the chat, whichever read brings it, by the mark its last load read.
  it("aChatFirstListedByAReadAfterItsLoadResumesAtTheMarkThatLoadRead", async () => {
    await marks.setLastSeen(CHAT, 2001);
    f.on("GET", MESSAGES, { fail: true });
    const model = await open(item("chat-handover"));
    expect(view(model)).toMatchObject({ listed: false, firstUnreadId: null, line: OPENS });
    const views: ChatView[] = [];
    model.view.subscribe((next) => views.push(next));
    f.on("GET", MESSAGES, page(rawMessagesOf(CHAT)));
    model.heardHera(); await settle();
    // The first view that lists the chat says so: no view lists it as read to its end.
    expect(views.filter((one) => one.listed).map((one) => one.firstUnreadId)).toEqual(["m-2002"]);
    expect(view(model)).toMatchObject({ listed: true, firstUnreadId: "m-2002" });
    // The place stands until the next load: neither the mark's own write nor a later read of the listed chat moves it.
    await model.markSeen();
    expect(await marks.lastSeen(CHAT)).toBe(2004);
    f.on("GET", MESSAGES, page(rawMessagesOf(CHAT).slice(2)));
    model.changed({ messages: [], resynced: true, unread: false }); await settle();
    expect([ids(model), view(model).firstUnreadId]).toEqual([[JOHNS, "m-2004"], "m-2002"]);
    await model.load();
    expect(view(model).firstUnreadId).toBeNull();
  });

  it("aMessageOfTheStreamJoinsAPersonalChatByItsIdAndItsHigherRev", async () => {
    f.on("GET", MESSAGES, page(rawMessagesOf(CHAT).slice(0, 3)));
    const model = await open(item("chat-handover"));
    expect(ids(model)).toEqual(["m-2001", "m-2002", JOHNS]);
    model.changed({ messages: [handover[3]!, message("m-1000", 1000)], resynced: false, unread: false });
    expect(ids(model)).toEqual(["m-2001", "m-2002", JOHNS, "m-2004"]);
    await settle();
    expect(f.requests).toHaveLength(1);
    const lineOf = (): string | null | undefined => {
      const entry = view(model).entries.find((one) => entryId(one) === JOHNS);
      return entry?.type === "message" ? entry.message.delivery?.line : undefined;
    };
    expect(lineOf()).toBe("Held: nothing sent");
    const sent: ChatMessage = { ...handover[2]!, rev: 2, delivery: delivery("sent", "Sent 22:05:20") };
    model.changed({ messages: [sent], resynced: false, unread: false });
    expect(lineOf()).toBe("Sent 22:05:20");
    model.changed({ messages: [handover[2]!], resynced: false, unread: false });
    expect(lineOf()).toBe("Sent 22:05:20");                                                              // the higher rev is kept
    // A message the chat holds at that `rev` changes nothing.
    const before = view(model);
    model.changed({ messages: [{ ...sent, delivery: delivery("replied", "Replied 22:06") }], resynced: false, unread: false });
    expect([view(model) === before, lineOf()]).toEqual([true, "Sent 22:05:20"]);
    await settle();
    expect(f.requests).toHaveLength(1);
    // A withheld message is never merged: it is a cause to read the chat again.
    f.on("GET", MESSAGES, page(rawMessagesOf(CHAT)));
    model.changed({ messages: [{ ...withheld(handover[3]!), rev: 2 }], resynced: false, unread: false });
    expect(view(model).entries.every((entry) => entry.type !== "message" || !entry.message.withheld)).toBe(true);
    await settle();
    expect(f.requests.map((r) => r.path)).toEqual([MESSAGES, MESSAGES]);
  });

  it("earlierMessagesAreReadPageByPageFromTheOldestPlaced", async () => {
    const raw = rawMessagesOf(CHAT);
    let earlier: Scripted = page([raw[0]], false);
    f.on("GET", MESSAGES, (request) => (request.query.includes("before=") ? earlier : page(raw.slice(1), true)));
    const model = await open(item("chat-handover"));
    expect([view(model).more, ids(model)]).toEqual([true, ["m-2002", JOHNS, "m-2004"]]);
    await model.loadEarlier();
    expect(f.requests.at(-1)?.query).toBe("before=2002&limit=200");
    expect([view(model).more, ids(model)]).toEqual([false, ["m-2001", "m-2002", JOHNS, "m-2004"]]);
    // With no more, nothing is asked.
    await model.loadEarlier();
    expect(f.requests).toHaveLength(2);
    // A page that brings only what the chat has, though it says more remain, ends the paging: no page is asked for again for ever.
    earlier = page([raw[1]], true);
    const second = await open(item("chat-handover"));
    expect(view(second).more).toBe(true);
    await second.loadEarlier();
    expect([view(second).more, ids(second)]).toEqual([false, ["m-2002", JOHNS, "m-2004"]]);
    await second.loadEarlier();
    expect(f.requests).toHaveLength(4);
  });

  it("earlierMessagesAreAskedForOnceAtATimeAndOnlyOfAChatThatIsListed", async () => {
    const raw = rawMessagesOf(CHAT);
    const unlisted = new ChatModel(item("chat-handover"), deps);
    await unlisted.loadEarlier();
    expect(f.requests).toHaveLength(0);
    f.on("GET", MESSAGES, page(raw.slice(1), true));
    const model = await open(item("chat-handover"));
    const held = gate("GET", MESSAGES, page([raw[0]], true));
    const first = model.loadEarlier(), second = model.loadEarlier();
    await settle();
    expect(f.requests).toHaveLength(2);
    held.open();
    await Promise.all([first, second]);
    expect([f.requests.length, view(model).more, ids(model)[0]]).toEqual([2, true, "m-2001"]);
    // A page that hera refuses says why, and leaves the chat as it was listed.
    f.on("GET", MESSAGES, { status: 503, json: refusal("host_unreachable", "hera unreachable: not sent.") });
    await model.loadEarlier();
    expect(view(model)).toMatchObject({ listed: true, more: true, line: "hera unreachable: not sent." });
    f.on("GET", MESSAGES, { fail: true });
    await model.loadEarlier();
    expect(view(model)).toMatchObject({ listed: true, more: true, line: OFFLINE });
    expect(ids(model)).toEqual(["m-2001", "m-2002", JOHNS, "m-2004"]);
  });

  it("aPositronChatsDraftIsNeverStored", async () => {
    const positron = item("chat-handover", { positron: true, withheld: true });
    wholes.set(CHAT, { ...item("chat-handover"), positron: true });
    f.on("GET", MESSAGES, page(rawMessagesOf(CHAT)));
    const model = new ChatModel(positron, deps);
    expect(model.view.get()).toMatchObject({ title: "Positron item", navigationTitle: "Positron item", positron: true });
    await model.load();
    expect(model.view.get()).toMatchObject({ title: "archive-migrate", navigationTitle: "Positron item", listed: true });
    model.typed("half a thought about lane seven");
    await settle();
    for (const name of STORES) expect(JSON.stringify(await recordsOf(name)), name).not.toMatch(/lane seven|41 GB|archive-migrate/);
    model.close();
    expect(new ChatModel(positron, deps).view.get().draft).toBe("");                                // it lived in the model alone
  });

  it("aFetchAskedForWhileAnotherIsOnItsWayRunsOnceThatOneEnds", async () => {
    const raw = rawMessagesOf(CHAT);
    const held = gate("GET", MESSAGES, page(raw.slice(0, 2)));
    const model = new ChatModel(item("chat-handover"), deps);
    const loading = model.load();
    await settle();
    expect(f.requests).toHaveLength(1);
    model.changed({ messages: [], resynced: true, unread: false });
    model.changed({ messages: [], resynced: true, unread: false });
    await settle();
    expect(f.requests).toHaveLength(1);
    f.on("GET", MESSAGES, page(raw));
    held.open();
    await loading;
    // One more, and no third: it read what hera had by then.
    expect([f.requests.length, ids(model)]).toEqual([2, ["m-2001", "m-2002", JOHNS, "m-2004"]]);
  });

  it("whatTheStreamBroughtWhileAPageWasOnItsWayIsKeptWithThePage", async () => {
    const raw = rawMessagesOf(CHAT);
    const held = gate("GET", MESSAGES, page(raw.slice(0, 3)));
    const model = new ChatModel(item("chat-handover"), deps);
    const loading = model.load();
    await settle();
    const sent: ChatMessage = { ...handover[2]!, rev: 2, delivery: delivery("sent", "Sent 22:05:20") };
    model.changed({ messages: [handover[3]!, sent], resynced: false, unread: false });
    // A chat that is not listed lists nothing, whatever the stream has brought of it.
    expect(view(model)).toMatchObject({ listed: false, entries: [] });
    held.open();
    await loading;
    expect(ids(model)).toEqual(["m-2001", "m-2002", JOHNS, "m-2004"]);
    const johns = view(model).entries[2];
    expect(johns?.type === "message" ? johns.message.delivery?.line : null).toBe("Sent 22:05:20");
    expect(view(model).firstUnreadId).toBe("m-2001");
  });

  // The pre-flight's D11: what a call came to is read by the flow's one rule.
  it("aReadThatCameToNothingIsReadByTheFlowsRule", async () => {
    // A proxy's 502 is no answer of hera's.
    f.on("GET", MESSAGES, { status: 502, text: PROXYS_PAGE });
    const model = await open(item("chat-handover"));
    expect(view(model)).toMatchObject({ listed: false, line: OPENS });
    // A proxy's answer under 500 is a refusal with no code: the device's own line, and nothing concluded.
    f.on("GET", MESSAGES, { status: 404, text: PROXYS_PAGE });
    await model.load();
    expect(view(model)).toMatchObject({ listed: false, line: "Not sent: hera refused (404)" });
    // A 2xx that is no page is no answer either.
    f.on("GET", MESSAGES, { status: 200, json: { more: false } });
    await model.load();
    expect(view(model)).toMatchObject({ listed: false, line: OPENS });
    // Each is read again once hera is heard.
    f.on("GET", MESSAGES, page(rawMessagesOf(CHAT)));
    model.heardHera(); await settle();
    expect(view(model)).toMatchObject({ listed: true, line: null });
    // A message of the page that cannot be read costs no other.
    f.on("GET", MESSAGES, page([{ message_id: "m-9" }, ...rawMessagesOf(CHAT).slice(0, 1)]));
    await model.load();
    expect(ids(model)).toEqual(["m-2001"]);
    // Once the pairing has ended nothing is asked, and the line says so.
    flow.close();
    await model.load();
    expect([view(model).line, f.requests.length]).toEqual([REVOKED, 5]);
    model.heardHera(); await settle();
    expect(f.requests).toHaveLength(5);
  });

  // The pre-flight's D7: an item of kind chat whose id is no `chat:` id.
  it("aPageThatIsAChatByItsKindAsksHeraNothing", async () => {
    const model = await open(item("prose-page"));
    await model.loadEarlier();
    model.changed({ messages: [], resynced: true, unread: false });
    model.heardHera();
    await model.markSeen();
    await settle();
    expect(f.requests).toHaveLength(0);
    expect(view(model)).toMatchObject({ id: PAGE, listed: false, entries: [], more: false, line: null, quickReplies: [], leaveTitle: "Mark read",
      bottom: { type: "needsPane", reason: "Answer in the pane" }, title: "mail-dev", firstUnreadId: null });
    // Whatever its chat part says, it takes no text.
    const routed = await open(withMarks(withChat(item("prose-page"), { route: "discussion", quick_replies: ["Yes", "No"] }), { needs_pane: null }));
    expect(view(routed)).toMatchObject({ bottom: { type: "needsPane", reason: IN_THE_PANE }, quickReplies: [] });
    expect(f.requests).toHaveLength(0);
  });

  it("theBottomOfAChatOutOfTheStreamOffersNext", async () => {
    f.on("GET", MESSAGES, page([]));
    const model = await open(item("chat-handover", { stream: null }));
    expect(view(model).bottom).toEqual({ type: "next" });
    model.typed("x");
    expect(view(model).bottom).toEqual({ type: "send" });
    model.typed("");
    expect(view(model).bottom).toEqual({ type: "next" });
  });

  it("whatIsTypedIsTakenWithoutLoneSurrogatesAndIsAnInputOnlyWhereItChangesTheComposer", async () => {
    f.on("GET", MESSAGES, page([]));
    const model = await open(item("chat-handover"));
    model.typed("a\uD83Db");
    expect([view(model).draft, noted]).toEqual(["ab", 1]);
    await settle();
    expect(await drafts.get(CHAT)).toBe("ab");
    // A write of the text the composer holds changes nothing.
    const before = view(model);
    model.typed("ab");
    model.typed("a\uDE00b");
    expect([view(model) === before, noted]).toEqual([true, 1]);
    // A whole pair is a character, and stays.
    model.typed("ab \uD83D\uDE00");
    expect([view(model).draft, noted]).toEqual(["ab \uD83D\uDE00", 2]);
    // Text the model itself puts into the composer is no input.
    model.takeBack("back", null);
    expect([view(model).draft, noted]).toEqual(["back\nab \uD83D\uDE00", 2]);
  });

  it("textPutBackStandsBeforeWhatTheComposerHoldsUnderItsLineAndAPersonalChatsIsStored", async () => {
    f.on("GET", MESSAGES, page([]));
    const model = await open(item("chat-handover"));
    model.takeBack("Migrate tonight.", NOT_SENT, A);
    expect(view(model)).toMatchObject({ draft: "Migrate tonight.", line: NOT_SENT, bottom: { type: "send" }, quickReplies: [] });
    model.takeBack("And the cache size?", null);
    expect(view(model)).toMatchObject({ draft: "And the cache size?\nMigrate tonight.", line: null });
    await settle();
    expect(await drafts.get(CHAT)).toBe("And the cache size?\nMigrate tonight.");
    // The chat is first the kind its newest snapshot says: text that comes back as the chat turns Positron is not stored.
    snapshots.set(CHAT, withheldForm(item("chat-handover", { positron: true, rev: 2 })));
    await drafts.set(CHAT, null, { positron: false });                                                                     // the cache's own write took the draft
    mayShow = false;
    model.takeBack("Skip the three.", NOT_SENT, B);
    await settle();
    expect(view(model)).toMatchObject({ positron: true, draft: "Skip the three.\nAnd the cache size?\nMigrate tonight.", line: NOT_SENT });
    expect(await stored()).not.toMatch(/Skip the three|cache size|Migrate tonight/);
  });

  // The pre-flight's D3: a text that came back from the outbox keeps its message id, and hera's list may show that message all the same.
  it("textThatCameBackUnderItsIdLeavesTheComposerOnceHeraListsItsMessage", async () => {
    f.on("GET", MESSAGES, page(rawMessagesOf(CHAT).slice(0, 2)));
    const model = await open(item("chat-handover"));
    model.takeBack("Migrate tonight.", NOT_SENT, JOHNS);
    await settle();
    expect(await drafts.get(CHAT)).toBe("Migrate tonight.");
    model.changed({ messages: [handover[2]!], resynced: false, unread: false });
    expect(view(model)).toMatchObject({ draft: "", line: null, bottom: { type: "doneForNow" } });
    expect(ids(model)).toEqual(["m-2001", "m-2002", JOHNS]);
    await settle();
    expect(await drafts.get(CHAT)).toBeNull();
    // The pair went with that: the same words typed anew are John's own, and stay whatever hera lists.
    model.typed("Migrate tonight.");
    model.changed({ messages: [{ ...handover[2]!, rev: 2 }], resynced: false, unread: false });
    expect(view(model).draft).toBe("Migrate tonight.");
  });

  it("textThatCameBackAndWasEditedStaysWhenHeraListsItsMessage", async () => {
    // A page lists the message, as a stream's event does.
    f.on("GET", MESSAGES, page(rawMessagesOf(CHAT).slice(0, 2)));
    const model = await open(item("chat-handover"));
    model.takeBack("Migrate tonight.", NOT_SENT, JOHNS);
    model.typed("Migrate tonight. And tell me when.");
    f.on("GET", MESSAGES, page(rawMessagesOf(CHAT)));
    await model.load();
    expect(view(model)).toMatchObject({ draft: "Migrate tonight. And tell me when.", line: NOT_SENT });
    expect(ids(model)).toContain(JOHNS);
    // A message that was undone is not listed: its pair goes, since hera has bound the id, and the composer keeps its words.
    model.typed("");
    await settle();
    const other = await open(item("chat-handover"));
    other.takeBack("Skip the three.", NOT_SENT, A);
    other.changed({ messages: [{ ...handover[2]!, message_id: A, text: "Skip the three.", delivery: delivery("cancelled") }], resynced: false, unread: false });
    expect(view(other)).toMatchObject({ draft: "Skip the three.", line: NOT_SENT });
    expect(ids(other)).not.toContain(A);
  });

  // The pre-flight's D3 (2) in its other order: hera's list shows the message before its text comes back.
  it("textThatComesBackUnderTheIdOfAMessageHeraAlreadyListsStaysOutOfTheComposer", async () => {
    f.on("GET", MESSAGES, page(rawMessagesOf(CHAT)));
    const model = await open(item("chat-handover"));
    expect(ids(model)).toContain(JOHNS);
    model.takeBack("Migrate tonight.", NOT_SENT, JOHNS);
    expect(view(model)).toMatchObject({ draft: "", line: null, bottom: { type: "doneForNow" }, quickReplies: ["Yes", "No"] });
    await settle();
    expect(await drafts.get(CHAT)).toBeNull();
    // What the composer holds, and the line under it, are left as they were.
    model.typed("typed since");
    model.takeBack("And when?", NOT_SENT);
    model.takeBack("Migrate tonight.", null, JOHNS);
    expect(view(model)).toMatchObject({ draft: "And when?\ntyped since", line: NOT_SENT });
    // No pair was kept: the same words typed anew are John's own, and stay whatever hera lists.
    model.typed("Migrate tonight.");
    model.changed({ messages: [{ ...handover[2]!, rev: 2 }], resynced: false, unread: false });
    expect(view(model).draft).toBe("Migrate tonight.");
    model.typed("");
    await settle();
    // The same for a text the flow kept for the chat, which a load takes.
    const positron = await open(item("chat-handover", { positron: true }));
    flow.messagesTurnedPositron([waiting(JOHNS, CHAT, "Migrate tonight."), waiting(B, CHAT, "And the cache size?")]);
    await positron.load();
    expect(view(positron)).toMatchObject({ draft: "And the cache size?", line: NOT_SENT });
    expect(flow.takeTextsBack(CHAT)).toEqual([]);
    // A message that was undone is not listed: its words come back, and no pair is kept, since hera has bound the id,
    // whatever hera says of that id later.
    const undone = await open(item("chat-handover"));
    const cancelled: ChatMessage = { ...handover[2]!, message_id: A, text: "Skip the three.", delivery: delivery("cancelled") };
    undone.changed({ messages: [cancelled], resynced: false, unread: false });
    expect(ids(undone)).not.toContain(A);
    undone.takeBack("Skip the three.", NOT_SENT, A);
    expect(view(undone)).toMatchObject({ draft: "Skip the three.", line: NOT_SENT });
    undone.changed({ messages: [{ ...cancelled, rev: 2, delivery: delivery("sent") }], resynced: false, unread: false });
    expect(view(undone)).toMatchObject({ draft: "Skip the three.", line: NOT_SENT });
  });

  it("aChatsLoadTakesTheTextsTheFlowKeptForIt", async () => {
    // A Positron chat's, which the flow keeps in memory when the chat turned Positron with messages waiting (C3.4).
    flow.messagesTurnedPositron([waiting(A, CHAT, "first"), waiting(B, CHAT, "second")]);
    f.on("GET", MESSAGES, page([]));
    const positron = new ChatModel(withheldForm(item("chat-handover", { positron: true })), deps);
    positron.typed("typed since");
    // While the page may show no Positron text, nothing is taken and nothing is asked.
    mayShow = false;
    await positron.load();
    expect([view(positron).draft, f.requests.length, reads.length]).toEqual(["typed since", 0, 0]);
    mayShow = true;
    await positron.load();
    expect(view(positron)).toMatchObject({ draft: "first\nsecond\ntyped since", line: NOT_SENT, listed: true });
    expect(flow.takeTextsBack(CHAT)).toEqual([]);
    await settle();
    expect(await stored()).not.toMatch(/first|second|typed since/);
    // A personal chat's: the stored draft first, where the composer is empty, then each text before it.
    class Full extends DraftStore {
      override set(): Promise<void> {
        return Promise.reject(new Error("the quota is reached"));
      }
    }
    const cramped = await flowOver({ drafts: new Full(db) });
    await drafts.set(TALK, "kept draft", { positron: false });
    await cramped.putTextBack("came back", TALK, null, true);
    f.on("GET", TALK_MESSAGES, page([]));
    const personal = new ChatModel(item("chat-discussion"), { ...deps, flow: cramped });
    await personal.load();
    expect(view(personal)).toMatchObject({ draft: "came back\nkept draft", line: NOT_SENT, bottom: { type: "send" } });
    await settle();
    expect(await drafts.get(TALK)).toBe("came back\nkept draft");
  });

  it("aChatThatTurnsPositronDropsItsMessagesAndKeepsItsComposerInMemory", async () => {
    f.on("GET", MESSAGES, page(rawMessagesOf(CHAT)));
    const model = await open(item("chat-handover"));
    model.typed("half a thought");
    await settle();
    expect(await drafts.get(CHAT)).toBe("half a thought");
    const turned = item("chat-handover", { positron: true, rev: 2 });
    snapshots.set(CHAT, withheldForm(turned));
    await drafts.set(CHAT, null, { positron: false });                                                                     // the cache's own write took the draft
    mayShow = false;
    model.changed(NOTHING);
    expect(view(model)).toMatchObject({ positron: true, listed: false, entries: [], firstUnreadId: null, title: "Positron item", quickReplies: [],
      draft: "half a thought", bottom: { type: "send" } });
    model.typed("half a thought, and more");
    await settle();
    expect([f.requests.length, reads.length, await drafts.get(CHAT)]).toEqual([1, 0, null]);
    // Once the page may show Positron text, a load reads the chat and its messages into memory.
    mayShow = true;
    wholes.set(CHAT, turned);
    await model.load();
    expect(view(model)).toMatchObject({ positron: true, listed: true, title: "archive-migrate", draft: "half a thought, and more" });
    expect(trail()).toEqual([MESSAGES, "/v1/items/" + CHAT, MESSAGES]);
    expect(await stored()).not.toMatch(/half a thought|41 GB|archive-migrate/);
  });

  it("aChatThatTurnsPositronWhileItMayBeShownIsReadAtOnceAndAPageOnItsWayIsDropped", async () => {
    const raw = rawMessagesOf(CHAT);
    await marks.setLastSeen(CHAT, 2001);
    f.on("GET", MESSAGES, page(raw.slice(0, 1)));
    const model = await open(item("chat-handover"));
    expect(view(model).firstUnreadId).toBeNull();
    // A read of the personal chat is on its way as the chat turns.
    const held = gate("GET", MESSAGES, page(raw.slice(0, 2)));
    model.changed({ messages: [], resynced: true, unread: false });
    await settle();
    expect(f.requests).toHaveLength(2);
    const turned = item("chat-handover", { positron: true, rev: 2 });
    snapshots.set(CHAT, withheldForm(turned));
    wholes.set(CHAT, turned);
    model.changed(NOTHING);
    expect(view(model)).toMatchObject({ positron: true, listed: false, entries: [], firstUnreadId: null });
    f.on("GET", MESSAGES, page(raw));
    held.open();
    await settle();
    expect(trail()).toEqual([MESSAGES, MESSAGES, "/v1/items/" + CHAT, MESSAGES]);
    expect(view(model)).toMatchObject({ positron: true, listed: true, title: "archive-migrate" });
    expect(ids(model)).toEqual(["m-2001", "m-2002", JOHNS, "m-2004"]);
    // The read that lists it again is no load: reading resumes by the mark the last load read.
    expect(view(model).firstUnreadId).toBe("m-2002");
  });

  it("aChatNoLongerPositronIsAPersonalChatWhoseComposerIsStored", async () => {
    const positron = item("chat-handover", { positron: true });
    f.on("GET", MESSAGES, page(rawMessagesOf(CHAT)));
    const model = await open(positron);
    model.typed("half a thought");
    await settle();
    expect(await drafts.get(CHAT)).toBeNull();
    snapshots.set(CHAT, item("chat-handover", { rev: 2 }));
    model.changed(NOTHING);
    expect(view(model)).toMatchObject({ positron: false, listed: true, navigationTitle: "archive-migrate", draft: "half a thought" });
    await settle();
    expect(await drafts.get(CHAT)).toBe("half a thought");
    // It is no Positron chat's text any more: a purge leaves it as it is.
    model.forgetPositronText();
    expect(view(model)).toMatchObject({ listed: true, draft: "half a thought" });
    expect(ids(model)).toHaveLength(4);
    // One that was not listed is read as a personal chat is.
    const unread = new ChatModel(withheldForm(positron), deps);
    unread.changed(NOTHING);
    await settle();
    expect([view(unread).listed, view(unread).positron]).toEqual([true, false]);
  });

  // The pre-flight's D25: a snapshot hera has replaced with one that could not be read keeps its `rev`, and is not answered from.
  it("aSupersededSnapshotNeedsThePaneUntilAReadableOneComes", async () => {
    f.on("GET", MESSAGES, page(rawMessagesOf(CHAT)));
    const model = await open(item("chat-handover"));
    expect(view(model).bottom).toEqual({ type: "doneForNow" });
    snapshots.set(CHAT, item("chat-handover", { superseded: true }));
    marked.set(CHAT, 1);
    model.changed({ messages: [], resynced: false, unread: true });
    expect(view(model)).toMatchObject({ bottom: { type: "needsPane", reason: IN_THE_PANE }, quickReplies: [], listed: true });
    model.typed("hello");
    expect(view(model).bottom).toEqual({ type: "needsPane", reason: IN_THE_PANE });
    model.typed("");
    snapshots.set(CHAT, item("chat-handover", { rev: 2 }));
    model.changed(NOTHING);
    expect(view(model)).toMatchObject({ bottom: { type: "doneForNow" }, quickReplies: ["Yes", "No"] });
  });

  it("aPositronChatLetsItsWholeCopyGoOnceTheSessionMarksItSuperseded", async () => {
    // The copy held is above the snapshot by its `rev`, and was read before hera's latest word of the chat.
    const whole = item("chat-handover", { positron: true, rev: 3 });
    snapshots.set(CHAT, withheldForm(item("chat-handover", { positron: true })));
    f.on("GET", MESSAGES, page(rawMessagesOf(CHAT)));
    const model = await open(whole);
    expect(view(model)).toMatchObject({ title: "archive-migrate", bottom: { type: "doneForNow" }, listed: true });
    expect(trail()).toEqual([MESSAGES]);
    snapshots.set(CHAT, withheldForm(item("chat-handover", { positron: true, superseded: true })));
    marked.set(CHAT, 1);
    model.changed({ messages: [], resynced: false, unread: true });
    expect(view(model)).toMatchObject({ title: "Positron item", bottom: { type: "needsPane", reason: IN_THE_PANE }, quickReplies: [] });
    // The item is read again; a copy that is not above the marked snapshot is the version before, and is not taken.
    await settle();
    expect(trail()).toEqual([MESSAGES, "/v1/items/" + CHAT, MESSAGES]);
    expect(view(model).bottom).toEqual({ type: "needsPane", reason: IN_THE_PANE });
    wholes.set(CHAT, item("chat-handover", { positron: true, rev: 1 }));
    await model.load();
    expect(view(model)).toMatchObject({ title: "Positron item", bottom: { type: "needsPane", reason: IN_THE_PANE } });
    // One read after it, above the snapshot, is the chat as hera holds it.
    wholes.set(CHAT, item("chat-handover", { positron: true, rev: 4 }));
    await model.load();
    expect(view(model)).toMatchObject({ title: "archive-migrate", bottom: { type: "doneForNow" }, quickReplies: ["Yes", "No"] });
  });

  // A whole copy is taken only where it stands against the copy held and against the session's snapshot as it is by then.
  it("aCopyOfThePositronChatThatIsBehindWhatIsHeldOrMarkedIsNotTaken", async () => {
    const whole = item("chat-handover", { positron: true });
    f.on("GET", MESSAGES, page(rawMessagesOf(CHAT)));
    // The session marks the chat's snapshot as superseded while the item is read, and the read brings the version before.
    wholes.set(CHAT, whole);
    let release: () => void = () => {};
    wholeHeld = new Promise<void>((resolve) => {
      release = resolve;
    });
    const raced = new ChatModel(withheldForm(whole), deps);
    const loading = raced.load();
    await settle();
    expect([reads.length, f.requests.length]).toEqual([1, 0]);
    snapshots.set(CHAT, withheldForm(item("chat-handover", { positron: true, superseded: true })));
    release();
    await loading;
    expect([raced.chat.withheld, view(raced).title, view(raced).listed]).toEqual([true, "Positron item", true]);
    // The copy held is of a later `rev` than the one the read brings.
    wholeHeld = null;
    snapshots.clear();
    const model = await open(item("chat-handover", { positron: true, rev: 3 }));
    model.forgetPositronText();
    wholes.set(CHAT, item("chat-handover", { positron: true, rev: 2 }));
    await model.load();
    expect([model.chat.rev, model.chat.withheld, view(model).title, view(model).listed]).toEqual([3, true, "Positron item", true]);
    wholes.set(CHAT, item("chat-handover", { positron: true, rev: 3 }));
    await model.load();
    expect([model.chat.withheld, view(model).title]).toEqual([false, "archive-migrate"]);
  });

  it("aReadThatIsNoCopyOfThisPositronChatWithItsTextIsNotTaken", async () => {
    f.on("GET", MESSAGES, page(rawMessagesOf(CHAT)));
    const held = withheldForm(item("chat-handover", { positron: true }));
    const model = new ChatModel(held, deps);
    // Another item's, a copy without its text, and one that says the chat is personal: the stream's snapshot brings that turn.
    for (const read of [item("chat-discussion", { positron: true, rev: 9 }), withheldForm(item("chat-handover", { positron: true, rev: 9 })),
      item("chat-handover", { rev: 9 })]) {
      wholes.set(CHAT, read);
      await model.load();
      expect([model.chat === held, view(model).title, view(model).positron], read.id + " " + String(read.withheld)).toEqual([true, "Positron item", true]);
    }
    // The chat turned personal while the item was read: the copy that comes back, a Positron chat's, is not the chat's.
    let release: () => void = () => {};
    wholeHeld = new Promise<void>((resolve) => {
      release = resolve;
    });
    wholes.set(CHAT, item("chat-handover", { positron: true, rev: 9 }));
    const loading = model.load();
    await settle();
    expect(reads).toHaveLength(4);
    snapshots.set(CHAT, item("chat-handover", { rev: 2 }));
    model.changed(NOTHING);
    release();
    await loading;
    expect([model.chat.rev, view(model).positron, view(model).listed]).toEqual([2, false, true]);
  });

  it("aReadOfThePositronChatItselfThatComesBackAfterAPurgeIsDropped", async () => {
    const whole = item("chat-handover", { positron: true });
    wholes.set(CHAT, whole);
    f.on("GET", MESSAGES, page(rawMessagesOf(CHAT)));
    let release: () => void = () => {};
    wholeHeld = new Promise<void>((resolve) => {
      release = resolve;
    });
    const model = new ChatModel(withheldForm(whole), deps);
    const loading = model.load();
    await settle();
    expect(reads).toHaveLength(1);
    model.forgetPositronText();
    release();
    await loading;
    await settle();
    // Nothing of it is held, and its messages were not asked for.
    expect([model.chat.withheld, model.chat.asker.title, f.requests.length]).toEqual([true, null, 0]);
    expect(view(model)).toMatchObject({ title: "Positron item", listed: false, quickReplies: [] });
  });

  // The pre-flight's D2, as John ruled it (J40): his own words for a Positron chat stay in memory through a purge, the text
  // that came back to its composer with them, under its id and its line.
  it("aPurgeKeepsWhatCameBackToAPositronChatsComposerWithItsIdAndItsLine", async () => {
    const positron = item("chat-handover", { positron: true });
    f.on("GET", MESSAGES, page(rawMessagesOf(CHAT).slice(0, 2)));
    const model = await open(positron);
    model.takeBack("Migrate tonight.", NOT_SENT, JOHNS);
    expect(view(model)).toMatchObject({ draft: "Migrate tonight.", line: NOT_SENT });
    model.forgetPositronText();
    expect(view(model)).toMatchObject({ title: "Positron item", listed: false, entries: [], draft: "Migrate tonight.", line: NOT_SENT,
      bottom: { type: "send" } });
    await settle();
    expect(await stored()).not.toMatch(/Migrate tonight/);
    // The pair stayed too: once the chat is read again and hera's list shows the message of that id, the words are in
    // the chat, and leave the composer with their line.
    wholes.set(CHAT, positron);
    f.on("GET", MESSAGES, page(rawMessagesOf(CHAT)));
    await model.load();
    expect(ids(model)).toContain(JOHNS);
    expect(view(model)).toMatchObject({ draft: "", line: null, bottom: { type: "doneForNow" } });
  });

  it("aPositronChatReadsNothingWhileThePageMayShowNoPositronText", async () => {
    const positron = item("chat-handover", { positron: true });
    f.on("GET", MESSAGES, page(rawMessagesOf(CHAT).slice(0, 3)));
    const model = await open(positron);
    expect(f.requests).toHaveLength(1);
    // The page may show none any more, and the model has not been told to forget yet: the stream's news asks hera nothing.
    mayShow = false;
    model.changed({ messages: [withheld(handover[3]!)], resynced: true, unread: false });
    model.heardHera();
    await settle();
    expect([f.requests.length, reads.length]).toEqual([1, 0]);
  });

  // The lines' rule: the line about the last send and the connection's, the newer of the two, and the other once the newer clears.
  it("theNewerOfTheSendsLineAndTheConnectionsShows", async () => {
    f.on("GET", MESSAGES, page(rawMessagesOf(CHAT)));
    const model = await open(item("chat-handover"));
    model.takeBack("Migrate tonight.", NOT_SENT);
    expect(view(model).line).toBe(NOT_SENT);
    f.on("GET", MESSAGES, { fail: true });
    await model.load();
    expect(view(model).line).toBe(OFFLINE);
    model.takeBack("And the cache size?", NOT_SENT);
    expect(view(model).line).toBe(NOT_SENT);
    // hera heard clears the connection's line alone.
    model.takeBack("And when?", NOT_SENT);
    f.on("GET", MESSAGES, { fail: true });
    model.changed({ messages: [], resynced: true, unread: false });
    await settle();
    expect(view(model).line).toBe(OFFLINE);
    f.on("GET", MESSAGES, page(rawMessagesOf(CHAT)));
    model.heardHera();
    expect(view(model).line).toBe(NOT_SENT);
    await settle();
    expect(view(model).line).toBe(NOT_SENT);
    f.on("GET", MESSAGES, { fail: true });
    await model.load();
    expect(view(model).line).toBe(OFFLINE);
    f.on("GET", MESSAGES, page(rawMessagesOf(CHAT)));
    await model.load();
    expect(view(model).line).toBe(NOT_SENT);
  });

  // The pre-flight's D4: the bottom's controls that start a write wait once the bottom has moved.
  it("theBottomsControlsWaitOnceItHasMovedButNotForJohnsOwnTyping", async () => {
    f.on("GET", MESSAGES, page(rawMessagesOf(CHAT)));
    const model = new ChatModel(item("chat-handover"), deps);
    // The first drawing is a move.
    expect(view(model).waits).toBe(true);
    await clock.advance(SETTLE_MS - 1);
    expect(view(model).waits).toBe(true);
    await clock.advance(1);
    expect(view(model).waits).toBe(false);
    // The chat is listed.
    await model.load();
    expect(view(model)).toMatchObject({ listed: true, waits: true });
    await clock.advance(SETTLE_MS);
    expect(view(model).waits).toBe(false);
    // John's own typing changes what is under the composer, and holds nothing.
    model.typed("x");
    expect(view(model)).toMatchObject({ bottom: { type: "send" }, quickReplies: [], waits: false });
    model.typed("");
    expect(view(model)).toMatchObject({ bottom: { type: "doneForNow" }, quickReplies: ["Yes", "No"], waits: false });
    // Text put back changes it under his finger.
    model.takeBack("back", null);
    expect(view(model)).toMatchObject({ bottom: { type: "send" }, waits: true });
    await clock.advance(SETTLE_MS);
    expect(view(model).waits).toBe(false);
    model.typed("");
    // The chips' words change.
    snapshots.set(CHAT, withChat(item("chat-handover", { rev: 2 }), { quick_replies: ["Go on"] }));
    model.changed(NOTHING);
    expect(view(model)).toMatchObject({ quickReplies: ["Go on"], waits: true });
    // That move came by hera's word and by no act of his: it is waited out for the rest time, and not for the settle time (J139).
    await clock.advance(SETTLE_MS);
    expect(view(model).waits).toBe(true);
    await clock.advance(REST_MS - SETTLE_MS - 1);
    expect(view(model).waits).toBe(true);
    await clock.advance(1);
    expect(view(model).waits).toBe(false);
    // A snapshot that changes nothing of the bottom moves nothing.
    snapshots.set(CHAT, withChat(item("chat-handover", { rev: 3 }), { quick_replies: ["Go on"], turn: "agent", live_line: WORKING }));
    model.changed(NOTHING);
    expect(view(model)).toMatchObject({ liveLine: WORKING, waits: false });
    // Whatever else shares the bottom moves the one clock, and the view says so until the wait has had its time.
    model.still.moved();
    expect(view(model).waits).toBe(true);
    await clock.advance(100);
    model.still.moved();
    await clock.advance(SETTLE_MS - 100);
    expect(view(model).waits).toBe(true);
    await clock.advance(100);
    expect(view(model).waits).toBe(false);
    // A closed model keeps no timer.
    model.still.moved();
    expect(clock.pending).toBe(1);
    model.close();
    expect(clock.pending).toBe(0);
  });

  it("aClosedModelTakesNothingAndWritesNothing", async () => {
    const held = gate("GET", MESSAGES, page(rawMessagesOf(CHAT)));
    const model = new ChatModel(item("chat-handover"), deps);
    model.typed("kept");
    await settle();
    const loading = model.load();
    await settle();
    expect(f.requests).toHaveLength(1);
    model.close();
    const before = view(model);
    held.open();
    await loading;
    model.typed("after");
    model.takeBack("back", NOT_SENT, A);
    model.changed({ messages: [handover[3]!], resynced: true, unread: false });
    model.heardHera();
    model.forgetPositronText();
    await model.load();
    await model.loadEarlier();
    await model.markSeen();
    await settle();
    expect(view(model) === before).toBe(true);
    expect([before.listed, before.draft, f.requests.length, await drafts.get(CHAT), await marks.lastSeen(CHAT)]).toEqual([false, "kept", 1, "kept", null]);
    // A store that takes no write after the pairing's end fails nothing.
    const late = await open(item("chat-handover"));
    marks.end();
    drafts.end();
    late.typed("too late");
    await late.markSeen();
    await settle();
    expect(view(late).draft).toBe("too late");
  });
});

// The fix wave that followed the whole-branch review of W3, its ruling W5
// (the parked finding F1, widened by the minor m1): nothing the composer
// takes before the first read of the stored draft costs John that draft. A
// personal chat's half-written words are the one thing the store keeps for
// him (the design, 7.3); the composer's own write, made before the load had
// read them, wrote over them.
describe("the fix wave's cases: the stored draft and what the composer took before it was read", () => {
  // The texts the store of drafts was asked to keep, in their order.
  function writes(): { texts: () => (string | null)[] } {
    const spied = vi.spyOn(drafts, "set");
    return { texts: () => spied.mock.calls.map(([, text]) => text) };
  }

  it("aTextHandedBackBeforeTheStoredDraftIsReadStandsBeforeIt", async () => {
    await drafts.set(TALK, "old words", { positron: false });
    f.on("GET", TALK_MESSAGES, page([]));
    const written = writes();
    const model = new ChatModel(item("chat-discussion"), deps);
    const loading = model.load();
    model.takeBack("Waited.", NOT_SENT, A);
    // Nothing is written until the store has been read.
    expect([view(model).draft, written.texts()]).toEqual(["Waited.", []]);
    await loading;
    await settle();
    expect([view(model).draft, view(model).line, view(model).bottom]).toEqual(["Waited.\nold words", NOT_SENT, { type: "send" }]);
    expect([await drafts.get(TALK), written.texts()]).toEqual(["Waited.\nold words", ["Waited.\nold words"]]);
  });

  it("aKeyTypedBeforeTheStoredDraftIsReadCostsNothing", async () => {
    await drafts.set(TALK, "old words", { positron: false });
    f.on("GET", TALK_MESSAGES, page([]));
    const written = writes();
    const model = new ChatModel(item("chat-discussion"), deps);
    const loading = model.load();
    model.typed("x");
    expect([view(model).draft, noted, written.texts()]).toEqual(["x", 1, []]);
    await loading;
    await settle();
    expect([view(model).draft, await drafts.get(TALK), written.texts()]).toEqual(["x\nold words", "x\nold words", ["x\nold words"]]);
    // From then on each edit is written as it is made.
    model.typed("x\nold words, and new");
    expect(written.texts()).toEqual(["x\nold words", "x\nold words, and new"]);
    await settle();
    expect(await drafts.get(TALK)).toBe("x\nold words, and new");
  });

  // The fix wave's W7: the stored draft joined after what the composer took is a text the model put beside John's own, by no
  // key of his. Send would send the two as one message: it waits a settle time of its own from the join.
  it("theStoredDraftJoinedToWhatTheComposerTookHoldsSendForASettleTime", async () => {
    await drafts.set(TALK, "old words", { positron: false });
    f.on("GET", TALK_MESSAGES, page([]));
    f.on("POST", TALK_MESSAGES, { status: 202, json: { hold_id: "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", due_at: "2026-11-07T22:20:08.000Z",
      op: "message", target: TALK, answer_id: null, message_id: null, replayed: false } });
    const sent = (): number => f.requests.filter((request) => request.method === "POST").length;
    const model = new ChatModel(item("chat-discussion"), deps);
    const loading = model.load();
    model.typed("x");
    expect(view(model)).toMatchObject({ draft: "x", sendWaits: false });
    await loading;
    expect(view(model)).toMatchObject({ draft: "x\nold words", listed: true, sendWaits: true });
    await model.send(tapOf([], TALK));
    expect(await model.sendThenNext(tapOf([], TALK))).toBe(false);
    expect(sent()).toBe(0);
    await clock.advance(SETTLE_MS);
    expect(view(model).sendWaits).toBe(false);
    await model.send(tapOf([], TALK));
    expect(sent()).toBe(1);
    model.close();
    // A load that reads first puts the stored draft into an empty composer, which is no join. It arms Send all the same,
    // at the chat's first drawing and by no key of John's, and Send is held for that (W7's Task 22, which turned this
    // case: modelSend.test.ts, `sendTakesNoPressForItsSettleTimeInAChatThatOpensOnAStoredDraft`).
    await drafts.set(TALK, "old words", { positron: false });
    const later = await open(item("chat-discussion"));
    expect(view(later)).toMatchObject({ draft: "old words", sendWaits: true });
  });

  // What he typed in that moment is his own, and is stored with the draft though the chat's screen closed before the read ended.
  it("aKeyTypedBeforeTheStoredDraftIsReadIsStoredThoughTheScreenClosedMeanwhile", async () => {
    await drafts.set(TALK, "old words", { positron: false });
    f.on("GET", TALK_MESSAGES, page([]));
    const model = new ChatModel(item("chat-discussion"), deps);
    const loading = model.load();
    model.typed("x");
    model.close();
    const before = view(model);
    await loading;
    await settle();
    expect([view(model) === before, before.draft, await drafts.get(TALK), f.requests.length]).toEqual([true, "x", "x\nold words", 0]);
    // A closed model that owes no write reads nothing and writes nothing.
    const written = writes();
    const read = vi.spyOn(drafts, "get");
    const other = new ChatModel(item("chat-discussion"), deps);
    const again = other.load();
    other.close();
    await again;
    await settle();
    expect([read.mock.calls.length, written.texts(), await drafts.get(TALK)]).toEqual([0, [], "x\nold words"]);
  });

  it("aLoadThatReadsFirstTakesTheStoredDraftAndWritesNothing", async () => {
    await drafts.set(TALK, "old words", { positron: false });
    f.on("GET", TALK_MESSAGES, page([]));
    const written = writes();
    const model = await open(item("chat-discussion"));
    await settle();
    expect([view(model).draft, view(model).bottom, view(model).line, written.texts()]).toEqual(["old words", { type: "send" }, null, []]);
    expect(await drafts.get(TALK)).toBe("old words");
    // A chat with no stored draft and a key typed before the read ended: the one write that was owed, of what he typed.
    f.on("GET", MESSAGES, page([]));
    const empty = new ChatModel(item("chat-handover"), deps);
    const loading = empty.load();
    empty.typed("first words");
    await loading;
    await settle();
    expect([view(empty).draft, await drafts.get(CHAT), written.texts()]).toEqual(["first words", "first words", ["first words"]]);
  });

  it("aLaterLoadWithTheComposerEqualToTheStoreChangesNothing", async () => {
    await drafts.set(TALK, "old words", { positron: false });
    f.on("GET", TALK_MESSAGES, page([]));
    const written = writes();
    // The first read itself: a composer that came to hold exactly the stored text is not given it a second time.
    const model = new ChatModel(item("chat-discussion"), deps);
    const loading = model.load();
    model.typed("old words");
    await loading;
    await settle();
    expect([view(model).draft, await drafts.get(TALK), written.texts()]).toEqual(["old words", "old words", ["old words"]]);
    // A later load, the screen's when the page may show text again: the same, and nothing is written.
    await model.load();
    await settle();
    expect([view(model).draft, await drafts.get(TALK), written.texts()]).toEqual(["old words", "old words", ["old words"]]);
    // A later load holds no write back, and joins nothing: the stored draft goes only into an empty composer, as before.
    await drafts.set(TALK, "another window's words", { positron: false });
    const later = model.load();
    model.typed("old words, typed on");
    expect(written.texts().at(-1)).toBe("old words, typed on");
    await later;
    await settle();
    expect([view(model).draft, await drafts.get(TALK)]).toEqual(["old words, typed on", "old words, typed on"]);
    model.typed("");
    await settle();
    await drafts.set(TALK, "another window's words", { positron: false });
    await model.load();
    expect(view(model).draft).toBe("another window's words");
  });

  // D3 (2), widened so that the join does not defeat it: a message a send of which was tried waited in the outbox for this
  // chat's composer, which takes it as it registers, before the stored draft behind it. hera's list then shows that message:
  // the words are in the chat, and leave the composer's head with their line, the stored draft staying.
  it("aTriedMessageHandedBackAtRegistrationLeavesTheComposerOnceHeraListsIt", async () => {
    await drafts.set(TALK, "old words", { positron: false });
    await outbox.enqueueMessage(item("chat-discussion"), { messageId: A, text: "Waited.", givenAt: "2026-11-07T22:05:00.000Z", holdMs: 3000,
      tap: tapOf([]), tried: true });
    // Its 600 s are over with no composer open: it is left in the outbox, since hera may hold it.
    await flow.moveExpiredMessages(clock.now());
    expect([(await outbox.all()).map((entry) => entry.id), await drafts.get(TALK)]).toEqual([[A], "old words"]);
    const johns = message(A, 1000, { at: "2026-11-07T22:05:00.000Z", from: "john", via: "app", text: "Waited.", delivery: delivery("sent", "Sent") });
    const held = gate("GET", TALK_MESSAGES, page([message("m-999", 999), johns]));
    const model = new ChatModel(item("chat-discussion"), deps);
    const loading = model.load();
    await settle();
    expect([view(model).draft, view(model).line, await drafts.get(TALK), (await outbox.all()).length]).toEqual(["Waited.\nold words", NOT_SENT,
      "Waited.\nold words", 0]);
    held.open();
    await loading;
    await settle();
    expect([view(model).draft, view(model).line, ids(model), await drafts.get(TALK)]).toEqual(["old words", null, ["m-999", A], "old words"]);
  });
});

// The same fix wave's W14 (the minors m19, m2 and m20; C1.6): no text of a
// Positron chat reaches a store, and none is read from one for its composer.
// The composer's draft write was the one store write of a chat's words that
// trusted the model's own copy of the chat, where the queue asks the session
// too (the pre-flight's D20); the model left a turned chat's stored draft to
// the session's own line; a purge passed over a model that had not been
// handed the turn; and nothing could fail for the rule that a Positron chat
// reads no store.
describe("the fix wave's cases: a Positron chat's composer and the store of drafts", () => {
  // Makes every read of the store of drafts at once, and holds its answer until `open` is called; `asked` says how many were made.
  function heldReads(): { open: () => void; asked: () => number } {
    const read = drafts.get.bind(drafts);
    let release: () => void = () => {};
    const waited = new Promise<void>((resolve) => {
      release = resolve;
    });
    const spied = vi.spyOn(drafts, "get").mockImplementation((id) => {
      const answer = read(id);
      return waited.then(() => answer);
    });
    return { open: () => release(), asked: () => spied.mock.calls.length };
  }

  // m20. A draft the store holds under a Positron chat's id, as one planted
  // or left by a build that went wrong, is never asked for and never shown:
  // not by the chat's first load, and not by a later one.
  it("aPositronChatReadsNoStoreForItsComposer", async () => {
    await drafts.set(CHAT, "left over", { positron: false });
    wholes.set(CHAT, item("chat-handover", { positron: true }));
    f.on("GET", MESSAGES, page(rawMessagesOf(CHAT)));
    const read = vi.spyOn(drafts, "get");
    expect(mayShow).toBe(true);
    const model = await open(item("chat-handover", { positron: true, withheld: true }));
    await settle();
    expect(view(model)).toMatchObject({ positron: true, listed: true, title: "archive-migrate", draft: "", bottom: { type: "doneForNow" } });
    expect(read.mock.calls, "the first load asked the store nothing").toEqual([]);
    // A later load, as the screen's when the page may show text again.
    await model.load();
    await settle();
    expect([view(model).draft, read.mock.calls]).toEqual(["", []]);
    read.mockRestore();
    // The store holds what was planted, and nothing else.
    expect(await recordsOf("drafts")).toHaveLength(1);
    expect(await drafts.get(CHAT)).toBe("left over");
  });

  // The checks made again once the store has answered: a chat that turned
  // Positron while its stored draft was being read, by its first load or by
  // a later one, takes nothing of what the store held, and the store's
  // draft goes at the turn.
  it("aChatThatTurnsPositronWhileItsStoredDraftIsReadTakesNothingOfIt", async () => {
    const turned = withheldForm(item("chat-handover", { positron: true, rev: 2 }));
    mayShow = false;
    f.on("GET", MESSAGES, page(rawMessagesOf(CHAT)));
    // The first load.
    await drafts.set(CHAT, "left over", { positron: false });
    let held = heldReads();
    const first = new ChatModel(item("chat-handover"), deps);
    let loading = first.load();
    await settle();
    expect(held.asked()).toBe(1);
    snapshots.set(CHAT, turned);
    first.changed(NOTHING);
    held.open();
    await loading;
    await settle();
    expect([view(first).positron, view(first).draft, await recordsOf("drafts")]).toEqual([true, "", []]);
    first.close();
    vi.restoreAllMocks();
    // A later load, of a model that read an empty store at its first.
    snapshots.delete(CHAT);
    const later = await open(item("chat-handover"));
    await drafts.set(CHAT, "left over", { positron: false });
    held = heldReads();
    loading = later.load();
    await settle();
    expect(held.asked()).toBe(1);
    snapshots.set(CHAT, turned);
    later.changed(NOTHING);
    held.open();
    await loading;
    await settle();
    expect([view(later).positron, view(later).draft, await recordsOf("drafts")]).toEqual([true, "", []]);
  });

  // m19, and the triage's line of Task 9. The session's snapshot says the
  // chat is Positron's, and the model has not been handed the change: what
  // John types is written to no store, and neither is the write the first
  // read owed.
  it("aKeyTypedBeforeTheModelHeardOfTheTurnStoresNothing", async () => {
    f.on("GET", MESSAGES, page(rawMessagesOf(CHAT)));
    const model = await open(item("chat-handover"));
    model.typed("a thought");
    await settle();
    expect(await drafts.get(CHAT)).toBe("a thought");
    snapshots.set(CHAT, withheldForm(item("chat-handover", { positron: true, rev: 2 })));
    model.typed("a thought about lane seven");
    await settle();
    expect([view(model).positron, view(model).draft], "the model still holds the chat as personal").toEqual([false, "a thought about lane seven"]);
    expect(await recordsOf("drafts")).toEqual([]);
    expect(await stored()).not.toMatch(/lane seven/);
    model.close();
    // The write owed from the first read (W5) goes through the same guard.
    snapshots.delete(CHAT);
    await drafts.set(TALK, "old words", { positron: false });
    f.on("GET", TALK_MESSAGES, page([]));
    const held = heldReads();
    const other = new ChatModel(item("chat-discussion"), deps);
    const loading = other.load();
    other.typed("lane eight");
    await settle();
    expect(held.asked()).toBe(1);
    snapshots.set(TALK, withheldForm(item("chat-discussion", { positron: true, rev: 9 })));
    held.open();
    await loading;
    await settle();
    expect(view(other).draft).toContain("lane eight");
    expect(await recordsOf("drafts")).toEqual([]);
  });

  // m2, on the model alone, with no session whose own line deletes the
  // draft: the model that hears of its chat's turn takes the stored draft
  // out itself, and the words stay in its composer, in memory.
  it("aDraftStoredBeforeTheTurnLeavesTheStoreAtTheTurn", async () => {
    f.on("GET", MESSAGES, page(rawMessagesOf(CHAT)));
    const model = await open(item("chat-handover"));
    model.typed("half a thought");
    await settle();
    expect(await drafts.get(CHAT)).toBe("half a thought");
    snapshots.set(CHAT, withheldForm(item("chat-handover", { positron: true, rev: 2 })));
    mayShow = false;
    model.changed(NOTHING);
    await settle();
    expect(view(model)).toMatchObject({ positron: true, listed: false, draft: "half a thought" });
    expect(await recordsOf("drafts")).toEqual([]);
    model.forgetPositronText();
    await settle();
    expect([view(model).draft, await recordsOf("drafts")]).toEqual(["half a thought", []]);
    expect(await stored()).not.toMatch(/half a thought/);
  });

  // m19's purge. A model that has not been handed the turn is purged as
  // the Positron chat its newest snapshot says it is: what hera served goes,
  // the stored draft with it, and John's words stay in memory. A chat that
  // is personal by its newest snapshot is left as it is.
  it("aPurgeBeforeTheModelHeardOfTheTurnPurgesItAsThePositronChatItIs", async () => {
    f.on("GET", MESSAGES, page(rawMessagesOf(CHAT)));
    const model = await open(item("chat-handover"));
    model.typed("half a thought");
    await settle();
    expect([view(model).listed, ids(model).length, await drafts.get(CHAT)]).toEqual([true, 4, "half a thought"]);
    snapshots.set(CHAT, withheldForm(item("chat-handover", { positron: true, rev: 2 })));
    model.forgetPositronText();
    await settle();
    expect(view(model)).toMatchObject({ positron: true, listed: false, entries: [], title: "Positron item", quickReplies: [], liveLine: null,
      draft: "half a thought" });
    expect(model.chat.withheld).toBe(true);
    expect(await recordsOf("drafts")).toEqual([]);
    // Nothing is asked of hera by a purge.
    expect(f.requests).toHaveLength(1);
  });
});

describe("ChatModelTests.swift", () => {
  // The model's half of it, but for the send: the bottom, the chips, the
  // draft, the mark's own write and the load after it. The entries' half is
  // entries.test.ts's.
  it("entriesUnreadAndBottom", async () => {
    f.on("GET", TALK_MESSAGES, page(rawMessagesOf(TALK)));
    const m = await open(item("chat-discussion"));
    expect([view(m).entries.length, view(m).firstUnreadId, view(m).bottom, view(m).quickReplies]).toEqual([6, "m-995", { type: "doneForNow" }, ["Yes", "No"]]);
    m.typed("Yes, migrate it.");
    expect([view(m).bottom, view(m).quickReplies]).toEqual([{ type: "send" }, []]);
    // The Swift sends it here, which empties the composer.
    m.typed("");
    await m.markSeen();
    await m.load();
    expect(view(m).firstUnreadId).toBeNull();
  });

  // Its pane half; the pinned bars are the pinned questions' own.
  it("paneChatsAndPinnedBars", async () => {
    const m = await open(item("prose-page"));
    expect(view(m).bottom).toEqual({ type: "needsPane", reason: "Answer in the pane" });
  });
});

describe("ChatModelContractTests.swift", () => {
  // Where reading resumes

  it("theChatOpensAtTheFirstAgentMessageNotSeen", async () => {
    const served = [
      message("m-996", 996, { at: time(2) }),
      message("j-998", 998, { at: time(20), from: "john", via: "app", delivery: delivery("sent") }),
      message("m-999", 999, { at: time(21), text: null, divider: "restarted" }),
      message("m-1000", 1000, { at: time(29) }),
    ];
    f.on("GET", TALK_MESSAGES, page(served));
    const model = await open(item("chat-discussion"));
    expect(view(model).firstUnreadId).toBe("m-996");
    await marks.setLastSeen(TALK, 996);
    await model.load();
    // John's message and the divider are passed over.
    expect(view(model).firstUnreadId).toBe("m-1000");
    await model.markSeen();
    expect(await marks.lastSeen(TALK)).toBe(1000);
    // Where the chat opened stands until the next load.
    expect(view(model).firstUnreadId).toBe("m-1000");
    await model.load();
    expect(view(model).firstUnreadId).toBeNull();
  });

  it("markSeenNeverLowersTheMark", async () => {
    f.on("GET", TALK_MESSAGES, page([message("m-1000", 1000)]));
    const model = await open(item("chat-discussion"));
    await marks.setLastSeen(TALK, 5000);
    await model.markSeen();
    expect(await marks.lastSeen(TALK)).toBe(5000);
    const empty = await open(item("prose-page"));
    await empty.markSeen();
    expect(await marks.lastSeen(PAGE)).toBeNull();
  });

  // The bottom, the chips and the live line (S7.2)

  // But for its send, after which the bottom offers Next: that line is sending's.
  it("theBottomFollowsTheComposer", async () => {
    f.on("GET", TALK_MESSAGES, page([]));
    const model = await open(item("chat-discussion"));
    expect(view(model).bottom).toEqual({ type: "doneForNow" });
    model.typed("x");
    expect(view(model).bottom).toEqual({ type: "send" });
    model.typed("");
    expect(view(model).bottom).toEqual({ type: "doneForNow" });
    model.typed("a");
    expect(view(model).bottom).toEqual({ type: "send" });
    model.typed("");
    expect(view(model).bottom).toEqual({ type: "doneForNow" });
  });

  // But for its sends, which are refused with `Answer at the terminal.`: those lines are sending's.
  it("aChatThatTakesNoTextNeedsThePane", async () => {
    f.on("GET", TALK_MESSAGES, page([]));
    const cases: [Item, string][] = [
      [item("prose-page"), "Answer in the pane"],
      [withMarks(item("prose-page"), { needs_pane: null }), "Answer at the terminal."],
      [withMarks(item("chat-discussion"), { needs_pane: "Answer in the pane: the binding was lost" }), "Answer in the pane: the binding was lost"],
      [withMarks(withChat(item("chat-discussion"), { route: "telepathy" }), { needs_pane: "a mark" }), "Answer at the terminal."],
      [item("chat-discussion", { chat: null }), "Answer at the terminal."],
    ];
    for (const [chat, line] of cases) {
      const model = await open(chat);
      expect(view(model).bottom, line).toEqual({ type: "needsPane", reason: line });
      expect(view(model).quickReplies).toEqual([]);
      model.typed("hello");
      expect(view(model).bottom).toEqual({ type: "needsPane", reason: line });
      expect(view(model).draft).toBe("hello");
      model.typed("");
    }
    // Only the messages of the three that are chats by their ids were read.
    expect(f.requests.map((request) => request.method + " " + request.path)).toEqual(Array(3).fill("GET " + TALK_MESSAGES));
  });

  it("chipsWhileTheComposerIsEmptyAndTheLiveLineWhileTheAgentWorks", async () => {
    f.on("GET", TALK_MESSAGES, page([]));
    const working = withChat(item("chat-discussion"), { turn: "agent", live_line: WORKING });
    const model = await open(working);
    expect([view(model).liveLine, view(model).quickReplies]).toEqual([WORKING, ["Yes", "No"]]);
    model.typed(" ");
    expect(view(model).quickReplies).toEqual([]);
    const johns = await open(withChat(item("chat-discussion"), { live_line: "idle" }));
    expect(view(johns).liveLine).toBeNull();
  });

  it("forgettingLeavesAPersonalChatAsItIs", async () => {
    f.on("GET", TALK_MESSAGES, page([message("m-1000", 1000)]));
    const working = withChat(item("chat-discussion"), { turn: "agent", live_line: WORKING });
    const model = await open(working);
    model.forgetPositronText();
    expect([ids(model), view(model).liveLine, view(model).quickReplies]).toEqual([["m-1000"], WORKING, ["Yes", "No"]]);
    // Its composer too (D2: a personal chat is untouched by a purge).
    model.typed("half a thought");
    model.forgetPositronText();
    expect(view(model)).toMatchObject({ draft: "half a thought", listed: true });
  });

  // The chat's title (S7.2, C1.6): the asker's as hera gave it; a Positron
  // chat's only while its text is in memory, `Positron item` before it is
  // fetched and once it is forgotten; and the chat's id when hera gives none.
  it("theTitleIsTheAskersWhileItsTextIsHeld", async () => {
    f.on("GET", TALK_MESSAGES, page([]));
    const personal = await open(item("chat-discussion"));
    expect(view(personal).title).toBe("ingest-worker-3");
    const whole = item("chat-discussion", { positron: true });
    wholes.set(TALK, whole);
    const positron = await open(withheldForm(whole), false);
    expect(view(positron).title).toBe("Positron item");
    await positron.load();
    expect(view(positron).title).toBe("ingest-worker-3");
    // The screen's own title, which goes to the page's title and the history, never names the asker of a Positron chat.
    expect([view(positron).navigationTitle, view(personal).navigationTitle]).toEqual(["Positron item", "ingest-worker-3"]);
    positron.forgetPositronText();
    expect(view(positron).title).toBe("Positron item");
    const unnamed = await open(withTitle(item("chat-discussion"), null));
    expect(view(unnamed).title).toBe(TALK);
  });

  it("aPersonalChatFollowsItsNewerStoredSnapshot", async () => {
    f.on("GET", TALK_MESSAGES, page([]));
    const model = await open(item("chat-discussion"));
    expect([view(model).liveLine, view(model).quickReplies]).toEqual([null, ["Yes", "No"]]);
    snapshots.set(TALK, withChat(item("chat-discussion", { rev: 2 }), { turn: "agent", live_line: "Working \u00B7 1m" }));
    await model.load();
    expect(view(model).liveLine).toBe("Working \u00B7 1m");
    snapshots.set(TALK, withChat(item("chat-discussion", { rev: 3 }), { turn: "agent", live_line: "Working \u00B7 2m", quick_replies: [] }));
    model.changed(NOTHING);
    expect([view(model).liveLine, view(model).quickReplies]).toEqual(["Working \u00B7 2m", []]);
    expect(model.chat.rev).toBe(3);
    // An older snapshot is not taken.
    snapshots.set(TALK, item("chat-discussion", { rev: 1 }));
    model.changed(NOTHING);
    expect(view(model).liveLine).toBe("Working \u00B7 2m");
  });

  // A Positron chat's text (C1.6, S13.13)

  it("aPositronChatsTextIsFetchedIntoMemoryOnly", async () => {
    const positron = item("chat-discussion", { positron: true });
    const messages = [
      message("m-996", 996, { at: time(2), text: "Which constraints matter to you?" }),
      message("j-998", 998, { at: time(20), from: "john", via: "app", text: "Append speed most.", delivery: delivery("sent") }),
      message("m-1000", 1000, { at: time(29), text: "Shall I also migrate the 2025 archive now?" }),
    ];
    f.on("GET", TALK_MESSAGES, page([messages[2], messages[1], messages[0]]));
    snapshots.set(TALK, withheldForm(positron));
    const model = await open(positron);
    expect(view(model).entries).toEqual(shown(messages));
    expect(view(model).firstUnreadId).toBe("m-996");
    // The copy held is whole and as new as the session's, so only the messages are fetched.
    expect(trail()).toEqual([TALK_MESSAGES]);
    model.typed("Yes");
    await settle();
    expect(await drafts.get(TALK)).toBeNull();
    // A seq is no text: where John's reading stands is kept.
    await model.markSeen();
    expect(await marks.lastSeen(TALK)).toBe(1000);
    expect(await outbox.all()).toEqual([]);
    expect(await stored()).not.toMatch(/Which constraints|Append speed|Shall I also|ingest-worker-3|Yes/);
  });

  // The plan's text of this name first, then the Swift's own chat and values.
  // The composer's text stays through the purge, in memory (the pre-flight's
  // D2, as John ruled it).
  it("forgettingDropsThePositronTextAndLoadingFetchesItAgain", async () => {
    const withheldChat = item("chat-handover", { positron: true, withheld: true });
    wholes.set(CHAT, { ...item("chat-handover"), positron: true });
    f.on("GET", MESSAGES, page(rawMessagesOf(CHAT)));
    const model = await open(withheldChat);
    model.typed("half a thought");
    model.forgetPositronText();
    expect(view(model)).toMatchObject({ title: "Positron item", listed: false, entries: [], quickReplies: [], liveLine: null, draft: "half a thought",
      line: null, firstUnreadId: null, bottom: { type: "send" } });
    mayShow = false;
    await model.load();
    expect([trail().length, view(model).listed, view(model).draft]).toEqual([2, false, "half a thought"]);
    mayShow = true;
    await model.load();
    expect(trail()).toEqual(["/v1/items/" + CHAT, MESSAGES, "/v1/items/" + CHAT, MESSAGES]);
    expect(view(model)).toMatchObject({ listed: true, title: "archive-migrate", draft: "half a thought" });
    await settle();
    expect(await stored()).not.toMatch(/half a thought/);
    // A fetch begun before forgetPositronText() that answers after it changes nothing.
    const held = gate("GET", MESSAGES, page(rawMessagesOf(CHAT)));
    const loading = model.load();
    await settle();
    expect(f.requests).toHaveLength(3);
    model.forgetPositronText();
    const forgotten = view(model);
    held.open();
    await loading;
    await settle();
    expect(view(model) === forgotten).toBe(true);
    expect([forgotten.listed, forgotten.entries, forgotten.title, f.requests.length]).toEqual([false, [], "Positron item", 3]);

    // The Swift's.
    const positron = withChat(item("chat-discussion", { positron: true }), { turn: "agent", live_line: WORKING });
    const reply = message("m-1000", 1000, { text: "Shall I also migrate the 2025 archive now?" });
    f.on("GET", TALK_MESSAGES, page([reply]));
    reads = [];
    const before = f.requests.length;
    const c = await open(positron);
    expect([view(c).entries.length, view(c).liveLine, view(c).quickReplies]).toEqual([1, WORKING, ["Yes", "No"]]);
    c.typed("Yes, and");
    c.forgetPositronText();
    expect([view(c).entries, view(c).liveLine, view(c).draft]).toEqual([[], null, "Yes, and"]);
    c.typed("");
    expect(view(c).quickReplies).toEqual([]);
    wholes.set(TALK, positron);
    await c.load();
    expect(view(c).entries).toEqual(shown([reply]));
    expect([view(c).liveLine, view(c).quickReplies]).toEqual([WORKING, ["Yes", "No"]]);
    expect(f.requests.slice(before).map((request) => request.path)).toEqual([TALK_MESSAGES, TALK_MESSAGES]);
    expect(reads.map((read) => [read.at - before, read.id])).toEqual([[1, TALK]]);
  });

  it("aFetchThatComesBackAfterForgettingIsDropped", async () => {
    const held = gate("GET", TALK_MESSAGES, page([message("m-1000", 1000)]));
    const model = await open(item("chat-discussion", { positron: true }), false);
    const loading = model.load();
    await settle();
    expect(f.requests).toHaveLength(1);
    model.forgetPositronText();
    held.open();
    await loading;
    expect([f.requests.length, view(model).entries, view(model).firstUnreadId, view(model).listed]).toEqual([1, [], null, false]);
  });

  // But for its sends, whose strip names the chat: those lines are sending's.
  it("aWithheldPositronChatIsFetchedWholeWhenShown", async () => {
    const whole = item("chat-discussion", { positron: true });
    wholes.set(TALK, whole);
    f.on("GET", TALK_MESSAGES, page([]));
    const model = await open(withheldForm(whole));
    expect(view(model).quickReplies).toEqual(["Yes", "No"]);
    expect(trail()).toEqual(["/v1/items/" + TALK, TALK_MESSAGES]);
    // A chat whose text cannot be fetched names no title.
    wholes.delete(TALK);
    const unnamed = await open(withheldForm(whole));
    expect([view(unnamed).quickReplies, view(unnamed).line, view(unnamed).title, view(unnamed).listed]).toEqual([[], null, "Positron item", true]);
  });

  // A chat that is not listed says that it opens when hera answers, where the Swift's says `Offline` with the last sync's time.
  it("aFetchThatFailsSaysWhy", async () => {
    f.on("GET", TALK_MESSAGES, { status: 403, json: refusal("device_revoked", REVOKED) });
    const refused = await open(item("chat-discussion", { positron: true }));
    expect([view(refused).line, view(refused).entries]).toEqual([REVOKED, []]);
    f.on("GET", TALK_MESSAGES, { fail: true });
    const lost = await open(item("chat-discussion", { positron: true }));
    expect(view(lost).line).toBe(OPENS);
  });

  // But for its sends, each of which begins afresh with no line: those lines are sending's.
  it("aFetchThatSucceedsClearsTheLineOfOneThatFailed", async () => {
    f.on("GET", TALK_MESSAGES, { fail: true });
    const model = await open(item("chat-discussion", { positron: true }));
    expect([view(model).line, view(model).entries]).toEqual([OPENS, []]);
    const reply = message("m-1000", 1000, { text: "Shall I also migrate the 2025 archive now?" });
    f.on("GET", TALK_MESSAGES, page([reply]));
    await model.load();
    expect([view(model).line, view(model).entries]).toEqual([null, shown([reply])]);
    // A refusal's line too, here cleared by a fetch that the stream's news asks for.
    f.on("GET", TALK_MESSAGES, { status: 403, json: refusal("device_revoked", REVOKED) });
    await model.load();
    expect([view(model).line, view(model).entries]).toEqual([REVOKED, shown([reply])]);
    const newer = message("m-1001", 1001, { at: time(30), text: "Migrated." });
    f.on("GET", TALK_MESSAGES, page([newer, reply]));
    model.changed({ messages: [withheld(reply), withheld(newer)], resynced: false, unread: false });
    await settle();
    expect([view(model).line, view(model).entries]).toEqual([null, shown([reply, newer])]);
    // Once the chat is listed, a fetch that gets no answer says the connection's line.
    f.on("GET", TALK_MESSAGES, { fail: true });
    await model.load();
    expect(view(model).line).toBe(OFFLINE);
  });

  it("aPositronChatFetchesWhatTheStoreShowsIsNew", async () => {
    const first = message("m-996", 996, { at: time(2), text: "Which constraints matter to you?" });
    const reply = message("m-1000", 1000, { at: time(29), text: "Done: day segments in JSONL." });
    f.on("GET", TALK_MESSAGES, page([first]));
    const model = await open(item("chat-discussion", { positron: true }));
    // The stream's withheld copy of what is held: nothing new.
    model.changed({ messages: [withheld(first)], resynced: false, unread: false });
    f.on("GET", TALK_MESSAGES, page([reply, first]));
    model.changed({ messages: [withheld(first), withheld(reply)], resynced: false, unread: false });
    await settle();
    expect(view(model).entries).toEqual(shown([first, reply]));
    expect(trail()).toEqual([TALK_MESSAGES, TALK_MESSAGES]);
    // The same messages, and one older than the oldest fetched, are no reason to fetch.
    model.changed({ messages: [withheld(message("m-5", 5, { at: time(1) })), withheld(first), withheld(reply)], resynced: false, unread: false });
    await settle();
    expect(f.requests, "the same list, or an older message, fetched").toHaveLength(2);
    // A newer revision of one held is.
    const edited: ChatMessage = { ...reply, rev: 2, seq: 1001, text: "Done: day segments in JSONL, and tests pass." };
    f.on("GET", TALK_MESSAGES, page([edited, first]));
    model.changed({ messages: [withheld(first), withheld(edited)], resynced: false, unread: false });
    await settle();
    expect([view(model).entries.at(-1), f.requests.length]).toEqual([shown([edited])[0], 3]);
    // No message of another chat is a reason.
    model.changed({ messages: [withheld({ ...message("m-3000", 3000), chat_id: CHAT })], resynced: false, unread: false });
    await settle();
    expect(f.requests).toHaveLength(3);
    // Once forgotten, nothing is fetched until the next load: the chat's own copy, then one page.
    model.forgetPositronText();
    model.changed({ messages: [withheld(first), withheld(edited), withheld(message("m-1002", 1002, { at: time(40) }))], resynced: false, unread: false });
    await settle();
    expect(view(model).entries).toEqual([]);
    await model.load();
    expect(trail()).toEqual([...Array<string>(3).fill(TALK_MESSAGES), "/v1/items/" + TALK, TALK_MESSAGES]);
  });

  it("aPositronChatFetchesItsNewerSnapshot", async () => {
    const positron = item("chat-discussion", { positron: true });
    snapshots.set(TALK, withheldForm(positron));
    f.on("GET", TALK_MESSAGES, page([]));
    const model = await open(positron);
    const working = withChat(item("chat-discussion", { positron: true, rev: 2 }), { turn: "agent", live_line: "Working \u00B7 6m" });
    snapshots.set(TALK, withheldForm(working));
    wholes.set(TALK, working);
    const held = gate("GET", TALK_MESSAGES, page([]));
    model.changed(NOTHING);
    await settle();
    // The whole copy held stands against the withheld snapshot until the item is read again.
    expect([f.requests.length, view(model).title]).toEqual([2, "ingest-worker-3"]);
    held.open();
    await settle();
    expect(view(model).liveLine).toBe("Working \u00B7 6m");
    // The session's copy is withheld, and it never stands in for the text.
    expect(snapshots.get(TALK)?.chat?.live_line).toBeNull();
    expect(trail()).toEqual([TALK_MESSAGES, "/v1/items/" + TALK, TALK_MESSAGES]);
  });

  it("aPositronChatWhoseFetchWasLostFetchesAgainOnceHeraIsHeard", async () => {
    f.on("GET", TALK_MESSAGES, { fail: true });
    const positron = await open(item("chat-discussion", { positron: true }));
    expect([view(positron).line, view(positron).entries]).toEqual([OPENS, []]);
    f.on("GET", TALK_MESSAGES, page([message("m-1000", 1000)]));
    positron.heardHera();
    expect(view(positron).line).toBeNull();
    await settle();
    expect([ids(positron), view(positron).line]).toEqual([["m-1000"], null]);
    // Once the fetch has come, hera heard again fetches nothing more.
    const fetched = f.requests.length;
    positron.heardHera();
    await settle();
    expect(f.requests).toHaveLength(fetched);
  });

  // The refill after a resync (C3.2): this client stores no message, so there is nothing to refill; what is left of the five is these two.

  // `aChatOpenedAfterAResyncIsRefilledPageByPage`, as far as it has a counterpart: after a resync the chat is read again
  // from hera, and the pages before the newest are read by `before`, which is `earlierMessagesAreReadPageByPageFromTheOldestPlaced`.
  it("aResyncReadsTheChatAgain", async () => {
    const m1 = message("m-1", 1, { at: time(1) }), m2 = message("m-2", 2, { at: time(2) }), m3 = message("m-3", 3, { at: time(3) });
    f.on("GET", TALK_MESSAGES, (request) => (request.query.includes("before=") ? page([m1], false) : page([m3, m2], true)));
    const model = await open(item("chat-discussion"));
    await model.loadEarlier();
    expect(ids(model)).toEqual(["m-1", "m-2", "m-3"]);
    expect(f.requests.map((request) => request.query)).toEqual(["limit=200", "before=2&limit=200"]);
    // A change that is no resync, and names nothing of the chat, reads nothing.
    model.changed(NOTHING);
    await settle();
    expect(f.requests).toHaveLength(2);
    // After a resync, events were missed: the page hera serves then is the chat from its oldest message on. The earlier
    // pages John read back to stay under it, and `more` as it was (W7's Task 22, which turned this case: before, the
    // page was the chat by itself, `["m-3", "m-4"]` with the page's `more`).
    const m4 = message("m-4", 4, { at: time(4) });
    f.on("GET", TALK_MESSAGES, page([m4, m3], true));
    model.changed({ messages: [], resynced: true, unread: false });
    await settle();
    expect(f.requests.at(-1)?.query).toBe("limit=200");
    expect([ids(model), view(model).more]).toEqual([["m-1", "m-2", "m-3", "m-4"], false]);
  });

  // Its second half: a read that failed shows its line and runs again once hera is heard.
  it("aChatIsRefilledOnlyAfterAResyncAndARefillThatFailedRunsAgain", async () => {
    f.on("GET", TALK_MESSAGES, { fail: true });
    const model = await open(item("chat-discussion"));
    expect([view(model).entries, view(model).line]).toEqual([[], OPENS]);
    f.on("GET", TALK_MESSAGES, page([message("m-1", 1)], false));
    model.heardHera();
    await settle();
    expect([ids(model), view(model).line]).toEqual([["m-1"], null]);
  });

  // The draft

  it("aPersonalChatsDraftOutlivesItsModel", async () => {
    f.on("GET", TALK_MESSAGES, page([]));
    const first = await open(item("chat-discussion"));
    first.typed("half a thought");
    await settle();
    const second = await open(item("chat-discussion"));
    expect([view(second).draft, view(second).bottom]).toEqual(["half a thought", { type: "send" }]);
    // A message put back from the outbox is the composer's text when the chat loads.
    await drafts.set(TALK, "Keep it greppable.", { positron: false });
    const third = await open(item("chat-discussion"));
    expect(view(third).draft).toBe("Keep it greppable.");
    third.typed("");
    await settle();
    expect(await drafts.get(TALK)).toBeNull();
    // A draft in the composer is not replaced by the stored one.
    third.typed("typed");
    await settle();
    await drafts.set(TALK, "stored", { positron: false });
    await third.load();
    expect(view(third).draft).toBe("typed");
  });
});

describe("ProseChatContractTests.swift", () => {
  it("aScannerOnlySessionsChatNeedsThePane", async () => {
    f.on("GET", "/v1/chats/" + PROSE + "/messages", page(rawMessagesOf(PROSE)));
    const model = await open(withMarks(withChat(item("prose-chat"), { route: "pane" }), { needs_pane: "Answer in the pane" }));
    expect(view(model).bottom).toEqual({ type: "needsPane", reason: "Answer in the pane" });
  });

  // A notice is no chat, and its bar is the item screen's.
  it("aProseNoticeWithNoSessionNeedsThePane", () => {
    const notice = item("notice-stall");
    const prose = withMarks({ ...notice, asker: { ...notice.asker, session_id: null } }, { needs_pane: "Answer in the pane" });
    expect([prose.kind, prose.source]).toEqual(["notice", "page"]);
    expect(answerBar(prose, null, "standard", NO_MARKS)).toEqual({ type: "needsPane", reason: "Answer in the pane" });
    const superseded = item("notice-stall", { stream: null, reason: { code: "superseded", text: "Superseded", at: "2026-11-07T22:15:00.000Z" } });
    expect(answerBar(superseded, null, "standard", NO_MARKS)).toEqual({ type: "resolved", line: "Superseded" });
  });
});
