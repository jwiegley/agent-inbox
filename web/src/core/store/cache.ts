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
// A write of a Positron snapshot reaches two other stores in that same
// transaction, and no write reaches them otherwise, but a replacement, which
// reads them, and the settling of what it left owed (below) (C1.6, C3.4): once an
// item is Positron's, the draft and the letter sheet's condition kept under
// its id, every chat message that waits for it in the outbox, and the title
// that an answer waiting for it there was entered under, are words the
// stores may not hold, and they leave with the write that makes the item
// Positron's here, so that no reader finds the withheld snapshot beside them
// (`sweep`). The removed messages are handed out once, from memory
// (`takeTurnedPositron`), to whoever gives their text back to John.
//
// A record may come to stand beside a Positron snapshot all the same, after
// the write that swept: a window that had not yet heard of the item's turn
// wrote it, or a build before the sweep reached it left it. So the same
// sweep is made, with no write of the cache, for every item the cache holds
// as a Positron item, at the start of each session (`sweepPositron`).
//
// A replacement of the cache (a resync) is handed the open items alone, and
// of an item that left the stream in the events it passed over hera says
// nothing there: such an item may have turned Positron first, and a walk of
// those events would have been handed its snapshot and swept for it. So a
// replacement that is made lists, under the key `owed` and in its own
// transaction, the id of every item whose words the two stores hold and it
// did not bring (`owe`). The sync engine asks hera of those ids
// (`GET /v1/items?ids=`), and what hera answered settles them
// (`settleOwed`): the words of each one that hera did not name as an item
// that is not Positron's are swept as a Positron snapshot's write sweeps
// them, and the ids leave the list. Until hera has answered, the list stays
// in the store, through a reload of the page too (C1.6; CC-195).
//
// The store is every tab's and window's of the browser (7.8), each with a
// sync engine of its own, so a write is conditional on where its writer
// stands (Stand): the cache's epoch as the writer read it, and the seq of the
// last event the writer has taken. The epoch is a random id that says which
// cache this is. It is new each time the cache is replaced whole (a resync),
// and gone each time the store is emptied (a pairing's commit, a
// revocation's wipe, the seven days, the cache of a build before the flag, a
// record that cannot be read), after which the next writer to take a stand
// gives the cache a new one. A write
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
import { conditionKey, draftKey, draftedFor } from "./drafts";

// 7.3: an entry that no sync has confirmed for 7 days is deleted at the next open.
export const CACHE_MAX_AGE_MS = 7 * 86_400_000;

// The store, and its keys: the epoch, five of the last sync, the time the
// first page was read, the ids a replacement owes hera's word on, and one
// for each snapshot, `item:` and the item's id.
const STORE = "cache";
// The two stores a Positron snapshot's write also reaches.
const OUTBOX = "outbox";
const DRAFTS = "drafts";
const EPOCH = "epoch";
const CURSOR = "cursor";
const COUNTS = "counts";
const HEALTH = "health";
const ROSTER = "roster";
const SYNCED_AT = "synced_at";
const STARTED_AT = "started_at";
const OWED = "owed";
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
  delete kept.direct;
  kept.context_format = null;
  // Nor the context of any question of a form that says all its questions (C8.30): a context is the one item's fetch's, and is kept nowhere.
  if (kept.form !== null && kept.form.questions !== null)
    kept.form = { ...kept.form, questions: kept.form.questions.map((question) => ({ ...question, context: null })) };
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

// Whether the health a cache keeps was written by a build before the flag on
// a session (J272; CC-249): one that this build decoded says of every gateway
// whether it has the flag (`session_flags`). Such a build kept each item of a
// flagged session without hera's stamp (`asker.flagged`), and no later event
// brings an item again that does not change. No health says nothing of it.
function knewNoFlag(kept: unknown): boolean {
  return typeof kept === "object" && kept !== null && !("session_flags" in kept);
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

// The ids a replacement left owed, [] when the store holds none. A record that is no list of texts is one no call here wrote.
function owedOf(kept: unknown): string[] {
  if (kept === undefined) return [];
  if (!Array.isArray(kept) || !kept.every((id): id is string => typeof id === "string")) throw new DecodeError("dataCorrupted", OWED);
  return kept;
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

// The key the snapshot of the item `id` is kept under. A store that reads
// the cache's record of an item in a transaction of its own asks here, so
// that the prefix is spelt in this file alone.
export function itemKey(id: string): string {
  return ITEM + id;
}

// Whether a record of the store, as a read of an item's key gave it, is a
// Positron item's snapshot: its own `positron` is true. No record (undefined)
// and a record that no call here wrote are none. It reads the one key and
// decodes nothing, for a reader that only has to know whether the words of
// that item may be stored (C1.6).
export function keptAsPositron(record: unknown): boolean {
  return typeof record === "object" && record !== null && Object.hasOwn(record, "positron") && Reflect.get(record, "positron") === true;
}

// Keeps the item's cached form under its key, or deletes that key when the item has left the stream.
function keep(store: IDBObjectStore, item: Item): void {
  const form = cachedForm(item);
  if (form === null) store.delete(itemKey(item.id));
  else store.put(form, itemKey(item.id));
}

// Marks the snapshot kept of the item `id`, when one is kept, as
// `superseded`: hera has sent a later snapshot of the item, which could not
// be read (C0.2), so the kept one is no longer the item as it stands, and is
// shown as needing the pane until a snapshot that can be read takes its
// place (wire/item.ts). The read and the write are requests of the caller's
// transaction, made in its order: the read sees what an earlier request of
// the same transaction kept.
function supersede(store: IDBObjectStore, id: string): void {
  const read = store.get(itemKey(id));
  read.addEventListener("success", () => {
    const kept: unknown = read.result;
    if (typeof kept === "object" && kept !== null) store.put({ ...kept, superseded: true }, itemKey(id));
  });
}

// The ids of the Positron snapshots among the items a write is handed, each
// once: those the write keeps, withheld, and those it deletes the key of,
// being in no run of the stream.
function positronIds(items: readonly Item[]): string[] {
  return [...new Set(items.filter((item) => item.positron).map((item) => item.id))];
}

// Whether a record of the store `outbox` is a chat message that waits for
// one of `ids`: its own keys read `kind: "message"` and that id as `target`.
// The device it was given under is not asked: the words of a Positron chat
// are none the store may hold, whoever's they are. An answer is no message,
// and stays; what it holds of the item's words is its title (`titledFor`).
function waitsFor(record: unknown, ids: readonly string[]): boolean {
  if (typeof record !== "object" || record === null) return false;
  const kept: { kind?: unknown; target?: unknown } = record;
  return kept.kind === "message" && typeof kept.target === "string" && ids.includes(kept.target);
}

// Whether a record of the store `outbox` names one of `ids` as its target
// under a title other than that id: the title the item's asker had when the
// record was entered. A Positron item's title is text no store may hold
// (C1.6; the design, 7.3), so such a record is rewritten under the item's
// id, which is what an entry is titled by when its item gives no title; the
// device it was given under is not asked. The sweep rewrites it, and the
// outbox itself for one item (Outbox.withholdTitle): the rule is spelt here
// alone.
export function titledFor(record: unknown, ids: readonly string[]): record is { target: string } {
  if (typeof record !== "object" || record === null || Array.isArray(record)) return false;
  const kept: { target?: unknown; title?: unknown } = record;
  return typeof kept.target === "string" && ids.includes(kept.target) && kept.title !== kept.target;
}

// What the write of the Positron snapshots `ids` takes out of the other two
// stores, as requests of the write's own transaction `tx`, which is open
// over them: the records `draft:<id>` and `condition:<id>` of each; every
// record of the outbox that is a message waiting for one of them (waitsFor);
// and the title of every other record of the outbox that names one of them,
// an answer's, which becomes the item's id while the answer stays and waits
// (titledFor). The outbox has no index, so it is read whole, and each
// deletion and each rewriting is asked for inside that read's own event.
// Each record deleted joins `removed`, as the store held it; they are
// removed only once the transaction has completed.
function sweep(tx: IDBTransaction, ids: readonly string[], removed: unknown[]): void {
  const drafts = tx.objectStore(DRAFTS);
  for (const id of ids) {
    drafts.delete(draftKey(id));
    drafts.delete(conditionKey(id));
  }
  const outbox = tx.objectStore(OUTBOX);
  const keys = outbox.getAllKeys();
  const values = outbox.getAll();
  // Both lists are in the keys' order, and the second read's event comes after the first's.
  values.addEventListener("success", () => {
    const records: unknown[] = values.result;
    keys.result.forEach((key, index) => {
      const record = records[index];
      if (waitsFor(record, ids)) {
        outbox.delete(key);
        removed.push(record);
      } else if (titledFor(record, ids)) {
        outbox.put({ ...record, title: record.target }, key);
      }
    });
  });
}

// The item a record of the store `outbox` holds words of, in the sweep's own
// sense: the chat a message waits for, or the item an answer is titled by;
// null for a record that holds none, as an answer under its item's id.
function wordsOf(record: unknown): string | null {
  if (typeof record !== "object" || record === null) return null;
  const target: unknown = Reflect.get(record, "target");
  return typeof target === "string" && (waitsFor(record, [target]) || titledFor(record, [target])) ? target : null;
}

// What a replacement of the cache leaves owed (the head of this file), as
// requests of its own transaction `tx`, which is open over the three stores:
// the id of every item, each once and in the order of the ids, that a draft
// or a condition is kept under or that a record of the outbox holds words of
// (`wordsOf`), and that is none of `brought`, the open items the replacement
// was handed, of each of which hera has just said whether it is Positron's.
// The list takes the place of the one kept before, since it is read from the
// stores as they stand; where it is empty the key is deleted. The drafts'
// keys are read before the outbox, and the list is written inside the
// outbox's own event.
function owe(tx: IDBTransaction, brought: ReadonlySet<string>): void {
  const ids = new Set<string>();
  const note = (id: string | null): void => {
    if (id !== null && !brought.has(id)) ids.add(id);
  };
  const drafts = tx.objectStore(DRAFTS).getAllKeys();
  drafts.addEventListener("success", () => {
    for (const key of drafts.result) note(draftedFor(key));
  });
  const outbox = tx.objectStore(OUTBOX).getAll();
  outbox.addEventListener("success", () => {
    const records: unknown[] = outbox.result;
    for (const record of records) note(wordsOf(record));
    const store = tx.objectStore(STORE);
    if (ids.size === 0) store.delete(OWED);
    else store.put([...ids].sort(), OWED);
  });
}

export class Cache {
  readonly #db: IDBDatabase;
  // The outbox's records that this cache's writes of Positron snapshots have
  // removed and nobody has taken yet, in the order removed. In memory only:
  // they are the words the stores gave up.
  #turned: unknown[] = [];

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

  // When a sync last confirmed the cache, by the page's clock: a page that
  // reached hera's head, or a resync's replacement; null when none has, as
  // in a new store and in one that was emptied.
  async syncedAt(): Promise<number | null> {
    const kept: unknown = await requested(this.#db.transaction(STORE).objectStore(STORE).get(SYNCED_AT));
    return syncedAtOf(kept);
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
  // A page that is written sweeps for each Positron snapshot it carries.
  applyPage(page: PageWrite, at: Stand): Promise<Found> {
    return this.#change((store) => [store.get(EPOCH), store.get(CURSOR), store.get(STARTED_AT)], (store, [epoch, cursor, startedAt], made) => {
      const found = { written: false, epoch: epochOf(epoch), cursor: cursorOf(cursor) };
      if (found.epoch !== at.epoch || found.cursor !== at.cursor || page.next < found.cursor) return found;
      made();
      for (const item of page.items) keep(store, item);
      for (const id of page.superseded ?? []) supersede(store, id);
      store.put(page.counts, COUNTS);
      store.put(page.roster, ROSTER);
      if (page.health !== null) store.put(page.health, HEALTH);
      if (page.syncedAt !== null) store.put(page.syncedAt, SYNCED_AT);
      if (page.at !== undefined && startedAt === undefined) store.put(page.at, STARTED_AT);
      store.put(page.next, CURSOR);
      return { ...found, written: true };
    }, positronIds(page.items));
  }

  // Takes the event `seq` of the stream for a writer that stands at `at`. It
  // is written only where the cache is the writer's, its cursor is not behind
  // the writer, and the cursor is below `seq`: the event's item is kept or
  // deleted, or the snapshot kept of the item `superseded` is marked so, or
  // its device takes the place of the roster's entry of the same device id,
  // or joins the roster, and the cursor becomes `seq`. Where the cursor is at
  // `seq` or past it, the cache has the event already, from another writer,
  // and nothing is written. An event that is written sweeps for its item
  // where that is a Positron snapshot.
  applyEvent(seq: number, change: { item?: Item; device?: Device; superseded?: string }, at: Stand): Promise<Found> {
    const { item, device, superseded } = change;
    const ask = (store: IDBObjectStore): IDBRequest[] =>
      device === undefined ? [store.get(EPOCH), store.get(CURSOR)] : [store.get(EPOCH), store.get(CURSOR), store.get(ROSTER)];
    return this.#change(ask, (store, [epoch, cursor, kept], made) => {
      const found = { written: false, epoch: epochOf(epoch), cursor: cursorOf(cursor) };
      if (movedUnder(at, found) || seq <= found.cursor) return found;
      made();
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
    }, item === undefined ? [] : positronIds([item]));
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
  //
  // A replacement that is made sweeps for each Positron snapshot among the
  // open items, and lists the items whose words the stores hold and it did
  // not bring as owed hera's word (`owe`): so its one transaction is over
  // the three stores, whatever it is handed.
  replaceAll(open: Item[], head: number, syncedAt: number, at: Stand): Promise<Stand | null> {
    return this.#change((store) => [store.get(EPOCH), store.get(CURSOR), store.getAllKeys()], (store, [epoch, cursor, keys], made) => {
      if (epochOf(epoch) !== at.epoch) return null;
      const stored = cursorOf(cursor);
      if (stored > at.cursor && stored > head) return null;
      made();
      if (Array.isArray(keys)) for (const key of keys) if (isItemKey(key)) store.delete(key);
      for (const item of open) keep(store, item);
      const now = { epoch: newUuid(), cursor: head };
      store.put(now.epoch, EPOCH);
      store.put(head, CURSOR);
      store.put(syncedAt, SYNCED_AT);
      owe(store.transaction, new Set(open.map((item) => item.id)));
      return now;
    }, positronIds(open), true);
  }

  // The ids the last replacement left owed hera's word, and no settling has
  // taken since (the head of this file), in the order of the ids; [] when
  // none is owed.
  async owed(): Promise<string[]> {
    const kept: unknown = await requested(this.#db.transaction(STORE).objectStore(STORE).get(OWED));
    return owedOf(kept);
  }

  // Settles `asked`, ids that were owed, by what hera answered of them:
  // `personal` are those of them hera named as items that are not
  // Positron's, and their words stay. For every other, an item hera named as
  // Positron's, one she holds no more and one whose answer could not be read,
  // the two stores give up what a write of its Positron snapshot takes out
  // of them (`sweep`): nothing says its words may be stored (C1.6). All of
  // `asked` leave the list, in the same transaction; nothing else of the
  // cache is changed, so it asks nothing of where a writer stands, as
  // `sweepPositron` does not. What it removed of the outbox joins what
  // `takeTurnedPositron` hands out, once the transaction has completed.
  settleOwed(asked: readonly string[], personal: readonly string[]): Promise<void> {
    const turned = asked.filter((id) => !personal.includes(id));
    return this.#change((store) => [store.get(OWED)], (store, [kept], made) => {
      const left = owedOf(kept).filter((id) => !asked.includes(id));
      if (left.length === 0) store.delete(OWED);
      else store.put(left, OWED);
      made();
    }, turned, true);
  }

  // The sweep with no write of the cache, which the start of a session asks
  // for: one transaction over the three stores reads every record of the
  // cache, and for the items it holds as Positron items takes out of the
  // drafts and the outbox what a write of their snapshots takes out
  // (`sweep`). Nothing of the cache itself is changed, its cursor and its
  // epoch least of all, so it asks nothing of where a writer stands. What it
  // removed of the outbox joins what `takeTurnedPositron` hands out, once
  // the transaction has completed. A cache that holds no Positron item
  // sweeps nothing.
  async sweepPositron(): Promise<void> {
    const tx = this.#db.transaction([STORE, OUTBOX, DRAFTS], "readwrite");
    const done = committed(tx);
    const store = tx.objectStore(STORE);
    const keys = store.getAllKeys();
    const values = store.getAll();
    const removed: unknown[] = [];
    // Both lists are in the keys' order, and the second read's event comes after the first's.
    values.addEventListener("success", () => {
      const records: unknown[] = values.result;
      const ids: string[] = [];
      keys.result.forEach((key, index) => {
        if (isItemKey(key) && keptAsPositron(records[index])) ids.push(key.slice(ITEM.length));
      });
      if (ids.length > 0) sweep(tx, ids, removed);
    });
    await done;
    this.#turned.push(...removed);
  }

  // The records of the outbox that this cache's writes and its sweeps have
  // removed since this was last called, for chats that turned Positron: each
  // as the store
  // held it, of whatever device, in the order removed, and handed out once.
  // The cache names no device and reads no entry: the outbox's `entriesOf`
  // reads this device's messages from them, oldest first. They are kept in
  // memory alone until taken, so whoever writes through this cache takes
  // them after its writes. A write that failed, or was not made, removed
  // nothing and adds nothing here.
  takeTurnedPositron(): unknown[] {
    const taken = this.#turned;
    this.#turned = [];
    return taken;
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
  //
  // The cache of a build that knew of no flag on a session (J272) is given
  // up in the same way, whatever its age (`knewNoFlag`): once, since this
  // build keeps the word by which it is known.
  pruneStale(now: number): Promise<boolean> {
    return this.#change((store) => [store.get(SYNCED_AT), store.get(STARTED_AT), store.get(HEALTH)], (store, [syncedAt, startedAt, health]) => {
      const since = syncedAt === undefined ? startedAt : syncedAt;
      if (isMoment(since) && now - since <= CACHE_MAX_AGE_MS && !knewNoFlag(health)) return false;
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
    const kept: unknown = await requested(this.#db.transaction(STORE).objectStore(STORE).get(itemKey(id)));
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
  //
  // `positron` names the Positron snapshots the write is handed, none for
  // most writes. With none the transaction is over the store `cache` alone,
  // as every write's was before a chat could wait in the outbox, unless the
  // caller says `wide`, as a replacement does, which reads the other two
  // stores itself. With any it
  // is over the outbox and the drafts as well, and `write` is given `made`
  // to call where it finds that the write is to be made, and only there:
  // the call asks, in that same event, for what those snapshots take out of
  // the two stores (`sweep`). A write that is not made, its writer standing
  // elsewhere, calls nothing and sweeps nothing. What was removed joins what
  // `takeTurnedPositron` hands out once the transaction has completed, and
  // never when it did not.
  async #change<T>(ask: (store: IDBObjectStore) => IDBRequest[], write: (store: IDBObjectStore, found: unknown[], made: () => void) => T,
    positron: readonly string[] = [], wide: boolean = false): Promise<T> {
    const tx = positron.length === 0 && !wide ? this.#db.transaction(STORE, "readwrite") : this.#db.transaction([STORE, OUTBOX, DRAFTS], "readwrite");
    const done = committed(tx);
    const store = tx.objectStore(STORE);
    const reads = ask(store);
    const removed: unknown[] = [];
    const made = (): void => {
      if (positron.length > 0) sweep(tx, positron, removed);
    };
    const written = new Promise<T>((resolve, reject) => {
      reads[reads.length - 1]?.addEventListener("success", () => {
        try {
          resolve(write(store, reads.map((read): unknown => read.result), made));
        } catch (error) {
          reject(error);
          tx.abort();
        }
      });
    });
    const [result] = await Promise.all([written, done]);
    this.#turned.push(...removed);
    return result;
  }
}
