// HeraAsFixedContractTests.swift, translated (W7, Task 3; the plan's decision
// 3): what the client does with the gateway as its dialog branch's review
// left it. hera's refusals of a Reply's and a No, then chat's text shown as
// they stand, the item read again after `item_changed`, a winner with no key,
// the command question for every tool, a dialog that expired, a chat that
// follows its item events, the same question drawn twice, the direct route's
// delivery lines, a hold dropped after it was applied, the outbox's messages
// of a chat that turns Positron, and an item back in its run with its escapes
// disabled. All 22 tests of the Swift file are here, each under its Swift
// name, with the Swift's inputs and its expected values (but for two parts of
// one, marked AS BUILT at the end of this head): the rule of each is
// held elsewhere under other names and with other values (flowText.test.ts,
// flowMessages.test.ts, the chat's modelRead.test.ts and modelSend.test.ts,
// the app's session.test.ts), and no test there holds the inputs and the
// values of one of these, so test/ledger/map.json has no entry for the file.
//
// The Swift's world is its fake gateway with a client, a store, an outbox
// and a flow over it, and chat models it makes by hand over those. Here it
// is one session of a pairing over a scripted hera (test/support/session.ts),
// the session being what wires this client's flow, outbox, drafts and cache;
// and a chat's model is made by hand over the session's parts (`modelOf`),
// as the Swift's is. An item the Swift takes from the manifest `dialog-basic`
// by id is the item of that id as that sample serves it; a moment is a
// number of milliseconds; and the Swift's item handed to a write is the
// version a screen's copies show of it.
//
// Where a test here differs from the Swift's, each for a rule of the web's:
// - The Swift's gateway is its fake, which follows hera: it refuses, holds,
//   settles and serves what became of a write by itself. The fake is not
//   ported (the design, 7.2), so each answer of hera's is scripted as the fake
//   gives it, with hera's code and hera's line (C11.1), and what a sync would
//   bring is built from the samples as the fake would write it and handed to
//   the session as the engine hands a change (`sync`), after the cache's
//   write of each snapshot. What the fake itself is held to, the order of
//   its own hold events among them, is the gateway's own tests'.
// - No store holds a chat's messages (the design, 7.3). What the Swift's
//   store holds of a chat, hera serves here as the chat's page, and what the
//   Swift hands a model from its store after a sync (`messagesChanged`) is
//   the messages the change itself brought (`bring`). A Swift line that
//   reads the store's messages has no counterpart.
// - The Swift's flow asks its store what its write removed from the outbox
//   as a chat turned Positron, at each change and as a call returns. Here
//   the session hands the flow what the cache's write removed, with the
//   change that brings the snapshot (`tells`): where the Swift's test writes
//   its store alone and has the flow hear of it later, the test here writes
//   the cache alone (`stores`) and hands the change in at that place.
// - The session begins a flush of the outbox itself at each change while
//   hera is heard, where the Swift's test calls its flow's: the one test
//   whose order that touches says how it keeps the Swift's.
// - What a message names is what the chat's list drew (7.7 point 2): a send
//   takes the tap of a record that committed the model's entries (`tapOn`).
// - John's own edit of the composer is `typed`, where the Swift sets
//   `draft`; and the drafts are a database, read once it has settled.
// - The controls of a chat's bottom that start a write, a chip and a
//   confirmation's Send among them, take nothing for SETTLE_MS after the
//   bottom moved (W3's D4), and Send waits as long after the model joined a
//   text to what the composer held (W3's W7): a test moves the clock on
//   before it taps one.
// - An item that holds a value this build does not know needs the pane
//   (C0.2), the name of a tool outside C1.2's three among them, which hera
//   serves as null and the Swift's fake by its name: the one test with such
//   a tool says so, and holds the Swift's values for the item as hera
//   serves it.
// - There is one origin, so a call that got no answer is one POST, which the
//   scripted hera counts, where the Swift fails two listeners and its fake
//   counts none.
// - After hera's 409 `item_changed` the flow reads the item again by its own
//   call, which a test scripts, where the Swift's flow is handed a closure.
//
// AS BUILT, PENDING THE PLAN'S TASK 20, and for no rule of the web's: two
// parts of one test, `aQueuedMessageOfAChatWithNoScreenWaitsInMemoryForItsComposer`.
// With no screen of a Positron chat open, what the flow keeps of John's
// words for the chat's next composer stays through a purge of Positron text
// in the build as it stands, where the Swift's flow lets go of it. No
// decision of John's makes that the web's rule: J40 is of the words half
// typed in an open composer while the page is hidden. J47 and the plan's
// decision 8 say this memory goes at a hidden page, at ten idle minutes and
// at every purge of Positron text, which is the Swift's rule, and Task 20
// builds it. Until then those two parts hold what the build does, marked so
// where they stand, with the Swift's values beside them: a product finding
// of this file's, reported with it.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7", the pane's record mark "\u23FA".
import { describe, expect, it } from "vitest";
import { DrawnList } from "../../../src/core/chat/drawn";
import type { ShownAtTap } from "../../../src/core/chat/drawn";
import { entryId } from "../../../src/core/chat/entries";
import { ChatModel } from "../../../src/core/chat/model";
import type { ChatView } from "../../../src/core/chat/model";
import { pinnedItems } from "../../../src/core/chat/pinned";
import { digestOfItem } from "../../../src/core/digest";
import type { AnswerBar } from "../../../src/core/item/answerBar";
import type { FlowResult } from "../../../src/core/item/answerFlow";
import { chatAction, replyAction } from "../../../src/core/item/escapeAction";
import { itemScreen } from "../../../src/core/item/itemScreen";
import type { SheetDraft } from "../../../src/core/item/sheetDraft";
import type { Strip } from "../../../src/core/item/strip";
import type { SyncChange } from "../../../src/core/net/sync";
import { SETTLE_MS } from "../../../src/core/settle";
import { DraftStore } from "../../../src/core/store/drafts";
import { MarksStore } from "../../../src/core/store/marks";
import { Outbox } from "../../../src/core/store/outbox";
import type { OutboxEntry } from "../../../src/core/store/outbox";
import { decodeEvent } from "../../../src/core/wire/events";
import type { ChatMessage, Delivery, Hold } from "../../../src/core/wire/events";
import { newUuid } from "../../../src/core/wire/ids";
import { withheldForm } from "../../../src/core/wire/item";
import type { Answer, Item, ItemOption, Receipt } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { formatWireTime } from "../../../src/core/wire/time";
import { messagesOf, rawMessagesOf, tapOf } from "../../support/chat";
import { settle } from "../../support/clock";
import { fixture } from "../../support/node";
import { itemEvent } from "../../support/pages";
import type { Answer as Scripted, SentRequest } from "../../support/scriptedFetch";
import { DEVICE, H, H2, accepted, bench, bodiesTo, bodyOf, cancelled, gate, hold, holdOf, live, page, readOf, sending, sentTo, show, until } from "../../support/session";
import type { Bench } from "../../support/session";

// The zone the Swift's suite shows its times in.
const ZONE = "America/Los_Angeles";

// The items of the manifest dialog-basic as a sync serves them, in the order
// of its events: each event's sample with the event's seq as its own and no
// context (Fixtures.manifestItems).
const DIALOGS: Item[] = (parseJson(fixture("dialog-basic")) as { events: { seq: number; item: string }[] }).events.map((entry) => {
  const event = decodeEvent(parseJson(JSON.stringify(itemEvent(entry.seq, entry.item, { context: null }))));
  if (event.payload.type !== "item") throw new Error("the sample " + entry.item + " did not read as an item");
  return event.payload.item;
});

// The item `id` of dialog-basic, with the keys of `overrides` in place of its own.
function dialog(id: string, overrides: Partial<Item> = {}): Item {
  const found = DIALOGS.find((one) => one.id === id);
  if (found === undefined) throw new Error("dialog-basic has no item " + id);
  return { ...structuredClone(found), ...overrides };
}

// The Swift suite's own names: the routine router card, ares-pipeline's; the
// risky permission dialog, ingest-worker-2's; their sessions and those
// sessions' chats; and nix-steward's session.
const POLL = "qna:2b3b5c56de32", PERMISSION = "qna:4e7a1c9b0d2f";
const STEWARD_SESSION = "5e6f7a8b-1794003600";
const PROSE_CHAT = "chat:0a1b2c3d-1794000000", DIALOG_CHAT = "chat:c3d4e5f6-1794010000";
// John's message of the prose chat that the direct route did not send, `held_unsent` with Send again.
const NOT_SENT_ONE = "5b6c7d8e-9f0a-4b1c-8d2e-3f4a5b6c7d8e";
const CHANGED = "Item changed: look again.";

// The lines the cases name more than once.
const REPLIED = "Replied \u00B7 ares-pipeline \u00B7 Undo", NO_THEN_CHAT = "No, then chat \u00B7 ingest-worker-2 \u00B7 Undo";
const ON_IPHONE = "Already answered on iPhone.", ASKS_COMMAND = "Send as a command?", NOT_SENT = "Not sent \u00B7 Send";
const IN_THE_PANE = "Answer in the pane.", QUEUED = "Queued: sends when hera answers", NEEDS_PANE = "Needs the pane for now";
const TO_PIPELINE = "Message to ares-pipeline \u00B7 Undo", UNCERTAIN = "Uncertain: check the session";
// How long a test that makes several worlds may take: each world is a
// session of its own over a database of its own, and the test signs some
// dozens of requests in all, beside whatever else the machine runs.
const SEVERAL_WORLDS_MS = 60_000;
// Two hold ids more.
const H3 = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", H4 = "9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a";

// The paths of the calls of the item `id`.
const replyOf = (id: string): string => "/v1/items/" + id + "/reply";
const chatOf = (id: string): string => "/v1/items/" + id + "/chat";
const answerOf = (id: string): string => "/v1/items/" + id + "/answer";
const wholeOf = (id: string): string => "/v1/items/" + id;
// The path of a chat's messages, read and sent, and of a Send again under the message `messageId`.
const messagesPath = (chatId: string): string => "/v1/chats/" + chatId + "/messages";
const resendOf = (chatId: string, messageId: string): string => messagesPath(chatId) + "/" + messageId + "/resend";

// `of` as the item of the session `sessionId`.
const ofSession = (of: Item, sessionId: string): Item => ({ ...of, asker: { ...of.asker, session_id: sessionId } });

// `of` as hera serves it whole, with the digest that goes with it (the Swift's `emit`).
async function served(of: Item): Promise<{ item: Item }> {
  const digest = await digestOfItem(of);
  if (digest === null) throw new Error("the item " + of.id + " has no digest");
  return { item: { ...of, display_digest: digest } };
}

// hera's refusal of `status`, with C0.6's body for `code` and `reason`, and `args` where it names any.
function refuses(status: number, code: string, reason: string, args: Record<string, unknown> = {}): Scripted {
  return { status, json: { error: { code, reason, args, retry_after_s: null } } };
}

// hera's 409 for an item a held Chat or a Reply of this device's holds (C3.1):
// the winner beside it, with the key `key`, null for none, and its line.
function taken(line: string, key: string | null = null): Scripted {
  return { status: 409, json: { error: { code: "already_answered", reason: line, args: { key, positron: false, default: null }, retry_after_s: null },
    winner: { by: "app", device_id: DEVICE, via: null, choice: key, at: "2026-11-07T22:20:05.000Z" } } };
}

// hera's 202 for a Reply or a held Chat (C3.3), as it answers each request:
// the hold `holdId` of `op` on `target`, due 3 s after the request, under the
// message id the request carried, with the held receipt whose line is `line`,
// and the keys of `over` in place of those. A held Chat's names its chat.
function takes(b: Bench, op: "reply" | "chat", target: string, holdId: string, line: string, over: Record<string, unknown> = {}): (request: SentRequest) => Scripted {
  return (request) => ({ status: 202, json: { hold_id: holdId, due_at: formatWireTime(b.clock.now() + 3000), op, target, answer_id: null,
    message_id: bodyOf(request).message_id, replayed: false, receipt: { state: "held", code: null, text: line, at: formatWireTime(b.clock.now()) }, ...over } });
}

// The seq of the last event each world's hera has written: dialog-basic's head, then one more for each snapshot a sync brings.
const heads = new WeakMap<Bench, number>();

// The cache's write of `snapshot` as the next event of hera's log, as the
// engine writes it, the session told nothing of it yet: as between a sync's
// write and the page hearing of it (the Swift's `turnsInTheStoreAlone`). The
// event's item has the event's seq, and the digest that goes with what it
// shows, where it shows its text (the Swift's `emit`). It gives the snapshot
// back as the log holds it.
async function stores(b: Bench, snapshot: Item): Promise<Item> {
  const seq = (heads.get(b) ?? 1011) + 1;
  heads.set(b, seq);
  const event = { ...snapshot, seq, display_digest: (await digestOfItem(snapshot)) ?? snapshot.display_digest };
  await b.cache.applyEvent(seq, { item: event }, await b.cache.stand());
  return event;
}

// The session handed the change that brings `written`, snapshots the cache
// has taken, served at the clock's time, with the keys of `over` in place of
// the change's own: the flow is shown the items it watches and the holds,
// and is handed what the cache's writes took out of the outbox.
async function tells(b: Bench, written: Item[], over: Partial<SyncChange> = {}): Promise<void> {
  await b.session.changed(page(written, { serverTime: formatWireTime(b.clock.now()), ...over }));
  await settle();
}

// One sync of what hera's log gained since the last: each of `snapshots`
// written to the cache, then the change that brings them handed to the
// session (the Swift's `sync`: the store's write, then the flow told as
// `InboxApp` tells it). It gives the snapshots back as the log holds them.
async function sync(b: Bench, snapshots: Item[] = [], over: Partial<SyncChange> = {}): Promise<Item[]> {
  const written: Item[] = [];
  for (const snapshot of snapshots) written.push(await stores(b, snapshot));
  await tells(b, written, over);
  return written;
}

// The Swift's `world()` after its first `sync`: a session in the Swift's
// zone, the page visible and hera heard, with dialog-basic synced.
async function world(): Promise<Bench> {
  const b = await bench({ timeZone: ZONE });
  await live(b);
  for (const one of DIALOGS) await b.cache.applyEvent(one.seq, { item: one }, await b.cache.stand());
  await b.session.changed(page(DIALOGS));
  await settle();
  return b;
}

// The item `id` as the session holds it, which the test needs there (the Swift's `item`).
function held(b: Bench, id: string): Item {
  const found = b.session.stored(id);
  if (found === null) throw new Error("the session holds no item " + id);
  return found;
}

// The draft the flow keeps for `id`, and the one the test needs there.
const draftOf = (b: Bench, id: string): SheetDraft | null => b.session.flow.sheetDrafts.get().get(id) ?? null;
function keptDraft(b: Bench, id: string): SheetDraft {
  const kept = draftOf(b, id);
  if (kept === null) throw new Error("no draft is kept for " + id);
  return kept;
}

// What the store of drafts keeps under `id`, once every write on its way has landed.
async function storedDraft(b: Bench, id: string): Promise<string | null> {
  await settle();
  return new DraftStore(b.db).get(id);
}

const refusedWith = (line: string): FlowResult => ({ type: "refused", line });
const isHeld = (result: FlowResult): boolean => result.type === "held";

// What a chat's model shows.
const view = (of: ChatModel): ChatView => of.view.get();

// The tap of a list that drew what `of` shows now; null for a chat that is not listed.
function tapOn(of: ChatModel): ShownAtTap | null {
  const drawn = new DrawnList();
  drawn.commit(view(of).entries, view(of).listed);
  return drawn.takeAtTap();
}

// The count of the GETs of the item `id` whole that hera was sent.
const reads = (b: Bench, id: string): number => sentTo(b.f, "GET", wholeOf(id)).length;

// A model of `chat` made over the world's parts, as the Swift makes each of
// its own over its world's client, store, flow and outbox: the session's
// flow, its snapshots, its read of an item whole and its marks, and stores
// over the session's database. `mayShow` says whether the page may show
// Positron text, as the Swift's `mayShowPositronText`. Hera is heard, as the
// Swift's connection always is, so a send goes at once. The session keeps no
// such model: a test hands it its chat's changes itself (`bring`), as the
// Swift's does, in the order the Swift's does.
function modelOf(b: Bench, of: Item, mayShow: () => boolean = () => true): ChatModel {
  return new ChatModel(of, { flow: b.session.flow, outbox: new Outbox(b.db, DEVICE), drafts: new DraftStore(b.db), marks: new MarksStore(b.db, b.clock.now),
    stored: (id) => b.session.stored(id), whole: (id) => b.session.whole(id), marksOf: (id) => b.session.marksOf(id), offline: () => false,
    offlineLine: () => b.session.offlineLine(), mayShowPositronText: mayShow, now: b.clock.now, timeZone: ZONE, setTimeout: b.clock.setTimeout,
    clearTimeout: b.clock.clearTimeout });
}

// hera serves `listed` as the page of the chat `id`'s messages from now on.
function lists(b: Bench, id: string, listed: unknown[]): void {
  b.f.on("GET", messagesPath(id), { status: 200, json: { messages: listed, more: false } });
}

// The chat `id`'s model over the world, loaded (the Swift's `chat`): hera
// serves `listed` as the page of its messages, the sample's own of that chat
// unless given, which are what dialog-basic's log holds of it.
async function chat(b: Bench, id: string, listed: unknown[] = rawMessagesOf(id)): Promise<ChatModel> {
  lists(b, id, listed);
  const model = modelOf(b, held(b, id));
  await model.load();
  return model;
}

// Syncs `snapshots`, with `messages` the messages the log gained, and hands
// `model` its chat's part of the change, as the session hands one to a chat
// a screen shows (the Swift's `bring`: its sync, then `messagesChanged`).
async function bring(b: Bench, model: ChatModel, snapshots: Item[] = [], messages: ChatMessage[] = [], over: Partial<SyncChange> = {}): Promise<void> {
  await sync(b, snapshots, { messages, ...over });
  model.changed({ messages, resynced: false, unread: false });
  await settle();
}

// A change that brings a chat nothing of its own.
const NOTHING = { messages: [], resynced: false, unread: false };

// An agent's message of the chat `chatId`, the gateway's own (the Swift fake's `agentsMessage`): its id `m-` and its seq, made at `atMs`.
function agents(chatId: string, seq: number, atMs: number, text: string, format: string, ask: string | null): ChatMessage {
  return { chat_id: chatId, message_id: "m-" + String(seq), seq, rev: 1, from: "agent", via: null, device_id: null, at: formatWireTime(atMs), text, format, ask,
    binding: null, divider: null, after_other_input: false, delivery: null, withheld: false };
}

// The message `id` among what `of` lists, or null; and the text of each message it lists (the Swift's `message` and `texts`).
function listedMessage(of: ChatModel, id: string): ChatMessage | null {
  for (const entry of view(of).entries) if (entry.type === "message" && entry.message.message_id === id) return entry.message;
  return null;
}
const texts = (of: ChatModel): (string | null)[] => view(of).entries.flatMap((entry) => (entry.type === "message" ? [entry.message.text] : []));

// The bottom's controls have waited their time (D4).
const settled = (b: Bench): Promise<void> => b.clock.advance(SETTLE_MS);

// hera's rule for a text bound for a session's composer (C3.3, C3.4; hera's
// `looks_like_command`): one whose first character that is not blank is `!`
// or `/` is asked about first, 422 `confirm_command`, and is taken, with
// `taken`, once the body says John confirmed it.
function asksFirst(taken: (request: SentRequest) => Scripted): (request: SentRequest) => Scripted {
  return (request) => {
    const body = bodyOf(request);
    const asks = typeof body.text === "string" && /^\s*[!/]/.test(body.text) && body.as_command !== true;
    return asks ? refuses(422, "confirm_command", ASKS_COMMAND) : taken(request);
  };
}

// The answer hera keeps on an item whose Reply or held Chat of this device
// it took (the Swift fake's `holdText`): under the message id `messageId`,
// by the path `path`, its choice the row's number, with `text`, given at
// `atMs`, held no longer, with `receipt`.
function textAnswer(messageId: string, path: "text" | "chat", choice: string, text: string | null, atMs: number, receipt: Receipt): Answer {
  return { answer_id: messageId, by: "app", device_id: DEVICE, via: null, path, choice, condition: null, text, given_at: formatWireTime(atMs), hold_id: null,
    due_at: null, receipt, decision: null };
}

// The bar of `of`'s screen as the Swift's `ItemScreen.make` draws it: the item shown as its own version, now, at the standard size, with the session's marks.
function barOf(b: Bench, of: Item): AnswerBar {
  return itemScreen({ item: of, shownVersion: of, nowMs: b.clock.now(), timeZone: ZONE, size: "standard", local: b.session.local.get() }).bar;
}

// John's message of the chat `chatId` under `id`, as hera lists it (the Swift fake's `johnsMessage`): from the app, of this device, made at `atMs`.
function johns(chatId: string, id: string, seq: number, atMs: number, text: string, of: Delivery, rev: number = 1): ChatMessage {
  return { chat_id: chatId, message_id: id, seq, rev, from: "john", via: "app", device_id: DEVICE, at: formatWireTime(atMs), text, format: "plain", ask: null,
    binding: null, divider: null, after_other_input: false, delivery: of, withheld: false };
}

// A delivery in `state`, with `line` under it, and the keys of `over` in place of its own.
function delivery(state: string, line: string | null, over: Partial<Delivery> = {}): Delivery {
  return { state, wait: null, line, hold_id: null, due_at: null, saved_at: null, sent_at: null, replied_at: null, resend: false, ...over };
}

// hera's 202 for a message to the chat `chatId` or for a Send again in it,
// as it answers each request: the hold `holdId` of `op`, due 3 s after the
// request, under the id the request carried.
function takesMessage(b: Bench, chatId: string, holdId: string, op: "message" | "resend" = "message"): (request: SentRequest) => Scripted {
  return (request) => accepted(holdId, op, chatId, { due_at: formatWireTime(b.clock.now() + 3000), message_id: bodyOf(request).message_id ?? bodyOf(request).resend_id });
}

// The events of the hold `id` of `op` on `target` that hera dropped after it
// applied it, a held Chat having begun on the session meanwhile, in hera's
// order (C2.3): `held`, `applied`, then `dropped` with hera's reason.
function appliedThenDropped(b: Bench, id: string, op: string, target: string): Hold[] {
  const reason = { code: "not_sent", text: "Not sent", at: formatWireTime(b.clock.now()) };
  return [hold(id, op, target, "held"), hold(id, op, target, "applied"), hold(id, op, target, "dropped", { reason })];
}

// The strip of an outcome or a refusal: `text` on `target` for 2 s from the world's now, with no Undo.
function outcome(b: Bench, text: string, target: string): Strip {
  return { text, undoable: false, tone: "neutral", target, untilMs: b.clock.now() + 2000, holdId: null };
}

// What this device's outbox holds; and the POSTs of a message that hera was sent for the chat `chatId` (the Swift's `messagePosts`).
const outboxOf = (b: Bench): Promise<OutboxEntry[]> => new Outbox(b.db, DEVICE).all();
const messagePosts = (b: Bench, chatId: string): SentRequest[] => sentTo(b.f, "POST", messagesPath(chatId));

// Keeps `text` in the outbox as a message to `to`, given now with a hold of
// 3 s, on a list that drew no message, as the chat's model keeps one while
// hera cannot be reached, from the snapshot `to` it holds (the Swift's
// `queue`). It gives the message's id.
async function queue(b: Bench, text: string, to: Item): Promise<string> {
  const id = newUuid();
  await new Outbox(b.db, DEVICE).enqueueMessage(to, { messageId: id, text, givenAt: formatWireTime(b.clock.now()), holdMs: 3000, tap: tapOf([]), tried: false });
  return id;
}

// The prose chat as hera's catalog now lists its session, a Positron one's
// chat or a personal one's again, one `rev` on from what the session holds
// (the Swift fake's `catalogLists`): hera serves the chat whole with its
// text from now on, and this gives the snapshot of its item event, withheld
// for a Positron chat (C1.6), for a sync to bring.
async function listedAs(b: Bench, positron: boolean): Promise<Item> {
  const whole: Item = { ...dialog(PROSE_CHAT), positron, rev: held(b, PROSE_CHAT).rev + 1 };
  b.f.on("GET", wholeOf(PROSE_CHAT), { status: 200, json: await served(whole) });
  return positron ? withheldForm(whole) : whole;
}

describe("HeraAsFixedContractTests.swift", () => {
  // (a) hera's refusals of a text, shown as they stand

  // F2(a): hera's 422 `placeholder_text`, `use_answer_bar` and
  // `confirm_control` on a Reply or a No, then chat show hera's line as it
  // stands, on the sheet's draft and for 2 s on the strip, and keep the text
  // under its id; a `confirm_control` asks nothing, since neither call can
  // confirm a control. The cards are the steward's own session's, whose
  // grammar hera holds a text to; hera's refusal of each text is scripted.
  it("herasRefusalOfATextShowsAsItStandsAndKeepsTheText", async () => {
    const b = await world(), flow = b.session.flow;
    await sync(b, [ofSession(dialog(POLL), STEWARD_SESSION), ofSession(dialog(PERMISSION), STEWARD_SESSION)]);
    expect([held(b, POLL).asker.session_id, held(b, PERMISSION).asker.session_id]).toEqual([STEWARD_SESSION, STEWARD_SESSION]);
    const placeholder = "That is the field's own placeholder: word it differently.";
    const pause = "pause nix-steward: it stops nudging and offering", drop = "drop pi from the topic and orphan its items";
    const rows: [text: string, hera: Scripted, line: string][] = [
      ["Type something.", refuses(422, "placeholder_text", placeholder), placeholder],
      ["nix-4 a", refuses(422, "use_answer_bar", "Use the answer bar."), "Use the answer bar."],
      ["pause", refuses(422, "confirm_control", "Confirm: " + pause + ".", { control: "pause", effect: pause }), "Confirm: pause nix-steward: it stops nudging and offering."],
    ];
    for (const [text, hera, line] of rows) {
      b.f.on("POST", replyOf(POLL), hera);
      expect(await flow.reply(show(held(b, POLL)), text), text).toEqual(refusedWith(line));
      const draft = keptDraft(b, POLL);
      expect([draft.text, draft.line, draft.form], text).toEqual([text, line, "reply"]);
      expect(bodiesTo(b.f, replyOf(POLL)).at(-1)?.message_id, text).toBe(draft.messageId);
      expect([flow.strip.get()?.text, flow.strip.get()?.undoable, sending(b)], text).toEqual([line, false, []]);
      expect(await storedDraft(b, POLL), text).toBe(text);
    }
    const chatRows: [text: string, hera: Scripted, line: string][] = [
      ["and tell Claude what to do differently", refuses(422, "placeholder_text", placeholder), placeholder],
      ["drop pi", refuses(422, "confirm_control", "Confirm: " + drop + ".", { control: "drop", effect: drop }), "Confirm: drop pi from the topic and orphan its items."],
      ["digest", refuses(422, "use_answer_bar", "Use the answer bar."), "Use the answer bar."],
    ];
    for (const [text, hera, line] of chatRows) {
      b.f.on("POST", chatOf(PERMISSION), hera);
      const chat = await flow.heldChat(show(held(b, PERMISSION)), text, false);
      expect(chat, text).toEqual({ result: refusedWith(line), chatId: null, asksCommand: false });
      const draft = keptDraft(b, PERMISSION);
      expect([draft.text, draft.line, draft.form], text).toEqual([text, line, "noThenChat"]);
      expect(flow.strip.get()?.text, text).toBe(line);
    }
    expect([held(b, POLL).state, sentTo(b.f, "POST", replyOf(POLL)).length]).toEqual(["open", 3]);
  });

  // (b) item_changed reads the item again

  // F2(b): 409 `item_changed` on a Reply reads the item again, as after a
  // digest that no longer matches, and keeps the text: where the item did
  // change, the sheet's item is the new version, which the next Send goes
  // against; where only the router's row could not be read, the same item
  // goes again under the same id.
  it("itemChangedReadsTheItemAgainAndKeepsTheText", async () => {
    const b = await world(), flow = b.session.flow;
    const read = held(b, POLL);
    // hera's copy moves on: the question's wording changes, and its digest with it. No sync has brought it.
    const moved = await served({ ...read, ask: "Write the migration for both files?" });
    b.f.on("POST", replyOf(POLL), refuses(409, "item_changed", CHANGED));
    b.f.on("GET", wholeOf(POLL), { status: 200, json: moved });
    expect([reads(b, POLL), flow.sheetItem(read)]).toEqual([0, read]);
    expect(await flow.reply(show(read), "Both, one migration.")).toEqual(refusedWith(CHANGED));
    expect(reads(b, POLL)).toBe(1);
    const draft = keptDraft(b, POLL);
    expect([draft.text, draft.line]).toEqual(["Both, one migration.", CHANGED]);
    const now = flow.sheetItem(read);
    expect([now.ask, await digestOfItem(now) !== await digestOfItem(read), now.display_digest !== read.display_digest]).toEqual(["Write the migration for both files?", true, true]);
    // The copy read again stands only against an item no newer than itself: a snapshot that came since wins (FR4).
    const newer = { ...now, rev: now.rev + 1 };
    expect([flow.sheetItem(newer), flow.sheetItem(read)]).toEqual([newer, now]);
    b.f.on("POST", replyOf(POLL), takes(b, "reply", POLL, H, REPLIED));
    expect(isHeld(await flow.reply(show(now), "Both, one migration."))).toBe(true);
    expect(bodiesTo(b.f, replyOf(POLL)).map((body) => body.display_digest)).toEqual([await digestOfItem(read), await digestOfItem(now)]);
    expect(draftOf(b, POLL)).toBeNull();
    // hera took the write: the copy read again goes with the draft, and the sheet's item is the one it is given.
    expect(flow.sheetItem(read)).toBe(read);

    // The router's row of the dialog cannot be read: hera's 409, and the item hera serves is the same.
    const v = await world(), other = v.session.flow;
    const asked = held(v, PERMISSION);
    v.f.on("POST", chatOf(PERMISSION), refuses(409, "item_changed", CHANGED));
    v.f.on("GET", wholeOf(PERMISSION), { status: 200, json: await served(asked) });
    const refused = await other.heldChat(show(asked), "Skip the slow ones.", false);
    expect(refused).toEqual({ result: refusedWith(CHANGED), chatId: null, asksCommand: false });
    const kept = keptDraft(v, PERMISSION);
    expect([kept.text, kept.line]).toEqual(["Skip the slow ones.", CHANGED]);
    expect(reads(v, PERMISSION)).toBe(1);
    expect(await digestOfItem(other.sheetItem(asked))).toBe(await digestOfItem(asked));
    // The row marks its No again: hera takes the same text under the same id.
    v.f.on("POST", chatOf(PERMISSION), takes(v, "chat", PERMISSION, H, NO_THEN_CHAT, { chat_id: DIALOG_CHAT }));
    const taken = await other.heldChat(show(other.sheetItem(asked)), "Skip the slow ones.", false);
    expect([isHeld(taken.result), taken.chatId]).toEqual([true, DIALOG_CHAT]);
    const ids = bodiesTo(v.f, chatOf(PERMISSION)).map((body) => body.message_id);
    expect([ids.length, ids[0] === ids[1], ids[0]], "the refusal bound nothing").toEqual([2, true, kept.messageId]);
  }, SEVERAL_WORLDS_MS);

  // F2(b): a Positron item's copy read again is held in memory only, and
  // goes at the purge with its draft; a copy that comes back withheld is not
  // kept; and an item read again as Positron's turns the draft it has into a
  // Positron item's (round FR, FR4). The item hera serves after its 409 is
  // scripted where the Swift hands its flow a closure.
  it("aPositronItemReadAgainGoesAtThePurge", async () => {
    const positron = "qna:7d0e4b1c9a2f";
    const text = JSON.parse(fixture("positron-text")) as { title: string; ask: string; context: string | null; options: ItemOption[] };
    // The Positron card as `GET /v1/items/{id}` returns it (C1.6): with the text set of the sample `positron-text` (the Swift's `withText(from:)`).
    const withText = (of: Item): Item => ({ ...of, withheld: false, ask: text.ask, context: text.context, options: text.options, asker: { ...of.asker, title: text.title } });
    const b = await world(), flow = b.session.flow;
    const shown = withText(held(b, positron));
    b.f.on("POST", replyOf(positron), refuses(409, "item_changed", CHANGED));
    b.f.on("GET", wholeOf(positron), { status: 200, json: { item: shown } });
    expect(await flow.reply(show(shown), "Retry it once.")).toEqual(refusedWith(CHANGED));
    expect([draftOf(b, positron)?.positron, flow.sheetItem(held(b, positron)).withheld]).toEqual([true, false]);
    flow.forgetPositronDrafts();
    expect([draftOf(b, positron), flow.sheetItem(held(b, positron)).withheld]).toEqual([null, true]);
    expect(await storedDraft(b, positron)).toBeNull();

    // A copy that comes back withheld could not be answered, and is not kept: the sheet stays on the item it has.
    const v = await world();
    v.f.on("POST", replyOf(positron), refuses(409, "item_changed", CHANGED));
    v.f.on("GET", wholeOf(positron), { status: 200, json: { item: withheldForm({ ...shown, rev: shown.rev + 1 }) } });
    expect(await v.session.flow.reply(show(shown), "Retry it once.")).toEqual(refusedWith(CHANGED));
    expect(reads(v, positron)).toBe(1);
    expect([v.session.flow.sheetItem(shown), draftOf(v, positron)?.text]).toEqual([shown, "Retry it once."]);

    // An item read again as Positron's turns the draft typed while it was personal: in memory only from then on,
    // the store's copy gone, and gone itself at the purge with the copy read.
    const t = await world(), other = t.session.flow;
    const personal = held(t, POLL), turned: Item = { ...personal, positron: true, rev: personal.rev + 1 };
    t.f.on("POST", replyOf(POLL), refuses(409, "item_changed", CHANGED));
    t.f.on("GET", wholeOf(POLL), { status: 200, json: { item: turned } });
    expect(await other.reply(show(personal), "Both.")).toEqual(refusedWith(CHANGED));
    expect([draftOf(t, POLL)?.text, draftOf(t, POLL)?.positron]).toEqual(["Both.", true]);
    expect([await storedDraft(t, POLL), other.sheetItem(personal)]).toEqual([null, turned]);
    other.forgetPositronDrafts();
    expect([draftOf(t, POLL), other.sheetItem(personal)]).toEqual([null, personal]);
  }, SEVERAL_WORLDS_MS);

  // (c), (i) a winner's line

  // F2(c): a winner with a null `choice`, a Chat on a menu or a Reply, draws
  // hera's line, which names no key. A Chat about this was placed on the poll
  // by a call this page's flow did not make, and no sync has told of it:
  // hera's 409 names the winner.
  it("aWinnerWithNoChoiceDrawsItsLineWithNoKey", async () => {
    const b = await world(), flow = b.session.flow;
    b.f.on("POST", replyOf(POLL), taken(ON_IPHONE));
    b.f.on("POST", answerOf(POLL), taken(ON_IPHONE));
    // The device has not heard of the Chat yet: its Reply goes, and hera names the winner.
    expect(await flow.reply(show(held(b, POLL)), "Both.")).toEqual(refusedWith(ON_IPHONE));
    expect([draftOf(b, POLL)?.line, draftOf(b, POLL)?.text]).toEqual([ON_IPHONE, "Both."]);
    const answer = await flow.answer(show(held(b, POLL)), "1", null, "screen");
    expect([answer, flow.strip.get()?.text]).toEqual([refusedWith(ON_IPHONE), ON_IPHONE]);
    expect([sentTo(b.f, "POST", replyOf(POLL)).length, sentTo(b.f, "POST", answerOf(POLL)).length]).toEqual([1, 1]);
  });

  // F2(i): Send again's 409 `already_answered`, while a held Chat on an item
  // of the chat's session is under way, shows the winner's line under the
  // composer, and so does a message's. The held Chat is hera's to know of:
  // its 409 is scripted, with the winner it names.
  it("sendAgainRefusedForAHeldChatShowsTheWinnersLine", async () => {
    const b = await world();
    const model = await chat(b, PROSE_CHAT);
    b.f.on("POST", resendOf(PROSE_CHAT, NOT_SENT_ONE), taken(ON_IPHONE));
    b.f.on("POST", messagesPath(PROSE_CHAT), taken(ON_IPHONE));
    await model.resend(NOT_SENT_ONE, tapOn(model));
    expect([view(model).line, b.session.flow.strip.get()]).toEqual([ON_IPHONE, null]);
    expect(listedMessage(model, NOT_SENT_ONE)?.delivery?.resend).toBe(true);
    model.typed("Append speed, then.");
    await model.send(tapOn(model));
    expect([view(model).line, view(model).draft, view(model).prompt]).toEqual([ON_IPHONE, "Append speed, then.", null]);
    expect([sentTo(b.f, "POST", resendOf(PROSE_CHAT, NOT_SENT_ONE)).length, sentTo(b.f, "POST", messagesPath(PROSE_CHAT)).length]).toEqual([1, 1]);

    // A No, then chat with its text holds the dialog: the winner's line names its No.
    const v = await world();
    const dialogs = await chat(v, DIALOG_CHAT);
    v.f.on("POST", messagesPath(DIALOG_CHAT), taken("Already answered on iPhone: 3.", "3"));
    dialogs.typed("And the slow ones?");
    await dialogs.send(tapOn(dialogs));
    expect(view(dialogs).line).toBe("Already answered on iPhone: 3.");
  }, SEVERAL_WORLDS_MS);

  // (d) the command question, for every tool

  // F2(d): text whose first non-blank character is `!` or `/` is asked about
  // whatever the session's tool, hera's rule, in a No, then chat's sheet and
  // in a chat's composer alike, and goes with `as_command` only once John
  // says so; the device gates nothing by the tool itself.
  //
  // The Swift's three tools are `codex`, `pi` and `aider`, the last a tool
  // hera does not know by name, which its fake serves by that name. hera
  // serves no such name: a tool outside C1.2's three is served as null
  // (`shape/common.py` of the gateway, by the coordinator's ruling, since the
  // app sends an item with a value it does not know to the pane), and hera
  // gates its command all the same (C3.4). So the third case here is such a
  // session's items as hera serves them, with no tool, and holds the Swift's
  // values. The name itself on the wire is another matter, and the test's
  // last part states it as built: an item that holds a value this build does
  // not know needs the pane and is never guessed at (C0.2; wire/item.ts's
  // `hasUnknownValues` judges `asker.tool`, where the Swift's reads ten
  // fields and not the tool), so the device refuses at the tap with its own
  // line, keeps the text, and asks hera nothing.
  it("aCommandIsAskedAboutWhateverTheSessionsTool", async () => {
    const withTool = (of: Item, tool: string | null): Item => ({ ...of, asker: { ...of.asker, tool } });
    for (const tool of ["codex", "pi", null]) {
      const b = await world(), flow = b.session.flow, named = String(tool);
      await sync(b, [withTool(dialog(PERMISSION), tool), withTool(dialog(PROSE_CHAT), tool)]);
      expect([held(b, PERMISSION).asker.tool, held(b, PROSE_CHAT).asker.tool]).toEqual([tool, tool]);
      b.f.on("POST", chatOf(PERMISSION), asksFirst(takes(b, "chat", PERMISSION, H, NO_THEN_CHAT, { chat_id: DIALOG_CHAT })));
      const asked = await flow.heldChat(show(held(b, PERMISSION)), " /compact", false);
      expect(asked, named).toEqual({ result: refusedWith(ASKS_COMMAND), chatId: null, asksCommand: true });
      expect(flow.strip.get()?.text).toBe(NOT_SENT);
      const heldChat = await flow.heldChat(show(held(b, PERMISSION)), " /compact", true);
      expect(isHeld(heldChat.result), named).toBe(true);
      expect(bodiesTo(b.f, chatOf(PERMISSION)).map((body) => body.as_command)).toEqual([false, true]);

      const model = await chat(b, PROSE_CHAT);
      b.f.on("POST", messagesPath(PROSE_CHAT), asksFirst(() => accepted(H2, "message", PROSE_CHAT)));
      model.typed("!ls");
      await model.send(tapOn(model));
      expect([view(model).prompt, view(model).draft], named).toEqual([{ type: "command" }, "!ls"]);
      await settled(b);
      await model.confirmPrompt();
      expect([view(model).prompt, view(model).draft, view(model).line]).toEqual([null, "", null]);
      expect(bodiesTo(b.f, messagesPath(PROSE_CHAT)).map((body) => body.as_command)).toEqual([false, true]);
    }

    // The name of a tool C1.2 does not list, were it served: the item needs the pane, and nothing of it is sent.
    const b = await world(), flow = b.session.flow;
    await sync(b, [withTool(dialog(PERMISSION), "aider"), withTool(dialog(PROSE_CHAT), "aider")]);
    expect([held(b, PERMISSION).asker.tool, held(b, PROSE_CHAT).asker.tool]).toEqual(["aider", "aider"]);
    const refused = await flow.heldChat(show(held(b, PERMISSION)), " /compact", false);
    expect(refused).toEqual({ result: refusedWith(IN_THE_PANE), chatId: null, asksCommand: false });
    expect(draftOf(b, PERMISSION)?.text).toBe(" /compact");
    const model = await chat(b, PROSE_CHAT);
    expect(view(model).bottom).toEqual({ type: "needsPane", reason: IN_THE_PANE });
    model.typed("!ls");
    await model.send(tapOn(model));
    expect([view(model).prompt, view(model).draft, view(model).line]).toEqual([null, "!ls", IN_THE_PANE]);
    expect(b.f.requests.filter((request) => request.method === "POST" && request.path !== "/v1/presence")).toEqual([]);
  }, SEVERAL_WORLDS_MS);

  // (e) a dialog that expired

  // F2(e): a write that ends `refused`, `not_sent`, while its item closes
  // `Question gone`, puts John's text back in the sheet as after any refused
  // receipt, under a new id; the strip says hera's `Not sent`, and the item
  // hera's `Question gone`, with Next. The Swift's fake is told that the
  // dialog's own timer ends the write; here the sync after the hold brings
  // what hera writes then (C8.8): the hold applied, and the item closed
  // `resolved_elsewhere`, John's text left on its answer.
  it("anExpiredDialogPutsTheTextBackAndSaysWhatHeraSays", async () => {
    const b = await world(), flow = b.session.flow, said = "Run only the fast tests.";
    b.f.on("POST", chatOf(PERMISSION), takes(b, "chat", PERMISSION, H, NO_THEN_CHAT, { chat_id: DIALOG_CHAT }));
    const tapped = b.clock.now();
    const heldChat = await flow.heldChat(show(held(b, PERMISSION)), said, false);
    expect([isHeld(heldChat.result), sending(b)]).toEqual([true, [PERMISSION]]);
    const sent = String(bodiesTo(b.f, chatOf(PERMISSION)).at(-1)?.message_id);
    await b.clock.advance(3000);
    const at = formatWireTime(b.clock.now());
    const expired = dialog(PERMISSION, { rev: 4, state: "resolved_elsewhere", stream: null, reason: { code: "question_gone", text: "Question gone", at },
      answer: textAnswer(sent, "chat", "3", said, tapped, { state: "refused", code: "not_sent", text: "Not sent", at }) });
    await sync(b, [expired], { holds: [hold(H, "chat", PERMISSION, "applied")] });
    expect([sending(b), flow.strip.get()?.text, flow.strip.get()?.undoable]).toEqual([[], "Not sent", false]);
    const back = keptDraft(b, PERMISSION);
    expect([back.text, back.line, back.messageId !== sent]).toEqual([said, "Not sent", true]);
    expect(await storedDraft(b, PERMISSION)).toBe(said);
    const gone = held(b, PERMISSION);
    expect([gone.state, gone.stream, gone.reason?.text]).toEqual(["resolved_elsewhere", null, "Question gone"]);
    expect(barOf(b, gone)).toEqual({ type: "resolved", line: "Question gone" });
    // After a reload the text is put back from the item's own answer, once: the flow looks, and the draft is there once it has.
    const later = await world();
    expect(later.session.flow.sheetDraft(gone, "noThenChat")).toBeNull();
    await settle();
    expect(later.session.flow.sheetDraft(gone, "noThenChat")?.text).toBe(said);
    // The session's chat takes his messages again, and nothing of the dialog's is in it.
    const model = await chat(b, DIALOG_CHAT);
    expect(texts(model)).not.toContain(said);
    b.f.on("POST", messagesPath(DIALOG_CHAT), accepted(H2, "message", DIALOG_CHAT));
    model.typed("Then skip the slow ones.");
    await model.send(tapOn(model));
    expect([view(model).line, view(model).draft]).toEqual([null, ""]);
  }, SEVERAL_WORLDS_MS);

  // (f) a chat follows its item events

  // F2(f): a chat's route, asker and escapes are those of its newest item
  // event, never the first snapshot's: a chat that had no text path takes
  // text once hera says the direct route carries it, under the session's new
  // title. The second item event is what hera writes once its catalog lists
  // the session (CC-9; the Swift fake's `catalogLists`).
  it("aChatTakesItsRouteAndItsAskerFromItemEvents", async () => {
    const b = await world();
    const session = "9f8e7d6c-1794030000", chatId = "chat:9f8e7d6c-1794030000", prose = dialog(PROSE_CHAT);
    const made: Item = { ...prose, id: chatId, asker: { ...prose.asker, session_id: session, title: "scratch" },
      chat: { ...prose.chat!, session_id: session, route: "pane" },
      escapes: { ...prose.escapes, chat: { enabled: false, via: null, reason: "Needs the pane for now" } }, marks: { ...prose.marks, needs_pane: "Answer in the pane" } };
    await sync(b, [made]);
    const model = await chat(b, chatId, []);
    expect([view(model).bottom, view(model).title]).toEqual([{ type: "needsPane", reason: "Answer in the pane" }, "scratch"]);
    expect(chatAction(held(b, chatId))).toBe("none");
    const listed: Item = { ...made, rev: 2, asker: { ...made.asker, title: "ares-scratch", tool: "codex", host: "hera" },
      chat: { ...made.chat!, route: "conductor", binding: null }, escapes: { ...made.escapes, chat: { enabled: true, via: "conductor", reason: null } },
      marks: { ...made.marks, needs_pane: null } };
    await bring(b, model, [listed]);
    expect(["next", "doneForNow"], "the composer is there").toContain(view(model).bottom.type);
    expect([view(model).title, chatAction(held(b, chatId))]).toEqual(["ares-scratch", "ownChat"]);
    b.f.on("POST", messagesPath(chatId), accepted(H, "message", chatId));
    model.typed("Go on.");
    await model.send(tapOn(model));
    expect([view(model).line, view(model).draft, sentTo(b.f, "POST", messagesPath(chatId)).length]).toEqual([null, "", 1]);
  });

  // F2(f): a chat pins by its asker as its newest item event gives it, not
  // as the snapshot the screen opened with did: a steward's chat that lacked
  // its steward's name pins as any session's chat does, every question of
  // its session, and, once hera's item event names the steward, its
  // steward's questions alone (S7.1). The screen asks by the chat as the
  // model holds it (`pinnedItems`), among the unread stream's items.
  it("aChatPinsByItsAskerAsItStands", async () => {
    const b = await world();
    const session = "6f7a8b9c-1794003700", chatId = "chat:6f7a8b9c-1794003700", question = "stq:ingest-steward:ingest-2", prose = dialog(PROSE_CHAT);
    const unnamed: Item = { ...prose, id: chatId, asker: { ...prose.asker, session_id: session, title: "ingest-steward" }, chat: { ...prose.chat!, session_id: session } };
    await sync(b, [unnamed, ofSession(dialog(POLL), session)]);
    const unread = (): Item[] => [...DIALOGS.map((one) => one.id), chatId].map((id) => held(b, id)).filter((one) => one.stream !== null);
    const model = await chat(b, chatId, []);
    expect(new Set(pinnedItems(model.chat, unread()).map((one) => one.id))).toEqual(new Set([POLL, question]));
    const named: Item = { ...unnamed, rev: 2, asker: { ...unnamed.asker, conductor: "ingest-steward", steward: "ingest-steward", topic: "ingest" } };
    await bring(b, model, [named]);
    expect(pinnedItems(model.chat, unread()).map((one) => one.id)).toEqual([question]);
  });

  // F2(f): a chat that turns Positron drops its text as an item's does: the
  // stored draft goes, and the model holds the chat's text in memory only,
  // fetched from hera while it may show it, and drops it at the purge; one
  // that turns back is a personal chat again. The Swift's lines on the
  // store's messages, withheld at the turn, have no counterpart: no store
  // holds a message (7.3), so a model that may show no Positron text lists
  // none, and one that may reads hera's page.
  it("aChatThatTurnsPositronDropsItsText", async () => {
    const b = await world();
    const model = await chat(b, PROSE_CHAT), opened = held(b, PROSE_CHAT);
    // A second window's model of the chat, in a page that may show no Positron text, as once it has idled.
    const quiet = modelOf(b, opened, () => false);
    await quiet.load();
    expect(texts(quiet)).toContain("Append speed most.");
    model.typed("Append speed, then.");
    expect(await storedDraft(b, PROSE_CHAT)).toBe("Append speed, then.");
    expect([texts(model).includes("Append speed most."), view(model).navigationTitle]).toEqual([true, "ares-pipeline"]);
    const fetches = (): number => sentTo(b.f, "GET", messagesPath(PROSE_CHAT)).length;
    const before = fetches();

    // hera's catalog lists the session as a Positron one: the chat's item event is withheld, and the chat read whole has its text.
    const turned: Item = { ...opened, positron: true, rev: 2 };
    b.f.on("GET", wholeOf(PROSE_CHAT), { status: 200, json: await served(turned) });
    await bring(b, model, [withheldForm(turned)]);
    quiet.changed(NOTHING);
    await settle();
    // A model that may show no Positron text lists none of what the chat said while it was personal (FR4).
    expect(texts(quiet).every((text) => text === null)).toBe(true);
    expect([view(quiet).navigationTitle, view(quiet).title]).toEqual(["Positron item", "Positron item"]);
    expect([await storedDraft(b, PROSE_CHAT), held(b, PROSE_CHAT).withheld, (await b.cache.item(PROSE_CHAT))?.withheld]).toEqual([null, true, true]);
    expect(view(model).navigationTitle).toBe("Positron item");
    // The composer keeps what John typed, in memory only, and nothing of it is stored again.
    model.typed("Append speed, then, and size.");
    expect(await storedDraft(b, PROSE_CHAT)).toBeNull();
    // Its text is hera's to give, while the model may show it: fetched, never read from a store.
    expect(fetches()).toBe(before + 1);
    expect(texts(model)).toContain("Append speed most.");
    model.forgetPositronText();
    expect(texts(model).every((text) => text === null)).toBe(true);
    // A model made from the snapshot a screen still held from before the turn is a Positron chat's once it loads.
    const late = modelOf(b, opened, () => false);
    await late.load();
    expect([view(late).navigationTitle, view(late).entries]).toEqual(["Positron item", []]);

    await bring(b, model, [{ ...opened, rev: 3 }]);
    expect([view(model).navigationTitle, view(model).title]).toEqual(["ares-pipeline", "ares-pipeline"]);
    // A personal chat's again: what the composer held in memory while it was Positron's is its stored draft (FR4).
    expect(await storedDraft(b, PROSE_CHAT)).toBe("Append speed, then, and size.");
    model.typed("Size least.");
    expect(await storedDraft(b, PROSE_CHAT)).toBe("Size least.");
  });

  // Round FR, FR3 (F2(f)): a Positron chat that stays Positron follows its
  // item events too. While the page may show no Positron text the model
  // holds the chat withheld and fetches nothing, so it takes the session's
  // newer snapshot, which has no text to lose: a chat made with no text path
  // takes text once hera's item event gives it the direct route. A copy that
  // holds its text is left to the fetch, as before, and the withheld
  // snapshot never takes its place. The chat's events are written by hand,
  // withheld, as the Swift's are; so hera's own read of the chat whole serves
  // that withheld form, which is all the Swift's fake holds of it.
  it("aPositronChatThatStaysPositronFollowsItsItemEvents", async () => {
    const b = await world();
    const session = "9f8e7d6c-1794030000", chatId = "chat:9f8e7d6c-1794030000", prose = dialog(PROSE_CHAT);
    // The prose chat's sample as the Positron chat of `session`, withheld, at `rev`; with no text path when `pane`.
    const event = (rev: number, pane: boolean): Item => {
      const one: Item = { ...prose, id: chatId, rev, positron: true, withheld: true, ask: null, asker: { ...prose.asker, session_id: session, title: null },
        native: { ...prose.native, location: null }, chat: { ...prose.chat!, session_id: session } };
      return !pane ? one : { ...one, chat: { ...one.chat!, route: "pane" }, escapes: { ...one.escapes, chat: { enabled: false, via: null, reason: "Needs the pane for now" } },
        marks: { ...one.marks, needs_pane: "Answer in the pane" } };
    };
    const servesWhole = (of: Item): void => b.f.on("GET", wholeOf(chatId), { status: 200, json: { item: of } });
    lists(b, chatId, []);
    const [first] = await sync(b, [event(1, true)]);
    if (first === undefined) throw new Error("the sync brought no snapshot");
    servesWhole(first);
    expect([held(b, chatId).positron, held(b, chatId).withheld, held(b, chatId).chat?.route]).toEqual([true, true, "pane"]);
    const model = modelOf(b, held(b, chatId), () => false);
    await model.load();
    expect([view(model).bottom, view(model).navigationTitle]).toEqual([{ type: "needsPane", reason: "Answer in the pane" }, "Positron item"]);
    const fetches = (): number => b.f.requests.filter((request) => request.method === "GET" && request.path.startsWith("/v1/chats/" + chatId + "/")).length;
    const [second] = await sync(b, [event(2, false)]);
    if (second === undefined) throw new Error("the sync brought no snapshot");
    servesWhole(second);
    model.changed(NOTHING);
    expect(held(b, chatId).chat?.route).toBe("conductor");
    expect(["next", "doneForNow"], "the composer is there").toContain(view(model).bottom.type);
    await model.load();
    expect(["next", "doneForNow"], "and after a load").toContain(view(model).bottom.type);
    expect([fetches(), view(model).title, view(model).entries], "nothing of its text is fetched or shown").toEqual([0, "Positron item", []]);

    // A copy with its text, as a screen that may show Positron text holds it, keeps it against the withheld snapshot.
    const whole: Item = { ...first, withheld: false, asker: { ...first.asker, title: "ares-scratch" } };
    const shown = modelOf(b, whole);
    await shown.load();
    expect([view(shown).title, view(shown).bottom]).toEqual(["ares-scratch", { type: "needsPane", reason: "Answer in the pane" }]);
    shown.changed(NOTHING);
    await settle();
    expect(view(shown).title).toBe("ares-scratch");

    // A model that may hold the text, and holds the chat withheld still, fetches again as it takes a newer snapshot.
    const holding = modelOf(b, held(b, chatId));
    await holding.load();
    const before = fetches();
    expect(before).toBeGreaterThan(0);
    const [third] = await sync(b, [event(3, true)]);
    if (third === undefined) throw new Error("the sync brought no snapshot");
    servesWhole(third);
    holding.changed(NOTHING);
    await settle();
    expect(view(holding).bottom).toEqual({ type: "needsPane", reason: "Answer in the pane" });
    expect(fetches()).toBe(before + 1);
  });

  // (g) the same question twice, and a reply that never comes

  // F2(g): the same prose question asked twice in one chat draws twice, each
  // at its own time; and after a Chat on a menu the chat stands as hera left
  // it, on the question alone, when no reply of the agent's ever comes. What
  // the scanner's two pages, the held Chat once its hold is due, and the
  // session's turn that says nothing each write is hera's (CC-9, C3.3), built
  // here as the Swift's fake writes it.
  it("theSameQuestionDrawsTwiceAndAMissingReplyChangesNothing", async () => {
    const b = await world(), flow = b.session.flow;
    const model = await chat(b, PROSE_CHAT), prose = held(b, PROSE_CHAT);
    const ask = "Shall I also migrate the 2025 archive now?", detail = "\u23FA Done. " + ask;
    const first = agents(PROSE_CHAT, 1012, b.clock.now(), detail, "pane", ask);
    await b.clock.advance(90_000);
    const second = agents(PROSE_CHAT, 1014, b.clock.now(), detail, "pane", ask);
    const asking: Item = { ...prose, rev: 3, since: second.at, ask, chat: { ...prose.chat!, last_agent_at: second.at, quick_replies: [], turn: "john" } };
    await bring(b, model, [asking], [first, second]);
    const asked = view(model).entries.flatMap((entry) => (entry.type === "message" && entry.message.text === detail ? [entry.message] : []));
    const ids = view(model).entries.map(entryId);
    expect([asked.length, new Set(ids).size === ids.length]).toEqual([2, true]);
    expect([Date.parse(asked[0]!.at) < Date.parse(asked[1]!.at), asked.every((one) => one.ask === ask)]).toEqual([true, true]);

    b.f.on("POST", chatOf(POLL), takes(b, "chat", POLL, H, "Chat \u00B7 ares-pipeline \u00B7 Undo", { chat_id: PROSE_CHAT }));
    const tapped = b.clock.now(), poll = held(b, POLL);
    const heldChat = await flow.heldChat(show(poll), null, false);
    expect([isHeld(heldChat.result), heldChat.chatId]).toEqual([true, PROSE_CHAT]);
    const sent = String(bodiesTo(b.f, chatOf(POLL)).at(-1)?.message_id);
    await b.clock.advance(3000);
    // The hold is due: the router chose Chat about this, the card is answered, and its question is the chat's newest agent
    // message, with the continuation that carries the session's next turn: the chat asks nothing, and the turn is the agent's.
    const at = formatWireTime(b.clock.now());
    const answered: Item = { ...poll, rev: 3, state: "answered", stream: null, reason: { code: "answered_chat", text: "Continued in the chat", at },
      answer: textAnswer(sent, "chat", "5", null, tapped, { state: "recorded", code: null, text: "\u2713 Recorded", at }) };
    const question = agents(PROSE_CHAT, 1018, b.clock.now(), poll.ask!, "plain", null);
    const continued: Item = { ...asking, rev: 4, since: at, ask: null, chat: { ...asking.chat!, last_agent_at: at, quick_replies: [], turn: "agent" } };
    await bring(b, model, [answered, continued], [question], { holds: [hold(H, "chat", POLL, "applied")] });
    const listed = view(model).entries;
    expect(texts(model).at(-1)).toBe("Write the migration for file (2) only, or both?");
    expect([view(model).liveLine, view(model).quickReplies]).toEqual([null, []]);
    // Time passes and nothing joins: the chat is as it stood, the agent's turn, and takes John's message all the same.
    await b.clock.advance(3_600_000);
    await bring(b, model);
    expect([view(model).entries, held(b, PROSE_CHAT).chat?.turn]).toEqual([listed, "agent"]);
    // The session's next turn says nothing: the turn is John's again, and nothing joins the chat.
    await bring(b, model, [{ ...continued, rev: 5, chat: { ...continued.chat!, turn: "john" } }]);
    expect([view(model).entries, held(b, PROSE_CHAT).chat?.turn]).toEqual([listed, "john"]);
  });

  // (h) the direct route's lines

  // F2(h): a No, then chat's message written `held_no_reply` at once, and a
  // message and a Send again that end `refused`, `Not sent`, because a held
  // Chat began while they were in their hold, each list with hera's line
  // under them, and with Send again exactly where hera offers it. What hera
  // writes of each is its own (C3.3, C3.4), built here as the Swift's fake
  // writes it, from the outcome the Swift's test tells its fake to give.
  it("theDirectRoutesEndingsDrawHerasLines", async () => {
    const b = await world(), flow = b.session.flow, said = "Run only the fast tests.";
    b.f.on("POST", chatOf(PERMISSION), takes(b, "chat", PERMISSION, H, NO_THEN_CHAT, { chat_id: DIALOG_CHAT }));
    const tapped = b.clock.now(), dialogItem = held(b, PERMISSION);
    const heldChat = await flow.heldChat(show(dialogItem), said, false);
    const id = String(bodiesTo(b.f, chatOf(PERMISSION)).at(-1)?.message_id);
    expect(isHeld(heldChat.result)).toBe(true);
    await b.clock.advance(3000);
    // The router typed the text and kept no baseline: the dialog is answered, and in its session's chat its question is the
    // agent's message and John's text his own, `held_no_reply` at once.
    const at = formatWireTime(b.clock.now());
    const answered: Item = { ...dialogItem, rev: 3, state: "answered", stream: null, reason: { code: "answered_chat", text: "Answered 3, then chat", at },
      answer: textAnswer(id, "chat", "3", said, tapped, { state: "recorded", code: null, text: "\u2713 Recorded", at }) };
    const question = agents(DIALOG_CHAT, 1014, b.clock.now(), dialogItem.ask + "\n\n" + String(dialogItem.command?.text), "plain", null);
    const typedOnce = johns(DIALOG_CHAT, id, 1015, b.clock.now(), said, delivery("held_no_reply", "Held: no reply yet; check the session", { sent_at: at }));
    await sync(b, [answered], { messages: [question, typedOnce], holds: [hold(H, "chat", PERMISSION, "applied")] });
    const dialogs = await chat(b, DIALOG_CHAT, [question, typedOnce]);
    const typed = listedMessage(dialogs, id);
    expect([typed?.delivery?.state, typed?.delivery?.line, typed?.delivery?.resend, typed?.text]).toEqual(["held_no_reply", "Held: no reply yet; check the session", false, said]);

    const model = await chat(b, PROSE_CHAT);
    b.f.on("POST", messagesPath(PROSE_CHAT), takesMessage(b, PROSE_CHAT, H2));
    b.f.on("POST", resendOf(PROSE_CHAT, NOT_SENT_ONE), takesMessage(b, PROSE_CHAT, H3, "resend"));
    model.typed("Append speed, then.");
    const sentAt = b.clock.now();
    await model.send(tapOn(model));
    await model.resend(NOT_SENT_ONE, tapOn(model));
    const ids = [String(bodiesTo(b.f, messagesPath(PROSE_CHAT))[0]?.message_id), String(bodiesTo(b.f, resendOf(PROSE_CHAT, NOT_SENT_ONE))[0]?.resend_id)];
    expect([messagePosts(b, PROSE_CHAT).length, sentTo(b.f, "POST", resendOf(PROSE_CHAT, NOT_SENT_ONE)).length]).toEqual([1, 1]);
    // A Chat about this begins on the session's menu while both are in their holds, and outlasts them: hera sends neither,
    // drops both holds, and offers Send again on the original once more.
    await b.clock.advance(3000);
    const original = messagesOf(PROSE_CHAT).find((one) => one.message_id === NOT_SENT_ONE)!;
    const unsent = [
      johns(PROSE_CHAT, ids[0]!, 1020, sentAt, "Append speed, then.", delivery("refused", "Not sent"), 2),
      johns(PROSE_CHAT, ids[1]!, 1021, sentAt, "Keep it greppable.", delivery("refused", "Not sent"), 2),
      { ...original, seq: 1022, rev: 3, delivery: { ...original.delivery!, resend: true } },
    ];
    await bring(b, model, [], unsent, { holds: [...appliedThenDropped(b, H2, "message", PROSE_CHAT), ...appliedThenDropped(b, H3, "resend", PROSE_CHAT)] });
    for (const one of ids) {
      const dropped = listedMessage(model, one);
      expect([dropped?.delivery?.state, dropped?.delivery?.line, dropped?.delivery?.resend], one).toEqual(["refused", "Not sent", false]);
    }
    expect(listedMessage(model, NOT_SENT_ONE)?.delivery?.resend, "hera offers Send again on the original once more").toBe(true);
    // The line is the message's own: its text stays in the chat, and nothing goes back into the composer (C2.2).
    expect([view(model).draft, sending(b)]).toEqual(["", []]);
    // A send the session's state refused offers Send again on the message itself.
    await b.clock.advance(6000);
    b.f.on("POST", messagesPath(PROSE_CHAT), takesMessage(b, PROSE_CHAT, H4));
    model.typed("Size least.");
    const lastAt = b.clock.now();
    await model.send(tapOn(model));
    const last = String(bodiesTo(b.f, messagesPath(PROSE_CHAT)).at(-1)?.message_id);
    await b.clock.advance(3000);
    const menuOpen = johns(PROSE_CHAT, last, 1025, lastAt, "Size least.", delivery("held_unsent", "Not sent: a menu or a draft is open in the session", { resend: true }), 3);
    await bring(b, model, [], [menuOpen], { holds: [hold(H4, "message", PROSE_CHAT, "applied")] });
    const kept = listedMessage(model, last);
    expect([kept?.delivery?.line, kept?.delivery?.resend]).toEqual(["Not sent: a menu or a draft is open in the session", true]);
  });

  // Round FR, FR2 (F2(h); the system design's S9.5: no outcome is silent): a
  // message's hold, and a Send again's, that hera drops after it applied it,
  // because a held Chat began on the session meanwhile, says hera's line, the
  // dropped hold's own reason, on the strip for 2 s, whether or not the chat
  // is on screen. Nothing goes back into the composer: the message stays in
  // the chat as hera marks it, with Send again where hera offers it. The flow
  // hears the hold's events in hera's order, `applied`, then `dropped`
  // (C2.3): the Swift's own lines that read that order off its fake's log
  // have no counterpart, the order being hera's, and are handed in here.
  it("aHoldDroppedAfterItWasAppliedSaysHerasLineOnTheStrip", async () => {
    const b = await world(), flow = b.session.flow;
    const model = await chat(b, PROSE_CHAT);
    b.f.on("POST", messagesPath(PROSE_CHAT), takesMessage(b, PROSE_CHAT, H));
    model.typed("Append speed, then.");
    const sentAt = b.clock.now();
    await model.send(tapOn(model));
    const sent = String(bodiesTo(b.f, messagesPath(PROSE_CHAT)).at(-1)?.message_id);
    expect([flow.strip.get()?.holdId, flow.strip.get()?.text, flow.strip.get()?.undoable]).toEqual([H, TO_PIPELINE, true]);
    // A Chat about this begins on the session's menu while the message is in its hold, and outlasts it.
    await b.clock.advance(3000);
    const ended = appliedThenDropped(b, H, "message", PROSE_CHAT);
    const refusedOne = johns(PROSE_CHAT, sent, 1014, sentAt, "Append speed, then.", delivery("refused", "Not sent"), 2);
    await bring(b, model, [], [refusedOne], { holds: ended });
    expect(flow.strip.get()).toEqual(outcome(b, "Not sent", PROSE_CHAT));
    const dropped = listedMessage(model, sent);
    expect([dropped?.delivery?.line, dropped?.text]).toEqual(["Not sent", "Append speed, then."]);
    expect([view(model).draft, view(model).line, sending(b)], "nothing goes back into the composer").toEqual(["", null, []]);
    expect(await storedDraft(b, PROSE_CHAT)).toBeNull();
    // The same events again, as a sync after the stream brings them, say nothing a second time.
    await b.clock.advance(2000);
    flow.tick(b.clock.now());
    expect(flow.strip.get()).toBeNull();
    await sync(b, [], { messages: [refusedOne], holds: ended });
    expect(flow.strip.get()).toBeNull();

    // Send again, with the chat handed nothing of the sync: the strip says it all the same.
    const v = await world();
    const closed = await chat(v, PROSE_CHAT);
    v.f.on("POST", resendOf(PROSE_CHAT, NOT_SENT_ONE), takesMessage(v, PROSE_CHAT, H, "resend"));
    await closed.resend(NOT_SENT_ONE, tapOn(closed));
    expect([v.session.flow.strip.get()?.holdId, v.session.flow.strip.get()?.undoable, view(closed).line]).toEqual([H, true, null]);
    await v.clock.advance(3000);
    await sync(v, [], { holds: appliedThenDropped(v, H, "resend", PROSE_CHAT) });
    expect([v.session.flow.strip.get()?.text, v.session.flow.strip.get()?.undoable, v.session.flow.strip.get()?.target]).toEqual(["Not sent", false, PROSE_CHAT]);
    expect([view(closed).draft, view(closed).line]).toEqual(["", null]);

    // The line never takes the place of a newer write's live Undo.
    const u = await world();
    const third = await chat(u, PROSE_CHAT);
    u.f.on("POST", messagesPath(PROSE_CHAT), takesMessage(u, PROSE_CHAT, H));
    third.typed("Size least.");
    await third.send(tapOn(third));
    await u.clock.advance(1000);
    u.f.on("POST", readOf(PERMISSION), accepted(H2, "read", PERMISSION, { due_at: formatWireTime(u.clock.now() + 3000) }));
    expect(isHeld(await u.session.flow.write({ type: "read" }, show(held(u, PERMISSION))))).toBe(true);
    const undo = u.session.flow.strip.get();
    expect([undo?.undoable, undo?.target]).toEqual([true, PERMISSION]);
    await u.clock.advance(2000);
    await sync(u, [], { holds: appliedThenDropped(u, H, "message", PROSE_CHAT) });
    expect(u.session.flow.strip.get()).toEqual(undo);

    // A hold the flow never tracked, dropped the same way, is not its to speak of; nor is an answer's, which its
    // receipt settles and speaks for.
    const t = await world(), other = t.session.flow;
    await t.clock.advance(3000);
    await sync(t, [], { holds: appliedThenDropped(t, H3, "message", PROSE_CHAT) });
    expect(other.strip.get()).toBeNull();
    t.f.on("POST", answerOf(PERMISSION), (request) => accepted(H2, "answer", PERMISSION, { answer_id: bodyOf(request).answer_id,
      receipt: { state: "held", code: null, text: "Answered 1 \u00B7 ingest-worker-2 \u00B7 Undo", at: formatWireTime(t.clock.now()) } }));
    const answered = await other.answer(show(held(t, PERMISSION)), "1", null, "screen");
    if (answered.type !== "held") throw new Error("the answer was not held");
    const end = (state: string, reason: Hold["reason"]): Hold => hold(answered.holdId, "answer", PERMISSION, state, { due_at: formatWireTime(t.clock.now()), reason });
    other.holdsChanged([end("applied", null)], null);
    other.holdsChanged([end("dropped", { code: "not_sent", text: "Not sent", at: formatWireTime(t.clock.now()) })], null);
    expect([other.strip.get(), sending(t)]).toEqual([null, [PERMISSION]]);
  }, SEVERAL_WORLDS_MS);

  // Round FR: the outbox and a chat that turns Positron (C1.6, C3.4)

  // Round FR, FR1: a message that waits in the outbox for a chat that then
  // turns Positron leaves the outbox as the cache writes the chat's first
  // Positron snapshot, and its text goes back to the chat's composer, in
  // memory only, with `Not sent \u00B7 Send` under it and on the strip;
  // nothing of the chat's is sent from the outbox, and John sends it again by
  // hand. Another chat's message waits on.
  //
  // The session begins a flush of the outbox itself at each change while
  // hera is heard, where the Swift's test calls its flow's: the other chat's
  // POST is held on its way until the place of the Swift's flush, so that the
  // Swift's order stands. A lost send is one POST that got no answer, where
  // none of the Swift's reaches its fake. And Send waits its settle time
  // after the model joined the texts that came back to what the composer
  // held (W3's W7): the clock moves on before John's own send.
  it("aMessageQueuedForAChatThatTurnsPositronGoesBackToItsComposer", async () => {
    const b = await world(), flow = b.session.flow;
    const model = await chat(b, PROSE_CHAT);
    // Two sends whose calls come back with no answer: each waits in the outbox under its id.
    b.f.on("POST", messagesPath(PROSE_CHAT), { fail: true });
    for (const text of ["Append speed, then.", "And size least."]) {
      model.typed(text);
      await model.send(tapOn(model));
      expect([view(model).line, view(model).draft], text).toEqual([QUEUED, ""]);
      await b.clock.advance(1000);
    }
    const waiting = await outboxOf(b);
    expect([waiting.map((entry) => entry.text), messagePosts(b, PROSE_CHAT).length]).toEqual([["Append speed, then.", "And size least."], 2]);
    const other = await queue(b, "Skip the slow ones.", held(b, DIALOG_CHAT));
    model.typed("Typed since.");
    expect(await storedDraft(b, PROSE_CHAT)).toBe("Typed since.");

    const going = gate(b.f, "POST", messagesPath(DIALOG_CHAT), accepted(H2, "message", DIALOG_CHAT));
    // The flow hears of the sync before the chat's model is handed its part of the change, as in the session.
    await sync(b, [await listedAs(b, true)]);
    const joined = "Append speed, then.\nAnd size least.\nTyped since.";
    expect((await outboxOf(b)).map((entry) => entry.id)).toEqual([other]);
    expect([view(model).draft, view(model).line]).toEqual([joined, NOT_SENT]);
    expect(await storedDraft(b, PROSE_CHAT), "the composer's text is in memory only").toBeNull();
    expect(flow.strip.get()).toEqual(outcome(b, NOT_SENT, PROSE_CHAT));
    model.changed(NOTHING);
    await settle();
    expect([view(model).navigationTitle, view(model).line, view(model).draft]).toEqual(["Positron item", NOT_SENT, joined]);
    expect(await storedDraft(b, PROSE_CHAT)).toBeNull();

    // The flush sends the other chat's message, and nothing to the chat that turned.
    going.open();
    await flow.flush();
    await settle();
    expect([messagePosts(b, PROSE_CHAT).length, messagePosts(b, DIALOG_CHAT).length, await outboxOf(b)]).toEqual([2, 1, []]);
    // John sends it again by hand: it goes at once, under an id of its own, and never waits in the outbox.
    b.f.on("POST", messagesPath(PROSE_CHAT), takesMessage(b, PROSE_CHAT, H3));
    await settled(b);
    await model.send(tapOn(model));
    const sent = bodiesTo(b.f, messagesPath(PROSE_CHAT)).slice(2);
    expect([sent.length, sent[0]?.text]).toEqual([1, joined]);
    expect(waiting.map((entry) => entry.id)).not.toContain(sent[0]?.message_id);
    expect([view(model).draft, await outboxOf(b), await storedDraft(b, PROSE_CHAT)]).toEqual(["", [], null]);
  });

  // A world whose prose chat has a message queued for it, the flush of the
  // outbox begun, and that message's POST held on its way until the test
  // lets hera answer it with what `open` is given, or fails it (the Swift's
  // `world(holdingTheMessageTo:)`, with its `queue`, its flush and its
  // `arrived`). The chat's model is made before the queue where `opens`.
  async function onItsWay(opens: boolean): Promise<{ b: Bench; model: ChatModel | null; id: string; flushing: Promise<void>; open: (answer: Scripted) => void }> {
    const b = await world();
    let answer: Scripted = { fail: true }, open: () => void = () => {};
    const opened = new Promise<void>((resolve) => {
      open = resolve;
    });
    const model = opens ? await chat(b, PROSE_CHAT) : null;
    b.f.on("POST", messagesPath(PROSE_CHAT), () => opened.then(() => answer));
    const id = await queue(b, "Append speed, then.", held(b, PROSE_CHAT));
    const flushing = b.session.flow.flush();
    await until(() => messagePosts(b, PROSE_CHAT).length === 1);
    return { b, model, id, flushing, open: (given) => {
      answer = given;
      open();
    } };
  }

  // Round FR, FR6: a queued message whose POST is out when its chat turns
  // Positron is settled by hera's answer (C3.4). The cache's write takes it
  // out of the outbox, and nothing is handed back while the call is out;
  // hera's 202 holds the message, so its text is in no composer as not sent,
  // at the 202 or at any later change, and its Undo puts the text back once.
  it("aQueuedMessageOnItsWayWhenItsChatTurnsPositronIsNotGivenBackWhenHeraTakesIt", async () => {
    const { b, model, id, flushing, open } = await onItsWay(true), flow = b.session.flow;
    if (model === null) throw new Error("the chat's model was not made");
    await sync(b, [await listedAs(b, true)]);
    expect([await outboxOf(b), held(b, PROSE_CHAT).positron]).toEqual([[], true]);
    expect([view(model).draft, view(model).line, flow.strip.get()], "nothing is handed back while the call is out").toEqual(["", null, null]);
    open(accepted(H, "message", PROSE_CHAT, { message_id: id, due_at: formatWireTime(b.clock.now() + 3000) }));
    await flushing;
    const sent = bodiesTo(b.f, messagesPath(PROSE_CHAT));
    expect([sent.length, sent[0]?.message_id]).toEqual([1, id]);
    expect([flow.strip.get()?.text, flow.strip.get()?.undoable]).toEqual([TO_PIPELINE, true]);
    expect([view(model).draft, view(model).line], "hera holds it: it is not `Not sent`").toEqual(["", null]);
    await sync(b);
    expect([view(model).draft, view(model).line, flow.strip.get()?.text]).toEqual(["", null, TO_PIPELINE]);
    b.f.on("DELETE", holdOf(H), cancelled(H, "message", PROSE_CHAT));
    expect(await flow.undo()).toEqual({ type: "undone" });
    await settle();
    expect([view(model).draft, view(model).line], "the Undo puts the text back, once").toEqual(["Append speed, then.", null]);
    expect([await storedDraft(b, PROSE_CHAT), await outboxOf(b)]).toEqual([null, []]);
  });

  // Round FR, FR6: the same when the flow hears of the turn only after
  // hera's answer has come back, a 202 or a 2xx the device cannot read: the
  // cache's write took the message out of the outbox while it was on its
  // way, hera took it, and it is dropped from what the flow gives back when
  // it hears of the turn. The Swift's flow takes what its store's write
  // removed at its next change (`holdsChanged([])`); here the session hands
  // it over with the change that brings the snapshot (`tells`).
  it("aQueuedMessageHeraTookIsNotGivenBackWhenTheFlowHearsOfTheTurnLater", async () => {
    const { b, flushing, open } = await onItsWay(false), flow = b.session.flow;
    const turned = await stores(b, await listedAs(b, true));
    expect(await outboxOf(b)).toEqual([]);
    open(accepted(H, "message", PROSE_CHAT, { due_at: formatWireTime(b.clock.now() + 3000) }));
    await flushing;
    expect([messagePosts(b, PROSE_CHAT).length, flow.strip.get()?.text]).toEqual([1, TO_PIPELINE]);
    await tells(b, [turned]);
    expect(flow.strip.get()?.text).toBe(TO_PIPELINE);
    const model = await chat(b, PROSE_CHAT);
    expect([view(model).draft, view(model).line], "hera took it: it is not given back as not sent").toEqual(["", null]);

    // hera's 2xx cannot be read: hera took the message all the same.
    const late = await onItsWay(false), v = late.b;
    const later = await stores(v, await listedAs(v, true));
    late.open({ status: 202, json: {} });
    await late.flushing;
    expect([v.session.flow.strip.get()?.text, v.session.flow.strip.get()?.target]).toEqual([UNCERTAIN, PROSE_CHAT]);
    await tells(v, [later]);
    expect(v.session.flow.strip.get()?.text).toBe(UNCERTAIN);
    const other = await chat(v, PROSE_CHAT);
    expect([view(other).draft, view(other).line, await outboxOf(v)]).toEqual(["", null, []]);
  }, SEVERAL_WORLDS_MS);

  // Round FR, FR6: when hera did not take the message, no answer or a
  // refusal, its text goes back to the chat's composer once the call has
  // returned, once, with `Not sent \u00B7 Send`, whether the flow heard of
  // the turn while the call was out or hears of it as the call returns, and
  // though the page's purge of Positron text came meanwhile. The strip never
  // says the message is queued once the flow has heard: it is no longer in
  // the outbox.
  //
  // Where the flow hears of the turn as the call returns, the Swift's reads
  // its store there; this client's flow is handed what the cache's write
  // removed by the session, with the change that brings the snapshot, which
  // each such case here hands in once the call has returned (`tells`). And a
  // lost call is one POST that got no answer, where none of the Swift's
  // reaches its fake.
  it("aQueuedMessageOnItsWayWhenItsChatTurnsPositronComesBackOnceWhenHeraDoesNotTakeIt", async () => {
    // A message queued for the chat, its POST held on its way, and the chat's turn meanwhile, which the flow hears of by
    // a sync when `heard`; then `ending` the call, and the flow told of the turn where it was not. Gives the world and the chat's open model.
    const turnedWhileOnItsWay = async (heard: boolean, ending: (b: Bench, open: (answer: Scripted) => void) => Promise<void>): Promise<{ b: Bench; model: ChatModel }> => {
      const { b, model, flushing, open } = await onItsWay(true);
      if (model === null) throw new Error("the chat's model was not made");
      let unheard: Item | null = null;
      if (heard) {
        await sync(b, [await listedAs(b, true)]);
        expect([view(model).draft, view(model).line, b.session.flow.strip.get()], "nothing while the call is out").toEqual(["", null, null]);
      } else {
        unheard = await stores(b, await listedAs(b, true));
      }
      expect(await outboxOf(b)).toEqual([]);
      await ending(b, open);
      await flushing;
      if (unheard !== null) await tells(b, [unheard]);
      return { b, model };
    };
    const lost = async (_: Bench, open: (answer: Scripted) => void): Promise<void> => open({ fail: true });
    // The text is in the composer once, with its line, and stays so at the flow's next change and flush.
    const cameBackOnce = async (b: Bench, model: ChatModel): Promise<void> => {
      for (let round = 0; round < 2; round += 1) {
        expect([view(model).draft, view(model).line]).toEqual(["Append speed, then.", NOT_SENT]);
        expect([view(model).navigationTitle, await storedDraft(b, PROSE_CHAT)]).toEqual(["Positron item", null]);
        expect([await outboxOf(b), messagePosts(b, PROSE_CHAT).length]).toEqual([[], 1]);
        b.session.flow.holdsChanged([], null);
        await b.session.flow.flush();
      }
    };

    // No answer comes, and the flow heard of the turn while the call was out.
    const w = await turnedWhileOnItsWay(true, lost);
    expect(w.b.session.flow.strip.get(), "not `Queued: sends when hera answers`").toEqual(outcome(w.b, NOT_SENT, PROSE_CHAT));
    await cameBackOnce(w.b, w.model);

    // No answer comes, and the flow hears of the turn as the call returns.
    const v = await turnedWhileOnItsWay(false, lost);
    expect(v.b.session.flow.strip.get()).toEqual(outcome(v.b, NOT_SENT, PROSE_CHAT));
    await cameBackOnce(v.b, v.model);

    // The page's purge of Positron text comes while the call is out, before the flow has heard of the turn.
    const u = await turnedWhileOnItsWay(false, async (b, open) => {
      b.session.flow.forgetPositronDrafts();
      open({ fail: true });
    });
    expect(u.b.session.flow.strip.get()).toEqual(outcome(u.b, NOT_SENT, PROSE_CHAT));
    await cameBackOnce(u.b, u.model);

    // hera refuses it, for a reason that would have kept it in the outbox: the strip says hera's line.
    const t = await turnedWhileOnItsWay(true, async (_, open) => open({ status: 429, json: { error: { code: "rate_limited", reason: "Too many requests: wait 5 s.", args: {},
      retry_after_s: 5 } } }));
    expect([t.b.session.flow.strip.get()?.text, t.b.session.flow.strip.get()?.undoable]).toEqual(["Too many requests: wait 5 s.", false]);
    expect([view(t.model).draft, view(t.model).line]).toEqual(["Append speed, then.", NOT_SENT]);
    expect([await outboxOf(t.b), await storedDraft(t.b, PROSE_CHAT)]).toEqual([[], null]);
    t.b.session.flow.holdsChanged([], null);
    expect(view(t.model).draft).toBe("Append speed, then.");

    // The chat turns back while the call is still out, and hera refuses the message itself: its text comes back
    // once all the same, and a personal chat's stored draft follows.
    const s = await turnedWhileOnItsWay(true, async (b, open) => {
      await sync(b, [await listedAs(b, false)]);
      open(refuses(422, "empty_text", "Nothing to send."));
    });
    expect([s.b.session.flow.strip.get()?.text, view(s.model).navigationTitle]).toEqual(["Nothing to send.", "ares-pipeline"]);
    expect([view(s.model).draft, view(s.model).line]).toEqual(["Append speed, then.", NOT_SENT]);
    expect([await outboxOf(s.b), await storedDraft(s.b, PROSE_CHAT)]).toEqual([[], "Append speed, then."]);
  }, SEVERAL_WORLDS_MS);

  // Round FR, FR1: with no screen of the chat open, the flow holds the text
  // in memory, for the chat's composer to take when it opens, once; the
  // store keeps none of it either way.
  //
  // AS BUILT, PENDING THE PLAN'S TASK 20: the second and third parts, which
  // do not hold the Swift's expected values. The Swift's flow lets go of the
  // text at the app's next purge of Positron text, heard of or not, and
  // expects it gone: in the second part the chat opens with the draft "" and
  // no line; in the third it opens with the draft "" and the flow has no
  // strip. The build as it stands keeps what the flow holds for a chat's
  // next composer through a purge (`forgetPositronDrafts` of
  // item/answerFlow.ts leaves the texts of `takeTextsBack` alone), so with
  // the Swift's values the two parts fail, and they hold here what the build
  // does instead: the text there for the chat's composer after the purge,
  // with its line, and in no store.
  //
  // No decision of John's makes that the web's rule. J40 (2026-11-18) is of
  // the words half typed in an open composer while the page is hidden, lost
  // when the chat's screen closes; no screen of the chat is open in these
  // parts. J47 (2026-11-22) and the plan's decision 8 say this memory of the
  // flow's goes at a hidden page, at ten idle minutes and at every purge of
  // Positron text, which is the Swift's rule, and Task 20 builds it: the
  // task that empties the kept texts at the purge turns the second part red
  // and puts the Swift's values in it. The third part is a second matter,
  // for the coordinator's word: the Swift's flow takes what its store's
  // write removed from the outbox at the purge itself, and lets it go; this
  // client's flow is handed it by the session with the change (`tells`),
  // which the test hands in after the purge, so the flow first holds the
  // text once the purge is over and keeps it until the next.
  it("aQueuedMessageOfAChatWithNoScreenWaitsInMemoryForItsComposer", async () => {
    const b = await world(), flow = b.session.flow;
    await queue(b, "Append speed, then.", held(b, PROSE_CHAT));
    await b.clock.advance(1000);
    await queue(b, "And size least.", held(b, PROSE_CHAT));
    await sync(b, [await listedAs(b, true)]);
    expect([await outboxOf(b), await storedDraft(b, PROSE_CHAT)]).toEqual([[], null]);
    expect([flow.strip.get()?.text, flow.strip.get()?.undoable, flow.strip.get()?.target]).toEqual([NOT_SENT, false, PROSE_CHAT]);
    await flow.flush();
    expect(messagePosts(b, PROSE_CHAT)).toEqual([]);
    const model = await chat(b, PROSE_CHAT);
    expect([view(model).draft, view(model).line]).toEqual(["Append speed, then.\nAnd size least.", NOT_SENT]);
    expect([view(model).navigationTitle, await storedDraft(b, PROSE_CHAT)]).toEqual(["Positron item", null]);
    await model.load();
    expect(view(model).draft).toBe("Append speed, then.\nAnd size least.");
    expect(view(await chat(b, PROSE_CHAT)).draft, "the text goes to one composer, once").toBe("");

    // The purge comes first. AS BUILT, PENDING TASK 20. The Swift's values: nothing is left for the chat when it opens, its draft "" and its line
    // null, the outbox empty and no stored draft. The build's, held here: the text and its line are there still, and in no store.
    const v = await world();
    await queue(v, "Append speed, then.", held(v, PROSE_CHAT));
    await sync(v, [await listedAs(v, true)]);
    v.session.flow.forgetPositronDrafts();
    const late = await chat(v, PROSE_CHAT);
    expect([view(late).draft, view(late).line]).toEqual(["Append speed, then.", NOT_SENT]);
    expect([await outboxOf(v), await storedDraft(v, PROSE_CHAT)]).toEqual([[], null]);

    // The purge comes before the flow has heard of the sync that turned the chat. AS BUILT, PENDING TASK 20 and the coordinator's word. The
    // Swift's values: the text goes all the same, the chat's draft "" and the flow's strip null. The build's, held here: the flow is handed
    // the text after the purge, says NOT_SENT on its strip and keeps the text for the chat's composer, in no store.
    const u = await world();
    await queue(u, "Append speed, then.", held(u, PROSE_CHAT));
    const turned = await stores(u, await listedAs(u, true));
    expect(await outboxOf(u)).toEqual([]);
    u.session.flow.forgetPositronDrafts();
    await tells(u, [turned]);
    expect(u.session.flow.strip.get()).toEqual(outcome(u, NOT_SENT, PROSE_CHAT));
    expect(view(await chat(u, PROSE_CHAT)).draft).toBe("Append speed, then.");
    expect(await storedDraft(u, PROSE_CHAT)).toBeNull();

    // The chat turns back before it opens: a personal chat's composer takes the text, and its stored draft follows.
    const t = await world();
    await queue(t, "Append speed, then.", held(t, PROSE_CHAT));
    await sync(t, [await listedAs(t, true)]);
    await sync(t, [await listedAs(t, false)]);
    expect([await outboxOf(t), await storedDraft(t, PROSE_CHAT)]).toEqual([[], null]);
    const back = await chat(t, PROSE_CHAT);
    expect([view(back).draft, view(back).line, view(back).navigationTitle]).toEqual(["Append speed, then.", NOT_SENT, "ares-pipeline"]);
    expect(await storedDraft(t, PROSE_CHAT)).toBe("Append speed, then.");
  }, SEVERAL_WORLDS_MS);

  // Round FR, FR1: an outbox message whose chat the store holds as Positron
  // is never sent (C3.4). The outbox takes none, even from a snapshot that
  // has not yet heard of the turn (FR7), so the flush finds none of the
  // chat's and sends another chat's
  // (flowMessages.test.ts's `aMessageLeftInTheOutboxForAChatTheStoreHoldsAsPositronIsNeverSent`
  // holds one left there all the same). And a message that went from the
  // outbox while its chat was personal, undone after the chat turned, puts no
  // text in the store.
  it("anOutboxMessageToAChatTheStoreHoldsAsPositronIsNeverSent", async () => {
    const b = await world(), flow = b.session.flow;
    const personal = held(b, PROSE_CHAT);
    await sync(b, [await listedAs(b, true)]);
    expect([held(b, PROSE_CHAT).positron, flow.strip.get()]).toEqual([true, null]);
    await expect(queue(b, "Append speed, then.", personal)).rejects.toMatchObject({ name: "OutboxRefused", why: "positron" });
    const other = await queue(b, "Skip the slow ones.", held(b, DIALOG_CHAT));
    expect((await outboxOf(b)).map((entry) => entry.id)).toEqual([other]);
    b.f.on("POST", messagesPath(DIALOG_CHAT), takesMessage(b, DIALOG_CHAT, H));
    await flow.flush();
    expect([messagePosts(b, PROSE_CHAT).length, messagePosts(b, DIALOG_CHAT).length]).toEqual([0, 1]);
    expect([await outboxOf(b), await storedDraft(b, PROSE_CHAT)]).toEqual([[], null]);
    expect(bodiesTo(b.f, messagesPath(DIALOG_CHAT))[0]?.message_id).toBe(other);
    // The outbox kept nothing of it, so nothing comes back: the text stayed with whoever asked.
    const model = await chat(b, PROSE_CHAT);
    expect([view(model).draft, view(model).line, flow.strip.get()?.target !== PROSE_CHAT]).toEqual(["", null, true]);
    expect(await storedDraft(b, PROSE_CHAT)).toBeNull();

    const v = await world(), other2 = v.session.flow;
    await queue(v, "Append speed, then.", held(v, PROSE_CHAT));
    v.f.on("POST", messagesPath(PROSE_CHAT), takesMessage(v, PROSE_CHAT, H));
    await other2.flush();
    expect([messagePosts(v, PROSE_CHAT).length, other2.strip.get()?.text]).toEqual([1, TO_PIPELINE]);
    await sync(v, [await listedAs(v, true)]);
    v.f.on("DELETE", holdOf(H), cancelled(H, "message", PROSE_CHAT));
    expect(await other2.undo()).toEqual({ type: "undone" });
    expect([await storedDraft(v, PROSE_CHAT), await outboxOf(v)]).toEqual([null, []]);
  }, SEVERAL_WORLDS_MS);

  // Round FR, FR7: the outbox takes no message for a chat the store's own
  // row holds as Positron, whatever the snapshot its caller holds says
  // (C1.6). A model that has not been handed the turn keeps the text in its
  // composer with `Not sent \u00B7 Send`, the composer's own or a chip's
  // word, is the kind the session says from then on, and writes no draft.
  // A lost send is one POST that got no answer, where none of the Swift's
  // reaches its fake; and a chip takes nothing until the bottom's controls
  // have waited their time (D4).
  it("aMessageKeptAfterItsChatTurnedPositronStaysInTheComposer", async () => {
    const b = await world();
    const personal = held(b, PROSE_CHAT);
    const model = await chat(b, PROSE_CHAT);
    model.typed("Append speed, then.");
    expect(await storedDraft(b, PROSE_CHAT)).toBe("Append speed, then.");
    // The cache takes the turn and the flow hears of it; the chat's model has not been handed it yet.
    await sync(b, [await listedAs(b, true)]);
    expect([held(b, PROSE_CHAT).positron, view(model).navigationTitle]).toEqual([true, "ares-pipeline"]);
    await expect(queue(b, "Append speed, then.", personal)).rejects.toMatchObject({ name: "OutboxRefused", why: "positron" });
    expect(await outboxOf(b)).toEqual([]);
    // The send's call comes back with no answer: the message would wait in the outbox, were the chat personal.
    b.f.on("POST", messagesPath(PROSE_CHAT), { fail: true });
    await model.send(tapOn(model));
    expect([view(model).draft, view(model).line]).toEqual(["Append speed, then.", NOT_SENT]);
    expect([await outboxOf(b), await storedDraft(b, PROSE_CHAT)]).toEqual([[], null]);
    expect([view(model).navigationTitle, messagePosts(b, PROSE_CHAT).length]).toEqual(["Positron item", 1]);

    // A chip's word goes into the composer, in memory only.
    const v = await world();
    const chip = await chat(v, PROSE_CHAT);
    await sync(v, [await listedAs(v, true)]);
    v.f.on("POST", messagesPath(PROSE_CHAT), { fail: true });
    await settled(v);
    await chip.sendQuickReply("Go on.", tapOn(chip));
    expect([view(chip).draft, view(chip).line, view(chip).navigationTitle]).toEqual(["Go on.", NOT_SENT, "Positron item"]);
    expect([await outboxOf(v), await storedDraft(v, PROSE_CHAT), messagePosts(v, PROSE_CHAT).length]).toEqual([[], null, 1]);
  }, SEVERAL_WORLDS_MS);

  // (j) back in its run, its escapes disabled until the next tick

  // F2(j): an item back in its run after Mark unread has its Reply and its
  // Chat drawn disabled, under hera's reason, until hera's next tick; the
  // item event that tick brings enables them. What hera writes of the item
  // at each hold's end and at its tick is its own (C1.2; the Swift fake's
  // `closing`, `reopenedEscapes` and `tick`), and is built here from it.
  it("anItemBackInItsRunDrawsItsEscapesDisabledUntilTheItemEventComes", async () => {
    const b = await world(), flow = b.session.flow, poll = held(b, POLL);
    const escapes = (bar: AnswerBar): { reply: unknown; chat: unknown } => (bar.type === "options" ? { reply: bar.reply, chat: bar.chat } : { reply: null, chat: null });
    const enabled = escapes(barOf(b, held(b, POLL)));
    expect(enabled).toEqual({ reply: { title: "Reply", enabled: true, reason: null }, chat: { title: "Chat", enabled: true, reason: null } });
    b.f.on("POST", readOf(POLL), accepted(H, "read", POLL));
    expect(isHeld(await flow.write({ type: "read" }, show(held(b, POLL))))).toBe(true);
    await b.clock.advance(3000);
    // Marked read: out of the stream, with a closed item's escapes, no Reply and its session's chat.
    const read: Item = { ...poll, rev: 3, state: "marked_read", stream: null, reason: { code: "marked_read", text: "Marked read", at: formatWireTime(b.clock.now()) },
      escapes: { ...poll.escapes, reply: null, chat: { enabled: true, via: "conductor", reason: null } } };
    await sync(b, [read], { holds: [hold(H, "read", POLL, "applied")] });
    b.f.on("POST", readOf(POLL), accepted(H2, "unread", POLL, { due_at: formatWireTime(b.clock.now() + 3000) }));
    expect(isHeld(await flow.write({ type: "unread", item: held(b, POLL) }, null))).toBe(true);
    await b.clock.advance(3000);
    // Back in its run: its escapes fail closed until the engine's next tick shapes the item again.
    const off = { enabled: false, via: null, reason: NEEDS_PANE };
    const reopened: Item = { ...poll, rev: 5, escapes: { ...poll.escapes, reply: off, chat: off } };
    await sync(b, [reopened], { holds: [hold(H2, "unread", POLL, "applied")] });
    const back = held(b, POLL);
    expect([back.state, back.stream]).toEqual(["open", "blocking"]);
    expect(escapes(barOf(b, back))).toEqual({ reply: { title: "Reply", enabled: false, reason: NEEDS_PANE }, chat: { title: "Chat", enabled: false, reason: NEEDS_PANE } });
    expect([replyAction(back), chatAction(back)]).toEqual(["none", "none"]);
    // The device refuses at the tap what hera would refuse, with hera's reason, and keeps the text.
    expect(await flow.reply(show(back), "Both.")).toEqual(refusedWith(NEEDS_PANE));
    expect([sentTo(b.f, "POST", replyOf(POLL)), draftOf(b, POLL)?.text]).toEqual([[], "Both."]);
    await b.clock.advance(1000);
    await sync(b, [{ ...poll, rev: 6 }]);
    expect(escapes(barOf(b, held(b, POLL)))).toEqual(enabled);
    expect(replyAction(held(b, POLL))).toBe("textSheet");
    b.f.on("POST", replyOf(POLL), takes(b, "reply", POLL, H3, REPLIED));
    expect(isHeld(await flow.reply(show(held(b, POLL)), "Both."))).toBe(true);
  });
});
