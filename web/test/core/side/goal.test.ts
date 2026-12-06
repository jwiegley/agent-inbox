// A session's goal as the Fleet says it (core/side/goal.ts; John's words of 2026-12-04 and 2026-12-06): the one rule of where a goal decides how
// its session reads, which the summary under an empty Inbox and the Fleet's rows both take; the mark of a row; and the line of a detail, for
// every state the wire may send, a state this build does not know and no goal at all.
//
// Time is the test's clock, at T0, which is 14:20:05 on Saturday 7 November 2026 in Los Angeles. Every character outside ASCII is written as
// its escape.
import { describe, expect, it } from "vitest";
import { decidingGoal, goalLine, goalMark, goalReading, goalTone } from "../../../src/core/side/goal";
import { glanceColour, glanceWord } from "../../../src/core/stream/glance";
import { STATUS_PRECEDENCE } from "../../../src/core/wire/fleet";
import type { GoalWait, SessionGoal } from "../../../src/core/wire/fleet";
import * as L from "../../../src/core/lines";
import { T0 } from "../../support/keys";
import { readText } from "../../support/node";

const LA = "America/Los_Angeles", TOKYO = "Asia/Tokyo";
const SINCE = "2026-11-07T21:02:00.000Z";
const goal = (state: string, since: string | null = SINCE, wait: GoalWait | null = null): SessionGoal => ({ state, since, wait });
// A wait until 15:00 of the clock's day in Los Angeles, forty minutes on; and a goal of `state` that has it.
const UNTIL = "2026-11-07T23:00:00.000Z";
const WAIT: GoalWait = { until: UNTIL, next_check: "2026-11-07T22:50:00.000Z" };
const waits = (state: string = "active", wait: GoalWait = WAIT): SessionGoal => goal(state, SINCE, wait);
// The nine statuses hera serves, and two this build does not know.
const STATUSES: readonly string[] = [...STATUS_PRECEDENCE, "something-new", ""];
// pi-goal-x's five states, Claude Code's `failed`, and one this build does not know.
const STATES: readonly string[] = ["active", "paused", "blocked", "budget_limited", "complete", "failed", "something-new"];

describe("where a session's goal decides how it reads", () => {
  it("aBlockedGoalAndOneThatHasFailedDecideUnderEveryStatus", () => {
    for (const status of STATUSES) {
      expect(decidingGoal({ status, goal: goal("blocked") }), status).toBe("blocked");
      expect(decidingGoal({ status, goal: goal("failed") }), status).toBe("failed");
    }
  });

  // John's choice of 2026-12-06, "Scheduled wait shows yellow" (CC-153): a goal that is active and has a wait scheduled reads as one that waits,
  // unless the session is in error. The wait is read of an active goal alone; and an active goal with none decides nothing.
  it("anActiveGoalWithAWaitScheduledDecidesAsOneThatWaitsUnlessTheSessionIsInError", () => {
    for (const status of STATUSES) expect(decidingGoal({ status, goal: waits() }), status).toBe(status === "error" ? null : "waiting");
    for (const status of STATUSES) expect(decidingGoal({ status, goal: goal("active") }), status).toBeNull();
    // What the goal says by itself, whatever the status; a wait whose `until` is past is a wait still, while hera serves it.
    expect([goalReading(waits()), goalReading(waits("active", { until: "2026-11-07T20:00:00.000Z", next_check: null })), goalReading(goal("active")), goalReading(null)])
      .toEqual(["waiting", "waiting", null, null]);
    expect(["blocked", "failed", "paused", "budget_limited", "complete", "something-new"].map((state) => goalReading(waits(state)))).toEqual(["blocked", "failed", "paused", "budget_limited", null, null]);
  });

  it("aGoalThatWaitsDecidesUnlessTheSessionIsInError", () => {
    for (const state of ["paused", "budget_limited"]) {
      for (const status of STATUSES) expect(decidingGoal({ status, goal: goal(state) }), state + " under " + status).toBe(status === "error" ? null : state);
    }
  });

  it("noOtherStateDecidesNorASessionWithNoGoal", () => {
    for (const status of STATUSES) {
      for (const state of ["active", "complete", "something-new", "", "Blocked", "BLOCKED"]) expect(decidingGoal({ status, goal: goal(state) }), state + " under " + status).toBeNull();
      expect(decidingGoal({ status, goal: null }), status).toBeNull();
    }
  });

  // The one rule, of its two readers: the summary gives a line the goal's word exactly where the Fleet's row bears the goal's mark, and its
  // colour is another than the status's own only there.
  it("theSummaryAndTheFleetsRowReadTheOneRule", () => {
    for (const status of STATUSES) {
      for (const served of [...STATES.map((state) => goal(state)), ...STATES.map((state) => waits(state)), null]) {
        const row = { status, goal: served, word: L.fleetWord(status) };
        const mark = goalMark(row), what = JSON.stringify(served) + " under " + status;
        // The summary's one word is the goal's bare word; the row's mark says whose it is.
        expect(glanceWord(row), what).toBe(mark === null ? row.word : L.goalWord(mark.state));
        if (mark !== null) expect(mark.word, what).toBe(L.goalMarkWord(mark.state));
        if (mark === null) expect(glanceColour(row), what).toBe(glanceColour({ status, goal: null }));
        else expect(glanceColour(row), what).toBe(mark.tone === "danger" ? "red" : "yellow");
      }
    }
    // The summary keeps no copy of the rule or of the words: it takes both from here and from the lines.
    const glance = readText("src/core/stream/glance.ts");
    expect(glance).toContain('import { decidingGoal, goalTone } from "../side/goal";');
    expect([/function decidingGoal/.test(glance), /GOAL_WORD|GOAL_WAITS|BLOCKED|"Budget limited"|"budget_limited"|"failed"/.test(glance)]).toEqual([false, false]);
  });
});

describe("the mark of a session's goal on its row", () => {
  it("saysWhoseItIsInTheDangersToneForBlockedAndTheAttentionsForAGoalThatWaits", () => {
    expect(goalMark({ status: "working", goal: goal("blocked") })).toEqual({ state: "blocked", word: "Goal blocked", tone: "danger" });
    expect(goalMark({ status: "idle", goal: goal("paused") })).toEqual({ state: "paused", word: "Goal paused", tone: "attention" });
    expect(goalMark({ status: "working", goal: goal("budget_limited") })).toEqual({ state: "budget_limited", word: "Goal over budget", tone: "attention" });
    // A session that is itself paused and whose goal is paused: the status's word is the Fleet's, and the mark says that it is the goal's.
    expect([L.fleetWord("paused"), goalMark({ status: "paused", goal: goal("paused") })?.word]).toEqual(["Paused", "Goal paused"]);
    expect(goalMark({ status: "working", goal: goal("failed") })).toEqual({ state: "failed", word: "Goal failed", tone: "danger" });
    expect(goalMark({ status: "idle", goal: waits() })).toEqual({ state: "waiting", word: "Goal waiting", tone: "attention" });
    expect([goalTone("blocked"), goalTone("failed"), goalTone("paused"), goalTone("budget_limited"), goalTone("waiting")]).toEqual(["danger", "danger", "attention", "attention", "attention"]);
  });

  it("isNoneWhereTheGoalDoesNotDecide", () => {
    for (const state of ["active", "complete", "something-new"]) expect(goalMark({ status: "working", goal: goal(state) }), state).toBeNull();
    expect([goalMark({ status: "working", goal: null }), goalMark({ status: "error", goal: goal("paused") }), goalMark({ status: "error", goal: goal("budget_limited") }),
      goalMark({ status: "error", goal: waits() })]).toEqual([null, null, null, null]);
    expect([goalMark({ status: "error", goal: goal("blocked") })?.tone, goalMark({ status: "error", goal: goal("failed") })?.word]).toEqual(["danger", "Goal failed"]);
    // Since when is nothing to the mark.
    expect(goalMark({ status: "working", goal: goal("blocked", null) })).toEqual(goalMark({ status: "working", goal: goal("blocked") }));
  });
});

describe("the line of a session's goal in its detail", () => {
  it("saysEveryStateByItsWordAndAStateItDoesNotKnowAsSent", () => {
    expect(STATES.map((state) => { const line = goalLine(goal(state), T0, LA); return [line?.state, line?.word, line?.tone]; })).toEqual([
      ["active", "Active", null], ["paused", "Paused", "attention"], ["blocked", "Blocked", "danger"], ["budget_limited", "Budget limited", "attention"],
      ["complete", "Complete", null], ["failed", "Failed", "danger"], ["something-new", "something-new", null],
    ]);
  });

  it("saysNothingOfASessionWithNoGoal", () => {
    expect(goalLine(null, T0, LA)).toBeNull();
  });

  it("saysSinceWhenByTheDayAndTheZoneAndNothingWhereTheRecordNamesNoMoment", () => {
    expect(goalLine(goal("blocked"), T0, LA)).toEqual({ state: "blocked", word: "Blocked", tone: "danger", since: SINCE, sinceText: "since 13:02", wait: null });
    // An earlier day has its date; and the day is the zone's own: 21:02Z on the 7th is the 8th in Tokyo.
    expect(goalLine(goal("blocked", "2026-11-05T19:30:00.000Z"), T0, LA)?.sinceText).toBe("since 5 Nov 11:30");
    expect(goalLine(goal("blocked"), T0, TOKYO)?.sinceText).toBe("since 06:02");
    // 10:00Z on the 7th is that morning in Los Angeles, the day of the clock, and the evening before the clock's day in Tokyo.
    expect([goalLine(goal("blocked", "2026-11-07T10:00:00.000Z"), T0, LA)?.sinceText, goalLine(goal("blocked", "2026-11-07T10:00:00.000Z"), T0, TOKYO)?.sinceText])
      .toEqual(["since 02:00", "since 7 Nov 19:00"]);
    // No moment: the state alone.
    expect(goalLine(goal("paused", null), T0, LA)).toEqual({ state: "paused", word: "Paused", tone: "attention", since: null, sinceText: null, wait: null });
    expect(goalLine(goal("paused", "not a time"), T0, LA)).toEqual({ state: "paused", word: "Paused", tone: "attention", since: null, sinceText: null, wait: null });
  });

  // CC-153: of an active goal with a wait scheduled the line says the wait where it said since when: until when, as the look's time, while
  // that moment is to come, and that the wait has ended once it is past and hera serves it still; the day before the time where it is not the
  // day of the device's clock. The tone is the attention's, as on its row. Of any other state the wait is not said.
  it("saysOfAnActiveGoalThatWaitsUntilWhenAndOnceThatIsPastThatTheWaitEnded", () => {
    expect(goalLine(waits(), T0, LA)).toEqual({ state: "active", word: "Active", tone: "attention", since: null, sinceText: null, wait: { until: UNTIL, text: "waiting until 15:00" } });
    // To the moment: a wait until now has ended.
    const until = Date.parse(UNTIL);
    expect([goalLine(waits(), until - 1, LA)?.wait?.text, goalLine(waits(), until, LA)?.wait?.text, goalLine(waits(), until + 3_600_000, LA)?.wait?.text])
      .toEqual(["waiting until 15:00", "wait ended 15:00", "wait ended 15:00"]);
    // Another day than the clock's: tomorrow's, and yesterday's; and the zone's own day.
    const tomorrow: GoalWait = { until: "2026-11-08T17:30:00.000Z", next_check: null }, before: GoalWait = { until: "2026-11-06T23:00:00.000Z", next_check: null };
    expect([goalLine(waits("active", tomorrow), T0, LA)?.wait?.text, goalLine(waits("active", before), T0, LA)?.wait?.text, goalLine(waits(), T0, TOKYO)?.wait?.text])
      .toEqual(["waiting until 8 Nov 09:30", "wait ended 6 Nov 15:00", "waiting until 08:00"]);
    // When it next looks is not said; with it or without, the line is the same.
    expect(goalLine(waits("active", { until: UNTIL, next_check: null }), T0, LA)).toEqual(goalLine(waits(), T0, LA));
    // Any other state says since when, as it did, whatever wait hera serves with it.
    for (const state of ["blocked", "failed", "paused", "budget_limited", "complete", "something-new"]) {
      const line = goalLine(waits(state), T0, LA);
      expect([line?.wait, line?.sinceText, line?.word], state).toEqual([null, "since 13:02", L.goalWord(state)]);
    }
    expect(goalLine(goal("failed"), T0, LA)).toEqual({ state: "failed", word: "Failed", tone: "danger", since: SINCE, sinceText: "since 13:02", wait: null });
    // An active goal with no wait: no tone, and since when.
    expect(goalLine(goal("active"), T0, LA)).toEqual({ state: "active", word: "Active", tone: null, since: SINCE, sinceText: "since 13:02", wait: null });
  });
});
