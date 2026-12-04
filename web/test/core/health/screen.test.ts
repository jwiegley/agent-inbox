// What Health draws of the snapshot (C10.1, C10.2, S12.10; the design,
// section 8): the freshness line whole, the time of hera's snapshot, the
// device's alarms that stand, and one section for each block the snapshot
// holds, in C10.1's order. A test in a block named for a Swift file is that
// file's test translated; the others are this client's own.
//
// Where the Swift calls `HealthLines.reconciliation`, the reconciliation's
// line is read here as Health draws it, the row `line` of the section
// `reconciliation`, and its nil is a snapshot without the block, which has no
// such section. A router copy is read by decodeHealth from C10.1's JSON, as
// the Swift's own helper decodes one, and its capabilities besides as
// Health's row `capabilities` shows them.
//
// The clock is T0, 2026-11-07T22:20:05.000Z: 14:20:05 on Saturday 7 November
// in Los Angeles. Every character outside ASCII is written as its escape: the
// middle dot is "\u00B7" and the dash of an absent value "\u2014".
import { describe, expect, it } from "vitest";
import { healthScreen, sessionTitle } from "../../../src/core/health/screen";
import type { HealthRow, HealthScreen, HealthSection } from "../../../src/core/health/screen";
import * as L from "../../../src/core/lines";
import type { Connection, SyncState } from "../../../src/core/net/sync";
import { chainBroken, chainRewound, newDevice, stranger } from "../../../src/core/security/alarms";
import type { DeviceAlarm } from "../../../src/core/security/alarms";
import { freshnessSegments, freshnessText } from "../../../src/core/stream/freshness";
import type { FleetSession } from "../../../src/core/wire/fleet";
import { decodeHealth } from "../../../src/core/wire/health";
import type { Health } from "../../../src/core/wire/health";
import { parseJson } from "../../../src/core/wire/json";
import type { Counts } from "../../../src/core/wire/sync";
import { T0 } from "../../support/keys";
import { fixture } from "../../support/node";
import { dev } from "../../support/security";
import { CONNECTION, HEALTH } from "../../support/session";

const LA = "America/Los_Angeles";

// What a case gives the function besides the snapshot; what it leaves out is
// a live connection heard at T0, no counts, no alarm standing or
// acknowledged, no update, the clock at T0 and Los Angeles.
interface Extra {
  state?: SyncState["name"]; connection?: Connection; counts?: Counts | null; alarms?: readonly DeviceAlarm[]; acknowledged?: readonly DeviceAlarm[];
  updateReady?: boolean; unreadable?: number; nowMs?: number; timeZone?: string;
}

function screen(health: Health | null, extra: Extra = {}): HealthScreen {
  return healthScreen({ state: "live", connection: CONNECTION, health, counts: null, alarms: [], acknowledged: [], updateReady: false, nowMs: T0, timeZone: LA, ...extra });
}

function section(s: HealthScreen, key: string): HealthSection {
  const found = s.sections.find((one) => one.key === key);
  if (found === undefined) throw new Error("no section " + key);
  return found;
}

function row(s: HealthScreen, sectionKey: string, key: string): HealthRow {
  const found = section(s, sectionKey).rows.find((one) => one.key === key);
  if (found === undefined) throw new Error("no row " + key + " in the section " + sectionKey);
  return found;
}

// The keys of a section's rows, in their order.
function rowKeys(s: HealthScreen, sectionKey: string): string[] {
  return section(s, sectionKey).rows.map((one) => one.key);
}

// A snapshot of the blocks given alone, each a `"key": value` fragment of C10.1's JSON.
function only(...blocks: string[]): Health {
  return decodeHealth(parseJson("{" + blocks.join(", ") + "}"));
}

// The health of the sample `name`, with the blocks of `over` in place of its own.
function sampleWith(name: string, over: { [block: string]: unknown } = {}): Health {
  const sample = JSON.parse(fixture(name)) as { health: { [block: string]: unknown } };
  return decodeHealth(parseJson(JSON.stringify({ ...sample.health, ...over })));
}

const withWrites = (writes: unknown): Health => sampleWith("stream-basic", { writes });
const withSources = (sources: unknown): Health => sampleWith("stream-basic", { sources });

// A reconciliation block of these numbers, on the day of T0.
function reconciliationOf(discordPages: number, appItems: number, missing: number, appOnly: number, missedMenus: number): string {
  return '"reconciliation": {"date": "2026-11-07", "discord_pages": ' + discordPages + ', "app_items": ' + appItems + ', "missing": ' + missing
    + ', "app_only": ' + appOnly + ', "missed_menus": ' + missedMenus + "}";
}

// A router copy with `capabilities`, the block's JSON, or without the key when null: the Swift tests' own copy.
function copyWith(capabilities: string | null): Health {
  return only('"router_copy": {"commit": null, "approved_at": null, "commits_since": 0, "files_changed": 0, "drift": false'
    + (capabilities === null ? "" : ', "capabilities": ' + capabilities) + "}");
}

// What Health's row shows of a copy's capabilities.
function capabilitiesShown(health: Health): string {
  return row(screen(health), "router", "capabilities").value;
}

const BREAKER_AT_REST = '"breaker": {"tripped": false, "since": null, "cause": null}';

describe("what Health draws of the snapshot (C10.1, S12.10; the design, section 8)", () => {
  // The plan's case on the sample stream-basic, whose snapshot holds every
  // block of C10.1. The Swift test of the freshness line on the same sample,
  // `theFixtureReadsAsTheDesignShowsIt`, stands once, in
  // test/core/stream/freshness.test.ts, with its line on the reconciliation.
  it("everyBlockOfTheFixtureReadsAsTheDesignShowsIt", () => {
    const s = screen(HEALTH);
    expect(s.sections.map((x) => x.key)).toEqual(["gateway", "scanner", "hosts", "sources", "writes", "router", "notifier", "executors", "reconciliation"]);
    expect(row(s, "hosts", "host:clio")).toEqual({ key: "host:clio", label: "clio", value: "unreachable since 13:02 \u00B7 2 open \u00B7 1 blocking", note: null });
    expect(row(s, "writes", "breaker")).toMatchObject({ value: "not tripped", note: null });
    expect([row(s, "router", "commit").value, row(s, "router", "approved").value, row(s, "notifier", "state").value]).toEqual(["5c7dd70", "12:00", "off"]);
    expect(s.asOf).toBe("as of 14:20:05");
    expect(row(s, "reconciliation", "line").value).toBe("Discord pages today: 142 \u00B7 in the app: 142 \u00B7 menus not read by the scanner: 1");
  });

  // Every section of the same sample, whole: its title and each row's key,
  // label, value and note. The sample's `builds` draw nothing: the builds are
  // not carried over (the design, section 8).
  it("eachSectionOfTheFixtureWhole", () => {
    const r = (key: string, label: string | null, value: string): HealthRow => ({ key, label, value, note: null });
    expect(screen(HEALTH).sections).toEqual([
      { key: "gateway", title: "Gateway", rows: [r("env", "Environment", "dev"), r("commit", "Commit", "9d1f3a5"), r("started", "Started", "07:00")] },
      { key: "scanner", title: "Scanner", rows: [r("last_pass", "Last pass", "14:19:25"), r("ok", "Last pass succeeded", "Yes"), r("silent", "Silent for", "40 s"),
        r("reached", "Hosts reached", "hera, andoria-08"), r("failed", "Hosts failed", "clio")] },
      { key: "hosts", title: "Hosts", rows: [r("host:clio", "clio", "unreachable since 13:02 \u00B7 2 open \u00B7 1 blocking")] },
      { key: "sources", title: "Sources", rows: [r("source:catalog", "catalog", "ok"), r("source:discussion_store", "discussion_store", "ok"),
        r("source:router_store", "router_store", "ok"), r("source:state_json", "state_json", "ok"), r("source:stewards", "stewards", "ok")] },
      { key: "writes", title: "Writes", rows: [r("enabled", "Enabled", "Yes"), r("kill", "Kill switch", "Off"), r("breaker", "Breaker", "not tripped")] },
      { key: "router", title: "Router copy", rows: [r("commit", "Commit", "5c7dd70"), r("approved", "Approved", "12:00"), r("commits", "Commits since", "1"),
        r("files", "Files changed", "0"), r("drift", "Drift", "No"), r("capabilities", "Capabilities", "\u2014")] },
      { key: "notifier", title: "Notifier", rows: [r("state", "Home Assistant", "off"), r("sent", "Sent today", "0"), r("limit", "Limit", "500"),
        r("mode", "Mode", "normal")] },
      { key: "executors", title: "Executors", rows: [r("executor:conductor", "conductor", "0"), r("executor:discussion", "discussion", "0"),
        r("executor:router", "router", "0")] },
      { key: "reconciliation", title: "Reconciliation", rows: [
        r("line", null, "Discord pages today: 142 \u00B7 in the app: 142 \u00B7 menus not read by the scanner: 1"), r("date", "Date", "2026-11-07"),
        r("missing", "Missing", "0"), r("app_only", "Only in the app", "0")] },
    ]);
  });

  it("aTrippedBreakerSaysWhereItIsReset", () => {
    const s = screen(withWrites({ enabled: true, kill_switch: false, breaker: { tripped: true, since: "2026-11-07T22:02:00.000Z", cause: "30 a minute" }, paused: [] }));
    expect(row(s, "writes", "breaker")).toEqual({ key: "breaker", label: "Breaker", value: "tripped since 14:02: 30 a minute",
      note: "Reset it at hera's terminal: agent-inbox breaker reset" });
    // A breaker hera gives no time and no cause for is still tripped, and still says where.
    const bare = screen(withWrites({ enabled: true, kill_switch: false, breaker: { tripped: true, since: null, cause: null }, paused: [] }));
    expect(row(bare, "writes", "breaker")).toMatchObject({ value: "tripped", note: L.breakerResetAtTerminal });
  });

  it("theKillSwitchReadsOnAndEachPausedPathFollowsTheBreaker", () => {
    const s = screen(only('"writes": {"enabled": false, "kill_switch": true, ' + BREAKER_AT_REST + ', "paused": ['
      + '{"path": "router", "cause": "router_drift", "since": "2026-11-07T22:02:00.000Z"}, {"path": "conductor", "cause": null, "since": null}]}'));
    expect(section(s, "writes").rows).toEqual([
      { key: "enabled", label: "Enabled", value: "No", note: null },
      { key: "kill", label: "Kill switch", value: "On", note: null },
      { key: "breaker", label: "Breaker", value: "not tripped", note: null },
      { key: "paused:router", label: "router", value: "paused since 14:02: router_drift", note: null },
      { key: "paused:conductor", label: "conductor", value: "paused", note: null },
    ]);
  });

  it("anUnreadableFleetSourceReadsItsLineBesideIt", () => {      // C10.2's last paragraph
    const s = screen(withSources({ channels: "unreadable", mail_doctor: "ok", session_output: "unreadable", router_store: "locked" }));
    expect(row(s, "sources", "source:channels").note).toBe("Topics unreadable: agent-mail channels failed");
    expect(row(s, "sources", "source:router_store")).toMatchObject({ value: "locked", note: null });
    // Whole, in the order of the keys: a reader that reads `ok` has no line, and a source that is no reader has none whatever it reads.
    expect(section(s, "sources").rows).toEqual([
      { key: "source:channels", label: "channels", value: "unreadable", note: "Topics unreadable: agent-mail channels failed" },
      { key: "source:mail_doctor", label: "mail_doctor", value: "ok", note: null },
      { key: "source:router_store", label: "router_store", value: "locked", note: null },
      { key: "source:session_output", label: "session_output", value: "unreadable", note: "Last responses unreadable: agent-deck session output failed" },
    ]);
    const other = screen(withSources({ mail_doctor: "unreadable", catalog: "unreadable", channels: "stale" }));
    expect(section(other, "sources").rows.map((one) => [one.key, one.note])).toEqual([["source:catalog", null], ["source:channels", null],
      ["source:mail_doctor", "Mail pause unknown: agent-mail doctor failed"]]);
  });

  it("theAlarmsComeFirstAndTheLineCountsThem", () => {
    const s = screen(null, { alarms: [chainBroken(7, "2026-11-07T22:02:00.000Z")], state: "backoff" });
    expect(s.alarms).toEqual([{ id: "chain:7", text: "The audit chain broke at record 7.", since: "since 14:02", act: "acknowledge" }]);
    expect(s.freshness).toMatch(/\u00B7 1 alarm$/); expect(s.sections).toEqual([]);
    expect(s.freshness).toBe("Offline \u00B7 last synced 14:20 \u00B7 1 alarm");
    expect(s.asOf).toBeNull();
  });

  // The alarms are those handed in, in the order handed in, each with the
  // line it was raised with; one raised on another day carries its date.
  it("theAlarmsKeepTheirOrderAndEachSaysSinceWhen", () => {
    const alarms = [stranger("aaaaaaaa-3c1d-4b8e-9a77-5d2c8e1f6b10", "Safari on hera", "2026-11-07T22:19:59.000Z"), chainRewound(906, "2026-11-06T22:02:00.000Z"),
      chainBroken(7, "2026-11-07T08:00:00.000Z")];
    const s = screen(HEALTH, { alarms });
    expect(s.alarms).toEqual([
      { id: "stranger:aaaaaaaa-3c1d-4b8e-9a77-5d2c8e1f6b10", text: "An action was recorded in your Safari on hera's name that it did not take.", since: "since 14:19",
        act: "acknowledge" },
      { id: "rewind:906", text: "The audit ends before this device's checkpoint at record 906. Pair this browser again.", since: "since 6 Nov 14:02", act: "pair" },
      { id: "chain:7", text: "The audit chain broke at record 7.", since: "since 00:00", act: "acknowledge" },
    ]);
    expect(s.freshness).toBe("Live \u00B7 synced 0 s ago \u00B7 3 alarms \u00B7 clio unreachable 1h");
    expect(screen(HEALTH).alarms).toEqual([]);
  });

  // What the control of an alarm does is its kind's (J51): a rewound audit's
  // alarm takes no acknowledgement and offers the way to a new pairing, and
  // every other alarm its Acknowledge. The line is the one the alarm was
  // raised with and kept, the instruction with it.
  it("aRewoundAuditsAlarmOffersPairingAndEveryOtherAcknowledge", () => {
    const at = "2026-11-07T22:02:00.000Z";
    const alarms = [chainBroken(7, at), chainRewound(906, at), stranger("aaaaaaaa-3c1d-4b8e-9a77-5d2c8e1f6b10", "Safari on hera", at), newDevice(dev("bbbbbbbbbbbb"), at, T0, LA)];
    const s = screen(HEALTH, { alarms });
    expect(s.alarms.map((alarm) => alarm.act)).toEqual(["acknowledge", "pair", "acknowledge", "acknowledge"]);
    expect(s.alarms[1]!.text).toBe("The audit ends before this device's checkpoint at record 906. Pair this browser again.");
    // The kept line, whatever the lines compose now: an alarm's text is written once, when it is raised.
    expect(screen(HEALTH, { alarms: [{ ...chainRewound(906, at), text: "kept" }] }).alarms).toEqual([{ id: "rewind:906", text: "kept", since: "since 14:02", act: "pair" }]);
  });

  // Health lists the alarms John acknowledged in the last 30 days, under
  // those that stand (J50; W7's Task 47): each is the line the alarm was
  // raised with and kept, over the time of its acknowledgement, in the order
  // handed in, which is the store's, the latest first.
  it("theAcknowledgedAlarmsAreListedInTheirOrderEachWithTheTimeOfItsAcknowledgement", () => {
    const raised = "2026-11-01T08:00:00.000Z";
    const acknowledged: DeviceAlarm[] = [
      { ...chainBroken(7, raised, "ab".repeat(32)), acknowledged_at: "2026-11-07T22:19:59.000Z" },
      { ...stranger("aaaaaaaa-3c1d-4b8e-9a77-5d2c8e1f6b10", "Safari on hera", raised), acknowledged_at: "2026-11-06T22:19:59.000Z" },
    ];
    const s = screen(HEALTH, { acknowledged, nowMs: Date.parse("2026-11-07T22:20:05.000Z") });
    // Today's reads as its time alone, and another day's carries its day and month, as `dated` gives them.
    expect(s.acknowledged).toEqual([
      { id: "chain:7", text: "The audit chain broke at record 7.", at: "14:19" },
      { id: "stranger:aaaaaaaa-3c1d-4b8e-9a77-5d2c8e1f6b10", text: "An action was recorded in your Safari on hera's name that it did not take.", at: "6 Nov 14:19" },
    ]);
    expect(s.acknowledged.map((one) => one.at)).toEqual([L.dated(Date.parse("2026-11-07T22:19:59.000Z"), T0, LA, false), L.dated(Date.parse("2026-11-06T22:19:59.000Z"), T0, LA, false)]);
    // The kept line, whatever the lines compose now; a time that cannot be read, and none, read as the dash of an absent value, and the row still shows.
    expect(screen(null, { acknowledged: [{ ...chainBroken(8, raised), text: "kept", acknowledged_at: "then" }, chainBroken(9, raised)] }).acknowledged)
      .toEqual([{ id: "chain:8", text: "kept", at: "\u2014" }, { id: "chain:9", text: "The audit chain broke at record 9.", at: "\u2014" }]);
    // With none handed there is none, and the alarms that stand are not among them.
    expect([screen(HEALTH).acknowledged, screen(HEALTH, { alarms: [chainBroken(7, raised)] }).acknowledged]).toEqual([[], []]);
  });

  it("theLineCountsTheAlarmsThatStandAndNoAcknowledgedOne", () => {
    const at = "2026-11-07T22:02:00.000Z";
    const acknowledged: DeviceAlarm[] = [{ ...chainBroken(7, at), acknowledged_at: at }, { ...chainBroken(8, at), acknowledged_at: at }];
    const none = screen(HEALTH, { acknowledged });
    expect([none.freshness, none.alarms]).toEqual(["Live \u00B7 synced 0 s ago \u00B7 clio unreachable 1h", []]);
    const one = screen(HEALTH, { alarms: [chainBroken(9, at)], acknowledged });
    expect([one.freshness, one.alarms.map((alarm) => alarm.id), one.acknowledged.map((alarm) => alarm.id)])
      .toEqual(["Live \u00B7 synced 0 s ago \u00B7 1 alarm \u00B7 clio unreachable 1h", ["chain:9"], ["chain:7", "chain:8"]]);
  });

  it("thePushCarrierAndTheProxyShowOnlyWhereHeraSendsThem", () => {
    const notifier = { state: "ok", since: null, sent_today: 3, limit: 500, mode: "normal", device: "iPhone" };
    const s = screen(sampleWith("stream-basic", { notifier: { ...notifier, push: { state: "ok", devices: 1 } }, proxy: "no_forwarded_address" }));
    expect(row(s, "notifier", "push")).toEqual({ key: "push", label: "Web push", value: "ok \u00B7 1 browser", note: null });
    expect(row(s, "gateway", "proxy")).toEqual({ key: "proxy", label: "Proxy", value: "no_forwarded_address", note: null });
    expect(rowKeys(s, "gateway")).toEqual(["env", "commit", "started", "proxy"]);
    expect(rowKeys(s, "notifier")).toEqual(["state", "sent", "limit", "mode", "push"]);
    // Without them, neither row: the sample is of a gateway that sends neither.
    const without = screen(HEALTH);
    expect(rowKeys(without, "gateway")).toEqual(["env", "commit", "started"]);
    expect(rowKeys(without, "notifier")).toEqual(["state", "sent", "limit", "mode"]);
    // The merged gateway always sends the carrier: one that is off, with no browser, shows as that.
    const off = screen(sampleWith("stream-basic", { notifier: { ...notifier, state: "off", device: null, push: { state: "off", devices: 0 } }, proxy: "ok" }));
    expect([row(off, "notifier", "push").value, row(off, "gateway", "proxy").value]).toEqual(["off \u00B7 0 browsers", "ok"]);
  });

  it("theNotifiersStateIsHomeAssistantsWithItsTime", () => {
    const s = screen(only('"notifier": {"state": "down", "since": "2026-11-07T22:02:00.000Z", "sent_today": 312, "limit": 500, "mode": "summaries"}'));
    expect(section(s, "notifier").rows).toEqual([
      { key: "state", label: "Home Assistant", value: "down since 14:02", note: null },
      { key: "sent", label: "Sent today", value: "312", note: null },
      { key: "limit", label: "Limit", value: "500", note: null },
      { key: "mode", label: "Mode", value: "summaries", note: null },
    ]);
  });

  it("aBlockTheSnapshotLacksLeavesItsSectionOut", () => {
    const empty = screen(only());
    expect([empty.sections, empty.asOf, empty.alarms]).toEqual([[], null, []]);
    const blocks: [string, string][] = [
      ["gateway", '"gateway": {"env": "prod", "commit": null, "started_at": null}'],
      ["scanner", '"scanner": {"last_pass_at": null, "last_pass_ok": null, "silent_s": null, "hosts_ok": [], "hosts_failed": []}'],
      ["hosts", '"hosts": [{"host": "hera", "reachable": true, "since": "2026-11-07T15:00:00.000Z", "open_items": 3, "blocking_items": 1}]'],
      ["sources", '"sources": {"catalog": "ok"}'],
      ["writes", '"writes": {"enabled": true, "kill_switch": false, ' + BREAKER_AT_REST + ', "paused": []}'],
      ["router", '"router_copy": {"commit": null, "approved_at": null, "commits_since": 0, "files_changed": 0, "drift": false}'],
      ["notifier", '"notifier": {"state": "off", "since": null, "sent_today": 0, "limit": 500, "mode": "normal"}'],
      ["executors", '"executors": {"router": 2}'],
      ["reconciliation", reconciliationOf(1, 2, 3, 4, 5)],
    ];
    for (const [key, block] of blocks) expect(screen(only(block)).sections.map((one) => one.key), key).toEqual([key]);
    // A block that names nothing has no section: no host, no source, no path.
    expect(screen(only('"hosts": []', '"sources": {}', '"executors": {}')).sections).toEqual([]);
    // A gateway before its start is read and a scanner before any host: the rows that are not lists stand, each with the dash.
    expect(section(screen(only(blocks[0]?.[1] ?? "")), "gateway").rows.map((one) => [one.key, one.value]))
      .toEqual([["env", "prod"], ["commit", "\u2014"], ["started", "\u2014"]]);
    expect(rowKeys(screen(only(blocks[1]?.[1] ?? "")), "scanner")).toEqual(["last_pass", "ok", "silent"]);
    // A reachable host names no time, whatever the snapshot gives.
    expect(row(screen(only(blocks[2]?.[1] ?? "")), "hosts", "host:hera").value).toBe("reachable \u00B7 3 open \u00B7 1 blocking");
    expect(section(screen(only(blocks[7]?.[1] ?? "")), "executors").rows).toEqual([{ key: "executor:router", label: "router", value: "2", note: null }]);
  });

  // `dated` (the ruling F24): each time of a row and of an alarm carries its
  // day and month when it is not of the local day of the clock.
  it("aTimeOfAnotherDayCarriesItsDate", () => {
    const s = screen(only(
      '"gateway": {"env": "prod", "commit": null, "started_at": "2026-11-06T15:00:00.000Z"}',
      '"scanner": {"last_pass_at": "2026-11-06T22:19:25.000Z", "last_pass_ok": false, "silent_s": 86440, "hosts_ok": [], "hosts_failed": []}',
      '"hosts": [{"host": "clio", "reachable": false, "since": "2026-11-06T21:02:00.000Z", "open_items": 0, "blocking_items": 0}]',
      '"writes": {"enabled": false, "kill_switch": false, "breaker": {"tripped": true, "since": "2026-11-06T22:02:00.000Z", "cause": "typed_rate"}, '
        + '"paused": [{"path": "router", "cause": "router_drift", "since": "2026-11-05T22:02:00.000Z"}]}',
      '"router_copy": {"commit": null, "approved_at": "2026-10-31T19:00:00.000Z", "commits_since": 0, "files_changed": 0, "drift": true}',
      '"notifier": {"state": "down", "since": "2026-11-06T22:02:00.000Z", "sent_today": 0, "limit": 500, "mode": "normal"}'));
    expect([row(s, "gateway", "started").value, row(s, "scanner", "last_pass").value, row(s, "hosts", "host:clio").value, row(s, "writes", "breaker").value,
      row(s, "writes", "paused:router").value, row(s, "router", "approved").value, row(s, "notifier", "state").value])
      .toEqual(["6 Nov 07:00", "6 Nov 14:19:25", "unreachable since 6 Nov 13:02 \u00B7 0 open \u00B7 0 blocking", "tripped since 6 Nov 14:02: typed_rate",
        "paused since 5 Nov 14:02: router_drift", "31 Oct 12:00", "down since 6 Nov 14:02"]);
    expect([row(s, "scanner", "ok").value, row(s, "scanner", "silent").value, row(s, "router", "drift").value]).toEqual(["No", "86440 s", "Yes"]);
    // The days are the zone's own: 15:00Z on the 7th is the 8th in Tokyo, as T0 is, and the time alone stands.
    const tokyo = screen(HEALTH, { timeZone: "Asia/Tokyo" });
    expect([row(tokyo, "gateway", "started").value, row(tokyo, "router", "approved").value, tokyo.asOf]).toEqual(["00:00", "05:00", "as of 07:20:05"]);
    const utc = screen(HEALTH, { timeZone: "UTC", nowMs: T0 + 2 * 3_600_000 });
    expect([row(utc, "gateway", "started").value, row(utc, "scanner", "last_pass").value, utc.asOf]).toEqual(["7 Nov 15:00", "7 Nov 22:19:25", "as of 22:20:05"]);
  });

  // The line is every segment, whole, as the frame's own line composes them
  // (C10.2), the alarms counted and the update named.
  it("theLineIsEverySegmentWhole", () => {
    const health = only('"scanner": {"last_pass_at": null, "last_pass_ok": false, "silent_s": 720, "hosts_ok": [], "hosts_failed": ["clio"]}',
      '"hosts": [{"host": "clio", "reachable": false, "since": "2026-11-07T20:20:05.000Z", "open_items": 2, "blocking_items": 1}]',
      '"writes": {"enabled": false, "kill_switch": true, ' + BREAKER_AT_REST + ', "paused": []}',
      '"notifier": {"state": "down", "since": "2026-11-07T22:02:00.000Z", "sent_today": 0, "limit": 500, "mode": "normal"}');
    const counts: Counts = { unread: 3, blocking: 1, rest: 2, badge: 1, check: 1, unreachable: { clio: 2 } };
    const connection: Connection = { ...CONNECTION, lastHeardMs: T0 - 4_000 };
    const alarms = [chainBroken(7, "2026-11-07T22:02:00.000Z"), chainBroken(9, "2026-11-07T22:03:00.000Z")];
    const s = screen(health, { connection, counts, alarms, updateReady: true });
    expect(s.freshness).toBe("Live \u00B7 synced 4 s ago \u00B7 2 alarms \u00B7 Answers paused on hera \u00B7 Scanner silent 12 min: the stream may be incomplete"
      + " \u00B7 clio unreachable 2h \u00B7 Notifications down since 14:02 \u00B7 Update ready \u00B7 1 to check");
    expect(s.freshness).toBe(freshnessText(freshnessSegments({ state: "live", connection, alarms: 2, health, counts, updateReady: true, nowMs: T0, timeZone: LA })));
    expect(s.updateReady).toBe(true);
    const quiet = screen(health, { connection, counts });
    expect([quiet.updateReady, quiet.freshness.includes("Update ready"), quiet.freshness.includes("alarm")]).toEqual([false, false, false]);
    // Hera's refusal stands first, as in the frame's line, and the clock of the line is the one handed in.
    expect(screen(null, { connection: { ...CONNECTION, refusalLine: "Too many requests: wait 3 s." } }).freshness).toBe("Too many requests: wait 3 s.");
    expect(screen(null, { connection, nowMs: T0 + 6_000 }).freshness).toBe("Live \u00B7 synced 10 s ago");
  });

  // Chunk A's parked concern, built by the fix wave's Task 55: the sync's count of what it could not read was kept and
  // had its words, and no screen drew it. Health says it beside its line, in the History's own words for its pages'
  // count (`itemsCouldNotBeRead`; Lines.swift), while the count is above 0. The line itself is C10.2's, which lists no
  // such segment, and stays as the frame composes it.
  it("theItemsASyncCouldNotReadAreSaidInTheHistorysWords", () => {
    const line = screen(HEALTH).freshness;
    expect([screen(HEALTH).unreadable, screen(HEALTH, { unreadable: 0 }).unreadable]).toEqual([null, null]);
    expect([1, 2, 40].map((count) => screen(HEALTH, { unreadable: count }).unreadable)).toEqual(["1 item could not be read", "2 items could not be read", "40 items could not be read"]);
    expect(screen(HEALTH, { unreadable: 3 }).freshness).toBe(line);
    // With no snapshot, and while hera is not heard, the count is said all the same: it is the device's own.
    expect([screen(null, { unreadable: 1 }).unreadable, screen(HEALTH, { state: "backoff", unreadable: 1 }).unreadable]).toEqual(["1 item could not be read", "1 item could not be read"]);
  });

  it("asOfIsTheSnapshotsOwnTimeWithItsSeconds", () => {
    expect(screen(only('"at": "2026-11-07T22:19:58.000Z"')).asOf).toBe("as of 14:19:58");
    expect(screen(only('"at": "2026-11-07T22:19:58.000Z"'), { timeZone: "UTC" }).asOf).toBe("as of 22:19:58");
    expect([screen(only('"at": null')).asOf, screen(only()).asOf, screen(null).asOf]).toEqual([null, null, null]);
    // C11.10's `as of {time_s}`: the time alone, also of a snapshot kept from another day.
    expect(screen(only('"at": "2026-11-07T22:19:58.000Z"'), { nowMs: T0 + 86_400_000 }).asOf).toBe("as of 14:19:58");
  });

  // An alarm's time is the device's own, written when it was raised; one that
  // names no moment reads as a time not given, and the alarm still shows.
  it("anAlarmWhoseTimeCannotBeReadStillShows", () => {
    const s = screen(null, { alarms: [chainBroken(7, "yesterday")] });
    expect(s.alarms).toEqual([{ id: "chain:7", text: "The audit chain broke at record 7.", since: L.since(L.noValue), act: "acknowledge" }]);
  });

  // A function of its argument and nothing else: what it is given stays as it
  // was, and the same argument reads the same.
  it("nothingItIsGivenIsChangedAndTheSameArgumentReadsTheSame", () => {
    const health = sampleWith("stream-basic"), alarms = [chainBroken(7, "2026-11-07T22:02:00.000Z")];
    const before = JSON.stringify([health, alarms, CONNECTION]);
    const first = screen(health, { alarms }), second = screen(health, { alarms });
    expect(JSON.stringify([health, alarms, CONNECTION])).toBe(before);
    expect(second).toEqual(first);
    expect(Object.keys(first).sort()).toEqual(["acknowledged", "alarms", "asOf", "freshness", "sections", "unreadable", "updateReady"]);
  });
});

describe("FreshnessAndBuildContractTests.swift", () => {
  // The plan's lines, on the sample health-nulls as Health draws it, and then
  // the Swift's own, on the members that give the dash.
  it("theHealthViewsNullFieldsReadAsADash", () => {
    const s = screen(sampleWith("health-nulls"));
    expect([row(s, "gateway", "commit").value, row(s, "scanner", "last_pass").value, row(s, "scanner", "ok").value, row(s, "scanner", "silent").value,
      row(s, "router", "commit").value, row(s, "router", "approved").value, row(s, "router", "capabilities").value]).toEqual(Array(7).fill("\u2014"));
    expect(L.noValue).toBe("\u2014");
    expect([L.shortCommit(null), L.shortCommit("2f9b1d6aa")]).toEqual(["\u2014", "2f9b1d6"]);
    expect([L.seconds(null), L.seconds(40)]).toEqual(["\u2014", "40 s"]);
    expect([L.yesOrNo(null), L.yesOrNo(true), L.yesOrNo(false)]).toEqual(["\u2014", "Yes", "No"]);
  });

  it("reconciliationShowsTheThreeNumbersEachInItsSlot", () => {
    expect(screen(only()).sections.some((one) => one.key === "reconciliation")).toBe(false);
    const r = screen(only(reconciliationOf(142, 140, 2, 1, 7)));
    expect(row(r, "reconciliation", "line")).toEqual({ key: "line", label: null,
      value: "Discord pages today: 142 \u00B7 in the app: 140 \u00B7 menus not read by the scanner: 7", note: null });
    const zero = screen(only(reconciliationOf(0, 0, 0, 0, 0)));
    expect(row(zero, "reconciliation", "line").value).toBe("Discord pages today: 0 \u00B7 in the app: 0 \u00B7 menus not read by the scanner: 0");
    // What else the block counts, each in its own row: the numbers the line leaves out.
    expect(section(r, "reconciliation").rows.slice(1).map((one) => [one.key, one.label, one.value]))
      .toEqual([["date", "Date", "2026-11-07"], ["missing", "Missing", "2"], ["app_only", "Only in the app", "1"]]);
  });
});

describe("FreshnessAndBuildTests.swift", () => {
  it("reconciliation", () => {
    const s = screen(only('"reconciliation": {"date": "2026-11-07", "discord_pages": 142, "app_items": 142, "missing": 0, "app_only": 0, "missed_menus": 1}'));
    expect(row(s, "reconciliation", "line").value).toBe("Discord pages today: 142 \u00B7 in the app: 142 \u00B7 menus not read by the scanner: 1");
  });
});

describe("HandoverWireContractTests.swift", () => {
  // The Swift's `Lines.handover` is no member here: the word is held by the
  // line that carries it. Its three copies built as values are read here from
  // the JSON that names the same capabilities.
  it("theCopysSixthMarkerReadsFalseWhenAbsentAndIsNamedLast", () => {
    const six = copyWith('{"r1":true,"r2":true,"r6":true,"r8":true,"no_then_chat":true,"handover":true}');   // C10.1's example
    expect(six.router_copy?.capabilities).toEqual({ r1: true, r2: true, r6: true, r8: true, no_then_chat: true, handover: true });
    expect(capabilitiesShown(six)).toBe("R1 R2 R6 R8 Handover");
    const five = copyWith('{"r1":true,"r2":true,"r6":true,"r8":true,"no_then_chat":true}');
    expect(five.router_copy?.capabilities?.handover).toBe(false);
    expect(capabilitiesShown(five)).toBe("R1 R2 R6 R8");
    const seven = copyWith('{"r1":true,"r2":true,"r6":true,"r8":true,"no_then_chat":true,"handover":true,"r9":true}');
    expect(seven.router_copy?.capabilities).toEqual(six.router_copy?.capabilities);   // a key this client does not know is read past
    expect(capabilitiesShown(copyWith('{"r1":true,"r2":true,"r6":true,"r8":true,"handover":true}'))).toBe("R1 R2 R6 R8 (answers only) Handover");
    expect(capabilitiesShown(copyWith('{"r1":false,"r2":false,"r6":false,"r8":false,"handover":true}'))).toBe("Handover");
    expect(capabilitiesShown(copyWith('{"r1":false,"r2":false,"r6":false,"r8":false}'))).toBe(L.noValue);
  });
});

describe("DialogWireContractTests.swift", () => {
  it("routerCapabilitiesDecodeAndAreAbsentAsNil", () => {
    const copy = copyWith('{"r1":true,"r2":true,"r6":false,"r8":true}');
    expect(copy.router_copy?.capabilities).toEqual({ r1: true, r2: true, r6: false, r8: true, no_then_chat: false, handover: false });
    expect(copy.router_copy?.capabilities?.no_then_chat).toBe(false);                 // a four-key copy fails closed
    expect(capabilitiesShown(copy)).toBe("R1 R2 R8 (answers only)");
    const five = copyWith('{"r1":true,"r2":true,"r6":true,"r8":true,"no_then_chat":true}');
    expect(five.router_copy?.capabilities).toEqual({ r1: true, r2: true, r6: true, r8: true, no_then_chat: true, handover: false });
    expect(capabilitiesShown(five)).toBe("R1 R2 R6 R8");
    const old = copyWith(null);
    expect(old.router_copy).not.toBeNull();
    expect(old.router_copy?.capabilities).toBeNull();
    expect(capabilitiesShown(old)).toBe("\u2014");
  });
});

// C10.1 `unread_sessions` (the lead's brief of 2026-12-04): the sessions whose own questions hera cannot read now. Health
// alone says it, in one block, the last, and only while the list names one: each session by its title where the
// page's copy of the fleet knows its id, else by the id, with its host, why in plain words and since when.
describe("the sessions whose questions hera cannot read", () => {
  const UNREAD = '"unread_sessions": [{"session_id": "1f2a3b4c-1793950000", "host": "clio", "cause": "host_unread", "since": "2026-11-07T21:02:00.000Z"}, '
    + '{"session_id": "9b8a7c6d-1794005000", "host": "hera", "cause": "no_record", "since": "2026-11-06T22:02:00.000Z"}, '
    + '{"session_id": "0a1b2c3d-1794000000", "host": "hera", "cause": "unreadable", "since": "2026-11-07T22:19:00.000Z"}, '
    + '{"session_id": "5e6f7a8b-1794010000", "host": "andoria-08", "cause": "a-cause-of-later", "since": null}]';
  const health = (...blocks: string[]): Health => decodeHealth(parseJson("{" + ['"at": "2026-11-07T22:20:05.000Z"', ...blocks].join(", ") + "}"));
  const titles: Record<string, string> = { "1f2a3b4c-1793950000": "mail-dev", "0a1b2c3d-1794000000": "ares-pipeline" };
  const titleOf = (id: string): string | null => titles[id] ?? null;
  const shown = (h: Health): HealthScreen =>
    healthScreen({ state: "live", connection: CONNECTION, health: h, counts: null, alarms: [], acknowledged: [], updateReady: false, nowMs: T0, timeZone: LA, titleOf });

  it("standLastEachUnderItsTitleOrItsIdWithItsHostWhyAndSinceWhen", () => {
    // After the sources in the snapshot, and the last section on the screen: its coming moves no section, and so no `Review router`.
    const s = shown(health('"sources": {"catalog": "ok"}', UNREAD, '"executors": {"router": 2}'));
    expect(s.sections.map((one) => one.key)).toEqual(["sources", "executors", "unread_sessions"]);
    const block = section(s, "unread_sessions");
    expect(block.title).toBe("Sessions whose questions hera cannot read");
    expect(block.rows).toEqual([
      { key: "unread:clio:1f2a3b4c-1793950000", label: "mail-dev", value: "clio \u00B7 its host did not answer: look at its terminal \u00B7 since 13:02", note: null },
      // One the fleet does not list is named by its id; a time of another day carries its day and month, as every time of Health.
      { key: "unread:hera:9b8a7c6d-1794005000", label: "9b8a7c6d-1794005000", value: "hera \u00B7 hera finds no record of its conversation: look at its terminal \u00B7 since 6 Nov 14:02", note: null },
      { key: "unread:hera:0a1b2c3d-1794000000", label: "ares-pipeline", value: "hera \u00B7 its record could not be read: look at its terminal \u00B7 since 14:19", note: null },
      // A cause this build does not know reads as unreadable, and a `since` hera does not give is left out.
      { key: "unread:andoria-08:5e6f7a8b-1794010000", label: "5e6f7a8b-1794010000", value: "andoria-08 \u00B7 its record could not be read: look at its terminal", note: null },
    ]);
    // With no copy of the fleet on the page, every session is named by its id.
    expect(section(screen(health(UNREAD)), "unread_sessions").rows.map((one) => one.label))
      .toEqual(["1f2a3b4c-1793950000", "9b8a7c6d-1794005000", "0a1b2c3d-1794000000", "5e6f7a8b-1794010000"]);
  });

  it("drawNoBlockWhileTheListIsEmptyOrTheGatewaySendsNone", () => {
    expect(shown(health('"sources": {"catalog": "ok"}', '"unread_sessions": []')).sections.map((one) => one.key)).toEqual(["sources"]);
    expect(shown(health('"sources": {"catalog": "ok"}')).sections.map((one) => one.key)).toEqual(["sources"]);
    expect(shown(health('"unread_sessions": "none"')).sections).toEqual([]);
    // Nothing else of Health reads the list: the line, its alarms and the counts are what they are without it.
    const withIt = shown(health('"sources": {"catalog": "ok"}', UNREAD)), without = shown(health('"sources": {"catalog": "ok"}'));
    expect([withIt.freshness, withIt.alarms, withIt.unreadable, withIt.asOf]).toEqual([without.freshness, without.alarms, without.unreadable, without.asOf]);
  });

  it("nameASessionByItsTitleAsTheFleetsRowHasIt", () => {
    expect(sessionTitle({ title: "mail-dev" })).toBe("mail-dev");
    // A Positron session's title is drawn whole, as the Fleet's own row draws it (C1.6): the screen is a view of the fleet while it names sessions.
    const positron: Pick<FleetSession, "title" | "positron"> = { title: "pos-train", positron: true };
    expect(sessionTitle(positron)).toBe("pos-train");
    // One with no title, and one the fleet does not list, is named by its id.
    expect([sessionTitle({ title: null }), sessionTitle({ title: "" }), sessionTitle(null)]).toEqual([null, null, null]);
  });

  // C8.23's fourth cause, of a session whose record hera DID read: a goal draft waits there and its dialog cannot be read on the session's screen,
  // so no item is made of it. Its row is one of the block's, in hera's order, under its title as any other.
  it("sayOfAGoalDraftWhoseDialogCannotBeReadThatItIsAnsweredAtTheTerminal", () => {
    const one = '"unread_sessions": [{"session_id": "0a1b2c3d-1794000000", "host": "hera", "cause": "dialog_unread", "since": "2026-11-07T22:19:00.000Z"}, '
      + '{"session_id": "1f2a3b4c-1793950000", "host": "clio", "cause": "unreadable", "since": "2026-11-07T22:19:30.000Z"}]';
    expect(section(shown(health(one)), "unread_sessions").rows).toEqual([
      { key: "unread:hera:0a1b2c3d-1794000000", label: "ares-pipeline", value: "hera \u00B7 its goal draft's dialog could not be read: answer at the terminal \u00B7 since 14:19",
        note: null },
      { key: "unread:clio:1f2a3b4c-1793950000", label: "mail-dev", value: "clio \u00B7 its record could not be read: look at its terminal \u00B7 since 14:19", note: null },
    ]);
  });

  it("sayEachCauseInPlainWords", () => {
    expect([L.unreadCause("no_record"), L.unreadCause("host_unread"), L.unreadCause("unreadable"), L.unreadCause("later"), L.unreadCause("")]).toEqual([
      "hera finds no record of its conversation: look at its terminal", "its host did not answer: look at its terminal", "its record could not be read: look at its terminal", "its record could not be read: look at its terminal", "its record could not be read: look at its terminal"]);
    // A goal draft whose dialog hera cannot read on the session's screen (C8.23): its record WAS read, so the line does not say that it was not, and
    // says where the draft is answered, since no item is made of it.
    expect(L.unreadCause("dialog_unread")).toBe("its goal draft's dialog could not be read: answer at the terminal");
    expect([L.unreadSession("hera", "dialog_unread", "14:02"), L.unreadSession("hera", "dialog_unread", null)])
      .toEqual(["hera \u00B7 its goal draft's dialog could not be read: answer at the terminal \u00B7 since 14:02",
        "hera \u00B7 its goal draft's dialog could not be read: answer at the terminal"]);
    // Each of the other three says where to look, as this one says where to answer (the lead's word of 2026-12-04): hera cannot say whether such a
    // session asks anything, and its terminal is the one place that shows it. Until then they said why and nothing more.
    for (const cause of ["no_record", "host_unread", "unreadable", "a-cause-of-later"]) expect(L.unreadCause(cause), cause).toMatch(/: look at its terminal$/);
    // A cause that only begins or ends so is one this build does not know.
    expect([L.unreadCause("dialog_unread_2"), L.unreadCause("Dialog_Unread")]).toEqual(["its record could not be read: look at its terminal", "its record could not be read: look at its terminal"]);
    expect([L.unreadSession("clio", "host_unread", "14:02"), L.unreadSession("clio", "host_unread", null)])
      .toEqual(["clio \u00B7 its host did not answer: look at its terminal \u00B7 since 14:02", "clio \u00B7 its host did not answer: look at its terminal"]);
  });
});
