// The questions pinned over a chat's composer, each on the version on screen
// (the system design's S7.1, S7.2, S6.8, S7.8; the design's 7.6): what the
// chat's screen draws of them, and what answers one. Groups of tests, each
// named for where its tests come from: the plan's own cases, the cases of
// the pre-flight's rulings and of this client's own rules, and
// DeclaredPollContractTests.swift's test of a poll answered in John's own
// words.
//
// Each case stands on a real session over a scripted hera that is heard,
// whose sync brought ares-pipeline's chat (the sample prose-chat) and its
// poll (c17-poll) as a sync serves them, unless the case syncs others. The
// session is not made visible but where a case needs the page in front.
// `GET /v1/items/<id>` answers each sample whole, with a context.
//
// A pinned question shares the clock of its chat's bottom (still.ts): a
// control of it that starts a write takes nothing for SETTLE_MS after the
// bottom last moved, the question's first drawing among the moves. A case
// that writes moves the clock past that first.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7".
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import { OpenQuestions, barFace, offersNext, offersOptions, pinnedBar } from "../../../src/core/chat/questions";
import type { PinnedQuestion } from "../../../src/core/chat/questions";
import { BottomStill } from "../../../src/core/chat/still";
import { ARRIVAL_MS } from "../../../src/core/app/arrival";
import { InboxSession } from "../../../src/core/app/session";
import { digestOfItem } from "../../../src/core/digest";
import type { AnswerBar } from "../../../src/core/item/answerBar";
import { shownScreen } from "../../../src/core/item/itemScreen";
import { ConditionSheet } from "../../../src/core/item/sheets";
import { GatewayClient } from "../../../src/core/net/client";
import type { SyncChange } from "../../../src/core/net/sync";
import { SETTLE_MS } from "../../../src/core/settle";
import { REST_MS } from "../../../src/core/stream/stillness";
import { Cache } from "../../../src/core/store/cache";
import { openDb } from "../../../src/core/store/db";
import { SettingsStore } from "../../../src/core/store/settings";
import { decodeEvent } from "../../../src/core/wire/events";
import type { Hold } from "../../../src/core/wire/events";
import { withheldForm } from "../../../src/core/wire/item";
import type { Asker, Item, ItemOption } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { decodeCounts } from "../../../src/core/wire/sync";
import { formatWireTime } from "../../../src/core/wire/time";
import { TestClock, settle } from "../../support/clock";
import { GENERATOR_B64URL, T0, scalarOneKey } from "../../support/keys";
import { TestChannel, TestLocks } from "../../support/locks";
import { fixture } from "../../support/node";
import { item, itemEvent, refusal } from "../../support/pages";
import { BRIDGE_ID, WARDEN, bridgeItem, bridgeQuestion, direct } from "../../support/bridge";
import { NO_MARKS } from "../../../src/core/stream/local";
import { ORIGIN, ScriptedFetch, withoutWriteId } from "../../support/scriptedFetch";
import type { Answer as Scripted } from "../../support/scriptedFetch";
import { CONNECTION, DEVICE, NO_CACHE, change, wholeOf } from "../../support/session";

// `of` with the keys of `over` in place of its asker's.
const withAsker = (of: Item, over: Partial<Asker>): Item => ({ ...of, asker: { ...of.asker, ...over } });

// The sample `name` as `GET /v1/items/<id>` serves it whole, with `context`, and the keys of `over` in place of its own.
function whole(name: string, context: string, over: Record<string, unknown> = {}): Scripted {
  return { status: 200, json: { item: { ...(JSON.parse(fixture(name)) as Record<string, unknown>), context, ...over } } };
}

// ares-pipeline's session, its poll, the permission dialog and the Positron poll the cases give that session, and the session's chat.
const SESSION = "0a1b2c3d-1794000000";
const POLL = "qna:2b3b5c56de32", PERMISSION = "qna:4e7a1c9b0d2f", POSITRON = "qna:7d0e4b1c9a2f", CHAT = "chat:0a1b2c3d-1794000000";
const ANSWER = "/v1/items/qna:2b3b5c56de32/answer";
const H = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b";
// hera's 202 for an answer to the poll (W2's ACCEPTED), which the plan's case names ANSWERED.
const ACCEPTED = { hold_id: H, due_at: "2026-11-07T22:20:08.000Z", op: "answer", target: POLL, answer_id: null, message_id: null, replayed: false, receipt: null };
const ANSWERED = ACCEPTED;
const POLL_ASK = "Write the migration for file (2) only, or both?", POLL_DIGEST = "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a";

const COUNTS = decodeCounts(parseJson(JSON.stringify({ unread: 2, blocking: 1, rest: 1, badge: 1, check: 0, unreachable: {} })));

// The change whose one snapshot is `it`, as a frame of the stream brings it.
function changeWith(it: Item): SyncChange {
  return change({ items: [it.id], snapshots: [it] });
}

// The change of the sync page that reaches hera's head with `items`, served at T0, under the cases' counts.
function page(items: Item[]): SyncChange {
  return change({ items: items.map((one) => one.id), snapshots: items, counts: COUNTS, roster: [], serverTime: formatWireTime(T0) });
}

let f: ScriptedFetch;
let clock: TestClock;
let session: InboxSession;
let still: BottomStill;
let questions: OpenQuestions;
let live: boolean;

// The POSTs hera was sent, and the body of one of them, by its place, as its JSON spells it.
const posts = () => f.requests.filter((r) => r.method === "POST");
function sentBody(at: number): Record<string, unknown> {
  const sent = posts().at(at);
  if (sent === undefined) throw new Error("no such POST was sent");
  return JSON.parse(new TextDecoder().decode(sent.body)) as Record<string, unknown>;
}

// How often the item `id` was read whole.
const readsOf = (id: string): number => f.requests.filter((r) => r.method === "GET" && r.path === wholeOf(id)).length;

// The one question the view lists.
function only(): PinnedQuestion {
  const view = questions.view.get();
  if (view.length !== 1 || view[0] === undefined) throw new Error("the view lists " + String(view.length) + " questions");
  return view[0];
}

// The two questions the view lists.
function only2(): [PinnedQuestion, PinnedQuestion] {
  const view = questions.view.get();
  const [first, second] = view;
  if (view.length !== 2 || first === undefined || second === undefined) throw new Error("the view lists " + String(view.length) + " questions");
  return [first, second];
}

// The screen of `question` as the item's own screen lays it out for `size`, at the cases' clock, hera heard.
function shownScreenOf(question: PinnedQuestion, size: "standard" | "large"): PinnedQuestion["screen"] {
  return shownScreen({ item: question.screen.item, version: question.shown?.item ?? null, nowMs: clock.now(), timeZone: "UTC", size, local: session.local.get(), offline: false });
}

// What a case reads of each question listed: its id and the type of its bar.
const bars = (): [string, string][] => questions.view.get().map((q) => [q.id, q.screen.bar.type]);

// A list of questions over the session, on a clock of the bottom of its own, unless it is given one to share: a chat's model's.
function listOf(shared: BottomStill = new BottomStill(clock.now)): OpenQuestions {
  still = shared;
  return new OpenQuestions(session, { now: clock.now, timeZone: "UTC", size: () => "standard", live: () => live, still,
    setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
}

// A session over a scripted hera that is heard, whose sync brought `items`, and a list of questions over it.
async function synced(items: Item[]): Promise<void> {
  f = new ScriptedFetch();
  clock = new TestClock(T0);
  live = true;
  f.on("POST", "/v1/presence", { status: 204 });
  f.on("GET", wholeOf(POLL), whole("c17-poll", "THE POLL'S CONTEXT"));
  f.on("GET", wholeOf(PERMISSION), whole("permission-r8", "THE DIALOG'S CONTEXT", { asker: { ...item("permission-r8").asker, session_id: SESSION } }));
  const db = await openDb(new IDBFactory());
  const identity = { deviceId: DEVICE, privateKey: await scalarOneKey(), point: GENERATOR_B64URL };
  const client = new GatewayClient({ fetch: f.fetch, origin: ORIGIN, identity: async () => identity, now: clock.now, setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout });
  session = new InboxSession({ db, client, cache: new Cache(db), settings: new SettingsStore(db), locks: new TestLocks().port(),
    channel: new TestChannel().port(), deviceId: DEVICE, timeZone: "UTC", now: clock.now, sleep: clock.sleep, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
  await session.start(NO_CACHE);
  session.connectionChanged("live", CONNECTION);
  await session.changed(page(items));
  await settle();
  questions = listOf();
}

// The chat, the poll and the permission dialog as a sync serves them: without context, the dialog as one of the chat's own session.
const chatItem = (): Item => item("prose-chat", { context: null });
const poll = (over: Partial<Item> = {}): Item => item("c17-poll", { context: null, ...over });
const permission = (over: Partial<Item> = {}): Item => withAsker(item("permission-r8", { context: null, ...over }), { session_id: SESSION });

// The questions of `chat` drawn, each read whole, and the bottom still for the settle time: their controls wait no more.
async function drawn(chat: Item, writing: boolean = false): Promise<void> {
  questions.refresh(chat, writing);
  await settle();
  await clock.advance(SETTLE_MS);
}

beforeEach(async () => {
  await synced([chatItem(), poll()]);
});

describe("the questions pinned over a chat's composer: the plan's own cases", () => {
  it("aPinnedQuestionIsAnsweredFromTheVersionOnScreen", async () => {
    const chat = item("prose-chat");
    questions.refresh(chat, false); await settle(); questions.refresh(chat, false);
    expect(questions.view.get().map((q) => [q.id, q.screen.bar.type, q.collapsed])).toEqual([["qna:2b3b5c56de32", "options", null]]);
    f.on("POST", "/v1/items/qna:2b3b5c56de32/answer", { status: 202, json: ANSWERED });
    // The question has just been drawn: its controls wait for the settle time (the pre-flight's D4).
    await clock.advance(SETTLE_MS);
    expect((await questions.tapOption("qna:2b3b5c56de32", "1"))!.type).toBe("held");
    expect(sentBody(-1)).toMatchObject({ choice: "1", path: "screen", display_digest: "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a" });
    expect(posts()).toHaveLength(1);
    expect(readsOf(POLL)).toBe(1);                                                    // read whole once
  });

  it("whileJohnWritesAPanelCollapsesAndAnArmedQuestionStaysWhole", async () => {
    const chat = chatItem();
    questions.refresh(chat, true);
    expect(only().collapsed).toEqual({ command: null, wholeQuestion: false });
    // He ends writing: the panel is whole again.
    questions.refresh(chat, false);
    expect(only().collapsed).toBeNull();
    // A permission dialog of the chat's session, pinned: its command stays, and its question whole.
    await synced([chatItem(), permission()]);
    questions.refresh(chat, true);
    const dialog = only();
    expect(dialog.id).toBe(PERMISSION);
    expect(dialog.screen.content.command).not.toBeNull();
    expect(dialog.collapsed).toEqual({ command: dialog.screen.content.command, wholeQuestion: true });
    expect(dialog.collapsed!.command).toEqual(item("permission-r8").command);
    await settle();
  });

  it("aPinnedQuestionThatChangedKeepsTheVersionJohnReadUntilHeTakesTheNewOne", async () => {
    const chat = chatItem();
    await drawn(chat);
    expect([only().screen.content.question, only().screen.bar.type, only().shown!.item.ask]).toEqual([POLL_ASK, "options", POLL_ASK]);
    // A frame brings the poll with another ask, under another digest; its whole read brings the same.
    const newer = { rev: 2, ask: "Write both migrations now?", display_digest: "1".repeat(64) };
    f.on("GET", wholeOf(POLL), whole("c17-poll", "THE POLL'S CONTEXT", newer));
    await session.changed(changeWith(poll(newer)));
    questions.refresh(chat, false);
    expect([only().screen.bar, only().screen.content.question, only().shown!.item.ask]).toEqual([{ type: "changed" }, POLL_ASK, POLL_ASK]);
    await clock.advance(SETTLE_MS);
    f.on("POST", ANSWER, { status: 202, json: ANSWERED });
    expect(await questions.tapOption(POLL, "1")).toBeNull();
    expect(posts()).toEqual([]);
    expect([only().screen.bar, only().screen.content.question]).toEqual([{ type: "changed" }, POLL_ASK]);   // the whole read changed nothing of it
    questions.takeNewVersion(POLL);
    expect([only().screen.content.question, only().screen.bar.type, only().shown!.item.ask]).toEqual(["Write both migrations now?", "options", "Write both migrations now?"]);
    // The version he took is the one an answer now carries, once its options have stood for the settle time.
    expect(await questions.tapOption(POLL, "1")).toBeNull();
    await clock.advance(SETTLE_MS);
    expect((await questions.tapOption(POLL, "1"))!.type).toBe("held");
    expect(sentBody(-1)).toMatchObject({ choice: "1", path: "screen" });
    expect(sentBody(-1).display_digest).not.toBe(POLL_DIGEST);
  });

  it("aPinnedQuestionThatResolvesKeepsItsPlaceUntilAnotherDoes", async () => {
    const chat = chatItem();
    await drawn(chat);
    const reason = { code: "answered_in_pane", text: "Answered in the pane: 2", at: "2026-11-07T22:20:06.000Z" };
    const closed = { rev: 2, seq: 1050, stream: null, state: "answered", reason };
    f.on("GET", wholeOf(POLL), whole("c17-poll", "THE POLL'S CONTEXT", closed));
    await session.changed(changeWith(poll(closed)));
    questions.refresh(chat, false);
    expect(questions.view.get()).toHaveLength(1);
    expect([only().id, only().screen.bar, only().screen.content.question]).toEqual([POLL, { type: "resolved", line: "Answered in the pane: 2" }, POLL_ASK]);
    // It stays, drawing after drawing, and takes no answer.
    await settle(); questions.refresh(chat, false); await clock.advance(SETTLE_MS);
    expect(bars()).toEqual([[POLL, "resolved"]]);
    expect(await questions.tapOption(POLL, "1")).toBeNull();
    // Another question of the session is pinned after it: the one that had resolved leaves the pinned place.
    await session.changed(changeWith(permission({ seq: 1051 })));
    questions.refresh(chat, false);
    expect(bars()).toEqual([[PERMISSION, "options"]]);
    // That one resolves in its turn: it keeps its place, and the first does not come back.
    await session.changed(changeWith(permission({ rev: 2, seq: 1052, stream: null, state: "answered", reason: { ...reason, text: "Answered in the pane: 1" } })));
    questions.refresh(chat, false);
    expect(questions.view.get().map((q) => [q.id, q.screen.bar])).toEqual([[PERMISSION, { type: "resolved", line: "Answered in the pane: 1" }]]);
    expect(posts()).toEqual([]);
    await settle();
  });
});

describe("the questions pinned over a chat's composer: the stillness of the bottom", () => {
  // The pre-flight's D4. A question's first drawing puts its controls where
  // nothing stood: a tap inside the settle time sends nothing, on an option
  // as on Chat, and the view says that its controls wait until the time is
  // over, when the list sets its view again by itself.
  it("aTapInsideTheWaitSendsNothing", async () => {
    await synced([chatItem(), item("c17-poll-r6", { context: null })]);
    f.on("GET", wholeOf(POLL), whole("c17-poll-r6", "THE POLL'S CONTEXT"));
    f.on("POST", ANSWER, { status: 202, json: ANSWERED });
    f.on("POST", wholeOf(POLL) + "/chat", { status: 202, json: { ...ACCEPTED, op: "chat", chat_id: CHAT } });
    const chat = chatItem();
    questions.refresh(chat, false);
    await settle();
    expect([only().screen.bar.type, only().waits, still.waits()]).toEqual(["options", true, true]);
    expect([await questions.tapOption(POLL, "1"), await questions.chatAbout(POLL)]).toEqual([null, null]);
    await clock.advance(SETTLE_MS - 1);
    expect([only().waits, await questions.tapOption(POLL, "1")]).toEqual([true, null]);
    expect(posts()).toEqual([]);
    // The time is over: the view is set again with no one's refresh, and the tap answers.
    await clock.advance(1);
    expect([only().waits, clock.pending]).toEqual([false, 0]);
    expect((await questions.tapOption(POLL, "1"))!.type).toBe("held");
    expect(posts()).toHaveLength(1);
  });

  // J139 for a chat's bottom (the lead's word of 2026-12-04). A chat's list says that it rests (`rests`): what hera's
  // word moves of its questions is waited out for the rest time, 600 ms, and what his own act moves, his answer, his
  // taking of a new version and his focus in the composer, for the settle time, 300 ms. A list that does not say so,
  // as a detail's, waits the settle time for every move.
  it("aChatsListWaitsTheRestTimeForWhatHerasWordMovedAndTheSettleTimeForHisOwnAct", async () => {
    expect([SETTLE_MS, REST_MS]).toEqual([300, 600]);
    const resting = (): OpenQuestions => {
      still = new BottomStill(clock.now);
      return new OpenQuestions(session, { now: clock.now, timeZone: "UTC", size: () => "standard", live: () => live, still, setTimeout: clock.setTimeout,
        clearTimeout: clock.clearTimeout, rests: true });
    };
    const chat = chatItem();
    f.on("POST", ANSWER, { status: 202, json: ANSWERED });
    // The question pinned as the chat's screen first draws: hera's items, and no act of his on the list.
    questions = resting();
    questions.refresh(chat, false);
    await settle();
    expect([only().screen.bar.type, only().waits, still.until]).toEqual(["options", true, clock.now() + REST_MS]);
    await clock.advance(SETTLE_MS);
    expect([only().waits, await questions.tapOption(POLL, "1")]).toEqual([true, null]);
    await clock.advance(REST_MS - SETTLE_MS - 1);
    expect(only().waits).toBe(true);
    await clock.advance(1);
    expect(only().waits).toBe(false);
    // His own: he begins to write, and the panel is collapsed.
    await clock.advance(1000);
    questions.refresh(chat, true);
    expect([only().collapsed !== null, only().waits, still.until]).toEqual([true, true, clock.now() + SETTLE_MS]);
    await clock.advance(1000);
    questions.refresh(chat, false);
    expect([only().collapsed, still.until]).toEqual([null, clock.now() + SETTLE_MS]);
    await clock.advance(1000);
    // Hera's: the question is answered elsewhere, and its bar is the resolved line.
    const reason = { code: "answered_in_pane", text: "Answered in the pane: 2", at: "2026-11-07T22:20:06.000Z" };
    const closed = { rev: 2, seq: 1050, stream: null, state: "answered", reason };
    f.on("GET", wholeOf(POLL), whole("c17-poll", "THE POLL'S CONTEXT", closed));
    await session.changed(changeWith(poll(closed)));
    questions.refresh(chat, false);
    expect([only().screen.bar.type, only().waits, still.until]).toEqual(["resolved", true, clock.now() + REST_MS]);

    // His own: his answer, whose settled line comes at once.
    await synced([chatItem(), poll()]);
    f.on("POST", ANSWER, { status: 202, json: ANSWERED });
    questions = resting();
    questions.refresh(chat, false);
    await settle();
    await clock.advance(REST_MS);
    expect((await questions.tapOption(POLL, "1"))!.type).toBe("held");
    questions.refresh(chat, false);
    expect([only().screen.bar.type, only().waits, still.until]).toEqual(["settled", true, clock.now() + SETTLE_MS]);

    // A list that does not say that it rests, a detail's: the settle time, whoever moved it.
    await synced([chatItem(), poll()]);
    questions = listOf();
    questions.refresh(chat, false);
    await settle();
    expect([only().waits, still.until]).toEqual([true, clock.now() + SETTLE_MS]);
  });

  // The clock is the whole bottom's: when anything else there moves, the
  // chips or what stands under the composer, the pinned questions wait as
  // everything that remains does.
  it("aMoveOfTheBottomByAnotherHoldsThePinnedQuestionsToo", async () => {
    const chat = chatItem();
    await drawn(chat);
    expect(only().waits).toBe(false);
    f.on("POST", ANSWER, { status: 202, json: ANSWERED });
    still.moved();
    expect(only().waits).toBe(true);
    expect(await questions.tapOption(POLL, "1")).toBeNull();
    expect(posts()).toEqual([]);
    await clock.advance(SETTLE_MS);
    expect(only().waits).toBe(false);
    expect((await questions.tapOption(POLL, "1"))!.type).toBe("held");
  });

  // The fix wave's W7, on the clock the chat's model shares with its pinned
  // questions, as the screen wires them. A text that comes back into a
  // composer that holds text adds a row for each of its lines, and every
  // pinned panel rises with them: a tap that was on its way to one option
  // would land on another, so no option answers until the bottom has had
  // its time.
  it("aTextPutBackIntoAComposerThatHoldsTextHoldsThePinnedOptions", async () => {
    f.on("GET", "/v1/chats/" + CHAT + "/messages", { status: 200, json: { messages: [], more: false } });
    f.on("POST", ANSWER, { status: 202, json: ANSWERED });
    const chat = chatItem();
    const model = session.openChat(chat);
    await model.load();
    questions = listOf(model.still);
    // John writes: the question's panel is collapsed, and keeps its options.
    await drawn(chat, true);
    model.typed("yes, go on");
    expect([only().screen.bar.type, only().waits, model.view.get().waits]).toEqual(["options", false, false]);
    model.takeBack("one\ntwo\nthree", "Not sent \u00B7 Send", "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10");
    expect([model.view.get().draft, only().waits, model.view.get().waits]).toEqual(["one\ntwo\nthree\nyes, go on", true, true]);
    expect(await questions.tapOption(POLL, "1")).toBeNull();
    await clock.advance(SETTLE_MS - 1);
    expect([only().waits, await questions.tapOption(POLL, "1")]).toEqual([true, null]);
    expect(posts()).toEqual([]);
    await clock.advance(1);
    expect(only().waits).toBe(false);
    expect((await questions.tapOption(POLL, "1"))!.type).toBe("held");
    expect(posts()).toHaveLength(1);
  });

  // What moves the bottom: a question that comes or goes, another version or
  // another bar of one, its text come or gone, and a panel that collapses or
  // opens. A drawing that changes none of these moves nothing, the first
  // drawing of a chat with no question among them.
  it("theBottomMovesWhenAQuestionComesGoesChangesOrCollapses", async () => {
    let moves = 0;
    still.watch(() => {
      moves += 1;
    });
    const chat = chatItem();
    // A chat that pins nothing: its first drawing moves nothing.
    questions.refresh(withAsker(chat, { session_id: "ffffffff-1794000000" }), false);
    expect([questions.view.get(), moves]).toEqual([[], 0]);
    // The question comes.
    questions.refresh(chat, false);
    expect([bars(), moves]).toEqual([[[POLL, "options"]], 1]);
    // Its whole copy comes, of the same digest; and a drawing that only reads the ages again.
    await settle(); questions.refresh(chat, false);
    expect(moves).toBe(1);
    // John writes: the panel collapses. He stops: it opens.
    questions.refresh(chat, true);
    expect(moves).toBe(2);
    questions.refresh(chat, true);
    expect(moves).toBe(2);
    questions.refresh(chat, false);
    expect(moves).toBe(3);
    // The item changed: another bar, over the same version. He takes the new one: another version.
    const newer = { rev: 2, ask: "Write both migrations now?", display_digest: "1".repeat(64) };
    f.on("GET", wholeOf(POLL), whole("c17-poll", "THE POLL'S CONTEXT", newer));
    await session.changed(changeWith(poll(newer)));
    questions.refresh(chat, false);
    expect([only().screen.bar.type, moves]).toEqual(["changed", 4]);
    await settle(); questions.refresh(chat, false);
    expect(moves).toBe(4);
    questions.takeNewVersion(POLL);
    expect([only().screen.bar.type, moves]).toEqual(["options", 5]);
    // A second question comes; the chat's asker changes, and both go.
    await session.changed(changeWith(permission({ seq: 1051 })));
    questions.refresh(chat, false);
    expect([bars().map((bar) => bar[0]), moves]).toEqual([[POLL, PERMISSION], 6]);
    questions.refresh(withAsker(chat, { session_id: "ffffffff-1794000000" }), false);
    expect([questions.view.get(), moves]).toEqual([[], 7]);
    await settle();
  });

  // The fix wave's W9. The offline line is drawn in flow over a bar's
  // options, and follows the connection alone. With two panels pinned, the
  // line of the lower one comes or goes at every return to the page and
  // shifts the options of the upper one by about one option: its coming and
  // its going are moves of the bottom, and no option answers until the
  // bottom has had its time.
  // A document's first moments, and a hidden page's return (app/arrival.ts): the engine is on its way to hera,
  // not live yet, and a press made then waits for it. A line that says Offline then is false, with hera in reach
  // (the lead's ruling of 2026-12-04): no bar says it inside that window, and each says it as it always did once
  // the engine has found hera out of reach, or the window's bound has ended.
  it("noBarSaysOfflineWhileTheEngineIsOnlyOnItsWayToHera", async () => {
    await synced([chatItem(), poll(), permission({ seq: 1051 })]);
    const chat = chatItem();
    await drawn(chat);
    const lines = (): (string | null)[] => questions.view.get().map((question) => question.screen.offlineLine);
    const OFFLINE = ["Offline: answer it when hera is reachable.", "Offline: sends within 10 min of reconnecting"];
    // The page was hidden and is shown again: the engine sets out.
    const setOut = (): void => {
      live = false;
      session.connectionChanged("hidden", CONNECTION);
      session.connectionChanged("syncing", CONNECTION);
      questions.refresh(chat, false);
    };
    setOut();
    expect([bars(), lines()]).toEqual([[[PERMISSION, "options"], [POLL, "options"]], [null, null]]);
    session.connectionChanged("connecting", CONNECTION);
    questions.refresh(chat, false);
    expect(lines()).toEqual([null, null]);
    // The engine found hera out of reach: each bar says so, the risky one and the routine one in their own words, and through the engine's next try.
    session.connectionChanged("backoff", CONNECTION);
    questions.refresh(chat, false);
    expect(lines()).toEqual(OFFLINE);
    session.connectionChanged("syncing", CONNECTION);
    questions.refresh(chat, false);
    expect(lines()).toEqual(OFFLINE);
    // And where the engine says nothing for the whole bound, from the bound's end: the session's count moves then, at which the list's screen looks again.
    setOut();
    expect(lines()).toEqual([null, null]);
    const looks: number[] = [];
    const end = session.changes.subscribe((count) => {
      looks.push(count);
      questions.refresh(chat, false);
    });
    await clock.advance(ARRIVAL_MS - 1);
    expect([looks.length, lines()]).toEqual([0, [null, null]]);
    await clock.advance(1);
    expect([looks.length, lines()]).toEqual([1, OFFLINE]);
    end();
  });

  it("theBottomMovesWhenTheOfflineLineComesOrGoes", async () => {
    await synced([chatItem(), poll(), permission({ seq: 1051 })]);
    f.on("POST", ANSWER, { status: 202, json: ANSWERED });
    const chat = chatItem();
    await drawn(chat);
    const lines = (): (string | null)[] => questions.view.get().map((question) => question.screen.offlineLine);
    const waits = (): boolean[] => questions.view.get().map((question) => question.waits);
    // The questions stand in the stream's order, as the Inbox lists them: since J82 the one asked last first.
    expect([bars(), lines(), waits()]).toEqual([[[PERMISSION, "options"], [POLL, "options"]], [null, null], [false, false]]);
    let moves = 0;
    still.watch(() => {
      moves += 1;
    });
    // hera is heard no longer: both lines come, each over its options.
    live = false;
    questions.refresh(chat, false);
    expect(lines().every((line) => line !== null && line.startsWith("Offline: "))).toBe(true);
    expect([moves, waits(), await questions.tapOption(POLL, "1")]).toEqual([1, [true, true], null]);
    await clock.advance(SETTLE_MS - 1);
    expect([waits(), await questions.tapOption(POLL, "1")]).toEqual([[true, true], null]);
    await clock.advance(1);
    expect(waits()).toEqual([false, false]);
    // A drawing that changes nothing of it moves nothing.
    questions.refresh(chat, false);
    expect(moves).toBe(1);
    // hera is heard again, as at every return to the page: both lines go, and the options wait anew.
    live = true;
    questions.refresh(chat, false);
    expect([lines(), moves, waits(), await questions.tapOption(POLL, "1")]).toEqual([[null, null], 2, [true, true], null]);
    await clock.advance(SETTLE_MS - 1);
    expect(await questions.tapOption(POLL, "1")).toBeNull();
    expect(posts()).toEqual([]);
    await clock.advance(1);
    expect(waits()).toEqual([false, false]);
    expect((await questions.tapOption(POLL, "1"))!.type).toBe("held");
    expect(posts()).toHaveLength(1);
    await settle();
  });

  // W9: an option's `enabled` and its reason are no part of the digest, so a
  // newer snapshot under the same digest may disable one and put its reason
  // under it, a line that pushes what stands above it up; and so with an
  // escape's. Each is a move of the bottom.
  it("theBottomMovesWhenAnOptionsReasonComesOrGoes", async () => {
    f.on("POST", ANSWER, { status: 202, json: ANSWERED });
    const chat = chatItem();
    await drawn(chat);
    let moves = 0;
    still.watch(() => {
      moves += 1;
    });
    const served = (JSON.parse(fixture("c17-poll")) as { options: ItemOption[] }).options;
    const options = served.map((option) => (option.key === "1" ? { ...option, enabled: false, disabled_reason: "Not offered now" } : option));
    // A newer snapshot of the same digest, with the first option disabled under its reason.
    f.on("GET", wholeOf(POLL), whole("c17-poll", "THE POLL'S CONTEXT", { rev: 2, options }));
    await session.changed(changeWith(poll({ rev: 2, options })));
    questions.refresh(chat, false);
    await settle(); questions.refresh(chat, false);
    const first = (): unknown[] => {
      const bar = only().screen.bar;
      return bar.type === "options" ? [bar.buttons[0]!.enabled, bar.buttons[0]!.disabledReason] : [];
    };
    expect([only().screen.bar.type, first(), moves, only().waits]).toEqual(["options", [false, "Not offered now"], 1, true]);
    expect(await questions.tapOption(POLL, "2")).toBeNull();
    await clock.advance(SETTLE_MS);
    expect(only().waits).toBe(false);
    // The reason goes again, under a newer snapshot still.
    f.on("GET", wholeOf(POLL), whole("c17-poll", "THE POLL'S CONTEXT", { rev: 3 }));
    await session.changed(changeWith(poll({ rev: 3 })));
    questions.refresh(chat, false);
    await settle(); questions.refresh(chat, false);
    expect([first(), moves, only().waits, await questions.tapOption(POLL, "2")]).toEqual([[true, null], 2, true, null]);
    expect(posts()).toEqual([]);
    await clock.advance(SETTLE_MS);
    expect((await questions.tapOption(POLL, "2"))!.type).toBe("held");
  });

  // W9: what of a bar the face carries, and what it leaves to the digest and to the clock.
  it("theFaceOfABarIsWhatItDrawsBeyondItsDigest", () => {
    const button = (key: string, over: Partial<{ label: string; detail: string | null; enabled: boolean; disabledReason: string | null }> = {}) =>
      ({ key, label: "Label " + key, detail: null, recommended: false, enabled: true, disabledReason: null, ...over });
    const escape = (over: Partial<{ title: string; enabled: boolean }> = {}) => ({ title: "Reply", enabled: true, ...over });
    const options = (over: Partial<Extract<AnswerBar, { type: "options" }>> = {}): AnswerBar =>
      ({ type: "options", buttons: [button("1"), button("2")], moreSheet: null, reply: escape(), chat: null, more: null, style: "stacked", armed: false, ...over });
    const face = barFace(options(), null);
    // The same bar gives the same face; its labels, its details, its titles and its layout are not in it.
    expect(barFace(options(), null)).toBe(face);
    expect(barFace(options({ buttons: [button("1", { label: "Other words", detail: "And a detail" }), button("2")], reply: escape({ title: "Reply\u2026" }),
      style: "sideBySide" }), null)).toBe(face);
    // The offline line, by its coming and by its words.
    const offline = barFace(options(), "Offline: sends within 10 min of reconnecting");
    expect(offline).not.toBe(face);
    expect(barFace(options(), "Offline: answer it when hera is reachable.")).not.toBe(offline);
    // An option's enabled and its reason; an option more or fewer; an escape come, gone or disabled.
    const others = [
      options({ buttons: [button("1", { enabled: false }), button("2")] }),
      options({ buttons: [button("1", { enabled: false, disabledReason: "Not offered now" }), button("2")] }),
      options({ buttons: [button("1")] }),
      options({ buttons: [button("2"), button("1")] }),
      options({ reply: null }),
      options({ reply: escape({ enabled: false }) }),
      options({ chat: escape({ title: "Chat about this" }) }),
    ].map((bar) => barFace(bar, null));
    expect(new Set([face, ...others]).size).toBe(others.length + 1);
    // A steward's bar that is not ready: its options and its reason. A bar that needs the pane: its reason.
    const notReady = (reason: string, enabled: boolean): AnswerBar => ({ type: "stewardNotReady", reason, buttons: [button("a", { enabled })], more: null, style: "stacked" });
    expect(new Set([barFace(notReady("Not ready", false), null), barFace(notReady("Still reading", false), null), barFace(notReady("Not ready", true), null)]).size).toBe(3);
    expect(barFace({ type: "needsPane", reason: "Answer at the terminal." }, null)).not.toBe(barFace({ type: "needsPane", reason: "It asks for a file." }, null));
    // The settled and the resolved lines carry ages and outcomes that a drawing reads again: only the bar's type is in the face.
    expect(barFace({ type: "settled", line: "Recorded 2m ago" }, null)).toBe(barFace({ type: "settled", line: "Recorded 3m ago" }, null));
    expect(barFace({ type: "resolved", line: "Answered elsewhere" }, null)).toBe(barFace({ type: "resolved", line: "Dropped" }, null));
    expect(new Set((["settled", "resolved"] as const).map((type) => barFace({ type, line: "x" }, null))).size).toBe(2);
    expect(new Set([barFace({ type: "changed" }, null), barFace({ type: "loading" }, null), barFace({ type: "notice", chat: null }, null),
      barFace({ type: "notice", chat: escape() }, null)]).size).toBe(4);
  });
});

describe("the questions pinned over a chat's composer: what a tap answers", () => {
  // The pre-flight's ruling for the pinned questions: a tap answers only an
  // option the bar on screen offers enabled, as the item's own screen does.
  it("aTapAnswersOnlyAnOptionTheBarOffersEnabled", async () => {
    const options = (JSON.parse(fixture("c17-poll")) as { options: ItemOption[] }).options.map((option) =>
      (option.key === "1" ? { ...option, enabled: false, disabled_reason: "Not offered now" } : option));
    await synced([chatItem(), poll({ options })]);
    f.on("GET", wholeOf(POLL), whole("c17-poll", "THE POLL'S CONTEXT", { options }));
    f.on("POST", ANSWER, { status: 202, json: ANSWERED });
    await drawn(chatItem());
    expect(only().screen.bar.type).toBe("options");
    // A disabled option, a key the bar does not have, and a question the view does not list.
    expect([await questions.tapOption(POLL, "1"), await questions.tapOption(POLL, "9"), await questions.tapOption(PERMISSION, "2")]).toEqual([null, null, null]);
    expect(posts()).toEqual([]);
    expect((await questions.tapOption(POLL, "2"))!.type).toBe("held");
    expect(sentBody(-1)).toMatchObject({ choice: "2", path: "screen" });
  });

  // A tap on the labelled button of a risky item's option is the deliberate
  // act (S6.7): it answers at once, by the path `screen`, with no arming.
  it("aTapOnARiskyQuestionsButtonAnswersIt", async () => {
    await synced([chatItem(), permission()]);
    await drawn(chatItem());
    const bar = only().screen.bar;
    expect(bar.type === "options" && bar.armed).toBe(true);
    f.on("POST", wholeOf(PERMISSION) + "/answer", { status: 202, json: { ...ACCEPTED, target: PERMISSION } });
    expect((await questions.tapOption(PERMISSION, "1"))!.type).toBe("held");
    expect(sentBody(-1)).toMatchObject({ choice: "1", path: "screen", display_digest: await digestOfItem(only().shown!.item) });
    expect(posts()).toHaveLength(1);
  });

  // Review Focus 1 of the item's screen, for a pinned question: the menu
  // changes on hera while John's finger comes down, so the session holds the
  // newer snapshot, under another digest, when the tap is handled, and the
  // list has not been drawn again. The tap answers the version on screen:
  // the digest sent is of the words John read, so hera refuses it (409
  // `item_changed`) where it would have taken an answer to words he never
  // read.
  it("aTapAnswersTheVersionOnScreenThoughTheSessionHoldsANewerSnapshot", async () => {
    await drawn(chatItem());
    const newer = { rev: 2, ask: "Write both migrations now?", display_digest: "1".repeat(64) };
    f.on("GET", wholeOf(POLL), whole("c17-poll", "THE POLL'S CONTEXT", newer));
    await session.changed(changeWith(poll(newer)));
    expect([session.stored(POLL)!.ask, only().shown!.item.ask]).toEqual(["Write both migrations now?", POLL_ASK]);
    f.on("POST", ANSWER, { status: 409, json: refusal("item_changed", "Item changed: look again.") });
    expect(await questions.tapOption(POLL, "1")).toEqual({ type: "refused", line: "Item changed: look again." });
    expect(posts()).toHaveLength(1);
    expect(sentBody(-1).display_digest).toBe(POLL_DIGEST);                             // what John read
    expect(sentBody(-1).display_digest).not.toBe(await digestOfItem(session.stored(POLL)!));
    await settle();
  });

  // hera's 409 `item_changed` for a pinned question, with no frame of the
  // change yet: the session tells the list, which reads the question again,
  // though its `rev` here has not moved, and its bar reads that it changed,
  // over the words John read, until he takes the new version.
  it("after409ItemChangedTheQuestionIsReadAgainAndItsBarReadsChanged", async () => {
    await drawn(chatItem());
    expect(readsOf(POLL)).toBe(1);
    f.on("POST", ANSWER, { status: 409, json: refusal("item_changed", "Item changed: look again.") });
    f.on("GET", wholeOf(POLL), whole("c17-poll", "THE POLL'S CONTEXT", { rev: 2, ask: "Write both migrations now?", display_digest: "1".repeat(64) }));
    expect(await questions.tapOption(POLL, "1")).toEqual({ type: "refused", line: "Item changed: look again." });
    await settle();
    // No refresh was asked of the list: the session told it that the item changed.
    expect(readsOf(POLL)).toBe(2);
    expect([bars(), only().screen.content.question, only().shown!.item.ask]).toEqual([[[POLL, "changed"]], POLL_ASK, POLL_ASK]);
    questions.takeNewVersion(POLL);
    expect([only().screen.content.question, only().screen.bar.type]).toEqual(["Write both migrations now?", "options"]);
    // A changed item that is no question of this chat's asks nothing of the list.
    const before = questions.view.get();
    await session.changed(change({ items: [PERMISSION], unread: [PERMISSION] }));
    expect([questions.view.get() === before, readsOf(POLL)]).toEqual([true, 2]);
  });

  // The stream's list leaves out an item whose write is on its way; the
  // question stays pinned through it, and through hera's hold, when it is
  // out of the stream by hera's word too, its bar saying where the answer
  // is. An Undo that gives it back to the stream opens it again in its
  // place; an answer that went through leaves it there on the line it
  // resolved on.
  it("aQuestionAnsweredHereKeepsItsPlaceThroughItsHoldAndItsUndo", async () => {
    const chat = chatItem();
    await drawn(chat);
    // The item as hera serves it with John's answer `id` of `choice`, under `receipt`, and the keys of `over`.
    const answeredBy = (id: string, choice: string, receipt: { state: string; text: string }, over: Partial<Item>): Item => poll({ stream: null, ...over,
      answer: { answer_id: id, by: "app", device_id: DEVICE, via: null, path: "screen", choice, choices: null, condition: null, text: null, given_at: "2026-11-07T22:20:05.000Z",
        hold_id: receipt.state === "held" ? H : null, due_at: receipt.state === "held" ? "2026-11-07T22:20:08.000Z" : null,
        receipt: { state: receipt.state, code: null, text: receipt.text, at: "2026-11-07T22:20:05.000Z" }, decision: null } });
    f.on("POST", ANSWER, { status: 202, json: ANSWERED });
    expect((await questions.tapOption(POLL, "1"))!.type).toBe("held");
    expect([session.local.get().sending.has(POLL), session.stream.orderedIds.includes(POLL), session.stored(POLL)!.stream]).toEqual([true, false, "blocking"]);
    questions.refresh(chat, false);
    expect(questions.view.get().map((q) => [q.id, q.screen.bar])).toEqual([[POLL, { type: "settled", line: "Sending 1" }]]);
    await clock.advance(SETTLE_MS);
    expect(await questions.tapOption(POLL, "1")).toBeNull();
    // hera's frame of the held answer: the item is out of the stream.
    await session.changed(changeWith(answeredBy(String(sentBody(-1).answer_id), "1", { state: "held", text: "Answered 1 \u00B7 ares-pipeline \u00B7 Undo" },
      { rev: 2, seq: 1050, state: "held" })));
    questions.refresh(chat, false);
    expect([session.stored(POLL)!.stream, questions.view.get().map((q) => [q.id, q.screen.bar])]).toEqual([null, [[POLL, { type: "settled", line: "Sending 1" }]]]);
    // The Undo: hera gives the item back to the stream, and the question is open in its place.
    f.on("DELETE", "/v1/holds/" + H, { status: 200, json: { hold_id: H, state: "cancelled", op: "answer", target: POLL } });
    f.on("GET", wholeOf(POLL), whole("c17-poll", "THE POLL'S CONTEXT", { rev: 3 }));
    expect(await session.flow.undo()).toEqual({ type: "undone" });
    await session.changed(changeWith(poll({ rev: 3, seq: 1051 })));
    questions.refresh(chat, false);
    await settle();
    expect([bars(), session.local.get().sending.has(POLL), posts().length]).toEqual([[[POLL, "options"]], false, 1]);
    // He answers again, and this answer goes through: the question keeps its place on the line it resolved on.
    await clock.advance(SETTLE_MS);
    expect((await questions.tapOption(POLL, "2"))!.type).toBe("held");
    const reason = { code: "answered", text: "Answered 2 \u00B7 9 s", at: "2026-11-07T22:20:09.000Z" };
    await session.changed(changeWith(answeredBy(String(sentBody(-1).answer_id), "2", { state: "recorded", text: "\u2713 Recorded" },
      { rev: 4, seq: 1052, state: "answered", reason })));
    questions.refresh(chat, false);
    expect([session.local.get().sending.has(POLL), questions.view.get().map((q) => [q.id, q.screen.bar])]).toEqual(
      [false, [[POLL, { type: "resolved", line: "Answered: Both files \u2014 one migration \u00B7 9 s" }]]]);
    await settle();
  });

  // A filter on the stream's list hides rows, and unpins nothing: the menu
  // open in the chat's session is pinned whatever the list shows (S7.1).
  it("aFilterOnTheStreamsListUnpinsNothing", async () => {
    const chat = chatItem();
    await drawn(chat);
    session.stream.setFilter({ kinds: ["chat"], host: null, group: null, riskyOnly: false });
    expect(session.stream.orderedIds).toEqual([CHAT]);
    questions.refresh(chat, false);
    expect(bars()).toEqual([[POLL, "options"]]);
    // And one first drawn under the filter is pinned all the same.
    const under = listOf();
    under.refresh(chat, false);
    expect(under.view.get().map((q) => q.id)).toEqual([POLL]);
    under.close();
    await settle();
  });

  // A question that left the pinned place and is pinned again opens on the
  // version it has then, never frozen on one John read before: the list
  // keeps the copy and the version of the questions it draws, and of no
  // other.
  it("aQuestionPinnedAgainOpensOnTheVersionItHasThen", async () => {
    const chat = chatItem(), elsewhere = withAsker(chat, { session_id: "ffffffff-1794000000" });
    await drawn(chat);
    expect(only().shown!.item.ask).toBe(POLL_ASK);
    // The chat is another asker's for a while: it pins nothing.
    questions.refresh(elsewhere, false);
    expect(questions.view.get()).toEqual([]);
    const newer = { rev: 2, ask: "Write both migrations now?", display_digest: "1".repeat(64) };
    f.on("GET", wholeOf(POLL), whole("c17-poll", "THE POLL'S CONTEXT", newer));
    await session.changed(changeWith(poll(newer)));
    questions.refresh(chat, false);
    expect([only().screen.bar.type, only().screen.content.question, only().shown!.item.ask]).toEqual(["options", "Write both migrations now?", "Write both migrations now?"]);
    await settle();
    expect([readsOf(POLL), only().screen.bar.type, only().screen.content.context]).toEqual([2, "options", "THE POLL'S CONTEXT"]);
  });

  // While hera is not heard a question's screen says what an answer would
  // do, and no question is read whole; a read that brought nothing is asked
  // again once hera is heard anew, and not before.
  it("whileHeraIsNotHeardNothingIsReadAndAReadThatFailedRunsAgainOnceItIs", async () => {
    const chat = chatItem();
    live = false;
    questions.refresh(chat, false); await settle();
    expect([readsOf(POLL), only().screen.bar.type, only().screen.offlineLine]).toEqual([0, "options", "Offline: sends within 10 min of reconnecting"]);
    // hera is heard, and the read fails: it is not made again drawing after drawing.
    f.on("GET", wholeOf(POLL), { status: 503, json: refusal("unavailable", "Try again.") });
    live = true;
    questions.refresh(chat, false); await settle();
    questions.refresh(chat, false); await settle();
    expect([readsOf(POLL), only().screen.content.context, only().screen.offlineLine]).toEqual([1, null, null]);
    live = false;
    questions.refresh(chat, false); await settle();
    expect(readsOf(POLL)).toBe(1);
    f.on("GET", wholeOf(POLL), whole("c17-poll", "THE POLL'S CONTEXT"));
    live = true;
    questions.refresh(chat, false); await settle();
    expect([readsOf(POLL), only().screen.content.context, only().screen.offlineLine]).toEqual([2, "THE POLL'S CONTEXT", null]);
  });

  // The version on screen, for a Reply's or a No, then chat's sheet: the one
  // the view shows, and none for a question the view does not list.
  it("theVersionOnScreenIsTheOneTheViewShows", async () => {
    const chat = chatItem();
    expect(questions.version(POLL)).toBeNull();
    await drawn(chat);
    const version = questions.version(POLL);
    expect([version === only().shown, version!.item.ask, Object.isFrozen(version!.item)]).toEqual([true, POLL_ASK, true]);
    expect(questions.version(PERMISSION)).toBeNull();
    // A newer snapshot under another digest leaves it the version John read.
    await session.changed(changeWith(poll({ rev: 2, ask: "Write both migrations now?", display_digest: "1".repeat(64) })));
    questions.refresh(chat, false);
    expect(questions.version(POLL)!.item.ask).toBe(POLL_ASK);
    await settle();
  });
});

describe("the questions pinned over a chat's composer: Chat about this", () => {
  const CHAT_CALL = wholeOf(POLL) + "/chat";
  const UNCERTAIN = "Uncertain: check the session", NOT_SENT = "Not sent \u00B7 Send";
  // hera's 202 for a held Chat, under the message id the request carried, naming the session's chat.
  const taken = (request: { body: Uint8Array | null }): Scripted => ({ status: 202, json: { ...ACCEPTED, op: "chat", chat_id: CHAT,
    message_id: (JSON.parse(new TextDecoder().decode(request.body ?? new Uint8Array())) as { message_id: string }).message_id } });

  // The poll as ares-pipeline's router card serves it, whose Chat is Chat about this (via `router-chat`).
  beforeEach(async () => {
    await synced([chatItem(), item("c17-poll-r6", { context: null })]);
    f.on("GET", wholeOf(POLL), whole("c17-poll-r6", "THE POLL'S CONTEXT"));
  });

  // The pre-flight's D29: a pinned question's Chat is a held Chat on the
  // version on screen, with nothing typed, as the item's own screen makes it.
  it("aHeldChatIsMadeOnTheVersionOnScreen", async () => {
    await drawn(chatItem());
    f.on("POST", CHAT_CALL, taken);
    expect(await questions.chatAbout(POLL)).toEqual({ result: { type: "held", holdId: H }, chatId: CHAT, asksCommand: false });
    expect(sentBody(-1)).toMatchObject({ text: null, as_command: false, display_digest: POLL_DIGEST });
    expect([session.line.get(), posts().length]).toEqual([null, 1]);
  });

  // The line rule of the item screen's Chat about this: a refused result's
  // line shows on the session's passing line, hera's refusal and the
  // device's own while hera is not heard.
  it("aChatThatWasNotSentSaysWhyOnTheSessionsLine", async () => {
    await drawn(chatItem());
    f.on("POST", CHAT_CALL, { status: 409, json: refusal("already_answered", "Already answered.") });
    expect(await questions.chatAbout(POLL)).toEqual({ result: { type: "refused", line: "Already answered." }, chatId: null, asksCommand: false });
    expect([session.line.get(), session.flow.strip.get()?.text ?? null, posts().length]).toEqual(["Already answered.", null, 1]);
    session.line.set(null);
    // Not heard: nothing is sent, and the line says so.
    session.connectionChanged("backoff", CONNECTION);
    expect((await questions.chatAbout(POLL))!.result).toEqual({ type: "refused", line: NOT_SENT });
    expect([session.line.get(), posts().length]).toEqual([NOT_SENT, 1]);
  });

  // A line the flow's strip reads already is not said twice.
  it("anUncertainChatShowsOnceOnTheStrip", async () => {
    await drawn(chatItem());
    f.on("POST", CHAT_CALL, { status: 202, json: {} });
    expect((await questions.chatAbout(POLL))!.result).toEqual({ type: "uncertain", line: UNCERTAIN });
    expect([session.flow.strip.get()?.text, session.line.get()]).toEqual([UNCERTAIN, null]);
  });

  // Nothing is asked for a question the view does not list, nor for one whose Chat is not Chat about this.
  it("noChatIsHeldWhereTheQuestionOffersNone", async () => {
    await synced([chatItem(), poll(), permission()]);
    await drawn(chatItem());
    expect(bars().map((bar) => bar[0])).toEqual([PERMISSION, POLL]);
    // The menu's Chat needs the pane, the dialog's is No, then chat, which opens its text sheet.
    expect([await questions.chatAbout(POLL), await questions.chatAbout(PERMISSION), await questions.chatAbout("qna:000000000001")]).toEqual([null, null, null]);
    expect(posts()).toEqual([]);
  });
});

describe("the questions pinned over a chat's composer: a version that could not be read", () => {
  // C5 of the item's screen (R2's residue), for a pinned question. A whole
  // copy above the marked snapshot was read after the update that could not
  // be read, and is shown and answered. A second update that cannot be read
  // then leaves that copy behind as well: the session marks the item again
  // and tells the list, which lets the copy go and shows the marked
  // snapshot, on which no tap answers. The item is asked for whole once
  // more, and only that read, made after the mark, brings an answerable
  // version back.
  it("anUpdateThatCannotBeReadAfterAWholeCopyClearedTheMarkLeavesNoAnswerableVersion", async () => {
    const chat = chatItem();
    questions.refresh(chat, false); await settle();
    f.on("GET", wholeOf(POLL), whole("c17-poll", "THE POLL'S LATER CONTEXT", { rev: 2 }));
    await session.changed(change({ items: [POLL], unread: [POLL] })); questions.refresh(chat, false);
    await settle();
    await clock.advance(SETTLE_MS);
    const v = only();
    expect([session.stored(POLL)!.superseded, session.stored(POLL)!.rev, readsOf(POLL), v.screen.bar.type, v.shown!.item.rev, v.waits]).toEqual([true, 1, 2, "options", 2, false]);
    // hera now holds a third version, which cannot be read either. Its whole read stands at a gate.
    let open: () => void = () => {};
    const opened = new Promise<void>((resolve) => {
      open = resolve;
    });
    f.on("GET", wholeOf(POLL), () => opened.then(() => whole("c17-poll", "THE POLL'S LAST CONTEXT", { rev: 3 })));
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    // No refresh is asked of the list here: the session tells it of the mark.
    await session.changed(change({ items: [POLL], unread: [POLL] }));
    const marked = only();
    expect([marked.screen.bar, marked.shown!.item.superseded, marked.shown!.item.rev]).toEqual([{ type: "needsPane", reason: "Answer at the terminal." }, true, 1]);
    await clock.advance(SETTLE_MS);
    expect([only().waits, await questions.tapOption(POLL, "1")]).toEqual([false, null]);
    expect(await session.flow.answer(only().shown!, "1", null, "screen")).toEqual({ type: "refused", line: "Answer at the terminal." });
    await settle(); questions.refresh(chat, false); questions.refresh(chat, false); await settle();
    expect([posts(), readsOf(POLL), only().screen.bar.type], "asked whole again, once").toEqual([[], 3, "needsPane"]);
    // The read made after the mark decodes: its copy is the item as hera holds it.
    open();
    await settle();
    const w = only();
    expect([readsOf(POLL), w.screen.bar.type, w.screen.content.context, w.shown!.item.rev, w.shown!.item.superseded]).toEqual([3, "options", "THE POLL'S LAST CONTEXT", 3, false]);
    await clock.advance(SETTLE_MS);
    expect(await questions.tapOption(POLL, "1")).toEqual({ type: "held", holdId: H });
    expect(posts()).toHaveLength(1);
  });
});

describe("the questions pinned over a chat's composer: a Positron question", () => {
  const text = JSON.parse(fixture("positron-text")) as { title: string; ask: string; options: ItemOption[] };

  // The Positron poll as one of the chat's own session, withheld as a sync serves it, and its whole read, with its text.
  beforeEach(async () => {
    const sample = JSON.parse(fixture("c17-positron")) as { asker: Record<string, unknown> };
    await synced([chatItem(), withAsker(item("c17-positron"), { session_id: SESSION })]);
    f.on("GET", wholeOf(POSITRON), whole("c17-positron", "SHARD CONTEXT WORDS", { withheld: false, ask: text.ask, options: text.options,
      asker: { ...sample.asker, title: text.title, session_id: SESSION } }));
  });

  // The pre-flight's ruling: no Positron question is read while the page may
  // hold no Positron text, and while its version is withheld there is
  // nothing of it John read: no version, and no answer.
  it("aPositronQuestionIsReadOnlyWhileThePageMayHoldItsText", async () => {
    const chat = chatItem();
    questions.refresh(chat, false);
    await settle();
    expect([session.holdsText, readsOf(POSITRON)]).toEqual([false, 0]);
    expect([only().id, only().positron, only().screen.bar.type, only().shown, only().screen.content.question]).toEqual([POSITRON, true, "loading", null, null]);
    expect(questions.version(POSITRON)).toBeNull();
    await clock.advance(SETTLE_MS);
    expect(await questions.tapOption(POSITRON, "1")).toBeNull();
    // The page is in front: its text is asked for, once, and the question can be answered.
    session.setVisible(true);
    questions.refresh(chat, false);
    expect(only().screen.bar.type).toBe("loading");
    await settle();
    expect([readsOf(POSITRON), only().screen.bar.type, only().screen.content.question, only().shown!.item.ask, only().positron]).toEqual(
      [1, "options", "Retry the shard on gpu-7?", "Retry the shard on gpu-7?", true]);
    questions.refresh(chat, false); await settle();
    expect(readsOf(POSITRON)).toBe(1);
  });

  // The purge (C1.6): the copies go, and the version on screen becomes its
  // withheld form, at once, in the view too; nothing answers it. Its text is
  // fetched again once the page may hold it.
  it("forgettingTakesThePositronTextOffTheListAndItIsFetchedAgain", async () => {
    const chat = chatItem();
    session.setVisible(true);
    await drawn(chat);
    expect([only().screen.bar.type, only().shown!.item.ask]).toEqual(["options", "Retry the shard on gpu-7?"]);
    session.setVisible(false);
    session.purge();
    questions.forgetPositronText();
    expect([only().screen.bar.type, only().shown, only().screen.content.question, only().screen.content.context]).toEqual(["loading", null, null, null]);
    expect(JSON.stringify(questions.view.get())).not.toContain("gpu-7");
    await clock.advance(SETTLE_MS);
    expect([await questions.tapOption(POSITRON, "1"), posts().filter((r) => r.path !== "/v1/presence")]).toEqual([null, []]);
    expect(readsOf(POSITRON)).toBe(1);
    // The page shows again.
    session.setVisible(true);
    questions.refresh(chat, false);
    await settle();
    expect([readsOf(POSITRON), only().screen.bar.type, only().shown!.item.ask]).toEqual([2, "options", "Retry the shard on gpu-7?"]);
    // A purge that finds the page still in front, as an idle one John's next input follows at once: the text is fetched again by itself.
    session.purge();
    questions.forgetPositronText();
    expect([session.holdsText, only().screen.bar.type, only().shown]).toEqual([true, "loading", null]);
    await settle();
    expect([readsOf(POSITRON), only().screen.bar.type, only().shown!.item.ask]).toEqual([3, "options", "Retry the shard on gpu-7?"]);
    // A personal question keeps its text through a purge.
    await synced([chatItem(), poll()]);
    await drawn(chat);
    session.purge();
    questions.forgetPositronText();
    expect([only().screen.bar.type, only().shown!.item.ask]).toEqual(["options", POLL_ASK]);
  });
});

describe("the questions pinned over a chat's composer: ten minutes without input", () => {
  // W7's Task 53 (the ruling of 2026-11-27 04:19) had an idle page ask
  // nothing, of a pinned question no more than of an item on its own
  // screen, from the purge of ten idle minutes until John's next input.
  // There is no such purge since J208 (John's choice of 2026-12-09, "Never
  // drop it while visible"): the whole copy of every question stands
  // through any time without input, nothing is read again for it, and his
  // input is like any other. A purge, as a hidden page makes, takes the
  // copies, and the list reads each question again when it is told so, as
  // the chat's screen tells it (PinnedQuestions.tsx).
  it("tenIdleMinutesTakeNoPinnedQuestionsCopyAndAPurgeReadsItAgain", async () => {
    const chat = chatItem();
    session.setVisible(true);
    const ends = [session.purges.subscribe(() => questions.forgetPositronText()), session.shows.subscribe((shows) => {
      if (shows) questions.refresh(chat, false);
    })];
    await drawn(chat);
    expect([readsOf(POLL), only().screen.bar.type, only().shown!.item.ask]).toEqual([1, "options", POLL_ASK]);
    // Ten minutes without input: no purge, and nothing is asked for, at the tick or at a later drawing.
    const purges = session.purges.get();
    await clock.advance(10 * 60_000);
    session.tick(clock.now());
    await settle();
    expect([session.purges.get(), session.holdsText, readsOf(POLL), only().screen.bar.type, only().shown!.item.ask]).toEqual([purges, true, 1, "options", POLL_ASK]);
    questions.refresh(chat, false);
    session.inputNoted();
    await settle();
    expect([readsOf(POLL), only().screen.bar.type]).toEqual([1, "options"]);
    // A purge reads the question again at once, as before.
    session.purge();
    await settle();
    expect(readsOf(POLL)).toBe(2);
    for (const end of ends) end();
  });
});

describe("the questions pinned over a chat's composer: the screen gone", () => {
  // A list that was closed draws nothing anew, answers nothing, keeps no
  // timer, and takes nothing of a read that comes back afterwards.
  it("aClosedListDoesNothing", async () => {
    const chat = chatItem();
    let open: () => void = () => {};
    const opened = new Promise<void>((resolve) => {
      open = resolve;
    });
    f.on("GET", wholeOf(POLL), () => opened.then(() => whole("c17-poll", "THE POLL'S CONTEXT")));
    f.on("POST", ANSWER, { status: 202, json: ANSWERED });
    questions.refresh(chat, false);
    await settle();
    const before = questions.view.get();
    // The list's own timer, for the end of the wait, runs beside the timer of the read that is out.
    const timers = clock.pending;
    expect([before.length, before[0]!.waits, readsOf(POLL)]).toEqual([1, true, 1]);
    questions.close();
    expect(clock.pending).toBe(timers - 1);
    open();
    await settle();
    await clock.advance(SETTLE_MS);
    questions.refresh(chat, true);
    questions.takeNewVersion(POLL);
    questions.forgetPositronText();
    still.moved();
    await session.changed(change({ items: [POLL], unread: [POLL] }));
    expect([questions.view.get() === before, await questions.tapOption(POLL, "1"), await questions.chatAbout(POLL), questions.version(POLL), posts()]).toEqual(
      [true, null, null, null, []]);
    questions.close();
  });
});

describe("the questions pinned over a chat's composer: DeclaredPollContractTests.swift", () => {
  const DECLARED_POLL = "ask:3f2b8c1d-6a4e-4f70-9b21-5c8d7e6f0a14";
  const SAID = "Answered (text)", NOT_SENT = "Not sent: already answered on iPhone";

  // The items of the sample declared-basic as a sync serves them (Fixtures.manifestItems).
  function declared(): Item[] {
    return (parseJson(fixture("declared-basic")) as { events: { seq: number; item: string }[] }).events.map((entry) => {
      const event = decodeEvent(parseJson(JSON.stringify(itemEvent(entry.seq, entry.item, { context: null }))));
      if (event.payload.type !== "item") throw new Error("the sample " + entry.item + " did not read as an item");
      return event.payload.item;
    });
  }

  // The declared poll as hera serves it once a message of John's in its
  // session's chat answered it in his own words (C8.12): out of the stream,
  // answered, on the line `Answered (text)`.
  function closedBy(of: Item, over: Partial<Item> = {}): Item {
    return { ...of, rev: of.rev + 1, seq: 1100, stream: null, state: "answered",
      reason: { code: "answered_text", text: SAID, at: "2026-11-07T22:20:08.000Z" }, ...over };
  }

  // A world of its own for each half: the declared stream synced, and the
  // poll pinned in ares-pipeline's chat, read whole, its controls waiting no
  // more. `read` is the version the chat's bar shows.
  async function world(): Promise<{ chat: Item; open: Item }> {
    const items = declared();
    await synced(items);
    f.on("GET", wholeOf(DECLARED_POLL), whole("declared-poll", "THE DECLARED POLL'S CONTEXT"));
    const chat = chatItem();
    await drawn(chat);
    expect(bars()).toEqual([[DECLARED_POLL, "options"]]);
    return { chat, open: items.find((one) => one.id === DECLARED_POLL)! };
  }

  // Review Focus 1 of the declared poll. The Swift's fake gateway takes the
  // message John sends in the chat and closes the poll; here hera's frames
  // of that are built as it serves them, and its refusal of a letter that
  // follows is scripted.
  it("aPollAnsweredInJohnsOwnWordsResolvesWhereItIsPinned", async () => {
    {
      const { chat, open } = await world();
      const read = questions.version(DECLARED_POLL)!;   // the version the chat's bar shows
      const closed = closedBy(open);
      f.on("GET", wholeOf(DECLARED_POLL), whole("declared-poll", "THE DECLARED POLL'S CONTEXT", { rev: closed.rev, stream: null, state: "answered", reason: closed.reason }));
      await session.changed(changeWith(closed));
      questions.refresh(chat, false);
      expect([session.stored(DECLARED_POLL)!.state, session.stored(DECLARED_POLL)!.stream]).toEqual(["answered", null]);
      // Its place kept, with Next: the bar reads the line it resolved on, over the words John read.
      expect(questions.view.get().map((q) => [q.id, q.screen.bar, q.screen.content.question])).toEqual([[DECLARED_POLL, { type: "resolved", line: SAID }, read.item.ask]]);
      await clock.advance(SETTLE_MS);
      // No tap answers it there; and hera refuses a letter on the version he read.
      expect(await questions.tapOption(DECLARED_POLL, "A")).toBeNull();
      expect(posts()).toEqual([]);
      f.on("POST", wholeOf(DECLARED_POLL) + "/answer", { status: 409, json: refusal("already_answered", "Already answered on iPhone.") });
      expect(await session.flow.answer(read, "A", null, "screen")).toEqual({ type: "refused", line: "Already answered on iPhone." });
      // No letter followed John's words.
      expect(session.stored(DECLARED_POLL)!.answer).toBeNull();
      await settle();
    }
    {
      // A tap in its hold when the message is sent.
      const { chat, open } = await world();
      const read = questions.version(DECLARED_POLL)!;
      f.on("POST", wholeOf(DECLARED_POLL) + "/answer", { status: 202, json: { ...ACCEPTED, target: DECLARED_POLL } });
      expect((await questions.tapOption(DECLARED_POLL, "A"))!.type).toBe("held");
      expect(sentBody(-1)).toMatchObject({ choice: "A", path: "screen", display_digest: "f78048fae7442542339c3bcb8dc2509d1183336c165bce741dbea0aa0f380ff8" });
      // John's message closes the poll: hera drops the hold of the tap, and serves the poll answered in his words.
      const answerId = String(sentBody(-1).answer_id);
      const dropped: Hold = { hold_id: H, device_id: DEVICE, op: "answer", target: DECLARED_POLL, targets: null, state: "dropped",
        due_at: "2026-11-07T22:20:08.000Z", reason: { code: "resolved", text: NOT_SENT, at: "2026-11-07T22:20:07.000Z" } };
      const closed = closedBy(open, { answer: { answer_id: answerId, by: "app", device_id: DEVICE, via: null, path: "screen", choice: "A", choices: null, condition: null, text: null,
        given_at: "2026-11-07T22:20:05.000Z", hold_id: null, due_at: null, receipt: { state: "dropped", code: "resolved", text: NOT_SENT, at: "2026-11-07T22:20:07.000Z" },
        decision: null } });
      f.on("GET", wholeOf(DECLARED_POLL), { status: 200, json: { item: { ...(JSON.parse(fixture("declared-poll")) as Record<string, unknown>),
        context: "THE DECLARED POLL'S CONTEXT", rev: closed.rev, stream: null, state: "answered", reason: closed.reason, answer: closed.answer } } });
      await session.changed(change({ items: [DECLARED_POLL], snapshots: [closed], holds: [dropped] }));
      questions.refresh(chat, false);
      expect(session.local.get().sending.has(DECLARED_POLL)).toBe(false);
      expect([session.flow.strip.get()?.text, session.flow.strip.get()?.undoable]).toEqual([NOT_SENT, false]);
      const stored = session.stored(DECLARED_POLL)!;
      expect([stored.state, stored.stream, stored.reason?.code, stored.reason?.text]).toEqual(["answered", null, "answered_text", SAID]);
      expect(questions.view.get().map((q) => [q.id, q.screen.bar, q.screen.content.question])).toEqual([[DECLARED_POLL, { type: "resolved", line: SAID }, read.item.ask]]);
      // The hold's own time brings nothing more.
      const sent = f.requests.length;
      await clock.advance(3000);
      questions.refresh(chat, false);
      await settle();
      const later = session.stored(DECLARED_POLL)!;
      expect(later).toEqual(stored);
      expect([later.answer?.receipt.state, later.answer?.receipt.code, later.answer?.receipt.text]).toEqual(["dropped", "resolved", NOT_SENT]);
      expect(posts()).toHaveLength(1);
      expect(f.requests.slice(sent).filter((r) => r.method !== "GET")).toEqual([]);
      expect(bars()).toEqual([[DECLARED_POLL, "resolved"]]);
    }
  });
});

// The chat plan's Task 17 (row X5; the pre-flight's D4, D21 and D29): what a
// chat's pinned panel offers of its question's bar, and what a press on its
// Reply or its Chat opens. OpenQuestionsView.swift's `pinned(_:of:)` and
// DetailPanels' `next`, carried; what a pinned panel leaves off the bar is
// said in each case.
describe("the questions pinned over a chat's composer: what a pinned panel offers", () => {
  const STEWARD_QUESTION = "stq:ingest-steward:ingest-2";
  // The steward's chat: ares-pipeline's, named as the steward's own.
  const stewardChat = (): Item => withAsker(chatItem(), { steward: "ingest-steward" });

  it("aPinnedBarKeepsChatOnlyWhereItIsHeldAndStandsStackedInLargeType", async () => {
    // The router's card: Reply is the text sheet's, Chat is Chat about this. Both stay.
    await synced([chatItem(), item("c17-poll-r6", { context: null })]);
    f.on("GET", wholeOf(POLL), whole("c17-poll-r6", "THE POLL'S CONTEXT"));
    await drawn(chatItem());
    const card = only();
    const bar = pinnedBar(card);
    if (card.screen.bar.type !== "options" || bar.type !== "options") throw new Error("no options bar");
    expect([bar.reply, bar.chat, bar.buttons, bar.armed, bar.style]).toEqual([card.screen.bar.reply, card.screen.bar.chat, card.screen.bar.buttons, false, "stacked"]);
    expect([bar.reply?.enabled, bar.chat?.enabled]).toEqual([true, true]);
    // In large type the item's own screen lays the options out at full width, behind a Context button: a chat shows no context, and the bar stands stacked.
    const large = shownScreenOf(card, "large");
    expect([large.bar.type === "options" && large.bar.style, pinnedBar({ screen: large })]).toEqual(["fullWidth", { ...large.bar, style: "stacked" }]);
    // The plain menu: its Reply and its Chat need the pane. The Reply is disabled; a Chat that is not held is not drawn.
    await synced([chatItem(), poll()]);
    await drawn(chatItem());
    const menu = pinnedBar(only());
    if (menu.type !== "options") throw new Error("no options bar");
    expect([menu.reply, menu.chat]).toEqual([{ title: "Reply", enabled: false }, null]);
    // The permission dialog: No, then chat is held, and stays; the bar arms as on its own screen.
    await synced([chatItem(), permission()]);
    await drawn(chatItem());
    const dialog = pinnedBar(only());
    if (dialog.type !== "options") throw new Error("no options bar");
    expect([dialog.chat?.title, dialog.chat?.enabled, dialog.armed]).toEqual(["Chat (No, then chat)", true, true]);
  });

  // CC-236: a Pi question's Submit custom response, Answer with a note and Skip this question are its own screen's, and nothing on a
  // pinned panel answers them: they are left off the bar, as a steward's More is. Its options stay.
  it("aPinnedPiQuestionDrawsNoCustomResponseNoteOrSkip", () => {
    const of = bridgeItem(direct("ask_user", [bridgeQuestion("Pick a sample", ["Alpha", "Beta"], { allowFreeform: true, allowComment: true, allowSkip: true })]));
    const screen = shownScreen({ item: of, version: of, nowMs: clock.now(), timeZone: "UTC", size: "standard", local: NO_MARKS, offline: false });
    if (screen.bar.type !== "options") throw new Error("no options bar");
    expect([screen.bar.custom, screen.bar.note, screen.bar.skips]).toEqual([true, true, true]);
    const bar = pinnedBar({ screen });
    if (bar.type !== "options") throw new Error("no options bar");
    expect([bar.custom, bar.note, bar.skips, bar.buttons.map((button) => button.key)]).toEqual([undefined, undefined, undefined, ["1", "2"]]);
  });

  // W3 offered on a pinned panel neither a steward's letter sheet nor the sheet of every option (the pre-flight's D21); John's J60 (the
  // parity pass's Task 24) gives it both, the answering controls. A steward's More, and a Chat that would open this chat, stay off it.
  it("aStewardsPinnedBarHasNoMoreAndNoChatThatWouldOpenThisChat", async () => {
    const steward = item("steward-ready", { context: null });
    await synced([stewardChat(), steward]);
    f.on("GET", wholeOf(STEWARD_QUESTION), whole("steward-ready", "THE QUESTION'S CONTEXT"));
    await drawn(stewardChat());
    const question = only();
    if (question.screen.bar.type !== "options") throw new Error("no options bar");
    expect([question.id, question.screen.bar.reply?.enabled, question.screen.bar.chat?.enabled, question.screen.bar.more?.enabled]).toEqual([STEWARD_QUESTION, true, true, true]);
    const bar = pinnedBar(question);
    expect(bar).toEqual({ ...question.screen.bar, chat: null, more: null });
    // A steward that has not read its labels: the options disabled under the reason, and no More.
    const unread = item("c17-steward", { context: null });
    const chat = withAsker(chatItem(), { steward: "nix-steward" });
    await synced([chat, unread]);
    f.on("GET", wholeOf(unread.id), whole("c17-steward", "C"));
    await drawn(chat);
    const waiting = only();
    expect(waiting.screen.bar.type).toBe("stewardNotReady");
    expect(pinnedBar(waiting)).toEqual({ ...waiting.screen.bar, more: null });
  });

  // John's J60 (2026-11-24; the parity pass's Task 24): the answering controls. A question of more than four options shows four and More
  // options on its pinned panel, as on its own screen: the sheet lists them all, and a tap in it is a tap on a labelled button, which answers
  // the version on screen. The press that opens the sheet, and a tap in it, take nothing for the settle time after the bottom moved.
  describe("the answering controls (J60)", () => {
    const CONDITION = "only on the fixture lock";
    const keys = (buttons: readonly { key: string }[] | null): string[] | null => (buttons === null ? null : buttons.map((button) => button.key));

    it("aPinnedQuestionPastFourOptionsOffersMoreOptions", async () => {
      const first = poll().options![0]!;
      const options = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ ...first, key: String(n), label: "Option " + String(n), recommended: false }));
      const seven = poll({ options });
      await synced([chatItem(), seven]);
      f.on("GET", wholeOf(POLL), { status: 200, json: { item: { ...(JSON.parse(fixture("c17-poll")) as Record<string, unknown>), options, context: "C" } } });
      f.on("POST", ANSWER, { status: 202, json: ANSWERED });
      questions.refresh(chatItem(), false);
      await settle();
      const question = only(), own = question.screen.bar, bar = pinnedBar(question);
      if (own.type !== "options" || bar.type !== "options") throw new Error("no options bar");
      // The bar shows four, and keeps the sheet of all seven that the item's own screen has.
      expect([keys(bar.buttons), keys(bar.moreSheet), bar.moreSheet === own.moreSheet]).toEqual([["1", "2", "3", "4"], ["1", "2", "3", "4", "5", "6", "7"], true]);
      // The question has just been drawn: the press on More options opens nothing, and a tap on the sixth sends nothing.
      expect([question.waits, questions.moreOptions(POLL), await questions.tapOption(POLL, "6"), posts()]).toEqual([true, null, null, []]);
      await clock.advance(SETTLE_MS);
      // The press opens the sheet on every option, as the bar has them; for a question the view does not list it opens nothing.
      expect([questions.moreOptions(POLL), questions.moreOptions(PERMISSION)]).toEqual([own.moreSheet, null]);
      // The bottom moved while the sheet stands, by whatever else shares it: a tap in the sheet waits anew.
      still.moved();
      expect([await questions.tapOption(POLL, "6"), questions.moreOptions(POLL), posts()]).toEqual([null, null, []]);
      await clock.advance(SETTLE_MS);
      // The sixth, which only the sheet lists: one answer, with its key, by the path `screen`, on the digest of the version on screen.
      const digest = await digestOfItem(question.shown!.item);
      expect((await questions.tapOption(POLL, "6"))!.type).toBe("held");
      expect(posts()).toHaveLength(1);
      expect([sentBody(-1).choice, sentBody(-1).path, sentBody(-1).display_digest, digest === null]).toEqual(["6", "screen", digest, false]);
      // A question of four options or fewer has no such sheet, and its press opens nothing.
      await synced([chatItem(), poll()]);
      await drawn(chatItem());
      const three = pinnedBar(only());
      expect([three.type === "options" && three.moreSheet, questions.moreOptions(POLL)]).toEqual([null, null]);
      // Nor has a Positron question whose text is withheld, nor a list that is closed.
      await synced([chatItem(), item("c17-positron", { context: null, asker: { ...item("c17-positron").asker, session_id: SESSION } })]);
      await drawn(chatItem());
      expect([only().shown, questions.moreOptions(POSITRON)]).toEqual([null, null]);
      await synced([chatItem(), seven]);
      f.on("GET", wholeOf(POLL), { status: 200, json: { item: { ...(JSON.parse(fixture("c17-poll")) as Record<string, unknown>), options, context: "C" } } });
      await drawn(chatItem());
      expect(keys(questions.moreOptions(POLL))).toEqual(["1", "2", "3", "4", "5", "6", "7"]);
      questions.close();
      expect(questions.moreOptions(POLL)).toBeNull();
    });

    // The whole-branch review's U1 (the fix wave's Task 55). The sheet of every option comes under the finger that pressed More options: under
    // 700 it stands at the window's foot, over the button. So the press that opens it moves the bottom, and every option of the sheet waits for
    // the settle time from its opening: the second tap of a double tap on More options, which lands on whichever option stands there, answers
    // nothing, a risky or protected question's neither. A press that opens nothing moves nothing.
    it("theSheetOfEveryOptionWaitsFromItsOpening", async () => {
      const first = poll().options![0]!;
      const options = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ ...first, key: String(n), label: "Option " + String(n), recommended: false }));
      await synced([chatItem(), poll({ options })]);
      f.on("GET", wholeOf(POLL), { status: 200, json: { item: { ...(JSON.parse(fixture("c17-poll")) as Record<string, unknown>), options, context: "C" } } });
      f.on("POST", ANSWER, { status: 202, json: ANSWERED });
      await drawn(chatItem());
      expect([only().waits, still.waits()]).toEqual([false, false]);
      // The press opens the sheet, and a tap in it at once posts nothing: the view says that the question's controls wait, as the sheet draws them.
      expect(keys(questions.moreOptions(POLL))).toEqual(["1", "2", "3", "4", "5", "6", "7"]);
      expect([await questions.tapOption(POLL, "6"), posts(), only().waits, still.waits()]).toEqual([null, [], true, true]);
      await clock.advance(SETTLE_MS - 1);
      expect([await questions.tapOption(POLL, "6"), posts(), only().waits]).toEqual([null, [], true]);
      // After the settle time the view is set again by the list's own timer, and the same tap answers, once.
      await clock.advance(1);
      expect([only().waits, clock.pending]).toEqual([false, 0]);
      expect((await questions.tapOption(POLL, "6"))!.type).toBe("held");
      expect([posts().length, sentBody(-1).choice, sentBody(-1).path]).toEqual([1, "6", "screen"]);
      // A press that opens nothing moves nothing: on a question of four options or fewer, and on one the view does not list.
      await synced([chatItem(), poll()]);
      await drawn(chatItem());
      expect([questions.moreOptions(POLL), questions.moreOptions(PERMISSION), still.waits(), only().waits]).toEqual([null, null, false, false]);
    });

    // A steward's Reply is its letter sheet's (S6.4, C3.3): the pinned bar keeps it, the press opens the sheet, and the sheet's Send is
    // the list's answer with the letter and the condition, on the version the sheet was handed by the list, which is the one on screen.
    it("aPinnedStewardQuestionOffersItsLetterSheet", async () => {
      const steward = item("steward-ready", { context: null });
      await synced([stewardChat(), steward]);
      f.on("GET", wholeOf(STEWARD_QUESTION), whole("steward-ready", "THE QUESTION'S CONTEXT"));
      f.on("POST", wholeOf(STEWARD_QUESTION) + "/answer", { status: 202, json: { ...ACCEPTED, target: STEWARD_QUESTION } });
      questions.refresh(stewardChat(), false);
      await settle();
      const question = only(), own = question.screen.bar, bar = pinnedBar(question);
      if (own.type !== "options" || bar.type !== "options") throw new Error("no options bar");
      expect([bar.reply, bar.reply === own.reply]).toEqual([{ title: "Reply (letter, condition)", enabled: true }, true]);
      // Inside the wait the press opens nothing, and nothing is sent for a letter.
      const version = questions.version(STEWARD_QUESTION)!;
      expect([question.waits, questions.opens(STEWARD_QUESTION, "reply"), await questions.answerLetter(STEWARD_QUESTION, version, "A", CONDITION)]).toEqual([true, null, null]);
      await clock.advance(SETTLE_MS);
      expect([questions.opens(STEWARD_QUESTION, "reply"), questions.opens(STEWARD_QUESTION, "chat")]).toEqual(["letterSheet", null]);

      // The sheet as a screen makes it: on the version the list gives at each press, its answer the list's, its words in the session's store of them.
      const sheet = new ConditionSheet({ answer: (shown, key, condition) => questions.answerLetter(STEWARD_QUESTION, shown, key, condition) },
        () => questions.version(STEWARD_QUESTION), session.letters);
      sheet.choose("A");
      sheet.type(CONDITION);
      expect(session.letters.of(STEWARD_QUESTION)).toMatchObject({ letter: "A", text: CONDITION });
      // A version that is not the one on screen, another list's of the same question, and a question the view does not list: nothing is sent.
      const other = new OpenQuestions(session, { now: clock.now, timeZone: "UTC", size: () => "standard", live: () => live, still: new BottomStill(clock.now),
        setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
      other.refresh(stewardChat(), false);
      await settle();
      const foreign = other.version(STEWARD_QUESTION)!;
      expect([foreign === version, foreign.item.id]).toEqual([false, STEWARD_QUESTION]);
      expect([await questions.answerLetter(STEWARD_QUESTION, foreign, "A", CONDITION), await questions.answerLetter(POLL, version, "A", CONDITION), posts()]).toEqual([null, null, []]);
      other.close();
      // The bottom moved under the sheet: its Send waits, the sheet stays as it was, and the words stay kept.
      still.moved();
      await sheet.send();
      expect([sheet.state.get(), posts()]).toEqual([{ letter: "A", text: CONDITION, line: null, sending: false, closed: false }, []]);
      await clock.advance(SETTLE_MS);
      // Send: one answer, with the letter and the condition, by the path `screen`, on the digest of the version on screen; the sheet has ended, and keeps nothing.
      await sheet.send();
      expect([sheet.state.get().closed, session.letters.of(STEWARD_QUESTION), posts().length]).toEqual([true, null, 1]);
      expect([sentBody(-1).choice, sentBody(-1).condition, sentBody(-1).path, sentBody(-1).display_digest]).toEqual(["A", CONDITION, "screen", await digestOfItem(version.item)]);
      // The question says where its answer is, as after a tap on its button.
      questions.refresh(stewardChat(), false);
      expect(only().screen.bar).toEqual({ type: "settled", line: "Sending A" });
      // A closed list sends nothing.
      questions.close();
      expect(await questions.answerLetter(STEWARD_QUESTION, version, "B", null)).toBeNull();
      expect(posts()).toHaveLength(1);
    });

    // What J60 leaves on the item's own screen, one tap away: Drop, Not a question and a steward's More. The pinned bar holds no control
    // for any of them, and the list has no press that writes one. (That the panel's screen hands the bar no Not a question is the drawing's
    // own case: test/ui/chat.test.ts.)
    it("aPinnedPanelStillOffersNoDropAndNoNotAQuestion", async () => {
      const steward = item("steward-ready", { context: null });
      await synced([stewardChat(), steward]);
      f.on("GET", wholeOf(STEWARD_QUESTION), whole("steward-ready", "THE QUESTION'S CONTEXT"));
      await drawn(stewardChat());
      const question = only(), own = question.screen.bar, bar = pinnedBar(question);
      if (own.type !== "options" || bar.type !== "options") throw new Error("no options bar");
      // hera enables the question's Drop and its More, and its own screen offers both: Drop in its menu, More on its bar.
      expect([question.screen.item.escapes.drop?.enabled, own.more]).toEqual([true, { title: "More", enabled: true }]);
      // The pinned bar is the options, their sheet, the letter Reply and no other escape: no More, and nothing that drops.
      expect([bar.more, bar.chat, bar.reply?.title, Object.keys(bar).sort()]).toEqual([null, null, "Reply (letter, condition)",
        ["armed", "buttons", "chat", "more", "moreSheet", "reply", "style", "type"]]);
      // No press on the panel sends anything by itself: Reply opens its sheet, Chat and More options open nothing here, and no Chat is held.
      expect([questions.opens(STEWARD_QUESTION, "reply"), questions.opens(STEWARD_QUESTION, "chat"), questions.moreOptions(STEWARD_QUESTION),
        await questions.chatAbout(STEWARD_QUESTION), posts()]).toEqual(["letterSheet", null, null, null, []]);
      // A question that needs the pane is pinned under the bar of its own screen, which is its reason alone: Not a question is a hand of that screen's.
      const needs = permission({ marks: { ...permission().marks, needs_pane: "Needs the pane until the router can answer this dialog" } });
      await synced([chatItem(), needs]);
      f.on("GET", wholeOf(PERMISSION), whole("permission-r8", "THE DIALOG'S CONTEXT", { asker: { ...item("permission-r8").asker, session_id: SESSION }, marks: needs.marks }));
      await drawn(chatItem());
      expect(pinnedBar(only())).toEqual({ type: "needsPane", reason: "Needs the pane until the router can answer this dialog" });
      expect([questions.opens(PERMISSION, "reply"), questions.moreOptions(PERMISSION), await questions.tapOption(PERMISSION, "1"), posts()]).toEqual([null, null, null, []]);
    });

    // John's words of 2026-12-03 took two kinds of item out of the Inbox's list: one that needs its terminal (J123: "I should never see
    // entries in the inbox that I cannot interact with") and whatever a steward or a conductor asks or says (J125: "Just omit all conductor
    // and steward messages altogether"). Both are words of the Inbox, and the stream's model says where a steward's are read instead: "on
    // that steward's or conductor's own screen". The pinned questions were read off the Inbox's own list, so for some hours a steward's
    // question was pinned over its chat no more, and nothing on the page answered it. A chat's screen pins what its asker asks, a row or not
    // (`unlisted` of the stream's model).
    it("whatTheInboxListsForNoRowIsStillPinnedOverItsAskersChat", async () => {
      const steward = item("steward-ready", { context: null });
      await synced([stewardChat(), steward]);
      f.on("GET", wholeOf(STEWARD_QUESTION), whole("steward-ready", "THE QUESTION'S CONTEXT"));
      await drawn(stewardChat());
      expect([session.stream.orderedIds, session.stream.unlisted.map((one) => one.id).sort(), only().id]).toEqual([[], [CHAT, STEWARD_QUESTION].sort(), STEWARD_QUESTION]);
      const needs = permission({ marks: { ...permission().marks, needs_pane: "Needs the pane until the router can answer this dialog" } });
      await synced([chatItem(), needs]);
      f.on("GET", wholeOf(PERMISSION), whole("permission-r8", "THE DIALOG'S CONTEXT", { asker: { ...item("permission-r8").asker, session_id: SESSION }, marks: needs.marks }));
      await drawn(chatItem());
      expect([session.stream.orderedIds, session.stream.unlisted.map((one) => one.id), only().id]).toEqual([[CHAT], [PERMISSION], PERMISSION]);
    });
  });

  it("everyOtherBarIsPinnedAsItIs", async () => {
    await drawn(chatItem());
    const question = only();
    for (const bar of [{ type: "needsPane", reason: "Answer at the terminal." }, { type: "settled", line: "Sending 1" }, { type: "resolved", line: "Answered in the pane: 2" },
      { type: "changed" }, { type: "loading" }] as const) expect(pinnedBar({ screen: { ...question.screen, bar } }), bar.type).toBe(bar);
  });

  // A resolved question's Next is the chat's own way on; collapsed, while John writes, its panel has none: the Next under the composer is the same one.
  it("aResolvedQuestionsNextIsOfferedOnlyWhileItsPanelIsWhole", () => {
    const resolved = { type: "resolved", line: "Answered in the pane: 2" } as const;
    expect(offersNext({ screen: { bar: resolved }, collapsed: null })).toBe(true);
    expect(offersNext({ screen: { bar: resolved }, collapsed: { command: null, wholeQuestion: false } })).toBe(false);
    for (const bar of [{ type: "settled", line: "Sending 1" }, { type: "changed" }, { type: "loading" }, { type: "needsPane", reason: "x" }] as const)
      expect(offersNext({ screen: { bar }, collapsed: null }), bar.type).toBe(false);
  });

  // John's own quick replies give way while a pinned panel offers options (core/chat/replies.ts): the screen asks here.
  it("thePinnedPanelsOfferOptionsWhileOneOfThemHasAnOptionsBar", async () => {
    expect(offersOptions([])).toBe(false);
    await drawn(chatItem());
    expect([only().screen.bar.type, offersOptions(questions.view.get())]).toEqual(["options", true]);
    // Answered: the bar says where the answer is, and no panel offers options.
    f.on("POST", ANSWER, { status: 202, json: ANSWERED });
    await questions.tapOption(POLL, "1");
    questions.refresh(chatItem(), false);
    expect([only().screen.bar.type, offersOptions(questions.view.get())]).toEqual(["settled", false]);
  });

  describe("what a press on Reply or Chat opens", () => {
    beforeEach(async () => {
      await synced([chatItem(), item("c17-poll-r6", { context: null }), permission()]);
      f.on("GET", wholeOf(POLL), whole("c17-poll-r6", "THE POLL'S CONTEXT"));
    });

    it("replyOpensTheTextSheetAndChatWhatItsQuestionHolds", async () => {
      await drawn(chatItem());
      expect(bars().map((bar) => bar[0])).toEqual([PERMISSION, POLL]);
      expect([questions.opens(POLL, "reply"), questions.opens(POLL, "chat")]).toEqual(["replySheet", "chatAbout"]);
      // The dialog has no Reply, and its Chat is No, then chat's sheet.
      expect([questions.opens(PERMISSION, "reply"), questions.opens(PERMISSION, "chat")]).toEqual([null, "noThenChatSheet"]);
      // A question the view does not list opens nothing.
      expect([questions.opens("qna:000000000001", "reply"), questions.opens("qna:000000000001", "chat")]).toEqual([null, null]);
      expect(posts()).toEqual([]);
    });

    // The pre-flight's D4: the pinned Chat and Reply openings refuse inside the wait.
    it("nothingOpensWhileTheBottomsControlsWait", async () => {
      questions.refresh(chatItem(), false);
      await settle();
      expect(only2().map((question) => question.waits)).toEqual([true, true]);
      expect([questions.opens(POLL, "reply"), questions.opens(POLL, "chat"), questions.opens(PERMISSION, "chat")]).toEqual([null, null, null]);
      await clock.advance(SETTLE_MS);
      expect([questions.opens(POLL, "reply"), questions.opens(POLL, "chat"), questions.opens(PERMISSION, "chat")]).toEqual(["replySheet", "chatAbout", "noThenChatSheet"]);
      // Whatever else shares the bottom moved it: the openings wait anew.
      still.moved();
      expect([questions.opens(POLL, "reply"), questions.opens(PERMISSION, "chat")]).toEqual([null, null]);
    });

    // John's J60: a steward's Reply opens its letter sheet on a pinned panel too. Its Chat would open the chat John is in, and opens nothing.
    it("aStewardsReplyOpensItsLetterSheetAndAChatThatWouldOpenThisChatOpensNothing", async () => {
      const steward = item("steward-ready", { context: null });
      await synced([stewardChat(), steward]);
      f.on("GET", wholeOf(STEWARD_QUESTION), whole("steward-ready", "THE QUESTION'S CONTEXT"));
      await drawn(stewardChat());
      expect(only().id).toBe(STEWARD_QUESTION);
      expect([questions.opens(STEWARD_QUESTION, "reply"), questions.opens(STEWARD_QUESTION, "chat")]).toEqual(["letterSheet", null]);
    });

    it("aWithheldVersionAndAClosedListOpenNothing", async () => {
      await synced([chatItem(), item("c17-positron", { context: null, asker: { ...item("c17-positron").asker, session_id: SESSION } })]);
      await drawn(chatItem());
      expect([only().id, only().shown]).toEqual([POSITRON, null]);
      expect([questions.opens(POSITRON, "reply"), questions.opens(POSITRON, "chat")]).toEqual([null, null]);
      await synced([chatItem(), item("c17-poll-r6", { context: null })]);
      f.on("GET", wholeOf(POLL), whole("c17-poll-r6", "THE POLL'S CONTEXT"));
      await drawn(chatItem());
      expect(questions.opens(POLL, "reply")).toBe("replySheet");
      questions.close();
      expect([questions.opens(POLL, "reply"), questions.opens(POLL, "chat")]).toEqual([null, null]);
    });
  });
});

describe("the questions a caller lists by a source of its own", () => {
  // The dashboard plan's pre-flight (E13). A session's and a steward's detail
  // draw their open items as these same questions, listed by the caller
  // (`refreshFrom`) where a chat lists those its asker pins: the source is
  // handed the items last listed and gives those to list now, each as the
  // session holds it. Everything after the source is the one path: the whole
  // copies, the version on screen, the wait, and what answers.
  const NOTICE = "page:0123456789abcdef0123456789abcdef";
  const notice = (): Item => item("notice-stall", { context: null });

  // The session's own snapshots of `ids`, in that order, less those it holds none of: what a caller's source lists.
  const held = (ids: readonly string[]): Item[] => ids.flatMap((id) => {
    const stored = session.stored(id);
    return stored === null ? [] : [stored];
  });

  it("nothingIsDrawnBeforeASourceIsSet", async () => {
    questions.takeNewVersion(POLL);
    questions.forgetPositronText();
    await session.changed(change({ items: [POLL], unread: [POLL] }));
    await settle();
    expect([questions.view.get(), readsOf(POLL), clock.pending]).toEqual([[], 0, 0]);
  });

  it("aCallersSourceListsItsItemsInItsOrderEachOnTheOnePath", async () => {
    await synced([chatItem(), poll(), permission(), notice()]);
    f.on("GET", wholeOf(NOTICE), whole("notice-stall", "THE NOTICE'S CONTEXT"));
    // The caller's own order, and a notice among them, which no chat pins.
    const handed: string[][] = [];
    const source = (ids: readonly string[]) => (drawn: readonly Item[]): Item[] => {
      handed.push(drawn.map((one) => one.id));
      return held(ids);
    };
    questions.refreshFrom(source([NOTICE, PERMISSION, POLL, "qna:000000000001"]));
    expect(questions.view.get().map((q) => [q.id, q.screen.bar.type, q.collapsed, q.waits])).toEqual(
      [[NOTICE, "notice", null, true], [PERMISSION, "options", null, true], [POLL, "options", null, true]]);
    await settle();
    expect([readsOf(NOTICE), readsOf(PERMISSION), readsOf(POLL)]).toEqual([1, 1, 1]);
    expect(questions.view.get().map((q) => q.screen.content.context)).toEqual(["THE NOTICE'S CONTEXT", "THE DIALOG'S CONTEXT", "THE POLL'S CONTEXT"]);
    // The source is asked at every drawing, and handed what was listed last: nothing at first, then its own list.
    expect([handed[0], handed.slice(1).every((ids) => ids.join() === [NOTICE, PERMISSION, POLL].join()), handed.length > 1]).toEqual([[], true, true]);
    handed.length = 0;
    questions.refreshFrom(source([POLL]));
    expect(handed).toEqual([[NOTICE, PERMISSION, POLL]]);
    expect(bars()).toEqual([[POLL, "options"]]);
    // The one path after the source: a tap inside the wait sends nothing, and one after it answers the version on screen.
    f.on("POST", ANSWER, { status: 202, json: ANSWERED });
    expect([only().waits, await questions.tapOption(POLL, "1")]).toEqual([true, null]);
    await clock.advance(SETTLE_MS);
    expect((await questions.tapOption(POLL, "1"))!.type).toBe("held");
    expect(sentBody(-1)).toMatchObject({ choice: "1", path: "screen", display_digest: POLL_DIGEST });
    expect(posts()).toHaveLength(1);
  });

  // X5 of W4's fix wave. A list whose panels draw nothing a snapshot lacks
  // says so (`snapshotServes`), a detail's (side/panels.ts), and asks for a
  // personal item whole only where its snapshot cannot be drawn and answered
  // as it stands. The default is not changed by it: a chat's pinned personal
  // question, and a caller's that does not say so, is still read whole, once,
  // for its context.
  it("aChatsPinnedPersonalQuestionIsStillReadWholeAndOnlyAListThatSaysSoIsServedByItsSnapshot", async () => {
    const chat = chatItem();
    questions.refresh(chat, false);
    await settle();
    expect([readsOf(POLL), only().screen.content.context]).toEqual([1, "THE POLL'S CONTEXT"]);
    // A caller's source on a list that says nothing of it, and on one that says no: the one path, a whole read each.
    for (const says of [undefined, false]) {
      await synced([chatItem(), poll()]);
      const list = new OpenQuestions(session, { now: clock.now, timeZone: "UTC", size: () => "standard", live: () => live, still: new BottomStill(clock.now),
        setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout, ...(says === undefined ? {} : { snapshotServes: says }) });
      list.refreshFrom(() => held([POLL]));
      await settle();
      expect([readsOf(POLL), list.view.get().map((q) => q.screen.content.context)], String(says)).toEqual([1, ["THE POLL'S CONTEXT"]]);
      list.close();
    }
    // One that says its snapshots serve: nothing is asked, the version is the snapshot's, and a tap answers it by its digest.
    await synced([chatItem(), poll()]);
    const serves = new OpenQuestions(session, { now: clock.now, timeZone: "UTC", size: () => "standard", live: () => live, still: new BottomStill(clock.now),
      setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout, snapshotServes: true });
    serves.refreshFrom(() => held([POLL]));
    await settle();
    expect([readsOf(POLL), serves.view.get().map((q) => [q.id, q.screen.bar.type, q.screen.content.context, q.shown?.item.display_digest])])
      .toEqual([0, [[POLL, "options", null, POLL_DIGEST]]]);
    f.on("POST", ANSWER, { status: 202, json: ANSWERED });
    await clock.advance(SETTLE_MS);
    expect((await serves.tapOption(POLL, "1"))!.type).toBe("held");
    expect(sentBody(-1)).toMatchObject({ choice: "1", path: "screen", display_digest: POLL_DIGEST });
    expect(readsOf(POLL)).toBe(0);
    serves.close();
  });

  // CC-236: a Pi poll's snapshot lacks the bridge's block, which its digest covers, so that it cannot be drawn and answered as it stands:
  // a list whose snapshots serve reads it whole, and its detail offers its options. Until then it said "Answer at the terminal.".
  it("aListWhoseSnapshotsServeReadsAPiPollWholeAndOffersItsOptions", async () => {
    const wholeBridge = bridgeItem(WARDEN, "protected");
    wholeBridge.display_digest = (await digestOfItem(wholeBridge))!;
    const row: Item = { ...wholeBridge, context: null };
    delete row.direct;
    await synced([chatItem(), row]);
    f.on("GET", wholeOf(BRIDGE_ID), { status: 200, json: { item: JSON.parse(JSON.stringify(wholeBridge)) as Record<string, unknown> } });
    const serves = new OpenQuestions(session, { now: clock.now, timeZone: "UTC", size: () => "standard", live: () => live, still: new BottomStill(clock.now),
      setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout, snapshotServes: true });
    serves.refreshFrom(() => held([BRIDGE_ID]));
    await settle();
    expect([readsOf(BRIDGE_ID), serves.view.get().map((q) => [q.id, q.screen.bar.type])]).toEqual([1, [[BRIDGE_ID, "options"]]]);
    serves.close();
  });

  // And a Positron one: the text that the session holds of it is its row's, read for the stream's rows (`GET /v1/items?ids=`), which lacks the
  // block too and is no whole copy of it. Once it is read whole the session holds that copy, and a detail opened again asks for nothing.
  it("aPositronPiPollIsReadWholeThoughTheSessionHoldsItsRowsText", async () => {
    const wholeBridge = bridgeItem(WARDEN, "protected", { positron: true });
    wholeBridge.display_digest = (await digestOfItem(wholeBridge))!;
    const row: Item = { ...wholeBridge, context: null };
    delete row.direct;
    const json = (of: Item): Record<string, unknown> => JSON.parse(JSON.stringify(of)) as Record<string, unknown>;
    await synced([chatItem(), withheldForm(row)]);
    f.on("GET", "/v1/items", { status: 200, json: { items: [json(row)] } });
    f.on("GET", wholeOf(BRIDGE_ID), { status: 200, json: { item: json(wholeBridge) } });
    session.setVisible(true);
    await settle();
    const text = session.heldText(BRIDGE_ID);
    expect([text?.withheld, text?.options?.length, text?.direct, readsOf(BRIDGE_ID)]).toEqual([false, 2, undefined, 0]);
    for (const opened of ["first", "again"]) {
      const serves = new OpenQuestions(session, { now: clock.now, timeZone: "UTC", size: () => "standard", live: () => live, still: new BottomStill(clock.now),
        setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout, snapshotServes: true });
      serves.refreshFrom(() => held([BRIDGE_ID]));
      await settle();
      expect([readsOf(BRIDGE_ID), serves.view.get().map((q) => [q.id, q.screen.bar.type])], opened).toEqual([1, [[BRIDGE_ID, "options"]]]);
      serves.close();
    }
  });

  it("aCallersSourceNeverCollapsesAPanelAndTheChatsRuleStandsAfterIt", async () => {
    const chat = chatItem();
    // John writes in the chat: its panel is collapsed.
    questions.refresh(chat, true);
    await settle();
    expect([only().collapsed, readsOf(POLL)]).toEqual([{ command: null, wholeQuestion: false }, 1]);
    // A caller's source knows no writing: the panel is whole.
    questions.refreshFrom(() => held([POLL]));
    expect([only().id, only().collapsed]).toEqual([POLL, null]);
    // hera's word that the poll changed draws by the source that stands, with no one's refresh.
    f.on("GET", wholeOf(POLL), whole("c17-poll", "THE POLL'S LATER CONTEXT", { rev: 2 }));
    await session.changed(change({ items: [POLL], unread: [POLL] }));
    await settle();
    expect([only().collapsed, only().screen.content.context, readsOf(POLL)]).toEqual([null, "THE POLL'S LATER CONTEXT", 2]);
    // The chat's own rule, as before: those its asker pins, collapsed while he writes.
    questions.refresh(chat, true);
    expect([only().id, only().collapsed]).toEqual([POLL, { command: null, wholeQuestion: false }]);
  });

  describe("Mark read", () => {
    const READ = wholeOf(NOTICE) + "/read";
    const text = JSON.parse(fixture("positron-text")) as { title: string; ask: string; options: ItemOption[] };

    beforeEach(async () => {
      await synced([chatItem(), poll(), notice(), item("c17-positron", { context: null })]);
      f.on("GET", wholeOf(NOTICE), whole("notice-stall", "THE NOTICE'S CONTEXT"));
      f.on("GET", wholeOf(POSITRON), whole("c17-positron", "SHARD CONTEXT WORDS", { withheld: false, ask: text.ask, options: text.options }));
      f.on("POST", READ, { status: 202, json: { ...ACCEPTED, hold_id: H, op: "read", target: NOTICE } });
    });

    // A notice's Next on a detail: the item is marked read on the version on screen, a held write of the flow's, with its line and Undo on the strip.
    it("aNoticeIsMarkedReadOnTheVersionOnScreen", async () => {
      questions.refreshFrom(() => held([NOTICE, POLL]));
      await settle();
      await clock.advance(SETTLE_MS);
      expect(await questions.markRead(NOTICE)).toEqual({ type: "held", holdId: H });
      expect([posts().map((r) => r.path), withoutWriteId(new TextDecoder().decode(posts()[0]!.body))]).toEqual([[READ], "{\"hold_ms\":3000,\"read\":true,\"reason\":\"read\"}"]);
      expect(session.flow.strip.get()).toMatchObject({ text: "Marked read \u00B7 director \u00B7 Undo", undoable: true });
    });

    // It refuses exactly where a tap on an option does: inside the wait, for an item the view does not list, while the version is withheld, and once the list is closed.
    it("nothingIsMarkedReadWhereATapWouldAnswerNothing", async () => {
      questions.refreshFrom(() => held([NOTICE, POSITRON]));
      await settle();
      expect([only2()[0].waits, await questions.markRead(NOTICE)]).toEqual([true, null]);
      await clock.advance(SETTLE_MS);
      // The poll is not listed; the Positron poll is withheld, the page being hidden.
      expect([only2()[1].shown, await questions.markRead(POLL), await questions.markRead(POSITRON), await questions.markRead("qna:000000000001")]).toEqual([null, null, null, null]);
      questions.close();
      expect(await questions.markRead(NOTICE)).toBeNull();
      expect(posts()).toEqual([]);
    });
  });
});

// The review of the item-read mend, F1: the questions pinned over a chat are all before John, so a read of one that hera refuses for its rate, twice, says hera's line.
describe("the questions pinned over a chat's composer: a read hera refused for its rate", () => {
  it("aPinnedQuestionsReadRefusedTwiceSaysHerasLineAndIsNotAskedAgainByItself", async () => {
    const limited = (waitS: number): Scripted => ({ status: 429, json: { error: { code: "rate_limited", reason: "Too many requests: wait " + String(waitS) + " s.",
      args: { n: waitS }, retry_after_s: waitS } } });
    const refusals = [limited(2), limited(1)];
    f.on("GET", wholeOf(POLL), () => refusals.shift() ?? whole("c17-poll", "THE POLL'S CONTEXT"));
    const chat = chatItem();
    questions.refresh(chat, false);
    await settle();
    await clock.advance(2_000);
    session.tick(clock.now());
    await settle();
    expect([readsOf(POLL), session.line.get()]).toEqual([2, "Too many requests: wait 1 s."]);
    for (let second = 0; second < 10; second += 1) {
      await clock.advance(1_000);
      session.tick(clock.now());
      questions.refresh(chat, false);
      await settle();
    }
    expect(readsOf(POLL), "no timer and no drawing asks again").toBe(2);
  });
});
