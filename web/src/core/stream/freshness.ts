// The freshness line's first segment (C10.2; the design, 7.4): what the page
// hears of hera. The segments after it, which the health and the counts give,
// are no part of this module.
import { clockDiffers, herasAnswerCouldNotBeRead, hm, live, offline, pageStoppedOnAnError, storeCouldNotBeRead } from "../lines";
import type { Connection, FaultKind, SyncState } from "../net/sync";

// The line of each fault.
function faultLine(kind: FaultKind): string {
  switch (kind) {
    case "store": return storeCouldNotBeRead;
    case "decode": return herasAnswerCouldNotBeRead;
    case "internal": return pageStoppedOnAnError;
  }
}

// The first segment, for the engine's `state` and `connection` at `nowMs` by
// the page's clock, with clock times in `timeZone`.
//
// While the device's clock is off, the clock line (7.4). Else, while hera's
// last answer was a refusal, hera's own line as it stands (C11.0). Else, in
// the state `live` and in no other, `Live`, with the whole seconds since hera
// was last heard, rounded down and never negative, so that a clock set back
// reads 0. Else, while a fault stands, the fault's line: the page is not
// offline, and the line says what is wrong instead. Else `Offline`, with the
// time of the last sync that reached hera's head, or alone when the page has
// never synced.
export function connectionSegment(state: SyncState["name"], connection: Connection, nowMs: number, timeZone: string): string {
  if (connection.clockOff) return clockDiffers;
  if (connection.refusalLine !== null) return connection.refusalLine;
  if (state === "live") {
    const heard = connection.lastHeardMs;
    return live(heard === null ? 0 : Math.max(0, Math.floor((nowMs - heard) / 1000)));
  }
  if (connection.fault !== null) return faultLine(connection.fault);
  return offline(connection.lastSyncedMs === null ? null : hm(connection.lastSyncedMs, timeZone));
}
