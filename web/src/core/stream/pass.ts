// A pass through the stream (S5.7): what John has set aside since he opened an
// item from the list, and where the item screen goes from the item it shows.
// Pass.swift, carried; the Swift's Advance.next,
// previous(of:) and position(of:) are advanceNext, advancePrevious and
// position here.
//
// Membership and every number that comes from `counts` stay the gateway's
// (C1.1, C2.5): `order` is the stream as it is now, and the functions only
// choose among its ids.
import * as L from "../lines";
import type { Item } from "../wire/item";

// The turn of a chat that waits on its agent (C1.2 `chat.turn`).
const AGENTS_TURN = "agent";

// What John has set aside since he opened an item from the list. A pass
// starts then and ends when he returns to the list, so each pass is a new
// Pass.
export class Pass {
  readonly #skipped = new Set<string>();

  // The items John skipped with the down chevron, J or a swipe along the
  // question panel. They stay unread, and advanceNext passes over them for
  // the rest of the pass.
  readonly skipped: ReadonlySet<string> = this.#skipped;

  // Passes over `id` for the rest of the pass, and leaves it unread.
  skip(id: string): void {
    this.#skipped.add(id);
  }

  // The pass starts again (J223): nothing is set aside any more. What every row that was left had been set aside
  // for, John has gone through to its end, and the screen stands at the list's top again.
  startAgain(): void {
    this.#skipped.clear();
  }

  // A pass that holds what this one holds now, and changes apart from it.
  copy(): Pass {
    const copy = new Pass();
    for (const id of this.#skipped) copy.skip(id);
    return copy;
  }
}

// The hosts the gateway counts items on as unreachable (`counts.unreachable`):
// each host whose count is above zero, with that count, by host name in code
// unit order, as the list's heading has them. advanceNext passes over an item
// on one of them.
export function unreachableHosts(unreachable: Readonly<Record<string, number>>): [string, number][] {
  return Object.entries(unreachable).filter(([, count]) => count > 0).sort(([a], [b]) => L.byCodeUnit(a, b));
}

// The item the pass shows next: the first id in `order` that John has not
// skipped in this pass, that is not `excluded` (a write for it is sending or
// queued), whose host is not in `unreachable`, and that is not a chat whose
// turn is the agent's.
//
// It starts from the top of `order`: the list's own top where an act of
// John's has closed the item shown (J223), and for the chevron and J the
// order turned so that its top is the item after the one shown (onwardFrom).
// An id that `items`
// lacks, or whose item holds a turn this build does not know, is not passed
// over: nothing known about it makes it unreachable or the agent's, and the
// item screen shows what it cannot answer as "needs the pane". Null when
// every id is passed over, which ends the pass.
export function advanceNext(
  order: readonly string[], items: ReadonlyMap<string, Item>, pass: Pass, unreachable: ReadonlySet<string>, excluded: ReadonlySet<string>,
): string | null {
  for (const id of order) {
    if (pass.skipped.has(id) || excluded.has(id)) continue;
    const item = items.get(id);
    if (item === undefined) return id;
    if (!unreachable.has(item.asker.host) && item.chat?.turn !== AGENTS_TURN) return id;
  }
  return null;
}

// `order` as the pass goes on from the item `from` by the down chevron or J:
// to the row under it in the list as it is shown, and after the last the
// first that is left. (From J104, the owner's word of 2026-12-02, until J223,
// his word of 2026-12-14, an answer went on in this order too; since J223 an
// answer goes to the list's top, the pager's `top`.) The ids of `order` that
// stand after `from` in `places`, then
// those that stand before it, and `from` itself last where `order` has it.
// `places` is the list's own order with every id of `order` in it, and with
// `from` where it stood though `order` has it no more, as an item he has
// just answered. With no `from`, and for one that has no place, `order` as
// it is: the pass then goes from the top.
export function onwardFrom(from: string | null, places: readonly string[], order: readonly string[]): string[] {
  const stood = from === null ? -1 : places.indexOf(from);
  if (stood < 0) return [...order];
  const after = new Set(places.slice(stood + 1));
  return [...order.filter((id) => after.has(id)), ...order.filter((id) => !after.has(id) && id !== from), ...order.filter((id) => id === from)];
}

// The item just before `id` in `order`, which the up chevron and K show.
// Going back takes no pass: it passes over no item, skipped or not, and
// changes nothing in the pass. Null for the first item, and for an `id` that
// is not in `order`.
export function advancePrevious(id: string, order: readonly string[]): string | null {
  const index = order.indexOf(id);
  return index > 0 ? order[index - 1] ?? null : null;
}

// `{place} of {total}`, `3 of 11`, for the item screen's bar. The place is
// that of `id` in `order`, counted from one, and `total` is the gateway's
// `counts.unread`, not the length of `order`. Null for an `id` that is not in
// `order`.
export function position(id: string, order: readonly string[], total: number): string | null {
  const index = order.indexOf(id);
  return index < 0 ? null : L.position(index + 1, total);
}
