// The two clocks an age of the fleet is counted on, and whether a value is
// grey (C3.7's ages and grey, S10.4). FleetClock and FleetGrey of
// Side/FleetPresentation.swift, carried.
//
// The two clocks are never compared with each other. A stamp of hera's is
// aged against the snapshot's `at`, hera's too, and the device adds only what
// its own clock has counted since it read that snapshot, so a device whose
// clock is hours off, as abroad, ages and greys nothing for it. Grey is
// judged between two of hera's stamps; the device's clock enters in one
// place alone, a snapshot read more than 90 s ago by its own count.
//
// A moment here is a number of milliseconds since the epoch, got by
// parseWireTime, and a stamp handed in as the wire's string is read by it.
// The decoders check every stamp, so none that reaches this module is
// anything but a wire time; were one to be, it is read as a read never made,
// and nothing is judged fresh against an `at` that is none.
import * as L from "../lines";
import type { FleetHost, FleetSession, FleetSource } from "../wire/fleet";
import { parseWireTime } from "../wire/time";

// The snapshot's `at`, the gateway's clock when it served the snapshot; the
// device's clock when it read that snapshot; and the device's clock now.
export interface FleetClock { atMs: number; readAtMs: number; nowMs: number }

// How long the device's clock may run after a read before the snapshot is old (C3.7).
export const OLD_AFTER_MS = 90_000;

// The periods of its source a value may be old before it is grey.
const PERIODS = 3;
// The age of the read behind a said line or a last response from which it is grey: three of its 60 s.
const READ_OLD_AFTER_MS = 180_000;
// How long before the snapshot's `at` a read the page holds may have been
// served before what it served is grey: three of the 30 s at which the page
// asks again.
const HELD_OLD_AFTER_MS = 90_000;

// How long the device's clock has run since the read, and no time when the clock was set back behind it.
export function clockRan(clock: FleetClock): number {
  return Math.max(0, clock.nowMs - clock.readAtMs);
}

// How long ago `momentMs`, a stamp of hera's, is: `at` less the moment plus
// what the device's clock ran, in whole seconds rounded down, and no time for
// a moment that is still ahead.
export function secondsSince(clock: FleetClock, momentMs: number): number {
  return Math.floor(Math.max(0, clock.atMs - momentMs + clockRan(clock)) / 1000);
}

// The snapshot was read more than 90 s ago by the device's clock: every value
// of it is grey, and the header reads `as of {time}`.
export function clockOld(clock: FleetClock): boolean {
  return clockRan(clock) > OLD_AFTER_MS;
}

// The moment a stamp names; null for no stamp, and for one that is no wire time.
function millisOf(stamp: string | null): number | null {
  return stamp === null ? null : parseWireTime(stamp);
}

// Whether `atMs` is more than `limitMs` after `stampMs`, and so it is against an `at` that names no moment.
function past(stampMs: number, atMs: number | null, limitMs: number): boolean {
  return atMs === null || atMs - stampMs > limitMs;
}

// A value of a source read every `periodS` seconds, last at `asOf`, in a
// snapshot of `at`: grey when `at` is more than three periods after `asOf`,
// and when the source has never been read.
export function isGrey(asOf: string | null, periodS: number, at: string): boolean {
  const readMs = millisOf(asOf);
  return readMs === null || past(readMs, millisOf(at), PERIODS * periodS * 1000);
}

// A said line or a last response whose read was made at `asOf`, served by a
// read of `at`: grey when `at` is more than 180 s after `asOf`. With no
// `asOf` no read has been made, so there is no line to grey.
export function readIsGrey(asOf: string | null, at: string): boolean {
  const readMs = millisOf(asOf);
  return readMs !== null && past(readMs, millisOf(at), READ_OLD_AFTER_MS);
}

// What a read of `readAt` served, the on-screen read's lines of a row or a
// session's detail, held under a snapshot of `at`: grey when `at` is more
// than 90 s after `readAt`. The page asks for both again every 30 s while
// they are shown, so a read that far behind the snapshot is one whose later
// asks failed, or one nothing asks for any more: a row past the first 50 on
// screen, a detail whose view has gone. Both stamps are hera's, so the
// device's clock does not enter.
export function heldIsGrey(readAt: string, at: string): boolean {
  const readMs = millisOf(readAt);
  return readMs === null || past(readMs, millisOf(at), HELD_OLD_AFTER_MS);
}

// The period a session is judged by when the snapshot does not list its host: a remote's, the longer of the two.
export const UNLISTED_HOST_PERIOD_S = 60;

// Whether a row is grey, and what it then reads: `asOf` is the line
// `as of {time}` of the source's last read, and `stampMs` that read's
// moment. Both are null while the row is not grey, and for a source never
// read.
export interface Reading { grey: boolean; asOf: string | null; stampMs: number | null }

// A grey row as of the read at `readMs`, with nothing to read for a source never read.
function greyAsOf(readMs: number | null, timeZone: string): Reading {
  return { grey: true, asOf: readMs === null ? null : L.asOf(L.hm(readMs, timeZone)), stampMs: readMs };
}

// A row whose values are as of `asOf`, of a source read every `periodS`
// seconds: grey as isGrey has it against the snapshot's `at`, or because the
// snapshot itself is old; and while grey it reads `as of {time}` from `asOf`.
export function readingOf(asOf: string | null, periodS: number, clock: FleetClock, timeZone: string): Reading {
  const readMs = millisOf(asOf);
  const grey = clockOld(clock) || readMs === null || past(readMs, clock.atMs, PERIODS * periodS * 1000);
  return grey ? greyAsOf(readMs, timeZone) : { grey: false, asOf: null, stampMs: null };
}

// A row that is as of two sources, `a` and `b`: grey when either is, and as
// of the earlier of the reads that grey it, the first of two made at one
// moment, with nothing to read when neither has one.
export function readingWith(a: Reading, b: Reading): Reading {
  const earlier = b.stampMs !== null && (a.stampMs === null || b.stampMs < a.stampMs) ? b : a;
  return { grey: a.grey || b.grey, asOf: earlier.stampMs === null ? null : earlier.asOf, stampMs: earlier.stampMs };
}

// Whether the snapshot marks `host` unreachable, its listing failing: every
// session of it is then grey from that snapshot on, however new its last
// listing is, since the snapshot itself says the listing is stale (C3.7). A
// host the snapshot does not list is not one.
export function hostIsDown(host: FleetHost | null): boolean {
  return host !== null && !host.reachable;
}

// readingOf for `session`, whose values are as of its host's listing: by
// `host`'s period, and by a remote's when the snapshot lists no host of that
// name. A session of a host the snapshot marks unreachable is grey whatever
// that listing's age, and reads `as of {time}` from it, the host's last.
export function sessionReading(session: FleetSession, host: FleetHost | null, clock: FleetClock, timeZone: string): Reading {
  const listed = readingOf(session.as_of, host?.period_s ?? UNLISTED_HOST_PERIOD_S, clock, timeZone);
  return hostIsDown(host) && !listed.grey ? greyAsOf(millisOf(session.as_of), timeZone) : listed;
}

// readingOf for one of the snapshot's `sources`. A source the snapshot does
// not name has no last read, which is grey whatever its period.
export function sourceReading(source: FleetSource | null, clock: FleetClock, timeZone: string): Reading {
  return readingOf(source?.as_of ?? null, source?.period_s ?? 0, clock, timeZone);
}
