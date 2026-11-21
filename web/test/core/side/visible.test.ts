// When the rows on screen are asked for their said and doing lines, and which
// rows a Fleet's screen tells as on screen (C3.7's on-screen read; CC-53).
// The pace is counted in milliseconds on the device's clock, handed in, from
// T0; a session is its id alone, and no test here holds a word of one. The
// Swift's seconds are milliseconds here: its `t + 1.9` is T0 + 1,900.
import { describe, expect, it } from "vitest";
import { SESSIONS_LIMIT } from "../../../src/core/net/endpoints";
import { makeSections, sessionsDrawn } from "../../../src/core/side/sections";
import { FleetRowsOnScreen, FleetVisible, ROWS_AGAIN_MS, ROWS_MOST, ROWS_NOT_SERVED_MS, ROWS_PACE_MS } from "../../../src/core/side/visible";
import { IDS, fleetFull } from "../../support/fleetSamples";
import { T0 } from "../../support/keys";

// The Swift's three sessions.
const A = IDS.ares, B = IDS.andoria, C = IDS.clio;

// Sixty sessions' ids, as the Swift makes them: more than one ask names.
function sixty(): string[] {
  return Array.from({ length: 60 }, (_, i) => i.toString(16).padStart(8, "0") + "-1794000000");
}

// The rows of a Fleet whose screen is in front of a page that shows text.
// Neither is so at first, so a test of the rows' counting sets both.
function rowsInFront(): FleetRowsOnScreen {
  const rows = new FleetRowsOnScreen();
  rows.shown = true;
  rows.windowShowsText = true;
  return rows;
}

describe("FleetVisibleTests.swift", () => {
  // The plan's lines, then the Swift's.
  it("itAsksWhenTheSetChangesAtMostEveryTwoSecondsAndAgainAfterThirty", () => {
    const v = new FleetVisible();
    expect(v.due([], T0)).toBeNull();
    expect(v.due(["a", "b"], T0)).toEqual(["a", "b"]);
    expect(v.due(["a", "b"], T0 + 29_999)).toBeNull();
    expect(v.due(["a", "b", "c"], T0 + 1_999)).toBeNull();
    expect(v.due(["a", "b", "c"], T0 + 2_000)).toEqual(["a", "b", "c"]);
    expect(v.due(["c", "b", "a"], T0 + 4_000)).toBeNull();                       // the same set in another order is no change
    expect(v.due(["a", "b", "c"], T0 + 31_999)).toBeNull();
    expect(v.due(["a", "b", "c"], T0 + 32_000)).toEqual(["a", "b", "c"]);

    const s = new FleetVisible();
    expect(s.due([], T0)).toBeNull();
    expect(s.due([A, B], T0)).toEqual([A, B]);
    expect([s.due([A, B, C], T0 + 1_900), s.due([A, B, C], T0 + 2_000)]).toEqual([null, [A, B, C]]);
    expect(s.due([C, B, A], T0 + 10_000)).toBeNull();                           // the same rows in another order
    expect([s.due([A, B, C], T0 + 31_900), s.due([A, B, C], T0 + 32_000)]).toEqual([null, [A, B, C]]);
    expect([s.due([], T0 + 100_000), s.due([A], T0 + 100_000)]).toEqual([null, [A]]);
    // A clock set back is no reason to stop asking; the pace goes on from the new time.
    expect([s.due([A], T0 - 600_000), s.due([A], T0 - 571_000), s.due([A], T0 - 570_000)]).toEqual([[A], null, [A]]);
  });

  // The plan's lines, then the Swift's.
  it("itNamesTheFirstFiftyInScreenOrderAndWaitsOutA429", () => {
    const v = new FleetVisible(), ids = Array.from({ length: 60 }, (_, i) => "s" + i);
    expect(v.due(ids, T0)).toEqual(ids.slice(0, 50));
    expect(v.due(ids.slice(0, 50).concat(["other"]), T0 + 2_000)).toBeNull();   // only the first fifty are the set
    v.rateLimited(7_000, T0 + 3_000);
    expect(v.due(ids, T0 + 9_999)).toBeNull();
    expect(v.due(ids, T0 + 10_000)).toEqual(ids.slice(0, 50));                  // and at once, since that ask was not served

    const s = new FleetVisible(), rows = sixty();
    expect(s.due(rows, T0)).toEqual(rows.slice(0, 50));
    s.rateLimited(7_000, T0 + 30_000);
    expect(s.due(rows, T0 + 36_900)).toBeNull();
    expect(s.due(rows, T0 + 37_000)).toEqual(rows.slice(0, 50));
    s.rateLimited(7_000, T0 + 40_000);
    expect(s.due(rows, T0 - 600_000)).toEqual(rows.slice(0, 50));               // a clock set back ends a 429's wait too
    s.reset();
    expect(s.due([A], T0 + 37_000)).toEqual([A]);
  });

  // A 429's ask was not served: once its wait is over the same rows are asked
  // for again, with no 30 s to wait out, and never sooner than 2 s after the
  // ask it answered.
  it("theRowsOfA429AreAskedForAgainOnceItsWaitIsOver", () => {
    const v = new FleetVisible();
    expect(v.due([A, B], T0)).toEqual([A, B]);
    v.rateLimited(7_000, T0);
    expect([v.due([A, B], T0 + 6_900), v.due([A, B], T0 + 7_000)]).toEqual([null, [A, B]]);
    expect(v.due([A, B], T0 + 36_900)).toBeNull();                              // served this time: the 30 s count again
    v.rateLimited(1_000, T0 + 7_500);
    expect([v.due([A, B], T0 + 8_900), v.due([A, B], T0 + 9_000)]).toEqual([null, [A, B]]);
  });

  // The plan's lines, then the Swift's: a snapshot read that changed a row on
  // screen makes the same rows due at the 2 s pace, once; served, they are due
  // at the 30 s again.
  it("aChangedRowMakesTheSameRowsDueAtTheTwoSeconds", () => {
    const v = new FleetVisible();
    v.due(["a"], T0); v.rowsChanged();
    expect([v.due(["a"], T0 + 1_999), v.due(["a"], T0 + 2_000)]).toEqual([null, ["a"]]);

    const s = new FleetVisible();
    s.rowsChanged();
    expect([s.due([], T0), s.due([A, B], T0)]).toEqual([null, [A, B]]);
    s.rowsChanged();
    expect([s.due([A, B], T0 + 1_900), s.due([A, B], T0 + 2_000)]).toEqual([null, [A, B]]);
    expect([s.due([A, B], T0 + 31_900), s.due([A, B], T0 + 32_000)]).toEqual([null, [A, B]]);
    // A 429's wait holds it like any other ask.
    s.rateLimited(7_000, T0 + 32_000); s.rowsChanged();
    expect([s.due([A, B], T0 + 38_900), s.due([A, B], T0 + 39_000)]).toEqual([null, [A, B]]);
  });

  // An ask that was not served and named no wait is made again 10 s after it,
  // not at the 2 s and not at the 30 s, once; a served ask is followed at the
  // 30 s.
  it("anAskThatWasNotServedIsMadeAgainTenSecondsLater", () => {
    const v = new FleetVisible();
    expect(v.due([A, B], T0)).toEqual([A, B]);
    v.notServed(T0);
    expect([v.due([A, B], T0 + 2_000), v.due([A, B], T0 + 9_900)]).toEqual([null, null]);
    expect(v.due([A, B], T0 + 10_000)).toEqual([A, B]);
    expect([v.due([A, B], T0 + 20_000), v.due([A, B], T0 + 39_900), v.due([A, B], T0 + 40_000)]).toEqual([null, null, [A, B]]);
    // Not served again and again: every 10 s, and at once after a clock set back; with no row on screen, never.
    v.notServed(T0 + 40_000);
    expect(v.due([A, B], T0 + 50_000)).toEqual([A, B]);
    v.notServed(T0 + 50_000);
    expect([v.due([], T0 + 60_000), v.due([A, B], T0 - 600_000)]).toEqual([null, [A, B]]);
    // Another set of rows meanwhile is asked for at its own 2 s.
    v.notServed(T0 - 600_000);
    expect(v.due([A, C], T0 - 598_000)).toEqual([A, C]);
    // A purge forgets it.
    v.notServed(T0 - 598_000); v.reset();
    expect([v.due([A], T0), v.due([A], T0 + 10_000)]).toEqual([[A], null]);
  });

  // The 10 s count from the failure, not from the ask. An ask lost to its
  // timeouts fails 23 s after it began, and hera, already in trouble, is not
  // asked again at the next tick, nor at the ask's 30 s, but 10 s after the
  // failure. A clock set back behind the failure ends that wait, as it ends
  // every other.
  it("theTenSecondsAfterAnAskThatWasNotServedCountFromItsFailure", () => {
    const v = new FleetVisible();
    expect(v.due([A, B], T0)).toEqual([A, B]);
    v.notServed(T0 + 23_000);
    expect([v.due([A, B], T0 + 24_000), v.due([A, B], T0 + 30_000)]).toEqual([null, null]);
    expect([v.due([A, B], T0 + 32_900), v.due([A, B], T0 + 33_000)]).toEqual([null, [A, B]]);
    // Served: the 30 s count from that ask again.
    expect([v.due([A, B], T0 + 62_900), v.due([A, B], T0 + 63_000)]).toEqual([null, [A, B]]);
    v.notServed(T0 + 70_000);
    expect(v.due([A, B], T0 + 65_000)).toEqual([A, B]);
  });

  // A call that gives no ids starts no pace, and the rows past the fiftieth
  // are not part of the set that is asked.
  it("onlyAnAskStartsThePaceAndOnlyTheFirstFiftyAreTheSet", () => {
    const v = new FleetVisible(), rows = sixty();
    expect(v.due(rows, T0)).toEqual(rows.slice(0, 50));
    expect(v.due(rows.slice(0, 55), T0 + 5_000)).toBeNull();                    // the first fifty are the same
    expect([v.due([A], T0 + 5_500), v.due([], T0 + 6_000)]).toEqual([[A], null]);
    expect([v.due([A, B], T0 + 7_400), v.due([A, B], T0 + 7_500)]).toEqual([null, [A, B]]);
  });
});

describe("FleetRowsOnScreenTests.swift", () => {
  // The plan's lines, then the Swift's. The page shows text throughout; that
  // it does is set here, where the Swift's window does from the first.
  it("theRowsOnScreenAreToldInTheTablesOrder", () => {
    const rows = new FleetRowsOnScreen();
    rows.windowShowsText = true;
    rows.order = ["a", "b", "c"]; rows.appeared("c"); rows.appeared("a");
    expect(rows.told).toEqual([]);                                              // the screen itself is not in front yet
    rows.shown = true;
    expect(rows.told).toEqual(["a", "c"]);
    rows.appeared("a"); rows.disappeared("a");                                  // its row moved to another section: the new one came before the old one went
    expect(rows.told).toEqual(["a", "c"]);
    rows.disappeared("a"); rows.disappeared("zzz");
    expect(rows.told).toEqual(["c"]);
    rows.windowShowsText = false;
    expect(rows.told).toEqual([]);

    const s = new FleetRowsOnScreen();
    s.windowShowsText = true;
    s.order = [A, B, C];
    s.appeared(C); s.appeared(A);
    expect(s.told).toEqual([]);                                                 // the screen has not appeared yet
    s.shown = true;
    expect(s.told).toEqual([A, C]);
    s.order = [C, B, A];
    expect(s.told).toEqual([C, A]);                                             // a sort changes the order told, not the rows
    s.disappeared(C);
    expect(s.told).toEqual([A]);
    s.disappeared(C); s.disappeared("never-drawn");
    expect(s.told).toEqual([A]);
    s.shown = false;
    expect(s.told).toEqual([]);                                                 // under a pushed screen
    s.shown = true;
    expect(s.told).toEqual([A]);                                                // back: the rows still drawn are told again
  });

  // A session whose row moves between the table's sections is another row
  // with the same id. Its new row may come on screen before its old one goes,
  // or after: either way the session stays told, and is gone only with its
  // last row.
  it("aSessionWhoseRowMovesBetweenSectionsStaysTold", () => {
    const rows = rowsInFront();
    rows.order = [A, B];
    rows.appeared(A); rows.appeared(B);
    // B comes to need John: its row under Needs you appears, then its row under its host goes.
    rows.order = [B, A];
    rows.appeared(B);
    expect(rows.told).toEqual([B, A]);
    rows.disappeared(B);
    expect(rows.told).toEqual([B, A]);
    // And back, in the other order: the old row goes first, then the new one comes.
    rows.order = [A, B];
    rows.disappeared(B);
    expect(rows.told).toEqual([A]);
    rows.appeared(B);
    expect(rows.told).toEqual([A, B]);
    rows.disappeared(B);
    expect(rows.told).toEqual([A]);
    // A row that scrolls off and on again is told again.
    rows.disappeared(A);
    expect(rows.told).toEqual([]);
    rows.appeared(A);
    expect(rows.told).toEqual([A]);
  });

  // The order told is the table's current one, whichever of a row's callbacks
  // comes last, since it is kept here and not taken from the row that calls.
  it("theOrderToldIsTheCurrentOneWhicheverCallbackComesLast", () => {
    const rows = rowsInFront();
    rows.order = [A, B, C];
    for (const id of [A, B, C]) rows.appeared(id);
    rows.order = [C, A, B];                                                     // the table is drawn in a new order
    rows.appeared(C); rows.disappeared(C);                                      // an old row's going is heard after it
    expect(rows.told).toEqual([C, A, B]);
  });

  // A Fleet whose page may not show Positron text, hidden or idle, tells no
  // rows, and tells them again when it may. The Swift's window shows text
  // from the first; the page's cell `shows` starts false, and so does this.
  it("aFleetInAWindowThatShowsNoPositronTextTellsNoRows", () => {
    const rows = new FleetRowsOnScreen();
    rows.shown = true; rows.order = [A, B];
    rows.appeared(A); rows.appeared(B);
    expect(rows.windowShowsText).toBe(false);
    expect(rows.told).toEqual([]);
    rows.windowShowsText = true;
    expect(rows.told).toEqual([A, B]);
    rows.windowShowsText = false;
    expect(rows.told).toEqual([]);
    rows.windowShowsText = true;
    expect(rows.told).toEqual([A, B]);
  });

  // A session that comes to need John, its new row heard before its old one
  // goes, is still asked for at the next ask. The Swift goes through its
  // model, which hands the rows told to this pace at each tick; here the rows
  // told are handed to the pace, and the asks are what `due` gives.
  it("aSessionMovedToNeedsYouIsStillAskedFor", () => {
    const pace = new FleetVisible(), asks: string[][] = [];
    const tick = (ids: readonly string[], nowMs: number): void => {
      const due = pace.due(ids, nowMs);
      if (due !== null) asks.push(due);
    };
    const rows = rowsInFront();
    rows.order = sessionsDrawn(makeSections(fleetFull()), "host").map((session) => session.id);
    rows.appeared(IDS.ares); rows.appeared(IDS.andoria);
    tick(rows.told, T0);
    expect(asks).toEqual([[IDS.ares, IDS.andoria]]);
    // andoria's session comes to need John: the snapshot moves its row to Needs you.
    const moved = fleetFull();
    moved.sessions.find((session) => session.id === IDS.andoria)!.status = "needs_you";
    rows.order = sessionsDrawn(makeSections(moved), "host").map((session) => session.id);
    rows.appeared(IDS.andoria);
    rows.disappeared(IDS.andoria);
    expect(rows.told).toContain(IDS.andoria);
    expect(rows.told).toContain(IDS.ares);
    tick(rows.told, T0 + 30_000);
    expect(asks.length).toBe(2);
    expect(asks[1]).toContain(IDS.andoria);
    expect(asks[1]).toContain(IDS.ares);
  });
});

describe("the plan's own cases", () => {
  it("anAskThatWasNotServedIsMadeAgainTenSecondsAfterItFailed", () => {
    const v = new FleetVisible();
    v.due(["a"], T0); v.notServed(T0 + 23_000);                                  // lost to its timeouts 23 s after it began
    expect(v.due(["a"], T0 + 30_000)).toBeNull();                               // not at its 30 s
    expect(v.due(["a"], T0 + 32_999)).toBeNull();
    expect(v.due(["a"], T0 + 33_000)).toEqual(["a"]);
  });

  it("aClockSetBackStopsNothing", () => {
    const v = new FleetVisible();
    v.due(["a"], T0); v.rateLimited(60_000, T0);
    expect(v.due(["a"], T0 - 5_000)).toEqual(["a"]);
  });

  // C3.7's paces, each number once: the most rows of one ask is the most the
  // call itself takes, by name.
  it("thePacesAreC37s", () => {
    expect(ROWS_MOST).toBe(SESSIONS_LIMIT);
    expect([ROWS_MOST, ROWS_PACE_MS, ROWS_AGAIN_MS, ROWS_NOT_SERVED_MS]).toEqual([50, 2_000, 30_000, 10_000]);
  });

  // The list handed in is left as it was, and what is given is a list of its own.
  it("theIdsGivenAreAListOfTheirOwn", () => {
    const v = new FleetVisible(), visible = ["a", "b"];
    const given = v.due(visible, T0);
    expect(given).toEqual(["a", "b"]);
    expect(given).not.toBe(visible);
    given?.push("c");
    expect(visible).toEqual(["a", "b"]);
    expect(v.due(["a", "b"], T0 + 2_000)).toBeNull();                           // the set last asked is what was given, not what became of it
  });

  // Fewer rows are another set, as more are: what stays on screen once a row has gone is asked for at the 2 s.
  it("aRowThatLeftTheScreenIsAChangeOfTheSetToo", () => {
    const v = new FleetVisible();
    v.due(["a", "b", "c"], T0);
    expect([v.due(["a", "b"], T0 + 1_999), v.due(["a", "b"], T0 + 2_000)]).toEqual([null, ["a", "b"]]);
    expect([v.due(["a", "b", "c"], T0 + 3_999), v.due(["a", "b", "c"], T0 + 4_000)]).toEqual([null, ["a", "b", "c"]]);
  });

  // A 429's wait holds from the refusal itself to the millisecond before its
  // end; one whose wait is no time holds nothing; and the ask that follows a
  // wait clears it, so that a clock set back into it afterwards meets none.
  it("aWaitOfA429HoldsFromItsRefusalToJustBeforeItsEndAndTheNextAskClearsIt", () => {
    const v = new FleetVisible();
    v.due(["a"], T0); v.rateLimited(7_000, T0 + 100);
    expect([v.due(["a"], T0 + 100), v.due(["a"], T0 + 7_099), v.due(["a"], T0 + 7_100)]).toEqual([null, null, ["a"]]);
    expect(v.due(["a"], T0 + 5_000)).toEqual(["a"]);                            // set back into the wait that is over
    v.rateLimited(0, T0 + 9_100);
    expect(v.due(["a"], T0 + 9_100)).toEqual(["a"]);
  });

  // A purge: the rows that were asked a moment ago, and those a 429 holds, are asked for at once.
  it("aResetForgetsEveryAskAndEveryWait", () => {
    const v = new FleetVisible();
    expect(v.due(["a"], T0)).toEqual(["a"]);
    v.reset();
    expect(v.due(["a"], T0 + 1)).toEqual(["a"]);
    v.rateLimited(60_000, T0 + 2);
    v.reset();
    expect(v.due(["a"], T0 + 3)).toEqual(["a"]);
    expect([v.due(["a"], T0 + 30_002), v.due(["a"], T0 + 30_003)]).toEqual([null, ["a"]]);   // and the pace goes on from that ask
  });

  // A page that shows no text at first, and a screen not in front at first: nothing is told until both are.
  it("nothingIsToldUntilTheScreenIsInFrontOfAPageThatShowsText", () => {
    const rows = new FleetRowsOnScreen();
    expect([rows.order, rows.shown, rows.windowShowsText, rows.told]).toEqual([[], false, false, []]);
    rows.order = ["a"]; rows.appeared("a");
    expect(rows.told).toEqual([]);
    rows.windowShowsText = true;
    expect(rows.told).toEqual([]);
    rows.shown = true;
    expect(rows.told).toEqual(["a"]);
  });

  // A row counted on screen that the table no longer draws is not told, and what is told is a list of its own.
  it("aRowTheTableNoLongerDrawsIsNotTold", () => {
    const rows = rowsInFront();
    rows.order = ["a", "b"]; rows.appeared("a"); rows.appeared("b");
    rows.order = ["b"];
    const told = rows.told;
    expect(told).toEqual(["b"]);
    expect(told).not.toBe(rows.order);
    rows.order = ["a", "b"];
    expect(rows.told).toEqual(["a", "b"]);
  });
});
