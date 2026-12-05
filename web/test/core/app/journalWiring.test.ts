// The journal in the one door (the design, 5.5, 7.5 and 7.8; S12.9): every
// id the device signs as an answer or a message is in the store `journal`,
// its transaction committed, before the request that carries it is signed,
// and an id the journal could not keep is never sent. The seven signed writes
// are one table, WRITES: an answer, a Reply, a held Chat, a message, a Send
// again, and an answer and a message of the outbox as its flush sends them.
// In each the id the journal holds is the id read off the body hera was sent.
// The writes that are neither an answer nor a message are a second table,
// OTHER_WRITES, sixteen calls, each under the `write_id` it names.
//
// Every test has an app of its own, paired as the device 7c1e2b9a40d3 over a
// database of its own and the scripted hera (test/support/app.ts), visible
// and live, with four items in its stream: the routine poll of dialog-basic,
// ares-pipeline's, whose Reply goes via `router-text`; the permission dialog
// of ingest-worker-2, whose Chat is No, then chat; clio's menu, a second
// answer that may wait; and archive-migrate's chat, the sample chat-handover,
// which lists John's held message with its Send again. No test reaches a
// network or waits for real time.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InboxApp } from "../../../src/core/app/inboxApp";
import { POLL_MS } from "../../../src/core/app/pairingFlow";
import type { InboxSession } from "../../../src/core/app/session";
import { DrawnList } from "../../../src/core/chat/drawn";
import type { ShownAtTap } from "../../../src/core/chat/drawn";
import { entryId } from "../../../src/core/chat/entries";
import type { ChatModel, ChatView } from "../../../src/core/chat/model";
import { openSessionChat } from "../../../src/core/chat/sessionChat";
import { AnswerFlow, unsentLine } from "../../../src/core/item/answerFlow";
import type { CallResult, FlowResult, HeldChat } from "../../../src/core/item/answerFlow";
import { ItemCopies } from "../../../src/core/item/copies";
import type { Shown } from "../../../src/core/item/copies";
import { approveRouter, cancelHold, chatDone, deletePushSubscription, drop, markRead, markReadBatch, more, openChat, pushTest, putPushSubscription,
  startChat, typeDigest, undoDecision } from "../../../src/core/net/endpoints";
import type { Endpoint } from "../../../src/core/net/endpoints";
import { JournalError } from "../../../src/core/security/journal";
import { openDb, requested } from "../../../src/core/store/db";
import { DraftStore } from "../../../src/core/store/drafts";
import { Outbox } from "../../../src/core/store/outbox";
import { SETTLE_MS } from "../../../src/core/settle";
import { fromBase64Url } from "../../../src/core/wire/hex";
import type { Item } from "../../../src/core/wire/item";
import { makeApp, pairedAs, setUp } from "../../support/app";
import type { AppBench } from "../../support/app";
import { rawMessagesOf } from "../../support/chat";
import { settle } from "../../support/clock";
import { GENERATOR_B64URL, T0, scalarOneKey } from "../../support/keys";
import { itemEvent, refusal, syncPage } from "../../support/pages";
import type { Answer, SentRequest } from "../../support/scriptedFetch";
import { bodyOf, recordsOf } from "../../support/session";

const DEVICE = "7c1e2b9a40d3";
// The items of the stream: the poll, the permission dialog, clio's menu and the chat.
const POLL = "qna:2b3b5c56de32", PERMISSION = "qna:4e7a1c9b0d2f", MENU = "qna:c1c2c3c4c5c6", ARCHIVE = "chat:e6f7a8b9-1794060000";
// John's held message of archive-migrate's chat, which offers Send again.
const JOHNS_HELD = "8e9f0a1b-2c3d-4e4f-9a5b-6c7d8e9f0a1b";
// The chat hera names for a held Chat on the dialog: its session's.
const PERMISSION_CHAT = "chat:c3d4e5f6-1794010000";
const H = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", H2 = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d";
// The clock's time as a test begins: the chat's bottom has waited its settle time since the chat was listed at T0.
const START = T0 + SETTLE_MS;

// The paths of the table's writes, and of a chat's messages.
const answerOf = (id: string): string => "/v1/items/" + id + "/answer";
const replyOf = (id: string): string => "/v1/items/" + id + "/reply";
const heldChatOf = (id: string): string => "/v1/items/" + id + "/chat";
const chatOf = (id: string): string => "/v1/chats/" + id + "/messages";
const resendOf = (id: string, messageId: string): string => chatOf(id) + "/" + messageId + "/resend";

// The lines the cases name, and John's words in them.
const STORE = "Store could not be read.", QUEUED = "Queued: sends when hera answers", PANE = "Answer at the terminal.", OFFLINE = "Offline";
const FAST_TESTS = "Run only the fast tests.", NOT_SHARED = "Not on the shared host.", MIGRATE = "Migrate it.", HALF = "half a thought about lane seven";

// The page every sync of the device is answered with at first, and the one a later sync brings: nothing new.
const FIRST = (): Answer => ({ status: 200, json: syncPage({ events: [itemEvent(1001, "c17-poll-r6", { context: null }),
  itemEvent(1002, "permission-r8", { context: null }), itemEvent(1003, "clio-menu", { context: null }), itemEvent(1009, "chat-handover")], next: 1009, head: 1009 }) });
const NOTHING_NEW: Answer = { status: 200, json: syncPage({ next: 1009, head: 1009 }) };

let b: AppBench;
let app: InboxApp;
let session: InboxSession;
let flow: AnswerFlow;
let chat: ChatModel;
// Every app a test made, to be hidden when the test ends.
let apps: InboxApp[];

// An app over the bench, kept to be hidden at the test's end.
function appOn(db: IDBDatabase = b.db): InboxApp {
  const made = makeApp(b, { db });
  apps.push(made);
  return made;
}

beforeEach(async () => {
  apps = [];
  b = await setUp();
  await pairedAs(b, DEVICE, { privateKey: await scalarOneKey(), point: GENERATOR_B64URL });
  b.f.on("GET", "/v1/sync", FIRST());
  b.f.on("GET", chatOf(ARCHIVE), { status: 200, json: { messages: rawMessagesOf(ARCHIVE), more: false } });
  app = appOn();
  await app.start(true);
  await settle();
  expect([app.phase.get(), app.syncState.get()]).toEqual(["paired", { name: "live" }]);
  session = app.session.get()!;
  flow = session.flow;
  chat = session.openChat(session.stored(ARCHIVE)!);
  await chat.load();
  expect(listed(chat)).toContain(JOHNS_HELD);
  // The chat was listed this moment: its bottom's controls wait their time.
  await b.clock.advance(SETTLE_MS);
});
afterEach(() => {
  for (const one of apps) one.setVisible(false);
  vi.restoreAllMocks();
});

// The version of the item `id` a screen has shown: the first version a screen's copies keep of the session's snapshot.
function shown(id: string): Shown<Item> {
  return new ItemCopies().show(session.stored(id)!);
}

// What a chat's model shows, and the ids of what it lists.
const view = (of: ChatModel): ChatView => of.view.get();
const listed = (of: ChatModel): string[] => view(of).entries.map(entryId);

// The tap of a list that drew what `of` shows now; null for a chat that is not listed.
function tapOn(of: ChatModel): ShownAtTap | null {
  const drawn = new DrawnList(view(of).id);
  drawn.commit(view(of).entries, view(of).listed);
  return drawn.takeAtTap();
}

// The POSTs hera was sent whose path ends with `pathEnds`.
function sent(pathEnds: string): SentRequest[] {
  return b.f.requests.filter((request) => request.method === "POST" && request.path.endsWith(pathEnds));
}

// The id a request's body carries under `key`.
const idUnder = (key: string) => (request: SentRequest): string => String(bodyOf(request)[key]);

// hera's 202 for a write of `op` on `target`, due 3 s after T0, with the keys of `over` in place of its own.
function held(op: string, target: string, over: Record<string, unknown>): unknown {
  return { hold_id: H, due_at: "2026-11-07T22:20:08.000Z", op, target, answer_id: null, message_id: null, replayed: false, receipt: null, ...over };
}

// What the store `journal` keeps under `id`, and every id it keeps.
const rowOf = (id: string): Promise<unknown> => requested(b.db.transaction("journal").objectStore("journal").get(id));
const journalled = (): Promise<IDBValidKey[]> => requested(b.db.transaction("journal").objectStore("journal").getAllKeys());

// The outbox's records as the store keeps them, the mark of a send tried among their keys.
const waiting = (): Promise<unknown[]> => recordsOf(b.db, "outbox");

// From here on the journal of `of`, the first window's unless another is
// given, keeps nothing, as a database whose storage is full: every record
// rejects, and `tried` counts them.
function theJournalKeepsNothing(of: InboxApp = app): { tried: () => number } {
  let tried = 0;
  of.journal.record = () => {
    tried += 1;
    return Promise.reject(new JournalError(new Error("QuotaExceededError")));
  };
  return { tried: () => tried };
}

// Whether a record of the outbox carries the mark of a send tried, as a key of its own.
const marked = (record: unknown): boolean => Object.hasOwn(record as object, "tried");

// hera cannot be reached: the stream ends and the sync after it fails, so the engine waits to try again.
async function hearsNothing(): Promise<void> {
  b.f.on("GET", "/v1/sync", { fail: true });
  for (const body of b.streams) body.end();
  await settle();
  expect(app.syncState.get().name).toBe("backoff");
}

// hera answers again: the network is back, the engine syncs and follows the
// stream, and the session flushes its outbox as hera is heard.
async function hearsAgain(): Promise<void> {
  b.f.on("GET", "/v1/sync", NOTHING_NEW);
  app.online();
  await settle();
  expect(app.syncState.get()).toEqual({ name: "live" });
}

// The line of a tap's result, null for one that is no refusal.
const refusalOf = (result: FlowResult): string | null => (result.type === "refused" ? result.line : null);

// One signed write: the scripted path, how its requests are found, the act,
// the id in the body hera was sent, the 202 to answer, the line the act's
// result shows, and whether what John gave is still his to send.
interface Write {
  name: string;
  path: string;
  pathEnds: string;
  run: () => Promise<unknown>;
  idOf: (request: SentRequest) => string;
  accepted: (request: SentRequest) => unknown;
  lineOf: (result: unknown) => string | null;
  keptForLater: () => Promise<boolean>;
}

const WRITES: Write[] = [
  {
    name: "answer", path: answerOf(POLL), pathEnds: "/answer",
    run: () => flow.answer(shown(POLL), "1", null, "screen"),
    idOf: idUnder("answer_id"),
    accepted: (request) => held("answer", POLL, { answer_id: idUnder("answer_id")(request) }),
    lineOf: (result) => refusalOf(result as FlowResult),
    // Not in the outbox, and the item no longer sending.
    keptForLater: async () => (await waiting()).length === 0 && !flow.marks.get().sending.has(POLL) && !flow.marks.get().queued.has(POLL),
  },
  {
    name: "reply", path: replyOf(POLL), pathEnds: "/reply",
    run: () => flow.reply(shown(POLL), FAST_TESTS),
    idOf: idUnder("message_id"),
    accepted: (request) => held("reply", POLL, { message_id: idUnder("message_id")(request) }),
    lineOf: (result) => refusalOf(result as FlowResult),
    // The text in its sheet's draft, with the line, and the item no longer sending.
    keptForLater: async () => flow.sheetDrafts.get().get(POLL)?.text === FAST_TESTS && flow.sheetDrafts.get().get(POLL)?.line === STORE
      && !flow.marks.get().sending.has(POLL),
  },
  {
    name: "heldChat", path: heldChatOf(PERMISSION), pathEnds: "/chat",
    run: () => flow.heldChat(shown(PERMISSION), NOT_SHARED, false),
    idOf: idUnder("message_id"),
    accepted: (request) => held("chat", PERMISSION, { message_id: idUnder("message_id")(request), chat_id: PERMISSION_CHAT }),
    lineOf: (result) => refusalOf((result as HeldChat).result),
    keptForLater: async () => flow.sheetDrafts.get().get(PERMISSION)?.text === NOT_SHARED && flow.sheetDrafts.get().get(PERMISSION)?.line === STORE
      && !flow.marks.get().sending.has(PERMISSION),
  },
  {
    name: "message", path: chatOf(ARCHIVE), pathEnds: "/messages",
    run: async () => {
      chat.typed(MIGRATE);
      await chat.send(tapOn(chat));
    },
    idOf: idUnder("message_id"),
    accepted: (request) => held("message", ARCHIVE, { message_id: idUnder("message_id")(request) }),
    lineOf: () => view(chat).line,
    // The text in the composer, and nothing of it in the outbox.
    keptForLater: async () => view(chat).draft === MIGRATE && (await waiting()).length === 0,
  },
  {
    name: "resend", path: resendOf(ARCHIVE, JOHNS_HELD), pathEnds: "/resend",
    run: async () => {
      chat.typed(HALF);
      await chat.resend(JOHNS_HELD, tapOn(chat));
    },
    idOf: idUnder("resend_id"),
    accepted: (request) => held("message", ARCHIVE, { message_id: idUnder("resend_id")(request) }),
    lineOf: () => view(chat).line,
    // The composer as it was, and the message still listed, to be sent again.
    keptForLater: async () => view(chat).draft === HALF && listed(chat).includes(JOHNS_HELD),
  },
  {
    name: "queuedAnswer", path: answerOf(POLL), pathEnds: "/answer",
    run: async () => {
      await hearsNothing();
      expect(await flow.answer(shown(POLL), "1", null, "swipe")).toEqual({ type: "queued" });
      await hearsAgain();
      await flow.flush();
      await settle();
    },
    idOf: idUnder("answer_id"),
    accepted: (request) => held("answer", POLL, { answer_id: idUnder("answer_id")(request) }),
    lineOf: () => flow.strip.get()?.text ?? null,
    // The entry still in the outbox, for the next flush.
    keptForLater: async () => (await new Outbox(b.db, DEVICE).all()).map((entry) => entry.target).join() === POLL,
  },
  {
    // The flow's own send of a message that waited (`#sendMessage` of answerFlow.ts; the fix wave's X5).
    name: "queuedMessage", path: chatOf(ARCHIVE), pathEnds: "/messages",
    run: async () => {
      await hearsNothing();
      chat.typed(MIGRATE);
      await chat.send(tapOn(chat));
      expect([view(chat).draft, view(chat).line]).toEqual(["", QUEUED]);
      await hearsAgain();
      await flow.flush();
      await settle();
    },
    idOf: idUnder("message_id"),
    accepted: (request) => held("message", ARCHIVE, { message_id: idUnder("message_id")(request) }),
    lineOf: () => flow.strip.get()?.text ?? null,
    // The entry still in the outbox with John's words, for the next flush.
    keptForLater: async () => (await new Outbox(b.db, DEVICE).all()).map((entry) => entry.target + " " + String(entry.text)).join() === ARCHIVE + " " + MIGRATE,
  },
];

// The writes that are no answer and no message (John's decision J54; W7's
// Task 8; C3.1's `write_id`): each names an id of the device's making, in its
// body or, for a DELETE, in its query, and the one door journals it as a
// write's before it signs. Each is made by its constructor of endpoints.ts
// and sent through the flow's own door (`call`), which is the session's
// client: what the flows and the models that make these calls send them by.
const STQ = "stq:nix-steward:nix-4", NOTICE = "page:0123456789abcdef0123456789abcdef";
const DIGEST = "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a", COMMIT = "9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d";
const PUSH_STATE = { vapid_public_key: "k".repeat(87), subscription: null };
interface OtherWrite {
  name: string;
  make: () => Endpoint<unknown>;
  // What hera answers it with.
  answer: { status: number; json: unknown };
}
const heldAs = (op: string, target: string): { status: number; json: unknown } => ({ status: 202, json: held(op, target, {}) });
const OTHER_WRITES: OtherWrite[] = [
  { name: "more", make: () => more(STQ, 3_000), answer: heldAs("more", STQ) },
  { name: "drop", make: () => drop(STQ, DIGEST, 3_000), answer: heldAs("drop", STQ) },
  { name: "notAQuestion", make: () => markRead(POLL, true, "noise", 3_000), answer: heldAs("read", POLL) },
  { name: "markRead", make: () => markRead(POLL, true, "read", 3_000), answer: heldAs("read", POLL) },
  { name: "markReadBatch", make: () => markReadBatch([NOTICE], 3_000), answer: heldAs("read-batch", NOTICE) },
  { name: "markUnread", make: () => markRead(POLL, false, null, 3_000), answer: heldAs("unread", POLL) },
  { name: "undoDecision", make: () => undoDecision("nix-steward", "D-3", 3_000), answer: heldAs("undo-decision", ARCHIVE) },
  { name: "chatDone", make: () => chatDone(ARCHIVE, 3_000), answer: heldAs("done", ARCHIVE) },
  { name: "typeDigest", make: () => typeDigest("nix-steward", 3_000), answer: heldAs("digest", ARCHIVE) },
  { name: "cancelHold", make: () => cancelHold(H), answer: { status: 200, json: { hold_id: H, state: "cancelled", op: "read", target: POLL } } },
  { name: "approveRouter", make: () => approveRouter(COMMIT), answer: { status: 200, json: { commit: COMMIT, approved_at: "2026-11-07T22:20:05.000Z", audit_seq: 7 } } },
  { name: "putPushSubscription", make: () => putPushSubscription({ endpoint: "http://127.0.0.1:7446/push/tok", p256dh: "p".repeat(87), auth: "a".repeat(22) }),
    answer: { status: 200, json: PUSH_STATE } },
  { name: "deletePushSubscription", make: () => deletePushSubscription(), answer: { status: 200, json: { subscription: null } } },
  { name: "pushTest", make: () => pushTest(), answer: { status: 202, json: { queued: true } } },
  // W7's Task 50 (the whole-branch review's seat G): a chat opened with no hold, from an item and by its session.
  { name: "openChat", make: () => openChat(STQ), answer: { status: 200, json: { chat_id: ARCHIVE, created: false } } },
  { name: "startChat", make: () => startChat("e6f7a8b9-1794060000"), answer: { status: 200, json: { chat_id: ARCHIVE, created: false } } },
];

// The id a write's request carries as its own: its body's, or its query's for a DELETE, which sends no body.
function writeIdOf(request: SentRequest): string {
  return request.method === "DELETE" ? String(new URLSearchParams(request.query).get("write_id")) : idUnder("write_id")(request);
}

describe("the journal in the one door (5.5, 7.8; Review Focus 3)", () => {
  it.each(OTHER_WRITES)("anIdIsInTheJournalBeforeItsRequestLeaves: $name", async (w) => {
    const call = w.make();
    let arrived: { id: string; held: boolean } | null = null;
    // The scripted answer reads the database when the request arrives.
    b.f.on(call.method, call.path, async (request) => {
      const id = writeIdOf(request);
      arrived = { id, held: await app.journal.contains(id) };
      return w.answer;
    });
    const before = b.f.requests.length;
    expect((await flow.call(() => call)).type).toBe("accepted");
    expect(b.f.requests.slice(before).map((request) => request.method + " " + request.path)).toEqual([call.method + " " + call.path]);
    // The id hera was sent is the call's own, a write's row held it as the request arrived, and it is the one row the write left.
    expect(arrived).toEqual({ id: call.journal?.id, held: true });
    expect([await rowOf(call.journal!.id), await journalled()]).toEqual([{ kind: "write", at: START }, [call.journal!.id]]);
  });

  it.each(OTHER_WRITES)("aWritesIdTheJournalCouldNotKeepIsNeverSent: $name", async (w) => {
    const journal = theJournalKeepsNothing();
    const call = w.make();
    b.f.on(call.method, call.path, w.answer);
    const before = b.f.requests.length;
    expect(await flow.call(() => call)).toEqual({ type: "unsent", cause: "journal" });
    // The journal was asked once, of this write, and nothing left the device.
    expect([journal.tried(), b.f.requests.slice(before), await journalled()]).toEqual([1, [], []]);
  });

  it.each(WRITES)("anIdIsInTheJournalBeforeItsRequestLeaves: $name", async (w) => {
    let heldWhenItArrived: boolean | null = null;
    // The scripted answer reads the database when the request arrives.
    b.f.on("POST", w.path, async (request) => {
      heldWhenItArrived = await app.journal.contains(w.idOf(request));
      return { status: 202, json: w.accepted(request) };
    });
    await w.run();
    expect(sent(w.pathEnds).length).toBe(1);
    expect(heldWhenItArrived).toBe(true);
  });

  it.each(WRITES)("anIdTheJournalCouldNotKeepIsNeverSent: $name", async (w) => {
    const journal = theJournalKeepsNothing();
    const result = await w.run();
    // The journal was asked, and nothing left the device.
    expect(journal.tried()).toBeGreaterThan(0);
    expect(sent(w.pathEnds)).toEqual([]);
    expect(w.lineOf(result)).toBe(STORE);
    expect(await w.keptForLater()).toBe(true);
    expect(await journalled()).toEqual([]);
  });

  it("theOutboxJournalsAtTheFlushNotAtTheTap", async () => {
    await hearsNothing();
    expect(await flow.answer(shown(POLL), "1", null, "swipe")).toEqual({ type: "queued" });
    const [entry] = await new Outbox(b.db, DEVICE).all();
    const answerId = entry!.id;
    // The tap signed nothing: the journal holds no row of it.
    expect([await app.journal.contains(answerId), await journalled()]).toEqual([false, []]);
    b.f.on("POST", answerOf(POLL), (request) => ({ status: 202, json: held("answer", POLL, { answer_id: idUnder("answer_id")(request) }) }));
    await b.clock.advance(4_000);
    const flushedAt = b.clock.now();
    await hearsAgain();
    await flow.flush();
    await settle();
    // Live again the request leaves, signed then and not before, and its row is of that moment.
    expect(sent("/answer").map(idUnder("answer_id"))).toEqual([answerId]);
    expect(await rowOf(answerId)).toEqual({ kind: "answer", at: flushedAt });
    expect(flushedAt).toBe(START + 4_000);
  });

  it("aSecondSendOfTheSameIdRecordsItOnceWithTheLaterTime", async () => {
    // The answer's 202 is lost: hera may hold it, and it waits in the outbox under its id.
    b.f.on("POST", answerOf(POLL), { fail: true });
    expect(await flow.answer(shown(POLL), "1", null, "screen")).toEqual({ type: "queued" });
    const answerId = idUnder("answer_id")(sent("/answer")[0]!);
    // JournalFloorTests.anAnswerSentAgainAfterThirtyOneDaysKeepsItsRowThroughThePruneAtTheNextLaunch, the client's line:
    // a call hera never answered has journalled its id.
    expect(await rowOf(answerId)).toEqual({ kind: "answer", at: START });
    let secondAt: number | null = null;
    b.f.on("POST", answerOf(POLL), (request) => {
      secondAt = b.clock.now();
      return { status: 202, json: held("answer", POLL, { answer_id: idUnder("answer_id")(request), replayed: true }) };
    });
    await b.clock.advance(5_000);
    await flow.flush();
    await settle();
    // Two requests with one answer id, and one row: its first kind, and the later signing.
    expect(sent("/answer").map(idUnder("answer_id"))).toEqual([answerId, answerId]);
    expect(secondAt).toBeGreaterThan(START);
    expect(await rowOf(answerId)).toEqual({ kind: "answer", at: secondAt });
    expect(await journalled()).toEqual([answerId]);
  });

  it("anAnswerAnotherTabJournalledIsHeldHere", async () => {
    // A second window of the browser: an app over a connection of its own to the one database, under the same key.
    const second = appOn(await openDb(b.factory));
    await second.start(true);
    await settle();
    expect([second.phase.get(), second.device.get()?.deviceId, second.journal === app.journal]).toEqual(["paired", DEVICE, false]);
    let heldThereWhenItArrived: boolean | null = null;
    b.f.on("POST", answerOf(POLL), async (request) => {
      heldThereWhenItArrived = await second.journal.contains(idUnder("answer_id")(request));
      return { status: 202, json: held("answer", POLL, { answer_id: idUnder("answer_id")(request) }) };
    });
    expect(await flow.answer(shown(POLL), "1", null, "screen")).toEqual({ type: "held", holdId: H });
    const answerId = idUnder("answer_id")(sent("/answer")[0]!);
    // The second window holds the row as the first one's request arrives at hera, and after.
    expect([heldThereWhenItArrived, await second.journal.contains(answerId)]).toEqual([true, true]);
  });

  it("thePairingsCallsAndEveryReadJournalNothing", async () => {
    // Another browser, which keeps no key: its pairing's POST and its polls, then its first sync, an item's whole read and a chat's page.
    const other = await setUp();
    const CODE = "day6-mTEWr8OgGabwfPAjg", GENERATOR = fromBase64Url(GENERATOR_B64URL)!;
    const made = async (): Promise<CryptoKeyPair> => ({
      privateKey: await scalarOneKey(),
      publicKey: await crypto.subtle.importKey("raw", GENERATOR, { name: "ECDSA", namedCurve: "P-256" }, true, ["verify"]),
    });
    vi.spyOn(crypto.subtle, "generateKey").mockImplementation(made as unknown as typeof crypto.subtle.generateKey);
    const pairing = makeApp(other);
    apps.push(pairing);
    // Every record asked of the app's journal, whichever of its clients asked.
    const asked: string[] = [];
    const record = pairing.journal.record.bind(pairing.journal);
    pairing.journal.record = (id, kind, at) => {
      asked.push(kind + " " + id);
      return record(id, kind, at);
    };
    await pairing.start(true);
    expect(pairing.phase.get()).toBe("unpaired");
    other.f.on("POST", "/v1/pair", { status: 202, json: { device_id: DEVICE, state: "pending", awaiting: ["terminal"], comparison_code: "734394",
      gateway: "hera", env: "dev" } });
    other.f.on("GET", "/v1/sync", { status: 403, json: refusal("device_pending", "Confirm the code on hera.") });
    await pairing.offerCode(CODE);
    void pairing.pairing.pair();
    await settle();
    expect(pairing.pairing.step.get()).toMatchObject({ name: "confirm", code: "734 394" });
    await other.clock.advance(POLL_MS);
    // John confirms at hera: the next poll is answered, the pairing is committed, and the engine syncs and follows the stream.
    other.f.on("GET", "/v1/sync", FIRST());
    await other.clock.advance(POLL_MS);
    expect([pairing.phase.get(), pairing.syncState.get()]).toEqual(["paired", { name: "live" }]);
    const paired = pairing.session.get()!;
    other.f.on("GET", "/v1/items/" + POLL, { status: 200, json: { item: (itemEvent(1001, "c17-poll-r6") as { data: unknown }).data } });
    other.f.on("GET", chatOf(ARCHIVE), { status: 200, json: { messages: rawMessagesOf(ARCHIVE), more: false } });
    expect((await paired.whole(POLL)).item?.id).toBe(POLL);
    await paired.openChat(paired.stored(ARCHIVE)!).load();
    const paths = other.f.requests.map((request) => request.method + " " + request.path);
    expect(paths).toContain("POST /v1/pair");
    expect(paths.filter((path) => path === "GET /v1/sync").length).toBeGreaterThanOrEqual(3);
    expect(paths).toEqual(expect.arrayContaining(["GET /v1/stream", "GET /v1/items/" + POLL, "GET " + chatOf(ARCHIVE)]));
    expect(asked).toEqual([]);
    expect(await recordsOf(other.db, "journal")).toEqual([]);
  });
});

describe("what a journal that keeps nothing comes to (5.5; the pre-flight's F5)", () => {
  it("theAnswersStripSaysThatItWasNotSentAndWhyAndNothingIsQueued", async () => {
    theJournalKeepsNothing();
    expect(await flow.answer(shown(POLL), "1", null, "screen")).toEqual({ type: "refused", line: STORE });
    // Said of the answer and its session, in the danger's tone, with the control that opens the item again, and for no set time (John's word of
    // 2026-12-05: a press either becomes an answer or the page tells him plainly that it did not).
    expect(flow.strip.get()).toEqual({ text: "Not sent \u00B7 File (2) only \u00B7 ares-pipeline \u00B7 " + STORE, undoable: false, tone: "danger", target: POLL, untilMs: null,
      holdId: null, opens: POLL, sinceMs: START });
    expect([[...flow.marks.get().sending], [...flow.marks.get().queued], await waiting()]).toEqual([[], [], []]);
    // The item can be answered again: nothing of the refused answer stands in its way.
    app.journal.record = () => Promise.resolve();
    b.f.on("POST", answerOf(POLL), (request) => ({ status: 202, json: held("answer", POLL, { answer_id: idUnder("answer_id")(request) }) }));
    expect(await flow.answer(shown(POLL), "1", null, "screen")).toEqual({ type: "held", holdId: H });
  });

  // An id the journal could not keep was never signed (5.5), so nothing of
  // that send reached hera: the mark the send wrote on its entry is taken off
  // again (W7's Task 12), and the entry is one no window sent. For an answer
  // that is what its Undo reads: John queued it in one window, whose strip
  // offers its Undo for 2 s, a second window's flush met the full store, and
  // the Undo says undone, where the mark left on would have it wait for a
  // hold hera cannot have. For a message it is what lets its words into the
  // chat's stored draft, which takes none that hera may hold.
  const REFUSED_ENTRIES: { name: string; run: () => Promise<void> }[] = [
    {
      name: "answer",
      run: async () => {
        // A second window of the browser: an app over a connection of its own to the one database, under the same key.
        const second = appOn(await openDb(b.factory));
        await second.start(true);
        await settle();
        expect([second.phase.get(), second.syncState.get()]).toEqual(["paired", { name: "live" }]);
        await hearsNothing();
        expect(second.syncState.get().name).toBe("backoff");
        expect(await flow.answer(shown(POLL), "1", null, "swipe")).toEqual({ type: "queued" });
        // The second window hears hera first, and its journal keeps nothing: its flush asks one row, and sends nothing.
        const journal = theJournalKeepsNothing(second);
        b.f.on("GET", "/v1/sync", NOTHING_NEW);
        second.online();
        await settle();
        expect(second.syncState.get()).toEqual({ name: "live" });
        expect([journal.tried(), sent("/answer")]).toEqual([1, []]);
        expect(second.session.get()!.flow.strip.get()).toMatchObject({ text: STORE, undoable: false });
        expect((await waiting()).map((record) => [(record as { target: string }).target, marked(record)])).toEqual([[POLL, false]]);
        // The first window's strip still offers the Undo of the answer it queued, and the Undo says undone.
        expect(flow.strip.get()).toMatchObject({ text: QUEUED, undoable: true });
        expect(await flow.undo()).toEqual({ type: "undone" });
        expect([await waiting(), [...flow.marks.get().queued], [...flow.marks.get().sending], sent("/answer")]).toEqual([[], [], [], []]);
      },
    },
    {
      name: "message",
      run: async () => {
        await hearsNothing();
        chat.typed(MIGRATE);
        await chat.send(tapOn(chat));
        expect([view(chat).draft, view(chat).line]).toEqual(["", QUEUED]);
        const [entry] = await new Outbox(b.db, DEVICE).all();
        const journal = theJournalKeepsNothing();
        await hearsAgain();
        expect([journal.tried(), sent("/messages")]).toEqual([1, []]);
        expect(flow.strip.get()).toMatchObject({ text: STORE });
        const kept = await waiting();
        expect(kept.map((record) => [(record as { id: string }).id, (record as { text: string }).text, marked(record)])).toEqual([[entry!.id, MIGRATE, false]]);
        // The store's own word on it: a message that hera may hold moves to no stored draft, and this one moves.
        expect(await new Outbox(b.db, DEVICE).moveMessageToDraft(entry!.id)).toBe("moved");
        expect([await waiting(), await new DraftStore(b.db).get(ARCHIVE)]).toEqual([[], MIGRATE]);
      },
    },
  ];
  it.each(REFUSED_ENTRIES)("anEntryWhoseJournalRowWasRefusedIsNotCalledTried: $name", async (entry) => {
    await entry.run();
  });

  // And the flush does not end at such an entry (W7's Task 12): each entry
  // after it has its turn, its own id asked of the journal. Where the store
  // refuses every row, every entry is asked once, nothing leaves the device,
  // and the line is the store's; where it refuses one row and keeps the
  // next, the next entry goes in the same flush, under the line that was
  // said of the first; and the first goes at the next flush, once its row is
  // kept.
  it("theFlushGoesOnPastAnEntryTheJournalRefused", async () => {
    await hearsNothing();
    expect(await flow.answer(shown(POLL), "1", null, "swipe")).toEqual({ type: "queued" });
    // A second later, so that the poll's answer is the older and goes first.
    await b.clock.advance(1_000);
    expect(await flow.answer(shown(MENU), "1", null, "swipe")).toEqual({ type: "queued" });
    // And 2 s on, so that the menu's Queued strip, with its Undo, is over: a flush's line never takes a live Undo's place.
    await b.clock.advance(2_000);
    expect((await waiting()).map(marked)).toEqual([false, false]);
    const journal = theJournalKeepsNothing();
    await hearsAgain();
    // The session's own flush, as hera was heard: a row was asked for each entry in its turn, and nothing was sent.
    expect(journal.tried()).toBe(2);
    expect(sent("/answer")).toEqual([]);
    expect(flow.strip.get()).toMatchObject({ text: STORE, undoable: false });
    // Both entries wait still, neither with the mark of a send tried.
    const targetsAndMarks = async (): Promise<unknown[]> => (await waiting()).map((record) => [(record as { target: string }).target, marked(record)]).sort();
    expect(await targetsAndMarks()).toEqual([[MENU, false], [POLL, false]].sort());
    expect([[...flow.marks.get().queued].sort(), [...flow.marks.get().sending]]).toEqual([[MENU, POLL].sort(), []]);

    // The store refuses the next row it is asked, the poll's, and keeps the one after, the menu's.
    const lines: string[] = [];
    flow.strip.subscribe((strip) => {
      if (strip !== null) lines.push(strip.text);
    });
    const record: InboxApp["journal"]["record"] = Object.getPrototypeOf(app.journal).record.bind(app.journal);
    let asked = 0;
    app.journal.record = (id, kind, at) => {
      asked += 1;
      return asked === 1 ? Promise.reject(new JournalError(new Error("QuotaExceededError"))) : record(id, kind, at);
    };
    b.f.on("POST", answerOf(MENU), (request) => ({ status: 202, json: held("answer", MENU, { answer_id: idUnder("answer_id")(request) }) }));
    await flow.flush();
    await settle();
    expect([asked, sent("/answer").map((request) => request.path), lines.includes(STORE)]).toEqual([2, [answerOf(MENU)], true]);
    expect(await targetsAndMarks()).toEqual([[POLL, false]]);
    expect([[...flow.marks.get().queued], [...flow.marks.get().sending]]).toEqual([[POLL], [MENU]]);

    // The poll's answer goes at the next flush, under the id it was queued with, journalled first.
    const [entry] = await new Outbox(b.db, DEVICE).all();
    b.f.on("POST", answerOf(POLL), (request) => ({ status: 202, json: held("answer", POLL, { hold_id: H2, answer_id: idUnder("answer_id")(request) }) }));
    await flow.flush();
    await settle();
    expect([sent("/answer").map(idUnder("answer_id"))[1], await app.journal.contains(entry!.id), await waiting()]).toEqual([entry!.id, true, []]);
  });

  // The mark an answer was entered with, its first call lost on its way, is
  // not the refused send's to take off: that first call may have reached
  // hera, whatever became of the outbox's send after it. The entry keeps the
  // mark, and taken out of the store it is not unsent for certain.
  it("aLostAnswersMarkOutlivesASendTheJournalRefused", async () => {
    b.f.on("POST", answerOf(POLL), { fail: true });
    expect(await flow.answer(shown(POLL), "1", null, "screen")).toEqual({ type: "queued" });
    // 2 s on, its Queued strip, with its Undo, is over.
    await b.clock.advance(2_000);
    const journal = theJournalKeepsNothing();
    await flow.flush();
    await settle();
    expect([journal.tried(), sent("/answer").length, flow.strip.get()?.text]).toEqual([1, 1, STORE]);
    expect((await waiting()).map((record) => (record as { tried?: unknown }).tried)).toEqual([true]);
    const outbox = new Outbox(b.db, DEVICE);
    const [entry] = await outbox.all();
    expect(await outbox.take(entry!.id)).toBe(false);
  });

  it("aWaitingMessageTheJournalCouldNotKeepStaysInTheOutboxAndGoesAtALaterFlush", async () => {
    await hearsNothing();
    chat.typed(MIGRATE);
    await chat.send(tapOn(chat));
    expect([view(chat).draft, view(chat).line]).toEqual(["", QUEUED]);
    const [entry] = await new Outbox(b.db, DEVICE).all();
    // An answer queued a second later waits behind the message; 2 s on, its Queued strip is over.
    await b.clock.advance(1_000);
    expect(await flow.answer(shown(MENU), "1", null, "swipe")).toEqual({ type: "queued" });
    await b.clock.advance(2_000);
    const journal = theJournalKeepsNothing();
    await hearsAgain();
    // The flush asked the journal of the message, sent nothing, kept the entry, with no mark of a send tried, and went on
    // to the answer, whose row the journal did not keep either; the strip says why.
    expect([journal.tried(), sent("/messages"), sent("/answer")]).toEqual([2, [], []]);
    expect(flow.strip.get()).toMatchObject({ text: STORE });
    const kept = (await waiting()).find((record) => (record as { id: string }).id === entry!.id);
    expect([kept, marked(kept)]).toEqual([expect.objectContaining({ text: MIGRATE }), false]);
    expect((await waiting()).length).toBe(2);
    expect([view(chat).draft, view(chat).line]).toEqual(["", QUEUED]);
    // The journal keeps rows again: the next flush sends the message under its id, journalled first, and the answer after it.
    app.journal.record = Object.getPrototypeOf(app.journal).record;
    let heldWhenItArrived: boolean | null = null;
    b.f.on("POST", chatOf(ARCHIVE), async (request) => {
      heldWhenItArrived = await app.journal.contains(idUnder("message_id")(request));
      return { status: 202, json: held("message", ARCHIVE, { message_id: idUnder("message_id")(request) }) };
    });
    b.f.on("POST", answerOf(MENU), (request) => ({ status: 202, json: held("answer", MENU, { answer_id: idUnder("answer_id")(request) }) }));
    await flow.flush();
    await settle();
    expect([sent("/messages").map(idUnder("message_id")), heldWhenItArrived, sent("/answer").length, await waiting()]).toEqual([[entry!.id], true, 1, []]);
  });

  // A chat's messages go in their order. So the flush that goes on past a
  // message whose row the journal refused passes over the later messages of
  // that chat, whose own rows the journal would have kept: sent then, they
  // would reach the session ahead of the words John wrote first. Both go at
  // the next flush, the first first.
  it("aLaterMessageOfTheChatWaitsBehindOneTheJournalRefused", async () => {
    await hearsNothing();
    chat.typed(MIGRATE);
    await chat.send(tapOn(chat));
    await b.clock.advance(1_000);
    chat.typed(FAST_TESTS);
    await chat.send(tapOn(chat));
    const queuedIds = (await new Outbox(b.db, DEVICE).all()).map((entry) => entry.id);
    expect((await new Outbox(b.db, DEVICE).all()).map((entry) => entry.text)).toEqual([MIGRATE, FAST_TESTS]);
    // The store refuses the first row it is asked, and would keep any other.
    const record: InboxApp["journal"]["record"] = app.journal.record.bind(app.journal);
    let asked = 0;
    app.journal.record = (id, kind, at) => {
      asked += 1;
      return asked === 1 ? Promise.reject(new JournalError(new Error("QuotaExceededError"))) : record(id, kind, at);
    };
    b.f.on("POST", chatOf(ARCHIVE), (request) => ({ status: 202, json: held("message", ARCHIVE, { hold_id: sent("/messages").length === 1 ? H : H2,
      message_id: idUnder("message_id")(request) }) }));
    await hearsAgain();
    expect([asked, sent("/messages"), flow.strip.get()?.text]).toEqual([1, [], STORE]);
    expect([(await new Outbox(b.db, DEVICE).all()).map((entry) => entry.id), (await waiting()).map(marked)]).toEqual([queuedIds, [false, false]]);
    await flow.flush();
    await settle();
    expect([sent("/messages").map(idUnder("message_id")), await waiting()]).toEqual([queuedIds, []]);
  });

  it("aChipsWordTheJournalCouldNotKeepStandsInTheComposerUnderTheLine", async () => {
    theJournalKeepsNothing();
    chat.typed(HALF);
    await chat.sendQuickReply("Yes", tapOn(chat));
    // The word John tapped is before what the composer held, on a line of its own, so that the line speaks of words he sees.
    expect([view(chat).draft, view(chat).line, sent("/messages")]).toEqual(["Yes\n" + HALF, STORE, []]);
    // Sent from the composer once the journal keeps rows again, the same text goes under the id it was kept with.
    app.journal.record = Object.getPrototypeOf(app.journal).record;
    b.f.on("POST", chatOf(ARCHIVE), (request) => ({ status: 202, json: held("message", ARCHIVE, { message_id: idUnder("message_id")(request) }) }));
    await b.clock.advance(SETTLE_MS);
    await chat.send(tapOn(chat));
    expect(sent("/messages").map((request) => bodyOf(request)["text"])).toEqual(["Yes\n" + HALF]);
    expect(await journalled()).toEqual([idUnder("message_id")(sent("/messages")[0]!)]);
  });

  it("aConfirmationsSendTheJournalCouldNotKeepLeavesTheTextInTheComposer", async () => {
    // hera asks whether the text goes as a command; John confirms, and the journal keeps nothing by then.
    b.f.on("POST", chatOf(ARCHIVE), { status: 422, json: refusal("confirm_command", "Send as a command?") });
    chat.typed("/compact");
    await chat.send(tapOn(chat));
    expect(view(chat).prompt).toEqual({ type: "command" });
    const first = sent("/messages").length;
    theJournalKeepsNothing();
    await b.clock.advance(SETTLE_MS);
    await chat.confirmPrompt();
    expect([sent("/messages").length - first, view(chat).draft, view(chat).line, view(chat).prompt]).toEqual([0, "/compact", STORE, null]);
  });

  it("aSendAgainTheJournalCouldNotKeepPutsNothingIntoTheComposer", async () => {
    theJournalKeepsNothing();
    await chat.resend(JOHNS_HELD, tapOn(chat));
    // The line is the send's, as a refusal's is; the message never left the chat's list, and the composer holds what it held: nothing.
    expect([view(chat).draft, view(chat).line, sent("/resend"), listed(chat).includes(JOHNS_HELD)]).toEqual(["", STORE, [], true]);
  });
});

describe("a failed call is read in one place, the journal's failure too (the pre-flight's F5)", () => {
  // A flow over a client of the test's own, which answers each call as `answer` says.
  function flowOver(answer: (path: string) => Promise<unknown>): AnswerFlow {
    return new AnswerFlow({ client: { call: (endpoint) => answer(endpoint.path).then((value) => endpoint.decode(value as never)) },
      outbox: new Outbox(b.db, DEVICE), drafts: new DraftStore(b.db), locks: b.locks.port(), holdMs: () => 3_000, offline: () => false, now: b.clock.now,
      timeZone: "UTC", deviceId: DEVICE });
  }
  const journalFails = (): Promise<never> => Promise.reject(new JournalError(new Error("QuotaExceededError")));

  it("callReadsAJournalErrorAsUnsentWithItsCauseAndAnyOtherErrorWithNone", async () => {
    const reads = async (thrown: unknown): Promise<CallResult<unknown>> => flowOver(() => Promise.reject(thrown)).call(() => markRead(POLL, true, "read", 3_000));
    expect(await reads(new JournalError(new Error("QuotaExceededError")))).toEqual({ type: "unsent", cause: "journal" });
    const other = await reads(new RangeError("an item id out of form"));
    expect([other, "cause" in other]).toEqual([{ type: "unsent" }, false]);
    // One line for each, wherever the call is read.
    expect([unsentLine({ type: "unsent", cause: "journal" }, PANE), unsentLine({ type: "unsent" }, PANE), unsentLine({ type: "unsent" }, OFFLINE)])
      .toEqual([STORE, PANE, OFFLINE]);
  });

  it("everyOtherReaderOfACallThatWasNeverSentShowsTheStoresLineForThatCause", async () => {
    // Each of the calls below names a write's id: a Mark read and an Undo since W7's Task 8, and a chat opened without a
    // hold since its Task 50. Whichever it is, a client that rejected so is read alike, by the one function.
    const refusing = flowOver(journalFails);
    expect(await refusing.write({ type: "read" }, shown(POLL))).toEqual({ type: "refused", line: STORE });
    expect(refusing.strip.get()).toMatchObject({ text: STORE, undoable: false });
    expect(await refusing.openChat(session.stored(ARCHIVE)!)).toEqual({ type: "refused", line: STORE });
    expect(await openSessionChat(refusing, "e6f7a8b9-1794060000", () => OFFLINE)).toEqual({ chatId: null, line: STORE });
    // An Undo whose DELETE was never sent: the hold stands, and the strip offers the Undo again under the line.
    const undoing = flowOver((path) => (path === cancelHold(H).path ? journalFails() : Promise.resolve(held("read", POLL, {}))));
    expect(await undoing.write({ type: "read" }, shown(POLL))).toEqual({ type: "held", holdId: H });
    expect(await undoing.undo()).toEqual({ type: "refused", line: STORE });
    expect(undoing.strip.get()).toMatchObject({ text: STORE, undoable: true, holdId: H });
  });
});
