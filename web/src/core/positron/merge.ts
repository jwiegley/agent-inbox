// Which copy of an item is shown when the page holds two (C1.1, C1.6): the
// store's snapshot, and a copy in memory that a fetch brought, with the
// context and, for a Positron item, its text. PositronMerge of the native
// app, carried.
import type { Item } from "../wire/item";

// The copy to show of `stored`, the store's snapshot of the item, given
// `cached`, the copy held in memory, if any: the cached copy when its `rev`
// is at least the snapshot's, else the snapshot.
//
// Every change to an item raises its `rev` (C1.1). So once the store holds a
// newer snapshot than the copy in memory, a Positron item reads
// `Positron item` again, and takes no answer, until its text is fetched
// afresh: the text of an older copy is never shown for the newer item.
export function mergeDisplay(stored: Item, cached: Item | null): Item {
  return cached !== null && cached.rev >= stored.rev ? cached : stored;
}
