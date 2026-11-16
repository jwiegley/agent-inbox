// The device key (the design, 5.1): one ECDSA P-256 key for each browser
// profile and origin, made by WebCrypto so that no script can read its private
// half, and kept as a CryptoKey in the store `key` beside its public point and
// its device id. It signs every request the page makes; a web device has no
// second key.
//
// The store has two records. `pending` is the key a pairing made, from the tap
// until hera's own proof that the device is active; `active` is the key hera
// has taken. Nothing here moves a key from the one to the other: that is
// commitPairing of store/db.ts, in one transaction with the wipe a new pairing
// brings (5.2). So a key hera may never confirm cannot read as the page's own,
// and the key of a working pairing stays until its successor is taken.
import { committed, requested } from "../store/db";
import { fromBase64Url, toBase64Url, toHex } from "../wire/hex";

const ECDSA_P256 = { name: "ECDSA", namedCurve: "P-256" };

// The store, and its two records' keys.
const STORE = "key";
const ACTIVE = "active";
const PENDING = "pending";

// A key just made, in no store yet.
export interface NewKey {
  privateKey: CryptoKey;
  // The 65 bytes of the uncompressed point, 04 then x then y, in base64url: 87
  // characters, the sig_key of a pairing body and what follows "pair:" in a
  // key id (C4.4).
  point: string;
}

// The key hera has taken: requests are signed with it under <deviceId>.sig.
export interface ActiveKey {
  privateKey: CryptoKey;
  point: string;
  deviceId: string;
}

// The key of a pairing hera has not yet taken. The three values after the
// point are null until hera's 202 named the device, and are what a page that
// was reloaded meanwhile resumes its wait from.
export interface PendingKey {
  privateKey: CryptoKey;
  point: string;
  deviceId: string | null;
  // When the pairing was posted, by the page's clock, in milliseconds.
  postedAt: number | null;
  // The six digits hera's 202 matched.
  code: string | null;
}

// A record as the store holds it, either one.
interface KeyRecord {
  private_key: CryptoKey;
  point: string;
  device_id: string | null;
  posted_at: number | null;
  code: string | null;
}

// A new key: the private half cannot be exported and may only sign.
export async function generateKey(): Promise<NewKey> {
  const pair = await crypto.subtle.generateKey(ECDSA_P256, false, ["sign"]);
  // The public half is extractable whatever was asked: raw is its uncompressed point.
  const point = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  return { privateKey: pair.privateKey, point: toBase64Url(point) };
}

// C6.5's sig_key_sha256, which the device list shows: the SHA-256 of the
// point's 65 bytes, as 64 lowercase hex digits. It rejects for text that is
// not the base64url of 65 bytes.
export async function fingerprint(point: string): Promise<string> {
  const bytes = fromBase64Url(point);
  if (bytes === null || bytes.length !== 65) throw new Error("not the base64url of a point's 65 bytes");
  return toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
}

// The value as a record, or null when it is not one: nothing stored, or
// something no call below wrote.
function recordOf(value: unknown): KeyRecord | null {
  if (typeof value !== "object" || value === null) return null;
  const { private_key, point, device_id, posted_at, code }: { [K in keyof KeyRecord]?: unknown } = value;
  if (!(private_key instanceof CryptoKey) || typeof point !== "string") return null;
  if (device_id !== null && typeof device_id !== "string") return null;
  if (posted_at !== null && typeof posted_at !== "number") return null;
  if (code !== null && typeof code !== "string") return null;
  return { private_key, point, device_id, posted_at, code };
}

// The two records of the store `key`. A record that is not a key's reads as
// no key, so that the page shows itself unpaired and a new pairing replaces
// it (the design, 5.3: a lost key costs one pairing).
export class KeyStore {
  readonly #db: IDBDatabase;

  constructor(db: IDBDatabase) {
    this.#db = db;
  }

  // The key hera has taken, or null: nothing is active, or the record names no device.
  async active(): Promise<ActiveKey | null> {
    const record = await this.#read(ACTIVE);
    if (record === null || record.device_id === null) return null;
    return { privateKey: record.private_key, point: record.point, deviceId: record.device_id };
  }

  // The key of the pairing in flight, or null.
  async pending(): Promise<PendingKey | null> {
    const record = await this.#read(PENDING);
    if (record === null) return null;
    return { privateKey: record.private_key, point: record.point, deviceId: record.device_id, postedAt: record.posted_at, code: record.code };
  }

  // Keeps a new key as the pending one, in place of any pending before it,
  // with no device id yet. The active key is not touched.
  async stage(key: NewKey): Promise<void> {
    const record: KeyRecord = { private_key: key.privateKey, point: key.point, device_id: null, posted_at: null, code: null };
    const tx = this.#db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(record, PENDING);
    await committed(tx);
  }

  // Hera's 202 named the device: the pending record gains its device id, when
  // the pairing was posted and the code that matched. The key stays pending.
  // It rejects, and writes nothing, when no key is pending.
  async accepted(deviceId: string, postedAt: number, code: string): Promise<void> {
    const tx = this.#db.transaction(STORE, "readwrite");
    const done = committed(tx);
    const store = tx.objectStore(STORE);
    const read = store.get(PENDING);
    // The write is asked for inside the read's own event, while the transaction is surely still active.
    const found = new Promise<boolean>((resolve) => {
      read.addEventListener("success", () => {
        const record = recordOf(read.result);
        if (record !== null) store.put({ ...record, device_id: deviceId, posted_at: postedAt, code }, PENDING);
        resolve(record !== null);
      });
    });
    await done;
    if (!(await found)) throw new Error("no pending key to accept");
  }

  // Deletes the pending key: the pairing failed or lapsed. The active key is not touched.
  async dropPending(): Promise<void> {
    const tx = this.#db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(PENDING);
    await committed(tx);
  }

  async #read(key: string): Promise<KeyRecord | null> {
    const value: unknown = await requested(this.#db.transaction(STORE).objectStore(STORE).get(key));
    return recordOf(value);
  }
}
