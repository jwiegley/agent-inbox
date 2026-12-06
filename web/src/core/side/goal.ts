// A session's goal, as the Fleet says it (John's words of 2026-12-04, "I can
// see very clearly that tron-dsv41f is blocked (the pi-goal-x status reports
// it as such). Why is it showing up with a green icon and Working?", and of
// 2026-12-06, "show a goal's Blocked or Paused state on the Fleet screen's
// rows too. Today only the summary under an empty Inbox shows it.").
//
// hera serves a session's goal as its own record states it (C8.26;
// wire/fleet.ts, SessionGoal): `state`, the record's word in lower case,
// `since`, when it last changed, and `wait`, a wait the goal's own program
// has scheduled (CC-153). pi-goal-x has `active`, `paused`, `blocked`,
// `budget_limited` and `complete`, Claude Code's goals `failed` besides; a
// word this build does not know is kept as sent.
//
// One rule says where a goal decides how its session reads (`decidingGoal`),
// and both of its readers take it from here: the summary under an empty
// Inbox, which gives the session's line the goal's colour and word in the
// status's place (stream/glance.ts); and the Fleet's row, which keeps the
// status's own word, since the Fleet is where he reads the status itself,
// and sets the goal's state beside it as a mark that says whose it is,
// `Goal blocked` (`goalMark`). A session's detail says its goal's state
// whatever it is (`goalLine`).
//
// Pure: nothing here reads a clock or the page; a caller hands the moment in.
import * as L from "../lines";
import type { SessionGoal } from "../wire/fleet";
import { parseWireTime } from "../wire/time";

// The tone of a goal's reading: the danger's for one that is blocked or has failed, and the attention's for one that waits.
export type GoalTone = "danger" | "attention";

// What a goal says of its session where it says anything: its state, where
// that is one that stops it (`blocked`, `failed`) or holds it (`paused`,
// `budget_limited`); and `waiting`, which is no state of the wire's, for a
// goal that is `active` and has a wait scheduled (John's choice of
// 2026-12-06, "Scheduled wait shows yellow"): the session is at rest by its
// own plan, and reads as one that waits, not as one that works or is idle.
export type GoalReading = "blocked" | "failed" | "paused" | "budget_limited" | "waiting";

const STOPPED: readonly string[] = ["blocked", "failed"];
const HELD: readonly string[] = ["paused", "budget_limited"];
const ACTIVE = "active";
// The status under which a goal that only waits decides nothing: the session is in error, which is the worse news, and the summary's red already.
const WORSE = "error";

// What `goal` says by itself, whatever its session's status: null for one
// that says nothing, `active` with no wait, `complete` and a state this
// build does not know among them. A wait is read only of an active goal: a
// goal that is blocked or paused says that, with a wait or without.
export function goalReading(goal: SessionGoal | null): GoalReading | null {
  if (goal === null) return null;
  if (goal.state === "blocked" || goal.state === "failed" || goal.state === "paused" || goal.state === "budget_limited") return goal.state;
  return goal.state === ACTIVE && goal.wait !== null ? "waiting" : null;
}

// What a session's goal says where it decides how the session reads, null
// where its status does: a goal that is blocked or has failed always; one
// that is paused, out of its budget or waiting by its own schedule unless
// the status is an error's; and no other, nor a session with no goal.
export function decidingGoal(row: { status: string; goal: SessionGoal | null }): GoalReading | null {
  const reading = goalReading(row.goal);
  if (reading === null || STOPPED.includes(reading)) return reading;
  return row.status !== WORSE ? reading : null;
}

// The tone of the reading `reading`.
export function goalTone(reading: GoalReading): GoalTone {
  return STOPPED.includes(reading) ? "danger" : "attention";
}

// The mark of a session's goal on its row of the Fleet: its words, which say whose they are (`Goal blocked`; lines.ts, `goalMarkWord`), and its tone.
export interface GoalMark { state: GoalReading; word: string; tone: GoalTone }

// The mark of the row of a session of `status` whose goal is `goal`, where
// the goal decides (`decidingGoal`); null where it does not, and the row
// then says its status alone.
export function goalMark(row: { status: string; goal: SessionGoal | null }): GoalMark | null {
  const reading = decidingGoal(row);
  return reading === null ? null : { state: reading, word: L.goalMarkWord(reading), tone: goalTone(reading) };
}

// The line of a session's goal in its detail: the state's word, for every
// state the wire may send; the tone of what the goal says by itself, where
// it says anything; and one of two things after the word. For an active
// goal with a wait scheduled, the wait (`wait`): its `until` as the wire
// sent it, for the look's time, and its words, `waiting until 15:00` while
// that moment is ahead of `nowMs` and `wait ended 15:00` once it is not,
// with the day before the time where it is not the day of `nowMs`. For any
// other, since when the state stands, as the record says (`since`,
// `sinceText`): `since 14:02`, or `since 5 Dec 14:02`; both null where the
// record names no moment, and where the wait is said in their place.
export interface GoalLine {
  state: string;
  word: string;
  tone: GoalTone | null;
  since: string | null;
  sinceText: string | null;
  wait: { until: string; text: string } | null;
}

// The line of `goal`; null for a session with no goal, of which the detail says nothing.
export function goalLine(goal: SessionGoal | null, nowMs: number, timeZone: string): GoalLine | null {
  if (goal === null) return null;
  const reading = goalReading(goal);
  const base = { state: goal.state, word: L.goalWord(goal.state), tone: reading === null ? null : goalTone(reading) };
  const until = reading === "waiting" && goal.wait !== null ? parseWireTime(goal.wait.until) : null;
  if (until !== null && goal.wait !== null) {
    const time = L.dated(until, nowMs, timeZone, false);
    return { ...base, since: null, sinceText: null, wait: { until: goal.wait.until, text: until > nowMs ? L.goalWaitingUntil(time) : L.goalWaitEnded(time) } };
  }
  const moment = goal.since === null ? null : parseWireTime(goal.since);
  return { ...base, since: moment === null ? null : goal.since, sinceText: moment === null ? null : L.since(L.dated(moment, nowMs, timeZone, false)), wait: null };
}
