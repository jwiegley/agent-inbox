// One fleet for a pairing (C1.6, C2.4, S13.13; the design, 7.8): the session
// makes the fleet's model and the pane's lease with itself, hands the fleet
// the stream's `fleet` frames, its ticks, its returns to the front and its
// reconnections, empties it first at every purge, and stops both when the
// pairing ends; and it is the one maker of a pane's models. Three groups of
// tests: the cases of FleetAppContractTests.swift, each under its Swift name;
// the plan's own; and the cases of the pre-flight's rulings, on the panes a
// session opens.
//
// Where a web test differs from the Swift's, each for a rule of the web's:
// - The Swift launches an app over its fake gateway. Each case here stands on
//   a real session over a scripted hera (test/support/session.ts), which is
//   handed the engine's changes and its connection where the Swift's app
//   follows its stream, and is made visible and hidden where the Swift's is
//   brought to the front and sent back. The two cases that need the app
//   itself, a revocation and a pairing that replaces another, are
//   inboxApp.test.ts's, and the engine's own is sync.test.ts's.
// - The Swift's `tick` is the session's, which moves the fleet's clock and
//   then reads what is due unless the read before it has not ended.
// - A read that hera is slow to answer is a rule that answers when the test
//   says so, where the Swift holds a listener of its fake. A call gives up
//   after 15 s of the client's own clock, so the ticks that pass while a read
//   is held are handed their times and the test's clock stands.
// - The Swift reads the bytes of its store's directory. Here the nine stores
//   of the one database are read, every record of each, as text.
// - There is one origin, so a read counted is one request.
// - The Mac's screen lock has no counterpart: a page that is locked away is
//   hidden, and the hidden page's purge is the same one.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7".
import { describe, expect, it } from "vitest";
import type { Route } from "../../../src/core/app/routes";
import { KeyStore } from "../../../src/core/crypto/key";
import { decodeFrame } from "../../../src/core/net/sse";
import { LOCK_PANE } from "../../../src/core/ports";
import { clockOld } from "../../../src/core/side/clock";
import { positronTitled } from "../../../src/core/side/detailScreens";
import type { ChatTarget } from "../../../src/core/side/detailScreens";
import { keyChat } from "../../../src/core/side/fleetScreen";
import type { FleetModel } from "../../../src/core/side/fleetModel";
import { PANE_EVERY_MS } from "../../../src/core/side/pane";
import { PANE_HANDOVER_MS } from "../../../src/core/side/paneLease";
import { openFleetChat, openPanelItem } from "../../../src/core/side/screens";
import type { FleetShown } from "../../../src/core/side/shown";
import { Cache } from "../../../src/core/store/cache";
import { STORES, commitPairing, requested } from "../../../src/core/store/db";
import { DecodeError } from "../../../src/core/wire/decode";
import type { JsonValue } from "../../../src/core/wire/json";
import { settle } from "../../support/clock";
import { scriptFleet } from "../../support/fleetFixture";
import { AT, IDS, detailBody, fleetBody, paneBody, stewardBody } from "../../support/fleetSamples";
import { GENERATOR_B64URL, T0, scalarOneKey } from "../../support/keys";
import { withoutWriteId } from "../../support/scriptedFetch";
import { CONNECTION, COUNTS, DEVICE, H, ITEMS, POLL, POSITRON, STREAM, accepted, bench, cancelled, change, displayed, fetchedPositron, following, gate, holdOf, item, live,
  page, sample, sentTo, until } from "../../support/session";
import type { Bench } from "../../support/session";

// Ten minutes: the time without input after which a page on screen once purged its Positron text (until J208).
const TEN_MINUTES_MS = 600_000;

const FLEET = "/v1/fleet", CHATS = "/v1/chats";
const ZONE = "America/Los_Angeles";
const THE_FLEET: FleetShown = { type: "fleet" };
const NIX = "nix-steward";
const POSITRON_DETAIL = "/v1/sessions/" + IDS.positron, NIX_DETAIL = "/v1/stewards/" + NIX, NIX_DIGEST = "/v1/stewards/" + NIX + "/digest";
// The chat of nix-steward's session, which hera's hold of a Digest names.
const NIX_CHAT = "chat:" + IDS.steward;
// A view's name for the rows it has on screen.
const LIST = "list";
// C2.4's example of a `fleet` frame.
const C24_FLEET = '{"fleet_rev":13,"at":"2026-11-07T22:10:10.000Z"}';
const NO_LOCK = { exclusive: 0, shared: 0 }, ONE_HOLDER = { exclusive: 1, shared: 0 };

// The texts that only the fleet, its reads and its details serve, as
// FleetAppContractTests.fleetOnly lists them: none may reach a store. The
// samples hold every one of them: the model has them all once it has read
// the snapshot, the details of the Positron session and of the session at
// work on andoria-08, whose doing line names its workflow, nix-steward's
// detail and its digest.
const FLEET_ONLY = ["positron-eval-harness", "ledger-semantics", "pi-translate", "Pushed a59751f", "ledger-check", "Scoring run 14", "Precision is up", "ares-1",
  "hold the rollout until Monday", "Two workers idle", "Keep nix-config's pins", "background workflow running", "Fleet-wide notices"];

// What the plan's own case forbids in every store.
const NEVER_STORED = ["ares-pipeline", "positron-eval-harness", "ledger-semantics", "pi-translate", "Scoring run 14", "I compared the two migration files",
  "1 waiting on you", "turn running", "watcher armed", "Keep nix-config's pins", "nix-1", "D-7", "# Digest", "+nix-config",
  "nix-config changes, pins and host rollouts"];

// How many reads of the snapshot hera has met.
const fleetReads = (b: Bench) => (): number => sentTo(b.f, "GET", FLEET).length;

// The sample `fleet-full` as hera serves it at another revision.
function revision(n: number): JsonValue {
  return fleetBody("fleet-full", (raw) => { raw.fleet_rev = n; });
}

// A value as JSON spells it: a map as its entries, a set as its members,
// bytes as their text, and a CryptoKey by its type's name.
function plain(_key: string, value: unknown): unknown {
  if (value instanceof CryptoKey) return "CryptoKey";
  if (value instanceof Map || value instanceof Set) return [...value];
  if (value instanceof ArrayBuffer) return new TextDecoder().decode(value);
  return ArrayBuffer.isView(value) ? new TextDecoder().decode(value) : value;
}

// Every record of each of the nine stores, with its key, as one text.
async function stores(db: IDBDatabase): Promise<string> {
  const all = await Promise.all(STORES.map(async (name) => {
    const store = db.transaction(name).objectStore(name);
    const [keys, values] = await Promise.all([requested(store.getAllKeys()), requested(store.getAll())]);
    return [name, keys, values];
  }));
  return JSON.stringify(all, plain);
}

// Everything the fleet's model holds, as one text.
const heldBy = (fleet: FleetModel): string => JSON.stringify(fleet.state.get(), plain);

// The database as a pairing hera took left it: the contracts' test key is the active key of the fixture's device.
async function paired(db: IDBDatabase): Promise<void> {
  const keys = new KeyStore(db), flow = "a-page-that-is-gone";
  await keys.stage({ privateKey: await scalarOneKey(), point: GENERATOR_B64URL }, flow);
  await keys.accepted({ point: GENERATOR_B64URL, flow }, DEVICE, T0, "239620");
  expect(await commitPairing(db, DEVICE)).toBe("promoted");
}

// The cache as a sync that reached head left it: stream-basic's items, and the cursor 1001.
async function synced(db: IDBDatabase): Promise<void> {
  const cache = new Cache(db);
  await cache.applyPage({ items: STREAM, next: 1001, counts: COUNTS, health: null, roster: [], syncedAt: T0 }, await cache.stand());
}

// A session whose page is visible and hera heard, over a hera that serves
// every read of the sample fleet, with the Fleet shown and its snapshot read.
async function shown(on: Parameters<typeof bench>[0] = {}): Promise<Bench> {
  const b = await bench(on);
  scriptFleet(b.f);
  await live(b);
  await b.session.fleet.show(THE_FLEET);
  expect(b.session.fleet.state.get().snapshot?.fleet_rev).toBe(12);
  return b;
}

// `shown`, with the Positron session's detail, nix-steward's and its DIGEST.md held too.
async function filled(): Promise<Bench> {
  const b = await shown(), fleet = b.session.fleet;
  await fleet.show({ type: "session", id: IDS.positron });
  await fleet.show({ type: "steward", name: NIX });
  await fleet.readDigest(NIX);
  const held = fleet.state.get();
  expect([held.sessionDetails.size, held.stewardDetails.size, held.digests.get(NIX)?.type, fleet.isEmpty]).toEqual([1, 1, "text", false]);
  return b;
}

// The pane of `sessionId` as hera serves it with `text`.
function servesPane(b: Bench, sessionId: string, text: string): void {
  b.f.on("GET", "/v1/sessions/" + sessionId + "/pane", { status: 200, json: paneBody(sessionId, text) });
}

// How many reads of the pane of `sessionId` hera has met.
const paneReads = (b: Bench, sessionId: string): number => sentTo(b.f, "GET", "/v1/sessions/" + sessionId + "/pane").length;

describe("FleetAppContractTests.swift", () => {
  // The plan's lines, then the Swift's two on the frame as the stream carries it.
  it("aFleetFrameIsReadAsItsRevisionAndStoresNothing", async () => {
    const b = await shown({ prepare: synced }), fleet = b.session.fleet, gets = fleetReads(b);
    const cursor = await b.cache.cursor(), before = await stores(b.db);
    expect([cursor, gets()]).toEqual([1001, 1]);
    b.f.on("GET", FLEET, { status: 200, json: revision(13) });
    await b.session.changed(change({ fleet: { fleet_rev: 13, at: AT } }));
    await settle();
    expect([fleet.state.get().snapshot?.fleet_rev, gets()]).toEqual([13, 2]);
    // The same revision again, which is the held snapshot's now: nothing is read.
    await b.session.changed(change({ fleet: { fleet_rev: 13, at: AT } }));
    await settle();
    expect(gets()).toBe(2);
    expect([await b.cache.cursor(), await stores(b.db)]).toEqual([cursor, before]);
    expect(decodeFrame({ id: null, event: "fleet", data: C24_FLEET }).kind).toBe("fleet");
    expect(() => decodeFrame({ id: null, event: "fleet", data: "{}" })).toThrow(DecodeError);
  });

  // The snapshot and the rows' lines: the stores after a load and after a purge, and a reply that comes late.
  it("theFleetNeverReachesTheStoreAndALateReplyKeepsNothing", async () => {
    const b = await shown({ prepare: paired }), { session, clock } = b, fleet = session.fleet, gets = fleetReads(b);
    fleet.rowsShown([IDS.ares, IDS.positron, IDS.andoria, IDS.clio], LIST);
    session.tick(clock.now());
    await settle();
    expect(fleet.state.get().reads.get(IDS.positron)?.said).toBe("Scoring run 14 against the held-out set.");
    const stored = await stores(b.db);
    expect(stored).toContain("CryptoKey");
    for (const text of FLEET_ONLY) expect(stored, text).not.toContain(text);
    expect(await requested(b.db.transaction("outbox").objectStore("outbox").getAll())).toEqual([]);
    // The second read of the snapshot is held on its way.
    const slow = gate(b.f, "GET", FLEET, { status: 200, json: fleetBody("fleet-full") });
    const late = fleet.refresh();
    await settle();
    expect([gets(), fleet.state.get().reads.size, fleet.state.get().readsAt.size]).toEqual([2, 4, 4]);
    session.setVisible(false);
    const emptied = fleet.state.get();
    expect([fleet.isEmpty, emptied.reads.size, emptied.readsAt.size, emptied.snapshot]).toEqual([true, 0, 0, null]);
    slow.open();
    await late;
    expect([fleet.isEmpty, fleet.state.get().reads.size, session.fleet === fleet]).toEqual([true, 0, true]);
    const after = await stores(b.db);
    for (const text of FLEET_ONLY) expect(after, text).not.toContain(text);
  });

  it("comingToTheFrontAndReconnectingReadTheSnapshotAgain", async () => {
    const b = await shown(), { session, clock } = b, fleet = session.fleet, gets = fleetReads(b);
    session.setVisible(false);
    session.tick(clock.now());
    await fleet.refresh();
    await settle();
    expect([gets(), fleet.isEmpty]).toEqual([1, true]);                           // none while hidden
    session.setVisible(true);
    await settle();
    expect([gets(), fleet.isEmpty]).toEqual([2, false]);                          // the front's read
    session.connectionChanged("backoff", CONNECTION);
    session.connectionChanged("live", CONNECTION);
    await settle();
    expect(gets()).toBe(3);                                                       // the reconnection's
    // With no fleet view shown, neither reads anything.
    fleet.hide(THE_FLEET);
    session.setVisible(false);
    session.setVisible(true);
    session.connectionChanged("backoff", CONNECTION);
    session.connectionChanged("live", CONNECTION);
    await settle();
    expect(gets()).toBe(3);
  });

  // The plan's purges, each with nothing awaited between the purge and the
  // look: the session's own, a hidden page's, and the close. Ten idle minutes
  // were the fourth until J208 (John's choice of 2026-12-09, "Never drop it
  // while visible"): a page on screen now keeps the fleet through any time
  // without input, and goes on reading it. What theMacsLockAndItsIdlePurgeEmptyTheFleet
  // holds of a lock is the hidden page's part.
  it("aPurgeEmptiesTheFleetBeforeItWaitsForAnything", async () => {
    const purged = await filled();
    // The fleet goes before the purge tells any screen: when it is emptied, `purges` has not moved yet.
    const purges = purged.session.purges.get(), atEmptying: number[] = [];
    purged.session.fleet.state.subscribe((held) => { if (held.snapshot === null) atEmptying.push(purged.session.purges.get()); });
    purged.session.purge();
    expect(purged.session.fleet.isEmpty).toBe(true);
    expect([atEmptying, purged.session.purges.get()]).toEqual([[purges], purges + 1]);

    const hidden = await filled();
    hidden.session.setVisible(false);
    expect(hidden.session.fleet.isEmpty).toBe(true);

    // Ten idle minutes in front: nothing is emptied, and a view's own asking is answered.
    const idle = await filled(), gets = fleetReads(idle), read = gets(), kept = idle.session.purges.get();
    idle.session.tick(T0 + TEN_MINUTES_MS);
    idle.session.tick(T0 + TEN_MINUTES_MS + 1_000);
    expect([idle.session.fleet.isEmpty, idle.session.holdsText, idle.session.purges.get()]).toEqual([false, true, kept]);
    await idle.session.fleet.refresh();
    await settle();
    expect([gets() > read, idle.session.fleet.isEmpty]).toEqual([true, false]);

    const closed = await filled();
    void closed.session.close();
    expect(closed.session.fleet.isEmpty).toBe(true);
  });

  it("aSlowFleetReadHoldsUpNoChangeFromTheStream", async () => {
    const b = await shown(), { session } = b, fleet = session.fleet, gets = fleetReads(b);
    await session.changed(page([]));
    const slow = gate(b.f, "GET", FLEET, { status: 200, json: revision(13) });
    let taken = false;
    void session.changed(change({ fleet: { fleet_rev: 13, at: AT }, items: [POLL], snapshots: [sample(POLL)] })).then(() => { taken = true; });
    await settle();
    // The change was taken while the snapshot's read is still on its way.
    expect([taken, displayed(b), gets(), fleet.state.get().snapshot?.fleet_rev]).toEqual([true, [POLL], 2, 12]);
    slow.open();
    await until(() => fleet.state.get().snapshot?.fleet_rev === 13);
    expect(gets()).toBe(2);
  });

  // C2.4's "on reconnection" by itself: a connection that comes back live
  // reads the snapshot again, and one that goes offline reads nothing.
  it("aConnectionThatComesBackReadsTheSnapshotAgain", async () => {
    const b = await shown(), { session } = b, gets = fleetReads(b);
    const stale = "Request refused: this device's clock is off by more than a minute.";
    session.connectionChanged("backoff", { ...CONNECTION, refusalLine: stale });
    await settle();
    expect([session.offlineLine(), gets()]).toEqual([stale, 1]);
    session.connectionChanged("live", CONNECTION);
    await settle();
    expect(gets()).toBe(2);
    // A word of a connection that stayed live is no return.
    session.connectionChanged("live", { ...CONNECTION, lastHeardMs: T0 + 1_000 });
    await settle();
    expect(gets()).toBe(2);
  });

  it("theTicksReadAQuietFleetAndASlowReadHoldsUpNoTickAndNotTheFleetsClock", async () => {
    const b = await shown(), { session, clock } = b, fleet = session.fleet, gets = fleetReads(b);
    const ticks = fleet.state.get().ticks;
    for (let second = 1; second <= 29; second += 1) {
      await clock.advance(1_000);
      session.tick(clock.now());
    }
    await settle();
    expect([fleet.state.get().ticks - ticks, gets()]).toEqual([29, 1]);
    // The tick 30 s on reads the quiet fleet, and that read is held on its way.
    const slow = gate(b.f, "GET", FLEET, { status: 200, json: revision(13) });
    await clock.advance(1_000);
    session.tick(clock.now());
    await settle();
    expect([fleet.state.get().ticks - ticks, gets()]).toEqual([30, 2]);
    // Thirty more ticks, each handed its time: none begins another read, and the fleet's clock moves at each.
    for (let second = 31; second <= 60; second += 1) {
      session.tick(T0 + second * 1_000);
      await settle();
    }
    const held = fleet.state.get();
    expect([held.ticks - ticks, gets(), held.readAtMs, held.snapshot?.fleet_rev]).toEqual([60, 2, T0, 12]);
    // The ages go on meanwhile: 91 s after the last read that was kept every value is grey, the read still on its way.
    expect([clockOld(fleet.clock(T0 + 90_000)!), clockOld(fleet.clock(T0 + 91_000)!)]).toEqual([false, true]);
    slow.open();
    await until(() => fleet.state.get().snapshot?.fleet_rev === 13);
    await settle();
    // No tick asked for a read behind the one that was held: it alone was made, and kept.
    expect([gets(), fleet.state.get().readAtMs, clockOld(fleet.clock(clock.now())!)]).toEqual([2, clock.now(), false]);
    // The ticks read again once it has ended.
    await clock.advance(30_000);
    session.tick(clock.now());
    await settle();
    expect(gets()).toBe(3);
  });

  // What the details hold: a last response, the members, the decisions and a
  // digest are in memory, none of their texts is in a store, and a digest on
  // its way at the purge keeps nothing.
  it("theDetailsAndADigestNeverReachTheStoreAndALateDigestKeepsNothing", async () => {
    const b = await bench({ prepare: paired }), { session } = b, fleet = session.fleet;
    scriptFleet(b.f);
    await live(b);
    await fleet.show({ type: "session", id: IDS.positron });
    await fleet.show({ type: "session", id: IDS.andoria });
    await fleet.show({ type: "steward", name: NIX });
    await fleet.readDigest(NIX);
    const held = fleet.state.get(), steward = held.stewardDetails.get(NIX), digest = held.digests.get(NIX);
    expect(held.sessionDetails.get(IDS.positron)?.last_response?.text).toContain("Precision is up");
    expect([steward?.members.map((member) => member.name), steward?.decisions.at(-1)?.option]).toEqual([["nix-1", "ares-1"], "hold the rollout until Monday"]);
    expect(digest?.type === "text" ? digest.digest.text : null).toContain("Two workers idle");
    // Every text the stores are searched for was held by the model.
    for (const text of FLEET_ONLY) expect(heldBy(fleet), text).toContain(text);
    const stored = await stores(b.db);
    expect(stored).toContain("CryptoKey");
    for (const text of FLEET_ONLY) expect(stored, text).not.toContain(text);
    expect(await requested(b.db.transaction("outbox").objectStore("outbox").getAll())).toEqual([]);
    // A second digest, held on its way.
    const asked = sentTo(b.f, "GET", NIX_DETAIL).length;
    const slow = gate(b.f, "GET", NIX_DETAIL, { status: 200, json: stewardBody(NIX, true) });
    const late = fleet.readDigest(NIX);
    await settle();
    expect(sentTo(b.f, "GET", NIX_DETAIL).length).toBe(asked + 1);
    session.setVisible(false);
    expect(fleet.isEmpty).toBe(true);
    slow.open();
    await late;
    const left = fleet.state.get();
    expect([fleet.isEmpty, left.digests.size, left.sessionDetails.size, left.stewardDetails.size]).toEqual([true, 0, 0, 0]);
    const after = await stores(b.db);
    for (const text of FLEET_ONLY) expect(after, text).not.toContain(text);
  });
});

describe("the plan's own cases", () => {
  // The review of the merge, M2: the fleet is emptied FIRST, before anything
  // else the session served goes. So a listener of the fleet's, told of the
  // emptied fleet, can still read every other served text at that moment: an
  // open pane's, which the purge takes next, and the rows' copies, which go
  // with the text cache after it; and `purges` has not moved. All of it has
  // gone by the time the purge returns.
  it("theFleetIsEmptiedBeforeAnyOtherServedTextGoes", async () => {
    const b = await filled(), { session, clock } = b, fleet = session.fleet;
    servesPane(b, IDS.positron, "POSITRON PANE TEXT");
    const pane = session.openPane(IDS.positron, null);
    pane.setShown(true);
    await clock.advance(PANE_HANDOVER_MS);
    await session.changed(page([sample(POLL), sample(POSITRON)]));
    b.f.on("GET", ITEMS, { status: 200, json: { items: [fetchedPositron()] } });
    session.rowAppeared(POSITRON);
    session.tick(clock.now());
    await settle();
    expect([pane.view.get().drawn?.text, session.rowCopies.get().size, fleet.isEmpty]).toEqual(["POSITRON PANE TEXT", 1, false]);
    const purges = session.purges.get(), atEmptying: unknown[] = [];
    fleet.state.subscribe((held) => {
      if (held.snapshot === null && atEmptying.length === 0) atEmptying.push([pane.view.get().drawn?.text, session.rowCopies.get().size, session.purges.get()]);
    });
    session.purge();
    expect(atEmptying).toEqual([["POSITRON PANE TEXT", 1, purges]]);
    expect([fleet.isEmpty, pane.view.get().drawn, session.rowCopies.get().size, session.purges.get()]).toEqual([true, null, 0, purges + 1]);
  });

  it("aLateReplyAfterAPurgeKeepsNothing", async () => {
    const b = await filled(), { session } = b, fleet = session.fleet;
    const TEXT = "POSITRON TEXT";
    const titled = fleetBody("fleet-full", (raw) => {
      const sessions = raw.sessions;
      if (!Array.isArray(sessions)) throw new Error("the sample lists no sessions");
      raw.sessions = sessions.map((one) => (typeof one === "object" && one !== null && !Array.isArray(one) ? { ...one, title: TEXT } : one));
    });
    const detail = { ...(detailBody(IDS.positron) as Record<string, unknown>), last_response: { text: TEXT, format: "markdown", at: AT, truncated: false } };
    const steward = { ...(stewardBody(NIX, true) as Record<string, unknown>), digest: { text: TEXT, at: AT, truncated: false } };
    const before = [FLEET, POSITRON_DETAIL, NIX_DETAIL].map((path) => sentTo(b.f, "GET", path).length);
    const slowFleet = gate(b.f, "GET", FLEET, { status: 200, json: titled });
    const slowDetail = gate(b.f, "GET", POSITRON_DETAIL, { status: 200, json: detail });
    const slowDigest = gate(b.f, "GET", NIX_DETAIL, { status: 200, json: steward });
    const late = [fleet.refresh(), fleet.loadSession(IDS.positron), fleet.readDigest(NIX)];
    await settle();
    // Each of the three is out, held open.
    expect([FLEET, POSITRON_DETAIL, NIX_DETAIL].map((path) => sentTo(b.f, "GET", path).length)).toEqual(before.map((sent) => sent + 1));
    session.purge();
    expect(fleet.isEmpty).toBe(true);
    slowFleet.open();
    slowDetail.open();
    slowDigest.open();
    await Promise.all(late);
    await settle();
    expect([fleet.isEmpty, heldBy(fleet).includes(TEXT)]).toEqual([true, false]);
  });

  it("noStoreHoldsAnythingOfTheFleetAfterEveryFlowOfThisPlan", async () => {
    const b = await shown({ prepare: paired }), { session, clock, f } = b, fleet = session.fleet;
    // The rows asked for.
    fleet.rowsShown(Object.values(IDS), LIST);
    session.tick(clock.now());
    await settle();
    // The sample holds a said line for five of the six: the director's session has said nothing.
    expect([...fleet.state.get().reads.keys()].sort()).toEqual([IDS.ares, IDS.positron, IDS.steward, IDS.andoria, IDS.clio].sort());
    // The details of two sessions and of the steward's own, the steward's detail and its digest.
    for (const id of [IDS.ares, IDS.positron, IDS.steward]) await fleet.show({ type: "session", id });
    await fleet.show({ type: "steward", name: NIX });
    await fleet.readDigest(NIX);
    // A chat opened with a session.
    f.on("POST", CHATS, { status: 200, json: { chat_id: "chat:" + IDS.andoria, created: true } });
    expect(await fleet.openChat(IDS.andoria)).toEqual({ chatId: "chat:" + IDS.andoria, line: null });
    // A Digest held and undone.
    f.on("POST", NIX_DIGEST, accepted(H, "digest", NIX_CHAT));
    f.on("DELETE", holdOf(H), cancelled(H, "digest", NIX_CHAT));
    expect(await session.flow.write({ type: "digest", steward: NIX, sessionId: IDS.steward }, null)).toEqual({ type: "held", holdId: H });
    expect(await session.flow.undo()).toEqual({ type: "undone" });
    // A frame taken.
    f.on("GET", FLEET, { status: 200, json: revision(13) });
    await session.changed(change({ fleet: { fleet_rev: 13, at: AT } }));
    await settle();
    expect(fleet.state.get().snapshot?.fleet_rev).toBe(13);
    // Every text the stores are searched for was held by the model.
    for (const text of NEVER_STORED) expect(heldBy(fleet), text).toContain(text);
    // A purge, and the fleet read again.
    session.purge();
    expect(fleet.isEmpty).toBe(true);
    await fleet.refresh();
    expect(fleet.state.get().snapshot?.fleet_rev).toBe(13);
    const stored = await stores(b.db);
    expect(stored).toContain("CryptoKey");
    for (const text of NEVER_STORED) expect(stored, text).not.toContain(text);
  });

  // The session's part of a revocation and of a replacing pairing, which both
  // close it. The two through the app are inboxApp.test.ts's.
  it("aRevocationAndAReplacingPairingLeaveNoFleet", async () => {
    const b = await filled(), { session, clock, locks } = b, fleet = session.fleet;
    servesPane(b, IDS.ares, "$ make check");
    const pane = session.openPane(IDS.ares, null);
    pane.setShown(true);
    await settle();
    expect([pane.view.get().turn, locks.held(LOCK_PANE)]).toEqual(["reading", ONE_HOLDER]);
    void session.close();
    expect(fleet.isEmpty).toBe(true);
    await settle();
    expect([pane.view.get().turn, pane.view.get().drawn, locks.held(LOCK_PANE)]).toEqual(["away", null, NO_LOCK]);
    // Nothing reads afterwards: by a tick, by the page, or by a view's own asking.
    const sent = b.f.requests.length;
    session.setVisible(true);
    session.inputNoted();
    session.tick(clock.now() + 30_000);
    await fleet.show(THE_FLEET);
    await fleet.readDue(clock.now() + 60_000);
    await fleet.refresh();
    pane.setShown(true);
    // The lease is stopped: a viewer that asks it afterwards is told nothing, and holds nothing.
    let told = 0;
    await session.paneLease.enter({ granted: () => { told += 1; }, refused: () => { told += 1; } });
    await clock.advance(PANE_EVERY_MS);
    expect([b.f.requests.length, fleet.isEmpty, session.shows.get(), told, locks.held(LOCK_PANE)]).toEqual([sent, true, false, 0, NO_LOCK]);
  });

  // E25: green at its first run, the session's `offlineLine` staying as it is.
  it("theOfflineLineIsTheConnections", async () => {
    const b = await bench({ timeZone: ZONE });
    expect(b.session.offlineLine()).toBe("Offline");
    b.session.connectionChanged("live", { lastHeardMs: T0, lastSyncedMs: T0, refusalLine: null, clockOff: false, fault: null });
    expect(b.session.offlineLine()).toBe("Offline \u00B7 last synced 14:20");
  });

  it("theFleetStandsOnTheSessionsOwnCallsClockAndOfflineLine", async () => {
    const b = await bench({ timeZone: ZONE }), { session, clock, f } = b, fleet = session.fleet;
    scriptFleet(f);
    await live(b);
    await clock.advance(5_000);
    await fleet.show(THE_FLEET);
    expect([fleet.state.get().readAtMs, fleet.state.get().line]).toEqual([T0 + 5_000, null]);
    // A read that gets no answer shows the session's own line.
    f.on("GET", FLEET, { fail: true });
    await fleet.refresh();
    expect([fleet.state.get().line, fleet.state.get().snapshot?.fleet_rev]).toEqual(["Offline \u00B7 last synced 14:20", 12]);
    // A chat is opened by the session's own `startChat`.
    f.on("POST", CHATS, { status: 200, json: { chat_id: "chat:" + IDS.andoria, created: false } });
    expect(await fleet.openChat(IDS.andoria)).toEqual({ chatId: "chat:" + IDS.andoria, line: null });
    expect(sentTo(f, "POST", CHATS).map((sent) => withoutWriteId(new TextDecoder().decode(sent.body)))).toEqual(['{"session":"' + IDS.andoria + '"}']);
  });

  // Review Focus 2: the ticks go on asking while the stream is down, so that
  // the Fleet says why it is stale, and its clock goes on.
  it("aFleetWhoseStreamDroppedIsStillAskedForByTheTicks", async () => {
    const b = await shown({ timeZone: ZONE }), { session, clock, f } = b, fleet = session.fleet, gets = fleetReads(b);
    session.connectionChanged("backoff", CONNECTION);
    f.on("GET", FLEET, { fail: true });
    const ticks = fleet.state.get().ticks;
    await clock.advance(30_000);
    session.tick(clock.now());
    await settle();
    const held = fleet.state.get();
    expect([gets(), held.line, held.snapshot?.fleet_rev, held.readAtMs, held.ticks - ticks]).toEqual([2, "Offline \u00B7 last synced 14:20", 12, T0, 1]);
  });

  // E4: what a listener throws at a purge is handed to `onFault`, and stops nothing of it.
  it("aListenerThatThrowsStopsNoPurge", async () => {
    const b = await filled(), { session } = b, fleet = session.fleet;
    servesPane(b, IDS.ares, "$ make check");
    const pane = session.openPane(IDS.ares, null);
    pane.setShown(true);
    // The session's lease was made this moment, as a page just loaded makes it: the first read waits out hera's gap (P1).
    await b.clock.advance(PANE_HANDOVER_MS);
    expect(pane.view.get().drawn?.text).toBe("$ make check");
    const purges = session.purges.get(), thrown = new Error("a listener's own");
    fleet.state.subscribe(() => { throw thrown; });
    pane.view.subscribe(() => { throw thrown; });
    session.purge();
    expect([fleet.isEmpty, pane.view.get().turn, pane.view.get().drawn, session.purges.get()]).toEqual([true, "away", null, purges + 1]);
    expect(b.faults).toEqual([thrown, thrown]);
    await settle();
    expect(b.locks.held(LOCK_PANE)).toEqual(NO_LOCK);
  });
});

describe("the panes a session opens (the pre-flight's E22)", () => {
  it("aSessionsPaneIsOneModelInTheTabCountedByItsScreens", async () => {
    const b = await shown(), { session, clock, locks } = b;
    servesPane(b, IDS.ares, "$ make check");
    const pane = session.openPane(IDS.ares, null);
    expect(session.openPane(IDS.ares, null)).toBe(pane);                          // a second screen takes the same model
    expect(session.openPane(IDS.andoria, null)).not.toBe(pane);                   // another session's pane is its own
    pane.setShown(true);
    await settle();
    // The session's lease was made this moment, as a page just loaded makes it: the lock is held, and the first read waits out hera's gap (P1).
    expect([pane.view.get().turn, pane.view.get().drawn, paneReads(b, IDS.ares), locks.held(LOCK_PANE)]).toEqual(["reading", null, 0, ONE_HOLDER]);
    await clock.advance(PANE_HANDOVER_MS - 1);
    expect(paneReads(b, IDS.ares)).toBe(0);
    await clock.advance(1);
    expect([pane.view.get().turn, pane.view.get().drawn?.text, paneReads(b, IDS.ares), locks.held(LOCK_PANE)]).toEqual(["reading", "$ make check", 1, ONE_HOLDER]);
    // The waits between its reads are the session's own sleep.
    await clock.advance(PANE_EVERY_MS);
    expect(paneReads(b, IDS.ares)).toBe(2);
    // One screen closes: the other still has its model, and it still reads.
    session.closePane(IDS.ares);
    await clock.advance(PANE_EVERY_MS);
    expect([pane.view.get().turn, paneReads(b, IDS.ares)]).toEqual(["reading", 3]);
    // The last screen closes: the model is closed, and the lock let go.
    session.closePane(IDS.ares);
    await clock.advance(PANE_EVERY_MS);
    expect([pane.view.get().turn, pane.view.get().drawn, paneReads(b, IDS.ares), locks.held(LOCK_PANE)]).toEqual(["away", null, 3, NO_LOCK]);
    pane.setShown(true);
    await clock.advance(PANE_EVERY_MS);
    expect([pane.view.get().turn, paneReads(b, IDS.ares)]).toEqual(["away", 3]);  // closed for good
    // A screen that opens it afterwards has a model of its own; a close too many closes nothing.
    session.closePane(IDS.ares);
    const again = session.openPane(IDS.ares, null);
    expect(again).not.toBe(pane);
    again.setShown(true);
    await settle();
    expect([again.view.get().turn, paneReads(b, IDS.ares)]).toEqual(["reading", 4]);
  });

  // The pane's host is the item's own where the item's asker is the session,
  // else the fleet's row. Whichever says it, an open pane is a view of the
  // fleet (P2 of the fix wave): the snapshot is read as the pane opens, once
  // for whoever asks while that read is out, and each pane is one view.
  it("aPanesHostIsItsItemsElseTheFleets", async () => {
    const b = await following(), { session } = b, gets = fleetReads(b);
    scriptFleet(b.f);
    // The item's own: the command is there at once, before the fleet has answered.
    const ofItem = session.openPane(IDS.ares, POLL);
    expect([ofItem.attach(), session.fleet.state.get().snapshot]).toEqual(["agent-deck session attach " + IDS.ares, null]);
    await settle();
    expect([ofItem.attach(), gets()]).toEqual(["agent-deck session attach " + IDS.ares, 1]);
    // An item that another session asks, and no item: the fleet's row, which the pane's own opening asks for where it is not held.
    session.closePane(IDS.ares);
    session.purge();
    const ofFleet = session.openPane(IDS.andoria, POLL);
    expect(ofFleet.attach()).toBeNull();
    await settle();
    expect([ofFleet.attach(), gets()]).toEqual(["ssh -t andoria-08 agent-deck session attach " + IDS.andoria, 2]);
    const known = session.openPane(IDS.clio, null);
    expect(known.attach()).toBe("ssh -t clio agent-deck session attach " + IDS.clio);
    await settle();
    expect([known.attach(), gets()]).toEqual(["ssh -t clio agent-deck session attach " + IDS.clio, 3]);   // each pane's opening reads, as each fleet view's does
  });

  // P2 of the fix wave: an open pane is a view of the fleet's snapshot,
  // whatever its host. It is counted as the Fleet's own view is, once for a
  // pane however many screens hold its model, beside any other view and
  // taking nothing from it; the snapshot is then read at the fleet's own
  // pace; and the view goes with the pane's last screen, and with the
  // pairing.
  it("anOpenPaneIsAViewOfTheFleet", async () => {
    const b = await following(), { session, clock } = b, fleet = session.fleet, gets = fleetReads(b);
    scriptFleet(b.f);
    expect([fleet.showing, gets()]).toEqual([false, 0]);
    // Its host is known of the item: the fleet is read all the same, once.
    const pane = session.openPane(IDS.ares, POLL);
    expect([pane.attach(), fleet.showing, fleet.isShown(THE_FLEET)]).toEqual(["agent-deck session attach " + IDS.ares, true, true]);
    await settle();
    expect([gets(), fleet.state.get().snapshot?.fleet_rev]).toEqual([1, 12]);
    // A second screen of the same pane is no second view, and reads nothing.
    expect(session.openPane(IDS.ares, POLL)).toBe(pane);
    await settle();
    expect(gets()).toBe(1);
    // While it is open the snapshot is read at the fleet's pace: 30 s after the last read began, at a frame, and when hera is heard again.
    await clock.advance(29_000);
    session.tick(clock.now());
    await settle();
    expect(gets()).toBe(1);
    await clock.advance(1_000);
    session.tick(clock.now());
    await settle();
    expect(gets()).toBe(2);
    await session.changed(change({ fleet: { fleet_rev: 13, at: AT } }));
    await settle();
    expect(gets()).toBe(3);
    session.connectionChanged("backoff", CONNECTION);
    session.connectionChanged("live", CONNECTION);
    await settle();
    expect(gets()).toBe(4);
    // No detail is read for it and no rows are asked for: the view names no session.
    expect(b.f.requests.filter((request) => request.method === "GET" && request.path.startsWith("/v1/sessions")).map((request) => request.path)).toEqual([]);
    // One screen closes: the pane is still open, and still a view.
    session.closePane(IDS.ares);
    expect(fleet.showing).toBe(true);
    // The last one closes: the view goes, and a tick reads nothing, nor does a frame or a reconnection.
    session.closePane(IDS.ares);
    expect([fleet.showing, fleet.isShown(THE_FLEET)]).toEqual([false, false]);
    await clock.advance(31_000);
    session.tick(clock.now());
    await session.changed(change({ fleet: { fleet_rev: 14, at: AT } }));
    session.connectionChanged("backoff", CONNECTION);
    session.connectionChanged("live", CONNECTION);
    await settle();
    expect(gets()).toBe(4);
    session.closePane(IDS.ares);                                                 // a close too many takes no other view's place
    expect(fleet.showing).toBe(false);

    // Beside the Fleet's own view and another pane's, each is counted for itself.
    void fleet.show(THE_FLEET);
    session.openPane(IDS.ares, null);
    session.openPane(IDS.andoria, null);
    await settle();
    session.closePane(IDS.ares);
    session.closePane(IDS.andoria);
    expect(fleet.showing).toBe(true);                                             // the Fleet's own view stands
    fleet.hide(THE_FLEET);
    expect(fleet.showing).toBe(false);

    // The pairing's end takes the view of each pane it closes, and a pane opened afterwards is none.
    session.openPane(IDS.ares, null);
    session.openPane(IDS.andoria, null);
    void fleet.show(THE_FLEET);
    void session.close();
    expect(fleet.showing).toBe(true);                                             // the Fleet's own, which its screen takes back itself
    fleet.hide(THE_FLEET);
    expect(fleet.showing).toBe(false);
    session.openPane(IDS.clio, null);
    expect(fleet.showing).toBe(false);
  });

  // The ledger's own case (P2): on a phone the pane stands alone, with no
  // fleet screen drawn. The page is hidden, which purges the fleet, and
  // shown again: the snapshot is read again for the pane's sake, so Copy has
  // its command again.
  it("aPanesHostIsLearnedAgainAfterAPurge", async () => {
    const b = await following(), { session } = b, fleet = session.fleet, gets = fleetReads(b);
    scriptFleet(b.f);
    const pane = session.openPane(IDS.andoria, null);
    await settle();
    const command = "ssh -t andoria-08 agent-deck session attach " + IDS.andoria;
    expect([pane.attach(), gets()]).toEqual([command, 1]);
    session.setVisible(false);
    await settle();
    expect([pane.attach(), fleet.isEmpty, gets()]).toEqual([null, true, 1]);     // purged, and nothing is read while hidden
    session.setVisible(true);
    await settle();
    expect([pane.attach(), gets()]).toEqual([command, 2]);
    // Ten idle minutes in front purge nothing (J208): Copy keeps its command.
    session.tick(T0 + TEN_MINUTES_MS);
    expect([pane.attach(), fleet.isEmpty]).toEqual([command, false]);
  });

  // m1 of the review: a first read that did not land is asked again, by the
  // fleet's own pace, since the pane is a view: at the tick 30 s on, and when
  // hera is heard again. Nothing asks sooner.
  it("aFirstFleetReadThatDidNotLandIsAskedAgain", async () => {
    const b = await following(), { session, clock } = b, gets = fleetReads(b);
    b.f.on("GET", FLEET, { fail: true });
    const pane = session.openPane(IDS.andoria, null);
    await settle();
    expect([pane.attach(), gets()]).toEqual([null, 1]);                           // lost
    for (let second = 1; second <= 29; second += 1) {
      await clock.advance(1_000);
      session.tick(clock.now());
    }
    await settle();
    expect(gets()).toBe(1);
    b.f.on("GET", FLEET, { status: 429, json: { error: { code: "rate_limited", reason: "Too many requests: wait 2 s.", args: { n: 2 }, retry_after_s: 2 } } });
    await clock.advance(1_000);
    session.tick(clock.now());
    await settle();
    expect([pane.attach(), gets()]).toEqual([null, 2]);                           // asked again at the tick 30 s on, and refused
    scriptFleet(b.f);
    session.connectionChanged("backoff", CONNECTION);
    session.connectionChanged("live", CONNECTION);
    await settle();
    expect([pane.attach(), gets()]).toEqual(["ssh -t andoria-08 agent-deck session attach " + IDS.andoria, 3]);   // and at the reconnection
  });

  // m22 of the review: a pane opened from a personal item is titled
  // `Positron item` from its first frame (E30), and by the fleet once the
  // snapshot has landed, which the pane's own opening asks for though the
  // host is known of the item.
  it("aPaneOverAPersonalItemIsTitledByTheFleetOnceItIsRead", async () => {
    const b = await following(), { session } = b;
    scriptFleet(b.f);
    const slow = gate(b.f, "GET", FLEET, { status: 200, json: fleetBody("fleet-full") });
    const pane = session.openPane(IDS.ares, POLL);
    await settle();
    expect([pane.attach(), positronTitled(false, { type: "pane", sessionId: IDS.ares }, session.fleet)]).toEqual(["agent-deck session attach " + IDS.ares, true]);
    slow.open();
    await until(() => session.fleet.state.get().snapshot !== null);
    expect(positronTitled(false, { type: "pane", sessionId: IDS.ares }, session.fleet)).toBe(false);
    // A Positron session's pane stays so, the snapshot read or not.
    session.openPane(IDS.positron, null);
    await settle();
    expect(positronTitled(false, { type: "pane", sessionId: IDS.positron }, session.fleet)).toBe(true);
    // After a purge the title is `Positron item` again until the read the return to the front makes.
    session.setVisible(false);
    expect(positronTitled(false, { type: "pane", sessionId: IDS.ares }, session.fleet)).toBe(true);
    session.setVisible(true);
    await settle();
    expect(positronTitled(false, { type: "pane", sessionId: IDS.ares }, session.fleet)).toBe(false);
  });

  // X6 of the fix wave (m2): the session hands each pane's screen model
  // whether the page may show text, so that core no longer rests on the
  // component's own `onTop && shows`. A view told that it is shown while the
  // page is hidden asks hera for nothing and holds no lock. A page on screen
  // that stood ten minutes without input is no such page (J208): its pane
  // keeps its text and its lock, and goes on reading.
  it("aPaneOfAHiddenPageReadsNothingWhateverItsScreenSaysAndTenIdleMinutesTakeNothingFromIt", async () => {
    const b = await shown(), { session, clock, locks } = b;
    servesPane(b, IDS.ares, "$ make check");
    const pane = session.openPane(IDS.ares, null);
    session.setVisible(false);
    pane.setShown(true);
    await clock.advance(PANE_HANDOVER_MS + PANE_EVERY_MS);
    expect([pane.view.get().turn, paneReads(b, IDS.ares), locks.held(LOCK_PANE)]).toEqual(["away", 0, NO_LOCK]);
    // In front again, and told so: it reads.
    session.setVisible(true);
    pane.setShown(true);
    await clock.advance(PANE_HANDOVER_MS);
    expect([pane.view.get().drawn?.text, paneReads(b, IDS.ares), locks.held(LOCK_PANE)]).toEqual(["$ make check", 1, ONE_HOLDER]);
    // Ten minutes without input, in front: the text and the lock stand, and the pane reads on.
    await clock.advance(TEN_MINUTES_MS);
    session.tick(clock.now());
    expect([session.holdsText, pane.view.get().drawn?.text, locks.held(LOCK_PANE)]).toEqual([true, "$ make check", ONE_HOLDER]);
    const read = paneReads(b, IDS.ares);
    await clock.advance(PANE_HANDOVER_MS + PANE_EVERY_MS);
    expect([pane.view.get().drawn?.text, paneReads(b, IDS.ares) > read, locks.held(LOCK_PANE)]).toEqual(["$ make check", true, ONE_HOLDER]);
  });

  // W7's Task 26 (W4's parked two-window case of the pane): the session tells
  // its tab's lease of each read of a pane as it is asked, and the lease
  // tells the other windows when it was made, a time and nothing of the
  // session. A second window of the same browser, which never held the lock,
  // then waits what is left of hera's gap since that read before its own
  // first one, where it read at once and met hera's 429.
  it("aPanesReadIsToldToTheOtherWindowsWhichWaitOutHerasGapSinceIt", async () => {
    const b = await shown(), { session, clock, locks, channel } = b, heard: JsonValue[] = [];
    channel.port().subscribe((message) => heard.push(message));
    const told = (): JsonValue[] => heard.filter((message) => typeof message === "object" && message !== null && !Array.isArray(message) && message["t"] === "pane-read");
    servesPane(b, IDS.ares, "$ make check");
    const other = await shown({ clock, locks, channel });                         // a second window, loaded now
    servesPane(other, IDS.ares, "$ make check");
    const pane = session.openPane(IDS.ares, null);
    pane.setShown(true);
    await clock.advance(PANE_HANDOVER_MS);                                        // its first read, the hand-over after its lease was made
    const first = clock.now();
    await clock.advance(PANE_EVERY_MS);
    expect([paneReads(b, IDS.ares), told()]).toEqual([2, [{ t: "pane-read", at: first }, { t: "pane-read", at: first + PANE_EVERY_MS }]]);
    expect(JSON.stringify(told())).not.toContain(IDS.ares);
    // The first window leaves the pane 300 ms after its last read, and the second opens it 200 ms later.
    await clock.advance(300);
    session.closePane(IDS.ares); await settle();
    expect(locks.held(LOCK_PANE)).toEqual(NO_LOCK);
    await clock.advance(200);
    const there = other.session.openPane(IDS.ares, null);
    there.setShown(true); await settle();
    expect([there.view.get().turn, paneReads(other, IDS.ares), locks.held(LOCK_PANE)]).toEqual(["reading", 0, ONE_HOLDER]);
    await clock.advance(PANE_HANDOVER_MS - 500 - 1);
    expect(paneReads(other, IDS.ares)).toBe(0);                                   // nothing within hera's gap of the first window's read
    await clock.advance(1);
    expect([paneReads(other, IDS.ares), there.view.get().drawn?.text, told().at(-1)]).toEqual([1, "$ make check", { t: "pane-read", at: first + PANE_EVERY_MS + PANE_HANDOVER_MS }]);
    other.session.closePane(IDS.ares); await settle();
    expect(locks.held(LOCK_PANE)).toEqual(NO_LOCK);
  });

  // X6 of the fix wave (m23): a fault of a detail's panels goes the session's
  // own way, which the page reports by the error's name alone (faultReport)
  // and shows as the `internal` fault; nothing under src writes an error's
  // message, which may hold what hera sent, to the console.
  it("aPanelsFaultGoesTheSessionsWay", async () => {
    const b = await bench(), thrown = new Error("POSITRON TEXT in a message");
    b.session.fault(thrown);
    b.session.fault("no error at all");
    expect(b.faults).toEqual([thrown, "no error at all"]);
    // Once the pairing has ended it is handed on all the same: the page's report is the one place that says it.
    await b.session.close();
    b.session.fault(thrown);
    expect(b.faults).toEqual([thrown, "no error at all", thrown]);
  });

  it("aPurgeTakesAnOpenPanesTextAndAClosedSessionGivesAClosedPane", async () => {
    const b = await shown(), { session, clock, locks } = b;
    servesPane(b, IDS.positron, "POSITRON TEXT");
    const pane = session.openPane(IDS.positron, null);
    pane.setShown(true);
    // The first read of a page just loaded waits out hera's gap (P1).
    await clock.advance(PANE_HANDOVER_MS);
    expect([pane.view.get().drawn?.text, locks.held(LOCK_PANE)]).toEqual(["POSITRON TEXT", ONE_HOLDER]);
    // The page is hidden: the text goes with the purge, whether or not a screen follows `purges`.
    session.setVisible(false);
    expect([pane.view.get().turn, pane.view.get().drawn]).toEqual(["away", null]);
    await clock.advance(PANE_EVERY_MS);
    expect([paneReads(b, IDS.positron), locks.held(LOCK_PANE)]).toEqual([1, NO_LOCK]);
    // Shown again by its screen, it reads again.
    session.setVisible(true);
    pane.setShown(true);
    await settle();
    expect([pane.view.get().drawn?.text, paneReads(b, IDS.positron)]).toEqual(["POSITRON TEXT", 2]);
    void session.close();
    expect([pane.view.get().turn, pane.view.get().drawn]).toEqual(["away", null]);
    // A pane opened once the pairing has ended is closed: it reads nothing and holds no lock.
    const late = session.openPane(IDS.positron, null);
    expect(late).not.toBe(pane);
    late.setShown(true);
    await clock.advance(PANE_EVERY_MS);
    expect([late.view.get().turn, paneReads(b, IDS.positron), locks.held(LOCK_PANE)]).toEqual(["away", 2, NO_LOCK]);
  });
});

// X5 of the fix wave: the read for the path of a chat the Fleet opens, or of
// an item a detail's panel opens, is one of the session's whole reads (the
// main line's `One read of an item for every asker`), so the screen that
// then opens on the path is served by it; and a read hera refuses for its
// rate, after its one second try, says hera's own line, not the line of a
// device that is offline.
describe("the path of what the fleet's screens open (the fix wave of W4, X5)", () => {
  const CHAT = "chat:" + IDS.andoria, TAG = "0a0b0c0d0e0f0a0b";
  const wholeOf = (id: string): string => "/v1/items/" + id;
  const wholeReads = (b: Bench, id: string): number => sentTo(b.f, "GET", wholeOf(id)).length;
  // hera's refusal of a read past the device's 30 a minute, with the wait it asks.
  const limited = (waitS: number): JsonValue => ({ error: { code: "rate_limited", reason: "Too many requests: wait " + String(waitS) + " s.", args: { n: waitS },
    retry_after_s: waitS } });
  // A session with the Fleet shown, whose hera opens andoria's chat; what was pushed; and andoria's row as the keys' target.
  async function opening(): Promise<{ b: Bench; target: ChatTarget; pushed: [Route, JsonValue][]; push: (to: Route, state: JsonValue) => void }> {
    const b = await shown();
    b.f.on("POST", CHATS, { status: 200, json: { chat_id: CHAT, created: true } });
    const target = keyChat(b.session.fleet, { type: "session", id: IDS.andoria });
    if (target === null) throw new Error("the sample lists no such session");
    const pushed: [Route, JsonValue][] = [];
    return { b, target, pushed, push: (to, state) => void pushed.push([to, state]) };
  }

  it("theFleetsChatIsOpenedByOneReadThatServesTheChatsScreen", async () => {
    const { b, target, pushed, push } = await opening(), { session } = b;
    // A chat hera has just made: neither the session nor the cache holds it.
    const chat = item("c17-poll", { id: CHAT, tag: TAG });
    b.f.on("GET", wholeOf(CHAT), { status: 200, json: { item: chat } });
    expect([session.stored(CHAT), await b.cache.item(CHAT)]).toEqual([null, null]);
    await openFleetChat(session, target, () => "list", push);
    expect(pushed).toStrictEqual([[{ name: "item", tag: TAG }, { v: 1, item_id: CHAT }]]);
    expect([sentTo(b.f, "POST", CHATS).length, wholeReads(b, CHAT), session.line.get()]).toEqual([1, 1, null]);
    // The chat's screen then asks for its item whole: the read that gave the path serves it.
    const read = await session.whole(CHAT);
    expect([read.item?.id, read.item?.tag, read.live, wholeReads(b, CHAT)]).toEqual([CHAT, TAG, true, 1]);
    // And an item a detail's panel opens that the session holds asks hera for nothing.
    await session.changed(page(STREAM));
    await openPanelItem(session, POLL, () => "session:" + IDS.ares, push, null, () => undefined);
    expect([pushed.at(-1), wholeReads(b, POLL)]).toStrictEqual([[{ name: "item", tag: sample(POLL).tag }, { v: 1, item_id: POLL }], 0]);
  });

  it("aChatsPathRefusedForItsRateSaysHerasLine", async () => {
    const { b, target, pushed, push } = await opening(), { session, clock } = b;
    b.f.on("GET", wholeOf(CHAT), { status: 429, json: limited(2) });
    const out = openFleetChat(session, target, () => "list", push);
    await settle();
    expect([wholeReads(b, CHAT), session.line.get()]).toEqual([1, null]);            // refused once: asked once more after hera's wait
    await clock.advance(2_000);
    session.tick(clock.now());
    await out;
    expect([wholeReads(b, CHAT), session.line.get(), pushed]).toEqual([2, "Too many requests: wait 2 s.", []]);
    // A panel's item whose path cannot be had for the same reason says the same line.
    const other = "qna:e1e2e3e4e5e8";
    b.f.on("GET", wholeOf(other), { status: 429, json: limited(30) });
    session.line.set(null);
    await openPanelItem(session, other, () => "session:" + IDS.ares, push, null, () => undefined);
    expect([wholeReads(b, other), session.line.get(), pushed]).toEqual([1, "Too many requests: wait 30 s.", []]);
    // A read that got no answer is the line it always was.
    b.f.on("GET", wholeOf(CHAT), { fail: true });
    await openFleetChat(session, target, () => "list", push);
    expect([session.line.get(), pushed]).toEqual(["Offline: that item opens when hera answers.", []]);
  });
});
