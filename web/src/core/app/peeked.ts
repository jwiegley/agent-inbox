// The items a hidden page's listener brought (J224; net/listen.ts; the
// session's `peek`): the latest snapshot of each, kept beside what the
// session holds of the stream and never among it, in memory alone, until
// the engine is heard anew and its own events have brought them.
//
// A Positron item's snapshot is kept in its withheld form, whatever the
// stream carried and whatever the snapshot says of itself (C1.6): the text
// set is taken out as the snapshot is taken in, before it is held anywhere,
// so that nothing a hidden page keeps holds a word of a Positron session.
// A personal item's is kept as it came.
import { withheldForm } from "../wire/item";
import type { Item } from "../wire/item";

export class PeekedItems {
  readonly #items = new Map<string, Item>();

  get size(): number {
    return this.#items.size;
  }

  // The snapshot kept of the item `id`; null for none.
  get(id: string): Item | null {
    return this.#items.get(id) ?? null;
  }

  // Takes `item` in, unless a later snapshot of it is kept here or held by
  // the session (`held`, null for none): an item's own `seq` says which is
  // the later. Whether it was taken.
  take(item: Item, held: Item | null): boolean {
    const kept = this.#items.get(item.id) ?? held;
    if (kept !== null && item.seq < kept.seq) return false;
    this.#items.set(item.id, item.positron ? withheldForm(item) : item);
    return true;
  }

  // The stream's items as they would stand with the peeked ones taken:
  // `inStream` with each peeked snapshot in the place of the item of its id,
  // or out of it where the snapshot is in no stream. A peeked snapshot is
  // passed over where the session holds one of its item that is as late
  // (`stored`), the engine's own events having brought it by then.
  over(inStream: ReadonlyMap<string, Item>, stored: (id: string) => Item | null): Item[] {
    const items = new Map(inStream);
    for (const [id, peeked] of this.#items) {
      const held = stored(id);
      if (held !== null && held.seq >= peeked.seq) continue;
      if (peeked.stream === null) items.delete(id);
      else items.set(id, peeked);
    }
    return [...items.values()];
  }

  clear(): void {
    this.#items.clear();
  }
}
