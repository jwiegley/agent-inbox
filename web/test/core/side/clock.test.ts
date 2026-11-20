// The fleet's two clocks and C3.7's grey (S10.4): the snapshot's `at`, hera's,
// against which every stamp of hera's is aged and judged, and the time the
// device's own clock has run since it read that snapshot, which is all the
// device adds. Every expected value is written out here or read off the
// sample `fleet-full`, whose `at` is T0, 14:20:05 in Los Angeles. A clock is
// three numbers of milliseconds; a stamp handed to a judgement of grey is the
// wire's own string. The key of a shown screen stands here too.
import { describe, expect, it } from "vitest";
import { OLD_AFTER_MS, UNLISTED_HOST_PERIOD_S, clockOld, clockRan, heldIsGrey, hostIsDown, isGrey, readIsGrey, readingOf, readingWith,
  secondsSince, sessionReading, sourceReading } from "../../../src/core/side/clock";
import type { FleetClock, Reading } from "../../../src/core/side/clock";
import { shownKey } from "../../../src/core/side/shown";
import type { FleetShown } from "../../../src/core/side/shown";
import { parseWireTime } from "../../../src/core/wire/time";
import { AT, IDS, fleetFull } from "../../support/fleetSamples";
import { T0 } from "../../support/keys";

const ZONE = "America/Los_Angeles";

// The clock of a device that read the snapshot `ranMs` ago by its own count.
function clock(ranMs: number = 0): FleetClock {
  return { atMs: T0, readAtMs: T0, nowMs: T0 + ranMs };
}

// A row that is not grey reads nothing.
const CLEAR: Reading = { grey: false, asOf: null, stampMs: null };

describe("FleetPresentationTests.swift", () => {
  // The plan's lines, to the millisecond, then the Swift's, to the second and
  // by a remote's period as well. The Swift has no line on a held read.
  it("greyIsMoreThanThreePeriodsOrNoRead", () => {
    expect(isGrey("2026-11-07T22:19:35.000Z", 10, AT)).toBe(false);          // 30 s: three periods exactly
    expect(isGrey("2026-11-07T22:19:34.999Z", 10, AT)).toBe(true);
    expect(isGrey(null, 10, AT)).toBe(true);
    expect([readIsGrey("2026-11-07T22:17:05.000Z", AT), readIsGrey("2026-11-07T22:17:04.999Z", AT), readIsGrey(null, AT)]).toEqual([false, true, false]);
    expect([heldIsGrey("2026-11-07T22:18:35.000Z", AT), heldIsGrey("2026-11-07T22:18:34.999Z", AT)]).toEqual([false, true]);

    expect(isGrey("2026-11-07T22:19:34.000Z", 10, AT)).toBe(true);
    expect([isGrey("2026-11-07T22:17:05.000Z", 60, AT), isGrey("2026-11-07T22:17:04.000Z", 60, AT)]).toEqual([false, true]);
    expect(readIsGrey("2026-11-07T22:17:04.000Z", AT)).toBe(true);
  });

  // The time a stamp is ago is counted in milliseconds before it is read in
  // whole seconds, and is never negative.
  it("theClockCountsFromTheSnapshotsAt", () => {
    const at = parseWireTime(fleetFull().at);
    expect(at).toBe(T0);
    const c = clock(600);
    expect([secondsSince(c, T0 - 400), secondsSince(c, T0)]).toEqual([1, 0]);
    // A stamp ahead of the snapshot's `at` is no time ago until the device's clock has run past it.
    const ahead = T0 + 10_000;
    expect([secondsSince(clock(), ahead), secondsSince(clock(25_000), ahead)]).toEqual([0, 15]);
  });
});

describe("the plan's own cases", () => {
  // The clock's half of the Swift's `aDeviceClockHoursOffNeitherGreysNorAges`,
  // which stands whole with the rows it reads.
  it("theClockIgnoresADeviceHoursOff", () => {
    const off = { atMs: T0, readAtMs: T0 + 7 * 3_600_000, nowMs: T0 + 7 * 3_600_000 + 61_500 };   // a device seven hours ahead of hera
    expect(clockRan(off)).toBe(61_500);
    expect(secondsSince(off, T0 - 715_000)).toBe(776);
    expect(secondsSince(off, T0 + 3_600_000)).toBe(0);                      // a moment still ahead is no time ago
    expect(clockOld(off)).toBe(false);
    expect(clockRan({ ...off, nowMs: off.readAtMs - 5_000 })).toBe(0);      // a clock set back has run no time
  });

  // The clock's half of the Swift's `aSnapshotReadNinetySecondsAgoGreysEverything`
  // (Review Focus 2), which stands whole with the rows and the header.
  it("theClockAloneIsOldPastNinetySeconds", () => {
    expect(OLD_AFTER_MS).toBe(90_000);
    const fresh = { atMs: T0, readAtMs: T0, nowMs: T0 + 90_000 }, old = { ...fresh, nowMs: T0 + 90_001 };
    expect([clockOld(fresh), clockOld(old)]).toEqual([false, true]);
    const hera = fleetFull().hosts[0]!, ares = fleetFull().sessions[0]!;
    expect(sessionReading(ares, hera, fresh, ZONE)).toEqual({ grey: false, asOf: null, stampMs: null });
    expect(sessionReading(ares, hera, old, ZONE)).toEqual({ grey: true, asOf: "as of 14:20", stampMs: T0 - 4_000 });
    expect(sourceReading(fleetFull().sources.channels, old, ZONE).grey).toBe(true);
    expect(sourceReading(null, fresh, ZONE)).toEqual({ grey: true, asOf: null, stampMs: null });
  });

  it("aSessionOfAnUnreachableHostIsGreyAtOnce", () => {
    const s = fleetFull(), now = { atMs: T0, readAtMs: T0, nowMs: T0 };
    expect(sessionReading(s.sessions[5]!, s.hosts[2]!, now, ZONE)).toMatchObject({ grey: true, asOf: "as of 12:13" });
    const justDown = { ...s.hosts[1]!, reachable: false };                    // andoria-08, listed 53 s ago, now marked unreachable
    expect(sessionReading(s.sessions[4]!, justDown, now, ZONE)).toMatchObject({ grey: true, asOf: "as of 14:19" });
    expect(sessionReading(s.sessions[4]!, s.hosts[1]!, now, ZONE).grey).toBe(false);
    expect(sessionReading(s.sessions[4]!, null, now, ZONE).grey).toBe(false);       // no Host row: a remote's 60 s
    expect([hostIsDown(null), hostIsDown(s.hosts[0]!), hostIsDown(s.hosts[2]!)]).toEqual([false, false, true]);
  });

  it("aRowOfTwoSourcesIsAsOfTheEarlierOneThatGreysIt", () => {
    const a = { grey: true, asOf: "as of 14:19", stampMs: T0 - 60_000 }, b = { grey: true, asOf: "as of 12:13", stampMs: T0 - 7_600_000 };
    expect(readingWith(a, b)).toEqual(b);
    expect(readingWith(a, { grey: false, asOf: null, stampMs: null })).toEqual(a);
    expect(readingWith({ grey: true, asOf: null, stampMs: null }, { grey: false, asOf: null, stampMs: null })).toEqual({ grey: true, asOf: null, stampMs: null });
  });

  it("aShownScreenHasOneKey", () => {
    expect([{ type: "fleet" }, { type: "session", id: IDS.ares }, { type: "steward", name: "nix-steward" }, { type: "topic", channel: "nix-config" }].map((w) => shownKey(w as FleetShown)))
      .toEqual(["fleet", "session:" + IDS.ares, "steward:nix-steward", "topic:nix-config"]);
  });

  // A source's reading by its own period, with the clock fresh: grey past
  // three periods of hera's own stamps, and then as of that source's read; a
  // source never read is grey with nothing to read; and the two readings of a
  // row are as of the earlier whichever is handed first.
  it("aReadingIsGreyByItsSourcesPeriodAndReadsThatSourcesAsOf", () => {
    const now = clock();
    expect(readingOf("2026-11-07T22:19:35.000Z", 10, now, ZONE)).toEqual(CLEAR);
    expect(readingOf("2026-11-07T22:19:34.999Z", 10, now, ZONE)).toEqual({ grey: true, asOf: "as of 14:19", stampMs: T0 - 30_001 });
    expect(readingOf("2026-11-07T22:19:34.999Z", 10, now, "UTC").asOf).toBe("as of 22:19");
    expect(readingOf(null, 10, now, ZONE)).toEqual({ grey: true, asOf: null, stampMs: null });
    const sources = fleetFull().sources;
    expect([sources.channels, sources.conductors, sources.stewards, sources.mail_doctor].map((source) => sourceReading(source, now, ZONE))).toEqual([CLEAR, CLEAR, CLEAR, CLEAR]);
    expect(sourceReading({ period_s: 60, as_of: "2026-11-07T22:17:04.999Z", truncated: null }, now, ZONE)).toEqual({ grey: true, asOf: "as of 14:17", stampMs: T0 - 180_001 });
    expect(sourceReading({ period_s: 60, as_of: null, truncated: null }, now, ZONE)).toEqual({ grey: true, asOf: null, stampMs: null });
    const a = { grey: true, asOf: "as of 14:19", stampMs: T0 - 60_000 }, b = { grey: true, asOf: "as of 12:13", stampMs: T0 - 7_600_000 };
    expect(readingWith(b, a)).toEqual(b);
    expect(readingWith(CLEAR, a)).toEqual(a);
    expect(readingWith(CLEAR, CLEAR)).toEqual(CLEAR);
    // Two reads of one moment: the first handed. And a line with no read behind it is not read on.
    expect(readingWith(a, { ...a, asOf: "as of 22:19" })).toEqual(a);
    expect(readingWith({ grey: true, asOf: "as of 14:19", stampMs: null }, CLEAR)).toEqual({ grey: true, asOf: null, stampMs: null });
  });

  // A session the snapshot lists under no host is judged by a remote's
  // period, and one that was never listed is grey with nothing to read,
  // whether or not its host is down.
  it("aSessionIsJudgedByItsHostsPeriodAndARemotesWithoutOne", () => {
    expect(UNLISTED_HOST_PERIOD_S).toBe(60);
    const s = fleetFull(), now = clock(), hera = s.hosts[0]!;
    const listed = (asOf: string | null) => ({ ...s.sessions[0]!, as_of: asOf });
    expect(sessionReading(listed("2026-11-07T22:19:34.999Z"), hera, now, ZONE)).toEqual({ grey: true, asOf: "as of 14:19", stampMs: T0 - 30_001 });
    expect(sessionReading(listed("2026-11-07T22:19:34.999Z"), null, now, ZONE)).toEqual(CLEAR);
    expect(sessionReading(listed("2026-11-07T22:17:05.000Z"), null, now, ZONE)).toEqual(CLEAR);
    expect(sessionReading(listed("2026-11-07T22:17:04.999Z"), null, now, ZONE)).toEqual({ grey: true, asOf: "as of 14:17", stampMs: T0 - 180_001 });
    const never = { grey: true, asOf: null, stampMs: null };
    expect([sessionReading(listed(null), hera, now, ZONE), sessionReading(listed(null), s.hosts[2]!, now, ZONE)]).toEqual([never, never]);
    // A host just marked down: grey at once, as of the listing it still has, to the millisecond.
    expect(sessionReading(s.sessions[4]!, { ...s.hosts[1]!, reachable: false }, now, ZONE)).toEqual({ grey: true, asOf: "as of 14:19", stampMs: T0 - 53_000 });
  });

  // No decoded stamp is anything but a wire time. One that is none, planted
  // here, is read as a read never made, and nothing is judged fresh against
  // an `at` that is none.
  it("aStampThatIsNoWireTimeIsNoReadAndNothingIsFreshAgainstAnAtThatIsNone", () => {
    expect([isGrey("yesterday", 10, AT), readIsGrey("yesterday", AT), heldIsGrey("yesterday", AT)]).toEqual([true, false, true]);
    expect([isGrey(AT, 10, "now"), readIsGrey(AT, "now"), heldIsGrey(AT, "now")]).toEqual([true, true, true]);
    expect(readIsGrey(null, "now")).toBe(false);
    expect(readingOf("yesterday", 10, clock(), ZONE)).toEqual({ grey: true, asOf: null, stampMs: null });
  });
});
