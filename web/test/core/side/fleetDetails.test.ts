// A session's and a steward's detail in the fleet's model (S10.5, S10.6;
// C3.7, C1.6): each is read when its view opens, every 30 s while it is
// shown and when a read of the snapshot changes the session's row; DIGEST.md
// only on John's word, and once more when hera refused that ask with a wait;
// a read that fails says why on the detail's own line and keeps what was
// shown; a 429 waits; and a purge drops them all. Three groups of tests: the
// cases of FleetDetailContractTests.swift, each under its Swift name; the one
// case of FleetModelContractTests.swift that needs a detail; and the plan's
// own.
//
// Where a web test differs from the Swift's, each for a rule of the web's:
// - hera's answers are scripted. `hera` below is the Swift's fake gateway of
//   the manifest `fleet-basic`: it serves the sample fleet, each session's
//   detail as of the test's clock with the row the fleet has for it now, and
//   each steward's detail; `once` is the fake's one scripted answer, after
//   which the path is served as before.
// - A read whose reply hera has given and the model has not had yet is a
//   call of the model's that the test holds (`holding`), where the Swift
//   holds a listener of its fake: held there, the client's own 15 s cannot
//   give the request up while the test's clock moves.
// - A moment is a number of milliseconds on the test's clock, which starts
//   at T0, the `at` of the samples; the Swift's 29 s is 29,000.
// - The Swift's `tick(now:)` is the two calls it is made of, `clockMoved()`
//   and `readDue(nowMs)`, which the session makes apart.
// - The call is the answer flow's (`call`), which alone reads what a failed
//   call means, where the Swift's model catches its client's errors. The
//   connection's line is `Offline \u00B7 last synced 14:20` as the fixture
//   gives it, where the Swift's fixture says `Offline`.
// - What the model holds is read off its one cell, `state`; a detail's line
//   is under its shownKey, `session:<id>` or `steward:<name>`.
// - Every fleet this client reads serves its sessions: there is no older
//   gateway, and no web read has a task to cancel.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7".
import { describe, expect, it } from "vitest";
import type { AnswerFlow } from "../../../src/core/item/answerFlow";
import { clockOld } from "../../../src/core/side/clock";
import { lastResponseNotRead, showsNoLastResponse } from "../../../src/core/side/detailPace";
import { FleetModel } from "../../../src/core/side/fleetModel";
import type { FleetState } from "../../../src/core/side/fleetModel";
import type { FleetRow } from "../../../src/core/side/rows";
import { shownKey } from "../../../src/core/side/shown";
import type { FleetShown } from "../../../src/core/side/shown";
import { decodeFleetSnapshot } from "../../../src/core/wire/fleet";
import type { JsonValue } from "../../../src/core/wire/json";
import { formatWireTime } from "../../../src/core/wire/time";
import { settle } from "../../support/clock";
import type { TestClock } from "../../support/clock";
import { OFFLINE_LINE, fleetFixture } from "../../support/fleetFixture";
import type { FleetFixture } from "../../support/fleetFixture";
import { AT, IDS, detailBody, fleetBody, fleetFull, readsBody, stewardBody } from "../../support/fleetSamples";
import { T0 } from "../../support/keys";
import { refusal } from "../../support/pages";
import type { Answer, ScriptedFetch, SentRequest } from "../../support/scriptedFetch";

const FLEET = "/v1/fleet";
const SESSIONS = "/v1/sessions";
const ARES = SESSIONS + "/" + IDS.ares;
const STEWARD = "/v1/stewards/nix-steward";
const DIGEST = "digest=1";
const ZONE = "America/Los_Angeles";
const THE_FLEET: FleetShown = { type: "fleet" };
const NIX: FleetShown = { type: "steward", name: "nix-steward" };
// The digest of `nix-steward` as the sample holds it.
const NIX_DIGEST = { text: "# Digest\n\n- nix-4 is open: pin or float.\n- Two workers idle.", at: "2026-11-07T22:00:00.000Z", truncated: false };

// A row of a sample's list as its document holds it.
type Raw = { [key: string]: JsonValue };

// The detail of the session `id`, as a shown screen.
const session = (id: string): FleetShown => ({ type: "session", id });

// How many requests of `path` the gateway has met.
const count = (f: ScriptedFetch, path: string): number => f.requests.filter((r) => r.path === path).length;

// The query of each request of `path` the gateway has met, in their order.
const queries = (f: ScriptedFetch, path: string): string[] => f.requests.filter((r) => r.path === path).map((r) => r.query);

// How many asks for the DIGEST.md of `nix-steward` the gateway has met.
const digestAsks = (f: ScriptedFetch): number => queries(f, STEWARD).filter((query) => query === DIGEST).length;

// The wire time of the test's clock.
const wire = (clock: TestClock): string => formatWireTime(clock.now());

// The Swift's `tick(now:)`: the clock moved, and then what is due is read.
async function tick(model: FleetModel, clock: TestClock): Promise<void> {
  model.clockMoved();
  await model.readDue(clock.now());
}

// hera's 429, which names a wait of `seconds`, or none for null.
function paced(seconds: number | null): Answer {
  if (seconds === null) return { status: 429, json: refusal("rate_limited", "Too many requests.") };
  return { status: 429, json: { error: { code: "rate_limited", reason: "Too many requests: wait " + seconds + " s.", args: { n: seconds }, retry_after_s: seconds } } };
}

// The sessions of a fleet's document, as it holds them.
function rowsOf(body: JsonValue): Raw[] {
  return (body as Raw).sessions as Raw[];
}

// C3.7's example with both rows that wait on John at work instead, `ares-pipeline`'s among them.
function atWork(): JsonValue {
  return fleetBody("fleet-full", (raw) => {
    for (const row of rowsOf(raw)) {
      if (row.status !== "needs_you") continue;
      row.status = "working";
      row.reason = { code: "turn_running", text: "turn running" };
    }
  });
}

// hera as these tests script it.
interface Hera {
  // The snapshot hera serves from now on.
  setFleet(body: JsonValue): void;
  // The snapshot hera serves follows the test's clock from now on: its `at`
  // is the clock's, the one stamp of it a last response is judged against.
  followClock(): void;
  // hera answers the next request of `path` with `answer`, and every one after it as it did before.
  once(path: string, answer: Answer): void;
}

// hera over the sample fleet `name`: the snapshot, with its own `at`; the
// rows on screen, as of the test's clock; each listed session's detail, as of
// the test's clock, with the row the served fleet has for it now, its last
// response not read (`as_of` null) for the sessions of `unread`; and each
// steward's detail, with DIGEST.md when the query asks for it.
function hera(f: ScriptedFetch, clock: TestClock, given: { name?: "fleet-full" | "fleet-every-word"; unread?: readonly string[] } = {}): Hera {
  const name = given.name ?? "fleet-full", unread = new Set(given.unread ?? []);
  let fleet = (): JsonValue => fleetBody(name);
  const served = new Map<string, (request: SentRequest) => Answer>();
  const serve = (path: string, how: (request: SentRequest) => Answer): void => {
    served.set(path, how);
    f.on("GET", path, how);
  };
  serve(FLEET, () => ({ status: 200, json: fleet() }));
  serve(SESSIONS, (request) => ({ status: 200, json: readsBody(request.query.slice("ids=".length).split(","), wire(clock)) }));
  const listed = decodeFleetSnapshot(fleet());
  for (const { id } of listed.sessions) {
    serve(SESSIONS + "/" + id, () => {
      const body = detailBody(id, wire(clock)) as Raw, row = rowsOf(fleet()).find((one) => one.id === id);
      if (row !== undefined) body.session = row;
      if (unread.has(id)) body.as_of = null;
      return { status: 200, json: body };
    });
  }
  for (const conductor of listed.conductors) {
    if (conductor.role !== "steward") continue;
    serve("/v1/stewards/" + conductor.name, (request) => ({ status: 200, json: stewardBody(conductor.name, request.query === DIGEST) }));
  }
  return {
    setFleet: (body) => { fleet = () => body; },
    followClock: () => { fleet = () => fleetBody(name, (raw) => { raw.at = wire(clock); }); },
    once: (path, answer) => {
      const before = served.get(path);
      if (before === undefined) throw new Error("hera serves nothing at " + path);
      let used = false;
      f.on("GET", path, (request) => {
        if (used) return before(request);
        used = true;
        return answer;
      });
    },
  };
}

// A model over the fixture's flow whose call number `after` of `path`,
// counted from none, is held once hera has answered it, until `release`: the
// Swift's `Holding`, accepting. The reply is hera's answer to the request as
// it was made, and reaches the model only when the test lets it go.
function holding(fx: FleetFixture, path: string, after: number = 0): { model: FleetModel; release: () => void } {
  let calls = 0, release = (): void => {};
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const call: AnswerFlow["call"] = async (endpoint) => {
    const made = endpoint(), reply = await fx.flow.call(() => made);
    if (made.path !== path) return reply;
    calls += 1;
    if (calls === after + 1) await gate;
    return reply;
  };
  const model = new FleetModel({ call, startChat: fx.startChat, now: fx.clock.now, offlineLine: () => OFFLINE_LINE, mayRead: () => fx.may.value });
  return { model, release: () => release() };
}

// What the model holds of the details, by their four maps' sizes: the sessions', the stewards', the digests and the lines.
function sizes(model: FleetModel): number[] {
  const state = model.state.get();
  return [state.sessionDetails.size, state.stewardDetails.size, state.digests.size, state.detailLines.size];
}

describe("FleetDetailContractTests.swift", () => {
  // The plan's lines, then the Swift's.
  it("aSessionsDetailIsReadWhenShownAndEveryThirtySeconds", async () => {
    const { f, clock, model } = await fleetFixture();
    f.on("GET", "/v1/fleet", { status: 200, json: fleetBody("fleet-full") });
    f.on("GET", "/v1/sessions/" + IDS.ares, { status: 200, json: detailBody(IDS.ares) });
    await model.show({ type: "session", id: IDS.ares });
    expect(f.requests.map((r) => r.path)).toEqual(["/v1/fleet", "/v1/sessions/" + IDS.ares]);
    expect(model.state.get().sessionDetails.get(IDS.ares)!.last_response!.text).toContain("| (2) | rewrites the index | about 4 min |");
    await clock.advance(29_000); await model.readDue(clock.now());
    expect(f.requests.filter((r) => r.path.endsWith(IDS.ares))).toHaveLength(1);
    await clock.advance(1_000); await model.readDue(clock.now());
    expect(f.requests.filter((r) => r.path.endsWith(IDS.ares))).toHaveLength(2);

    const state = model.state.get();
    expect([state.sessionDetails.get(IDS.ares)!.last_response!.format, state.detailLines.size, model.lastResponseIsGrey(IDS.ares, clock.now())]).toEqual(["markdown", 0, false]);
    model.hide(session(IDS.ares));
    await clock.advance(60_000); await tick(model, clock);
    expect(count(f, ARES)).toBe(2);                                             // no view shows it: it is read no more
  });

  it("aRowThatChangesReadsItsDetailAgainAndItsTimesAloneDoNot", async () => {
    const { f, clock, model } = await fleetFixture(), h = hera(f, clock);
    await model.show(session(IDS.ares));
    h.setFleet(fleetBody("fleet-full", (raw) => {
      for (const row of rowsOf(raw)) if (row.id === IDS.ares) row.last_activity_at = "2026-11-07T22:19:59.000Z";
    }));
    await model.refresh();
    expect([count(f, ARES), model.session(IDS.ares)?.last_activity_at]).toEqual([1, "2026-11-07T22:19:59.000Z"]);
    // Both rows that wait on John change, ares-pipeline's among them.
    h.setFleet(atWork());
    await model.frame({ fleet_rev: 13, at: wire(clock) });
    expect([model.session(IDS.ares)?.status, count(f, ARES)]).toEqual(["working", 2]);
  });

  // Review Focus 5.
  it("aSessionNoLongerListedSaysSoAndKeepsWhatItShowed", async () => {
    const { f, clock, model } = await fleetFixture(), h = hera(f, clock), key = shownKey(session(IDS.ares));
    await model.show(session(IDS.ares));
    const shown = model.state.get().sessionDetails.get(IDS.ares);
    h.once(ARES, { status: 404, json: refusal("session_not_listed", "Session not listed.") });
    await clock.advance(30_000); await tick(model, clock);
    expect([model.state.get().detailLines.get(key), shown === undefined, model.state.get().sessionDetails.get(IDS.ares) === shown]).toEqual(["Session not listed.", false, true]);
    await clock.advance(30_000); await tick(model, clock);
    expect(model.state.get().detailLines.has(key)).toBe(false);
  });

  it("aPacedDetailWaitsAndKeepsWhatItHad", async () => {
    const { f, clock, model } = await fleetFixture(), h = hera(f, clock);
    await model.show(session(IDS.ares));
    const shown = model.state.get().sessionDetails.get(IDS.ares);
    h.once(ARES, paced(40));
    await clock.advance(30_000); await tick(model, clock);
    expect([model.state.get().detailLines.size, shown === undefined, model.state.get().sessionDetails.get(IDS.ares) === shown, count(f, ARES)]).toEqual([0, false, true, 2]);
    await clock.advance(39_000); await tick(model, clock);
    expect(count(f, ARES)).toBe(2);
    await clock.advance(1_000); await tick(model, clock);
    expect(count(f, ARES)).toBe(3);
  });

  // The plan's lines, then the Swift's.
  it("aStewardsDetailIsReadWhenShownAndItsDigestOnlyOnJohnsWord", async () => {
    const { f, model } = await fleetFixture();
    f.on("GET", "/v1/fleet", { status: 200, json: fleetBody("fleet-full") });
    f.on("GET", "/v1/stewards/nix-steward", (request) => ({ status: 200, json: stewardBody("nix-steward", request.query === "digest=1") }));
    await model.show({ type: "steward", name: "nix-steward" });
    expect(f.requests.at(-1)!.query).toBe("");
    expect([model.state.get().stewardDetails.get("nix-steward")!.digest, model.state.get().digests.size]).toEqual([null, 0]);
    const asked = model.readDigest("nix-steward");
    expect(model.state.get().digests.get("nix-steward")).toEqual({ type: "loading" });
    await asked;
    expect(f.requests.at(-1)!.query).toBe("digest=1");
    expect(model.state.get().digests.get("nix-steward")).toEqual({ type: "text", digest: { text: "# Digest\n\n- nix-4 is open: pin or float.\n- Two workers idle.", at: "2026-11-07T22:00:00.000Z", truncated: false } });
    expect(model.state.get().stewardDetails.get("nix-steward")!.digest).toBeNull();     // the detail stays as its own read left it

    const s = await fleetFixture(), h = hera(s.f, s.clock);
    await s.model.show(NIX);
    expect([s.model.state.get().stewardDetails.get("nix-steward")?.decisions.map((one) => one.decision), s.model.state.get().digests.size]).toEqual([["D-7", "D-6"], 0]);
    await s.clock.advance(30_000); await tick(s.model, s.clock);
    expect(queries(s.f, STEWARD)).toEqual(["", ""]);
    await s.model.readDigest("nix-steward");
    expect([s.model.state.get().digests.get("nix-steward"), s.f.requests.at(-1)?.query]).toEqual([{ type: "text", digest: NIX_DIGEST }, DIGEST]);
    h.once(STEWARD, { status: 200, json: stewardBody("nix-steward", false) });         // the steward has no DIGEST.md
    await s.model.readDigest("nix-steward");
    expect(s.model.state.get().digests.get("nix-steward")).toEqual({ type: "absent" });
    h.once(STEWARD, { status: 404, json: refusal("not_a_steward", "No such steward.") });
    await s.model.readDigest("nix-steward");
    expect([s.model.state.get().digests.get("nix-steward"), s.model.state.get().detailLines.size]).toEqual([{ type: "failed", line: "No such steward." }, 0]);
  });

  it("aDetailBegunBeforeAPurgeKeepsNothingAndALastResponseGreysAfterThreeMinutes", async () => {
    const fx = await fleetFixture();
    hera(fx.f, fx.clock);
    const { model, release } = holding(fx, ARES);
    const showing = model.show(session(IDS.ares)); await settle();              // hera has answered the detail's read; the model has not had it yet
    expect([count(fx.f, ARES), model.state.get().snapshot === null]).toEqual([1, false]);
    model.forget(); release(); await showing;
    expect([model.state.get().sessionDetails.size, model.isEmpty]).toEqual([0, true]);

    const n = await fleetFixture();
    hera(n.f, n.clock);
    await n.model.show(session(IDS.clio));                                      // its host is unreachable: as_of is the last listing's
    expect([n.model.lastResponseIsGrey(IDS.clio, n.clock.now()), n.model.state.get().sessionDetails.get(IDS.clio)?.session.status]).toEqual([true, "unreachable"]);
  });

  // The plan's lines, then the Swift's: a read that fails says why on its own
  // detail's line, hera's reason as it stands or the connection's line, keeps
  // what was shown and leaves the Fleet's own line alone; the read that works
  // takes the line away.
  it("aDetailThatCannotBeReadSaysWhyOnItsOwnLine", async () => {
    const { f, clock, model } = await fleetFixture();
    f.on("GET", "/v1/fleet", { status: 200, json: fleetBody("fleet-full") });
    f.on("GET", "/v1/sessions/" + IDS.ares, { status: 404, json: refusal("session_not_listed", "Session not listed.") });
    await model.show({ type: "session", id: IDS.ares });
    expect([model.state.get().detailLines.get("session:" + IDS.ares), model.state.get().line]).toEqual(["Session not listed.", null]);
    f.on("GET", "/v1/sessions/" + IDS.ares, { fail: true });
    await clock.advance(30_000); await model.readDue(clock.now());
    expect(model.state.get().detailLines.get("session:" + IDS.ares)).toBe("Offline \u00B7 last synced 14:20");
    f.on("GET", "/v1/sessions/" + IDS.ares, { status: 200, json: detailBody(IDS.ares) });
    await clock.advance(30_000); await model.readDue(clock.now());
    expect(model.state.get().detailLines.has("session:" + IDS.ares)).toBe(false);

    const s = await fleetFixture(), h = hera(s.f, s.clock), key = shownKey(session(IDS.ares));
    await s.model.show(session(IDS.ares)); await s.model.show(NIX);
    const detail = s.model.state.get().sessionDetails.get(IDS.ares), nix = s.model.state.get().stewardDetails.get("nix-steward");
    expect([detail === undefined, nix?.members.map((member) => member.name), nix?.digest]).toEqual([false, ["nix-1", "ares-1"], null]);
    h.once(ARES, { status: 503, json: refusal("unavailable", "hera is restarting.") });
    h.once(STEWARD, { status: 404, json: refusal("not_a_steward", "No such steward.") });
    await s.clock.advance(30_000); await tick(s.model, s.clock);
    expect([...s.model.state.get().detailLines]).toEqual([[key, "hera is restarting."], ["steward:nix-steward", "No such steward."]]);
    expect([s.model.state.get().sessionDetails.get(IDS.ares) === detail, s.model.state.get().stewardDetails.get("nix-steward") === nix, s.model.state.get().line]).toEqual([true, true, null]);
    h.once(ARES, { fail: true });                                               // no answer at all
    await s.model.loadSession(IDS.ares);
    expect([s.model.state.get().detailLines.get(key), s.model.state.get().sessionDetails.get(IDS.ares) === detail, s.model.state.get().line]).toEqual([OFFLINE_LINE, true, null]);
    await s.model.loadSession(IDS.ares); await s.model.loadSteward("nix-steward");
    expect(s.model.state.get().detailLines.size).toBe(0);
    expect(s.model.state.get().stewardDetails.get("nix-steward")).toEqual(nix);
  });

  // A 429's wait holds every load of its own detail, whoever asks for it, and
  // no other detail's. The line says why the last read failed, and a 429 has
  // no line: one that stood goes. A 429 that names no wait holds nothing, and
  // a device clock set back ends a wait and stops no load.
  it("aPacedDetailsWaitHoldsItsOwnLoadsAlone", async () => {
    const { f, clock, model } = await fleetFixture(), h = hera(f, clock), key = shownKey(session(IDS.ares));
    await model.show(session(IDS.ares)); await model.show(NIX);
    const shown = model.state.get().sessionDetails.get(IDS.ares);
    h.once(ARES, { status: 404, json: refusal("session_not_listed", "Session not listed.") });
    await model.loadSession(IDS.ares);
    expect(model.state.get().detailLines.get(key)).toBe("Session not listed.");
    h.once(ARES, paced(40));
    await model.loadSession(IDS.ares);
    expect([count(f, ARES), model.state.get().detailLines.size, shown === undefined, model.state.get().sessionDetails.get(IDS.ares) === shown]).toEqual([3, 0, false, true]);
    h.setFleet(atWork());
    await model.loadSession(IDS.ares); await model.show(session(IDS.ares)); model.hide(session(IDS.ares));
    expect([count(f, ARES), model.session(IDS.ares)?.status]).toEqual([3, "working"]);   // its view's opening and its row's change wait too
    await model.loadSteward("nix-steward");
    expect(count(f, STEWARD)).toBe(2);
    await clock.advance(-600_000); await tick(model, clock);
    expect([count(f, ARES), count(f, STEWARD), model.state.get().sessionDetails.get(IDS.ares)?.session.status]).toEqual([4, 3, "working"]);
    f.on("GET", ARES, paced(null));
    await model.loadSession(IDS.ares); await model.loadSession(IDS.ares);
    expect([count(f, ARES), model.state.get().detailLines.size]).toEqual([6, 0]);
  });

  // No detail and no digest is read while the model may not read; and once
  // it may, the first tick reads the snapshot and then the detail that is
  // shown, with no 30 s to wait. The Fleet and a topic have no detail to read.
  it("noDetailIsReadWhileTheModelMayNot", async () => {
    const { f, clock, model, may } = await fleetFixture();
    hera(f, clock);
    may.value = false;
    await model.show(session(IDS.ares));
    await model.loadSession(IDS.ares); await model.loadSteward("nix-steward"); await model.readDigest("nix-steward");
    await tick(model, clock);
    expect([f.requests.length, model.isEmpty, model.state.get().digests.size]).toEqual([0, true, 0]);
    may.value = true;
    await model.show(THE_FLEET); await model.show({ type: "topic", channel: "nix-config" });
    expect([f.requests.every((r) => r.path === FLEET), f.requests.length, model.state.get().sessionDetails.size]).toEqual([true, 2, 0]);
    await tick(model, clock);
    expect([count(f, ARES), model.state.get().sessionDetails.has(IDS.ares), model.state.get().stewardDetails.size]).toEqual([1, true, 0]);
  });

  // A purge drops the details, the digests and the lines, a 429's wait with
  // them, and the views stay shown: the next tick reads the snapshot and
  // their details again without the 30 s. A digest comes back only on John's
  // word.
  it("aPurgeDropsTheDetailsTheDigestsAndTheLinesAndTheNextTickReadsAgain", async () => {
    const { f, clock, model } = await fleetFixture(), h = hera(f, clock);
    await model.show(session(IDS.ares)); await model.show(NIX); await model.readDigest("nix-steward");
    h.once(ARES, { status: 404, json: refusal("session_not_listed", "Session not listed.") });
    await model.loadSession(IDS.ares);
    h.once(STEWARD, paced(40));
    await model.loadSteward("nix-steward");
    expect(sizes(model)).toEqual([1, 1, 1, 1]);
    model.forget();
    expect([model.isEmpty, ...sizes(model)]).toEqual([true, 0, 0, 0, 0]);
    await clock.advance(1_000); await tick(model, clock);
    expect([count(f, ARES), model.state.get().sessionDetails.has(IDS.ares), model.state.get().stewardDetails.has("nix-steward")]).toEqual([3, true, true]);
    expect([model.state.get().digests.size, model.state.get().detailLines.size, model.isShown(NIX)]).toEqual([0, 0, true]);
  });

  // Whatever is held of a detail, the model is not empty: a session's detail,
  // a steward's, a digest or a line alone.
  it("anythingHeldOfADetailIsNotEmpty", async () => {
    const unlisted = "ffffffff-1790000000";
    const holds: ((model: FleetModel) => Promise<void>)[] = [(m) => m.loadSession(IDS.ares), (m) => m.loadSteward("nix-steward"), (m) => m.readDigest("nix-steward"),
      (m) => m.loadSession(unlisted)];
    for (const [n, hold] of holds.entries()) {
      const { f, clock, model } = await fleetFixture();
      hera(f, clock);
      f.on("GET", SESSIONS + "/" + unlisted, { status: 404, json: refusal("session_not_listed", "Session not listed.") });
      await hold(model);
      expect([model.isEmpty, model.state.get().snapshot], String(n)).toEqual([false, null]);
      expect(sizes(model).reduce((sum, size) => sum + size, 0), String(n)).toBe(1);
      model.forget();
      expect(model.isEmpty, String(n)).toBe(true);
    }
  });

  // There are never two loads of one detail at once: a load asked for while
  // one is on its way begins none. A row that changes while its detail is on
  // its way is read once more after it, since what is on its way may be the
  // row as it was.
  it("noLoadBeginsWhileOneIsOnItsWayAndARowChangedMeanwhileIsReadOnceMore", async () => {
    const fx = await fleetFixture(), { f, clock } = fx, h = hera(f, clock), { model, release } = holding(fx, ARES, 1);
    await model.show(session(IDS.ares));                                        // the first load goes through
    const loading = model.loadSession(IDS.ares); await settle();                // the second is held, hera's reply in hand
    await model.loadSession(IDS.ares); await clock.advance(30_000); await tick(model, clock);
    expect(count(f, ARES)).toBe(2);
    h.setFleet(atWork());
    await model.frame({ fleet_rev: 13, at: wire(clock) });
    expect([model.session(IDS.ares)?.status, count(f, ARES)]).toEqual(["working", 2]);
    release(); await loading;
    expect([count(f, ARES), model.state.get().sessionDetails.get(IDS.ares)?.session.status]).toEqual([3, "working"]);
    await model.refresh();
    expect(count(f, ARES)).toBe(3);
  });

  // A view that has gone by the time the snapshot's read ends has no detail
  // read for it.
  it("aViewGoneBeforeTheSnapshotIsReadLoadsNoDetail", async () => {
    const fx = await fleetFixture();
    hera(fx.f, fx.clock);
    const { model, release } = holding(fx, FLEET);
    const showing = model.show(session(IDS.ares)); await settle();
    expect(count(fx.f, FLEET)).toBe(1);
    model.hide(session(IDS.ares)); release(); await showing;
    expect([model.state.get().snapshot === null, count(fx.f, ARES), model.state.get().sessionDetails.size]).toEqual([false, 0, 0]);
  });

  // A detail whose read hera refused with a 429 that names a wait is read as
  // soon as that wait ends, not 30 s after the refused read began; once
  // served it is read at its 30 s again, as it is after a 429 that names no
  // wait.
  it("aDetailRefusedWithAWaitIsReadWhenTheWaitEnds", async () => {
    const { f, clock, model } = await fleetFixture(), h = hera(f, clock);
    h.once(ARES, paced(2));
    await model.show(session(IDS.ares));
    expect([count(f, ARES), model.state.get().sessionDetails.size, model.state.get().detailLines.size]).toEqual([1, 0, 0]);
    await clock.advance(1_000); await tick(model, clock);
    expect(count(f, ARES)).toBe(1);
    await clock.advance(1_000); await tick(model, clock);
    expect([count(f, ARES), model.state.get().sessionDetails.has(IDS.ares)]).toEqual([2, true]);
    await clock.advance(29_000); await tick(model, clock);
    expect(count(f, ARES)).toBe(2);
    h.once(ARES, paced(null));
    await clock.advance(1_000); await tick(model, clock);
    expect([count(f, ARES), model.state.get().detailLines.size]).toEqual([3, 0]);
    await clock.advance(29_000); await tick(model, clock);
    expect(count(f, ARES)).toBe(3);
    await clock.advance(1_000); await tick(model, clock);
    expect(count(f, ARES)).toBe(4);
  });

  // A last response greys with everything else once the snapshot was read
  // more than 90 s ago by the device's clock, and a session with no detail
  // held has none to grey.
  it("aLastResponseGreysWithAnOldSnapshotAndThereIsNoneToGreyWithoutADetail", async () => {
    const { f, clock, model } = await fleetFixture();
    hera(f, clock);
    expect(model.lastResponseIsGrey(IDS.ares, clock.now())).toBe(false);
    await model.show(session(IDS.ares));
    expect([model.lastResponseIsGrey(IDS.ares, clock.now() + 90_000), model.lastResponseIsGrey(IDS.ares, clock.now() + 90_001), model.lastResponseIsGrey(IDS.ares, clock.now() + 91_000)])
      .toEqual([false, true, true]);
    expect(model.lastResponseIsGrey(IDS.andoria, clock.now() + 90_000)).toBe(false);
  });

  // A last response is grey by its read's age against its detail's own `at`,
  // the reply that served it, and not against the snapshot's. hera stops
  // being reachable, so the session is read no more and its detail serves
  // the last read, with that read's time: 180 s on it is not grey, a second
  // later it is, under a snapshot whose own `at` stands where the sample
  // wrote it and which the device has just read.
  it("aLastResponseIsGreyByItsReadsAgeAgainstItsDetailsOwnAt", async () => {
    const { f, clock, model } = await fleetFixture(), h = hera(f, clock);
    await model.show(session(IDS.ares));
    const read = wire(clock);
    expect(model.state.get().sessionDetails.get(IDS.ares)?.as_of).toBe(read);
    h.setFleet(fleetBody("fleet-full", (raw) => {
      for (const host of raw.hosts as Raw[]) if (host.host === "hera") host.reachable = false;
    }));
    f.on("GET", ARES, () => ({ status: 200, json: { ...(detailBody(IDS.ares, wire(clock)) as Raw), as_of: read } }));
    await clock.advance(180_000); await model.refresh(); await model.loadSession(IDS.ares);
    let detail = model.state.get().sessionDetails.get(IDS.ares);
    expect([model.host("hera")?.reachable, detail?.as_of, detail?.at]).toEqual([false, read, wire(clock)]);
    expect([model.state.get().snapshot?.at, clockOld(model.clock(clock.now())!)]).toEqual([fleetFull().at, false]);
    expect(model.lastResponseIsGrey(IDS.ares, clock.now())).toBe(false);
    await clock.advance(1_000); await model.refresh(); await model.loadSession(IDS.ares);
    detail = model.state.get().sessionDetails.get(IDS.ares);
    expect([detail?.as_of, detail?.at, clockOld(model.clock(clock.now())!)]).toEqual([read, wire(clock), false]);
    expect(model.lastResponseIsGrey(IDS.ares, clock.now())).toBe(true);
  });

  // A detail is kept after its view has gone, and while its reads are
  // refused. Its last response is grey once the detail's own `at` is more
  // than 90 s behind the held snapshot's, and not before; the read that is
  // served brings it back as fresh. The fleet follows the test's clock here,
  // so each read of the snapshot brings one stamped then.
  it("aLastResponseHeldNinetySecondsBehindTheSnapshotIsGrey", async () => {
    const { f, clock, model } = await fleetFixture(), h = hera(f, clock);
    h.followClock();
    await model.show(session(IDS.ares)); model.hide(session(IDS.ares));
    const held = model.state.get().sessionDetails.get(IDS.ares);
    expect([held?.at, model.lastResponseIsGrey(IDS.ares, clock.now())]).toEqual([wire(clock), false]);
    await model.show(THE_FLEET);
    await clock.advance(90_000); await model.refresh();
    expect([model.state.get().sessionDetails.get(IDS.ares) === held, model.lastResponseIsGrey(IDS.ares, clock.now())]).toEqual([true, false]);
    await clock.advance(1_000); await model.refresh();
    expect([clockOld(model.clock(clock.now())!), model.lastResponseIsGrey(IDS.ares, clock.now())]).toEqual([false, true]);
    // Its view opens again and hera refuses the read: what is held stays, and stays grey.
    h.once(ARES, paced(40));
    await model.show(session(IDS.ares));
    expect([count(f, ARES), model.state.get().sessionDetails.get(IDS.ares) === held, model.state.get().detailLines.size]).toEqual([2, true, 0]);
    expect(model.lastResponseIsGrey(IDS.ares, clock.now())).toBe(true);
    await clock.advance(40_000); await tick(model, clock);
    expect([count(f, ARES), model.lastResponseIsGrey(IDS.ares, clock.now())]).toEqual([3, false]);
  });

  // hera serves `last_response` and `as_of` both null while it has not read
  // the session: a read still waiting or running after its 5 s, one that
  // failed, a session never read. That is not a session that has said
  // nothing, which has an `as_of`: `No last response` is said of the second
  // alone.
  it("noLastResponseIsSaidOnlyOfASessionThatWasRead", async () => {
    const { f, clock, model } = await fleetFixture();
    hera(f, clock, { name: "fleet-every-word" });
    const read = "e0000008-1794100000", unread = "e0000006-1794100000", spoke = "e0000007-1794100000";
    await model.loadSession(read); await model.loadSession(unread); await model.loadSession(spoke);
    const details = model.state.get().sessionDetails, empty = details.get(read)!, never = details.get(unread)!, said = details.get(spoke)!;
    expect([empty.last_response, empty.as_of === null, showsNoLastResponse(empty), lastResponseNotRead(empty)]).toEqual([null, false, true, false]);
    expect([never.last_response, never.as_of, showsNoLastResponse(never), lastResponseNotRead(never)]).toEqual([null, null, false, true]);
    expect(never.doing).toBe("agent: review the migration");
    expect([said.last_response === null, showsNoLastResponse(said), lastResponseNotRead(said)]).toEqual([false, false, false]);
    expect(count(f, SESSIONS + "/" + unread)).toBe(1);
  });

  // The pace: a detail that came back with nothing read is due again 5 s
  // after that reply, at most three times in one showing, then at its 30 s;
  // a showing that begins again has three more.
  it("aDetailNotReadYetIsReadAgainFiveSecondsOnThreeTimes", async () => {
    const { f, clock, model } = await fleetFixture(), path = SESSIONS + "/" + IDS.director;
    hera(f, clock, { unread: [IDS.director] });
    await model.show(session(IDS.director)); await model.show(session(IDS.ares));
    expect([count(f, path), lastResponseNotRead(model.state.get().sessionDetails.get(IDS.director)!), model.state.get().detailLines.size]).toEqual([1, true, 0]);
    // Each step is how far the clock moves and how many reads of the detail
    // hera has then met. Three early reads, and then the next is 30 s after
    // the last one began, and so on.
    const steps: [number, number][] = [[4_000, 1], [1_000, 2], [5_000, 3], [4_000, 3], [1_000, 4], [29_000, 4], [1_000, 5], [29_000, 5], [1_000, 6]];
    for (const [ms, reads] of steps) {
      await clock.advance(ms); await tick(model, clock);
      expect(count(f, path), String(clock.now() - T0)).toBe(reads);
    }
    // A session whose last response was read keeps the 30 s throughout: three reads in those 75 s.
    expect([count(f, ARES), lastResponseNotRead(model.state.get().sessionDetails.get(IDS.ares)!)]).toEqual([3, false]);
    // The view goes and comes back: a new showing, read as it opens and then early again.
    model.hide(session(IDS.director)); await model.show(session(IDS.director));
    expect(count(f, path)).toBe(7);
    await clock.advance(5_000); await tick(model, clock);
    expect(count(f, path)).toBe(8);
  });

  // hera reads no session of an unreachable host, so a detail that lacks its
  // last response there is not asked for early, by its row's word, and its
  // reads at the 30 s use up none of its showing's three; and a clock set
  // back stops no early read.
  it("aDetailNotReadOnAnUnreachableHostKeepsItsThirtySeconds", async () => {
    const { f, clock, model } = await fleetFixture(), far = "e000000c-1794100000", path = SESSIONS + "/" + far;
    const h = hera(f, clock, { name: "fleet-every-word", unread: [far] });
    await model.show(session(far));
    expect([count(f, path), lastResponseNotRead(model.state.get().sessionDetails.get(far)!), model.session(far)?.status]).toEqual([1, true, "unreachable"]);
    await clock.advance(5_000); await tick(model, clock);
    expect(count(f, path)).toBe(1);
    await clock.advance(24_000); await tick(model, clock);
    expect(count(f, path)).toBe(1);
    await clock.advance(1_000); await tick(model, clock);
    expect(count(f, path)).toBe(2);
    await clock.advance(30_000); await tick(model, clock); await clock.advance(30_000); await tick(model, clock);
    expect([count(f, path), lastResponseNotRead(model.state.get().sessionDetails.get(far)!)]).toEqual([4, true]);
    // Those reads at the 30 s were no early ones: once the row is no longer
    // `unreachable`, the showing still has its three, the first of them the
    // read its row's change brings.
    const back = fleetBody("fleet-every-word", (raw) => {
      for (const row of rowsOf(raw)) {
        if (row.status !== "unreachable") continue;
        row.status = "idle";
        row.reason = { code: "at_prompt", text: "at its prompt" };
      }
    });
    expect(rowsOf(back).find((row) => row.id === far)?.status).toBe("idle");
    h.setFleet(back);
    await clock.advance(1_000); await model.refresh();
    expect([count(f, path), model.session(far)?.status]).toEqual([5, "idle"]);
    await clock.advance(5_000); await tick(model, clock);
    expect(count(f, path)).toBe(6);
    await clock.advance(5_000); await tick(model, clock);
    expect(count(f, path)).toBe(7);
    await clock.advance(5_000); await tick(model, clock);
    expect(count(f, path)).toBe(7);

    const n = await fleetFixture();
    hera(n.f, n.clock, { unread: [IDS.director] });
    await n.model.show(session(IDS.director));
    await n.clock.advance(-600_000); await tick(n.model, n.clock);
    expect(count(n.f, SESSIONS + "/" + IDS.director)).toBe(2);
  });

  // The plan's lines, then the Swift's: a reply with nothing read never takes
  // away a last response already held, as after hera's said read dropped its
  // entry: the response, its said line and the time of its read stay, greyed
  // by that read's age against the new reply's `at`, under the row and the
  // doing line the reply brought; and the detail is read again 5 s on.
  it("aReplyWithNothingReadKeepsTheLastResponseAlreadyHeld", async () => {
    const { f, clock, model } = await fleetFixture();
    f.on("GET", "/v1/fleet", { status: 200, json: fleetBody("fleet-full") });
    f.on("GET", "/v1/sessions/" + IDS.ares, { status: 200, json: detailBody(IDS.ares) });
    await model.show({ type: "session", id: IDS.ares });
    const first = model.state.get().sessionDetails.get(IDS.ares)!;
    const nothingRead = { session: (detailBody(IDS.ares) as Raw).session ?? null, said: null, said_at: null, doing: "agent: Explore", last_response: null, as_of: null,
      at: formatWireTime(T0 + 30_000) };
    f.on("GET", "/v1/sessions/" + IDS.ares, { status: 200, json: nothingRead });
    await clock.advance(30_000); await model.readDue(clock.now());
    expect(model.state.get().sessionDetails.get(IDS.ares)).toEqual({ session: first.session, said: first.said, said_at: first.said_at, doing: "agent: Explore",
      last_response: first.last_response, as_of: first.as_of, at: "2026-11-07T22:20:35.000Z" });
    expect([first.last_response === null, first.said === null, first.as_of, first.doing]).toEqual([false, false, AT, null]);
    // A detail whose first reply was that one: hera has not read it. Once
    // `as_of` is set with no last response, hera read it and it has none.
    const other = await fleetFixture();
    other.f.on("GET", FLEET, { status: 200, json: fleetBody("fleet-full") });
    other.f.on("GET", ARES, { status: 200, json: { ...nothingRead, at: AT } });
    await other.model.show(session(IDS.ares));
    const never = other.model.state.get().sessionDetails.get(IDS.ares)!;
    expect([showsNoLastResponse(never), lastResponseNotRead(never)]).toEqual([false, true]);
    other.f.on("GET", ARES, { status: 200, json: { ...nothingRead, as_of: formatWireTime(T0 + 5_000), at: formatWireTime(T0 + 5_000) } });
    await other.clock.advance(5_000); await other.model.readDue(other.clock.now());
    const empty = other.model.state.get().sessionDetails.get(IDS.ares)!;
    expect([showsNoLastResponse(empty), lastResponseNotRead(empty), count(other.f, ARES)]).toEqual([true, false, 2]);

    const s = await fleetFixture(), h = hera(s.f, s.clock);
    await s.model.show(session(IDS.ares));
    const held = s.model.state.get().sessionDetails.get(IDS.ares)!;
    expect([held.last_response === null, held.as_of]).toEqual([false, wire(s.clock)]);
    const at = formatWireTime(s.clock.now() + 181_000);
    const working = { ...rowsOf(fleetBody("fleet-full")).find((row) => row.id === IDS.ares), status: "working", reason: { code: "turn_running", text: "turn running" }, open_items: [],
      chat_id: null };
    h.once(ARES, { status: 200, json: { session: working, said: null, said_at: null, doing: "agent: plan", last_response: null, as_of: null, at } });
    expect(s.model.lastResponseIsGrey(IDS.ares, s.clock.now())).toBe(false);
    await s.clock.advance(30_000); await tick(s.model, s.clock);
    const kept = s.model.state.get().sessionDetails.get(IDS.ares)!;
    expect([kept.last_response, kept.said, kept.said_at, kept.as_of]).toEqual([held.last_response, held.said, held.said_at, held.as_of]);
    expect([kept.session.status, kept.doing, kept.at, lastResponseNotRead(kept)]).toEqual(["working", "agent: plan", at, false]);
    expect([s.model.lastResponseIsGrey(IDS.ares, s.clock.now()), clockOld(s.model.clock(s.clock.now())!)]).toEqual([true, false]);
    // The reply itself read nothing, so the detail is due 5 s after it; the read that is served is fresh again.
    await s.clock.advance(4_000); await tick(s.model, s.clock);
    expect(count(s.f, ARES)).toBe(2);
    await s.clock.advance(1_000); await tick(s.model, s.clock);
    expect([count(s.f, ARES), s.model.state.get().sessionDetails.get(IDS.ares)?.as_of, s.model.lastResponseIsGrey(IDS.ares, s.clock.now())]).toEqual([3, wire(s.clock), false]);
  });

  // A digest is `loading` while it is on its way and a second tap meanwhile
  // asks nothing; its reply is kept as the digest alone. A read that fails is
  // a state of its own, with hera's reason as it stands or the connection's
  // line; it leaves the steward's line and the Fleet's alone, and the digest
  // that is read next replaces it.
  it("aDigestIsLoadingMeanwhileAndAFailureIsAStateOfItsOwn", async () => {
    const fx = await fleetFixture(), { f } = fx, h = hera(f, fx.clock), { model, release } = holding(fx, STEWARD);
    const reading = model.readDigest("nix-steward"); await settle();
    expect([model.state.get().digests.get("nix-steward"), model.isEmpty, count(f, STEWARD)]).toEqual([{ type: "loading" }, false, 1]);
    await model.readDigest("nix-steward");
    expect(count(f, STEWARD)).toBe(1);
    release(); await reading;
    expect(model.state.get().digests.get("nix-steward")).toEqual({ type: "text", digest: NIX_DIGEST });
    expect([NIX_DIGEST.truncated, model.state.get().stewardDetails.size, model.state.get().detailLines.size]).toEqual([false, 0, 0]);
    h.once(STEWARD, { status: 503, json: refusal("unavailable", "hera is restarting.") });
    await model.readDigest("nix-steward");
    expect([model.state.get().digests.get("nix-steward"), model.state.get().detailLines.size, model.state.get().line]).toEqual([{ type: "failed", line: "hera is restarting." }, 0, null]);
    h.once(STEWARD, { fail: true });
    await model.readDigest("nix-steward");
    expect([model.state.get().digests.get("nix-steward"), model.state.get().detailLines.size, model.state.get().line]).toEqual([{ type: "failed", line: OFFLINE_LINE }, 0, null]);
    await model.readDigest("nix-steward");
    expect([model.state.get().digests.get("nix-steward"), model.state.get().detailLines.size]).toEqual([{ type: "text", digest: NIX_DIGEST }, 0]);
  });

  // The plan's lines, then the Swift's: hera counts John's ask for DIGEST.md
  // against the details' budget and may refuse it 429. The tap does not
  // vanish: the digest stays `loading`, a tap meanwhile asks nothing, and the
  // ask is made again when the wait ends, at the tick that finds it over. The
  // wait holds the steward's own detail too, as any 429 of it does.
  it("aDigestRefusedWithAWaitStaysLoadingAndIsAskedForAgainWhenTheWaitEnds", async () => {
    // What hera answers an ask for the digest with, a rule for a fixture's
    // gateway: `refused` while it is one, the sample's digest after.
    const stewardRule = (given: { refused: Answer | null }) => (request: SentRequest): Answer =>
      (request.query === DIGEST && given.refused !== null ? given.refused : { status: 200, json: stewardBody("nix-steward", request.query === DIGEST) });

    // The steward shown; 23 s on, John's ask is refused with a wait of 7 s,
    // which ends as the steward's own 30 s do.
    const { f, clock, model } = await fleetFixture(), digest: { refused: Answer | null } = { refused: paced(7) };
    f.on("GET", "/v1/fleet", { status: 200, json: fleetBody("fleet-full") });
    f.on("GET", "/v1/stewards/nix-steward", stewardRule(digest));
    await model.show({ type: "steward", name: "nix-steward" });
    await clock.advance(23_000);
    await model.readDigest("nix-steward");
    expect([model.state.get().digests.get("nix-steward"), model.state.get().detailLines.size, model.state.get().line]).toEqual([{ type: "loading" }, 0, null]);
    digest.refused = null;
    await clock.advance(6_999); await model.readDue(clock.now());
    expect(queries(f, STEWARD)).toEqual(["", "digest=1"]);
    await clock.advance(1); await model.readDue(clock.now());
    expect(queries(f, STEWARD)).toEqual(["", "digest=1", "digest=1", ""]);             // again, and before the steward's own read
    expect(model.state.get().digests.get("nix-steward")).toEqual({ type: "text", digest: NIX_DIGEST });

    // Refused 429 a second time: hera's reason, and no third ask.
    const twice = await fleetFixture();
    twice.f.on("GET", FLEET, { status: 200, json: fleetBody("fleet-full") });
    twice.f.on("GET", STEWARD, stewardRule({ refused: paced(7) }));
    await twice.model.show(NIX); await twice.model.readDigest("nix-steward");
    await twice.clock.advance(7_000); await twice.model.readDue(twice.clock.now());
    expect([twice.model.state.get().digests.get("nix-steward"), digestAsks(twice.f)]).toEqual([{ type: "failed", line: "Too many requests: wait 7 s." }, 2]);
    await twice.clock.advance(60_000); await twice.model.readDue(twice.clock.now());
    expect(digestAsks(twice.f)).toBe(2);

    // No answer at John's own ask; and a steward that has no DIGEST.md.
    const lost = await fleetFixture(), answer: { refused: Answer | null } = { refused: { fail: true } };
    lost.f.on("GET", STEWARD, stewardRule(answer));
    await lost.model.readDigest("nix-steward");
    expect(lost.model.state.get().digests.get("nix-steward")).toEqual({ type: "failed", line: "Offline \u00B7 last synced 14:20" });
    answer.refused = { status: 200, json: stewardBody("nix-steward", false) };
    await lost.model.readDigest("nix-steward");
    expect(lost.model.state.get().digests.get("nix-steward")).toEqual({ type: "absent" });

    const s = await fleetFixture(), h = hera(s.f, s.clock);
    await s.model.show(THE_FLEET);
    h.once(STEWARD, paced(40));
    await s.model.readDigest("nix-steward");
    expect([s.model.state.get().digests.get("nix-steward"), s.model.state.get().detailLines.size, s.model.state.get().line, digestAsks(s.f)]).toEqual([{ type: "loading" }, 0, null, 1]);
    await s.model.readDigest("nix-steward");
    expect(digestAsks(s.f)).toBe(1);
    await s.model.loadSteward("nix-steward");
    expect([count(s.f, STEWARD), s.model.state.get().stewardDetails.size]).toEqual([1, 0]);
    await s.clock.advance(39_000); await tick(s.model, s.clock);
    expect([digestAsks(s.f), s.model.state.get().digests.get("nix-steward")]).toEqual([1, { type: "loading" }]);
    await s.clock.advance(1_000); await tick(s.model, s.clock);
    expect([digestAsks(s.f), s.model.state.get().digests.get("nix-steward")]).toEqual([2, { type: "text", digest: NIX_DIGEST }]);
    expect(NIX_DIGEST.text).toContain("Two workers idle.");
    await s.clock.advance(120_000); await tick(s.model, s.clock);
    expect(digestAsks(s.f)).toBe(2);
  });

  // A 429 that names no wait is asked again 30 s on; refused a second time,
  // the digest says why, hera's reason as it stands, and is not asked for a
  // third time until John taps again.
  it("aDigestRefusedTwiceSaysWhyAndIsNotAskedForAThirdTime", async () => {
    const { f, clock, model } = await fleetFixture(), h = hera(f, clock);
    await model.show(THE_FLEET);
    h.once(STEWARD, paced(null));
    await model.readDigest("nix-steward");
    expect(model.state.get().digests.get("nix-steward")).toEqual({ type: "loading" });
    await clock.advance(29_000); await tick(model, clock);
    expect(digestAsks(f)).toBe(1);
    h.once(STEWARD, paced(20));
    await clock.advance(1_000); await tick(model, clock);
    expect([digestAsks(f), model.state.get().digests.get("nix-steward")]).toEqual([2, { type: "failed", line: "Too many requests: wait 20 s." }]);
    await clock.advance(120_000); await tick(model, clock);
    expect(digestAsks(f)).toBe(2);
    await model.readDigest("nix-steward");
    expect([digestAsks(f), model.state.get().digests.get("nix-steward")?.type]).toEqual([3, "text"]);
  });

  // When a refused digest's wait ends, John's own ask goes before the details
  // that are due at the same tick. hera's budget earns one token in the wait
  // it names (C3.2): the digest's retry takes it and is served, and the
  // steward's own read, refused in its turn, keeps what it showed, says
  // nothing, and is made when its own wait ends.
  it("aRefusedDigestsRetryGoesBeforeTheStewardsOwnReadAndTakesHerasOneToken", async () => {
    const { f, clock, model } = await fleetFixture();
    hera(f, clock);
    // hera's budget for the details (C3.2): `next` answers one request when
    // it is set; and while `left` is a number, that many requests are served
    // and every later one is refused 429 with a wait of 2 s.
    const budget: { next: Answer | null; left: number | null } = { next: null, left: null };
    f.on("GET", STEWARD, (request) => {
      if (budget.next !== null) {
        const answer = budget.next;
        budget.next = null;
        return answer;
      }
      if (budget.left !== null) {
        const served = budget.left > 0;
        budget.left = Math.max(0, budget.left - 1);
        if (!served) return paced(2);
      }
      return { status: 200, json: stewardBody("nix-steward", request.query === DIGEST) };
    });
    await model.show(NIX);
    const shown = model.state.get().stewardDetails.get("nix-steward");
    expect([shown === undefined, queries(f, STEWARD)]).toEqual([false, [""]]);
    await clock.advance(20_000);
    budget.next = paced(10);
    await model.readDigest("nix-steward");
    expect([model.state.get().digests.get("nix-steward"), queries(f, STEWARD)]).toEqual([{ type: "loading" }, ["", DIGEST]]);
    // The wait ends as the detail's own 30 s do: both are due at this tick, and hera has one token for them.
    budget.left = 1;
    await clock.advance(10_000); await tick(model, clock);
    expect(queries(f, STEWARD)).toEqual(["", DIGEST, DIGEST, ""]);              // John's ask went before the steward's own read
    expect(model.state.get().digests.get("nix-steward")).toEqual({ type: "text", digest: NIX_DIGEST });
    expect([model.state.get().stewardDetails.get("nix-steward") === shown, model.state.get().detailLines.size]).toEqual([true, 0]);
    // Its own read was refused with a wait of 2 s: it is made again when that wait ends, and not 30 s on.
    budget.left = null;
    await clock.advance(1_000); await tick(model, clock);
    expect(queries(f, STEWARD)).toHaveLength(4);
    await clock.advance(1_000); await tick(model, clock);
    expect(queries(f, STEWARD)).toEqual(["", DIGEST, DIGEST, "", ""]);
  });

  // A detail is due at a wait's end only when its own read was refused. A
  // digest's 429 holds the steward's detail for its wait, but the detail's
  // own read was served: it keeps its 30 s, and no read of it goes beside the
  // digest's retry. Once its own read has been refused, a digest's later wait
  // leaves it due when that wait ends.
  it("aDigestsWaitDoesNotMakeTheStewardsOwnReadDueWhenItEnds", async () => {
    const { f, clock, model } = await fleetFixture(), h = hera(f, clock), asked = (): string[] => queries(f, STEWARD);
    await model.show(NIX);
    await clock.advance(5_000);
    h.once(STEWARD, paced(10));
    await model.readDigest("nix-steward");
    expect(asked()).toEqual(["", DIGEST]);
    await model.loadSteward("nix-steward");
    expect(asked()).toEqual(["", DIGEST]);                                      // the digest's wait holds the detail too
    await clock.advance(10_000); await tick(model, clock);
    expect(asked()).toEqual(["", DIGEST, DIGEST]);                              // no read of the detail beside the digest's retry
    await clock.advance(14_000); await tick(model, clock);
    expect(asked()).toHaveLength(3);
    await clock.advance(1_000); await tick(model, clock);
    expect(asked()).toEqual(["", DIGEST, DIGEST, ""]);
    // The steward's own read is refused with a wait of 40 s; 5 s on, John's
    // ask is refused with a wait of 10 s, hera's newer word. The detail's own
    // read is still the one not served: it is due when that wait ends.
    h.once(STEWARD, paced(40));
    await clock.advance(30_000); await tick(model, clock);
    expect([asked().length, model.state.get().detailLines.size]).toEqual([5, 0]);
    await clock.advance(5_000);
    h.once(STEWARD, paced(10));
    await model.readDigest("nix-steward");
    expect(asked()).toHaveLength(6);
    await clock.advance(9_000); await tick(model, clock);
    expect(asked()).toHaveLength(6);
    await clock.advance(1_000); await tick(model, clock);
    expect(asked().slice(6)).toEqual([DIGEST, ""]);
  });

  // A purge drops a digest that waits to be asked for again, with its wait:
  // nothing of it is asked for afterwards. And while the page may not read,
  // the ask waits on.
  it("aPurgeDropsAWaitingDigestAndNoAskIsMadeWhileTheAppMayNotRead", async () => {
    const { f, clock, model, may } = await fleetFixture(), h = hera(f, clock);
    await model.show(THE_FLEET);
    h.once(STEWARD, paced(10));
    await model.readDigest("nix-steward");
    expect(model.state.get().digests.get("nix-steward")).toEqual({ type: "loading" });
    may.value = false;
    await clock.advance(10_000); await tick(model, clock);
    expect([digestAsks(f), model.state.get().digests.get("nix-steward")]).toEqual([1, { type: "loading" }]);
    may.value = true;
    await clock.advance(1_000); await tick(model, clock);
    expect([digestAsks(f), model.state.get().digests.get("nix-steward")?.type]).toEqual([2, "text"]);
    h.once(STEWARD, paced(10));
    await model.readDigest("nix-steward");
    expect([model.state.get().digests.get("nix-steward"), digestAsks(f)]).toEqual([{ type: "loading" }, 3]);
    model.forget();
    expect(model.isEmpty).toBe(true);
    await clock.advance(60_000); await tick(model, clock);
    expect([digestAsks(f), model.state.get().digests.size]).toEqual([3, 0]);
  });

  // A read of the snapshot, or of a detail, that was on its way at a purge
  // and that the purge's new epoch drops is due at once when the page may
  // read again, and not at its 30 s. The clock here stands still, where a
  // read left not due would never be made again.
  it("aReadAPurgeDropsIsDueAtTheNextTickUnderAClockThatStandsStill", async () => {
    for (const path of [FLEET, STEWARD]) {
      const fx = await fleetFixture(), { f, clock, may } = fx;
      hera(f, clock);
      const { model, release } = holding(fx, path, 1);
      await model.show(NIX);
      expect([model.state.get().snapshot === null, model.state.get().stewardDetails.has("nix-steward")], path).toEqual([false, true]);
      const reading = path === STEWARD ? model.loadSteward("nix-steward") : model.refresh();
      await settle();
      expect(count(f, path), path).toBe(2);
      may.value = false; model.forget();                                        // the purge, as the page leaves the front
      release(); await reading;
      expect([model.isEmpty, model.isShown(NIX)], path).toEqual([true, true]);
      const snapshots = count(f, FLEET), details = count(f, STEWARD);
      await tick(model, clock);
      expect([model.isEmpty, count(f, FLEET), count(f, STEWARD)], path).toEqual([true, snapshots, details]);
      may.value = true;                                                         // back in front, at the same instant
      await tick(model, clock);
      expect([count(f, FLEET), count(f, STEWARD)], path).toEqual([snapshots + 1, details + 1]);
      const state = model.state.get();
      expect([state.snapshot === null, state.stewardDetails.has("nix-steward"), state.line, state.detailLines.size], path).toEqual([false, true, null, 0]);
    }
  });

  // A purge forgets a digest's wait with the digest. John's next ask, still
  // on its way when the old wait would have ended, is then not made a second
  // time beside itself.
  it("aPurgeForgetsADigestsWaitSoThatTheNextAskIsNotDoubled", async () => {
    const fx = await fleetFixture(), { f, clock } = fx, h = hera(f, clock), { model, release } = holding(fx, STEWARD, 1);
    await model.show(THE_FLEET);
    h.once(STEWARD, paced(10));
    await model.readDigest("nix-steward");
    expect([model.state.get().digests.get("nix-steward"), digestAsks(f)]).toEqual([{ type: "loading" }, 1]);
    model.forget(); await model.refresh();
    const asking = model.readDigest("nix-steward"); await settle();
    expect([model.state.get().digests.get("nix-steward"), digestAsks(f)]).toEqual([{ type: "loading" }, 2]);
    await clock.advance(10_000); await tick(model, clock);
    expect(digestAsks(f)).toBe(2);                                              // the forgotten wait asks nothing beside the ask on its way
    release(); await asking;
    expect(model.state.get().digests.get("nix-steward")).toEqual({ type: "text", digest: NIX_DIGEST });
  });
});

describe("FleetModelContractTests.swift", () => {
  // The plan's lines, among the Swift's: a Fleet row takes its doing line
  // from the on-screen read alone, and never from a session's detail the
  // model holds. The detail's `doing` is the doing line whatever its kind
  // (C3.7, C11.9), a watcher's among them, which the on-screen read leaves
  // out: the steward's session, at its doorbell, reads what it said on its
  // row while its detail, held beside it, says `watcher armed`. And a row the
  // on-screen read has not served yet shows no line, whatever a detail holds.
  it("aFleetRowTakesItsDoingLineFromTheOnScreenReadAloneAndNeverFromADetail", async () => {
    const { f, clock, model } = await fleetFixture(), path = SESSIONS + "/" + IDS.steward, asks = (): string[] => queries(f, SESSIONS);
    hera(f, clock);
    const row = (id: string): FleetRow => model.fleetRow(model.session(id)!, clock.now(), ZONE)!;
    await model.show(THE_FLEET); await model.show(session(IDS.steward)); await model.show(session(IDS.andoria));
    expect([model.state.get().sessionDetails.get(IDS.steward)?.doing, model.state.get().sessionDetails.get(IDS.andoria)?.doing])
      .toEqual(["watcher armed", "workflow ledger-check 3/5 \u00B7 6m12s"]);
    expect([asks(), model.state.get().reads.size]).toEqual([[], 0]);
    expect([row(IDS.steward).last, row(IDS.andoria).last]).toEqual([null, null]);     // no detail's line comes onto a row
    model.rowsShown([IDS.steward, IDS.andoria], "a"); await tick(model, clock);
    const said = "said 14:11 \"Asked nix-4 on +nix-config; waiting for the answer.\"";
    expect([model.state.get().reads.get(IDS.steward)?.doing, model.state.get().sessionDetails.get(IDS.steward)?.doing]).toEqual([null, "watcher armed"]);
    // The plan's: the detail is held, whose doing is "watcher armed"; the on-screen read served the row doing null and its said line.
    const last = model.fleetRow(model.session(IDS.steward)!, T0, "America/Los_Angeles")!.last;
    expect([last?.startsWith("said 14:11 \"Asked nix-4 on +nix-config"), last === "doing: watcher armed"]).toEqual([true, false]);
    expect([row(IDS.steward).last, row(IDS.andoria).last]).toEqual([said, "doing: workflow ledger-check 3/5 \u00B7 6m12s"]);
    // The details are read again at their 30 s, the rows with them: the row still reads the on-screen read's line.
    await clock.advance(30_000); await tick(model, clock);
    expect([count(f, path), asks().length]).toEqual([2, 2]);
    expect([row(IDS.steward).last, row(IDS.steward).accessibilityLabel.includes("doing:")]).toEqual([said, false]);
    // The row is the snapshot's row under the snapshot's clock: without one there is none.
    const listed = model.session(IDS.steward)!;
    model.forget();
    expect(model.fleetRow(listed, clock.now(), ZONE)).toBeNull();
  });
});

describe("the plan's own cases", () => {
  // A detail's read waits for no snapshot: a view that opens while the
  // snapshot cannot be read has its detail read all the same, and at its 30 s
  // again, each read saying of itself what it came to. With no snapshot held
  // a last response is grey by its own read's age alone.
  it("aDetailIsReadThoughNoSnapshotIsHeld", async () => {
    const { f, clock, model } = await fleetFixture();
    hera(f, clock);
    f.on("GET", FLEET, { fail: true });
    await model.show(session(IDS.clio)); await model.show(session(IDS.ares));
    const state = model.state.get();
    expect([state.snapshot, state.line, state.sessionDetails.has(IDS.ares), state.detailLines.size]).toEqual([null, OFFLINE_LINE, true, 0]);
    expect([model.lastResponseIsGrey(IDS.ares, clock.now() + 600_000), model.lastResponseIsGrey(IDS.clio, clock.now())]).toEqual([false, true]);
    await clock.advance(30_000); await tick(model, clock);
    expect([count(f, ARES), model.state.get().snapshot]).toEqual([2, null]);
  });

  // An answer outside 2xx that brought no body of hera's is something between
  // the page and hera speaking: the connection's line, under 500 too, and
  // never the device's line for a refusal. A 429 of its kind names no wait of
  // hera's, so none is waited out; and an answer in a form this build cannot
  // read shows that line too.
  it("anAnswerToADetailThatIsNotHerasOwnShowsTheOfflineLineAndItsWaitIsNotWaitedOut", async () => {
    const { f, clock, model } = await fleetFixture(), h = hera(f, clock), key = shownKey(session(IDS.ares));
    await model.show(session(IDS.ares));
    const shown = model.state.get().sessionDetails.get(IDS.ares);
    const pages: Answer[] = [{ status: 404, text: "<html><body>404 Not Found</body></html>" }, { status: 502, text: "<html><body>502 Bad Gateway</body></html>" },
      { status: 429, json: { retry_after_s: 40 } }, { status: 200, json: { session: null } }];
    for (const [n, page] of pages.entries()) {
      h.once(ARES, page);
      await model.loadSession(IDS.ares);
      expect([model.state.get().detailLines.get(key), model.state.get().sessionDetails.get(IDS.ares) === shown, model.state.get().line], String(n)).toEqual([OFFLINE_LINE, true, null]);
    }
    expect(count(f, ARES)).toBe(5);                                             // no wait held any of them back
    await model.loadSession(IDS.ares);
    expect([count(f, ARES), model.state.get().detailLines.size]).toEqual([6, 0]);
  });

  // X6 of the fix wave (m4; C3.7 names the session a detail is of): a
  // detail hera served that is of another session than the one asked for is
  // no answer that could be read. Nothing of it is kept, under the id asked
  // for or under its own: the detail's own line says the connection's line,
  // what was held stays, and the next read that is the session's own takes
  // the line away.
  it("aDetailForAnotherSessionIsKeptOfNone", async () => {
    const { f, clock, model } = await fleetFixture(), h = hera(f, clock), key = shownKey(session(IDS.ares));
    // The first read of all brings another session's detail: nothing is held of either.
    h.once(ARES, { status: 200, json: detailBody(IDS.andoria) });
    await model.show(session(IDS.ares));
    let state = model.state.get();
    expect([state.sessionDetails.size, state.detailLines.get(key), state.line]).toEqual([0, OFFLINE_LINE, null]);
    expect(JSON.stringify([...state.sessionDetails])).not.toContain(IDS.andoria);
    // The session's own: kept, and the line gone.
    await model.loadSession(IDS.ares);
    state = model.state.get();
    const own = state.sessionDetails.get(IDS.ares);
    expect([own?.session.id, state.sessionDetails.size, state.detailLines.size]).toEqual([IDS.ares, 1, 0]);
    // Another's again: what is held stays as it was, under the line.
    h.once(ARES, { status: 200, json: detailBody(IDS.andoria) });
    await model.loadSession(IDS.ares);
    state = model.state.get();
    expect([state.sessionDetails.get(IDS.ares) === own, state.sessionDetails.has(IDS.andoria), state.sessionDetails.size, state.detailLines.get(key)])
      .toEqual([true, false, 1, OFFLINE_LINE]);
    expect(count(f, ARES)).toBe(3);
  });

  // A call that was never sent, and one dropped because the pairing ended,
  // say nothing of hera: nothing is kept, no line is shown, a digest's entry
  // goes so that John's next tap asks again, and no read follows a detail's,
  // whatever its row did meanwhile.
  it("aDetailOrADigestNeverSentOrDroppedKeepsNothingAndShowsNoLine", async () => {
    for (const came of ["unsent", "dropped"] as const) {
      const fx = await fleetFixture(), { f, clock, flow, startChat } = fx, h = hera(f, clock);
      let sends = true, calls = 0;
      const told: FleetState[] = [];
      const model = new FleetModel({ call: (endpoint) => { calls += 1; return sends ? flow.call(endpoint) : Promise.resolve({ type: came }); }, startChat,
        now: clock.now, offlineLine: () => OFFLINE_LINE, mayRead: () => true });
      await model.show(session(IDS.ares)); await model.show(NIX);
      h.once(ARES, { status: 503, json: refusal("unavailable", "hera is restarting.") });
      await model.loadSession(IDS.ares);
      const before = model.state.get();
      model.state.subscribe((state) => told.push(state));
      sends = false; calls = 0;
      await model.loadSession(IDS.ares); await model.loadSteward("nix-steward");
      expect([calls, model.state.get() === before, before.detailLines.size, told.length], came).toEqual([2, true, 1, 0]);
      await model.readDigest("nix-steward");
      expect([calls, model.state.get().digests.has("nix-steward"), told.map((state) => state.digests.get("nix-steward")?.type)], came).toEqual([3, false, ["loading", undefined]]);
      // At their 30 s the snapshot and the two details are each asked for once, and no call follows any of them.
      await clock.advance(30_000); await tick(model, clock);
      expect([calls, model.state.get().detailLines.get(shownKey(session(IDS.ares))), model.state.get().line], came).toEqual([6, "hera is restarting.", null]);
      sends = true;
      await model.readDigest("nix-steward");
      expect(model.state.get().digests.get("nix-steward"), came).toEqual({ type: "text", digest: NIX_DIGEST });
    }
  });

  // A listener of the model's state that throws, and a call that throws,
  // stop no detail's read and no digest's: the reply is kept all the same,
  // what was thrown is handed to `onFault`, no load rejects, no read is left
  // on its way and no digest is left `loading`.
  it("aListenerOrACallThatThrowsLeavesNoDetailOnItsWayAndNoDigestLoading", async () => {
    const { f, clock, flow, startChat } = await fleetFixture();
    hera(f, clock);
    const faults: unknown[] = [], thrown = new Error("a listener's own fault"), broken = new Error("a call's own fault");
    let breaks = false;
    const model = new FleetModel({ call: (endpoint) => (breaks ? Promise.reject(broken) : flow.call(endpoint)), startChat, now: clock.now,
      offlineLine: () => OFFLINE_LINE, mayRead: () => true, onFault: (error) => faults.push(error) });
    await model.show(THE_FLEET);
    const quiet = model.state.subscribe(() => { throw thrown; });
    await model.loadSession(IDS.ares); await model.loadSteward("nix-steward");
    expect([model.state.get().sessionDetails.has(IDS.ares), model.state.get().stewardDetails.has("nix-steward"), faults]).toEqual([true, true, [thrown, thrown]]);
    await model.readDigest("nix-steward");
    expect([model.state.get().digests.get("nix-steward")?.type, faults.length]).toEqual(["text", 4]);         // `loading`, then the text: the listener threw at each
    quiet();
    breaks = true;
    await model.loadSession(IDS.ares); await model.loadSteward("nix-steward"); await model.readDigest("nix-steward");
    expect([count(f, ARES), count(f, STEWARD), faults.slice(4)]).toEqual([1, 2, [broken, broken, broken]]);
    expect([model.state.get().digests.has("nix-steward"), model.state.get().detailLines.size]).toEqual([false, 0]);
    breaks = false;
    await model.loadSession(IDS.ares); await model.loadSteward("nix-steward"); await model.readDigest("nix-steward");
    expect([count(f, ARES), count(f, STEWARD), model.state.get().digests.get("nix-steward")?.type, faults.length]).toEqual([2, 4, "text", 7]);
  });

  // The state is set once for each change and one once read stays what it
  // was: a detail that is kept sets it once, with its line taken away in the
  // same set; a 429 with no line standing sets none; and each map is
  // replaced, never changed in place.
  it("aDetailsReadSetsTheStateOnceAndAStateOnceReadStaysWhatItWas", async () => {
    const { f, clock, model } = await fleetFixture(), h = hera(f, clock), key = shownKey(session(IDS.ares));
    await model.show(THE_FLEET);
    const told: FleetState[] = [];
    model.state.subscribe((state) => told.push(state));
    h.once(ARES, { status: 404, json: refusal("session_not_listed", "Session not listed.") });
    await model.loadSession(IDS.ares);
    const refused = model.state.get();
    await model.loadSession(IDS.ares);
    const kept = model.state.get();
    expect(told.map((state) => [state.sessionDetails.size, state.detailLines.get(key) ?? null])).toEqual([[0, "Session not listed."], [1, null]]);
    expect([refused.detailLines.get(key), refused.sessionDetails.size, kept.sessionDetails === refused.sessionDetails, kept.detailLines === refused.detailLines])
      .toEqual(["Session not listed.", 0, false, false]);
    h.once(ARES, paced(null));
    await model.loadSession(IDS.ares);
    expect([told.length, model.state.get() === kept]).toEqual([2, true]);        // a 429 has no line, and none stood
    await model.loadSteward("nix-steward");
    const both = model.state.get();
    expect([told.length, both.sessionDetails === kept.sessionDetails, kept.stewardDetails.size, both.stewardDetails.size]).toEqual([3, true, 0, 1]);
    await model.readDigest("nix-steward");
    expect(told.slice(3).map((state) => state.digests.get("nix-steward")?.type)).toEqual(["loading", "text"]);
    expect([both.digests.size, model.state.get().stewardDetails === both.stewardDetails]).toEqual([0, true]);
  });

  // Two views may show one detail: its showing ends with the last of them,
  // and until then the early reads made in it stay counted.
  it("aDetailsShowingEndsWithItsLastView", async () => {
    const { f, clock, model } = await fleetFixture(), path = SESSIONS + "/" + IDS.director;
    hera(f, clock, { unread: [IDS.director] });
    await model.show(session(IDS.director)); await model.show(session(IDS.director));
    expect(count(f, path)).toBe(2);                                             // the second view's read is the showing's first early one
    for (const reads of [3, 4]) {
      await clock.advance(5_000); await tick(model, clock);
      expect(count(f, path)).toBe(reads);
    }
    model.hide(session(IDS.director));                                          // one view goes: the showing goes on, its three made
    await clock.advance(5_000); await tick(model, clock);
    expect([count(f, path), model.isShown(session(IDS.director))]).toEqual([4, true]);
    model.hide(session(IDS.director));
    await clock.advance(60_000); await tick(model, clock);
    expect(count(f, path)).toBe(4);
    await model.show(session(IDS.director));                                    // a new showing
    await clock.advance(5_000); await tick(model, clock);
    expect(count(f, path)).toBe(6);
  });
});
