// The opened marks (the design, 7.3; S5.7): which items John has opened, so
// that a row can show the dot of one he has not. A mark is the record
// `{ at: <ms> }`, the page's clock when it was set, under the key
// `opened:<item id>` of the store `marks`. It holds an id and a time, and no
// text of any item.
//
// The cache keeps the unread stream alone, so a mark cannot go with its item
// as the native store's did: it goes by its own age, 30 days after it was set.
// The store is also where each chat's last message seen is kept, under keys of
// its own; nothing here reads or deletes a key that does not begin `opened:`.
//
// Every write is one `readwrite` transaction, done when it completes. Once
// the pairing the marks were kept for has ended (`end`), a write is refused
// before it asks anything of the database: a pairing's commit and a
// revocation empty the store, and a mark set under the old pairing must not
// land among the new one's.
import { committed, requested } from "./db";

// How long a mark is kept after it was set.
export const MARKS_MAX_AGE_MS = 30 * 86_400_000;

// The store, and what an opened mark's key begins with.
const STORE = "marks";
const OPENED = "opened:";

function isOpenedKey(key: unknown): key is string {
  return typeof key === "string" && key.startsWith(OPENED);
}

// When the mark was set, or null for a record that no call here wrote.
function setAt(kept: unknown): number | null {
  if (typeof kept !== "object" || kept === null || !("at" in kept)) return null;
  return typeof kept.at === "number" ? kept.at : null;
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

  // Deletes every mark set more than MARKS_MAX_AGE_MS before `nowMs`. A mark
  // whose time cannot be read is no call's of this file, and is left.
  async prune(nowMs: number): Promise<void> {
    const store = this.#write();
    const keys = store.getAllKeys();
    const values = store.getAll();
    // Both lists are in the keys' order, and the second read's event comes after the first's.
    values.addEventListener("success", () => {
      const records: unknown[] = values.result;
      keys.result.forEach((key, index) => {
        const at = setAt(records[index]);
        if (isOpenedKey(key) && at !== null && nowMs - at > MARKS_MAX_AGE_MS) store.delete(key);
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
