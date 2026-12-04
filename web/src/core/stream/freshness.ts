// The freshness line (S5.3, C10.2; the design, 7.4): the line under the
// stream's title that says whether the stream can be trusted. Its first
// segment is what the page hears of hera; then the device's own alarms that
// stand; then what the gateway's health and counts report amiss.
// Freshness.swift, carried, less its build's segment: a web client has no
// build expiry, and where that segment stood the line says that an update is
// ready (the design, 9.3).
//
// Every word is a member of lines.ts and every number comes from the
// gateway's `health` and `counts` or from the page's own connection; nothing
// here is counted from rows (C1.1).
import {
  answersPaused, clockDiffers, herasAnswerCouldNotBeRead, hm, hostUnreachable, hostsUnreachable, live, notPaired, notificationsDown, notificationsLimited, offline,
  pageStoppedOnAnError, scannerSilent, standingAlarms, storeCouldNotBeRead, toCheck, updateReady,
} from "../lines";
import type { Connection, FaultKind, SyncState } from "../net/sync";
import type { Health } from "../wire/health";
import type { Counts } from "../wire/sync";
import { parseWireTime } from "../wire/time";
import { ageShort } from "./ages";

// The line of each fault.
function faultLine(kind: FaultKind): string {
  switch (kind) {
    case "store": return storeCouldNotBeRead;
    case "decode": return herasAnswerCouldNotBeRead;
    case "internal": return pageStoppedOnAnError;
  }
}

// What the page says of the connection where it does not read `Live`, with
// clock times in `timeZone`: the first segment's line of a paired browser
// that does not hear hera, and the line a screen shows for a call that got
// no answer, whatever the engine's state, so that a chat never reads
// `Offline` under a freshness line that says the clock differs.
//
// While the device's clock is off, the clock line (7.4). Else, while hera's
// last answer was a refusal, hera's own line as it stands (C11.0). Else,
// while a fault stands, the fault's line: the page is not offline, and the
// line says what is wrong instead. Else `Offline`, with the time of the last
// sync that reached hera's head, or alone when the page has never synced.
export function unheardLine(connection: Connection, timeZone: string): string {
  if (connection.clockOff) return clockDiffers;
  if (connection.refusalLine !== null) return connection.refusalLine;
  if (connection.fault !== null) return faultLine(connection.fault);
  return offline(connection.lastSyncedMs === null ? null : hm(connection.lastSyncedMs, timeZone));
}

// The first segment, for the engine's `state` and `connection` at `nowMs` by
// the page's clock, with clock times in `timeZone`.
//
// While the device's clock is off, hera's last answer was a refusal, or the
// `internal` fault stands, the line of that (`unheardLine`), whatever the
// state: under the `internal` fault the page itself stopped on an error, its
// session's among them, so what it shows may no longer follow hera though
// the engine goes on syncing, and John reads the line that says to reload
// where `Live` would stand. Else, in the state `live` and in no other,
// `Live`, with the whole seconds since hera was last heard, rounded down and
// never negative, so that a clock set back reads 0. Else, in the state
// `unpaired` with no fault, with no pairing in force, the pairing screens'
// own line that the browser is not paired: nothing is wrong there, and
// nothing is offline. Else the line of a page that does not hear hera
// (`unheardLine`): another fault's, or `Offline`, which is for a paired
// browser that cannot reach hera.
export function connectionSegment(state: SyncState["name"], connection: Connection, nowMs: number, timeZone: string): string {
  const stands = connection.clockOff || connection.refusalLine !== null || connection.fault === "internal";
  if (state === "live" && !stands) {
    const heard = connection.lastHeardMs;
    return live(heard === null ? 0 : Math.max(0, Math.floor((nowMs - heard) / 1000)));
  }
  if (state === "unpaired" && !stands && connection.fault === null) return notPaired;
  return unheardLine(connection, timeZone);
}

// `scanner.silent_s` from which the line says the scanner is silent: 5 min (C10.2).
const SCANNER_SILENT_S = 300;

// What a segment says, so that a caller finds a segment by what it is, never
// by its text.
export type SegmentKind = "connection" | "alarms" | "answersPaused" | "scannerSilent" | "hostUnreachable" | "notificationsDown" | "notificationsLimited"
  | "updateReady" | "toCheck";

// A segment of the line and what it says.
export interface Segment { kind: SegmentKind; text: string }

// The moment a wire time of the snapshot names; null for none, and for a text
// that is no wire time, so that it reads as a time the snapshot did not give.
function momentOf(wireTime: string | null): number | null {
  return wireTime === null ? null : parseWireTime(wireTime);
}

// The segments that apply, in C10.2's order, at `nowMs` by the page's clock,
// with clock times as HH:MM in `timeZone`.
//
// The first is always there: connectionSegment's line for `state` and
// `connection`, whatever it reads, hera's refusal and a fault's line among
// them; its kind is `connection`. Then `1 alarm` or `{n} alarms` while
// `alarms`, the device's own alarms John has not acknowledged, stand, second
// so that a line cut short keeps it. Then: `Answers paused on hera` when
// `writes.enabled` is false; `Scanner silent {n} min: the stream may be
// incomplete` from a `scanner.silent_s` of 300, in whole minutes; `{host}
// unreachable {age}` for each `hosts[]` entry that is not reachable, in the
// gateway's order, the age read as a row's is and left out when the snapshot
// gives no `since`; `Notifications down since {HH:MM}` when `notifier.state`
// is `down`; `Notifications limited to summaries: {n} of {limit} today`, or
// `to health notices`, when `notifier.state` is `ok` and `notifier.mode` is
// `summaries` or `health_only` (CC-66); `Update ready` while `updateReady`,
// which the page's own watch of the served bundle decides (the design, 9.3),
// where C10.2 had the build's segment; and `{n} to check` when
// `counts.check` is above 0.
//
// A `health` or `counts` the page has not received yet adds nothing, and
// neither does a section the gateway left out: it says nothing about itself.
export function freshnessSegments(p: {
  state: SyncState["name"]; connection: Connection; alarms: number; health: Health | null; counts: Counts | null; updateReady: boolean; nowMs: number;
  timeZone: string;
}): Segment[] {
  const segments: Segment[] = [{ kind: "connection", text: connectionSegment(p.state, p.connection, p.nowMs, p.timeZone) }];
  if (p.alarms > 0) segments.push({ kind: "alarms", text: standingAlarms(p.alarms) });
  if (p.health?.writes?.enabled === false) segments.push({ kind: "answersPaused", text: answersPaused });
  const silent = p.health?.scanner?.silent_s ?? null;
  if (silent !== null && silent >= SCANNER_SILENT_S) segments.push({ kind: "scannerSilent", text: scannerSilent(Math.floor(silent / 60)) });
  // One host is named, with its age; two or more are counted in one segment (John, 2026-12-03, with nine hosts lost
  // at once: "why is there a weird "... ... ... ..." at the top of the Inbox pane?": each host's segment had been cut
  // to its ellipsis). Health names each of them.
  const lost = (p.health?.hosts ?? []).filter((host) => !host.reachable);
  if (lost.length === 1) {
    const [host] = lost as [typeof lost[number]];
    const since = momentOf(host.since);
    segments.push({ kind: "hostUnreachable", text: hostUnreachable(host.host, since === null ? null : ageShort(since, p.nowMs)) });
  } else if (lost.length > 1) {
    segments.push({ kind: "hostUnreachable", text: hostsUnreachable(lost.length) });
  }
  const notifier = p.health?.notifier ?? null;
  if (notifier !== null && notifier.state === "down") {
    const since = momentOf(notifier.since);
    segments.push({ kind: "notificationsDown", text: notificationsDown(since === null ? null : hm(since, p.timeZone)) });
  }
  if (notifier !== null && notifier.state === "ok") {
    const text = notificationsLimited(notifier.mode, notifier.sent_today, notifier.limit);
    if (text !== null) segments.push({ kind: "notificationsLimited", text });
  }
  if (p.updateReady) segments.push({ kind: "updateReady", text: updateReady });
  if (p.counts !== null && p.counts.check > 0) segments.push({ kind: "toCheck", text: toCheck(p.counts.check) });
  return segments;
}

// What joins two segments of the line: a middle dot between spaces (C10.2).
const JOINT = " \u00B7 ";

// The segments as one line, joined by a middle dot between spaces (C10.2).
export function freshnessText(segments: readonly Segment[]): string {
  return segments.map((segment) => segment.text).join(JOINT);
}

// The word a bar shows of the line where it has no room for the line (J116,
// John's ruling of 2026-12-02: on a phone's item page "the freshness state
// moves into the top bar as a dot and a word"): what `line`, the first
// segment's text, says before its first joint, where that is one word,
// `Live` of `Live \u00B7 synced 4 s ago`, and `Offline` of `Offline \u00B7 last
// synced 14:02` and of `Offline` alone. Null for a line that begins with no
// one word, a sentence, as the clock's line, a fault's and hera's refusal
// are: no word of such a line says it, and the bar then shows its dot alone,
// under the whole line as its name. The word is cut from the line and
// composed of nothing.
export function freshnessWord(line: string): string | null {
  const at = line.indexOf(JOINT);
  const first = at === -1 ? line : line.slice(0, at);
  return first === "" || /\s/.test(first) ? null : first;
}

// The name of the control that shows the word: the line whole, `line` and
// then each later part as freshnessParts gives it, its joint before it, read
// one after another. It is what the line's own elements say on the list's
// page, where the line is the control's content and so its name.
export function freshnessName(line: string, rest: readonly Segment[]): string {
  return rest.reduce((whole, part) => whole + part.text, line);
}

// The line as its elements draw it (the look-and-feel addendum, 4.10), one
// part for each segment and of its kind: the first segment's text as it
// stands, and each later one's after the joint that stands before it, so
// that the parts' texts read one after another are freshnessText's line.
export function freshnessParts(segments: readonly Segment[]): Segment[] {
  return segments.map((segment, index) => (index === 0 ? segment : { kind: segment.kind, text: JOINT + segment.text }));
}
