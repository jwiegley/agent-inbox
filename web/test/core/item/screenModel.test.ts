// The item screen's model (S5.7, S6.5 to S6.8, C1.6; the design, 7.6 and
// section 8): the pass, the whole copies, the version on screen and what
// every write carries of it. The first group is the plan's own cases; the
// second this client's own, on what the plan's cases leave unsaid.
//
// Each case stands on a real session over a scripted hera, whose sync brought
// c17-poll, permission-r8 and notice-stall as a sync serves them, with no
// context, under the counts of three unread. The session is told that hera is
// heard, and is not made visible but where a case needs the page in front:
// so no presence report is among the POSTs a case counts. `GET
// /v1/items/<id>` answers each sample whole, with a context.
//
// The model takes no write for SETTLE_MS after what can be answered on its
// screen changed, its first item among them: a case that writes moves the
// clock past that first (`opened`, or an advance of the clock).
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7".
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ARRIVAL_MS } from "../../../src/core/app/arrival";
import { InboxSession } from "../../../src/core/app/session";
import { digestOfItem } from "../../../src/core/digest";
import { ItemCopies } from "../../../src/core/item/copies";
import { ItemScreenModel, sheetStands } from "../../../src/core/item/screenModel";
import * as L from "../../../src/core/lines";
import { ConditionSheet, TextSheet } from "../../../src/core/item/sheets";
import { ItemOver } from "../../../src/core/item/over";
import { GatewayClient } from "../../../src/core/net/client";
import type { SyncChange } from "../../../src/core/net/sync";
import { SETTLE_MS } from "../../../src/core/settle";
import { presentRow } from "../../../src/core/stream/row";
import { REST_MS } from "../../../src/core/stream/stillness";
import { Cache } from "../../../src/core/store/cache";
import { openDb } from "../../../src/core/store/db";
import { SettingsStore } from "../../../src/core/store/settings";
import { decodeHealth } from "../../../src/core/wire/health";
import { decodeItem, withheldForm } from "../../../src/core/wire/item";
import type { Form, Item, ItemOption } from "../../../src/core/wire/item";
import type { DirectAnswer, DirectQuestion } from "../../../src/core/wire/direct";
import { parseJson } from "../../../src/core/wire/json";
import { decodeCounts } from "../../../src/core/wire/sync";
import { formatWireTime, parseWireTime } from "../../../src/core/wire/time";
import { TestClock, settle } from "../../support/clock";
import { GENERATOR_B64URL, T0, scalarOneKey } from "../../support/keys";
import { TestChannel, TestLocks } from "../../support/locks";
import { fixture, readText, webSample } from "../../support/node";
import { refusal } from "../../support/pages";
import { CONNECTION, DEVICE, NO_CACHE, change, gate, listable, wholeOf } from "../../support/session";
import { BRIDGE_ID, bridgeItem, bridgeQuestion, direct, GOAL_DRAFT } from "../../support/bridge";
import { ORIGIN, ScriptedFetch } from "../../support/scriptedFetch";
import type { Answer as Scripted } from "../../support/scriptedFetch";

// A decoded sample, with the keys of `overrides` in place of its own. The sample is taken as a row of the Inbox
// (support/session.ts's `listable`): the cases' notice is notice-stall, which a conductor says, and their stewards'
// questions are a steward's, and the Inbox lists neither as it is served (J125, John's words of 2026-12-03). The
// cases here hold the screen's pass over three kinds of item, a notice among them, and a steward's letter and Drop,
// and no rule of what is listed: so their notice is the same one as a session says it, and a steward's question
// keeps its `source` and its escapes, by which its screen knows it, on a row hera does not serve.
function item(name: string, overrides: Partial<Item> = {}): Item {
  return { ...listable(decodeItem(parseJson(fixture(name)))), ...overrides };
}

// The sample `name` as `GET /v1/items/<id>` serves it whole, with `context`, and the keys of `over` in place of its own: its asker no conductor and no steward, as `item` has it.
function whole(name: string, context: string, over: Record<string, unknown> = {}): Scripted {
  const read = JSON.parse(fixture(name)) as Record<string, unknown>;
  const asker = { ...(read["asker"] as Record<string, unknown>), conductor: null, steward: null };
  return { status: 200, json: { item: { ...read, asker, context, ...over } } };
}

// The three items of the cases, and the Positron poll.
const POLL = "qna:2b3b5c56de32", PERMISSION = "qna:4e7a1c9b0d2f", NOTICE = "page:0123456789abcdef0123456789abcdef", POSITRON = "qna:7d0e4b1c9a2f";
const ANSWER = "/v1/items/qna:2b3b5c56de32/answer";
const H = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b";
const ACCEPTED = { hold_id: H, due_at: "2026-11-07T22:20:08.000Z", op: "answer", target: POLL, answer_id: null, message_id: null, replayed: false, receipt: null };
const POLL_ASK = "Write the migration for file (2) only, or both?";

const COUNTS = decodeCounts(parseJson(JSON.stringify({ unread: 3, blocking: 2, rest: 1, badge: 2, check: 0, unreachable: {} })));

// The change whose one snapshot is `it`.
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
let deps: ConstructorParameters<typeof ItemScreenModel>[2];
let live: boolean;

// The POSTs hera was sent, and the body of the last of them as its JSON spells it.
const posts = () => f.requests.filter((r) => r.method === "POST");
function sentBody(): Record<string, unknown> {
  const last = posts().at(-1);
  if (last === undefined) throw new Error("no POST was sent");
  return JSON.parse(new TextDecoder().decode(last.body)) as Record<string, unknown>;
}

// How often the item `id` was read whole.
const readsOf = (id: string): number => f.requests.filter((r) => r.method === "GET" && r.path === wholeOf(id)).length;

// An item asked as long after T0's hour as it was asked before it. The stream
// stands newest first since J82 (stream/model.ts, held by model.test.ts), and
// every test here names the items of its pass in the order they were asked,
// the oldest first: with each `since` mirrored about one moment, the pass
// walks them in that order still. Nothing here reads an item's age.
function mirrored(one: Item): Item {
  const since = parseWireTime(one.since);
  return since === null ? one : { ...one, since: formatWireTime(2 * T0 - since) };
}

// A session over a scripted hera that is heard, whose sync brought `items`, each asked at its mirrored moment.
async function synced(given: Item[]): Promise<void> {
  const items = given.map(mirrored);
  f = new ScriptedFetch();
  clock = new TestClock(T0);
  live = true;
  f.on("POST", "/v1/presence", { status: 204 });
  f.on("GET", wholeOf(POLL), whole("c17-poll", "THE POLL'S CONTEXT"));
  f.on("GET", wholeOf(PERMISSION), whole("permission-r8", "THE DIALOG'S CONTEXT"));
  f.on("GET", wholeOf(NOTICE), whole("notice-stall", "THE NOTICE'S CONTEXT"));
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
  deps = { now: clock.now, timeZone: "UTC", size: () => "standard", live: () => live, lastSyncedMs: () => T0, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout };
}

// The item `id` as its row in the list shows it: the version a write made from the row carries.
const fromItsRow = (id: string) => new ItemCopies().show(session.stored(id)!);

// Every row of the Inbox is answered elsewhere, and John goes on from the item `m` shows: no row is left, so the pass ends and no item is on screen.
// Since J223 a pass ends no other way: J through the last row starts it again at the list's top.
async function emptied(m: ItemScreenModel): Promise<void> {
  const gone = session.stream.rows.map((row): Item => ({ ...row, rev: row.rev + 1, stream: null, state: "answered" }));
  await session.changed(change({ items: gone.map((one) => one.id), snapshots: gone }));
  m.skip();
}

// A model on a new pass at `id`, read whole, whose first item has stood for the settle time: its controls wait no more.
async function opened(id: string): Promise<ItemScreenModel> {
  const m = new ItemScreenModel(session, id, deps);
  m.refresh();
  await clock.advance(SETTLE_MS);
  return m;
}

beforeEach(async () => {
  await synced([item("c17-poll", { context: null }), item("permission-r8", { context: null }), item("notice-stall", { context: null })]);
});

describe("the item screen's model: the plan's own cases", () => {
  it("anItemIsLoadedWholeAndItsVersionIsWhatEveryWriteCarries", async () => {
    const m = await opened("qna:2b3b5c56de32");
    const v = m.view.get();
    expect([v.id, v.position, v.screen!.content.context, v.screen!.bar.type, v.shown!.item.id]).toEqual(["qna:2b3b5c56de32", "1 of 3", "THE POLL'S CONTEXT", "options", "qna:2b3b5c56de32"]);
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    expect(await m.tapOption("1")).toEqual({ type: "held", holdId: H });
    expect(sentBody().display_digest).toBe("3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a");
    // The screen goes on at the tap (J104): the item that follows in the list shows while the hold runs, whole, with nothing kept of the bar he pressed on.
    const next = m.view.get();
    expect([next.id, next.screen!.bar.type, next.screen!.content.context, next.kept, next.closedOut]).toEqual(["qna:4e7a1c9b0d2f", "options", "THE DIALOG'S CONTEXT", null, false]);
    m.refresh();
    await clock.advance(10 * SETTLE_MS);
    expect(m.view.get().id).toBe("qna:4e7a1c9b0d2f");
  });

  it("a stale direct review cannot sign a new risk level for the same opening", async () => {
    const direct: NonNullable<Item["direct"]> = {
      v: 1, opening: "a".repeat(64), textLimit: 4000, commentLimit: 500,
      spec: { owner: "ask_user", questions: [{ question: POLL_ASK, options: [{ title: "Both" }],
        allowMultiple: false, allowFreeform: false, allowComment: false, allowSkip: false }] },
    };
    const before = item("c17-poll", { direct });
    before.display_digest = (await digestOfItem(before))!;
    const stale = new ItemCopies().show(before);
    const after = item("c17-poll", { direct, rev: before.rev + 1, risk: { ...before.risk, level: "protected" } });
    after.display_digest = (await digestOfItem(after))!;
    expect(before.display_digest).not.toBe(after.display_digest);
    await synced([after]);
    f.on("GET", wholeOf(POLL), whole("c17-poll", "Review", { ...after }));
    const m = await opened(POLL);
    const reviewed = new ItemCopies().show(after);
    expect(m.view.get().shown!.item.display_digest).toBe(after.display_digest);
    const answer = vi.spyOn(session.flow, "answerForm");
    const answers = [{ choices: ["1"] }];
    expect(await m.submitDirect(stale, answers)).toBeNull();
    expect(answer).not.toHaveBeenCalled();
    expect(posts()).toHaveLength(0);
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    expect(await m.submitDirect(reviewed, answers)).toEqual({ type: "held", holdId: H });
    expect(answer.mock.calls[0]?.[0]).toBe(reviewed);
    expect(posts()).toHaveLength(1);
    expect(sentBody().display_digest).toBe(after.display_digest);
    answer.mockRestore();
  });

  // Review Focus 1, where it can go wrong: the menu changes on hera while
  // John's finger comes down, so the session already holds the newer
  // snapshot, under another digest, when the tap is handled, and the screen
  // has not been drawn again. The tap answers the version on screen: the
  // digest sent is of the words John read, never the newer snapshot's, so
  // hera's own recomputation refuses it (409 `item_changed`) where it would
  // have taken an answer to words he never read.
  it("aTapAnswersTheVersionOnScreenThoughTheSessionHoldsANewerSnapshot", async () => {
    const D1 = "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a";
    const m = await opened(POLL);
    expect(m.view.get().shown!.item.ask).toBe(POLL_ASK);
    await session.changed(changeWith(item("c17-poll", { context: null, rev: 2, ask: "Write both migrations now?", display_digest: "1".repeat(64) })));
    const newer = session.stored(POLL)!;
    expect([newer.rev, newer.ask, await digestOfItem(newer) === D1]).toEqual([2, "Write both migrations now?", false]);   // the session's snapshot is the newer one, of another digest
    f.on("POST", ANSWER, { status: 409, json: refusal("item_changed", "Item changed: look again.") });
    expect(await m.tapOption("1")).toEqual({ type: "refused", line: "Item changed: look again." });
    expect(posts()).toHaveLength(1);
    expect(sentBody().display_digest).toBe(D1);                                        // what John read
    expect(sentBody().display_digest).not.toBe(await digestOfItem(newer));
    await settle();
  });

  // Review Focus 2.
  it("aKeyArmsARiskyAnswerAndOnlyReturnSendsItFromTheScreen", async () => {
    const m = await opened("qna:4e7a1c9b0d2f");
    expect(await m.key({ type: "yes" })).toBeNull();
    expect([m.view.get().armedKey, f.requests.filter((r) => r.method === "POST").length]).toEqual(["1", 0]);
    expect(await m.key({ type: "no" })).toBeNull();
    expect(m.view.get().armedKey).toBe("3");                                          // a second key arms the other; still nothing sent
    f.on("POST", "/v1/items/qna:4e7a1c9b0d2f/answer", { status: 202, json: { ...ACCEPTED, target: "qna:4e7a1c9b0d2f" } });
    expect((await m.key({ type: "confirm" }))!.type).toBe("held");
    expect(sentBody()).toMatchObject({ choice: "3", path: "keyboard" });
  });

  // The screens' review, N13 (ruling Q5): an armed answer can be let go, as
  // Escape does before it leaves the item (the native pager's Escape). The
  // item stays on screen, nothing is sent, and Return then confirms nothing.
  it("anArmedAnswerIsLetGoAndReturnThenSendsNothing", async () => {
    const m = await opened("qna:4e7a1c9b0d2f");
    expect(m.disarm()).toBe(false);                                                   // nothing is armed: nothing to let go
    await m.key({ type: "yes" });
    expect(m.view.get().armedKey).toBe("1");
    expect(m.disarm()).toBe(true);
    expect([m.view.get().id, m.view.get().armedKey, m.view.get().screen!.bar.type]).toEqual(["qna:4e7a1c9b0d2f", null, "options"]);
    expect(m.disarm()).toBe(false);                                                   // once: a second Escape is the way back
    expect(await m.key({ type: "confirm" })).toBeNull();
    expect(posts()).toEqual([]);
    // The item is armed again as before, and a routine item, on which no key arms, has nothing to let go.
    await m.key({ type: "no" });
    expect([m.view.get().armedKey, m.disarm(), m.view.get().armedKey]).toEqual(["3", true, null]);
    const routine = new ItemScreenModel(session, POLL, deps); routine.refresh(); await settle();
    expect(routine.disarm()).toBe(false);
    // A model whose screen has gone lets nothing go.
    await m.key({ type: "yes" });
    m.close();
    expect(m.disarm()).toBe(false);
    routine.close();
  });

  // Review Focus 2.
  it("anArmedAnswerIsNotSentOnceTheItemChangedOnScreen", async () => {
    const m = await opened("qna:4e7a1c9b0d2f");
    await m.key({ type: "yes" });
    expect(m.view.get().armedKey).toBe("1");
    await session.changed(changeWith(item("permission-r8", { rev: 2, display_digest: "1".repeat(64) }))); m.refresh();
    expect([m.view.get().screen!.bar.type, m.view.get().armedKey]).toEqual(["changed", null]);
    await clock.advance(SETTLE_MS);
    expect(await m.key({ type: "confirm" })).toBeNull();
    expect(f.requests.filter((r) => r.method === "POST")).toEqual([]);
    // Nor once John has taken the new version: the arming went with the screen it was made on.
    m.takeNewVersion();
    expect([m.view.get().screen!.bar.type, m.view.get().armedKey]).toEqual(["options", null]);
    await clock.advance(SETTLE_MS);
    expect(await m.key({ type: "confirm" })).toBeNull();
    expect(posts()).toEqual([]);
    await settle();
  });

  it("aDigitOnARoutineItemAnswersByTheKeyboardPath", async () => {
    const m = await opened(POLL);
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    expect(await m.key({ type: "choose", index: 1 })).toEqual({ type: "held", holdId: H });
    expect(sentBody()).toMatchObject({ choice: "2", path: "keyboard" });
    expect(posts()).toHaveLength(1);                                                  // at once: no key armed it first
    expect(m.view.get().armedKey).toBeNull();
  });

  // C8.18 and C1.2's Form (John's word of 2026-11-30): a call of several
  // questions is one item that steps. A tap on a question's step answers it
  // under the hold as any answer, and since J223 (his word of 2026-12-14:
  // "it holds me while it sends the answer until it shows me the next
  // question. It should always instantly show me the next question") the
  // screen goes on from it at the press as from any other answer, to the
  // list's top row: the form's next question is a row of the list when hera
  // serves it, and shows as that question when the pass comes to it. From
  // his choice of 2026-12-03, "Stay on the box" (J129), until that word the
  // step stood on its screen until hera served the next one, 4 to 6 s, and
  // the pane stayed clear where the form's steps ended; each case here
  // stated that rule, and states J223's now.
  describe("a form's steps", () => {
    const FIRST = { step: 1, steps: 3, review: false, questions: null }, SECOND = { step: 2, steps: 3, review: false, questions: null }, REVIEW = { step: 3, steps: 3, review: true, questions: null };
    const SECOND_ASK = "Which records should the evaluation keep?", REVIEW_ASK = "Submit these answers?";
    const CHOSEN = "\u2713 Chosen 1 of 2";
    const G = "7a2d1b4f-3c5e-4f60-9b0c-1d2e3f4a5b6c";
    const SUBMIT: ItemOption[] = [{ key: "1", label: "Submit answers", description: null, recommended: false, enabled: true, disabled_reason: null }];

    // The poll as a form at `form`, asking `ask`, under a digest of its step's own, with the keys of `over` in place of its own.
    function step(form: Form, ask: string, over: Partial<Item> = {}): Item {
      return mirrored(item("c17-poll", { context: null, rev: form.step, ask, display_digest: String(form.step).repeat(64), form, ...over }));
    }
    // The app's answer `answerId` on an item, standing at `receipt`.
    function answer(answerId: string, receipt: { state: string; code: string | null; text: string | null }): Item["answer"] {
      return { answer_id: answerId, by: "app", device_id: DEVICE, via: null, path: "screen", choice: "1", choices: null, condition: null, text: null,
        given_at: "2026-11-07T22:20:05.000Z", hold_id: null, due_at: null, receipt: { ...receipt, at: "2026-11-07T22:20:08.000Z" }, decision: null };
    }
    // The item `of` as hera serves it whole, with `context`.
    function served(of: Item, context: string): Scripted {
      return { status: 200, json: { item: { ...(JSON.parse(JSON.stringify(of)) as Record<string, unknown>), context } } };
    }
    // The two rows under the form, as a sync's page serves them.
    const others = (): Item[] => [item("permission-r8", { context: null }), item("notice-stall", { context: null })].map(mirrored);
    // hera serves the form at `form`, the list's top row, over the dialog and the notice, or with `alone` as the Inbox's one row; and a model stands on it, its controls waiting no more.
    async function onTheForm(form: Form, ask: string, alone: boolean = false): Promise<ItemScreenModel> {
      const formed = item("c17-poll", { context: null, rev: form.step, ask, display_digest: String(form.step).repeat(64), form });
      await synced(alone ? [formed] : [formed, item("permission-r8", { context: null }), item("notice-stall", { context: null })]);
      f.on("GET", wholeOf(POLL), served(step(form, ask), "THE STEP'S CONTEXT"));
      return opened(POLL);
    }
    // hera's hold of the answer ended, and its frame brings `next`, whose whole copy is served with `context`.
    async function settled(m: ItemScreenModel, next: Item, context: string): Promise<void> {
      f.on("GET", wholeOf(POLL), served(next, context));
      await session.changed(change({ items: [POLL], snapshots: [next], holds: [{ hold_id: H, device_id: DEVICE, op: "answer", target: POLL, targets: null, state: "applied",
        due_at: "2026-11-07T22:20:08.000Z", reason: null }] }));
      m.refresh();
      await settle();
    }

    // Until J223: the tap stayed on the item, and the model took its next step by itself. Now: the tap goes on at the press, and the next question is a row the pass comes to.
    it("aQuestionsTapGoesOnAtThePressAndItsNextQuestionIsARowThePassComesTo", async () => {
      const m = await onTheForm(FIRST, POLL_ASK);
      expect([m.view.get().id, m.view.get().screen!.content.step, m.view.get().screen!.bar.type]).toEqual([POLL, "Question 1 of 2", "options"]);
      f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
      expect(await m.tapOption("1")).toEqual({ type: "held", holdId: H });
      // The screen went on at the press: the list's top row shows, whole, with nothing kept of the bar he pressed on, and the hold's Undo is the strip's.
      const on = m.view.get();
      expect([on.id, on.screen!.bar.type, on.screen!.content.context, on.kept, on.closedOut, session.flow.strip.get()?.undoable])
        .toEqual([PERMISSION, "options", "THE DIALOG'S CONTEXT", null, false, true]);
      // hera chose it in the dialog: the item is open again at the next step, under another digest. It is a row of the list, and the pane he reads is not moved.
      const chosen = answer(String(sentBody().answer_id), { state: "sent", code: "chosen", text: CHOSEN });
      await clock.advance(3000);
      await settled(m, step(SECOND, SECOND_ASK, { answer: chosen }), "THE SECOND STEP'S CONTEXT");
      expect([m.view.get().id, m.view.get().waits, session.stream.orderedIds]).toEqual([PERMISSION, false, [POLL, PERMISSION, NOTICE]]);
      expect(session.flow.strip.get()).toMatchObject({ text: CHOSEN, tone: "success", undoable: false });
      // His answer to the dialog takes the screen to the list's top row, the form: at its second question, read whole ahead of time, with its options, and not
      // at the first one under `Changed, show new version`.
      f.on("POST", wholeOf(PERMISSION) + "/answer", { status: 202, json: { ...ACCEPTED, hold_id: G, target: PERMISSION } });
      expect((await m.tapOption("1"))!.type).toBe("held");
      const v = m.view.get();
      expect([v.id, v.screen!.bar.type, v.screen!.content.question, v.screen!.content.step, v.shown!.item.ask, v.screen!.content.context, v.kept, v.waits])
        .toEqual([POLL, "options", SECOND_ASK, "Question 2 of 2", SECOND_ASK, "THE SECOND STEP'S CONTEXT", null, true]);
      // The second question's tap is one more answer, under that step's digest, and the screen goes on again.
      await clock.advance(SETTLE_MS);
      const firstDigest = "1".repeat(64);
      f.on("POST", ANSWER, { status: 202, json: { ...ACCEPTED, hold_id: "8b3e2c5a-4d6f-4a71-8c1d-2e3f4a5b6c7d" } });
      expect((await m.tapOption("1"))!.type).toBe("held");
      expect([m.view.get().id, posts().length, sentBody().display_digest === firstDigest]).toEqual([NOTICE, 3, false]);
      m.close(); await settle();
    });

    // Until J223: the next step, drawn in place of the one he answered, waited the list's REST_MS. Now no step is drawn in place: what a step's tap shows is
    // another item, which waits its settle time as any item that comes, and so does the form's next question when the pass comes to it.
    it("whatAStepsTapShowsIsNotAnsweredUntilItHasStoodItsSettleTime", async () => {
      const m = await onTheForm(FIRST, POLL_ASK);
      f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
      await m.tapOption("1");
      // The second tap of a double tap on the question's option answers nothing of the item that came, and no key does.
      expect([m.view.get().id, m.view.get().waits, await m.tapOption("1"), await m.key({ type: "yes" }), m.view.get().armedKey, posts().length]).toEqual([PERMISSION, true, null, null, null, 1]);
      await clock.advance(SETTLE_MS - 1);
      expect([m.view.get().waits, await m.tapOption("1"), posts().length]).toEqual([true, null, 1]);
      await clock.advance(1);
      expect(m.view.get().waits).toBe(false);
      // The form's next question is a row; his own way to it shows it, and it waits the settle time of any item that comes and no longer.
      const next = step(SECOND, SECOND_ASK, { answer: answer(String(sentBody().answer_id), { state: "sent", code: "chosen", text: CHOSEN }) });
      await clock.advance(3000);
      await settled(m, next, "C");
      m.previous();
      expect([SETTLE_MS < REST_MS, m.view.get().id, m.view.get().screen!.content.question, m.view.get().screen!.bar.type, m.view.get().waits, await m.tapOption("1"), posts().length])
        .toEqual([true, POLL, SECOND_ASK, "options", true, null, 1]);
      await clock.advance(SETTLE_MS);
      expect(m.view.get().waits).toBe(false);
      f.on("POST", ANSWER, { status: 202, json: { ...ACCEPTED, hold_id: G } });
      expect([await m.tapOption("1"), posts().length]).toEqual([{ type: "held", holdId: G }, 2]);
      m.close(); await settle();
    });

    // An answer hera keeps and tries again (J90) takes the form out of the stream. Until J223 the question stood under hera's line of his answer, with a Next.
    // Now the screen went on at his press, and hera's word of that answer moves nothing: the form is no row, and the pane is where he is.
    it("aStepWhoseAnswerHeraKeepsMovesNothingOnTheScreenThatWentOn", async () => {
      const m = await onTheForm(FIRST, POLL_ASK);
      f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
      await m.tapOption("1");
      const line = "Answered 1, not delivered yet: the question's box is not on screen; trying again";
      const kept = step(FIRST, POLL_ASK, { rev: 2, stream: null, state: "delivering", answer: answer(String(sentBody().answer_id), { state: "retrying", code: "box_gone", text: line }) });
      await clock.advance(3000);
      await settled(m, kept, "C");
      expect([m.view.get().id, m.view.get().screen!.bar.type, m.view.get().kept, m.view.get().closedOut, session.stream.orderedIds]).toEqual([PERMISSION, "options", null, false, [PERMISSION, NOTICE]]);
      m.close(); await settle();
    });

    // The review is the form's last step: its tap leaves the item at the press, as any answer does (J104).
    it("theReviewsTapLeavesTheItemAsAnyAnswerDoes", async () => {
      const m = await onTheForm(REVIEW, REVIEW_ASK);
      expect([m.view.get().screen!.content.step, m.view.get().screen!.content.question]).toEqual(["Review", REVIEW_ASK]);
      f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
      expect(await m.tapOption("1")).toEqual({ type: "held", holdId: H });
      expect(m.view.get().id).toBe(PERMISSION);
    });

    it("aStepThatMovedByNoTapOfJohnsReadsChanged", async () => {
      const m = await onTheForm(FIRST, POLL_ASK);
      // Answered at the terminal: the words under his finger changed by no act of his, and he takes them himself (S6.8).
      f.on("GET", wholeOf(POLL), served(step(SECOND, SECOND_ASK), "C"));
      await session.changed(change({ items: [POLL], snapshots: [step(SECOND, SECOND_ASK)] }));
      m.refresh();
      await settle();
      expect([m.view.get().screen!.bar.type, m.view.get().screen!.content.question]).toEqual(["changed", POLL_ASK]);
      m.takeNewVersion();
      expect(m.view.get().screen!.content.question).toBe(SECOND_ASK);
    });

    // Until J223 the screen, which had stayed on the form, showed the dialog's step in place. Now it went on at the press: the strip says what became of the
    // answer, the form is a row again at the step its dialog stands at, and the screen shows that step, with its options, when the pass comes to it.
    it("aStepRefusedForADialogElsewhereIsARowAtTheDialogsStep", async () => {
      const m = await onTheForm(FIRST, POLL_ASK);
      f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
      await m.tapOption("2");
      // The dialog stood at the review: nothing was sent, and the item is put there (C8.18's `other_step`).
      const line = "Not sent: the dialog is at another step, which is shown here now";
      const refusedAt = answer(String(sentBody().answer_id), { state: "refused", code: "not_sent", text: line });
      await clock.advance(3000);
      await settled(m, step(REVIEW, REVIEW_ASK, { answer: refusedAt }), "C");
      expect([m.view.get().id, session.stream.orderedIds, session.flow.strip.get()?.text]).toEqual([PERMISSION, [POLL, PERMISSION, NOTICE], line]);
      m.previous();
      expect([m.view.get().id, m.view.get().screen!.bar.type, m.view.get().screen!.content.question, m.view.get().screen!.content.step]).toEqual([POLL, "options", REVIEW_ASK, "Review"]);
      m.close(); await settle();
    });

    // The Undo of a step brings the pass back to it, as the Undo of any answer he went on from does (S6.6).
    it("anUndoneStepLeavesTheItemAtItsStepAndTakesNothingByItselfAfterwards", async () => {
      const m = await onTheForm(FIRST, POLL_ASK);
      f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
      await m.tapOption("1");
      expect(m.view.get().id).toBe(PERMISSION);
      f.on("DELETE", "/v1/holds/" + H, { status: 200, json: { hold_id: H, state: "cancelled", op: "answer", target: POLL } });
      expect(await m.undo()).toEqual({ type: "undone" });
      expect([m.view.get().id, m.view.get().screen!.bar.type, m.view.get().screen!.content.question]).toEqual([POLL, "options", POLL_ASK]);
      // A step that moves afterwards, while he reads it, moved by no tap of his.
      await session.changed(change({ items: [POLL], snapshots: [step(SECOND, SECOND_ASK)] }));
      m.refresh();
      expect([m.view.get().screen!.bar.type, m.view.get().screen!.content.question]).toEqual(["changed", POLL_ASK]);
    });

    // Until J223 the undone step, which had stayed on screen, kept its bar in its place until hera's word that it was open again. Now the screen went on at
    // the press: hera's cancelling of the hold is heard before her word that the item is open again, a moment apart, and between the two the pane stays on
    // the item it went on to; the pass comes back to the step once the stream has it again, its options his.
    it("anUndoneStepComesBackToThePaneOnceTheStreamHasItAgain", async () => {
      const m = await onTheForm(FIRST, POLL_ASK);
      const live = m.view.get().screen!.bar;
      f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
      await m.tapOption("1");
      // hera's word of the hold: the item is out of the stream, held, under the line of the answer.
      const line = "Answered 1 \u00B7 ares-pipeline \u00B7 Undo";
      const held = step(FIRST, POLL_ASK, { rev: 2, stream: null, state: "held", answer: { ...answer(String(sentBody().answer_id), { state: "held", code: null, text: line })!,
        hold_id: H, due_at: "2026-11-07T22:20:08.000Z" } });
      await session.changed(page([held, ...others()]));
      await settle(); m.refresh();
      expect([m.view.get().id, m.view.get().kept]).toEqual([PERMISSION, null]);
      f.on("DELETE", "/v1/holds/" + H, { status: 200, json: { hold_id: H, state: "cancelled", op: "answer", target: POLL } });
      expect(await m.undo()).toEqual({ type: "undone" });
      // The hold is cancelled, and the item is not open again yet.
      m.refresh();
      expect(m.view.get().id).toBe(PERMISSION);
      // hera's word that it is open again, at the step he took back.
      await session.changed(page([step(FIRST, POLL_ASK, { rev: 3 }), ...others()]));
      await settle(); m.refresh();
      expect([m.view.get().id, m.view.get().screen!.bar, m.view.get().screen!.content.question, m.view.get().kept]).toEqual([POLL, live, POLL_ASK, null]);
      // And an item that leaves the stream afterwards, by no press of his, is not one he acted on: the bar he sees is kept in its
      // place seen, each control of it inert where it stood (his word of 2026-12-03), and not under a line of his own act.
      await session.changed(page([{ ...held, rev: 4 }, ...others()]));
      await settle(); m.refresh();
      expect([m.view.get().screen!.bar.type, m.view.get().kept]).toEqual(["resolved", { bar: live, armedKey: null, offlineLine: null, seen: true }]);
      m.close(); await settle();
    });

    // The review of J223's change, F1. An Undo that did not take leaves its return owed until his next move: one pressed too late, and one told at its
    // tap, before hera's word on it, as the Undo of a chat's screen is (the session's `undoInChat`, which asks the flow and not this model). An answered
    // item never came back, so that return was inert; a form does, as its next question, and the pane left the item he was reading for options he had
    // not seen. The move back is taken only to the question he answered: the next question is a row, and the return is owed no more.
    it("anUndoThatDidNotTakeBringsNoNextQuestionOfTheFormIntoThePane", async () => {
      const m = await onTheForm(FIRST, POLL_ASK);
      f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
      await m.tapOption("1");
      expect(m.view.get().id).toBe(PERMISSION);
      const chosen = answer(String(sentBody().answer_id), { state: "sent", code: "chosen", text: CHOSEN });
      // Too late: hera has applied the hold. The Undo is the flow's own, as a chat's screen asks it, and this model hears of it at its tap.
      f.on("DELETE", "/v1/holds/" + H, { status: 409, json: refusal("hold_applied", "Too late to undo: already sent.") });
      expect(await session.flow.undo()).toEqual({ type: "refused", line: "Too late to undo: already sent." });
      m.refresh();
      expect(m.view.get().id).toBe(PERMISSION);
      await clock.advance(3000);
      await settled(m, step(SECOND, SECOND_ASK, { answer: chosen }), "C");
      expect([m.view.get().id, m.view.get().waits, session.stream.orderedIds]).toEqual([PERMISSION, false, [POLL, PERMISSION, NOTICE]]);
      // Nor at any later drawing: the return is owed no more, though the form changes again.
      await session.changed(page([step(REVIEW, REVIEW_ASK, { rev: 4, answer: chosen }), ...others()]));
      await settle(); m.refresh();
      expect(m.view.get().id).toBe(PERMISSION);
      // An Undo that takes still brings the pass back to the question he answered (the cases above), and his own way to the form shows what it asks now.
      m.previous();
      expect([m.view.get().id, m.view.get().screen!.content.question]).toEqual([POLL, REVIEW_ASK]);
      m.close(); await settle();
    });

    // Until J223 a step hera refused at the tap left the screen on the form. Now it is refused as any answer he went on from (J100): the screen stays where
    // it went, the strip says why, and the form is a row of the list again.
    it("aStepHeraRefusesIsARowAgainAndTheScreenStaysWhereItWent", async () => {
      const m = await onTheForm(FIRST, POLL_ASK);
      f.on("POST", ANSWER, { status: 409, json: refusal("item_changed", "Item changed: look again.") });
      expect(await m.tapOption("1")).toEqual({ type: "refused", line: "Item changed: look again." });
      await settle();
      expect([m.view.get().id, session.stream.orderedIds, session.flow.strip.get()?.opens]).toEqual([PERMISSION, [POLL, PERMISSION, NOTICE], POLL]);
      m.close(); await settle();
    });

    // Until J223 his own move away from the step ended the model's taking of its next step. Now there is no such taking: the next question, served while he
    // reads the item the screen went on to, moves nothing, and J from there goes to the row under it, not to the form.
    it("aNextQuestionServedWhileHeReadsAnotherItemMovesNothing", async () => {
      const m = await onTheForm(FIRST, POLL_ASK);
      f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
      await m.tapOption("1");
      const chosen = answer(String(sentBody().answer_id), { state: "sent", code: "chosen", text: CHOSEN });
      expect(m.view.get().id).toBe(PERMISSION);
      await clock.advance(3000);
      await settled(m, step(SECOND, SECOND_ASK, { answer: chosen }), "C");
      expect([m.view.get().id, m.view.get().waits]).toEqual([PERMISSION, false]);
      m.skip();
      expect(m.view.get().id).toBe(NOTICE);
      m.close(); await settle();
    });

    // J135 and J138: the review whose one button is Submit answers is submitted by the session. Until J223 the pass ended there and the pane stayed clear,
    // over the rows that were left. Now the last question's tap shows the list's top row at the press, the session's submit moves nothing, and neither
    // does his Undo of that submit.
    it("whenTheSessionSubmitsTheReviewThePaneIsOnTheTopRowAndStays", async () => {
      const m = await onTheForm(SECOND, SECOND_ASK);
      session.setVisible(true);
      f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
      expect(await m.tapOption("1")).toEqual({ type: "held", holdId: H });
      expect([m.view.get().id, m.view.get().kept, m.view.get().closedOut]).toEqual([PERMISSION, null, false]);
      const chosen = answer(String(sentBody().answer_id), { state: "sent", code: "chosen", text: "\u2713 Chosen 2 of 2" });
      f.on("POST", ANSWER, { status: 202, json: { ...ACCEPTED, hold_id: G, due_at: "2026-11-07T22:20:11.000Z" } });
      await clock.advance(3000);
      await settled(m, step(REVIEW, REVIEW_ASK, { answer: chosen, options: SUBMIT }), "THE REVIEW'S CONTEXT");
      // The session made the review's one answer; the review was no row, and the screen is where his press took it.
      expect([posts().filter((r) => r.path === ANSWER).length, sentBody().choice, session.autoSubmits(POLL)]).toEqual([2, "1", true]);
      expect([m.view.get().id, m.view.get().closedOut, session.stream.orderedIds]).toEqual([PERMISSION, false, [PERMISSION, NOTICE]]);
      m.refresh();
      await clock.advance(2 * SETTLE_MS);
      m.refresh();
      expect(m.view.get().id).toBe(PERMISSION);
      // His Undo of that submit brings nothing back to the pane: the review is a row of the list from now, with its button.
      f.on("DELETE", "/v1/holds/" + G, { status: 200, json: { hold_id: G, state: "cancelled", op: "answer", target: POLL } });
      expect(await m.undo()).toEqual({ type: "undone" });
      const undone = step(REVIEW, REVIEW_ASK, { rev: 5, options: SUBMIT, answer: answer(String(sentBody().answer_id), { state: "cancelled", code: null, text: null }) });
      await session.changed(page([undone, ...others()]));
      await settle(); m.refresh();
      expect([m.view.get().id, session.stream.orderedIds.includes(POLL), session.stream.submits, posts().filter((r) => r.path === ANSWER).length]).toEqual([PERMISSION, true, [], 2]);
      // The review of J223's change, F4. The session still remembers that submit, for a minute. Within it he goes to the review himself and presses its
      // button: that write is his own, made on this screen, and its Undo brings him back to the review (S6.6), as the Undo of any answer does.
      m.previous();
      expect([m.view.get().id, m.view.get().screen!.content.step, m.view.get().screen!.bar.type, session.autoSubmits(POLL)]).toEqual([POLL, "Review", "options", true]);
      await clock.advance(SETTLE_MS);
      const K = "9c4f3d6b-5e7a-4b82-9d2e-3f4a5b6c7d8e";
      f.on("POST", ANSWER, { status: 202, json: { ...ACCEPTED, hold_id: K, due_at: "2026-11-07T22:20:14.000Z" } });
      expect(await m.tapOption("1")).toEqual({ type: "held", holdId: K });
      expect([m.view.get().id, posts().filter((r) => r.path === ANSWER).length]).toEqual([PERMISSION, 3]);
      f.on("DELETE", "/v1/holds/" + K, { status: 200, json: { hold_id: K, state: "cancelled", op: "answer", target: POLL } });
      expect(await m.undo()).toEqual({ type: "undone" });
      expect([m.view.get().id, m.view.get().screen!.content.step, m.view.get().screen!.bar.type]).toEqual([POLL, "Review", "options"]);
      m.close(); await settle();
    });

    // The gateway submits a review that has Submit answers alone as it takes the last question's answer (C8.18; its
    // executors/ownsubmit.py): the item goes from his answer to an answer by `policy`, `sending` and then `answered`, and
    // is never in its run again. Until J223 the pass ended at hera's word of that and the pane stayed clear. Now the screen
    // went on at his press, and nothing of this moves it.
    it("aFormTheGatewaySubmitsMovesNothingOnTheScreenThatWentOn", async () => {
      const m = await onTheForm(SECOND, SECOND_ASK);
      f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
      expect(await m.tapOption("1")).toEqual({ type: "held", holdId: H });
      expect(m.view.get().id).toBe(PERMISSION);
      await clock.advance(3000);
      const byPolicy = (state: string, receipt: string): Item => step(REVIEW, REVIEW_ASK, { rev: state === "sending" ? 4 : 5, stream: null, state,
        answer: { ...answer(null as unknown as string, { state: receipt, code: null, text: null })!, answer_id: null, by: "policy", device_id: null, path: null } });
      await settled(m, byPolicy("sending", "sending"), "C");
      expect([m.view.get().id, m.view.get().closedOut, posts().length]).toEqual([PERMISSION, false, 1]);
      await session.changed(change({ items: [POLL], snapshots: [byPolicy("answered", "recorded")] }));
      await settle(); m.refresh();
      await clock.advance(10 * SETTLE_MS);
      m.refresh();
      expect([m.view.get().id, m.view.get().closedOut, m.view.get().waits, posts().length]).toEqual([PERMISSION, false, false, 1]);
      m.close(); await settle();
    });

    // Until J223 a form answered at its terminal, or on another device, while his step was in flight ended the pass, and the next question of two ordinary
    // steps was drawn in place. Now neither moves the screen, which went on at his press: a form closed elsewhere is no row, and the next question is one.
    it("whatBecomesOfTheFormAfterHisStepMovesNothingOnTheScreenThatWentOn", async () => {
      for (const other of [{ by: "pane", device_id: null }, { by: "app", device_id: "0f0e0d0c0b0a" }]) {
        const m = await onTheForm(FIRST, POLL_ASK);
        f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
        await m.tapOption("1");
        const chosen = answer(String(sentBody().answer_id), { state: "sent", code: "chosen", text: CHOSEN });
        await clock.advance(3000);
        // His own answer was taken, and the item is out of the stream.
        await settled(m, step(FIRST, POLL_ASK, { rev: 2, stream: null, state: "answered", answer: chosen }), "C");
        expect([other.by, m.view.get().id]).toEqual([other.by, PERMISSION]);
        // The form is finished elsewhere: the answer on it is another's.
        const closed = step(SECOND, SECOND_ASK, { rev: 3, stream: null, state: "answered",
          answer: { ...answer("0b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e", { state: "recorded", code: null, text: null })!, ...other } });
        await session.changed(change({ items: [POLL], snapshots: [closed] }));
        await settle(); m.refresh();
        expect([other.by, m.view.get().id, m.view.get().closedOut, session.stream.orderedIds]).toEqual([other.by, PERMISSION, false, [PERMISSION, NOTICE]]);
        m.close(); await settle();
      }
      // Two ordinary steps: out of the stream under his own answer, then open at the second question, which is a row.
      const m = await onTheForm(FIRST, POLL_ASK);
      f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
      await m.tapOption("1");
      const chosen = answer(String(sentBody().answer_id), { state: "sent", code: "chosen", text: CHOSEN });
      await clock.advance(3000);
      await settled(m, step(FIRST, POLL_ASK, { rev: 2, stream: null, state: "answered", answer: chosen }), "C");
      await clock.advance(9000);
      m.refresh();
      expect([m.view.get().id, m.view.get().kept, m.view.get().closedOut]).toEqual([PERMISSION, null, false]);
      f.on("GET", wholeOf(POLL), served(step(SECOND, SECOND_ASK, { rev: 3, answer: chosen }), "C2"));
      await session.changed(page([step(SECOND, SECOND_ASK, { rev: 3, answer: chosen }), ...others()]));
      await settle(); m.refresh();
      expect([m.view.get().id, m.view.get().waits, session.stream.orderedIds]).toEqual([PERMISSION, false, [POLL, PERMISSION, NOTICE]]);
      m.close(); await settle();
    });

    // Until J223 a step whose next one did not come stood 15 s and then ended the pass, and the step served late took no pane. Now a form that is the
    // Inbox's one row ends the pass at his press, in its turn (`unasked` false), since no row is left. And by the lead's ruling of 2026-12-14 on the
    // review of that change (F2: a lone form must not cost a click a question), that form's next question takes the pane his answer cleared when hera
    // serves it, as the question it is by then; the view says meanwhile that the pane waits (`awaits`), by which the page keeps the item's route.
    it("aStepOnTheOneRowEndsThePassAtThePressAndItsNextQuestionTakesThePaneItCleared", async () => {
      const m = await onTheForm(FIRST, POLL_ASK, true);
      f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
      await m.tapOption("1");
      expect([m.view.get().id, m.view.get().screen, m.view.get().closedOut, m.view.get().unasked, m.view.get().awaits]).toEqual([null, null, true, false, true]);
      const chosen = answer(String(sentBody().answer_id), { state: "sent", code: "chosen", text: CHOSEN });
      await clock.advance(3000);
      // hera took the answer, and the form is out of the stream for a moment: the pane waits on.
      await session.changed(page([step(FIRST, POLL_ASK, { rev: 2, stream: null, state: "answered", answer: chosen })]));
      await settle(); m.refresh();
      expect([m.view.get().id, m.view.get().awaits]).toEqual([null, true]);
      await clock.advance(2000);
      await settled(m, step(SECOND, SECOND_ASK, { rev: 3, answer: chosen }), "THE SECOND STEP'S CONTEXT");
      const v = m.view.get();
      expect([v.id, v.screen!.bar.type, v.screen!.content.question, v.screen!.content.step, v.shown!.item.ask, v.kept, v.closedOut, v.awaits, session.stream.orderedIds])
        .toEqual([POLL, "options", SECOND_ASK, "Question 2 of 2", SECOND_ASK, null, false, false, [POLL]]);
      m.close(); await settle();
    });

    // That question's buttons come by themselves where he last pressed, seconds after his press: they wait the rest time, the list's REST_MS for a row
    // that another hand brought under a pointer at rest, and not the settle time alone (a browser, 2026-12-03: a press at rest 292 ms after a step was
    // drawn in place answered it). A tap and a key are refused until then, by the model's own timer.
    it("theNextQuestionThatTakesAClearedPaneIsNotAnsweredUntilItHasStoodTheRestTime", async () => {
      const m = await onTheForm(FIRST, POLL_ASK, true);
      f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
      await m.tapOption("1");
      const next = step(SECOND, SECOND_ASK, { answer: answer(String(sentBody().answer_id), { state: "sent", code: "chosen", text: CHOSEN }) });
      await clock.advance(3000);
      f.on("GET", wholeOf(POLL), served(next, "C"));
      await session.changed(change({ items: [POLL], snapshots: [next], holds: [{ hold_id: H, device_id: DEVICE, op: "answer", target: POLL, targets: null, state: "applied",
        due_at: "2026-11-07T22:20:08.000Z", reason: null }] }));
      m.refresh();
      expect([m.view.get().screen!.content.question, m.view.get().waits, await m.tapOption("1"), posts().length]).toEqual([SECOND_ASK, true, null, 1]);
      expect([SETTLE_MS < REST_MS, REST_MS]).toEqual([true, 600]);
      await clock.advance(SETTLE_MS);
      expect([m.view.get().waits, await m.tapOption("1"), await m.key({ type: "choose", index: 0 }), posts().length]).toEqual([true, null, null, 1]);
      await clock.advance(REST_MS - SETTLE_MS - 1);
      expect([m.view.get().waits, await m.tapOption("1"), posts().length]).toEqual([true, null, 1]);
      await clock.advance(1);
      expect(m.view.get().waits).toBe(false);
      f.on("POST", ANSWER, { status: 202, json: { ...ACCEPTED, hold_id: G } });
      // The second question's tap is the lone row's again, and the pass ends at it. It is the form's last question: the pane waits for nothing.
      expect([await m.tapOption("1"), posts().length, m.view.get().id, m.view.get().awaits]).toEqual([{ type: "held", holdId: G }, 2, null, false]);
      m.close(); await settle();
    });

    // Only that form, and only while the pane still stands clear by that act. Another item that arrives meanwhile is a row of the list and takes no pane
    // (his word of 2026-12-03), and the form's next question takes it all the same when it comes; a move of his own ends the wait, and the form's next
    // question is then a row like any.
    it("onlyTheFormsNextQuestionTakesTheClearedPaneAndNotAfterAMoveOfHis", async () => {
      const dialog = (): Item => mirrored(item("permission-r8", { context: null }));
      // His answer as hera holds it, on the form out of the stream and then at its second question; and hera's word that the hold was applied.
      const taken = (): Item["answer"] => answer(String(sentBody().answer_id), { state: "sent", code: "chosen", text: CHOSEN });
      const answered = (): Item => step(FIRST, POLL_ASK, { rev: 2, stream: null, state: "answered", answer: taken() });
      const second = (): Item => step(SECOND, SECOND_ASK, { rev: 3, answer: taken() });
      const applied = (): Promise<void> => session.changed(change({ items: [POLL], snapshots: [answered()], holds: [{ hold_id: H, device_id: DEVICE, op: "answer", target: POLL,
        targets: null, state: "applied", due_at: "2026-11-07T22:20:08.000Z", reason: null }] }));
      const m = await onTheForm(FIRST, POLL_ASK, true);
      f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
      await m.tapOption("1");
      await clock.advance(3000);
      await applied();
      // Another session's question arrives: a row, and the pane stays clear, waiting for the form still.
      await session.changed(page([answered(), dialog()]));
      await settle(); m.refresh();
      await clock.advance(10 * SETTLE_MS);
      m.refresh();
      expect([m.view.get().id, m.view.get().closedOut, m.view.get().awaits, session.stream.orderedIds]).toEqual([null, true, true, [PERMISSION]]);
      // The form's next question takes it, though another row stands in the list.
      f.on("GET", wholeOf(POLL), served(second(), "C"));
      await session.changed(page([second(), dialog()]));
      await settle(); m.refresh();
      expect([m.view.get().id, m.view.get().screen?.content.question, m.view.get().awaits]).toEqual([POLL, SECOND_ASK, false]);
      m.close(); await settle();

      // Again, and this time he moves himself before the next question comes: to the row that arrived.
      const moved = await onTheForm(FIRST, POLL_ASK, true);
      f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
      await moved.tapOption("1");
      await clock.advance(3000);
      await applied();
      await session.changed(page([answered(), dialog()]));
      await settle(); moved.refresh();
      moved.previous();
      expect([moved.view.get().id, moved.view.get().awaits]).toEqual([PERMISSION, false]);
      await session.changed(page([second(), dialog()]));
      await settle(); moved.refresh();
      expect([moved.view.get().id, session.stream.orderedIds]).toEqual([PERMISSION, [POLL, PERMISSION]]);
      moved.close(); await settle();
    });

    // The re-review of that wait, 1. A Positron form's next question takes the pane withheld, under the line of its read, and its answers come with its
    // text: they are the buttons that come by themselves, and they wait the rest time from their own coming, though the taking was longer ago than that.
    // Until then the rest time was counted from the taking alone, and a read of 300 ms or more left them live 300 ms after they were drawn.
    it("aWithheldNextQuestionsAnswersWaitTheRestTimeFromTheirOwnComing", async () => {
      const m = await onTheForm(FIRST, POLL_ASK, true);
      session.setVisible(true);
      f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
      await m.tapOption("1");
      const next = step(SECOND, SECOND_ASK, { positron: true, answer: answer(String(sentBody().answer_id), { state: "sent", code: "chosen", text: CHOSEN }) });
      await clock.advance(3000);
      const read = gate(f, "GET", wholeOf(POLL), served(next, "C"));
      await session.changed(change({ items: [POLL], snapshots: [withheldForm(next)], holds: [{ hold_id: H, device_id: DEVICE, op: "answer", target: POLL, targets: null,
        state: "applied", due_at: "2026-11-07T22:20:08.000Z", reason: null }] }));
      m.refresh();
      expect([m.view.get().id, m.view.get().screen!.bar.type, m.view.get().shown]).toEqual([POLL, "loading", null]);
      // The read takes longer than the rest time.
      await clock.advance(REST_MS + 200);
      expect(m.view.get().screen!.bar.type).toBe("loading");
      read.open();
      await settle(); m.refresh();
      expect([m.view.get().screen!.bar.type, m.view.get().screen!.content.question, m.view.get().waits, await m.tapOption("1"), posts().filter((r) => r.path === ANSWER).length])
        .toEqual(["options", SECOND_ASK, true, null, 1]);
      await clock.advance(SETTLE_MS);
      expect([m.view.get().waits, await m.tapOption("1"), await m.key({ type: "choose", index: 0 }), posts().filter((r) => r.path === ANSWER).length]).toEqual([true, null, null, 1]);
      await clock.advance(REST_MS - SETTLE_MS - 1);
      expect(m.view.get().waits).toBe(true);
      await clock.advance(1);
      expect(m.view.get().waits).toBe(false);
      m.close(); await settle();
    });

    // The re-review, 2. A review whose text has not come is a row like any until the session has read it: whether it has Submit answers alone, which the
    // session then submits and no screen draws, is not known yet. The wait takes no pane for it, where it took it and the review stood there for the
    // moment before the session submitted it; it goes on, and ends with its time.
    it("aWithheldReviewTakesNoClearedPane", async () => {
      const m = await onTheForm(FIRST, POLL_ASK, true);
      f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
      await m.tapOption("1");
      const review = step(REVIEW, REVIEW_ASK, { positron: true, options: SUBMIT, answer: answer(String(sentBody().answer_id), { state: "sent", code: "chosen", text: CHOSEN }) });
      await clock.advance(3000);
      await session.changed(change({ items: [POLL], snapshots: [withheldForm(review)], holds: [{ hold_id: H, device_id: DEVICE, op: "answer", target: POLL, targets: null,
        state: "applied", due_at: "2026-11-07T22:20:08.000Z", reason: null }] }));
      await settle(); m.refresh();
      // The page is not shown, so the session reads no Positron text and submits nothing: the review is a row, withheld, and the pane waits on.
      expect([session.stream.orderedIds, session.stored(POLL)?.withheld, m.view.get().id, m.view.get().awaits, posts().length]).toEqual([[POLL], true, null, true, 1]);
      await clock.advance(13_000);
      expect([m.view.get().id, m.view.get().closedOut, m.view.get().awaits]).toEqual([null, true, false]);
      m.close(); await settle();
    });

    // The re-review, 3 and 5. The wait's timer is the model's own to clear: as the wait ends, by the next question's coming, and as the screen goes, when
    // the model lets go of every copy and version it held too, so that no timer keeps a screen that has gone and nothing of a question outlives it. And
    // the wait's time is asked before the taking: on a page that was frozen and is heard again, the stream before the timer, a question served long
    // after his press takes no pane.
    it("theWaitsTimerGoesWithTheWaitAndWithTheScreenAndALateQuestionTakesNoPaneOnAPageHeardAgain", async () => {
      // The model's timers that have neither run nor been cleared, each by how long it was set for.
      const timers = new Map<unknown, number>();
      const watchTimers = (): void => {
        const { setTimeout, clearTimeout } = deps;
        deps.setTimeout = (fn, ms) => {
          const id = setTimeout(() => { timers.delete(id); fn(); }, ms);
          timers.set(id, ms);
          return id;
        };
        deps.clearTimeout = (id) => { timers.delete(id); clearTimeout(id); };
      };
      const taken = (): Item => step(SECOND, SECOND_ASK, { answer: answer(String(sentBody().answer_id), { state: "sent", code: "chosen", text: CHOSEN }) });
      const m = await onTheForm(FIRST, POLL_ASK, true);
      watchTimers();
      f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
      await m.tapOption("1");
      expect([m.view.get().awaits, [...timers.values()].includes(15_100)]).toEqual([true, true]);
      // The next question comes: the wait is over, and its timer is cleared.
      await clock.advance(3000);
      await settled(m, taken(), "C");
      expect([m.view.get().id, [...timers.values()].includes(15_100)]).toEqual([POLL, false]);
      m.close(); await settle();

      // The screen goes while the pane waits, as in one pane at every such press: no timer of the model's is left, and it holds no copy and no version.
      timers.clear();
      const gone = await onTheForm(FIRST, POLL_ASK, true);
      watchTimers();
      f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
      await gone.tapOption("1");
      expect([gone.view.get().awaits, [...timers.values()].includes(15_100)]).toEqual([true, true]);
      const kept = vi.spyOn(ItemCopies.prototype, "keepOnly");
      try {
        gone.close();
        expect([timers.size, kept.mock.calls.at(-1)]).toEqual([0, [[]]]);
      } finally {
        kept.mockRestore();
      }
      await settle();

      // A page frozen for 16 s: its clock has gone on and no timer of its has run. The stream is heard first, and brings the next question.
      timers.clear();
      const frozen = await onTheForm(FIRST, POLL_ASK, true);
      f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
      await frozen.tapOption("1");
      expect(frozen.view.get().awaits).toBe(true);
      const now = deps.now;
      deps.now = () => now() + 16_000;
      await settled(frozen, taken(), "C");
      expect([frozen.view.get().id, frozen.view.get().closedOut, frozen.view.get().awaits, session.stream.orderedIds]).toEqual([null, true, false, [POLL]]);
      frozen.close(); await settle();
    });

    // The lead's decision of 2026-12-14 on the re-review, 6. After a form's last question comes its review, which the session submits for him where it has
    // Submit answers alone: a wait there would keep the pane blank and the fleet's summary late for nothing. So his answer to the last question of a
    // lone form sets no wait, and a review that is a row, with another button beside its Submit, takes no pane: it costs him one press on its row.
    it("theLastQuestionOfALoneFormSetsNoWaitAndAReviewThatIsARowTakesNoPane", async () => {
      const m = await onTheForm(SECOND, SECOND_ASK, true);
      f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
      await m.tapOption("1");
      expect([m.view.get().id, m.view.get().closedOut, m.view.get().unasked, m.view.get().awaits]).toEqual([null, true, false, false]);
      const cancel: ItemOption = { key: "2", label: "Cancel", description: null, recommended: false, enabled: true, disabled_reason: null };
      const review = step(REVIEW, REVIEW_ASK, { options: [...SUBMIT, cancel], answer: answer(String(sentBody().answer_id), { state: "sent", code: "chosen", text: CHOSEN }) });
      await clock.advance(3000);
      await settled(m, review, "C");
      await clock.advance(REST_MS);
      m.refresh();
      expect([m.view.get().id, m.view.get().awaits, session.stream.orderedIds, session.stream.submits]).toEqual([null, false, [POLL], []]);
      m.close(); await settle();
    });

    // The wait has an end where no next question comes: 15 s after his press the pane waits no more, the page has it again (the fleet's summary beside
    // an empty list), and a question served later is a row that takes no pane. In one pane the screen gave way to the list at his press and its model
    // went with it: nothing navigates by itself when the next question comes there.
    it("theClearedPaneWaitsFifteenSecondsAndInOnePaneTheScreenThatGaveWayIsMovedByNothing", async () => {
      const m = await onTheForm(FIRST, POLL_ASK, true);
      f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
      await m.tapOption("1");
      await clock.advance(14_000);
      m.refresh();
      expect([m.view.get().id, m.view.get().awaits]).toEqual([null, true]);
      await clock.advance(1_200);
      expect([m.view.get().id, m.view.get().closedOut, m.view.get().awaits]).toEqual([null, true, false]);
      await settled(m, step(SECOND, SECOND_ASK, { answer: answer(String(sentBody().answer_id), { state: "sent", code: "chosen", text: CHOSEN }) }), "C");
      await clock.advance(10 * SETTLE_MS);
      m.refresh();
      expect([m.view.get().id, m.view.get().awaits, session.stream.orderedIds]).toEqual([null, false, [POLL]]);
      m.close(); await settle();

      // One pane: the view says that the pass ended at his act, in the turn of his press, by which the screen gives way to the list (`closedOut`, and
      // `unasked` false); the screen then goes, and closes its model. The next question arrives as a row, and the model that went is moved by nothing.
      const phone = await onTheForm(FIRST, POLL_ASK, true);
      f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
      await phone.tapOption("1");
      expect([phone.view.get().id, phone.view.get().closedOut, phone.view.get().unasked]).toEqual([null, true, false]);
      phone.close();
      const gone = phone.view.get();
      await clock.advance(3000);
      await settled(phone, step(SECOND, SECOND_ASK, { answer: answer(String(sentBody().answer_id), { state: "sent", code: "chosen", text: CHOSEN }) }), "C");
      await clock.advance(REST_MS);
      expect([phone.view.get() === gone, phone.view.get().id, session.stream.orderedIds]).toEqual([true, null, [POLL]]);
      await settle();
    });

    // What 2026-12-03 added: "I never want to see an Inbox entry whose only button is "Submit answers"" (3aa75d6e): a review with that one option is no
    // row, and the session submits it. Until J223 the step's screen ended its pass once the session had the review, and stood clear over the rows left.
    // Now a pane stands clear only over an Inbox with no row: the form alone, whose last question's tap ends the pass at the press; the session submits
    // the review, and a review that comes back, its submit undone, is a row that takes no pane by itself.
    it("theLastQuestionOfTheOneRowEndsThePassAndTheSessionsSubmitBringsNothingToThePane", async () => {
      const m = await onTheForm(SECOND, SECOND_ASK, true);
      // The page is shown: of his devices the one he is at submits the review.
      session.setVisible(true);
      f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
      expect(await m.tapOption("1")).toEqual({ type: "held", holdId: H });
      expect([m.view.get().id, m.view.get().closedOut, m.view.get().unasked, posts().length]).toEqual([null, true, false, 1]);
      const chosen = answer(String(sentBody().answer_id), { state: "sent", code: "chosen", text: CHOSEN }), stepsDigest = sentBody().display_digest;
      f.on("POST", ANSWER, { status: 202, json: { ...ACCEPTED, hold_id: G, due_at: "2026-11-07T22:20:11.000Z" } });
      await clock.advance(3000);
      await settled(m, step(REVIEW, REVIEW_ASK, { answer: chosen, options: SUBMIT }), "THE ANSWERS");
      m.refresh(); await settle();
      // The review is no row, the session has answered it by its one key under the review's own digest, and the pane is clear over an Inbox that lists nothing.
      expect([session.stream.orderedIds, posts().length, sentBody().choice, sentBody().display_digest === stepsDigest]).toEqual([[], 2, "1", false]);
      expect([m.view.get().id, m.view.get().screen, m.view.get().kept, m.view.get().closedOut]).toEqual([null, null, null, true]);
      // His Undo of that submit: the review is a row from now, with its button, and comes into no pane by itself.
      f.on("DELETE", "/v1/holds/" + G, { status: 200, json: { hold_id: G, state: "cancelled", op: "answer", target: POLL } });
      expect(await m.undo()).toEqual({ type: "undone" });
      await session.changed(page([step(REVIEW, REVIEW_ASK, { rev: 5, options: SUBMIT, answer: answer(String(sentBody().answer_id), { state: "cancelled", code: null, text: null }) })]));
      await settle(); m.refresh();
      await clock.advance(SETTLE_MS);
      m.refresh();
      expect([m.view.get().id, session.stream.orderedIds, session.stream.submits]).toEqual([null, [POLL], []]);
      m.close(); await settle();
    });

    // Until J223 a step whose next one did not come at all stood 15 s on its screen. Now no time of hera's is waited for: the list's top row shows at the
    // press, and 15 s on, with no next step served, nothing has moved.
    it("aStepWaitsForNoNextOneAndNothingMovesWhenNoneComes", async () => {
      const m = await onTheForm(FIRST, POLL_ASK);
      f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
      expect(await m.tapOption("1")).toEqual({ type: "held", holdId: H });
      expect([m.view.get().id, session.stream.orderedIds.includes(POLL)]).toEqual([PERMISSION, false]);
      await clock.advance(15_200);
      m.refresh(); await settle();
      expect([m.view.get().id, m.view.get().closedOut, m.view.get().waits, session.stream.orderedIds]).toEqual([PERMISSION, false, false, [PERMISSION, NOTICE]]);
      m.close(); await settle();
    });
  });

  // J104: hera's refusal of an answer he went on from brings the screen back to nothing. The strip says why, the item is in the
  // stream again, and when he comes back to it himself it is read again, and its bar says that it changed (S6.8).
  it("after409ItemChangedThePassStaysWhereItWentAndTheItemReadsChangedWhenHeComesBack", async () => {
    const m = await opened(POLL);
    expect(readsOf(POLL)).toBe(1);
    f.on("POST", ANSWER, { status: 409, json: refusal("item_changed", "Item changed: look again.") });
    f.on("GET", wholeOf(POLL), whole("c17-poll", "THE POLL'S CONTEXT", { rev: 2, ask: "Write both migrations now?", display_digest: "1".repeat(64) }));
    expect(await m.tapOption("1")).toEqual({ type: "refused", line: "Item changed: look again." });
    await settle();
    // He is on the item that followed, and stays there: the refusal is the strip's to say, and the item is a row of the list again.
    const strip = session.flow.strip.get();
    expect([m.view.get().id, strip?.text, session.stream.orderedIds]).toEqual([PERMISSION, "Not sent \u00B7 File (2) only \u00B7 ares-pipeline \u00B7 Item changed: look again.", [POLL, PERMISSION, NOTICE]]);
    // And it names the item he went on from, with the control that opens it again, for no set time: he reads another item by now.
    expect([strip?.tone, strip?.opens, strip?.untilMs, strip?.undoable]).toEqual(["danger", POLL, null, false]);
    await clock.advance(10 * SETTLE_MS);
    expect(m.view.get().id).toBe(PERMISSION);
    // His own way back to it: the whole read goes again, and the item shows the question he read under the bar that says it changed.
    m.previous();
    await settle();
    const v = m.view.get();
    expect(readsOf(POLL)).toBe(2);
    expect([v.id, v.screen!.bar.type, v.screen!.content.question, v.shown!.item.ask]).toEqual([POLL, "changed", POLL_ASK, POLL_ASK]);
    m.takeNewVersion();
    expect([m.view.get().screen!.content.question, m.view.get().screen!.bar.type, m.view.get().shown!.item.ask]).toEqual(["Write both migrations now?", "options", "Write both migrations now?"]);
  });

  it("anItemResolvedWhileReadKeepsItsTextUnderItsReason", async () => {
    const m = new ItemScreenModel(session, POLL, deps); m.refresh(); await settle();
    const reason = { code: "answered_in_pane", text: "Answered in the pane: 2", at: "2026-11-07T22:20:06.000Z" };
    // hera's every change of an item raises its `rev` (C1.1), and the whole read then brings that version, its context with it.
    f.on("GET", wholeOf(POLL), whole("c17-poll", "THE POLL'S CONTEXT", { rev: 2, stream: null, state: "answered", reason }));
    await session.changed(changeWith(item("c17-poll", { context: null, rev: 2, stream: null, state: "answered", reason }))); m.refresh();
    expect(m.view.get().screen!.bar).toEqual({ type: "resolved", line: "Answered in the pane: 2" });
    await settle();
    const v = m.view.get();
    expect([v.id, v.position, v.screen!.bar, v.screen!.content.question, v.screen!.content.context]).toEqual([POLL, null,
      { type: "resolved", line: "Answered in the pane: 2" }, POLL_ASK, "THE POLL'S CONTEXT"]);
    m.next();
    expect(m.view.get().id).toBe(PERMISSION);                                         // the next item of the pass
  });

  // J104: "Undo brings him back to that item with its options live", once they have stood their settle time.
  it("anUndoBringsThePassBackToTheItem", async () => {
    const m = await opened(POLL);
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    await m.tapOption("1");
    expect([m.view.get().id, session.stream.orderedIds]).toEqual([PERMISSION, [PERMISSION, NOTICE]]);
    f.on("DELETE", "/v1/holds/" + H, { status: 200, json: { hold_id: H, state: "cancelled", op: "answer", target: POLL } });
    expect(await m.undo()).toEqual({ type: "undone" });
    expect(session.stream.orderedIds).toEqual([POLL, PERMISSION, NOTICE]);            // the stream has the item again
    expect([m.view.get().id, m.view.get().position, m.view.get().screen!.bar.type, m.view.get().waits, m.view.get().kept]).toEqual([POLL, "1 of 3", "options", true, null]);
    await clock.advance(SETTLE_MS);
    expect((await m.tapOption("2"))!.type).toBe("held");
  });

  // J104 and J91 (the coordinator's ruling of 2026-12-02): "the pane he is reading must not be taken from him by an Undo pressed
  // for a different item: the row comes back into the list where it stood, the pane stays on what it shows."
  it("anAnswerFromAnotherItemsRowMovesNothingAndNeitherDoesItsUndo", async () => {
    const m = await opened(PERMISSION);
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    // The poll is answered from its row in the list beside the item.
    expect((await session.flow.answer(fromItsRow(POLL), "1", null, "swipe")).type).toBe("held");
    m.refresh();
    expect([m.view.get().id, m.view.get().waits, session.flow.strip.get()?.target]).toEqual([PERMISSION, false, POLL]);
    f.on("DELETE", "/v1/holds/" + H, { status: 200, json: { hold_id: H, state: "cancelled", op: "answer", target: POLL } });
    expect(await m.undo()).toEqual({ type: "undone" });
    // The poll is in the stream again, and the screen is where he was.
    expect([m.view.get().id, session.stream.orderedIds]).toEqual([PERMISSION, [POLL, PERMISSION, NOTICE]]);
    await clock.advance(10 * SETTLE_MS);
    m.refresh();
    expect([m.view.get().id, m.view.get().waits]).toEqual([PERMISSION, false]);
    m.close(); await settle();
  });

  // J104: "An answer from a row of the list changes nothing in the pane unless the pane shows that very item; then the pane
  // advances the same way."
  it("anAnswerFromTheItemsRowTakesTheScreenOnAndItsUndoBringsItBack", async () => {
    const m = await opened(POLL);
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    expect((await session.flow.answer(fromItsRow(POLL), "1", null, "swipe")).type).toBe("held");
    m.refresh();
    expect([m.view.get().id, m.view.get().waits, m.view.get().closedOut]).toEqual([PERMISSION, true, false]);
    f.on("DELETE", "/v1/holds/" + H, { status: 200, json: { hold_id: H, state: "cancelled", op: "answer", target: POLL } });
    expect(await m.undo()).toEqual({ type: "undone" });
    expect([m.view.get().id, m.view.get().screen!.bar.type]).toEqual([POLL, "options"]);
    // An item opened while a write of the device's is out to it is not gone on from by itself.
    await clock.advance(SETTLE_MS);
    void session.flow.answer(fromItsRow(POLL), "1", null, "swipe");
    const late = new ItemScreenModel(session, POLL, deps);
    late.refresh();
    await settle();
    late.refresh();
    expect(late.view.get().id).toBe(POLL);
    late.close(); m.close(); await settle();
  });

  // The same write from the row of an item in the middle of the list: the pane goes to the list's top row, as after an answer made on the item's own
  // screen (J223), and not to the row under the item. A pass it ends, with no row left, ended by no press of his on this screen (`unasked`).
  it("anAnswerFromTheRowOfTheItemShownTakesThePaneToTheListsTopRow", async () => {
    // The list stands the notice, the poll, the dialog.
    session.listed = [NOTICE, POLL, PERMISSION];
    const m = await opened(POLL);
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    expect((await session.flow.answer(fromItsRow(POLL), "1", null, "swipe")).type).toBe("held");
    m.refresh();
    expect([m.view.get().id, m.view.get().waits, m.view.get().closedOut]).toEqual([NOTICE, true, false]);
    m.close(); await settle();
    await synced([item("c17-poll", { context: null })]);
    const alone = await opened(POLL);
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    expect((await session.flow.answer(fromItsRow(POLL), "1", null, "swipe")).type).toBe("held");
    alone.refresh();
    expect([alone.view.get().id, alone.view.get().closedOut, alone.view.get().unasked]).toEqual([null, true, true]);
    alone.close(); await settle();
  });

  // The review of J223's change, F3. J on the list's top row, every row set aside, began the pass again at that very row: a press that moved nothing,
  // though two rows were left. The pass that starts again goes on from the item shown, as a new pass does, so J comes round the list for good, and
  // each J that moved leaves its record.
  it("jOnTheTopRowWithEveryRowSetAsideGoesOnToTheRowUnderIt", async () => {
    const m = await opened(PERMISSION);
    m.skip(); m.skip();
    expect([m.view.get().id, m.view.get().position]).toEqual([POLL, "1 of 3"]);
    m.skip();
    expect([m.view.get().id, m.view.get().closedOut, m.view.get().ended]).toEqual([PERMISSION, false, false]);
    m.skip(); m.skip();
    expect(m.view.get().id).toBe(POLL);
    m.skip();
    expect(m.view.get().id).toBe(PERMISSION);
    m.close(); await settle();
    expect((await session.timing.records(0)).map((record) => [record.item_id, record.outcome])).toEqual([[PERMISSION, "skipped"], [NOTICE, "skipped"], [POLL, "skipped"],
      [PERMISSION, "skipped"], [NOTICE, "skipped"], [POLL, "skipped"], [PERMISSION, "left"]]);
  });

  // J223 (2026-12-14): "the top item in the inbox should always be made visible the moment a question is answered on the right
  // side." From J104 until that day an answer showed the item under the one he answered in the list's order as shown, and after
  // the last the first that was left; this case stated that. Now each act that closes an item shows the list's top row; with none
  // left, the Inbox's empty state in the pane on desktop, and the list on the phone, as J104 had it.
  it("thePassGoesToTheListsTopRowAfterEachActAndEndsAtHisActWhenNoneIsLeft", async () => {
    // The list beside the item stands in an order of its own: the notice, the poll, the dialog.
    session.listed = [NOTICE, POLL, PERMISSION];
    const m = await opened(POLL);
    expect(m.view.get().position).toBe("2 of 3");
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    f.on("POST", wholeOf(PERMISSION) + "/answer", { status: 202, json: { ...ACCEPTED, target: PERMISSION } });
    f.on("POST", wholeOf(NOTICE) + "/read", { status: 202, json: { ...ACCEPTED, op: "read", target: NOTICE } });
    await m.tapOption("1");
    // An answer made on a row in the middle: the list's top row shows, the notice, and not the dialog under the poll; it was read whole ahead of time.
    expect([m.view.get().id, m.view.get().closedOut, m.view.get().screen!.content.context]).toEqual([NOTICE, false, "THE NOTICE'S CONTEXT"]);
    await clock.advance(SETTLE_MS);
    await m.markRead(false);
    // The top row of what is left.
    expect([m.view.get().id, m.view.get().closedOut]).toEqual([PERMISSION, false]);
    await clock.advance(SETTLE_MS);
    await m.tapOption("1");
    // None is left: the pass ended, at his act, in the turn of his press: the list that comes is one his press brought (`unasked` false).
    expect([m.view.get().id, m.view.get().closedOut, m.view.get().unasked, m.view.get().screen]).toEqual([null, true, false, null]);
    m.close(); await settle();
  });

  // J223: an item he set aside with J is passed over, and the first row from the top that he has not set aside shows; and where
  // every row left has been set aside, the pass starts again at his act and the top row shows: no pane is clear while a row is left.
  it("aRowSetAsideIsPassedOverAndThePassStartsAgainAtTheTopWhenEveryRowLeftIsSetAside", async () => {
    const m = await opened(POLL);
    f.on("POST", wholeOf(PERMISSION) + "/answer", { status: 202, json: { ...ACCEPTED, target: PERMISSION } });
    f.on("POST", wholeOf(NOTICE) + "/read", { status: 202, json: { ...ACCEPTED, op: "read", target: NOTICE } });
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    // J on the top row sets it aside, and the row under it shows.
    m.skip();
    expect(m.view.get().id).toBe(PERMISSION);
    await clock.advance(SETTLE_MS);
    // His answer there: the top row is set aside, so the first row he has not set aside shows, the notice.
    await m.tapOption("1");
    expect([m.view.get().id, m.view.get().closedOut]).toEqual([NOTICE, false]);
    await clock.advance(SETTLE_MS);
    // Mark read: the one row left is the one he set aside. The pass starts again, and it shows, his to answer.
    await m.markRead(false);
    expect([m.view.get().id, m.view.get().closedOut, m.view.get().ended, m.view.get().screen!.bar.type, session.stream.orderedIds]).toEqual([POLL, false, false, "options", [POLL]]);
    await clock.advance(SETTLE_MS);
    // No row left: the pane is clear, and in one pane the screen gives way to the list (`closedOut`).
    await m.tapOption("1");
    expect([m.view.get().id, m.view.get().closedOut, m.view.get().unasked, session.stream.orderedIds]).toEqual([null, true, false, []]);
    m.close(); await settle();
  });

  // Until J223 a pass that J took through its last row ended, by no act that closed an item, and the pane stood clear over every row
  // he had set aside. Now the pass starts again there, from the list's top; on the one row left, J shows that row still.
  it("aPassThatJTakesThroughItsLastRowStartsAgainAtTheTop", async () => {
    const m = await opened(POLL);
    m.skip(); m.skip();
    expect(m.view.get().id).toBe(NOTICE);
    m.skip();
    expect([m.view.get().id, m.view.get().closedOut, m.view.get().ended, m.view.get().position]).toEqual([POLL, false, false, "1 of 3"]);
    // Nothing is set aside any more: J goes on down the list as on a new pass.
    m.skip();
    expect(m.view.get().id).toBe(PERMISSION);
    m.close(); await settle();
    await synced([item("c17-poll", { context: null })]);
    const alone = await opened(POLL);
    alone.skip();
    expect([alone.view.get().id, alone.view.get().ended, alone.view.get().screen!.bar.type]).toEqual([POLL, false, "options"]);
    alone.close(); await settle();
    expect((await session.timing.records(0)).map((record) => [record.item_id, record.outcome]), "a J that moved nothing left no record of a skip").toEqual([[POLL, "left"]]);
    // An answer a key armed on the one row left is let go by J, though the screen shows that row still: Return sends nothing of an item he set aside.
    await synced([item("permission-r8", { context: null })]);
    const risky = await opened(PERMISSION);
    await risky.key({ type: "yes" });
    expect(risky.view.get().armedKey).toBe("1");
    risky.skip();
    expect([risky.view.get().id, risky.view.get().armedKey, await risky.key({ type: "confirm" }), posts()]).toEqual([PERMISSION, null, null, []]);
    risky.close(); await settle();
  });

  // J104: a confirmed Drop takes the screen on as an answer does. The flow marks the question from the press, so that its row
  // leaves the list as any row he has dealt with does (J100), though hera keeps it in the stream through the Drop's hold: the
  // pass passes over it meanwhile, and its Undo brings the screen back to it.
  it("aDropGoesOnAndThePassPassesOverItsQuestionThroughItsHold", async () => {
    const STEWARD = "stq:ingest-steward:ingest-2";
    await synced([item("steward-ready", { context: null }), item("notice-stall", { context: null })]);
    f.on("GET", wholeOf(STEWARD), whole("steward-ready", "THE STEWARD'S CONTEXT"));
    const m = await opened(STEWARD);
    f.on("POST", wholeOf(STEWARD) + "/drop", { status: 202, json: { ...ACCEPTED, op: "drop", target: STEWARD } });
    expect((await m.drop())!.type).toBe("held");
    expect([m.view.get().id, session.stream.orderedIds.includes(STEWARD), [...session.local.get().sending], session.flow.strip.get()?.undoable]).toEqual([NOTICE, false, [STEWARD], true]);
    // The question has no row, and the pass does not come to it again: J on the notice, the one row left, shows the notice still (J223), and
    // leaves no record that he skipped it.
    m.skip();
    expect([m.view.get().id, m.view.get().ended]).toEqual([NOTICE, false]);
    await clock.advance(SETTLE_MS);
    m.refresh();
    expect(m.view.get().id).toBe(NOTICE);
    f.on("DELETE", "/v1/holds/" + H, { status: 200, json: { hold_id: H, state: "cancelled", op: "drop", target: STEWARD } });
    expect(await m.undo()).toEqual({ type: "undone" });
    expect([m.view.get().id, m.view.get().screen!.bar.type]).toEqual([STEWARD, "options"]);
    m.close(); await settle();
    expect((await session.timing.records(0)).map((record) => [record.item_id, record.outcome])).toEqual([[STEWARD, "left"], [NOTICE, "left"], [STEWARD, "left"]]);
  });

  // Until J223 the pass ended after J on its last item. Now it ends only once no row is left, at his act on the last of them; rows
  // that arrive afterwards take no pane by themselves, and the up chevron comes back from the end to the order's last.
  it("thePassEndsOnceNoRowIsLeftAndTheUpChevronComesBackFromTheEnd", async () => {
    await synced([item("c17-poll", { context: null })]);
    const m = await opened(POLL);
    expect([m.view.get().ended, m.view.get().position]).toEqual([false, "1 of 3"]);
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    await m.tapOption("1");
    expect([m.view.get().id, m.view.get().screen, m.view.get().ended]).toEqual([null, null, true]);
    await session.changed(page([mirrored(item("c17-poll", { context: null, rev: 2, stream: null, state: "held" })), mirrored(item("permission-r8", { context: null })),
      mirrored(item("notice-stall", { context: null }))]));
    await settle(); m.refresh();
    expect([m.view.get().id, session.stream.orderedIds]).toEqual([null, [PERMISSION, NOTICE]]);
    // The up chevron comes back from the end, to the order's last.
    m.previous();
    expect([m.view.get().id, m.view.get().ended]).toEqual([NOTICE, false]);
    m.close(); await settle();
  });

  // The up chevron has an item to show wherever one stands before the item shown, and at a pass's end on a list that holds one; on the list's
  // first item, and on an item that is no row of the list, it has none, and the view says so, so that the bar draws it as it draws the down one at
  // the end: there, and not to be pressed (the lead's word of 2026-12-04). Until then it was drawn live on the first item, where a press did nothing.
  it("theViewSaysWhetherTheUpChevronHasAnItemToShow", async () => {
    const m = new ItemScreenModel(session, POLL, deps); m.refresh(); await settle();
    expect([m.view.get().id, m.view.get().position, m.view.get().hasPrevious]).toEqual([POLL, "1 of 3", false]);
    // A press there shows nothing else, as before.
    m.previous();
    expect([m.view.get().id, m.view.get().hasPrevious]).toEqual([POLL, false]);
    m.skip();
    expect([m.view.get().id, m.view.get().position, m.view.get().hasPrevious]).toEqual([PERMISSION, "2 of 3", true]);
    m.skip();
    expect([m.view.get().id, m.view.get().hasPrevious]).toEqual([NOTICE, true]);
    m.previous(); m.previous();
    expect([m.view.get().id, m.view.get().hasPrevious]).toEqual([POLL, false]);
    // At a pass's end the chevron goes back to the order's last, where the list holds a row by then: one that arrived after his last act (J223: a pass
    // ends only with no row left).
    await synced([item("c17-poll", { context: null })]);
    const last = await opened(POLL);
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    await last.tapOption("1");
    expect([last.view.get().id, last.view.get().hasPrevious]).toEqual([null, false]);
    await session.changed(page([mirrored(item("c17-poll", { context: null, rev: 2, stream: null, state: "held" })), mirrored(item("notice-stall", { context: null }))]));
    await settle(); last.refresh();
    expect([last.view.get().id, last.view.get().hasPrevious]).toEqual([null, true]);
    last.previous();
    expect([last.view.get().id, last.view.get().hasPrevious]).toEqual([NOTICE, false]);
    last.close(); await settle();
    await synced([item("c17-poll", { context: null }), item("permission-r8", { context: null }), item("notice-stall", { context: null })]);
    // An item that has left the stream is no row of the list: there is none before it. The second item, opened by itself, and then answered at its terminal.
    const second = new ItemScreenModel(session, PERMISSION, deps); second.refresh(); await settle();
    expect([second.view.get().id, second.view.get().position, second.view.get().hasPrevious]).toEqual([PERMISSION, "2 of 3", true]);
    const reason = { code: "answered_in_pane", text: "Answered in the pane: 2", at: "2026-11-07T22:20:06.000Z" };
    f.on("GET", wholeOf(PERMISSION), whole("permission-r8", "THE DIALOG'S CONTEXT", { rev: 2, stream: null, state: "answered", reason }));
    await session.changed(changeWith(item("permission-r8", { context: null, rev: 2, stream: null, state: "answered", reason }))); second.refresh(); await settle();
    expect([second.view.get().id, second.view.get().position, second.view.get().hasPrevious]).toEqual([PERMISSION, null, false]);
  });

  // W7's Task 15 (M7; Review Focus 3): `Nothing waiting` is never read off a
  // cache that was just emptied. The item screen stands at the end of a pass
  // when a resync replaces the cache under the engine with nothing: hera is
  // heard, the order is empty, and no sync has ended on what the stream shows
  // (the session's `synced`), so the screen reads no line. Once the catch-up
  // reaches hera's head on a stream that is empty still, the line, with the
  // time of that sync.
  it("theItemScreensStreamClearWaitsForASyncToHaveEnded", async () => {
    await synced([item("c17-poll", { context: null })]);
    let lastSynced = T0;
    const m = new ItemScreenModel(session, POLL, { ...deps, lastSyncedMs: () => lastSynced }); m.refresh(); await settle();
    await clock.advance(SETTLE_MS);
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    await m.tapOption("1");
    expect([m.view.get().id, m.view.get().ended]).toEqual([null, true]);
    await session.changed(change({ resynced: true }));
    m.refresh();
    expect([session.stream.orderedIds, session.synced.get(), live, m.view.get().ended]).toEqual([[], false, true, false]);
    lastSynced = T0 + 4_000;
    await session.changed(change({ counts: decodeCounts(parseJson(JSON.stringify({ unread: 0, blocking: 0, rest: 0, badge: 0, check: 0, unreachable: {} }))),
      serverTime: formatWireTime(T0 + 4_000) }));
    m.refresh();
    expect([session.synced.get(), m.view.get().ended]).toEqual([true, true]);
    m.close();
  });

  // John's word of 2026-12-03, from his phone: "If I see an option presented to me on the screen, what I see should never ever change until
  // I've answered or moved on." An item whose bar offered its options on this screen and offers none now by no press of his here: hera reads
  // its question again, it asks another question under its id, it is answered at its terminal. The bar he saw is kept each time, `seen`: the
  // screen draws it where it stood, inert. It is kept no longer once the item offers its options again, the same or, at his own press on
  // Show new version, the new ones.
  it("theBarHeSawIsKeptSeenWhileTheItemOffersItNoLongerByNoPressOfHis", async () => {
    const m = await opened(POLL);
    const live = m.view.get().screen!.bar, poll = session.stored(POLL)!;
    expect([live.type, m.view.get().kept]).toEqual(["options", null]);
    const seen = { bar: live, armedKey: null, offlineLine: null, seen: true };
    const now = async (it: Item): Promise<[string, unknown]> => {
      await session.changed(changeWith(it));
      await settle(); m.refresh();
      return [m.view.get().screen!.bar.type, m.view.get().kept];
    };
    // hera reads the question again: the bar is its line, and the options stand.
    expect(await now({ ...poll, rev: poll.rev + 1, marks: { ...poll.marks, rereading: true } })).toEqual(["settled", seen]);
    // It asks the same after all: the options are his again, and nothing is kept.
    expect(await now({ ...poll, rev: poll.rev + 2 })).toEqual(["options", null]);
    // It asks another question under its id: the bar says that it changed, and the options he saw stand, not the new ones.
    const other = { ...poll, rev: poll.rev + 3, ask: "Another question?", display_digest: "9".repeat(64) };
    f.on("GET", wholeOf(POLL), { status: 200, json: { item: other } });
    expect(await now(other)).toEqual(["changed", seen]);
    // His own press takes the new version, and nothing is kept under it.
    m.takeNewVersion();
    expect([m.view.get().screen!.bar.type, m.view.get().screen!.content.question, m.view.get().kept]).toEqual(["options", "Another question?", null]);
    // Answered at its terminal: the line it closed on, and the options he saw last, the new version's, stand.
    const last = m.view.get().screen!.bar;
    expect(await now({ ...other, rev: poll.rev + 4, stream: null, state: "answered", reason: { code: "answered", text: "Answered at the terminal", at: "2026-11-07T22:20:06.000Z" } }))
      .toEqual(["resolved", { bar: last, armedKey: null, offlineLine: null, seen: true }]);
    m.close(); await settle();
  });

  // Review Focus 4.
  it("aPurgeTakesThePositronTextOffTheScreen", async () => {
    await synced([item("c17-positron")]);
    const text = JSON.parse(fixture("positron-text")) as { title: string; ask: string; options: ItemOption[] };
    const sample = JSON.parse(fixture("c17-positron")) as { asker: Record<string, unknown> };
    f.on("GET", wholeOf(POSITRON), whole("c17-positron", "SHARD CONTEXT WORDS", { withheld: false, ask: text.ask, options: text.options,
      asker: { ...sample.asker, title: text.title } }));
    // The page is in front: only then may it hold a Positron item's text.
    session.setVisible(true);
    const m = new ItemScreenModel(session, POSITRON, deps); m.refresh();
    expect([m.view.get().screen!.bar.type, m.view.get().shown, m.view.get().positron]).toEqual(["loading", null, true]);
    await settle();
    const v = m.view.get();
    expect([v.screen!.bar.type, v.screen!.content.question, v.screen!.content.context, v.shown!.item.ask, v.positron]).toEqual(
      ["options", "Retry the shard on gpu-7?", "SHARD CONTEXT WORDS", "Retry the shard on gpu-7?", true]);
    session.purge(); m.refresh();
    expect([m.view.get().screen!.bar.type, m.view.get().shown, m.view.get().screen!.content.question, m.view.get().screen!.content.context]).toEqual(["loading", null, null, null]);
    // Nothing of the bar he saw is kept through it, though a bar he sees is kept for any other item that ceases to offer it: its options' words are the text the purge takes.
    expect(m.view.get().kept).toBeNull();
    await session.changed(changeWith({ ...session.stored(POSITRON)!, stream: null, state: "answered", reason: { code: "answered", text: "Answered at the terminal", at: "2026-11-07T22:20:06.000Z" } }));
    m.refresh();
    expect([m.view.get().screen!.bar.type, m.view.get().kept]).toEqual(["resolved", null]);
    await settle();
    m.close();
  });
});

describe("the item screen's model: ten minutes without input, and a page shown again", () => {
  // J208 (John's choice of 2026-12-09, "Never drop it while visible": "while
  // the page is on screen, work-session rows keep their full text and
  // buttons however long you are away"). Until that day ten idle minutes
  // purged the Positron text of a page in front, and the page might hold it
  // again from his next key or press (the screens' review, N16, ruling Q23;
  // section 8). Now the item's screen keeps its text through any time
  // without input: nothing goes, nothing is asked for again, and an input
  // on a screen that waits for no text draws nothing anew.
  it("tenIdleMinutesLeaveAPositronItemsScreenItsTextAndAskForNothing", async () => {
    await synced([item("c17-positron")]);
    const text = JSON.parse(fixture("positron-text")) as { title: string; ask: string; options: ItemOption[] };
    const sample = JSON.parse(fixture("c17-positron")) as { asker: Record<string, unknown> };
    f.on("GET", wholeOf(POSITRON), whole("c17-positron", "SHARD CONTEXT WORDS", { withheld: false, ask: text.ask, options: text.options,
      asker: { ...sample.asker, title: text.title } }));
    session.setVisible(true);
    const m = await opened(POSITRON);
    expect([m.view.get().screen!.bar.type, readsOf(POSITRON)]).toEqual(["options", 1]);
    // An input on a screen that waits for no text asks for nothing, and draws nothing anew.
    const drawn = m.view.get();
    m.touched();
    expect([m.view.get() === drawn, readsOf(POSITRON)]).toEqual([true, 1]);
    // Ten minutes without input, and an hour: the session's ticks purge nothing, and the screen reads as it read.
    for (const ms of [10 * 60_000, 60 * 60_000]) {
      await clock.advance(ms);
      session.tick(clock.now()); m.refresh();
      await settle();
      expect([session.holdsText, m.view.get().screen!.bar.type, m.view.get().screen!.content.question, m.view.get().screen!.content.context, readsOf(POSITRON)], String(ms)).toEqual(
        [true, "options", "Retry the shard on gpu-7?", "SHARD CONTEXT WORDS", 1]);
    }
    // His next input is like any other: nothing more is asked for.
    session.inputNoted();
    m.touched();
    await settle();
    expect([readsOf(POSITRON), m.view.get().screen!.bar.type, m.view.get().screen!.content.question]).toEqual([1, "options", "Retry the shard on gpu-7?"]);
    m.close();
  });

  // W7's Task 34 had the purge of ten idle minutes take the whole copy of
  // every item drawn, and an idle page ask hera for none of them again
  // until his next input (the Swift pager's `mayLoad`). With no such purge
  // (J208) the copies stand: the item shown and the one its pass comes to
  // next keep what was read of them, a personal item as a Positron one, and
  // neither is read again, by a later drawing or by his input.
  it("tenIdleMinutesTakeNoWholeCopyOfTheItemShownOrOfTheItemNextInItsPass", async () => {
    session.setVisible(true);
    const m = await opened(POLL);
    await settle();
    expect([readsOf(POLL), readsOf(PERMISSION), readsOf(NOTICE), m.view.get().screen!.content.context]).toEqual(
      [1, 1, 0, "THE POLL'S CONTEXT"]);
    await clock.advance(10 * 60_000);
    session.tick(clock.now()); m.refresh();
    await settle();
    expect([session.holdsText, m.view.get().screen!.bar.type, m.view.get().screen!.content.context, readsOf(POLL), readsOf(PERMISSION)]).toEqual(
      [true, "options", "THE POLL'S CONTEXT", 1, 1]);
    // A later drawing, the minute's or a change's, and his input: nothing more is asked for.
    m.refresh(); m.touched();
    session.inputNoted();
    m.touched();
    await settle();
    expect([readsOf(POLL), readsOf(PERMISSION), readsOf(NOTICE), m.view.get().screen!.content.context]).toEqual([1, 1, 0, "THE POLL'S CONTEXT"]);
    m.close();
  });

  // The same with a Positron item shown and a personal one next in its pass.
  it("tenIdleMinutesLeaveAPositronItemShownAndTheItemNextInItsPassAsTheyWere", async () => {
    await synced([item("c17-positron"), item("c17-poll", { context: null })]);
    const text = JSON.parse(fixture("positron-text")) as { title: string; ask: string; options: ItemOption[] };
    const sample = JSON.parse(fixture("c17-positron")) as { asker: Record<string, unknown> };
    f.on("GET", wholeOf(POSITRON), whole("c17-positron", "SHARD CONTEXT WORDS", { withheld: false, ask: text.ask, options: text.options,
      asker: { ...sample.asker, title: text.title } }));
    session.setVisible(true);
    const m = await opened(POSITRON);
    await settle();
    expect([m.view.get().screen!.bar.type, readsOf(POSITRON), readsOf(POLL)]).toEqual(["options", 1, 1]);
    await clock.advance(10 * 60_000);
    session.tick(clock.now()); m.refresh();
    await settle();
    expect([m.view.get().screen!.bar.type, m.view.get().screen!.content.question, readsOf(POSITRON), readsOf(POLL)]).toEqual(["options", "Retry the shard on gpu-7?", 1, 1]);
    m.close();
  });

  // A purge leaves the rule as it was: with the page in front and hera
  // heard, a personal item whose copy a purge took is read again at once,
  // and a Positron one too, since the page may hold its text.
  it("aPurgeOfAPageInFrontReadsTheItemsDrawnAgainAtOnce", async () => {
    session.setVisible(true);
    const m = await opened(POLL);
    await settle();
    expect([readsOf(POLL), readsOf(PERMISSION)]).toEqual([1, 1]);
    session.purge(); m.refresh();
    await settle();
    expect([readsOf(POLL), readsOf(PERMISSION), m.view.get().screen!.content.context]).toEqual([2, 2, "THE POLL'S CONTEXT"]);
    m.close();
  });

  // W7's Task 53 (the whole-branch review's C21) had John's return to an
  // idle page by a push card or by Back end the idle spell before the item
  // it opened was drawn. There is no spell to end (J208): after ten minutes
  // without input a model made on another item, as a route taken makes one,
  // reads its item whole at once and draws it with its context, whether or
  // not the session was told of an input first.
  it("aModelMadeAfterTenIdleMinutesReadsItsItemWholeAtOnce", async () => {
    session.setVisible(true);
    const m = await opened(POLL);
    await settle();
    await clock.advance(10 * 60_000);
    session.tick(clock.now()); m.refresh();
    await settle();
    expect([readsOf(POLL), readsOf(PERMISSION), readsOf(NOTICE)]).toEqual([1, 1, 0]);
    m.close();
    const made = new ItemScreenModel(session, NOTICE, deps); made.refresh();
    await settle();
    expect([readsOf(NOTICE), made.view.get().id, made.view.get().screen!.content.context]).toEqual([1, NOTICE, "THE NOTICE'S CONTEXT"]);
    made.close();
  });

  // The same task (the ruling of 2026-11-27 04:19), as it stands since J208.
  // The page may hold text again when it comes to the front, and the item's
  // model hears the session's own sign of it (`shows` turning true): it
  // looks again at once, by itself, and not at its screen's next drawing, a
  // minute later at the worst. No word of the screen's is needed
  // (`touched`), and none is given here. Ten minutes without input tell it
  // nothing, since nothing turned.
  it("aPageShownAgainIsToldTheItemsModelAtOnceByTheSessionsOwnSign", async () => {
    await synced([item("c17-positron")]);
    const text = JSON.parse(fixture("positron-text")) as { title: string; ask: string; options: ItemOption[] };
    const sample = JSON.parse(fixture("c17-positron")) as { asker: Record<string, unknown> };
    f.on("GET", wholeOf(POSITRON), whole("c17-positron", "SHARD CONTEXT WORDS", { withheld: false, ask: text.ask, options: text.options,
      asker: { ...sample.asker, title: text.title } }));
    session.setVisible(true);
    const m = await opened(POSITRON);
    await settle();
    await clock.advance(10 * 60_000);
    session.tick(clock.now()); m.refresh();
    session.inputNoted();
    await settle();
    expect([session.shows.get(), readsOf(POSITRON), m.view.get().screen!.bar.type, m.view.get().screen!.content.context]).toEqual([true, 1, "options", "SHARD CONTEXT WORDS"]);
    // Hidden, which purges: the screen draws no word of the item, and asks for none while the page may hold no text.
    session.setVisible(false); m.refresh();
    await settle();
    expect([session.shows.get(), readsOf(POSITRON), m.view.get().screen!.bar.type, m.view.get().shown]).toEqual([false, 1, "loading", null]);
    // Shown again: nothing tells the model of it but the session, and the item is read whole at once.
    session.setVisible(true);
    await settle();
    expect([session.shows.get(), readsOf(POSITRON), m.view.get().screen!.bar.type, m.view.get().screen!.content.context]).toEqual([true, 2, "options", "SHARD CONTEXT WORDS"]);
    // A model whose screen has gone hears the sign no more.
    m.close();
    session.setVisible(false);
    session.setVisible(true);
    await settle();
    expect(readsOf(POSITRON)).toBe(2);
  });
});

describe("the item screen's model: this client's own", () => {
  // A read that brings nothing is not asked again by the drawing that
  // follows it: only a newer version, a purge, hera heard anew or hera's own
  // word that the item changed asks again.
  it("aReadThatBringsNothingIsAskedOnceUntilHeraIsHeardAnew", async () => {
    f.on("GET", wholeOf(POLL), { status: 404, json: refusal("unknown_item", "No such item.") });
    const m = new ItemScreenModel(session, POLL, deps); m.refresh(); await settle();
    m.refresh(); m.refresh(); await settle();
    expect([readsOf(POLL), m.view.get().screen!.content.context, m.view.get().screen!.bar.type]).toEqual([1, null, "options"]);
    // Offline nothing is read; heard again, the item is asked for once more.
    live = false; m.refresh(); await settle();
    expect(readsOf(POLL)).toBe(1);
    f.on("GET", wholeOf(POLL), whole("c17-poll", "THE POLL'S CONTEXT"));
    live = true; m.refresh(); await settle();
    expect([readsOf(POLL), m.view.get().screen!.content.context]).toEqual([2, "THE POLL'S CONTEXT"]);
  });

  // The item drawn ahead is read whole ahead of time, and a copy is let go once its item is drawn no more.
  it("theItemAheadIsReadWholeBeforeItShows", async () => {
    const m = new ItemScreenModel(session, POLL, deps); m.refresh(); await settle();
    expect([readsOf(POLL), readsOf(PERMISSION), readsOf(NOTICE)]).toEqual([1, 1, 0]);
    m.skip();
    expect(m.view.get().screen!.content.context).toBe("THE DIALOG'S CONTEXT");        // at once, with no read between
    await settle();
    expect([readsOf(PERMISSION), readsOf(NOTICE)]).toEqual([1, 1]);
  });

  // J91: nothing on screen goes and comes back by itself. A newer snapshot of the item, which carries no context, is drawn with the context of the
  // whole copy held, under the same digest, until the copy is read again; the copy read then is shown as it comes, with a context or with none.
  it("aNewerSnapshotKeepsTheContextOfTheCopyHeldUntilItsWholeReadComes", async () => {
    const m = await opened(POLL);
    const context = (): string | null => m.view.get().screen!.content.context;
    const rev = item("c17-poll").rev;
    expect([context(), readsOf(POLL)]).toEqual(["THE POLL'S CONTEXT", 1]);
    const asked = gate(f, "GET", wholeOf(POLL), whole("c17-poll", "A NEWER CONTEXT", { rev: rev + 1 }));
    await session.changed(changeWith(mirrored(item("c17-poll", { context: null, rev: rev + 1 }))));
    m.refresh();
    expect([context(), m.view.get().screen!.item.rev]).toEqual(["THE POLL'S CONTEXT", rev + 1]);
    asked.open();
    await settle();
    expect([context(), readsOf(POLL)]).toEqual(["A NEWER CONTEXT", 2]);
    // The copy read next has no context: the screen shows none.
    f.on("GET", wholeOf(POLL), { status: 200, json: { item: { ...(JSON.parse(fixture("c17-poll")) as Record<string, unknown>), context: null, rev: rev + 2 } } });
    await session.changed(changeWith(mirrored(item("c17-poll", { context: null, rev: rev + 2 }))));
    m.refresh();
    expect(context()).toBe("A NEWER CONTEXT");
    await settle();
    expect([context(), m.view.get().screen!.item.rev]).toEqual([null, rev + 2]);
  });

  // Mark read goes on as an answer does, and the pass counts the asker that still waits (S4.7, S5.7). Until J223 the notice's Next, on the last item he had
  // not set aside, ended the pass, and the notice hera refused came back to that ended pass. Now the pass starts again there, on the dialog he set aside,
  // and the refused notice is a row; a pass that ends, with no row left, takes back the item hera refuses as before.
  it("markReadGoesOnAndTheTimeLogClosesEachItemWithWhatJohnDid", async () => {
    const m = await opened(POLL);
    f.on("POST", wholeOf(POLL) + "/read", { status: 202, json: { ...ACCEPTED, op: "read" } });
    expect(await m.markRead(false)).toEqual({ type: "held", holdId: H });
    expect(sentBody()).toMatchObject({ read: true, reason: "read" });
    // The screen went on at the press (J104), to the list's top row (J223).
    expect(m.view.get().id).toBe(PERMISSION);
    m.skip();
    await clock.advance(SETTLE_MS);
    // A notice's Next marks it read and goes on at the one press. The one row left is the dialog he set aside: the pass starts again, and it shows.
    expect([m.view.get().id, m.view.get().screen!.bar.type]).toEqual([NOTICE, "notice"]);
    f.on("POST", wholeOf(NOTICE) + "/read", { status: 409, json: refusal("already_read", "Already read.") });
    m.next();
    expect([m.view.get().id, m.view.get().closedOut]).toEqual([PERMISSION, false]);
    await settle();
    expect(sentBody()).toMatchObject({ read: true, reason: "read" });
    // hera refused it: the notice is a row of the list again (J100), and the screen stays where it went. Its record says he left it.
    expect([m.view.get().id, session.stream.orderedIds]).toEqual([PERMISSION, [PERMISSION, NOTICE]]);
    // His answer to the dialog shows the top row of what is left, the notice.
    await clock.advance(SETTLE_MS);
    f.on("POST", wholeOf(PERMISSION) + "/answer", { status: 202, json: { ...ACCEPTED, target: PERMISSION } });
    expect((await m.tapOption("1"))!.type).toBe("held");
    expect(m.view.get().id).toBe(NOTICE);
    // Not a question goes on in the same way: no row is left, so the pass ends at his act. hera refuses it: the notice is in the stream again as he
    // left it, and a pass that had ended comes back to it (S5.7).
    await clock.advance(SETTLE_MS);
    const refused = m.markRead(true);
    expect([m.view.get().id, m.view.get().closedOut, m.view.get().unasked]).toEqual([null, true, false]);
    expect(await refused).toEqual({ type: "refused", line: "Already read." });
    expect([m.view.get().id, m.view.get().closedOut]).toEqual([NOTICE, false]);
    m.close();
    await settle();
    expect((await session.timing.records(0)).map((record) => [record.item_id, record.outcome, record.key, record.path])).toEqual([
      [POLL, "read", null, null], [PERMISSION, "skipped", null, null], [NOTICE, "left", null, null], [PERMISSION, "answered", "1", "screen"], [NOTICE, "left", null, null],
      [NOTICE, "left", null, null]]);
  });

  // Flag (John's J272 of 2026-12-23): on to the next item as Mark read does, and that is none of the flagged session's, whose rows have all left
  // the list at the press. Under a gateway that has no flag it is no act of the screen's, nor on the item of a session that is flagged already.
  it("flagGoesOnPastEveryItemOfThatSessionAndItsUndoBringsThePassBack", async () => {
    const poll = item("c17-poll", { context: null }), notice = item("notice-stall", { context: null, asker: poll.asker });
    await synced([poll, notice, item("permission-r8", { context: null })]);
    // The list stands the poll, the notice, the dialog.
    session.listed = [POLL, NOTICE, PERMISSION];
    const m = await opened(POLL), flags = decodeHealth(parseJson('{"session_flags":true}')), rows = session.stream.orderedIds;
    expect([await m.flag(), posts(), m.view.get().id]).toEqual([null, [], POLL]);
    await session.changed(change({ health: flags }));
    f.on("POST", wholeOf(POLL) + "/flag", { status: 202, json: { ...ACCEPTED, op: "flag" } });
    const going = m.flag();
    // In the turn of the press: past the notice, the row under it.
    expect([m.view.get().id, m.view.get().position, m.view.get().closedOut]).toEqual([PERMISSION, "1 of 1", false]);
    expect(await going).toEqual({ type: "held", holdId: H });
    expect(posts().map((one) => one.path)).toEqual([wholeOf(POLL) + "/flag"]);
    f.on("DELETE", "/v1/holds/" + H, { status: 200, json: { hold_id: H, state: "cancelled", op: "flag", target: POLL } });
    expect(await m.undo()).toEqual({ type: "undone" });
    expect([m.view.get().id, m.view.get().screen!.bar.type, session.stream.orderedIds]).toEqual([POLL, "options", rows]);
    // Its controls wait after it came back, Flag among them, as any other's; and what hera has stamped offers none.
    expect([await m.flag(), posts()]).toEqual([null, posts().slice(0, 1)]);
    await clock.advance(SETTLE_MS);
    const stamped = mirrored({ ...poll, rev: poll.rev + 1, asker: { ...poll.asker, flagged: true } });
    await session.changed(change({ items: [POLL], snapshots: [stamped] }));
    m.refresh();
    expect([await m.flag(), m.view.get().id, posts().length]).toEqual([null, POLL, 1]);
    m.close();
    await settle();
    expect((await session.timing.records(0)).map((record) => [record.item_id, record.outcome])).toEqual([[POLL, "left"], [PERMISSION, "left"], [POLL, "left"]]);
  });

  // The last row of the list was the session's: the pass ends at his act, as after his answer to the last item.
  it("aFlagThatLeavesNoRowEndsThePassAtHisAct", async () => {
    const poll = item("c17-poll", { context: null });
    await synced([poll, item("notice-stall", { context: null, asker: poll.asker })]);
    await session.changed(change({ health: decodeHealth(parseJson('{"session_flags":true}')) }));
    const m = await opened(POLL);
    f.on("POST", wholeOf(POLL) + "/flag", { status: 202, json: { ...ACCEPTED, op: "flag" } });
    const going = m.flag();
    expect([m.view.get().id, m.view.get().closedOut, m.view.get().unasked]).toEqual([null, true, false]);
    expect((await going)!.type).toBe("held");
    m.close(); await settle();
  });

  // A flag set from the list, on another row of the session whose item the pane shows, takes that item out too: the pane goes on from it, as from an
  // item answered from its own row.
  it("aFlagFromTheRowOfAnotherItemOfTheSessionTakesTheScreenOn", async () => {
    const poll = item("c17-poll", { context: null });
    await synced([poll, item("notice-stall", { context: null, asker: poll.asker }), item("permission-r8", { context: null })]);
    await session.changed(change({ health: decodeHealth(parseJson('{"session_flags":true}')) }));
    const m = await opened(NOTICE);
    f.on("POST", wholeOf(POLL) + "/flag", { status: 202, json: { ...ACCEPTED, op: "flag" } });
    expect((await session.flow.write({ type: "flag", item: session.stored(POLL)! }, null)).type).toBe("held");
    m.refresh();
    expect([m.view.get().id, session.stream.orderedIds]).toEqual([PERMISSION, [PERMISSION]]);
    m.close(); await settle();
  });

  // A pass that ended at his act leaves the pane clear, and a question that arrives afterwards is a row of the list: it does not
  // take the pane by itself, its buttons where he last pressed (a browser, 2026-12-03: beside the list the pane of an ended pass
  // showed the next arrival's options at once). The item hera refuses and gives back is the one the pass comes to (the case above).
  it("aPassThatEndedTakesNoArrivalIntoThePane", async () => {
    await synced([item("c17-poll", { context: null })]);
    const m = await opened(POLL);
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    expect(await m.tapOption("1")).toEqual({ type: "held", holdId: H });
    expect([m.view.get().id, m.view.get().closedOut, m.view.get().unasked]).toEqual([null, true, false]);
    const held = mirrored(item("c17-poll", { context: null, rev: 2, stream: null, state: "held" }));
    await session.changed(page([held, mirrored(item("permission-r8", { context: null }))]));
    await settle(); m.refresh();
    expect([session.stream.orderedIds, m.view.get().id, m.view.get().screen]).toEqual([[PERMISSION], null, null]);
    await clock.advance(10 * SETTLE_MS);
    m.refresh();
    expect(m.view.get().id).toBeNull();
    // His own move takes it, as from any pass that has ended.
    m.previous();
    expect(m.view.get().id).toBe(PERMISSION);
    m.close(); await settle();
  });

  // J104 takes the screen on at a press that the flow took. A press the flow refuses at the tap makes no write: a risky item while hera
  // is not reachable is answered when it is (C11.1's `risky_outbox`). The item is in the list still, and the screen stays on it under
  // the strip's line, where it went on to the next item and left him to find his way back (outbox.spec's aRiskyAnswerOfflineIsRefusedAtTheTap).
  it("aPressTheFlowRefusesAtTheTapLeavesTheScreenOnItsItem", async () => {
    const m = await opened(PERMISSION);
    session.connectionChanged("backoff", CONNECTION);
    live = false;
    m.refresh();
    expect(await m.tapOption("1")).toEqual({ type: "refused", line: "Offline: answer it when hera is reachable." });
    expect([m.view.get().id, posts(), session.flow.marks.get().queued.size]).toEqual([PERMISSION, [], 0]);
    // hera is heard again: the same press answers, and the screen goes on at it.
    session.connectionChanged("live", CONNECTION);
    live = true;
    m.refresh();
    f.on("POST", wholeOf(PERMISSION) + "/answer", { status: 202, json: { ...ACCEPTED, target: PERMISSION } });
    const answering = m.tapOption("1");
    expect(m.view.get().id, "the screen goes on at the press, to the list's top row (J223)").toBe(POLL);
    expect((await answering)!.type).toBe("held");
  });

  // A tap answers a risky item under its hold, with no arming (S6.7); a key not on the bar, and a bar with no options, answer nothing.
  it("aTapAnswersARiskyItemAndNothingAnswersWhatTheBarDoesNotOffer", async () => {
    // The list stands the notice, the poll, the dialog.
    session.listed = [NOTICE, POLL, PERMISSION];
    const m = await opened(PERMISSION);
    expect(await m.tapOption("2")).toBeNull();
    expect(await m.key({ type: "choose", index: 5 })).toBeNull();
    f.on("POST", wholeOf(PERMISSION) + "/answer", { status: 202, json: { ...ACCEPTED, target: PERMISSION } });
    expect((await m.tapOption("1"))!.type).toBe("held");
    expect(sentBody()).toMatchObject({ choice: "1", path: "screen" });
    // The screen went on to the list's top row (J223), the notice, whose bar offers no option.
    await clock.advance(SETTLE_MS);
    expect([m.view.get().id, m.view.get().screen!.bar.type, m.view.get().waits]).toEqual([NOTICE, "notice", false]);
    expect([await m.tapOption("1"), await m.key({ type: "yes" }), await m.more(), await m.drop()]).toEqual([null, null, null, null]);
    expect(posts()).toHaveLength(1);
  });
});

// A chat is an item: its screen stands in the item's screen's place, under
// this model and in its pass, and going on from it, by Next, Done for now
// and J, is this model's `next` (S5.7; the chat plan's Task 15 and the
// pre-flight's D8, which keeps the pass here and builds no function of the
// chat's own for it). The values are that plan's: the prose chat, the poll
// c17 and the permission d3. The stream lists what blocks first, so the
// chat, which blocks nothing, is its last: a pass begun at the chat goes on
// at the stream's top.
describe("the item screen's model: going on from a chat", () => {
  const CHAT = "chat:0a1b2c3d-1794000000", RISKY = "qna:9f3c0d1e2a4b";
  const chat = (): Item => item("prose-chat"), poll = (): Item => item("c17-poll", { context: null }), risky = (): Item => item("d3-permission", { context: null });

  // A session whose sync brought `items`, none of which hera serves whole again.
  async function passOver(items: Item[]): Promise<void> {
    await synced(items);
    for (const id of [CHAT, RISKY]) f.on("GET", wholeOf(id), { status: 404, json: refusal("unknown_item", "No such item.") });
  }

  it("fromAChatThePassGoesToTheFirstItemItWouldComeTo", async () => {
    await passOver([chat(), poll(), risky()]);
    expect(session.stream.orderedIds).toEqual([POLL, RISKY, CHAT]);
    const m = await opened(CHAT);
    expect([m.view.get().id, m.view.get().screen?.item.kind, m.view.get().position]).toEqual([CHAT, "chat", "3 of 3"]);
    m.next();
    expect(m.view.get().id).toBe("qna:2b3b5c56de32");
    m.close();

    // One with an answer on its way is passed over.
    f.on("POST", ANSWER, { hang: true });
    const answering = await opened(POLL);
    void answering.tapOption("1");
    await settle();
    expect(session.stream.orderedIds).toEqual([RISKY, CHAT]);
    const second = await opened(CHAT);
    second.next();
    expect(second.view.get().id).toBe("qna:9f3c0d1e2a4b");
    second.close();
    answering.close();

    // With the chat alone it is the one row left: its Next, which sets it aside, starts the pass again, and it shows still (J223; until then the pass
    // ended there, and the pane stood clear over the chat's row).
    await passOver([chat()]);
    const alone = await opened(CHAT);
    alone.next();
    expect([alone.view.get().id, alone.view.get().screen?.item.kind, alone.view.get().ended]).toEqual([CHAT, "chat", false]);
    alone.close();

    // A pass begins again at the top: the poll stands before the chat, and the chat goes on to it.
    await passOver([poll(), chat()]);
    expect(session.stream.orderedIds).toEqual([POLL, CHAT]);
    const last = await opened(CHAT);
    last.next();
    expect(last.view.get().id).toBe("qna:2b3b5c56de32");
    last.close();
    await settle();
  });

  // J104: "Undo brings him back to that item with its options live", whatever kind of item took its place. The pass came to a
  // chat, whose screen is its own and whose Undo is the session's (`undoInChat`), not this model's: the model hears of it all the same.
  it("anUndoPressedOnAChatThePassCameToBringsThePassBackToTheItemHeAnswered", async () => {
    await passOver([chat(), poll(), risky()]);
    // The list beside the item stands the poll, the chat, the dialog: the chat is the row under the poll.
    session.listed = [POLL, CHAT, RISKY];
    const m = await opened(POLL);
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    expect((await m.tapOption("1"))!.type).toBe("held");
    expect([m.view.get().id, m.view.get().screen?.item.kind]).toEqual([CHAT, "chat"]);
    f.on("DELETE", "/v1/holds/" + H, { status: 200, json: { hold_id: H, state: "cancelled", op: "answer", target: POLL } });
    expect(await session.undoInChat(CHAT, false)).toBe(false);
    await settle();
    m.refresh();
    expect([m.view.get().id, m.view.get().screen!.bar.type, session.stream.orderedIds]).toEqual([POLL, "options", [POLL, RISKY, CHAT]]);
    // The model that goes on from a chat by the chat's own word goes on once: a second word for the same chat moves nothing.
    m.skip();
    expect(m.view.get().id).toBe(CHAT);
    m.goOnFrom(CHAT);
    expect(m.view.get().id).toBe(RISKY);
    m.goOnFrom(CHAT);
    expect(m.view.get().id).toBe(RISKY);
    m.close();
    await settle();
  });

  // A chat's Send and next goes on once hera has answered his Send, some time after his press (the chat screen's `goOnLate`): a pass that ends there, the
  // chat its last item, ended by no press of his at that moment, and in one column the list that comes holds its rows as one that came by itself
  // (stream/stillness.ts, `cameUnasked`; the lead's ruling of 2026-12-03). His Done for now and his Next go on in the turn of his press, and that list keeps its settle time.
  it.each([true, false])("aPassThatEndsFromAChatSaysWhetherHisPressEndedIt, late %s", async (late) => {
    await passOver([chat()]);
    const m = await opened(CHAT);
    // hera holds his message, and the chat is out of the stream: the screen stands on it until it is told to go on.
    await session.changed(page([mirrored(item("prose-chat", { rev: 2, stream: null }))]));
    await settle(); m.refresh();
    expect([m.view.get().id, session.stream.orderedIds]).toEqual([CHAT, []]);
    m.goOnFrom(CHAT, late);
    expect([m.view.get().id, m.view.get().closedOut, m.view.get().unasked]).toEqual([null, true, late]);
    m.close();
    await settle();
  });
});

describe("the item screen's model: the coordinator's rulings", () => {
  // Pre-flight ruling 3 (S5, SR2). hera sent an update of the item that could
  // not be read: the session marks its snapshot, at the `rev` the whole copy
  // has, and the screen shows the marked snapshot, which takes no answer,
  // whatever copy it holds.
  it("anUpdateThatCouldNotBeReadLeavesTheItemOnScreenUnanswerableUntilOneThatCan", async () => {
    const m = await opened(POLL);
    expect([m.view.get().screen!.bar.type, m.view.get().screen!.content.context, readsOf(POLL)]).toEqual(["options", "THE POLL'S CONTEXT", 1]);
    // The change names the item, brings no snapshot of it, and says that its latest word could not be read.
    const options = m.view.get().screen!.bar;
    await session.changed(change({ items: [POLL], unread: [POLL] })); m.refresh();
    expect([session.stored(POLL)!.superseded, session.stored(POLL)!.rev]).toEqual([true, 1]);
    expect(m.view.get().screen!.bar).toEqual({ type: "needsPane", reason: "Answer at the terminal." });
    expect([m.view.get().id, m.view.get().screen!.content.question, m.view.get().shown!.item.superseded]).toEqual([POLL, POLL_ASK, true]);
    // The options he saw stand where they stood, seen and inert (John's word of 2026-12-03: nothing under his pointer changes but by his own act): the
    // bar the item has now, with its Pane and its Not a question, is the screen's to lay over its head, and no button of it comes where an option was.
    expect(m.view.get().kept).toEqual({ bar: options, armedKey: null, offlineLine: null, seen: true });
    // Nothing answers it, the wait over or not: no tap, no key, and not the flow, given the version on screen.
    await clock.advance(SETTLE_MS);
    expect(m.view.get().waits).toBe(false);
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    expect([await m.tapOption("1"), await m.key({ type: "choose", index: 0 }), await m.key({ type: "yes" }), await m.key({ type: "confirm" })]).toEqual([null, null, null, null]);
    expect(await session.flow.answer(m.view.get().shown!, "1", null, "screen")).toEqual({ type: "refused", line: "Answer at the terminal." });
    // The item is asked for again, once; hera's answer of the same `rev` is not taken for the later one.
    await settle(); m.refresh(); m.refresh(); await settle();
    expect([readsOf(POLL), m.view.get().screen!.bar.type, m.view.get().shown!.item.superseded]).toEqual([2, "needsPane", true]);
    expect(await m.tapOption("1")).toBeNull();
    expect(posts()).toEqual([]);
    // The next snapshot that can be read clears it, and its whole copy is read.
    f.on("GET", wholeOf(POLL), whole("c17-poll", "THE POLL'S CONTEXT", { rev: 2 }));
    await session.changed(changeWith(item("c17-poll", { context: null, rev: 2 }))); m.refresh(); await settle();
    const v = m.view.get();
    expect([readsOf(POLL), v.screen!.bar.type, v.screen!.content.context, v.shown!.item.superseded, v.shown!.item.rev]).toEqual([3, "options", "THE POLL'S CONTEXT", false, 2]);
    // The options have just come back in the place of the pane's line: they wait as any that have just come.
    expect([v.waits, await m.tapOption("1")]).toEqual([true, null]);
    await clock.advance(SETTLE_MS);
    expect(await m.tapOption("1")).toEqual({ type: "held", holdId: H });
    expect(posts()).toHaveLength(1);
  });

  // The read the mark asks for may bring the later version itself: a whole copy above the marked snapshot is what hera holds, and is shown.
  it("aWholeCopyAboveTheMarkedSnapshotIsShownAndAnswered", async () => {
    const m = new ItemScreenModel(session, POLL, deps); m.refresh(); await settle();
    f.on("GET", wholeOf(POLL), whole("c17-poll", "THE POLL'S LATER CONTEXT", { rev: 2 }));
    await session.changed(change({ items: [POLL], unread: [POLL] })); m.refresh();
    expect(m.view.get().screen!.bar.type).toBe("needsPane");
    await settle();
    const v = m.view.get();
    expect([session.stored(POLL)!.superseded, readsOf(POLL), v.screen!.bar.type, v.screen!.content.context, v.shown!.item.rev, v.shown!.item.superseded]).toEqual(
      [true, 2, "options", "THE POLL'S LATER CONTEXT", 2, false]);
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    await clock.advance(SETTLE_MS);
    expect(await m.key({ type: "choose", index: 1 })).toEqual({ type: "held", holdId: H });
    expect(sentBody()).toMatchObject({ choice: "2", path: "keyboard" });
  });
});

describe("the item screen's model: the fix wave's rulings", () => {
  // R1 (the review's S2). Pi's goal draft, a routine yes/no keyed 1 and 3,
  // is answered at once by a key. 2 is `Continue chatting` in the pane and no
  // option of the item: it sends nothing. 3 sends the option numbered 3.
  it("aDigitSendsTheOptionThatCarriesItsNumberAndNothingAtAGap", async () => {
    const draft = decodeItem(parseJson(webSample("pi-goal-draft")));
    await synced([{ ...draft, context: null }]);
    f.on("GET", wholeOf(draft.id), { status: 200, json: { item: JSON.parse(webSample("pi-goal-draft")) as Record<string, unknown> } });
    const m = await opened(draft.id);
    const bar = m.view.get().screen!.bar;
    expect(bar.type === "options" && !bar.armed && bar.buttons.map((b) => b.key).sort().join()).toBe("1,3");
    f.on("POST", wholeOf(draft.id) + "/answer", { status: 202, json: { ...ACCEPTED, target: draft.id } });
    expect(await m.key({ type: "choose", index: 1 })).toBeNull();
    expect([posts(), m.view.get().id]).toEqual([[], draft.id]);
    expect(await m.key({ type: "choose", index: 2 })).toEqual({ type: "held", holdId: H });
    expect(posts()).toHaveLength(1);
    expect(sentBody()).toMatchObject({ choice: "3", path: "keyboard", display_digest: draft.display_digest });
  });
});

describe("the item screen's model: the superseded mark after a resync", () => {
  // R2 (the review's S5), the mark's other way in: a resync that did not
  // bring the item leaves the session's snapshot of it marked, at the `rev`
  // of the whole copy the screen holds. The item on screen then takes no
  // answer, by a tap or by a key.
  it("anItemAResyncDidNotBringTakesNoAnswerOnScreen", async () => {
    const m = new ItemScreenModel(session, POLL, deps); m.refresh(); await settle();
    expect([m.view.get().id, m.view.get().screen!.bar.type]).toEqual([POLL, "options"]);
    const rest = [item("permission-r8", { context: null }), item("notice-stall", { context: null })];
    await session.changed(change({ resynced: true, items: rest.map((one) => one.id), snapshots: rest })); m.refresh();
    expect([session.stored(POLL)!.superseded, session.stored(POLL)!.rev]).toEqual([true, 1]);
    const v = m.view.get();
    expect([v.id, v.screen!.bar, v.shown!.item.superseded]).toEqual([POLL, { type: "needsPane", reason: "Answer at the terminal." }, true]);
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    await clock.advance(SETTLE_MS);
    expect([m.view.get().waits, await m.tapOption("1"), await m.key({ type: "choose", index: 0 }), await m.key({ type: "confirm" })]).toEqual([false, null, null, null]);
    await settle();
    expect(posts()).toEqual([]);
  });
});

describe("the item screen's model: the residual round's rulings", () => {
  // C5 (R2's residue). A whole copy above the marked snapshot was read after
  // the update that could not be read, and is shown and answered. A SECOND
  // update that cannot be read then leaves that copy behind as well: the
  // session marks the item again, and tells the screen, which lets the copy
  // go and shows the marked snapshot, on which no tap and no key answers. The
  // item is asked for whole once more, and only that read, made after the
  // mark, brings an answerable version back.
  it("anUpdateThatCannotBeReadAfterAWholeCopyClearedTheMarkLeavesNoAnswerableVersion", async () => {
    const m = new ItemScreenModel(session, POLL, deps); m.refresh(); await settle();
    f.on("GET", wholeOf(POLL), whole("c17-poll", "THE POLL'S LATER CONTEXT", { rev: 2 }));
    await session.changed(change({ items: [POLL], unread: [POLL] })); m.refresh();
    await settle();
    await clock.advance(SETTLE_MS);
    const v = m.view.get();
    expect([session.stored(POLL)!.superseded, session.stored(POLL)!.rev, readsOf(POLL), v.screen!.bar.type, v.shown!.item.rev, v.waits]).toEqual([true, 1, 2, "options", 2, false]);
    // hera now holds a third version, which cannot be read either. Its whole read stands at a gate.
    let open: () => void = () => {};
    const opened = new Promise<void>((resolve) => {
      open = resolve;
    });
    f.on("GET", wholeOf(POLL), () => opened.then(() => whole("c17-poll", "THE POLL'S LAST CONTEXT", { rev: 3 })));
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    // No refresh is asked of the model here: the session tells it of the mark.
    await session.changed(change({ items: [POLL], unread: [POLL] }));
    const marked = m.view.get();
    expect([marked.screen!.bar, marked.shown!.item.superseded, marked.shown!.item.rev]).toEqual([{ type: "needsPane", reason: "Answer at the terminal." }, true, 1]);
    await clock.advance(SETTLE_MS);
    expect([m.view.get().waits, await m.tapOption("1"), await m.key({ type: "choose", index: 0 }), await m.key({ type: "confirm" })]).toEqual([false, null, null, null]);
    expect(await session.flow.answer(m.view.get().shown!, "1", null, "screen")).toEqual({ type: "refused", line: "Answer at the terminal." });
    await settle(); m.refresh(); m.refresh(); await settle();
    expect([posts(), readsOf(POLL), m.view.get().screen!.bar.type], "asked whole again, once").toEqual([[], 3, "needsPane"]);
    // The read made after the mark decodes: its copy is the item as hera holds it.
    open();
    await settle();
    const w = m.view.get();
    expect([readsOf(POLL), w.screen!.bar.type, w.screen!.content.context, w.shown!.item.rev, w.shown!.item.superseded]).toEqual([3, "options", "THE POLL'S LAST CONTEXT", 3, false]);
    await clock.advance(SETTLE_MS);
    expect(await m.tapOption("1")).toEqual({ type: "held", holdId: H });
    expect(posts()).toHaveLength(1);
  });

  // The same rule for a read on its way: a whole read begun before the mark
  // may have been answered before hera held the version that could not be
  // read, so what it brings is not taken, whatever its `rev`, and the item
  // is asked for again.
  it("aWholeReadBegunBeforeTheMarkIsNotTakenForTheItemAfterIt", async () => {
    let open: () => void = () => {};
    const opened = new Promise<void>((resolve) => {
      open = resolve;
    });
    let asked = 0;
    f.on("GET", wholeOf(POLL), () => {
      asked += 1;
      const reply = whole("c17-poll", "CONTEXT OF READ " + String(asked), { rev: 2 });
      return asked === 1 ? opened.then(() => reply) : reply;
    });
    const m = new ItemScreenModel(session, POLL, deps); m.refresh(); await settle();
    expect(readsOf(POLL)).toBe(1);
    await session.changed(change({ items: [POLL], unread: [POLL] }));
    expect(m.view.get().screen!.bar.type).toBe("needsPane");
    open();
    await settle();
    const v = m.view.get();
    expect([readsOf(POLL), v.screen!.bar.type, v.screen!.content.context, v.shown!.item.rev]).toEqual([2, "options", "CONTEXT OF READ 2", 2]);
  });
});

describe("the item screen's model: the residual round's rulings, at a resync", () => {
  // The mark's other way in: a resync that did not bring the item marks what
  // the session holds of it, and a whole copy read before that, though above
  // the snapshot, is let go the same way. The item is on screen under the
  // marked snapshot, takes no answer, and is asked for whole again, though
  // its snapshot was marked already and its `rev` has not moved.
  it("aWholeCopyReadBeforeAResyncThatDidNotBringTheItemIsLetGo", async () => {
    const m = new ItemScreenModel(session, POLL, deps); m.refresh(); await settle();
    f.on("GET", wholeOf(POLL), whole("c17-poll", "THE POLL'S LATER CONTEXT", { rev: 2 }));
    await session.changed(change({ items: [POLL], unread: [POLL] }));
    await settle();
    expect([session.marksOf(POLL), readsOf(POLL), m.view.get().screen!.bar.type, m.view.get().shown!.item.rev]).toEqual([1, 2, "options", 2]);
    let open: () => void = () => {};
    const opened = new Promise<void>((resolve) => {
      open = resolve;
    });
    f.on("GET", wholeOf(POLL), () => opened.then(() => whole("c17-poll", "THE POLL'S LAST CONTEXT", { rev: 3 })));
    const rest = [item("permission-r8", { context: null }), item("notice-stall", { context: null })];
    await session.changed(change({ resynced: true, items: rest.map((one) => one.id), snapshots: rest })); m.refresh();
    const v = m.view.get();
    expect([session.stored(POLL)!.superseded, session.stored(POLL)!.rev, session.marksOf(POLL)]).toEqual([true, 1, 2]);
    expect([v.id, v.screen!.bar, v.shown!.item.superseded]).toEqual([POLL, { type: "needsPane", reason: "Answer at the terminal." }, true]);
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    await clock.advance(SETTLE_MS);
    expect([await m.tapOption("1"), await m.key({ type: "choose", index: 0 })]).toEqual([null, null]);
    await settle();
    expect([posts(), readsOf(POLL)]).toEqual([[], 3]);
    open();
    await settle();
    expect([m.view.get().screen!.bar.type, m.view.get().shown!.item.rev]).toEqual(["options", 3]);
  });
});

describe("the item screen's model: Chat about this", () => {
  const CHAT = wholeOf(POLL) + "/chat", POLL_CHAT = "chat:0a1b2c3d-1794000000";
  const UNCERTAIN = "Uncertain: check the session", NOT_SENT = "Not sent \u00B7 Send";
  // hera's 202 for a held Chat, under the message id the request carried, naming the session's chat.
  const taken = (request: { body: Uint8Array | null }): Scripted => ({ status: 202, json: { ...ACCEPTED, op: "chat", chat_id: POLL_CHAT,
    message_id: (JSON.parse(new TextDecoder().decode(request.body ?? new Uint8Array())) as { message_id: string }).message_id } });

  // The poll as ares-pipeline's router card serves it, whose Chat is Chat about this (via `router-chat`).
  beforeEach(async () => {
    await synced([item("c17-poll-r6", { context: null }), item("permission-r8", { context: null }), item("notice-stall", { context: null })]);
    f.on("GET", wholeOf(POLL), whole("c17-poll-r6", "THE POLL'S CONTEXT"));
  });

  it("aHeldChatNamesItsChatAndShowsNoLine", async () => {
    const m = await opened(POLL);
    f.on("POST", CHAT, taken);
    expect(await m.chatAboutThis()).toEqual({ result: { type: "held", holdId: H }, chatId: POLL_CHAT, asksCommand: false });
    expect(sentBody()).toMatchObject({ text: null, as_command: false, display_digest: "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a" });
    expect([session.line.get(), m.view.get().id]).toEqual([null, POLL]);              // the item stays: the chat is pushed over it
  });

  // The flow leaves the line of a Chat about this that was not sent to the
  // screen that asked (answerFlow.ts, `#showUnsent`): hera's refusal, and a
  // tap while hera is not heard, show on the session's passing line.
  it("aRefusedChatAboutThisSaysWhyOnTheSessionsLine", async () => {
    const m = await opened(POLL);
    f.on("POST", CHAT, { status: 409, json: refusal("already_answered", "Already answered.") });
    expect(await m.chatAboutThis()).toEqual({ result: { type: "refused", line: "Already answered." }, chatId: null, asksCommand: false });
    expect([session.line.get(), session.flow.strip.get()?.text ?? null, posts().length]).toEqual(["Already answered.", null, 1]);
    session.line.set(null);
    // Not heard: nothing is sent, and the line says so.
    session.connectionChanged("backoff", CONNECTION);
    expect((await m.chatAboutThis())!.result).toEqual({ type: "refused", line: NOT_SENT });
    expect([session.line.get(), posts().length]).toEqual([NOT_SENT, 1]);
  });

  // A line the flow's strip reads already is not said twice; one the strip
  // does not take, under a newer write's live Undo, is the session's line's.
  it("anUncertainChatAboutThisShowsOnceOnTheStripOrOnTheSessionsLine", async () => {
    const m = await opened(POLL);
    f.on("POST", CHAT, { status: 202, json: {} });
    expect((await m.chatAboutThis())!.result).toEqual({ type: "uncertain", line: UNCERTAIN });
    expect([session.flow.strip.get()?.text, session.line.get()]).toEqual([UNCERTAIN, null]);
    // Again, on a session of its own: while the chat's call is out, John answers the dialog, whose strip offers Undo.
    await synced([item("c17-poll-r6", { context: null }), item("permission-r8", { context: null })]);
    f.on("GET", wholeOf(POLL), whole("c17-poll-r6", "THE POLL'S CONTEXT"));
    const again = await opened(POLL);
    let answers: (answer: Scripted) => void = () => undefined;
    f.on("POST", CHAT, () => new Promise<Scripted>((resolve) => { answers = resolve; }));
    const asked = again.chatAboutThis();
    await settle();
    expect(posts().map((r) => r.path)).toEqual([CHAT]);
    again.skip();
    await clock.advance(SETTLE_MS);
    f.on("POST", wholeOf(PERMISSION) + "/answer", { status: 202, json: { ...ACCEPTED, target: PERMISSION } });
    expect((await again.tapOption("1"))!.type).toBe("held");
    expect([session.flow.strip.get()?.target, session.flow.strip.get()?.undoable]).toEqual([PERMISSION, true]);
    answers({ status: 202, json: {} });
    expect((await asked)!.result).toEqual({ type: "uncertain", line: UNCERTAIN });
    expect([session.flow.strip.get()?.target, session.flow.strip.get()?.undoable, session.line.get()]).toEqual([PERMISSION, true, UNCERTAIN]);
  });

  // Nothing is sent for an item whose Chat is not Chat about this, nor while the screen shows no version.
  it("noChatIsHeldWhereTheItemOffersNone", async () => {
    const m = new ItemScreenModel(session, PERMISSION, deps); m.refresh(); await settle();
    expect(await m.chatAboutThis()).toBeNull();
    await emptied(m);
    expect([m.view.get().id, await m.chatAboutThis()]).toEqual([null, null]);
    expect([posts(), session.line.get()]).toEqual([[], null]);
  });
});

// The screens' review, U8 (ruling Q16): the wait that keeps a second tap,
// meant for what was on screen a moment ago, from answering what took its
// place. It is a fact of the model, stamped by the page's clock whenever what
// can be answered changes, the screen's first item among them, and the model
// itself refuses inside it: a tap, a key, Mark read, Not a question, More and
// Chat about this send nothing until the item has stood for SETTLE_MS.
describe("the item screen's model: the wait once what can be answered has changed", () => {
  const READ = wholeOf(POLL) + "/read";

  // Hole (a): under 700 the item takes the list's place, and the second tap of a double tap on its row lands on an option.
  it("theFirstItemTakesNoAnswerUntilItHasStoodForTheSettleTime", async () => {
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    f.on("POST", READ, { status: 202, json: { ...ACCEPTED, op: "read" } });
    const m = new ItemScreenModel(session, POLL, deps); m.refresh();
    expect([m.view.get().id, m.view.get().waits]).toEqual([POLL, true]);              // from its first drawing
    const nothing = async (): Promise<unknown[]> => [await m.tapOption("1"), await m.key({ type: "choose", index: 0 }), await m.key({ type: "yes" }),
      await m.markRead(false), await m.markRead(true)];
    expect(await nothing()).toEqual([null, null, null, null, null]);                  // at +0
    await clock.advance(SETTLE_MS - 1);
    expect(m.view.get().waits).toBe(true);
    expect(await nothing()).toEqual([null, null, null, null, null]);                  // at +299
    expect([posts(), m.view.get().id]).toEqual([[], POLL]);
    // The wait ends by the model's own timer: no one asks it to look again.
    await clock.advance(1);
    expect(m.view.get().waits).toBe(false);
    expect(await m.tapOption("1")).toEqual({ type: "held", holdId: H });              // at +300
    expect(posts().map((r) => r.path)).toEqual([ANSWER]);
  });

  it("theItemThatFollowsAnAnswerTakesNoneUntilItHasStood", async () => {
    const m = await opened(POLL);
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    f.on("POST", wholeOf(PERMISSION) + "/answer", { status: 202, json: { ...ACCEPTED, target: PERMISSION } });
    expect(await m.key({ type: "choose", index: 0 })).toEqual({ type: "held", holdId: H });
    expect([m.view.get().id, m.view.get().waits]).toEqual([PERMISSION, true]);        // the dialog took the poll's place, at his press (J104)
    // The second press of the same key, and the second tap where the dialog's Yes now stands: nothing, and nothing armed.
    expect([await m.key({ type: "choose", index: 0 }), await m.key({ type: "yes" }), await m.tapOption("1"), m.view.get().armedKey]).toEqual([null, null, null, null]);
    await clock.advance(SETTLE_MS - 1);
    expect([await m.tapOption("1"), await m.key({ type: "confirm" }), m.view.get().waits]).toEqual([null, null, true]);
    expect(posts()).toHaveLength(1);
    await clock.advance(1);
    expect(m.view.get().waits).toBe(false);
    expect((await m.tapOption("1"))!.type).toBe("held");
    expect(posts().map((r) => r.path)).toEqual([ANSWER, wholeOf(PERMISSION) + "/answer"]);
  });

  // Hole (b): `Changed, show new version` is replaced in place by the new version's options.
  it("theVersionJohnTakesIsNotAnsweredUntilItHasStood", async () => {
    const m = await opened(POLL);
    await session.changed(changeWith(item("c17-poll", { context: null, rev: 2, ask: "Write both migrations now?", display_digest: "1".repeat(64) }))); m.refresh();
    expect(m.view.get().screen!.bar.type).toBe("changed");
    await clock.advance(SETTLE_MS);
    m.takeNewVersion();
    expect([m.view.get().screen!.bar.type, m.view.get().screen!.content.question, m.view.get().waits]).toEqual(["options", "Write both migrations now?", true]);
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    expect(await m.tapOption("1")).toBeNull();
    await clock.advance(SETTLE_MS - 1);
    expect([await m.tapOption("1"), await m.key({ type: "choose", index: 1 }), posts()]).toEqual([null, null, []]);
    await clock.advance(1);
    expect(await m.tapOption("1")).toEqual({ type: "held", holdId: H });
  });

  // The lead's ruling of 2026-12-05: where his pass comes to an item an answer of his to which did not go, the screen's head says so, `earlier`,
  // since in one column no row is in sight and he would wonder whether he had answered it. Read as the screen comes to the item, and held
  // while it shows it; the next screen of the item says nothing of that answer.
  it("theHeadOfAnItemWhoseAnswerDidNotGoSaysSoUntilHeLeavesItOrItsScreenGoes", async () => {
    const m = await opened(POLL);
    expect(m.view.get().earlier).toBeNull();
    f.on("POST", ANSWER, { status: 429, json: refusal("device_rate", "Too many answers: wait a moment.") });
    expect((await m.tapOption("1"))?.type).toBe("refused");
    await settle();
    expect([m.view.get().id, m.view.get().earlier, session.flow.earlierNotSent(POLL)]).toEqual([PERMISSION, null, true]);
    // His way back to it: its head says so, and goes on saying so once its row's word has gone at the opening.
    m.previous();
    await settle();
    expect([m.view.get().id, m.view.get().earlier]).toEqual([POLL, true]);
    session.flow.reopened(POLL); m.refresh();
    expect(m.view.get().earlier).toBe(true);
    // He leaves it, and comes back: nothing is said of that answer on this screen of it.
    m.skip();
    await settle();
    expect([m.view.get().id, m.view.get().earlier]).toEqual([PERMISSION, null]);
    m.previous();
    await settle();
    expect([m.view.get().id, m.view.get().earlier, session.flow.earlierNotSent(POLL)]).toEqual([POLL, null, false]);
    // A second answer that does not go is said by the next screen of the item, as the first was.
    await clock.advance(10 * SETTLE_MS);
    expect((await m.tapOption("1"))?.type).toBe("refused");
    await settle();
    expect([m.view.get().id, m.view.get().earlier]).toEqual([PERMISSION, null]);
    m.previous();
    await settle();
    expect([m.view.get().id, m.view.get().earlier]).toEqual([POLL, true]);
    // The screen goes with the line said: the model's end is his leaving too, and a new screen of the item says nothing.
    m.close();
    expect(session.flow.earlierNotSent(POLL)).toBe(false);
    const again = new ItemScreenModel(session, POLL, deps); again.refresh();
    await settle();
    expect([again.view.get().id, again.view.get().earlier]).toEqual([POLL, null]);
    again.close();
  });

  // The lead's ruling of 2026-12-05 (the browser run of that day: for some 60 ms at his return no control stood where a Positron item's option
  // had, and a press there said nothing). The view says that the item's options are away, `away`, once this screen has drawn them and they went
  // with the item's text, for as long as the text is read back; not at a first opening, where no option was his to aim at; and not once the
  // options stand again, when the wait is theirs (`waits`).
  it("aPositronItemsOptionsAreAwayWhileItsTextIsReadBackAndNotAtItsFirstOpening", async () => {
    await synced([item("c17-positron")]);
    const text = JSON.parse(fixture("positron-text")) as { title: string; ask: string; options: ItemOption[] };
    const sample = JSON.parse(fixture("c17-positron")) as { asker: Record<string, unknown> };
    let comes: (answer: Scripted) => void = () => undefined;
    f.on("GET", wholeOf(POSITRON), () => new Promise<Scripted>((resolve) => { comes = resolve; }));
    const served = whole("c17-positron", "SHARD CONTEXT WORDS", { withheld: false, ask: text.ask, options: text.options, asker: { ...sample.asker, title: text.title } });
    session.setVisible(true);
    const m = new ItemScreenModel(session, POSITRON, deps); m.refresh();
    await settle();
    expect([m.view.get().screen!.bar.type, m.view.get().away], "a first opening: nothing of it was drawn yet").toEqual(["loading", false]);
    comes(served);
    await settle();
    expect([m.view.get().screen!.bar.type, m.view.get().away]).toEqual(["options", false]);
    // The purge takes the text, and the options with it: they are away until the read that brings them back has come.
    session.purge(); m.refresh();
    await settle();
    expect([m.view.get().screen!.bar.type, m.view.get().away, m.view.get().kept, readsOf(POSITRON)]).toEqual(["loading", true, null, 2]);
    comes(served);
    await settle();
    expect([m.view.get().screen!.bar.type, m.view.get().away, m.view.get().waits]).toEqual(["options", false, true]);
    m.close();
  });

  // A loading bar that turns into options: a Positron item's text has just come.
  it("aPositronItemsOptionsWaitFromTheMomentItsTextComes", async () => {
    await synced([item("c17-positron")]);
    const text = JSON.parse(fixture("positron-text")) as { title: string; ask: string; options: ItemOption[] };
    const sample = JSON.parse(fixture("c17-positron")) as { asker: Record<string, unknown> };
    let comes: (answer: Scripted) => void = () => undefined;
    f.on("GET", wholeOf(POSITRON), () => new Promise<Scripted>((resolve) => { comes = resolve; }));
    session.setVisible(true);
    const m = new ItemScreenModel(session, POSITRON, deps); m.refresh();
    await clock.advance(SETTLE_MS);
    expect([m.view.get().screen!.bar.type, m.view.get().waits]).toEqual(["loading", false]);
    comes(whole("c17-positron", "SHARD CONTEXT WORDS", { withheld: false, ask: text.ask, options: text.options, asker: { ...sample.asker, title: text.title } }));
    await settle();
    expect([m.view.get().screen!.bar.type, m.view.get().waits]).toEqual(["options", true]);
    f.on("POST", wholeOf(POSITRON) + "/answer", { status: 202, json: { ...ACCEPTED, target: POSITRON } });
    expect([await m.tapOption("1"), posts().filter((r) => r.path.endsWith("/answer"))]).toEqual([null, []]);
    await clock.advance(SETTLE_MS);
    expect((await m.tapOption("1"))!.type).toBe("held");
    m.close();
  });

  // The stream's refreshes and the minute's, and a newer snapshot hera serves under the same digest, change nothing that can be answered: the wait is not begun anew.
  it("aDrawingThatChangesNothingAnswerableDoesNotBeginTheWaitAnew", async () => {
    const m = new ItemScreenModel(session, POLL, deps); m.refresh();
    await clock.advance(200);
    m.refresh();
    await session.changed(changeWith(item("c17-poll", { context: null, rev: 2 }))); m.refresh();
    expect(m.view.get().waits).toBe(true);
    await clock.advance(SETTLE_MS - 200);
    expect(m.view.get().waits).toBe(false);
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    expect(await m.tapOption("1")).toEqual({ type: "held", holdId: H });
  });

  // The bar's other writes wait as an answer does: a steward question's More, and Chat about this.
  it("moreAndChatAboutThisWaitAsAnAnswerDoes", async () => {
    const STEWARD = "stq:ingest-steward:ingest-2";
    await synced([item("steward-ready", { context: null }), item("c17-poll-r6", { context: null })]);
    f.on("GET", wholeOf(STEWARD), whole("steward-ready", "THE STEWARD'S CONTEXT"));
    f.on("GET", wholeOf(POLL), whole("c17-poll-r6", "THE POLL'S CONTEXT"));
    f.on("POST", wholeOf(STEWARD) + "/more", { status: 202, json: { ...ACCEPTED, op: "more", target: STEWARD } });
    const m = new ItemScreenModel(session, STEWARD, deps); m.refresh(); await settle();
    expect([m.view.get().waits, await m.more(), posts()]).toEqual([true, null, []]);
    await clock.advance(SETTLE_MS);
    expect((await m.more())!.type).toBe("held");
    expect(posts().map((r) => r.path)).toEqual([wholeOf(STEWARD) + "/more"]);
    m.close();
    const poll = new ItemScreenModel(session, POLL, deps); poll.refresh(); await settle();
    expect([await poll.chatAboutThis(), posts().length, session.line.get()]).toEqual([null, 1, null]);
    poll.close();
  });

  // A clock set back does not leave the controls waiting for as long as it
  // was set back: the wait begins anew at the first reading of the clock that
  // is behind the change, a press's or the timer's, and ends after its time.
  it("aClockSetBackBeginsTheWaitAnewAndNoLonger", async () => {
    let back = 0;
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    const m = new ItemScreenModel(session, POLL, { ...deps, now: () => clock.now() - back }); m.refresh();
    back = 10_000;
    expect(await m.tapOption("1")).toBeNull();                                        // read here: the wait begins anew
    await clock.advance(SETTLE_MS - 1);
    expect([m.view.get().waits, await m.tapOption("1"), posts()]).toEqual([true, null, []]);
    await clock.advance(1);
    expect(m.view.get().waits).toBe(false);
    expect(await m.tapOption("1")).toEqual({ type: "held", holdId: H });
    m.close();
    // With no press between, the timer's own reading begins it anew, once.
    back = 0;
    const other = new ItemScreenModel(session, PERMISSION, { ...deps, now: () => clock.now() - back }); other.refresh(); await settle();
    back = 10_000;
    await clock.advance(SETTLE_MS);
    expect(other.view.get().waits).toBe(true);
    await clock.advance(SETTLE_MS);
    expect(other.view.get().waits).toBe(false);
    other.close();
  });

  // A change that comes while the controls already wait begins the wait anew: they wait their whole time from the later one.
  it("aSecondChangeInsideTheWaitIsWaitedOutInFull", async () => {
    const m = new ItemScreenModel(session, POLL, deps); m.refresh();
    await clock.advance(200);
    m.skip();                                                                         // at +200: the dialog takes the poll's place
    expect([m.view.get().id, m.view.get().waits]).toEqual([PERMISSION, true]);
    f.on("POST", wholeOf(PERMISSION) + "/answer", { status: 202, json: { ...ACCEPTED, target: PERMISSION } });
    await clock.advance(100);                                                         // at +300: the first wait's time, not the second's
    expect([m.view.get().waits, await m.tapOption("1")]).toEqual([true, null]);
    await clock.advance(199);
    expect([m.view.get().waits, await m.tapOption("1"), posts()]).toEqual([true, null, []]);
    await clock.advance(1);                                                           // at +500
    expect(m.view.get().waits).toBe(false);
    expect((await m.tapOption("1"))!.type).toBe("held");
    m.close();
  });

  // The whole-branch review's U1, on the item's own screen, where the gap is older (the fix wave's Task 55). The sheet of every option comes
  // under the finger that pressed More options: under 700 it stands at the window's foot, over the button. So the press that opens it is asked
  // of the model, which begins the wait anew as it says what the sheet lists: every option waits for the settle time from the sheet's opening,
  // on the bar and in the sheet, and the second tap of a double tap on More options answers nothing. Inside a wait, and under a cover, the
  // press opens nothing; and a press that opens nothing begins no wait.
  it("theSheetOfEveryOptionWaitsFromItsOpening", async () => {
    const poll = item("c17-poll", { context: null });
    const options = [1, 2, 3, 4, 5, 6].map((n) => ({ ...poll.options![0]!, key: String(n), label: "Option " + String(n), recommended: false }));
    await synced([{ ...poll, options }, item("notice-stall", { context: null })]);
    f.on("GET", wholeOf(POLL), { status: 200, json: { item: { ...(JSON.parse(fixture("c17-poll")) as Record<string, unknown>), options, context: "C" } } });
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    const m = new ItemScreenModel(session, POLL, deps); m.refresh();
    await settle();
    // The item has just been drawn: the press opens nothing.
    expect([m.view.get().waits, m.moreOptions()]).toEqual([true, null]);
    await clock.advance(SETTLE_MS);
    expect(m.view.get().waits).toBe(false);
    // The press opens the sheet on every option, as the bar has them, and a tap in it at once posts nothing: the view says that the controls wait.
    const bar = m.view.get().screen!.bar;
    if (bar.type !== "options" || bar.moreSheet === null) throw new Error("no sheet of every option");
    expect([bar.buttons.map((button) => button.key), m.moreOptions() === bar.moreSheet, bar.moreSheet.map((button) => button.key)]).toEqual([
      ["1", "2", "3", "4"], true, ["1", "2", "3", "4", "5", "6"]]);
    expect([m.view.get().waits, await m.tapOption("6"), m.moreOptions(), posts()]).toEqual([true, null, null, []]);
    await clock.advance(SETTLE_MS - 1);
    expect([m.view.get().waits, await m.tapOption("6"), posts()]).toEqual([true, null, []]);
    // After the settle time the view is made anew by the model's own timer, and the same tap answers, once.
    await clock.advance(1);
    expect(m.view.get().waits).toBe(false);
    expect((await m.tapOption("6"))!.type).toBe("held");
    expect([posts().map((r) => r.path), sentBody().choice, sentBody().path]).toEqual([[ANSWER], "6", "screen"]);
    m.close();
    // Under a screen pushed over the item the press opens nothing, and begins no wait.
    const covered = await opened(POLL);
    covered.setCovered(true);
    expect([covered.moreOptions(), covered.view.get().waits]).toEqual([null, false]);
    covered.close();
    // Nor on an item whose bar has no such sheet, a notice, nor once the model's screen has gone.
    const notice = await opened(NOTICE);
    expect([notice.view.get().screen!.bar.type, notice.moreOptions(), notice.view.get().waits]).toEqual(["notice", null, false]);
    notice.close();
    expect(notice.moreOptions()).toBeNull();
  });

  // A model whose screen has gone leaves no timer.
  it("aModelThatHasGoneLeavesNoTimer", async () => {
    const before = clock.pending;
    const m = new ItemScreenModel(session, POLL, deps); m.refresh();
    expect(clock.pending).toBe(before + 1);
    m.close();
    expect(clock.pending).toBe(before);
  });
});

// The screens' review, U18: a guard that keeps a write from starting where
// it must not. A screen pushed over the item, the pane of the session that
// asks it or that session itself, covers the item: none of its controls is
// drawn, and John sees another screen. A key pressed there answers nothing,
// arms nothing and marks nothing read, and neither does any control of the
// item's: the model takes no such write while it is covered, whatever a
// screen hands it. The Undo of a write made before stays his.
// J90 (C8.21): the notice of an answer that was not delivered names the
// question it is about, and holds no word of it. The screen reads the
// question's own copy for its words: the session's snapshot where it has the
// text, else one whole read, asked once. Its two acts are unheld writes on
// the notice's own id; the screen stays on the notice afterwards, and says
// what became of the question on the session's passing line.
describe("the item screen's model: the notice of an answer that was not delivered", () => {
  const UNDELIVERED = "pipe:not-delivered:3";
  const REDELIVER = wholeOf(UNDELIVERED) + "/redeliver", REANSWER = wholeOf(UNDELIVERED) + "/reanswer";
  const notice = (): Item => item("notice-stall", { id: UNDELIVERED, context: null, notice_action: "undelivered", about: { item_id: POLL, key: "1" } });
  const gone = (): Item => item("c17-poll", { context: null, stream: null, state: "undelivered" });
  const label = (): string | null => item("c17-poll").options![0]!.label;
  const aboutOf = (m: ItemScreenModel): unknown => {
    const bar = m.view.get().screen?.bar;
    return bar?.type === "notice" ? bar.undelivered ?? null : bar?.type ?? null;
  };

  it("theQuestionsWordsAreTheSessionsOwnCopyWhereItHoldsOne", async () => {
    await synced([notice(), gone()]);
    f.on("GET", wholeOf(UNDELIVERED), whole("notice-stall", "THE NOTICE'S CONTEXT", { id: UNDELIVERED, notice_action: "undelivered", about: { item_id: POLL, key: "1" } }));
    const m = await opened(UNDELIVERED);
    expect(aboutOf(m)).toEqual({ question: POLL_ASK, key: "1", label: label() });
    expect(readsOf(POLL)).toBe(0);
  });

  it("aQuestionTheSessionDoesNotHoldIsReadWholeOnceAndItsWordsBeginTheWaitAnew", async () => {
    await synced([notice()]);
    f.on("GET", wholeOf(UNDELIVERED), whole("notice-stall", "THE NOTICE'S CONTEXT", { id: UNDELIVERED, notice_action: "undelivered", about: { item_id: POLL, key: "1" } }));
    const asked = gate(f, "GET", wholeOf(POLL), whole("c17-poll", "THE POLL'S CONTEXT", { stream: null, state: "undelivered" }));
    const m = await opened(UNDELIVERED);
    // Until the read comes the notice names its answer by the key alone, and its acts are live.
    expect([aboutOf(m), m.view.get().waits, readsOf(POLL)]).toEqual([{ question: null, key: "1", label: null }, false, 1]);
    asked.open();
    await settle();
    // The words move the acts under them: the controls wait as after any change of what can be pressed.
    expect([aboutOf(m), m.view.get().waits]).toEqual([{ question: POLL_ASK, key: "1", label: label() }, true]);
    expect(await m.redeliver("redeliver")).toBeNull();
    await clock.advance(SETTLE_MS);
    m.refresh();
    expect([m.view.get().waits, readsOf(POLL), posts().length]).toEqual([false, 1, 0]);
  });

  it("aReadThatBringsNothingLeavesTheKeyAndIsNotAskedAgain", async () => {
    await synced([notice()]);
    f.on("GET", wholeOf(UNDELIVERED), whole("notice-stall", "THE NOTICE'S CONTEXT", { id: UNDELIVERED, notice_action: "undelivered", about: { item_id: POLL, key: "1" } }));
    f.on("GET", wholeOf(POLL), { status: 404, json: refusal("not_found", "No such item.") });
    const m = await opened(UNDELIVERED);
    await settle();
    m.refresh(); m.refresh();
    expect([aboutOf(m), readsOf(POLL)]).toEqual([{ question: null, key: "1", label: null }, 1]);
  });

  // J104: an act that closes the notice takes the screen on, once hera has taken it; a refused one leaves the notice.
  it("tryAgainAndAnswerDifferentlyAreUnheldAndTheScreenGoesOnOnceHeraHasTakenOne", async () => {
    await synced([notice(), gone(), item("notice-stall", { context: null })]);
    f.on("GET", wholeOf(UNDELIVERED), whole("notice-stall", "THE NOTICE'S CONTEXT", { id: UNDELIVERED, notice_action: "undelivered", about: { item_id: POLL, key: "1" } }));
    const m = await opened(UNDELIVERED);
    const sent = gate(f, "POST", REDELIVER, { status: 200, json: { item_id: POLL, state: "delivering" } });
    f.on("POST", REANSWER, { status: 200, json: { item_id: POLL, state: "open" } });
    const first = m.redeliver("redeliver");
    // A second press while the first is on its way starts nothing, and the notice stays while hera is asked.
    expect(await m.redeliver("redeliver")).toBeNull();
    expect(await m.redeliver("reanswer")).toBeNull();
    expect(m.view.get().id).toBe(UNDELIVERED);
    sent.open();
    expect(await first).toEqual({ type: "done", itemId: POLL, state: "delivering" });
    expect([session.line.get(), posts().map((r) => r.path), session.flow.strip.get(), m.view.get().id]).toEqual(["Trying again", [REDELIVER], null, NOTICE]);
    expect(Object.keys(sentBody())).toEqual(["write_id"]);
    // The walk passes over the notice until the stream has let go of it: nothing brings the screen back to it. J on the one row left shows that row still (J223).
    m.skip();
    expect(m.view.get().id).toBe(NOTICE);
    m.close();
    const again = await opened(UNDELIVERED);
    expect(await again.redeliver("reanswer")).toEqual({ type: "done", itemId: POLL, state: "open" });
    expect([session.line.get(), again.view.get().id]).toEqual(["Open again: the question is at the end of the list", NOTICE]);
    again.close();
    // hera's refusal is said as hera wrote it, and the notice stays.
    const refused = await opened(UNDELIVERED);
    f.on("POST", REDELIVER, { status: 409, json: refusal("item_changed", "The question is no longer waiting on this answer.") });
    expect(await refused.redeliver("redeliver")).toEqual({ type: "refused", line: "The question is no longer waiting on this answer." });
    expect([session.line.get(), refused.view.get().id]).toEqual(["The question is no longer waiting on this answer.", UNDELIVERED]);
    refused.close();
    await settle();
  });

  // CC-167: a session's own question comes back by itself once the tries have ended, and its notice then goes. An act of
  // the notice made in the moment before it goes is refused by hera, the question being undelivered no more
  // (`item_changed`). Where the question stands open in the list again, its answer still the one that was not
  // delivered, the passing line says where it is, as after Answer differently, in place of hera's refusal: the
  // question came back, and nothing went wrong. The result is hera's refusal all the same.
  it("anActOfANoticeWhoseQuestionCameBackSaysWhereTheQuestionIs", async () => {
    const back = (): Item => item("c17-poll", { context: null, answer: { answer_id: "6f1e2d3c-4b5a-4987-8a6b-5c4d3e2f1a0b", by: "app", device_id: DEVICE, via: null, path: "screen",
      choice: "1", choices: null, condition: null, text: null, given_at: "2026-11-07T22:18:00.000Z", hold_id: null, due_at: null, decision: null,
      receipt: { state: "undelivered", code: "at_terminal", text: "Not delivered: answer at the terminal", at: "2026-11-07T22:19:00.000Z" } } });
    await synced([notice(), back()]);
    f.on("GET", wholeOf(UNDELIVERED), whole("notice-stall", "THE NOTICE'S CONTEXT", { id: UNDELIVERED, notice_action: "undelivered", about: { item_id: POLL, key: "1" } }));
    for (const act of ["redeliver", "reanswer"] as const) {
      const m = await opened(UNDELIVERED);
      f.on("POST", act === "redeliver" ? REDELIVER : REANSWER, { status: 409, json: refusal("item_changed", "Item changed: look again.") });
      expect(await m.redeliver(act)).toEqual({ type: "refused", line: "Item changed: look again." });
      expect([session.line.get(), m.view.get().id], act).toEqual(["Open again: the question is at the end of the list", UNDELIVERED]);
      session.line.set(null);
      m.close();
    }
    await settle();
  });

  // And the head of the question that came back says why it is back (`ItemView.notDelivered`): hera's line and what he
  // had answered, read as the screen comes to the item and held while it shows it. Once he answers it again there, the
  // words are said no more and their place is kept; a question that did not come back has no such line.
  it("theHeadOfAQuestionThatCameBackSaysWhyUntilHeAnswersItAgain", async () => {
    const back = (): Item => item("c17-poll", { context: null, answer: { answer_id: "6f1e2d3c-4b5a-4987-8a6b-5c4d3e2f1a0b", by: "app", device_id: DEVICE, via: null, path: "screen",
      choice: "1", choices: null, condition: null, text: null, given_at: "2026-11-07T22:18:00.000Z", hold_id: null, due_at: null, decision: null,
      receipt: { state: "undelivered", code: "at_terminal", text: "Not delivered: answer at the terminal", at: "2026-11-07T22:19:00.000Z" } } });
    const SAID = "Not delivered: answer at the terminal \u00B7 Your answer: 1 \u00B7 " + String(label());
    await synced([back(), item("permission-r8", { context: null })]);
    f.on("GET", wholeOf(POLL), whole("c17-poll", "THE POLL'S CONTEXT", { answer: back().answer }));
    const plain = await opened(PERMISSION);
    expect(plain.view.get().notDelivered).toBeNull();
    plain.close();
    const m = await opened(POLL);
    expect(m.view.get().notDelivered).toEqual({ said: SAID, shown: true });
    m.refresh();
    expect(m.view.get().notDelivered).toEqual({ said: SAID, shown: true });
    // He answers it again: an ordinary answer, held; the words are said no more.
    f.on("POST", ANSWER, { status: 202, json: { hold_id: H, due_at: "2026-11-07T22:20:35.000Z", op: "answer", target: POLL, answer_id: "0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b", message_id: null,
      replayed: false, receipt: { state: "held", code: null, text: "Answered 2 \u00B7 ares-pipeline \u00B7 Undo", at: null } } });
    expect((await m.tapOption("2"))?.type).toBe("held");
    await settle();
    const after = m.view.get();
    expect(after.id === POLL ? after.notDelivered : null, "on a screen that stays, the place is kept and the words unseen").toEqual(after.id === POLL ? { said: SAID, shown: false } : null);
    m.close();
    await settle();
  });

  it("noActIsTakenOnAnyOtherItemUnderACoverOrWhileTheControlsWait", async () => {
    await synced([notice(), gone(), item("notice-stall", { context: null })]);
    f.on("GET", wholeOf(UNDELIVERED), whole("notice-stall", "THE NOTICE'S CONTEXT", { id: UNDELIVERED, notice_action: "undelivered", about: { item_id: POLL, key: "1" } }));
    const waiting = new ItemScreenModel(session, UNDELIVERED, deps); waiting.refresh();
    expect([waiting.view.get().waits, await waiting.redeliver("redeliver")]).toEqual([true, null]);
    const covered = await opened(UNDELIVERED);
    covered.setCovered(true);
    expect(await covered.redeliver("reanswer")).toBeNull();
    const other = await opened(NOTICE);
    expect([aboutOf(other), await other.redeliver("redeliver")]).toEqual([null, null]);
    expect(posts()).toEqual([]);
  });
});

describe("the item screen's model: under a screen pushed over the item", () => {
  it("aCoveredItemTakesNoKeyAndNoWriteOfItsControls", async () => {
    const m = await opened(POLL);
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    f.on("POST", wholeOf(POLL) + "/read", { status: 202, json: { ...ACCEPTED, op: "read" } });
    m.setCovered(true);
    expect([await m.key({ type: "choose", index: 0 }), await m.key({ type: "yes" }), await m.key({ type: "confirm" }), await m.tapOption("1"), await m.markRead(false),
      await m.markRead(true)]).toEqual([null, null, null, null, null, null]);
    // Long after any wait has had its time, still.
    await clock.advance(10 * SETTLE_MS);
    expect([await m.key({ type: "choose", index: 1 }), await m.tapOption("2"), posts(), m.view.get().id]).toEqual([null, null, [], POLL]);
    // The screen is popped, and the item is John's to answer again.
    m.setCovered(false);
    expect(await m.key({ type: "choose", index: 0 })).toEqual({ type: "held", holdId: H });
    expect(posts().map((r) => r.path)).toEqual([ANSWER]);
    m.close();
  });

  // On a risky item a key under the cover arms nothing, so that Return, once the item is back, confirms nothing John did not arm on what he saw.
  it("aKeyUnderTheCoverArmsNothing", async () => {
    const m = await opened(PERMISSION);
    m.setCovered(true);
    expect([await m.key({ type: "yes" }), m.view.get().armedKey]).toEqual([null, null]);
    m.setCovered(false);
    expect([m.view.get().armedKey, await m.key({ type: "confirm" }), posts()]).toEqual([null, null, []]);
    expect([await m.key({ type: "yes" }), m.view.get().armedKey]).toEqual([null, "1"]);
    m.close();
  });

  // A steward question's More, and Chat about this, are the bar's writes too.
  it("moreAndChatAboutThisAreNotTakenUnderTheCover", async () => {
    const STEWARD = "stq:ingest-steward:ingest-2";
    await synced([item("steward-ready", { context: null }), item("c17-poll-r6", { context: null })]);
    f.on("GET", wholeOf(STEWARD), whole("steward-ready", "THE STEWARD'S CONTEXT"));
    f.on("GET", wholeOf(POLL), whole("c17-poll-r6", "THE POLL'S CONTEXT"));
    f.on("POST", wholeOf(STEWARD) + "/more", { status: 202, json: { ...ACCEPTED, op: "more", target: STEWARD } });
    const m = await opened(STEWARD);
    m.setCovered(true);
    expect([await m.more(), posts()]).toEqual([null, []]);
    m.setCovered(false);
    expect((await m.more())!.type).toBe("held");
    m.close();
    const poll = await opened(POLL);
    const before = posts().length;
    poll.setCovered(true);
    expect([await poll.chatAboutThis(), posts().length, session.line.get()]).toEqual([null, before, null]);
    poll.close();
  });
});

// The screens' review, N10 (ruling Q16): a sheet is its item's. It keeps the
// id of the item it opened on, and the drawing that shows another item draws
// no sheet: no frame offers More options' buttons, or Drop's confirmation,
// for an item other than the one John opened it on.
describe("a sheet stands only over the item it opened on", () => {
  it("aSheetIsNotDrawnForAnotherItemThanTheOneItOpenedOn", async () => {
    const OTHER = "qna:0123456789ab", STEWARD = "stq:ingest-steward:ingest-2";
    const poll = item("c17-poll", { context: null });
    const five = [1, 2, 3, 4, 5].map((n) => ({ ...poll.options![0]!, key: String(n), label: "Option " + String(n), recommended: false }));
    await synced([{ ...poll, options: five }, { ...poll, id: OTHER, tag: "fedcba9876543210", options: five }, item("steward-ready", { context: null }), item("notice-stall", { context: null })]);
    f.on("GET", wholeOf(POLL), { status: 404, json: refusal("unknown_item", "No such item.") });
    f.on("GET", wholeOf(OTHER), { status: 404, json: refusal("unknown_item", "No such item.") });
    f.on("GET", wholeOf(STEWARD), whole("steward-ready", "THE STEWARD'S CONTEXT"));
    const m = await opened(POLL);
    const first = m.view.get();
    expect(first.screen!.bar.type === "options" && first.screen!.bar.moreSheet !== null).toBe(true);
    const kinds = ["reply", "no-then-chat", "condition", "more-options", "drop"] as const;
    for (const kind of kinds) expect(sheetStands({ kind, itemId: POLL }, first, false), kind).toBe(true);
    // Under a screen pushed over the item, and with no view, none stands.
    for (const kind of kinds) expect([sheetStands({ kind, itemId: POLL }, first, true), sheetStands({ kind, itemId: POLL }, null, false)], kind).toEqual([false, false]);
    // The screen shows another item, the one before, which offers the same sheet: none of the first item's sheets is drawn over it.
    m.previous();
    const second = m.view.get();
    expect([second.id, second.screen!.bar.type === "options" && second.screen!.bar.moreSheet !== null, second.shown !== null]).toEqual([OTHER, true, true]);
    for (const kind of kinds) expect([sheetStands({ kind, itemId: POLL }, second, false), sheetStands({ kind, itemId: OTHER }, second, false)], kind).toEqual([false, true]);
    // What the item on screen does not offer does not stand over it: the options past four on a steward's three, and any sheet once the pass has ended.
    m.skip(); m.skip();
    const steward = m.view.get();
    expect(steward.id).toBe(STEWARD);
    expect([sheetStands({ kind: "more-options", itemId: STEWARD }, steward, false), sheetStands({ kind: "drop", itemId: STEWARD }, steward, false),
      sheetStands({ kind: "condition", itemId: STEWARD }, steward, false)]).toEqual([false, true, true]);
    await emptied(m);
    expect(m.view.get().id).toBeNull();
    for (const kind of kinds) expect(sheetStands({ kind, itemId: STEWARD }, m.view.get(), false), kind).toBe(false);
    m.close();
  });
});

// The screens' review, U12 and U18 (ruling Q24): what stands over the item's
// screen, its one sheet and its menu, is core's own record (item/over.ts),
// which the screen opens, closes and draws from, and keeps no copy of. Each
// case stands on a real model over the session, and asks the record what a
// drawing of the model's view shows, as the screen does in each drawing. The
// opener is whatever the screen names a control by; here a word.
describe("what stands over the item's screen", () => {
  const OTHER = "qna:0123456789ab";
  // Two polls of five options each, so that each offers the sheet of every option, and a notice.
  async function twoPolls(): Promise<ItemScreenModel> {
    const poll = item("c17-poll", { context: null });
    const five = [1, 2, 3, 4, 5].map((n) => ({ ...poll.options![0]!, key: String(n), label: "Option " + String(n), recommended: false }));
    await synced([{ ...poll, options: five }, { ...poll, id: OTHER, tag: "fedcba9876543210", options: five }, item("notice-stall", { context: null })]);
    f.on("GET", wholeOf(POLL), { status: 404, json: refusal("unknown_item", "No such item.") });
    f.on("GET", wholeOf(OTHER), { status: 404, json: refusal("unknown_item", "No such item.") });
    return opened(POLL);
  }
  // A Reply's sheet on the item `m` shows, as the screen makes one, and how often it was told that it has gone.
  function replyOf(m: ItemScreenModel): { text: TextSheet; ended: () => number } {
    const text = new TextSheet(session.flow, "reply", () => m.view.get().shown);
    let ended = 0;
    const end = text.end.bind(text);
    text.end = () => {
      ended += 1;
      end();
    };
    return { text, ended: () => ended };
  }

  // The lens seat's mutant M8: a sheet kept when another item shows. The
  // drawing that shows another item draws no sheet, though that item offers
  // the very same one; the sheet is let go of for good, so that it is not
  // there again when its item comes back; and a text sheet is told it went.
  it("aSheetGoesWithItsItemAndDoesNotComeBackWithIt", async () => {
    const m = await twoPolls();
    const over = new ItemOver<string>(session.purges);
    let moved = 0;
    over.changes.subscribe(() => { moved += 1; });
    expect([over.covers(), over.drawn(m.view.get(), false)]).toEqual([false, { sheet: null, menu: false }]);
    expect(over.open(m.view.get(), { kind: "more-options" }, "more-options")).toBe(true);
    expect([moved, over.covers()]).toEqual([1, true]);
    expect(over.drawn(m.view.get(), false)).toEqual({ sheet: { kind: "more-options", itemId: POLL, positron: false, opener: "more-options" }, menu: false });
    // A drawing that changes nothing of the item keeps the sheet, the very one.
    m.refresh();
    const first = over.drawn(m.view.get(), false).sheet!;
    expect([over.isOpen(first), over.standing === first]).toEqual([true, true]);
    // The screen shows another item, the one before, which offers the same sheet.
    m.previous();
    expect([m.view.get().id, sheetStands({ kind: "more-options", itemId: OTHER }, m.view.get(), false)]).toEqual([OTHER, true]);
    expect(over.drawn(m.view.get(), false)).toEqual({ sheet: null, menu: false });
    expect([over.covers(), over.standing, over.isOpen(first)]).toEqual([false, null, false]);
    // At the first item again: no sheet opens by itself.
    m.skip();
    expect([m.view.get().id, over.drawn(m.view.get(), false), over.covers()]).toEqual([POLL, { sheet: null, menu: false }, false]);
    // A text sheet goes the same way, and awaits no draft any more; so does one whose pass has ended, and one whose model has gone.
    const reply = replyOf(m);
    expect(over.open(m.view.get(), { kind: "reply", text: reply.text }, null)).toBe(true);
    expect([over.drawn(m.view.get(), false).sheet?.kind, reply.ended()]).toEqual(["reply", 0]);
    m.skip();
    expect([over.drawn(m.view.get(), false).sheet, reply.ended(), over.covers()]).toEqual([null, 1, false]);
    const drop = over.open(m.view.get(), { kind: "drop" }, null);
    expect([drop, over.drawn(null, false).sheet, over.covers()]).toEqual([true, null, false]);
    m.close();
  });

  // The lens seat's mutant M5: a purge that no longer drops a Positron item's
  // sheet. At a purge of Positron text (C1.6) the sheet open over a Positron
  // item goes at once, with no drawing between, since the words John typed
  // in it are the page's memory of the item; a sheet over any other item
  // stays.
  it("aPurgeLetsGoOfAPositronItemsSheetAndOfNoOther", async () => {
    await synced([item("c17-positron"), item("c17-poll", { context: null })]);
    const text = JSON.parse(fixture("positron-text")) as { title: string; ask: string; options: ItemOption[] };
    const sample = JSON.parse(fixture("c17-positron")) as { asker: Record<string, unknown> };
    f.on("GET", wholeOf(POSITRON), whole("c17-positron", "SHARD CONTEXT WORDS", { withheld: false, ask: text.ask, options: text.options, asker: { ...sample.asker, title: text.title } }));
    session.setVisible(true);
    const m = await opened(POSITRON);
    expect([m.view.get().id, m.view.get().positron, m.view.get().shown !== null]).toEqual([POSITRON, true, true]);
    const over = new ItemOver<string>(session.purges);
    let moved = 0;
    over.changes.subscribe(() => { moved += 1; });
    const reply = replyOf(m);
    expect(over.open(m.view.get(), { kind: "reply", text: reply.text }, "escape-reply")).toBe(true);
    reply.text.type("retry it, the shard is the one from gpu-7");
    expect([over.drawn(m.view.get(), false).sheet?.positron, over.standing?.kind, moved]).toEqual([true, "reply", 1]);
    session.purge();
    // Before anything is drawn again: nothing stands over the item, the sheet was told it went, and the screen is asked to draw.
    expect([over.covers(), over.standing, reply.ended(), moved]).toEqual([false, null, 1, 2]);
    m.refresh();
    expect([m.view.get().id, over.drawn(m.view.get(), false)]).toEqual([POSITRON, { sheet: null, menu: false }]);
    // The item's text went at the purge, and no version of it is shown: a Drop's confirmation is not opened over it, by the record's own check at the open.
    expect([m.view.get().shown, sheetStands({ kind: "drop", itemId: POSITRON }, m.view.get(), false), over.open(m.view.get(), { kind: "drop" }, "menu"), over.covers(), moved]).toEqual([
      null, false, false, false, 2]);
    // A sheet over an item that is no Positron item stays through a purge.
    m.skip();
    expect([m.view.get().id, m.view.get().positron]).toEqual([POLL, false]);
    const plain = replyOf(m);
    expect(over.open(m.view.get(), { kind: "reply", text: plain.text }, null)).toBe(true);
    session.purge(); m.refresh();
    expect([over.covers(), over.drawn(m.view.get(), false).sheet?.itemId, plain.ended()]).toEqual([true, POLL, 0]);
    // A record whose screen has gone hears no purge, and holds nothing.
    over.gone();
    expect([over.covers(), plain.ended()]).toEqual([false, 1]);
    const late = new ItemOver<string>(session.purges);
    late.gone();
    session.purge();
    await settle();
    // It ends its hearing of the purges itself, once, when its screen goes: over purges that note each end.
    let hearing = 0, ends = 0;
    const heard = new ItemOver<string>({ subscribe: () => {
      hearing += 1;
      return () => { ends += 1; };
    } });
    expect([hearing, ends]).toEqual([1, 0]);
    heard.gone();
    expect([hearing, ends]).toEqual([1, 1]);
    m.close();
  });

  // The screens' review, N9: the drawing that covers the root, a screen
  // pushed over the item or the cover of a hidden page, draws no sheet, and
  // the sheet does not open again when the cover goes.
  it("aSheetIsLetGoOfUnderACoverAndDoesNotOpenAgainWhenItGoes", async () => {
    const m = await twoPolls();
    const over = new ItemOver<string>(session.purges);
    over.open(m.view.get(), { kind: "more-options" }, null);
    expect(over.drawn(m.view.get(), false).sheet?.kind).toBe("more-options");
    expect([over.drawn(m.view.get(), true).sheet, over.covers()]).toEqual([null, false]);
    expect(over.drawn(m.view.get(), false).sheet).toBeNull();
    // The menu goes the same way: it is let go of under the cover, keeps no key from the item there, and is not open when the cover goes.
    expect([over.toggleMenu(m.view.get()), over.drawn(m.view.get(), true), over.covers(), over.drawn(m.view.get(), false)]).toEqual([
      true, { sheet: null, menu: false }, false, { sheet: null, menu: false }]);
    m.close();
  });

  // A sheet is opened only where the view offers it, in place of any that is
  // open; and the one a send key sends is the one a drawing has shown.
  it("aSheetIsOpenedOnlyWhereTheViewOffersItAndIsSentOnlyOnceDrawn", async () => {
    const m = await twoPolls();
    const over = new ItemOver<string>(session.purges);
    const reply = replyOf(m);
    expect(over.open(m.view.get(), { kind: "reply", text: reply.text }, null)).toBe(true);
    // Opened, and not drawn yet: it keeps the keys from the item already, and no send key sends it.
    expect([over.covers(), over.standing]).toEqual([true, null]);
    expect(over.drawn(m.view.get(), false).sheet === over.standing).toBe(true);
    // Another sheet takes its place: the first is told it went.
    expect(over.open(m.view.get(), { kind: "more-options" }, null)).toBe(true);
    expect([reply.ended(), over.standing, over.drawn(m.view.get(), false).sheet?.kind]).toEqual([1, null, "more-options"]);
    over.close();
    expect([over.covers(), over.drawn(m.view.get(), false).sheet]).toEqual([false, null]);
    // No view, and no item on screen: nothing opens, and a text sheet that was not opened awaits no draft.
    const none = replyOf(m);
    expect([over.open(null, { kind: "reply", text: none.text }, null), none.ended(), over.covers()]).toEqual([false, 1, false]);
    // The notice, the item under the poll, offers no sheet of every option.
    m.skip();
    expect([m.view.get().id, over.open(m.view.get(), { kind: "more-options" }, null), over.covers()]).toEqual([NOTICE, false, false]);
    await emptied(m);
    expect([m.view.get().id, over.open(m.view.get(), { kind: "drop" }, null), over.covers()]).toEqual([null, false, false]);
    m.close();
  });

  // The menu is its item's too, and Escape shuts whatever is open.
  it("theMenuIsItsItemsAndEscapeShutsWhatIsOpen", async () => {
    const m = await twoPolls();
    const over = new ItemOver<string>(session.purges);
    let moved = 0;
    over.changes.subscribe(() => { moved += 1; });
    // The menu's button opens it, and shuts it; each draws the screen again, or the menu would cover the item's keys and not be shown.
    expect([over.shut(), over.toggleMenu(m.view.get()), over.covers(), over.drawn(m.view.get(), false).menu, moved]).toEqual([false, true, true, true, 1]);
    expect([over.toggleMenu(m.view.get()), over.covers(), moved]).toEqual([false, false, 2]);
    over.toggleMenu(m.view.get());
    m.previous();
    expect([over.drawn(m.view.get(), false).menu, over.covers()]).toEqual([false, false]);
    // With no item on screen there is no menu to open.
    expect([over.toggleMenu(null), over.covers()]).toEqual([false, false]);
    over.toggleMenu(m.view.get());
    over.open(m.view.get(), { kind: "more-options" }, null);
    expect([over.drawn(m.view.get(), false).menu, over.drawn(m.view.get(), false).sheet?.kind, over.shut()]).toEqual([true, "more-options", true]);
    expect([over.covers(), over.drawn(m.view.get(), false), over.shut()]).toEqual([false, { sheet: null, menu: false }, false]);
    // An entry of the menu shuts it, and the screen is drawn again; with no menu open, nothing is.
    const before = moved;
    expect([over.toggleMenu(m.view.get()), moved]).toEqual([true, before + 1]);
    over.shutMenu();
    expect([over.covers(), moved]).toEqual([false, before + 2]);
    over.shutMenu();
    expect(moved).toBe(before + 2);
    m.close();
  });
});

// The screens' review, U10 (ruling Q17): an answer given through a sheet is
// an answer. The model has the native pager's two entries for them
// (ItemPagerView.swift's `answer` with a condition, and `sent`): the letter
// sheet's Send is made by the model on the version on screen, and a text
// sheet that hera holds is told to it. Once the write is taken the time log
// closes the item as answered and the screen goes on from it, as after an
// option's button (J104); a refused Send leaves the item, the sheet and
// John's words where they are. Each sheet is made as the screen makes it,
// over the model's view. The stream of these cases stands the dialog, the
// steward's question, the notice: the list's top row, which shows once the
// steward's question is answered (J223), is the dialog; until J223 the
// screen went on to the notice, the item under the steward's.
describe("the item screen's model: an answer given through a sheet", () => {
  const STEWARD = "stq:ingest-steward:ingest-2", STEWARD_ANSWER = wholeOf(STEWARD) + "/answer";
  const records = async (): Promise<unknown[][]> => (await session.timing.records(0)).map((record) => [record.item_id, record.outcome, record.key, record.path]);
  // The letter sheet of the item on `m`'s screen, as the screen makes it: its Send is the model's.
  const letters = (m: ItemScreenModel): ConditionSheet => new ConditionSheet({ answer: (shown, key, condition) => m.answerWithCondition(shown, key, condition) }, () => m.view.get().shown);
  // hera's 202 for the Reply or the held Chat `request`, under the message id it carried.
  const taken = (op: string, more: Record<string, unknown> = {}) => (request: { body: Uint8Array | null }): Scripted => ({ status: 202, json: { ...ACCEPTED, op, ...more,
    message_id: (JSON.parse(new TextDecoder().decode(request.body ?? new Uint8Array())) as { message_id: string }).message_id } });

  async function stewardFirst(): Promise<ItemScreenModel> {
    await synced([item("steward-ready", { context: null }), item("permission-r8", { context: null }), item("notice-stall", { context: null })]);
    f.on("GET", wholeOf(STEWARD), whole("steward-ready", "THE STEWARD'S CONTEXT"));
    return opened(STEWARD);
  }

  it("aStewardsLetterWithItsConditionGoesOnOnceTakenAndIsLoggedAnswered", async () => {
    const m = await stewardFirst();
    let answers: (answer: Scripted) => void = () => undefined;
    f.on("POST", STEWARD_ANSWER, () => new Promise<Scripted>((resolve) => { answers = resolve; }));
    const sheet = letters(m);
    sheet.choose("A"); sheet.type("only on the staging lock");
    const sending = sheet.send();
    await settle();
    // While the Send is out the item stays on screen, under the sheet: a refusal must find both.
    expect([m.view.get().id, sheet.state.get().sending, posts().map((r) => r.path)]).toEqual([STEWARD, true, [STEWARD_ANSWER]]);
    expect(sentBody()).toMatchObject({ choice: "A", condition: "only on the staging lock", path: "screen" });
    answers({ status: 202, json: { ...ACCEPTED, target: STEWARD } });
    await sending; await settle();
    // Taken: the screen goes on to the list's top row, as after an option's button (J223), and the item leaves one record.
    expect([sheet.state.get().closed, m.view.get().id, m.view.get().kept]).toEqual([true, PERMISSION, null]);
    expect(await records()).toEqual([[STEWARD, "answered", "A", "screen"]]);
    m.close(); await settle();
    expect(await records()).toEqual([[STEWARD, "answered", "A", "screen"], [PERMISSION, "left", null, null]]);
  });

  // John's word of 2026-12-02 (the page flickers as he presses its buttons): a letter's Send laid the panel out without its bar, its options listed above
  // it, until hera had answered, and her answer laid it out again. The item is the one he acted on from the press: while the Send is out the bar he
  // pressed on is kept in its place, under the line of the Send, as after an option's tap; and a refusal gives it back.
  it("aLettersSendKeepsTheBarInItsPlaceFromThePressAndARefusedOneGivesItBack", async () => {
    const m = await stewardFirst();
    const live = m.view.get().screen!.bar;
    expect([live.type, m.view.get().kept]).toEqual(["options", null]);
    let answers: (answer: Scripted) => void = () => undefined;
    f.on("POST", STEWARD_ANSWER, () => new Promise<Scripted>((resolve) => { answers = resolve; }));
    const sheet = letters(m);
    sheet.choose("A");
    const sending = sheet.send();
    await settle();
    // The Send is out: the item's bar is the line of the Send, and the bar he pressed on stands where it stood.
    expect([sheet.state.get().sending, m.view.get().screen!.bar.type, m.view.get().kept]).toEqual([true, "settled", { bar: live, armedKey: null, offlineLine: null, seen: false }]);
    answers({ status: 202, json: { ...ACCEPTED, target: STEWARD } });
    await sending; await settle();
    // Taken: the screen has gone on, to the list's top row (J223), and keeps nothing of the bar he pressed on.
    expect([sheet.state.get().closed, m.view.get().id, m.view.get().kept]).toEqual([true, PERMISSION, null]);
    m.close(); await settle();

    // A Send that hera refuses: the sheet stays open on its line, and the item is his to answer as before, with no bar kept.
    const again = await stewardFirst();
    f.on("POST", STEWARD_ANSWER, () => new Promise<Scripted>((resolve) => { answers = resolve; }));
    const refused = letters(again);
    refused.choose("B");
    const refusing = refused.send();
    await settle();
    expect([again.view.get().screen!.bar.type, again.view.get().kept === null]).toEqual(["settled", false]);
    answers({ status: 409, json: refusal("item_changed", "Item changed: look again.") });
    await refusing; await settle();
    expect([refused.state.get().closed, again.view.get().id, again.view.get().screen!.bar.type, again.view.get().kept]).toEqual([false, STEWARD, "options", null]);
    again.close(); await settle();
  });

  it("aRefusedLetterSendLeavesTheItemTheSheetAndNoRecord", async () => {
    const m = await stewardFirst();
    f.on("POST", STEWARD_ANSWER, { status: 409, json: refusal("item_changed", "Item changed: look again.") });
    const sheet = letters(m);
    sheet.choose("B"); sheet.type("only on the staging lock");
    await sheet.send(); await settle();
    expect(sheet.state.get()).toEqual({ letter: "B", text: "only on the staging lock", line: "Item changed: look again.", sending: false, closed: false });
    expect([m.view.get().id, await records()]).toEqual([STEWARD, []]);
    // hera's refusal of the condition (C3.3's 422): the same.
    f.on("POST", STEWARD_ANSWER, { status: 422, json: refusal("malformed", "Condition refused.") });
    await sheet.send(); await settle();
    expect(sheet.state.get()).toEqual({ letter: "B", text: "only on the staging lock", line: "Condition refused.", sending: false, closed: false });
    expect([posts().length, m.view.get().id, await records()]).toEqual([2, STEWARD, []]);
    // Not heard, a routine answer waits in the outbox: the flow took it, so the sheet closes, the item is logged answered and the screen goes on.
    session.connectionChanged("backoff", CONNECTION);
    await sheet.send(); await settle();
    expect([sheet.state.get().closed, posts().length, m.view.get().id]).toEqual([true, 2, PERMISSION]);
    expect(await records()).toEqual([[STEWARD, "answered", "B", "screen"]]);
    m.close(); await settle();
  });

  // A refused Send leaves the item open in the time log, its clock running on: its one record is the one its leaving writes.
  it("aRefusedLetterSendLeavesTheItemsRecordOpen", async () => {
    const m = await stewardFirst();
    f.on("POST", STEWARD_ANSWER, { status: 409, json: refusal("item_changed", "Item changed: look again.") });
    const sheet = letters(m);
    sheet.choose("A");
    await sheet.send(); await settle();
    expect(await records()).toEqual([]);
    m.close(); await settle();
    expect(await records()).toEqual([[STEWARD, "left", null, null]]);
  });

  // A Send that is out while John moves on, or while the screen goes, is
  // still his answer: the item's record waits for what the Send comes to, and
  // is closed as answered once it is taken, and as left when it is refused.
  it("aLetterSendThatOutlivesItsScreenStillClosesTheItemWithWhatItCameTo", async () => {
    for (const [status, leaves, expected] of [[202, "skip", "answered"], [202, "close", "answered"], [409, "skip", "left"], [409, "close", "left"]] as const) {
      const m = await stewardFirst();
      let answers: (answer: Scripted) => void = () => undefined;
      f.on("POST", STEWARD_ANSWER, () => new Promise<Scripted>((resolve) => { answers = resolve; }));
      const sheet = letters(m);
      sheet.choose("A");
      const sending = sheet.send();
      await settle();
      if (leaves === "skip") m.skip();
      else m.close();
      await settle();
      expect(await records(), status + " " + leaves).toEqual([]);                     // the record waits for the Send
      answers(status === 202 ? { status, json: { ...ACCEPTED, target: STEWARD } } : { status, json: refusal("item_changed", "Item changed: look again.") });
      await sending; await settle();
      expect(await records(), status + " " + leaves).toEqual([expected === "answered" ? [STEWARD, "answered", "A", "screen"] : [STEWARD, "left", null, null]]);
      if (leaves === "skip") expect(m.view.get().id, String(status)).toBe(NOTICE);   // where John went, the item under it: the Send's end moves nothing
      m.close(); await settle();
    }
  });

  // The version the sheet read at its Send is the one on screen, or nothing is sent.
  it("theLetterEntryAnswersOnlyTheVersionOnScreen", async () => {
    const m = await stewardFirst();
    const stale = m.view.get().shown!;
    m.skip();
    expect(m.view.get().id).toBe(NOTICE);
    expect(await m.answerWithCondition(stale, "A", null)).toBeNull();
    const sheet = new ConditionSheet({ answer: (shown, key, condition) => m.answerWithCondition(shown, key, condition) }, () => stale);
    sheet.choose("A");
    await sheet.send();
    expect([sheet.state.get(), posts()]).toEqual([{ letter: "A", text: "", line: null, sending: false, closed: false }, []]);
    m.close(); await settle();
  });

  it("anUndoAfterASheetsAnswerBringsThePassBackToTheItem", async () => {
    const m = await stewardFirst();
    f.on("POST", STEWARD_ANSWER, { status: 202, json: { ...ACCEPTED, target: STEWARD } });
    const sheet = letters(m);
    sheet.choose("A");
    await sheet.send(); await settle();
    expect(m.view.get().id).toBe(PERMISSION);
    f.on("DELETE", "/v1/holds/" + H, { status: 200, json: { hold_id: H, state: "cancelled", op: "answer", target: STEWARD } });
    expect(await m.undo()).toEqual({ type: "undone" });
    expect([m.view.get().id, m.view.get().screen!.bar.type]).toEqual([STEWARD, "options"]);
    m.close(); await settle();
  });

  // The same for a steward's question as hera serves it, which is no row of the Inbox since J125 and no part of the pass: opened by its link or
  // from the Fleet, its letter sent, the screen goes on to the list's first item, and his Undo brings it back to the question, with its options.
  // Found in a browser on 2026-12-03 (e2e/polish.spec.ts): the screen stayed on the item it had gone on to, and the question he had just taken
  // his answer back from was nowhere on the page.
  it("anUndoBringsTheScreenBackToAnItemThatIsNoRowOfTheInbox", async () => {
    const served = { ...decodeItem(parseJson(fixture("steward-ready"))), context: null };
    await synced([served, item("permission-r8", { context: null }), item("notice-stall", { context: null })]);
    f.on("GET", wholeOf(STEWARD), { status: 200, json: { item: { ...(JSON.parse(fixture("steward-ready")) as Record<string, unknown>), context: "THE STEWARD'S CONTEXT" } } });
    expect([served.asker.steward, session.stream.orderedIds, session.stream.unlisted.map((one) => one.id)]).toEqual(["ingest-steward", [PERMISSION, NOTICE], [STEWARD]]);
    const m = await opened(STEWARD);
    expect([m.view.get().id, m.view.get().screen!.bar.type]).toEqual([STEWARD, "options"]);
    f.on("POST", STEWARD_ANSWER, { status: 202, json: { ...ACCEPTED, target: STEWARD } });
    const sheet = letters(m);
    sheet.choose("A");
    await sheet.send(); await settle();
    expect([m.view.get().id, [...session.local.get().sending]]).toEqual([PERMISSION, [STEWARD]]);
    f.on("DELETE", "/v1/holds/" + H, { status: 200, json: { hold_id: H, state: "cancelled", op: "answer", target: STEWARD } });
    expect(await m.undo()).toEqual({ type: "undone" });
    expect([m.view.get().id, m.view.get().screen!.bar.type, m.view.get().screen!.content.context]).toEqual([STEWARD, "options", "THE STEWARD'S CONTEXT"]);
    // It is a row no more than before, and his own move goes on from it as from any item opened by its link.
    expect([session.stream.orderedIds, session.stream.unlisted.map((one) => one.id)]).toEqual([[PERMISSION, NOTICE], [STEWARD]]);
    m.skip();
    expect(m.view.get().id).toBe(PERMISSION);
    m.close(); await settle();
  });

  it("aHeldReplyClosesTheItemAsAnsweredAndThePassGoesOn", async () => {
    await synced([item("c17-poll-r6", { context: null }), item("permission-r8", { context: null }), item("notice-stall", { context: null })]);
    f.on("GET", wholeOf(POLL), whole("c17-poll-r6", "THE POLL'S CONTEXT"));
    const m = await opened(POLL);
    f.on("POST", wholeOf(POLL) + "/reply", taken("reply"));
    const sheet = new TextSheet(session.flow, "reply", () => m.view.get().shown);
    sheet.type("Rename the columns only.");
    await sheet.send(); await settle();
    expect([sheet.state.get().closed, sheet.chatId, m.view.get().id]).toEqual(["sent", null, POLL]);
    // The screen tells the model what the sheet came to, with the item it was opened on.
    m.sheetEnded(POLL, "sent", null);
    await settle();
    expect([m.view.get().id, await records()]).toEqual([PERMISSION, [[POLL, "answered", null, null]]]);
    // Undo comes back to the item the Reply was made on.
    f.on("DELETE", "/v1/holds/" + H, { status: 200, json: { hold_id: H, state: "cancelled", op: "reply", target: POLL } });
    expect(await m.undo()).toEqual({ type: "undone" });
    expect(m.view.get().id).toBe(POLL);
    m.close(); await settle();
  });

  // John's word of 2026-12-02 (the page flickers as he presses its buttons): a Reply's Send laid the panel out without its bar for as long as hera took to
  // answer, and hera's answer laid it out again. The screen tells the model of the Send before the sheet makes it, and the item is the one he acted on from
  // then: while the Send is out the bar he pressed on is kept in its place, under the line of the Send, as after an option's tap.
  it("aSheetsSendKeepsTheBarInItsPlaceFromThePressAndARefusedOneGivesItBack", async () => {
    await synced([item("c17-poll-r6", { context: null }), item("permission-r8", { context: null }), item("notice-stall", { context: null })]);
    f.on("GET", wholeOf(POLL), whole("c17-poll-r6", "THE POLL'S CONTEXT"));
    const m = await opened(POLL);
    const live = m.view.get().screen!.bar;
    expect([live.type, m.view.get().kept]).toEqual(["options", null]);
    // hera's answer to the Reply stands at a gate.
    let open: () => void = () => {};
    const answered = new Promise<void>((resolve) => {
      open = resolve;
    });
    const accept = taken("reply");
    f.on("POST", wholeOf(POLL) + "/reply", (request: { body: Uint8Array | null }) => answered.then(() => accept(request)));
    const sheet = new TextSheet(session.flow, "reply", () => m.view.get().shown);
    sheet.type("Rename the columns only.");
    m.sheetSending(POLL);
    const sent = sheet.send();
    await settle(); m.refresh();
    // The Send is out: the item's bar is the line of the Send, and the bar he pressed on stands where it stood.
    expect([sheet.state.get().sending, m.view.get().screen!.bar.type, m.view.get().kept]).toEqual([true, "settled", { bar: live, armedKey: null, offlineLine: null, seen: false }]);
    open();
    await sent; await settle();
    m.sheetEnded(POLL, "sent", null);
    await settle();
    // hera holds it: the screen has gone on, and keeps nothing of the bar he pressed on.
    expect([sheet.state.get().closed, m.view.get().id, m.view.get().kept]).toEqual(["sent", PERMISSION, null]);
    m.close(); await settle();

    // A Send that hera refuses: the sheet stays open on its line, the screen says that nothing is held, and the item is his to answer as before.
    await synced([item("c17-poll-r6", { context: null }), item("permission-r8", { context: null }), item("notice-stall", { context: null })]);
    f.on("GET", wholeOf(POLL), whole("c17-poll-r6", "THE POLL'S CONTEXT"));
    const again = await opened(POLL);
    f.on("POST", wholeOf(POLL) + "/reply", { status: 409, json: refusal("item_changed", "Item changed: look again.") });
    const refused = new TextSheet(session.flow, "reply", () => again.view.get().shown);
    refused.type("Rename the columns only.");
    again.sheetSending(POLL);
    await refused.send(); await settle();
    expect(refused.state.get().closed).toBeNull();
    again.sheetUnsent(POLL);
    await settle();
    expect([again.view.get().id, again.view.get().screen!.bar.type, again.view.get().kept]).toEqual([POLL, "options", null]);
    // A sheet's end that no Send of this screen's was told for moves nothing, as before.
    again.sheetUnsent(POLL);
    again.close(); await settle();
  });

  // A sheet that closed without the device knowing what hera holds is no answer the log can count, and one of an item no longer on screen moves nothing.
  it("anUncertainSheetAndOneOfAnotherItemLeaveThePassAndTheLogAsTheyAre", async () => {
    const m = await opened(POLL);
    m.sheetEnded(POLL, "uncertain", null);
    m.sheetEnded(PERMISSION, "sent", null);
    await settle();
    expect([m.view.get().id, await records()]).toEqual([POLL, []]);
    m.close(); await settle();
    expect(await records()).toEqual([[POLL, "left", null, null]]);
  });

  // A No, then chat that hera holds names the session's chat, which the screen pushes: the item is logged answered, once, and the pass stays where it is.
  it("aHeldNoThenChatIsLoggedAnsweredOnceAndThePassStays", async () => {
    const CHAT = wholeOf(PERMISSION) + "/chat", PERMISSION_CHAT = "chat:c3d4e5f6-1794010000";
    const m = await opened(PERMISSION);
    f.on("POST", CHAT, taken("chat", { target: PERMISSION, chat_id: PERMISSION_CHAT }));
    const sheet = new TextSheet(session.flow, "noThenChat", () => m.view.get().shown);
    sheet.type("Not in this repository.");
    await sheet.send(); await settle();
    expect([sheet.state.get().closed, sheet.chatId]).toEqual(["sent", PERMISSION_CHAT]);
    m.sheetEnded(PERMISSION, "sent", sheet.chatId);
    await settle(); m.refresh(); m.refresh();
    expect([m.view.get().id, await records()]).toEqual([PERMISSION, [[PERMISSION, "answered", null, null]]]);
    // The chat's screen takes this one's place: the item, closed already, leaves no second record.
    m.close(); await settle();
    expect(await records()).toEqual([[PERMISSION, "answered", null, null]]);
  });

  // Chat about this, held: the native pager closes the item as answered (ItemPagerView.swift, openChat).
  it("aHeldChatAboutThisIsLoggedAnsweredAndARefusedOneIsNot", async () => {
    const CHAT = wholeOf(POLL) + "/chat", POLL_CHAT = "chat:0a1b2c3d-1794000000";
    await synced([item("c17-poll-r6", { context: null }), item("permission-r8", { context: null })]);
    f.on("GET", wholeOf(POLL), whole("c17-poll-r6", "THE POLL'S CONTEXT"));
    const m = await opened(POLL);
    f.on("POST", CHAT, { status: 409, json: refusal("already_answered", "Already answered.") });
    expect((await m.chatAboutThis())!.result.type).toBe("refused");
    await settle();
    expect(await records()).toEqual([]);
    f.on("POST", CHAT, taken("chat", { chat_id: POLL_CHAT }));
    expect((await m.chatAboutThis())!.chatId).toBe(POLL_CHAT);
    await settle(); m.refresh();
    expect([m.view.get().id, await records()]).toEqual([POLL, [[POLL, "answered", null, null]]]);
    m.close(); await settle();
    expect(await records()).toEqual([[POLL, "answered", null, null]]);
  });

  // The screens' review, N12 (ruling Q20): the words of a letter sheet are the session's to keep, for its life, and a Positron item's go at its purge.
  it("theSessionKeepsALetterSheetsWordsAndForgetsAPositronItemsAtThePurge", async () => {
    const m = await stewardFirst();
    const sheet = new ConditionSheet({ answer: (shown, key, condition) => m.answerWithCondition(shown, key, condition) }, () => m.view.get().shown, session.letters);
    sheet.choose("A"); sheet.type("only on the staging lock");
    // The screen goes, at the browser's Back, and the item is opened again: a new model, a new sheet, the same words.
    m.close();
    const again = await opened(STEWARD);
    const reopened = new ConditionSheet({ answer: (shown, key, condition) => again.answerWithCondition(shown, key, condition) }, () => again.view.get().shown, session.letters);
    expect(reopened.state.get()).toMatchObject({ letter: "A", text: "only on the staging lock" });
    session.letters.keep(item("steward-nix-ready", { positron: true }), null, "after the cache is warm", null);
    session.purge();
    expect([session.letters.of(STEWARD)?.text, session.letters.of(item("steward-nix-ready").id)]).toEqual(["only on the staging lock", null]);
    again.close(); await settle();
  });
});

// The coordinator's ruling R3 of 2026-11-20: what a brisk minute costs of
// hera's 30 reads of an item, counted over a session that asks hera once for
// every asker of an item (src/core/app/itemReads.ts; the ruling R1).
describe("the item screen's model: the reads of a brisk minute", () => {
  // Ten polls of the stream, in its order, each hera's own under its id.
  const TEN = Array.from({ length: 10 }, (_, n) => "qna:" + String(n).padStart(12, "0"));
  const poll = (id: string, n: number, context: string | null): Item =>
    item("c17-poll", { id, tag: String(n).padStart(16, "0"), seq: 1001 + n, since: formatWireTime(T0 - 600_000 + n * 1_000), context });
  const wholeReads = (): number => f.requests.filter((r) => r.method === "GET" && TEN.some((id) => r.path === wholeOf(id))).length;
  const tenPolls = async (): Promise<void> => {
    await synced(TEN.map((id, n) => poll(id, n, null)));
    for (const [n, id] of TEN.entries()) f.on("GET", wholeOf(id), { status: 200, json: { item: poll(id, n, "CONTEXT " + String(n)) } });
  };

  it("anItemOpenedReadsItselfAndTheNextAndAPassByNextOneMoreForEachItem", async () => {
    await tenPolls();
    const m = new ItemScreenModel(session, TEN[0] ?? "", deps);
    m.refresh();
    await settle();
    expect([m.view.get().id, wholeReads()], "the item shown, and the one the pass comes to next (S6.5)").toEqual([TEN[0], 2]);
    for (let step = 1; step < TEN.length; step += 1) {
      m.next();
      await settle();
    }
    expect([m.view.get().id, wholeReads()], "ten items by Next: each read once").toEqual([TEN[9], 10]);
    m.close();
  });

  it("tenItemsOpenedFromTheListOneAfterAnotherAreReadOnceEach", async () => {
    await tenPolls();
    // Each opening from the list makes the screen's model anew, which keeps no copy of the one before.
    for (const id of TEN) {
      const m = new ItemScreenModel(session, id, deps);
      m.refresh();
      await settle();
      expect(m.view.get().screen?.item.context, id).toBe("CONTEXT " + String(TEN.indexOf(id)));
      m.close();
    }
    expect(wholeReads(), "the item read ahead at one opening is not read again at the next").toBe(10);
    // The same ten opened again, with nothing changed: no read at all.
    for (const id of [...TEN].reverse()) {
      const m = new ItemScreenModel(session, id, deps);
      m.refresh();
      await settle();
      m.close();
    }
    expect(wholeReads()).toBe(10);
  });
});

// The review of the item-read mend, F1 (the coordinator's ruling of
// 2026-11-20): a whole read that hera refused for its rate, twice, does not
// spend the screen's asking of the item. The item is asked again when the
// pass comes to it, once; and hera's line is said for the item John is
// looking at, never for the one read ahead.
//
// W7's Task 14 (the plan's Review Focus 3): the item John is looking at is
// not left without its context for as long as he stays on it. It is read
// once more by the model's own timer, after the wait hera named with its
// refusal, where that is one a read waits out (`RETRY_WAIT_MOST_S`, 5 s, at
// the most); not by itself for a longer wait or for none; never a third time
// by itself; and not at all once the pass has left the item. The item read
// ahead is asked by no timer.
describe("the item screen's model: a read hera refused for its rate", () => {
  const limited = (waitS: number): Scripted => ({ status: 429, json: { error: { code: "rate_limited", reason: "Too many requests: wait " + String(waitS) + " s.",
    args: { n: waitS }, retry_after_s: waitS } } });

  // The audit of 2026-12-04, 18. A Positron item whose text has not come reads `Positron item` in its bar, right as a wait. Where hera refused the
  // read the bar read the same, and he waited for nothing: her line stood two seconds on the page's passing line and was gone. The bar now says her
  // line for as long as no read has brought the text, and is the wait's again after a purge, when the text is asked for anew.
  it("thePositronItemsBarSaysHerasLineWhereSheRefusedTheReadAndIsTheWaitsWhileOneIsOnItsWay", async () => {
    await synced([item("c17-positron")]);
    const text = JSON.parse(fixture("positron-text")) as { title: string; ask: string; options: ItemOption[] };
    const sample = JSON.parse(fixture("c17-positron")) as { asker: Record<string, unknown> };
    f.on("GET", wholeOf(POSITRON), limited(30));
    session.setVisible(true);
    const m = new ItemScreenModel(session, POSITRON, deps); m.refresh();
    // The read is on its way: the wait's bar, as ever.
    expect([m.view.get().screen!.bar, session.refusedRead(POSITRON)]).toEqual([{ type: "loading" }, null]);
    await settle();
    // hera refused it, with a wait no read waits out: nothing is on its way, and the bar says so in her words. What comes with them waits its settle time.
    expect([m.view.get().screen!.bar, m.view.get().waits, session.refusedRead(POSITRON), readsOf(POSITRON)])
      .toEqual([{ type: "loading", refused: "Too many requests: wait 30 s." }, true, "Too many requests: wait 30 s.", 1]);
    await clock.advance(SETTLE_MS);
    expect([m.view.get().waits, m.view.get().screen!.bar]).toEqual([false, { type: "loading", refused: "Too many requests: wait 30 s." }]);
    // An item she holds no more, a 404: her line for that the same way.
    f.on("GET", wholeOf(POSITRON), { status: 404, json: refusal("not_found", "Item not found.") });
    expect(await session.whole(POSITRON)).toEqual({ item: null, live: true });
    m.refresh();
    expect([m.view.get().screen!.bar, session.refusedRead(POSITRON)]).toEqual([{ type: "loading", refused: "Item not found." }, "Item not found."]);
    // A purge lets go of it: the page asks for the text anew, and the bar is the wait's while that read is on its way; refused again, it says so again.
    session.purge(); m.refresh();
    expect([m.view.get().screen!.bar, session.refusedRead(POSITRON)]).toEqual([{ type: "loading" }, null]);
    await settle();
    expect(m.view.get().screen!.bar).toEqual({ type: "loading", refused: "Item not found." });
    // And a read that brings the text ends it: the answers are the bar.
    f.on("GET", wholeOf(POSITRON), whole("c17-positron", "SHARD CONTEXT WORDS", { withheld: false, ask: text.ask, options: text.options, asker: { ...sample.asker, title: text.title } }));
    session.purge(); m.refresh();
    await settle();
    expect([session.refusedRead(POSITRON), m.view.get().screen!.bar.type, m.view.get().screen!.content.question]).toEqual([null, "options", "Retry the shard on gpu-7?"]);
    // A failure in which hera was not heard keeps no line: that is a wait, and the item is read again once she is.
    f.on("GET", wholeOf(POSITRON), { fail: true });
    await session.whole(POSITRON);
    expect(session.refusedRead(POSITRON)).toBeNull();
    m.close(); await settle();
  });
  // The same refusal with no wait named.
  const UNTIMED: Scripted = { status: 429, json: { error: { code: "rate_limited", reason: "Too many requests.", args: {}, retry_after_s: null } } };
  // The page's clock moved on by `ms`, and the session's tick of that moment: the model is not asked to draw.
  const ticked = async (ms: number): Promise<void> => {
    await clock.advance(ms);
    session.tick(clock.now());
    await settle();
  };
  // The page's clock moved on by `ms`, the session's tick of that moment, and the screen brought into step.
  const later = async (m: ItemScreenModel, ms: number): Promise<void> => {
    await clock.advance(ms);
    session.tick(clock.now());
    await settle();
    m.refresh();
    await settle();
  };
  // hera's answers to the whole reads of `id`, in order, and its own item with `context` after them.
  const answers = (id: string, name: string, context: string, first: Scripted[]): void => {
    f.on("GET", wholeOf(id), () => first.shift() ?? whole(name, context));
  };

  it("theItemReadAheadAndRefusedTwiceIsAskedAgainWhenThePassComesToIt", async () => {
    // Both reads of the opening are refused; hera has earned one read by its wait, so the second try of the other is refused too.
    answers(POLL, "c17-poll", "THE POLL'S CONTEXT", [limited(2)]);
    answers(PERMISSION, "permission-r8", "THE DIALOG'S CONTEXT", [limited(2), limited(1)]);
    const m = new ItemScreenModel(session, POLL, deps);
    m.refresh();
    await settle();
    await later(m, 2_000);
    expect([m.view.get().screen?.item.context, readsOf(POLL), readsOf(PERMISSION)]).toEqual(["THE POLL'S CONTEXT", 2, 2]);
    expect(session.line.get(), "John did not ask for the next item: its refusal says nothing").toBeNull();
    // Half a minute of ticks and drawings asks nothing: no timer asks, and the item has not become the one shown.
    for (let second = 0; second < 30; second += 1) await later(m, 1_000);
    expect(readsOf(PERMISSION)).toBe(2);
    // The pass comes to it: it is asked again, and shows whole.
    m.next();
    await settle();
    expect([m.view.get().id, readsOf(PERMISSION), m.view.get().screen?.item.context]).toEqual([PERMISSION, 3, "THE DIALOG'S CONTEXT"]);
    expect(session.line.get()).toBeNull();
    m.close();
  });

  it("anItemShownWithoutItsContextIsReadOnceMoreAfterHerasWait", async () => {
    // hera refuses the read, and again after its own two seconds, each time asking for two seconds more; then it serves the item.
    answers(POLL, "c17-poll", "THE POLL'S CONTEXT", [limited(2), limited(2)]);
    const m = new ItemScreenModel(session, POLL, deps);
    m.refresh();
    await settle();
    expect(session.line.get()).toBeNull();
    await ticked(2_000);
    expect([readsOf(POLL), session.line.get(), m.view.get().screen?.item.context], "the item John is looking at: hera's own line, and no context")
      .toEqual([2, "Too many requests: wait 2 s.", null]);
    // Not before hera's two seconds are over, whatever ticks and draws meanwhile.
    await ticked(1_000);
    m.refresh();
    await ticked(999);
    m.refresh();
    await settle();
    expect([readsOf(POLL), m.view.get().screen?.item.context]).toEqual([2, null]);
    // Two seconds on by the page's clock: one more read, by the model's own timer, and the item has its context.
    await clock.advance(1);
    expect([m.view.get().id, readsOf(POLL), m.view.get().screen?.item.context]).toEqual([POLL, 3, "THE POLL'S CONTEXT"]);
    // And nothing after it.
    for (let second = 0; second < 30; second += 1) await later(m, 1_000);
    expect(readsOf(POLL)).toBe(3);
    m.close();
  });

  it("aWaitPastTheCapIsNotWaitedOutByItself", async () => {
    // A wait a second past the cap, and a refusal that names none: the session waits neither out, and no timer of the model's does.
    const cases: [Scripted, string][] = [[limited(6), "Too many requests: wait 6 s."], [UNTIMED, "Too many requests."]];
    for (const [refused, line] of cases) {
      await synced([item("c17-poll", { context: null }), item("permission-r8", { context: null }), item("notice-stall", { context: null })]);
      answers(POLL, "c17-poll", "THE POLL'S CONTEXT", [refused]);
      const timers = clock.pending;
      const m = new ItemScreenModel(session, POLL, deps);
      m.refresh();
      await settle();
      expect([readsOf(POLL), session.line.get()], line).toEqual([1, line]);
      // The one timer the model keeps is its wait's (SETTLE_MS): none is set for a later read.
      expect(clock.pending, line).toBe(timers + 1);
      for (let second = 0; second < 30; second += 1) await later(m, 1_000);
      expect([readsOf(POLL), m.view.get().screen?.item.context], line).toEqual([1, null]);
      // John's next move reads it: the pass leaves the item and comes to it again.
      m.next();
      await settle();
      m.previous();
      await settle();
      expect([m.view.get().id, readsOf(POLL), m.view.get().screen?.item.context], line).toEqual([POLL, 2, "THE POLL'S CONTEXT"]);
      m.close();
    }
  });

  it("andNotAThirdTimeByItself", async () => {
    // hera refuses every read of the minute: the first asking and its second try, and the one more with its own.
    answers(POLL, "c17-poll", "THE POLL'S CONTEXT", [limited(2), limited(2), limited(2), limited(2)]);
    const m = new ItemScreenModel(session, POLL, deps);
    m.refresh();
    await settle();
    await ticked(2_000);
    expect([readsOf(POLL), session.line.get()]).toEqual([2, "Too many requests: wait 2 s."]);
    // The line passes (2 s), and the one more read begins: it is refused, waited out by the session as any read is, and refused again.
    await ticked(2_000);
    expect([readsOf(POLL), session.line.get()]).toEqual([3, null]);
    await ticked(2_000);
    expect([readsOf(POLL), session.line.get(), m.view.get().screen?.item.context], "the item keeps hera's line, and stays without its context")
      .toEqual([4, "Too many requests: wait 2 s.", null]);
    // Half a minute of ticks and drawings: no third asking by itself, though hera would serve it now.
    for (let second = 0; second < 30; second += 1) await later(m, 1_000);
    expect([readsOf(POLL), m.view.get().screen?.item.context]).toEqual([4, null]);
    // John's own move asks, as it always did.
    m.next();
    await settle();
    m.previous();
    await settle();
    expect([m.view.get().id, readsOf(POLL), m.view.get().screen?.item.context]).toEqual([POLL, 5, "THE POLL'S CONTEXT"]);
    m.close();
  });

  it("theLaterReadIsDroppedWhenThePassLeavesTheItem", async () => {
    answers(POLL, "c17-poll", "THE POLL'S CONTEXT", [limited(2), limited(2)]);
    const m = new ItemScreenModel(session, POLL, deps);
    m.refresh();
    await settle();
    // The wait of the first drawing has had its time, so that the one timer left is the later read's.
    await clock.advance(SETTLE_MS);
    const timers = clock.pending;
    await ticked(2_000 - SETTLE_MS);
    expect([readsOf(POLL), session.line.get(), clock.pending]).toEqual([2, "Too many requests: wait 2 s.", timers + 1]);
    // John goes on a second later: the pass has left the item, and its later read with it.
    await ticked(1_000);
    m.next();
    await settle();
    // The one timer the model keeps now is the wait of the item that came: the later read's was cleared, and not left to find the pass elsewhere.
    expect([m.view.get().id, clock.pending]).toEqual([PERMISSION, timers + 1]);
    for (let second = 0; second < 30; second += 1) await later(m, 1_000);
    expect(readsOf(POLL), "nothing is read for an item the pass has left").toBe(2);
    m.close();

    // And a screen that goes takes its later read with it.
    await synced([item("c17-poll", { context: null }), item("permission-r8", { context: null }), item("notice-stall", { context: null })]);
    answers(POLL, "c17-poll", "THE POLL'S CONTEXT", [limited(2), limited(2)]);
    const gone = new ItemScreenModel(session, POLL, deps);
    gone.refresh();
    await settle();
    await clock.advance(SETTLE_MS);
    const before = clock.pending;
    await ticked(2_000 - SETTLE_MS);
    expect([readsOf(POLL), clock.pending]).toEqual([2, before + 1]);
    gone.close();
    expect(clock.pending).toBe(before);
    await ticked(5_000);
    expect(readsOf(POLL)).toBe(2);
  });

  it("anItemReadAheadThatIsRefusedAgainOnceItIsShownSaysHerasLineThenAndNoMore", async () => {
    answers(POLL, "c17-poll", "THE POLL'S CONTEXT", []);
    answers(PERMISSION, "permission-r8", "THE DIALOG'S CONTEXT", [limited(2), limited(1), limited(2), limited(2), limited(2), limited(2)]);
    const m = new ItemScreenModel(session, POLL, deps);
    m.refresh();
    await settle();
    await later(m, 2_000);
    expect([readsOf(PERMISSION), session.line.get()]).toEqual([2, null]);
    // Read ahead, it is asked by no timer, though hera named a wait of a second with its refusal.
    for (let second = 0; second < 10; second += 1) await later(m, 1_000);
    expect(readsOf(PERMISSION)).toBe(2);
    m.next();
    await settle();
    await ticked(2_000);
    expect([m.view.get().id, readsOf(PERMISSION), session.line.get()]).toEqual([PERMISSION, 4, "Too many requests: wait 2 s."]);
    // One new asking for its becoming the one shown; one more after hera's wait, now that John is looking at it, refused as the rest; and none after that.
    await ticked(2_000);
    await ticked(2_000);
    expect([readsOf(PERMISSION), session.line.get()]).toEqual([6, "Too many requests: wait 2 s."]);
    for (let second = 0; second < 30; second += 1) await later(m, 1_000);
    expect([readsOf(PERMISSION), m.view.get().screen?.item.context]).toEqual([6, null]);
    m.close();
  });
});

// A document's first moments, and a hidden page's return (app/arrival.ts):
// the engine is on its way to hera, not live yet, and a press made then
// waits for it. Until 2026-12-04 the screen said `Offline: sends within
// 10 min of reconnecting` over the options from its first drawing until the
// engine was live, at every load, and a risky answer pressed then was
// refused as one made offline.
describe("the item's screen while the page is on its way to hera", () => {
  const SENDS_LATER = "Offline: sends within 10 min of reconnecting";
  // The page was hidden and is shown again: the engine sets out, and is not live.
  function setOut(): void {
    live = false;
    session.connectionChanged("hidden", CONNECTION);
    session.connectionChanged("syncing", CONNECTION);
  }

  it("saysNothingOfOfflineUntilTheEngineFoundHeraOutOfReachOrTheBoundEnded", async () => {
    setOut();
    const m = await opened(POLL);
    expect([m.view.get().screen?.bar.type, m.view.get().screen?.offlineLine]).toEqual(["options", null]);
    session.connectionChanged("connecting", CONNECTION);
    m.refresh();
    expect(m.view.get().screen?.offlineLine).toBeNull();
    // The engine found hera out of reach: the line stands, as it always did, and through the engine's next try.
    session.connectionChanged("backoff", CONNECTION);
    m.refresh();
    expect(m.view.get().screen?.offlineLine).toBe(SENDS_LATER);
    session.connectionChanged("syncing", CONNECTION);
    m.refresh();
    expect(m.view.get().screen?.offlineLine).toBe(SENDS_LATER);
    // And where the engine says nothing for the whole bound, the line stands from the bound's end, at which the session's count moves and the screen looks again.
    setOut();
    m.refresh();
    expect(m.view.get().screen?.offlineLine).toBeNull();
    const looks: number[] = [];
    const end = session.changes.subscribe((count) => {
      looks.push(count);
      m.refresh();
    });
    await clock.advance(ARRIVAL_MS);
    expect([looks.length, m.view.get().screen?.offlineLine]).toEqual([1, SENDS_LATER]);
    end();
    m.close();
  });

  it("goesOnFromAnItemAnsweredThenAsFromAnyItAnsweredAndTheAnswerGoesWhenHeraIsHeard", async () => {
    setOut();
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    const m = await opened(POLL);
    const answering = m.tapOption("1");
    // At the press: the item is on its way, and the screen is on the next item of the pass; nothing was sent, and the strip says that the
    // answer waits for hera, with its Undo (the lead's ruling of 2026-12-05).
    const waits = session.flow.strip.get();
    expect([[...session.local.get().sending], m.view.get().id, waits?.text, waits?.undoable, waits?.target, posts()])
      .toEqual([[POLL], PERMISSION, "Waiting for hera \u00B7 File (2) only \u00B7 ares-pipeline \u00B7 Undo", true, POLL, []]);
    live = true;
    session.connectionChanged("live", CONNECTION);
    expect(await answering).toEqual({ type: "held", holdId: H });
    expect([posts().map((request) => request.path), session.flow.strip.get()?.undoable, m.view.get().id]).toEqual([[ANSWER], true, PERMISSION]);
    m.close();
  });

  // His Undo of an answer that waits so ends the wait with nothing sent, and the screen comes back to the item, his to answer again.
  it("theUndoOfAnAnswerThatWaitsForHeraBringsTheScreenBackToItsItemWithNothingSent", async () => {
    setOut();
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    const m = await opened(POLL);
    const answering = m.tapOption("1");
    expect([m.view.get().id, session.flow.strip.get()?.undoable]).toEqual([PERMISSION, true]);
    expect(await m.undo()).toEqual({ type: "undone" });
    expect((await answering)?.type).toBe("refused");
    await settle();
    expect([m.view.get().id, m.view.get().screen?.bar.type, [...session.local.get().sending], session.flow.strip.get(), posts(), m.view.get().earlier])
      .toEqual([POLL, "options", [], null, [], null]);
    // hera is heard: nothing of the answer he took back goes, and his next answer to the item is sent as any.
    live = true;
    session.connectionChanged("live", CONNECTION);
    await settle();
    expect(posts()).toEqual([]);
    await clock.advance(10 * SETTLE_MS);
    expect(await m.tapOption("2")).toEqual({ type: "held", holdId: H });
    expect(posts().map((request) => request.path)).toEqual([ANSWER]);
    m.close();
  });
});

// An item whose host hera cannot reach (C10.1 `hosts`; the audit of 2026-12-04). hera refuses every answer to it with `{host} unreachable: answer when
// it is back.`, and its own screen drew its answers live all the same. The screen's bar now says her line in the answers' place and offers none, by
// the health she last sent; and since the change comes by another hand, under whatever pointer rests on the bar, it is held still at each turn:
// answers he saw stand as he saw them, inert, with her line over the screen's head; and answers that come back wait the rest time, the list's time
// for a row another hand brought under a pointer at rest.
describe("the item screen's model: an item on a host hera cannot reach", () => {
  // hera's health with the poll's host reachable or not, as a change of the stream brings it.
  const hosts = (reachable: boolean): SyncChange => change({ health: decodeHealth(parseJson(JSON.stringify({ hosts: [
    { host: "hera", reachable, since: "2026-11-07T22:10:00.000Z", open_items: 3, blocking_items: 2 },
    { host: "clio", reachable: false, since: null, open_items: 0, blocking_items: 0 }] }))) });
  const LINE = "hera unreachable: answer when it is back.";

  it("theSessionSaysWhichHostsHeraCannotReachByTheHealthSheLastSent", async () => {
    expect([session.hostDown("hera"), session.hostDown("clio"), session.hostDown("no-such-host")]).toEqual([false, false, false]);
    await session.changed(hosts(false));
    expect([session.hostDown("hera"), session.hostDown("clio"), session.hostDown("no-such-host")]).toEqual([true, true, false]);
    await session.changed(hosts(true));
    expect([session.hostDown("hera"), session.hostDown("clio")]).toEqual([false, true]);
    // The model reads it at each drawing, and the pinned questions of a chat and of a detail the same way.
    expect(readText("src/core/item/screenModel.ts")).toContain("hostDown: this.#session.hostDown(item.asker.host), refusedRead: this.#session.refusedRead(item.id) });");
    expect(readText("src/core/chat/questions.ts")).toContain("hostDown: this.#session.hostDown(item.asker.host), refusedRead: this.#session.refusedRead(item.id) });");
  });

  it("anItemOpenedWhileItsHostIsAwayOffersNoAnswerAndItsAnswersWaitTheRestTimeWhenTheyCome", async () => {
    await session.changed(hosts(false));
    const m = await opened(POLL);
    const away = m.view.get();
    // Her line in the answers' place, the answers kept for their room, and nothing kept of a bar he saw: he saw none.
    expect([away.id, away.screen!.bar.type, away.screen!.bar.type === "unreachable" && away.screen!.bar.line, away.kept, away.waits]).toEqual([POLL, "unreachable", LINE, null, false]);
    expect(away.screen!.bar.type === "unreachable" && away.screen!.bar.answers?.buttons.map((button) => button.key)).toEqual(["1", "2", "3"]);
    // Nothing answers: no tap, no digit, no Return, and nothing was sent.
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    expect([await m.tapOption("1"), await m.key({ type: "choose", index: 0 }), await m.key({ type: "confirm" }), m.moreOptions(), posts().length]).toEqual([null, null, null, null, 0]);
    // The host is back, by hera's word: the answers are the bar, in the room that was kept for them, and wait from that drawing.
    await session.changed(hosts(true));
    m.refresh();
    const back = m.view.get();
    expect([back.screen!.bar.type, back.kept, back.waits]).toEqual(["options", null, true]);
    // Not for the settle time of any change alone: for the rest time, as a row another hand brought under a pointer at rest.
    expect([SETTLE_MS < REST_MS, REST_MS]).toEqual([true, 600]);
    await clock.advance(SETTLE_MS);
    expect([m.view.get().waits, await m.tapOption("1"), await m.key({ type: "choose", index: 0 }), posts().length]).toEqual([true, null, null, 0]);
    await clock.advance(REST_MS - SETTLE_MS - 1);
    expect([m.view.get().waits, await m.tapOption("1"), posts().length]).toEqual([true, null, 0]);
    await clock.advance(1);
    expect(m.view.get().waits).toBe(false);
    expect([await m.tapOption("1"), posts().length]).toEqual([{ type: "held", holdId: H }, 1]);
    m.close(); await settle();
  });

  it("theAnswersHeSawStandInertUnderHerLineWhenTheHostGoesAndAreHisAgainWhenItIsBack", async () => {
    const m = await opened(POLL);
    const live = m.view.get().screen!.bar;
    expect(live.type).toBe("options");
    // The host goes, by no press of his: the bar he saw is kept in its place, seen, and the bar the item has now is her line, which the screen lays over its head.
    await session.changed(hosts(false));
    m.refresh();
    const gone = m.view.get();
    expect([gone.screen!.bar.type, gone.screen!.bar.type === "unreachable" && gone.screen!.bar.line, gone.kept])
      .toEqual(["unreachable", LINE, { bar: live, armedKey: null, offlineLine: null, seen: true }]);
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    await clock.advance(REST_MS);
    expect([await m.tapOption("1"), await m.key({ type: "choose", index: 0 }), posts().length]).toEqual([null, null, 0]);
    // Drawn again while it is away, as at each change of the stream: the same.
    m.refresh();
    expect([m.view.get().screen!.bar.type, m.view.get().kept?.seen, m.view.get().kept?.bar]).toEqual(["unreachable", true, live]);
    // Back: the same answers, where they stood, his after the rest time.
    await session.changed(hosts(true));
    m.refresh();
    expect([m.view.get().screen!.bar.type, m.view.get().kept, m.view.get().waits, await m.tapOption("1"), posts().length]).toEqual(["options", null, true, null, 0]);
    await clock.advance(REST_MS);
    expect([m.view.get().waits, await m.tapOption("1"), posts().length]).toEqual([false, { type: "held", holdId: H }, 1]);
    m.close(); await settle();
  });
});

// CC-179; J202, John's word of 2026-12-09: "a set of checkboxes where I check all of the items that I want ... and then a submit button
// that submits the items that I've checked". A question of which hera says that several of its options may be chosen (`select`).
describe("the item screen's model: a question that takes several of its options", () => {
  const labels = (): string[] => session.stored(POLL)!.options!.map((one) => String(one.label));
  const checked = (): string[] => session.checks.checked(session.stored(POLL)!);

  beforeEach(async () => {
    await synced([item("c17-poll", { context: null, select: "many" }), item("permission-r8", { context: null }), item("notice-stall", { context: null })]);
    f.on("GET", wholeOf(POLL), whole("c17-poll", "More than one option may be chosen.", { select: "many" }));
  });

  it("aBoxIsCheckedByItsPressAndByItsDigitAndNothingIsSent", async () => {
    const m = await opened(POLL);
    const bar = m.view.get().screen!.bar;
    expect(bar.type === "options" && [bar.several, bar.buttons.map((one) => one.key)]).toEqual([true, ["1", "2", "3"]]);
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    // A digit checks its option's box, and again clears it; nothing is armed and nothing is sent.
    expect([await m.key({ type: "choose", index: 0 }), checked(), m.view.get().armedKey]).toEqual([null, ["1"], null]);
    expect([await m.key({ type: "choose", index: 0 }), checked()]).toEqual([null, []]);
    // A press on a box, which takes it while the screen's other controls wait; none for a key that is no option's.
    expect([m.toggleOption("3"), m.toggleOption("1"), m.toggleOption("9"), checked()]).toEqual([true, true, false, ["1", "3"]]);
    // No button of one option answers, and Return confirms nothing.
    expect([await m.tapOption("1"), await m.key({ type: "confirm" }), posts(), m.view.get().id]).toEqual([null, null, [], POLL]);
    // Under a screen pushed over the item no box changes.
    m.setCovered(true);
    expect([m.toggleOption("2"), checked()]).toEqual([false, ["1", "3"]]);
    m.close();
  });

  // The purge of Positron text (C1.6): the boxes of a question are kept by its words and its options' labels (item/checks.ts), and no
  // purge touched them, so that a Positron question's words stayed in the page's memory while it was hidden and its boxes stood checked
  // when he came back. They go at the purge, as its sheet's words do; a personal question's boxes are his still.
  it("aPositronQuestionsBoxesGoWhenThePageIsHiddenAndAPersonalQuestionsStay", async () => {
    await synced([item("c17-positron"), item("c17-poll", { context: null, select: "many" })]);
    const text = JSON.parse(fixture("positron-text")) as { title: string; ask: string; options: ItemOption[] };
    const sample = JSON.parse(fixture("c17-positron")) as { asker: Record<string, unknown> };
    f.on("GET", wholeOf(POLL), whole("c17-poll", "More than one option may be chosen.", { select: "many" }));
    f.on("GET", wholeOf(POSITRON), whole("c17-positron", "SHARD CONTEXT WORDS", { withheld: false, ask: text.ask, options: text.options, select: "many",
      asker: { ...sample.asker, title: text.title } }));
    session.setVisible(true);
    const m = await opened(POSITRON);
    await settle();
    await clock.advance(SETTLE_MS);
    const read = m.view.get().shown!.item, bar = m.view.get().screen!.bar;
    expect([read.positron, read.ask, bar.type === "options" && bar.several]).toEqual([true, text.ask, true]);
    expect([m.toggleOption("1"), m.toggleOption("2"), session.checks.checked(read)]).toEqual([true, true, ["1", "2"]]);
    session.checks.toggle(session.stored(POLL)!, "3");
    const told = session.checks.changes.get();
    // Hidden, which purges: nothing is kept of the Positron question's boxes, so that the same question, were it given again, has none
    // checked and none said to be cleared; the screens that draw boxes are told. The personal question's box stands.
    session.setVisible(false); m.refresh();
    await settle();
    expect([session.checks.checked(read), session.checks.cleared(read), checked(), session.checks.changes.get()]).toEqual([[], false, ["3"], told + 1]);
    // He comes back: the question is read whole again, no box of it is checked, and Submit sends nothing.
    session.setVisible(true);
    await settle();
    await clock.advance(SETTLE_MS);
    const again = m.view.get().shown!.item;
    f.on("POST", "/v1/items/" + POSITRON + "/answer", { status: 202, json: ACCEPTED });
    expect([again.ask, session.checks.checked(again), await m.submitChecked(), posts().filter((r) => r.path.endsWith("/answer")), checked()]).toEqual([text.ask, [], null, [], ["3"]]);
    m.close(); await settle();
  });

  it("submitSendsWhatIsCheckedOnceAndItsUndoBringsTheQuestionBackWithHisBoxes", async () => {
    const m = await opened(POLL);
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    // With no box checked Submit sends nothing.
    expect([await m.submitChecked(), posts()]).toEqual([null, []]);
    m.toggleOption("3");
    m.toggleOption("1");
    expect(await m.submitChecked()).toEqual({ type: "held", holdId: H });
    expect(posts()).toHaveLength(1);
    expect(sentBody()).toMatchObject({ choice: null, choices: ["1", "3"], condition: null, path: "screen" });
    // The strip names what he chose by its labels, joined; and the screen went on, as from any answer.
    const [first, , third] = labels();
    expect(session.flow.strip.get()?.text).toContain(L.optionSaid("1, 3", String(first) + ", " + String(third)));
    expect([m.view.get().id, session.stream.orderedIds]).toEqual([PERMISSION, [PERMISSION, NOTICE]]);
    // His Undo: the question is back, and his boxes are as he had them.
    f.on("DELETE", "/v1/holds/" + H, { status: 200, json: { hold_id: H, state: "cancelled", op: "answer", target: POLL } });
    expect(await m.undo()).toEqual({ type: "undone" });
    expect([m.view.get().id, checked(), posts().length]).toEqual([POLL, ["1", "3"], 1]);
    m.close();
  });

  // The send key, made on a focused box (ui/keys.ts): Submit by the path `keyboard`. Not for a risky or protected question, whose Submit is
  // his deliberate press on the screen (S6.7).
  it("theSendKeySubmitsTheCheckedBoxesOfARoutineQuestionAndOfNoRiskyOne", async () => {
    const m = await opened(POLL);
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    expect([await m.submitChecked("keyboard"), posts()]).toEqual([null, []]);
    m.toggleOption("2");
    expect(await m.submitChecked("keyboard")).toEqual({ type: "held", holdId: H });
    expect(sentBody()).toMatchObject({ choice: null, choices: ["2"], path: "keyboard" });
    m.close(); await settle();

    const risk = { level: "risky", rule: null, context_word: null };
    await synced([item("c17-poll", { context: null, select: "many", risk }), item("permission-r8", { context: null }), item("notice-stall", { context: null })]);
    f.on("GET", wholeOf(POLL), whole("c17-poll", "More than one option may be chosen.", { select: "many", risk }));
    const risky = await opened(POLL);
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    risky.toggleOption("2");
    expect([await risky.submitChecked("keyboard"), posts()]).toEqual([null, []]);
    expect(await risky.submitChecked()).toEqual({ type: "held", holdId: H });
    expect(sentBody()).toMatchObject({ choices: ["2"], path: "screen" });
    risky.close(); await settle();
  });

  it("anAnswerOfOneOptionIsRefusedForItAndOneOfSeveralForAnyOtherQuestionWithNothingSent", async () => {
    const m = await opened(POLL);
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    // Whatever names one option: a row's button, a swipe, a notification, a panel that keeps no boxes.
    expect(await session.flow.answer(fromItsRow(POLL), "1", null, "screen")).toEqual({ type: "refused", line: L.severalOnItsScreen });
    expect(await session.flow.answer(fromItsRow(POLL), "2", null, "swipe")).toEqual({ type: "refused", line: L.severalOnItsScreen });
    // Several for a question that takes one; no key; a key that is no option of the version, or twice, or out of the options' order.
    expect(await session.flow.answer(fromItsRow(PERMISSION), "1, 2", null, "screen", undefined, ["1", "2"])).toEqual({ type: "refused", line: L.severalChanged });
    for (const keys of [[], ["1", "9"], ["1", "1"], ["3", "1"]])
      expect(await session.flow.answer(fromItsRow(POLL), keys.join(", "), null, "screen", undefined, keys), keys.join()).toEqual({ type: "refused", line: L.severalChanged });
    expect(posts()).toEqual([]);
    // With hera out of reach it does not wait in the outbox: it is his to give when she is heard.
    session.connectionChanged("backoff", CONNECTION);
    live = false;
    m.refresh();
    m.toggleOption("2");
    expect(await m.submitChecked()).toEqual({ type: "refused", line: "Offline: answer it when hera is reachable." });
    expect([posts(), session.flow.marks.get().queued.size, checked(), m.view.get().id]).toEqual([[], 0, ["2"], POLL]);
    m.close();
  });

  // The lead's word of 2026-12-09: "an item that changes under him (hera re-serves it) keeps his checked boxes where the options are the
  // same and clears them, saying so, where they are not."
  it("aQuestionServedAnewKeepsHisBoxesWhereItsOptionsAreTheSameAndClearsThemSayingSoWhereTheyAreNot", async () => {
    const m = await opened(POLL);
    m.toggleOption("1");
    m.toggleOption("2");
    // The same options under another digest, its context other: the bar reads changed and takes no box; the new version has his boxes.
    const same = mirrored(item("c17-poll", { context: null, select: "many", rev: 2, display_digest: "1".repeat(64) }));
    await session.changed(changeWith(same)); m.refresh();
    expect([m.view.get().screen!.bar.type, m.toggleOption("3"), await m.submitChecked(), checked()]).toEqual(["changed", false, null, ["1", "2"]]);
    m.takeNewVersion();
    expect([m.view.get().screen!.bar.type, checked(), session.checks.cleared(session.stored(POLL)!)]).toEqual(["options", ["1", "2"], false]);
    // Other options under the same words: his boxes are of options that are no more, and are cleared; it is said until he checks one.
    const others = mirrored(item("c17-poll", { context: null, select: "many", rev: 3, display_digest: "2".repeat(64),
      options: same.options!.map((one) => ({ ...one, label: "Otherwise: " + String(one.label) })) }));
    await session.changed(changeWith(others)); m.refresh();
    m.takeNewVersion();
    expect([m.view.get().screen!.bar.type, checked(), session.checks.cleared(session.stored(POLL)!)]).toEqual(["options", [], true]);
    expect([m.toggleOption("3"), checked(), session.checks.cleared(session.stored(POLL)!), posts()]).toEqual([true, ["3"], false, []]);
    m.close(); await settle();
  });

  // The lead's word of 2026-12-09: at the gateway's deploy every open item is written once more, since it gains `select`: one event with
  // its rev one higher and nothing else of it changing. No row may move or read otherwise, no screen may say that its item changed, and no
  // box he has checked and no draft of his may go.
  it("anItemWrittenOnceMoreWithItsRevAndItsSelectAloneMovesNothingAndKeepsHisBoxesAndHisDraft", async () => {
    // A question of boxes, served again one rev on.
    const m = await opened(POLL);
    m.toggleOption("1");
    m.toggleOption("3");
    const rowOf = (id: string) => presentRow(session.stored(id)!, session.local.get(), T0, "UTC");
    const stood = { order: session.stream.orderedIds, row: rowOf(POLL), bar: m.view.get().screen!.bar, id: m.view.get().id, position: m.view.get().position };
    await session.changed(changeWith(mirrored(item("c17-poll", { context: null, select: "many", rev: 2 })))); m.refresh();
    expect({ order: session.stream.orderedIds, row: rowOf(POLL), bar: m.view.get().screen!.bar, id: m.view.get().id, position: m.view.get().position }).toEqual(stood);
    expect([session.stored(POLL)!.rev, m.view.get().kept, checked(), session.checks.cleared(session.stored(POLL)!)]).toEqual([2, null, ["1", "3"], false]);
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    await clock.advance(REST_MS);
    expect([await m.submitChecked(), sentBody().choices]).toEqual([{ type: "held", holdId: H }, ["1", "3"]]);
    m.close(); await settle();

    // A question of one option that hera held with no `select`, served again one rev on with `one`: his draft of a Reply stands, and the
    // screen offers its options as it did.
    await synced([item("c17-poll", { context: null }), item("permission-r8", { context: null }), item("notice-stall", { context: null })]);
    const one = await opened(POLL);
    const draft = new TextSheet(session.flow, "reply", () => one.view.get().shown);
    draft.type("half a thought");
    await settle();
    const before = { order: session.stream.orderedIds, row: rowOf(POLL), bar: one.view.get().screen!.bar, id: one.view.get().id, select: session.stored(POLL)!.select };
    await session.changed(changeWith(mirrored(item("c17-poll", { context: null, select: "one", rev: 2 })))); one.refresh();
    expect({ order: session.stream.orderedIds, row: rowOf(POLL), bar: one.view.get().screen!.bar, id: one.view.get().id, select: null }).toEqual(before);
    expect([session.stored(POLL)!.select, one.view.get().kept, new TextSheet(session.flow, "reply", () => one.view.get().shown).state.get().text]).toEqual(["one", null, "half a thought"]);
    draft.end();
    one.close(); await settle();
  });

  // C8.18: a step of a form that takes several is answered the same way. Until J223 it stayed on screen for its next step, as any step did; now the
  // screen goes on from it at Submit, as from any answer.
  it("aFormsStepThatTakesSeveralSendsItsCheckedOptionsAndTheScreenGoesOn", async () => {
    const form = { step: 1, steps: 3, review: false, questions: null };
    await synced([item("c17-poll", { context: null, select: "many", form }), item("permission-r8", { context: null }), item("notice-stall", { context: null })]);
    f.on("GET", wholeOf(POLL), whole("c17-poll", "More than one option may be chosen.", { select: "many", form }));
    const m = await opened(POLL);
    expect(m.view.get().screen!.content.step).toBe("Question 1 of 2");
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    m.toggleOption("1");
    m.toggleOption("3");
    expect(await m.submitChecked()).toEqual({ type: "held", holdId: H });
    expect(sentBody()).toMatchObject({ choice: null, choices: ["1", "3"] });
    // The list's top row shows at the press, with nothing kept of the boxes he pressed on, and the strip says what is on its way by the keys, joined.
    const on = m.view.get();
    expect([on.id, on.screen!.bar.type, on.kept]).toEqual([PERMISSION, "options", null]);
    const [first, , third] = labels();
    expect(session.flow.strip.get()?.text).toBe(L.chosenStep(L.optionSaid("1, 3", String(first) + ", " + String(third)), 1, 2, "ares-pipeline"));
    expect([await m.submitChecked(), m.toggleOption("2"), posts().length]).toEqual([null, false, 1]);
    m.close(); await settle();
  });
});

// A question of Pi's question bridge that asks one question of one choice and allows typed words too, as pi-ask-user's
// questions do unless the call says not (CC-226; John's J252 of 2026-12-21: "I want *any* poll question to always operate
// in the same, optimal fashion where the buttons are in the inbox and clicking an answer instantly begins sending it in
// the background and moves me then to the next item"). One tap answers it, from its bar and from its row, with its
// choice alone, and the screen goes on from it as from any answer, by the one rule of J104 and J223 (`#made`,
// `#takenElsewhere`). His own words are an answer of their own (his word of the same day: "It asks for an option
// selection OR an explanatory text"): `Submit custom response` puts the box of them in the bar's place, whose Send sends
// them alone. A note beside a choice is the editor's, behind `Answer with a note`; a skip is `Skip this question`.
describe("the item screen's model: a question of the bridge of one choice that allows typed words too (CC-226)", () => {
  const BRIDGE_ANSWER = "/v1/items/" + BRIDGE_ID + "/answer";
  const OPENING = "a".repeat(64);
  let asked: Item;

  // A session whose sync brought the bridge's question that allows `flags` (or the item `whole`), as a sync serves it to the
  // list, without the bridge's block and its context, and the fleet's permission dialog after it; hera serves the question
  // whole with the block, under the digest the page makes of it.
  async function syncedWith(flags: Partial<DirectQuestion>, whole?: Item): Promise<void> {
    asked = listable(whole ?? bridgeItem(direct("ask_user", [bridgeQuestion("Pick a sample", ["Alpha", "Beta"], flags)])));
    asked.display_digest = (await digestOfItem(asked))!;
    const row: Item = { ...asked, context: null };
    delete row.direct;
    await synced([row, item("permission-r8", { context: null })]);
    f.on("GET", wholeOf(BRIDGE_ID), { status: 200, json: { item: JSON.parse(JSON.stringify(asked)) as Record<string, unknown> } });
  }
  beforeEach(async () => {
    await syncedWith({ allowFreeform: true });
  });

  it("aTapOnItsBarAnswersWithTheChoiceAloneAndTheScreenGoesOnToTheNextItemAtThePress", async () => {
    const m = await opened(BRIDGE_ID);
    const v = m.view.get(), bar = v.screen!.bar;
    expect([v.id, v.position, bar.type, bar.type === "options" && [bar.custom, bar.note, bar.skips], v.opened, v.shown!.item.direct?.opening])
      .toEqual([BRIDGE_ID, "1 of 3", "options", [true, undefined, undefined], null, OPENING]);
    f.on("POST", BRIDGE_ANSWER, { status: 202, json: { ...ACCEPTED, target: BRIDGE_ID } });
    expect(await m.tapOption("2")).toEqual({ type: "held", holdId: H });
    // The answer of one option, bound to the question read whole, with no form of the editor's: hera sends that choice alone through the bridge.
    const body = sentBody();
    expect(body).toMatchObject({ choice: "2", condition: null, path: "screen", outbox: false, display_digest: asked.display_digest });
    expect(Object.keys(body)).not.toContain("form");
    // At the press, under the hold and its Undo: the next item shows, whole, and nothing of the bridge's question stands.
    const next = m.view.get();
    expect([next.id, next.opened, next.kept, next.closedOut, session.flow.strip.get()?.undoable]).toEqual([PERMISSION, null, null, false, true]);
    expect(posts()).toHaveLength(1);
    m.close(); await settle();
  });

  it("aTapOnItsRowTakesThePaneOnFromItAsAnAnswerFromAnyRowDoes", async () => {
    const m = await opened(BRIDGE_ID);
    f.on("POST", BRIDGE_ANSWER, { status: 202, json: { ...ACCEPTED, target: BRIDGE_ID } });
    const before = readsOf(BRIDGE_ID);
    // The row's copy lacks the bridge's block: the flow reads the question whole and answers that copy, at one tap.
    expect(await session.flow.answer(fromItsRow(BRIDGE_ID), "1", null, "screen")).toEqual({ type: "held", holdId: H });
    expect([readsOf(BRIDGE_ID) - before, sentBody()]).toEqual([1, expect.objectContaining({ choice: "1", path: "screen", display_digest: asked.display_digest })]);
    m.refresh();
    expect([m.view.get().id, m.view.get().closedOut]).toEqual([PERMISSION, false]);
    m.close(); await settle();
  });

  // CC-236. What he enters of the bridge's question, his words in the box or his answers in the bridge's editor, was its drawing's alone, and went
  // with it: at the Undo of its send, at a step to another item and at a host that hera lost for a moment. It is the session's to keep now
  // (`FormAnswers.entered`), and both are drawn from there (`entered`, `enter`).
  describe("what he has entered there", () => {
    const QUESTIONS = direct("ask_user", [bridgeQuestion("Pick a sample", ["Alpha", "Beta"]), bridgeQuestion("Say why", [], { allowFreeform: true })]);
    // hera's health with the host of the item reachable or not, as a change of the stream brings it.
    const hosts = (reachable: boolean): SyncChange => change({ health: decodeHealth(parseJson(JSON.stringify({ hosts: [
      { host: asked.asker.host, reachable, since: "2026-11-07T22:10:00.000Z", open_items: 3, blocking_items: 2 }] }))) });

    // `words` entered on the item that `m` shows, whose `send` sends them: they stand through each of the three.
    async function standThrough(m: ItemScreenModel, words: DirectAnswer[], send: () => Promise<unknown>): Promise<void> {
      m.enter(words);
      // J, and K.
      m.skip();
      expect([m.view.get().id, m.entered()]).toEqual([PERMISSION, null]);
      m.previous();
      await clock.advance(SETTLE_MS);
      expect([m.view.get().id, m.entered()]).toEqual([BRIDGE_ID, words]);
      // The host, lost and found again.
      await session.changed(hosts(false)); m.refresh();
      expect(m.view.get().screen!.bar.type).toBe("unreachable");
      await session.changed(hosts(true)); m.refresh();
      await clock.advance(REST_MS);
      expect([m.view.get().screen!.bar.type, m.entered()]).toEqual(["options", words]);
      // Sent, the screen gone on; and undone within the hold, the item his to answer again.
      f.on("POST", BRIDGE_ANSWER, { status: 202, json: { ...ACCEPTED, target: BRIDGE_ID } });
      f.on("DELETE", "/v1/holds/" + H, { status: 200, json: { hold_id: H, state: "cancelled", op: "answer", target: BRIDGE_ID } });
      const stood = session.stored(BRIDGE_ID)!;
      expect([await send(), m.view.get().id]).toEqual([{ type: "held", holdId: H }, PERMISSION]);
      await session.changed(changeWith({ ...stood, rev: stood.rev + 1, seq: stood.seq + 1, stream: null, state: "held" }));
      expect(await m.undo()).toEqual({ type: "undone" });
      await session.changed(changeWith({ ...stood, rev: stood.rev + 2, seq: stood.seq + 2 })); m.refresh();
      expect([m.view.get().id, m.entered()]).toEqual([BRIDGE_ID, words]);
      // Once the item has left the stream for good they are of nothing he can send.
      await session.changed(changeWith({ ...stood, rev: stood.rev + 3, seq: stood.seq + 3, stream: null, state: "answered" }));
      expect(session.forms.any()).toBe(false);
      m.close(); await settle();
    }

    it("hisWordsInTheBoxStandThroughAnUndoAStepAwayAndALostHost", async () => {
      const m = await opened(BRIDGE_ID);
      expect([m.openCustom(), m.entered()]).toEqual([true, null]);
      await standThrough(m, [{ text: "Gamma, please " }], async () => (m.view.get().opened === null && m.openCustom(), m.sendCustom("Gamma, please")));
    });

    it("hisAnswerInTheEditorOfAQuestionThatNoTapAnswersStandsThroughThemToo", async () => {
      await syncedWith({}, bridgeItem(direct("ask_user", [bridgeQuestion("Pick a sample", ["Alpha", "Beta"], { allowMultiple: true, allowComment: true })])));
      const m = await opened(BRIDGE_ID), words: DirectAnswer[] = [{ choices: ["1", "2"], comment: "As I said in the plan" }];
      await standThrough(m, words, () => m.submitDirect(m.view.get().shown!, words));
    });

    // Cancel drops what he entered with the box, as before; Escape only lets the box go (CC-236's first item), and it comes again as he left it.
    it("cancelDropsItAndEscapeKeepsIt", async () => {
      await syncedWith({ allowFreeform: true, allowComment: true });
      const m = await opened(BRIDGE_ID);
      const cases: ["openCustom" | "openEditor", DirectAnswer[]][] = [["openCustom", [{ text: "Gamma" }]], ["openEditor", [{ choices: ["1"], comment: "Only this once" }]]];
      for (const [open, words] of cases) {
        expect(m[open]()).toBe(true);
        m.enter(words);
        expect([m.shutOpened(), m.view.get().opened, m.view.get().waits, m.entered()], open).toEqual([true, null, true, words]);
        expect([m.shutOpened(), m.cancelOpened()], "neither stands").toEqual([false, false]);
        await clock.advance(SETTLE_MS);
        expect([m[open](), m.entered(), m.cancelOpened(), m.view.get().opened, m.entered(), session.forms.any()], open).toEqual([true, words, true, null, null, false]);
        await clock.advance(SETTLE_MS);
      }
      expect(posts()).toHaveLength(0);
      m.close(); await settle();
    });

    // A purge of Positron text, while the box of a Positron question stands open: the box is there again once the question is read again, and empty.
    it("aPurgeEmptiesAnOpenBoxOfAPositronQuestionToo", async () => {
      await syncedWith({}, bridgeItem(direct("ask_user", [bridgeQuestion("Pick a sample", ["Alpha", "Beta"], { allowFreeform: true })]), "routine", { positron: true }));
      session.setVisible(true);
      const m = await opened(BRIDGE_ID);
      await settle(); m.refresh();
      await clock.advance(SETTLE_MS);
      expect(m.openCustom()).toBe(true);
      m.enter([{ text: "Gamma" }]);
      expect([m.view.get().opened, m.entered(), session.forms.any()]).toEqual(["custom", [{ text: "Gamma" }], true]);
      session.purge();
      expect([m.entered(), session.forms.any()]).toEqual([null, false]);
      m.refresh(); await settle(); m.refresh();
      expect([m.view.get().id, m.view.get().opened, m.entered()]).toEqual([BRIDGE_ID, "custom", null]);
      m.close(); await settle();
    });

    it("aResyncThatListsTheItemNoLongerTakesIt", async () => {
      const m = await opened(BRIDGE_ID);
      m.enter([{ text: "Gamma" }]);
      const rest = [session.stored(PERMISSION)!];
      await session.changed(change({ resynced: true, items: rest.map((one) => one.id), snapshots: rest }));
      expect([session.forms.entered(asked), session.forms.any()]).toEqual([null, false]);
      m.close(); await settle();
    });
  });

  it("submitCustomResponsePutsTheBoxInTheBarsPlaceOnlyAtItsPressAndItsSendSendsHisWordsAlone", async () => {
    const m = await opened(BRIDGE_ID);
    expect(m.view.get().opened).toBeNull();                                           // no box until he presses for it
    expect(m.openEditor()).toBe(false);                                               // no note: the editor is not offered
    expect(m.openCustom()).toBe(true);
    const v = m.view.get();
    // Nothing is sent, and the box waits for nothing: nothing in it answers at a press.
    expect([v.id, v.opened, v.screen!.bar.type, v.waits, posts().length]).toEqual([BRIDGE_ID, "custom", "options", false, 0]);
    // A second press opens nothing more, and the bar's options, which are not drawn, answer nothing by a tap or a key.
    expect([m.openCustom(), await m.tapOption("1"), await m.key({ type: "choose", index: 0 }), await m.key({ type: "yes" }), await m.key({ type: "confirm" }),
      await m.skipQuestion(), posts().length, m.view.get().opened]).toEqual([false, null, null, null, null, null, 0, "custom"]);
    // No words, or words the question does not take, send nothing.
    expect([await m.sendCustom(""), await m.sendCustom(" Gamma"), await m.sendCustom("x".repeat(4001)), posts().length]).toEqual([null, null, null, 0]);
    // Send: his words alone, no choice, as the editor's whole answer of the version on screen, under the hold; the screen goes on as from any answer.
    f.on("POST", BRIDGE_ANSWER, { status: 202, json: { ...ACCEPTED, target: BRIDGE_ID } });
    expect(await m.sendCustom("Gamma, please\nand quickly")).toEqual({ type: "held", holdId: H });
    const body = sentBody();
    expect(body).toMatchObject({ choice: null, path: "screen", outbox: false, form: { v: 1, opening: OPENING } });
    expect((body["form"] as { answers: unknown }).answers).toEqual([{ text: "Gamma, please\nand quickly" }]);
    expect([m.view.get().id, m.view.get().opened, session.flow.strip.get()?.undoable]).toEqual([PERMISSION, null, true]);
    m.close(); await settle();
  });

  // Cancel (the second round of CC-226): the box goes, the bar comes back with its options and its control, and nothing is sent; the
  // box comes again at a press, empty. Nothing to cancel where no box or editor stands. The bar comes under the finger that pressed
  // Cancel, so it waits for the settle time first, as the sheet of every option does (its third round): the second tap of a double tap
  // on Cancel, which lands on an option, answers nothing. Once the wait is over the options answer at a tap as before.
  it("cancelPutsTheAnswerBarBackInTheBoxsPlaceWaitingAndSendsNothing", async () => {
    const m = await opened(BRIDGE_ID);
    expect(m.cancelOpened()).toBe(false);
    expect(m.openCustom()).toBe(true);
    f.on("POST", BRIDGE_ANSWER, { status: 202, json: { ...ACCEPTED, target: BRIDGE_ID } });
    expect(m.cancelOpened()).toBe(true);
    const v = m.view.get(), bar = v.screen!.bar;
    expect([v.id, v.opened, bar.type, bar.type === "options" && [bar.buttons.map((one) => one.key), bar.custom], v.waits, posts().length])
      .toEqual([BRIDGE_ID, null, "options", [["1", "2"], true], true, 0]);
    // The second tap of a double tap on Cancel, and a key meanwhile, answer nothing while the bar waits.
    expect([await m.tapOption("2"), await m.key({ type: "choose", index: 1 }), m.openCustom(), posts().length]).toEqual([null, null, false, 0]);
    expect([m.cancelOpened(), await m.sendCustom("Gamma"), posts().length]).toEqual([false, null, 0]);
    await clock.advance(SETTLE_MS);
    expect(m.view.get().waits).toBe(false);
    expect([m.openCustom(), m.cancelOpened(), m.view.get().opened, m.view.get().waits]).toEqual([true, true, null, true]);
    await clock.advance(SETTLE_MS);
    expect(await m.tapOption("2")).toEqual({ type: "held", holdId: H });
    expect([sentBody()["choice"], posts().length, m.view.get().id]).toEqual(["2", 1, PERMISSION]);
    m.close(); await settle();
  });

  it("cancelPutsTheAnswerBarBackInTheNoteEditorsPlace", async () => {
    await syncedWith({ allowComment: true });
    const m = await opened(BRIDGE_ID);
    expect([m.openEditor(), m.view.get().opened, m.cancelOpened(), m.view.get().opened, m.view.get().screen!.bar.type, m.view.get().waits, posts().length])
      .toEqual([true, "note", true, null, "options", true, 0]);
    expect([await m.tapOption("1"), posts().length]).toEqual([null, 0]);
    m.close(); await settle();
  });

  it("theBoxStandsOnlyWhileTheScreenShowsItsItemAndOnlyWhereTheBarOffersIt", async () => {
    const m = await opened(BRIDGE_ID);
    m.setCovered(true);
    expect([m.openCustom(), m.view.get().opened]).toEqual([false, null]);
    m.setCovered(false);
    expect(m.openCustom()).toBe(true);
    // J: the screen goes to the row under, whose bar offers no box, and the control there opens nothing.
    m.skip();
    await clock.advance(SETTLE_MS);
    expect([m.view.get().id, m.view.get().opened, m.openCustom(), await m.sendCustom("Gamma")]).toEqual([PERMISSION, null, false, null]);
    // Back to the bridge's question: its answer bar first, as at every coming of the screen to it.
    m.previous();
    await clock.advance(SETTLE_MS);
    expect([m.view.get().id, m.view.get().opened, m.view.get().screen!.bar.type]).toEqual([BRIDGE_ID, null, "options"]);
    expect(m.openCustom()).toBe(true);
    expect(posts()).toHaveLength(0);
    m.close(); await settle();
  });

  it("answerWithANotePutsTheEditorInTheBarsPlaceForAChoiceAndItsNote", async () => {
    await syncedWith({ allowComment: true });
    const m = await opened(BRIDGE_ID);
    const bar = m.view.get().screen!.bar;
    expect(bar.type === "options" && [bar.custom, bar.note, bar.skips]).toEqual([undefined, true, undefined]);
    expect([m.openCustom(), m.openEditor(), m.view.get().opened]).toEqual([false, true, "note"]);
    expect([await m.tapOption("1"), await m.sendCustom("Gamma"), posts().length]).toEqual([null, null, 0]);
    // The editor's Send, with no Review (J255): the choice and its note, sent at once; the screen goes on.
    f.on("POST", BRIDGE_ANSWER, { status: 202, json: { ...ACCEPTED, target: BRIDGE_ID } });
    expect(await m.submitDirect(m.view.get().shown!, [{ choices: ["1"], comment: "Only this once" }])).toEqual({ type: "held", holdId: H });
    expect((sentBody()["form"] as { answers: unknown }).answers).toEqual([{ choices: ["1"], comment: "Only this once" }]);
    expect(m.view.get().id).toBe(PERMISSION);
    m.close(); await settle();
  });

  it("skipThisQuestionAnswersItSkippedAtOnce", async () => {
    await syncedWith({ allowSkip: true });
    const m = await opened(BRIDGE_ID);
    const bar = m.view.get().screen!.bar;
    expect(bar.type === "options" && [bar.custom, bar.note, bar.skips]).toEqual([undefined, undefined, true]);
    f.on("POST", BRIDGE_ANSWER, { status: 202, json: { ...ACCEPTED, target: BRIDGE_ID } });
    expect(await m.skipQuestion()).toEqual({ type: "held", holdId: H });
    expect(sentBody()).toMatchObject({ choice: null, path: "screen", form: { v: 1, opening: OPENING, answers: [{ skip: true }] } });
    expect(m.view.get().id).toBe(PERMISSION);
    m.close(); await settle();
  });

  it("aQuestionThatAllowsNothingMoreOffersNoneOfTheThree", async () => {
    await syncedWith({});
    const m = await opened(BRIDGE_ID);
    const bar = m.view.get().screen!.bar;
    expect(bar.type === "options" && [bar.custom, bar.note, bar.skips]).toEqual([undefined, undefined, undefined]);
    expect([m.openCustom(), m.openEditor(), await m.skipQuestion(), await m.sendCustom("Gamma"), posts().length]).toEqual([false, false, null, null, 0]);
    m.close(); await settle();
  });

  // pi-goal-x's goal draft, risky (John's J254): its screen asks Review goal draft alone and offers none of the three; a tap on its bar is
  // that choice alone, as any question's of one choice, and hera adds the Completion auditor's Enabled herself (questionbridge.tapped).
  it("aGoalDraftsTapIsItsReviewsChoiceAloneAndTheScreenGoesOn", async () => {
    await syncedWith({}, bridgeItem(GOAL_DRAFT, "risky"));
    const m = await opened(BRIDGE_ID);
    const bar = m.view.get().screen!.bar;
    expect(bar.type === "options" && [bar.buttons.map((one) => one.label), bar.custom, bar.note, bar.skips])
      .toEqual([["Confirm", "Continue chatting", "Discard draft"], undefined, undefined, undefined]);
    f.on("POST", BRIDGE_ANSWER, { status: 202, json: { ...ACCEPTED, target: BRIDGE_ID } });
    expect(await m.tapOption("1")).toEqual({ type: "held", holdId: H });
    const body = sentBody();
    expect([body["choice"], body["path"], Object.keys(body).includes("form"), m.view.get().id]).toEqual(["1", "screen", false, PERMISSION]);
    m.close(); await settle();
  });
});
