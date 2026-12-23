// Sending in a chat (the system design's S7.4; the design's 7.5 and 7.7,
// points 3 to 6; C3.4, CC-20, CC-74): Send, a chip, a confirmation, Send
// again and Done for now, each naming what its tap took from what the chat's
// list had drawn. Groups of tests, each named for where its tests come from.
//
// The first is the plan's own cases. The others are named for Swift files.
// An item is the sample of that id (`chat-discussion` is ingest-worker-3's
// chat, `chat-handover` archive-migrate's, `prose-chat` ares-pipeline's,
// `prose-page` the page that is a chat by its kind); a moment is a number of
// milliseconds; and hera's answers are scripted.
//
// How the cases stand:
// - What a message names is what the list drew (the design, 7.7 point 2). A
//   test commits the model's entries to a record of what was drawn and takes
//   the tap from it (`tap`), and a send takes that tap and nothing else.
// - No store holds a chat's messages (the design, 7.3). Hera serves the
//   chat's page, and the messages a change of the stream brought are handed
//   in by `incoming`.
// - A chat that is not listed takes no send (7.7 point 6): a tap of a list
//   that drew no listed chat is no tap, and the line reads `Offline: opens
//   when hera answers`.
// - There is one origin, so a call that got no answer is one POST.
// - The controls of the chat's bottom that start a write, a chip and Done
//   for now, take nothing for SETTLE_MS after the bottom moved (the
//   pre-flight's D4): a test moves the clock on before it taps one
//   (`settled`). Send is John's own text's, and is not held. A
//   confirmation's Send is held from the moment hera asks, since hera's
//   answer brings it and no press of John's (the standing rule of
//   stillness): a test moves the clock on before it confirms, and before a
//   confirm that must send nothing for a reason of its own.
// - A chip also takes nothing while the chat's list shows a message of John's
//   in its hold, and every send that was taken is a move of the bottom (the
//   fix wave's W3): where a test taps a chip after a send, it first has hera
//   list that message as sent on, out of its hold, and moves the clock on.
// - A message this model queued that leaves the outbox while hera's page
//   does not list it comes back to the composer (the fix wave's W4): where a
//   test takes such a message out of the outbox by hand, as after another
//   window's send, hera's page lists it.
// - Send waits a settle time of its own after the model joined a text to one
//   the composer held, a text that came back before what John had typed (the
//   fix wave's W7): where a test sends straight after such a join, it moves
//   the clock on first.
// - Send also waits a settle time where a screen's first drawing of the chat
//   arms it by text John did not type in that drawing: a stored draft or a
//   text the flow kept that a load put into an empty composer, a text handed
//   into an empty composer within the settle time of the first drawing, and
//   what a kept model's composer holds as another screen takes it (W7's Task
//   22). A test's clock stands still unless the test moves it, so where a
//   test hands a text back straight after it opens a chat, it first lets the
//   first drawing have its time; and where a chat opens or is read again
//   onto a stored draft and the test then sends, it moves the clock on first.
// - A page asked as the chat anew keeps the earlier pages it does not
//   contradict (W7's Task 22): the fix wave's cases that told such a page
//   from one that only joins by the earlier page's going tell it now by what
//   the page contradicts, a message from its oldest on that hera lists no
//   longer.
// - The connection's line is the session's to compose (D13), and is stubbed.
// - John's own edit of the composer is `typed`.
// - A text that stays with John after a send that may have reached hera, and
//   one that came back out of the outbox, is kept with its message id (D3):
//   the same text sent again goes under that id, with the new tap's value.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7".
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DrawnList } from "../../../src/core/chat/drawn";
import type { ShownAtTap } from "../../../src/core/chat/drawn";
import { entryId, showsAHold } from "../../../src/core/chat/entries";
import type { ChatEntry } from "../../../src/core/chat/entries";
import { ChatModel } from "../../../src/core/chat/model";
import type { ChatDeps, ChatPrompt, ChatView } from "../../../src/core/chat/model";
import { promptQuestion } from "../../../src/core/chat/over";
import { StandingRefusals } from "../../../src/core/chat/standing";
import { chipsWait, ownReplies } from "../../../src/core/chat/replies";
import { AnswerFlow } from "../../../src/core/item/answerFlow";
import type { FlowDeps } from "../../../src/core/item/answerFlow";
import { MESSAGE_LIMIT } from "../../../src/core/item/replyText";
import { GatewayClient } from "../../../src/core/net/client";
import { HerasClock } from "../../../src/core/net/herasClock";
import { SETTLE_MS } from "../../../src/core/settle";
import { REST_MS } from "../../../src/core/stream/stillness";
import { openDb, requested, wipeRevoked } from "../../../src/core/store/db";
import type { ChannelPort } from "../../../src/core/ports";
import { DraftStore } from "../../../src/core/store/drafts";
import { MarksStore } from "../../../src/core/store/marks";
import { Outbox } from "../../../src/core/store/outbox";
import type { ChatMessage, Delivery } from "../../../src/core/wire/events";
import type { Health } from "../../../src/core/wire/health";
import { isUuid, newUuid } from "../../../src/core/wire/ids";
import { withheldForm } from "../../../src/core/wire/item";
import type { ChatInfo, Item, Marks } from "../../../src/core/wire/item";
import type { JsonValue } from "../../../src/core/wire/json";
import { formatWireTime } from "../../../src/core/wire/time";
import { handover, messagesOf, rawMessagesOf } from "../../support/chat";
import { TestClock, settle } from "../../support/clock";
import { GENERATOR_B64URL, T0, scalarOneKey } from "../../support/keys";
import { TestChannel, TestLocks } from "../../support/locks";
import { item, refusal } from "../../support/pages";
import { A_WRITE_ID, ORIGIN, ScriptedFetch } from "../../support/scriptedFetch";
import { DEVICE, HEALTH, until } from "../../support/session";
import type { Answer as Scripted, SentRequest } from "../../support/scriptedFetch";

// The plan's chat, archive-migrate's, and its message call, which is also the call that reads its messages.
const CHAT = "chat:e6f7a8b9-1794060000", POST = "/v1/chats/" + CHAT + "/messages";
// The Swift tests' chat, ingest-worker-3's; the prose chat, ares-pipeline's; and the page that is a chat by its kind.
const TALK = "chat:48d63b54-1793914207", TALK_POST = "/v1/chats/" + TALK + "/messages";
const PROSE = "chat:0a1b2c3d-1794000000", PROSE_POST = "/v1/chats/" + PROSE + "/messages";
const PAGE = "page:fedcba9876543210fedcba9876543210";
// The first id the model's `newId` gives, and hera's hold of the plan's message; a second hold.
const M = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d";
const H = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", G = "7a2d1b4f-3c5e-4f60-9b0c-1d2e3f4a5b6c";
const ACCEPTED = { hold_id: H, due_at: "2026-11-07T22:24:08.000Z", op: "message", target: CHAT, answer_id: null, message_id: M, replayed: false };
// John's held message of the plan's chat, which offers Send again; the Swift tests' held message; and the prose chat's two of John's.
const JOHNS = "8e9f0a1b-2c3d-4e4f-9a5b-6c7d8e9f0a1b", HELD = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d";
const NOT_SENT_ONE = "5b6c7d8e-9f0a-4b1c-8d2e-3f4a5b6c7d8e", QUEUED_ONE = "6c7d8e9f-0a1b-4c2d-9e3f-4a5b6c7d8e9f";
const A = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", B = "1a9f6b63-4d2e-4c9f-8b88-6e3d9f2a7c21";

// The lines the cases name. The connection's line is the session's to compose (D13), and is stubbed.
const OPENS = "Offline: opens when hera answers", OFFLINE = "Offline \u00B7 last synced 22:20", NOT_SENT = "Not sent \u00B7 Send";
const QUEUED = "Queued: sends when hera answers", REVOKED = "This device was revoked.", IN_THE_PANE = "Answer at the terminal.";
const NOTHING_TO_SEND = "Nothing to send.", TOO_LONG = "Too long: at most 4000 characters.", UNCERTAIN = "Uncertain: check the session";
const TO_ARCHIVE = "Message to archive-migrate \u00B7 Undo", TO_WORKER = "Message to ingest-worker-3 \u00B7 Undo";
const TO_PIPELINE = "Message to ares-pipeline \u00B7 Undo";
// What a proxy between the page and hera answers of its own: a page, and no body of C0.6's.
const PROXYS_PAGE = "<html><head><title>502 Bad Gateway</title></head><body><center><h1>502 Bad Gateway</h1></center></body></html>";

// A change that brings nothing.
const NOTHING = { messages: [], resynced: false };

// `of` with the keys of `over` in place of its chat part's, of its marks', and with another title.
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
function message(id: string, seq: number, p: { at?: string; from?: string; via?: string | null; text?: string | null; delivery?: Delivery | null;
  rev?: number; chat?: string } = {}): ChatMessage {
  const from = p.from ?? "agent";
  return { chat_id: p.chat ?? TALK, message_id: id, seq, rev: p.rev ?? 1, from, via: p.via ?? null, device_id: null, at: p.at ?? time(2),
    text: p.text === undefined ? "text" : p.text, format: from === "agent" ? "markdown" : "plain", ask: null, binding: null, divider: null,
    after_other_input: false, delivery: p.delivery ?? null, withheld: false };
}

// A delivery in `state`, with `line` under it, and Send again offered when `resend`.
function delivery(state: string, line: string | null = null, resend: boolean = false): Delivery {
  return { state, wait: null, line, hold_id: null, due_at: null, saved_at: null, sent_at: null, replied_at: null, resend };
}

// `of` as the stream brings a Positron chat's message: withheld, without its text and its ask (C1.6).
const withheld = (of: ChatMessage): ChatMessage => ({ ...of, text: null, ask: null, withheld: true });

// hera's 202 for the hold `holdId` of a message to `target`, due 3 s after T0, with the keys of `over` in place of those.
function accepted(holdId: string, target: string, over: Record<string, unknown> = {}): Scripted {
  return { status: 202, json: { hold_id: holdId, due_at: "2026-11-07T22:20:08.000Z", op: "message", target, answer_id: null, message_id: null,
    replayed: false, ...over } };
}

// The 200 of `DELETE /v1/holds/{id}`, and its path.
const holdOf = (holdId: string): string => "/v1/holds/" + holdId;
function cancelled(holdId: string, target: string, op: string = "message"): Scripted {
  return { status: 200, json: { hold_id: holdId, state: "cancelled", op, target } };
}

// hera's refusal of `status`, with C0.6's body for `code` and `reason`, and `args` where it names any.
function refuses(status: number, code: string, reason: string, args: Record<string, unknown> = {}): Scripted {
  return { status, json: { error: { code, reason, args, retry_after_s: null } } };
}

// Answers each request with the next of `answers`, in their order, and every later one with the last.
function inTurn(...answers: Scripted[]): () => Scripted {
  let next = 0;
  return () => {
    const answer = answers[Math.min(next, answers.length - 1)]!;
    next += 1;
    return answer;
  };
}

// The test's own world, made afresh for each test: a scripted hera behind a
// real client, the three stores and W2's flow on a database of their own,
// what the session answers a model from, and the clock at T0 in UTC.
let f: ScriptedFetch, clock: TestClock, db: IDBDatabase;
let marks: MarksStore, drafts: DraftStore, outbox: Outbox, flow: AnswerFlow;
// What the flow and the model read at every tap; the snapshots behind `stored`; and the items behind `whole`.
let offline: boolean, mayShow: boolean, hold: number;
let snapshots: Map<string, Item>, wholes: Map<string, Item>;
// The ids the model's `newId` gives first, in their order; a new UUID once they are used up.
let nextIds: string[];
let deps: ChatDeps;

// A flow over the test's hera and stores: the session's answer on a Positron chat is its snapshot's. It asks a lock manager of
// its own, as one tab alone does, unless `over` hands it one that another flow asks too, as two tabs of a browser do; and it
// is on no channel, unless `over` hands it a tab's port on one.
async function flowOver(over: { outbox?: Outbox; drafts?: DraftStore; client?: (inner: FlowDeps["client"]) => FlowDeps["client"];
  locks?: TestLocks; channel?: ChannelPort } = {}): Promise<AnswerFlow> {
  const identity = { deviceId: DEVICE, privateKey: await scalarOneKey(), point: GENERATOR_B64URL };
  const inner = new GatewayClient({ fetch: f.fetch, origin: ORIGIN, identity: async () => identity, now: clock.now, setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout });
  const client = over.client?.(inner) ?? inner;
  const made = new AnswerFlow({ client, outbox: over.outbox ?? outbox, drafts: over.drafts ?? drafts, locks: (over.locks ?? new TestLocks()).port(), holdMs: () => hold,
    offline: () => offline, now: clock.now, timeZone: "UTC", deviceId: DEVICE, heldAsPositron: async (chatId) => snapshots.get(chatId)?.positron === true,
    channel: over.channel });
  await made.start();
  return made;
}

// What a model is given, over the flow `of` and the outbox `kept`.
function depsOver(of: AnswerFlow, kept: Outbox, timeZone: string = "UTC"): ChatDeps {
  return { flow: of, outbox: kept, drafts, stored: (id) => snapshots.get(id) ?? null,
    whole: async (id) => ({ item: wholes.get(id) ?? null, live: !offline }), marksOf: () => 0, offline: () => offline, offlineLine: () => OFFLINE,
    mayShowPositronText: () => mayShow, now: clock.now, timeZone, newId: () => nextIds.shift() ?? newUuid(), setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout };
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
  hold = 3000;
  snapshots = new Map();
  wholes = new Map();
  nextIds = [M];
  flow = await flowOver();
  deps = depsOver(flow, outbox);
});

// A model of `chat` over the test's world, loaded: hera serves `listed` as
// the page of its messages, unless `listed` is null, which leaves hera's
// answer as the test scripted it.
async function open(chat: Item, listed: unknown[] | null = [], given: ChatDeps = deps): Promise<ChatModel> {
  if (listed !== null) f.on("GET", "/v1/chats/" + chat.id + "/messages", page(listed));
  const model = new ChatModel(chat, given);
  await model.load();
  return model;
}

const view = (of: ChatModel): ChatView => of.view.get();
const ids = (of: ChatModel): string[] => view(of).entries.map(entryId);

// The message `id` among what `of` lists, or null.
function listedMessage(of: ChatModel, id: string): ChatMessage | null {
  for (const entry of view(of).entries) if (entry.type === "message" && entry.message.message_id === id) return entry.message;
  return null;
}

// The tap of a list that drew what `of` shows now: a record that committed
// the view's entries, and whether the chat was listed, and the value a tap
// takes of it; null for a chat that is not listed.
function tap(of: ChatModel): ShownAtTap | null {
  const drawn = new DrawnList(view(of).id);
  drawn.commit(view(of).entries, view(of).listed);
  return drawn.takeAtTap();
}

// A record that drew what `of` shows now.
function drawnOf(of: ChatModel): DrawnList {
  const drawn = new DrawnList(view(of).id);
  drawn.commit(view(of).entries, view(of).listed);
  return drawn;
}

// The stream brings `messages` of a chat to `of`.
const incoming = (of: ChatModel, ...messages: ChatMessage[]): void => of.changed({ messages, resynced: false });

// The bottom's controls have waited their time (D4).
const settled = (): Promise<void> => clock.advance(SETTLE_MS);

// The requests whose method is POST, and the parsed body of the i-th of them, from the end for a negative `i`.
const posts = (): SentRequest[] => f.requests.filter((request) => request.method === "POST");
const sentBody = (i: number): Record<string, unknown> => JSON.parse(new TextDecoder().decode(posts().at(i)!.body)) as Record<string, unknown>;
const sentBodies = (): Record<string, unknown>[] => posts().map((_, index) => sentBody(index));

// Every record of the store `name` of the test's database, read in one transaction.
const recordsOf = (name: string): Promise<unknown[]> => requested(db.transaction(name).objectStore(name).getAll());

// Holds every request of `method` to `path` until `open` is called, then answers each with `answer`.
function gate(method: string, path: string, answer: Scripted): { open: () => void } {
  let release: () => void = () => {};
  const waited = new Promise<void>((resolve) => {
    release = resolve;
  });
  f.on(method, path, () => waited.then(() => answer));
  return { open: () => release() };
}

// Waits until hera has been sent `count` POSTs: the call is out, at its gate or answered.
const posted = (count: number): Promise<void> => until(() => posts().length >= count);

// What the app does at a revocation, as the session and the app make it: the flow and the stores end, and the stores are wiped.
async function revoke(): Promise<void> {
  flow.close();
  marks.end();
  drafts.end();
  outbox.end();
  const tx = db.transaction("key", "readwrite");
  tx.objectStore("key").put({ device_id: DEVICE }, "active");
  await new Promise<void>((resolve, reject) => {
    tx.addEventListener("complete", () => resolve());
    tx.addEventListener("abort", () => reject(new Error("the key's record was not kept")));
  });
  expect(await wipeRevoked(db, DEVICE)).toBe(true);
}

// An outbox whose readings can be held back once they have read.
class Slow extends Outbox {
  held: Promise<void> | null = null;

  override async all(): ReturnType<Outbox["all"]> {
    const read = await super.all();
    if (this.held !== null) await this.held;
    return read;
  }
}

describe("the plan's own cases", () => {
  it("aMessageThatArrivedSinceTheLastCommitIsNotNamed", async () => {
    const model = await open(item("chat-handover"), rawMessagesOf(CHAT).slice(0, 3));
    const drawn = drawnOf(model);
    incoming(model, handover[3]!);                                    // m-2004 arrives in the frame of the tap
    expect(entryId(view(model).entries.at(-1)!)).toBe("m-2004");      // the model lists it; no render has committed it
    model.typed("Skip them and migrate.");
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    await model.send(drawn.takeAtTap());
    expect(sentBody(-1).shown_message_id).toBe("m-2002");            // what John had read
  });

  // John's item of 2026-11-30: a send that hera refuses by a switch that does not end by itself says so by the field, and
  // from then on before he types: the reason stands in its own place, Send takes nothing, and hera's changed word frees it.
  it("aSwitchsRefusalStandsByTheFieldUntilHerasWordChanges", async () => {
    const reason = "Answers paused on conductor until you approve the refresh.";
    let health: Health | null = HEALTH;
    const standing = new StandingRefusals(() => health);
    const given = { ...deps, standing };
    const model = await open(withChat(item("chat-handover"), { route: "conductor" }), rawMessagesOf(CHAT), given);
    expect(view(model).standing).toBeNull();
    f.on("POST", POST, refuses(503, "router_drift", reason, { path: "conductor" }));
    model.typed("Skip them and migrate.");
    await model.send(tap(model));
    await settled();
    // hera's line, once, in the standing reason's place; the words are John's still.
    expect([posts().length, view(model).standing, view(model).line, view(model).draft, view(model).bottom.type])
      .toEqual([1, reason, null, "Skip them and migrate.", "send"]);
    // Send takes nothing while it stands, and neither does a chip's word.
    await model.send(tap(model));
    await model.sendThenNext(tap(model));
    await model.sendQuickReply("Yes", tap(model));
    expect([posts().length, view(model).standing, view(model).draft]).toEqual([1, reason, "Skip them and migrate."]);
    // Another chat of the route, opened afterwards, says it before John types.
    const other = await open(withChat(item("prose-chat"), { route: "conductor" }), [], given);
    expect([view(other).standing, view(other).line, view(other).draft]).toEqual([reason, null, ""]);
    // A chat of another route is not held, hera having refused nothing by its path.
    const elsewhere = await open(withChat(item("prose-chat"), { route: "discussion" }), [], given);
    expect(view(elsewhere).standing).toBeNull();
    // And a chat that takes no text keeps its own reason alone.
    const pane = await open(withChat(item("prose-chat"), { route: "pane" }), [], given);
    expect([view(pane).standing, view(pane).bottom.type]).toEqual([null, "needsPane"]);
    // hera's word changed: John approved the copy. The next sync frees Send, and the message goes under the id it was kept with.
    health = HEALTH.router_copy === null ? null : { ...HEALTH, router_copy: { ...HEALTH.router_copy, commit: "f".repeat(40) } };
    model.heardHera();
    await settled();
    expect(view(model).standing).toBeNull();
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    await model.send(tap(model));
    expect([posts().length, sentBody(-1).message_id, sentBody(0).message_id]).toEqual([2, M, M]);
  });

  it("aSwitchReadFromTheHealthStandsBeforeAnySend", async () => {
    const killed: Health = { ...HEALTH, writes: { enabled: false, kill_switch: true, breaker: { tripped: false, since: null, cause: null }, paused: [] } };
    let health: Health | null = killed;
    const model = await open(item("chat-handover"), rawMessagesOf(CHAT), { ...deps, standing: new StandingRefusals(() => health) });
    expect([view(model).standing, view(model).line]).toEqual(["Answers paused on hera", null]);
    model.typed("Skip them and migrate.");
    await model.send(tap(model));
    expect([posts().length, view(model).draft, view(model).bottom.type]).toEqual([0, "Skip them and migrate.", "send"]);
    // Its coming and its going are moves of the bottom: what starts a write there waits.
    health = HEALTH;
    model.heardHera();
    expect([view(model).standing, view(model).waits]).toEqual([null, true]);
    // Hera's switch went by her own word: the rest time, and not the settle time (J139).
    expect(model.still.until).toBe(clock.now() + REST_MS);
    await settled();
    expect(view(model).waits).toBe(true);
    await clock.advance(REST_MS - SETTLE_MS);
    expect(view(model).waits).toBe(false);
  });

  it("aRefusalOfTheMessageOrTheMomentStandsOnlyAsTheLine", async () => {
    const model = await open(item("chat-handover"), rawMessagesOf(CHAT), { ...deps, standing: new StandingRefusals(() => HEALTH) });
    f.on("POST", POST, refuses(503, "host_unreachable", "hera unreachable: answer when it is back."));
    model.typed("Skip them and migrate.");
    await model.send(tap(model));
    expect([view(model).standing, view(model).line, view(model).draft]).toEqual([null, "hera unreachable: answer when it is back.", "Skip them and migrate."]);
    // The next send goes: nothing holds it.
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    await model.send(tap(model));
    expect(posts().length).toBe(2);
  });

  // CC-170: the mark of a chat whose session stands in a question comes and goes while the chat is open. A Send that reached hera before the
  // page had heard of the mark is refused by her, 422 `chat_under_question`, in the mark's own words with a period (566c8308; `needs_pane` and
  // `Answer at the terminal.` before it, and still for the terminal's mark on a chat with no text path): he reads the mark's words at the
  // instant of the refusal, his words stay in the composer, and once the chat's own mark has come the bottom says them and the refusal's
  // line is said no more, so that they stand once. When the mark is off again the composer has his words still, no line stands, and nothing
  // was sent meanwhile. The same for either code.
  for (const [code, reason] of [["chat_under_question", "A question is open in the session: answer it first."], ["needs_pane", "Answer at the terminal."]] as const)
    it("aSendRefusedForAChatJustMarkedGivesWayToTheMarksOwnLineAndKeepsHisWords (" + code + ")", async () => {
    const QUESTION = "A question is open in the session: answer it first", plain = item("chat-handover");
    const model = await open(plain, rawMessagesOf(CHAT));
    f.on("POST", POST, refuses(422, code, reason));
    model.typed("Skip them and migrate.");
    await model.send(tap(model));
    expect([view(model).bottom.type, view(model).line, view(model).draft]).toEqual(["send", reason, "Skip them and migrate."]);
    // The mark comes: the bottom is the mark's, and her refusal's line is gone; his words are kept.
    snapshots.set(CHAT, { ...withMarks(plain, { needs_pane: QUESTION }), rev: plain.rev + 1 });
    model.changed(NOTHING);
    expect([view(model).bottom, view(model).line, view(model).draft]).toEqual([{ type: "needsPane", reason: QUESTION }, null, "Skip them and migrate."]);
    // The mark goes: the composer again, with his words, and nothing sent but the one refused.
    snapshots.set(CHAT, { ...plain, rev: plain.rev + 2 });
    model.changed(NOTHING);
    expect([view(model).bottom.type, view(model).line, view(model).draft, posts().length]).toEqual(["send", null, "Skip them and migrate.", 1]);
    // A Send again that she refuses so is the same: her line until the mark comes, and no line from then on.
    f.on("POST", POST + "/" + JOHNS + "/resend", refuses(422, code, reason));
    await settled();
    await model.resend(JOHNS, tap(model));
    expect(view(model).line).toBe(reason);
    snapshots.set(CHAT, { ...withMarks(plain, { needs_pane: QUESTION }), rev: plain.rev + 3 });
    model.changed(NOTHING);
    expect([view(model).bottom, view(model).line]).toEqual([{ type: "needsPane", reason: QUESTION }, null]);
    snapshots.set(CHAT, { ...plain, rev: plain.rev + 4 });
    model.changed(NOTHING);
    expect([view(model).bottom.type, view(model).line]).toEqual(["send", null]);
    // A refusal of another kind is not taken from under a mark that comes.
    f.on("POST", POST, refuses(503, "host_unreachable", "hera unreachable: answer when it is back."));
    await settled();
    await model.send(tap(model));
    snapshots.set(CHAT, { ...withMarks(plain, { needs_pane: QUESTION }), rev: plain.rev + 5 });
    model.changed(NOTHING);
    expect([view(model).bottom.type, view(model).line]).toEqual(["needsPane", "hera unreachable: answer when it is back."]);
  });

  it("aChatNotListedTakesNoSend", async () => {
    f.on("GET", POST, { status: 503, json: refusal("host_unreachable", "hera unreachable: not sent.") });
    const model = await open(item("chat-handover"), null);
    expect(view(model)).toMatchObject({ listed: false, line: "hera unreachable: not sent." });
    const drawn = drawnOf(model);
    expect(drawn.takeAtTap()).toBeNull();
    model.typed("Append speed most.");
    await model.send(drawn.takeAtTap());
    expect([posts().length, await outbox.all(), view(model).draft, view(model).line]).toEqual([0, [], "Append speed most.", OPENS]);
    // The line speaks of the connection: hera heard again takes it, and the chat is read again.
    model.heardHera();
    expect(view(model).line).toBeNull();
    await settle();
    expect(view(model).line).toBe("hera unreachable: not sent.");
    // The same line, and no request, for a chip's word and for Send again.
    await settled();
    await model.sendQuickReply("Yes", null);
    expect([posts().length, view(model).line]).toEqual([0, OPENS]);
    model.heardHera();
    await settle();
    await model.resend(JOHNS, null);
    expect([posts().length, await outbox.all(), view(model).draft, view(model).line]).toEqual([0, [], "Append speed most.", OPENS]);
    // Offline changes nothing of it: a chat that is not listed keeps nothing for later.
    offline = true;
    await model.send(null);
    expect([posts().length, await outbox.all(), view(model).line]).toEqual([0, [], OPENS]);
    // The chat is asked about before the text is: an empty composer reads the same line.
    offline = false;
    model.heardHera();
    await settle();
    model.typed("");
    await model.send(null);
    expect(view(model).line).toBe(OPENS);
  });

  it("aControlAsksWithHerasEffect", async () => {
    const model = await open(item("chat-handover"), rawMessagesOf(CHAT));
    const effect = "pause ingest-steward: it stops nudging and offering";
    f.on("POST", POST, refuses(422, "confirm_control", "Confirm: pause ingest-steward: it stops nudging and offering.", { control: "pause", effect }));
    model.typed("pause");
    await model.send(tap(model));
    expect(view(model).prompt).toEqual({ type: "control", name: "pause", effect });
    expect(view(model)).toMatchObject({ draft: "pause", line: null });
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    await settled();
    await model.confirmPrompt();
    const [first, second] = [sentBody(-2), sentBody(-1)];
    expect([first.confirm, first.as_command]).toEqual([null, false]);
    expect([second.message_id, second.confirm, second.as_command, second.shown_message_id]).toEqual([first.message_id, "pause", false, "m-2004"]);
    expect(view(model)).toMatchObject({ prompt: null, draft: "", bottom: { type: "next" } });
    // Cancelled: the prompt goes, nothing more is sent, and the text is kept.
    f.on("POST", POST, refuses(422, "confirm_control", "Confirm: pause ingest-steward: it stops nudging and offering.", { control: "pause", effect }));
    model.typed("pause");
    await model.send(tap(model));
    expect(view(model).prompt).toEqual({ type: "control", name: "pause", effect });
    const sent = posts().length;
    model.cancelPrompt();
    expect(view(model)).toMatchObject({ prompt: null, draft: "pause" });
    await settled();
    await model.confirmPrompt();
    expect(posts().length).toBe(sent);
  });

  // The pre-flight's D4: a chip and Done for now take nothing while the bottom's controls wait; Send is not held.
  it("aChipAndALeaveInsideTheBottomsWaitDoNothing", async () => {
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    f.on("POST", "/v1/chats/" + CHAT + "/done", accepted(G, CHAT, { op: "done" }));
    const model = await open(item("chat-handover"), rawMessagesOf(CHAT));
    expect(view(model).waits).toBe(true);                             // the chat was listed this moment
    await model.sendQuickReply("Yes", tap(model));
    await model.leave();
    expect([posts().length, view(model).line, flow.strip.get()]).toEqual([0, null, null]);
    // Send is John's own text's: it goes inside the wait.
    model.typed("Skip them and migrate.");
    await model.send(tap(model));
    expect(posts().map((request) => request.path)).toEqual([POST]);
    // The send moved the bottom, Send giving way to Next: the wait began anew.
    expect(view(model)).toMatchObject({ bottom: { type: "next" }, waits: true });
    await model.sendQuickReply("Yes", tap(model));
    await model.leave();
    expect(posts().length).toBe(1);
    await settled();
    expect(view(model).waits).toBe(false);
    await model.leave();
    expect(posts().map((request) => request.path)).toEqual([POST, "/v1/chats/" + CHAT + "/done"]);
  });

  // The standing rule of stillness, for the one control that hera's answer
  // brings and no press of John's: the confirmation's Send takes nothing for
  // a settle time after hera asked, so that the second tap of a double tap
  // on Send confirms nothing he has not read.
  it("aConfirmationInsideTheWaitHerasQuestionBeginsSendsNothing", async () => {
    const model = await open(item("chat-handover"), rawMessagesOf(CHAT));
    await settled();                                                  // the first listing has had its time
    model.typed("/compact");
    expect(view(model)).toMatchObject({ bottom: { type: "send" }, waits: false });
    f.on("POST", POST, refuses(422, "confirm_command", "Send as a command?"));
    await model.send(tap(model));
    // hera asks: the question stands, and the bottom's controls wait from this moment.
    expect(view(model)).toMatchObject({ prompt: { type: "command" }, draft: "/compact", waits: true });
    expect(model.still.until).toBe(T0 + 2 * SETTLE_MS);
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    await model.confirmPrompt();
    expect([posts().length, view(model).prompt, view(model).draft]).toEqual([1, { type: "command" }, "/compact"]);
    await clock.advance(SETTLE_MS - 1);
    await model.confirmPrompt();
    expect([posts().length, view(model).prompt, view(model).waits]).toEqual([1, { type: "command" }, true]);
    // Cancel starts no write and is not held: the question goes, and the text stays.
    model.cancelPrompt();
    expect(view(model)).toMatchObject({ prompt: null, draft: "/compact" });
    expect(posts()).toHaveLength(1);
  });

  it("aConfirmationAfterItsWaitSends", async () => {
    const effect = "pause ingest-steward: it stops nudging and offering";
    const model = await open(item("chat-handover"), rawMessagesOf(CHAT));
    await settled();
    model.typed("/pause");
    f.on("POST", POST, inTurn(
      refuses(422, "confirm_control", "Confirm: pause ingest-steward: it stops nudging and offering.", { control: "pause", effect }),
      refuses(422, "confirm_command", "Send as a command?"), { status: 202, json: ACCEPTED }));
    await model.send(tap(model));
    expect(view(model)).toMatchObject({ prompt: { type: "control", name: "pause", effect }, waits: true });
    // The wait has had its time: the view says so by itself, and the confirmation sends.
    await settled();
    expect(view(model)).toMatchObject({ prompt: { type: "control", name: "pause", effect }, waits: false });
    await model.confirmPrompt();
    expect([posts().length, sentBody(-1).confirm, sentBody(-1).message_id]).toEqual([2, "pause", sentBody(0).message_id]);
    // hera asks again, another question in the first one's place: the wait begins anew.
    expect(view(model)).toMatchObject({ prompt: { type: "command" }, waits: true });
    await model.confirmPrompt();
    expect(posts()).toHaveLength(2);
    await settled();
    expect(view(model).waits).toBe(false);
    await model.confirmPrompt();
    expect([posts().length, sentBody(-1).confirm, sentBody(-1).as_command, sentBody(-1).shown_message_id]).toEqual([3, "pause", true, "m-2004"]);
    expect(view(model)).toMatchObject({ prompt: null, draft: "", bottom: { type: "next" } });
  });

  // The pre-flight's D11: what a send came to is read by the flow's one rule.
  it("whatASendCameToIsReadByTheFlowsRule", async () => {
    const model = await open(item("chat-handover"), rawMessagesOf(CHAT));
    // A proxy's page of 500 or more is no answer of hera's: the message may have gone, and waits in the outbox under its id.
    f.on("POST", POST, { status: 502, text: PROXYS_PAGE });
    model.typed("Skip them and migrate.");
    await model.send(tap(model));
    expect(view(model)).toMatchObject({ draft: "", line: QUEUED, bottom: { type: "next" } });
    expect((await outbox.all()).map((entry) => [entry.id, entry.shown_message_id])).toEqual([[M, "m-2004"]]);
    // It leaves the outbox as another window's flush sends it: the line goes at this window's next reading, and hera's page, which
    // the model then asks, lists the message, so nothing comes back to the composer (the fix wave's W4).
    f.on("GET", POST, page([...rawMessagesOf(CHAT), { ...handover[2]!, message_id: M, seq: 2005, text: "Skip them and migrate.", delivery: delivery("saved", "Saved") }]));
    await outbox.remove(M);
    await flow.refreshQueued();
    expect(view(model).line).toBeNull();
    await settle();
    expect([view(model).draft, view(model).line, ids(model).includes(M)]).toEqual(["", null, true]);
    // A proxy's answer under 500 is no word of hera's: its line shows, nothing is queued, nothing is asked, and nothing is concluded,
    // so the same text goes again under the same id.
    f.on("POST", POST, { status: 404, text: "<html><body>Not Found</body></html>" });
    model.typed("And the cache size?");
    await model.send(tap(model));
    const first = sentBody(-1).message_id;
    expect([view(model).draft, view(model).prompt, await outbox.all()]).toEqual(["And the cache size?", null, []]);
    expect(view(model).line).not.toBeNull();
    expect([view(model).line === QUEUED, view(model).line === NOT_SENT]).toEqual([false, false]);
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    await model.send(tap(model));
    expect([sentBody(-1).message_id, view(model).draft, view(model).line]).toEqual([first, "", null]);
    // A 2xx that cannot be read: hera took the message, under a hold the device does not know. The text leaves the composer once,
    // nothing waits in the outbox, and the line says that the device cannot tell.
    f.on("POST", POST, { status: 202, text: "{" });
    model.typed("One more.\nAnd this.");
    await model.send(tap(model));
    expect([view(model).draft, view(model).line, await outbox.all(), view(model).bottom]).toEqual(["", UNCERTAIN, [], { type: "next" }]);
    // The same words typed anew are a new message.
    f.on("POST", POST, accepted(G, CHAT));
    model.typed("One more.\nAnd this.");
    await model.send(tap(model));
    expect(sentBody(-1).message_id).not.toBe(sentBody(-2).message_id);
    // A Send again hera took by a 2xx that cannot be read says the same; one that could not be built, an agent's message
    // being none of John's to send again, was never sent.
    f.on("POST", POST + "/" + JOHNS + "/resend", { status: 202, text: "{" });
    await model.resend(JOHNS, tap(model));
    expect(view(model).line).toBe(UNCERTAIN);
    const sent = posts().length;
    await model.resend("m-2004", tap(model));
    expect([view(model).line, posts().length]).toEqual([IN_THE_PANE, sent]);
    model.close();

    // A message whose request could not be signed was never sent: nothing is queued, and the text stays, kept with its id.
    let broken = true;
    const unsigned = await flowOver({ client: (inner) => ({ call: (endpoint) =>
      (broken && endpoint.method === "POST" ? Promise.reject(new Error("the key could not sign")) : inner.call(endpoint)) }) });
    nextIds = [A];
    const other = await open(item("chat-discussion"), [], depsOver(unsigned, outbox));
    other.typed("Keep it greppable.");
    await other.send(tap(other));
    expect([view(other).line, view(other).draft, posts().length, (await outbox.all()).length]).toEqual([IN_THE_PANE, "Keep it greppable.", sent, 0]);
    broken = false;
    f.on("POST", TALK_POST, accepted(H, TALK));
    await other.send(tap(other));
    expect([sentBody(-1).message_id, view(other).line, view(other).draft]).toEqual([A, null, ""]);
  });

  // The pre-flight's D3 (1): a text that came back out of the outbox goes again under its id, with the new tap's value; an edited one under a new id.
  it("aTextThatCameBackUnderItsIdGoesAgainUnderItWithTheNewTapsValue", async () => {
    const model = await open(item("chat-handover"), rawMessagesOf(CHAT).slice(0, 2));
    await settled();                                                  // the first drawing has had its time (W7's Task 22)
    model.takeBack("Migrate tonight.", NOT_SENT, A);
    incoming(model, handover[3]!);
    f.on("POST", POST, refuses(422, "use_answer_bar", "Use the answer bar."));
    await model.send(tap(model));
    expect([sentBody(-1).message_id, sentBody(-1).shown_message_id, view(model).line]).toEqual([A, "m-2004", "Use the answer bar."]);
    // hera refused it, which binds nothing: the pair went with the send, and the next send of the text takes a new id.
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    await model.send(tap(model));
    expect(sentBody(-1).message_id).toBe(M);
    // A text that came back and was edited is another message.
    model.takeBack("And the cache size?", NOT_SENT, B);
    model.typed("And the cache size, please?");
    f.on("POST", POST, accepted(G, CHAT));
    await model.send(tap(model));
    expect([sentBody(-1).message_id === B, isUuid(String(sentBody(-1).message_id))]).toEqual([false, true]);
  });

  // The pre-flight's D20 and D3 (5): a chat the session holds as Positron queues nothing; and a chat that turns Positron takes
  // the messages it queued back into its composer, in memory, each with its id, and takes none of them twice.
  it("aChatThatIsOrTurnsPositronKeepsItsMessagesInItsComposer", async () => {
    offline = true;
    const model = await open(item("chat-handover"), rawMessagesOf(CHAT));
    model.typed("first");
    await model.send(tap(model));
    model.typed("second");
    await model.send(tap(model));
    const queued = await outbox.all();
    expect([queued.map((entry) => entry.text).sort(), view(model).line, view(model).draft]).toEqual([["first", "second"], QUEUED, ""]);
    model.typed("typed since");
    // The chat turns Positron: another window's write took the messages out of the outbox, and this one is told of the snapshot alone.
    for (const entry of queued) await outbox.remove(entry.id);
    await flow.refreshQueued();
    mayShow = false;
    snapshots.set(CHAT, withheldForm(item("chat-handover", { positron: true, rev: 2 })));
    await drafts.set(CHAT, null, { positron: false });                                        // the cache's own write took the draft
    model.changed(NOTHING);
    expect(view(model)).toMatchObject({ positron: true, listed: false, draft: "first\nsecond\ntyped since", line: NOT_SENT });
    // What the flow hands the composer of the same messages is not taken again.
    for (const entry of queued) model.takeBack(entry.text!, NOT_SENT, entry.id);
    expect(view(model).draft).toBe("first\nsecond\ntyped since");
    await settle();
    expect(JSON.stringify([await recordsOf("drafts"), await recordsOf("outbox")])).not.toMatch(/first|second|typed since/);
    // A chat that turned Positron before the model was told keeps a chip's word in the composer, in memory alone.
    f.on("GET", PROSE_POST, page([]));
    const unseen = new ChatModel(withChat(item("prose-chat"), { quick_replies: ["Yes", "No"] }), deps);
    await unseen.load();
    await settled();
    const at = tap(unseen);
    snapshots.set(PROSE, withheldForm(item("prose-chat", { positron: true, rev: 2 })));
    await unseen.sendQuickReply("Yes", at);
    await settle();
    expect(view(unseen)).toMatchObject({ positron: true, draft: "Yes", line: NOT_SENT });
    expect([await drafts.get(PROSE), (await outbox.all()).length]).toEqual([null, 0]);
    // A chat the session holds as Positron keeps its message in the composer, whatever the model was made with.
    const stale = new ChatModel(item("chat-discussion"), deps);
    f.on("GET", TALK_POST, page([]));
    await stale.load();
    snapshots.set(TALK, item("chat-discussion", { positron: true, rev: 0 }));     // not newer than the copy held, so the model does not take it
    stale.typed("Retry the shard on gpu-7.");
    await stale.send(tap(stale));
    expect([view(stale).draft, view(stale).line, await outbox.all()]).toEqual(["Retry the shard on gpu-7.", NOT_SENT, []]);
  });

  // A message that stays with John after its call got no answer leaves the composer as it stands: what he typed while the
  // message was on its way is kept, and a chip's word is put before it, on a line of its own (the fix wave's m17).
  it("whatWasTypedWhileAMessageThatStaysWithJohnWasOnItsWayIsKept", async () => {
    const model = await open(item("chat-handover", { positron: true }), rawMessagesOf(CHAT));
    await settled();
    const first = gate("POST", POST, { fail: true });
    model.typed("Retry the shard.");
    const sending = model.send(tap(model));
    await posted(1);
    model.typed("Retry the shard. On gpu-7.");
    first.open();
    await sending;
    expect(view(model)).toMatchObject({ draft: "Retry the shard. On gpu-7.", line: NOT_SENT });
    // A chip's word whose call got no answer, the composer holding text by then: the word stands before what the composer holds,
    // under the line that speaks of it.
    model.typed("");
    const second = gate("POST", POST, { fail: true });
    const chip = model.sendQuickReply("Yes", tap(model));
    await posted(2);
    model.typed("typed since");
    second.open();
    await chip;
    expect(view(model)).toMatchObject({ draft: "Yes\ntyped since", line: NOT_SENT });
    // Into an empty composer the word is put, to be sent by hand under the id it kept.
    model.typed("");
    await settled();
    f.on("POST", POST, { fail: true });
    await model.sendQuickReply("No", tap(model));
    expect(view(model)).toMatchObject({ draft: "No", line: NOT_SENT, bottom: { type: "send" } });
    f.on("POST", POST, accepted(H, CHAT));
    await model.send(tap(model));
    expect([sentBody(-1).message_id, view(model).draft]).toEqual([sentBody(-2).message_id, ""]);
  });

  // The pre-flight's D7: a page that is a chat by its kind is left by Mark read, and is marked as no question; a chat is neither.
  it("aPageIsMarkedNotAQuestionAndAChatIsNot", async () => {
    f.on("POST", "/v1/items/" + PAGE + "/read", accepted(H, PAGE, { op: "read" }));
    const pageModel = await open(item("prose-page"));
    await pageModel.notAQuestion();
    expect(posts()).toHaveLength(0);                                  // inside the wait
    await settled();
    await pageModel.notAQuestion();
    expect([posts().at(-1)!.path, sentBody(-1).reason, flow.strip.get()?.text]).toEqual(["/v1/items/" + PAGE + "/read", "noise",
      "Noise \u00B7 mail-dev \u00B7 Undo"]);
    const chat = await open(item("chat-handover"), rawMessagesOf(CHAT));
    await settled();
    await chat.notAQuestion();
    expect(posts()).toHaveLength(1);
  });

  // Flag on a chat (John's J272), for its session: held as Done for now is, and like it nothing while the bottom's controls wait.
  it("flagIsAHeldWriteOnTheChatAndNothingInsideTheWait", async () => {
    f.on("POST", "/v1/items/" + CHAT + "/flag", accepted(H, CHAT, { op: "flag" }));
    const chat = await open(item("chat-handover"), rawMessagesOf(CHAT));
    await chat.flag();
    expect(posts()).toHaveLength(0);
    await settled();
    await chat.flag();
    expect([posts().map((post) => post.path), flow.strip.get()?.text]).toEqual([["/v1/items/" + CHAT + "/flag"], "Flagged \u00B7 " + item("chat-handover").asker.title + " \u00B7 Undo"]);
  });

  // The pre-flight's D31 (g): John's message in its hold is a whole message, placed last, which hera's copy replaces. (That the seen mark
  // ignored it went with the mark, J226.)
  it("johnsMessageInItsHoldIsAWholeMessagePlacedLast", async () => {
    const model = await open(item("chat-handover"), rawMessagesOf(CHAT));
    model.typed("Skip them and migrate.");
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    await model.send(tap(model));
    const echo = listedMessage(model, M)!;
    expect(echo).toEqual({ chat_id: CHAT, message_id: M, seq: 2005, rev: 0, from: "john", via: "app", device_id: null, at: "2026-11-07T22:20:05.000Z",
      text: "Skip them and migrate.", format: "plain", ask: null, binding: "1f2e3d4c5b6a79880a1b2c3d", divider: null, after_other_input: false,
      delivery: { state: "in_hold", wait: null, line: null, hold_id: H, due_at: "2026-11-07T22:24:08.000Z", saved_at: null, sent_at: null,
        replied_at: null, resend: false }, withheld: false });
    expect(Object.keys(echo).sort()).toEqual(Object.keys(handover[2]!).sort());
    expect(ids(model).at(-1)).toBe(M);
    // A second message in its hold comes after the first.
    model.typed("And the cache size?");
    f.on("POST", POST, accepted(G, CHAT));
    await model.send(tap(model));
    expect([ids(model).slice(-2).at(0), listedMessage(model, ids(model).at(-1)!)!.seq]).toEqual([M, 2006]);
    // hera's copy replaces John's own, whatever its `rev`.
    const copy: ChatMessage = { ...echo, seq: 2010, rev: 1, device_id: DEVICE, delivery: delivery("saved", "Saved") };
    incoming(model, copy);
    expect(listedMessage(model, M)).toEqual(copy);
    expect(ids(model).filter((id) => id === M)).toHaveLength(1);
    // And a copy the stream brought before hera's 202 came back stands: the message is listed once, as hera's.
    nextIds = [A];
    const posting = gate("POST", POST, accepted(H, CHAT));
    model.typed("Once more.");
    const sending = model.send(tap(model));
    await posted(3);
    const early: ChatMessage = { ...copy, message_id: A, seq: 2011, text: "Once more." };
    incoming(model, early);
    posting.open();
    await sending;
    expect([listedMessage(model, A), ids(model).filter((id) => id === A).length, view(model).draft]).toEqual([early, 1, ""]);
  });

  // A message that left the outbox for somewhere John sees it, his composer or hera's list, is queued no longer: a chat that
  // turns Positron takes back only what it still has waiting.
  it("aChatThatTurnsPositronTakesBackNoMessageThatHadLeftTheOutbox", async () => {
    offline = true;
    const model = await open(item("chat-handover"), rawMessagesOf(CHAT));
    await settled();                                                  // the first drawing has had its time (W7's Task 22)
    model.typed("came back");
    await model.send(tap(model));
    expect((await outbox.all()).map((entry) => entry.id)).toEqual([M]);
    // Its 600 s are over, and the flow hands it back to the open composer under its id; sent again, hera refuses it.
    await outbox.remove(M);
    model.takeBack("came back", NOT_SENT, M);
    offline = false;
    f.on("POST", POST, refuses(422, "use_answer_bar", "Use the answer bar."));
    await model.send(tap(model));
    expect([sentBody(-1).message_id, view(model).draft, view(model).line]).toEqual([M, "came back", "Use the answer bar."]);
    // Another waits, is sent by the outbox's flush, and hera lists it.
    offline = true;
    nextIds = [A];
    model.typed("");
    model.typed("went");
    await model.send(tap(model));
    model.typed("came back");
    await outbox.remove(A);
    incoming(model, message(A, 2010, { chat: CHAT, at: "2026-11-07T22:20:05.000Z", from: "john", via: "app", text: "went", delivery: delivery("saved", "Saved") }));
    // The chat turns Positron: neither is taken back.
    mayShow = false;
    snapshots.set(CHAT, withheldForm(item("chat-handover", { positron: true, rev: 2 })));
    model.changed(NOTHING);
    expect(view(model)).toMatchObject({ positron: true, listed: false, draft: "came back", line: null });
  });

  // A reading of the outbox made before a message was put there says nothing of it: the line that says it waits stands until a
  // reading that had shown it there shows it no longer.
  it("aReadingOfTheOutboxFromBeforeAMessageWasPutThereLeavesItsLine", async () => {
    const slow = new Slow(db, DEVICE), slowFlow = await flowOver({ outbox: slow });
    // Another chat's message waits, and the flow has read it.
    await slow.enqueueMessage(item("chat-discussion"), { messageId: A, text: "Keep it greppable.", givenAt: "2026-11-07T22:20:05.000Z", holdMs: 3000,
      tap: tap(await open(item("chat-discussion")))!, tried: false });
    await slowFlow.refreshQueued();
    expect([...slowFlow.waitingMessages.get()]).toEqual([A]);
    offline = true;
    const model = await open(item("chat-handover"), rawMessagesOf(CHAT), depsOver(slowFlow, slow));
    // That message leaves the outbox, and a reading that has read so much is held back.
    await slow.remove(A);
    let release: () => void = () => {};
    slow.held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const reading = slowFlow.refreshQueued();
    await settle();
    slow.held = null;
    model.typed("And the cache size?");
    const sending = model.send(tap(model));
    await settle();
    expect(view(model).line).toBe(QUEUED);
    release();
    await reading;
    expect(view(model).line).toBe(QUEUED);                             // that reading shows neither message
    await sending;
    expect([view(model).line, [...slowFlow.waitingMessages.get()]]).toEqual([QUEUED, [M]]);
    await slow.remove(M);
    await slowFlow.refreshQueued();
    expect(view(model).line).toBeNull();
  });

  // A hold is pending from the tap that sends until its Undo ran, hera's list shows the message out of its hold, or its time is over.
  it("aMessageIsPendingFromItsTapUntilItsHoldIsOver", async () => {
    const model = await open(item("chat-handover"), rawMessagesOf(CHAT));
    expect(model.pendingHolds).toBe(0);
    const posting = gate("POST", POST, accepted(H, CHAT, { message_id: M }));
    model.typed("first");
    const sending = model.send(tap(model));
    await posted(1);
    expect(model.pendingHolds).toBe(1);                               // on its way
    posting.open();
    await sending;
    expect(model.pendingHolds).toBe(1);                               // in its hold
    // hera's copy, still in its hold, leaves it pending; out of its hold, it is over.
    const copy: ChatMessage = { ...listedMessage(model, M)!, seq: 2010, rev: 1 };
    incoming(model, copy);
    expect(model.pendingHolds).toBe(1);
    incoming(model, { ...copy, rev: 2, delivery: delivery("sent", "Sent 22:20:09") });
    expect(model.pendingHolds).toBe(0);
    // An Undo ends it, once its cancel has run and put the text back: hera's list showing the message undone does not.
    nextIds = [A];
    f.on("POST", POST, accepted(G, CHAT));
    f.on("DELETE", holdOf(G), cancelled(G, CHAT));
    model.typed("second");
    await model.send(tap(model));
    expect(model.pendingHolds).toBe(1);
    incoming(model, { ...listedMessage(model, A)!, seq: 2011, rev: 1, delivery: delivery("cancelled") });
    expect([model.pendingHolds, listedMessage(model, A), view(model).draft]).toEqual([1, null, ""]);
    await flow.undo();
    await settle();
    expect([model.pendingHolds, view(model).draft]).toEqual([0, "second"]);
    // And so does its time: a hold whose `due_at` has passed by the page's clock is over.
    f.on("POST", POST, accepted(H, CHAT, { due_at: "2026-11-07T22:20:09.000Z" }));
    await model.send(tap(model));
    expect(model.pendingHolds).toBe(1);
    await clock.advance(4000);
    expect(model.pendingHolds).toBe(0);
    // A replay whose hold hera keeps no longer was never pending.
    f.on("POST", POST, accepted(H, CHAT, { due_at: null, replayed: true }));
    model.typed("third");
    await model.send(tap(model));
    expect(model.pendingHolds).toBe(0);
  });

  // On a device whose clock is off hera's (the lead's word of 2026-12-04; src/core/net/herasClock.ts) the hold's end is hera's `due_at` as the
  // device's clock will read it (ChatDeps' `onDevice`): the message is pending for the hold's 3 s, whatever the device's clock says of the day.
  // The device's clock reads T0 here, and hera's reads `aheadMs` less, as one sync page measured.
  for (const aheadMs of [8_000, 20_000, -8_000]) {
    it("aMessagesHoldIsOverByHerasClockOnADeviceWhoseClockIsOff: " + aheadMs + " ms ahead", async () => {
      const heras = new HerasClock();
      heras.measured(T0, T0, T0 - aheadMs);
      const model = await open(item("chat-handover"), rawMessagesOf(CHAT), { ...deps, onDevice: (herasMs) => heras.onDevice(herasMs) });
      // hera took it at her T0 - aheadMs, under a hold of 3 s.
      f.on("POST", POST, accepted(H, CHAT, { message_id: M, due_at: formatWireTime(T0 - aheadMs + 3000) }));
      model.typed("first");
      await model.send(tap(model));
      expect(model.pendingHolds, "in its hold").toBe(1);
      await clock.advance(2999);
      expect(model.pendingHolds, "a millisecond before its end").toBe(1);
      await clock.advance(1);
      expect(model.pendingHolds, "at its end").toBe(0);
    });
  }

  // As it was, by a model given no measure: on a device 8 s ahead the hold is over as it is taken, and on one 8 s behind it is pending for 11 s.
  it("aModelGivenNoMeasureTimesTheHoldByTheDevicesClockAsBefore", async () => {
    const ahead = await open(item("chat-handover"), rawMessagesOf(CHAT));
    f.on("POST", POST, accepted(H, CHAT, { message_id: M, due_at: formatWireTime(T0 - 8_000 + 3000) }));
    ahead.typed("first");
    await ahead.send(tap(ahead));
    expect(ahead.pendingHolds).toBe(0);
    nextIds = [A];
    f.on("POST", POST, accepted(G, CHAT, { message_id: A, due_at: formatWireTime(clock.now() + 8_000 + 3000) }));
    ahead.typed("second");
    await ahead.send(tap(ahead));
    await clock.advance(10_999);
    expect(ahead.pendingHolds).toBe(1);
    await clock.advance(1);
    expect(ahead.pendingHolds).toBe(0);
  });

  // A model whose screen closed sends nothing; and hera's 202 for a message that was on its way then is still the flow's hold,
  // whose Undo puts the text back where the flow can. Whoever keeps a model keeps it while a message of its is on its way
  // (`pendingHolds`), so this is a model closed all the same: it writes nothing, and the draft it left is as it stood.
  it("aClosedModelSendsNothingAndItsLateHoldIsStillTheFlows", async () => {
    const model = await open(item("chat-handover"), rawMessagesOf(CHAT));
    const posting = gate("POST", POST, accepted(H, CHAT));
    model.typed("Skip them and migrate.");
    const at = tap(model);
    const sending = model.send(at);
    await posted(1);
    const before = view(model);
    model.close();
    posting.open();
    await sending;
    expect(view(model)).toBe(before);
    expect(flow.strip.get()).toMatchObject({ text: TO_ARCHIVE, undoable: true, holdId: H });
    f.on("DELETE", holdOf(H), cancelled(H, CHAT));
    await flow.undo();
    await settle();
    expect(await drafts.get(CHAT)).toContain("Skip them and migrate.");
    await model.send(at);
    await model.sendQuickReply("Yes", at);
    await model.resend(JOHNS, at);
    await model.confirmPrompt();
    await model.leave();
    await model.notAQuestion();
    expect(posts()).toHaveLength(1);
  });

  // John's decision on a Positron chat's text across a hide (D2): a purge takes what hera served and leaves John's own words,
  // so the Undo of a message in its hold puts its text back after a purge as before one, and nothing of it reaches a store.
  it("aPositronChatsUndoAfterAPurgePutsItsTextBack", async () => {
    const model = await open(item("chat-handover", { positron: true }), rawMessagesOf(CHAT));
    f.on("POST", POST, accepted(H, CHAT));
    f.on("DELETE", holdOf(H), cancelled(H, CHAT));
    model.typed("Retry the shard on gpu-7.");
    await model.send(tap(model));
    expect([ids(model).at(-1), model.pendingHolds]).toEqual([M, 1]);
    model.typed("typed since");
    // The purge, as the session makes it.
    mayShow = false;
    model.forgetPositronText();
    flow.forgetPositronDrafts();
    flow.withholdPositronTitles();
    expect(view(model)).toMatchObject({ listed: false, entries: [], draft: "typed since" });
    expect([model.pendingHolds, flow.strip.get()?.text]).toEqual([1, "Message to Positron item \u00B7 Undo"]);
    await flow.undo();
    await settle();
    expect([view(model).draft, model.pendingHolds]).toEqual(["Retry the shard on gpu-7.\ntyped since", 0]);
    expect(JSON.stringify([await recordsOf("drafts"), await recordsOf("outbox")])).not.toMatch(/Retry the shard|typed since/);
  });

  // Send and next (section 8's Chat row; the pre-flight's ruling on Task 15):
  // the chord sends as Send does, with its tap's value, and the screen goes
  // on only where this says so: hera took that very send, by its 202, or the
  // outbox took it, and the bottom then offers Next. Everything else leaves
  // John in the chat, with what the send came to on its screen.
  it("sendThenNextSaysToGoOnOnlyOnceThatSendWasTakenAndTheBottomOffersNext", async () => {
    const model = await open(item("chat-handover"), rawMessagesOf(CHAT));
    const drawn = drawnOf(model);
    // hera's 202: the message carries what the list drew at the tap, and the bottom offers Next.
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    model.typed("Skip them and migrate.");
    expect(await model.sendThenNext(drawn.takeAtTap())).toBe(true);
    expect([sentBody(-1).message_id, sentBody(-1).shown_message_id, view(model).bottom]).toEqual([M, "m-2004", { type: "next" }]);
    // The outbox took it, hera not being reached.
    offline = true;
    model.typed("And the cache size?");
    expect(await model.sendThenNext(tap(model))).toBe(true);
    expect([(await outbox.all()).map((entry) => entry.text), view(model).line, view(model).bottom]).toEqual([["And the cache size?"], QUEUED, { type: "next" }]);
    offline = false;
    expect(posts()).toHaveLength(1);

    // What sends nothing goes nowhere: no text, no tap, and a chat that takes no text.
    expect([await model.sendThenNext(tap(model)), view(model).line]).toEqual([false, NOTHING_TO_SEND]);
    model.typed("Not listed.");
    expect([await model.sendThenNext(null), view(model).line]).toEqual([false, OPENS]);
    expect(posts()).toHaveLength(1);

    // What hera did not take goes nowhere: its question, its refusal, and a 2xx the device cannot read, which hera took unseen.
    f.on("POST", POST, refuses(422, "confirm_command", "Send as a command?"));
    expect([await model.sendThenNext(tap(model)), view(model).prompt]).toEqual([false, { type: "command" }]);
    model.cancelPrompt();
    f.on("POST", POST, refuses(409, "session_busy", "Not sent: a menu or a draft is open in the session"));
    expect([await model.sendThenNext(tap(model)), view(model).line, view(model).bottom]).toEqual([
      false, "Not sent: a menu or a draft is open in the session", { type: "send" }]);
    f.on("POST", POST, { status: 202, text: "not json" });
    expect([await model.sendThenNext(tap(model)), view(model).line]).toEqual([false, UNCERTAIN]);

    // A send hera took while more text was typed leaves a composer that holds text: the bottom offers Send, not Next, and John stays.
    nextIds = [A];
    const answer = gate("POST", POST, accepted(G, CHAT));
    model.typed("One more.");
    const sending = model.sendThenNext(tap(model));
    await posted(posts().length + 1);
    model.typed("One more.\nand a second line");
    answer.open();
    expect([await sending, view(model).draft, view(model).bottom]).toEqual([false, "and a second line", { type: "send" }]);

    // A model whose screen has gone says nothing goes on.
    f.on("POST", POST, accepted(H, CHAT));
    const late = model.sendThenNext(tap(model));
    model.close();
    expect(await late).toBe(false);
    await settle();
  });

  // J210 (John's choice of 2026-12-09, "Everything moves on, Send too"): a
  // reply in a chat that stands in the pass parks it. The model's part is the
  // body's `park`, as the screen says it at the tap, and no send says it by
  // itself: Send, and Send and next with nothing said, say false.
  it("aSendSaysParkToHeraOnlyWhereItsTapSaidSo", async () => {
    const model = await open(item("chat-handover"), rawMessagesOf(CHAT));
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    model.typed("Skip them and migrate.");
    expect([await model.sendThenNext(tap(model), true), sentBody(-1).park, view(model).bottom]).toEqual([true, true, { type: "next" }]);
    model.typed("And the cache size?");
    expect([await model.sendThenNext(tap(model), false), sentBody(-1).park]).toEqual([true, false]);
    model.typed("One more.");
    expect([await model.sendThenNext(tap(model)), sentBody(-1).park]).toEqual([true, false]);
    model.typed("The last.");
    await model.send(tap(model));
    expect([posts().length, sentBody(-1).park, sentBody(-1).text]).toEqual([4, false, "The last."]);
  });

  // What hera did not take leaves him in the chat with its line, parked or
  // not: her refusal parks nothing (C3.4), and the screen is told to stay.
  // The outbox's keeping is a taking: the screen goes on, and the entry
  // holds no `park`, so the flush sends the message as any other.
  it("aParkingSendThatHeraRefusesStaysAndOneTheOutboxKeepsGoesOn", async () => {
    const model = await open(item("chat-handover"), rawMessagesOf(CHAT));
    f.on("POST", POST, refuses(409, "session_busy", "Not sent: a menu or a draft is open in the session"));
    model.typed("Skip them and migrate.");
    expect([await model.sendThenNext(tap(model), true), sentBody(-1).park, view(model).line, view(model).draft, view(model).bottom]).toEqual([
      false, true, "Not sent: a menu or a draft is open in the session", "Skip them and migrate.", { type: "send" }]);
    offline = true;
    expect(await model.sendThenNext(tap(model), true)).toBe(true);
    expect([(await outbox.all()).map((entry) => [entry.text, Object.keys(entry).includes("park")]), view(model).line, view(model).bottom]).toEqual([
      [["Skip them and migrate.", false]], QUEUED, { type: "next" }]);
    offline = false;
    expect(posts()).toHaveLength(1);
  });

  // A message hera asks about keeps the park its first send had: the
  // confirmation sends the same message again, under its id, and then says
  // to go on as that send would have. One that parked nothing never says so.
  it("aConfirmationKeepsTheParkOfItsFirstSendAndThenSaysToGoOn", async () => {
    const model = await open(item("chat-handover"), rawMessagesOf(CHAT));
    f.on("POST", POST, refuses(422, "confirm_command", "Send as a command?"));
    model.typed("/compact");
    expect([await model.sendThenNext(tap(model), true), view(model).prompt]).toEqual([false, { type: "command" }]);
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    await settled();
    expect(await model.confirmPrompt()).toBe(true);
    const [first, second] = [sentBody(-2), sentBody(-1)];
    expect([first.park, first.as_command, second.park, second.as_command, second.message_id === first.message_id]).toEqual([true, false, true, true, true]);
    expect(view(model)).toMatchObject({ prompt: null, draft: "", bottom: { type: "next" } });

    // The same message with no park: confirmed, it is taken, and nothing says to go on.
    const other = await open(item("chat-handover"), rawMessagesOf(CHAT));
    f.on("POST", POST, refuses(422, "confirm_command", "Send as a command?"));
    other.typed("/compact");
    expect([await other.sendThenNext(tap(other)), view(other).prompt]).toEqual([false, { type: "command" }]);
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    await settled();
    expect([await other.confirmPrompt(), sentBody(-1).park, sentBody(-1).as_command, view(other).bottom]).toEqual([false, false, true, { type: "next" }]);
    // A confirmation that is not open says nothing goes on.
    await settled();
    expect(await other.confirmPrompt()).toBe(false);
  });

  // A chip's word and a quick reply of his: with `park` the word parks the
  // chat and says to go on once it was taken; without it the word is sent
  // as ever and the screen is never told to go on.
  it("aQuickReplyThatParksSaysToGoOnOnceTakenAndOneThatDoesNotNeverDoes", async () => {
    const model = await open(item("chat-handover"), rawMessagesOf(CHAT));
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    await settled();                                                  // the first drawing has had its time (W7's Task 22)
    expect([await model.sendQuickReply("Yes", tap(model), true), sentBody(-1).text, sentBody(-1).park, view(model).bottom]).toEqual([
      true, "Yes", true, { type: "next" }]);
    // Inside the bottom's wait a second word sends nothing and goes nowhere.
    expect([await model.sendQuickReply("No", tap(model), true), posts().length]).toEqual([false, 1]);

    const plain = await open(item("chat-handover"), rawMessagesOf(CHAT));
    await settled();
    expect([await plain.sendQuickReply("Yes", tap(plain)), sentBody(-1).park, view(plain).bottom]).toEqual([false, false, { type: "next" }]);
    expect(posts()).toHaveLength(2);

    // hera's refusal of a parking word leaves him in the chat.
    const refusedOne = await open(item("chat-handover"), rawMessagesOf(CHAT));
    f.on("POST", POST, refuses(409, "session_busy", "Not sent: a menu or a draft is open in the session"));
    await settled();
    expect([await refusedOne.sendQuickReply("Yes", tap(refusedOne), true), view(refusedOne).line]).toEqual([
      false, "Not sent: a menu or a draft is open in the session"]);

    // Over a composer that holds text the word goes, parking, and he stays with what he was writing: the bottom offers Send, not Next.
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    const writing = await open(item("chat-handover"), rawMessagesOf(CHAT));
    writing.typed("Half a thought");
    await settled();
    expect([await writing.sendQuickReply("Yes", tap(writing), true), sentBody(-1).park, view(writing).draft, view(writing).bottom]).toEqual([
      false, true, "Half a thought", { type: "send" }]);
  });
});

// The cases of the fix wave that followed the whole-branch review of W3
// (rulings W1 to W5 of that wave, and its minors m15 and m17): what reaches a
// session reaches it once, and none of John's words is lost on the way back.
describe("the fix wave's cases: once only, and nothing lost", () => {
  // The outbox's record of the message `id`, as IndexedDB holds it; undefined for none.
  async function recordOf(id: string): Promise<Record<string, unknown> | undefined> {
    const found = (await recordsOf("outbox")).find((record) => (record as { id?: unknown }).id === id);
    return found as Record<string, unknown> | undefined;
  }

  // W1: a message that was POSTed is entered with the mark `tried`, in the write that enters it.
  it("aSendLostOnItsWayIsEnteredAsTried", async () => {
    f.on("POST", TALK_POST, { fail: true });
    const talk = await open(item("chat-discussion"), [message("m-999", 999)]);
    talk.typed("Keep it greppable.");
    await talk.send(tap(talk));
    expect([posts().length, sentBody(-1).message_id, view(talk).line]).toEqual([1, M, QUEUED]);
    expect(await recordsOf("outbox")).toHaveLength(1);
    expect((await recordOf(M))?.["tried"]).toBe(true);
  });

  // W1: so it never becomes a stored draft without its id (D3 (3)): it waits for its chat's composer, and goes again under its id.
  it("aLostSendWaitsInTheOutboxForItsComposerAndGoesAgainUnderItsId", async () => {
    f.on("POST", TALK_POST, { fail: true });
    const talk = await open(item("chat-discussion"), [message("m-999", 999)]);
    talk.typed("Keep it greppable.");
    await talk.send(tap(talk));
    expect(sentBody(-1).message_id).toBe(M);
    talk.close();
    await clock.advance(601_000);
    await flow.moveExpiredMessages(clock.now());
    await settle();
    expect([(await outbox.all()).map((entry) => entry.id), await drafts.get(TALK)]).toEqual([[M], null]);
    // The chat opens again: its composer takes the text with its id, and the same text goes under the first POST's id.
    f.on("POST", TALK_POST, accepted(H, TALK));
    const again = await open(item("chat-discussion"), [message("m-999", 999)]);
    await settle();
    expect([view(again).draft, view(again).line, (await outbox.all()).length]).toEqual(["Keep it greppable.", NOT_SENT, 0]);
    await settled();
    await again.send(tap(again));
    expect([posts().length, sentBody(-1).message_id, view(again).draft]).toEqual([2, M, ""]);
  });

  // W1: an id that went out before may be bound at hera: its text sent again while offline is entered marked too.
  it("aKeptTextSentAgainOfflineIsEnteredAsTried", async () => {
    const talk = await open(item("chat-discussion"), [message("m-999", 999)]);
    await settled();                                                  // the first drawing has had its time (W7's Task 22)
    talk.takeBack("Keep it greppable.", NOT_SENT, A);
    offline = true;
    await talk.send(tap(talk));
    expect([posts().length, view(talk).draft, view(talk).line]).toEqual([0, "", QUEUED]);
    expect(await recordOf(A)).toMatchObject({ id: A, text: "Keep it greppable.", tried: true });
    talk.close();
    await clock.advance(601_000);
    await flow.moveExpiredMessages(clock.now());
    await settle();
    expect([(await outbox.all()).map((entry) => entry.id), await drafts.get(TALK)]).toEqual([[A], null]);
  });

  // W1: only a new id refused at the tap for being offline was sent by no one, and is entered without the mark: at its 600 s
  // it moves to the stored draft as before.
  it("aNewMessageRefusedAtTheTapOfflineIsEnteredUnmarked", async () => {
    offline = true;
    const talk = await open(item("chat-discussion"), [message("m-999", 999)]);
    talk.typed("Keep it greppable.");
    await talk.send(tap(talk));
    expect([posts().length, view(talk).line]).toEqual([0, QUEUED]);
    const kept = await recordOf(M);
    expect([kept?.["id"], Object.hasOwn(kept ?? {}, "tried")]).toEqual([M, false]);
    talk.close();
    await clock.advance(601_000);
    await flow.moveExpiredMessages(clock.now());
    await settle();
    expect([await outbox.all(), await drafts.get(TALK)]).toEqual([[], "Keep it greppable."]);
  });

  // W2: hera raises these before it looks the message's id up (gateway api/chats.py, `_check_switches` before `_replay`; the
  // signature's clock and the rate limit before the handler), so each says nothing of a kept id, which may be bound from the
  // send that was lost: the pair stays kept, and the next Send of the text is a replay under it.
  const BEFORE_THE_LOOKUP = [[503, "breaker_tripped", "Answers paused: too many in a short time. Clear it from a paired device's roster."],
    [503, "router_drift", "Answers paused on router until you approve the refresh."],
    [401, "signature_stale", "Request refused: this device's clock is off by more than a minute."],
    [429, "rate_limited", "Too many requests: wait 3 s."]] as const;

  // A Positron chat's Send that got no answer, then its retry that hera refuses with `status` and `code`.
  async function lostThenRefused(status: number, code: string, reason: string): Promise<ChatModel> {
    const model = await open(item("chat-handover", { positron: true }), rawMessagesOf(CHAT).slice(0, 2));
    f.on("POST", POST, { fail: true });
    model.typed("Skip them and migrate.");
    await model.send(tap(model));
    expect([view(model).draft, view(model).line]).toEqual(["Skip them and migrate.", NOT_SENT]);
    f.on("POST", POST, refuses(status, code, reason));
    await model.send(tap(model));
    expect([view(model).draft, view(model).line, view(model).prompt]).toEqual(["Skip them and migrate.", reason, null]);
    return model;
  }

  for (const [status, code, reason] of BEFORE_THE_LOOKUP) {
    it("aKeptIdRefusedBeforeHeraLookedForItIsKeptStill (" + status + " " + code + ")", async () => {
      const model = await lostThenRefused(status, code, reason);
      f.on("POST", POST, { status: 202, json: ACCEPTED });
      await model.send(tap(model));
      expect(sentBodies().map((body) => body.message_id)).toEqual([M, M, M]);
      expect([view(model).draft, view(model).line]).toEqual(["", null]);
    });

    // And the pair still does D3 (2)'s work: once hera lists the message of that id, the words are in the chat.
    it("afterARefusedRetryHerasListOfTheMessageEmptiesTheComposer (" + status + " " + code + ")", async () => {
      const model = await lostThenRefused(status, code, reason);
      const johns = { ...handover[1]!, message_id: M, seq: 9000, rev: 1, from: "john", via: "app", text: "Skip them and migrate.", format: "plain",
        delivery: delivery("sent") };
      f.on("GET", POST, page([...rawMessagesOf(CHAT).slice(0, 2), johns]));
      incoming(model, withheld(johns));
      await settle();
      expect([view(model).draft, view(model).line, ids(model).at(-1)]).toEqual(["", null, M]);
    });
  }

  // W3: one tap, one word. Two more holds of hera's; and hera's copy of John's message `id` of the Swift tests' chat, sent on, out of its hold.
  const H2 = "8b3e2c5a-4d6f-4a71-8c1d-2e3f4a5b6c7e", H3 = "9c4f3d6b-5e7a-4b82-9d2e-3f4a5b6c7d8f";
  const sentOn = (id: string, seq: number, text: string): ChatMessage =>
    message(id, seq, { at: "2026-11-07T22:20:05.000Z", from: "john", via: "app", text, delivery: delivery("sent", "Sent") });
  const asks = (): ChatMessage => message("m-2004", 4, { text: "Shall I go on?" });

  // The Swift tests' chat after an earlier send of the visit that hera has listed as sent on: the bottom offers Next, the
  // chat's own chips stand, nothing waits and no hold shows.
  async function offeringNext(): Promise<ChatModel> {
    const chat = item("chat-discussion");
    const model = await open(chat, [asks()]);
    await settled();
    model.typed("Go ahead.");
    await model.send(tap(model));
    incoming(model, sentOn(M, 5, "Go ahead."));
    await settled();
    expect(view(model)).toMatchObject({ bottom: { type: "next" }, waits: false, quickReplies: chat.chat!.quick_replies });
    expect(chat.chat!.quick_replies).toContain("Yes");
    return model;
  }

  // W3 (1): a send that was taken is a move of the bottom, whatever stands there after it: the second tap of a hurried double
  // tap sends nothing. hera lists each message as sent at once here, so that no hold shows and the move alone is what holds.
  it("aSendThatWasTakenMovesTheBottomThoughItAlreadyOffersNext", async () => {
    nextIds = [M, A];
    f.on("POST", TALK_POST, inTurn(accepted(H, TALK), accepted(G, TALK), accepted(H2, TALK)));
    const model = await offeringNext();
    await model.sendQuickReply("Yes", tap(model));
    expect([posts().length, sentBody(-1).message_id, view(model).bottom, view(model).waits]).toEqual([2, A, { type: "next" }, true]);
    expect(model.still.until).toBe(clock.now() + SETTLE_MS);
    incoming(model, sentOn(A, 6, "Yes"));
    await clock.advance(120);
    expect(view(model).waits).toBe(true);
    await model.sendQuickReply("Yes", tap(model));
    expect(posts()).toHaveLength(2);
    // The wait is over by itself, and the chip takes a tap again.
    await clock.advance(SETTLE_MS - 120);
    expect(view(model).waits).toBe(false);
    await model.sendQuickReply("Yes", tap(model));
    expect(posts()).toHaveLength(3);
  });

  // W3 (1): the outbox's keeping is such a move too, where no hold ever shows: two taps offline keep one message.
  it("aChipTappedTwiceOfflineIsKeptOnce", async () => {
    nextIds = [M, A];
    f.on("POST", TALK_POST, accepted(H, TALK));
    const model = await offeringNext();
    offline = true;
    await model.sendQuickReply("Yes", tap(model));
    expect([view(model).line, view(model).bottom, view(model).waits]).toEqual([QUEUED, { type: "next" }, true]);
    await clock.advance(120);
    await model.sendQuickReply("Yes", tap(model));
    expect((await outbox.all()).map((entry) => [entry.id, entry.text])).toEqual([[A, "Yes"]]);
    expect(posts()).toHaveLength(1);
  });

  // W3 (1): a chat out of the stream offers Next from its first drawing, so its first chip changed nothing of the bottom either.
  it("aChatOutOfTheStreamTakesItsFirstChipOnce", async () => {
    f.on("POST", TALK_POST, inTurn(accepted(H, TALK), accepted(G, TALK)));
    const model = await open(item("chat-discussion", { stream: null }), [asks()]);
    await settled();
    expect([view(model).bottom, view(model).waits, view(model).quickReplies.includes("Yes")]).toEqual([{ type: "next" }, false, true]);
    await model.sendQuickReply("Yes", tap(model));
    expect([posts().length, view(model).waits]).toEqual([1, true]);
    incoming(model, sentOn(M, 5, "Yes"));
    await clock.advance(120);
    await model.sendQuickReply("Yes", tap(model));
    expect(posts()).toHaveLength(1);
  });

  // W3 (2): hera keeps its chips until the session's next message, and refuses no second message: a chip takes nothing while
  // the list shows a message of John's in its hold, as his own strip takes nothing then.
  it("aChipTakesNothingWhileJohnsMessageIsInItsHold", async () => {
    nextIds = [M, A];
    f.on("POST", TALK_POST, inTurn(accepted(H, TALK), accepted(G, TALK)));
    const model = await open(item("chat-discussion"), [asks()]);
    await settled();
    await model.sendQuickReply("Yes", tap(model));
    expect([posts().length, listedMessage(model, M)?.delivery?.state]).toEqual([1, "in_hold"]);
    // The bottom's wait is over, and the message is in its hold still.
    await settled();
    expect([view(model).waits, view(model).quickReplies.includes("Yes"), listedMessage(model, M)?.delivery?.state]).toEqual([false, true, "in_hold"]);
    await model.sendQuickReply("Yes", tap(model));
    expect(posts()).toHaveLength(1);
    // hera lists it sent on: the hold is over, and the chip sends.
    incoming(model, sentOn(M, 5, "Yes"));
    expect(view(model).waits).toBe(false);
    await model.sendQuickReply("Yes", tap(model));
    expect([posts().length, sentBody(-1).message_id, sentBody(-1).text]).toEqual([2, A, "Yes"]);
  });

  // W7's Task 22 (the parity plan's Review Focus 1): a word that waits in the outbox shows no hold, and the line reads
  // Queued. From the outbox's keeping of it until hera lists the message, no chip sends another, hera's or John's own:
  // hera would take the second as readily as the first once it answers.
  it("aChipTappedWhileItsFirstWordWaitsInTheOutboxSendsNoSecond", async () => {
    nextIds = [M, A];
    const chat = item("chat-discussion");
    const model = await open(chat, [asks()]);
    await settled();
    expect([view(model).queued, chipsWait(view(model), false)]).toEqual([false, false]);
    offline = true;
    await model.sendQuickReply("Yes", tap(model));
    const waiting = async (): Promise<unknown[]> => (await outbox.all()).map((entry) => [entry.id, entry.text]);
    expect([view(model).line, view(model).queued, await waiting()]).toEqual([QUEUED, true, [[M, "Yes"]]]);
    // The bottom's wait is over, the chips stand, and the list shows no hold: the word waits in the outbox still.
    await settled();
    expect([view(model).waits, view(model).quickReplies, showsAHold(view(model).entries)]).toEqual([false, chat.chat!.quick_replies, false]);
    expect([chipsWait(view(model), false), ownReplies({ ...view(model), quickReplies: [] }, false, ["Go ahead"], false)])
      .toEqual([true, { words: ["Go ahead"], disabled: true, settling: false }]);
    await model.sendQuickReply("Yes", tap(model));
    await model.sendQuickReply("No", tap(model));
    expect([await waiting(), posts().length]).toEqual([[[M, "Yes"]], 0]);
    // A reading of the outbox that shows the word there changes nothing of it.
    await ticks(flow);
    await model.sendQuickReply("Yes", tap(model));
    expect([await waiting(), view(model).queued, view(model).line]).toEqual([[[M, "Yes"]], true, QUEUED]);
    // hera answers, and this window's flush sends the word: hera lists it, sent on. It is queued no longer, and a chip sends again.
    offline = false;
    f.on("POST", TALK_POST, inTurn(accepted(H, TALK, { message_id: M }), accepted(G, TALK)));
    f.on("GET", TALK_POST, page([asks(), sentOn(M, 5, "Yes")]));
    await flow.flush();
    await ticks(flow);
    expect([posts().length, await waiting(), view(model).queued, ids(model)]).toEqual([1, [], false, ["m-2004", M]]);
    await settled();
    expect(chipsWait(view(model), false)).toBe(false);
    await model.sendQuickReply("No", tap(model));
    expect([posts().length, sentBody(-1).message_id, sentBody(-1).text]).toEqual([2, A, "No"]);
  });

  // W7's Task 22, its first review: the word waits in the outbox, and not in the model that put it there. Whoever keeps a
  // chat's model lets it go as its screen closes unless a hold is pending, and a queued word has none: the chat opened
  // again has another model, which never sent the word. Its chips wait all the same, by the flow's reading of the outbox,
  // until the word has left it; hera's list then shows what became of it.
  it("aChipOfAChatOpenedAgainSendsNoSecondWhileItsFirstWordWaitsInTheOutbox", async () => {
    nextIds = [M, A];
    const chat = item("chat-discussion");
    const first = await open(chat, [asks()]);
    await settled();
    offline = true;
    await first.sendQuickReply("Yes", tap(first));
    const waiting = async (): Promise<unknown[]> => (await outbox.all()).map((entry) => [entry.id, entry.text]);
    expect([view(first).queued, first.pendingHolds, await waiting()]).toEqual([true, 0, [[M, "Yes"]]]);
    first.close();
    // hera is heard again, and the chat is opened again before a flush has sent the word.
    offline = false;
    const again = await open(chat, [asks()]);
    await settled();
    expect([view(again).listed, view(again).waits, view(again).quickReplies, showsAHold(view(again).entries)]).toEqual([true, false, chat.chat!.quick_replies, false]);
    expect([view(again).queued, chipsWait(view(again), false), ownReplies({ ...view(again), quickReplies: [] }, false, ["Go ahead"], false)])
      .toEqual([true, true, { words: ["Go ahead"], disabled: true, settling: false }]);
    await again.sendQuickReply("Yes", tap(again));
    await again.sendQuickReply("No", tap(again));
    expect([await waiting(), posts().length]).toEqual([[[M, "Yes"]], 0]);
    // The flush sends the word, and the next reading shows it gone: the view says so by itself. The stream brings hera's
    // copy, sent on, and a chip sends again.
    f.on("POST", TALK_POST, inTurn(accepted(H, TALK, { message_id: M }), accepted(G, TALK)));
    await flow.flush();
    await ticks(flow);
    expect([posts().length, await waiting(), view(again).queued]).toEqual([1, [], false]);
    incoming(again, sentOn(M, 5, "Yes"));
    await settled();
    expect([ids(again), chipsWait(view(again), false)]).toEqual([["m-2004", M], false]);
    await again.sendQuickReply("No", tap(again));
    expect([posts().length, sentBody(-1).message_id, sentBody(-1).text]).toEqual([2, A, "No"]);
  });

  // The same of a second window (the design, 7.8; the parity plan's Review Focus 1): two flows over the one database, the
  // chat open in both. The word one window queued holds the other's chips from that window's next reading of the outbox,
  // which a visible tab makes each second, until a reading shows the word gone.
  it("aChipInAnotherWindowSendsNoSecondWhileTheFirstWindowsWordWaitsInTheOutbox", async () => {
    nextIds = [M, A];
    const locks = new TestLocks(), theirs = new Outbox(db, DEVICE);
    const mine = await flowOver({ locks });
    const other = await flowOver({ locks, outbox: theirs, drafts: new DraftStore(db) });
    const chat = item("chat-discussion");
    const here = await open(chat, [asks()], depsOver(mine, outbox));
    const there = await open(chat, [asks()], depsOver(other, theirs));
    await settled();
    offline = true;
    await here.sendQuickReply("Yes", tap(here));
    const waiting = async (): Promise<unknown[]> => (await outbox.all()).map((entry) => [entry.id, entry.text]);
    expect([view(here).queued, await waiting()]).toEqual([true, [[M, "Yes"]]]);
    await ticks(other);
    await settled();
    expect([view(there).waits, view(there).quickReplies, view(there).queued, chipsWait(view(there), false)]).toEqual([false, chat.chat!.quick_replies, true, true]);
    await there.sendQuickReply("Yes", tap(there));
    await there.sendQuickReply("No", tap(there));
    expect([await waiting(), posts().length]).toEqual([[[M, "Yes"]], 0]);
    // hera answers, and the first window's flush sends the word: the other window's next reading shows it gone.
    offline = false;
    f.on("POST", TALK_POST, accepted(H, TALK, { message_id: M }));
    f.on("GET", TALK_POST, page([asks(), sentOn(M, 5, "Yes")]));
    await mine.flush();
    await ticks(other);
    expect([posts().length, await waiting(), view(there).queued]).toEqual([1, [], false]);
  });

  // And of a page loaded again: its flow reads the outbox as it starts, before any chat has a model, so the word an
  // earlier page left there holds the chips from the chat's first drawing.
  it("aChipOfAPageLoadedAgainSendsNoSecondWhileTheEarlierPagesWordWaitsInTheOutbox", async () => {
    nextIds = [M, A];
    const chat = item("chat-discussion");
    const before = await open(chat, [asks()]);
    await settled();
    offline = true;
    await before.sendQuickReply("Yes", tap(before));
    const waiting = async (): Promise<unknown[]> => (await outbox.all()).map((entry) => [entry.id, entry.text]);
    expect(await waiting()).toEqual([[M, "Yes"]]);
    // The page that queued it is gone, with its flow and its model: another flow starts over the same stores.
    offline = false;
    const kept = new Outbox(db, DEVICE);
    const model = await open(chat, [asks()], depsOver(await flowOver({ outbox: kept, drafts: new DraftStore(db) }), kept));
    expect(view(model).queued).toBe(true);
    await settled();
    expect([view(model).waits, view(model).quickReplies, chipsWait(view(model), false)]).toEqual([false, chat.chat!.quick_replies, true]);
    await model.sendQuickReply("Yes", tap(model));
    expect([await waiting(), posts().length]).toEqual([[[M, "Yes"]], 0]);
  });

  // The tap of a list of the chat `chatId` that drew it listed, with no message.
  function tapOfNone(chatId: string): ShownAtTap {
    const drawn = new DrawnList(chatId);
    drawn.commit([], true);
    return drawn.takeAtTap()!;
  }

  // A word that waits for another chat holds nothing here: the reading is asked of this chat's messages alone.
  it("aWordThatWaitsInTheOutboxForAnotherChatHoldsNoChipOfThisOne", async () => {
    await outbox.enqueueMessage(item("prose-chat"), { messageId: A, text: "Yes", givenAt: formatWireTime(clock.now()), holdMs: 3000,
      tap: tapOfNone(PROSE), tried: false });
    await ticks(flow);
    expect([[...flow.waitingMessages.get()], flow.messageWaitsFor(PROSE), flow.messageWaitsFor(TALK)]).toEqual([[A], true, false]);
    const model = await open(item("chat-discussion"), [asks()]);
    await settled();
    expect([view(model).queued, chipsWait(view(model), false)]).toEqual([false, false]);
    f.on("POST", TALK_POST, accepted(H, TALK));
    await model.sendQuickReply("Yes", tap(model));
    expect([posts().length, sentBody(-1).message_id, sentBody(-1).text]).toEqual([1, M, "Yes"]);
  });

  // A Positron chat's messages wait in no outbox (C1.6, C3.4): what a reading older than the chat's turn still shows of
  // it holds nothing of a Positron chat's view, which is then the composer's again by the turn itself.
  it("aReadingOfTheOutboxHoldsNothingOfAPositronChat", async () => {
    await outbox.enqueueMessage(item("chat-discussion"), { messageId: A, text: "Yes", givenAt: formatWireTime(clock.now()), holdMs: 3000,
      tap: tapOfNone(TALK), tried: false });
    await ticks(flow);
    expect(flow.messageWaitsFor(TALK)).toBe(true);
    const turned = item("chat-discussion", { positron: true });
    snapshots.set(TALK, turned);
    const model = await open(turned, [asks()]);
    expect([view(model).positron, view(model).queued]).toEqual([true, false]);
  });

  // W4: a second window is a supported daily mode (the design, 7.8), and both tick and flush: which of them gets the lock
  // `outbox` is chance. Two flows over the one database under one lock manager, as two tabs' are, the Swift tests' chat open
  // on the first alone; and `text`, typed there and sent while hera is not heard, so that it waits in the outbox under M.
  // Neither window is on a channel, unless `ports` gives each its port on one.
  interface Windows { model: ChatModel; mine: AnswerFlow; other: AnswerFlow }
  async function twoWindows(text: string, ports: { mine?: ChannelPort; other?: ChannelPort } = {}): Promise<Windows> {
    const locks = new TestLocks();
    const mine = await flowOver({ locks, channel: ports.mine });
    const other = await flowOver({ locks, channel: ports.other, outbox: new Outbox(db, DEVICE), drafts: new DraftStore(db) });
    const model = await open(item("chat-discussion"), [], depsOver(mine, outbox));
    offline = true;
    model.typed(text);
    await model.send(tap(model));
    expect([view(model).draft, view(model).line, (await outbox.all()).map((entry) => entry.id), posts().length]).toEqual(["", QUEUED, [M], 0]);
    return { model, mine, other };
  }

  // The window `flow` ticks: it reads the outbox, and moves what no longer goes by itself.
  async function ticks(of: AnswerFlow): Promise<void> {
    await of.refreshQueued();
    await settle();
  }

  // How many reads hera was asked for.
  const gets = (): number => f.requests.filter((request) => request.method === "GET").length;

  // What the composer of `model` and the store of drafts hold of the Swift tests' chat, and the line under the composer.
  const held = async (model: ChatModel): Promise<[string, string | null, string | null]> => [view(model).draft, view(model).line, await drafts.get(TALK)];

  it("aQueuedMessageAnotherWindowMovedAtItsExpiryComesBackToTheOpenComposer", async () => {
    const { model, mine, other } = await twoWindows("Keep it greppable.");
    await clock.advance(601_000);
    // The other window ticks first: it has no composer of the chat, and moves the message to the stored draft.
    await ticks(other);
    expect([await outbox.all(), await drafts.get(TALK), view(model).draft]).toEqual([[], "Keep it greppable.", ""]);
    // This window's own reading shows that the message has left: the words come back to the composer John looks at.
    await ticks(mine);
    expect(await held(model)).toEqual(["Keep it greppable.", NOT_SENT, "Keep it greppable."]);
    // One more character typed, and the words are still in both.
    model.typed("Keep it greppable.!");
    await settle();
    expect(await held(model)).toEqual(["Keep it greppable.!", NOT_SENT, "Keep it greppable.!"]);
    // The text as it came back goes under the id it was queued under, with the tap of its new send.
    offline = false;
    model.typed("Keep it greppable.");
    f.on("POST", TALK_POST, accepted(H, TALK));
    await model.send(tap(model));
    expect([posts().length, sentBody(-1).message_id, view(model).draft]).toEqual([1, M, ""]);
  });

  it("aQueuedMessageAnotherWindowMovedAtItsExpiryComesBackToTheOpenComposerWithANewerDraftInTheComposer", async () => {
    const { model, mine, other } = await twoWindows("Keep it greppable.");
    model.typed("next thought");
    await settle();
    expect(await drafts.get(TALK)).toBe("next thought");
    await clock.advance(601_000);
    await ticks(other);
    expect([await outbox.all(), await drafts.get(TALK), view(model).draft]).toEqual([[], "Keep it greppable.\nnext thought", "next thought"]);
    await ticks(mine);
    expect(await held(model)).toEqual(["Keep it greppable.\nnext thought", NOT_SENT, "Keep it greppable.\nnext thought"]);
    model.typed("Keep it greppable.\nnext thought.");
    await settle();
    expect(await held(model)).toEqual(["Keep it greppable.\nnext thought.", NOT_SENT, "Keep it greppable.\nnext thought."]);
  });

  // The residual round's E7: the rule that the stored draft shows the other window's move is what brings the words back
  // where hera is not heard, as it usually is not at an expiry. In the two cases above hera's page answers, and would
  // bring them back without the rule; here this window's read of the chat fails. The words stand in the composer at once,
  // not in the model's memory alone, where John's next key would have written the stored copy over.
  it("aMessageMovedAtItsExpiryComesBackAtOnceThoughHerasPageDoesNotCome", async () => {
    const { model, mine, other } = await twoWindows("Keep it greppable.");
    f.on("GET", TALK_POST, { fail: true });
    await clock.advance(601_000);
    await ticks(other);
    expect([await outbox.all(), await drafts.get(TALK), view(model).draft]).toEqual([[], "Keep it greppable.", ""]);
    await ticks(mine);
    // The page that was asked did not come, and the connection's line is the newer of the two.
    expect(await held(model)).toEqual(["Keep it greppable.", OFFLINE, "Keep it greppable."]);
    // John's next key keeps the words in both.
    model.typed("Keep it greppable.!");
    await settle();
    expect(await held(model)).toEqual(["Keep it greppable.!", OFFLINE, "Keep it greppable.!"]);
    // hera answers again and lists no such message: the line says the words were not sent, and they go under their id.
    offline = false;
    f.on("GET", TALK_POST, page([]));
    model.heardHera();
    await settle();
    expect(await held(model)).toEqual(["Keep it greppable.!", NOT_SENT, "Keep it greppable.!"]);
    model.typed("Keep it greppable.");
    f.on("POST", TALK_POST, accepted(H, TALK));
    await model.send(tap(model));
    expect([posts().length, sentBody(-1).message_id, view(model).draft]).toEqual([1, M, ""]);
  });

  it("aMessageMovedAtItsExpiryComesBackBeforeANewerDraftThoughHerasPageDoesNotCome", async () => {
    const { model, mine, other } = await twoWindows("Keep it greppable.");
    model.typed("next thought");
    await settle();
    f.on("GET", TALK_POST, { fail: true });
    await clock.advance(601_000);
    await ticks(other);
    expect([await drafts.get(TALK), view(model).draft]).toEqual(["Keep it greppable.\nnext thought", "next thought"]);
    await ticks(mine);
    expect(await held(model)).toEqual(["Keep it greppable.\nnext thought", OFFLINE, "Keep it greppable.\nnext thought"]);
  });

  it("aQueuedMessageAnotherWindowsFlushWasRefusedForComesBack", async () => {
    const { model, mine, other } = await twoWindows("/compact the archive");
    // hera is heard again, and the other window's flush gets the lock first: hera asks whether the text goes as a command.
    offline = false;
    f.on("POST", TALK_POST, refuses(422, "confirm_command", "Send as a command?"));
    await other.flush();
    await settle();
    expect([posts().length, sentBody(-1).message_id, await outbox.all(), await drafts.get(TALK)]).toEqual([1, M, [], "/compact the archive"]);
    expect([other.strip.get()?.text, mine.strip.get(), view(model).draft]).toEqual(["Send as a command?", null, ""]);
    await ticks(mine);
    expect(await held(model)).toEqual(["/compact the archive", NOT_SENT, "/compact the archive"]);
    model.typed("/compact the archive now");
    await settle();
    expect(await held(model)).toEqual(["/compact the archive now", NOT_SENT, "/compact the archive now"]);
    expect(posts()).toHaveLength(1);
  });

  // hera's copy of the queued message as its list shows it from its 202: John's, in its hold.
  const taken = (text: string): ChatMessage => message(M, 1000, { at: "2026-11-07T22:20:05.000Z", from: "john", via: "app", text,
    delivery: { ...delivery("in_hold"), hold_id: H, due_at: "2026-11-07T22:20:08.000Z" } });

  // The id leaves the outbox when another window's flush sent the message too: hera lists it, and `Not sent` is never said of it.
  it("aQueuedMessageAnotherWindowSentIsNotPutBack", async () => {
    const { model, mine, other } = await twoWindows("Keep it greppable.");
    offline = false;
    f.on("POST", TALK_POST, accepted(H, TALK, { message_id: M }));
    f.on("GET", TALK_POST, page([taken("Keep it greppable.")]));
    await other.flush();
    await settle();
    expect([posts().length, await outbox.all(), await drafts.get(TALK)]).toEqual([1, [], null]);
    const asked = f.requests.length;
    await ticks(mine);
    // The stored draft says nothing of it, so hera's page is asked, and lists it.
    expect(f.requests.slice(asked).map((request) => [request.method, request.path])).toEqual([["GET", TALK_POST]]);
    expect([await held(model), ids(model)]).toEqual([["", null, null], [M]]);
    // No pair is kept: the same words typed anew are a new message.
    model.typed("Keep it greppable.");
    f.on("POST", TALK_POST, accepted(G, TALK));
    await model.send(tap(model));
    expect([posts().length, sentBody(-1).message_id === M]).toEqual([2, false]);
  });

  // hera's copy of the queued message once John undid its hold: cancelled, with no line, and its list keeps it.
  const undone = (text: string): ChatMessage => message(M, 1000, { at: "2026-11-07T22:20:05.000Z", from: "john", via: "app", text,
    delivery: delivery("cancelled") });

  // The residual round's E5: the other window's flush sent the message, hera took it, and John undid it there, where no
  // composer of the chat stands: that window's flow wrote the words to the stored draft, with no id. This window reads the
  // departure only then, as a tab that did not tick meanwhile does, and the stored draft shows the words. Brought back under
  // the message's id, their Send would be a replay of an id hera has bound and cancelled (gateway api/chats.py, `_replay`):
  // hera would answer 202, the composer empty, and nothing reach the session. So hera's page is asked at such a departure
  // too, and where it lists the id the pair is let go: the words stand as an Undo's do, with no id and no line.
  it("aQueuedMessageAnotherWindowSentAndJohnUndidThereGoesAgainUnderANewId", async () => {
    nextIds = [M, A];
    const { model, mine, other } = await twoWindows("Keep it greppable.");
    offline = false;
    f.on("POST", TALK_POST, accepted(H, TALK, { message_id: M }));
    f.on("DELETE", holdOf(H), cancelled(H, TALK));
    await other.flush();
    await settle();
    expect([posts().length, sentBody(-1).message_id, await outbox.all(), await drafts.get(TALK)]).toEqual([1, M, [], null]);
    expect(await other.undo()).toEqual({ type: "undone" });
    await settle();
    expect([await drafts.get(TALK), view(model).draft]).toEqual(["Keep it greppable.", ""]);
    f.on("GET", TALK_POST, page([undone("Keep it greppable.")]));
    const asked = f.requests.length;
    await ticks(mine);
    expect(f.requests.slice(asked).map((request) => [request.method, request.path])).toEqual([["GET", TALK_POST]]);
    expect([await held(model), ids(model)]).toEqual([["Keep it greppable.", null, "Keep it greppable."], []]);
    // Send of the unchanged text: one POST, under a new id, which hera takes as a new message; never the bound one.
    f.on("POST", TALK_POST, accepted(G, TALK));
    await model.send(tap(model));
    expect([sentBodies().map((body) => body.message_id), view(model).draft]).toEqual([[M, A], ""]);
  });

  // E5, where this window had read the stored draft into its empty composer first: the words stand at the composer's head,
  // the pair is kept at the departure, and hera's page, which lists the id as undone, lets it go just the same.
  it("anUndoneMessageTheComposerAlreadyHoldsIsLetGoOnceHerasPageListsIt", async () => {
    nextIds = [M, A];
    const { model, mine, other } = await twoWindows("Keep it greppable.");
    offline = false;
    f.on("POST", TALK_POST, accepted(H, TALK, { message_id: M }));
    f.on("DELETE", holdOf(H), cancelled(H, TALK));
    await other.flush();
    await settle();
    expect(await other.undo()).toEqual({ type: "undone" });
    await settle();
    // The page of this load was asked before the departure was read; it lists nothing here, as one answered before hera took
    // the message. The line still says that the message waits: no reading of this window's has shown that it left.
    await model.load();
    expect(await held(model)).toEqual(["Keep it greppable.", QUEUED, "Keep it greppable."]);
    const late = gate("GET", TALK_POST, page([undone("Keep it greppable.")]));
    const asked = f.requests.length;
    await ticks(mine);
    // The pair is kept, and the line says so, until hera's page has come.
    expect(f.requests.slice(asked).map((request) => [request.method, request.path])).toEqual([["GET", TALK_POST]]);
    expect(await held(model)).toEqual(["Keep it greppable.", NOT_SENT, "Keep it greppable."]);
    late.open();
    await settle();
    expect(await held(model)).toEqual(["Keep it greppable.", null, "Keep it greppable."]);
    f.on("POST", TALK_POST, accepted(G, TALK));
    await settled();                                                  // Send has waited out the first drawing (W7's Task 22)
    await model.send(tap(model));
    expect([sentBodies().map((body) => body.message_id), view(model).draft]).toEqual([[M, A], ""]);
  });

  // E5: only the line that says `Not sent` goes with the pair. A line about a later send of other words stands.
  it("theLineOfALaterSendStandsWhenAnUndoneMessagesPairIsLetGo", async () => {
    nextIds = [M, A];
    const { model, mine, other } = await twoWindows("Keep it greppable.");
    offline = false;
    f.on("POST", TALK_POST, accepted(H, TALK, { message_id: M }));
    f.on("DELETE", holdOf(H), cancelled(H, TALK));
    await other.flush();
    await settle();
    expect(await other.undo()).toEqual({ type: "undone" });
    await settle();
    const late = gate("GET", TALK_POST, page([undone("Keep it greppable.")]));
    await ticks(mine);
    expect(await held(model)).toEqual(["Keep it greppable.", NOT_SENT, "Keep it greppable."]);
    // John writes other words over them and sends those, which hera refuses with a line of its own.
    f.on("POST", TALK_POST, refuses(409, "session_gone", "The session about lane seven is gone."));
    model.typed("Other words.");
    await model.send(tap(model));
    expect([view(model).draft, view(model).line, sentBody(-1).message_id]).toEqual(["Other words.", "The session about lane seven is gone.", A]);
    late.open();
    await settle();
    expect([view(model).draft, view(model).line]).toEqual(["Other words.", "The session about lane seven is gone."]);
  });

  // E5 lets the line go only with a pair kept at a departure. A text the flow handed back under its id keeps its line though
  // hera lists its message as undone, as before: the pair goes, and the words stay.
  it("aTextHandedBackKeepsItsLineThoughHeraListsItsMessageAsUndone", async () => {
    const model = await open(item("chat-discussion"), []);
    await settled();                                                  // the first drawing has had its time (W7's Task 22)
    model.takeBack("Keep it greppable.", NOT_SENT, M);
    incoming(model, undone("Keep it greppable."));
    expect([view(model).draft, view(model).line, ids(model)]).toEqual(["Keep it greppable.", NOT_SENT, []]);
    f.on("POST", TALK_POST, accepted(H, TALK));
    nextIds = [A];
    await model.send(tap(model));
    expect([posts().length, sentBody(-1).message_id]).toEqual([1, A]);
  });

  // E5's other side, and S8's: where hera's page lists no such message the pair stays kept, and the text goes again under
  // its own id. Here a send of the message was tried, by this window, and got no answer; the other window's flush sent it
  // again under its id, and hera refused the message itself, so that window moved the words to the stored draft.
  it("aTriedMessageHeraDoesNotListStaysKeptAndGoesAgainUnderItsOwnId", async () => {
    const locks = new TestLocks();
    const mine = await flowOver({ locks }), other = await flowOver({ locks, outbox: new Outbox(db, DEVICE), drafts: new DraftStore(db) });
    const model = await open(item("chat-discussion"), [], depsOver(mine, outbox));
    f.on("POST", TALK_POST, { fail: true });
    model.typed("/compact the archive");
    await model.send(tap(model));
    expect([posts().length, sentBody(-1).message_id, view(model).line, (await recordOf(M))?.["tried"]]).toEqual([1, M, QUEUED, true]);
    await ticks(mine);
    f.on("POST", TALK_POST, refuses(422, "confirm_command", "Send as a command?"));
    await other.flush();
    await settle();
    expect([sentBodies().map((body) => body.message_id), await outbox.all(), await drafts.get(TALK)]).toEqual([[M, M], [], "/compact the archive"]);
    const asked = f.requests.length;
    await ticks(mine);
    // The words come back under their id, and hera's page is asked: it lists no such message, and the pair stays.
    expect(f.requests.slice(asked).map((request) => [request.method, request.path])).toEqual([["GET", TALK_POST]]);
    expect([await held(model), ids(model)]).toEqual([["/compact the archive", NOT_SENT, "/compact the archive"], []]);
    f.on("POST", TALK_POST, accepted(H, TALK));
    await model.send(tap(model));
    expect([sentBodies().map((body) => body.message_id), view(model).draft]).toEqual([[M, M, M], ""]);
  });

  // A page that was asked before the departure was read may have been answered before hera took the message: it judges nothing.
  it("aPageAskedBeforeADepartureWasReadJudgesNothing", async () => {
    const { model, mine, other } = await twoWindows("Keep it greppable.");
    offline = false;
    // A page of this window's is on its way, asked while the message still waited: it lists no such message.
    const early = gate("GET", TALK_POST, page([]));
    const gets = (): number => f.requests.filter((request) => request.method === "GET").length;
    const before = gets();
    model.changed({ messages: [], resynced: true });
    await until(() => gets() === before + 1);
    const late = gate("GET", TALK_POST, page([taken("Keep it greppable.")]));
    f.on("POST", TALK_POST, accepted(H, TALK, { message_id: M }));
    await other.flush();
    await settle();
    await ticks(mine);
    expect([gets(), await held(model)]).toEqual([before + 1, ["", null, null]]);
    // The early page lands: it puts nothing back, and the chat is asked for again.
    early.open();
    await settle();
    expect([gets(), await held(model), ids(model)]).toEqual([before + 2, ["", null, null], []]);
    // The page asked after the departure lists the message: it was sent.
    late.open();
    await settle();
    expect([gets(), await held(model), ids(model)]).toEqual([before + 2, ["", null, null], [M]]);
  });

  it("aDepartureReadWhileTheFetchFailsPutsBackOnlyAtTheNextPage", async () => {
    const { model, mine, other } = await twoWindows("Keep it greppable.");
    await clock.advance(601_000);
    await ticks(other);
    // John's own key in the chat's window writes the composer over the stored draft: the words are in this model's memory alone.
    model.typed("n");
    await settle();
    expect([await outbox.all(), await drafts.get(TALK)]).toEqual([[], "n"]);
    // hera is not heard: its page cannot say whether another window sent the message, and nothing is put back.
    f.on("GET", TALK_POST, { fail: true });
    await ticks(mine);
    expect(await held(model)).toEqual(["n", OFFLINE, "n"]);
    await ticks(mine);
    model.changed(NOTHING);
    await settle();
    expect(await held(model)).toEqual(["n", OFFLINE, "n"]);
    // hera answers again, and its page lists no such message: the text stands before what was typed, in both.
    offline = false;
    f.on("GET", TALK_POST, page([]));
    model.heardHera();
    await settle();
    expect(await held(model)).toEqual(["Keep it greppable.\nn", NOT_SENT, "Keep it greppable.\nn"]);
    f.on("POST", TALK_POST, accepted(H, TALK));
    model.typed("Keep it greppable.");
    await settled();                                                  // the text was joined to what he typed: Send waits its time (W7)
    await model.send(tap(model));
    expect([posts().length, sentBody(-1).message_id]).toEqual([1, M]);
  });

  // The window may have read the stored draft into its empty composer first, as its screen does when the page may show text
  // again: the words stand there with no id and no line. They are not put back a second time: the pair is kept, the line
  // says they were not sent, and nothing is written.
  it("aMovedMessageTheComposerAlreadyHoldsIsKeptUnderItsIdAndPutBackNoSecondTime", async () => {
    const { model, mine, other } = await twoWindows("Keep it greppable.");
    await clock.advance(601_000);
    await ticks(other);
    f.on("GET", TALK_POST, { fail: true });
    await model.load();
    expect(await held(model)).toEqual(["Keep it greppable.", OFFLINE, "Keep it greppable."]);
    const written = vi.spyOn(drafts, "set");
    await ticks(mine);
    // hera's page is asked at this departure too (the residual round's E5), and does not come: the connection's line is the
    // newer of the two, and nothing is written.
    expect([await held(model), written.mock.calls]).toEqual([["Keep it greppable.", OFFLINE, "Keep it greppable."], []]);
    // hera answers again, and its page lists no such message: the pair stays, and the line says the words were not sent.
    offline = false;
    f.on("GET", TALK_POST, page([]));
    model.heardHera();
    await settle();
    expect([await held(model), written.mock.calls]).toEqual([["Keep it greppable.", NOT_SENT, "Keep it greppable."], []]);
    f.on("POST", TALK_POST, accepted(H, TALK));
    await settled();                                                  // Send has waited out the first drawing (W7's Task 22)
    await model.send(tap(model));
    expect([posts().length, sentBody(-1).message_id, view(model).draft]).toEqual([1, M, ""]);
  });

  // The same at the page that judges: John typed the very words again meanwhile, with more under them.
  it("aDepartedMessageWhoseWordsStandAtTheComposersHeadWhenThePageLandsIsNotPutBeforeThem", async () => {
    const { model, mine, other } = await twoWindows("Keep it greppable.");
    await clock.advance(601_000);
    await ticks(other);
    model.typed("n");
    await settle();
    f.on("GET", TALK_POST, { fail: true });
    await ticks(mine);
    model.typed("Keep it greppable.\nand more");
    await settle();
    expect(await held(model)).toEqual(["Keep it greppable.\nand more", OFFLINE, "Keep it greppable.\nand more"]);
    offline = false;
    f.on("GET", TALK_POST, page([]));
    model.heardHera();
    await settle();
    expect(await held(model)).toEqual(["Keep it greppable.\nand more", NOT_SENT, "Keep it greppable.\nand more"]);
    // hera's list of that id then takes the words off the composer's head, as of any kept text.
    incoming(model, taken("Keep it greppable."));
    expect([view(model).draft, view(model).line]).toEqual(["and more", null]);
  });

  // The residual round's E11: what ends a departure, each clause with a case that fails without it. The Swift tests' chat,
  // one message of this model's waiting in the outbox, which this window's flow has read.
  async function queuedAndRead(): Promise<ChatModel> {
    const model = await open(item("chat-discussion"), []);
    offline = true;
    model.typed("Keep it greppable.");
    await model.send(tap(model));
    await ticks(flow);
    expect([view(model).line, (await outbox.all()).map((entry) => entry.id)]).toEqual([QUEUED, [M]]);
    return model;
  }

  // Holds the answer of every read of the store of drafts until `open` is called; `asked` says how many were made.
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

  // The chat as the session holds it once it is Positron's: a newer snapshot, withheld. The model is not handed the turn.
  const turned = (): Item => withheldForm(item("chat-discussion", { positron: true, rev: 99 }));

  // The chat's turn, handed to the model: it takes its queued message back into its composer itself, in memory.
  function turnsAndTakesItBack(model: ChatModel): void {
    mayShow = false;
    model.changed(NOTHING);
    expect([view(model).positron, view(model).draft, view(model).line]).toEqual([true, "Keep it greppable.", NOT_SENT]);
  }

  // A departure in a chat the session holds as Positron reads no store and asks hera nothing: the turn mends it.
  it("aDepartureInAChatTheSessionHoldsAsPositronReadsNoStoreAndAsksHeraNothing", async () => {
    const model = await queuedAndRead();
    snapshots.set(TALK, turned());
    const read = vi.spyOn(drafts, "get"), before = gets();
    await outbox.remove(M);
    await ticks(flow);
    expect([read.mock.calls.length, gets() - before, view(model).draft]).toEqual([0, 0, ""]);
    turnsAndTakesItBack(model);
  });

  // The same where the chat turns while the departure's read of the stored draft is out: the model looks again, and ends it.
  it("aChatThatTurnsPositronWhileADeparturesStoredDraftIsReadEndsTheDeparture", async () => {
    const model = await queuedAndRead();
    const held = heldReads(), before = gets();
    await outbox.remove(M);
    await ticks(flow);
    expect(held.asked()).toBe(1);
    snapshots.set(TALK, turned());
    held.open();
    await settle();
    expect([gets() - before, view(model).draft]).toEqual([0, ""]);
    turnsAndTakesItBack(model);
  });

  // And where the chat turns while the page that judges is on its way: the page puts nothing back, and the message stays awaited.
  it("aChatThatTurnsPositronWhileTheJudgingPageIsOnItsWayIsPutNothingBackByThePage", async () => {
    const model = await queuedAndRead();
    const late = gate("GET", TALK_POST, page([]));
    const before = gets();
    await outbox.remove(M);
    await ticks(flow);
    expect(gets() - before).toBe(1);
    snapshots.set(TALK, turned());
    late.open();
    await settle();
    expect([view(model).positron, view(model).draft, view(model).line]).toEqual([false, "", null]);
    turnsAndTakesItBack(model);
  });

  // A model closed while the departure's read of the stored draft is out takes nothing back and writes nothing: the words
  // the other window moved stay in the stored draft, for the chat's next composer, and no write of a closed model's can
  // fall on what that composer has stored by then.
  it("aModelClosedWhileADeparturesStoredDraftIsReadTakesNothingBackAndWritesNothing", async () => {
    const { model, mine, other } = await twoWindows("Keep it greppable.");
    await clock.advance(601_000);
    await ticks(other);
    expect(await drafts.get(TALK)).toBe("Keep it greppable.");
    const held = heldReads();
    await ticks(mine);
    expect(held.asked()).toBe(1);
    const shown = view(model), written = vi.spyOn(drafts, "set");
    model.close();
    held.open();
    await settle();
    expect([view(model) === shown, written.mock.calls, await drafts.get(TALK)]).toEqual([true, [], "Keep it greppable."]);
  });

  // A message that waits anew is awaited no longer. It left the outbox while the store said nothing of it and hera's page
  // did not come, so it is awaited; its words then come back under its id, as from this window's own flow, and John sends
  // them again while hera is not heard. The page that comes after that judges no departure of a message that waits.
  it("aMessageQueuedAgainUnderItsIdIsJudgedByNoEarlierDeparture", async () => {
    const model = await queuedAndRead();
    await settled();                                                  // the first drawing has had its time (W7's Task 22)
    f.on("GET", TALK_POST, { fail: true });
    await outbox.remove(M);
    await ticks(flow);
    expect(await held(model)).toEqual(["", OFFLINE, null]);
    model.takeBack("Keep it greppable.", NOT_SENT, M);
    await model.send(tap(model));
    await ticks(flow);
    expect([view(model).draft, view(model).line, (await outbox.all()).map((entry) => entry.id)]).toEqual(["", QUEUED, [M]]);
    f.on("GET", TALK_POST, page([]));
    model.heardHera();
    await settle();
    expect([view(model).draft, view(model).line, (await outbox.all()).map((entry) => entry.id)]).toEqual(["", QUEUED, [M]]);
  });

  // A message queued again while an older reading still shows it in the outbox is followed from its enqueue: the reading
  // after it is no news, and tells the model nothing. Here a reading held back since before the message came back to its
  // composer shows it, with another chat's message; the model had let go of it by then. Sent again under its id, it is in
  // the outbox as that reading says, and its departure is seen.
  it("aMessageQueuedAgainWhileAnOlderReadingShowsItIsFollowedFromItsEnqueue", async () => {
    const slow = new Slow(db, DEVICE), slowFlow = await flowOver({ outbox: slow });
    offline = true;
    const model = await open(item("chat-discussion"), [], depsOver(slowFlow, slow));
    await settled();                                                  // the first drawing has had its time (W7's Task 22)
    model.typed("Keep it greppable.");
    await model.send(tap(model));
    expect([...slowFlow.waitingMessages.get()]).toEqual([M]);
    // Another chat's message joins the outbox, and a reading that has read both is held back.
    await slow.enqueueMessage(item("chat-handover"), { messageId: A, text: "And the cache size?", givenAt: "2026-11-07T22:20:05.000Z", holdMs: 3000,
      tap: tap(model)!, tried: false });
    let release: () => void = () => {};
    slow.held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const reading = slowFlow.refreshQueued();
    await settle();
    slow.held = null;
    // The message comes back to its composer under its id, out of the outbox; then the held reading tells of it still.
    await slow.remove(M);
    model.takeBack("Keep it greppable.", NOT_SENT, M);
    release();
    await reading;
    expect([[...slowFlow.waitingMessages.get()].sort(), view(model).draft]).toEqual([[A, M].sort(), "Keep it greppable."]);
    await model.send(tap(model));
    expect([view(model).draft, view(model).line, (await slow.all()).map((entry) => entry.id).sort()]).toEqual(["", QUEUED, [A, M].sort()]);
    // It leaves the outbox, and hera's page lists no such message: the departure is seen, and the words come back.
    await slow.remove(M);
    await ticks(slowFlow);
    expect([view(model).draft, view(model).line]).toEqual(["Keep it greppable.", NOT_SENT]);
  });

  // The residual round's E6: a page asked only to judge a departure joins the chat's list, as a message of the stream does,
  // and costs John no page he had read back to. The Swift tests' chat, read back: hera's newest page lists m-2 and m-3 and
  // says older ones remain, and the page before them, m-1 alone, is loaded too. One message waits in the outbox, which
  // hera takes at the next flush, this window's own, and lists from then on: the flush reads the outbox again, and that
  // reading shows the departure.
  const LISTED_AFTER = [message("m-2", 2), message("m-3", 3), taken("Keep it greppable.")];
  // The same once hera lists m-3 no longer: a page asked as the chat anew is the chat from its oldest message on, and m-3
  // goes under it; a page that only joins leaves m-3 where it stood. Either way the earlier page, m-1, stays, and `more`
  // with it (W7's Task 22, which turned what these cases told the two pages apart by).
  const LISTED_ANEW = [message("m-2", 2), taken("Keep it greppable.")];
  async function readBackAndQueued(): Promise<ChatModel> {
    f.on("GET", TALK_POST, (request) => (request.query.includes("before=") ? page([message("m-1", 1)], false) : page(LISTED_AFTER.slice(0, 2), true)));
    const model = await open(item("chat-discussion"), null);
    await model.loadEarlier();
    offline = true;
    model.typed("Keep it greppable.");
    await model.send(tap(model));
    await ticks(flow);
    expect([ids(model), view(model).more, (await outbox.all()).map((entry) => entry.id)]).toEqual([["m-1", "m-2", "m-3"], false, [M]]);
    offline = false;
    f.on("POST", TALK_POST, accepted(H, TALK, { message_id: M }));
    return model;
  }

  it("aPageAskedToJudgeADepartureJoinsTheListAndLeavesAnEarlierPageAsItIs", async () => {
    const model = await readBackAndQueued();
    f.on("GET", TALK_POST, page(LISTED_AFTER, true));
    const before = gets();
    await flow.flush();
    await ticks(flow);
    // One page was asked, and it joined: the earlier page's message stands, `more` is as it was, and the message is listed once.
    expect([posts().length, gets() - before, ids(model), view(model).more]).toEqual([1, 1, ["m-1", "m-2", "m-3", M], false]);
    // A page asked for any other reason is the chat anew: from its oldest message on the chat is the page, and the earlier page stays under it.
    f.on("GET", TALK_POST, page(LISTED_ANEW, true));
    model.changed({ messages: [], resynced: true });
    await settle();
    expect([gets() - before, ids(model), view(model).more]).toEqual([2, ["m-1", "m-2", M], false]);
  });

  // E6: a page asked for another reason while the judging page is on its way is asked anew, and is the chat: the judging
  // page joins, which leaves m-3, and the page after it is the chat from its oldest message on, under which m-3 goes.
  it("aPageAskedAnewWhileAJudgingPageIsOnItsWayReplacesTheList", async () => {
    const model = await readBackAndQueued();
    const pages = gate("GET", TALK_POST, page(LISTED_ANEW, true));
    const before = gets();
    await flow.flush();
    await ticks(flow);
    expect([gets() - before, ids(model)]).toEqual([1, ["m-1", "m-2", "m-3"]]);
    model.changed({ messages: [], resynced: true });
    pages.open();
    await settle();
    expect([gets() - before, ids(model), view(model).more]).toEqual([2, ["m-1", "m-2", M], false]);
  });

  // E6: a fetch that failed runs again once hera is heard, as what it was asked for: the judging page that did not come
  // joins when it comes, and a page asked anew that did not come is the chat from its oldest message on. hera is heard by
  // a change of the stream that names another chat, and by one that names this chat and brings nothing.
  for (const [how, heard] of [["heardHera", (model: ChatModel) => model.heardHera()], ["changed", (model: ChatModel) => model.changed(NOTHING)]] as const) {
    it("aJudgingPageThatDidNotComeJoinsWhenItIsReadAgain (" + how + ")", async () => {
      const model = await readBackAndQueued();
      f.on("GET", TALK_POST, { fail: true });
      const before = gets();
      await flow.flush();
      await ticks(flow);
      expect([gets() - before, ids(model), view(model).line]).toEqual([1, ["m-1", "m-2", "m-3"], OFFLINE]);
      f.on("GET", TALK_POST, page(LISTED_ANEW, true));
      heard(model);
      await settle();
      expect([gets() - before, ids(model), view(model).more, view(model).line]).toEqual([2, ["m-1", "m-2", "m-3", M], false, null]);
    });

    it("aPageAskedAnewThatDidNotComeReplacesWhenItIsReadAgain (" + how + ")", async () => {
      const model = await readBackAndQueued();
      f.on("GET", TALK_POST, { fail: true });
      const before = gets();
      model.changed({ messages: [], resynced: true });
      await settle();
      expect([gets() - before, ids(model), view(model).line]).toEqual([1, ["m-1", "m-2", "m-3"], OFFLINE]);
      f.on("GET", TALK_POST, page(LISTED_ANEW.slice(0, 1), true));
      heard(model);
      await settle();
      expect([gets() - before, ids(model), view(model).more, view(model).line]).toEqual([2, ["m-1", "m-2"], false, QUEUED]);
    });
  }

  // m15: a text put back while a message is on its way stands before the sent words, which then no longer begin the composer:
  // at hera's 202, and when the outbox takes the message, the sent text leaves as the whole lines it is, wherever it stands,
  // and what came back and what was typed since stay.
  it("aTextPutBackWhileAMessageIsOnItsWayStaysAndTheSentWordsLeave", async () => {
    const model = await open(item("chat-discussion"));
    // The sent text at the end, after a line feed.
    const first = gate("POST", TALK_POST, accepted(H, TALK));
    model.typed("Second thought.");
    const sending = model.send(tap(model));
    await posted(1);
    model.takeBack("Keep it greppable.", NOT_SENT, A);
    expect(view(model).draft).toBe("Keep it greppable.\nSecond thought.");
    first.open();
    await sending;
    expect([view(model).draft, view(model).line, view(model).bottom, sentBody(-1).text]).toEqual(["Keep it greppable.", NOT_SENT, { type: "send" },
      "Second thought."]);
    await settle();
    expect(await drafts.get(TALK)).toBe("Keep it greppable.");
    // Between two line feeds: a text came back before it, and John typed a line after it. Each text here came back into
    // a composer that held text, after which Send waits its time (W7): the clock is moved on before the next send.
    await settled();
    model.typed("");
    const second = gate("POST", TALK_POST, accepted(G, TALK));
    model.typed("Third thought.");
    const again = model.send(tap(model));
    await posted(2);
    model.takeBack("And small.", NOT_SENT, B);
    model.typed("And small.\nThird thought.\nAnd one more.");
    second.open();
    await again;
    expect([view(model).draft, view(model).line, sentBody(-1).text]).toEqual(["And small.\nAnd one more.", NOT_SENT, "Third thought."]);
    // Kept by the outbox, the same: the returned text stays, and goes again under the id it came back with.
    await settled();
    const lost = gate("POST", TALK_POST, { fail: true });
    model.typed("Fourth thought.");
    const keeping = model.send(tap(model));
    await posted(3);
    model.takeBack("Came back.", NOT_SENT, JOHNS);
    lost.open();
    await keeping;
    expect([view(model).draft, (await outbox.all()).map((entry) => entry.text)]).toEqual(["Came back.", ["Fourth thought."]]);
    // Words that stand as no whole line of the composer are left where they are, as before.
    await settled();
    model.typed("");
    const fourth = gate("POST", TALK_POST, accepted(H2, TALK));
    model.typed("Done?");
    const last = model.send(tap(model));
    await posted(4);
    model.typed("Is it Done? Or not.\nDone? Maybe");
    fourth.open();
    await last;
    expect(view(model).draft).toBe("Is it Done? Or not.\nDone? Maybe");
    // The rules' order (the residual round's E11): the sent words as a whole line at the end go before the same words at
    // the head of a longer line are looked for, so that a whole line leaves and no line is cut.
    await settled();
    model.typed("");
    const fifth = gate("POST", TALK_POST, accepted(H3, TALK));
    model.typed("a");
    const cut = model.send(tap(model));
    await posted(5);
    model.typed("ab\na");
    fifth.open();
    await cut;
    expect(view(model).draft).toBe("ab");
  });

  // m17: a chip's word that stays with John is kept under its id, and the line says `Not sent \u00B7 Send`: the word goes
  // before what he typed meanwhile, as every text that comes back does, so that the composer shows what the line speaks of.
  it("aChipsWordThatStaysWithJohnGoesBeforeWhatHeTypedMeanwhile", async () => {
    const model = await open(item("chat-handover", { positron: true }), rawMessagesOf(CHAT));
    await settled();
    const lost = gate("POST", POST, { fail: true });
    const chip = model.sendQuickReply("Yes", tap(model));
    await posted(1);
    model.typed("typed since");
    lost.open();
    await chip;
    expect(view(model)).toMatchObject({ draft: "Yes\ntyped since", line: NOT_SENT, bottom: { type: "send" } });
    // The word alone, sent by hand, goes under the id it kept, once Send has waited its time after the join (W7).
    model.typed("Yes");
    f.on("POST", POST, accepted(H, CHAT));
    await settled();
    await model.send(tap(model));
    expect([sentBodies().map((body) => body.message_id), view(model).draft]).toEqual([[M, M], ""]);
    await settle();
    expect(await recordsOf("drafts")).toEqual([]);
  });

  it("aMessageThisWindowsOwnFlowHandedBackIsNotPutBackTwice", async () => {
    const { model, mine, other } = await twoWindows("Keep it greppable.");
    model.typed("next thought");
    await clock.advance(601_000);
    // This window ticks first: its own flow hands the message to the open composer, with its id.
    await ticks(mine);
    expect(await held(model)).toEqual(["Keep it greppable.\nnext thought", NOT_SENT, "Keep it greppable.\nnext thought"]);
    await ticks(other);
    await ticks(mine);
    // hera is heard, and a page that lists no such message lands: nothing more comes back.
    offline = false;
    const asked = f.requests.length;
    model.changed({ messages: [], resynced: true });
    await settle();
    expect(f.requests.slice(asked).map((request) => request.method)).toEqual(["GET"]);
    expect(await held(model)).toEqual(["Keep it greppable.\nnext thought", NOT_SENT, "Keep it greppable.\nnext thought"]);
  });

  // W7's Task 21 (the plan's decision 9, built by default, pending John's Q31): the browser's channel between the two
  // windows. The window in which John undoes a message tells the others, by the chat's id and the message's, and for a
  // personal chat whose stored draft took the words, by the words too: the one message of the channel that holds text.
  // The window whose composer of the chat is open puts them before what it holds, and its own write is the stored draft.

  // A tab's port whose listeners hear what was posted only once `arrive` is called, where `late`: a message that reaches
  // a busy page after a key of John's. Where not `late` it is the port as it is.
  function heldBack(port: ChannelPort, late: boolean): { port: ChannelPort; arrive: () => void } {
    const waiting: (() => void)[] = [];
    let arrived = !late;
    return {
      port: {
        post: (message) => port.post(message),
        subscribe: (listener) => port.subscribe((message) => {
          if (arrived) listener(message);
          else waiting.push(() => listener(message));
        }),
      },
      arrive: () => {
        arrived = true;
        for (const deliver of waiting.splice(0)) deliver();
      },
    };
  }

  // `twoWindows`, each flow with a port of its own on the one channel, this window's a `late` one where the case says so;
  // `told` is every message a third tab hears on it, and `tab` that third tab's port.
  interface Told extends Windows { told: JsonValue[]; tab: ChannelPort; arrive: () => void }
  async function onOneChannel(text: string, late: boolean = false): Promise<Told> {
    const channel = new TestChannel(), told: JsonValue[] = [], tab = channel.port();
    tab.subscribe((message) => told.push(message));
    const own = heldBack(channel.port(), late);
    return { ...(await twoWindows(text, { mine: own.port, other: channel.port() })), told, tab, arrive: own.arrive };
  }

  // hera takes the queued message at the other window's flush, under the hold H, and drops that hold at John's Undo there.
  function heraTakesAndDrops(): void {
    offline = false;
    f.on("POST", TALK_POST, accepted(H, TALK, { message_id: M }));
    f.on("DELETE", holdOf(H), cancelled(H, TALK));
  }

  // The words go again from this composer under a new id, A, and never under M, which hera has bound: Send has waited
  // its time where the words were joined to what the composer held (the fix wave's W7).
  async function goesAgainUnderANewId(model: ChatModel, text: string): Promise<void> {
    model.typed(text);
    await settled();
    f.on("POST", TALK_POST, accepted(G, TALK));
    await model.send(tap(model));
    expect([sentBodies().map((body) => body.message_id), sentBody(-1).text]).toEqual([[M, A], text]);
  }

  it("anUndoInTheOtherWindowReachesTheOpenComposer", async () => {
    nextIds = [M, A];
    const { model, mine, other, told, tab } = await onOneChannel("Keep it greppable.");
    heraTakesAndDrops();
    f.on("GET", TALK_POST, page([taken("Keep it greppable.")]));
    await other.flush();
    await settle();
    // This window reads the departure, and hera's page lists the message in its hold: nothing comes back, and nothing was told.
    await ticks(mine);
    expect([await held(model), ids(model), told]).toEqual([["", null, null], [M], []]);
    model.typed("next thought");
    await settle();
    // John undoes it in the other window, which has no composer of the chat: its flow writes the words to the stored
    // draft and tells the channel, and the composer John left open here has them at once, before what it held.
    expect(await other.undo()).toEqual({ type: "undone" });
    await settle();
    expect(told).toEqual([{ t: "undone", chat: TALK, message: M, text: "Keep it greppable." }]);
    expect(await held(model)).toEqual(["Keep it greppable.\nnext thought", null, "Keep it greppable.\nnext thought"]);
    // His next keys here, in the words that came back, keep them in both.
    const edited = "Keep it greppable, please.\nnext thought";
    model.typed(edited);
    await settle();
    expect(await held(model)).toEqual([edited, null, edited]);
    // The same Undo told a second time brings its words no second time, though he has changed them since.
    tab.post({ t: "undone", chat: TALK, message: M, text: "Keep it greppable." });
    await settle();
    expect(await held(model)).toEqual([edited, null, edited]);
    // The stream brings hera's copy as undone: it leaves the list, and nothing of the composer changes.
    incoming(model, { ...undone("Keep it greppable."), rev: 2 });
    expect([await held(model), ids(model)]).toEqual([[edited, null, edited], []]);
    await goesAgainUnderANewId(model, "Keep it greppable.");
  });

  // The plan's Review Focus 2, and the race that only the channel closes: the other window's flow wrote the undone words
  // to the stored draft, and John's key here, typed before this window read the departure, wrote the composer over them.
  // No store holds the words by then, and hera lists the id as undone: without the telling nothing would come back.
  it("aKeyTypedBeforeTheDepartureWasReadLosesNothing", async () => {
    nextIds = [M, A];
    const { model, mine, other, arrive } = await onOneChannel("Keep it greppable.", true);
    heraTakesAndDrops();
    await other.flush();
    await settle();
    expect(await other.undo()).toEqual({ type: "undone" });
    await settle();
    expect([await drafts.get(TALK), view(model).draft, view(model).line]).toEqual(["Keep it greppable.", "", QUEUED]);
    // The key first: the composer's own write falls on the stored draft.
    model.typed("n");
    await settle();
    expect(await held(model)).toEqual(["n", QUEUED, "n"]);
    // Then the message: the composer holds the undone words before the key's, and so does the store. The message waits
    // no longer, and its line goes.
    arrive();
    await settle();
    expect(await held(model)).toEqual(["Keep it greppable.\nn", null, "Keep it greppable.\nn"]);
    // This window reads the departure only now. The message is this model's to follow no longer: no store is read for
    // it, hera is asked nothing, and nothing comes back a second time.
    const read = vi.spyOn(drafts, "get"), asked = gets();
    await ticks(mine);
    expect([read.mock.calls.length, gets() - asked]).toEqual([0, 0]);
    read.mockRestore();
    expect([await held(model), ids(model)]).toEqual([["Keep it greppable.\nn", null, "Keep it greppable.\nn"], []]);
    await goesAgainUnderANewId(model, "Keep it greppable.");
  });

  // C1.6: the one message of the channel that holds text is a personal chat's. A Positron chat's Undo is told by the two
  // ids alone, and its words go into the flow's own memory, for the chat's next composer, either way: where no screen
  // draws the chat (J47, Task 20), and where the chat turned Positron after its message was queued, so that whoever puts
  // the text back still takes it for one a draft may keep (the whole-branch review's C22; W7's fix wave, Task 52).
  it("noWordOfAPositronChatIsPostedOnTheChannel", async () => {
    const locks = new TestLocks(), channel = new TestChannel(), told: JsonValue[] = [];
    channel.port().subscribe((message) => told.push(message));
    const mine = await flowOver({ locks, channel: channel.port() });
    const other = await flowOver({ locks, channel: channel.port(), outbox: new Outbox(db, DEVICE), drafts: new DraftStore(db) });
    // The chat is open in both windows. John sends in this one, leaves the chat, and undoes the message.
    const chat = item("chat-discussion", { positron: true });
    const sent = await open(chat, [], depsOver(mine, outbox)), watching = await open(chat, [], depsOver(other, outbox));
    f.on("POST", TALK_POST, accepted(H, TALK));
    f.on("DELETE", holdOf(H), cancelled(H, TALK));
    sent.typed("Retry the shard on gpu-7.");
    await sent.send(tap(sent));
    sent.undrawn();
    expect(await mine.undo()).toEqual({ type: "undone" });
    await settle();
    expect(told).toEqual([{ t: "undone", chat: TALK, message: M }]);
    // The words stay in the memory of the window that undid, and the other window's open composer is handed none.
    expect([view(watching).draft, view(watching).line, await recordsOf("drafts")]).toEqual(["", null, []]);
    expect(mine.takeTextsBack(TALK)).toEqual([{ text: "Retry the shard on gpu-7.", id: null }]);
    // A chat the session holds as Positron by the time its message's Undo puts the text back, though the caller could
    // store it: the same two ids, and no word. The words are kept as the first were, in the memory of the window that
    // put them back, handed out once, and no store holds them.
    snapshots.set(CHAT, withheldForm(item("chat-handover", { positron: true })));
    await other.putTextBack("Skip lane seven.", CHAT, null, true, A);
    await settle();
    expect(told).toEqual([{ t: "undone", chat: TALK, message: M }, { t: "undone", chat: CHAT, message: A }]);
    expect(JSON.stringify(told)).not.toMatch(/Retry|shard|gpu|Skip|lane|seven/);
    expect([other.takeTextsBack(CHAT), other.takeTextsBack(CHAT), mine.takeTextsBack(CHAT)]).toEqual([[{ text: "Skip lane seven.", id: null }], [], []]);
    expect(await recordsOf("drafts")).toEqual([]);
    // A personal chat's model that no screen draws tells its own Undo with the words (C23, the next test). One whose chat
    // turned Positron inside the hold, before anyone told the model so, tells the two ids alone: it is no composer for
    // that Undo, and the words are the flow's to keep, in memory.
    nextIds = [B];
    f.on("GET", PROSE_POST, page([]));
    f.on("POST", PROSE_POST, accepted(G, PROSE));
    f.on("DELETE", holdOf(G), cancelled(G, PROSE));
    const turning = await open(item("prose-chat"), null, depsOver(mine, outbox));
    turning.typed("Keep the gpu-7 shard.");
    await turning.send(tap(turning));
    turning.undrawn();
    await settle();
    snapshots.set(PROSE, withheldForm(item("prose-chat", { positron: true, rev: 2 })));
    expect(await mine.undo()).toEqual({ type: "undone" });
    await settle();
    expect(told.at(-1)).toEqual({ t: "undone", chat: PROSE, message: B });
    expect(JSON.stringify(told)).not.toMatch(/Retry|shard|gpu|Skip|lane|seven|Keep/);
    expect([view(turning).draft, mine.takeTextsBack(PROSE), await recordsOf("drafts")]).toEqual(["", [{ text: "Keep the gpu-7 shard.", id: null }], []]);
  });

  // The whole-branch review's C23 (W7's fix wave, Task 52): the plan's decision 9 for the ordinary Undo, the one pressed
  // on the stream's strip. John sends a message in a personal chat, leaves the chat inside the hold, and undoes it: the
  // model that sent it, kept for that hold with no screen drawing it, takes the words into its own composer and so into
  // the stored draft, and through no `putTextBack`. The other window has the chat open, and its composer's next write
  // would replace that stored draft: so this Undo is told on the channel too, with the words, and the composer John left
  // open there has them at once, before what it holds, once.
  it("anUndoIntoAPersonalChatsUndrawnModelIsToldToTheOtherWindows", async () => {
    nextIds = [M, A];
    const locks = new TestLocks(), channel = new TestChannel(), told: JsonValue[] = [];
    channel.port().subscribe((message) => told.push(message));
    const mine = await flowOver({ locks, channel: channel.port() });
    const other = await flowOver({ locks, channel: channel.port(), outbox: new Outbox(db, DEVICE), drafts: new DraftStore(db) });
    // The chat is open in both windows. John sends in this one, and has half a thought typed in the other.
    const chat = item("chat-discussion");
    const sent = await open(chat, [], depsOver(mine, outbox)), watching = await open(chat, [], depsOver(other, outbox));
    f.on("POST", TALK_POST, inTurn(accepted(H, TALK), accepted(G, TALK)));
    f.on("DELETE", holdOf(H), cancelled(H, TALK));
    f.on("DELETE", holdOf(G), cancelled(G, TALK));
    sent.typed("Keep it greppable.");
    await sent.send(tap(sent));
    await settle();
    watching.typed("next thought");
    await settle();
    expect([view(sent).draft, await held(watching), told]).toEqual(["", ["next thought", null, "next thought"], []]);
    // He leaves the chat in this window, and undoes the message on the stream's strip: the model no screen draws has
    // the words, the channel carries them, and the other window's composer and the stored draft hold them once.
    sent.undrawn();
    expect(await mine.undo()).toEqual({ type: "undone" });
    await settle();
    expect(told).toEqual([{ t: "undone", chat: TALK, message: M, text: "Keep it greppable." }]);
    expect(view(sent).draft).toBe("Keep it greppable.");
    expect(await held(watching)).toEqual(["Keep it greppable.\nnext thought", null, "Keep it greppable.\nnext thought"]);
    // His next key there keeps them, and the same Undo told a second time brings them no second time.
    const edited = "Keep it greppable, please.\nnext thought";
    watching.typed(edited);
    await settle();
    channel.port().post({ t: "undone", chat: TALK, message: M, text: "Keep it greppable." });
    await settle();
    expect(await held(watching)).toEqual([edited, null, edited]);

    // A model that a screen draws tells nothing of its Undo: the words are in the composer John looks at.
    const toldSoFar = [...told];
    sent.drawnAnew();
    sent.typed("Size least.");
    await settled();
    await sent.send(tap(sent));
    expect(sentBodies().map((body) => body.message_id)).toEqual([M, A]);
    expect(await mine.undo()).toEqual({ type: "undone" });
    await settle();
    expect([view(sent).draft, told]).toEqual(["Size least.", toldSoFar]);
  });

  // W3's A3. Two messages of this window's wait in the outbox, and the other window moves both to the stored draft at
  // their expiry, between two of this window's readings. Judged one by one, neither is the stored draft's text before
  // what the composer holds, and both would wait for hera's page, which at an expiry usually does not come. Judged
  // together against one read of the stored draft, both come back, as the stored draft has them, each under its id.
  async function twoQueued(ports: { mine?: ChannelPort; other?: ChannelPort } = {}): Promise<Windows> {
    nextIds = [M, A];
    const windows = await twoWindows("Keep it greppable.", ports);
    // A second later, so that the outbox lists the two in the order John wrote them.
    await clock.advance(1000);
    windows.model.typed("And the cache size?");
    await windows.model.send(tap(windows.model));
    expect([view(windows.model).draft, view(windows.model).line, (await outbox.all()).map((entry) => entry.id)]).toEqual(["", QUEUED, [M, A]]);
    return windows;
  }

  it("twoMessagesMovedBetweenTwoReadingsBothComeBack", async () => {
    const channel = new TestChannel();
    const { model, mine, other } = await twoQueued({ mine: channel.port(), other: channel.port() });
    model.typed("next thought");
    await settle();
    f.on("GET", TALK_POST, { fail: true });
    await clock.advance(601_000);
    await ticks(other);
    const moved = "And the cache size?\nKeep it greppable.\nnext thought";
    expect([await outbox.all(), await drafts.get(TALK), view(model).draft]).toEqual([[], moved, "next thought"]);
    const read = vi.spyOn(drafts, "get");
    await ticks(mine);
    expect(read.mock.calls).toHaveLength(1);
    read.mockRestore();
    // hera's page did not come, and both stand in the composer all the same, as the other window put them.
    expect(await held(model)).toEqual([moved, OFFLINE, moved]);
    // John's next key keeps both in both.
    model.typed(moved + ".");
    await settle();
    expect(await held(model)).toEqual([moved + ".", OFFLINE, moved + "."]);
    // hera answers again and lists neither: each pair stays, and each text goes again under the id it was queued under.
    offline = false;
    f.on("GET", TALK_POST, page([]));
    model.heardHera();
    await settle();
    expect(await held(model)).toEqual([moved + ".", NOT_SENT, moved + "."]);
    // The words were joined to what the composer held, so Send has waited its time (the fix wave's W7).
    await settled();
    f.on("POST", TALK_POST, inTurn(accepted(H, TALK), accepted(G, TALK)));
    model.typed("And the cache size?");
    await model.send(tap(model));
    model.typed("Keep it greppable.");
    await model.send(tap(model));
    expect(sentBodies().map((body) => [body.message_id, body.text])).toEqual([[A, "And the cache size?"], [M, "Keep it greppable."]]);
  });

  // The same two, where the composer had read the stored draft before the departure was read, as its screen does when the
  // page may show text again: both stand at its head, one after the other, and neither is put back a second time.
  it("twoMovedMessagesTheComposerAlreadyHoldsArePutBackNoSecondTime", async () => {
    const { model, mine, other } = await twoQueued();
    f.on("GET", TALK_POST, { fail: true });
    await clock.advance(601_000);
    await ticks(other);
    const moved = "And the cache size?\nKeep it greppable.";
    await model.load();
    expect(await held(model)).toEqual([moved, OFFLINE, moved]);
    const written = vi.spyOn(drafts, "set");
    await ticks(mine);
    offline = false;
    f.on("GET", TALK_POST, page([]));
    model.heardHera();
    await settle();
    expect([await held(model), written.mock.calls]).toEqual([[moved, NOT_SENT, moved], []]);
    written.mockRestore();
    f.on("POST", TALK_POST, accepted(H, TALK));
    model.typed("Keep it greppable.");
    await model.send(tap(model));
    expect([posts().length, sentBody(-1).message_id]).toEqual([1, M]);
  });

  // The line `Not sent` goes with an undone message's pair only where no other text is kept under an id (the fix wave's
  // re-review): another text's line is still true of words John sees. Here the other window's message never reaches this
  // one in time, so the words come back by the stored draft, kept at their departure, and hera's page lets the pair go.
  it("lettingAnUndonePairGoKeepsTheLineOfAnotherKeptText", async () => {
    nextIds = [M, A];
    const { model, mine, other, arrive } = await onOneChannel("Keep it greppable.", true);
    heraTakesAndDrops();
    await other.flush();
    await settle();
    expect(await other.undo()).toEqual({ type: "undone" });
    await settle();
    const late = gate("GET", TALK_POST, page([undone("Keep it greppable.")]));
    await ticks(mine);
    expect(await held(model)).toEqual(["Keep it greppable.", NOT_SENT, "Keep it greppable."]);
    // Another text comes back to the composer under an id of its own, as this window's flow hands one back.
    model.takeBack("And the cache size?", NOT_SENT, B);
    const both = "And the cache size?\nKeep it greppable.";
    expect([view(model).draft, view(model).line]).toEqual([both, NOT_SENT]);
    // hera lists the first as undone: its pair goes, and the line stays, the other text being kept still.
    late.open();
    await settle();
    expect([await held(model), ids(model)]).toEqual([[both, NOT_SENT, both], []]);
    // The other window's telling arrives at last, of words this composer has already: nothing comes back twice.
    arrive();
    await settle();
    expect(await held(model)).toEqual([both, NOT_SENT, both]);
    // The other text goes under the id it is kept by, and the undone words under a new one.
    await settled();
    f.on("POST", TALK_POST, inTurn(accepted(G, TALK), accepted(H2, TALK)));
    model.typed("And the cache size?");
    await model.send(tap(model));
    model.typed("Keep it greppable.");
    await model.send(tap(model));
    expect(sentBodies().map((body) => body.message_id)).toEqual([M, B, A]);
  });

  // Where the words came back by the stored draft first and the telling arrives while their pair is still kept, the
  // telling lets the pair go, as hera's list would: the words stand once, with no id and no line.
  it("anUndoToldOfWordsTheComposerTookFromTheStoredDraftLetsTheirPairGo", async () => {
    nextIds = [M, A];
    const { model, mine, other, arrive } = await onOneChannel("Keep it greppable.", true);
    heraTakesAndDrops();
    await other.flush();
    await settle();
    expect(await other.undo()).toEqual({ type: "undone" });
    await settle();
    const late = gate("GET", TALK_POST, page([undone("Keep it greppable.")]));
    await ticks(mine);
    expect(await held(model)).toEqual(["Keep it greppable.", NOT_SENT, "Keep it greppable."]);
    arrive();
    await settle();
    expect(await held(model)).toEqual(["Keep it greppable.", null, "Keep it greppable."]);
    late.open();
    await settle();
    expect([await held(model), ids(model)]).toEqual([["Keep it greppable.", null, "Keep it greppable."], []]);
    await goesAgainUnderANewId(model, "Keep it greppable.");
  });

  // And where the composer read the stored draft itself before the telling arrived, as its screen does when the page may
  // show text again: the words stand at its head with no id, and the telling puts them there no second time.
  it("anUndoToldOfWordsTheComposerReadFromTheStoredDraftPutsNothingBackTwice", async () => {
    nextIds = [M, A];
    const { model, mine, other, arrive } = await onOneChannel("Keep it greppable.", true);
    heraTakesAndDrops();
    await other.flush();
    await settle();
    expect(await other.undo()).toEqual({ type: "undone" });
    await settle();
    await model.load();
    expect(await held(model)).toEqual(["Keep it greppable.", QUEUED, "Keep it greppable."]);
    arrive();
    await settle();
    expect(await held(model)).toEqual(["Keep it greppable.", null, "Keep it greppable."]);
    await ticks(mine);
    expect(await held(model)).toEqual(["Keep it greppable.", null, "Keep it greppable."]);
    await goesAgainUnderANewId(model, "Keep it greppable.");
  });

  // W7's Task 53 (Task 21's two minors, left for the fix wave). First: the page that judges the awaited messages judges
  // them together, as a departure's one read of the stored draft does (`standingAtHead`). Two of this window's left the
  // outbox while the store said nothing of them, John's key having written the composer over the stored draft, and hera's
  // page did not come: both are awaited. He then typed both again, one under the other, with more under them. Judged one
  // by one, the first was kept at the head and the second, which stands under it, was put back before both: its words
  // twice. Judged together, each is kept under its id where it stands, nothing is put back, and nothing is written.
  it("twoAwaitedMessagesThatStandAtTheComposersHeadWhenThePageLandsAreBothKept", async () => {
    const { model, mine, other } = await twoQueued();
    await clock.advance(601_000);
    await ticks(other);
    model.typed("n");
    await settle();
    f.on("GET", TALK_POST, { fail: true });
    await ticks(mine);
    expect(await held(model)).toEqual(["n", OFFLINE, "n"]);
    const both = "Keep it greppable.\nAnd the cache size?\nand more";
    model.typed(both);
    await settle();
    expect(await held(model)).toEqual([both, OFFLINE, both]);
    const written = vi.spyOn(drafts, "set");
    offline = false;
    f.on("GET", TALK_POST, page([]));
    model.heardHera();
    await settle();
    expect([await held(model), written.mock.calls]).toEqual([[both, NOT_SENT, both], []]);
    written.mockRestore();
    // Each text goes again under the id it was queued under.
    await settled();
    f.on("POST", TALK_POST, inTurn(accepted(H, TALK), accepted(G, TALK)));
    model.typed("Keep it greppable.");
    await model.send(tap(model));
    model.typed("And the cache size?");
    await model.send(tap(model));
    expect(sentBodies().map((body) => [body.message_id, body.text])).toEqual([[M, "Keep it greppable."], [A, "And the cache size?"]]);
  });

  // Second: a telling that lands while the model's first read of the stored draft is under way. The other window's flow
  // wrote the undone words before what the store held, and tells of them; the composer, empty still, takes them from the
  // telling, and the read then ends on a stored draft that begins with the same words. They are the same words: the
  // stored draft's rest is joined under what the composer holds, and the words stand once, in the composer and in the
  // store. What John typed in that moment stays between them; and a stored draft that does not begin with the told words
  // is joined whole, as before.
  it("aTellingDuringTheFirstReadOfTheStoredDraftLeavesItsWordsOnce", async () => {
    const cases: [string, string | null, string][] = [
      ["Keep it greppable.\nan earlier thought", null, "Keep it greppable.\nan earlier thought"],
      ["Keep it greppable.\nan earlier thought", "half a thought", "Keep it greppable.\nhalf a thought\nan earlier thought"],
      ["Keep it greppable.", null, "Keep it greppable."],
      ["an earlier thought", null, "Keep it greppable.\nan earlier thought"],
    ];
    for (const [stored, typed, both] of cases) {
      await drafts.set(TALK, stored, { positron: false });
      const reads = heldReads();
      f.on("GET", TALK_POST, page([]));
      const model = new ChatModel(item("chat-discussion"), deps);
      const loading = model.load();
      await until(() => reads.asked() === 1);
      if (typed !== null) model.typed(typed);
      model.undoneElsewhere(B, "Keep it greppable.");
      expect(view(model).draft, stored).toBe(typed === null ? "Keep it greppable." : "Keep it greppable.\n" + typed);
      reads.open();
      await loading;
      await settle();
      vi.restoreAllMocks();
      expect(await held(model), stored + " | " + String(typed)).toEqual([both, null, both]);
      model.close();
    }
  });

  // The channel is every tab's, for whatever the tabs tell each other: a message of any other shape, and one of another
  // chat, is no telling to this composer. And the two ids alone bring no word: a pair kept under that id goes, hera
  // having bound it, and the words under it stay.
  it("aMessageOfAnotherShapeOrAnotherChatTellsTheComposerNothing", async () => {
    nextIds = [A];
    const channel = new TestChannel(), tab = channel.port();
    const model = await open(item("chat-discussion"), [], depsOver(await flowOver({ channel: channel.port() }), outbox));
    await settled();                                                  // the first drawing has had its time (W7's Task 22)
    model.takeBack("Keep it greppable.", NOT_SENT, M);
    await settle();
    const others: JsonValue[] = [null, "undone", ["undone", TALK, M], { t: "settings" }, { t: "undone" }, { t: "undone", chat: TALK },
      { t: "undone", message: M, text: "No chat." }, { t: "undone", chat: TALK, message: 7, text: "No id." }, { t: "undone", chat: TALK, message: B, text: 7 },
      { t: "undone", chat: TALK, message: B, text: null }, { t: "undo", chat: TALK, message: B, text: "Another word." },
      { t: "undone", chat: CHAT, message: B, text: "Another chat's." }];
    for (const message of others) tab.post(message);
    await settle();
    expect(await held(model)).toEqual(["Keep it greppable.", NOT_SENT, "Keep it greppable."]);
    tab.post({ t: "undone", chat: TALK, message: M });
    await settle();
    expect(await held(model)).toEqual(["Keep it greppable.", NOT_SENT, "Keep it greppable."]);
    f.on("POST", TALK_POST, accepted(H, TALK));
    await model.send(tap(model));
    expect([posts().length, sentBody(-1).message_id]).toEqual([1, A]);
    // A closed flow hears nothing more, and a closed model is told nothing.
    const closing = await flowOver({ channel: channel.port() });
    const closed = await open(item("chat-discussion"), [], depsOver(closing, outbox));
    closing.close();
    tab.post({ t: "undone", chat: TALK, message: B, text: "After the close." });
    await settle();
    expect(view(closed).draft).toBe("");
  });
});

// The cases of the fix wave's second slice (its rulings W7 and W8): what else
// is a move of the chat's bottom, after which its controls that start a write
// wait a settle time, so that no press lands on a control, or names a
// question, other than the one John saw when he began it.
describe("the fix wave's cases: what moves the chat's bottom", () => {
  // The Swift tests' chat, whose own chips are hera's Yes and No, listing one question of the agent's; and its bottom has had its time.
  async function asked(): Promise<ChatModel> {
    const chat = item("chat-discussion");
    expect(chat.chat!.quick_replies).toContain("Yes");
    const model = await open(chat, [message("m-2004", 4, { text: "Shall I delete the temp files?" })]);
    await settled();
    expect([view(model).waits, view(model).quickReplies]).toEqual([false, chat.chat!.quick_replies]);
    return model;
  }

  // W8: a chip answers the newest agent message's question, and its tap names that message (the design, 7.7). One that joins
  // changes what a chip acts on, though the chips' words stay: the bottom moved, and a chip waits before it names it.
  it("aNewAgentMessageMovesTheBottomAndAChipWaits", async () => {
    f.on("POST", TALK_POST, accepted(H, TALK));
    const model = await asked();
    const drawn = drawnOf(model);
    expect(drawn.takeAtTap()?.shown_message_id).toBe("m-2004");
    // A second question joins 100 ms before the tap, under the same chips; the list draws and commits it.
    incoming(model, message("m-2005", 5, { text: "Shall I force-push to main?" }));
    expect([ids(model).at(-1), view(model).quickReplies.includes("Yes"), view(model).waits]).toEqual(["m-2005", true, true]);
    // The session said it, by no act of his: the wait is the rest time (J139), and a chip at the settle time's end is inside it still.
    expect(model.still.until).toBe(clock.now() + REST_MS);
    drawn.commit(view(model).entries, view(model).listed);
    await clock.advance(100);
    await model.sendQuickReply("Yes", drawn.takeAtTap());
    expect(posts(), "a chip inside the wait names no question John has not read").toHaveLength(0);
    await clock.advance(SETTLE_MS - 100);
    expect(view(model).waits).toBe(true);
    await model.sendQuickReply("Yes", drawn.takeAtTap());
    expect(posts(), "nor does one at the settle time's end, which is his own act's time").toHaveLength(0);
    await clock.advance(REST_MS - SETTLE_MS - 1);
    expect(view(model).waits).toBe(true);
    await clock.advance(1);
    expect(view(model).waits).toBe(false);
    await model.sendQuickReply("Yes", drawn.takeAtTap());
    expect([posts().length, sentBody(-1).text, sentBody(-1).shown_message_id]).toEqual([1, "Yes", "m-2005"]);
  });

  // W8: only another newest agent message is such a move. The same message under a newer `rev`, a message of John's, and an
  // older message of the agent's each leave what a chip names as it was.
  it("aNewRevOfTheNewestMessageOrAMessageOfJohnsMovesNothing", async () => {
    f.on("POST", TALK_POST, accepted(H, TALK));
    const model = await asked();
    const until = model.still.until;
    incoming(model, message("m-2004", 4, { text: "Shall I delete the temp files now?", rev: 2 }));
    expect([listedMessage(model, "m-2004")?.text, view(model).waits]).toEqual(["Shall I delete the temp files now?", false]);
    incoming(model, message(A, 5, { at: "2026-11-07T22:20:05.000Z", from: "john", via: "app", text: "One moment.", delivery: delivery("sent", "Sent") }));
    expect([ids(model).at(-1), view(model).waits]).toEqual([A, false]);
    incoming(model, message("m-2003", 3, { at: time(1), text: "Reading the tree." }));
    expect([ids(model), view(model).waits]).toEqual([["m-2003", "m-2004", A], false]);
    expect(model.still.until).toBe(until);
    await model.sendQuickReply("Yes", tap(model));
    expect([posts().length, sentBody(-1).shown_message_id]).toEqual([1, "m-2004"]);
  });

  // The plan's chat, listed and settled, with `typed` in its composer as John's own typing.
  async function writing(typed: string): Promise<ChatModel> {
    const model = await open(item("chat-handover"), rawMessagesOf(CHAT));
    await settled();
    model.typed(typed);
    expect(view(model)).toMatchObject({ draft: typed, bottom: { type: "send" }, waits: false, sendWaits: false });
    return model;
  }

  // W7: a text that comes back into a composer that holds text changes nothing of what stands under the composer, but the
  // composer grows by its lines and every pinned panel rises with it: the bottom moved. And Send would send the joined
  // text, words John has not seen come back, under a new id: Send waits a settle time of its own.
  it("aTextPutBackIntoAComposerThatHoldsTextMovesTheBottomAndHoldsSend", async () => {
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    f.on("POST", "/v1/chats/" + CHAT + "/done", accepted(G, CHAT, { op: "done" }));
    const model = await writing("yes, go on");
    model.takeBack("one\ntwo\nthree", NOT_SENT, A);
    expect(view(model)).toMatchObject({ draft: "one\ntwo\nthree\nyes, go on", bottom: { type: "send" }, line: NOT_SENT, waits: true, sendWaits: true });
    expect(model.still.until).toBe(clock.now() + SETTLE_MS);
    await model.send(tap(model));
    expect(await model.sendThenNext(tap(model))).toBe(false);
    await model.leave();
    expect(posts(), "neither Send nor a control of the bottom takes a press inside the wait").toHaveLength(0);
    await clock.advance(SETTLE_MS - 1);
    await model.send(tap(model));
    expect([posts().length, view(model).sendWaits]).toEqual([0, true]);
    // The time is over by itself: the view says so, and Send sends, once.
    await clock.advance(1);
    expect(view(model)).toMatchObject({ waits: false, sendWaits: false });
    await model.send(tap(model));
    expect([posts().length, sentBody(-1).text]).toEqual([1, "one\ntwo\nthree\nyes, go on"]);
  });

  // The residual round's E8 (W7, first half): the composer's rows alone move the bottom. hera lists a kept message whose
  // text stands at the head of a composer that holds more: its lines leave, neither a join nor a send, the control under
  // the composer stays Send, and every panel pinned over the composer drops by three rows.
  it("aKeptTextThatHeraListsLeavesTheComposerAndMovesTheBottom", async () => {
    const model = await open(item("chat-handover"), rawMessagesOf(CHAT));
    await settled();
    model.takeBack("one\ntwo\nthree", NOT_SENT, A);
    await settled();
    model.typed("one\ntwo\nthree\nmine");
    expect(view(model)).toMatchObject({ draft: "one\ntwo\nthree\nmine", bottom: { type: "send" }, waits: false, sendWaits: false });
    const before = model.still.until;
    await clock.advance(1000);
    incoming(model, message(A, 2010, { chat: CHAT, at: "2026-11-07T22:20:05.000Z", from: "john", via: "app", text: "one\ntwo\nthree",
      delivery: delivery("sent", "Sent") }));
    expect(view(model)).toMatchObject({ draft: "mine", bottom: { type: "send" }, line: null });
    // hera listed the message at a time of her own: the rest time (J139).
    expect([view(model).waits, model.still.until, view(model).sendWaits], "three rows left the composer: the bottom moved, and Send is not held")
      .toEqual([true, clock.now() + REST_MS, false]);
    expect(model.still.until).toBeGreaterThan(before);
  });

  // The residual round's E9 (W7, second half): Send's wait ends at its own time, and the view says so then, though the
  // bottom moved again meanwhile and waits still: the two waits are compared each by itself when the view is set.
  it("sendsWaitEndsAtItsOwnTimeThoughTheBottomMovedAgain", async () => {
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    const model = await open(item("chat-handover"), rawMessagesOf(CHAT));
    await settled();
    model.typed("yes, go on");
    model.takeBack("came back", NOT_SENT, A);
    expect(view(model)).toMatchObject({ waits: true, sendWaits: true });
    await clock.advance(200);
    model.still.moved();
    await clock.advance(SETTLE_MS - 200);
    expect([view(model).waits, view(model).sendWaits], "the view at Send's own time").toEqual([true, false]);
    await model.send(tap(model));
    expect(posts()).toHaveLength(1);
  });

  // W7: at the composer's six rows a text that comes back adds none, and is a move of the bottom all the same.
  it("aTextPutBackIntoAComposerAtItsSixRowsMovesTheBottomToo", async () => {
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    const model = await writing("1\n2\n3\n4\n5\n6\n7");
    model.takeBack("came back", NOT_SENT, A);
    expect(view(model)).toMatchObject({ draft: "came back\n1\n2\n3\n4\n5\n6\n7", waits: true, sendWaits: true });
    await model.send(tap(model));
    expect(posts()).toHaveLength(0);
    await settled();
    expect(view(model)).toMatchObject({ waits: false, sendWaits: false });
  });

  // W7: an Undo's text goes back before what John typed since, and is such a join.
  it("anUndosTextBackIntoAComposerThatHoldsTextDoesTheSame", async () => {
    nextIds = [M, A];
    f.on("POST", POST, inTurn({ status: 202, json: ACCEPTED }, accepted(G, CHAT)));
    f.on("DELETE", holdOf(H), cancelled(H, CHAT));
    const model = await writing("Skip them\nand migrate.");
    await model.send(tap(model));
    await settled();
    model.typed("And then");
    expect(view(model)).toMatchObject({ draft: "And then", waits: false, sendWaits: false });
    expect(await flow.undo()).toEqual({ type: "undone" });
    expect(view(model)).toMatchObject({ draft: "Skip them\nand migrate.\nAnd then", waits: true, sendWaits: true });
    await model.send(tap(model));
    expect(posts(), "the message and nothing after it").toHaveLength(1);
    await settled();
    expect(view(model)).toMatchObject({ waits: false, sendWaits: false });
    await model.send(tap(model));
    expect([posts().length, sentBody(-1).text]).toEqual([2, "Skip them\nand migrate.\nAnd then"]);
  });

  // W7: a chip's word that stays with John goes before what he typed meanwhile, and is such a join.
  it("aChipsWordKeptBeforeWhatJohnTypedMeanwhileHoldsSend", async () => {
    const model = await open(item("chat-handover", { positron: true }), rawMessagesOf(CHAT));
    await settled();
    const lost = gate("POST", POST, { fail: true });
    const sending = model.sendQuickReply("Yes", tap(model));
    await posted(1);
    model.typed("and then");
    lost.open();
    await sending;
    expect(view(model)).toMatchObject({ draft: "Yes\nand then", line: NOT_SENT, sendWaits: true });
    await model.send(tap(model));
    expect(posts()).toHaveLength(1);
  });

  // W7: Send was disabled over an empty composer, and a text that comes back into one goes under its kept id: nothing of
  // Send is held, though the bottom moved (the pre-flight's D4: Send is John's own text's).
  it("aTextBackIntoAnEmptyComposerHoldsNoSend", async () => {
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    const model = await open(item("chat-handover"), rawMessagesOf(CHAT));
    await settled();
    model.takeBack("one\ntwo\nthree", NOT_SENT, A);
    expect(view(model)).toMatchObject({ draft: "one\ntwo\nthree", bottom: { type: "send" }, waits: true, sendWaits: false });
    await model.send(tap(model));
    expect([posts().length, sentBody(-1).message_id, sentBody(-1).text]).toEqual([1, A, "one\ntwo\nthree"]);
  });

  // W7: John's own typing holds nothing, a new line of his among it: his hands are on the keys.
  it("johnsOwnNewLineMovesNothing", async () => {
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    const model = await writing("yes, go on");
    const until = model.still.until;
    model.typed("yes, go on\nand then");
    model.typed("yes, go on\nand then\nstop");
    expect(view(model)).toMatchObject({ draft: "yes, go on\nand then\nstop", waits: false, sendWaits: false });
    expect(model.still.until).toBe(until);
    // Nor does the next setting of the view take his rows for a move of the model's.
    model.heardHera();
    expect([view(model).waits, model.still.until]).toEqual([false, until]);
    await model.send(tap(model));
    expect(posts()).toHaveLength(1);
  });

  // W7's Task 22: Send armed at a chat's first drawing by text John did not type in that drawing. A chat that opens on
  // a stored draft shows Send where a moment ago another screen stood, over words he has not read there: the second tap
  // of a double tap on the chat's row would send them. Send takes no press for a settle time from the moment the text
  // stands in the composer, and the view says so.
  it("sendTakesNoPressForItsSettleTimeInAChatThatOpensOnAStoredDraft", async () => {
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    await drafts.set(CHAT, "Skip them and migrate.", { positron: false });
    const model = await open(item("chat-handover"), rawMessagesOf(CHAT));
    expect(view(model)).toMatchObject({ draft: "Skip them and migrate.", bottom: { type: "send" }, sendWaits: true });
    await model.send(tap(model));
    expect(await model.sendThenNext(tap(model))).toBe(false);
    expect(posts(), "neither Send nor its chord takes a press inside the wait").toHaveLength(0);
    await clock.advance(SETTLE_MS - 1);
    await model.send(tap(model));
    expect([posts().length, view(model).sendWaits]).toEqual([0, true]);
    // The time is over by itself: the view says so, and Send sends the draft, once.
    await clock.advance(1);
    expect(view(model).sendWaits).toBe(false);
    await model.send(tap(model));
    expect([posts().length, sentBody(-1).text, view(model).draft]).toEqual([1, "Skip them and migrate.", ""]);
  });

  // His own key makes the words his in this drawing: his hands are on the keys, and Send takes a press at once. A
  // text the model joins to his own is another matter, and that wait his typing does not end (W7 of the fix wave).
  it("andTakesOneAtOnceAfterJohnTypes", async () => {
    nextIds = [M, B];
    f.on("POST", POST, inTurn({ status: 202, json: ACCEPTED }, accepted(G, CHAT)));
    await drafts.set(CHAT, "Skip them and migrate.", { positron: false });
    const model = await open(item("chat-handover"), rawMessagesOf(CHAT));
    expect(view(model)).toMatchObject({ draft: "Skip them and migrate.", sendWaits: true });
    model.typed("Skip them and migrate. Now.");
    expect(view(model)).toMatchObject({ draft: "Skip them and migrate. Now.", bottom: { type: "send" }, sendWaits: false });
    await model.send(tap(model));
    expect([posts().length, sentBody(-1).text]).toEqual([1, "Skip them and migrate. Now."]);
    // A text that comes back before what he typed is joined to it by the model: Send waits, and a key of his ends nothing of that.
    await settled();
    model.typed("And then");
    model.takeBack("came back", NOT_SENT, A);
    expect(view(model)).toMatchObject({ draft: "came back\nAnd then", sendWaits: true });
    model.typed("came back\nAnd then stop");
    expect(view(model).sendWaits).toBe(true);
    await model.send(tap(model));
    expect(posts()).toHaveLength(1);
    await settled();
    await model.send(tap(model));
    expect([posts().length, sentBody(-1).text]).toEqual([2, "came back\nAnd then stop"]);
  });

  // The same at a first drawing that a text handed back arms: a message whose send was lost waited in the outbox for
  // its chat's composer, and the chat's next opening takes it, under `Not sent \u00B7 Send`.
  it("sendTakesNoPressForItsSettleTimeInAChatThatOpensOnATextHandedBack", async () => {
    f.on("POST", TALK_POST, { fail: true });
    const talk = await open(item("chat-discussion"), [message("m-999", 999)]);
    talk.typed("Keep it greppable.");
    await talk.send(tap(talk));
    talk.close();
    await clock.advance(601_000);
    await flow.moveExpiredMessages(clock.now());
    await settle();
    f.on("POST", TALK_POST, accepted(H, TALK));
    const again = await open(item("chat-discussion"), [message("m-999", 999)]);
    await settle();
    expect(view(again)).toMatchObject({ draft: "Keep it greppable.", line: NOT_SENT, bottom: { type: "send" }, sendWaits: true });
    await again.send(tap(again));
    expect(posts(), "the lost send and nothing after it").toHaveLength(1);
    await settled();
    expect(view(again).sendWaits).toBe(false);
    await again.send(tap(again));
    expect([posts().length, sentBody(-1).message_id]).toEqual([2, M]);
  });

  // And at the first drawing of a screen that takes a model the session kept, with the words its composer holds: they
  // were typed in an earlier drawing, or came back while no screen drew the model. A kept model whose composer is empty
  // arms nothing, and holds nothing of Send.
  it("sendTakesNoPressForItsSettleTimeWhenAnotherScreenTakesAModelThatHoldsText", async () => {
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    const model = await open(item("chat-handover"), rawMessagesOf(CHAT));
    await settled();
    model.undrawn();
    model.drawnAnew();
    expect(view(model)).toMatchObject({ draft: "", waits: true, sendWaits: false });
    await settled();
    model.typed("half a thought");
    expect(view(model)).toMatchObject({ bottom: { type: "send" }, sendWaits: false });
    model.undrawn();
    await clock.advance(5000);
    model.drawnAnew();
    expect(view(model)).toMatchObject({ draft: "half a thought", bottom: { type: "send" }, waits: true, sendWaits: true });
    await model.send(tap(model));
    expect(posts()).toHaveLength(0);
    await settled();
    expect(view(model)).toMatchObject({ waits: false, sendWaits: false });
    await model.send(tap(model));
    expect([posts().length, sentBody(-1).text]).toEqual([1, "half a thought"]);
  });

  // J139 for a chat's bottom (the lead's word of 2026-12-04), as the stream's list and the item's screen keep it: a move
  // that his own act made is waited out for the settle time, 300 ms, and one that came by no act of his, by hera's word,
  // for the rest time, 600 ms. Each kind of move, with the end of its wait to the millisecond.
  it("aMoveOfHisOwnWaitsTheSettleTimeAndOneThatHerasWordMadeTheRestTime", async () => {
    expect([SETTLE_MS, REST_MS]).toEqual([300, 600]);
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    f.on("GET", "/v1/chats/" + CHAT + "/messages", page(rawMessagesOf(CHAT)));
    // His own: the chat he opened, at its first drawing, and as its messages come in answer to the opening.
    const model = new ChatModel(item("chat-handover"), deps);
    expect([view(model).waits, model.still.until]).toEqual([true, clock.now() + SETTLE_MS]);
    await clock.advance(1000);
    await model.load();
    expect([view(model).listed, view(model).waits, model.still.until]).toEqual([true, true, clock.now() + SETTLE_MS]);
    await clock.advance(1000);
    // His own: another screen draws the model, as when a pane over the chat has gone.
    model.drawnAnew();
    expect(model.still.until).toBe(clock.now() + SETTLE_MS);
    await clock.advance(1000);
    // His own: a send of his that hera took.
    model.typed("Skip them and migrate.");
    await model.send(tap(model));
    expect([posts().length, view(model).bottom.type, view(model).waits, model.still.until]).toEqual([1, "next", true, clock.now() + SETTLE_MS]);
    await clock.advance(1000);
    // His own: a text of his that comes back into the composer.
    model.takeBack("And the cache size?", null);
    expect([view(model).draft, view(model).waits, model.still.until]).toEqual(["And the cache size?", true, clock.now() + SETTLE_MS]);
    await clock.advance(1000);
    model.typed("");
    expect(view(model)).toMatchObject({ bottom: { type: "doneForNow" }, waits: false });

    // Hera's: a message of the session's joins.
    incoming(model, message("m-2099", 2099, { chat: CHAT, at: time(40), text: "Shall I go on?" }));
    expect([ids(model).includes("m-2099"), view(model).waits, model.still.until]).toEqual([true, true, clock.now() + REST_MS]);
    await clock.advance(SETTLE_MS);
    expect(view(model).waits).toBe(true);
    await clock.advance(REST_MS - SETTLE_MS);
    expect(view(model).waits).toBe(false);
    // Hera's: other chips.
    snapshots.set(CHAT, withChat(item("chat-handover", { rev: 2 }), { quick_replies: ["Go on"] }));
    model.changed(NOTHING);
    expect([view(model).quickReplies, model.still.until]).toEqual([["Go on"], clock.now() + REST_MS]);
    await clock.advance(1000);
    // Hera's: the chat is out of the stream, and Next stands where Done for now stood.
    snapshots.set(CHAT, withChat(item("chat-handover", { rev: 3, stream: null }), { quick_replies: ["Go on"] }));
    model.changed(NOTHING);
    expect([view(model).bottom.type, view(model).waits, model.still.until]).toEqual(["next", true, clock.now() + REST_MS]);
    await clock.advance(1000);
    // Hera's word in the same setting as a send of his that was taken: the rest time, the longer of the two.
    model.typed("One more.");
    f.on("POST", POST, { status: 202, json: { ...ACCEPTED, message_id: A } });
    nextIds.push(A);
    const sent = model.send(tap(model));
    incoming(model, message("m-2100", 2100, { chat: CHAT, at: time(41), text: "And then?" }));
    await sent;
    expect(model.still.until).toBeGreaterThanOrEqual(clock.now() + REST_MS - 1);
    // And his own typing is no move at all.
    await clock.advance(1000);
    const before = model.still.until;
    model.typed("x");
    model.typed("");
    expect([view(model).waits, model.still.until]).toEqual([false, before]);
  });

  // W7's Task 22 (the fix wave's m25, first half): under a chat that takes no text the bottom offers Pane where a
  // session asks the chat, before Not a question and the leaving, which stand further along for it. Its coming and its
  // going follow the item's asker, and each is a move of the bottom: the writes there wait their time.
  it("thePaneButtonsComingIsAMoveOfTheBottom", async () => {
    f.on("POST", "/v1/chats/" + CHAT + "/done", accepted(G, CHAT, { op: "done" }));
    const asked = withMarks(item("chat-handover"), { needs_pane: "Chat with this session at its terminal for now." });
    expect(asked.asker.session_id).not.toBeNull();
    const unasked: Item = { ...asked, asker: { ...asked.asker, session_id: null } };
    const model = await open(unasked, rawMessagesOf(CHAT));
    await settled();
    expect(view(model)).toMatchObject({ bottom: { type: "needsPane" }, offersPane: false, waits: false });
    await clock.advance(1000);
    snapshots.set(CHAT, { ...asked, rev: asked.rev + 1 });
    model.changed(NOTHING);
    expect(view(model)).toMatchObject({ bottom: { type: "needsPane" }, offersPane: true, waits: true });
    // The button came by hera's word: the rest time (J139), in which the settle time's end takes nothing either.
    expect(model.still.until).toBe(clock.now() + REST_MS);
    await model.leave();
    expect(posts(), "the leaving inside the wait writes nothing").toHaveLength(0);
    await settled();
    expect(view(model).waits).toBe(true);
    await model.leave();
    expect(posts(), "nor at the settle time's end").toHaveLength(0);
    await clock.advance(REST_MS - SETTLE_MS);
    expect(view(model).waits).toBe(false);
    // Its going is such a move too.
    snapshots.set(CHAT, { ...unasked, rev: asked.rev + 2 });
    model.changed(NOTHING);
    expect(view(model)).toMatchObject({ offersPane: false, waits: true });
    expect(model.still.until).toBe(clock.now() + REST_MS);
    // A chat that takes text has its composer there, and offers no Pane in its bottom, whoever asks it.
    const talking = await open(item("chat-discussion"), rawMessagesOf(TALK));
    expect([item("chat-discussion").asker.session_id === null, view(talking).bottom.type, view(talking).offersPane]).toEqual([false, "doneForNow", false]);
  });
});

// The residual round's E10: three clauses of the fix wave's W13 and W14 that could be taken out with every test green. Each
// case here fails without its clause; no source changed for them.
describe("the fix wave's cases: a Positron chat's model at its close and at a purge", () => {
  const positronHandover = (): Item => item("chat-handover", { positron: true });
  const gets = (): number => f.requests.filter((request) => request.method === "GET").length;

  // W13: a chat is Positron's at its close by the model's own copy or by the session's snapshot. Here the model's copy is
  // personal and listed, with a draft in the store, and only the session's snapshot says Positron: the model was not
  // handed the turn. It closes as the Positron chat the session holds, in that snapshot's withheld form.
  it("aModelNotHandedItsChatsTurnClosesAsThePositronChatTheSessionHolds", async () => {
    const model = await open(item("chat-handover"), rawMessagesOf(CHAT));
    model.typed("my own words");
    await settle();
    expect([view(model).positron, view(model).listed, ids(model).length, await drafts.get(CHAT)]).toEqual([false, true, 4, "my own words"]);
    snapshots.set(CHAT, withheldForm(item("chat-handover", { positron: true, rev: 99 })));
    model.close();
    await settle();
    expect(view(model)).toMatchObject({ positron: true, listed: false, entries: [], title: "Positron item", draft: "", quickReplies: [], liveLine: null,
      waits: false, sendWaits: false });
    expect([model.chat.positron, model.chat.withheld, model.chat.rev]).toEqual([true, true, 99]);
  });

  // W13: the confirmation hera asked for, and each line under the composer, go at a Positron chat's close where one stood:
  // the control's name and effect are hera's words, and a line may be.
  it("aConfirmationAndTheLinesGoAsAPositronChatCloses", async () => {
    wholes.set(CHAT, positronHandover());
    // A confirmation open, with the control and what it does.
    const asked = await open(withheldForm(positronHandover()), rawMessagesOf(CHAT));
    expect([view(asked).listed, view(asked).title]).toEqual([true, "archive-migrate"]);
    const effect = "pause ingest-steward: it stops nudging and offering";
    f.on("POST", POST, refuses(422, "confirm_control", "Confirm: pause ingest-steward.", { control: "pause", effect }));
    asked.typed("pause");
    await asked.send(tap(asked));
    expect(view(asked).prompt).toEqual({ type: "control", name: "pause", effect });
    asked.close();
    expect(view(asked)).toMatchObject({ prompt: null, line: null, draft: "", listed: false, entries: [], title: "Positron item" });
    // hera's reason for a refused send, as the line about the last send.
    const refused = await open(withheldForm(positronHandover()), rawMessagesOf(CHAT));
    f.on("POST", POST, refuses(409, "session_gone", "The session about lane seven is gone."));
    refused.typed("words");
    await refused.send(tap(refused));
    expect(view(refused).line).toBe("The session about lane seven is gone.");
    refused.close();
    expect(view(refused)).toMatchObject({ prompt: null, line: null, draft: "", listed: false });
    // The connection's line, of a read that got no answer.
    const unheard = await open(withheldForm(positronHandover()), rawMessagesOf(CHAT));
    f.on("GET", POST, { fail: true });
    unheard.changed({ messages: [], resynced: true });
    await settle();
    expect(view(unheard).line).toBe(OFFLINE);
    unheard.close();
    expect(view(unheard)).toMatchObject({ line: null, listed: false });
  });

  // W14: a purge takes the session's snapshot first. A chat that was Positron's and not listed, and is a personal chat by
  // its newest snapshot, of which the model was not told, is fetched by the purge as a change would fetch it: it is a
  // personal chat from then on, and shows its messages.
  it("aPurgeOfAChatThatTurnedPersonalBeforeTheModelHeardOfItFetchesIt", async () => {
    mayShow = false;
    const model = await open(withheldForm(positronHandover()), rawMessagesOf(CHAT));
    expect([view(model).positron, view(model).listed, gets()]).toEqual([true, false, 0]);
    snapshots.set(CHAT, item("chat-handover", { rev: 99 }));
    model.forgetPositronText();
    await settle();
    expect([gets(), f.requests.at(-1)?.path]).toEqual([1, POST]);
    expect(view(model)).toMatchObject({ positron: false, listed: true, title: "archive-migrate" });
    expect(ids(model)).toHaveLength(4);
  });

  // W7's Task 20 (John's J47). A model whose screen has gone, kept for the
  // hold of a message it sent, is told that no screen draws it. A Positron
  // chat's is then no composer to the flow: its composer goes with it once
  // the hold has settled, so the words an Undo brings back, and every other
  // text that comes back for the chat, are the flow's to keep, in memory,
  // for the composer the chat opens next. A screen that takes the model
  // again makes it the composer again, and its load takes what the flow
  // kept. A personal chat's model stays the composer throughout.
  it("aPositronChatsModelNoScreenDrawsIsNoComposerUntilAScreenTakesItAgain", async () => {
    f.on("POST", TALK_POST, accepted(H, TALK));
    f.on("DELETE", holdOf(H), cancelled(H, TALK));
    const chat = await open(item("chat-discussion", { positron: true }));
    chat.typed("Retry the shard on gpu-7.");
    await chat.send(tap(chat));
    chat.typed("a half thought");
    expect([chat.pendingHolds, ids(chat)]).toEqual([1, [M]]);
    chat.undrawn();
    chat.undrawn();
    // A text that comes back for the chat is kept by the flow, and the message John undoes leaves the list with its words kept there too.
    await flow.putTextBack("Came back.", TALK, null, false);
    expect(view(chat).draft).toBe("a half thought");
    expect(await flow.undo()).toEqual({ type: "undone" });
    await settle();
    expect([view(chat).draft, ids(chat), chat.pendingHolds]).toEqual(["a half thought", [], 0]);
    // A screen takes the model again, and reads it: the words come back as every text the flow kept does, oldest first, once.
    chat.drawnAnew();
    await chat.load();
    expect([view(chat).draft, view(chat).line, flow.takeTextsBack(TALK)]).toEqual(["Came back.\nRetry the shard on gpu-7.\na half thought", NOT_SENT, []]);
    // From then on the model is the composer again.
    await flow.putTextBack("And again.", TALK, null, false);
    expect([view(chat).draft, flow.takeTextsBack(TALK)]).toEqual(["And again.\nCame back.\nRetry the shard on gpu-7.\na half thought", []]);
    await settle();
    expect(await recordsOf("drafts")).toEqual([]);

    // A personal chat's model that no screen draws is the composer still: the text goes into it, and so into the store of drafts.
    const personal = await open(item("chat-handover"));
    personal.undrawn();
    await flow.putTextBack("Keep it greppable.", CHAT, null, true);
    await settle();
    expect([view(personal).draft, await drafts.get(CHAT), flow.takeTextsBack(CHAT)]).toEqual(["Keep it greppable.", "Keep it greppable.", []]);
    // A closed model is told nothing more.
    personal.close();
    personal.undrawn();
    personal.drawnAnew();
    await flow.putTextBack("After the close.", CHAT, null, true);
    await settle();
    expect([view(personal).draft, await drafts.get(CHAT)]).toEqual(["Keep it greppable.", "After the close.\nKeep it greppable."]);
  });
});

// W7's Task 22, the parity pass: what a tap names, and what a page asked anew keeps.
describe("the parity pass's cases: a tap names its chat, and a refetch keeps the earlier pages", () => {
  const gets = (): number => f.requests.filter((request) => request.method === "GET").length;

  // The fix wave's m18 (a): the record of what a chat's list drew names its chat, and so does the tap taken of it. A send,
  // a chip's word and a Send again that are handed the tap of another chat's record send nothing, keep nothing and say
  // nothing: the tap is no press on this chat. That the screen hands a model its own chat's record is then no longer
  // all that stands between a message and a question John did not read.
  it("aTapOfAnotherChatSendsNothing", async () => {
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    f.on("POST", POST + "/" + JOHNS + "/resend", accepted(G, CHAT));
    const model = await open(item("chat-handover"), rawMessagesOf(CHAT));
    const other = await open(item("chat-discussion"), rawMessagesOf(TALK));
    await settled();
    const foreign = tap(other)!, own = tap(model)!;
    expect([foreign.chat, own.chat, own.shown_message_id]).toEqual([TALK, CHAT, "m-2004"]);
    model.typed("Skip them and migrate.");
    await model.send(foreign);
    expect(await model.sendThenNext(foreign)).toBe(false);
    await model.resend(JOHNS, foreign);
    model.typed("");
    await model.sendQuickReply("Yes", foreign);
    model.typed("Skip them and migrate.");
    expect([posts().length, await outbox.all(), view(model).draft, view(model).line, view(model).bottom, flow.strip.get()])
      .toEqual([0, [], "Skip them and migrate.", null, { type: "send" }, null]);
    // Offline nothing of it is kept for later either.
    offline = true;
    await model.send(foreign);
    expect([await outbox.all(), view(model).line]).toEqual([[], null]);
    offline = false;
    // The chat's own tap sends, and names what its own list drew.
    await model.send(own);
    expect([posts().length, sentBody(-1).text, sentBody(-1).shown_message_id]).toEqual([1, "Skip them and migrate.", "m-2004"]);
    await model.resend(JOHNS, own);
    expect(posts().map((request) => request.path)).toEqual([POST, POST + "/" + JOHNS + "/resend"]);
  });

  // The Swift tests' chat grown long: `count` messages of the agent's, m-1 to m-count, a second apart, oldest first.
  const long = (count: number): ChatMessage[] =>
    Array.from({ length: count }, (_, at) => message("m-" + (at + 1), at + 1, { at: formatWireTime(T0 - 3_600_000 + at * 1000) }));
  // The ids m-from to m-to, in the list's order.
  const names = (from: number, to: number): string[] => Array.from({ length: to - from + 1 }, (_, at) => "m-" + (from + at));
  // hera lists `listed()`, a page at a time as C3.2 has it: the newest 200, or the newest 200 of those placed before the
  // message whose seq is asked, newest first, and whether older ones remain.
  function serves(listed: () => readonly ChatMessage[]): void {
    f.on("GET", TALK_POST, (request) => {
      const before = new URLSearchParams(request.query).get("before");
      const placed = before === null ? listed() : listed().filter((one) => one.seq < Number(before));
      return page(placed.slice(-200).reverse(), placed.length > 200);
    });
  }
  const resynced = (model: ChatModel, ...messages: ChatMessage[]): void => model.changed({ messages, resynced: true });

  // A page asked as the chat anew is the chat from its oldest message on. The pages John read back to, older than that
  // message, stay, and `more` stays as it was: before, each resync and each withheld message cost him every page but
  // the newest (the fix wave's parked `a refetch replaces the chat's list, earlier pages included`).
  it("aRefetchKeepsTheEarlierPagesOfAPersonalChat", async () => {
    let listed = long(450);
    serves(() => listed);
    const model = await open(item("chat-discussion"), null);
    await model.loadEarlier();
    expect([ids(model), view(model).more]).toEqual([names(51, 450), true]);
    // A resync, after which hera lists one message more: one page is asked, m-252 to m-451, and the earlier page stays.
    listed = long(451);
    const before = gets();
    resynced(model);
    await settle();
    expect([gets() - before, ids(model), view(model).more]).toEqual([1, names(51, 451), true]);
    // Read back to the chat's first message, `more` is false, and stays so under a page that says older ones remain.
    await model.loadEarlier();
    expect([ids(model), view(model).more]).toEqual([names(1, 451), false]);
    listed = long(452);
    resynced(model);
    await settle();
    expect([ids(model), view(model).more]).toEqual([names(1, 452), false]);
    // A withheld message, which a personal chat never keeps, asks for the page anew too.
    listed = long(453);
    incoming(model, withheld(listed.at(-1)!));
    await settle();
    expect([ids(model), view(model).more]).toEqual([names(1, 453), false]);
    // What the page contradicts goes: from its oldest message on the chat is the page, and hera lists m-400 no longer.
    listed = long(454).filter((one) => one.message_id !== "m-400");
    resynced(model);
    await settle();
    expect([ids(model), view(model).more]).toEqual([names(1, 454).filter((id) => id !== "m-400"), false]);
    // A page that does not reach what the chat held is the chat by itself: 300 messages came while the stream was away,
    // and those between are in no page the chat has. The newest of them, which the resync itself brings, joins the
    // list before the page comes, and is no proof that the page reaches.
    listed = long(754);
    resynced(model, listed.at(-1)!);
    await settle();
    expect([ids(model), view(model).more]).toEqual([names(555, 754), true]);
    // And a page that says no older message remains is the whole chat: what was held before its oldest is hera's no longer.
    await model.loadEarlier();
    expect([ids(model), view(model).more]).toEqual([names(355, 754), true]);
    listed = long(754).slice(-150);
    resynced(model);
    await settle();
    expect([ids(model), view(model).more]).toEqual([names(605, 754), false]);
  });

  // A resync told while a page is on its way: that page was asked before the resync, and says nothing of what was
  // missed. It is the chat anew as it was asked, and the resync's note stands for the page asked after it: the newest
  // message the chat held at the resync, and not the message the resync brought, which joined the list meanwhile.
  it("aResyncToldWhileAPageIsOnItsWayIsJudgedWithThePageAskedAfterIt", async () => {
    let listed = long(450);
    serves(() => listed);
    const model = await open(item("chat-discussion"), null);
    await model.loadEarlier();
    expect([ids(model), view(model).more]).toEqual([names(51, 450), true]);
    // A page is asked anew, for a withheld message, and held on its way: hera answers it with the 451 it lists by then.
    let release: () => void = () => {};
    const waited = new Promise<void>((resolve) => {
      release = resolve;
    });
    const first = page(long(451).slice(-200).reverse(), true);
    let asked = 0;
    f.on("GET", TALK_POST, (request) => {
      asked += 1;
      if (asked === 1) return waited.then(() => first);
      const placed = request.query.includes("before=") ? [] : listed;
      return page(placed.slice(-200).reverse(), placed.length > 200);
    });
    incoming(model, withheld(long(451).at(-1)!));
    await settle();
    expect(asked).toBe(1);
    // The stream was away meanwhile: a resync, which brings the newest of 303 messages more.
    listed = long(754);
    resynced(model, listed.at(-1)!);
    release();
    await settle();
    expect([asked, ids(model), view(model).more]).toEqual([2, names(555, 754), true]);
  });

  // A Positron chat's messages are held in memory alone, and only while the page may show Positron text (C1.6). The
  // earlier pages stay under a page asked anew while the model holds their text, and no longer: a copy the stream has
  // told a newer `rev` of, which the page does not bring, is hera's no longer, and a purge takes them all.
  it("aRefetchOfAPositronChatKeepsOnlyWhatItStillHolds", async () => {
    let listed = long(450);
    serves(() => listed);
    const model = await open(item("chat-discussion", { positron: true }), null);
    await model.loadEarlier();
    expect([view(model).positron, ids(model), view(model).more]).toEqual([true, names(51, 450), true]);
    // The session's next message comes withheld, as the stream brings a Positron chat's: the chat is fetched anew, and the earlier page stays.
    listed = long(451);
    incoming(model, withheld(listed.at(-1)!));
    await settle();
    expect([ids(model), view(model).more, listedMessage(model, "m-451")?.text]).toEqual([names(51, 451), true, "text"]);
    // A newer `rev` of a message of the earlier page, which the newest page does not list: the copy held is not what
    // hera holds, and nothing earlier is kept under it. The page is the chat, and `more` the page's.
    listed = listed.map((one) => (one.message_id === "m-60" ? { ...one, rev: 2, text: "said again" } : one));
    incoming(model, withheld(listed[59]!));
    await settle();
    expect([ids(model), view(model).more]).toEqual([names(252, 451), true]);
    // Read back again, the earlier page is hera's newest copy of it; and a purge takes every page.
    await model.loadEarlier();
    expect([ids(model), listedMessage(model, "m-60")?.text]).toEqual([names(52, 451), "said again"]);
    model.forgetPositronText();
    expect([view(model).listed, ids(model), view(model).more]).toEqual([false, [], false]);
    listed = long(452);
    await model.load();
    expect([view(model).listed, ids(model), view(model).more]).toEqual([true, names(253, 452), true]);
  });
});

// W7's Task 23, the parity pass (the fix wave's minor m6; by default, pending John's Q29): typing redraws the composer
// alone. The list's element is made anew only when what it draws from is another value (ui/chat/MessageList.tsx), and of
// those the entries are the model's: one list until the messages change, the very array in every view between.
describe("the parity pass's cases: a keystroke leaves the list as it is", () => {
  it("aKeystrokeKeepsTheEntriesArrayItself", async () => {
    const model = await open(item("chat-discussion"), rawMessagesOf(TALK));
    await settled();
    const first = view(model), listed = first.entries;
    expect(listed.length).toBeGreaterThan(0);
    // Each key is another view, the composer's, and the list in it is the one array: a key that grows the composer by a
    // row, one that empties it, and one typed while the bottom waits, among them.
    const views = new Set<ChatView>([first]);
    for (const text of ["S", "Sk", "Skip", "Skip\nthem", "", "a"]) {
      model.typed(text);
      views.add(view(model));
      expect([view(model).draft, view(model).entries === listed], JSON.stringify(text)).toEqual([text, true]);
    }
    expect(views.size).toBe(7);
    // The messages changed: another array, which every key after it keeps in turn.
    incoming(model, message("m-2099", 99, { text: "Shall I go on?" }));
    const joined = view(model).entries;
    expect([joined === listed, joined.length]).toEqual([false, listed.length + 1]);
    for (const text of ["ab", "abc"]) {
      model.typed(text);
      expect([view(model).draft, view(model).entries === joined], text).toEqual([text, true]);
    }
    // A chat that is not listed draws no entry, and the one empty list at every key.
    const unlisted = new ChatModel(item("chat-handover"), deps);
    const none = view(unlisted).entries;
    unlisted.typed("x");
    unlisted.typed("xy");
    expect([view(unlisted).listed, view(unlisted).draft, none.length, view(unlisted).entries === none]).toEqual([false, "xy", 0, true]);
  });
});

describe("ChatModelTests.swift", () => {
  // The send of it, after which the composer is empty and the bottom offers Next; the rest is modelRead.test.ts's and entries.test.ts's.
  it("entriesUnreadAndBottom", async () => {
    f.on("POST", TALK_POST, accepted(H, TALK));
    const m = await open(item("chat-discussion"), rawMessagesOf(TALK));
    m.typed("Yes, migrate it.");
    expect([view(m).bottom, view(m).quickReplies]).toEqual([{ type: "send" }, []]);
    await m.send(tap(m));
    expect([view(m).bottom, view(m).draft]).toEqual([{ type: "next" }, ""]);
  });

  it("controlsNeedAConfirmation", async () => {
    const effect = "pause ingest-steward: it stops nudging and offering";
    f.on("POST", TALK_POST, inTurn(
      refuses(422, "confirm_control", "Confirm: pause ingest-steward: it stops nudging and offering.", { control: "pause", effect }),
      accepted(H, TALK, { due_at: "2026-11-07T22:20:08.123Z" })));
    const m = await open(item("chat-discussion"));
    m.typed("pause");
    await m.send(tap(m));
    expect([view(m).prompt, view(m).draft]).toEqual([{ type: "control", name: "pause", effect }, "pause"]);
    await settled();
    await m.confirmPrompt();
    const sent = sentBodies();
    expect([sent.length, sent[1]!.message_id, sent[1]!.confirm]).toEqual([2, sent[0]!.message_id, "pause"]);
  });

  it("sendAgainShowsTheRefusal", async () => {
    f.on("POST", TALK_POST + "/" + HELD + "/resend", refuses(422, "resend_needs_pane", "Session restarted: answer in the pane."));
    const m = await open(item("chat-discussion"));
    await m.resend(HELD, tap(m));
    expect(view(m).line).toBe("Session restarted: answer in the pane.");
  });
});

describe("ChatModelContractTests.swift", () => {
  // The send of it, after which the bottom offers Next until the composer changes; the rest is modelRead.test.ts's.
  it("theBottomFollowsTheComposer", async () => {
    f.on("POST", TALK_POST, accepted(H, TALK));
    const model = await open(item("chat-discussion"));
    model.typed("Yes, migrate it.");
    await model.send(tap(model));
    expect(view(model).bottom).toEqual({ type: "next" });
    model.typed("a");
    expect(view(model).bottom).toEqual({ type: "send" });
    model.typed("");
    expect(view(model).bottom).toEqual({ type: "doneForNow" });
  });

  // Its sends, which the device refuses with the chat's own line for why it takes no text: the mark's, where hera marks it (since CC-170, by
  // the lead's word of 2026-12-08: a Send that raced a chat just marked says the mark's own line; until then every such send read `Answer at
  // the terminal.`), and `Answer at the terminal.` for a chat with no mark and for one that holds a value this build does not know. The rest is
  // modelRead.test.ts's.
  it("aChatThatTakesNoTextNeedsThePane", async () => {
    const LOST = "Answer in the pane: the binding was lost", QUESTION = "A question is open in the session: answer it first";
    const cases: [Item, string][] = [
      [item("prose-page"), "Answer in the pane"],
      [withMarks(item("prose-page"), { needs_pane: null }), IN_THE_PANE],
      [withMarks(item("chat-discussion"), { needs_pane: LOST }), LOST],
      [withMarks(item("chat-discussion"), { needs_pane: QUESTION }), QUESTION],
      [withMarks(withChat(item("chat-discussion"), { route: "telepathy" }), { needs_pane: "a mark" }), IN_THE_PANE],
      [item("chat-discussion", { chat: null }), IN_THE_PANE],
    ];
    expect(item("prose-page").marks.needs_pane, "the sample's own mark").toBe("Answer in the pane");
    for (const [chat, line] of cases) {
      const model = await open(chat);
      model.typed("hello");
      await settled();
      await model.send(tap(model));
      expect([view(model).line, view(model).draft], chat.id + " " + line).toEqual([line, "hello"]);
      model.heardHera();
      await model.sendQuickReply("Yes", tap(model));
      expect([view(model).line, view(model).draft], chat.id + " " + line).toEqual([line, "hello"]);
      model.typed("");
    }
    expect(posts()).toHaveLength(0);
  });

  it("aSendCarriesTheMessageBodyAndShowsItsHold", async () => {
    const model = await open(item("chat-handover"), rawMessagesOf(CHAT));
    const drawn = drawnOf(model);
    model.typed("Skip them and migrate.");
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    await model.send(drawn.takeAtTap());
    expect(sentBody(-1)).toEqual({ message_id: M, text: "Skip them and migrate.", as_command: false, confirm: null, hold_ms: 3000, shown_message_id: "m-2004", park: false });
    const v = model.view.get();
    expect([v.draft, v.bottom, v.line, model.pendingHolds]).toEqual(["", { type: "next" }, null, 1]);
    expect(v.entries.at(-1)).toMatchObject({ type: "message", folded: false, message: { message_id: M, from: "john", via: "app", text: "Skip them and migrate.", at: "2026-11-07T22:20:05.000Z", delivery: { state: "in_hold", hold_id: H } } });
    expect(flow.strip.get()).toMatchObject({ text: "Message to archive-migrate \u00B7 Undo", undoable: true, holdId: H });

    // The Swift's own chat and values: a hold of 6 s, an id of the device's own making, and a text sent as typed, character for character.
    hold = 6000;
    const talk = await open(item("chat-discussion"));
    const text = "Append *speed* most,\u2028size `least`. e\u0301";
    talk.typed(text);
    await settle();
    expect(await drafts.get(TALK)).toBe(text);
    f.on("POST", TALK_POST, accepted(G, TALK));
    await talk.send(tap(talk));
    expect([posts().length, posts().at(-1)!.path]).toEqual([2, TALK_POST]);
    const b = sentBody(-1), id = String(b.message_id);
    expect(Object.keys(b).sort()).toEqual(["as_command", "confirm", "hold_ms", "message_id", "park", "shown_message_id", "text"]);
    expect([isUuid(id), b.as_command, b.confirm, b.hold_ms, b.shown_message_id]).toEqual([true, false, null, 6000, null]);
    expect([...String(b.text)]).toEqual([...text]);
    const echo = listedMessage(talk, id)!;
    expect([view(talk).entries.length, echo.from, echo.via, view(talk).entries[0]]).toEqual([1, "john", "app", { type: "message", message: echo, folded: false }]);
    expect([...echo.text!]).toEqual([...text]);
    expect([echo.delivery?.state, echo.delivery?.hold_id, echo.at]).toEqual(["in_hold", G, "2026-11-07T22:20:05.000Z"]);
    expect([view(talk).draft, view(talk).bottom, view(talk).line, view(talk).prompt]).toEqual(["", { type: "next" }, null, null]);
    await settle();
    expect(await drafts.get(TALK)).toBeNull();
    expect(flow.strip.get()).toMatchObject({ text: TO_WORKER, undoable: true });
  });

  it("eachMessageHasItsOwnId", async () => {
    nextIds = [];
    f.on("POST", TALK_POST, inTurn(accepted(H, TALK), accepted(G, TALK)));
    const model = await open(item("chat-discussion"));
    model.typed("same words");
    await model.send(tap(model));
    model.typed("same words");
    await model.send(tap(model));
    const sent = sentBodies().map((body) => body.message_id);
    expect([sent.length, sent[0] !== sent[1], view(model).entries.length]).toEqual([2, true, 2]);
  });

  it("theDeviceRefusesWhatHeraWouldAndSendsNothing", async () => {
    f.on("POST", TALK_POST, accepted(H, TALK));
    const model = await open(item("chat-discussion"));
    await model.send(tap(model));
    expect([view(model).line, posts().length]).toEqual([NOTHING_TO_SEND, 0]);
    // Characters are counted as hera counts them, in code points: 2,001 of these are 4,002.
    model.typed("\u{1F44D}\u{1F3FD}".repeat(2001));
    await model.send(tap(model));
    expect([view(model).line, posts().length, [...view(model).draft].length]).toEqual([TOO_LONG, 0, 4002]);
    model.typed("a".repeat(4001));
    await model.send(tap(model));
    expect([view(model).line, posts().length, MESSAGE_LIMIT]).toEqual([TOO_LONG, 0, 4000]);
    model.typed("a".repeat(4000));
    await model.send(tap(model));
    expect([posts().length, view(model).line, view(model).draft]).toEqual([1, null, ""]);
    // Four thousand code points that are eight thousand UTF-16 units go too.
    model.typed("\u{1F44D}".repeat(4000));
    await model.send(tap(model));
    expect([posts().length, view(model).line]).toEqual([2, null]);
  });

  it("whitespaceAloneIsNothingToSend", async () => {
    const model = await open(item("chat-discussion"));
    await settled();
    for (const text of [" ", "\n", " \n\t ", "\u3000\u2028\u00A0"]) {
      model.typed(text);
      await model.send(tap(model));
      expect([view(model).line, view(model).draft], JSON.stringify(text)).toEqual([NOTHING_TO_SEND, text]);
      model.heardHera();
      await model.sendQuickReply(text, tap(model));
      expect(view(model).line, JSON.stringify(text) + " as a chip's word").toBe(NOTHING_TO_SEND);
    }
    offline = true;
    model.typed(" \n ");
    await model.send(tap(model));
    expect([posts().length, await outbox.all(), view(model).line, view(model).draft]).toEqual([0, [], NOTHING_TO_SEND, " \n "]);
    // Words around the whitespace are something to send, kept as they stand.
    offline = false;
    f.on("POST", TALK_POST, accepted(H, TALK));
    model.typed(" \u2028ok\t");
    await model.send(tap(model));
    expect([posts().length, sentBody(0).text]).toEqual([1, " \u2028ok\t"]);
  });

  it("theStripNamesAChatWithoutATitleByItsId", async () => {
    f.on("POST", TALK_POST, accepted(H, TALK));
    const model = await open(withTitle(item("chat-discussion"), null));
    await settled();
    await model.sendQuickReply("Yes", tap(model));
    expect(flow.strip.get()?.text).toBe("Message to " + TALK + " \u00B7 Undo");
  });

  it("aChipSendsItsWordAsJohnsOwnMessage", async () => {
    f.on("POST", TALK_POST, accepted(H, TALK));
    const model = await open(item("chat-discussion"));
    await settled();
    await model.sendQuickReply("Yes", tap(model));
    const b = sentBody(0);
    expect([b.text, b.as_command, b.confirm]).toEqual(["Yes", false, null]);
    const echo = view(model).entries[0] as Extract<ChatEntry, { type: "message" }>;
    expect([echo.message.text, view(model).draft, view(model).bottom]).toEqual(["Yes", "", { type: "next" }]);
  });

  it("aCommandGoesAgainUnderItsIdOnceConfirmed", async () => {
    f.on("POST", TALK_POST, inTurn(refuses(422, "confirm_command", "Send as a command?"), accepted(H, TALK)));
    const model = await open(item("chat-discussion"));
    model.typed("/compact");
    await model.send(tap(model));
    expect([view(model).prompt, view(model).draft, view(model).line, view(model).entries]).toEqual([{ type: "command" }, "/compact", null, []]);
    await settled();
    await model.confirmPrompt();
    const sent = sentBodies();
    expect(sent).toHaveLength(2);
    expect(sent[0]!.message_id).toBe(sent[1]!.message_id);
    expect([sent[0]!.as_command, sent[1]!.as_command, sent[1]!.confirm, sent[1]!.text]).toEqual([false, true, null, "/compact"]);
    expect([view(model).prompt, view(model).draft, view(model).entries.length, view(model).bottom]).toEqual([null, "", 1, { type: "next" }]);
  });

  it("confirmationsAddUpUnderOneId", async () => {
    f.on("POST", TALK_POST, inTurn(
      refuses(422, "confirm_control", "Confirm: pause.", { control: "pause", effect: "pause ingest-steward: it stops nudging and offering" }),
      refuses(422, "confirm_command", "Send as a command?"), accepted(H, TALK)));
    const model = await open(item("chat-discussion"));
    model.typed("/pause");
    await model.send(tap(model));
    await settled();
    await model.confirmPrompt();
    expect(view(model).prompt).toEqual({ type: "command" });
    await settled();
    await model.confirmPrompt();
    const sent = sentBodies();
    expect(sent).toHaveLength(3);
    expect(new Set(sent.map((body) => body.message_id)).size).toBe(1);
    expect([sent[2]!.confirm, sent[2]!.as_command]).toEqual(["pause", true]);
  });

  it("cancellingAConfirmationSendsNothing", async () => {
    const effect = "pause ingest-steward: it stops nudging and offering";
    f.on("POST", TALK_POST, refuses(422, "confirm_control", "Confirm: pause.", { control: "pause", effect }));
    const model = await open(item("chat-discussion"));
    model.typed("pause");
    await model.send(tap(model));
    expect(view(model).prompt).toEqual({ type: "control", name: "pause", effect });
    model.cancelPrompt();
    await settled();
    await model.confirmPrompt();
    expect([view(model).prompt, posts().length, view(model).draft, view(model).entries]).toEqual([null, 1, "pause", []]);
  });

  it("aNewSendClosesAConfirmationStillOpen", async () => {
    f.on("POST", TALK_POST, inTurn(refuses(422, "confirm_command", "Send as a command?"), accepted(H, TALK)));
    const model = await open(item("chat-discussion"));
    model.typed("/compact");
    await model.send(tap(model));
    expect(view(model).prompt).toEqual({ type: "command" });
    model.typed("compact it, please");
    await model.send(tap(model));
    const sent = sentBodies();
    expect(sent).toHaveLength(2);
    expect([view(model).prompt, sent[1]!.text, sent[1]!.as_command]).toEqual([null, "compact it, please", false]);
    // The confirmation no longer stands: confirming now sends nothing.
    await settled();
    await model.confirmPrompt();
    expect(posts()).toHaveLength(2);
  });

  it("anyOtherRefusalShowsHerasLineAndKeepsTheText", async () => {
    f.on("POST", TALK_POST, inTurn(refuses(422, "use_answer_bar", "Use the answer bar."), refuses(422, "confirm_control", "Confirm: pause."),
      refuses(503, "writes_disabled", "Answers paused on hera.")));
    const model = await open(item("chat-discussion"));
    model.typed("A, only if cheap");
    await model.send(tap(model));
    expect([view(model).line, view(model).prompt, view(model).draft, view(model).bottom]).toEqual(["Use the answer bar.", null, "A, only if cheap",
      { type: "send" }]);
    // A confirmation hera asks for without naming the control cannot be confirmed: its line shows instead.
    await model.send(tap(model));
    expect([view(model).line, view(model).prompt]).toEqual(["Confirm: pause.", null]);
    await model.send(tap(model));
    expect([view(model).line, view(model).draft]).toEqual(["Answers paused on hera.", "A, only if cheap"]);
    expect(await outbox.all()).toEqual([]);
    expect([view(model).entries, flow.strip.get(), posts().length]).toEqual([[], null, 3]);
  });

  it("undoPutsTheTextBackInTheComposer", async () => {
    f.on("POST", TALK_POST, inTurn(accepted(H, TALK), accepted(G, TALK)));
    f.on("DELETE", holdOf(H), cancelled(H, TALK));
    f.on("DELETE", holdOf(G), cancelled(G, TALK));
    const model = await open(item("chat-discussion"));
    model.typed("Append speed most.");
    await model.send(tap(model));
    expect([view(model).entries.length, view(model).draft]).toEqual([1, ""]);
    await flow.undo();
    await settle();
    expect(f.requests.at(-1)!.method).toBe("DELETE");
    expect([view(model).draft, view(model).entries, view(model).bottom]).toEqual(["Append speed most.", [], { type: "send" }]);
    // What John typed since stays, after the text that comes back.
    await model.send(tap(model));
    model.typed("And keep it greppable.");
    await flow.undo();
    await settle();
    expect([view(model).draft, view(model).entries]).toEqual(["Append speed most.\nAnd keep it greppable.", []]);
  });

  it("undoAfterTheChatClosedPutsTheTextInItsStoredDraft", async () => {
    f.on("POST", TALK_POST, inTurn(accepted(H, TALK), accepted(G, TALK)));
    f.on("DELETE", holdOf(H), cancelled(H, TALK));
    f.on("DELETE", holdOf(G), cancelled(G, TALK));
    const chat = await open(item("chat-discussion"));
    chat.typed("Append speed most.");
    await chat.send(tap(chat));
    await settle();
    expect(await drafts.get(TALK)).toBeNull();
    // The chat closes, while the strip still offers the message's Undo.
    chat.close();
    expect(flow.strip.get()?.text).toBe(TO_WORKER);
    await flow.undo();
    await settle();
    expect([f.requests.at(-1)!.method, flow.strip.get()]).toEqual(["DELETE", null]);
    expect(await drafts.get(TALK)).toBe("Append speed most.");
    // The composer holds it when the chat opens again. Sent from there, and the chat closed with other words kept in its
    // draft, the text that comes back goes before them.
    const again = await open(item("chat-discussion"));
    expect([view(again).draft, view(again).bottom]).toEqual(["Append speed most.", { type: "send" }]);
    await settled();                                                  // Send has waited out the first drawing (W7's Task 22)
    await again.send(tap(again));
    again.typed("And keep it greppable.");
    await settle();
    again.close();
    expect(await drafts.get(TALK)).toBe("And keep it greppable.");
    await flow.undo();
    await settle();
    expect(await drafts.get(TALK)).toBe("Append speed most.\nAnd keep it greppable.");
  });

  // The Swift's `aClosedPositronChatsUndoneTextIsNeverStored`, with what John
  // decided of the words since (J47): no store takes them, as in the Swift,
  // and where the Swift's flow lets them go, this one keeps them in memory
  // for the composer the chat opens next, and hands them out once.
  it("aClosedPositronChatsUndoneTextIsNeverStoredAndIsHandedBackOnce", async () => {
    f.on("POST", TALK_POST, accepted(H, TALK));
    f.on("DELETE", holdOf(H), cancelled(H, TALK));
    const chat = await open(item("chat-discussion", { positron: true }));
    chat.typed("Retry the shard on gpu-7.");
    await chat.send(tap(chat));
    chat.close();
    await flow.undo();
    await settle();
    // hera drops it, and the text does not reach the store: a Positron chat's words live in memory alone (C1.6).
    expect([f.requests.at(-1)!.method, flow.strip.get()]).toEqual(["DELETE", null]);
    expect([await drafts.get(TALK), await recordsOf("drafts")]).toEqual([null, []]);
    expect([flow.takeTextsBack(TALK), flow.takeTextsBack(TALK)]).toEqual([[{ text: "Retry the shard on gpu-7.", id: null }], []]);
    expect(await recordsOf("drafts")).toEqual([]);
  });

  it("takeBackPutsTheTextBeforeWhatWasTypedAndShowsItsLine", async () => {
    const model = await open(item("chat-discussion"));
    model.takeBack("Keep it greppable.", NOT_SENT);
    expect([view(model).draft, view(model).line, view(model).bottom]).toEqual(["Keep it greppable.", NOT_SENT, { type: "send" }]);
    await settle();
    expect(await drafts.get(TALK)).toBe("Keep it greppable.");
    model.typed("And the 2025 archive.");
    model.takeBack("Append speed most.", null);
    expect([view(model).draft, view(model).line]).toEqual(["Append speed most.\nAnd the 2025 archive.", null]);
    await settle();
    expect(await drafts.get(TALK)).toBe("Append speed most.\nAnd the 2025 archive.");
    model.close();
    await drafts.set(TALK, null, { positron: false });
    const positron = new ChatModel(item("chat-discussion", { positron: true }), deps);
    positron.takeBack("Retry the shard on gpu-7.", NOT_SENT);
    expect([view(positron).draft, view(positron).line]).toEqual(["Retry the shard on gpu-7.", NOT_SENT]);
    await settle();
    expect(await drafts.get(TALK)).toBeNull();
  });

  // The Swift routes the flow's text back to the chat's open model by a closure the app sets; here each model is its chat's composer from
  // the moment it is made, and the flow hands the text to the one that is open.
  it("anUndoAfterTheChatClosedReachesTheChatOpenedAgain", async () => {
    f.on("POST", TALK_POST, accepted(H, TALK));
    f.on("DELETE", holdOf(H), cancelled(H, TALK));
    const first = await open(item("chat-discussion"));
    first.typed("Append speed most.");
    await first.send(tap(first));
    await settle();
    first.close();
    expect(flow.strip.get()?.text).toBe(TO_WORKER);
    const again = await open(item("chat-discussion"));
    again.typed("And keep it greppable.");
    await flow.undo();
    await settle();
    expect(f.requests.at(-1)!.method).toBe("DELETE");
    expect([view(again).draft, await drafts.get(TALK)]).toEqual(["Append speed most.\nAnd keep it greppable.", "Append speed most.\nAnd keep it greppable."]);
    again.typed(view(again).draft + "!");
    await settle();
    expect(await drafts.get(TALK)).toBe("Append speed most.\nAnd keep it greppable.!");
  });

  it("aMessageRefusedAtTheFlushComesBackToItsOpenChat", async () => {
    offline = true;
    const model = await open(item("chat-discussion"));
    await settled();                                                  // the first drawing has had its time (W7's Task 22)
    model.typed("Keep it greppable.");
    await model.send(tap(model));
    expect([view(model).line, view(model).draft, posts().length]).toEqual([QUEUED, "", 0]);
    offline = false;
    f.on("POST", TALK_POST, refuses(422, "use_answer_bar", "Use the answer bar."));
    await flow.flush();
    expect([await outbox.all(), posts().length]).toEqual([[], 1]);
    expect([view(model).draft, view(model).line, view(model).bottom]).toEqual(["Keep it greppable.", NOT_SENT, { type: "send" }]);
    await settle();
    expect(await drafts.get(TALK)).toBe("Keep it greppable.");
    // It came back with its id: hera refused it, and the same text goes again under that id as a new tap (D3).
    f.on("POST", TALK_POST, accepted(H, TALK));
    await model.send(tap(model));
    expect(sentBody(-1).message_id).toBe(sentBody(-2).message_id);
  });

  it("herasCopyReplacesJohnsOwn", async () => {
    f.on("POST", TALK_POST, accepted(H, TALK));
    const model = await open(item("chat-discussion"));
    model.typed("Keep it greppable.");
    await model.send(tap(model));
    const echo = view(model).entries[0] as Extract<ChatEntry, { type: "message" }>;
    const copy: ChatMessage = { chat_id: TALK, message_id: echo.message.message_id, seq: 1013, rev: 2, from: "john", via: "app", device_id: DEVICE,
      at: "2026-11-07T22:20:05.000Z", text: "Keep it greppable.", format: "plain", ask: null, binding: "9a8b7c6d5e4f3a2b1c0d9e8f", divider: null,
      after_other_input: false, delivery: { ...delivery("saved", "Saved"), saved_at: "2026-11-07T22:20:05.000Z" }, withheld: false };
    incoming(model, copy);
    expect(view(model).entries).toEqual([{ type: "message", message: copy, folded: false }]);
  });

  it("oneTapSendsOneMessage", async () => {
    const posting = gate("POST", TALK_POST, accepted(H, TALK));
    const model = await open(item("chat-discussion"));
    await settled();
    model.typed("once");
    const at = tap(model);
    const first = model.send(at);
    await posted(1);
    // Two more taps while the first message is on its way.
    const again = model.send(at), chip = model.sendQuickReply("Yes", at);
    await settle();
    posting.open();
    await Promise.all([first, again, chip]);
    expect([posts().length, view(model).draft, view(model).entries.length]).toEqual([1, "", 1]);
  });

  it("textTypedWhileAMessageIsOnItsWayStays", async () => {
    const model = await open(item("chat-discussion"));
    const first = gate("POST", TALK_POST, accepted(H, TALK));
    model.typed("Migrate it.");
    const sending = model.send(tap(model));
    await posted(1);
    model.typed("Migrate it.\nAnd the archive.");
    first.open();
    await sending;
    expect([view(model).draft, view(model).entries.length]).toEqual(["And the archive.", 1]);

    const second = gate("POST", TALK_POST, accepted(G, TALK));
    model.typed("Done?");
    const again = model.send(tap(model));
    await posted(2);
    model.typed("Is it done?");
    second.open();
    await again;
    expect(view(model).draft, "edited meanwhile: it stays whole").toBe("Is it done?");

    // Kept by the outbox: the same.
    const lost = gate("POST", TALK_POST, { fail: true });
    model.typed("Keep it greppable.");
    const keeping = model.send(tap(model));
    await posted(3);
    model.typed("Keep it greppable. Please");
    lost.open();
    await keeping;
    expect([view(model).line, view(model).draft]).toEqual([QUEUED, " Please"]);
  });

  it("offlineAPersonalMessageWaitsInTheOutbox", async () => {
    nextIds = [];
    offline = true;
    hold = 6000;
    const model = await open(item("chat-discussion"));
    model.typed("Keep it greppable.");
    await model.send(tap(model));
    expect(posts()).toHaveLength(0);
    const entries = await outbox.all(), entry = entries[0]!;
    expect(entries).toHaveLength(1);
    expect([entry.kind, entry.target, entry.text, isUuid(entry.id)]).toEqual(["message", TALK, "Keep it greppable.", true]);
    expect([entry.hold_ms, entry.given_at, entry.title]).toEqual([6000, "2026-11-07T22:20:05.000Z", "ingest-worker-3"]);
    expect([view(model).draft, view(model).line, view(model).bottom]).toEqual(["", QUEUED, { type: "next" }]);
    await settle();
    expect([await drafts.get(TALK), view(model).entries]).toEqual([null, []]);
  });

  it("aLostSendWaitsInTheOutboxUnderItsId", async () => {
    nextIds = [];
    f.on("POST", TALK_POST, { fail: true });
    const model = await open(item("chat-discussion"));
    model.typed("Keep it greppable.");
    await model.send(tap(model));
    const sent = sentBodies().map((body) => body.message_id);
    expect(sent).toHaveLength(1);
    expect((await outbox.all()).map((entry) => entry.id)).toEqual(sent);
    expect([view(model).line, view(model).draft]).toEqual([QUEUED, ""]);
  });

  it("theQueuedLineLastsWhileTheMessageWaitsInTheOutbox", async () => {
    // hera's copy of John's message `id`, made at 22:`minute` and saved.
    const saved = (id: string, seq: number, minute: number, text: string): ChatMessage =>
      message(id, seq, { at: time(minute), from: "john", via: "app", text, delivery: delivery("saved") });
    nextIds = [];
    offline = true;
    const model = await open(item("chat-discussion"));
    model.typed("Keep it greppable.");
    await model.send(tap(model));
    const first = (await outbox.all())[0]!.id;
    expect(view(model).line).toBe(QUEUED);
    // A change that lists other messages leaves it.
    const reply = message("m-1000", 1000);
    incoming(model, reply);
    expect(view(model).line).toBe(QUEUED);
    // The outbox's send reached hera, and a change lists hera's copy.
    incoming(model, saved(first, 1001, 21, "Keep it greppable."));
    expect([view(model).line, ids(model)]).toEqual([null, ["m-1000", first]]);
    // The line speaks of the last message queued: an earlier one listed leaves it, and a load that lists it clears it.
    model.typed("And the 2025 archive.");
    await model.send(tap(model));
    const second = (await outbox.all()).find((entry) => entry.id !== first)!.id;
    incoming(model, { ...saved(first, 1001, 21, "Keep it greppable."), rev: 2 });
    expect(view(model).line).toBe(QUEUED);
    f.on("GET", TALK_POST, page([reply, saved(first, 1001, 21, "Keep it greppable."), saved(second, 1002, 22, "And the 2025 archive.")]));
    await model.load();
    expect([view(model).line, ids(model)]).toEqual([null, ["m-1000", first, second]]);
    // A message that leaves the outbox unlisted, sent and not yet listed, or moved back to its composer after 600 s, no
    // longer waits there either.
    model.typed("Then compact.");
    await model.send(tap(model));
    const third = (await outbox.all()).find((entry) => entry.id !== first && entry.id !== second)!.id;
    model.changed(NOTHING);
    expect(view(model).line).toBe(QUEUED);
    // Here another window's flush sent it: hera's page, which the model asks once the message has left unseen, lists it, and
    // its words do not come back (the fix wave's W4).
    f.on("GET", TALK_POST, page([reply, saved(first, 1001, 21, "Keep it greppable."), saved(second, 1002, 22, "And the 2025 archive."),
      saved(third, 1003, 23, "Then compact.")]));
    await outbox.remove(third);
    await flow.refreshQueued();
    expect([view(model).line, ids(model)]).toEqual([null, ["m-1000", first, second]]);
    await settle();
    expect([view(model).line, view(model).draft, ids(model)]).toEqual([null, "", ["m-1000", first, second, third]]);
  });

  it("aSyncLeavesTheLineOfARefusedSend", async () => {
    f.on("POST", TALK_POST, refuses(422, "use_answer_bar", "Use the answer bar."));
    const model = await open(item("chat-discussion"));
    model.typed("A, only if cheap");
    await model.send(tap(model));
    incoming(model, message("m-1000", 1000));
    f.on("GET", TALK_POST, page([message("m-1000", 1000)]));
    await model.load();
    expect([view(model).line, ids(model)]).toEqual(["Use the answer bar.", ["m-1000"]]);
  });

  it("aLostConfirmedMessageStaysInTheComposerAndGoesAgainUnderItsId", async () => {
    nextIds = [];
    f.on("POST", TALK_POST, refuses(422, "confirm_command", "Send as a command?"));
    const model = await open(item("chat-discussion"));
    model.typed("/compact");
    await model.send(tap(model));
    f.on("POST", TALK_POST, { fail: true });
    await settled();
    await model.confirmPrompt();
    // The outbox keeps no confirmation, so the message stays with John.
    expect(await outbox.all()).toEqual([]);
    expect([view(model).draft, view(model).line, view(model).bottom]).toEqual(["/compact", NOT_SENT, { type: "send" }]);
    f.on("POST", TALK_POST, accepted(H, TALK));
    await model.send(tap(model));
    const sent = sentBodies().map((body) => body.message_id);
    expect([sent.length, new Set(sent).size, view(model).line, view(model).draft]).toEqual([3, 1, null, ""]);
  });

  it("offlineAPositronMessageStaysInTheComposer", async () => {
    const model = await open(item("chat-discussion", { positron: true }));
    offline = true;
    model.typed("Retry the shard on gpu-7.");
    await model.send(tap(model));
    expect([posts().length, view(model).draft]).toEqual([0, "Retry the shard on gpu-7."]);
    expect([view(model).line, view(model).bottom]).toEqual([NOT_SENT, { type: "send" }]);
    await settle();
    expect([await outbox.all(), await drafts.get(TALK)]).toEqual([[], null]);
  });

  it("aPositronMessageLostOnItsWayGoesAgainUnderItsId", async () => {
    nextIds = [];
    const model = await open(item("chat-discussion", { positron: true }));
    f.on("POST", TALK_POST, { fail: true });
    model.typed("Retry the shard on gpu-7.");
    await model.send(tap(model));
    expect([view(model).draft, view(model).line]).toEqual(["Retry the shard on gpu-7.", NOT_SENT]);
    expect(await outbox.all()).toEqual([]);
    f.on("POST", TALK_POST, inTurn(accepted(H, TALK), accepted(G, TALK)));
    await model.send(tap(model));
    // Other words are another message, with an id of its own.
    model.typed("Retry it on gpu-8.");
    await model.send(tap(model));
    const sent = sentBodies().map((body) => body.message_id);
    expect([sent.length, sent[0] === sent[1], sent[2] !== sent[0]]).toEqual([3, true, true]);
    await settle();
    expect(await drafts.get(TALK)).toBeNull();
  });

  // Its send and its Send again, each of which begins afresh with no line; the rest is modelRead.test.ts's.
  it("aFetchThatSucceedsClearsTheLineOfOneThatFailed", async () => {
    const reply = message("m-1000", 1000, { text: "Shall I also migrate the 2025 archive now?" });
    const model = await open(item("chat-discussion", { positron: true }), [reply]);
    await settled();
    // A send starts afresh: a failed fetch's line goes, as the last send's does.
    f.on("GET", TALK_POST, { fail: true });
    await model.load();
    expect(view(model).line).toBe(OFFLINE);
    f.on("POST", TALK_POST, accepted(H, TALK));
    await model.sendQuickReply("Yes", tap(model));
    expect([view(model).line, flow.strip.get()?.text]).toEqual([null, TO_WORKER]);
    // Send again too.
    await model.load();
    expect(view(model).line).toBe(OFFLINE);
    f.on("POST", TALK_POST + "/" + HELD + "/resend", accepted(G, TALK, { op: "resend" }));
    await model.resend(HELD, tap(model));
    expect(view(model).line).toBeNull();
  });

  // Its chip, and the strip's line that names the chat or `Positron item`; the rest is modelRead.test.ts's.
  it("aWithheldPositronChatIsFetchedWholeWhenShown", async () => {
    const whole = item("chat-discussion", { positron: true });
    wholes.set(TALK, whole);
    f.on("POST", TALK_POST, inTurn(accepted(H, TALK), accepted(G, TALK)));
    const model = await open(withheldForm(whole));
    await settled();
    await model.sendQuickReply("Yes", tap(model));
    expect(flow.strip.get()?.text).toBe(TO_WORKER);
    model.close();
    // A chat whose text cannot be fetched names no title.
    wholes.delete(TALK);
    const unnamed = await open(withheldForm(whole));
    await settled();
    await unnamed.sendQuickReply("Yes", tap(unnamed));
    expect(flow.strip.get()?.text).toBe("Message to Positron item \u00B7 Undo");
  });

  it("aFetchLeavesTheLineOfAMessageStillInTheComposer", async () => {
    const reply = message("m-1000", 1000, { text: "Shall I also migrate the 2025 archive now?" });
    const model = await open(item("chat-discussion", { positron: true }), [reply]);
    f.on("POST", TALK_POST, { fail: true });
    model.typed("Retry the shard on gpu-7.");
    await model.send(tap(model));
    expect(view(model).line).toBe(NOT_SENT);
    await model.load();
    expect([view(model).line, view(model).draft]).toEqual([NOT_SENT, "Retry the shard on gpu-7."]);
    // A fetch that fails since says so; once one succeeds, the line is the message's again, which still waits.
    f.on("GET", TALK_POST, { fail: true });
    await model.load();
    expect(view(model).line).toBe(OFFLINE);
    f.on("GET", TALK_POST, page([reply]));
    await model.load();
    expect([view(model).line, view(model).bottom]).toEqual([NOT_SENT, { type: "send" }]);
    f.on("POST", TALK_POST, accepted(H, TALK));
    await model.send(tap(model));
    expect([view(model).line, view(model).draft]).toEqual([null, ""]);
  });

  it("sendAgainGoesWithANewResendId", async () => {
    nextIds = [];
    const path = TALK_POST + "/" + HELD + "/resend";
    f.on("POST", path, accepted(H, TALK, { op: "resend" }));
    const model = await open(item("chat-discussion"));
    hold = 6000;
    await model.resend(HELD, tap(model));
    const b = sentBody(0);
    expect([posts()[0]!.path, Object.keys(b).sort()]).toEqual([path, ["hold_ms", "resend_id", "shown_message_id"]]);
    expect([isUuid(String(b.resend_id)), b.hold_ms]).toEqual([true, 6000]);
    expect([view(model).line, flow.strip.get()?.text]).toEqual([null, TO_WORKER]);
    offline = true;
    await model.resend(HELD, tap(model));
    expect([view(model).line, posts().length]).toEqual([OFFLINE, 1]);
    offline = false;
    f.on("POST", path, { fail: true });
    await model.resend(HELD, tap(model));
    expect(view(model).line).toBe(OFFLINE);
    // Each Send again is a new message: nothing is sent again by itself, and no id is used twice.
    const sent = sentBodies().map((body) => body.resend_id);
    expect([sent.length, sent[0] !== sent[1], await outbox.all()]).toEqual([2, true, []]);
  });

  it("sendAgainsOfflineLineGoesOnceHeraAnswers", async () => {
    const path = TALK_POST + "/" + HELD + "/resend";
    // A Positron chat: a fetch that succeeds clears it.
    const positron = await open(item("chat-discussion", { positron: true }));
    offline = true;
    await positron.resend(HELD, tap(positron));
    expect(view(positron).line).toBe(OFFLINE);
    offline = false;
    f.on("GET", TALK_POST, page([message("m-1000", 1000)]));
    await positron.load();
    expect([view(positron).line, ids(positron)]).toEqual([null, ["m-1000"]]);
    // No answer came: the same.
    f.on("POST", path, { fail: true });
    await positron.resend(HELD, tap(positron));
    expect(view(positron).line).toBe(OFFLINE);
    await positron.load();
    expect(view(positron).line).toBeNull();
    positron.close();

    // A personal chat: a change that names it clears it.
    const personal = await open(item("chat-discussion"));
    offline = true;
    await personal.resend(HELD, tap(personal));
    expect(view(personal).line).toBe(OFFLINE);
    incoming(personal, message("m-1001", 1001));
    expect([view(personal).line, ids(personal)]).toEqual([null, ["m-1001"]]);
    personal.close();

    // A change that does not name the chat clears it too, and gives the chat no messages.
    const unnamed = await open(item("chat-discussion"));
    await unnamed.resend(HELD, tap(unnamed));
    expect(view(unnamed).line).toBe(OFFLINE);
    unnamed.heardHera();
    expect([view(unnamed).line, view(unnamed).entries]).toEqual([null, []]);
    unnamed.close();

    // hera's refusal is the send's line, and a change leaves it, whether it names the chat or not.
    offline = false;
    f.on("POST", path, refuses(422, "resend_needs_pane", "Session restarted: answer in the pane."));
    const refused = await open(item("chat-discussion"));
    await refused.resend(HELD, tap(refused));
    refused.changed(NOTHING);
    expect(view(refused).line).toBe("Session restarted: answer in the pane.");
    refused.heardHera();
    expect(view(refused).line).toBe("Session restarted: answer in the pane.");
  });

  it("leavingIsDoneForNowForAChatAndMarkReadForAPage", async () => {
    f.on("POST", "/v1/chats/" + TALK + "/done", accepted(H, TALK, { op: "done" }));
    f.on("POST", "/v1/items/" + PAGE + "/read", accepted(G, PAGE, { op: "read" }));
    const chat = await open(item("chat-discussion"));
    await settled();
    await chat.leave();
    expect([posts().at(-1)!.path, sentBody(-1)]).toEqual(["/v1/chats/" + TALK + "/done", { hold_ms: 3000, write_id: A_WRITE_ID }]);
    expect(flow.strip.get()?.text).toBe("Done for now \u00B7 ingest-worker-3 \u00B7 Undo");
    const pageModel = await open(item("prose-page"));
    await settled();
    await pageModel.leave();
    expect([posts().at(-1)!.path, sentBody(-1).reason]).toEqual(["/v1/items/" + PAGE + "/read", "read"]);
    expect(flow.strip.get()?.text).toBe("Marked read \u00B7 mail-dev \u00B7 Undo");
  });

  it("aSendAndAChipNameTheNewestAgentMessageListedAtTheirTap", async () => {
    f.on("POST", TALK_POST, accepted(H, TALK));
    const model = await open(item("chat-discussion"), [message("m-995", 995, { at: time(1) }), message("m-999", 999, { at: time(2) })]);
    model.typed("Yes, migrate it.");
    await model.send(tap(model));
    // hera lists his message as sent on, out of its hold: a chip takes nothing while a message of his is in its hold (the fix
    // wave's W3), where the Swift's chip goes at once.
    incoming(model, message(M, 1000, { at: "2026-11-07T22:20:05.000Z", from: "john", via: "app", text: "Yes, migrate it.", delivery: delivery("sent", "Sent") }));
    await settled();
    await model.sendQuickReply("Yes", tap(model));
    // His own message, listed last after the first send, is his own.
    expect(ids(model)).toEqual(["m-995", "m-999", M, sentBody(-1).message_id]);
    expect(sentBodies().map((body) => body.shown_message_id)).toEqual(["m-999", "m-999"]);
    model.close();

    // A chat that lists no agent message names none: the key is there, as `null`.
    const none = await open(item("chat-discussion"));
    none.typed("Yes, migrate it.");
    await none.send(tap(none));
    expect(posts()).toHaveLength(3);
    expect(Object.entries(sentBody(-1)).find(([key]) => key === "shown_message_id")).toEqual(["shown_message_id", null]);
    none.close();

    // A Positron chat names the newest message it fetched. Once its text is forgotten it is not listed, and takes no send at all
    // (the design, 7.7 point 6), where the Swift's sends and names none.
    const positron = await open(item("chat-discussion", { positron: true }), [message("m-995", 995)]);
    positron.typed("Retry the shard on gpu-7.");
    await positron.send(tap(positron));
    expect(sentBody(-1).shown_message_id).toBe("m-995");
    positron.forgetPositronText();
    expect([view(positron).entries, tap(positron)]).toEqual([[], null]);
    positron.typed("Retry it on gpu-8.");
    await positron.send(tap(positron));
    expect([posts().length, view(positron).line, view(positron).draft]).toEqual([4, OPENS, "Retry it on gpu-8."]);
  });

  it("aConfirmationsSecondTapKeepsTheFirstTapsValue", async () => {
    const model = await open(item("chat-handover"), rawMessagesOf(CHAT).slice(0, 2));
    const drawn = drawnOf(model);
    model.typed("/compact");
    f.on("POST", POST, { status: 422, json: refusal("confirm_command", "Send as a command?") });
    await model.send(drawn.takeAtTap());
    expect(model.view.get()).toMatchObject({ prompt: { type: "command" }, draft: "/compact" });
    incoming(model, handover[3]!); drawn.commit(model.view.get().entries, true);          // m-2004 joins and is drawn before John confirms
    expect(drawn.takeAtTap()?.shown_message_id).toBe("m-2004");
    expect(view(model).prompt).toEqual({ type: "command" });
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    // The confirmation's Send has waited its time: the rest time, since a message of the session's joined under it by no act of his (J139). At the settle
    // time's end, his own act's time, it takes nothing yet.
    await settled();
    await model.confirmPrompt();
    expect(posts(), "the confirmation's Send inside the rest time sends nothing").toHaveLength(1);
    await clock.advance(REST_MS - SETTLE_MS);
    await model.confirmPrompt();
    const [first, second] = [sentBody(-2), sentBody(-1)];
    expect([first.as_command, first.shown_message_id]).toEqual([false, "m-2002"]);
    expect([second.message_id, second.as_command, second.shown_message_id]).toEqual([first.message_id, true, "m-2002"]);   // the same send
    expect(posts()).toHaveLength(2);
  });

  it("theSameTextSentAgainFromTheComposerIsANewTapUnderTheIdItKept", async () => {
    // A Positron chat, whose message stays in the composer when its call got no answer.
    const whole = item("chat-handover", { positron: true });
    const model = await open(whole, rawMessagesOf(CHAT).slice(0, 2));
    const drawn = drawnOf(model);
    f.on("POST", POST, { fail: true });
    model.typed("Skip them and migrate.");
    await model.send(drawn.takeAtTap());
    expect(view(model)).toMatchObject({ draft: "Skip them and migrate.", line: NOT_SENT });
    // m-2004 joins, by a read the stream's news asks for, and is drawn.
    f.on("GET", POST, page(rawMessagesOf(CHAT)));
    incoming(model, withheld(handover[3]!));
    await settle();
    drawn.commit(view(model).entries, true);
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    await model.send(drawn.takeAtTap());
    expect([sentBody(-1).message_id, sentBody(-1).shown_message_id]).toEqual([sentBody(-2).message_id, "m-2004"]);
    expect(sentBody(-2).shown_message_id).toBe("m-2002");

    // The Swift's own: a confirmed command whose call got no answer stays in the composer, and goes again as a new tap under the id it kept.
    nextIds = [];
    f.on("POST", TALK_POST, refuses(422, "confirm_command", "Send as a command?"));
    const talk = await open(item("chat-discussion"), [message("m-999", 999, { at: time(2) })]);
    talk.typed("/compact");
    await talk.send(tap(talk));
    f.on("POST", TALK_POST, { fail: true });
    await settled();
    await talk.confirmPrompt();
    expect([view(talk).draft, view(talk).line]).toEqual(["/compact", NOT_SENT]);
    incoming(talk, message("m-1001", 1001, { at: time(3) }));
    f.on("POST", TALK_POST, accepted(G, TALK));
    await talk.send(tap(talk));
    const sent = sentBodies().slice(2);
    expect([sent.length, new Set(sent.map((body) => body.message_id)).size]).toEqual([3, 1]);
    expect(sent.map((body) => body.shown_message_id)).toEqual(["m-999", "m-999", "m-1001"]);
  });

  it("theOutboxKeepsTheTapsValueWhateverTheChatTakesSince", async () => {
    const model = await open(item("chat-handover"), rawMessagesOf(CHAT).slice(0, 2));
    const drawn = drawnOf(model);
    offline = true; model.typed("And the cache size?");
    await model.send(drawn.takeAtTap());
    expect(model.view.get()).toMatchObject({ draft: "", line: "Queued: sends when hera answers", bottom: { type: "next" } });
    expect((await outbox.all()).map((e) => [e.kind, e.target, e.text, e.shown_message_id])).toEqual([["message", CHAT, "And the cache size?", "m-2002"]]);
    const entry = (await outbox.all())[0]!;
    expect(posts()).toHaveLength(0);
    incoming(model, handover[3]!); drawn.commit(model.view.get().entries, true);
    offline = false; f.on("POST", POST, { status: 202, json: ACCEPTED });
    await flow.flush();
    expect(sentBody(-1).shown_message_id).toBe("m-2002");            // however late, and whatever the chat has taken since
    expect([posts().length, sentBody(-1).message_id]).toEqual([1, entry.id]);

    // A second message, tapped now that the list drew m-2004, and lost on its way: the entry it leaves names its own tap's value.
    f.on("POST", POST, { fail: true });
    model.typed("And the 2025 archive.");
    await model.send(drawn.takeAtTap());
    expect((await outbox.all()).map((e) => e.shown_message_id)).toEqual(["m-2004"]);
    model.close();

    // A chat that lists none, offline: its entry names none, and its flush sends `null`.
    offline = true;
    const none = await open(item("chat-discussion"));
    none.typed("Keep it greppable.");
    await none.send(tap(none));
    expect((await outbox.all()).filter((e) => e.target === TALK).map((e) => e.shown_message_id)).toEqual([null]);
    offline = false;
    f.on("POST", POST, { status: 202, json: ACCEPTED });             // the first chat's second message goes first, in its turn
    f.on("POST", TALK_POST, accepted(G, TALK));
    await flow.flush();
    const flushed = posts().filter((request) => request.path === TALK_POST);
    expect(flushed).toHaveLength(1);
    expect(Object.entries(JSON.parse(new TextDecoder().decode(flushed[0]!.body)) as Record<string, unknown>).find(([key]) => key === "shown_message_id"))
      .toEqual(["shown_message_id", null]);
  });

  it("aSendLostOnItsWayLeavesTheTapsValueInTheOutbox", async () => {
    const model = await open(item("chat-handover"), rawMessagesOf(CHAT).slice(0, 2));
    const drawn = drawnOf(model);
    f.on("POST", POST, { fail: true });
    model.typed("And the cache size?");
    await model.send(drawn.takeAtTap());
    incoming(model, handover[3]!); drawn.commit(view(model).entries, true);
    expect((await outbox.all()).map((e) => [e.id, e.shown_message_id])).toEqual([[sentBody(-1).message_id, "m-2002"]]);
    expect(view(model).line).toBe(QUEUED);
    model.close();

    // The Swift's own: what joins while the POST is out changes nothing.
    const lost = gate("POST", TALK_POST, { fail: true });
    const talk = await open(item("chat-discussion"), [message("m-999", 999, { at: time(2) })]);
    talk.typed("Keep it greppable.");
    const sending = talk.send(tap(talk));
    await posted(2);
    incoming(talk, message("m-1001", 1001, { at: time(3) }));
    expect(tap(talk)?.shown_message_id).toBe("m-1001");
    lost.open();
    await sending;
    expect(view(talk).line).toBe(QUEUED);
    expect((await outbox.all()).filter((e) => e.target === TALK).map((e) => e.shown_message_id)).toEqual(["m-999"]);
    expect(sentBody(-1).shown_message_id).toBe("m-999");
  });

  it("sendAgainNamesWhatTheChatListsAtItsOwnTap", async () => {
    const path = POST + "/" + JOHNS + "/resend";
    const model = await open(item("chat-handover"), rawMessagesOf(CHAT));
    const drawn = drawnOf(model);
    f.on("POST", path, accepted(H, CHAT, { op: "resend" }));
    await model.resend("8e9f0a1b-2c3d-4e4f-9a5b-6c7d8e9f0a1b", drawn.takeAtTap());
    expect(sentBody(-1)).toEqual({ resend_id: M, hold_ms: 3000, shown_message_id: "m-2004" });     // never what the original was written under
    expect(flow.strip.get()!.text).toBe("Message to archive-migrate \u00B7 Undo");
    // Its Undo puts nothing in the composer.
    f.on("DELETE", holdOf(H), cancelled(H, CHAT, "resend"));
    await flow.undo();
    await settle();
    expect([view(model).draft, flow.strip.get()]).toEqual(["", null]);
    // A refusal shows hera's line.
    f.on("POST", path, refuses(409, "resend_unavailable", "Nothing to send again."));
    await model.resend(JOHNS, drawn.takeAtTap());
    expect(view(model).line).toBe("Nothing to send again.");
    // Offline: the connection's line, and no request.
    const sent = posts().length;
    offline = true;
    await model.resend(JOHNS, drawn.takeAtTap());
    expect([view(model).line, posts().length]).toEqual([OFFLINE, sent]);
    offline = false;
    model.close();

    // The Swift's own: each Send again names what the list drew at its own tap, never what the message was written under.
    const talkPath = TALK_POST + "/" + HELD + "/resend";
    f.on("POST", talkPath, accepted(G, TALK, { op: "resend" }));
    const talk = await open(item("chat-discussion"), [message("m-999", 999, { at: time(1) }),
      message(HELD, 1000, { at: time(2), from: "john", delivery: delivery("held_unsent", null, true) }), message("m-1001", 1001, { at: time(3) })]);
    await talk.resend(HELD, tap(talk));
    expect(sentBody(-1).shown_message_id).toBe("m-1001");            // not m-999, under which he wrote it
    incoming(talk, message("m-1002", 1002, { at: time(4) }));
    await talk.resend(HELD, tap(talk));
    expect([posts().filter((request) => request.path === talkPath).length, sentBody(-1).shown_message_id]).toEqual([2, "m-1002"]);
    // Offline at the tap: nothing is posted.
    offline = true;
    await talk.resend(HELD, tap(talk));
    expect(posts().filter((request) => request.path === talkPath)).toHaveLength(2);
    offline = false;
    talk.close();
    // A chat that lists no agent message names none.
    const none = await open(item("chat-discussion"));
    await none.resend(HELD, tap(none));
    expect(Object.entries(sentBody(-1)).find(([key]) => key === "shown_message_id")).toEqual(["shown_message_id", null]);
  });
});

// The Swift's fake gateway captures as hera does, and its director takes or
// holds a turn; here hera's part is scripted, and each case holds what the
// model sends and what it shows of what hera then lists. What the director
// did with a turn is the gateway's own tests', and the browser's rows.
describe("HandoverChatContractTests.swift", () => {
  // hera's copy of John's message `id` of the plan's chat, made at the tap, as `state` with `line` under it.
  const johns = (id: string, text: string, state: string, line: string, over: Partial<ChatMessage> = {}, resend: boolean = false): ChatMessage =>
    ({ ...message(id, 2010, { chat: CHAT, at: "2026-11-07T22:20:05.000Z", from: "john", via: "app", text, delivery: delivery(state, line, resend) }),
      device_id: DEVICE, binding: "1f2e3d4c5b6a79880a1b2c3d", ...over });

  it("theChatListsTheRowMessagesAndAReplyUnderTheNewestIsTaken", async () => {
    nextIds = [];
    f.on("POST", POST, accepted(H, CHAT));
    const c = await open(item("chat-handover"), rawMessagesOf(CHAT));
    expect(ids(c)).toEqual(["m-2001", "m-2002", JOHNS, "m-2004"]);
    expect([tap(c)?.shown_message_id, view(c).quickReplies]).toEqual(["m-2004", ["Yes", "No"]]);
    await settled();
    await c.sendQuickReply("Yes", tap(c));
    const sent = sentBody(-1), id = String(sent.message_id);
    expect([sent.shown_message_id, posts().at(-1)!.path]).toEqual(["m-2004", POST]);
    incoming(c, johns(id, "Yes", "sent", "Sent 14:20:09"));
    const mine = listedMessage(c, id)!;
    expect([mine.delivery?.state, mine.delivery?.line, mine.delivery?.resend]).toEqual(["sent", "Sent 14:20:09", false]);
    expect([ids(c).at(-1), tap(c)?.shown_message_id]).toEqual([id, "m-2004"]);
    c.close();
    // Send again on the fixture's held turn names the same message.
    f.on("POST", POST + "/" + JOHNS + "/resend", accepted(G, CHAT, { op: "resend" }));
    const d = await open(item("chat-handover"), rawMessagesOf(CHAT));
    await d.resend(JOHNS, tap(d));
    const again = sentBody(-1), resendId = String(again.resend_id);
    expect([again.shown_message_id, isUuid(resendId)]).toEqual(["m-2004", true]);
    incoming(d, johns(resendId, "Migrate tonight.", "sent", "Sent 14:20:13", { seq: 2011 }), { ...handover[2]!, rev: 2, delivery: delivery("held_unsent", "Held: nothing sent") });
    expect(listedMessage(d, resendId)?.delivery?.line).toBe("Sent 14:20:13");
    expect(listedMessage(d, JOHNS)?.delivery?.resend).toBe(false);
  });

  it("aMessageSentLateFromTheOutboxIsNotPutToAMessageThatCameAfterItsTap", async () => {
    nextIds = [];
    // Offline at the tap.
    offline = true;
    const before = await open(item("chat-handover"), rawMessagesOf(CHAT));
    before.typed("Migrate tonight.");
    await before.send(tap(before));
    expect([view(before).line, posts().length]).toEqual([QUEUED, 0]);
    const entry = (await outbox.all())[0]!;
    expect(entry.shown_message_id).toBe("m-2004");
    before.close();
    flow.close();
    // The session says more, and the page is loaded again five minutes on, live: its read of the chat brings the newer message.
    const newer = message("m-2010", 2010, { chat: CHAT, at: "2026-11-07T22:22:00.000Z", text: "Two more files fail.\n\nStop the migration?" });
    await clock.advance(300_000);
    offline = false;
    const laterOutbox = new Outbox(db, DEVICE), laterFlow = await flowOver({ outbox: laterOutbox });
    const c = await open(item("chat-handover"), [...rawMessagesOf(CHAT), newer], depsOver(laterFlow, laterOutbox));
    expect(tap(c)?.shown_message_id).toBe("m-2010");
    expect((await laterOutbox.all()).map((one) => one.id)).toEqual([entry.id]);
    f.on("POST", POST, accepted(H, CHAT, { due_at: "2026-11-07T22:25:08.000Z" }));
    await laterFlow.flush();
    expect(posts()).toHaveLength(1);
    expect([sentBody(0).message_id, sentBody(0).shown_message_id]).toEqual([entry.id, "m-2004"]);
    // hera holds it, since the session has moved past the message it names; nothing was typed under the later question.
    incoming(c, johns(entry.id, "Migrate tonight.", "held_unsent", "Held: nothing sent", { seq: 2011 }, true));
    const mine = listedMessage(c, entry.id)!;
    expect([mine.delivery?.state, mine.delivery?.line, mine.delivery?.resend]).toEqual(["held_unsent", "Held: nothing sent", true]);
    expect(view(c).entries.every((one) => one.type !== "message" || one.message.delivery?.state !== "sent")).toBe(true);
    // Send again names what the list drew at its own tap.
    f.on("POST", POST + "/" + entry.id + "/resend", accepted(G, CHAT, { op: "resend", due_at: "2026-11-07T22:25:12.000Z" }));
    await c.resend(entry.id, tap(c));
    const again = sentBody(-1), resendId = String(again.resend_id);
    expect(again.shown_message_id).toBe("m-2010");
    incoming(c, johns(resendId, "Migrate tonight.", "sent", "Sent 14:25:13", { seq: 2012 }));
    const resent = listedMessage(c, resendId)!;
    expect([resent.delivery?.state, resent.delivery?.line]).toEqual(["sent", "Sent 14:25:13"]);
  });

  it("aReplyUnderAPageTheDirectorDoesNotHoldIsSentByTheDirectRoute", async () => {
    nextIds = [];
    f.on("POST", POST, accepted(H, CHAT));
    const c = await open(item("chat-handover"), rawMessagesOf(CHAT));
    // A prose question of the session's joins the chat as a message of the agent's.
    incoming(c, { ...message("m-2010", 2010, { chat: CHAT, at: "2026-11-07T22:10:00.000Z", text: "Which window, 22:00 or 02:00?" }), ask: "Which window, 22:00 or 02:00?" });
    const shown = tap(c)!.shown_message_id;
    expect([shown, ids(c).at(-1)]).toEqual(["m-2010", "m-2010"]);
    c.typed("02:00.");
    await c.send(tap(c));
    const sent = sentBody(-1), id = String(sent.message_id);
    expect(sent.shown_message_id).toBe("m-2010");
    // The app names the page as it names any newest message, and shows hera's line and no other.
    incoming(c, johns(id, "02:00.", "sent", "Sent; no reply matched yet", { seq: 2011, binding: null }));
    const mine = listedMessage(c, id)!;
    expect([mine.delivery?.state, mine.delivery?.line, mine.delivery?.resend, mine.binding]).toEqual(["sent", "Sent; no reply matched yet", false, null]);
    expect([view(c).line, posts().map((request) => request.path)]).toEqual([null, [POST]]);
    // The session's reply joins the chat, and is what the next message names.
    incoming(c, johns(id, "02:00.", "replied", "Replied 14:20:30", { seq: 2011, rev: 2, binding: null }),
      message("m-2012", 2012, { chat: CHAT, at: "2026-11-07T22:20:30.000Z", text: "02:00 it is." }));
    expect(listedMessage(c, id)?.delivery?.state).toBe("replied");
    expect([tap(c)?.shown_message_id, ids(c).at(-1)]).toEqual(["m-2012", "m-2012"]);
  });

  // The Swift posts the message by its client; here a chat that lists no agent message sends it, and names none.
  it("aReplyThatNamesNoMessageReadsHeldWithSendAgain", async () => {
    nextIds = [];
    f.on("POST", POST, accepted(H, CHAT));
    const c = await open(item("chat-handover"), []);
    c.typed("Yes.");
    await c.send(tap(c));
    const sent = sentBody(-1), id = String(sent.message_id);
    expect(Object.entries(sent).find(([key]) => key === "shown_message_id")).toEqual(["shown_message_id", null]);
    incoming(c, johns(id, "Yes.", "held_unsent", "Held: nothing sent", {}, true));
    const mine = listedMessage(c, id)!;
    expect([mine.delivery?.state, mine.delivery?.line, mine.delivery?.resend]).toEqual(["held_unsent", "Held: nothing sent", true]);
    expect(posts()).toHaveLength(1);                                  // the app sent nothing by itself
  });
});

describe("SendAgainContractTests.swift", () => {
  const path = (id: string): string => PROSE_POST + "/" + id + "/resend";
  const prose = messagesOf(PROSE);
  const original = prose.find((one) => one.message_id === NOT_SENT_ONE)!;

  it("sendAgainIsHeldUnderANewIdAndUndoReturnsNothing", async () => {
    nextIds = [];
    f.on("POST", path(NOT_SENT_ONE), accepted(H, PROSE, { op: "resend" }));
    f.on("DELETE", holdOf(H), cancelled(H, PROSE, "resend"));
    const c = await open(item("prose-chat"), rawMessagesOf(PROSE));
    expect(listedMessage(c, NOT_SENT_ONE)?.delivery?.resend).toBe(true);
    await c.resend(NOT_SENT_ONE, tap(c));
    expect(posts().map((request) => request.path)).toEqual([path(NOT_SENT_ONE)]);
    const body = sentBody(0), resendId = String(body.resend_id);
    expect([isUuid(resendId), resendId === resendId.toLowerCase(), resendId !== NOT_SENT_ONE]).toEqual([true, true, true]);
    expect([Object.keys(body).sort(), body.hold_ms]).toEqual([["hold_ms", "resend_id", "shown_message_id"], 3000]);
    expect([view(c).line, flow.strip.get()?.text]).toEqual([null, TO_PIPELINE]);

    // hera stores John's new message under the resend id, in its hold, and the original offers Send again no longer.
    const again: ChatMessage = { ...original, message_id: resendId, seq: 1011, at: "2026-11-07T22:20:05.000Z",
      delivery: { ...delivery("in_hold"), hold_id: H, due_at: "2026-11-07T22:20:08.000Z" } };
    incoming(c, again, { ...original, rev: 2, delivery: { ...original.delivery!, resend: false } });
    const listed = listedMessage(c, resendId)!;
    expect([listed.from, listed.text, listed.delivery?.state]).toEqual(["john", "Keep it greppable.", "in_hold"]);
    expect(listedMessage(c, NOT_SENT_ONE)?.delivery?.resend).toBe(false);

    await flow.undo();
    await settle();
    incoming(c, { ...again, rev: 2, delivery: delivery("cancelled") }, { ...original, rev: 3 });
    expect([view(c).draft, flow.strip.get()]).toEqual(["", null]);
    // The undone message is hera's `cancelled`, which the chat does not list; the original offers Send again again.
    expect(listedMessage(c, resendId)).toBeNull();
    expect(listedMessage(c, NOT_SENT_ONE)?.delivery?.resend).toBe(true);
  });

  it("aSessionNoLongerListedSaysSo", async () => {
    f.on("POST", path(NOT_SENT_ONE), refuses(422, "resend_needs_pane", "Not sent: the session is no longer listed."));
    const c = await open(item("prose-chat"), rawMessagesOf(PROSE));
    await c.resend(NOT_SENT_ONE, tap(c));
    expect(view(c).line).toBe("Not sent: the session is no longer listed.");
    expect([flow.strip.get(), view(c).draft]).toEqual([null, ""]);
  });

  // The Swift's fake refuses by its own catalog once no other item names the chat's session; whether a session is listed is hera's
  // to say, and the model makes its one call and shows hera's line whatever the stream brought of other items.
  it("aSessionNoOtherItemNamesIsNoLongerListed", async () => {
    f.on("POST", path(NOT_SENT_ONE), refuses(422, "resend_needs_pane", "Not sent: the session is no longer listed."));
    const c = await open(item("prose-chat"), rawMessagesOf(PROSE));
    c.changed(NOTHING);
    await c.resend(NOT_SENT_ONE, tap(c));
    expect(view(c).line).toBe("Not sent: the session is no longer listed.");
    expect([posts().map((request) => request.path), flow.strip.get()]).toEqual([[path(NOT_SENT_ONE)], null]);
  });

  it("nothingToSendAgainShowsHerasLine", async () => {
    f.on("POST", path(QUEUED_ONE), refuses(409, "resend_unavailable", "Nothing to send again."));
    const c = await open(item("prose-chat"), rawMessagesOf(PROSE));
    expect(listedMessage(c, QUEUED_ONE)?.delivery?.resend).toBe(false);
    await c.resend(QUEUED_ONE, tap(c));
    expect(posts().map((request) => request.path)).toEqual([path(QUEUED_ONE)]);
    expect(view(c).line).toBe("Nothing to send again.");
    expect(flow.strip.get()).toBeNull();
  });
});

describe("ProseChatContractTests.swift", () => {
  it("aProseChatTakesTextOnTheDirectRoute", async () => {
    f.on("POST", PROSE_POST, accepted(H, PROSE));
    const c = await open(item("prose-chat"), rawMessagesOf(PROSE));
    expect(view(c).bottom).toEqual({ type: "doneForNow" });
    const firstAgent = view(c).entries.find((entry) => entry.type === "message" && entry.message.from === "agent") as Extract<ChatEntry, { type: "message" }>;
    expect(firstAgent.message.ask).toBe("Which constraints matter to you for the archive format: size, append speed, or ease of reading by hand?");
    c.typed("Append speed most, size least. Keep it greppable.");
    expect(view(c).bottom).toEqual({ type: "send" });
    await c.send(tap(c));
    expect(posts().map((request) => request.path)).toEqual([PROSE_POST]);
    expect(flow.strip.get()?.text).toBe(TO_PIPELINE);
    expect([view(c).draft, view(c).bottom]).toEqual(["", { type: "next" }]);
  });

  it("aDirectRoutesLinesShowAsHeraWroteThem", async () => {
    const c = await open(item("prose-chat"), rawMessagesOf(PROSE), depsOver(flow, outbox, "America/Los_Angeles"));
    expect(listedMessage(c, QUEUED_ONE)?.delivery?.line).toBe("Queued; the session is working");
    const notSent = listedMessage(c, NOT_SENT_ONE);
    expect([notSent?.delivery?.line, notSent?.delivery?.resend]).toEqual(["Not sent: the session is working", true]);
    const dividers = view(c).entries.flatMap((entry) => (entry.type === "divider" ? [entry.text] : []));
    expect(dividers).toEqual(["Session restarted 14:10: new conversation"]);
  });

  // The Swift makes the chat by `POST /v1/chats`, which is the session's to call; here the chat is the item hera names for it, out of the stream.
  it("anEmptyChatOutOfTheStreamLeavesWithoutAWrite", async () => {
    const made = "chat:7e8f9a0b-1794020000";
    const c = await open(item("prose-chat", { id: made, stream: null }));
    expect([view(c).entries, view(c).bottom]).toEqual([[], { type: "next" }]);
    await settled();
    await c.leave();
    expect([posts(), flow.strip.get()]).toEqual([[], null]);
    c.typed("x");
    expect(view(c).bottom).toEqual({ type: "send" });
  });
});

// The Swift runs the app whole, whose chat models are the session's to keep
// (the chats of a pairing); here a model of the pairing meets the
// revocation as the app makes it: the flow closed, the stores ended and
// wiped.
describe("InboxAppContractTests.swift", () => {
  it("aChatWhosePairingHasEndedRefusesAMessageItWouldKeepOffline", async () => {
    const chat = await open(item("chat-discussion"), rawMessagesOf(TALK));
    const at = tap(chat);
    await revoke();
    offline = true;
    chat.typed("Status?");
    await chat.send(at);
    expect(view(chat).line).toBe(REVOKED);
    await settle();
    expect([posts(), await recordsOf("outbox"), await recordsOf("drafts")]).toEqual([[], [], []]);
  });

  it("aChatMessageOnItsWayWhenTheDeviceIsRevokedIsNotKept", async () => {
    const lost = gate("POST", TALK_POST, { fail: true });
    const chat = await open(item("chat-discussion"), rawMessagesOf(TALK));
    chat.typed("Migrate it.");
    await settle();
    const sending = chat.send(tap(chat));
    await posted(1);
    await revoke();
    lost.open();
    await sending;
    await settle();
    expect([await recordsOf("outbox"), await recordsOf("drafts")]).toEqual([[], []]);
    expect(view(chat).line).toBe(REVOKED);
  });
});

// J253 (John, 2026-12-21: "I created a predefined response button so that when I click it, it sends a predefined text,
// but you ask me for confirmation before sending that text. I don't want confirmation. I want pressing the button to
// immediately send that text."). One of his own quick replies (the look's section 8) is sent at once, as written, and is
// asked nothing of a command. A text that reads as a command by hera's rule, its first character that is no white space
// `!` or `/`, goes with `as_command` at its first send; where her rule reads a command that the page's does not, her
// question is answered at once, under the message's id and with its first tap's value, as the confirmation's Send
// answers it, and no view of the model holds it, whether or not the model's screen still stands. A steward's control's
// confirmation is asked of him as of any message (the coordinator's ruling on the review of CC-227; the design's SEC-1).
// A reply that comes back to the composer goes as it would have at his tap when Send sends exactly its text again under
// its id. The hold and its Undo stay. A text typed in the composer, and a chip of the chat's own, keep their
// confirmations.
describe("his own quick replies go at once (J253)", () => {
  const effect = "pause ingest-steward: it stops nudging and offering", CONTROL = "Confirm: " + effect + ".";
  // What closing a steward's topic does, as hera's question names it (C11.6).
  const TOPIC = "close the topic +nix-config";

  // A model of the plan's chat, listed, its first listing's wait over, and the questions its view holds from here on, in their order.
  async function settledChat(): Promise<{ model: ChatModel; asked: ChatPrompt[] }> {
    const model = await open(item("chat-handover"), rawMessagesOf(CHAT));
    await settled();
    const asked: ChatPrompt[] = [];
    model.view.subscribe((now) => {
      if (now.prompt !== null) asked.push(now.prompt);
    });
    return { model, asked };
  }

  it("aQuickReplyThatReadsAsACommandIsPostedAsOneAtOnceAndAsksNothing", async () => {
    const { model, asked } = await settledChat();
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    expect(await model.sendOwnReply("/compact", tap(model))).toBe(false);
    expect(sentBodies().map((body) => [body.message_id, body.text, body.as_command, body.confirm, body.shown_message_id])).toEqual([[M, "/compact", true, null, "m-2004"]]);
    expect([asked, view(model).prompt, view(model).line]).toEqual([[], null, null]);
    // The hold and its Undo stay: they are no question.
    expect(flow.strip.get()).toMatchObject({ text: TO_ARCHIVE, undoable: true, holdId: H });
  });

  it("aQuickReplyGoesAsACommandExactlyWhereHerasRuleReadsItsTextAsOne", async () => {
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    const texts: [string, boolean][] = [["/compact", true], ["  !ls -la", true], ["\t/status", true], ["Noted, go on.", false], ["Run /compact", false], ["?/", false]];
    for (const [text, command] of texts) {
      const model = await open(item("chat-handover"), rawMessagesOf(CHAT));
      await settled();
      await model.sendOwnReply(text, tap(model));
      // The text goes as written, its white space too.
      expect([sentBody(-1).text, sentBody(-1).as_command, sentBody(-1).confirm, view(model).prompt], JSON.stringify(text)).toEqual([text, command, null, null]);
    }
    expect(posts()).toHaveLength(texts.length);
  });

  // hera's rule reads a command where the page's reads none (her `outbound` and the page's `sanitized` may part on a
  // character): her question is answered at once, as a command, under the same id and with the same tap's value, and
  // nothing is drawn.
  it("aCommandHerRuleReadsWhereThePagesReadsNoneIsConfirmedAtOnceAndNothingIsDrawn", async () => {
    const { model, asked } = await settledChat();
    f.on("POST", POST, inTurn(refuses(422, "confirm_command", "Send as a command?"), { status: 202, json: ACCEPTED }));
    await model.sendOwnReply("Status, please.", tap(model));
    const [first, second] = sentBodies();
    expect([first?.as_command, first?.confirm]).toEqual([false, null]);
    expect(second).toEqual({ ...first, as_command: true });
    expect([posts().length, asked, view(model).prompt, view(model).line]).toEqual([2, [], null, null]);
    expect(flow.strip.get()).toMatchObject({ text: TO_ARCHIVE, undoable: true, holdId: H });
  });

  // The review's finding of 2026-12-21: his list serves every chat, and `Close it out` tapped in a steward's chat is her
  // control `close`, whose question names the topic it closes. That is asked of him, as of any message: hera's question
  // stands over the chat, nothing goes while it does, nor at a confirmation inside its wait, nor once it is cancelled; and
  // once he confirms it, the message goes under its id with `confirm` naming the control.
  it("aQuickReplyThatReadsAsAStewardsControlDrawsHerConfirmationAndSendsNothingUntilHeConfirms", async () => {
    const { model, asked } = await settledChat();
    const question: ChatPrompt = { type: "control", name: "close", effect: TOPIC };
    const asks = refuses(422, "confirm_control", "Confirm: " + TOPIC + ".", { control: "close", effect: TOPIC });
    f.on("POST", POST, inTurn(asks, asks, { status: 202, json: ACCEPTED }));
    await model.sendOwnReply("Close it out", tap(model));
    expect([sentBodies().map((body) => [body.message_id, body.text, body.as_command, body.confirm]), view(model).prompt])
      .toEqual([[[M, "Close it out", false, null]], question]);
    expect(promptQuestion(question)).toBe("Confirm: " + TOPIC + ".");
    // Nothing more goes while the question stands, nor by a confirmation inside its wait; nor once it is cancelled.
    await model.confirmPrompt();
    expect(posts()).toHaveLength(1);
    model.cancelPrompt();
    await settled();
    expect([posts().length, view(model).prompt]).toEqual([1, null]);
    // Tapped again, a new tap under a new id, as for any message whose question was cancelled, and asked again; confirmed once
    // its wait is over, it goes under that tap's id, `confirm` naming the control.
    await model.sendOwnReply("Close it out", tap(model));
    expect([posts().length, view(model).prompt]).toEqual([2, question]);
    await settled();
    await model.confirmPrompt();
    const ids = sentBodies().map((body) => body.message_id);
    expect([ids, ids[1] === M]).toEqual([[M, ids[1], ids[1]], false]);
    expect(sentBodies().map((body) => [body.as_command, body.confirm])).toEqual([[false, null], [false, null], [false, "close"]]);
    expect([view(model).prompt, asked.length > 0 && asked.every((one) => one.type === "control")]).toEqual([null, true]);
  });

  // hera asks first whether it goes as a command, where her rule reads one and the page's does not, and then for a
  // control: the command is given at once, the control is asked of him, and his confirmation sends it with both.
  it("aCommandHerRuleReadsIsConfirmedAtOnceAndAControlAfterItIsAskedOfHim", async () => {
    const { model, asked } = await settledChat();
    f.on("POST", POST, inTurn(refuses(422, "confirm_command", "Send as a command?"), refuses(422, "confirm_control", CONTROL, { control: "pause", effect }),
      { status: 202, json: ACCEPTED }));
    await model.sendOwnReply("pause", tap(model));
    expect(sentBodies().map((body) => [body.message_id, body.as_command, body.confirm])).toEqual([[M, false, null], [M, true, null]]);
    expect(view(model).prompt).toEqual({ type: "control", name: "pause", effect });
    await settled();
    await model.confirmPrompt();
    expect(sentBodies().map((body) => [body.message_id, body.as_command, body.confirm, body.shown_message_id])).toEqual([
      [M, false, null, "m-2004"], [M, true, null, "m-2004"], [M, true, "pause", "m-2004"]]);
    expect([view(model).prompt, asked.length > 0 && asked.every((one) => one.type === "control")]).toEqual([null, true]);
  });

  // A command's question of a reply that went as one, which hera's rule never asks: her line under the composer, asked of
  // no one, and nothing goes round again.
  it("aCommandsQuestionOfAReplyThatWentAsOneIsHerLineAndNothingIsAsked", async () => {
    const { model, asked } = await settledChat();
    f.on("POST", POST, refuses(422, "confirm_command", "Send as a command?"));
    await model.sendOwnReply("/compact", tap(model));
    expect([posts().length, sentBody(-1).as_command, view(model).prompt, view(model).line, asked]).toEqual([1, true, null, "Send as a command?", []]);
  });

  it("aTypedCommandInTheComposerStillAsksSendAsACommandAndSoDoesAChipOfTheChatsOwn", async () => {
    const { model, asked } = await settledChat();
    f.on("POST", POST, refuses(422, "confirm_command", "Send as a command?"));
    model.typed("/compact");
    await model.send(tap(model));
    expect([sentBody(-1).as_command, view(model).prompt]).toEqual([false, { type: "command" }]);
    expect(promptQuestion({ type: "command" })).toBe("Send as a command?");
    expect(posts()).toHaveLength(1);
    model.cancelPrompt();
    model.typed("");
    await settled();
    // A chip of the chat's own, hera's word, keeps the question as before: only his own replies changed.
    await model.sendQuickReply("/compact", tap(model));
    expect([posts().length, sentBody(-1).as_command, view(model).prompt]).toEqual([2, false, { type: "command" }]);
    expect(asked).toEqual([{ type: "command" }, { type: "command" }]);
  });

  // CC-236 (J253): a reply that goes as a command, tapped while hera cannot be reached, waits in the outbox as one that is
  // no command does, its entry marked `as_command`, and goes by itself, as a command and asking nothing, once she answers.
  // Until CC-236 it waited in no outbox and came back to the composer, `Not sent`.
  it("aCommandReplyTappedWhileHeraCannotBeReachedWaitsInTheOutboxAndGoesByItselfAsOne", async () => {
    const { model, asked } = await settledChat();
    offline = true;
    await model.sendOwnReply("/compact", tap(model));
    expect([posts(), (await outbox.all()).map((entry) => [entry.text, entry.as_command]), view(model).draft, view(model).line])
      .toEqual([[], [["/compact", true]], "", QUEUED]);
    offline = false;
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    await flow.flush();
    expect(sentBodies().map((body) => [body.message_id, body.text, body.as_command, body.confirm])).toEqual([[M, "/compact", true, null]]);
    expect([await outbox.all(), view(model).prompt, asked]).toEqual([[], null, []]);
  });

  // And one whose send got no answer waits there too, marked tried, and goes again by itself under its id, as a command.
  it("aCommandReplyWhoseSendGotNoAnswerWaitsInTheOutboxAndGoesAgainUnderItsIdAsOne", async () => {
    const lost = await open(item("chat-handover"), rawMessagesOf(CHAT));
    await settled();
    f.on("POST", POST, { fail: true });
    await lost.sendOwnReply("/status", tap(lost));
    const first = sentBody(-1);
    expect([first.as_command, (await outbox.all()).map((entry) => [entry.id, entry.as_command]), view(lost).draft, view(lost).line])
      .toEqual([true, [[first.message_id, true]], "", QUEUED]);
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    await flow.flush();
    expect([sentBody(-1).message_id, sentBody(-1).as_command, view(lost).prompt, await outbox.all()]).toEqual([first.message_id, true, null, []]);
  });

  // One that waited there for ten minutes goes by itself no more: it comes back to the composer, under its id and as his own still, so that
  // Send of exactly that text goes as a command and asks nothing (the skeptic's finding on CC-236).
  it("aCommandReplyThatWaitedTenMinutesInTheOutboxComesBackAsHisOwnAndAsksNothing", async () => {
    const { model, asked } = await settledChat();
    offline = true;
    await model.sendOwnReply("/compact", tap(model));
    expect(view(model).line).toBe(QUEUED);
    await clock.advance(600_000);
    await flow.moveExpiredMessages(clock.now());
    expect([await outbox.all(), view(model).draft, view(model).line]).toEqual([[], "/compact", NOT_SENT]);
    offline = false;
    model.heardHera();
    await settle();
    await settled();
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    await model.send(tap(model));
    expect([view(model).prompt, asked]).toEqual([null, []]);
    expect(sentBodies().map((body) => [body.message_id, body.text, body.as_command, body.confirm])).toEqual([[M, "/compact", true, null]]);
    expect(view(model).draft).toBe("");
  });

  // A text he typed in the composer that waited there as long keeps its confirmation: where hera reads a command in it, he is asked.
  it("aTypedTextThatWaitedTenMinutesInTheOutboxIsAskedOfAsEver", async () => {
    const { model } = await settledChat();
    offline = true;
    model.typed("Status, please.");
    await model.send(tap(model));
    expect(view(model).line).toBe(QUEUED);
    await clock.advance(600_000);
    await flow.moveExpiredMessages(clock.now());
    expect([view(model).draft, view(model).line]).toEqual(["Status, please.", NOT_SENT]);
    offline = false;
    model.heardHera();
    await settle();
    await settled();
    f.on("POST", POST, refuses(422, "confirm_command", "Send as a command?"));
    await model.send(tap(model));
    expect([posts().length, view(model).prompt]).toEqual([1, { type: "command" }]);
  });

  // The review's finding on what comes back to the composer (2026-12-21). A reply that goes as a command, which the outbox
  // does not take, comes back to the composer with the line NOT_SENT, kept under its id as his own. Send of exactly that
  // text, once hera answers, goes under that id as a command, as it would have at his tap, and asks nothing.
  it("aCommandReplyThatComesBackToTheComposerGoesAsOneWhenSendSendsItAgain", async () => {
    const { model, asked } = await settledChat();
    offline = true;
    outbox.enqueueMessage = () => Promise.reject(new Error("the store is full"));
    await model.sendOwnReply("/compact", tap(model));
    expect([posts(), view(model).draft, view(model).line]).toEqual([[], "/compact", NOT_SENT]);
    offline = false;
    model.heardHera();
    await settle();
    await settled();
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    await model.send(tap(model));
    expect(sentBodies().map((body) => [body.message_id, body.text, body.as_command, body.confirm])).toEqual([[M, "/compact", true, null]]);
    expect([view(model).prompt, view(model).draft, asked]).toEqual([null, "", []]);
  });

  // While hera cannot be reached, a reply that reads as no command waits in the outbox, as a chip's word does.
  it("aReplyThatReadsAsNoCommandWaitsInTheOutboxWhileHeraCannotBeReached", async () => {
    const { model } = await settledChat();
    offline = true;
    await model.sendOwnReply("Noted, go on.", tap(model));
    expect([posts(), (await outbox.all()).map((entry) => entry.text), view(model).line]).toEqual([[], ["Noted, go on."], QUEUED]);
  });

  // The review's finding on an answer that comes once he has left the chat (J or K, Escape): hera's question of a command
  // lands on a model whose screen has gone. His reply goes again at once all the same, as a command, under its id and with
  // its first tap's value, and the hold hera places is the flow's, with its Undo on the strip: nothing of it is lost.
  it("aCommandsQuestionThatComesOnceHeLeftTheChatStillSendsHisReply", async () => {
    const { model, asked } = await settledChat();
    const asks = gate("POST", POST, refuses(422, "confirm_command", "Send as a command?"));
    const sending = model.sendOwnReply("Status, please.", tap(model));
    await posted(1);
    f.on("POST", POST, { status: 202, json: ACCEPTED });
    model.close();
    asks.open();
    await sending;
    await settle();
    expect(sentBodies().map((body) => [body.message_id, body.as_command, body.shown_message_id])).toEqual([[M, false, "m-2004"], [M, true, "m-2004"]]);
    expect(flow.strip.get()).toMatchObject({ text: TO_ARCHIVE, undoable: true, holdId: H });
    expect(asked).toEqual([]);
  });

  // CC-236. The refusal of a reply whose chat he has left (session.test.ts, "a quick reply refused once he has left its chat") comes of a chat that
  // turned Positron with the call out, before anyone told the model so: it is no composer for the words, as at an Undo, and the flow keeps them, in
  // memory, for the chat's next one. No store holds them.
  it("aReplyRefusedOnceItsChatTurnedPositronUnseenIsTheFlowsToKeep", async () => {
    const { model } = await settledChat();
    const refusal = gate("POST", POST, refuses(409, "chat_closed", "Chat closed: open it again."));
    const sending = model.sendOwnReply("Noted, go on.", tap(model));
    await posted(1);
    model.undrawn();
    snapshots.set(CHAT, withheldForm(item("chat-handover", { positron: true, rev: 2 })));
    refusal.open();
    expect(await sending).toBe(false);
    await settle();
    expect([view(model).draft, flow.takeTextsBack(CHAT), await recordsOf("drafts")]).toEqual(["", [{ text: "Noted, go on.", id: M }], []]);
    expect(flow.strip.get()?.text).toMatch(/^Not sent \u00B7 message \u00B7 .+ \u00B7 Chat closed: open it again\.$/);
  });
});
