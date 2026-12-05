// The fleet at a glance, under an Inbox that lists nothing (John's ruling of
// 2026-12-04, J158): one line a session, each with one of four colours.
//
//   green   it is working now;
//   yellow  it waits on something, is paused, or asks a question;
//   red     it is blocked (an error of the session's; a goal that reads
//           blocked, once hera serves a session's goal);
//   grey    it is at rest: none of the three.
//
// The colour is read from the served status alone, the nine of C3.8, and a
// status this build does not know is grey. Pure: the rows are the Fleet's
// own (`FleetModel.fleetRow`), so a line says the word the Fleet says.
import type { FleetRow } from "../side/rows";

export type GlanceColour = "green" | "yellow" | "red" | "grey";

// The colour of a session whose served status is `status`.
//
// THE SEAM FOR A SESSION'S GOAL. John's red is "if the goal is showing as
// blocked", and hera serves no goal's state with a session yet (the
// gateway's job, under way on 2026-12-04). Until its field lands, red is an
// error's alone, which is the lead's reading of the same day: a session in
// error is blocked too. When the field lands this function takes it beside
// the status, and two of its values decide before the status does: a goal
// that reads blocked is red, and one that reads paused is yellow, his
// "is paused", which until then is the status `paused` alone, a steward's.
// Nothing else here need change: `glance` hands it a row.
export function glanceColour(status: string): GlanceColour {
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

export interface GlanceLine {
  id: string;
  colour: GlanceColour;
  title: string;
  // The Fleet's word for the session; null for a status with no word.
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
    id: row.id, colour: glanceColour(row.status), title: row.title, word: row.word, host: row.host, old: row.grey,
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
