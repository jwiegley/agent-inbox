// The answer, from the tap to its outcome (S6.5 to S6.8, S9.5, C3.1, C3.3,
// C11.2): the shown version's digest, the strip at the tap, the hold and its
// Undo, the lost and the unreadable 202, and what a sync then says. Groups of
// tests, each named for where its tests come from.
//
// The first is the plan's own cases. The others are named for Swift files:
// an item is the item of that id as the sample of that name serves it; a
// moment is a number of milliseconds; the item handed to `answer` is the
// version a screen's copies show of it (the design, 7.6); the connection,
// offline or not, is a boolean; hera's answers are scripted, and what a sync
// would bring is handed to `itemsChanged` and `holdsChanged` as hera serves
// it. There is one origin, so a call that is lost is sent once. The last
// group is this client's own.
//
// The line an Undo shows while hera cannot be heard is `Offline`: this flow
// is told whether hera is heard and not when it last was.
//
// The gateway is the judge of an item's document (digest.ts): a router card
// without its fingerprint or its row id has one, and is answered, and the
// item with no document is the one with no options at all.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7", the check mark "\u2713", the warning sign "\u26A0".
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import { optionFor } from "../../../src/core/app/keyMap";
import { digestOfItem } from "../../../src/core/digest";
import { historyActions } from "../../../src/core/history/days";
import { answerBar } from "../../../src/core/item/answerBar";
import type { AnswerBar } from "../../../src/core/item/answerBar";
import { AnswerFlow, HEARD_MARGIN_MS, RESEND_TRY_MS, RESEND_WAIT_MOST_S, RESEND_WITHIN_MS, stripTitle } from "../../../src/core/item/answerFlow";
import type { FlowDeps, FlowResult } from "../../../src/core/item/answerFlow";
import type { FormAnswer } from "../../../src/core/item/wholeForm";
import { ItemCopies } from "../../../src/core/item/copies";
import type { Shown } from "../../../src/core/item/copies";
import { holdMs } from "../../../src/core/item/hold";
import { shownScreen } from "../../../src/core/item/itemScreen";
import { AFTER_HOLD_MS, offersUndoOfHold, stripLine, withoutUndo } from "../../../src/core/item/strip";
import type { Strip, StripTone } from "../../../src/core/item/strip";
import * as L from "../../../src/core/lines";
import { GatewayClient, GatewayError } from "../../../src/core/net/client";
import { HerasClock } from "../../../src/core/net/herasClock";
import { DraftStore } from "../../../src/core/store/drafts";
import { openDb, requested } from "../../../src/core/store/db";
import { Outbox } from "../../../src/core/store/outbox";
import { NO_MARKS } from "../../../src/core/stream/local";
import { presentRow } from "../../../src/core/stream/row";
import type { Hold } from "../../../src/core/wire/events";
import { isUuid, newUuid } from "../../../src/core/wire/ids";
import type { Answer, Item, Receipt } from "../../../src/core/wire/item";
import { formatWireTime, parseWireTime } from "../../../src/core/wire/time";
import { TestClock, settle } from "../../support/clock";
import { GENERATOR_B64URL, T0, scalarOneKey } from "../../support/keys";
import { TestLocks } from "../../support/locks";
import { from, item, manifest } from "../../support/pages";
import { ORIGIN, ScriptedFetch } from "../../support/scriptedFetch";
import type { Answer as Scripted } from "../../support/scriptedFetch";
import { DEVICE, answerOf, deletes, gate, holdOf, refuses, show, until } from "../../support/session";
import { wholeOf } from "../../support/session";
import { BRIDGE_ID, bridgeItem, listed, SERIES, seriesItem, WARDEN } from "../../support/bridge";

const STREAM = manifest("stream-basic"), DIALOGS = manifest("dialog-basic"), DECLARED = manifest("declared-basic"), FLEET = manifest("fleet-basic");

// The item `id` of stream-basic, with the keys of `overrides` in place of its own.
function sample(id: string, overrides: Partial<Item> = {}): Item {
  return from(STREAM, id, overrides);
}

// The Swift tests' items of stream-basic, by their ids: the routine router
// card, ares-pipeline's; the risky yes or no; the Positron poll, withheld;
// the risky dialog that needs the pane; the steward's question that is ready;
// clio's menu, routine.
const POLL = "qna:2b3b5c56de32", YESNO = "qna:4a5b6c7d8e9f", POSITRON = "qna:7d0e4b1c9a2f", DIALOG = "qna:9f3c0d1e2a4b";
const STQ = "stq:ingest-steward:ingest-2", MENU = "qna:c1c2c3c4c5c6";

// `of` as hera serves it once nothing sends it to the pane: the sample
// d3-permission carries the mark, and an item that needs the pane is refused
// before the device asks whether hera can be reached.
function actable(of: Item): Item {
  return { ...of, marks: { ...of.marks, needs_pane: null } };
}

// `of` as hera serves an item whose options have no labels: each is named by its key.
const unlabelled = (of: Item): Item => ({ ...of, options: (of.options ?? []).map((option) => ({ ...option, label: null })) });

// The poll's answer call, the flow's one new id in the plan's cases, hold ids, and hera's 202 for that answer.
const ANSWER = "/v1/items/qna:2b3b5c56de32/answer";
const A = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10";
const H = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", H2 = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", H3 = "9b2d7e4f-1a3c-4e5b-8d6f-7a8b9c0d1e2f";
const ACCEPTED = { hold_id: H, due_at: "2026-11-07T22:20:08.000Z", op: "answer", target: "qna:2b3b5c56de32", answer_id: A, message_id: null, replayed: false,
  receipt: { state: "held", code: null, text: "Answered 1 \u00B7 ares-pipeline \u00B7 Undo", at: "2026-11-07T22:20:05.000Z" } };

// The lines the cases name more than once.
const UNCERTAIN = "Uncertain: check the session", OFFLINE = "Offline", QUEUED = "Queued: sends when hera answers";
// The poll's line for its first option names the option by its label (the owner's word of 2026-12-02); KEY_LINE is the
// line of the same poll served with no labels, which names the key, and whose place hera's held line takes.
const TOO_LATE = "Too late to undo: already sent.", RECORDED = "\u2713 Recorded", POLL_LINE = "Answered File (2) only \u00B7 ares-pipeline \u00B7 Undo";
const KEY_LINE = "Answered 1 \u00B7 ares-pipeline \u00B7 Undo";
// What a proxy between the page and hera answers for a gateway it cannot reach: a page of its own, and no body of C0.6's.
const BAD_GATEWAY = "<html><head><title>502 Bad Gateway</title></head><body><center><h1>502 Bad Gateway</h1></center><hr><center>nginx</center></body></html>";

// hera's 202 for an answer under the hold `holdId`, due 3 s after T0, with no receipt, and the keys of `over` in place of those.
function accepted(holdId: string, over: Record<string, unknown> = {}): Scripted {
  return { status: 202, json: { hold_id: holdId, due_at: "2026-11-07T22:20:08.000Z", op: "answer", target: POLL, answer_id: null, message_id: null,
    replayed: false, receipt: null, ...over } };
}

// A held receipt whose line is `text`.
const heldReceipt = (text: string): Receipt => ({ state: "held", code: null, text, at: null });

// The 200 of `DELETE /v1/holds/{id}`.
function cancelled(holdId: string, target: string = POLL): Scripted {
  return { status: 200, json: { hold_id: holdId, state: "cancelled", op: "answer", target } };
}

// A flow over a scripted hera, a clock, and stores of its own.
interface World {
  f: ScriptedFetch;
  clock: TestClock;
  outbox: Outbox;
  flow: AnswerFlow;
  // What the flow reads at every write, changed between writes.
  knobs: { offline: boolean; holdMs: number };
}

// A world of its own: a real client for the device 7c1e2b9a40d3 over the
// scripted fetch, an outbox and drafts on a fresh database, a lock port, a
// hold of 3 s, hera heard, and the clock at `at` in UTC. `over` stands in
// place of the flow's own dependencies.
async function world(over: Partial<FlowDeps> = {}, at: number = T0): Promise<World> {
  const f = new ScriptedFetch(), clock = new TestClock(at), knobs = { offline: false, holdMs: 3000 };
  const identity = { deviceId: DEVICE, privateKey: await scalarOneKey(), point: GENERATOR_B64URL };
  const client = new GatewayClient({ fetch: f.fetch, origin: ORIGIN, identity: async () => identity, now: clock.now, setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout });
  const db = await openDb(new IDBFactory());
  const outbox = over.outbox ?? new Outbox(db, DEVICE);
  const flow = new AnswerFlow({ client, outbox, drafts: new DraftStore(db), locks: new TestLocks().port(), holdMs: () => knobs.holdMs,
    offline: () => knobs.offline, now: clock.now, timeZone: "UTC", deviceId: DEVICE, ...over });
  await flow.start();
  return { f, clock, outbox, flow, knobs };
}

// An outbox a test can stop: while `keep` is set it removes nothing, as a
// store that cannot write; while `refuse` is set it takes nothing; an
// answer waits at `gate`, when there is one, before it goes in; and the mark
// of a send tried waits at `marking`, when there is one, and is then not
// written, as by a store that cannot write. `asked` counts the answers it was
// asked to take.
class StoppableOutbox extends Outbox {
  keep = false;
  refuse = false;
  gate: Promise<void> | null = null;
  marking: Promise<void> | null = null;
  asked = 0;

  override async markTried(id: string): Promise<boolean> {
    if (this.marking === null) return super.markTried(id);
    await this.marking;
    throw new Error("kept");
  }

  override async remove(id: string): Promise<void> {
    if (this.keep) throw new Error("kept");
    return super.remove(id);
  }

  override async take(id: string): Promise<boolean> {
    if (this.keep) throw new Error("kept");
    return super.take(id);
  }

  override async enqueueAnswer(...given: Parameters<Outbox["enqueueAnswer"]>): Promise<void> {
    this.asked += 1;
    if (this.gate !== null) await this.gate;
    if (this.refuse) throw new Error("refused");
    return super.enqueueAnswer(...given);
  }
}

async function stoppableOutbox(): Promise<StoppableOutbox> {
  return new StoppableOutbox(await openDb(new IDBFactory()), DEVICE);
}

// The body of the request `i` that `f` was sent.
function bodyOf(f: ScriptedFetch, i: number): Record<string, unknown> {
  return JSON.parse(new TextDecoder().decode(f.requests[i]!.body)) as Record<string, unknown>;
}

// The POSTs `f` was sent, in order, as their places among its requests, and
// the answer id of its first POST.
const posts = (f: ScriptedFetch): number[] => f.requests.flatMap((request, i) => (request.method === "POST" ? [i] : []));
function firstAnswerId(f: ScriptedFetch): string {
  const first = posts(f)[0];
  if (first === undefined) throw new Error("no POST was sent");
  return String(bodyOf(f, first).answer_id);
}

// Waits until `f` has been sent `count` requests: the call is out, at its gate or answered.
const arrived = (f: ScriptedFetch, count: number): Promise<void> => until(() => f.requests.length >= count);

// Every record of the store `outbox` of `db`, as IndexedDB holds it, the mark of a send tried among its keys.
const recordsIn = (db: IDBDatabase): Promise<unknown[]> => requested(db.transaction("outbox").objectStore("outbox").getAll());

// The marks of `w`'s flow, as arrays.
const sending = (w: World): string[] => [...w.flow.marks.get().sending];
const queued = (w: World): string[] => [...w.flow.marks.get().queued];

// The strip of an outcome or a refusal: `text` on `target` for 2 s from `w`'s now, with no Undo.
function outcome(w: World, text: string, target: string, tone: StripTone = "neutral"): Strip {
  return { text, undoable: false, tone, target, untilMs: w.clock.now() + 2000, holdId: null };
}

// The strip of a line that says an answer did not go (John's word of 2026-12-05): `text` on `target` in the danger's tone, with the control that opens
// the item again, come at `w`'s now and for no set time.
function standing(w: World, text: string, target: string): Strip {
  return { text, undoable: false, tone: "danger", target, untilMs: null, holdId: null, opens: target, sinceMs: w.clock.now() };
}
// What such a line names the answer `key` to `it` by, as the strip named it in its hold: the option's label, and the title.
const saidOf = (it: Item, key: string): string => L.optionSaid(key, it.options?.find((option) => option.key === key)?.label ?? null);
const notSentLine = (it: Item, key: string, why: string): string => L.answerNotSent(saidOf(it, key), stripTitle(it), why);
const noReplyLine = (it: Item, key: string): string => L.answerNoReply(saidOf(it, key), stripTitle(it));
// The strip of the answer `key` to `it` while its tap waits for the page's arrival: in the hold's form, with its Undo, for no set time.
const waitingStrip = (it: Item, key: string): Strip =>
  ({ text: L.answerWaitingForHera(saidOf(it, key), stripTitle(it)), undoable: true, tone: "neutral", target: it.id, untilMs: null, holdId: null });

// The Queued strip on `target`, with Undo for 2 s from `w`'s now.
function queuedStrip(w: World, target: string): Strip {
  return { text: QUEUED, undoable: true, tone: "neutral", target, untilMs: w.clock.now() + 2000, holdId: null };
}

// `it` with C1.2's Answer of this device under `receipt`: the answer `answerId`, given on the screen, of the option 1.
function withAnswer(it: Item, receipt: Receipt, answerId: string | null = A, over: Partial<Answer> = {}): Item {
  return { ...it, answer: { answer_id: answerId, by: "app", device_id: DEVICE, via: null, path: "screen", choice: "1", choices: null, condition: null, text: null,
    given_at: "2026-11-07T22:20:05.000Z", hold_id: null, due_at: null, receipt, decision: null, ...over } };
}

// The item `id` of stream-basic out of the stream, with the app's answer `answerId` standing at `state`, whose line is `text`.
function settled(id: string, answerId: string | null, state: string, text: string | null): Item {
  return withAnswer(sample(id, { stream: null }), { state, code: null, text, at: null }, answerId);
}

// The item `id` of stream-basic holding the app's answer `answerId` in its hold `holdId`, as a sync shows it.
function heldAnswer(w: World, id: string, answerId: string | null, holdId: string): Item {
  return withAnswer(sample(id, { stream: null, state: "held" }), heldReceipt(POLL_LINE), answerId,
    { hold_id: holdId, due_at: formatWireTime(w.clock.now() + 3000) });
}

// The answer hold `id` on `target`, placed by this device, in `state`, due 3 s from `w`'s now, with the keys of `over` in place of those.
function hold(w: World, id: string, target: string, state: string, over: Partial<Hold> = {}): Hold {
  return { hold_id: id, device_id: DEVICE, op: "answer", target, targets: null, state, due_at: formatWireTime(w.clock.now() + 3000), reason: null, ...over };
}

// hera holds the answer `answerId` to `id` under `holdId`: its two frames as
// hera sends them, each a change of its own, the hold's and then the item's,
// which names the answer id beside the hold. A hold alone is never taken for
// an answer, since every window of the browser is this device and the hold
// names no answer id (the design, 7.8); the Swift's flow, one process for a
// device, takes it from the hold's frame.
function heraHolds(w: World, id: string, answerId: string, holdId: string): void {
  w.flow.holdsChanged([hold(w, holdId, id, "held")], null);
  w.flow.itemsChanged([heldAnswer(w, id, answerId, holdId)], null);
}

// Why hera dropped a hold: `text`, as the gateway's restart leaves it.
function because(w: World, text: string): Pick<Hold, "reason"> {
  return { reason: { code: "not_sent_restart", text, at: formatWireTime(w.clock.now()) } };
}

// hera's `server_time` `seconds` after `w`'s now, when the requests of a test began.
const syncedAfter = (w: World, seconds: number): string => formatWireTime(w.clock.now() + seconds * 1000);

describe("the answer flow: the plan's own cases", () => {
  let f: ScriptedFetch;
  let clock: TestClock;
  let outbox: Outbox;
  let flow: AnswerFlow;
  let offline: boolean;
  let version: Shown<Item>;
  const sentBody = (i: number): Record<string, unknown> => bodyOf(f, i);

  beforeEach(async () => {
    offline = false;
    ({ f, clock, outbox, flow } = await world({ offline: () => offline, newId: () => A }));
    version = new ItemCopies().show(item("c17-poll"));
  });

  it("tapHoldsThenShowsTheOutcome", async () => {
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    const tap = flow.answer(version, "1", null, "screen");
    expect(flow.strip.get()).toEqual({ text: "Answered File (2) only \u00B7 ares-pipeline \u00B7 Undo", undoable: true, tone: "neutral", target: "qna:2b3b5c56de32", untilMs: null, holdId: null });
    expect([...flow.marks.get().sending]).toEqual(["qna:2b3b5c56de32"]);              // at once, before any answer
    expect(await tap).toEqual({ type: "held", holdId: H });
    expect(sentBody(0)).toEqual({ answer_id: A, choice: "1", condition: null, display_digest: "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a",
      given_at: "2026-11-07T22:20:05.000Z", hold_ms: 3000, outbox: false, path: "screen" });
    expect(flow.strip.get()).toMatchObject({ undoable: true, untilMs: T0 + 3000, holdId: H });
    const recorded = { state: "recorded", code: null, text: "\u2713 Recorded", at: "2026-11-07T22:20:09.000Z" };
    flow.itemsChanged([withAnswer(item("c17-poll", { stream: null, state: "answered" }), recorded)], null);
    expect(flow.strip.get()).toMatchObject({ text: "\u2713 Recorded", undoable: false, tone: "success", untilMs: T0 + 2000 });
    expect(flow.marks.get().sending.size).toBe(0);
    await clock.advance(2000); flow.tick(clock.now());
    expect(flow.strip.get()).toBeNull();
  });

  // Review Focus 1. The store holds a newer snapshot of the item, which hera
  // serves under another digest, when the tap is handled. The flow keeps no
  // snapshot of an item it has no write on, so what could send the newer
  // one's digest is what hands the flow its version: here the copies that
  // showed John the first one are asked to show the newer snapshot, as a
  // screen drawn again would ask them, and the tap carries what they give.
  // The newer snapshot's digest differs from the shown version's, and the one
  // sent is the shown version's. The same through a session and the item
  // screen's model is `aTapAnswersTheVersionOnScreenThoughTheSessionHoldsANewerSnapshot`
  // (screenModel.test.ts).
  it("theDigestSentIsTheShownVersionsNotTheNewerSnapshots", async () => {
    const D1 = "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a";
    const copies = new ItemCopies();
    const read = copies.show(item("c17-poll"));                                         // the version John read
    const newer = item("c17-poll", { rev: 2, ask: "Write both migrations now?", display_digest: "1".repeat(64) });
    flow.itemsChanged([newer], null);                                                   // the flow has seen the newer snapshot
    const onScreen = copies.show(copies.shown(newer.id, newer)!);                       // and the store holds it as the tap is handled
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    await flow.answer(onScreen, "1", null, "screen");
    expect([await digestOfItem(read.item), await digestOfItem(newer) === D1]).toEqual([D1, false]);   // the two versions' digests differ
    expect(sentBody(0).display_digest).toBe(D1);                                        // D1: what John read
    expect(sentBody(0).display_digest).not.toBe(await digestOfItem(newer));
    expect(sentBody(0).display_digest).not.toBe("1".repeat(64));                          // and never a served value sent back
  });

  // hera's word that an item changed reaches whoever shows the item, so that
  // it is read again (the plan's reading after 409 `item_changed`); no other
  // refusal says so.
  it("aRefusalForAChangedItemNamesItsItem", async () => {
    const named: string[] = [];
    ({ f, flow } = await world({ newId: () => A, onItemChanged: (itemId) => named.push(itemId) }));
    f.on("POST", ANSWER, refuses(409, "item_changed", "Item changed: look again."));
    expect(await flow.answer(version, "1", null, "screen")).toEqual({ type: "refused", line: "Item changed: look again." });
    expect(named).toEqual(["qna:2b3b5c56de32"]);
    f.on("POST", ANSWER, refuses(409, "already_answered", "Already answered in the pane: 2"));
    expect(await flow.answer(version, "1", null, "screen")).toEqual({ type: "refused", line: "Already answered in the pane: 2" });
    expect(named).toEqual(["qna:2b3b5c56de32"]);
    // The code is 409's: another status under the same word names nothing.
    f.on("POST", ANSWER, refuses(503, "item_changed", "Item changed: look again."));
    await flow.answer(version, "1", null, "screen");
    expect(named).toEqual(["qna:2b3b5c56de32"]);
  });

  it("eachLocalRefusalInItsOrder", async () => {
    const show = (it: Item) => new ItemCopies().show(it);
    expect(await flow.answer(show(item("d3-permission", { kind: "survey" })), "1", null, "swipe")).toEqual({ type: "refused", line: "Answer at the terminal." });
    expect(await flow.answer(show(item("d3-permission")), "1", null, "swipe")).toEqual({ type: "refused", line: "Risky: answer it on the item screen." });
    expect(await flow.answer(show(item("declared-poll")), "A", null, "swipe")).toEqual({ type: "refused", line: "Risky: answer it on the item screen." });
    expect(await flow.answer(show(item("c17-positron")), "1", null, "screen")).toEqual({ type: "refused", line: "Answer at the terminal." });
    flow.close();
    expect(await flow.answer(version, "1", null, "screen")).toEqual({ type: "refused", line: "This device was revoked." });
    expect(f.requests).toEqual([]);
  });

  // The plan's `d3-permission` is the sample without its `needs the pane`
  // mark (`actable`), here and in the next case: with the mark the tap is
  // refused a step earlier, with `Answer at the terminal.`, hera reachable or not.
  it("offlineARiskyAnswerIsRefusedAtTheTapAndNothingIsKept", async () => {
    offline = true;
    for (const [name, key] of [["d3-permission", "1"], ["declared-poll", "A"]] as const)
      expect(await flow.answer(new ItemCopies().show(actable(item(name))), key, null, "screen")).toEqual({ type: "refused", line: "Offline: answer it when hera is reachable." });
    const fetched = { ...item("c17-poll"), positron: true };                              // a Positron item's fetched copy, routine
    expect(await flow.answer(new ItemCopies().show(fetched), "1", null, "screen")).toMatchObject({ type: "refused" });
    expect([await outbox.all(), f.requests, flow.marks.get().queued.size]).toEqual([[], [], 0]);
    expect(await flow.answer(version, "1", null, "screen")).toEqual({ type: "queued" });  // the one answer that may wait
    expect(flow.strip.get()).toMatchObject({ text: "Queued: sends when hera answers", undoable: true, untilMs: T0 + 2000 });
    expect((await outbox.all()).map((e) => [e.id, e.given_at])).toEqual([[A, "2026-11-07T22:20:05.000Z"]]);
  });

  it("aLostRiskyAnswerIsUncertainAndNeverQueued", async () => {
    f.on("POST", "/v1/items/qna:9f3c0d1e2a4b/answer", { fail: true });
    const risky = new ItemCopies().show(actable(item("d3-permission")));
    expect(await flow.answer(risky, "1", null, "screen")).toEqual({ type: "uncertain", line: "Uncertain: check the session" });
    expect(await outbox.all()).toEqual([]);
    expect([...flow.marks.get().sending]).toEqual(["qna:9f3c0d1e2a4b"]);                 // hera may hold it: a sync settles it, nothing sends it again
    // The strip names the answer and its session, and says what the device knows: no reply, so it may not have been sent.
    expect(flow.strip.get()).toMatchObject({ text: "No reply from hera \u00B7 " + saidOf(risky.item, "1") + " \u00B7 " + stripTitle(risky.item) + " \u00B7 it may not have been sent",
      tone: "danger", undoable: false, untilMs: null, opens: "qna:9f3c0d1e2a4b" });
  });

  it("undoInsideTheHold", async () => {
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    f.on("DELETE", "/v1/holds/" + H, { status: 200, json: { hold_id: H, state: "cancelled", op: "answer", target: "qna:2b3b5c56de32" } });
    await flow.answer(version, "1", null, "screen");
    expect(await flow.undo()).toEqual({ type: "undone" });
    expect([flow.strip.get(), flow.marks.get().sending.size]).toEqual([null, 0]);
    expect(await flow.undo()).toEqual({ type: "nothing" });
  });
});

describe("AnswerFlowTests.swift", () => {
  // The strip's `{title}` follows the row's rule: `Positron item` only for a
  // withheld Positron item; a personal item cut to its withheld form keeps
  // its session's title. The last line is this client's: an item that gives
  // no title is named by its id.
  it("theStripsTitleIsPositronItemOnlyForAWithheldPositronItem", () => {
    const cut = sample(POLL, { withheld: true, positron: false });
    const positron = { ...cut, positron: true };
    expect([stripTitle(cut), stripTitle(positron)]).toEqual(["ares-pipeline", "Positron item"]);
    expect(stripTitle({ ...cut, asker: { ...cut.asker, title: null } })).toBe(POLL);
  });

  // The Swift's own order, the hold ending before the receipt comes: the
  // item stays `sending` until its receipt settles it. The plan's case of
  // this name stands in the block above. The strip went at the hold's end
  // there, and stood empty until the receipt; since John's word of
  // 2026-12-02 (the page flickers as he presses its buttons) it keeps its
  // line, without the Undo, until the outcome takes its place.
  it("tapHoldsThenShowsTheOutcome", async () => {
    const w = await world();
    w.f.on("POST", ANSWER, accepted(H));
    expect(await w.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "held", holdId: H });
    expect(w.flow.strip.get()).toMatchObject({ text: POLL_LINE, undoable: true });
    expect(sending(w)).toEqual([POLL]);
    const body = bodyOf(w.f, 0);
    expect([body.hold_ms, body.path, body.outbox]).toEqual([3000, "screen", false]);
    expect(body.display_digest).toBe("3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a");
    expect(isUuid(String(body.answer_id))).toBe(true);
    const done = withAnswer(sample(POLL, { stream: null, state: "answered" }), { state: "recorded", code: null, text: RECORDED, at: null }, String(body.answer_id));
    const due = w.flow.strip.get()!.untilMs!;
    await w.clock.advance(3100); w.flow.tick(w.clock.now());
    expect([w.flow.strip.get(), sending(w)]).toEqual([{ text: withoutUndo(POLL_LINE), undoable: false, tone: "neutral", target: POLL, untilMs: due + AFTER_HOLD_MS, holdId: null }, [POLL]]);
    // Its Undo is over with the hold: nothing is undone, and nothing is asked of hera.
    expect([await w.flow.undo(), w.f.requests.length]).toEqual([{ type: "nothing" }, 1]);
    w.flow.itemsChanged([done], null);
    expect(w.flow.strip.get()).toMatchObject({ text: RECORDED, tone: "success" });
    expect(sending(w)).toEqual([]);
    w.flow.tick(w.clock.now() + 2100);
    expect(w.flow.strip.get()).toBeNull();
  });

  it("undoInsideTheHold", async () => {
    const w = await world();
    w.f.on("POST", ANSWER, accepted(H));
    w.f.on("DELETE", holdOf(H), cancelled(H));
    await w.flow.answer(show(sample(POLL)), "1", null, "screen");
    await w.flow.undo();
    expect(w.f.requests.at(-1)?.method).toBe("DELETE");
    expect([w.flow.strip.get(), sending(w)]).toEqual([null, []]);
  });

  // A gate holds the POST, so the Undo lands before its 202.
  it("undoBeforeThe202", async () => {
    const w = await world();
    const posted = gate(w.f, "POST", ANSWER, accepted(H));
    w.f.on("DELETE", holdOf(H), cancelled(H));
    const answering = w.flow.answer(show(sample(POLL)), "1", null, "screen");
    await arrived(w.f, 1);
    expect(await w.flow.undo()).toEqual({ type: "waiting" });
    posted.open();
    await answering;
    expect(w.f.requests.map((request) => request.method)).toEqual(["POST", "DELETE"]);
  });

  it("riskyNeverFromASwipe", async () => {
    const w = await world();
    expect(await w.flow.answer(show(sample(YESNO)), "1", null, "swipe")).toEqual({ type: "refused", line: "Risky: answer it on the item screen." });
    expect(w.f.requests).toEqual([]);
  });

  it("alreadyAnsweredNamesTheWinner", async () => {
    const w = await world();
    w.f.on("POST", ANSWER, { status: 409, json: { error: { code: "already_answered", reason: "Already answered on Discord: 2.", args: { key: "2" }, retry_after_s: null },
      winner: { by: "discord", device_id: null, via: null, choice: "2", at: "2026-11-07T22:19:58.000Z" } } });
    expect(await w.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "refused", line: "Already answered on Discord: 2." });
    expect(w.flow.strip.get()).toEqual(standing(w, "Not sent \u00B7 File (2) only \u00B7 ares-pipeline \u00B7 Already answered on Discord: 2.", POLL));
    expect(sending(w)).toEqual([]);
  });
});

// The poll answered, undone before the 202, and the request lost, with the
// DELETE of `holdId` scripted: the world, and the answer's id.
async function lostAfterUndo(holdId: string = H, at: number = T0): Promise<{ w: World; answerId: string }> {
  const w = await world({}, at);
  const posted = gate(w.f, "POST", ANSWER, { fail: true });
  w.f.on("DELETE", holdOf(holdId), cancelled(holdId));
  const answering = w.flow.answer(show(sample(POLL)), "1", null, "screen");
  await arrived(w.f, 1);
  await w.flow.undo();
  posted.open();
  expect(await answering).toEqual({ type: "uncertain", line: OFFLINE });
  return { w, answerId: firstAnswerId(w.f) };
}

describe("AnswerFlowContractTests.swift", () => {
  // An answer to the poll whose call got no answer, queued, under a hera that answers nothing else yet.
  async function queuedAnswer(over: Partial<FlowDeps> = {}): Promise<World> {
    const w = await world(over);
    w.f.on("POST", ANSWER, { fail: true });
    expect(await w.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    return w;
  }

  // What every write reads

  // The setting, `Double the hold`, which stands in VoiceOver's place, and
  // whether hera is heard, each read at every tap. The Swift's four writes
  // are a Mark read, a Not a question, an answer and a Digest; here each is
  // an answer to an item of its own.
  it("theSettingVoiceOverAndTheConnectionReachEveryWrite", async () => {
    let seconds = 3, doubled = false;
    const w = await world({ holdMs: () => holdMs(seconds, doubled) });
    const permission = actable(sample(DIALOG));
    for (const [id, holdId] of [[POLL, H], [MENU, H2], [STQ, H3], [YESNO, A], [DIALOG, "5d3e0b2f-9c4e-4a7b-8d2f-3e4a5b6c7d8e"]] as const)
      w.f.on("POST", answerOf(id), accepted(holdId, { target: id }));
    await w.flow.answer(show(sample(POLL)), "1", null, "screen");
    doubled = true;
    await w.flow.answer(show(sample(MENU)), "1", null, "screen");
    seconds = 9;
    await w.flow.answer(show(sample(STQ)), "A", null, "screen");
    seconds = 0; doubled = false;
    await w.flow.answer(show(sample(YESNO)), "2", null, "keyboard");
    expect(posts(w.f).map((i) => bodyOf(w.f, i).hold_ms)).toEqual([3000, 6000, 10_000, 0]);
    w.knobs.offline = true;
    expect(await w.flow.answer(show(permission), "1", null, "screen")).toEqual({ type: "refused", line: "Offline: answer it when hera is reachable." });
    expect(w.f.requests).toHaveLength(4);
    w.knobs.offline = false;
    expect(await w.flow.answer(show(permission), "1", null, "screen")).toMatchObject({ type: "held" });
    expect(w.f.requests).toHaveLength(5);
  });

  // Refusals before anything is sent (C11.1)

  // The Swift's cases, each with its strip; the plan's case of this name
  // stands in the first block. The Swift's last two rows, a router card
  // without its fingerprint and one without its row id, are not refused here:
  // hera has a document for each and is the judge of the answer, so the row
  // with no document is the item with no options, and the two cards are
  // answered at the end.
  it("eachLocalRefusalInItsOrder", async () => {
    const w = await world();
    const cases: [Item, "screen" | "swipe" | "keyboard", string][] = [
      // A value this build does not know comes first, even on a risky item from a swipe.
      [sample(YESNO, { kind: "survey" }), "swipe", "Answer at the terminal."],
      [sample(POLL, { risk: { ...sample(POLL).risk, level: "severe" } }), "swipe", "Answer at the terminal."],
      [sample(YESNO), "swipe", "Risky: answer it on the item screen."],
      [sample(POSITRON), "swipe", "Risky: answer it on the item screen."],
      [sample(DIALOG), "screen", "Answer at the terminal."],
      [sample(POSITRON), "screen", "Answer at the terminal."],
      [sample(POLL, { options: null }), "screen", "Answer at the terminal."],
      [sample(POLL, { options: null }), "keyboard", "Answer at the terminal."],
    ];
    for (const [target, path, line] of cases) {
      expect(await w.flow.answer(show(target), "1", null, path), target.id + " " + path).toEqual({ type: "refused", line });
      expect(w.flow.strip.get()).toEqual(outcome(w, line, target.id));
    }
    expect([w.f.requests, sending(w), queued(w)]).toEqual([[], [], []]);
    // A risky item takes a keyboard's answer, which arms and confirms (S6.7).
    w.f.on("POST", answerOf(YESNO), accepted(H, { target: YESNO }));
    expect(await w.flow.answer(show(sample(YESNO)), "2", null, "keyboard")).toEqual({ type: "held", holdId: H });
    expect(bodyOf(w.f, 0).path).toBe("keyboard");

    // A card without its fingerprint, and one without its row id: each has a document, and is answered.
    for (const [card, holdId] of [[sample(POLL, { fingerprint: null }), H2], [sample(POLL, { native: { ...sample(POLL).native, router_id: null } }), H3]] as const) {
      const v = await world();
      v.f.on("POST", ANSWER, accepted(holdId));
      expect(await v.flow.answer(show(card), "1", null, "screen")).toEqual({ type: "held", holdId });
      expect(bodyOf(v.f, 0).display_digest).toBe(await digestOfItem(card));
    }
  });

  // Offline, and lost on the way (S9.5)

  it("offlineOnlyARoutineAnswerThatIsNotPositronsWaits", async () => {
    const w = await world();
    w.knobs.offline = true;
    expect(await w.flow.answer(show(sample(YESNO)), "1", null, "screen")).toEqual({ type: "refused", line: "Offline: answer it when hera is reachable." });
    expect(await w.flow.answer(show(sample(POLL, { positron: true })), "1", null, "screen")).toEqual({ type: "refused", line: "Offline: answer it when hera is reachable." });
    expect([await w.outbox.all(), queued(w)]).toEqual([[], []]);
    expect(await w.flow.answer(show(sample(POLL)), "2", null, "swipe")).toEqual({ type: "queued" });
    expect(w.flow.strip.get()).toEqual(queuedStrip(w, POLL));
    const entry = (await w.outbox.all())[0]!;
    expect([entry.target, entry.key, entry.path, entry.given_at, entry.hold_ms]).toEqual([POLL, "2", "swipe", formatWireTime(w.clock.now()), 3000]);
    expect(isUuid(entry.id)).toBe(true);
    expect([queued(w), sending(w), w.f.requests]).toEqual([[POLL], [], []]);
  });

  // A lost answer that may not wait, risky, protected or a Positron item's,
  // may be held on hera all the same, so it is uncertain, never refused and
  // never kept in the outbox. Its item stays `sending`, a second answer is
  // refused, and the strip says so of the answer and its session, `No reply
  // from hera \u00B7 Yes \u00B7 {title} \u00B7 it may not have been sent`, in the danger's
  // tone, with the control that opens the item, until his next act (John's
  // word of 2026-12-05; before, `Uncertain: check the session` for 2 s). A
  // sync settles it: one served at least 60 s after the request that shows
  // the item without the answer drops it, and the strip says that it was
  // not sent and that the question is back, an earlier one keeps it; a hold of it, which its item's
  // answer names, is taken as its own, with no DELETE, and its receipt
  // settles it; and an Undo John asks for meanwhile waits for that hold,
  // whose DELETE then goes.
  it("aLostAnswerThatMayNotWaitIsUncertain", async () => {
    async function lost(target: Item): Promise<World> {
      const w = await world();
      w.f.on("POST", answerOf(target.id), { fail: true });
      w.f.on("DELETE", holdOf(H), cancelled(H, target.id));
      expect(await w.flow.answer(show(target), "1", null, "screen"), target.id).toEqual({ type: "uncertain", line: UNCERTAIN });
      // Two calls: the first, and the one more try that such an answer has at once, under the same id (`again`).
      expect([await w.outbox.all(), sending(w), queued(w), posts(w.f).length]).toEqual([[], [target.id], [], 2]);
      expect(w.flow.strip.get()).toEqual(standing(w, noReplyLine(target, "1"), target.id));
      return w;
    }
    const f = await lost(sample(YESNO));
    const line = L.answered("Yes", sample(YESNO).asker.title ?? YESNO);
    expect(await f.flow.answer(show(sample(YESNO)), "2", null, "screen")).toEqual({ type: "refused", line });
    f.flow.itemsChanged([sample(YESNO)], syncedAfter(f, 59));
    expect(sending(f), "a sync 59 s on keeps it").toEqual([YESNO]);
    f.flow.itemsChanged([sample(YESNO)], syncedAfter(f, 60));
    expect([sending(f), deletes(f.f), posts(f.f).length]).toEqual([[], [], 2]);
    expect(f.flow.strip.get()).toEqual(standing(f, notSentLine(sample(YESNO), "1", "it did not reach hera: the question is back in the list"), YESNO));

    // A Positron item's: the same, and nothing of it is kept.
    await lost(sample(POLL, { positron: true }));

    // hera holds it: the hold is taken with no DELETE, and its receipt settles it.
    const g = await lost(sample(YESNO));
    heraHolds(g, YESNO, firstAnswerId(g.f), H);
    g.flow.holdsChanged([hold(g, H, YESNO, "applied")], null);
    expect([sending(g), deletes(g.f)]).toEqual([[YESNO], []]);
    g.flow.itemsChanged([settled(YESNO, firstAnswerId(g.f), "recorded", RECORDED)], null);
    expect([sending(g), g.flow.strip.get()?.text, deletes(g.f)]).toEqual([[], RECORDED, []]);

    // The item names its hold: the same.
    const h = await lost(sample(YESNO));
    h.flow.itemsChanged([heldAnswer(h, YESNO, firstAnswerId(h.f), H)], null);
    await settle();
    expect([sending(h), deletes(h.f)]).toEqual([[YESNO], []]);

    // John asks to undo it meanwhile: the Undo waits for its hold, whose DELETE then goes.
    const k = await lost(sample(YESNO));
    expect(await k.flow.undo()).toEqual({ type: "waiting" });
    expect(deletes(k.f)).toEqual([]);
    heraHolds(k, YESNO, firstAnswerId(k.f), H);
    await until(() => sending(k).length === 0);
    expect(deletes(k.f)).toEqual([holdOf(H)]);
  });

  // A lost answer that may not wait takes only a hold this device placed.
  // Another device's held answer hold on its item is not its own, nor is that
  // hold's end; the other device's answer, recorded, shows the item without
  // this one, so a sync 60 s on drops it, and its item leaves `sending`, with
  // no DELETE.
  it("aLostUncertainAnswerTakesNoOtherDevicesHold", async () => {
    const theirs = "0a1b2c3d4e5f";
    const w = await world();
    w.f.on("POST", answerOf(YESNO), { fail: true });
    expect(await w.flow.answer(show(sample(YESNO)), "1", null, "screen")).toEqual({ type: "uncertain", line: UNCERTAIN });
    w.flow.holdsChanged([hold(w, H, YESNO, "held", { device_id: theirs })], null);
    w.flow.holdsChanged([hold(w, H, YESNO, "applied", { device_id: theirs })], null);
    const answered = withAnswer(sample(YESNO, { stream: null }), { state: "recorded", code: null, text: RECORDED, at: null },
      "7d3e9c1a-5b2f-4e8d-9a6c-1f2e3d4c5b6a", { device_id: theirs });
    w.flow.itemsChanged([answered], syncedAfter(w, 59));
    expect(sending(w), "a sync 59 s on keeps it").toEqual([YESNO]);
    w.flow.itemsChanged([answered], syncedAfter(w, 60));
    expect([sending(w), deletes(w.f)]).toEqual([[], []]);
  });

  // A live answer whose call is lost keeps its write under the Queued strip,
  // its answer id, its request's start and the hold hera reported meanwhile,
  // its item `queued` and no longer `sending`. Its Undo takes it out of the
  // outbox and waits for a sync, its item `sending` again, so that a hold
  // hera placed for the lost request is undone once a sync shows it, by the
  // item's answer, with the hold's frame before it or without, or at once
  // when it was reported while the call was out. An answer queued offline at the tap never left the device:
  // its Undo only takes it out of the outbox.
  it("aLostLiveAnswerKeepsItsWriteUnderTheQueuedStrip", async () => {
    async function undone(): Promise<World> {
      const w = await queuedAnswer();
      w.f.on("DELETE", holdOf(H), cancelled(H));
      expect(w.flow.strip.get()).toEqual(queuedStrip(w, POLL));
      expect([sending(w), queued(w), (await w.outbox.all()).map((entry) => entry.id)]).toEqual([[], [POLL], [firstAnswerId(w.f)]]);
      expect(await w.flow.undo()).toEqual({ type: "waiting" });
      expect([await w.outbox.all(), queued(w), sending(w), deletes(w.f)]).toEqual([[], [], [POLL], []]);
      expect(w.flow.strip.get()).toEqual(outcome(w, OFFLINE, POLL));
      return w;
    }
    const f = await undone();
    heraHolds(f, POLL, firstAnswerId(f.f), H);
    await until(() => sending(f).length === 0);
    expect(deletes(f.f)).toEqual([holdOf(H)]);

    const g = await undone();
    g.flow.itemsChanged([heldAnswer(g, POLL, firstAnswerId(g.f), H)], null);
    await until(() => sending(g).length === 0);
    expect(deletes(g.f)).toEqual([holdOf(H)]);

    // A sync a minute on that shows the item without the answer drops it, with no DELETE.
    const h = await undone();
    h.flow.itemsChanged([sample(POLL)], syncedAfter(h, 60));
    expect([sending(h), deletes(h.f)]).toEqual([[], []]);

    // The hold was reported while the call was out: the Undo's DELETE goes at once.
    const k = await world();
    const posted = gate(k.f, "POST", ANSWER, { fail: true });
    k.f.on("DELETE", holdOf(H), cancelled(H));
    const answering = k.flow.answer(show(sample(POLL)), "1", null, "screen");
    await arrived(k.f, 1);
    heraHolds(k, POLL, firstAnswerId(k.f), H);
    posted.open();
    expect(await answering).toEqual({ type: "queued" });
    expect(deletes(k.f)).toEqual([]);
    await k.flow.undo();
    await until(() => sending(k).length === 0);
    expect(deletes(k.f)).toEqual([holdOf(H)]);

    // Queued offline at the tap: the Undo only takes it out.
    const m = await world();
    m.knobs.offline = true;
    expect(await m.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    expect(await m.flow.undo()).toEqual({ type: "undone" });
    expect([await m.outbox.all(), queued(m), sending(m), m.flow.strip.get(), m.f.requests]).toEqual([[], [], [], null, []]);
  });

  // A second answer (the standing ruling)

  it("aSecondAnswerToAnItemOnItsWayIsRefused", async () => {
    const w = await world();
    w.f.on("POST", ANSWER, accepted(H));
    await w.flow.answer(show(sample(POLL)), "1", null, "screen");
    const shown = w.flow.strip.get();
    expect(await w.flow.answer(show(sample(POLL)), "2", null, "screen")).toEqual({ type: "refused", line: POLL_LINE });
    expect([w.flow.strip.get(), w.f.requests.length, sending(w)]).toEqual([shown, 1, [POLL]]);

    const waiting = await queuedAnswer();
    expect(await waiting.flow.answer(show(sample(POLL)), "2", null, "screen")).toEqual({ type: "refused", line: QUEUED });
    expect([(await waiting.outbox.all()).length, posts(waiting.f).length]).toEqual([1, 1]);
  });

  // The strip, from the tap to the outcome (S6.5, C11.2)

  it("theLineShowsAtOnceThenTheReceiptAndItsDueTime", async () => {
    const w = await world();
    const due = parseWireTime("2026-11-07T22:20:08.123Z")!;
    // A gate holds the POST while the strip is read.
    // The poll is served with no labels: its line names the key, and hera's held line takes its place.
    const posted = gate(w.f, "POST", ANSWER, accepted(H, { due_at: "2026-11-07T22:20:08.123Z", receipt: heldReceipt("Answered 1 \u00B7 Undo") }));
    const answering = w.flow.answer(show(unlabelled(sample(POLL))), "1", null, "screen");
    await arrived(w.f, 1);
    expect(w.flow.strip.get()).toEqual({ text: KEY_LINE, undoable: true, tone: "neutral", target: POLL, untilMs: null, holdId: null });
    expect(sending(w)).toEqual([POLL]);
    posted.open();
    expect(await answering).toEqual({ type: "held", holdId: H });
    // The held strip names its hold.
    expect(w.flow.strip.get()).toEqual({ text: "Answered 1 \u00B7 Undo", undoable: true, tone: "neutral", target: POLL, untilMs: due, holdId: H });
    w.flow.tick(due - 1);
    expect(w.flow.strip.get()).not.toBeNull();
    // At the hold's end the line stays, without its Undo, for the outcome to take its place; and where none comes it goes, AFTER_HOLD_MS on.
    w.flow.tick(due);
    expect([w.flow.strip.get(), sending(w)]).toEqual([{ text: "Answered 1", undoable: false, tone: "neutral", target: POLL, untilMs: due + AFTER_HOLD_MS, holdId: null }, [POLL]]);
    w.flow.tick(due + AFTER_HOLD_MS - 1);
    expect(w.flow.strip.get()).not.toBeNull();
    w.flow.tick(due + AFTER_HOLD_MS);
    expect([w.flow.strip.get(), sending(w)]).toEqual([null, [POLL]]);
  });

  it("eachFinalReceiptShowsForTwoSecondsInItsTone", async () => {
    // Each state with hera's line of it and its tone; and, where the strip says the line otherwise than she sent it, what it says.
    const cases: [string, string, StripTone, string?][] = [
      ["recorded", RECORDED, "success"], ["applied", "\u2713 Applied", "success"],
      ["unconfirmed", "\u26A0 Unconfirmed: check the pane", "warning"], ["uncertain", UNCERTAIN, "warning"],
      ["sent", "Sent to ingest-steward", "neutral"],
      ["awaiting_confirmation", "Sent; the display has not caught up", "neutral"], ["refused", "Not sent: item changed", "neutral"],
      ["not_applied", "Default applied 17:00Z: hold; your 1 was not applied", "neutral"],
      ["dropped", "Not sent: already answered in the pane (2)", "neutral"],
      // J90 (C8.21): an answer that could not be delivered is hera's to keep and try again; the device's write is over, and the line passes as a warning.
      // Her line names the option by its key, and the strip by its label, as it named the answer in its hold (the lead's word of 2026-12-04).
      ["retrying", "Answered 1, not delivered yet: the question's box is not on screen; trying again", "warning",
        "Answered File (2) only, not delivered yet: the question's box is not on screen; trying again"],
      ["undelivered", "Not delivered: the question's box is not on screen", "warning"],
    ];
    for (const [state, text, tone, shown] of cases) {
      const w = await world();
      w.f.on("POST", ANSWER, accepted(H));
      await w.flow.answer(show(sample(POLL)), "1", null, "screen");
      const id = firstAnswerId(w.f);
      w.flow.itemsChanged([settled(POLL, id, "held", POLL_LINE), settled(POLL, id, "sending", "Sending 1")], null);
      expect([sending(w), w.flow.strip.get()?.undoable], state + ": not final yet").toEqual([[POLL], true]);
      w.flow.itemsChanged([settled(POLL, newUuid(), state, text), sample(STQ)], null);
      expect(sending(w), state + ": another answer's receipt is not this one's").toEqual([POLL]);
      w.flow.itemsChanged([settled(POLL, id, state, text)], null);
      expect(w.flow.strip.get(), state).toEqual(outcome(w, shown ?? text, POLL, tone));
      expect(sending(w), state).toEqual([]);
    }
    // The retry's line is hers as sent for an answer of his own words, which took no option, and for an item that holds no label of the option.
    for (const over of [{ text: "his own words" }, { choice: "9" }]) {
      const w = await world();
      w.f.on("POST", ANSWER, accepted(H));
      await w.flow.answer(show(sample(POLL)), "1", null, "screen");
      const id = firstAnswerId(w.f), served = "Answered " + (over.choice ?? "1") + ", not delivered yet: the session is working; trying again";
      w.flow.itemsChanged([withAnswer(sample(POLL, { stream: null }), { state: "retrying", code: null, text: served, at: null }, id, over)], null);
      expect(w.flow.strip.get(), JSON.stringify(over)).toEqual(outcome(w, served, POLL, "warning"));
    }
  });

  // A receipt's words are hera's and are shown as served, whatever its code. Its tone is a success only for a state
  // and a code that this build knows to say the answer took effect. A Pi session's goal draft (C8.23) settles
  // `recorded` under one of four codes, each saying what the dialog's row did; and a Confirm that its tool then
  // refused settles `refused` under `not_done`, a warning, whose line sends John to the session. A code of a later
  // gateway's under `recorded` or `applied` reads in her words and in no tone: an unknown code never reads as a success.
  it("aReceiptReadsAsASuccessOnlyUnderACodeThisBuildKnows", async () => {
    const cases: [string, string | null, string, StripTone][] = [
      ["recorded", null, RECORDED, "success"],
      ["recorded", "goal_created", "\u2713 Goal created", "success"], ["recorded", "goal_changed", "\u2713 Goal changed", "success"],
      ["recorded", "draft_kept", "\u2713 Draft kept for refining", "success"], ["recorded", "draft_discarded", "\u2713 Draft discarded", "success"],
      ["refused", "not_done", "Not done: the goal was not changed; look at the session", "warning"],
      ["refused", "not_done", "Not done: the goal changed while it was drafted; look at the session", "warning"],
      ["refused", "not_done", "Not done: the dialog failed and no goal was made; look at the session", "warning"],
      ["applied", null, "\u2713 Applied", "success"], ["applied", "recorded", "Sent to ingest-steward, recorded as D-3", "success"],
      // Codes this build has never met: shown as served, and in no tone.
      ["recorded", "goal_half_made", "\u2713 Goal made, its tasks not", "neutral"], ["applied", "in_part", "\u2713 Applied in part", "neutral"],
      ["refused", "later_code", "Not done: something a later gateway says", "neutral"],
      // A row of a Claude session's rate-limit options menu, taken, the menu seen gone (C8.24; John's J149): hera says that it was sent, never that
      // it was recorded. It reads in her words and in no tone, neither a warning nor a success; and so does a `sent` under a code of a later gateway's.
      ["sent", "menu_closed", "Sent: the menu closed", "neutral"], ["sent", "later_code", "Sent: something a later gateway says", "neutral"],
      // pi-warden's approval dialog answered Yes, the dialog seen gone while the command it let through has not finished: said so too, and as final.
      ["sent", "dialog_closed", "Sent: the dialog closed", "neutral"],
    ];
    for (const [state, code, text, tone] of cases) {
      const w = await world();
      w.f.on("POST", ANSWER, accepted(H));
      await w.flow.answer(show(sample(POLL)), "1", null, "screen");
      const id = firstAnswerId(w.f);
      w.flow.itemsChanged([withAnswer(sample(POLL, { stream: null }), { state, code, text, at: null }, id)], null);
      expect(w.flow.strip.get(), state + " " + String(code)).toEqual(outcome(w, text, POLL, tone));
      expect(sending(w), state + " " + String(code)).toEqual([]);
      // A `sent` is watched on for the receipt that a steward's turn leaves; the menu's and the dialog's are final as they stand, and their item is watched no longer.
      if (state === "sent") expect(w.flow.itemsToWatch.has(POLL), state + " " + String(code)).toBe(code !== "menu_closed" && code !== "dialog_closed");
    }
  });

  // The newer write is a Mark read in the Swift; here it is an answer to the steward's question.
  it("anOutcomeWaitsBehindANewerUndo", async () => {
    const w = await world();
    w.f.on("POST", ANSWER, accepted(H));
    w.f.on("POST", answerOf(STQ), accepted(H2, { target: STQ }));
    await w.flow.answer(show(sample(POLL)), "1", null, "screen");
    const id = firstAnswerId(w.f);
    await w.flow.answer(show(sample(STQ)), "A", null, "screen");
    const newer = w.flow.strip.get();
    w.flow.itemsChanged([settled(POLL, id, "recorded", RECORDED)], null);
    expect(w.flow.strip.get()).toEqual(newer);
    expect([newer?.text, sending(w)]).toEqual(["Answered seed backlog \u00B7 ingest-steward \u00B7 Undo", [STQ]]);
  });

  // Holds that end (C2.3)

  // The Swift's writes are a Mark read, a Done for now and a Not a question,
  // whose items leave `sending` when their hold is applied; here each hold is
  // an answer's, whose item waits for its receipt when its hold is applied,
  // and leaves when the hold is cancelled or dropped.
  it("holdsThatEndSettleTheirWrites", async () => {
    const w = await world();
    for (const [id, holdId] of [[MENU, H], [STQ, H2], [POLL, H3]] as const) w.f.on("POST", answerOf(id), accepted(holdId, { target: id }));
    await w.flow.answer(show(sample(MENU)), "1", null, "screen");
    w.flow.holdsChanged([hold(w, H, MENU, "held"), hold(w, A, MENU, "applied")], null);
    expect(sending(w), "a hold still held, and one this flow did not place, settle nothing").toEqual([MENU]);
    w.flow.holdsChanged([hold(w, H, MENU, "cancelled")], null);
    expect([sending(w), w.flow.strip.get()]).toEqual([[], null]);

    await w.flow.answer(show(sample(STQ)), "A", null, "screen");
    expect(sending(w)).toEqual([STQ]);
    w.flow.holdsChanged([hold(w, H2, STQ, "dropped", because(w, "Not sent: gateway restarted"))], null);
    expect(sending(w)).toEqual([]);
    expect(w.flow.strip.get()).toEqual(outcome(w, "Not sent: gateway restarted", STQ));

    await w.flow.answer(show(sample(POLL)), "1", null, "screen");
    w.flow.holdsChanged([hold(w, H3, POLL, "applied")], null);
    expect(sending(w), "an answer waits for its receipt").toEqual([POLL]);
    expect(await w.flow.undo()).toEqual({ type: "nothing" });
    expect(w.f.requests.at(-1)?.method, "an applied hold is not undone").toBe("POST");
  });

  // The Swift's write is a Mark read whose hold was applied before its 202;
  // here it is an answer whose hold was cancelled before its 202, since an
  // applied hold leaves an answer waiting for its receipt.
  it("aHoldThatEndsBeforeIts202StillSettles", async () => {
    const w = await world();
    // A gate holds the POST until the hold's end has come.
    const posted = gate(w.f, "POST", ANSWER, accepted(H));
    const answering = w.flow.answer(show(sample(POLL)), "1", null, "screen");
    await arrived(w.f, 1);
    w.flow.holdsChanged([hold(w, H, POLL, "cancelled")], null);
    expect(sending(w)).toEqual([POLL]);
    posted.open();
    expect(await answering).toEqual({ type: "held", holdId: H });
    expect([sending(w), w.flow.strip.get()]).toEqual([[], null]);
  });

  // Undo (S6.6, C3.3)

  // The older write is a Mark read in the Swift; here it is an answer to the steward's question.
  it("undoTakesBackTheNewestWriteWhileItCan", async () => {
    const w = await world();
    w.f.on("POST", answerOf(STQ), accepted(H2, { target: STQ }));
    w.f.on("POST", ANSWER, accepted(H));
    w.f.on("DELETE", holdOf(H), cancelled(H));
    await w.flow.answer(show(sample(STQ)), "A", null, "screen");
    await w.flow.answer(show(sample(POLL)), "1", null, "screen");
    await w.flow.undo();
    expect([w.f.requests.at(-1)?.path, sending(w), w.flow.strip.get()]).toEqual([holdOf(H), [STQ], null]);
    await w.clock.advance(3000);
    expect(await w.flow.undo()).toEqual({ type: "nothing" });
    expect(w.f.requests.at(-1)?.path, "a hold at its due time is not undone").toBe(holdOf(H));
  });

  it("tooLateToUndoShowsHerasLine", async () => {
    const w = await world();
    w.f.on("POST", ANSWER, accepted(H));
    w.f.on("DELETE", holdOf(H), refuses(409, "hold_applied", TOO_LATE));
    await w.flow.answer(show(sample(POLL)), "1", null, "screen");
    expect(await w.flow.undo()).toEqual({ type: "refused", line: TOO_LATE });
    expect(w.flow.strip.get()).toEqual(outcome(w, TOO_LATE, POLL));
    expect(sending(w)).toEqual([POLL]);
    await w.flow.undo();
    expect(deletes(w.f)).toHaveLength(1);
  });

  it("undoTakesAQueuedAnswerOutOfTheOutboxWhileItsStripShows", async () => {
    const w = await queuedAnswer();
    await w.flow.undo();
    // The answer's call was lost, so hera may hold it; the Undo waits for a sync, which a hold it shows undoes.
    expect([await w.outbox.all(), queued(w), sending(w), w.f.requests.length]).toEqual([[], [], [POLL], 1]);
    expect(w.flow.strip.get()).toMatchObject({ text: OFFLINE, undoable: false });
    const g = await queuedAnswer();
    await g.clock.advance(2000);
    expect(await g.flow.undo()).toEqual({ type: "nothing" });
    expect([(await g.outbox.all()).length, queued(g)]).toEqual([1, [POLL]]);
  });

  // The strip carries its hold's id once hera has given it, so that Undo
  // under a held chat message is found by that id, not by a time two holds
  // can share.
  it("theStripsUndoIsFoundByItsHoldsId", async () => {
    const other = "5d3e0b2f-9c4e-4a7b-8d2f-3e4a5b6c7d8e";
    const due = parseWireTime("2026-11-07T22:20:08.000Z")!;
    const w = await world();
    const posted = gate(w.f, "POST", ANSWER, accepted(H2));
    const answering = w.flow.answer(show(sample(POLL)), "1", null, "screen");
    await arrived(w.f, 1);
    // Before the 202 the strip names no hold, and offers the Undo of none.
    expect([w.flow.strip.get()?.holdId, offersUndoOfHold(w.flow.strip.get(), H2)]).toEqual([null, false]);
    posted.open();
    expect(await answering).toEqual({ type: "held", holdId: H2 });
    const strip = w.flow.strip.get()!;
    expect([strip.holdId, strip.untilMs]).toEqual([H2, due]);
    expect([offersUndoOfHold(strip, H2), offersUndoOfHold(strip, other), offersUndoOfHold(strip, null)]).toEqual([true, false, false]);
    // A strip without Undo offers none, whatever hold it names.
    expect(offersUndoOfHold({ text: "Answered 1", undoable: false, tone: "neutral", target: POLL, untilMs: due, holdId: H2 }, H2)).toBe(false);
  });

  // An Undo hera refuses, a second Undo, and an Undo the store cannot carry out

  // A refused Undo settles its write by hera's answer. 409 `hold_applied`:
  // the hold took effect, and an answer waits for its receipt. 404
  // `hold_not_found`: hera holds nothing for it, and its item leaves
  // `sending`, since no receipt will come. The hold's later end changes
  // nothing, nothing is left to undo, and the item takes an answer again. Any
  // other refusal leaves the hold as it stands, for Undo to try again. The
  // Swift's rows on a Mark read, a Done for now, a batch and a Digest are
  // those writes' own.
  it("aRefusedUndoSettlesTheWriteByHerasAnswer", async () => {
    for (const [status, code, reason, left] of [[409, "hold_applied", TOO_LATE, [POLL]], [404, "hold_not_found", "Nothing to undo.", []]] as const) {
      const w = await world();
      w.f.on("POST", ANSWER, accepted(H));
      w.f.on("DELETE", holdOf(H), refuses(status, code, reason));
      expect(await w.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "held", holdId: H });
      await w.flow.undo();
      expect(w.flow.strip.get(), String(status)).toEqual(outcome(w, reason, POLL));
      expect(sending(w), String(status)).toEqual(left);
      w.flow.holdsChanged([hold(w, H, POLL, "applied")], null);
      await w.flow.undo();
      expect([sending(w), deletes(w.f).length], status + ": nothing is left to undo").toEqual([left, 1]);
    }

    // An answer's Undo refused 404: its item leaves `sending` at once, and takes an answer again.
    const g = await world();
    g.f.on("POST", ANSWER, accepted(H));
    g.f.on("DELETE", holdOf(H), refuses(404, "hold_not_found", "Nothing to undo."));
    await g.flow.answer(show(sample(POLL)), "1", null, "screen");
    expect(await g.flow.undo()).toEqual({ type: "undone" });
    expect([sending(g), g.flow.strip.get()?.text]).toEqual([[], "Nothing to undo."]);
    g.f.on("POST", ANSWER, accepted(A));
    expect(await g.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "held", holdId: A });

    // Refused for a reason of the request's own: the hold stands, and the next Undo drops it.
    const h = await world();
    h.f.on("POST", ANSWER, accepted(H));
    h.f.on("DELETE", holdOf(H), { status: 429, json: { error: { code: "rate_limited", reason: "Too many requests: wait 1 s.", args: {}, retry_after_s: 1 } } });
    await h.flow.answer(show(sample(POLL)), "1", null, "screen");
    expect(await h.flow.undo()).toEqual({ type: "refused", line: "Too many requests: wait 1 s." });
    expect([sending(h), h.flow.strip.get()?.text]).toEqual([[POLL], "Too many requests: wait 1 s."]);
    h.f.on("DELETE", holdOf(H), cancelled(H));
    expect(await h.flow.undo()).toEqual({ type: "undone" });
    expect([sending(h), deletes(h.f).length]).toEqual([[], 2]);
  });

  // A write settles once, whichever comes first of its hold's end and hera's
  // refusal of its Undo: the later one leaves its item alone, even when a new
  // answer has made the item `sending` again meanwhile. The Swift's first
  // write is a Mark read; here it is an answer, which a dropped hold ends and
  // an applied one leaves waiting for its receipt, a second answer refused
  // till then.
  it("aWriteSettlesOnceWhicheverWordComesFirst", async () => {
    const w = await world();
    w.f.on("POST", ANSWER, accepted(H));
    // A gate holds the DELETE.
    const deleting = gate(w.f, "DELETE", holdOf(H), refuses(404, "hold_not_found", "Nothing to undo."));
    await w.flow.answer(show(sample(POLL)), "1", null, "screen");
    const undoing = w.flow.undo();
    await arrived(w.f, 2);
    w.flow.holdsChanged([hold(w, H, POLL, "dropped")], null);
    expect(sending(w)).toEqual([]);
    w.f.on("POST", ANSWER, accepted(A));
    expect(await w.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "held", holdId: A });
    deleting.open();
    await undoing;
    expect(sending(w), "the answer stays sending until its receipt").toEqual([POLL]);
    expect(w.flow.strip.get(), "the late line leaves the newer answer's Undo alone").toMatchObject({ undoable: true, holdId: A });

    const g = await world();
    g.f.on("POST", ANSWER, accepted(H));
    const late = gate(g.f, "DELETE", holdOf(H), refuses(409, "hold_applied", TOO_LATE));
    await g.flow.answer(show(sample(POLL)), "1", null, "screen");
    const refusing = g.flow.undo();
    await arrived(g.f, 2);
    g.flow.holdsChanged([hold(g, H, POLL, "applied")], null);
    expect(await g.flow.answer(show(sample(POLL)), "2", null, "screen")).toEqual({ type: "refused", line: POLL_LINE });
    late.open();
    expect(await refusing).toEqual({ type: "refused", line: TOO_LATE });
    expect([sending(g), g.flow.strip.get()?.text, posts(g.f).length]).toEqual([[POLL], TOO_LATE, 1]);
  });

  // An Undo asked before the 202 meets a hold that ended meanwhile: that end
  // settles the write first. An applied hold's DELETE still goes, for hera's
  // line on why it is too late, and its answer waits for its receipt (the
  // Swift's Mark read leaves `sending` there). A dropped hold leaves nothing
  // to undo, so no DELETE goes, and the strip says why it was not sent.
  it("anEarlyEndSettlesAWriteWhoseUndoWaitsForIts202", async () => {
    const w = await world();
    w.f.on("DELETE", holdOf(H), refuses(409, "hold_applied", TOO_LATE));
    const posted = gate(w.f, "POST", ANSWER, accepted(H));
    const answering = w.flow.answer(show(sample(POLL)), "1", null, "screen");
    await arrived(w.f, 1);
    await w.flow.undo();
    expect([w.flow.strip.get(), sending(w)]).toEqual([null, [POLL]]);
    w.flow.holdsChanged([hold(w, H, POLL, "applied")], null);
    posted.open();
    expect(await answering).toEqual({ type: "held", holdId: H });
    expect([sending(w), w.flow.strip.get()?.text, deletes(w.f)]).toEqual([[POLL], TOO_LATE, [holdOf(H)]]);

    const g = await world();
    const held = gate(g.f, "POST", ANSWER, accepted(H));
    const dropping = g.flow.answer(show(sample(POLL)), "1", null, "screen");
    await arrived(g.f, 1);
    await g.flow.undo();
    g.flow.holdsChanged([hold(g, H, POLL, "dropped", because(g, "Not sent: gateway restarted"))], null);
    held.open();
    expect(await dropping).toEqual({ type: "held", holdId: H });
    expect([sending(g), g.flow.strip.get()?.text, deletes(g.f)]).toEqual([[], "Not sent: gateway restarted", []]);
  });

  // A second Undo while one is under way undoes nothing older: the strip
  // stops offering Undo at the first tap, and the write being undone keeps
  // Undo's place until hera answers, before its 202 as after. Once that Undo
  // has settled, the next takes the newest write still in its hold. The older
  // write is a Mark read in the Swift; here it is an answer to the steward's
  // question.
  it("aSecondUndoWhileOneIsUnderWayUndoesNothingOlder", async () => {
    const a = "11111111-2b4d-4e5f-8a9b-0c1d2e3f4a5b", b = "22222222-2b4d-4e5f-8a9b-0c1d2e3f4a5b";
    const w = await world();
    w.f.on("POST", answerOf(STQ), accepted(a, { target: STQ }));
    w.f.on("POST", ANSWER, accepted(b));
    w.f.on("DELETE", holdOf(a), cancelled(a, STQ));
    // A gate holds the first DELETE.
    const deleting = gate(w.f, "DELETE", holdOf(b), cancelled(b));
    await w.flow.answer(show(sample(STQ)), "A", null, "screen");
    await w.flow.answer(show(sample(POLL)), "1", null, "screen");
    const first = w.flow.undo();
    await arrived(w.f, 3);
    expect(w.flow.strip.get(), "the strip stops offering Undo once one is under way").toBeNull();
    expect(await w.flow.undo()).toEqual({ type: "nothing" });
    deleting.open();
    await first;
    expect([deletes(w.f), sending(w)]).toEqual([[holdOf(b)], [STQ]]);
    await w.flow.undo();
    expect([deletes(w.f), sending(w)]).toEqual([[holdOf(b), holdOf(a)], []]);

    const g = await world();
    g.f.on("POST", answerOf(STQ), accepted(a, { target: STQ }));
    g.f.on("DELETE", holdOf(b), cancelled(b));
    const posted = gate(g.f, "POST", ANSWER, accepted(b));
    await g.flow.answer(show(sample(STQ)), "A", null, "screen");
    const answering = g.flow.answer(show(sample(POLL)), "1", null, "screen");
    await arrived(g.f, 2);
    await g.flow.undo();
    await g.flow.undo();
    posted.open();
    expect(await answering).toEqual({ type: "held", holdId: b });
    expect([deletes(g.f), sending(g)]).toEqual([[holdOf(b)], [STQ]]);
  });

  // The strip offers Undo only for a write that can still be undone: once
  // its hold is applied, or dropped with no line to show, its Undo
  // goes, so that no tap on it reaches an older write. The Swift's other
  // writes are a Mark read and a Done for now; here they are answers, which
  // settle by their receipts: an applied one's line stays in the strip
  // without the Undo, for its outcome to take its place (John's word of
  // 2026-12-02; aLineKeptPastItsHoldGoesWithItsOutcomeItsWriteOrItsTime).
  it("aSettledWriteTakesItsUndoStripWithIt", async () => {
    const w = await world();
    for (const [id, holdId] of [[STQ, H2], [POLL, H], [MENU, H3]] as const) w.f.on("POST", answerOf(id), accepted(holdId, { target: id }));
    w.knobs.holdMs = 5000;
    await w.flow.answer(show(sample(STQ)), "A", null, "screen");
    w.knobs.holdMs = 1000;
    await w.flow.answer(show(sample(POLL)), "1", null, "screen");
    const offered = w.flow.strip.get()!;
    expect(offered.undoable).toBe(true);
    w.flow.holdsChanged([hold(w, H, POLL, "applied")], null);
    expect([w.flow.strip.get(), sending(w)]).toEqual([{ text: withoutUndo(offered.text), undoable: false, tone: "neutral", target: POLL, untilMs: w.clock.now() + AFTER_HOLD_MS, holdId: null },
      [STQ, POLL]]);
    await w.flow.answer(show(sample(MENU)), "1", null, "screen");
    w.flow.holdsChanged([hold(w, H3, MENU, "dropped")], null);
    expect([w.flow.strip.get(), sending(w)]).toEqual([null, [STQ, POLL]]);
  });

  // John's word of 2026-12-02 (the page flickers as he presses its buttons):
  // the strip went empty when a hold took effect and came back with the
  // outcome, most of a second later. The line of an answer whose hold is
  // applied stays, without the Undo, and goes in one of three ways: the
  // outcome takes its place; its write is on its way no longer with nothing
  // said; or AFTER_HOLD_MS pass with no word of it.
  it("aLineKeptPastItsHoldGoesWithItsOutcomeItsWriteOrItsTime", async () => {
    const answered = async (): Promise<{ w: Awaited<ReturnType<typeof world>>; answerId: string; line: string }> => {
      const w = await world();
      w.f.on("POST", ANSWER, accepted(H));
      await w.flow.answer(show(sample(POLL)), "1", null, "screen");
      const line = withoutUndo(w.flow.strip.get()!.text);
      w.flow.holdsChanged([hold(w, H, POLL, "applied")], null);
      expect(w.flow.strip.get()).toEqual({ text: line, undoable: false, tone: "neutral", target: POLL, untilMs: w.clock.now() + AFTER_HOLD_MS, holdId: null });
      // The Undo is over: nothing is undone, and hera is asked nothing more.
      expect([await w.flow.undo(), w.f.requests.length, sending(w)]).toEqual([{ type: "nothing" }, 1, [POLL]]);
      return { w, answerId: String(bodyOf(w.f, 0).answer_id), line };
    };
    const done = (answerId: string, text: string | null): Item => withAnswer(sample(POLL, { stream: null, state: "answered" }), { state: "recorded", code: null, text, at: null }, answerId);
    // The outcome takes its place, for its own 2 s.
    const first = await answered();
    first.w.flow.itemsChanged([done(first.answerId, RECORDED)], null);
    expect([first.w.flow.strip.get(), sending(first.w)]).toMatchObject([{ text: RECORDED, tone: "success", undoable: false }, []]);
    first.w.flow.tick(first.w.clock.now() + 2100);
    expect(first.w.flow.strip.get()).toBeNull();
    // A receipt with no line settles the answer and says nothing: the line goes with its write.
    const second = await answered();
    second.w.flow.itemsChanged([done(second.answerId, null)], null);
    expect([second.w.flow.strip.get(), sending(second.w)]).toEqual([null, []]);
    // No word of it: the line goes when its time is up, and the item is on its way still.
    const third = await answered(), until = third.w.flow.strip.get()!.untilMs!;
    third.w.flow.tick(until - 1);
    expect(third.w.flow.strip.get()?.text).toBe(third.line);
    third.w.flow.tick(until);
    expect([third.w.flow.strip.get(), sending(third.w)]).toEqual([null, [POLL]]);
    // And a newer write's strip takes its place as it takes any line's.
    const fourth = await answered();
    fourth.w.f.on("POST", answerOf(MENU), accepted(H3, { target: MENU }));
    await fourth.w.flow.answer(show(sample(MENU)), "1", null, "screen");
    expect(fourth.w.flow.strip.get()).toMatchObject({ undoable: true, target: MENU });
    fourth.w.flow.itemsChanged([done(fourth.answerId, null)], null);
    expect(fourth.w.flow.strip.get()).toMatchObject({ undoable: true, target: MENU });
  });

  // An Undo the store cannot carry out reports nothing it has not done. A
  // queued answer whose entry the store keeps keeps its write, its strip and
  // Undo, so that a second tap takes it out once the store can. The answer is
  // queued offline at the tap: one whose call was lost waits for a sync at
  // its Undo instead.
  it("aQueuedAnswerTheStoreKeepsKeepsItsUndo", async () => {
    const kept = await stoppableOutbox();
    const w = await world({ outbox: kept });
    w.knobs.offline = true;
    expect(await w.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    const shown = w.flow.strip.get();
    kept.keep = true;
    expect(await w.flow.undo()).toEqual({ type: "refused", line: QUEUED });
    expect([(await kept.all()).length, queued(w), w.flow.strip.get()]).toEqual([1, [POLL], shown]);
    kept.keep = false;
    expect(await w.flow.undo()).toEqual({ type: "undone" });
    expect([await kept.all(), queued(w), w.flow.strip.get(), w.f.requests]).toEqual([[], [], null, []]);
  });

  // An Undo whose request is lost, and a 2xx that cannot be read

  // An Undo before a 202 whose request is then lost: hera may have taken the
  // answer, so the Undo stays pending. The strip says the device is offline,
  // the write is kept, its item stays `sending` and nothing is queued, and a
  // second answer is refused. When a sync shows hera holds it, by the item's
  // answer in `itemsChanged`, after the hold's frame in `holdsChanged` or
  // without it, the DELETE goes at once, as it would on the 202; past its
  // hold, it can no longer be undone, and the strip says so while its receipt
  // settles it; a sync served at least 60 s after the request began that
  // shows the item without that answer drops the write.
  it("anUndoBeforeA202WhoseRequestIsLostWaitsForASync", async () => {
    const { w: f, answerId: first } = await lostAfterUndo();
    expect(f.flow.strip.get()).toEqual(outcome(f, OFFLINE, POLL));
    expect([sending(f), await f.outbox.all(), queued(f), deletes(f.f)]).toEqual([[POLL], [], [], []]);
    expect(await f.flow.answer(show(sample(POLL)), "2", null, "screen")).toEqual({ type: "refused", line: POLL_LINE });
    await f.flow.undo();
    expect(deletes(f.f), "an Undo already asked is not asked again, and reaches nothing older").toEqual([]);
    heraHolds(f, POLL, first, H);
    await until(() => !sending(f).includes(POLL));
    expect(deletes(f.f)).toEqual([holdOf(H)]);
    f.flow.holdsChanged([hold(f, H, POLL, "cancelled")], null);
    expect([deletes(f.f).length, sending(f)]).toEqual([1, []]);

    // The item's answer alone shows it held: the same.
    const { w: g, answerId } = await lostAfterUndo();
    g.flow.itemsChanged([heldAnswer(g, POLL, answerId, H)], null);
    await until(() => !sending(g).includes(POLL));
    expect(deletes(g.f)).toEqual([holdOf(H)]);

    // The item without that answer, by a sync a minute after the request: hera never had it, and the write goes, with no DELETE.
    const { w: h } = await lostAfterUndo();
    h.flow.itemsChanged([sample(POLL)], syncedAfter(h, 61));
    expect([sending(h), deletes(h.f)]).toEqual([[], []]);
    await h.flow.answer(show(sample(POLL)), "2", null, "screen");
    expect(posts(h.f), "the poll takes an answer again").toHaveLength(2);

    // Past its hold already, its receipt final: it can no longer be undone, its receipt settles it, and the strip says the Undo came too late.
    const { w: k, answerId: id } = await lostAfterUndo();
    k.flow.itemsChanged([settled(POLL, id, "recorded", RECORDED)], null);
    expect([sending(k), k.flow.strip.get(), deletes(k.f)]).toEqual([[], outcome(k, TOO_LATE, POLL), []]);

    // Past its hold, its receipt not final yet: the strip says so at once, and
    // the item stays `sending` until the receipt settles it, whose own line then shows.
    const { w: m, answerId: sentId } = await lostAfterUndo();
    m.flow.itemsChanged([settled(POLL, sentId, "sending", "Sending 1")], null);
    expect([sending(m), m.flow.strip.get(), deletes(m.f)]).toEqual([[POLL], outcome(m, TOO_LATE, POLL), []]);
    expect(await m.flow.answer(show(sample(POLL)), "2", null, "screen")).toEqual({ type: "refused", line: POLL_LINE });
    m.flow.itemsChanged([settled(POLL, sentId, "recorded", RECORDED)], null);
    expect([sending(m), m.flow.strip.get()?.text, deletes(m.f)]).toEqual([[], RECORDED, []]);
    expect(L.tooLateToUndo).toBe(TOO_LATE);
  });

  // A write whose Undo waits for a sync is dropped only by a sync served at
  // least 60 s after its request began that shows the item without that
  // answer. A sync hera served before it took a slow request shows nothing of
  // it yet, so an earlier one keeps the write, and so does a frame of the
  // stream or a feed that gives no `server_time`.
  it("aLostUndoIsDroppedOnlyByASyncAMinuteAfterItsRequest", async () => {
    const { w: f } = await lostAfterUndo();
    f.flow.itemsChanged([sample(POLL)], null);
    expect(sending(f), "no server_time keeps it").toEqual([POLL]);
    f.flow.itemsChanged([sample(POLL)], syncedAfter(f, 30));
    expect(sending(f), "a sync 30 s on keeps it").toEqual([POLL]);
    f.flow.itemsChanged([sample(POLL)], syncedAfter(f, 59.999));
    expect(sending(f), "a sync 59.999 s on keeps it").toEqual([POLL]);
    f.flow.itemsChanged([sample(YESNO)], syncedAfter(f, 61));
    expect(sending(f), "a sync that does not show the item keeps it").toEqual([POLL]);
    f.flow.itemsChanged([sample(POLL)], syncedAfter(f, 60));
    expect([sending(f), deletes(f.f)], "a sync 60 s on drops it").toEqual([[], []]);
    expect(f.flow.strip.get()?.text, "the drop shows nothing new").toBe(OFFLINE);

    // A request that began later is measured from its own start.
    const { w: g } = await lostAfterUndo();
    const { w: h } = await lostAfterUndo(H, T0 + 120_000);
    g.flow.itemsChanged([sample(POLL)], syncedAfter(h, 0));
    h.flow.itemsChanged([sample(POLL)], syncedAfter(h, 0));
    expect([sending(g), sending(h), deletes(g.f), deletes(h.f)]).toEqual([[], [POLL], [], []]);
  });

  // A 2xx that cannot be read: hera took the write, so it is neither lost
  // nor queued. It settles uncertain: C11.2's line for 2 s, with no Undo,
  // since the device does not know the hold. An answer stays `sending` until
  // a sync settles it by its receipt. A DELETE's 2xx says the hold was
  // dropped, read or not.
  it("aTwoHundredTheDeviceCannotReadSettlesUncertain", async () => {
    for (const unreadable of [{ status: 202, json: { hold_id: 7 } }, { status: 202, text: "" }]) {
      const w = await world();
      w.f.on("POST", ANSWER, unreadable);
      expect(await w.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "uncertain", line: UNCERTAIN });
      expect(w.flow.strip.get()).toEqual(outcome(w, UNCERTAIN, POLL, "warning"));
      expect([sending(w), await w.outbox.all(), queued(w)]).toEqual([[POLL], [], []]);
      expect(await w.flow.undo()).toEqual({ type: "nothing" });
      expect(deletes(w.f), "no Undo").toEqual([]);
      w.flow.itemsChanged([settled(POLL, firstAnswerId(w.f), "recorded", RECORDED)], null);
      expect([sending(w), w.flow.strip.get()?.text]).toEqual([[], RECORDED]);
    }

    // A DELETE whose 200 cannot be read dropped the hold all the same.
    const k = await world();
    k.f.on("POST", ANSWER, accepted(H));
    k.f.on("DELETE", holdOf(H), { status: 200, text: "not json" });
    await k.flow.answer(show(sample(POLL)), "1", null, "screen");
    expect(await k.flow.undo()).toEqual({ type: "undone" });
    expect([sending(k), k.flow.strip.get(), deletes(k.f)]).toEqual([[], null, [holdOf(H)]]);
  });

  // An Undo asked before a 2xx that cannot be read waits for a sync, as after
  // a lost request: hera holds the answer, and once a sync shows its hold the
  // DELETE goes.
  it("anUndoBeforeA202ThatCannotBeReadWaitsForASync", async () => {
    const w = await world();
    const posted = gate(w.f, "POST", ANSWER, { status: 202, text: "[]" });
    w.f.on("DELETE", holdOf(H), cancelled(H));
    const answering = w.flow.answer(show(sample(POLL)), "1", null, "screen");
    await arrived(w.f, 1);
    await w.flow.undo();
    posted.open();
    expect(await answering).toEqual({ type: "uncertain", line: UNCERTAIN });
    expect([sending(w), w.flow.strip.get()?.text, w.flow.strip.get()?.undoable, deletes(w.f)]).toEqual([[POLL], UNCERTAIN, false, []]);
    w.flow.itemsChanged([heldAnswer(w, POLL, firstAnswerId(w.f), H)], null);
    await until(() => sending(w).length === 0);
    expect(deletes(w.f)).toEqual([holdOf(H)]);
  });

  // hera may report an answer's hold while the call that placed it is still
  // out, by the item's answer, after the hold's frame or without it, and
  // reports it next at its end.
  // The answer keeps that hold, so that an Undo that then waits for a sync,
  // after a lost request or a 2xx that cannot be read, takes it at once and
  // its DELETE goes, whether John asked to undo before the hold was reported
  // or after.
  it("aHoldReportedWhileTheCallIsOutIsUndoneOnceTheUndoWaits", async () => {
    const replies: [string, Scripted, string][] = [["lost", { fail: true }, OFFLINE], ["unreadable", { status: 202, text: "[]" }, UNCERTAIN]];
    for (const [reply, scripted, line] of replies) {
      for (const byItem of [false, true]) {
        for (const undoFirst of [true, false]) {
          const label = reply + ", " + (byItem ? "the item" : "the hold, then the item") + " reported " + (undoFirst ? "after" : "before") + " the Undo";
          const w = await world();
          const posted = gate(w.f, "POST", ANSWER, scripted);
          w.f.on("DELETE", holdOf(H), cancelled(H));
          const answering = w.flow.answer(show(sample(POLL)), "1", null, "screen");
          await arrived(w.f, 1);
          const answerId = firstAnswerId(w.f);
          const reportHeld = (): void => {
            if (byItem) w.flow.itemsChanged([heldAnswer(w, POLL, answerId, H)], null);
            else heraHolds(w, POLL, answerId, H);
          };
          if (undoFirst) {
            await w.flow.undo();
            reportHeld();
          } else {
            reportHeld();
            await w.flow.undo();
          }
          expect(deletes(w.f), label + ": nothing goes before the reply").toEqual([]);
          posted.open();
          expect(await answering, label).toEqual({ type: "uncertain", line });
          await until(() => !sending(w).includes(POLL));
          expect(deletes(w.f), label).toEqual([holdOf(H)]);
        }
      }
    }
  });

  // The hold an answer keeps while its call is out undoes nothing else:
  // without an Undo, a lost answer waits in the outbox under its id as
  // before; a 202 that does come back names the hold its Undo's DELETE goes
  // to, whatever hold was reported meanwhile; a held answer hold on another
  // item, a held hold of another op on the item, or a hold the item names for
  // another answer, is not kept, so the Undo waits for a sync, which drops
  // the write when it shows the item without the answer; and an answer hold's
  // end reported meanwhile is kept as an early end, by which the 202 that
  // names it settles the write.
  it("aHoldReportedWhileTheCallIsOutUndoesNothingElse", async () => {
    const w = await world();
    const posted = gate(w.f, "POST", ANSWER, { fail: true });
    const answering = w.flow.answer(show(sample(POLL)), "1", null, "screen");
    await arrived(w.f, 1);
    w.flow.holdsChanged([hold(w, H2, POLL, "held")], null);
    posted.open();
    expect(await answering).toEqual({ type: "queued" });
    expect([(await w.outbox.all()).map((entry) => entry.id), queued(w), deletes(w.f)]).toEqual([[firstAnswerId(w.f)], [POLL], []]);

    const g = await world();
    const accepting = gate(g.f, "POST", ANSWER, accepted(H));
    g.f.on("DELETE", holdOf(H), cancelled(H));
    const answered = g.flow.answer(show(sample(POLL)), "1", null, "screen");
    await arrived(g.f, 1);
    g.flow.holdsChanged([hold(g, H2, POLL, "held")], null);
    await g.flow.undo();
    accepting.open();
    expect(await answered).toEqual({ type: "held", holdId: H });
    expect([deletes(g.f), sending(g)]).toEqual([[holdOf(H)], []]);

    // No DELETE is scripted, so a hold taken in error would fail the test at its request.
    const h = await world();
    const lost = gate(h.f, "POST", ANSWER, { fail: true });
    const undone = h.flow.answer(show(sample(POLL)), "1", null, "screen");
    await arrived(h.f, 1);
    await h.flow.undo();
    h.flow.holdsChanged([hold(h, H2, STQ, "held"), hold(h, H3, POLL, "held", { op: "read" })], null);
    h.flow.itemsChanged([heldAnswer(h, POLL, A, H2)], null);
    lost.open();
    expect(await undone).toEqual({ type: "uncertain", line: OFFLINE });
    await settle();
    expect(sending(h)).toEqual([POLL]);
    // Only a sync served a minute after the request began drops the write.
    h.flow.itemsChanged([sample(POLL)], syncedAfter(h, 60));
    expect([sending(h), deletes(h.f)]).toEqual([[], []]);

    const k = await world();
    const ending = gate(k.f, "POST", ANSWER, accepted(H));
    const settling = k.flow.answer(show(sample(POLL)), "1", null, "screen");
    await arrived(k.f, 1);
    k.flow.holdsChanged([hold(k, H, POLL, "dropped", because(k, "Not sent: gateway restarted"))], null);
    ending.open();
    expect(await settling).toEqual({ type: "held", holdId: H });
    expect([sending(k), k.flow.strip.get()?.text]).toEqual([[], "Not sent: gateway restarted"]);
  });

  // The device's own earlier hold on the item is never taken for a later
  // answer. John answers (hera holds it as H1), undoes it (H1 cancelled) and
  // answers again, and undoes that before its reply, which is lost or cannot
  // be read; a lagging stream brings H1's placement and its cancellation
  // while the second call is out, or after its reply. H1 is the first
  // answer's, by the id its item names, so H1's DELETE goes once, and the
  // second answer's own hold, H2, is the one undone when the stream brings
  // it under the second answer's id.
  it("theDevicesOwnEarlierHoldIsNeverTakenForALaterAnswer", async () => {
    const replies: [string, Scripted][] = [["unreadable", { status: 202, text: "[]" }], ["lost", { fail: true }]];
    for (const [reply, scripted] of replies) {
      for (const whileOut of [true, false]) {
        const label = reply + ", H1 reported " + (whileOut ? "while the call is out" : "after the reply");
        const w = await world();
        w.f.on("POST", ANSWER, accepted(H));
        w.f.on("DELETE", holdOf(H), cancelled(H));
        expect(await w.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "held", holdId: H });
        await w.flow.undo();
        expect([sending(w), deletes(w.f)]).toEqual([[], [holdOf(H)]]);

        const posted = gate(w.f, "POST", ANSWER, scripted);
        w.f.on("DELETE", holdOf(H), refuses(404, "hold_not_found", "Nothing to undo."));
        w.f.on("DELETE", holdOf(H2), cancelled(H2));
        const answering = w.flow.answer(show(sample(POLL)), "2", null, "screen");
        await arrived(w.f, 3);
        await w.flow.undo();
        // The lagging stream: H1 held, with the item that names it under the first answer's id, then H1 cancelled.
        const firstId = firstAnswerId(w.f), secondId = String(bodyOf(w.f, posts(w.f)[1]!).answer_id);
        const lagging = (): void => {
          heraHolds(w, POLL, firstId, H);
          w.flow.holdsChanged([hold(w, H, POLL, "cancelled")], null);
        };
        if (whileOut) lagging();
        posted.open();
        await answering;
        if (!whileOut) lagging();
        await settle();
        expect(sending(w), label + ": the second answer still waits for a sync").toEqual([POLL]);
        heraHolds(w, POLL, secondId, H2);
        await until(() => sending(w).length === 0);
        expect(deletes(w.f), label).toEqual([holdOf(H), holdOf(H2)]);
        expect(w.flow.strip.get()?.text, label).not.toBe("Nothing to undo.");
      }
    }
  });

  // A held answer hold kept for an answer while its call is out is let go
  // once its cancellation is reported: a write with no hold id has sent no
  // DELETE, so a cancelled hold is not one to undo. The Undo that then waits
  // for a sync takes the hold the item next names for the answer. Here the
  // hold kept is the one the item's answer named under the answer's id,
  // since a hold's frame alone is kept for no answer (the design, 7.8).
  it("aCancelledEndLetsGoOfTheHoldKeptForAnAnswerWhileItsCallIsOut", async () => {
    const w = await world();
    const posted = gate(w.f, "POST", ANSWER, { status: 202, text: "[]" });
    w.f.on("DELETE", holdOf(H3), refuses(404, "hold_not_found", "Nothing to undo."));
    w.f.on("DELETE", holdOf(H2), cancelled(H2));
    const answering = w.flow.answer(show(sample(POLL)), "1", null, "screen");
    await arrived(w.f, 1);
    await w.flow.undo();
    heraHolds(w, POLL, firstAnswerId(w.f), H3);
    w.flow.holdsChanged([hold(w, H3, POLL, "cancelled")], null);
    posted.open();
    expect(await answering).toEqual({ type: "uncertain", line: UNCERTAIN });
    await settle();
    expect(sending(w)).toEqual([POLL]);
    heraHolds(w, POLL, firstAnswerId(w.f), H2);
    await until(() => sending(w).length === 0);
    expect(deletes(w.f)).toEqual([holdOf(H2)]);
  });

  // For each item in `sending` the flow carries the line its bar reads:
  // `Sending {key}` for an answer. The line goes when the item leaves
  // `sending`. The Swift's lines on a Mark read's own line, and on an answer
  // from the outbox, are those writes' own.
  it("theFlowCarriesTheBarsLineForEachItemOnItsWay", async () => {
    const w = await world();
    const answered = gate(w.f, "POST", ANSWER, accepted(H, { receipt: heldReceipt("Answered 2 \u00B7 ares-pipeline (hera) \u00B7 Undo") }));
    const answering = w.flow.answer(show(sample(POLL)), "2", null, "screen");
    await arrived(w.f, 1);
    expect([...w.flow.marks.get().sendingLines]).toEqual([[POLL, "Sending 2"]]);
    answered.open();
    await answering;
    expect([...w.flow.marks.get().sendingLines], "the 202's receipt is the strip's, not the bar's").toEqual([[POLL, "Sending 2"]]);
    w.flow.holdsChanged([hold(w, H, POLL, "applied")], null);
    expect([sending(w), [...w.flow.marks.get().sendingLines]]).toEqual([[POLL], [[POLL, "Sending 2"]]]);
    w.flow.itemsChanged([settled(POLL, firstAnswerId(w.f), "recorded", RECORDED)], null);
    expect([sending(w), [...w.flow.marks.get().sendingLines]]).toEqual([[], []]);
  });

  // The lines

  // The last lines of the Swift's test, which read the line off the strip
  // the flow makes for an answer; its lines on strips built by hand are in
  // strip.test.ts.
  it("theStripsLineLeavesOffTheUndoItsButtonStandsFor", async () => {
    const w = await world();
    w.f.on("POST", ANSWER, accepted(H));
    await w.flow.answer(show(sample(POLL)), "1", null, "screen");
    const strip = w.flow.strip.get()!;
    expect([strip.text, stripLine(strip)]).toEqual([POLL_LINE, "Answered File (2) only \u00B7 ares-pipeline"]);
  });

  // The strip drops exactly the trailing ` \u00B7 Undo` segment of a held
  // receipt's line while it draws the Undo button, and the flow's strip keeps
  // hera's text as it was sent. hera's line stands where the device's names
  // the option by its key, as for a poll served with no labels.
  it("theStripDropsOnlyTheTrailingUndoSegmentOfHerasOwnReceiptText", async () => {
    for (const [sent, drawn] of [
      ["Answered 1 \u00B7 Undo", "Answered 1"],
      ["Answered 1 \u00B7 Undo \u00B7 ares-pipeline", "Answered 1 \u00B7 Undo \u00B7 ares-pipeline"],
      ["Answered 1 \u00B7 Undo \u00B7 Undo", "Answered 1 \u00B7 Undo"],
      ["Answered 1 \u00B7 undo", "Answered 1 \u00B7 undo"],
      ["Answered 1 \u00B7Undo", "Answered 1 \u00B7Undo"],
    ] as const) {
      const w = await world();
      w.f.on("POST", ANSWER, accepted(H, { receipt: heldReceipt(sent) }));
      await w.flow.answer(show(unlabelled(sample(POLL))), "1", null, "screen");
      const strip = w.flow.strip.get()!;
      expect(strip.text, "hera's text is kept as it was sent").toBe(sent);
      expect([strip.undoable, stripLine(strip)], sent).toEqual([true, drawn]);
    }
  });

  // The Swift's lines on `markedUnread`, `doneForNow`, `digest`,
  // `decisionUndo` and `messageTo` are on lines no plan has composed so far.
  it("theHoldAndTheStripsLines", () => {
    expect([holdMs(-1, true), holdMs(5, false), holdMs(6, false), holdMs(4, true)]).toEqual([0, 5000, 5000, 8000]);
    expect(L.answered("A", "ares-pipeline")).toBe("Answered A \u00B7 ares-pipeline \u00B7 Undo");
    expect(L.sendingOffline("A", "14:02")).toBe("Sending A, given 14:02 offline");
    expect([L.markedRead("t"), L.noise("t")]).toEqual(["Marked read \u00B7 t \u00B7 Undo", "Noise \u00B7 t \u00B7 Undo"]);
    expect([L.moreHeld("nix-4"), L.dropHeld("nix-4")]).toEqual(["More \u00B7 nix-4 \u00B7 Undo", "Drop \u00B7 nix-4 \u00B7 Undo"]);
    expect([L.markedReadNotices(3), L.markedReadNotices(1)]).toEqual(["Marked read: 3 notices \u00B7 Undo", "Marked read: 1 notice \u00B7 Undo"]);
    expect([L.riskyPath, L.riskyOutbox]).toEqual(["Risky: answer it on the item screen.", "Offline: answer it when hera is reachable."]);
    expect([L.answerInThePane, L.nothingToSend]).toEqual(["Answer at the terminal.", "Nothing to send."]);
  });

  // A replay whose hold hera no longer keeps

  // hera's replay of a write whose hold it has pruned carries `due_at` null.
  // The 202 is read, not taken for one the device cannot read: an answer
  // settles by its final receipt, and the strip offers no Undo and shows no
  // countdown.
  it("aReplayedAnswerWhoseHoldIsGoneSettlesByItsReceipt", async () => {
    const w = await world();
    w.f.on("POST", ANSWER, accepted(H, { due_at: null, replayed: true, receipt: { state: "recorded", code: null, text: RECORDED, at: null } }));
    expect(await w.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "held", holdId: H });
    expect(w.flow.strip.get()).toEqual(outcome(w, RECORDED, POLL, "success"));
    expect(sending(w)).toEqual([]);
  });
});

// The bar of `of` on the item screen while the screen shows `version`, under the marks `w`'s flow now gives.
function bar(w: World, of: Item, version: Item): AnswerBar {
  return answerBar(of, version, "standard", { ...NO_MARKS, ...w.flow.marks.get() });
}

// The answer calls `f` was sent for the item `id`, as their places among its requests.
const answersTo = (f: ScriptedFetch, id: string): number[] => posts(f).filter((i) => f.requests[i]?.path === answerOf(id));

const held = (result: FlowResult): boolean => result.type === "held";

// What the Swift's suites take from an app over their fake gateway, which
// serves each item as hera does, is handed to the flow here: hera's 202 is
// scripted, and each snapshot and each hold's end the fake would serve is
// built as the Swift test reads it off its store, and fed as a sync feeds it.
describe("SettledAnswerContractTests.swift", () => {
  const QUESTION = "stq:nix-steward:nix-4";
  const SENT_LINE = "Sent to ingest-steward";

  // The steward's question of fleet-basic with the answer `A` under `receipt`, given by `by`.
  function answered(change: Partial<Item>, receipt: Receipt, answerId: string, over: Partial<Answer> = {}): Item {
    return withAnswer(from(FLEET, QUESTION, change), receipt, answerId, { choice: "A", given_at: "2026-11-07T22:20:06.000Z", ...over });
  }
  const sent = (answerId: string, over: Partial<Answer> = {}): Item =>
    answered({ state: "sending", stream: null, reason: null }, { state: "sent", code: null, text: SENT_LINE, at: "2026-11-07T22:20:09.000Z" }, answerId, over);
  const applied = (answerId: string, closed: string, over: Partial<Answer> = {}): Item =>
    answered({ state: "answered", stream: null, reason: { code: "answered", text: closed, at: "2026-11-07T22:20:15.000Z" } },
      { state: "applied", code: null, text: "\u2713 Applied", at: "2026-11-07T22:20:15.000Z" }, answerId, over);

  // A world whose hera holds the answer to the steward's question, given on the version `read`.
  async function asked(): Promise<{ w: World; read: Item; id: string }> {
    const w = await world();
    const read = from(FLEET, QUESTION);
    w.f.on("POST", answerOf(QUESTION), accepted(H, { target: QUESTION }));
    expect(held(await w.flow.answer(show(read), "A", null, "screen"))).toBe(true);
    return { w, read, id: firstAnswerId(w.f) };
  }

  // John's word of 2026-11-30: the strip after a form's tap read `Answered
  // 2`, as for a final answer. A question's step says what it is, the choice
  // and which question of how many, and the review of one option that it
  // submits; each is the device's own line and stands through the hold,
  // hera's held line, which knows no step, not taking its place. A review
  // of several options, as a router's form has, and an item that is no
  // form read hera's line as before.
  it("aFormsTapSaysOnTheStripWhichStepItIs", async () => {
    const heras = heldReceipt("Answered 2 \u00B7 ares-pipeline (hera) \u00B7 Undo");
    const stripOf = async (read: Item, key: string): Promise<(string | boolean | undefined)[]> => {
      const w = await world();
      w.f.on("POST", ANSWER, accepted(H, { receipt: heras }));
      const answering = w.flow.answer(show(read), key, null, "screen");
      const atTheTap = w.flow.strip.get()?.text;
      expect(held(await answering)).toBe(true);
      return [atTheTap, w.flow.strip.get()?.text, w.flow.strip.get()?.undoable, [...w.flow.marks.get().sendingLines].join()];
    };
    const title = stripTitle(from(FLEET, POLL));
    const chosen = "Chosen Both files \u2014 one migration \u00B7 question 1 of 2 \u00B7 " + title + " \u00B7 Undo", submitting = "Submitting answers \u00B7 " + title + " \u00B7 Undo";
    expect(await stripOf(from(FLEET, POLL, { form: { step: 1, steps: 3, review: false, questions: null } }), "2")).toEqual([chosen, chosen, true, POLL + ",Sending 2"]);
    const submit = { key: "1", label: "Submit answers", description: null, recommended: false, enabled: true, disabled_reason: null };
    expect(await stripOf(from(FLEET, POLL, { form: { step: 3, steps: 3, review: true, questions: null }, options: [submit] }), "1")).toEqual([submitting, submitting, true, POLL + ",Sending 1"]);
    // A review of several options and an item that is no form read `Answered`, with the option's label, and that line stands through the hold
    // too, since hera's names the key (the owner's word of 2026-12-02); hera's line takes its place only where the device's names the key itself.
    const cancelled = "Answered Cancel \u00B7 " + title + " \u00B7 Undo", both = "Answered Both files \u2014 one migration \u00B7 " + title + " \u00B7 Undo";
    expect(await stripOf(from(FLEET, POLL, { form: { step: 3, steps: 3, review: true, questions: null }, options: [submit, { ...submit, key: "2", label: "Cancel" }] }), "2"))
      .toEqual([cancelled, cancelled, true, POLL + ",Sending 2"]);
    expect(await stripOf(from(FLEET, POLL), "2")).toEqual([both, both, true, POLL + ",Sending 2"]);
    expect(await stripOf(unlabelled(from(FLEET, POLL)), "2")).toEqual(["Answered 2 \u00B7 " + title + " \u00B7 Undo", heras.text, true, POLL + ",Sending 2"]);
  });

  // C8.18: one question of a session's own call of several, chosen in its
  // dialog. The receipt is `sent` with the code `chosen`, and the item is
  // `open` again in its run at the next step, under another digest. Its
  // line shows on the strip as a success; nothing is awaited of it, as a
  // steward's `sent` is awaited for the steward's turn; and the next step
  // takes an answer of its own.
  it("aChosenStepOfAFormShowsItsLineAndAwaitsNothing", async () => {
    const w = await world();
    const read = from(FLEET, POLL, { form: { step: 1, steps: 3, review: false, questions: null } });
    w.f.on("POST", ANSWER, accepted(H));
    expect(held(await w.flow.answer(show(read), "1", null, "screen"))).toBe(true);
    const line = "\u2713 Chosen 1 of 2";
    const next = withAnswer(from(FLEET, POLL, { state: "open", reason: null, rev: read.rev + 1, ask: "Which records should the evaluation keep?",
      display_digest: "1".repeat(64), form: { step: 2, steps: 3, review: false, questions: null } }), { state: "sent", code: "chosen", text: line, at: "2026-11-07T22:20:08.000Z" },
      firstAnswerId(w.f));
    await w.clock.advance(3000);
    w.flow.holdsChanged([hold(w, H, POLL, "applied")], null);
    w.flow.itemsChanged([next], syncedAfter(w, 0));
    expect(sending(w)).toEqual([]);
    expect(w.flow.strip.get()).toMatchObject({ text: line, tone: "success", undoable: false });
    expect([...w.flow.itemsToWatch], "nothing is awaited of a chosen step").toEqual([]);
    // The step John sees now offers its options, live, and its answer is one more answer of the app's, under the step's own digest.
    const again = bar(w, next, next);
    if (again.type !== "options") throw new Error("the form's next step offers no options");
    expect([again.buttons.length > 0, again.buttons.every((button) => button.enabled)]).toEqual([true, true]);
    w.f.on("POST", ANSWER, accepted(H2));
    expect(held(await w.flow.answer(show(next), "1", null, "screen"))).toBe(true);
    expect(answersTo(w.f, POLL)).toHaveLength(2);
    expect([bodyOf(w.f, 0).display_digest === bodyOf(w.f, 1).display_digest, bodyOf(w.f, 1).answer_id === firstAnswerId(w.f)]).toEqual([false, false]);
    // A steward's `sent` is awaited still.
    const s = await world();
    s.f.on("POST", answerOf(QUESTION), accepted(H, { target: QUESTION }));
    expect(held(await s.flow.answer(show(from(FLEET, QUESTION)), "A", null, "screen"))).toBe(true);
    await s.clock.advance(3000);
    s.flow.holdsChanged([hold(s, H, QUESTION, "applied")], null);
    s.flow.itemsChanged([sent(firstAnswerId(s.f))], syncedAfter(s, 0));
    expect([[...s.flow.itemsToWatch], s.flow.strip.get()?.tone]).toEqual([[QUESTION], "neutral"]);
  });

  // C8.2's `box_open`: the receipt's line shows on the strip, the card is
  // `open` again in its run with no reason, its options take an answer again,
  // and the app sent nothing by itself.
  it("aCardRefusedUnderAnOpenBoxShowsItsLineAndTakesAnAnswerAgain", async () => {
    const w = await world();
    const read = from(FLEET, POLL);
    w.f.on("POST", ANSWER, accepted(H));
    expect(held(await w.flow.answer(show(read), "1", null, "screen"))).toBe(true);
    const line = "Not sent: a box is open in the session; answer it there first";
    const back = withAnswer(from(FLEET, POLL, { state: "open", reason: null }), { state: "refused", code: "box_open", text: line, at: "2026-11-07T22:20:08.000Z" },
      firstAnswerId(w.f));
    await w.clock.advance(3000);
    w.flow.holdsChanged([hold(w, H, POLL, "applied")], null);
    w.flow.itemsChanged([back], syncedAfter(w, 0));
    expect(sending(w)).toEqual([]);
    expect(w.flow.strip.get()).toMatchObject({ text: line, tone: "neutral", undoable: false });
    expect([back.state, back.stream, back.reason]).toEqual(["open", read.stream, null]);
    expect(bar(w, back, read)).toEqual(bar(w, read, read));
    const again = bar(w, back, read);
    if (again.type !== "options") throw new Error("the card that came back offers no options");
    expect([again.buttons.length > 0, again.buttons.every((button) => button.enabled)]).toEqual([true, true]);
    expect(answersTo(w.f, POLL)).toHaveLength(1);
    // The second answer is taken, and the router records it.
    w.f.on("POST", ANSWER, accepted(H2));
    expect(held(await w.flow.answer(show(back), "1", null, "screen"))).toBe(true);
    expect(answersTo(w.f, POLL)).toHaveLength(2);
    await w.clock.advance(3000);
    w.flow.holdsChanged([hold(w, H2, POLL, "applied")], null);
    w.flow.itemsChanged([settled(POLL, String(bodyOf(w.f, 1).answer_id), "recorded", RECORDED)], syncedAfter(w, 0));
    expect(sending(w)).toEqual([]);
    expect(w.flow.strip.get()).toMatchObject({ text: RECORDED, tone: "success" });
  });

  // An answer John gave on this device shows its receipt's line when it
  // settles, a steward's `\u2713 Applied` as a card's `\u2713 Recorded`: on the strip,
  // for 2 s, in the confirmed tone. The bar reads the gateway's lines
  // throughout: the receipt's `Sent \u00B7 ...` while the steward has not applied
  // it, then the reason the item closed on. The Swift's lines on the question
  // pinned in the steward's chat and on its detail are those screens' own.
  it("aStewardsAppliedAnswerShowsOnTheStripAsACardsRecordedDoes", async () => {
    const { w, read, id } = await asked();
    expect(w.flow.strip.get()).toMatchObject({ text: "Answered pin \u00B7 nix-steward \u00B7 Undo", undoable: true });

    // The hold ends: the letter is typed, and the steward has yet to apply it.
    await w.clock.advance(3000);
    w.flow.holdsChanged([hold(w, H, QUESTION, "applied")], null);
    w.flow.itemsChanged([sent(id)], syncedAfter(w, 0));
    expect(sending(w)).toEqual([]);
    expect(w.flow.strip.get()).toMatchObject({ text: SENT_LINE, tone: "neutral", undoable: false });
    expect([...w.flow.itemsToWatch]).toEqual([QUESTION]);
    expect(bar(w, sent(id), read)).toEqual({ type: "resolved", line: SENT_LINE });
    // The line's 2 s pass, and nothing stands on the strip while the steward works.
    await w.clock.advance(2000); w.flow.tick(w.clock.now());
    expect(w.flow.strip.get()).toBeNull();
    w.flow.itemsChanged([sent(id)], syncedAfter(w, 0));
    expect(w.flow.strip.get()).toBeNull();

    // The steward's turn: the receipt is `applied`, and the strip says so, once.
    await w.clock.advance(5000);
    const closed = applied(id, "Answered A \u00B7 10 s");
    w.flow.itemsChanged([closed], syncedAfter(w, 0));
    expect(w.flow.strip.get()).toEqual(outcome(w, "\u2713 Applied", QUESTION, "success"));
    // The closed item's bar names the letter he answered by its label, in the key's place of hera's line.
    expect(bar(w, closed, read)).toEqual({ type: "resolved", line: "Answered: pin \u00B7 10 s" });

    // The line goes after its 2 s and does not come back with a later sync of the same item.
    await w.clock.advance(2000); w.flow.tick(w.clock.now());
    expect(w.flow.strip.get()).toBeNull();
    await w.clock.advance(30_000);
    w.flow.itemsChanged([closed], syncedAfter(w, 0));
    expect([w.flow.strip.get(), [...w.flow.itemsToWatch]]).toEqual([null, []]);
  });

  // A sync that brings the applied receipt at once, the app having been away while the steward worked, shows the one line: `\u2713 Applied`.
  it("anAnswerAppliedBeforeTheAppLooksShowsAppliedAlone", async () => {
    const { w, id } = await asked();
    await w.clock.advance(8000);
    const closed = applied(id, "Answered A \u00B7 8 s");
    w.flow.holdsChanged([hold(w, H, QUESTION, "applied")], null);
    w.flow.itemsChanged([closed], syncedAfter(w, 0));
    expect(sending(w)).toEqual([]);
    expect(w.flow.strip.get()).toMatchObject({ text: "\u2713 Applied", tone: "success" });
    await w.clock.advance(2000); w.flow.tick(w.clock.now());
    await w.clock.advance(30_000);
    w.flow.itemsChanged([closed], syncedAfter(w, 0));
    expect(w.flow.strip.get()).toBeNull();
  });

  // The steward's default won after John's letter was typed: the receipt's
  // own line shows as it settles, in no confirmed tone, and the question is
  // back in its run.
  it("anAnswerSentThatADefaultOvertookShowsItsLine", async () => {
    const { w, read, id } = await asked();
    await w.clock.advance(3000);
    w.flow.holdsChanged([hold(w, H, QUESTION, "applied")], null);
    w.flow.itemsChanged([sent(id)], syncedAfter(w, 0));
    expect(sending(w)).toEqual([]);
    await w.clock.advance(2000); w.flow.tick(w.clock.now());
    const line = "Default applied 17:00Z: hold; your A was not applied";
    const overtaken = answered({ state: "not_applied", stream: "blocking", reason: { code: "not_applied", text: line, at: "2026-11-07T22:20:12.000Z" } },
      { state: "not_applied", code: null, text: line, at: "2026-11-07T22:20:12.000Z" }, id);
    w.flow.itemsChanged([overtaken], syncedAfter(w, 0));
    expect(w.flow.strip.get()).toMatchObject({ text: line, tone: "neutral" });
    expect(bar(w, overtaken, read)).toEqual({ type: "settled", line, toSession: true });
  });

  // An answer given from a notification, or on another device, shows the
  // winner's line on the bar, and nothing on this device's strip, whose write
  // it was not. The Swift also reads the closed item's receipt back from its
  // store after the sync; here the closed snapshot is the test's own, handed
  // to the flow, so that line would hold nothing and is not carried (W7's
  // Task 15, M32).
  it("anAnswerGivenElsewhereShowsItsWinnersLineAndNoReceipt", async () => {
    const theirs = "0d1e2f3a-4b5c-4d6e-8f70-112233445566";
    // `shown` is the closed item's line as its bar says it: hera's as sent for an answer from a notification, whose line is of another form, and with the
    // letter's label in the key's place for one from the app.
    const rows: { by: string; device: string | null; via: string | null; path: string; closed: string; shown: string }[] = [
      { by: "ha", device: "ha", via: "iphone", path: "notification", closed: "Answered A from the iPhone", shown: "Answered A from the iPhone" },
      { by: "app", device: "aa11bb22cc33", via: null, path: "screen", closed: "Answered A \u00B7 9 s", shown: "Answered: pin \u00B7 9 s" },
    ];
    for (const row of rows) {
      const w = await world();
      const read = from(FLEET, QUESTION);
      const given = { by: row.by, device_id: row.device, via: row.via, path: row.path };
      w.flow.itemsChanged([sent(theirs, given)], syncedAfter(w, 0));
      expect(w.flow.strip.get(), row.by).toBeNull();
      expect(bar(w, sent(theirs, given), read), row.by).toEqual({ type: "resolved", line: SENT_LINE });
      const closed = applied(theirs, row.closed, given);
      w.flow.itemsChanged([closed], syncedAfter(w, 0));
      expect(w.flow.strip.get(), row.by).toBeNull();
      expect(bar(w, closed, read), row.by).toEqual({ type: "resolved", line: row.shown });
    }
  });
});

describe("DeclaredShapesContractTests.swift", () => {
  const MENU_CARD = "qna:5d6e7f8a9b0c";
  const NOT_SENT = "Not sent: already answered in the pane";

  // The decorated menu as hera serves it once it was answered in its pane
  // while John's tap was in its hold (C1.8's rule 7): out of the stream, with
  // C1.5's reason, his answer dropped and held no more.
  function withdrawn(answerId: string): Item {
    return withAnswer(from(DECLARED, MENU_CARD, { state: "resolved_elsewhere", stream: null,
      reason: { code: "answered_in_pane", text: "Answered in the pane", at: "2026-11-07T22:20:06.000Z" } }),
      { state: "dropped", code: "resolved", text: NOT_SENT, at: "2026-11-07T22:20:06.000Z" }, answerId, { choice: "2" });
  }

  // The withdrawal reaches the flow as the hold's end and as the item's
  // snapshot, in either order: the strip reads the one line either way. The
  // Swift's last lines, on the withdrawn card in the history, are held on the
  // card as hera serves it after the withdrawal, where the Swift reads the
  // card its manifest holds withdrawn.
  it("aCardAnsweredInThePaneDuringTheHoldDropsTheAnswer", async () => {
    for (const holdFirst of [true, false]) {
      const w = await world();
      const read = from(DECLARED, MENU_CARD);   // the version the screen showed at the tap
      w.f.on("POST", answerOf(MENU_CARD), accepted(H, { target: MENU_CARD }));
      expect(held(await w.flow.answer(show(read), "2", null, "screen"))).toBe(true);
      // Before the hold falls due, the menu is answered in its pane.
      const stored = withdrawn(firstAnswerId(w.f));
      const dropped = hold(w, H, MENU_CARD, "dropped", { reason: { code: "resolved", text: NOT_SENT, at: "2026-11-07T22:20:06.000Z" } });
      if (holdFirst) w.flow.holdsChanged([dropped], null);
      w.flow.itemsChanged([stored], syncedAfter(w, 0));
      if (!holdFirst) w.flow.holdsChanged([dropped], null);
      expect(sending(w)).toEqual([]);
      expect(w.flow.strip.get()).toMatchObject({ text: NOT_SENT, undoable: false, tone: "neutral" });
      expect(bar(w, stored, read)).toEqual({ type: "resolved", line: "Answered in the pane" });
      expect(historyActions(stored)).toEqual([]);
      // The hold's own time brings nothing more: nothing of the tap is typed.
      await w.clock.advance(3000);
      w.flow.itemsChanged([stored], syncedAfter(w, 0));
      expect(w.f.requests).toHaveLength(1);
      w.f.on("POST", answerOf(MENU_CARD), refuses(409, "already_answered", "Already answered in the pane."));
      expect(await w.flow.answer(show(read), "2", null, "screen")).toEqual({ type: "refused", line: "Already answered in the pane." });
    }
  });

  // An Undo tapped as the gateway withdraws the card, before the app has
  // heard of it, meets a hold that hera dropped. hera answers 404
  // `hold_not_found`, and the strip reads its line; nothing of the tap is
  // cancelled or typed.
  it("anUndoAfterAWithdrawalFindsNothingToUndo", async () => {
    const w = await world();
    const read = from(DECLARED, MENU_CARD);
    w.f.on("POST", answerOf(MENU_CARD), accepted(H, { target: MENU_CARD }));
    w.f.on("DELETE", holdOf(H), refuses(404, "hold_not_found", "Nothing to undo."));
    expect(held(await w.flow.answer(show(read), "2", null, "screen"))).toBe(true);
    await w.flow.undo();
    expect([sending(w), w.flow.strip.get()?.text]).toEqual([[], "Nothing to undo."]);
    expect(w.f.requests.at(-1)?.method).toBe("DELETE");
    const stored = withdrawn(firstAnswerId(w.f));
    w.flow.holdsChanged([hold(w, H, MENU_CARD, "dropped")], null);
    w.flow.itemsChanged([stored], syncedAfter(w, 0));
    expect([stored.answer?.receipt.state, stored.answer?.hold_id, stored.answer?.due_at]).toEqual(["dropped", null, null]);
    expect(bar(w, stored, read)).toEqual({ type: "resolved", line: "Answered in the pane" });
    expect(w.flow.strip.get()?.text).toBe("Nothing to undo.");
  });
});

describe("DeclaredPollContractTests.swift", () => {
  const PROTECTED = "ask:3f2b8c1d-6a4e-4f70-9b21-5c8d7e6f0a14", ROUTINE = "ask:7a1c5e9d-2b4f-4c6a-8d0e-1f3a5b7c9d2e";
  const LA = "America/Los_Angeles";

  // The flow's half of the Swift's test: a swipe's answer is refused on the
  // device, offline it is refused and never queued, and on its screen the tap
  // goes under its hold, with Undo. Its lines on the row are in keyMap.test.ts.
  it("aProtectedDeclaredPollIsAnsweredOnlyOnItsScreen", async () => {
    const poll = from(DECLARED, PROTECTED);
    // A swipe's answer is refused on the device, before anything is sent.
    const swiped = await world();
    expect(await swiped.flow.answer(show(poll), "A", null, "swipe")).toEqual({ type: "refused", line: "Risky: answer it on the item screen." });
    expect(swiped.f.requests).toEqual([]);
    // Offline it is refused, and never queued.
    const unreached = await world();
    unreached.knobs.offline = true;
    expect(await unreached.flow.answer(show(poll), "A", null, "screen")).toEqual({ type: "refused", line: "Offline: answer it when hera is reachable." });
    expect([await unreached.outbox.all(), unreached.f.requests]).toEqual([[], []]);
    // On its screen the tap goes under its hold, with Undo.
    const w = await world();
    w.f.on("POST", answerOf(PROTECTED), accepted(H, { target: PROTECTED }));
    expect(held(await w.flow.answer(show(poll), "A", null, "screen"))).toBe(true);
    expect(posts(w.f).map((i) => w.f.requests[i]?.path)).toEqual(["/v1/items/ask:3f2b8c1d-6a4e-4f70-9b21-5c8d7e6f0a14/answer"]);
    const answer = bodyOf(w.f, 0);
    expect([answer.choice, answer.condition, answer.path, answer.outbox]).toEqual(["A", null, "screen", false]);
    expect(answer.display_digest).toBe("f78048fae7442542339c3bcb8dc2509d1183336c165bce741dbea0aa0f380ff8");
    expect(w.flow.strip.get()?.text).toBe("Answered Push now \u00B7 ares-pipeline \u00B7 Undo");
  });

  // The flow's two lines of the Swift's test, at the deadline itself: the
  // app applies no default and refuses nothing, and once the session acted
  // hera refuses the answer. Its lines on the screen are in itemScreen.test.ts.
  it("aDeadlinePassedLeavesTheAnswersUntilTheSessionActs", async () => {
    const then = parseWireTime("2026-11-08T00:08:05.412Z")!;
    const w = await world({}, then);
    w.f.on("POST", answerOf(PROTECTED), accepted(H, { target: PROTECTED, due_at: "2026-11-08T00:08:08.412Z" }));
    expect(held(await w.flow.answer(show(from(DECLARED, PROTECTED)), "B", null, "screen"))).toBe(true);
    expect(bodyOf(w.f, 0).given_at).toBe("2026-11-08T00:08:05.412Z");
    // The session acted.
    const acted = await world({}, then);
    acted.f.on("POST", answerOf(PROTECTED), refuses(409, "already_answered", "Already answered in the pane."));
    expect(await acted.flow.answer(show(from(DECLARED, PROTECTED)), "B", null, "screen")).toEqual({ type: "refused", line: "Already answered in the pane." });
    expect(sending(acted)).toEqual([]);
  });

  // An answer `B` to the routine poll whose label's send ended as `ended`
  // serves it, after the sync that brings it.
  it("aLabelNotSentComesBackOpenAndAnUncertainOneOffersNoAnswer", async () => {
    async function ended(change: Partial<Item>, receipt: Receipt): Promise<{ w: World; read: Item; now: Item }> {
      const w = await world();
      const read = from(DECLARED, ROUTINE);
      w.f.on("POST", answerOf(ROUTINE), accepted(H, { target: ROUTINE }));
      expect(held(await w.flow.answer(show(read), "B", null, "screen"))).toBe(true);
      const now = withAnswer(from(DECLARED, ROUTINE, change), receipt, firstAnswerId(w.f), { choice: "B" });
      await w.clock.advance(3000);
      w.flow.holdsChanged([hold(w, H, ROUTINE, "applied")], null);
      w.flow.itemsChanged([now], syncedAfter(w, 0));
      expect(sending(w)).toEqual([]);
      return { w, read, now };
    }
    const at = "2026-11-07T22:20:08.000Z";
    {
      const { w, read, now: back } = await ended({ state: "open", stream: "rest", reason: null }, { state: "refused", code: "not_sent", text: "Not sent", at });
      expect(w.flow.strip.get()).toMatchObject({ text: "Not sent", tone: "neutral", undoable: false });
      const again = bar(w, back, read);
      if (again.type !== "options") throw new Error("the poll that came back offers no options");
      expect([again.buttons.map((button) => button.key), again.buttons.every((button) => button.enabled)]).toEqual([["A", "B", "C"], true]);
      // The app sent nothing by itself.
      expect(answersTo(w.f, ROUTINE)).toHaveLength(1);
      w.f.on("POST", answerOf(ROUTINE), accepted(H2, { target: ROUTINE }));
      expect(held(await w.flow.answer(show(back), "B", null, "screen"))).toBe(true);
      const ids = answersTo(w.f, ROUTINE).map((i) => String(bodyOf(w.f, i).answer_id));
      expect([ids.length, ids.every(isUuid), ids[0] !== ids[1]]).toEqual([2, true, true]);
    }
    {
      const { w, read, now: unsure } = await ended({ state: "uncertain", stream: "rest", reason: { code: "uncertain", text: UNCERTAIN, at } },
        { state: "uncertain", code: null, text: UNCERTAIN, at });
      expect(w.flow.strip.get()).toMatchObject({ text: UNCERTAIN, tone: "warning" });
      expect(bar(w, unsure, read)).toEqual({ type: "settled", line: UNCERTAIN, toSession: true });
      expect(presentRow(unsure, NO_MARKS, w.clock.now(), LA).marks).toContainEqual({ kind: "check" });
      const screen = shownScreen({ item: unsure, version: read, nowMs: w.clock.now(), timeZone: LA, size: "standard", local: NO_MARKS, offline: false });
      expect(optionFor({ type: "choose", index: 0 }, screen)).toBeNull();
    }
    {
      const changed = "That question changed or was answered locally. No input sent.";
      const { w, read, now } = await ended({ state: "refused", stream: null, reason: { code: "refused", text: "Changed or answered in the pane; nothing sent", at } },
        { state: "refused", code: "changed", text: changed, at });
      expect(w.flow.strip.get()?.text).toBe(changed);
      expect(bar(w, now, read)).toEqual({ type: "resolved", line: "Changed or answered in the pane; nothing sent" });
    }
  });
});

describe("PermissionDialogContractTests.swift", () => {
  // The flow's half of the Swift's test, on permission-r8 as dialog-basic
  // serves it: a swipe's answer is refused, and offline the answer is refused
  // with nothing queued. Its lines on the keys and the row are in keyMap.test.ts.
  it("yArmsTheYesAndOnlyTheScreenAnswers", async () => {
    const dialog = from(DIALOGS, "qna:4e7a1c9b0d2f");
    const live = await world();
    expect(await live.flow.answer(show(dialog), "1", null, "swipe")).toEqual({ type: "refused", line: "Risky: answer it on the item screen." });
    expect([await live.outbox.all(), live.f.requests, sending(live)]).toEqual([[], [], []]);

    const cut = await world();
    cut.knobs.offline = true;
    expect(await cut.flow.answer(show(dialog), "1", null, "screen")).toEqual({ type: "refused", line: "Offline: answer it when hera is reachable." });
    expect([await cut.outbox.all(), queued(cut), cut.f.requests]).toEqual([[], [], []]);
  });
});

// What the Swift has no test of, the flow's stores and calls being a
// database's and a browser's here: what waits is read and written with a
// wait, a call can fail before it is sent, and the cells are told once.
describe("the answer flow: this client's own", () => {
  // J90 (C8.21): the two acts of the notice of an answer that was not delivered.
  it("theNoticeOfAnAnswerNotDeliveredTriesAgainOrOpensItsQuestionAgainUnheld", async () => {
    const NOTICE = "pipe:not-delivered:3";
    const notice = sample(POLL, { id: NOTICE, kind: "notice", notice_action: "undelivered", about: { item_id: POLL, key: "1" } });
    const w = await world();
    w.f.on("POST", "/v1/items/" + NOTICE + "/redeliver", { status: 200, json: { item_id: POLL, state: "delivering" } });
    w.f.on("POST", "/v1/items/" + NOTICE + "/reanswer", { status: 200, json: { item_id: POLL, state: "open" } });
    expect(await w.flow.redeliver(notice, "redeliver")).toEqual({ type: "done", itemId: POLL, state: "delivering" });
    expect(await w.flow.redeliver(notice, "reanswer")).toEqual({ type: "done", itemId: POLL, state: "open" });
    // Each is a signed write of its own id and nothing else: no hold, no strip, no mark.
    expect(w.f.requests.map((request) => request.method + " " + request.path)).toEqual(["POST /v1/items/" + NOTICE + "/redeliver", "POST /v1/items/" + NOTICE + "/reanswer"]);
    expect(Object.keys(bodyOf(w.f, 0))).toEqual(["write_id"]);
    expect(bodyOf(w.f, 0).write_id).not.toBe(bodyOf(w.f, 1).write_id);
    expect([w.flow.strip.get(), sending(w)]).toEqual([null, []]);

    // hera's refusal reads as hera wrote it; a call that got no answer is Offline.
    w.f.on("POST", "/v1/items/" + NOTICE + "/redeliver", refuses(409, "item_changed", "The question is no longer waiting on this answer."));
    expect(await w.flow.redeliver(notice, "redeliver")).toEqual({ type: "refused", line: "The question is no longer waiting on this answer." });
    w.f.on("POST", "/v1/items/" + NOTICE + "/reanswer", { fail: true });
    expect(await w.flow.redeliver(notice, "reanswer")).toEqual({ type: "refused", line: OFFLINE });

    // Any other item is refused before anything is sent: another notice, a question, and a notice with a value this build does not know.
    const sent = w.f.requests.length;
    for (const other of [sample(POLL, { id: NOTICE, kind: "notice", notice_action: "review-router" }), sample(POLL, { notice_action: "undelivered" })])
      expect(await w.flow.redeliver(other, "redeliver")).toEqual({ type: "refused", line: "Answer at the terminal." });
    expect(w.f.requests.length).toBe(sent);
  });

  // W7's Task 53: the tick that lets go of a lost write that is no answer, a
  // minute after its request (flowText.test.ts), lets go of no answer. An
  // answer whose Undo waits for a sync is settled by what its item says and
  // by nothing else: hera may hold it under a receipt that is not final, and
  // a sync alone shows that. Past the minute, with no sync page, it is
  // `sending` still, and the sync that shows the item without it drops it.
  it("noTickDropsAnAnswerWhoseUndoWaitsForASync", async () => {
    const { w: f } = await lostAfterUndo();
    for (const seconds of [59, 1, 60]) {
      await f.clock.advance(seconds * 1000);
      f.flow.tick(f.clock.now());
      expect(sending(f), "after " + String(seconds) + " s more").toEqual([POLL]);
    }
    f.flow.itemsChanged([sample(POLL)], syncedAfter(f, 0));
    expect([sending(f), deletes(f.f)]).toEqual([[], []]);
  });

  // Only a call that got no answer may have reached hera. One that failed
  // before it was sent, as it was built or signed, or because the parser
  // would rewrite its target, is refused at once: nothing is queued, nothing
  // is marked uncertain, and its item takes an answer again.
  it("aCallThatWasNeverSentIsRefusedAtOnce", async () => {
    const failures: [string, unknown][] = [["the key cannot be read", new Error("no key")], ["the target is refused", new GatewayError("target")]];
    for (const [label, failure] of failures) {
      const w = await world({ client: { call: () => Promise.reject(failure) } });
      expect(await w.flow.answer(show(sample(POLL)), "1", null, "screen"), label).toEqual({ type: "refused", line: "Answer at the terminal." });
      expect(w.flow.strip.get(), label).toEqual(standing(w, notSentLine(sample(POLL), "1", "Answer at the terminal."), POLL));
      expect([sending(w), queued(w), await w.outbox.all()], label).toEqual([[], [], []]);
    }
    // A routine answer whose item's id is out of form: its call is never built.
    const w = await world();
    expect(await w.flow.answer(show(sample(POLL, { id: "qna:../x" })), "1", null, "screen")).toEqual({ type: "refused", line: "Answer at the terminal." });
    expect([w.f.requests, sending(w), await w.outbox.all()]).toEqual([[], [], []]);
    // A client whose pairing has ended sends nothing, and the write is over.
    const ended = await world({ client: { call: () => Promise.reject(new GatewayError("notPaired")) } });
    expect(await ended.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "refused", line: "This device was revoked." });
    expect([sending(ended), ended.flow.strip.get(), await ended.outbox.all()]).toEqual([[], null, []]);
  });

  // Only hera's own word is a refusal (the design, 7.5 and section 4). Two
  // proxies stand between the page and hera, and what one of them answers
  // outside 2xx brings no body of C0.6's, so no code. Such an answer of 500 or
  // more says only that the call got no answer of hera's, which may hold it
  // all the same: a routine answer waits under its own id and `given_at`, and
  // any other is uncertain, its item `sending`, until a sync settles it. One
  // under 500 came from a proxy that did not pass the request on, and hera's
  // own 500 carries its code: both are refusals, as they were.
  it("aProxysAnswerOfFiveHundredOrMoreIsNoRefusalOfAnAnswer", async () => {
    const w = await world();
    w.f.on("POST", ANSWER, { status: 502, text: BAD_GATEWAY });
    expect(await w.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    const first = bodyOf(w.f, 0);
    expect((await w.outbox.all()).map((entry) => [entry.id, entry.given_at])).toEqual([[first.answer_id, first.given_at]]);
    expect([sending(w), queued(w), w.flow.strip.get()]).toEqual([[], [POLL], queuedStrip(w, POLL)]);
    // It goes again under the same id, so that hera replays what it took.
    w.f.on("POST", ANSWER, accepted(H));
    await w.flow.flush();
    expect([bodyOf(w.f, 1).answer_id, bodyOf(w.f, 1).given_at, bodyOf(w.f, 1).outbox]).toEqual([first.answer_id, first.given_at, true]);

    // A risky answer never waits: it is uncertain, and hera's hold of it, named under its answer id, can be undone.
    const risky = await world(), dialog = actable(item("d3-permission"));
    risky.f.on("POST", answerOf(DIALOG), { status: 502, text: BAD_GATEWAY });
    risky.f.on("DELETE", holdOf(H), cancelled(H, DIALOG));
    expect(await risky.flow.answer(show(dialog), "1", null, "screen")).toEqual({ type: "uncertain", line: UNCERTAIN });
    expect([await risky.outbox.all(), sending(risky), queued(risky)]).toEqual([[], [DIALOG], []]);
    expect(risky.flow.strip.get()).toEqual(standing(risky, noReplyLine(dialog, "1"), DIALOG));
    risky.flow.itemsChanged([withAnswer({ ...dialog, state: "held" }, heldReceipt(POLL_LINE), firstAnswerId(risky.f),
      { hold_id: H, due_at: formatWireTime(risky.clock.now() + 3000) })], null);
    expect(await risky.flow.undo()).toEqual({ type: "undone" });
    expect([deletes(risky.f), sending(risky)]).toEqual([[holdOf(H)], []]);

    // A proxy's answer under 500, and hera's own 500, are refusals: nothing waits and nothing is uncertain.
    const refusals: [Scripted, string][] = [[{ status: 404, text: BAD_GATEWAY }, "Not sent: hera refused (404)"],
      [refuses(500, "internal", "Gateway error: nothing sent."), "Gateway error: nothing sent."]];
    for (const [answer, line] of refusals) {
      const g = await world();
      g.f.on("POST", ANSWER, answer);
      expect(await g.flow.answer(show(sample(POLL)), "1", null, "screen"), line).toEqual({ type: "refused", line });
      expect([await g.outbox.all(), sending(g), queued(g), g.flow.strip.get()], line).toEqual([[], [], [], standing(g, notSentLine(sample(POLL), "1", line), POLL)]);
      expect(g.flow.strip.get()?.text.match(/Not sent/g), "said once").toHaveLength(1);
    }
  });

  // An Undo that did not reach hera, or that hera refused for itself, leaves
  // the hold as it stands, and hera types the answer when the hold is due.
  // So the strip offers Undo again, under the line that says why, until the
  // hold's `due_at`: on a phone the strip's button is the one way to it. A
  // proxy's answer to the DELETE is no word of hera's, whatever its status:
  // it reads `Offline`, and a proxy's 404 or 409 is never taken for hera's
  // `hold_not_found` or `hold_applied`, which would say undone, or too late,
  // of a hold that still stands.
  it("anUndoThatDidNotReachHeraIsOfferedAgainWhileItsHoldStands", async () => {
    const offered = (text: string): Strip => ({ text, undoable: true, tone: "neutral", target: POLL, untilMs: T0 + 3000, holdId: H });
    const rateLimited: Scripted = { status: 429, json: { error: { code: "rate_limited", reason: "Too many requests: wait 1 s.", args: {}, retry_after_s: 1 } } };
    const cases: [string, Scripted, string][] = [["a proxy's 502", { status: 502, text: BAD_GATEWAY }, OFFLINE], ["no answer", { fail: true }, OFFLINE],
      ["a proxy's 404", { status: 404, text: BAD_GATEWAY }, OFFLINE], ["a proxy's 409", { status: 409, text: BAD_GATEWAY }, OFFLINE],
      ["hera's own refusal of the request", rateLimited, "Too many requests: wait 1 s."]];
    for (const [label, answer, line] of cases) {
      const w = await world();
      w.f.on("POST", ANSWER, accepted(H));
      w.f.on("DELETE", holdOf(H), answer);
      await w.flow.answer(show(sample(POLL)), "1", null, "screen");
      await w.clock.advance(1000);
      expect(await w.flow.undo(), label).toEqual({ type: "refused", line });
      expect([sending(w), w.flow.strip.get()], label).toEqual([[POLL], offered(line)]);
      expect(offersUndoOfHold(w.flow.strip.get(), H), label).toBe(true);
      // The strip's Undo sends the DELETE again, and hera's 200 undoes the hold.
      w.f.on("DELETE", holdOf(H), cancelled(H));
      expect(await w.flow.undo(), label).toEqual({ type: "undone" });
      expect([sending(w), deletes(w.f), w.flow.strip.get()], label).toEqual([[], [holdOf(H), holdOf(H)], null]);
    }

    // Past the hold's `due_at` nothing is left to offer: the line shows for 2 s, with no Undo.
    const late = await world();
    late.f.on("POST", ANSWER, accepted(H));
    const undoing = gate(late.f, "DELETE", holdOf(H), { status: 502, text: BAD_GATEWAY });
    await late.flow.answer(show(sample(POLL)), "1", null, "screen");
    const undone = late.flow.undo();
    await arrived(late.f, 2);
    await late.clock.advance(3000);
    undoing.open();
    expect(await undone).toEqual({ type: "refused", line: OFFLINE });
    expect(late.flow.strip.get()).toEqual(outcome(late, OFFLINE, POLL));

    // Nor is the Undo offered again for a write that settled while its DELETE
    // was out (the residual round's C6 b): hera applied the hold meanwhile, so
    // the button would stand for nothing. The line shows for 2 s, with no Undo.
    const applied = await world();
    applied.f.on("POST", ANSWER, accepted(H));
    const out = gate(applied.f, "DELETE", holdOf(H), { status: 502, text: BAD_GATEWAY });
    await applied.flow.answer(show(sample(POLL)), "1", null, "screen");
    await applied.clock.advance(1000);
    const asked = applied.flow.undo();
    await arrived(applied.f, 2);
    applied.flow.holdsChanged([hold(applied, H, POLL, "applied")], null);
    out.open();
    expect(await asked).toEqual({ type: "refused", line: OFFLINE });
    expect(applied.flow.strip.get()).toEqual(outcome(applied, OFFLINE, POLL));
    expect([await applied.flow.undo(), deletes(applied.f)]).toEqual([{ type: "nothing" }, [holdOf(H)]]);

    // Another write's live Undo strip is never replaced by it.
    const two = await world();
    two.f.on("POST", ANSWER, accepted(H));
    const first = gate(two.f, "DELETE", holdOf(H), { status: 502, text: BAD_GATEWAY });
    await two.flow.answer(show(sample(POLL)), "1", null, "screen");
    const firstUndo = two.flow.undo();
    await arrived(two.f, 2);
    two.f.on("POST", answerOf(MENU), accepted(H2, { target: MENU }));
    await two.flow.answer(show(sample(MENU)), "1", null, "screen");
    first.open();
    expect(await firstUndo).toEqual({ type: "refused", line: OFFLINE });
    expect(two.flow.strip.get()).toMatchObject({ undoable: true, target: MENU, holdId: H2 });
  });

  // The flow itself keeps a risky, a protected and a Positron item's answer
  // from the outbox, offline at the tap and after a lost call: the outbox,
  // which would refuse each, is never asked, and the item is never `queued`,
  // not for the time of a write.
  it("anAnswerThatMayNotWaitIsNeverHandedToTheOutbox", async () => {
    const mayNot = [sample(YESNO), from(DECLARED, "ask:3f2b8c1d-6a4e-4f70-9b21-5c8d7e6f0a14"), sample(POLL, { positron: true })];
    for (const target of mayNot) {
      const stopped = await stoppableOutbox();
      const w = await world({ outbox: stopped });
      const marked: string[][] = [];
      w.flow.marks.subscribe((marks) => { marked.push([...marks.queued]); });
      w.knobs.offline = true;
      const tap = w.flow.answer(show(target), "1", null, "screen");
      expect(w.flow.strip.get(), target.id).toEqual(outcome(w, "Offline: answer it when hera is reachable.", target.id));
      expect(await tap, target.id).toEqual({ type: "refused", line: "Offline: answer it when hera is reachable." });
      w.knobs.offline = false;
      w.f.on("POST", answerOf(target.id), { fail: true });
      expect(await w.flow.answer(show(target), "1", null, "screen"), target.id).toEqual({ type: "uncertain", line: UNCERTAIN });
      expect([stopped.asked, marked.flat(), await stopped.all()], target.id).toEqual([0, [], []]);
    }
  });

  // An answer goes under the id it is given, where its caller made one.
  it("anAnswerGoesUnderTheIdItIsGiven", async () => {
    const w = await world();
    w.f.on("POST", ANSWER, accepted(H));
    await w.flow.answer(show(sample(POLL)), "1", null, "swipe", A);
    expect([bodyOf(w.f, 0).answer_id, bodyOf(w.f, 0).path]).toEqual([A, "swipe"]);
  });

  // Once the 202 is back, a second answer to the item is refused with hera's line for the first.
  it("aSecondAnswerIsRefusedWithHerasLineOnceThe202IsBack", async () => {
    const w = await world();
    w.f.on("POST", ANSWER, accepted(H, { receipt: heldReceipt("Answered 1 \u00B7 Undo") }));
    await w.flow.answer(show(unlabelled(sample(POLL))), "1", null, "screen");
    expect(await w.flow.answer(show(unlabelled(sample(POLL))), "2", null, "screen")).toEqual({ type: "refused", line: "Answered 1 \u00B7 Undo" });
    // The line of an answer that names its option by the label stands, and is what a second answer is refused with.
    const named = await world();
    named.f.on("POST", ANSWER, accepted(H, { receipt: heldReceipt("Answered 1 \u00B7 Undo") }));
    await named.flow.answer(show(sample(POLL)), "1", null, "screen");
    expect([named.flow.strip.get()?.text, await named.flow.answer(show(sample(POLL)), "2", null, "screen")]).toEqual([POLL_LINE, { type: "refused", line: POLL_LINE }]);
  });

  // Another answer's final receipt on an item whose answer is on its way settles nothing and shows nothing.
  it("anotherAnswersReceiptOnTheItemShowsNothing", async () => {
    const w = await world();
    w.f.on("POST", ANSWER, accepted(H));
    await w.flow.answer(show(sample(POLL)), "1", null, "screen");
    await w.clock.advance(3000); w.flow.tick(w.clock.now());
    const kept = w.flow.strip.get();
    expect(kept).toMatchObject({ text: withoutUndo(POLL_LINE), undoable: false });
    w.flow.itemsChanged([settled(POLL, newUuid(), "sent", "Sent to ingest-steward")], null);
    expect([w.flow.strip.get(), sending(w), [...w.flow.itemsToWatch]]).toEqual([kept, [POLL], []]);
  });

  // A refusal of an answer John has asked to undo shows nothing: the strip stopped saying it was answered at his Undo.
  it("aRefusalOfAnAnswerJohnUndidShowsNothing", async () => {
    const w = await world();
    const posted = gate(w.f, "POST", ANSWER, refuses(409, "item_changed", "Item changed: look again."));
    const answering = w.flow.answer(show(sample(POLL)), "1", null, "screen");
    await arrived(w.f, 1);
    expect(await w.flow.undo()).toEqual({ type: "waiting" });
    posted.open();
    expect(await answering).toEqual({ type: "refused", line: "Item changed: look again." });
    expect([w.flow.strip.get(), sending(w), deletes(w.f)]).toEqual([null, [], []]);
  });

  // CC-236. He answers one item, then the next within seconds; hera then refuses the first, whose question was answered at the terminal or
  // changed, and closes its item with it. The second's Undo has the strip and the first has no row to say her line on, so that until CC-236
  // it was said nowhere. It waits behind that Undo and is said once the strip is free, after the answer's words and its session's title, as
  // the line of a walk that stopped is (`showStopped`): standing, with no control, its item being closed, and no row marked.
  it("aRefusalThatClosedItsItemIsSaidOnceANewerUndoHasLetTheStripGo", async () => {
    const WHY = "That question changed or was answered locally. No input sent.", SAID = "File (2) only \u00B7 ares-pipeline \u00B7 " + WHY;
    // The receipt `state` of the first answer comes with its item in `stream`, the second's Undo on the strip; then that Undo is pressed, and the
    // strip is free. The first is given at a tap or, `queued`, goes from the outbox once hera is heard, by a write that keeps no name of its own.
    async function behindAnUndo(state: string, stream: "rest" | null, queued = false): Promise<{ w: World; during: boolean; after: Strip | null }> {
      const w = await world();
      w.f.on("POST", ANSWER, accepted(H));
      w.f.on("POST", answerOf(YESNO), accepted(H2, { target: YESNO }));
      w.knobs.offline = queued;
      await w.flow.answer(show(sample(POLL)), "1", null, "screen");
      w.knobs.offline = false;
      if (queued) await w.flow.flush();
      const first = firstAnswerId(w.f);
      await w.flow.answer(show(sample(YESNO)), "1", null, "screen");
      const newer = w.flow.strip.get();
      w.flow.itemsChanged([withAnswer(sample(POLL, { stream }), { state, code: null, text: state === "recorded" ? RECORDED : WHY, at: null }, first)], null);
      const during = newer?.undoable === true && w.flow.strip.get() === newer;
      w.flow.holdsChanged([hold(w, H2, YESNO, "cancelled")], null);
      return { w, during, after: w.flow.strip.get() };
    }
    for (const queued of [false, true]) {
      const { w, during, after } = await behindAnUndo("refused", null, queued);
      expect([during, after, [...w.flow.marks.get().returned]], String(queued)).toEqual([true, { ...standing(w, SAID, POLL), shut: true }, []]);
    }
    // So is a Reply's, as the words of a suggested reply's own box are, and a held Chat's, each under its own word: they name no option.
    for (const [op, word] of [["reply", "Reply"], ["chat", "Chat"]] as const) {
      const w = await world(), asked = item("c17-poll-r6"), path = "/v1/items/" + asked.id + "/" + op;
      w.f.on("POST", path, accepted(H, { op, target: asked.id, chat_id: op === "chat" ? "chat:0a1b2c3d-1794000000" : null }));
      w.f.on("POST", answerOf(YESNO), accepted(H2, { target: YESNO }));
      expect(op === "reply" ? await w.flow.reply(show(asked), "Both, one migration.") : (await w.flow.heldChat(show(asked), null, false)).result).toEqual({ type: "held", holdId: H });
      const id = String(bodyOf(w.f, 0)["message_id"]);
      await w.flow.answer(show(sample(YESNO)), "1", null, "screen");
      w.flow.itemsChanged([withAnswer({ ...asked, stream: null }, { state: "refused", code: "changed", text: WHY, at: null }, id, { path: "text", choice: null })], null);
      expect(w.flow.strip.get()?.undoable, op).toBe(true);
      w.flow.holdsChanged([hold(w, H2, YESNO, "cancelled")], null);
      expect(w.flow.strip.get(), op).toEqual({ ...standing(w, word + " \u00B7 " + stripTitle(asked) + " \u00B7 " + WHY, asked.id), shut: true });
    }
    // Whatever keeps its item in the list, or brings it back there, says itself on its row, and `Not sent` would be false of an uncertain one;
    // and a success stays unsaid (J261).
    for (const [state, stream] of [["refused", "rest"], ["uncertain", "rest"], ["dropped", "rest"], ["recorded", null]] as const) {
      const { during, after } = await behindAnUndo(state, stream);
      expect([during, after], state).toEqual([true, null]);
    }
  });

  // CC-236, its third round. An answer whose question ended inside its hold, gone, superseded or its session ended: hera drops the hold and closes the
  // item, whose row is gone, and behind a newer Undo nothing said that the answer did not go. It is said once the strip is free, with the reason her item
  // gives, whichever comes first: the item with the answer's receipt, or the hold's end, which names no reason, so that the item, watched for it until
  // it comes, says it. Not where he answered the question at the terminal, or it was settled another way: that was his own act (J261).
  it("anAnswerDroppedAsItsQuestionEndedIsSaidOnceANewerUndoHasLetTheStripGo", async () => {
    const SAID = "Not sent \u00B7 File (2) only \u00B7 ares-pipeline \u00B7 ";
    // And one dropped at hera's restart, whose question has gone since: it did not go either. A question that the restart brought back to the list says
    // so on its row, and nothing is said of it here.
    const cases = [["question_gone", "Question gone", true], ["superseded", "Superseded", true], ["session_ended", "Session ended", true],
      ["answered_in_pane", "Answered at the terminal: 1", false], ["answered_on_discord", "Answered on Discord: 1", false],
      ["question_gone", "Question gone", true, "restart"], ["not_sent_restart", "Not sent: gateway restarted", false, "restart"]] as const;
    for (const order of ["the item first", "the hold first", "the item once the strip is free"] as const) {
      for (const [code, text, said, by = "resolved"] of cases) {
        const w = await world(), at = formatWireTime(w.clock.now()), name = order + ": " + code + " " + by, back = code === "not_sent_restart";
        w.f.on("POST", ANSWER, accepted(H));
        w.f.on("POST", answerOf(YESNO), accepted(H2, { target: YESNO }));
        await w.flow.answer(show(sample(POLL)), "1", null, "screen");
        const first = firstAnswerId(w.f);
        await w.flow.answer(show(sample(YESNO)), "1", null, "screen");
        const newer = w.flow.strip.get();
        const ended = (): void => w.flow.holdsChanged([hold(w, H, POLL, "dropped", { reason: { code: by, text: "Not sent", at } })], null);
        const closed = (): void => w.flow.itemsChanged([withAnswer(sample(POLL, { stream: back ? "blocking" : null, state: back ? "open" : "resolved_elsewhere",
          reason: { code, text, at } }), { state: "dropped", code: by, text: "Not sent", at }, first)], null);
        const free = (): void => w.flow.holdsChanged([hold(w, H2, YESNO, "cancelled")], null);
        if (order === "the item first") {
          closed();
          ended();
        } else {
          ended();
          expect(w.flow.itemsToWatch.has(POLL), name).toBe(true);
          if (order === "the hold first") closed();
        }
        expect([newer?.undoable, w.flow.strip.get()], name).toEqual([true, newer]);
        free();
        if (order === "the item once the strip is free") {
          expect(w.flow.strip.get(), name).toBeNull();
          closed();
        }
        expect(w.flow.strip.get(), name).toEqual(said ? { ...standing(w, SAID + text, POLL), shut: true } : null);
        expect([w.flow.itemsToWatch.has(POLL), [...w.flow.marks.get().returned]], name).toEqual([false, []]);
      }
    }
  });

  // What waits so for its item names no title of a Positron item once its text is purged, as any line of the strip (C1.6), and goes with the pairing.
  it("whatAnAnswerDroppedWithItsQuestionIsNamedByIsWithheldAtAPurge", async () => {
    const asked: Item = { ...sample(POLL), positron: true };
    for (const over of ["a purge", "the end"] as const) {
      const w = await world(), at = formatWireTime(w.clock.now());
      w.f.on("POST", ANSWER, accepted(H));
      w.f.on("POST", answerOf(YESNO), accepted(H2, { target: YESNO }));
      await w.flow.answer(show(asked), "1", null, "screen");
      await w.flow.answer(show(sample(YESNO)), "1", null, "screen");
      w.flow.holdsChanged([hold(w, H, POLL, "dropped", { reason: { code: "resolved", text: "Not sent", at } })], null);
      if (over === "a purge") w.flow.withholdPositronTitles();
      else w.flow.close();
      expect(w.flow.itemsToWatch.has(POLL), over).toBe(over === "a purge");
      w.flow.itemsChanged([withAnswer({ ...asked, stream: null, reason: { code: "question_gone", text: "Question gone", at } }, { state: "dropped", code: "resolved", text: "Not sent", at },
        firstAnswerId(w.f))], null);
      w.flow.holdsChanged([hold(w, H2, YESNO, "cancelled")], null);
      expect(w.flow.strip.get()?.text ?? null, over).toBe(over === "a purge" ? "Not sent \u00B7 1 \u00B7 Positron item \u00B7 Question gone" : null);
    }
  });

  // A dropped hold's reason, as a receipt's line, never replaces a newer write's live Undo strip.
  it("aDroppedHoldsReasonWaitsBehindANewerUndo", async () => {
    const w = await world();
    w.f.on("POST", answerOf(STQ), accepted(H2, { target: STQ }));
    w.f.on("POST", ANSWER, accepted(H));
    await w.flow.answer(show(sample(STQ)), "A", null, "screen");
    await w.flow.answer(show(sample(POLL)), "1", null, "screen");
    const newer = w.flow.strip.get();
    w.flow.holdsChanged([hold(w, H2, STQ, "dropped", because(w, "Not sent: gateway restarted"))], null);
    expect([w.flow.strip.get(), sending(w)]).toEqual([newer, [POLL]]);
    // An answer's item is watched then, to say whether it closed with it (above); a Mark read's is not, since no item tells of one.
    expect([...w.flow.itemsToWatch]).toEqual([STQ]);
    const read = await world();
    read.f.on("POST", "/v1/items/" + YESNO + "/read", accepted(H2, { op: "read", target: YESNO }));
    read.f.on("POST", ANSWER, accepted(H));
    await read.flow.write({ type: "read" }, show(sample(YESNO)));
    await read.flow.answer(show(sample(POLL)), "1", null, "screen");
    read.flow.holdsChanged([hold(read, H2, YESNO, "dropped", { op: "read", ...because(read, "Not sent: gateway restarted") })], null);
    expect([sending(read), [...read.flow.itemsToWatch]]).toEqual([[POLL], []]);
  });

  // A lost answer's line, `Queued` for one that waits and the uncertain
  // line for one that may not, comes late about its write, and leaves a newer
  // write's live Undo strip alone; that Undo is still the newer write's.
  it("aLostAnswersLineLeavesANewerWritesUndoStripAlone", async () => {
    for (const [target, result] of [[sample(POLL), { type: "queued" }], [sample(YESNO), { type: "uncertain", line: UNCERTAIN }]] as const) {
      const w = await world();
      const posted = gate(w.f, "POST", answerOf(target.id), { fail: true });
      w.f.on("POST", answerOf(STQ), accepted(H2, { target: STQ }));
      w.f.on("DELETE", holdOf(H2), cancelled(H2, STQ));
      const older = w.flow.answer(show(target), "1", null, "screen");
      await arrived(w.f, 1);
      await w.flow.answer(show(sample(STQ)), "A", null, "screen");
      const newer = w.flow.strip.get();
      posted.open();
      expect(await older, target.id).toEqual(result);
      expect(w.flow.strip.get(), target.id).toEqual(newer);
      expect(newer, target.id).toMatchObject({ undoable: true, holdId: H2 });
      expect(await w.flow.undo(), target.id).toEqual({ type: "undone" });
      expect(deletes(w.f), target.id).toEqual([holdOf(H2)]);
    }
  });

  // An Undo hera refuses as too late leaves Undo's place to the write before it, which is still in its hold.
  it("anUndoRefusedAsTooLateGivesUndosPlaceToTheWriteBeforeIt", async () => {
    const w = await world();
    w.f.on("POST", answerOf(STQ), accepted(H2, { target: STQ }));
    w.f.on("POST", ANSWER, accepted(H));
    w.f.on("DELETE", holdOf(H), refuses(409, "hold_applied", TOO_LATE));
    w.f.on("DELETE", holdOf(H2), cancelled(H2, STQ));
    await w.flow.answer(show(sample(STQ)), "A", null, "screen");
    await w.flow.answer(show(sample(POLL)), "1", null, "screen");
    expect(await w.flow.undo()).toEqual({ type: "refused", line: TOO_LATE });
    expect(await w.flow.undo()).toEqual({ type: "undone" });
    expect([deletes(w.f), sending(w)]).toEqual([[holdOf(H), holdOf(H2)], [POLL]]);
  });

  // Undo takes back the write whose Undo the strip offers, which is not the
  // newest once a refusal has taken a newer write's strip: a lost answer
  // under the Queued strip is the one its Undo takes out, and the newer
  // answer's hold stands.
  it("undoTakesBackWhatTheStripOffers", async () => {
    const w = await world();
    const posted = gate(w.f, "POST", ANSWER, { fail: true });
    w.f.on("POST", answerOf(STQ), accepted(H2, { target: STQ }));
    const older = w.flow.answer(show(sample(POLL)), "1", null, "screen");
    await arrived(w.f, 1);
    await w.flow.answer(show(sample(STQ)), "A", null, "screen");
    await w.flow.answer(show(sample(YESNO)), "1", null, "swipe");
    posted.open();
    expect(await older).toEqual({ type: "queued" });
    expect(w.flow.strip.get()).toEqual(queuedStrip(w, POLL));
    expect(await w.flow.undo()).toEqual({ type: "waiting" });
    expect([deletes(w.f), await w.outbox.all(), sending(w)]).toEqual([[], [], [STQ, POLL]]);
  });

  // A lost answer that may not wait takes the hold hera reported while its
  // call was out as its own at once, with no DELETE: an Undo John then asks
  // for goes to that hold there and then.
  it("aLostAnswerThatMayNotWaitTakesTheHoldReportedWhileItsCallWasOut", async () => {
    const w = await world();
    const posted = gate(w.f, "POST", answerOf(YESNO), { fail: true });
    w.f.on("DELETE", holdOf(H), cancelled(H, YESNO));
    const answering = w.flow.answer(show(sample(YESNO)), "1", null, "screen");
    await arrived(w.f, 1);
    heraHolds(w, YESNO, firstAnswerId(w.f), H);
    posted.open();
    expect(await answering).toEqual({ type: "uncertain", line: UNCERTAIN });
    await settle();
    expect([sending(w), deletes(w.f)]).toEqual([[YESNO], []]);
    expect(await w.flow.undo()).toEqual({ type: "undone" });
    expect([sending(w), deletes(w.f)]).toEqual([[], [holdOf(H)]]);
  });

  // A lost answer that may not wait, which a sync shows past its hold with
  // no Undo asked, can no longer be undone or dropped: its receipt settles it.
  it("aLostAnswerShownPastItsHoldWaitsForItsReceipt", async () => {
    const w = await world();
    w.f.on("POST", answerOf(YESNO), { fail: true });
    await w.flow.answer(show(sample(YESNO)), "1", null, "screen");
    const id = firstAnswerId(w.f);
    await w.clock.advance(2000); w.flow.tick(w.clock.now());
    w.flow.itemsChanged([settled(YESNO, id, "sending", "Sending 1")], null);
    expect([sending(w), w.flow.strip.get()]).toEqual([[YESNO], null]);
    expect(await w.flow.undo()).toEqual({ type: "nothing" });
    w.flow.itemsChanged([sample(YESNO)], syncedAfter(w, 60));
    expect(sending(w), "an answer hera has shown is not dropped as one it never had").toEqual([YESNO]);
    w.flow.itemsChanged([settled(YESNO, id, "recorded", RECORDED)], null);
    expect([sending(w), w.flow.strip.get()?.text]).toEqual([[], RECORDED]);
  });

  // hera's replay of an answer whose hold it no longer keeps, its receipt
  // not final yet: no Undo and no countdown, the receipt's line for 2 s, and
  // the item `sending` until a sync settles it.
  it("aReplayWhoseHoldIsGoneAndWhoseReceiptIsNotFinalWaitsForASync", async () => {
    const w = await world();
    w.f.on("POST", ANSWER, accepted(H, { due_at: null, replayed: true, receipt: { state: "sending", code: null, text: "Sending 1", at: null } }));
    expect(await w.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "held", holdId: H });
    expect([w.flow.strip.get(), sending(w)]).toEqual([outcome(w, "Sending 1", POLL), [POLL]]);
    expect(await w.flow.undo()).toEqual({ type: "nothing" });
    w.flow.itemsChanged([settled(POLL, firstAnswerId(w.f), "recorded", RECORDED)], null);
    expect([sending(w), w.flow.strip.get()?.text]).toEqual([[], RECORDED]);
  });

  // An answer `sent` to a steward's question whose place another answer took says nothing more, and is watched no longer.
  it("aSentAnswerAnotherTookThePlaceOfIsLetGo", async () => {
    const w = await world();
    w.f.on("POST", answerOf(STQ), accepted(H, { target: STQ }));
    await w.flow.answer(show(sample(STQ)), "A", null, "screen");
    w.flow.itemsChanged([settled(STQ, firstAnswerId(w.f), "sent", "Sent to ingest-steward")], null);
    expect([...w.flow.itemsToWatch]).toEqual([STQ]);
    await w.clock.advance(2000); w.flow.tick(w.clock.now());
    w.flow.itemsChanged([settled(STQ, newUuid(), "applied", "\u2713 Applied")], null);
    expect([w.flow.strip.get(), [...w.flow.itemsToWatch]]).toEqual([null, []]);
  });

  // An Undo that could not be sent leaves the hold as it stands, as one that
  // got no answer does, and the strip offers it again until the hold is due.
  it("anUndoThatWasNeverSentLeavesTheHoldToBeUndoneAgain", async () => {
    const w = await world();
    w.f.on("POST", ANSWER, accepted(H));
    w.f.on("DELETE", holdOf(H), { fail: true });
    await w.flow.answer(show(sample(POLL)), "1", null, "screen");
    expect(await w.flow.undo()).toEqual({ type: "refused", line: OFFLINE });
    expect([sending(w), w.flow.strip.get()]).toEqual([[POLL], { text: OFFLINE, undoable: true, tone: "neutral", target: POLL, untilMs: T0 + 3000, holdId: H }]);
    w.f.on("DELETE", holdOf(H), cancelled(H));
    expect(await w.flow.undo()).toEqual({ type: "undone" });
    expect([sending(w), deletes(w.f).length]).toEqual([[], 2]);

    // A hold whose id is out of form has no call to undo it by.
    const g = await world();
    g.f.on("POST", ANSWER, accepted("not-a-hold-id"));
    await g.flow.answer(show(sample(POLL)), "1", null, "screen");
    expect(await g.flow.undo()).toEqual({ type: "refused", line: OFFLINE });
    expect([sending(g), deletes(g.f)]).toEqual([[POLL], []]);
  });

  // The tap's line and marks stand before the tap's first wait, hera reachable or not, and a second tap is refused there and then.
  it("theLineAndTheMarksStandBeforeTheTapsFirstWait", async () => {
    const w = await world();
    w.knobs.offline = true;
    const first = w.flow.answer(show(sample(POLL)), "1", null, "screen");
    expect(w.flow.strip.get()).toEqual(queuedStrip(w, POLL));
    expect([queued(w), sending(w)]).toEqual([[POLL], []]);
    const second = w.flow.answer(show(sample(POLL)), "2", null, "screen");
    expect(await second).toEqual({ type: "refused", line: QUEUED });
    expect(await first).toEqual({ type: "queued" });
    expect((await w.outbox.all()).map((entry) => entry.key)).toEqual(["1"]);
  });

  // An Undo tapped while the answer is still on its way into the outbox takes it out once it is there.
  it("anUndoBeforeTheOutboxHasTheAnswerStillTakesItOut", async () => {
    const w = await world();
    w.knobs.offline = true;
    const tap = w.flow.answer(show(sample(POLL)), "1", null, "screen");
    const undo = w.flow.undo();
    expect(await w.flow.undo(), "a second Undo while one is under way").toEqual({ type: "nothing" });
    expect([await tap, await undo]).toEqual([{ type: "queued" }, { type: "undone" }]);
    expect([await w.outbox.all(), queued(w), w.flow.strip.get()]).toEqual([[], [], null]);
  });

  // An answer the outbox does not take is not said to wait: the strip says so, and the item is not `queued`.
  it("anAnswerTheOutboxRefusesIsNotQueued", async () => {
    const stopped = await stoppableOutbox();
    stopped.refuse = true;
    const w = await world({ outbox: stopped });
    w.knobs.offline = true;
    expect(await w.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "refused", line: "Offline: answer it when hera is reachable." });
    expect(w.flow.strip.get()).toEqual(outcome(w, "Offline: answer it when hera is reachable.", POLL));
    expect([queued(w), await stopped.all()]).toEqual([[], []]);
    expect(await w.flow.undo()).toEqual({ type: "nothing" });

    // A lost answer the outbox does not take is uncertain, as one that may not wait.
    const g = await world({ outbox: stopped });
    g.f.on("POST", ANSWER, { fail: true });
    expect(await g.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "uncertain", line: UNCERTAIN });
    expect([sending(g), queued(g), await stopped.all()]).toEqual([[POLL], [], []]);
  });

  // An Undo tapped while the answer queued at the tap is still on its way
  // into a store that then refuses it: nothing was ever kept, so nothing can
  // be held on hera. The Undo is undone, and the item is not `sending`.
  it("anUndoOfAnAnswerTheStoreThenRefusesIsUndoneAndMarksNothing", async () => {
    const stopped = await stoppableOutbox();
    let enter: () => void = () => {};
    stopped.gate = new Promise<void>((resolve) => {
      enter = resolve;
    });
    stopped.refuse = true;
    const w = await world({ outbox: stopped });
    w.knobs.offline = true;
    const answering = w.flow.answer(show(sample(POLL)), "1", null, "screen");
    await until(() => stopped.asked === 1);
    const undoing = w.flow.undo();
    enter();
    expect(await answering).toEqual({ type: "refused", line: "Offline: answer it when hera is reachable." });
    expect(await undoing).toEqual({ type: "undone" });
    expect([sending(w), queued(w), w.flow.strip.get(), await stopped.all(), w.f.requests]).toEqual([[], [], null, [], []]);
  });

  // While a lost answer goes into the outbox, John's Undo, or a sync that settles it, keeps it from waiting there.
  it("aLostAnswerUndoneOrSettledWhileItEntersTheOutboxDoesNotWaitThere", async () => {
    async function entering(): Promise<{ w: World; stopped: StoppableOutbox; answering: Promise<FlowResult>; enter: () => void }> {
      const stopped = await stoppableOutbox();
      let enter: () => void = () => {};
      stopped.gate = new Promise<void>((resolve) => {
        enter = resolve;
      });
      const w = await world({ outbox: stopped });
      w.f.on("POST", ANSWER, { fail: true });
      const answering = w.flow.answer(show(sample(POLL)), "1", null, "screen");
      await arrived(w.f, 1);
      await settle();
      expect(sending(w)).toEqual([POLL]);
      return { w, stopped, answering, enter: () => enter() };
    }
    const undone = await entering();
    expect(await undone.w.flow.undo()).toEqual({ type: "waiting" });
    undone.enter();
    expect(await undone.answering).toEqual({ type: "uncertain", line: OFFLINE });
    await until(() => queued(undone.w).length === 0);
    expect([await undone.stopped.all(), sending(undone.w), queued(undone.w)]).toEqual([[], [POLL], []]);

    const recorded = await entering();
    recorded.w.flow.itemsChanged([settled(POLL, firstAnswerId(recorded.w.f), "recorded", RECORDED)], null);
    recorded.enter();
    expect(await recorded.answering).toEqual({ type: "uncertain", line: UNCERTAIN });
    await until(() => queued(recorded.w).length === 0);
    expect([await recorded.stopped.all(), sending(recorded.w), recorded.w.flow.strip.get()?.text]).toEqual([[], [], RECORDED]);
  });

  // `start` reads what an earlier visit left in the outbox: the items
  // queued, and those whose answer is too old to go by itself, each with its
  // line; a second answer to either is refused with that line.
  it("startReadsWhatAnEarlierVisitLeft", async () => {
    const db = await openDb(new IDBFactory());
    const earlier = new Outbox(db, DEVICE);
    await earlier.enqueueAnswer(show(sample(POLL)), { key: "1", condition: null, path: "screen", answerId: A, givenAt: formatWireTime(T0 - 60_000), holdMs: 3000, tried: false });
    await earlier.enqueueAnswer(show(sample(STQ)), { key: "A", condition: null, path: "screen", answerId: newUuid(), givenAt: formatWireTime(T0 - 700_000), holdMs: 3000, tried: false });
    const w = await world({ outbox: new Outbox(db, DEVICE) });
    const marks = w.flow.marks.get();
    expect([[...marks.queued].sort(), [...marks.reviewLines], marks.notSent]).toEqual([[POLL, STQ].sort(), [[STQ, "Answer A, given 22:08 offline"]], 1]);
    expect(await w.flow.answer(show(sample(POLL)), "2", null, "screen")).toEqual({ type: "refused", line: QUEUED });
    expect(await w.flow.answer(show(sample(STQ)), "B", null, "screen")).toEqual({ type: "refused", line: "Answer A, given 22:08 offline" });
    expect(w.f.requests).toEqual([]);
  });

  // A hold alone is never taken for an answer, this device's or another's,
  // with a device id or without one: it names no answer id. The item's
  // answer under the answer's own id is what the flow takes a hold from.
  it("aHoldAloneIsNeverTakenForAnAnswerWhateverTheDeviceId", async () => {
    for (const deviceId of [null, DEVICE]) {
      for (const placedBy of [DEVICE, "0a1b2c3d4e5f"]) {
        const label = String(deviceId) + ", a hold placed by " + placedBy;
        const w = await world({ deviceId });
        w.f.on("POST", answerOf(YESNO), { fail: true });
        await w.flow.answer(show(sample(YESNO)), "1", null, "screen");
        w.flow.holdsChanged([hold(w, H, YESNO, "held", { device_id: placedBy })], null);
        w.flow.itemsChanged([sample(YESNO)], syncedAfter(w, 60));
        expect(sending(w), label + ": not taken, so the sync a minute on drops the answer").toEqual([]);

        const g = await world({ deviceId });
        g.f.on("POST", answerOf(YESNO), { fail: true });
        await g.flow.answer(show(sample(YESNO)), "1", null, "screen");
        g.flow.holdsChanged([hold(g, H, YESNO, "held", { device_id: placedBy })], null);
        g.flow.itemsChanged([heldAnswer(g, YESNO, firstAnswerId(g.f), H)], null);
        g.flow.itemsChanged([sample(YESNO)], syncedAfter(g, 60));
        expect(sending(g), label + ": taken from the item's answer under its id").toEqual([YESNO]);
      }
    }
  });

  // A change sets each cell once, whole: the tap, the 202, the receipt, and a lost answer's move from `sending` to `queued`.
  it("eachChangeSetsTheStripAndTheMarksOnce", async () => {
    const w = await world();
    const sets = { strip: 0, marks: 0 };
    w.flow.strip.subscribe(() => { sets.strip += 1; });
    w.flow.marks.subscribe(() => { sets.marks += 1; });
    const counted = (): [number, number] => {
      const seen: [number, number] = [sets.strip, sets.marks];
      sets.strip = 0; sets.marks = 0;
      return seen;
    };
    const posted = gate(w.f, "POST", ANSWER, accepted(H));
    const answering = w.flow.answer(show(sample(POLL)), "1", null, "screen");
    expect(counted(), "the tap").toEqual([1, 1]);
    await arrived(w.f, 1);
    posted.open();
    await answering;
    expect(counted(), "the 202 names the hold on the strip, and changes no mark").toEqual([1, 0]);
    w.flow.itemsChanged([settled(POLL, firstAnswerId(w.f), "held", POLL_LINE)], null);
    expect(counted(), "a sync that settles nothing").toEqual([0, 0]);
    w.flow.itemsChanged([settled(POLL, firstAnswerId(w.f), "recorded", RECORDED)], null);
    expect(counted(), "the receipt").toEqual([1, 1]);

    const lost = await world();
    const seen: string[][] = [];
    lost.f.on("POST", ANSWER, { fail: true });
    lost.flow.marks.subscribe((marks) => { seen.push([[...marks.sending].join(), [...marks.queued].join()]); });
    expect(await lost.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    expect(seen, "sending, then queued, never both and never neither").toEqual([[POLL, ""], ["", POLL]]);
  });

  // A listener of one of the flow's cells that throws, or the flow's own
  // listener of an Undo's tap, does not unwind a write (the fix wave's R19):
  // the tap's change is made by then, so a throw that left the tap there
  // would leave the strip reading `Answered` for an answer that never went,
  // or an Undo asked that sent no DELETE. What it threw is handed to the
  // flow's `onFault`, each cell is still set, and the call goes.
  it("aSubscriberThatThrowsDoesNotUnwindAWrite", async () => {
    const faults: unknown[] = [];
    const w = await world({ onFault: (error) => { faults.push(error); } });
    const boom = new Error("a listener's own");
    let told = 0;
    w.flow.marks.subscribe(() => {
      told += 1;
      if (told === 1) throw boom;                                                       // at the tap, as the item turns `sending`
    });
    w.f.on("POST", ANSWER, accepted(H, { receipt: heldReceipt(POLL_LINE) }));
    expect(await w.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "held", holdId: H });
    expect([posts(w.f).length, sending(w), faults]).toEqual([1, [POLL], [boom]]);
    expect(w.flow.strip.get()).toEqual({ text: POLL_LINE, undoable: true, tone: "neutral", target: POLL, untilMs: T0 + 3000, holdId: H });

    // Every listener throws at every change, the Undo's own among them: the Undo's DELETE goes, and the strip and the marks say what is so.
    const every = new Error("every time");
    const g = await world({ onFault: (error) => { faults.push(error); }, onUndo: () => { throw every; } });
    for (const cell of [g.flow.strip, g.flow.marks, g.flow.sheetDrafts]) cell.subscribe(() => { throw every; });
    g.f.on("POST", ANSWER, accepted(H));
    g.f.on("DELETE", holdOf(H), cancelled(H));
    faults.length = 0;
    expect(await g.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "held", holdId: H });
    expect([sending(g), g.flow.strip.get()?.holdId]).toEqual([[POLL], H]);
    expect(await g.flow.undo()).toEqual({ type: "undone" });
    expect([deletes(g.f), sending(g), g.flow.strip.get()]).toEqual([[holdOf(H)], [], null]);
    expect(faults.length > 0 && faults.every((fault) => fault === every)).toBe(true);

    // A fault's own listener that throws stops nothing either.
    const h = await world({ onFault: () => { throw every; } });
    h.flow.strip.subscribe(() => { throw boom; });
    h.f.on("POST", ANSWER, accepted(H));
    expect(await h.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "held", holdId: H });
  });

  // The pairing ended: the reply to a call made before is taken for nothing,
  // what the flow tracked goes at once, and every later tap is refused.
  it("aClosedFlowTakesNoReplyAndKeepsNothing", async () => {
    const w = await world();
    const posted = gate(w.f, "POST", ANSWER, accepted(H));
    const answering = w.flow.answer(show(sample(POLL)), "1", null, "screen");
    await arrived(w.f, 1);
    w.flow.close();
    expect([w.flow.strip.get(), sending(w), queued(w)]).toEqual([null, [], []]);
    posted.open();
    expect(await answering).toEqual({ type: "refused", line: "This device was revoked." });
    expect([w.flow.strip.get(), sending(w)]).toEqual([null, []]);
    expect(await w.flow.undo()).toEqual({ type: "nothing" });
    w.flow.holdsChanged([hold(w, H, POLL, "dropped", because(w, "Not sent: gateway restarted"))], null);
    w.flow.itemsChanged([settled(POLL, firstAnswerId(w.f), "recorded", RECORDED)], null);
    expect(w.flow.strip.get()).toBeNull();

    // An answer queued as the pairing ends is not said to wait.
    const g = await world();
    g.knobs.offline = true;
    const tap = g.flow.answer(show(sample(POLL)), "1", null, "screen");
    g.flow.close();
    expect(await tap).toEqual({ type: "refused", line: "This device was revoked." });
    expect([g.flow.strip.get(), queued(g)]).toEqual([null, []]);
  });

  // The outbox read once, and the mark of a send that was tried (W7's Task 12)

  // The reading a tick makes of the outbox (`refreshQueued`; ruling A5) is
  // one read-only transaction on the store: every entry, the answers under
  // the review and their number are of that one reading. The 600 s are
  // judged at the tick: an answer goes under the review row at the first
  // tick 600 s after its tap.
  it("theTickReadsTheOutboxOnce", async () => {
    const db = await openDb(new IDBFactory());
    const earlier = new Outbox(db, DEVICE);
    await earlier.enqueueAnswer(show(sample(POLL)), { key: "1", condition: null, path: "screen", answerId: A, givenAt: formatWireTime(T0 - 60_000), holdMs: 3000,
      tried: false });
    await earlier.enqueueAnswer(show(sample(STQ)), { key: "A", condition: null, path: "screen", answerId: newUuid(), givenAt: formatWireTime(T0 - 700_000),
      holdMs: 3000, tried: false });
    const w = await world({ outbox: new Outbox(db, DEVICE) });
    // The database's `transaction`, counted from here on: the outbox alone is kept in this database.
    const opened: IDBTransactionMode[] = [];
    const open = db.transaction.bind(db);
    db.transaction = (...asked: Parameters<IDBDatabase["transaction"]>): IDBTransaction => {
      const tx = open(...asked);
      opened.push(tx.mode);
      return tx;
    };
    const read = (): unknown[] => {
      const marks = w.flow.marks.get();
      return [opened.splice(0), [...marks.queued].sort(), [...marks.reviewLines], marks.notSent];
    };
    await w.flow.refreshQueued();
    expect(read()).toEqual([["readonly"], [POLL, STQ].sort(), [[STQ, "Answer A, given 22:08 offline"]], 1]);
    // A second before the poll's 600 s are over, and at their end.
    await w.clock.advance(539_000);
    await w.flow.refreshQueued();
    expect(read()).toEqual([["readonly"], [POLL, STQ].sort(), [[STQ, "Answer A, given 22:08 offline"]], 1]);
    await w.clock.advance(1_000);
    await w.flow.refreshQueued();
    expect(read()).toEqual([["readonly"], [POLL, STQ].sort(), [[STQ, "Answer A, given 22:08 offline"], [POLL, "Answer 1, given 22:19 offline"]],
      2]);
  });

  // A live answer whose call got no answer may be with hera, which answers a
  // second POST of its id with the first's result (C3.1; the gateway's
  // `replay_bound`): its entry is put into the outbox with the mark of a send
  // tried, in the one write that enters it, as a chat's message that was
  // POSTed is, whether nothing answered or a proxy did. An answer given
  // while hera could not be reached never left the device, and carries no
  // such key.
  it("anAnswerLostOnItsWayIsEnteredTried", async () => {
    const db = await openDb(new IDBFactory());
    const w = await world({ outbox: new Outbox(db, DEVICE) });
    w.f.on("POST", ANSWER, { fail: true });
    w.f.on("POST", answerOf(STQ), { status: 502, text: BAD_GATEWAY });
    expect(await w.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    expect(await w.flow.answer(show(sample(STQ)), "A", null, "screen")).toEqual({ type: "queued" });
    w.knobs.offline = true;
    expect(await w.flow.answer(show(sample(MENU)), "1", null, "swipe")).toEqual({ type: "queued" });
    const marks = (await recordsIn(db)).map((record) => {
      const kept = record as { target: string; tried?: unknown };
      return [kept.target, Object.hasOwn(kept, "tried") ? kept.tried : "no key"];
    });
    expect(marks.sort()).toEqual([[POLL, true], [STQ, true], [MENU, "no key"]].sort());
    expect([posts(w.f).length, queued(w).sort(), sending(w)]).toEqual([2, [POLL, STQ, MENU].sort(), []]);
    // Taken out of the store, the lost one is not unsent for certain; the one queued at the tap is.
    const entries = await w.outbox.all();
    const idOf = (target: string): string => entries.find((entry) => entry.target === target)!.id;
    expect([await w.outbox.take(idOf(POLL)), await w.outbox.take(idOf(STQ)), await w.outbox.take(idOf(MENU))]).toEqual([false, false, true]);
  });

  // So the Undo of a lost answer is never called undone by what the store
  // says of its entry. Here the outbox's send of it is taken back while its
  // mark is being written, the store writes no mark and keeps the entry, and
  // the strip offers the Undo of an answer that waits: an entry entered
  // without the mark would read as one no window sent, and that Undo would
  // say undone of an answer hera may hold since its first call. It waits
  // instead, its item `sending`, until the hold is seen, whose DELETE then
  // goes, or until hera says there is none, by a sync a minute on that shows
  // the item without the answer.
  it("itsUndoIsNotCalledUndoneUntilTheHoldIsSeen", async () => {
    async function lostThenTakenBackFromItsSend(): Promise<{ w: World; id: string }> {
      const kept = await stoppableOutbox();
      const w = await world({ outbox: kept });
      w.f.on("POST", ANSWER, { fail: true });
      w.f.on("DELETE", holdOf(H), cancelled(H));
      expect(await w.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
      const id = firstAnswerId(w.f);
      // hera is heard again, and the flush begins the entry's send: its mark waits.
      let fail: () => void = () => {};
      kept.marking = new Promise<void>((resolve) => {
        fail = resolve;
      });
      const flushing = w.flow.flush();
      await until(() => w.flow.strip.get()?.text === "Sending 1, given 22:20 offline");
      kept.keep = true;
      expect(await w.flow.undo()).toEqual({ type: "waiting" });
      fail();
      await flushing;
      // No second POST was made, the store kept the entry, and the answer still waits, with its Undo.
      expect([posts(w.f).length, (await kept.all()).map((entry) => entry.id), queued(w), w.flow.strip.get()]).toEqual([1, [id], [POLL], queuedStrip(w, POLL)]);
      kept.keep = false;
      kept.marking = null;
      expect(await w.flow.undo()).toEqual({ type: "waiting" });
      expect([await kept.all(), queued(w), sending(w), deletes(w.f)]).toEqual([[], [], [POLL], []]);
      return { w, id };
    }
    const seen = await lostThenTakenBackFromItsSend();
    heraHolds(seen.w, POLL, seen.id, H);
    await until(() => sending(seen.w).length === 0);
    expect(deletes(seen.w.f)).toEqual([holdOf(H)]);

    const none = await lostThenTakenBackFromItsSend();
    none.w.flow.itemsChanged([sample(POLL)], syncedAfter(none.w, 59));
    expect(sending(none.w), "a sync 59 s on keeps it").toEqual([POLL]);
    none.w.flow.itemsChanged([sample(POLL)], syncedAfter(none.w, 60));
    expect([sending(none.w), deletes(none.w.f)]).toEqual([[], []]);
  });

  // A lost answer that may not wait is let go by a sync served 60 s after
  // its request that shows the item without it (`aLostAnswerThatMayNotWaitIsUncertain`).
  // Where the item then carries another answer, as one John gave in another
  // window of the browser, one of another device's or one given in the pane,
  // the write goes and takes its line with it, the one that said hera gave
  // no reply among them: that it was not sent is said only of an item that
  // carries no answer, which John can answer again.
  it("aLostAnswerLetGoTakesItsOfflineLineWithIt", async () => {
    // The risky answer lost: its line, that hera gave no reply, stands 2 s on, as it stands until his next act.
    async function lost(): Promise<World> {
      const w = await world();
      w.f.on("POST", answerOf(YESNO), { fail: true });
      expect(await w.flow.answer(show(sample(YESNO)), "1", null, "screen")).toEqual({ type: "uncertain", line: UNCERTAIN });
      await w.clock.advance(2000); w.flow.tick(w.clock.now());
      expect([sending(w), w.flow.strip.get()?.text]).toEqual([[YESNO], noReplyLine(sample(YESNO), "1")]);
      return w;
    }
    // hera's `server_time` `seconds` after the request began, at T0.
    const served = (seconds: number): string => formatWireTime(T0 + seconds * 1000);
    const theirs = "7d3e9c1a-5b2f-4e8d-9a6c-1f2e3d4c5b6a";
    const carried: [string, (w: World) => Item][] = [
      ["another window's answer, recorded", () => settled(YESNO, theirs, "recorded", RECORDED)],
      ["another window's answer, in its hold", (w) => heldAnswer(w, YESNO, theirs, H2)],
      ["another device's answer", () => withAnswer(sample(YESNO, { stream: null }), { state: "recorded", code: null, text: RECORDED, at: null }, theirs,
        { device_id: "0a1b2c3d4e5f" })],
      ["an answer given in the pane", () => withAnswer(sample(YESNO, { stream: null }), { state: "recorded", code: null, text: null, at: null }, null,
        { by: "pane", device_id: null, path: null })],
    ];
    for (const [label, answered] of carried) {
      const w = await lost();
      w.flow.itemsChanged([answered(w)], served(59));
      expect(sending(w), label + ": a sync 59 s on keeps it").toEqual([YESNO]);
      w.flow.itemsChanged([answered(w)], served(60));
      expect([sending(w), w.flow.strip.get(), deletes(w.f), posts(w.f).length], label + ": its two tries, and nothing sent since").toEqual([[], null, [], 2]);
    }
    // The item with no answer at all: it is John's to answer again, and the line says so.
    const open = await lost();
    open.flow.itemsChanged([sample(YESNO)], served(60));
    expect([sending(open), open.flow.strip.get()]).toEqual([[], standing(open, notSentLine(sample(YESNO), "1", "it did not reach hera: the question is back in the list"), YESNO)]);
  });
});

// A tap made while the page is on its way to hera (app/arrival.ts): the
// engine is not live yet, so the flow is told that it is offline, and the
// session gives the flow what such a tap waits for. Found on the live site,
// 2026-12-04: a page opened by a link to an item, and a press on an answer
// in its first moments, which the strip refused with `Offline: answer it
// when hera is reachable.` a moment before hera answered. Here the arrival
// is a promise the case ends, and what the engine came to is `knobs.offline`
// as the case sets it before that.
describe("the answer flow: a tap made while the page is on its way to hera", () => {
  const RISKY_OFFLINE = "Offline: answer it when hera is reachable.";
  // A world whose page is on its way: offline, with one arrival that `arrive` ends, hera heard then or not; and how often the flow asked what a tap waits for.
  async function onItsWay(): Promise<World & { arrive: (heard: boolean) => void; asked: () => number }> {
    let end: () => void = () => {}, open = true, asked = 0;
    const arrival = new Promise<void>((resolve) => {
      end = resolve;
    });
    const w = await world({ arriving: () => {
      asked += 1;
      return open ? arrival : null;
    } });
    w.knobs.offline = true;
    return { ...w, asked: () => asked, arrive: (heard) => {
      w.knobs.offline = !heard;
      open = false;
      end();
    } };
  }
  const lines = (w: World): [string, string][] => [...w.flow.marks.get().sendingLines];

  it("aRiskyAnswerWaitsForTheArrivalAndIsThenSentAsAnyAnswer", async () => {
    const w = await onItsWay();
    w.f.on("POST", answerOf(YESNO), accepted(H, { target: YESNO }));
    const answering = w.flow.answer(show(sample(YESNO)), "1", null, "screen");
    // In the caller's own turn the item is marked, as a write's is from its tap: the screen goes on from it, and nothing offers it a second answer.
    expect([sending(w), lines(w), queued(w)]).toEqual([[YESNO], [[YESNO, "Sending 1"]], []]);
    await settle();
    // Nothing is kept or sent while it waits, no entry of the outbox and no call, and no `Offline` is said: the strip says that the answer
    // waits for hera, with its Undo (the lead's ruling of 2026-12-05; until then the strip stood empty, the screen gone on from the item).
    expect([w.flow.strip.get(), await w.outbox.all(), w.f.requests, w.asked()]).toEqual([waitingStrip(sample(YESNO), "1"), [], [], 1]);
    expect(w.flow.strip.get()?.text).toBe("Waiting for hera \u00B7 Yes \u00B7 ingest-worker-2 \u00B7 Undo");
    w.arrive(true);
    expect(await answering).toEqual({ type: "held", holdId: H });
    const strip = w.flow.strip.get();
    expect([posts(w.f).length, sending(w), strip?.undoable, strip?.text.startsWith("Answered "), strip?.target]).toEqual([1, [YESNO], true, true, YESNO]);
    expect(await w.outbox.all()).toEqual([]);
  });

  it("whereTheArrivalFindsHeraOutOfReachTheTapIsTakenAsItAlwaysWas", async () => {
    // A risky answer is refused with the line of an answer that may not wait, and its mark goes.
    const w = await onItsWay();
    const refusedOne = w.flow.answer(show(sample(YESNO)), "1", null, "screen");
    expect(sending(w)).toEqual([YESNO]);
    w.arrive(false);
    expect(await refusedOne).toEqual({ type: "refused", line: RISKY_OFFLINE });
    // The screen went on from the item while the press waited, so it is said as any answer that did not go (the lead's ruling of 2026-12-05):
    // the line names the answer and its session and stands, and the item's row says `Not sent`. Until that day the line passed in 2 s, of no item.
    expect([sending(w), queued(w), w.f.requests, w.flow.strip.get(), [...w.flow.marks.get().returned]])
      .toEqual([[], [], [], standing(w, notSentLine(sample(YESNO), "1", RISKY_OFFLINE), YESNO), [YESNO]]);
    // A routine one waits in the outbox, under the Queued strip.
    const v = await onItsWay();
    const kept = v.flow.answer(show(sample(POLL)), "2", null, "screen");
    v.arrive(false);
    expect(await kept).toEqual({ type: "queued" });
    expect([sending(v), queued(v), v.f.requests, v.flow.strip.get()]).toEqual([[], [POLL], [], queuedStrip(v, POLL)]);
    expect((await v.outbox.all()).map((entry) => [entry.target, entry.key])).toEqual([[POLL, "2"]]);
  });

  // A refusal after the wait that the tap says on no strip, of an item that another write has by then, is left so: nothing is said of an
  // answer that did not go, and no row is marked.
  it("aRefusalAfterTheWaitThatIsSaidOnNoStripMarksNothing", async () => {
    const w = await onItsWay();
    const waiting = w.flow.answer(show(sample(YESNO)), "1", null, "screen");
    await settle();
    // Meanwhile hera is heard by another way and a Mark read of the item goes: its write has the item when the arrival ends.
    w.knobs.offline = false;
    const read = gate(w.f, "POST", "/v1/items/" + YESNO + "/read", accepted(H2, { op: "read", target: YESNO }));
    const marking = w.flow.write({ type: "read" }, show(sample(YESNO)));
    await arrived(w.f, 1);
    w.arrive(true);
    expect((await waiting).type).toBe("refused");
    expect([w.flow.strip.get()?.opens, [...w.flow.marks.get().returned]]).toEqual([undefined, []]);
    read.open();
    await marking;
  });

  it("aSecondTapOnTheItemMeanwhileIsRefusedWithTheFirstOnesLineAndNoStrip", async () => {
    const w = await onItsWay();
    w.f.on("POST", answerOf(YESNO), accepted(H, { target: YESNO }));
    const first = w.flow.answer(show(sample(YESNO)), "1", null, "screen");
    // Another answer to it is refused at once, with nothing awaited of the arrival.
    expect(await w.flow.answer(show(sample(YESNO)), "2", null, "screen")).toEqual({ type: "refused", line: "Sending 1" });
    expect([w.asked(), w.flow.strip.get(), sending(w)]).toEqual([1, waitingStrip(sample(YESNO), "1"), [YESNO]]);
    w.arrive(true);
    expect(await first).toEqual({ type: "held", holdId: H });
    expect(posts(w.f).map((at) => bodyOf(w.f, at).choice)).toEqual(["1"]);
  });

  // The lead's ruling of 2026-12-05: the strip says that the answer waits, with its Undo, and his Undo ends the wait with nothing sent.
  it("hisUndoEndsTheWaitAtOnceWithNothingSentAndTheItemIsHisAgain", async () => {
    const told: [string | null, string][] = [];
    let end: () => void = () => {};
    const arrival = new Promise<void>((resolve) => { end = resolve; });
    const w = await world({ arriving: () => arrival, onUndo: (answerId, target) => { told.push([answerId, target]); } });
    w.knobs.offline = true;
    w.f.on("POST", answerOf(YESNO), accepted(H, { target: YESNO }));
    const answering = w.flow.answer(show(sample(YESNO)), "1", null, "screen");
    await settle();
    expect([w.flow.strip.get(), sending(w)]).toEqual([waitingStrip(sample(YESNO), "1"), [YESNO]]);
    // The Undo: the tap comes to its end before the arrival does, the strip is empty, the item is marked no longer, and whoever hears of an
    // Undo is told of the item, with no answer's id, since none was made.
    expect(await w.flow.undo()).toEqual({ type: "undone" });
    expect(await answering).toEqual({ type: "refused", line: "Sending 1" });
    expect([w.flow.strip.get(), sending(w), queued(w), told, [...w.flow.marks.get().returned], w.flow.earlierNotSent(YESNO)]).toEqual([null, [], [], [[null, YESNO]], [], false]);
    // The arrival ends, hera heard: nothing goes of the answer he took back, and nothing is kept.
    w.knobs.offline = false;
    end();
    await settle();
    expect([w.f.requests, await w.outbox.all(), w.flow.strip.get()]).toEqual([[], [], null]);
    // A second Undo finds nothing; and the item is his to answer again, sent as any answer.
    expect(await w.flow.undo()).toEqual({ type: "nothing" });
    expect(await w.flow.answer(show(sample(YESNO)), "2", null, "screen")).toEqual({ type: "held", holdId: H });
    expect(posts(w.f).map((at) => bodyOf(w.f, at).choice)).toEqual(["2"]);
  });

  it("theWaitingLineIsNoOtherWritesToTakeAndGivesWayToWhatTheTapComesTo", async () => {
    // A late line of another write does not take the strip from it, as from no live Undo.
    const w = await onItsWay();
    const refusedOne = w.flow.answer(show(sample(YESNO)), "1", null, "screen");
    await settle();
    w.flow.acted(w.clock.now() + 10_000);
    w.flow.tick(w.clock.now() + 10_000);
    expect(w.flow.strip.get(), "no act of his and no time ends it").toEqual(waitingStrip(sample(YESNO), "1"));
    // The arrival finds hera out of reach: the line that says it did not go takes its place, with no Undo.
    w.arrive(false);
    expect((await refusedOne).type).toBe("refused");
    expect(w.flow.strip.get()).toEqual(standing(w, notSentLine(sample(YESNO), "1", RISKY_OFFLINE), YESNO));
    // A routine answer that the arrival finds no hera for: the Queued strip; and one it finds hera for: the answer's own line with its Undo.
    const v = await onItsWay();
    const kept = v.flow.answer(show(sample(POLL)), "2", null, "screen");
    expect(v.flow.strip.get()).toEqual(waitingStrip(sample(POLL), "2"));
    v.arrive(false);
    expect(await kept).toEqual({ type: "queued" });
    expect(v.flow.strip.get()).toEqual(queuedStrip(v, POLL));
    // A second answer that waits takes the strip, as a later write's line does; the first's wait goes on, and both are sent at the arrival.
    const two = await onItsWay();
    two.f.on("POST", answerOf(YESNO), accepted(H, { target: YESNO }));
    two.f.on("POST", ANSWER, accepted(H2));
    const first = two.flow.answer(show(sample(YESNO)), "1", null, "screen");
    const second = two.flow.answer(show(sample(POLL)), "2", null, "screen");
    expect([two.flow.strip.get(), sending(two)]).toEqual([waitingStrip(sample(POLL), "2"), [YESNO, POLL]]);
    two.arrive(true);
    expect([(await first).type, (await second).type]).toEqual(["held", "held"]);
    expect([posts(two.f).length, two.flow.strip.get()?.undoable, two.flow.strip.get()?.target]).toEqual([2, true, POLL]);
  });

  it("aTapTheDeviceHasSomethingAgainstDoesNotWait", async () => {
    const w = await onItsWay();
    expect(await w.flow.answer(show(sample(YESNO)), "1", null, "swipe")).toEqual({ type: "refused", line: "Risky: answer it on the item screen." });
    expect(await w.flow.answer(show(sample(DIALOG)), "1", null, "screen")).toEqual({ type: "refused", line: "Answer at the terminal." });
    expect([w.asked(), sending(w), w.f.requests]).toEqual([0, [], []]);
    w.flow.close();
    expect(await w.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "refused", line: "This device was revoked." });
    expect(w.asked()).toBe(0);
  });

  it("whereHeraIsHeardNothingIsAskedAndTheTapIsTakenInTheCallersTurn", async () => {
    const w = await onItsWay();
    w.knobs.offline = false;
    const open = gate(w.f, "POST", ANSWER, accepted(H));
    const answering = w.flow.answer(show(sample(POLL)), "1", null, "screen");
    // With nothing awaited: the strip and the mark stand as the call returns.
    expect([w.asked(), sending(w), w.flow.strip.get()?.text]).toEqual([0, [POLL], POLL_LINE]);
    open.open();
    expect(await answering).toEqual({ type: "held", holdId: H });
  });

  it("aMarkReadWaitsUnderItsMarkAndAMoreUnderNone", async () => {
    const w = await onItsWay();
    w.f.on("POST", "/v1/items/" + YESNO + "/read", accepted(H, { op: "read", target: YESNO }));
    w.f.on("POST", "/v1/items/" + STQ + "/more", accepted(H2, { op: "more", target: STQ }));
    const reading = w.flow.write({ type: "read" }, show(sample(YESNO)));
    const more = w.flow.write({ type: "more" }, show(sample(STQ)));
    // A Mark read marks its item, as it does from its tap; a More marks none, as it never did.
    expect([sending(w), lines(w), w.flow.strip.get()]).toEqual([[YESNO], [[YESNO, "Sending"]], null]);
    w.arrive(true);
    expect([await reading, await more]).toEqual([{ type: "held", holdId: H }, { type: "held", holdId: H2 }]);
    // Each is sent once. In which order is no promise of the flow's: the two are taken in the order they were made, and each is then signed by
    // itself, so the request whose signature WebCrypto ends first leaves first (read as the order of the taps until 2026-12-04, which failed one
    // run in eight).
    expect(posts(w.f).map((at) => w.f.requests[at]?.path).sort()).toEqual(["/v1/items/" + YESNO + "/read", "/v1/items/" + STQ + "/more"].sort());
    // And out of reach it is refused with `Offline`, as it always was.
    const v = await onItsWay();
    const lost = v.flow.write({ type: "read" }, show(sample(YESNO)));
    v.arrive(false);
    expect(await lost).toEqual({ type: "refused", line: OFFLINE });
    expect([sending(v), v.f.requests, v.flow.strip.get()]).toEqual([[], [], outcome(v, OFFLINE, YESNO)]);
  });

  it("aReplyWaitsAndIsSentOrIsNotSentAsTheArrivalFindsHera", async () => {
    const replyable = item("c17-poll-r6");
    const w = await onItsWay();
    w.f.on("POST", "/v1/items/" + replyable.id + "/reply", accepted(H, { op: "reply", target: replyable.id }));
    const replying = w.flow.reply(show(replyable), "Both, one migration.");
    expect([sending(w), lines(w), w.flow.strip.get()]).toEqual([[replyable.id], [[replyable.id, "Sending"]], null]);
    w.arrive(true);
    expect(await replying).toEqual({ type: "held", holdId: H });
    expect(posts(w.f).map((at) => w.f.requests[at]?.path)).toEqual(["/v1/items/" + replyable.id + "/reply"]);
    const v = await onItsWay();
    const unsent = v.flow.reply(show(replyable), "Both, one migration.");
    v.arrive(false);
    expect(await unsent).toEqual({ type: "refused", line: "Not sent \u00B7 Send" });
    expect([sending(v), v.f.requests]).toEqual([[], []]);
    // A text the device refuses by itself is refused at once: it waits for nothing.
    const u = await onItsWay();
    expect(await u.flow.reply(show(replyable), "   ")).toMatchObject({ type: "refused" });
    expect(u.asked()).toBe(0);
  });

  it("aFlowClosedMeanwhileRefusesTheTapAndMarksNothing", async () => {
    const w = await onItsWay();
    const answering = w.flow.answer(show(sample(YESNO)), "1", null, "screen");
    w.flow.close();
    w.arrive(true);
    expect(await answering).toEqual({ type: "refused", line: "This device was revoked." });
    expect([sending(w), w.f.requests]).toEqual([[], []]);
  });
});

// A device whose clock is off hera's (the lead's word of 2026-12-04; src/core/net/herasClock.ts). hera stamps a hold's end, `due_at`, and a sync's
// `server_time` with her clock, and the flow compares both with the device's: on a device 8 s ahead the Undo of a 5 s hold went at once, on one 20 s
// ahead the line was gone before the outcome came, and on one behind the Undo was offered after hera had let the hold go. The flow now reads each
// such time through the engine's measure of the two clocks (FlowDeps' `onDevice`), and everything after that reading is the device's own
// arithmetic. In each world here hera's clock reads T0 at the start and the device's reads `aheadMs` more, as one sync page measured before
// anything was pressed; hera's hold is of 3 s, due at T0 + 3000 by her clock.
describe("a hold on a device whose clock is off hera's", () => {
  const HERAS_DUE = "2026-11-07T22:20:08.000Z";
  // The world of a device whose clock is `aheadMs` ahead of hera's, measured so; negative for one that is behind.
  async function skewed(aheadMs: number, over: Partial<FlowDeps> = {}): Promise<World> {
    const heras = new HerasClock();
    heras.measured(T0 + aheadMs, T0 + aheadMs, T0);
    return world({ onDevice: (herasMs) => heras.onDevice(herasMs), ...over }, T0 + aheadMs);
  }
  // hera's clock in the world `w`, whose device is `aheadMs` ahead, `seconds` after the test began, as the wire carries it.
  const herasTime = (seconds: number): string => formatWireTime(T0 + seconds * 1000);
  const SKEWS = [8_000, 20_000, -8_000, 59_000, -59_000, 0];

  it("theUndoIsOfferedForTheHoldsLengthAndTheLineStandsUntilTheOutcome", async () => {
    for (const aheadMs of SKEWS) {
      const w = await skewed(aheadMs), began = w.clock.now();
      w.f.on("POST", ANSWER, accepted(H));
      expect(await w.flow.answer(show(sample(POLL)), "1", null, "screen"), String(aheadMs)).toEqual({ type: "held", holdId: H });
      // The strip's Undo ends at hera's `due_at` as the device's clock will read it: 3 s from the press, whatever the device's clock says of the day.
      const due = began + 3000;
      expect(w.flow.strip.get(), String(aheadMs)).toEqual({ text: POLL_LINE, undoable: true, tone: "neutral", target: POLL, untilMs: due, holdId: H });
      await w.clock.advance(2999); w.flow.tick(w.clock.now());
      expect([w.flow.strip.get()?.undoable, offersUndoOfHold(w.flow.strip.get(), H)], aheadMs + ", a millisecond before the hold's end").toEqual([true, true]);
      await w.clock.advance(1); w.flow.tick(w.clock.now());
      // At the hold's end the Undo goes and the line stays for the outcome, AFTER_HOLD_MS at the most.
      const kept = { text: withoutUndo(POLL_LINE), undoable: false, tone: "neutral", target: POLL, untilMs: due + AFTER_HOLD_MS, holdId: null };
      expect([w.flow.strip.get(), sending(w)], String(aheadMs)).toEqual([kept, [POLL]]);
      expect([await w.flow.undo(), w.f.requests.length], aheadMs + ": nothing is asked of hera past her hold").toEqual([{ type: "nothing" }, 1]);
      // hera's outcome is some seconds in coming, and the line is there for all of them.
      await w.clock.advance(6000); w.flow.tick(w.clock.now());
      expect(w.flow.strip.get(), aheadMs + ", 6 s after the hold").toEqual(kept);
      w.flow.itemsChanged([settled(POLL, String(bodyOf(w.f, 0).answer_id), "recorded", RECORDED)], herasTime(9));
      expect([w.flow.strip.get()?.text, w.flow.strip.get()?.tone, sending(w)], String(aheadMs)).toEqual([RECORDED, "success", []]);
    }
  });

  it("anUndoInsideHerHoldIsSentAndOnePastItIsNot", async () => {
    for (const aheadMs of SKEWS) {
      // Two seconds into her hold of three: the DELETE goes, and she undoes it.
      const w = await skewed(aheadMs);
      w.f.on("POST", ANSWER, accepted(H));
      w.f.on("DELETE", holdOf(H), cancelled(H));
      await w.flow.answer(show(sample(POLL)), "1", null, "screen");
      await w.clock.advance(2000); w.flow.tick(w.clock.now());
      expect([await w.flow.undo(), deletes(w.f), sending(w)], String(aheadMs)).toEqual([{ type: "undone" }, [holdOf(H)], []]);
      // Three seconds in, with no tick between: the write is out of its window by the device's clock too, and no DELETE is sent that hera would refuse.
      const late = await skewed(aheadMs);
      late.f.on("POST", ANSWER, accepted(H));
      late.f.on("DELETE", holdOf(H), cancelled(H));
      await late.flow.answer(show(sample(POLL)), "1", null, "screen");
      await late.clock.advance(3000);
      expect([await late.flow.undo(), deletes(late.f)], String(aheadMs)).toEqual([{ type: "nothing" }, []]);
    }
  });

  // What the measure mends, on the flow as it was: one that is given none takes hera's times as the device's own.
  it("aFlowGivenNoMeasureTimesTheHoldByTheDevicesClockAsBefore", async () => {
    // 20 s ahead: her hold's end is 17 s past when the 202 arrives. The first tick takes the Undo, and the second the line, with the answer still on its way.
    const ahead = await world({}, T0 + 20_000);
    ahead.f.on("POST", ANSWER, accepted(H));
    await ahead.flow.answer(show(sample(POLL)), "1", null, "screen");
    expect(ahead.flow.strip.get()?.untilMs).toBe(T0 + 3000);
    ahead.flow.tick(ahead.clock.now());
    expect(ahead.flow.strip.get()?.undoable).toBe(false);
    ahead.flow.tick(ahead.clock.now());
    expect([ahead.flow.strip.get(), sending(ahead)]).toEqual([null, [POLL]]);
    // 8 s behind: the Undo is offered for 11 s, eight of them after hera let the hold go.
    const behind = await world({}, T0 - 8_000);
    behind.f.on("POST", ANSWER, accepted(H));
    await behind.flow.answer(show(sample(POLL)), "1", null, "screen");
    await behind.clock.advance(10_999); behind.flow.tick(behind.clock.now());
    expect([behind.flow.strip.get()?.undoable, offersUndoOfHold(behind.flow.strip.get(), H)]).toEqual([true, true]);
  });

  // A hold that the flow learns of from a sync or a frame, and not from its own 202, ends by hera's clock as well: one reported while the call was
  // out, by the hold's frame and the item's (`heldBeforeReply`), and one that the item names after the call was lost (`learn`).
  it("aHoldLearnedFromAFrameOrAnItemEndsByHerClockToo", async () => {
    const held = (answerId: string): Item => withAnswer(sample(YESNO, { stream: null, state: "held" }), heldReceipt(POLL_LINE), answerId,
      { hold_id: H, due_at: HERAS_DUE });
    for (const aheadMs of [8_000, -8_000]) {
      for (const [seconds, undone] of [[2, true], [3, false]] as const) {
        const label = aheadMs + ", " + seconds + " s into her hold";
        // Reported while the call was out.
        const w = await skewed(aheadMs);
        const posted = gate(w.f, "POST", answerOf(YESNO), { fail: true });
        w.f.on("DELETE", holdOf(H), cancelled(H, YESNO));
        const answering = w.flow.answer(show(sample(YESNO)), "1", null, "screen");
        await arrived(w.f, 1);
        w.flow.holdsChanged([hold(w, H, YESNO, "held", { due_at: HERAS_DUE })], null);
        w.flow.itemsChanged([held(firstAnswerId(w.f))], null);
        posted.open();
        expect(await answering, label).toEqual({ type: "uncertain", line: UNCERTAIN });
        await settle();
        await w.clock.advance(seconds * 1000);
        expect([await w.flow.undo(), deletes(w.f)], label).toEqual(undone ? [{ type: "undone" }, [holdOf(H)]] : [{ type: "nothing" }, []]);
        // Named by the item after the call was lost.
        const k = await skewed(aheadMs);
        k.f.on("POST", answerOf(YESNO), { fail: true });
        k.f.on("DELETE", holdOf(H), cancelled(H, YESNO));
        expect(await k.flow.answer(show(sample(YESNO)), "1", null, "screen"), label).toEqual({ type: "uncertain", line: UNCERTAIN });
        k.flow.itemsChanged([held(firstAnswerId(k.f))], null);
        await settle();
        await k.clock.advance(seconds * 1000);
        expect([await k.flow.undo(), deletes(k.f)], label).toEqual(undone ? [{ type: "undone" }, [holdOf(H)]] : [{ type: "nothing" }, []]);
      }
    }
  });

  // The minute after which a sync that shows an item without its answer says hera never took it (LOST_BOUND_MS) is counted from the request's
  // start, the device's clock, to hera's `server_time`. On a device 50 s behind, hera's clock 10 s after the request read as a minute after it,
  // and an answer she was still taking was let go as lost; on one 50 s ahead it was kept for 110 s.
  it("theMinuteBeforeALostAnswerIsLetGoIsAMinuteOfHerasOnADeviceBehindOrAhead", async () => {
    for (const aheadMs of [-50_000, 50_000, 8_000, 0]) {
      const w = await skewed(aheadMs);
      w.f.on("POST", answerOf(YESNO), { fail: true });
      expect(await w.flow.answer(show(sample(YESNO)), "1", null, "screen"), String(aheadMs)).toEqual({ type: "uncertain", line: UNCERTAIN });
      for (const seconds of [0, 10, 59, 59.999]) {
        w.flow.itemsChanged([sample(YESNO)], herasTime(seconds));
        expect(sending(w), aheadMs + ": a sync that hera served " + seconds + " s on keeps it").toEqual([YESNO]);
      }
      w.flow.itemsChanged([sample(YESNO)], herasTime(60));
      expect([sending(w), w.flow.strip.get()?.text], String(aheadMs)).toEqual([[], notSentLine(sample(YESNO), "1", L.neverReachedHeraBack)]);
    }
    // As it was, with no measure: 50 s behind, a sync that hera served 10 s on lets the answer go.
    const before = await world({}, T0 - 50_000);
    before.f.on("POST", answerOf(YESNO), { fail: true });
    await before.flow.answer(show(sample(YESNO)), "1", null, "screen");
    before.flow.itemsChanged([sample(YESNO)], herasTime(10));
    expect(sending(before)).toEqual([]);
  });

  // A stream that stays live brings no sync's page, and an item that hera did not change brings no frame: a lost answer that may not wait in the
  // outbox was tracked, its item `sending` and out of the list, until the page was loaded anew (the browser run of 2026-12-05). The stream's own
  // silence lets it go (`streamHeard`): heard a minute after the request began and HEARD_MARGIN_MS more, by the device's clock alone, with the item
  // as stored carrying no answer of that id. A device ahead of hera or behind her waits no shorter and no longer.
  it("aLiveStreamsSilenceLetsALostAnswerGoAMinuteAndTheMarginAfterItsRequest", async () => {
    expect(HEARD_MARGIN_MS).toBe(5_000);
    for (const aheadMs of [0, 50_000, -50_000]) {
      const w = await skewed(aheadMs);
      const began = w.clock.now();
      w.f.on("POST", answerOf(YESNO), { fail: true });
      expect(await w.flow.answer(show(sample(YESNO)), "1", null, "screen"), String(aheadMs)).toEqual({ type: "uncertain", line: UNCERTAIN });
      for (const seconds of [0, 30, 60, 64.999]) {
        w.flow.streamHeard([sample(YESNO)], began + seconds * 1000);
        expect(sending(w), aheadMs + ": a stream heard " + seconds + " s on keeps it").toEqual([YESNO]);
      }
      // Heard of another item alone: nothing is said of this one.
      w.flow.streamHeard([sample(POLL)], began + 120_000);
      expect(sending(w), aheadMs + ": a feed without the item keeps it").toEqual([YESNO]);
      w.flow.streamHeard([sample(YESNO)], began + 65_000);
      expect([sending(w), w.flow.strip.get()?.text, w.flow.strip.get()?.undoable], String(aheadMs)).toEqual([[], notSentLine(sample(YESNO), "1", L.neverReachedHeraBack), false]);
      // And it is his to answer again: the next press is a write of its own.
      w.f.on("POST", answerOf(YESNO), accepted(H, { target: YESNO }));
      expect(await w.flow.answer(show(sample(YESNO)), "1", null, "screen"), String(aheadMs)).toEqual({ type: "held", holdId: H });
    }
  });

  // An item that carries the answer is the frame's to settle, which brought it (`itemsChanged`): the stream's silence says nothing of it, however
  // long after. And an answer whose Undo waits is let go by that silence too, with nothing new said, as a sync's page lets it go.
  it("aLiveStreamsSilenceLeavesAnAnswerItsItemCarriesAndLetsAWaitingUndoGoWithNothingSaid", async () => {
    const w = await world();
    const began = w.clock.now();
    w.f.on("POST", answerOf(YESNO), { fail: true });
    await w.flow.answer(show(sample(YESNO)), "1", null, "screen");
    const carried = withAnswer(sample(YESNO, { stream: null, state: "held" }), heldReceipt(POLL_LINE), firstAnswerId(w.f), { hold_id: H, due_at: formatWireTime(began + 3_000) });
    w.flow.streamHeard([carried], began + 600_000);
    expect(sending(w), "hera took it: its receipt settles it").toEqual([YESNO]);

    const { w: u } = await lostAfterUndo();
    u.flow.streamHeard([sample(POLL)], T0 + 64_999);
    expect(sending(u), "64.999 s on keeps it").toEqual([POLL]);
    u.flow.streamHeard([sample(POLL)], T0 + 65_000);
    expect([sending(u), deletes(u.f), u.flow.strip.get()?.text], "65 s on drops it, and says nothing new").toEqual([[], [], OFFLINE]);
  });

  // And so for a write that is no answer, which a sync's time alone lets go (`holdsChanged`): a Mark read that was undone before its 202 and whose
  // request was then lost, so that its Undo waits for a sync to say what became of it.
  it("theMinuteBeforeALostMarkReadIsLetGoIsAMinuteOfHerasToo", async () => {
    for (const aheadMs of [-50_000, 50_000]) {
      const w = await skewed(aheadMs);
      const posted = gate(w.f, "POST", "/v1/items/" + YESNO + "/read", { fail: true });
      const writing = w.flow.write({ type: "read" }, show(sample(YESNO)));
      await arrived(w.f, 1);
      await w.flow.undo();
      posted.open();
      expect((await writing).type, String(aheadMs)).toBe("uncertain");
      expect(sending(w), String(aheadMs)).toEqual([YESNO]);
      w.flow.holdsChanged([], herasTime(59));
      expect(sending(w), aheadMs + ": a sync that hera served 59 s on keeps it").toEqual([YESNO]);
      w.flow.holdsChanged([], herasTime(60));
      expect(sending(w), String(aheadMs)).toEqual([]);
    }
  });

  // A measured difference beyond the signature's window is never applied (herasClock.ts): the flow then times the hold as a flow with no measure does.
  it("aDifferenceBeyondTheSignaturesWindowChangesNothing", async () => {
    const w = await skewed(90_000);
    w.f.on("POST", ANSWER, accepted(H));
    await w.flow.answer(show(sample(POLL)), "1", null, "screen");
    expect(w.flow.strip.get()?.untilMs).toBe(T0 + 3000);
  });
});

// John, 2026-12-05: "For `omlx-titan`, in agent-inbox I selected 'Confirm goal', but this selection never actually happened in the session." The
// strip said `Answered`, the screen went on to the next item, and what came then was a line of no item for 2 s. An answer that did not go is said
// of the answer and its session, in the danger's tone, with the one control that opens the item again, and stands until his next act.
describe("the line that says an answer did not go", () => {
  const REFUSED = "Too many requests: wait 1 s.";
  const LINE = "Not sent \u00B7 File (2) only \u00B7 ares-pipeline \u00B7 " + REFUSED;
  // A world whose answer of option 1 to the poll hera has refused at the door, the line standing.
  async function refusedAtTheDoor(): Promise<World> {
    const w = await world();
    w.f.on("POST", ANSWER, refuses(429, "rate_limited", REFUSED));
    expect(await w.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "refused", line: REFUSED });
    expect([w.flow.strip.get(), sending(w)]).toEqual([standing(w, LINE, POLL), []]);
    return w;
  }

  it("itStandsUntilHisNextActAndNoActInsideItsRestEndsIt", async () => {
    const w = await refusedAtTheDoor();
    const came = w.clock.now();
    // No time ends it: ticks through five minutes leave it as it came.
    for (const ms of [2_000, 8_000, 290_000]) {
      await w.clock.advance(ms); w.flow.tick(w.clock.now());
      expect(w.flow.strip.get()).toEqual({ ...standing(w, LINE, POLL), sinceMs: came });
    }
    w.flow.acted(w.clock.now());
    expect(w.flow.strip.get(), "his act ends it").toBeNull();

    // An act within the rest time of its coming was aimed before he could have read it: the line stands, and its control takes no press.
    const r = await refusedAtTheDoor();
    await r.clock.advance(599);
    r.flow.acted(r.clock.now());
    expect([r.flow.opened(r.clock.now()), r.flow.strip.get()?.text]).toEqual([null, LINE]);
    await r.clock.advance(1);
    // The control's press: the item to open, and the line gone with it.
    expect([r.flow.opened(r.clock.now()), r.flow.strip.get()]).toEqual([POLL, null]);
    // Nothing else is a line his act ends, or that the control opens from: an Undo's strip, and an outcome.
    const h = await world();
    h.f.on("POST", ANSWER, accepted(H));
    await h.flow.answer(show(sample(POLL)), "1", null, "screen");
    await h.clock.advance(1_000);
    h.flow.acted(h.clock.now());
    expect([h.flow.opened(h.clock.now()), h.flow.strip.get()?.undoable]).toEqual([null, true]);
  });

  // Another write's Undo is never taken from the strip: the line waits, and has the strip once nothing stands in it. And a line that comes
  // while it stands, an outcome of another write, has the strip for its own time, after which the line is back: nothing ends it but his act.
  it("itWaitsForAnotherWritesUndoAndComesBackAfterALineThatTookItsPlace", async () => {
    const w = await world();
    const posted = gate(w.f, "POST", ANSWER, refuses(429, "rate_limited", REFUSED));
    w.f.on("POST", answerOf(YESNO), accepted(H, { target: YESNO }));
    const answering = w.flow.answer(show(sample(POLL)), "1", null, "screen");
    await arrived(w.f, 1);
    // He has gone on and answered the next item: its Undo has the strip when the first one's refusal comes.
    expect(await w.flow.answer(show(sample(YESNO)), "1", null, "screen")).toEqual({ type: "held", holdId: H });
    posted.open();
    expect(await answering).toEqual({ type: "refused", line: REFUSED });
    expect([w.flow.strip.get()?.undoable, w.flow.strip.get()?.target], "the newer write keeps its Undo").toEqual([true, YESNO]);
    // That hold applied and its receipt come: the outcome's 2 s, and then the line.
    w.flow.holdsChanged([hold(w, H, YESNO, "applied")], null);
    w.flow.itemsChanged([settled(YESNO, String(bodyOf(w.f, posts(w.f)[1] ?? -1).answer_id), "recorded", RECORDED)], null);
    expect(w.flow.strip.get()?.text).toBe(RECORDED);
    await w.clock.advance(2_000); w.flow.tick(w.clock.now());
    expect(w.flow.strip.get()).toEqual(standing(w, LINE, POLL));

    // A line of another's that comes while it stands takes the strip for its time, and the line is back after it, resting anew.
    const k = await refusedAtTheDoor();
    await k.clock.advance(5_000);
    k.f.on("POST", "/v1/items/" + YESNO + "/read", refuses(409, "item_changed", "Item changed: look again."));
    await k.flow.write({ type: "read" }, show(sample(YESNO)));
    expect(k.flow.strip.get()).toEqual(outcome(k, "Item changed: look again.", YESNO));
    await k.clock.advance(2_000); k.flow.tick(k.clock.now());
    expect(k.flow.strip.get()).toEqual(standing(k, LINE, POLL));
  });

  // He answers the item again: the line has had its answer, and the new write's Undo has the strip with nothing owed after it.
  it("hisNextAnswerToTheItemTakesItsPlaceForGood", async () => {
    const w = await refusedAtTheDoor();
    await w.clock.advance(100);
    w.f.on("POST", ANSWER, accepted(H));
    expect(await w.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "held", holdId: H });
    expect(w.flow.strip.get()?.undoable).toBe(true);
    w.flow.holdsChanged([hold(w, H, POLL, "cancelled")], null);
    await w.clock.advance(60_000); w.flow.tick(w.clock.now());
    expect(w.flow.strip.get(), "the line does not come back").toBeNull();
  });

  // A call with no reply: the device cannot tell, and says so of the answer. hera's own word then takes that line's place: that the answer
  // did not reach her and the question is back, a minute on; or nothing, where she has the answer after all, whose receipt is the strip's.
  it("theLineOfACallWithNoReplyGivesWayToHerasOwnWord", async () => {
    const w = await world();
    const began = w.clock.now();
    w.f.on("POST", answerOf(YESNO), { fail: true });
    await w.flow.answer(show(sample(YESNO)), "1", null, "screen");
    expect(w.flow.strip.get()).toEqual(standing(w, "No reply from hera \u00B7 Yes \u00B7 " + stripTitle(sample(YESNO)) + " \u00B7 it may not have been sent", YESNO));
    await w.clock.advance(70_000);
    w.flow.streamHeard([sample(YESNO)], began + 70_000);
    expect([sending(w), w.flow.strip.get()]).toEqual([[], standing(w, notSentLine(sample(YESNO), "1", "it did not reach hera: the question is back in the list"), YESNO)]);
    // And where its question has left the stream meanwhile, the line does not say that it is back.
    const gone = await world();
    gone.f.on("POST", answerOf(YESNO), { fail: true });
    await gone.flow.answer(show(sample(YESNO)), "1", null, "screen");
    gone.flow.streamHeard([sample(YESNO, { stream: null })], gone.clock.now() + 70_000);
    expect(gone.flow.strip.get()?.text).toBe(notSentLine(sample(YESNO), "1", "it did not reach hera"));

    // hera has it: the line that said it may not have been sent goes, at the frame that brings the answer.
    const h = await world();
    h.f.on("POST", answerOf(YESNO), { fail: true });
    await h.flow.answer(show(sample(YESNO)), "1", null, "screen");
    h.flow.itemsChanged([heldAnswer(h, YESNO, firstAnswerId(h.f), H)], null);
    expect([sending(h), h.flow.strip.get()?.opens]).toEqual([[YESNO], undefined]);
  });

  // A Positron item's: the line names its option's label and its session's title while the device holds them, and neither once Positron text
  // is purged, standing or waiting for the strip (C1.6).
  it("aPositronItemsLineNamesNeitherItsLabelNorItsTitleOnceItsTextIsPurged", async () => {
    const positron = sample(POLL, { positron: true });
    const withheldLine = L.answerNotSent("1", "Positron item", REFUSED);
    const w = await world();
    w.f.on("POST", ANSWER, refuses(429, "rate_limited", REFUSED));
    await w.flow.answer(show(positron), "1", null, "screen");
    expect(w.flow.strip.get()?.text).toBe(LINE);
    w.flow.withholdPositronTitles();
    expect([w.flow.strip.get()?.text, w.flow.strip.get()?.opens]).toEqual([withheldLine, POLL]);
    // Displaced after the purge, it comes back withheld still.
    w.f.on("POST", "/v1/items/" + YESNO + "/read", refuses(409, "item_changed", "Item changed: look again."));
    await w.flow.write({ type: "read" }, show(sample(YESNO)));
    await w.clock.advance(2_000); w.flow.tick(w.clock.now());
    expect(w.flow.strip.get()?.text).toBe(withheldLine);
  });
});

// The lead's ruling of 2026-12-05, on John's "I selected 'Confirm goal', but this selection never actually happened in the session": an answer has
// one more try where one more can make his press the answer. A call that got no reply, of an answer that may not wait in the outbox, goes again
// at once under the same answer id and `given_at`, `outbox` false: hera takes it where she never had the first, and replays the first where she
// had it (C3.1). And hera's 429 that names a few seconds is waited out, and the answer goes once more. Once, and bounded.
describe("an answer's one more try", () => {
  const SENDING_AGAIN = "Sending again \u00B7 Yes \u00B7 " + stripTitle(sample(YESNO)) + " \u00B7 Undo";
  const WAITING = "Waiting to send \u00B7 File (2) only \u00B7 ares-pipeline \u00B7 Undo";
  const RATE = "Too many requests: wait 1 s.";
  const rate = (seconds: number | null): Scripted => ({ status: 429, json: { error: { code: "rate_limited", reason: RATE, args: {}, retry_after_s: seconds } } });
  // A world whose flow has the page's sleep, on the test's clock.
  const timed = (): Promise<World> => {
    const clock = new TestClock(T0);
    return world({ now: clock.now, sleep: (ms) => new Promise<void>((wake) => { clock.setTimeout(wake, ms); }) }, T0).then((w) => ({ ...w, clock }));
  };
  // The answers hera is scripted to give to the POSTs of `path`, one after another, and `{ fail: true }` once they are spent.
  const inTurn = (w: World, path: string, ...answers: Scripted[]): void => w.f.on("POST", path, () => answers.shift() ?? { fail: true });
  const ids = (w: World): unknown[] => posts(w.f).map((at) => [bodyOf(w.f, at).answer_id, bodyOf(w.f, at).given_at, bodyOf(w.f, at).outbox]);

  it("aCallWithNoReplyGoesAgainAtOnceUnderTheSameIdAndHisPressIsTheAnswer", async () => {
    const w = await world();
    const lost = gate(w.f, "POST", answerOf(YESNO), { fail: true });
    const answering = w.flow.answer(show(sample(YESNO)), "1", null, "screen");
    await arrived(w.f, 1);
    // The second try is held too, so that the strip is read while it is out: it says so, with its Undo, and the item is on its way.
    const second = gate(w.f, "POST", answerOf(YESNO), accepted(H, { target: YESNO }));
    lost.open();
    await arrived(w.f, 2);
    expect([w.flow.strip.get()?.text, w.flow.strip.get()?.undoable, sending(w)]).toEqual([SENDING_AGAIN, true, [YESNO]]);
    second.open();
    expect(await answering).toEqual({ type: "held", holdId: H });
    const [one, two] = ids(w);
    expect([posts(w.f).length, two, (two as unknown[])[2]], "the same answer id and given_at, and no answer of the outbox's").toEqual([2, one, false]);
    // The write's own line is the strip's again, in its hold.
    expect([w.flow.strip.get()?.text, w.flow.strip.get()?.holdId, w.flow.strip.get()?.undoable]).toEqual([L.answered("Yes", stripTitle(sample(YESNO))), H, true]);
  });

  // CC-179: an answer of several options waits in no outbox, a routine question's too, since an entry there holds one option's key. So its
  // call that got no reply goes again at once, and the second body is the first, byte for byte, its `choices` among it: hera replays the
  // first where she had it, and takes the second where she had not, under the one answer id.
  it("anAnswerOfSeveralWhoseCallGotNoReplyGoesAgainWithTheSameBodyAndNeverToTheOutbox", async () => {
    const w = await world();
    const many = sample(POLL, { select: "many" });
    const lost = gate(w.f, "POST", ANSWER, { fail: true });
    const answering = w.flow.answer(show(many), "1, 3", null, "screen", undefined, ["1", "3"]);
    await arrived(w.f, 1);
    const second = gate(w.f, "POST", ANSWER, accepted(H, { target: POLL }));
    lost.open();
    await arrived(w.f, 2);
    second.open();
    expect(await answering).toEqual({ type: "held", holdId: H });
    const [first, again] = posts(w.f).map((at) => bodyOf(w.f, at));
    expect([posts(w.f).length, again, first?.choices, first?.choice, first?.outbox]).toEqual([2, first, ["1", "3"], null, false]);
    expect([...w.flow.marks.get().queued], "nothing of it waits in the outbox").toEqual([]);
    // Two calls with no reply: uncertain, and still nothing queued, where a routine answer of one option is queued at its first.
    const none = await world();
    none.f.on("POST", ANSWER, { fail: true });
    expect(await none.flow.answer(show(many), "1, 3", null, "screen", undefined, ["1", "3"])).toEqual({ type: "uncertain", line: UNCERTAIN });
    expect([posts(none.f).length, [...none.flow.marks.get().queued], sending(none)]).toEqual([2, [], [POLL]]);
  });

  it("twoCallsWithNoReplyAreSaidAndNoThirdIsMade", async () => {
    const w = await world();
    w.f.on("POST", answerOf(YESNO), { fail: true });
    expect(await w.flow.answer(show(sample(YESNO)), "1", null, "screen")).toEqual({ type: "uncertain", line: UNCERTAIN });
    expect([posts(w.f).length, sending(w), w.flow.strip.get()]).toEqual([2, [YESNO], standing(w, noReplyLine(sample(YESNO), "1"), YESNO)]);
    await w.clock.advance(30_000); w.flow.tick(w.clock.now());
    expect(posts(w.f).length, "nothing is sent later by itself").toBe(2);
  });

  // No second try: an answer that may wait, which the outbox keeps and sends; one he asked to undo meanwhile; and one whose first try ended more
  // than RESEND_WITHIN_MS after his press, which would be an answer sent later and no part of his press.
  it("anAnswerThatMayWaitOneHeUndidAndOneWhoseFirstTryEndedLateAreNotTriedAgain", async () => {
    expect([RESEND_WITHIN_MS, RESEND_TRY_MS, RESEND_WAIT_MOST_S]).toEqual([5_000, 5_000, 5]);
    const routine = await world();
    routine.f.on("POST", ANSWER, { fail: true });
    expect(await routine.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    expect(posts(routine.f).length).toBe(1);

    const { w: undone } = await lostAfterUndo();
    expect(posts(undone.f).length).toBe(1);

    for (const [ms, tries] of [[5_000, 2], [5_001, 1]] as const) {
      const late = await world();
      const first = gate(late.f, "POST", answerOf(YESNO), { fail: true });
      const answering = late.flow.answer(show(sample(YESNO)), "1", null, "screen");
      await arrived(late.f, 1);
      await late.clock.advance(ms);
      first.open();
      expect(await answering, String(ms)).toEqual({ type: "uncertain", line: UNCERTAIN });
      expect(posts(late.f).length, "the first try ended " + String(ms) + " ms after his press").toBe(tries);
    }
  });

  it("theSecondTryIsGivenUpAfterFiveSeconds", async () => {
    const w = await timed();
    const first = gate(w.f, "POST", answerOf(YESNO), { fail: true });
    const answering = w.flow.answer(show(sample(YESNO)), "1", null, "screen");
    await arrived(w.f, 1);
    // The second try gets nothing, for as long as it is left out.
    w.f.on("POST", answerOf(YESNO), { hang: true });
    first.open();
    await arrived(w.f, 2);
    await w.clock.advance(4_999);
    await settle();
    expect(w.flow.strip.get()?.text).toBe(SENDING_AGAIN);
    await w.clock.advance(1);
    expect(await answering).toEqual({ type: "uncertain", line: UNCERTAIN });
    expect([posts(w.f).length, w.flow.strip.get()?.text]).toEqual([2, noReplyLine(sample(YESNO), "1")]);
  });

  it("aDoorsRateIsWaitedOutAndTheAnswerGoesOnceMore", async () => {
    const w = await timed();
    inTurn(w, ANSWER, rate(1), accepted(H));
    const answering = w.flow.answer(show(sample(POLL)), "1", null, "screen");
    await arrived(w.f, 1);
    await settle();
    // While it waits the strip says so, with its Undo; and nothing goes before hera's second is up.
    expect([w.flow.strip.get()?.text, w.flow.strip.get()?.undoable, sending(w)]).toEqual([WAITING, true, [POLL]]);
    await w.clock.advance(999);
    await settle();
    expect(posts(w.f).length).toBe(1);
    await w.clock.advance(1);
    expect(await answering).toEqual({ type: "held", holdId: H });
    const [one, two] = ids(w);
    expect([posts(w.f).length, two]).toEqual([2, one]);
    expect([w.flow.strip.get()?.text, w.flow.strip.get()?.holdId]).toEqual([L.answered("File (2) only", "ares-pipeline"), H]);

    // Refused a second time: it is said that it was not sent, and no third goes.
    const twice = await timed();
    inTurn(twice, ANSWER, rate(1), rate(1), accepted(H));
    const again = twice.flow.answer(show(sample(POLL)), "1", null, "screen");
    await arrived(twice.f, 1);
    await settle();
    await twice.clock.advance(1_000);
    expect(await again).toEqual({ type: "refused", line: RATE });
    await twice.clock.advance(10_000);
    await settle();
    expect([posts(twice.f).length, sending(twice), twice.flow.strip.get()?.text]).toEqual([2, [], notSentLine(sample(POLL), "1", RATE)]);
  });

  // Said at once, with no second try: a wait hera does not name or names past RESEND_WAIT_MOST_S, a refusal that a second try does not mend,
  // and any 429 on a flow that has no sleep to wait by.
  it("aLongWaitARefusalOfItsSignatureAndAFlowWithNoSleepAreSaidAtOnce", async () => {
    const stale: Scripted = refuses(401, "signature_stale", "Request refused: this device's clock is off by more than a minute.");
    for (const [label, answer, line] of [["no wait named", rate(null), RATE], ["six seconds", rate(6), RATE], ["none", rate(0), RATE],
      ["a signature out of its minute", stale, "Request refused: this device's clock is off by more than a minute."]] as const) {
      const w = await timed();
      w.f.on("POST", ANSWER, answer);
      expect(await w.flow.answer(show(sample(POLL)), "1", null, "screen"), label).toEqual({ type: "refused", line });
      expect([posts(w.f).length, w.flow.strip.get()?.text], label).toEqual([1, notSentLine(sample(POLL), "1", line)]);
    }
    const untimed = await world();
    untimed.f.on("POST", ANSWER, rate(1));
    expect(await untimed.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "refused", line: RATE });
    expect(posts(untimed.f).length).toBe(1);
  });

  // He undoes it while it waits for hera's second: hera never had it, nothing more is sent, and nothing is said of an answer he took back.
  it("anUndoWhileItWaitsSendsNothingMore", async () => {
    const w = await timed();
    inTurn(w, ANSWER, rate(1), accepted(H));
    const answering = w.flow.answer(show(sample(POLL)), "1", null, "screen");
    await arrived(w.f, 1);
    await settle();
    expect(await w.flow.undo()).toEqual({ type: "waiting" });
    await w.clock.advance(1_000);
    expect(await answering).toEqual({ type: "refused", line: RATE });
    await w.clock.advance(5_000);
    await settle();
    expect([posts(w.f).length, sending(w), w.flow.strip.get(), deletes(w.f)]).toEqual([1, [], null, []]);
  });
});

// The durable word of an answer that did not go (the lead's ruling of 2026-12-05): the strip's line goes at his next act, and a man answering
// fast acts before he has read it. So the marks name the item, `returned`, from the moment its answer is known not to have gone, and its row says
// `Not sent` (stream/row.ts) until he opens the item or writes to it again.
describe("the items an answer to which did not go", () => {
  const returned = (w: World): string[] => [...w.flow.marks.get().returned];

  it("aRefusalALetGoAndAnUnsentCallNameTheItemAndACallWithNoReplyDoesNotYet", async () => {
    const refused = await world();
    refused.f.on("POST", ANSWER, refuses(429, "rate_limited", "Too many requests: wait 1 s."));
    expect(returned(refused)).toEqual([]);
    await refused.flow.answer(show(sample(POLL)), "1", null, "screen");
    expect([returned(refused), sending(refused)]).toEqual([[POLL], []]);
    // His act on the page ends the strip's line, and not the row's word.
    await refused.clock.advance(5_000);
    refused.flow.acted(refused.clock.now());
    expect([refused.flow.strip.get(), returned(refused)]).toEqual([null, [POLL]]);

    // No reply: the device cannot tell, and the item is out of the list, so no row says anything yet; let go a minute on, it is named.
    const lost = await world();
    const began = lost.clock.now();
    lost.f.on("POST", answerOf(YESNO), { fail: true });
    await lost.flow.answer(show(sample(YESNO)), "1", null, "screen");
    expect([returned(lost), sending(lost)]).toEqual([[], [YESNO]]);
    lost.flow.streamHeard([sample(YESNO)], began + 70_000);
    expect([returned(lost), sending(lost)]).toEqual([[YESNO], []]);

    // A call the device never sent.
    const unsent = await world({ client: { call: () => Promise.reject(new Error("no key")) } });
    await unsent.flow.answer(show(sample(POLL)), "1", null, "screen");
    expect(returned(unsent)).toEqual([POLL]);

    // Not named: a refusal at the tap, where the screen stays on the item; and an answer he undid before hera refused it.
    const atTheTap = await world();
    expect(await atTheTap.flow.answer(show(sample(YESNO)), "1", null, "swipe")).toEqual({ type: "refused", line: "Risky: answer it on the item screen." });
    expect(returned(atTheTap)).toEqual([]);
  });

  it("theWordStandsUntilHeOpensTheItemOrWritesToItAgain", async () => {
    const refusedWorld = async (): Promise<World> => {
      const w = await world();
      w.f.on("POST", ANSWER, refuses(409, "item_changed", "Item changed: look again."));
      await w.flow.answer(show(sample(POLL)), "1", null, "screen");
      expect(returned(w)).toEqual([POLL]);
      return w;
    };
    // He opens it.
    const opened = await refusedWorld();
    opened.flow.reopened(YESNO);
    expect(returned(opened), "another item's opening").toEqual([POLL]);
    opened.flow.reopened(POLL);
    expect(returned(opened)).toEqual([]);
    // He answers it again: at the press, whatever comes of that answer.
    const answered = await refusedWorld();
    const held = gate(answered.f, "POST", ANSWER, accepted(H));
    const answering = answered.flow.answer(show(sample(POLL)), "2", null, "screen");
    await arrived(answered.f, 2);
    expect(returned(answered)).toEqual([]);
    held.open();
    await answering;
    // He marks it read: any write of his to the item is his dealing with it.
    const read = await refusedWorld();
    read.f.on("POST", "/v1/items/" + POLL + "/read", accepted(H2, { op: "read" }));
    await read.flow.write({ type: "read" }, show(sample(POLL)));
    expect(returned(read)).toEqual([]);
    // And the pairing's end takes every word with it.
    const closed = await refusedWorld();
    closed.flow.close();
    expect(returned(closed)).toEqual([]);
  });
});

// What the item's own screen says of such an answer (the lead's ruling of 2026-12-05): in one column his pass comes to the item with no row in
// sight, and the row's word went at the opening. The flow holds the item for its screen, `earlierNotSent`, from the moment the answer is known
// not to have gone until he writes to it again or leaves the screen that said so; an opening takes nothing from it.
describe("the item whose screen says that an earlier answer did not go", () => {
  const refusedWorld = async (): Promise<World> => {
    const w = await world();
    w.f.on("POST", ANSWER, refuses(409, "item_changed", "Item changed: look again."));
    await w.flow.answer(show(sample(POLL)), "1", null, "screen");
    return w;
  };

  it("itIsHeldFromTheRefusalThroughItsOpeningUntilTheScreenThatSaidSoIsLeft", async () => {
    const w = await world();
    expect(w.flow.earlierNotSent(POLL)).toBe(false);
    const left = await refusedWorld();
    expect([left.flow.earlierNotSent(POLL), left.flow.earlierNotSent(YESNO)]).toEqual([true, false]);
    // The opening takes the row's word, and not the screen's.
    left.flow.reopened(POLL);
    expect([[...left.flow.marks.get().returned], left.flow.earlierNotSent(POLL)]).toEqual([[], true]);
    // Another item's screen is left: nothing of this one's.
    left.flow.leftNotSent(YESNO);
    expect(left.flow.earlierNotSent(POLL)).toBe(true);
    // Its own is left: the next screen of it says nothing, and no mark changed for it.
    const marks = left.flow.marks.get();
    left.flow.leftNotSent(POLL);
    expect([left.flow.earlierNotSent(POLL), left.flow.marks.get() === marks]).toEqual([false, true]);
  });

  it("itGoesAtHisNextWriteToTheItemAndAtThePairingsEnd", async () => {
    // He answers it again: at the press.
    const answered = await refusedWorld();
    const held = gate(answered.f, "POST", ANSWER, accepted(H));
    const answering = answered.flow.answer(show(sample(POLL)), "2", null, "screen");
    await arrived(answered.f, 2);
    expect(answered.flow.earlierNotSent(POLL)).toBe(false);
    held.open();
    await answering;
    // He marks it read.
    const read = await refusedWorld();
    read.f.on("POST", "/v1/items/" + POLL + "/read", accepted(H2, { op: "read" }));
    await read.flow.write({ type: "read" }, show(sample(POLL)));
    expect(read.flow.earlierNotSent(POLL)).toBe(false);
    // The pairing ends.
    const closed = await refusedWorld();
    closed.flow.close();
    expect(closed.flow.earlierNotSent(POLL)).toBe(false);
    // And an answer refused again is held again, for a screen that had said so of the first.
    const again = await refusedWorld();
    again.flow.leftNotSent(POLL);
    await again.flow.answer(show(sample(POLL)), "2", null, "screen");
    expect(again.flow.earlierNotSent(POLL)).toBe(true);
  });

  it("anAnswerRefusedAtTheTapWhereTheScreenStaysAndACallWithNoReplyAreNotHeld", async () => {
    const atTheTap = await world();
    await atTheTap.flow.answer(show(sample(YESNO)), "1", null, "swipe");
    expect(atTheTap.flow.earlierNotSent(YESNO)).toBe(false);
    const lost = await world();
    const began = lost.clock.now();
    lost.f.on("POST", answerOf(YESNO), { fail: true });
    await lost.flow.answer(show(sample(YESNO)), "1", null, "screen");
    expect(lost.flow.earlierNotSent(YESNO)).toBe(false);
    // Let go a minute on, it is.
    lost.flow.streamHeard([sample(YESNO)], began + 70_000);
    expect(lost.flow.earlierNotSent(YESNO)).toBe(true);
  });
});

// CC-176 (John's choice of 2026-12-08, "One Confirm"): one Confirm of a task list's whole review has hera turn every page at the terminal, some
// twenty seconds for a long one, and her receipt says the page she is at, anew at each: `sending`, under the code `turning`, `Confirming: page 4
// of 18`. Until then the strip kept the write's own line, `Answered ...`, for AFTER_HOLD_MS past its hold and was then empty for the rest of the
// walk, and the bar of the item said the page's own `Sending 1`. A `sending` receipt that has a code has her word of how far the sending has
// come: the strip says it in the place of the write's line, each word in the place of the one before, and so does the item's bar.
describe("an answer that hera delivers a step at a time", () => {
  const turning = (page: number): Receipt => ({ state: "sending", code: "turning", text: "Confirming: page " + String(page) + " of 18", at: null });
  const walking = (id: string, page: number, target: string = POLL): Item => withAnswer(sample(target, { stream: null, state: "sending" }), turning(page), id);
  const progress = (w: World, text: string, target: string = POLL): Strip => ({ text, undoable: false, tone: "neutral", target, untilMs: w.clock.now() + AFTER_HOLD_MS, holdId: null });
  const lineOf = (w: World, id: string = POLL): string | undefined => w.flow.marks.get().sendingLines.get(id);

  // A world whose answer of option 1 to the poll is held under H; with `applied`, 3 s on, its hold over and its line kept without the Undo.
  async function answered(applied: boolean): Promise<{ w: World; id: string }> {
    const w = await world();
    w.f.on("POST", ANSWER, accepted(H));
    expect(await w.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "held", holdId: H });
    const id = firstAnswerId(w.f);
    if (applied) {
      await w.clock.advance(3_000);
      w.flow.holdsChanged([hold(w, H, POLL, "applied")], null);
      expect(w.flow.strip.get()).toEqual(progress(w, withoutUndo(POLL_LINE)));
    }
    return { w, id };
  }

  it("herWordOfHowFarItHasComeStandsInTheStripAndOnTheItemsLineEachInThePlaceOfTheOneBefore", async () => {
    const { w, id } = await answered(true);
    // Sent, with no code: no word of how far, and the write's own line stands, as for every answer.
    w.flow.itemsChanged([withAnswer(sample(POLL, { stream: null, state: "sending" }), { state: "sending", code: null, text: "Sending 1", at: null }, id)], null);
    expect([w.flow.strip.get()?.text, lineOf(w)]).toEqual([withoutUndo(POLL_LINE), "Sending 1"]);
    // Each page: her line, in the strip with no Undo and in no tone, and on the item's own line; the item is on its way throughout.
    for (let page = 2; page <= 18; page += 1) {
      await w.clock.advance(1_100);
      w.flow.tick(w.clock.now());
      w.flow.itemsChanged([walking(id, page)], null);
      const said = "Confirming: page " + String(page) + " of 18";
      expect([w.flow.strip.get(), lineOf(w), sending(w)], said).toEqual([progress(w, said), said, [POLL]]);
      // The bar of the item, where a screen of this device shows it: her line, and no answer.
      expect(bar(w, walking(id, page), walking(id, page)), said).toEqual({ type: "settled", line: said });
    }
    // The walk took longer than a write's line is kept past its hold, and the strip was never empty: each word renews its time.
    expect(17 * 1_100).toBeGreaterThan(AFTER_HOLD_MS);
    // The outcome takes the last word's place.
    w.flow.itemsChanged([settled(POLL, id, "recorded", RECORDED)], null);
    expect([w.flow.strip.get(), sending(w), lineOf(w)]).toEqual([outcome(w, RECORDED, POLL, "success"), [], undefined]);
  });

  it("itsLastWordGoesWhereNothingFollowsAndTheItemsLineKeepsIt", async () => {
    const { w, id } = await answered(true);
    w.flow.itemsChanged([walking(id, 2)], null);
    const said = w.clock.now();
    await w.clock.advance(AFTER_HOLD_MS - 1); w.flow.tick(w.clock.now());
    expect(w.flow.strip.get()).toEqual({ ...progress(w, "Confirming: page 2 of 18"), untilMs: said + AFTER_HOLD_MS });
    await w.clock.advance(1); w.flow.tick(w.clock.now());
    expect([w.flow.strip.get(), sending(w), lineOf(w)]).toEqual([null, [POLL], "Confirming: page 2 of 18"]);
    // Her next word comes into the empty strip.
    w.flow.itemsChanged([walking(id, 3)], null);
    expect(w.flow.strip.get()).toEqual(progress(w, "Confirming: page 3 of 18"));
  });

  // hera sends it: its hold is over, whatever the device's clock says and though the frame of the hold's end has not come. The Undo goes, as at
  // an applied hold, and the line is hers. The hold's own frame, when it comes, changes nothing.
  it("aWordThatComesWhileTheUndoStillStandsEndsTheUndoAsTheHoldsEndDoes", async () => {
    const { w, id } = await answered(false);
    expect(w.flow.strip.get()?.undoable).toBe(true);
    w.flow.itemsChanged([walking(id, 2)], null);
    expect([w.flow.strip.get(), sending(w)]).toEqual([progress(w, "Confirming: page 2 of 18"), [POLL]]);
    w.flow.holdsChanged([hold(w, H, POLL, "applied")], null);
    expect([w.flow.strip.get(), sending(w)]).toEqual([progress(w, "Confirming: page 2 of 18"), [POLL]]);
    // And where the page's tick had taken the Undo already.
    const t = await answered(false);
    await t.w.clock.advance(3_000); t.w.flow.tick(t.w.clock.now());
    expect(t.w.flow.strip.get()?.undoable).toBe(false);
    t.w.flow.itemsChanged([walking(t.id, 2)], null);
    expect(t.w.flow.strip.get()).toEqual(progress(t.w, "Confirming: page 2 of 18"));
  });

  // The strip is another write's: his answer to the next item, with its Undo. No word of the walk takes that line's place; the item's own line
  // has each. Once the strip is free, the next word has it.
  it("itTakesNoOtherLinesPlaceAndComesIntoAStripThatIsFree", async () => {
    const { w, id } = await answered(true);
    w.flow.itemsChanged([walking(id, 2)], null);
    w.f.on("POST", answerOf(YESNO), accepted(H2, { target: YESNO }));
    expect(await w.flow.answer(show(sample(YESNO)), "1", null, "screen")).toEqual({ type: "held", holdId: H2 });
    const newer = w.flow.strip.get();
    expect([newer?.undoable, newer?.target]).toEqual([true, YESNO]);
    w.flow.itemsChanged([walking(id, 3)], null);
    expect([w.flow.strip.get(), lineOf(w)]).toEqual([newer, "Confirming: page 3 of 18"]);
    // That answer's hold applied and its outcome said: the outcome has its 2 s, through a word of the walk.
    w.flow.holdsChanged([hold(w, H2, YESNO, "applied")], null);
    w.flow.itemsChanged([settled(YESNO, String(bodyOf(w.f, posts(w.f)[1] ?? -1).answer_id), "recorded", RECORDED)], null);
    w.flow.itemsChanged([walking(id, 4)], null);
    expect(w.flow.strip.get()).toEqual(outcome(w, RECORDED, YESNO, "success"));
    await w.clock.advance(2_000); w.flow.tick(w.clock.now());
    expect(w.flow.strip.get()).toBeNull();
    w.flow.itemsChanged([walking(id, 5)], null);
    expect(w.flow.strip.get()).toEqual(progress(w, "Confirming: page 5 of 18"));
  });

  // The line that says another answer did not go is his to read before any word of the walk: where it waits behind her word, her next word
  // gives it the strip, and no word comes while it stands.
  it("aLineThatSaysAnAnswerDidNotGoHasTheStripBeforeAnyWordOfTheWalk", async () => {
    const { w, id } = await answered(true);
    w.flow.itemsChanged([walking(id, 2)], null);
    // He answers the next item, and its call gets no reply: the line of that has the strip, and her next word leaves it there.
    const began = w.clock.now();
    w.f.on("POST", answerOf(YESNO), { fail: true });
    await w.flow.answer(show(sample(YESNO)), "1", null, "screen");
    expect(w.flow.strip.get()).toEqual(standing(w, noReplyLine(sample(YESNO), "1"), YESNO));
    w.flow.itemsChanged([walking(id, 3)], null);
    expect([w.flow.strip.get()?.text, lineOf(w)]).toEqual([noReplyLine(sample(YESNO), "1"), "Confirming: page 3 of 18"]);
    // His act ends it, and her next word has the free strip.
    await w.clock.advance(1_000);
    w.flow.acted(w.clock.now());
    w.flow.itemsChanged([walking(id, 4)], null);
    expect(w.flow.strip.get()).toEqual(progress(w, "Confirming: page 4 of 18"));
    // hera, heard a minute on, never took that answer: the line that says so waits behind her word, as behind any line, and has the strip at her next.
    w.flow.streamHeard([sample(YESNO)], began + 70_000);
    expect(w.flow.strip.get()).toEqual(progress(w, "Confirming: page 4 of 18"));
    w.flow.itemsChanged([walking(id, 5)], null);
    const back = standing(w, notSentLine(sample(YESNO), "1", "it did not reach hera: the question is back in the list"), YESNO);
    expect([w.flow.strip.get(), lineOf(w)]).toEqual([back, "Confirming: page 5 of 18"]);
    w.flow.itemsChanged([walking(id, 6)], null);
    expect(w.flow.strip.get()).toEqual(back);
  });

  it("aWordOfAnAnswerThatIsNotThisFlowsSaysNothingInTheStrip", async () => {
    // Another device's Confirm, as this device's stream shows it: nothing of the flow's, in the strip or in its marks.
    const other = await world();
    other.flow.itemsChanged([walking(A, 4)], null);
    expect([other.flow.strip.get(), sending(other), lineOf(other)]).toEqual([null, [], undefined]);
    // And beside a write of this flow's to the same item under another answer id.
    const { w, id } = await answered(true);
    expect(id).not.toBe(A);
    w.flow.itemsChanged([walking(A, 4)], null);
    expect([w.flow.strip.get()?.text, lineOf(w)]).toEqual([withoutUndo(POLL_LINE), "Sending 1"]);
    // A word without words is none.
    w.flow.itemsChanged([withAnswer(sample(POLL, { stream: null, state: "sending" }), { state: "sending", code: "turning", text: null, at: null }, id)], null);
    w.flow.itemsChanged([withAnswer(sample(POLL, { stream: null, state: "sending" }), { state: "sending", code: "turning", text: "", at: null }, id)], null);
    expect([w.flow.strip.get()?.text, lineOf(w)]).toEqual([withoutUndo(POLL_LINE), "Sending 1"]);
  });
});

// And where the walk stops: a page that is not as the item showed it, or the review ended at the terminal under her. hera closes the item in
// that step, and the receipt of his Confirm is `refused` under `review_stopped` or `review_finished`, with her line of where she stopped. No row
// comes back to say it, and the page's own item of the review's next page is listed only some seconds later. So the line is said as the line of
// an answer that did not go is: in the danger's tone, standing until his next act and never ended by a clock; in her words alone, since they
// say what he is to do; and with no control, since its item is closed and nothing is to be answered there.
describe("a walk of a task list's review that stopped", () => {
  const STOPPED = "Stopped at page 3 of 18: nothing was confirmed. Go on a page at a time, or finish at the terminal";
  const FINISHED = "Stopped at page 3 of 18: the review was kept at the terminal";
  const turning = (page: number): Receipt => ({ state: "sending", code: "turning", text: "Confirming: page " + String(page) + " of 18", at: null });
  // The poll as hera closes it when a walk stops: out of the stream under `reason`, the answer `id` refused under `code` with `text`.
  const stoppedItem = (id: string, code: string, text: string, reason: string = "superseded"): Item =>
    withAnswer(sample(POLL, { stream: null, state: "resolved_elsewhere", reason: { code: reason, text: reason === "superseded" ? "Superseded" : "Answered at the terminal",
      at: "2026-11-07T22:20:10.000Z" } }),
      { state: "refused", code, text, at: null }, id);
  // The strip of such a line: as the line of an answer that did not go, and shut, which draws no control.
  const shut = (w: World, text: string): Strip => ({ ...standing(w, text, POLL), shut: true });

  // A world whose Confirm of the poll hera walks, at page 2, its line in the strip.
  async function walked(): Promise<{ w: World; id: string }> {
    const w = await world();
    w.f.on("POST", ANSWER, accepted(H));
    await w.flow.answer(show(sample(POLL)), "1", null, "screen");
    const id = firstAnswerId(w.f);
    await w.clock.advance(3_000);
    w.flow.holdsChanged([hold(w, H, POLL, "applied")], null);
    w.flow.itemsChanged([withAnswer(sample(POLL, { stream: null, state: "sending" }), turning(2), id)], null);
    expect(w.flow.strip.get()?.text).toBe("Confirming: page 2 of 18");
    await w.clock.advance(1_100);
    return { w, id };
  }

  it("isSaidInHerWordsInTheDangersToneAndStandsUntilHisNextActWithNoControl", async () => {
    for (const [code, text, reason] of [["review_stopped", STOPPED, "superseded"], ["review_finished", FINISHED, "answered_in_pane"]] as const) {
      const { w, id } = await walked();
      w.flow.itemsChanged([stoppedItem(id, code, text, reason)], null);
      const came = w.clock.now();
      expect([w.flow.strip.get(), sending(w)], code).toEqual([shut(w, text), []]);
      // No clock ends it: the page's own item of the next page may be ten seconds away, and he may look later still.
      for (const ms of [2_000, 8_000, 20_000, 290_000]) {
        await w.clock.advance(ms); w.flow.tick(w.clock.now());
        expect(w.flow.strip.get(), code).toEqual({ ...shut(w, text), sinceMs: came });
      }
      // It has no control: nothing is opened from it, and it stands.
      expect([w.flow.opened(w.clock.now()), w.flow.strip.get()?.text], code).toEqual([null, text]);
      // His act ends it.
      w.flow.acted(w.clock.now());
      expect(w.flow.strip.get(), code).toBeNull();
      // Its item is no item an answer to which is his to give again: no row says `Not sent`, and no screen that an earlier answer did not go.
      expect([[...w.flow.marks.get().returned], w.flow.earlierNotSent(POLL)], code).toEqual([[], false]);
    }
  });

  it("restsAsEveryLineThatComesByItselfAndWaitsForAnotherWritesUndo", async () => {
    // An act within the rest time of its coming was aimed before he could have read it.
    const r = await walked();
    r.w.flow.itemsChanged([stoppedItem(r.id, "review_stopped", STOPPED)], null);
    await r.w.clock.advance(599);
    r.w.flow.acted(r.w.clock.now());
    expect(r.w.flow.strip.get()?.text).toBe(STOPPED);
    await r.w.clock.advance(1);
    r.w.flow.acted(r.w.clock.now());
    expect(r.w.flow.strip.get()).toBeNull();
    // He went on and answered the next item meanwhile: its Undo keeps the strip, its outcome has its 2 s, and then the line stands.
    const { w, id } = await walked();
    w.f.on("POST", answerOf(YESNO), accepted(H2, { target: YESNO }));
    await w.flow.answer(show(sample(YESNO)), "1", null, "screen");
    w.flow.itemsChanged([stoppedItem(id, "review_stopped", STOPPED)], null);
    expect([w.flow.strip.get()?.undoable, w.flow.strip.get()?.target, sending(w)]).toEqual([true, YESNO, [YESNO]]);
    w.flow.holdsChanged([hold(w, H2, YESNO, "applied")], null);
    w.flow.itemsChanged([settled(YESNO, String(bodyOf(w.f, posts(w.f)[1] ?? -1).answer_id), "recorded", RECORDED)], null);
    expect(w.flow.strip.get()?.text).toBe(RECORDED);
    await w.clock.advance(2_000); w.flow.tick(w.clock.now());
    expect(w.flow.strip.get()).toEqual(shut(w, STOPPED));
  });

  it("anyOtherRefusedReceiptIsSaidForItsTwoSecondsAsBefore", async () => {
    const { w, id } = await walked();
    w.flow.itemsChanged([stoppedItem(id, "later_code", "Refused: something a later gateway says")], null);
    expect([w.flow.strip.get(), sending(w)]).toEqual([outcome(w, "Refused: something a later gateway says", POLL), []]);
  });
});

// A tap on a row's option of a question of Pi's question bridge that one tap answers (CC-222; John's J245 of 2026-12-20:
// "It should only need a click of "Allow once", on a button within the inbox list"). The row's copy, as every event and
// every list read serves it, lacks the bridge's block, which the display digest covers: the flow reads the item whole
// first, and answers that copy, by the ordinary answer of one option, where it is the version the row drew.
describe("a question of Pi's question bridge, answered from its row", () => {
  const BRIDGE_ANSWER = answerOf(BRIDGE_ID);
  let w: World;
  beforeEach(async () => {
    w = await world();
  });

  // The item whole, as `GET /v1/items/<id>` serves it, under its own digest; and the row's copy of it, as an event serves it.
  async function served(): Promise<{ whole: Item; row: Item }> {
    const whole = bridgeItem(WARDEN, "protected");
    whole.display_digest = (await digestOfItem(whole))!;
    const row: Item = { ...whole, context: null };
    delete row.direct;
    return { whole, row };
  }
  const json = (of: Item): Scripted => ({ status: 200, json: { item: JSON.parse(JSON.stringify(of)) as Record<string, unknown> } });
  const asked = (): string[] => w.f.requests.map((one) => one.method + " " + one.path);

  it("readsTheItemWholeAndAnswersThatCopyByTheOrdinaryAnswerOfOneOption", async () => {
    const { whole, row } = await served();
    expect(await digestOfItem(row)).toBeNull();                                         // the row's copy cannot be bound by itself
    w.f.on("GET", wholeOf(BRIDGE_ID), json(whole));
    w.f.on("POST", BRIDGE_ANSWER, { status: 202, json: { ...ACCEPTED, target: BRIDGE_ID } });
    expect(await w.flow.answer(new ItemCopies().show(row), "1", null, "screen")).toEqual({ type: "held", holdId: H });
    expect(asked()).toEqual(["GET " + wholeOf(BRIDGE_ID), "POST " + BRIDGE_ANSWER]);
    const { answer_id: answerId, ...body } = bodyOf(w.f, 1);
    expect(isUuid(String(answerId))).toBe(true);
    expect(body).toEqual({ choice: "1", condition: null, display_digest: whole.display_digest, given_at: "2026-11-07T22:20:05.000Z", hold_ms: 3000,
      outbox: false, path: "screen" });
    expect(w.flow.strip.get()).toMatchObject({ text: "Answered Allow once \u00B7 ares-pipeline \u00B7 Undo", undoable: true, target: BRIDGE_ID });
  });

  it("offlineItIsRefusedAtTheTapAndNothingIsReadOrKept", async () => {
    const { row } = await served();
    w.knobs.offline = true;
    // A routine one too: an answer that the bridge binds never waits in the outbox, whose entry could not bind it.
    const routine: Item = { ...row, risk: { ...row.risk, level: "routine", rule: null } };
    for (const one of [row, routine])
      expect(await w.flow.answer(new ItemCopies().show(one), "1", null, "screen")).toEqual({ type: "refused", line: L.riskyOutbox });
    expect([asked(), await w.outbox.all(), w.flow.marks.get().queued.size]).toEqual([[], [], 0]);
  });

  it("aCopyOfAnotherVersionIsRefusedAsChangedAndItsItemReadAgain", async () => {
    const named: string[] = [];
    w = await world({ onItemChanged: (id) => named.push(id) });
    const { whole, row } = await served();
    const later = { ...whole, rev: whole.rev + 1, risk: { ...whole.risk, level: "risky" } };
    later.display_digest = (await digestOfItem(later))!;
    w.f.on("GET", wholeOf(BRIDGE_ID), json(later));
    expect(await w.flow.answer(new ItemCopies().show(row), "1", null, "screen")).toEqual({ type: "refused", line: L.questionChanged });
    expect([asked(), named]).toEqual([["GET " + wholeOf(BRIDGE_ID)], [BRIDGE_ID]]);
  });

  it("aCopyWhoseDigestThePageDoesNotMakeAsHeraServedItIsRefusedAndNothingIsSent", async () => {
    const { whole, row } = await served();
    const odd = "0".repeat(64);
    w.f.on("GET", wholeOf(BRIDGE_ID), json({ ...whole, display_digest: odd }));
    expect(await w.flow.answer(new ItemCopies().show({ ...row, display_digest: odd }), "1", null, "screen")).toEqual({ type: "refused", line: L.questionChanged });
    expect(asked()).toEqual(["GET " + wholeOf(BRIDGE_ID)]);
  });

  it("herasRefusalOfTheReadIsSaidInHerWordsAndNoWordOfHersIsWaitedFor", async () => {
    const { row } = await served();
    w.f.on("GET", wholeOf(BRIDGE_ID), { status: 404, json: { error: { code: "not_found", reason: "No such item.", args: {} } } });
    expect(await w.flow.answer(new ItemCopies().show(row), "1", null, "screen")).toEqual({ type: "refused", line: "No such item." });
    expect(asked()).toEqual(["GET " + wholeOf(BRIDGE_ID)]);
  });

  // The copy read whole stands for the row's in all that follows the tap: a routine one whose call got no answer waits in the outbox, bound to the
  // digest of that copy. The row's own has none, and the outbox would not take it.
  it("aTapWhoseCallGotNoAnswerWaitsInTheOutboxUnderTheCopyReadWhole", async () => {
    const whole = bridgeItem(WARDEN), row: Item = { ...whole, context: null };
    whole.display_digest = row.display_digest = (await digestOfItem(whole))!;
    delete row.direct;
    w.f.on("GET", wholeOf(BRIDGE_ID), json(whole));
    w.f.on("POST", BRIDGE_ANSWER, { fail: true });
    expect(await w.flow.answer(new ItemCopies().show(row), "1", null, "screen")).toEqual({ type: "queued" });
    expect((await w.outbox.all()).map((entry) => [entry.target, entry.key, entry.digest])).toEqual([[BRIDGE_ID, "1", whole.display_digest]]);
  });

  // CC-236. A tap on the row while the page is on its way to hera (app/arrival.ts) waits for the arrival as any other question's tap does,
  // and the item is read whole inside that wait: the row is marked from the press, his Undo ends the wait and the read with it, and the tap is
  // taken in the turn the wait ends. Until then the read refused at once with the Offline line, and the tap was lost.
  describe("while the page is on its way to hera", () => {
    const WAITING = "Waiting for hera \u00B7 Allow once \u00B7 ares-pipeline \u00B7 Undo";
    const NO_ITEM: Scripted = { status: 404, json: { error: { code: "not_found", reason: "No such item.", args: {} } } };
    // The world's page is on its way until `arrive` says what the arrival found: hera heard, or out of reach.
    let arrive: (heard: boolean) => void;
    async function onItsWay(): Promise<void> {
      let open = true, end: () => void = () => {};
      const arrival = new Promise<void>((resolve) => { end = resolve; });
      w = await world({ arriving: () => (open ? arrival : null) });
      w.knobs.offline = true;
      arrive = (heard) => {
        w.knobs.offline = !heard;
        open = false;
        end();
      };
    }
    beforeEach(onItsWay);
    const tap = (row: Item, key = "1"): Promise<FlowResult> => w.flow.answer(new ItemCopies().show(row), key, null, "screen");
    const returned = (): string[] => [...w.flow.marks.get().returned];

    it("aTapWaitsForTheArrivalAndIsThenReadAndSent", async () => {
      const { whole, row } = await served();
      w.f.on("GET", wholeOf(BRIDGE_ID), json(whole));
      w.f.on("POST", BRIDGE_ANSWER, { status: 202, json: { ...ACCEPTED, target: BRIDGE_ID } });
      const answering = tap(row);
      expect(sending(w)).toEqual([BRIDGE_ID]);
      await settle();
      expect([asked(), w.flow.strip.get()?.text]).toEqual([[], WAITING]);
      // A second tap meanwhile is refused with the first one's line, and nothing more waits.
      expect(await tap(row, "2")).toEqual({ type: "refused", line: "Sending 1" });
      arrive(true);
      expect(await answering).toEqual({ type: "held", holdId: H });
      expect(asked()).toEqual(["GET " + wholeOf(BRIDGE_ID), "POST " + BRIDGE_ANSWER]);
      expect(w.flow.strip.get()).toMatchObject({ text: "Answered Allow once \u00B7 ares-pipeline \u00B7 Undo", undoable: true, target: BRIDGE_ID });
    });

    // Every word of the marks is heard: the row is never his to answer again between the press and hera's answer, the read among it.
    it("theRowIsSendingFromThePressToHerasAnswer", async () => {
      const { whole, row } = await served();
      const reading = gate(w.f, "GET", wholeOf(BRIDGE_ID), json(whole)), posting = gate(w.f, "POST", BRIDGE_ANSWER, { status: 202, json: { ...ACCEPTED, target: BRIDGE_ID } });
      const heard: boolean[] = [];
      w.flow.marks.subscribe((marks) => heard.push(marks.sending.has(BRIDGE_ID)));
      const answering = tap(row);
      arrive(true);
      await arrived(w.f, 1);
      expect([sending(w), w.flow.strip.get()?.text]).toEqual([[BRIDGE_ID], WAITING]);
      reading.open();
      await arrived(w.f, 2);
      posting.open();
      expect(await answering).toEqual({ type: "held", holdId: H });
      expect([heard.length > 0, heard.every((marked) => marked), sending(w)]).toEqual([true, true, [BRIDGE_ID]]);
    });

    // Where the arrival finds hera out of reach, the tap is refused as before, and said as an answer that did not go, its row `Not sent`; and
    // of two that waited, each is said, the second once the first one's line has gone at his act.
    it("eachTapWhoseArrivalFindsHeraOutOfReachIsSaidNotSentAndNoneIsLost", async () => {
      const { row } = await served();
      const other: Item = { ...row, id: "page:1f1e2d3c4b5a69788796a5b4c3d2e1f0", asker: { ...row.asker, title: "ingest-worker-2" } };
      const first = tap(row), second = tap(other, "2");
      await settle();
      arrive(false);
      expect([await first, await second]).toEqual([{ type: "refused", line: L.riskyOutbox }, { type: "refused", line: L.riskyOutbox }]);
      expect([asked(), sending(w), returned()]).toEqual([[], [], [BRIDGE_ID, other.id]]);
      expect(w.flow.strip.get()).toEqual(standing(w, "Not sent \u00B7 Allow once \u00B7 ares-pipeline \u00B7 " + L.riskyOutbox, BRIDGE_ID));
      await w.clock.advance(1_000);
      w.flow.acted(w.clock.now());
      expect(w.flow.strip.get()).toEqual(standing(w, "Not sent \u00B7 Deny \u00B7 ingest-worker-2 \u00B7 " + L.riskyOutbox, other.id));
    });

    // His Undo ends the wait: nothing is read of the question once the page has arrived, nothing is sent, and nothing is said of it, whether
    // hera is heard then or not.
    it("anUndoneTapReadsNothingAndSaysNothing", async () => {
      for (const heard of [true, false]) {
        await onItsWay();
        const { row } = await served();
        const answering = tap(row);
        await settle();
        expect(await w.flow.undo()).toEqual({ type: "undone" });
        expect(await answering).toEqual({ type: "refused", line: "Sending 1" });
        arrive(heard);
        await settle();
        expect([asked(), w.flow.strip.get(), sending(w), returned()], String(heard)).toEqual([[], null, [], []]);
      }
      // And so where his Undo comes as the page arrives, hera heard already and the wait not over yet.
      await onItsWay();
      const { whole, row } = await served();
      w.f.on("GET", wholeOf(BRIDGE_ID), json(whole));
      const answering = tap(row);
      arrive(true);
      expect(await w.flow.undo()).toEqual({ type: "undone" });
      expect(await answering).toEqual({ type: "refused", line: "Sending 1" });
      await settle();
      expect([asked(), w.flow.strip.get(), sending(w), returned()]).toEqual([[], null, [], []]);
    });

    // And so while the question is read: what the read brings, hera's refusal of it among it, is of a tap that is over.
    it("anUndoWhileTheQuestionIsReadEndsTheTapThere", async () => {
      const { whole, row } = await served();
      for (const [name, answer] of [["read", json(whole)], ["refused", NO_ITEM]] as const) {
        await onItsWay();
        const reading = gate(w.f, "GET", wholeOf(BRIDGE_ID), answer);
        const answering = tap(row);
        arrive(true);
        await arrived(w.f, 1);
        expect(await w.flow.undo()).toEqual({ type: "undone" });
        expect(await answering).toEqual({ type: "refused", line: "Sending 1" });
        reading.open();
        await settle();
        expect([asked(), w.flow.strip.get(), sending(w), returned()], name).toEqual([["GET " + wholeOf(BRIDGE_ID)], null, [], []]);
      }
    });

    // hera's refusal of the read comes after he has answered another item: that answer's Undo stays on the strip, and the line of the tap that
    // did not go waits behind it.
    it("aReadRefusedAfterTheArrivalWaitsBehindANewerAnswersUndo", async () => {
      const { row } = await served();
      const reading = gate(w.f, "GET", wholeOf(BRIDGE_ID), NO_ITEM);
      w.f.on("POST", ANSWER, accepted(H2));
      const answering = tap(row);
      arrive(true);
      await arrived(w.f, 1);
      expect(await w.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "held", holdId: H2 });
      const newer = w.flow.strip.get();
      reading.open();
      expect(await answering).toEqual({ type: "refused", line: "No such item." });
      expect([newer?.undoable, newer?.target, w.flow.strip.get(), sending(w), returned()]).toEqual([true, POLL, newer, [POLL], [BRIDGE_ID]]);
      // That answer undone, the strip is free, and the line is said.
      w.flow.holdsChanged([hold(w, H2, POLL, "cancelled")], null);
      expect(w.flow.strip.get()).toEqual(standing(w, "Not sent \u00B7 Allow once \u00B7 ares-pipeline \u00B7 No such item.", BRIDGE_ID));
    });
  });

  // On a page that hera is heard on the read is a round trip after the tap, in which he may answer another item: its Undo stays on the strip
  // too, and hera's refusal of the read is said once the strip is free. With no such Undo it is said at once, for its 2 s, as any refusal.
  it("aReadRefusedOnALivePageTakesNoNewerUndoFromTheStrip", async () => {
    const { row } = await served();
    const reading = gate(w.f, "GET", wholeOf(BRIDGE_ID), { status: 404, json: { error: { code: "not_found", reason: "No such item.", args: {} } } });
    w.f.on("POST", ANSWER, accepted(H2));
    const answering = w.flow.answer(new ItemCopies().show(row), "1", null, "screen");
    await arrived(w.f, 1);
    await w.flow.answer(show(sample(POLL)), "1", null, "screen");
    const newer = w.flow.strip.get();
    reading.open();
    expect(await answering).toEqual({ type: "refused", line: "No such item." });
    expect([newer?.undoable, w.flow.strip.get()]).toEqual([true, newer]);
    w.flow.holdsChanged([hold(w, H2, POLL, "cancelled")], null);
    expect(w.flow.strip.get()).toEqual(standing(w, "Not sent \u00B7 Allow once \u00B7 ares-pipeline \u00B7 No such item.", BRIDGE_ID));
    const alone = await world();
    alone.f.on("GET", wholeOf(BRIDGE_ID), { status: 404, json: { error: { code: "not_found", reason: "No such item.", args: {} } } });
    await alone.flow.answer(new ItemCopies().show(row), "1", null, "screen");
    expect(alone.flow.strip.get()).toEqual(outcome(alone, "No such item.", BRIDGE_ID));
    // And an Undo that stood there at his tap is no newer one: with hera known to be out of reach the tap is refused there and then, as any is.
    const known = await world();
    known.f.on("POST", ANSWER, accepted(H2));
    await known.flow.answer(show(sample(POLL)), "1", null, "screen");
    expect(known.flow.strip.get()?.undoable).toBe(true);
    known.knobs.offline = true;
    await known.flow.answer(new ItemCopies().show(row), "1", null, "screen");
    expect([known.flow.strip.get(), [...known.flow.marks.get().returned]]).toEqual([outcome(known, L.riskyOutbox, BRIDGE_ID), []]);
  });

  it("aCopyThatHoldsTheBlockAlreadyIsAnsweredWithNoRead", async () => {
    const { whole } = await served();
    w.f.on("POST", BRIDGE_ANSWER, { status: 202, json: { ...ACCEPTED, target: BRIDGE_ID } });
    expect(await w.flow.answer(new ItemCopies().show(whole), "2", null, "screen")).toEqual({ type: "held", holdId: H });
    expect(asked()).toEqual(["POST " + BRIDGE_ANSWER]);
  });

  // A series of them (CC-246; John's J270 of 2026-12-23), which hera serves as a form (CC-245): its one write is made as any form's is
  // (`answerForm`), of the answers kept as any form's are, and carries them as the bridge takes them. Made from its row, whose copy lacks the
  // bridge's block, it reads the item whole first, by the one path of a tap on a question of one.
  describe("a series of them", () => {
    const SUBMITTING = "Submitting answers \u00B7 ares-pipeline \u00B7 Undo";
    const ANSWERS: FormAnswer[] = [{ choice: "2" }, { text: " Whatever fits.\nAsk Ada. " }, { skip: true }];
    const WRITTEN = [{ choices: ["2"] }, { text: "Whatever fits.\nAsk Ada." }, { skip: true }];
    async function series(): Promise<{ whole: Item; row: Item }> {
      const whole = seriesItem(SERIES);
      whole.display_digest = (await digestOfItem(whole))!;
      return { whole, row: listed(whole) };
    }
    const submit = (of: Item): Promise<FlowResult> => w.flow.answerForm(new ItemCopies().show(of), ANSWERS, "screen");

    it("isReadWholeAndWrittenOnceAsTheBridgeTakesIt", async () => {
      const { whole, row } = await series();
      w.f.on("GET", wholeOf(BRIDGE_ID), json(whole));
      w.f.on("POST", BRIDGE_ANSWER, { status: 202, json: { ...ACCEPTED, target: BRIDGE_ID } });
      expect(await submit(row)).toEqual({ type: "held", holdId: H });
      expect(asked()).toEqual(["GET " + wholeOf(BRIDGE_ID), "POST " + BRIDGE_ANSWER]);
      const { answer_id: answerId, ...body } = bodyOf(w.f, 1);
      expect(isUuid(String(answerId))).toBe(true);
      expect(body).toEqual({ choice: null, condition: null, display_digest: whole.display_digest, given_at: "2026-11-07T22:20:05.000Z", hold_ms: 3000, outbox: false, path: "screen",
        form: { v: 1, opening: SERIES.opening, answers: WRITTEN } });
      expect([w.flow.strip.get(), sending(w)]).toMatchObject([{ text: SUBMITTING, undoable: true, target: BRIDGE_ID }, [BRIDGE_ID]]);
    });

    it("fromItsScreensCopyIsWrittenWithNoRead", async () => {
      const { whole } = await series();
      w.f.on("POST", BRIDGE_ANSWER, { status: 202, json: { ...ACCEPTED, target: BRIDGE_ID } });
      expect(await submit(whole)).toEqual({ type: "held", holdId: H });
      expect([asked(), (bodyOf(w.f, 0)["form"] as { answers: unknown }).answers]).toEqual([["POST " + BRIDGE_ANSWER], WRITTEN]);
    });

    it("isRefusedAsChangedWhereTheCopyReadWholeIsAnotherAndOfflineWithNoRead", async () => {
      const named: string[] = [];
      w = await world({ onItemChanged: (id) => named.push(id) });
      const { whole, row } = await series();
      const later = seriesItem(SERIES, "risky"), odd = "0".repeat(64);
      later.display_digest = (await digestOfItem(later))!;
      // Another version; the same digest over a copy that does not make it; and a copy that says no question, as a gateway from before serves it.
      const old = { ...bridgeItem(SERIES), display_digest: (await digestOfItem(bridgeItem(SERIES)))! };
      // A form of other questions under the digest that the row drew, which covers the bridge's block alone: what the row asked is not what it says.
      const questions = whole.form!.questions!, other = { ...whole, form: { ...whole.form!, questions: [questions[1]!, questions[0]!, questions[2]!] } };
      expect(await digestOfItem(other)).toBe(whole.display_digest);
      for (const [name, read, drawn] of [["another version", later, row], ["a digest of its own", { ...whole, display_digest: odd }, { ...row, display_digest: odd }],
        ["no form", old, { ...row, display_digest: old.display_digest }], ["another form", other, row], ["a row of another form", whole, listed(other)]] as const) {
        w.f.on("GET", wholeOf(BRIDGE_ID), json(read));
        expect(await submit(drawn), name).toEqual({ type: "refused", line: L.questionChanged });
      }
      expect([asked(), named]).toEqual([Array(5).fill("GET " + wholeOf(BRIDGE_ID)), Array(5).fill(BRIDGE_ID)]);
      w = await world();
      w.knobs.offline = true;
      expect([await submit(row), asked(), await w.outbox.all()]).toEqual([{ type: "refused", line: L.riskyOutbox }, [], []]);
    });

    it("answersThatAreNotOneForEachQuestionEachItsOwnAreRefusedAndNothingIsSent", async () => {
      const { whole, row } = await series();
      w.f.on("GET", wholeOf(BRIDGE_ID), json(whole));
      const wrong: FormAnswer[][] = [[{ choice: "1" }, { choice: "1" }], [{ choice: "3" }, { choice: "1" }, { choice: "1" }], [{ choices: ["1"], comment: "x" }, { choice: "1" }, { choice: "1" }]];
      for (const answers of wrong) for (const of of [whole, row])
        expect(await w.flow.answerForm(new ItemCopies().show(of), answers, "screen")).toEqual({ type: "refused", line: L.formChanged });
      expect(asked().filter((one) => one.startsWith("POST"))).toEqual([]);
    });

    it("isNeverAnsweredAStepAtATimeWhateverHeraSaysOfTheWrite", async () => {
      const { whole, row } = await series();
      w.f.on("GET", wholeOf(BRIDGE_ID), json(whole));
      w.f.on("POST", BRIDGE_ANSWER, { status: 400, json: { error: { code: "malformed", reason: "Could not read the request.", args: {} } } });
      for (const of of [row, whole]) expect(await submit(of)).toEqual({ type: "refused", line: "Could not read the request.", code: "malformed" });
      expect(w.flow.marks.get().stepwise).toBeUndefined();
      // And one option of it from elsewhere answers nothing: it says where the form is answered.
      for (const of of [row, whole]) expect(await w.flow.answer(new ItemCopies().show(of), "1", null, "screen")).toEqual({ type: "refused", line: L.formOnItsScreen });
    });

    // A press made while the page is on its way to hera waits for the arrival, the read inside the wait, as a tap on a question of one does.
    it("aPressWaitsForThePagesArrivalAndIsThenReadAndSentAndHisUndoEndsIt", async () => {
      const { whole, row } = await series();
      for (const undone of [false, true]) {
        let open = true, end: () => void = () => {};
        const arrival = new Promise<void>((resolve) => { end = resolve; });
        w = await world({ arriving: () => (open ? arrival : null) });
        w.knobs.offline = true;
        w.f.on("GET", wholeOf(BRIDGE_ID), json(whole));
        w.f.on("POST", BRIDGE_ANSWER, { status: 202, json: { ...ACCEPTED, target: BRIDGE_ID } });
        const submitting = submit(row);
        await settle();
        expect([asked(), sending(w), w.flow.strip.get()?.text]).toEqual([[], [BRIDGE_ID], "Waiting for hera \u00B7 answers \u00B7 ares-pipeline \u00B7 Undo"]);
        expect(await submit(row)).toEqual({ type: "refused", line: "Sending answers" });
        if (undone) expect(await w.flow.undo()).toEqual({ type: "undone" });
        w.knobs.offline = false;
        open = false;
        end();
        expect(await submitting).toEqual(undone ? { type: "refused", line: "Sending answers" } : { type: "held", holdId: H });
        await settle();
        expect(asked()).toEqual(undone ? [] : ["GET " + wholeOf(BRIDGE_ID), "POST " + BRIDGE_ANSWER]);
      }
    });
  });
});
