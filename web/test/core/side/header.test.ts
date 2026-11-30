// The Fleet's header and the one line under it (C10.2, S10.4), over C3.7's
// example fleet and the fleet of every status word. Every expected value is
// written out here: `fleet-full`'s `at` is T0, 14:20:05 in Los Angeles; hera
// lists 4 sessions and its two remotes one each; clio is unreachable since
// 12:14; and agent-mail's doctor, read every 300 s, was last read at
// 14:17:00. `fleet-every-word` has hera with 11 sessions and mail paused, and
// clio. A clock is three numbers of milliseconds and a stamp the wire's own
// string; a connection is the engine's state and what the page hears of
// hera, where the Swift has one value for both.
import { describe, expect, it } from "vitest";
import type { Connection, SyncState } from "../../../src/core/net/sync";
import type { FleetClock } from "../../../src/core/side/clock";
import { fleetSourceFailure, headerSegments, idleLine, listLine, ownLine, ownSegments } from "../../../src/core/side/header";
import { hostLine } from "../../../src/core/side/rows";
import { makeSections, others } from "../../../src/core/side/sections";
import { decodeFleetSnapshot } from "../../../src/core/wire/fleet";
import type { FleetHost, FleetSnapshot, FleetSource, FleetSources } from "../../../src/core/wire/fleet";
import { decodeHealth } from "../../../src/core/wire/health";
import type { Health } from "../../../src/core/wire/health";
import { parseJson } from "../../../src/core/wire/json";
import type { JsonValue } from "../../../src/core/wire/json";
import { fleetFull, fleetWords } from "../../support/fleetSamples";
import { T0 } from "../../support/keys";
import { fixture } from "../../support/node";

const LA = "America/Los_Angeles";

// A page that hears hera and last synced this moment, with no refusal, no clock's line and no fault.
const connection: Connection = { lastHeardMs: T0, lastSyncedMs: T0, refusalLine: null, clockOff: false, fault: null };

// A device that read the snapshot this moment, its clock on hera's.
const now: FleetClock = { atMs: T0, readAtMs: T0, nowMs: T0 };

// The clock of a device that read the snapshot `ranS` seconds ago by its own count, its own clock `offS` seconds off hera's.
function clock(ranS: number = 0, offS: number = 0): FleetClock {
  const readAtMs = T0 + offS * 1000;
  return { atMs: T0, readAtMs, nowMs: readAtMs + ranS * 1000 };
}

// The plan's health snapshot: a scanner silent for 12 minutes, and two of the fleet's three readers unreadable.
const health = decodeHealth(parseJson('{"scanner":{"last_pass_at":null,"last_pass_ok":true,"silent_s":720,"hosts_ok":[],"hosts_failed":[]},'
  + '"sources":{"channels":"unreadable","mail_doctor":"unreadable","session_output":"ok"}}'));

// The health of the sample stream-basic, which every sync serves (the
// Swift's `Fixtures.streamBasicHealth`), with its scanner silent for
// `silent` seconds, or for none it has measured, and its `sources` as given
// where they are. Its own `hosts` call clio unreachable since 13:02, an hour
// and more before the fleet's `at`: the header reads its hosts off the
// snapshot and says nothing of these.
function basicHealth(given: { silent?: number | null; sources?: { [source: string]: string } } = {}): Health {
  const sample = parseJson(fixture("stream-basic")) as { health: { scanner: { [key: string]: JsonValue }; sources: JsonValue } };
  if (given.silent !== undefined) sample.health.scanner["silent_s"] = given.silent;
  if (given.sources !== undefined) sample.health.sources = given.sources;
  return decodeHealth(sample.health);
}

// A stamp of the samples' day.
const on = (time: string): string => "2026-11-07T" + time + ".000Z";

const fleet = fleetFull();

// `fleet-full` with the host at `index` changed by `edit`.
function withHost(index: number, edit: Partial<FleetHost>): FleetSnapshot {
  return { ...fleet, hosts: fleet.hosts.map((host, i) => (i === index ? { ...host, ...edit } : host)) };
}

// The header of a page that hears hera at T0, over `snapshot` read this moment unless `c` says otherwise.
function header(snapshot: FleetSnapshot | null, h: Health | null = null, c: FleetClock | null = now): string[] {
  return headerSegments({ state: "live", connection, snapshot, health: h, clock: c, timeZone: LA, nowMs: T0 });
}

// The header of a page in `state` whose connection is `given`, over `snapshot` read this moment when there is one.
function headerIn(state: SyncState["name"], given: Partial<Connection>, snapshot: FleetSnapshot | null = fleet): string[] {
  return headerSegments({ state, connection: { ...connection, ...given }, snapshot, health: null, clock: snapshot === null ? null : now, timeZone: LA,
    nowMs: T0 });
}

// A snapshot's sources when none of the four could be read.
const NO_SOURCES: FleetSources = { conductors: null, stewards: null, channels: null, mail_doctor: null };

// What the header of `fleet-full` reads after its first segment while nothing else applies.
const FLEET = ["hera 4", "remotes 2", "clio unreachable 2h"];
const LIVE = "Live \u00B7 synced 0 s ago";
const OFFLINE = "Offline \u00B7 last synced 14:20";

describe("FleetPresentationTests.swift", () => {
  // The plan's lines, then the Swift's.
  it("theHeaderIsC102s", () => {
    expect(headerSegments({ state: "live", connection, snapshot: fleetFull(), health: null, clock: now, timeZone: LA, nowMs: T0 }))
      .toEqual(["Live \u00B7 synced 0 s ago", "hera 4", "remotes 2", "clio unreachable 2h"]);
    expect(headerSegments({ state: "live", connection, snapshot: fleetWords(), health, clock: now, timeZone: LA, nowMs: T0 }))
      .toEqual(["Live \u00B7 synced 0 s ago", "Scanner silent 12 min: the stream may be incomplete", "hera 11", "remotes 1", "clio unreachable 2h",
        "mail paused on hera", "Topics unreadable: agent-mail channels failed", "Mail pause unknown: agent-mail doctor failed"]);
    expect(headerSegments({ state: "live", connection, snapshot: null, health, clock: null, timeZone: LA, nowMs: T0 })).toEqual(["Live \u00B7 synced 0 s ago"]);

    expect(header(fleet)).toEqual([LIVE, ...FLEET]);
    // A host's `unreachable {age}` is counted from the snapshot's `at`,
    // hera's, and a device whose clock is hours off, as abroad, reads the
    // same age.
    for (const offS of [-5 * 3600, 9 * 3600]) {
      const away = (ranS: number): string[] => {
        const nowMs = T0 + (offS + ranS) * 1000;
        return headerSegments({ state: "live", connection: { ...connection, lastHeardMs: nowMs }, snapshot: fleet, health: null, clock: clock(ranS, offS),
          timeZone: LA, nowMs });
      };
      expect(away(0), String(offS)).toEqual([LIVE, ...FLEET]);
      expect(away(3600).at(-1), String(offS)).toBe("clio unreachable 3h");
    }
    // Since the host's `since`, when its listing began to fail, and not its `as_of`, its last good listing.
    expect(header(withHost(2, { as_of: on("19:13:02") })).at(-1)).toBe("clio unreachable 2h");
    expect(header(withHost(2, { since: on("17:14:00") })).at(-1)).toBe("clio unreachable 5h");
    const failing = basicHealth({ silent: 420,
      sources: { channels: "unreadable", mail_doctor: "unreadable", session_output: "unreadable", catalog: "unreadable", stewards: "stale" } });
    expect(header(withHost(0, { mail_paused: true }), failing)).toEqual([LIVE, "Scanner silent 7 min: the stream may be incomplete", "hera 4", "remotes 2",
      "clio unreachable 2h", "mail paused on hera", "Topics unreadable: agent-mail channels failed",
      "Mail pause unknown: agent-mail doctor failed", "Last responses unreadable: agent-deck session output failed"]);
    expect(header({ ...fleet, hosts: [fleet.hosts[0]!] })).toEqual([LIVE, "hera 4"]);
    expect(header(null, failing)).toEqual([LIVE]);
    expect(headerIn("backoff", { lastSyncedMs: null, refusalLine: "This device was revoked." })[0]).toBe("This device was revoked.");
  });

  // A Host's `mail_paused` is as of `sources.mail_doctor` (C3.7's table,
  // three periods of 300 s). While that read is grey against the snapshot's
  // `at`, or the snapshot is old, the segment says since when; with no
  // `as_of` it stands as it is. The doctor not having run for a quarter of an
  // hour without a failure, which health calls `stale` and gives no line, is
  // the state that had no sign.
  it("theHeadersMailPauseSaysSinceWhenWhileItsReadIsOld", () => {
    const paused = withHost(0, { mail_paused: true });
    const pausedHeader = (sources: FleetSources, c: FleetClock = now, h: Health | null = null): string[] => header({ ...paused, sources }, h, c);
    const under = (mail_doctor: FleetSource | null, c?: FleetClock, h?: Health): string[] => pausedHeader({ ...fleet.sources, mail_doctor }, c, h);
    const doctor = (as_of: string | null): FleetSource => ({ period_s: 300, as_of, truncated: null });
    const before = [LIVE, ...FLEET];
    expect(under(fleet.sources.mail_doctor)).toEqual([...before, "mail paused on hera"]);
    // Three periods to the second.
    expect(under(doctor(on("22:05:05")))).toEqual([...before, "mail paused on hera"]);
    expect(under(doctor(on("22:05:04")))).toEqual([...before, "mail paused on hera as of 14:05"]);
    for (const state of ["ok", "stale"])
      expect(under(doctor(on("20:00:00")), now, basicHealth({ sources: { mail_doctor: state } })), state).toEqual([...before, "mail paused on hera as of 12:00"]);
    // An old snapshot greys it as every value, as of the doctor's read.
    expect(under(fleet.sources.mail_doctor, clock(91)))
      .toEqual([LIVE, "as of 14:20", "hera 4", "remotes 2", "clio unreachable 2h", "mail paused on hera as of 14:17"]);
    // No `as_of` to give, and a snapshot without the source or without its sources: the segment as it is.
    expect(under(doctor(null))).toEqual([...before, "mail paused on hera"]);
    expect(under(null)).toEqual([...before, "mail paused on hera"]);
    expect(pausedHeader(NO_SOURCES, clock(91)).at(-1)).toBe("mail paused on hera");
    // A doctor that fails keeps its failure line beside the mark, as C10.2 has it.
    expect(under(doctor(on("22:05:04")), now, basicHealth({ sources: { mail_doctor: "unreadable" } })))
      .toEqual([...before, "mail paused on hera as of 14:05", "Mail pause unknown: agent-mail doctor failed"]);
  });

  // In the first moments after a start the snapshot lists hera alone, not yet
  // listed, `reachable` false, `as_of` null, no session, `since` the
  // gateway's start. The header reads it by C10.2 as it stands: hera with no
  // session and unreachable for the seconds since that start, an age that
  // says how new the state is, with no remotes and nothing of mail, whose
  // `mail_paused` is null before the doctor's first good read.
  it("theHeaderInTheFirstMomentsAfterAStart", () => {
    const first = decodeFleetSnapshot(parseJson('{"fleet_rev": 1, "at": "2026-11-07T22:20:05.000Z",'
      + ' "sources": {"conductors": {"period_s": 30, "as_of": null}, "stewards": {"period_s": 10, "as_of": null},'
      + ' "channels": {"period_s": 60, "as_of": null}, "mail_doctor": {"period_s": 300, "as_of": null}},'
      + ' "hosts": [{"host": "hera", "reachable": false, "since": "2026-11-07T22:20:01.000Z", "as_of": null,'
      + ' "period_s": 10, "listed": 0, "archived": 0, "mail_paused": null}],'
      + ' "sessions": [], "conductors": [], "topics": []}'));
    expect([first.hosts.length, first.hosts[0]!.as_of, first.sessions]).toEqual([1, null, []]);
    const after = (ranS: number): string[] => {
      const nowMs = T0 + ranS * 1000;
      return headerSegments({ state: "live", connection: { ...connection, lastHeardMs: nowMs }, snapshot: first, health: null, clock: clock(ranS),
        timeZone: LA, nowMs });
    };
    expect(after(0)).toEqual([LIVE, "hera 0", "hera unreachable now"]);
    expect(after(80)).toEqual([LIVE, "hera 0", "hera unreachable 1m"]);
    const sections = makeSections(first);
    expect([sections.hosts.length, others(sections), sections.needsYou]).toEqual([1, [], []]);
    expect(hostLine(first.hosts[0]!, LA)).toBe("unreachable since 14:20");
  });

  // C10.1, C10.2: a source of the health snapshot has a failure line only
  // while it is one of the fleet's three readers and reads `unreadable`. The
  // header's last segments are these lines.
  it("aFleetSourceHasItsFailureLineOnlyWhileItIsUnreadable", () => {
    expect(fleetSourceFailure("channels", "unreadable")).toBe("Topics unreadable: agent-mail channels failed");
    expect(fleetSourceFailure("mail_doctor", "unreadable")).toBe("Mail pause unknown: agent-mail doctor failed");
    expect(fleetSourceFailure("session_output", "unreadable")).toBe("Last responses unreadable: agent-deck session output failed");
    for (const state of ["ok", "locked", "stale", "Unreadable", ""]) expect(fleetSourceFailure("channels", state), state).toBeNull();
    expect(fleetSourceFailure("channels", null)).toBeNull();
    // Any other source has no line here, whatever it reads.
    expect(fleetSourceFailure("catalog", "unreadable")).toBeNull();
  });

  // The header without a clock (no snapshot's read to count from) names an
  // unreachable host without its age, and adds no `as of`.
  it("theHeaderWithoutAClockGivesNoAges", () => {
    expect(headerSegments({ state: "backoff", connection, snapshot: fleet, health: null, clock: null, timeZone: LA, nowMs: T0 }))
      .toEqual(["Offline \u00B7 last synced 14:20", "hera 4", "remotes 2", "clio unreachable"]);
  });

  // The plan's lines, then the Swift's. The list shows the model's own line
  // only where it says more than the header already does: not the offline
  // line under a header whose first segment is that line, nor hera's refusal
  // under a header that carries it.
  it("theListShowsTheModelsLineOnlyWhereTheHeaderDoesNotSayIt", () => {
    const segments = ["Offline \u00B7 last synced 14:20", "hera 4"];
    expect(ownLine("Offline \u00B7 last synced 14:20", segments)).toBeNull();
    expect(ownLine("Chat with this session at its terminal for now.", segments)).toBe("Chat with this session at its terminal for now.");
    expect(ownLine(null, segments)).toBeNull();

    const offline = headerIn("backoff", {});
    expect(offline[0]).toBe(OFFLINE);
    expect(ownLine(OFFLINE, offline)).toBeNull();
    // A line the header does not carry stands: a chat that could not be
    // opened, and the offline line of a read that got no answer while the
    // header still reads Live, or names another time.
    expect(ownLine("Chat with this session at its terminal for now.", offline)).toBe("Chat with this session at its terminal for now.");
    expect(ownLine(OFFLINE, headerIn("live", {}))).toBe(OFFLINE);
    expect(ownLine("Offline \u00B7 last synced 14:19", offline)).toBe("Offline \u00B7 last synced 14:19");
    // hera's refusal is the header's first segment while it stands, and is said once.
    const refused = headerIn("live", { refusalLine: "This device was revoked." });
    expect(refused[0]).toBe("This device was revoked.");
    expect(ownLine("This device was revoked.", refused)).toBeNull();
    expect(ownLine(null, offline)).toBeNull();
    expect(ownLine("Offline", [])).toBe("Offline");
  });

  // The plan's lines, then the Swift's. Where there is no snapshot to draw
  // and hera cannot be reached, the list says one line of its own in the
  // model's line's place; with rows to draw, and while hera is heard, it
  // shows what `ownLine` gives.
  it("anOfflineFleetWithNoSnapshotSaysThatThereIsNothingToShow", () => {
    const segments = ["Offline \u00B7 last synced 14:20"];
    expect(listLine({ line: "Offline \u00B7 last synced 14:20", segments, snapshot: null, offline: true, idle: false })).toBe("Nothing to show while hera is unreachable");
    expect(listLine({ line: null, segments, snapshot: null, offline: true, idle: false })).toBe("Nothing to show while hera is unreachable");
    expect(listLine({ line: "Offline \u00B7 last synced 14:20", segments, snapshot: fleetFull(), offline: true, idle: false })).toBeNull();
    expect(listLine({ line: null, segments: ["Live \u00B7 synced 0 s ago"], snapshot: null, offline: false, idle: false })).toBeNull();

    const nothing = "Nothing to show while hera is unreachable";
    const under = (line: string | null, over: readonly string[], snapshot: FleetSnapshot | null, offline: boolean): string | null =>
      listLine({ line, segments: over, snapshot, offline, idle: false });
    // No snapshot and offline: the line, whether the model's own is the
    // header's offline line, another or none, and whether or not the device
    // has ever heard hera.
    const bare = headerIn("backoff", {}, null);
    expect(bare).toEqual([OFFLINE]);
    expect(under(OFFLINE, bare, null, true)).toBe(nothing);
    expect(under("Offline \u00B7 last synced 14:19", bare, null, true)).toBe(nothing);
    expect(under(null, bare, null, true)).toBe(nothing);
    const never = headerIn("backoff", { lastHeardMs: null, lastSyncedMs: null }, null);
    expect(never).toEqual(["Offline"]);
    expect(under(null, never, null, true)).toBe(nothing);
    // A snapshot and offline: none of its own, since the header and the grey rows say it; `ownLine`'s rule stands.
    const drawn = headerIn("backoff", {});
    expect(under(OFFLINE, drawn, fleet, true)).toBeNull();
    expect(under(null, drawn, fleet, true)).toBeNull();
    expect(under("Chat with this session at its terminal for now.", drawn, fleet, true)).toBe("Chat with this session at its terminal for now.");
    // No snapshot and Live, the first read still under way: what `ownLine` gives, nothing while the model has no line.
    const first = headerIn("live", {}, null);
    expect(under(null, first, null, false)).toBeNull();
    expect(under(OFFLINE, first, null, false)).toBe(OFFLINE);
    expect(under("This device was revoked.", ["This device was revoked."], null, false)).toBeNull();
  });

  // A scanner's silence below five minutes, and one the gateway has not measured, add nothing.
  it("theHeadersScannerSegmentIsTheFreshnessLines", () => {
    const plain = [LIVE, ...FLEET];
    expect(header(fleet, basicHealth({ silent: 299 }))).toEqual(plain);
    expect(header(fleet, basicHealth({ silent: null }))).toEqual(plain);
    expect(header(fleet, basicHealth({ silent: 300 }))[1]).toBe("Scanner silent 5 min: the stream may be incomplete");
  });
});

describe("FleetAppContractTests.swift", () => {
  // The plan's lines, under the Swift's name: the Fleet's header begins as
  // the freshness line does, with hera's refusal while one stands. Then what
  // the Swift's steps come to on the page's own connection: no refusal
  // before one and none after hera is heard again, and its refusal, the
  // clock's (signature_stale), which this client reads as the clock's line
  // (the design, 7.4), where the Swift shows hera's reason.
  it("theRefusalLineIsWhatTheFreshnessLineBeginsWith", () => {
    const refused = { ...connection, refusalLine: "Answers paused on hera." };
    expect(headerSegments({ state: "backoff", connection: refused, snapshot: fleetFull(), health: null, clock: now, timeZone: LA, nowMs: T0 })[0]).toBe("Answers paused on hera.");

    expect(headerIn("live", {})[0]).toBe(LIVE);
    expect(headerIn("live", { refusalLine: "Answers paused on hera." })).toEqual(["Answers paused on hera.", ...FLEET]);
    expect(headerIn("backoff", { clockOff: true })).toEqual(["This device's clock differs from hera's by more than a minute.", ...FLEET]);
    expect(headerIn("live", { refusalLine: null, clockOff: false })).toEqual([LIVE, ...FLEET]);
  });
});

describe("the plan's own cases", () => {
  // Review Focus 2. The last lines are the Swift's on the header in
  // `aSnapshotReadNinetySecondsAgoGreysEverything`, whose rows stand under
  // that name in rows.test.ts.
  it("theHeaderSaysAsOfOnceTheSnapshotIsOld", () => {
    const old = { atMs: T0, readAtMs: T0, nowMs: T0 + 90_001 };
    expect(headerSegments({ state: "backoff", connection, snapshot: fleetFull(), health: null, clock: old, timeZone: LA, nowMs: T0 + 90_001 }))
      .toEqual(["Offline \u00B7 last synced 14:20", "as of 14:20", "hera 4", "remotes 2", "clio unreachable 2h"]);
    const fresh = { ...old, nowMs: T0 + 90_000 };
    expect(headerSegments({ state: "backoff", connection, snapshot: fleetFull(), health: null, clock: fresh, timeZone: LA, nowMs: T0 + 90_000 })[1]).toBe("hera 4");
    expect(headerSegments({ state: "backoff", connection, snapshot: fleetWords(), health: null, clock: old, timeZone: LA, nowMs: T0 + 90_001 }))
      .toContain("mail paused on hera as of 14:17");

    const nowMs = T0 + 91_000;
    expect(headerSegments({ state: "live", connection: { ...connection, lastHeardMs: nowMs }, snapshot: fleet, health: null, clock: clock(91), timeZone: LA, nowMs }))
      .toEqual([LIVE, "as of 14:20", "hera 4", "remotes 2", "clio unreachable 2h"]);
    // C10.2's order: `as of` stands before the scanner's silence.
    expect(headerSegments({ state: "backoff", connection, snapshot: fleet, health, clock: old, timeZone: LA, nowMs: T0 + 90_001 }).slice(0, 4))
      .toEqual([OFFLINE, "as of 14:20", "Scanner silent 12 min: the stream may be incomplete", "hera 4"]);
  });

  // The coordinator's ruling E18: the frame's freshness line stays above the
  // Fleet and already says the connection and the scanner's silence, so what
  // the Fleet's own header line draws is the whole less those two, in the
  // same order; `ownLine` and `listLine` are still handed the whole.
  it("theHeadersOwnSegmentsAreTheWholeLessWhatTheFreshnessLineSays", () => {
    const given = { state: "live" as const, connection, health, timeZone: LA, nowMs: T0 };
    expect(ownSegments({ ...given, snapshot: fleet, health: null, clock: now })).toEqual(["hera 4", "remotes 2", "clio unreachable 2h"]);
    const words = { ...given, snapshot: fleetWords(), clock: now };
    expect(headerSegments(words)[1]).toBe("Scanner silent 12 min: the stream may be incomplete");
    expect(ownSegments(words)).toEqual(["hera 11", "remotes 1", "clio unreachable 2h", "mail paused on hera", "Topics unreadable: agent-mail channels failed",
      "Mail pause unknown: agent-mail doctor failed"]);
    expect(ownSegments(words)).toEqual(headerSegments(words).filter((_, index) => index > 1));
    // An old snapshot's `as of` is the Fleet's own to say, and comes first.
    const old = { ...given, state: "backoff" as const, snapshot: fleet, health: null, clock: clock(91), nowMs: T0 + 91_000 };
    expect(ownSegments(old)).toEqual(["as of 14:20", "hera 4", "remotes 2", "clio unreachable 2h"]);
    expect(headerSegments(old)).toEqual([OFFLINE, ...ownSegments(old)]);
    // With no snapshot the header is the freshness line's first segment alone, so nothing is the Fleet's own.
    expect(ownSegments({ ...given, snapshot: null, clock: null })).toEqual([]);
    expect(ownSegments({ ...given, state: "backoff", connection: { ...connection, refusalLine: "Answers paused on hera." }, snapshot: null, clock: null })).toEqual([]);
  });

  // The coordinator's ruling E19: after an idle purge the Fleet holds no
  // snapshot and reads none until John touches the page, and the list says
  // so first, whatever else would stand there.
  it("anIdlePageWithNoSnapshotSaysThatItIsHidden", () => {
    const hidden = "Hidden while this page is idle";
    expect(listLine({ line: null, segments: [LIVE], snapshot: null, offline: false, idle: true })).toBe(hidden);
    expect(listLine({ line: OFFLINE, segments: [OFFLINE], snapshot: null, offline: true, idle: true })).toBe(hidden);
    expect(listLine({ line: "Chat with this session at its terminal for now.", segments: [LIVE], snapshot: null, offline: false, idle: true })).toBe(hidden);
    // With a snapshot held nothing is hidden: the model's own line, as ever.
    expect(listLine({ line: null, segments: [LIVE, ...FLEET], snapshot: fleet, offline: false, idle: true })).toBeNull();
    expect(listLine({ line: "Chat with this session at its terminal for now.", segments: [LIVE, ...FLEET], snapshot: fleet, offline: false, idle: true }))
      .toBe("Chat with this session at its terminal for now.");
    expect(listLine({ line: OFFLINE, segments: [OFFLINE, ...FLEET], snapshot: fleet, offline: true, idle: true })).toBeNull();
  });

  // W7's Task 26 (m24; by default, pending John's Q20): the line is every
  // emptied screen's, by one rule. A pane, a session's and a steward's
  // detail, the inspector and the History each hand it what they hold and
  // whether the page may show no text; the Fleet's list reads it of its
  // snapshot, as before. The views' own cases stand with their views
  // (test/ui/side.test.ts, test/core/history/screen.test.ts).
  it("aPaneADetailTheInspectorAndTheHistorySayTheyAreHiddenWhileIdle", () => {
    const hidden = "Hidden while this page is idle";
    expect(idleLine({ held: false, idle: true })).toBe(hidden);
    // A page that may show text hides nothing, and a view that still holds its text draws it.
    expect([idleLine({ held: false, idle: false }), idleLine({ held: true, idle: true }), idleLine({ held: true, idle: false })]).toEqual([null, null, null]);
    // The Fleet's list is the same rule over its snapshot.
    for (const idle of [true, false])
      for (const snapshot of [null, fleet])
        expect(listLine({ line: null, segments: [LIVE], snapshot, offline: false, idle }), String(idle)).toBe(idleLine({ held: snapshot !== null, idle }));
  });

  // The model's line is left out whichever of the header's segments says
  // it, and only where one says it whole.
  it("theModelsLineIsLeftOutWhicheverSegmentSaysIt", () => {
    const segments = header(withHost(0, { mail_paused: true }));
    expect(segments).toEqual([LIVE, ...FLEET, "mail paused on hera"]);
    for (const segment of segments) expect(ownLine(segment, segments), segment).toBeNull();
    expect(listLine({ line: "clio unreachable 2h", segments, snapshot: fleet, offline: false, idle: false })).toBeNull();
    expect(ownLine("clio unreachable", segments)).toBe("clio unreachable");
    expect(ownLine(segments.join(" \u00B7 "), segments)).toBe("Live \u00B7 synced 0 s ago \u00B7 hera 4 \u00B7 remotes 2 \u00B7 clio unreachable 2h \u00B7 mail paused on hera");
  });

  // The coordinator's ruling E20, and the line its by-task entry adds: under
  // a fault hera is reached and its answer unreadable, so the page is not
  // offline. The header begins with the fault's line, the model's line of a
  // read that kept nothing is that same line, and the list says nothing of
  // its own under it.
  it("underAFaultAnEmptyFleetHasNoLineOfItsOwn", () => {
    const fault = "hera's answer could not be read.";
    expect(headerIn("backoff", { fault: "decode" })[0]).toBe(fault);
    const segments = headerIn("backoff", { fault: "decode" }, null);
    expect(segments).toEqual([fault]);
    expect(listLine({ line: fault, segments, snapshot: null, offline: false, idle: false })).toBeNull();
    expect(listLine({ line: null, segments, snapshot: null, offline: false, idle: false })).toBeNull();
  });

  it("everyHostThatIsUnreachableOrPausedHasItsSegmentInTheSnapshotsOrder", () => {
    const down = { ...fleet, hosts: fleet.hosts.map((host) => ({ ...host, reachable: false, mail_paused: host.host !== "clio" })) };
    expect(header(down)).toEqual([LIVE, "hera 4", "remotes 2", "hera unreachable 6h", "andoria-08 unreachable 6h", "clio unreachable 2h",
      "mail paused on hera", "mail paused on andoria-08"]);
    // The remotes' count is the other hosts' `listed` summed, and stands while there is another host, whatever it lists.
    expect(header({ ...fleet, hosts: [fleet.hosts[0]!, { ...fleet.hosts[1]!, listed: 7 }, { ...fleet.hosts[2]!, reachable: true, listed: 12 }] }))
      .toEqual([LIVE, "hera 4", "remotes 19"]);
    expect(header({ ...fleet, hosts: [fleet.hosts[0]!, { ...fleet.hosts[1]!, listed: 0 }] })).toEqual([LIVE, "hera 4", "remotes 0"]);
    // The first host's number is its `listed` as served, whatever sessions the snapshot holds of it.
    expect(header(withHost(0, { listed: 9 }))).toEqual([LIVE, "hera 9", "remotes 2", "clio unreachable 2h"]);
    // A snapshot that lists no host says nothing of hosts, and its sources' failures all the same.
    expect(header({ ...fleet, hosts: [] }, health)).toEqual([LIVE, "Scanner silent 12 min: the stream may be incomplete",
      "Topics unreadable: agent-mail channels failed", "Mail pause unknown: agent-mail doctor failed"]);
  });

  // The header reads the health snapshot's `sources` for the three readers'
  // own keys and nothing else of it but the scanner's silence: a health
  // without `sources`, and one that names none of the three, add nothing.
  it("aHealthThatNamesNoneOfTheThreeReadersAddsNothing", () => {
    expect(header(fleet, decodeHealth(parseJson("{}")))).toEqual([LIVE, ...FLEET]);
    expect(header(fleet, basicHealth())).toEqual([LIVE, ...FLEET]);
    expect(header(fleet, basicHealth({ sources: { session_output: "unreadable", channels: "locked" } })))
      .toEqual([LIVE, ...FLEET, "Last responses unreadable: agent-deck session output failed"]);
  });

  it("theHeadersTimesAreInTheZoneGiven", () => {
    const paused = withHost(0, { mail_paused: true });
    expect(headerSegments({ state: "backoff", connection, snapshot: paused, health: null, clock: clock(91), timeZone: "UTC", nowMs: T0 + 91_000 }))
      .toEqual(["Offline \u00B7 last synced 22:20", "as of 22:20", "hera 4", "remotes 2", "clio unreachable 2h", "mail paused on hera as of 22:17"]);
  });

  // No decoded snapshot holds a stamp that is no wire time. Were one to, it
  // names no moment: the header leaves out the time it cannot say, and with
  // it a segment that has no form without one.
  it("aStampThatIsNoWireTimeGivesItsSegmentWithoutATime", () => {
    const paused = withHost(0, { mail_paused: true });
    expect(header(withHost(2, { since: "yesterday" }))).toEqual([LIVE, "hera 4", "remotes 2", "clio unreachable"]);
    expect(header({ ...paused, sources: { ...fleet.sources, mail_doctor: { period_s: 300, as_of: "yesterday", truncated: null } } }).at(-1)).toBe("mail paused on hera");
    expect(header({ ...fleet, at: "yesterday" }, null, clock(91))).toEqual([LIVE, ...FLEET]);
  });
});
