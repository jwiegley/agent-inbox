// Settings' rules (S5.6, S6.6; the design, 5.3, 10.2 and section 8): what a
// change of John's settings comes to, the trip a verdict of the full-swipe
// rule records and the line that says why the full swipe turned off, the
// device list's rows, and the Home Assistant path as hera serves it. Each is
// a plain function: the session keeps the settings by the first three
// (app/session.ts), and Settings' screen draws what the others give.
//
// Of the native app: `Settings.withoutTrip` (Measure/Settings.swift), and of
// InboxApp.swift the rule its `settings` apply at each change, the trip
// `judgeFullSwipe` records and `fullSwipeTripLine`. The clamp of the hold is
// new: the native app clamps it at each write alone (item/hold.ts carries
// that), and here the record itself stays in its range too.
import * as L from "../lines";
import { WHY_QUESTION_MAX_CHARS } from "../store/settings";
import type { Settings } from "../store/settings";
import type { TimingRecord } from "../store/timing";
import { fullSwipeEnabled, fullSwipeTally } from "../stream/fullSwipe";
import { WHY_TEXT } from "../stream/glance";
import type { Device } from "../wire/device";
import type { Health } from "../wire/health";
import { formatWireTime, parseWireTime } from "../wire/time";

// The name of the file the time log's records are saved under (S5.4).
export const TIME_LOG_FILE = "agent-inbox-times.json";

// A day of 24 hours, in milliseconds: the unit of the log's 30 days.
export const DAY_MS = 86_400_000;

// The longest hold John can set, in seconds (S6.6): the shortest is none.
export const HOLD_MAX_SECONDS = 5;

// `settings` without the trip and its counts, as John's change of the
// full-swipe setting leaves them. With no trip to clear they are the settings
// given, and no copy.
export function withoutTrip(settings: Settings): Settings {
  if (settings.full_swipe_tripped_at === null && settings.full_swipe_trip_corrected === null && settings.full_swipe_trip_answers === null) return settings;
  return { ...settings, full_swipe_tripped_at: null, full_swipe_trip_corrected: null, full_swipe_trip_answers: null };
}

// What a text comes to as the Why link's question of John's own (J200), as
// the settings keep it: trimmed; none, null, where nothing is left of it, and
// where it is the build's own question, which is then sent as whatever build
// runs has it; and at most WHY_QUESTION_MAX_CHARS code points, a longer one
// cut there and what the cut leaves trimmed. It may be of several lines.
export function whyQuestionKept(text: string | null): string | null {
  if (text === null) return null;
  const trimmed = text.trim(), points = Array.from(trimmed);
  const kept = points.length > WHY_QUESTION_MAX_CHARS ? points.slice(0, WHY_QUESTION_MAX_CHARS).join("").trim() : trimmed;
  return kept === "" || kept === WHY_TEXT ? null : kept;
}

// What `next` comes to as John's settings, `previous` being the ones in
// force: the hold a whole number of seconds from 0 to 5, the nearest to the
// one asked, and the hold in force for one that is no number at all; the Why
// link's question as `whyQuestionKept` has it; and, where the full-swipe
// setting changed, no trip and no counts, so that `automatic` judges afresh
// (S5.6). Settings this leaves alone are `next` itself, and no copy.
export function settingsChanged(previous: Settings, next: Settings): Settings {
  const asked = Number.isNaN(next.hold_seconds) ? previous.hold_seconds : next.hold_seconds;
  const hold = Math.min(Math.max(Math.round(asked), 0), HOLD_MAX_SECONDS);
  const held = Object.is(hold, next.hold_seconds) ? next : { ...next, hold_seconds: hold };
  const why = whyQuestionKept(held.why_question);
  const asking = why === held.why_question ? held : { ...held, why_question: why };
  return asking.full_swipe === previous.full_swipe ? asking : withoutTrip(asking);
}

// `settings` after the full-swipe rule has read `records`, the log's last 30
// days, at `nowMs`. Under `automatic` with no trip recorded, a verdict that
// turns the full swipe off is recorded as the trip, in one value: when, to
// the millisecond, and the two counts that verdict read (`fullSwipeTally`),
// so that the trip and why are kept, and stored, together. In every other
// case the settings are the ones given, and no copy: `on` and `off` decide
// alone, a trip is recorded once, and a verdict that offers the full swipe
// records nothing.
export function judged(settings: Settings, records: readonly TimingRecord[], nowMs: number): Settings {
  if (settings.full_swipe !== "automatic" || settings.full_swipe_tripped_at !== null || fullSwipeEnabled(settings, records)) return settings;
  const tally = fullSwipeTally(records);
  return { ...settings, full_swipe_tripped_at: formatWireTime(Math.round(nowMs)), full_swipe_trip_corrected: tally.corrected,
    full_swipe_trip_answers: tally.answers };
}

// The settings' line while `automatic` has turned the full swipe off and the
// trip stands: the counts of the verdict that tripped, kept with the trip. It
// reads no records, so that it gives the reason however those records age out
// of the log since. Null while no trip stands, under `on` and `off`, which a
// trip kept beside them turns off nothing under, and for a trip kept without
// its counts.
export function fullSwipeTripLine(settings: Settings): string | null {
  const corrected = settings.full_swipe_trip_corrected, answers = settings.full_swipe_trip_answers;
  if (settings.full_swipe !== "automatic" || settings.full_swipe_tripped_at === null || corrected === null || answers === null) return null;
  return L.fullSwipeTripped(corrected, answers);
}

// Whether `a` and `b` are the same settings: each of the nine keys the same,
// and the quick replies the same texts in the same order. The session asks it
// of the record the store held and the one it writes, so that only a write
// that changed the record is told to the other tabs.
export function sameSettings(a: Settings, b: Settings): boolean {
  return a.hold_seconds === b.hold_seconds && a.full_swipe === b.full_swipe && a.double_hold === b.double_hold
    && a.full_swipe_tripped_at === b.full_swipe_tripped_at && a.full_swipe_trip_corrected === b.full_swipe_trip_corrected
    && a.full_swipe_trip_answers === b.full_swipe_trip_answers && a.theme === b.theme && a.why_question === b.why_question
    && a.quick_replies.length === b.quick_replies.length && a.quick_replies.every((reply, at) => reply === b.quick_replies[at]);
}

// The time a wire time names, as `dated` reads it at `nowMs` in `timeZone`,
// without seconds; null for none, and for one that names no moment.
function timeOf(wireTime: string | null, nowMs: number, timeZone: string): string | null {
  const moment = wireTime === null ? null : parseWireTime(wireTime);
  return moment === null ? null : L.dated(moment, nowMs, timeZone, false);
}

// A row of the device list (the design, 5.3): the device's id and its name
// as hera serves them, its line, the fingerprint of its signing key, whole,
// and whether it is the device the page runs on.
export interface DeviceRow { deviceId: string; name: string; line: string; fingerprint: string; own: boolean }

// The device list's rows of `roster`: this device first, where the roster
// holds it, and the others after it in the roster's order. A row's line is
// `rosterDevice`'s, of the platform and the state as hera sent them and the
// time of the pairing; its fingerprint is `sig_key_sha256` as served. The
// list is read-only: nothing here says what a device may do.
export function deviceRows(roster: readonly Device[], ownDeviceId: string, nowMs: number, timeZone: string): DeviceRow[] {
  const rows = roster.map((device): DeviceRow => {
    const own = device.device_id === ownDeviceId;
    return { deviceId: device.device_id, name: device.name, line: L.rosterDevice(device.platform, device.state, timeOf(device.paired_at, nowMs, timeZone), own),
      fingerprint: device.sig_key_sha256, own };
  });
  return [...rows.filter((row) => row.own), ...rows.filter((row) => !row.own)];
}

// The Home Assistant path of the notifier, as Settings shows it (the design,
// 10.2): the roster name of the device hera sends through it, null where she
// names none, and the path's state, hera's own word with since when where the
// snapshot says. Null with no snapshot, and for one without the notifier.
export function homeAssistantPath(health: Health | null, nowMs: number, timeZone: string): { device: string | null; state: string } | null {
  const notifier = health === null ? null : health.notifier;
  if (notifier === null) return null;
  return { device: notifier.device, state: L.stateSince(notifier.state, timeOf(notifier.since, nowMs, timeZone), null) };
}
