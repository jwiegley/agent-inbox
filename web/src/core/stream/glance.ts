// The fleet at a glance, where an Inbox that lists nothing leaves him
// (John's ruling of 2026-12-04, J158): one line a session, each with one of
// four colours.
//
//   green   it is working now;
//   yellow  it waits on something, is paused, or asks a question; or its
//           goal waits by its own schedule;
//   red     it is blocked: its goal reads blocked or failed, or the session
//           is in error;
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
import * as L from "../lines";
import { decidingGoal, goalTone } from "../side/goal";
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

// What a goal says over the status, where it says anything (John,
// 2026-12-04: "I can see very clearly that tron-dsv41f is blocked (the
// pi-goal-x status reports it as such). Why is it showing up with a green
// icon and Working?"). Where the goal decides is the Fleet's own rule
// (`decidingGoal` of side/goal.ts, which the Fleet's rows mark by too): a
// goal that reads blocked or has failed always; and one that is paused, out
// of its budget, or active with a wait scheduled (John's choice of
// 2026-12-06, "Scheduled wait shows yellow") unless the status is an
// error's, since an error is the worse news and red already. `active` with
// no wait, `complete` and a state this build does not know decide nothing.

// The colour of a session's line: red where its goal is blocked or has
// failed, whatever its status says; yellow where its goal is paused, out of
// its budget or waiting by its own schedule, unless its status is red; and
// else its status's own. Red is an error's too (the lead's reading of
// 2026-12-04: a session in error is as blocked as a session gets).
export function glanceColour(row: Pick<FleetRow, "status" | "goal">): GlanceColour {
  const reading = decidingGoal(row);
  if (reading === null) return statusColour(row.status);
  return goalTone(reading) === "danger" ? "red" : "yellow";
}

// The word of a session's line: its goal's, where the goal decided the
// colour, `Blocked`, `Failed`, `Paused`, `Budget limited` or `Waiting`; else
// the Fleet's word for its status, null for a status with none.
export function glanceWord(row: Pick<FleetRow, "status" | "goal" | "word">): string | null {
  const reading = decidingGoal(row);
  return reading === null ? row.word : L.goalWord(reading);
}

// What a press on a session's line sends that session (John's request of
// 2026-12-09, J198: "I want to be able to click on those lines. If it's a PI
// session that's paused, clicking on it sends goal resume. If it's a PI
// session that's blocked, clicking on it sends some predefined text ... why
// are you blocked or why are you paused and what can I do to help you get
// back to working on the goal?"). Only a Pi session's line has one, and only
// where its goal's word on the line is `Paused` or `Blocked`: the line he
// reads is what decides, so a paused goal under a status in error, which
// reads `Error`, has none.
export interface GlanceAct {
  kind: "resume" | "ask";
  // What is sent, as he would type it in the session's chat.
  text: string;
  // True for a line of the session's composer's own, a command (C3.4).
  asCommand: boolean;
  // The word at the line's end that says what a press does.
  hint: string;
}

// pi-goal-x's command that takes a paused goal up again.
export const GOAL_RESUME = "/goal-resume";

// The question a press asks a session whose goal is blocked.
export const ASK_WHY = "Why are you blocked, and what can I do to help you get back to working on the goal?";

// The tool's name of a Pi session, as the fleet serves it.
const PI = "pi";

export function glanceAct(row: Pick<FleetRow, "status" | "goal">, tool: string | null): GlanceAct | null {
  if (tool !== PI) return null;
  const reading = decidingGoal(row);
  if (reading === "paused") return { kind: "resume", text: GOAL_RESUME, asCommand: true, hint: "Resume" };
  if (reading === "blocked") return { kind: "ask", text: ASK_WHY, asCommand: false, hint: "Ask why" };
  return null;
}

// What a line's end says of a press on it: while it is on its way, once hera took it, and for how long that stands.
export const GLANCE_SENDING = "Sending\u2026";
export const GLANCE_SENT = "Sent";
export const GLANCE_SAID_MS = 20_000;

// How long a line must have stood in its place and its colour before it takes a press: a line that has just moved under his finger takes none.
export const GLANCE_STILL_MS = 600;

export interface GlanceLine {
  id: string;
  colour: GlanceColour;
  title: string;
  // The session's word: its goal's where that decided the colour, else the Fleet's for its status; null for a status with no word.
  word: string | null;
  host: string;
  // The row is as of an old listing (the Fleet's own grey).
  old: boolean;
  // What a press on the line sends its session; null for a line that takes no press.
  act: GlanceAct | null;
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
//
// `tools` is each session's tool by its id, as the fleet serves it: a line
// has what a press sends (`glanceAct`) only for a session it names, and a
// row as of an old listing has none, since its word may be no longer so.
export function glance(rows: readonly FleetRow[], tools: ReadonlyMap<string, string | null> = new Map()): Glance {
  const lines = rows.filter((row) => row.roleMark === null).map((row): GlanceLine => ({
    id: row.id, colour: glanceColour(row), title: row.title, word: glanceWord(row), host: row.host, old: row.grey,
    act: row.grey ? null : glanceAct(row, tools.get(row.id) ?? null),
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
