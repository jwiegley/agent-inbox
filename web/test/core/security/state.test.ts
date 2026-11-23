// What the store `audit` keeps (the design's 7.3): the audit's checkpoint,
// the journal's floor, the time of the last audit verified to its head, the
// devices this browser acknowledged, and the device's alarms, each write one
// transaction. A test in a block named for a Swift file is that file's test
// translated; the others are this client's own. Every test has a database of
// its own.
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import { chainBroken, chainPruned, chainRewound, newDevice, stranger } from "../../../src/core/security/alarms";
import type { DeviceAlarm } from "../../../src/core/security/alarms";
import { START } from "../../../src/core/security/audit";
import { ALARM_KEPT_MS, SecurityState } from "../../../src/core/security/state";
import { committed, openDb, requested } from "../../../src/core/store/db";
import { formatWireTime } from "../../../src/core/wire/time";
import { T0 } from "../../support/keys";
import { A1, dev } from "../../support/security";

const LA = "America/Los_Angeles";
const DAY = 86_400_000;

let factory: IDBFactory;
let db: IDBDatabase;
let state: SecurityState;

beforeEach(async () => {
  factory = new IDBFactory();
  db = await openDb(factory);
  state = new SecurityState(db);
});

// What the store keeps under `key`.
function raw(key: string): Promise<unknown> {
  return requested(db.transaction("audit").objectStore("audit").get(key));
}

// Every key the store keeps, in the keys' order.
function keys(): Promise<IDBValidKey[]> {
  return requested(db.transaction("audit").objectStore("audit").getAllKeys());
}

// Every record the store keeps, under its key.
async function everything(): Promise<Map<IDBValidKey, unknown>> {
  const store = db.transaction("audit").objectStore("audit");
  const [kept, records] = await Promise.all([requested(store.getAllKeys()), requested<unknown[]>(store.getAll())]);
  return new Map(kept.map((key, index) => [key, records[index]]));
}

async function plant(key: string, value: unknown): Promise<void> {
  const tx = db.transaction("audit", "readwrite");
  tx.objectStore("audit").put(value, key);
  await committed(tx);
}

// The alarm, as John acknowledged it at `at`.
function acknowledgedAt(alarm: DeviceAlarm, at: string): DeviceAlarm {
  return { ...alarm, acknowledged_at: at };
}

describe("SyncEngineContractTests.swift", () => {
  it("acknowledgingTheRewindResetsTheCheckpointAndKeepsTheAlarm", async () => {   // C2.4
    await state.commit({ checkpoint: { seq: 905, hash: "ab".repeat(32) }, raise: [chainRewound(905, "2026-11-07T22:20:05.000Z")] });
    // The Swift's first acknowledgement, of a break raised before: the checkpoint stays.
    await state.commit({ raise: [chainBroken(7, "1970-01-01T00:00:00.001Z")] });
    await state.acknowledge("chain:7", "1970-01-01T00:00:00.002Z");
    expect((await state.checkpoint()).seq).toBe(905);
    // The rewind's id is its own here, where the Swift's is `chain:905` (the port ledger).
    await state.acknowledge("rewind:905", "2026-11-07T22:21:00.000Z");
    expect(await state.checkpoint()).toEqual(START);
    expect(await requested(db.transaction("audit").objectStore("audit").get("alarm:rewind:905"))).toMatchObject({ acknowledged_at: "2026-11-07T22:21:00.000Z" });
    expect(await raw("checkpoint")).toBeUndefined();
  });
});

// The alarms of the Swift's store, which are the store `audit`'s here. The
// Swift's `now` is T0; its `raise` is a commit that raises one alarm; and
// its `alarms()`, which gives the acknowledged ones with the standing, is
// the store's records under `alarm:` (`kept`), since `standing` gives those
// that stand alone.
describe("InboxStoreContractTests.swift", () => {
  // `days` days and `more` milliseconds before T0, in the wire's form.
  const ago = (days: number, more: number = 0): string => formatWireTime(T0 - days * DAY - more);

  // The Swift's sample alarm: a break of the chain, with the id and the time given.
  function alarm(id: string, raisedAt: string): DeviceAlarm {
    return { id, kind: "chainBroken", text: "The audit chain broke at record 9.", raised_at: raisedAt, acknowledged_at: null, device_id: null };
  }

  // Every alarm the store keeps, acknowledged or not, earliest raised first.
  async function kept(): Promise<DeviceAlarm[]> {
    const alarms = [...await everything()].filter(([key]) => String(key).startsWith("alarm:")).map(([, record]) => record as DeviceAlarm);
    return alarms.sort((a, b) => (a.raised_at < b.raised_at ? -1 : a.raised_at > b.raised_at ? 1 : 0));
  }

  it("alarmsKeepTheFirstAndTheirAcknowledgement", async () => {
    const first = alarm("chain:9", ago(1));
    expect(await state.commit({ raise: [first] })).toEqual([first]);
    // The same id again, of another kind, with other words and a later time: the first raising is the alarm.
    expect(await state.commit({ raise: [{ id: "chain:9", kind: "strangerAnswer", text: "again", raised_at: ago(0), acknowledged_at: null, device_id: null }] })).toEqual([]);
    const earlier = alarm("unseen:0123456789ab", ago(2));
    await state.commit({ raise: [earlier] });
    expect(await kept()).toStrictEqual([earlier, first]);
    expect(await state.standing()).toStrictEqual([earlier, first]);
    expect(await state.acknowledge("chain:9", ago(0))).toBe(true);
    // An alarm that is not kept: nothing is acknowledged, and nothing changes.
    expect(await state.acknowledge("faceid", ago(0))).toBe(false);
    const acknowledged = acknowledgedAt(first, ago(0));
    expect(await kept()).toStrictEqual([earlier, acknowledged]);
    expect(await state.standing()).toStrictEqual([earlier]);
    // Raised again once acknowledged, it stays acknowledged.
    expect(await state.commit({ raise: [first] })).toEqual([]);
    expect(await kept()).toStrictEqual([earlier, acknowledged]);
  });

  // The Swift test's lines on the alarms. Those on the time log are under
  // this name in test/core/store/timing.test.ts, and a hold is not kept
  // (the design, 7.3).
  it("holdsTimingAndAlarmsGoAfterThirtyDays", async () => {
    await state.commit({ raise: [alarm("standing", ago(400)), alarm("acknowledged-at", ago(400)), alarm("acknowledged-past", ago(1)), alarm("acknowledged-lately", ago(400))] });
    await state.acknowledge("acknowledged-at", ago(30));
    await state.acknowledge("acknowledged-past", ago(30, 1));
    await state.acknowledge("acknowledged-lately", ago(1));
    await state.prune(T0);
    // 30 days to the millisecond is kept; one millisecond more goes; an alarm that stands is kept however old.
    expect(ALARM_KEPT_MS).toBe(30 * DAY);
    expect(new Set((await kept()).map((one) => one.id))).toEqual(new Set(["standing", "acknowledged-at", "acknowledged-lately"]));
  });
});

describe("the store audit (the design's 7.3)", () => {
  it("beforeAnyWriteTheStoreReadsAsNothingKept", async () => {
    expect(await state.checkpoint()).toEqual(START);
    expect([await state.floor(), await state.verifiedAtMs(), await state.acknowledged()]).toEqual([null, null, null]);
    expect(await state.standing()).toEqual([]);
    expect(await state.acknowledge("chain:7", "2026-11-07T22:21:00.000Z")).toBe(false);
    await state.prune(T0);
    expect(await keys()).toEqual([]);
  });

  it("whatACommitGivesIsWhatTheStoreKeepsUnderTheDesignsKeys", async () => {
    const alarm = chainBroken(7, "2026-11-07T22:20:05.000Z");
    expect(await state.commit({ checkpoint: { seq: 2, hash: A1.h2 }, floor: 40, verifiedAtMs: T0, seedAcknowledged: ["aaaaaaaaaaaa", "bbbbbbbbbbbb"], raise: [alarm] }))
      .toEqual([alarm]);
    expect(await keys()).toEqual(["acknowledged", "alarm:chain:7", "checkpoint", "floor", "verified_at"]);
    expect(await state.checkpoint()).toEqual({ seq: 2, hash: A1.h2 });
    expect([await state.floor(), await state.verifiedAtMs()]).toEqual([40, T0]);
    expect(await state.acknowledged()).toEqual(new Set(["aaaaaaaaaaaa", "bbbbbbbbbbbb"]));
    expect(await state.standing()).toStrictEqual([alarm]);
    // A lower checkpoint and an earlier verified time leave both where they
    // were (the fix wave's X1: a slower tab's commit), a higher and a later
    // move both, and a commit that gives neither leaves both.
    await state.commit({ checkpoint: { seq: 1, hash: A1.h1 }, verifiedAtMs: T0 - 60_000, raise: [] });
    expect([await state.checkpoint(), await state.verifiedAtMs()]).toEqual([{ seq: 2, hash: A1.h2 }, T0]);
    const higher = { seq: 3, hash: "cd".repeat(32) };
    await state.commit({ checkpoint: higher, verifiedAtMs: T0 + 60_000, raise: [] });
    expect([await state.checkpoint(), await state.verifiedAtMs()]).toEqual([higher, T0 + 60_000]);
    await state.commit({ raise: [] });
    expect([await state.checkpoint(), await state.verifiedAtMs(), await state.floor()]).toEqual([higher, T0 + 60_000, 40]);
    // Another connection to the database, as another tab has (7.8), reads the same records.
    const other = new SecurityState(await openDb(factory));
    expect(await other.checkpoint()).toEqual(higher);
    expect(await other.commit({ raise: [alarm] })).toEqual([]);
  });

  // Two windows over one store (7.8; the fix wave's X1): what a slower tab
  // verified, or an older page's time, never takes the place of what the
  // store keeps. Only the rewind's acknowledgement, and the stores' wipe,
  // take a checkpoint back (C2.4).
  it("aCommitNeverMovesTheCheckpointOrTheVerifiedTimeBack", async () => {
    await state.commit({ checkpoint: { seq: 2, hash: A1.h2 }, verifiedAtMs: T0, raise: [] });
    await state.commit({ checkpoint: { seq: 1, hash: A1.h1 }, raise: [] });
    expect(await state.checkpoint()).toEqual({ seq: 2, hash: A1.h2 });
    // An equal seq keeps the kept record, whatever hash is given.
    await state.commit({ checkpoint: { seq: 2, hash: "cd".repeat(32) }, raise: [] });
    expect(await state.checkpoint()).toEqual({ seq: 2, hash: A1.h2 });
    await state.commit({ verifiedAtMs: T0 - 1, raise: [] });
    expect(await state.verifiedAtMs()).toBe(T0);
    await state.commit({ verifiedAtMs: T0, raise: [] });
    expect(await state.verifiedAtMs()).toBe(T0);
    // The other connection's commit, as the slower tab's: the same rule, in the store's own transaction.
    const other = new SecurityState(await openDb(factory));
    await other.commit({ checkpoint: { seq: 1, hash: A1.h1 }, verifiedAtMs: T0 - DAY, raise: [] });
    expect([await state.checkpoint(), await state.verifiedAtMs()]).toEqual([{ seq: 2, hash: A1.h2 }, T0]);
    // After a rewind's acknowledgement none is kept, and any checkpoint is kept again.
    await state.commit({ raise: [chainRewound(2, "2026-11-07T22:20:05.000Z")] });
    await state.acknowledge("rewind:2", "2026-11-07T22:21:00.000Z");
    expect(await state.checkpoint()).toEqual(START);
    await state.commit({ checkpoint: { seq: 1, hash: A1.h1 }, raise: [] });
    expect(await state.checkpoint()).toEqual({ seq: 1, hash: A1.h1 });
    // A record no call here wrote is none kept, and is written over.
    await plant("checkpoint", { seq: "905", hash: A1.h2 });
    await plant("verified_at", "then");
    await state.commit({ checkpoint: { seq: 1, hash: A1.h1 }, verifiedAtMs: T0 - DAY, raise: [] });
    expect([await state.checkpoint(), await state.verifiedAtMs()]).toEqual([{ seq: 1, hash: A1.h1 }, T0 - DAY]);
  });

  it("anAlarmIsKeptOnceWhateverComesAgain", async () => {
    const a = chainBroken(7, "2026-11-07T22:20:05.000Z");
    expect(await state.commit({ raise: [a] })).toEqual([a]);
    expect(await state.commit({ raise: [a, chainPruned(7, "2026-11-07T22:21:00.000Z")] })).toEqual([]);      // the same id
    expect((await state.standing()).map((x) => x.id)).toEqual(["chain:7"]);
    expect(await state.standing()).toStrictEqual([a]);
    // Two of one id in one commit: the first is the alarm, and the commit says so.
    const pruned = chainPruned(9, "2026-11-07T22:22:00.000Z");
    const other = stranger("0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "Mac Chrome", "2026-11-07T22:22:00.000Z");
    expect(await state.commit({ raise: [pruned, chainBroken(9, "2026-11-07T22:22:00.000Z"), other] })).toEqual([pruned, other]);
    expect(await raw("alarm:chain:9")).toStrictEqual(pruned);
    // A rewind's id is its own (the mid-stream ruling M2). At record 7, whose
    // break is kept, it is kept and shown beside it, and its acknowledgement,
    // not the break's, resets the checkpoint.
    const checkpoint = { seq: 7, hash: "ab".repeat(32) };
    const rewound = chainRewound(7, "2026-11-07T22:23:00.000Z");
    expect(await state.commit({ checkpoint, raise: [rewound, chainBroken(7, "2026-11-07T22:23:00.000Z")] })).toEqual([rewound]);
    expect((await state.standing()).map((x) => [x.id, x.kind])).toEqual([["chain:7", "chainBroken"], ["chain:9", "chainBroken"], ["stranger:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "strangerAnswer"],
      ["rewind:7", "chainRewound"]]);
    expect(await raw("alarm:rewind:7")).toStrictEqual(rewound);
    expect([await state.acknowledge("chain:7", "2026-11-07T22:24:00.000Z"), await state.checkpoint()]).toEqual([true, checkpoint]);
    expect([await state.acknowledge("rewind:7", "2026-11-07T22:25:00.000Z"), await state.checkpoint()]).toEqual([true, START]);
    // Nor does an acknowledged rewind silence a later break, or a prune, at the same record; the rewind itself is kept once.
    await state.commit({ raise: [chainRewound(12, "2026-11-07T22:26:00.000Z")] });
    await state.acknowledge("rewind:12", "2026-11-07T22:27:00.000Z");
    const later = chainBroken(12, "2026-11-07T22:28:00.000Z");
    expect(await state.commit({ raise: [chainRewound(12, "2026-11-07T22:28:00.000Z"), later, chainRewound(7, "2026-11-07T22:28:00.000Z")] })).toEqual([later]);
    expect((await state.standing()).map((x) => x.id)).toEqual(["chain:9", "stranger:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "chain:12"]);
  });

  it("theAlarmStandsUntilAcknowledgedAndNeverComesBack", async () => {      // Review Focus 5
    await state.commit({ seedAcknowledged: ["aaaaaaaaaaaa"], raise: [] });
    const alarm = newDevice(dev("bbbbbbbbbbbb"), "2026-11-07T22:20:05.000Z", T0, LA);
    await state.commit({ raise: [alarm] });
    expect(await state.standing()).toStrictEqual([alarm]);
    expect(await state.acknowledge("device:bbbbbbbbbbbb", "2026-11-07T22:30:00.000Z")).toBe(true);
    expect(await state.standing()).toEqual([]);
    expect([...(await state.acknowledged())!].sort()).toEqual(["aaaaaaaaaaaa", "bbbbbbbbbbbb"]);
    expect(await state.commit({ raise: [alarm] })).toEqual([]);                                             // kept as the record; not raised again
    expect(await state.acknowledge("device:bbbbbbbbbbbb", "2026-11-07T22:31:00.000Z")).toBe(false);
    expect(await raw("alarm:device:bbbbbbbbbbbb")).toStrictEqual(acknowledgedAt(alarm, "2026-11-07T22:30:00.000Z"));
  });

  it("acknowledgingABreakLeavesTheCheckpointWhereItWas", async () => {
    const checkpoint = { seq: 905, hash: "ab".repeat(32) };
    await state.commit({ checkpoint, seedAcknowledged: ["aaaaaaaaaaaa"], raise: [chainBroken(7, "2026-11-07T22:20:05.000Z")] });
    expect(await state.acknowledge("chain:7", "2026-11-07T22:21:00.000Z")).toBe(true);
    expect(await state.checkpoint()).toEqual(checkpoint);
    expect(await state.acknowledged()).toEqual(new Set(["aaaaaaaaaaaa"]));
    expect(await state.standing()).toEqual([]);
    // Nor does a stranger's, or a prune's, which is a break by its kind.
    const pruned = chainPruned(900, "2026-11-07T22:22:00.000Z");
    const answer = stranger("0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "Mac Chrome", "2026-11-07T22:22:00.000Z");
    await state.commit({ raise: [pruned, answer] });
    expect([await state.acknowledge(pruned.id, "2026-11-07T22:23:00.000Z"), await state.acknowledge(answer.id, "2026-11-07T22:23:00.000Z")]).toEqual([true, true]);
    expect(await state.checkpoint()).toEqual(checkpoint);
    expect(await state.acknowledged()).toEqual(new Set(["aaaaaaaaaaaa"]));
  });

  it("anAcknowledgementOfWhatIsNotKeptChangesNothing", async () => {
    const checkpoint = { seq: 905, hash: "ab".repeat(32) };
    await state.commit({ checkpoint, seedAcknowledged: ["aaaaaaaaaaaa"], raise: [chainRewound(905, "2026-11-07T22:20:05.000Z")] });
    // Not kept: a rewind of another record, a break of this one, a device's.
    expect(await state.acknowledge("rewind:906", "2026-11-07T22:21:00.000Z")).toBe(false);
    expect(await state.acknowledge("chain:905", "2026-11-07T22:21:00.000Z")).toBe(false);
    expect(await state.acknowledge("device:bbbbbbbbbbbb", "2026-11-07T22:21:00.000Z")).toBe(false);
    expect(await state.checkpoint()).toEqual(checkpoint);
    expect(await state.acknowledged()).toEqual(new Set(["aaaaaaaaaaaa"]));
    expect((await state.standing()).map((x) => x.id)).toEqual(["rewind:905"]);
    // An alarm acknowledged already keeps its first acknowledgement, and resets nothing a second time.
    expect(await state.acknowledge("rewind:905", "2026-11-07T22:22:00.000Z")).toBe(true);
    await state.commit({ checkpoint, raise: [] });
    expect(await state.acknowledge("rewind:905", "2026-11-07T22:23:00.000Z")).toBe(false);
    expect(await state.checkpoint()).toEqual(checkpoint);
    expect(await raw("alarm:rewind:905")).toMatchObject({ acknowledged_at: "2026-11-07T22:22:00.000Z" });
  });

  // The reference's rule, the web's again (the residual round's E11, which
  // withdrew the fix wave's X2): a rewind's acknowledgement notes when and
  // deletes the checkpoint, and does nothing else to the store. The floor
  // stays where the first page wrote it, so that the verification from the
  // audit's base holds every record above it to the journal again; what that
  // costs is watch.test.ts's
  // afterARewindIsAcknowledgedThisBrowsersAnswersOlderThanTheJournalReadAsStrangers.
  // A key `rewound_head`, which the builds of the fix wave kept and raised
  // the floor to, is ignored and left where a profile has one.
  it("aRewindsAcknowledgementDeletesTheCheckpointAndLeavesTheFloor", async () => {
    const rewound = chainRewound(10, "2026-11-07T22:20:05.000Z");
    const others = [chainBroken(7, "2026-11-07T22:20:05.000Z"), stranger("0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "Mac Chrome", "2026-11-07T22:20:05.000Z")];
    await state.commit({ checkpoint: { seq: 10, hash: "ab".repeat(32) }, floor: 3, verifiedAtMs: T0, seedAcknowledged: ["aaaaaaaaaaaa"], raise: [rewound, ...others] });
    await plant("rewound_head", 6);
    const before = await everything();
    expect([...before.keys()]).toEqual(["acknowledged", "alarm:chain:7", "alarm:rewind:10", "alarm:stranger:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "checkpoint", "floor", "rewound_head",
      "verified_at"]);
    expect(await state.acknowledge("rewind:10", "2026-11-07T22:21:00.000Z")).toBe(true);
    // Every record as it was, but for the checkpoint, which is gone, and the alarm's time of acknowledgement.
    const after = new Map(before);
    after.delete("checkpoint");
    after.set("alarm:rewind:10", acknowledgedAt(rewound, "2026-11-07T22:21:00.000Z"));
    expect(await everything()).toEqual(after);
    expect([await state.floor(), await state.checkpoint(), await state.verifiedAtMs(), await state.standing()]).toEqual([3, START, T0, others]);
    // Nor does anything after it write the floor: the page verified from the base gives its head, and the floor is kept.
    await state.commit({ checkpoint: { seq: 8, hash: "cd".repeat(32) }, floor: 8, raise: [] });
    expect([await state.floor(), (await state.checkpoint()).seq, await raw("rewound_head")]).toEqual([3, 8, 6]);
    // Nor does a lower one given move it down: nothing lowers the floor (the residual round's E12).
    await state.commit({ floor: 1, raise: [] });
    expect(await state.floor()).toBe(3);
    // Where no floor is kept, the acknowledgement writes none: the next page's head becomes it.
    const one = await openDb(new IDBFactory());
    const other = new SecurityState(one);
    await other.commit({ checkpoint: { seq: 10, hash: "ab".repeat(32) }, raise: [rewound] });
    expect(await other.acknowledge("rewind:10", "2026-11-07T22:21:00.000Z")).toBe(true);
    expect([await requested(one.transaction("audit").objectStore("audit").getAllKeys()), await other.floor()]).toEqual([["alarm:rewind:10"], null]);
  });

  it("aNewDevicesAcknowledgementIsKeptWhereNoRosterSeededTheSet", async () => {
    await state.commit({ raise: [newDevice(dev("bbbbbbbbbbbb"), "2026-11-07T22:20:05.000Z", T0, LA)] });
    expect(await state.acknowledged()).toBeNull();
    expect(await state.acknowledge("device:bbbbbbbbbbbb", "2026-11-07T22:30:00.000Z")).toBe(true);
    expect(await state.acknowledged()).toEqual(new Set(["bbbbbbbbbbbb"]));
    // The next one joins it, and a device the set holds already is in it once.
    await state.commit({ raise: [newDevice(dev("cccccccccccc"), "2026-11-07T22:20:05.000Z", T0, LA), newDevice(dev("dddddddddddd"), "2026-11-07T22:20:05.000Z", T0, LA)] });
    await state.acknowledge("device:cccccccccccc", "2026-11-07T22:31:00.000Z");
    expect(await raw("acknowledged")).toEqual(["bbbbbbbbbbbb", "cccccccccccc"]);
    await plant("acknowledged", ["bbbbbbbbbbbb", "cccccccccccc", "dddddddddddd"]);
    await state.acknowledge("device:dddddddddddd", "2026-11-07T22:32:00.000Z");
    expect(await raw("acknowledged")).toEqual(["bbbbbbbbbbbb", "cccccccccccc", "dddddddddddd"]);
  });

  it("theFloorAndTheSeedAreWrittenOnce", async () => {
    await state.commit({ floor: 40, seedAcknowledged: ["a"], raise: [] });
    await state.commit({ floor: 90, seedAcknowledged: ["b"], raise: [] });
    expect(await state.floor()).toBe(40);
    expect(await state.acknowledged()).toEqual(new Set(["a"]));
    // A seed of no device is a seed still: the set is kept empty, and no later seed fills it.
    const other = new SecurityState(await openDb(new IDBFactory()));
    await other.commit({ floor: 0, seedAcknowledged: [], raise: [] });
    await other.commit({ floor: 90, seedAcknowledged: ["b"], raise: [] });
    expect(await other.floor()).toBe(0);
    expect(await other.acknowledged()).toEqual(new Set());
  });

  it("theAlarmsThatStandComeEarliestRaisedFirstThenById", async () => {
    const late = chainBroken(1, "2026-11-07T22:22:00.000Z");
    const b = stranger("b7d4e2a1-9c3f-4a6e-8b5d-0e1f2a3c4d5e", "Mac Chrome", "2026-11-07T22:21:00.000Z");
    const a = newDevice(dev("bbbbbbbbbbbb"), "2026-11-07T22:21:00.000Z", T0, LA);
    const gone = chainBroken(2, "2026-11-07T22:20:00.000Z");
    await state.commit({ raise: [late, b, a, gone] });
    await state.acknowledge(gone.id, "2026-11-07T22:23:00.000Z");
    expect(await state.standing()).toStrictEqual([a, b, late]);
  });

  it("onlyAnAcknowledgedAlarmIsPrunedAndOnlyAfterThirtyDays", async () => {
    const ago = (days: number, more: number = 0): string => formatWireTime(T0 - days * DAY - more);
    expect(ALARM_KEPT_MS).toBe(30 * DAY);
    // Each raised 60 days ago; the first stands, and the others were acknowledged 31, 29 and 30 days ago, and one millisecond more than 30.
    await state.commit({ raise: [chainBroken(1, ago(60)), chainBroken(2, ago(60)), chainBroken(3, ago(60)), chainBroken(4, ago(60)), chainBroken(5, ago(60))] });
    await state.acknowledge("chain:2", ago(31));
    await state.acknowledge("chain:3", ago(29));
    await state.acknowledge("chain:4", ago(30));
    await state.acknowledge("chain:5", ago(30, 1));
    await state.commit({ checkpoint: { seq: 5, hash: A1.h2 }, floor: 3, verifiedAtMs: T0 - 60 * DAY, seedAcknowledged: ["aaaaaaaaaaaa"], raise: [] });
    await state.prune(T0);
    expect(await keys()).toEqual(["acknowledged", "alarm:chain:1", "alarm:chain:3", "alarm:chain:4", "checkpoint", "floor", "verified_at"]);
    expect((await state.standing()).map((x) => x.id)).toEqual(["chain:1"]);
  });

  it("aWriteThatFailsKeepsNothingOfIt", async () => {
    const good = chainBroken(7, "2026-11-07T22:20:05.000Z");
    // A value IndexedDB cannot clone, planted where the types forbid one.
    const bad: DeviceAlarm = { ...chainBroken(8, "2026-11-07T22:20:05.000Z"), text: (() => "no line") as unknown as string };
    await expect(state.commit({ checkpoint: { seq: 2, hash: A1.h2 }, floor: 40, verifiedAtMs: T0, seedAcknowledged: ["aaaaaaaaaaaa"], raise: [good, bad] }))
      .rejects.toMatchObject({ name: "DataCloneError" });
    expect(await state.checkpoint()).toEqual(START);
    expect([await state.floor(), await state.verifiedAtMs(), await state.acknowledged()]).toEqual([null, null, null]);
    expect(await state.standing()).toEqual([]);
    expect(await keys()).toEqual([]);
    // And over what an earlier commit kept: all of that stays, and nothing of the failed one beside it.
    await state.commit({ checkpoint: { seq: 1, hash: A1.h1 }, raise: [good] });
    await expect(state.commit({ checkpoint: { seq: 2, hash: A1.h2 }, raise: [bad] })).rejects.toMatchObject({ name: "DataCloneError" });
    expect(await state.checkpoint()).toEqual({ seq: 1, hash: A1.h1 });
    expect(await keys()).toEqual(["alarm:chain:7", "checkpoint"]);
  });

  it("aRecordNoCallHereWroteReadsAsNoneAndIsWrittenOver", async () => {
    await plant("checkpoint", { seq: "905", hash: A1.h2 });
    await plant("floor", "40");
    await plant("verified_at", Number.NaN);
    await plant("acknowledged", "aaaaaaaaaaaa");
    await plant("alarm:chain:7", { id: "chain:7", kind: "faceIDChanged", text: "line", raised_at: "2026-11-07T22:20:05.000Z", acknowledged_at: null, device_id: null });
    expect(await state.checkpoint()).toEqual(START);
    expect([await state.floor(), await state.verifiedAtMs(), await state.acknowledged()]).toEqual([null, null, null]);
    expect(await state.standing()).toEqual([]);
    expect(await state.acknowledge("chain:7", "2026-11-07T22:21:00.000Z")).toBe(false);
    await state.prune(T0 + 400 * DAY);
    expect((await keys()).length).toBe(5);
    // The floor, the seed and the alarm are each written where none can be read.
    const alarm = chainBroken(7, "2026-11-07T22:20:05.000Z");
    expect(await state.commit({ floor: 40, seedAcknowledged: ["aaaaaaaaaaaa"], raise: [alarm] })).toEqual([alarm]);
    expect([await state.floor(), await state.acknowledged()]).toEqual([40, new Set(["aaaaaaaaaaaa"])]);
    expect(await state.standing()).toStrictEqual([alarm]);
  });
});
