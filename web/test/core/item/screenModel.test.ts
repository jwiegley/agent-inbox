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
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7".
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import { InboxSession } from "../../../src/core/app/session";
import { digestOfItem } from "../../../src/core/digest";
import { ItemScreenModel, leavesSomethingToReview } from "../../../src/core/item/screenModel";
import { GatewayClient } from "../../../src/core/net/client";
import type { Connection, SyncChange } from "../../../src/core/net/sync";
import { Cache } from "../../../src/core/store/cache";
import type { CacheSnapshot } from "../../../src/core/store/cache";
import { openDb } from "../../../src/core/store/db";
import { SettingsStore } from "../../../src/core/store/settings";
import { decodeItem } from "../../../src/core/wire/item";
import type { Item, ItemOption } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { decodeCounts } from "../../../src/core/wire/sync";
import { formatWireTime } from "../../../src/core/wire/time";
import { TestClock, settle } from "../../support/clock";
import { GENERATOR_B64URL, T0, scalarOneKey } from "../../support/keys";
import { TestChannel, TestLocks } from "../../support/locks";
import { fixture, webSample } from "../../support/node";
import { refusal } from "../../support/pages";
import { ScriptedFetch } from "../../support/scriptedFetch";
import type { Answer as Scripted } from "../../support/scriptedFetch";

const ORIGIN = "http://127.0.0.1:7444";
const DEVICE = "7c1e2b9a40d3";

// A decoded sample, with the keys of `overrides` in place of its own.
function item(name: string, overrides: Partial<Item> = {}): Item {
  return { ...decodeItem(parseJson(fixture(name))), ...overrides };
}

// The sample `name` as `GET /v1/items/<id>` serves it whole, with `context`, and the keys of `over` in place of its own.
function whole(name: string, context: string, over: Record<string, unknown> = {}): Scripted {
  return { status: 200, json: { item: { ...(JSON.parse(fixture(name)) as Record<string, unknown>), context, ...over } } };
}

// The three items of the cases, and the Positron poll.
const POLL = "qna:2b3b5c56de32", PERMISSION = "qna:4e7a1c9b0d2f", NOTICE = "page:0123456789abcdef0123456789abcdef", POSITRON = "qna:7d0e4b1c9a2f";
const ANSWER = "/v1/items/qna:2b3b5c56de32/answer";
const wholeOf = (id: string): string => "/v1/items/" + id;
const H = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b";
const ACCEPTED = { hold_id: H, due_at: "2026-11-07T22:20:08.000Z", op: "answer", target: POLL, answer_id: null, message_id: null, replayed: false, receipt: null };
const POLL_ASK = "Write the migration for file (2) only, or both?";

const COUNTS = decodeCounts(parseJson(JSON.stringify({ unread: 3, blocking: 2, rest: 1, badge: 2, check: 0, unreachable: {} })));
const NO_CACHE: CacheSnapshot = { cursor: 0, items: [], counts: null, health: null, roster: null, syncedAt: null };
const CONNECTION: Connection = { lastHeardMs: T0, lastSyncedMs: T0, refusalLine: null, clockOff: false, fault: null };

// A change that carries `part` and nothing else, as the engine makes one (net/sync.ts).
function change(part: Partial<SyncChange> = {}): SyncChange {
  return { items: [], snapshots: [], unread: [], messages: [], holds: [], counts: null, health: null, roster: null, fleet: null, audit: null, serverTime: null,
    resynced: false, revoked: false, ...part };
}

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

// A session over a scripted hera that is heard, whose sync brought `items`.
async function synced(items: Item[]): Promise<void> {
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
    channel: new TestChannel().port(), deviceId: DEVICE, timeZone: "UTC", now: clock.now });
  await session.start(NO_CACHE);
  session.connectionChanged("live", CONNECTION);
  await session.changed(page(items));
  await settle();
  deps = { now: clock.now, timeZone: "UTC", size: () => "standard", live: () => live, lastHeardMs: () => T0 };
}

beforeEach(async () => {
  await synced([item("c17-poll", { context: null }), item("permission-r8", { context: null }), item("notice-stall", { context: null })]);
});

describe("the item screen's model: the plan's own cases", () => {
  it("anItemIsLoadedWholeAndItsVersionIsWhatEveryWriteCarries", async () => {
    const m = new ItemScreenModel(session, "qna:2b3b5c56de32", deps); m.refresh(); await settle();
    const v = m.view.get();
    expect([v.id, v.position, v.screen!.content.context, v.screen!.bar.type, v.shown!.item.id]).toEqual(["qna:2b3b5c56de32", "1 of 3", "THE POLL'S CONTEXT", "options", "qna:2b3b5c56de32"]);
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    expect(await m.tapOption("1")).toEqual({ type: "held", holdId: H });
    expect(sentBody().display_digest).toBe("3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a");
    expect(m.view.get().id).toBe("qna:4e7a1c9b0d2f");                                 // the pass moved on while the hold runs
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
    const m = new ItemScreenModel(session, POLL, deps); m.refresh(); await settle();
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
    const m = new ItemScreenModel(session, "qna:4e7a1c9b0d2f", deps); m.refresh(); await settle();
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
    const m = new ItemScreenModel(session, "qna:4e7a1c9b0d2f", deps); m.refresh(); await settle();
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
    const m = new ItemScreenModel(session, "qna:4e7a1c9b0d2f", deps); m.refresh(); await settle();
    await m.key({ type: "yes" });
    await session.changed(changeWith(item("permission-r8", { rev: 2, display_digest: "1".repeat(64) }))); m.refresh();
    expect([m.view.get().screen!.bar.type, m.view.get().armedKey]).toEqual(["changed", null]);
    expect(await m.key({ type: "confirm" })).toBeNull();
    expect(f.requests.filter((r) => r.method === "POST")).toEqual([]);
    // Nor once John has taken the new version: the arming went with the screen it was made on.
    m.takeNewVersion();
    expect([m.view.get().screen!.bar.type, m.view.get().armedKey]).toEqual(["options", null]);
    expect(await m.key({ type: "confirm" })).toBeNull();
    expect(posts()).toEqual([]);
    await settle();
  });

  it("aDigitOnARoutineItemAnswersByTheKeyboardPath", async () => {
    const m = new ItemScreenModel(session, POLL, deps); m.refresh(); await settle();
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    expect(await m.key({ type: "choose", index: 1 })).toEqual({ type: "held", holdId: H });
    expect(sentBody()).toMatchObject({ choice: "2", path: "keyboard" });
    expect(posts()).toHaveLength(1);                                                  // at once: no key armed it first
    expect(m.view.get().armedKey).toBeNull();
  });

  it("after409ItemChangedTheItemIsReadAgainAndTheBarReadsChanged", async () => {
    const m = new ItemScreenModel(session, POLL, deps); m.refresh(); await settle();
    expect(readsOf(POLL)).toBe(1);
    f.on("POST", ANSWER, { status: 409, json: refusal("item_changed", "Item changed: look again.") });
    f.on("GET", wholeOf(POLL), whole("c17-poll", "THE POLL'S CONTEXT", { rev: 2, ask: "Write both migrations now?", display_digest: "1".repeat(64) }));
    expect(await m.tapOption("1")).toEqual({ type: "refused", line: "Item changed: look again." });
    await settle();
    const v = m.view.get();
    expect(readsOf(POLL)).toBe(2);                                                    // the whole read went again
    expect([v.id, v.screen!.bar.type, v.screen!.content.question]).toEqual([POLL, "changed", POLL_ASK]);   // still the question John read
    expect(v.shown!.item.ask).toBe(POLL_ASK);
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

  it("anUndoBringsThePassBackToTheItem", async () => {
    const m = new ItemScreenModel(session, POLL, deps); m.refresh(); await settle();
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    await m.tapOption("1");
    expect([m.view.get().id, session.stream.orderedIds]).toEqual([PERMISSION, [PERMISSION, NOTICE]]);
    f.on("DELETE", "/v1/holds/" + H, { status: 200, json: { hold_id: H, state: "cancelled", op: "answer", target: POLL } });
    expect(await m.undo()).toEqual({ type: "undone" });
    expect(session.stream.orderedIds).toEqual([POLL, PERMISSION, NOTICE]);            // the stream has the item again
    expect([m.view.get().id, m.view.get().position, m.view.get().screen!.bar.type]).toEqual([POLL, "1 of 3", "options"]);
  });

  it("thePassEndsOnTheLineThatAccountsForEverything", async () => {
    const m = new ItemScreenModel(session, POLL, deps); m.refresh(); await settle();
    expect(m.view.get().endLine).toBeNull();
    m.skip();
    expect([m.view.get().id, m.view.get().position, m.view.get().ahead]).toEqual([PERMISSION, "2 of 3", NOTICE]);
    m.skip(); m.skip();
    expect([m.view.get().id, m.view.get().screen, m.view.get().endLine]).toEqual([null, null, "End of stream \u00B7 3 skipped"]);
    expect(leavesSomethingToReview(m.view.get().endLine)).toBe(true);
    // The up chevron comes back from the end, to the order's last.
    m.previous();
    expect([m.view.get().id, m.view.get().endLine]).toEqual([NOTICE, null]);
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
    expect([m.view.get().screen!.bar.type, m.view.get().shown, m.view.get().positron, m.view.get().title]).toEqual(["loading", null, true, "Positron item"]);
    await settle();
    const v = m.view.get();
    expect([v.screen!.bar.type, v.screen!.content.question, v.screen!.content.context, v.shown!.item.ask, v.positron, v.title]).toEqual(
      ["options", "Retry the shard on gpu-7?", "SHARD CONTEXT WORDS", "Retry the shard on gpu-7?", true, "Positron item"]);
    session.purge(); m.refresh();
    expect([m.view.get().screen!.bar.type, m.view.get().shown, m.view.get().screen!.content.question, m.view.get().screen!.content.context]).toEqual(["loading", null, null, null]);
    await settle();
    m.close();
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
    expect([m.view.get().ahead, readsOf(POLL), readsOf(PERMISSION), readsOf(NOTICE)]).toEqual([PERMISSION, 1, 1, 0]);
    m.skip();
    expect(m.view.get().screen!.content.context).toBe("THE DIALOG'S CONTEXT");        // at once, with no read between
    await settle();
    expect([readsOf(PERMISSION), readsOf(NOTICE)]).toEqual([1, 1]);
  });

  // Mark read goes on as an answer does, and the pass counts the asker that still waits (S4.7, S5.7).
  it("markReadGoesOnAndTheTimeLogClosesEachItemWithWhatJohnDid", async () => {
    const m = new ItemScreenModel(session, POLL, deps); m.refresh(); await settle();
    f.on("POST", wholeOf(POLL) + "/read", { status: 202, json: { ...ACCEPTED, op: "read" } });
    expect(await m.markRead(false)).toEqual({ type: "held", holdId: H });
    expect(sentBody()).toMatchObject({ read: true, reason: "read" });
    expect(m.view.get().id).toBe(PERMISSION);
    m.skip();
    f.on("POST", wholeOf(NOTICE) + "/read", { status: 409, json: refusal("already_read", "Already read.") });
    // hera's refusal brings the item back on screen, and its record says he left it.
    expect(await m.markRead(true)).toEqual({ type: "refused", line: "Already read." });
    expect(m.view.get().id).toBe(NOTICE);
    m.close();
    await settle();
    expect((await session.timing.records(0)).map((record) => [record.item_id, record.outcome, record.key, record.path])).toEqual([
      [POLL, "read", null, null], [PERMISSION, "skipped", null, null], [NOTICE, "left", null, null], [NOTICE, "left", null, null]]);
  });

  // A tap answers a risky item under its hold, with no arming (S6.7); a key not on the bar, and a bar with no options, answer nothing.
  it("aTapAnswersARiskyItemAndNothingAnswersWhatTheBarDoesNotOffer", async () => {
    const m = new ItemScreenModel(session, PERMISSION, deps); m.refresh(); await settle();
    expect(await m.tapOption("2")).toBeNull();
    expect(await m.key({ type: "choose", index: 5 })).toBeNull();
    f.on("POST", wholeOf(PERMISSION) + "/answer", { status: 202, json: { ...ACCEPTED, target: PERMISSION } });
    expect((await m.tapOption("1"))!.type).toBe("held");
    expect(sentBody()).toMatchObject({ choice: "1", path: "screen" });
    expect(m.view.get().id).toBe(POLL);
    // The notice's bar offers no option.
    m.skip();
    expect([m.view.get().id, m.view.get().screen!.bar.type]).toEqual([NOTICE, "notice"]);
    expect([await m.tapOption("1"), await m.key({ type: "yes" }), await m.more(), await m.drop()]).toEqual([null, null, null, null]);
    expect(posts()).toHaveLength(1);
  });
});

describe("the item screen's model: the coordinator's rulings", () => {
  // Pre-flight ruling 3 (S5, SR2). hera sent an update of the item that could
  // not be read: the session marks its snapshot, at the `rev` the whole copy
  // has, and the screen shows the marked snapshot, which takes no answer,
  // whatever copy it holds.
  it("anUpdateThatCouldNotBeReadLeavesTheItemOnScreenUnanswerableUntilOneThatCan", async () => {
    const m = new ItemScreenModel(session, POLL, deps); m.refresh(); await settle();
    expect([m.view.get().screen!.bar.type, m.view.get().screen!.content.context, readsOf(POLL)]).toEqual(["options", "THE POLL'S CONTEXT", 1]);
    // The change names the item, brings no snapshot of it, and says that its latest word could not be read.
    await session.changed(change({ items: [POLL], unread: [POLL] })); m.refresh();
    expect([session.stored(POLL)!.superseded, session.stored(POLL)!.rev]).toEqual([true, 1]);
    expect(m.view.get().screen!.bar).toEqual({ type: "needsPane", reason: "Answer in the pane." });
    expect([m.view.get().id, m.view.get().screen!.content.question, m.view.get().shown!.item.superseded]).toEqual([POLL, POLL_ASK, true]);
    // Nothing answers it: no tap, no key, and not the flow, given the version on screen.
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    expect([await m.tapOption("1"), await m.key({ type: "choose", index: 0 }), await m.key({ type: "yes" }), await m.key({ type: "confirm" })]).toEqual([null, null, null, null]);
    expect(await session.flow.answer(m.view.get().shown!, "1", null, "screen")).toEqual({ type: "refused", line: "Answer in the pane." });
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
    const m = new ItemScreenModel(session, draft.id, deps); m.refresh(); await settle();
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
    expect([v.id, v.screen!.bar, v.shown!.item.superseded]).toEqual([POLL, { type: "needsPane", reason: "Answer in the pane." }, true]);
    f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
    expect([await m.tapOption("1"), await m.key({ type: "choose", index: 0 }), await m.key({ type: "confirm" })]).toEqual([null, null, null]);
    await settle();
    expect(posts()).toEqual([]);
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
    const m = new ItemScreenModel(session, POLL, deps); m.refresh(); await settle();
    f.on("POST", CHAT, taken);
    expect(await m.chatAboutThis()).toEqual({ result: { type: "held", holdId: H }, chatId: POLL_CHAT, asksCommand: false });
    expect(sentBody()).toMatchObject({ text: null, as_command: false, display_digest: "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a" });
    expect([session.line.get(), m.view.get().id]).toEqual([null, POLL]);              // the item stays: the chat is pushed over it
  });

  // The flow leaves the line of a Chat about this that was not sent to the
  // screen that asked (answerFlow.ts, `#showUnsent`): hera's refusal, and a
  // tap while hera is not heard, show on the session's passing line.
  it("aRefusedChatAboutThisSaysWhyOnTheSessionsLine", async () => {
    const m = new ItemScreenModel(session, POLL, deps); m.refresh(); await settle();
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
    const m = new ItemScreenModel(session, POLL, deps); m.refresh(); await settle();
    f.on("POST", CHAT, { status: 202, json: {} });
    expect((await m.chatAboutThis())!.result).toEqual({ type: "uncertain", line: UNCERTAIN });
    expect([session.flow.strip.get()?.text, session.line.get()]).toEqual([UNCERTAIN, null]);
    // Again, on a session of its own: while the chat's call is out, John answers the dialog, whose strip offers Undo.
    await synced([item("c17-poll-r6", { context: null }), item("permission-r8", { context: null })]);
    f.on("GET", wholeOf(POLL), whole("c17-poll-r6", "THE POLL'S CONTEXT"));
    const again = new ItemScreenModel(session, POLL, deps); again.refresh(); await settle();
    let answers: (answer: Scripted) => void = () => undefined;
    f.on("POST", CHAT, () => new Promise<Scripted>((resolve) => { answers = resolve; }));
    const asked = again.chatAboutThis();
    await settle();
    expect(posts().map((r) => r.path)).toEqual([CHAT]);
    again.skip();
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
    m.skip(); m.skip(); m.skip();
    expect([m.view.get().id, await m.chatAboutThis()]).toEqual([null, null]);
    expect([posts(), session.line.get()]).toEqual([[], null]);
  });
});
