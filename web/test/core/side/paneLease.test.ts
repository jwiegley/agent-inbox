// One pane view for the device (the design, 7.8; C3.2): the lock `pane`, the
// other-window line, and Show it here. A view polls only while its tab holds
// the lock for it, a second view polls nothing until it takes the pane over,
// and whoever takes it over reads no sooner than the hand-over's wait after:
// hera's second for a device's captures, and a quarter second over.
//
// No Swift file is translated here: natively one app had one pane view, and
// the coordination between tabs is new with the design. So every case is the
// plan's own, in three groups: what two tabs do, on the pane's screen model
// as a screen uses it; the lease's own rule, on viewers that record what
// they were told; and what the screen model draws.
//
// The tabs of a test share one lock manager and one channel, as the tabs of
// a browser do (test/support/locks.ts), and one scripted gateway, whose
// clock the test moves: `times` is that clock at each read of a pane, and
// `readOf` the session each read was of. The call is the answer flow's
// (`call`), as the session wires it: each read is told to the tab's lease as
// it is asked (`reading`), which tells the other tabs when it was made.
//
// A lease counts its own making as a letting go (the fix wave's P1), so a
// page just loaded waits out hera's gap before its first read. A tab of a
// case is therefore one whose page was loaded a hand-over before the case
// begins, which finds a free lock its own to read under at once, unless the
// case makes it `justLoaded`: the cases of a lease just made do.
//
// Every character outside ASCII is written as its escape: a drawn control
// character is "\uFFFD".
import { describe, expect, it } from "vitest";
import { LOCK_PANE } from "../../../src/core/ports";
import type { ChannelPort, LockPort } from "../../../src/core/ports";
import { PaneModel } from "../../../src/core/side/pane";
import { PANE_HANDOVER_MS, PaneLease } from "../../../src/core/side/paneLease";
import type { PaneViewer } from "../../../src/core/side/paneLease";
import { PaneScreenModel } from "../../../src/core/side/paneScreen";
import type { PaneScreenView } from "../../../src/core/side/paneScreen";
import type { JsonValue } from "../../../src/core/wire/json";
import { settle } from "../../support/clock";
import type { TestClock } from "../../support/clock";
import { OFFLINE_LINE, fleetFixture } from "../../support/fleetFixture";
import { IDS, paneBody } from "../../support/fleetSamples";
import { T0 } from "../../support/keys";
import { TestChannel, TestLocks, closableTab } from "../../support/locks";
import type { Answer, ScriptedFetch } from "../../support/scriptedFetch";

// The message by which a view asks for the pane (7.8).
const TAKE: JsonValue = { t: "pane", op: "take" };
// The line of a view whose page may show no text and that holds none (W7's Task 26).
const HIDDEN = "Hidden while this page is idle";
// The sample pane's text, and what its capture at the samples' now reads as.
const TEXT = "$ make test\nok  42 tests";
const AS_OF = "as of 14:20:05";
// The other-window line (7.8).
const ELSEWHERE = "The terminal view is open in another window.";
// What a view that shows nothing draws: before it is shown, once it is hidden, and under another view of its own tab.
const AWAY: PaneScreenView = { turn: "away", drawn: null, asOf: null, line: null, elsewhere: null };
// Nobody holds the lock `pane`, and one view does.
const FREE = { exclusive: 0, shared: 0 }, HELD = { exclusive: 1, shared: 0 };

// What a tab of the test is made over, where it is not the test's own locks
// and channel; and `justLoaded` for a tab whose lease is made at the test's
// clock as it stands, a page loaded this moment.
interface Over { locks?: LockPort; channel?: ChannelPort; justLoaded?: boolean }
// What a viewer is told when it is granted the pane with the whole hand-over's wait.
const WHOLE = "granted " + String(PANE_HANDOVER_MS);

// The tabs of one browser for a test.
// - tab: a tab's lease, over a port of the test's locks and of its channel
//   unless `over` gives another.
// - screenIn: a pane's screen model in the tab whose lease is given, for the
//   session `sessionId` on `host`, over a pane model of its own.
// - may: whether the page may show text, which every such model is handed as
//   its `mayRead`; true until a case says otherwise.
// - times, readOf: the clock at each read of a pane, and the session read.
// - faults: what a lease or a model handed its `onFault`.
interface Tabs {
  f: ScriptedFetch; clock: TestClock; locks: TestLocks; channel: TestChannel;
  tab: (over?: Over) => PaneLease;
  screenIn: (lease: PaneLease, sessionId?: string, host?: () => string | null) => PaneScreenModel;
  times: number[]; readOf: string[]; faults: unknown[]; may: { value: boolean };
}

async function tabs(): Promise<Tabs> {
  const { f, clock, flow } = await fleetFixture();
  const locks = new TestLocks(), channel = new TestChannel(), times: number[] = [], readOf: string[] = [], faults: unknown[] = [], may = { value: true };
  for (const id of [IDS.ares, IDS.andoria])
    f.on("GET", "/v1/sessions/" + id + "/pane", () => {
      times.push(clock.now());
      readOf.push(id);
      return { status: 200, json: paneBody(id) };
    });
  const onFault = (error: unknown): void => {
    faults.push(error);
  };
  const tab = (over: Over = {}): PaneLease => {
    // The lease reads the clock at its making: a hand-over before the test's, for a tab loaded long before.
    let made = false;
    const now = (): number => (made || over.justLoaded === true ? clock.now() : clock.now() - PANE_HANDOVER_MS);
    const lease = new PaneLease({ locks: over.locks ?? locks.port(), channel: over.channel ?? channel.port(), now, onFault });
    made = true;
    return lease;
  };
  const screenIn = (lease: PaneLease, sessionId: string = IDS.ares, host: () => string | null = () => "hera"): PaneScreenModel =>
    new PaneScreenModel({ pane: new PaneModel({ call: (endpoint) => { lease.reading(); return flow.call(endpoint); }, sessionId, sleep: clock.sleep, offlineLine: () => OFFLINE_LINE,
      onFault }), lease, sessionId, host, mayRead: () => may.value, timeZone: "America/Los_Angeles", onFault });
  return { f, clock, locks, channel, tab, screenIn, times, readOf, faults, may };
}

// A viewer that records what it was told, in order, and keeps the signal it
// was last granted. `failing` names what it throws at: each call of that
// name is recorded and then throws `thrown`.
interface Told { viewer: PaneViewer; calls: string[]; signal: () => AbortSignal | null; thrown: Error }

function viewer(failing: "granted" | "refused" | null = null): Told {
  const calls: string[] = [], thrown = new Error("a viewer that throws");
  let signal: AbortSignal | null = null;
  return {
    calls, thrown, signal: () => signal,
    viewer: {
      granted: (given, firstWaitMs) => {
        signal = given;
        calls.push("granted " + String(firstWaitMs));
        if (failing === "granted") throw thrown;
      },
      refused: (by) => {
        calls.push("refused " + by);
        if (failing === "refused") throw thrown;
      },
    },
  };
}

// `port`, and how many requests were made through it.
function counted(port: LockPort): { port: LockPort; asked: () => number } {
  let asked = 0;
  return {
    asked: () => asked,
    port: {
      request: <T>(name: string, options: { mode: "exclusive" | "shared"; ifAvailable?: boolean }, held: (granted: boolean) => Promise<T>): Promise<T> => {
        asked += 1;
        return port.request(name, options, held);
      },
    },
  };
}

// A channel's port that no other tab's message reaches: a tab whose page is
// frozen or gone, which hears nothing.
function deaf(): ChannelPort {
  return new TestChannel().port();
}

describe("one pane view for the device, between tabs (7.8)", () => {
  // The first view holds the lock and reads every 2 s. A second view, in
  // another tab, is refused: it draws the other-window line, no text, and
  // reads nothing, so the device's reads are one view's.
  it("aSecondViewPollsNothingAndSaysThePaneIsOpenElsewhere", async () => {
    const { clock, locks, tab, screenIn, times } = await tabs();
    const a = screenIn(tab()), b = screenIn(tab());
    a.setShown(true); await settle(); b.setShown(true); await settle();
    expect([a.view.get().turn, b.view.get().turn, b.view.get().elsewhere, b.view.get().drawn]).toEqual(["reading", "elsewhere", ELSEWHERE, null]);
    expect(a.view.get()).toMatchObject({ drawn: { text: TEXT, cut: false }, asOf: AS_OF, elsewhere: null });
    expect(a.view.get()).toEqual({ turn: "reading", drawn: { text: TEXT, cut: false }, asOf: AS_OF, line: null, elsewhere: null });
    expect(b.view.get()).toEqual({ ...AWAY, turn: "elsewhere", elsewhere: ELSEWHERE });
    await clock.advance(10_000);
    expect(times.map((t) => t - T0)).toEqual([0, 2_000, 4_000, 6_000, 8_000, 10_000]);       // one view's reads, and no other's
    expect(locks.held("pane")).toEqual({ exclusive: 1, shared: 0 });
    expect(LOCK_PANE).toBe("pane");
    // Six signed reads, beside whatever else the machine runs.
  }, 60_000);

  // Show it here asks over the channel: the holder stops, lets the lock go
  // and draws the line; the view that asked reads the hand-over's wait
  // after it took over, then every 2 s. And the first can take it back the
  // same way.
  it("showItHereMovesThePollingAndTheFirstDrawsTheLine", async () => {
    const { clock, locks, tab, screenIn, times } = await tabs();
    const a = screenIn(tab()), b = screenIn(tab());
    a.setShown(true); await settle(); b.setShown(true); await settle();
    await clock.advance(4_500);                                                               // a read at 0, 2,000 and 4,000
    void b.showHere(); await settle();
    expect([a.view.get().turn, a.view.get().elsewhere, a.view.get().drawn, b.view.get().turn]).toEqual(["elsewhere", ELSEWHERE, null, "reading"]);
    expect(b.view.get().elsewhere).toBeNull();
    await clock.advance(5_500);
    const took = 4_500 + PANE_HANDOVER_MS;                                                    // b's first read the hand-over's wait after it took over
    expect(times.map((t) => t - T0)).toEqual([0, 2_000, 4_000, took, took + 2_000, took + 4_000]);
    expect(b.view.get().drawn).toEqual({ text: TEXT, cut: false });
    expect(locks.held("pane")).toEqual({ exclusive: 1, shared: 0 });
    void a.showHere(); await settle();                                                        // and back again
    expect([a.view.get().turn, b.view.get().turn]).toEqual(["reading", "elsewhere"]);
    expect([b.view.get().elsewhere, b.view.get().drawn, locks.held("pane")]).toEqual([ELSEWHERE, null, HELD]);
    await clock.advance(PANE_HANDOVER_MS);
    expect(times.map((t) => t - T0)).toEqual([0, 2_000, 4_000, took, took + 2_000, took + 4_000, 10_000 + PANE_HANDOVER_MS]);
    // Seven signed reads and two take-overs, beside whatever else the machine runs.
  }, 60_000);

  // The pane is taken over 1 ms after a read of the first view's, at 2,000
  // and at 4,000: the view that took it reads the hand-over's wait after it
  // took, so no two reads of the device are less than hera's second apart,
  // whichever view made them (C3.2).
  it("aTakeOverNeverReadsWithinASecondOfTheViewItTookFrom", async () => {
    const H = PANE_HANDOVER_MS;
    for (const [after, read] of [[2_000, [0, 2_000, 2_001 + H, 4_001 + H]], [4_000, [0, 2_000, 4_000, 4_001 + H, 6_001 + H]]] as const) {
      const { clock, locks, tab, screenIn, times } = await tabs();
      const a = screenIn(tab()), b = screenIn(tab());
      a.setShown(true); await settle(); b.setShown(true); await settle();
      await clock.advance(after + 1);
      void b.showHere(); await settle();
      await clock.advance(H + 2_000);
      const at = times.map((t) => t - T0);
      expect(at, String(after)).toEqual(read);
      expect(at.slice(1).map((t, i) => t - (at[i] ?? 0)).filter((gap) => gap < 1_000), String(after)).toEqual([]);
      expect([a.view.get().turn, b.view.get().turn, locks.held("pane")], String(after)).toEqual(["elsewhere", "reading", HELD]);
    }
    // Two fleets and nine signed reads, beside whatever else the machine runs.
  }, 60_000);

  // A view that is hidden, or purged, leaves the lease: it draws nothing,
  // its run ends with no timer left, the lock is free, and another window
  // may have the pane at once, with no wait.
  it("aHiddenPageReadsNoPaneAndLetsTheLockGo", async () => {
    const { clock, locks, tab, screenIn, times } = await tabs();
    const a = screenIn(tab()), b = screenIn(tab());
    a.setShown(true); await settle();
    a.setShown(false); await settle();                                                        // the page was hidden, or a purge came
    expect([a.view.get().turn, a.view.get().drawn, locks.held("pane")]).toEqual(["away", null, { exclusive: 0, shared: 0 }]);
    expect(a.view.get()).toEqual(AWAY);
    const before = times.length;
    await clock.advance(10_000);
    expect([times.length, clock.pending]).toEqual([before, 0]);                               // nothing polls for nobody
    b.setShown(true); await settle();
    expect(b.view.get().turn).toBe("reading");                                                // and another window may have it at once
    expect([times.length, times.at(-1)]).toEqual([before + 1, T0 + 10_000]);
  });

  // Two views of one tab (the inspector's pane, then a pane's screen over
  // it; with one model for a session, they are of two sessions): the newer
  // one reads, the hand-over's wait after the older one's last, under the
  // same hold, and the older one draws nothing, the other-window line least
  // of all. When the newer one goes, the older one reads again, the same
  // wait later, still under the one hold the tab asked for.
  it("twoViewsOfOneTabHandThePaneOverWithoutTheLine", async () => {
    const { clock, locks, tab, screenIn, times, readOf } = await tabs();
    const asked = counted(locks.port()), lease = tab({ locks: asked.port });
    const inspector = screenIn(lease), detail = screenIn(lease, IDS.andoria, () => "andoria-08");
    inspector.setShown(true); await settle(); detail.setShown(true); await settle();
    expect([inspector.view.get().turn, detail.view.get().turn, locks.held("pane").exclusive]).toEqual(["away", "reading", 1]);
    expect(inspector.view.get()).toEqual(AWAY);
    await clock.advance(3_500);
    expect(detail.view.get()).toEqual({ turn: "reading", drawn: { text: TEXT, cut: false }, asOf: AS_OF, line: null, elsewhere: null });
    detail.setShown(false);
    expect([detail.view.get(), inspector.view.get().turn, locks.held("pane")]).toEqual([AWAY, "reading", HELD]);
    await clock.advance(PANE_HANDOVER_MS + 2_000);
    expect(times.map((t, i) => [readOf[i], t - T0])).toEqual([[IDS.ares, 0], [IDS.andoria, PANE_HANDOVER_MS], [IDS.andoria, PANE_HANDOVER_MS + 2_000],
      [IDS.ares, 3_500 + PANE_HANDOVER_MS], [IDS.ares, 5_500 + PANE_HANDOVER_MS]]);
    expect([inspector.view.get().elsewhere, inspector.view.get().drawn, asked.asked()]).toEqual([null, { text: TEXT, cut: false }, 1]);
    inspector.setShown(false); await settle();
    expect([locks.held("pane"), clock.pending]).toEqual([FREE, 0]);
  });

  // A view that goes before its answer came is told nothing: it stays away,
  // and a lock granted for it is let go at once, whether it had asked for
  // the pane where it was free or had taken it over from another tab.
  it("aViewerThatLeftBeforeItsAnswerIsToldNothingAndHoldsNothing", async () => {
    const { clock, locks, tab, screenIn, times } = await tabs();
    const a = screenIn(tab()), b = screenIn(tab());
    b.setShown(true); b.setShown(false); await settle();                                      // the lock was free, and came for nobody
    expect([b.view.get(), locks.held("pane"), times]).toEqual([AWAY, FREE, []]);
    a.setShown(true); await settle();
    b.setShown(true); b.setShown(false); await settle();                                      // a holds
    expect([b.view.get(), a.view.get().turn, locks.held("pane")]).toEqual([AWAY, "reading", HELD]);
    await clock.advance(2_000);
    expect(times.map((t) => t - T0)).toEqual([0, 2_000]);                                     // a still reads
    b.setShown(true); await settle();
    expect(b.view.get().turn).toBe("elsewhere");
    void b.showHere(); b.close(); await settle();                                             // b goes before a has let go
    expect([b.view.get(), a.view.get().turn, locks.held("pane")]).toEqual([AWAY, "elsewhere", FREE]);
    a.close(); await settle();
    expect(locks.held("pane").exclusive).toBe(0);
    await clock.advance(10_000);
    expect([times.length, clock.pending, b.view.get()]).toEqual([2, 0, AWAY]);
  });

  // W7's Task 26 (W4's parked two-window case): a window that never held
  // the lock knew nothing of the view that did, read at once within hera's
  // gap of that view's last read, and met hera's 429. Each read is now told
  // on the channel, so a window that finds the lock free waits what is left
  // of the hand-over since the latest read it knows of, another window's
  // among them: no two reads of the device are less than hera's second
  // apart, whichever window made them (C3.2).
  it("aViewWaitsOutTheGapSinceAnotherWindowsRead", async () => {
    const { clock, locks, tab, screenIn, times } = await tabs();
    const a = screenIn(tab()), b = screenIn(tab());
    a.setShown(true); await settle();
    await clock.advance(2_300);                                                               // a read at 0 and at 2,000
    a.setShown(false); await settle();                                                        // the first window leaves the pane, 300 ms after its last read
    expect(locks.held("pane")).toEqual(FREE);
    await clock.advance(200);
    b.setShown(true); await settle();                                                         // the second, which never held, opens it 500 ms after that read
    expect([b.view.get().turn, b.view.get().elsewhere, b.view.get().drawn, locks.held("pane")]).toEqual(["reading", null, null, HELD]);
    await clock.advance(PANE_HANDOVER_MS - 500 - 1);
    expect(times.map((t) => t - T0)).toEqual([0, 2_000]);                                     // nothing inside the gap
    await clock.advance(1);
    expect([b.view.get().drawn, times.map((t) => t - T0)]).toEqual([{ text: TEXT, cut: false }, [0, 2_000, 2_000 + PANE_HANDOVER_MS]]);
    await clock.advance(2_000);                                                               // and every 2 s from there
    expect(times.map((t) => t - T0)).toEqual([0, 2_000, 2_000 + PANE_HANDOVER_MS, 4_000 + PANE_HANDOVER_MS]);
    b.setShown(false); await settle();
    await clock.advance(PANE_HANDOVER_MS);
    a.setShown(true); await settle();                                                         // the whole gap after the second window's last read: at once
    expect(times.at(-1)).toBe(T0 + 4_000 + 2 * PANE_HANDOVER_MS);
    const at = times.map((t) => t - T0);
    expect(at.slice(1).map((t, i) => t - (at[i] ?? 0)).filter((gap) => gap < PANE_HANDOVER_MS)).toEqual([]);
    a.close(); b.close(); await settle();
    expect([locks.held("pane"), clock.pending]).toEqual([FREE, 0]);
  });

  // The channel is every tab's, for whatever the tabs tell each other: only
  // `{"t":"pane","op":"take"}` is a take, and only the tab that holds the
  // lock acts on one.
  it("aMessageOfAnotherShapeAndATakeHeardByANonHolderChangeNothing", async () => {
    const { clock, locks, channel, tab, screenIn, times } = await tabs();
    const a = screenIn(tab()), b = screenIn(tab()), c = screenIn(tab());
    a.setShown(true); await settle(); b.setShown(true); c.setShown(true); await settle();
    const other = channel.port();
    for (const message of [{ t: "touch", at: T0 }, "take", { t: "pane", op: "give" }, { t: "pane" }, { op: "take" }, { t: "take", op: "pane" }, ["pane", "take"], null, 1, true] as JsonValue[])
      other.post(message);
    await settle();
    await clock.advance(2_000);
    expect([a.view.get().turn, b.view.get().turn, c.view.get().turn, locks.held("pane")]).toEqual(["reading", "elsewhere", "elsewhere", HELD]);
    expect(times.map((t) => t - T0)).toEqual([0, 2_000]);                                     // a still reads
    void b.showHere(); await settle();                                                        // a real take, which c hears too
    expect([a.view.get().turn, b.view.get().turn, c.view.get()]).toEqual(["elsewhere", "reading", { ...AWAY, turn: "elsewhere", elsewhere: ELSEWHERE }]);
    await clock.advance(PANE_HANDOVER_MS);
    expect([times.map((t) => t - T0), locks.held("pane")]).toEqual([[0, 2_000, 2_000 + PANE_HANDOVER_MS], HELD]);
    other.post(TAKE); await settle();                                                         // and a take from a tab that shows no pane
    expect([a.view.get().turn, b.view.get().turn, c.view.get().turn, locks.held("pane")]).toEqual(["elsewhere", "elsewhere", "elsewhere", FREE]);
  });

  // A tab that is closed, reloaded or discarded hears no take, and the
  // browser lets its lock go: it goes to the view that waits for it.
  it("aHolderTabThatIsClosedLetsTheLockGoToAWaitingTakeOver", async () => {
    const { clock, locks, tab, screenIn, times } = await tabs();
    const closing = closableTab(locks), a = screenIn(tab({ locks: closing.port, channel: deaf() })), b = screenIn(tab());
    a.setShown(true); await settle(); b.setShown(true); await settle();
    void b.showHere(); await settle();
    expect([a.view.get().turn, b.view.get().turn, b.view.get().elsewhere, locks.held("pane")]).toEqual(["reading", "elsewhere", ELSEWHERE, HELD]);   // b waits
    closing.close(); await settle();
    expect([b.view.get().turn, locks.held("pane")]).toEqual(["reading", HELD]);
    a.close();                                                                                // a closed page runs nothing more
    await clock.advance(PANE_HANDOVER_MS + 2_000);
    expect(times.map((t) => t - T0)).toEqual([0, PANE_HANDOVER_MS, PANE_HANDOVER_MS + 2_000]);
  });
});

describe("the lease's rule (7.8)", () => {
  // Rule 1 and E23: a viewer of the tab that holds displaces the holder,
  // which is told `here` once its signal has aborted, and is granted under
  // the same hold with the hand-over's wait; the holder that goes hands the
  // pane back to the viewer displaced last, and the lock goes when nobody of
  // the tab wants it.
  it("aViewerOfTheHoldingTabIsGrantedUnderTheSameHoldAndTheDisplacedOneAfterIt", async () => {
    const { locks, tab } = await tabs();
    const asked = counted(locks.port()), lease = tab({ locks: asked.port }), first = viewer(), second = viewer(), third = viewer();
    await lease.enter(first.viewer);
    expect([first.calls, first.signal()?.aborted, locks.held("pane")]).toEqual([["granted 0"], false, HELD]);
    await lease.enter(first.viewer);                                                          // the holder asks again: nothing changes
    expect([first.calls, first.signal()?.aborted]).toEqual([["granted 0"], false]);
    const firstSignal = first.signal();
    await lease.enter(second.viewer);
    expect([first.calls, firstSignal?.aborted, second.calls]).toEqual([["granted 0", "refused here"], true, [WHOLE]]);
    await lease.takeOver(third.viewer);                                                       // Show it here in the tab that holds is as enter
    expect([second.calls, second.signal()?.aborted, third.calls]).toEqual([[WHOLE, "refused here"], true, [WHOLE]]);
    lease.leave(third.viewer);
    expect([third.calls, third.signal()?.aborted, second.calls, first.calls]).toEqual([[WHOLE], true, [WHOLE, "refused here", WHOLE],
      ["granted 0", "refused here"]]);
    lease.leave(first.viewer);                                                                // one that waited its turn goes: nothing changes
    expect([second.calls.length, second.signal()?.aborted, locks.held("pane")]).toEqual([3, false, HELD]);
    lease.leave(second.viewer); await settle();
    expect([second.signal()?.aborted, locks.held("pane"), asked.asked()]).toEqual([true, FREE, 1]);
    lease.leave(second.viewer);                                                               // and going twice is going once
    expect(second.calls.length).toBe(3);
  });

  // Two viewers of a tab that ask before the answer came share the one
  // request: the newer one is granted, the older one is told `here`. Where
  // another tab holds, both are told `elsewhere`, and a viewer that asks
  // again asks the lock again.
  it("viewersThatEnterBeforeTheAnswerShareOneRequest", async () => {
    const { locks, tab } = await tabs();
    const asked = counted(locks.port()), lease = tab({ locks: asked.port }), first = viewer(), second = viewer();
    void lease.enter(first.viewer); void lease.enter(second.viewer); await settle();
    expect([first.calls, second.calls, asked.asked(), locks.held("pane")]).toEqual([["refused here"], ["granted 0"], 1, HELD]);
    const other = counted(locks.port()), elsewhere = tab({ locks: other.port }), third = viewer(), fourth = viewer();
    void elsewhere.enter(third.viewer); void elsewhere.enter(fourth.viewer); await settle();
    expect([third.calls, fourth.calls, other.asked()]).toEqual([["refused elsewhere"], ["refused elsewhere"], 1]);
    await elsewhere.enter(third.viewer);                                                      // still held: told nothing new
    expect([third.calls, other.asked()]).toEqual([["refused elsewhere"], 2]);
    lease.leave(first.viewer); lease.leave(second.viewer); await settle();
    await elsewhere.enter(third.viewer);                                                      // free now
    expect([third.calls, fourth.calls, other.asked(), locks.held("pane")]).toEqual([["refused elsewhere", "granted 0"], ["refused elsewhere", "refused here"], 3, HELD]);
  });

  // A tab that lets the lock go holds it a moment longer: a browser frees a
  // lock only once the promise its callback returned has settled. A viewer
  // that enters in that moment, with no turn of the loop between the leaving
  // and the entering, is no other window's: the tab asks once its own hold
  // is free, and the viewer reads, the hand-over's wait after it was
  // granted, since the view that let go may have read a moment before. Two
  // that enter then share the one request and its wait, one that goes again
  // before the lock is free is told nothing, and so is one whose pairing
  // ends then; the lock that comes for nobody is let go. A viewer that
  // enters once the hold is free asks a free lock, and waits the whole of
  // it all the same, the tab having let go that very moment (the case after
  // this one holds the gap's two ends).
  it("aViewerThatEntersAsItsOwnTabLetsGoIsGrantedOnceTheLockIsFree", async () => {
    const { locks, tab } = await tabs();
    const asked = counted(locks.port()), lease = tab({ locks: asked.port }), first = viewer(), second = viewer(), third = viewer();
    await lease.enter(first.viewer);
    lease.leave(first.viewer);
    await lease.enter(second.viewer);                                                         // the tab's own hold is still on its way out
    expect([first.calls, first.signal()?.aborted, second.calls, asked.asked(), locks.held("pane")]).toEqual([["granted 0"], true, [WHOLE], 2, HELD]);
    lease.leave(second.viewer);
    void lease.enter(second.viewer); void lease.enter(third.viewer); await settle();
    expect([second.calls, third.calls, asked.asked(), locks.held("pane")]).toEqual([[WHOLE, "refused here"], [WHOLE], 3, HELD]);
    lease.leave(second.viewer); lease.leave(third.viewer);
    void lease.enter(second.viewer); lease.leave(second.viewer); await settle();              // gone again before the lock was free
    expect([second.calls.length, third.signal()?.aborted, asked.asked(), locks.held("pane")]).toEqual([2, true, 4, FREE]);
    await lease.enter(third.viewer);                                                          // the lock is free by now: asked, and granted with the wait still
    lease.leave(third.viewer);
    void lease.enter(second.viewer); lease.stop(); await settle();                            // the pairing ends before the lock was free
    expect([second.calls.length, third.calls, locks.held("pane")]).toEqual([2, [WHOLE, WHOLE], FREE]);
  });

  // The tab remembers when it last let the lock go (C3.2: never two captures
  // of the device within a second, whoever read last). A viewer that enters
  // within the hand-over's wait of that moment finds the lock free and is
  // granted it with what is left of that wait: the view that let go may have
  // read a moment before it went, and no longer ago. At the wait's end, and
  // after it, a viewer granted a free lock reads at once. A tab whose pane
  // another window took has let the lock go too. What the tab cannot know is
  // left as it was: a tab that did not hold reads at once under a lock it
  // finds free, however lately another window let it go.
  it("aViewerThatEntersWithinTheGapOfItsTabsLettingGoWaitsOutItsRest", async () => {
    const { clock, locks, tab } = await tabs();
    const lease = tab(), other = tab(), first = viewer(), second = viewer(), third = viewer(), fourth = viewer(), there = viewer();
    await lease.enter(first.viewer);
    await clock.advance(2_100);
    lease.leave(first.viewer); await settle();                                                // let go at 2,100, and free by now
    expect([first.calls, locks.held("pane")]).toEqual([["granted 0"], FREE]);
    await clock.advance(PANE_HANDOVER_MS - 1);
    await lease.enter(second.viewer);                                                         // 1 ms short of the gap: that 1 ms is waited
    expect([second.calls, locks.held("pane")]).toEqual([["granted 1"], HELD]);
    lease.leave(second.viewer); await settle();                                               // let go again
    await clock.advance(PANE_HANDOVER_MS);
    await lease.enter(third.viewer);                                                          // the gap has passed
    expect(third.calls).toEqual(["granted 0"]);
    void other.takeOver(there.viewer); await settle();                                        // another window takes the pane: this tab lets go
    expect([third.calls, third.signal()?.aborted, there.calls]).toEqual([["granted 0", "refused elsewhere"], true, ["refused elsewhere", WHOLE]]);
    await clock.advance(PANE_HANDOVER_MS - 1);
    other.leave(there.viewer); await settle();                                                // and leaves it 1 ms short of the gap later
    expect(locks.held("pane")).toEqual(FREE);
    await other.enter(there.viewer);                                                          // itself again, at the moment it let go: the whole of it
    expect(there.calls.at(-1)).toBe(WHOLE);
    other.leave(there.viewer); await settle();
    lease.leave(third.viewer);
    await lease.enter(fourth.viewer);                                                         // the first tab, 1 ms short of the gap after ITS letting go: it cannot know of the other's
    expect([fourth.calls, locks.held("pane")]).toEqual([["granted 1"], HELD]);
    lease.leave(fourth.viewer); await settle();
    await clock.advance(PANE_HANDOVER_MS);
    other.leave(there.viewer);
    await other.enter(there.viewer); other.leave(there.viewer); await settle();               // the other window reads at once, and goes
    expect(there.calls.at(-1)).toBe("granted 0");
    await lease.enter(fourth.viewer);                                                         // the first tab let go a gap ago: it reads at once, on the other's heels
    expect([fourth.calls.at(-1), locks.held("pane")]).toEqual(["granted 0", HELD]);
  });

  // W7's Task 26: the lease's own part of the case above. A read is told to
  // the tab's lease as it is asked (`reading`), which posts
  // `{"t":"pane-read","at":<milliseconds>}` and notes the moment; a lease
  // that hears one keeps the latest. A viewer granted a lock that was free
  // waits what is left of the hand-over since the latest moment a view may
  // have read: its tab's last letting go, or the latest read known, this
  // window's or another's. A time ahead of the clock waits the whole of it
  // and never longer, as a clock set back does; a message of another shape
  // is not this one; and a tab that hears nothing reads at once, as before.
  it("aLeaseKeepsTheLatestReadItHearsOfAndWaitsOutItsRest", async () => {
    const { clock, locks, channel, tab } = await tabs();
    const reader = tab(), lease = tab(), heard: JsonValue[] = [];
    channel.port().subscribe((message) => heard.push(message));
    const there = viewer(), here = viewer();
    const entersAfter = async (ms: number): Promise<string | undefined> => {
      await clock.advance(ms);
      await lease.enter(here.viewer);
      const told = here.calls.at(-1);
      lease.leave(here.viewer); await settle();
      await clock.advance(10 * PANE_HANDOVER_MS);                                             // its own letting go is long past at the next asking
      return told;
    };
    await reader.enter(there.viewer);
    await clock.advance(5_000);
    reader.reading(); await settle();                                                         // another window reads, and says when
    expect(heard).toEqual([{ t: "pane-read", at: T0 + 5_000 }]);
    reader.leave(there.viewer); await settle();
    expect(locks.held("pane")).toEqual(FREE);
    expect(await entersAfter(500)).toBe("granted " + String(PANE_HANDOVER_MS - 500));
    // The latest read told is the one counted from, and at the gap's end nothing is waited.
    reader.reading(); await clock.advance(300); reader.reading(); await settle();
    expect(await entersAfter(PANE_HANDOVER_MS - 1)).toBe("granted 1");
    reader.reading(); await settle();
    expect(await entersAfter(PANE_HANDOVER_MS)).toBe("granted 0");
    // An earlier read told after a later one moves nothing back.
    const other = channel.port();
    reader.reading(); await settle();
    other.post({ t: "pane-read", at: clock.now() - 60_000 }); await settle();
    expect(await entersAfter(250)).toBe("granted " + String(PANE_HANDOVER_MS - 250));
    // A time ahead of this window's clock says nothing of how long ago it was: the whole hand-over, and never longer.
    other.post({ t: "pane-read", at: clock.now() + 3_600_000 }); await settle();
    expect(await entersAfter(0)).toBe(WHOLE);
    // A message of another shape is not a read told.
    const quiet = tab();
    for (const message of [{ t: "pane-read" }, { t: "pane-read", at: "now" }, { t: "pane-read", at: null }, { t: "pane", at: clock.now() }, { t: "read", at: clock.now() },
      ["pane-read", clock.now()], "pane-read", null] as JsonValue[]) other.post(message);
    await settle();
    await quiet.enter(here.viewer);
    expect(here.calls.at(-1)).toBe("granted 0");
    quiet.leave(here.viewer); await settle();
    // A tab that hears nothing knows of no read but its own, and reads at once under a lock it finds free.
    const alone = tab({ channel: deaf() });
    reader.reading(); await settle();
    await alone.enter(here.viewer);
    expect([here.calls.at(-1), locks.held("pane")]).toEqual(["granted 0", HELD]);
    alone.leave(here.viewer); await settle();
    // A lease that was stopped tells nothing more.
    const told = heard.length;
    reader.stop(); reader.reading(); await settle();
    expect(heard.length).toBe(told);
  });

  // P1 of the fix wave: a lease counts its own making as a letting go. The
  // document before this one, the page before a reload among them, can have
  // read no later than the moment this lease was made, so a viewer of a page
  // just loaded waits what is left of the gap since then, and reads at once
  // only when the whole of it has passed.
  it("aLeaseJustMadeWaitsOutTheGapBeforeItsFirstRead", async () => {
    for (const [after, wait] of [[0, PANE_HANDOVER_MS], [400, PANE_HANDOVER_MS - 400], [PANE_HANDOVER_MS - 1, 1], [PANE_HANDOVER_MS, 0], [PANE_HANDOVER_MS + 5_000, 0]] as const) {
      const { clock, locks, tab } = await tabs();
      const lease = tab({ justLoaded: true }), only = viewer();
      await clock.advance(after);
      await lease.enter(only.viewer);
      expect([only.calls, locks.held("pane")], String(after)).toEqual([["granted " + String(wait)], HELD]);
    }
  });

  // A pane left and the next opened a second later, as the inspector's rest
  // has it (INSPECTOR_REST_MS): the lock is free, and the viewer waits only
  // what is left of the gap since the tab let go, a quarter second, not a
  // whole hand-over more.
  it("aPaneOpenedAfterAnotherWasLeftWaitsOnlyTheRest", async () => {
    const { clock, locks, tab } = await tabs();
    const lease = tab(), first = viewer(), second = viewer(), third = viewer();
    await lease.enter(first.viewer);
    await clock.advance(2_100);
    lease.leave(first.viewer); await settle();                                                // left at T
    expect(locks.held("pane")).toEqual(FREE);
    await clock.advance(1_000);
    await lease.enter(second.viewer);                                                         // the next enters at T + 1,000
    expect(second.calls).toEqual(["granted " + String(PANE_HANDOVER_MS - 1_000)]);
    expect(PANE_HANDOVER_MS - 1_000).toBe(250);
    lease.leave(second.viewer); await settle();
    await lease.enter(third.viewer);                                                          // and one that enters the moment the tab let go, the whole of it
    expect(third.calls).toEqual([WHOLE]);
  });

  // A clock that was set back since the tab let go says nothing of how long
  // ago that was: the viewer waits the whole hand-over, and never longer.
  it("aClockSetBackWaitsTheWholeHandOver", async () => {
    const { clock, locks } = await tabs();
    let back = 0;
    const lease = new PaneLease({ locks: locks.port(), channel: new TestChannel().port(), now: () => clock.now() - back });
    await clock.advance(10 * PANE_HANDOVER_MS);
    const first = viewer(), second = viewer();
    await lease.enter(first.viewer);
    expect(first.calls).toEqual(["granted 0"]);
    lease.leave(first.viewer); await settle();                                                // let go at 12,500
    back = 60_000;                                                                            // the clock now reads a minute before that
    await lease.enter(second.viewer);
    expect([second.calls, locks.held("pane")]).toEqual([[WHOLE], HELD]);
    // And a clock that reads no number waits the whole of it too: nothing is read at once on its word.
    lease.leave(second.viewer); await settle();
    back = Number.NaN;
    const third = viewer();
    await lease.enter(third.viewer);
    expect(third.calls).toEqual([WHOLE]);
  });

  // The hand-over is hera's second for a device's captures (the gateway's
  // limits.py: PANE_GAP_PER_MINUTE = 60, a bucket of one, so one capture a
  // second) and a margin over it: two requests sent exactly a second apart
  // can reach hera less than a second apart.
  it("theHandOverIsLongerThanHerasSecond", () => {
    const HERAS_GAP_MS = 60_000 / 60;
    expect(PANE_HANDOVER_MS).toBeGreaterThan(HERAS_GAP_MS);
    expect(PANE_HANDOVER_MS).toBe(1_250);
  });

  // E23 keeps `elsewhere` for a view of another window, and it stays true
  // of the same moment: where another window's take-over waited for the
  // lock this tab lets go, the lock goes to it, and the viewer that enters
  // here is told so.
  it("aViewerThatEntersAsItsTabLetsGoToAWaitingWindowIsToldElsewhere", async () => {
    const { locks, tab } = await tabs();
    const lease = tab({ channel: deaf() }), first = viewer(), second = viewer(), there = viewer();
    await lease.enter(first.viewer);
    void tab().takeOver(there.viewer); await settle();                                        // it waits: this tab hears no take
    expect([there.calls, locks.held("pane")]).toEqual([["refused elsewhere"], HELD]);
    lease.leave(first.viewer);
    await lease.enter(second.viewer); await settle();
    expect([second.calls, there.calls, locks.held("pane")]).toEqual([["refused elsewhere"], ["refused elsewhere", WHOLE], HELD]);
  });

  // Show it here in that moment waits for the lock as a take-over does, and
  // has it once the tab's own hold is free.
  it("aTakeOverAsItsOwnTabLetsGoHasTheLockOnceItIsFree", async () => {
    const { locks, tab } = await tabs();
    const asked = counted(locks.port()), lease = tab({ locks: asked.port }), first = viewer(), second = viewer();
    await lease.enter(first.viewer);
    lease.leave(first.viewer);
    await lease.takeOver(second.viewer);
    expect([second.calls.at(-1), second.signal()?.aborted, asked.asked(), locks.held("pane")]).toEqual([WHOLE, false, 2, HELD]);
  });

  // Rule 3: a take-over posts the take and waits for the lock, and until it
  // comes the viewer stays refused. A second one while the first waits posts
  // again, asks the lock nothing more, and changes only who is wanted.
  it("aSecondTakeOverWhileOneWaitsPostsAgainAndChangesOnlyWhoIsWanted", async () => {
    const { locks, channel, tab } = await tabs();
    const holding = tab({ channel: deaf() }), holder = viewer();
    await holding.enter(holder.viewer);
    const heard: JsonValue[] = [];
    channel.port().subscribe((message) => heard.push(message));
    const asked = counted(locks.port()), lease = tab({ locks: asked.port }), first = viewer(), second = viewer();
    void lease.takeOver(first.viewer); await settle();                                        // a viewer told nothing yet is told where the pane is
    expect([first.calls, heard, asked.asked()]).toEqual([["refused elsewhere"], [TAKE], 1]);
    void lease.takeOver(second.viewer); void lease.takeOver(second.viewer); await settle();
    expect([first.calls, second.calls, heard, asked.asked(), locks.held("pane")]).toEqual([["refused elsewhere"], ["refused elsewhere"], [TAKE, TAKE, TAKE], 1, HELD]);
    holding.leave(holder.viewer); await settle();
    expect([first.calls, second.calls, locks.held("pane")]).toEqual([["refused elsewhere", "refused here"], ["refused elsewhere", WHOLE], HELD]);
    lease.leave(second.viewer);
    expect([first.calls.at(-1), asked.asked(), locks.held("pane")]).toEqual([WHOLE, 1, HELD]);
    lease.leave(first.viewer); await settle();
    expect(locks.held("pane")).toEqual(FREE);
  });

  // A take-over begun while the tab's first asking is on its way waits for
  // that answer: where it was a refusal, the take is posted then; where the
  // lock came, nothing is posted, and the viewer reads under that hold.
  it("aTakeOverBegunBeforeTheFirstAnswerWaitsForIt", async () => {
    const { locks, channel, tab } = await tabs();
    const heard: JsonValue[] = [];
    channel.port().subscribe((message) => heard.push(message));
    const free = counted(locks.port()), alone = tab({ locks: free.port }), only = viewer();
    void alone.enter(only.viewer); void alone.takeOver(only.viewer); await settle();
    expect([only.calls, heard, free.asked(), locks.held("pane")]).toEqual([["granted 0"], [], 1, HELD]);
    const asked = counted(locks.port()), lease = tab({ locks: asked.port }), late = viewer();
    void lease.enter(late.viewer); void lease.takeOver(late.viewer); await settle();
    expect([late.calls, heard, asked.asked()]).toEqual([["refused elsewhere", WHOLE], [TAKE], 2]);
    expect([only.calls, only.signal()?.aborted, locks.held("pane")]).toEqual([["granted 0", "refused elsewhere"], true, HELD]);
  });

  // While a take-over waits, the pane is elsewhere for every viewer of the
  // tab: one that enters is told so, with no asking of its own, and when the
  // lock comes the tab's newest viewer reads, as it would have by entering a
  // moment later.
  it("aViewerThatEntersWhileATakeOverWaitsIsRefusedUntilTheLockComes", async () => {
    const { locks, tab } = await tabs();
    const holding = tab({ channel: deaf() }), holder = viewer();
    await holding.enter(holder.viewer);
    const asked = counted(locks.port()), lease = tab({ locks: asked.port }), taking = viewer(), newer = viewer();
    void lease.takeOver(taking.viewer); await settle();
    await lease.enter(newer.viewer);
    expect([taking.calls, newer.calls, asked.asked()]).toEqual([["refused elsewhere"], ["refused elsewhere"], 1]);
    holding.leave(holder.viewer); await settle();
    expect([taking.calls, newer.calls, locks.held("pane")]).toEqual([["refused elsewhere", "refused here"], ["refused elsewhere", WHOLE], HELD]);
  });

  // Rule 4, for every viewer of the tab that hears the take: the holder's
  // signal aborts, and it and the viewers under it are told `elsewhere`,
  // since the pane is in another window now for each of them.
  it("aTakeTellsEveryViewerOfTheHoldingTabThatThePaneIsElsewhere", async () => {
    const { locks, tab } = await tabs();
    const lease = tab(), under = viewer(), top = viewer(), there = viewer();
    await lease.enter(under.viewer); await lease.enter(top.viewer);
    void tab().takeOver(there.viewer); await settle();
    expect([under.calls, top.calls, top.signal()?.aborted, there.calls, locks.held("pane")]).toEqual([["granted 0", "refused here", "refused elsewhere"],
      [WHOLE, "refused elsewhere"], true, ["refused elsewhere", WHOLE], HELD]);
  });

  // E4: what a viewer throws is handed to `onFault` and stops nothing. The
  // next viewer is still granted, in the same tab and in another, and the
  // lock is let go and held as if nothing had been thrown.
  it("aViewerThatThrowsStopsNeitherTheNextViewerNorTheLock", async () => {
    const { locks, tab, faults } = await tabs();
    const lease = tab(), failing = viewer("refused"), next = viewer(), there = viewer(), last = viewer("granted");
    await lease.enter(failing.viewer);
    await lease.enter(next.viewer);                                                           // `refused("here")` throws
    expect([failing.calls, next.calls, faults, locks.held(LOCK_PANE)]).toEqual([["granted 0", "refused here"], [WHOLE], [failing.thrown], HELD]);
    const other = tab();
    void other.takeOver(there.viewer); await settle();                                        // `refused("elsewhere")` throws
    expect([failing.calls.at(-1), next.calls, there.calls, faults, locks.held(LOCK_PANE)]).toEqual(["refused elsewhere", [WHOLE, "refused elsewhere"],
      ["refused elsewhere", WHOLE], [failing.thrown, failing.thrown], HELD]);
    other.leave(there.viewer); await settle();
    expect(locks.held(LOCK_PANE)).toEqual(FREE);
    await other.enter(last.viewer);                                                           // `granted` throws: the tab holds for it all the same
    // With the hand-over's wait: the tab let the lock go that very moment.
    expect([last.calls, faults.at(-1), faults.length, locks.held(LOCK_PANE)]).toEqual([[WHOLE], last.thrown, 3, HELD]);
    other.leave(last.viewer); await settle();
    expect([last.signal()?.aborted, locks.held(LOCK_PANE)]).toEqual([true, FREE]);
  });

  // A fault's own sink that throws stops nothing either: the viewers are
  // told and the lock is held and let go as if it had kept quiet.
  it("anOnFaultThatThrowsStopsNothing", async () => {
    const { clock, locks, channel } = await tabs();
    const lease = new PaneLease({ locks: locks.port(), channel: channel.port(), now: clock.now, onFault: () => { throw new Error("a sink that throws"); } });
    const failing = viewer("refused"), next = viewer("granted");
    await lease.enter(failing.viewer); await lease.enter(next.viewer);
    // The lease was made this moment, so its first viewer waits the whole hand-over too.
    expect([failing.calls, next.calls, locks.held(LOCK_PANE)]).toEqual([[WHOLE, "refused here"], [WHOLE], HELD]);
    channel.port().post(TAKE); await settle();
    expect([failing.calls.at(-1), next.calls.at(-1), next.signal()?.aborted, locks.held(LOCK_PANE)]).toEqual(["refused elsewhere", "refused elsewhere", true, FREE]);
  });

  // A browser that refuses the request itself holds nothing for the tab:
  // the refusal is handed to `onFault`, the viewer is told the pane is not
  // this tab's to read, and a take-over that meets the same ends as quietly.
  it("aRequestTheBrowserRefusesLeavesThePaneElsewhere", async () => {
    const { tab, faults } = await tabs();
    const refusedBy = new Error("the browser refused the request");
    const lease = tab({ locks: { request: () => Promise.reject(refusedBy) } }), only = viewer();
    await lease.enter(only.viewer);
    expect([only.calls, faults]).toEqual([["refused elsewhere"], [refusedBy]]);
    await lease.takeOver(only.viewer);
    expect([only.calls, faults]).toEqual([["refused elsewhere"], [refusedBy, refusedBy]]);
  });

  // Rule 5: the pairing ended. Whoever holds is ended as by leaving and told
  // nothing, a lock that comes afterwards for one that waited is let go at
  // once, the tab listens no more, and a viewer that asks afterwards is told
  // nothing and asks the lock nothing.
  it("stopEndsTheHoldTheWaitAndTheListening", async () => {
    const { locks, channel, tab } = await tabs();
    const port = channel.port();
    let ended = 0;
    const listening: ChannelPort = { post: port.post, subscribe: (listener) => { const end = port.subscribe(listener); return () => { ended += 1; end(); }; } };
    const asked = counted(locks.port()), lease = tab({ locks: asked.port, channel: listening }), held = viewer(), late = viewer();
    await lease.enter(held.viewer);
    lease.stop(); await settle();
    expect([held.calls, held.signal()?.aborted, locks.held("pane"), ended]).toEqual([["granted 0"], true, FREE, 1]);
    await lease.enter(late.viewer); await lease.takeOver(late.viewer); lease.leave(late.viewer); lease.stop();
    expect([late.calls, asked.asked(), ended]).toEqual([[], 1, 1]);

    const holding = tab({ channel: deaf() }), holder = viewer(), waiting = tab(), waiter = viewer();
    await holding.enter(holder.viewer);
    void waiting.takeOver(waiter.viewer); await settle();
    waiting.stop();
    holding.leave(holder.viewer); await settle();                                             // the lock comes to the tab that stopped
    expect([waiter.calls, locks.held("pane")]).toEqual([["refused elsewhere"], FREE]);
  });
});

describe("what a pane's screen draws (S6.9, 7.8)", () => {
  // The command Copy puts on the clipboard needs the session's host: until
  // it is known there is none. The host is read at each asking, so a host
  // learned later gives the command at the next one, whatever the view
  // holds: the view says nothing of Copy, and the screen asks `attach()` at
  // each drawing (P2 of the fix wave).
  it("theAttachCommandWaitsForTheHost", async () => {
    const { tab, screenIn } = await tabs();
    const unknown = screenIn(tab(), IDS.ares, () => null);
    expect(unknown.attach()).toBeNull();
    const known = screenIn(tab(), IDS.ares, () => "andoria-08");
    expect(known.attach()).toBe("ssh -t andoria-08 agent-deck session attach " + IDS.ares);
    expect(screenIn(tab()).attach()).toBe("agent-deck session attach " + IDS.ares);
    // A host learned later is read at the asking, with no change of the view between, and one that is lost again gives none.
    let host: string | null = null;
    const learning = screenIn(tab(), IDS.ares, () => host), views: PaneScreenView[] = [];
    learning.view.subscribe((view) => views.push(view));
    expect(learning.attach()).toBeNull();
    host = "clio";
    expect([learning.attach(), views]).toEqual(["ssh -t clio agent-deck session attach " + IDS.ares, []]);
    host = null;
    expect(learning.attach()).toBeNull();
    // The view holds nothing of it.
    expect(Object.keys(learning.view.get()).sort()).toEqual(["asOf", "drawn", "elsewhere", "line", "turn"]);
    learning.close();
  });

  // Before it is shown a view is away and draws nothing. A read that fails
  // shows the model's line, under the turn as it is; a capture whose time
  // cannot be read is drawn without one.
  it("theViewIsTheModelsTextItsTimeAndItsLine", async () => {
    const { f, clock, tab, screenIn } = await tabs();
    const a = screenIn(tab());
    expect(a.view.get()).toEqual(AWAY);
    f.on("GET", "/v1/sessions/" + IDS.ares + "/pane", { status: 502, text: "<html><body>502 Bad Gateway</body></html>" });
    a.setShown(true); await settle();
    expect(a.view.get()).toEqual({ turn: "reading", drawn: null, asOf: null, line: OFFLINE_LINE, elsewhere: null });
    f.on("GET", "/v1/sessions/" + IDS.ares + "/pane", { status: 200, json: paneBody(IDS.ares, "a\u001b[31mb\n", "2026-11-07T08:01:02.999Z") });
    await clock.advance(2_000);
    expect(a.view.get()).toEqual({ turn: "reading", drawn: { text: "a\uFFFD[31mb\n", cut: false }, asOf: "as of 00:01:02", line: null, elsewhere: null });
    a.close();

    const pane = new PaneModel({ call: () => Promise.resolve({ type: "unsent" }), sessionId: IDS.ares, sleep: clock.sleep, offlineLine: () => OFFLINE_LINE });
    const planted = new PaneScreenModel({ pane, lease: tab(), sessionId: IDS.ares, host: () => "hera", mayRead: () => true, timeZone: "America/Los_Angeles" });
    pane.state.set({ text: "kept", capturedAt: "yesterday", line: null });
    expect(planted.view.get()).toEqual({ turn: "away", drawn: { text: "kept", cut: false }, asOf: null, line: null, elsewhere: null });
    planted.close();
  });

  // W7's Task 26 (W4's parked `a failure's line stays on a pane under
  // elsewhere and away`): the pane's model keeps the line of a read that
  // failed until a read works, through the forgetting of its text too. The
  // view hands it on only while its turn is `reading`: a view that another
  // window reads in place of says that alone, and one that is away draws
  // nothing.
  it("noFailureLineStandsUnderTheOtherWindowLine", async () => {
    const { f, clock, tab, screenIn } = await tabs();
    const lease = tab(), a = screenIn(lease), b = screenIn(tab()), inspector = screenIn(lease, IDS.andoria, () => "andoria-08");
    f.on("GET", "/v1/sessions/" + IDS.ares + "/pane", { status: 502, text: "<html><body>502 Bad Gateway</body></html>" });
    a.setShown(true); await settle();
    expect(a.view.get()).toEqual({ turn: "reading", drawn: null, asOf: null, line: OFFLINE_LINE, elsewhere: null });
    // Another window takes the pane: this view says where the pane is, and nothing of its own last read.
    b.setShown(true); await settle(); void b.showHere(); await settle();
    expect(a.view.get()).toEqual({ ...AWAY, turn: "elsewhere", elsewhere: ELSEWHERE });
    // Taken back, it reads again, and the line stands until a read works.
    void a.showHere(); await settle();
    expect(a.view.get()).toEqual({ turn: "reading", drawn: null, asOf: null, line: OFFLINE_LINE, elsewhere: null });
    // Displaced by another view of its own tab, and hidden: away, with no line.
    inspector.setShown(true); await settle();
    expect([a.view.get(), inspector.view.get().turn]).toEqual([AWAY, "reading"]);
    inspector.setShown(false); await settle();
    await clock.advance(PANE_HANDOVER_MS);
    expect(a.view.get()).toEqual({ turn: "reading", drawn: null, asOf: null, line: OFFLINE_LINE, elsewhere: null });
    a.setShown(false);
    expect(a.view.get()).toEqual(AWAY);
    a.close(); b.close(); inspector.close();
  });

  // E22: a purge is as a hiding. The text is dropped, the run ends, the
  // lease is left, and the view reads again only once it is shown again:
  // here a hand-over's wait after the purge, so at once, the tab's letting
  // go being that old (a view shown again within it is the case after this).
  it("aPurgeDropsTheTextEndsTheRunAndLeavesTheLease", async () => {
    const { clock, locks, tab, screenIn, times } = await tabs();
    const a = screenIn(tab());
    a.setShown(true); await settle();
    expect(a.view.get().drawn).toEqual({ text: TEXT, cut: false });
    a.purged();
    expect(a.view.get()).toEqual(AWAY);
    await settle();
    expect([locks.held("pane"), clock.pending]).toEqual([FREE, 0]);
    await clock.advance(PANE_HANDOVER_MS);
    a.setShown(true); await settle();                                                         // shown again, as a screen says at each change
    expect([a.view.get().turn, a.view.get().drawn, times.length, locks.held("pane")]).toEqual(["reading", { text: TEXT, cut: false }, 2, HELD]);
    a.setShown(true); await settle();                                                         // told what it was told last: nothing changes
    expect([times.length, locks.held("pane")]).toEqual([2, HELD]);
    a.purged(); a.purged(); a.setShown(false); await settle();
    expect([a.view.get(), locks.held("pane"), clock.pending]).toEqual([AWAY, FREE, 0]);
  });

  // A view hidden and shown again in one turn (a purge and John's next
  // touch, a screen that is told twice) asks while its own tab's hold is
  // still on its way out: it reads again, and never draws the other-window
  // line in the only window there is. Its first read comes the hand-over's
  // wait after it was shown again, so never within a second of the read it
  // made itself a moment before (C3.2): here 100 ms before, and at the very
  // moment of the purge.
  it("aViewHiddenAndShownInOneTurnReadsAgainWithoutTheLine", async () => {
    const { clock, locks, tab, screenIn, times } = await tabs();
    const a = screenIn(tab());
    a.setShown(true); await settle();
    await clock.advance(2_100);                                                               // a read at 0 and at 2,000
    a.setShown(false); a.setShown(true); await settle();
    expect([a.view.get().turn, a.view.get().elsewhere, locks.held("pane")]).toEqual(["reading", null, HELD]);
    await clock.advance(PANE_HANDOVER_MS - 1);
    expect([a.view.get().drawn, times.map((t) => t - T0)]).toEqual([null, [0, 2_000]]);       // nothing inside the wait
    await clock.advance(1);
    expect([a.view.get().turn, a.view.get().drawn, a.view.get().elsewhere]).toEqual(["reading", { text: TEXT, cut: false }, null]);
    expect(times.map((t) => t - T0)).toEqual([0, 2_000, 2_100 + PANE_HANDOVER_MS]);
    a.purged(); a.setShown(true); await settle();                                             // and after a purge
    expect([a.view.get().turn, a.view.get().elsewhere, locks.held("pane")]).toEqual(["reading", null, HELD]);
    await clock.advance(PANE_HANDOVER_MS - 1);
    expect(times.map((t) => t - T0)).toEqual([0, 2_000, 2_100 + PANE_HANDOVER_MS]);
    await clock.advance(1);
    expect([a.view.get().drawn, times.map((t) => t - T0)]).toEqual([{ text: TEXT, cut: false }, [0, 2_000, 2_100 + PANE_HANDOVER_MS, 2_100 + 2 * PANE_HANDOVER_MS]]);
    a.close(); await settle();
    expect([locks.held("pane"), clock.pending]).toEqual([FREE, 0]);
  });

  // One session's screen closed and another's shown in one turn, in one tab
  // (the inspector following the selection, a pane's screen replaced by the
  // next): the second reads, and draws no other-window line. Its first read
  // comes the hand-over's wait after it was shown, so never within a second
  // of the first screen's last, 100 ms before (C3.2).
  it("aScreenClosedAndAnotherShownInOneTurnHandsThePaneOnWithoutTheLine", async () => {
    const { clock, locks, tab, screenIn, times, readOf } = await tabs();
    const lease = tab(), a = screenIn(lease), b = screenIn(lease, IDS.andoria, () => "andoria-08");
    a.setShown(true); await settle();
    await clock.advance(2_100);                                                               // a read at 0 and at 2,000
    a.close(); b.setShown(true); await settle();
    expect([a.view.get(), b.view.get().turn, b.view.get().elsewhere, locks.held("pane")]).toEqual([AWAY, "reading", null, HELD]);
    await clock.advance(PANE_HANDOVER_MS - 1);
    expect([b.view.get().drawn, times.map((t) => t - T0)]).toEqual([null, [0, 2_000]]);       // nothing inside the wait
    await clock.advance(1);
    expect([b.view.get().turn, b.view.get().drawn, b.view.get().elsewhere]).toEqual(["reading", { text: TEXT, cut: false }, null]);
    expect(times.map((t, i) => [readOf[i], t - T0])).toEqual([[IDS.ares, 0], [IDS.ares, 2_000], [IDS.andoria, 2_100 + PANE_HANDOVER_MS]]);
    b.close(); await settle();
    expect([locks.held("pane"), clock.pending]).toEqual([FREE, 0]);
  });

  // One pane's screen left and another's opened a moment later, in one tab
  // (Back from a pane and the next row's pane; the detail taking the pane
  // the inspector showed, in an effect after the drawing in which the
  // inspector's view went): the lock is free by then, and the second view
  // reads once what is left of the hand-over's wait since the first went has
  // passed, so never within a second of the first view's last read, 100 ms
  // before it went (C3.2), and no later than that. Shown the whole wait or
  // more after the first went, a view reads at once.
  it("aScreenClosedAndAnotherShownAMomentLaterNeverReadsWithinTheSecond", async () => {
    const { clock, locks, tab, screenIn, times, readOf } = await tabs();
    const lease = tab(), a = screenIn(lease), b = screenIn(lease, IDS.andoria, () => "andoria-08"), c = screenIn(lease);
    a.setShown(true); await settle();
    await clock.advance(2_100);                                                               // a read at 0 and at 2,000
    a.close(); await settle();
    expect(locks.held("pane")).toEqual(FREE);                                                 // the lock is free: nothing is on its way out
    await clock.advance(300);
    b.setShown(true); await settle();                                                         // 300 ms after the first went
    expect([b.view.get().turn, b.view.get().elsewhere, b.view.get().drawn, locks.held("pane")]).toEqual(["reading", null, null, HELD]);
    await clock.advance(PANE_HANDOVER_MS - 300 - 1);
    expect(times.map((t) => t - T0)).toEqual([0, 2_000]);                                     // nothing inside the wait
    await clock.advance(1);
    expect([b.view.get().drawn, times.map((t, i) => [readOf[i], t - T0])]).toEqual([{ text: TEXT, cut: false },
      [[IDS.ares, 0], [IDS.ares, 2_000], [IDS.andoria, 2_100 + PANE_HANDOVER_MS]]]);
    b.close(); await settle();
    await clock.advance(PANE_HANDOVER_MS);
    c.setShown(true); await settle();                                                         // the whole wait after the second went: at once
    expect([c.view.get().drawn, times.at(-1)]).toEqual([{ text: TEXT, cut: false }, T0 + 2_100 + 2 * PANE_HANDOVER_MS]);
    const at = times.map((t) => t - T0);
    expect(at.slice(1).map((t, i) => t - (at[i] ?? 0)).filter((gap) => gap < PANE_HANDOVER_MS)).toEqual([]);
    c.close(); await settle();
    expect([locks.held("pane"), clock.pending]).toEqual([FREE, 0]);
  });

  // P1 of the fix wave, as a screen meets it: the view of a page just loaded,
  // a reload on an open pane among them, holds the lock at once and reads no
  // sooner than the hand-over's wait after its lease was made, since the
  // document before it may have read until that moment.
  it("aPageJustLoadedReadsItsFirstPaneAHandOverAfterItsLeaseWasMade", async () => {
    const { clock, locks, tab, screenIn, times } = await tabs();
    const a = screenIn(tab({ justLoaded: true }));
    await clock.advance(200);
    a.setShown(true); await settle();                                                         // the pane's screen is drawn 200 ms after the page loaded
    expect([a.view.get().turn, a.view.get().drawn, a.view.get().elsewhere, locks.held("pane")]).toEqual(["reading", null, null, HELD]);
    await clock.advance(PANE_HANDOVER_MS - 200 - 1);
    expect(times).toEqual([]);                                                                // nothing inside the wait
    await clock.advance(1);
    expect([a.view.get().drawn, times.map((t) => t - T0)]).toEqual([{ text: TEXT, cut: false }, [PANE_HANDOVER_MS]]);
    await clock.advance(2_000);
    expect(times.map((t) => t - T0)).toEqual([PANE_HANDOVER_MS, PANE_HANDOVER_MS + 2_000]);
    a.close(); await settle();
    expect([locks.held("pane"), clock.pending]).toEqual([FREE, 0]);
  });

  // X6 of the fix wave (m2): whether a pane may be read is core's to say,
  // not the component's alone. While the page may show no text (`mayRead`:
  // hidden, purged for idleness, the pairing ended), a view told that it is
  // shown is as one told that it is hidden: it asks the lease for nothing, so
  // holds no lock, and reads nothing. Show it here does nothing. And a grant
  // that arrives while the page may no longer read is handed back: the view
  // leaves the lease, so that no lock is held for a view that may not read.
  // Since W7's Task 26 such a view, holding no text, says that the page is
  // idle (`idleLine` of header.ts), and says it no longer once it may read.
  it("aPaneOfAPageThatMayNotReadAsksForNothing", async () => {
    const { clock, locks, tab, screenIn, times, may } = await tabs();
    const asked = counted(locks.port()), a = screenIn(tab({ locks: asked.port }));
    may.value = false;
    a.setShown(true); await settle();
    expect([a.view.get(), asked.asked(), locks.held(LOCK_PANE), times]).toEqual([{ ...AWAY, line: HIDDEN }, 0, FREE, []]);
    await a.showHere(); await settle();
    await clock.advance(10_000);
    expect([a.view.get(), asked.asked(), locks.held(LOCK_PANE), times, clock.pending]).toEqual([{ ...AWAY, line: HIDDEN }, 0, FREE, [], 0]);
    // The page may read again, and the screen tells the view so, as it does at each change of `shows`: it reads.
    may.value = true;
    a.setShown(true); await settle();
    expect([a.view.get().turn, a.view.get().drawn, a.view.get().line, asked.asked(), locks.held(LOCK_PANE), times.length]).toEqual(["reading", { text: TEXT, cut: false }, null, 1, HELD, 1]);
    // Reading, the page may read no longer and the view is told it is shown all the same: the text goes and the lock with it.
    may.value = false;
    a.setShown(true); await settle();
    expect([a.view.get(), locks.held(LOCK_PANE), clock.pending]).toEqual([{ ...AWAY, line: HIDDEN }, FREE, 0]);
    await clock.advance(10_000);
    expect(times.length).toBe(1);

    // A grant on its way when the page stops being allowed to read: the lock comes, and is let go at once, with nothing read.
    const late = await tabs();
    const b = late.screenIn(late.tab());
    b.setShown(true);
    late.may.value = false;
    await settle();
    expect([b.view.get(), late.locks.held(LOCK_PANE), late.times]).toEqual([{ ...AWAY, line: HIDDEN }, FREE, []]);
    await late.clock.advance(10_000);
    expect([late.times, late.clock.pending]).toEqual([[], 0]);
    // Another view may then have the pane, with no one to take it from.
    late.may.value = true;
    const c = late.screenIn(late.tab());
    c.setShown(true); await settle();
    expect([c.view.get().turn, c.view.get().elsewhere, late.times.length]).toEqual(["reading", null, 1]);
    c.close(); await settle();
    expect(late.locks.held(LOCK_PANE)).toEqual(FREE);
  });

  // X6 for the view the case above does not reach, one that IS shown: it
  // was told that the pane is open in another window, and its page may then
  // show no text (hidden a moment ago, say, the screen not having told the
  // view yet). Show it here asks for nothing: no take goes to the other
  // tabs, the view that holds the pane keeps it, and no lock is asked for.
  it("showItHereOnAPageThatMayNotReadTakesNothingFromTheViewThatHolds", async () => {
    const { clock, locks, channel, tab, screenIn, times, may } = await tabs();
    const holder = viewer(), heard: JsonValue[] = [];
    await tab().enter(holder.viewer);                                                         // another window's view holds the pane
    channel.port().subscribe((message) => heard.push(message));
    const asked = counted(locks.port()), b = screenIn(tab({ locks: asked.port }));
    b.setShown(true); await settle();
    expect([b.view.get(), asked.asked(), holder.calls, locks.held(LOCK_PANE)]).toEqual([{ ...AWAY, turn: "elsewhere", elsewhere: ELSEWHERE }, 1, ["granted 0"], HELD]);
    may.value = false;
    await b.showHere(); await settle();
    await clock.advance(10_000);
    expect([heard, asked.asked(), holder.calls, holder.signal()?.aborted, locks.held(LOCK_PANE), b.view.get().turn, times]).toEqual([[], 1, ["granted 0"], false, HELD,
      "elsewhere", []]);
    // With the page allowed to read again the same press is a take: the other window's view is told, and this one reads.
    may.value = true;
    await b.showHere(); await settle();
    expect([heard, asked.asked(), holder.calls, holder.signal()?.aborted, b.view.get().turn]).toEqual([[TAKE], 2, ["granted 0", "refused elsewhere"], true, "reading"]);
    b.close(); await settle();
    expect(locks.held(LOCK_PANE)).toEqual(FREE);
  });

  // A read on its way when the view is hidden brings nothing back: its text
  // is dropped when it arrives.
  it("aReadOnItsWayWhenTheViewIsHiddenKeepsNothing", async () => {
    const { f, clock, locks, tab, screenIn } = await tabs();
    const a = screenIn(tab());
    let answer: (given: Answer) => void = () => {};
    f.on("GET", "/v1/sessions/" + IDS.ares + "/pane", () => new Promise<Answer>((resolve) => { answer = resolve; }));
    a.setShown(true); await settle();
    a.setShown(false);
    answer({ status: 200, json: paneBody(IDS.ares) }); await settle();
    expect([a.view.get(), locks.held("pane"), clock.pending]).toEqual([AWAY, FREE, 0]);
  });

  // A closed model does nothing more: it enters no lease, takes nothing
  // over, and what it is told changes nothing it draws.
  it("aClosedModelDoesNothingMore", async () => {
    const { clock, locks, tab, screenIn, times } = await tabs();
    const a = screenIn(tab()), stop = new AbortController();
    a.setShown(true); await settle();
    a.close(); await settle();
    expect([a.view.get(), locks.held("pane"), clock.pending]).toEqual([AWAY, FREE, 0]);
    a.setShown(true); void a.showHere(); a.granted(stop.signal, 0); a.refused("elsewhere"); a.purged(); a.close(); await settle();
    await clock.advance(10_000);
    expect([a.view.get(), locks.held("pane"), times.length, clock.pending]).toEqual([AWAY, FREE, 1, 0]);
  });

  // E4: a listener of the view that throws stops nothing. The view is set,
  // the pane is read, and a hiding still drops the text and lets the lock go.
  it("aListenerOfTheViewThatThrowsStopsNeitherTheReadingNorTheHiding", async () => {
    const { clock, locks, tab, screenIn, times, faults } = await tabs();
    const a = screenIn(tab()), thrown = new Error("a listener that throws");
    a.view.subscribe(() => { throw thrown; });
    a.setShown(true); await settle();
    expect([a.view.get().turn, a.view.get().drawn, locks.held("pane")]).toEqual(["reading", { text: TEXT, cut: false }, HELD]);
    await clock.advance(2_000);
    expect(times.length).toBe(2);
    // A view that holds no text is hidden: the change of its turn alone is set, and its listener's throw reaches no caller.
    const b = screenIn(tab());
    b.view.subscribe(() => { throw thrown; });
    b.setShown(true); await settle();
    const before = faults.length;
    expect(() => b.setShown(false)).not.toThrow();
    expect([b.view.get(), faults.length]).toEqual([AWAY, before + 1]);
    a.setShown(false); await settle();
    expect([a.view.get(), locks.held("pane"), clock.pending]).toEqual([AWAY, FREE, 0]);
    expect([faults.length > 0, faults.every((fault) => fault === thrown)]).toEqual([true, true]);
  });
});
