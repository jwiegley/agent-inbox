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
//
// A snapshot marked `superseded` is the one case where the `rev` does not
// say so: hera sent a later version of the item that could not be read, and
// the mark was set on the snapshot at the `rev` it has. A copy of that `rev`
// is then the version before, so the marked snapshot is shown over it, which
// needs the pane and takes no answer (hasUnknownValues), on the item's
// screen and on its row alike; only a copy whose `rev` is above the
// snapshot's, which was read after it, is shown in its place. This is the
// one place the two are chosen between, so that no caller is handed an
// answerable version of a superseded snapshot. A `rev` above the snapshot's
// does not by itself say that a copy was read after the mark, which may be
// set again on a snapshot already marked: so whoever holds copies lets go,
// at each mark of an item, of the copy it read before (the session's
// `marksOf`), and none such is handed here.
export function mergeDisplay(stored: Item, cached: Item | null): Item {
  if (cached === null) return stored;
  if (stored.superseded) return cached.rev > stored.rev ? cached : stored;
  return cached.rev >= stored.rev ? cached : stored;
}
