// The marks (the design, 7.3), of two kinds, each under keys of its own in
// the store `marks`, and beside them the store's one record that is no mark:
// the bundle this browser last reloaded for by itself.
//
// The opened marks (S5.7): which items John has opened, so that a row can
// show the dot of one he has not. A mark is the record `{ at: <ms> }`, the
// page's clock when it was set, under the key `opened:<item id>`.
//
// The seen marks (S7.2): the last message John has seen of each chat, so
// that the chat opens where his reading stopped. A mark is the record
// `{ seq: <n>, at: <ms> }`, that message's seq and the page's clock when the
// record was written, under the key `seen:<chat id>`. It is never lowered:
// only a seq above the one kept is written. `lastReadSeq` and
// `setLastReadSeq` of InboxStore.swift, carried, but for that rule: the
// native store kept whatever it was handed.
//
// A mark holds an id and numbers, and no text of any item or chat, so a
// Positron chat has a seen mark as any other. The cache keeps the unread
// stream alone, so a mark cannot go with its item as the native store's did:
// it goes by its own age, 30 days after its record was written. The
// MarksStore reads and deletes no key that begins neither `opened:` nor
// `seen:`.
//
// Every write is one `readwrite` transaction, done when it completes. Once
// the pairing the marks were kept for has ended (`end`), a write of a mark is
// refused before it asks anything of the database: a pairing's commit and a
// revocation empty the store, and a mark set under the old pairing must not
// land among the new one's.
//
// The reload's record (the design, 9.3): the bundle a tab of this browser
// last reloaded for by itself, and when, as `{ bundle: <64 hex>, at: <ms> }`
// under the one key `reloaded`. By it a tab reloads by itself at most once
// for a bundle (app/update.ts). It is the browser's and no pairing's, so its
// two functions, `reloadedFor` and `setReloadedFor`, take the database
// itself and are refused by no pairing's end; the prune never takes it,
// whatever its age, and whatever empties the store takes it with the marks.
import { committed, requested } from "./db";

// How long a mark is kept after it was set.
export const MARKS_MAX_AGE_MS = 30 * 86_400_000;

// The store, and what an opened mark's key and a seen mark's begin with.
const STORE = "marks";
const OPENED = "opened:";
const SEEN = "seen:";
// The key of the reload's record, which begins as neither kind of mark does.
const RELOADED = "reloaded";

function isOpenedKey(key: unknown): key is string {
  return typeof key === "string" && key.startsWith(OPENED);
}

function isSeenKey(key: unknown): key is string {
  return typeof key === "string" && key.startsWith(SEEN);
}

// The key the seen mark of the chat `chatId` is kept under. Whoever reads
// the store's records apart from this file asks here, so that the prefix is
// spelt in this file alone.
export function seenKey(chatId: string): string {
  return SEEN + chatId;
}

// When the mark was set, or null for a record that no call here wrote.
function setAt(kept: unknown): number | null {
  if (typeof kept !== "object" || kept === null || !("at" in kept)) return null;
  return typeof kept.at === "number" ? kept.at : null;
}

// The seq a seen mark's record holds, or null for no record and for one that no call here wrote.
function seqOf(kept: unknown): number | null {
  if (typeof kept !== "object" || kept === null || !("seq" in kept)) return null;
  return typeof kept.seq === "number" && Number.isSafeInteger(kept.seq) ? kept.seq : null;
}

export class MarksStore {
  readonly #db: IDBDatabase;
  readonly #now: () => number;
  #ended = false;

  // `now` is the page's clock, in milliseconds since the epoch.
  constructor(db: IDBDatabase, now: () => number) {
    this.#db = db;
    this.#now = now;
  }

  // The pairing these marks were kept for has ended: no write is made from here on.
  end(): void {
    this.#ended = true;
  }

  // The ids of the items John has opened.
  async opened(): Promise<Set<string>> {
    const keys = await requested(this.#db.transaction(STORE).objectStore(STORE).getAllKeys());
    const ids = new Set<string>();
    for (const key of keys) if (isOpenedKey(key)) ids.add(key.slice(OPENED.length));
    return ids;
  }

  // Marks the item as opened, now. An item already marked keeps the mark it has, and its time.
  async markOpened(itemId: string): Promise<void> {
    const store = this.#write();
    const at = this.#now();
    const read = store.get(OPENED + itemId);
    // The write is asked for inside the read's own event, while the transaction is surely still active.
    read.addEventListener("success", () => {
      if (read.result === undefined) store.put({ at }, OPENED + itemId);
    });
    await committed(store.transaction);
  }

  // The seq of the last message John has seen of the chat, or null when no mark is kept of it.
  async lastSeen(chatId: string): Promise<number | null> {
    const kept: unknown = await requested(this.#db.transaction(STORE).objectStore(STORE).get(seenKey(chatId)));
    return seqOf(kept);
  }

  // John has seen the chat's message `seq`: the mark becomes that seq, with
  // the time now, where it is above the one kept or none is kept. A seq at
  // or under the one kept writes nothing, so that the mark is never lowered,
  // by a message read again or by a write that comes late.
  async setLastSeen(chatId: string, seq: number): Promise<void> {
    const store = this.#write();
    const at = this.#now();
    const read = store.get(seenKey(chatId));
    // The write is asked for inside the read's own event, while the transaction is surely still active.
    read.addEventListener("success", () => {
      const kept = seqOf(read.result);
      if (kept === null || seq > kept) store.put({ seq, at }, seenKey(chatId));
    });
    await committed(store.transaction);
  }

  // Deletes every mark of either kind whose record was written more than
  // MARKS_MAX_AGE_MS before `nowMs`. A mark whose time cannot be read is no
  // call's of this file, and is left.
  async prune(nowMs: number): Promise<void> {
    const store = this.#write();
    const keys = store.getAllKeys();
    const values = store.getAll();
    // Both lists are in the keys' order, and the second read's event comes after the first's.
    values.addEventListener("success", () => {
      const records: unknown[] = values.result;
      keys.result.forEach((key, index) => {
        const at = setAt(records[index]);
        if ((isOpenedKey(key) || isSeenKey(key)) && at !== null && nowMs - at > MARKS_MAX_AGE_MS) store.delete(key);
      });
    });
    await committed(store.transaction);
  }

  // The store in a new `readwrite` transaction of its own; it throws, with nothing asked, once the pairing has ended.
  #write(): IDBObjectStore {
    if (this.#ended) throw new Error("the pairing these marks were kept for has ended");
    return this.#db.transaction(STORE, "readwrite").objectStore(STORE);
  }
}

// The bundle the reload's record names, or null for no record and for one that no call here wrote.
export async function reloadedFor(db: IDBDatabase): Promise<string | null> {
  const kept: unknown = await requested(db.transaction(STORE).objectStore(STORE).get(RELOADED));
  if (typeof kept !== "object" || kept === null || !("bundle" in kept)) return null;
  return typeof kept.bundle === "string" ? kept.bundle : null;
}

// Records that a tab is about to reload by itself for `bundle`, at `at`, the
// page's clock in milliseconds since the epoch, in the place of whatever was
// recorded before. One `readwrite` transaction, done when it has committed.
export async function setReloadedFor(db: IDBDatabase, bundle: string, at: number): Promise<void> {
  const tx = db.transaction(STORE, "readwrite");
  tx.objectStore(STORE).put({ bundle, at }, RELOADED);
  await committed(tx);
}
