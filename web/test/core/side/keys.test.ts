// Which screen holds the keys, what the Fleet's keys come to, the selection
// of the Fleet's list, and the inspector's rest (S11; section 8). Over C3.7's
// example fleet, whose rows the keys move over are, by host: ares-pipeline
// and nix-steward's session under Needs you, the director's session, the
// steward nix-steward, the topics fleet and nix-config, then the Positron
// session on hera, the one on andoria-08 and the one on clio.
//
// The inspector's two modules have no test file of their own: its rest is
// InspectorRestTests.swift's one case, and what it is offered on and draws is
// the plan's own, both here.
import { describe, expect, it } from "vitest";
import type { KeyAction } from "../../../src/core/app/keyMap";
import { THREE_FROM_EM } from "../../../src/core/app/layout";
import type { Layout } from "../../../src/core/app/layout";
import { headerLines } from "../../../src/core/item/headerLine";
import { INSPECTOR_FROM_EM, INSPECTOR_QUERY, INSPECTOR_REST_MS, INSPECTOR_ROOM, InspectorRest, inspected, inspectorDrawn, inspectorOffered, inspectorShowsPane } from "../../../src/core/side/inspector";
import { FleetSelection, chatArrives, detailTopOf, fleetKeyEffect, fleetSearch, keyHolder } from "../../../src/core/side/keys";
import type { DetailTop, FleetSearch, ListScreen } from "../../../src/core/side/keys";
import { keyRows, makeSections } from "../../../src/core/side/sections";
import type { FleetRowTarget } from "../../../src/core/side/sections";
import type { FleetShown } from "../../../src/core/side/shown";
import { TestClock } from "../../support/clock";
import { IDS, fleetFull } from "../../support/fleetSamples";
import { T0 } from "../../support/keys";
import { readText } from "../../support/node";
import { item } from "../../support/session";

const LA = "America/Los_Angeles";

// The three lists the content column shows, and the seven things on top of the detail, as the Swift's cases walk them.
const LISTS: readonly ListScreen[] = ["stream", "fleet", "history"];
const SESSION: DetailTop = { type: "session", id: IDS.andoria }, STEWARD: DetailTop = { type: "steward", name: "nix-steward" };
const TOPS: readonly DetailTop[] = [{ type: "none" }, { type: "item" }, { type: "chat" }, SESSION, STEWARD, { type: "topic" }, { type: "pane" }];
const LAYOUTS: readonly Layout[] = ["one", "two", "three"];

// The rows of the example fleet that the keys move over, by host, no group open.
function fullRows(): FleetRowTarget[] {
  return keyRows(makeSections(fleetFull()), "host", new Set());
}

// What the screen reads off the page at a press, as the cases that came
// before the fix wave of W4 had it: every row the list draws stands within
// the scroller's box, and the search field has not the focus.
const IN_VIEW = { seen: (): boolean => true, search: null };

describe("FleetTableTests.swift", () => {
  // The plan's lines, then the Swift's walk over every pair of a list and a
  // top, beside a detail and in the one column. The Swift's `shape`, and its
  // `Keys.stack`, have no counterpart: how a screen goes back is the
  // browser's history, whatever the layout.
  it("oneScreenOfTheColumnsHoldsTheKeysByWhatIsOnTopOfTheDetail", () => {
    const session: DetailTop = { type: "session", id: IDS.andoria }, steward: DetailTop = { type: "steward", name: "nix-steward" };
    for (const list of ["stream", "fleet"] as const) {
      expect(keyHolder(list, session, "three")).toEqual({ listHolds: true, target: { type: "session", id: IDS.andoria } });
      expect(keyHolder(list, steward, "two")).toEqual({ listHolds: true, target: { type: "steward", name: "nix-steward" } });
      for (const top of [{ type: "none" }, { type: "topic" }, { type: "pane" }] as DetailTop[]) expect(keyHolder(list, top, "three")).toEqual({ listHolds: true, target: null });
      for (const top of [{ type: "item" }, { type: "chat" }] as DetailTop[]) expect(keyHolder(list, top, "three")).toEqual({ listHolds: false, target: null });
      expect(keyHolder(list, { type: "none" }, "one")).toEqual({ listHolds: true, target: null });
      for (const top of [session, steward, { type: "topic" }, { type: "item" }, { type: "pane" }] as DetailTop[]) expect(keyHolder(list, top, "one")).toEqual({ listHolds: false, target: null });
    }
    expect(keyHolder("history", session, "three")).toEqual({ listHolds: false, target: null });
    // Where the design differs from the Swift (section 8's History row; W5's ruling F8): the history's list is one the keys move over, and
    // holds J, K, Return and O at every width while nothing lies over it. No row of it is a session's, so it has no target.
    for (const layout of ["one", "two", "three"] as const) expect(keyHolder("history", { type: "none" }, layout), layout).toEqual({ listHolds: true, target: null });
    expect([detailTopOf("fleet", null, null), detailTopOf("fleet", { type: "pane", sessionId: IDS.ares }, null), detailTopOf("item", null, "chat"), detailTopOf("item", null, "poll"),
            detailTopOf("item", { type: "session", id: IDS.ares }, "poll")])
      .toEqual([{ type: "none" }, { type: "pane" }, { type: "chat" }, { type: "item" }, { type: "session", id: IDS.ares }]);

    for (const list of LISTS) {
      for (const top of TOPS) {
        const said = list + " " + top.type;
        // One column is a stack: the list in front holds the keys, and any screen over it its own.
        expect(keyHolder(list, top, "one"), said).toEqual({ listHolds: top.type === "none", target: null });
        for (const layout of ["two", "three"] as const) {
          const wide = keyHolder(list, top, layout);
          if (list === "history") expect(wide, said).toEqual({ listHolds: top.type === "none", target: null });
          else if (top.type === "item" || top.type === "chat") expect(wide, said).toEqual({ listHolds: false, target: null });
          else if (top.type === "session") expect(wide, said).toEqual({ listHolds: true, target: { type: "session", id: IDS.andoria } });
          else if (top.type === "steward") expect(wide, said).toEqual({ listHolds: true, target: { type: "steward", name: "nix-steward" } });
          else expect(wide, said).toEqual({ listHolds: true, target: null });
        }
      }
    }
    // The stream beside a session's detail, and a chat pushed over it: one holder.
    expect([keyHolder("stream", session, "three").listHolds, keyHolder("stream", { type: "chat" }, "three").listHolds]).toEqual([true, false]);
  });

  it("aChatAskedFromTheListArrivesOnlyBesideWhatWasShownWhenItWasAsked", () => {
    expect(chatArrives("session-a", "session-a")).toBe(true);
    expect(chatArrives(null, null)).toBe(true);
    expect(chatArrives("session-a", "session-b")).toBe(false);
    expect([chatArrives("session-a", null), chatArrives(null, "session-b")]).toEqual([false, false]);
  });
});

describe("DetailColumnTests.swift", () => {
  // The plan's lines, on the Fleet's one selected row, then the Swift's, whose
  // selection is a set of the stream's rows: each of its five lines as it
  // reads for one row. A row that left the list stays selected only while the
  // detail still shows it.
  it("theSelectionKeepsTheRowTheDetailStillShows", () => {
    const selection = new FleetSelection(), rows = keyRows(makeSections(fleetFull()), "host", new Set());
    selection.select({ type: "session", id: IDS.andoria });
    selection.follow(rows, null, true);
    expect(selection.selected.get()).toEqual({ type: "session", id: IDS.andoria });
    selection.follow([], { type: "session", id: IDS.andoria }, true);                               // a search hid its row, and its detail is still shown
    expect(selection.selected.get()).toEqual({ type: "session", id: IDS.andoria });
    selection.follow([], { type: "fleet" }, true);
    expect(selection.selected.get()).toBeNull();

    const a: FleetRowTarget = { type: "session", id: IDS.ares }, b: FleetRowTarget = { type: "session", id: IDS.clio }, n1: FleetRowTarget = { type: "steward", name: "nix-steward" };
    const after = (selected: FleetRowTarget | null, among: readonly FleetRowTarget[], shown: FleetShown | null): FleetRowTarget | null => {
      const one = new FleetSelection();
      one.select(selected);
      one.follow(among, shown, true);
      return one.selected.get();
    };
    expect(after(a, [n1, b], a)).toEqual(a);                // its row left, and the detail still shows it
    expect(after(a, [n1, b], null)).toBeNull();             // on a phone, and with no detail shown, only the rows drawn stay
    expect(after(a, [a, n1], a)).toEqual(a);
    expect(after(n1, [b], a)).toBeNull();                   // the detail shows another row's
    expect(after(null, [a], a)).toBeNull();                 // nothing selected stays nothing, whatever is shown
  });
});

// X8 of W4's fix wave (m7's last sentence): a purge empties the fleet's
// model, and the list then draws no row until the next read lands. The
// selection is John's own and no served text: it is let go only against a
// snapshot that is held, so that a purge between a row's opening and the way
// back, a tab switch on the phone, does not cost him the selected row.
describe("the fix wave of W4: the selection through a purge (X8)", () => {
  it("theSelectionIsKeptWhileNoSnapshotIsHeld", () => {
    const rows = fullRows(), andoria: FleetRowTarget = { type: "session", id: IDS.andoria };
    for (const detail of [null, { type: "fleet" }, { type: "session", id: IDS.ares }] as (FleetShown | null)[]) {
      const selection = new FleetSelection(), told: (FleetRowTarget | null)[] = [];
      selection.select(andoria);
      selection.selected.subscribe((target) => void told.push(target));
      // No snapshot is held: no row is drawn, and nothing is let go, at any drawing.
      selection.follow([], detail, false);
      selection.follow([], detail, false);
      expect([selection.selected.get(), told], JSON.stringify(detail)).toEqual([andoria, []]);
      // The read lands and the row is drawn again: kept.
      selection.follow(rows, detail, true);
      expect(selection.selected.get(), JSON.stringify(detail)).toEqual(andoria);
      // With a snapshot held, a row that has gone is let go as before.
      selection.follow(rows.filter((row) => row.type !== "session"), detail, true);
      expect([selection.selected.get(), told], JSON.stringify(detail)).toEqual([null, [null]]);
    }
    // A row that left the fleet while the page was hidden is let go by the first snapshot held after it.
    const gone = new FleetSelection();
    gone.select({ type: "session", id: "ffffffff-1794000000" });
    gone.follow([], null, false);
    expect(gone.selected.get()).not.toBeNull();
    gone.follow(rows, null, true);
    expect(gone.selected.get()).toBeNull();
  });
});

describe("InspectorRestTests.swift", () => {
  // The plan's lines, then the Swift's: how long each wait was asked for, a
  // selection that moves on from the one rested on, and no selection.
  it("aSelectionPassingOverASessionAsksForNothing", async () => {
    const rest = new InspectorRest(), clock = new TestClock();
    const first = new AbortController(); void rest.rest(IDS.ares, clock.sleep, first.signal);
    await clock.advance(999);
    expect([rest.rested.get(), rest.detailed(IDS.ares)]).toEqual([null, null]);
    first.abort(); const second = new AbortController(); void rest.rest(IDS.andoria, clock.sleep, second.signal);   // the selection moved on
    await clock.advance(1_000);
    expect([rest.rested.get(), rest.detailed(IDS.andoria), rest.detailed(IDS.ares)]).toEqual([IDS.andoria, IDS.andoria, null]);
    await rest.rest(IDS.andoria, clock.sleep, second.signal);                                 // already rested on: nothing to wait for
    expect(clock.pending).toBe(0);
    void rest.rest(null, clock.sleep, second.signal);
    expect(rest.rested.get()).toBeNull();

    const a = IDS.ares, b = IDS.andoria, c = IDS.clio, again = new InspectorRest(), asked: number[] = [];
    const sleep = (ms: number, signal: AbortSignal): Promise<void> => {
      asked.push(ms);
      return clock.sleep(ms, signal);
    };
    expect([INSPECTOR_REST_MS, again.rested.get(), again.detailed(a)]).toEqual([1_000, null, null]);
    // The selection comes to a, and moves on to b within the second: a's wait is aborted.
    const onA = new AbortController(), restedOnA = again.rest(a, sleep, onA.signal);
    await clock.advance(500);
    expect(again.detailed(a)).toBeNull();
    onA.abort(); await restedOnA;
    expect([again.rested.get(), again.detailed(a), clock.pending]).toEqual([null, null, 0]);
    // It rests on b for the second.
    const onB = new AbortController(), restedOnB = again.rest(b, sleep, onB.signal);
    await clock.advance(999);
    expect(again.detailed(b)).toBeNull();
    await clock.advance(1); await restedOnB;
    expect([again.rested.get(), again.detailed(b), again.detailed(a)]).toEqual([b, b, null]);
    expect(asked).toEqual([1_000, 1_000]);
    // Another item of the same session waits for nothing more.
    await again.rest(b, sleep, onB.signal);
    expect([again.rested.get(), asked.length]).toEqual([b, 2]);
    // The selection moves on to c: b is let go at once, before c's second is over.
    const onC = new AbortController(), restedOnC = again.rest(c, sleep, onC.signal);
    expect([again.rested.get(), again.detailed(b), again.detailed(c)]).toEqual([null, null, null]);
    onC.abort(); await restedOnC;
    // An item no session asks, and no selection, rest on nothing and wait for nothing.
    await again.rest(null, sleep, onC.signal);
    expect([again.rested.get(), again.detailed(null), asked.length, clock.pending]).toEqual([null, null, 3, 0]);
  });
});

describe("the plan's own cases", () => {
  it("theFleetsKeysActOnTheListAndOnWhatTheDetailShows", () => {
    const rows = keyRows(makeSections(fleetFull()), "host", new Set());
    const effect = (type: KeyAction["type"], top: DetailTop, selected: FleetRowTarget | null, pushed = false, layout: Layout = "three") =>
      fleetKeyEffect({ type } as KeyAction, { holder: keyHolder("fleet", top, layout), top, rows, selected, pushed, ...IN_VIEW });
    expect(effect("next", { type: "none" }, null)).toEqual({ type: "select", target: rows[0] });
    expect(effect("next", { type: "none" }, rows[0]!)).toEqual({ type: "select", target: rows[1] });
    expect(effect("previous", { type: "none" }, rows[0]!)).toBeNull();
    expect(effect("open", { type: "none" }, null)).toEqual({ type: "select", target: rows[0] });
    expect(effect("open", { type: "none" }, rows[3]!)).toEqual({ type: "open", target: { type: "steward", name: "nix-steward" } });
    expect(effect("pane", { type: "none" }, { type: "session", id: IDS.andoria })).toEqual({ type: "pane", of: { type: "session", id: IDS.andoria } });
    expect(effect("chat", { type: "steward", name: "nix-steward" }, { type: "session", id: IDS.andoria })).toEqual({ type: "chat", of: { type: "steward", name: "nix-steward" } });
    expect(effect("chat", { type: "none" }, { type: "topic", channel: "fleet" })).toBeNull();
    expect(effect("pane", { type: "session", id: IDS.ares }, null, true, "one")).toEqual({ type: "pane", of: { type: "session", id: IDS.ares } });   // on a phone the detail in front holds its own
    expect(effect("next", { type: "session", id: IDS.ares }, null, true, "one")).toBeNull();
    expect([effect("escape", { type: "session", id: IDS.ares }, null, true), effect("escape", { type: "none" }, null, false)]).toEqual([{ type: "back" }, null]);
    expect([effect("undo", { type: "none" }, null), effect("inspector", { type: "none" }, null), effect("choose", { type: "none" }, rows[0]!)]).toEqual([{ type: "undo" }, { type: "inspector" }, null]);
  });

  // J, K, Return and O are the list's, and only while it holds the keys:
  // under an item or a chat, beside the history, and under any screen in the
  // one column they come to nothing here.
  it("theListsKeysMoveNothingWhileTheListDoesNotHoldThem", () => {
    const rows = fullRows();
    for (const list of LISTS) {
      for (const top of TOPS) {
        for (const layout of LAYOUTS) {
          const holder = keyHolder(list, top, layout);
          for (const type of ["next", "previous", "open"] as const) {
            const got = fleetKeyEffect({ type }, { holder, top, rows, selected: rows[1]!, pushed: false, ...IN_VIEW });
            if (holder.listHolds) expect(got, [list, top.type, layout, type].join(" ")).not.toBeNull();
            else expect(got, [list, top.type, layout, type].join(" ")).toBeNull();
          }
        }
      }
    }
    const held = keyHolder("fleet", { type: "none" }, "three");
    const at = (type: "next" | "previous" | "open", selected: FleetRowTarget | null, among: readonly FleetRowTarget[] = rows) =>
      fleetKeyEffect({ type }, { holder: held, top: { type: "none" }, rows: among, selected, pushed: false, ...IN_VIEW });
    expect(at("previous", rows[1]!)).toEqual({ type: "select", target: rows[0] });
    expect(at("next", rows.at(-1)!)).toBeNull();                                               // past the last row
    // A selected row the list no longer draws: each key goes to the first row, and Return opens nothing unseen.
    const gone: FleetRowTarget = { type: "session", id: "ffffffff-1794000000" };
    for (const type of ["next", "previous", "open"] as const) expect(at(type, gone), type).toEqual({ type: "select", target: rows[0] });
    // With no row drawn there is nothing to select and nothing to open.
    for (const type of ["next", "previous", "open"] as const) expect([at(type, null, []), at(type, rows[0]!, [])], type).toEqual([null, null]);
    // Return opens a topic's row as it opens any other.
    expect(at("open", { type: "topic", channel: "fleet" })).toEqual({ type: "open", target: { type: "topic", channel: "fleet" } });
  });

  // C and P go to what John reads: the session or the steward on top, whoever
  // holds the keys; and with neither there, to the selected session's row,
  // only while the list holds them.
  it("cAndPGoToTheDetailOnTopElseToTheSelectedSessionsRowWhileTheListHoldsTheKeys", () => {
    const rows = fullRows(), andoria: FleetRowTarget = { type: "session", id: IDS.andoria };
    const of = (type: "chat" | "pane", list: ListScreen, top: DetailTop, layout: Layout, selected: FleetRowTarget | null) =>
      fleetKeyEffect({ type }, { holder: keyHolder(list, top, layout), top, rows, selected, pushed: top.type !== "none", ...IN_VIEW });
    for (const type of ["chat", "pane"] as const) {
      // The detail on top, whatever row is selected, in every layout and beside every list.
      for (const list of LISTS) {
        for (const layout of LAYOUTS) {
          for (const selected of [null, andoria, { type: "topic", channel: "fleet" }] as (FleetRowTarget | null)[]) {
            expect(of(type, list, SESSION, layout, selected), list + " " + layout).toEqual({ type, of: { type: "session", id: IDS.andoria } });
            expect(of(type, list, STEWARD, layout, selected), list + " " + layout).toEqual({ type, of: { type: "steward", name: "nix-steward" } });
          }
        }
      }
      // With neither on top, the selected session's row beside a detail, and in the one column with nothing over the list.
      for (const top of [{ type: "none" }, { type: "topic" }, { type: "pane" }] as DetailTop[]) {
        expect(of(type, "fleet", top, "three", andoria), top.type).toEqual({ type, of: { type: "session", id: IDS.andoria } });
        expect(of(type, "fleet", top, "two", { type: "session", id: IDS.director }), top.type).toEqual({ type, of: { type: "session", id: IDS.director } });
        expect(of(type, "fleet", top, "three", { type: "steward", name: "nix-steward" }), top.type).toBeNull();
        expect(of(type, "fleet", top, "three", { type: "session", id: "ffffffff-1794000000" }), top.type).toBeNull();
        expect(of(type, "fleet", top, "three", null), top.type).toBeNull();
      }
      expect(of(type, "fleet", { type: "none" }, "one", andoria)).toEqual({ type, of: { type: "session", id: IDS.andoria } });
      // Where the list does not hold the keys the selected row is not what John reads: a topic or a pane in front on a phone, an item or a chat, a screen over the history.
      for (const top of [{ type: "topic" }, { type: "pane" }, { type: "item" }] as DetailTop[]) expect(of(type, "fleet", top, "one", andoria), top.type).toBeNull();
      for (const top of [{ type: "item" }, { type: "chat" }] as DetailTop[]) expect(of(type, "fleet", top, "three", andoria), top.type).toBeNull();
      // Over the history a topic or a pane holds its own keys, as in the one column: no row of the Fleet's is what John reads there.
      for (const top of [{ type: "topic" }, { type: "pane" }] as DetailTop[]) expect(of(type, "history", top, "three", andoria), top.type).toBeNull();
    }
  });

  // FleetTableTests.swift's escapeIsBackFromADetailWhileSomethingLiesUnderItInAStack,
  // changed by the browser's one history: Escape is Back wherever the entry
  // on top was pushed, whoever holds the keys and at any width, and nothing
  // where it was not. The native narrow window's exception (runbook row D43)
  // has no web form.
  it("escapeIsBackWhereverTheEntryOnTopWasPushed", () => {
    const rows = fullRows();
    for (const list of LISTS) {
      for (const top of TOPS) {
        for (const layout of LAYOUTS) {
          const p = { holder: keyHolder(list, top, layout), top, rows, selected: rows[0]!, ...IN_VIEW };
          expect(fleetKeyEffect({ type: "escape" }, { ...p, pushed: true }), [list, top.type, layout].join(" ")).toEqual({ type: "back" });
          expect(fleetKeyEffect({ type: "escape" }, { ...p, pushed: false }), [list, top.type, layout].join(" ")).toBeNull();
        }
      }
    }
  });

  // Undo and the inspector's key are themselves wherever they are pressed;
  // no key of an item's answers or of its screen comes to anything here.
  it("undoAndTheInspectorsKeyAreThemselvesAndNoAnsweringKeyComesToAnything", () => {
    const rows = fullRows();
    const others: KeyAction[] = [{ type: "choose", index: 0 }, { type: "yes" }, { type: "no" }, { type: "confirm" }, { type: "reply" }, { type: "markReadOrDone" },
      { type: "pageDown" }, { type: "pageUp" }, { type: "send" }, { type: "sendAndNext" }];
    for (const list of LISTS) {
      for (const top of TOPS) {
        for (const layout of LAYOUTS) {
          const p = { holder: keyHolder(list, top, layout), top, rows, selected: rows[0]!, pushed: true, ...IN_VIEW };
          expect([fleetKeyEffect({ type: "undo" }, p), fleetKeyEffect({ type: "inspector" }, p)]).toEqual([{ type: "undo" }, { type: "inspector" }]);
          for (const action of others) expect(fleetKeyEffect(action, p), action.type).toBeNull();
        }
      }
    }
  });

  it("aSideScreenOnTopDecidesWhatIsOnTopAndElseTheRoute", () => {
    // A side screen decides on every route, over an item and over a chat alike.
    for (const route of ["stream", "item", "fleet", "history"] as const) {
      for (const kind of [null, "poll", "chat"]) {
        expect(detailTopOf(route, { type: "session", id: IDS.ares }, kind)).toEqual({ type: "session", id: IDS.ares });
        expect(detailTopOf(route, { type: "steward", name: "nix-steward" }, kind)).toEqual({ type: "steward", name: "nix-steward" });
        expect(detailTopOf(route, { type: "topic", channel: "fleet" }, kind)).toEqual({ type: "topic" });
        expect(detailTopOf(route, { type: "pane", sessionId: IDS.ares }, kind)).toEqual({ type: "pane" });
      }
    }
    // With none, an item's route shows an item, a chat's item a chat; an item the page has not read yet is an item.
    expect([detailTopOf("item", null, "chat"), detailTopOf("item", null, "notice"), detailTopOf("item", null, null)]).toEqual([{ type: "chat" }, { type: "item" }, { type: "item" }]);
    // Every other route has nothing on top of the detail, whatever kind is handed in beside it.
    for (const route of ["stream", "history", "fleet", "health", "settings", "pair"] as const) {
      expect([detailTopOf(route, null, null), detailTopOf(route, null, "chat")], route).toEqual([{ type: "none" }, { type: "none" }]);
    }
  });

  it("theSelectionTellsItsListenersOnlyWhenTheRowSelectedChanges", () => {
    const selection = new FleetSelection(), rows = fullRows(), told: (FleetRowTarget | null)[] = [];
    expect(selection.selected.get()).toBeNull();
    selection.selected.subscribe((target) => void told.push(target));
    selection.select({ type: "session", id: IDS.andoria });
    selection.select({ type: "session", id: IDS.andoria });                                     // the same row, in another object
    selection.follow(rows, null, true);
    selection.follow([], { type: "session", id: IDS.andoria }, true);
    expect(told).toEqual([{ type: "session", id: IDS.andoria }]);
    selection.select({ type: "topic", channel: "fleet" });
    selection.follow([], { type: "topic", channel: "fleet" }, true);                                  // a topic's screen still shows its row's
    selection.follow([], { type: "topic", channel: "nix-config" }, true);
    selection.select(null);
    expect(told).toEqual([{ type: "session", id: IDS.andoria }, { type: "topic", channel: "fleet" }, null]);
    // A session's row is not the steward's of the same letters, nor a session's detail a row's of another kind.
    selection.select({ type: "steward", name: "nix-steward" });
    selection.follow([], { type: "topic", channel: "nix-steward" }, true);
    expect(selection.selected.get()).toBeNull();
  });

  it("theInspectorIsAWideWindowsAndDrawsNoSecondPane", () => {
    expect([inspectorOffered("three", "stream", true), inspectorOffered("three", "item", true), inspectorOffered("three", "fleet", true), inspectorOffered("two", "item", true),
      inspectorOffered("one", "stream", true)]).toEqual([true, true, false, false, false]);
    expect(inspectorShowsPane(IDS.ares, null)).toBe(true);
    expect(inspectorShowsPane(IDS.ares, { type: "pane", sessionId: IDS.ares })).toBe(false);  // hera reads the session once every 2 s, not twice
    expect(inspectorShowsPane(IDS.ares, { type: "pane", sessionId: IDS.andoria })).toBe(true);
    expect(inspectorShowsPane(null, null)).toBe(false);
  });

  it("theInspectorIsOfferedOnNoOtherRouteAndItsPaneIsDrawnBesideEveryOtherScreen", () => {
    for (const route of ["history", "fleet", "health", "settings", "pair"] as const) {
      for (const layout of LAYOUTS) expect([inspectorOffered(layout, route, true), inspectorOffered(layout, route, false)], route + " " + layout).toEqual([false, false]);
    }
    for (const route of ["stream", "item"] as const)
      expect([inspectorOffered("one", route, true), inspectorOffered("two", route, true), inspectorOffered("three", route, true)], route).toEqual([false, false, true]);
    // Only the pane of the very session inspected is a second read of it: its detail, a steward's and a topic are none.
    expect([inspectorShowsPane(IDS.ares, { type: "session", id: IDS.ares }), inspectorShowsPane(IDS.ares, { type: "steward", name: "nix-steward" }),
            inspectorShowsPane(IDS.ares, { type: "topic", channel: "fleet" })]).toEqual([true, true, true]);
    expect(inspectorShowsPane(null, { type: "pane", sessionId: IDS.ares })).toBe(false);
  });

  // The inspector is drawn while its switch is on and it is offered where
  // the page stands (section 8): a switch left on is no fourth pane in a
  // narrower window or on another route, and comes back with the wide stream.
  it("theInspectorIsDrawnWhileItsSwitchIsOnWhereItIsOffered", () => {
    for (const layout of LAYOUTS) {
      for (const route of ["stream", "item", "fleet", "history", "health", "settings", "pair"] as const) {
        for (const fits of [true, false]) {
          expect(inspectorDrawn(false, layout, route, fits), route + " " + layout).toBe(false);
          expect(inspectorDrawn(true, layout, route, fits), route + " " + layout).toBe(inspectorOffered(layout, route, fits));
        }
      }
    }
    expect([inspectorDrawn(true, "three", "stream", true), inspectorDrawn(true, "three", "item", true), inspectorDrawn(true, "two", "item", true),
      inspectorDrawn(true, "three", "fleet", true)]).toEqual([true, true, false, false]);
    // A switch left on in a window that has not the room draws no fourth pane, and the inspector comes back with the width.
    expect([inspectorDrawn(true, "three", "stream", false), inspectorDrawn(true, "three", "item", false), inspectorDrawn(true, "three", "stream", true)]).toEqual([false, false, true]);
  });

  // P3 of W4's fix wave (with m18): the inspector is offered only where the
  // detail keeps its floor beside it, 28rem (plan Task 23). With the sheet's
  // widths, the sidebar's 13.75rem, the list's clamp(20rem, 32vw, 26rem) and
  // the inspector's 22rem, that is a window from 89.75 em wide: 1,436 CSS
  // pixels at 16 an em, as the layout's own 700 and 1,100 are counted. Since
  // the Agenda look's stage 3 the page asks the browser that one width as a
  // media query, in em, where it asks the layout's two, and counts no pixel.
  it("theInspectorFitsOnlyWhereTheDetailKeepsItsFloor", () => {
    const R = INSPECTOR_ROOM;
    expect(R).toEqual({ sideRem: 13.75, listLeastRem: 20, listVw: 32, listMostRem: 26, inspectorRem: 22, detailFloorRem: 28 });
    expect([INSPECTOR_FROM_EM, INSPECTOR_FROM_EM * 16, INSPECTOR_QUERY]).toEqual([89.75, 1_436, "(min-width: 89.75em)"]);
    // The room, written out, with the list as wide as its clamp makes it in a window `em` wide: what is left to the detail, in em.
    const detail = (em: number): number => em - R.sideRem - Math.min(Math.max(R.listLeastRem, em * R.listVw / 100), R.listMostRem) - R.inspectorRem;
    // At the least width the list has reached its greatest, and the detail keeps exactly its floor.
    expect(INSPECTOR_FROM_EM * R.listVw / 100).toBeGreaterThan(R.listMostRem);
    expect(detail(INSPECTOR_FROM_EM)).toBe(R.detailFloorRem);
    // Every width under it leaves the detail less than its floor and every one from it leaves the floor or more: there is one threshold, and the list's clamp makes no second, so one query asks it.
    for (let px = 0; px <= 2_600; px += 1) expect(detail(px / 16) >= R.detailFloorRem, String(px)).toBe(px / 16 >= INSPECTOR_FROM_EM);
    // In the window where the layout first has three columns the detail would keep 11 em, 176 px, beside it: the fault the floor is there for.
    expect(detail(THREE_FROM_EM) * 16).toBe(176);
  });

  // The end-to-end desktop projects run in a window 1,440 CSS pixels wide
  // (playwright.config.ts), 4 px over the floor's 1,436: their inspector's
  // case finds the toggle and the fourth pane there. A change of a token, or
  // of a number of the room, that takes the offer from that window goes red
  // here by name, before a browser is started.
  it("theDesktopProjectsWindowIsOfferedTheInspector", () => {
    const desktop = /const desktop = \{ viewport: \{ width: (\d+), height: \d+ \}/.exec(readText("playwright.config.ts"));
    expect(desktop?.[1]).toBe("1440");
    const width = Number(desktop?.[1]);
    // At 16 CSS pixels an em, which a browser of the projects starts from, that window has the room, and is of three columns.
    const fits = (px: number): boolean => px / 16 >= INSPECTOR_FROM_EM;
    expect([fits(width), width / 16 >= THREE_FROM_EM, inspectorOffered("three", "stream", fits(width)), inspectorOffered("three", "item", fits(width))]).toEqual([true, true, true, true]);
    const R = INSPECTOR_ROOM;
    expect(width - (R.sideRem + R.listMostRem + R.inspectorRem) * 16).toBe(452);
    // The clause the browser case adds: a window one pixel under the floor's is three columns still, and is offered none.
    expect([1_435 / 16 >= THREE_FROM_EM, inspectorOffered("three", "stream", fits(1_435)), inspectorOffered("two", "stream", fits(900))]).toEqual([true, false, false]);
  });

  it("theOfferTakesTheLayoutTheRouteAndTheFit", () => {
    for (const route of ["stream", "item"] as const) {
      expect(inspectorOffered("three", route, true), route).toBe(true);
      // Each one missing: a narrower layout, a window without the room, another route.
      expect([inspectorOffered("two", route, true), inspectorOffered("one", route, true), inspectorOffered("three", route, false), inspectorOffered("two", route, false)], route)
        .toEqual([false, false, false, false]);
    }
    for (const route of ["fleet", "history", "health", "settings", "pair"] as const) expect(inspectorOffered("three", route, true), route).toBe(false);
  });

  // What the inspector reads off the item at once, before any rest (S11): the
  // session that asks it, whose detail and pane it then shows, by the item's
  // own rule for its pane; and its status line, as its own screen's header
  // words it at that moment.
  it("theInspectedItemsSessionAndItsStatusLineAreReadOffTheItemAtOnce", () => {
    const poll = item("c17-poll"), steward = item("c17-steward"), notice = item("fleet-notice-stall");
    expect(inspected(poll, T0, LA)).toEqual({ sessionId: IDS.ares, statusLine: "Waiting at a menu for 11 min \u00B7 Claude \u00B7 my-sessions" });
    expect(inspected(poll, T0 + 60_000, LA).statusLine).toBe("Waiting at a menu for 12 min \u00B7 Claude \u00B7 my-sessions");
    expect(inspected(steward, T0, LA)).toEqual({ sessionId: IDS.steward, statusLine: "Q nix-4 \u00B7 blocks 2 items" });
    for (const one of [poll, steward, notice]) expect(inspected(one, T0, LA).statusLine, one.id).toBe(headerLines(one, T0, LA).status);
    // An item no session asks, as a notice of the gateway's own, has its status line and no session.
    expect(inspected({ ...notice, asker: { ...notice.asker, session_id: null } }, T0, LA)).toEqual({ sessionId: null, statusLine: "since 14:10" });
    // A source with no status line has none, and no empty one; and with nothing selected there is nothing of either.
    expect(inspected({ ...poll, source: "pane" }, T0, LA)).toEqual({ sessionId: IDS.ares, statusLine: null });
    expect(headerLines({ ...poll, source: "pane" }, T0, LA).status).toBe("");
    expect(inspected(null, T0, LA)).toEqual({ sessionId: null, statusLine: null });
  });

  // A wait that fails by anything but its abort rests on nothing either, and rejects nothing.
  it("aWaitThatFailsRestsOnNothing", async () => {
    const rest = new InspectorRest(), signal = new AbortController().signal;
    await rest.rest(IDS.ares, () => Promise.reject(new Error("no timer")), signal);
    expect([rest.rested.get(), rest.detailed(IDS.ares)]).toEqual([null, null]);
    // A wait that ends after its signal aborted, as a sleep that does not listen to it would, rests on nothing.
    const late = new AbortController();
    await rest.rest(IDS.ares, () => { late.abort(); return Promise.resolve(); }, late.signal);
    expect(rest.rested.get()).toBeNull();
  });
});

// X7 of W4's fix wave (S10; Q4 of W2's screens, for the Fleet): C, P and O
// from the LIST act only on a selected row that stands within the scroller's
// box, which the screen reads off the page at the press (`seen`). On a row
// John cannot see, the key first comes to `select`, whose hand gives the row
// the focus and brings it into view: nothing is asked of hera and nothing is
// pushed by that press, and the next one acts. Where a detail gives the
// target, the keys act on what John reads there, whatever the row's place.
describe("the fix wave of W4: C, P and O act on a row John sees (X7)", () => {
  const andoria: FleetRowTarget = { type: "session", id: IDS.andoria }, steward: FleetRowTarget = { type: "steward", name: "nix-steward" };
  const topic: FleetRowTarget = { type: "topic", channel: "fleet" };
  // What a key comes to with `selected` selected, each row in view or not as `inView` says; `asked` notes the rows the screen was asked of.
  function at(type: "chat" | "pane" | "open", top: DetailTop, layout: Layout, selected: FleetRowTarget | null, inView: boolean, asked: FleetRowTarget[] = []) {
    return fleetKeyEffect({ type }, { holder: keyHolder("fleet", top, layout), top, rows: fullRows(), selected, pushed: top.type !== "none", search: null, seen: (target) => {
      asked.push(target);
      return inView;
    } });
  }

  it("cOnTheListAsksNothingOfARowOutOfView", () => {
    for (const layout of LAYOUTS) {
      const asked: FleetRowTarget[] = [];
      expect(at("chat", { type: "none" }, layout, andoria, false, asked), layout).toEqual({ type: "select", target: andoria });
      expect(at("chat", { type: "none" }, layout, andoria, true, asked), layout).toEqual({ type: "chat", of: { type: "session", id: IDS.andoria } });
      // The row asked of is the selected one, each time.
      expect(asked, layout).toEqual([andoria, andoria]);
    }
    // The director's session's row is a session's: the same.
    expect(at("chat", { type: "none" }, "three", { type: "session", id: IDS.director }, false)).toEqual({ type: "select", target: { type: "session", id: IDS.director } });
    // A row with nobody to chat with from the list, a steward's or a topic's, one the list no longer draws, and none: nothing, seen or not, and nothing to bring into view.
    for (const inView of [true, false]) {
      const asked: FleetRowTarget[] = [];
      for (const selected of [steward, topic, { type: "session", id: "ffffffff-1794000000" }, null] as (FleetRowTarget | null)[])
        expect(at("chat", { type: "none" }, "three", selected, inView, asked), JSON.stringify(selected)).toBeNull();
      expect(asked).toEqual([]);
    }
  });

  it("pAndOLikewise", () => {
    for (const layout of LAYOUTS) {
      expect([at("pane", { type: "none" }, layout, andoria, false), at("pane", { type: "none" }, layout, andoria, true)], layout)
        .toEqual([{ type: "select", target: andoria }, { type: "pane", of: { type: "session", id: IDS.andoria } }]);
      // Return and O open the selected row, a session's, a steward's or a topic's, only where John sees it.
      for (const row of [andoria, steward, topic]) {
        const asked: FleetRowTarget[] = [];
        expect([at("open", { type: "none" }, layout, row, false, asked), at("open", { type: "none" }, layout, row, true, asked), asked], layout + " " + row.type)
          .toEqual([{ type: "select", target: row }, { type: "open", target: row }, [row, row]]);
      }
    }
    // With none selected, or one the list no longer draws, O selects the first row as before, and the page is asked nothing of it.
    const asked: FleetRowTarget[] = [];
    for (const selected of [null, { type: "session", id: "ffffffff-1794000000" }] as (FleetRowTarget | null)[])
      expect(at("open", { type: "none" }, "three", selected, true, asked)).toEqual({ type: "select", target: fullRows()[0] });
    expect(asked).toEqual([]);
    // Beside a detail the list still holds O: the row is opened only where it is seen, whatever the detail shows.
    expect([at("open", SESSION, "three", topic, false), at("open", SESSION, "three", topic, true)]).toEqual([{ type: "select", target: topic }, { type: "open", target: topic }]);
    // J and K move the selection whatever is seen: they are how John comes to a row.
    for (const type of ["next", "previous"] as const) {
      const moved = fleetKeyEffect({ type }, { holder: keyHolder("fleet", { type: "none" }, "three"), top: { type: "none" }, rows: fullRows(), selected: fullRows()[1]!, pushed: false,
        seen: () => false, search: null });
      expect(moved?.type, type).toBe("select");
    }
  });

  it("cBesideADetailActsOnTheDetailWhateverTheRowsPlace", () => {
    for (const type of ["chat", "pane"] as const) {
      const asked: FleetRowTarget[] = [];
      // Beside the list from 700, where the list holds the keys and the detail is the target; and in the one column, where the detail in front holds its own.
      for (const layout of LAYOUTS) {
        for (const selected of [null, andoria, { type: "session", id: IDS.ares }, topic] as (FleetRowTarget | null)[]) {
          expect(at(type, SESSION, layout, selected, false, asked), layout).toEqual({ type, of: { type: "session", id: IDS.andoria } });
          expect(at(type, STEWARD, layout, selected, false, asked), layout).toEqual({ type, of: { type: "steward", name: "nix-steward" } });
        }
      }
      // The page is asked of no row: what John reads is the detail.
      expect(asked, type).toEqual([]);
    }
  });

  it("cBesideAPaneActsOnTheSelectedRowOnlyInView", () => {
    for (const type of ["chat", "pane"] as const) {
      for (const top of [{ type: "pane" }, { type: "topic" }] as DetailTop[]) {
        for (const layout of ["two", "three"] as const) {
          expect([at(type, top, layout, andoria, false), at(type, top, layout, andoria, true)], [type, top.type, layout].join(" "))
            .toEqual([{ type: "select", target: andoria }, { type, of: { type: "session", id: IDS.andoria } }]);
          expect([at(type, top, layout, steward, false), at(type, top, layout, null, false)], [type, top.type, layout].join(" ")).toEqual([null, null]);
        }
        // In the one column the pane or the topic in front holds the keys, and the list's selected row is not what John reads: nothing, and no row is selected under it.
        const asked: FleetRowTarget[] = [];
        expect([at(type, top, "one", andoria, false, asked), at(type, top, "one", andoria, true, asked), asked], type + " " + top.type).toEqual([null, null, []]);
      }
    }
  });
});

// X9 of W4's fix wave (m10, m21, m30): Escape in the Fleet's search field is
// the field's. A focused field lets Escape through the key map, and on the
// Fleet's route the list's taker answered it with Back wherever the entry on
// top was pushed: the detail John was reading closed while he typed, and the
// field was neither cleared nor left. The chat's order, decided here: the
// first Escape clears the words, the second leaves the field, and only with
// the focus outside the field is Escape Back.
describe("the fix wave of W4: Escape in the Fleet's search field (X9)", () => {
  const escape = (search: FleetSearch, top: DetailTop, layout: Layout, pushed: boolean) =>
    fleetKeyEffect({ type: "escape" }, { holder: keyHolder("fleet", top, layout), top, rows: fullRows(), selected: fullRows()[0]!, pushed, seen: () => true, search });
  // What may stand beside the Fleet's list, or over it, while its search field can have the focus.
  const BESIDE: readonly DetailTop[] = [{ type: "none" }, SESSION, STEWARD, { type: "topic" }, { type: "pane" }];

  it("escapeInTheSearchFieldClearsItsWordsAndGoesNowhere", () => {
    for (const top of BESIDE) {
      for (const layout of LAYOUTS) {
        for (const pushed of [true, false]) expect(escape("words", top, layout, pushed), [top.type, layout, pushed].join(" ")).toEqual({ type: "search", clear: true });
      }
    }
  });

  it("escapeInAnEmptySearchFieldLeavesTheField", () => {
    for (const top of BESIDE) {
      for (const layout of LAYOUTS) {
        for (const pushed of [true, false]) expect(escape("empty", top, layout, pushed), [top.type, layout, pushed].join(" ")).toEqual({ type: "search", clear: false });
      }
    }
  });

  it("escapeBesideADetailIsBackOnlyOutsideTheField", () => {
    // With a session's detail beside the list: the three Escapes, in their order.
    expect([escape("words", SESSION, "three", true), escape("empty", SESSION, "three", true), escape(null, SESSION, "three", true)])
      .toEqual([{ type: "search", clear: true }, { type: "search", clear: false }, { type: "back" }]);
    // With no detail the first two are the same, and there is no third.
    expect([escape("words", { type: "none" }, "three", false), escape("empty", { type: "none" }, "three", false), escape(null, { type: "none" }, "three", false)])
      .toEqual([{ type: "search", clear: true }, { type: "search", clear: false }, null]);
    // No other key reads the field: J, C and Z are what they were, whatever it holds.
    for (const search of ["words", "empty", null] as FleetSearch[]) {
      const p = { holder: keyHolder("fleet", SESSION, "three"), top: SESSION, rows: fullRows(), selected: fullRows()[0]!, pushed: true, seen: () => true, search };
      expect([fleetKeyEffect({ type: "next" }, p)?.type, fleetKeyEffect({ type: "chat" }, p)?.type, fleetKeyEffect({ type: "undo" }, p)?.type], String(search)).toEqual(["select", "chat", "undo"]);
    }
  });

  // How the field stands is read off the page at the press, and named here: whether it has the focus, and whether the list keeps any words for it, spaces among them.
  it("theSearchFieldStandsByItsFocusAndItsWords", () => {
    expect([fleetSearch(true, "nix"), fleetSearch(true, " "), fleetSearch(true, ""), fleetSearch(false, "nix"), fleetSearch(false, "")]).toEqual(["words", "words", "empty", null, null]);
  });
});
