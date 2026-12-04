// What Health's controls take (the design, 5.5, 9.3 and section 8; the
// pre-flight's F12, F13 and F15): an Acknowledge that takes nothing for a
// settle time after the list of standing alarms changed, and none while its
// own acknowledgement is under way; the question before a Reload that would
// drop a Positron draft, whose act takes nothing for a settle time after it
// opens; whether an update is ready; where `Review router` stands; and which
// row's value is a commit. This client's own cases: the native Health had no
// alarm of a paired device, cleared its breaker itself and never reloaded.
//
// The clock is the tests' own, moved by hand; SETTLE_MS is read by its name.
import { describe, expect, it } from "vitest";
import { reloadDrop, UpdateWatch } from "../../../src/core/app/update";
import type { LoseInputs } from "../../../src/core/app/update";
import { AlarmAcks, ReloadAsked, isCommit, namesSessions, reloadQuestion, reviewPlace, updateIsReady } from "../../../src/core/health/controls";
import { healthScreen } from "../../../src/core/health/screen";
import * as L from "../../../src/core/lines";
import { SETTLE_MS } from "../../../src/core/settle";
import type { UnreadSession } from "../../../src/core/wire/health";
import { settle } from "../../support/clock";
import { T0 } from "../../support/keys";
import { CONNECTION, HEALTH } from "../../support/session";

const LA = "America/Los_Angeles";
const DEVICE = "device:0123456789abcdef0123456789abcdef", CHAIN = "chain:41", STRANGER = "stranger:a-1";

// The page's clock as a case moves it, by hand: it starts at T0.
class HandClock {
  #time = T0;
  readonly now = (): number => this.#time;
  // Moves the time `ms` on, or back where `ms` is below 0.
  advance(ms: number): void {
    this.#time += ms;
  }
}

// An acknowledgement a test settles by hand: what was asked, and the hands that end each.
function acknowledgements(): { asked: string[]; acknowledge: (id: string) => Promise<void>; end: (id: string) => void; fail: (id: string, error: Error) => void } {
  const asked: string[] = [];
  const ends = new Map<string, { resolve: () => void; reject: (error: Error) => void }>();
  return {
    asked,
    acknowledge: (id) => new Promise<void>((resolve, reject) => {
      asked.push(id);
      ends.set(id, { resolve, reject });
    }),
    end: (id) => ends.get(id)!.resolve(),
    fail: (id, error) => ends.get(id)!.reject(error),
  };
}

describe("Acknowledge, and its wait (5.5; the pre-flight's F12)", () => {
  it("anAcknowledgeTakesNothingForASettleTimeAfterTheAlarmsCame", () => {
    const clock = new HandClock(), acks = new AlarmAcks(clock.now), hera = acknowledgements();
    // Before any drawing nothing is drawn, so nothing is taken.
    expect([acks.run(CHAIN, 1, hera.acknowledge), acks.waits(CHAIN), acks.waitsFor()]).toEqual([false, false, null]);
    acks.drew([CHAIN, DEVICE]);
    // The list has just come under the pointer: each Acknowledge waits, and takes no press.
    expect([acks.waits(CHAIN), acks.waits(DEVICE), acks.waitsFor()]).toEqual([true, true, SETTLE_MS]);
    // No acknowledgement is behind that wait: each is drawn as ready. An alarm that is not drawn settles nothing.
    expect([acks.settles(CHAIN), acks.settles(DEVICE), acks.settles("another")]).toEqual([true, true, false]);
    expect(acks.run(CHAIN, 1, hera.acknowledge)).toBe(false);
    clock.advance(SETTLE_MS - 1);
    expect([acks.waits(CHAIN), acks.waitsFor(), acks.run(CHAIN, 1, hera.acknowledge)]).toEqual([true, 1, false]);
    clock.advance(1);
    expect([acks.waits(CHAIN), acks.waits(DEVICE), acks.waitsFor()]).toEqual([false, false, null]);
    expect([acks.settles(CHAIN), acks.settles(DEVICE)]).toEqual([false, false]);
    expect(acks.run(CHAIN, 1, hera.acknowledge)).toBe(true);
    expect(hera.asked).toEqual([CHAIN]);
  });

  it("aDrawingOfTheSameAlarmsBeginsNoWaitAndAChangedListBeginsOne", () => {
    const clock = new HandClock(), acks = new AlarmAcks(clock.now), hera = acknowledgements();
    acks.drew([CHAIN, DEVICE]);
    clock.advance(SETTLE_MS);
    // The screen is drawn again each second, of the same alarms: nothing waits.
    for (let second = 0; second < 3; second += 1) {
      clock.advance(1_000);
      acks.drew([CHAIN, DEVICE]);
      expect([acks.waits(CHAIN), acks.waitsFor()], String(second)).toEqual([false, null]);
    }
    // One left, and the next moved up under the pointer; one came; the order changed: each is a change.
    for (const changed of [[DEVICE], [DEVICE, STRANGER], [STRANGER, DEVICE]]) {
      acks.drew(changed);
      expect([acks.waits(DEVICE), acks.waitsFor(), acks.run(DEVICE, 1, hera.acknowledge)], changed.join(" ")).toEqual([true, SETTLE_MS, false]);
      clock.advance(SETTLE_MS);
      expect(acks.waits(DEVICE), changed.join(" ")).toBe(false);
    }
    expect(hera.asked).toEqual([]);
    // With no alarm left there is no control, and nothing waits.
    acks.drew([]);
    expect([acks.waitsFor(), acks.run(DEVICE, 1, hera.acknowledge)]).toEqual([null, false]);
    expect(hera.asked).toEqual([]);
  });

  it("aSecondClickOfADoubleClickAndAnAlarmNotDrawnAreRefused", () => {
    const clock = new HandClock(), acks = new AlarmAcks(clock.now), hera = acknowledgements();
    acks.drew([CHAIN]);
    clock.advance(SETTLE_MS);
    expect([acks.run(CHAIN, 2, hera.acknowledge), acks.run(CHAIN, 3, hera.acknowledge), acks.run(DEVICE, 1, hera.acknowledge)]).toEqual([false, false, false]);
    expect(hera.asked).toEqual([]);
    // A press of the keyboard counts no click, and is taken.
    expect(acks.run(CHAIN, 0, hera.acknowledge)).toBe(true);
    expect(hera.asked).toEqual([CHAIN]);
  });

  it("anAlarmsAcknowledgeWaitsWhileItsOwnIsUnderWayAndTheOthersDoNot", async () => {
    const clock = new HandClock(), acks = new AlarmAcks(clock.now), hera = acknowledgements();
    const seen: string[][] = [];
    acks.busy.subscribe((busy) => void seen.push([...busy]));
    acks.drew([CHAIN, DEVICE]);
    clock.advance(SETTLE_MS);
    expect(acks.run(CHAIN, 1, hera.acknowledge)).toBe(true);
    // Its control waits from the press itself, before anything is awaited; a second press starts nothing.
    expect([acks.waits(CHAIN), acks.waits(DEVICE), [...acks.busy.get()]]).toEqual([true, false, [CHAIN]]);
    // An acknowledgement under way is no settle time: its control is drawn waiting.
    expect(acks.settles(CHAIN)).toBe(false);
    expect(acks.run(CHAIN, 1, hera.acknowledge)).toBe(false);
    expect(acks.run(DEVICE, 1, hera.acknowledge)).toBe(true);
    expect(hera.asked).toEqual([CHAIN, DEVICE]);
    hera.end(CHAIN);
    await settle();
    expect([acks.waits(CHAIN), acks.waits(DEVICE), [...acks.busy.get()]]).toEqual([false, true, [DEVICE]]);
    hera.end(DEVICE);
    await settle();
    expect([...acks.busy.get()]).toEqual([]);
    expect(seen).toEqual([[CHAIN], [CHAIN, DEVICE], [DEVICE], []]);
  });

  it("anAcknowledgementThatFailsAndAListenerThatThrowsStopNothing", async () => {
    const clock = new HandClock(), faults: unknown[] = [], hera = acknowledgements();
    const acks = new AlarmAcks(clock.now, (error) => void faults.push(error));
    const thrown = new Error("a listener threw"), failed = new Error("the store could not be written");
    acks.busy.subscribe(() => {
      throw thrown;
    });
    acks.drew([CHAIN]);
    clock.advance(SETTLE_MS);
    expect(acks.run(CHAIN, 1, hera.acknowledge)).toBe(true);
    expect([faults.splice(0), [...acks.busy.get()]]).toEqual([[thrown], [CHAIN]]);
    hera.fail(CHAIN, failed);
    await settle();
    // The control waits no more, and both the failure and the listener's throw were handed on.
    expect([acks.waits(CHAIN), [...acks.busy.get()]]).toEqual([false, []]);
    expect(faults).toEqual([failed, thrown]);
    // With no hand to take a fault nothing is thrown to whoever pressed.
    const quiet = new AlarmAcks(clock.now), again = acknowledgements();
    quiet.busy.subscribe(() => {
      throw thrown;
    });
    quiet.drew([CHAIN]);
    clock.advance(SETTLE_MS);
    expect(quiet.run(CHAIN, 1, again.acknowledge)).toBe(true);
    again.fail(CHAIN, failed);
    await settle();
    expect([...quiet.busy.get()]).toEqual([]);
  });

  it("aClockSetBackNeverMakesTheWaitLongerThanItsTime", () => {
    const clock = new HandClock(), acks = new AlarmAcks(clock.now);
    acks.drew([CHAIN]);
    clock.advance(-60_000);
    expect([acks.waits(CHAIN), acks.waitsFor()]).toEqual([true, SETTLE_MS]);
    clock.advance(SETTLE_MS);
    expect([acks.waits(CHAIN), acks.waitsFor()]).toEqual([false, null]);
  });
});

// A watch of updates as the app makes it, over a page with no worker: what
// it reloaded, whether a Positron draft is held, and whether a personal
// item's letter sheet is kept.
function watched(): { update: UpdateWatch; reloads: number[]; draft: { held: boolean; letter: boolean } } {
  const reloads: number[] = [], draft = { held: true, letter: false };
  const clean: LoseInputs = { route: "health", overRoot: false, sheetOpen: false, holdRunning: false, composerHasText: false, outboxEmpty: true };
  const update = new UpdateWatch({ ownBundle: "a".repeat(64), worker: null, loses: () => Promise.resolve(clean), drops: () => reloadDrop({ positron: draft.held, letter: draft.letter }),
    unseen: () => false, reload: () => void reloads.push(1), reloadedFor: { get: () => Promise.resolve(null), set: () => Promise.resolve() } });
  return { update, reloads, draft };
}

describe("the question before a Reload that would drop a Positron draft (9.3; the pre-flight's F12, F13 and F15)", () => {
  it("reloadAsksAndItsActTakesNothingForASettleTimeAfterItOpens", async () => {
    const clock = new HandClock(), { update, reloads } = watched(), asked = new ReloadAsked(update, clock.now);
    expect([asked.drawn(false), asked.waitsFor(), asked.confirm()]).toEqual([null, null, false]);
    asked.ask();
    // The question stands from the tap itself, in the lines' words, and its act waits.
    expect(update.asking.get()).toBe(true);
    expect(asked.drawn(false)).toEqual({ question: "Reload and lose the Positron draft?", action: "Reload", waits: true });
    expect([asked.drawn(false)!.question, asked.drawn(false)!.action]).toEqual([L.reloadDropsDraft, L.reload]);
    expect([asked.waitsFor(), asked.confirm()]).toEqual([SETTLE_MS, false]);
    clock.advance(SETTLE_MS - 1);
    expect([asked.drawn(false)!.waits, asked.waitsFor(), asked.confirm()]).toEqual([true, 1, false]);
    await settle();
    expect([update.asking.get(), reloads]).toEqual([true, []]);                    // a press made in the wait reloads nothing, and the question stands
    clock.advance(1);
    expect([asked.drawn(false)!.waits, asked.waitsFor()]).toEqual([false, null]);
    expect(asked.confirm()).toBe(true);
    await settle();
    expect([update.asking.get(), reloads, asked.drawn(false)]).toEqual([false, [1], null]);
    // Nothing is asked any more: a second confirmation does nothing.
    expect(asked.confirm()).toBe(false);
    await settle();
    expect(reloads).toEqual([1]);
  });

  // The fix wave's X6: the question says what would be dropped, the one line or the other, as the watch says which.
  it("theQuestionNamesWhatWouldBeDropped", () => {
    expect([reloadQuestion("positronDraft"), reloadQuestion("replyBegun")]).toEqual([L.reloadDropsDraft, L.reloadDropsReply]);
    expect([L.reloadDropsDraft, L.reloadDropsReply]).toEqual(["Reload and lose the Positron draft?", "Reload and lose the reply you began?"]);
    const clock = new HandClock(), { update, reloads, draft } = watched(), asked = new ReloadAsked(update, clock.now);
    draft.held = false; draft.letter = true;
    asked.ask();
    expect(asked.drawn(false)).toEqual({ question: L.reloadDropsReply, action: L.reload, waits: true });
    expect(asked.drawn(true)).toBe(null);                                          // none under the cover
    asked.cancel();
    expect(asked.drawn(false)).toBe(null);
    // Both held: the Positron draft's.
    draft.held = true;
    asked.ask();
    expect([asked.drawn(false)?.question, asked.drawn(true)]).toEqual([L.reloadDropsDraft, null]);
    asked.cancel();
    expect(reloads).toEqual([]);
  });

  it("withNoDraftHeldReloadGoesAtOnceAndNothingIsAsked", async () => {
    const clock = new HandClock(), { update, reloads, draft } = watched(), asked = new ReloadAsked(update, clock.now);
    draft.held = false;
    asked.ask();
    expect([update.asking.get(), asked.drawn(false), asked.waitsFor()]).toEqual([false, null, null]);
    await settle();
    expect(reloads).toEqual([1]);
  });

  it("cancelClosesTheQuestionAndReloadsNothing", async () => {
    const clock = new HandClock(), { update, reloads } = watched(), asked = new ReloadAsked(update, clock.now);
    asked.ask();
    asked.cancel();                                                                // Cancel never waits
    expect([update.asking.get(), asked.drawn(false), asked.confirm()]).toEqual([false, null, false]);
    await settle();
    expect(reloads).toEqual([]);
    // Asked again, the wait begins anew.
    clock.advance(10 * SETTLE_MS);
    asked.ask();
    expect([asked.drawn(false)!.waits, asked.waitsFor()]).toEqual([true, SETTLE_MS]);
  });

  it("underTheCoverNoQuestionIsDrawnAndTheScreenLetsItGo", async () => {
    const clock = new HandClock(), { update, reloads } = watched(), asked = new ReloadAsked(update, clock.now);
    asked.ask();
    clock.advance(SETTLE_MS);
    // The drawing that covers the root draws none, and changes no cell by itself.
    expect([asked.drawn(true), update.asking.get()]).toEqual([null, true]);
    asked.letGo();
    expect([update.asking.get(), asked.drawn(false), asked.confirm()]).toEqual([false, null, false]);
    // Letting go of nothing changes nothing.
    asked.letGo();
    await settle();
    expect([update.asking.get(), reloads]).toEqual([false, []]);
  });

  it("aQuestionThatStandsWhenTheScreenComesWaitsFromThen", () => {
    const clock = new HandClock(), { update } = watched();
    void update.reloadAsked();
    expect(update.asking.get()).toBe(true);
    clock.advance(10 * SETTLE_MS);
    const asked = new ReloadAsked(update, clock.now);
    expect([asked.drawn(false)!.waits, asked.waitsFor(), asked.confirm()]).toEqual([true, SETTLE_MS, false]);
  });
});

describe("what the screen asks of core beside its rows (9.3; section 8)", () => {
  it("anUpdateIsReadyOnlyInTheStateReady", () => {
    expect([updateIsReady("ready"), updateIsReady("current")]).toEqual([true, false]);
  });

  it("reviewRouterStandsInTheRouterCopysSectionAndAloneWithoutOne", () => {
    const whole = healthScreen({ state: "live", connection: CONNECTION, health: HEALTH, counts: null, alarms: [], acknowledged: [], updateReady: false, nowMs: T0, timeZone: LA });
    expect(whole.sections.map((section) => section.key)).toContain("router");
    expect(reviewPlace(whole.sections)).toBe("router");
    // A snapshot with no router copy, and no snapshot at all: the button stands alone, under the line.
    expect(reviewPlace(whole.sections.filter((section) => section.key !== "router"))).toBeNull();
    expect(reviewPlace([])).toBeNull();
  });

  it("aCommitsRowIsTheOneDrawnInTheMonoFace", () => {
    const whole = healthScreen({ state: "live", connection: CONNECTION, health: HEALTH, counts: null, alarms: [], acknowledged: [], updateReady: false, nowMs: T0, timeZone: LA });
    const commits = whole.sections.flatMap((section) => section.rows.filter((row) => isCommit(row)).map((row) => section.key + "/" + row.key + "=" + row.value));
    expect(commits).toEqual(["gateway/commit=9d1f3a5", "router/commit=5c7dd70"]);
    // Every other row is the look's own text.
    expect(whole.sections.flatMap((section) => section.rows).filter((row) => !isCommit(row)).length).toBeGreaterThan(20);
  });

  // The screen is a view of the fleet exactly while it names sessions, and draws a label on one line only there.
  it("theOneSectionThatNamesSessionsIsThatOfThoseHeraCannotRead", () => {
    const shown = (list: UnreadSession[] | null): string[] => healthScreen({ state: "live", connection: CONNECTION, health: { ...HEALTH, unread_sessions: list },
      counts: null, alarms: [], acknowledged: [], updateReady: false, nowMs: T0, timeZone: LA }).sections.filter(namesSessions).map((section) => section.key);
    expect(shown([{ session_id: "1f2a3b4c-1793950000", host: "clio", cause: "host_unread", since: null }])).toEqual(["unread_sessions"]);
    // An empty list, no list, and the sample's whole screen: no section names a session, and the screen is no view of the fleet.
    expect([shown([]), shown(null)]).toEqual([[], []]);
    const whole = healthScreen({ state: "live", connection: CONNECTION, health: HEALTH, counts: null, alarms: [], acknowledged: [], updateReady: false, nowMs: T0, timeZone: LA });
    expect([whole.sections.length, whole.sections.some(namesSessions)]).toEqual([9, false]);
  });
});
