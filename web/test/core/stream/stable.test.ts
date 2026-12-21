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
import type { LocalState, Section } from "../../../src/core/stream/local";
import { StreamModel } from "../../../src/core/stream/model";
import { GATHER_MS, READY_WAIT_MS, shapeOf, StableStream, swept, trailed, upheld } from "../../../src/core/stream/stable";
import type { GroupSlot, ItemSlot, Slot, StableRows } from "../../../src/core/stream/stable";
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

function marks(of: { sending?: string[]; queued?: string[]; notSent?: number; lines?: [string, string][]; returned?: string[] }): LocalState {
  return { ...NO_MARKS, sending: new Set(of.sending ?? []), queued: new Set(of.queued ?? []), notSent: of.notSent ?? 0,
    sendingLines: new Map(of.lines ?? []), returned: new Set(of.returned ?? []) };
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
  // The keys of the unreachable hosts' groups that John has open.
  open = new Set<string>();

  // What each taking drew before the one that is made: the rule is held against it at every taking of every case (`ruled`).
  #before: StableRows | null = null;

  take(): StableRows {
    this.model.update(this.items, decodeCounts(BASIC.counts), this.health, this.local);
    const opened = !this.list.drawn;
    const rows = this.list.take({
      sections: this.model.view.get().sections, local: this.local, fullSwipe: true, nowMs: this.now, timeZone: LA, settled: this.settled,
      shown: (item) => this.copies.get(item.id) ?? item, ready: (item) => !this.coming.has(item.id), stored: (id) => this.stored.get(id) ?? null, openGroups: this.open,
    });
    // The steps of the taking made nothing the rule had to put right, and what is drawn keeps the rule against what was drawn.
    expect(this.list.refused, "the rows the taking's last step had to put at the end").toBe(0);
    if (!opened && this.#before !== null) expect(broken(this.#before, rows), "the rule, against the drawing before").toEqual([]);
    this.#before = rows.gathering ? null : rows;
    return rows;
  }

  // The list is opened anew at the next taking, as at his Refresh: no drawing before it binds that one.
  reopen(): void {
    this.list.reopen();
    this.#before = null;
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
      answer: { answer_id: null, by: "app", device_id: "0123456789ab", via: null, path: "screen", choice: "1", choices: null, condition: null, text: null, given_at: at, hold_id: null, due_at: null,
        receipt: { ...receipt, at }, decision: null } });
  }

}

// Every row at the list's own level, in the order drawn: the sections', then what came since.
// The rule, said without the code that keeps it: each way in which the drawing `after` breaks it against the drawing `before`, in a line. A row
// stood where `before` drew it, or where `before` drew the item's own row that it is now the row of what was of. No row that did not stand is
// drawn before one that did; and the rows that stood are in the order they had.
function broken(before: StableRows, after: StableRows): string[] {
  const was = all(before).map((slot) => slot.key), drew = new Set(was);
  // The key that a row of what was, or a group of what was, stood under: its item's id, or the group's own key; null for any other row.
  const of = (slot: Slot): string | null => (slot.type === "item" && slot.stale !== null ? slot.id : slot.type === "group" ? slot.was : null);
  const takes = (slot: Slot): string | null => {
    const stood = of(slot);
    return stood !== null && !drew.has(slot.key) && drew.has(stood) ? stood : null;
  };
  const stale = new Set(all(after).flatMap((slot) => takes(slot) ?? []));
  // The place in `before` that each row of `after` stands at: -1 for a row that did not stand.
  const place = all(after).map((slot) => {
    const stood = takes(slot);
    return stood !== null ? was.indexOf(stood) : drew.has(slot.key) && !stale.has(slot.key) ? was.indexOf(slot.key) : -1;
  });
  const faults: string[] = [];
  const lastStood = place.reduce((last, at, index) => (at >= 0 ? index : last), -1);
  place.forEach((at, index) => { if (at < 0 && index < lastStood) faults.push("the row " + (all(after)[index]?.key ?? "") + " is new and is drawn before a row that stood"); });
  const order = place.filter((at) => at >= 0);
  if (order.some((at, index) => index > 0 && at < (order[index - 1] ?? -1))) faults.push("the rows that stood stand in another order: " + order.join(" "));
  return faults;
}

// The key each row at the list's own level stood under, in the order drawn: a group of what was by the key of the group it was.
function stoodAs(rows: StableRows): string[] {
  return all(rows).map((slot) => (slot.type === "group" && slot.was !== null ? slot.was : slot.key));
}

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
  it("aRowWhoseItemHeraTookStandsAsItWasThroughHisOwnPressUntilTheListIsOpenedAnew", () => {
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
    // His own press on another row: that row goes at once (J100), and it alone. The rows of what was stand (his second word of 2026-12-03:
    // the rows closed up by more than the row he had dealt with, and what came under his pointer was not the row he reached for).
    const other = live(both).find((key) => all(both).some((slot) => slot.type === "item" && slot.key === key));
    if (other === undefined) throw new Error("no row is left to press");
    bench.local = marks({ sending: [other], lines: [[other, "Sending"]] });
    const pressed = bench.take();
    expect([live(pressed), was(pressed).map(([id, what]) => [id, what]).sort()]).toEqual([before.filter((key) => key !== poll && key !== yesno && key !== other),
      [[poll, "gone"], [yesno, "gone"]].sort()]);
    // Undone: his row is back, at the list's end, and the rows of what was stand still.
    bench.local = NO_MARKS;
    const undone = bench.take();
    expect([live(undone), undone.appended.map((slot) => slot.key), was(undone).length]).toEqual([[...before.filter((key) => key !== poll && key !== yesno && key !== other), other], [other], 2]);
    // A fresh open keeps none.
    bench.reopen();
    expect(was(bench.take())).toEqual([]);
  });

  it("aRowThisDevicesWriteTookIsGoneAtThePressAndComesAtTheEndOnceTheWriteIsUndoneOrRefused", () => {
    const bench = new Bench();
    const before = bench.take();
    const was = slotOf(before, poll);
    expect(keys(before).indexOf(poll), "the row is not the last, so that its place can be told from the end").toBeLessThan(keys(before).length - 1);
    // His press: the mark of the write on its way takes the row, before hera has said anything.
    bench.local = marks({ sending: [poll], lines: [[poll, "Sending 2"]] });
    const sent = bench.take();
    expect(keys(sent)).toEqual(keys(before).filter((key) => key !== poll));
    expect(bench.list.keyedIds(new Set()), "no key moves to a row that is not drawn").not.toContain(poll);
    // Undone within the hold, or refused by hera: the mark lifts with the item in the stream still, and the row is drawn again as it was, at the
    // list's end: the rows under it closed up at his press, and a row put back where it stood would come under his pointer (the hard rule).
    bench.local = NO_MARKS;
    const undone = bench.take();
    expect([keys(undone), undone.appended.map((slot) => slot.key)]).toEqual([[...keys(before).filter((key) => key !== poll), poll], [poll]]);
    expect([slotOf(undone, poll).row, slotOf(undone, poll).actions]).toEqual([was.row, was.actions]);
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
    bench.reopen();
    expect(bench.list.places).toEqual(drawn.filter((id) => id !== poll));
  });

  it("aRowWhoseWriteHeraHoldsComesBackAtTheEndAtAnUndoAndAsAnArrivalOnceTheWriteIsApplied", () => {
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
    // Undone: the item is back as it was, and its row is drawn again at the list's end (the hard rule: nothing comes before a row that stood).
    bench.items = basicItems();
    const back = bench.take();
    expect([keys(back), back.appended.map((slot) => slot.key)]).toEqual([[...keys(before).filter((key) => key !== poll), poll], [poll]]);
    expect([slotOf(back, poll).row, slotOf(back, poll).actions]).toEqual([slotOf(before, poll).row, slotOf(before, poll).actions]);

    // A hold this device knows no write for, as another device's: a row hera took, which stands as it was. Its time passes with nothing undone,
    // the write is applied, and should the item come back, it is an arrival, at the end.
    const at = keys(back).indexOf(yesno);
    bench.hold(yesno);
    const held = bench.take();
    expect([was(held), keys(held).length]).toEqual([[[yesno, "gone", at]], keys(back).length]);
    bench.applied(yesno, "Answered: no");
    bench.take();
    bench.items = basicItems();
    const again = bench.take();
    expect([again.appended.map((slot) => slot.key), was(again)]).toEqual([[poll, yesno], [[yesno, "gone", at]]]);
  });

  it("anAnswerQueuedWithNoNetworkTakesItsRowAndADiscardPutsItBackAtTheEnd", () => {
    const bench = new Bench();
    const before = bench.take();
    bench.local = marks({ queued: [poll] });
    const after = bench.take();
    expect([keys(after), after.appended]).toEqual([keys(before).filter((key) => key !== poll), []]);
    expect(bench.list.keyedIds(new Set())).not.toContain(poll);
    // The answer is discarded from the review: the question is his to answer again, at the list's end (the hard rule).
    bench.local = NO_MARKS;
    const back = bench.take();
    expect([keys(back), back.appended.map((slot) => slot.key)]).toEqual([[...keys(before).filter((key) => key !== poll), poll], [poll]]);
    expect([slotOf(back, poll).row, slotOf(back, poll).actions]).toEqual([slotOf(before, poll).row, slotOf(before, poll).actions]);
    // At a fresh open with the answer queued, the row is not drawn either.
    bench.local = marks({ queued: [poll] });
    bench.reopen();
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

  // The lead's ruling of 2026-12-05, on John's "I selected 'Confirm goal', but this selection never actually happened in the session": the row
  // of an answer that did not go comes back saying `Not sent`, at the list's end as any row that comes back; and when he opens it, and the word
  // goes, it is the same row where it stands: no row of what was, no new row at the end, its shape and its count of shapes as they were. A word
  // on the marks' line would have made it another row by its going (`asksOtherwise`), which is why it is none of the marks.
  it("aRowWhoseAnswerDidNotGoComesBackAtTheEndSayingNotSentAndIsTheSameRowOnceTheWordGoes", () => {
    const bench = new Bench();
    const before = bench.take();
    expect(keys(before).indexOf(poll)).toBeLessThan(keys(before).length - 1);
    bench.local = marks({ sending: [poll], lines: [[poll, "Sending 2"]] });
    bench.take();
    // hera refused it: the mark of the write lifts, and the device's mark of an answer that did not go stands.
    bench.local = marks({ returned: [poll] });
    const back = bench.take();
    expect([keys(back), back.appended.map((slot) => slot.key), slotOf(back, poll).row.notSent]).toEqual([[...keys(before).filter((key) => key !== poll), poll], [poll], true]);
    expect([slotOf(back, poll).shape, slotOf(back, poll).row.marks], "the shape of the row he pressed, and its marks").toEqual([slotOf(before, poll).shape, slotOf(before, poll).row.marks]);
    // He opens it: the word goes, and nothing else of the list changes.
    bench.local = NO_MARKS;
    const opened = bench.take();
    expect([keys(opened), was(opened), slotOf(opened, poll).row.notSent, slotOf(opened, poll).nth, slotOf(opened, poll).held]).toEqual([keys(back), [], false, slotOf(back, poll).nth, false]);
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
    bench.reopen();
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

  // Such a row keeps the box it stood in (John's word of 2026-12-03: what he sees does not change under him; read in webkit-phone, a chat's row
  // grew by a line four seconds after his answer to its session's poll, and every row under it would have moved by that line). The row says
  // `held` while it reads otherwise than in the shape it was first drawn whole in, by which the screen holds it to the height it had; it is
  // held no more where it reads in that shape again, and at a fresh open; and at no press of his on another row (his second word of that day:
  // nothing under his pointer changes but by his own act on it).
  it("aRowThatOffersNoAnswerAndReadsOtherwiseKeepsItsBoxUntilTheListIsOpenedAnew", () => {
    const bench = new Bench();
    const before = bench.take();
    const plain = all(before).flatMap((slot) => (slot.type === "item" && !slot.item.positron && slot.row.line !== null && slot.actions.listed === null && slot.actions.options.length === 0 ? [slot] : []))[0];
    if (plain === undefined) throw new Error("the fixture has no row with a line and without an answer");
    const said = plain.item.ask ?? "";
    expect(all(before).filter((slot) => slot.type === "item" && slot.held), "no row is held as the list is first drawn").toEqual([]);
    bench.alter(plain.id, (item) => ({ ...item, rev: item.rev + 1, ask: said + " (said more)" }));
    expect(slotOf(bench.take(), plain.id).held, "in other words than it stood in").toBe(true);
    bench.alter(plain.id, (item) => ({ ...item, rev: item.rev + 1, ask: said + " (and more)" }));
    expect(slotOf(bench.take(), plain.id).held, "in others still").toBe(true);
    bench.alter(plain.id, (item) => ({ ...item, rev: item.rev + 1, ask: said }));
    expect(slotOf(bench.take(), plain.id).held, "in the words it stood in").toBe(false);
    bench.alter(plain.id, (item) => ({ ...item, rev: item.rev + 1, ask: said + " (said more)" }));
    expect(slotOf(bench.take(), plain.id).held).toBe(true);
    // His own press on another row: that row goes, and this one keeps its box still.
    bench.local = marks({ sending: [poll], lines: [[poll, "Sending 1"]] });
    const pressed = bench.take();
    expect([slotOf(pressed, plain.id).held, slotOf(pressed, plain.id).row.line === plain.row.line]).toEqual([true, false]);
    // A fresh open: every row is drawn anew, in its own box.
    bench.reopen();
    expect(all(bench.take()).filter((slot) => slot.type === "item" && slot.held)).toEqual([]);
  });

  // A row that offered no answer and comes to offer one is a new row as much as one that offers others: its buttons would not fit the box it
  // had, and they are new under his finger. The row that stood stands as it was, and the item's row is at the end.
  it("aRowThatComesToOfferAnswersStandsAsItWasAndItsNewRowIsAtTheEnd", () => {
    const bench = new Bench();
    const before = bench.take();
    const asked = slotOf(before, poll);
    const plain = all(before).flatMap((slot) => (slot.type === "item" && !slot.item.positron && slot.row.line !== null && slot.actions.listed === null && slot.actions.options.length === 0 ? [slot] : []))[0];
    if (plain === undefined) throw new Error("the fixture has no row with a line and without an answer");
    const at = keys(before).indexOf(plain.id);
    // Its item is a poll's now, with the poll's options.
    bench.alter(plain.id, (item) => ({ ...asked.item, id: item.id, rev: item.rev + 1, since: item.since, asker: item.asker }));
    const after = bench.take();
    expect(slotOf(after, plain.id).actions.options.length, "the item's row offers answers now").toBeGreaterThan(0);
    expect([was(after), after.appended.map((slot) => slot.key), slotOf(after, plain.id).held]).toEqual([[[plain.id, "changed", at]], [plain.id], false]);
  });

  // Only a write of this device takes a row out of the list (J100). A write from elsewhere that hera holds, his own from another device among
  // them, is a row hera took: on this device nothing was pressed, and the row stands as it was, where it stood. (Until 2026-12-03 any write
  // that hera held kept the row's place and drew nothing in it, and every row under it came up by no press here.)
  it("aRowThatAWriteFromElsewhereHoldsStandsAsItWasAndOnlyThisDevicesOwnWriteTakesARow", () => {
    const bench = new Bench();
    const before = bench.take();
    const at = keys(before).indexOf(poll);
    // Held by hera for a write this device did not make.
    bench.hold(poll);
    const held = bench.take();
    expect([was(held), keys(held).length, bench.list.places.includes(poll)]).toEqual([[[poll, "gone", at]], keys(before).length, false]);
    // This device's own answer to another row: its marks name it as it goes, the row leaves at once, and its place is kept for as long as hera holds the write.
    bench.local = marks({ sending: [yesno], lines: [[yesno, "Sending 1"]] });
    bench.hold(yesno);
    const pressed = bench.take();
    expect([keys(pressed).includes(yesno), bench.list.places.includes(yesno)]).toEqual([false, true]);
    bench.local = NO_MARKS;
    expect([keys(bench.take()).includes(yesno), bench.list.places.includes(yesno)], "while hera holds it, with this device's marks gone").toEqual([false, true]);
  });

  // John, 2026-12-03: "when I get to inbox zero, the screen should be likewise clear" and "I should never see entries in the inbox that I
  // cannot interact with". A row of what was stands so that nothing under it moves; with no row after it there is nothing to move, and it
  // leaves by itself: at once where it is the list's last row, and in the drawing that takes the last row after it.
  it("aRowOfWhatWasWithNoRowAfterItLeavesByItselfAndTheListIsClearAtInboxZero", () => {
    const bench = new Bench();
    const before = bench.take();
    const order = keys(before), last = order.at(-1)!, first = order[0]!;
    expect(all(before).every((slot) => slot.type === "item"), "the sample's rows are items' rows").toBe(true);
    expect(bench.list.trailed).toBe(false);
    // hera takes the list's last row: nothing stands after it, and it is gone.
    bench.leave(last, "Answered at the terminal");
    const ended = bench.take();
    expect([keys(ended), was(ended), bench.list.trailed]).toEqual([order.slice(0, -1), [], true]);
    bench.take();
    expect(bench.list.trailed).toBe(false);
    // hera takes the first: every other row stands after it, and it stands as it was.
    bench.leave(first, "Answered at the terminal");
    expect(was(bench.take())).toEqual([[first, "gone", 0]]);
    // He answers every row that is left, one by one. The row of what was stands for as long as one of them stands after it, and goes with the last.
    const rest = order.slice(1, -1);
    rest.forEach((key, at) => {
      bench.local = marks({ sending: rest.slice(0, at + 1) });
      const pressed = bench.take();
      expect([live(pressed), was(pressed).length], "after his answer to " + key).toEqual([rest.slice(at + 1), at + 1 < rest.length ? 1 : 0]);
    });
    expect(keys(bench.take()), "inbox zero: the list holds no row").toEqual([]);
  });

  // J147 (John, 2026-12-04: "I don't want to ever have to click the "Refresh" button. The contents of the Inbox pane should always be current and
  // always be actionable"). A row of what was that has another row after it stood until a fresh open, which his Refresh made. The screen lets it
  // go now, by its key (`sweep`), where its going moves nothing a pointer rests on, and the next taking takes it out: the rows after it come up in
  // their order, and nothing of it is kept, so that its item, asked again, is an arrival at the list's end as after a row the list's end let go.
  it("aRowOfWhatWasTheScreenLetsGoIsTakenOutAtTheNextTakingAndNothingOfItIsKept", () => {
    const bench = new Bench();
    const order = keys(bench.take()), first = order[0]!, second = order[1]!;
    bench.leave(first, "Answered at the terminal");
    const stood = bench.take();
    expect([live(stood), was(stood)]).toEqual([order.slice(1), [[first, "gone", 0]]]);
    const key = all(stood)[0]!.key;
    expect(key, "the row of what was has a key of its own, which is not its item's").not.toBe(first);
    // A key that is no row of what was is refused, and nothing is kept of it: a row that can be pressed, the item's own id, a key the list does not hold, none at all.
    expect([bench.list.sweep([second]), bench.list.sweep([first]), bench.list.sweep(["no:such:row"]), bench.list.sweep([])]).toEqual([false, false, false, false]);
    expect([keys(bench.take()), was(bench.take())], "a taking after keys that were refused").toEqual([keys(stood), [[first, "gone", 0]]]);
    // The row of what was, named among keys that are refused: taken, and gone at the next taking, with the rows after it in their order.
    expect(bench.list.sweep([second, key, "no:such:row"])).toBe(true);
    const after = bench.take();
    expect([keys(after), was(after)]).toEqual([order.slice(1), []]);
    // It is asked for once: the taking forgot it, and a second asking finds no such row.
    expect(bench.list.sweep([key])).toBe(false);
    expect(keys(bench.take())).toEqual(order.slice(1));
    // Its item, in the stream again, is an arrival at the list's end, and no row of what was is made of the row that left.
    bench.items = basicItems();
    const back = bench.take();
    expect([keys(back), back.appended.map((slot) => slot.key), was(back)]).toEqual([[...order.slice(1), first], [first], []]);
    // A fresh open lets go of what the screen asked for and the list has not yet taken out.
    bench.leave(second, "Answered at the terminal");
    const again = bench.take(), secondKey = all(again).find((slot) => slot.type === "item" && slot.stale !== null)!.key;
    expect(bench.list.sweep([secondKey])).toBe(true);
    bench.reopen();
    expect(was(bench.take())).toEqual([]);
  });

  // A row hera reads again is its item's own row, drawn as it was for the moment: the screen cannot let it go, though it names it.
  it("aRowHeraReadsAgainIsNoRowOfWhatWasAndIsNotLetGo", () => {
    const bench = new Bench();
    const order = keys(bench.take());
    bench.alter(poll, (item) => ({ ...item, rev: item.rev + 1, marks: { ...item.marks, rereading: true } }));
    const meanwhile = bench.take();
    expect(slotOf(meanwhile, poll).stale).toBe("reading");
    expect(bench.list.sweep([slotOf(meanwhile, poll).key])).toBe(false);
    expect([keys(bench.take()), slotOf(bench.take(), poll).stale]).toEqual([order, "reading"]);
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

  // What the numbers of the page are counted without (audit-53, Q4(a); J126): the list says which of the model's items it has no row of because the
  // row waits for its text, at every taking, so that the title, the badge and a section's header count such an item from the drawing that draws its
  // row and not from hera's word of it. Until 2026-12-18 nothing said it, and each number stood one over the rows for 1.5 to 3 s.
  it("theListSaysWhichItemsRowsItKeepsOffAndNoneWhileItGathersOrOnceTheRowIsDrawn", () => {
    const bench = new Bench();
    expect([...bench.list.keptOff], "a list that has taken nothing").toEqual([]);
    bench.coming = new Set([poll]);
    // A list that gathers draws no row at all, and keeps none off: nothing drawn says another number than the model's.
    expect([bench.take().gathering, [...bench.list.keptOff]]).toEqual([true, []]);
    // Drawn without the row once the gathering has had its time: that item, and no other.
    bench.now += GATHER_MS;
    const without = bench.take();
    expect([keys(without).includes(poll), [...bench.list.keptOff]]).toEqual([false, [poll]]);
    expect(bench.model.orderedIds, "the model lists the item all the while").toContain(poll);
    // A taking that changes nothing says the same; and the row drawn, with its text or without it, is kept off no more.
    bench.take();
    expect([...bench.list.keptOff]).toEqual([poll]);
    bench.now += READY_WAIT_MS;
    expect([keys(bench.take()).includes(poll), [...bench.list.keptOff]], "drawn as it is, once it has been waited for").toEqual([true, []]);

    // An item that comes to a list that stands, its text on its way: kept off until the text is in hand, then drawn at the end.
    const standing = new Bench();
    const start = standing.take();
    expect([...standing.list.keptOff]).toEqual([]);
    const came = { ...basicItems().find((item) => item.id === poll)!, id: "qna:0c0c0c0c0c0c", tag: "0c".repeat(8), since: "2026-11-07T22:19:00.000Z" };
    standing.items = [...standing.items, came];
    standing.coming = new Set([came.id]);
    expect([keys(standing.take()), [...standing.list.keptOff]]).toEqual([keys(start), [came.id]]);
    standing.coming = new Set();
    expect([standing.take().appended.map((slot) => slot.key), [...standing.list.keptOff]]).toEqual([[came.id], []]);

    // A row that is drawn and whose text is on its way again is drawn as it was: it has its row, and is none of them.
    standing.alter(poll, (item) => ({ ...item, rev: item.rev + 1, positron: true, withheld: true, ask: null, options: null }));
    standing.coming = new Set([poll]);
    expect([keys(standing.take()).includes(poll), [...standing.list.keptOff]]).toEqual([true, []]);
    // An item that leaves while its row is kept off is no item of the model's, and is kept off no more.
    const leaves = new Bench();
    leaves.coming = new Set([poll]);
    leaves.take();
    leaves.now += GATHER_MS;
    leaves.take();
    expect([...leaves.list.keptOff]).toEqual([poll]);
    leaves.leave(poll, "Answered at the terminal: 2");
    leaves.take();
    expect([...leaves.list.keptOff]).toEqual([]);
    // And a list opened anew holds none until it has drawn again.
    const anew = new Bench();
    anew.coming = new Set([poll]);
    anew.take();
    anew.now += GATHER_MS;
    anew.take();
    anew.reopen();
    expect([...anew.list.keptOff]).toEqual([]);
    expect([anew.take().gathering, [...anew.list.keptOff]]).toEqual([true, []]);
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

  // A row that was never drawn whole has no box to keep: with its text it would be taller where it stands, by its line and its answers, and
  // every row under it would move by no press of his (the hard rule of 2026-12-03). So the row that stands stands as it was, of its first line
  // alone and inert, and the item's whole row is at the end. A row that was whole before, and whose text went at a purge, takes its text back
  // into the box it had (aPurgeTakesTheRowsTextAndLeavesEachRowAtItsPlace).
  it("textThatComesToARowNeverDrawnWholeLeavesThatRowAsItWasAndItsWholeRowIsAtTheEnd", () => {
    const bench = new Bench();
    const withheld = (item: Item): Item => ({ ...item, positron: true, withheld: true, ask: null, options: null });
    const whole = basicItems().find((item) => item.id === poll)!;
    bench.alter(poll, withheld);
    const before = bench.take();
    const at = keys(before).indexOf(poll);
    expect([slotOf(before, poll).row.line, slotOf(before, poll).whole]).toEqual([null, false]);
    // The copy with its text is in hand now.
    bench.copies.set(poll, { ...whole, positron: true });
    const after = bench.take();
    expect([was(after), after.appended.map((slot) => slot.key), keys(after).length]).toEqual([[[poll, "changed", at]], [poll], keys(before).length + 1]);
    const stood = all(after)[at];
    expect(stood?.type === "item" ? [stood.row.line, stood.whole] : null, "the row that stood, as it was").toEqual([null, false]);
    expect([slotOf(after, poll).row.line, slotOf(after, poll).whole]).toEqual([whole.ask, true]);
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
    bench.reopen();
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
    // A fresh open sorts it: his own Refresh, his own filter.
    bench.reopen();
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

  // C1.6 for a row of what was: a Positron item's row that hera took stands as it was, with its words; the purge of a page that is put away takes
  // every word of it, the title with the line and the options, from the row that is drawn and from the item it is drawn of. What stands is the row
  // of that item without its text, at its place, inert as before. (Read in a browser first: the row of a Positron question that John's own
  // message had closed still read the session's title while the page was hidden.) And no shape the list keeps of any row holds a word of it.
  it("aPurgeTakesEveryWordOfAPositronRowOfWhatWas", () => {
    const bench = new Bench();
    const whole = basicItems().find((item) => item.id === poll)!;
    const words = [whole.ask ?? "", whole.asker.title ?? "", ...(whole.options ?? []).map((option) => option.label ?? "")].filter((word) => word.length > 3);
    expect(words.length, "the words of the sample").toBeGreaterThan(2);
    bench.alter(poll, (item) => ({ ...item, positron: true, withheld: true, ask: null, options: null, asker: { ...item.asker, title: null } }));
    bench.copies.set(poll, { ...whole, positron: true });
    const before = bench.take();
    const at = keys(before).indexOf(poll);
    bench.leave(poll, "Answered at the terminal: 2");
    const stood = all(bench.take())[at];
    expect(stood?.type === "item" ? [stood.stale, stood.row.line, stood.row.title] : null, "the row of what was, with its words").toEqual(["gone", whole.ask, whole.asker.title]);
    const kept = (of: unknown): string[] => words.filter((word) => JSON.stringify(of).includes(JSON.stringify(word).slice(1, -1)));
    expect(kept(stood).length, "the words in the row before the purge").toBe(words.length);
    bench.copies.delete(poll);
    bench.list.purged();
    const purged = all(bench.take())[at];
    expect(purged?.type === "item" ? [purged.stale, purged.key === stood?.key, purged.whole, purged.row.line, purged.row.title, purged.item.withheld, purged.actions.options, purged.actions.listed] : null,
      "the same row of what was, of the item without its text").toEqual(["gone", true, false, null, "Positron item", true, [], null]);
    expect(kept(purged), "the words of the item in the row after the purge").toEqual([]);
    // A row's shape is a mark of its words, and no word.
    expect(kept(shapeOf(presentRow({ ...whole, positron: true }, NO_MARKS, T0, LA), rowActions({ ...whole, positron: true }, NO_MARKS, true, false)))).toEqual([]);
    expect(stood?.type === "item" && /^[0-9a-f]{16}$/.test(stood.shape)).toBe(true);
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
    bench.local = marks({ notSent: 2 });
    const after = bench.take();
    expect(keys(after).slice(0, before.length)).toEqual(before);
    expect(after.appended.map((slot) => [slot.type, slot.type === "review" ? slot.count : null])).toEqual([["review", 2]]);
    // It reads how many there are now.
    bench.local = marks({ notSent: 1 });
    expect(bench.take().appended.map((slot) => (slot.type === "review" ? slot.count : null))).toEqual([1]);
    bench.local = NO_MARKS;
    const gone = bench.take();
    expect([keys(gone), gone.appended], "no row is kept with nothing left").toEqual([before, []]);
    // At a fresh open with answers not sent, the row heads the questions as the model has it.
    bench.local = marks({ notSent: 3 });
    bench.reopen();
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
    bench.reopen();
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
    // His own answers take its items, each waiting in the outbox for the host: their rows are gone from the group, and a group left with none
    // by his own press goes with them, at the press (J100), no group of what was in its place.
    bench.local = marks({ queued: group.ids });
    const none = bench.take();
    expect([groups(none).some((one) => one.key.endsWith(group.key)), keys(none)]).toEqual([false, keys(before).filter((key) => key !== group.key)]);
  });

  // The hard rule, for a group (John, 2026-12-03: "If there is a button under my cursor, there should never, ever, be any way in which the content under
  // that cursor can change without me explicitly changing it"). An unreachable host's group left its place by itself when its host was reachable
  // again, or when hera took the items it held, and every row under it came up by a row, by as many more as it stood open with. It stands now as
  // it was drawn, a group of what was, with the rows it had, each a row of what was; and the items that wait again are rows at the list's end.
  it("aGroupWhoseHostIsReachableAgainStandsAsItWasAndItsItemsComeAtTheEnd", () => {
    const bench = new Bench();
    bench.health = basicHealth();
    const before = bench.take();
    const group = all(before).find((slot): slot is GroupSlot => slot.type === "group");
    if (group === undefined) throw new Error("the sample has no unreachable host's group");
    const at = keys(before).indexOf(group.key), held = group.items.map((slot) => slot.id);
    const everyHeld = all(before).flatMap((slot) => (slot.type === "group" ? slot.items.map((item) => item.id) : []));
    expect([at >= 0 && at < keys(before).length - 1, held.length > 0], "the group stands with rows under it, and holds items").toEqual([true, true]);
    // Every host is reachable again.
    bench.health = null;
    const after = bench.take();
    const stood = all(after)[at];
    if (stood === undefined || stood.type !== "group") throw new Error("no group stands where the group stood");
    // The group at its place, under a key of its own, as it was drawn: the same host, the same count, each row inside it a row of what was.
    expect([stood.was, stood.stale, stood.key !== group.key, stood.host, stood.since, stood.items.map((slot) => [slot.id, slot.stale])])
      .toEqual([group.key, "changed", true, group.host, group.since, held.map((id) => [id, "changed"])]);
    // Every row that stood stands where it stood, but a group of what was at the list's very end, which leaves by itself; and the items
    // that the groups held are rows of their own after all of them.
    const places = stoodAs(after);
    expect(places.slice(0, at + 2)).toEqual(keys(before).slice(0, at + 2));
    expect(places.filter((key) => !everyHeld.includes(key))).toEqual(keys(before).slice(0, places.length - everyHeld.length));
    expect(places.slice(-everyHeld.length).sort()).toEqual([...everyHeld].sort());
    // No key moves into it, opened or not; the items' own rows are the ones the keys find.
    const ids = bench.list.keyedIds(new Set([group.key, stood.key]));
    expect(held.map((id) => [ids.filter((one) => one === id).length, ids.indexOf(id) > at])).toEqual(held.map(() => [1, true]));
    // It stands through every later drawing, the host lost again among them, whose group is then an arrival of its own.
    expect(keys(bench.take())).toEqual(keys(after));
    bench.health = basicHealth();
    const again = bench.take();
    expect([all(again)[at]?.key, all(again).flatMap((slot, place) => (slot.type === "group" && slot.was === null && slot.key === group.key ? [place > at] : []))]).toEqual([stood.key, [true]]);
    // A fresh open keeps no group of what was.
    bench.health = null;
    bench.reopen();
    expect(all(bench.take()).some((slot) => slot.type === "group")).toBe(false);
  });

  // J147, for a group: the screen lets go of a group of what was by its key, where its going moves nothing a pointer rests on, and the next
  // taking takes it out whole. The rows inside it are no rows of their own to let go, and the key it stood under as a group is not its key.
  it("aGroupOfWhatWasTheScreenLetsGoIsTakenOutWholeAtTheNextTaking", () => {
    const bench = new Bench();
    bench.health = basicHealth();
    const before = bench.take();
    const group = all(before).find((slot): slot is GroupSlot => slot.type === "group");
    if (group === undefined) throw new Error("the sample has no unreachable host's group");
    const at = keys(before).indexOf(group.key);
    bench.open = new Set([group.key]);
    bench.take();
    bench.health = null;
    const after = bench.take(), stood = all(after)[at];
    if (stood === undefined || stood.type !== "group" || stood.was === null) throw new Error("no group of what was stands where the group stood");
    expect(stood.items.length, "the rows inside the group of what was").toBeGreaterThan(0);
    // Refused: a row inside it, the key it stood under while it was a group, and the items' own rows at the list's end.
    expect([bench.list.sweep(stood.items.map((slot) => slot.key)), bench.list.sweep([group.key]), bench.list.sweep(stood.items.map((slot) => slot.id))]).toEqual([false, false, false]);
    expect(keys(bench.take()), "a taking after keys that were refused").toEqual(keys(after));
    // Its own key: taken, and at the next taking the group is gone with the rows inside it; every other row is where it was among those that stay.
    expect(bench.list.sweep([stood.key])).toBe(true);
    const left = bench.take();
    expect([keys(left), all(left).some((slot) => slot.type === "group" && slot.was !== null && slot.key === stood.key)]).toEqual([keys(after).filter((key) => key !== stood.key), false]);
    expect([bench.list.sweep([stood.key]), keys(bench.take())]).toEqual([false, keys(left)]);
    // The items it held are rows of their own still, each once.
    const ids = bench.list.keyedIds(new Set([group.key, stood.key]));
    expect(stood.items.map((slot) => ids.filter((id) => id === slot.id).length)).toEqual(stood.items.map(() => 1));
  });

  // And for a row of what was inside a group that still is one: let go by its key, it is taken out of the group at the next taking, the row
  // under it comes up, and the group stands with what waits in it.
  it("aRowOfWhatWasInsideAnOpenGroupIsLetGoAndTheGroupStandsWithWhatWaitsInIt", () => {
    const bench = new Bench();
    bench.health = basicHealth();
    // A second question of the unreachable host's, so that its group holds two.
    bench.alter(poll, (item) => ({ ...item, asker: { ...item.asker, host: "clio" } }));
    let key = "";
    const groupOf = (rows: StableRows): GroupSlot => {
      const found = all(rows).find((slot): slot is GroupSlot => slot.type === "group" && slot.was === null && slot.key === key);
      if (found === undefined) throw new Error("the unreachable host's group is no row of the list");
      return found;
    };
    const group = all(bench.take()).find((slot): slot is GroupSlot => slot.type === "group" && slot.was === null && slot.items.length >= 2);
    if (group === undefined) throw new Error("no unreachable host's group holds two rows");
    key = group.key;
    bench.open = new Set([group.key]);
    const before = bench.take();
    const [first, second] = groupOf(before).items.map((slot) => slot.id) as [string, string];
    bench.leave(first, "Answered at the terminal");
    const stood = groupOf(bench.take()), was = stood.items[0]!;
    expect([stood.items.map((slot) => [slot.id, slot.stale]), was.key !== first]).toEqual([[[first, "gone"], [second, null]], true]);
    // Refused: the row that waits in the group, the group, and the item's own id. The row of what was, by its key: taken.
    expect([bench.list.sweep([second, group.key, first]), bench.list.sweep([was.key])]).toEqual([false, true]);
    const after = bench.take(), left = groupOf(after);
    expect([left.key, left.count, left.items.map((slot) => [slot.id, slot.stale]), keys(after)]).toEqual([group.key, 1, [[second, null]], keys(before)]);
    // Asked for once, and gone for good: no later taking draws it, and its item, were it to wait in the group again, would be a row of the group's own.
    expect([bench.list.sweep([was.key]), groupOf(bench.take()).items.map((slot) => slot.key)]).toEqual([false, [second]]);
    expect(bench.list.keyedIds(bench.open).filter((id) => id === first || id === second)).toEqual([second]);
  });

  // The same rule inside a group that still is one (the lead's word of 2026-12-03, for the gap the group's own change left): while the group stood
  // open, the row of an item that another hand took left it, the group read one item fewer, and the rows under that row, in the group and after
  // it, came up by a row. The row stands inside the group now, a row of what was, until the list is opened anew or he shuts the group.
  it("anItemAnotherHandTakesStandsInsideItsOpenGroupAsARowOfWhatWas", () => {
    const groupOf = (rows: StableRows): GroupSlot => {
      const found = all(rows).find((slot): slot is GroupSlot => slot.type === "group" && slot.was === null && slot.items.length >= 2);
      if (found === undefined) throw new Error("no unreachable host's group holds two rows");
      return found;
    };
    const began = (): { bench: Bench; group: GroupSlot; before: StableRows } => {
      const bench = new Bench();
      bench.health = basicHealth();
      // A second question of the unreachable host's, so that its group holds two.
      bench.alter(poll, (item) => ({ ...item, asker: { ...item.asker, host: "clio" } }));
      const group = groupOf(bench.take());
      bench.open = new Set([group.key]);
      return { bench, group, before: bench.take() };
    };
    const { bench, group, before } = began();
    const [first, second] = group.items.map((slot) => slot.id) as [string, string];
    expect([group.items.length, group.count, group.items.map((slot) => slot.stale)]).toEqual([2, 2, [null, null]]);
    // hera took the first, answered at its terminal: its row stands where it stood, inert; the group counts the one that waits.
    bench.leave(first, "Answered at the terminal");
    const after = bench.take();
    const stood = groupOf(after);
    expect([stood.key, stood.count, stood.items.map((slot) => [slot.id, slot.stale]), keys(after)]).toEqual([group.key, 1, [[first, "gone"], [second, null]], keys(before)]);
    expect(stood.items[0]!.key).not.toBe(first);
    // No key moves to it, and it stands through every later drawing.
    expect(bench.list.keyedIds(bench.open).filter((id) => id === first || id === second)).toEqual([second]);
    expect(groupOf(bench.take()).items.map((slot) => slot.key)).toEqual(stood.items.map((slot) => slot.key));
    // He shuts the group, his own press: no row of it is drawn, and none of what was is kept for when he opens it again.
    bench.open = new Set();
    bench.take();
    bench.open = new Set([group.key]);
    const reopened = all(bench.take()).find((slot): slot is GroupSlot => slot.type === "group" && slot.key === group.key);
    expect(reopened?.items.map((slot) => [slot.id, slot.stale])).toEqual([[second, null]]);

    // An item that leaves a group which is shut leaves no row: none was drawn.
    const shut = began();
    shut.bench.open = new Set();
    shut.bench.take();
    shut.bench.leave(first, "Answered at the terminal");
    expect(all(shut.bench.take()).flatMap((slot) => (slot.type === "group" && slot.key === group.key ? [slot.items.map((item) => item.id), slot.count] : []))).toEqual([[second], 1]);

    // His own answer takes a row out of the open group at the press (J100); and where it was the last that waited, the group goes with it,
    // the row of what was inside it too, and no group of what was stands in its place.
    const own = began();
    own.bench.local = marks({ queued: [first] });
    expect(all(own.bench.take()).flatMap((slot) => (slot.type === "group" && slot.key === group.key ? [slot.items.map((item) => [item.id, item.stale])] : []))).toEqual([[[second, null]]]);
    const last = began();
    last.bench.leave(first, "Answered at the terminal");
    last.bench.take();
    last.bench.local = marks({ queued: [second] });
    expect(all(last.bench.take()).some((slot) => slot.type === "group" && (slot.key === group.key || slot.was === group.key))).toBe(false);

    // The host is found again while a row of what was stands inside: the group stands as it was, that row as it was, and the one that waits is at the end.
    const found = began();
    found.bench.leave(first, "Answered at the terminal");
    found.bench.take();
    found.bench.health = null;
    const was = all(found.bench.take()).find((slot): slot is GroupSlot => slot.type === "group" && slot.was === group.key);
    expect([was?.count, was?.stale, was?.items.map((slot) => [slot.id, slot.stale])]).toEqual([1, "changed", [[first, "gone"], [second, "changed"]]]);
  });

  it("aGroupWhoseItemsHeraTookStandsAsItWasAndLeavesByItselfOnlyAtTheListsEnd", () => {
    const bench = new Bench();
    bench.health = basicHealth();
    const before = bench.take();
    const found = all(before).filter((slot): slot is GroupSlot => slot.type === "group");
    const group = found[0], end = found.at(-1);
    if (group === undefined || end === undefined || group === end) throw new Error("the sample has no two unreachable hosts' groups");
    const at = keys(before).indexOf(group.key);
    expect([at < keys(before).length - 1, keys(before).at(-1)], "one group with rows under it, and one at the list's end").toEqual([true, end.key]);
    // hera took every item the first held, answered at their terminals: no item of it waits anywhere. It stands as it was, and says so.
    for (const slot of group.items) bench.leave(slot.id, "Answered at the terminal");
    const after = bench.take();
    const stood = all(after)[at];
    if (stood === undefined || stood.type !== "group") throw new Error("no group stands where the group stood");
    expect([stood.was, stood.stale, stood.items.map((slot) => slot.stale), stoodAs(after)]).toEqual([group.key, "gone", group.items.map(() => "gone"), keys(before)]);
    // And every item of the group at the list's end: nothing that can be pressed stands after that one, and it leaves by itself.
    for (const slot of end.items) bench.leave(slot.id, "Answered at the terminal");
    const last = bench.take();
    expect([stoodAs(last), all(last).filter((slot) => slot.type === "group").map((slot) => slot.key)]).toEqual([keys(before).slice(0, -1), [stood.key]]);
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

// The rule as one function of two drawings (`upheld`), which every taking but a fresh open ends on.
describe("nothing is drawn before a row that stood, and no two rows that stood change places", () => {
  // A stand-in for a row's slot: the rule reads its key, its item's id and what became of it, and nothing else. The rest is one sample's, made once.
  const of = basicItems()[0]!;
  const sample: ItemSlot = { type: "item", key: "", id: "", nth: 1, item: of, grouped: false, run: "rest", row: presentRow(of, NO_MARKS, T0, LA), actions: rowActions(of, NO_MARKS, true, false),
    shape: "", whole: true, stale: null, held: false, own: { shape: "", offers: false } };
  const item = (key: string, id: string = key, stale: ItemSlot["stale"] = null): ItemSlot => ({ ...sample, key, id, stale });
  const list = (sections: [Section, string[]][], appended: string[], stale: Record<string, string> = {}): StableRows => {
    const slot = (key: string): Slot => (key in stale ? item(key, stale[key], "changed") : item(key));
    return { gathering: false, sections: sections.map(([section, keys]) => ({ section, slots: keys.map(slot) })), appended: appended.map(slot) };
  };
  const drawn = (rows: StableRows): unknown => [rows.sections.map((one) => [one.section, one.slots.map((slot) => slot.key)]), rows.appended.map((slot) => slot.key)];

  it("aDrawingThatKeepsTheRuleIsGivenBackAsItIs", () => {
    const before = list([["questions", ["a", "b"]], ["chats", ["c"]]], ["d"]);
    // A row gone at his press, one come at the end, one a row of what was at its place with its item's new row at the end.
    const after = list([["questions", ["was:1:b"]], ["chats", ["c"]]], ["d", "b", "e"], { "was:1:b": "b" });
    const held = upheld(before, after);
    expect([held.rows === after, held.refused]).toEqual([true, 0]);
    expect(broken(before, held.rows)).toEqual([]);
    // A list that gathers, before or after, is no drawing to hold against.
    const gathering: StableRows = { gathering: true, sections: [], appended: [] };
    expect([upheld(gathering, after).rows === after, upheld(before, gathering).rows === gathering]).toEqual([true, true]);
  });

  it("aRowThatDidNotStandIsPutAfterEveryRowThatDid", () => {
    const before = list([["questions", ["a", "b"]], ["chats", ["c"]]], ["d"]);
    // A new row in a section, over a row that stood; a new row before one that came earlier; a new section over the chats.
    const after = list([["questions", ["n1", "a", "b"]], ["notices", ["n2"]], ["chats", ["c"]]], ["n3", "d"]);
    expect(broken(before, after).length).toBeGreaterThan(0);
    const held = upheld(before, after);
    expect(drawn(held.rows)).toEqual([[["questions", ["a", "b"]], ["chats", ["c"]]], ["d", "n1", "n2", "n3"]]);
    expect([held.refused > 0, broken(before, held.rows)]).toEqual([true, []]);
  });

  it("theRowsThatStoodKeepTheirOrderAndTheirPartOfTheList", () => {
    const before = list([["questions", ["a", "b", "c"]]], ["d", "e"]);
    // Two rows that stood have changed places; one that came since is drawn in a section; a row left (his own press).
    const after = list([["questions", ["c", "e", "a"]]], ["d"]);
    const held = upheld(before, after);
    expect(drawn(held.rows)).toEqual([[["questions", ["a", "c"]]], ["d", "e"]]);
    expect(broken(before, held.rows)).toEqual([]);
    // The item's own row, come back under its key while a row of what was of it is made in the same drawing, is the new one: it is at the end, wherever it was put.
    const again = upheld(before, list([["questions", ["b", "a", "was:7:b", "c"]]], ["d", "e"], { "was:7:b": "b" }));
    expect(drawn(again.rows)).toEqual([[["questions", ["a", "was:7:b", "c"]]], ["d", "e", "b"]]);
    // A section whose rows have all gone is not drawn.
    expect(drawn(upheld(before, list([], ["d", "e"])).rows)).toEqual([[], ["d", "e"]]);
  });

  // What may leave by itself: a row of what was with no other row after it. Its going moves nothing that can be pressed.
  it("theRowsOfWhatWasAtTheListsEndLeaveAndOneWithAnotherRowAfterItStands", () => {
    const stale = { "was:1:a": "a", "was:2:c": "c", "was:3:d": "d", "was:4:e": "e" };
    // One with a row after it stands; the run at the end goes, what came since first and then the end of the last section.
    const mixed = trailed(list([["questions", ["was:1:a", "b", "was:2:c"]], ["chats", ["was:3:d"]]], ["was:4:e"], stale));
    expect([drawn(mixed.rows), mixed.gone]).toEqual([[[["questions", ["was:1:a", "b"]]], []], ["was:4:e", "was:3:d", "was:2:c"]]);
    // A row at the end that is no row of what was holds every row before it.
    const held = list([["questions", ["was:1:a", "b"]]], ["was:4:e", "f"], stale);
    expect([trailed(held).rows === held, trailed(held).gone]).toEqual([true, []]);
    // Every row a row of what was: the list is clear.
    expect(drawn(trailed(list([["questions", ["was:1:a"]], ["chats", ["was:3:d"]]], ["was:4:e"], stale)).rows)).toEqual([[], []]);
    // A row hera reads again is its item's row, and holds as any other; a list that gathers is left as it is.
    const reading: StableRows = { gathering: false, sections: [{ section: "questions", slots: [item("was:1:a", "a", "gone"), item("b", "b", "reading")] }], appended: [] };
    expect(trailed(reading).gone).toEqual([]);
    const gathering: StableRows = { gathering: true, sections: [], appended: [] };
    expect(trailed(gathering).rows).toBe(gathering);
  });

  // What the screen lets go (`swept`): the rows of what was it names, wherever they stand, and no other row, whatever it names.
  it("theRowsOfWhatWasTheScreenLetsGoAreTakenOutWhereverTheyStand", () => {
    const stale = { "was:1:a": "a", "was:2:c": "c", "was:3:e": "e", "was:4:g": "g" };
    const rows = list([["questions", ["was:1:a", "b", "was:2:c", "d"]], ["chats", ["was:3:e", "f"]]], ["was:4:g", "h"], stale);
    // Three of the four rows of what was are named, with a row that can be pressed and a key the list does not hold: those three leave, from the
    // middle of a section, from the head of another and from what came since; each row that stays is where it was among those that stay.
    const some = swept(rows, new Set(["was:1:a", "was:3:e", "was:4:g", "b", "h", "no:such:row"]));
    expect([drawn(some.rows), some.gone]).toEqual([[[["questions", ["b", "was:2:c", "d"]], ["chats", ["f"]]], ["h"]], ["was:1:a", "was:3:e", "was:4:g"]]);
    // A section whose rows have all gone is not drawn.
    const emptied = swept(list([["questions", ["was:1:a"]], ["chats", ["f"]]], [], stale), new Set(["was:1:a"]));
    expect([drawn(emptied.rows), emptied.gone]).toEqual([[[["chats", ["f"]]], []], ["was:1:a"]]);
    // Nothing named, or nothing named that is a row of what was: the list is given back as it is, the same value, so that nothing is drawn for it.
    expect([swept(rows, new Set()).rows === rows, swept(rows, new Set(["b", "d", "no:such:row"])).rows === rows, swept(rows, new Set(["b"])).gone]).toEqual([true, true, []]);
    // A row hera reads again is its item's own row and never leaves so, though it is named; and a list that gathers is left as it is.
    const reading: StableRows = { gathering: false, sections: [{ section: "questions", slots: [item("was:1:a", "a", "gone"), item("b", "b", "reading"), item("c")] }], appended: [] };
    const read = swept(reading, new Set(["was:1:a", "b", "c"]));
    expect([drawn(read.rows), read.gone]).toEqual([[[["questions", ["b", "c"]]], []], ["was:1:a"]]);
    const gathering: StableRows = { gathering: true, sections: [], appended: [] };
    expect([swept(gathering, new Set(["was:1:a"])).rows === gathering, swept(gathering, new Set(["was:1:a"])).gone]).toEqual([true, []]);
    // What is left keeps the rule against what stood: no row is before a row that stood, and those that stood are in their order.
    expect(broken(rows, some.rows)).toEqual([]);
  });

  // The same for a group (J147): a group of what was that the screen names leaves whole, with the rows inside it, and a row inside it is named to
  // no end; a row of what was inside a group that still is one is taken out of that group, which stands with the rows that wait in it.
  it("aGroupOfWhatWasLeavesWholeAndARowOfWhatWasLeavesTheGroupItStoodIn", () => {
    const group = (key: string, items: ItemSlot[], was: string | null = null): GroupSlot => ({ type: "group", key, section: "questions", host: "clio", since: null, items,
      count: items.filter((slot) => slot.stale === null).length, was, stale: was === null ? null : "gone" });
    const gone = group("was:5:g", [item("was:5:g:x", "x", "gone"), item("was:5:g:v", "v", "gone")], "g");
    const stands = group("h", [item("was:6:y", "y", "gone"), item("z"), item("was:7:w", "w", "gone")]);
    const rows: StableRows = { gathering: false, sections: [{ section: "questions", slots: [item("a"), gone, item("b"), stands, item("c")] }], appended: [] };
    const inside = (made: StableRows, key: string): string[] | null => {
      const found = made.sections.flatMap((one) => one.slots).find((slot) => slot.key === key);
      return found === undefined || found.type !== "group" ? null : found.items.map((slot) => slot.key);
    };
    // The group of what was, named: gone whole, the rows after it in their order, and the group that still is one the same value as it was.
    const whole = swept(rows, new Set(["was:5:g"]));
    expect([drawn(whole.rows), whole.gone, whole.rows.sections[0]?.slots[2] === stands]).toEqual([[[["questions", ["a", "b", "h", "c"]]], []], ["was:5:g"], true]);
    // A row inside a group of what was, named without its group: nothing leaves, and the list is given back as it is.
    expect([swept(rows, new Set(["was:5:g:x", "was:5:g:v"])).rows === rows, swept(rows, new Set(["was:5:g:x"])).gone]).toEqual([true, []]);
    // A row of what was inside the group that still is one: taken out of it. The group stands at its place and counts what it counted.
    const one = swept(rows, new Set(["was:6:y"]));
    expect([drawn(one.rows), one.gone, inside(one.rows, "h"), inside(one.rows, "was:5:g")]).toEqual([drawn(rows), ["was:6:y"], ["z", "was:7:w"], ["was:5:g:x", "was:5:g:v"]]);
    const found = one.rows.sections[0]?.slots[3];
    expect(found?.type === "group" ? [found.count, found.was, found.stale] : null).toEqual([1, null, null]);
    // Both of its rows of what was, with the row that waits in it and the group itself named too: those two leave, and nothing else.
    const both = swept(rows, new Set(["was:6:y", "was:7:w", "z", "h"]));
    expect([drawn(both.rows), both.gone, inside(both.rows, "h")]).toEqual([drawn(rows), ["was:6:y", "was:7:w"], ["z"]]);
    expect([swept(rows, new Set(["z", "h"])).rows === rows]).toEqual([true]);
    // All at once, in the list's order.
    const all = swept(rows, new Set(["was:7:w", "was:5:g", "was:6:y"]));
    expect([drawn(all.rows), all.gone, inside(all.rows, "h")]).toEqual([[[["questions", ["a", "b", "h", "c"]]], []], ["was:5:g", "was:6:y", "was:7:w"], ["z"]]);
  });

  // Whatever a taking makes: a thousand drawings made by chance, each against the one before it.
  it("whateverIsMadeTheRuleHolds", () => {
    let seed = 20261203;
    const chance = (below: number): number => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return seed % below;
    };
    const names = ["a", "b", "c", "d", "e", "f", "g", "h"];
    const shuffled = (of: string[]): string[] => of.map((key) => [chance(1000), key] as const).sort((x, y) => x[0] - y[0]).map(([, key]) => key);
    for (let round = 0; round < 1000; round += 1) {
      const some = (): string[] => shuffled(names).slice(0, 2 + chance(6));
      const first = some(), cut = chance(first.length + 1);
      const before = list([["questions", first.slice(0, cut)]], first.slice(cut));
      const next = some(), at = chance(next.length + 1), into = chance(next.length + 1);
      // Now and then one row that stood is a row of what was now, somewhere, its item's own row with it.
      const staled = chance(3) === 0 ? first[chance(first.length)] : undefined;
      const keys = staled === undefined ? next : [...next.slice(0, into), "was:" + String(round) + ":" + staled, ...next.slice(into)];
      const stale: Record<string, string> = staled === undefined ? {} : { ["was:" + String(round) + ":" + staled]: staled };
      const after = list([["questions", keys.slice(0, at)], ["chats", keys.slice(at, at + 1)]], keys.slice(at + 1), stale);
      const held = upheld(before, after);
      expect(broken(before, held.rows), "round " + String(round)).toEqual([]);
      // Nothing is lost and nothing made: the rows of the drawing that was made, each once.
      expect(all(held.rows).map((slot) => slot.key).sort(), "round " + String(round)).toEqual(all(after).map((slot) => slot.key).sort());
    }
  });
});

