// A pass through the stream (S5.7): what John has set aside since he opened an
// item from the list, where the item screen goes from the item it shows, and
// the line the pass ends on. Pass.swift, carried; the Swift's Advance.next,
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
  readonly #markedRead = new Set<string>();

  // The items John skipped with the down chevron, J or a swipe along the
  // question panel. They stay unread, and advanceNext passes over them for
  // the rest of the pass.
  readonly skipped: ReadonlySet<string> = this.#skipped;

  // The items John marked read in the pass. A question marked read leaves the
  // stream while its asker keeps waiting (S4.7), so the line that ends the
  // pass counts the ones that still do: endLine's `stillWaiting`, which is
  // the items here that are not notices and are still `marked_read`.
  readonly markedRead: ReadonlySet<string> = this.#markedRead;

  // Passes over `id` for the rest of the pass, and leaves it unread.
  skip(id: string): void {
    this.#skipped.add(id);
  }

  // Notes that John marked `id` read in this pass.
  noteMarkedRead(id: string): void {
    this.#markedRead.add(id);
  }

  // A pass that holds what this one holds now, and changes apart from it.
  copy(): Pass {
    const copy = new Pass();
    for (const id of this.#skipped) copy.skip(id);
    for (const id of this.#markedRead) copy.noteMarkedRead(id);
    return copy;
  }
}

// The hosts the gateway counts items on as unreachable (`counts.unreachable`):
// each host whose count is above zero, with that count, by host name in code
// unit order, as the list's heading has them. advanceNext passes over an item
// on one of them and endLine counts it under its host, so both read the
// hosts here: an item the one passes over is counted by the other.
export function unreachableHosts(unreachable: Readonly<Record<string, number>>): [string, number][] {
  return Object.entries(unreachable).filter(([, count]) => count > 0).sort(([a], [b]) => L.byCodeUnit(a, b));
}

// The item the pass shows next: the first id in `order` that John has not
// skipped in this pass, that is not `excluded` (a write for it is sending or
// queued), whose host is not in `unreachable`, and that is not a chat whose
// turn is the agent's.
//
// It always starts from the top of `order`, so a blocking item that arrives
// during the pass comes next, ahead of the older items in the rest. An id that
// `items` lacks, or whose item holds a turn this build does not know, is not
// passed over: nothing known about it makes it unreachable or the agent's,
// and the item screen shows what it cannot answer as "needs the pane". Null
// when every id is passed over, which ends the pass.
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

// The line a pass ends on: streamClear's line, with `syncedAtMs` as HH:MM:SS
// in `timeZone`, when `order` is empty, else `End of stream` followed by the
// segments that apply, in this order (S5.7, C11.7), joined by a middle dot
// between spaces.
//
// - `{n} chats waiting on agents`: the chats in `order` whose turn is the
//   agent's, apart from those on a host that `unreachable` gives items.
// - `{n} on {host}`: each host in `unreachable` with items, in
//   unreachableHosts' order, with the gateway's count.
// - `{n} skipped`: the ids in `order` that John skipped, apart from those
//   counted above. One that has since left the stream, or that John went back
//   to and answered, is no longer in `order`.
// - `{n} marked read, still waiting`: `stillWaiting`, which the caller counts
//   (see Pass.markedRead). A question marked read has left the stream, so it
//   is no id of `order`.
//
// The line accounts for everything left (S5.7), so an id of `order` is counted
// in at most one of the first three segments: an item on an unreachable host
// is in the gateway's number for that host, and a chat the agent holds is not
// also skipped. John comes to either by going back, and skips it by going on.
//
// The caller passes `order` without the ids it excludes from advanceNext
// (sending or queued), so the stream is clear when nothing else is left. The
// view adds the Review button.
export function endLine(p: {
  order: readonly string[]; items: ReadonlyMap<string, Item>; pass: Pass; unreachable: Readonly<Record<string, number>>; stillWaiting: number;
  syncedAtMs: number; timeZone: string;
}): string {
  if (p.order.length === 0) return L.streamClear(L.hms(p.syncedAtMs, p.timeZone));
  const down = unreachableHosts(p.unreachable);
  const downHosts = new Set(down.map(([host]) => host));
  let chats = 0;
  let skipped = 0;
  for (const id of p.order) {
    const item = p.items.get(id);
    if (item !== undefined && downHosts.has(item.asker.host)) continue;
    if (item?.chat?.turn === AGENTS_TURN) chats += 1;
    else if (p.pass.skipped.has(id)) skipped += 1;
  }
  const segments = [L.endOfStream];
  if (chats > 0) segments.push(L.chatsWaitingOnAgents(chats));
  for (const [host, count] of down) segments.push(L.itemsOnHost(count, host));
  if (skipped > 0) segments.push(L.skipped(skipped));
  if (p.stillWaiting > 0) segments.push(L.markedReadStillWaiting(p.stillWaiting));
  return segments.join(" \u00B7 ");
}
