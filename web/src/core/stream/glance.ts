// The fleet at a glance, where an Inbox that lists nothing leaves him
// (John's ruling of 2026-12-04, J158): one line a session, each with one of
// four colours.
//
//   green   it is working now;
//   yellow  it waits on something, is paused, or asks a question;
//   red     it is blocked: its goal reads blocked, or the session is in
//           error;
//   grey    it is at rest: none of the three.
//
// The colour is read from the session's goal first, where hera serves one,
// and then from its served status, the nine of C3.8; a status this build
// does not know is grey. Pure: the rows are the Fleet's own
// (`FleetModel.fleetRow`), so a line says the word the Fleet says, but
// where its goal decides its colour, which then says its own word.
//
// A conductor's session has no line, the director's and a steward's among
// them (John's ruling of 2026-12-04, J160: "The conductors and stewards almost
// never actually 'need' me. Don't show them in the status list."): the rows
// that bear a role's mark are left out, and the head counts the rest. The
// mark is the row's reading of the wire's `role`, which C3.7 reads as none
// where it is outside the three: a role this build does not know has its
// line, as it has its row in the Fleet.
import type { FleetRow } from "../side/rows";

export type GlanceColour = "green" | "yellow" | "red" | "grey";

// The colour of a served status alone.
function statusColour(status: string): GlanceColour {
  switch (status) {
    case "working":
      return "green";
    case "needs_you":
    case "limited":
    case "paused":
    case "stale":
    case "unreachable":
      return "yellow";
    case "error":
      return "red";
    default:
      return "grey";
  }
}

// What a goal's state says over the status, where it says anything (John,
// 2026-12-04: "I can see very clearly that tron-dsv41f is blocked (the
// pi-goal-x status reports it as such). Why is it showing up with a green
// icon and Working?"). The states are the record's own, in lower case:
// `blocked`, `paused` and `budget_limited` decide; `active`, `complete` and
// a state this build does not know decide nothing.
const BLOCKED = "blocked";
const GOAL_WAITS: readonly string[] = ["paused", "budget_limited"];
// The word of a line whose goal decided its colour, in the Fleet's own case.
const GOAL_WORD: Readonly<Record<string, string>> = { blocked: "Blocked", paused: "Paused", budget_limited: "Budget limited" };

// The state of `row`'s goal where it decides the line, null where the status
// does: a goal that reads blocked always; one that is paused or out of its
// budget unless the status is red already, since an error is the worse news.
function decidingGoal(row: Pick<FleetRow, "status" | "goal">): string | null {
  const state = row.goal?.state ?? null;
  if (state === BLOCKED) return state;
  return state !== null && GOAL_WAITS.includes(state) && statusColour(row.status) !== "red" ? state : null;
}

// The colour of a session's line: red where its goal reads blocked,
// whatever its status says; yellow where its goal is paused or out of its
// budget, unless its status is red; and else its status's own. Red is an
// error's too (the lead's reading of 2026-12-04: a session in error is as
// blocked as a session gets).
export function glanceColour(row: Pick<FleetRow, "status" | "goal">): GlanceColour {
  const state = decidingGoal(row);
  if (state === BLOCKED) return "red";
  return state !== null ? "yellow" : statusColour(row.status);
}

// The word of a session's line: its goal's, where the goal decided the
// colour, `Blocked`, `Paused` or `Budget limited`; else the Fleet's word
// for its status, null for a status with none.
export function glanceWord(row: Pick<FleetRow, "status" | "goal" | "word">): string | null {
  const state = decidingGoal(row);
  return state === null ? row.word : GOAL_WORD[state] ?? row.word;
}

export interface GlanceLine {
  id: string;
  colour: GlanceColour;
  title: string;
  // The session's word: its goal's where that decided the colour, else the Fleet's for its status; null for a status with no word.
  word: string | null;
  host: string;
  // The row is as of an old listing (the Fleet's own grey).
  old: boolean;
}

// The colours in the order the lines stand: what most wants a look first.
const ORDER: readonly GlanceColour[] = ["red", "yellow", "green", "grey"];

export interface Glance {
  lines: GlanceLine[];
  // How many lines bear each colour, in ORDER.
  counts: { colour: GlanceColour; n: number }[];
}

// The glance of the Fleet's rows: by colour in ORDER, then by title and id,
// so that a line moves only when its session's colour changes.
//
// A conductor's session has no line, the director's and a steward's among
// them (John's ruling of 2026-12-04, J160: "The conductors and stewards almost
// never actually 'need' me. Don't show them in the status list."): the rows
// that bear a role's mark are left out, and the head counts the rest.
export function glance(rows: readonly FleetRow[]): Glance {
  const lines = rows.filter((row) => row.roleMark === null).map((row): GlanceLine => ({
    id: row.id, colour: glanceColour(row), title: row.title, word: glanceWord(row), host: row.host, old: row.grey,
  }));
  lines.sort((a, b) => ORDER.indexOf(a.colour) - ORDER.indexOf(b.colour) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  return { lines, counts: ORDER.map((colour) => ({ colour, n: lines.filter((line) => line.colour === colour).length })) };
}

// What each colour is called in the summary's head.
export const GLANCE_WORD: Record<GlanceColour, string> = { red: "blocked", yellow: "waiting", green: "working", grey: "at rest" };

// The head's line: `3 working \u00B7 2 waiting \u00B7 41 at rest`, a colour with no session left out.
export function glanceHead(counts: Glance["counts"]): string {
  return counts.filter((count) => count.n > 0).map((count) => count.n + " " + GLANCE_WORD[count.colour]).join(" \u00B7 ");
}

// The summary's name, as a screen reader says it.
export const GLANCE_LABEL = "Fleet";

// What a screen reader says before a line's word, where the dot's colour says it to the eye.
export function glanceSpoken(colour: GlanceColour): string {
  return GLANCE_WORD[colour] + ": ";
}
