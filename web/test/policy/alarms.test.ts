// What the end-to-end `page` fixture does to the device's alarms before a
// test's page runs the client (e2e/support/alarms.ts; the mid-stream ruling
// M6): it acknowledges the alarm of a new device, as the page's own
// Acknowledge writes it, and leaves every other alarm exactly as it is. The
// function is the one a page runs from its text; here it runs against the
// product's own store, written by the product's own code.
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ALARM_STORE, acknowledgeNewDevices } from "../../e2e/support/alarms";
import { chainBroken, chainPruned, chainRewound, newDevice, stranger } from "../../src/core/security/alarms";
import type { AlarmKind } from "../../src/core/security/alarms";
import { SecurityState } from "../../src/core/security/state";
import { DB_NAME, STORES, committed, openDb, requested } from "../../src/core/store/db";
import { T0 } from "../support/keys";
import { A1, dev } from "../support/security";

const LA = "America/Los_Angeles";
const RAISED = "2026-11-07T22:20:05.000Z", AT = "2026-11-07T22:30:00.000Z";
const CHECKPOINT = { seq: 905, hash: A1.h2 };

let factory: IDBFactory;

beforeEach(() => {
  factory = new IDBFactory();
  // The function reads the page's own `indexedDB`, as it does in a browser.
  vi.stubGlobal("indexedDB", factory);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// Every record of the store `audit` of `db`, by its key.
async function audit(db: IDBDatabase): Promise<Map<IDBValidKey, unknown>> {
  const tx = db.transaction("audit"), store = tx.objectStore("audit");
  const keys = store.getAllKeys(), values = store.getAll();
  await committed(tx);
  const records: readonly unknown[] = values.result;
  return new Map(keys.result.map((key, index) => [key, records[index]]));
}

// A profile's store as the product leaves it with one alarm of each sort
// standing, a second device's among them, over a checkpoint and a seeded
// list of acknowledged devices.
async function profile(over: IDBFactory): Promise<{ db: IDBDatabase; state: SecurityState }> {
  const db = await openDb(over), state = new SecurityState(db);
  await state.commit({ checkpoint: CHECKPOINT, floor: 3, verifiedAtMs: T0, seedAcknowledged: ["aaaaaaaaaaaa"], raise: [
    newDevice(dev("dddddddddddd"), RAISED, T0, LA), chainBroken(7, RAISED), chainPruned(9, RAISED), chainRewound(905, RAISED),
    stranger("0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "Mac Chrome", RAISED), newDevice(dev("eeeeeeeeeeee"), RAISED, T0, LA),
  ] });
  return { db, state };
}

describe("the page fixture's acknowledgement of a new device's alarm", () => {
  it("theNamesAreTheProductsOwn", () => {
    const kind: AlarmKind = ALARM_STORE.kind;
    expect([ALARM_STORE.database, STORES.includes(ALARM_STORE.store), kind]).toEqual([DB_NAME, true, "newDevice"]);
    expect(newDevice(dev("dddddddddddd"), RAISED, T0, LA).kind).toBe(ALARM_STORE.kind);
  });

  it("onlyANewDevicesAlarmIsAcknowledgedAndEveryOtherIsLeftAsItIs", async () => {
    const { db, state } = await profile(factory);
    const before = await audit(db);
    expect(await acknowledgeNewDevices({ ...ALARM_STORE, at: AT })).toBe(2);
    // The chain's three, a rewind under an id of its own among them, and the stranger's stand as they did.
    expect((await state.standing()).map((alarm) => [alarm.id, alarm.kind])).toEqual([["chain:7", "chainBroken"], ["chain:9", "chainBroken"], ["rewind:905", "chainRewound"],
      ["stranger:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "strangerAnswer"]]);
    const after = await audit(db);
    for (const key of ["alarm:chain:7", "alarm:chain:9", "alarm:rewind:905", "alarm:stranger:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "checkpoint", "floor", "verified_at"])
      expect(after.get(key), key).toStrictEqual(before.get(key));
    // The rewind's checkpoint is kept: nothing but the stores' wipe at a new pairing takes it back, no fixture and no acknowledgement (J51).
    expect(await state.checkpoint()).toEqual(CHECKPOINT);
    // The two devices' alarms are acknowledged, and their devices joined the list.
    expect([after.get("alarm:device:dddddddddddd"), after.get("alarm:device:eeeeeeeeeeee")])
      .toEqual([{ ...newDevice(dev("dddddddddddd"), RAISED, T0, LA), acknowledged_at: AT }, { ...newDevice(dev("eeeeeeeeeeee"), RAISED, T0, LA), acknowledged_at: AT }]);
    expect(await state.acknowledged()).toEqual(new Set(["aaaaaaaaaaaa", "dddddddddddd", "eeeeeeeeeeee"]));
    expect([...after.keys()].sort()).toEqual([...before.keys()].sort());
  });

  it("whatItWritesIsWhatThePagesOwnAcknowledgeWrites", async () => {
    const { db } = await profile(factory);
    await acknowledgeNewDevices({ ...ALARM_STORE, at: AT });
    const other = await profile(new IDBFactory());
    for (const id of ["device:dddddddddddd", "device:eeeeeeeeeeee"]) expect(await other.state.acknowledge(id, AT)).toBe(true);
    expect(await audit(db)).toEqual(await audit(other.db));
  });

  it("aSecondCallAndAProfileWithNoStandingDeviceAlarmWriteNothing", async () => {
    const { db } = await profile(factory);
    await acknowledgeNewDevices({ ...ALARM_STORE, at: AT });
    const once = await audit(db);
    expect(await acknowledgeNewDevices({ ...ALARM_STORE, at: "2026-11-07T22:40:00.000Z" })).toBe(0);
    expect(await audit(db)).toEqual(once);
    // A store with a break alone: nothing is acknowledged, and the list of devices is not made.
    const bare = new IDBFactory();
    vi.stubGlobal("indexedDB", bare);
    const alone = await openDb(bare);
    await new SecurityState(alone).commit({ raise: [chainBroken(7, RAISED)] });
    expect(await acknowledgeNewDevices({ ...ALARM_STORE, at: AT })).toBe(0);
    expect([...(await audit(alone))]).toEqual([["alarm:chain:7", chainBroken(7, RAISED)]]);
  });

  it("aProfileWithNoDatabaseOrNoSuchStoreIsLeftAsItIs", async () => {
    expect(await acknowledgeNewDevices({ ...ALARM_STORE, at: AT })).toBe(0);
    expect(await factory.databases()).toEqual([]);
    // A database of the name with no store `audit`: nothing is made in it.
    const request = factory.open(DB_NAME, 1);
    request.addEventListener("upgradeneeded", () => { request.result.createObjectStore("other"); });
    const made = await requested(request);
    expect(await acknowledgeNewDevices({ ...ALARM_STORE, at: AT })).toBe(0);
    expect([...made.objectStoreNames]).toEqual(["other"]);
    made.close();
  });
});
