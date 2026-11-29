// The fleet's six calls as the endpoints build them (C3.2's snapshot,
// on-screen read and pane, C3.4's Digest, C3.7's two details): what goes to
// hera, under which key, and how the answer is read; and that no session's id
// and no steward's name reaches a path, a query or a body out of its form.
// The chat that the Fleet opens with a session is W3's `startChat`, whose
// own tests are in endpoints.test.ts; the lines the dashboard's plan wrote
// for it are kept here on that function. The rows of these calls in the
// Swift's table of every call are in endpoints.test.ts, in the block named
// for the Swift file, and the Swift's case on the shape of the three reads
// is in test/core/wire/fleet.test.ts, in the block named for
// FleetWireContractTests.swift: this file holds the plan's own cases only.
// No test reaches a network: where a call is made, fetch is the scripted
// stand-in.
import { describe, expect, it } from "vitest";
import { canonicalBytes } from "../../../src/core/canonical";
import { encodeQuery } from "../../../src/core/crypto/query";
import { GatewayClient, GatewayError } from "../../../src/core/net/client";
import { SESSIONS_LIMIT, fleet, pane, sessionDetail, sessionsRead, startChat, stewardDetail, typeDigest } from "../../../src/core/net/endpoints";
import type { Endpoint } from "../../../src/core/net/endpoints";
import type { JsonObject } from "../../../src/core/wire/json";
import { TestClock } from "../../support/clock";
import { AT, IDS, detailBody, fleetBody, paneBody, readsBody, stewardBody } from "../../support/fleetSamples";
import { GENERATOR_B64URL, scalarOneKey } from "../../support/keys";
import { ScriptedFetch } from "../../support/scriptedFetch";

const text = (e: Endpoint<unknown>): string => new TextDecoder().decode(canonicalBytes(e.body));

const ORIGIN = "http://127.0.0.1:7444";
const HOLD = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b";
// The id the Digest is built under here (C3.1's `write_id`; W7's Task 8).
const W = "9b2d6f4e-1a3c-4e5f-8a7b-6c5d4e3f2a1b";

// `count` session ids of C0.5's form, each its own.
const sessionIds = (count: number): string[] => Array.from({ length: count }, (_, i) => "a".repeat(8) + "-" + String(1794000000 + i));

// The RangeError a call is refused with before it is built; anything else fails the test.
function outOfForm(build: () => unknown): RangeError {
  try {
    build();
  } catch (error) {
    if (error instanceof RangeError) return error;
    throw error;
  }
  throw new Error("it was built");
}

describe("the plan's own cases", () => {
  it("theFleetsCallsAreC37s", () => {
    expect([fleet().method, fleet().path, fleet().query, fleet().body, fleet().signWith, fleet().journal]).toEqual(["GET", "/v1/fleet", [], null, "sig", null]);
    const rows = sessionsRead([IDS.andoria, IDS.ares]);
    expect([rows.method, rows.path, encodeQuery(rows.query)]).toEqual(["GET", "/v1/sessions", "ids=" + IDS.andoria + "," + IDS.ares]);
    expect(sessionDetail(IDS.ares).path).toBe("/v1/sessions/" + IDS.ares);
    expect([stewardDetail("nix-steward", false).path, stewardDetail("nix-steward", false).query]).toEqual(["/v1/stewards/nix-steward", []]);
    expect(encodeQuery(stewardDetail("nix-steward", true).query)).toBe("digest=1");
    expect([pane(IDS.ares).method, pane(IDS.ares).path]).toEqual(["GET", "/v1/sessions/" + IDS.ares + "/pane"]);
    expect([typeDigest("nix-steward", 3000, W).method, typeDigest("nix-steward", 3000, W).path, text(typeDigest("nix-steward", 3000, W))])
      .toEqual(["POST", "/v1/stewards/nix-steward/digest", '{"hold_ms":3000,"write_id":"' + W + '"}']);
    expect([startChat(IDS.ares, W).method, startChat(IDS.ares, W).path, text(startChat(IDS.ares, W))])
      .toEqual(["POST", "/v1/chats", '{"session":"' + IDS.ares + '","write_id":"' + W + '"}']);
  });

  it("noCallOfTheFleetTakesAnIdentifierOutOfItsForm", () => {
    expect(() => sessionsRead([])).toThrow(RangeError);
    expect(() => sessionsRead(Array.from({ length: 51 }, (_, i) => "a".repeat(8) + "-" + String(1794000000 + i)))).toThrow(RangeError);
    expect(sessionsRead(Array.from({ length: 50 }, (_, i) => "a".repeat(8) + "-" + String(1794000000 + i))).query[0]![1].split(",")).toHaveLength(50);
    for (const bad of ["../x", "ares pipeline", "0A1B2C3D-1794000000", "", IDS.ares + "/pane"]) {
      expect(() => sessionDetail(bad), bad).toThrow(RangeError);
      expect(() => pane(bad), bad).toThrow(RangeError);
      expect(() => startChat(bad), bad).toThrow(RangeError);
      expect(() => sessionsRead([IDS.ares, bad]), bad).toThrow(RangeError);
    }
    for (const bad of ["Nix Steward", "../x", "", "nix-steward?digest=1"]) {
      expect(() => stewardDetail(bad, false), bad).toThrow(RangeError);
      expect(() => typeDigest(bad, 0), bad).toThrow(RangeError);
    }
  });

  it("eachCallDecodesItsOwnAnswer", () => {
    expect(fleet().decode(fleetBody("fleet-full")).fleet_rev).toBe(12);
    expect(sessionsRead([IDS.ares]).decode(readsBody([IDS.ares])).sessions[0]!.id).toBe(IDS.ares);
    expect(pane(IDS.ares).decode(paneBody(IDS.ares)).lines).toBe(2);
    expect(startChat(IDS.ares).decode({ chat_id: "chat:" + IDS.ares, created: false })).toEqual({ chat_id: "chat:" + IDS.ares, created: false });
    // The two details and the Digest's 202, which the plan's lines leave out.
    const detail = sessionDetail(IDS.ares).decode(detailBody(IDS.ares));
    expect([detail.session.id, detail.at]).toEqual([IDS.ares, AT]);
    const steward = stewardDetail("nix-steward", true).decode(stewardBody("nix-steward", true));
    expect([steward.conductor.name, steward.conductor.session_id]).toEqual(["nix-steward", IDS.steward]);
    expect(stewardDetail("nix-steward", false).decode(stewardBody("nix-steward")).digest).toBeNull();
    // Hera holds a Digest on the steward's chat (C3.4), and the 202 is read as any held write's.
    expect(typeDigest("nix-steward", 3000).decode({ hold_id: HOLD, due_at: "2026-11-07T22:20:08.000Z", op: "digest", target: "chat:" + IDS.steward,
      answer_id: null, message_id: null, replayed: false }))
      .toEqual({ hold_id: HOLD, due_at: "2026-11-07T22:20:08.000Z", op: "digest", target: "chat:" + IDS.steward, answer_id: null, message_id: null,
        replayed: false, receipt: null, chat_id: null });
  });

  // Each of the six is signed under the device's one key. The five reads
  // journal no id of their own, send no body, and only the steward's detail
  // with its digest asked for and the on-screen read send a query. The
  // Digest names no answer and no message (C3.4), and since W7's Task 8 it
  // names its own `write_id` (C3.1), which is what it journals.
  it("eachCallOfTheFleetIsSignedSigAndOnlyTheDigestJournalsAnId", () => {
    const reads = [fleet(), sessionsRead([IDS.ares]), sessionDetail(IDS.ares), stewardDetail("nix-steward", false), stewardDetail("nix-steward", true),
      pane(IDS.ares)];
    for (const read of reads) expect([read.method, read.body, read.signWith, read.journal], read.path).toEqual(["GET", null, "sig", null]);
    expect(reads.map((read) => read.query.length)).toEqual([0, 1, 0, 0, 1, 0]);
    const digest = typeDigest("nix-steward", 0, W);
    expect([digest.method, digest.query, digest.body, digest.signWith, digest.journal])
      .toEqual(["POST", [], { hold_ms: 0, write_id: W }, "sig", { id: W, kind: "write" }]);
  });

  // The coordinator's ruling E5: the snapshot, the rows on screen and a
  // steward's detail are lists, read part by part, so that a row which cannot
  // be read costs no other; a session's detail, a pane and the Digest's 202
  // are one object each, checked whole.
  it("theSnapshotTheRowsOnScreenAndAStewardsDetailAreReadByParts", () => {
    expect([fleet().byParts, sessionsRead([IDS.ares]).byParts, stewardDetail("nix-steward", false).byParts, stewardDetail("nix-steward", true).byParts])
      .toEqual([true, true, true, true]);
    expect([sessionDetail(IDS.ares).byParts, pane(IDS.ares).byParts, typeDigest("nix-steward", 0).byParts]).toEqual([undefined, undefined, undefined]);
  });

  it("theRowsOnScreenAreAtMostFifty", () => {
    expect(SESSIONS_LIMIT).toBe(50);
    expect(sessionsRead(sessionIds(50)).query).toEqual([["ids", sessionIds(50).join(",")]]);
    expect(outOfForm(() => sessionsRead(sessionIds(51))).message).toBe("1 to 50 sessions are read at once");
    expect(outOfForm(() => sessionsRead([])).message).toBe("1 to 50 sessions are read at once");
    // The ids go as they were given, in their order: hera serves each session once whatever the list repeats (C3.7).
    expect(encodeQuery(sessionsRead([IDS.clio, IDS.ares, IDS.clio]).query)).toBe("ids=" + IDS.clio + "," + IDS.ares + "," + IDS.clio);
  });

  // The error says what was out of form and holds nothing of it, as an item call's does.
  it("anErrorOfTheFleetsCallsHoldsNothingOfWhatWasOutOfForm", () => {
    for (const id of ["../x", "ares pipeline", "0A1B2C3D-1794000000", "", IDS.ares + "/pane", IDS.ares + "?x=1", IDS.ares + "\n", "nix-steward", "chat:" + IDS.ares]) {
      const calls: (() => unknown)[] = [() => sessionDetail(id), () => pane(id), () => sessionsRead([IDS.ares, id])];
      for (const [index, call] of calls.entries()) expect(outOfForm(call).message, index + " " + id).toBe("a session id out of form");
    }
    for (const name of ["Nix Steward", "../x", "", "nix-steward?digest=1", "nix-steward/digest", "nix-steward\n", "nix", "director", IDS.steward]) {
      const calls: (() => unknown)[] = [() => stewardDetail(name, false), () => stewardDetail(name, true), () => typeDigest(name, 0)];
      for (const [index, call] of calls.entries()) expect(outOfForm(call).message, index + " " + name).toBe("a steward name out of form");
    }
  });

  // What byParts means on the wire: the query goes with its commas kept, a
  // row with a value the wire does not carry costs the on-screen read and the
  // snapshot that row alone, and the same value in a session's detail
  // refuses that answer, as any 2xx that cannot be read. A pane's text is
  // read with the mark in a lone surrogate's place (W7's Task 26), and a
  // pane's answer that the wire does not carry otherwise is refused whole.
  it("aTornRowOfTheFleetCostsTheCallNothingElse", async () => {
    const f = new ScriptedFetch(), clock = new TestClock();
    const identity = { deviceId: "7c1e2b9a40d3", privateKey: await scalarOneKey(), point: GENERATOR_B64URL };
    const client = new GatewayClient({ fetch: f.fetch, origin: ORIGIN, identity: async () => identity, now: clock.now, setTimeout: clock.setTimeout,
      clearTimeout: clock.clearTimeout });
    const reads = readsBody([IDS.andoria, IDS.ares]) as { sessions: JsonObject[]; at: string };
    f.on("GET", "/v1/sessions", { status: 200, text: JSON.stringify({ sessions: [{ ...reads.sessions[0], said: "cut \ud83d" }, reads.sessions[1] ?? null],
      at: reads.at }) });
    expect((await client.call(sessionsRead([IDS.andoria, IDS.ares]))).sessions.map((session) => session.id)).toEqual([IDS.ares]);
    expect([f.requests[0]?.path, f.requests[0]?.query]).toEqual(["/v1/sessions", "ids=" + IDS.andoria + "," + IDS.ares]);
    const whole = fleetBody("fleet-full") as { sessions: JsonObject[] };
    f.on("GET", "/v1/fleet", { status: 200, text: JSON.stringify(fleetBody("fleet-full", (raw) => {
      raw["sessions"] = whole.sessions.map((session) => (session["id"] === IDS.positron ? { ...session, title: "cut \ud83d" } : session));
    })) });
    const snapshot = await client.call(fleet());
    expect(snapshot.sessions.map((session) => session.id)).toEqual(whole.sessions.map((session) => session["id"]).filter((id) => id !== IDS.positron));
    expect([snapshot.sessions.length, snapshot.fleet_rev]).toEqual([5, 12]);
    f.on("GET", "/v1/sessions/" + IDS.ares + "/pane", { status: 200, text: JSON.stringify(paneBody(IDS.ares, "cut \ud83d")) });
    expect((await client.call(pane(IDS.ares))).text).toBe("cut \uFFFD");
    f.on("GET", "/v1/sessions/" + IDS.ares + "/pane", { status: 200, text: JSON.stringify(paneBody(IDS.ares, "cut \ud83d")).replace('"lines":', '"lines":0.5,"was":') });
    const noPane: unknown = await client.call(pane(IDS.ares)).then(() => null, (error: unknown) => error);
    expect(noPane instanceof GatewayError && noPane.kind).toBe("decoding");
    f.on("GET", "/v1/sessions/" + IDS.ares, { status: 200, text: JSON.stringify({ ...(detailBody(IDS.ares) as JsonObject), said: "cut \ud83d" }) });
    const noDetail: unknown = await client.call(sessionDetail(IDS.ares)).then(() => null, (error: unknown) => error);
    expect(noDetail instanceof GatewayError && noDetail.kind).toBe("decoding");
    expect(f.requests.map((request) => request.query)).toEqual(["ids=" + IDS.andoria + "," + IDS.ares, "", "", "", ""]);
  });
});
