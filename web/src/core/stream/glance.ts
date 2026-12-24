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
import type { FleetModel } from "../side/fleetModel";
import { decidingGoal, goalTone } from "../side/goal";
import type { FleetRow } from "../side/rows";
import type { Settings } from "../store/settings";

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

// What the two links of a session's line send that session (John's request
// of 2026-12-09, J198: "I want to be able to click on those lines. If it's a
// PI session that's paused, clicking on it sends goal resume. If it's a PI
// session that's blocked, clicking on it sends some predefined text"; and
// his word a few minutes on, J199: "for all of the blocked and the paused I
// would like there to be two links next to the session name. One is the
// resume link to send the goal resume command, and the other is a Y link
// which sends that question I told you asking why are you blocked or paused
// and what can I do to help you continue work on the goal"). Only a Pi
// session's line has them, and only where its goal's word on the line is
// `Paused` or `Blocked`: the line he reads is what decides, so a paused goal
// under a status in error, which reads `Error`, has none.
export interface GlanceAct {
  kind: "resume" | "why";
  // What is sent, as he would type it in the session's chat.
  text: string;
  // True for a line of the session's composer's own, a command (C3.4).
  asCommand: boolean;
  // The link's word.
  label: string;
  // What the link does, said whole, for a screen reader and a pointer that rests on it.
  says: string;
}

// pi-goal-x's command that takes a goal up again.
export const GOAL_RESUME = "/goal-resume";

// The question the Why link asks, in John's words of 2026-12-09 (J200: "This is the text for the "why" question,
// although it should be customizable in the Settings"), of a goal that reads paused and of one that reads blocked alike.
export const WHY_TEXT = "Why are you blocked, or paused? What is needed and how can I help you to continue?";

// The Why link's question as the device's settings have it: his own where he has written one in Settings, else the build's.
export function whyText(settings: Pick<Settings, "why_question">): string {
  return settings.why_question ?? WHY_TEXT;
}

// The tool's name of a Pi session, as the fleet serves it.
const PI = "pi";

// The links of a session's line, Resume and then Why; none for a line that has none.
//
// `why` is the Why link's question, the setting's where he has written one.
export function glanceActs(row: Pick<FleetRow, "status" | "goal">, tool: string | null, why: string = WHY_TEXT): readonly GlanceAct[] {
  if (tool !== PI) return [];
  const reading = decidingGoal(row);
  if (reading !== "paused" && reading !== "blocked") return [];
  return [
    { kind: "resume", text: GOAL_RESUME, asCommand: true, label: L.resume, says: "Resume the goal" },
    { kind: "why", text: why, asCommand: false, label: "Why", says: "Ask why it is " + reading },
  ];
}

// What a link is called to a screen reader: what it does, and of which session.
export function linkSpoken(act: GlanceAct, title: string): string {
  return act.says + ": " + title;
}

// What a line says after a press on one of its links: while it is on its way, once hera took it, and for how long that stands.
export const GLANCE_SENDING = "Sending\u2026";
export const GLANCE_SENT = "Sent";
export const GLANCE_SAID_MS = 20_000;

// How long a line must have stood in its place and its colour before its links take a press: a line that has just moved under his finger takes none.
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
  // The line's links, Resume and Why, and what each sends its session; none for a line that has no link.
  acts: readonly GlanceAct[];
  // Its goal's state and since when that stands, as one text, by which a press knows a goal that has moved since (side/quickSays.ts); empty for none.
  goal: string;
  // Its session is at work now, by the status hera serves, whatever its goal says: Resume all leaves such a one (side/quickSays.ts).
  working: boolean;
  // He has flagged its session as his to deal with at the computer (J272): the line bears the mark, whatever its colour and its word, and Resume all leaves it.
  flagged: boolean;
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
// has its links (`glanceActs`) only for a session it names, and a row as
// of an old listing has none, since its word may be no longer so. Nor has
// one he has flagged (J276 of 2026-12-24: "it should not have "Resume" or
// "Why" buttons next to it in the session list either").
export function glance(rows: readonly FleetRow[], tools: ReadonlyMap<string, string | null> = new Map(), why: string = WHY_TEXT): Glance {
  const lines = rows.filter((row) => row.roleMark === null).map((row): GlanceLine => ({
    id: row.id, colour: glanceColour(row), title: row.title, word: glanceWord(row), host: row.host, old: row.grey,
    acts: row.grey || row.flagged ? [] : glanceActs(row, tools.get(row.id) ?? null, why), goal: row.goal === null ? "" : row.goal.state + " " + (row.goal.since ?? ""),
    working: row.status === "working", flagged: row.flagged,
  }));
  lines.sort((a, b) => ORDER.indexOf(a.colour) - ORDER.indexOf(b.colour) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  return { lines, counts: ORDER.map((colour) => ({ colour, n: lines.filter((line) => line.colour === colour).length })) };
}

// The glance of `fleet` as it stands at `nowMs` by the page's clock, a row of each session its snapshot lists; null with no snapshot.
export function glanceOfFleet(fleet: Pick<FleetModel, "state" | "fleetRow">, nowMs: number, timeZone: string, why: string = WHY_TEXT): Glance | null {
  const snapshot = fleet.state.get().snapshot;
  return snapshot === null ? null
    : glance(snapshot.sessions.flatMap((one) => fleet.fleetRow(one, nowMs, timeZone) ?? []), new Map(snapshot.sessions.map((one) => [one.id, one.tool])), why);
}

// What each colour is called in the summary's head.
export const GLANCE_WORD: Record<GlanceColour, string> = { red: "blocked", yellow: "waiting", green: "working", grey: "at rest" };

// The head's line: `3 working \u00B7 2 waiting \u00B7 41 at rest`, a colour with no session left out.
export function glanceHead(counts: Glance["counts"]): string {
  return counts.filter((count) => count.n > 0).map((count) => count.n + " " + GLANCE_WORD[count.colour]).join(" \u00B7 ");
}

// Whether the summary stands beside the list, in the detail's pane (two
// columns and three). It comes when the Inbox lists nothing, and from then
// it stays while he is on the stream's own route, though items come to the
// list meanwhile (John, 2026-12-09, J201: "If I've answered everything in
// the inbox and then I see the list of sessions with their status icons,
// and then a new item appears in the inbox, do not change the view of the
// items with their statuses. I haven't selected one of the new items from
// the inbox yet, so I want to stay on the list of items so that I can click
// Resume or Y as I wish. Only when I have clicked a newly appearing inbox
// item should my view on the right change"). `held` is what this said at
// the drawing before; an item's screen, or any other route, lets it go, and
// so does one column, where the summary is the list's own.
export function glanceStays(held: boolean, at: { wide: boolean; onStream: boolean; clear: boolean }): boolean {
  return at.wide && at.onStream && (held || at.clear);
}

// The summary's name, as a screen reader says it.
export const GLANCE_LABEL = "Fleet";

// What a screen reader says before a line's word, where the dot's colour says it to the eye.
export function glanceSpoken(colour: GlanceColour): string {
  return GLANCE_WORD[colour] + ": ";
}
