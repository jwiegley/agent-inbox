// The stream as John sees it (S5): two runs of rows, the title and the run
// headers, the filter and its bar, and the pill over the arrivals held while
// he touches or scrolls the list. StreamModel.swift, carried.
//
// The gateway decides which items are in the stream and every number shown
// (C1.1, C2.5, C2.6). The model draws the rows from the items whose `stream`
// is not null, takes the numbers from `counts`, and adds only the device's
// own marks. Nothing is counted from rows but what the filter hides.
//
// Holding keeps only arrivals off the list (S5.7). Everything else in an
// update applies at once, holding or not: a row whose item left the stream
// goes, a row goes and comes back with the device's own `sending` mark, a
// changed item shows its new version in its row, and the outbox's row and
// the numbers follow the newest update.
import * as L from "../lines";
import { Cell } from "../observe";
import type { Health } from "../wire/health";
import type { Item } from "../wire/item";
import type { Counts } from "../wire/sync";
import { filterLabel, filterMatches } from "./filter";
import type { StreamFilter } from "./filter";
import { runOf } from "./local";
import type { LocalState, Run } from "./local";

// One row of the stream (S5.1).
//
// - item: an item of the stream.
// - unreachable: the items of one run on a host that `health.hosts` marks
//   unreachable, which no one can answer, gathered at the end of their run
//   (S4.8). `since` is when the host became unreachable, as the gateway wrote
//   it.
// - notSent: the outbox's answers too old to go by themselves, the review
//   line at the head of its run (S9.5).
export type StreamRow = { type: "item"; item: Item } | { type: "unreachable"; run: Run; host: string; since: string | null; items: Item[] }
  | { type: "notSent"; run: Run; count: number };

// An item's own id. A group is `unreachable-{run}-{host}`
// (`unreachable-blocking-clio`), the identifier an open group is known by,
// and the outbox's row is `not-sent-{run}`.
export function rowId(row: StreamRow): string {
  switch (row.type) {
    case "item": return row.item.id;
    case "unreachable": return "unreachable-" + row.run + "-" + row.host;
    case "notSent": return "not-sent-" + row.run;
  }
}

// What the stream's screen draws, as one value.
export interface StreamView {
  // The blocking run's rows as shown: the newest update without its held arrivals, under the filter.
  blocking: StreamRow[];
  // The other run's rows as shown: the newest update without its held arrivals, under the filter.
  rest: StreamRow[];
  // newBlocking's line over held arrivals, or newArrivals' when none of them
  // is blocking; null when no arrival is held (S5.7).
  pill: string | null;
  // inboxTitle's line, from the newest counts: the unread count, then each unreachable host's.
  title: string;
  blockingHeader: string;
  restHeader: string;
  // The filter on the stream, or null. A new model has none, so every load of the page clears it (S5.5).
  filter: StreamFilter | null;
  // filtered's line while a filter is on, else null: the filter's own words,
  // the rows it hides of those shown without it, and those of them in the
  // blocking run.
  filterBar: string | null;
  // The number of the last update, counted from 1, which departedSince reads by; 0 before the first.
  generation: number;
}

// A filter clears itself after this long without a touch (S5.5).
export const FILTER_IDLE_MS = 600_000;

// How many updates' departures departedSince gives at most. A screen reads
// after each change of its rows; one that has read none for that many
// updates was not drawn meanwhile, so that no finger was down on a row of it.
export const DEPARTURES_KEPT = 100;

// What a key asks of the stream (section 8): J, K, and Return or O.
export type StreamKey = "next" | "previous" | "open";

// One update's rows before the filter, its counts, and the ids of its items in the stream.
interface Arranged {
  blocking: StreamRow[];
  rest: StreamRow[];
  counts: Counts | null;
  // The ids of the items whose `stream` is not null, the ones being sent among them.
  members: ReadonlySet<string>;
}

const NOTHING: Arranged = { blocking: [], rest: [], counts: null, members: new Set<string>() };

// Oldest `since` first, then by id. The wire's form of a moment is of one
// width and in digits (C0.3), so its text sorts as its moments do.
function bySinceThenId(a: Item, b: Item): number {
  if (a.since !== b.since) return a.since < b.since ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

// The rows of the items whose `stream` is not null and that are not being
// sent, each run oldest `since` first, then by id. A run's items on hosts
// `health.hosts` marks unreachable gather in one row for each host at its
// end, hosts by name, and a run with answers not sent is headed by their row.
function arrange(items: readonly Item[], counts: Counts | null, health: Health | null, local: LocalState): Arranged {
  const down = (health?.hosts ?? []).filter((host) => !host.reachable);
  const downHosts = [...new Set(down.map((host) => host.host))].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const inStream = items.filter((item) => item.stream !== null);
  const listed = inStream.filter((item) => !local.sending.has(item.id)).sort(bySinceThenId);

  const rowsOf = (run: Run): StreamRow[] => {
    const inRun = listed.filter((item) => runOf(item) === run);
    const rows: StreamRow[] = [];
    const count = local.notSent[run];
    if (count > 0) rows.push({ type: "notSent", run, count });
    for (const item of inRun) if (!downHosts.includes(item.asker.host)) rows.push({ type: "item", item });
    for (const host of downHosts) {
      const gathered = inRun.filter((item) => item.asker.host === host);
      if (gathered.length > 0) rows.push({ type: "unreachable", run, host, since: down.find((one) => one.host === host)?.since ?? null, items: gathered });
    }
    return rows;
  };

  return { blocking: rowsOf("blocking"), rest: rowsOf("rest"), counts, members: new Set(inStream.map((item) => item.id)) };
}

// The items the rows stand for, in order, each group's in its place; the outbox's row stands for none.
function itemsOf(rows: readonly StreamRow[]): Item[] {
  return rows.flatMap((row) => (row.type === "item" ? [row.item] : row.type === "unreachable" ? row.items : []));
}

// The rows with only the items `keep` accepts: each group cut to the items it
// accepts and dropped when none is left, and the outbox's rows, which are no
// items.
function keeping(rows: readonly StreamRow[], keep: (item: Item) => boolean): StreamRow[] {
  const kept: StreamRow[] = [];
  for (const row of rows) {
    if (row.type === "notSent") kept.push(row);
    else if (row.type === "item") {
      if (keep(row.item)) kept.push(row);
    } else {
      const items = row.items.filter(keep);
      if (items.length > 0) kept.push({ type: "unreachable", run: row.run, host: row.host, since: row.since, items });
    }
  }
  return kept;
}

// The rows `filter` leaves: the items it matches, each group cut to its items
// that match and dropped when none does, and the outbox's rows.
function under(filter: StreamFilter | null, rows: readonly StreamRow[]): StreamRow[] {
  return filter === null ? [...rows] : keeping(rows, (item) => filterMatches(filter, item));
}

function sameMembers(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const id of a) if (!b.has(id)) return false;
  return true;
}

export class StreamModel {
  // What the screen draws. It is set once for each change, whole, never part
  // by part: by every update and every setFilter, and by expireFilter,
  // setHolding and releaseHeld only when they changed what is shown.
  readonly view: Cell<StreamView>;

  readonly #now: () => number;
  // The newest update, before the filter.
  #latest: Arranged = NOTHING;
  // The ids in the stream that John has been shown, those the `sending` mark
  // keeps off the list among them, so that a lifted mark brings its row back
  // at once. An item of the newest update that is not among them is an
  // arrival, held while holding is on.
  #seen: ReadonlySet<string> = NOTHING.members;
  // The ids John has been shown that left the stream while a write of this
  // device's was on them (`local.sending`), counted among `seen` while
  // holding: hera takes an item a write holds out of the stream, a Mark
  // read's and a Done's as an answer's (C1.4), and an Undo gives it back,
  // which is no arrival but the device's own mark lifted. One is kept until
  // it comes back into the stream; while the list does not hold, only while
  // the mark is on, since every row shows then. The mark can lift a moment
  // before the item comes back, as the Undo's reply and the item's event
  // race; but once the mark has lifted and an update shows the item settled
  // out of the stream, neither `held` nor `sending`, the write applied, and a
  // later return of the item is an arrival like any other.
  readonly #takenByOwnWrite = new Set<string>();
  // Who holds the arrivals now (setHolding): the list holds while any of them does.
  readonly #holders = new Set<string>();
  #filter: StreamFilter | null = null;
  #lastTouch: number | null = null;
  #generation = 0;
  // By item id, the generation of the update in which a row shown left the
  // stream, resolved elsewhere, for the last DEPARTURES_KEPT updates, less
  // the items that have come back into the stream since (departedSince). A
  // row the device's `sending` mark took is not among them, since its item is
  // still in the stream. Nothing is drawn from it.
  readonly #departures = new Map<string, number>();

  // `now` is the clock, in milliseconds, which the filter's idle time is read by.
  constructor(now: () => number) {
    this.#now = now;
    this.view = new Cell<StreamView>(this.#drawn());
  }

  // Takes the stream as the gateway and the device's marks now give it. While
  // holding, its arrivals wait behind the pill and the rest of it shows at
  // once. `items` are the items in the stream, and may carry others out of
  // it, which are not drawn: those of awaitingReturn, whose state says
  // whether the write that took them has settled.
  update(items: readonly Item[], counts: Counts | null, health: Health | null, local: LocalState): void {
    const wasShown = this.displayedIds;
    const latest = arrange(items, counts, health, local);
    this.#latest = latest;
    this.#generation += 1;
    for (const [id, left] of this.#departures)
      if (latest.members.has(id) || this.#generation - left >= DEPARTURES_KEPT) this.#departures.delete(id);
    for (const id of wasShown) if (!latest.members.has(id)) this.#departures.set(id, this.#generation);

    const taken = this.#takenByOwnWrite;
    for (const id of this.#seen) if (local.sending.has(id)) taken.add(id);
    if (!this.isHolding) for (const id of taken) if (!local.sending.has(id)) taken.delete(id);
    for (const item of items)
      if (item.stream === null && item.state !== "held" && item.state !== "sending" && !local.sending.has(item.id)) taken.delete(item.id);
    if (this.isHolding) {
      const seen = new Set(taken);
      for (const id of this.#seen) if (latest.members.has(id)) seen.add(id);
      this.#seen = seen;
    } else this.#seen = latest.members;
    for (const id of latest.members) taken.delete(id);
    this.view.set(this.#drawn());
  }

  // The ids of the rows that left the stream, resolved elsewhere, in the
  // updates after `generation` (the last DEPARTURES_KEPT at most), less those
  // whose items have come back into the stream since. It empties nothing:
  // each screen that draws the stream reads it after each change of its rows,
  // by the generation it last read, so that a second update before it reads,
  // such as the one the outbox's flush makes when it marks an answer as
  // sending, hides none of the first one's departures from it (S5.7). The
  // screen cancels a swipe on such a row and shows its `reason.text` before
  // the row fades.
  departedSince(generation: number): ReadonlySet<string> {
    const left = new Set<string>();
    for (const [id, at] of this.#departures) if (at > generation) left.add(id);
    return left;
  }

  // Empties what departedSince gives: the rows that left were not resolved
  // elsewhere, as when a revocation ends the pairing and every row goes with
  // it.
  clearDeparted(): void {
    this.#departures.clear();
  }

  // Sets the filter, or clears it with null. It counts as a touch for the filter's idle clock.
  setFilter(filter: StreamFilter | null): void {
    this.#filter = filter;
    this.#lastTouch = this.#now();
    this.view.set(this.#drawn());
  }

  // Notes a touch at `atMs`, which restarts the filter's idle clock.
  touched(atMs: number): void {
    this.#lastTouch = atMs;
  }

  // Clears the filter once FILTER_IDLE_MS have passed since the last touch.
  expireFilter(nowMs: number): void {
    if (this.#filter === null || this.#lastTouch === null || nowMs - this.#lastTouch < FILTER_IDLE_MS) return;
    this.setFilter(null);
  }

  // Holds arrivals while `holding` is true for `holder`: while a touch is
  // down, or while the list is scrolled away from its top (S5.7). Each
  // holder, the list's touches or its scroll, says for itself, and the list
  // holds while any of them does, so that a lift of the finger lets in
  // nothing that the scroll still holds. Once none holds, the held arrivals
  // show.
  setHolding(holding: boolean, holder: string = ""): void {
    if (holding) this.#holders.add(holder);
    else this.#holders.delete(holder);
    if (!this.isHolding) this.releaseHeld();
  }

  // Whether the list holds its arrivals now, for any holder (setHolding).
  get isHolding(): boolean {
    return this.#holders.size > 0;
  }

  // Shows the held arrivals and clears the pill; holding stays as it is. With
  // nothing held, nothing changes, and the view the list observes is left as
  // it is.
  releaseHeld(): void {
    if (sameMembers(this.#seen, this.#latest.members)) return;
    this.#seen = this.#latest.members;
    this.view.set(this.#drawn());
  }

  // The stream's true order, which the pass and the pager take (S5.7): the
  // ids of the newest update's items under the filter, the held arrivals
  // among them, the blocking run, then the rest, each with its unreachable
  // groups' items last.
  get orderedIds(): string[] {
    return this.rows.map((item) => item.id);
  }

  // The items of the stream's rows in its true order (orderedIds). It is the
  // one read of the rows' items, which the pager walks and the stream's
  // screen opens and picks from, so that none of them reads the cache for
  // them.
  get rows(): Item[] {
    return [...itemsOf(under(this.#filter, this.#latest.blocking)), ...itemsOf(under(this.#filter, this.#latest.rest))];
  }

  // The items of the newest update in the stream's true order, whatever the
  // filter hides: what the filter's sheet offers its choices from (S5.5), so
  // that a filter on one host still offers the others. The arrivals held
  // behind the pill are among them, and the items being sent are not, as in
  // `rows`.
  get unfiltered(): Item[] {
    return [...itemsOf(this.#latest.blocking), ...itemsOf(this.#latest.rest)];
  }

  // The ids of the items shown, in display order: orderedIds without the arrivals held behind the pill.
  get displayedIds(): string[] {
    const view = this.view.get();
    return [...itemsOf(view.blocking), ...itemsOf(view.rest)].map((item) => item.id);
  }

  // The ids of the items that left the stream under a write of this device's
  // and that the stream waits to see come back as no arrival: update is to be
  // given their snapshots too, in the stream or out of it, so that one
  // settled out of the stream is let go.
  get awaitingReturn(): ReadonlySet<string> {
    return this.#takenByOwnWrite;
  }

  // The ids of the items whose rows the keys move through (section 8), in
  // display order: displayedIds, but the items of an unreachable host's group
  // that is drawn closed, whose rows do not show; a group is open when
  // `openGroups` holds its row's id (rowId, `unreachable-{run}-{host}`).
  keyedIds(openGroups: ReadonlySet<string>): string[] {
    const view = this.view.get();
    return [...view.blocking, ...view.rest].flatMap((row) => {
      if (row.type === "unreachable" && !openGroups.has(rowId(row))) return [];
      return itemsOf([row]).map((item) => item.id);
    });
  }

  // The item a key opens from the stream (section 8), among keyedIds: for
  // `open` the one `shown`, the row the detail shows; for `next` the one
  // after it and for `previous` the one before it; the first while none is
  // shown, or the one shown is not among them; null past either end.
  keyTarget(key: StreamKey, shown: string | null, openGroups: ReadonlySet<string>): string | null {
    const ids = this.keyedIds(openGroups);
    const place = shown === null ? -1 : ids.indexOf(shown);
    if (place < 0) return ids[0] ?? null;
    const step = key === "next" ? 1 : key === "previous" ? -1 : 0;
    return ids[place + step] ?? null;
  }

  // The view of the model as it stands: the newest update without the
  // arrivals John has not been shown, under the filter, with the pill that
  // counts them and the gateway's numbers.
  #drawn(): StreamView {
    const latest = this.#latest, seen = this.#seen, filter = this.#filter;
    const wasSeen = (item: Item): boolean => seen.has(item.id);
    const shownBlocking = keeping(latest.blocking, wasSeen), shownRest = keeping(latest.rest, wasSeen);
    const blocking = under(filter, shownBlocking), rest = under(filter, shownRest);

    // The pill is over the held arrivals, the items of the newest update that John has not been shown, filter or no filter.
    const newBlocking = itemsOf(latest.blocking).length - itemsOf(shownBlocking).length;
    const newRest = itemsOf(latest.rest).length - itemsOf(shownRest).length;

    let filterBar: string | null = null;
    if (filter !== null) {
      const hiddenBlocking = itemsOf(shownBlocking).length - itemsOf(blocking).length;
      const hiddenRest = itemsOf(shownRest).length - itemsOf(rest).length;
      filterBar = L.filtered(filterLabel(filter), hiddenBlocking + hiddenRest, hiddenBlocking);
    }

    return {
      blocking,
      rest,
      pill: newBlocking > 0 ? L.newBlocking(newBlocking) : newRest > 0 ? L.newArrivals(newRest) : null,
      title: L.inboxTitle(latest.counts?.unread ?? null, latest.counts?.unreachable ?? {}),
      blockingHeader: L.blockingHeader(latest.counts?.blocking ?? null),
      restHeader: L.restHeader(latest.counts?.rest ?? null),
      filter,
      filterBar,
      generation: this.#generation,
    };
  }
}
