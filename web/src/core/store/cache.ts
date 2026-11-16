// The cache (the design, 7.3): what the page opens on before hera answers. It
// is the store `cache`, and holds the cursor, the unread stream's item
// snapshots, and the counts, the health and the roster of the last sync. It
// never holds a context, the history, a chat's messages, pane text or the
// fleet, and of a Positron item no words (C1.6).
//
// Every write is one transaction. The cursor says which events the cache has
// taken, and no later sync brings an event again, so an item and the cursor
// that stands for it are kept together or not at all (7.4).
//
// A record is read back through the wire's own decoders. One that no call here
// wrote fails the read with a DecodeError and is never passed over, since an
// item dropped under a cursor that stands would be missing for good.
import { DecodeError } from "../wire/decode";
import { decodeDevice } from "../wire/device";
import type { Device } from "../wire/device";
import { decodeHealth } from "../wire/health";
import type { Health } from "../wire/health";
import { decodeItem, withheldForm } from "../wire/item";
import type { Item } from "../wire/item";
import type { JsonValue } from "../wire/json";
import { decodeCounts } from "../wire/sync";
import type { Counts } from "../wire/sync";
import { committed, requested } from "./db";

// 7.3: an entry that no sync has confirmed for 7 days is deleted at the next open.
export const CACHE_MAX_AGE_MS = 7 * 86_400_000;

// The store, and its keys: five of the last sync, and one for each snapshot, `item:` and the item's id.
const STORE = "cache";
const CURSOR = "cursor";
const COUNTS = "counts";
const HEALTH = "health";
const ROSTER = "roster";
const SYNCED_AT = "synced_at";
const ITEM = "item:";

// What the cache holds, as one read gives it.
export interface CacheSnapshot {
  // The seq of the last event the cache has taken; 0 when it has taken none.
  cursor: number;
  // The unread stream's snapshots, in the order of their ids. The order John reads them in is the list's to make.
  items: Item[];
  counts: Counts | null;
  health: Health | null;
  roster: Device[] | null;
  // When a sync last reached hera's head, by the page's clock, in milliseconds; null when none has.
  syncedAt: number | null;
}

// One page of a sync, as the cache takes it.
export interface PageWrite {
  // The page's items in its own order, as served.
  items: Item[];
  // The page's `next`, which the cursor becomes.
  next: number;
  counts: Counts;
  // Null when the page brought no health that could be read; the health kept then stays.
  health: Health | null;
  roster: Device[];
  // Set only for the page that reached `head`.
  syncedAt: number | null;
}

// What the cache keeps of a served item: null when the item is in no run of
// the unread stream; else a copy without its context, and, for a Positron
// item, in its withheld form whatever the gateway sent (C1.6). `item` is left
// as it was; a personal item's copy shares its parts with it.
export function cachedForm(item: Item): Item | null {
  if (item.stream === null) return null;
  const kept = item.positron ? withheldForm(item) : { ...item };
  kept.context = null;
  kept.context_format = null;
  return kept;
}

// A record as the JSON it was written from, to be read by a decoder of the
// wire. A value JSON does not have (no call here writes one) is dataCorrupted.
function jsonOf(value: unknown): JsonValue {
  if (value === null || typeof value === "boolean" || typeof value === "number" || typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(jsonOf);
  if (typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, member]) => [key, jsonOf(member)]));
  throw new DecodeError("dataCorrupted", "");
}

// Each of these reads one record as the store gave it, undefined when none is kept.

function cursorOf(kept: unknown): number {
  if (kept === undefined) return 0;
  if (typeof kept !== "number" || !Number.isSafeInteger(kept) || kept < 0) throw new DecodeError("dataCorrupted", CURSOR);
  return kept;
}

function itemOf(kept: unknown): Item {
  return decodeItem(jsonOf(kept), "item");
}

function countsOf(kept: unknown): Counts | null {
  return kept === undefined ? null : decodeCounts(jsonOf(kept), COUNTS);
}

function healthOf(kept: unknown): Health | null {
  return kept === undefined ? null : decodeHealth(jsonOf(kept), HEALTH);
}

function rosterOf(kept: unknown): Device[] | null {
  if (kept === undefined) return null;
  if (!Array.isArray(kept)) throw new DecodeError("typeMismatch", ROSTER);
  return kept.map((device: unknown, index) => decodeDevice(jsonOf(device), ROSTER + "[" + index + "]"));
}

// A moment by the page's clock: a whole number of milliseconds.
function isMoment(kept: unknown): kept is number {
  return typeof kept === "number" && Number.isSafeInteger(kept);
}

function syncedAtOf(kept: unknown): number | null {
  if (kept === undefined) return null;
  if (!isMoment(kept)) throw new DecodeError("dataCorrupted", SYNCED_AT);
  return kept;
}

// Whether a key of the store is a snapshot's.
function isItemKey(key: unknown): key is string {
  return typeof key === "string" && key.startsWith(ITEM);
}

// Keeps the item's cached form under its key, or deletes that key when the item has left the stream.
function keep(store: IDBObjectStore, item: Item): void {
  const form = cachedForm(item);
  if (form === null) store.delete(ITEM + item.id);
  else store.put(form, ITEM + item.id);
}

export class Cache {
  readonly #db: IDBDatabase;

  constructor(db: IDBDatabase) {
    this.#db = db;
  }

  // Everything the cache holds, from one transaction.
  async read(): Promise<CacheSnapshot> {
    const kept = await this.#records();
    const items: Item[] = [];
    for (const [key, value] of kept) if (isItemKey(key)) items.push(itemOf(value));
    return {
      cursor: cursorOf(kept.get(CURSOR)),
      items,
      counts: countsOf(kept.get(COUNTS)),
      health: healthOf(kept.get(HEALTH)),
      roster: rosterOf(kept.get(ROSTER)),
      syncedAt: syncedAtOf(kept.get(SYNCED_AT)),
    };
  }

  // The seq of the last event taken; 0 when none is kept.
  async cursor(): Promise<number> {
    const kept: unknown = await requested(this.#db.transaction(STORE).objectStore(STORE).get(CURSOR));
    return cursorOf(kept);
  }

  // Takes one page of a sync that was asked for from `expectCursor`. When the
  // cursor is no longer there, another writer has moved it (7.8), and the page
  // writes nothing and resolves false. Else each item is kept or deleted in
  // the page's order, the counts, the roster and the cursor become the
  // page's, the health becomes the page's when it brought one, and the time
  // of the sync is kept when the page reached head. Resolves true.
  applyPage(page: PageWrite, expectCursor: number): Promise<boolean> {
    return this.#change((store) => [store.get(CURSOR)], (store, [cursor]) => {
      if (cursorOf(cursor) !== expectCursor) return false;
      for (const item of page.items) keep(store, item);
      store.put(page.counts, COUNTS);
      store.put(page.roster, ROSTER);
      if (page.health !== null) store.put(page.health, HEALTH);
      if (page.syncedAt !== null) store.put(page.syncedAt, SYNCED_AT);
      store.put(page.next, CURSOR);
      return true;
    });
  }

  // Takes the event `seq` of the stream. When the cursor is at `seq` or past
  // it, the cache has the event already: nothing is written, and it resolves
  // false. Else the event's item is kept or deleted, or its device takes the
  // place of the roster's entry of the same device id, or joins the roster,
  // and the cursor becomes `seq`. Resolves true.
  applyEvent(seq: number, change: { item?: Item; device?: Device }): Promise<boolean> {
    const { item, device } = change;
    const ask = (store: IDBObjectStore): IDBRequest[] =>
      device === undefined ? [store.get(CURSOR)] : [store.get(CURSOR), store.get(ROSTER)];
    return this.#change(ask, (store, [cursor, kept]) => {
      if (seq <= cursorOf(cursor)) return false;
      if (item !== undefined) keep(store, item);
      if (device !== undefined) {
        const roster = rosterOf(kept) ?? [];
        const place = roster.findIndex((entry) => entry.device_id === device.device_id);
        if (place === -1) roster.push(device);
        else roster[place] = device;
        store.put(roster, ROSTER);
      }
      store.put(seq, CURSOR);
      return true;
    });
  }

  // The cursor becomes `seq` when that is above it: an event that changes nothing the cache keeps.
  async advance(seq: number): Promise<void> {
    await this.#change((store) => [store.get(CURSOR)], (store, [cursor]) => {
      if (seq > cursorOf(cursor)) store.put(seq, CURSOR);
    });
  }

  // After a 410: every snapshot is deleted and the open items hera listed take
  // their place, those of them that are in the unread stream; the cursor
  // becomes `head`, and the time of the sync `syncedAt`. The counts, the
  // health and the roster are left for the sync that follows.
  async replaceAll(open: Item[], head: number, syncedAt: number): Promise<void> {
    await this.#change((store) => [store.getAllKeys()], (store, [keys]) => {
      if (Array.isArray(keys)) for (const key of keys) if (isItemKey(key)) store.delete(key);
      for (const item of open) keep(store, item);
      store.put(head, CURSOR);
      store.put(syncedAt, SYNCED_AT);
    });
  }

  // The 7 days of 7.3, at each open. A sync that reaches head confirms the
  // whole cache. When none has, or the last one is more than CACHE_MAX_AGE_MS
  // before `now`, every key of the store is deleted, so that the cursor reads
  // 0 and the next sync builds the cache again, and it resolves true. Else it
  // resolves false, and nothing is changed. A time that cannot be read
  // confirms nothing, and counts as none.
  pruneStale(now: number): Promise<boolean> {
    return this.#change((store) => [store.get(SYNCED_AT)], (store, [syncedAt]) => {
      if (isMoment(syncedAt) && now - syncedAt <= CACHE_MAX_AGE_MS) return false;
      store.clear();
      return true;
    });
  }

  // The cached item of that notification tag (C7.1), or null when the cache holds none.
  async itemByTag(tag: string): Promise<Item | null> {
    for (const [key, value] of await this.#records()) {
      if (!isItemKey(key)) continue;
      const item = itemOf(value);
      if (item.tag === tag) return item;
    }
    return null;
  }

  // Every record of the store by its key, in the keys' order, from one transaction.
  async #records(): Promise<Map<IDBValidKey, unknown>> {
    const store = this.#db.transaction(STORE).objectStore(STORE);
    const [keys, values]: [IDBValidKey[], unknown[]] = await Promise.all([requested(store.getAllKeys()), requested(store.getAll())]);
    return new Map(keys.map((key, index) => [key, values[index]]));
  }

  // One transaction that reads, then writes by what it read. `ask` makes the
  // reads, at least one; `write` gets their results in the same order, and
  // runs inside the last read's own event, while the transaction is still
  // active, so that no other writer comes between the read and the write. It
  // resolves with what `write` returned once the transaction has completed.
  // When `write` throws, as a put of a value that cannot be stored does, the
  // transaction is aborted, nothing of it is kept, and this rejects with what
  // was thrown; when the transaction fails by itself, with what failed it.
  async #change<T>(ask: (store: IDBObjectStore) => IDBRequest[], write: (store: IDBObjectStore, found: unknown[]) => T): Promise<T> {
    const tx = this.#db.transaction(STORE, "readwrite");
    const done = committed(tx);
    const store = tx.objectStore(STORE);
    const reads = ask(store);
    const written = new Promise<T>((resolve, reject) => {
      reads[reads.length - 1]?.addEventListener("success", () => {
        try {
          resolve(write(store, reads.map((read): unknown => read.result)));
        } catch (error) {
          reject(error);
          tx.abort();
        }
      });
    });
    const [result] = await Promise.all([written, done]);
    return result;
  }
}
