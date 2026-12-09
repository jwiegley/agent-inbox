// Settings' rules (S5.6, S6.6; the design, 5.3 and 10.2): the hold kept in
// its range, the full swipe's trip and the line that says why it turned off,
// the device list's rows, and the Home Assistant path as hera serves it. A
// test in a block named for a Swift file is that file's test translated; the
// others are the plan's own and this client's.
//
// Where the Swift's test runs its app over a time log and a clock,
// `theTripsLineKeepsTheCountsThatTrippedIt` reads the two functions the app's
// part was carried into, `judged` and `fullSwipeTripLine`: the records a
// verdict reads are handed in, so those that have aged out of the log's
// window are the records left out.
//
// The clock is T0, 2026-11-07T22:20:05.000Z: 14:20:05 on Saturday 7 November
// in Los Angeles. Every character outside ASCII is written as its escape: the
// middle dot is "\u00B7".
import { describe, expect, it } from "vitest";
import { DAY_MS, TIME_LOG_FILE, deviceRows, fullSwipeTripLine, homeAssistantPath, judged, sameSettings, settingsChanged,
  whyQuestionKept, withoutTrip } from "../../../src/core/settings/rules";
import { DEFAULT_SETTINGS } from "../../../src/core/store/settings";
import type { Settings } from "../../../src/core/store/settings";
import type { TimingRecord } from "../../../src/core/store/timing";
import { fullSwipeEnabled, fullSwipeTally } from "../../../src/core/stream/fullSwipe";
import { WHY_TEXT } from "../../../src/core/stream/glance";
import { decodeHealth } from "../../../src/core/wire/health";
import type { Health } from "../../../src/core/wire/health";
import { parseJson } from "../../../src/core/wire/json";
import { formatWireTime } from "../../../src/core/wire/time";
import { T0 } from "../../support/keys";
import { fixture } from "../../support/node";
import { dev } from "../../support/security";

const LA = "America/Los_Angeles";
const OWN = "7c1e2b9a40d3";
const TRIPPED_AT = "2026-11-07T22:20:05.000Z";

// `count` records of answers, the first `corrected` of them corrected: given
// by a full swipe, or at an item's screen when `fullSwipe` is false.
function answers(count: number, corrected: number, fullSwipe: boolean): TimingRecord[] {
  return Array.from({ length: count }, (_, n) => ({
    item_id: "qna:" + (n + 1).toString(16).padStart(12, "0"), kind: "poll", source: "menu", risk: "routine", opened_at: formatWireTime(T0), active_ms: 0,
    max_scroll_percent: 0, outcome: "answered", key: "1", path: fullSwipe ? "swipe" : "screen", full_swipe: fullSwipe, corrected: n < corrected,
  }));
}

// `count` full-swipe records, the first `corrected` of them corrected.
const swipes = (count: number, corrected: number): TimingRecord[] => answers(count, corrected, true);

// The settings John has not changed, with a trip of 2 corrected of 60 recorded at T0.
const TRIPPED: Settings = { ...DEFAULT_SETTINGS, full_swipe_tripped_at: TRIPPED_AT, full_swipe_trip_corrected: 2, full_swipe_trip_answers: 60 };

describe("Settings' rules: the plan's own cases", () => {
  it("aChangeOfTheSwitchClearsTheTripAndTheHoldStaysInItsRange", () => {
    const tripped = { ...DEFAULT_SETTINGS, full_swipe_tripped_at: "2026-11-07T22:20:05.000Z", full_swipe_trip_corrected: 2, full_swipe_trip_answers: 60 };
    expect(settingsChanged(tripped, { ...tripped, full_swipe: "on" })).toEqual({ ...DEFAULT_SETTINGS, full_swipe: "on" });
    expect(settingsChanged(tripped, { ...tripped, hold_seconds: 5 })).toEqual({ ...tripped, hold_seconds: 5 });        // the trip stays
    expect([9, -1, 2.6].map((h) => settingsChanged(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, hold_seconds: h }).hold_seconds)).toEqual([5, 0, 3]);
  });

  it("theHomeAssistantPathNamesItsDeviceWhereHeraDoes", () => {  // 10.2; health.notifier.device
    const basic = JSON.parse(fixture("stream-basic")) as { health: Record<string, unknown> };
    const health = (notifier: object): Health => decodeHealth(parseJson(JSON.stringify({ ...basic.health, notifier })));
    const base = { state: "ok", since: null, sent_today: 3, limit: 500, mode: "normal" };
    expect(homeAssistantPath(health({ ...base, device: "Phone Safari" }), T0, LA)).toEqual({ device: "Phone Safari", state: "ok" });
    expect(homeAssistantPath(health(base), T0, LA)).toEqual({ device: null, state: "ok" });                       // a gateway that does not send the key yet
    expect(homeAssistantPath(health({ ...base, state: "down", since: "2026-11-07T22:02:00.000Z", device: null }), T0, LA)).toEqual({ device: null, state: "down since 14:02" });
    expect(homeAssistantPath(null, T0, LA)).toBeNull();
  });

  it("theDeviceListNamesEachDeviceAndThisOneFirst", () => {      // 5.3
    const rows = deviceRows([dev("aaaaaaaaaaaa", { name: "Mac Chrome", paired_at: "2026-11-06T22:02:00.000Z" }), dev(OWN, { name: "Phone Safari" }),
      dev("cccccccccccc", { name: "Old iPad", state: "revoked", paired_at: null })], OWN, T0, LA);
    expect(rows.map((r) => [r.name, r.line, r.own])).toEqual([["Phone Safari", "web \u00B7 active \u00B7 since 14:02 \u00B7 this device", true],
      ["Mac Chrome", "web \u00B7 active \u00B7 since 6 Nov 14:02", false], ["Old iPad", "web \u00B7 revoked", false]]);
    expect(rows[0]!.fingerprint).toBe("ab".repeat(32));
  });
});

describe("InboxAppContractTests.swift", () => {
  it("theTripsLineKeepsTheCountsThatTrippedIt", () => {
    const after = judged(DEFAULT_SETTINGS, swipes(60, 2), T0);   // swipes(answers, corrected): full-swipe records
    expect(after).toMatchObject({ full_swipe_tripped_at: "2026-11-07T22:20:05.000Z", full_swipe_trip_corrected: 2, full_swipe_trip_answers: 60 });
    expect(fullSwipeTripLine(after)).toBe("Full swipe turned off: 2 of 60 corrected");
    expect(judged(DEFAULT_SETTINGS, swipes(60, 1), T0)).toEqual(DEFAULT_SETTINGS);
    expect(judged({ ...DEFAULT_SETTINGS, full_swipe: "on" }, swipes(60, 30), T0).full_swipe_tripped_at).toBeNull();
    expect(fullSwipeTripLine({ ...after, full_swipe: "off" })).toBeNull();

    // The Swift's later parts. The early answers, the two corrected among
    // them, have left the window, which now holds 0 corrected of 41; then
    // every record has left it: the trip and its line stand as they were.
    for (const [records, later] of [[swipes(41, 0), 30 * DAY_MS + DAY_MS / 2], [[], 61 * DAY_MS + DAY_MS / 2]] as const) {
      const still = judged(after, records, T0 + later);
      expect(still, String(records.length) + " records in the window").toBe(after);
      expect([fullSwipeEnabled(still, records), fullSwipeTripLine(still)]).toEqual([false, "Full swipe turned off: 2 of 60 corrected"]);
    }
    // A trip kept without its counts, the setting still Automatic: the full swipe stays off, and there is no line.
    const bare: Settings = { ...DEFAULT_SETTINGS, full_swipe_tripped_at: formatWireTime(T0 + 62 * DAY_MS) };
    expect([fullSwipeEnabled(bare, []), judged(bare, swipes(60, 30), T0 + 62 * DAY_MS), fullSwipeTripLine(bare)]).toEqual([false, bare, null]);
  });
});

describe("Settings' rules: this client's own", () => {
  it("theSettingsWithoutTheirTripKeepEverythingElse", () => {
    const chosen: Settings = { ...TRIPPED, hold_seconds: 1, double_hold: true, theme: "dark", quick_replies: ["On it"] };
    expect(withoutTrip(chosen)).toEqual({ ...DEFAULT_SETTINGS, hold_seconds: 1, double_hold: true, theme: "dark", quick_replies: ["On it"] });
    expect(chosen.full_swipe_tripped_at, "the settings given are left as they were").toBe(TRIPPED_AT);
    // With no trip to clear they are the settings given, and no copy of them.
    expect(withoutTrip(DEFAULT_SETTINGS)).toBe(DEFAULT_SETTINGS);
  });

  // The session reads `next` back by its identity (app/session.ts), so settings the rule leaves alone are the ones given.
  it("aChangeTheRuleLeavesAloneGivesTheSettingsAsTheyWereGiven", () => {
    const next: Settings = { ...TRIPPED, hold_seconds: 0, double_hold: true, quick_replies: ["Later"] };
    expect(settingsChanged(TRIPPED, next)).toBe(next);
    // A change of the switch with no trip recorded clears nothing.
    const off: Settings = { ...DEFAULT_SETTINGS, full_swipe: "off" };
    expect(settingsChanged(DEFAULT_SETTINGS, off)).toBe(off);
    // Each choice of the switch, from each other, clears a trip, also one kept beside On.
    for (const from of ["on", "off", "automatic"] as const)
      for (const to of ["on", "off", "automatic"] as const) {
        const changed = settingsChanged({ ...TRIPPED, full_swipe: from }, { ...TRIPPED, full_swipe: to });
        expect(changed.full_swipe_tripped_at, from + " to " + to).toBe(from === to ? TRIPPED_AT : null);
        expect([changed.full_swipe_trip_corrected, changed.full_swipe_trip_answers], from + " to " + to).toEqual(from === to ? [2, 60] : [null, null]);
      }
  });

  it("theHoldIsAWholeNumberOfSecondsFromZeroToFive", () => {
    const hold = (h: number, previous: number = 3): number =>
      settingsChanged({ ...DEFAULT_SETTINGS, hold_seconds: previous }, { ...DEFAULT_SETTINGS, hold_seconds: h }).hold_seconds;
    expect([0, 1, 2, 3, 4, 5].map((h) => hold(h))).toEqual([0, 1, 2, 3, 4, 5]);
    expect([5.4, 5.5, 6, 1e9, Infinity, -0.4, -0.6, -Infinity, 0.5, 2.4, 4.5].map((h) => hold(h))).toEqual([5, 5, 5, 5, 5, 0, 0, 0, 1, 2, 5]);
    // What is no number at all keeps the hold in force.
    expect([hold(NaN), hold(NaN, 1)]).toEqual([3, 1]);
    // A hold out of its range is clamped also when the switch changes with it.
    expect(settingsChanged(TRIPPED, { ...TRIPPED, full_swipe: "off", hold_seconds: 9 })).toEqual({ ...DEFAULT_SETTINGS, full_swipe: "off", hold_seconds: 5 });
  });

  it("theTallyCountsTheFullSwipeAnswersAlone", () => {
    expect(fullSwipeTally([])).toEqual({ corrected: 0, answers: 0 });
    expect(fullSwipeTally(swipes(60, 2))).toEqual({ corrected: 2, answers: 60 });
    expect(fullSwipeTally([...swipes(60, 2), ...answers(3, 3, false)])).toEqual({ corrected: 2, answers: 60 });
    expect(fullSwipeTally(answers(200, 200, false))).toEqual({ corrected: 0, answers: 0 });
  });

  it("aVerdictRecordsATripOnlyUnderAutomaticWithNoneRecorded", () => {
    // The trip's counts are the full-swipe answers' alone, and its time the clock's, to the millisecond.
    const mixed = [...swipes(60, 2), ...answers(3, 3, false)];
    expect(judged(DEFAULT_SETTINGS, mixed, T0 + 0.4)).toEqual(TRIPPED);
    expect(judged(DEFAULT_SETTINGS, swipes(50, 2), T0 + 61_001)).toEqual({ ...DEFAULT_SETTINGS, full_swipe_tripped_at: "2026-11-07T22:21:06.001Z",
      full_swipe_trip_corrected: 2, full_swipe_trip_answers: 50 });
    // Everything else of the settings is kept through a trip.
    const chosen: Settings = { ...DEFAULT_SETTINGS, hold_seconds: 1, double_hold: true, theme: "light", quick_replies: ["On it"] };
    expect(judged(chosen, swipes(60, 2), T0)).toEqual({ ...chosen, full_swipe_tripped_at: TRIPPED_AT, full_swipe_trip_corrected: 2, full_swipe_trip_answers: 60 });
    expect(chosen.full_swipe_tripped_at).toBeNull();
    // No verdict that leaves the full swipe on, and no setting but Automatic, records one: the settings are the ones given.
    for (const settings of [DEFAULT_SETTINGS, chosen])
      for (const records of [[], swipes(49, 49), swipes(50, 1), swipes(100, 2), answers(200, 200, false)])
        expect(judged(settings, records, T0), String(records.length)).toBe(settings);
    for (const setting of ["on", "off"] as const) {
      const fixed: Settings = { ...DEFAULT_SETTINGS, full_swipe: setting };
      expect(judged(fixed, swipes(60, 30), T0), setting).toBe(fixed);
    }
    // A trip recorded is never recorded again, whatever the records say since.
    expect(judged(TRIPPED, swipes(100, 50), T0 + DAY_MS)).toBe(TRIPPED);
  });

  it("theLineOfATripNeedsAutomaticTheTripAndBothCounts", () => {
    expect(fullSwipeTripLine(TRIPPED)).toBe("Full swipe turned off: 2 of 60 corrected");
    expect(fullSwipeTripLine({ ...TRIPPED, full_swipe_trip_corrected: 0, full_swipe_trip_answers: 0 })).toBe("Full swipe turned off: 0 of 0 corrected");
    expect(fullSwipeTripLine(DEFAULT_SETTINGS)).toBeNull();
    for (const without of [{ full_swipe: "on" }, { full_swipe: "off" }, { full_swipe_tripped_at: null }, { full_swipe_trip_corrected: null },
      { full_swipe_trip_answers: null }] as Partial<Settings>[])
      expect(fullSwipeTripLine({ ...TRIPPED, ...without }), JSON.stringify(without)).toBeNull();
  });

  // John, 2026-12-09 (J200): the Why link's question "should be customizable in the Settings".
  it("theWhyQuestionIsKeptTrimmedAndABlankOneOrTheBuildsOwnIsNone", () => {
    expect(whyQuestionKept(null)).toBeNull();
    expect(whyQuestionKept("  What stops you? \n")).toBe("What stops you?");
    expect(whyQuestionKept("What stops you?\n\nAnd what do you need of me?")).toBe("What stops you?\n\nAnd what do you need of me?");
    // Nothing left of it, and the build's own text, are no question of his: the build's own is sent, whatever a later build makes of it.
    for (const none of ["", " ", " \n\t ", WHY_TEXT, "  " + WHY_TEXT + "\n"]) expect(whyQuestionKept(none), JSON.stringify(none)).toBeNull();
    // At most 500 characters, counted by code point after trimming: a longer one is cut there, and what the cut leaves is trimmed.
    expect(whyQuestionKept("x".repeat(500))).toBe("x".repeat(500));
    expect(whyQuestionKept("  " + "x".repeat(500) + "  ")).toBe("x".repeat(500));
    expect(whyQuestionKept("x".repeat(501))).toBe("x".repeat(500));
    expect(whyQuestionKept("\u{1F642}".repeat(501))).toBe("\u{1F642}".repeat(500));
    expect(whyQuestionKept("x".repeat(499) + " yy")).toBe("x".repeat(499));
  });

  it("aSaveKeepsTheWhyQuestionByThatRuleAndLeavesAKeptOneAsGiven", () => {
    const asked = (text: string | null): string | null => settingsChanged(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, why_question: text }).why_question;
    expect([asked("  What stops you? "), asked("   "), asked(""), asked(WHY_TEXT), asked(null), asked("x".repeat(600))])
      .toEqual(["What stops you?", null, null, null, null, "x".repeat(500)]);
    // What the rule leaves alone is the settings given, and no copy; and the rest of a save is kept beside a question it changed.
    const own: Settings = { ...TRIPPED, why_question: "What stops you?" };
    expect(settingsChanged(TRIPPED, own)).toBe(own);
    expect(settingsChanged(own, { ...own, why_question: " ", hold_seconds: 9, full_swipe: "on" })).toEqual({ ...DEFAULT_SETTINGS, hold_seconds: 5, full_swipe: "on" });
  });

  it("twoSettingsAreTheSameWhenEachOfTheirNineKeysIs", () => {
    const chosen: Settings = { ...TRIPPED, hold_seconds: 1, double_hold: true, theme: "dark", quick_replies: ["On it", "Later"] };
    expect(Object.keys(DEFAULT_SETTINGS)).toHaveLength(9);
    expect(sameSettings(chosen, { ...chosen, quick_replies: ["On it", "Later"] })).toBe(true);
    expect(sameSettings(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, quick_replies: [] })).toBe(true);
    const others: Partial<Settings>[] = [{ hold_seconds: 2 }, { full_swipe: "off" }, { double_hold: false }, { full_swipe_tripped_at: null },
      { full_swipe_tripped_at: "2026-11-07T22:20:05.001Z" }, { full_swipe_trip_corrected: 3 }, { full_swipe_trip_answers: null }, { theme: "system" },
      { quick_replies: ["On it"] }, { quick_replies: ["Later", "On it"] }, { quick_replies: ["On it", "Later", "Now"] }, { quick_replies: [] }, { why_question: "What stops you?" }];
    expect(sameSettings({ ...chosen, why_question: "Why?" }, { ...chosen, why_question: "Why?" })).toBe(true);
    expect(sameSettings({ ...chosen, why_question: "Why?" }, { ...chosen, why_question: "Why? " })).toBe(false);
    for (const other of others) {
      expect(sameSettings(chosen, { ...chosen, ...other }), JSON.stringify(other)).toBe(false);
      expect(sameSettings({ ...chosen, ...other }, chosen), JSON.stringify(other)).toBe(false);
    }
  });

  it("theDeviceListKeepsTheRostersOrderAndShowsWhatHeraServed", () => {
    expect(deviceRows([], OWN, T0, LA)).toEqual([]);
    const roster = [dev("aaaaaaaaaaaa", { name: "Mac Chrome", sig_key_sha256: "cd".repeat(32) }),
      dev("bbbbbbbbbbbb", { name: "iPad", platform: "ipados", state: "pending", paired_at: null, sig_key_sha256: "" }),
      dev("cccccccccccc", { name: "Old iPad", state: "revoked", paired_at: "2026-11-08T07:59:59.999Z" })];
    // With this device not in the roster, the roster's order stands and no row is this device's.
    expect(deviceRows(roster, OWN, T0, LA)).toEqual([
      { deviceId: "aaaaaaaaaaaa", name: "Mac Chrome", line: "web \u00B7 active \u00B7 since 14:02", fingerprint: "cd".repeat(32), own: false },
      { deviceId: "bbbbbbbbbbbb", name: "iPad", line: "ipados \u00B7 pending", fingerprint: "", own: false },
      // The last millisecond of the local day is still today's.
      { deviceId: "cccccccccccc", name: "Old iPad", line: "web \u00B7 revoked \u00B7 since 23:59", fingerprint: "ab".repeat(32), own: false },
    ]);
    // This device last in the roster stands first, and the others keep their order.
    const rows = deviceRows([...roster, dev(OWN, { name: "Phone Safari", paired_at: "2026-11-08T08:00:00.000Z" })], OWN, T0, LA);
    expect(rows.map((r) => [r.deviceId, r.own])).toEqual([[OWN, true], ["aaaaaaaaaaaa", false], ["bbbbbbbbbbbb", false], ["cccccccccccc", false]]);
    // A pairing time of another local day carries its day and month.
    expect(rows[0]!.line).toBe("web \u00B7 active \u00B7 since 8 Nov 00:00 \u00B7 this device");
    // The zone is the page's.
    expect(deviceRows([dev(OWN)], OWN, T0, "UTC")[0]!.line).toBe("web \u00B7 active \u00B7 since 22:02 \u00B7 this device");
    expect(roster.map((d) => d.device_id), "the roster given is left in its order").toEqual(["aaaaaaaaaaaa", "bbbbbbbbbbbb", "cccccccccccc"]);
  });

  it("theHomeAssistantPathIsNoneWithoutANotifierAndDatesAnotherDay", () => {
    const basic = JSON.parse(fixture("stream-basic")) as { health: Record<string, unknown> };
    const health = (notifier: object | null): Health => decodeHealth(parseJson(JSON.stringify({ ...basic.health, notifier })));
    expect(homeAssistantPath(health(null), T0, LA)).toBeNull();
    // The sample's own notifier, off, with the device hera names none for.
    expect(homeAssistantPath(decodeHealth(parseJson(JSON.stringify(basic.health))), T0, LA)).toEqual({ device: null, state: "off" });
    const down = { state: "down", since: "2026-11-06T22:02:00.000Z", sent_today: 0, limit: 500, mode: "normal", device: "Phone Safari" };
    expect(homeAssistantPath(health(down), T0, LA)).toEqual({ device: "Phone Safari", state: "down since 6 Nov 14:02" });
    expect(homeAssistantPath(health(down), T0, "UTC")).toEqual({ device: "Phone Safari", state: "down since 6 Nov 22:02" });
  });

  it("theTimeLogsFileAndTheDay", () => {
    expect([TIME_LOG_FILE, DAY_MS]).toEqual(["agent-inbox-times.json", 86_400_000]);
  });
});
