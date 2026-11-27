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

// The ids of the alarms that stand in the watch's cell, in its order.
function ids(of: SecurityWatch = watch): string[] {
  return of.alarms.get().map((alarm) => alarm.id);
}

// The alarms of a stranger's answer that the store keeps as standing.
async function strangersKept(): Promise<string[]> {
  return (await state.standing()).filter((alarm) => alarm.kind === "strangerAnswer").map((alarm) => alarm.id);
}

// hera's `server_time` on a page it serves now.
function servedNow(): string {
  return formatWireTime(clock.now());
}

// The first window, `watch`, with an audit of records 1 to `n` verified to
// its head, each an answer John gave from this browser, and 40 days on: the
// journal has let go of their rows. The first page ever was an empty audit,
// so the floor is 0. It gives the records.
async function verifiedAndPruned(n: number): Promise<AuditSummary[]> {
  await sync({ audit: auditPage([]), roster: [dev(OWN)], serverTime: servedNow() });
  const grown = await ownAnswers(1, n, 0);
  await sync({ audit: auditPage(grown), serverTime: servedNow() });
  await clock.advance(40 * DAY);
  await sync({ audit: auditPage([], { head: n }), serverTime: servedNow() });
  expect([await state.floor(), (await state.checkpoint()).seq, await journal.holding(grown.map((r) => idOf(r.seq))), await strangersKept()]).toEqual([0, n, new Set(), []]);
  return grown;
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
    // Nor anything else (the residual round's E3): a break keeps its alarm
    // and the floor its page wrote, and no check keeps a key beyond those of
    // the head of state.ts, a rewind's check no more than a break's (E11).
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
    // The rewind's id is its own here, where the Swift's is `chain:905`, and
    // the web's line carries the instruction after the Swift's: a web
    // device's rewound audit asks for a new pairing (J51; the port ledger).
    expect(standing()).toEqual([["rewind:905", "The audit ends before this device's checkpoint at record 905. Pair this browser again."]]);
    expect(L.auditRewound(905)).toBe("The audit ends before this device's checkpoint at record 905. Pair this browser again.");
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
    expect(watch.alarms.get().map((a) => [a.id, a.text])).toEqual([["stranger:" + STRANGE, "An action was recorded in your Phone Safari's name that it did not take."]]);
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
    // The break carries its record, as hera served it, for John's Acknowledge to adopt (J50); the prune's alarm carries none.
    expect(watch.alarms.get()).toEqual([chainPruned(10, at), chainBroken(501, at, (await chain(501, 501))[0]!.hash)]);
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

  // John's decision J54 (W7's Task 8; C2.4, C3.1): a signed write that is no
  // answer and no message is held to the journal by the `write_id` its
  // summary serves, and a stranger's raises the alarm an answer's does, under
  // the one line the lines have for it.
  it("aWriteInThisDevicesNameThatItDidNotSignRaisesItsAlarm", async () => {
    watch.took(change({ audit: auditPage(await chain(1, 2)), roster: [dev(OWN, { name: "Phone Safari" })] })); await watch.idle();     // the floor is 2
    const next = (await chain(3, 7)).map((r) => ({ ...r, device_id: OWN }));
    // A Mark read this browser signed and its hold's record, which names the same id; a router approval it did not sign; that id again in
    // another device's name; and what hera records by itself of a hold's end, which names no id.
    next[0] = { ...next[0]!, op: "read", write_id: SIGNED }; next[1] = { ...next[1]!, op: "hold-place", write_id: SIGNED };
    next[2] = { ...next[2]!, op: "router-approve", write_id: STRANGE }; next[3] = { ...next[3]!, op: "read", device_id: "0123456789ab", write_id: STRANGE };
    next[4] = { ...next[4]!, op: "hold-apply" };
    await journal.record(SIGNED, "write", T0);
    watch.took(change({ audit: auditPage(next) })); await watch.idle();
    expect(watch.alarms.get().map((a) => [a.id, a.text])).toEqual([["stranger:" + STRANGE, "An action was recorded in your Phone Safari's name that it did not take."]]);
    expect([await state.floor(), await seqOf()]).toEqual([2, 7]);
  });

  // W7's Task 50 (the whole-branch review's seat G, answer 3; C2.4, C3.1): a
  // chat opened with no hold names a `write_id` in its record since, so one
  // that this browser did not open is a stranger's like any other write, and
  // its own opening, journaled before it was signed, raises nothing. A record
  // of an opening that names no id, as hera wrote them before, is held to
  // nothing.
  it("aChatOpenedInThisDevicesNameThatItDidNotOpenRaisesItsAlarm", async () => {
    watch.took(change({ audit: auditPage(await chain(1, 2)), roster: [dev(OWN, { name: "Phone Safari" })] })); await watch.idle();     // the floor is 2
    const next = (await chain(3, 5)).map((r) => ({ ...r, op: "chat", device_id: OWN }));
    next[0] = { ...next[0]!, write_id: SIGNED }; next[1] = { ...next[1]!, write_id: STRANGE };
    await journal.record(SIGNED, "write", T0);
    watch.took(change({ audit: auditPage(next) })); await watch.idle();
    expect(watch.alarms.get().map((a) => a.id)).toEqual(["stranger:" + STRANGE]);
    expect([await state.floor(), await seqOf()]).toEqual([2, 5]);
  });

  it("aWriteAnotherTabSignedRaisesNone", async () => {
    await take({ audit: auditPage(await chain(1, 2)) });
    // Another tab of the browser signs the write: its journal is the one database's (7.8).
    const other = await openDb(factory);
    await new Journal(other).record(SIGNED, "write", T0);
    await take({ audit: auditPage((await chain(3, 3)).map((r) => ({ ...r, op: "more", device_id: OWN, write_id: SIGNED }))) });
    expect([standing(), await seqOf()]).toEqual([[], 3]);
  });

  // The first review of W7's Task 8 (C2.4): the ids of this device's own
  // records are served to whoever holds its key, and the journal keeps every
  // one of them. So an id vouches only for a record that names it as what
  // this browser signed it as: an answer's id under a router approval, and a
  // write's id under an answer, each raise the stranger's alarm.
  it("aWriteUnderAnIdThisDeviceSignedAsAnAnswersRaisesItsAlarmAndAnAnswerUnderAWritesToo", async () => {
    const MARKED = "cccccccc-0000-4000-8000-000000000003";
    watch.took(change({ audit: auditPage(await chain(1, 2)), roster: [dev(OWN, { name: "Phone Safari" })] })); await watch.idle();     // the floor is 2
    await journal.record(SIGNED, "answer", T0); await journal.record(MARKED, "write", T0);
    const next = (await chain(3, 8)).map((r) => ({ ...r, device_id: OWN }));
    // What this browser signed: an answer, its hold, and a Mark read. Then what it did not: a router approval under the answer's id, and an
    // answer under the mark's id; and the answer's id as a write's in another device's name, which is no record of this device's.
    next[0] = { ...next[0]!, op: "answer", answer_id: SIGNED }; next[1] = { ...next[1]!, op: "hold-place", answer_id: SIGNED };
    next[2] = { ...next[2]!, op: "read", write_id: MARKED };
    next[3] = { ...next[3]!, op: "router-approve", write_id: SIGNED }; next[4] = { ...next[4]!, op: "answer", answer_id: MARKED };
    next[5] = { ...next[5]!, op: "read", device_id: "0123456789ab", write_id: SIGNED };
    watch.took(change({ audit: auditPage(next) })); await watch.idle();
    const line = "An action was recorded in your Phone Safari's name that it did not take.";
    expect(watch.alarms.get().map((a) => [a.id, a.text])).toEqual([["stranger:" + SIGNED, line], ["stranger:" + MARKED, line]]);
    expect([await state.floor(), await seqOf()]).toEqual([2, 8]);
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
    expect(standing()).toEqual([["stranger:" + STRANGE, "An action was recorded in your this browser's name that it did not take."]]);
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

  // W7's Task 28 (the plan's decision 11). hera reads an audit page's
  // records and its head together, and says `more` where records follow the
  // page's (C2.4): so a page that says none follow and whose records stop
  // short of its head is not one hera serves. It is a break at the record
  // after the last one verified, of which hera served nothing: the break's
  // own alarm and line, the checkpoint where it stood, and nothing verified
  // of that page, the records that did link among it.
  it("aPageThatStopsShortOfItsHeadWithNoMoreIsABreak", async () => {
    const records = await chain(1, 6);
    const short = auditPage(records.slice(0, 2), { head: 4 });
    await sync({ audit: short, serverTime: SERVED });
    expect(watch.alarms.get()).toEqual([chainBroken(3, formatWireTime(T0))]);
    expect(standing()).toEqual([["chain:3", "The audit chain broke at record 3."]]);
    expect([await state.checkpoint(), await state.verifiedAtMs(), await watch.auditAfter()]).toEqual([START, null, { seq: 0, verified: false }]);
    // As after any break: its alarm, and the floor its page wrote as this browser's first.
    expect(await auditKeys()).toEqual(["alarm:chain:3", "floor"]);
    // The next sync asks the same records, and the same page raises nothing new.
    await clock.advance(1_000);
    await sync({ audit: short, serverTime: SERVED });
    expect(watch.alarms.get()).toEqual([chainBroken(3, formatWireTime(T0))]);
    expect(await seqOf()).toBe(0);
    // Where hera then serves the rest, the chain goes on from the checkpoint as it stood, under the alarm that stands.
    await sync({ audit: auditPage(records.slice(0, 4)), serverTime: SERVED });
    expect([await state.checkpoint(), await state.verifiedAtMs(), await watch.auditAfter()]).toEqual([{ seq: 4, hash: records[3]!.hash }, SERVED_MS, { seq: 4, verified: true }]);
    expect(ids()).toEqual(["chain:3"]);
    // A page with no record at all under a head past the checkpoint stops short at the record after the checkpoint.
    await sync({ audit: auditPage([], { head: 6 }), serverTime: formatWireTime(SERVED_MS + 1_000) });
    expect([ids(), await state.checkpoint(), await state.verifiedAtMs()]).toEqual([["chain:3", "chain:5"], { seq: 4, hash: records[3]!.hash }, SERVED_MS]);
    expect(await watch.auditAfter()).toEqual({ seq: 4, verified: false });
  });

  // After a prune past the checkpoint the check goes on from the base, and a
  // page that then stops short raises both alarms and keeps the old
  // checkpoint, as a break after the prune does.
  it("aPageThatStopsShortAfterAPruneRaisesBothAlarmsAndKeepsTheOldCheckpoint", async () => {
    const kept = { seq: 1, hash: A1.h1 };
    await state.commit({ checkpoint: kept, raise: [] });
    const base = { seq: 500, hash: "b".repeat(64) };
    await sync({ audit: auditPage(await chain(501, 502, base), { head: 504, base }), serverTime: SERVED });
    expect(standing()).toEqual([["chain:1", L.auditPrunedPastCheckpoint(1)], ["chain:503", L.auditChainBroke(503)]]);
    expect([await state.checkpoint(), await state.verifiedAtMs()]).toEqual([kept, null]);
  });

  // Two windows are served the same short page (7.8). Each one's check finds
  // the break; the store keeps the alarm of the window whose check committed
  // first, and the other's is passed over by its id (the fix wave's X1): one
  // alarm, raised once, at the first window's time, in both windows.
  it("twoWindowsRaiseItOnce", async () => {
    const other = watchOver(await openDb(factory));
    await other.start();
    expect([await seqOf(), await seqOf(other)]).toEqual([0, 0]);
    const short = auditPage(await chain(1, 2), { head: 4 });
    await take({ audit: short }, other);
    await clock.advance(1_000);
    await take({ audit: short });
    const raised = [chainBroken(3, formatWireTime(T0))];
    expect([await state.standing(), watch.alarms.get(), other.alarms.get()]).toEqual([raised, raised, raised]);
    expect([await auditKeys(), await watch.auditAfter(), await other.auditAfter(), faults]).toEqual([["alarm:chain:3", "floor"], { seq: 0, verified: false }, { seq: 0, verified: false }, []]);
    // And where the two checks cross: a window whose check began first, read
    // the checkpoint before the other's commit, and commits after it. The
    // alarm kept is the other's, whose check committed, at that check's time.
    const third = await openDb(new IDBFactory());
    const slow = new HeldState(third);
    const a = watchOver(third), b = watchOver(third, slow);
    await a.start();
    await b.start();
    const reached = slow.hold("afterCheckpoint");
    b.took(change({ audit: short }));
    await reached;
    await clock.advance(1_000);
    await take({ audit: short }, a);
    slow.release();
    await b.idle();
    const crossed = [chainBroken(3, formatWireTime(T0 + 2_000))];
    expect([await new SecurityState(third).standing(), a.alarms.get(), b.alarms.get(), faults]).toEqual([crossed, crossed, crossed, []]);
  });

  // What the rule leaves alone: a page whose last record is its head; a page
  // that stops short of its head and says more follow, which is how hera
  // serves an audit past 1,000 records; a page with no record whose head is
  // the checkpoint; and a short page under a checkpoint that another window
  // has brought to that page's head meanwhile, the browser having verified
  // every record the page left out.
  it("aPageThatReachesItsHeadRaisesNothing", async () => {
    const records = await chain(1, 8);
    await sync({ audit: auditPage([]), serverTime: SERVED });
    await sync({ audit: auditPage(records.slice(0, 2)), serverTime: SERVED });
    await sync({ audit: auditPage(records.slice(2, 4), { head: 6, more: true }) });
    expect([standing(), await watch.auditAfter(), await state.verifiedAtMs()]).toEqual([[], { seq: 4, verified: true }, SERVED_MS]);
    await sync({ audit: auditPage(records.slice(4, 6)), serverTime: formatWireTime(SERVED_MS + 1_000) });
    await sync({ audit: auditPage([], { head: 6 }), serverTime: formatWireTime(SERVED_MS + 2_000) });
    expect([standing(), await watch.auditAfter(), await state.verifiedAtMs()]).toEqual([[], { seq: 6, verified: true }, SERVED_MS + 2_000]);
    // This window is asked from 6 and served a page that stops at 7 under a head of 8; another window verifies to 8 before its check.
    const other = watchOver(await openDb(factory));
    await other.start();
    expect([await seqOf(), await seqOf(other)]).toEqual([6, 6]);
    await take({ audit: auditPage(records.slice(6, 8)), serverTime: formatWireTime(SERVED_MS + 3_000) }, other);
    await take({ audit: auditPage(records.slice(6, 7), { head: 8 }), serverTime: formatWireTime(SERVED_MS + 4_000) });
    expect([standing(), standing(other), await state.standing(), await watch.auditAfter(), faults]).toEqual([[], [], [], { seq: 8, verified: true }, []]);
  });

  // The case the id of its own is for (the mid-stream ruling M2): a prune
  // past checkpoint 10 whose remainder breaks keeps the checkpoint at 10
  // under `chain:10`, a break by its kind. An audit that then ends below 10
  // is a rewind at the same record: it is raised and shown beside the break.
  // The break's acknowledgement takes the break's alarm alone, and the
  // rewind's does nothing (J51): the rewind stands and the checkpoint stays.
  it("aRewindAtARecordWhoseBreakIsKeptIsRaisedBesideItAndStands", async () => {
    await state.commit({ checkpoint: { seq: 10, hash: "a".repeat(64) }, raise: [] });
    const base = { seq: 500, hash: "b".repeat(64) };
    const remainder = (await chain(501, 502, base)).map((r) => (r.seq === 502 ? { ...r, hash: "cd".repeat(32) } : r));
    await take({ audit: auditPage(remainder, { head: 502, base }) });
    expect([watch.alarms.get().map((a) => [a.id, a.kind]), await seqOf()]).toEqual([[["chain:10", "chainBroken"], ["chain:502", "chainBroken"]], 10]);
    await take({ audit: auditPage([], { head: 3 }) });
    expect(watch.alarms.get().map((a) => [a.id, a.kind])).toEqual([["chain:10", "chainBroken"], ["chain:502", "chainBroken"], ["rewind:10", "chainRewound"]]);
    await watch.acknowledge("chain:10");
    await watch.acknowledge("rewind:10");
    expect([ids(), await seqOf()]).toEqual([["chain:502", "rewind:10"], 10]);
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

  // The store's part is state.test.ts's (aRewindTakesNoAcknowledgement):
  // these are its lines on the sync that follows the press. Nothing was
  // reset, so the engine asks from the checkpoint still, and a page that ends
  // before it finds the same rewind and verifies nothing (J51).
  it("aRewindsAlarmTakesNoAcknowledgementAndTheNextPageVerifiesNothing", async () => {
    await state.commit({ checkpoint: { seq: 905, hash: A1.h2 }, raise: [] });
    await take({ audit: auditPage([], { head: 3 }) });
    expect([ids(), await seqOf()]).toEqual([["rewind:905"], 905]);
    await watch.acknowledge("rewind:905");
    expect([ids(), await seqOf()]).toEqual([["rewind:905"], 905]);
    const first = await chain(1, 1);
    await take({ audit: auditPage(first), serverTime: SERVED });
    expect([await state.checkpoint(), await state.verifiedAtMs(), ids()]).toEqual([{ seq: 905, hash: A1.h2 }, null, ["rewind:905"]]);
  });

  // The audit regrown past the checkpoint under a standing rewind (J51; the
  // coordinator's second rulings of 2026-11-23): its records link on from
  // the checkpoint, and are still not written as verified. No checkpoint and
  // no verified time is kept of the page, and the engine is told that
  // nothing was verified, so that it asks no further page of that sync.
  it("underAStandingRewindAPageThatLinksOnIsNotWrittenAsVerified", async () => {
    // The first page, verified to its head.
    await take({ audit: auditPage(await chain(1, 2)), serverTime: "2026-11-07T22:19:05.000Z" });
    await take({ audit: auditPage([], { head: 1 }) });
    expect(ids()).toEqual(["rewind:2"]);
    await take({ audit: auditPage(await chain(3, 4)), serverTime: SERVED });
    expect([ids(), (await state.checkpoint()).seq, await state.verifiedAtMs(), await watch.auditAfter(), faults])
      .toEqual([["rewind:2"], 2, parseWireTime("2026-11-07T22:19:05.000Z"), { seq: 2, verified: false }, []]);
  });

  // THE RULE (J51, which replaces the residual round's E11). A rewound
  // audit's alarm takes no acknowledgement: nothing deletes the checkpoint,
  // so no sync verifies the audit from its base, and the answers John gave
  // from this browser whose rows the journal let go after 30 days
  // (journal.ts) are never held to it again. None reads as a stranger's: the
  // false alarms that the reference's rule cost are gone. What stands in
  // their place is the one alarm, which says the checks have stopped, until
  // a new pairing empties the store.
  it("underARewindNoneOfThisBrowsersOwnOldAnswersIsRaised", async () => {
    // The first page ever: an empty audit, so the floor is 0.
    await sync({ audit: auditPage([]), roster: [dev(OWN)], serverTime: servedNow() });
    // John answers three times from this browser: hera's records 1 to 3. Record 4 is another device's.
    const records = [...(await ownAnswers(1, 3, 0)), ...(await chain(4, 4))];
    await sync({ audit: auditPage(records), serverTime: servedNow() });
    expect([standing(), (await state.checkpoint()).seq, await state.floor()]).toEqual([[], 4, 0]);
    // 40 days on, a sync verifies the audit to its head and the journal's prune takes the three rows.
    await clock.advance(40 * DAY);
    await sync({ audit: auditPage([], { head: 4 }), serverTime: servedNow() });
    expect(await journal.holding([idOf(1), idOf(2), idOf(3)])).toEqual(new Set());
    // hera's store is restored from a backup one record short.
    await sync({ audit: auditPage([], { head: 3 }), serverTime: servedNow() });
    expect(ids()).toEqual(["rewind:4"]);
    await watch.acknowledge("rewind:4");
    // The press took nothing and wrote nothing: the alarm stands, and the store keeps its checkpoint with the rest.
    expect([ids(), await seqOf(), await auditKeys()]).toEqual([["rewind:4"], 4, ["acknowledged", "alarm:rewind:4", "checkpoint", "floor", "verified_at"]]);
    // The engine asks from 4 still, and hera has nothing after it: no record is served again, and none is raised.
    await sync({ audit: auditPage([], { head: 3 }), serverTime: servedNow() });
    await sync({ audit: auditPage([], { head: 3 }), serverTime: servedNow() });
    expect([ids(), await strangersKept(), await watch.auditAfter(), await state.floor(), faults]).toEqual([["rewind:4"], [], { seq: 4, verified: false }, 0, []]);
  });

  // The four orders below are the adversarial ones of the residual round's
  // last re-review (its probes N1, N2, N3 and the earlier O16): in each,
  // hera's audit is restored, and hera then writes a record anew in this
  // device's name, which it never signed. Under the reference's rule each
  // ended with that stranger raised among false alarms for John's own old
  // answers. Under J51 each ends the same way: the rewind's alarm stands,
  // whatever is pressed, no checkpoint and no verified time is written,
  // nothing is called verified, and no alarm is raised falsely or missed
  // silently, since the one that stands says the checks have stopped. In
  // each, records 1 to 400 are answers John gave from this browser, verified,
  // their rows gone from the journal, and the floor is 0; and every page
  // after the first restore is what hera serves a browser that asks from its
  // checkpoint, 400: no record, and the head as it then stands.

  // N1, one window and no race: a second restore, from an older backup, to a
  // head below the first one's.
  it("afterASecondRestoreFromAnOlderBackupTheRewindStandsAndNothingIsVerified", async () => {
    await verifiedAndPruned(400);
    // The first restore, to record 302, seen at once; the press does nothing.
    await sync({ audit: auditPage([], { head: 302 }), serverTime: servedNow() });
    await watch.acknowledge("rewind:400");
    // The audit regrows to record 380.
    await sync({ audit: auditPage([], { head: 380 }), serverTime: servedNow() });
    // The second restore, to record 250; hera then writes records 251 to 260
    // anew, 255 in this device's name, which never signed it.
    await sync({ audit: auditPage([], { head: 250 }), serverTime: servedNow() });
    await sync({ audit: auditPage([], { head: 260 }), serverTime: servedNow() });
    expect([ids(), await strangersKept(), (await state.checkpoint()).seq, await state.floor(), await watch.auditAfter(), faults])
      .toEqual([["rewind:400"], [], 400, 0, { seq: 400, verified: false }, []]);
  });

  // N2, two windows: hera is restored twice, and the second window's check,
  // served the lower head, has read the checkpoint when John presses the
  // rewind's alarm in the first, and commits after it.
  it("aSecondWindowsLateCheckUnderARewindRaisesNothingNewAndVerifiesNothing", async () => {
    const slow = new HeldState(await openDb(factory));
    const b = watchOver(await openDb(factory), slow);
    await b.start();
    await verifiedAndPruned(400);
    // The first restore, to record 380, found by the first window.
    await sync({ audit: auditPage([], { head: 380 }), serverTime: servedNow() });
    expect(ids()).toEqual(["rewind:400"]);
    // The second, to record 350: the second window is served that head, has read the checkpoint 400, and waits.
    await b.auditAfter();
    const reached = slow.hold("afterCheckpoint");
    b.took(change({ audit: auditPage([], { head: 350 }), serverTime: servedNow() }));
    await reached;
    await watch.acknowledge("rewind:400");
    slow.release();
    await b.idle();
    expect([ids(), ids(b), (await state.checkpoint()).seq]).toEqual([["rewind:400"], ["rewind:400"], 400]);
    // hera writes records 351 to 360 anew, 355 in this device's name.
    await sync({ audit: auditPage([], { head: 360 }), serverTime: servedNow() });
    expect([ids(), await strangersKept(), (await state.checkpoint()).seq, await state.floor(), await watch.auditAfter(), faults])
      .toEqual([["rewind:400"], [], 400, 0, { seq: 400, verified: false }, []]);
  });

  // O16, two windows: the second window's page of records 401 to 410, which
  // hera served before its restore, is committed after the first window
  // raised the rewind. Its records link on from record 400, and under the
  // standing alarm the commit puts neither its checkpoint nor its verified
  // time (state.ts): no `rewind:410` is ever raised, and the one alarm that
  // stands is the sign that the checks have stopped.
  it("aPageServedBeforeTheRestoreWritesNoCheckpointUnderTheStandingRewind", async () => {
    const slow = new HeldState(await openDb(factory));
    const b = watchOver(await openDb(factory), slow);
    await b.start();
    await verifiedAndPruned(400);
    const verified = await state.verifiedAtMs();
    // The second window's page, served before the restore: its check has read the checkpoint 400, and waits.
    await b.auditAfter();
    const reached = slow.hold("afterCheckpoint");
    b.took(change({ audit: auditPage(await chain(401, 410)), serverTime: formatWireTime(clock.now() + 1_000) }));
    await reached;
    // The restore, to record 300, found by the first window; the press does nothing.
    await sync({ audit: auditPage([], { head: 300 }), serverTime: servedNow() });
    await watch.acknowledge("rewind:400");
    expect((await state.checkpoint()).seq).toBe(400);
    slow.release();
    await b.idle();
    expect([ids(), ids(b), (await state.checkpoint()).seq, await b.auditAfter()]).toEqual([["rewind:400"], ["rewind:400"], 400, { seq: 400, verified: false }]);
    expect(await state.verifiedAtMs()).toBe(verified);
    // hera has written records 301 to 350 anew since its restore, 310 in
    // this device's name. The same restore, under the same checkpoint.
    await sync({ audit: auditPage([], { head: 350 }), serverTime: servedNow() });
    expect([ids(), await strangersKept(), (await state.checkpoint()).seq, await state.floor(), await watch.auditAfter(), faults])
      .toEqual([["rewind:400"], [], 400, 0, { seq: 400, verified: false }, []]);
  });

  // N3, one window: a second, deeper restore, which came before John's press
  // on the first one's alarm with no sync between.
  it("aDeeperRestoreUnderAStandingRewindIsNoNewAlarmAndVerifiesNothing", async () => {
    await verifiedAndPruned(400);
    await sync({ audit: auditPage([], { head: 380 }), serverTime: servedNow() });
    await watch.acknowledge("rewind:400");
    // hera had been restored again meanwhile, to record 350.
    await sync({ audit: auditPage([], { head: 350 }), serverTime: servedNow() });
    // hera then writes records 351 to 360, 355 in this device's name.
    await sync({ audit: auditPage([], { head: 360 }), serverTime: servedNow() });
    expect([ids(), await strangersKept(), (await state.checkpoint()).seq, await state.floor(), await watch.auditAfter(), faults])
      .toEqual([["rewind:400"], [], 400, 0, { seq: 400, verified: false }, []]);
  });

  // A restore to a head BELOW this browser's floor (a backup older than the
  // browser's first checked page): one window, one restore, no race. Under
  // the reference's rule the verification from the base passed record 355,
  // written anew at or below the floor in this device's name and never
  // signed by it, as verified, with no alarm. What holds now (J51): record
  // 355 is neither raised nor passed as verified, the browser's checks
  // having stopped under an alarm that says so, until a new pairing.
  it("afterARestoreBelowTheFloorTheRewindStandsAndNoRecordIsCalledVerified", async () => {
    // The first page this browser checks: hera's audit stands at record 380 already, so the floor is 380.
    const old = await chain(1, 380);
    await sync({ audit: auditPage(old), roster: [dev(OWN)], serverTime: servedNow() });
    expect([await state.floor(), (await state.checkpoint()).seq]).toEqual([380, 380]);
    // John answers from this browser: records 381 to 400, verified to the head.
    await sync({ audit: auditPage(await ownAnswers(381, 400, 0)), serverTime: servedNow() });
    expect([ids(), (await state.checkpoint()).seq]).toEqual([[], 400]);
    // hera's store is restored to record 350, and hera writes records 351 to
    // 360 anew, 355 in this device's name, which never signed it: the browser
    // asks from 400 and is served no record, under a head of 360.
    await sync({ audit: auditPage([], { head: 360 }), serverTime: servedNow() });
    expect(ids()).toEqual(["rewind:400"]);
    await watch.acknowledge("rewind:400");
    await sync({ audit: auditPage([], { head: 360 }), serverTime: servedNow() });
    expect([ids(), await strangersKept(), await watch.auditAfter(), await state.floor(), (await state.checkpoint()).seq, faults])
      .toEqual([["rewind:400"], [], { seq: 400, verified: false }, 380, 400, []]);
    // The control: the audit grown to 390, another page of no record under the same alarm.
    await sync({ audit: auditPage([], { head: 390 }), serverTime: servedNow() });
    expect([ids(), await strangersKept(), await watch.auditAfter(), await state.floor(), (await state.checkpoint()).seq, faults])
      .toEqual([["rewind:400"], [], { seq: 400, verified: false }, 380, 400, []]);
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

// John's J50 of 2026-11-23, "Adopt it, and list it" (W7's Task 47; C2.4).
// Until he acknowledges a break all is as built: the alarm stands and the
// checkpoint does not move. His Acknowledge makes the broken record, its seq
// and its hash as hera served it, the checkpoint: the next page is verified
// from it and held to the journal, and a record that does not link on is a
// break of its own. A prune's alarm, which shares the break's kind and id,
// adopts nothing. A break with nothing to adopt, a page that stopped short
// or a record whose hash is in another spelling, is noted and raised again
// at the next sync while the fault is found (the plan's decision 23; John's
// J57). And the alarms acknowledged in the last 30 days are held in a cell
// of their own, for Health.
describe("an acknowledged break is adopted, and what was acknowledged is listed (J50)", () => {
  const ADOPTED = { seq: 2, hash: "ab".repeat(32) };

  // The ids of the alarms the watch's cell lists as acknowledged, in its order.
  function listed(of: SecurityWatch = watch): string[] {
    return of.acknowledged.get().map((alarm) => alarm.id);
  }

  // The staging of aBreakRaisesItsAlarmOnceAndKeepsTheCheckpoint, acknowledged: record 2 of three carries a hash that links from nothing.
  async function aBreakAtRecordTwoAdopted(): Promise<void> {
    const records = await chain(1, 3); records[1] = { ...records[1]!, hash: ADOPTED.hash };
    await take({ audit: auditPage(records) });
    expect([ids(), await seqOf()]).toEqual([["chain:2"], 0]);
    await watch.acknowledge("chain:2");
    expect([ids(), await seqOf(), await state.checkpoint()]).toEqual([[], 2, ADOPTED]);
  }

  it("anAcknowledgedBreakIsAdoptedAndTheNextPageIsVerifiedFromIt", async () => {
    await aBreakAtRecordTwoAdopted();
    // Records that link on from the adopted hash.
    await take({ audit: auditPage(await chain(3, 4, ADOPTED)), serverTime: SERVED });
    expect([ids(), (await state.checkpoint()).seq, await state.verifiedAtMs()]).toEqual([[], 4, SERVED_MS]);
    expect([await watch.auditAfter(), faults]).toEqual([{ seq: 4, verified: true }, []]);
  });

  it("aSecondBreakPastAnAdoptedOneRaisesAnAlarmOfItsOwn", async () => {
    await aBreakAtRecordTwoAdopted();
    // The page hera would serve: record 3 links from record 2's true hash, and not from the one adopted.
    const [third] = await chain(3, 3);
    await take({ audit: auditPage([third!]) });
    expect([ids(), await seqOf()]).toEqual([["chain:3"], 2]);
    expect(watch.alarms.get()[0]!.adopt).toEqual({ seq: 3, hash: third!.hash });
    await watch.acknowledge("chain:3");
    expect([ids(), await state.checkpoint()]).toEqual([[], { seq: 3, hash: third!.hash }]);
    await take({ audit: auditPage(await chain(4, 4)), serverTime: SERVED });
    expect([ids(), (await state.checkpoint()).seq, await state.verifiedAtMs(), listed(), faults]).toEqual([[], 4, SERVED_MS, ["chain:2", "chain:3"], []]);
  });

  it("afterAnAdoptionAStrangerPastTheBreakIsRaised", async () => {
    // A first page of no record, so that the floor is 0.
    await take({ audit: auditPage([]) });
    expect(await state.floor()).toBe(0);
    await aBreakAtRecordTwoAdopted();
    const next = (await chain(3, 5, ADOPTED)).map((r) => (r.seq === 4 ? { ...r, device_id: OWN, answer_id: STRANGE } : r));
    await take({ audit: auditPage(next) });
    expect([ids(), await seqOf()]).toEqual([["stranger:" + STRANGE], 5]);
  });

  it("aPrunesAcknowledgementMovesNothing", async () => {
    // The staging of aPrunePastTheCheckpointRaisesItsAlarmAndStoresTheCheckpointOfTheBase.
    const base = { seq: 500, hash: "b".repeat(64) };
    await state.commit({ checkpoint: { seq: 10, hash: "a".repeat(64) }, raise: [] });
    await take({ audit: auditPage([], { head: 500, base }), serverTime: SERVED });
    expect([ids(), watch.alarms.get()[0]!.adopt, await state.checkpoint()]).toEqual([["chain:10"], null, { seq: 500, hash: base.hash }]);
    await watch.acknowledge("chain:10");
    expect([ids(), listed(), await state.checkpoint()]).toEqual([[], ["chain:10"], { seq: 500, hash: base.hash }]);
  });

  it("aPageThatStoppedShortCarriesNothingToAdopt", async () => {
    // Task 28's page: no more follow, and its last record stops short of its head. hera served no record 3.
    await sync({ audit: auditPage(await chain(1, 2), { head: 4 }), serverTime: SERVED });
    expect(watch.alarms.get().map((alarm) => [alarm.id, alarm.adopt])).toEqual([["chain:3", null]]);
    await watch.acknowledge("chain:3");
    expect([ids(), await state.checkpoint(), await state.verifiedAtMs()]).toEqual([[], START, null]);
  });

  it("anAcknowledgedShortPageIsRaisedAgainWhileItIsFoundAndTheChecksGoOnOnceItIsGone", async () => {
    const short = auditPage(await chain(1, 2), { head: 4 });
    await take({ audit: short });
    expect(ids()).toHaveLength(1);
    const [id = ""] = ids();
    expect([id, await seqOf()]).toEqual(["chain:3", 0]);
    await watch.acknowledge(id);
    expect([ids(), listed(), await seqOf()]).toEqual([[], [id], 0]);
    // The same page again: the alarm stands again, and the checks are not said to go on.
    await clock.advance(1_000);
    await take({ audit: short });
    expect([ids(), watch.acknowledged.get(), await watch.auditAfter()]).toEqual([[id], [], { seq: 0, verified: false }]);
    // It is the alarm as raised now, over the one record kept under its id.
    expect([watch.alarms.get()[0]!.raised_at, (await auditKeys()).filter((key) => String(key).startsWith("alarm:"))]).toEqual([formatWireTime(T0 + 1_000), ["alarm:" + id]]);
    await watch.acknowledge(id);
    // The audit served whole: with the fault gone nothing is raised, and the verification goes on.
    await take({ audit: auditPage(await chain(1, 4)), serverTime: SERVED });
    expect([ids(), (await state.checkpoint()).seq, await state.verifiedAtMs(), listed(), faults]).toEqual([[], 4, SERVED_MS, [id], []]);
  });

  it("aBreakWhoseHashIsInAnotherSpellingIsRaisedAgainAfterItsAcknowledgement", async () => {
    const records = await chain(1, 2); records[1] = { ...records[1]!, hash: records[1]!.hash.toUpperCase() };
    await take({ audit: auditPage(records) });
    expect(watch.alarms.get().map((alarm) => [alarm.id, alarm.adopt])).toEqual([["chain:2", null]]);
    await watch.acknowledge("chain:2");
    expect([ids(), await seqOf()]).toEqual([[], 0]);
    await take({ audit: auditPage(records) });
    expect(ids()).toEqual(["chain:2"]);
    await watch.acknowledge("chain:2");
    await take({ audit: auditPage(await chain(1, 2)), serverTime: SERVED });
    expect([ids(), (await state.checkpoint()).seq]).toEqual([[], 2]);
  });

  it("aPrunesAlarmIsNotRaisedAgainAfterItsAcknowledgement", async () => {
    // The staging of aBreakAfterThePruneRaisesBothAlarmsAndKeepsTheOldCheckpoint: record 501 does not link to the base's hash.
    const base = { seq: 500, hash: "b".repeat(64) };
    await state.commit({ checkpoint: { seq: 10, hash: "a".repeat(64) }, raise: [] });
    const page = auditPage(await chain(501, 501), { head: 501, base });
    await take({ audit: page, serverTime: SERVED });
    expect(ids()).toEqual(["chain:10", "chain:501"]);
    await watch.acknowledge("chain:10");
    // The same page again: the prune's id is passed over as built, and the break it found stands as it stood.
    await take({ audit: page, serverTime: SERVED });
    expect([ids(), await seqOf()]).toEqual([["chain:501"], 10]);
  });

  // The plan's decision 21, stated as built and not mended: a break and a
  // prune share the id `chain:<seq>`, so for the 30 days an acknowledged
  // break's record is kept, a prune past the checkpoint it adopted has that
  // record's id and raises nothing. The check goes on from the base all the
  // same.
  it("aPrunePastAnAdoptedCheckpointIsPassedOverWhileTheBreaksRecordIsKept", async () => {
    const [eleventh] = await chain(11, 11);
    await state.commit({ checkpoint: { seq: 11, hash: eleventh!.hash }, raise: [] });
    const twelfth = { ...(await chain(12, 12))[0]!, hash: "cd".repeat(32) };
    await take({ audit: auditPage([twelfth]) });
    expect(ids()).toEqual(["chain:12"]);
    await watch.acknowledge("chain:12");
    expect([ids(), await state.checkpoint()]).toEqual([[], { seq: 12, hash: "cd".repeat(32) }]);
    const base = { seq: 500, hash: "b".repeat(64) };
    await take({ audit: auditPage([], { head: 500, base }), serverTime: SERVED });
    expect([ids(), await state.checkpoint(), listed()]).toEqual([[], base, ["chain:12"]]);
  });

  it("theAcknowledgedAlarmsAreShownAtTheStartAfterEachCheckAndAfterAnAcknowledgement", async () => {
    expect(watch.acknowledged.get()).toEqual([]);
    const raised = formatWireTime(T0 - DAY);
    await state.commit({ raise: [chainBroken(7, raised), chainBroken(8, raised), chainBroken(9, raised), chainBroken(10, raised)] });
    await state.acknowledge("chain:7", formatWireTime(T0 - 60_000));
    // At the start: what the store keeps as acknowledged in the last 30 days, beside what stands.
    const fresh = watchOver(await openDb(factory));
    expect(fresh.acknowledged.get()).toEqual([]);
    await fresh.start();
    expect([ids(fresh), listed(fresh)]).toEqual([["chain:10", "chain:8", "chain:9"], ["chain:7"]]);
    expect(fresh.acknowledged.get()).toEqual([{ ...chainBroken(7, raised), acknowledged_at: formatWireTime(T0 - 60_000) }]);
    // After an acknowledgement: the alarm leaves the one cell and heads the other, the later acknowledged first.
    await clock.advance(1_000);
    await fresh.acknowledge("chain:9");
    expect([ids(fresh), listed(fresh)]).toEqual([["chain:10", "chain:8"], ["chain:9", "chain:7"]]);
    // After each check: what John acknowledged in another window shows here at this window's next change.
    expect(listed()).toEqual([]);
    await take({});
    expect([ids(), listed()]).toEqual([["chain:10", "chain:8"], ["chain:9", "chain:7"]]);
    await clock.advance(1_000);
    await watch.acknowledge("chain:8");
    expect(listed(fresh)).toEqual(["chain:9", "chain:7"]);
    await take({}, fresh);
    expect([ids(fresh), listed(fresh)]).toEqual([["chain:10"], ["chain:8", "chain:9", "chain:7"]]);
    // A change that leaves the list as it stands tells no listener of it.
    const held = fresh.acknowledged.get();
    let told = 0;
    fresh.acknowledged.subscribe(() => { told += 1; });
    await take({}, fresh);
    expect([fresh.acknowledged.get() === held, told, faults]).toEqual([true, 0, []]);
  });

  it("aStoppedWatchListsNone", async () => {
    await state.commit({ raise: [chainBroken(7, formatWireTime(T0)), chainBroken(8, formatWireTime(T0))] });
    await take({});
    await watch.acknowledge("chain:7");
    expect([ids(), listed()]).toEqual([["chain:8"], ["chain:7"]]);
    watch.stop();
    expect([watch.alarms.get(), watch.acknowledged.get()]).toEqual([[], []]);
    // Nothing is acknowledged or listed once it has stopped; and a revoked change stops a watch the same way.
    await watch.acknowledge("chain:8");
    expect([watch.acknowledged.get(), (await state.standing()).map((alarm) => alarm.id)]).toEqual([[], ["chain:8"]]);
    const other = watchOver(await openDb(factory));
    await other.start();
    expect(listed(other)).toEqual(["chain:7"]);
    await take({ revoked: true }, other);
    expect([other.alarms.get(), other.acknowledged.get(), faults]).toEqual([[], [], []]);
  });
});
