// The page's arrival at hera, and what a press made before it waits for
// (src/core/app/arrival.ts): a press made while the engine is on its way
// waits until the engine says where it stands, ARRIVAL_MS at the most; one
// made at any other time waits for nothing. The client's own: found on the
// live site on 2026-12-04, with what was measured in the module's head. The
// answer flow's cases hold what a press that waited is then taken as
// (test/core/item/answerFlow.test.ts), and the session's that it tells this
// record of each state (test/core/app/session.test.ts).
import { describe, expect, it } from "vitest";
import { ARRIVAL_MS, Arrival } from "../../../src/core/app/arrival";
import type { SyncState } from "../../../src/core/net/sync";
import { TestClock, settle } from "../../support/clock";

type State = SyncState["name"];

// A record on a clock of its own, told `states` in their order; and how often it said that its wait ended at the bound.
function told(...states: State[]): { arrival: Arrival; clock: TestClock; overs: () => number } {
  let overs = 0;
  const clock = new TestClock(), arrival = new Arrival({ setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout, over: () => void (overs += 1) });
  for (const state of states) arrival.changed(state);
  return { arrival, clock, overs: () => overs };
}

// Whether `wait` has ended, once everything that could end it has run.
async function ended(wait: Promise<void> | null): Promise<boolean> {
  if (wait === null) throw new Error("nothing is waited for");
  let over = false;
  void wait.then(() => {
    over = true;
  });
  await settle();
  return over;
}

describe("the page's arrival at hera", () => {
  it("aPressWaitsWhileTheEngineIsOnItsWayFromTheStartFromAHiddenPageOrFromLive", () => {
    // Before the engine has said anything, nothing is waited for.
    expect(told().arrival.wait()).toBeNull();
    for (const before of [[], ["hidden"], ["live"], ["unpaired"], ["backoff", "syncing", "live"]] as State[][])
      for (const way of ["syncing", "resyncing", "connecting"] as State[]) expect(told(...before, way).arrival.wait(), [...before, way].join(" ")).not.toBeNull();
    // Through the states of one way to hera it is one arrival: the sync, then the stream's opening.
    expect(told("syncing", "connecting").arrival.wait()).not.toBeNull();
    // `open` says the same of a press made now, and asks nothing to wait.
    expect([told().arrival.open, told("syncing").arrival.open, told("syncing", "connecting").arrival.open, told("syncing", "live").arrival.open,
      told("syncing", "backoff", "syncing").arrival.open]).toEqual([false, true, true, false, false]);
  });

  it("aPressWaitsForNothingWhereTheEngineIsLiveHiddenUnpairedOrFoundHeraOutOfReach", () => {
    for (const states of [["syncing", "connecting", "live"], ["syncing", "hidden"], ["syncing", "unpaired"], ["syncing", "backoff"]] as State[][])
      expect(told(...states).arrival.wait(), states.join(" ")).toBeNull();
    // A try that follows a backoff is no arrival: hera was found out of reach, and a press then is taken at once, as it always was.
    expect(told("syncing", "backoff", "syncing").arrival.wait()).toBeNull();
    expect(told("syncing", "backoff", "syncing", "backoff", "syncing", "connecting").arrival.wait()).toBeNull();
    // Until hera is heard, or the page was hidden and is shown again: then the engine sets out anew.
    expect(told("syncing", "backoff", "syncing", "live", "resyncing").arrival.wait()).not.toBeNull();
    expect(told("syncing", "backoff", "hidden", "syncing").arrival.wait()).not.toBeNull();
  });

  it("everyPressThatWaitsGoesOnInItsOrderWhenTheEngineSaysWhereItStands", async () => {
    for (const came of ["live", "backoff", "hidden", "unpaired"] as State[]) {
      const { arrival } = told("syncing"), order: number[] = [];
      const first = arrival.wait(), second = arrival.wait();
      void first?.then(() => void order.push(1));
      void second?.then(() => void order.push(2));
      expect(await ended(first), "while it syncs").toBe(false);
      arrival.changed("connecting");
      expect(await ended(first), "while its stream opens").toBe(false);
      arrival.changed(came);
      // Whoever told the record has returned before a press goes on.
      expect(order, came).toEqual([]);
      await settle();
      expect([order, arrival.wait()], came).toEqual([[1, 2], null]);
    }
  });

  it("aPressWaitsNoLongerThanTheBoundFromWhenTheEngineSetOut", async () => {
    const { arrival, clock, overs } = told("syncing");
    await clock.advance(ARRIVAL_MS - 1_000);
    // A press made late in the arrival waits what is left of it, and not the whole bound again.
    const late = arrival.wait();
    await clock.advance(999);
    expect([await ended(late), arrival.open, overs()]).toEqual([false, true, 0]);
    await clock.advance(1);
    // The bound's end is told, once: no state of the engine changed, and a screen has to look again.
    expect([await ended(late), arrival.open, overs()]).toEqual([true, false, 1]);
    // From then on a press is taken at once, though the engine is on its way still; and what the engine then comes to opens nothing.
    expect(arrival.wait()).toBeNull();
    arrival.changed("connecting");
    expect(arrival.wait()).toBeNull();
    // The next setting out is an arrival of its own, with its own bound.
    arrival.changed("live");
    arrival.changed("resyncing");
    const next = arrival.wait();
    await clock.advance(ARRIVAL_MS - 1);
    expect(await ended(next)).toBe(false);
    await clock.advance(1);
    expect([await ended(next), overs()]).toEqual([true, 2]);
    expect(ARRIVAL_MS).toBe(5_000);
    // An arrival that the engine ends is told by the engine's own state, and not here.
    const heard = told("syncing", "connecting", "live");
    await heard.clock.advance(ARRIVAL_MS * 2);
    expect(heard.overs()).toBe(0);
  });

  it("anArrivalThatEndedLeavesNoTimerAndTheSessionsEndLetsEveryPressGo", async () => {
    const { arrival, clock } = told("syncing");
    expect(clock.pending).toBe(1);
    arrival.changed("live");
    expect(clock.pending).toBe(0);
    // A state that is no way to hera sets none.
    for (const state of ["backoff", "syncing", "hidden", "unpaired"] as State[]) arrival.changed(state);
    expect(clock.pending).toBe(0);
    arrival.changed("syncing");
    const waiting = arrival.wait();
    arrival.end();
    expect([await ended(waiting), arrival.wait(), clock.pending]).toEqual([true, null, 0]);
  });
});
