// The one IndexedDB database of the page (the design, 7.3): `inbox`, version 1,
// nine stores with out-of-line keys and no index. Nothing else is written
// anywhere. All tabs of a browser share it (7.8).
//
// A write is done when its transaction completes, never when a request of it
// succeeds: a request may succeed and the transaction still abort, and then
// nothing of it was written. So every write here ends in `committed`.

export const DB_NAME = "inbox";
export const DB_VERSION = 1;

// 7.3's table, row by row.
export const STORES = ["key", "cache", "marks", "drafts", "outbox", "journal", "audit", "settings", "timing"] as const;
export type StoreName = (typeof STORES)[number];

// The two records of the store `key` (crypto/key.ts): the key hera has taken,
// and the one a pairing has made and hera has not yet taken.
const ACTIVE = "active";
const PENDING = "pending";

// The request's result once it succeeds; its error once it fails.
export function requested<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.addEventListener("success", () => resolve(request.result));
    request.addEventListener("error", () => reject(request.error));
  });
}

// Resolves when the transaction completes, which is when what it wrote is
// kept. Rejects when it aborts or a request of it errs, with the error that
// ended it: then nothing it wrote is kept.
export function committed(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    const failed = (event: Event): void => {
      // An error reaches the transaction from the request that erred, before the abort that gives the transaction its own.
      const source = event.target;
      const cause: unknown = tx.error ?? (source !== null && "error" in source ? source.error : null);
      reject(cause ?? new DOMException("The transaction was aborted.", "AbortError"));
    };
    tx.addEventListener("complete", () => resolve());
    tx.addEventListener("abort", failed);
    tx.addEventListener("error", failed);
  });
}

// The database, made at its first opening: the nine stores and nothing else.
// The global indexedDB unless a factory is given, as a test gives its own. The
// connection closes itself when another asks for a newer version, so that a
// tab left open never holds a later build's upgrade back.
export function openDb(factory: IDBFactory = indexedDB): Promise<IDBDatabase> {
  const request = factory.open(DB_NAME, DB_VERSION);
  request.addEventListener("upgradeneeded", () => {
    for (const name of STORES) request.result.createObjectStore(name);
  });
  return requested(request).then((db) => {
    db.addEventListener("versionchange", () => db.close());
    return db;
  });
}

// Empties every store, `key` included, in one transaction: what a revocation
// leaves (the design, 5.3).
export async function wipeAll(db: IDBDatabase): Promise<void> {
  const tx = db.transaction([...STORES], "readwrite");
  for (const name of STORES) tx.objectStore(name).clear();
  await committed(tx);
}

// The device id of a record of the store `key`, or null when hera has named none.
function deviceIdOf(record: unknown): string | null {
  if (typeof record !== "object" || record === null || !("device_id" in record)) return null;
  return typeof record.device_id === "string" ? record.device_id : null;
}

// Makes the pending key the active one, once hera has taken the device (the
// design, 5.2, step 6), and resolves with its device id. One transaction over
// all nine stores: every store but `key` is emptied, since a new pairing
// starts clean (5.2, E4); in `key` the pending record takes the active one's
// place and is then deleted. So no reader ever finds the new key beside the
// old pairing's data, or two active keys, or none.
//
// It rejects, with nothing changed, when no record is pending or the pending
// one has no device id: hera has not named that key, and it cannot be the
// pairing's.
export async function commitPairing(db: IDBDatabase): Promise<string> {
  const tx = db.transaction([...STORES], "readwrite");
  const done = committed(tx);
  const keys = tx.objectStore("key");
  const read = keys.get(PENDING);
  // The writes are asked for inside the read's own event, while the transaction is surely still active.
  const named = new Promise<string | null>((resolve) => {
    read.addEventListener("success", () => {
      const pending: unknown = read.result;
      const deviceId = deviceIdOf(pending);
      if (deviceId !== null) {
        for (const name of STORES) if (name !== "key") tx.objectStore(name).clear();
        keys.put(pending, ACTIVE);
        keys.delete(PENDING);
      }
      resolve(deviceId);
    });
  });
  await done;
  const deviceId = await named;
  if (deviceId === null) throw new Error("no pending key that hera has named");
  return deviceId;
}
