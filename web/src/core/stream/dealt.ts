// The numbers as John reads them at his own press (J100, the owner's ruling
// of 2026-12-02; the coordinator's word with it: the counts "change at the
// tap, not after hera's 202 ... undone if the answer is refused").
//
// Every number shown is the gateway's (C2.6), and stays so: nothing here
// counts rows. But hera's numbers follow John's press by a round trip, and
// for that long the list, which lets go of the row at his press (the
// `sending` mark, model.ts; an answer queued, stable.ts), and its headers
// would disagree. So the session takes out of hera's numbers the items John
// has dealt with on this device that those numbers still count, each by
// exactly what hera counts it as (lifecycle.py's `counts`), and nothing
// else:
//
// - An item is taken out at the press: when a write of this device's first
//   has it, on its way or queued, while the item is in the stream.
// - It is put back when the write lets go of it and the item is in the
//   stream still: hera refused the write, or John's Undo gave it back.
// - It is taken out no more once hera's numbers have been heard with the
//   item out of the stream: they are without it by themselves then. hera
//   sends an item's event before the counts that follow from it, and in
//   between the item is out of the stream under numbers that still count
//   it, so the item stays taken out until those numbers come, and the
//   number John read at his press never goes back up for a moment.
import type { Item } from "../wire/item";
import type { Counts } from "../wire/sync";
import { runOf, sectionOf } from "./local";

// `counts` less the one row that `item` is, as hera counts it: of the
// unread, of its run, of its section where hera sent that section a number,
// of the items to check where it is one, and of its host's rows where its
// host is unreachable, else of the badge where it is blocking or
// time-sensitive. No number goes under 0, and a host left with no row is
// left out, as hera leaves it out.
export function without(counts: Counts, item: Item): Counts {
  const less = (n: number): number => Math.max(0, n - 1);
  const run = runOf(item), section = sectionOf(item), host = item.asker.host;
  const out: Counts = { ...counts, unread: less(counts.unread), [run]: less(counts[run]) };
  const inSection = counts[section];
  if (inSection !== undefined) out[section] = less(inSection);
  if (item.state === "uncertain") out.check = less(counts.check);
  const away = counts.unreachable[host];
  if (away === undefined) {
    if (item.blocking.value || item.time_sensitive.value) out.badge = less(counts.badge);
    return out;
  }
  const unreachable: { [host: string]: number } = {};
  for (const [name, rows] of Object.entries(counts.unreachable)) {
    if (name !== host) unreachable[name] = rows;
    else if (rows > 1) unreachable[name] = rows - 1;
  }
  out.unreachable = unreachable;
  return out;
}

export class DealtCounts {
  // The items taken out of hera's numbers, each as it stood in the stream at John's press, by id.
  readonly #dealt = new Map<string, Item>();
  // The items a write of this device's had at the last noting.
  #marked: ReadonlySet<string> = new Set<string>();
  // What `of` last gave, and of which numbers: the same numbers under the same items read as the same value.
  #given: { counts: Counts; shown: Counts } | null = null;

  // Notes what the session holds now: `marked`, the items a write of this
  // device's has, on its way or queued; `inStream`, the stream's items by
  // id; and `heard`, whether hera's numbers have come since the last noting.
  note(marked: ReadonlySet<string>, inStream: ReadonlyMap<string, Item>, heard: boolean): void {
    let changed = false;
    for (const id of marked) {
      if (this.#marked.has(id) || this.#dealt.has(id)) continue;
      const item = inStream.get(id);
      if (item === undefined) continue;
      this.#dealt.set(id, item);
      changed = true;
    }
    this.#marked = new Set(marked);
    for (const id of [...this.#dealt.keys()]) {
      if (inStream.has(id) ? marked.has(id) : !heard) continue;
      this.#dealt.delete(id);
      changed = true;
    }
    if (changed) this.#given = null;
  }

  // hera's numbers `counts` as John reads them: less each item taken out.
  // The numbers themselves while none is, and null for none.
  of(counts: Counts | null): Counts | null {
    if (counts === null || this.#dealt.size === 0) return counts;
    if (this.#given?.counts === counts) return this.#given.shown;
    let shown = counts;
    for (const item of this.#dealt.values()) shown = without(shown, item);
    this.#given = { counts, shown };
    return shown;
  }
}
