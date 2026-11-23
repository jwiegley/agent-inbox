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

  // The fix wave's X2. The rewind's acknowledgement sends the next sync back
  // to the audit's base, and the journal has let go of the rows of answers
  // older than 30 days: so the floor rises with it, to the lowest audit head
  // this browser was served under the alarm and never to the checkpoint's own
  // seq, which would exempt what hera wrote after a restore.
  it("theRewindsAcknowledgementRaisesTheFloorToTheLowestHeadKept", async () => {
    const checkpoint = { seq: 10, hash: "ab".repeat(32) };
    const rewound = chainRewound(10, "2026-11-07T22:20:05.000Z");
    await state.commit({ checkpoint, floor: 0, rewoundHead: { seq: 10, head: 6 }, raise: [rewound] });
    expect(await raw("rewound_head")).toEqual({ seq: 10, head: 6 });
    // The lowest head seen under the one rewind is the one kept, whichever sync saw it.
    await state.commit({ rewoundHead: { seq: 10, head: 8 }, raise: [rewound] });
    expect(await raw("rewound_head")).toEqual({ seq: 10, head: 6 });
    await state.commit({ rewoundHead: { seq: 10, head: 4 }, raise: [] });
    expect(await raw("rewound_head")).toEqual({ seq: 10, head: 4 });
    // A break's acknowledgement moves none of it.
    await state.commit({ raise: [chainBroken(7, "2026-11-07T22:20:05.000Z")] });
    await state.acknowledge("chain:7", "2026-11-07T22:21:00.000Z");
    expect([await state.floor(), await state.checkpoint(), await raw("rewound_head")]).toEqual([0, checkpoint, { seq: 10, head: 4 }]);
    expect(await state.acknowledge("rewind:10", "2026-11-07T22:22:00.000Z")).toBe(true);
    expect([await state.floor(), await state.checkpoint()]).toEqual([4, START]);
    expect(await keys()).toEqual(["alarm:chain:7", "alarm:rewind:10", "floor"]);

    // Each case below in a store of its own: the floor, the checkpoint and the head kept, then the floor after the acknowledgement.
    const after = async (floor: number | null, kept: number | null, head: number | null): Promise<number | null> => {
      const one = await openDb(new IDBFactory());
      const other = new SecurityState(one);
      await other.commit({ ...(floor === null ? {} : { floor }), ...(kept === null ? {} : { checkpoint: { seq: kept, hash: "ab".repeat(32) } }),
        ...(head === null ? {} : { rewoundHead: { seq: 10, head } }), raise: [rewound] });
      expect(await other.acknowledge("rewind:10", "2026-11-07T22:22:00.000Z")).toBe(true);
      expect([await other.checkpoint(), await requested(one.transaction("audit").objectStore("audit").getAllKeys())])
        .toEqual([START, floor === null ? ["alarm:rewind:10"] : ["alarm:rewind:10", "floor"]]);
      return other.floor();
    };
    // A floor at or above the head stays: the floor is only ever raised.
    expect([await after(7, 10, 4), await after(4, 10, 4)]).toEqual([7, 4]);
    // No head kept (an alarm raised before this rule, or by no check of the watch's): the floor stays.
    expect(await after(0, 10, null)).toBe(0);
    // No floor kept: none is written, and the next page's head becomes it.
    expect(await after(null, 10, 4)).toBeNull();
    // Never above the checkpoint's seq: a head above it, or no checkpoint to hold it to, exempts nothing more.
    expect([await after(0, 10, 12), await after(0, null, 4)]).toEqual([10, 0]);
  });

  // The residual round's E2, as its re-review's E9 left it. The head is kept
  // with the seq of the rewind it was seen under, the checkpoint's that the
  // audit ended before, which the alarm `rewind:<seq>` is named for. A second
  // window's check that read the checkpoint before John's Acknowledge and
  // commits after it writes nothing of a head (E9); and a head whose own
  // alarm stands no more, which no commit leaves since, is replaced by the
  // next rewind's and never compared with it: it must not hold the floor of
  // a later rewind down, which would make strangers of John's own answers.
  it("aHeadOfAnotherRewindIsReplacedAndNotCompared", async () => {
    const first = chainRewound(10, "2026-11-07T22:20:05.000Z");
    await state.commit({ checkpoint: { seq: 10, hash: "ab".repeat(32) }, floor: 0, rewoundHead: { seq: 10, head: 6 }, raise: [first] });
    await state.acknowledge("rewind:10", "2026-11-07T22:21:00.000Z");
    expect([await state.floor(), await raw("rewound_head")]).toEqual([6, undefined]);
    // The second window's late commit: the alarm is passed over as kept, and the head with it, its rewind being acknowledged.
    expect(await state.commit({ rewoundHead: { seq: 10, head: 6 }, raise: [first] })).toEqual([]);
    expect(await raw("rewound_head")).toBeUndefined();
    // A head of that acknowledged rewind, planted here as the residual round's build left one. A later rewind, of
    // checkpoint 400 to head 300: its head takes the stale one's place, though it is the higher.
    await plant("rewound_head", { seq: 10, head: 6 });
    const second = chainRewound(400, "2027-01-07T22:20:05.000Z");
    await state.commit({ checkpoint: { seq: 400, hash: "cd".repeat(32) }, raise: [] });
    await state.commit({ rewoundHead: { seq: 400, head: 300 }, raise: [second] });
    expect(await raw("rewound_head")).toEqual({ seq: 400, head: 300 });
    // Under its own rewind the lower head is still the one kept.
    await state.commit({ rewoundHead: { seq: 400, head: 350 }, raise: [second] });
    expect(await raw("rewound_head")).toEqual({ seq: 400, head: 300 });
    expect(await state.acknowledge("rewind:400", "2027-01-07T22:21:00.000Z")).toBe(true);
    expect([await state.floor(), await state.checkpoint(), await raw("rewound_head")]).toEqual([300, START, undefined]);

    // The acknowledgement uses and deletes a head only where it is the alarm's own: here its seq is another's, and the alarm of that seq is not kept.
    const other = new SecurityState(await openDb(new IDBFactory()));
    await other.commit({ checkpoint: { seq: 400, hash: "cd".repeat(32) }, floor: 0, rewoundHead: { seq: 10, head: 6 }, raise: [second] });
    expect(await other.acknowledge("rewind:400", "2027-01-07T22:21:00.000Z")).toBe(true);
    expect([await other.floor(), await other.checkpoint()]).toEqual([0, START]);
    // The head of the other rewind stays, for the next commit to replace, or to keep the lower of under its own seq.
    await other.commit({ checkpoint: { seq: 400, hash: "cd".repeat(32) }, rewoundHead: { seq: 10, head: 9 }, raise: [] });
    await other.commit({ rewoundHead: { seq: 10, head: 7 }, raise: [chainRewound(10, "2027-01-08T22:20:05.000Z")] });
    expect(await other.acknowledge("rewind:10", "2027-01-08T22:21:00.000Z")).toBe(true);
    // 6, the head kept all along under seq 10, and not 7 or 9: the lowest of its own rewind.
    expect(await other.floor()).toBe(6);
    // A head whose own alarm is not kept at all is replaced as the acknowledged one's is.
    const bare = await openDb(new IDBFactory());
    await new SecurityState(bare).commit({ rewoundHead: { seq: 10, head: 6 }, raise: [] });
    await new SecurityState(bare).commit({ rewoundHead: { seq: 400, head: 300 }, raise: [second] });
    expect(await requested(bare.transaction("audit").objectStore("audit").get("rewound_head"))).toEqual({ seq: 400, head: 300 });

    // A head kept in the plain-number form of the fix wave reads as none: neither compared nor used, and written over.
    await plant("rewound_head", 2);
    await plant("floor", 0);
    const third = chainRewound(50, "2027-02-07T22:20:05.000Z");
    await state.commit({ checkpoint: { seq: 50, hash: "ef".repeat(32) }, raise: [third] });
    expect(await state.acknowledge("rewind:50", "2027-02-07T22:21:00.000Z")).toBe(true);
    expect([await state.floor(), await raw("rewound_head")]).toEqual([0, 2]);
    await state.commit({ rewoundHead: { seq: 60, head: 40 }, raise: [] });
    expect(await raw("rewound_head")).toEqual({ seq: 60, head: 40 });
  });

  // The re-review's E9, its probe PA. A window's check of a rewind that John
  // has since acknowledged commits late, while a later rewind stands with a
  // head of its own. The late commit writes nothing of a head: it would else
  // take the standing rewind's head away, whose acknowledgement then found
  // none of its own, left the floor where it was and made strangers of the
  // answers this browser signed.
  it("theLateCommitOfAnAcknowledgedRewindWritesNothingOfAHead", async () => {
    const first = chainRewound(10, "2026-11-07T22:20:05.000Z");
    await state.commit({ checkpoint: { seq: 10, hash: "ab".repeat(32) }, floor: 0, rewoundHead: { seq: 10, head: 6 }, raise: [first] });
    await state.acknowledge("rewind:10", "2026-11-07T22:21:00.000Z");
    const second = chainRewound(400, "2026-11-07T22:22:00.000Z");
    await state.commit({ checkpoint: { seq: 400, hash: "cd".repeat(32) }, raise: [] });
    await state.commit({ rewoundHead: { seq: 400, head: 300 }, raise: [second] });
    // The late commit of the acknowledged rewind: no alarm, and the standing rewind's head stays.
    expect(await state.commit({ rewoundHead: { seq: 10, head: 6 }, raise: [first] })).toEqual([]);
    expect(await raw("rewound_head")).toEqual({ seq: 400, head: 300 });
    expect(await state.acknowledge("rewind:400", "2026-11-07T22:23:00.000Z")).toBe(true);
    expect([await state.floor(), await state.checkpoint(), await raw("rewound_head")]).toEqual([300, START, undefined]);
    // Nor does the late commit of this one, now acknowledged too, where no head is kept.
    expect(await state.commit({ rewoundHead: { seq: 400, head: 300 }, raise: [second] })).toEqual([]);
    expect(await keys()).toEqual(["alarm:rewind:10", "alarm:rewind:400", "floor"]);
  });

  // E9, the store's part of its probe PD. One restore of hera's, found under
  // two checkpoints: a second window's page, served before the restore, moved
  // the checkpoint on after the first window found the restore, so the next
  // sync finds it again and raises a second alarm. The head kept under the
  // first alarm, which still stands, is not replaced by the second's: the
  // lower of the two is kept under the first's seq, and whichever alarm John
  // acknowledges first takes it as its own.
  it("oneRestoreFoundUnderTwoCheckpointsKeepsOneHeadForBothAlarms", async () => {
    const earlier = chainRewound(400, "2026-11-07T22:20:05.000Z");
    const later = chainRewound(410, "2026-11-07T22:20:35.000Z");
    // Each order of the two acknowledgements in a store of its own, set up alike.
    const found = async (): Promise<{ one: IDBDatabase; other: SecurityState }> => {
      const one = await openDb(new IDBFactory());
      const other = new SecurityState(one);
      await other.commit({ checkpoint: { seq: 400, hash: "ab".repeat(32) }, floor: 0, rewoundHead: { seq: 400, head: 300 }, raise: [earlier] });
      await other.commit({ checkpoint: { seq: 410, hash: "cd".repeat(32) }, raise: [] });
      // The same restore under the checkpoint 410, hera's audit having grown by then: the head kept is the first alarm's, the lower.
      expect(await other.commit({ rewoundHead: { seq: 410, head: 305 }, raise: [later] })).toEqual([later]);
      expect(await requested(one.transaction("audit").objectStore("audit").get("rewound_head"))).toEqual({ seq: 400, head: 300 });
      return { one, other };
    };
    const head = (one: IDBDatabase): Promise<unknown> => requested(one.transaction("audit").objectStore("audit").get("rewound_head"));

    // The earlier alarm first.
    const first = await found();
    // A lower head seen under the second alarm is the one kept, under the seq of the first.
    await first.other.commit({ rewoundHead: { seq: 410, head: 290 }, raise: [later] });
    expect(await head(first.one)).toEqual({ seq: 400, head: 290 });
    expect(await first.other.acknowledge("rewind:400", "2026-11-07T22:21:00.000Z")).toBe(true);
    expect([await first.other.floor(), await first.other.checkpoint(), await head(first.one)]).toEqual([290, START, undefined]);
    // The verification from the base has come to record 200 when John acknowledges the second: nothing lowers the floor.
    await first.other.commit({ checkpoint: { seq: 200, hash: "ef".repeat(32) }, raise: [] });
    expect(await first.other.acknowledge("rewind:410", "2026-11-07T22:22:00.000Z")).toBe(true);
    expect([await first.other.floor(), await first.other.checkpoint(), await head(first.one)]).toEqual([290, START, undefined]);

    // The later alarm first: the head kept under the earlier one, which still stands, is its own too.
    const second = await found();
    expect(await second.other.acknowledge("rewind:410", "2026-11-07T22:21:00.000Z")).toBe(true);
    expect([await second.other.floor(), await second.other.checkpoint(), await head(second.one)]).toEqual([300, START, undefined]);
    expect(await second.other.acknowledge("rewind:400", "2026-11-07T22:22:00.000Z")).toBe(true);
    expect([await second.other.floor(), await second.other.checkpoint(), await head(second.one)]).toEqual([300, START, undefined]);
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
