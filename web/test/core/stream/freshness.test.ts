// The freshness line (C10.2; the design, 7.4). Its first segment is what the
// page hears of hera: only the state live reads live; every other state reads
// offline with the time of the last sync; hera's refusal stands in the
// segment's place as it was sent, and the clock line comes before it. The
// segments after the first are the device's alarms, then what the gateway's
// health and counts report amiss, in C10.2's order, and the line joins them
// with a middle dot between spaces.
//
// The tests under a Swift file's name are that file's tests: the Swift's
// ConnectionState.live is the state live, and its offline is any other state,
// here backoff; its `refusal` is the connection's refusalLine. A moment is a
// number of milliseconds where the Swift has a Date, so its 4.999 s is
// 4,999 ms. The Swift's `buildDaysLeft` and its `Build expires` segment have
// no counterpart, a web client having no build expiry (the port ledger), so
// an expected line is the Swift's without that segment. Every Health is read
// by decodeHealth, never built as a value.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7".
import { describe, expect, it } from "vitest";
import { healthScreen } from "../../../src/core/health/screen";
import * as L from "../../../src/core/lines";
import type { Connection, SyncState } from "../../../src/core/net/sync";
import { connectionSegment, freshnessName, freshnessParts, freshnessSegments, freshnessText, freshnessWord, unheardLine } from "../../../src/core/stream/freshness";
import type { Segment } from "../../../src/core/stream/freshness";
import { decodeHealth } from "../../../src/core/wire/health";
import type { Health } from "../../../src/core/wire/health";
import { parseJson } from "../../../src/core/wire/json";
import type { JsonValue } from "../../../src/core/wire/json";
import { decodeCounts } from "../../../src/core/wire/sync";
import type { Counts } from "../../../src/core/wire/sync";
import { formatWireTime, parseWireTime } from "../../../src/core/wire/time";
import { T0 } from "../../support/keys";
import { fixture } from "../../support/node";

// T0 is 2026-11-07T22:20:05Z, 14:20:05 in Los Angeles.
const c: Connection = { lastHeardMs: T0, lastSyncedMs: T0, refusalLine: null, clockOff: false, fault: null };
const LA = "America/Los_Angeles";

// The Swift's connections: live, hera last heard at `heardMs`; and offline, the last sync at `syncedMs` or none.
function liveSince(heardMs: number): [SyncState["name"], Connection] {
  return ["live", { ...c, lastHeardMs: heardMs }];
}

function offlineSince(syncedMs: number | null): [SyncState["name"], Connection] {
  return ["backoff", { ...c, lastSyncedMs: syncedMs }];
}

// What a translated test gives the line: a connection, live and heard 4 s ago
// when none is given, hera's refusal, the alarms that stand, the health and
// the counts, whether an update is ready, which none is unless given, and the
// zone, Los Angeles when none is given. The clock is T0.
interface Given {
  connection?: [SyncState["name"], Connection]; refusal?: string; alarms?: number; health?: Health | null; counts?: Counts | null; updateReady?: boolean; zone?: string;
}

function segmentsOf(given: Given = {}): Segment[] {
  const [state, connection] = given.connection ?? liveSince(T0 - 4_000);
  return freshnessSegments({
    state, connection: { ...connection, refusalLine: given.refusal ?? null }, alarms: given.alarms ?? 0, health: given.health ?? null,
    counts: given.counts ?? null, updateReady: given.updateReady ?? false, nowMs: T0, timeZone: given.zone ?? LA,
  });
}

// The segments' texts (the Swift's `segments`).
function texts(given: Given = {}): string[] {
  return segmentsOf(given).map((segment) => segment.text);
}

// The texts after the first, which is the connection's or the refusal's.
function others(given: Given = {}): string[] {
  return texts(given).slice(1);
}

// A health snapshot holding only the sections given, each a `"key": value` fragment of C10.1's JSON.
function healthOf(...sections: string[]): Health {
  return decodeHealth(parseJson("{" + sections.join(", ") + "}"));
}

// `text` as a JSON string, or `null` for none.
function quoted(text: string | null): string {
  return text === null ? "null" : JSON.stringify(text);
}

function scanner(silent: number): string {
  return '"scanner": {"last_pass_at": null, "last_pass_ok": true, "silent_s": ' + silent + ', "hosts_ok": [], "hosts_failed": []}';
}

// `hosts[]`, one entry for each [name, reachable, since], `since` a moment or none.
function hosts(...entries: [string, boolean, number | null][]): string {
  const objects = entries.map(([name, reachable, sinceMs]) =>
    '{"host": "' + name + '", "reachable": ' + reachable + ', "since": ' + quoted(sinceMs === null ? null : formatWireTime(sinceMs))
    + ', "open_items": 1, "blocking_items": 0}');
  return '"hosts": [' + objects.join(", ") + "]";
}

function writes(enabled: boolean, killSwitch: boolean = false): string {
  return '"writes": {"enabled": ' + enabled + ', "kill_switch": ' + killSwitch + ', "breaker": {"tripped": ' + killSwitch
    + ', "since": null, "cause": null}, "paused": [{"path": "router", "cause": "router_drift", "since": null}]}';
}

function notifier(state: string, since: string | null = null): string {
  return '"notifier": {"state": ' + quoted(state) + ', "since": ' + quoted(since) + ', "sent_today": 0, "limit": 500, "mode": "normal"}';
}

// A notifier in `mode`, with `sent` notifications of its day's `limit` sent.
function limited(state: string, mode: string, sent: number = 312, limit: number = 500): string {
  return '"notifier": {"state": ' + quoted(state) + ', "since": null, "sent_today": ' + sent + ', "limit": ' + limit + ', "mode": ' + quoted(mode) + "}";
}

function countsOf(check: number, unreachable: { [host: string]: number } = {}): Counts {
  return { unread: 3, blocking: 1, rest: 2, badge: 1, check, unreachable };
}

// Segments of these texts, for the line that joins them: the kinds are not read by it.
function plain(...words: string[]): Segment[] {
  return words.map((text) => ({ kind: "connection", text }));
}

// The sample stream-basic's health and counts, as every sync serves them.
const BASIC = parseJson(fixture("stream-basic")) as { counts: JsonValue; health: JsonValue };

describe("the first segment", () => {
  it("only the state live reads live (7.4)", () => {
    expect(connectionSegment("live", c, T0 + 14_999, "UTC")).toBe("Live \u00B7 synced 14 s ago");
    expect(connectionSegment("live", c, T0 - 5_000, "UTC")).toBe("Live \u00B7 synced 0 s ago");
    for (const state of ["hidden", "syncing", "resyncing", "connecting", "backoff"] as const)
      expect(connectionSegment(state, c, T0 + 60_000, "America/Los_Angeles"), state).toBe("Offline \u00B7 last synced 14:20");
    expect(connectionSegment("syncing", { ...c, lastSyncedMs: null }, T0, "UTC")).toBe("Offline");
  });

  // The coordinator's ruling of 2026-11-17 (A1): with no pairing in force
  // nothing is wrong and nothing is offline, so the line says that the
  // browser is not paired, in the pairing screen's own words. `Offline` is
  // for a paired browser that cannot reach hera.
  it("anUnpairedBrowserSaysSoAndIsNotOffline", () => {
    const none: Connection = { lastHeardMs: null, lastSyncedMs: null, refusalLine: null, clockOff: false, fault: null };
    expect(connectionSegment("unpaired", none, T0, LA)).toBe("This browser is not paired.");
    expect(connectionSegment("unpaired", none, T0, LA)).toBe(L.notPaired);
    // Whatever was synced under a pairing that has ended, the line names no sync.
    expect(connectionSegment("unpaired", c, T0 + 60_000, LA)).toBe("This browser is not paired.");
    // It is the whole line: no health and no counts stand without a pairing.
    expect(freshnessSegments({ state: "unpaired", connection: none, alarms: 0, health: null, counts: null, updateReady: false, nowMs: T0, timeZone: LA }))
      .toEqual([{ kind: "connection", text: "This browser is not paired." }]);
    // A fault still stands in its place: a page whose database another tab took says to reload it.
    expect(connectionSegment("unpaired", { ...none, fault: "internal" }, T0, LA)).toBe("This page stopped on an error. Reload it.");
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

// The chat plan's pre-flight ruling D13: what a screen says of a call that
// got no answer is the first segment's line, whatever the engine's state, so
// that a chat never reads `Offline` under a line that says the clock differs,
// and a call that got no answer while the state is still `live` never reads
// `Live`.
describe("the line of a call that got no answer", () => {
  it("theUnheardLineIsTheFirstSegmentsAndNeverLive", () => {
    expect(unheardLine(c, LA)).toBe("Offline \u00B7 last synced 14:20");
    expect(unheardLine({ ...c, lastSyncedMs: null }, LA)).toBe("Offline");
    expect(unheardLine({ ...c, fault: "store" }, LA)).toBe("Store could not be read.");
    expect(unheardLine({ ...c, fault: "internal" }, LA)).toBe("This page stopped on an error. Reload it.");
    expect(unheardLine({ ...c, refusalLine: "Answers paused on hera.", fault: "decode" }, LA)).toBe("Answers paused on hera.");
    expect(unheardLine({ ...c, refusalLine: "x", clockOff: true, fault: "store" }, LA)).toBe("This device's clock differs from hera's by more than a minute.");
    // It is the first segment in every state of a pairing that is not `live`, and in `live` wherever the segment does not read `Live`.
    const connections: Connection[] = [c, { ...c, lastSyncedMs: null }, { ...c, fault: "store" }, { ...c, fault: "decode" }, { ...c, fault: "internal" },
      { ...c, refusalLine: "Answers paused on hera." }, { ...c, clockOff: true }];
    for (const connection of connections) {
      for (const state of ["hidden", "syncing", "resyncing", "connecting", "backoff"] as const)
        expect(connectionSegment(state, connection, T0, LA), state).toBe(unheardLine(connection, LA));
      const whileLive = connectionSegment("live", connection, T0, LA);
      if (!whileLive.startsWith("Live")) expect(whileLive).toBe(unheardLine(connection, LA));
      expect(unheardLine(connection, LA).startsWith("Live")).toBe(false);
    }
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
    // Live reads live over a fault of the store or of an answer's reading, and the clock's line and hera's own come before a fault as they come before the offline line.
    expect(connectionSegment("live", { ...c, fault: "store" }, T0 + 2_000, LA)).toBe("Live \u00B7 synced 2 s ago");
    expect(connectionSegment("live", { ...c, fault: "decode" }, T0 + 2_000, LA)).toBe("Live \u00B7 synced 2 s ago");
    expect(connectionSegment("backoff", { ...c, fault: "store", refusalLine: "Answers paused on hera." }, T0, LA)).toBe("Answers paused on hera.");
    expect(connectionSegment("backoff", { ...c, fault: "internal", clockOff: true }, T0, LA)).toBe("This device's clock differs from hera's by more than a minute.");
  });

  // The residual round's C1 (R7's residue), which changes the order the
  // closing wave's S1 gave above for one fault. The `internal` fault says
  // that the page itself stopped on an error, its session's among them, so
  // what it shows may no longer follow hera though the engine goes on
  // syncing: its line, which says to reload, stands before `Live`, in every
  // state of the engine. The clock's line and hera's own still come first.
  it("thePagesOwnFaultStandsBeforeLive", () => {
    const RELOAD = "This page stopped on an error. Reload it.";
    for (const state of ["live", "hidden", "syncing", "resyncing", "connecting", "backoff", "unpaired"] as const)
      expect(connectionSegment(state, { ...c, fault: "internal" }, T0 + 2_000, LA), state).toBe(RELOAD);
    expect(connectionSegment("live", { ...c, fault: "internal" }, T0 + 2_000, LA)).toBe(L.pageStoppedOnAnError);
    expect(connectionSegment("live", { ...c, fault: "internal", clockOff: true }, T0, LA)).toBe("This device's clock differs from hera's by more than a minute.");
    expect(connectionSegment("backoff", { ...c, fault: "internal", refusalLine: "Answers paused on hera." }, T0, LA)).toBe("Answers paused on hera.");
    // It is the line's first segment while the engine is live, and what the health reports amiss follows it as it follows `Live`.
    const segments = freshnessSegments({ state: "live", connection: { ...c, fault: "internal" }, alarms: 1, health: null, counts: null, updateReady: false, nowMs: T0 + 2_000, timeZone: LA });
    expect(segments.map((segment) => [segment.kind, segment.text])).toEqual([["connection", RELOAD], ["alarms", "1 alarm"]]);
  });
});

// The plan's own cases on the segments after the first.
describe("the line's segments (C10.2)", () => {
  it("everySegmentInOrder", () => {
    const health = decodeHealth(parseJson('{"writes":{"enabled":false,"kill_switch":true,"breaker":{"tripped":false,"since":null,"cause":null},"paused":[]},' +
      '"scanner":{"last_pass_at":"2026-11-07T22:08:00.000Z","last_pass_ok":true,"silent_s":720,"hosts_ok":["hera"],"hosts_failed":["clio"]},' +
      '"hosts":[{"host":"clio","reachable":false,"since":"2026-11-07T20:20:05.000Z","open_items":11,"blocking_items":9}],' +
      '"notifier":{"state":"down","since":"2026-11-07T22:02:00.000Z","sent_today":0,"limit":500,"mode":"normal"}}'));
    const counts = { unread: 44, blocking: 12, rest: 32, badge: 9, check: 1, unreachable: { clio: 11 } };
    const segments = freshnessSegments({ state: "live", connection: c, alarms: 1, health, counts, updateReady: false, nowMs: T0 + 4_000, timeZone: "America/Los_Angeles" });
    expect(freshnessText(segments)).toBe("Live \u00B7 synced 4 s ago \u00B7 1 alarm \u00B7 Answers paused on hera \u00B7 Scanner silent 12 min: the stream may be incomplete \u00B7 clio unreachable 2h \u00B7 Notifications down since 14:02 \u00B7 1 to check");
    expect(segments.map((s) => s.kind)).toEqual(["connection", "alarms", "answersPaused", "scannerSilent", "hostUnreachable", "notificationsDown", "toCheck"]);
  });

  it("whatHeraHasNotSentAddsNothing", () => {
    expect(freshnessSegments({ state: "syncing", connection: { ...c, lastSyncedMs: null }, alarms: 0, health: null, counts: null, updateReady: false, nowMs: T0, timeZone: "UTC" }))
      .toEqual([{ kind: "connection", text: "Offline" }]);
  });

  // The line's elements (the look-and-feel addendum, 4.10): each segment is
  // drawn in an element of its own, and the elements' texts read one after
  // another are the line as freshnessText joins it.
  it("theLinesPartsReadTogetherAreTheLine", () => {
    const health = healthOf(writes(false), hosts(["clio", false, T0 - 7_200_000]));
    const segments = segmentsOf({ alarms: 1, health, counts: countsOf(1) });
    const parts = freshnessParts(segments);
    expect(parts).toEqual([
      { kind: "connection", text: "Live \u00B7 synced 4 s ago" }, { kind: "alarms", text: " \u00B7 1 alarm" },
      { kind: "answersPaused", text: " \u00B7 Answers paused on hera" }, { kind: "hostUnreachable", text: " \u00B7 clio unreachable 2h" },
      { kind: "toCheck", text: " \u00B7 1 to check" }]);
    expect(parts.map((part) => part.text).join("")).toBe(freshnessText(segments));
    // One segment is one part, as it stands; and no segment is no part.
    expect(freshnessParts(plain("Offline"))).toEqual(plain("Offline"));
    expect(freshnessParts([])).toEqual([]);
  });

  // The word a bar shows of the line (J116, John's ruling of 2026-12-02: on
  // a phone's item page "the freshness state moves into the top bar as a dot
  // and a word"): what the first segment says before its first joint, where
  // that is one word; and none for a first segment that is a sentence, of
  // which no one word says what it says. It is cut from the line: no word is
  // composed here. And the control's name, the line whole, is its parts
  // read one after another, which is freshnessText's line.
  it("theWordOfTheLineIsItsFirstWordBeforeAJointAndASentenceHasNone", () => {
    expect(freshnessWord(L.live(4))).toBe("Live");
    expect(freshnessWord(L.live(0))).toBe("Live");
    expect(freshnessWord(L.offline("14:02"))).toBe("Offline");
    expect(freshnessWord(L.offline(null))).toBe("Offline");
    for (const sentence of [L.clockDiffers, L.notPaired, "Not sent: hera refused (500)", "Not sent: hera refused (500) \u00B7 last synced 14:02", ""]) expect(freshnessWord(sentence), sentence).toBeNull();
    // Every line the first segment can be, by state and connection, has its word or none, and the word is the line's own beginning.
    const health = healthOf(writes(false), hosts(["clio", false, T0 - 7_200_000]));
    const segments = segmentsOf({ alarms: 1, health, counts: countsOf(1) });
    const [first, ...rest] = freshnessParts(segments);
    expect(freshnessWord(first!.text)).toBe("Live");
    expect(first!.text.startsWith("Live")).toBe(true);
    expect(freshnessName(first!.text, rest)).toBe(freshnessText(segments));
    expect(freshnessName("Offline", [])).toBe("Offline");
  });

  // The coordinator's ruling on the closing wave's fault: the first segment is
  // connectionSegment's text whatever it reads, so a fault's line stands
  // there, and the segments after it follow as they do after any other.
  it("aFaultsLineIsTheFirstSegmentAndTheOthersFollowAsBefore", () => {
    const amiss = healthOf(writes(false), scanner(720), hosts(["clio", false, T0 - 7_200_000]), notifier("down", "2026-11-07T22:02:00.000Z"));
    const after = ["2 alarms", "Answers paused on hera", "Scanner silent 12 min: the stream may be incomplete", "clio unreachable 2h",
      "Notifications down since 14:02", "1 to check"];
    const lines: [Connection["fault"], string][] = [["store", "Store could not be read."], ["decode", "hera's answer could not be read."],
      ["internal", "This page stopped on an error. Reload it."]];
    for (const [fault, line] of lines) {
      const segments = segmentsOf({ connection: ["backoff", { ...c, fault }], alarms: 2, health: amiss, counts: countsOf(1) });
      expect(segments.map((segment) => segment.text), line).toEqual([line, ...after]);
      expect(segments[0], line).toEqual({ kind: "connection", text: line });
    }
    // The same segments follow a connection with no fault, and the line that is live.
    expect(others({ connection: offlineSince(T0), alarms: 2, health: amiss, counts: countsOf(1) })).toEqual(after);
    expect(texts({ connection: ["live", { ...c, lastHeardMs: T0 - 4_000, fault: "store" }], alarms: 2, health: amiss, counts: countsOf(1) }))
      .toEqual(["Live \u00B7 synced 4 s ago", ...after]);
  });

  // A caller finds a segment by what it is, never by its text: each segment
  // says its kind, a limited notifier's and the unreachable hosts' among them:
  // one segment for them all where two or more are lost (5b163848), and one
  // host's own, with its name and its age, where it is the only one.
  it("eachSegmentSaysWhatItIs", () => {
    const limitedDay = healthOf(writes(false), scanner(300), hosts(["clio", false, null], ["hera", true, null], ["vulcan", false, T0 - 60_000]),
      limited("ok", "summaries"));
    expect(segmentsOf({ alarms: 3, health: limitedDay, counts: countsOf(2) })).toEqual([
      { kind: "connection", text: "Live \u00B7 synced 4 s ago" }, { kind: "alarms", text: "3 alarms" },
      { kind: "answersPaused", text: "Answers paused on hera" },
      { kind: "scannerSilent", text: "Scanner silent 5 min: the stream may be incomplete" },
      { kind: "hostUnreachable", text: "2 hosts unreachable" },
      { kind: "notificationsLimited", text: "Notifications limited to summaries: 312 of 500 today" }, { kind: "toCheck", text: "2 to check" },
    ]);
    const oneLost = healthOf(hosts(["clio", true, null], ["hera", true, null], ["vulcan", false, T0 - 60_000]));
    expect(segmentsOf({ health: oneLost }).filter((segment) => segment.kind === "hostUnreachable")).toEqual([{ kind: "hostUnreachable", text: "vulcan unreachable 1m" }]);
    // hera's refusal is the connection's segment too.
    expect(segmentsOf({ refusal: "Not sent: hera refused (500)" })).toEqual([{ kind: "connection", text: "Not sent: hera refused (500)" }]);
  });

  // W5's row N4 (the design, 9.3): `Update ready` is a segment of the line,
  // where C10.2 had the build's: after the notifier's, before `{n} to check`.
  it("updateReadyStandsWhereTheBuildsSegmentStood", () => {
    const off: Connection = { lastHeardMs: null, lastSyncedMs: null, refusalLine: null, clockOff: false, fault: null };
    const health = decodeHealth((parseJson(fixture("notifier-limited")) as { health: JsonValue }).health);
    const segments = freshnessSegments({ state: "backoff", connection: off, alarms: 0, health, counts: { unread: 3, blocking: 1, rest: 2, badge: 1, check: 1,
      unreachable: {} }, updateReady: true, nowMs: T0, timeZone: LA });
    expect(segments.slice(-3).map((s) => s.kind)).toEqual(["notificationsLimited", "updateReady", "toCheck"]);
    expect(segments.at(-2)!.text).toBe("Update ready");
    expect(L.updateReady).toBe("Update ready");
    // After a notifier that is down as after one that is limited, and after the alarms when hera reports nothing amiss.
    const down = healthOf(notifier("down", "2026-11-07T22:02:00.000Z"));
    expect(texts({ health: down, counts: countsOf(1), updateReady: true })).toEqual(["Live \u00B7 synced 4 s ago", "Notifications down since 14:02", "Update ready", "1 to check"]);
    expect(segmentsOf({ alarms: 2, updateReady: true })).toEqual([{ kind: "connection", text: "Live \u00B7 synced 4 s ago" }, { kind: "alarms", text: "2 alarms" },
      { kind: "updateReady", text: "Update ready" }]);
    // None while no update is ready.
    expect(segmentsOf({ health, counts: countsOf(1), updateReady: false }).map((s) => s.kind)).toEqual(["connection", "hostUnreachable", "notificationsLimited", "toCheck"]);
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

  // hera's line stands in the first segment's place as it was sent, whatever
  // the connection, and the segments after it are what they would be after
  // any other first segment.
  it("aRefusalReplacesTheFirstSegmentAndOnlyIt", () => {
    const line = "  Request refused: **this** device's clock\u2028is off [by](more) than a minute. ";
    const connections: [SyncState["name"], Connection][] = [["backoff", { ...c, lastSyncedMs: T0 }], ["backoff", { ...c, lastSyncedMs: null }], ["live", { ...c, lastHeardMs: T0 }]];
    for (const [state, connection] of connections)
      expect(connectionSegment(state, { ...connection, refusalLine: line }, T0, LA), state + " " + connection.lastSyncedMs).toBe(line);
    const paused = healthOf(writes(false));
    for (const connection of [offlineSince(T0), offlineSince(null), liveSince(T0)])
      expect(texts({ connection, refusal: line, health: paused, counts: countsOf(2) }), connection[0] + " " + connection[1].lastSyncedMs)
        .toEqual([line, "Answers paused on hera", "2 to check"]);
  });

  // The segments that follow

  it("answersPausedFollowsWritesEnabledAlone", () => {
    expect(others({ health: healthOf(writes(false)) })).toEqual(["Answers paused on hera"]);
    expect(others({ health: healthOf(writes(false, true)) })).toEqual(["Answers paused on hera"]);
    // A kill switch, a tripped breaker and a paused path say nothing here while `enabled` is true.
    expect(others({ health: healthOf(writes(true, true)) })).toEqual([]);
    expect(others({ health: healthOf(writes(true)) })).toEqual([]);
  });

  it("scannerSilentFromFiveMinutesInWholeMinutes", () => {
    const silent: [number, number][] = [[300, 5], [359, 5], [360, 6], [720, 12], [3_600, 60], [86_400, 1_440]];
    for (const [seconds, minutes] of silent)
      expect(others({ health: healthOf(scanner(seconds)) }), seconds + " s").toEqual(["Scanner silent " + minutes + " min: the stream may be incomplete"]);
    for (const seconds of [0, 40, 299]) expect(others({ health: healthOf(scanner(seconds)) }), seconds + " s").toEqual([]);
  });

  // F19 of the native plan: before the scanner's first pass hera sends
  // `silent_s` and `last_pass_ok` null; the snapshot is read, and the silence
  // gives no segment, while the rest of the snapshot still speaks.
  it("aScannerBeforeItsFirstPassGivesNoSilenceSegment", () => {
    const before = '"scanner": {"last_pass_at": null, "last_pass_ok": null, "silent_s": null, "hosts_ok": [], "hosts_failed": []}';
    expect(others({ health: healthOf(before) })).toEqual([]);
    expect(others({ health: healthOf(before, writes(false)) })).toEqual(["Answers paused on hera"]);
  });

  // The Swift's name, of the day each unreachable host had a segment of its own, with its age, in the gateway's order.
  // John, 2026-12-03, with nine hosts lost at once: "why is there a weird "... ... ... ..." at the top of the Inbox
  // pane?": each of the nine segments had been cut to its ellipsis. One lost host is still named with its age; two
  // or more are one segment that counts them (`hostsUnreachable` of lines.ts), and Health names each.
  it("eachUnreachableHostNamesItsAgeInTheGatewaysOrder", () => {
    const lost: [string, boolean, number | null][] = [
      ["clio", false, T0 - (2 * 3600 + 59) * 1000], ["andoria-08", false, T0 - 11 * 60 * 1000], ["vulcan", false, T0 - 3 * 86_400 * 1000]];
    const reached: [string, boolean, number | null][] = [["hera", true, null], ["nyx", true, T0 - 3_600_000]];   // nyx is reachable: its `since` is not an outage
    expect(others({ health: healthOf(hosts(reached[0]!, ...lost, reached[1]!)) })).toEqual(["3 hosts unreachable"]);
    expect(others({ health: healthOf(hosts(reached[0]!, ...lost.slice(0, 2), reached[1]!)) })).toEqual(["2 hosts unreachable"]);
    // One alone, each in its turn: its name and its age, as a row reads an age.
    expect(lost.map((one) => others({ health: healthOf(hosts(...reached, one)) }))).toEqual([["clio unreachable 2h"], ["andoria-08 unreachable 11m"], ["vulcan unreachable 3d"]]);
    expect(others({ health: healthOf(hosts(...reached)) })).toEqual([]);
    // Nine, as on the day of his word: one segment, and no host's name in the line.
    const nine = Array.from({ length: 9 }, (_, place): [string, boolean, number | null] => ["host-" + String(place + 1), false, T0 - (place + 1) * 60_000]);
    expect(others({ health: healthOf(hosts(reached[0]!, ...nine)) })).toEqual(["9 hosts unreachable"]);
    expect([L.hostsUnreachable(2), L.hostsUnreachable(9)]).toEqual(["2 hosts unreachable", "9 hosts unreachable"]);
  });

  it("anUnreachableHostsAgeReadsAsTheRowsDoes", () => {
    const ages: [number, string][] = [
      [T0 - 30_000, "now"], [T0 - 59_999, "now"], [T0 - 60_000, "1m"], [T0 - 3_599_000, "59m"], [T0 - 3_600_000, "1h"], [T0 - 86_400_000, "1d"],
      [T0 + 90_000, "now"],      // a `since` after the device's clock counts as no time
    ];
    for (const [since, age] of ages)
      expect(others({ health: healthOf(hosts(["clio", false, since])) }), age + " " + since).toEqual(["clio unreachable " + age]);
    // A snapshot with no `since` for a host that is not reachable: the segment names no age, and the host still shows.
    expect(others({ health: healthOf(hosts(["clio", false, null])) })).toEqual(["clio unreachable"]);
  });

  it("notificationsDownOnlyWhileDownAndAtTheTimeInTheZone", () => {
    const since = "2026-11-07T22:02:00.000Z";
    expect(others({ health: healthOf(notifier("down", since)) })).toEqual(["Notifications down since 14:02"]);
    expect(others({ health: healthOf(notifier("down", since)), zone: "UTC" })).toEqual(["Notifications down since 22:02"]);
    for (const state of ["off", "ok", "Down", "down "]) expect(others({ health: healthOf(notifier(state, since)) }), JSON.stringify(state)).toEqual([]);
    // A notifier that is down with no time given: the segment shows, with no time.
    expect(others({ health: healthOf(notifier("down")) })).toEqual(["Notifications down"]);
  });

  it("notificationsLimitedOnlyWhileOkAndInALimitedMode", () => {
    expect(others({ health: healthOf(limited("ok", "summaries")) })).toEqual(["Notifications limited to summaries: 312 of 500 today"]);
    expect(others({ health: healthOf(limited("ok", "health_only", 451)) })).toEqual(["Notifications limited to health notices: 451 of 500 today"]);
    expect(others({ health: healthOf(limited("ok", "summaries", 300, 480)) }))
      .toEqual(["Notifications limited to summaries: 300 of 480 today"]);                    // {limit} is notifier.limit
    const none: [string, string][] = [["ok", "normal"], ["off", "summaries"], ["down", "health_only"], ["ok", "Summaries"], ["ok", ""]];
    for (const [state, mode] of none) {
      const found = others({ health: healthOf(limited(state, mode)) });
      expect(found.some((text) => text.startsWith("Notifications limited")), state + " " + mode).toBe(false);
    }
    expect(L.notificationsLimited("summaries", 312, 500)).toBe("Notifications limited to summaries: 312 of 500 today");
    expect(L.notificationsLimited("normal", 0, 500)).toBeNull();
    // Its place in C10.2's order: where the notifier's segment stands, after the hosts' and before `{n} to check`. The
    // Swift's line holds `Build expires in 1 day` between the two, which has no counterpart.
    const placed = healthOf(limited("ok", "health_only", 451), hosts(["clio", false, T0 - 7_200_000]));
    expect(others({ health: placed, counts: countsOf(2) }))
      .toEqual(["clio unreachable 2h", "Notifications limited to health notices: 451 of 500 today", "2 to check"]);
  });

  it("toCheckIsTheGatewaysCount", () => {
    expect(others({ counts: countsOf(1) })).toEqual(["1 to check"]);
    expect(others({ counts: countsOf(12) })).toEqual(["12 to check"]);
    expect(others({ counts: countsOf(0) })).toEqual([]);
    // The rows on unreachable hosts are the title's, not the line's: the hosts come from the health snapshot.
    expect(others({ counts: countsOf(0, { clio: 2 }) })).toEqual([]);
    expect(others({ counts: null })).toEqual([]);
  });

  it("whatHeraHasNotSentAddsNothing", () => {
    expect(texts()).toEqual(["Live \u00B7 synced 4 s ago"]);
    expect(texts({ health: healthOf(), counts: null })).toEqual(["Live \u00B7 synced 4 s ago"]);
    const quiet = healthOf(scanner(40), hosts(["clio", true, null]), writes(true), notifier("ok"));
    expect(texts({ health: quiet, counts: countsOf(0) })).toEqual(["Live \u00B7 synced 4 s ago"]);
  });

  it("everySegmentAfterARefusalInTheOrderOfTheDesign", () => {
    const snapshot = healthOf(
      notifier("down", "2026-11-07T22:02:00.000Z"), writes(false), scanner(720),
      hosts(["clio", false, T0 - 7_200_000]));   // the keys' order in the JSON does not matter
    const all = segmentsOf({ connection: offlineSince(T0), refusal: "Not sent: hera refused (500)", health: snapshot, counts: countsOf(1) });
    expect(all.map((segment) => segment.text)).toEqual(["Not sent: hera refused (500)", "Answers paused on hera",
      "Scanner silent 12 min: the stream may be incomplete", "clio unreachable 2h",
      "Notifications down since 14:02", "1 to check"]);
    expect(freshnessText(all)).toBe("Not sent: hera refused (500) \u00B7 Answers paused on hera"
      + " \u00B7 Scanner silent 12 min: the stream may be incomplete \u00B7 clio unreachable 2h"
      + " \u00B7 Notifications down since 14:02 \u00B7 1 to check");
  });

  // F2 of the native plan: the device's standing alarms are the line's second
  // segment, right after the connection or hera's refusal, so that a line cut
  // short keeps them: `1 alarm`, `{n} alarms`, and nothing while none stands.
  it("theStandingAlarmsAreTheSecondSegment", () => {
    expect(texts({ alarms: 0 })).toEqual(["Live \u00B7 synced 4 s ago"]);
    expect(texts({ alarms: 1 })).toEqual(["Live \u00B7 synced 4 s ago", "1 alarm"]);
    expect(texts({ alarms: 3 })).toEqual(["Live \u00B7 synced 4 s ago", "3 alarms"]);
    const paused = healthOf(writes(false));
    expect(texts({ connection: offlineSince(null), refusal: "Not sent: hera refused (500)", alarms: 2, health: paused, counts: countsOf(1) }))
      .toEqual(["Not sent: hera refused (500)", "2 alarms", "Answers paused on hera", "1 to check"]);
    expect(L.standingAlarms(1)).toBe("1 alarm");
    expect(L.standingAlarms(2)).toBe("2 alarms");
    // W5's Review Focus 5: the segment counts the alarms that stand, on a page that has never heard hera as on any other.
    const off: Connection = { lastHeardMs: null, lastSyncedMs: null, refusalLine: null, clockOff: false, fault: null };
    const line = (alarms: number): string => freshnessText(freshnessSegments({ state: "backoff", connection: off, alarms, health: null, counts: null,
      updateReady: false, nowMs: T0, timeZone: LA }));
    expect([line(5), line(1), line(0)]).toEqual(["Offline \u00B7 5 alarms", "Offline \u00B7 1 alarm", "Offline"]);
  });

  it("theLineJoinsWithAMiddleDotBetweenSpaces", () => {
    expect(freshnessText(plain("a", "b", "c"))).toBe("a\u0020\u00B7\u0020b\u0020\u00B7\u0020c");
    expect(freshnessText(plain("Offline"))).toBe("Offline");
    expect(freshnessText([])).toBe("");
  });

  // The Swift's second line, on the day's reconciliation, is read as Health
  // draws it (W5, Task 11): the first row of its section `reconciliation`,
  // where the Swift calls `HealthLines.reconciliation`. Health's own line
  // over the same connection is the first line whole.
  it("theFixtureReadsAsTheDesignShowsIt", () => {
    const health = decodeHealth(BASIC.health), counts = decodeCounts(BASIC.counts);
    const line = freshnessText(segmentsOf({ health, counts }));
    expect(line).toBe("Live \u00B7 synced 4 s ago \u00B7 clio unreachable 1h");
    const [state, connection] = liveSince(T0 - 4_000);
    const shown = healthScreen({ state, connection, health, counts, alarms: [], acknowledged: [], updateReady: false, nowMs: T0, timeZone: LA });
    expect(shown.freshness).toBe(line);
    expect(shown.sections.find((section) => section.key === "reconciliation")?.rows[0]?.value)
      .toBe("Discord pages today: 142 \u00B7 in the app: 142 \u00B7 menus not read by the scanner: 1");
  });
});

describe("FreshnessAndBuildTests.swift", () => {
  // The Swift's line holds `Build expires in 2 days` before `1 to check`: a
  // web client has no build expiry (the port ledger).
  it("everySegmentInOrder", () => {
    const h = decodeHealth(parseJson('{"scanner": {"last_pass_at": null, "last_pass_ok": false, "silent_s": 720, "hosts_ok": [], "hosts_failed": ["clio"]}, '
      + '"hosts": [{"host": "clio", "reachable": false, "since": "2026-11-07T20:20:05.000Z", "open_items": 2, "blocking_items": 1}], '
      + '"writes": {"enabled": false, "kill_switch": true, "breaker": {"tripped": false, "since": null, "cause": null}, "paused": []}, '
      + '"notifier": {"state": "down", "since": "2026-11-07T22:02:00.000Z", "sent_today": 0, "limit": 500, "mode": "normal"}}'));
    const counts: Counts = { unread: 3, blocking: 1, rest: 2, badge: 1, check: 1, unreachable: { clio: 2 } };
    expect(texts({ connection: liveSince(T0 - 4_000), health: h, counts }))
      .toEqual(["Live \u00B7 synced 4 s ago", "Answers paused on hera", "Scanner silent 12 min: the stream may be incomplete",
        "clio unreachable 2h", "Notifications down since 14:02", "1 to check"]);
  });

  // The Swift's first line also says that a build with five days left adds no
  // segment: a web client has no build expiry (the port ledger). Each line is
  // held on the first segment and on the segments whole.
  it("offlineAndRefusal", () => {
    expect(connectionSegment("backoff", { ...c, lastSyncedMs: T0 - 3_600_000 }, T0, LA)).toBe("Offline \u00B7 last synced 13:20");
    expect(connectionSegment("backoff", { ...c, lastSyncedMs: null }, T0, LA)).toBe("Offline");
    expect(connectionSegment("backoff", { ...c, refusalLine: "Request refused: this device's clock is off by more than a minute." }, T0, LA))
      .toBe("Request refused: this device's clock is off by more than a minute.");
    expect(texts({ connection: offlineSince(T0 - 3_600_000) })).toEqual(["Offline \u00B7 last synced 13:20"]);
    expect(texts({ connection: offlineSince(null) })).toEqual(["Offline"]);
    expect(texts({ connection: offlineSince(T0), refusal: "Request refused: this device's clock is off by more than a minute." })[0])
      .toBe("Request refused: this device's clock is off by more than a minute.");
  });
});
