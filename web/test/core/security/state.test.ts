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
    await state.commit({ checkpoint, floor: 0, rewoundHead: 6, raise: [rewound] });
    expect(await raw("rewound_head")).toBe(6);
    // The lowest head seen is the one kept, whichever sync saw it.
    await state.commit({ rewoundHead: 8, raise: [rewound] });
    expect(await raw("rewound_head")).toBe(6);
    await state.commit({ rewoundHead: 4, raise: [] });
    expect(await raw("rewound_head")).toBe(4);
    // A break's acknowledgement moves none of it.
    await state.commit({ raise: [chainBroken(7, "2026-11-07T22:20:05.000Z")] });
    await state.acknowledge("chain:7", "2026-11-07T22:21:00.000Z");
    expect([await state.floor(), await state.checkpoint(), await raw("rewound_head")]).toEqual([0, checkpoint, 4]);
    expect(await state.acknowledge("rewind:10", "2026-11-07T22:22:00.000Z")).toBe(true);
    expect([await state.floor(), await state.checkpoint()]).toEqual([4, START]);
    expect(await keys()).toEqual(["alarm:chain:7", "alarm:rewind:10", "floor"]);

    // Each case below in a store of its own: the floor, the checkpoint and the head kept, then the floor after the acknowledgement.
    const after = async (floor: number | null, kept: number | null, head: number | null): Promise<number | null> => {
      const one = await openDb(new IDBFactory());
      const other = new SecurityState(one);
      await other.commit({ ...(floor === null ? {} : { floor }), ...(kept === null ? {} : { checkpoint: { seq: kept, hash: "ab".repeat(32) } }),
        ...(head === null ? {} : { rewoundHead: head }), raise: [rewound] });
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

    // A head kept in the form `{ seq, head }` of the residual round's E2 and
    // E9 reads as none: a commit writes over it, though its `head` is the
    // lower, and an acknowledgement raises no floor by it and deletes it.
    await plant("rewound_head", { seq: 50, head: 2 });
    await state.commit({ rewoundHead: 40, raise: [] });
    expect(await raw("rewound_head")).toBe(40);
    await plant("rewound_head", { seq: 50, head: 30 });
    await state.commit({ checkpoint: { seq: 50, hash: "ef".repeat(32) }, raise: [chainRewound(50, "2026-11-07T22:23:00.000Z")] });
    expect(await state.acknowledge("rewind:50", "2026-11-07T22:24:00.000Z")).toBe(true);
    expect([await state.floor(), await state.checkpoint(), await raw("rewound_head")]).toEqual([4, START, undefined]);
  });

  // THE INVARIANT of the rewound head (the residual round's E10): whatever
  // heads are committed, in whatever order and under whatever alarms, since a
  // rewind was last acknowledged, the next rewind's acknowledgement never
  // raises the floor above the lowest of them. A commit only lowers the head
  // kept and only a rewind's acknowledgement deletes it; no rule passes a
  // head over or puts one in another's place. Every row ends with the floor
  // at or below the lowest head committed since the last acknowledgement
  // (or where it stood, when it stood above that already), and names the
  // number: too low in the last two rows, which the rule accepts, and too
  // high in none.
  //
  // A step is a checkpoint moved to a seq (`cp`), a head committed with the
  // alarm of the rewind at a seq (`head`), as the watch commits it, a head
  // committed with no alarm (`bare`), or the acknowledgement of the rewind at
  // a seq (`ack`). `before` is what went before the last acknowledgement of
  // a rewind, that acknowledgement its last step; `since` is what came after
  // it; `ack` is the acknowledgement measured, and `floor` what it leaves.
  type Step = readonly ["cp", number] | readonly ["head", number, number] | readonly ["bare", number] | readonly ["ack", number];
  interface Order { name: string; floor0: number; before: readonly Step[]; since: readonly Step[]; ack: number; floor: number }
  const orders: readonly Order[] = [
    { name: "one rewind, its heads rising", floor0: 0, before: [],
      since: [["cp", 400], ["head", 300, 400], ["head", 320, 400], ["head", 350, 400]], ack: 400, floor: 300 },
    { name: "one rewind, its heads falling", floor0: 0, before: [],
      since: [["cp", 400], ["head", 350, 400], ["head", 320, 400], ["head", 300, 400]], ack: 400, floor: 300 },
    { name: "the lowest head committed with no alarm at all", floor0: 0, before: [],
      since: [["cp", 400], ["head", 300, 400], ["bare", 290], ["head", 310, 400]], ack: 400, floor: 290 },
    { name: "one restore under two checkpoints, the heads under either alarm in turn, the later alarm acknowledged", floor0: 0, before: [],
      since: [["cp", 400], ["head", 300, 400], ["cp", 410], ["head", 305, 410], ["head", 290, 410], ["head", 295, 400]], ack: 410, floor: 290 },
    { name: "the same, the earlier alarm acknowledged", floor0: 0, before: [],
      since: [["cp", 400], ["head", 300, 400], ["cp", 410], ["head", 305, 410], ["head", 290, 410], ["head", 295, 400]], ack: 400, floor: 290 },
    // The re-reviewer's O4: after the first acknowledgement a late commit under the alarm that stands, then a second
    // restore found under the checkpoint 400 again, whose alarm is kept acknowledged. Its head is the lowest, and counts.
    { name: "the lowest head committed with an alarm that is kept acknowledged", floor0: 0,
      before: [["cp", 400], ["head", 300, 400], ["cp", 410], ["head", 300, 410], ["ack", 400]],
      since: [["head", 305, 410], ["cp", 400], ["head", 302, 400], ["head", 304, 400]], ack: 410, floor: 302 },
    { name: "the lowest head committed first, with an alarm that is kept acknowledged, a higher one after it under the alarm that stands", floor0: 0,
      before: [["cp", 400], ["head", 300, 400], ["cp", 410], ["head", 300, 410], ["ack", 400]],
      since: [["cp", 400], ["head", 302, 400], ["head", 305, 410]], ack: 410, floor: 302 },
    { name: "a second rewind of another checkpoint, deeper than a head kept under an alarm that stands", floor0: 0,
      before: [["cp", 400], ["head", 300, 400], ["cp", 410], ["head", 300, 410], ["ack", 400]],
      since: [["head", 320, 410], ["cp", 350], ["head", 310, 350]], ack: 350, floor: 310 },
    { name: "a head above the checkpoint's seq: the floor is the checkpoint's, still below the head", floor0: 0, before: [],
      since: [["cp", 10], ["head", 12, 10]], ack: 10, floor: 10 },
    { name: "a floor that stood above the lowest head stays where it stood", floor0: 310, before: [],
      since: [["cp", 400], ["head", 300, 400], ["head", 305, 400]], ack: 400, floor: 310 },
    // Too low, never too high. P1: the late commit of an acknowledged rewind leaves its head, and a later rewind's floor is held down to it.
    { name: "P1, a stale head of an acknowledged rewind under a later rewind's", floor0: 0,
      before: [["cp", 10], ["head", 6, 10], ["ack", 10]],
      since: [["head", 6, 10], ["cp", 400], ["head", 300, 400]], ack: 400, floor: 6 },
    // O3: the late commit of the second finding of one restore, after the first alarm's acknowledgement, and then a second restore.
    { name: "O3, a stale head of one restore's duplicate alarm under a second restore's", floor0: 0,
      before: [["cp", 400], ["head", 300, 400], ["cp", 410], ["head", 300, 410], ["ack", 400]],
      since: [["head", 300, 410], ["cp", 350], ["head", 320, 350]], ack: 350, floor: 300 },
  ];
  it.each(orders)("theFloorIsNeverRaisedAboveTheLowestHeadCommittedSinceARewindWasLastAcknowledged ($name)", async (order) => {
    const at = "2026-11-07T22:20:05.000Z";
    const one = await openDb(new IDBFactory());
    const other = new SecurityState(one);
    await other.commit({ floor: order.floor0, raise: [] });
    const run = async (step: Step): Promise<void> => {
      if (step[0] === "cp") await other.commit({ checkpoint: { seq: step[1], hash: "ab".repeat(32) }, raise: [] });
      else if (step[0] === "head") await other.commit({ rewoundHead: step[1], raise: [chainRewound(step[2], at)] });
      else if (step[0] === "bare") await other.commit({ rewoundHead: step[1], raise: [] });
      else expect(await other.acknowledge("rewind:" + step[1], at)).toBe(true);
    };
    for (const step of order.before) await run(step);
    // The last acknowledgement of a rewind deleted the key: what is committed from here on is what the invariant speaks of.
    expect(await requested(one.transaction("audit").objectStore("audit").get("rewound_head"))).toBeUndefined();
    for (const step of order.since) await run(step);
    const heads = order.since.filter((step) => step[0] === "head" || step[0] === "bare").map((step) => step[1]);
    const stood = (await other.floor())!;
    expect(await requested(one.transaction("audit").objectStore("audit").get("rewound_head"))).toBe(Math.min(...heads));
    expect(await other.acknowledge("rewind:" + order.ack, at)).toBe(true);
    const floor = (await other.floor())!;
    expect(floor).toBeLessThanOrEqual(Math.max(stood, Math.min(...heads)));
    expect([floor, await other.checkpoint(), await requested(one.transaction("audit").objectStore("audit").get("rewound_head"))]).toEqual([order.floor, START, undefined]);
  });

  // The store's part of the probe PD. One restore of hera's, found under two
  // checkpoints: a second window's page, served before the restore, moved
  // the checkpoint on after the first window found the restore, so the next
  // sync finds it again and raises a second alarm. The store keeps one head
  // for the two, the lowest, and whichever alarm John acknowledges first
  // raises the floor to it; the other's acknowledgement finds none, deletes
  // the checkpoint once more and lowers nothing.
  it("oneRestoreFoundUnderTwoCheckpointsKeepsOneHeadForBothAlarms", async () => {
    const earlier = chainRewound(400, "2026-11-07T22:20:05.000Z");
    const later = chainRewound(410, "2026-11-07T22:20:35.000Z");
    // Each order of the two acknowledgements in a store of its own, set up alike.
    const found = async (): Promise<{ one: IDBDatabase; other: SecurityState }> => {
      const one = await openDb(new IDBFactory());
      const other = new SecurityState(one);
      await other.commit({ checkpoint: { seq: 400, hash: "ab".repeat(32) }, floor: 0, rewoundHead: 300, raise: [earlier] });
      await other.commit({ checkpoint: { seq: 410, hash: "cd".repeat(32) }, raise: [] });
      // The same restore under the checkpoint 410, hera's audit having grown by then: the head kept is the lower, the restore's own.
      expect(await other.commit({ rewoundHead: 305, raise: [later] })).toEqual([later]);
      expect(await requested(one.transaction("audit").objectStore("audit").get("rewound_head"))).toBe(300);
      return { one, other };
    };
    const head = (one: IDBDatabase): Promise<unknown> => requested(one.transaction("audit").objectStore("audit").get("rewound_head"));

    // The earlier alarm first.
    const first = await found();
    expect(await first.other.acknowledge("rewind:400", "2026-11-07T22:21:00.000Z")).toBe(true);
    expect([await first.other.floor(), await first.other.checkpoint(), await head(first.one)]).toEqual([300, START, undefined]);
    // The verification from the base has come to record 200 when John acknowledges the second: nothing lowers the floor.
    await first.other.commit({ checkpoint: { seq: 200, hash: "ef".repeat(32) }, raise: [] });
    expect(await first.other.acknowledge("rewind:410", "2026-11-07T22:22:00.000Z")).toBe(true);
    expect([await first.other.floor(), await first.other.checkpoint(), await head(first.one)]).toEqual([300, START, undefined]);

    // The later alarm first: the one head is its to take as well.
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
