// A session's goal, as the Fleet says it (John's words of 2026-12-04, "I can
// see very clearly that tron-dsv41f is blocked (the pi-goal-x status reports
// it as such). Why is it showing up with a green icon and Working?", and of
// 2026-12-06, "show a goal's Blocked or Paused state on the Fleet screen's
// rows too. Today only the summary under an empty Inbox shows it.").
//
// hera serves a session's goal as its own record states it (C8.26;
// wire/fleet.ts, SessionGoal): `state`, the record's word in lower case, and
// `since`, when it last changed. pi-goal-x has `active`, `paused`,
// `blocked`, `budget_limited` and `complete`; a word this build does not
// know is kept as sent.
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
// Pure: nothing here reads a clock or the page.
import * as L from "../lines";
import type { SessionGoal } from "../wire/fleet";
import { parseWireTime } from "../wire/time";

// The tone of a goal's state: the danger's for one that is blocked, and the attention's for one that waits.
export type GoalTone = "danger" | "attention";

const BLOCKED = "blocked";
const WAITS: readonly string[] = ["paused", "budget_limited"];
// The status under which a goal that only waits decides nothing: the session is in error, which is the worse news, and the summary's red already.
const WORSE = "error";

// The state of a session's goal where it decides how the session reads,
// null where its status does: a goal that reads blocked always; one that is
// paused or out of its budget unless the status is an error's; and no
// other state, `active`, `complete` and one this build does not know among
// them, nor a session with no goal.
export function decidingGoal(row: { status: string; goal: SessionGoal | null }): string | null {
  const state = row.goal?.state ?? null;
  if (state === BLOCKED) return state;
  return state !== null && WAITS.includes(state) && row.status !== WORSE ? state : null;
}

// The tone of the goal's state `state`; null for one that neither blocks nor waits.
export function goalTone(state: string): GoalTone | null {
  if (state === BLOCKED) return "danger";
  return WAITS.includes(state) ? "attention" : null;
}

// The mark of a session's goal on its row of the Fleet: its words, which say whose they are (`Goal blocked`; lines.ts, `goalMarkWord`), and its tone.
export interface GoalMark { state: string; word: string; tone: GoalTone }

// The mark of the row of a session of `status` whose goal is `goal`, where
// the goal decides (`decidingGoal`); null where it does not, and the row
// then says its status alone.
export function goalMark(row: { status: string; goal: SessionGoal | null }): GoalMark | null {
  const state = decidingGoal(row);
  const tone = state === null ? null : goalTone(state);
  return state === null || tone === null ? null : { state, word: L.goalMarkWord(state), tone };
}

// The line of a session's goal in its detail: the state's word, for every
// state the wire may send; its tone where it has one; and since when, as
// the record says: the wire time, for the look's time, and its words,
// `since 14:02` on the day of `nowMs` and `since 5 Dec 14:02` before it.
// Both are null where the record names no moment.
export interface GoalLine { state: string; word: string; tone: GoalTone | null; since: string | null; sinceText: string | null }

// The line of `goal`; null for a session with no goal, of which the detail says nothing.
export function goalLine(goal: SessionGoal | null, nowMs: number, timeZone: string): GoalLine | null {
  if (goal === null) return null;
  const moment = goal.since === null ? null : parseWireTime(goal.since);
  return { state: goal.state, word: L.goalWord(goal.state), tone: goalTone(goal.state), since: moment === null ? null : goal.since,
    sinceText: moment === null ? null : L.since(L.dated(moment, nowMs, timeZone, false)) };
}
