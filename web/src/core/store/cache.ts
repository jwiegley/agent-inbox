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
// The store is every tab's and window's of the browser (7.8), each with a
// sync engine of its own, so a write is conditional on where its writer
// stands (Stand): the cache's epoch as the writer read it, and the seq of the
// last event the writer has taken. The epoch is a random id that says which
// cache this is. It is new each time the cache is replaced whole (a resync),
// and gone each time the store is emptied (a pairing's commit, a
// revocation's wipe, the seven days, a record that cannot be read), after
// which the next writer to take a stand gives the cache a new one. A write
// reads the epoch and the cursor in its own transaction and is made only
// where the epoch is the writer's and the cursor is not behind the writer:
// it moves the cursor forward, never back, and never writes into a cache
// that is another one than the writer read. What it found is handed back
// (Found), so that the writer can tell an event the cache had already from a
// cache that was replaced under it.
//
// A record is read back through the wire's own decoders. One that no call here
// wrote, or that a later build's decoder refuses, fails the read with a
// DecodeError and is never passed over, since an item dropped under a cursor
// that stands would be missing for good. The way out is `empty`: the whole
// cache is given up, cursor and all, and the next sync builds it again.
import { DecodeError } from "../wire/decode";
import { decodeDevice } from "../wire/device";
import type { Device } from "../wire/device";
import { decodeHealth } from "../wire/health";
import type { Health } from "../wire/health";
import { newUuid } from "../wire/ids";
import { decodeItem, withheldForm } from "../wire/item";
import type { Item } from "../wire/item";
import type { JsonValue } from "../wire/json";
import { decodeCounts } from "../wire/sync";
import type { Counts } from "../wire/sync";
import { committed, requested } from "./db";

// 7.3: an entry that no sync has confirmed for 7 days is deleted at the next open.
export const CACHE_MAX_AGE_MS = 7 * 86_400_000;

// The store, and its keys: the epoch, five of the last sync, the time the
// first page was read, and one for each snapshot, `item:` and the item's id.
const STORE = "cache";
const EPOCH = "epoch";
const CURSOR = "cursor";
const COUNTS = "counts";
const HEALTH = "health";
const ROSTER = "roster";
const SYNCED_AT = "synced_at";
const STARTED_AT = "started_at";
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

// Where a writer of the cache stands.
export interface Stand {
  // The cache's epoch as the writer read it.
  epoch: string;
  // The seq of the last event the writer has taken; 0 when it has taken none.
  cursor: number;
}

// What a write found when it read the cache, in its own transaction, before it wrote or did not.
export interface Found {
  // Whether the write was made.
  written: boolean;
  // The cache's epoch as the write found it; "" where the store held none.
  epoch: string;
  // The cache's cursor as the write found it.
  cursor: number;
}

// Whether what a write found is another cache than the one the writer stands
// in, or the same one with its cursor behind the writer: it was replaced or
// emptied under the writer, who must take its stand again.
export function movedUnder(at: Stand, found: Found): boolean {
  return found.epoch !== at.epoch || found.cursor < at.cursor;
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
  // The ids of the items whose last snapshot in the page could not be read:
  // what the cache keeps of each, the page's own earlier snapshot included,
  // is marked `superseded`. Left out for none.
  superseded?: string[];
  // Set only for the page that reached `head`.
  syncedAt: number | null;
  // When the page was read, by the page's clock. The first page a cache
  // takes keeps it as the time its catch-up began, by which a cache that no
  // sync has yet confirmed is aged (pruneStale). Left out, the page keeps no
  // such time.
  at?: number;
}

// What the cache keeps of a served item: null when the item is in no run of
// the unread stream; else a copy without its context, and, for a Positron
// item, in its withheld form whatever the gateway sent (C1.6). `item` is left
// as it was; a personal item's copy shares its parts with it. The copy
// carries the item's `superseded`, which is false for every item the wire
// brought.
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

// The epoch, "" when the store holds none. One that is no text, or is empty, is a record no call here wrote.
function epochOf(kept: unknown): string {
  if (kept === undefined) return "";
  if (typeof kept !== "string" || kept === "") throw new DecodeError("dataCorrupted", EPOCH);
  return kept;
}

// A snapshot as it was kept. The mark `superseded` is the cache's own, and no key of the wire, so it is read here.
function itemOf(kept: unknown): Item {
  const item = decodeItem(jsonOf(kept), "item");
  item.superseded = typeof kept === "object" && kept !== null && "superseded" in kept && kept.superseded === true;
  return item;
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

// Marks the snapshot kept of the item `id`, when one is kept, as
// `superseded`: hera has sent a later snapshot of the item, which could not
// be read (C0.2), so the kept one is no longer the item as it stands, and is
// shown as needing the pane until a snapshot that can be read takes its
// place (wire/item.ts). The read and the write are requests of the caller's
// transaction, made in its order: the read sees what an earlier request of
// the same transaction kept.
function supersede(store: IDBObjectStore, id: string): void {
  const read = store.get(ITEM + id);
  read.addEventListener("success", () => {
    const kept: unknown = read.result;
    if (typeof kept === "object" && kept !== null) store.put({ ...kept, superseded: true }, ITEM + id);
  });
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

  // Where a writer that begins now stands: the cache's epoch and its cursor,
  // from one transaction. A store that holds no epoch, a new one or one that
  // was emptied, is given a new epoch here, so that no two caches ever have
  // the same one.
  stand(): Promise<Stand> {
    return this.#change((store) => [store.get(EPOCH), store.get(CURSOR)], (store, [kept, cursor]) => {
      const at = { epoch: epochOf(kept), cursor: cursorOf(cursor) };
      if (at.epoch === "") {
        at.epoch = newUuid();
        store.put(at.epoch, EPOCH);
      }
      return at;
    });
  }

  // Takes one page of a sync that was asked for from `at`. It is written only
  // where the cache is the writer's and its cursor is still where the page
  // was asked from: each item is kept or deleted in the page's order, the
  // counts, the roster and the cursor become the page's, the health becomes
  // the page's when it brought one, and the time of the sync is kept when
  // the page reached head. Where another writer has moved the cursor
  // meanwhile (7.8), nothing is written, and what was found says how far.
  applyPage(page: PageWrite, at: Stand): Promise<Found> {
    return this.#change((store) => [store.get(EPOCH), store.get(CURSOR), store.get(STARTED_AT)], (store, [epoch, cursor, startedAt]) => {
      const found = { written: false, epoch: epochOf(epoch), cursor: cursorOf(cursor) };
      if (found.epoch !== at.epoch || found.cursor !== at.cursor || page.next < found.cursor) return found;
      for (const item of page.items) keep(store, item);
      for (const id of page.superseded ?? []) supersede(store, id);
      store.put(page.counts, COUNTS);
      store.put(page.roster, ROSTER);
      if (page.health !== null) store.put(page.health, HEALTH);
      if (page.syncedAt !== null) store.put(page.syncedAt, SYNCED_AT);
      if (page.at !== undefined && startedAt === undefined) store.put(page.at, STARTED_AT);
      store.put(page.next, CURSOR);
      return { ...found, written: true };
    });
  }

  // Takes the event `seq` of the stream for a writer that stands at `at`. It
  // is written only where the cache is the writer's, its cursor is not behind
  // the writer, and the cursor is below `seq`: the event's item is kept or
  // deleted, or the snapshot kept of the item `superseded` is marked so, or
  // its device takes the place of the roster's entry of the same device id,
  // or joins the roster, and the cursor becomes `seq`. Where the cursor is at
  // `seq` or past it, the cache has the event already, from another writer,
  // and nothing is written.
  applyEvent(seq: number, change: { item?: Item; device?: Device; superseded?: string }, at: Stand): Promise<Found> {
    const { item, device, superseded } = change;
    const ask = (store: IDBObjectStore): IDBRequest[] =>
      device === undefined ? [store.get(EPOCH), store.get(CURSOR)] : [store.get(EPOCH), store.get(CURSOR), store.get(ROSTER)];
    return this.#change(ask, (store, [epoch, cursor, kept]) => {
      const found = { written: false, epoch: epochOf(epoch), cursor: cursorOf(cursor) };
      if (movedUnder(at, found) || seq <= found.cursor) return found;
      if (item !== undefined) keep(store, item);
      if (superseded !== undefined) supersede(store, superseded);
      if (device !== undefined) {
        const roster = rosterOf(kept) ?? [];
        const place = roster.findIndex((entry) => entry.device_id === device.device_id);
        if (place === -1) roster.push(device);
        else roster[place] = device;
        store.put(roster, ROSTER);
      }
      store.put(seq, CURSOR);
      return { ...found, written: true };
    });
  }

  // The cursor becomes `seq` on the same conditions: an event that changes nothing the cache keeps.
  advance(seq: number, at: Stand): Promise<Found> {
    return this.applyEvent(seq, {}, at);
  }

  // After a 410: the cache is replaced whole, for a writer that stands at
  // `at`. Every snapshot is deleted and the open items hera listed take their
  // place, those of them that are in the unread stream; the cursor becomes
  // `head`, and the time of the sync `syncedAt`; and the cache has a new
  // epoch, by which every other writer learns that it was replaced. The
  // counts, the health and the roster are left for the sync that follows.
  // Resolves with the writer's new stand.
  //
  // It is made only where the cache is still the one the writer read. Where
  // another writer has replaced it or the store was emptied meanwhile,
  // nothing is written, and it resolves null.
  //
  // Nor is it made, and it resolves null in the same way, where the cursor
  // stands above both the writer's own place and `head`: another writer of
  // this cache, a tab whose stream is open, has stored events past the head
  // the open items were read at while they were on their way, and the
  // replacement would take the cursor back over them, and put back as open
  // an item hera has withdrawn since (7.8). The writer then takes its place
  // from the cache as it stands. A `head` below the cursor is by itself no
  // reason: where hera's own log has gone back, the cursor is still at the
  // writer's place, hera answers it 410, and this replacement at the lower
  // head is the only way out.
  replaceAll(open: Item[], head: number, syncedAt: number, at: Stand): Promise<Stand | null> {
    return this.#change((store) => [store.get(EPOCH), store.get(CURSOR), store.getAllKeys()], (store, [epoch, cursor, keys]) => {
      if (epochOf(epoch) !== at.epoch) return null;
      const stored = cursorOf(cursor);
      if (stored > at.cursor && stored > head) return null;
      if (Array.isArray(keys)) for (const key of keys) if (isItemKey(key)) store.delete(key);
      for (const item of open) keep(store, item);
      const now = { epoch: newUuid(), cursor: head };
      store.put(now.epoch, EPOCH);
      store.put(head, CURSOR);
      store.put(syncedAt, SYNCED_AT);
      return now;
    });
  }

  // The 7 days of 7.3, at each open. A sync that reaches head confirms the
  // whole cache, and the cache is aged from the last one. Where none has
  // reached head yet, it is aged from the time its first page was read: a
  // first catch-up that the page was closed on keeps the pages it applied,
  // and goes on from the cursor at the next open. When that time is more
  // than CACHE_MAX_AGE_MS before `now`, or the cache keeps neither time,
  // every key of the store is deleted, so that the cursor reads 0, no epoch
  // is left and the next sync builds the cache again, and it resolves true.
  // Else it resolves false, and nothing is changed. A time that cannot be
  // read confirms nothing, and counts as none.
  pruneStale(now: number): Promise<boolean> {
    return this.#change((store) => [store.get(SYNCED_AT), store.get(STARTED_AT)], (store, [syncedAt, startedAt]) => {
      const since = syncedAt === undefined ? startedAt : syncedAt;
      if (isMoment(since) && now - since <= CACHE_MAX_AGE_MS) return false;
      store.clear();
      return true;
    });
  }

  // Gives the whole cache up: every key of the store `cache` is deleted, its
  // cursor and its epoch among them, and no other store is touched, the key
  // least of all. It is the way out of a record that cannot be read: the
  // next writer to take a stand finds a new, empty cache, and its sync
  // builds it again from hera.
  async empty(): Promise<void> {
    const tx = this.#db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).clear();
    await committed(tx);
  }

  // The roster as the cache holds it, read by itself; null when none is kept.
  async roster(): Promise<Device[] | null> {
    const kept: unknown = await requested(this.#db.transaction(STORE).objectStore(STORE).get(ROSTER));
    return rosterOf(kept);
  }

  // The cached item of that id, in the form the cache keeps and with the
  // cache's own mark, from one read of its own record; null when the cache
  // holds none, as for an item that is in no run of the unread stream.
  async item(id: string): Promise<Item | null> {
    const kept: unknown = await requested(this.#db.transaction(STORE).objectStore(STORE).get(ITEM + id));
    return kept === undefined ? null : itemOf(kept);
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
