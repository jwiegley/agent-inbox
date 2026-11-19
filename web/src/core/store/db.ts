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
// tab left open never holds a later build's upgrade back. It is closed for
// good then: the app hears the same event, ends what it runs and tells John
// to reload (app/inboxApp.ts).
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

// Empties every store, `key` included, in one transaction, whoever's the keys
// are. No revocation calls it: a revocation names its device (wipeRevoked).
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

// What a revocation of `deviceId` leaves (the design, 5.3): the stores wiped
// and that device's key deleted. One transaction over all nine stores, which
// reads the active record and writes only where it is the revoked device's:
// then every store but `key` is emptied and the active record deleted, and it
// resolves true.
//
// The database is every tab's of the browser (7.8), and a page may read the
// revocation of a device this browser has since replaced. Where the active
// record is another device's, or there is none, nothing is written and it
// resolves false: the stores are a later pairing's, or were wiped already.
// The pending record is never touched: a later pairing on its way is not the
// revoked device's, and completes (5.3, E8).
export async function wipeRevoked(db: IDBDatabase, deviceId: string): Promise<boolean> {
  const tx = db.transaction([...STORES], "readwrite");
  const done = committed(tx);
  const keys = tx.objectStore("key");
  const read = keys.get(ACTIVE);
  const wiped = new Promise<boolean>((resolve) => {
    // The writes are asked for inside the read's own event, while the transaction is surely still active.
    read.addEventListener("success", () => {
      const inForce = deviceIdOf(read.result) === deviceId;
      if (inForce) {
        for (const name of STORES) if (name !== "key") tx.objectStore(name).clear();
        keys.delete(ACTIVE);
      }
      resolve(inForce);
    });
  });
  await done;
  return wiped;
}

// What a commit found in the store `key`.
// - promoted: the pending record was the device's, and is the active one now.
// - already: the active record is the device's already, as after the commit of
//   another tab that waited on the same key. Nothing was written.
// - other: neither record is the device's: none is pending, or hera never
//   named the pending one, or it is another attempt's. Nothing was written.
export type Commit = "promoted" | "already" | "other";

// Makes the pending key of `deviceId` the active one, once hera has answered
// that device as one it has taken (the design, 5.2, step 6). One transaction
// over all nine stores: every store but `key` is emptied, since a new pairing
// starts clean (5.2, E4); in `key` the pending record takes the active one's
// place and is then deleted. So no reader ever finds the new key beside the
// old pairing's data, or two active keys, or none.
//
// The pending slot is every tab's of the browser (7.8), so the record in it
// is promoted only where it is that device's: hera's proof was for one key,
// and no other becomes the page's own by it. Any other record is left as it
// is, with nothing emptied, and the caller is told which. It rejects only
// when the transaction itself fails, and then nothing was written either.
export async function commitPairing(db: IDBDatabase, deviceId: string): Promise<Commit> {
  const tx = db.transaction([...STORES], "readwrite");
  const done = committed(tx);
  const keys = tx.objectStore("key");
  const read = keys.get(PENDING);
  const found = new Promise<Commit>((resolve) => {
    // The writes are asked for inside a read's own event, while the transaction is surely still active.
    read.addEventListener("success", () => {
      const pending: unknown = read.result;
      if (deviceIdOf(pending) === deviceId) {
        for (const name of STORES) if (name !== "key") tx.objectStore(name).clear();
        keys.put(pending, ACTIVE);
        keys.delete(PENDING);
        resolve("promoted");
        return;
      }
      const active = keys.get(ACTIVE);
      active.addEventListener("success", () => resolve(deviceIdOf(active.result) === deviceId ? "already" : "other"));
    });
  });
  await done;
  return found;
}
