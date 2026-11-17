// The database of 7.3: one name, version 1, nine stores, and the two writes
// that touch every store at once, the wipe and the commit of a pairing (the
// design, 5.2 and 5.3). Each test takes a database of its own from a new
// IDBFactory of fake-indexeddb, so nothing is shared and nothing is on disk.
import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it, vi } from "vitest";
import { KeyStore, generateKey } from "../../../src/core/crypto/key";
import { EMPTY_DIGEST, signatureBase, verify } from "../../../src/core/crypto/sign";
import { DB_NAME, DB_VERSION, STORES, commitPairing, committed, openDb, requested, wipeAll, wipeRevoked } from "../../../src/core/store/db";
import type { StoreName } from "../../../src/core/store/db";
import { fromBase64Url, toBase64 } from "../../../src/core/wire/hex";
import { T0 } from "../../support/keys";

// The pairing flow that holds a pending record here.
const FLOW = "flow-a";

// The eight stores a pairing empties: every store but `key`.
const OTHERS: readonly StoreName[] = STORES.filter((name) => name !== "key");

// Whether privateKey signs what verify accepts under point, the 65 bytes in base64url.
async function signsUnder(privateKey: CryptoKey, point: string): Promise<boolean> {
  const base = signatureBase("GET", "/v1/sync", "after=0", EMPTY_DIGEST, "x");
  const raw = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, privateKey, base));
  return verify(base, "inbox=:" + toBase64(raw) + ":", fromBase64Url(point)!);
}

function count(db: IDBDatabase, name: StoreName): Promise<number> {
  return requested(db.transaction(name).objectStore(name).count());
}

// How many records each of the given stores holds, in the stores' order.
function counts(db: IDBDatabase, names: readonly StoreName[]): Promise<number[]> {
  return Promise.all(names.map((name) => count(db, name)));
}

// One record in each of the eight other stores.
async function fillOthers(db: IDBDatabase): Promise<void> {
  const tx = db.transaction(OTHERS, "readwrite");
  for (const name of OTHERS) tx.objectStore(name).put({ n: 1 }, "x");
  await committed(tx);
}

// A new key made the active one: staged, named by hera as deviceId, committed.
async function pairAs(db: IDBDatabase, deviceId: string): Promise<string> {
  const keys = new KeyStore(db);
  const key = await generateKey();
  await keys.stage(key, FLOW);
  await keys.accepted({ point: key.point, flow: FLOW }, deviceId, T0, "170315");
  expect(await commitPairing(db, deviceId)).toBe("promoted");
  return key.point;
}

describe("the database (7.3)", () => {
  it("the database is 7.3's: one name, version 1, nine stores", async () => {
    const db = await openDb(new IDBFactory());
    expect([db.name, db.version]).toEqual(["inbox", 1]);
    expect(Array.from(db.objectStoreNames).sort()).toEqual([...STORES].sort());
  });

  it("the names are the design's, and every store has out-of-line keys and no index", async () => {
    expect([DB_NAME, DB_VERSION]).toEqual(["inbox", 1]);
    expect(STORES).toEqual(["key", "cache", "marks", "drafts", "outbox", "journal", "audit", "settings", "timing"]);
    const db = await openDb(new IDBFactory());
    const tx = db.transaction(STORES);
    for (const name of STORES) {
      const store = tx.objectStore(name);
      expect([name, store.keyPath, store.autoIncrement, Array.from(store.indexNames)]).toEqual([name, null, false, []]);
    }
  });

  it("a second open of the same factory finds the same stores and what was written", async () => {
    const factory = new IDBFactory();
    const first = await openDb(factory);
    await fillOthers(first);
    first.close();
    const second = await openDb(factory);
    expect(Array.from(second.objectStoreNames).sort()).toEqual([...STORES].sort());
    expect(await counts(second, OTHERS)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
  });

  it("a connection closes when another asks for a newer version, so it holds no upgrade back", async () => {
    const factory = new IDBFactory();
    const db = await openDb(factory);
    // With the first connection left open this request would wait, blocked, and the test would not end.
    const newer = await requested(factory.open(DB_NAME, DB_VERSION + 1));
    expect(newer.version).toBe(2);
    expect(() => db.transaction("key")).toThrow();
    newer.close();
  });
});

describe("requests and transactions as promises", () => {
  it("requested resolves with the request's result, and rejects with its error", async () => {
    const db = await openDb(new IDBFactory());
    const tx = db.transaction("cache", "readwrite");
    const store = tx.objectStore("cache");
    expect(await requested(store.add("one", "a"))).toBe("a");
    expect(await requested(store.get("a"))).toBe("one");
    expect(await requested(store.get("none"))).toBeUndefined();
    const refused = requested(store.add("two", "a"));
    await expect(refused).rejects.toMatchObject({ name: "ConstraintError" });
  });

  it("committed resolves when the transaction completes", async () => {
    const db = await openDb(new IDBFactory());
    const tx = db.transaction("cache", "readwrite");
    tx.objectStore("cache").put("one", "a");
    await expect(committed(tx)).resolves.toBeUndefined();
    expect(await count(db, "cache")).toBe(1);
  });

  it("committed rejects when the transaction aborts, and nothing it wrote stays", async () => {
    const db = await openDb(new IDBFactory());
    const tx = db.transaction("cache", "readwrite");
    tx.objectStore("cache").put("one", "a");
    tx.abort();
    await expect(committed(tx)).rejects.toMatchObject({ name: "AbortError" });
    expect(await count(db, "cache")).toBe(0);
  });

  it("committed rejects with the error of a request that erred, and nothing the transaction wrote stays", async () => {
    const db = await openDb(new IDBFactory());
    const tx = db.transaction("cache", "readwrite");
    tx.objectStore("cache").add("one", "a");
    tx.objectStore("cache").add("two", "a");
    await expect(committed(tx)).rejects.toMatchObject({ name: "ConstraintError" });
    expect(await count(db, "cache")).toBe(0);
  });
});

describe("the two writes over every store", () => {
  it("commitPairing is one transaction: the pending key in, every other store emptied", async () => {
    const db = await openDb(new IDBFactory());
    const keys = new KeyStore(db);
    const pointA = await pairAs(db, "aaaaaaaaaaaa");
    expect(await keys.active()).toMatchObject({ point: pointA, deviceId: "aaaaaaaaaaaa" });
    const b = await generateKey();
    await keys.stage(b, FLOW);
    await keys.accepted({ point: b.point, flow: FLOW }, "bbbbbbbbbbbb", T0, "734394");
    await fillOthers(db);
    expect(await counts(db, OTHERS)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);

    const opened = vi.spyOn(db, "transaction");
    expect(await commitPairing(db, "bbbbbbbbbbbb")).toBe("promoted");
    expect(opened.mock.calls).toEqual([[STORES, "readwrite"]]);
    opened.mockRestore();

    const active = await keys.active();
    expect([active?.point, active?.deviceId]).toEqual([b.point, "bbbbbbbbbbbb"]);
    expect(b.point).not.toBe(pointA);
    expect(await signsUnder(active!.privateKey, b.point)).toBe(true);
    expect(await keys.pending()).toBeNull();
    expect(await count(db, "key")).toBe(1);
    expect(await counts(db, OTHERS)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  });

  // K2 of the closing wave: the pending slot is every tab's, and the commit is one device's.
  it("commitPairingPromotesOnlyThePendingKeyOfTheDeviceHeraAnswered", async () => {
    const db = await openDb(new IDBFactory());
    const keys = new KeyStore(db);
    const pointA = await pairAs(db, "aaaaaaaaaaaa");
    const b = await generateKey();
    await keys.stage(b, FLOW);
    await keys.accepted({ point: b.point, flow: FLOW }, "bbbbbbbbbbbb", T0, "734394");
    await fillOthers(db);

    // hera answered another device than the pending record's: nothing is promoted, nothing emptied, and the caller is told.
    for (const answered of ["cccccccccccc", ""]) {
      expect(await commitPairing(db, answered), answered).toBe("other");
      expect([(await keys.active())?.point, (await keys.active())?.deviceId]).toEqual([pointA, "aaaaaaaaaaaa"]);
      expect(await keys.pending()).toMatchObject({ point: b.point, deviceId: "bbbbbbbbbbbb" });
      expect(await counts(db, OTHERS)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
    }

    // The device of the pending record: promoted, and the other stores emptied.
    expect(await commitPairing(db, "bbbbbbbbbbbb")).toBe("promoted");
    expect([(await keys.active())?.point, (await keys.active())?.deviceId, await keys.pending()]).toEqual([b.point, "bbbbbbbbbbbb", null]);
    expect(await counts(db, OTHERS)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);

    // The same device again, as from a second tab that waited on the same key: it is the active one
    // already, and what the pairing has written since is not emptied a second time.
    await fillOthers(db);
    const c = await generateKey();
    await keys.stage(c, FLOW);
    expect(await commitPairing(db, "bbbbbbbbbbbb")).toBe("already");
    expect([(await keys.active())?.point, (await keys.pending())?.point]).toEqual([b.point, c.point]);
    expect(await counts(db, OTHERS)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
    // The device the pairing replaced is no pending record's and no longer the active one's.
    expect(await commitPairing(db, "aaaaaaaaaaaa")).toBe("other");
    expect((await keys.active())?.deviceId).toBe("bbbbbbbbbbbb");
  });

  it("commitPairing refuses a key hera has not named, and changes nothing", async () => {
    const db = await openDb(new IDBFactory());
    const keys = new KeyStore(db);
    const pointA = await pairAs(db, "aaaaaaaaaaaa");
    await fillOthers(db);
    const b = await generateKey();
    await keys.stage(b, FLOW);

    // Staged, and never accepted: the record has no device id, and so is no device's.
    expect(await commitPairing(db, "bbbbbbbbbbbb")).toBe("other");
    const kept = await keys.active();
    expect([kept?.point, kept?.deviceId]).toEqual([pointA, "aaaaaaaaaaaa"]);
    expect(await signsUnder(kept!.privateKey, pointA)).toBe(true);
    expect(await keys.pending()).toMatchObject({ point: b.point, deviceId: null, postedAt: null, code: null });
    expect(await counts(db, OTHERS)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);

    // No pending record at all: the same.
    expect(await keys.dropPending({ point: b.point, flow: FLOW })).toBe(true);
    expect(await commitPairing(db, "bbbbbbbbbbbb")).toBe("other");
    const still = await keys.active();
    expect([still?.point, still?.deviceId]).toEqual([pointA, "aaaaaaaaaaaa"]);
    expect(await keys.pending()).toBeNull();
    expect(await counts(db, OTHERS)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
  });

  it("commitPairing refuses a pending record whose device id is no text", async () => {
    const db = await openDb(new IDBFactory());
    const keys = new KeyStore(db);
    const pointA = await pairAs(db, "aaaaaaaaaaaa");
    await fillOthers(db);
    const { privateKey, point } = await generateKey();
    for (const deviceId of [7, null, undefined]) {
      const tx = db.transaction("key", "readwrite");
      tx.objectStore("key").put({ private_key: privateKey, point, device_id: deviceId, posted_at: T0, code: "734394" }, "pending");
      await committed(tx);
      expect(await commitPairing(db, "7"), String(deviceId)).toBe("other");
      expect(await commitPairing(db, String(deviceId)), String(deviceId)).toBe("other");
      expect((await keys.active())?.point).toBe(pointA);
      expect(await counts(db, OTHERS)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
    }
  });

  // K3 of the closing wave: a revocation names its device, and the store is every tab's.
  it("wipeRevokedWipesOnlyWhereTheActiveKeyIsTheRevokedDevices", async () => {
    const db = await openDb(new IDBFactory());
    const keys = new KeyStore(db);
    const pointA = await pairAs(db, "aaaaaaaaaaaa");
    const b = await generateKey();
    await keys.stage(b, FLOW);
    await keys.accepted({ point: b.point, flow: FLOW }, "bbbbbbbbbbbb", T0, "734394");
    await fillOthers(db);

    // Another device was revoked than the one whose key is active here, as when another tab has paired
    // the browser again since: nothing is wiped. The pending record's device is no active one either.
    for (const revoked of ["cccccccccccc", "bbbbbbbbbbbb", ""]) {
      expect(await wipeRevoked(db, revoked), revoked).toBe(false);
      expect(await counts(db, STORES)).toEqual([2, 1, 1, 1, 1, 1, 1, 1, 1]);
      expect([(await keys.active())?.point, (await keys.pending())?.point]).toEqual([pointA, b.point]);
    }

    // The device whose key is active: one transaction empties the other stores and deletes that key. The pending one stays.
    const opened = vi.spyOn(db, "transaction");
    expect(await wipeRevoked(db, "aaaaaaaaaaaa")).toBe(true);
    expect(opened.mock.calls).toEqual([[STORES, "readwrite"]]);
    opened.mockRestore();
    expect(await counts(db, STORES)).toEqual([1, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(await keys.active()).toBeNull();
    expect(await keys.pending()).toMatchObject({ point: b.point, deviceId: "bbbbbbbbbbbb", flow: FLOW });

    // Read a second time, as by a second window of the revoked device: no key is active, and nothing is wiped.
    await fillOthers(db);
    expect(await wipeRevoked(db, "aaaaaaaaaaaa")).toBe(false);
    expect(await counts(db, STORES)).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1]);
  });

  // KeyRingStagingTests.discardLeavesThePairingInFlight: a revocation of the old pairing discards the
  // enrolled key; the pairing in flight still commits its own.
  it("discardLeavesThePairingInFlight", async () => {
    const db = await openDb(new IDBFactory());
    const keys = new KeyStore(db);
    await pairAs(db, "aaaaaaaaaaaa");
    const staged = await generateKey();
    await keys.stage(staged, FLOW);
    await keys.accepted({ point: staged.point, flow: FLOW }, "bbbbbbbbbbbb", T0, "734394");
    expect(await wipeRevoked(db, "aaaaaaaaaaaa")).toBe(true);
    expect(await commitPairing(db, "bbbbbbbbbbbb")).toBe("promoted");
    expect([(await keys.active())?.point, (await keys.active())?.deviceId, await keys.pending()]).toEqual([staged.point, "bbbbbbbbbbbb", null]);
  });

  it("wipeAll leaves nothing, the key included", async () => {
    const db = await openDb(new IDBFactory());
    const keys = new KeyStore(db);
    await pairAs(db, "aaaaaaaaaaaa");
    await keys.stage(await generateKey(), FLOW);
    await fillOthers(db);
    expect(await counts(db, STORES)).toEqual([2, 1, 1, 1, 1, 1, 1, 1, 1]);

    const opened = vi.spyOn(db, "transaction");
    await wipeAll(db);
    expect(opened.mock.calls).toEqual([[STORES, "readwrite"]]);
    opened.mockRestore();

    expect(await counts(db, STORES)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(await keys.active()).toBeNull();
    expect(await keys.pending()).toBeNull();
  });
});
