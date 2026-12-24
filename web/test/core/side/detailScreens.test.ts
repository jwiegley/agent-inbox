// What a session's detail, a steward's and the inspector draw of the fleet's
// model (S10.5 to S10.7, S11; C3.7, C1.6): which copy of a session's row is
// drawn, what stands under Doing and whether it is grey, the last response
// and what it is as of, the title that names no Positron session, the line of
// a read that failed, the open items a detail lists, where the header of an
// item leads, and what C and P open. Three groups of tests: the cases of
// FleetDetailScreenTests.swift that need no panel, each under its Swift name;
// the one case of FleetTableTests.swift that needs the model; and the plan's
// own.
//
// How the cases stand:
// - hera's answers are scripted. `hera` below serves the sample fleet, each
//   session's detail as of the test's clock with the row the fleet has for
//   it now, and each steward's detail; `once` is one scripted answer.
// - A moment is a number of milliseconds on the test's clock, which starts
//   at T0, the `at` of the samples; a tick is the two calls `clockMoved()`
//   and `readDue(nowMs)`.
// - The view's whole reading of the last response is one value,
//   `lastResponseView`, whose `asOf` is the line `as of {time}`.
// - The connection's line is as the fixture gives it,
//   `Offline \u00B7 last synced 14:20`.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7".
import { describe, expect, it } from "vitest";
import { LastResponseDrawn, aboveOpenItems, aboveStewardsControls, detailAskedBy, detailDoing, detailHeading, detailRow, hasFlagToggle, keyTargetOf, lastResponseView, openItemsOf,
  paneSessionName, paneSessionOf, paneTitleIsPositron, positronTitled, shownConductor, shownLine, shownSession, stewardShown, titleIsPositron, topicShown }
  from "../../../src/core/side/detailScreens";
import type { DetailDoing } from "../../../src/core/side/detailScreens";
import type { FleetModel } from "../../../src/core/side/fleetModel";
import { conductorRow, sessionRow, topicRow } from "../../../src/core/side/rows";
import type { ConductorRow, FleetRow } from "../../../src/core/side/rows";
import type { FleetShown } from "../../../src/core/side/shown";
import { decodeFleetSnapshot } from "../../../src/core/wire/fleet";
import { decodeItem } from "../../../src/core/wire/item";
import type { Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import type { JsonValue } from "../../../src/core/wire/json";
import { formatWireTime, parseWireTime } from "../../../src/core/wire/time";
import type { TestClock } from "../../support/clock";
import { OFFLINE_LINE, fleetFixture, scriptFleet, tick } from "../../support/fleetFixture";
import { IDS, detailBody, fleetBody, stewardBody } from "../../support/fleetSamples";
import { NO_MARKS } from "../../../src/core/stream/local";
import { T0 } from "../../support/keys";
import { fixture } from "../../support/node";
import { refusal } from "../../support/pages";
import type { Answer, ScriptedFetch, SentRequest } from "../../support/scriptedFetch";

const FLEET = "/v1/fleet";
const SESSIONS = "/v1/sessions";
const ARES = SESSIONS + "/" + IDS.ares;
const STEWARD = "/v1/stewards/nix-steward";
const LA = "America/Los_Angeles";
const NIX: FleetShown = { type: "steward", name: "nix-steward" };
// A session id in C0.5's form that no sample lists.
const NOBODY = "ffffffff-1794000000";
// What the sample session on andoria-08 does, as its detail serves it.
const LEDGER_CHECK = "workflow ledger-check 3/5 \u00B7 6m12s";
// The sessions of `fleet-every-word` these tests read: one hera has not read,
// one whose last response hera cut, one whose last response is plain text,
// and one hera read that has said nothing.
const WORDS = { unread: "e0000001-1794100000", cut: "e0000002-1794100000", plain: "e0000003-1794100000", silent: "e0000008-1794100000" };

// A row of a sample's list as its document holds it.
type Raw = { [key: string]: JsonValue };

// The detail of the session `id`, as a shown screen.
const session = (id: string): FleetShown => ({ type: "session", id });

// The sample item `name` as the client reads it.
const item = (name: string): Item => decodeItem(parseJson(fixture(name)));

// How many requests of `path` the gateway has met.
const count = (f: ScriptedFetch, path: string): number => f.requests.filter((r) => r.path === path).length;

// The wire time of the test's clock.
const wire = (clock: TestClock): string => formatWireTime(clock.now());

// The moment a sample's stamp names.
function momentOf(stamp: JsonValue | undefined): number {
  const moment = typeof stamp === "string" ? parseWireTime(stamp) : null;
  if (moment === null) throw new Error("the sample holds no wire time there");
  return moment;
}

// The list `key` of a fleet's document, as it holds its rows.
function rowsOf(body: JsonValue, key: string = "sessions"): Raw[] {
  return (body as Raw)[key] as Raw[];
}

// The row of the session `id` in a fleet's document.
function rowOf(body: JsonValue, id: string): Raw {
  const row = rowsOf(body).find((one) => one.id === id);
  if (row === undefined) throw new Error("the fleet lists no session " + id);
  return row;
}

// C3.7's example with the snapshot's `at`, hera's listing and andoria-08's
// moved on by `seconds`, wherever those three stamps stand: the Swift's
// `fleetJSON(movedBy:)`, on the document's text as there.
function fleetMovedBy(seconds: number): JsonValue {
  let text = JSON.stringify(fleetBody("fleet-full"));
  for (const stamp of ["2026-11-07T22:20:05.000Z", "2026-11-07T22:20:01.000Z", "2026-11-07T22:19:12.000Z"])
    text = text.replaceAll(stamp, formatWireTime(momentOf(stamp) + seconds * 1000));
  return parseJson(text);
}

// A detail's reply for `ares-pipeline` that carries a last response and no
// `as_of`, which C3.7 does not serve, with the doing line `doing`, as of `at`.
function replyWithNoAsOf(doing: string | null, at: string): Answer {
  return { status: 200, json: { session: rowOf(fleetBody("fleet-full"), IDS.ares), said: null, said_at: null, doing, as_of: null,
    last_response: { text: "Done.", format: "plain", at: null, truncated: false }, at } };
}

// hera as these tests script it.
interface Hera {
  // The snapshot hera serves from now on.
  setFleet(body: JsonValue): void;
  // The snapshot hera serves follows the test's clock from now on: its `at`
  // is the clock's, and each source's `as_of`, each reachable host's and
  // that host's sessions' are moved on by the time from the document's own
  // `at` to the clock, so that what hera keeps reading is no older than the
  // sample wrote it.
  followClock(): void;
  // hera lists the session `id` no more: the snapshot leaves it out, and its detail is 404 `session_not_listed`.
  drops(id: string): void;
  // hera answers the next request of `path` with `answer`, and every one after it as it did before.
  once(path: string, answer: Answer): void;
}

// hera over the sample fleet `name`: the snapshot; each listed session's
// detail, as of the test's clock, with the row the served fleet has for it
// now; and each steward's detail.
function hera(f: ScriptedFetch, clock: TestClock, name: "fleet-full" | "fleet-every-word" = "fleet-full"): Hera {
  let fleet = (): JsonValue => fleetBody(name), follows = false;
  const dropped = new Set<string>();
  const fleetNow = (): JsonValue => {
    const body = fleet() as Raw;
    body.sessions = rowsOf(body).filter((row) => typeof row.id !== "string" || !dropped.has(row.id));
    if (!follows) return body;
    const offset = clock.now() - momentOf(body.at);
    const moved = (row: Raw): void => {
      if (typeof row.as_of === "string") row.as_of = formatWireTime(momentOf(row.as_of) + offset);
    };
    body.at = wire(clock);
    for (const source of Object.values(body.sources as Raw)) if (source !== null) moved(source as Raw);
    const reachable = new Set(rowsOf(body, "hosts").filter((host) => host.reachable === true).map((host) => host.host));
    for (const host of rowsOf(body, "hosts")) if (reachable.has(host.host)) moved(host);
    for (const row of rowsOf(body)) if (reachable.has(row.host)) moved(row);
    return body;
  };
  const served = new Map<string, (request: SentRequest) => Answer>();
  const serve = (path: string, how: (request: SentRequest) => Answer): void => {
    served.set(path, how);
    f.on("GET", path, how);
  };
  serve(FLEET, () => ({ status: 200, json: fleetNow() }));
  const listed = decodeFleetSnapshot(fleet());
  for (const { id } of listed.sessions) {
    serve(SESSIONS + "/" + id, () => {
      const row = rowsOf(fleetNow()).find((one) => one.id === id);
      if (row === undefined) return { status: 404, json: refusal("session_not_listed", "Session not listed.") };
      const body = detailBody(id, wire(clock)) as Raw;
      body.session = row;
      return { status: 200, json: body };
    });
  }
  for (const conductor of listed.conductors) {
    if (conductor.role !== "steward") continue;
    serve("/v1/stewards/" + conductor.name, () => ({ status: 200, json: stewardBody(conductor.name, false) }));
  }
  return {
    setFleet: (body) => { fleet = () => parseJson(JSON.stringify(body)); },
    followClock: () => { follows = true; },
    drops: (id) => { dropped.add(id); },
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

// The detail's own copy of the session's row, judged as a view would judge
// it against the held snapshot's clock: the Swift's `copyRow`.
function copyRow(model: FleetModel, id: string, clock: TestClock): FleetRow {
  const copy = model.state.get().sessionDetails.get(id)?.session, held = model.clock(clock.now());
  if (copy === undefined || held === null) throw new Error("no detail of " + id + " is held under a snapshot");
  return sessionRow({ session: copy, host: model.host(copy.host), read: null, readAt: null, clock: held, timeZone: LA });
}

// A model that shows nix-steward's detail over the sample fleet, with `edit`
// made to the steward's STATUS as hera serves it.
async function nixWith(edit: (status: Raw) => void = () => undefined): Promise<FleetModel> {
  const { f, model } = await fleetFixture();
  scriptFleet(f);
  f.on("GET", FLEET, () => ({ status: 200, json: fleetBody("fleet-full", (raw) => {
    const nix = rowsOf(raw, "conductors").find((one) => one.name === "nix-steward");
    if (nix === undefined) throw new Error("the sample fleet lists no nix-steward");
    edit((nix.steward as Raw).status as Raw);
  }) }));
  await model.show(NIX);
  return model;
}

// The key of what stands over the write controls of nix-steward's detail as its screen tells it at `nowMs`, and the STATUS line drawn then.
const keyAt = (model: FleetModel, nowMs: number): string => aboveStewardsControls(shownLine(model, NIX), stewardShown(model, "nix-steward", nowMs, LA));
const lineAt = (model: FleetModel, nowMs: number): string | undefined => stewardShown(model, "nix-steward", nowMs, LA).row?.line;

describe("FleetDetailScreenTests.swift", () => {
  // A frame brings a snapshot 28 s on between two reads of the detail, on a
  // hera whose snapshot's `at` and listings follow the clock: the detail's
  // own copy of the row is then of a listing more than three of hera's
  // periods before the snapshot's `at`, and the snapshot's row is fresh. The
  // detail draws the snapshot's.
  it("aFrameBetweenTwoDetailReadsLeavesAFreshSessionsHeadNotGrey", async () => {
    const { f, clock, model } = await fleetFixture(), h = hera(f, clock);
    h.followClock();
    await model.show(session(IDS.ares));
    await clock.advance(28_000); await model.frame({ fleet_rev: 13, at: wire(clock) });
    expect([count(f, ARES), count(f, FLEET)]).toEqual([1, 2]);
    expect(copyRow(model, IDS.ares, clock).grey).toBe(true);                    // what a detail drawn from its own copy would show
    expect(detailRow(model, IDS.ares, clock.now(), LA)).toMatchObject({ grey: false, asOf: null, word: "Needs you", dot: "waiting", reason: "1 waiting on you",
      lastActivityAt: "2026-11-07T22:08:10.000Z" });
    expect(shownSession(model, IDS.ares)).toBe(model.session(IDS.ares));
  });

  // The detail's read is refused 429 for 40 s while the snapshot goes on
  // being read: the copy the detail holds ages, and the head, the snapshot's
  // row, stays fresh at each tick.
  it("aDetailsReadRefusedWithAWaitLeavesAFreshSessionsHeadNotGrey", async () => {
    const { f, clock, model } = await fleetFixture(), h = hera(f, clock);
    h.followClock();
    await model.show(session(IDS.ares));
    h.once(ARES, { status: 429, json: { error: { code: "rate_limited", reason: "Too many requests: wait 40 s.", args: {}, retry_after_s: 40 } } });
    for (let pass = 0; pass < 2; pass += 1) {
      await clock.advance(30_000); await tick(model, clock);
      expect(copyRow(model, IDS.ares, clock).grey, "pass " + pass).toBe(true);
      expect(detailRow(model, IDS.ares, clock.now(), LA), "pass " + pass).toMatchObject({ grey: false, asOf: null });
    }
    expect([count(f, ARES), model.state.get().detailLines.size]).toEqual([2, 0]);
  });

  // A session the snapshot no longer lists is drawn from its detail's copy,
  // the last hera served of it, which greys by its listing's age beside
  // `Session not listed.`; one neither lists has no row at all.
  it("aSessionTheSnapshotNoLongerListsIsDrawnFromItsDetailAndGreys", async () => {
    const { f, clock, model } = await fleetFixture(), h = hera(f, clock);
    h.followClock();
    await model.show(session(IDS.ares));
    h.drops(IDS.ares);
    await clock.advance(35_000); await tick(model, clock);
    expect([model.session(IDS.ares), model.state.get().detailLines.get("session:" + IDS.ares)]).toEqual([null, "Session not listed."]);
    const copy = model.state.get().sessionDetails.get(IDS.ares)?.session;
    expect([copy === undefined, shownSession(model, IDS.ares) === copy]).toEqual([false, true]);
    expect(detailRow(model, IDS.ares, clock.now(), LA)).toMatchObject({ grey: true, asOf: "as of 14:20", title: "ares-pipeline" });
    // Its panels go with its row: the snapshot is held and lists it no longer.
    expect([copy?.open_items, openItemsOf(model, session(IDS.ares))]).toEqual([["qna:2b3b5c56de32"], []]);
    expect([shownSession(model, NOBODY), detailRow(model, NOBODY, clock.now(), LA)]).toEqual([null, null]);
    model.forget();
    expect([shownSession(model, IDS.ares), detailRow(model, IDS.ares, clock.now(), LA)]).toEqual([null, null]);
  });

  // A grey last response says what it is as of, so that no colour says it
  // alone: the read its text comes from, and where a reply gave no `as_of`
  // with its text, that reply's own `at`. A fresh one says nothing.
  it("aGreyLastResponseSaysWhatItIsAsOf", async () => {
    const { f, clock, model } = await fleetFixture(), h = hera(f, clock);
    await model.show(session(IDS.ares)); await model.show(session(IDS.clio));
    expect(lastResponseView(model, IDS.ares, clock.now(), LA)).toMatchObject({ grey: false, asOf: null });
    // clio is unreachable: its last response is of hera's last read of it, hours before this reply.
    expect(model.state.get().sessionDetails.get(IDS.clio)?.as_of).toBe("2026-11-07T20:13:00.000Z");
    expect(lastResponseView(model, IDS.clio, clock.now(), LA)).toMatchObject({ grey: true, asOf: "as of 12:13" });
    expect(lastResponseView(model, IDS.andoria, clock.now(), LA)).toBeNull();   // no detail is held
    // A reply that carries a last response and no `as_of`: once grey it reads its own `at`.
    h.once(ARES, replyWithNoAsOf(null, "2026-11-07T22:20:35.000Z"));
    await clock.advance(30_000); await tick(model, clock);
    const held = model.state.get().sessionDetails.get(IDS.ares);
    expect([held?.last_response?.text, held?.as_of, count(f, ARES)]).toEqual(["Done.", null, 2]);
    expect(lastResponseView(model, IDS.ares, clock.now(), LA)).toMatchObject({ grey: false, asOf: null });
    await clock.advance(91_000);                                                // the snapshot is old: every value greys
    expect(model.lastResponseIsGrey(IDS.ares, clock.now())).toBe(true);
    expect(lastResponseView(model, IDS.ares, clock.now(), LA)).toMatchObject({ grey: true, asOf: "as of 14:20" });
  });

  // A detail's Doing text is the detail's own read, and it greys, with its
  // own `as of {time}` from that reply's `at`, once the reply is more than
  // 90 s behind the held snapshot, as a row's last line does: the detail is
  // kept while its reads fail and after its view has gone, and what it holds
  // is then not what the session does now. Grey only as its row is, it says
  // no time of its own, since the row's stands in the head. And a last
  // response greyed by the same rule whose reply gave no `as_of` reads its
  // `as of` from the reply's `at`, so that no colour says it alone.
  it("aDetailsDoingGreysWithItsOwnAsOfOnceItsReplyIsNinetySecondsBehindTheSnapshot", async () => {
    const { f, clock, model } = await fleetFixture(), h = hera(f, clock);
    const doing = (id: string): DetailDoing | null => detailDoing(model, id, clock.now(), LA);
    expect(doing(IDS.andoria)).toBeNull();                                      // no detail is held
    await model.show(session(IDS.andoria));
    expect(doing(IDS.andoria)).toEqual({ text: LEDGER_CHECK, grey: false, asOf: null });
    // An old snapshot greys the row, and the Doing text with it, under the row's own `as of`.
    await clock.advance(91_000);
    expect(detailRow(model, IDS.andoria, clock.now(), LA)?.asOf).toBe("as of 14:19");
    expect(doing(IDS.andoria)).toEqual({ text: LEDGER_CHECK, grey: true, asOf: null });
    await clock.advance(-91_000);
    // ares's reply carries a doing line and a last response with no `as_of`.
    h.once(ARES, replyWithNoAsOf("agent: write the migration", "2026-11-07T22:20:05.000Z"));
    await model.show(session(IDS.ares));
    expect(doing(IDS.ares)).toEqual({ text: "agent: write the migration", grey: false, asOf: null });
    // Both views go, and the details are kept and read no more, while the snapshot is read on: 90 s to the second.
    model.hide(session(IDS.andoria)); model.hide(session(IDS.ares));
    h.setFleet(fleetMovedBy(90)); await model.refresh();
    expect([model.state.get().snapshot?.at, doing(IDS.andoria)?.grey, doing(IDS.ares)?.grey]).toEqual(["2026-11-07T22:21:35.000Z", false, false]);
    expect(lastResponseView(model, IDS.ares, clock.now(), LA)).toMatchObject({ grey: false, asOf: null });
    h.setFleet(fleetMovedBy(91)); await model.refresh();
    expect([count(f, ARES), detailRow(model, IDS.andoria, clock.now(), LA)?.grey]).toEqual([1, false]);
    expect(doing(IDS.andoria)).toEqual({ text: LEDGER_CHECK, grey: true, asOf: "as of 14:20" });
    expect(doing(IDS.ares)).toEqual({ text: "agent: write the migration", grey: true, asOf: "as of 14:20" });
    expect(model.lastResponseIsGrey(IDS.ares, clock.now())).toBe(true);
    expect(lastResponseView(model, IDS.ares, clock.now(), LA)).toMatchObject({ grey: true, asOf: "as of 14:20" });
    // A purge drops the details, and the Doing with them.
    model.forget();
    expect(doing(IDS.andoria)).toBeNull();
  });

  // A steward's Conductor is the snapshot's before its detail's copy.
  it("aStewardsConductorIsTheSnapshotsBeforeItsDetails", async () => {
    const { f, clock, model } = await fleetFixture(), h = hera(f, clock);
    await model.show(NIX);
    expect([shownConductor(model, "nix-steward") === null, shownConductor(model, "nix-steward") === model.conductor("nix-steward")]).toEqual([false, true]);
    h.setFleet(fleetBody("fleet-full", (raw) => {
      for (const conductor of rowsOf(raw, "conductors")) if (conductor.name === "nix-steward") conductor.name = "other-steward";
    }));
    await model.refresh();
    const copy = model.state.get().stewardDetails.get("nix-steward")?.conductor;
    expect([model.conductor("nix-steward"), model.conductor("other-steward")?.name, copy?.name]).toEqual([null, "other-steward", "nix-steward"]);
    expect(shownConductor(model, "nix-steward")).toBe(copy);
    expect(shownConductor(model, "no-such")).toBeNull();
  });

  // The plan's lines, then the Swift's, each read as `titleIsPositron`
  // reads it: the Swift's `detailTitle` gave a title that named the session,
  // and no title of this page ever holds a session's title (the fix wave's
  // m27), so what is carried is its one judgement. One rule for both
  // details: the page's title names nothing of the session while the fleet
  // has not said which the session is, as with no model, before the first
  // snapshot and after a purge, and for a Positron session; else it may, for
  // a session with a title or with none, and for a steward by its own name.
  it("aDetailsTitleIsPositronItemUntilTheFleetSaysOtherwise", async () => {
    const { f, model } = await fleetFixture(); scriptFleet(f);
    expect(titleIsPositron({ type: "session", id: IDS.ares }, null)).toBe(true);
    expect(titleIsPositron({ type: "session", id: IDS.ares }, model)).toBe(true);                   // nothing read yet
    expect(titleIsPositron({ type: "steward", name: "nix-steward" }, model)).toBe(true);
    await model.show({ type: "fleet" });
    expect(titleIsPositron({ type: "session", id: IDS.ares }, model)).toBe(false);
    expect(titleIsPositron({ type: "session", id: IDS.positron }, model)).toBe(true);               // its title stands in the content, never in the title
    expect(titleIsPositron({ type: "steward", name: "nix-steward" }, model)).toBe(false);
    expect([titleIsPositron({ type: "fleet" }, model), titleIsPositron({ type: "topic", channel: "nix-config" }, model)]).toEqual([false, false]);
    model.forget();
    expect(titleIsPositron({ type: "session", id: IDS.ares }, model)).toBe(true);                   // after every purge, until the fleet is read again

    const s = await fleetFixture(), h = hera(s.f, s.clock);
    const ares = session(IDS.ares), positron = session(IDS.positron);
    for (const what of [ares, positron, NIX])
      expect([titleIsPositron(what, null), titleIsPositron(what, s.model)], JSON.stringify(what)).toEqual([true, true]);   // no model, and no snapshot held
    await s.model.refresh();
    expect([titleIsPositron(ares, s.model), titleIsPositron(positron, s.model), titleIsPositron(NIX, s.model)]).toEqual([false, true, false]);
    expect(titleIsPositron(session(NOBODY), s.model)).toBe(true);                                   // not listed: not known
    expect(titleIsPositron({ type: "steward", name: "quiet-steward" }, s.model)).toBe(false);       // a steward with no session listed
    // A session with no title is no Positron one for that; and the steward's session turned Positron.
    h.setFleet(fleetBody("fleet-full", (raw) => {
      rowOf(raw, IDS.ares).title = null;
      rowOf(raw, IDS.steward).positron = true;
    }));
    await s.model.refresh();
    expect([s.model.session(IDS.steward)?.positron, s.model.session(IDS.ares)?.title]).toEqual([true, null]);
    expect([titleIsPositron(ares, s.model), titleIsPositron(NIX, s.model)]).toEqual([false, true]);
    s.model.forget();
    for (const what of [ares, NIX]) expect(titleIsPositron(what, s.model), JSON.stringify(what)).toBe(true);   // after a purge
    // The Fleet's own and a topic's name no session, with a model or with none, held or purged.
    expect([titleIsPositron({ type: "topic", channel: "nix-config" }, s.model), titleIsPositron({ type: "fleet" }, null), titleIsPositron({ type: "topic", channel: "nix-config" }, null)])
      .toEqual([false, false, false]);
  });

  // A detail shows why its own last read failed; and, while no snapshot is
  // held, as after a purge, why the snapshot's read failed, since no detail
  // is read without one. A steward's detail and a session's read the same
  // line. The Swift's last lines, on a chat that could not be opened from
  // another screen, stand here on the Fleet's line as this model sets it, a
  // read of the snapshot that failed under a snapshot still held: no chat's
  // opening sets that line here.
  it("aDetailWithNoLineOfItsOwnShowsTheFleetsWhileNoSnapshotIsHeld", async () => {
    const { f, clock, model } = await fleetFixture(), h = hera(f, clock);
    const ares = session(IDS.ares);
    await model.show(ares); await model.show(NIX);
    expect([shownLine(model, ares), shownLine(model, NIX)]).toEqual([null, null]);
    h.once(STEWARD, { status: 404, json: refusal("not_a_steward", "No such steward.") });
    await clock.advance(30_000); await tick(model, clock);
    expect([shownLine(model, NIX), shownLine(model, ares)]).toEqual(["No such steward.", null]);
    // A purge, and hera out of reach when the snapshot is read again: both details say so.
    model.forget();
    h.once(FLEET, { fail: true });
    await model.refresh();
    expect([model.state.get().snapshot, model.state.get().line]).toEqual([null, OFFLINE_LINE]);
    expect([shownLine(model, NIX), shownLine(model, ares)]).toEqual([OFFLINE_LINE, OFFLINE_LINE]);
    // With a snapshot held the Fleet's line is the Fleet's own.
    await model.refresh();
    h.once(FLEET, { fail: true });
    await model.refresh();
    expect([model.state.get().snapshot === null, model.state.get().line]).toEqual([false, OFFLINE_LINE]);
    expect([shownLine(model, NIX), shownLine(model, ares)]).toEqual([null, null]);
  });

  // The plan's lines, then the Swift's. Null while the model holds no
  // snapshot that could say, as after a purge, so that a detail keeps the
  // panels it drew; the row's list once a snapshot is held, an empty one too;
  // and none for a session or a steward a held snapshot does not list.
  it("theOpenItemsAreUnknownWhileNothingIsHeldAndTheRowsOnceItIs", async () => {
    const { f, model } = await fleetFixture(); scriptFleet(f);
    expect(openItemsOf(model, { type: "session", id: IDS.ares })).toBeNull();
    await model.show({ type: "fleet" });
    expect(openItemsOf(model, { type: "session", id: IDS.ares })).toEqual(["qna:2b3b5c56de32"]);
    expect(openItemsOf(model, { type: "steward", name: "nix-steward" })).toEqual(["stq:nix-steward:nix-4"]);
    expect([openItemsOf(model, { type: "session", id: IDS.positron }), openItemsOf(model, { type: "session", id: "ffffffff-1794000000" }), openItemsOf(model, { type: "fleet" })]).toEqual([[], [], []]);

    const s = await fleetFixture(), h = hera(s.f, s.clock), ares = session(IDS.ares);
    expect([openItemsOf(s.model, ares), openItemsOf(s.model, NIX), openItemsOf(s.model, { type: "fleet" })]).toEqual([null, null, null]);
    await s.model.show(ares); await s.model.show(NIX);
    expect([openItemsOf(s.model, ares), openItemsOf(s.model, NIX)]).toEqual([["qna:2b3b5c56de32"], ["stq:nix-steward:nix-4"]]);
    expect(openItemsOf(s.model, session(IDS.andoria))).toEqual([]);
    expect([openItemsOf(s.model, session(NOBODY)), openItemsOf(s.model, { type: "steward", name: "no-such" })]).toEqual([[], []]);
    expect(openItemsOf(s.model, { type: "steward", name: "director" })).toEqual([]);                // a Conductor that is no steward has no questions
    expect([openItemsOf(s.model, { type: "fleet" }), openItemsOf(s.model, { type: "topic", channel: "nix-config" })]).toEqual([[], []]);
    s.model.forget();
    expect([openItemsOf(s.model, ares), openItemsOf(s.model, NIX)]).toEqual([null, null]);
    // The snapshot is read again and lists the session with no open item: the panels go.
    h.setFleet(fleetBody("fleet-full", (raw) => { rowOf(raw, IDS.ares).open_items = []; }));
    await s.model.refresh();
    expect(openItemsOf(s.model, ares)).toEqual([]);
  });

  // The plan's lines, then the Swift's. An item whose `asker.steward` names a
  // Conductor of the fleet's leads to that steward's detail; any other item
  // to its session's; one that names neither, nowhere. With no snapshot held
  // the Swift's header leads nowhere; this one leads, by the item alone, to
  // the steward of a steward's own question and else to the session, since
  // every gateway this client meets serves details (the dashboard plan's
  // `Where the design and the Swift reference differ`). The Swift's lines on
  // an older gateway's fleet have no counterpart: there is none.
  it("anItemsHeaderLeadsToItsStewardsDetailElseItsSessions", async () => {
    const { f, model } = await fleetFixture(); scriptFleet(f);
    const poll = item("c17-poll"), question = item("c17-steward");
    expect(detailAskedBy(poll, null)).toEqual({ type: "session", id: IDS.ares });
    expect(detailAskedBy(question, null)).toEqual({ type: "steward", name: "nix-steward" });         // no snapshot: a steward's own question, by its id
    await model.show({ type: "fleet" });
    expect(detailAskedBy(question, model)).toEqual({ type: "steward", name: "nix-steward" });
    expect(detailAskedBy({ ...poll, asker: { ...poll.asker, steward: "no-such-steward" } }, model)).toEqual({ type: "session", id: IDS.ares });
    expect(detailAskedBy({ ...poll, asker: { ...poll.asker, session_id: null, steward: null } }, model)).toBeNull();

    const s = await fleetFixture();
    hera(s.f, s.clock);
    // A model that holds no snapshot is read as no model is.
    expect([detailAskedBy(poll, s.model), detailAskedBy(question, s.model)]).toEqual([{ type: "session", id: IDS.ares }, { type: "steward", name: "nix-steward" }]);
    await s.model.refresh();
    expect([detailAskedBy(poll, s.model), detailAskedBy(question, s.model)]).toEqual([{ type: "session", id: IDS.ares }, { type: "steward", name: "nix-steward" }]);
    // A steward the fleet does not list: the question leads to the session that asked it.
    const stray: Item = { ...question, asker: { ...question.asker, steward: "gone-steward" } };
    expect([stray.asker.session_id, detailAskedBy(stray, s.model)]).toEqual([IDS.steward, { type: "session", id: IDS.steward }]);
    const nobody: Item = { ...poll, asker: { ...poll.asker, session_id: null } };
    expect([detailAskedBy(nobody, s.model), detailAskedBy(nobody, null)]).toEqual([null, null]);
    // With no snapshot held the item alone says where: a steward's own question by its id and its steward, whatever the fleet would list.
    s.model.forget();
    expect(detailAskedBy(stray, s.model)).toEqual({ type: "steward", name: "gone-steward" });
    expect(detailAskedBy({ ...question, asker: { ...question.asker, session_id: null } }, null)).toEqual({ type: "steward", name: "nix-steward" });
    expect(detailAskedBy({ ...question, asker: { ...question.asker, steward: null } }, null)).toEqual({ type: "session", id: IDS.steward });
    expect(detailAskedBy({ ...poll, asker: { ...poll.asker, steward: "nix-steward" } }, null)).toEqual({ type: "session", id: IDS.ares });   // no question of a steward's own
  });
});

describe("FleetTableTests.swift", () => {
  // The plan's lines, then the Swift's. What C and P open: a session's chat
  // and its pane on the host the fleet lists it on; a steward's session's
  // chat and no pane, and for a steward with no session a chat with none;
  // nothing until the fleet has listed it, and nothing for the Fleet and a
  // topic.
  it("cOpensTheSessionsChatAndPItsPaneAndAStewardHasNoPane", async () => {
    const { f, model } = await fleetFixture(); scriptFleet(f);
    await model.show({ type: "fleet" });
    expect(keyTargetOf(model, { type: "session", id: IDS.andoria })).toEqual({ chatSession: IDS.andoria, positron: false, pane: { sessionId: IDS.andoria, host: "andoria-08" } });
    expect(keyTargetOf(model, { type: "session", id: IDS.positron })).toMatchObject({ positron: true });
    expect(keyTargetOf(model, { type: "steward", name: "nix-steward" })).toEqual({ chatSession: IDS.steward, positron: false, pane: null });
    expect([keyTargetOf(model, { type: "fleet" }), keyTargetOf(model, { type: "topic", channel: "fleet" }), keyTargetOf(model, { type: "session", id: "ffffffff-1794000000" })]).toEqual([null, null, null]);
    expect(paneSessionOf(item("c17-poll"))).toEqual({ sessionId: IDS.ares, host: "hera" });

    expect(keyTargetOf(model, session(IDS.positron))).toEqual({ chatSession: IDS.positron, positron: true, pane: { sessionId: IDS.positron, host: "hera" } });
    expect(keyTargetOf(model, { type: "steward", name: "gone-steward" })).toBeNull();
    const words = await fleetFixture(); scriptFleet(words.f, "fleet-every-word");
    expect([keyTargetOf(words.model, session(WORDS.plain)), keyTargetOf(words.model, { type: "steward", name: "quiet-steward" })]).toEqual([null, null]);   // nothing until the fleet has listed it
    await words.model.show({ type: "fleet" });
    expect(keyTargetOf(words.model, { type: "steward", name: "quiet-steward" })).toEqual({ chatSession: null, positron: false, pane: null });
  });
});

describe("the plan's own cases", () => {
  it("theLastResponseIsDrawnAsServedWithItsOwnAsOfWhenGrey", async () => {
    const { f, model } = await fleetFixture(); scriptFleet(f);
    await model.show({ type: "session", id: IDS.ares });
    expect(lastResponseView(model, IDS.ares, T0, LA)).toMatchObject({ heading: "Last response 14:08", markdown: true, cut: false, none: false, grey: false, asOf: null });
    expect(lastResponseView(model, IDS.ares, T0 + 90_001, LA)).toMatchObject({ grey: true, asOf: "as of 14:20" });
    expect(lastResponseView(model, IDS.andoria, T0, LA)).toBeNull();                                // no detail held
    // The text is hera's, as it stands.
    expect(lastResponseView(model, IDS.ares, T0, LA)?.text).toBe(model.state.get().sessionDetails.get(IDS.ares)?.last_response?.text);
    expect(lastResponseView(model, IDS.ares, T0, LA)?.text).toContain("| (2) | rewrites the index | about 4 min |");
  });

  // A session hera read that has said nothing says so, under no time and in
  // no grey of its own; one hera has not read says nothing, which would say
  // of it what nobody has seen. A response is Markdown only where hera says
  // so, and one hera cut says that it is cut.
  it("aSessionThatHasSaidNothingSaysSoAndOneHeraHasNotReadSaysNothing", async () => {
    const { f, model } = await fleetFixture(); scriptFleet(f, "fleet-every-word");
    for (const id of Object.values(WORDS)) await model.show(session(id));
    const details = model.state.get().sessionDetails;
    expect([details.get(WORDS.silent)?.as_of, details.get(WORDS.unread)?.as_of, details.has(WORDS.unread)]).toEqual(["2026-11-07T22:20:05.000Z", null, true]);
    const none = { heading: "No last response", text: null, markdown: false, cut: false, none: true, grey: false, asOf: null };
    expect(lastResponseView(model, WORDS.silent, T0, LA)).toEqual(none);
    expect(lastResponseView(model, WORDS.silent, T0 + 90_001, LA)).toEqual(none);                   // an old snapshot: still no time and no grey of its own
    expect(lastResponseView(model, WORDS.unread, T0, LA)).toBeNull();
    expect(lastResponseView(model, WORDS.plain, T0, LA)).toEqual({ heading: "Last response 14:16", text: "Usage limit reached at **13:58**; it resets at 16:00.",
      markdown: false, cut: false, none: false, grey: false, asOf: null });
    expect(lastResponseView(model, WORDS.cut, T0, LA)).toMatchObject({ heading: "Last response 14:17", markdown: true, cut: true, none: false });
  });

  // W7's Task 26 (m11 of W4's record, measured first: web/README.md, "A
  // detail's Markdown at a tick"). A detail is drawn again at every tick of
  // the fleet's clock, and its last response's Markdown was read and drawn
  // anew each time. What a screen makes of that text is kept while the text
  // is the same, by the text alone: a tick, an age and the grey make nothing
  // anew. And it holds hera's text, so it is empty once the model is: after
  // every purge the detail has no last response, and the next drawing lets
  // go of what was kept.
  it("whatAScreenMakesOfALastResponseIsMadeOnceForItsTextAndIsEmptyAfterAPurge", async () => {
    const { f, clock, model } = await fleetFixture(); scriptFleet(f, "fleet-every-word");
    for (const id of Object.values(WORDS)) await model.show(session(id));
    const kept = new LastResponseDrawn<{ of: string }>(), made: string[] = [];
    const draw = (id: string, nowMs: number): { of: string } | null => kept.of(lastResponseView(model, id, nowMs, LA), (text) => {
      made.push(text);
      return { of: text };
    });
    const text = model.state.get().sessionDetails.get(WORDS.cut)?.last_response?.text ?? "";
    const first = draw(WORDS.cut, T0);
    expect([first, made, kept.holds]).toEqual([{ of: text }, [text], true]);
    // Each tick's drawing gives what was made, the very object, while the text stands: as the clock moves, and as the response greys.
    for (const ms of [1_000, 2_000, 30_000, 90_001]) {
      model.clockMoved();
      expect(draw(WORDS.cut, T0 + ms) === first, String(ms)).toBe(true);
    }
    expect([lastResponseView(model, WORDS.cut, T0 + 90_001, LA)?.grey, made.length]).toEqual([true, 1]);
    // A read that serves the same text makes nothing anew; one that serves another text does, once.
    await clock.advance(30_000); await tick(model, clock);
    expect([draw(WORDS.cut, clock.now()) === first, made.length]).toEqual([true, 1]);
    const other = "Done: the index is rewritten, see `make check`.";
    f.on("GET", SESSIONS + "/" + WORDS.cut, () => ({ status: 200, json: { ...(detailBody(WORDS.cut) as Raw), last_response: { text: other, format: "markdown", at: null, truncated: false } } }));
    await clock.advance(30_000); await tick(model, clock);
    const second = draw(WORDS.cut, clock.now());
    expect([second, second === draw(WORDS.cut, clock.now()), made]).toEqual([{ of: other }, true, [text, other]]);
    // A response that is no Markdown, one hera has not read and a session that said nothing have nothing made of them, and what was kept goes.
    for (const id of [WORDS.plain, WORDS.unread, WORDS.silent]) {
      draw(WORDS.cut, clock.now());
      expect([draw(id, clock.now()), kept.holds], id).toEqual([null, false]);
    }
    expect(made).toEqual([text, other, other, other]);                                              // made again after each letting go, and never while kept
    // The purge: the model holds nothing, the detail has no last response, and nothing of the text is kept.
    expect([draw(WORDS.cut, clock.now()), kept.holds]).toEqual([{ of: other }, true]);
    model.forget();
    expect([lastResponseView(model, WORDS.cut, clock.now(), LA), draw(WORDS.cut, clock.now()), kept.holds, made.length]).toEqual([null, null, false, 5]);
  });

  // A detail's head is the session's row with no line of the on-screen
  // read's: what the session does stands under a heading of its own.
  it("aDetailsRowHasNoLastLineWhateverTheRowsOnScreenWereServed", async () => {
    const { f, clock, model } = await fleetFixture(); scriptFleet(f);
    expect(detailRow(model, IDS.andoria, clock.now(), LA)).toBeNull();                              // no snapshot to count an age from
    await model.show({ type: "fleet" });
    model.rowsShown([IDS.andoria]);
    await model.readDue(clock.now());
    const listed = model.session(IDS.andoria);
    if (listed === null) throw new Error("the sample lists no session on andoria-08");
    const inList = model.fleetRow(listed, clock.now(), LA), head = detailRow(model, IDS.andoria, clock.now(), LA);
    expect([inList?.last, head?.last, head?.lastAsOf]).toEqual(["doing: " + LEDGER_CHECK, null, null]);
    expect(head).toEqual({ ...inList, last: null, lastGrey: false, lastAsOf: null, accessibilityLabel: head?.accessibilityLabel });
    expect(head?.accessibilityLabel).not.toContain(LEDGER_CHECK);
  });

  // A session the snapshot lists no more, known by its detail's copy alone,
  // keeps its title, its chat and its pane on the host that copy names.
  it("aSessionKnownByItsDetailAloneKeepsItsTitleItsChatAndItsPane", async () => {
    const { f, clock, model } = await fleetFixture(), h = hera(f, clock);
    await model.show(session(IDS.andoria));
    h.drops(IDS.andoria);
    await model.refresh();
    expect([model.session(IDS.andoria), model.state.get().sessionDetails.has(IDS.andoria)]).toEqual([null, true]);
    expect([titleIsPositron(session(IDS.andoria), model), detailRow(model, IDS.andoria, clock.now(), LA)?.title]).toEqual([false, "ledger-semantics"]);
    expect(keyTargetOf(model, session(IDS.andoria))).toEqual({ chatSession: IDS.andoria, positron: false, pane: { sessionId: IDS.andoria, host: "andoria-08" } });
    expect(openItemsOf(model, session(IDS.andoria))).toEqual([]);
  });

  // An item's pane is its asker's session on the asker's own host, and an
  // item no session asks has none, as the item's own rule has it.
  it("anItemsPaneIsOnItsAskersHostAndAnItemNoSessionAsksHasNone", () => {
    const poll = item("c17-poll");
    expect(paneSessionOf(item("c17-steward"))).toEqual({ sessionId: IDS.steward, host: "hera" });
    expect(paneSessionOf({ ...poll, asker: { ...poll.asker, host: "andoria-08" } })).toEqual({ sessionId: IDS.ares, host: "andoria-08" });
    expect(paneSessionOf({ ...poll, asker: { ...poll.asker, session_id: null } })).toBeNull();
  });

  // A pane's page is titled by the judgement of its session's detail: it
  // names no Positron session, and none the fleet has not said which it is.
  it("aPanesTitleIsItsSessionsJudgement", async () => {
    const { f, model } = await fleetFixture(); scriptFleet(f);
    expect([paneTitleIsPositron(IDS.ares, null), paneTitleIsPositron(IDS.ares, model)]).toEqual([true, true]);
    await model.show({ type: "fleet" });
    expect([paneTitleIsPositron(IDS.ares, model), paneTitleIsPositron(IDS.positron, model), paneTitleIsPositron(NOBODY, model)]).toEqual([false, true, true]);
    model.forget();
    expect(paneTitleIsPositron(IDS.ares, model)).toBe(true);
  });

  // J63: a pane's heading names its session beside `Pane`, by the session's
  // title as its row has it, and reads `Positron item` in the name's place
  // exactly where the page's title does: for a Positron session, and until
  // the fleet has said the session is none.
  it("aPanesHeadingNamesItsSessionAndNoPositronOne", async () => {
    // The one judgement: the name is `Positron item` where, and only where, the pane's page is titled so.
    const named = (id: string, fleet: FleetModel | null): string => {
      const name = paneSessionName(id, fleet);
      expect(name === "Positron item", id).toBe(paneTitleIsPositron(id, fleet));
      return name;
    };
    const { f, model } = await fleetFixture(); scriptFleet(f);
    expect([named(IDS.ares, null), named(IDS.ares, model)]).toEqual(["Positron item", "Positron item"]);   // no model, and nothing read yet
    await model.show({ type: "fleet" });
    expect([named(IDS.ares, model), named(IDS.positron, model), named(NOBODY, model)]).toEqual(["ares-pipeline", "Positron item", "Positron item"]);
    model.forget();
    expect(named(IDS.ares, model)).toBe("Positron item");                                                  // after every purge, until the fleet is read again

    // A session with no title is named by its id, as its row has it.
    const s = await fleetFixture(), h = hera(s.f, s.clock);
    h.setFleet(fleetBody("fleet-full", (raw) => { rowOf(raw, IDS.ares).title = null; }));
    await s.model.refresh();
    expect(s.model.session(IDS.ares)?.title).toBeNull();
    expect([named(IDS.ares, s.model), named(IDS.positron, s.model)]).toEqual([IDS.ares, "Positron item"]);
  });

  // What stands over a detail's open items is keyed by the texts whose
  // change can move them, each in its own place, and by no age: a drawing
  // that only reads the ages again has the same key. The key holds none of
  // the texts, so that whoever keeps it over a purge keeps nothing of a
  // session.
  it("whatStandsOverTheOpenItemsIsKeyedByItsTextsAndByNoAge", async () => {
    const { f, model } = await fleetFixture(); scriptFleet(f);
    await model.show(session(IDS.andoria));
    const face = (nowMs: number): string => aboveOpenItems({ line: shownLine(model, session(IDS.andoria)), row: detailRow(model, IDS.andoria, nowMs, LA),
      doing: detailDoing(model, IDS.andoria, nowMs, LA), statusLine: null, purpose: null });
    const row = detailRow(model, IDS.andoria, T0, LA), later = detailRow(model, IDS.andoria, T0 + 60_000, LA);
    if (row === null || later === null) throw new Error("the sample session has no row");
    expect([row.age, later.age]).toEqual(["1m", "2m"]);
    expect(face(T0 + 60_000)).toBe(face(T0));                                   // a minute on: the age alone moved
    expect(face(T0 + 90_001)).not.toBe(face(T0));                               // the row greys, and says what it is as of

    const doing: DetailDoing = { text: LEDGER_CHECK, grey: false, asOf: null };
    const base = { line: null, row, doing, statusLine: null, purpose: null };
    const key = aboveOpenItems(base);
    expect(key).toMatch(/^[0-9a-f]{16}$/);
    // What moves nothing: an age, a colour, and what the head draws in a place of its own size.
    for (const same of [{ ...base, row: { ...row, age: "9m", lastActivityAt: null, accessibilityLabel: "another" } }, { ...base, row: { ...row, grey: true } },
      { ...base, doing: { ...doing, grey: true } }, { ...base }])
      expect(aboveOpenItems(same), JSON.stringify(same)).toBe(key);
    // What can move them, each by itself.
    const changed = [{ ...base, line: "Session not listed." }, { ...base, row: { ...row, word: null } }, { ...base, row: { ...row, reason: "turn running" } },
      { ...base, row: { ...row, asOf: "as of 14:19" } }, { ...base, row: null }, { ...base, doing: { ...doing, text: "agent: read the menu" } },
      { ...base, doing: { ...doing, asOf: "as of 14:20" } }, { ...base, doing: null }, { ...base, statusLine: "tick 15 \u00B7 open 6" },
      { ...base, purpose: "Keep the pins agreed" }];
    const keys = changed.map((parts) => aboveOpenItems(parts));
    expect(new Set([key, ...keys]).size).toBe(changed.length + 1);
    // A text is keyed in its own place, and no text is not an empty one.
    expect(aboveOpenItems({ ...base, statusLine: "x" })).not.toBe(aboveOpenItems({ ...base, purpose: "x" }));
    expect(aboveOpenItems({ ...base, line: "" })).not.toBe(key);
    expect(aboveOpenItems({ ...base, row: { ...row, reason: "a", asOf: "b" } })).not.toBe(aboveOpenItems({ ...base, row: { ...row, reason: "ab", asOf: null } }));

    // A session's goal line (John's word of 2026-12-06; side/goal.ts) stands in the head over the open items: its coming, a change of its word or
    // of since when, and its going each move them, and hold their controls for a moment. A row with no goal is keyed as it always was.
    const blocked = { state: "blocked", word: "Blocked", tone: "danger" as const, since: "2026-11-07T21:02:00.000Z", sinceText: "since 13:02", wait: null };
    const withGoal = (line: typeof row.goalLine): string => aboveOpenItems({ ...base, row: { ...row, goalLine: line } });
    expect(row.goalLine).toBeNull();
    expect([withGoal(null), aboveOpenItems({ ...base, row: { word: row.word, reason: row.reason, asOf: row.asOf } })]).toEqual([key, key]);
    // And so does its wait (CC-153): its coming in the place of since when, and its turning from `waiting until` to `wait ended`.
    const waiting = { ...blocked, word: "Active", since: null, sinceText: null, wait: { until: "2026-11-07T23:00:00.000Z", text: "waiting until 15:00" } };
    const goalKeys = [withGoal(blocked), withGoal({ ...blocked, word: "Paused" }), withGoal({ ...blocked, sinceText: "since 5 Nov 13:02" }), withGoal({ ...blocked, sinceText: null }),
      withGoal(waiting), withGoal({ ...waiting, wait: { ...waiting.wait, text: "wait ended 15:00" } }), withGoal({ ...waiting, wait: null })];
    expect(new Set([key, ...keys, ...goalKeys]).size).toBe(changed.length + 1 + goalKeys.length);
    // Its tone and the wire time behind its words take no room, and move nothing.
    expect([withGoal({ ...blocked, tone: null }), withGoal({ ...blocked, since: "2026-11-07T21:02:30.000Z" }), withGoal({ ...blocked, state: "another" })].map((one) => one === goalKeys[0])).toEqual([true, true, true]);

    // And the line that says he has flagged it (J272), which goes by itself once he has gone on with the session: its coming, another flag's time and
    // its going, over a goal's line or none.
    const says = (time: string): string => "Flagged " + time + ". Kept out of the Inbox until it goes on, or you write to it in its chat.";
    const withFlag = (flaggedLine: string | null, goalLine: typeof row.goalLine = null): string => aboveOpenItems({ ...base, row: { ...row, goalLine, flaggedLine } });
    expect([withFlag(null), withFlag(null, blocked)]).toEqual([key, goalKeys[0]]);
    const flagKeys = [withFlag(says("14:02")), withFlag(says("14:03")), withFlag(says("14:02"), blocked)];
    expect(new Set([key, ...keys, ...goalKeys, ...flagKeys]).size).toBe(changed.length + 1 + goalKeys.length + flagKeys.length);

    // A steward's: its row's word, reason and `as of`, its STATUS line and its purpose.
    const s = await fleetFixture(); scriptFleet(s.f);
    await s.model.show(NIX);
    const snapshot = s.model.state.get().snapshot, conductor = shownConductor(s.model, "nix-steward"), held = s.model.clock(T0);
    if (snapshot === null || conductor === null || held === null) throw new Error("the sample steward is not held");
    const status = conductorRow({ conductor, session: s.model.session(IDS.steward), host: s.model.host("hera"), sources: snapshot.sources, scannerLastPassAt: null,
      clock: held, timeZone: LA });
    const steward = { line: shownLine(s.model, NIX), row: status, doing: null, statusLine: status.still, purpose: conductor.steward?.purpose ?? null };
    expect([status.word, status.reason, steward.purpose?.slice(0, 22)]).toEqual(["Needs you", "1 waiting on you", "Keep nix-config's pins"]);
    expect(aboveOpenItems(steward)).not.toBe(aboveOpenItems({ ...steward, purpose: null }));
    expect(aboveOpenItems(steward)).not.toBe(aboveOpenItems({ ...steward, row: { ...status, reason: "at its prompt" } }));
    const greyer: ConductorRow = { ...status, grey: true, sourceGrey: true, accessibilityLabel: "another" };
    expect(aboveOpenItems(steward)).toBe(aboveOpenItems({ ...steward, row: greyer }));
  });

  // The heading a detail's screen shows in its content: a session's title as
  // its row has it, a Positron session's whole, and `Positron item` alone
  // while the fleet has no row of it; a steward's own name; a topic's
  // channel after its `+`.
  it("aDetailsHeadingIsItsRowsTitleAndPositronItemWhileThereIsNoRow", async () => {
    const { f, model } = await fleetFixture(); scriptFleet(f);
    expect(detailHeading(session(IDS.positron), detailRow(model, IDS.positron, T0, LA))).toBe("Positron item");
    await model.show({ type: "fleet" });
    expect(detailHeading(session(IDS.positron), detailRow(model, IDS.positron, T0, LA))).toBe("positron-eval-harness");
    expect(detailHeading(session(IDS.ares), detailRow(model, IDS.ares, T0, LA))).toBe("ares-pipeline");
    expect(detailHeading(session(NOBODY), detailRow(model, NOBODY, T0, LA))).toBe("Positron item");
    expect([detailHeading(NIX, null), detailHeading({ type: "topic", channel: "nix-config" }, null), detailHeading({ type: "fleet" }, null)])
      .toEqual(["nix-steward", "+nix-config", "Fleet"]);
  });

  // A steward's detail, whole: its Conductor's row as the Fleet draws it,
  // with no pass of the scanner's; its purpose, grey by the stewards' files'
  // read alone; TOPIC.md's members, each cell as written; and its decisions
  // in hera's order, each line over its option's text.
  it("aStewardsDetailDrawsItsRowItsPurposeItsMembersAndItsDecisions", async () => {
    const { f, model } = await fleetFixture(); scriptFleet(f);
    const nothing = { listed: false, row: null, purpose: null, members: [], decisions: [], digest: { reading: false, text: null, cut: null, none: null, failed: null } };
    expect(stewardShown(model, "nix-steward", T0, LA)).toEqual(nothing);                            // nothing is held
    await model.show(NIX);
    const snapshot = model.state.get().snapshot, conductor = shownConductor(model, "nix-steward"), held = model.clock(T0);
    if (snapshot === null || conductor === null || held === null) throw new Error("the sample steward is not held");
    const shown = stewardShown(model, "nix-steward", T0, LA);
    expect(shown.listed).toBe(true);
    expect(shown.row).toEqual(conductorRow({ conductor, session: model.session(IDS.steward), host: model.host("hera"), sources: snapshot.sources, scannerLastPassAt: null,
      clock: held, timeZone: LA }));
    expect([shown.row?.word, shown.row?.reason, shown.row?.line]).toEqual(["Needs you", "1 waiting on you", "tick 15 \u00B7 open 6 \u00B7 active 2 \u00B7 last post 19m ago"]);
    expect(shown.purpose).toEqual({ text: "Keep nix-config's pins and host rollouts agreed across the fleet (John, in this pane, 20261102T180000Z)", grey: false });
    expect(shown.members).toEqual(["nix-1 \u00B7 hera \u00B7 claude", "ares-1 \u00B7 andoria-08 \u00B7 claude"]);
    expect(shown.decisions).toEqual([{ line: "D-7 21:40Z \u00B7 nix-4 A \u00B7 by John", option: "pin" },
      { line: "D-6 19:05Z \u00B7 by steward default", option: "hold the rollout until Monday" }]);
    expect(shown.digest).toEqual(nothing.digest);
    // An old snapshot greys the row and the purpose with it; the members and the decisions are the detail's read's, as they stand.
    const old = stewardShown(model, "nix-steward", T0 + 90_001, LA);
    expect([old.row?.grey, old.row?.sourceGrey, old.purpose?.grey, old.members, old.decisions]).toEqual([true, true, true, shown.members, shown.decisions]);
    // After a purge nothing of it is held, DIGEST.md's text among it.
    await model.readDigest("nix-steward");
    expect(stewardShown(model, "nix-steward", T0, LA).digest.text).toContain("nix-4 is open");
    model.forget();
    expect(stewardShown(model, "nix-steward", T0, LA)).toEqual(nothing);
    // A steward with no session, no purpose kept and no detail's rows: its row reads `not running`, and there is no member and no decision.
    const words = await fleetFixture(); scriptFleet(words.f, "fleet-every-word");
    await words.model.show({ type: "steward", name: "quiet-steward" });
    const quiet = stewardShown(words.model, "quiet-steward", T0, LA);
    expect([quiet.listed, quiet.row?.line, quiet.row?.word, quiet.members, quiet.decisions]).toEqual([true, "not running", null, [], []]);
  });

  // What stands under a steward's Digest once John has asked for DIGEST.md:
  // that the read is on its way; its text, with the line of a cut under a
  // text hera cut; `No DIGEST.md`; or why the ask failed, hera's reason as
  // it stands.
  it("aStewardsDigestIsOnItsWayItsTextItsCutItsAbsenceOrWhyItFailed", async () => {
    const { f, model } = await fleetFixture(); scriptFleet(f, "fleet-every-word");
    const QUIET = "/v1/stewards/quiet-steward";
    const digest = (): unknown => stewardShown(model, "quiet-steward", T0, LA).digest;
    await model.show({ type: "steward", name: "quiet-steward" });
    expect(digest()).toEqual({ reading: false, text: null, cut: null, none: null, failed: null });
    await model.readDigest("quiet-steward");                                                         // the sample steward has none
    expect(digest()).toEqual({ reading: false, text: null, cut: null, none: "No DIGEST.md", failed: null });
    f.on("GET", QUIET, () => ({ status: 503, json: refusal("unavailable", "hera is restarting.") }));
    await model.readDigest("quiet-steward");
    expect(digest()).toEqual({ reading: false, text: null, cut: null, none: null, failed: "hera is restarting." });
    const cut = stewardBody("quiet-steward") as Raw;
    cut.digest = { text: "# Digest\n\nNothing is open on +quiet.", at: "2026-11-07T22:05:00.000Z", truncated: true };
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => { release = resolve; });
    f.on("GET", QUIET, async () => {
      await held;
      return { status: 200, json: cut };
    });
    const asked = model.readDigest("quiet-steward");
    expect(digest()).toEqual({ reading: true, text: null, cut: null, none: null, failed: null });
    release();
    await asked;
    expect(digest()).toEqual({ reading: false, text: "# Digest\n\nNothing is open on +quiet.", cut: "DIGEST.md cut at 32 KB", none: null, failed: null });
  });

  // What stands over a steward's write controls, as one key: over its open
  // questions the line, its row's word, reason and `as of`, its STATUS line
  // in its still form and its purpose; and between them and its Digest, its
  // members and its decisions, so that a decision hera adds moves no Digest
  // under a finger unheld. No age and no grey is in it.
  it("whatStandsOverAStewardsControlsIsKeyedByItsMembersAndItsDecisionsToo", async () => {
    const { f, model } = await fleetFixture(); scriptFleet(f);
    await model.show(NIX);
    const shown = stewardShown(model, "nix-steward", T0, LA), row = shown.row;
    if (row === null || shown.purpose === null) throw new Error("the sample steward is not held");
    const key = aboveStewardsControls(null, shown);
    expect(key).toMatch(/^[0-9a-f]{16}$/);
    // It is the open items' key of the same texts, with the members' and the decisions' lines after them.
    const texts = { line: null, row, doing: null, statusLine: row.still, purpose: shown.purpose.text };
    expect(key).toBe(aboveOpenItems({ ...texts, lists: [shown.members, shown.decisions.flatMap((decision) => [decision.line, decision.option])] }));
    expect(key).not.toBe(aboveOpenItems(texts));
    // What moves nothing: the drawn STATUS line, whose age the clock counts on (`theStewardsKeyStandsStillWhileItsLastPostAges`), a colour, and the
    // digest John asked for, which stands under the controls.
    const same = [{ ...shown, row: { ...row, line: "tick 15 \u00B7 open 6 \u00B7 active 2 \u00B7 last post 20m ago" } }, { ...shown, row: { ...row, grey: true, sourceGrey: true } },
      { ...shown, purpose: { ...shown.purpose, grey: true } }, { ...shown, digest: { ...shown.digest, reading: true } }];
    for (const one of same) expect(aboveStewardsControls(null, one)).toBe(key);
    // What can move them, each by itself.
    const [first] = shown.decisions;
    if (first === undefined) throw new Error("the sample steward has decided nothing");
    const changed = [aboveStewardsControls("No such steward.", shown), aboveStewardsControls(null, { ...shown, row: { ...row, reason: "at its prompt" } }),
      aboveStewardsControls(null, { ...shown, row: { ...row, still: "no STATUS" } }), aboveStewardsControls(null, { ...shown, row: null }),
      aboveStewardsControls(null, { ...shown, purpose: null }), aboveStewardsControls(null, { ...shown, members: shown.members.slice(1) }),
      aboveStewardsControls(null, { ...shown, decisions: shown.decisions.slice(1) }),
      aboveStewardsControls(null, { ...shown, decisions: [{ ...first, option: "float" }, ...shown.decisions.slice(1)] })];
    expect(new Set([key, ...changed]).size).toBe(changed.length + 1);
    // A member's line is no decision's: each list is keyed in its own place.
    expect(aboveStewardsControls(null, { ...shown, members: ["x"], decisions: [] })).not.toBe(aboveStewardsControls(null, { ...shown, members: [], decisions: [{ line: "x", option: "" }] }));
  });

  // The fix wave of W4 (X3, the review's S1). The key holds no clock's
  // text: the STATUS line ends in the age of the steward's last post, which
  // the detail counts on at every tick, in whole seconds below a minute, and
  // a key that moved with it held every write control of the detail for the
  // settle time of each second of the minute after a steward posts. So the
  // key reads the row's still form, and stands while the age alone moves.
  it("theStewardsKeyStandsStillWhileItsLastPostAges", async () => {
    // (a) The sample, whose last post is 19m53s old at T0: across its own step to 20m at T0 + 7 s, and a minute on.
    const sample = await nixWith();
    expect([lineAt(sample, T0), lineAt(sample, T0 + 7_000), lineAt(sample, T0 + 60_000)].map((line) => line?.split(" \u00B7 ").at(-1)))
      .toEqual(["last post 19m ago", "last post 20m ago", "last post 20m ago"]);
    expect([keyAt(sample, T0 + 7_000), keyAt(sample, T0 + 60_000)]).toEqual([keyAt(sample, T0), keyAt(sample, T0)]);
    // (b) A post three seconds before the snapshot's `at`: the line reads another age at every second, and the key is one.
    const fresh = await nixWith((status) => { status.last_post_at = formatWireTime(T0 - 3_000); });
    const seconds = [0, 1, 2, 3, 4, 5].map((s) => T0 + s * 1000);
    expect(seconds.map((at) => lineAt(fresh, at)?.split(" \u00B7 ").at(-1))).toEqual([3, 4, 5, 6, 7, 8].map((age) => "last post " + String(age) + " s ago"));
    expect(new Set(seconds.map((at) => keyAt(fresh, at))).size).toBe(1);
    // (c) From 59 s to 1 m, where the line changes its unit and its width.
    const minute = await nixWith((status) => { status.last_post_at = formatWireTime(T0 - 59_000); });
    expect([lineAt(minute, T0), lineAt(minute, T0 + 1_000)].map((line) => line?.split(" \u00B7 ").at(-1))).toEqual(["last post 59 s ago", "last post 1m ago"]);
    expect(keyAt(minute, T0 + 1_000)).toBe(keyAt(minute, T0));
  });

  // And it reads what takes room on the STATUS line, so that the case above
  // cannot pass on a key that reads nothing of it: another tick, another
  // count of open or of active questions, a last post where there was none,
  // and `doorbell missing` each give another key.
  it("theStewardsKeyMovesWithWhatTakesRoom", async () => {
    const edits: ((status: Raw) => void)[] = [() => undefined, (status) => { status.tick = 16; }, (status) => { status.open = 7; }, (status) => { status.active = 3; },
      (status) => { status.last_post_at = null; }, (status) => { status.doorbell = "missing"; }];
    const keys: string[] = [];
    for (const one of edits) keys.push(keyAt(await nixWith(one), T0));
    expect(new Set(keys).size).toBe(edits.length);
    // A last post where there was none, at any age of it; and a doorbell this build does not know draws nothing and moves nothing.
    expect(keyAt(await nixWith((status) => { status.last_post_at = formatWireTime(T0 - 1_000); }), T0)).toBe(keys[0]);
    expect(keyAt(await nixWith((status) => { status.doorbell = "silenced"; }), T0)).toBe(keys[0]);
  });

  // A topic's screen: its purpose as agent-mail lists it, its row as the
  // Fleet draws it, the names agent-mail lists, and the steward whose topic
  // it is under the button's own words. None while the snapshot lists no
  // such topic, and while none is held.
  it("aTopicsScreenDrawsItsPurposeItsRowItsSubscribersAndItsSteward", async () => {
    const { f, model } = await fleetFixture(); scriptFleet(f);
    expect(topicShown(model, "nix-config", T0, LA)).toBeNull();
    await model.show({ type: "topic", channel: "nix-config" });
    const snapshot = model.state.get().snapshot, topic = model.topic("nix-config"), held = model.clock(T0);
    if (snapshot === null || topic === null || held === null) throw new Error("the sample topic is not held");
    expect(topicShown(model, "nix-config", T0, LA)).toEqual({ purpose: "nix-config changes, pins and host rollouts",
      row: topicRow({ topic, sources: snapshot.sources, clock: held, timeZone: LA }), subscribers: ["ares-1", "nix-1", "nix-steward"],
      steward: { name: "nix-steward", title: "Steward nix-steward" } });
    expect(topicShown(model, "nix-config", T0, LA)?.row.line).toBe("12 posts in 7 days \u00B7 last 18:48Z \u00B7 3 members");
    const fleet = topicShown(model, "fleet", T0, LA);
    expect([fleet?.steward, fleet?.subscribers, fleet?.row.grey, fleet?.row.asOf]).toEqual([null, [], false, null]);
    const old = topicShown(model, "fleet", T0 + 90_001, LA);
    expect([old?.row.grey, old?.row.asOf]).toEqual([true, "as of 14:19"]);
    expect(topicShown(model, "no-such-topic", T0, LA)).toBeNull();
    model.forget();
    expect(topicShown(model, "nix-config", T0, LA)).toBeNull();
  });

  // The page's title names no item while a Positron item is on screen, as
  // the item's own rule says, or while the side screen on top is one whose
  // title may name none: a session's detail, a steward's and a pane until
  // the fleet has said that the session is no Positron one. A topic's screen
  // names no session, and neither does a page with no side screen.
  it("thePagesTitleNamesNoItemUnderAPositronItemOrASideScreenTheFleetHasNotCleared", async () => {
    const { f, model } = await fleetFixture(); scriptFleet(f);
    const ares = { type: "session", id: IDS.ares } as const, positron = { type: "session", id: IDS.positron } as const;
    const pane = { type: "pane", sessionId: IDS.ares } as const, steward = { type: "steward", name: "nix-steward" } as const;
    const topic = { type: "topic", channel: "nix-config" } as const;
    // Before any read, and with no pairing: every screen of a session's or a steward's, from its first drawing.
    for (const fleet of [null, model]) {
      expect([ares, pane, steward].map((side) => positronTitled(false, side, fleet)), String(fleet === null)).toEqual([true, true, true]);
      expect([positronTitled(false, topic, fleet), positronTitled(false, null, fleet), positronTitled(true, null, fleet), positronTitled(true, topic, fleet)],
        String(fleet === null)).toEqual([false, false, true, true]);
    }
    await model.show({ type: "fleet" });
    expect([ares, pane, steward, positron, { type: "pane", sessionId: IDS.positron } as const].map((side) => positronTitled(false, side, model)))
      .toEqual([false, false, false, true, true]);
    // The item's own rule holds whatever lies over it.
    expect([ares, pane, steward, topic].map((side) => positronTitled(true, side, model))).toEqual([true, true, true, true]);
    model.forget();
    expect([ares, pane, steward].map((side) => positronTitled(false, side, model))).toEqual([true, true, true]);
  });
});

// The flag's toggle in the bar of a session's own screen (John's J272).
describe("the toggle of the flag on a session's own screen", () => {
  it("standsWhereHeraTakesAFlagOnASessionThatIsListedAndNoConductorsNorAStewards", () => {
    const snapshot = decodeFleetSnapshot(fleetBody("fleet-full")), local = { ...NO_MARKS, flags: true } as const;
    const ordinary = snapshot.sessions.find((one) => one.id === IDS.andoria)!, conductors = snapshot.sessions.filter((one) => one.role !== null || one.conductor !== null);
    expect([ordinary.role, ordinary.conductor, conductors.length > 0]).toEqual([null, null, true]);
    expect(hasFlagToggle(ordinary, local)).toBe(true);
    // Flagged or not, and whatever it does: the toggle is what takes the flag off.
    expect(hasFlagToggle({ ...ordinary, flagged_at: "2026-11-07T22:02:00.000Z", status: "stopped" }, local)).toBe(true);
    // An earlier gateway, a session the fleet does not list, and those whose flag hera refuses.
    expect([hasFlagToggle(ordinary, NO_MARKS), hasFlagToggle(null, local)]).toEqual([false, false]);
    for (const one of conductors) expect(hasFlagToggle(one, local), one.title ?? one.id).toBe(false);
    expect([hasFlagToggle({ ...ordinary, role: "steward" }, local), hasFlagToggle({ ...ordinary, conductor: "director" }, local)]).toEqual([false, false]);
  });
});
