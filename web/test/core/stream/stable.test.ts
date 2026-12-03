// The list as it stands while it is shown (J91, the owner's ruling of
// 2026-12-01, as J100 of 2026-12-02 turned it; src/core/stream/stable.ts):
// no row is sorted into the list while it is shown, what comes is put at
// its end, and a row whose item John has dealt with is gone at once, with
// nothing kept in its place. And the hard rule (J117, his word of
// 2026-12-03: "Don't EVER insert new items above existing items. ALWAYS
// place them at the end of the list. If there is a button under my cursor,
// there should never, ever, be any way in which the content under that
// cursor can change without me explicitly changing it"): a row the last
// drawing did not show is drawn after every row it did, whatever brings it,
// an Undo, a refusal, a discard, a question's next step; and a row of what
// was stands until a fresh open, where it left at his next answer. Each test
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

// The keys of the rows that are their items' still, in the order drawn: no row of what was.
function live(rows: StableRows): string[] {
  return all(rows).flatMap((slot) => (slot.type === "item" && slot.stale !== null && slot.stale !== "reading" ? [] : [slot.key]));
}

// The rows of what was, in the order drawn: each by its item, what became of it, and its place among the rows.
function was(rows: StableRows): [string, string, number][] {
  return all(rows).flatMap((slot, place): [string, string, number][] => (slot.type === "item" && slot.stale !== null ? [[slot.id, slot.stale, place]] : []));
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
  // John's word of 2026-12-03: what he sees does not change under him. A row that stood and whose item hera took stands on, as it was
  // last drawn, a row of what was: the rows under it do not come up. It is no item's row: no key is its, and it has no shape to count.
  it("aRowWhoseItemHeraTookStandsAsItWasUntilAFreshOpenWhateverHePresses", () => {
    const bench = new Bench();
    const first = bench.take();
    const before = keys(first), at = before.indexOf(poll), drawn = slotOf(first, poll);
    // Answered at the terminal, with hera's reason: the row stands where it stood, as it was drawn, and nothing stands at the end.
    bench.leave(poll, "Answered at the terminal: 2");
    const after = bench.take();
    expect([live(after), was(after), after.appended]).toEqual([before.filter((key) => key !== poll), [[poll, "gone", at]], []]);
    const stale = all(after)[at];
    expect(stale?.type === "item" ? [stale.row, stale.actions, stale.item, stale.shape, stale.key === poll] : null, "the row as it was last drawn, under a key of its own")
      .toEqual([drawn.row, drawn.actions, drawn.item, drawn.shape, false]);
    expect([bench.list.nthOf(poll), bench.list.keyedIds(new Set()).includes(poll), bench.list.places.includes(poll)], "an item with no row of its own").toEqual([0, false, false]);
    // With no reason written: the same, and it stands at its place too. Nothing waits to be looked at again, and time moves neither.
    bench.leave(yesno, null);
    bench.now += 60_000;
    const both = bench.take();
    expect([live(both), was(both).map(([id, what]) => [id, what]).sort()]).toEqual([before.filter((key) => key !== poll && key !== yesno), [[poll, "gone"], [yesno, "gone"]].sort()]);
    expect(keys(both).length, "no row has gone").toBe(before.length);
    expect(bench.list.waitsFor(bench.now)).toBeNull();
    // His own press on another row: that row goes at once (J100), and it alone. The rows of what was stand (the hard rule: they left
    // with it until 2026-12-03, and the rows then closed up by more than the one row he had dealt with).
    const other = live(both).find((key) => all(both).some((slot) => slot.type === "item" && slot.key === key));
    if (other === undefined) throw new Error("no row is left to press");
    bench.local = marks({ sending: [other], lines: [[other, "Sending"]] });
    const pressed = bench.take();
    expect([keys(pressed), was(pressed).map(([id, what]) => [id, what]).sort()]).toEqual([keys(both).filter((key) => key !== other), [[poll, "gone"], [yesno, "gone"]].sort()]);
    // Undone: his row is back, after every row that stood, and the rows of what was stand still.
    bench.local = NO_MARKS;
    const undone = bench.take();
    expect([keys(undone), undone.appended.map((slot) => slot.key), was(undone).length]).toEqual([[...keys(pressed), other], [other], 2]);
    // A fresh open: the rows of what was are gone, and the list is sorted.
    bench.list.reopen();
    const fresh = bench.take();
    expect([keys(fresh), was(fresh), fresh.appended]).toEqual([before.filter((key) => key !== poll && key !== yesno), [], []]);
  });

  it("aRowThisDevicesWriteTookIsGoneAtThePressAndComesBackAtTheListsEndOnceTheWriteIsUndoneOrRefused", () => {
    const bench = new Bench();
    const before = bench.take();
    const was = slotOf(before, poll);
    expect(keys(before).indexOf(poll), "the row is not the last, so that its place can be told from the end").toBeLessThan(keys(before).length - 1);
    // His press: the mark of the write on its way takes the row, before hera has said anything.
    bench.local = marks({ sending: [poll], lines: [[poll, "Sending 2"]] });
    const sent = bench.take();
    expect(keys(sent)).toEqual(keys(before).filter((key) => key !== poll));
    expect(bench.list.keyedIds(new Set()), "no key moves to a row that is not drawn").not.toContain(poll);
    // Undone within the hold, or refused by hera: the mark lifts with the item in the stream still, and the row is back as it was, after every
    // row that stood (the hard rule; it stood where it had stood until 2026-12-03, over the rows that had closed up).
    bench.local = NO_MARKS;
    const undone = bench.take();
    expect([keys(undone), undone.appended.map((slot) => slot.key)]).toEqual([[...keys(sent), poll], [poll]]);
    expect([slotOf(undone, poll).row, slotOf(undone, poll).actions, slotOf(undone, poll).item, slotOf(undone, poll).stale]).toEqual([was.row, was.actions, was.item, null]);
    // A fresh open sorts it into its place again.
    bench.list.reopen();
    expect(keys(bench.take())).toEqual(keys(before));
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

  it("aRowWhoseWriteHeraHoldsComesBackAtTheListsEndAtAnUndoAndOnceTheWriteIsApplied", () => {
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
    // Undone: the item is back as it was, and its row comes after every row that stood (the hard rule).
    bench.items = basicItems();
    const back = bench.take();
    expect([keys(back), back.appended.map((slot) => slot.key)]).toEqual([[...keys(waiting), poll], [poll]]);
    expect([slotOf(back, poll).row, slotOf(back, poll).actions, slotOf(back, poll).item]).toEqual([slotOf(before, poll).row, slotOf(before, poll).actions, slotOf(before, poll).item]);

    // A hold this device knows no write for, as another device's: the same. Its time passes with nothing undone, the write is applied, and
    // should the item come back, it is an arrival: after every row that stands, the one that came back before it among them.
    bench.hold(yesno);
    expect(keys(bench.take())).toEqual(keys(back).filter((key) => key !== yesno));
    bench.applied(yesno, "Answered: no");
    bench.take();
    bench.items = basicItems();
    const again = bench.take();
    expect([keys(again), again.appended.map((slot) => slot.key)]).toEqual([[...keys(back).filter((key) => key !== yesno), yesno], [poll, yesno]]);
  });

  it("anAnswerQueuedWithNoNetworkTakesItsRowAndADiscardPutsItBackAtTheListsEnd", () => {
    const bench = new Bench();
    const before = bench.take();
    bench.local = marks({ queued: [poll] });
    const after = bench.take();
    expect([keys(after), after.appended]).toEqual([keys(before).filter((key) => key !== poll), []]);
    expect(bench.list.keyedIds(new Set())).not.toContain(poll);
    // The answer is discarded from the review: the question is his to answer again, after every row that stood (the hard rule).
    bench.local = NO_MARKS;
    const back = bench.take();
    expect([keys(back), back.appended.map((slot) => slot.key)]).toEqual([[...keys(after), poll], [poll]]);
    expect([slotOf(back, poll).row, slotOf(back, poll).actions, slotOf(back, poll).item]).toEqual([slotOf(before, poll).row, slotOf(before, poll).actions, slotOf(before, poll).item]);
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
    // The item is back in the stream, as it was: its row is at the end, an arrival, and the row of what was stands where it stood.
    bench.items = basicItems();
    const after = bench.take();
    expect(live(after).slice(0, -1)).toEqual(before.filter((key) => key !== poll));
    expect([after.appended.map((slot) => slot.key), was(after)]).toEqual([[poll], [[poll, "gone", before.indexOf(poll)]]]);
    expect(bench.list.nthOf(poll)).toBe(1);
    // A fresh open keeps no row of what was.
    bench.list.reopen();
    const fresh = bench.take();
    expect([was(fresh), [...keys(fresh)].sort()]).toEqual([[], [...before].sort()]);
  });

  // A row that offers answers and whose item asks otherwise now: the row stands as it was, a row of what was, and the item's row is at
  // the end with the new words (John's word of 2026-12-03). Until then the row read its new words where it stood, its answers under
  // his finger answering another question.
  it("aRowThatOffersAnswersAndWhoseItemAsksOtherwiseStandsAsItWasAndTheNewRowIsAtTheEnd", () => {
    const bench = new Bench();
    const before = bench.take();
    const at = keys(before).indexOf(poll), drawn = slotOf(before, poll);
    bench.alter(poll, changed);
    const after = bench.take();
    expect([live(after), was(after)]).toEqual([[...keys(before).filter((key) => key !== poll), poll], [[poll, "changed", at]]]);
    expect(after.appended.map((slot) => slot.key)).toEqual([poll]);
    const stale = all(after)[at];
    expect(stale?.type === "item" ? [stale.row.line, stale.actions, stale.item.display_digest] : null, "the row of what was reads and offers what it did")
      .toEqual([drawn.row.line, drawn.actions, drawn.item.display_digest]);
    const row = slotOf(after, poll);
    expect([row.row.line, row.item.display_digest]).toEqual(["Another question altogether?", "sha256:" + "ab".repeat(32)]);
    // The item's row is in its second shape: by that the stillness holds its writes, and a menu or the key selection made on the row before let go of it.
    expect([row.key, row.stale, row.nth, bench.list.nthOf(poll)]).toEqual([poll, null, 2, 2]);
    expect(row.shape).not.toBe(drawn.shape);
    // It changes again: the row at the end stood, and stands as it was too; the item's row is after it.
    bench.alter(poll, (item) => ({ ...changed(item), ask: "A third question?" }));
    const third = bench.take();
    expect([was(third).map(([id, what]) => [id, what]), third.appended.at(-1)?.key, bench.list.nthOf(poll)]).toEqual([[[poll, "changed"], [poll, "changed"]], poll, 3]);
    // A change that leaves the row's shape alone, as a later revision of the same words, is drawn where the row stands.
    const same = new Bench();
    const one = same.take();
    same.alter(poll, (item) => ({ ...item, rev: item.rev + 1 }));
    const two = same.take();
    expect([keys(two), was(two), slotOf(two, poll).nth]).toEqual([keys(one), [], 1]);
  });

  // A row that offers no answer, a chat's or a notice's, reads its item's new words where it stands, as before: nothing of it is
  // pressed for an answer.
  it("aRowThatOffersNoAnswerReadsItsNewWordsWhereItStands", () => {
    const bench = new Bench();
    const before = bench.take();
    const plain = all(before).flatMap((slot) => (slot.type === "item" && !slot.item.positron && slot.row.line !== null && slot.actions.listed === null && slot.actions.options.length === 0 ? [slot] : []))[0];
    if (plain === undefined) throw new Error("the fixture has no row with a line and without an answer");
    bench.alter(plain.id, (item) => ({ ...item, rev: item.rev + 1, ask: (item.ask ?? "") + " (said more)" }));
    const after = bench.take();
    expect([keys(after), was(after), after.appended]).toEqual([keys(before), [], []]);
    expect([slotOf(after, plain.id).row.line === plain.row.line, slotOf(after, plain.id).nth], "the row reads other words, in its next shape").toEqual([false, 2]);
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
  it("aRowWhoseItemHeraReadsAgainIsDrawnAsItWasMeanwhileAndIsThenTheRowItWasOrARowOfWhatWas", () => {
    const bench = new Bench();
    const before = bench.take();
    const at = keys(before).indexOf(poll), drawn = slotOf(before, poll);
    const reading = (item: Item): Item => ({ ...item, rev: item.rev + 1, marks: { ...item.marks, rereading: true } });
    bench.alter(poll, reading);
    const meanwhile = bench.take();
    // The row is the item's still, at its place under its id, drawn as it was and marked as being read again: its mark's line is not drawn into it.
    expect([keys(meanwhile), meanwhile.appended]).toEqual([keys(before), []]);
    const held = slotOf(meanwhile, poll);
    expect([held.stale, held.row, held.actions, held.shape, held.nth]).toEqual(["reading", drawn.row, drawn.actions, drawn.shape, 1]);
    expect([bench.list.keyedIds(new Set()).includes(poll), bench.list.places.includes(poll)], "no key is the row's meanwhile; its place is the item's").toEqual([false, true]);
    // It stood as it was: the row is the one it was, in the shape it had.
    const stood = new Bench();
    const first = stood.take();
    stood.alter(poll, reading);
    stood.take();
    stood.alter(poll, (item) => ({ ...item, rev: item.rev + 1, marks: { ...item.marks, rereading: false } }));
    const again = stood.take();
    expect([keys(again), slotOf(again, poll).row, slotOf(again, poll).stale, slotOf(again, poll).nth, again.appended]).toEqual([keys(first), slotOf(first, poll).row, null, 1, []]);
    // It asks otherwise once read: a row of what was, and the item's row at the end.
    const other = new Bench();
    const start = other.take();
    other.alter(poll, reading);
    other.take();
    other.alter(poll, (item) => ({ ...changed(item), marks: { ...item.marks, rereading: false } }));
    const asked = other.take();
    expect([was(asked), asked.appended.map((slot) => slot.key), keys(asked).length]).toEqual([[[poll, "changed", keys(start).indexOf(poll)]], [poll], keys(start).length + 1]);
    // It was answered there: a row of what was where it stood, and nothing at the end.
    bench.leave(poll, "Answered at the terminal: 2");
    const gone = bench.take();
    expect([live(gone), was(gone), gone.appended]).toEqual([keys(before).filter((key) => key !== poll), [[poll, "gone", at]], []]);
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
    // The row hera took and the row that asks otherwise stand as they were; the changed item's row and the one that came are at the end.
    expect([shown.appended.map((slot) => slot.key), bench.list.nthOf(poll), was(shown).map(([id, what]) => [id, what]).sort()])
      .toEqual([[poll, older.id], 2, [[poll, "changed"], [yesno, "gone"]].sort()]);
    bench.list.reopen();
    expect(bench.list.drawn).toBe(false);
    const again = bench.take();
    // What came since is sorted into its section, nothing stands at the end, and no row of what was is kept.
    expect([again.appended, was(again)]).toEqual([[], []]);
    expect([...keys(again)].sort()).toEqual([...fresh.filter((id) => id !== yesno), older.id].sort());
    expect(keys(again)).not.toEqual(keys(shown));
    // The changed row is the row it was: the same key, and still in its second shape, so that nothing of it is taken for a new row's.
    expect([slotOf(again, poll).key, slotOf(again, poll).nth]).toEqual([poll, 2]);
  });

  // John's word of 2026-12-03, from his phone: what he sees never changes until he has answered or moved on, and
  // what is new or changed goes to the end. A list that is painted is never sorted anew: until that day the page
  // shown again after it was hidden owed the list a fresh open, which put a question that had come meanwhile at the
  // list's top and every row under it a row's height lower.
  it("aListThatStandsIsNeverSortedAnewAndWhatCameMeanwhileIsAtItsEnd", () => {
    const bench = new Bench();
    const first = bench.take();
    const older: Item = { ...basicItems().find((item) => item.id === poll)!, id: "qna:0123456789ab", since: "2020-01-01T00:00:00.000Z", tag: "0123456789abcdef" };
    bench.items = [...bench.items, older];
    const shown = bench.take();
    expect(shown.appended.map((slot) => slot.key)).toEqual([older.id]);
    // The page is put away, a question newer than every row comes, and the page is shown again: the screen asks
    // nothing of the list for it. hera has not been heard yet; the rows stand in their order, and the question that
    // came is at the end, after the one that came before it, though it would sort to the list's top.
    bench.settled = false;
    const newest: Item = { ...older, id: "qna:ba9876543210", tag: "fedcba9876543210", since: "2099-01-01T00:00:00.000Z" };
    bench.items = [...bench.items, newest];
    const back = bench.take();
    expect([back.gathering, bench.list.drawn, bench.list.waitsFor(bench.now)]).toEqual([false, true, null]);
    expect(keys(back)).toEqual([...keys(shown), newest.id]);
    expect(back.appended.map((slot) => slot.key)).toEqual([older.id, newest.id]);
    expect(keys(back).slice(0, keys(first).length), "the rows of the first drawing, in its order").toEqual(keys(first));
    // hera is heard, and time passes: nothing is sorted, at any later taking.
    bench.settled = true;
    bench.now += 10 * GATHER_MS;
    expect(keys(bench.take())).toEqual(keys(back));
    // A fresh open sorts it: his own Refresh, his own filter, the idle cover's lift.
    bench.list.reopen();
    const fresh = bench.take();
    expect([fresh.appended, [...keys(fresh)].sort()]).toEqual([[], [...keys(back)].sort()]);
    expect(keys(fresh)).not.toEqual(keys(back));
  });

  it("aPurgeTakesTheRowsTextAndLeavesEachRowAtItsPlace", () => {
    const bench = new Bench();
    const whole = basicItems().find((item) => item.id === poll)!;
    // A Positron item whose text is in hand: its row is drawn whole.
    bench.alter(poll, (item) => ({ ...item, positron: true, withheld: true, ask: null, options: null }));
    bench.copies.set(poll, { ...whole, positron: true });
    const before = bench.take();
    const was = slotOf(before, poll);
    expect(was.row.line).toBe(whole.ask);
    // The purge of a page that is put away: the text is gone and asked for again. The row stands where it stood, of
    // its first line alone, and nothing of the row as it was drawn is kept (C1.6). The list has its order: nothing
    // gathers, and nothing is waited for but the row's text.
    bench.copies.delete(poll);
    bench.coming = new Set([poll]);
    bench.list.purged();
    const purged = bench.take();
    expect([purged.gathering, bench.list.drawn, keys(purged)]).toEqual([false, true, keys(before)]);
    expect(slotOf(purged, poll)).not.toBe(was);
    expect([slotOf(purged, poll).key, slotOf(purged, poll).row.line, slotOf(purged, poll).nth], "of its first line alone, the same row in its next shape").toEqual([poll, null, 2]);
    // A question comes meanwhile, and the text does not come for a long time: the list is not sorted, the row that
    // stood stands, and the question is at the end.
    const came: Item = { ...whole, id: "qna:0123456789ab", since: "2099-01-01T00:00:00.000Z", tag: "0123456789abcdef" };
    bench.items = [...bench.items, came];
    bench.now += 2 * GATHER_MS;
    const later = bench.take();
    expect([keys(later), later.appended.map((slot) => slot.key)]).toEqual([[...keys(before), came.id], [came.id]]);
    expect(slotOf(later, poll).row.line).toBeNull();
    // Its text comes into it where it stands, and the row is in its next shape.
    bench.copies.set(poll, { ...whole, positron: true });
    bench.coming = new Set();
    const after = bench.take();
    expect([keys(after), slotOf(after, poll).row.line, slotOf(after, poll).nth]).toEqual([[...keys(before), came.id], whole.ask, 3]);
  });

  it("aPurgeOfAListThatWasNeverDrawnLeavesItGatheringAndAFreshOpenLetsGoOfEveryRow", () => {
    const bench = new Bench();
    bench.settled = false;
    // Never drawn: there is no order to keep, and the list gathers as at any fresh open.
    bench.list.purged();
    expect([bench.take().gathering, bench.list.drawn]).toEqual([true, false]);
    // A fresh open after a purge lets go of every row.
    const drawn = new Bench();
    drawn.take();
    drawn.list.purged();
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
    // The row that left takes no key, as a row of what was; nor does the row that asks otherwise, whose item's own row takes them at the end.
    expect(drawn()).toEqual([...ids.filter((id) => id !== yesno && id !== poll), poll]);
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
    // No one can answer them: their rows stand as they were, rows of what was, and each host's group, which holds them, is an arrival.
    const after = bench.take();
    expect(live(after).slice(0, keys(before).length - away.length)).toEqual(keys(before).filter((key) => !away.includes(key)));
    expect(was(after).map(([id, what]) => [id, what]).sort()).toEqual(away.map((id) => [id, "changed"]).sort());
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

  // The hard rule itself (J117, John's word of 2026-12-03: "Don't EVER insert new items above existing items. ALWAYS place them
  // at the end of the list. If there is a button under my cursor, there should never, ever, be any way in which the content under
  // that cursor can change without me explicitly changing it"). Over many sequences of what can happen to a list that is shown, his
  // own press and its Undo or refusal, an answer queued and discarded, an item hera takes and one it gives back, a question that
  // asks its next step under its own id, an arrival, a hold that is undone, the answers not sent, time that passes, each drawing is
  // held against the one before it: every row that was drawn and is drawn still stands in the same order among those rows, and no
  // row that was not drawn stands before any that was. A row is the same row while its key is the same, and a row of what was is
  // the row its item's stood as. Only a fresh open sorts, and none is made here.
  it("noDrawingPutsARowBeforeARowThatStoodOrChangesTheOrderOfThoseThatStood", () => {
    // What a drawing shows, top to bottom: each row by what it is the row of.
    const drawn = (rows: StableRows): { key: string; of: string }[] => all(rows).map((slot) => ({ key: slot.key, of: slot.type === "item" && slot.stale !== null && slot.stale !== "reading" ? "was:" + slot.id : slot.key }));
    // A sequence of numbers that is the same at every run, from `seed`.
    const numbers = (seed: number): (() => number) => {
      let state = seed;
      return () => {
        state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
        return state;
      };
    };
    let steps = 0, returns = 0, arrivals = 0;
    for (let seed = 1; seed <= 40; seed += 1) {
      const next = numbers(seed), pick = <T,>(of: readonly T[]): T | undefined => (of.length === 0 ? undefined : of[next() % of.length]);
      const bench = new Bench();
      let before = drawn(bench.take());
      const sending = new Set<string>(), queued = new Set<string>();
      let made = 0, notSent = 0;
      for (let turn = 0; turn < 60; turn += 1) {
        const inStream = bench.items.map((item) => item.id), away = basicItems().filter((item) => !inStream.includes(item.id));
        const free = inStream.filter((id) => !sending.has(id) && !queued.has(id));
        switch (next() % 11) {
          case 0: case 1: { const id = pick(free); if (id !== undefined) sending.add(id); break; }                       // his press: the write is on its way
          case 2: { const id = pick([...sending]); if (id !== undefined) sending.delete(id); break; }                   // undone, or refused
          case 3: { const id = pick(free); if (id !== undefined) queued.add(id); break; }                               // queued with no network
          case 4: { const id = pick([...queued]); if (id !== undefined) queued.delete(id); break; }                     // discarded
          case 5: { const id = pick(inStream); if (id !== undefined) { bench.leave(id, next() % 2 === 0 ? "Answered at the terminal: 1" : null); sending.delete(id); queued.delete(id); } break; }
          case 6: { const one = pick(away); if (one !== undefined) { bench.items = [...bench.items, one]; bench.stored.delete(one.id); } break; }   // hera gives it back
          case 7: { const id = pick(inStream); if (id !== undefined) bench.alter(id, changed); break; }                 // its next step, under its own id
          case 8: { made += 1; const first = basicItems()[next() % basicItems().length]!;
            bench.items = [...bench.items, { ...first, id: "qna:" + String(seed).padStart(6, "0") + String(made).padStart(6, "0"), tag: String(seed * 1000 + made).padStart(16, "0"),
              since: next() % 2 === 0 ? "2020-01-01T00:00:00.000Z" : "2030-01-01T00:00:00.000Z" }];
            arrivals += 1; break; }
          case 9: { const id = pick(inStream); if (id !== undefined) { bench.hold(id); sending.delete(id); queued.delete(id); } break; }   // hera holds a write on it
          default: notSent = next() % 3; bench.now += (next() % 5) * 1_000;                                              // the answers not sent, and time
        }
        bench.local = { ...marks({ sending: [...sending], queued: [...queued], notSent: { blocking: notSent, rest: 0 }, lines: [...sending].map((id) => [id, "Sending"]) }) };
        const after = drawn(bench.take());
        // Each row that stood and stands: as the row of what was that its item's row became, where it did (its item's new form is then
        // another row, under the item's own key), and else by its key.
        const place = (row: { key: string; of: string }): number => {
          const became = after.findIndex((one) => one.of === "was:" + row.of && before.every((stood) => stood.key !== one.key));
          return became !== -1 ? became : after.findIndex((one) => one.key === row.key);
        };
        const stood = before.map(place).filter((at) => at !== -1);
        const said = "seed " + String(seed) + ", turn " + String(turn) + ": " + JSON.stringify({ before: before.map((one) => one.of), after: after.map((one) => one.of) });
        expect(stood, "the rows that stood keep their order, " + said).toEqual([...stood].sort((a, b) => a - b));
        const came = after.map((_, at) => at).filter((at) => !stood.includes(at));
        if (stood.length > 0 && came.length > 0) expect(Math.min(...came), "no row comes before a row that stood, " + said).toBeGreaterThan(Math.max(...stood));
        returns += came.filter((at) => before.every((one) => one.of !== after[at]!.of) && basicItems().some((item) => item.id === after[at]!.key)).length;
        steps += 1;
        before = after;
      }
    }
    // The sequences did bring rows back, and new ones: the case is of something.
    expect([steps, returns > 100, arrivals > 100]).toEqual([2400, true, true]);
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
