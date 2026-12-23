// The fleet as hera serves it (C3.7) and the pane's answer (C3.2): the
// snapshot read row by row, the on-screen read, a session's and a steward's
// detail and the pane, each identifier checked where it is decoded. Every
// expected value is written out here or read off the sample's own text, never
// made by the code under test. A sample that is typed here as JSON is a raw
// string, so that an escape in it is the document's own. One case of the
// Swift file is on the three reads as they are asked for, not as they are
// answered: it stands here with its file's others, on the calls the endpoints
// build. One line of another is on where a Conductor's row leads, which the
// Fleet's sections say, and lines of two are on what a row then reads, which
// the Fleet's rows say: a row is made here only of what the case decoded.
import { describe, expect, it } from "vitest";
import * as L from "../../../src/core/lines";
import { fleet, history, openItems, pane, readItem, sessionDetail, sessionsRead, startChat, stewardDetail, typeDigest } from "../../../src/core/net/endpoints";
import type { FleetClock } from "../../../src/core/side/clock";
import { conductorRow, sessionRow, topicRow } from "../../../src/core/side/rows";
import { targetOf } from "../../../src/core/side/sections";
import { DecodeError } from "../../../src/core/wire/decode";
import { KNOWN, isKnown } from "../../../src/core/wire/enums";
import { decodeFleetFrame } from "../../../src/core/wire/events";
import { STATUS_PRECEDENCE, decodeFleetSnapshot, decodePane, decodeSessionDetail, decodeSessionsRead, decodeStewardDetail, sameContent }
  from "../../../src/core/wire/fleet";
import type { Conductor, FleetSession, FleetSnapshot, StewardDetail } from "../../../src/core/wire/fleet";
import { isItemId } from "../../../src/core/wire/ids";
import { parseJson, parseJsonByParts } from "../../../src/core/wire/json";
import type { JsonObject, JsonValue } from "../../../src/core/wire/json";
import { parseWireTime } from "../../../src/core/wire/time";
import { AT, IDS, detailBody, fleetBody, fleetFull, fleetWords, paneBody, readsBody, stewardBody } from "../../support/fleetSamples";
import { T0 } from "../../support/keys";
import { fixture, readText } from "../../support/node";

// The zone of every clock time a row reads here: T0 is 14:20:05 there.
const LA = "America/Los_Angeles";

// The clock of a device that read the snapshot served at `at` at T0, its own clock on hera's.
function readAtT0(at: string): FleetClock {
  return { atMs: millis(at), readAtMs: T0, nowMs: T0 };
}

// The DecodeError a reading fails with; anything else fails the test.
function refusal(read: () => unknown): DecodeError {
  try {
    read();
  } catch (error) {
    if (error instanceof DecodeError) return error;
    throw error;
  }
  throw new Error("it was read");
}

// `text` with every `from` in it written as `to`; a text that holds no `from` fails the test.
function swap(text: string, from: string, to: string): string {
  expect(text.includes(from), from).toBe(true);
  return text.replaceAll(from, to);
}

// The moment a wire time names, in milliseconds; a text that names none fails the test.
function millis(at: string | null): number {
  const moment = at === null ? null : parseWireTime(at);
  if (moment === null) throw new Error("no time");
  return moment;
}

// The lists of a sample's document that a test changes, as the JSON holds them.
function rowsOf(raw: JsonObject, key: string): JsonObject[] {
  return raw[key] as JsonObject[];
}

// The Conductor that `raw` spells, read as the one Conductor of a snapshot; undefined when it is left out.
function conductorOf(raw: JsonValue): Conductor | undefined {
  return decodeFleetSnapshot(fleetBody("fleet-full", (fleet) => { fleet["conductors"] = [raw]; })).conductors[0];
}

// A steward's Conductor with no session, as a detail's examples have it.
const BARE_STEWARD = String.raw`{"name": "nix-steward", "role": "steward", "session_id": null, "title": null, "host": null, "topic": "nix-config", "text_version": 1, "text_ok": true, "answers_enabled": true, "running": false, "chat_id": null, "steward": null}`;

// C3.7's example of the on-screen read, as it stands in the contracts.
const READ_EXAMPLE = String.raw`
{"sessions": [{"id": "7f6e5d4c-1794002400", "said": "Pushed a59751f: the ledger check now reads both archive formats.",
               "said_at": "2026-11-12T21:39:12.000Z", "doing": "workflow ledger-check 3/5 \u00B7 6m12s",
               "as_of": "2026-11-12T22:19:40.000Z"}],
 "at": "2026-11-12T22:20:05.000Z"}
`;

// C3.7's example of a session's detail, as it stands in the contracts.
const DETAIL_EXAMPLE = String.raw`
{
  "session": {"id": "0a1b2c3d-1794000000", "host": "hera", "title": "ares-pipeline", "tool": "claude", "group": "my-sessions",
              "positron": false, "role": null, "conductor": null,
              "status": "needs_you", "reason": {"code": "waiting_on_you", "text": "1 waiting on you"},
              "as_of": "2026-11-12T22:20:11.000Z", "last_activity_at": "2026-11-12T22:08:10.000Z",
              "open_items": ["qna:2b3b5c56de32"], "chat_id": null},
  "said": "I compared the two migration files. File (1) only renames columns; file (2) also rewrites the archive index.",
  "said_at": "2026-11-12T22:08:09.000Z",
  "doing": null,
  "last_response": {"text": "I compared the two migration files. File (1) only renames columns; file (2) also rewrites the archive index.\n\n| File | Change | Lock |\n|---|---|---|\n| (1) | renames columns | short |\n| (2) | rewrites the index | about 4 min |\n\nWrite the migration for file (2) only, or both?",
                    "format": "markdown", "at": "2026-11-12T22:08:09.000Z", "truncated": false},
  "as_of": "2026-11-12T22:20:12.000Z",
  "at": "2026-11-12T22:20:12.000Z"
}
`;

describe("FleetWireContractTests.swift", () => {
  it("theSnapshotOfC37DecodesWhole", () => {
    const s = fleetFull();
    expect([s.fleet_rev, s.at]).toEqual([12, AT]);
    expect(s.hosts.map((h) => [h.host, h.reachable, h.period_s, h.listed, h.archived, h.mail_paused]))
      .toEqual([["hera", true, 10, 4, 2, false], ["andoria-08", true, 60, 1, 0, null], ["clio", false, 60, 1, 0, null]]);
    expect(s.sessions.map((x) => x.id)).toEqual([IDS.ares, IDS.positron, IDS.director, IDS.steward, IDS.andoria, IDS.clio]);
    expect(s.sessions[0]).toEqual({ id: IDS.ares, host: "hera", title: "ares-pipeline", tool: "claude", group: "my-sessions", positron: false,
      role: null, conductor: null, status: "needs_you", reason: { code: "waiting_on_you", text: "1 waiting on you" },
      as_of: "2026-11-07T22:20:01.000Z", last_activity_at: "2026-11-07T22:08:10.000Z", open_items: ["qna:2b3b5c56de32"], chat_id: null, goal: null, flagged_at: null });
    expect(s.conductors[1]!.steward!.status).toEqual({ at: "2026-11-07T22:11:00.000Z", tick: 15, open: 6, active: 2, waiting_john: 1,
      last_post_at: "2026-11-07T22:00:12.000Z", doorbell: "ok" });
    expect(s.topics.map((t) => [t.channel, t.posts_7d, t.subscribers.length, t.steward])).toEqual([["fleet", 3, 0, null], ["nix-config", 12, 3, "nix-steward"]]);
    expect(s.sources.channels).toEqual({ period_s: 60, as_of: "2026-11-07T22:19:31.000Z", truncated: false });
    expect(s.sources.mail_doctor!.truncated).toBeNull();
    // The Swift test's other lines, and the values its whole-object test names (everyTypeIsBuiltFromEveryFieldOutsideTheModule).
    expect(s.sources).toEqual({
      conductors: { period_s: 30, as_of: "2026-11-07T22:19:50.000Z", truncated: null },
      stewards: { period_s: 10, as_of: "2026-11-07T22:20:01.000Z", truncated: null },
      channels: { period_s: 60, as_of: "2026-11-07T22:19:31.000Z", truncated: false },
      mail_doctor: { period_s: 300, as_of: "2026-11-07T22:17:00.000Z", truncated: null },
    });
    expect(s.hosts[0]).toEqual({ host: "hera", reachable: true, since: "2026-11-07T16:00:01.000Z", as_of: "2026-11-07T22:20:01.000Z",
      period_s: 10, listed: 4, archived: 2, mail_paused: false });
    expect(s.sessions.map((x) => x.status)).toEqual(["needs_you", "working", "idle", "needs_you", "working", "unreachable"]);
    expect(s.sessions.map((x) => x.role)).toEqual([null, null, "director", "steward", null, null]);
    expect([s.sessions[1]!.positron, s.sessions[1]!.title]).toEqual([true, "positron-eval-harness"]);
    expect(s.sessions[3]).toEqual({ id: IDS.steward, host: "hera", title: "conductor-nix-steward", tool: "claude", group: "conductor",
      positron: false, role: "steward", conductor: "nix-steward", status: "needs_you", reason: { code: "waiting_on_you", text: "1 waiting on you" },
      as_of: "2026-11-07T22:20:01.000Z", last_activity_at: "2026-11-07T22:11:02.000Z", open_items: ["stq:nix-steward:nix-4"],
      chat_id: "chat:" + IDS.steward, goal: null, flagged_at: null });
    expect([s.sessions[5]!.reason.text, s.sessions[5]!.as_of]).toEqual(["clio unreachable since 12:14", "2026-11-07T20:13:02.000Z"]);
    expect(s.conductors).toEqual([
      { name: "director", role: "director", session_id: IDS.director, title: "conductor-director", host: "hera", topic: null, text_version: null,
        text_ok: null, answers_enabled: false, running: true, chat_id: "chat:" + IDS.director, steward: null },
      { name: "nix-steward", role: "steward", session_id: IDS.steward, title: "nix-steward", host: "hera", topic: "nix-config", text_version: 1,
        text_ok: true, answers_enabled: true, running: true, chat_id: "chat:" + IDS.steward,
        steward: {
          status: { at: "2026-11-07T22:11:00.000Z", tick: 15, open: 6, active: 2, waiting_john: 1, last_post_at: "2026-11-07T22:00:12.000Z", doorbell: "ok" },
          stale: false, paused_since: null, open_questions: ["stq:nix-steward:nix-4"],
          purpose: "Keep nix-config's pins and host rollouts agreed across the fleet (John, in this pane, 20261102T180000Z)",
        } },
    ]);
    expect(s.topics).toEqual([
      { channel: "fleet", purpose: "Fleet-wide notices; every host reads them", posts_7d: 3, last_post_at: "2026-11-06T17:02:44.000Z",
        subscribers: [], steward: null },
      { channel: "nix-config", purpose: "nix-config changes, pins and host rollouts", posts_7d: 12, last_post_at: "2026-11-07T18:48:03.000Z",
        subscribers: ["ares-1", "nix-1", "nix-steward"], steward: "nix-steward" },
    ]);
  });

  // The fleet of every word holds rows the gateway can serve. A Conductor with
  // no session has its name as `title` and the gateway's own name as `host`; a
  // steward's session reads Paused only with its Conductor's `paused_since`
  // (C3.8 row 5); a Stale session has its stall notice among its open items
  // (C3.8 row 6), here before an unread chat of its own; and no session was
  // active after its host's last listing, in this fleet or in C3.7's example.
  it("theFleetOfEveryWordIsOneTheGatewayServes", () => {
    const w = fleetWords();
    const quiet = w.conductors[0]!;
    expect([quiet.name, quiet.session_id, quiet.chat_id, quiet.running]).toEqual(["quiet-steward", null, null, false]);
    expect([quiet.title, quiet.host]).toEqual(["quiet-steward", "hera"]);
    const paused = w.sessions.find((x) => x.status === "paused")!;
    expect([paused.role, paused.conductor, paused.reason.text]).toEqual(["steward", "quiet-steward", "paused since 21:00Z"]);
    expect(quiet.steward!.paused_since).toBe("2026-11-07T21:00:00.000Z");
    expect(quiet.steward!.status).not.toBeNull();
    expect(quiet.steward!.stale).toBe(false);
    const stale = w.sessions.find((x) => x.status === "stale")!;
    // Its open items in hera's order, by `since`: the stall notice, then its unread chat, which its `chat_id` names.
    expect([stale.reason.code, stale.open_items.length, stale.open_items[0]!.startsWith("page:")]).toEqual(["no_progress", 2, true]);
    expect([stale.open_items[1], stale.chat_id]).toEqual(["chat:" + stale.id, "chat:" + stale.id]);
    expect(stale.open_items.every((id) => isItemId(id))).toBe(true);
    expect(w.sessions.length).toBe(12);
    for (const fleet of [w, fleetFull()]) {
      for (const session of fleet.sessions) expect(millis(session.last_activity_at), session.id).toBeLessThanOrEqual(millis(session.as_of));
    }
  });

  // A row out of its form is left out, and the rest shows.
  it("aRowThisBuildCannotReadIsLeftOut", () => {
    const s = decodeFleetSnapshot(fleetBody("fleet-full", (raw) => {
      const sessions = raw.sessions as { [k: string]: JsonValue }[];
      sessions[1]!.positron = "yes";                       // no boolean: the Positron session's row cannot be read
      sessions[4]!.id = "../../v1/pair";                   // no session id: never an identifier of this client's
      (raw.topics as { [k: string]: JsonValue }[])[0]!.channel = "Dev Fleet";
      (raw.hosts as JsonValue[]).push({ host: "nyx" });    // a Host with nothing else
    }));
    expect(s.sessions.map((x) => x.id)).toEqual([IDS.ares, IDS.director, IDS.steward, IDS.clio]);
    expect(s.topics.map((t) => t.channel)).toEqual(["nix-config"]);
    expect(s.hosts.map((h) => h.host)).toEqual(["hera", "andoria-08", "clio"]);
    // The Swift test's own four: a row that is no row at the head of each list.
    let json = fixture("fleet-full");
    json = swap(json, '"sessions": [', '"sessions": [{"id": 7}, ');
    json = swap(json, '"hosts": [', '"hosts": [{"host": "ghost"}, ');
    json = swap(json, '"conductors": [', '"conductors": ["director", ');
    json = swap(json, '"topics": [', '"topics": [{"channel": null}, ');
    const f = decodeFleetSnapshot(parseJson(json));
    expect([f.sessions.length, f.hosts.length, f.conductors.length, f.topics.length]).toEqual([6, 3, 2, 2]);
    expect(f).toEqual(fleetFull());
    // `sources` out of its form dates nothing, which greys its values, and fails nothing.
    const odd = decodeFleetSnapshot(parseJson(swap(json, '"sources": {"', '"sources": 7, "was": {"')));
    expect(odd.sources).toEqual({ conductors: null, stewards: null, channels: null, mail_doctor: null });
    expect([odd.sessions.length, odd.topics.length]).toEqual([6, 2]);
  });

  // C3.7 "Values this build does not know". The Swift reads a role outside
  // its three as nil where it decodes; here every listed value is the string
  // it came as, and what reads it asks the lists.
  it("valuesANewerGatewayAdds", () => {
    let json = fixture("fleet-full");
    json = swap(json, '"status": "idle", "reason": {"code": "at_prompt", "text": "at its prompt"}',
      '"status": "napping", "reason": {"code": "napping", "text": "napping until 15:00"}, "mood": "calm"');
    json = swap(json, '"role": "director", "conductor": "director"', '"role": "overseer", "conductor": "director"');
    json = swap(json, '"doorbell": "ok"', '"doorbell": "silenced"');
    const f = decodeFleetSnapshot(parseJson(json));
    const s = f.sessions[2]!;
    expect([s.status, isKnown(KNOWN.fleetStatus, s.status), s.reason.text]).toEqual(["napping", false, "napping until 15:00"]);
    expect(s.role).toBe("overseer");
    expect(Object.keys(s)).not.toContain("mood");
    expect(f.conductors[1]!.steward!.status!.doorbell).toBe("silenced");
    const steward = decodeStewardDetail(parseJson('{"conductor": ' + BARE_STEWARD + ', "members": [], "decisions": [{"decision": "D-9", '
      + '"at": "2026-11-07T21:40:00.000Z", "q_id": null, "letter": null, "option": "wait", "by": "committee", "who": "the committee"}], "digest": null}'));
    expect(steward.decisions).toEqual([{ decision: "D-9", at: "2026-11-07T21:40:00.000Z", q_id: null, letter: null, option: "wait", by: "committee",
      who: "the committee" }]);
    const detail = decodeSessionDetail(detailWith({ text: "<p>x</p>", format: "html", at: null, truncated: false }));
    expect(detail.last_response).toEqual({ text: "<p>x</p>", format: "html", at: null, truncated: false });
  });

  it("theFrameIsARevisionAndATime", () => {
    expect(decodeFleetFrame(parseJson('{"fleet_rev":13,"at":"2026-11-07T22:10:10.000Z"}'))).toEqual({ fleet_rev: 13, at: "2026-11-07T22:10:10.000Z" });
  });

  // The two examples are C3.7's own, with their dates; the steward's detail is
  // the contracts' members and decisions around a Conductor, which the example
  // there leaves out. The Swift test's rows that cannot be read are added to
  // each list.
  it("theReadsDecodeC37sExamples", () => {
    const row = { id: IDS.andoria, said: "Pushed a59751f: the ledger check now reads both archive formats.", said_at: "2026-11-12T21:39:12.000Z",
      doing: "workflow ledger-check 3/5 \u00B7 6m12s", as_of: "2026-11-12T22:19:40.000Z" };
    expect(decodeSessionsRead(parseJson(READ_EXAMPLE))).toEqual({ sessions: [row], at: "2026-11-12T22:20:05.000Z" });
    expect(decodeSessionsRead(parseJson(swap(READ_EXAMPLE, '"}],', '"}, 7],')))).toEqual({ sessions: [row], at: "2026-11-12T22:20:05.000Z" });
    const detail = decodeSessionDetail(parseJson(DETAIL_EXAMPLE));
    expect(detail).toEqual({
      session: { id: IDS.ares, host: "hera", title: "ares-pipeline", tool: "claude", group: "my-sessions", positron: false, role: null,
        conductor: null, status: "needs_you", reason: { code: "waiting_on_you", text: "1 waiting on you" }, as_of: "2026-11-12T22:20:11.000Z",
        last_activity_at: "2026-11-12T22:08:10.000Z", open_items: ["qna:2b3b5c56de32"], chat_id: null, goal: null, flagged_at: null },
      said: "I compared the two migration files. File (1) only renames columns; file (2) also rewrites the archive index.",
      said_at: "2026-11-12T22:08:09.000Z",
      doing: null,
      last_response: {
        text: "I compared the two migration files. File (1) only renames columns; file (2) also rewrites the archive index.\n\n"
          + "| File | Change | Lock |\n|---|---|---|\n| (1) | renames columns | short |\n| (2) | rewrites the index | about 4 min |\n\n"
          + "Write the migration for file (2) only, or both?",
        format: "markdown", at: "2026-11-12T22:08:09.000Z", truncated: false,
      },
      as_of: "2026-11-12T22:20:12.000Z",
      at: "2026-11-12T22:20:12.000Z",
    });
    // The Swift's own detail has a response with no time, which hera cut.
    const cut = decodeSessionDetail(parseJson(swap(DETAIL_EXAMPLE, '"at": "2026-11-12T22:08:09.000Z", "truncated": false', '"at": null, "truncated": true')));
    expect([cut.session.status, cut.last_response!.format, cut.last_response!.at, cut.last_response!.truncated, cut.at, cut.doing])
      .toEqual(["needs_you", "markdown", null, true, "2026-11-12T22:20:12.000Z", null]);
    const steward = decodeStewardDetail(parseJson('{"conductor": ' + BARE_STEWARD + String.raw`,
 "members": [{"name": "nix-1", "host": "hera", "harness": "claude"}, {"name": "x"}],
 "decisions": [{"decision": "D-7", "at": "2026-11-12T21:40:00.000Z", "q_id": "nix-4", "letter": "A", "option": "pin",
                "by": "john", "who": "John, in my session (pane, Discord or app, not distinguishable)"}],
 "digest": null}`));
    expect(steward).toEqual({
      conductor: { name: "nix-steward", role: "steward", session_id: null, title: null, host: null, topic: "nix-config", text_version: 1, text_ok: true,
        answers_enabled: true, running: false, chat_id: null, steward: null },
      members: [{ name: "nix-1", host: "hera", harness: "claude" }],
      decisions: [{ decision: "D-7", at: "2026-11-12T21:40:00.000Z", q_id: "nix-4", letter: "A", option: "pin", by: "john",
        who: "John, in my session (pane, Discord or app, not distinguishable)" }],
      digest: null,
    });
  });

  // A digest out of its form reads as no digest and fails nothing else of the detail.
  it("aDigestOutOfItsFormReadsAsNoDigest", () => {
    const detail = (digest: string): StewardDetail => decodeStewardDetail(parseJson('{"conductor": ' + BARE_STEWARD
      + ', "members": [{"name": "nix-1", "host": "hera", "harness": "claude"}], "decisions": [{"decision": "D-7", "at": "2026-11-07T21:40:00.000Z", '
      + '"q_id": "nix-4", "letter": "A", "option": "pin", "by": "john", "who": "John"}], "digest": ' + digest + "}"));
    for (const odd of ['{"text": "Digest", "at": null, "truncated": false}', '{"body": "Digest"}', "7", '"Digest"']) {
      const read = detail(odd);
      expect([read.digest, read.members.map((m) => m.name), read.decisions.map((d) => d.decision)], odd).toEqual([null, ["nix-1"], ["D-7"]]);
    }
    expect(detail('{"text": "Digest", "at": "2026-11-07T22:00:00.000Z", "truncated": false}').digest)
      .toEqual({ text: "Digest", at: "2026-11-07T22:00:00.000Z", truncated: false });
    expect(detail("null").digest).toBeNull();
  });

  // A Conductor whose only session is archived arrives with `session_id` null
  // and `running` false, and with a `chat_id` of null, which is made from the
  // session's id. Its row reads `not running` and has no word, no reason and
  // no session to open, and is not grey; a steward's row still opens the
  // steward's detail, and the director's opens nothing.
  it("aConductorWhoseSessionIsArchivedReadsNotRunning", () => {
    const f = fleetFull();
    const clock = readAtT0(f.at);
    for (const [role, name, topic] of [["director", "director", null], ["steward", "nix-steward", "nix-config"]] as const) {
      const c = conductorOf({ name, role, session_id: null, title: name, host: "hera", topic, text_version: null, text_ok: null,
        answers_enabled: false, running: false, chat_id: null, steward: null });
      expect(c, role).toEqual({ name, role, session_id: null, title: name, host: "hera", topic, text_version: null, text_ok: null,
        answers_enabled: false, running: false, chat_id: null, steward: null });
      const row = conductorRow({ conductor: c!, session: null, host: null, sources: f.sources, scannerLastPassAt: f.at, clock, timeZone: LA });
      expect([row.line, row.word, row.reason, row.sessionId, row.grey], role).toEqual(["not running", null, null, null, false]);
      expect(targetOf(c!), role).toEqual(role === "steward" ? { type: "steward", name: "nix-steward" } : null);
    }
  });

  // C3.7 "Times the gateway does not keep": a time the gateway cannot carry
  // arrives as null, in `last_activity_at`, `said_at`, `last_response.at`, a
  // Topic's `last_post_at`, `status.last_post_at` and `paused_since`, and its
  // row is otherwise whole: a session's has no age, a topic's and a steward's
  // read `last post none`, and a said line has no time. A doing line comes cut
  // by the gateway and is kept, and shown by its row, as it stands. The Swift
  // test's lines on what a row then reads stand here since the rows were
  // built; its line on the heading of a last response that carries no time,
  // since the lines were composed.
  it("aTimeTheGatewayDoesNotKeepIsNullAndItsRowIsWhole", () => {
    let json = fixture("fleet-full");
    for (const [stamp, key] of [["2026-11-07T22:08:10.000Z", "last_activity_at"], ["2026-11-06T17:02:44.000Z", "last_post_at"],
      ["2026-11-07T22:00:12.000Z", "last_post_at"]] as const)
      json = swap(json, '"' + key + '": "' + stamp + '"', '"' + key + '": null');
    const f = decodeFleetSnapshot(parseJson(json));
    const whole = fleetFull();
    expect([f.sessions.length, f.topics.length, f.conductors.length]).toEqual([6, 2, 2]);
    expect(f.hosts).toEqual(whole.hosts);
    const clock = readAtT0(f.at);
    // The session: no time of its last activity, so no age, and everything else of its row.
    const ares = f.sessions[0]!, was = whole.sessions[0]!;
    expect([ares.last_activity_at, sameContent(ares, was), ares.as_of]).toEqual([null, true, was.as_of]);
    expect(ares).toEqual({ ...was, last_activity_at: null });
    const row = sessionRow({ session: ares, host: f.hosts[0]!, read: null, readAt: null, clock, timeZone: LA });
    expect([row.age, row.word, row.reason, row.grey]).toEqual([null, "Needs you", "1 waiting on you", false]);
    expect(row.accessibilityLabel).toBe("Needs you, ares-pipeline, on hera, 1 waiting on you");
    // The topic, and the steward's STATUS: `last post none`.
    const topic = f.topics[0]!;
    expect(topic).toEqual({ ...whole.topics[0]!, last_post_at: null });
    expect([topic.last_post_at, topic.posts_7d]).toEqual([null, 3]);
    expect(topicRow({ topic, sources: f.sources, clock, timeZone: LA }).line).toBe("3 posts in 7 days \u00B7 last post none \u00B7 0 members");
    const steward = f.conductors[1]!, status = steward.steward!.status!;
    expect([status.last_post_at, status.tick, steward.steward!.paused_since]).toEqual([null, 15, null]);
    expect(conductorRow({ conductor: steward, session: f.sessions[3]!, host: f.hosts[0]!, sources: f.sources, scannerLastPassAt: null, clock,
      timeZone: LA }).line).toBe("tick 15 \u00B7 open 6 \u00B7 active 2 \u00B7 last post none");
    // The on-screen read and the detail: a said line with no time, and a last response with none.
    const cut = "x".repeat(199) + "\u2026";
    const read = decodeSessionsRead({ sessions: [
      { id: IDS.ares, said: "Done.", said_at: null, doing: null, as_of: AT },
      { id: IDS.andoria, said: null, said_at: null, doing: cut, as_of: null },
    ], at: AT });
    expect(read).toEqual({ sessions: [
      { id: IDS.ares, said: "Done.", said_at: null, doing: null, as_of: AT },
      { id: IDS.andoria, said: null, said_at: null, doing: cut, as_of: null },
    ], at: AT });
    expect(Array.from(read.sessions[1]!.doing ?? "").length).toBe(200);
    // What the rows then read: the said line without a time, and the doing line that hera cut, as it stands and no shorter.
    expect(sessionRow({ session: ares, host: f.hosts[0]!, read: read.sessions[0]!, readAt: read.at, clock, timeZone: LA }).last).toBe('said "Done."');
    const doing = sessionRow({ session: f.sessions[4]!, host: f.hosts[1]!, read: read.sessions[1]!, readAt: read.at, clock, timeZone: LA });
    expect([doing.last, Array.from(doing.last ?? "").length]).toEqual(["doing: " + cut, 207]);
    const detail = decodeSessionDetail(parseJson(String.raw`{"session": {"id": "0a1b2c3d-1794000000", "host": "hera", "title": "ares-pipeline", "tool": "claude", "group": "my-sessions", "positron": false, "role": null, "conductor": null, "status": "needs_you", "reason": {"code": "waiting_on_you", "text": "1 waiting on you"}, "as_of": "2026-11-07T22:20:01.000Z", "last_activity_at": null, "open_items": ["qna:2b3b5c56de32"], "chat_id": null}, "said": "Done.", "said_at": null, "doing": null, "last_response": {"text": "Done.", "format": "markdown", "at": null, "truncated": false}, "as_of": "2026-11-07T22:20:05.000Z", "at": "2026-11-07T22:20:05.000Z"}`));
    expect([detail.session.last_activity_at, detail.said_at, detail.last_response!.at, detail.last_response!.text]).toEqual([null, null, null, "Done."]);
    expect(L.lastResponse(null)).toBe("Last response");
    // A steward paused since a time the gateway does not keep: the key is null, the fields whole.
    const fields = conductorOf({ ...(parseJson(BARE_STEWARD) as JsonObject),
      steward: { status: null, stale: false, paused_since: null, open_questions: ["stq:nix-steward:nix-4"], purpose: null } })!.steward;
    expect(fields).toEqual({ status: null, stale: false, paused_since: null, open_questions: ["stq:nix-steward:nix-4"], purpose: null });
  });

  // The on-screen read, a session's detail and a steward's as the endpoints
  // ask for them (W4, Task 3): the method, the path and the query, with the
  // Swift's own ids in the Swift's order. Its `idempotent` has no counterpart
  // here, where no call says what may be sent again.
  it("theThreeReadsKeepTheirShape", () => {
    const rows = sessionsRead(["0a1b2c3d-1794000000", "7f6e5d4c-1794002400"]);
    expect([rows.method, rows.path, rows.journal]).toEqual(["GET", "/v1/sessions", null]);
    expect(rows.query).toEqual([["ids", "0a1b2c3d-1794000000,7f6e5d4c-1794002400"]]);
    expect(sessionDetail("0a1b2c3d-1794000000").path).toBe("/v1/sessions/0a1b2c3d-1794000000");
    expect([stewardDetail("nix-steward", false).path, stewardDetail("nix-steward", false).query]).toEqual(["/v1/stewards/nix-steward", []]);
    expect(stewardDetail("nix-steward", true).query).toEqual([["digest", "1"]]);
  });

  // C3.8's order, which is the words' precedence, and the wire strings of the other two lists.
  it("theListedValuesKeepTheirWireStrings", () => {
    expect(STATUS_PRECEDENCE).toEqual(["unreachable", "needs_you", "error", "limited", "paused", "stale", "working", "idle", "stopped"]);
    expect([...KNOWN.fleetStatus]).toEqual([...STATUS_PRECEDENCE]);
    expect(KNOWN.fleetStatus.size).toBe(9);
  });

  // The details' rule: a row that differs only in `as_of` and `last_activity_at` has the same content.
  // John's word of 2026-12-04 on a session whose goal was blocked while it read Working: a session's `goal`, where
  // hera knows one. Absent on a gateway that serves none.
  it("aSessionsGoalIsReadWhereItIsServedAndIsNoneWhereItIsAbsentNullOrOutOfForm", () => {
    // C3.7's example fleet with its first session's `goal` as `goal` spells it, as the client reads that session.
    const withGoal = (goal: string): FleetSession => {
      const read = decodeFleetSnapshot(fleetBody("fleet-full", (raw) => {
        const first = (raw["sessions"] as JsonObject[])[0]!;
        first["goal"] = parseJson(goal);
      })).sessions;
      expect(read, goal).toHaveLength(6);
      return read[0]!;
    };
    // C3.7's example serves null for each; and a gateway older than the field sends no key at all.
    expect(fleetFull().sessions.map((one) => one.goal)).toEqual([null, null, null, null, null, null]);
    expect(withGoal("null").goal).toBeNull();
    const older = decodeFleetSnapshot(fleetBody("fleet-full", (raw) => {
      for (const one of raw["sessions"] as JsonObject[]) delete one["goal"];
    })).sessions;
    expect(older.map((one) => [one.id === "" ? null : "kept", one.goal])).toEqual(Array.from({ length: 6 }, () => ["kept", null]));
    // The state as sent, a word this build does not know among them; and the record's own time, null where none is sent or it is no time.
    expect(withGoal('{"state":"blocked","since":"2026-12-04T19:27:00.000Z"}').goal).toEqual({ state: "blocked", since: "2026-12-04T19:27:00.000Z", wait: null });
    expect(withGoal('{"state":"budget_limited","since":null}').goal).toEqual({ state: "budget_limited", since: null, wait: null });
    expect(withGoal('{"state":"something-new"}').goal).toEqual({ state: "something-new", since: null, wait: null });
    expect(withGoal('{"state":"paused","since":"yesterday"}').goal).toEqual({ state: "paused", since: null, wait: null });
    // A wait the goal's own program scheduled (C8.26; CC-153): until when, and when it next looks, null where it has not said. A gateway older
    // than the field sends none, and a null is none; one out of its form reads as none, and the goal's state and time are kept.
    const UNTIL = "2026-12-06T23:00:00.000Z", CHECK = "2026-12-06T22:30:00.000Z";
    expect(withGoal('{"state":"active","since":null,"wait":{"until":"' + UNTIL + '","next_check":"' + CHECK + '"}}').goal).toEqual({ state: "active", since: null, wait: { until: UNTIL, next_check: CHECK } });
    expect(withGoal('{"state":"active","since":null,"wait":{"until":"' + UNTIL + '","next_check":null}}').goal?.wait).toEqual({ until: UNTIL, next_check: null });
    expect(withGoal('{"state":"active","since":null,"wait":{"until":"' + UNTIL + '"}}').goal?.wait).toEqual({ until: UNTIL, next_check: null });
    expect(withGoal('{"state":"active","since":null,"wait":{"until":"' + UNTIL + '","next_check":"soon"}}').goal?.wait).toEqual({ until: UNTIL, next_check: null });
    expect(withGoal('{"state":"active","since":null,"wait":null}').goal).toEqual({ state: "active", since: null, wait: null });
    for (const bad of ['"soon"', '{"until":"at three"}', '{"next_check":"' + CHECK + '"}', "[]", "7"])
      expect(withGoal('{"state":"active","since":"2026-12-04T19:27:00.000Z","wait":' + bad + "}").goal, bad).toEqual({ state: "active", since: "2026-12-04T19:27:00.000Z", wait: null });
    // Out of its form it reads as none, and the session is kept with everything else of it.
    for (const bad of ['"blocked"', '{"since":null}', '{"state":7}', "[]"]) {
      const kept = withGoal(bad);
      expect([kept.id, kept.status, kept.goal], bad).toEqual([IDS.ares, "needs_you", null]);
    }
  });

  // John's J272 (CC-248): since when a session is flagged, null while it is not and from a gateway before the flag. A value out of its form reads as
  // none, and the session is kept.
  it("sinceWhenASessionIsFlaggedIsReadAndCostsNoSessionItsRow", () => {
    const withFlag = (flagged: JsonValue | undefined): FleetSession[] => decodeFleetSnapshot(fleetBody("fleet-full", (raw) => {
      const first = (raw["sessions"] as JsonObject[])[0]!;
      if (flagged === undefined) delete first["flagged_at"];
      else first["flagged_at"] = flagged;
    })).sessions;
    expect(fleetFull().sessions.map((one) => one.flagged_at)).toEqual([null, null, null, null, null, null]);
    expect(withFlag("2026-12-23T22:02:00.000Z")[0]!.flagged_at).toBe("2026-12-23T22:02:00.000Z");
    for (const none of [undefined, null, "yesterday", true, 7]) {
      const read = withFlag(none);
      expect([read.length, read[0]!.id, read[0]!.flagged_at], String(none)).toEqual([6, IDS.ares, null]);
    }
  });

  it("aSessionsContentIsEveryFieldButItsTwoAges", () => {
    const a = fleetFull().sessions[0]!;
    expect(sameContent(a, { ...a, as_of: AT, last_activity_at: null })).toBe(true);
    for (const change of [{ status: "idle" }, { reason: { code: "at_prompt", text: "at its prompt" } }, { title: "x" }, { open_items: [] },
      { chat_id: "chat:" + IDS.ares }, { positron: true }, { role: "conductor" }, { host: "clio" }] as Partial<FleetSession>[])
      expect(sameContent(a, { ...a, ...change }), JSON.stringify(change)).toBe(false);
    // The Swift test's own, on the steward's session.
    const s = fleetFull().sessions[3]!;
    const aged: FleetSession = { ...s, as_of: "2026-11-07T22:20:11.000Z", last_activity_at: null };
    expect(aged).not.toEqual(s);
    expect([sameContent(aged, s), sameContent(s, aged)]).toEqual([true, true]);
    const changes: Partial<FleetSession>[] = [
      { id: "x" }, { host: "clio" }, { title: null }, { tool: "pi" }, { group: null }, { positron: true }, { role: null }, { conductor: null },
      { status: "idle" }, { reason: { ...s.reason, text: "2 waiting on you" } }, { reason: { ...s.reason, code: "menu_open" } }, { open_items: [] },
      { chat_id: null }, { flagged_at: "2026-12-23T22:02:00.000Z" },
    ];
    changes.forEach((change, n) => expect(sameContent({ ...s, ...change }, s), "change " + n).toBe(false));
    // Every key a session has but the two ages is content, so that a key added later is not passed over; and the open items in their order.
    for (const key of Object.keys(s)) {
      const other = { ...s, [key]: key === "positron" ? true : key === "reason" ? { code: "x", text: "x" } : key === "open_items" ? ["x"]
        : key === "goal" ? { state: "x", since: null, wait: null } : "x" };
      expect(sameContent(other, s), key).toBe(key === "as_of" || key === "last_activity_at");
    }
    // A goal's state and its time are content too, its coming and its going among them.
    const blocked: FleetSession = { ...s, goal: { state: "blocked", since: "2026-12-04T19:27:00.000Z", wait: null } };
    expect([sameContent(blocked, { ...blocked, goal: { state: "blocked", since: "2026-12-04T19:27:00.000Z", wait: null } }), sameContent(blocked, s), sameContent(s, blocked),
      sameContent(blocked, { ...blocked, goal: { state: "paused", since: "2026-12-04T19:27:00.000Z", wait: null } }), sameContent(blocked, { ...blocked, goal: { state: "blocked", since: null, wait: null } })])
      .toEqual([true, false, false, false, false]);
    // And so is its wait: its coming, its going, until when and when it next looks.
    const wait = { until: "2026-12-06T23:00:00.000Z", next_check: "2026-12-06T22:30:00.000Z" };
    const waiting: FleetSession = { ...s, goal: { state: "active", since: null, wait } };
    expect([sameContent(waiting, { ...waiting, goal: { state: "active", since: null, wait: { ...wait } } }), sameContent(waiting, { ...waiting, goal: { state: "active", since: null, wait: null } }),
      sameContent({ ...waiting, goal: { state: "active", since: null, wait: null } }, waiting), sameContent(waiting, { ...waiting, goal: { state: "active", since: null, wait: { ...wait, until: "2026-12-06T23:30:00.000Z" } } }),
      sameContent(waiting, { ...waiting, goal: { state: "active", since: null, wait: { ...wait, next_check: null } } })]).toEqual([true, false, false, false, false]);
    const two = fleetWords().sessions.find((x) => x.open_items.length === 2)!;
    expect(sameContent(two, { ...two, open_items: [...two.open_items].reverse() })).toBe(false);
    expect(sameContent(two, { ...two, open_items: [...two.open_items] })).toBe(true);
  });
});

// A session's detail of the sample's waiting session, with `response` as its last response.
function detailWith(response: JsonValue): JsonValue {
  return { ...(detailBody(IDS.ares) as JsonObject), last_response: response };
}

describe("WireModelsContractTests.swift", () => {
  // The pane's answer whole, and two Conductors with every field in its
  // place. The Swift reads its Conductors off a snapshot that holds nothing
  // else, an older gateway's, and a revision of null; here they stand in a
  // snapshot with its four lists, a Conductor without `text_ok` or `steward`
  // reads null for each (C0.2), and a snapshot with no revision is none.
  it("thePaneAndTheFleetKeepEveryField", () => {
    const pane = decodePane(parseJson(String.raw`
{"session_id": "c3d4e5f6-1794010000", "text": "$ make test\nok  42 tests", "captured_at": "2026-11-07T22:20:05.000Z", "lines": 2}
`));
    expect(pane).toEqual({ session_id: "c3d4e5f6-1794010000", text: "$ make test\nok  42 tests", captured_at: "2026-11-07T22:20:05.000Z", lines: 2 });
    const conductors = String.raw`[
  {"name": "director", "role": "director", "session_id": "0d1e2c3f-1793990000", "title": "director", "host": "hera",
   "topic": null, "text_version": null, "answers_enabled": false, "running": true, "chat_id": null},
  {"name": "nix-steward", "role": "steward", "session_id": "5e6f7a8b-1794003600", "title": "nix", "host": "andoria-08",
   "topic": "nix", "text_version": 2, "answers_enabled": true, "running": false, "chat_id": "chat:5e6f7a8b-1794003600"}]`;
    const whole = (rev: string): JsonValue =>
      parseJson('{"fleet_rev": ' + rev + ', "at": "2026-11-07T22:20:00.000Z", "hosts": [], "sessions": [], "conductors": ' + conductors + ', "topics": []}');
    const expected: FleetSnapshot = {
      fleet_rev: 4, at: "2026-11-07T22:20:00.000Z", sources: { conductors: null, stewards: null, channels: null, mail_doctor: null }, hosts: [],
      sessions: [],
      conductors: [
        { name: "director", role: "director", session_id: "0d1e2c3f-1793990000", title: "director", host: "hera", topic: null, text_version: null,
          text_ok: null, answers_enabled: false, running: true, chat_id: null, steward: null },
        { name: "nix-steward", role: "steward", session_id: "5e6f7a8b-1794003600", title: "nix", host: "andoria-08", topic: "nix", text_version: 2,
          text_ok: null, answers_enabled: true, running: false, chat_id: "chat:5e6f7a8b-1794003600", steward: null },
      ],
      topics: [],
    };
    expect(decodeFleetSnapshot(whole("4"))).toEqual(expected);
    expect(refusal(() => decodeFleetSnapshot(whole("null"))).message).toBe("valueNotFound at fleet_rev");
  });
});

describe("SideModelsTests.swift", () => {
  // The Swift test's first half, on the snapshot it reads: the director is
  // among its Conductors. Its second half is the router review's, held by
  // `theSamplesReviewOffersItsHeadAndTheApprovalIsTaken` of
  // test/core/side/review.test.ts, the name standing once in the suite.
  it("conductorsAndReviews", () => {
    expect(fleetFull().conductors.map((c) => c.name)).toContain("director");
  });
});

describe("the plan's own cases", () => {
  // C3.7 "An older gateway" is not this client's: the gateway that serves the page serves the fleet whole.
  it("anOlderGatewaysFleetDoesNotDecode", () => {
    let thrown: unknown; try { decodeFleetSnapshot(parseJson(fixture("fleet-slice1"))); } catch (e) { thrown = e; }
    expect(thrown).toBeInstanceOf(DecodeError);                // the sample holds fleet_rev, at and conductors alone
    expect((thrown as DecodeError).kind).toBe("keyNotFound");
    expect(["hosts", "sessions", "topics"]).toContain((thrown as DecodeError).path);
    // The empty fleet of the Swift test's second half is a fleet: no list is missing.
    expect(decodeFleetSnapshot(parseJson('{"fleet_rev": 1, "at": "2026-11-07T22:20:00.000Z", "sources": null, "hosts": [], "sessions": [], "conductors": [], "topics": []}')))
      .toEqual({ fleet_rev: 1, at: "2026-11-07T22:20:00.000Z", sources: { conductors: null, stewards: null, channels: null, mail_doctor: null },
        hosts: [], sessions: [], conductors: [], topics: [] });
  });

  it("aSnapshotWithoutARequiredKeyDoesNotDecode", () => {
    for (const key of ["fleet_rev", "at", "hosts", "sessions", "conductors", "topics"]) {
      expect(refusal(() => decodeFleetSnapshot(fleetBody("fleet-full", (raw) => { delete raw[key]; }))).message, key).toBe("keyNotFound at " + key);
      expect(refusal(() => decodeFleetSnapshot(fleetBody("fleet-full", (raw) => { raw[key] = null; }), "fleet")).message, key)
        .toBe("valueNotFound at fleet." + key);
    }
    expect(refusal(() => decodeFleetSnapshot(fleetBody("fleet-full", (raw) => { raw["sessions"] = {}; }))).message).toBe("typeMismatch at sessions");
    expect(refusal(() => decodeFleetSnapshot([])).message).toBe("typeMismatch");
    expect(refusal(() => decodeFleetSnapshot(null)).message).toBe("valueNotFound");
    // The reads: a list or a clock that is missing refuses the read, and a detail with no session or no Conductor is none.
    expect(refusal(() => decodeSessionsRead({ at: AT })).message).toBe("keyNotFound at sessions");
    expect(refusal(() => decodeSessionsRead({ sessions: [] })).message).toBe("keyNotFound at at");
    expect(refusal(() => decodeSessionDetail({ ...(detailBody(IDS.ares) as JsonObject), session: null })).message).toBe("valueNotFound at session");
    expect(refusal(() => decodeSessionDetail({ ...(detailBody(IDS.ares) as JsonObject), at: null }, "detail")).message).toBe("valueNotFound at detail.at");
    for (const key of ["conductor", "members", "decisions"]) {
      const body = stewardBody("nix-steward") as JsonObject;
      delete body[key];
      expect(refusal(() => decodeStewardDetail(body)).message, key).toBe("keyNotFound at " + key);
    }
    for (const key of ["session_id", "text", "captured_at", "lines"]) {
      const body = paneBody(IDS.ares) as JsonObject;
      delete body[key];
      expect(refusal(() => decodePane(body, "pane")).message, key).toBe("keyNotFound at pane." + key);
    }
  });

  // A timestamp is checked where it is decoded (C0.3): one out of its form
  // costs its row in a list, and the whole of an answer that it stamps.
  it("aTimeOutOfItsFormIsNoTime", () => {
    const s = decodeFleetSnapshot(fleetBody("fleet-full", (raw) => {
      rowsOf(raw, "sessions")[0]!["as_of"] = "2026-11-07 22:20:01";
      rowsOf(raw, "sessions")[1]!["last_activity_at"] = "now";
      rowsOf(raw, "hosts")[1]!["since"] = "2026-11-07T16:00:03Z";
      rowsOf(raw, "topics")[0]!["last_post_at"] = "none";
      (rowsOf(raw, "conductors")[1]!["steward"] as JsonObject)["paused_since"] = "21:00Z";
      (raw["sources"] as JsonObject)["channels"] = { period_s: 60, as_of: "2026-02-30T00:00:00.000Z" };
    }));
    expect(s.sessions.map((x) => x.id)).toEqual([IDS.director, IDS.steward, IDS.andoria, IDS.clio]);
    expect(s.hosts.map((h) => h.host)).toEqual(["hera", "clio"]);
    expect(s.topics.map((t) => t.channel)).toEqual(["nix-config"]);
    expect(s.conductors.map((c) => c.name)).toEqual(["director"]);
    expect(s.sources.channels).toBeNull();
    const reads = readsBody([IDS.andoria, IDS.ares]) as JsonObject;
    expect(refusal(() => decodeSessionsRead({ ...reads, at: "now" }, "read")).message).toBe("dataCorrupted at read.at");
    (rowsOf(reads, "sessions")[0]!)["said_at"] = "21:39";
    expect(decodeSessionsRead(reads).sessions.map((r) => r.id)).toEqual([IDS.ares]);
    for (const key of ["at", "as_of", "said_at"])
      expect(refusal(() => decodeSessionDetail({ ...(detailBody(IDS.ares) as JsonObject), [key]: "14:20" })).message, key).toBe("dataCorrupted at " + key);
    const response = { text: "Done.", format: "markdown", at: "14:20", truncated: false };
    expect(refusal(() => decodeSessionDetail(detailWith(response))).message).toBe("dataCorrupted at last_response.at");
    const steward = stewardBody("nix-steward", true) as JsonObject;
    (rowsOf(steward, "decisions")[0]!)["at"] = "21:40";
    expect(decodeStewardDetail(steward).decisions.map((d) => d.decision)).toEqual(["D-6"]);
    expect(refusal(() => decodePane(paneBody(IDS.ares, "$ ls", "14:20:05"))).message).toBe("dataCorrupted at captured_at");
  });

  it("aValueOutsideTheListsIsKeptAsSent", () => {
    const s = fleetWords();
    expect(s.sessions.find((x) => x.title === "w-new")!.status).toBe("napping");
    expect(s.sessions.find((x) => x.title === "w-new")!.reason).toEqual({ code: "napping", text: "napping until 15:00" });
  });

  it("theThreeReadsAndThePaneDecodeAsServed", () => {
    const reads = decodeSessionsRead(readsBody([IDS.andoria, IDS.ares, IDS.steward]));
    expect(reads.at).toBe(AT);
    expect(reads.sessions.map((r) => [r.id, r.doing])).toEqual([[IDS.andoria, "workflow ledger-check 3/5 \u00B7 6m12s"], [IDS.ares, null], [IDS.steward, null]]);
    const detail = decodeSessionDetail(detailBody(IDS.steward));
    expect([detail.session.id, detail.doing, detail.last_response!.format, detail.last_response!.truncated]).toEqual([IDS.steward, "watcher armed", "markdown", false]);
    const steward = decodeStewardDetail(stewardBody("nix-steward", true));
    expect(steward.members).toEqual([{ name: "nix-1", host: "hera", harness: "claude" }, { name: "ares-1", host: "andoria-08", harness: "claude" }]);
    expect(steward.decisions.map((d) => [d.decision, d.q_id, d.letter, d.by])).toEqual([["D-7", "nix-4", "A", "john"], ["D-6", null, null, "default"]]);
    expect(steward.digest).toEqual({ text: "# Digest\n\n- nix-4 is open: pin or float.\n- Two workers idle.", at: "2026-11-07T22:00:00.000Z", truncated: false });
    expect(decodeStewardDetail(stewardBody("nix-steward")).digest).toBeNull();
    expect(decodePane(paneBody(IDS.ares))).toEqual({ session_id: IDS.ares, text: "$ make test\nok  42 tests", captured_at: AT, lines: 2 });
  });

  it("aDecodingErrorOfTheFleetNamesNoValue", () => {
    const raw = fleetBody("fleet-full", (r) => { r.at = "SECRET TITLE"; });
    let thrown: unknown; try { decodeFleetSnapshot(raw, "fleet"); } catch (e) { thrown = e; }
    expect((thrown as DecodeError).message).toBe("dataCorrupted at fleet.at");
    expect(String(thrown)).not.toContain("SECRET");
  });

  // Every identifier that later reaches a request's path or history.state has
  // passed its pattern where it was decoded (C0.5): a session's id, a
  // steward's name and a topic's channel. One that has not costs its row in a
  // list, and the whole of an answer that is about it alone.
  it("everyIdentifierIsCheckedAtTheDecoder", () => {
    for (const id of ["../../v1/pair", "0A1B2C3D-1794000000", IDS.ares + "\n", "", "0a1b2c3d", "chat:" + IDS.ares]) {
      const s = decodeFleetSnapshot(fleetBody("fleet-full", (raw) => { rowsOf(raw, "sessions")[0]!["id"] = id; }));
      expect(s.sessions.map((x) => x.id), JSON.stringify(id)).toEqual([IDS.positron, IDS.director, IDS.steward, IDS.andoria, IDS.clio]);
      expect(refusal(() => decodePane(paneBody(id), "pane")).message, JSON.stringify(id)).toBe("dataCorrupted at pane.session_id");
      const detail = detailBody(IDS.ares) as JsonObject;
      (detail["session"] as JsonObject)["id"] = id;
      expect(refusal(() => decodeSessionDetail(detail)).message, JSON.stringify(id)).toBe("dataCorrupted at session.id");
    }
    for (const name of ["Nix Steward", "nix", "../director", "nix-steward\n", "-steward"]) {
      const s = decodeFleetSnapshot(fleetBody("fleet-full", (raw) => { rowsOf(raw, "conductors")[1]!["name"] = name; }));
      expect(s.conductors.map((c) => c.name), JSON.stringify(name)).toEqual(["director"]);
      const detail = stewardBody("nix-steward") as JsonObject;
      (detail["conductor"] as JsonObject)["name"] = name;
      expect(refusal(() => decodeStewardDetail(detail)).message, JSON.stringify(name)).toBe("dataCorrupted at conductor.name");
    }
    for (const channel of ["Dev Fleet", "a--b", "nix-", "+nix-config", "", "a/b", "x".repeat(65)]) {
      const s = decodeFleetSnapshot(fleetBody("fleet-full", (raw) => { rowsOf(raw, "topics")[1]!["channel"] = channel; }));
      expect(s.topics.map((t) => t.channel), JSON.stringify(channel)).toEqual(["fleet"]);
    }
    // No word of a refused identifier is in what the refusal says.
    expect(String(refusal(() => decodePane(paneBody("../../v1/pair"))))).not.toContain("pair");
  });

  // What may be null, and what costs its row: each of the four sources is
  // read alone; a Conductor's `steward` and a steward's `status` may be null
  // or missing, and one that is there and cannot be read costs its Conductor.
  it("aSourceIsReadAloneAndAStewardThatCannotBeReadCostsItsConductor", () => {
    const odd = decodeFleetSnapshot(fleetBody("fleet-full", (raw) => {
      const sources = raw["sources"] as JsonObject;
      sources["channels"] = 7;
      sources["stewards"] = { period_s: "ten", as_of: null };
      sources["mail_doctor"] = null;
      delete sources["conductors"];
    }));
    expect(odd.sources).toEqual({ conductors: null, stewards: null, channels: null, mail_doctor: null });
    const part = decodeFleetSnapshot(fleetBody("fleet-full", (raw) => { (raw["sources"] as JsonObject)["channels"] = { period_s: 60 }; }));
    expect(part.sources.channels).toEqual({ period_s: 60, as_of: null, truncated: null });
    expect(part.sources.stewards).toEqual({ period_s: 10, as_of: "2026-11-07T22:20:01.000Z", truncated: null });
    for (const absent of [null, undefined]) {
      const none = decodeFleetSnapshot(fleetBody("fleet-full", (raw) => { if (absent === null) raw["sources"] = null; else delete raw["sources"]; }));
      expect(none.sources).toEqual({ conductors: null, stewards: null, channels: null, mail_doctor: null });
      expect(none.sessions.length).toBe(6);
    }
    const steward = parseJson(fixture("fleet-full")) as JsonObject;
    const nix = rowsOf(steward, "conductors")[1]!;
    const fields = nix["steward"] as JsonObject;
    expect(conductorOf({ ...nix, steward: { ...fields, status: null } })!.steward!.status).toBeNull();
    const without = { ...nix };
    delete without["steward"];
    expect(conductorOf(without)!.steward).toBeNull();
    expect(conductorOf({ ...nix, steward: { ...fields, stale: "no" } })).toBeUndefined();
    expect(conductorOf({ ...nix, steward: { ...fields, status: { ...(fields["status"] as JsonObject), tick: "15" } } })).toBeUndefined();
    expect(conductorOf({ ...nix, steward: 7 })).toBeUndefined();
  });

  // The fleet, the on-screen read and a steward's detail are read part by
  // part (C0.2): a number that is no safe integer and a string with half of a
  // surrogate pair cost the row that holds them, and under a key no reader
  // takes they cost nothing. A Session has no number of its own, so the
  // number stands where its time is read, and under a key no reader takes.
  it("anUnsafeNumberOrALoneSurrogateCostsOnlyItsRow", () => {
    const marked = JSON.stringify(fleetBody("fleet-full", (raw) => {
      const sessions = rowsOf(raw, "sessions");
      sessions[1]!["mood"] = "@BIG@";                        // the Positron session: a key no reader takes
      sessions[2]!["title"] = "@LONE@";                      // the director's session
      sessions[4]!["last_activity_at"] = "@BIG@";            // andoria-08's session
      rowsOf(raw, "hosts")[1]!["host"] = "@LONE@";           // andoria-08
      rowsOf(raw, "hosts")[2]!["listed"] = "@BIG@";          // clio
      rowsOf(raw, "topics")[0]!["posts_7d"] = "@BIG@";       // fleet
      rowsOf(raw, "conductors")[1]!["text_version"] = "@BIG@";
    }));
    const text = marked.replaceAll('"@BIG@"', "9007199254740993").replaceAll('"@LONE@"', '"\\ud800"');
    expect(text).not.toBe(marked);
    expect(refusal(() => parseJson(text)).message).toBe("dataCorrupted");
    const s = decodeFleetSnapshot(parseJsonByParts(text));
    expect(s.sessions.map((x) => x.id)).toEqual([IDS.ares, IDS.positron, IDS.steward, IDS.clio]);
    expect(s.hosts.map((h) => h.host)).toEqual(["hera"]);
    expect(s.topics.map((t) => t.channel)).toEqual(["nix-config"]);
    expect(s.conductors.map((c) => c.name)).toEqual(["director"]);
    // A read's row and a steward's member and decision alike.
    const reads = JSON.stringify(readsBody([IDS.andoria, IDS.ares, IDS.steward])).replace('"said":"Pushed', '"said":"\\udc00Pushed');
    expect(decodeSessionsRead(parseJsonByParts(reads)).sessions.map((r) => r.id)).toEqual([IDS.ares, IDS.steward]);
    const detail = JSON.stringify(stewardBody("nix-steward", true)).replace('"name":"nix-1"', '"name":"nix-\\ud800"').replace('"option":"pin"', '"option":"pin\\udfff"');
    const steward = decodeStewardDetail(parseJsonByParts(detail));
    expect([steward.members.map((m) => m.name), steward.decisions.map((d) => d.decision)]).toEqual([["ares-1"], ["D-6"]]);
  });

  // C0.4: nothing here normalizes, trims or escapes a pane's text again, so a
  // combining mark, an astral character, U+2028 and Markdown stay as they
  // came: the lines of the Swift's `textStaysAsReceived` on the pane's answer.
  // A text with half of a surrogate pair is none of the wire's, and refused.
  it("aPanesTextIsKeptAsItCame", () => {
    const text = "e\u0301 \u{1F600} line\u2028break **x** _y_ `z` [a](b)  ";
    expect(text.normalize("NFC")).not.toBe(text);
    expect(text.trim()).not.toBe(text);
    const pane = decodePane(parseJson(JSON.stringify(paneBody("c3d4e5f6-1794010000", text))));
    expect(pane.text).toBe(text);
    expect(Array.from(pane.text)).toEqual(Array.from(text));
    expect(refusal(() => decodePane(paneBody(IDS.ares, "$ make\ud800"), "pane")).message).toBe("dataCorrupted at pane.text");
  });

  // W7's Task 26 (W4's parked `a lenient reader for pane text that holds a
  // lone surrogate`): hera's sanitizer serves none (C0.4), but a pane that
  // held one was a body the strict reader refused whole, so that the pane
  // read the offline line at every poll while hera was live. The pane's
  // answer alone is read with the reader's one option: each lone surrogate
  // of a string is U+FFFD, the mark a pane's drawing gives it anyway, and
  // everything else of the text is as it came. A pair is one character, and
  // stays.
  it("aPaneThatHoldsALoneSurrogateIsRead", () => {
    const body = (text: string): string => '{"session_id":"' + IDS.ares + '","text":"' + text + '","captured_at":"' + AT + '","lines":2}';
    const read = (text: string): string => decodePane(parseJson(body(text), { loneSurrogates: "replace" })).text;
    expect(read("$ make\\ud800\\nok \\udfff\\ud83d")).toBe("$ make\uFFFD\nok \uFFFD\uFFFD");
    expect(read("a\\udc00\\ud800b")).toBe("a\uFFFD\uFFFDb");                    // a low one before a high one is two alone
    expect(read("e\\u0301 \\ud83d\\ude00 **x**  ")).toBe("e\u0301 \u{1F600} **x**  ");  // a pair, a combining mark and the spaces stay as they came
    // The endpoint is the one that asks for it, and the client reads its answer so.
    expect(pane(IDS.ares).parse).toEqual({ loneSurrogates: "replace" });
    // What else the wire does not carry is still refused: a number that is no safe integer, a key with a lone surrogate, and text that is not JSON.
    for (const torn of [body("ok").replace('"lines":2', '"lines":2.5'), body("ok").replace('"lines":2', '"lines":2,"\\ud800":1'), body("ok").slice(1)])
      expect(refusal(() => parseJson(torn, { loneSurrogates: "replace" })).message, torn).toBe("dataCorrupted");
  });

  // Every other answer is read as before: the strict reader refuses a
  // document that holds a lone surrogate, and no other call of the fleet's,
  // nor any call at all, asks for the option.
  it("everyOtherAnswerStillRefusesOne", () => {
    const torn = '{"session_id":"' + IDS.ares + '","text":"$ make\\ud800","captured_at":"' + AT + '","lines":2}';
    expect(refusal(() => parseJson(torn)).message).toBe("dataCorrupted");
    const detail = swap(JSON.stringify({ ...(detailBody(IDS.ares) as JsonObject), doing: "cut HALF" }), "HALF", "\\ud83d");
    expect(refusal(() => decodeSessionDetail(parseJson(detail))).message).toBe("dataCorrupted");
    // Read with the pane's option, the same document is a detail like any other: the option is the reader's, and no decoder's.
    expect(decodeSessionDetail(parseJson(detail, { loneSurrogates: "replace" })).doing).toBe("cut \uFFFD");
    for (const [name, endpoint] of [["fleet", fleet()], ["sessionsRead", sessionsRead([IDS.ares])], ["sessionDetail", sessionDetail(IDS.ares)],
      ["stewardDetail", stewardDetail("nix-steward", true)], ["typeDigest", typeDigest("nix-steward", 3000)], ["startChat", startChat(IDS.ares)],
      ["readItem", readItem("qna:0123456789ab")], ["history", history({})], ["openItems", openItems()]] as const)
      expect(endpoint.parse, name).toBeUndefined();
    // The option is named once in the client's sources: at the pane's call.
    const sources = ["net/endpoints.ts", "net/client.ts", "net/sse.ts", "side/pane.ts", "side/fleetModel.ts", "app/session.ts"].map((file) => readText("src/core/" + file));
    expect(sources.map((text) => text.match(/loneSurrogates: "replace"/g)?.length ?? 0)).toEqual([1, 0, 0, 0, 0, 0]);
  });

  // The samples as the bodies hera would serve (test/support/fleetSamples.ts), by their rules.
  it("theSampleBodiesFollowTheirRules", () => {
    // The on-screen read lists the ids the sample holds, in the order asked, and names no shell, monitor or watcher (C11.9).
    expect(readsBody([IDS.director, IDS.clio, "ffffffff-1", IDS.steward])).toEqual({ sessions: [
      { id: IDS.clio, said: "Translated chapter 3.", said_at: null, doing: null, as_of: "2026-11-07T20:13:00.000Z" },
      { id: IDS.steward, said: "Asked nix-4 on +nix-config; waiting for the answer.", said_at: "2026-11-07T22:11:00.000Z", doing: null, as_of: AT },
    ], at: AT });
    expect(readsBody(["e0000001-1794100000", "e0000008-1794100000"], "2026-11-07T22:21:00.000Z")).toEqual({ sessions: [
      { id: "e0000001-1794100000", said: null, said_at: null, doing: "agent: read the menu", as_of: null },
      { id: "e0000008-1794100000", said: null, said_at: null, doing: null, as_of: "2026-11-07T22:21:00.000Z" },
    ], at: "2026-11-07T22:21:00.000Z" });
    // A detail is its sample's row, with the doing line whatever its kind; a session the reads' sample does not hold said nothing.
    const watcher = decodeSessionDetail(detailBody("e0000007-1794100000", "2026-11-07T22:21:00.000Z"));
    expect([watcher.session.title, watcher.doing, watcher.as_of, watcher.at])
      .toEqual(["w-idle", "watcher armed", "2026-11-07T22:21:00.000Z", "2026-11-07T22:21:00.000Z"]);
    const director = decodeSessionDetail(detailBody(IDS.director));
    expect(director).toEqual({ session: fleetFull().sessions[2], said: null, said_at: null, doing: null, last_response: null, as_of: AT, at: AT });
    expect(() => detailBody("ffffffff-1")).toThrow("no sample lists the session");
    // A steward's detail is its Conductor of the sample that lists it; the quiet steward's sample holds no digest of its own.
    const quiet = decodeStewardDetail(stewardBody("quiet-steward", true));
    expect([quiet.conductor.name, quiet.conductor.steward!.paused_since, quiet.members, quiet.decisions, quiet.digest])
      .toEqual(["quiet-steward", "2026-11-07T21:00:00.000Z", [], [], null]);
    expect(decodeStewardDetail(stewardBody("nix-steward", true)).conductor).toEqual(fleetFull().conductors[1]);
    expect(() => stewardBody("ops-steward")).toThrow("no sample lists the steward");
    expect(paneBody(IDS.clio, "$ ls", "2026-11-07T22:20:07.000Z")).toEqual({ session_id: IDS.clio, text: "$ ls", captured_at: "2026-11-07T22:20:07.000Z", lines: 2 });
    // Each body is read anew, so that a test's change is its own.
    fleetBody("fleet-full", (raw) => { raw["fleet_rev"] = 99; });
    expect(fleetFull().fleet_rev).toBe(12);
    expect(fleetWords().fleet_rev).toBe(30);
    expect(IDS).toEqual({ ares: "0a1b2c3d-1794000000", positron: "9b8a7c6d-1794005000", director: "3c4d5e6f-1794001200",
      steward: "5e6f7a8b-1794003600", andoria: "7f6e5d4c-1794002400", clio: "1a2b3c4d-1794000600" });
  });
});
