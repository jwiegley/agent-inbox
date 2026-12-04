// Where the item screen's pager stands in a pass (S5.7, S6.5, S6.6, S6.10):
// the item it shows, null once the pass has ended; the pass itself, a new one
// each time John opens an item from the list; the items he answered or marked
// read on their screens while the flow makes those writes; and the item whose
// write he undid from the strip, which the pager goes back to.
// ItemPager.swift, carried, with its KeptOpen. The design's module list names
// this file beside the answer flow: a multi-question form's step is the item
// screen's (`ItemScreen.step`), and the options past four are the answer
// bar's sheet (`moreSheet`).
//
// The pager walks the stream as `walk` gives it: the stream's items in the
// order the list shows them (J104; the list's own order as its screen last
// drew it, and after it, in the stream's true order, StreamModel.orderedIds,
// what the list has not drawn), without the items whose write is on its way
// or queued. After each move John makes on through the stream it shows
// `next`, the item that follows the one shown in that order, and after the
// last the first that is left; and it draws `ahead`, that same item, ahead
// of time. A change of the stream can call for a move of the pager's own
// (`due`): back to the item whose write John undid, once the stream has it
// again (S6.6), and, after the pass has ended, on to the item the pass comes
// to now, one that arrived or that hera refused and returned to the stream
// among them (S4.7, S6.5). So the line the pass ends on shows only while
// advanceNext has no item to give (`hasEnded`).
//
// Each move, John's or the stream's, is asked for with `go`, which says
// whether it shows at once or waits one update for its direction to be drawn,
// and never lets the stream's move take the place of John's.
import { Pass, advanceNext, advancePrevious, endLine, onwardFrom, unreachableHosts } from "../stream/pass";
import type { Item } from "../wire/item";

// The stream as the pass walks it now (S5.7).
export interface Walk {
  // The stream's items in the order the list shows them, without the `excluded` ids.
  order: string[];
  // The list's own order, with every id of the stream in it: where each item stands or stood, an excluded one and one
  // that has just left the stream among them, by which the pass knows what follows the item shown (onwardFrom).
  places: readonly string[];
  // The items of the unread stream, by id.
  items: ReadonlyMap<string, Item>;
  // The ids the pass passes over for now: those whose write is sending or
  // queued, and those John has just answered or marked read on their screens
  // (`leave`).
  excluded: ReadonlySet<string>;
  // The gateway's count of the items on each unreachable host
  // (`counts.unreachable`), which both advanceNext and endLine take, so that
  // an item the one passes over is counted by the other.
  unreachable: Readonly<Record<string, number>>;
  // The ids of the items that wait in the stream and are no rows of the
  // Inbox (the stream model's `unlisted`: a steward's or a conductor's, one
  // that needs its terminal), without the `excluded` ids. The pass walks
  // none of them; an Undo's return comes back to one (`due`).
  offList: ReadonlySet<string>;
}

// A move the pager makes on its own when the stream changes.
//
// - back: to the item whose write John undid, now that the stream has it again (S6.6), a row of the Inbox or not.
// - on: to the item the pass comes to, after it had ended (S5.7).
export type PagerMove = { type: "back"; id: string } | { type: "on"; id: string };

// What a move asked for comes to (`go`).
//
// - now: the move goes at once, in the direction last drawn: the caller shows
//   its item (`show`), null for the end.
// - waits: the move waits one update for its direction to be drawn
//   (`waiting`); the caller takes it then (`takeWaiting`).
// - passedOver: a move the stream called for while one of John's waits:
//   passed over, so that his is the one shown.
export type PagerStep = { type: "now"; id: string | null } | { type: "waits" } | { type: "passedOver" };

// A move that waits one update for its direction to be drawn (`go`): where it
// goes, an item or null for the end of the pass, and whether John made it,
// which no move the stream calls for replaces.
type Waiting = { to: string | null; byJohn: boolean };

// The hosts the gateway counts items on as unreachable, as the pass has them (unreachableHosts).
function downHosts(walk: Walk): Set<string> {
  return new Set(unreachableHosts(walk.unreachable).map(([host]) => host));
}

export class ItemPager {
  // What John has set aside since he opened the first item (S5.7).
  readonly #pass = new Pass();
  // The item shown, null once the pass has ended.
  #current: string | null;
  // The items John answered or marked read on their screens, out of the walk
  // until the flow has made the write: the flow marks an item sending only
  // once its call begins.
  readonly #leaving = new Set<string>();
  // The item whose write John undid, which the pager goes back to once the stream has it again.
  #returning: string | null = null;
  // Whether the last move asked for goes on through the stream, rather than
  // back: a screen pushes in from the edge it comes from.
  #forward = true;
  // The move that waits for its direction to be drawn, null while none waits.
  #waiting: Waiting | null = null;
  // The item shown, and what stood after it, as the last walk that had its
  // place had them: by these it keeps its place in a walk that has it no
  // more (`walk`).
  #followed: { id: string; after: readonly string[] } | null = null;

  // A pager on a new pass, showing `first`, the item John opened.
  constructor(first: string) {
    this.#current = first;
  }

  get pass(): Pass {
    return this.#pass;
  }

  get current(): string | null {
    return this.#current;
  }

  get forward(): boolean {
    return this.#forward;
  }

  get waiting(): Waiting | null {
    return this.#waiting;
  }

  // The walk

  // The stream as the pass walks it. `order` is the stream's true order and
  // `listed` the list's own, as its screen last drew it, which may name ids
  // the stream has no more and lack ids it has: the walk's `places` are
  // `listed` and then, in the stream's order, the ids it lacks; its `order`
  // is those of them that the stream has, without the ids in `sending` or
  // `queued` and those John has just answered or marked read here. `items`
  // are the unread stream's items, the first of an id where two have it; and
  // `unreachable` is the gateway's count of items on each unreachable host,
  // and `unlisted` the ids of the stream's items that are no rows.
  //
  // The item shown keeps its place in `places` though neither order has it
  // any more, as the stream's has an item no longer once a write to it is on
  // its way: it stands before the first of what stood after it when a walk
  // last had its place, and at the end where none of those is left. So the
  // pass goes on from where the item stood, whoever made the write.
  walk(order: readonly string[], items: readonly Item[], sending: ReadonlySet<string>, queued: ReadonlySet<string>,
    unreachable: Readonly<Record<string, number>>, listed: readonly string[] = [], unlisted: readonly string[] = []): Walk {
    const excluded = new Set([...sending, ...queued, ...this.#leaving]);
    const byId = new Map<string, Item>();
    for (const item of items) if (!byId.has(item.id)) byId.set(item.id, item);
    const inStream = new Set(order), drawn = new Set(listed);
    let places = [...drawn, ...order.filter((id) => !drawn.has(id))];
    const shown = this.#current, at = shown === null ? -1 : places.indexOf(shown);
    if (shown !== null && at >= 0) this.#followed = { id: shown, after: places.slice(at + 1) };
    else if (shown !== null && this.#followed?.id === shown) {
      const next = this.#followed.after.find((id) => places.includes(id));
      const before = next === undefined ? places.length : places.indexOf(next);
      places = [...places.slice(0, before), shown, ...places.slice(before)];
    }
    return { order: places.filter((id) => inStream.has(id) && !excluded.has(id)), places, items: byId, excluded, unreachable,
      offList: new Set(unlisted.filter((id) => !excluded.has(id))) };
  }

  // The item the pass comes to now (advanceNext with the pass as it stands,
  // from the place of the item shown on, and round to the list's top): once
  // John has set the item shown aside. After the pass has ended, from the
  // top. Null when every item left is passed over.
  next(walk: Walk): string | null {
    return advanceNext(onwardFrom(this.#current, walk.places, walk.order), walk.items, this.#pass, downHosts(walk), walk.excluded);
  }

  // The item drawn ahead of time: the one the pass comes to once the item
  // shown is set aside, found on a copy of the pass that skips it, since
  // advanceNext gives the item shown itself while no other item is left.
  // Null once the pass has ended, and when no other item is left.
  ahead(walk: Walk): string | null {
    if (this.#current === null) return null;
    const pass = this.#pass.copy();
    pass.skip(this.#current);
    return advanceNext(onwardFrom(this.#current, walk.places, walk.order), walk.items, pass, downHosts(walk), walk.excluded);
  }

  // The items whose screens are drawn: the item shown, then the one ahead of
  // it when there is one; none once the pass has ended.
  slots(walk: Walk): string[] {
    if (this.#current === null) return [];
    const ahead = this.ahead(walk);
    return ahead === null ? [this.#current] : [this.#current, ahead];
  }

  // The item the up chevron shows: the one before the item shown in the
  // walk's order, which takes no pass (advancePrevious); once the pass has
  // ended, the order's last.
  previous(walk: Walk): string | null {
    if (this.#current === null) return walk.order.at(-1) ?? null;
    return advancePrevious(this.#current, walk.order);
  }

  // The move the stream now calls for, null for none: back to the item whose
  // write John undid, once the walk has it again and the pager shows another;
  // else, after the pass has ended, on to the item the pass comes to now.
  // The return is to the item he took his answer back from, whether the
  // Inbox lists it or not: a steward's question opened by its link or from
  // the Fleet is no row and no part of the pass's order (J125), and his Undo
  // of an answer to it left the screen on the item it had gone on to, the
  // question he had just reopened nowhere on the page.
  due(walk: Walk): PagerMove | null {
    const returning = this.#returning;
    if (returning !== null && returning !== this.#current && (walk.order.includes(returning) || walk.offList.has(returning))) return { type: "back", id: returning };
    if (this.#current !== null) return null;
    const next = this.next(walk);
    return next === null ? null : { type: "on", id: next };
  }

  // Whether the pass has ended and stays so: no item is shown and no move is
  // due, so that the line it ends on can account for everything left (S5.7).
  hasEnded(walk: Walk): boolean {
    return this.#current === null && this.due(walk) === null;
  }

  // The line the pass ends on while it has ended (endLine of pass.ts over the
  // walk): the askers that still wait are the questions John marked read in
  // the pass that are not notices and whose stored item (`stored`) is still
  // `marked_read`, and a clear stream reads the time of the sync that ended
  // on what the stream shows (`syncedMs`), which is null while no sync has:
  // before the first on a cache no sync confirmed, and from a resync that
  // replaced or emptied the cache until the next sync reaches hera's head
  // (the session's `synced`). Null while the pass goes on, and while the
  // order is empty and no such sync has ended: the stream is then not known
  // to be clear, however lately hera was heard, and `Stream clear` is never
  // read off a cache that was just emptied (the design, 7.4).
  endLine(walk: Walk, stored: (id: string) => Item | null, syncedMs: number | null, timeZone: string): string | null {
    if (!this.hasEnded(walk) || (walk.order.length === 0 && syncedMs === null)) return null;
    let stillWaiting = 0;
    for (const id of this.#pass.markedRead) {
      const item = stored(id);
      if (item !== null && item.kind !== "notice" && item.state === "marked_read") stillWaiting += 1;
    }
    // The time is read only for an empty order, and a sync has ended then.
    return endLine({ order: walk.order, items: walk.items, pass: this.#pass, unreachable: walk.unreachable, stillWaiting,
      syncedAtMs: syncedMs ?? 0, timeZone });
  }

  // What John does, and the moves

  // Asks for a move to `to`, null for the end of the pass, on through the
  // stream when `forward`, else back: one John makes, or with `byJohn` false
  // one the stream calls for (`due`).
  //
  // A move in the direction last drawn, while none waits, goes at once
  // (`now`). One that turns the direction waits one update (`waits`), since a
  // screen leaves the way its last drawing says, and a move asked for while
  // one waits takes its place, so that the last one asked for is the one
  // shown: a turn reversed within one update keeps the second move. A move
  // the stream calls for never takes the place of John's (`passedOver`), and
  // John's ends the wait for an undone item when he asks for it, not when it
  // is shown, so that the stream's move back to that item cannot follow his.
  go(to: string | null, forward: boolean, byJohn: boolean): PagerStep {
    if (byJohn) this.#returning = null;
    if (!byJohn && this.#waiting?.byJohn === true) return { type: "passedOver" };
    if (forward === this.#forward && this.#waiting === null) return { type: "now", id: to };
    this.#waiting = { to, byJohn };
    this.#forward = forward;
    return { type: "waits" };
  }

  // The move that waited, now that its direction has been drawn, which the
  // caller shows (`show`); it waits no more. Null while none waits.
  takeWaiting(): Waiting | null {
    const waited = this.#waiting;
    this.#waiting = null;
    return waited;
  }

  // Shows `id`, null for the end of the pass. Any move ends the wait for an
  // undone item, so that one John moves away from before it comes back stays
  // where the stream puts it.
  show(id: string | null): void {
    this.#current = id;
    this.#returning = null;
  }

  // John answered the item `id`, or marked it read, on its screen: the walk
  // passes over it until the flow has made the write (`settled`), since the
  // flow marks it sending only once its call begins (S6.5).
  leave(id: string): void {
    this.#leaving.add(id);
  }

  // The flow has made John's write to `id`: the walk takes the item again as
  // the flow's marks and the stream give it, which bring an item hera refused
  // back into the stream (S4.7).
  settled(id: string): void {
    this.#leaving.delete(id);
  }

  // The down chevron, J or a swipe along the panel: the item shown stays
  // unread, skipped for the rest of the pass (S5.7).
  skip(): void {
    if (this.#current !== null) this.#pass.skip(this.#current);
  }

  // John marked `id` read in the pass: the line the pass ends on counts it
  // while its asker still waits (S4.7, S5.7).
  noteMarkedRead(id: string): void {
    this.#pass.noteMarkedRead(id);
  }

  // Undo on the strip undid John's write to `id`: the pager goes back to it
  // once the walk has it again (`due`), unless he moves first. An item
  // already shown needs no move.
  returnTo(id: string): void {
    if (id !== this.#current) this.#returning = id;
  }
}

// The item the pager keeps open while a screen opened from it, the pane or a
// chat, lies over it, and what closes it. Under such a screen the item stays
// open with its clock stopped, so that a look at the pane before an answer
// leaves one record; it is closed as left when the pager stops showing in any
// other way, and also when the pager goes from the path without showing
// again, as when a link replaces the path or the back button pops past it,
// which tells the pager nothing more than its going.
export class KeptOpen {
  #id: string | null = null;

  // The item kept open under a screen over the pager, null while none is.
  get id(): string | null {
    return this.#id;
  }

  // The pager stopped showing, `shown` on screen, under a screen opened from
  // it when `covered`: the item to close as left now, or null while it is
  // kept open, until the pager shows again (`pagerAppeared`) or goes
  // (`pagerWent`).
  pagerDisappeared(shown: string | null, covered: boolean): string | null {
    if (covered) {
      this.#id = shown;
      return null;
    }
    this.#id = null;
    return shown;
  }

  // The pager shows again: the item kept open is the screen's again, its clock running on.
  pagerAppeared(): void {
    this.#id = null;
  }

  // The pager went without showing again: the item kept open, to close as left, once.
  pagerWent(): string | null {
    const kept = this.#id;
    this.#id = null;
    return kept;
  }
}
