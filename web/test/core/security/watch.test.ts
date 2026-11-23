// The device's three checks at every change of the sync engine (C2.4; the
// design's 5.5): the audit chain from the stored checkpoint, the answers
// recorded in this device's name against its journal, and the roster against
// what this browser acknowledged; what each writes, in one transaction, and
// the alarms that stand. A test in a block named for a Swift file is that
// file's test on the watch, which is handed a change where the Swift's engine
// is asked for a sync; the others are this client's own. Every test has a
// database of its own, and waits for the watch to be idle after each change.
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import * as L from "../../../src/core/lines";
import type { SyncChange } from "../../../src/core/net/sync";
import { chainBroken, chainPruned, newDevice } from "../../../src/core/security/alarms";
import type { DeviceAlarm } from "../../../src/core/security/alarms";
import { START } from "../../../src/core/security/audit";
import type { AuditCheckpoint } from "../../../src/core/security/audit";
import { Journal } from "../../../src/core/security/journal";
import { SecurityState } from "../../../src/core/security/state";
import type { StateWrite } from "../../../src/core/security/state";
import { SecurityWatch } from "../../../src/core/security/watch";
import { openDb, requested } from "../../../src/core/store/db";
import type { AuditSummary } from "../../../src/core/wire/sync";
import { formatWireTime, parseWireTime } from "../../../src/core/wire/time";
import { TestClock } from "../../support/clock";
import { T0 } from "../../support/keys";
import { A1, auditPage, chain, dev } from "../../support/security";

const LA = "America/Los_Angeles";
const DAY = 86_400_000;
const OWN = "7c1e2b9a40d3";
// An id this device signed under, and one it did not.
const SIGNED = "aaaaaaaa-0000-4000-8000-000000000001";
const STRANGE = "bbbbbbbb-0000-4000-8000-000000000002";
// hera's `server_time` on a page, and the moment it names.
const SERVED = "2026-11-07T22:20:05.000Z";
const SERVED_MS = parseWireTime(SERVED)!;

let factory: IDBFactory;
let db: IDBDatabase;
let state: SecurityState;
let journal: Journal;
let clock: TestClock;
// What the watch handed to `onFault`: since the mid-stream ruling M3, what a
// check, an acknowledgement or the start threw or rejected with, the store
// having refused it, and what a listener of the watch's cell threw.
let faults: unknown[];
let watch: SecurityWatch;

// A watch of this device over `over`, a connection to the browser's one
// database: a tab's. Its state is `kept` where one is given.
function watchOver(over: IDBDatabase, kept: SecurityState = new SecurityState(over)): SecurityWatch {
  return new SecurityWatch({ state: kept, journal: new Journal(over), deviceId: OWN, now: clock.now, timeZone: LA,
    onFault: (error) => { faults.push(error); } });
}

// A state whose store refuses every write of a check while `refusing` is
// set, as a full disk does, and reads as ever.
class RefusingState extends SecurityState {
  refusing: Error | null = null;
  // What an acknowledgement is refused with, while set.
  refusingAcknowledgement: Error | null = null;
  // Called as a write is refused, before the refusal is thrown.
  whenRefusing: () => void = () => undefined;

  override async commit(write: StateWrite): Promise<DeviceAlarm[]> {
    if (this.refusing !== null) {
      this.whenRefusing();
      throw this.refusing;
    }
    return super.commit(write);
  }

  override async acknowledge(id: string, at: string): Promise<boolean> {
    if (this.refusingAcknowledgement !== null) throw this.refusingAcknowledgement;
    return super.acknowledge(id, at);
  }
}

// Where a tab's check is held while another tab's goes by: before its read
// of the floor, or before or after its read of the checkpoint.
type HeldAt = "beforeFloor" | "beforeCheckpoint" | "afterCheckpoint";

// A tab's state one of whose next reads waits: a check that read the store
// before another tab's commit and goes on after it (7.8). `hold` names the
// read; `reached` resolves once the check stands there, and `release` lets
// it go on. One hold is one wait, and a read that fails once is one failure.
class HeldState extends SecurityState {
  release: () => void = () => undefined;
  // What the next read of the checkpoint rejects with, once, while set.
  failingCheckpoint: Error | null = null;
  #at: HeldAt | null = null;
  #gate: Promise<void> = Promise.resolve();
  #reached: () => void = () => undefined;

  hold(at: HeldAt): Promise<void> {
    this.#at = at;
    this.#gate = new Promise((resolve) => { this.release = resolve; });
    return new Promise((resolve) => { this.#reached = resolve; });
  }

  async #wait(at: HeldAt): Promise<void> {
    if (this.#at !== at) return;
    this.#at = null;
    this.#reached();
    await this.#gate;
  }

  override async floor(): Promise<number | null> {
    await this.#wait("beforeFloor");
    return super.floor();
  }

  override async checkpoint(): Promise<AuditCheckpoint> {
    const failing = this.failingCheckpoint;
    this.failingCheckpoint = null;
    if (failing !== null) throw failing;
    await this.#wait("beforeCheckpoint");
    const read = await super.checkpoint();
    await this.#wait("afterCheckpoint");
    return read;
  }
}

beforeEach(async () => {
  factory = new IDBFactory();
  db = await openDb(factory);
  state = new SecurityState(db);
  journal = new Journal(db);
  clock = new TestClock();
  faults = [];
  watch = watchOver(db);
  await watch.start();
});

// A change of the engine that carries `p` and nothing else.
function change(p: Partial<SyncChange>): SyncChange {
  return { items: [], snapshots: [], unread: [], messages: [], holds: [], counts: null, health: null, roster: null, fleet: null, audit: null, serverTime: null,
    resynced: false, revoked: false, ...p };
}

// Hands the watch `p` as a change, and waits until it has been checked.
async function take(p: Partial<SyncChange>, by: SecurityWatch = watch): Promise<void> {
  by.took(change(p));
  await by.idle();
}

// As the engine does it: asks the watch where the audit stands, and then
// hands it `p`, the page hera served for that seq, and waits for its check.
async function sync(p: Partial<SyncChange>, by: SecurityWatch = watch): Promise<void> {
  await by.auditAfter();
  await take(p, by);
}

// The seq the watch gives the engine to ask its next page from, once every change taken has been checked.
async function seqOf(of: SecurityWatch = watch): Promise<number> {
  return (await of.auditAfter()).seq;
}

// The standing alarms as the cell holds them: each one's id and its line.
function standing(of: SecurityWatch = watch): [string, string][] {
  return of.alarms.get().map((alarm) => [alarm.id, alarm.text]);
}

// Every key the store `audit` keeps, in the keys' order.
function auditKeys(): Promise<IDBValidKey[]> {
  return requested(db.transaction("audit").objectStore("audit").getAllKeys());
}

// The id of the answer John gave from this browser that record `seq` of a grown audit is.
function idOf(seq: number): string {
  return "aaaaaaaa-0000-4000-8000-" + String(seq).padStart(12, "0");
}

// What the store `audit` keeps as the rewound head.
function rewoundHead(): Promise<unknown> {
  return requested(db.transaction("audit").objectStore("audit").get("rewound_head"));
}

// The ids of the alarms that stand in the watch's cell, in its order.
function ids(of: SecurityWatch = watch): string[] {
  return of.alarms.get().map((alarm) => alarm.id);
}

// The alarms of a stranger's answer that the store keeps as standing.
async function strangersKept(): Promise<string[]> {
  return (await state.standing()).filter((alarm) => alarm.kind === "strangerAnswer").map((alarm) => alarm.id);
}

// One restore of hera's that two windows find under two checkpoints (the
// residual round's probe PD). Records 1 to 400 are answers John gave from
// this browser, verified, and 40 days on the journal has let go of their
// rows. Both windows then ask from 400; hera serves the second its page of
// records 401 to 410 and is restored to record 300. The first window finds
// the restore under the checkpoint 400; the second's page, checked after
// that, moves the checkpoint to 410; and the next sync finds the same
// restore under 410. It gives the first window's watch, with both alarms
// standing and the one head kept, and the records.
async function restoredUnderTwoCheckpoints(): Promise<{ a: SecurityWatch; grown: AuditSummary[] }> {
  const a = watchOver(await openDb(factory));
  const b = watchOver(await openDb(factory));
  await a.start();
  await b.start();
  await sync({ audit: auditPage([]), roster: [dev(OWN)], serverTime: formatWireTime(clock.now()) }, a);
  const grown = (await chain(1, 410)).map((r) => (r.seq <= 400 ? { ...r, device_id: OWN, answer_id: idOf(r.seq) } : r));
  for (const record of grown.slice(0, 400)) await journal.record(idOf(record.seq), "answer", clock.now());
  await sync({ audit: auditPage(grown.slice(0, 400)), serverTime: formatWireTime(clock.now()) }, a);
  await clock.advance(40 * DAY);
  await sync({ audit: auditPage([], { head: 400 }), serverTime: formatWireTime(clock.now()) }, a);
  expect(await journal.holding(grown.slice(0, 400).map((r) => idOf(r.seq)))).toEqual(new Set());
  expect([await seqOf(a), await seqOf(b)]).toEqual([400, 400]);
  await take({ audit: auditPage([], { head: 300 }), serverTime: formatWireTime(clock.now()) }, a);
  expect([ids(a), await rewoundHead()]).toEqual([["rewind:400"], 300]);
  // The second window's page, which hera served before its restore.
  await take({ audit: auditPage(grown.slice(400)), serverTime: formatWireTime(clock.now()) }, b);
  expect((await state.checkpoint()).seq).toBe(410);
  // The next sync asks from 410: the same restore, under another checkpoint, is a second alarm. The store keeps one head, the lower.
  await sync({ audit: auditPage([], { head: 300 }), serverTime: formatWireTime(clock.now()) }, a);
  expect([ids(a), await rewoundHead(), await state.floor(), faults]).toEqual([["rewind:400", "rewind:410"], 300, 0, []]);
  return { a, grown };
}

// The records `from` to `to` of the audit as answers John gave from this
// browser, each with its row in the journal, written now. Their ids are
// `idOf` of the seq and `offset`, so that a record written anew after a
// restore has another id than the one the restore took.
async function ownAnswers(from: number, to: number, offset: number): Promise<AuditSummary[]> {
  const records = (await chain(from, to)).map((r) => ({ ...r, device_id: OWN, answer_id: idOf(offset + r.seq) }));
  for (const record of records) await journal.record(idOf(offset + record.seq), "answer", clock.now());
  return records;
}

describe("SyncEngineContractTests.swift", () => {
  it("aBreakRaisesItsAlarmOnceAndKeepsTheCheckpoint", async () => {
    const records = await chain(1, 3); records[1] = { ...records[1]!, hash: "ab".repeat(32) };
    watch.took(change({ audit: auditPage(records) })); await watch.idle();
    expect(watch.alarms.get().map((a) => [a.id, a.text])).toEqual([["chain:2", "The audit chain broke at record 2."]]);
    expect(await seqOf()).toBe(0);
    watch.took(change({ audit: auditPage(records) })); await watch.idle();
    expect(watch.alarms.get()).toHaveLength(1);
    // The Swift's last line: no checkpoint is kept, and no time of a verified audit.
    expect([await state.checkpoint(), await state.verifiedAtMs()]).toEqual([START, null]);
    // Nor a rewound head (the fix wave's X2, the residual round's E3): a break
    // is no audit that ends before the checkpoint, by its verdict's type, and
    // a head kept from one would hold a later rewind's floor down.
    expect(await auditKeys()).toEqual(["alarm:chain:2", "floor"]);
  });

  // The half that survives (the port ledger): the time of the verified audit
  // is written only by a page whose check reached the audit's head. The
  // Swift's 429 between its two pages is the engine's.
  it("lastSyncAtWaitsForTheAuditToBeVerifiedToItsHead", async () => {
    await take({ audit: auditPage(await chain(1, 1), { head: 2, more: true }), serverTime: "2026-11-07T22:19:05.000Z" });
    expect([await state.checkpoint(), await state.verifiedAtMs()]).toEqual([{ seq: 1, hash: (await chain(1, 1))[0]!.hash }, null]);
    // The next page is asked from record 1.
    expect(await seqOf()).toBe(1);
    // A page that reached the audit's head without the events' head carries no `server_time`, and writes none.
    await take({ audit: auditPage(await chain(2, 2)) });
    expect([(await state.checkpoint()).seq, await state.verifiedAtMs()]).toEqual([2, null]);
    await take({ audit: auditPage([], { head: 2 }), serverTime: SERVED });
    expect([(await state.checkpoint()).seq, await state.verifiedAtMs()]).toEqual([2, SERVED_MS]);
    expect(standing()).toEqual([]);
  });

  // The watch's half, with the Swift's values: the check of the page came to
  // no checkpoint, which the watch tells the engine as `verified` false. The
  // engine, which asks after a page whose audit has more, then ends the sync
  // as it did and opens the stream, without asking for more (its half is
  // sync.test.ts's; the whole, on the app, is
  // aBrokenChainWithMoreIsLiveUnderItsStandingAlarm of inboxApp.test.ts).
  it("aBreakWhileTheAuditHasMoreEndsTheSync", async () => {
    // Before any page was checked, nothing says the chain broke.
    expect(await watch.auditAfter()).toEqual({ seq: 0, verified: true });
    const wrong = [{ ...(await chain(1, 1))[0]!, hash: A1.h2 }];
    await take({ audit: auditPage(wrong, { head: 2, more: true }), serverTime: SERVED });
    expect(standing().map(([id]) => id)).toEqual(["chain:1"]);
    expect([await watch.auditAfter(), await state.verifiedAtMs()]).toEqual([{ seq: 0, verified: false }, null]);
    // The same break found again raises nothing new, and is told the same way.
    await take({ audit: auditPage(wrong, { head: 2, more: true }), serverTime: SERVED });
    expect([standing().map(([id]) => id), await watch.auditAfter()]).toEqual([["chain:1"], { seq: 0, verified: false }]);
    // A change that carries no audit page says nothing of the chain, and a page whose records link on is verified again.
    await take({ roster: [dev(OWN)] });
    expect(await watch.auditAfter()).toEqual({ seq: 0, verified: false });
    await take({ audit: auditPage(await chain(1, 1), { head: 2, more: true }) });
    expect(await watch.auditAfter()).toEqual({ seq: 1, verified: true });
  });

  it("anAuditThatEndsBeforeTheCheckpointRaisesItsAlarmAndMovesNothing", async () => {
    const kept = { seq: 905, hash: A1.h2 };
    await state.commit({ checkpoint: kept, raise: [] });
    await take({ audit: auditPage([], { head: 3 }), serverTime: SERVED });
    // The rewind's id is its own here, where the Swift's is `chain:905` (the port ledger).
    expect(standing()).toEqual([["rewind:905", "The audit ends before this device's checkpoint at record 905."]]);
    expect(L.auditEndsBeforeCheckpoint(905)).toBe("The audit ends before this device's checkpoint at record 905.");
    expect(watch.alarms.get()[0]!.kind).toBe("chainRewound");
    expect([await state.checkpoint(), await state.verifiedAtMs()]).toEqual([kept, null]);
  });

  it("aCheckpointThePruneOvertookRaisesItsAlarmAndMovesToTheBase", async () => {
    await state.commit({ checkpoint: { seq: 1, hash: A1.h1 }, raise: [] });
    await take({ audit: auditPage([], { head: 2, base: { seq: 2, hash: A1.h2 } }), serverTime: SERVED });
    expect(standing()).toEqual([["chain:1", L.auditPrunedPastCheckpoint(1)]]);
    expect(await state.checkpoint()).toEqual({ seq: 2, hash: A1.h2 });
    // The Swift's `lastSyncAt`: the check from the base reached the audit's head.
    expect(await state.verifiedAtMs()).toBe(SERVED_MS);
  });

  // The Swift's device has no floor: its first page is held to the journal.
  // Here a floor of 0 is kept first, as a first page before any record leaves it.
  it("strangersAreNamedByTheIdTheJournalLacks", async () => {
    const sent = "aaaaaaaa-0000-4000-8000-000000000001", forged = "bbbbbbbb-0000-4000-8000-000000000002";
    await take({ audit: auditPage([]) });
    expect(await state.floor()).toBe(0);
    await journal.record(sent, "answer", 0);
    const [first, second] = await chain(1, 2);
    const records = [{ ...first!, device_id: OWN, answer_id: sent, message_id: forged },
      { ...second!, device_id: "0123456789ab", answer_id: "cccccccc-0000-4000-8000-000000000003" }];
    await take({ audit: auditPage(records) });
    expect(standing().map(([id]) => id)).toEqual(["stranger:" + forged]);
  });

  // The plan's case for theFirstSyncSeedsTheKnownDevicesAndLaterOnesAlarm: the
  // first roster is the seed, and of the Swift's second roster only the device
  // that reads active and was in no seed raises an alarm. The seed is the
  // devices that read active on it (the fix wave's X4), where the Swift's is
  // every id of the roster: a revoked device on the first roster is not
  // seeded, and raises nothing while it reads revoked.
  it("theFirstRosterSeedsAndRaisesNothing", async () => {
    watch.took(change({ roster: [dev("aaaaaaaaaaaa"), dev("cccccccccccc"), dev(OWN), dev("999999999999", { name: "Old Mac", state: "revoked" })] })); await watch.idle();
    expect(watch.alarms.get()).toEqual([]);
    expect([...(await state.acknowledged())!].sort()).toEqual(["aaaaaaaaaaaa", "cccccccccccc", OWN].sort());
    await take({ roster: [dev(OWN), dev("aaaaaaaaaaaa"), dev("cccccccccccc"), dev("dddddddddddd", { name: "Mallory's iPad" }),
      dev("eeeeeeeeeeee", { name: "Old iPad", state: "revoked" }), dev("ffffffffffff", { name: "New", state: "pending" }),
      dev("999999999999", { name: "Old Mac", state: "revoked" })] });
    expect(standing()).toEqual([["device:dddddddddddd", "New device paired: Mallory's iPad (web), 14:02"]]);
    expect([...(await state.acknowledged())!].sort()).toEqual(["aaaaaaaaaaaa", "cccccccccccc", OWN].sort());
  });

  it("anEmptyFirstRosterIsStillTheSeed", async () => {
    await take({ roster: [] });
    expect([await state.acknowledged(), standing()]).toEqual([new Set(), []]);
    await take({ roster: [dev("dddddddddddd", { name: "Mallory's iPad" })] });
    expect(standing().map(([id]) => id)).toEqual(["device:dddddddddddd"]);
  });
});

describe("SyncEngineTests.swift", () => {
  // The plan's case for strangerAnswersRaiseTheirAlarm (Review Focus 3).
  it("anAnswerInThisDevicesNameThatItDidNotSignRaisesItsAlarm", async () => {
    watch.took(change({ audit: auditPage(await chain(1, 2)), roster: [dev(OWN, { name: "Phone Safari" })] })); await watch.idle();     // the floor is 2
    const next = (await chain(3, 4)).map((r) => ({ ...r, device_id: OWN }));
    next[0] = { ...next[0]!, answer_id: SIGNED }; next[1] = { ...next[1]!, answer_id: STRANGE };
    await journal.record(SIGNED, "answer", T0);
    watch.took(change({ audit: auditPage(next) })); await watch.idle();
    expect(watch.alarms.get().map((a) => [a.id, a.text])).toEqual([["stranger:" + STRANGE, "An answer was recorded in your Phone Safari's name that it did not send"]]);
    expect(await state.floor()).toBe(2);
  });
});

describe("AuditPrunedVerdictTests.swift", () => {
  const checkpoint = { seq: 10, hash: "a".repeat(64) };
  // The last record the prune removed: the audit goes on from record 501.
  const base = { seq: 500, hash: "b".repeat(64) };

  it("aPrunePastTheCheckpointRaisesItsAlarmAndStoresTheCheckpointOfTheBase", async () => {
    await state.commit({ checkpoint, raise: [] });
    expect(await seqOf()).toBe(10);
    await take({ audit: auditPage([], { head: 500, base }), serverTime: SERVED });
    const pruned = chainPruned(10, formatWireTime(clock.now()));
    expect(watch.alarms.get()).toEqual([pruned]);
    expect([pruned.id, pruned.text]).toEqual(["chain:10", L.auditPrunedPastCheckpoint(10)]);
    expect(await state.checkpoint()).toEqual({ seq: 500, hash: base.hash });
    // The check from the base reached the audit's head, so the journal's floor moves to the page's time.
    expect(await state.verifiedAtMs()).toBe(SERVED_MS);
  });

  it("aBreakAfterThePruneRaisesBothAlarmsAndKeepsTheOldCheckpoint", async () => {
    await state.commit({ checkpoint, raise: [] });
    // Record 501 does not link to the base's hash.
    await take({ audit: auditPage(await chain(501, 501), { head: 501, base }), serverTime: SERVED });
    const at = formatWireTime(clock.now());
    expect(watch.alarms.get()).toEqual([chainPruned(10, at), chainBroken(501, at)]);
    expect([await state.checkpoint(), await state.verifiedAtMs()]).toEqual([checkpoint, null]);
  });
});

describe("JournalFloorTests.swift", () => {
  it("aSyncThatVerifiesTheAuditToItsHeadSetsTheFloorThePruneKeeps", async () => {
    // The device's clock runs 45 s ahead of hera's, so its own times are not hera's.
    clock = new TestClock(SERVED_MS + 45_000);
    watch = watchOver(db);
    await watch.start();
    // The first page verified the audit to record 1 of 2: no time of a verified audit yet.
    await take({ audit: auditPage(await chain(1, 1), { head: 2, more: true }), serverTime: formatWireTime(SERVED_MS - 60_000) });
    expect(await state.verifiedAtMs()).toBeNull();
    await take({ audit: auditPage(await chain(2, 2)), serverTime: SERVED });
    expect(await state.verifiedAtMs()).toBe(SERVED_MS);
    // A row 31 days old goes only when it was signed more than 600 s before the floor's audit.
    await journal.record("signed 300 s before", "answer", SERVED_MS - 300_000);
    await journal.record("signed 900 s before", "answer", SERVED_MS - 900_000);
    await journal.prune(SERVED_MS + 31 * DAY, await state.verifiedAtMs());
    expect([await journal.contains("signed 300 s before"), await journal.contains("signed 900 s before")]).toEqual([true, false]);
  });
});

describe("the watch's own (the design's 5.5 and 7.8)", () => {
  it("anAnswerAnotherTabSignedRaisesNone", async () => {
    await take({ audit: auditPage(await chain(1, 2)) });
    // Another tab of the browser signs the answer: its journal is the one database's (7.8).
    const other = await openDb(factory);
    await new Journal(other).record(SIGNED, "answer", T0);
    await take({ audit: auditPage((await chain(3, 3)).map((r) => ({ ...r, device_id: OWN, answer_id: SIGNED }))) });
    expect([standing(), await seqOf()]).toEqual([[], 3]);
  });

  it("answersFromBeforeTheJournalExistedRaiseNothing", async () => {
    const records = (await chain(1, 3)).map((r) => ({ ...r, device_id: OWN, answer_id: STRANGE }));
    await take({ audit: auditPage(records, { head: 5, more: true }) });
    expect([standing(), await state.floor(), await seqOf()]).toEqual([[], 5, 3]);
    // Nor does the rest of what the audit held then, on a later page; a record above the floor does.
    const later = (await chain(4, 6)).map((r) => ({ ...r, device_id: OWN, message_id: "cccccccc-0000-4000-8000-00000000000" + String(r.seq) }));
    await take({ audit: auditPage(later) });
    expect([standing().map(([id]) => id), await state.floor()]).toEqual([["stranger:cccccccc-0000-4000-8000-000000000006"], 5]);
  });

  it("theStrangersNameIsThisBrowserBeforeAnyRosterNamesTheDevice", async () => {
    await take({ audit: auditPage([]) });
    await take({ audit: auditPage((await chain(1, 1)).map((r) => ({ ...r, device_id: OWN, answer_id: STRANGE }))), roster: [dev("aaaaaaaaaaaa")] });
    expect(standing()).toEqual([["stranger:" + STRANGE, "An answer was recorded in your this browser's name that it did not send"]]);
  });

  it("aDevicePairedElsewhereRaisesOneAlarmOnThisBrowser", async () => {   // Review Focus 5
    watch.took(change({ roster: [dev(OWN)] })); await watch.idle();
    const roster = [dev(OWN), dev("dddddddddddd", { name: "Mac Chrome" })];
    watch.took(change({ roster })); watch.took(change({ roster })); await watch.idle();
    expect(watch.alarms.get().map((a) => [a.id, a.text])).toEqual([["device:dddddddddddd", "New device paired: Mac Chrome (web), 14:02"]]);
    await watch.acknowledge("device:dddddddddddd");
    watch.took(change({ roster })); await watch.idle();
    expect(watch.alarms.get()).toEqual([]);
  });

  // The fix wave's X4 (the design's 5.5: any device that becomes active and
  // that this browser has not acknowledged). A pairing that was waiting at
  // hera's terminal while this browser read its first roster, as when John
  // pairs two browsers back to back, or one he did not start, was never
  // shown here: so it is no part of the seed, and raises its alarm when the
  // terminal confirms it. A state this build does not know is not seeded
  // either.
  it("aDevicePendingAtTheSeedRaisesItsAlarmWhenItTurnsActive", async () => {
    await take({ roster: [dev(OWN), dev("bbbbbbbbbbbb", { state: "pending", awaiting: ["terminal"] }), dev("cccccccccccc", { state: "suspended" })] });
    expect([standing(), await state.acknowledged()]).toEqual([[], new Set([OWN])]);
    // Still pending at the next roster: nothing yet.
    await take({ roster: [dev(OWN), dev("bbbbbbbbbbbb", { state: "pending", awaiting: ["terminal"] })] });
    expect(standing()).toEqual([]);
    await take({ roster: [dev(OWN), dev("bbbbbbbbbbbb")] });
    expect(watch.alarms.get()).toEqual([newDevice(dev("bbbbbbbbbbbb"), formatWireTime(T0), T0, LA)]);
    expect(standing().map(([id]) => id)).toEqual(["device:bbbbbbbbbbbb"]);
  });

  it("aDeviceSeenPendingAfterTheSeedRaisesItsAlarmWhenItTurnsActive", async () => {
    await take({ roster: [dev(OWN)] });
    await take({ roster: [dev(OWN), dev("bbbbbbbbbbbb", { state: "pending" })] });
    expect(standing()).toEqual([]);
    await take({ roster: [dev(OWN), dev("bbbbbbbbbbbb")] });
    expect(watch.alarms.get()).toEqual([newDevice(dev("bbbbbbbbbbbb"), formatWireTime(T0), T0, LA)]);
  });

  // The other half of the engine's rule, anAuditWithMoreThatDoesNotMoveStallsTheSync
  // of sync.test.ts: a page with no record past the checkpoint breaks nothing,
  // so its check comes to the checkpoint it began from, `verified` and not moved.
  it("aPageWithNoRecordIsVerifiedWhereItStood", async () => {
    await take({ audit: auditPage([], { head: 2, more: true }) });
    expect([standing(), await watch.auditAfter()]).toEqual([[], { seq: 0, verified: true }]);
  });

  // The case the id of its own is for (the mid-stream ruling M2): a prune
  // past checkpoint 10 whose remainder breaks keeps the checkpoint at 10
  // under `chain:10`, a break by its kind. An audit that then ends below 10
  // is a rewind at the same record: it is raised and shown beside the break,
  // and John's acknowledgement of it, which the break's is not, resets the
  // checkpoint, so that the next page is verified from the start.
  it("aRewindAtARecordWhoseBreakIsKeptIsRaisedAndItsAcknowledgementResetsTheCheckpoint", async () => {
    await state.commit({ checkpoint: { seq: 10, hash: "a".repeat(64) }, raise: [] });
    const base = { seq: 500, hash: "b".repeat(64) };
    const remainder = (await chain(501, 502, base)).map((r) => (r.seq === 502 ? { ...r, hash: "cd".repeat(32) } : r));
    await take({ audit: auditPage(remainder, { head: 502, base }) });
    expect([watch.alarms.get().map((a) => [a.id, a.kind]), await seqOf()]).toEqual([[["chain:10", "chainBroken"], ["chain:502", "chainBroken"]], 10]);
    await take({ audit: auditPage([], { head: 3 }) });
    expect(watch.alarms.get().map((a) => [a.id, a.kind])).toEqual([["chain:10", "chainBroken"], ["chain:502", "chainBroken"], ["rewind:10", "chainRewound"]]);
    await watch.acknowledge("chain:10");
    expect(await seqOf()).toBe(10);
    await watch.acknowledge("rewind:10");
    expect([standing().map(([id]) => id), await seqOf()]).toEqual([["chain:502"], 0]);
    // And for the 30 days an acknowledged rewind is kept, a break at its
    // record is still raised. The engine asks where the audit stands before
    // each page: a page of head 3 asked from 0, under a checkpoint moved to 20
    // since, would be one another tab overtook (the fix wave's X1).
    await state.commit({ checkpoint: { seq: 20, hash: "a".repeat(64) }, raise: [] });
    await watch.auditAfter();
    await take({ audit: auditPage([], { head: 3 }) });
    await watch.acknowledge("rewind:20");
    expect([standing().map(([id]) => id), await seqOf()]).toEqual([["chain:502"], 0]);
    await state.commit({ checkpoint: { seq: 19, hash: (await chain(19, 19))[0]!.hash }, raise: [] });
    await take({ audit: auditPage((await chain(20, 20)).map((r) => ({ ...r, hash: "ef".repeat(32) }))) });
    expect(standing().map(([id]) => id)).toEqual(["chain:20", "chain:502"]);     // raised at one moment: by id
  });

  // The store refuses the one write of a check (the mid-stream ruling M3):
  // what the check had found, a break, a stranger's answer and a new device,
  // is not kept and not shown, nothing of the change is written, and the
  // failure is handed to `onFault`, once. The checkpoint stays, so the next
  // sync brings the same records, and its check, written, raises all three.
  it("aRefusedWriteIsToldOnceAndTheNextCheckRaisesWhatItFound", async () => {
    const kept = new RefusingState(db);
    const refused = watchOver(db, kept);
    await refused.start();
    await take({ audit: auditPage([]), roster: [dev(OWN)] }, refused);
    const records = (await chain(1, 2)).map((r) => (r.seq === 1 ? { ...r, device_id: OWN, answer_id: STRANGE } : { ...r, hash: "ab".repeat(32) }));
    const found: Partial<SyncChange> = { audit: auditPage(records), roster: [dev(OWN), dev("dddddddddddd")], serverTime: SERVED };
    const thrown = new Error("the store refused the write");
    kept.refusing = thrown;
    await take(found, refused);
    expect([faults, standing(refused), await state.standing(), await state.checkpoint(), await state.verifiedAtMs()]).toEqual([[thrown], [], [], START, null]);
    expect(await seqOf(refused)).toBe(0);
    kept.refusing = null;
    await take(found, refused);
    expect([faults, standing(refused).map(([id]) => id)]).toEqual([[thrown], ["chain:2", "device:dddddddddddd", "stranger:" + STRANGE]]);
    // An acknowledgement the store refuses is told the same way, and the alarm stands.
    const refusal = new Error("the store refused the acknowledgement");
    kept.refusingAcknowledgement = refusal;
    await refused.acknowledge("chain:2");
    expect([faults, standing(refused).map(([id]) => id)]).toEqual([[thrown, refusal], ["chain:2", "device:dddddddddddd", "stranger:" + STRANGE]]);
  });

  // The start goes the same way: a store that cannot be read shows no alarm, and says so.
  it("aStartTheStoreFailsIsToldAndShowsNoAlarm", async () => {
    const closed = await openDb(factory);
    closed.close();
    const unread = watchOver(closed);
    await unread.start();
    expect([faults.map((error) => (error instanceof Error ? error.name : error)), standing(unread)]).toEqual([["InvalidStateError"], []]);
  });

  // What a watch that has stopped still had on its way is no check that
  // failed: the pairing ended, and nothing is told of it.
  it("whatFailsOnceTheWatchHasStoppedIsNotTold", async () => {
    const kept = new RefusingState(db);
    const refused = watchOver(db, kept);
    await refused.start();
    kept.refusing = new Error("the store refused the write");
    kept.whenRefusing = () => { refused.stop(); };
    await take({ audit: auditPage(await chain(1, 1)) }, refused);
    expect([faults, standing(refused)]).toEqual([[], []]);
  });

  // Fail closed: the engine is told that a check verified none only once the
  // alarm of the break is kept. Until then it reads a checkpoint that did not
  // move, ends the sync in its delay, and asks the same records again.
  it("aBreakWhoseAlarmCouldNotBeKeptIsNotToldAsVerifiedNone", async () => {
    const kept = new RefusingState(db);
    const refused = watchOver(db, kept);
    await refused.start();
    const wrong = [{ ...(await chain(1, 1))[0]!, hash: A1.h2 }];
    kept.refusing = new Error("the store refused the write");
    await take({ audit: auditPage(wrong, { head: 2, more: true }) }, refused);
    expect([standing(refused), await refused.auditAfter()]).toEqual([[], { seq: 0, verified: true }]);
    kept.refusing = null;
    await take({ audit: auditPage(wrong, { head: 2, more: true }) }, refused);
    expect([standing(refused).map(([id]) => id), await refused.auditAfter()]).toEqual([["chain:1"], { seq: 0, verified: false }]);
  });

  it("auditAfterWaitsForTheChangesItWasGiven", async () => {
    watch.took(change({ audit: auditPage(await chain(1, 1000), { head: 1500, more: true }) }));
    expect(await seqOf()).toBe(1000);              // not 0: the answer waits for the check that was queued
  });

  it("aStoreThatThrowsWritesNothingAndTheSameRecordsAreAskedAgain", async () => {
    await take({ roster: [dev(OWN)] });
    await take({ roster: [dev(OWN), dev("dddddddddddd")] });
    const before = watch.alarms.get();
    expect(before.map((alarm) => alarm.id)).toEqual(["device:dddddddddddd"]);
    db.close();
    await take({ audit: auditPage(await chain(1, 2)), roster: [dev(OWN), dev("eeeeeeeeeeee")], serverTime: SERVED });
    expect(watch.alarms.get()).toBe(before);
    // The check that failed is told, once, with what failed it (the mid-stream ruling M3).
    expect(faults.map((error) => (error instanceof Error ? error.name : error))).toEqual(["InvalidStateError"]);
    // The watch still answers the engine, with the last seq it read, and an acknowledgement it cannot keep leaves the alarm standing and is told too.
    expect(await seqOf()).toBe(0);
    await watch.acknowledge("device:dddddddddddd");
    expect(watch.alarms.get()).toBe(before);
    expect(faults.map((error) => (error instanceof Error ? error.name : error))).toEqual(["InvalidStateError", "InvalidStateError"]);
    const fresh = watchOver(await openDb(factory));
    await fresh.start();
    expect([await seqOf(fresh), standing(fresh).map(([id]) => id)]).toEqual([0, ["device:dddddddddddd"]]);
  });

  // Two tabs that sync at once ask from the same checkpoint and are served
  // the same records (7.8). The one that checks second finds the checkpoint
  // past them: what the browser verified already is no break.
  it("aPageAnotherTabVerifiedFirstRaisesNoBreak", async () => {
    const other = watchOver(await openDb(factory));
    await other.start();
    expect([await seqOf(), await seqOf(other)]).toEqual([0, 0]);
    const first = auditPage(await chain(1, 3));
    await take({ audit: first, serverTime: SERVED }, other);
    await take({ audit: first, serverTime: SERVED });
    expect([standing(), standing(other), await state.checkpoint()]).toEqual([[], [], { seq: 3, hash: first.records[2]!.hash }]);
    // A page that overlaps what was verified is checked from the checkpoint on, link by link.
    await take({ audit: auditPage(await chain(4, 5)) }, other);
    const overlap = await chain(4, 7);
    await take({ audit: auditPage(overlap) });
    expect([standing(), await seqOf()]).toEqual([[], 7]);
    // And a record past the checkpoint that does not link to it is still a break.
    const forked = await chain(6, 9, { seq: 5, hash: "cd".repeat(32) });
    await take({ audit: auditPage(forked) }, other);
    expect([standing(other).map(([id]) => id), await seqOf(other)]).toEqual([["chain:8"], 7]);
  });

  // Two tabs asked from the same seq at moments apart (the fix wave's X1):
  // hera's audit grew between their two answers. The tab whose page is the
  // older one checks it after the other's commit, and finds the checkpoint
  // past its page's head. Nothing was rewound: the page was overtaken. It
  // raises nothing, writes nothing, and the engine goes on from the
  // checkpoint the other tab kept.
  it("aPageAnotherTabOvertookRaisesNothing", async () => {
    const a = watchOver(await openDb(factory));
    await a.start();
    expect([await seqOf(a), await seqOf()]).toEqual([0, 0]);
    const five = auditPage(await chain(1, 5));
    await take({ audit: five, serverTime: SERVED }, a);
    // This tab's page is the older one, though its time on hera's clock is given as later: no time of its is kept.
    await take({ audit: auditPage(await chain(1, 3)), serverTime: formatWireTime(SERVED_MS + 1000) });
    expect([standing(), standing(a), await state.standing(), faults]).toEqual([[], [], [], []]);
    expect(await watch.auditAfter()).toEqual({ seq: 5, verified: true });
    expect([await state.checkpoint(), await state.verifiedAtMs()]).toEqual([{ seq: 5, hash: five.records[4]!.hash }, SERVED_MS]);
    // The same tab, now asked from 5: a page whose head is 3 is an audit that ends before the checkpoint.
    await take({ audit: auditPage(await chain(1, 3)) });
    expect([standing().map(([id]) => id), await watch.auditAfter()]).toEqual([["rewind:5"], { seq: 5, verified: false }]);
  });

  // The other order (S7): a tab's check reads the checkpoint, another tab
  // verifies further and asks its next page from there, and only then does
  // the first tab's commit land. It moves nothing back, so the other tab's
  // page links on from what the store keeps.
  it("aSlowerTabsCommitDoesNotPutTheCheckpointBack", async () => {
    const records = await chain(1, 40);
    const a = watchOver(await openDb(factory));
    const slow = new HeldState(await openDb(factory));
    const b = watchOver(await openDb(factory), slow);
    await a.start();
    await b.start();
    expect([await seqOf(a), await seqOf(b)]).toEqual([0, 0]);
    const reached = slow.hold("afterCheckpoint");
    b.took(change({ audit: auditPage(records.slice(0, 20), { head: 40, more: true }) }));
    await reached;
    await take({ audit: auditPage(records.slice(0, 30), { head: 40, more: true }) }, a);
    expect(await a.auditAfter()).toEqual({ seq: 30, verified: true });
    slow.release();
    await b.idle();
    expect(await state.checkpoint()).toEqual({ seq: 30, hash: records[29]!.hash });
    // The page hera serves for `audit_after=30`.
    await take({ audit: auditPage(records.slice(30, 40)), serverTime: SERVED }, a);
    await take({}, b);
    expect([standing(a), standing(b), await a.auditAfter(), faults]).toEqual([[], [], { seq: 40, verified: true }, []]);
    expect(await b.auditAfter()).toEqual({ seq: 40, verified: true });
  });

  // An answer this browser signed, whose record no sync verified before 40
  // days went by. Two tabs then open at once and are served the identical
  // page. The first verifies it and prunes the journal's old row; the second
  // must raise no stranger for it wherever the first's commit and prune fall
  // among its own reads: it reads the journal before the checkpoint, and
  // holds to the journal no record at or below the checkpoint it read.
  it.each<HeldAt>(["beforeFloor", "beforeCheckpoint", "afterCheckpoint"])("aJournalAnotherTabPrunedRaisesNoStrangerAtAnyOfThisTabsReads (%s)", async (at) => {
    const a = watchOver(await openDb(factory));
    const slow = new HeldState(await openDb(factory));
    const b = watchOver(await openDb(factory), slow);
    await a.start();
    await b.start();
    // The first page keeps the floor at 0.
    await take({ audit: auditPage([]), roster: [dev(OWN)], serverTime: formatWireTime(clock.now()) }, a);
    await journal.record(SIGNED, "answer", clock.now());
    await clock.advance(40 * DAY);
    expect([await seqOf(a), await seqOf(b)]).toEqual([0, 0]);
    const page = auditPage((await chain(1, 2)).map((r) => (r.seq === 1 ? { ...r, device_id: OWN, answer_id: SIGNED } : r)));
    const served = formatWireTime(clock.now());
    const reached = slow.hold(at);
    b.took(change({ audit: page, serverTime: served }));
    await reached;
    await take({ audit: page, serverTime: served }, a);
    // The other tab verified the page to its head and pruned the row.
    expect([(await state.checkpoint()).seq, await journal.contains(SIGNED)]).toEqual([2, false]);
    slow.release();
    await b.idle();
    expect([standing(b), standing(a), await state.standing(), faults]).toEqual([[], [], [], []]);
    expect(await b.auditAfter()).toEqual({ seq: 2, verified: true });
  });

  // Fail closed: a page is one another tab overtook only where this watch
  // knows the seq its engine asked the page with, and the page's head is not
  // below it. Not asked first, or asked while the store could not be read, or
  // a head below the seq asked with: the audit ends before the checkpoint.
  it("aRewindIsRaisedWhereTheWatchWasNotAskedFirstOrCouldNotReadTheStore", async () => {
    const kept = { seq: 10, hash: "a".repeat(64) };
    // No `auditAfter` before the page.
    await state.commit({ checkpoint: kept, raise: [] });
    await take({ audit: auditPage([], { head: 3 }) });
    expect(standing().map(([id]) => id)).toEqual(["rewind:10"]);
    // Asked from 0, and asked again while the store could not be read: the
    // engine is given the seq last known, 0, and the watch no longer knows
    // what the store held when the page was asked for.
    const other = await openDb(new IDBFactory());
    const unread = new HeldState(other);
    const second = watchOver(other, unread);
    await second.start();
    expect(await second.auditAfter()).toEqual({ seq: 0, verified: true });
    await unread.commit({ checkpoint: kept, raise: [] });
    unread.failingCheckpoint = new Error("the store could not be read");
    expect(await second.auditAfter()).toEqual({ seq: 0, verified: true });
    await take({ audit: auditPage([], { head: 3 }) }, second);
    expect([standing(second).map(([id]) => id), await second.auditAfter()]).toEqual([["rewind:10"], { seq: 10, verified: false }]);
    // Asked from 10. Under a checkpoint moved to 12 since, a page whose head
    // is the seq asked with was overtaken, and one whose head is below it is
    // an audit that ends before the checkpoint.
    const third = await openDb(new IDBFactory());
    const last = watchOver(third);
    await last.start();
    await new SecurityState(third).commit({ checkpoint: kept, raise: [] });
    expect(await last.auditAfter()).toEqual({ seq: 10, verified: true });
    await new SecurityState(third).commit({ checkpoint: { seq: 12, hash: "b".repeat(64) }, raise: [] });
    await take({ audit: auditPage([], { head: 10 }) }, last);
    expect(standing(last)).toEqual([]);
    await take({ audit: auditPage([], { head: 9 }) }, last);
    expect(standing(last).map(([id]) => id)).toEqual(["rewind:12"]);
    expect(faults).toEqual([]);
  });

  it("whatAnotherTabRaisedOrAcknowledgedShowsAtTheNextChange", async () => {
    const other = watchOver(await openDb(factory));
    await other.start();
    await take({ roster: [dev(OWN)] });
    await take({ roster: [dev(OWN), dev("dddddddddddd")] }, other);
    expect([standing(), standing(other).map(([id]) => id)]).toEqual([[], ["device:dddddddddddd"]]);
    // Any change at all: here one that carries neither an audit page nor a roster, which writes nothing.
    const keys = await auditKeys();
    await take({});
    expect([standing().map(([id]) => id), await auditKeys()]).toEqual([["device:dddddddddddd"], keys]);
    await watch.acknowledge("device:dddddddddddd");
    expect([standing(), standing(other).length]).toEqual([[], 1]);
    await take({}, other);
    expect(standing(other)).toEqual([]);
  });

  it("startReadsTheStandingAlarmsAndPrunesTheAcknowledgedOnesAndTheJournal", async () => {
    const at = formatWireTime(T0 - 40 * DAY);
    await state.commit({ verifiedAtMs: T0 - DAY, raise: [chainBroken(7, at), chainBroken(9, at)] });
    await state.acknowledge("chain:7", formatWireTime(T0 - 31 * DAY));
    await journal.record("an old row", "answer", T0 - 31 * DAY);
    await journal.record("a new row", "answer", T0 - 60_000);
    const fresh = watchOver(await openDb(factory));
    expect(fresh.alarms.get()).toEqual([]);
    await fresh.start();
    expect(standing(fresh).map(([id]) => id)).toEqual(["chain:9"]);
    expect((await auditKeys()).filter((key) => String(key).startsWith("alarm:"))).toEqual(["alarm:chain:9"]);
    expect([await journal.contains("an old row"), await journal.contains("a new row")]).toEqual([false, true]);
  });

  it("theJournalIsPrunedOnceAPageIsVerifiedToItsHead", async () => {
    await journal.record("signed long before", "answer", T0 - 31 * DAY);
    await take({ audit: auditPage(await chain(1, 1), { head: 2, more: true }), serverTime: SERVED });
    expect(await journal.contains("signed long before")).toBe(true);
    await take({ audit: auditPage(await chain(2, 2)), serverTime: SERVED });
    expect(await journal.contains("signed long before")).toBe(false);
  });

  // The store's part is state.test.ts's, under the Swift test's name
  // (acknowledgingTheRewindResetsTheCheckpointAndKeepsTheAlarm): these are
  // its lines on the sync that follows.
  it("afterTheRewindIsAcknowledgedTheNextPageIsVerifiedFromTheStart", async () => {
    await state.commit({ checkpoint: { seq: 905, hash: A1.h2 }, raise: [] });
    await take({ audit: auditPage([], { head: 3 }) });
    expect([standing().map(([id]) => id), await seqOf()]).toEqual([["rewind:905"], 905]);
    await watch.acknowledge("rewind:905");
    expect([standing(), await seqOf()]).toEqual([[], 0]);
    const first = await chain(1, 1);
    await take({ audit: auditPage(first), serverTime: SERVED });
    expect([await state.checkpoint(), await state.verifiedAtMs(), standing()]).toEqual([{ seq: 1, hash: first[0]!.hash }, SERVED_MS, []]);
  });

  // The fix wave's X2 (S2), the refuter's probes as tests. The rewind's
  // acknowledgement sends the next sync back to the audit's base, where every
  // record this browser verified before is served again, and the journal let
  // go of the rows of the answers older than 30 days. So the acknowledgement
  // raises the floor to the lowest audit head served under the alarm, and
  // John's own old answers raise nothing.
  it("afterARewindsAcknowledgementAnOldAnswerOfThisBrowsersIsNoStranger", async () => {
    // The first page ever: an empty audit, so the floor is 0.
    await sync({ audit: auditPage([]), roster: [dev(OWN)], serverTime: formatWireTime(clock.now()) });
    expect(await state.floor()).toBe(0);
    // John answers from this browser; hera records it as record 1, and the page verifies.
    await journal.record(SIGNED, "answer", clock.now());
    const records = (await chain(1, 2)).map((r) => (r.seq === 1 ? { ...r, device_id: OWN, answer_id: SIGNED } : r));
    await sync({ audit: auditPage(records), serverTime: formatWireTime(clock.now()) });
    expect([standing(), (await state.checkpoint()).seq]).toEqual([[], 2]);
    // 40 days on, a sync verifies the audit to its head and the journal's prune takes the row.
    await clock.advance(40 * DAY);
    await sync({ audit: auditPage([], { head: 2 }), serverTime: formatWireTime(clock.now()) });
    expect(await journal.contains(SIGNED)).toBe(false);
    // hera's store is restored from a backup one record short.
    await sync({ audit: auditPage([], { head: 1 }), serverTime: formatWireTime(clock.now()) });
    expect(standing().map(([id]) => id)).toEqual(["rewind:2"]);
    await watch.acknowledge("rewind:2");
    expect([standing(), await seqOf(), await state.floor()]).toEqual([[], 0, 1]);
    // The next sync asks from 0 and is served the same record 1 again.
    await sync({ audit: auditPage(records.slice(0, 1)), serverTime: formatWireTime(clock.now()) });
    expect([standing(), await state.standing(), await watch.auditAfter(), await state.floor(), faults]).toEqual([[], [], { seq: 1, verified: true }, 1, []]);
  });

  it("manyOldAnswersRaiseNoneAfterTheRewindIsAcknowledged", async () => {
    await sync({ audit: auditPage([]), roster: [dev(OWN)], serverTime: formatWireTime(clock.now()) });
    const records = (await chain(1, 300)).map((r) => ({ ...r, device_id: OWN, answer_id: "aaaaaaaa-0000-4000-8000-" + String(r.seq).padStart(12, "0") }));
    for (const record of records) await journal.record(record.answer_id, "answer", clock.now());
    await sync({ audit: auditPage(records), serverTime: formatWireTime(clock.now()) });
    expect([standing(), (await state.checkpoint()).seq]).toEqual([[], 300]);
    await clock.advance(40 * DAY);
    await sync({ audit: auditPage([], { head: 300 }), serverTime: formatWireTime(clock.now()) });
    expect(await journal.holding(records.map((record) => record.answer_id))).toEqual(new Set());
    await sync({ audit: auditPage([], { head: 299 }), serverTime: formatWireTime(clock.now()) });
    expect(standing().map(([id]) => id)).toEqual(["rewind:300"]);
    await watch.acknowledge("rewind:300");
    await sync({ audit: auditPage(records.slice(0, 299)), serverTime: formatWireTime(clock.now()) });
    expect([standing(), (await state.standing()).filter((alarm) => alarm.kind === "strangerAnswer"), (await state.checkpoint()).seq]).toEqual([[], [], 299]);
  });

  // The other half (the refuter's PROBE-4): the floor rises to the audit's
  // head as it was served under the alarm, the lowest one seen, and not to
  // the seq of the checkpoint. After a restore to record 6 under checkpoint
  // 10, hera's next records take the seqs 7 and on, and an answer among them
  // in this device's name that it never signed is the stranger the journal
  // exists for.
  it("aRecordWrittenAfterTheRewindIsStillHeldToTheJournal", async () => {
    await sync({ audit: auditPage([]), roster: [dev(OWN)], serverTime: formatWireTime(clock.now()) });
    await sync({ audit: auditPage(await chain(1, 10)), serverTime: formatWireTime(clock.now()) });
    await sync({ audit: auditPage([], { head: 6 }), serverTime: formatWireTime(clock.now()) });
    expect(standing().map(([id]) => id)).toEqual(["rewind:10"]);
    // The audit grows under the standing alarm: the head kept is the lowest seen.
    await sync({ audit: auditPage([], { head: 8 }), serverTime: formatWireTime(clock.now()) });
    expect(standing().map(([id]) => id)).toEqual(["rewind:10"]);
    await watch.acknowledge("rewind:10");
    expect([await state.floor(), await state.checkpoint()]).toEqual([6, START]);
    const after = (await chain(1, 9)).map((r) => (r.seq === 8 ? { ...r, device_id: OWN, answer_id: STRANGE } : r));
    await sync({ audit: auditPage(after), serverTime: formatWireTime(clock.now()) });
    expect([standing().map(([id]) => id), (await state.checkpoint()).seq]).toEqual([["stranger:" + STRANGE], 9]);
  });

  // AS BUILT, the residual of X2, stated beside `acknowledge` in state.ts: a
  // record in this device's name at or below the lowest head served under
  // the alarm is not held to the journal again, so one forged there, on a
  // chain that was replaced on hera and not merely restored, raises nothing.
  // The browser keeps one hash, the checkpoint's, and cannot tell which of
  // those records it verified before. John's alternative, journal rows kept
  // for the audit's year in place of 30 days, would turn this test's last
  // expectation: every record would then be held to the journal again.
  it("aRecordAtOrBelowTheRewoundHeadIsNotHeldAgain", async () => {
    await sync({ audit: auditPage([]), roster: [dev(OWN)], serverTime: formatWireTime(clock.now()) });
    await sync({ audit: auditPage(await chain(1, 10)), serverTime: formatWireTime(clock.now()) });
    // The head is seen at 8 and then at 6, by a sync that raises no new alarm: its head is kept all the same.
    await sync({ audit: auditPage([], { head: 8 }), serverTime: formatWireTime(clock.now()) });
    await sync({ audit: auditPage([], { head: 6 }), serverTime: formatWireTime(clock.now()) });
    expect(standing().map(([id]) => id)).toEqual(["rewind:10"]);
    await watch.acknowledge("rewind:10");
    expect(await state.floor()).toBe(6);
    const replaced = (await chain(1, 9)).map((r) => (r.seq === 6 ? { ...r, device_id: OWN, answer_id: STRANGE } : r));
    await sync({ audit: auditPage(replaced), serverTime: formatWireTime(clock.now()) });
    expect([standing(), (await state.checkpoint()).seq]).toEqual([[], 9]);
  });

  // THE RULE AS BUILT (the residual round's E10), and what it costs: the
  // order the store's one-sided rule does not serve, the re-reviewer's probe
  // P1. A second window's check of a rewind, which read the checkpoint before
  // John's Acknowledge in the first window and commits after it, writes its
  // head into the key the acknowledgement emptied, under no alarm that
  // stands. Nothing deletes that head but a rewind's acknowledgement, and a
  // commit only ever lowers it: so at a second restore, months on, the stale
  // head is the lower of the two and stays, the acknowledgement leaves the
  // floor at it, 6 where the second restore's own head is 300, and the
  // verification from the base raises a stranger's alarm for each of the 294
  // answers John gave from this browser in between. Too low, loud and safe:
  // no record written after either restore is passed unseen. W7's mend, a
  // head that does not outlive its own rewind, turns this test: the floor is
  // then 300 and no stranger is raised.
  it("aLateCommitAfterARewindsAcknowledgementLeavesAStaleHeadThatHoldsALaterRewindsFloorDown", async () => {
    const a = watchOver(await openDb(factory));
    const slow = new HeldState(await openDb(factory));
    const b = watchOver(await openDb(factory), slow);
    await a.start();
    await b.start();
    await sync({ audit: auditPage([]), roster: [dev(OWN)], serverTime: formatWireTime(clock.now()) }, a);
    await sync({ audit: auditPage(await chain(1, 10)), serverTime: formatWireTime(clock.now()) }, a);
    // hera is restored to record 6.
    await sync({ audit: auditPage([], { head: 6 }), serverTime: formatWireTime(clock.now()) }, a);
    expect([ids(a), await rewoundHead()]).toEqual([["rewind:10"], 6]);
    // The second window's check of the same finding has read the checkpoint, and waits.
    await b.auditAfter();
    const reached = slow.hold("afterCheckpoint");
    b.took(change({ audit: auditPage([], { head: 6 }), serverTime: formatWireTime(clock.now()) }));
    await reached;
    await a.acknowledge("rewind:10");
    expect([await state.floor(), await state.checkpoint(), await rewoundHead()]).toEqual([6, START, undefined]);
    slow.release();
    await b.idle();
    // The late commit: its alarm is passed over as kept, and its head is written all the same, with no alarm standing.
    expect([ids(a), ids(b), await state.standing(), await rewoundHead()]).toEqual([[], [], [], 6]);
    // The audit grows from the restored head: records 7 to 400, every one an answer John gave from this browser.
    const grown = [...(await chain(1, 6)), ...(await ownAnswers(7, 400, 0))];
    await sync({ audit: auditPage(grown), serverTime: formatWireTime(clock.now()) }, a);
    expect([ids(a), (await state.checkpoint()).seq]).toEqual([[], 400]);
    await clock.advance(40 * DAY);
    await sync({ audit: auditPage([], { head: 400 }), serverTime: formatWireTime(clock.now()) }, a);
    expect(await journal.holding(grown.slice(6).map((r) => idOf(r.seq)))).toEqual(new Set());
    // A second restore, months on, to record 300: the stale head is the lower one, and it stays.
    await sync({ audit: auditPage([], { head: 300 }), serverTime: formatWireTime(clock.now()) }, a);
    expect([ids(a), await rewoundHead()]).toEqual([["rewind:400"], 6]);
    await a.acknowledge("rewind:400");
    // The floor is the stale head's: 6, and not 300.
    expect([await state.floor(), await state.checkpoint(), await rewoundHead()]).toEqual([6, START, undefined]);
    await sync({ audit: auditPage(grown.slice(0, 300)), serverTime: formatWireTime(clock.now()) }, a);
    // The cost the ruling accepts: records 7 to 300, 294 of John's own answers, each raised as a stranger's.
    const raised = await strangersKept();
    expect([raised.length, (await state.checkpoint()).seq, faults]).toEqual([294, 300, []]);
    expect([...raised].sort()).toEqual(grown.slice(6, 300).map((r) => "stranger:" + idOf(r.seq)).sort());
  });

  // The probe PD: one restore, two windows, two alarms, `rewind:400` by the
  // window that found the restore and `rewind:410` once the other window's
  // page, served before the restore, had moved the checkpoint on. The store
  // keeps one head for the two, so whichever alarm John acknowledges first
  // finds it: the floor rises to the restore's head, 300, and the
  // verification from the base raises no stranger for the 300 answers this
  // browser signed. The other alarm's acknowledgement finds no head, sends
  // the next sync to the base once more and lowers nothing; the answers John
  // gave between the two, whose rows the journal still holds, are held to it
  // again and found there. (Past the journal's 30 days they would not be: the
  // order O9, which the rule does not serve, said beside `acknowledge` in
  // state.ts.)
  it.each([["rewind:400", "rewind:410"], ["rewind:410", "rewind:400"]] as const)("oneRestoreFoundUnderTwoCheckpointsRaisesNoStrangerAtEitherAcknowledgement (%s first)", async (first, second) => {
    const { a, grown } = await restoredUnderTwoCheckpoints();
    await a.acknowledge(first);
    expect([ids(a), await state.floor(), await state.checkpoint(), await rewoundHead()]).toEqual([[second], 300, START, undefined]);
    await sync({ audit: auditPage(grown.slice(0, 300)), serverTime: formatWireTime(clock.now()) }, a);
    expect([ids(a), await strangersKept(), (await state.checkpoint()).seq]).toEqual([[second], [], 300]);
    // John answers from this browser meanwhile: records 301 to 310.
    const since = await ownAnswers(301, 310, 1000);
    await sync({ audit: auditPage(since), serverTime: formatWireTime(clock.now()) }, a);
    expect([ids(a), (await state.checkpoint()).seq]).toEqual([[second], 310]);
    await a.acknowledge(second);
    expect([ids(a), await state.floor(), await state.checkpoint(), await rewoundHead()]).toEqual([[], 300, START, undefined]);
    await sync({ audit: auditPage([...grown.slice(0, 300), ...since]), serverTime: formatWireTime(clock.now()) }, a);
    expect([ids(a), await state.standing(), (await state.checkpoint()).seq, await state.floor(), faults]).toEqual([[], [], 310, 300, []]);
  });

  // Two restores and the acknowledgements out of order. After the case
  // above's first acknowledgement John leaves `rewind:410` standing. The
  // audit grows from the restored head, records 301 to 350, each an answer
  // from this browser, and 40 days on the journal has let go of their rows.
  // hera is then restored a second time, to record 320, which raises
  // `rewind:350` and writes its head into the key the first acknowledgement
  // emptied, and John acknowledges the alarm listed first: the first
  // restore's. Any rewind's acknowledgement takes the head kept, so the
  // floor rises to 320 and the records 301 to 320 raise no stranger; a
  // record written after the second restore is above that head and is held
  // to the journal as ever.
  it("anAlarmOfTheFirstRestoreAcknowledgedAfterASecondRestoreTakesTheSecondsHead", async () => {
    const { a, grown } = await restoredUnderTwoCheckpoints();
    await a.acknowledge("rewind:400");
    const regrown = [...grown.slice(0, 300), ...(await ownAnswers(301, 350, 1000))];
    await sync({ audit: auditPage(regrown), serverTime: formatWireTime(clock.now()) }, a);
    expect([ids(a), (await state.checkpoint()).seq, await state.floor()]).toEqual([["rewind:410"], 350, 300]);
    await clock.advance(40 * DAY);
    await sync({ audit: auditPage([], { head: 350 }), serverTime: formatWireTime(clock.now()) }, a);
    expect(await journal.holding(regrown.slice(300).map((r) => idOf(1000 + r.seq)))).toEqual(new Set());
    // The second restore.
    await sync({ audit: auditPage([], { head: 320 }), serverTime: formatWireTime(clock.now()) }, a);
    expect([ids(a), await rewoundHead()]).toEqual([["rewind:410", "rewind:350"], 320]);
    await a.acknowledge("rewind:410");
    expect([ids(a), await state.floor(), await state.checkpoint(), await rewoundHead()]).toEqual([["rewind:350"], 320, START, undefined]);
    // From the base: the records to 320 as before, and record 321, written
    // after the second restore in this device's name, which it never signed.
    const after = [...regrown.slice(0, 320), { ...regrown[320]!, answer_id: STRANGE }];
    await sync({ audit: auditPage(after), serverTime: formatWireTime(clock.now()) }, a);
    expect([ids(a), await strangersKept(), (await state.checkpoint()).seq]).toEqual([["rewind:350", "stranger:" + STRANGE], ["stranger:" + STRANGE], 321]);
    // The second restore's own alarm, acknowledged last, finds no head and lowers nothing.
    await a.acknowledge("rewind:350");
    expect([await state.floor(), await state.checkpoint()]).toEqual([320, START]);
    await sync({ audit: auditPage(after), serverTime: formatWireTime(clock.now()) }, a);
    expect([ids(a), await strangersKept(), (await state.checkpoint()).seq, await state.floor(), faults])
      .toEqual([["stranger:" + STRANGE], ["stranger:" + STRANGE], 321, 320, []]);
  });

  // THE INVARIANT (the residual round's E10; the re-reviewer's probe O4): the
  // floor is never raised above the lowest audit head seen under a rewind
  // since a rewind was last acknowledged, whichever alarm that head was seen
  // under and whatever has become of that alarm. Here a second restore is
  // found under the checkpoint 400 again, whose alarm `rewind:400` is kept
  // acknowledged from the first restore, while a head of the first restore,
  // 305, lies in the store from a third window's late commit under
  // `rewind:410`, which stands. The second restore's head, 302, is the lower
  // and is the one kept, though no alarm is raised for it; so John's
  // acknowledgement of `rewind:410` raises the floor to 302 and not to 305,
  // and record 303, written after the second restore in this device's name,
  // which it never signed, is held to the journal and raised. A head passed
  // over because its checkpoint's alarm was acknowledged left the floor at
  // 305 and that record unseen.
  it("aRecordWrittenAfterASecondRewindIsHeldToTheJournalWhateverBecameOfTheAlarmItsHeadWasSeenUnder", async () => {
    const { a, grown } = await restoredUnderTwoCheckpoints();
    // hera has written records 301 to 305 anew since its restore. A third
    // window's check of the second finding is served the head 305, has read
    // the checkpoint, and waits.
    const slow = new HeldState(await openDb(factory));
    const c = watchOver(await openDb(factory), slow);
    await c.start();
    await c.auditAfter();
    const reached = slow.hold("afterCheckpoint");
    c.took(change({ audit: auditPage([], { head: 305 }), serverTime: formatWireTime(clock.now()) }));
    await reached;
    await a.acknowledge("rewind:400");
    expect([await state.floor(), await state.checkpoint(), await rewoundHead()]).toEqual([300, START, undefined]);
    slow.release();
    await c.idle();
    expect([ids(a), await state.floor(), await state.checkpoint(), await rewoundHead()]).toEqual([["rewind:410"], 300, START, 305]);
    // The audit grows to record 400 again, the records 301 to 400 each an answer John gave from this browser.
    const regrown = [...grown.slice(0, 300), ...(await ownAnswers(301, 400, 1000))];
    await sync({ audit: auditPage(regrown), serverTime: formatWireTime(clock.now()) }, a);
    expect([ids(a), (await state.checkpoint()).seq, await state.floor()]).toEqual([["rewind:410"], 400, 300]);
    // The second restore, to record 302, found under the checkpoint 400: its alarm is kept acknowledged and is not raised again.
    await sync({ audit: auditPage([], { head: 302 }), serverTime: formatWireTime(clock.now()) }, a);
    expect([ids(a), await rewoundHead()]).toEqual([["rewind:410"], 302]);
    // hera then writes record 303, in this device's name, and record 304.
    await sync({ audit: auditPage([], { head: 304 }), serverTime: formatWireTime(clock.now()) }, a);
    expect(await rewoundHead()).toBe(302);
    await a.acknowledge("rewind:410");
    // The lowest head seen, 302: never 305, and never the checkpoint's 400.
    expect([ids(a), await state.floor(), await state.checkpoint(), await rewoundHead()]).toEqual([[], 302, START, undefined]);
    const after = [...regrown.slice(0, 302), { ...regrown[302]!, answer_id: STRANGE }, regrown[303]!];
    await sync({ audit: auditPage(after), serverTime: formatWireTime(clock.now()) }, a);
    expect([ids(a), await strangersKept(), (await state.checkpoint()).seq, await state.floor(), faults])
      .toEqual([["stranger:" + STRANGE], ["stranger:" + STRANGE], 304, 302, []]);
  });

  it("aRevokedChangeStopsTheWatchAndNothingMoreIsCheckedOrWritten", async () => {
    await take({ roster: [dev(OWN)] });
    await take({ roster: [dev(OWN), dev("dddddddddddd")] });
    expect(standing()).toHaveLength(1);
    const keys = await auditKeys();
    await take({ revoked: true });
    expect(watch.alarms.get()).toEqual([]);
    await take({ audit: auditPage(await chain(1, 2)), roster: [dev(OWN), dev("eeeeeeeeeeee")], serverTime: SERVED });
    await watch.acknowledge("device:dddddddddddd");
    expect([watch.alarms.get(), await auditKeys(), await state.checkpoint()]).toEqual([[], keys, START]);
    expect((await state.standing()).map((alarm) => alarm.id)).toEqual(["device:dddddddddddd"]);
  });

  it("aCheckOnItsWayWhenTheWatchIsStoppedWritesNothing", async () => {
    await take({ roster: [dev(OWN)] });
    const keys = await auditKeys();
    const page = { audit: auditPage(await chain(1, 2)), roster: [dev(OWN), dev("dddddddddddd")], serverTime: SERVED };
    // Stopped while the check waits for its first read of the store, and then while it is still queued.
    for (const begun of [true, false]) {
      const one = watchOver(db);
      await one.start();
      one.took(change(page));
      if (begun) await Promise.resolve();
      one.stop();
      await one.idle();
      expect([one.alarms.get(), await auditKeys(), await state.checkpoint()], String(begun)).toEqual([[], keys, START]);
    }
  });

  it("aChangeThatLeavesTheAlarmsAsTheyStandTellsNoListener", async () => {
    await take({ roster: [dev(OWN)] });
    await take({ roster: [dev(OWN), dev("dddddddddddd")] });
    const held = watch.alarms.get();
    let told = 0;
    watch.alarms.subscribe(() => { told += 1; });
    await take({ audit: auditPage(await chain(1, 2)), roster: [dev(OWN), dev("dddddddddddd")], serverTime: SERVED });
    await take({});
    expect([watch.alarms.get() === held, told]).toEqual([true, 0]);
  });

  it("aListenerThatThrowsIsHandedOnAndTheCheckIsStillWhole", async () => {
    await take({ roster: [dev(OWN)] });
    const thrown = new Error("a listener threw");
    const seen: number[] = [];
    watch.alarms.subscribe(() => { throw thrown; });
    watch.alarms.subscribe((alarms) => { seen.push(alarms.length); });
    await journal.record("signed long before", "answer", T0 - 31 * DAY);
    await take({ audit: auditPage(await chain(1, 2)), roster: [dev(OWN), dev("dddddddddddd")], serverTime: SERVED });
    expect([faults, seen, standing().map(([id]) => id)]).toEqual([[thrown], [1], ["device:dddddddddddd"]]);
    // What follows the cell is done all the same: the journal's prune, and the next check.
    expect([await journal.contains("signed long before"), await seqOf()]).toEqual([false, 2]);
    await watch.acknowledge("device:dddddddddddd");
    expect([faults, seen, watch.alarms.get()]).toEqual([[thrown, thrown], [1, 0], []]);
    watch.alarms.subscribe(() => { throw thrown; });
    await take({ roster: [dev(OWN), dev("dddddddddddd"), dev("eeeeeeeeeeee")] });
    watch.stop();
    expect([faults.length, seen, watch.alarms.get()]).toEqual([4, [1, 0, 1, 0], []]);
  });
});
