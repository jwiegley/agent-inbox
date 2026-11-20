// The drafts (the design, 7.3): what John has typed and not sent, in a
// sheet over an item or in a chat's composer. A draft is the text itself,
// under the key `draft:<item or chat id>` of the store `drafts`.
//
// A Positron item's or chat's draft is never stored (C1.6): the caller says
// what the draft's item is each time it writes, and a write for a Positron
// one keeps nothing and deletes what the store held under the id, so that
// the draft of an item that has turned Positron leaves the store. Such a
// draft lives in memory only, with the screen that holds it.
//
// Every write is one `readwrite` transaction, done when it completes. Once
// the pairing the drafts were kept for has ended (`end`), a write is refused
// before it asks anything of the database: a pairing's commit and a
// revocation empty the store, and a draft begun under the old pairing must
// not land among the new one's.
import { committed, requested } from "./db";

// The store, and what a draft's key begins with.
const STORE = "drafts";
const DRAFT = "draft:";

// The key a draft is kept under: `draft:` and the id of its item or chat. The
// cache's sweep of a Positron snapshot deletes that key in its own
// transaction (cache.ts), and the prefix is spelt here alone.
export function draftKey(id: string): string {
  return DRAFT + id;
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
  async get(id: string): Promise<string | null> {
    const kept: unknown = await requested(this.#db.transaction(STORE).objectStore(STORE).get(draftKey(id)));
    return typeof kept === "string" && kept !== "" ? kept : null;
  }

  // Keeps `text` as the draft of the id, in place of the one kept before.
  // `null` and the empty text delete the record. For a Positron item or chat
  // nothing is kept, whatever the text, and any record under the id is deleted.
  set(id: string, text: string | null, of: { positron: boolean }): Promise<void> {
    return this.#keep(id, of.positron || text === "" ? null : text);
  }

  // Deletes the draft of the id, when one is kept.
  remove(id: string): Promise<void> {
    return this.#keep(id, null);
  }

  // One transaction that puts the text under the id's key, or deletes that
  // key for null. It rejects, with nothing asked, once the pairing has ended.
  async #keep(id: string, text: string | null): Promise<void> {
    if (this.#ended) throw new Error("the pairing these drafts were kept for has ended");
    const tx = this.#db.transaction(STORE, "readwrite");
    if (text === null) tx.objectStore(STORE).delete(draftKey(id));
    else tx.objectStore(STORE).put(text, draftKey(id));
    await committed(tx);
  }
}
