// Where the item screen's pager stands in a pass (S5.7, S6.5, S6.6, S6.10):
// the item it shows, null once the pass has ended; the pass itself, a new one
// each time John opens an item from the list; the items he answered or marked
// read on their screens while the flow makes those writes; and the item whose
// write he undid from the strip, which the pager goes back to.
// The design's module list names
// this file beside the answer flow: a multi-question form's step is the item
// screen's (`ItemScreen.step`), and the options past four are the answer
// bar's sheet (`moreSheet`).
//
// The pager walks the stream as `walk` gives it: the stream's items in the
// order the list shows them (J104; the list's own order as its screen last
// drew it, and after it, in the stream's true order, StreamModel.orderedIds,
// what the list has not drawn), without the items whose write is on its way
// or queued.
//
// Where it goes (J223, the owner's word of 2026-12-14: "the top item in the
// inbox should always be made visible the moment a question is answered on
// the right side"). After an act of John's that closes the item shown it
// shows `top`, the first row of the list that he has not set aside in this
// pass (`onward`); until that day it showed the row that followed the item
// he acted on. The down chevron and J keep their meaning: `next`, the row
// under the item shown, and after the last the first that is left (`under`).
// And the pass never ends while a row is left that it could show: where
// every such row has been set aside, the pass starts again at that move: an
// answer then shows the list's top row, and J goes on down the list. Both items a move of his may come to are drawn
// ahead of time (`slots`).
//
// A change of the stream can call for a move of the pager's own (`due`):
// back to the item whose write John undid, once the stream has it again
// (S6.6), and, after the pass has ended, on to the item the pass comes to
// now, one that arrived or that hera refused and returned to the stream
// among them (S4.7, S6.5); which of those the screen takes is its own to say
// (screenModel.ts). So the pass has ended only while advanceNext has no item
// to give (`hasEnded`).
//
// Each move, John's or the stream's, is shown at once (`show`).
import { Pass, advanceNext, advancePrevious, onwardFrom, unreachableHosts } from "../stream/pass";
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
  // (`counts.unreachable`), by which advanceNext passes over an item on
  // such a host.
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

  // The item the pass comes to by the down chevron or J (advanceNext with
  // the pass as it stands, from the place of the item shown on, and round to
  // the list's top): once John has set the item shown aside. After the pass
  // has ended, from the top. Null when every item left is passed over.
  next(walk: Walk): string | null {
    return advanceNext(onwardFrom(this.#current, walk.places, walk.order), walk.items, this.#pass, downHosts(walk), walk.excluded);
  }

  // The row under the item shown, which is drawn ahead of time: the one the
  // pass comes to once the item
  // shown is set aside, found on a copy of the pass that skips it, since
  // advanceNext gives the item shown itself while no other item is left.
  // Null once the pass has ended, and when no other item is left.
  ahead(walk: Walk): string | null {
    if (this.#current === null) return null;
    const pass = this.#pass.copy();
    pass.skip(this.#current);
    return advanceNext(onwardFrom(this.#current, walk.places, walk.order), walk.items, pass, downHosts(walk), walk.excluded);
  }

  // The first row of the list, as the list shows it, that `pass` does not
  // pass over, the item shown apart (advanceNext from the list's top).
  #first(walk: Walk, pass: Pass): string | null {
    return advanceNext(walk.order.filter((id) => id !== this.#current), walk.items, pass, downHosts(walk), walk.excluded);
  }

  // The item the screen shows once an act of John's has closed the item
  // shown (J223): the first row of the list that he has not set aside in
  // this pass; and where every row left has been set aside, the first of
  // them, since the pass then starts again (`onward`). Null when no row is
  // left but the item shown: every other is passed over, its write on its
  // way, its host out of hera's reach or its turn the agent's.
  top(walk: Walk): string | null {
    return this.#first(walk, this.#pass) ?? this.#first(walk, new Pass());
  }

  // The items whose screens are drawn: the item shown, then the two a move
  // of his may come to, the list's top (`top`) and the row under the item
  // shown (`ahead`), which are one item while he stands at the list's top;
  // none once the pass has ended.
  slots(walk: Walk): string[] {
    if (this.#current === null) return [];
    return [...new Set([this.#current, this.top(walk), this.ahead(walk)].filter((id) => id !== null))];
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
  // due (S5.7).
  hasEnded(walk: Walk): boolean {
    return this.#current === null && this.due(walk) === null;
  }

  // What John does, and the moves

  // Shows `id`, null for the end of the pass. Any move ends the wait for an
  // undone item, so that one John moves away from before it comes back stays
  // where the stream puts it.
  show(id: string | null): void {
    this.#current = id;
    this.#returning = null;
  }

  // An act of John's closed the item shown (J223): the list's top row shows
  // (`top`). Where every row left has been set aside in this pass, the pass
  // starts again here, and the top row is the first of them; the pass ends
  // only where no row is left.
  onward(walk: Walk): void {
    if (this.#first(walk, this.#pass) === null) this.#pass.startAgain();
    this.show(this.#first(walk, this.#pass));
  }

  // The down chevron or J took the screen on from the item shown: to the
  // row under it (`next`). Where every row left has been set aside in this
  // pass, the item he has just set aside among them, the pass starts again
  // here (J223: no pane is clear while a row is left) and goes on from the
  // item shown as a new pass does: to the row under it, and after the last
  // to the list's top. So the item shown shows still only where it is the
  // one row left, and J is a dead press nowhere else (the review of J223's
  // change, F3: from the list's top row the pass began again at that row).
  under(walk: Walk): void {
    let to = this.next(walk);
    if (to === null) {
      this.#pass.startAgain();
      to = this.next(walk);
    }
    this.show(to);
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

  // The return to an undone item is owed no more: the item came back as
  // another question than the one he took his answer from (screenModel.ts,
  // `refresh`), which is an arrival and no return.
  noReturn(): void {
    this.#returning = null;
  }

  // Undo on the strip undid John's write to `id`: the pager goes back to it
  // once the walk has it again (`due`), unless he moves first. An item
  // already shown needs no move.
  returnTo(id: string): void {
    if (id !== this.#current) this.#returning = id;
  }
}
