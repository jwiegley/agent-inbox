// What the item screen keeps of the items it draws (S6.8, C1.6; the design's
// 7.6), in memory only: the whole copy a fetch of the one item gave of each,
// and the version of each that the screen has shown.
//
// The screen loads whole each item it draws that `needsWhole`, while the page
// is in front, hands what came to `took`, then lets go of the copies of the
// items it no longer draws (`keepOnly`). It draws `shown`, notes each version
// it draws (`show`) and keeps drawing `versionOf`: a later version that hera
// served with another digest leaves the screen on the one John read, the bar
// reading that the item changed, until he takes it (`takeNewVersion`). When
// the page leaves the front, the copies go, and with them every Positron text
// kept (`leftFront`).
//
// A version shown is a Shown<Item>, and this file alone makes one. An answer
// takes a Shown<Item> and digests the item in it (7.6 item 4), so the digest
// sent is of the words John read: an item out of the store, which may be
// newer than the screen, does not compile as an answer's argument.
import { sameServedDigest } from "../digest";
import { mergeDisplay } from "../positron/merge";
import { withheldForm } from "../wire/item";
import type { Item } from "../wire/item";

// A version as it was shown. The class has a private member, so that no
// object literal and no spread of one is a Shown, and it is not exported as a
// value, so that nothing outside this file constructs one; a cast to the type
// anywhere else is a finding of the scan `shown-cast`. The member is declared
// only: an instance holds `item` and nothing else.
class ShownBox<T> {
  private declare readonly shownBrand: true;
  readonly item: T;

  constructor(item: T) {
    this.item = item;
    Object.freeze(this);
  }
}

export type Shown<T> = ShownBox<T>;

// Freezes `value` and everything under it. What is frozen already is not
// entered again.
function freezeWhole(value: unknown): void {
  if (typeof value !== "object" || value === null || Object.isFrozen(value)) return;
  Object.freeze(value);
  for (const part of Object.values(value)) freezeWhole(part);
}

// The version that holds `own`, an item nothing else holds, frozen at every
// level, so that nothing changes it between the drawing and the tap.
function versionOn(own: Item): Shown<Item> {
  freezeWhole(own);
  return new ShownBox(own);
}

export class ItemCopies {
  // The whole copies, by id.
  #copies = new Map<string, Item>();
  // The ids whose copy is to be loaded again: it came while hera was not heard, or hera has said the item changed.
  #stale = new Set<string>();
  // The version of each item the screen has shown, by id.
  #versions = new Map<string, Shown<Item>>();

  // The item `id` as the screen shows it: the newer of `stored`, the store's
  // snapshot, and the whole copy (mergeDisplay), so that a copy older than the
  // snapshot is never shown for it, nor a copy of its `rev` for a snapshot
  // marked `superseded`, which is shown itself and takes no answer; the copy
  // alone when the store holds none; null when there is neither. A copy
  // above a marked snapshot is shown only while it was read after the mark:
  // whoever holds the copies lets one read before a mark go (`outdated`).
  shown(id: string, stored: Item | null): Item | null {
    const copy = this.#copies.get(id) ?? null;
    return stored === null ? copy : mergeDisplay(stored, copy);
  }

  // Whether `id` is to be loaded whole: it has no copy, or its copy is to be
  // loaded again (it came while hera was not heard, or `markStale` named it),
  // or is still withheld, its Positron text not yet come, or is older than
  // `stored`, the snapshot the store holds, since only a whole fetch brings
  // the context and a Positron item's text for the snapshot's `rev`; or
  // `stored` is marked `superseded` and the copy is not above it, since hera
  // then holds a later version than either, which a whole fetch may bring in
  // a form that can be read.
  needsWhole(id: string, stored: Item | null): boolean {
    const copy = this.#copies.get(id);
    if (copy === undefined) return true;
    if (this.#stale.has(id) || copy.withheld) return true;
    if (stored === null) return false;
    return stored.rev > copy.rev || (stored.superseded && stored.rev === copy.rev);
  }

  // Takes what a whole fetch of `id` gave: `copy`, or null when none came,
  // which leaves the copy held as it is. `live` says whether hera was heard as
  // it came: a fetch that ended while it was not leaves the item to be loaded
  // again once it is, and one that ended while it was ends that, whether or
  // not it brought a copy.
  took(copy: Item | null, id: string, live: boolean): void {
    if (copy !== null) this.#copies.set(id, copy);
    if (live) this.#stale.delete(id);
    else this.#stale.add(id);
  }

  // The copy of `id` is to be loaded again: hera refused a write to the item
  // because it changed (409 item_changed), so the copy held is not what hera
  // holds, whatever its `rev`. It is shown meanwhile.
  markStale(id: string): void {
    this.#stale.add(id);
  }

  // Whether the copy of `id` is to be loaded again: `markStale` named it, or
  // its last fetch ended while hera was not heard. A list that draws its
  // items of their snapshots asks by this whether one needs a whole read
  // all the same (chat/questions.ts).
  isStale(id: string): boolean {
    return this.#stale.has(id);
  }

  // hera holds a later version of `id` than any copy read before now, one
  // that could not be read (the session marked the item as superseded): the
  // copy held goes, whatever its `rev`, so that the marked snapshot is shown,
  // which takes no answer, and the item is to be loaded whole again. Only a
  // copy read after the mark is the item as hera holds it. The version shown
  // stays, as John read it.
  outdated(id: string): void {
    this.#copies.delete(id);
    this.#stale.delete(id);
  }

  // Lets go of the copy of each item but those of `ids`, the items drawn, and
  // of the version of each shown, so that an item drawn again later, as a
  // question pinned again, opens on the version it has then, never frozen on
  // one John read before.
  keepOnly(ids: readonly string[]): void {
    const kept = new Set(ids);
    for (const id of [...this.#copies.keys()]) if (!kept.has(id)) this.#copies.delete(id);
    for (const id of [...this.#stale]) if (!kept.has(id)) this.#stale.delete(id);
    for (const id of [...this.#versions.keys()]) if (!kept.has(id)) this.#versions.delete(id);
  }

  // The screen comes to the form `id`, which it did not show at its last
  // drawing: a version it showed of it at an earlier showing is let go, so
  // that it opens on the question the form asks now (J223), as an item
  // drawn again after `keepOnly` let go of it does. The copy stays.
  cameAgain(id: string): void {
    this.#versions.delete(id);
  }

  // The version of `id` the screen shows, null before it has shown one.
  versionOf(id: string): Shown<Item> | null {
    return this.#versions.get(id) ?? null;
  }

  // Notes that the screen shows `item`, and gives the version it is to draw:
  // `item` when it is the first version of its id, and when hera served it
  // with the same digest as the version kept, which it then replaces; while
  // the digest differs, the version kept, the one John read, until he takes
  // the new one (S6.8, CC-12).
  show(item: Item): Shown<Item> {
    const kept = this.#versions.get(item.id);
    if (kept !== undefined && !sameServedDigest(kept.item, item)) return kept;
    return this.#keep(item);
  }

  // John took the version `item` changed to, under the bar's changed line (S6.8).
  takeNewVersion(item: Item): Shown<Item> {
    return this.#keep(item);
  }

  // The page left the front (C1.6): every copy goes, and each Positron version
  // kept becomes its withheld form, which keeps the digest hera served it
  // with, so that a version shown stays frozen or not as it was.
  leftFront(): void {
    this.#copies.clear();
    this.#stale.clear();
    for (const [id, version] of this.#versions) {
      if (version.item.positron) this.#versions.set(id, versionOn(withheldForm(version.item)));
    }
  }

  // Keeps `item` as the version of its id: a structural copy of it, so that
  // the version is what was shown whatever becomes of the object handed in,
  // and its strings are the ones the decoder gave (7.6 item 3).
  #keep(item: Item): Shown<Item> {
    const version = versionOn(structuredClone(item));
    this.#versions.set(item.id, version);
    return version;
  }
}
