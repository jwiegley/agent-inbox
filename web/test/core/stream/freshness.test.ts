// The freshness line's first segment (C10.2; the design, 7.4): what the page
// hears of hera. Only the state live reads live; every other state reads
// offline with the time of the last sync; hera's refusal stands in the
// segment's place as it was sent, and the clock line comes before it. The
// segments after the first are the health's and the counts', and no part of
// this module.
//
// The tests under a Swift file's name are that file's tests on this segment:
// the Swift's ConnectionState.live is the state live, and its offline is any
// other state, here backoff. A moment is a number of milliseconds where the
// Swift has a Date, so its 4.999 s is 4,999 ms.
import { describe, expect, it } from "vitest";
import type { Connection, SyncState } from "../../../src/core/net/sync";
import { connectionSegment } from "../../../src/core/stream/freshness";
import { parseWireTime } from "../../../src/core/wire/time";
import { T0 } from "../../support/keys";

// T0 is 2026-11-07T22:20:05Z, 14:20:05 in Los Angeles.
const c: Connection = { lastHeardMs: T0, lastSyncedMs: T0, refusalLine: null, clockOff: false, fault: null };
const LA = "America/Los_Angeles";

describe("the first segment", () => {
  it("only the state live reads live (7.4)", () => {
    expect(connectionSegment("live", c, T0 + 14_999, "UTC")).toBe("Live \u00B7 synced 14 s ago");
    expect(connectionSegment("live", c, T0 - 5_000, "UTC")).toBe("Live \u00B7 synced 0 s ago");
    for (const state of ["hidden", "syncing", "resyncing", "connecting", "backoff", "unpaired"] as const)
      expect(connectionSegment(state, c, T0 + 60_000, "America/Los_Angeles"), state).toBe("Offline \u00B7 last synced 14:20");
    expect(connectionSegment("syncing", { ...c, lastSyncedMs: null }, T0, "UTC")).toBe("Offline");
  });

  it("a refusal replaces the segment, and the clock line comes before it", () => {
    expect(connectionSegment("backoff", { ...c, refusalLine: "Answers paused on hera." }, T0, "UTC")).toBe("Answers paused on hera.");
    expect(connectionSegment("backoff", { ...c, refusalLine: "x", clockOff: true, fault: null }, T0, "UTC")).toBe("This device's clock differs from hera's by more than a minute.");
  });

  it("live before hera was heard counts no seconds, and the clock line stands in live's place too", () => {
    expect(connectionSegment("live", { ...c, lastHeardMs: null }, T0 + 9_000, "UTC")).toBe("Live \u00B7 synced 0 s ago");
    expect(connectionSegment("live", { ...c, clockOff: true }, T0, "UTC")).toBe("This device's clock differs from hera's by more than a minute.");
  });
});

// The closing wave's S1: a fault stands where the offline line would.
describe("a fault (7.4)", () => {
  it("aFaultStandsInTheOfflineLinesPlace", () => {
    expect(connectionSegment("backoff", { ...c, fault: "store" }, T0, LA)).toBe("Store could not be read.");
    expect(connectionSegment("backoff", { ...c, fault: "decode" }, T0, LA)).toBe("hera's answer could not be read.");
    expect(connectionSegment("backoff", { ...c, fault: "internal" }, T0, LA)).toBe("This page stopped on an error. Reload it.");
    // In every state that would read offline, and with no sync ever made.
    for (const state of ["hidden", "syncing", "resyncing", "connecting", "backoff", "unpaired"] as const)
      expect(connectionSegment(state, { ...c, lastSyncedMs: null, fault: "decode" }, T0, LA), state).toBe("hera's answer could not be read.");
    // Live reads live, and the clock's line and hera's own come before a fault as they come before the offline line.
    expect(connectionSegment("live", { ...c, fault: "store" }, T0 + 2_000, LA)).toBe("Live \u00B7 synced 2 s ago");
    expect(connectionSegment("backoff", { ...c, fault: "store", refusalLine: "Answers paused on hera." }, T0, LA)).toBe("Answers paused on hera.");
    expect(connectionSegment("backoff", { ...c, fault: "internal", clockOff: true }, T0, LA)).toBe("This device's clock differs from hera's by more than a minute.");
  });
});

describe("FreshnessAndBuildContractTests.swift", () => {
  it("liveCountsWholeSecondsRoundedDownAndNeverNegative", () => {
    const cases: [number, string][] = [
      [T0, "Live \u00B7 synced 0 s ago"], [T0 - 4_000, "Live \u00B7 synced 4 s ago"], [T0 - 4_999, "Live \u00B7 synced 4 s ago"],
      [T0 - 125_000, "Live \u00B7 synced 125 s ago"],          // seconds, whatever the number
      [T0 + 30_000, "Live \u00B7 synced 0 s ago"],             // the device's clock set back since it last heard hera
    ];
    for (const [heard, line] of cases) expect(connectionSegment("live", { ...c, lastHeardMs: heard }, T0, LA), line).toBe(line);
  });

  it("offlineNamesTheLastSyncOnA24HourClockInTheZone", () => {
    const anHourAgo: Connection = { ...c, lastSyncedMs: T0 - 3_600_000 };
    expect(connectionSegment("backoff", anHourAgo, T0, LA)).toBe("Offline \u00B7 last synced 13:20");
    expect(connectionSegment("backoff", anHourAgo, T0, "UTC")).toBe("Offline \u00B7 last synced 21:20");
    expect(connectionSegment("backoff", anHourAgo, T0, "Asia/Kolkata")).toBe("Offline \u00B7 last synced 02:50");
    const justAfterMidnight = parseWireTime("2026-11-08T08:05:00.000Z");
    expect(justAfterMidnight).not.toBeNull();
    expect(connectionSegment("backoff", { ...c, lastSyncedMs: justAfterMidnight }, T0, LA)).toBe("Offline \u00B7 last synced 00:05");   // not 12:05 AM
    expect(connectionSegment("backoff", { ...c, lastSyncedMs: null }, T0, LA)).toBe("Offline");
  });

  // The first half: hera's line stands in the first segment's place as it was
  // sent, whatever the connection. The half on the segments that follow it is
  // owed with those segments (the port ledger).
  it("aRefusalReplacesTheFirstSegmentAndOnlyIt", () => {
    const line = "  Request refused: **this** device's clock\u2028is off [by](more) than a minute. ";
    const connections: [SyncState["name"], Connection][] = [["backoff", { ...c, lastSyncedMs: T0 }], ["backoff", { ...c, lastSyncedMs: null }], ["live", { ...c, lastHeardMs: T0 }]];
    for (const [state, connection] of connections)
      expect(connectionSegment(state, { ...connection, refusalLine: line }, T0, LA), state + " " + connection.lastSyncedMs).toBe(line);
  });
});

describe("FreshnessAndBuildTests.swift", () => {
  // The Swift's first line also says that a build with five days left adds no
  // segment: a web client has no build expiry (the port ledger).
  it("offlineAndRefusal", () => {
    expect(connectionSegment("backoff", { ...c, lastSyncedMs: T0 - 3_600_000 }, T0, LA)).toBe("Offline \u00B7 last synced 13:20");
    expect(connectionSegment("backoff", { ...c, lastSyncedMs: null }, T0, LA)).toBe("Offline");
    expect(connectionSegment("backoff", { ...c, refusalLine: "Request refused: this device's clock is off by more than a minute." }, T0, LA))
      .toBe("Request refused: this device's clock is off by more than a minute.");
  });
});
