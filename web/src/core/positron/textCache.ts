// The text of Positron items, held in memory only (C1.6; the design's
// section 8). PositronTextCache of the native app, carried.
//
// Every stored or pushed form of a Positron item is withheld: a sync brings
// its withheld snapshot, the cache store keeps nothing else of it, and the
// outbox refuses it. Its text set comes only from the calls that return it,
// and this keeps what the two item reads bring: `GET /v1/items?ids=` for the
// rows on screen, and `GET /v1/items/{id}` for the item John opens (C3.2).
//
// Nothing here is written anywhere. The session purges it whenever the page
// is hidden, after ten minutes with no input, and at a revocation, and the
// rows on screen fetch their text again once the page is back. Each purge
// begins a new epoch, and a fetch keeps its copies only in the epoch in which
// it began, so that a reply that comes back after a purge puts no text back
// in memory.
import type { Item } from "../wire/item";

export class PositronTextCache {
  // The copies held, by item id.
  readonly #copies = new Map<string, Item>();
  #epoch = 0;

  // The epoch the cache is in: a fetch reads it when it begins and hands it
  // to `store` with what it brought. `purge` begins the next.
  get epoch(): number {
    return this.#epoch;
  }

  // The number of items whose copies are held.
  get count(): number {
    return this.#copies.size;
  }

  // The copy held of the item `id`, its text set included, or null when none is held.
  item(id: string): Item | null {
    return this.#copies.get(id) ?? null;
  }

  // Keeps each of `items`, which a fetch begun in `epoch` brought, that is a
  // Positron item fetched with its text (`withheld` false); a personal item,
  // which the cache store keeps, and a withheld snapshot are passed over. A
  // copy takes the place of the one held of the same item unless that one
  // has a higher `rev`, so that a reply that comes back after a newer one
  // does not undo it. At the same `rev`, a copy with no context, as
  // `GET /v1/items?ids=` brings every copy, leaves in place one that has its
  // context: the context comes only with `GET /v1/items/{id}`, and every
  // change to the item, its context included, raises its `rev` (C1.1), so
  // the two are the same item, and the item screen keeps the context it
  // fetched. Every item is passed over when the cache has been purged since
  // the fetch began, `epoch` being an earlier one.
  store(items: readonly Item[], epoch: number): void {
    if (epoch !== this.#epoch) return;
    for (const item of items) {
      if (!item.positron || item.withheld) continue;
      const held = this.#copies.get(item.id);
      if (held !== undefined && (held.rev > item.rev || (held.rev === item.rev && held.context !== null && item.context === null))) continue;
      this.#copies.set(item.id, item);
    }
  }

  // Drops the copy held of the item `id`, if any: hera holds a later version
  // of it, which could not be read, so the copy is no longer the item as
  // hera holds it. The epoch stands: whoever fetches says for itself whether
  // its fetch of that item began before (app/session.ts, `marksOf`).
  drop(id: string): void {
    this.#copies.delete(id);
  }

  // Drops every copy held and begins the next epoch, so that no fetch begun
  // before it keeps anything.
  purge(): void {
    this.#copies.clear();
    this.#epoch += 1;
  }
}
