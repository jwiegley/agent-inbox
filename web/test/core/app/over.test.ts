// What stands over the app, and what the page says of itself (the design,
// section 8 and 9.3; S11; W5's rulings F2 and F13): the record of the key
// map's sheet and the command palette, one at a time, which closes at a
// purge and under the root's cover and holds what the palette's closing
// owes the page until the page has drawn without it; what the page shows
// now, for the watch of updates; and the holder the page's start makes of
// it, which the root fills. The client's own cases: the native app drew
// both as sheets of SwiftUI, and has no test of either.
import { describe, expect, it } from "vitest";
import { AppOver, ScreenHolder, screenNow, standsAt } from "../../../src/core/app/over";
import type { ScreenNow } from "../../../src/core/app/session";
import { nothingToLose } from "../../../src/core/app/update";
import { Cell } from "../../../src/core/observe";
import { stateFor } from "../../../src/core/side/screens";

// A record over a count of purges a test moves, with what its `onFault` was handed.
function record() {
  const purges = new Cell(0), faults: unknown[] = [];
  const over = new AppOver<string, string>(purges, (error) => void faults.push(error));
  const moves: number[] = [];
  over.changes.subscribe((count) => void moves.push(count));
  return { over, purges, faults, moves, purge: (): void => purges.set(purges.get() + 1) };
}

describe("what stands over the app (section 8; ruling F13)", () => {
  it("nothingStandsUntilASheetIsOpenedAndOneStandsAtATime", () => {
    const { over, moves } = record();
    expect([over.covers(), over.sheet, over.drawn(false)]).toEqual([false, null, null]);
    expect(over.open("keys", "the-button")).toBe(true);
    // It covers from the open itself, drawn yet or not.
    expect([over.covers(), over.sheet]).toEqual([true, "keys"]);
    expect(over.drawn(false)).toEqual({ sheet: "keys", opener: "the-button" });
    // The palette opens in the key map's place, with its own opener, which may be none.
    expect(over.open("palette", null)).toBe(true);
    expect([over.sheet, over.drawn(false)]).toEqual(["palette", { sheet: "palette", opener: null }]);
    expect(moves).toEqual([1, 2]);
  });

  it("shutClosesWhatStandsAndSaysWhetherAnythingDid", () => {
    const { over, moves } = record();
    expect([over.shut(), moves]).toEqual([false, []]);
    over.open("palette", null);
    expect([over.shut(), over.covers(), over.sheet, over.drawn(false)]).toEqual([true, false, null, null]);
    expect([over.shut(), moves]).toEqual([false, [1, 2]]);
  });

  // The session drops Positron text at a purge (C1.6): the palette lists a
  // Positron session's title and its field holds what John typed, so it
  // closes, and the key map with it.
  it("aPurgeClosesWhatStandsAndDropsWhatIsOwed", () => {
    for (const sheet of ["keys", "palette"] as const) {
      const { over, purge, moves } = record();
      over.open(sheet, null);
      purge();
      expect([over.covers(), over.drawn(false), moves], sheet).toEqual([false, null, [1, 2]]);
    }
    const { over, purge } = record();
    over.open("palette", null);
    over.choose("the-entry");
    purge();
    expect(over.due()).toBeNull();
    // A purge with nothing open and nothing owed tells no one.
    const quiet = record();
    quiet.purge();
    expect(quiet.moves).toEqual([]);
  });

  // A sheet is a modal dialog, which the browser draws above the cover of a
  // hidden page: the drawing that covers the root draws none, and lets go of
  // it for good, changing no cell.
  it("underTheRootsCoverTheSheetIsLetGoOfForGood", () => {
    const { over, moves } = record();
    over.open("palette", "opener");
    expect(over.drawn(true)).toBeNull();
    expect([over.covers(), over.drawn(false), moves]).toEqual([false, null, [1]]);
    // What a choice owed goes under the cover too: nothing acts on a page John does not see.
    over.open("palette", null);
    over.choose("the-entry");
    expect(over.drawn(true)).toBeNull();
    expect(over.due()).toBeNull();
  });

  // An entry of the palette is taken once the palette has gone from the
  // page: the record closes the palette and holds what was chosen, and hands
  // it over once.
  it("aChoiceClosesThePaletteAndIsHandedOverOnce", () => {
    const { over, moves } = record();
    over.open("palette", null);
    expect(over.choose("the-entry")).toBe(true);
    expect([over.covers(), over.sheet, moves]).toEqual([false, null, [1, 2]]);
    expect([over.due(), over.due()]).toEqual(["the-entry", null]);
  });

  it("aChoiceIsTakenOnlyWhileThePaletteStands", () => {
    const { over, moves } = record();
    expect([over.choose("early"), over.due()]).toEqual([false, null]);
    over.open("keys", null);
    expect([over.choose("under-the-key-map"), over.due(), over.sheet]).toEqual([false, null, "keys"]);
    over.open("palette", null);
    over.choose("first");
    // The palette has closed: a second choice, as of a hurried double click, is none.
    expect([over.choose("second"), over.due()]).toEqual([false, "first"]);
    expect(moves).toEqual([1, 2, 3]);
  });

  it("onceGoneItOpensNothingOwesNothingAndHearsNoPurge", () => {
    const { over, purge, moves } = record();
    over.open("palette", "opener");
    over.choose("the-entry");
    over.open("keys", null);
    over.gone();
    expect([over.covers(), over.sheet, over.drawn(false), over.due()]).toEqual([false, null, null, null]);
    expect([over.open("palette", null), over.covers()]).toEqual([false, false]);
    purge();
    // The going told no listener, and neither did the purge after it.
    expect(moves).toEqual([1, 2, 3]);
  });

  // A listener of `changes` that throws stops neither an open, a close nor a purge: what it threw goes to `onFault`.
  it("aListenerThatThrowsStopsNothingAndItsErrorIsHandedOn", () => {
    const { over, purge, faults } = record();
    const thrown = new Error("a listener's");
    over.changes.subscribe(() => {
      throw thrown;
    });
    expect([over.open("palette", null), over.covers()]).toEqual([true, true]);
    expect([over.choose("entry"), over.covers()]).toEqual([true, false]);
    over.open("keys", null);
    expect(() => purge()).not.toThrow();
    expect([over.covers(), faults]).toEqual([false, [thrown, thrown, thrown, thrown]]);
    // A record made with no `onFault` goes on all the same.
    const bare = new AppOver<string, string>(new Cell(0));
    bare.changes.subscribe(() => {
      throw thrown;
    });
    expect([bare.open("keys", null), bare.shut()]).toEqual([true, true]);
  });
});

describe("what the page shows now, for the watch of updates (9.3; ruling F2)", () => {
  it("theRouteAndWhetherSomethingStandsOverItsRootAndWhetherASheetIsOpen", () => {
    expect(screenNow({ name: "stream" }, { v: 1 }, false)).toEqual({ route: "stream", overRoot: false, sheetOpen: false });
    expect(screenNow({ name: "stream" }, { v: 1 }, true)).toEqual({ route: "stream", overRoot: false, sheetOpen: true });
    // An item's route is over the stream's root, whatever its entry holds.
    expect(screenNow({ name: "item", tag: "2805c8d5d9dfcc11" }, { v: 1, item_id: "qna:2b3b5c56de32" }, false)).toEqual({ route: "item", overRoot: true, sheetOpen: false });
    expect(screenNow({ name: "item", tag: "2805c8d5d9dfcc11" }, { v: 1 }, false).overRoot).toBe(true);
    // A side screen on top is over the root of whatever route it was pushed at: a pane, a session's detail, a steward's, a topic.
    for (const side of [{ type: "pane", sessionId: "0a1b2c3d-1794000000" }, { type: "session", id: "0a1b2c3d-1794000000" }, { type: "steward", name: "nix-steward" },
      { type: "topic", channel: "nix-config" }] as const) {
      expect(screenNow({ name: "stream" }, stateFor(side), false), side.type).toEqual({ route: "stream", overRoot: true, sheetOpen: false });
      expect(screenNow({ name: "fleet" }, stateFor(side), false).overRoot, side.type).toBe(true);
    }
    for (const name of ["history", "fleet", "health", "settings", "pair"] as const)
      expect(screenNow({ name }, { v: 1 }, false), name).toEqual({ route: name, overRoot: false, sheetOpen: false });
  });

  // 9.3, since John's ruling of 2026-12-03: of what the screen says, an open sheet alone keeps a tab from reloading by
  // itself. The route and what stands over its root keep none: a reload keeps both, and a tab reloads only while he
  // cannot have a pointer on it. Until the ruling only the stream's bare root left a tab nothing to lose.
  it("ofWhatTheScreenSaysOnlyAnOpenSheetKeepsATabFromReloading", () => {
    const rest = { holdRunning: false, composerHasText: false, outboxEmpty: true };
    expect(nothingToLose({ ...screenNow({ name: "stream" }, { v: 1 }, false), ...rest })).toBe(true);
    expect(nothingToLose({ ...screenNow({ name: "stream" }, { v: 1 }, true), ...rest })).toBe(false);
    expect(nothingToLose({ ...screenNow({ name: "stream" }, stateFor({ type: "pane", sessionId: "0a1b2c3d-1794000000" }), false), ...rest })).toBe(true);
    expect(nothingToLose({ ...screenNow({ name: "item", tag: "2805c8d5d9dfcc11" }, { v: 1 }, false), ...rest })).toBe(true);
    expect(nothingToLose({ ...screenNow({ name: "settings" }, { v: 1 }, false), ...rest })).toBe(true);
    expect(nothingToLose({ ...screenNow({ name: "item", tag: "2805c8d5d9dfcc11" }, { v: 1 }, true), ...rest })).toBe(false);
  });

  it("untilTheRootFillsItTheHolderAnswersTheStreamsBareRoot", () => {
    const holder = new ScreenHolder();
    expect(holder.now()).toEqual({ route: "stream", overRoot: false, sheetOpen: false });
    // Each answer is a value of its own: a caller that changed one changed nothing held.
    holder.now().route = "settings";
    expect(holder.now().route).toBe("stream");
  });

  it("theHolderAnswersWhatTheRootSaysAtEachAskingUntilTheRootHasGone", () => {
    const holder = new ScreenHolder();
    let shown: ScreenNow = { route: "item", overRoot: true, sheetOpen: false };
    const emptied = holder.fill(() => shown);
    expect(holder.now()).toEqual({ route: "item", overRoot: true, sheetOpen: false });
    shown = { route: "health", overRoot: false, sheetOpen: true };
    expect(holder.now()).toEqual({ route: "health", overRoot: false, sheetOpen: true });
    emptied();
    expect(holder.now()).toEqual({ route: "stream", overRoot: false, sheetOpen: false });
  });

  // A root drawn anew fills the holder before the one it replaces has gone: the going of the old empties nothing of the new.
  it("aRootThatGoesEmptiesTheHolderOnlyOfItsOwnAnswer", () => {
    const holder = new ScreenHolder();
    const first = holder.fill(() => ({ route: "fleet", overRoot: false, sheetOpen: false }));
    holder.fill(() => ({ route: "history", overRoot: false, sheetOpen: false }));
    first();
    expect(holder.now().route).toBe("history");
  });
});

// What the page stands at, by which a chat or an item that the palette
// asked for is judged once hera has answered (ruling F14): the route's path
// and what stands on top there, so that neither comes over a root or a
// screen John went to meanwhile.
describe("what the page stands at (ruling F14)", () => {
  it("everyRouteAndEveryScreenOnTopReadsApart", () => {
    const side = stateFor({ type: "session", id: "0a1b2c3d-1794000000" });
    const places = [standsAt({ name: "stream" }, { v: 1 }), standsAt({ name: "history" }, { v: 1 }), standsAt({ name: "fleet" }, { v: 1 }), standsAt({ name: "health" }, { v: 1 }),
      standsAt({ name: "settings" }, { v: 1 }), standsAt({ name: "item", tag: "2805c8d5d9dfcc11" }, { v: 1 }), standsAt({ name: "item", tag: "9c2d4e6f8a0b1c3d" }, { v: 1 }),
      standsAt({ name: "stream" }, side), standsAt({ name: "fleet" }, side), standsAt({ name: "fleet" }, stateFor({ type: "steward", name: "nix-steward" })),
      standsAt({ name: "fleet" }, stateFor({ type: "pane", sessionId: "0a1b2c3d-1794000000" }))];
    expect(new Set(places).size).toBe(places.length);
    // The same place reads the same, whatever else its entry holds of the item under it.
    expect(standsAt({ name: "stream" }, { v: 1 })).toBe(standsAt({ name: "stream" }, { v: 1, item_id: "qna:2b3b5c56de32" }));
    expect(standsAt({ name: "stream" }, { v: 1 })).toBe("/stream list");
    expect(standsAt({ name: "fleet" }, side)).toBe("/fleet session:0a1b2c3d-1794000000");
  });
});
