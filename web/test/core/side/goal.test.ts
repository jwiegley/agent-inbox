// A session's goal as the Fleet says it (core/side/goal.ts; John's words of 2026-12-04 and 2026-12-06): the one rule of where a goal decides how
// its session reads, which the summary under an empty Inbox and the Fleet's rows both take; the mark of a row; and the line of a detail, for
// every state the wire may send, a state this build does not know and no goal at all.
//
// Time is the test's clock, at T0, which is 14:20:05 on Saturday 7 November 2026 in Los Angeles. Every character outside ASCII is written as
// its escape.
import { describe, expect, it } from "vitest";
import { decidingGoal, goalLine, goalMark, goalTone } from "../../../src/core/side/goal";
import { glanceColour, glanceWord } from "../../../src/core/stream/glance";
import { STATUS_PRECEDENCE } from "../../../src/core/wire/fleet";
import type { SessionGoal } from "../../../src/core/wire/fleet";
import * as L from "../../../src/core/lines";
import { T0 } from "../../support/keys";
import { readText } from "../../support/node";

const LA = "America/Los_Angeles", TOKYO = "Asia/Tokyo";
const SINCE = "2026-11-07T21:02:00.000Z";
const goal = (state: string, since: string | null = SINCE): SessionGoal => ({ state, since });
// The nine statuses hera serves, and two this build does not know.
const STATUSES: readonly string[] = [...STATUS_PRECEDENCE, "something-new", ""];
// pi-goal-x's five states, and one this build does not know.
const STATES: readonly string[] = ["active", "paused", "blocked", "budget_limited", "complete", "something-new"];

describe("where a session's goal decides how it reads", () => {
  it("aBlockedGoalDecidesUnderEveryStatus", () => {
    for (const status of STATUSES) expect(decidingGoal({ status, goal: goal("blocked") }), status).toBe("blocked");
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
      for (const state of [...STATES, null]) {
        const row = { status, goal: state === null ? null : goal(state), word: L.fleetWord(status) };
        const mark = goalMark(row), what = String(state) + " under " + status;
        // The summary's one word is the goal's bare word; the row's mark says whose it is.
        expect(glanceWord(row), what).toBe(mark === null ? row.word : L.goalWord(mark.state));
        if (mark !== null) expect(mark.word, what).toBe(L.goalMarkWord(mark.state));
        if (mark === null) expect(glanceColour(row), what).toBe(glanceColour({ status, goal: null }));
        else expect(glanceColour(row), what).toBe(mark.tone === "danger" ? "red" : "yellow");
      }
    }
    // The summary keeps no copy of the rule or of the words: it takes both from here and from the lines.
    const glance = readText("src/core/stream/glance.ts");
    expect(glance).toContain('import { decidingGoal } from "../side/goal";');
    expect([/function decidingGoal/.test(glance), /GOAL_WORD|GOAL_WAITS|"Budget limited"/.test(glance)]).toEqual([false, false]);
  });
});

describe("the mark of a session's goal on its row", () => {
  it("saysWhoseItIsInTheDangersToneForBlockedAndTheAttentionsForAGoalThatWaits", () => {
    expect(goalMark({ status: "working", goal: goal("blocked") })).toEqual({ state: "blocked", word: "Goal blocked", tone: "danger" });
    expect(goalMark({ status: "idle", goal: goal("paused") })).toEqual({ state: "paused", word: "Goal paused", tone: "attention" });
    expect(goalMark({ status: "working", goal: goal("budget_limited") })).toEqual({ state: "budget_limited", word: "Goal over budget", tone: "attention" });
    // A session that is itself paused and whose goal is paused: the status's word is the Fleet's, and the mark says that it is the goal's.
    expect([L.fleetWord("paused"), goalMark({ status: "paused", goal: goal("paused") })?.word]).toEqual(["Paused", "Goal paused"]);
    expect([goalTone("blocked"), goalTone("paused"), goalTone("budget_limited"), goalTone("active"), goalTone("complete"), goalTone("something-new"), goalTone("")])
      .toEqual(["danger", "attention", "attention", null, null, null, null]);
  });

  it("isNoneWhereTheGoalDoesNotDecide", () => {
    for (const state of ["active", "complete", "something-new"]) expect(goalMark({ status: "working", goal: goal(state) }), state).toBeNull();
    expect([goalMark({ status: "working", goal: null }), goalMark({ status: "error", goal: goal("paused") }), goalMark({ status: "error", goal: goal("budget_limited") })]).toEqual([null, null, null]);
    expect(goalMark({ status: "error", goal: goal("blocked") })?.tone).toBe("danger");
    // Since when is nothing to the mark.
    expect(goalMark({ status: "working", goal: goal("blocked", null) })).toEqual(goalMark({ status: "working", goal: goal("blocked") }));
  });
});

describe("the line of a session's goal in its detail", () => {
  it("saysEveryStateByItsWordAndAStateItDoesNotKnowAsSent", () => {
    expect(STATES.map((state) => { const line = goalLine(goal(state), T0, LA); return [line?.state, line?.word, line?.tone]; })).toEqual([
      ["active", "Active", null], ["paused", "Paused", "attention"], ["blocked", "Blocked", "danger"], ["budget_limited", "Budget limited", "attention"],
      ["complete", "Complete", null], ["something-new", "something-new", null],
    ]);
  });

  it("saysNothingOfASessionWithNoGoal", () => {
    expect(goalLine(null, T0, LA)).toBeNull();
  });

  it("saysSinceWhenByTheDayAndTheZoneAndNothingWhereTheRecordNamesNoMoment", () => {
    expect(goalLine(goal("blocked"), T0, LA)).toEqual({ state: "blocked", word: "Blocked", tone: "danger", since: SINCE, sinceText: "since 13:02" });
    // An earlier day has its date; and the day is the zone's own: 21:02Z on the 7th is the 8th in Tokyo.
    expect(goalLine(goal("blocked", "2026-11-05T19:30:00.000Z"), T0, LA)?.sinceText).toBe("since 5 Nov 11:30");
    expect(goalLine(goal("blocked"), T0, TOKYO)?.sinceText).toBe("since 06:02");
    // 10:00Z on the 7th is that morning in Los Angeles, the day of the clock, and the evening before the clock's day in Tokyo.
    expect([goalLine(goal("blocked", "2026-11-07T10:00:00.000Z"), T0, LA)?.sinceText, goalLine(goal("blocked", "2026-11-07T10:00:00.000Z"), T0, TOKYO)?.sinceText])
      .toEqual(["since 02:00", "since 7 Nov 19:00"]);
    // No moment: the state alone.
    expect(goalLine(goal("paused", null), T0, LA)).toEqual({ state: "paused", word: "Paused", tone: "attention", since: null, sinceText: null });
    expect(goalLine(goal("paused", "not a time"), T0, LA)).toEqual({ state: "paused", word: "Paused", tone: "attention", since: null, sinceText: null });
  });
});
