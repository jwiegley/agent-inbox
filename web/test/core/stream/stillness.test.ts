// The stillness of the stream's list (S5.7; the screens' review, U13, U1, U2
// and U17): a control that starts a write takes nothing for a settle time
// after its row came to its place. The tests are this plan's own, over a real
// StreamModel, DrawnStream and streamScreen on the wire samples, drawn as the
// stream's screen draws them; the clock is a number the test moves.
import { describe, expect, it } from "vitest";
import { DrawnStream } from "../../../src/core/stream/drawn";
import { NO_MARKS } from "../../../src/core/stream/local";
import type { LocalState } from "../../../src/core/stream/local";
import { StreamModel } from "../../../src/core/stream/model";
import { streamScreen } from "../../../src/core/stream/screen";
import { LIST_SETTLE_MS, placesOf, RowStillness } from "../../../src/core/stream/stillness";
import type { RowPress } from "../../../src/core/stream/stillness";
import { decodeHealth } from "../../../src/core/wire/health";
import type { Health } from "../../../src/core/wire/health";
import { decodeItem } from "../../../src/core/wire/item";
import type { Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { T0 } from "../../support/keys";
import { fixture } from "../../support/node";

const LA = "America/Los_Angeles";

// A decoded sample, with the keys of `overrides` in place of its own.
function item(name: string, overrides: Partial<Item> = {}): Item {
  return { ...decodeItem(parseJson(fixture(name))), ...overrides };
}

const POLL = "qna:2b3b5c56de32", SECOND = "qna:aaaaaaaaaaaa", THIRD = "qna:bbbbbbbbbbbb", NOTICE = "page:0123456789abcdef0123456789abcdef", CLIO_MENU = "qna:c1c2c3c4c5c6";
const counts = { unread: 3, blocking: 3, rest: 0, badge: 3, check: 0, unreachable: {} };
// clio unreachable, as a sync serves it.
const down = decodeHealth(parseJson('{"hosts":[{"host":"clio","reachable":false,"since":"2026-11-07T21:02:00.000Z","open_items":1,"blocking_items":1}]}'));

// Three routine polls one after the other in the blocking run, each with the same three options.
const first = item("c17-poll");
const second = item("c17-poll", { id: SECOND, tag: "aaaaaaaaaaaaaaaa", since: "2026-11-07T22:09:10.000Z" });
const third = item("c17-poll", { id: THIRD, tag: "bbbbbbbbbbbbbbbb", since: "2026-11-07T22:10:10.000Z" });

// A press by a pointer on one of the row's own buttons, and the others.
const CLICK: RowPress = { by: "button", clicks: 1 }, MENU: RowPress = { by: "menu", clicks: 1 }, SWIPED: RowPress = { by: "swipe", clicks: 1 };
const RELEASE: RowPress = { by: "swipe", clicks: 0 }, KEY: RowPress = { by: "key" };

// The list as the stream's screen draws it: a model, what the screen draws of
// it, and the stillness the screen keeps, noted at each drawing.
class List {
  readonly model = new StreamModel(() => T0);
  readonly drawn = new DrawnStream();
  readonly still = new RowStillness();
  open = new Set<string>();
  now = T0;
  // Where the pointer was last put: each move of it is to a point it was not at.
  #x = 0;

  // The model takes `items`, and the screen draws them at the clock's time.
  update(items: Item[], local: LocalState = NO_MARKS, health: Health | null = null): void {
    this.model.update(items, counts, health, local);
    this.drawn.update(this.model, false, () => null);
    this.draw();
  }

  // One drawing, as the age's tick or a row's fade makes one: the rows as they stand.
  draw(): void {
    const screen = streamScreen({ view: this.model.view.get(), drawn: this.drawn, local: NO_MARKS, rowCopies: new Map(), openGroups: this.open, synced: true, lastSyncedMs: T0,
      nowMs: this.now, timeZone: LA });
    this.still.note(placesOf(screen), this.now);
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

describe("the list's stillness after its own rows move (U13)", () => {
  // The review's probe (row-leaves-394): a press of the first row's `1` marks
  // its item sending, the row leaves in the same drawing, and the second row
  // stands where it was with its own `1` under the pointer.
  it("aSecondPressWhereARowStoodIsNotTakenByTheRowThatMovedUp", () => {
    const list = settled([first, second, third]);
    expect([list.takes(POLL, CLICK), list.waiting(POLL)]).toEqual([true, false]);
    // The press: the item is sending, and the list is drawn without its row.
    list.update([first, second, third], { ...NO_MARKS, sending: new Set([POLL]) });
    expect(list.model.displayedIds).toEqual([SECOND, THIRD]);
    // At once, and for the whole of the settle time, the rows that moved up take no press that starts a write, by a button, the menu or a swipe.
    for (const ms of [0, 1, 300, LIST_SETTLE_MS - 1]) {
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

  it("aRowThatDidNotMoveIsNotHeldAndADrawingThatMovesNothingHoldsNone", () => {
    const list = settled([first, second, third]);
    // The last row leaves: the rows above it stand where they stood.
    list.update([first, second, third], { ...NO_MARKS, sending: new Set([THIRD]) });
    expect([list.waiting(POLL), list.waiting(SECOND), list.takes(POLL, CLICK), list.takes(SECOND, CLICK)]).toEqual([false, false, true, true]);
    // A drawing that moves nothing, as the age's tick, a fade or a Positron copy makes one, holds nothing; nor does an update that leaves each row its place.
    list.draw();
    list.update([{ ...first, rev: first.rev + 1 }, second, third], { ...NO_MARKS, sending: new Set([THIRD]), opened: new Set([POLL]) });
    expect([list.waiting(POLL), list.waiting(SECOND)]).toEqual([false, false]);
    // A wait that runs is not begun again by a drawing made meanwhile.
    list.update([first, second, third]);
    list.pass(LIST_SETTLE_MS - 100);
    list.draw();
    expect(list.waiting(THIRD)).toBe(true);
    list.pass(100);
    expect(list.waiting(THIRD)).toBe(false);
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
    expect([filtered.model.displayedIds, filtered.waiting(POLL), filtered.waiting(SECOND)]).toEqual([[POLL, SECOND], true, true]);

    // A group opened above a row moves it down, and the rows inside it are drawn for the first time.
    const notice = item("notice-stall");
    const grouped = settled([first, item("clio-menu"), notice], down);
    expect([grouped.waiting(NOTICE), grouped.waiting(CLIO_MENU)]).toEqual([false, true]);
    grouped.open = new Set(["unreachable-blocking-clio"]);
    grouped.draw();
    expect([grouped.waiting(POLL), grouped.waiting(CLIO_MENU), grouped.waiting(NOTICE)]).toEqual([false, true, true]);
    grouped.pass(LIST_SETTLE_MS);
    expect([grouped.waiting(CLIO_MENU), grouped.waiting(NOTICE)]).toEqual([false, false]);
  });

  // The later clicks of a double click start no write, wherever they land and
  // however long the row has stood; a count that is no number is none either.
  it("theLaterClicksOfADoubleClickStartNoWrite", () => {
    const list = settled([first, second]);
    for (const by of ["button", "menu", "swipe"] as const) {
      expect([0, 1].map((clicks) => list.takes(POLL, { by, clicks })), by).toEqual([true, true]);
      for (const clicks of [2, 3, Number.NaN]) expect(list.takes(POLL, { by, clicks }), by + " " + clicks).toBe(false);
    }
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

  // The review's finding U1 (ruling Q9), as its refuter amended the fix: no
  // holder for a pointer that hovers. One of the row's own buttons, pressed
  // by a pointer, acts only if the pointer has really moved over that row
  // since the row came to its place, and the settle time has passed; a row
  // that slid under a pointer at rest takes no click, however long it has
  // stood there.
  it("aRowsOwnButtonTakesAPointersClickOnlyOnceThePointerHasMovedOverTheRowAtItsPlace", () => {
    const list = settled([first, second, third]);
    expect([POLL, SECOND, THIRD].map((id) => list.takes(id, CLICK))).toEqual([true, true, true]);
    // The pointer rests on the first row's `1`; John's answer takes the row away, and the second row slides under it.
    list.still.pointer(POLL, 640, 120);
    list.update([first, second, third], { ...NO_MARKS, sending: new Set([POLL]) });
    list.pass(60_000);
    list.draw();
    expect([list.waiting(SECOND), list.takes(SECOND, CLICK), list.takes(THIRD, CLICK)]).toEqual([false, false, false]);
    // The move an engine makes up after the layout changed is at the point the pointer was at: it is no move.
    list.still.pointer(SECOND, 640, 120);
    list.still.pointer(SECOND, 640, 120);
    expect(list.takes(SECOND, CLICK)).toBe(false);
    // A real move over that row, by a pixel: its buttons take a click, and the row the pointer was not over still takes none.
    list.still.pointer(SECOND, 641, 120);
    expect([list.takes(SECOND, CLICK), list.takes(THIRD, CLICK)]).toEqual([true, false]);
    // A move over what is no row of the list arms none; nor does one over a row that is not drawn.
    list.still.pointer(null, 700, 400);
    list.still.pointer(POLL, 701, 400);
    expect([list.takes(THIRD, CLICK), list.takes(POLL, CLICK)]).toEqual([false, false]);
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
    // The first row comes back: every row moved, and each needs the pointer anew.
    list.update([first, second, third]);
    list.pass(60_000);
    list.draw();
    expect([POLL, SECOND, THIRD].map((id) => list.takes(id, CLICK))).toEqual([false, false, false]);
  });

  // The first place a pointer is seen at is no move from anywhere: it arms nothing by itself.
  it("theFirstSightOfThePointerIsNoMove", () => {
    const list = new List();
    list.update([first, second]);
    list.pass(LIST_SETTLE_MS);
    list.still.pointer(POLL, 640, 120);
    expect(list.takes(POLL, CLICK)).toBe(false);
    list.still.pointer(POLL, 640, 121);
    expect(list.takes(POLL, CLICK)).toBe(true);
  });

  it("thePlacesCountDownTheListAsItIsDrawn", () => {
    const list = new List();
    list.model.update([first, item("clio-menu"), item("notice-stall")], counts, down, { ...NO_MARKS, notSent: { blocking: 1, rest: 0 } });
    list.drawn.update(list.model, false, () => null);
    const screen = (open: string[]) => streamScreen({ view: list.model.view.get(), drawn: list.drawn, local: NO_MARKS, rowCopies: new Map(), openGroups: new Set(open), synced: true,
      lastSyncedMs: T0, nowMs: T0, timeZone: LA });
    // The outbox's row, the poll, the group's row, and the notice of the other run.
    expect(placesOf(screen([]))).toEqual([{ id: POLL, place: 1 }, { id: NOTICE, place: 3 }]);
    // The group open: its row, and then the row inside it.
    expect(placesOf(screen(["unreachable-blocking-clio"]))).toEqual([{ id: POLL, place: 1 }, { id: CLIO_MENU, place: 3 }, { id: NOTICE, place: 4 }]);
    expect(LIST_SETTLE_MS).toBe(500);
  });
});
