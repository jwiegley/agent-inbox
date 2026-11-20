// The fleet model's on-screen read (C3.7, CC-53): which rows the views tell
// it are on screen, when it asks hera for their said and doing lines, what it
// keeps of the reply, and what an ask that fails leaves. Two groups of tests:
// the cases of FleetModelContractTests.swift on the on-screen read, each
// under its Swift name, then the plan's own.
//
// Where a web test differs from the Swift's, each for a rule of the web's:
// - hera's answers are scripted, a rule standing until a newer one takes its
//   place, where the Swift's fake answers one request from a script and the
//   next from its fixture. So a test that makes one ask fail scripts the
//   served answer again once that ask has failed.
// - An ask hera is slow to answer is a rule that answers when the test says
//   so, where the Swift holds a listener of its fake.
// - A moment is a number of milliseconds on the test's clock, which starts at
//   T0, the `at` of the samples; the Swift's 29 s is 29,000.
// - The Swift's `tick(now:)` is the two calls it is made of, `clockMoved()`
//   and `readDue(nowMs)`, which the session makes apart.
// - A view is named by a string, where the Swift's is named by a UUID.
// - The call is the answer flow's (`call`), which alone reads what a failed
//   call means, where the Swift's model catches its client's errors. There is
//   one origin, so an ask that got no answer is one request the scripted
//   gateway met, where the Swift's fake records no call that neither of its
//   two listeners took.
// - Every fleet this client reads serves its sessions: there is no older
//   gateway, and no test here reads `servesSessions`.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7".
import { describe, expect, it } from "vitest";
import { CALL_TIMEOUT_MS } from "../../../src/core/net/client";
import { SESSIONS_LIMIT } from "../../../src/core/net/endpoints";
import { clockOld } from "../../../src/core/side/clock";
import { FleetModel } from "../../../src/core/side/fleetModel";
import type { FleetState } from "../../../src/core/side/fleetModel";
import type { FleetRow } from "../../../src/core/side/rows";
import type { JsonValue } from "../../../src/core/wire/json";
import { formatWireTime, parseWireTime } from "../../../src/core/wire/time";
import { settle } from "../../support/clock";
import type { TestClock } from "../../support/clock";
import { OFFLINE_LINE, fleetFixture, scriptFleet } from "../../support/fleetFixture";
import { AT, IDS, detailBody, fleetBody, readsBody } from "../../support/fleetSamples";
import { T0 } from "../../support/keys";
import { refusal } from "../../support/pages";
import type { Answer, ScriptedFetch } from "../../support/scriptedFetch";

const FLEET = "/v1/fleet";
const SESSIONS = "/v1/sessions";
const ZONE = "America/Los_Angeles";

// A row of a sample's list as its document holds it.
type Raw = { [key: string]: JsonValue };

// The queries of the asks for the rows on screen that the gateway has met, in their order.
const asksOf = (f: ScriptedFetch) => (): string[] => f.requests.filter((r) => r.path === SESSIONS).map((r) => r.query);

// How many reads of the snapshot the gateway has met.
const fleetReads = (f: ScriptedFetch) => (): number => f.requests.filter((r) => r.path === FLEET).length;

// The session ids an ask names, in its order.
const idsOf = (query: string): string[] => query.slice("ids=".length).split(",");

// The Swift's `tick(now:)`: the clock moved, and then what is due is read.
async function tick(model: FleetModel, clock: TestClock): Promise<void> {
  model.clockMoved();
  await model.readDue(clock.now());
}

// The wire time of the test's clock.
const wire = (clock: TestClock): string => formatWireTime(clock.now());

// hera serves every ask for the rows on screen from the samples, as of the test's clock.
function serveRows(f: ScriptedFetch, clock: TestClock): void {
  f.on("GET", SESSIONS, (request) => ({ status: 200, json: readsBody(idsOf(request.query), wire(clock)) }));
}

// hera's 429 for an ask, which names a wait of `seconds`.
function paced(seconds: number): Answer {
  return { status: 429, json: { error: { code: "rate_limited", reason: "Too many requests: wait " + seconds + " s.", args: { n: seconds }, retry_after_s: seconds } } };
}

// The session `id` of a sample's document reads `status`, for the reason of `code` and `text`.
function rowReads(raw: Raw, id: string, status: string, code: string, text: string): void {
  for (const session of raw.sessions as Raw[]) {
    if (session.id !== id) continue;
    session.status = status;
    session.reason = { code, text };
  }
}

// The stamps of `fleet-full` that move with hera's clock: its `at`, hera's
// listing and andoria-08's, with their sessions' `as_of` and the stewards'
// source.
const MOVING = ["2026-11-07T22:20:05.000Z", "2026-11-07T22:20:01.000Z", "2026-11-07T22:19:12.000Z"];

// The sample `fleet-full` as it travels, served `ms` later, after `change`
// has had it: each stamp of MOVING moved on by that much, so that nothing of
// it is older than it was. The Swift's `fleetJSON(movedBy:)`.
function movedBy(ms: number, change?: (raw: Raw) => void): JsonValue {
  const later = new Map(MOVING.map((stamp) => [stamp, formatWireTime(parseWireTime(stamp)! + ms)]));
  const move = (value: JsonValue): JsonValue => {
    if (typeof value === "string") return later.get(value) ?? value;
    if (Array.isArray(value)) return value.map(move);
    if (value === null || typeof value !== "object") return value;
    return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, move(one)]));
  };
  return move(fleetBody("fleet-full", change));
}

// The row of the session `id` as the model draws it now.
function rowOf(model: FleetModel, clock: TestClock, id: string): FleetRow {
  return model.fleetRow(model.session(id)!, clock.now(), ZONE)!;
}

describe("FleetModelContractTests.swift", () => {
  // The plan's lines, then the Swift's.
  it("theRowsOnScreenAreAskedForAndTheirLinesKept", async () => {
    const { f, clock, model } = await fleetFixture(), asks = asksOf(f);
    f.on("GET", "/v1/fleet", { status: 200, json: fleetBody("fleet-full") });
    f.on("GET", "/v1/sessions", (request) => ({ status: 200, json: readsBody(request.query.slice("ids=".length).split(",")) }));
    await model.show({ type: "fleet" });
    model.rowsShown([IDS.ares, IDS.andoria], "list");
    await model.readDue(clock.now());
    expect(asks()).toEqual(["ids=" + IDS.ares + "," + IDS.andoria]);
    expect(model.state.get().reads.get(IDS.andoria)!.doing).toBe("workflow ledger-check 3/5 \u00B7 6m12s");
    expect(model.state.get().readsAt.get(IDS.ares)).toBe(AT);
    expect(model.fleetRow(model.session(IDS.andoria)!, T0, "America/Los_Angeles")!.last).toBe("doing: workflow ledger-check 3/5 \u00B7 6m12s");
    await clock.advance(1_000); await model.readDue(clock.now());
    expect(asks()).toHaveLength(1);                                             // the same rows: nothing until their 30 s

    await clock.advance(29_000); await tick(model, clock);
    expect(asks()).toHaveLength(2);
    expect(model.state.get().readsAt.get(IDS.ares)).toBe(AT);                   // the reply's own `at`, hera's clock, whatever the device's reads
    model.rowsShown([], "list");
    await clock.advance(60_000); await tick(model, clock);
    expect(asks()).toHaveLength(2);                                             // no row on screen: nothing to ask for
    model.forget();
    expect([model.state.get().reads.size, model.state.get().readsAt.size, model.isEmpty]).toEqual([0, 0, true]);
  });

  // Two Fleet views at once: each tells its own rows, they are asked for in
  // one call, and one view's leaving drops its rows alone.
  it("twoViewsRowsAreAskedForTogetherAndOneViewsLeavingKeepsTheOthers", async () => {
    const { f, clock, model } = await fleetFixture(), asks = asksOf(f);
    scriptFleet(f); serveRows(f, clock);
    await model.show({ type: "fleet" }); await model.show({ type: "fleet" });
    model.rowsShown([IDS.ares, IDS.andoria], "a");
    model.rowsShown([IDS.andoria, IDS.clio], "b");
    await tick(model, clock);
    expect(asks()).toEqual(["ids=" + IDS.ares + "," + IDS.andoria + "," + IDS.clio]);
    const first = wire(clock), earlier = model.state.get(), ares = earlier.reads.get(IDS.ares);
    model.rowsShown([], "a"); model.hide({ type: "fleet" });                   // the first view goes; the second still shows
    await clock.advance(30_000); await tick(model, clock);
    expect(asks()).toEqual(["ids=" + IDS.ares + "," + IDS.andoria + "," + IDS.clio, "ids=" + IDS.andoria + "," + IDS.clio]);
    const state = model.state.get();
    expect(state.reads.get(IDS.clio)).toBeDefined();
    // A reply replaces the lines of the sessions it serves and no others: the
    // row asked for earlier and absent from this ask keeps its line, with the
    // time of the read that served it.
    expect(ares?.said).not.toBeNull();
    expect(state.reads.get(IDS.ares)).toBe(ares);
    expect([state.readsAt.get(IDS.ares), state.readsAt.get(IDS.andoria), state.reads.size]).toEqual([first, wire(clock), 3]);
    // A state once read stays what it was: its maps are replaced, never changed in place.
    expect([earlier.readsAt.get(IDS.andoria), earlier.reads.get(IDS.andoria) === state.reads.get(IDS.andoria)]).toEqual([first, false]);
  });

  // The paced half of the Swift's `aPacedOrOlderGatewayChangesNothingShown`,
  // under the plan's name for it: its other half is an older gateway's, which
  // this client never meets.
  it("aPacedAskChangesNothingShown", async () => {
    const { f, clock, model } = await fleetFixture(), asks = asksOf(f);
    scriptFleet(f);
    await model.show({ type: "fleet" }); model.rowsShown([IDS.ares], "a");
    f.on("GET", SESSIONS, paced(7));
    const before = model.state.get();
    await model.readDue(clock.now());
    expect(asks()).toHaveLength(1);
    expect(model.state.get()).toBe(before);                                     // nothing held changed, and no line is shown
    expect([before.reads.size, before.line]).toEqual([0, null]);
    serveRows(f, clock);
    await clock.advance(6_000); await tick(model, clock);
    expect(asks()).toHaveLength(1);
    await clock.advance(1_000); await tick(model, clock);
    expect([asks().length, model.state.get().reads.has(IDS.ares)]).toEqual([2, true]);
  });

  it("aLineReadBeforeAPurgeIsNotKept", async () => {
    const { f, clock, model } = await fleetFixture(), asks = asksOf(f);
    scriptFleet(f);
    let answer!: (a: Answer) => void;
    f.on("GET", SESSIONS, () => new Promise((resolve) => { answer = resolve; }));
    await model.show({ type: "fleet" }); model.rowsShown([IDS.ares], "a");
    const asking = tick(model, clock); await settle();                          // hera has the ask; its reply is to come
    expect(asks()).toHaveLength(1);
    model.forget();
    answer({ status: 200, json: readsBody([IDS.ares]) }); await asking;
    expect([model.state.get().reads.size, model.isEmpty]).toEqual([0, true]);
  });

  // The plan's lines, then the Swift's: the rows are asked for only while the
  // Fleet itself is shown and the model may read, and a tick that asks for
  // none starts no pace, so they are asked for at the first tick after both
  // hold.
  it("noRowIsAskedForWhileTheFleetIsNotShownOrTheModelMayNotRead", async () => {
    const { f, clock, model, may } = await fleetFixture(), asks = asksOf(f);
    f.on("GET", "/v1/fleet", { status: 200, json: fleetBody("fleet-full") });
    f.on("GET", "/v1/sessions/" + IDS.ares, { status: 200, json: detailBody(IDS.ares) });      // the detail that the session's view reads
    await model.show({ type: "session", id: IDS.ares });                        // a detail is shown, the Fleet's list is not
    model.rowsShown([IDS.ares], "list");
    await model.readDue(clock.now());
    expect(asks()).toEqual([]);
    await model.show({ type: "fleet" }); may.value = false;
    await clock.advance(2_000); await model.readDue(clock.now());
    expect(asks()).toEqual([]);

    expect(model.session(IDS.ares)?.title).toBe("ares-pipeline");               // the snapshot was held all the while
    serveRows(f, clock);
    may.value = true;
    await clock.advance(1_000); await tick(model, clock);
    expect(asks()).toEqual(["ids=" + IDS.ares]);
  });

  // The plan's case `anAskNotServedIsMadeAgainInTenSecondsAndNoFailureTouchesTheLine`,
  // under the Swift's name, a Swift test's name being written once: the
  // plan's lines, then the Swift's.
  it("anyOtherFailureLeavesTheLinesAsTheyWereAndAnAskNotServedIsMadeAgainInTenSeconds", async () => {
    // The plan's: rows [ares] asked and served, and the ask at its 30 s fails.
    const fails: { what: string; answer: Answer; againMs: number }[] = [
      { what: "a 503", answer: { status: 503, json: refusal("unavailable", "hera is restarting.") }, againMs: 10_000 },
      { what: "no answer", answer: { fail: true }, againMs: 10_000 },
      { what: "a 429 that names no wait", answer: { status: 429, json: refusal("rate_limited", "Too many requests.") }, againMs: 10_000 },
      { what: "a 429 that names 7 s", answer: paced(7), againMs: 7_000 },
      { what: "a 400", answer: { status: 400, json: refusal("malformed", "Malformed request.") }, againMs: 30_000 },
    ];
    for (const { what, answer, againMs } of fails) {
      const { f, clock, model } = await fleetFixture(), asks = asksOf(f);
      scriptFleet(f);
      await model.show({ type: "fleet" }); model.rowsShown([IDS.ares], "list");
      await model.readDue(clock.now());
      const line = model.state.get().reads.get(IDS.ares);
      expect([asks().length, line?.said === null], what).toEqual([1, false]);
      f.on("GET", SESSIONS, answer);
      await clock.advance(30_000); await model.readDue(clock.now());            // the ask at its 30 s, which fails
      expect([asks().length, model.state.get().reads.get(IDS.ares) === line, model.state.get().readsAt.get(IDS.ares), model.state.get().line], what)
        .toEqual([2, true, AT, null]);
      serveRows(f, clock);
      await clock.advance(againMs - 1); await model.readDue(clock.now());
      expect([asks().length, model.state.get().line], what).toEqual([2, null]);
      await clock.advance(1); await model.readDue(clock.now());
      expect([asks().length, model.state.get().readsAt.get(IDS.ares), model.state.get().line], what).toEqual([3, wire(clock), null]);
    }

    // The Swift's: five refusals, then a call that gets no answer and a 200
    // that is no on-screen read, each with how long after it the rows are
    // asked for again.
    const refused: { status: number; code: string; again: number }[] = [
      { status: 503, code: "unavailable", again: 10_000 }, { status: 500, code: "internal", again: 10_000 }, { status: 429, code: "rate_limited", again: 10_000 },
      { status: 404, code: "session_not_listed", again: 30_000 }, { status: 400, code: "malformed", again: 30_000 },
    ];
    const cases: { answer: Answer; again: number }[] = [
      ...refused.map(({ status, code, again }) => ({ answer: { status, json: refusal(code, "Refused.") }, again })),
      { answer: { fail: true }, again: 10_000 },
      { answer: { status: 200, json: { sessions: "none" } }, again: 30_000 },
    ];
    for (const [index, { answer, again }] of cases.entries()) {
      const { f, clock, model } = await fleetFixture(), asks = asksOf(f), gets = fleetReads(f);
      scriptFleet(f); serveRows(f, clock);
      await model.show({ type: "fleet" }); model.rowsShown([IDS.ares], "a"); await tick(model, clock);
      const lines = model.state.get().reads, times = model.state.get().readsAt;
      expect(lines.get(IDS.ares)?.said, String(index)).not.toBeNull();
      f.on("GET", SESSIONS, answer);
      model.rowsShown([IDS.ares, IDS.andoria], "a");
      const snapshots = gets();
      await clock.advance(2_000); await tick(model, clock);                     // the ask that fails, which brings no read of the snapshot
      expect([asks().length, gets(), model.state.get().reads, model.state.get().readsAt, model.state.get().line], String(index))
        .toEqual([2, snapshots, lines, times, null]);
      expect([model.state.get().reads === lines, model.state.get().readsAt === times], String(index)).toEqual([true, true]);
      serveRows(f, clock);
      await clock.advance(again - 1_000); await tick(model, clock);             // the same rows, a second before they are due again
      expect([asks().length, model.state.get().reads === lines, model.state.get().readsAt === times, model.state.get().line], String(index))
        .toEqual([2, true, true, null]);
      await clock.advance(1_000); await tick(model, clock);
      expect([asks().length, model.state.get().reads.get(IDS.andoria)?.doing === null, model.state.get().readsAt.get(IDS.ares)], String(index))
        .toEqual([3, false, wire(clock)]);
      await clock.advance(29_000); await tick(model, clock);
      expect(asks().length, String(index)).toBe(3);                             // served: the 30 s again
      await clock.advance(1_000); await tick(model, clock);
      expect([asks().length, model.state.get().line], String(index)).toEqual([4, null]);
    }
    // Twelve fleets and some ninety signed requests, beside whatever else the machine runs.
  }, 60_000);

  // The 10 s after an ask that got no answer count from when it failed, by
  // the device's clock then. First as this client loses an ask, to its one
  // time: the request hangs, and the client gives it up CALL_TIMEOUT_MS after
  // it went. Then the Swift's own numbers, an ask lost 23 s after it began,
  // which the Swift's two listeners' times come to: the rows are asked for
  // again 10 s after that, not at the next tick and not at the ask's own
  // 30 s.
  it("theTenSecondsAfterAnAskThatGotNoAnswerCountFromWhenItFailed", async () => {
    const own = await fleetFixture(), ownAsks = asksOf(own.f);
    scriptFleet(own.f);
    own.f.on("GET", SESSIONS, { hang: true });
    await own.model.show({ type: "fleet" }); own.model.rowsShown([IDS.ares], "a");
    const hanging = tick(own.model, own.clock); await settle();
    expect(ownAsks()).toHaveLength(1);
    await own.clock.advance(CALL_TIMEOUT_MS); await hanging;                    // given up: it failed 15 s after it began
    expect([own.clock.now() - T0, own.model.state.get().reads.size, own.model.state.get().line]).toEqual([15_000, 0, null]);
    serveRows(own.f, own.clock);
    await own.clock.advance(1_000); await tick(own.model, own.clock);
    expect(ownAsks(), "asked again a second after the failure").toHaveLength(1);
    await own.clock.advance(8_000); await tick(own.model, own.clock);
    expect(ownAsks(), "asked again nine seconds after the failure").toHaveLength(1);
    await own.clock.advance(1_000); await tick(own.model, own.clock);
    expect([ownAsks().length, own.model.state.get().reads.get(IDS.ares)?.said === null]).toEqual([2, false]);

    const { f, clock, flow, startChat } = await fleetFixture(), asks = asksOf(f);
    let holding = false, lose!: () => void;
    const model = new FleetModel({ call: (endpoint) => (holding ? new Promise((resolve) => { lose = () => resolve({ type: "lost" }); }) : flow.call(endpoint)),
      startChat, now: clock.now, offlineLine: () => OFFLINE_LINE, mayRead: () => true });
    scriptFleet(f); serveRows(f, clock);
    await model.show({ type: "fleet" }); model.rowsShown([IDS.ares], "a");
    holding = true;
    const asking = tick(model, clock); await settle();
    holding = false;
    await clock.advance(23_000); lose(); await asking;
    expect([asks(), model.state.get().reads.size]).toEqual([[], 0]);
    await clock.advance(1_000); await tick(model, clock);
    expect(asks(), "asked again a second after the failure").toEqual([]);
    await clock.advance(8_000); await tick(model, clock);
    expect(asks(), "asked again at the lost ask's 30 s").toEqual([]);
    await clock.advance(1_000); await tick(model, clock);
    expect([asks().length, model.state.get().reads.get(IDS.ares)?.said === null]).toEqual([1, false]);
  });

  // The plan's lines, then the Swift's: a read of the snapshot that changes a
  // row on screen, its word here, has the rows asked for again at the 2 s
  // pace, so that the row's doing line does not outlive its word by up to
  // 30 s. A read that changes only a row's ages, or a row that is not on
  // screen, asks for nothing before the 30 s.
  it("aSnapshotThatChangesARowOnScreenAsksForTheRowsAgain", async () => {
    const plan = await fleetFixture(), planAsks = asksOf(plan.f);
    scriptFleet(plan.f);
    await plan.model.show({ type: "fleet" }); plan.model.rowsShown([IDS.ares], "list");
    await plan.model.readDue(plan.clock.now());
    expect(planAsks()).toHaveLength(1);                                         // rows [ares] asked at T0
    const idle = (raw: Raw): void => rowReads(raw, IDS.ares, "idle", "at_prompt", "at its prompt");
    plan.f.on("GET", FLEET, { status: 200, json: fleetBody("fleet-full", (raw) => { raw.fleet_rev = 13; idle(raw); }) });
    await plan.model.frame({ fleet_rev: 13, at: AT });
    expect([plan.model.session(IDS.ares)?.status, plan.model.session(IDS.ares)?.reason.text]).toEqual(["idle", "at its prompt"]);
    await plan.clock.advance(1_999); await plan.model.readDue(plan.clock.now());
    expect(planAsks()).toHaveLength(1);
    await plan.clock.advance(1); await plan.model.readDue(plan.clock.now());
    expect(planAsks()).toEqual(["ids=" + IDS.ares, "ids=" + IDS.ares]);         // asked again, 28 s before its thirty
    // A snapshot that changes only ares's as_of and last_activity_at:
    plan.f.on("GET", FLEET, { status: 200, json: fleetBody("fleet-full", (raw) => {
      raw.fleet_rev = 14; idle(raw);
      for (const session of raw.sessions as Raw[]) if (session.id === IDS.ares) { session.as_of = "2026-11-07T22:20:06.000Z"; session.last_activity_at = "2026-11-07T22:20:06.000Z"; }
    }) });
    await plan.model.frame({ fleet_rev: 14, at: AT });
    expect([plan.model.state.get().snapshot?.fleet_rev, plan.model.session(IDS.ares)?.as_of]).toEqual([14, "2026-11-07T22:20:06.000Z"]);
    await plan.clock.advance(2_000); await plan.model.readDue(plan.clock.now());
    expect(planAsks()).toHaveLength(2);
    await plan.clock.advance(27_999); await plan.model.readDue(plan.clock.now());
    expect(planAsks()).toHaveLength(2);                                         // nothing before the thirty
    await plan.clock.advance(1); await plan.model.readDue(plan.clock.now());
    expect(planAsks()).toHaveLength(3);

    const { f, clock, model } = await fleetFixture(), asks = asksOf(f);
    scriptFleet(f);
    await model.show({ type: "fleet" }); model.rowsShown([IDS.andoria], "a"); await tick(model, clock);
    expect([asks().length, model.state.get().reads.get(IDS.andoria)?.doing === null]).toEqual([1, false]);
    // Only ages, and the revision: nothing to ask for.
    f.on("GET", FLEET, { status: 200, json: movedBy(3_000, (raw) => { raw.fleet_rev = 13; }) });
    await clock.advance(3_000); await model.frame({ fleet_rev: 13, at: wire(clock) }); await tick(model, clock);
    expect([model.state.get().snapshot?.fleet_rev, model.state.get().snapshot?.at, asks().length]).toEqual([13, wire(clock), 1]);
    // ares-pipeline and the steward's session change, neither on screen.
    f.on("GET", FLEET, { status: 200, json: fleetBody("fleet-full", (raw) => {
      for (const id of [IDS.ares, IDS.steward]) rowReads(raw, id, "working", "turn_running", "turn running");
    }) });
    await clock.advance(3_000); await model.refresh(); await tick(model, clock);
    expect([model.session(IDS.ares)?.status, model.session(IDS.steward)?.status, asks().length]).toEqual(["working", "working", 1]);
    // andoria's own row goes idle: asked for at the tick, 6 s after the last ask.
    f.on("GET", FLEET, { status: 200, json: fleetBody("fleet-full", (raw) => rowReads(raw, IDS.andoria, "idle", "at_prompt", "at its prompt")) });
    await model.refresh();
    expect([model.session(IDS.andoria)?.status, asks().length]).toEqual(["idle", 1]);
    await tick(model, clock);
    expect(asks()).toHaveLength(2);
    // A change that comes within 2 s of an ask waits for the pace, and is asked for once.
    f.on("GET", FLEET, { status: 200, json: fleetBody("fleet-full") });
    await clock.advance(1_000); await model.refresh(); await tick(model, clock);
    expect(asks()).toHaveLength(2);
    await clock.advance(1_000); await tick(model, clock);
    expect(asks()).toHaveLength(3);
    await clock.advance(29_000); await tick(model, clock);
    expect(asks()).toHaveLength(3);
    await clock.advance(1_000); await tick(model, clock);
    expect(asks()).toHaveLength(4);
  });

  // While the asks for the rows fail and the snapshot is still read, the
  // lines the model keeps are drawn grey once their read is more than 90 s
  // behind the snapshot, a doing line and a said line alike, and not before.
  // The fleet follows the test's clock here, so each 30 s read brings a
  // snapshot stamped then, with nothing of it older than it was.
  it("linesHeldWhileTheirAsksFailGreyOnceTheirReadIsNinetySecondsBehindTheSnapshot", async () => {
    const { f, clock, model } = await fleetFixture(), asks = asksOf(f);
    f.on("GET", FLEET, () => ({ status: 200, json: movedBy(clock.now() - T0) }));
    serveRows(f, clock);
    await model.show({ type: "fleet" }); model.rowsShown([IDS.ares, IDS.andoria], "a"); await tick(model, clock);
    const lines = model.state.get().reads, served = wire(clock);
    expect([rowOf(model, clock, IDS.andoria).last, rowOf(model, clock, IDS.andoria).lastGrey]).toEqual(["doing: workflow ledger-check 3/5 \u00B7 6m12s", false]);
    expect([rowOf(model, clock, IDS.ares).last?.startsWith("said "), rowOf(model, clock, IDS.ares).lastGrey]).toEqual([true, false]);
    f.on("GET", SESSIONS, { status: 503, json: refusal("unavailable", "hera is restarting.") });
    for (const step of [1, 2, 3, 4]) {
      await clock.advance(30_000); await tick(model, clock);
      const state = model.state.get(), after = step * 30 + " s";
      expect([asks().length, state.snapshot?.at, clockOld(model.clock(clock.now())!)], after).toEqual([step + 1, wire(clock), false]);
      expect([state.reads === lines, state.readsAt.get(IDS.ares), state.readsAt.get(IDS.andoria), state.line], after).toEqual([true, served, served, null]);
      const grey = step * 30 > 90;
      expect([rowOf(model, clock, IDS.andoria).lastGrey, rowOf(model, clock, IDS.ares).lastGrey], after).toEqual([grey, grey]);
      expect([rowOf(model, clock, IDS.andoria).grey, rowOf(model, clock, IDS.ares).grey], after).toEqual([false, false]);
    }
    // The ask that is served brings the lines back as fresh.
    serveRows(f, clock);
    await clock.advance(30_000); await tick(model, clock);
    expect([model.state.get().readsAt.get(IDS.ares), rowOf(model, clock, IDS.andoria).lastGrey, rowOf(model, clock, IDS.ares).lastGrey]).toEqual([wire(clock), false, false]);
  });

  // The views' rows are asked for in the order the views first told theirs,
  // each id once, the first 50 of them; a view that tells again keeps its
  // place, and one that told none and tells again comes last.
  it("theViewsRowsKeepTheirViewsOrderAndTheFirstFiftyAreAsked", async () => {
    const { f, clock, model } = await fleetFixture(), asks = asksOf(f);
    scriptFleet(f);
    await model.show({ type: "fleet" });
    model.rowsShown([IDS.ares], "a"); model.rowsShown([IDS.clio, IDS.ares], "b");
    model.rowsShown([IDS.andoria, IDS.andoria], "a");
    await tick(model, clock);
    expect(asks()).toEqual(["ids=" + IDS.andoria + "," + IDS.clio + "," + IDS.ares]);
    model.rowsShown([], "a"); model.rowsShown([IDS.positron], "a");
    await clock.advance(2_000); await tick(model, clock);
    expect(asks().at(-1)).toBe("ids=" + IDS.clio + "," + IDS.ares + "," + IDS.positron);
    const many = Array.from({ length: 60 }, (_, n) => n.toString(16).padStart(8, "0") + "-1794000000");
    model.rowsShown(many, "b");
    await clock.advance(2_000); await tick(model, clock);
    expect(SESSIONS_LIMIT).toBe(50);
    expect([asks().length, asks().at(-1), model.state.get().line]).toEqual([3, "ids=" + many.slice(0, 50).join(","), null]);
  });

  // There are never two asks at once: a tick while one is on its way asks
  // nothing and starts no pace, so the rows that came meanwhile are asked for
  // at the next tick after it.
  it("noAskBeginsWhileOneIsOnItsWay", async () => {
    const { f, clock, model } = await fleetFixture(), asks = asksOf(f);
    scriptFleet(f);
    let answer!: (a: Answer) => void;
    f.on("GET", SESSIONS, () => new Promise((resolve) => { answer = resolve; }));
    await model.show({ type: "fleet" }); model.rowsShown([IDS.ares], "a");
    const first = tick(model, clock); await settle();
    model.rowsShown([IDS.ares, IDS.andoria], "a");
    await clock.advance(2_000); await tick(model, clock);
    expect(asks()).toEqual(["ids=" + IDS.ares]);
    serveRows(f, clock);
    answer({ status: 200, json: readsBody([IDS.ares]) }); await first;
    expect([model.state.get().reads.has(IDS.ares), model.state.get().reads.has(IDS.andoria)]).toEqual([true, false]);
    await tick(model, clock);
    expect([asks(), model.state.get().reads.has(IDS.andoria)]).toEqual([["ids=" + IDS.ares, "ids=" + IDS.ares + "," + IDS.andoria], true]);
  });

  // `forget()` resets the pace and keeps the views' rows, which are still on
  // screen: they are asked for again as soon as the snapshot is back, without
  // the 30 s. A 429 that comes back after it holds nothing either.
  it("aPurgeResetsThePaceAndKeepsTheViewsRows", async () => {
    const { f, clock, model } = await fleetFixture(), asks = asksOf(f);
    scriptFleet(f);
    let answer!: (a: Answer) => void;
    f.on("GET", SESSIONS, () => new Promise((resolve) => { answer = resolve; }));
    await model.show({ type: "fleet" }); model.rowsShown([IDS.ares], "a");
    const asking = tick(model, clock); await settle();
    model.forget();
    serveRows(f, clock);
    answer(paced(7)); await asking;
    await clock.advance(1_000); await tick(model, clock);                       // reads the snapshot, then asks for the rows
    expect([asks().length, model.state.get().reads.has(IDS.ares), model.isEmpty]).toEqual([2, true, false]);
    model.forget();
    expect(model.isEmpty).toBe(true);
    await clock.advance(1_000); await tick(model, clock);
    expect([asks().length, model.state.get().reads.has(IDS.ares)]).toEqual([3, true]);
  });
});

describe("the plan's own cases", () => {
  // What something between the page and hera answers is read as the flow
  // reads it. A page of its own under a 5xx is no answer of hera's, and a 429
  // of its own names no wait: each is asked again 10 s after it failed. So
  // is a 429 that names a wait in a body without a code, which is not hera's
  // word: only hera's own wait is waited out. A page under any other status
  // waits the rows' 30 s, as hera's own refusal of that kind does.
  it("aProxysPageIsNoAnswerAndOnlyHerasOwnWaitIsWaitedOut", async () => {
    const page = (status: number): Answer => ({ status, text: "<html><body>" + status + "</body></html>" });
    const answers: { what: string; answer: Answer; again: number }[] = [
      { what: "a 502 page", answer: page(502), again: 10_000 },
      { what: "a 429 page", answer: page(429), again: 10_000 },
      { what: "a 429 with a wait and no code", answer: { status: 429, json: { error: { code: "", reason: "Slow down.", args: {}, retry_after_s: 7 } } }, again: 10_000 },
      { what: "a 404 page", answer: page(404), again: 30_000 },
    ];
    for (const { what, answer, again } of answers) {
      const { f, clock, model } = await fleetFixture(), asks = asksOf(f);
      scriptFleet(f);
      await model.show({ type: "fleet" }); model.rowsShown([IDS.ares], "a");
      f.on("GET", SESSIONS, answer);
      await model.readDue(clock.now());
      expect([asks().length, model.state.get().reads.size, model.state.get().line], what).toEqual([1, 0, null]);
      serveRows(f, clock);
      await clock.advance(again - 1); await model.readDue(clock.now());
      expect(asks().length, what).toBe(1);
      await clock.advance(1); await model.readDue(clock.now());
      expect([asks().length, model.state.get().reads.has(IDS.ares)], what).toEqual([2, true]);
    }
  });

  // An ask that was never sent, and one dropped because the pairing ended,
  // say nothing of hera: what is held stands as it was, no wait begins, and
  // the rows are asked for again at their own 30 s.
  it("anAskNeverSentOrDroppedChangesNothingAndBeginsNoWait", async () => {
    for (const came of ["unsent", "dropped"] as const) {
      const { f, clock, flow, startChat } = await fleetFixture(), asks = asksOf(f);
      let sends = true;
      const model = new FleetModel({ call: (endpoint) => (sends ? flow.call(endpoint) : Promise.resolve({ type: came })), startChat, now: clock.now,
        offlineLine: () => OFFLINE_LINE, mayRead: () => true });
      scriptFleet(f); serveRows(f, clock);
      await model.show({ type: "fleet" }); model.rowsShown([IDS.ares], "a");
      await model.readDue(clock.now());
      const before = model.state.get();
      expect([asks().length, before.reads.has(IDS.ares)], came).toEqual([1, true]);
      model.rowsShown([IDS.ares, IDS.andoria], "a");
      sends = false;
      await clock.advance(2_000); await model.readDue(clock.now());             // the ask that goes nowhere
      sends = true;
      expect(model.state.get(), came).toBe(before);
      await clock.advance(10_000); await model.readDue(clock.now());
      expect(asks().length, came).toBe(1);                                      // no 10 s of an ask that was not served
      await clock.advance(19_999); await model.readDue(clock.now());
      expect(asks().length, came).toBe(1);
      await clock.advance(1); await model.readDue(clock.now());
      expect(asks(), came).toEqual(["ids=" + IDS.ares, "ids=" + IDS.ares + "," + IDS.andoria]);
    }
  });

  // Without a snapshot there is no row to draw a line on: nothing is asked
  // for until one is held, and then at once.
  it("noRowIsAskedForWhileNoSnapshotIsHeld", async () => {
    const { f, clock, model } = await fleetFixture(), asks = asksOf(f);
    f.on("GET", FLEET, { status: 503, json: refusal("unavailable", "hera is restarting.") });
    serveRows(f, clock);
    await model.show({ type: "fleet" }); model.rowsShown([IDS.ares], "a");
    await model.readDue(clock.now());
    await clock.advance(29_999); await model.readDue(clock.now());
    expect([asks(), model.state.get().snapshot]).toEqual([[], null]);
    scriptFleet(f); serveRows(f, clock);
    await clock.advance(1); await model.readDue(clock.now());                   // the snapshot's 30 s: it is read, and the rows after it
    expect([asks(), model.state.get().reads.has(IDS.ares)]).toEqual([["ids=" + IDS.ares], true]);
  });

  // The line is the snapshot read's alone: an ask that is served leaves it
  // standing, and so does one that fails.
  it("noAskTakesAwayTheLineOfASnapshotReadThatFailed", async () => {
    const { f, clock, model } = await fleetFixture(), asks = asksOf(f);
    scriptFleet(f); serveRows(f, clock);
    await model.show({ type: "fleet" }); model.rowsShown([IDS.ares], "a");
    f.on("GET", FLEET, { status: 503, json: refusal("unavailable", "hera is restarting.") });
    await model.refresh();
    await model.readDue(clock.now());
    expect([asks().length, model.state.get().reads.has(IDS.ares), model.state.get().line]).toEqual([1, true, "hera is restarting."]);
    f.on("GET", SESSIONS, { status: 400, json: refusal("malformed", "Malformed request.") });
    await clock.advance(30_000); await model.readDue(clock.now());
    expect([asks().length, model.state.get().line]).toEqual([2, "hera is restarting."]);
  });

  // A listener of the model's state that throws, and a call that throws,
  // stop no ask: the reply is kept all the same, what was thrown is handed to
  // `onFault`, `readDue` does not reject, and the next ask is made when it is
  // due.
  it("aListenerOrACallThatThrowsStopsNoAsk", async () => {
    const { f, clock, flow, startChat } = await fleetFixture(), asks = asksOf(f);
    const faults: unknown[] = [], thrown = new Error("a listener's own fault"), broken = new Error("a call's own fault");
    let breaks = false;
    const model = new FleetModel({ call: (endpoint) => (breaks ? Promise.reject(broken) : flow.call(endpoint)), startChat, now: clock.now,
      offlineLine: () => OFFLINE_LINE, mayRead: () => true, onFault: (error) => faults.push(error) });
    scriptFleet(f); serveRows(f, clock);
    await model.show({ type: "fleet" }); model.rowsShown([IDS.ares], "a");
    const told: FleetState[] = [];
    const quiet = model.state.subscribe(() => { throw thrown; });
    model.state.subscribe((state) => told.push(state));
    await model.readDue(clock.now());
    expect([asks().length, model.state.get().reads.has(IDS.ares), faults, told.length]).toEqual([1, true, [thrown], 1]);
    quiet();
    model.rowsShown([IDS.ares, IDS.andoria], "a");
    breaks = true;
    await clock.advance(2_000); await model.readDue(clock.now());               // the call throws: nothing is kept of it
    breaks = false;
    expect([asks().length, faults, told.length]).toEqual([1, [thrown, broken], 1]);
    await clock.advance(30_000); await model.readDue(clock.now());              // no ask is left on its way: the rows' own 30 s
    expect([asks().length, model.state.get().reads.has(IDS.andoria), faults.length]).toEqual([2, true, 2]);
  });

  // The rows a view told are a list of the model's own: what the view does
  // with its list afterwards changes nothing asked for.
  it("theRowsAViewToldAreAListOfTheModelsOwn", async () => {
    const { f, clock, model } = await fleetFixture(), asks = asksOf(f);
    scriptFleet(f);
    await model.show({ type: "fleet" });
    const told = [IDS.ares];
    model.rowsShown(told, "a");
    told.push(IDS.andoria);
    await model.readDue(clock.now());
    expect(asks()).toEqual(["ids=" + IDS.ares]);
  });

  // An ask that serves no session, none of those asked being listed any
  // more, changes nothing held: the state is set once for each change.
  it("anAskThatServesNoSessionSetsNoState", async () => {
    const { f, clock, model } = await fleetFixture(), asks = asksOf(f);
    scriptFleet(f);
    await model.show({ type: "fleet" });
    model.rowsShown(["ffffffff-1794000000"], "a");
    const before = model.state.get();
    await model.readDue(clock.now());
    expect(asks()).toEqual(["ids=ffffffff-1794000000"]);
    expect(model.state.get()).toBe(before);
  });
});
