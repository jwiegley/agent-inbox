// Reply, the held Chat, and the other writes of an item (C3.3, "A Reply's and
// a held Chat's text in the app"; S6.9, S9.5, C1.6): a text never queued and
// never lost, the sheet's draft, and Mark read, Not a question, More, Drop
// and a batch of notices read, each held with its line and its Undo. Groups
// of tests, each named for where its tests come from.
//
// The first is the plan's own cases. Each of the others but the last is a
// Swift file's tests translated, each under its Swift name, as
// answerFlow.test.ts translates them: an item the Swift takes from a manifest
// by id is the item of that id as the sample of that name serves it; a moment
// is a number of milliseconds; the Swift's item handed to a write is the
// version a screen's copies show of it; its connection is a boolean; and
// hera's answers are scripted. The helpers are that file's, copied. The last
// group is this client's own.
//
// Where the web test differs from the Swift's, each for a rule of the web's:
// - The Swift's gateway is its fake, which takes a Reply, holds it, replays
//   it and serves what became of it. Here each answer of hera's is scripted
//   as the fake would give it (the 202 under the message id the request
//   carried, `replayed` on a second send, the receipt the test names), and
//   what a sync would bring is built as the Swift test reads it and handed to
//   `itemsChanged` and `holdsChanged`. The Swift's lines that read the fake's
//   own log (one hold of op `reply` or `chat` on the item) have no
//   counterpart: this client has no fake to ask.
// - There is one origin, so a lost call is one POST where the Swift counts
//   two listeners'.
// - The line of a write refused or undone while hera cannot be heard is
//   `Offline`, where the Swift's is `Offline \u00B7 last synced 14:20`: the
//   flow is told whether hera is heard and not when it last was.
// - The drafts are a database, read with a wait: `sheetDraft` gives the draft
//   the flow keeps, and for an item it keeps none for it looks in the store
//   and at the item's answer, and the draft is there once that has ended
//   (`settle`), where the Swift's store answers at once.
// - After hera's 409 `item_changed` the flow reads the item again by its own
//   call (`GET /v1/items/{id}`), which each such test scripts, where the
//   Swift's flow is handed a closure the app sets.
// - A write that is no answer takes no hold it got no 202 for (W7's Task 13;
//   the parity plan's decision 6), where the Swift's takes a held hold of
//   its op on its item that this device placed: every window of the browser
//   is this device, and such a hold may be another window's. A Digest's is
//   the exception, known by the chat of its steward's session, which the
//   op names here (`sessionId`) and the Swift's does not.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7", the check mark "\u2713", the warning sign "\u26A0".
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import { digestOfItem } from "../../../src/core/digest";
import { AnswerFlow, shownTitle } from "../../../src/core/item/answerFlow";
import type { FlowDeps, FlowResult, HeldChat, WriteOp } from "../../../src/core/item/answerFlow";
import { ItemCopies } from "../../../src/core/item/copies";
import type { Shown } from "../../../src/core/item/copies";
import { chatAction } from "../../../src/core/item/escapeAction";
import { looksLikeCommand } from "../../../src/core/item/replyText";
import type { SheetDraft } from "../../../src/core/item/sheetDraft";
import type { Strip, StripTone } from "../../../src/core/item/strip";
import * as L from "../../../src/core/lines";
import { GatewayClient } from "../../../src/core/net/client";
import { Cache } from "../../../src/core/store/cache";
import { STORES, openDb, requested } from "../../../src/core/store/db";
import { DraftStore } from "../../../src/core/store/drafts";
import { Outbox, OutboxRefused, entriesOf } from "../../../src/core/store/outbox";
import { decodeEvent } from "../../../src/core/wire/events";
import type { Hold } from "../../../src/core/wire/events";
import { isUuid } from "../../../src/core/wire/ids";
import { decodeItem } from "../../../src/core/wire/item";
import type { Answer, Escape, Item, ItemOption, Receipt } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import type { JsonValue } from "../../../src/core/wire/json";
import { formatWireTime } from "../../../src/core/wire/time";
import { tapOf } from "../../support/chat";
import { TestClock, settle } from "../../support/clock";
import { GENERATOR_B64URL, T0, scalarOneKey } from "../../support/keys";
import { TestLocks } from "../../support/locks";
import { fixture } from "../../support/node";
import { itemEvent, refusal } from "../../support/pages";
import { ScriptedFetch, withoutWriteId } from "../../support/scriptedFetch";
import type { Answer as Scripted, SentRequest } from "../../support/scriptedFetch";

const ORIGIN = "http://127.0.0.1:7444";
const DEVICE = "7c1e2b9a40d3";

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

const STREAM = manifest("stream-basic"), DIALOGS = manifest("dialog-basic");

// The item `id` of `items`, with the keys of `overrides` in place of its own.
function from(items: Item[], id: string, overrides: Partial<Item> = {}): Item {
  const found = items.find((one) => one.id === id);
  if (found === undefined) throw new Error("the sample has no item " + id);
  return { ...structuredClone(found), ...overrides };
}

// The item `id` of stream-basic, and of dialog-basic, with the keys of `overrides` in place of its own.
const sample = (id: string, overrides: Partial<Item> = {}): Item => from(STREAM, id, overrides);
const dialog = (id: string, overrides: Partial<Item> = {}): Item => from(DIALOGS, id, overrides);

// The Swift tests' items, by their ids. Of dialog-basic: the routine router
// card, ares-pipeline's, whose Reply goes via `router-text` and whose Chat
// via `router-chat`; the risky permission dialog, ingest-worker-2's, whose
// Chat is No, then chat; the steward's question; the Positron poll, withheld.
// Of stream-basic: the same poll with neither escape, the two notices, and
// the chat.
const POLL = "qna:2b3b5c56de32", PERMISSION = "qna:4e7a1c9b0d2f", STQ = "stq:ingest-steward:ingest-2", POSITRON = "qna:7d0e4b1c9a2f";
const NOTICE = "page:0123456789abcdef0123456789abcdef", NOTICE2 = "page:00112233445566778899aabbccddeeff", CHAT = "chat:48d63b54-1793914207";
// The chats hera names for a held Chat on the poll and on the dialog: their sessions'.
const POLL_CHAT = "chat:0a1b2c3d-1794000000", PERMISSION_CHAT = "chat:c3d4e5f6-1794010000";
// nix-steward's conductor session, as the fleet's snapshot names it, and its
// chat, which hera's hold of a Digest from that steward names (C3.4); and the
// same of mail-steward's.
const NIX_SESSION = "5e6f7a8b-1794003600", NIX_CHAT = "chat:" + NIX_SESSION;
const MAIL_SESSION = "6f7a8b9c-1794003700", MAIL_CHAT = "chat:" + MAIL_SESSION;
// A Digest from each, as a steward's detail asks it: by the steward's name, with its session's id.
const NIX_DIGEST: WriteOp = { type: "digest", steward: "nix-steward", sessionId: NIX_SESSION };
const MAIL_DIGEST: WriteOp = { type: "digest", steward: "mail-steward", sessionId: MAIL_SESSION };

// `of` with `escape` as its Reply's, and as its Chat's.
const withReply = (of: Item, escape: Escape | null): Item => ({ ...of, escapes: { ...of.escapes, reply: escape } });
const withChat = (of: Item, escape: Escape | null): Item => ({ ...of, escapes: { ...of.escapes, chat: escape } });
// `of` as another session's: its asker's title is `title`, which the digest covers.
const retitled = (of: Item, title: string | null): Item => ({ ...of, asker: { ...of.asker, title } });

// The version of `of` a screen has shown: the first version a screen's copies keep of it.
const show = (of: Item): Shown<Item> => new ItemCopies().show(of);

// Hold ids, and hera's 202 for the plan's cases.
const H = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", H2 = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", H3 = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10";
const A = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10";
const ACCEPTED = { hold_id: H, due_at: "2026-11-07T22:20:08.000Z", op: "answer", target: "qna:2b3b5c56de32", answer_id: A, message_id: null, replayed: false,
  receipt: { state: "held", code: null, text: "Answered 1 \u00B7 ares-pipeline \u00B7 Undo", at: "2026-11-07T22:20:05.000Z" } };

// The lines the cases name more than once.
const NOT_SENT = "Not sent \u00B7 Send", UNCERTAIN = "Uncertain: check the session", OFFLINE = "Offline", RECORDED = "\u2713 Recorded";
const ONE_LINE = "One line only: no line break or tab.", NEEDS_PANE = "Answer at the terminal: ares-pipeline on hera", PANE = "Answer at the terminal.";
// Where the item `of` is answered, as the flow says it of an escape this app does not carry: hera's words for the same, of the item's own
// session and host (lines.ts, needsThePaneForNow). NEEDS_PANE above is such a line as hera serves one, on an escape or in a refusal.
const at = (of: Item): string => "Answer at the terminal: " + String(of.asker.title) + " on " + of.asker.host;
const CHANGED = "Item changed: look again.", TOO_LATE = "Too late to undo: already sent.", ASKS_COMMAND = "Send as a command?";
const MISMATCH = "Not sent: the typed text did not match; nothing entered", UNCONFIRMED = "\u26A0 Unconfirmed: check the pane";
const REPLIED = "Replied \u00B7 ares-pipeline \u00B7 Undo", CHAT_HELD = "Chat \u00B7 ares-pipeline \u00B7 Undo";
const NO_THEN_CHAT = "No, then chat \u00B7 ingest-worker-2 \u00B7 Undo";
const FAST_TESTS = "Run only the fast tests: pytest -q -m 'not slow'.";
const POLL_DIGEST = "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a";
// What a proxy between the page and hera answers for a gateway it cannot reach: a page of its own, and no body of C0.6's.
const BAD_GATEWAY = "<html><head><title>502 Bad Gateway</title></head><body><center><h1>502 Bad Gateway</h1></center><hr><center>nginx</center></body></html>";

// The paths of the calls of the item `id`, and of the Undo of the hold `id`.
const replyOf = (id: string): string => "/v1/items/" + id + "/reply";
const chatOf = (id: string): string => "/v1/items/" + id + "/chat";
const readOf = (id: string): string => "/v1/items/" + id + "/read";
const answerOf = (id: string): string => "/v1/items/" + id + "/answer";
const wholeOf = (id: string): string => "/v1/items/" + id;
const holdOf = (id: string): string => "/v1/holds/" + id;

// The body of `request`, as the object its JSON spells, and as its text.
const bodyOfRequest = (request: SentRequest): Record<string, unknown> => JSON.parse(new TextDecoder().decode(request.body)) as Record<string, unknown>;
const textOf = (request: SentRequest): string => new TextDecoder().decode(request.body);

// hera's 202 for a write other than an answer: the hold `holdId` of `op` on
// `target`, due 3 s after T0, with no receipt, and the keys of `over` in
// place of those.
function accepted(holdId: string, op: string, target: string, over: Record<string, unknown> = {}): Scripted {
  return { status: 202, json: { hold_id: holdId, due_at: "2026-11-07T22:20:08.000Z", op, target, answer_id: null, message_id: null, replayed: false,
    receipt: null, ...over } };
}

// hera's 202 for a Reply or a held Chat (C3.3), as it answers each request:
// the hold `holdId` of `op` on `target`, due 3 s after T0, under the message
// id the request carried, with the held receipt whose line is `line`, and the
// keys of `over` in place of those. A held Chat's names its chat in `over`.
function takes(op: "reply" | "chat", target: string, holdId: string, line: string, over: Record<string, unknown> = {}): (request: SentRequest) => Scripted {
  return (request) => ({ status: 202, json: { hold_id: holdId, due_at: "2026-11-07T22:20:08.000Z", op, target, answer_id: null,
    message_id: bodyOfRequest(request).message_id, replayed: false, receipt: { state: "held", code: null, text: line, at: "2026-11-07T22:20:05.000Z" }, ...over } });
}

// hera's replay of a Reply or a held Chat it took before (C3.1): `takes`,
// with `replayed` true and the receipt the write has come to.
function replays(op: "reply" | "chat", target: string, holdId: string, receipt: Receipt, over: Record<string, unknown> = {}): (request: SentRequest) => Scripted {
  return takes(op, target, holdId, "", { replayed: true, receipt, ...over });
}

// The 200 of `DELETE /v1/holds/{id}`.
function cancelled(holdId: string, op: string, target: string): Scripted {
  return { status: 200, json: { hold_id: holdId, state: "cancelled", op, target } };
}

// hera's refusal of `status`, with C0.6's body for `code` and `reason`.
function refuses(status: number, code: string, reason: string): Scripted {
  return { status, json: refusal(code, reason) };
}

// A flow over a scripted hera, a clock, and stores of its own.
interface World {
  f: ScriptedFetch;
  clock: TestClock;
  db: IDBDatabase;
  outbox: Outbox;
  drafts: DraftStore;
  flow: AnswerFlow;
  // What the flow reads at every write, changed between writes.
  knobs: { offline: boolean; holdMs: number };
}

// A world of its own: a real client for the device 7c1e2b9a40d3 over the
// scripted fetch, an outbox and drafts on `db`, a fresh database unless one
// is given, a lock port, a hold of 3 s, hera heard, and the clock at T0 in
// UTC. `over` stands in place of the flow's own dependencies.
async function world(over: Partial<FlowDeps> = {}, db?: IDBDatabase): Promise<World> {
  const f = new ScriptedFetch(), clock = new TestClock(T0), knobs = { offline: false, holdMs: 3000 };
  const identity = { deviceId: DEVICE, privateKey: await scalarOneKey(), point: GENERATOR_B64URL };
  const client = new GatewayClient({ fetch: f.fetch, origin: ORIGIN, identity: async () => identity, now: clock.now, setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout });
  const store = db ?? await openDb(new IDBFactory());
  const outbox = new Outbox(store, DEVICE), drafts = new DraftStore(store);
  const flow = new AnswerFlow({ client, outbox, drafts, locks: new TestLocks().port(), holdMs: () => knobs.holdMs, offline: () => knobs.offline,
    now: clock.now, timeZone: "UTC", deviceId: DEVICE, ...over });
  await flow.start();
  return { f, clock, db: store, outbox, drafts, flow, knobs };
}

// The body of the request `i` that `f` was sent.
const bodyOf = (f: ScriptedFetch, i: number): Record<string, unknown> => bodyOfRequest(f.requests[i]!);

// The bodies of the POSTs `f` was sent to `path`, in order; the message id of
// each; and the paths of its DELETEs.
const sentTo = (f: ScriptedFetch, path: string): Record<string, unknown>[] =>
  f.requests.filter((request) => request.method === "POST" && request.path === path).map(bodyOfRequest);
const idsTo = (f: ScriptedFetch, path: string): string[] => sentTo(f, path).map((body) => String(body.message_id));
const deletes = (f: ScriptedFetch): string[] => f.requests.filter((request) => request.method === "DELETE").map((request) => request.path);
const posts = (f: ScriptedFetch): SentRequest[] => f.requests.filter((request) => request.method === "POST");

// Holds every request of `method` to `path` until `open` is called, then
// answers each with `answer`: a test acts while a call is out, with no sleep.
function gate(f: ScriptedFetch, method: string, path: string, answer: Scripted | ((request: SentRequest) => Scripted)): { open: () => void } {
  let open: () => void = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  f.on(method, path, (request) => opened.then(() => (typeof answer === "function" ? answer(request) : answer)));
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

// The marks of `w`'s flow, as arrays; the line its bar reads for `id`; and the draft it keeps for `id`.
const sending = (w: World): string[] => [...w.flow.marks.get().sending];
const queued = (w: World): string[] => [...w.flow.marks.get().queued];
const barLine = (w: World, id: string): string | undefined => w.flow.marks.get().sendingLines.get(id);
const draftOf = (w: World, id: string): SheetDraft | null => w.flow.sheetDrafts.get().get(id) ?? null;

// The draft `w` keeps for `id`, which the test needs there.
function keptDraft(w: World, id: string): SheetDraft {
  const kept = draftOf(w, id);
  if (kept === null) throw new Error("no draft is kept for " + id);
  return kept;
}

// The strip of an outcome or a refusal: `text` on `target` for 2 s from `w`'s now, with no Undo.
function outcome(w: World, text: string, target: string, tone: StripTone = "neutral"): Strip {
  return { text, undoable: false, tone, target, untilMs: w.clock.now() + 2000, holdId: null };
}

// C1.2's Answer of this device under `receipt`, with the keys of `over` in place of its own.
function answerOfDevice(answerId: string | null, receipt: Receipt, over: Partial<Answer> = {}): Answer {
  return { answer_id: answerId, by: "app", device_id: DEVICE, via: null, path: "screen", choice: "1", choices: null, condition: null, text: null,
    given_at: "2026-11-07T22:20:05.000Z", hold_id: null, due_at: null, receipt, decision: null, ...over };
}

// The item `id` of stream-basic out of the stream, with the app's answer `answerId` standing at `state`, whose line is `text`.
function settled(id: string, answerId: string | null, state: string, text: string | null): Item {
  return sample(id, { stream: null, answer: answerOfDevice(answerId, { state, code: null, text, at: null }) });
}

// What the Swift's `answered` takes beside the answer's id, its text and its receipt's state.
interface Answered { code?: string; line?: string; deviceId?: string; holdId?: string; on?: Item; path?: string }

// `on`, the poll unless given, with this device's Reply `answerId` of `text`,
// its receipt `state` (the Swift's `answered`): the answer is of the path
// `text`, and names no choice.
function answered(answerId: string, text: string | null, state: string, more: Answered = {}): Item {
  const receipt: Receipt = { state, code: more.code ?? null, text: more.line ?? null, at: null };
  return { ...(more.on ?? dialog(POLL)), answer: answerOfDevice(answerId, receipt, { path: more.path ?? "text", choice: null, text, given_at: formatWireTime(T0),
    device_id: more.deviceId ?? DEVICE, hold_id: more.holdId ?? null }) };
}

// The hold `id` of `op` on `target`, placed by this device, in `state`, due 3 s from `w`'s now, with the keys of `over` in place of those.
function hold(w: World, id: string, op: string, target: string, state: string, over: Partial<Hold> = {}): Hold {
  return { hold_id: id, device_id: DEVICE, op, target, targets: null, state, due_at: formatWireTime(w.clock.now() + 3000), reason: null, ...over };
}

// Why hera dropped a hold: `text`, as the gateway's restart leaves it.
function because(w: World, text: string): Pick<Hold, "reason"> {
  return { reason: { code: "not_sent_restart", text, at: formatWireTime(w.clock.now()) } };
}

// hera's `server_time` `seconds` after `w`'s now, when the requests of a test began.
const syncedAfter = (w: World, seconds: number): string => formatWireTime(w.clock.now() + seconds * 1000);

// The line of a result that refuses, and of one that is uncertain; the hold of one that is held.
const heldId = (result: FlowResult): string | null => (result.type === "held" ? result.holdId : null);
const refusedWith = (line: string): FlowResult => ({ type: "refused", line });
const notHeld = (result: FlowResult): HeldChat => ({ result, chatId: null, asksCommand: false });

describe("Reply, the held Chat and the other writes: the plan's own cases", () => {
  let f: ScriptedFetch;
  let outbox: Outbox;
  let drafts: DraftStore;
  let db: IDBDatabase;
  let flow: AnswerFlow;
  let offline: boolean;
  const sentBody = (i: number): Record<string, unknown> => bodyOf(f, i);
  const REPLY = "/v1/items/qna:2b3b5c56de32/reply";
  const replyable = item("c17-poll-r6");
  // The Positron poll once its text is fetched: the sample `c17-positron`
  // with the text set of the sample `positron-text`, and a Reply enabled.
  const text = JSON.parse(fixture("positron-text")) as { title: string; ask: string; options: ItemOption[] };
  const withheld = item("c17-positron");
  const fetched = withReply({ ...withheld, withheld: false, ask: text.ask, options: text.options, asker: { ...withheld.asker, title: text.title } },
    { enabled: true, via: "router-text", reason: null });

  beforeEach(async () => {
    offline = false;
    ({ f, outbox, drafts, db, flow } = await world({ offline: () => offline }));
  });

  // Review Focus 4.
  it("aPositronDraftStaysInMemoryAndGoesAtThePurge", async () => {
    offline = true;
    expect(await flow.reply(new ItemCopies().show(fetched), "Retry on gpu-3 instead")).toEqual({ type: "refused", line: "Not sent \u00B7 Send" });
    expect(flow.sheetDraft(fetched, "reply")).toMatchObject({ text: "Retry on gpu-3 instead", positron: true, line: "Not sent \u00B7 Send" });
    flow.keepTyping("Retry on gpu-3 instead, then report", fetched, "reply");
    await settle();
    for (const name of STORES) for (const record of await requested(db.transaction(name).objectStore(name).getAll())) expect(JSON.stringify(record), name).not.toContain("gpu-3");
    flow.forgetPositronDrafts();
    expect(flow.sheetDraft(fetched, "reply")).toBeNull();

    // The same text on the personal item: its draft is no Positron item's, the store holds it, and the purge leaves it.
    expect(await flow.reply(new ItemCopies().show(replyable), "Retry on gpu-3 instead")).toEqual({ type: "refused", line: "Not sent \u00B7 Send" });
    expect(flow.sheetDraft(replyable, "reply")).toMatchObject({ text: "Retry on gpu-3 instead", positron: false, line: "Not sent \u00B7 Send" });
    expect(await requested(db.transaction("drafts").objectStore("drafts").get("draft:qna:2b3b5c56de32"))).toBe("Retry on gpu-3 instead");
    flow.forgetPositronDrafts();
    expect(flow.sheetDraft(replyable, "reply")).toMatchObject({ text: "Retry on gpu-3 instead" });
    expect(await drafts.get("qna:2b3b5c56de32")).toBe("Retry on gpu-3 instead");
    expect(f.requests).toEqual([]);
  });

  it("offlineAReplyIsNeverQueued", async () => {
    offline = true;
    expect(await flow.reply(new ItemCopies().show(replyable), "Rename the columns only.")).toEqual({ type: "refused", line: "Not sent \u00B7 Send" });
    expect([await outbox.all(), f.requests]).toEqual([[], []]);
    offline = false; f.on("POST", REPLY, { fail: true });
    expect(await flow.reply(new ItemCopies().show(replyable), "Rename the columns only.")).toEqual({ type: "refused", line: "Not sent \u00B7 Send" });
    expect(await outbox.all()).toEqual([]);                                             // a lost Reply is not queued either
    f.on("POST", REPLY, { status: 202, json: { ...ACCEPTED, op: "reply", answer_id: null, message_id: sentBody(0).message_id, replayed: true,
      receipt: { state: "held", code: "reply", text: "Replied \u00B7 ares-pipeline \u00B7 Undo", at: "2026-11-07T22:20:06.000Z" } } });
    expect((await flow.reply(new ItemCopies().show(replyable), "Rename the columns only.")).type).toBe("held");
    expect(sentBody(1).message_id).toBe(sentBody(0).message_id);                         // the same text, the same digest: the same id
    expect(isUuid(String(sentBody(0).message_id))).toBe(true);
    expect(sentBody(1)).not.toHaveProperty("outbox");
  });

  it("aStewardsConditionTravelsOnTheAnswerCall", async () => {
    const steward = new ItemCopies().show(item("steward-ready"));
    expect(await flow.reply(steward, "only on the staging lock")).toEqual({ type: "refused", line: at(steward.item) });   // no Reply call carries a letter
    f.on("POST", "/v1/items/stq:ingest-steward:ingest-2/answer", { status: 202, json: { ...ACCEPTED, target: "stq:ingest-steward:ingest-2" } });
    await flow.answer(steward, "A", "only on the staging lock", "screen");
    expect(f.requests.length).toBe(1);
    expect(sentBody(0)).toMatchObject({ choice: "A", condition: "only on the staging lock" });
  });

  // The dashboard plan's Task 14 (S10.6, C3.4): a steward's Digest.
  it("aDigestIsAHeldWriteWithItsLineAndItsUndo", async () => {
    const DIGEST = "/v1/stewards/nix-steward/digest";
    f.on("POST", DIGEST, accepted(H, "digest", NIX_CHAT));
    f.on("DELETE", holdOf(H), cancelled(H, "digest", NIX_CHAT));
    expect(await flow.write(NIX_DIGEST, null)).toEqual({ type: "held", holdId: H });
    expect(f.requests.map((request) => [request.method, request.path, withoutWriteId(textOf(request))])).toEqual([["POST", DIGEST, "{\"hold_ms\":3000}"]]);
    expect(flow.strip.get()).toMatchObject({ text: "Digest \u00B7 nix-steward \u00B7 Undo", undoable: true, holdId: H });
    expect(await flow.undo()).toEqual({ type: "undone" });
    expect([deletes(f), flow.strip.get()]).toEqual([[holdOf(H)], null]);

    // hera's refusal shows its line as it stands.
    f.on("POST", DIGEST, refuses(404, "not_a_steward", "No such steward."));
    expect(await flow.write(NIX_DIGEST, null)).toEqual({ type: "refused", line: "No such steward." });
    expect(flow.strip.get()).toMatchObject({ text: "No such steward.", undoable: false });
    // Nothing of a Digest reaches a store.
    for (const name of STORES) expect(await requested(db.transaction(name).objectStore(name).getAll()), name).toEqual([]);
  });

  // The history plan's Task 10 (S5.4, C3.3): Mark unread of an item that has
  // changed since the history showed it. hera's line shows for 2 s, and
  // nothing is held.
  it("anUnreadHeraRefusesShowsHerLine", async () => {
    const read = item("history-read"), READ = "/v1/items/" + read.id + "/read";
    f.on("POST", READ, refuses(409, "item_changed", "Item changed: look again."));
    expect(await flow.write({ type: "unread", item: read }, null)).toEqual({ type: "refused", line: "Item changed: look again." });
    expect(f.requests.map((request) => [request.method, request.path, withoutWriteId(textOf(request))]))
      .toEqual([["POST", READ, "{\"hold_ms\":3000,\"read\":false,\"reason\":null}"]]);
    expect(flow.strip.get()).toEqual({ text: "Item changed: look again.", undoable: false, tone: "neutral", target: read.id, untilMs: T0 + 2000, holdId: null });
    expect([[...flow.marks.get().sending], await flow.undo()]).toEqual([[], { type: "nothing" }]);
    // The undo of a decision hera does not know, and of one whose session is a chat that Done for now closes.
    const UNDO = "/v1/decisions/nix-steward/D-3/undo", undo: WriteOp = { type: "undoDecision", itemId: "stq:nix-steward:nix-3", steward: "nix-steward", decision: "D-3" };
    for (const [status, code, line] of [[404, "not_found", "No such decision."], [409, "use_done", "A chat leaves with Done for now."]] as const) {
      f.on("POST", UNDO, refuses(status, code, line));
      expect(await flow.write(undo, null), code).toEqual({ type: "refused", line });
      expect(flow.strip.get(), code).toEqual({ text: line, undoable: false, tone: "neutral", target: "stq:nix-steward:nix-3", untilMs: T0 + 2000, holdId: null });
    }
    // Nothing of either write reaches a store.
    for (const name of STORES) expect(await requested(db.transaction(name).objectStore(name).getAll()), name).toEqual([]);
  });
});

describe("ReplyFlowContractTests.swift", () => {
  // Held, undone, recorded

  it("aReplyIsHeldUndoableAndRecorded", async () => {
    const w = await world(), said = "Rename the columns only; keep the index as it is.";
    w.f.on("POST", replyOf(POLL), takes("reply", POLL, H, REPLIED));
    expect(await w.flow.reply(show(dialog(POLL)), said)).toEqual({ type: "held", holdId: H });
    expect(w.flow.strip.get()).toMatchObject({ text: REPLIED, undoable: true, holdId: H });
    expect([sending(w), barLine(w, POLL)]).toEqual([[POLL], "Sending"]);
    const sent = bodyOf(w.f, 0);
    expect(sent).toEqual({ display_digest: POLL_DIGEST, hold_ms: 3000, message_id: sent.message_id, text: said });
    expect(isUuid(String(sent.message_id))).toBe(true);
    expect([await w.outbox.all(), draftOf(w, POLL), await w.drafts.get(POLL)]).toEqual([[], null, null]);
    await w.clock.advance(3000);
    // The poll answered, its receipt recorded, as a sync then shows it.
    w.flow.itemsChanged([answered(String(sent.message_id), said, "recorded", { line: RECORDED, on: dialog(POLL, { stream: null, state: "answered" }) })], null);
    expect([sending(w), w.flow.strip.get()?.text, draftOf(w, POLL)]).toEqual([[], RECORDED, null]);
  });

  it("undoingAReplyPutsTheTextBackUnderANewId", async () => {
    const w = await world();
    w.f.on("POST", replyOf(POLL), takes("reply", POLL, H, REPLIED));
    w.f.on("DELETE", holdOf(H), cancelled(H, "reply", POLL));
    expect(heldId(await w.flow.reply(show(dialog(POLL)), "Both, one migration."))).toBe(H);
    const first = idsTo(w.f, replyOf(POLL))[0];
    expect(await w.flow.undo()).toEqual({ type: "undone" });
    w.flow.holdsChanged([hold(w, H, "reply", POLL, "cancelled")], null);
    const back = keptDraft(w, POLL);
    expect(back).toMatchObject({ text: "Both, one migration.", line: null, form: "reply" });
    expect(back.messageId).not.toBe(first);
    expect([sending(w), await w.drafts.get(POLL)]).toEqual([[], "Both, one migration."]);
  });

  // C8.19 and C3.3 (John's word of 2026-11-30): the gateway types John's own answer into a session's question. Its
  // item serves Reply enabled via `native-text`, and the Reply is the same call with the same body, held, undoable and
  // signed. The text is held to one line of 1 to 500 characters at the tap, a line break refused with the text kept;
  // hera's own refusals keep the text in the sheet with their line and bind nothing; and a receipt that says nothing
  // was sent puts the text back for another try.
  describe("a typed answer into a session's own question", () => {
    const typed = (overrides: Partial<Item> = {}): Item => {
      const of = dialog(POLL, overrides);
      return { ...of, escapes: { ...of.escapes, reply: { enabled: true, via: "native-text", reason: null } } };
    };
    const TOO_LONG_TYPED = "Too long: at most 500 characters.";

    it("isAReplyByTheSameCallHeldAndRecorded", async () => {
      const w = await world(), said = "Use the staging lock, and keep the index.";
      w.f.on("POST", replyOf(POLL), takes("reply", POLL, H, REPLIED));
      expect(await w.flow.reply(show(typed()), said)).toEqual({ type: "held", holdId: H });
      expect(w.flow.strip.get()).toMatchObject({ text: REPLIED, undoable: true, holdId: H });
      const sent = bodyOf(w.f, 0);
      expect(Object.keys(sent).sort()).toEqual(["display_digest", "hold_ms", "message_id", "text"]);
      expect([sent.text, sent.hold_ms, isUuid(String(sent.message_id))]).toEqual([said, 3000, true]);
      await w.clock.advance(3000);
      // `recorded`, and the item answered by its text.
      const done = typed({ stream: null, state: "answered", reason: { code: "answered_text", text: "Answered (text)", at: "2026-11-07T22:20:09.000Z" } });
      w.flow.itemsChanged([answered(String(sent.message_id), said, "recorded", { line: RECORDED, on: done })], null);
      expect([sending(w), w.flow.strip.get()?.text, draftOf(w, POLL)]).toEqual([[], RECORDED, null]);
    });

    it("isHeldToOneLineOfFiveHundredAtTheTap", async () => {
      const w = await world();
      expect(await w.flow.reply(show(typed()), "x".repeat(501))).toEqual(refusedWith(TOO_LONG_TYPED));
      expect(draftOf(w, POLL)).toMatchObject({ text: "x".repeat(501), line: TOO_LONG_TYPED });
      for (const said of ["first line\nsecond line", "a\tb", "a\u2028b"]) {
        expect(await w.flow.reply(show(typed()), said), JSON.stringify(said)).toEqual(refusedWith(ONE_LINE));
        expect(draftOf(w, POLL), JSON.stringify(said)).toMatchObject({ text: said, line: ONE_LINE });
      }
      expect(await w.flow.reply(show(typed()), "  ")).toEqual(refusedWith("Nothing to send."));
      expect(w.f.requests).toEqual([]);
      // Five hundred go; and the router's Reply keeps its two thousand.
      w.f.on("POST", replyOf(POLL), takes("reply", POLL, H, REPLIED));
      expect(heldId(await w.flow.reply(show(typed()), "x".repeat(500)))).toBe(H);
      const r = await world();
      r.f.on("POST", replyOf(POLL), takes("reply", POLL, H, REPLIED));
      expect(heldId(await r.flow.reply(show(dialog(POLL)), "x".repeat(501)))).toBe(H);
    });

    it("keepsTheTextUnderEachOfHerasRefusals", async () => {
      for (const [code, line] of [
        ["secret_text", "Not sent: the answer looks like it holds a secret; type it at the terminal"],
        ["unseen_text", "Not sent: the answer holds characters that cannot be shown; type it again"],
        ["placeholder_text", "That is the field's own placeholder: word it differently."],
        ["one_line", ONE_LINE], ["text_too_long", TOO_LONG_TYPED], ["empty_text", "Nothing to send."],
      ] as const) {
        const w = await world();
        w.f.on("POST", replyOf(POLL), refuses(422, code, line));
        expect(await w.flow.reply(show(typed()), "Type something."), code).toEqual(refusedWith(line));
        const kept = keptDraft(w, POLL);
        // hera's line is the sheet's, with the text, and the strip says it too, as of any Reply hera refuses.
        expect([kept.text, kept.line, sending(w), w.flow.strip.get()?.text, w.flow.strip.get()?.undoable], code).toEqual(["Type something.", line, [], line, false]);
        // The refusal bound nothing: the text goes again under the same id once John has changed nothing.
        w.f.on("POST", replyOf(POLL), takes("reply", POLL, H, REPLIED));
        expect(heldId(await w.flow.reply(show(typed()), "Type something."))).toBe(H);
        expect(idsTo(w.f, replyOf(POLL))).toEqual([kept.messageId, kept.messageId]);
      }
    });

    it("aReceiptThatSaysNothingWasSentPutsTheTextBackAndAnUncertainOneDoesNot", async () => {
      for (const [code, line] of [
        ["draft_mismatch", MISMATCH],
        ["not_sent", "Not sent: text may stand in the question's box at the terminal"],
        ["not_sent", "Not sent: the box did not open its editor for a typed answer"],
      ] as const) {
        const w = await world();
        w.f.on("POST", replyOf(POLL), takes("reply", POLL, H, REPLIED));
        expect(heldId(await w.flow.reply(show(typed()), "Use the staging lock."))).toBe(H);
        const first = idsTo(w.f, replyOf(POLL))[0]!;
        await w.clock.advance(3000);
        w.flow.itemsChanged([answered(first, "Use the staging lock.", "refused", { code, line, on: typed() })], null);
        expect([w.flow.strip.get()?.text, sending(w)], line).toEqual([line, []]);
        const back = keptDraft(w, POLL);
        expect([back.text, back.line, back.form, back.messageId === first], line).toEqual(["Use the staging lock.", line, "reply", false]);
      }
      const u = await world();
      u.f.on("POST", replyOf(POLL), takes("reply", POLL, H, REPLIED));
      expect(heldId(await u.flow.reply(show(typed()), "Use the staging lock."))).toBe(H);
      await u.clock.advance(3000);
      u.flow.itemsChanged([answered(idsTo(u.f, replyOf(POLL))[0]!, "Use the staging lock.", "uncertain", { line: "Uncertain: check the session", on: typed() })], null);
      expect([u.flow.strip.get()?.text, draftOf(u, POLL)]).toEqual(["Uncertain: check the session", null]);
    });

    it("aReplyThatIsNotEnabledIsRefusedWithItsReason", async () => {
      const w = await world(), reason = "A typed answer: answer at the terminal";
      const off = dialog(POLL);
      const greyed = { ...off, escapes: { ...off.escapes, reply: { enabled: false, via: null, reason } } };
      expect(await w.flow.reply(show(greyed), "Use the staging lock.")).toEqual(refusedWith(reason));
      expect(w.f.requests).toEqual([]);
    });
  });

  // Refused at the tap

  // Review Focus 1. The lines of the Swift test on `ReplyText.refusal` alone
  // are replyText.test.ts's, under the same name.
  it("aLineBreakIsRefusedAtTheTapAndKept", async () => {
    for (const said of ["Rename the columns\nonly", "a\u2028b", "a\u2029b", "a\tb", "a\rb"]) {
      const w = await world();
      expect(await w.flow.reply(show(dialog(POLL)), said), JSON.stringify(said)).toEqual(refusedWith(ONE_LINE));
      expect(draftOf(w, POLL), JSON.stringify(said)).toMatchObject({ text: said, line: ONE_LINE });
      expect(w.f.requests).toEqual([]);
    }
    const w = await world();
    expect(await w.flow.reply(show(dialog(POLL)), "\u00E9".repeat(2001))).toEqual(refusedWith("Too long: at most 2000 characters."));
    expect(await w.flow.reply(show(dialog(POLL)), "  ")).toEqual(refusedWith("Nothing to send."));
    expect(draftOf(w, POLL)).toMatchObject({ text: "  ", line: "Nothing to send." });
    expect(w.f.requests).toEqual([]);
  });

  // The check at the tap refuses hera's whole set, any control character or
  // U+2028 or U+2029, with the same line, keeping every character. The lines
  // of the Swift test on `ReplyText.refusal` alone are replyText.test.ts's.
  it("everyControlCharacterIsRefusedAtTheTapAndKept", async () => {
    for (const said of ["a\u0001b", "a\u001B[0mb", "a\u007Fb", "a\u0000b", "a\u0085b", "a\u009Fb", "a\u000Cb"]) {
      const w = await world();
      expect(await w.flow.reply(show(dialog(POLL)), said), JSON.stringify(said)).toEqual(refusedWith(ONE_LINE));
      expect(draftOf(w, POLL)?.text, JSON.stringify(said)).toBe(said);
      expect(w.f.requests).toEqual([]);
    }
  });

  it("aStewardsReplyIsNotThisCall", async () => {
    const w = await world();
    expect(await w.flow.reply(show(dialog(STQ)), "A if green")).toEqual(refusedWith(at(dialog(STQ))));
    expect([w.f.requests, draftOf(w, STQ)?.text]).toEqual([[], "A if green"]);
    const disabled = withReply(dialog(POLL), { enabled: false, via: null, reason: "Answer in Discord for now" });
    expect(await w.flow.reply(show(disabled), "x")).toEqual(refusedWith("Answer in Discord for now"));
    expect(w.f.requests).toEqual([]);
  });

  it("offlineAReplyIsNeverQueued", async () => {
    const w = await world();
    w.knobs.offline = true;
    expect(await w.flow.reply(show(dialog(POLL)), "Both.")).toEqual(refusedWith(NOT_SENT));
    expect([w.f.requests, await w.outbox.all(), queued(w), sending(w)]).toEqual([[], [], [], []]);
    expect(draftOf(w, POLL)).toMatchObject({ text: "Both.", line: NOT_SENT });
  });

  it("aReplyWaitsOutAnAnswerQueuedForItsItem", async () => {
    const w = await world();
    w.knobs.offline = true;
    expect(await w.flow.answer(show(dialog(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    w.knobs.offline = false;
    const second = await w.flow.answer(show(dialog(POLL)), "2", null, "screen");
    if (second.type !== "refused") throw new Error("a second answer was not refused");
    expect(await w.flow.reply(show(dialog(POLL)), "Both.")).toEqual(refusedWith(second.line));
    expect([draftOf(w, POLL)?.text, idsTo(w.f, replyOf(POLL))]).toEqual(["Both.", []]);
  });

  // Lost

  // Review Focus 2: hera takes the first call and its 202 is lost; the second
  // Send goes under the same message id and is hera's replay.
  it("aLostReplyGoesAgainUnderItsMessageId", async () => {
    const w = await world();
    w.f.on("POST", replyOf(POLL), { fail: true });
    expect(await w.flow.reply(show(dialog(POLL)), "Both, one migration.")).toEqual(refusedWith(NOT_SENT));
    const kept = keptDraft(w, POLL);
    expect([kept.line, await w.outbox.all(), sending(w)]).toEqual([NOT_SENT, [], []]);
    w.f.on("POST", replyOf(POLL), takes("reply", POLL, H, REPLIED, { replayed: true }));
    expect(heldId(await w.flow.reply(show(dialog(POLL)), "Both, one migration."))).toBe(H);
    expect(idsTo(w.f, replyOf(POLL))).toEqual([kept.messageId, kept.messageId]);
  });

  // The kept message id stands for the same item, digest and text (CC-18), so
  // a text John edits after a lost call goes under a new one, which hera,
  // holding the first, refuses with its line, the edited text kept in the
  // sheet; a sync that shows hera took the first leaves the edited one there.
  it("anEditedTextAfterALostCallGoesUnderANewId", async () => {
    const w = await world();
    w.f.on("POST", replyOf(POLL), { fail: true });
    expect(await w.flow.reply(show(dialog(POLL)), "Both, one migration.")).toEqual(refusedWith(NOT_SENT));
    const kept = keptDraft(w, POLL);
    w.flow.keepTyping("Both, two migrations.", dialog(POLL), "reply");
    expect(draftOf(w, POLL)?.messageId).not.toBe(kept.messageId);
    w.f.on("POST", replyOf(POLL), refuses(409, "already_answered", "Already answered on this device: Both, one migration."));
    const edited = await w.flow.reply(show(dialog(POLL)), "Both, two migrations.");
    if (edited.type !== "refused") throw new Error("the edited text was not refused");
    expect(edited.line.startsWith("Already answered")).toBe(true);
    expect(draftOf(w, POLL)?.text).toBe("Both, two migrations.");
    const ids = idsTo(w.f, replyOf(POLL));
    expect([ids.length, ids[0]]).toEqual([2, kept.messageId]);
    expect(ids[1]).not.toBe(kept.messageId);
    w.flow.itemsChanged([answered(kept.messageId, "Both, one migration.", "held", { line: REPLIED, holdId: H })], null);
    expect(draftOf(w, POLL)?.text).toBe("Both, two migrations.");
  });

  // The same rule when the sheet hands the edited text to the Send without a keystroke the flow saw.
  it("aDifferentTextSentAfterALostCallGoesUnderANewId", async () => {
    const w = await world();
    w.f.on("POST", replyOf(POLL), { fail: true });
    await w.flow.reply(show(dialog(POLL)), "Both, one migration.");
    const kept = keptDraft(w, POLL);
    await w.flow.reply(show(dialog(POLL)), "Both, one migration.");
    expect(draftOf(w, POLL)?.messageId).toBe(kept.messageId);
    await w.flow.reply(show(dialog(POLL)), "Both, two migrations.");
    expect(draftOf(w, POLL)?.messageId).not.toBe(kept.messageId);
    expect(draftOf(w, POLL)?.text).toBe("Both, two migrations.");
    const ids = idsTo(w.f, replyOf(POLL));
    expect([ids[0], ids[1], ids[2] === kept.messageId]).toEqual([kept.messageId, kept.messageId, false]);
  });

  it("aReplyHeraTookWhileTheCallWasLostClearsItsDraft", async () => {
    const w = await world();
    w.f.on("POST", replyOf(POLL), { fail: true });
    expect(await w.flow.reply(show(dialog(POLL)), "Both, one migration.")).toEqual(refusedWith(NOT_SENT));
    const kept = keptDraft(w, POLL);
    expect([...w.flow.itemsToWatch]).toEqual([POLL]);
    w.flow.itemsChanged([dialog(POLL)], null);
    expect(draftOf(w, POLL)).toEqual(kept);
    w.flow.itemsChanged([answered(kept.messageId, "Both, one migration.", "held")], null);
    expect([draftOf(w, POLL), await w.drafts.get(POLL)]).toEqual([null, null]);
  });

  it("aLostReplyHeraThenRefusedComesBackWithItsLine", async () => {
    const w = await world();
    w.f.on("POST", replyOf(POLL), { fail: true });
    await w.flow.reply(show(dialog(POLL)), "Both, one migration.");
    const kept = keptDraft(w, POLL);
    w.flow.itemsChanged([answered(kept.messageId, "Both, one migration.", "refused", { code: "draft_mismatch", line: MISMATCH })], null);
    const back = keptDraft(w, POLL);
    expect(back).toMatchObject({ text: "Both, one migration.", line: MISMATCH });
    expect(back.messageId).not.toBe(kept.messageId);
  });

  // Review Focus 2: an Undo tapped while the call was out, whose 202 is then
  // lost, is honoured once a sync shows the hold.
  it("anUndoDuringALostReplyCancelsTheHoldASyncShows", async () => {
    const w = await world();
    const posted = gate(w.f, "POST", replyOf(POLL), { fail: true });
    w.f.on("DELETE", holdOf(H), cancelled(H, "reply", POLL));
    const replying = w.flow.reply(show(dialog(POLL)), "Both, one migration.");
    await arrived(w.f, 1);
    expect(await w.flow.undo()).toEqual({ type: "waiting" });
    posted.open();
    expect(await replying).toEqual({ type: "uncertain", line: OFFLINE });
    const callId = idsTo(w.f, replyOf(POLL))[0]!;
    expect([sending(w), draftOf(w, POLL)?.messageId, deletes(w.f)]).toEqual([[POLL], callId, []]);
    // A sync shows hera took the Reply and holds it: the DELETE goes at once.
    w.flow.itemsChanged([answered(callId, "Both, one migration.", "held", { line: REPLIED, holdId: H })], null);
    await until(() => deletes(w.f).length === 1);
    expect(deletes(w.f)).toEqual([holdOf(H)]);
    await until(() => sending(w).length === 0);
    w.flow.holdsChanged([hold(w, H, "reply", POLL, "cancelled")], null);
    const back = keptDraft(w, POLL);
    expect(back).toMatchObject({ text: "Both, one migration.", line: null });
    expect(back.messageId).not.toBe(callId);
  });

  // A lost Reply's outcome shows on the strip, so that a sheet closed during the call does not end it silently.
  it("aLostReplyShowsItsLineOnTheStrip", async () => {
    const w = await world();
    w.f.on("POST", replyOf(POLL), { fail: true });
    expect(await w.flow.reply(show(dialog(POLL)), "Both, one migration.")).toEqual(refusedWith(NOT_SENT));
    expect(w.flow.strip.get()).toEqual(outcome(w, NOT_SENT, POLL));
    await w.clock.advance(2000); w.flow.tick(w.clock.now());
    expect(w.flow.strip.get()).toBeNull();
  });

  // hera's refusal of a Reply shows its line on the strip, as an answer's does.
  it("aRefusedReplyShowsHerasLineOnTheStrip", async () => {
    const w = await world();
    w.f.on("POST", replyOf(POLL), refuses(409, "item_changed", CHANGED));
    w.f.on("GET", wholeOf(POLL), { status: 200, json: { item: parseJson(fixture("c17-poll-r6")) } });
    expect(await w.flow.reply(show(dialog(POLL)), "Both.")).toEqual(refusedWith(CHANGED));
    expect([w.flow.strip.get()?.text, draftOf(w, POLL)?.text, draftOf(w, POLL)?.line]).toEqual([CHANGED, "Both.", CHANGED]);
  });

  // hera's 2xx that cannot be read settles uncertain, and the flow keeps no
  // text, since it may have been typed; the sheet closes on it.
  it("anUnreadableReplyIsUncertainAndKeepsNoText", async () => {
    const w = await world();
    w.f.on("POST", replyOf(POLL), { status: 202, json: {} });
    w.flow.keepTyping("Both.", dialog(POLL), "reply");
    expect(await w.flow.reply(show(dialog(POLL)), "Both.")).toEqual({ type: "uncertain", line: UNCERTAIN });
    expect([draftOf(w, POLL), await w.drafts.get(POLL), sending(w)]).toEqual([null, null, [POLL]]);
    expect(w.flow.strip.get()).toEqual(outcome(w, UNCERTAIN, POLL, "warning"));
  });

  // A Reply John undid while its call was out, cancelled as soon as the 202
  // came, is not held: the sheet keeps its text, back under a new id.
  it("aReplyUndoneDuringItsCallIsNotHeld", async () => {
    const w = await world();
    const posted = gate(w.f, "POST", replyOf(POLL), takes("reply", POLL, H, REPLIED));
    w.f.on("DELETE", holdOf(H), cancelled(H, "reply", POLL));
    const replying = w.flow.reply(show(dialog(POLL)), "Both.");
    await arrived(w.f, 1);
    expect(await w.flow.undo()).toEqual({ type: "waiting" });
    posted.open();
    expect(await replying).toEqual(refusedWith(NOT_SENT));
    const first = idsTo(w.f, replyOf(POLL))[0];
    expect([draftOf(w, POLL)?.text, sending(w), deletes(w.f)]).toEqual(["Both.", [], [holdOf(H)]]);
    expect(draftOf(w, POLL)?.messageId).not.toBe(first);
  });

  // A Reply sent again under its id after hera took it on a lost call and its
  // receipt became final is hera's replay, not a held Reply: the receipt's
  // line, and the text back under a new id.
  it("aReplayedReplyWhoseReceiptIsFinalIsNotHeld", async () => {
    const w = await world();
    w.f.on("POST", replyOf(POLL), { fail: true });
    await w.flow.reply(show(dialog(POLL)), "Both.");
    const kept = keptDraft(w, POLL);
    await w.clock.advance(3000);
    w.f.on("POST", replyOf(POLL), replays("reply", POLL, H, { state: "refused", code: "draft_mismatch", text: MISMATCH, at: null }));
    expect(await w.flow.reply(show(dialog(POLL)), "Both.")).toEqual(refusedWith(MISMATCH));
    expect(idsTo(w.f, replyOf(POLL))).toEqual([kept.messageId, kept.messageId]);
    const back = keptDraft(w, POLL);
    expect(back).toMatchObject({ text: "Both.", line: MISMATCH });
    expect(back.messageId).not.toBe(kept.messageId);
    expect(sending(w)).toEqual([]);
  });

  // hera's replay of a Reply whose final receipt does not put the text back,
  // `recorded` or `unconfirmed`, is neither held nor refused. The text may be
  // in the pane (C3.3), so the flow keeps no draft and answers uncertain, on
  // which the sheet closes without saying the Reply was placed, and the strip
  // reads the receipt's line.
  it("aReplayedReplyWhoseReceiptKeepsTheTextClosesTheSheet", async () => {
    for (const [state, line] of [["recorded", RECORDED], ["unconfirmed", UNCONFIRMED]] as const) {
      const w = await world();
      w.f.on("POST", replyOf(POLL), { fail: true });
      await w.flow.reply(show(dialog(POLL)), "Both.");
      const kept = keptDraft(w, POLL);
      await w.clock.advance(3000);
      w.f.on("POST", replyOf(POLL), replays("reply", POLL, H, { state, code: null, text: line, at: null }));
      expect(await w.flow.reply(show(dialog(POLL)), "Both."), state).toEqual({ type: "uncertain", line });
      expect(idsTo(w.f, replyOf(POLL)), state).toEqual([kept.messageId, kept.messageId]);
      expect([draftOf(w, POLL), await w.drafts.get(POLL), sending(w)], state).toEqual([null, null, []]);
      expect(w.flow.strip.get(), state).toMatchObject({ text: line, undoable: false });
    }
  });

  // The same for a receipt `uncertain`, whether hera still keeps the replayed
  // hold or no longer does (`due_at` null); and a receipt that carries no line
  // leaves the device's own, `Uncertain: check the session`, on the strip, so
  // that the sheet never closes on nothing.
  it("aReplayedReplyWhoseReceiptIsUncertainClosesTheSheet", async () => {
    const line = "\u26A0 Uncertain: check the pane";
    const cases = [
      { due: "2026-11-07T22:20:08.123Z", state: "uncertain", text: line, shown: line },
      { due: null, state: "uncertain", text: line, shown: line },
      { due: null, state: "recorded", text: null, shown: UNCERTAIN },
    ];
    for (const c of cases) {
      const w = await world(), label = JSON.stringify(c);
      w.f.on("POST", replyOf(POLL), { fail: true });
      expect(await w.flow.reply(show(dialog(POLL)), "Both.")).toEqual(refusedWith(NOT_SENT));
      w.f.on("POST", replyOf(POLL), replays("reply", POLL, H, { state: c.state, code: null, text: c.text, at: null }, { due_at: c.due }));
      expect(await w.flow.reply(show(dialog(POLL)), "Both."), label).toEqual({ type: "uncertain", line: c.shown });
      expect([draftOf(w, POLL), await w.drafts.get(POLL), sending(w)], label).toEqual([null, null, []]);
      expect(w.flow.strip.get(), label).toMatchObject({ text: c.shown, undoable: false });
    }
  });

  // Receipts and holds

  it("aRefusedReceiptPutsTheTextBackAndAnUnconfirmedOneDoesNot", async () => {
    const w = await world();
    w.f.on("POST", replyOf(POLL), takes("reply", POLL, H, REPLIED));
    expect(heldId(await w.flow.reply(show(dialog(POLL)), "Both, one migration."))).toBe(H);
    const first = idsTo(w.f, replyOf(POLL))[0]!;
    await w.clock.advance(3000);
    w.flow.itemsChanged([answered(first, "Both, one migration.", "refused", { code: "draft_mismatch", line: MISMATCH })], null);
    expect([w.flow.strip.get()?.text, sending(w)]).toEqual([MISMATCH, []]);
    const back = keptDraft(w, POLL);
    expect(back).toMatchObject({ text: "Both, one migration.", line: MISMATCH });
    expect(back.messageId).not.toBe(first);

    const g = await world();
    g.f.on("POST", replyOf(POLL), takes("reply", POLL, H, REPLIED));
    expect(heldId(await g.flow.reply(show(dialog(POLL)), "Both, one migration."))).toBe(H);
    await g.clock.advance(3000);
    g.flow.itemsChanged([answered(idsTo(g.f, replyOf(POLL))[0]!, "Both, one migration.", "unconfirmed", { line: UNCONFIRMED })], null);
    expect([g.flow.strip.get()?.text, g.flow.strip.get()?.tone, draftOf(g, POLL)]).toEqual([UNCONFIRMED, "warning", null]);
  });

  // A receipt `refused` with `changed`, the router's for a form with no text
  // path, puts the text back with its line, as `draft_mismatch` does.
  it("aChangedReceiptPutsTheTextBack", async () => {
    const w = await world(), line = "That question changed or was answered locally. No input sent.";
    w.f.on("POST", replyOf(POLL), takes("reply", POLL, H, REPLIED));
    expect(heldId(await w.flow.reply(show(dialog(POLL)), "Both, one migration."))).toBe(H);
    await w.clock.advance(3000);
    w.flow.itemsChanged([answered(idsTo(w.f, replyOf(POLL))[0]!, "Both, one migration.", "refused", { code: "changed", line })], null);
    expect(keptDraft(w, POLL)).toMatchObject({ text: "Both, one migration.", line });
    expect(sending(w)).toEqual([]);
  });

  // A receipt `uncertain` does not put the text back, since it may have been
  // entered (C3.3), through a sync after a lost call as after a reload.
  it("anUncertainReceiptDoesNotPutTheTextBack", async () => {
    const line = "\u26A0 Uncertain: check the pane";
    const w = await world();
    w.f.on("POST", replyOf(POLL), { fail: true });
    await w.flow.reply(show(dialog(POLL)), "Both, one migration.");
    const kept = keptDraft(w, POLL);
    w.flow.itemsChanged([answered(kept.messageId, "Both, one migration.", "uncertain", { line })], null);
    expect(draftOf(w, POLL)).toBeNull();
    const g = await world(), x = "6f1e2d3c-4b5a-4987-8a6b-5c4d3e2f1a0b";
    expect(g.flow.sheetDraft(answered(x, "Both.", "uncertain", { line }), "reply")).toBeNull();
    await settle();
    expect(g.flow.sheetDraft(answered(x, "Both.", "uncertain", { line }), "reply")).toBeNull();
  });

  // A receipt `dropped` puts the text back with its line, whether it settles
  // the write on its way, reaches a draft kept after a lost call, or is found
  // after a reload.
  it("aDroppedReceiptPutsTheTextBack", async () => {
    const line = "Not sent: hera restarted";
    const w = await world();
    w.f.on("POST", replyOf(POLL), takes("reply", POLL, H, REPLIED));
    expect(heldId(await w.flow.reply(show(dialog(POLL)), "Both."))).toBe(H);
    w.flow.itemsChanged([answered(idsTo(w.f, replyOf(POLL))[0]!, "Both.", "dropped", { line, holdId: H })], null);
    expect([draftOf(w, POLL)?.text, draftOf(w, POLL)?.line, sending(w)]).toEqual(["Both.", line, []]);

    const g = await world();
    g.f.on("POST", replyOf(POLL), { fail: true });
    await g.flow.reply(show(dialog(POLL)), "Both.");
    const kept = keptDraft(g, POLL);
    g.flow.itemsChanged([answered(kept.messageId, "Both.", "dropped", { line })], null);
    expect(draftOf(g, POLL)?.line).toBe(line);
    expect(draftOf(g, POLL)?.messageId).not.toBe(kept.messageId);

    const h = await world(), x = "6f1e2d3c-4b5a-4987-8a6b-5c4d3e2f1a0b";
    h.flow.sheetDraft(answered(x, "Both.", "dropped", { line }), "reply");
    await settle();
    expect(h.flow.sheetDraft(answered(x, "Both.", "dropped", { line }), "reply")).toMatchObject({ text: "Both.", line });
  });

  // An Undo hera answers 404 `hold_not_found`, holding nothing for it, puts the text back.
  it("anUndoHeraHoldsNothingForPutsTheTextBack", async () => {
    const w = await world();
    w.f.on("POST", replyOf(POLL), takes("reply", POLL, H, REPLIED));
    w.f.on("DELETE", holdOf(H), refuses(404, "hold_not_found", "Nothing to undo."));
    expect(heldId(await w.flow.reply(show(dialog(POLL)), "Both."))).toBe(H);
    expect(await w.flow.undo()).toEqual({ type: "undone" });
    expect([draftOf(w, POLL)?.text, sending(w)]).toEqual(["Both.", []]);
  });

  // A Reply hera refused, sent again once its item's digest changed, goes under a new message id.
  it("aChangedDigestTakesANewId", async () => {
    const w = await world();
    w.f.on("POST", replyOf(POLL), refuses(409, "item_changed", CHANGED));
    w.f.on("GET", wholeOf(POLL), { status: 200, json: { item: parseJson(fixture("c17-poll-r6")) } });
    await w.flow.reply(show(dialog(POLL)), "Both.");
    const kept = keptDraft(w, POLL);
    await w.flow.reply(show(retitled(dialog(POLL), "ares-pipeline-2")), "Both.");
    const ids = idsTo(w.f, replyOf(POLL));
    expect([ids.length, ids[0]]).toEqual([2, kept.messageId]);
    expect(ids[1]).not.toBe(kept.messageId);
  });

  it("aDroppedHoldPutsTheTextBackWithItsReason", async () => {
    const w = await world();
    w.f.on("POST", replyOf(POLL), takes("reply", POLL, H, REPLIED));
    expect(heldId(await w.flow.reply(show(dialog(POLL)), "Both, one migration."))).toBe(H);
    w.flow.holdsChanged([hold(w, H, "reply", POLL, "dropped", because(w, "Not sent: hera restarted"))], null);
    expect(keptDraft(w, POLL)).toMatchObject({ text: "Both, one migration.", line: "Not sent: hera restarted" });
    expect(sending(w)).toEqual([]);
  });

  it("aHeraRefusalKeepsTheIdAndShowsItsLine", async () => {
    const w = await world(), reason = "hera unreachable: answer when it is back.";
    w.f.on("POST", replyOf(POLL), refuses(503, "host_unreachable", reason));
    expect(await w.flow.reply(show(dialog(POLL)), "Both.")).toEqual(refusedWith(reason));
    const kept = keptDraft(w, POLL);
    expect([kept.line, kept.text, sending(w)]).toEqual([reason, "Both.", []]);
    w.f.on("POST", replyOf(POLL), takes("reply", POLL, H, REPLIED));
    expect(heldId(await w.flow.reply(show(dialog(POLL)), "Both."))).toBe(H);
    expect(idsTo(w.f, replyOf(POLL))).toEqual([kept.messageId, kept.messageId]);
  });

  // After a reload

  it("aRefusedReplyFoundAfterARelaunchReopensItsText", async () => {
    const x = "6f1e2d3c-4b5a-4987-8a6b-5c4d3e2f1a0b";
    const refusedItem = answered(x, "Both, one migration.", "refused", { code: "draft_mismatch", line: MISMATCH });
    const w = await world();
    // The flow keeps no draft for the item, so it looks: the draft is there once it has.
    expect(w.flow.sheetDraft(refusedItem, "reply")).toBeNull();
    await settle();
    const draft = keptDraft(w, POLL);
    expect(draft).toMatchObject({ text: "Both, one migration.", line: MISMATCH, form: "reply", positron: false });
    expect(draft.messageId).not.toBe(x);
    expect(await w.drafts.get(POLL)).toBe("Both, one migration.");
    expect(w.flow.sheetDraft(refusedItem, "reply")).toEqual(draft);
    w.flow.keepTyping("", refusedItem, "reply");
    expect([draftOf(w, POLL), await w.drafts.get(POLL)]).toEqual([null, null]);
    // A text John cleared after it came back does not come back again.
    w.flow.sheetDraft(refusedItem, "reply");
    await settle();
    expect(w.flow.sheetDraft(refusedItem, "reply")).toBeNull();

    const theirs = answered(x, "Both.", "refused", { code: "draft_mismatch", line: MISMATCH, deviceId: "aaaaaaaaaaaa" });
    const unconfirmed = answered(x, "Both.", "unconfirmed", { line: UNCONFIRMED });
    for (const [it, form] of [[theirs, "reply"], [refusedItem, "noThenChat"], [unconfirmed, "reply"]] as const) {
      const g = await world();
      g.flow.sheetDraft(it, form);
      await settle();
      expect(g.flow.sheetDraft(it, form), form).toBeNull();
    }
  });

  it("aDraftTypedOutlivesTheFlowInTheStore", async () => {
    const w = await world();
    w.flow.keepTyping("Rename only", dialog(POLL), "reply");
    const typed = keptDraft(w, POLL);
    expect([typed.line, await w.drafts.get(POLL)]).toEqual([null, "Rename only"]);
    // A second flow over the database the first wrote, as after a reload.
    const g = await world({}, w.db);
    expect(g.flow.sheetDraft(dialog(POLL), "reply")).toBeNull();
    await settle();
    const read = keptDraft(g, POLL);
    expect(read).toMatchObject({ text: "Rename only", form: "reply", line: null });
    expect(read.messageId).not.toBe(typed.messageId);
    expect(g.flow.sheetDraft(dialog(POLL), "noThenChat")).toBeNull();
  });

  // Positron (C1.6)

  // Review Focus 4, the flow's part.
  it("aPositronDraftStaysInMemoryAndGoesAtBackground", async () => {
    const w = await world();
    w.knobs.offline = true;
    expect(await w.flow.reply(show(dialog(POLL, { positron: true })), "Both.")).toEqual(refusedWith(NOT_SENT));
    expect([draftOf(w, POLL)?.positron, await w.drafts.get(POLL)]).toEqual([true, null]);
    w.flow.forgetPositronDrafts();
    expect(draftOf(w, POLL)).toBeNull();

    const g = await world();
    g.knobs.offline = true;
    expect(await g.flow.reply(show(dialog(POLL)), "Both.")).toEqual(refusedWith(NOT_SENT));
    expect([await g.drafts.get(POLL), draftOf(g, POLL)?.positron]).toEqual(["Both.", false]);
    g.flow.forgetPositronDrafts();
    expect([draftOf(g, POLL)?.text, await g.drafts.get(POLL)]).toEqual(["Both.", "Both."]);
  });

  // A draft's Positron flag is judged every time: once a sync shows its item
  // Positron, the store's copy goes and the draft is in memory only, gone at
  // the next purge. The Swift's lines on `isPositronNow` have no counterpart:
  // the draft's own flag says it.
  it("aDraftWhoseItemTurnsPositronLeavesTheStore", async () => {
    const w = await world();
    w.flow.keepTyping("Rename only", dialog(POLL), "reply");
    expect([await w.drafts.get(POLL), draftOf(w, POLL)?.positron]).toEqual(["Rename only", false]);
    w.flow.itemsChanged([dialog(POLL, { positron: true })], null);
    expect([draftOf(w, POLL)?.positron, await w.drafts.get(POLL)]).toEqual([true, null]);
    // A keystroke in the sheet still open, with the item it was opened on, keeps the draft out of the store.
    w.flow.keepTyping("Rename only, please", dialog(POLL), "reply");
    expect([draftOf(w, POLL)?.text, await w.drafts.get(POLL)]).toEqual(["Rename only, please", null]);
    w.flow.forgetPositronDrafts();
    expect([draftOf(w, POLL), await w.drafts.get(POLL)]).toEqual([null, null]);
  });

  // A Reply sent once its item is Positron leaves no earlier personal copy of the draft in the store.
  it("aPositronReplyLeavesNoPersonalCopyInTheStore", async () => {
    const w = await world();
    w.flow.keepTyping("old text", dialog(POLL), "reply");
    expect(await w.drafts.get(POLL)).toBe("old text");
    w.f.on("POST", replyOf(POLL), takes("reply", POLL, H, "Replied \u00B7 Undo"));
    expect(heldId(await w.flow.reply(show(dialog(POLL, { positron: true })), "new text"))).toBe(H);
    expect([await w.drafts.get(POLL), draftOf(w, POLL)]).toEqual([null, null]);
  });

  // A Positron Reply hera took on a lost call stays in memory, out of the
  // sheet, until its receipt is final: put back when refused, dropped once
  // recorded, and gone at the purge either way. Where the draft is back in
  // the sheet its item is watched still, as every draft's is here; the
  // Swift's app feeds the sheet drafts' items beside `itemsToWatch`.
  it("aPositronReplyHeraTookOnALostCallIsKeptUntilItsReceipt", async () => {
    // The poll as a Positron item a sync serves answered: its text withheld from the answer.
    const positron = (answerId: string, state: string, line: string | null = null): Item =>
      answered(answerId, null, state, { on: dialog(POLL, { positron: true }), ...(line === null ? {} : { line }) });
    for (const [final, back] of [["refused", true], ["recorded", false]] as const) {
      const w = await world();
      w.f.on("POST", replyOf(POLL), { fail: true });
      expect(await w.flow.reply(show(dialog(POLL, { positron: true })), "Both.")).toEqual(refusedWith(NOT_SENT));
      const kept = keptDraft(w, POLL);
      w.flow.itemsChanged([positron(kept.messageId, "held")], null);
      expect([draftOf(w, POLL), [...w.flow.itemsToWatch]], final).toEqual([null, [POLL]]);
      w.flow.itemsChanged([positron(kept.messageId, "sending")], null);
      expect([draftOf(w, POLL), [...w.flow.itemsToWatch]], final).toEqual([null, [POLL]]);
      w.flow.itemsChanged([positron(kept.messageId, final, final === "refused" ? MISMATCH : RECORDED)], null);
      expect(await w.drafts.get(POLL), final).toBeNull();
      if (back) {
        const draft = keptDraft(w, POLL);
        expect(draft).toMatchObject({ text: "Both.", line: MISMATCH, positron: true });
        expect(draft.messageId).not.toBe(kept.messageId);
        expect([...w.flow.itemsToWatch]).toEqual([POLL]);
      } else {
        expect([draftOf(w, POLL), [...w.flow.itemsToWatch]]).toEqual([null, []]);
      }
    }
    const w = await world();
    w.f.on("POST", replyOf(POLL), { fail: true });
    await w.flow.reply(show(dialog(POLL, { positron: true })), "Both.");
    const kept = keptDraft(w, POLL);
    w.flow.itemsChanged([positron(kept.messageId, "held")], null);
    w.flow.forgetPositronDrafts();
    expect([...w.flow.itemsToWatch]).toEqual([]);
    w.flow.itemsChanged([positron(kept.messageId, "refused", MISMATCH)], null);
    expect(w.flow.sheetDrafts.get().size).toBe(0);
  });

  // A purge while a Positron item's Reply is held leaves no text for its Undo to put back.
  it("aPositronReplyUndoneAfterThePurgePutsNothingBack", async () => {
    const w = await world();
    w.f.on("POST", replyOf(POLL), takes("reply", POLL, H, "Replied \u00B7 Undo"));
    w.f.on("DELETE", holdOf(H), cancelled(H, "reply", POLL));
    expect(heldId(await w.flow.reply(show(dialog(POLL, { positron: true })), "Both."))).toBe(H);
    w.flow.forgetPositronDrafts();
    expect(await w.flow.undo()).toEqual({ type: "undone" });
    expect([sending(w), w.flow.sheetDrafts.get().size]).toEqual([[], 0]);
  });

  it("theShownTitleIsTheAskersUnlessWithheld", () => {
    expect(shownTitle(dialog(POLL))).toBe("ares-pipeline");
    expect(shownTitle(retitled(dialog(POLL), null))).toBeNull();
    expect(shownTitle(dialog(POSITRON))).toBeNull();
    // The Positron poll with its text, as the sample `positron-text` gives it.
    expect(shownTitle({ ...retitled(dialog(POSITRON), "pos-train"), withheld: false })).toBe("pos-train");
  });
});

describe("HeldChatFlowContractTests.swift", () => {
  // The rule the Swift's fake gateway holds a No, then chat to: a text its
  // composer would take as a command is asked about first (C11.1's
  // `confirm_command`), and goes once the body says John confirmed it.
  function asksFirst(target: string, holdId: string, chatId: string): (request: SentRequest) => Scripted {
    const held = takes("chat", target, holdId, NO_THEN_CHAT, { chat_id: chatId });
    return (request) => {
      const body = bodyOfRequest(request);
      const asks = typeof body.text === "string" && looksLikeCommand(body.text) && body.as_command !== true;
      return asks ? refuses(422, "confirm_command", ASKS_COMMAND) : held(request);
    };
  }

  // hera's 202 for Chat about this on the poll, and for No, then chat on the dialog.
  const chatAbout = (holdId: string = H, over: Record<string, unknown> = {}): ((request: SentRequest) => Scripted) =>
    takes("chat", POLL, holdId, CHAT_HELD, { chat_id: POLL_CHAT, ...over });
  const noThenChat = (holdId: string = H, over: Record<string, unknown> = {}): ((request: SentRequest) => Scripted) =>
    takes("chat", PERMISSION, holdId, NO_THEN_CHAT, { chat_id: PERMISSION_CHAT, ...over });

  // Held

  it("chatAboutThisIsHeldAndNamesItsChat", async () => {
    const w = await world();
    w.f.on("POST", chatOf(POLL), chatAbout());
    const chat = await w.flow.heldChat(show(dialog(POLL)), null, false);
    expect(chat).toEqual({ result: { type: "held", holdId: H }, chatId: POLL_CHAT, asksCommand: false });
    expect(w.flow.strip.get()).toMatchObject({ text: CHAT_HELD, undoable: true });
    expect([sending(w), barLine(w, POLL)]).toEqual([[POLL], "Sending"]);
    const sent = sentTo(w.f, chatOf(POLL))[0]!;
    expect(sent).toEqual({ as_command: false, display_digest: POLL_DIGEST, hold_ms: 3000, message_id: sent.message_id, text: null });
    expect([await w.outbox.all(), draftOf(w, POLL), await w.drafts.get(POLL)]).toEqual([[], null, null]);
    await w.clock.advance(3000);
    w.flow.itemsChanged([answered(String(sent.message_id), null, "recorded", { line: RECORDED, path: "chat" })], null);
    expect([sending(w), draftOf(w, POLL)]).toEqual([[], null]);
  });

  it("noThenChatIsHeldWithItsText", async () => {
    const w = await world();
    w.f.on("POST", chatOf(PERMISSION), noThenChat());
    w.f.on("DELETE", holdOf(H), cancelled(H, "chat", PERMISSION));
    const chat = await w.flow.heldChat(show(dialog(PERMISSION)), FAST_TESTS, false);
    expect(chat).toEqual({ result: { type: "held", holdId: H }, chatId: PERMISSION_CHAT, asksCommand: false });
    expect(w.flow.strip.get()?.text).toBe(NO_THEN_CHAT);
    const sent = sentTo(w.f, chatOf(PERMISSION))[0]!;
    expect([sent.text, sent.as_command]).toEqual([FAST_TESTS, false]);
    expect([draftOf(w, PERMISSION), await w.drafts.get(PERMISSION)]).toEqual([null, null]);
    expect(await w.flow.undo()).toEqual({ type: "undone" });
    w.flow.holdsChanged([hold(w, H, "chat", PERMISSION, "cancelled")], null);
    const back = keptDraft(w, PERMISSION);
    expect(back).toMatchObject({ form: "noThenChat", text: FAST_TESTS, line: null });
    expect(back.messageId).not.toBe(sent.message_id);
    expect([sending(w), await w.drafts.get(PERMISSION)]).toEqual([[], FAST_TESTS]);
  });

  // A command

  it("aCommandLikeTextAsksFirstThenGoesUnderTheSameId", async () => {
    const w = await world();
    w.f.on("POST", chatOf(PERMISSION), asksFirst(PERMISSION, H, PERMISSION_CHAT));
    expect(await w.flow.heldChat(show(dialog(PERMISSION)), "/compact", false)).toEqual({ result: refusedWith(ASKS_COMMAND), chatId: null, asksCommand: true });
    const kept = keptDraft(w, PERMISSION);
    expect([kept.form, kept.text, sending(w)]).toEqual(["noThenChat", "/compact", []]);
    const confirmed = await w.flow.heldChat(show(dialog(PERMISSION)), "/compact", true);
    expect(confirmed).toEqual({ result: { type: "held", holdId: H }, chatId: PERMISSION_CHAT, asksCommand: false });
    const bodies = sentTo(w.f, chatOf(PERMISSION));
    expect(bodies.map((body) => body.message_id)).toEqual([kept.messageId, kept.messageId]);
    expect(bodies.map((body) => body.as_command)).toEqual([false, true]);
  });

  // The gate is hera's `looks_like_command`, the first character that is not
  // blank, so that a command after a space asks first, as hera does, and
  // John's Yes then goes as a command rather than being asked again for ever.
  it("aCommandAfterASpaceAsksFirstAndKeepsJohnsYes", async () => {
    const w = await world();
    w.f.on("POST", chatOf(PERMISSION), asksFirst(PERMISSION, H, PERMISSION_CHAT));
    expect(await w.flow.heldChat(show(dialog(PERMISSION)), " /compact", false)).toEqual({ result: refusedWith(ASKS_COMMAND), chatId: null, asksCommand: true });
    const confirmed = await w.flow.heldChat(show(dialog(PERMISSION)), " /compact", true);
    expect([heldId(confirmed.result), confirmed.asksCommand]).toEqual([H, false]);
    expect(sentTo(w.f, chatOf(PERMISSION)).map((body) => body.as_command)).toEqual([false, true]);
    expect([looksLikeCommand("  !ls"), looksLikeCommand("\u200B/x"), looksLikeCommand("a /x"), looksLikeCommand("")]).toEqual([true, true, false, false]);
  });

  // The sheet, as it asks `Send as a command?`, clears the line it would show
  // under the field, which would repeat the question and stay after it; the
  // text and its message id stay, so that the Yes, or a later Send, goes
  // under the same id.
  it("cancellingTheCommandQuestionClearsTheSheetsLine", async () => {
    const w = await world();
    w.f.on("POST", chatOf(PERMISSION), asksFirst(PERMISSION, H, PERMISSION_CHAT));
    await w.flow.heldChat(show(dialog(PERMISSION)), "/compact", false);
    const asked = keptDraft(w, PERMISSION);
    expect(asked.line).toBe(ASKS_COMMAND);
    w.flow.clearSheetLine(PERMISSION);
    expect(keptDraft(w, PERMISSION)).toEqual({ ...asked, line: null });
    expect(await w.drafts.get(PERMISSION)).toBe("/compact");
    w.flow.clearSheetLine(POLL);
    expect(draftOf(w, POLL), "an item with no draft gets none").toBeNull();
  });

  // `as_command` is true only for text that starts with `!` or `/` (C3.3), whatever the caller asks.
  it("plainTextNeverGoesAsACommand", async () => {
    const w = await world();
    w.f.on("POST", chatOf(PERMISSION), asksFirst(PERMISSION, H, PERMISSION_CHAT));
    expect(heldId((await w.flow.heldChat(show(dialog(PERMISSION)), FAST_TESTS, true)).result)).toBe(H);
    expect(sentTo(w.f, chatOf(PERMISSION)).map((body) => body.as_command)).toEqual([false]);
  });

  // Never queued

  it("aHeldChatIsNeverQueuedOffline", async () => {
    const w = await world();
    w.knobs.offline = true;
    expect(await w.flow.heldChat(show(dialog(PERMISSION)), FAST_TESTS, false)).toEqual(notHeld(refusedWith(NOT_SENT)));
    expect(draftOf(w, PERMISSION)).toMatchObject({ text: FAST_TESTS, line: NOT_SENT });
    expect(await w.drafts.get(PERMISSION)).toBe(FAST_TESTS);
    expect(await w.flow.heldChat(show(dialog(POLL)), null, false)).toEqual(notHeld(refusedWith(NOT_SENT)));
    expect([draftOf(w, POLL), await w.drafts.get(POLL)]).toEqual([null, null]);
    expect([w.f.requests, await w.outbox.all(), queued(w), sending(w)]).toEqual([[], [], [], []]);
  });

  // A No, then chat whose call came back with no answer keeps its text, and
  // goes again under the same message id, which hera replays.
  it("aLostNoThenChatGoesAgainUnderItsMessageId", async () => {
    const w = await world();
    w.f.on("POST", chatOf(PERMISSION), { fail: true });
    expect(await w.flow.heldChat(show(dialog(PERMISSION)), FAST_TESTS, false)).toEqual(notHeld(refusedWith(NOT_SENT)));
    const kept = keptDraft(w, PERMISSION);
    expect([kept.line, kept.form, await w.outbox.all(), sending(w)]).toEqual([NOT_SENT, "noThenChat", [], []]);
    w.f.on("POST", chatOf(PERMISSION), noThenChat(H, { replayed: true }));
    const again = await w.flow.heldChat(show(dialog(PERMISSION)), FAST_TESTS, false);
    expect([heldId(again.result), again.chatId]).toEqual([H, PERMISSION_CHAT]);
    expect(idsTo(w.f, chatOf(PERMISSION))).toEqual([kept.messageId, kept.messageId]);
  });

  // A Chat about this whose call came back with no answer, though hera took
  // it, goes again on John's tap under the same message id while the item
  // and its digest are unchanged (C3.3), so that hera replays its 202 with
  // the chat and the hold; once a 202 has bound that id, the next Chat about
  // this goes under a new one.
  it("aLostChatAboutThisGoesAgainUnderItsMessageId", async () => {
    const w = await world();
    w.f.on("POST", chatOf(POLL), { fail: true });
    expect(await w.flow.heldChat(show(dialog(POLL)), null, false)).toEqual(notHeld(refusedWith(NOT_SENT)));
    expect([draftOf(w, POLL), await w.outbox.all(), sending(w)]).toEqual([null, [], []]);
    w.f.on("POST", chatOf(POLL), chatAbout(H, { replayed: true }));
    w.f.on("DELETE", holdOf(H), cancelled(H, "chat", POLL));
    const again = await w.flow.heldChat(show(dialog(POLL)), null, false);
    expect([heldId(again.result), again.chatId]).toEqual([H, POLL_CHAT]);
    const ids = idsTo(w.f, chatOf(POLL));
    expect([ids.length, ids[0] === ids[1], isUuid(ids[0]!)]).toEqual([2, true, true]);
    expect(await w.flow.undo()).toEqual({ type: "undone" });
    w.flow.holdsChanged([hold(w, H, "chat", POLL, "cancelled")], null);
    expect(sending(w)).toEqual([]);
    w.f.on("POST", chatOf(POLL), chatAbout(H2));
    await w.flow.heldChat(show(dialog(POLL)), null, false);
    const later = idsTo(w.f, chatOf(POLL));
    expect(later.length).toBe(3);
    expect(later[2]).not.toBe(ids[0]);
  });

  // A Chat about this that hera refused goes again under the same message id,
  // since a refusal binds nothing (C3.1), and one whose item's digest changed
  // goes under a new one.
  it("aRefusedChatAboutThisGoesAgainUnderItsMessageIdUntilTheDigestChanges", async () => {
    const w = await world();
    w.f.on("POST", chatOf(POLL), refuses(409, "item_changed", CHANGED));
    w.f.on("GET", wholeOf(POLL), { status: 200, json: { item: parseJson(fixture("c17-poll-r6")) } });
    expect((await w.flow.heldChat(show(dialog(POLL)), null, false)).result).toEqual(refusedWith(CHANGED));
    expect((await w.flow.heldChat(show(dialog(POLL)), null, false)).result).toEqual(refusedWith(CHANGED));
    const changed = retitled(dialog(POLL), "ares-pipeline-2");
    expect(await digestOfItem(changed)).not.toBe(await digestOfItem(dialog(POLL)));
    expect((await w.flow.heldChat(show(changed), null, false)).result).toEqual(refusedWith(CHANGED));
    const ids = idsTo(w.f, chatOf(POLL));
    expect([ids.length, ids[0] === ids[1], ids[2] === ids[0]]).toEqual([3, true, false]);
    expect([draftOf(w, POLL), sending(w)]).toEqual([null, []]);
  });

  // A refused No, then chat shows hera's line on the strip; Chat about this,
  // which carries no sheet, leaves the line to the screen that asked, so that
  // it is not shown twice.
  it("aRefusedNoThenChatShowsItsLineOnTheStrip", async () => {
    const w = await world();
    for (const target of [PERMISSION, POLL]) {
      w.f.on("POST", chatOf(target), refuses(409, "item_changed", CHANGED));
      w.f.on("GET", wholeOf(target), { status: 200, json: { item: parseJson(fixture(target === POLL ? "c17-poll-r6" : "permission-r8")) } });
    }
    expect((await w.flow.heldChat(show(dialog(PERMISSION)), FAST_TESTS, false)).result).toEqual(refusedWith(CHANGED));
    expect(w.flow.strip.get()?.text).toBe(CHANGED);
    await w.clock.advance(2000); w.flow.tick(w.clock.now());
    expect((await w.flow.heldChat(show(dialog(POLL)), null, false)).result).toEqual(refusedWith(CHANGED));
    expect(w.flow.strip.get()).toBeNull();
  });

  // The item of a Chat about this whose call was lost is fed to the flow
  // (`itemsToWatch`), so that a sync showing hera took it binds its id: once
  // its hold has settled refused, the item open again with the same digest,
  // the very next tap goes under a new message id and is placed.
  it("aLostChatAboutThisHeraTookIsLearnedAndTheNextTapGoesAnew", async () => {
    const w = await world();
    w.f.on("POST", chatOf(POLL), { fail: true });
    await w.flow.heldChat(show(dialog(POLL)), null, false);
    expect([...w.flow.itemsToWatch]).toEqual([POLL]);
    await w.clock.advance(3000);
    w.flow.itemsChanged([answered(idsTo(w.f, chatOf(POLL))[0]!, null, "refused", { code: "draft_mismatch", line: MISMATCH, path: "chat" })], null);
    expect([...w.flow.itemsToWatch]).toEqual([]);
    w.f.on("POST", chatOf(POLL), chatAbout());
    const again = await w.flow.heldChat(show(dialog(POLL)), null, false);
    expect([heldId(again.result), again.chatId]).toEqual([H, POLL_CHAT]);
    const ids = idsTo(w.f, chatOf(POLL));
    expect([ids.length, ids[0] === ids[1]]).toEqual([2, false]);
  });

  // With no sync between, the next tap replays the call hera took, whose
  // receipt is final: that is not a held Chat, so no chat is named to push,
  // and its line shows; the tap after goes under a new id.
  it("aReplayWhoseReceiptIsFinalIsNotHeld", async () => {
    const w = await world();
    w.f.on("POST", chatOf(POLL), { fail: true });
    await w.flow.heldChat(show(dialog(POLL)), null, false);
    await w.clock.advance(3000);
    w.f.on("POST", chatOf(POLL), replays("chat", POLL, H, { state: "refused", code: "draft_mismatch", text: MISMATCH, at: null }, { chat_id: POLL_CHAT }));
    expect(await w.flow.heldChat(show(dialog(POLL)), null, false)).toEqual(notHeld(refusedWith(MISMATCH)));
    expect([w.flow.strip.get()?.text, sending(w)]).toEqual([MISMATCH, []]);
    w.f.on("POST", chatOf(POLL), chatAbout(H2, { due_at: "2026-11-07T22:20:11.000Z" }));
    expect(heldId((await w.flow.heldChat(show(dialog(POLL)), null, false)).result)).toBe(H2);
    const ids = idsTo(w.f, chatOf(POLL));
    expect([ids.length, ids[0] === ids[1], ids[2] === ids[0]]).toEqual([3, true, false]);
  });

  // A No, then chat sent again under its id once hera took it on a lost call
  // and recorded it is hera's replay, whose receipt does not put the text
  // back: neither held nor refused, so that the sheet closes on uncertain
  // with no chat named to push and no draft kept, and the strip reads the
  // receipt's line.
  it("aReplayedNoThenChatHeraRecordedClosesTheSheet", async () => {
    const w = await world();
    w.f.on("POST", chatOf(PERMISSION), { fail: true });
    await w.flow.heldChat(show(dialog(PERMISSION)), FAST_TESTS, false);
    expect(draftOf(w, PERMISSION)?.text).toBe(FAST_TESTS);
    await w.clock.advance(3000);
    w.f.on("POST", chatOf(PERMISSION), replays("chat", PERMISSION, H, { state: "recorded", code: null, text: RECORDED, at: null }, { chat_id: PERMISSION_CHAT }));
    expect(await w.flow.heldChat(show(dialog(PERMISSION)), FAST_TESTS, false)).toEqual(notHeld({ type: "uncertain", line: RECORDED }));
    expect([draftOf(w, PERMISSION), await w.drafts.get(PERMISSION), sending(w)]).toEqual([null, null, []]);
    expect(w.flow.strip.get()).toMatchObject({ text: RECORDED, undoable: false });
  });

  // hera's `Send as a command?` is the sheet's to ask, so the strip, which
  // says what became of the send once the sheet is closed, reads `Not sent
  // \u00B7 Send` and never the question.
  it("aCommandQuestionLeavesNotSentOnTheStrip", async () => {
    const w = await world();
    w.f.on("POST", chatOf(PERMISSION), asksFirst(PERMISSION, H, PERMISSION_CHAT));
    expect(await w.flow.heldChat(show(dialog(PERMISSION)), "/compact", false)).toEqual({ result: refusedWith(ASKS_COMMAND), chatId: null, asksCommand: true });
    expect(w.flow.strip.get()).toEqual(outcome(w, NOT_SENT, PERMISSION));
    expect([draftOf(w, PERMISSION)?.text, sending(w)]).toEqual(["/compact", []]);
  });

  // An Undo during a lost Chat about this, honoured once a sync shows its
  // hold, binds the id hera took, so that the next tap goes under a new one.
  it("anUndoneLostChatAboutThisBindsItsId", async () => {
    const w = await world();
    const posted = gate(w.f, "POST", chatOf(POLL), { fail: true });
    w.f.on("DELETE", holdOf(H), cancelled(H, "chat", POLL));
    const chatting = w.flow.heldChat(show(dialog(POLL)), null, false);
    await arrived(w.f, 1);
    await w.flow.undo();
    posted.open();
    await chatting;
    // hera's two frames, the hold's and then the item's: the item names the message id beside the hold, and the hold alone is taken for no held Chat.
    w.flow.holdsChanged([hold(w, H, "chat", POLL, "held")], null);
    await settle();
    expect(deletes(w.f)).toEqual([]);
    w.flow.itemsChanged([answered(idsTo(w.f, chatOf(POLL))[0]!, null, "held", { holdId: H, path: "chat" })], null);
    await until(() => deletes(w.f).length === 1);
    await until(() => sending(w).length === 0);
    w.flow.holdsChanged([hold(w, H, "chat", POLL, "cancelled")], null);
    expect([...w.flow.itemsToWatch]).toEqual([]);
    w.f.on("POST", chatOf(POLL), chatAbout(H2));
    expect(heldId((await w.flow.heldChat(show(dialog(POLL)), null, false)).result)).toBe(H2);
    const ids = idsTo(w.f, chatOf(POLL));
    expect([ids.length, ids[0] === ids[1]]).toEqual([2, false]);
  });

  // A held Chat whose Undo John asked for while its call was out, cancelled
  // as soon as the 202 came, is not held: no chat is named to push.
  it("aHeldChatUndoneDuringItsCallIsNotHeld", async () => {
    const w = await world();
    const posted = gate(w.f, "POST", chatOf(POLL), chatAbout());
    w.f.on("DELETE", holdOf(H), cancelled(H, "chat", POLL));
    const chatting = w.flow.heldChat(show(dialog(POLL)), null, false);
    await arrived(w.f, 1);
    await w.flow.undo();
    posted.open();
    expect(await chatting).toEqual(notHeld(refusedWith(NOT_SENT)));
    expect([sending(w), deletes(w.f)]).toEqual([[], [holdOf(H)]]);
  });

  // An Undo tapped while a Chat about this was out, whose 202 is then lost,
  // takes the hold that a sync's item names under its message id, and undoes
  // it. The Swift's flow takes it from the hold of op `chat` alone; here a
  // hold alone is never a held Chat's, since every window of the browser is
  // this device (the design, 7.8).
  it("anUndoDuringALostHeldChatCancelsTheHoldASyncShows", async () => {
    const w = await world();
    const posted = gate(w.f, "POST", chatOf(POLL), { fail: true });
    w.f.on("DELETE", holdOf(H), cancelled(H, "chat", POLL));
    const chatting = w.flow.heldChat(show(dialog(POLL)), null, false);
    await arrived(w.f, 1);
    await w.flow.undo();
    posted.open();
    expect(await chatting).toEqual(notHeld({ type: "uncertain", line: OFFLINE }));
    expect([sending(w), deletes(w.f)]).toEqual([[POLL], []]);
    // A hold of another op on the poll, another device's, and this device's own of op `chat` with no item to name its message id, is not its own.
    w.flow.holdsChanged([hold(w, H2, "reply", POLL, "held"), hold(w, H3, "chat", POLL, "held", { device_id: "0a1b2c3d4e5f" })], null);
    w.flow.holdsChanged([hold(w, H, "chat", POLL, "held")], null);
    await settle();
    expect(deletes(w.f)).toEqual([]);
    w.flow.itemsChanged([answered(idsTo(w.f, chatOf(POLL))[0]!, null, "held", { holdId: H, path: "chat" })], null);
    await until(() => deletes(w.f).length === 1);
    expect(deletes(w.f)).toEqual([holdOf(H)]);
    await until(() => sending(w).length === 0);
    w.flow.holdsChanged([hold(w, H, "chat", POLL, "cancelled")], null);
    expect(draftOf(w, POLL)).toBeNull();
  });

  // Refused

  it("aHeldChatOnAChangedViaKeepsTheText", async () => {
    const w = await world();
    w.f.on("POST", chatOf(PERMISSION), refuses(409, "item_changed", CHANGED));
    w.f.on("GET", wholeOf(PERMISSION), { status: 200, json: { item: parseJson(fixture("permission-r8")) } });
    expect(await w.flow.heldChat(show(dialog(PERMISSION)), FAST_TESTS, false)).toEqual(notHeld(refusedWith(CHANGED)));
    expect(keptDraft(w, PERMISSION)).toMatchObject({ form: "noThenChat", text: FAST_TESTS, line: CHANGED });
    expect(sending(w)).toEqual([]);
  });

  it("aViaThisCallDoesNotCarryNeedsThePane", async () => {
    const w = await world();
    expect(await w.flow.heldChat(show(dialog(STQ)), null, false)).toEqual(notHeld(refusedWith(at(dialog(STQ)))));
    const disabled = withChat(dialog(PERMISSION), { enabled: false, via: null, reason: "Answer in Discord for now" });
    expect((await w.flow.heldChat(show(disabled), FAST_TESTS, false)).result).toEqual(refusedWith("Answer in Discord for now"));
    expect([draftOf(w, PERMISSION)?.text, draftOf(w, STQ)]).toEqual([FAST_TESTS, null]);
    expect((await w.flow.heldChat(show(dialog(PERMISSION)), "a\nb", false)).result).toEqual(refusedWith(ONE_LINE));
    // A text that does not fit the item's via: a No, then chat sheet on what
    // is now Chat about this keeps its text, and No, then chat with no text
    // has nothing to send.
    expect((await w.flow.heldChat(show(dialog(POLL)), FAST_TESTS, false)).result).toEqual(refusedWith(at(dialog(POLL))));
    expect([draftOf(w, POLL)?.form, draftOf(w, POLL)?.text]).toEqual(["noThenChat", FAST_TESTS]);
    const other = await world();
    expect((await other.flow.heldChat(show(dialog(PERMISSION)), null, false)).result).toEqual(refusedWith("Nothing to send."));
    expect([other.flow.sheetDrafts.get().size, other.f.requests, w.f.requests]).toEqual([0, [], []]);
  });

  // Undo's outcome

  // Whether an Undo took effect, waits, or was refused is a value the flow
  // returns, so that a held Chat's screen goes back to its item only after an
  // Undo that took effect or waits, and stays after `Too late to undo`.
  it("undoSaysWhatBecameOfIt", async () => {
    const w = await world();
    expect(await w.flow.undo()).toEqual({ type: "nothing" });
    w.f.on("POST", chatOf(POLL), chatAbout());
    w.f.on("DELETE", holdOf(H), cancelled(H, "chat", POLL));
    await w.flow.heldChat(show(dialog(POLL)), null, false);
    expect(await w.flow.undo()).toEqual({ type: "undone" });

    w.f.on("POST", chatOf(PERMISSION), noThenChat(H2));
    await w.flow.heldChat(show(dialog(PERMISSION)), FAST_TESTS, false);
    await w.clock.advance(4000);
    expect(await w.flow.undo(), "past its hold, no Undo is offered").toEqual({ type: "nothing" });

    const g = await world();
    const posted = gate(g.f, "POST", chatOf(POLL), chatAbout());
    g.f.on("DELETE", holdOf(H), cancelled(H, "chat", POLL));
    const chatting = g.flow.heldChat(show(dialog(POLL)), null, false);
    await arrived(g.f, 1);
    expect(await g.flow.undo()).toEqual({ type: "waiting" });
    posted.open();
    await chatting;
  });

  // hera's `Too late to undo: already sent.` is the Undo's outcome, as the strip says.
  it("undoTooLateIsRefusedWithHerasLine", async () => {
    const w = await world();
    w.f.on("POST", chatOf(POLL), chatAbout());
    w.f.on("DELETE", holdOf(H), refuses(409, "hold_applied", TOO_LATE));
    await w.flow.heldChat(show(dialog(POLL)), null, false);
    expect(await w.flow.undo()).toEqual(refusedWith(TOO_LATE));
    expect(w.flow.strip.get()?.text).toBe(TOO_LATE);
  });

  // Positron (C1.6)

  // Review Focus 4's No, then chat half: a Positron item's No, then chat text
  // is in memory only and goes at the purge.
  it("aPositronNoThenChatDraftStaysInMemoryAndGoesAtBackground", async () => {
    const w = await world();
    w.knobs.offline = true;
    expect((await w.flow.heldChat(show(dialog(PERMISSION, { positron: true })), FAST_TESTS, false)).result).toEqual(refusedWith(NOT_SENT));
    expect([draftOf(w, PERMISSION)?.positron, await w.drafts.get(PERMISSION)]).toEqual([true, null]);
    w.flow.forgetPositronDrafts();
    expect(w.flow.sheetDrafts.get().size).toBe(0);
  });

  // Capabilities

  // A copy that carries R8's one-time answers but not No, then chat: hera
  // serves the permission dialog's answers and its Chat disabled, so the
  // answers go and Chat is refused at the tap. The Swift's lines on the
  // router copy's capabilities and their names are Health's (W5).
  it("r8WithoutNoThenChatAnswersTheDialogAndDisablesItsChat", async () => {
    const dialogItem = withChat(dialog(PERMISSION), { enabled: false, via: null, reason: NEEDS_PANE });
    expect(chatAction(dialogItem)).toBe("none");
    const w = await world();
    expect((await w.flow.heldChat(show(dialogItem), FAST_TESTS, false)).result).toEqual(refusedWith(NEEDS_PANE));
    expect(sentTo(w.f, chatOf(PERMISSION))).toEqual([]);
    w.f.on("POST", answerOf(PERMISSION), { status: 202, json: { ...ACCEPTED, target: PERMISSION } });
    expect(heldId(await w.flow.answer(show(dialogItem), "1", null, "screen"))).toBe(H);
  });

  // Risk

  it("aRiskyItemsHeldChatGoesFromTheScreen", async () => {
    const w = await world();
    expect(dialog(PERMISSION).risk.level).toBe("risky");
    w.f.on("POST", chatOf(PERMISSION), noThenChat());
    const chat = await w.flow.heldChat(show(dialog(PERMISSION)), FAST_TESTS, false);
    expect([heldId(chat.result), chat.chatId]).toEqual([H, PERMISSION_CHAT]);
    const sent = sentTo(w.f, chatOf(PERMISSION))[0]!;
    expect(Object.keys(sent).sort()).toEqual(["as_command", "display_digest", "hold_ms", "message_id", "text"]);
    expect(await w.outbox.all()).toEqual([]);
  });
});

describe("AnswerFlowTests.swift", () => {
  it("writesAreHeldToo", async () => {
    const w = await world();
    w.f.on("POST", readOf(POLL), accepted(H, "read", POLL));
    await w.flow.write({ type: "read" }, show(sample(POLL)));
    expect([w.flow.strip.get()?.text, bodyOf(w.f, 0).reason]).toEqual(["Marked read \u00B7 ares-pipeline \u00B7 Undo", "read"]);
    const offline = await world();
    offline.knobs.offline = true;
    expect(await offline.flow.write({ type: "noise" }, show(sample(POLL)))).toEqual(refusedWith(OFFLINE));
    expect(offline.f.requests).toEqual([]);
  });

  it("refusedWritesLeaveSending", async () => {
    const w = await world();
    w.f.on("POST", readOf(CHAT), refuses(422, "use_done", "A chat leaves with Done for now."));
    expect(await w.flow.write({ type: "read" }, show(sample(CHAT)))).toEqual(refusedWith("A chat leaves with Done for now."));
    expect([w.flow.strip.get()?.text, sending(w)]).toEqual(["A chat leaves with Done for now.", []]);
  });

  it("digestNeedsNoItem", async () => {
    const w = await world();
    w.f.on("POST", "/v1/stewards/nix-steward/digest", accepted(H, "digest", NIX_CHAT));
    expect((await w.flow.write(NIX_DIGEST, null)).type).toBe("held");
    expect([w.flow.strip.get()?.text, w.f.requests.at(-1)?.path]).toEqual(["Digest \u00B7 nix-steward \u00B7 Undo", "/v1/stewards/nix-steward/digest"]);
  });
});

// `op` on `target`, undone before its 202, and its request lost, with the
// DELETE of the hold H scripted; `reported` is reported while the call is
// out. The world, and what the write returned.
async function lostWriteAfterUndo(op: WriteOp, target: Item | null, path: string, reported: (w: World) => Hold[] = () => []): Promise<[World, FlowResult]> {
  const w = await world();
  const posted = gate(w.f, "POST", path, { fail: true });
  w.f.on("DELETE", holdOf(H), cancelled(H, "read", POLL));
  const writing = w.flow.write(op, target === null ? null : show(target));
  await arrived(w.f, 1);
  await w.flow.undo();
  w.flow.holdsChanged(reported(w), null);
  posted.open();
  return [w, await writing];
}

describe("AnswerFlowContractTests.swift", () => {
  // What every write reads

  // The hold is the setting's at each tap, read through what the flow is
  // given (`holdMs`), as hera's reach is (`offline`). The fourth write is the
  // Swift's, a steward's Digest, under the hold of 0.
  it("theSettingVoiceOverAndTheConnectionReachEveryWrite", async () => {
    const w = await world();
    w.f.on("POST", readOf(POLL), accepted(H, "read", POLL));
    w.f.on("POST", readOf(NOTICE), accepted(H2, "read", NOTICE));
    w.f.on("POST", answerOf(STQ), { status: 202, json: { ...ACCEPTED, hold_id: H3, target: STQ } });
    w.f.on("POST", "/v1/stewards/nix-steward/digest", accepted("5d3e0b2f-9c4e-4a7b-8d2f-3e4a5b6c7d8e", "digest", NIX_CHAT));
    await w.flow.write({ type: "read" }, show(sample(POLL)));
    w.knobs.holdMs = 6000;
    await w.flow.write({ type: "noise" }, show(sample(NOTICE)));
    w.knobs.holdMs = 10_000;
    await w.flow.answer(show(sample(STQ)), "A", null, "screen");
    w.knobs.holdMs = 0;
    await w.flow.write(NIX_DIGEST, null);
    expect(w.f.requests.map((_, i) => bodyOf(w.f, i).hold_ms)).toEqual([3000, 6000, 10_000, 0]);
    w.knobs.offline = true;
    expect(await w.flow.write({ type: "read" }, show(sample(CHAT)))).toEqual(refusedWith(OFFLINE));
    expect(w.f.requests.length).toBe(4);
  });

  it("anOutcomeWaitsBehindANewerUndo", async () => {
    const w = await world();
    w.f.on("POST", answerOf(POLL), { status: 202, json: { ...ACCEPTED, answer_id: null } });
    w.f.on("POST", readOf(NOTICE), accepted(H2, "read", NOTICE));
    await w.flow.answer(show(sample(POLL)), "1", null, "screen");
    const id = String(bodyOf(w.f, 0).answer_id);
    await w.flow.write({ type: "read" }, show(sample(NOTICE)));
    const newer = w.flow.strip.get();
    w.flow.itemsChanged([settled(POLL, id, "recorded", RECORDED)], null);
    expect([w.flow.strip.get(), newer?.text, sending(w)]).toEqual([newer, "Marked read \u00B7 director \u00B7 Undo", [NOTICE]]);
  });

  // Holds that end (C2.3)

  // The Swift's second write, a chat's Done for now, is W3's: its dropped
  // hold with a reason is held here on a Mark read of the second notice.
  it("holdsThatEndSettleTheirWrites", async () => {
    const w = await world();
    w.f.on("POST", readOf(NOTICE), accepted(H, "read", NOTICE));
    expect(heldId(await w.flow.write({ type: "read" }, show(sample(NOTICE))))).toBe(H);
    w.flow.holdsChanged([hold(w, H, "read", NOTICE, "held"), hold(w, A, "read", NOTICE, "applied")], null);
    expect(sending(w), "a hold still held, and one this flow did not place, settle nothing").toEqual([NOTICE]);
    w.flow.holdsChanged([hold(w, H, "read", NOTICE, "applied")], null);
    expect(sending(w)).toEqual([]);

    w.f.on("POST", readOf(NOTICE2), accepted(H2, "read", NOTICE2));
    expect(heldId(await w.flow.write({ type: "read" }, show(sample(NOTICE2))))).toBe(H2);
    expect(sending(w)).toEqual([NOTICE2]);
    w.flow.holdsChanged([hold(w, H2, "read", NOTICE2, "dropped", because(w, "Not sent: gateway restarted"))], null);
    expect([sending(w), w.flow.strip.get()]).toEqual([[], outcome(w, "Not sent: gateway restarted", NOTICE2)]);

    const g = await world();
    g.f.on("POST", readOf(NOTICE2), accepted(H, "read", NOTICE2));
    expect(heldId(await g.flow.write({ type: "noise" }, show(sample(NOTICE2))))).toBe(H);
    g.flow.holdsChanged([hold(g, H, "read", NOTICE2, "cancelled")], null);
    expect([sending(g), g.flow.strip.get()]).toEqual([[], null]);
  });

  it("aHoldThatEndsBeforeIts202StillSettles", async () => {
    const w = await world();
    const posted = gate(w.f, "POST", readOf(NOTICE), accepted(H, "read", NOTICE));
    const writing = w.flow.write({ type: "read" }, show(sample(NOTICE)));
    await arrived(w.f, 1);
    w.flow.holdsChanged([hold(w, H, "read", NOTICE, "applied")], null);
    expect(sending(w)).toEqual([NOTICE]);
    posted.open();
    expect(await writing).toEqual({ type: "held", holdId: H });
    expect(sending(w)).toEqual([]);
  });

  // Each write (C3.3; Appendix A)

  // Eight ops of `WriteOp`: a steward's Digest and, since the history plan's
  // Task 10, `D-n undo` among them, whose holds name the chat of the
  // steward's session, as hera's do, and Mark unread, which carries its item
  // and is handed none beside it, as `D-n undo` names what it acts on. The
  // Swift marks the poll read first, since its fake takes an unread only of
  // an item marked read; hera's answer is scripted here. The Swift's row on
  // a chat's Done for now is flowMessages.test.ts's.
  it("eachWriteCallsItsEndpointWithItsLine", async () => {
    const notices = [NOTICE, NOTICE2];
    const digest = await digestOfItem(sample(STQ));
    const cases: [WriteOp, Item | null, string, string, string, string, string[]][] = [
      [{ type: "read" }, sample(POSITRON), readOf(POSITRON), "{\"hold_ms\":3000,\"read\":true,\"reason\":\"read\"}", "Marked read \u00B7 Positron item \u00B7 Undo", POSITRON, [POSITRON]],
      [{ type: "noise" }, sample(NOTICE), readOf(NOTICE), "{\"hold_ms\":3000,\"read\":true,\"reason\":\"noise\"}", "Noise \u00B7 director \u00B7 Undo", NOTICE, [NOTICE]],
      [{ type: "unread", item: sample(POLL) }, null, readOf(POLL), "{\"hold_ms\":3000,\"read\":false,\"reason\":null}", "Marked unread \u00B7 ares-pipeline \u00B7 Undo", POLL, []],
      [{ type: "more" }, sample(STQ), "/v1/items/" + STQ + "/more", "{\"hold_ms\":3000}", "More \u00B7 ingest-2 \u00B7 Undo", STQ, []],
      [{ type: "drop" }, sample(STQ), "/v1/items/" + STQ + "/drop", "{\"confirmed\":true,\"display_digest\":\"" + digest + "\",\"hold_ms\":3000}", "Drop \u00B7 ingest-2 \u00B7 Undo", STQ, [STQ]],
      [{ type: "undoDecision", itemId: "stq:nix-steward:nix-4", steward: "nix-steward", decision: "D-3" }, null, "/v1/decisions/nix-steward/D-3/undo", "{\"confirmed\":true,\"hold_ms\":3000}", "D-3 undo \u00B7 nix-steward \u00B7 Undo", NIX_CHAT, []],
      [NIX_DIGEST, null, "/v1/stewards/nix-steward/digest", "{\"hold_ms\":3000}", "Digest \u00B7 nix-steward \u00B7 Undo", NIX_CHAT, []],
      [{ type: "readBatch", ids: notices }, null, "/v1/items/read", "{\"hold_ms\":3000,\"ids\":[\"" + NOTICE + "\",\"" + NOTICE2 + "\"]}", "Marked read: 2 notices \u00B7 Undo", NOTICE, notices],
    ];
    for (const [op, target, path, sent, line, heldTarget, marks] of cases) {
      const w = await world(), holdOp = op.type === "noise" ? "read" : op.type === "readBatch" ? "read-batch" : op.type === "undoDecision" ? "undo-decision" : op.type;
      w.f.on("POST", path, accepted(H, holdOp, heldTarget, op.type === "readBatch" ? { targets: notices } : {}));
      expect(await w.flow.write(op, target === null ? null : show(target)), op.type).toEqual({ type: "held", holdId: H });
      const request = w.f.requests[0]!;
      // Each body is the Swift's and, since W7's Task 8, the write's own id beside it (C3.1's `write_id`).
      expect([request.method, request.path, withoutWriteId(textOf(request))], op.type).toEqual(["POST", path, sent]);
      // The held strip names its hold.
      expect(w.flow.strip.get(), op.type).toEqual({ text: line, undoable: true, tone: "neutral", target: heldTarget, untilMs: w.clock.now() + 3000, holdId: H });
      expect(sending(w), op.type).toEqual(marks);
    }
  });

  it("aWriteTheDeviceCannotMakeIsRefused", async () => {
    const w = await world();
    const needsPane = sample(STQ, { marks: { ...sample(STQ).marks, needs_pane: "Answer in the pane" } });
    expect(await w.flow.write({ type: "drop" }, show(needsPane))).toEqual(refusedWith(PANE));
    expect(await w.flow.write({ type: "read" }, null)).toEqual(refusedWith(PANE));
    expect([w.f.requests, sending(w)]).toEqual([[], []]);
    // A call that gets no answer shows the offline line for 2 s.
    const g = await world();
    g.f.on("POST", readOf(POLL), { fail: true });
    expect(await g.flow.write({ type: "read" }, show(sample(POLL)))).toEqual(refusedWith(OFFLINE));
    expect([sending(g), g.flow.strip.get()]).toEqual([[], outcome(g, OFFLINE, POLL)]);
  });

  // Undo (S6.6, C3.3)

  it("undoTakesBackTheNewestWriteWhileItCan", async () => {
    const w = await world();
    w.f.on("POST", readOf(NOTICE), accepted(H, "read", NOTICE));
    w.f.on("POST", answerOf(POLL), { status: 202, json: { ...ACCEPTED, hold_id: H2 } });
    w.f.on("DELETE", holdOf(H2), cancelled(H2, "answer", POLL));
    await w.flow.write({ type: "read" }, show(sample(NOTICE)));
    expect(heldId(await w.flow.answer(show(sample(POLL)), "1", null, "screen"))).toBe(H2);
    await w.flow.undo();
    expect([w.f.requests.at(-1)?.path, sending(w), w.flow.strip.get()]).toEqual([holdOf(H2), [NOTICE], null]);
    await w.clock.advance(3000);
    await w.flow.undo();
    expect(deletes(w.f), "a hold at its due time is not undone").toEqual([holdOf(H2)]);
  });

  // A refused Undo settles its write by hera's answer, so that nothing stays
  // `sending`. 409 `hold_applied`: the hold took effect, and its items leave
  // `sending` as an applied hold's do. 404 `hold_not_found`: hera holds
  // nothing for it, and its items leave `sending`. The hold's later end
  // changes nothing, nothing is left to undo, and the item takes an answer
  // again. Any other refusal leaves the hold as it stands, for Undo to try
  // again. The Swift's row on a Done for now is W3's; its row on a Digest
  // stands beside a More's, each a write that marks no item.
  it("aRefusedUndoSettlesTheWriteByHerasAnswer", async () => {
    const notices = [NOTICE, NOTICE2];
    const refusals = [[409, "hold_applied", TOO_LATE], [404, "hold_not_found", "Nothing to undo."]] as const;
    const cases: [WriteOp, Item | null, string, string, string, string[]][] = [
      [{ type: "read" }, sample(POLL), readOf(POLL), "read", POLL, [POLL]],
      [{ type: "noise" }, sample(NOTICE), readOf(NOTICE), "read", NOTICE, [NOTICE]],
      [{ type: "readBatch", ids: notices }, null, "/v1/items/read", "read-batch", NOTICE, notices],
      // No marks.
      [{ type: "more" }, sample(STQ), "/v1/items/" + STQ + "/more", "more", STQ, []],
      // No marks; and the line names what the 202 named, here a chat, not the steward the tap named.
      [NIX_DIGEST, null, "/v1/stewards/nix-steward/digest", "digest", CHAT, []],
    ];
    for (const [op, target, path, holdOp, held, marks] of cases) {
      for (const [status, code, reason] of refusals) {
        const w = await world(), label = op.type + " " + status;
        w.f.on("POST", path, accepted(H, holdOp, held));
        w.f.on("DELETE", holdOf(H), refuses(status, code, reason));
        expect(await w.flow.write(op, target === null ? null : show(target)), label).toEqual({ type: "held", holdId: H });
        expect(sending(w), label).toEqual(marks);
        await w.flow.undo();
        expect(w.flow.strip.get(), label).toEqual(outcome(w, reason, held));
        expect(sending(w), label + ": its items leave sending").toEqual([]);
        w.flow.holdsChanged([hold(w, H, holdOp, held, "applied")], null);
        await w.flow.undo();
        expect([sending(w), deletes(w.f).length], label + ": nothing is left to undo").toEqual([[], 1]);
      }
    }

    // The item takes an answer again: nothing of the Mark read is left to refuse it.
    const w = await world();
    w.f.on("POST", readOf(POLL), accepted(H, "read", POLL));
    w.f.on("DELETE", holdOf(H), refuses(409, "hold_applied", TOO_LATE));
    w.f.on("POST", answerOf(POLL), { status: 202, json: { ...ACCEPTED, hold_id: H2 } });
    await w.flow.write({ type: "read" }, show(sample(POLL)));
    await w.flow.undo();
    w.flow.holdsChanged([hold(w, H, "read", POLL, "applied")], null);
    expect(await w.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "held", holdId: H2 });

    // Refused for a reason of the request's own: the hold stands, and the next Undo drops it.
    const h = await world();
    h.f.on("POST", readOf(POLL), accepted(H, "read", POLL));
    h.f.on("DELETE", holdOf(H), { status: 429, json: { error: { code: "rate_limited", reason: "Too many requests: wait 1 s.", args: {}, retry_after_s: 1 } } });
    await h.flow.write({ type: "read" }, show(sample(POLL)));
    await h.flow.undo();
    expect([sending(h), h.flow.strip.get()?.text]).toEqual([[POLL], "Too many requests: wait 1 s."]);
    h.f.on("DELETE", holdOf(H), cancelled(H, "read", POLL));
    await h.flow.undo();
    expect([sending(h), deletes(h.f).length]).toEqual([[], 2]);
  });

  // A write settles once, whichever comes first of its hold's end and hera's
  // refusal of its Undo: the later one leaves its item alone, even when a new
  // answer has made the item `sending` again meanwhile.
  it("aWriteSettlesOnceWhicheverWordComesFirst", async () => {
    const ends = [["applied", 409, "hold_applied", TOO_LATE], ["dropped", 404, "hold_not_found", "Nothing to undo."]] as const;
    for (const [state, status, code, reason] of ends) {
      const w = await world();
      w.f.on("POST", readOf(POLL), accepted(H, "read", POLL));
      w.f.on("POST", answerOf(POLL), { status: 202, json: { ...ACCEPTED, hold_id: H2 } });
      const deleting = gate(w.f, "DELETE", holdOf(H), refuses(status, code, reason));
      await w.flow.write({ type: "read" }, show(sample(POLL)));
      const undoing = w.flow.undo();
      await arrived(w.f, 2);
      w.flow.holdsChanged([hold(w, H, "read", POLL, state)], null);
      expect(sending(w), state).toEqual([]);
      expect(await w.flow.answer(show(sample(POLL)), "1", null, "screen"), state).toEqual({ type: "held", holdId: H2 });
      deleting.open();
      await undoing;
      expect(sending(w), state + ": the answer stays sending until its receipt").toEqual([POLL]);
    }
  });

  // An Undo asked before the 202 meets a hold that ended meanwhile: that end
  // settles the write first. An applied hold's items leave `sending`, and its
  // DELETE still goes, for hera's line on why it is too late. A dropped hold
  // leaves nothing to undo, so no DELETE goes, and the strip says why it was
  // not sent.
  it("anEarlyEndSettlesAWriteWhoseUndoWaitsForIts202", async () => {
    const w = await world();
    const posted = gate(w.f, "POST", readOf(NOTICE), accepted(H, "read", NOTICE));
    w.f.on("DELETE", holdOf(H), refuses(409, "hold_applied", TOO_LATE));
    const writing = w.flow.write({ type: "read" }, show(sample(NOTICE)));
    await arrived(w.f, 1);
    await w.flow.undo();
    expect([w.flow.strip.get(), sending(w)]).toEqual([null, [NOTICE]]);
    w.flow.holdsChanged([hold(w, H, "read", NOTICE, "applied")], null);
    posted.open();
    expect(await writing).toEqual({ type: "held", holdId: H });
    expect([sending(w), w.flow.strip.get()?.text, deletes(w.f)]).toEqual([[], TOO_LATE, [holdOf(H)]]);

    const g = await world();
    const held = gate(g.f, "POST", readOf(NOTICE), accepted(H, "read", NOTICE));
    const dropping = g.flow.write({ type: "read" }, show(sample(NOTICE)));
    await arrived(g.f, 1);
    await g.flow.undo();
    g.flow.holdsChanged([hold(g, H, "read", NOTICE, "dropped", because(g, "Not sent: gateway restarted"))], null);
    held.open();
    expect(await dropping).toEqual({ type: "held", holdId: H });
    expect([sending(g), g.flow.strip.get()?.text, deletes(g.f)]).toEqual([[], "Not sent: gateway restarted", []]);
  });

  // A second Undo while one is under way undoes nothing older: the strip
  // stops offering Undo at the first tap, and the write being undone keeps
  // Undo's place until hera answers, before its 202 as after. Once that Undo
  // has settled, the next takes the newest write still in its hold.
  it("aSecondUndoWhileOneIsUnderWayUndoesNothingOlder", async () => {
    const a = "11111111-2b4d-4e5f-8a9b-0c1d2e3f4a5b", b = "22222222-2b4d-4e5f-8a9b-0c1d2e3f4a5b";
    const w = await world();
    w.f.on("POST", readOf(NOTICE), accepted(a, "read", NOTICE));
    w.f.on("POST", answerOf(POLL), { status: 202, json: { ...ACCEPTED, hold_id: b, receipt: null } });
    w.f.on("DELETE", holdOf(a), cancelled(a, "read", NOTICE));
    const deleting = gate(w.f, "DELETE", holdOf(b), cancelled(b, "answer", POLL));
    await w.flow.write({ type: "read" }, show(sample(NOTICE)));
    await w.flow.answer(show(sample(POLL)), "1", null, "screen");
    const first = w.flow.undo();
    await arrived(w.f, 3);
    expect(w.flow.strip.get(), "the strip stops offering Undo once one is under way").toBeNull();
    await w.flow.undo();
    deleting.open();
    await first;
    expect([deletes(w.f), sending(w)]).toEqual([[holdOf(b)], [NOTICE]]);
    await w.flow.undo();
    expect([deletes(w.f), sending(w)]).toEqual([[holdOf(b), holdOf(a)], []]);

    const g = await world();
    g.f.on("POST", readOf(NOTICE), accepted(a, "read", NOTICE));
    g.f.on("DELETE", holdOf(b), cancelled(b, "answer", POLL));
    const posted = gate(g.f, "POST", answerOf(POLL), { status: 202, json: { ...ACCEPTED, hold_id: b, receipt: null } });
    await g.flow.write({ type: "read" }, show(sample(NOTICE)));
    const answering = g.flow.answer(show(sample(POLL)), "1", null, "screen");
    await arrived(g.f, 2);
    await g.flow.undo();
    await g.flow.undo();
    posted.open();
    expect(await answering).toEqual({ type: "held", holdId: b });
    expect([deletes(g.f), sending(g)]).toEqual([[holdOf(b)], [NOTICE]]);
  });

  // The strip offers Undo only for a write that can still be undone: once
  // its hold is applied, or dropped with no line to show, its Undo strip
  // goes, so that no tap on it reaches an older write. The Swift's last
  // write, a chat's Done for now, is W3's: its hold dropped with no reason is
  // held here on a Not a question.
  it("aSettledWriteTakesItsUndoStripWithIt", async () => {
    const w = await world();
    w.knobs.holdMs = 5000;
    w.f.on("POST", readOf(NOTICE), accepted(H, "read", NOTICE, { due_at: "2026-11-07T22:20:10.000Z" }));
    await w.flow.write({ type: "read" }, show(sample(NOTICE)));
    w.knobs.holdMs = 1000;
    w.f.on("POST", answerOf(POLL), { status: 202, json: { ...ACCEPTED, hold_id: H2, due_at: "2026-11-07T22:20:06.000Z" } });
    expect(heldId(await w.flow.answer(show(sample(POLL)), "1", null, "screen"))).toBe(H2);
    expect(w.flow.strip.get()?.undoable).toBe(true);
    // An applied answer's line stays without its Undo, for the outcome to take its place (John's word of 2026-12-02; answerFlow.test.ts holds its life).
    w.flow.holdsChanged([hold(w, H2, "answer", POLL, "applied")], null);
    expect([w.flow.strip.get()?.undoable, w.flow.strip.get()?.holdId, sending(w)]).toEqual([false, null, [NOTICE, POLL]]);
    w.f.on("POST", readOf(NOTICE2), accepted(H3, "read", NOTICE2));
    expect(heldId(await w.flow.write({ type: "noise" }, show(sample(NOTICE2))))).toBe(H3);
    w.flow.holdsChanged([hold(w, H3, "read", NOTICE2, "dropped")], null);
    expect([w.flow.strip.get(), sending(w)]).toEqual([null, [NOTICE, POLL]]);
  });

  // Each write on its way is tracked by itself, not by its item. A Mark read
  // on an item whose answer is on its way, refused or accepted and settled,
  // leaves the answer's `sending` mark and its receipt's tracking as they
  // were, and a second answer is still refused with the answer's own line.
  it("aWriteOnAnItemWithAnAnswerOnItsWayLeavesTheAnswerAlone", async () => {
    const held = { state: "held", code: null, text: "Answered 1 \u00B7 Undo", at: null };
    const w = await world();
    w.f.on("POST", answerOf(POLL), { status: 202, json: { ...ACCEPTED, answer_id: null, receipt: held } });
    w.f.on("POST", readOf(POLL), refuses(409, "item_changed", CHANGED));
    expect(await w.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "held", holdId: H });
    const answerId = String(bodyOf(w.f, 0).answer_id);
    expect(await w.flow.write({ type: "read" }, show(sample(POLL)))).toEqual(refusedWith(CHANGED));
    expect(sending(w), "a refused Mark read leaves the answer's mark").toEqual([POLL]);
    // The answer's own line, which names its option by the label and stands through the hold (the owner's word of 2026-12-02).
    expect(await w.flow.answer(show(sample(POLL)), "2", null, "screen")).toEqual(refusedWith("Answered File (2) only \u00B7 ares-pipeline \u00B7 Undo"));
    w.flow.itemsChanged([settled(POLL, answerId, "recorded", RECORDED)], null);
    expect([sending(w), w.flow.strip.get()?.text], "the answer's receipt still settles it").toEqual([[], RECORDED]);

    const g = await world();
    g.f.on("POST", answerOf(POLL), { status: 202, json: { ...ACCEPTED, answer_id: null, receipt: held } });
    g.f.on("POST", readOf(POLL), accepted(H2, "read", POLL));
    await g.flow.answer(show(sample(POLL)), "1", null, "screen");
    const id = String(bodyOf(g.f, 0).answer_id);
    expect([heldId(await g.flow.write({ type: "read" }, show(sample(POLL)))), sending(g)]).toEqual([H2, [POLL]]);
    expect(await g.flow.answer(show(sample(POLL)), "2", null, "screen"), "the first write's line").toEqual(refusedWith("Answered File (2) only \u00B7 ares-pipeline \u00B7 Undo"));
    g.flow.holdsChanged([hold(g, H2, "read", POLL, "applied")], null);
    expect(sending(g), "the Mark read's hold applied, and the answer still waits for its receipt").toEqual([POLL]);
    g.flow.itemsChanged([settled(POLL, id, "recorded", RECORDED)], null);
    expect(sending(g), "the Mark read did not take the answer's tracking").toEqual([]);
  });

  // Every held write that is not an answer takes the lost Undo's path. John
  // undoes a Mark read, a Drop or a batch read before its 202, and the
  // request is lost: hera may hold it, so the Undo waits for a sync, the
  // items of a Mark read or a batch `sending` till then, and the strip says
  // the device is offline.
  //
  // The Swift then takes a held hold of the write's op on its target, the
  // same ids for a batch, placed by this device, and its DELETE goes at once.
  // Here no such hold is taken (W7's Task 13; the parity plan's decision 6):
  // every window of the browser is this device and a hold names no write, so
  // a hold of that op on that item may be the hold of the same write made in
  // another window, which a lost write's Undo must not cancel. The write
  // waits for the sync served at least 60 s after its request, which drops
  // it, with no DELETE.
  //
  // The one write that takes a hold a frame reports is a Digest, by the chat
  // of its steward's session, which its op names: hera keeps one held Digest
  // for a steward (C3.4), so a held hold of `digest` on that chat, placed by
  // this device, is the one this Digest was given, and its DELETE goes at
  // once. A hold on another chat, of another op or of another device is not
  // taken; and a Digest whose op names no session takes none, as every
  // Digest here did before (the dashboard plan's pre-flight, E16).
  it("anUndoBeforeA202OfAnyWriteWhoseRequestIsLostWaitsForASync", async () => {
    const held = (w: World, op: string, target: string, over: Partial<Hold> = {}): Hold => hold(w, H, op, target, "held", over);

    const [w, result] = await lostWriteAfterUndo({ type: "read" }, sample(NOTICE), readOf(NOTICE));
    expect([result, sending(w), deletes(w.f)]).toEqual([{ type: "uncertain", line: OFFLINE }, [NOTICE], []]);
    expect(w.flow.strip.get()).toMatchObject({ text: OFFLINE, undoable: false });
    w.flow.holdsChanged([held(w, "read", POLL), held(w, "unread", NOTICE), held(w, "read", NOTICE, { device_id: "0a1b2c3d4e5f" })], null);
    await settle();
    expect([sending(w), deletes(w.f)], "another target, op or device is not its hold").toEqual([[NOTICE], []]);
    w.flow.holdsChanged([held(w, "read", NOTICE)], null);
    await settle();
    expect([sending(w), deletes(w.f), w.flow.strip.get()?.undoable], "nor is the hold of its op, on its item, by this device").toEqual([[NOTICE], [], false]);

    // Reported while the call was out: not taken either.
    const [g] = await lostWriteAfterUndo({ type: "drop" }, sample(STQ), "/v1/items/" + STQ + "/drop", (one) => [held(one, "drop", STQ)]);
    await settle();
    expect(deletes(g.f)).toEqual([]);

    // A Digest's hold names the chat of its steward's session, as its op does: that hold is taken, and no other.
    const [d, digested] = await lostWriteAfterUndo(NIX_DIGEST, null, "/v1/stewards/nix-steward/digest");
    expect([digested, d.flow.strip.get()?.text, d.flow.strip.get()?.undoable]).toEqual([{ type: "uncertain", line: OFFLINE }, OFFLINE, false]);
    d.flow.holdsChanged([held(d, "digest", CHAT), held(d, "undo-decision", NIX_CHAT), held(d, "digest", NIX_CHAT, { device_id: "0a1b2c3d4e5f" })], null);
    await settle();
    expect(deletes(d.f), "another chat, op or device is not its hold").toEqual([]);
    d.flow.holdsChanged([held(d, "digest", NIX_CHAT)], null);
    await until(() => deletes(d.f).length === 1);
    await settle();
    expect([deletes(d.f), [...d.flow.digests.get()], await d.flow.undo()]).toEqual([[holdOf(H)], [], { type: "nothing" }]);
    // One whose op names no session takes none, and a sync a minute on drops the write.
    const [n] = await lostWriteAfterUndo({ type: "digest", steward: "nix-steward", sessionId: null }, null, "/v1/stewards/nix-steward/digest");
    n.flow.holdsChanged([held(n, "digest", NIX_CHAT), held(n, "digest", CHAT)], null);
    await settle();
    expect(deletes(n.f)).toEqual([]);
    n.flow.holdsChanged([], syncedAfter(n, 60));
    await settle();
    expect([await n.flow.undo(), deletes(n.f)]).toEqual([{ type: "nothing" }, []]);

    // A batch's hold names its ids: it is not taken either, in whatever order it names them.
    const ids = [NOTICE, "page:fedcba9876543210fedcba9876543210"];
    const [k] = await lostWriteAfterUndo({ type: "readBatch", ids }, null, "/v1/items/read");
    k.flow.holdsChanged([held(k, "read-batch", NOTICE, { targets: [NOTICE] }), held(k, "read-batch", ids[1]!, { targets: [...ids].reverse() })], null);
    await settle();
    expect([deletes(k.f), sending(k)]).toEqual([[], ids]);

    // No word of it but a sync a minute on: it goes, with no DELETE.
    const [m] = await lostWriteAfterUndo({ type: "read" }, sample(NOTICE), readOf(NOTICE));
    m.flow.holdsChanged([], syncedAfter(m, 59));
    expect(sending(m)).toEqual([NOTICE]);
    m.flow.holdsChanged([], syncedAfter(m, 60));
    expect([sending(m), deletes(m.f)]).toEqual([[], []]);
  });

  // A Digest's hold names the chat of its steward's session. While another
  // steward's Digest waits for its 202, a held Digest hold on that one's chat
  // is that one's, and an undone Digest whose call was lost does not take
  // it, nor DELETE it; its own hold is taken, and its DELETE goes. The
  // Swift's Digest names no chat, so it tells the two apart by whether
  // another Digest still waits; here each is known by the chat of its
  // steward's session, which its op names (W7's Task 13), and the Swift's
  // values hold: the sibling's hold is left, and the undone one's is undone.
  it("anUndoneLostDigestTakesNoHoldWhileAnotherDigestAwaitsItsReply", async () => {
    const mine = H, sibling = H2;
    const w = await world();
    const first = gate(w.f, "POST", "/v1/stewards/nix-steward/digest", { fail: true });
    const second = gate(w.f, "POST", "/v1/stewards/mail-steward/digest", accepted(sibling, "digest", MAIL_CHAT));
    w.f.on("DELETE", holdOf(sibling), cancelled(sibling, "digest", MAIL_CHAT));
    w.f.on("DELETE", holdOf(mine), cancelled(mine, "digest", NIX_CHAT));
    const undone = w.flow.write(NIX_DIGEST, null);
    await arrived(w.f, 1);
    await w.flow.undo();
    const other = w.flow.write(MAIL_DIGEST, null);
    await arrived(w.f, 2);
    first.open();
    expect(await undone).toEqual({ type: "uncertain", line: OFFLINE });
    w.flow.holdsChanged([hold(w, sibling, "digest", MAIL_CHAT, "held")], null);
    await settle();
    expect(deletes(w.f), "the sibling's hold is not the undone Digest's").toEqual([]);
    second.open();
    expect(await other).toEqual({ type: "held", holdId: sibling });
    w.flow.holdsChanged([hold(w, mine, "digest", NIX_CHAT, "held")], null);
    await until(() => deletes(w.f).length === 1);
    expect(deletes(w.f)).toEqual([holdOf(mine)]);
    await settle();
    // The other Digest's Undo is its own hold's still, by its 202.
    expect(w.flow.strip.get()).toMatchObject({ text: "Digest \u00B7 mail-steward \u00B7 Undo", undoable: true, holdId: sibling });
    expect(await w.flow.undo()).toEqual({ type: "undone" });
    expect([deletes(w.f), await w.flow.undo()]).toEqual([[holdOf(mine), holdOf(sibling)], { type: "nothing" }]);
  });

  // hera took a write whose 2xx the device cannot read, so it is neither lost
  // nor queued. It settles uncertain: C11.2's line for 2 s, with no Undo. A
  // write with no receipt to wait for leaves `sending` at once. A DELETE's
  // 2xx says the hold was dropped, read or not. These are the Swift's lines
  // on a Mark read; its lines on an answer are answerFlow.test.ts's.
  it("aTwoHundredTheDeviceCannotReadSettlesUncertain", async () => {
    const w = await world();
    w.f.on("POST", readOf(NOTICE), { status: 202, text: "" });
    expect(await w.flow.write({ type: "read" }, show(sample(NOTICE)))).toEqual({ type: "uncertain", line: UNCERTAIN });
    expect([sending(w), w.flow.strip.get()], "the Mark read leaves sending at once").toEqual([[], outcome(w, UNCERTAIN, NOTICE, "warning")]);
    expect(await w.flow.undo()).toEqual({ type: "nothing" });

    // A DELETE whose 200 cannot be read dropped the hold all the same.
    const k = await world();
    k.f.on("POST", readOf(NOTICE), accepted(H, "read", NOTICE));
    k.f.on("DELETE", holdOf(H), { status: 200, text: "not json" });
    await k.flow.write({ type: "read" }, show(sample(NOTICE)));
    await k.flow.undo();
    expect([sending(k), k.flow.strip.get(), deletes(k.f)]).toEqual([[], null, [holdOf(H)]]);
  });

  // For each item in `sending` the flow carries the line its bar reads, from
  // the oldest write on its way to it: `Sending {key}` for an answer, and for
  // any other write its own line, the device's at the tap, then the 202's
  // `receipt.text`, without the ` \u00B7 Undo` the strip's button stands for.
  // The line goes when the item leaves `sending`.
  it("theFlowCarriesTheBarsLineForEachItemOnItsWay", async () => {
    const w = await world();
    const answeredGate = gate(w.f, "POST", answerOf(POLL), { status: 202, json: { ...ACCEPTED, answer_id: null, receipt: null } });
    const receipt = { state: "held", code: null, text: "Marked read \u00B7 director (hera) \u00B7 Undo", at: null };
    const marked = gate(w.f, "POST", readOf(NOTICE), accepted(H2, "read", NOTICE, { receipt }));
    const answering = w.flow.answer(show(sample(POLL)), "2", null, "screen");
    await arrived(w.f, 1);
    const marking = w.flow.write({ type: "read" }, show(sample(NOTICE)));
    await arrived(w.f, 2);
    expect([...w.flow.marks.get().sendingLines]).toEqual([[POLL, "Sending 2"], [NOTICE, "Marked read \u00B7 director"]]);
    marked.open();
    await marking;
    expect(barLine(w, NOTICE), "the 202's receipt, without its Undo").toBe("Marked read \u00B7 director (hera)");
    answeredGate.open();
    await answering;
    w.flow.holdsChanged([hold(w, H2, "read", NOTICE, "applied")], null);
    expect([sending(w), [...w.flow.marks.get().sendingLines]]).toEqual([[POLL], [[POLL, "Sending 2"]]]);
  });

  // hera's replay of a write other than an answer whose hold it has pruned
  // carries `due_at` null: the write is over, with no Undo and no countdown
  // to a hold that ended long ago, and its items leave `sending`.
  it("aReplayedWriteWhoseHoldIsGoneOffersNoUndo", async () => {
    const w = await world();
    w.f.on("POST", readOf(POLL), accepted(H, "read", POLL, { due_at: null, replayed: true }));
    expect(await w.flow.write({ type: "read" }, show(sample(POLL)))).toEqual({ type: "held", holdId: H });
    expect(w.flow.strip.get()).toMatchObject({ undoable: false, untilMs: w.clock.now() + 2000 });
    expect([w.flow.strip.get()?.text.startsWith("Marked read"), sending(w)]).toEqual([true, []]);
  });

  // The Swift's lines on the two lines of the history's held writes.
  it("theHoldAndTheStripsLines", () => {
    expect([L.markedUnread("t"), L.decisionUndo("D-3", "nix-steward")]).toEqual(["Marked unread \u00B7 t \u00B7 Undo", "D-3 undo \u00B7 nix-steward \u00B7 Undo"]);
  });
});

// The store's test of the messages a chat's first Positron snapshot takes
// out of the outbox (C1.6, C3.4), on the flow together with the stores it
// stands on: the write is the cache's, which removes the chat's messages in
// its own transaction, and what it removed is handed to the flow
// (`messagesTurnedPositron`), as the session hands it after each write, so
// that the texts go back to John once, from memory (`takeTextsBack`). The
// Swift's items are the poll sample under the ids it gives; its `now` is T0.
describe("InboxStoreContractTests.swift", () => {
  it("aChatsFirstPositronSnapshotTakesItsQueuedMessagesOutOfTheOutbox", async () => {
    const w = await world();
    const cache = new Cache(w.db);
    // A tag is 16 hex digits here (C7.1), each item's its own, where the Swift's is the id's last 16 characters.
    const poll = (id: string, tag: string): Item => item("c17-poll", { id, tag: tag.repeat(16) });
    const chat = poll("chat:aaaaaaaa-1794000000", "a"), other = poll("chat:bbbbbbbb-1794000000", "b"), question = poll("qna:aaaaaaaaaaaa", "c");
    const counts = { unread: 3, blocking: 3, rest: 0, badge: 3, check: 0, unreachable: {} };
    let next = 0;
    const page = async (items: Item[]): Promise<boolean> => {
      next += 1;
      return (await cache.applyPage({ items, next, counts, health: null, roster: [], syncedAt: null }, await cache.stand())).written;
    };
    const queue = (id: string, text: string, to: Item, ago: number): Promise<void> =>
      w.outbox.enqueueMessage(to, { messageId: id, text, givenAt: formatWireTime(T0 - ago), holdMs: 3000, tap: tapOf([]), tried: false });
    const waiting = async (): Promise<string[]> => (await w.outbox.all()).map((entry) => entry.id);
    const handOver = (): void => w.flow.messagesTurnedPositron(entriesOf(cache.takeTurnedPositron(), DEVICE));
    expect(await page([chat, other, question])).toBe(true);
    await queue("m-1", "Append speed most.", chat, 4000);
    await queue("m-2", "Keep it greppable.", other, 3000);
    await queue("m-3", "Size least.", chat, 2000);
    await w.outbox.enqueueAnswer(show(question), { key: "1", condition: null, path: "screen", answerId: "a-1", givenAt: formatWireTime(T0 - 1000), holdMs: 3000, tried: false });
    const positron: Item = { ...chat, positron: true, rev: chat.rev + 1 };
    // A page that fails removes none: a value IndexedDB cannot clone fails the write, where the Swift plants a trigger.
    const uncloneable: Item = { ...question, notified: (() => 1) as unknown as JsonValue };
    await expect(page([positron, uncloneable])).rejects.toMatchObject({ name: "DataCloneError" });
    handOver();
    expect([await waiting(), (await cache.item(chat.id))?.positron, w.flow.takeTextsBack(chat.id)]).toEqual([["m-1", "m-2", "m-3", "a-1"], false, []]);
    // The chat's first Positron snapshot: its two messages leave the outbox, and the other chat's message and the answer wait on.
    expect(await page([positron])).toBe(true);
    expect(await waiting()).toEqual(["m-2", "a-1"]);
    expect(await requested(w.db.transaction("outbox").objectStore("outbox").getAllKeys())).toEqual(["a-1", "m-2"]);
    // Their texts are the flow's from here, in memory alone, oldest first, and each is given once.
    handOver();
    expect(w.flow.takeTextsBack(chat.id)).toEqual([{ text: "Append speed most.", id: "m-1" }, { text: "Size least.", id: "m-3" }]);
    expect([w.flow.takeTextsBack(chat.id), w.flow.takeTextsBack(other.id)]).toEqual([[], []]);
    for (const name of STORES) expect(JSON.stringify(await requested(w.db.transaction(name).objectStore(name).getAll())), name).not.toContain("Append speed most.");
    // The outbox takes no message for a chat the store holds as Positron, even from a snapshot that has not heard
    // of the turn (FR7): the row is queued here for the other chat and made this chat's in the store itself.
    await queue("m-4", "And append speed.", other, 500);
    const refused: unknown = await queue("m-5", "Kept by a model that had not heard.", chat, 400).then(() => null, (error: unknown) => error);
    expect([refused instanceof OutboxRefused, refused instanceof OutboxRefused && refused.why]).toEqual([true, "positron"]);
    await queue("m-5", "Kept by a model that had not heard.", other, 400);
    const planted = w.db.transaction("outbox", "readwrite").objectStore("outbox");
    const row = await requested<Record<string, unknown>>(planted.get("m-5"));
    await requested(planted.put({ ...row, target: chat.id }, "m-5"));
    expect((await w.outbox.all()).at(-1)?.target).toBe(chat.id);
    // A later snapshot of either chat. A personal chat's removes nothing. The Positron chat's sweeps again here,
    // every write of a Positron snapshot sweeping, where the Swift's store sweeps at a chat's first one and at a
    // resync and leaves the planted row until then: the row goes now, and its text is the flow's as the others were.
    expect(await page([{ ...positron, rev: positron.rev + 1 }, { ...other, rev: other.rev + 1 }])).toBe(true);
    expect(await waiting()).toEqual(["m-2", "a-1", "m-4"]);
    handOver();
    expect([w.flow.takeTextsBack(chat.id), w.flow.takeTextsBack(chat.id)]).toEqual([[{ text: "Kept by a model that had not heard.", id: "m-5" }], []]);
    // A resync writes every item anew, a chat's Positron snapshot among them: what the Swift's store holds after its resync.
    expect(await cache.replaceAll([{ ...positron, rev: positron.rev + 1 }, { ...other, rev: other.rev + 1 }, question], 30, T0, await cache.stand())).not.toBeNull();
    expect(await waiting()).toEqual(["m-2", "a-1", "m-4"]);
    handOver();
    expect(w.flow.takeTextsBack(chat.id)).toEqual([]);
  });
});

describe("Reply, the held Chat and the other writes: this client's own", () => {
  // The history plan's Task 10 (S5.4, C3.3, C3.4): Mark unread and `D-n undo`
  // are held, undone and settled as the flow's other writes are. Each is
  // refused while hera cannot be reached and once the pairing has ended, with
  // nothing sent; neither marks an item `sending`, since the item stays where
  // it is until its hold is applied; before hera's 202 the strip names the
  // item, and after it what the 202 named, the chat of the steward's session
  // for an undo; an Undo cancels the hold; and the hold's end settles the
  // write, a Mark unread's by this device's hold of `unread` on its item, a
  // `D-n undo`'s by its own hold alone, whose target the device is not told
  // at the tap. A decision or a steward out of form is never sent.
  it("markUnreadAndTheDecisionsUndoAreHeldUndoneAndSettledAsTheOtherWritesAre", async () => {
    const read = item("history-read"), READ = readOf(read.id), UNREAD = "Marked unread \u00B7 director \u00B7 Undo";
    const UNDO = "/v1/decisions/nix-steward/D-3/undo", DECISION = "stq:nix-steward:nix-3", UNDONE = "D-3 undo \u00B7 nix-steward \u00B7 Undo";
    const unread: WriteOp = { type: "unread", item: read }, undo: WriteOp = { type: "undoDecision", itemId: DECISION, steward: "nix-steward", decision: "D-3" };
    for (const [op, target] of [[unread, read.id], [undo, DECISION]] as const) {
      const off = await world();
      off.knobs.offline = true;
      expect(await off.flow.write(op, null), op.type).toEqual(refusedWith(OFFLINE));
      expect([off.flow.strip.get(), off.f.requests], op.type).toEqual([outcome(off, OFFLINE, target), []]);
      const shut = await world();
      shut.flow.close();
      expect(await shut.flow.write(op, null), op.type).toEqual(refusedWith("This device was revoked."));
      expect([shut.flow.strip.get(), shut.f.requests], op.type).toEqual([null, []]);
    }
    const odd = await world();
    expect(await odd.flow.write({ ...undo, decision: "D-3/../.." }, null)).toEqual(refusedWith(PANE));
    expect(await odd.flow.write({ ...undo, steward: "../holds" }, null)).toEqual(refusedWith(PANE));
    expect(odd.f.requests).toEqual([]);

    // Mark unread: on its way, held, and undone.
    const w = await world();
    const posted = gate(w.f, "POST", READ, accepted(H, "unread", read.id));
    w.f.on("DELETE", holdOf(H), cancelled(H, "unread", read.id));
    const writing = w.flow.write(unread, null);
    await arrived(w.f, 1);
    expect(w.flow.strip.get()).toEqual({ text: UNREAD, undoable: true, tone: "neutral", target: read.id, untilMs: null, holdId: null });
    posted.open();
    expect(await writing).toEqual({ type: "held", holdId: H });
    expect(w.flow.strip.get()).toEqual({ text: UNREAD, undoable: true, tone: "neutral", target: read.id, untilMs: w.clock.now() + 3000, holdId: H });
    expect([sending(w), queued(w)]).toEqual([[], []]);
    expect(await w.flow.undo()).toEqual({ type: "undone" });
    expect([deletes(w.f), w.flow.strip.get()]).toEqual([[holdOf(H)], null]);

    // Its hold's end settles it: one still held and one of another device settle nothing, and the applied one takes the Undo with it.
    const s = await world();
    s.f.on("POST", READ, accepted(H, "unread", read.id));
    await s.flow.write(unread, null);
    s.flow.holdsChanged([hold(s, H, "unread", read.id, "held"), hold(s, H3, "unread", read.id, "applied", { device_id: "0a1b2c3d4e5f" })], null);
    expect(s.flow.strip.get()).toMatchObject({ text: UNREAD, undoable: true, holdId: H });
    s.flow.holdsChanged([hold(s, H, "unread", read.id, "applied")], null);
    expect([s.flow.strip.get(), await s.flow.undo()]).toEqual([null, { type: "nothing" }]);
    // hera drops it, and says why.
    const d = await world();
    d.f.on("POST", READ, accepted(H, "unread", read.id));
    await d.flow.write(unread, null);
    d.flow.holdsChanged([hold(d, H, "unread", read.id, "dropped", because(d, "Not sent: gateway restarted"))], null);
    expect(d.flow.strip.get()).toEqual(outcome(d, "Not sent: gateway restarted", read.id));

    // `D-n undo`: the strip names the item until the 202 names the chat of the steward's session.
    const u = await world();
    const asked = gate(u.f, "POST", UNDO, accepted(H2, "undo-decision", NIX_CHAT));
    u.f.on("DELETE", holdOf(H2), cancelled(H2, "undo-decision", NIX_CHAT));
    const undoing = u.flow.write(undo, null);
    await arrived(u.f, 1);
    expect(u.flow.strip.get()).toEqual({ text: UNDONE, undoable: true, tone: "neutral", target: DECISION, untilMs: null, holdId: null });
    asked.open();
    expect(await undoing).toEqual({ type: "held", holdId: H2 });
    expect(u.flow.strip.get()).toEqual({ text: UNDONE, undoable: true, tone: "neutral", target: NIX_CHAT, untilMs: u.clock.now() + 3000, holdId: H2 });
    expect([sending(u), queued(u), [...u.flow.digests.get()]]).toEqual([[], [], []]);
    expect(await u.flow.undo()).toEqual({ type: "undone" });
    expect([deletes(u.f), u.flow.strip.get()]).toEqual([[holdOf(H2)], null]);
    // Its hold applies: the strip's Undo goes with it.
    const a = await world();
    a.f.on("POST", UNDO, accepted(H2, "undo-decision", NIX_CHAT));
    await a.flow.write(undo, null);
    a.flow.holdsChanged([hold(a, H2, "undo-decision", NIX_CHAT, "applied")], null);
    expect([a.flow.strip.get(), await a.flow.undo()]).toEqual([null, { type: "nothing" }]);
    // A 202 that cannot be read: uncertain, for 2 s, with no Undo.
    const g = await world();
    g.f.on("POST", UNDO, { status: 202, text: "" });
    expect(await g.flow.write(undo, null)).toEqual({ type: "uncertain", line: UNCERTAIN });
    expect([g.flow.strip.get(), await g.flow.undo()]).toEqual([outcome(g, UNCERTAIN, DECISION, "warning"), { type: "nothing" }]);
    for (const one of [odd, w, s, d, u, a, g])
      for (const name of STORES) expect(await requested(one.db.transaction(name).objectStore(name).getAll()), name).toEqual([]);
  });

  // C1.6: Mark unread of a Positron item whose text the device holds names
  // its title as a Reply's line does, and reads without it once the text is
  // purged; of an item withheld already the line names none from the first.
  it("anUnreadsLineLosesAPositronTitleAtThePurge", async () => {
    const w = await world(), fetched = fetchedPositron();
    w.f.on("POST", readOf(POSITRON), { hang: true });
    void w.flow.write({ type: "unread", item: fetched }, null);
    await arrived(w.f, 1);
    expect(w.flow.strip.get()?.text).toBe("Marked unread \u00B7 pos-train \u00B7 Undo");
    w.flow.withholdPositronTitles();
    expect(w.flow.strip.get()?.text).toBe("Marked unread \u00B7 Undo");
    const g = await world();
    g.f.on("POST", readOf(POSITRON), { hang: true });
    void g.flow.write({ type: "unread", item: sample(POSITRON) }, null);
    await arrived(g.f, 1);
    expect(g.flow.strip.get()?.text).toBe("Marked unread \u00B7 Undo");
  });

  // The dashboard plan's pre-flight (E16): a Digest is refused while hera
  // cannot be reached and once the pairing has ended, each with its line and
  // nothing sent; before hera's 202 its strip names the steward, and after it
  // what the 202 named; a 202 the device cannot read settles it uncertain,
  // with no Undo; its hold's end settles it by the hold's id; and a name
  // that is no steward's by its form is never sent.
  it("aDigestIsRefusedOfflineAndClosedAndSettlesByItsOwnHold", async () => {
    const DIGEST = "/v1/stewards/nix-steward/digest", op: WriteOp = NIX_DIGEST;
    const off = await world();
    off.knobs.offline = true;
    expect(await off.flow.write(op, null)).toEqual(refusedWith(OFFLINE));
    expect([off.flow.strip.get(), off.f.requests]).toEqual([outcome(off, OFFLINE, "nix-steward"), []]);
    const shut = await world();
    shut.flow.close();
    expect(await shut.flow.write(op, null)).toEqual(refusedWith("This device was revoked."));
    expect([shut.flow.strip.get(), shut.f.requests]).toEqual([null, []]);
    // A name out of a steward's form reaches no path: nothing is sent.
    const odd = await world();
    expect(await odd.flow.write({ type: "digest", steward: "../holds", sessionId: null }, null)).toEqual(refusedWith(PANE));
    expect(odd.f.requests).toEqual([]);

    // Before the 202 the strip names the steward; after it, the chat the 202 named.
    const w = await world();
    const posted = gate(w.f, "POST", DIGEST, accepted(H, "digest", NIX_CHAT));
    const writing = w.flow.write(op, null);
    await arrived(w.f, 1);
    expect(w.flow.strip.get()).toEqual({ text: "Digest \u00B7 nix-steward \u00B7 Undo", undoable: true, tone: "neutral", target: "nix-steward", untilMs: null, holdId: null });
    posted.open();
    expect(await writing).toEqual({ type: "held", holdId: H });
    expect(w.flow.strip.get()).toEqual({ text: "Digest \u00B7 nix-steward \u00B7 Undo", undoable: true, tone: "neutral", target: NIX_CHAT, untilMs: w.clock.now() + 3000, holdId: H });
    expect([sending(w), queued(w)]).toEqual([[], []]);
    // The hold applies: the strip's Undo goes with it, and nothing is left to undo.
    w.flow.holdsChanged([hold(w, H, "digest", NIX_CHAT, "applied")], null);
    expect([w.flow.strip.get(), await w.flow.undo()]).toEqual([null, { type: "nothing" }]);

    // A 202 that cannot be read: uncertain, for 2 s, with no Undo.
    const g = await world();
    g.f.on("POST", DIGEST, { status: 202, text: "" });
    expect(await g.flow.write(op, null)).toEqual({ type: "uncertain", line: UNCERTAIN });
    expect([g.flow.strip.get(), await g.flow.undo()]).toEqual([outcome(g, UNCERTAIN, "nix-steward", "warning"), { type: "nothing" }]);
    for (const one of [off, shut, w, g])
      for (const name of STORES) expect(await requested(one.db.transaction(name).objectStore(name).getAll()), name).toEqual([]);
  });

  // The fix wave of W4 (X1): a steward's Digest is sent once. hera places a
  // hold at every POST and types `digest` for each, and a Digest marks no
  // item, so the flow itself refuses a second Digest for a steward while one
  // of its own is on its way or in its hold: with the first one's line, as a
  // second answer to an item on its way is refused, with nothing begun,
  // nothing shown anew and nothing sent. `digests` names the stewards so
  // held, for the screen that draws their button waiting. The hold's end
  // frees the steward: here its Undo, and its `due_at` passed with no frame
  // from the stream, at the next tick.
  it("aSecondDigestForAStewardWhileOneIsOutIsRefusedWithItsLine", async () => {
    const DIGEST = "/v1/stewards/nix-steward/digest", MAIL = "/v1/stewards/mail-steward/digest";
    const op: WriteOp = NIX_DIGEST, LINE = "Digest \u00B7 nix-steward \u00B7 Undo";
    const out = (w: World): string[] => [...w.flow.digests.get()];
    const digestPosts = (w: World): number => sentTo(w.f, DIGEST).length;
    const w = await world();
    expect(out(w)).toEqual([]);
    const posted = gate(w.f, "POST", DIGEST, accepted(H, "digest", NIX_CHAT));
    w.f.on("DELETE", holdOf(H), cancelled(H, "digest", NIX_CHAT));
    const first = w.flow.write(op, null);
    await arrived(w.f, 1);
    // On its way, with no 202 yet.
    const onItsWay = w.flow.strip.get();
    expect([out(w), onItsWay?.undoable, onItsWay?.holdId]).toEqual([["nix-steward"], true, null]);
    expect(await w.flow.write(op, null)).toEqual(refusedWith(LINE));
    expect([w.flow.strip.get(), digestPosts(w)]).toEqual([onItsWay, 1]);
    posted.open();
    expect(await first).toEqual({ type: "held", holdId: H });
    // In its hold, to its last millisecond: the strip is the first one's Undo still.
    const held = w.flow.strip.get();
    expect(held).toEqual({ text: LINE, undoable: true, tone: "neutral", target: NIX_CHAT, untilMs: w.clock.now() + 3000, holdId: H });
    await w.clock.advance(2999);
    expect(await w.flow.write(op, null)).toEqual(refusedWith(LINE));
    // While hera cannot be heard the repeat is refused the same way, and the Offline line does not take the Undo's place.
    w.knobs.offline = true;
    expect(await w.flow.write(op, null)).toEqual(refusedWith(LINE));
    w.knobs.offline = false;
    expect([w.flow.strip.get(), digestPosts(w), out(w)]).toEqual([held, 1, ["nix-steward"]]);
    // Another steward's Digest is its own, and is held beside it.
    w.f.on("POST", MAIL, accepted(H2, "digest", MAIL_CHAT, { due_at: formatWireTime(w.clock.now() + 3000) }));
    w.f.on("DELETE", holdOf(H2), cancelled(H2, "digest", MAIL_CHAT));
    expect(await w.flow.write(MAIL_DIGEST, null)).toEqual({ type: "held", holdId: H2 });
    expect(out(w).sort()).toEqual(["mail-steward", "nix-steward"]);
    expect(await w.flow.undo()).toEqual({ type: "undone" });
    expect([deletes(w.f), out(w)]).toEqual([[holdOf(H2)], ["nix-steward"]]);
    // The first one's Undo is the whole of it: its hold is cancelled, and the steward takes a Digest again.
    expect(await w.flow.undo()).toEqual({ type: "undone" });
    expect([deletes(w.f), w.flow.strip.get(), out(w), await w.flow.undo()]).toEqual([[holdOf(H2), holdOf(H)], null, [], { type: "nothing" }]);
    w.f.on("POST", DIGEST, accepted(H3, "digest", NIX_CHAT, { due_at: formatWireTime(w.clock.now() + 3000) }));
    expect(await w.flow.write(op, null)).toEqual({ type: "held", holdId: H3 });
    expect([digestPosts(w), out(w)]).toEqual([2, ["nix-steward"]]);
    // Its `due_at` passes and the stream tells nothing of the hold's end: the steward is free at the first tick at or after it.
    await w.clock.advance(2999);
    w.flow.tick(w.clock.now());
    expect(out(w)).toEqual(["nix-steward"]);
    await w.clock.advance(1);
    w.flow.tick(w.clock.now());
    expect(out(w)).toEqual([]);
    const H4 = "5d3e0b2f-9c4e-4a7b-8d2f-3e4a5b6c7d8e";
    w.f.on("POST", DIGEST, accepted(H4, "digest", NIX_CHAT, { due_at: formatWireTime(w.clock.now() + 3000) }));
    expect(await w.flow.write(op, null)).toEqual({ type: "held", holdId: H4 });
    expect(digestPosts(w)).toBe(3);
    // The pairing ended: nothing is out.
    w.flow.close();
    expect(out(w)).toEqual([]);
  });

  // The fix wave's X11 (m47), as the Digest's rule above and beside it. A
  // History row's wait ends at hera's 202, and the row then stays with a
  // live Mark unread until the hold falls due: hera places a hold at every
  // POST, so two taps gave two holds, and one Undo took back only the
  // second. A second Mark unread of one item while this flow's first is on
  // its way or in its hold is refused with the first one's line.
  it("aSecondMarkUnreadOfAnItemWhileOneIsOutIsRefusedWithItsLine", async () => {
    const op: WriteOp = { type: "unread", item: sample(POLL) }, LINE = "Marked unread \u00B7 ares-pipeline \u00B7 Undo";
    const unreadPosts = (w: World): number => sentTo(w.f, readOf(POLL)).length;
    const w = await world();
    const posted = gate(w.f, "POST", readOf(POLL), accepted(H, "unread", POLL));
    w.f.on("DELETE", holdOf(H), cancelled(H, "unread", POLL));
    const first = w.flow.write(op, null);
    await arrived(w.f, 1);
    // On its way, with no 202 yet.
    const onItsWay = w.flow.strip.get();
    expect([onItsWay?.text, onItsWay?.undoable, onItsWay?.holdId]).toEqual([LINE, true, null]);
    expect(await w.flow.write(op, null)).toEqual(refusedWith(LINE));
    expect([w.flow.strip.get(), unreadPosts(w)]).toEqual([onItsWay, 1]);
    posted.open();
    expect(await first).toEqual({ type: "held", holdId: H });
    // In its hold, to its last millisecond: the strip is the first one's Undo still.
    const held = w.flow.strip.get();
    expect(held).toEqual({ text: LINE, undoable: true, tone: "neutral", target: POLL, untilMs: w.clock.now() + 3000, holdId: H });
    await w.clock.advance(2999);
    expect(await w.flow.write(op, null)).toEqual(refusedWith(LINE));
    // The same item as another snapshot of it is the same item.
    expect(await w.flow.write({ type: "unread", item: { ...sample(POLL), rev: 9 } }, null)).toEqual(refusedWith(LINE));
    // While hera cannot be heard the repeat is refused the same way, and leaves the strip as it is.
    w.knobs.offline = true;
    expect(await w.flow.write(op, null)).toEqual(refusedWith(LINE));
    w.knobs.offline = false;
    expect([w.flow.strip.get(), unreadPosts(w), sending(w)]).toEqual([held, 1, []]);
    // Another item's Mark unread is its own, and is held beside it.
    w.f.on("POST", readOf(NOTICE), accepted(H2, "unread", NOTICE, { due_at: formatWireTime(w.clock.now() + 3000) }));
    w.f.on("DELETE", holdOf(H2), cancelled(H2, "unread", NOTICE));
    expect(await w.flow.write({ type: "unread", item: sample(NOTICE) }, null)).toEqual({ type: "held", holdId: H2 });
    expect(await w.flow.undo()).toEqual({ type: "undone" });
    expect(deletes(w.f)).toEqual([holdOf(H2)]);
    // ONE Undo is the whole of the first: its one hold is cancelled, the strip is empty, and there is nothing more to undo.
    expect(await w.flow.undo()).toEqual({ type: "undone" });
    expect([deletes(w.f), w.flow.strip.get(), await w.flow.undo()]).toEqual([[holdOf(H2), holdOf(H)], null, { type: "nothing" }]);
    // After each end of the hold a Mark unread posts again. Undone:
    w.f.on("POST", readOf(POLL), accepted(H3, "unread", POLL, { due_at: formatWireTime(w.clock.now() + 3000) }));
    expect(await w.flow.write(op, null)).toEqual({ type: "held", holdId: H3 });
    expect(unreadPosts(w)).toBe(2);
    expect(await w.flow.write(op, null)).toEqual(refusedWith(LINE));
    // Applied, as the stream's frame says before its `due_at`:
    w.flow.holdsChanged([hold(w, H3, "unread", POLL, "applied")], null);
    const H4 = "5d3e0b2f-9c4e-4a7b-8d2f-3e4a5b6c7d8e", H5 = "7e4f1c3a-0d5f-4b8c-9e3a-4f5b6c7d8e9f";
    w.f.on("POST", readOf(POLL), accepted(H4, "unread", POLL, { due_at: formatWireTime(w.clock.now() + 3000) }));
    expect(await w.flow.write(op, null)).toEqual({ type: "held", holdId: H4 });
    expect(unreadPosts(w)).toBe(3);
    // Its `due_at` passed, with one tick and no frame from the stream:
    await w.clock.advance(2999);
    w.flow.tick(w.clock.now());
    expect(await w.flow.write(op, null)).toEqual(refusedWith(LINE));
    await w.clock.advance(1);
    w.flow.tick(w.clock.now());
    w.f.on("POST", readOf(POLL), accepted(H5, "unread", POLL, { due_at: formatWireTime(w.clock.now() + 3000) }));
    expect(await w.flow.write(op, null)).toEqual({ type: "held", holdId: H5 });
    expect(unreadPosts(w)).toBe(4);
  });

  // The same for a decision's undo (the security seat's line): a second
  // `D-n undo` of one steward's one decision while the first is out would
  // have hera type `> D-n undo` twice, with one Undo for the two.
  it("aSecondUndoOfOneDecisionWhileOneIsOutIsRefused", async () => {
    const UNDO = "/v1/decisions/nix-steward/D-3/undo", OTHER = "/v1/decisions/nix-steward/D-4/undo", MAILS = "/v1/decisions/mail-steward/D-3/undo";
    const op: WriteOp = { type: "undoDecision", itemId: "stq:nix-steward:nix-3", steward: "nix-steward", decision: "D-3" };
    const LINE = "D-3 undo \u00B7 nix-steward \u00B7 Undo";
    const undoPosts = (w: World): number => sentTo(w.f, UNDO).length;
    const w = await world();
    const posted = gate(w.f, "POST", UNDO, accepted(H, "undo-decision", NIX_CHAT));
    w.f.on("DELETE", holdOf(H), cancelled(H, "undo-decision", NIX_CHAT));
    const first = w.flow.write(op, null);
    await arrived(w.f, 1);
    const onItsWay = w.flow.strip.get();
    expect(await w.flow.write(op, null)).toEqual(refusedWith(LINE));
    expect([w.flow.strip.get(), undoPosts(w)]).toEqual([onItsWay, 1]);
    posted.open();
    expect(await first).toEqual({ type: "held", holdId: H });
    const held = w.flow.strip.get();
    expect(held).toEqual({ text: LINE, undoable: true, tone: "neutral", target: NIX_CHAT, untilMs: w.clock.now() + 3000, holdId: H });
    await w.clock.advance(2999);
    // The decision is the steward's and its number, whichever item's answer led to it.
    expect(await w.flow.write({ ...op, itemId: "stq:nix-steward:nix-9" }, null)).toEqual(refusedWith(LINE));
    w.knobs.offline = true;
    expect(await w.flow.write(op, null)).toEqual(refusedWith(LINE));
    w.knobs.offline = false;
    expect([w.flow.strip.get(), undoPosts(w)]).toEqual([held, 1]);
    // Another decision of that steward, and another steward's decision of that number, are each their own.
    w.f.on("POST", OTHER, accepted(H2, "undo-decision", NIX_CHAT, { due_at: formatWireTime(w.clock.now() + 3000) }));
    w.f.on("POST", MAILS, accepted(H3, "undo-decision", MAIL_CHAT, { due_at: formatWireTime(w.clock.now() + 3000) }));
    for (const id of [H2, H3]) w.f.on("DELETE", holdOf(id), cancelled(id, "undo-decision", id === H2 ? NIX_CHAT : MAIL_CHAT));
    expect(await w.flow.write({ ...op, decision: "D-4" }, null)).toEqual({ type: "held", holdId: H2 });
    expect(await w.flow.write({ ...op, steward: "mail-steward" }, null)).toEqual({ type: "held", holdId: H3 });
    expect([await w.flow.undo(), await w.flow.undo()]).toEqual([{ type: "undone" }, { type: "undone" }]);
    // One Undo is the whole of the first, and the decision takes an undo again.
    expect(await w.flow.undo()).toEqual({ type: "undone" });
    expect([deletes(w.f), w.flow.strip.get(), await w.flow.undo()]).toEqual([[holdOf(H3), holdOf(H2), holdOf(H)], null, { type: "nothing" }]);
    const H4 = "5d3e0b2f-9c4e-4a7b-8d2f-3e4a5b6c7d8e";
    w.f.on("POST", UNDO, accepted(H4, "undo-decision", NIX_CHAT, { due_at: formatWireTime(w.clock.now() + 3000) }));
    expect(await w.flow.write(op, null)).toEqual({ type: "held", holdId: H4 });
    expect(undoPosts(w)).toBe(2);
    // A Digest for the same steward is another write, and is not held back by the undo that is out.
    w.f.on("POST", "/v1/stewards/nix-steward/digest", accepted(H2, "digest", NIX_CHAT, { due_at: formatWireTime(w.clock.now() + 3000) }));
    expect(await w.flow.write(NIX_DIGEST, null)).toEqual({ type: "held", holdId: H2 });
  });

  // W7's Task 13 (the parity plan's Review Focus 1; W4's parked name `the
  // item's own More and Drop take a second press once the first's 202
  // lands`). hera places a hold at every POST and types `<q-id> more` or
  // `<q-id> drop` for each, neither marks its item, and the item stays on
  // screen with its control live. So a second More, or a second Drop, of an
  // item while this flow's first is on its way or in its hold is refused
  // with the first one's line, as a second Mark unread is: one POST, the
  // strip left as it is, and one Undo the whole of it. `type` is the one
  // pressed twice, whose line is `LINE`.
  async function sentOnceWhileOneIsOut(type: "more" | "drop", LINE: string): Promise<void> {
    const op: WriteOp = { type }, PATH = "/v1/items/" + STQ + "/" + type, shown = (): Shown<Item> => show(sample(STQ));
    const sent = (w: World): number => sentTo(w.f, PATH).length;
    const w = await world();
    const posted = gate(w.f, "POST", PATH, accepted(H, type, STQ));
    w.f.on("DELETE", holdOf(H), cancelled(H, type, STQ));
    const first = w.flow.write(op, shown());
    await arrived(w.f, 1);
    // On its way, with no 202 yet.
    const onItsWay = w.flow.strip.get();
    expect([onItsWay?.text, onItsWay?.undoable, onItsWay?.holdId]).toEqual([LINE, true, null]);
    expect(await w.flow.write(op, shown())).toEqual(refusedWith(LINE));
    expect([w.flow.strip.get(), sent(w)]).toEqual([onItsWay, 1]);
    posted.open();
    expect(await first).toEqual({ type: "held", holdId: H });
    // In its hold, to its last millisecond: the strip is the first one's Undo still.
    const held = w.flow.strip.get();
    expect(held).toEqual({ text: LINE, undoable: true, tone: "neutral", target: STQ, untilMs: w.clock.now() + 3000, holdId: H });
    await w.clock.advance(2999);
    expect(await w.flow.write(op, shown())).toEqual(refusedWith(LINE));
    // The same item as another snapshot of it is the same item.
    expect(await w.flow.write(op, show({ ...sample(STQ), rev: 9 }))).toEqual(refusedWith(LINE));
    // While hera cannot be heard the repeat is refused the same way, and leaves the strip as it is.
    w.knobs.offline = true;
    expect(await w.flow.write(op, shown())).toEqual(refusedWith(LINE));
    w.knobs.offline = false;
    // A Drop marks its question, whose row leaves the list at the press (J100); a More marks none.
    expect([w.flow.strip.get(), sent(w), sending(w)]).toEqual([held, 1, type === "drop" ? [STQ] : []]);
    // The other of the two on that item is another write, and is held beside it.
    const other = type === "more" ? "drop" : "more", OTHER = "/v1/items/" + STQ + "/" + other;
    w.f.on("POST", OTHER, accepted(H2, other, STQ, { due_at: formatWireTime(w.clock.now() + 3000) }));
    w.f.on("DELETE", holdOf(H2), cancelled(H2, other, STQ));
    expect(await w.flow.write({ type: other }, shown())).toEqual({ type: "held", holdId: H2 });
    expect(await w.flow.undo()).toEqual({ type: "undone" });
    expect(deletes(w.f)).toEqual([holdOf(H2)]);
    // ONE Undo is the whole of the first: its one hold is cancelled, the strip is empty, and there is nothing more to undo.
    expect(await w.flow.undo()).toEqual({ type: "undone" });
    expect([deletes(w.f), w.flow.strip.get(), await w.flow.undo()]).toEqual([[holdOf(H2), holdOf(H)], null, { type: "nothing" }]);
    // After each end of the hold a press sends again. Undone:
    w.f.on("POST", PATH, accepted(H3, type, STQ, { due_at: formatWireTime(w.clock.now() + 3000) }));
    expect(await w.flow.write(op, shown())).toEqual({ type: "held", holdId: H3 });
    expect(sent(w)).toBe(2);
    // Its `due_at` passed, with no frame from the stream: refused to the hold's last millisecond, and sent again once it has fallen due.
    await w.clock.advance(2999);
    expect([await w.flow.write(op, shown()), sent(w)]).toEqual([refusedWith(LINE), 2]);
    await w.clock.advance(1);
    const H4 = "5d3e0b2f-9c4e-4a7b-8d2f-3e4a5b6c7d8e", H5 = "7e4f1c3a-0d5f-4b8c-9e3a-4f5b6c7d8e9f";
    w.f.on("POST", PATH, accepted(H4, type, STQ, { due_at: formatWireTime(w.clock.now() + 3000) }));
    expect(await w.flow.write(op, shown())).toEqual({ type: "held", holdId: H4 });
    expect(sent(w)).toBe(3);
    // Applied, as the stream's frame says before its `due_at`:
    w.flow.holdsChanged([hold(w, H4, type, STQ, "applied")], null);
    w.f.on("POST", PATH, accepted(H5, type, STQ, { due_at: formatWireTime(w.clock.now() + 3000) }));
    expect(await w.flow.write(op, shown())).toEqual({ type: "held", holdId: H5 });
    expect(sent(w)).toBe(4);
    for (const name of STORES) expect(await requested(w.db.transaction(name).objectStore(name).getAll()), name).toEqual([]);
  }

  it("aSecondMoreInsideTheFirstsHoldSendsNothing", async () => {
    await sentOnceWhileOneIsOut("more", "More \u00B7 ingest-2 \u00B7 Undo");
  });

  it("aSecondDropInsideTheFirstsHoldSendsNothing", async () => {
    await sentOnceWhileOneIsOut("drop", "Drop \u00B7 ingest-2 \u00B7 Undo");
  });

  // W7's Task 53 (the ruling of 2026-11-24 17:54 on Task 13's residue). A
  // write that is no answer, undone before a 202 that never came, waited for
  // the sync page served a minute after its request to let go of it
  // (`dropUnheld`), and a live stream may bring no sync page: its item then
  // stayed `sending`, out of the list, for as long as the stream lived. Its
  // call has ended and nothing cleared its mark, so the tick ends it by the
  // same minute on the device's clock: hera's longest hold is 10 s and a
  // call gives up after 15 s, so 60 s after its request hera holds nothing
  // of it any more. The item is `sending` through the last millisecond of
  // the minute and not at 60 s, with no sync page between, no DELETE and
  // nothing new on the strip; an Undo then finds nothing, and a hold a frame
  // names after it is no hold of it.
  it("aLostWritesSendingMarkIsEndedAtTheTickAMinuteAfterItsRequest", async () => {
    const [w, result] = await lostWriteAfterUndo({ type: "read" }, sample(NOTICE), readOf(NOTICE));
    expect([result, sending(w), deletes(w.f)]).toEqual([{ type: "uncertain", line: OFFLINE }, [NOTICE], []]);
    // A tick a second, and no sync page: `sending` through the fifty-ninth second.
    for (let second = 1; second <= 59; second += 1) {
      await w.clock.advance(1000);
      w.flow.tick(w.clock.now());
      expect(sending(w), String(second) + " s").toEqual([NOTICE]);
    }
    await w.clock.advance(999);
    w.flow.tick(w.clock.now());
    expect(sending(w), "59.999 s").toEqual([NOTICE]);
    // Let go at 60 s.
    await w.clock.advance(1);
    w.flow.tick(w.clock.now());
    expect([sending(w), w.flow.strip.get(), deletes(w.f)]).toEqual([[], null, []]);
    expect(await w.flow.undo()).toEqual({ type: "nothing" });
    w.flow.holdsChanged([hold(w, H, "read", NOTICE, "held")], null);
    await settle();
    expect([sending(w), deletes(w.f)]).toEqual([[], []]);
  });

  // W7's Task 13 (W4's residue: a Digest undone while its POST was out and
  // whose reply was lost). Such a Digest is kept with its hold unknown, and
  // only a sync page served a minute after its request let go of it; a live
  // stream may bring none, and the steward's Digest then stayed drawn busy,
  // a press doing nothing. A write with no `due_at` is in its window for
  // 60 s from its request by the device's clock and no longer: hera's
  // longest hold is 10 s, and a call gives up after 15 s. So the steward is
  // held at 59 s of ticks and free at 60 s, with no sync page between, and a
  // press then sends again.
  //
  // The undone one, a minute old, is let go at that tick (W7's Task 53), and
  // takes no hold any more: the frame of the second Digest's hold, which
  // may come before its 202, is the second's, and the first's waiting Undo
  // sends no DELETE for it.
  it("anUndoneDigestWhoseReplyWasLostFreesItsStewardAfterSixtySeconds", async () => {
    const DIGEST = "/v1/stewards/nix-steward/digest", LINE = "Digest \u00B7 nix-steward \u00B7 Undo";
    const out = (w: World): string[] => [...w.flow.digests.get()];
    const w = await world();
    const posted = gate(w.f, "POST", DIGEST, { fail: true });
    const writing = w.flow.write(NIX_DIGEST, null);
    await arrived(w.f, 1);
    expect(await w.flow.undo()).toEqual({ type: "waiting" });
    posted.open();
    expect(await writing).toEqual({ type: "uncertain", line: OFFLINE });
    expect(out(w)).toEqual(["nix-steward"]);
    // A tick a second, and no sync page: held through the fifty-ninth second.
    for (let second = 1; second <= 59; second += 1) {
      await w.clock.advance(1000);
      w.flow.tick(w.clock.now());
      expect(out(w), String(second) + " s").toEqual(["nix-steward"]);
    }
    await w.clock.advance(999);
    w.flow.tick(w.clock.now());
    expect([out(w), await w.flow.write(NIX_DIGEST, null), sentTo(w.f, DIGEST).length]).toEqual([["nix-steward"], refusedWith(LINE), 1]);
    // Free at 60 s.
    await w.clock.advance(1);
    w.flow.tick(w.clock.now());
    expect(out(w)).toEqual([]);
    // A press sends again; its hold's frame comes before its 202, and is its own.
    const again = gate(w.f, "POST", DIGEST, accepted(H2, "digest", NIX_CHAT, { due_at: formatWireTime(w.clock.now() + 3000) }));
    w.f.on("DELETE", holdOf(H2), cancelled(H2, "digest", NIX_CHAT));
    const second = w.flow.write(NIX_DIGEST, null);
    await arrived(w.f, 2);
    w.flow.holdsChanged([hold(w, H2, "digest", NIX_CHAT, "held")], null);
    await settle();
    expect(deletes(w.f), "the first one's waiting Undo is not the second's").toEqual([]);
    again.open();
    expect(await second).toEqual({ type: "held", holdId: H2 });
    expect(w.flow.strip.get()).toEqual({ text: LINE, undoable: true, tone: "neutral", target: NIX_CHAT, untilMs: w.clock.now() + 3000, holdId: H2 });
    expect([out(w), sentTo(w.f, DIGEST).length, deletes(w.f)]).toEqual([["nix-steward"], 2, []]);
    // The second's Undo is the second's.
    expect(await w.flow.undo()).toEqual({ type: "undone" });
    expect([deletes(w.f), out(w)]).toEqual([[holdOf(H2)], []]);
  });

  // The same bound, for the two other writes that mark no item and are sent
  // once while one is out (`again`): a Mark unread and a decision's undo,
  // each undone while its POST was out and its reply then lost, refuse a
  // second to the last millisecond of the minute and take one at 60 s, with
  // no sync page between.
  it("theSameBoundFreesMarkUnreadAndADecisionsUndo", async () => {
    const cases: [WriteOp, string, string, string, string][] = [
      [{ type: "unread", item: sample(POLL) }, readOf(POLL), "unread", POLL, "Marked unread \u00B7 ares-pipeline \u00B7 Undo"],
      [{ type: "undoDecision", itemId: "stq:nix-steward:nix-3", steward: "nix-steward", decision: "D-3" }, "/v1/decisions/nix-steward/D-3/undo", "undo-decision",
        NIX_CHAT, "D-3 undo \u00B7 nix-steward \u00B7 Undo"],
    ];
    for (const [op, path, holdOp, target, LINE] of cases) {
      const w = await world();
      const posted = gate(w.f, "POST", path, { fail: true });
      const writing = w.flow.write(op, null);
      await arrived(w.f, 1);
      expect(await w.flow.undo(), op.type).toEqual({ type: "waiting" });
      posted.open();
      expect(await writing, op.type).toEqual({ type: "uncertain", line: OFFLINE });
      await w.clock.advance(59_999);
      w.flow.tick(w.clock.now());
      expect([await w.flow.write(op, null), sentTo(w.f, path).length], op.type).toEqual([refusedWith(LINE), 1]);
      await w.clock.advance(1);
      w.flow.tick(w.clock.now());
      w.f.on("POST", path, accepted(H, holdOp, target, { due_at: formatWireTime(w.clock.now() + 3000) }));
      w.f.on("DELETE", holdOf(H), cancelled(H, holdOp, target));
      expect([await w.flow.write(op, null), sentTo(w.f, path).length], op.type).toEqual([{ type: "held", holdId: H }, 2]);
      // The new one's Undo is its own, whatever the first, a minute old, still waits for.
      expect([await w.flow.undo(), deletes(w.f)], op.type).toEqual([{ type: "undone" }, [holdOf(H)]]);
    }
  });

  // W7's Task 13 (W4's residue: a hold's frame adopting a Digest whose 202
  // was lost). hera's hold of a Digest names the chat of the steward's
  // session, and hera keeps one held Digest for a steward (C3.4; the parity
  // plan's Task 7). So a Digest whose op names that session is known by its
  // chat: when its call got no answer it stays tracked, its hold unknown,
  // and a held hold of the op `digest`, placed by this device, on
  // `chat:<session id>` that a frame reports is its own, with the strip
  // offering its Undo until the hold is due. Before that frame nothing says
  // that hera holds it: the strip reads `Offline` for 2 s, and the steward
  // takes no second Digest meanwhile, for a minute at most.
  it("aDigestWhose202WasLostIsAdoptedFromItsHoldsFrame", async () => {
    const DIGEST = "/v1/stewards/nix-steward/digest", LINE = "Digest \u00B7 nix-steward \u00B7 Undo", ANOTHER = "0a1b2c3d4e5f";
    const out = (w: World): string[] => [...w.flow.digests.get()];
    const w = await world();
    w.f.on("POST", DIGEST, { fail: true });
    w.f.on("DELETE", holdOf(H), cancelled(H, "digest", NIX_CHAT));
    expect(await w.flow.write(NIX_DIGEST, null)).toEqual({ type: "uncertain", line: OFFLINE });
    const offline = outcome(w, OFFLINE, "nix-steward");
    expect([w.flow.strip.get(), out(w), sending(w)]).toEqual([offline, ["nix-steward"], []]);
    expect([await w.flow.write(NIX_DIGEST, null), sentTo(w.f, DIGEST).length, w.flow.strip.get()]).toEqual([refusedWith(LINE), 1, offline]);
    // A hold of another op, on another steward's chat, or placed by another device is not its own.
    w.flow.holdsChanged([hold(w, H2, "undo-decision", NIX_CHAT, "held"), hold(w, H2, "digest", MAIL_CHAT, "held"),
      hold(w, H2, "digest", NIX_CHAT, "held", { device_id: ANOTHER })], null);
    expect([w.flow.strip.get(), deletes(w.f)]).toEqual([offline, []]);
    // This device's held Digest on the steward's chat is: the strip offers its Undo until the hold is due, and no DELETE goes unasked.
    await w.clock.advance(1000);
    w.flow.holdsChanged([hold(w, H, "digest", NIX_CHAT, "held", { due_at: formatWireTime(T0 + 3000) })], null);
    expect(w.flow.strip.get()).toEqual({ text: LINE, undoable: true, tone: "neutral", target: NIX_CHAT, untilMs: T0 + 3000, holdId: H });
    expect([out(w), deletes(w.f), sentTo(w.f, DIGEST).length]).toEqual([["nix-steward"], [], 1]);
    expect(await w.flow.undo()).toEqual({ type: "undone" });
    expect([deletes(w.f), w.flow.strip.get(), out(w), await w.flow.undo()]).toEqual([[holdOf(H)], null, [], { type: "nothing" }]);

    // The hold's end settles the write it was taken for, as it settles one known by its 202.
    const a = await world();
    a.f.on("POST", DIGEST, { fail: true });
    await a.flow.write(NIX_DIGEST, null);
    a.flow.holdsChanged([hold(a, H, "digest", NIX_CHAT, "held")], null);
    expect([a.flow.strip.get()?.undoable, a.flow.strip.get()?.holdId, out(a)]).toEqual([true, H, ["nix-steward"]]);
    a.flow.holdsChanged([hold(a, H, "digest", NIX_CHAT, "applied")], null);
    expect([a.flow.strip.get(), out(a), await a.flow.undo(), deletes(a.f)]).toEqual([null, [], { type: "nothing" }, []]);

    // Reported while the call was out: when the call then gets no answer, the Digest is held under that hold at once.
    const g = await world();
    const posted = gate(g.f, "POST", DIGEST, { fail: true });
    const writing = g.flow.write(NIX_DIGEST, null);
    await arrived(g.f, 1);
    g.flow.holdsChanged([hold(g, H, "digest", NIX_CHAT, "held")], null);
    posted.open();
    expect(await writing).toEqual({ type: "held", holdId: H });
    expect(g.flow.strip.get()).toEqual({ text: LINE, undoable: true, tone: "neutral", target: NIX_CHAT, untilMs: g.clock.now() + 3000, holdId: H });
    expect(deletes(g.f)).toEqual([]);

    // And where John asked to undo it while the call was out, the DELETE of that hold goes at once.
    const u = await world();
    const asked = gate(u.f, "POST", DIGEST, { fail: true });
    u.f.on("DELETE", holdOf(H), cancelled(H, "digest", NIX_CHAT));
    const undoing = u.flow.write(NIX_DIGEST, null);
    await arrived(u.f, 1);
    u.flow.holdsChanged([hold(u, H, "digest", NIX_CHAT, "held")], null);
    expect(await u.flow.undo()).toEqual({ type: "waiting" });
    asked.open();
    expect(await undoing).toEqual({ type: "uncertain", line: OFFLINE });
    await until(() => deletes(u.f).length === 1);
    await settle();
    expect([deletes(u.f), out(u), u.flow.strip.get()?.undoable]).toEqual([[holdOf(H)], [], false]);

    // No frame within the minute: the steward is free at 60 s, and a hold a frame names after that is no hold of it, since none lasts so long.
    const m = await world();
    m.f.on("POST", DIGEST, { fail: true });
    await m.flow.write(NIX_DIGEST, null);
    await m.clock.advance(59_999);
    m.flow.tick(m.clock.now());
    expect(out(m)).toEqual(["nix-steward"]);
    await m.clock.advance(1);
    m.flow.tick(m.clock.now());
    expect(out(m)).toEqual([]);
    m.flow.holdsChanged([hold(m, H, "digest", NIX_CHAT, "held")], null);
    expect([m.flow.strip.get(), out(m), await m.flow.undo()]).toEqual([null, [], { type: "nothing" }]);

    // A Digest whose op names no session is known by its 202 alone, as before: a lost one is over, and takes no hold.
    const n = await world();
    n.f.on("POST", DIGEST, { fail: true });
    expect(await n.flow.write({ type: "digest", steward: "nix-steward", sessionId: null }, null)).toEqual(refusedWith(OFFLINE));
    const refusal = outcome(n, OFFLINE, "nix-steward");
    n.flow.holdsChanged([hold(n, H, "digest", NIX_CHAT, "held")], null);
    expect([n.flow.strip.get(), out(n), await n.flow.undo()]).toEqual([refusal, [], { type: "nothing" }]);
    for (const one of [w, a, g, u, m, n])
      for (const name of STORES) expect(await requested(one.db.transaction(name).objectStore(name).getAll()), name).toEqual([]);
  });

  // W7's Task 13, its first review's I1. A call gives up after 15 s and the
  // default hold is 3 s: where the 202 alone is lost on a live stream, the
  // frame `held` of the Digest's hold and the frame of that hold's end both
  // come while the call is out. So a Digest whose call then gets no answer
  // takes the hold a frame reported with what is known of its end, as a 202
  // that came after the end would (`accept`), and offers an Undo only for a
  // hold that stands: the tap's strip, `Undo` with no end, never outlives
  // the call. `lose` ends the call with no answer and gives the tap's result.
  const DIGEST_PATH = "/v1/stewards/nix-steward/digest", DIGEST_LINE = "Digest \u00B7 nix-steward \u00B7 Undo";
  const digestsOut = (w: World): string[] => [...w.flow.digests.get()];
  async function aDigestOnItsWay(): Promise<{ w: World; lose: () => Promise<FlowResult> }> {
    const w = await world();
    const posted = gate(w.f, "POST", DIGEST_PATH, { fail: true });
    const writing = w.flow.write(NIX_DIGEST, null);
    await arrived(w.f, 1);
    return { w, lose: () => {
      posted.open();
      return writing;
    } };
  }
  // The tap's strip, which stands while the call is out: the 202 may yet come.
  const TAPPED: Strip = { text: DIGEST_LINE, undoable: true, tone: "neutral", target: "nix-steward", untilMs: null, holdId: null };

  // The hold took effect while the call was out: hera has typed the Digest.
  // The write is over as an applied hold's is: no Undo, no line, nothing
  // tracked, the steward free, and the result says nothing is held.
  it("aLostDigestWhoseReportedHoldAppliedMeanwhileIsOverAndOffersNoUndo", async () => {
    const { w, lose } = await aDigestOnItsWay();
    w.flow.holdsChanged([hold(w, H, "digest", NIX_CHAT, "held")], null);
    await w.clock.advance(3000);
    w.flow.holdsChanged([hold(w, H, "digest", NIX_CHAT, "applied", { due_at: formatWireTime(T0 + 3000) })], null);
    await w.clock.advance(9000);
    w.flow.tick(w.clock.now());
    expect([w.flow.strip.get(), digestsOut(w)]).toEqual([TAPPED, ["nix-steward"]]);
    expect(await lose()).toEqual({ type: "uncertain", line: OFFLINE });
    expect([w.flow.strip.get(), digestsOut(w), await w.flow.undo(), deletes(w.f)]).toEqual([null, [], { type: "nothing" }, []]);
    // Nothing of it comes back: not at a tick, not two minutes on, and not at a sync served past its minute.
    await w.clock.advance(120_000);
    w.flow.tick(w.clock.now());
    w.flow.holdsChanged([], syncedAfter(w, 200));
    expect([w.flow.strip.get(), digestsOut(w), await w.flow.undo(), deletes(w.f)]).toEqual([null, [], { type: "nothing" }, []]);
    // The steward takes a Digest again.
    w.f.on("POST", DIGEST_PATH, accepted(H2, "digest", NIX_CHAT, { due_at: formatWireTime(w.clock.now() + 3000) }));
    expect([await w.flow.write(NIX_DIGEST, null), sentTo(w.f, DIGEST_PATH).length]).toEqual([{ type: "held", holdId: H2 }, 2]);

    // A hold of 0 s: both frames at once, and the call lost at once.
    const z = await aDigestOnItsWay();
    const due = { due_at: formatWireTime(T0) };
    z.w.flow.holdsChanged([hold(z.w, H, "digest", NIX_CHAT, "held", due), hold(z.w, H, "digest", NIX_CHAT, "applied", due)], null);
    expect(await z.lose()).toEqual({ type: "uncertain", line: OFFLINE });
    expect([z.w.flow.strip.get(), digestsOut(z.w), await z.w.flow.undo(), deletes(z.w.f)]).toEqual([null, [], { type: "nothing" }, []]);

    // John asked to undo it while the call was out: the DELETE goes, as after a 202, and hera's line says it came too late.
    const u = await aDigestOnItsWay();
    u.w.f.on("DELETE", holdOf(H), refuses(409, "hold_applied", TOO_LATE));
    u.w.flow.holdsChanged([hold(u.w, H, "digest", NIX_CHAT, "held")], null);
    expect(await u.w.flow.undo()).toEqual({ type: "waiting" });
    await u.w.clock.advance(3000);
    u.w.flow.holdsChanged([hold(u.w, H, "digest", NIX_CHAT, "applied", { due_at: formatWireTime(T0 + 3000) })], null);
    expect(await u.lose()).toEqual({ type: "uncertain", line: OFFLINE });
    await until(() => deletes(u.w.f).length === 1);
    await settle();
    expect([deletes(u.w.f), u.w.flow.strip.get(), digestsOut(u.w), await u.w.flow.undo()])
      .toEqual([[holdOf(H)], outcome(u.w, TOO_LATE, NIX_CHAT), [], { type: "nothing" }]);
  });

  // hera dropped the hold while the call was out: nothing was typed. The
  // write is over as a dropped hold's is: hera's reason for 2 s where it
  // gave one, no Undo and no DELETE for a hold that is gone, the steward
  // free; and none where John had asked to undo it, which leaves nothing to
  // undo.
  it("aLostDigestWhoseReportedHoldWasDroppedMeanwhileSaysWhyAndSendsNoDelete", async () => {
    const WHY = "Not sent: gateway restarted";
    const { w, lose } = await aDigestOnItsWay();
    w.flow.holdsChanged([hold(w, H, "digest", NIX_CHAT, "held")], null);
    await w.clock.advance(1000);
    w.flow.holdsChanged([hold(w, H, "digest", NIX_CHAT, "dropped", { due_at: formatWireTime(T0 + 3000), ...because(w, WHY) })], null);
    expect([w.flow.strip.get(), digestsOut(w)]).toEqual([TAPPED, ["nix-steward"]]);
    expect(await lose()).toEqual({ type: "uncertain", line: OFFLINE });
    expect([w.flow.strip.get(), digestsOut(w), await w.flow.undo(), deletes(w.f)]).toEqual([outcome(w, WHY, NIX_CHAT), [], { type: "nothing" }, []]);
    await w.clock.advance(2000);
    w.flow.tick(w.clock.now());
    expect(w.flow.strip.get()).toBeNull();
    w.f.on("POST", DIGEST_PATH, accepted(H2, "digest", NIX_CHAT, { due_at: formatWireTime(w.clock.now() + 3000) }));
    expect([await w.flow.write(NIX_DIGEST, null), sentTo(w.f, DIGEST_PATH).length]).toEqual([{ type: "held", holdId: H2 }, 2]);

    // Dropped with no reason given: the strip is empty.
    const n = await aDigestOnItsWay();
    n.w.flow.holdsChanged([hold(n.w, H, "digest", NIX_CHAT, "held"), hold(n.w, H, "digest", NIX_CHAT, "dropped")], null);
    expect(await n.lose()).toEqual({ type: "uncertain", line: OFFLINE });
    expect([n.w.flow.strip.get(), digestsOut(n.w), await n.w.flow.undo(), deletes(n.w.f)]).toEqual([null, [], { type: "nothing" }, []]);

    // John asked to undo it while the call was out: a dropped hold leaves nothing to undo, and no DELETE goes.
    const u = await aDigestOnItsWay();
    u.w.flow.holdsChanged([hold(u.w, H, "digest", NIX_CHAT, "held")], null);
    expect(await u.w.flow.undo()).toEqual({ type: "waiting" });
    u.w.flow.holdsChanged([hold(u.w, H, "digest", NIX_CHAT, "dropped", because(u.w, WHY))], null);
    expect(await u.lose()).toEqual({ type: "uncertain", line: OFFLINE });
    await settle();
    expect([u.w.f.requests.length, deletes(u.w.f), u.w.flow.strip.get(), digestsOut(u.w), await u.w.flow.undo()])
      .toEqual([1, [], outcome(u.w, WHY, NIX_CHAT), [], { type: "nothing" }]);
  });

  // The reported hold fell due while the call was out, and no frame has said
  // how it ended: by the device's clock no Undo can take it back. The write
  // is let go with the lost call's line, `Offline` for 2 s, in the place of
  // the tap's strip, and the steward is free. To the hold's last millisecond
  // it is held, with its Undo until the hold is due.
  it("aLostDigestWhoseReportedHoldFellDueMeanwhileIsLetGoWithTheLostCallsLine", async () => {
    const { w, lose } = await aDigestOnItsWay();
    w.flow.holdsChanged([hold(w, H, "digest", NIX_CHAT, "held")], null);
    await w.clock.advance(3000);
    w.flow.tick(w.clock.now());
    expect([w.flow.strip.get(), digestsOut(w)]).toEqual([TAPPED, ["nix-steward"]]);
    expect(await lose()).toEqual({ type: "uncertain", line: OFFLINE });
    const offline = outcome(w, OFFLINE, NIX_CHAT);
    expect([w.flow.strip.get(), digestsOut(w), await w.flow.undo(), deletes(w.f)]).toEqual([offline, [], { type: "nothing" }, []]);
    // The end's frame, when it comes, is of no write the flow tracks: nothing is shown anew, and the line goes at its 2 s.
    w.flow.holdsChanged([hold(w, H, "digest", NIX_CHAT, "applied", { due_at: formatWireTime(T0 + 3000) })], null);
    expect(w.flow.strip.get()).toEqual(offline);
    await w.clock.advance(2000);
    w.flow.tick(w.clock.now());
    expect([w.flow.strip.get(), digestsOut(w), await w.flow.undo(), deletes(w.f)]).toEqual([null, [], { type: "nothing" }, []]);
    w.f.on("POST", DIGEST_PATH, accepted(H2, "digest", NIX_CHAT, { due_at: formatWireTime(w.clock.now() + 3000) }));
    expect([await w.flow.write(NIX_DIGEST, null), sentTo(w.f, DIGEST_PATH).length]).toEqual([{ type: "held", holdId: H2 }, 2]);

    // A millisecond before it is due: held, with its Undo for that millisecond, which hera takes.
    const l = await aDigestOnItsWay();
    l.w.f.on("DELETE", holdOf(H), cancelled(H, "digest", NIX_CHAT));
    l.w.flow.holdsChanged([hold(l.w, H, "digest", NIX_CHAT, "held")], null);
    await l.w.clock.advance(2999);
    expect(await l.lose()).toEqual({ type: "held", holdId: H });
    expect(l.w.flow.strip.get()).toEqual({ text: DIGEST_LINE, undoable: true, tone: "neutral", target: NIX_CHAT, untilMs: T0 + 3000, holdId: H });
    expect([await l.w.flow.undo(), deletes(l.w.f), l.w.flow.strip.get(), digestsOut(l.w)]).toEqual([{ type: "undone" }, [holdOf(H)], null, []]);
  });

  // W7's Task 13 (W2's residue: other held writes take a hold by op, item
  // and device alone; the parity plan's decision 6). Every window of the
  // browser is this device, and a hold names no write. So a held hold of a
  // write's op on its item, placed by this device, may be the hold of the
  // same write John made in another window, and a write never takes a hold
  // it got no 202 for: a Mark read whose call was lost offers no Undo for
  // the other window's hold and sends no DELETE for it, whether or not its
  // own Undo was asked, and whenever the hold's frame came. Its line is the
  // lost call's, `Offline`.
  it("aLostMarkReadNeverTakesAnotherWindowsHold", async () => {
    // Two windows of one browser: two flows over one database, each with its own connection to hera.
    const first = await world(), second = await world({}, first.db);
    second.f.on("POST", readOf(NOTICE), accepted(H2, "read", NOTICE));
    const posted = gate(first.f, "POST", readOf(NOTICE), { fail: true });
    first.f.on("DELETE", holdOf(H2), cancelled(H2, "read", NOTICE));
    const writing = first.flow.write({ type: "read" }, show(sample(NOTICE)));
    await arrived(first.f, 1);
    expect(await first.flow.undo()).toEqual({ type: "waiting" });
    // The second window marks the same notice read, and hera holds that: its frame reaches both windows while the first one's call is out.
    expect(await second.flow.write({ type: "read" }, show(sample(NOTICE)))).toEqual({ type: "held", holdId: H2 });
    const theirs = hold(second, H2, "read", NOTICE, "held");
    for (const window of [first, second]) window.flow.holdsChanged([theirs], null);
    posted.open();
    expect(await writing).toEqual({ type: "uncertain", line: OFFLINE });
    const offline = outcome(first, OFFLINE, NOTICE);
    await settle();
    expect([deletes(first.f), first.flow.strip.get(), sending(first)]).toEqual([[], offline, [NOTICE]]);
    // The frame again, once the first one's Undo waits for a sync: the hold is the second window's still.
    first.flow.holdsChanged([theirs], null);
    await settle();
    expect([deletes(first.f), first.flow.strip.get(), await first.flow.undo()]).toEqual([[], offline, { type: "nothing" }]);
    expect(second.flow.strip.get()).toMatchObject({ text: "Marked read \u00B7 director \u00B7 Undo", undoable: true, holdId: H2 });
    // A sync a minute on lets go of the first one's write, with no DELETE; the second window's Undo is its own.
    first.flow.holdsChanged([], syncedAfter(first, 60));
    expect([sending(first), deletes(first.f)]).toEqual([[], []]);
    second.f.on("DELETE", holdOf(H2), cancelled(H2, "read", NOTICE));
    expect([await second.flow.undo(), deletes(second.f)]).toEqual([{ type: "undone" }, [holdOf(H2)]]);

    // With no Undo asked the lost call is over, as before: `Offline` for 2 s, no Undo for the other window's hold, and nothing to undo.
    const third = await world({}, first.db);
    third.f.on("POST", readOf(NOTICE), { fail: true });
    expect(await third.flow.write({ type: "read" }, show(sample(NOTICE)))).toEqual(refusedWith(OFFLINE));
    const refusal = outcome(third, OFFLINE, NOTICE);
    third.flow.holdsChanged([hold(third, H3, "read", NOTICE, "held")], null);
    await settle();
    expect([third.flow.strip.get(), sending(third), await third.flow.undo(), third.f.requests.length]).toEqual([refusal, [], { type: "nothing" }, 1]);

    // The same of every write that is no answer and no Digest: undone while its call is out, its call lost, and a held hold of
    // its op on what it names, placed by this device, reported before the call ended and after. None is taken.
    const ids = [NOTICE, NOTICE2];
    const cases: [WriteOp, Item | null, string, string, string][] = [
      [{ type: "read" }, sample(POLL), readOf(POLL), "read", POLL],
      [{ type: "noise" }, sample(NOTICE), readOf(NOTICE), "read", NOTICE],
      [{ type: "more" }, sample(STQ), "/v1/items/" + STQ + "/more", "more", STQ],
      [{ type: "drop" }, sample(STQ), "/v1/items/" + STQ + "/drop", "drop", STQ],
      [{ type: "readBatch", ids }, null, "/v1/items/read", "read-batch", NOTICE],
      [{ type: "unread", item: sample(POLL) }, null, readOf(POLL), "unread", POLL],
      [{ type: "done", chat: sample(CHAT) }, null, "/v1/chats/" + CHAT + "/done", "done", CHAT],
    ];
    for (const [op, target, path, holdOp, held] of cases) {
      const o = await world();
      const lost = gate(o.f, "POST", path, { fail: true });
      o.f.on("DELETE", holdOf(H), cancelled(H, holdOp, held));
      const going = o.flow.write(op, target === null ? null : show(target));
      await arrived(o.f, 1);
      const reported = hold(o, H, holdOp, held, "held", op.type === "readBatch" ? { targets: ids } : {});
      o.flow.holdsChanged([reported], null);
      expect(await o.flow.undo(), op.type).toEqual({ type: "waiting" });
      lost.open();
      expect(await going, op.type).toEqual({ type: "uncertain", line: OFFLINE });
      o.flow.holdsChanged([reported], null);
      await settle();
      expect([deletes(o.f), o.flow.strip.get()?.text, o.flow.strip.get()?.undoable, await o.flow.undo()], op.type).toEqual([[], OFFLINE, false, { type: "nothing" }]);
    }
  });

  // The condition of a steward's letter is judged at the tap as hera judges
  // it, so that one hera would refuse never leaves the device.
  it("aConditionHeraWouldRefuseIsRefusedAtTheTap", async () => {
    const w = await world(), steward = show(sample(STQ));
    for (const [condition, line] of [["y".repeat(301), "Too long: at most 300 characters."], ["  ", "Nothing to send."], ["a\nb", ONE_LINE]] as const) {
      expect(await w.flow.answer(steward, "A", condition, "screen"), line).toEqual(refusedWith(line));
      expect(w.flow.strip.get(), line).toEqual(outcome(w, line, STQ));
    }
    expect([w.f.requests, sending(w), await w.outbox.all()]).toEqual([[], [], []]);
    // Offline, a condition hera would refuse is not queued either.
    w.knobs.offline = true;
    expect(await w.flow.answer(steward, "A", "y".repeat(301), "screen")).toEqual(refusedWith("Too long: at most 300 characters."));
    expect(await w.outbox.all()).toEqual([]);
  });

  // The strip shows a Reply's line in the frame of the tap, and the item is
  // `sending` at once, before the digest is computed and anything is sent.
  it("theReplysLineShowsAtTheTap", async () => {
    const w = await world();
    w.f.on("POST", replyOf(POLL), takes("reply", POLL, H, REPLIED));
    const replying = w.flow.reply(show(dialog(POLL)), "Both.");
    expect(w.flow.strip.get()).toEqual({ text: REPLIED, undoable: true, tone: "neutral", target: POLL, untilMs: null, holdId: null });
    expect([sending(w), w.f.requests.length]).toEqual([[POLL], 0]);
    // A second Reply, and an answer, to the item on its way are refused with its line.
    expect(await w.flow.answer(show(dialog(POLL)), "1", null, "screen")).toEqual(refusedWith(REPLIED));
    expect(await replying).toEqual({ type: "held", holdId: H });
    expect(w.f.requests.length).toBe(1);
  });

  // A Positron item's title is not named by the held line of a write on the
  // item while its text is withheld.
  it("aWithheldPositronItemsReplyIsRefusedAndItsTextStaysInMemory", async () => {
    const w = await world();
    const withheld = withReply(dialog(POSITRON), { enabled: true, via: "router-text", reason: null });
    expect(shownTitle(withheld)).toBeNull();
    // Withheld, the item has no document to digest: the Reply is refused, and its text is kept in memory only.
    expect(await w.flow.reply(show(withheld), "Both.")).toEqual(refusedWith(PANE));
    expect([draftOf(w, POSITRON)?.positron, await w.drafts.get(POSITRON), w.f.requests]).toEqual([true, null, []]);
  });

  // A Reply never waits in the outbox, whatever the item's risk, and neither
  // does a Reply to a Positron item: both go at once while hera is heard.
  it("aRiskyAndAPositronReplyGoAtOnceAndAreNeverQueued", async () => {
    const risky = withReply(dialog(PERMISSION), { enabled: true, via: "router-text", reason: null });
    for (const it of [risky, dialog(POLL, { positron: true })]) {
      const w = await world();
      w.f.on("POST", replyOf(it.id), takes("reply", it.id, H, "Replied \u00B7 Undo"));
      expect(heldId(await w.flow.reply(show(it), "Both.")), it.id).toBe(H);
      expect([await w.outbox.all(), queued(w)], it.id).toEqual([[], []]);
      const lost = await world();
      lost.f.on("POST", replyOf(it.id), { fail: true });
      expect(await lost.flow.reply(show(it), "Both."), it.id).toEqual(refusedWith(NOT_SENT));
      expect([await lost.outbox.all(), queued(lost), sending(lost)], it.id).toEqual([[], [], []]);
    }
  });

  // A Reply whose request was never sent, its target refused before anything
  // was signed, is refused at once with the text kept: nothing is marked
  // uncertain, and its id is bound to nothing.
  it("aReplyThatWasNeverSentKeepsItsText", async () => {
    const w = await world({ client: { call: () => Promise.reject(new Error("never sent")) } });
    expect(await w.flow.reply(show(dialog(POLL)), "Both.")).toEqual(refusedWith(PANE));
    expect([keptDraft(w, POLL).text, keptDraft(w, POLL).line, sending(w)]).toEqual(["Both.", PANE, []]);
    expect(w.flow.strip.get()).toEqual(outcome(w, PANE, POLL));
  });

  // A proxy's answer of 500 or more, which brings no body of C0.6's, is no
  // refusal of hera's (the design, 7.5 and section 4): hera may have taken
  // the text, so it is kept under its message id with `Not sent \u00B7 Send`,
  // as after a call that got no answer, and goes again under that id, which
  // hera replays. hera's own refusal keeps its line.
  it("aProxysAnswerOfFiveHundredOrMoreKeepsTheTextUnderItsId", async () => {
    const w = await world();
    w.f.on("POST", replyOf(POLL), { status: 502, text: BAD_GATEWAY });
    expect(await w.flow.reply(show(dialog(POLL)), "Both, one migration.")).toEqual(refusedWith(NOT_SENT));
    const kept = keptDraft(w, POLL);
    expect([kept.text, kept.line, sending(w), await w.outbox.all()]).toEqual(["Both, one migration.", NOT_SENT, [], []]);
    expect(w.flow.strip.get()).toEqual(outcome(w, NOT_SENT, POLL));
    w.f.on("POST", replyOf(POLL), takes("reply", POLL, H, REPLIED, { replayed: true }));
    expect(heldId(await w.flow.reply(show(dialog(POLL)), "Both, one migration."))).toBe(H);
    expect(idsTo(w.f, replyOf(POLL))).toEqual([kept.messageId, kept.messageId]);

    // A No, then chat's text likewise.
    const c = await world();
    c.f.on("POST", chatOf(PERMISSION), { status: 502, text: BAD_GATEWAY });
    expect(await c.flow.heldChat(show(dialog(PERMISSION)), FAST_TESTS, false)).toEqual(notHeld(refusedWith(NOT_SENT)));
    expect([keptDraft(c, PERMISSION).line, keptDraft(c, PERMISSION).form, sending(c)]).toEqual([NOT_SENT, "noThenChat", []]);

    // Any other write is told `Offline`, as one whose call got no answer.
    const r = await world();
    r.f.on("POST", readOf(NOTICE), { status: 502, text: BAD_GATEWAY });
    expect(await r.flow.write({ type: "read" }, show(sample(NOTICE)))).toEqual(refusedWith(OFFLINE));

    // hera's own 500 is its word: the line is hera's.
    const g = await world();
    g.f.on("POST", replyOf(POLL), refuses(500, "internal", "Gateway error: nothing sent."));
    expect(await g.flow.reply(show(dialog(POLL)), "Both.")).toEqual(refusedWith("Gateway error: nothing sent."));
    expect(keptDraft(g, POLL).line).toBe("Gateway error: nothing sent.");
  });

  // After hera's 409 `item_changed` the flow reads the item again, and the
  // sheet shows and sends against that copy while it is no older than the
  // item it was opened on; hera's taking a write on the item lets it go.
  it("afterItemChangedTheSheetShowsTheItemReadAgain", async () => {
    const w = await world();
    const now = { ...(parseJson(fixture("c17-poll-r6")) as Record<string, unknown>), rev: 3, ask: "Write both migrations now?" };
    w.f.on("POST", replyOf(POLL), refuses(409, "item_changed", CHANGED));
    w.f.on("GET", wholeOf(POLL), { status: 200, json: { item: now } });
    const opened = dialog(POLL);
    expect(w.flow.sheetItem(opened)).toBe(opened);
    expect(await w.flow.reply(show(opened), "Both.")).toEqual(refusedWith(CHANGED));
    expect(w.f.requests.map((request) => request.method + " " + request.path)).toEqual(["POST " + replyOf(POLL), "GET " + wholeOf(POLL)]);
    const read = w.flow.sheetItem(opened);
    expect([read.rev, read.ask, keptDraft(w, POLL).text]).toEqual([3, "Write both migrations now?", "Both."]);
    // A newer snapshot than the copy read stands for itself.
    const newer = dialog(POLL, { rev: 4 });
    expect(w.flow.sheetItem(newer)).toBe(newer);
    // The Reply sent against the copy carries its digest, and hera's 202 lets the copy go.
    w.f.on("POST", replyOf(POLL), takes("reply", POLL, H, REPLIED));
    expect(heldId(await w.flow.reply(show(read), "Both."))).toBe(H);
    expect(sentTo(w.f, replyOf(POLL))[1]?.display_digest).toBe(await digestOfItem(read));
    expect(w.flow.sheetItem(opened)).toBe(opened);

    // A read that brings nothing leaves the item as the sheet has it, and a Positron copy goes at the purge.
    const g = await world();
    g.f.on("POST", replyOf(POLL), refuses(409, "item_changed", CHANGED));
    g.f.on("GET", wholeOf(POLL), { fail: true });
    await g.flow.reply(show(opened), "Both.");
    expect(g.flow.sheetItem(opened)).toBe(opened);
    g.f.on("GET", wholeOf(POLL), { status: 200, json: { item: { ...now, positron: true } } });
    await g.flow.reply(show(opened), "Both.");
    expect([g.flow.sheetItem(opened).positron, draftOf(g, POLL)?.positron, await g.drafts.get(POLL)]).toEqual([true, true, null]);
    g.flow.forgetPositronDrafts();
    expect([g.flow.sheetItem(opened), draftOf(g, POLL)]).toEqual([opened, null]);
  });

  // Chat via `conductor` or `discussion` types nothing, so nothing is held:
  // hera names the chat, and the flow shows no strip and marks nothing.
  it("aChatThatTypesNothingIsOpenedNotHeld", async () => {
    const w = await world(), steward = dialog(STQ);
    w.f.on("POST", chatOf(STQ), { status: 200, json: { chat_id: "chat:6f7a8b9c-1794003700", created: true } });
    expect(await w.flow.openChat(steward)).toEqual({ type: "opened", chatId: "chat:6f7a8b9c-1794003700" });
    // The body names the opening's own `write_id` (C3.1; W7's Task 50), and nothing else.
    expect([withoutWriteId(textOf(w.f.requests[0]!)), w.flow.strip.get(), sending(w)]).toEqual(["{}", null, []]);
    // hera's refusal is the line, as it stands; no answer at all is the offline line.
    w.f.on("POST", chatOf(STQ), refuses(422, "chat_unavailable", "No chat for that session."));
    expect(await w.flow.openChat(steward)).toEqual(refusedWith("No chat for that session."));
    w.f.on("POST", chatOf(STQ), { fail: true });
    expect(await w.flow.openChat(steward)).toEqual(refusedWith(OFFLINE));
    expect(w.flow.strip.get()).toBeNull();
    // A Chat that types into the session is no call of this kind, nor is one hera disabled.
    expect(await w.flow.openChat(dialog(POLL))).toEqual(refusedWith(at(dialog(POLL))));
    expect(await w.flow.openChat(withChat(steward, { enabled: false, via: null, reason: "Answer in Discord for now" }))).toEqual(refusedWith("Answer in Discord for now"));
    expect(posts(w.f).length).toBe(3);
  });

  // The pairing ended: every write is refused before anything is signed, the
  // drafts go from the flow, and nothing more is written to the store.
  it("aClosedFlowRefusesEveryWriteAndKeepsNoDraft", async () => {
    const w = await world();
    w.flow.keepTyping("Rename only", dialog(POLL), "reply");
    expect(await w.drafts.get(POLL)).toBe("Rename only");
    w.flow.close();
    const revoked = refusedWith("This device was revoked.");
    expect(w.flow.sheetDrafts.get().size).toBe(0);
    expect(await w.flow.reply(show(dialog(POLL)), "Both.")).toEqual(revoked);
    expect(await w.flow.heldChat(show(dialog(PERMISSION)), FAST_TESTS, false)).toEqual(notHeld(revoked));
    expect(await w.flow.write({ type: "read" }, show(sample(NOTICE)))).toEqual(revoked);
    expect(await w.flow.openChat(dialog(STQ))).toEqual(revoked);
    w.flow.keepTyping("Both.", dialog(POLL), "reply");
    expect(w.flow.sheetDraft(dialog(POLL), "reply")).toBeNull();
    await settle();
    expect([w.flow.sheetDrafts.get().size, w.f.requests, await w.drafts.get(POLL)]).toEqual([0, [], "Rename only"]);
  });

  // A reply that comes back for a call made before the pairing ended is dropped: nothing of it is kept or shown.
  it("aReplysAnswerAfterThePairingEndedIsDropped", async () => {
    const w = await world();
    const posted = gate(w.f, "POST", replyOf(POLL), takes("reply", POLL, H, REPLIED));
    const replying = w.flow.reply(show(dialog(POLL)), "Both.");
    await arrived(w.f, 1);
    w.flow.close();
    posted.open();
    expect(await replying).toEqual(refusedWith("This device was revoked."));
    expect([w.flow.strip.get(), sending(w), w.flow.sheetDrafts.get().size]).toEqual([null, [], 0]);
  });

  // John's typing wins over a draft the flow was still looking for in the store.
  it("aKeystrokeBeforeTheStoredDraftIsReadKeepsTheKeystroke", async () => {
    const w = await world();
    w.flow.keepTyping("Rename only", dialog(POLL), "reply");
    await settle();
    const g = await world({}, w.db);
    expect(g.flow.sheetDraft(dialog(POLL), "reply")).toBeNull();
    g.flow.keepTyping("R", dialog(POLL), "reply");
    await settle();
    expect([draftOf(g, POLL)?.text, await g.drafts.get(POLL)]).toEqual(["R", "R"]);
    // And a text he cleared while the look was out stays cleared.
    const h = await world({}, w.db);
    h.flow.keepTyping("Rename only", dialog(POLL), "reply");
    await settle();
    const k = await world({}, w.db);
    k.flow.sheetDraft(dialog(POLL), "reply");
    k.flow.keepTyping("", dialog(POLL), "reply");
    await settle();
    expect([draftOf(k, POLL), await k.drafts.get(POLL)]).toEqual([null, null]);
  });

  // A stored draft comes back only into the sheet its item now takes text
  // in, and never over an answer whose receipt keeps the text.
  it("aStoredDraftComesBackOnlyIntoItsItemsSheet", async () => {
    const w = await world();
    w.flow.keepTyping("Rename only", dialog(POLL), "reply");
    await settle();
    const g = await world({}, w.db);
    g.flow.sheetDraft(dialog(POLL), "noThenChat");
    await settle();
    expect(draftOf(g, POLL)).toBeNull();
    const recorded = answered("6f1e2d3c-4b5a-4987-8a6b-5c4d3e2f1a0b", "Rename only", "recorded", { line: RECORDED });
    g.flow.sheetDraft(recorded, "reply");
    await settle();
    expect(draftOf(g, POLL)).toBeNull();
    // The store's text, John's latest, is preferred to the text of the answer hera refused.
    const refusedItem = answered("6f1e2d3c-4b5a-4987-8a6b-5c4d3e2f1a0b", "Rename", "refused", { line: MISMATCH });
    g.flow.sheetDraft(refusedItem, "reply");
    await settle();
    expect(draftOf(g, POLL)).toMatchObject({ text: "Rename only", line: MISMATCH });
  });

  // CC-167, and the lead's word of 2026-12-08 for a typed answer whose delivery failed ("leave his typed words
  // recoverable (not lost from the field)"): a session's own question whose answer was not delivered comes back open,
  // its `answer` still the earlier one with the receipt `undelivered`. Where that answer was words of his own, they
  // stand in the question's field again: hera tried them and could not deliver them, and they are his to send again
  // or to change. They come back once for an answer, with no line under them, since the row and the screen's head
  // say why the question is back; on whichever device of his he opens it, since the text is the item's own; and the
  // store's text, his latest, is preferred. Nothing comes back while hera still tries, from a question that has left
  // the stream, from an option's answer, or from a Positron item, whose answer carries no text.
  it("theWordsOfAnAnswerThatWasNotDeliveredComeBackIntoTheFieldOfTheQuestionThatCameBack", async () => {
    const NOT_DELIVERED = "Not delivered: answer at the terminal", ID = "6f1e2d3c-4b5a-4987-8a6b-5c4d3e2f1a0b";
    const back = (more: Answered = {}, text: string | null = "Use the staging lock."): Item => answered(ID, text, "undelivered", { line: NOT_DELIVERED, ...more });
    const w = await world();
    expect(w.flow.sheetDraft(back(), "reply")).toBeNull();
    await settle();
    expect(keptDraft(w, POLL)).toMatchObject({ form: "reply", text: "Use the staging lock.", line: null });
    expect(keptDraft(w, POLL).messageId).not.toBe(ID);
    // Once for an answer: a field he emptied stays empty.
    w.flow.keepTyping("", back(), "reply");
    w.flow.sheetDraft(back(), "reply");
    await settle();
    expect(draftOf(w, POLL)).toBeNull();
    // On another device of his the words are the item's own, and come back there too.
    const other = await world();
    other.flow.sheetDraft(back({ deviceId: "another-device" }), "reply");
    await settle();
    expect(keptDraft(other, POLL)).toMatchObject({ text: "Use the staging lock.", line: null });
    // His latest, in the store, is preferred; and a draft typed into a question that came back by an option's answer outlives the flow.
    const typed = await world();
    typed.flow.keepTyping("Use the staging lock, and keep the index.", back(), "reply");
    await settle();
    const later = await world({}, typed.db);
    later.flow.sheetDraft(back(), "reply");
    await settle();
    expect(keptDraft(later, POLL)).toMatchObject({ text: "Use the staging lock, and keep the index.", line: null });
    const tapped = await world();
    const byOption = (): Item => ({ ...back({ path: "screen" }, null), answer: { ...back({ path: "screen" }, null).answer!, choice: "1" } });
    tapped.flow.keepTyping("Neither: ask again.", byOption(), "reply");
    await settle();
    const afterLoad = await world({}, tapped.db);
    afterLoad.flow.sheetDraft(byOption(), "reply");
    await settle();
    expect(keptDraft(afterLoad, POLL)).toMatchObject({ text: "Neither: ask again.", line: null });
    // Nothing from an answer hera still tries, from a question out of the stream, from an option's answer, from another path's, or from one with no text.
    const none: [string, Item][] = [
      ["retrying", answered(ID, "Use the staging lock.", "retrying", { line: "Not sent: the question is not on the session's screen" })],
      ["out of the stream", { ...back(), stream: null, state: "undelivered" }],
      ["an option's answer", byOption()],
      ["a chat's", back({ path: "chat" })],
      ["no text", back({}, null)],
    ];
    for (const [name, of] of none) {
      const g = await world();
      g.flow.sheetDraft(of, "reply");
      await settle();
      expect(draftOf(g, POLL), name).toBeNull();
    }
  });

  // His words follow a question that its session asks again (item/carried.ts, which says when; the lead's word of
  // 2026-12-08). A Reply that met a call that was over comes back into the old item's sheet with hera's line; the flow
  // then gives those words to the question the session asks now: under a new message id and against no digest, with
  // the line, and the old item keeps none, in memory or in the store. Not where the new one has a draft, and not a
  // Positron item's words.
  it("theWordsOfAReplyThatCameBackAreGivenToTheQuestionTheSessionAsksNow", async () => {
    const CHANGED = "That question changed or was answered locally. No input sent.", NEW = "qna:0c0c0c0c0c0c";
    const w = await world();
    w.f.on("POST", replyOf(POLL), { fail: true });
    await w.flow.reply(show(dialog(POLL)), "Use the staging lock.");
    const first = keptDraft(w, POLL);
    w.flow.itemsChanged([answered(first.messageId, "Use the staging lock.", "refused", { code: "changed", line: CHANGED })], null);
    const back = keptDraft(w, POLL);
    expect(back).toMatchObject({ text: "Use the staging lock.", line: CHANGED });
    const now = { ...dialog(POLL), id: NEW };
    expect(w.flow.adoptDraft(POLL, now)).toBe(true);
    expect([draftOf(w, POLL), keptDraft(w, NEW)]).toMatchObject([null, { form: "reply", text: "Use the staging lock.", line: CHANGED, digest: "", positron: false }]);
    expect([back.messageId, first.messageId]).not.toContain(keptDraft(w, NEW).messageId);
    await settle();
    // The store follows: a flow made anew finds the words under the new item, and none under the old.
    const later = await world({}, w.db);
    later.flow.sheetDraft(now, "reply");
    later.flow.sheetDraft(dialog(POLL), "reply");
    await settle();
    expect([draftOf(later, NEW)?.text ?? null, draftOf(later, POLL)]).toEqual(["Use the staging lock.", null]);
    // Nothing is given where there is nothing, where the new one has a draft, or of a Positron item's words.
    expect(w.flow.adoptDraft(POLL, now)).toBe(false);
    const g = await world();
    g.flow.keepTyping("His earlier words", dialog(POLL), "reply");
    g.flow.keepTyping("What he typed since", now, "reply");
    expect([g.flow.adoptDraft(POLL, now), keptDraft(g, NEW).text, keptDraft(g, POLL).text]).toEqual([false, "What he typed since", "His earlier words"]);
    const p = await world();
    p.flow.keepTyping("gpu-3 first", dialog(POLL, { positron: true }), "reply");
    expect([p.flow.adoptDraft(POLL, now), p.flow.adoptDraft(POLL, { ...now, positron: true }), draftOf(p, NEW)]).toEqual([false, false, null]);
  });

  // The store holds no text of a Positron item after each of this task's
  // flows on one: a Reply refused offline, typed on, lost, and put back by
  // an Undo.
  it("noStoreHoldsAPositronItemsTextAfterItsFlows", async () => {
    const w = await world(), positron = dialog(POLL, { positron: true });
    w.knobs.offline = true;
    await w.flow.reply(show(positron), "gpu-3 first");
    w.flow.keepTyping("gpu-3 first, then gpu-4", positron, "reply");
    w.knobs.offline = false;
    w.f.on("POST", replyOf(POLL), { fail: true });
    await w.flow.reply(show(positron), "gpu-3 first, then gpu-4");
    w.f.on("POST", replyOf(POLL), takes("reply", POLL, H, "Replied \u00B7 Undo"));
    w.f.on("DELETE", holdOf(H), cancelled(H, "reply", POLL));
    await w.flow.reply(show(positron), "gpu-3 first, then gpu-4");
    await w.flow.undo();
    expect(draftOf(w, POLL)).toMatchObject({ text: "gpu-3 first, then gpu-4", positron: true });
    await settle();
    for (const name of STORES) for (const record of await requested(w.db.transaction(name).objectStore(name).getAll())) expect(JSON.stringify(record), name).not.toContain("gpu-3");
  });

  // The Positron poll once its text is fetched: stream-basic's, with the text
  // set of the sample `positron-text`, and a Reply enabled.
  function fetchedPositron(): Item {
    const text = JSON.parse(fixture("positron-text")) as { title: string; ask: string; options: ItemOption[] };
    const withheld = sample(POSITRON);
    return withReply({ ...withheld, withheld: false, ask: text.ask, options: text.options, asker: { ...withheld.asker, title: text.title } },
      { enabled: true, via: "router-text", reason: null });
  }

  // C1.6, as AnswerFlow.swift's `withholdPositronTitles`: a line the device
  // composed with the title of a Positron item it had fetched names no title
  // of it once the text is purged, in the strip, in the bar's line of the
  // write on its way and in the line a second answer is refused with; and a
  // line withheld stays so, whatever hera's 202 reads.
  it("aPositronTitleLeavesTheFlowsLinesAndTheStripAtThePurge", async () => {
    const w = await world(), fetched = fetchedPositron();
    const titled = "Marked read \u00B7 pos-train \u00B7 Undo", withheld = "Marked read \u00B7 Positron item \u00B7 Undo";
    const read = gate(w.f, "POST", readOf(POSITRON), accepted(H, "read", POSITRON, { receipt: { state: "held", code: null, text: titled, at: null } }));
    const marking = w.flow.write({ type: "read" }, show(fetched));
    await arrived(w.f, 1);
    expect(w.flow.strip.get()).toMatchObject({ text: titled, undoable: true, target: POSITRON });
    expect(barLine(w, POSITRON)).toBe("Marked read \u00B7 pos-train");
    expect(await w.flow.answer(show(fetched), "1", null, "screen")).toEqual(refusedWith(titled));
    w.flow.withholdPositronTitles();
    expect(w.flow.strip.get()).toMatchObject({ text: withheld, undoable: true, target: POSITRON });
    expect(barLine(w, POSITRON)).toBe("Marked read \u00B7 Positron item");
    expect(await w.flow.answer(show(fetched), "1", null, "screen")).toEqual(refusedWith(withheld));
    read.open();
    expect(await marking).toEqual({ type: "held", holdId: H });
    expect(w.flow.strip.get()).toMatchObject({ text: withheld, undoable: true, holdId: H });
    expect(barLine(w, POSITRON)).toBe("Marked read \u00B7 Positron item");

    // A Reply's line names no title at all for an item whose title is not shown (C11.0).
    const r = await world();
    const replying = gate(r.f, "POST", replyOf(POSITRON), takes("reply", POSITRON, H2, "Replied \u00B7 Undo"));
    const sent = r.flow.reply(show(fetched), "gpu-3 first");
    await arrived(r.f, 1);
    expect(r.flow.strip.get()?.text).toBe("Replied \u00B7 pos-train \u00B7 Undo");
    r.flow.withholdPositronTitles();
    expect(r.flow.strip.get()?.text).toBe("Replied \u00B7 Undo");
    replying.open();
    await sent;

    // An outcome that shows the device's own line, of a write hera replays with no hold and no receipt, is withheld as the write's is.
    const o = await world();
    o.f.on("POST", readOf(POSITRON), accepted(H3, "read", POSITRON, { due_at: null, replayed: true }));
    await o.flow.write({ type: "noise" }, show(fetched));
    expect(o.flow.strip.get()).toEqual(outcome(o, "Noise \u00B7 pos-train \u00B7 Undo", POSITRON));
    o.flow.withholdPositronTitles();
    expect(o.flow.strip.get()).toEqual(outcome(o, "Noise \u00B7 Positron item \u00B7 Undo", POSITRON));

    // A personal item's line, and a Positron item's that was composed while its text was withheld, stand.
    const p = await world();
    p.f.on("POST", readOf(POLL), { hang: true });
    void p.flow.write({ type: "read" }, show(sample(POLL)));
    await arrived(p.f, 1);
    p.flow.withholdPositronTitles();
    expect(p.flow.strip.get()?.text).toBe("Marked read \u00B7 ares-pipeline \u00B7 Undo");
    expect(barLine(p, POLL)).toBe("Marked read \u00B7 ares-pipeline");
  });

  // The purge as the session makes it (C1.6): the flow forgets its Positron drafts and withholds its titles.
  const purge = (w: World): void => {
    w.flow.forgetPositronDrafts();
    w.flow.withholdPositronTitles();
  };

  // C1.6: a read begun before a purge keeps nothing when it returns after
  // it. The flow's own read of an item, after hera's 409 `item_changed` on a
  // Reply, belongs to the tap that led to it: a purge that came since the
  // tap, while the POST was out or while the read was, leaves the Positron
  // copy unkept, so that the sheet of a hidden page draws no Positron words
  // again. A Positron draft the purge could not yet know, of an item the
  // read shows to be Positron's now, goes as the purge would have taken it.
  // A personal item's copy is kept across a purge, as its draft is.
  it("aPositronCopyReadAgainAcrossAPurgeIsNotKept", async () => {
    const fetched = fetchedPositron(), stored = sample(POSITRON);
    const whole: Scripted = { status: 200, json: { item: { ...fetched, rev: fetched.rev + 1 } } };
    const paths = (w: World): string[] => w.f.requests.map((request) => request.method + " " + request.path);

    // The purge while the read is out.
    const w = await world();
    w.f.on("POST", replyOf(POSITRON), refuses(409, "item_changed", CHANGED));
    const reading = gate(w.f, "GET", wholeOf(POSITRON), whole);
    const sent = w.flow.reply(show(fetched), "gpu-3 first");
    await arrived(w.f, 2);
    purge(w);
    reading.open();
    expect(await sent).toEqual(refusedWith(CHANGED));
    expect(paths(w)).toEqual(["POST " + replyOf(POSITRON), "GET " + wholeOf(POSITRON)]);
    expect(w.flow.sheetItem(stored), "the purge during the read").toBe(stored);
    expect(draftOf(w, POSITRON)).toBeNull();

    // The purge while the POST is out, the read begun after it.
    const g = await world();
    const posting = gate(g.f, "POST", replyOf(POSITRON), refuses(409, "item_changed", CHANGED));
    g.f.on("GET", wholeOf(POSITRON), whole);
    const posted = g.flow.reply(show(fetched), "gpu-3 first");
    await arrived(g.f, 1);
    purge(g);
    posting.open();
    expect(await posted).toEqual(refusedWith(CHANGED));
    expect(paths(g)).toEqual(["POST " + replyOf(POSITRON), "GET " + wholeOf(POSITRON)]);
    expect(g.flow.sheetItem(stored), "the purge during the POST").toBe(stored);
    expect(draftOf(g, POSITRON)).toBeNull();

    // With no purge since the tap the copy is kept, until the next purge.
    const c = await world();
    c.f.on("POST", replyOf(POSITRON), refuses(409, "item_changed", CHANGED));
    c.f.on("GET", wholeOf(POSITRON), whole);
    purge(c);                                                                           // an earlier purge is no purge of this tap
    expect(await c.flow.reply(show(fetched), "gpu-3 first")).toEqual(refusedWith(CHANGED));
    expect([c.flow.sheetItem(stored).withheld, c.flow.sheetItem(stored).rev, draftOf(c, POSITRON)?.positron]).toEqual([false, fetched.rev + 1, true]);
    purge(c);
    expect([c.flow.sheetItem(stored), draftOf(c, POSITRON)]).toEqual([stored, null]);

    // A personal item the read shows to be Positron's now, across a purge: no copy, and its draft goes from memory and from the store.
    const opened = dialog(POLL);
    const now = { ...(parseJson(fixture("c17-poll-r6")) as Record<string, unknown>), rev: 3, ask: "Write both migrations now?" };
    const t = await world();
    const turning = gate(t.f, "POST", replyOf(POLL), refuses(409, "item_changed", CHANGED));
    t.f.on("GET", wholeOf(POLL), { status: 200, json: { item: { ...now, positron: true } } });
    const turned = t.flow.reply(show(opened), "Both.");
    await arrived(t.f, 1);
    await settle();
    expect(await t.drafts.get(POLL), "the personal draft is mirrored while the call is out").toBe("Both.");
    purge(t);
    turning.open();
    await turned;
    await settle();
    expect([t.flow.sheetItem(opened), draftOf(t, POLL), await t.drafts.get(POLL)]).toEqual([opened, null, null]);

    // A personal item's copy is kept across a purge, and its draft with it.
    const p = await world();
    const personal = gate(p.f, "POST", replyOf(POLL), refuses(409, "item_changed", CHANGED));
    p.f.on("GET", wholeOf(POLL), { status: 200, json: { item: now } });
    const kept = p.flow.reply(show(opened), "Both.");
    await arrived(p.f, 1);
    purge(p);
    personal.open();
    await kept;
    expect([p.flow.sheetItem(opened).rev, draftOf(p, POLL)?.text]).toEqual([3, "Both."]);
  });

  // A Reply's and a No, then chat's tap waits once before its call, for the
  // digest, and sets the draft the call carries after that wait. A purge
  // inside it finds no such draft to forget: so for text that is a Positron
  // item's the write then goes under its message id and carries nothing, and
  // a lost call, hera's refusal or an Undo puts nothing back, as after a
  // purge that came once the POST was out (C1.6).
  it("aPositronDraftIsNotSetAfterAPurgeThatCameInsideTheTap", async () => {
    const fetched = fetchedPositron();

    // The call lost.
    const w = await world();
    w.f.on("POST", replyOf(POSITRON), { fail: true });
    w.flow.keepTyping("gpu-3 first", fetched, "reply");
    const typed = keptDraft(w, POSITRON).messageId;
    const sent = w.flow.reply(show(fetched), "gpu-3 first");
    expect(w.f.requests, "the tap still waits for its digest").toEqual([]);
    purge(w);
    expect(draftOf(w, POSITRON)).toBeNull();
    expect(await sent).toEqual(refusedWith(NOT_SENT));
    expect([draftOf(w, POSITRON), sending(w), posts(w.f).length]).toEqual([null, [], 1]);
    expect(idsTo(w.f, replyOf(POSITRON))[0], "the purged draft's id is not carried on").not.toBe(typed);

    // hera's refusal.
    const r = await world();
    r.f.on("POST", replyOf(POSITRON), refuses(422, "not_answerable", NEEDS_PANE));
    const refusedReply = r.flow.reply(show(fetched), "gpu-3 first");
    purge(r);
    expect(await refusedReply).toEqual(refusedWith(NEEDS_PANE));
    expect(draftOf(r, POSITRON)).toBeNull();

    // The Reply held, then undone.
    const u = await world();
    u.f.on("POST", replyOf(POSITRON), takes("reply", POSITRON, H, "Replied \u00B7 Undo"));
    u.f.on("DELETE", holdOf(H), cancelled(H, "reply", POSITRON));
    const held = u.flow.reply(show(fetched), "gpu-3 first");
    purge(u);
    expect(heldId(await held)).toBe(H);
    expect(await u.flow.undo()).toEqual({ type: "undone" });
    expect([draftOf(u, POSITRON), sending(u)]).toEqual([null, []]);

    // A No, then chat's text on a Positron item, the call lost.
    const n = await world(), positron = dialog(PERMISSION, { positron: true });
    n.f.on("POST", chatOf(PERMISSION), { fail: true });
    const chat = n.flow.heldChat(show(positron), FAST_TESTS, false);
    purge(n);
    expect(await chat).toEqual(notHeld(refusedWith(NOT_SENT)));
    expect([draftOf(n, PERMISSION), posts(n.f).length]).toEqual([null, 1]);

    // A draft that turned Positron, sent on a version shown before it did: nothing of it is set, in memory or in the store.
    const t = await world();
    t.f.on("POST", replyOf(POLL), { fail: true });
    t.flow.keepTyping("Both.", dialog(POLL, { positron: true }), "reply");
    const old = t.flow.reply(show(dialog(POLL)), "Both.");
    purge(t);
    expect(await old).toEqual(refusedWith(NOT_SENT));
    await settle();
    expect([draftOf(t, POLL), await t.drafts.get(POLL)]).toEqual([null, null]);

    // A text whose digest cannot be computed is kept with its line, but not a Positron item's after such a purge.
    const undigested = { ...fetched, ask: "Retry the shard \uD800" };
    const d = await world();
    expect(await d.flow.reply(show(undigested), "gpu-3 first")).toEqual(refusedWith(PANE));
    expect(keptDraft(d, POSITRON).line).toBe(PANE);
    const e = await world();
    const failing = e.flow.reply(show(undigested), "gpu-3 first");
    purge(e);
    expect(await failing).toEqual(refusedWith(PANE));
    expect([draftOf(e, POSITRON), e.f.requests]).toEqual([null, []]);

    // A personal item's draft is set as ever: the purge is of Positron text alone.
    const p = await world();
    p.f.on("POST", replyOf(POLL), { fail: true });
    const personal = p.flow.reply(show(dialog(POLL)), "Both.");
    purge(p);
    expect(await personal).toEqual(refusedWith(NOT_SENT));
    await settle();
    expect([keptDraft(p, POLL).text, keptDraft(p, POLL).line, await p.drafts.get(POLL)]).toEqual(["Both.", NOT_SENT, "Both."]);
  });

  // A live answer whose call was lost keeps its write while its entry waits
  // in the outbox, and the write marks its item, so that the sheet looks for
  // no earlier draft meanwhile. Once the entry has left the outbox another
  // way than by this flow's own send or Undo, by John's Discard under the
  // review or by another window's flush, the write is let go at the next
  // reading of the outbox, and the item's sheet finds the draft an earlier
  // visit left in the store.
  it("aQueuedWriteIsLetGoOnceItsEntryHasLeftTheOutbox", async () => {
    const lost = async (db?: IDBDatabase): Promise<World> => {
      const w = await world({}, db);
      w.f.on("POST", answerOf(POLL), { fail: true });
      expect(await w.flow.answer(show(dialog(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
      return w;
    };
    const restored = async (w: World): Promise<string | undefined> => {
      await w.drafts.set(POLL, "Rename only", { positron: false });                     // what an earlier visit left
      expect(w.flow.sheetDraft(dialog(POLL), "reply")).toBeNull();
      await settle();
      await settle();
      return draftOf(w, POLL)?.text;
    };

    // While the answer waits, its write marks the item: the sheet looks for nothing.
    const waiting = await lost();
    await waiting.clock.advance(700_000);
    await waiting.flow.refreshQueued();
    expect([queued(waiting), await restored(waiting)]).toEqual([[POLL], undefined]);

    // Discarded from the review.
    const w = await lost();
    await w.clock.advance(700_000);
    const review = await w.flow.review();
    await w.flow.discardReviewed(review[0]!.id);
    expect([queued(w), sending(w), await w.outbox.all()]).toEqual([[], [], []]);
    expect(await restored(w)).toBe("Rename only");

    // Sent by another window: the entry is gone at this window's next reading, past its Queued strip's 2 s.
    const a = await lost();
    const b = await world({}, a.db);
    b.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
    await b.flow.flush();
    expect([posts(b.f).length, await a.outbox.all()]).toEqual([1, []]);
    await a.clock.advance(2_000);
    await a.flow.refreshQueued();
    expect(await restored(a)).toBe("Rename only");
  });

  // The Undo's tap tells of the write it takes, by its answer's id and what
  // it is to, before anything waits: the session counts a swipe answer's Undo
  // by it (S5.6). An Undo that takes nothing tells of none.
  it("anUndoTellsOfTheWriteItTakesAtTheTap", async () => {
    const told: [string | null, string][] = [];
    const w = await world({ onUndo: (answerId, target) => { told.push([answerId, target]); } });
    expect(await w.flow.undo()).toEqual({ type: "nothing" });
    expect(told).toEqual([]);
    w.f.on("POST", answerOf(POLL), accepted(H, "answer", POLL));
    const undoing = gate(w.f, "DELETE", holdOf(H), cancelled(H, "answer", POLL));
    await w.flow.answer(show(sample(POLL)), "1", null, "swipe", A);
    const undone = w.flow.undo();
    expect(told, "told at the tap, while the DELETE is out").toEqual([[A, POLL]]);
    expect(await w.flow.undo(), "a second tap takes nothing").toEqual({ type: "nothing" });
    undoing.open();
    expect(await undone).toEqual({ type: "undone" });
    expect(told).toEqual([[A, POLL]]);
    // A write that is no answer has no answer id.
    w.f.on("POST", readOf(NOTICE), accepted(H2, "read", NOTICE));
    w.f.on("DELETE", holdOf(H2), cancelled(H2, "read", NOTICE));
    await w.flow.write({ type: "read" }, show(sample(NOTICE)));
    expect(await w.flow.undo()).toEqual({ type: "undone" });
    expect(told).toEqual([[A, POLL], [null, NOTICE]]);
  });
});
