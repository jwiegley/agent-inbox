// The Fleet's header line (C10.2, S10.4), the feed's own health, and the one
// line the Fleet's list draws under it. FleetHeader of
// Side/FleetPresentation.swift and HealthLines.fleetSourceFailure of
// Stream/Freshness.swift, carried, less an older gateway's snapshot: the
// gateway that serves this client serves C3.7 whole, so a snapshot held is
// one that serves its sessions.
//
// A screen draws these as they stand and decides nothing. Every text here is
// a member of the lines or hera's own, passed through: the first segment is
// the freshness line's own first, hera's refusal and a fault's line among
// what it may read, and the scanner's is the freshness line's too. The
// client decides only the ages and what is old, by clock.ts.
//
// The frame's freshness line stays above the Fleet (the coordinator's ruling
// E18), so the header is drawn as two lines: the freshness line says the
// connection and the scanner's silence, and the Fleet's own line under it
// says the rest (ownSegments). C10.2's whole order is headerSegments, which
// is what the list's line is judged against, so that nothing either line
// says is said again under them.
//
// All of it is made from the fleet, which is held in memory only (C1.6):
// nothing here is stored, and nothing here changes what it was given.
import * as L from "../lines";
import type { Connection, SyncState } from "../net/sync";
import { ageShortSeconds } from "../stream/ages";
import { connectionSegment, freshnessSegments } from "../stream/freshness";
import type { FleetHost, FleetSnapshot } from "../wire/fleet";
import type { Health } from "../wire/health";
import { parseWireTime } from "../wire/time";
import { clockOld, isGrey, secondsSince } from "./clock";
import type { FleetClock } from "./clock";

// What the header is made from: the engine's `state` and the page's
// `connection`; the snapshot held, null before the first read and after a
// purge; the gateway's health, null until the page has received one; the
// snapshot's clock, null when no snapshot's read is there to count from,
// which leaves the ages and `as of` out; the zone clock times are said in;
// and the page's clock, by which the first segment counts.
export interface HeaderGiven {
  state: SyncState["name"];
  connection: Connection;
  snapshot: FleetSnapshot | null;
  health: Health | null;
  clock: FleetClock | null;
  timeZone: string;
  nowMs: number;
}

// The fleet's three readers in the order their failure lines take, by their names in the health snapshot's `sources`.
const READERS: readonly string[] = ["channels", "mail_doctor", "session_output"];

// A source's state in the health snapshot's `sources` from which its failure line shows (C10.1).
const UNREADABLE = "unreadable";

// The failure line of `source`, by its name in the health snapshot's
// `sources`, while it reads `state` (C10.1, C10.2): the lines' own for one of
// the fleet's three readers that reads `unreadable`. Null for any other
// state, for a source the snapshot does not name, whose `state` is null, and
// for every other source, which has no line here.
export function fleetSourceFailure(source: string, state: string | null): string | null {
  return state === UNREADABLE ? L.fleetSourceFailed(source) : null;
}

// The clock time of `stamp` in `timeZone`; null for a stamp that is no wire time, which names no moment to say.
function timeOf(stamp: string, timeZone: string): string | null {
  const moment = parseWireTime(stamp);
  return moment === null ? null : L.hm(moment, timeZone);
}

// The snapshot was read more than 90 s ago by the device's clock; never so without a clock.
function isOld(clock: FleetClock | null): boolean {
  return clock !== null && clockOld(clock);
}

// The segment for `host`, whose listing fails: `{host} unreachable {age}`,
// the age counted on `clock` since the host's `since`, when its listing began
// to fail, and left out without a clock and for a `since` that names no
// moment.
function unreachable(host: FleetHost, clock: FleetClock | null): string {
  const since = parseWireTime(host.since);
  return L.hostUnreachable(host.host, clock === null || since === null ? null : ageShortSeconds(secondsSince(clock, since)));
}

// The segment for `host`, whose `mail_paused` is true. A Host's `mail_paused`
// is as of `sources.mail_doctor` (C3.7): while that source is grey against
// the snapshot's `at`, or the snapshot itself is `old`, the segment says
// since when, `mail paused on {host} as of {time}`, `{time}` from the
// doctor's `as_of`. With no `as_of` to give, the segment stands as it is: the
// gateway serves no pause before a good read, so that state is no gateway's.
function mailPaused(host: string, snapshot: FleetSnapshot, old: boolean, timeZone: string): string {
  const doctor = snapshot.sources.mail_doctor;
  const asOf = doctor?.as_of ?? null;
  if (doctor === null || asOf === null || !(old || isGrey(asOf, doctor.period_s, snapshot.at))) return L.mailPaused(host, null);
  return L.mailPaused(host, timeOf(asOf, timeZone));
}

// The scanner's silence as the freshness line has it, for `given`: its
// segment of that kind, which is there from a `scanner.silent_s` of 300 and
// is none below it and while the gateway has measured none.
function scannerSilent(given: HeaderGiven): string[] {
  const freshness = freshnessSegments({ state: given.state, connection: given.connection, alarms: 0, health: given.health, counts: null,
    updateReady: false, nowMs: given.nowMs, timeZone: given.timeZone });
  return freshness.filter((segment) => segment.kind === "scannerSilent").map((segment) => segment.text);
}

// The header's segments after its first, over `snapshot`, in C10.2's order,
// with `scanner`, the scanner's silence or nothing, in its place among them.
//
// `as of {time}`, from the snapshot's `at`, while the device read it more
// than 90 s ago; `scanner`; `{host} {n}` for the first host, hera, and the
// sessions it lists; `remotes {n}`, the other hosts' summed, while there is
// one; `{host} unreachable {age}` for each host whose listing fails, in the
// snapshot's order; `mail paused on {host}` for each host whose
// `mail_paused` is true, which says since when while the read behind it is
// old; and the failure line of each of the fleet's readers that the health
// snapshot calls `unreadable`.
function afterTheFirst(given: HeaderGiven, snapshot: FleetSnapshot, scanner: readonly string[]): string[] {
  const old = isOld(given.clock);
  const at = old ? timeOf(snapshot.at, given.timeZone) : null;
  const segments = at === null ? [] : [L.asOf(at)];
  segments.push(...scanner);
  const [first, ...remotes] = snapshot.hosts;
  if (first !== undefined) segments.push(L.fleetHostCount(first.host, first.listed));
  if (remotes.length > 0) segments.push(L.fleetRemotes(remotes.reduce((sum, host) => sum + host.listed, 0)));
  for (const host of snapshot.hosts) if (!host.reachable) segments.push(unreachable(host, given.clock));
  for (const host of snapshot.hosts) if (host.mail_paused === true) segments.push(mailPaused(host.host, snapshot, old, given.timeZone));
  for (const reader of READERS) {
    const failure = fleetSourceFailure(reader, given.health?.sources?.[reader] ?? null);
    if (failure !== null) segments.push(failure);
  }
  return segments;
}

// The header's segments that apply, in C10.2's order.
//
// The first is the freshness line's first: the connection's line, or hera's
// refusal, the clock's line or a fault's where one stands
// (connectionSegment). The others show only over a snapshot, so before the
// first read and after a purge the header is that segment alone; they are
// afterTheFirst's, with the scanner's silence as the freshness line has it.
export function headerSegments(given: HeaderGiven): string[] {
  const first = connectionSegment(given.state, given.connection, given.nowMs, given.timeZone);
  return given.snapshot === null ? [first] : [first, ...afterTheFirst(given, given.snapshot, scannerSilent(given))];
}

// The header's segments that the Fleet draws as its own line under the
// frame's freshness line: headerSegments' in their order, less the first and
// the scanner's silence, which the freshness line already says. None with no
// snapshot.
export function ownSegments(given: HeaderGiven): string[] {
  return given.snapshot === null ? [] : afterTheFirst(given, given.snapshot, []);
}

// The model's own line as the Fleet's list draws it under the header whose
// segments are `segments`: `line`, but null where the header already says
// it, word for word, as one of its segments. The line of a read that got no
// answer is the page's offline line, which is the header's first segment
// while the page does not hear hera, and hera's refusal is that segment
// while it stands: said once, in the header. Any other line, a refusal the
// header does not carry or the offline line under a header that still reads
// Live, stands. The model's line is the snapshot read's alone: a chat that
// could not be opened says so on the page's notice, never here (the ruling
// E21).
export function ownLine(line: string | null, segments: readonly string[]): string | null {
  return line === null || segments.includes(line) ? null : line;
}

// The line of a screen that stands empty because its page may show no text
// (the coordinator's ruling E19; W7's Task 26, by default, pending John's
// Q20): the lines' `hiddenWhileIdle` while the screen holds no text (`held`
// false) and its page is `idle`, which is every time the session says the
// page may show none: hidden, or purged for idleness and not touched since.
// Null otherwise: a screen that still holds its text draws it, and a page
// that may show text reads its own again. The Fleet's list says it of its
// snapshot (listLine); a pane, a session's and a steward's detail, the
// inspector and the History say it where their own line stands, by this one
// rule, each first and whatever else would stand there (paneScreen.ts,
// detailScreens.ts' shownLine, history/screen.ts).
export function idleLine(p: { held: boolean; idle: boolean }): string | null {
  return !p.held && p.idle ? L.hiddenWhileIdle : null;
}

// The one line the Fleet's list draws under the header whose segments are
// `segments`; null for none.
//
// With no snapshot to draw on a page that is `idle`, whose text was purged
// and is not read again until John touches it, the idle line (idleLine),
// first and whatever else would stand (the coordinator's
// ruling E19). Else, with no snapshot while `offline`, hera not reached, the
// list's own `nothingToShowWhileUnreachable`, whatever the model's line: the
// fleet is held in memory only and goes at a purge (C1.6), the read that
// follows gets no answer, and the model's offline line is the header's, so
// without it the Fleet stood blank under its header. In every other state
// the model's own line as ownLine gives it: with a snapshot the header and
// the grey rows say that hera is not heard, and with none while hera is
// heard the first read is still under way, or its refusal stands in the
// header. Whether the page is `offline` is the caller's to say: under a
// fault, a refusal or the clock's line it is not (the ruling E20).
export function listLine(p: { line: string | null; segments: readonly string[]; snapshot: FleetSnapshot | null; offline: boolean; idle: boolean }): string | null {
  const hidden = idleLine({ held: p.snapshot !== null, idle: p.idle });
  if (hidden !== null) return hidden;
  if (p.snapshot === null && p.offline) return L.nothingToShowWhileUnreachable;
  return ownLine(p.line, p.segments);
}
