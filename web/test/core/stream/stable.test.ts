// The list as it stands while it is shown (J91, the owner's ruling of
// 2026-12-01, as J100 of 2026-12-02 turned it; src/core/stream/stable.ts):
// no row is sorted into the list while it is shown, what comes is put at
// its end, and a row whose item John has dealt with, or that closed by
// another hand, is gone at once, with nothing kept in its place. Each test
// is over a real StreamModel on the sample stream-basic, its events read by
// decodeEvent as a sync serves them, and asks one thing of the list: where
// each row stands after something happened, and what it reads.
import { describe, expect, it } from "vitest";
import { NO_MARKS } from "../../../src/core/stream/local";
import type { LocalState, Run } from "../../../src/core/stream/local";
import { StreamModel } from "../../../src/core/stream/model";
import { GATHER_MS, READY_WAIT_MS, shapeOf, StableStream } from "../../../src/core/stream/stable";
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

describe("the list while it is shown (J91, J100)", () => {
  it("theFreshOpenIsTheModelsRowsEachSectionInItsOrder", () => {
    const bench = new Bench();
    const view = (): string[] => {
      const sections = bench.model.view.get().sections;
      return [...sections.questions, ...sections.chats, ...sections.notices].flatMap((row) => (row.type === "item" ? [row.item.id] : []));
    };
    const drawn = bench.take();
    expect(drawn.gathering).toBe(false);
    expect(drawn.appended).toEqual([]);
    // A row is its item's: its key is the item's id, and it is in its first shape.
    expect(keys(drawn)).toEqual(view());
    expect(drawn.sections.map((one) => one.section)).toEqual(["questions", "chats", "notices"].filter((section) => drawn.sections.some((one) => one.section === section)));
    for (const slot of all(drawn)) if (slot.type === "item") expect([slot.key, slot.nth]).toEqual([slot.id, 1]);
  });

  it("anArrivalComesAfterEverythingDrawnWhereverItWouldSort", () => {
    const bench = new Bench();
    const first = basicItems()[0]!;
    // The newest item of the sample is held back, and comes while the list is shown.
    bench.items = bench.items.filter((item) => item.id !== poll);
    const before = keys(bench.take());
    expect(before).not.toContain(poll);
    bench.items = basicItems();
    const after = bench.take();
    expect(keys(after).slice(0, before.length), "every row drawn stands where it stood").toEqual(before);
    expect(after.appended.map((slot) => slot.key)).toEqual([poll]);
    // A second arrival, an older one than everything, comes after the first all the same.
    const older: Item = { ...first, id: "qna:0123456789ab", since: "2020-01-01T00:00:00.000Z", tag: "0123456789abcdef" };
    bench.items = [...bench.items, older];
    const last = bench.take();
    expect(keys(last).slice(0, before.length)).toEqual(before);
    expect(last.appended.map((slot) => slot.key)).toEqual([poll, older.id]);
  });

  // J100: "it should disappear from being shown in the inbox immediately. It should not be grayed out and kept there".
  it("aRowWhoseItemLeftIsGoneAtOnceAndNothingIsKeptInItsPlace", () => {
    const bench = new Bench();
    const before = keys(bench.take());
    // Answered at the terminal, with hera's reason: the row is not drawn, the rows under it come up, and nothing stands at the end.
    bench.leave(poll, "Answered at the terminal: 2");
    const after = bench.take();
    expect(keys(after)).toEqual(before.filter((key) => key !== poll));
    expect(after.appended).toEqual([]);
    expect(bench.list.nthOf(poll), "an item with no row").toBe(0);
    // With no reason written, as at hera's receipt of this device's own answer: the same. And nothing waits to be looked at again.
    bench.leave(yesno, null);
    expect(keys(bench.take())).toEqual(before.filter((key) => key !== poll && key !== yesno));
    expect(bench.list.waitsFor(bench.now)).toBeNull();
  });

  it("aRowThisDevicesWriteTookIsGoneAtThePressAndStandsWhereItStoodOnceTheWriteIsUndoneOrRefused", () => {
    const bench = new Bench();
    const before = bench.take();
    const was = slotOf(before, poll);
    expect(keys(before).indexOf(poll), "the row is not the last, so that its place can be told from the end").toBeLessThan(keys(before).length - 1);
    // His press: the mark of the write on its way takes the row, before hera has said anything.
    bench.local = marks({ sending: [poll], lines: [[poll, "Sending 2"]] });
    const sent = bench.take();
    expect(keys(sent)).toEqual(keys(before).filter((key) => key !== poll));
    expect(bench.list.keyedIds(new Set()), "no key moves to a row that is not drawn").not.toContain(poll);
    // Undone within the hold, or refused by hera: the mark lifts with the item in the stream still, and the row stands where it stood, as it was.
    bench.local = NO_MARKS;
    const undone = bench.take();
    expect([keys(undone), undone.appended]).toEqual([keys(before), []]);
    expect(slotOf(undone, poll)).toEqual(was);
    // Sent for good: the item leaves, and no row of it is left.
    bench.local = marks({ sending: [poll], lines: [[poll, "Sending 2"]] });
    bench.take();
    bench.leave(poll, "Answered 2 from this device");
    bench.local = NO_MARKS;
    const gone = bench.take();
    expect([keys(gone), gone.appended]).toEqual([keys(before).filter((key) => key !== poll), []]);
  });

  // J104: the list says its order by its items, which the item's screen goes on through: every row's item top to bottom, a
  // group's items in the group's place, and with them the item whose place is kept though it has no row, as one he has just answered.
  it("theListsPlacesAreItsItemsInTheOrderDrawnWithThePlaceKeptForARowThatMayComeBack", () => {
    const bench = new Bench();
    expect(bench.list.places, "no order before the list has drawn").toEqual([]);
    const before = bench.take();
    const drawn = all(before).flatMap((slot) => (slot.type === "item" ? [slot.id] : slot.type === "group" ? slot.items.map((item) => item.id) : []));
    expect(bench.list.places).toEqual(drawn);
    expect(drawn).toEqual(bench.list.keyedIds(new Set(all(before).flatMap((slot) => (slot.type === "group" ? [slot.key] : [])))));
    // His press takes the row, and its place stands in the order still: what follows it is known.
    bench.local = marks({ sending: [poll], lines: [[poll, "Sending 2"]] });
    bench.take();
    expect([bench.list.keyedIds(new Set()).includes(poll), bench.list.places]).toEqual([false, drawn]);
    // Gone for good, its place is forgotten.
    bench.leave(poll, "Answered 2 from this device");
    bench.local = NO_MARKS;
    bench.take();
    expect(bench.list.places).toEqual(drawn.filter((id) => id !== poll));
    // A reopen leaves the order as it was last drawn until the list is drawn anew.
    bench.list.reopen();
    expect(bench.list.places).toEqual(drawn.filter((id) => id !== poll));
  });

  it("aRowWhoseWriteHeraHoldsComesBackWhereItStoodAtAnUndoAndAsAnArrivalOnceTheWriteIsApplied", () => {
    const bench = new Bench();
    const before = bench.take();
    // The Mark read is on its way, then hera has it and holds it: the item is out of the stream, in the state `held`, its mark of a write on its
    // way gone with that snapshot. The row is gone throughout.
    bench.local = marks({ sending: [poll], lines: [[poll, "Marked read"]] });
    expect(keys(bench.take())).not.toContain(poll);
    bench.hold(poll);
    bench.local = NO_MARKS;
    const waiting = bench.take();
    expect([keys(waiting), waiting.appended]).toEqual([keys(before).filter((key) => key !== poll), []]);
    // Undone: the item is back as it was, and its row stands where it stood, with nothing at the end.
    bench.items = basicItems();
    const back = bench.take();
    expect([keys(back), back.appended]).toEqual([keys(before), []]);
    expect(slotOf(back, poll)).toEqual(slotOf(before, poll));

    // A hold this device knows no write for, as another device's: the same. Its time passes with nothing undone, the write is applied, and the
    // row's place is forgotten: should the item come back, it is an arrival.
    bench.hold(yesno);
    expect(keys(bench.take())).toEqual(keys(before).filter((key) => key !== yesno));
    bench.applied(yesno, "Answered: no");
    bench.take();
    bench.items = basicItems();
    const again = bench.take();
    expect([keys(again).slice(0, -1), again.appended.map((slot) => slot.key)]).toEqual([keys(before).filter((key) => key !== yesno), [yesno]]);
  });

  it("anAnswerQueuedWithNoNetworkTakesItsRowAndADiscardPutsItBackWhereItStood", () => {
    const bench = new Bench();
    const before = bench.take();
    bench.local = marks({ queued: [poll] });
    const after = bench.take();
    expect([keys(after), after.appended]).toEqual([keys(before).filter((key) => key !== poll), []]);
    expect(bench.list.keyedIds(new Set())).not.toContain(poll);
    // The answer is discarded from the review: the question is his to answer again, where it stood.
    bench.local = NO_MARKS;
    const back = bench.take();
    expect([keys(back), back.appended]).toEqual([keys(before), []]);
    expect(slotOf(back, poll)).toEqual(slotOf(before, poll));
    // At a fresh open with the answer queued, the row is not drawn either.
    bench.local = marks({ queued: [poll] });
    bench.list.reopen();
    expect(keys(bench.take())).toEqual(keys(before).filter((key) => key !== poll));
  });

  // J90 (C8.21): an answer of John's that could not be delivered is kept, and hera tries again by itself. The question is out of the stream
  // throughout, so it has no row; what tells John is the notice hera raises once its tries end, which comes as any arrival.
  it("anAnswerHeraKeepsLeavesNoRowAndTheQuestionOpenedAgainIsAnArrival", () => {
    const retrying = "Answered 1, not delivered yet: a menu or a draft is open in the session; trying again";
    const bench = new Bench();
    const before = keys(bench.take());
    bench.local = marks({ sending: [poll], lines: [[poll, "Sending 1"]] });
    bench.take();
    bench.kept(poll, "delivering", { state: "retrying", code: "box_open", text: retrying }, null);
    bench.local = NO_MARKS;
    expect(keys(bench.take())).toEqual(before.filter((key) => key !== poll));
    expect(bench.list.waitsFor(bench.now)).toBeNull();
    // Its tries end, and John has the question opened again by the notice's Answer differently: it comes at the end.
    const lost = "Not delivered: a menu or a draft is open in the session";
    bench.kept(poll, "undelivered", { state: "undelivered", code: "box_open", text: lost }, lost);
    bench.take();
    bench.items = basicItems();
    const again = bench.take();
    expect([keys(again).slice(0, -1), again.appended.map((slot) => slot.key)]).toEqual([before.filter((key) => key !== poll), [poll]]);
  });

  it("aRowThatLeftForGoodComesBackAsAnArrival", () => {
    const bench = new Bench();
    const before = keys(bench.take());
    bench.leave(poll, "Answered at the terminal: 2");
    bench.take();
    // The item is back in the stream, as it was.
    bench.items = basicItems();
    const after = bench.take();
    expect(keys(after).slice(0, -1)).toEqual(before.filter((key) => key !== poll));
    expect(after.appended.map((slot) => slot.key)).toEqual([poll]);
    expect(bench.list.nthOf(poll)).toBe(1);
  });

  it("aRowWhoseItemChangedReadsTheNewWordsWhereItStands", () => {
    const bench = new Bench();
    const before = bench.take();
    bench.alter(poll, changed);
    const after = bench.take();
    expect([keys(after), after.appended]).toEqual([keys(before), []]);
    const row = slotOf(after, poll);
    expect([row.row.line, row.item.display_digest]).toEqual(["Another question altogether?", "sha256:" + "ab".repeat(32)]);
    // It is the same row, drawn in a second shape: by that the stillness holds its writes, and its menu and the key selection let go of it.
    expect([row.key, row.nth, bench.list.nthOf(poll)]).toEqual([poll, 2, 2]);
    expect(row.shape).not.toBe(slotOf(before, poll).shape);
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
    const row = slotOf(after, poll);
    expect(row.nth).toBe(1);
    expect(row.row.age).not.toBe(slotOf(before, poll).row.age);
    expect(row.item.rev).toBe(slotOf(before, poll).item.rev + 1);
  });

  // hera says a question it has just read a second time, under another digest and in the same words: the row reads to the letter what it read, so
  // it stays as it is, and an answer from it is made on the version hera holds.
  it("aVersionThatDiffersInNothingTheRowShowsIsTakenWhereTheRowStands", () => {
    const bench = new Bench();
    const before = bench.take();
    bench.alter(poll, (item) => ({ ...item, rev: item.rev + 1, display_digest: "cd".repeat(32) }));
    const after = bench.take();
    expect([keys(after), after.appended]).toEqual([keys(before), []]);
    const row = slotOf(after, poll);
    expect([row.item.display_digest, row.row]).toEqual(["cd".repeat(32), slotOf(before, poll).row]);
    expect(bench.list.nthOf(poll)).toBe(1);
    // The run hera puts the item in is a mark of the row's, which takes no room: it follows where the row stands.
    const run = row.run === "blocking" ? "rest" : "blocking";
    bench.alter(poll, (item) => ({ ...item, rev: item.rev + 1, stream: run }));
    expect([slotOf(bench.take(), poll).run, bench.list.nthOf(poll)]).toEqual([run, 1]);
  });

  // A question answered at the terminal is first read again by hera, and then leaves: its row says so where it stands, and is then gone.
  it("aRowWhoseItemHeraReadsAgainSaysSoWhereItStandsAndIsThenGoneOrAsItWas", () => {
    const bench = new Bench();
    const before = bench.take();
    bench.alter(poll, (item) => ({ ...item, rev: item.rev + 1, marks: { ...item.marks, rereading: true } }));
    const reading = bench.take();
    expect([keys(reading), reading.appended]).toEqual([keys(before), []]);
    expect(slotOf(reading, poll).item.marks.rereading).toBe(true);
    // It stood as it was: the row reads as it read, where it stands.
    const stood = new Bench();
    const first = stood.take();
    stood.alter(poll, (item) => ({ ...item, rev: item.rev + 1, marks: { ...item.marks, rereading: true } }));
    stood.take();
    stood.alter(poll, (item) => ({ ...item, rev: item.rev + 1, marks: { ...item.marks, rereading: false } }));
    const again = stood.take();
    expect([keys(again), slotOf(again, poll).row, again.appended]).toEqual([keys(first), slotOf(first, poll).row, []]);
    // It was answered there: gone, and nothing comes at the end.
    bench.leave(poll, "Answered at the terminal: 2");
    const gone = bench.take();
    expect([keys(gone), gone.appended]).toEqual([keys(before).filter((key) => key !== poll), []]);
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
    expect(keys(drawn)).toContain(poll);
  });

  it("aListThatWaitedLongEnoughIsDrawnWithoutTheRowAndTheRowComesAtTheEnd", () => {
    const bench = new Bench();
    bench.coming = new Set([poll]);
    bench.take();
    bench.now += GATHER_MS;
    const drawn = bench.take();
    expect(drawn.gathering).toBe(false);
    expect(keys(drawn)).not.toContain(poll);
    const before = keys(drawn);
    // Its text comes: the row is put at the end, and nothing drawn moves.
    bench.coming = new Set();
    const whole = bench.take();
    expect(keys(whole).slice(0, before.length)).toEqual(before);
    expect(whole.appended.map((slot) => slot.key)).toEqual([poll]);
  });

  it("aRowWhoseTextNeverComesIsDrawnAsItIsOnceItHasBeenWaitedFor", () => {
    const bench = new Bench();
    bench.coming = new Set([poll]);
    bench.take();
    bench.now += GATHER_MS;
    expect(keys(bench.take())).not.toContain(poll);
    expect(bench.list.waitsFor(bench.now)).toBe(READY_WAIT_MS);
    bench.now += READY_WAIT_MS;
    const drawn = bench.take();
    expect(drawn.appended.map((slot) => slot.key)).toEqual([poll]);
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

  it("textThatComesToARowDrawnWithoutItComesIntoTheRowWhereItStands", () => {
    const bench = new Bench();
    const withheld = (item: Item): Item => ({ ...item, positron: true, withheld: true, ask: null, options: null });
    const whole = basicItems().find((item) => item.id === poll)!;
    bench.alter(poll, withheld);
    const before = bench.take();
    expect(slotOf(before, poll).row.line).toBeNull();
    // The copy with its text is in hand now.
    bench.copies.set(poll, { ...whole, positron: true });
    const after = bench.take();
    expect([keys(after), after.appended]).toEqual([keys(before), []]);
    expect([slotOf(after, poll).row.line, slotOf(after, poll).nth]).toEqual([whole.ask, 2]);
  });

  it("aRowWhoseTextIsOnItsWayAgainStandsAsItWasDrawn", () => {
    const bench = new Bench();
    const before = bench.take();
    const was = slotOf(before, poll);
    // A revision of the item: the copy is behind the snapshot, and the text is asked for again.
    bench.alter(poll, (item) => ({ ...item, rev: item.rev + 1, positron: true, withheld: true, ask: null, options: null }));
    bench.coming = new Set([poll]);
    const meanwhile = bench.take();
    expect(keys(meanwhile)).toEqual(keys(before));
    expect(slotOf(meanwhile, poll), "the very row that was drawn").toBe(was);
    expect(meanwhile.appended).toEqual([]);
    // It never comes: once it has been waited for, the row is drawn as its item stands, where it stands.
    bench.now += READY_WAIT_MS;
    bench.take();
    bench.now += READY_WAIT_MS;
    const bare = bench.take();
    expect([keys(bare), slotOf(bare, poll).row.line, slotOf(bare, poll).nth]).toEqual([keys(before), null, 2]);
  });

  it("aReopenSortsTheListAnewAndARowThatStandsIsTheSameRow", () => {
    const bench = new Bench();
    const fresh = keys(bench.take());
    const older: Item = { ...basicItems().find((item) => item.id === poll)!, id: "qna:0123456789ab", since: "2020-01-01T00:00:00.000Z", tag: "0123456789abcdef" };
    bench.leave(yesno, "Answered at the terminal");
    bench.alter(poll, changed);
    bench.items = [...bench.items, older];
    const shown = bench.take();
    expect([shown.appended.map((slot) => slot.key), bench.list.nthOf(poll)]).toEqual([[older.id], 2]);
    bench.list.reopen();
    expect(bench.list.drawn).toBe(false);
    const again = bench.take();
    // What came since is sorted into its section, and nothing stands at the end.
    expect(again.appended).toEqual([]);
    expect([...keys(again)].sort()).toEqual([...fresh.filter((id) => id !== yesno), older.id].sort());
    expect(keys(again)).not.toEqual(keys(shown));
    // The changed row is the row it was: the same key, and still in its second shape, so that nothing of it is taken for a new row's.
    expect([slotOf(again, poll).key, slotOf(again, poll).nth]).toEqual([poll, 2]);
  });

  it("aListThatStaysDrawnThroughAFreshOpenKeepsItsRowsUntilItIsSortedAnew", () => {
    const bench = new Bench();
    bench.take();
    const older: Item = { ...basicItems().find((item) => item.id === poll)!, id: "qna:0123456789ab", since: "2020-01-01T00:00:00.000Z", tag: "0123456789abcdef" };
    bench.items = [...bench.items, older];
    const shown = bench.take();
    expect(shown.appended.map((slot) => slot.key)).toEqual([older.id]);
    // The page is shown again after it was hidden: hera has not been heard yet. The list is drawn as it stood, with
    // what came since at its end still, and it has its order: nothing gathers.
    bench.list.reopen(true);
    bench.settled = false;
    const latest: Item = { ...older, id: "qna:ba9876543210", tag: "fedcba9876543210" };
    bench.items = [...bench.items, latest];
    const meanwhile = bench.take();
    expect([meanwhile.gathering, bench.list.drawn, keys(meanwhile)]).toEqual([false, true, keys(shown)]);
    expect(bench.list.waitsFor(bench.now), "the fresh open is waited for as a first drawing is").toBe(GATHER_MS);
    // A row whose item leaves meanwhile is gone at once, and nothing new is put at the end.
    bench.leave(yesno, "Answered at the terminal");
    expect(keys(bench.take())).toEqual(keys(shown).filter((key) => key !== yesno));
    // hera is heard: the list is sorted anew in that drawing, and nothing stands at its end.
    bench.settled = true;
    const again = bench.take();
    expect([again.gathering, again.appended]).toEqual([false, []]);
    expect([...keys(again)].sort()).toEqual([...keys(shown).filter((key) => key !== yesno), latest.id].sort());
    expect(keys(again)).not.toEqual(keys(shown).filter((key) => key !== yesno));
    expect(bench.list.waitsFor(bench.now)).toBeNull();
    // From then on the list follows as ever: what comes is put at its end.
    bench.items = [...bench.items, { ...older, id: "qna:00112233aabb", tag: "00112233aabbccdd" }];
    expect(bench.take().appended.map((slot) => slot.key)).toEqual(["qna:00112233aabb"]);
  });

  it("aListThatStaysDrawnIsSortedAnewOnceItHasWaitedThoughHeraWasNotHeard", () => {
    const bench = new Bench();
    bench.take();
    const older: Item = { ...basicItems().find((item) => item.id === poll)!, id: "qna:0123456789ab", since: "2020-01-01T00:00:00.000Z", tag: "0123456789abcdef" };
    bench.items = [...bench.items, older];
    const shown = bench.take();
    bench.list.reopen(true);
    bench.settled = false;
    bench.now += GATHER_MS - 1;
    // The wait is counted from the first taking after the reopen, as a first drawing's is.
    expect(keys(bench.take())).toEqual(keys(shown));
    bench.now += GATHER_MS;
    const again = bench.take();
    expect([again.gathering, again.appended]).toEqual([false, []]);
    expect(keys(again)).not.toEqual(keys(shown));
  });

  it("aRowOfAListThatStaysDrawnLosesItsTextAtTheReopenAndKeepsItsPlaceThroughTheFreshOpen", () => {
    const bench = new Bench();
    const whole = basicItems().find((item) => item.id === poll)!;
    // A Positron item whose text is in hand: its row is drawn whole.
    bench.alter(poll, (item) => ({ ...item, positron: true, withheld: true, ask: null, options: null }));
    bench.copies.set(poll, { ...whole, positron: true });
    const before = bench.take();
    const was = slotOf(before, poll);
    expect(was.row.line).toBe(whole.ask);
    // The purge of a page that is put away: the text is gone and asked for again. The row stands where it stood, of
    // its first line alone, and nothing of the row as it was drawn is kept (C1.6).
    bench.copies.delete(poll);
    bench.coming = new Set([poll]);
    bench.list.reopen(true);
    const purged = bench.take();
    expect([purged.gathering, keys(purged)]).toEqual([false, keys(before)]);
    expect(slotOf(purged, poll)).not.toBe(was);
    expect([slotOf(purged, poll).row.line, slotOf(purged, poll).nth], "of its first line alone, the same row still").toEqual([null, 1]);
    // The text does not come within the first drawing's wait: the list is sorted anew, and the row that stood is
    // placed in it as it is, where a fresh open of a list that drew nothing would leave it out.
    bench.now += GATHER_MS;
    const sorted = bench.take();
    expect([sorted.appended, keys(sorted)]).toEqual([[], keys(before)]);
    expect(slotOf(sorted, poll).row.line).toBeNull();
    // Its text comes into it where it stands, and the row is in its next shape.
    bench.copies.set(poll, { ...whole, positron: true });
    bench.coming = new Set();
    const after = bench.take();
    expect([keys(after), after.appended, slotOf(after, poll).row.line, slotOf(after, poll).nth]).toEqual([keys(before), [], whole.ask, 2]);
  });

  it("aReopenThatKeepsItsRowsGathersWhereTheListHasNone", () => {
    const bench = new Bench();
    bench.settled = false;
    // Never drawn: there is nothing to keep, and the list gathers as at any fresh open.
    bench.list.reopen(true);
    expect([bench.take().gathering, bench.list.drawn]).toEqual([true, false]);
    // A reopen that keeps no row, after one that kept them, lets go of every row.
    const drawn = new Bench();
    drawn.take();
    drawn.list.reopen(true);
    drawn.list.reopen();
    drawn.settled = false;
    expect([drawn.take().gathering, drawn.list.drawn]).toEqual([true, false]);
  });

  it("theKeysMoveThroughTheRowsInTheOrderDrawn", () => {
    const bench = new Bench();
    const before = bench.take();
    const drawn = (): string[] => bench.list.keyedIds(new Set());
    const ids = keys(before);
    expect(drawn()).toEqual(ids);
    bench.leave(yesno, null);
    bench.alter(poll, changed);
    bench.take();
    // The row that left takes no key, and the changed one takes them where it stands.
    expect(drawn()).toEqual(ids.filter((id) => id !== yesno));
    expect(bench.list.keyTarget("next", drawn()[0] ?? null, new Set())).toBe(drawn()[1]);
    expect(bench.list.keyTarget("previous", drawn()[0] ?? null, new Set())).toBeNull();
    expect(bench.list.keyTarget("open", yesno, new Set()), "a row that is gone is no place: the first row is").toBe(drawn()[0]);
  });

  it("theRowOfTheAnswersNotSentComesAtTheEndAndGoesOnceTheyHaveGone", () => {
    const bench = new Bench();
    const before = keys(bench.take());
    bench.local = marks({ notSent: { blocking: 1, rest: 1 } });
    const after = bench.take();
    expect(keys(after).slice(0, before.length)).toEqual(before);
    expect(after.appended.map((slot) => [slot.type, slot.type === "review" ? slot.count : null])).toEqual([["review", 2]]);
    // It reads how many there are now.
    bench.local = marks({ notSent: { blocking: 1 } });
    expect(bench.take().appended.map((slot) => (slot.type === "review" ? slot.count : null))).toEqual([1]);
    bench.local = NO_MARKS;
    const gone = bench.take();
    expect([keys(gone), gone.appended], "no row is kept with nothing left").toEqual([before, []]);
    // At a fresh open with answers not sent, the row heads the questions as the model has it.
    bench.local = marks({ notSent: { rest: 3 } });
    bench.list.reopen();
    const fresh = bench.take();
    expect([fresh.sections[0]?.section, fresh.sections[0]?.slots[0]?.type, fresh.appended]).toEqual(["questions", "review", []]);
  });

  it("aHostThatBecomesUnreachableTakesItsRowsAndItsGroupComesAtTheEnd", () => {
    const bench = new Bench();
    const before = bench.take();
    bench.health = basicHealth();
    const down = new Set((bench.health.hosts ?? []).filter((host) => !host.reachable).map((host) => host.host));
    expect(down.size).toBeGreaterThan(0);
    const away = all(before).flatMap((slot) => (slot.type === "item" && down.has(slot.item.asker.host) ? [slot.id] : []));
    expect(away.length).toBeGreaterThan(0);
    // No one can answer them: their rows are gone from the places they had, and each host's group, which holds them, is an arrival.
    const after = bench.take();
    expect(keys(after).slice(0, keys(before).length - away.length)).toEqual(keys(before).filter((key) => !away.includes(key)));
    expect(after.appended.every((slot) => slot.type === "group")).toBe(true);
    expect(after.appended.flatMap((slot) => (slot.type === "group" ? slot.items.map((item) => item.id) : [])).sort()).toEqual([...away].sort());
    // At a fresh open the groups stand in their sections, as the model has them.
    bench.list.reopen();
    const fresh = bench.take();
    expect([all(fresh).some((slot) => slot.type === "group"), fresh.appended]).toEqual([true, []]);
  });

  it("aRowInsideAnUnreachableHostsGroupLeavesAtOnce", () => {
    const bench = new Bench();
    bench.health = basicHealth();
    const groups = (rows: StableRows): { key: string; ids: string[] }[] => all(rows).flatMap((slot) => (slot.type === "group" ? [{ key: slot.key, ids: slot.items.map((item) => item.id) }] : []));
    const before = bench.take();
    const [group] = groups(before);
    if (group === undefined || group.ids[0] === undefined) throw new Error("the sample has no unreachable host's group");
    // One of its items is resolved elsewhere: its row is gone from the group, and a group left with none goes with it.
    bench.leave(group.ids[0], "Answered at the terminal");
    const after = groups(bench.take()).find((one) => one.key === group.key);
    expect(after?.ids ?? []).toEqual(group.ids.slice(1));
    for (const id of group.ids.slice(1)) bench.leave(id, null);
    const none = bench.take();
    expect([groups(none).some((one) => one.key === group.key), keys(none)]).toEqual([false, keys(before).filter((key) => key !== group.key)]);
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
