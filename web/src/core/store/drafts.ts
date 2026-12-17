// The drafts (the design, 7.3): what John has typed and not sent, in a
// sheet over an item or in a chat's composer. A draft is the text itself,
// under the key `draft:<item or chat id>` of the store `drafts`.
//
// The condition of a steward's letter sheet is kept beside it (the parity
// pass's Task 30), the text itself under the key `condition:<item id>`: the
// words John typed to narrow the letter, which a reload of the page would
// otherwise lose. The letter he chose has no record, here or in any store:
// it stands for the words it was chosen on, and is the page's memory alone
// (item/sheets.ts).
//
// A Positron item's or chat's draft is never stored (C1.6), and neither is
// a Positron item's condition: the caller says what the record's item is
// each time it writes, and a write for a Positron one keeps nothing and
// deletes what the store held under the id, the draft and the condition, so
// that both leave the store once an item has turned Positron. Such words
// live in memory only, with whoever holds them.
//
// Every write is one `readwrite` transaction, done when it completes. Once
// the pairing the drafts were kept for has ended (`end`), a write is refused
// before it asks anything of the database: a pairing's commit and a
// revocation empty the store, conditions and all, and a text begun under the
// old pairing must not land among the new one's.
import { committed, requested } from "./db";

// The store, and what a draft's key and a condition's begin with.
const STORE = "drafts";
const DRAFT = "draft:";
const CONDITION = "condition:";

// The key a draft is kept under: `draft:` and the id of its item or chat. The
// cache's sweep of a Positron snapshot deletes that key in its own
// transaction (cache.ts), and the prefix is spelt here alone.
export function draftKey(id: string): string {
  return DRAFT + id;
}

// The key a letter sheet's condition is kept under: `condition:` and the id
// of its item. The cache's sweep deletes it as it deletes the draft's, and
// the prefix is spelt here alone.
export function conditionKey(id: string): string {
  return CONDITION + id;
}

// The id of the item or chat that a key of the store is kept under, a
// draft's or a condition's; null for a key that is neither. The cache asks
// it of every key when a replacement lists whose words the stores hold
// (cache.ts), and the prefixes are spelt here alone.
export function draftedFor(key: unknown): string | null {
  if (typeof key !== "string") return null;
  if (key.startsWith(DRAFT)) return key.slice(DRAFT.length);
  return key.startsWith(CONDITION) ? key.slice(CONDITION.length) : null;
}

export class DraftStore {
  readonly #db: IDBDatabase;
  #ended = false;

  constructor(db: IDBDatabase) {
    this.#db = db;
  }

  // The pairing these drafts were kept for has ended: no write is made from here on.
  end(): void {
    this.#ended = true;
  }

  // The draft kept under the id, or null when there is none. A record that is no text is none.
  get(id: string): Promise<string | null> {
    return this.#read(draftKey(id));
  }

  // Keeps `text` as the draft of the id, in place of the one kept before.
  // `null` and the empty text delete the record. For a Positron item or chat
  // nothing is kept, whatever the text, and every record under the id is
  // deleted, its condition with its draft.
  set(id: string, text: string | null, of: { positron: boolean }): Promise<void> {
    return of.positron ? this.#forget(id) : this.#keep(draftKey(id), text);
  }

  // The condition kept of the item's letter sheet, or null when there is
  // none. A record that is no text is none: the store keeps the condition's
  // words and nothing else of the sheet.
  condition(id: string): Promise<string | null> {
    return this.#read(conditionKey(id));
  }

  // Keeps `text` as the condition of the item's letter sheet, in place of
  // the one kept before. `null` and the empty text delete the record. For a
  // Positron item nothing is kept, whatever the text, and every record under
  // the id is deleted, its draft with its condition.
  setCondition(id: string, text: string | null, of: { positron: boolean }): Promise<void> {
    return of.positron ? this.#forget(id) : this.#keep(conditionKey(id), text);
  }

  // The text kept under `key`; null for no record, for one that is no text, and for the empty text.
  async #read(key: string): Promise<string | null> {
    const kept: unknown = await requested(this.#db.transaction(STORE).objectStore(STORE).get(key));
    return typeof kept === "string" && kept !== "" ? kept : null;
  }

  // One transaction that puts the text under `key`, or deletes that key for
  // null and for the empty text. It rejects, with nothing asked, once the
  // pairing has ended.
  async #keep(key: string, text: string | null): Promise<void> {
    const store = this.#write();
    if (text === null || text === "") store.delete(key);
    else store.put(text, key);
    await committed(store.transaction);
  }

  // One transaction that deletes both records under the id, the draft and
  // the condition: the item is a Positron item, and the store holds no word
  // John typed for one (C1.6). It rejects, with nothing asked, once the
  // pairing has ended.
  async #forget(id: string): Promise<void> {
    const store = this.#write();
    store.delete(draftKey(id));
    store.delete(conditionKey(id));
    await committed(store.transaction);
  }

  // The store in a new `readwrite` transaction of its own; it throws, with nothing asked, once the pairing has ended.
  #write(): IDBObjectStore {
    if (this.#ended) throw new Error("the pairing these drafts were kept for has ended");
    return this.#db.transaction(STORE, "readwrite").objectStore(STORE);
  }
}
