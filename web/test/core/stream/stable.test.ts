// The list as it stands while it is shown (J91, the owner's ruling of
// 2026-12-01; src/core/stream/stable.ts): what is drawn never moves, never
// changes its size, and never has anything put above it. Each test is over
// a real StreamModel on the sample stream-basic, its events read by
// decodeEvent as a sync serves them, and asks one thing of the list: where
// each row stands after something happened, and what it reads.
import { describe, expect, it } from "vitest";
import * as L from "../../../src/core/lines";
import { NO_MARKS } from "../../../src/core/stream/local";
import type { LocalState, Run } from "../../../src/core/stream/local";
import { StreamModel } from "../../../src/core/stream/model";
import { GATHER_MS, LOOK_AGAIN_MS, READY_WAIT_MS, REASON_WAIT_MS, shapeOf, StableStream } from "../../../src/core/stream/stable";
import type { ItemSlot, Slot, StableRows } from "../../../src/core/stream/stable";
import { presentRow } from "../../../src/core/stream/row";
import { rowActions } from "../../../src/core/stream/rowActions";
import { decodeEvent } from "../../../src/core/wire/events";
import { decodeHealth } from "../../../src/core/wire/health";
import type { Health } from "../../../src/core/wire/health";
import type { Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import type { JsonValue } from "../../../src/core/wire/json";
import { decodeCounts } from "../../../src/core/wire/sync";
import { formatWireTime } from "../../../src/core/wire/time";
import { T0 } from "../../support/keys";
import { fixture } from "../../support/node";
import { itemEvent } from "../../support/pages";

const BASIC = parseJson(fixture("stream-basic")) as { events: { seq: number; item: string }[]; counts: JsonValue; health: JsonValue };

function basicItems(): Item[] {
  return BASIC.events.map((entry) => {
    const event = decodeEvent(parseJson(JSON.stringify(itemEvent(entry.seq, entry.item, { context: null }))));
    if (event.payload.type !== "item") throw new Error("the sample " + entry.item + " did not read as an item");
    return event.payload.item;
  });
}

function basicHealth(): Health {
  return decodeHealth(BASIC.health);
}

const LA = "America/Los_Angeles";
const poll = "qna:2b3b5c56de32", yesno = "qna:4a5b6c7d8e9f";

function marks(of: { sending?: string[]; queued?: string[]; notSent?: Partial<Record<Run, number>>; lines?: [string, string][] }): LocalState {
  return { ...NO_MARKS, sending: new Set(of.sending ?? []), queued: new Set(of.queued ?? []), notSent: { blocking: of.notSent?.blocking ?? 0, rest: of.notSent?.rest ?? 0 },
    sendingLines: new Map(of.lines ?? []) };
}

// A model, a list over it, and what a test changes between two takings.
class Bench {
  readonly model = new StreamModel(() => T0);
  readonly list = new StableStream();
  items = basicItems();
  local: LocalState = NO_MARKS;
  health: Health | null = null;
  now = T0;
  settled = true;
  copies = new Map<string, Item>();
  stored = new Map<string, Item>();
  // The ids of the items whose text is on its way.
  coming = new Set<string>();

  take(): StableRows {
    this.model.update(this.items, decodeCounts(BASIC.counts), this.health, this.local);
    return this.list.take({
      sections: this.model.view.get().sections, local: this.local, fullSwipe: true, nowMs: this.now, timeZone: LA, settled: this.settled,
      shown: (item) => this.copies.get(item.id) ?? item, ready: (item) => !this.coming.has(item.id), stored: (id) => this.stored.get(id) ?? null,
    });
  }

  // The item `id` as the bench holds it, changed by `change`.
  alter(id: string, change: (item: Item) => Item): void {
    this.items = this.items.map((item) => (item.id === id ? change(item) : item));
  }

  // The item `id` leaves the stream, with `reason` as hera wrote it where one is given.
  leave(id: string, reason: string | null): void {
    const item = this.items.find((one) => one.id === id);
    if (item === undefined) throw new Error("no item " + id);
    this.items = this.items.filter((one) => one.id !== id);
    this.stored.set(id, { ...item, stream: null, reason: reason === null ? null : { code: "answered_in_pane", text: reason, at: formatWireTime(T0) } });
  }

  // The item `id` leaves the stream under a write that hera holds: its snapshot is in the state `held`.
  hold(id: string): void {
    this.leave(id, null);
    const left = this.stored.get(id);
    if (left !== undefined) this.stored.set(id, { ...left, state: "held" });
  }

  // The hold on the item `id` is over and its write applied: hera's snapshot of it is answered, with `reason` where one is written.
  applied(id: string, reason: string | null): void {
    const left = this.stored.get(id);
    if (left === undefined) throw new Error("no item " + id + " has left");
    this.stored.set(id, { ...left, state: "answered", reason: reason === null ? null : { code: "answered", text: reason, at: formatWireTime(T0) } });
  }

  // hera's snapshot of the item `id`, out of the stream in the state `state`, its answer's receipt `receipt`, and `reason` where one is
  // written: an answer of John's that hera has, as it stands (J90).
  kept(id: string, state: string, receipt: { state: string; code: string | null; text: string }, reason: string | null): void {
    const item = this.items.find((one) => one.id === id) ?? this.stored.get(id);
    if (item === undefined) throw new Error("no item " + id);
    this.items = this.items.filter((one) => one.id !== id);
    const at = formatWireTime(T0);
    this.stored.set(id, { ...item, stream: null, state, reason: reason === null ? null : { code: "not_delivered", text: reason, at },
      answer: { answer_id: null, by: "app", device_id: "0123456789ab", via: null, path: "screen", choice: "1", condition: null, text: null, given_at: at, hold_id: null, due_at: null,
        receipt: { ...receipt, at }, decision: null } });
  }

  // hera's last version of the item `id`, which has left the stream already, comes with `reason`.
  reasoned(id: string, reason: string): void {
    const item = this.stored.get(id);
    if (item === undefined) throw new Error("no item " + id + " has left");
    this.stored.set(id, { ...item, reason: { code: "answered_in_pane", text: reason, at: formatWireTime(T0) } });
  }
}

// Every row at the list's own level, in the order drawn: the sections', then what came since.
function all(rows: StableRows): Slot[] {
  return [...rows.sections.flatMap((one) => one.slots), ...rows.appended];
}

// The keys of the rows at the list's own level, in the order drawn.
function keys(rows: StableRows): string[] {
  return all(rows).map((slot) => slot.key);
}

function slotOf(rows: StableRows, key: string): ItemSlot {
  const found = all(rows).flatMap((slot) => (slot.type === "item" ? [slot] : slot.type === "group" ? slot.items : [])).find((slot) => slot.key === key);
  if (found === undefined) throw new Error("no row " + key);
  return found;
}

// A later version of `item`: another digest, and its ask in other words.
function changed(item: Item): Item {
  return { ...item, rev: item.rev + 1, ask: "Another question altogether?", display_digest: "sha256:" + "ab".repeat(32) };
}

describe("the list while it is shown (J91)", () => {
  it("theFreshOpenIsTheModelsRowsEachSectionInItsOrder", () => {
    const bench = new Bench();
    const view = (): string[] => {
      const sections = bench.model.view.get().sections;
      return [...sections.questions, ...sections.chats, ...sections.notices].flatMap((row) => (row.type === "item" ? [row.item.id + "#1"] : []));
    };
    const drawn = bench.take();
    expect(drawn.gathering).toBe(false);
    expect(drawn.appended).toEqual([]);
    expect(keys(drawn)).toEqual(view());
    expect(drawn.sections.map((one) => one.section)).toEqual(["questions", "chats", "notices"].filter((section) => drawn.sections.some((one) => one.section === section)));
    for (const slot of all(drawn)) if (slot.type === "item") expect([slot.key, slot.state]).toEqual([slot.key, { type: "live" }]);
  });

  it("anArrivalComesAfterEverythingDrawnWhereverItWouldSort", () => {
    const bench = new Bench();
    const first = basicItems()[0]!;
    // The newest item of the sample is held back, and comes while the list is shown.
    bench.items = bench.items.filter((item) => item.id !== poll);
    const before = keys(bench.take());
    expect(before).not.toContain(poll + "#1");
    bench.items = basicItems();
    const after = bench.take();
    expect(keys(after).slice(0, before.length), "every row drawn stands where it stood").toEqual(before);
    expect(after.appended.map((slot) => slot.key)).toEqual([poll + "#1"]);
    // A second arrival, an older one than everything, comes after the first all the same.
    const older: Item = { ...first, id: "qna:0123456789ab", since: "2020-01-01T00:00:00.000Z", tag: "0123456789abcdef" };
    bench.items = [...bench.items, older];
    const last = bench.take();
    expect(keys(last).slice(0, before.length)).toEqual(before);
    expect(last.appended.map((slot) => slot.key)).toEqual([poll + "#1", older.id + "#1"]);
  });

  it("aRowWhoseItemLeftStaysWhereItIsClosedUnderHerasReason", () => {
    const bench = new Bench();
    const before = bench.take();
    const was = slotOf(before, poll + "#1");
    bench.leave(poll, "Answered at the terminal: 2");
    const after = bench.take();
    expect(keys(after)).toEqual(keys(before));
    const closed = slotOf(after, poll + "#1");
    expect(closed.state).toEqual({ type: "closed", line: "Answered at the terminal: 2" });
    // It is drawn of what it was drawn of: the same words, the same actions, the same shape.
    expect([closed.row, closed.actions, closed.shape]).toEqual([was.row, was.actions, was.shape]);
    // With no reason given, it says that it is closed.
    bench.leave(yesno, null);
    expect(slotOf(bench.take(), yesno + "#1").state).toEqual({ type: "closed", line: L.rowClosed });
  });

  it("aClosedRowsLineFollowsHerasWordOfItsItemForAWhileAndNoLaterRowsWord", () => {
    const bench = new Bench();
    const before = keys(bench.take());
    // The item leaves, as at hera's receipt of this device's own answer, and no reason is written yet.
    bench.leave(poll, null);
    expect(slotOf(bench.take(), poll + "#1").state).toEqual({ type: "closed", line: L.rowClosed });
    // The reason comes: the row's one line reads it, where the row stands.
    bench.reasoned(poll, "Answered 1");
    const after = bench.take();
    expect(keys(after)).toEqual(before);
    expect(slotOf(after, poll + "#1").state).toEqual({ type: "closed", line: "Answered 1" });
    // The line follows hera's newest word of the item for a while (REASON_WAIT_MS), and then no more.
    bench.reasoned(poll, "Answered 1 \u00B7 5 s");
    expect(slotOf(bench.take(), poll + "#1").state).toEqual({ type: "closed", line: "Answered 1 \u00B7 5 s" });
    expect(bench.list.waitsFor(bench.now)).toBe(LOOK_AGAIN_MS);
    bench.now += REASON_WAIT_MS;
    bench.take();
    expect(bench.list.waitsFor(bench.now)).toBeNull();
    bench.reasoned(poll, "Withdrawn");
    expect(slotOf(bench.take(), poll + "#1").state).toEqual({ type: "closed", line: "Answered 1 \u00B7 5 s" });

    // A row closed with no reason whose item came back: what closes the item's next row is that row's reason alone.
    bench.leave(yesno, null);
    bench.take();
    bench.items = [...bench.items, ...basicItems().filter((item) => item.id === yesno)];
    expect(bench.take().appended.map((slot) => slot.key)).toEqual([yesno + "#2"]);
    bench.leave(yesno, "Answered at the terminal: no");
    const last = bench.take();
    expect(slotOf(last, yesno + "#1").state).toEqual({ type: "closed", line: L.rowClosed });
    expect(slotOf(last, yesno + "#2").state).toEqual({ type: "closed", line: "Answered at the terminal: no" });
  });

  it("aRowWhoseWriteHeraHoldsWaitsOnWhereItStandsAndIsLiveAgainThereOnceItIsUndone", () => {
    const bench = new Bench();
    const before = bench.take();
    // The Mark read is on its way, then hera has it and holds it: the item is out of the stream, in the state `held`, its mark of a write on its
    // way gone with that snapshot.
    bench.local = marks({ sending: [poll], lines: [[poll, "Marked read"]] });
    bench.take();
    bench.hold(poll);
    bench.local = NO_MARKS;
    const waiting = bench.take();
    expect(keys(waiting)).toEqual(keys(before));
    expect(slotOf(waiting, poll + "#1").state).toEqual({ type: "pending", line: "Marked read" });
    // The list is taken again while the row waits, for the hold's end moves nothing the screen draws by.
    expect(bench.list.waitsFor(bench.now)).toBe(LOOK_AGAIN_MS);
    // Undone: the item is back as it was, and the row is live where it stood, with nothing at the end.
    bench.items = basicItems();
    const back = bench.take();
    expect(keys(back)).toEqual(keys(before));
    expect(slotOf(back, poll + "#1")).toEqual(slotOf(before, poll + "#1"));
    expect(bench.list.waitsFor(bench.now)).toBeNull();

    // A hold this device knows no write for, as another device's: the row waits under the list's own line. Its time passes with nothing undone,
    // and the row is closed where it stands, under hera's reason once that is in hand.
    bench.hold(yesno);
    expect(slotOf(bench.take(), yesno + "#1").state).toEqual({ type: "pending", line: L.rowHeld });
    bench.applied(yesno, null);
    expect(slotOf(bench.take(), yesno + "#1").state).toEqual({ type: "closed", line: L.rowClosed });
    expect(bench.list.waitsFor(bench.now)).toBe(LOOK_AGAIN_MS);
    bench.applied(yesno, "Answered: no");
    expect(slotOf(bench.take(), yesno + "#1").state).toEqual({ type: "closed", line: "Answered: no" });
    bench.now += REASON_WAIT_MS;
    bench.take();
    expect(bench.list.waitsFor(bench.now)).toBeNull();
    // A reason that has not come within its time is looked for no more.
    bench.leave(poll, null);
    bench.take();
    expect(bench.list.waitsFor(bench.now)).toBe(LOOK_AGAIN_MS);
    bench.now += REASON_WAIT_MS;
    bench.take();
    expect(bench.list.waitsFor(bench.now)).toBeNull();
    bench.reasoned(poll, "Answered 1");
    expect(slotOf(bench.take(), poll + "#1").state).toEqual({ type: "closed", line: L.rowClosed });
  });

  // J90 (C8.21): an answer of John's that could not be delivered is kept, and hera tries again by itself. The question is
  // out of the stream throughout, so its row stays closed where it stood, and its one line follows the answer's receipt.
  it("anAnswerThatIsKeptReadsSoOnItsClosedRowUntilItIsDeliveredOrItsTriesEnd", () => {
    const retrying = "Answered 1, not delivered yet: a menu or a draft is open in the session; trying again";
    const bench = new Bench();
    const before = keys(bench.take());
    // The answer is on its way, and then hera keeps it: the item is `delivering`, with no reason, its receipt `retrying`.
    bench.local = marks({ sending: [poll], lines: [[poll, "Sending 1"]] });
    expect(slotOf(bench.take(), poll + "#1").state).toEqual({ type: "pending", line: "Sending 1" });
    bench.kept(poll, "delivering", { state: "retrying", code: "box_open", text: retrying }, null);
    bench.local = NO_MARKS;
    const waiting = bench.take();
    expect(keys(waiting)).toEqual(before);
    expect(slotOf(waiting, poll + "#1").state).toEqual({ type: "closed", line: retrying });
    // It is looked at again for as long as hera keeps the answer, however long that is.
    bench.now += 5 * REASON_WAIT_MS;
    bench.take();
    expect(bench.list.waitsFor(bench.now)).toBe(LOOK_AGAIN_MS);
    // A try: the item is `sending` for its length, and the row is closed still, under the same words.
    bench.kept(poll, "sending", { state: "retrying", code: "box_open", text: retrying }, null);
    expect(slotOf(bench.take(), poll + "#1").state).toEqual({ type: "closed", line: retrying });
    // The try lands: hera's reason is the row's line, and the row is looked at no longer than any closed row.
    bench.kept(poll, "answered", { state: "recorded", code: null, text: "\u2713 Recorded" }, "Answered 1 \u00B7 6 min");
    expect(slotOf(bench.take(), poll + "#1").state).toEqual({ type: "closed", line: "Answered 1 \u00B7 6 min" });
    bench.now += REASON_WAIT_MS;
    bench.take();
    expect(bench.list.waitsFor(bench.now)).toBeNull();

    // And an answer whose tries end: `undelivered`, under hera's reason. The question does not come back by itself; where John
    // has it opened again, by the notice's Answer differently, it comes as any arrival, at the end, and the closed row stays.
    const lost = "Not delivered: a menu or a draft is open in the session";
    bench.kept(yesno, "delivering", { state: "retrying", code: "box_open", text: retrying }, null);
    expect(slotOf(bench.take(), yesno + "#1").state).toEqual({ type: "closed", line: retrying });
    bench.kept(yesno, "undelivered", { state: "undelivered", code: "box_open", text: lost }, lost);
    const ended = bench.take();
    expect(keys(ended)).toEqual(before);
    expect(slotOf(ended, yesno + "#1").state).toEqual({ type: "closed", line: lost });
    bench.items = [...bench.items, ...basicItems().filter((item) => item.id === yesno)];
    const again = bench.take();
    expect(keys(again).slice(0, before.length)).toEqual(before);
    expect([slotOf(again, yesno + "#1").state, again.appended.map((slot) => [slot.key, slot.type === "item" ? slot.state.type : null])])
      .toEqual([{ type: "closed", line: lost }, [[yesno + "#2", "live"]]]);
  });

  it("aClosedRowNeverOpensAgainAndItsItemComesBackAtTheEnd", () => {
    const bench = new Bench();
    const before = keys(bench.take());
    bench.leave(poll, "Answered at the terminal: 2");
    bench.take();
    // The item is back in the stream, as it was.
    bench.items = basicItems();
    const after = bench.take();
    expect(keys(after).slice(0, before.length)).toEqual(before);
    expect(slotOf(after, poll + "#1").state.type).toBe("closed");
    expect(after.appended.map((slot) => slot.key)).toEqual([poll + "#2"]);
    expect(bench.list.nthOf(poll)).toBe(2);
  });

  it("aRowWhoseItemChangedIsClosedInPlaceAndTheNewVersionComesAtTheEnd", () => {
    const bench = new Bench();
    const before = bench.take();
    const was = slotOf(before, poll + "#1");
    bench.alter(poll, changed);
    const after = bench.take();
    expect(keys(after).slice(0, keys(before).length)).toEqual(keys(before));
    const closed = slotOf(after, poll + "#1");
    expect(closed.state).toEqual({ type: "closed", line: L.rowChanged });
    expect(closed.row, "the closed row keeps the words John read").toEqual(was.row);
    const fresh = slotOf(after, poll + "#2");
    expect([fresh.state, fresh.row.line, after.appended.map((slot) => slot.key)]).toEqual([{ type: "live" }, "Another question altogether?", [poll + "#2"]]);
  });

  it("aChangeThatLeavesTheRowsBoxAsItIsUpdatesItsWordsInPlace", () => {
    const bench = new Bench();
    const before = bench.take();
    // A day on, the age reads another word, and nothing else of the row changed.
    bench.now = T0 + 86_400_000;
    bench.alter(poll, (item) => ({ ...item, rev: item.rev + 1 }));
    const after = bench.take();
    expect(keys(after)).toEqual(keys(before));
    expect(after.appended).toEqual([]);
    const row = slotOf(after, poll + "#1");
    expect(row.state).toEqual({ type: "live" });
    expect(row.row.age).not.toBe(slotOf(before, poll + "#1").row.age);
    expect(row.item.rev).toBe(slotOf(before, poll + "#1").item.rev + 1);
  });

  // hera says a question it has just read a second time, under another digest and in the same words: the row reads to the letter what it read, so
  // it stays as it is, and an answer from it is made on the version hera holds.
  it("aVersionThatDiffersInNothingTheRowShowsIsTakenWhereTheRowStands", () => {
    const bench = new Bench();
    const before = bench.take();
    bench.alter(poll, (item) => ({ ...item, rev: item.rev + 1, display_digest: "cd".repeat(32) }));
    const after = bench.take();
    expect([keys(after), after.appended]).toEqual([keys(before), []]);
    const row = slotOf(after, poll + "#1");
    expect([row.state, row.item.display_digest, row.row]).toEqual([{ type: "live" }, "cd".repeat(32), slotOf(before, poll + "#1").row]);
    expect(bench.list.nthOf(poll)).toBe(1);
    // The run hera puts the item in is a mark of the row's, which takes no room: it follows where the row stands.
    const run = row.run === "blocking" ? "rest" : "blocking";
    bench.alter(poll, (item) => ({ ...item, rev: item.rev + 1, stream: run }));
    expect([slotOf(bench.take(), poll + "#1").run, bench.list.nthOf(poll)]).toEqual([run, 1]);
  });

  it("aRowThisDevicesWriteTookIsPendingAndIsLiveAgainWhereTheWriteIsUndone", () => {
    const bench = new Bench();
    const before = bench.take();
    const was = slotOf(before, poll + "#1");
    bench.local = marks({ sending: [poll], lines: [[poll, "Sending 2"]] });
    const sent = bench.take();
    expect(keys(sent)).toEqual(keys(before));
    const pending = slotOf(sent, poll + "#1");
    expect(pending.state).toEqual({ type: "pending", line: "Sending 2" });
    expect([pending.row, pending.actions]).toEqual([was.row, was.actions]);
    expect(bench.list.keyedIds(new Set()), "a pending row takes no key").not.toContain(poll);
    // Undone: the mark lifts, and the row is live again, where it stood.
    bench.local = NO_MARKS;
    const undone = bench.take();
    expect(keys(undone)).toEqual(keys(before));
    expect([slotOf(undone, poll + "#1").state, undone.appended]).toEqual([{ type: "live" }, []]);
    // Sent for good: the item leaves, and the row is closed under hera's reason.
    bench.local = marks({ sending: [poll], lines: [[poll, "Sending 2"]] });
    bench.take();
    bench.leave(poll, "Answered 2 from this device");
    bench.local = NO_MARKS;
    expect(slotOf(bench.take(), poll + "#1").state).toEqual({ type: "closed", line: "Answered 2 from this device" });
  });

  // A question answered at the terminal is first read again by hera, and then leaves: its row waits where it stands under the one state's words, and is
  // closed under the other's. No second row is made for the state between.
  it("aRowWhoseItemHeraReadsAgainWaitsInPlaceAndIsThenClosedOrLiveAgain", () => {
    const bench = new Bench();
    const before = bench.take();
    const was = slotOf(before, poll + "#1");
    bench.alter(poll, (item) => ({ ...item, rev: item.rev + 1, marks: { ...item.marks, rereading: true } }));
    const reading = bench.take();
    expect(keys(reading)).toEqual(keys(before));
    expect(slotOf(reading, poll + "#1").state).toEqual({ type: "pending", line: L.changedInThePane });
    expect([slotOf(reading, poll + "#1").row, reading.appended]).toEqual([was.row, []]);
    // It stood as it was: live again, where it stands.
    const stood = new Bench();
    stood.take();
    stood.alter(poll, (item) => ({ ...item, rev: item.rev + 1, marks: { ...item.marks, rereading: true } }));
    stood.take();
    stood.alter(poll, (item) => ({ ...item, rev: item.rev + 1, marks: { ...item.marks, rereading: false } }));
    const again = stood.take();
    expect([slotOf(again, poll + "#1").state, again.appended]).toEqual([{ type: "live" }, []]);
    // It was answered there: closed, under hera's reason, and nothing comes at the end.
    bench.leave(poll, "Answered at the terminal: 2");
    const gone = bench.take();
    expect([slotOf(gone, poll + "#1").state, gone.appended]).toEqual([{ type: "closed", line: "Answered at the terminal: 2" }, []]);
  });

  it("anAnswerQueuedWithNoNetworkLeavesItsRowAsItWasDrawnPending", () => {
    const bench = new Bench();
    const before = bench.take();
    const was = slotOf(before, poll + "#1");
    bench.local = marks({ queued: [poll] });
    const after = bench.take();
    expect(keys(after)).toEqual(keys(before));
    const row = slotOf(after, poll + "#1");
    expect(row.state).toEqual({ type: "pending", line: L.queued });
    // The queued row's own form has no option button; the row keeps the ones it was drawn with, every one off.
    expect([row.actions, row.shape]).toEqual([was.actions, was.shape]);
    expect(after.appended).toEqual([]);
  });

  it("aRowIsNotDrawnUntilItsTextIsInHandAndTheFirstDrawingWaitsForIt", () => {
    const bench = new Bench();
    bench.coming = new Set([poll]);
    expect(bench.take(), "nothing is drawn while a row's text is on its way").toEqual({ gathering: true, sections: [], appended: [] });
    expect(bench.list.waitsFor(bench.now)).toBe(GATHER_MS);
    bench.now += GATHER_MS - 1;
    expect(bench.take().gathering).toBe(true);
    // The text comes: the list is drawn, sorted, with that row in its place.
    bench.coming = new Set();
    const drawn = bench.take();
    expect([drawn.gathering, drawn.appended]).toEqual([false, []]);
    expect(keys(drawn)).toContain(poll + "#1");
  });

  it("aListThatWaitedLongEnoughIsDrawnWithoutTheRowAndTheRowComesAtTheEnd", () => {
    const bench = new Bench();
    bench.coming = new Set([poll]);
    bench.take();
    bench.now += GATHER_MS;
    const drawn = bench.take();
    expect(drawn.gathering).toBe(false);
    expect(keys(drawn)).not.toContain(poll + "#1");
    const before = keys(drawn);
    // Its text comes: the row is put at the end, and nothing drawn moves.
    bench.coming = new Set();
    const whole = bench.take();
    expect(keys(whole).slice(0, before.length)).toEqual(before);
    expect(whole.appended.map((slot) => slot.key)).toEqual([poll + "#1"]);
  });

  it("aRowWhoseTextNeverComesIsDrawnAsItIsOnceItHasBeenWaitedFor", () => {
    const bench = new Bench();
    bench.coming = new Set([poll]);
    bench.take();
    bench.now += GATHER_MS;
    expect(keys(bench.take())).not.toContain(poll + "#1");
    expect(bench.list.waitsFor(bench.now)).toBe(READY_WAIT_MS);
    bench.now += READY_WAIT_MS;
    const drawn = bench.take();
    expect(drawn.appended.map((slot) => slot.key)).toEqual([poll + "#1"]);
    expect(bench.list.waitsFor(bench.now)).toBeNull();
  });

  it("theFirstDrawingWaitsForHerasFirstWordAndNoLongerThanItsTime", () => {
    const bench = new Bench();
    bench.settled = false;
    expect(bench.take().gathering).toBe(true);
    bench.now += GATHER_MS;
    expect(bench.take().gathering, "what the store holds is drawn once the wait has had its time").toBe(false);
    // Heard at once, a list is drawn at once.
    const heard = new Bench();
    expect(heard.take().gathering).toBe(false);
  });

  it("textThatComesToARowDrawnWithoutItClosesThatRowAndPutsTheWholeRowAtTheEnd", () => {
    const bench = new Bench();
    const withheld = (item: Item): Item => ({ ...item, positron: true, withheld: true, ask: null, options: null });
    const whole = basicItems().find((item) => item.id === poll)!;
    bench.alter(poll, withheld);
    const before = bench.take();
    expect(slotOf(before, poll + "#1").row.line).toBeNull();
    // The copy with its text is in hand now.
    bench.copies.set(poll, { ...whole, positron: true });
    const after = bench.take();
    expect(keys(after).slice(0, keys(before).length)).toEqual(keys(before));
    expect(slotOf(after, poll + "#1").state).toEqual({ type: "closed", line: L.rowTextAtEnd });
    expect([slotOf(after, poll + "#2").state, slotOf(after, poll + "#2").row.line]).toEqual([{ type: "live" }, whole.ask]);
  });

  it("aRowWhoseTextIsOnItsWayAgainStandsAsItWasDrawn", () => {
    const bench = new Bench();
    const before = bench.take();
    const was = slotOf(before, poll + "#1");
    // A revision of the item: the copy is behind the snapshot, and the text is asked for again.
    bench.alter(poll, (item) => ({ ...item, rev: item.rev + 1, positron: true, withheld: true, ask: null, options: null }));
    bench.coming = new Set([poll]);
    const meanwhile = bench.take();
    expect(keys(meanwhile)).toEqual(keys(before));
    expect([slotOf(meanwhile, poll + "#1").state, slotOf(meanwhile, poll + "#1").row]).toEqual([{ type: "live" }, was.row]);
    expect(meanwhile.appended).toEqual([]);
  });

  it("aReopenSortsTheListAnewWithoutItsClosedRows", () => {
    const bench = new Bench();
    const fresh = keys(bench.take());
    bench.leave(yesno, "Answered at the terminal");
    bench.alter(poll, changed);
    const shown = bench.take();
    expect(shown.appended.map((slot) => slot.key)).toEqual([poll + "#2"]);
    bench.list.reopen();
    expect(bench.list.drawn).toBe(false);
    const again = bench.take();
    expect(again.appended).toEqual([]);
    expect(keys(again).map((key) => key.split("#")[0])).toEqual(fresh.map((key) => key.split("#")[0]).filter((id) => id !== yesno));
    for (const slot of all(again)) if (slot.type === "item") expect(slot.state).toEqual({ type: "live" });
  });

  it("theKeysMoveThroughTheLiveRowsInTheOrderDrawn", () => {
    const bench = new Bench();
    const before = bench.take();
    const live = (): string[] => bench.list.keyedIds(new Set());
    const ids = keys(before).map((key) => key.split("#")[0]!);
    expect(live()).toEqual(ids);
    bench.leave(yesno, null);
    bench.alter(poll, changed);
    bench.take();
    // The closed rows take no key, and the new version of the changed one is the last row.
    expect(live()).toEqual([...ids.filter((id) => id !== yesno && id !== poll), poll]);
    expect(bench.list.keyTarget("next", live()[0] ?? null, new Set())).toBe(live()[1]);
    expect(bench.list.keyTarget("previous", live()[0] ?? null, new Set())).toBeNull();
    expect(bench.list.keyTarget("open", yesno, new Set()), "a closed row is no place: the first row is").toBe(live()[0]);
  });

  it("theRowOfTheAnswersNotSentComesAtTheEndAndStaysOnceTheyHaveGone", () => {
    const bench = new Bench();
    const before = keys(bench.take());
    bench.local = marks({ notSent: { blocking: 1, rest: 1 } });
    const after = bench.take();
    expect(keys(after).slice(0, before.length)).toEqual(before);
    expect(after.appended.map((slot) => [slot.type, slot.type === "review" ? slot.count : null])).toEqual([["review", 2]]);
    bench.local = marks({ notSent: { blocking: 1 } });
    expect(bench.take().appended.map((slot) => (slot.type === "review" ? [slot.count, slot.drawn] : null))).toEqual([[1, 1]]);
    bench.local = NO_MARKS;
    const gone = bench.take();
    expect(gone.appended.map((slot) => (slot.type === "review" ? [slot.count, slot.drawn] : null)), "the row stays as it was drawn, with nothing left").toEqual([[0, 1]]);
    // At a fresh open with answers not sent, the row heads the questions as the model has it.
    bench.local = marks({ notSent: { rest: 3 } });
    bench.list.reopen();
    const fresh = bench.take();
    expect([fresh.sections[0]?.section, fresh.sections[0]?.slots[0]?.type, fresh.appended]).toEqual(["questions", "review", []]);
  });

  it("aHostThatBecomesUnreachableClosesItsRowsInPlaceAndPutsNothingAtTheEnd", () => {
    const bench = new Bench();
    const before = bench.take();
    bench.health = basicHealth();
    const down = new Set((bench.health.hosts ?? []).filter((host) => !host.reachable).map((host) => host.host));
    expect(down.size).toBeGreaterThan(0);
    const after = bench.take();
    expect(keys(after)).toEqual(keys(before));
    expect(after.appended).toEqual([]);
    for (const slot of all(after)) {
      if (slot.type !== "item") continue;
      const on = slot.item.asker.host;
      expect([slot.key, slot.state], slot.key).toEqual([slot.key, down.has(on) ? { type: "closed", line: L.rowUnreachable(on) } : { type: "live" }]);
    }
    // At a fresh open they stand in their host's group, as the model has them.
    bench.list.reopen();
    expect(all(bench.take()).some((slot) => slot.type === "group")).toBe(true);
  });

  it("theShapeOfARowIsWhatItsBoxIsMadeBy", () => {
    const item = basicItems().find((one) => one.id === poll)!;
    const shape = (of: Item, local: LocalState = NO_MARKS, now = T0): string => shapeOf(presentRow(of, local, now, LA), rowActions(of, local, true, false));
    // The age and the unopened dot are no part of it.
    expect(shape(item, NO_MARKS, T0 + 86_400_000)).toBe(shape(item));
    expect(shape(item, { ...NO_MARKS, opened: new Set([poll]) })).toBe(shape(item));
    // The words of its line, its option buttons, and a line of marks that comes are.
    expect(shape({ ...item, ask: "Other words?" })).not.toBe(shape(item));
    expect(shape(item, marks({ queued: [poll] }))).not.toBe(shape(item));
    expect(shape({ ...item, withheld: true, ask: null, options: null })).not.toBe(shape(item));
    // A second mark on a row that has its line of marks changes that line's words, and not the row's box.
    const marked = { ...item, time_sensitive: { ...item.time_sensitive, value: true } };
    expect(presentRow(marked, NO_MARKS, T0, LA).marks.length).toBeGreaterThan(0);
    expect(shape({ ...marked, marks: { ...marked.marks, still_open: !marked.marks.still_open } })).toBe(shape(marked));
  });
});
