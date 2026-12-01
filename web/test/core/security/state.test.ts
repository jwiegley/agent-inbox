// What the store `audit` keeps (the design's 7.3): the audit's checkpoint,
// the journal's floor, the time of the last audit verified to its head, the
// devices this browser acknowledged, and the device's alarms, each write one
// transaction. A test in a block named for a Swift file is that file's test
// translated; the others are this client's own. SyncEngineContractTests'
// acknowledgingTheRewindResetsTheCheckpointAndKeepsTheAlarm has none here: a
// web device's rewound audit takes no acknowledgement and asks for a new
// pairing (J51; test/ledger/map.json), which aRewindTakesNoAcknowledgement
// holds. Every test has a database of its own.
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import { chainBroken, chainPruned, chainRewound, newDevice, stranger } from "../../../src/core/security/alarms";
import type { DeviceAlarm } from "../../../src/core/security/alarms";
import { START } from "../../../src/core/security/audit";
import { ALARM_KEPT_MS, SecurityState } from "../../../src/core/security/state";
import { committed, openDb, requested } from "../../../src/core/store/db";
import { formatWireTime, parseWireTime } from "../../../src/core/wire/time";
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
    return { id, kind: "chainBroken", text: "The audit chain broke at record 9.", raised_at: raisedAt, acknowledged_at: null, device_id: null, adopt: null };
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
    expect(await state.commit({ raise: [{ id: "chain:9", kind: "strangerAnswer", text: "again", raised_at: ago(0), acknowledged_at: null, device_id: null, adopt: null }] })).toEqual([]);
    const earlier = alarm("unseen:0123456789ab", ago(2));
    await state.commit({ raise: [earlier] });
    expect(await kept()).toStrictEqual([earlier, first]);
    expect(await state.standing()).toStrictEqual([first, earlier]);            // the latest raised first (J94)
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
  // store keeps. Only the stores' wipe takes a checkpoint back (C2.4; J51).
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
    // break is kept, it is kept and shown beside it. The break's
    // acknowledgement moves no checkpoint, and the rewind takes none (J51).
    const checkpoint = { seq: 7, hash: "ab".repeat(32) };
    const rewound = chainRewound(7, "2026-11-07T22:23:00.000Z");
    expect(await state.commit({ checkpoint, raise: [rewound, chainBroken(7, "2026-11-07T22:23:00.000Z")] })).toEqual([rewound]);
    expect((await state.standing()).map((x) => [x.id, x.kind])).toEqual([["rewind:7", "chainRewound"], ["chain:9", "chainBroken"],
      ["stranger:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "strangerAnswer"], ["chain:7", "chainBroken"]]);
    expect(await raw("alarm:rewind:7")).toStrictEqual(rewound);
    expect([await state.acknowledge("chain:7", "2026-11-07T22:24:00.000Z"), await state.checkpoint()]).toEqual([true, checkpoint]);
    expect([await state.acknowledge("rewind:7", "2026-11-07T22:25:00.000Z"), await state.checkpoint()]).toEqual([false, checkpoint]);
    // Nor does a rewind that stands silence a later break, or a prune, at the same record; the rewind itself is kept once.
    await state.commit({ raise: [chainRewound(12, "2026-11-07T22:26:00.000Z")] });
    expect(await state.acknowledge("rewind:12", "2026-11-07T22:27:00.000Z")).toBe(false);
    const later = chainBroken(12, "2026-11-07T22:28:00.000Z");
    expect(await state.commit({ raise: [chainRewound(12, "2026-11-07T22:28:00.000Z"), later, chainRewound(7, "2026-11-07T22:28:00.000Z")] })).toEqual([later]);
    expect((await state.standing()).map((x) => x.id)).toEqual(["chain:12", "rewind:12", "rewind:7", "chain:9", "stranger:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"]);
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

  // J51: a rewound audit's alarm has no acknowledgement. The Swift's rule,
  // which SyncEngineContractTests' acknowledgingTheRewindResetsTheCheckpointAndKeepsTheAlarm
  // holds there, is not the web's (test/ledger/map.json): the press resolves
  // false, the alarm stands and the checkpoint is kept.
  it("aRewindTakesNoAcknowledgement", async () => {
    const checkpoint = { seq: 905, hash: "ab".repeat(32) };
    await state.commit({ checkpoint, raise: [chainRewound(905, "2026-11-07T22:20:05.000Z")] });
    // A break kept beside it is still acknowledged, and moves nothing.
    await state.commit({ raise: [chainBroken(7, "1970-01-01T00:00:00.001Z")] });
    expect(await state.acknowledge("chain:7", "1970-01-01T00:00:00.002Z")).toBe(true);
    expect(await state.checkpoint()).toEqual(checkpoint);
    expect(await state.acknowledge("rewind:905", "2026-11-07T22:21:00.000Z")).toBe(false);
    expect(await state.checkpoint()).toEqual(checkpoint);
    expect(await raw("alarm:rewind:905")).toMatchObject({ acknowledged_at: null });
    expect((await state.standing()).map((x) => x.id)).toEqual(["rewind:905"]);
  });

  // The rule of `commit` under a standing rewind (J51; the coordinator's
  // second rulings of 2026-11-23): no check writes a checkpoint or a verified
  // time, whatever page arrives, in the store's own transaction, since the
  // store is every tab's. The alarms, the floor and the seed are kept as ever.
  it("underAStandingRewindACommitPutsNoCheckpointAndNoVerifiedTime", async () => {
    // The rewind is this write's own, and does not hold the write's own checkpoint and time.
    await state.commit({ checkpoint: { seq: 10, hash: "ab".repeat(32) }, verifiedAtMs: T0, raise: [chainRewound(10, "2026-11-07T22:20:05.000Z")] });
    expect([await state.checkpoint(), await state.verifiedAtMs()]).toEqual([{ seq: 10, hash: "ab".repeat(32) }, T0]);
    const broken = chainBroken(11, "2026-11-07T22:21:00.000Z");
    expect(await state.commit({ checkpoint: { seq: 12, hash: "cd".repeat(32) }, verifiedAtMs: T0 + 60_000, floor: 5, seedAcknowledged: ["aaaaaaaaaaaa"], raise: [broken] }))
      .toEqual([broken]);
    expect([await state.checkpoint(), await state.verifiedAtMs(), await state.floor(), await state.acknowledged()])
      .toEqual([{ seq: 10, hash: "ab".repeat(32) }, T0, 5, new Set(["aaaaaaaaaaaa"])]);
    // The same commit by another connection to the database, as another tab's (7.8), leaves the two as they were too.
    const other = new SecurityState(await openDb(factory));
    expect(await other.commit({ checkpoint: { seq: 12, hash: "cd".repeat(32) }, verifiedAtMs: T0 + 60_000, floor: 5, seedAcknowledged: ["aaaaaaaaaaaa"], raise: [broken] }))
      .toEqual([]);
    expect([await state.checkpoint(), await state.verifiedAtMs(), await state.floor(), await state.acknowledged()])
      .toEqual([{ seq: 10, hash: "ab".repeat(32) }, T0, 5, new Set(["aaaaaaaaaaaa"])]);
  });

  // John's J50 (W7's Task 47; C2.4): the Acknowledge of a break makes the
  // broken record, its seq and its hash as hera served it, the checkpoint,
  // in the acknowledgement's own transaction, so that the next sync verifies
  // from it. Only forward: a record below the checkpoint kept is never
  // adopted. A break that carries no record adopts nothing, and neither does
  // a prune's alarm, which is a break by its kind, or a stranger's.
  it("acknowledgingABreakAdoptsItsRecordAsTheCheckpointAndNeverMovesItBack", async () => {
    const at = "2026-11-07T22:20:05.000Z";
    const adopted = { seq: 7, hash: "cd".repeat(32) };
    await state.commit({ checkpoint: { seq: 5, hash: "ab".repeat(32) }, seedAcknowledged: ["aaaaaaaaaaaa"], raise: [chainBroken(7, at, "cd".repeat(32))] });
    expect(await state.acknowledge("chain:7", "2026-11-07T22:21:00.000Z")).toBe(true);
    expect(await state.checkpoint()).toEqual(adopted);
    expect(await state.acknowledged()).toEqual(new Set(["aaaaaaaaaaaa"]));
    expect(await state.standing()).toEqual([]);
    // A stranger's acknowledgement moves no checkpoint, nor a prune's, which is a break by its kind.
    const pruned = chainPruned(900, "2026-11-07T22:22:00.000Z");
    const answer = stranger("0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "Mac Chrome", "2026-11-07T22:22:00.000Z");
    await state.commit({ raise: [pruned, answer] });
    expect([await state.acknowledge(pruned.id, "2026-11-07T22:23:00.000Z"), await state.acknowledge(answer.id, "2026-11-07T22:23:00.000Z")]).toEqual([true, true]);
    expect(await state.checkpoint()).toEqual(adopted);
    expect(await state.acknowledged()).toEqual(new Set(["aaaaaaaaaaaa"]));
    // On a store of its own, whose checkpoint is past the break: a lower record is never adopted.
    const past = new SecurityState(await openDb(new IDBFactory()));
    const checkpoint = { seq: 905, hash: "ab".repeat(32) };
    await past.commit({ checkpoint, raise: [chainBroken(7, at, "cd".repeat(32))] });
    expect([await past.acknowledge("chain:7", "2026-11-07T22:21:00.000Z"), await past.checkpoint(), await past.standing()]).toEqual([true, checkpoint, []]);
    // And a break that carries no hash has nothing to adopt: the checkpoint stays where it was.
    const bare = new SecurityState(await openDb(new IDBFactory()));
    await bare.commit({ checkpoint: { seq: 5, hash: "ab".repeat(32) }, raise: [chainBroken(7, at)] });
    expect([await bare.acknowledge("chain:7", "2026-11-07T22:21:00.000Z"), await bare.checkpoint(), await bare.standing()]).toEqual([true, { seq: 5, hash: "ab".repeat(32) }, []]);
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
    // Nor is the rewind that is kept acknowledged, at a first press or at a second (J51): it stands, and nothing of it is written.
    expect(await state.acknowledge("rewind:905", "2026-11-07T22:22:00.000Z")).toBe(false);
    await state.commit({ checkpoint, raise: [] });
    expect(await state.acknowledge("rewind:905", "2026-11-07T22:23:00.000Z")).toBe(false);
    expect(await state.checkpoint()).toEqual(checkpoint);
    expect(await raw("alarm:rewind:905")).toMatchObject({ acknowledged_at: null });
  });

  // A rewound audit's alarm takes no acknowledgement (J51, which replaces the
  // reference's rule, the residual round's E11): the press writes nothing,
  // the alarm stands, and the checkpoint and the floor stay where they were,
  // until a new pairing empties the store. A key `rewound_head`, which the
  // builds of the fix wave kept, is ignored and left where a profile has one.
  it("aRewindTakesNoAcknowledgementAndTheStoreIsLeftAsItWas", async () => {
    const rewound = chainRewound(10, "2026-11-07T22:20:05.000Z");
    const others = [chainBroken(7, "2026-11-07T22:20:05.000Z"), stranger("0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "Mac Chrome", "2026-11-07T22:20:05.000Z")];
    await state.commit({ checkpoint: { seq: 10, hash: "ab".repeat(32) }, floor: 3, verifiedAtMs: T0, seedAcknowledged: ["aaaaaaaaaaaa"], raise: [rewound, ...others] });
    await plant("rewound_head", 6);
    const before = await everything();
    expect([...before.keys()]).toEqual(["acknowledged", "alarm:chain:7", "alarm:rewind:10", "alarm:stranger:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "checkpoint", "floor", "rewound_head",
      "verified_at"]);
    expect(await state.acknowledge("rewind:10", "2026-11-07T22:21:00.000Z")).toBe(false);
    // Every record as it was, the planted one too.
    expect(await everything()).toEqual(before);
    expect([await state.floor(), await state.checkpoint(), await state.verifiedAtMs()]).toEqual([3, { seq: 10, hash: "ab".repeat(32) }, T0]);
    expect((await state.standing()).map((x) => x.id)).toEqual(["chain:7", "rewind:10", "stranger:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"]);
    // Nor does anything after it write the floor, or the checkpoint under the standing rewind: both are kept.
    await state.commit({ checkpoint: { seq: 8, hash: "cd".repeat(32) }, floor: 8, raise: [] });
    expect([await state.floor(), (await state.checkpoint()).seq, await raw("rewound_head")]).toEqual([3, 10, 6]);
    // Nor does a lower one given move it down: nothing lowers the floor (the residual round's E12).
    await state.commit({ floor: 1, raise: [] });
    expect(await state.floor()).toBe(3);
    // Where no floor is kept, the press writes none either: the store is the checkpoint and the alarm, as it was.
    const one = await openDb(new IDBFactory());
    const other = new SecurityState(one);
    await other.commit({ checkpoint: { seq: 10, hash: "ab".repeat(32) }, raise: [rewound] });
    expect(await other.acknowledge("rewind:10", "2026-11-07T22:21:00.000Z")).toBe(false);
    expect([await requested(one.transaction("audit").objectStore("audit").getAllKeys()), await other.floor()]).toEqual([["alarm:rewind:10", "checkpoint"], null]);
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

  it("theAlarmsThatStandComeLatestRaisedFirstThenById", async () => {
    const late = chainBroken(1, "2026-11-07T22:22:00.000Z");
    const b = stranger("b7d4e2a1-9c3f-4a6e-8b5d-0e1f2a3c4d5e", "Mac Chrome", "2026-11-07T22:21:00.000Z");
    const a = newDevice(dev("bbbbbbbbbbbb"), "2026-11-07T22:21:00.000Z", T0, LA);
    const gone = chainBroken(2, "2026-11-07T22:20:00.000Z");
    await state.commit({ raise: [late, b, a, gone] });
    await state.acknowledge(gone.id, "2026-11-07T22:23:00.000Z");
    expect(await state.standing()).toStrictEqual([late, a, b]);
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

  // Health lists what John acknowledged (J50): the alarms acknowledged in
  // the 30 days their records are kept, the latest first. The staging is
  // that of the prune's case above; the list reads the same before the prune
  // has deleted the older records and after.
  it("theAcknowledgedAlarmsOfTheLastThirtyDaysComeLatestFirst", async () => {
    const ago = (days: number, more: number = 0): string => formatWireTime(T0 - days * DAY - more);
    expect(await state.acknowledgedAlarms(T0)).toEqual([]);
    await state.commit({ raise: [chainBroken(1, ago(60)), chainBroken(2, ago(60)), chainBroken(3, ago(60)), chainBroken(4, ago(60)), chainBroken(5, ago(60))] });
    await state.acknowledge("chain:2", ago(31));
    await state.acknowledge("chain:3", ago(29));
    await state.acknowledge("chain:4", ago(30));
    await state.acknowledge("chain:5", ago(30, 1));
    const listed = await state.acknowledgedAlarms(T0);
    expect(listed.map((x) => x.id)).toEqual(["chain:3", "chain:4"]);
    expect(listed).toStrictEqual([acknowledgedAt(chainBroken(3, ago(60)), ago(29)), acknowledgedAt(chainBroken(4, ago(60)), ago(30))]);
    await state.prune(T0);
    expect((await state.acknowledgedAlarms(T0)).map((x) => x.id)).toEqual(["chain:3", "chain:4"]);
    // Two acknowledged at one moment come by their ids, and one whose time cannot be read, which no prune deletes, is listed after those whose time can.
    await state.commit({ raise: [chainBroken(9, ago(2)), chainBroken(8, ago(2)), chainBroken(7, ago(2))] });
    await state.acknowledge("chain:9", ago(1));
    await state.acknowledge("chain:8", ago(1));
    await state.acknowledge("chain:7", "then");
    expect((await state.acknowledgedAlarms(T0)).map((x) => x.id)).toEqual(["chain:8", "chain:9", "chain:3", "chain:4", "chain:7"]);
    // The alarm that stands is in neither reading of the other.
    expect((await state.standing()).map((x) => x.id)).toEqual(["chain:1"]);
  });

  // An alarm kept before this task has the six members an alarm had then.
  it("anAlarmKeptByAnEarlierBuildReadsWithNothingToAdopt", async () => {
    const checkpoint = { seq: 5, hash: "ab".repeat(32) };
    await state.commit({ checkpoint, raise: [] });
    const earlier = { id: "chain:7", kind: "chainBroken", text: "The audit chain broke at record 7.", raised_at: "2026-11-07T22:20:05.000Z", acknowledged_at: null, device_id: null };
    await plant("alarm:chain:7", earlier);
    expect(await state.standing()).toStrictEqual([{ ...earlier, adopt: null }]);
    expect([await state.acknowledge("chain:7", "2026-11-07T22:21:00.000Z"), await state.checkpoint()]).toEqual([true, checkpoint]);
    expect((await state.acknowledgedAlarms(parseWireTime("2026-11-07T22:22:00.000Z")!)).map((x) => [x.id, x.adopt])).toEqual([["chain:7", null]]);
    // A member `adopt` that is no checkpoint reads as none too.
    await plant("alarm:chain:8", { ...earlier, id: "chain:8", adopt: { seq: "8", hash: 8 } });
    expect(await state.standing()).toStrictEqual([{ ...earlier, id: "chain:8", adopt: null }]);
    expect([await state.acknowledge("chain:8", "2026-11-07T22:21:00.000Z"), await state.checkpoint()]).toEqual([true, checkpoint]);
  });

  // Two windows over one store (7.8), the break's alarm standing in both:
  // John's press in the second finds the alarm acknowledged, and neither
  // adopts again nor moves back a checkpoint that a check moved on since.
  it("anAcknowledgementAnotherTabMadeFirstAdoptsOnce", async () => {
    const other = new SecurityState(await openDb(factory));
    await state.commit({ checkpoint: { seq: 5, hash: "ab".repeat(32) }, raise: [chainBroken(7, "2026-11-07T22:20:05.000Z", "cd".repeat(32))] });
    expect([await state.acknowledge("chain:7", "2026-11-07T22:21:00.000Z"), await other.checkpoint()]).toEqual([true, { seq: 7, hash: "cd".repeat(32) }]);
    const moved = { seq: 9, hash: "ef".repeat(32) };
    await state.commit({ checkpoint: moved, raise: [] });
    expect([await other.acknowledge("chain:7", "2026-11-07T22:22:00.000Z"), await state.checkpoint()]).toEqual([false, moved]);
    expect(await raw("alarm:chain:7")).toMatchObject({ acknowledged_at: "2026-11-07T22:21:00.000Z" });
  });

  // Under a rewound audit's alarm nothing moves the checkpoint (J51): no
  // check (`commit`), and no acknowledgement either. The break's alarm is
  // noted all the same, and the rewind stands.
  it("underAStandingRewindABreaksAcknowledgementAdoptsNothing", async () => {
    const at = "2026-11-07T22:20:05.000Z";
    const checkpoint = { seq: 5, hash: "ab".repeat(32) };
    await state.commit({ checkpoint, raise: [chainRewound(5, at), chainBroken(7, at, "cd".repeat(32))] });
    expect(await state.acknowledge("chain:7", "2026-11-07T22:21:00.000Z")).toBe(true);
    expect(await state.checkpoint()).toEqual(checkpoint);
    expect((await state.standing()).map((x) => x.id)).toEqual(["rewind:5"]);
    expect(await raw("alarm:chain:7")).toMatchObject({ acknowledged_at: "2026-11-07T22:21:00.000Z", adopt: { seq: 7, hash: "cd".repeat(32) } });
  });

  // The plan's decision 23 (John's J57): a break with nothing to adopt keeps
  // its Acknowledge, which notes it; but its acknowledged record is not
  // passed over while the fault is found. A check names the breaks it found
  // itself (`again`), and one of them whose kept record is acknowledged with
  // nothing adopted is kept anew, standing. Every other kept id is passed
  // over as ever.
  it("anAcknowledgedBreakWithNothingToAdoptIsKeptAnewWhenItIsFoundAgain", async () => {
    const short = chainBroken(7, "2026-11-07T22:20:05.000Z");
    expect(await state.commit({ raise: [short], again: ["chain:7"] })).toEqual([short]);
    // An alarm that stands is passed over as built.
    expect(await state.commit({ raise: [short], again: ["chain:7"] })).toEqual([]);
    expect(await state.acknowledge("chain:7", "2026-11-07T22:21:00.000Z")).toBe(true);
    expect(await state.standing()).toEqual([]);
    expect((await state.acknowledgedAlarms(parseWireTime("2026-11-07T22:22:00.000Z")!)).map((x) => x.id)).toEqual(["chain:7"]);
    // Found again: the alarm as raised now stands over the record, and is listed as acknowledged no more.
    const found = chainBroken(7, "2026-11-07T22:22:00.000Z");
    expect(await state.commit({ raise: [found], again: ["chain:7"] })).toEqual([found]);
    expect(await state.standing()).toStrictEqual([found]);
    expect([found.acknowledged_at, found.raised_at]).toEqual([null, "2026-11-07T22:22:00.000Z"]);
    expect(await state.acknowledgedAlarms(parseWireTime("2026-11-07T22:22:00.000Z")!)).toEqual([]);
    // Acknowledged again; then a prune's alarm of the same id, which is no break that a check found again: passed over.
    expect(await state.acknowledge("chain:7", "2026-11-07T22:23:00.000Z")).toBe(true);
    expect(await state.commit({ raise: [chainPruned(7, "2026-11-07T22:24:00.000Z")] })).toEqual([]);
    expect(await state.standing()).toEqual([]);
    // And the same break raised with no word that this check found it: passed over too.
    expect(await state.commit({ raise: [chainBroken(7, "2026-11-07T22:24:00.000Z")], again: ["chain:8"] })).toEqual([]);
    expect(await state.standing()).toEqual([]);
    // An adopted break is not brought back by a slower tab's late check of it.
    const at = "2026-11-07T22:25:00.000Z", later = "2026-11-07T22:27:00.000Z";
    await state.commit({ raise: [chainBroken(9, at, "cd".repeat(32))], again: ["chain:9"] });
    expect([await state.acknowledge("chain:9", "2026-11-07T22:26:00.000Z"), await state.checkpoint()]).toEqual([true, { seq: 9, hash: "cd".repeat(32) }]);
    expect(await state.commit({ raise: [chainBroken(9, later, "cd".repeat(32))], again: ["chain:9"] })).toEqual([]);
    expect(await state.standing()).toEqual([]);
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
