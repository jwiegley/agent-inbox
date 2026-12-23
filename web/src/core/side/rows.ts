// What a row of the Fleet shows (S10.1 to S10.5; C3.7, C3.8, C11.10): a
// session's row with its last line, a conductor's, a topic's, and the line
// under a host's heading. The gateway that serves this client serves C3.7
// whole.
//
// A screen draws these as they stand and decides nothing. Every text here is
// a member of the lines or hera's own, passed through: a session's word is
// the lines' map of its served status, its reason the served text, its doing
// and said lines hera's as the lines' members place them. This file holds no
// word and no reason of its own, and reads no reason's code. The client
// decides only ages and grey, by clock.ts.
//
// All of it is made from the fleet, which is held in memory only (C1.6):
// nothing here is stored, and nothing here changes what it was given.
import * as L from "../lines";
import { ageShortSeconds, ageSpokenSeconds, ageWithin } from "../stream/ages";
import type { Conductor, FleetHost, FleetSession, FleetSources, FleetTopic, SessionGoal, SessionRead, StewardStatus } from "../wire/fleet";
import { formatWireTime, parseWireTime } from "../wire/time";
import { clockOld, heldIsGrey, hostIsDown, readIsGrey, readingWith, secondsSince, sessionReading, sourceReading } from "./clock";
import type { FleetClock } from "./clock";
import { goalLine, goalMark } from "./goal";
import type { GoalLine, GoalMark } from "./goal";

// What joins the parts of a row's or a host's line: a middle dot between spaces, as the freshness line's segments are joined.
const JOINT = " \u00B7 ";

// A Conductor's `role` for a steward (C3.2).
const STEWARD_ROLE = "steward";

// A STATUS `doorbell` that the row reports. `ok` and a value this build does not know show nothing (C3.7).
const DOORBELL_MISSING = "missing";

// The dot of the look's tag beside a session's word (the look-and-feel
// addendum, 4.x): one of the five the stylesheet draws.
export type StatusDot = "running" | "idle" | "working" | "waiting" | "error";

// The dot beside the word of the served `status`: the attention's for a
// session that waits on John or on something outside itself, the error's,
// the working one's, and the idle ring for one at rest; null for a status
// outside the nine, which has no word to stand beside. None of the nine has
// the solid `running` dot. The word carries the meaning (S10.2): the dot only
// accompanies it.
export function statusDot(status: string): StatusDot | null {
  switch (status) {
    case "unreachable":
    case "needs_you":
    case "limited":
    case "stale":
      return "waiting";
    case "error":
      return "error";
    case "working":
      return "working";
    case "idle":
    case "paused":
    case "stopped":
      return "idle";
    default:
      return null;
  }
}

// The moment a stamp names; null for no stamp, and for one that is no wire
// time, which no decoded stamp is.
function momentOf(stamp: string | null): number | null {
  return stamp === null ? null : parseWireTime(stamp);
}

// C11.0's {time} of `stamp` in `timeZone`; null where the stamp names no moment.
function timeOf(stamp: string | null, timeZone: string): string | null {
  const moment = momentOf(stamp);
  return moment === null ? null : L.hm(moment, timeZone);
}

// The age of `stamp`, a stamp of hera's, as the lines write it inside `... ago`; null where the stamp names no moment.
function agoOf(stamp: string | null, clock: FleetClock): string | null {
  const moment = momentOf(stamp);
  return moment === null ? null : ageWithin(secondsSince(clock, moment));
}

// The parts of a row that are there.
function present(parts: readonly (string | null)[]): string[] {
  return parts.filter((part): part is string => part !== null);
}

// What a session's row shows (S10.1 to S10.4).
export interface FleetRow {
  // The session's id.
  id: string;
  // The served status, kept for the row's `data-status`, and read for the colour of the summary under an empty Inbox (stream/glance.ts).
  status: string;
  // The session's goal as served, null where hera knows none: what the summary under an empty Inbox reads (stream/glance.ts).
  goal: SessionGoal | null;
  // The goal's mark, `Goal blocked`, and its tone where the goal decides how the session reads (side/goal.ts), beside the title on the row, which
  // keeps the status's own word; null where the status alone does, and for a session with no goal.
  goalMark: GoalMark | null;
  // The goal's state for the session's detail and the inspector, whatever it is, and since when; null for a session with no goal.
  goalLine: GoalLine | null;
  // He has flagged the session as his to deal with at the computer (J272): the mark after its title, whatever its state. And the line of the session's
  // own screen, since when and what the flag does; null while it is not flagged, and until the snapshot says since when.
  flagged: boolean;
  flaggedLine: string | null;
  // The session's word; null for a status this build does not know, which shows its reason alone (C3.7).
  word: string | null;
  // The dot of the tag that holds the word; null with no word.
  dot: StatusDot | null;
  // The session's title, a Positron session's included (C1.6), and its id when it has none.
  title: string;
  host: string;
  // The gateway's `reason.text`, as it stands.
  reason: string;
  // `director`, `steward` or `conductor`; null for a session with no role.
  roleMark: string | null;
  // The doing line while the on-screen read gives one, else the said line, else null (C3.7's on-screen read).
  last: string | null;
  // `last` is grey: a doing line as the row is, a said line by the read that
  // served it, either once that read is more than 90 s behind the snapshot,
  // and either with its row while the snapshot marks the session's host
  // unreachable.
  lastGrey: boolean;
  // `as of {time}` for `last` while it is grey: a said line's from the read
  // its `said` comes from, and a line whose on-screen read is more than 90 s
  // behind the snapshot from that read's `at` when it has no other. Null
  // while `last` is not grey, for a doing line that is grey only as its row
  // is, when no time is known, when the row's own `asOf` reads the same,
  // which then says it once, and for a session of an unreachable host, whose
  // row and line are as of the host's last listing, the row's one `asOf`.
  lastAsOf: string | null;
  // Since the session's last activity, `11m`; null when the listing gives none.
  age: string | null;
  // The wire time of that activity, as served, for the element that draws the age; null when the listing gives none.
  lastActivityAt: string | null;
  // `as of {time}` while the row is grey; null when its host has never been listed.
  asOf: string | null;
  // The row's word, reason and age are as of a listing more than three of its
  // host's periods old, of a host the snapshot marks unreachable, or of a
  // snapshot the device read more than 90 s ago.
  grey: boolean;
  // The session's Positron mark (C1.6).
  positron: boolean;
  // The row as a screen reader says it.
  accessibilityLabel: string;
}

// A row's last line, whether it is grey, and the stamp it is then as of.
interface LastLine { text: string | null; grey: boolean; asOf: string | null }

// C3.7's rule for a row's last line: `doing: {doing}` while the read names
// what the session does, else its said line, with its time when the read
// gives one, else none.
//
// A doing line is from the session's row as its host last listed it, so it is
// grey as the row is. A said line is grey by the read that served it, or
// because the snapshot is old. Either is grey too once the on-screen read
// that served it is more than 90 s behind the snapshot (heldIsGrey): the
// model keeps a row's lines while the asks for them fail and after the row
// has left the rows asked for, and such a line is not what the session does
// or said now. When the read's `at` is not known, nothing is judged by it.
//
// `asOf` is what a grey line is as of, so that no colour says it alone: a
// said line's is the read's own `as_of`, when its `said` was read, and where
// the read gives none, the on-screen read's `at` while that is what greys
// it; a doing line's is the on-screen read's `at` while that greys it, and
// none while it is grey only as its row is, whose own `as of` then stands
// under it.
//
// While the snapshot marks the session's host unreachable, `hostDown`, the
// line, doing or said, is grey with its row and has no `asOf` of its own:
// hera reads no session of an unreachable host, so the line is what the
// session did or said when that host was last listed, and the row's `as of`
// says it once.
function lastLine(read: SessionRead | null, readAt: string | null, rowGrey: boolean, hostDown: boolean, clock: FleetClock, timeZone: string): LastLine {
  if (read === null) return { text: null, grey: false, asOf: null };
  // Both stamps are hera's: the read's `at`, and the snapshot's, which the clock holds as the moment its decoded `at` names.
  const held = readAt !== null && heldIsGrey(readAt, formatWireTime(clock.atMs));
  if (read.doing !== null) return { text: L.doing(read.doing), grey: rowGrey || held, asOf: held && !hostDown ? readAt : null };
  if (read.said === null) return { text: null, grey: false, asOf: null };
  const text = L.said(read.said, timeOf(read.said_at, timeZone));
  if (hostDown) return { text, grey: true, asOf: null };
  const grey = clockOld(clock) || (readAt !== null && readIsGrey(read.as_of, readAt)) || held;
  return { text, grey, asOf: grey ? read.as_of ?? (held ? readAt : null) : null };
}

// The row of `session`, whose host is `host` (null when the snapshot lists
// none of that name), with `read`, the on-screen read's answer for it, served
// by a read whose `at` is `readAt`. `flagged` says that he has flagged the
// session, as his own press or the stream says before the snapshot does
// (`FleetDeps.flagged`).
export function sessionRow(p: { session: FleetSession; host: FleetHost | null; read: SessionRead | null; readAt: string | null; clock: FleetClock;
  timeZone: string; flagged?: boolean }): FleetRow {
  const { session, host, clock, timeZone } = p;
  const listing = sessionReading(session, host, clock, timeZone);
  const word = L.fleetWord(session.status);
  const title = session.title ?? session.id;
  const roleMark = session.role === null ? null : L.roleMark(session.role);
  const activity = momentOf(session.last_activity_at);
  const idle = activity === null ? null : secondsSince(clock, activity);
  const last = lastLine(p.read, p.readAt, listing.grey, hostIsDown(host), clock, timeZone);
  const lastTime = timeOf(last.asOf, timeZone);
  const ownAsOf = lastTime === null ? null : L.asOf(lastTime);
  const lastAsOf = ownAsOf === listing.asOf ? null : ownAsOf;
  const mark = goalMark(session), flaggedAt = momentOf(session.flagged_at), flagged = p.flagged === true || flaggedAt !== null;
  return {
    id: session.id, status: session.status, goal: session.goal, goalMark: mark, goalLine: goalLine(session.goal, clock.nowMs, timeZone),
    flagged, flaggedLine: flaggedAt === null ? null : L.flaggedSays(L.dated(flaggedAt, clock.nowMs, timeZone, false)), word,
    dot: statusDot(session.status), title, host: session.host,
    reason: session.reason.text, roleMark, last: last.text, lastGrey: last.grey, lastAsOf, age: idle === null ? null : ageShortSeconds(idle),
    lastActivityAt: session.last_activity_at, asOf: listing.asOf, grey: listing.grey, positron: session.positron,
    accessibilityLabel: L.fleetRowSpoken(word, title, session.host, session.reason.text, roleMark, idle === null ? null : ageSpokenSeconds(idle),
      present([last.text, lastAsOf, listing.asOf]), mark === null ? null : mark.word, flagged),
  };
}

// What the director's or a steward's row shows (S10.5).
export interface ConductorRow {
  // The conductor's name.
  id: string;
  name: string;
  // A steward's `+{topic}`; null for the director.
  topic: string | null;
  // Its session's word; null without a session, and for a status this build does not know.
  word: string | null;
  // The dot of the tag that holds the word; null with no word.
  dot: StatusDot | null;
  // Its session's `reason.text`, as it stands; null wherever there is no session to give one.
  reason: string | null;
  // A steward's STATUS line, the director's running line, or `not running`.
  line: string;
  // The line as it takes room, with no age in it: what a detail keys the
  // stillness of its write controls by (`aboveStewardsControls` of
  // detailScreens.ts), since the drawn line ends in an age that the clock
  // counts on at every tick. For a steward with a STATUS, its tick, its
  // open and its active questions, whether it has a last post, and whether
  // the line says `doorbell missing`; for the director, whether it runs and
  // whether the scanner has a last pass; else the line itself, `no STATUS`
  // or `not running`, which holds no age. It is drawn nowhere.
  still: string;
  // `as of {time}` while the row is grey, from the read that greys it, the
  // earlier when both do; null when that source has never been read.
  asOf: string | null;
  // The row is as of a read of its source more than three periods old, or its
  // session's word and reason are as of a listing of the session's host more
  // than three of that host's periods old, or of a host the snapshot marks
  // unreachable, or the snapshot is one the device read more than 90 s ago.
  grey: boolean;
  // The row's own source alone is grey, `sources.stewards` for a steward and
  // `sources.conductors` for any other, or the snapshot is old; never by its
  // session's host's listing. What is as of that source and of nothing else
  // greys by this: a steward's Purpose, which is TOPIC.md's.
  sourceGrey: boolean;
  // The conductor's session, which a tap opens; null for a conductor that has none.
  sessionId: string | null;
  isSteward: boolean;
  // The row as a screen reader says it.
  accessibilityLabel: string;
}

// A steward's line from its STATUS: `no STATUS` without one, else its tick,
// its open and active questions and its last post, with `doorbell missing`
// after them while STATUS reports it so. The last post is hera's stamp, aged
// from the snapshot's `at`.
function stewardLineOf(status: StewardStatus | null, clock: FleetClock): string {
  if (status === null) return L.noStatus;
  const line = L.stewardLine(status.tick, status.open, status.active, agoOf(status.last_post_at, clock));
  return status.doorbell === DOORBELL_MISSING ? [line, L.doorbellMissing].join(JOINT) : line;
}

// A steward's line in its still form (`ConductorRow.still`): each part of
// `stewardLineOf` that takes room, in its own place, and no age. A last post
// is there or not, as the line reads `last post ... ago` or `last post
// none`: a stamp that names no moment is none.
function stewardStillOf(status: StewardStatus | null): string {
  if (status === null) return L.noStatus;
  return JSON.stringify([status.tick, status.open, status.active, momentOf(status.last_post_at) !== null, status.doorbell === DOORBELL_MISSING]);
}

// The row of `conductor`, whose session is `session` (null when the snapshot
// holds none for it), listed by `host` (null when the snapshot lists no host
// of the session's).
//
// A conductor with no `session_id` reads `not running`; a steward reads its
// STATUS line, or `no STATUS`, and is as of `sources.stewards`; any other
// reads whether it runs and the scanner's last pass, `scannerLastPassAt` from
// the health snapshot, and is as of `sources.conductors`. The last pass is
// hera's stamp, aged from the snapshot's `at`.
//
// The session counts only while the Conductor names one. Its word and its
// reason are the session's, which the Fleet draws nowhere else, and they are
// as of its host's listing: the row is grey by that listing too, as the
// session's own row would be, by `host`'s period, and a remote's when the
// snapshot does not list the host, and at once while the snapshot marks that
// host unreachable. A row with no session to show is judged by its source
// alone.
export function conductorRow(p: { conductor: Conductor; session: FleetSession | null; host: FleetHost | null; sources: FleetSources;
  scannerLastPassAt: string | null; clock: FleetClock; timeZone: string }): ConductorRow {
  const { conductor, sources, clock, timeZone } = p;
  const isSteward = conductor.role === STEWARD_ROLE;
  const topic = conductor.topic === null ? null : L.plus(conductor.topic);
  const session = conductor.session_id === null ? null : p.session;
  const word = session === null ? null : L.fleetWord(session.status);
  const reason = session === null ? null : session.reason.text;

  // The line, and beside it its still form, which holds no age.
  let line: string, still: string;
  if (conductor.session_id === null) {
    line = L.notRunning;
    still = line;
  } else if (isSteward) {
    const status = conductor.steward?.status ?? null;
    line = stewardLineOf(status, clock);
    still = stewardStillOf(status);
  } else {
    line = L.directorLine(conductor.running, agoOf(p.scannerLastPassAt, clock));
    still = JSON.stringify([conductor.running, momentOf(p.scannerLastPassAt) !== null]);
  }

  const own = sourceReading(isSteward ? sources.stewards : sources.conductors, clock, timeZone);
  const reading = session === null ? own : readingWith(own, sessionReading(session, p.host, clock, timeZone));
  return {
    id: conductor.name, name: conductor.name, topic, word, dot: session === null ? null : statusDot(session.status), reason, line, still,
    asOf: reading.asOf, grey: reading.grey, sourceGrey: own.grey, sessionId: conductor.session_id, isSteward,
    accessibilityLabel: L.conductorRowSpoken(conductor.name, topic, word, reason, line, reading.asOf),
  };
}

// What a topic's row shows (S10.5).
export interface TopicRow {
  // The channel, without its `+`.
  id: string;
  // `+{channel}`.
  name: string;
  // Its posts in 7 days, its newest post and its listed subscribers: `12 posts in 7 days \u00B7 last 18:48Z \u00B7 3 members`.
  line: string;
  // `as of {time}` while the row is grey; null when the channels have never been read.
  asOf: string | null;
  // The row is as of a read of `sources.channels` more than three periods old, or of a snapshot the device read more than 90 s ago.
  grey: boolean;
  // The steward whose topic this is; null for a topic with none.
  steward: string | null;
  // The row as a screen reader says it.
  accessibilityLabel: string;
}

// The row of `topic`, which is as of `sources.channels`. Its newest post
// keeps its own UTC form, whatever the device's zone.
export function topicRow(p: { topic: FleetTopic; sources: FleetSources; clock: FleetClock; timeZone: string }): TopicRow {
  const { topic } = p;
  const name = L.plus(topic.channel);
  const posted = momentOf(topic.last_post_at);
  const line = [L.posts(topic.posts_7d), L.lastPost(posted === null ? null : L.hmZ(posted)), L.members(topic.subscribers.length)].join(JOINT);
  const reading = sourceReading(p.sources.channels, p.clock, p.timeZone);
  return { id: topic.channel, name, line, asOf: reading.asOf, grey: reading.grey, steward: topic.steward,
    accessibilityLabel: L.topicRowSpoken(name, line, reading.asOf) };
}

// The line under a host's heading (S10.1): `unreachable since {time}`, from
// the host's `since`, while its listing fails, and `{n} archived` while it
// has any, joined by a middle dot; null when neither applies. A `since` that
// names no moment, which no decoded Host has, has no time to say, and the
// lines have no form without one: that part is then left out.
export function hostLine(host: FleetHost, timeZone: string): string | null {
  const since = host.reachable ? null : timeOf(host.since, timeZone);
  const parts = present([since === null ? null : L.hostUnreachableSince(since), host.archived > 0 ? L.archived(host.archived) : null]);
  return parts.length === 0 ? null : parts.join(JOINT);
}
