// The fleet's model (C2.4, C3.7, C1.6): what it holds, what is shown, when
// it reads the snapshot, what a read that fails leaves, and what a purge
// drops. Groups of tests, each named for where its tests come from: a Swift
// file's tests translated, each under its Swift name, then the plan's own,
// and last the fixture's, which the later tests of the fleet share.
//
// Where the web test differs from the Swift's, each for a rule of the web's:
// - hera's answers are scripted, and a read that hera is slow to answer is a
//   rule that answers when the test says so, where the Swift holds a
//   listener of its fake.
// - A moment is a number of milliseconds on the test's clock, which starts
//   at T0, the `at` of the samples; the Swift's 29 s is 29,000.
// - The Swift's `tick(now:)` is the two calls it is made of, `clockMoved()`
//   and `readDue(nowMs)`, which the session makes apart.
// - The call is the answer flow's (`call`), which alone reads what a failed
//   call means, where the Swift's model catches its client's errors.
// - There is one origin, so a read counted is one request, where the Swift
//   counts its fake's two listeners.
// - Every fleet this client reads serves its sessions: there is no older
//   gateway, and nothing here reads `servesSessions`.
// - A chat's opening gives its line with its result, `{ chatId, line }`,
//   and keeps none in the model, where the Swift's `openChat` returns the id
//   and keeps the line as the model's own: `line` here is the snapshot's
//   read's alone. The fixture's model opens a chat as the session's
//   `startChat` does, by `openSessionChat` over the same flow.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7".
import { describe, expect, it } from "vitest";
import { sessionDetail, sessionsRead, stewardDetail } from "../../../src/core/net/endpoints";
import { clockOld } from "../../../src/core/side/clock";
import { footLine, keyTargetOf } from "../../../src/core/side/detailScreens";
import { FleetModel, RECONNECT_AGAIN_MS } from "../../../src/core/side/fleetModel";
import type { FleetState } from "../../../src/core/side/fleetModel";
import { keyChat } from "../../../src/core/side/fleetScreen";
import type { JsonValue } from "../../../src/core/wire/json";
import { settle } from "../../support/clock";
import type { TestClock } from "../../support/clock";
import { OFFLINE_LINE, fleetFixture, scriptFleet } from "../../support/fleetFixture";
import { AT, IDS, detailBody, fleetBody, fleetFull } from "../../support/fleetSamples";
import { T0 } from "../../support/keys";
import { readText } from "../../support/node";
import { refusal } from "../../support/pages";
import { withoutWriteId } from "../../support/scriptedFetch";
import type { ScriptedFetch } from "../../support/scriptedFetch";

const FLEET = "/v1/fleet";
const CHATS = "/v1/chats";
const ZONE = "America/Los_Angeles";

// What hera's answer to a held read is given as.
type Given = { status: number; json: unknown };

// How many reads of the snapshot the gateway has met.
const fleetReads = (f: ScriptedFetch) => (): number => f.requests.filter((r) => r.path === FLEET).length;

// The body of each `POST /v1/chats` the gateway has met, as its text beside its own `write_id` (C3.1; W7's Task 50),
// which every one of them names in its form.
const chatsAsked = (f: ScriptedFetch) => (): string[] => f.requests.filter((r) => r.method === "POST" && r.path === CHATS)
  .map((r) => withoutWriteId(new TextDecoder().decode(r.body)));

// The sample `fleet-full` as hera serves it at another revision.
function revision(n: number): JsonValue {
  return fleetBody("fleet-full", (raw) => { raw.fleet_rev = n; });
}

// The Swift's `tick(now:)`: the clock moved, and then what is due is read.
async function tick(model: FleetModel, clock: TestClock): Promise<void> {
  model.clockMoved();
  await model.readDue(clock.now());
}

describe("FleetModelContractTests.swift", () => {
  // The plan's lines, then the Swift's.
  it("aViewThatOpensReadsTheSnapshot", async () => {
    const { f, model } = await fleetFixture(), gets = fleetReads(f);
    f.on("GET", "/v1/fleet", { status: 200, json: fleetBody("fleet-full") });
    expect(model.isEmpty).toBe(true);
    expect([model.showing, model.clock(T0)]).toEqual([false, null]);
    await model.show({ type: "fleet" });
    expect(f.requests.map((r) => r.path)).toEqual(["/v1/fleet"]);
    const state = model.state.get();
    expect([state.snapshot!.fleet_rev, state.readAtMs, state.line, model.isEmpty]).toEqual([12, T0, null, false]);
    expect(model.clock(T0 + 5_000)).toEqual({ atMs: T0, readAtMs: T0, nowMs: T0 + 5_000 });
    expect([model.session(IDS.ares)!.title, model.host("clio")!.reachable, model.conductor("nix-steward")!.topic, model.topic("fleet")!.posts_7d, model.session("ffffffff-1794000000")])
      .toEqual(["ares-pipeline", false, "nix-config", 3, null]);

    expect(state.snapshot).toEqual(fleetFull());
    // A session's view is a fleet view too: the snapshot is read for it. Its
    // detail has its answer scripted, for a model that reads one.
    f.on("GET", "/v1/sessions/" + IDS.ares, { status: 200, json: detailBody(IDS.ares) });
    await model.show({ type: "session", id: IDS.ares });
    expect([gets(), model.isShown({ type: "session", id: IDS.ares }), model.session(IDS.ares)?.title]).toEqual([2, true, "ares-pipeline"]);
    model.hide({ type: "fleet" });
    model.hide({ type: "session", id: IDS.ares });
    expect([model.showing, model.isEmpty]).toEqual([false, false]);              // what is held stays when the last view goes
  });

  // The plan's lines, then the Swift's.
  it("itReadsOnAFrameWithAnotherRevisionOnlyWhileShown", async () => {
    const { f, model } = await fleetFixture(), gets = fleetReads(f);
    f.on("GET", "/v1/fleet", { status: 200, json: fleetBody("fleet-full") });
    await model.frame({ fleet_rev: 13, at: AT });
    expect(gets()).toBe(0);                                                     // no view is shown: nothing of a frame is kept or acted on
    expect(model.isEmpty).toBe(true);
    await model.show({ type: "fleet" });
    await model.frame({ fleet_rev: 12, at: AT });
    expect(gets()).toBe(1);                                                     // the revision it holds
    await model.frame({ fleet_rev: 13, at: AT });
    await model.frame({ fleet_rev: 3, at: AT });                                // lower: the gateway restarted
    expect(gets()).toBe(3);

    f.on("GET", "/v1/fleet", { status: 200, json: revision(13) });
    await model.frame({ fleet_rev: 13, at: AT });
    expect([gets(), model.state.get().snapshot?.fleet_rev]).toEqual([4, 13]);
    await model.frame({ fleet_rev: 13, at: AT });
    expect(gets()).toBe(4);                                                     // the revision it holds now
  });

  // Review Focus 2: a restart begins the count again, and a lower revision is no older snapshot.
  it("aLowerRevisionAfterARestartReadsAgain", async () => {
    const { f, model } = await fleetFixture(), gets = fleetReads(f);
    f.on("GET", FLEET, { status: 200, json: fleetBody("fleet-full") });
    await model.show({ type: "fleet" });
    f.on("GET", FLEET, { status: 200, json: revision(1) });
    await model.frame({ fleet_rev: 1, at: AT });
    expect([gets(), model.state.get().snapshot?.fleet_rev]).toEqual([2, 1]);
  });

  it("aQuietFleetIsReadEveryThirtySecondsAndAtTheFrontAndOnReconnection", async () => {
    const { f, clock, model } = await fleetFixture(), gets = fleetReads(f);
    f.on("GET", FLEET, { status: 200, json: fleetBody("fleet-full") });
    await model.show({ type: "fleet" });
    await clock.advance(29_000); await tick(model, clock);
    expect([gets(), model.state.get().ticks]).toEqual([1, 1]);
    await clock.advance(1_000); await tick(model, clock);
    expect([gets(), model.state.get().readAtMs]).toEqual([2, clock.now()]);
    await clock.advance(29_000); await tick(model, clock);
    expect(gets()).toBe(2);
    await model.cameToFront(); await model.reconnected();
    expect(gets()).toBe(4);
    // The device's clock set back ten minutes while the Fleet is open stops no read.
    await clock.advance(-600_000); await tick(model, clock);
    expect([gets(), model.state.get().readAtMs]).toEqual([5, clock.now()]);
    await clock.advance(29_000); await tick(model, clock);
    expect(gets()).toBe(5);
    model.hide({ type: "fleet" });
    await clock.advance(60_000); await tick(model, clock); await model.cameToFront(); await model.reconnected();
    expect(gets()).toBe(5);
  });

  // The plan's lines, then the Swift's.
  it("aReadBegunBeforeAPurgeKeepsNothing", async () => {
    const { f, model } = await fleetFixture(), gets = fleetReads(f);
    let answer!: (a: Given) => void;
    f.on("GET", "/v1/fleet", () => new Promise((resolve) => { answer = resolve; }));
    const shown = model.show({ type: "fleet" }); await settle();
    model.forget();
    answer({ status: 200, json: fleetBody("fleet-full") }); await shown;
    expect([model.isEmpty, model.state.get().epoch, model.showing]).toEqual([true, 1, true]);      // nothing kept; the view is still counted

    expect([gets(), model.state.get().snapshot, model.state.get().readAtMs, model.state.get().line]).toEqual([1, null, null, null]);
  });

  // The plan's lines, then the Swift's: a read that fails leaves the
  // snapshot's read time where the last good read put it, so that through an
  // outage every value greys 90 s after that read, however many reads fail
  // meanwhile.
  it("aReadThatFailsKeepsTheSnapshotAndItsReadTimeAndSaysWhy", async () => {
    const { f, clock, model } = await fleetFixture();
    f.on("GET", "/v1/fleet", { status: 200, json: fleetBody("fleet-full") });
    await model.show({ type: "fleet" });
    f.on("GET", "/v1/fleet", { status: 503, json: refusal("unavailable", "hera is restarting.") });
    await clock.advance(5_000); await model.refresh();
    expect([model.state.get().snapshot!.fleet_rev, model.state.get().readAtMs, model.state.get().line]).toEqual([12, T0, "hera is restarting."]);
    f.on("GET", "/v1/fleet", { status: 200, json: { fleet_rev: 9 } });          // a 2xx that is no snapshot
    await model.refresh();
    expect([model.state.get().snapshot!.fleet_rev, model.state.get().line]).toEqual([12, "Offline \u00B7 last synced 14:20"]);

    f.on("GET", FLEET, { status: 503, json: refusal("unavailable", "hera is restarting.") });
    await clock.advance(25_000); await model.refresh();
    expect([model.state.get().line, model.state.get().readAtMs]).toEqual(["hera is restarting.", T0]);
    f.on("GET", FLEET, { fail: true });                                         // no answer at all
    await clock.advance(30_000); await model.refresh();
    expect([model.state.get().line, model.state.get().readAtMs]).toEqual([OFFLINE_LINE, T0]);
    expect(model.state.get().snapshot).toEqual(fleetFull());
    expect([clockOld(model.clock(T0 + 90_000)!), clockOld(model.clock(T0 + 90_001)!), clockOld(model.clock(T0 + 91_000)!)]).toEqual([false, true, true]);
    await clock.advance(31_000);
    expect(clockOld(model.clock(clock.now())!)).toBe(true);
    f.on("GET", FLEET, { status: 200, json: fleetBody("fleet-full") });
    await model.refresh();
    expect([model.state.get().line, model.state.get().readAtMs, clockOld(model.clock(clock.now())!)]).toEqual([null, clock.now(), false]);
  });

  // The clock and the reads apart: `clockMoved()` moves the ticks and reads
  // nothing, where a read is due too; `readDue(nowMs)` reads what is due and
  // moves no tick.
  it("theClockMovesWithoutAReadAndAReadMovesNoClock", async () => {
    const { f, clock, model } = await fleetFixture(), gets = fleetReads(f);
    f.on("GET", FLEET, { status: 200, json: fleetBody("fleet-full") });
    await model.show({ type: "fleet" });
    await clock.advance(30_000); model.clockMoved(); model.clockMoved();
    expect([model.state.get().ticks, gets()]).toEqual([2, 1]);
    await model.readDue(clock.now());
    expect([model.state.get().ticks, gets(), model.state.get().readAtMs]).toEqual([2, 2, clock.now()]);
    await clock.advance(30_000); await tick(model, clock);
    expect([model.state.get().ticks, gets()]).toEqual([3, 3]);
  });

  it("itReadsNothingWhileItMayNot", async () => {
    const { f, model, may } = await fleetFixture();
    f.on("GET", FLEET, { status: 200, json: fleetBody("fleet-full") });
    may.value = false;
    await model.show({ type: "fleet" }); await model.refresh(); await model.cameToFront();
    expect([f.requests.length, model.isEmpty, model.showing]).toEqual([0, true, true]);
  });

  // `refresh()`: never two reads at once, and the calls that come while one
  // is on its way get one more read after it.
  it("aReadAskedForMeanwhileFollowsTheOneOnItsWay", async () => {
    const { f, model } = await fleetFixture(), gets = fleetReads(f);
    let answer!: (a: Given) => void;
    f.on("GET", FLEET, () => new Promise((resolve) => { answer = resolve; }));
    const first = model.show({ type: "fleet" }); await settle();                // hera has the request; its reply is to come
    expect(gets()).toBe(1);
    f.on("GET", FLEET, { status: 200, json: revision(13) });
    const front = model.cameToFront(), asked = model.refresh();                 // both asked while the first is on its way
    await settle();
    expect(gets()).toBe(1);                                                     // never two at once
    answer({ status: 200, json: fleetBody("fleet-full") });                     // revision 12, as hera had it when it was asked
    await asked; await front; await first;
    expect([gets(), model.state.get().snapshot?.fleet_rev]).toEqual([2, 13]);   // one more read for the two that asked
  });

  // The read that follows one on its way is a read like any other: it does
  // not begin while the model may not read.
  it("noReadFollowsOnceItMayNot", async () => {
    const { f, clock, model, may } = await fleetFixture(), gets = fleetReads(f);
    let answer!: (a: Given) => void;
    f.on("GET", FLEET, () => new Promise((resolve) => { answer = resolve; }));
    may.value = false;
    await model.show({ type: "fleet" }); await tick(model, clock);
    expect([f.requests.length, model.state.get().ticks]).toEqual([0, 1]);
    may.value = true;
    const ticking = tick(model, clock); await settle();                         // no read has begun, so there is none to wait 30 s after
    expect(gets()).toBe(1);
    may.value = false;
    const asked = model.refresh();
    answer({ status: 200, json: fleetBody("fleet-full") });
    await asked; await ticking;
    expect([gets(), model.state.get().snapshot?.fleet_rev]).toEqual([1, 12]);
  });

  // Two views may show one screen: it stays shown until both have gone, and a
  // view that goes twice takes no other's place.
  it("aScreenShownTwiceStaysShownUntilBothHaveGone", async () => {
    const { f, model } = await fleetFixture(), gets = fleetReads(f);
    f.on("GET", FLEET, { status: 200, json: fleetBody("fleet-full") });
    await model.show({ type: "fleet" }); await model.show({ type: "fleet" });
    model.hide({ type: "fleet" });
    expect([model.isShown({ type: "fleet" }), model.showing]).toEqual([true, true]);
    model.hide({ type: "fleet" }); model.hide({ type: "fleet" });
    expect([model.isShown({ type: "fleet" }), model.showing]).toEqual([false, false]);
    await model.show({ type: "topic", channel: "nix-config" });
    expect([model.showing, model.isShown({ type: "topic", channel: "nix-config" }), model.isShown({ type: "fleet" }), model.isShown({ type: "steward", name: "nix-config" })])
      .toEqual([true, true, false, false]);
    expect([model.topic("nix-config")?.steward, model.topic("none"), gets()]).toEqual(["nix-steward", null, 3]);
    await model.show({ type: "fleet" });
    model.hide({ type: "topic", channel: "nix-config" });
    expect(model.isShown({ type: "fleet" })).toBe(true);
    model.hide({ type: "fleet" });
    expect(model.showing).toBe(false);
  });

  // The plan's lines, then the Swift's.
  it("aPurgeDropsEverythingHeldAndTheNextTickReadsAgain", async () => {
    const { f, clock, model } = await fleetFixture(), gets = fleetReads(f);
    f.on("GET", "/v1/fleet", { status: 200, json: fleetBody("fleet-full") });
    await model.show({ type: "fleet" });
    model.forget();
    expect(model.isEmpty).toBe(true);                                           // at once: forget() returns nothing to wait for
    const purged = model.state.get();
    expect([purged.readAtMs, purged.line, model.clock(clock.now()), model.session(IDS.ares), model.showing]).toEqual([null, null, null, null, true]);
    await clock.advance(1_000); await model.readDue(clock.now());               // one second on, not thirty
    expect([gets(), model.state.get().snapshot!.fleet_rev]).toEqual([2, 12]);

    expect(model.state.get().snapshot).toEqual(fleetFull());
    expect(model.clock(clock.now() + 5_000)).toEqual({ atMs: T0, readAtMs: clock.now(), nowMs: clock.now() + 5_000 });
  });
});

describe("SideModelsContractTests.swift", () => {
  // The fleet's part: a read of the snapshot, of a detail or of a steward's
  // DIGEST.md, and a chat's opening, that no answer which could be read came
  // back from shows the connection's line, `Offline \u00B7 last synced
  // {time}`: the snapshot's as the Fleet's line, a detail's on that detail's
  // own line, a digest's as its own state, and a chat's opening in what the
  // asking came to. A proxy's page for a gateway it could not reach is such
  // an answer, and never the device's line for a refusal.
  it("eachSideModelShowsTheConnectionsOfflineLine", async () => {
    const { f, model } = await fleetFixture();
    f.on("GET", FLEET, { fail: true });
    await model.show({ type: "fleet" });
    expect([model.state.get().line, model.state.get().snapshot]).toEqual([OFFLINE_LINE, null]);
    f.on("GET", FLEET, { status: 200, json: fleetBody("fleet-full") });
    await model.refresh();
    expect(model.state.get().line).toBeNull();
    f.on("GET", FLEET, { status: 502, text: "<html><body>502 Bad Gateway</body></html>" });
    await model.refresh();
    expect([model.state.get().line, model.state.get().snapshot?.fleet_rev]).toEqual([OFFLINE_LINE, 12]);
    expect(model.state.get().line).not.toContain("502");                        // never `Not sent: hera refused (502)`

    // A detail's half, and a digest's: each on its own line, never the Fleet's.
    const s = await fleetFixture(), key = "session:" + IDS.ares, page = { status: 502, text: "<html><body>502 Bad Gateway</body></html>" };
    scriptFleet(s.f);
    const lineOf = (): string | undefined => s.model.state.get().detailLines.get(key);
    const digestOf = (): unknown => s.model.state.get().digests.get("nix-steward");
    await s.model.show({ type: "session", id: IDS.ares });
    const shown = s.model.state.get().sessionDetails.get(IDS.ares);
    expect([shown === undefined, lineOf()]).toEqual([false, undefined]);
    s.f.on("GET", "/v1/sessions/" + IDS.ares, { fail: true });
    await s.model.loadSession(IDS.ares);
    expect([lineOf(), s.model.state.get().sessionDetails.get(IDS.ares) === shown]).toEqual([OFFLINE_LINE, true]);
    s.f.on("GET", "/v1/sessions/" + IDS.ares, { status: 200, json: detailBody(IDS.ares) });
    await s.model.loadSession(IDS.ares);
    expect(lineOf()).toBeUndefined();
    s.f.on("GET", "/v1/sessions/" + IDS.ares, page);
    await s.model.loadSession(IDS.ares);
    expect(lineOf()).toBe(OFFLINE_LINE);
    expect(lineOf()).not.toContain("502");
    s.f.on("GET", "/v1/stewards/nix-steward", { fail: true });
    await s.model.loadSteward("nix-steward"); await s.model.readDigest("nix-steward");
    expect([s.model.state.get().detailLines.get("steward:nix-steward"), digestOf()]).toEqual([OFFLINE_LINE, { type: "failed", line: OFFLINE_LINE }]);
    s.f.on("GET", "/v1/stewards/nix-steward", page);
    await s.model.readDigest("nix-steward");
    expect(digestOf()).toEqual({ type: "failed", line: OFFLINE_LINE });
    expect(JSON.stringify(digestOf())).not.toContain("502");
    expect([s.model.state.get().line, s.model.state.get().snapshot?.fleet_rev]).toEqual([null, 12]);

    // A chat's opening: the line comes with what the asking came to, and is never the Fleet's.
    s.f.on("POST", CHATS, { fail: true });
    expect(await s.model.openChat(IDS.andoria)).toEqual({ chatId: null, line: OFFLINE_LINE });
    s.f.on("POST", CHATS, page);
    const answered = await s.model.openChat(IDS.andoria);
    expect(answered).toEqual({ chatId: null, line: OFFLINE_LINE });
    expect(JSON.stringify(answered)).not.toContain("502");
    expect([s.model.state.get().line, s.model.state.get().snapshot?.fleet_rev]).toEqual([null, 12]);
  });
});

describe("SessionChatContractTests.swift", () => {
  // The director's chat opens through the same call: one `POST /v1/chats`,
  // and the chat hera names. The director is the sample fleet's, read off the
  // snapshot as the Swift reads its own.
  it("theConductorsOpenTheirsTheSameWay", async () => {
    const { f, model } = await fleetFixture(), opens = chatsAsked(f);
    scriptFleet(f);
    f.on("POST", CHATS, { status: 200, json: { chat_id: "chat:" + IDS.director, created: false } });
    await model.show({ type: "fleet" });
    const director = model.conductor("director");
    expect(director?.session_id).toBe(IDS.director);
    expect(await model.openChat(director?.session_id ?? "")).toEqual({ chatId: "chat:" + IDS.director, line: null });
    expect([opens(), model.state.get().line]).toEqual([['{"session":"' + IDS.director + '"}'], null]);
  });
});

// The fix wave of W4 (X2, m19): the list's C, a detail's C and a detail's
// foot may each ask for one session's chat while another's asking is still
// out, and every POST /v1/chats makes or reopens a chat at hera. An asking
// for a session whose asking is out is given that same asking; nothing of it
// is kept once it has its answer.
describe("a chat's opening is asked of hera once at a time", () => {
  it("twoAskingsForOneSessionsChatAskHeraOnce", async () => {
    const { f, model } = await fleetFixture(), opens = chatsAsked(f);
    scriptFleet(f);
    await model.show({ type: "fleet" });
    let answer: () => void = () => undefined;
    const answered = new Promise<void>((resolve) => { answer = resolve; });
    f.on("POST", CHATS, async (request) => {
      await answered;
      const asked = (JSON.parse(new TextDecoder().decode(request.body)) as { session: string }).session;
      return { status: 200, json: { chat_id: "chat:" + asked, created: true } };
    });
    const first = model.openChat(IDS.andoria), second = model.openChat(IDS.andoria);
    // Another session's asking is its own.
    const other = model.openChat(IDS.ares);
    await settle();
    // Each of the two askings is signed before it is sent, so which reaches hera first is not fixed: hera is asked once for each session, in either order.
    expect([...opens()].sort()).toEqual(['{"session":"' + IDS.andoria + '"}', '{"session":"' + IDS.ares + '"}'].sort());
    answer();
    const [one, two, three] = await Promise.all([first, second, other]);
    expect([one, two, three]).toEqual([{ chatId: "chat:" + IDS.andoria, line: null }, { chatId: "chat:" + IDS.andoria, line: null }, { chatId: "chat:" + IDS.ares, line: null }]);
    expect(two).toBe(one);
    // Once the asking has its answer nothing of it is kept: the next asking asks hera again, and so does one after an asking that failed.
    expect(await model.openChat(IDS.andoria)).toEqual({ chatId: "chat:" + IDS.andoria, line: null });
    expect(opens()).toHaveLength(3);
    f.on("POST", CHATS, { fail: true });
    const lost = model.openChat(IDS.andoria), alsoLost = model.openChat(IDS.andoria);
    expect([await lost, await alsoLost]).toEqual([{ chatId: null, line: OFFLINE_LINE }, { chatId: null, line: OFFLINE_LINE }]);
    f.on("POST", CHATS, { status: 200, json: { chat_id: "chat:" + IDS.andoria, created: false } });
    expect(await model.openChat(IDS.andoria)).toEqual({ chatId: "chat:" + IDS.andoria, line: null });
    expect(opens()).toHaveLength(5);
    // An asking holds an identifier and nothing hera served: a purge while one is out leaves it to its askers, and the asking after the purge joins it.
    const before = model.openChat(IDS.andoria);
    model.forget();
    const after = model.openChat(IDS.andoria);
    expect([await before, await after, opens().length]).toEqual([{ chatId: "chat:" + IDS.andoria, line: null }, { chatId: "chat:" + IDS.andoria, line: null }, 6]);
  });

  // An asking whose call throws (and not one that comes back with the
  // connection's line) is forgotten as any other: the asking that joined it
  // is rejected with it, and the next asking for that session asks hera
  // again and is not handed the one that failed.
  it("anAskingThatRejectsIsForgottenAndTheNextAsksHeraAgain", async () => {
    const { clock, flow } = await fleetFixture(), thrown = new Error("the first asking's own fault");
    let asked = 0;
    const model = new FleetModel({ call: (endpoint) => flow.call(endpoint), now: clock.now, offlineLine: () => OFFLINE_LINE, mayRead: () => true,
      startChat: (sessionId) => {
        asked += 1;
        if (asked === 1) throw thrown;
        return Promise.resolve({ chatId: "chat:" + sessionId, line: null });
      } });
    const first = model.openChat(IDS.andoria), joined = model.openChat(IDS.andoria);
    expect(joined).toBe(first);
    await expect(first).rejects.toBe(thrown);
    expect(asked).toBe(1);
    expect(await model.openChat(IDS.andoria)).toEqual({ chatId: "chat:" + IDS.andoria, line: null });
    expect(asked).toBe(2);
  });
});

describe("the plan's own cases", () => {
  it("aFleetWhoseReadsFailGreysAtNinetySecondsAndKeepsCounting", async () => {
    const { f, clock, model } = await fleetFixture(), gets = fleetReads(f);
    f.on("GET", "/v1/fleet", { status: 200, json: fleetBody("fleet-full") });
    await model.show({ type: "fleet" });
    f.on("GET", "/v1/fleet", { fail: true });                                   // the stream dropped, and no read answers
    const ticks = model.state.get().ticks, ares = model.session(IDS.ares)!;
    for (const ms of [30_000, 30_000, 30_000]) { await clock.advance(ms); model.clockMoved(); await model.readDue(clock.now()); }
    const state = model.state.get();
    expect([state.snapshot!.fleet_rev, state.readAtMs, state.line, state.ticks - ticks]).toEqual([12, T0, "Offline \u00B7 last synced 14:20", 3]);
    expect(gets()).toBe(4);                                                     // it went on asking, every 30 s
    expect(model.fleetRow(ares, T0 + 90_000, "America/Los_Angeles")).toMatchObject({ grey: false, asOf: null });
    expect(model.fleetRow(ares, T0 + 90_001, "America/Los_Angeles")).toMatchObject({ grey: true, asOf: "as of 14:20", age: "13m" });
    // hera answers again, with everything as of now:
    const later = "2026-11-07T22:22:05.000Z";
    f.on("GET", "/v1/fleet", { status: 200, json: fleetBody("fleet-full", (raw) => {
      raw.fleet_rev = 13; raw.at = later;
      for (const row of [...(raw.hosts as { [k: string]: JsonValue }[]), ...(raw.sessions as { [k: string]: JsonValue }[])]) if (row.as_of !== null) row.as_of = later;
    }) });
    await clock.advance(30_000); await model.readDue(clock.now());
    expect([model.state.get().readAtMs, model.state.get().line]).toEqual([T0 + 120_000, null]);
    expect(model.fleetRow(model.session(IDS.ares)!, T0 + 120_000, "America/Los_Angeles")!.grey).toBe(false);
  });

  // A listener of the model's state that throws stops no purge: everything
  // held is dropped all the same, what it threw is handed to `onFault`, and
  // the next tick reads again.
  it("aListenerThatThrowsStopsNoPurge", async () => {
    const { f, clock, flow, startChat, may } = await fleetFixture(), gets = fleetReads(f);
    const faults: unknown[] = [], thrown = new Error("a listener's own fault");
    const model = new FleetModel({ call: (endpoint) => flow.call(endpoint), startChat, now: clock.now, offlineLine: () => OFFLINE_LINE, mayRead: () => may.value,
      onFault: (error) => faults.push(error) });
    f.on("GET", FLEET, { status: 200, json: fleetBody("fleet-full") });
    await model.show({ type: "fleet" });
    expect([model.isEmpty, faults]).toEqual([false, []]);
    const told: FleetState[] = [];
    model.state.subscribe(() => { throw thrown; });
    model.state.subscribe((state) => told.push(state));
    expect(() => model.forget()).not.toThrow();
    expect([model.isEmpty, model.state.get().epoch, model.state.get().snapshot, faults, told.length]).toEqual([true, 1, null, [thrown], 1]);
    await clock.advance(1_000); await model.readDue(clock.now());               // the read is kept though the listener throws again
    expect([gets(), model.state.get().snapshot?.fleet_rev, model.state.get().readAtMs, faults.length]).toEqual([2, 12, T0 + 1_000, 2]);
    model.clockMoved();                                                         // and so is the clock's move
    expect([model.state.get().ticks, faults.length]).toEqual([1, 3]);
  });

  // The line of a read that failed is the snapshot read's own, and a purge
  // drops it with the rest, though a model that holds a line alone is empty.
  it("aPurgeDropsTheLineOfAReadThatFailed", async () => {
    const { f, model } = await fleetFixture();
    f.on("GET", FLEET, { status: 503, json: refusal("unavailable", "hera is restarting.") });
    await model.show({ type: "fleet" });
    expect([model.state.get().line, model.isEmpty]).toEqual(["hera is restarting.", true]);
    model.forget();
    expect([model.state.get().line, model.state.get().epoch]).toEqual([null, 1]);
  });

  // An answer outside 2xx that brought no body of hera's is something
  // between the page and hera speaking: the connection's line, under 500 too,
  // and never the device's line for a refusal.
  it("anAnswerThatIsNotHerasOwnShowsTheOfflineLine", async () => {
    const { f, model } = await fleetFixture();
    f.on("GET", FLEET, { status: 404, text: "<html><body>404 Not Found</body></html>" });
    await model.show({ type: "fleet" });
    expect(model.state.get().line).toBe(OFFLINE_LINE);
    f.on("GET", FLEET, { status: 429, json: { error: { code: "rate_limited", reason: "Too many requests: wait 7 s.", args: { n: 7 }, retry_after_s: 7 } } });
    await model.refresh();
    expect(model.state.get().line).toBe("Too many requests: wait 7 s.");        // hera's own, as it stands
  });

  // The pairing ended while a read was on its way: nothing of its reply is
  // kept, no line is shown, and the read that was asked for meanwhile is not
  // made.
  it("aPairingThatEndedKeepsNothingShowsNoLineAndReadsNoMore", async () => {
    const { f, flow, model } = await fleetFixture(), gets = fleetReads(f);
    let answer!: (a: Given) => void;
    f.on("GET", FLEET, () => new Promise((resolve) => { answer = resolve; }));
    const shown = model.show({ type: "fleet" }); await settle();
    const asked = model.refresh();
    flow.close();
    answer({ status: 200, json: fleetBody("fleet-full") });
    await asked; await shown;
    expect([gets(), model.isEmpty, model.state.get().line]).toEqual([1, true, null]);
    await model.refresh();                                                      // the flow sends nothing more
    expect([gets(), model.isEmpty, model.state.get().line]).toEqual([1, true, null]);
  });

  // Neither a call that was never sent nor one dropped because the pairing
  // ended is followed by the read that was asked for while it was on its
  // way: the model asks the flow once.
  it("noReadFollowsACallNeverSentOrADroppedOne", async () => {
    for (const came of ["unsent", "dropped"] as const) {
      const { clock, startChat } = await fleetFixture();
      let calls = 0, answer!: () => void;
      const model = new FleetModel({ call: () => { calls += 1; return new Promise((resolve) => { answer = () => resolve({ type: came }); }); }, startChat,
        now: clock.now, offlineLine: () => OFFLINE_LINE, mayRead: () => true });
      const shown = model.show({ type: "fleet" }), asked = model.refresh();
      answer();
      await asked; await shown;
      expect([calls, model.isEmpty, model.state.get().line], came).toEqual([1, true, null]);
      const later = model.refresh();                                            // a later ask is a read like any other
      answer();
      await later;
      expect(calls, came).toBe(2);
    }
  });

  // The 30 s are counted from when the last read began, not from its
  // answer: a read hera took ten seconds to answer is followed by the next
  // thirty seconds after it was asked.
  it("theThirtySecondsCountFromWhenTheLastReadBegan", async () => {
    const { f, clock, model } = await fleetFixture(), gets = fleetReads(f);
    let answer!: (a: Given) => void;
    f.on("GET", FLEET, () => new Promise((resolve) => { answer = resolve; }));
    const shown = model.show({ type: "fleet" }); await settle();
    await clock.advance(10_000);
    answer({ status: 200, json: fleetBody("fleet-full") }); await shown;
    expect([gets(), model.state.get().readAtMs]).toEqual([1, T0 + 10_000]);     // read when its answer came
    f.on("GET", FLEET, { status: 200, json: fleetBody("fleet-full") });
    await clock.advance(19_999); await model.readDue(clock.now());
    expect(gets()).toBe(1);
    await clock.advance(1); await model.readDue(clock.now());
    expect([gets(), model.state.get().readAtMs]).toEqual([2, T0 + 30_000]);
  });

  // W7's Task 26 (W4's parked `the stale nowMs of readDue`): a tick is
  // handed the clock as it stood when it began, and its read of the snapshot
  // may take seconds. What follows that read is judged by the clock as it
  // stands then: a detail that came due while hera was answering is read by
  // this tick, not left for a later one. Here the detail's own read began 3 s
  // after the snapshot's, and the tick's read of the snapshot takes 4 s.
  it("theDetailsArePacedByTheTimeAfterTheSnapshotsRead", async () => {
    const { f, clock, model } = await fleetFixture(), gets = fleetReads(f);
    const details = (): number => f.requests.filter((r) => r.path === "/v1/sessions/" + IDS.ares).length;
    let answer!: (a: Given) => void;
    f.on("GET", FLEET, () => new Promise((resolve) => { answer = resolve; }));
    f.on("GET", "/v1/sessions/" + IDS.ares, { status: 200, json: detailBody(IDS.ares) });
    const shown = model.show({ type: "session", id: IDS.ares }); await settle();
    await clock.advance(3_000);
    answer({ status: 200, json: fleetBody("fleet-full") }); await shown;         // the snapshot's read began at 0, the detail's at 3,000
    expect([gets(), details()]).toEqual([1, 1]);
    await clock.advance(27_000);                                                // 30 s after the snapshot's read began, 27 s after the detail's
    const ticking = model.readDue(clock.now()); await settle();
    expect([gets(), details()]).toEqual([2, 1]);
    await clock.advance(4_000);                                                 // hera takes 4 s to answer: the detail's 30 s pass meanwhile
    answer({ status: 200, json: fleetBody("fleet-full") }); await ticking;
    expect([gets(), details()]).toEqual([2, 2]);
    // The detail's next 30 s count from that read, by the same clock.
    await clock.advance(25_999); await model.readDue(clock.now());
    expect(details()).toBe(2);
  });

  // W7's Task 26 (the plan's Review Focus 3; W4's parked `hera's own
  // sessions can read grey for up to 30 s after hera returns`): the read made
  // at a reconnection may be answered before hera has listed its sessions
  // again, and its rows are then as of the stop, grey by their age, until
  // the next read. So the fleet is read once more RECONNECT_AGAIN_MS after a
  // reconnection, by the tick that finds that time passed, and then at its
  // 30 s as ever.
  it("theFleetIsReadOnceMoreShortlyAfterAReconnection", async () => {
    const { f, clock, model, may } = await fleetFixture(), gets = fleetReads(f);
    f.on("GET", FLEET, { status: 200, json: fleetBody("fleet-full") });
    expect(RECONNECT_AGAIN_MS).toBe(5_000);
    await model.show({ type: "fleet" });
    await clock.advance(10_000); await model.reconnected();
    expect(gets()).toBe(2);                                                     // at once, as before
    await clock.advance(4_999); await tick(model, clock);
    expect(gets()).toBe(2);
    await clock.advance(1); await tick(model, clock);
    expect([gets(), model.state.get().readAtMs]).toEqual([3, T0 + 15_000]);     // once more, 5 s on
    await clock.advance(1_000); await tick(model, clock);
    expect(gets()).toBe(3);                                                     // and once only
    await clock.advance(28_999); await tick(model, clock);
    expect(gets()).toBe(3);
    await clock.advance(1); await tick(model, clock);
    expect(gets()).toBe(4);                                                     // the 30 s count from that read
    // A second reconnection inside the first one's 5 s counts them again from itself.
    await model.reconnected(); await clock.advance(3_000); await model.reconnected();
    expect(gets()).toBe(6);
    await clock.advance(4_999); await tick(model, clock);
    expect(gets()).toBe(6);
    await clock.advance(1); await tick(model, clock);
    expect(gets()).toBe(7);
    // A clock set back behind the reconnection stops nothing: the read is made by the next tick.
    await model.reconnected(); await clock.advance(-600_000); await tick(model, clock);
    expect(gets()).toBe(9);
    // While no view is shown a reconnection reads nothing, then or 5 s on; and one whose view went meanwhile is owed nothing when a view returns.
    model.hide({ type: "fleet" });
    await model.reconnected(); await clock.advance(5_000); await tick(model, clock);
    expect(gets()).toBe(9);
    await model.show({ type: "fleet" });
    await model.reconnected(); model.hide({ type: "fleet" });
    await clock.advance(5_000); await tick(model, clock);
    await model.show({ type: "fleet" }); await clock.advance(1_000); await tick(model, clock);
    expect(gets()).toBe(12);                                                    // the two views' own reads and the reconnection's, and no fourth
    // A page that may show no text 5 s on reads nothing then, and nothing for it later: its return to the front reads.
    await model.reconnected();
    may.value = false;
    await clock.advance(5_000); await tick(model, clock);
    may.value = true;
    await clock.advance(1_000); await tick(model, clock);
    expect(gets()).toBe(13);
  });

  // A call that was never sent says nothing of hera: what is held and the
  // line stand as they were.
  it("aCallNeverSentLeavesWhatIsHeldAndTheLineAsTheyWere", async () => {
    const { f, clock, flow, startChat, may } = await fleetFixture();
    let sends = true;
    const model = new FleetModel({ call: (endpoint) => (sends ? flow.call(endpoint) : Promise.resolve({ type: "unsent" })), startChat, now: clock.now,
      offlineLine: () => OFFLINE_LINE, mayRead: () => may.value });
    f.on("GET", FLEET, { status: 200, json: fleetBody("fleet-full") });
    await model.show({ type: "fleet" });
    f.on("GET", FLEET, { status: 503, json: refusal("unavailable", "hera is restarting.") });
    await model.refresh();
    const before = model.state.get();
    sends = false;
    await clock.advance(5_000); await model.refresh();
    expect(model.state.get()).toBe(before);
    expect([before.snapshot?.fleet_rev, before.readAtMs, before.line]).toEqual([12, T0, "hera is restarting."]);
  });

  // The state is set whole, once for each change, and one once read stays
  // what it was: its maps are replaced, never changed in place.
  it("theStateIsSetWholeOnceForEachChangeAndOneOnceReadStaysWhatItWas", async () => {
    const { f, model } = await fleetFixture();
    f.on("GET", FLEET, { status: 200, json: fleetBody("fleet-full") });
    const told: FleetState[] = [];
    model.state.subscribe((state) => told.push(state));
    await model.show({ type: "fleet" });
    expect(told.length).toBe(1);                                                // the read that was kept
    const read = model.state.get();
    model.clockMoved();
    model.forget();
    model.hide({ type: "fleet" });                                              // a view that goes changes nothing held
    expect(told.map((state) => [state.snapshot?.fleet_rev ?? null, state.epoch, state.ticks])).toEqual([[12, 0, 0], [12, 0, 1], [null, 1, 1]]);
    expect([read.snapshot?.fleet_rev, read.readAtMs, read.epoch, read.ticks]).toEqual([12, T0, 0, 0]);
    const purged = model.state.get();
    expect(purged).not.toBe(read);
    for (const map of [purged.reads, purged.readsAt, purged.sessionDetails, purged.stewardDetails, purged.digests, purged.detailLines]) expect(map.size).toBe(0);
  });

  // A row is the snapshot's row under the snapshot's clock: without one there
  // is none, and a host the snapshot does not list is no host.
  it("aRowIsDrawnOnlyUnderASnapshotsClock", async () => {
    const { f, model } = await fleetFixture();
    f.on("GET", FLEET, { status: 200, json: fleetBody("fleet-full") });
    const ares = fleetFull().sessions.find((session) => session.id === IDS.ares)!;
    expect(model.fleetRow(ares, T0, ZONE)).toBeNull();
    await model.show({ type: "fleet" });
    expect(model.fleetRow(ares, T0, ZONE)).toMatchObject({ id: IDS.ares, title: "ares-pipeline", host: "hera", last: null, grey: false });
    expect([model.host("none"), model.conductor("none"), model.host("hera")?.host, model.conductor("director")?.session_id]).toEqual([null, null, "hera", IDS.director]);
    // The row's host is the snapshot's own: one the snapshot marks unreachable greys its sessions' rows, however new its listing.
    f.on("GET", FLEET, { status: 200, json: fleetBody("fleet-full", (raw) => {
      for (const host of raw.hosts as { [k: string]: JsonValue }[]) if (host.host === "hera") host.reachable = false;
    }) });
    await model.refresh();
    expect(model.fleetRow(ares, T0, ZONE)).toMatchObject({ grey: true, asOf: "as of 14:20" });
    model.forget();
    expect(model.fleetRow(ares, T0, ZONE)).toBeNull();
  });

  // The Fleet's Chat (S7.8, C3.4): the model always asks hera, whatever
  // `chat_id` the snapshot has for the session, which is what makes sure
  // that hera holds the chat the page then opens. What the asking came to is
  // its result's alone: the chat's id and no line, or no chat and the line to
  // show, a refusal's being hera's `error.reason` as it stands.
  it("theModelAsksHeraWhateverTheSnapshotSays", async () => {
    const { f, model } = await fleetFixture(), opens = chatsAsked(f);
    scriptFleet(f);
    await model.show({ type: "fleet" });
    expect(model.session(IDS.director)?.chat_id).toBe("chat:" + IDS.director);  // the snapshot names the director's chat already
    f.on("POST", CHATS, { status: 200, json: { chat_id: "chat:" + IDS.director, created: false } });
    expect(await model.openChat(IDS.director)).toEqual({ chatId: "chat:" + IDS.director, line: null });
    expect(opens()).toEqual(['{"session":"' + IDS.director + '"}']);

    f.on("POST", CHATS, { status: 422, json: refusal("chat_unavailable", "Chat with this session at its terminal for now.") });
    expect(await model.openChat(IDS.andoria)).toEqual({ chatId: null, line: "Chat with this session at its terminal for now." });
    f.on("POST", CHATS, { status: 503, json: refusal("unavailable", "hera is restarting.") });
    expect(await model.openChat(IDS.andoria)).toEqual({ chatId: null, line: "hera is restarting." });
    // The next that works comes with no line.
    f.on("POST", CHATS, { status: 200, json: { chat_id: "chat:" + IDS.steward, created: true } });
    expect(await model.openChat(IDS.steward)).toEqual({ chatId: "chat:" + IDS.steward, line: null });
    expect(opens()).toEqual([IDS.director, IDS.andoria, IDS.andoria, IDS.steward].map((id) => '{"session":"' + id + '"}'));
    expect(model.state.get().line).toBeNull();
  });

  // A conductor the fleet lists with no session has no chat to open, and is
  // offered none (John's rule, J123 and J141): C opens nothing for it and
  // its detail draws no Chat (`keyChat`), so the model is never asked for a
  // chat of no session, which it once answered with a line of the client's
  // own, `Chat with this session at its terminal for now.` The words are
  // hera's still, for a session whose chat she refuses.
  it("aConductorWithNoSessionIsOfferedNoChat", async () => {
    const { f, model } = await fleetFixture();
    scriptFleet(f, "fleet-every-word");
    await model.show({ type: "fleet" });
    const quiet = model.conductor("quiet-steward");
    expect([quiet === null, quiet?.session_id]).toEqual([false, null]);
    expect([keyTargetOf(model, { type: "steward", name: "quiet-steward" }), keyChat(model, { type: "steward", name: "quiet-steward" })])
      .toEqual([{ chatSession: null, positron: false, pane: null }, null]);
    expect(footLine(model, { type: "steward", name: "quiet-steward" })).toBeNull();
    expect(readText("src/core/side/fleetModel.ts")).toContain("  openChat(sessionId: string): Promise<SessionChatOpened> {\n    const out = this.#chatsAsked.get(sessionId);");
    expect(readText("src/core/lines.ts")).not.toMatch(/chatUnavailable|Chat with this session at its terminal/);
  });

  // The Fleet's `line` is the snapshot's read's alone: a chat's opening
  // neither sets it nor takes it away, whatever the asking came to, and sets
  // no state at all.
  it("aChatsOpeningKeepsNoLineAndSetsNoState", async () => {
    const { f, model } = await fleetFixture(), opens = chatsAsked(f);
    scriptFleet(f);
    await model.show({ type: "fleet" });
    f.on("GET", FLEET, { status: 503, json: refusal("unavailable", "hera is restarting.") });
    await model.refresh();
    const held = model.state.get();
    expect(held.line).toBe("hera is restarting.");
    let sets = 0;
    model.state.subscribe(() => { sets += 1; });
    f.on("POST", CHATS, { status: 200, json: { chat_id: "chat:" + IDS.director, created: false } });
    expect((await model.openChat(IDS.director)).line).toBeNull();                // one that worked leaves the read's line standing
    f.on("POST", CHATS, { status: 422, json: refusal("chat_unavailable", "Chat with this session at its terminal for now.") });
    expect((await model.openChat(IDS.andoria)).chatId).toBeNull();
    f.on("POST", CHATS, { fail: true });
    expect((await model.openChat(IDS.andoria)).line).toBe(OFFLINE_LINE);
    expect([opens().length, sets, model.state.get() === held, model.state.get().line]).toEqual([3, 0, true, "hera is restarting."]);
  });
});

describe("the fleet's fixture", () => {
  // scriptFleet answers every read of the fleet from the samples' bodies.
  it("theScriptAnswersEveryReadOfTheFleet", async () => {
    const { f, client } = await fleetFixture();
    scriptFleet(f);
    const rows = await client.call(sessionsRead([IDS.andoria, IDS.ares]));
    expect([rows.sessions.map((session) => session.id), rows.at]).toEqual([[IDS.andoria, IDS.ares], AT]);
    expect((await client.call(sessionDetail(IDS.steward))).session.id).toBe(IDS.steward);
    const [plain, withDigest] = [await client.call(stewardDetail("nix-steward", false)), await client.call(stewardDetail("nix-steward", true))];
    expect([plain.conductor.name, plain.digest, withDigest.digest === null]).toEqual(["nix-steward", null, false]);
    const other = await fleetFixture();
    scriptFleet(other.f, "fleet-every-word");
    await other.model.show({ type: "fleet" });
    expect(other.model.state.get().snapshot?.fleet_rev).toBe(30);
    expect((await other.client.call(stewardDetail("quiet-steward", false))).conductor.name).toBe("quiet-steward");
  });
});
