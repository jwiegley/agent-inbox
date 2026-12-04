// The stillness of the stream's list (S5.7; the screens' review, U13, U1, U2
// and U17): a control that starts a write takes nothing for a settle time
// after its row came to its place. The tests are this plan's own, over a real
// StreamModel on the wire samples and the moving list of test/support/movingList.ts, drawn as the
// stream's screen draws them; the clock is a number the test moves.
import { describe, expect, it } from "vitest";
import { DrawnStream, movingScreen } from "../../support/movingList";
import { NO_MARKS } from "../../../src/core/stream/local";
import type { LocalState } from "../../../src/core/stream/local";
import { StreamModel } from "../../../src/core/stream/model";
import { offeredWrites, rowActions, rowButtons } from "../../../src/core/stream/rowActions";
import type { ScreenRow } from "../../../src/core/stream/screen";
import { blocksOf, CHANGED_SETTLE_MS, LIST_SETTLE_MS, menuStands, placesIn, placesOf, REST_MS, RowStillness } from "../../../src/core/stream/stillness";
import type { RowPress } from "../../../src/core/stream/stillness";
import { decodeHealth } from "../../../src/core/wire/health";
import type { Health } from "../../../src/core/wire/health";
import { decodeItem } from "../../../src/core/wire/item";
import type { Item, ItemOption } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { T0 } from "../../support/keys";
import { fixture } from "../../support/node";
import { listable } from "../../support/session";

const LA = "America/Los_Angeles";

// A row as a drawing tells the stillness of it.
type PlacedRowOf = { id: string; place: number; moves: number; writes: readonly string[]; blocks: string };

// The sample is taken as a row of the Inbox (support/session.ts's `listable`): three of stream-basic's samples are no
// rows as they are served, since J123 and J125 (John's words of 2026-12-03), and the cases here hold another rule.
// A decoded sample, with the keys of `overrides` in place of its own.
function item(name: string, overrides: Partial<Item> = {}): Item {
  return { ...listable(decodeItem(parseJson(fixture(name)))), ...overrides };
}

const POLL = "qna:2b3b5c56de32", SECOND = "qna:aaaaaaaaaaaa", THIRD = "qna:bbbbbbbbbbbb", NOTICE = "page:0123456789abcdef0123456789abcdef", CLIO_MENU = "qna:c1c2c3c4c5c6";
const counts = { unread: 3, blocking: 3, rest: 0, badge: 3, check: 0, unreachable: {} };
// clio unreachable, as a sync serves it.
const down = decodeHealth(parseJson('{"hosts":[{"host":"clio","reachable":false,"since":"2026-11-07T21:02:00.000Z","open_items":1,"blocking_items":1}]}'));

// Three routine polls one under the other among the questions, each with the
// same three options: the first was asked last, since a section's newest
// stands first (J82).
const first = item("c17-poll");
const second = item("c17-poll", { id: SECOND, tag: "aaaaaaaaaaaaaaaa", since: "2026-11-07T22:07:10.000Z" });
const third = item("c17-poll", { id: THIRD, tag: "bbbbbbbbbbbbbbbb", since: "2026-11-07T22:06:10.000Z" });

// A press by a pointer on one of the row's own buttons, and the others.
const CLICK: RowPress = { by: "button", clicks: 1 }, MENU: RowPress = { by: "menu", clicks: 1 }, SWIPED: RowPress = { by: "swipe", clicks: 1 };
const RELEASE: RowPress = { by: "swipe", clicks: 0 }, KEY: RowPress = { by: "key" };

// The writes a row offers, as the rows' writes tell the stillness of them
// (rowWrites.ts): of the item the row is drawn from, under no mark of the
// device's and with the full swipe on.
const writesOf = (row: Extract<ScreenRow, { type: "item" }>): string[] => offeredWrites(rowActions(row.item, NO_MARKS, true, row.grouped));
// The blocks a row is drawn of, as the rows' writes tell the stillness of them: its line, its marks and the option
// buttons that the same actions give it, under the device's marks `local`.
const drawnOf = (local: LocalState) => (row: Extract<ScreenRow, { type: "item" }>): string => blocksOf(row, rowButtons(rowActions(row.item, local, true, row.grouped)).options);

// The list as the stream's screen draws it: a model, what the screen draws of
// it, and the stillness the screen keeps, noted at each drawing.
class List {
  readonly model = new StreamModel(() => T0);
  readonly drawn = new DrawnStream();
  readonly still = new RowStillness();
  open = new Set<string>();
  // The Positron copies with their text that the rows hold, by item id.
  copies = new Map<string, Item>();
  now = T0;
  // The device's marks as the model last took them, under which the rows are drawn.
  #local: LocalState = NO_MARKS;
  // Where the pointer was last put: each move of it is to a point it was not at.
  #x = 0;

  // The model takes `items`, and the screen draws them at the clock's time, with a finger down on the list or with none.
  update(items: Item[], local: LocalState = NO_MARKS, health: Health | null = null, fingerDown = false): void {
    this.model.update(items, counts, health, local);
    this.drawn.update(this.model, fingerDown, () => null);
    this.#local = local;
    this.draw();
  }

  // One drawing, as the age's tick or a row's fade makes one: the rows as they stand.
  draw(): void {
    const screen = movingScreen({ view: this.model.view.get(), drawn: this.drawn, local: this.#local, rowCopies: this.copies, openGroups: this.open, nowMs: this.now, timeZone: LA });
    // As the screen says it: the items a write of John's own holds, on its way or in the outbox.
    this.still.marked(new Set([...this.#local.sending, ...this.#local.queued]));
    this.still.note(placesOf(screen, (id) => this.drawn.digestMovesOf(id), writesOf, drawnOf(this.#local)), this.now, placesIn(screen));
  }

  // The clock moves on by `ms`.
  pass(ms: number): void {
    this.now += ms;
  }

  // The pointer really moves, over the row of the item `id`: it comes into the list from beside it, where it is first seen.
  hover(id: string): void {
    if (this.#x === 0) this.still.pointer(null, 0, 300);
    this.#x += 1;
    this.still.pointer(id, this.#x, 300);
  }

  takes(id: string, press: RowPress): boolean {
    return this.still.takes(id, press, this.now);
  }

  waiting(id: string): boolean {
    return this.still.waiting(id, this.now);
  }

  changed(id: string): boolean {
    return this.still.changed(id, this.now);
  }
}

// A list of `items`, drawn and left alone until every wait has had its time,
// the pointer having passed over each of its rows.
function settled(items: Item[], health: Health | null = null): List {
  const list = new List();
  list.update(items, NO_MARKS, health);
  list.pass(5_000);
  list.draw();
  for (const one of items) list.hover(one.id);
  return list;
}


// John's ruling of 2026-12-03, by box, on what a second tap at the same place lands on after an answer (nothing at 110 ms, the row that came up
// from 310 ms on, by touch and by mouse): "Keep 300 ms". The time is his, and is changed by nobody unasked.
describe("the list's settle time is John's", () => {
  it("aRowThatCameToItsPlaceTakesNoWriteFor300Ms", () => {
    expect(LIST_SETTLE_MS).toBe(300);
  });
});

describe("the list's stillness after its own rows move (U13)", () => {
  // The review's probe (row-leaves-394): a press of the first row's `1` marks
  // its item sending, the row leaves in the same drawing, and the second row
  // stands where it was with its own `1` under the pointer.
  it("aSecondPressWhereARowStoodIsNotTakenByTheRowThatMovedUp", () => {
    const list = settled([first, second, third]);
    expect([list.takes(POLL, CLICK), list.waiting(POLL)]).toEqual([true, false]);
    // The press: the item is sending, and the list is drawn without its row.
    list.update([first, second, third], { ...NO_MARKS, sending: new Set([POLL]) });
    expect(list.model.orderedIds).toEqual([SECOND, THIRD]);
    // At once, and for the whole of the settle time, the rows that moved up take no press that starts a write, by a button, the menu or a swipe.
    for (const ms of [0, 1, LIST_SETTLE_MS / 2, LIST_SETTLE_MS - 1]) {
      const at = new List();
      at.update([first, second, third]);
      at.pass(5_000);
      at.draw();
      at.update([first, second, third], { ...NO_MARKS, sending: new Set([POLL]) });
      at.pass(ms);
      for (const id of [SECOND, THIRD]) {
        at.hover(id);
        expect(at.waiting(id), id + " " + ms).toBe(true);
        for (const press of [CLICK, MENU, SWIPED, RELEASE, { by: "button", clicks: 0 }] as const) expect(at.takes(id, press), id + " " + ms + " " + press.by).toBe(false);
      }
    }
    // Once the time has passed they take one again: the menu's and a swipe's as they are, and a button's once the pointer has moved over its row.
    list.pass(LIST_SETTLE_MS);
    expect([SECOND, THIRD].map((id) => [list.waiting(id), list.takes(id, MENU), list.takes(id, SWIPED), list.takes(id, RELEASE)])).toEqual([[false, true, true, true], [false, true, true, true]]);
    list.hover(SECOND);
    list.hover(THIRD);
    expect([list.takes(SECOND, CLICK), list.takes(THIRD, CLICK)]).toEqual([true, true]);
    // The row that left takes nothing, and reads as waiting: it is not drawn.
    expect([list.waiting(POLL), list.takes(POLL, CLICK), list.takes(POLL, KEY)]).toEqual([true, false, false]);
  });

  it("aRowThatDidNotMoveIsNotHeldWhileNoRowLeavesAndADrawingThatMovesNothingHoldsNone", () => {
    const list = settled([first, second]);
    // A row comes at the list's end: the rows above it stand where they stood, and none has left, so they are not held.
    list.update([first, second, third]);
    expect([list.waiting(POLL), list.waiting(SECOND), list.waiting(THIRD), list.takes(POLL, CLICK), list.takes(SECOND, CLICK)]).toEqual([false, false, true, true, true]);
    // A drawing that moves nothing, as the age's tick, a fade or a Positron copy makes one, holds nothing; nor does an update that leaves each row its place.
    list.draw();
    list.update([{ ...first, rev: first.rev + 1 }, second, third], { ...NO_MARKS, opened: new Set([POLL]) });
    expect([list.waiting(POLL), list.waiting(SECOND), list.takes(POLL, CLICK), list.takes(SECOND, CLICK)]).toEqual([false, false, true, true]);
    // A wait that runs is not begun again by a drawing made meanwhile.
    list.pass(LIST_SETTLE_MS - 100);
    list.draw();
    expect(list.waiting(THIRD)).toBe(true);
    list.pass(100);
    expect(list.waiting(THIRD)).toBe(false);
  });

  // The coordinator's ruling Q8b, for what the closing end-to-end pass found:
  // where the list is longer than its scroller and scrolled to its end, the
  // row that leaves takes its height out of the list, the browser brings the
  // scroller back by it, and a row above, whose place in the list is what it
  // was, stands under the pointer where the row that left stood. So whenever
  // a row of the drawing before is gone, every row that stays is held as one
  // that has just come to its place, the rows above it among them.
  it("aRowThatLeavesHoldsEveryRowThatStaysTheRowsAboveItAmongThem", () => {
    const list = settled([first, second, third]);
    expect([POLL, SECOND].map((id) => [list.waiting(id), list.takes(id, CLICK)])).toEqual([[false, true], [false, true]]);
    // The last row leaves at John's own answer. The rows above it keep their places in the list; at once, and for
    // the whole of the settle time, they take no press that starts a write, by a button, the menu or a swipe.
    for (const ms of [0, 1, LIST_SETTLE_MS / 2, LIST_SETTLE_MS - 1]) {
      const at = settled([first, second, third]);
      at.update([first, second, third], { ...NO_MARKS, sending: new Set([THIRD]) });
      expect(at.model.orderedIds).toEqual([POLL, SECOND]);
      at.pass(ms);
      for (const id of [POLL, SECOND]) {
        at.hover(id);
        expect(at.waiting(id), id + " " + ms).toBe(true);
        for (const press of [CLICK, MENU, SWIPED, RELEASE, { by: "button", clicks: 0 }] as const) expect(at.takes(id, press), id + " " + ms + " " + press.by).toBe(false);
      }
    }
    // The pointer rests on the second row as the third leaves. A key on the selected row is not held by a row's
    // place, here as wherever a row moves.
    list.still.pointer(SECOND, 640, 120);
    list.update([first, second, third], { ...NO_MARKS, sending: new Set([THIRD]) });
    expect([list.waiting(SECOND), list.takes(POLL, KEY), list.takes(SECOND, KEY)]).toEqual([true, true, true]);
    expect(list.still.waitsFor(list.now)).toBe(LIST_SETTLE_MS);
    // Once the time has passed the menu and a swipe are taken again. And it was John's own answer that took the row:
    // the click of the pointer where it rests is taken from here on too, on either row, though the pointer has not
    // moved since (the ruling of 2026-12-02).
    list.pass(LIST_SETTLE_MS);
    expect([POLL, SECOND].map((id) => [list.waiting(id), list.takes(id, MENU), list.takes(id, SWIPED), list.takes(id, RELEASE)]))
      .toEqual([[false, true, true, true], [false, true, true, true]]);
    list.draw();
    list.still.pointer(SECOND, 640, 120);
    list.still.pointer(SECOND, 640, 120);
    expect([list.takes(SECOND, CLICK), list.takes(POLL, CLICK), list.still.refused.get()]).toEqual([true, true, 0]);

    // Whatever took the row away holds the rows that stay: at hera's word the item is no longer of the stream.
    const heras = settled([first, second, third]);
    heras.still.pointer(SECOND, 640, 120);
    heras.update([first, second]);
    expect([POLL, SECOND].map((id) => [heras.waiting(id), heras.takes(id, CLICK), heras.takes(id, MENU), heras.takes(id, RELEASE)]))
      .toEqual([[true, false, false, false], [true, false, false, false]]);
    // That was another hand's doing. Once the settle time has passed the menu and a swipe are taken again; a pointer's
    // click on one of the row's own buttons is not, though the pointer had moved over the row before the other left,
    // until the rest time has passed: the move an engine makes up at the point it rests at is none.
    heras.pass(LIST_SETTLE_MS);
    expect([POLL, SECOND].map((id) => [heras.waiting(id), heras.takes(id, MENU), heras.takes(id, SWIPED), heras.takes(id, RELEASE)]))
      .toEqual([[false, true, true, true], [false, true, true, true]]);
    heras.draw();
    heras.still.pointer(SECOND, 640, 120);
    heras.still.pointer(SECOND, 640, 120);
    heras.pass(REST_MS - LIST_SETTLE_MS - 1);
    expect([heras.takes(SECOND, CLICK), heras.still.refused.get()]).toEqual([false, 1]);
    // The rest time has passed: the row above, which moved no more than this one and was never pressed, takes the click of the pointer where it rests.
    heras.pass(1);
    expect([heras.takes(POLL, CLICK), heras.still.refused.get()]).toEqual([true, 1]);
    // And before it has, a real move of the pointer over a row, and that row answers; the other takes no click.
    const moved = settled([first, second, third]);
    moved.update([first, second]);
    moved.pass(LIST_SETTLE_MS);
    moved.hover(SECOND);
    expect([moved.takes(SECOND, CLICK), moved.takes(POLL, CLICK)]).toEqual([true, false]);
    // A row in the middle: the rows above it as the rows below it.
    const middle = settled([first, second, third]);
    middle.update([first, second, third], { ...NO_MARKS, sending: new Set([SECOND]) });
    expect([middle.waiting(POLL), middle.waiting(THIRD), middle.takes(POLL, CLICK), middle.takes(THIRD, CLICK)]).toEqual([true, true, false, false]);
    // A row that leaves as another comes, the list as long as it was: every row is held.
    const swapped = settled([first, second]);
    swapped.update([first, third]);
    expect([swapped.waiting(POLL), swapped.waiting(THIRD), swapped.takes(POLL, CLICK)]).toEqual([true, true, false]);

    // An arrival alone is not widened: a row that comes at the list's end is held, and no row whose place stayed.
    const arrival = settled([first, second]);
    arrival.update([first, second, third]);
    expect([arrival.waiting(POLL), arrival.waiting(SECOND), arrival.waiting(THIRD), arrival.takes(POLL, CLICK), arrival.takes(SECOND, CLICK)]).toEqual([false, false, true, true, true]);
    // And a row that comes above moves the rows under it, as before, and holds no row above it.
    const above = settled([first, third]);
    above.update([first, second, third]);
    expect([above.waiting(POLL), above.waiting(SECOND), above.waiting(THIRD), above.takes(POLL, CLICK)]).toEqual([false, true, true, true]);
  });

  // A row kept after its item left, under a pointer that was down, is no
  // item's row, and holds its place until it has faded: the list loses its
  // height when the kept row goes, not when the item left. So the rows that
  // stay are held at both: when the item's row gives way to the kept one,
  // and again when the kept row is gone, which the stillness knows by the
  // count of the list's places (placesIn).
  it("aKeptRowThatGoesHoldsTheRowsAboveItAsItsItemsLeavingDid", () => {
    const list = settled([first, second, third]);
    // hera resolves the last item while a pointer is down on the list: its row is kept where it was.
    list.model.update([first, second], counts, null, NO_MARKS);
    const tickets = list.drawn.update(list.model, true, () => third);
    list.draw();
    expect(tickets).toHaveLength(1);
    expect(list.drawn.isKeeping).toBe(true);
    expect([list.waiting(POLL), list.waiting(SECOND), list.takes(SECOND, CLICK)]).toEqual([true, true, false]);
    // The kept row reads its reason while the rows above it settle, and the pointer moves over them again.
    list.pass(2_000);
    list.draw();
    list.hover(POLL);
    list.hover(SECOND);
    expect([list.waiting(POLL), list.waiting(SECOND), list.takes(POLL, CLICK), list.takes(SECOND, CLICK)]).toEqual([false, false, true, true]);
    // A drawing in which the kept row still stands holds nothing.
    list.draw();
    expect([list.waiting(SECOND), list.takes(SECOND, CLICK)]).toEqual([false, true]);
    // The kept row goes: no item's row left with it, and each row above keeps its place, but the list is a row
    // shorter. Every row that stays is held as one that has just come to its place.
    for (const ticket of tickets) list.drawn.expire(ticket, false);
    list.draw();
    expect(list.drawn.isKeeping).toBe(false);
    expect([POLL, SECOND].map((id) => [list.waiting(id), list.takes(id, CLICK), list.takes(id, MENU), list.takes(id, RELEASE), list.takes(id, KEY)]))
      .toEqual([[true, false, false, false, true], [true, false, false, false, true]]);
    list.pass(LIST_SETTLE_MS);
    expect([list.waiting(SECOND), list.takes(SECOND, MENU), list.takes(SECOND, CLICK)]).toEqual([false, true, false]);
    list.hover(SECOND);
    expect(list.takes(SECOND, CLICK)).toBe(true);
    // The count is the list's places as placesOf counts them: the filter's bar, a group's row and the rows inside it while it is open, and the outbox's row.
    const counted = new List();
    counted.model.update([first, item("clio-menu"), item("notice-stall")], counts, down, { ...NO_MARKS, notSent: { blocking: 1, rest: 0 } });
    counted.drawn.update(counted.model, false, () => null);
    const screen = (open: string[]) => movingScreen({ view: counted.model.view.get(), drawn: counted.drawn, local: NO_MARKS, rowCopies: new Map(), openGroups: new Set(open), nowMs: T0, timeZone: LA });
    expect([placesIn(screen([])), placesIn(screen(["unreachable-questions-clio"]))]).toEqual([4, 5]);
  });

  // Every way a row comes to a place holds it: a row that comes back, an
  // arrival above, the outbox's row and the filter's bar appearing, a group
  // opened above; and the first drawing of the list, whose rows have stood nowhere.
  it("everyWayARowComesToItsPlaceHoldsIt", () => {
    const fresh = new List();
    fresh.update([first, second]);
    expect([fresh.waiting(POLL), fresh.waiting(SECOND), fresh.takes(POLL, CLICK)]).toEqual([true, true, false]);
    fresh.pass(LIST_SETTLE_MS);
    fresh.hover(POLL);
    expect([fresh.waiting(POLL), fresh.takes(POLL, CLICK)]).toEqual([false, true]);

    // John's own answer undone: the row comes back to its place and the rows below go down.
    const back = settled([first, second, third]);
    back.update([first, second, third], { ...NO_MARKS, sending: new Set([POLL]) });
    back.pass(5_000);
    back.draw();
    back.update([first, second, third]);
    expect([POLL, SECOND, THIRD].map((id) => back.waiting(id))).toEqual([true, true, true]);

    // The outbox's row heads the run: every row under it moves down.
    const outbox = settled([first, second]);
    outbox.update([first, second], { ...NO_MARKS, notSent: { blocking: 1, rest: 0 } });
    expect([outbox.waiting(POLL), outbox.waiting(SECOND)]).toEqual([true, true]);

    // The filter's bar comes over the list, though the filter hides no row.
    const filtered = settled([first, second]);
    filtered.model.setFilter({ kinds: ["poll"], host: null, group: null, steward: null, topic: null, riskyOnly: false });
    filtered.drawn.update(filtered.model, false, () => null);
    filtered.draw();
    expect([filtered.model.orderedIds, filtered.waiting(POLL), filtered.waiting(SECOND)]).toEqual([[POLL, SECOND], true, true]);

    // A group opened above a row moves it down, and the rows inside it are drawn for the first time.
    const notice = item("notice-stall");
    const grouped = settled([first, item("clio-menu"), notice], down);
    expect([grouped.waiting(NOTICE), grouped.waiting(CLIO_MENU)]).toEqual([false, true]);
    grouped.open = new Set(["unreachable-questions-clio"]);
    grouped.draw();
    expect([grouped.waiting(POLL), grouped.waiting(CLIO_MENU), grouped.waiting(NOTICE)]).toEqual([false, true, true]);
    grouped.pass(LIST_SETTLE_MS);
    expect([grouped.waiting(CLIO_MENU), grouped.waiting(NOTICE)]).toEqual([false, false]);
  });

  // The later clicks of a double click start no write, wherever they land and
  // however long the row has stood; a count that is no number is none either.
  it("theLaterClicksOfADoubleClickStartNoWrite", () => {
    const list = settled([first, second]);
    for (const by of ["menu", "swipe"] as const) {
      expect([0, 1].map((clicks) => list.takes(POLL, { by, clicks })), by).toEqual([true, true]);
      for (const clicks of [2, 3, Number.NaN]) expect(list.takes(POLL, { by, clicks }), by + " " + clicks).toBe(false);
    }
    // Neither the menu's nor a swipe's is a press the screen speaks of.
    expect(list.still.refused.get()).toBe(0);
    // One of the row's own buttons: each count that is refused, on a list of its own.
    for (const clicks of [2, 3, Number.NaN]) {
      const one = settled([first, second]);
      expect([0, 1].map((count) => one.takes(POLL, { by: "button", clicks: count })), String(clicks)).toEqual([true, true]);
      expect([one.takes(POLL, { by: "button", clicks }), one.still.refused.get()], String(clicks)).toEqual([false, 1]);
    }
  });

  // John's word of 2026-12-02: a press on a row's own button that is refused on a row that has stood its settle time is one he meant. It is counted, for
  // the screen to say so, and the next press on that row is taken, whenever it comes and whatever its count; that press spends the note.
  it("aPressThatIsRefusedIsCountedAndTheNextPressOnThatRowIsTaken", () => {
    // The first row leaves at hera's word, each time: another hand's move. By its count: the later click of a slow double click, on the row that came up.
    const list = settled([first, second, third]);
    list.update([second, third]);
    list.hover(SECOND);
    list.pass(LIST_SETTLE_MS);
    expect([list.takes(SECOND, { by: "button", clicks: 2 }), list.still.refused.get()]).toEqual([false, 1]);
    expect([list.takes(SECOND, { by: "button", clicks: 3 }), list.still.refused.get()]).toEqual([true, 1]);
    // The note is spent: the click after it is judged as any is.
    expect([list.takes(SECOND, { by: "button", clicks: 4 }), list.still.refused.get()]).toEqual([false, 2]);
    expect(list.takes(SECOND, CLICK)).toBe(true);
    // By the pointer's rest: the press at once after it is taken, with no move and before the rest time has passed.
    const rest = settled([first, second, third]);
    rest.update([second, third]);
    rest.pass(LIST_SETTLE_MS);
    expect([rest.takes(SECOND, CLICK), rest.still.refused.get(), rest.takes(SECOND, CLICK), rest.still.refused.get()]).toEqual([false, 1, true, 1]);
    // The other row was not pressed: it is refused in its turn, and counted.
    expect([rest.takes(THIRD, CLICK), rest.still.refused.get()]).toEqual([false, 2]);
    // A key spends no note, and a row that comes to a place anew has none.
    expect([rest.takes(THIRD, KEY), rest.takes(THIRD, CLICK)]).toEqual([true, true]);
    const anew = settled([first, second, third]);
    anew.update([second, third]);
    anew.pass(LIST_SETTLE_MS);
    expect(anew.takes(SECOND, CLICK)).toBe(false);
    anew.update([first, second, third]);
    anew.pass(LIST_SETTLE_MS);
    expect([anew.takes(SECOND, CLICK), anew.still.refused.get()]).toEqual([false, 2]);
    // A press inside the settle time, on a row that is not drawn, on one whose version just changed, and a key's: none is counted, and none is noted.
    const held = settled([first, second, third]);
    held.update([second, third]);
    held.pass(LIST_SETTLE_MS - 1);
    expect([held.takes(SECOND, CLICK), held.takes(SECOND, { by: "button", clicks: 2 }), held.takes(POLL, CLICK), held.still.refused.get()]).toEqual([false, false, false, 0]);
    held.pass(1);
    expect([held.takes(SECOND, CLICK), held.still.refused.get()]).toEqual([false, 1]);
  });

  // A key on the selected row is its item's, wherever the row stands: the
  // selection is cleared when its row leaves (selection.ts), so the key needs
  // no hold of a place.
  it("aKeyOnTheSelectedRowIsNotHeldByItsPlace", () => {
    const list = settled([first, second, third]);
    list.update([first, second, third], { ...NO_MARKS, sending: new Set([POLL]) });
    expect([list.waiting(SECOND), list.takes(SECOND, KEY), list.takes(THIRD, KEY)]).toEqual([true, true, true]);
  });

  it("theScreenIsDrawnAgainWhenTheFirstWaitHasHadItsTime", () => {
    const list = settled([first, second, third]);
    expect(list.still.waitsFor(list.now)).toBeNull();
    list.update([first, second, third], { ...NO_MARKS, sending: new Set([POLL]) });
    expect(list.still.waitsFor(list.now)).toBe(LIST_SETTLE_MS);
    list.pass(120);
    expect(list.still.waitsFor(list.now)).toBe(LIST_SETTLE_MS - 120);
    // A later wait leaves the first its end.
    list.update([first, second, third]);
    list.pass(100);
    expect(list.still.waitsFor(list.now)).toBe(LIST_SETTLE_MS - 100);
    list.pass(LIST_SETTLE_MS);
    expect(list.still.waitsFor(list.now)).toBeNull();
  });

  // The page's clock is the device's, and may be set back: a wait then begins
  // again at the next drawing and lasts its length, never the length of the step.
  it("aClockSetBackHoldsNoRowLongerThanTheSettleTime", () => {
    const list = settled([first, second]);
    list.pass(-3_600_000);
    expect([list.waiting(POLL), list.takes(POLL, CLICK), list.still.waitsFor(list.now)]).toEqual([true, false, LIST_SETTLE_MS]);
    list.draw();
    expect(list.still.waitsFor(list.now)).toBe(LIST_SETTLE_MS);
    list.pass(LIST_SETTLE_MS);
    expect([list.waiting(POLL), list.takes(POLL, CLICK), list.still.waitsFor(list.now)]).toEqual([false, true, null]);
  });

  // The review's finding U1 (ruling Q9), as its refuter amended the fix, and
  // John's word of 2026-12-02 for it, with the coordinator's ruling of the
  // same day: no holder for a pointer that hovers. One of the row's own
  // buttons, pressed by a pointer, acts at once only if the pointer has
  // really moved over that row since the row came to its place, and the
  // settle time has passed. A row that another hand slid under a pointer at
  // rest takes no click for REST_MS from its coming, and then takes one with
  // no move. A row that John's own press brought up takes his click from the
  // settle time's end. Before that word neither took any however long it had
  // stood, and said nothing: John's next answer, on the row that came up
  // when he answered the one above it, was lost for as long as his hand was
  // still.
  describe("a row that came under a pointer at rest", () => {
    // The pointer rests on the first row's `1`, and the row is taken away, by John's own answer or at hera's word; the second row slides under the
    // pointer. Each time on a list of its own.
    const after = (ms: number, own: boolean): List => {
      const list = settled([first, second, third]);
      expect([POLL, SECOND, THIRD].map((id) => list.takes(id, CLICK))).toEqual([true, true, true]);
      list.still.pointer(POLL, 640, 120);
      if (own) list.update([first, second, third], { ...NO_MARKS, sending: new Set([POLL]) });
      else list.update([second, third]);
      list.pass(ms);
      list.draw();
      // The move an engine makes up after the layout changed is at the point the pointer was at: it is no move.
      list.still.pointer(SECOND, 640, 120);
      list.still.pointer(SECOND, 640, 120);
      return list;
    };

    it("theRowJohnsOwnAnswerBroughtUpTakesHisClickFromTheSettleTimesEndWithNoMoveAndWhateverItsCount", () => {
      expect([LIST_SETTLE_MS, REST_MS]).toEqual([300, 600]);
      // Inside the settle time the row's writes wait, as every press finds them.
      const early = after(LIST_SETTLE_MS - 1, true);
      expect([early.waiting(SECOND), early.takes(SECOND, CLICK), early.takes(SECOND, { by: "button", clicks: 2 }), early.still.refused.get()]).toEqual([true, false, false, 0]);
      // From its end the click of the pointer where it rests is taken, on the row under it and on the row under that, and nothing is refused.
      for (const ms of [LIST_SETTLE_MS, 400, REST_MS - 1, REST_MS, 3_000]) {
        const list = after(ms, true);
        expect([list.waiting(SECOND), list.takes(SECOND, CLICK), list.takes(THIRD, CLICK), list.still.refused.get()], String(ms)).toEqual([false, true, true, 0]);
      }
      // A browser counts his presses at one place, some 400 ms apart, as one run of clicks: the second answer comes with the count 2, the third with 3.
      for (const clicks of [2, 3, 7]) {
        const list = after(400, true);
        expect([list.takes(SECOND, { by: "button", clicks }), list.still.refused.get()], String(clicks)).toEqual([true, 0]);
      }
      // A count that is no number is refused all the same; and the menu's and a swipe's later clicks as they were.
      const odd = after(400, true);
      expect([odd.takes(SECOND, { by: "button", clicks: Number.NaN }), odd.takes(THIRD, { by: "menu", clicks: 2 }), odd.takes(THIRD, { by: "swipe", clicks: 2 })]).toEqual([false, false, false]);
    });

    it("theRowAnotherHandBroughtUpTakesTheClickOfAStillPointerOnceItsRestTimeHasPassedOrThePointerHasMoved", () => {
      // Inside the settle time the row's writes wait, and the press is none the screen speaks of.
      const early = after(LIST_SETTLE_MS - 1, false);
      expect([early.waiting(SECOND), early.takes(SECOND, CLICK), early.still.refused.get()]).toEqual([true, false, 0]);
      // From the settle time's end to the rest time's the click of the pointer at rest is refused, and counted for the screen to say.
      for (const ms of [LIST_SETTLE_MS, 400, REST_MS - 1]) {
        const list = after(ms, false);
        expect([list.waiting(SECOND), list.takes(SECOND, CLICK), list.still.refused.get()], String(ms)).toEqual([false, false, 1]);
      }
      // From the rest time's end it is taken, with no move, on the row under the pointer and on the row under that: and nothing was refused.
      for (const ms of [REST_MS, 3_000, 60_000]) {
        const list = after(ms, false);
        expect([list.takes(SECOND, CLICK), list.takes(THIRD, CLICK), list.still.refused.get()], String(ms)).toEqual([true, true, 0]);
      }
      // Before it, a real move over that row, by a pixel: its buttons take a click, and the row the pointer was not over takes none.
      const moved = after(LIST_SETTLE_MS, false);
      moved.still.pointer(SECOND, 641, 120);
      expect([moved.takes(SECOND, CLICK), moved.still.refused.get(), moved.takes(THIRD, CLICK)]).toEqual([true, 0, false]);
      // A move over what is no row of the list arms none; nor does one over a row that is not drawn.
      const beside = after(LIST_SETTLE_MS, false);
      beside.still.pointer(null, 700, 400);
      beside.still.pointer(POLL, 701, 400);
      expect([beside.takes(THIRD, CLICK), beside.takes(POLL, CLICK)]).toEqual([false, false]);
    });

    // A drawing is John's own only where his press is all that moved the list: every row that left is one a write of his holds, no row came, the list
    // lost no other place, and no row was drawn of other blocks. Anything else is another hand's, and the rest time holds.
    it("aDrawingInWhichAnotherHandMovedTheListTooIsNotJohnsOwn", () => {
      const at = (act: (list: List) => void): boolean => {
        const list = settled([first, second, third]);
        list.still.pointer(POLL, 640, 120);
        act(list);
        list.pass(LIST_SETTLE_MS);
        return list.takes(list.model.orderedIds.includes(SECOND) ? SECOND : THIRD, CLICK);
      };
      const sending = { ...NO_MARKS, sending: new Set([POLL]) };
      // His answer alone.
      expect(at((list) => list.update([first, second, third], sending))).toBe(true);
      // His answer, and in the same drawing a row that hera took.
      expect(at((list) => list.update([first, second], sending))).toBe(false);
      // A row hera took, of which John holds no write; and one he holds a write of that is in the list still while another leaves.
      expect(at((list) => list.update([second, third]))).toBe(false);
      expect(at((list) => list.update([first, second], { ...NO_MARKS, sending: new Set<string>() }))).toBe(false);
      // The stillness told directly: his row left, and a row came; and his row left, and the list lost a place besides.
      const rows = [{ id: "a", place: 0, moves: 0, writes: [] }, { id: "b", place: 1, moves: 0, writes: [] }, { id: "c", place: 2, moves: 0, writes: [] }];
      const told = (next: readonly { id: string; place: number; moves: number; writes: string[]; blocks?: string }[], places: number | null, before: typeof rows = rows): boolean => {
        const still = new RowStillness();
        still.note(before, T0, places === null ? null : 4);
        still.marked(new Set(["a"]));
        still.note(next, T0 + 10_000, places);
        return still.takes("b", CLICK, T0 + 10_000 + LIST_SETTLE_MS);
      };
      expect(told([{ ...rows[1]!, place: 0 }, { ...rows[2]!, place: 1 }], 3)).toBe(true);
      expect(told([{ ...rows[1]!, place: 0 }, { ...rows[2]!, place: 1 }], null)).toBe(true);
      expect(told([{ ...rows[1]!, place: 0 }, { ...rows[2]!, place: 1 }], 2)).toBe(false);
      expect(told([{ ...rows[1]!, place: 0 }, { ...rows[2]!, place: 1 }, { id: "d", place: 2, moves: 0, writes: [] }], 4)).toBe(false);
      // His row left, and a row that stays was drawn of other blocks; and the row pressed offers a write it did not offer before.
      const blocked = rows.map((row) => ({ ...row, blocks: "x" }));
      expect(told([{ ...blocked[1]!, place: 0 }, { ...blocked[2]!, place: 1, blocks: "y" }], 3, blocked)).toBe(false);
      expect(told([{ ...rows[1]!, place: 0, writes: ["answer"] }, { ...rows[2]!, place: 1 }], 3)).toBe(false);
    });
  });

  // The measurement of 2026-12-02: a question far down the list is answered at its terminal, and its row leaves. No row above it moves, and every row that
  // stays is held as one that has just come to its place all the same, the one under John's pointer among them, on which the pointer had moved before. Its
  // click is refused for the rest time and no longer.
  it("aRowThatLeavesFarBelowHoldsTheRowUnderAPointerAtRestForItsRestTimeAndNoLonger", () => {
    const after = (ms: number): List => {
      const list = settled([first, second, third]);
      list.hover(POLL);
      expect(list.takes(POLL, CLICK)).toBe(true);
      list.update([first, second]);
      list.pass(ms);
      list.draw();
      return list;
    };
    expect([after(LIST_SETTLE_MS - 1).takes(POLL, CLICK), after(LIST_SETTLE_MS).takes(POLL, CLICK), after(REST_MS - 1).takes(POLL, CLICK)]).toEqual([false, false, false]);
    expect([after(REST_MS).takes(POLL, CLICK), after(3_000).takes(POLL, CLICK)]).toEqual([true, true]);
    const refused = after(LIST_SETTLE_MS);
    expect([refused.takes(POLL, CLICK), refused.still.refused.get(), refused.takes(POLL, CLICK)]).toEqual([false, 1, true]);
  });

  // A page loaded under a pointer: the list's first drawing is every row's coming to its place, and the first the list sees of the pointer is its press,
  // which is no move. The click is refused for the rest time from that drawing, and then taken where the pointer is.
  it("aPageLoadedUnderAPointerTakesItsFirstClickOnceTheRestTimeHasPassed", () => {
    const after = (ms: number, sighted: boolean): List => {
      const list = new List();
      list.update([first, second, third]);
      list.pass(ms);
      // A mouse that comes down is a pointer seen where it is.
      if (sighted) list.still.pointer(POLL, 640, 120);
      return list;
    };
    for (const sighted of [false, true]) {
      expect([after(LIST_SETTLE_MS - 1, sighted).takes(POLL, CLICK), after(LIST_SETTLE_MS, sighted).takes(POLL, CLICK), after(REST_MS - 1, sighted).takes(POLL, CLICK)], String(sighted))
        .toEqual([false, false, false]);
      expect([after(REST_MS, sighted).takes(POLL, CLICK), after(3_000, sighted).takes(POLL, CLICK)], String(sighted)).toEqual([true, true]);
    }
    const refused = after(LIST_SETTLE_MS, true);
    expect([refused.takes(POLL, CLICK), refused.still.refused.get(), refused.takes(POLL, CLICK)]).toEqual([false, 1, true]);
  });

  // J82: a tap answers from the list, by one of the row's option buttons. A
  // finger is no pointer at rest that a row can slide under: its aim is
  // fixed as it comes down, on the row as it stands then, so a finger that
  // comes down on a row is a pointer moved onto it, though no pointer was
  // ever seen before and though it comes down where the last one was. What
  // holds a tap is the row's wait, as it holds every press: a row that has
  // just come to its place takes none for the settle time.
  it("aFingerThatComesDownOnARowIsAPointerMovedOntoItAndWaitsAsEveryPressDoes", () => {
    const list = new List();
    list.update([first, second, third]);
    list.pass(LIST_SETTLE_MS);
    list.draw();
    // No pointer was ever seen, and the rows have stood their settle time and not their rest time: a click by a pointer is taken by no row, and the finger's by its own.
    list.still.touched(POLL, 40, 300, list.now);
    expect([list.takes(POLL, CLICK), list.takes(SECOND, CLICK), list.takes(POLL, { by: "button", clicks: 2 })]).toEqual([true, false, false]);
    // Down again at the very point, on the row that stands there now: John's own answer took the first row, and the second came up under the finger's place.
    list.update([first, second, third], { ...NO_MARKS, sending: new Set([POLL]) });
    list.still.touched(SECOND, 40, 300, list.now);
    expect([list.waiting(SECOND), list.takes(SECOND, CLICK)]).toEqual([true, false]);
    list.pass(LIST_SETTLE_MS - 1);
    expect(list.takes(SECOND, CLICK)).toBe(false);
    list.pass(1);
    // The row under it, which the finger did not touch and no pointer moved over, takes a pointer's click too: John's own answer brought both up.
    expect([list.waiting(SECOND), list.takes(SECOND, CLICK), list.takes(THIRD, CLICK)]).toEqual([false, true, true]);
    // A row that comes to another place is held anew, and its finger's move is spent with the place it was made at.
    list.update([first, second, third]);
    list.pass(LIST_SETTLE_MS);
    expect(list.takes(SECOND, CLICK)).toBe(false);
    // A finger that comes down on no row, and one on a row that is not drawn, moves onto none.
    list.still.touched(null, 40, 300, list.now);
    list.still.touched("qna:000000000000", 40, 300, list.now);
    expect([POLL, THIRD].map((id) => list.takes(id, CLICK))).toEqual([false, false]);
    // A row's changed version withholds a tap as it withholds every press.
    list.update([{ ...first, rev: first.rev + 1, display_digest: "c".repeat(64) }, second, third]);
    list.still.touched(POLL, 40, 300, list.now);
    expect(list.takes(POLL, CLICK)).toBe(false);
    list.pass(CHANGED_SETTLE_MS);
    expect(list.takes(POLL, CLICK)).toBe(true);
  });

  // The lead's ruling of 2026-12-03, for what a phone's browser run found: in one column the item's screen gave way to
  // the list by itself, 15 s after his last answer on a form's step, and a tap 384 ms after the list's first frame
  // answered the row that stood where he had pressed. A list that comes by no press of his holds every row for the
  // rest time from its first drawing with a row: a tap, a click, the menu, a swipe and a key alike.
  it("aListThatCameByNoPressOfHisHoldsEveryRowForTheRestTimeAgainstATapAndAKey", () => {
    const came = (unasked: boolean): List => {
      const list = new List();
      if (unasked) list.still.cameUnasked(list.now);
      // The screen stood empty for a moment before its rows were drawn: the hold runs from the drawing that has them.
      list.pass(40);
      list.update([first, second, third]);
      return list;
    };
    const tap = (list: List, id: string): boolean => {
      list.still.touched(id, 40, 300, list.now);
      return list.takes(id, CLICK);
    };
    for (const ms of [100, LIST_SETTLE_MS, 384, 500, REST_MS - 1]) {
      const list = came(true);
      list.pass(ms);
      expect([list.waiting(POLL), list.waiting(THIRD), list.still.holds(list.now), tap(list, POLL), list.takes(SECOND, MENU), list.takes(SECOND, RELEASE), list.takes(THIRD, KEY)], String(ms))
        .toEqual([true, true, true, false, false, false, false]);
      // Nothing of it is counted as a press refused on a row that had settled: the row's controls are drawn waiting.
      expect(list.still.refused.get()).toBe(0);
      // And the screen is drawn again when the hold has had its time.
      expect(list.still.waitsFor(list.now)).toBe(ms < LIST_SETTLE_MS ? LIST_SETTLE_MS - ms : REST_MS - ms);
    }
    for (const ms of [REST_MS, 700, 1_000]) {
      const list = came(true);
      list.pass(ms);
      expect([list.waiting(POLL), list.still.holds(list.now), tap(list, POLL), list.takes(SECOND, MENU), list.takes(THIRD, KEY), list.still.waitsFor(list.now)], String(ms))
        .toEqual([false, false, true, true, true, null]);
    }
    // A list his own press brought, his Back or his answer to the last item of a pass, keeps the settle time (J139): a tap is taken from 300 ms, a key at once.
    for (const [ms, taken] of [[100, false], [LIST_SETTLE_MS - 1, false], [LIST_SETTLE_MS, true], [384, true], [500, true]] as const) {
      const list = came(false);
      list.pass(ms);
      expect([list.still.holds(list.now), tap(list, POLL), list.takes(THIRD, KEY)], String(ms)).toEqual([false, taken, true]);
    }
    // The hold is the list's coming alone: once over, a row his own answer brings up waits its settle time and no longer.
    const list = came(true);
    list.pass(REST_MS);
    list.update([first, second, third], { ...NO_MARKS, sending: new Set([POLL]) });
    list.pass(LIST_SETTLE_MS);
    expect([list.still.holds(list.now), tap(list, SECOND)]).toEqual([false, true]);
    // A list that is drawn already, which a sheet over it uncovers by hera's word (the review of the answers not sent, closed once she has
    // answered its last Send): the hold runs from that close, on every row, and for the rest time.
    const under = came(false);
    under.pass(5_000);
    under.draw();
    expect([under.still.holds(under.now), tap(under, POLL), under.takes(THIRD, KEY)]).toEqual([false, true, true]);
    under.still.cameUnasked(under.now);
    under.draw();
    for (const [ms, taken] of [[0, false], [384, false], [REST_MS - 1, false], [REST_MS, true]] as const) {
      const at = under.now;
      under.pass(ms);
      expect([under.waiting(SECOND), tap(under, SECOND), under.takes(THIRD, KEY)], String(ms)).toEqual([!taken, taken, taken]);
      under.now = at;
    }
    // A clock set back holds the list no longer than the rest time from where it now reads.
    const back = came(true);
    back.pass(-60_000);
    expect(back.still.holds(back.now)).toBe(true);
    back.pass(REST_MS - 1);
    expect(back.still.holds(back.now)).toBe(true);
    back.pass(1);
    expect(back.still.holds(back.now)).toBe(false);
  });

  // The screen's sweep of rows of what was (John's word of 2026-12-04: no Refresh). A mouse moved onto a row lets go of the rows of what was
  // wholly under it; the row it is on, and every row above the first that went, has not moved. Held as every row was when a row left, his
  // press there, on a button that had not moved, answered nothing for the settle time, and said nothing (the browser run of that day).
  it("aRowThatKeepsItsPlaceThroughTheScreensSweepKeepsItsTimeAndThePointersMove", () => {
    const row = (id: string, place: number): { id: string; place: number; moves: number; writes: readonly string[]; blocks: string } => ({ id, place, moves: 0, writes: ["answer:A"], blocks: "b" });
    const began = (): RowStillness => {
      const still = new RowStillness();
      // Two rows, a row of what was (a place that is no item's), and two rows under it: five places.
      still.note([row("a", 0), row("b", 1), row("c", 3), row("d", 4)], T0, 5);
      // The pointer comes onto the row over the row of what was, long after the list's first drawing.
      still.pointer(null, 0, 300);
      still.pointer("b", 40, 300);
      return still;
    };
    const at = T0 + 5_000;
    // The sweep: the row of what was is gone, and the two under it come up. The row the pointer is on takes his press at once; so does the one
    // above it, whose rest time is long over; the two that came up are held, a pointer at rest for the rest time.
    const swept = began();
    swept.swept();
    swept.note([row("a", 0), row("b", 1), row("c", 2), row("d", 3)], at, 4);
    expect([swept.waiting("b", at), swept.takes("b", CLICK, at), swept.takes("a", CLICK, at), swept.waiting("c", at), swept.takes("c", CLICK, at + LIST_SETTLE_MS), swept.takes("d", CLICK, at + REST_MS)])
      .toEqual([false, true, true, true, false, true]);
    // The same drawing with no word of a sweep, a place lost by another hand's doing: every row that stays is held, as it was, and the pointer's
    // move over it is spent: a pointer at rest is refused past the settle time too, for the rest time.
    const lost = began();
    lost.note([row("a", 0), row("b", 1), row("c", 2), row("d", 3)], at, 4);
    expect([lost.waiting("b", at), lost.takes("b", CLICK, at), lost.takes("b", CLICK, at + LIST_SETTLE_MS)]).toEqual([true, false, false]);
    // The word is spent by one drawing, and holds for nothing else that happens in it: an item's row gone, or one come, is the old rule's.
    const spent = began();
    spent.swept();
    spent.note([row("a", 0), row("b", 1), row("c", 3), row("d", 4)], at, 5);
    spent.note([row("a", 0), row("b", 1), row("c", 2), row("d", 3)], at + 1, 4);
    expect(spent.waiting("b", at + 1)).toBe(true);
    const more = began();
    more.swept();
    more.note([row("a", 0), row("b", 1), row("d", 2)], at, 3);
    expect([more.waiting("a", at), more.waiting("b", at)]).toEqual([true, true]);
  });

  // The held box let go (the lead's ruling of 2026-12-04, J147: a row cut to a box it has outgrown for as long as he sits at the list is not
  // current). A row that reads otherwise than it stood takes its own height in the screen's sweep, where that moves nothing a pointer rests on:
  // the row itself, and every row under it, stands taller, lower or higher at the place it had in the list, moved by another hand; the rows over
  // it have not moved.
  it("aRowThatTakesItsOwnHeightHoldsItselfAndEveryRowUnderItAsAnotherHandsMoveAndNoRowOverIt", () => {
    const row = (id: string, place: number): { id: string; place: number; moves: number; writes: readonly string[]; blocks: string } => ({ id, place, moves: 0, writes: ["answer:A"], blocks: "b" });
    const rows = [row("a", 0), row("b", 1), row("c", 2), row("d", 3)];
    const began = (): RowStillness => {
      const still = new RowStillness();
      still.note(rows, T0, 4);
      // A mouse has moved over each row, long after the list's first drawing: each takes a click at once.
      still.pointer(null, 0, 0);
      for (const [at, one] of rows.entries()) still.pointer(one.id, 40, 100 + at * 80);
      return still;
    };
    const at = T0 + 5_000;
    expect(rows.map((one) => began().takes(one.id, CLICK, at))).toEqual([true, true, true, true]);
    // The row c takes its own height: the same rows at the same places. a and b, over it, keep their time and the pointer's move, and take a
    // press at once; c and d wait the settle time, and then take no click of a pointer at rest for the rest time, nor a finger's tap.
    const grown = began();
    grown.released(["c"]);
    grown.note(rows, at, 4);
    expect([grown.waiting("a", at), grown.waiting("b", at), grown.waiting("c", at), grown.waiting("d", at)]).toEqual([false, false, true, true]);
    expect([grown.takes("a", CLICK, at), grown.takes("b", CLICK, at), grown.takes("c", CLICK, at + LIST_SETTLE_MS), grown.takes("d", CLICK, at + LIST_SETTLE_MS)]).toEqual([true, true, false, false]);
    expect([grown.waiting("d", at + LIST_SETTLE_MS), grown.takes("d", CLICK, at + REST_MS)]).toEqual([false, true]);
    const tapped = began();
    tapped.released(["c"]);
    tapped.note(rows, at, 4);
    tapped.touched("d", 40, 340, at + LIST_SETTLE_MS);
    expect(tapped.takes("d", CLICK, at + LIST_SETTLE_MS), "a tap past the settle time and inside the rest time, on a row that another hand moved").toBe(false);
    tapped.touched("d", 40, 340, at + REST_MS);
    expect(tapped.takes("d", CLICK, at + REST_MS)).toBe(true);
    // A pointer that moves over a row that was moved takes its press from the settle time's end, as on any row another hand brought there.
    const moved = began();
    moved.released(["c"]);
    moved.note(rows, at, 4);
    moved.pointer("d", 41, 345);
    expect([moved.takes("d", CLICK, at), moved.takes("d", CLICK, at + LIST_SETTLE_MS)]).toEqual([false, true]);
    // The first of two that grow is the one that counts; an id that is no row's holds nothing; and the word is spent by one drawing.
    const two = began();
    two.released(["d", "b", "no:such:row"]);
    two.note(rows, at, 4);
    expect(rows.map((one) => two.waiting(one.id, at))).toEqual([false, true, true, true]);
    const none = began();
    none.released(["no:such:row"]);
    none.note(rows, at, 4);
    expect(rows.map((one) => none.waiting(one.id, at))).toEqual([false, false, false, false]);
    const spent = began();
    spent.released(["a"]);
    spent.note(rows, at, 4);
    spent.note(rows, at + REST_MS, 4);
    spent.note(rows, at + REST_MS + 1, 4);
    expect(rows.map((one) => spent.waiting(one.id, at + REST_MS + 1))).toEqual([false, false, false, false]);
    // With a sweep in the same drawing, the rows over both keep their time, and everything from the first that grew or came up is held.
    const both = new RowStillness();
    both.note([row("a", 0), row("b", 1), row("c", 3), row("d", 4)], T0, 5);
    both.swept();
    both.released(["b"]);
    both.note(rows, at, 4);
    expect(rows.map((one) => both.waiting(one.id, at))).toEqual([false, true, true, true]);
  });

  // The lead's ruling of 2026-12-04, for what the rule's own browser case read on a phone: a row of what was left by itself above a row, the
  // row came up 91 px under no finger, and took a tap from the settle time's end, 300 ms. A row that another hand has just moved takes no tap
  // for the rest time, 600 ms, as it takes no click of a pointer at rest; a row his own answer brought up keeps 300 ms, tap or click (J139).
  it("aTapOnARowThatAnotherHandHasJustMovedIsHeldForTheRestTimeAndOneHisOwnAnswerBroughtUpForTheSettleTime", () => {
    // The first row is gone, by `local` his own answer or by none another hand's; `ms` later a finger comes down on the row that came up.
    const tapped = (local: LocalState, ms: number): { list: List; taken: boolean } => {
      const list = settled([first, second, third]);
      list.update(local === NO_MARKS ? [second, third] : [first, second, third], local);
      list.pass(ms);
      list.still.touched(SECOND, 40, 300, list.now);
      return { list, taken: list.takes(SECOND, CLICK) };
    };
    const others = NO_MARKS, his: LocalState = { ...NO_MARKS, sending: new Set([POLL]) };
    // Another hand's: nothing at 100, 300, 400 or 599 ms; taken at 600, 700 and 1,000 ms.
    expect([100, LIST_SETTLE_MS, 400, REST_MS - 1, REST_MS, 700, 1_000].map((ms) => tapped(others, ms).taken)).toEqual([false, false, false, false, true, true, true]);
    // His own answer's: nothing inside the settle time, and the row that came up from it on, as it was.
    expect([100, LIST_SETTLE_MS - 1, LIST_SETTLE_MS, 400, 700].map((ms) => tapped(his, ms).taken)).toEqual([false, false, true, true, true]);
    // A tap refused past the settle time is said, and counted; inside it the buttons are drawn waiting and nothing is said, as ever.
    expect([tapped(others, 100).list.still.refused.get(), tapped(others, 400).list.still.refused.get(), tapped(others, 700).list.still.refused.get()]).toEqual([0, 1, 0]);
    // And no tap is taken for that until the time has passed: a second tap 50 ms after the refused one is refused too, where a mouse's next press
    // would be taken as his answer to what the screen said.
    const twice = tapped(others, 400).list;
    twice.pass(50);
    twice.still.touched(SECOND, 40, 300, twice.now);
    expect([twice.takes(SECOND, CLICK), twice.still.refused.get()]).toEqual([false, 2]);
    twice.pass(150);
    twice.still.touched(SECOND, 40, 300, twice.now);
    expect(twice.takes(SECOND, CLICK)).toBe(true);
    // A mouse on the same row is as it was: at rest it is refused for the rest time, and its next press taken; moved over the row, it is taken from the settle time's end.
    const mouse = settled([first, second, third]);
    mouse.update([second, third]);
    mouse.pass(400);
    expect([mouse.takes(SECOND, CLICK), mouse.takes(SECOND, CLICK)]).toEqual([false, true]);
    const moved = settled([first, second, third]);
    moved.update([second, third]);
    moved.pass(400);
    moved.hover(SECOND);
    expect(moved.takes(SECOND, CLICK)).toBe(true);
    // A list he opens is no row another hand moved: a tap on a row of its first drawing is taken from the settle time's end.
    const opened = new List();
    opened.update([first, second, third]);
    opened.pass(LIST_SETTLE_MS);
    opened.still.touched(SECOND, 40, 300, opened.now);
    expect(opened.takes(SECOND, CLICK)).toBe(true);
    // A row whose answers came into it where it stood, by no press of his, is held the same way against a tap.
    const grew = new RowStillness();
    const drawn = (writes: readonly string[]): PlacedRowOf => ({ id: "a", place: 0, moves: 0, writes, blocks: "b" });
    grew.note([drawn(["open"])], T0, 1);
    grew.note([drawn(["open", "answer:A"])], T0 + 5_000, 1);
    grew.touched("a", 40, 300, T0 + 5_400);
    expect(grew.takes("a", CLICK, T0 + 5_400)).toBe(false);
    grew.touched("a", 40, 300, T0 + 5_600);
    expect(grew.takes("a", CLICK, T0 + 5_600)).toBe(true);
  });

  it("aTapOnARowHisOwnFilterOrGroupBroughtUpIsHeldForTheSettleTimeAndAMouseAtRestAsItWas", () => {
    // J139, and the lead's ruling of 2026-12-04: a row that his own press brought up keeps 300 ms for a tap, whatever the press was; 600 ms is
    // for what moves by itself. The list as the screen tells it: `before`, settled, then `after` in the drawing that follows his press by
    // `late` ms (null for no press of his), and a finger down on the row "b" `ms` after that drawing.
    const row = (id: string, place: number, writes: readonly string[] = ["answer:A"]): PlacedRowOf => ({ id, place, moves: 0, writes, blocks: "line options" });
    const drawings = (before: readonly PlacedRowOf[], places: number, after: readonly PlacedRowOf[], placesAfter: number, late: number | null): RowStillness => {
      const still = new RowStillness();
      still.note(before, T0, places);
      if (late !== null) still.pressed(T0 + 5_000 - late);
      still.note(after, T0 + 5_000, placesAfter);
      return still;
    };
    const tapped = (still: RowStillness, ms: number): boolean => {
      still.touched("b", 40, 300, T0 + 5_000 + ms);
      return still.takes("b", CLICK, T0 + 5_000 + ms);
    };
    const TIMES = [100, LIST_SETTLE_MS - 1, LIST_SETTLE_MS, 400, REST_MS - 1, REST_MS, 700];
    const OWN = [false, false, true, true, true, true, true], OTHERS = [false, false, false, false, false, true, true];
    // His filter hides the row over "b": the filter's bar comes at the list's head, "a" goes, and "b" and "c" stand where they stood or higher.
    const filtered = (late: number | null): RowStillness => drawings([row("a", 0), row("b", 1), row("c", 2)], 3, [row("b", 1), row("c", 2)], 3, late);
    expect(TIMES.map((ms) => tapped(filtered(0), ms)), "his filter set").toEqual(OWN);
    expect(TIMES.map((ms) => tapped(filtered(null), ms)), "the same drawing by no press of his").toEqual(OTHERS);
    // His filter cleared: the bar goes, and the two rows it hid come back over "b", which stands a place lower.
    const cleared = (late: number | null): RowStillness => drawings([row("b", 1), row("c", 2)], 3, [row("a", 0), row("z", 1), row("b", 2), row("c", 3)], 4, late);
    expect(TIMES.map((ms) => tapped(cleared(0), ms)), "his filter cleared").toEqual(OWN);
    expect(TIMES.map((ms) => tapped(cleared(null), ms)), "the same drawing by no press of his").toEqual(OTHERS);
    // A group he shuts over "b": its line stands at place 0, its row "a" goes, and "b" comes up a place.
    const shut = (late: number | null): RowStillness => drawings([row("a", 1), row("b", 2)], 3, [row("b", 1)], 2, late);
    expect(TIMES.map((ms) => tapped(shut(0), ms)), "a group he shuts").toEqual(OWN);
    expect(TIMES.map((ms) => tapped(shut(null), ms)), "the same drawing by no press of his").toEqual(OTHERS);
    // A group he opens over "b": its row "a" comes, and "b" goes down a place.
    const opened = (late: number | null): RowStillness => drawings([row("b", 1)], 2, [row("a", 1), row("b", 2)], 3, late);
    expect(TIMES.map((ms) => tapped(opened(0), ms)), "a group he opens").toEqual(OWN);
    expect(TIMES.map((ms) => tapped(opened(null), ms)), "the same drawing by no press of his").toEqual(OTHERS);
    // The press is worth the drawing that follows it: one a frame later is his, one more than the settle time later is another hand's.
    expect([16, LIST_SETTLE_MS, LIST_SETTLE_MS + 1].map((late) => tapped(shut(late), 400))).toEqual([true, true, false]);
    // And it is spent by that drawing, whatever it holds: a row another hand takes 5 s after his press holds the row under it for the rest time.
    const spent = drawings([row("a", 0), row("b", 1), row("c", 2)], 3, [row("a", 0), row("b", 1), row("c", 2)], 3, 0);
    spent.note([row("b", 0), row("c", 1)], T0 + 10_000, 2);
    spent.touched("b", 40, 300, T0 + 10_400);
    expect(spent.takes("b", CLICK, T0 + 10_400)).toBe(false);
    spent.touched("b", 40, 300, T0 + 10_600);
    expect(spent.takes("b", CLICK, T0 + 10_600)).toBe(true);
    // A row whose answers came into it in the drawing of his press is held for the rest time all the same: he did not bring those.
    const grew = drawings([row("a", 1), row("b", 2, ["open"])], 3, [row("b", 1, ["open", "answer:A"])], 2, 0);
    expect([tapped(grew, 400), tapped(grew, REST_MS)]).toEqual([false, true]);
    // A mouse at rest keeps what it had after his filter or his group: refused inside the rest time, its next press taken; and moved over the
    // row, it is taken from the settle time's end.
    const clicked = (still: RowStillness, ms: number): boolean => still.takes("b", CLICK, T0 + 5_000 + ms);
    for (const made of [filtered, cleared, shut, opened]) {
      const resting = made(0);
      expect([clicked(resting, 100), clicked(resting, 400), clicked(resting, 450)]).toEqual([false, false, true]);
      expect(clicked(made(0), REST_MS)).toBe(true);
      const moved = made(0);
      moved.pointer(null, 0, 300);
      moved.pointer("b", 1, 300);
      expect([clicked(moved, LIST_SETTLE_MS - 1), clicked(moved, LIST_SETTLE_MS)]).toEqual([false, true]);
    }
  });

  it("theKeyboardTheMenuAndASwipeNeedNoMoveOfThePointer", () => {
    const list = new List();
    list.update([first, second]);
    list.pass(LIST_SETTLE_MS);
    // No pointer was ever seen: a press by the keyboard on the focused button (a click of count 0), an item of the menu, and a swipe's are taken.
    expect([{ by: "button", clicks: 0 }, MENU, SWIPED, RELEASE, KEY].map((press) => list.takes(POLL, press as RowPress))).toEqual([true, true, true, true, true]);
    expect(list.takes(POLL, CLICK)).toBe(false);
  });

  it("aMoveBeforeTheSettleTimeHasPassedStillWaitsAndADrawingThatMovesNothingKeepsIt", () => {
    const list = settled([first, second, third]);
    list.update([first, second, third], { ...NO_MARKS, sending: new Set([POLL]) });
    list.hover(SECOND);
    list.pass(LIST_SETTLE_MS - 1);
    expect(list.takes(SECOND, CLICK)).toBe(false);
    list.pass(1);
    expect(list.takes(SECOND, CLICK)).toBe(true);
    // The age's tick, a fade, a Positron copy: a drawing in which no row moved leaves the row as the pointer left it.
    list.draw();
    list.update([{ ...first, rev: first.rev + 1 }, second, third], { ...NO_MARKS, sending: new Set([POLL]), opened: new Set([SECOND]) });
    expect(list.takes(SECOND, CLICK)).toBe(true);
    // The first row comes back: every row moved, and each needs the pointer anew, or its rest time.
    list.update([first, second, third]);
    list.pass(REST_MS - 1);
    list.draw();
    expect([POLL, SECOND, THIRD].map((id) => list.takes(id, CLICK))).toEqual([false, false, false]);
  });

  // The first place a pointer is seen at is no move from anywhere: it arms nothing by itself.
  it("theFirstSightOfThePointerIsNoMove", () => {
    const sighted = (again: boolean): boolean => {
      const list = new List();
      list.update([first, second]);
      list.pass(LIST_SETTLE_MS);
      list.still.pointer(POLL, 640, 120);
      if (again) list.still.pointer(POLL, 640, 121);
      return list.takes(POLL, CLICK);
    };
    expect([sighted(false), sighted(true)]).toEqual([false, true]);
  });

  it("thePlacesCountDownTheListAsItIsDrawn", () => {
    const list = new List();
    list.model.update([first, item("clio-menu"), item("notice-stall")], counts, down, { ...NO_MARKS, notSent: { blocking: 1, rest: 0 } });
    list.drawn.update(list.model, false, () => null);
    const screen = (open: string[]) => movingScreen({ view: list.model.view.get(), drawn: list.drawn, local: NO_MARKS, rowCopies: new Map(), openGroups: new Set(open), nowMs: T0, timeZone: LA });
    // The outbox's row, the poll, the group's row, and the notice of the other run.
    // Each row with the writes it offers: the poll its three answers, Mark read and Not a question, the notice Mark read alone.
    const POLL_WRITES = ["answer:1", "answer:2", "answer:3", "read", "notAQuestion"];
    expect(placesOf(screen([]), () => 0, writesOf)).toEqual([{ id: POLL, place: 1, moves: 0, writes: POLL_WRITES }, { id: NOTICE, place: 3, moves: 0, writes: ["read"] }]);
    // The group open: its row, and then the row inside it, which answers nothing while its host is unreachable. Each row with the number of times its version has moved.
    expect(placesOf(screen(["unreachable-questions-clio"]), (id) => (id === CLIO_MENU ? 2 : 0), writesOf)).toEqual([
      { id: POLL, place: 1, moves: 0, writes: POLL_WRITES }, { id: CLIO_MENU, place: 3, moves: 2, writes: ["read", "notAQuestion"] },
      { id: NOTICE, place: 4, moves: 0, writes: ["read"] }]);
    // And with the blocks each row is drawn of, where the screen names them: the poll its line and its three options, the notice its line alone.
    expect(placesOf(screen([]), () => 0, writesOf, drawnOf(NO_MARKS)).map((row) => row.blocks)).toEqual([
      JSON.stringify([true, false, first.options!.map((option) => option.label)]), JSON.stringify([true, false, []])]);
    expect(LIST_SETTLE_MS).toBe(300);
  });
});

// The same item under a newer version: other words under the same keys, as a
// form's next step comes, with the digest hera serves for them.
const NEWER: Partial<Item> = { rev: first.rev + 1, ask: "Drop the staging tables too?", display_digest: "a".repeat(64) };

// The review's findings U2 and U17 (ruling Q10), the smaller course: a row
// keeps drawing the newest words, and when its identity moves because the
// served digest changed, its writes are withheld from every way to them for
// CHANGED_SETTLE_MS, by time alone.
describe("a row whose version changed under John (U2, U17)", () => {
  it("aRowDrawnAnewForAChangedDigestTakesNoWriteByAnyWayForItsSettleTime", () => {
    for (const ms of [0, 1, CHANGED_SETTLE_MS / 2, CHANGED_SETTLE_MS - 1]) {
      const list = settled([first, second]);
      expect([list.changed(POLL), list.waiting(POLL)]).toEqual([false, false]);
      list.update([{ ...first, ...NEWER }, second]);
      expect(list.drawn.keyOf(POLL)).toBe(POLL + "#1");
      list.pass(ms);
      list.draw();
      // The pointer moves over the row, and is over it still: no way to a write is released by that, nor by anything but time.
      list.hover(POLL);
      expect([list.changed(POLL), list.waiting(POLL)], String(ms)).toEqual([true, true]);
      for (const press of [CLICK, { by: "button", clicks: 0 }, MENU, SWIPED, RELEASE, KEY] as const) expect(list.takes(POLL, press), ms + " " + press.by).toBe(false);
      // The row beside it changed nothing, and takes what it took.
      expect([list.changed(SECOND), list.waiting(SECOND), list.takes(SECOND, CLICK), list.takes(SECOND, KEY)], String(ms)).toEqual([false, false, true, true]);
    }
    const list = settled([first, second]);
    list.update([{ ...first, ...NEWER }, second]);
    list.pass(CHANGED_SETTLE_MS);
    expect([list.changed(POLL), list.waiting(POLL)]).toEqual([false, false]);
    expect([CLICK, MENU, SWIPED, RELEASE, KEY].map((press) => list.takes(POLL, press))).toEqual([true, true, true, true, true]);
    expect(CHANGED_SETTLE_MS).toBe(300);
  });

  // A change with the same digest, a mark of the device's own, and a change
  // of place alone hold nothing under this rule: the place has its own.
  it("aChangeWithTheSameDigestOrOfPlaceAloneHoldsNothingUnderThisRule", () => {
    const list = settled([first, second, third]);
    list.update([{ ...first, rev: first.rev + 1 }, second, third], { ...NO_MARKS, opened: new Set([POLL]) });
    expect([POLL, SECOND].map((id) => [list.changed(id), list.waiting(id), list.takes(id, CLICK), list.takes(id, KEY)])).toEqual([[false, false, true, true], [false, false, true, true]]);
    // A mark that takes a row's options, as `queued` does, is no change of its version either: the row is drawn of
    // other blocks, which the place's rule holds the list for (below, "a row that grows taller or shorter").
    list.update([{ ...first, rev: first.rev + 1 }, second, third], { ...NO_MARKS, opened: new Set([POLL]), queued: new Set([SECOND]) });
    expect([POLL, SECOND].map((id) => [list.changed(id), list.takes(id, KEY)])).toEqual([[false, true], [false, true]]);
    list.pass(LIST_SETTLE_MS);
    list.draw();
    // The row above leaves: the place's rule holds the rows that moved, and a key is taken.
    list.update([{ ...first, rev: first.rev + 1 }, second, third], { ...NO_MARKS, sending: new Set([POLL]) });
    expect([list.changed(SECOND), list.waiting(SECOND), list.takes(SECOND, KEY)]).toEqual([false, true, true]);
    // Moved under a finger, a row is drawn anew under a new identity, and that is no change of its version.
    list.update([{ ...first, rev: first.rev + 1 }, second, third], NO_MARKS, null, true);
    expect([list.drawn.keyOf(SECOND), list.drawn.digestMovesOf(SECOND), list.changed(SECOND), list.takes(SECOND, KEY)]).toEqual([SECOND + "#1", 0, false, true]);
    // A row drawn for the first time has changed from nothing.
    const fresh = new List();
    fresh.update([first]);
    expect([fresh.changed(POLL), fresh.takes(POLL, KEY)]).toEqual([false, true]);
  });

  it("theDrawnStreamNotesEachMoveOfAnItemsServedDigest", () => {
    const list = new List();
    expect(list.drawn.digestMovesOf(POLL)).toBe(0);
    list.update([first, second]);
    expect([list.drawn.digestMovesOf(POLL), list.drawn.digestMovesOf(SECOND)]).toEqual([0, 0]);
    list.update([{ ...first, ...NEWER }, second]);
    list.update([{ ...first, ...NEWER, rev: first.rev + 2 }, second]);
    expect([list.drawn.digestMovesOf(POLL), list.drawn.digestMovesOf(SECOND)]).toEqual([1, 0]);
    list.update([{ ...first, ...NEWER, rev: first.rev + 3, display_digest: "b".repeat(64) }, second]);
    expect(list.drawn.digestMovesOf(POLL)).toBe(2);
    // An item that left and is drawn again begins anew, as its row's identity does.
    list.update([second]);
    list.update([{ ...first, ...NEWER }, second]);
    expect([list.drawn.digestMovesOf(POLL), list.drawn.keyOf(POLL), list.changed(POLL)]).toEqual([0, POLL + "#0", false]);
  });

  it("eachChangeBeginsTheTimeAgainAndTheScreenIsDrawnAgainAtEachEnd", () => {
    const list = settled([first, second, third]);
    list.update([{ ...first, ...NEWER }, second, third]);
    expect(list.still.waitsFor(list.now)).toBe(CHANGED_SETTLE_MS);
    const most = CHANGED_SETTLE_MS - 100;
    list.pass(most);
    list.draw();
    expect(list.changed(POLL)).toBe(true);
    // A second change, 100 ms before the first one's time is up: the time begins again.
    list.update([{ ...first, ...NEWER, display_digest: "b".repeat(64) }, second, third]);
    list.pass(most);
    expect([list.changed(POLL), list.still.waitsFor(list.now)]).toEqual([true, 100]);
    // A row leaves meanwhile, and every row that stays is held from then: the wait that ends first is the one the screen is drawn again at.
    list.update([{ ...first, ...NEWER, display_digest: "b".repeat(64) }, second, third], { ...NO_MARKS, sending: new Set([SECOND]) });
    list.pass(50);
    expect(list.still.waitsFor(list.now)).toBe(50);
    list.pass(50);
    expect([list.changed(POLL), list.waiting(THIRD), list.still.waitsFor(list.now)]).toEqual([false, true, LIST_SETTLE_MS - 100]);
    list.pass(LIST_SETTLE_MS - 100);
    expect([list.waiting(THIRD), list.still.waitsFor(list.now)]).toEqual([false, null]);
    // A clock set back holds the changed row no longer than its settle times: both begin again.
    list.update([{ ...first, ...NEWER }, third], { ...NO_MARKS, sending: new Set([SECOND]) });
    list.pass(-60_000);
    list.draw();
    expect([list.changed(POLL), list.still.waitsFor(list.now)]).toEqual([true, Math.min(LIST_SETTLE_MS, CHANGED_SETTLE_MS)]);
    list.pass(Math.max(LIST_SETTLE_MS, CHANGED_SETTLE_MS));
    expect([list.changed(POLL), list.waiting(POLL), list.still.waitsFor(list.now)]).toEqual([false, false, null]);
  });

  // The second review of slice T: a row drawn anew for a changed version
  // that also moves place within that wait, as a row above it leaves or
  // comes in, stays withheld for the whole of it. The move of place begins
  // the place's own wait; it does not take the changed version's time away,
  // or a key, which no place holds, would answer the new words the moment
  // the row moved.
  it("aChangedRowThatAlsoMovesPlaceStaysWithheldForTheWholeOfBothWaits", () => {
    const changedSecond: Item = { ...second, rev: second.rev + 1, ask: "Drop the staging tables too?", display_digest: "c".repeat(64) };
    const PRESSES: RowPress[] = [KEY, { by: "button", clicks: 0 }, MENU, CLICK, SWIPED, RELEASE];
    const moves: [string, Item[], Item[], Item[]][] = [
      ["the row above leaves", [first, second, third], [first, changedSecond, third], [changedSecond, third]],
      ["a row comes in above", [second, third], [changedSecond, third], [first, changedSecond, third]]];
    for (const [name, before, changed, moved] of moves) {
      const list = settled(before);
      // The version changes at t0.
      list.update(changed);
      expect([list.changed(SECOND), list.drawn.digestMovesOf(SECOND)], name).toEqual([true, 1]);
      // 100 ms on, the row moves place, and the pointer moves over it there.
      list.pass(100);
      const place = list.still.waitsFor(list.now);
      list.update(moved);
      list.hover(SECOND);
      expect([place, list.still.waitsFor(list.now)], name).toEqual([CHANGED_SETTLE_MS - 100, Math.min(CHANGED_SETTLE_MS - 100, LIST_SETTLE_MS)]);
      // A millisecond before the changed version's time is up, the row is withheld still: no key, no keyboard click, no menu, no button and no swipe.
      list.pass(CHANGED_SETTLE_MS - 100 - 1);
      list.draw();
      expect([list.changed(SECOND), list.waiting(SECOND), list.still.waitsFor(list.now)], name).toEqual([true, true, 1]);
      expect(PRESSES.map((press) => list.takes(SECOND, press)), name).toEqual(PRESSES.map(() => false));
      // Then the changed version's time is up, and a key, which no place holds, is taken; the place's own wait holds every other way until it is up too.
      list.pass(1);
      list.draw();
      expect([list.changed(SECOND), list.waiting(SECOND), list.still.waitsFor(list.now)], name).toEqual([false, true, LIST_SETTLE_MS + 100 - CHANGED_SETTLE_MS]);
      expect(PRESSES.map((press) => list.takes(SECOND, press)), name).toEqual(PRESSES.map((press) => press.by === "key"));
      list.pass(LIST_SETTLE_MS + 100 - CHANGED_SETTLE_MS);
      expect([list.changed(SECOND), list.waiting(SECOND), list.still.waitsFor(list.now)], name).toEqual([false, false, null]);
      expect(PRESSES.map((press) => list.takes(SECOND, press)), name).toEqual(PRESSES.map(() => true));
    }
  });

  // The menu of a row is the menu of the version it was opened on: once the
  // row is drawn for a newer one, it stands no more, and is shut.
  it("aRowsOpenMenuStandsOnlyForTheVersionItWasOpenedOn", () => {
    const list = settled([first, second]);
    const menu = { id: POLL, moves: list.drawn.digestMovesOf(POLL) };
    expect(menuStands(menu, list.still.movesOf(POLL))).toBe(true);
    list.update([{ ...first, rev: first.rev + 1 }, second], { ...NO_MARKS, opened: new Set([POLL]) });
    expect(menuStands(menu, list.still.movesOf(POLL))).toBe(true);
    list.update([{ ...first, ...NEWER }, second]);
    expect([list.still.movesOf(POLL), menuStands(menu, list.still.movesOf(POLL))]).toEqual([1, false]);
    // Time brings it back for no one: the menu was shut.
    list.pass(60_000);
    list.draw();
    expect(menuStands(menu, list.still.movesOf(POLL))).toBe(false);
    expect(menuStands({ id: SECOND, moves: 0 }, list.still.movesOf(SECOND))).toBe(true);
  });

  // N2 (ruling Q14): a menu whose row left was hidden and never shut, so
  // that when the item came back, refused or undone, the menu opened again by
  // itself and took the focus. A menu whose row is not drawn stands no more:
  // it is shut, and the row that comes back, at the count it left with, has none.
  it("aMenuWhoseRowIsNoLongerDrawnStandsNoMore", () => {
    const list = settled([first, second]);
    const menu = { id: POLL, moves: list.drawn.digestMovesOf(POLL) };
    expect(menuStands(menu, list.still.movesOf(POLL))).toBe(true);
    // John answers the row from its menu: its item is sending, and the row is gone.
    list.update([first, second], { ...NO_MARKS, sending: new Set([POLL]) });
    expect([list.still.movesOf(POLL), menuStands(menu, list.still.movesOf(POLL))]).toEqual([null, false]);
    // hera refuses, and the row is back as it was: a menu that had been kept would stand again, unasked.
    list.update([first, second]);
    expect([list.still.movesOf(POLL), menu.moves]).toEqual([0, 0]);
    // The same for a row in a group that is shut, and one the filter hides.
    const grouped = settled([first, item("clio-menu")], down);
    expect(menuStands({ id: CLIO_MENU, moves: 0 }, grouped.still.movesOf(CLIO_MENU))).toBe(false);
  });
});

// The screens' fix wave, slice T's finding (the residual round's D1): a row
// whose offered writes GROW in place. A routine Positron item's row is drawn
// withheld, with Open where its answers will stand; when its text arrives the
// answers take that spot. The served digest has not moved and the row has not
// moved, so neither rule above holds them.
describe("a row whose writes grow in place (D1)", () => {
  const POSITRON = "qna:7d0e4b1c9a2f";
  // The Positron poll, routine, as a sync serves it, withheld; and the copy a fetch brings, with its text.
  const withheld = item("c17-positron", { risk: { ...item("c17-positron").risk, level: "routine" } });
  const text = JSON.parse(fixture("positron-text")) as { title: string; ask: string; options: ItemOption[] };
  const fetched: Item = { ...withheld, withheld: false, ask: text.ask, options: text.options, asker: { ...withheld.asker, title: text.title } };
  const PRESSES = [CLICK, { by: "button", clicks: 0 }, MENU, SWIPED, RELEASE, KEY] as const;

  // The row as it is drawn before its text has come: it offers Open, Mark read and Not a question, and no answer.
  function waitingForItsText(): List {
    const list = settled([withheld, second]);
    expect([list.waiting(POSITRON), list.takes(POSITRON, CLICK), list.takes(POSITRON, KEY)]).toEqual([false, true, true]);
    return list;
  }

  it("theAnswersThatTakeOpensPlaceAsARowsTextArrivesAreHeld", () => {
    for (const ms of [0, 1, LIST_SETTLE_MS / 2, LIST_SETTLE_MS - 1]) {
      const list = waitingForItsText();
      // The text arrives: the same row, at the same place, of the same served digest, drawn with its answers.
      list.copies = new Map([[POSITRON, fetched]]);
      list.draw();
      expect([list.drawn.keyOf(POSITRON), list.drawn.digestMovesOf(POSITRON), list.changed(POSITRON)], String(ms)).toEqual([POSITRON + "#0", 0, false]);
      list.pass(ms);
      list.draw();
      // The pointer rests where Open was, and moves there: nothing releases the answers but time. A key is held as well: the row's words are new.
      list.hover(POSITRON);
      expect(list.waiting(POSITRON), String(ms)).toBe(true);
      for (const press of PRESSES) expect(list.takes(POSITRON, press), ms + " " + press.by).toBe(false);
      // The row under it grew nothing, and stands lower by the line and the options that came (J82): it waits as a
      // row that has just come to its place, and takes a key, which no place holds.
      expect([list.waiting(SECOND), list.takes(SECOND, CLICK), list.takes(SECOND, KEY)], String(ms)).toEqual([true, false, true]);
    }
    // Once the time has passed: the menu, a swipe and a key as they are, and a button once the pointer has moved over the row as it now is.
    const list = waitingForItsText();
    list.copies = new Map([[POSITRON, fetched]]);
    list.draw();
    expect(list.still.waitsFor(list.now)).toBe(LIST_SETTLE_MS);
    list.pass(LIST_SETTLE_MS);
    list.draw();
    expect([list.waiting(POSITRON), list.takes(POSITRON, CLICK), list.still.waitsFor(list.now)]).toEqual([false, false, null]);
    expect([MENU, SWIPED, RELEASE, KEY, { by: "button", clicks: 0 } as const].map((press) => list.takes(POSITRON, press))).toEqual([true, true, true, true, true]);
    list.hover(POSITRON);
    expect(list.takes(POSITRON, CLICK)).toBe(true);
  });

  // A row whose writes shrink, or stay as they were, holds nothing under
  // this rule: nothing new stands under the pointer that could be pressed.
  it("aRowWhoseWritesShrinkOrStayHoldsNothingUnderThisRule", () => {
    const list = waitingForItsText();
    list.copies = new Map([[POSITRON, fetched]]);
    list.draw();
    list.pass(LIST_SETTLE_MS);
    list.draw();
    list.hover(POSITRON);
    expect(PRESSES.map((press) => list.takes(POSITRON, press))).toEqual([true, true, true, true, true, true]);
    // The same writes, drawn again and again, as the age's tick draws them, and under a newer copy of the same options.
    list.pass(1);
    list.draw();
    list.copies = new Map([[POSITRON, { ...fetched, rev: fetched.rev + 1, context: "Shard 12 failed twice." }]]);
    list.draw();
    expect([list.waiting(POSITRON), ...PRESSES.map((press) => list.takes(POSITRON, press))]).toEqual([false, true, true, true, true, true, true]);
    // The text goes, at a purge: the answers go, and this rule holds nothing, so a key is taken. The row is shorter
    // by its line and its options, though, and stands as one that has just come to its place, as the row under it
    // does (J82): Mark read and Not a question, which stay, wait for the list's settle time.
    list.copies = new Map();
    list.draw();
    expect([list.still.grew(POSITRON, list.now), list.waiting(POSITRON), ...PRESSES.map((press) => list.takes(POSITRON, press))]).toEqual([false, true, false, false, false, false, false, true]);
    expect([list.waiting(SECOND), list.takes(SECOND, CLICK), list.takes(SECOND, KEY)]).toEqual([true, false, true]);
    // And it comes back: they are held anew.
    list.pass(60_000);
    list.copies = new Map([[POSITRON, fetched]]);
    list.draw();
    expect([list.waiting(POSITRON), ...PRESSES.map((press) => list.takes(POSITRON, press))]).toEqual([true, false, false, false, false, false, false]);
    // A clock set back holds them no longer than the settle time.
    list.pass(-3_600_000);
    list.draw();
    expect([list.waiting(POSITRON), list.takes(POSITRON, KEY)]).toEqual([true, false]);
    list.pass(LIST_SETTLE_MS);
    list.draw();
    expect([list.waiting(POSITRON), list.takes(POSITRON, KEY), list.takes(POSITRON, MENU)]).toEqual([false, true, true]);
  });

  // One more answer among those a row already offers is held with the rest of
  // the row's writes: an option hera enables takes a place beside the others.
  it("anOptionThatIsEnabledInPlaceHoldsTheRowsWrites", () => {
    const [one, two, three] = first.options!;
    const narrow = { ...first, options: [one!, two!, { ...three!, enabled: false, disabled_reason: "Not yet" }] };
    const list = settled([narrow, second]);
    expect(list.takes(POLL, CLICK)).toBe(true);
    // The same digest, as a test may have it: only what the row offers has changed.
    list.update([first, second]);
    expect([list.drawn.digestMovesOf(POLL), list.changed(POLL), list.waiting(POLL), list.takes(POLL, CLICK), list.takes(POLL, KEY)]).toEqual([0, false, true, false, false]);
    // And one that is disabled in place holds nothing under this rule: a key is taken. Its button goes from the
    // row's options, which is another block than the row was drawn of, and the place's rule holds the list (J82).
    const other = settled([first, second]);
    other.update([narrow, second]);
    expect([other.still.grew(POLL, other.now), other.waiting(POLL), other.takes(POLL, CLICK), other.takes(POLL, KEY)]).toEqual([false, true, false, true]);
  });

  // J82: a question's options stand in the list's flow, under the row's lines, and a row is as tall as the blocks
  // it is drawn of. What makes a row taller or shorter where it stands moves every row under it, each in its place
  // and none gone, and at the list's end the rows above it too: every row that stays is held, as when a row leaves.
  describe("a row that grows taller or shorter where it stands (J82)", () => {
    const BUTTON0 = { by: "button", clicks: 0 } as const;

    it("theTextThatComesToAPositronRowHoldsEveryRowThatStays", () => {
      // The Positron row is the newest and stands first; two polls stand under it.
      const list = settled([withheld, first, second]);
      expect(list.model.orderedIds).toEqual([POSITRON, POLL, SECOND]);
      expect([POLL, SECOND].map((id) => [list.waiting(id), list.takes(id, CLICK)])).toEqual([[false, true], [false, true]]);
      list.copies = new Map([[POSITRON, fetched]]);
      list.draw();
      // No row left and none changed its place or its version: the rows under the one that grew are held all the same.
      expect(list.model.orderedIds).toEqual([POSITRON, POLL, SECOND]);
      for (const id of [POLL, SECOND]) {
        expect([list.changed(id), list.still.grew(id, list.now), list.waiting(id)], id).toEqual([false, false, true]);
        for (const press of [CLICK, BUTTON0, MENU, SWIPED, RELEASE]) expect(list.takes(id, press), id + " " + press.by).toBe(false);
        expect(list.takes(id, KEY), id).toBe(true);
      }
      expect(list.still.waitsFor(list.now)).toBe(LIST_SETTLE_MS);
      // A drawing made meanwhile begins no wait again; and once the time has passed, a button takes the click of a
      // pointer inside the rest time only once the pointer has moved over the row where it now stands.
      list.pass(LIST_SETTLE_MS - 1);
      list.draw();
      expect([list.waiting(POLL), list.waiting(SECOND)]).toEqual([true, true]);
      list.pass(1);
      list.draw();
      expect([POLL, SECOND].map((id) => [list.waiting(id), list.takes(id, MENU), list.takes(id, RELEASE)])).toEqual([[false, true, true], [false, true, true]]);
      list.hover(SECOND);
      expect([list.takes(SECOND, CLICK), list.takes(POLL, CLICK)]).toEqual([true, false]);
    });

    it("anAnswerQueuedWithNoNetworkTakesItsRowsOptionsAndHoldsTheRowsAboveAndUnderIt", () => {
      const list = settled([first, second, third]);
      list.update([first, second, third], { ...NO_MARKS, queued: new Set([SECOND]) });
      // The row stays, with its mark and without its options: shorter where it stands.
      expect(list.model.orderedIds).toEqual([POLL, SECOND, THIRD]);
      expect([POLL, SECOND, THIRD].map((id) => [list.waiting(id), list.takes(id, CLICK), list.takes(id, SWIPED)])).toEqual([[true, false, false], [true, false, false], [true, false, false]]);
      list.pass(LIST_SETTLE_MS);
      list.draw();
      list.hover(THIRD);
      expect([list.waiting(THIRD), list.takes(THIRD, CLICK), list.takes(POLL, CLICK)]).toEqual([false, true, false]);
      // The mark goes again, as the answer is sent or dropped: taller where it stands, and the list is held anew.
      list.update([first, second, third]);
      expect([list.waiting(POLL), list.waiting(THIRD), list.takes(THIRD, CLICK)]).toEqual([true, true, false]);
    });

    it("aRowDrawnOfTheSameBlocksHoldsNoOtherRowAndAListThatNamesNoBlocksHoldsNothingByThem", () => {
      // Other words in the same blocks, as a form's next step brings them: the row itself waits for its changed
      // version, and the rows beside it stand where they stood.
      const list = settled([first, second, third]);
      list.update([{ ...first, rev: first.rev + 1, ask: "Drop the staging tables too?", display_digest: "a".repeat(64) }, second, third]);
      expect([list.changed(POLL), list.waiting(POLL), list.waiting(SECOND), list.takes(SECOND, CLICK), list.waiting(THIRD)]).toEqual([true, true, false, true, false]);
      // The age's tick, a fade, a mark that draws no block: a drawing of the same blocks holds nothing.
      list.pass(CHANGED_SETTLE_MS);
      list.update([{ ...first, rev: first.rev + 1, ask: "Drop the staging tables too?", display_digest: "a".repeat(64) }, second, third], { ...NO_MARKS, opened: new Set([POLL, SECOND]) });
      expect([POLL, SECOND, THIRD].map((id) => list.waiting(id))).toEqual([false, false, false]);
      // History's rows name no blocks, and are of one make: nothing is held by them, drawing after drawing.
      const still = new RowStillness();
      const rows = [{ id: "a", place: 0, moves: 0, writes: ["unread"] }, { id: "b", place: 1, moves: 0, writes: ["unread"] }];
      still.note(rows, T0, 2);
      still.note(rows, T0 + LIST_SETTLE_MS, 2);
      still.note(rows, T0 + LIST_SETTLE_MS + 1, 2);
      expect([still.waiting("a", T0 + LIST_SETTLE_MS + 1), still.waiting("b", T0 + LIST_SETTLE_MS + 1)]).toEqual([false, false]);
    });

    it("theBlocksOfARowAreItsLineItsMarksAndItsOptionButtons", () => {
      const list = new List();
      const drawnAs = (items: Item[], local: LocalState, copies: Map<string, Item> = new Map()): (string | undefined)[] => {
        list.model.update(items, counts, null, local);
        list.drawn.update(list.model, false, () => null);
        const screen = movingScreen({ view: list.model.view.get(), drawn: list.drawn, local, rowCopies: copies, openGroups: new Set(), nowMs: T0, timeZone: LA });
        return placesOf(screen, () => 0, writesOf, drawnOf(local)).map((row) => row.blocks);
      };
      const options = first.options!.map((option) => option.label);
      // A Positron row before its text: its first line alone. With its text: its line, and its two options under their words.
      expect(drawnAs([withheld, first], NO_MARKS)).toEqual([JSON.stringify([false, false, []]), JSON.stringify([true, false, options])]);
      expect(drawnAs([withheld, first], NO_MARKS, new Map([[POSITRON, fetched]]))).toEqual([JSON.stringify([true, false, text.options.map((option) => option.label)]), JSON.stringify([true, false, options])]);
      // A queued answer: the line of its mark, and no option. A fifth option: the first four, and More options.
      expect(drawnAs([first], { ...NO_MARKS, queued: new Set([POLL]) })).toEqual([JSON.stringify([true, true, []])]);
      const five = [...first.options!, { ...first.options![0]!, key: "4", label: "Fourth" }, { ...first.options![0]!, key: "5", label: "Fifth" }];
      expect(drawnAs([{ ...first, options: five }], NO_MARKS)).toEqual([JSON.stringify([true, false, [...options, "Fourth", "more"]])]);
    });
  });
});
