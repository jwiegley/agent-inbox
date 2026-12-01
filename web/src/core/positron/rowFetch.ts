// Which Positron items' text the rows on screen fetch, and when (C1.6, C3.2):
// VisibleFetch and PositronRowFetch of the native app, carried. One
// `GET /v1/items?ids=` names at most 50 ids (CC-24), and the rows fetch at
// most once every 2 s, so that they take at most half of hera's 30 a minute,
// which the three item reads share, and leave the rest to the item screen;
// after a 429 they wait its `retry_after_s`.
import { GatewayError } from "../net/client";
import type { Item } from "../wire/item";
import { mergeDisplay } from "./merge";

// The most ids one fetch names (CC-24).
export const ROW_FETCH_LIMIT = 50;

// The least time between two fetches.
export const ROW_FETCH_PACE_MS = 2_000;

export class VisibleFetch {
  // When `due` last gave ids to fetch; null before it first does.
  #lastBatchMs: number | null = null;
  // When hera last refused a fetch with 429, and for how long it asked the rows to wait.
  #limited: { atMs: number; forMs: number } | null = null;

  // The ids to fetch at `nowMs`, or null when no fetch is due.
  //
  // `visible` is the rows on screen, top first, each item as its row shows
  // it: the copy held in memory when `mergeDisplay` picks it, else the stored
  // snapshot. `loaded` names the items whose text is held at their current
  // `rev`, or is on its way. The ids are those of the visible Positron items
  // whose text is withheld and that `loaded` does not name, in the order of
  // `visible`, at most ROW_FETCH_LIMIT of them.
  //
  // Within ROW_FETCH_PACE_MS of the last time it gave ids, or within the
  // wait of a 429 (`rateLimited`), `due` gives null and the rows wait, with
  // no time to retry at: the caller calls again about once a second while
  // withheld Positron rows are visible, so that rows that come on screen
  // meanwhile are not left waiting long. Each wait is measured either way, so
  // a clock set back holds the fetches for less than twice the wait, not for
  // as long as it went back. It also gives null when no visible item needs
  // its text, and such a call does not start the pace.
  //
  // The fetch of the ids given carries the text cache's epoch from when it
  // begins, which it hands to the cache's `store` with what comes back, so
  // that a reply that comes back after a purge is dropped.
  due(visible: readonly Item[], loaded: ReadonlySet<string>, nowMs: number): string[] | null {
    if (this.#lastBatchMs !== null && Math.abs(nowMs - this.#lastBatchMs) < ROW_FETCH_PACE_MS) return null;
    if (this.#limited !== null && Math.abs(nowMs - this.#limited.atMs) < this.#limited.forMs) return null;
    const ids: string[] = [];
    for (const item of visible) {
      if (ids.length === ROW_FETCH_LIMIT) break;
      if (item.positron && item.withheld && !loaded.has(item.id)) ids.push(item.id);
    }
    if (ids.length === 0) return null;
    this.#lastBatchMs = nowMs;
    return ids;
  }

  // hera refused a fetch at `nowMs` with 429 and asked for `forMs` (its `retry_after_s`): no fetch goes before then.
  rateLimited(forMs: number, nowMs: number): void {
    this.#limited = { atMs: nowMs, forMs };
  }
}

// One fetch of the rows: the ids it names, top first and at most
// ROW_FETCH_LIMIT, each one's stored `rev` when it was asked for, and the
// visit it began in.
export interface FetchRequest {
  ids: string[];
  revs: ReadonlyMap<string, number>;
  visit: number;
}

// What the stream's rows keep between their fetches of Positron text: which
// items' rows are on screen; the ids whose fetch is on its way; the ids a
// reply came back without, each at the stored `rev` it was asked for at; the
// pace (VisibleFetch); and the visit, which moves on each time the page
// leaves the front, so that nothing a fetch begun before brings back is
// shown. The copies with their text are the screen's own, held in memory
// only, which it hands to `due`.
//
// The screen calls `due` about once a second while the page is in front and
// hera is heard, since a paced null carries no time to retry at; fetches the
// ids it gives with `GET /v1/items?ids=`, the cache's epoch read before the
// call; and, unless the page has left the front since (`isCurrent`), hands
// what the cache then holds of them to `received`, or calls `failed` when no
// reply came.
export class PositronRowFetch {
  readonly #pace = new VisibleFetch();
  // How many rows on screen draw each item: a row drawn anew under its next
  // identity can come on screen before the row it replaces goes, or after, so
  // an item is on screen until the last of its rows has gone.
  readonly #appearances = new Map<string, number>();
  #inFlight = new Set<string>();
  #settled = new Map<string, number>();
  #visit = 0;

  // The ids of the items whose rows are on screen.
  get visible(): ReadonlySet<string> {
    return new Set(this.#appearances.keys());
  }

  // A row of the item `id` came on screen.
  appeared(id: string): void {
    this.#appearances.set(id, (this.#appearances.get(id) ?? 0) + 1);
  }

  // A row of the item `id` went off screen. One of an item with no row on screen changes nothing.
  disappeared(id: string): void {
    const count = this.#appearances.get(id);
    if (count === undefined) return;
    if (count > 1) this.#appearances.set(id, count - 1);
    else this.#appearances.delete(id);
  }

  // The fetch due at `nowMs`, or null. `rows` are the stored items of the
  // rows on screen, top first, and `copies` the copies with their text that
  // the rows hold, by id. The rows go to `VisibleFetch.due` as they show
  // (`mergeDisplay`), and only while one of them shows a Positron item
  // withheld. An id is loaded, and not asked for, while its copy is current
  // at its stored `rev`, while its fetch is on its way, and while a reply
  // that came back without it at that `rev` settles it; never because the
  // cache holds it. The ids given are on their way until `received` or
  // `failed` takes the fetch.
  due(rows: readonly Item[], copies: ReadonlyMap<string, Item>, nowMs: number): FetchRequest | null {
    const shown = rows.map((row) => mergeDisplay(row, copies.get(row.id) ?? null));
    if (!shown.some((item) => item.positron && item.withheld)) return null;
    // Each row's stored `rev`, the first row's of an item drawn twice.
    const revs = new Map<string, number>();
    for (const row of rows) if (!revs.has(row.id)) revs.set(row.id, row.rev);
    const loaded = new Set(this.#inFlight);
    for (const [id, copy] of copies) {
      const rev = revs.get(id);
      if (rev !== undefined && copy.rev >= rev) loaded.add(id);
    }
    for (const [id, rev] of this.#settled) if (revs.get(id) === rev) loaded.add(id);
    const ids = this.#pace.due(shown, loaded, nowMs);
    if (ids === null) return null;
    const asked = new Map<string, number>();
    for (const id of ids) {
      this.#inFlight.add(id);
      const rev = revs.get(id);
      if (rev !== undefined) asked.set(id, rev);
    }
    return { ids, revs: asked, visit: this.#visit };
  }

  // Whether the page has stayed in front since `request` began, so that what it brings back may go into the cache.
  // Whether any of `rows` is still owed its text: a Positron row shown
  // withheld, with no read of it out and none settled at its rev. The
  // session asks after a read has come, to know whether another is to go.
  owes(rows: readonly Item[], copies: ReadonlyMap<string, Item>): boolean {
    return rows.some((row) => {
      const shown = mergeDisplay(row, copies.get(row.id) ?? null);
      return shown.positron && shown.withheld && !this.#inFlight.has(row.id) && this.#settled.get(row.id) !== row.rev;
    });
  }

  // Whether the text of `row` is still to come: a Positron row shown
  // withheld that no reply has settled at its rev, its read out or yet to
  // go. The list draws no such row until it is whole (J91; stream/stable.ts).
  awaits(row: Item, copies: ReadonlyMap<string, Item>): boolean {
    const shown = mergeDisplay(row, copies.get(row.id) ?? null);
    return shown.positron && shown.withheld && this.#settled.get(row.id) !== row.rev;
  }

  isCurrent(request: FetchRequest): boolean {
    return request.visit === this.#visit;
  }

  // The copies for the rows to show from what came back for `request`, given
  // `held`, what the cache then holds of its ids: each copy at least at the
  // `rev` its id was asked for at. Every other id is settled at that `rev`,
  // so that it is not asked for again each second while it is on screen.
  // Nothing once the page has left the front since the fetch began.
  received(request: FetchRequest, held: ReadonlyMap<string, Item>): Map<string, Item> {
    const copies = new Map<string, Item>();
    if (!this.isCurrent(request)) return copies;
    for (const id of request.ids) {
      this.#inFlight.delete(id);
      const rev = request.revs.get(id);
      const copy = held.get(id);
      if (copy !== undefined && copy.rev >= (rev ?? 0)) copies.set(id, copy);
      else if (rev === undefined) this.#settled.delete(id);
      else this.#settled.set(id, rev);
    }
    return copies;
  }

  // `request` failed at `nowMs` with `error`, which the client's call threw:
  // its ids may be asked for again, at the pace, and after hera's 429 not
  // before its `retry_after_s` (C3.2), whatever fetch the refusal ended. The
  // failure of a fetch begun before the page left the front frees nothing of
  // a later one.
  failed(request: FetchRequest, error: unknown, nowMs: number): void {
    if (error instanceof GatewayError && error.kind === "refused" && error.status === 429) {
      const wait = error.refusal?.error.retry_after_s ?? null;
      if (wait !== null) this.#pace.rateLimited(wait * 1_000, nowMs);
    }
    if (!this.isCurrent(request)) return;
    for (const id of request.ids) this.#inFlight.delete(id);
  }

  // The item `id` may be asked for again though a reply settled it at its
  // stored `rev`: hera holds a later version of it than that snapshot, one
  // that could not be read, so what was settled is of a version before it.
  unsettle(id: string): void {
    this.#settled.delete(id);
  }

  // The page left the front (C1.6): nothing a fetch on its way brings back is
  // shown, and every id may be asked for again once the page is back. The
  // rows on screen stay as they are.
  forget(): void {
    this.#visit += 1;
    this.#inFlight = new Set();
    this.#settled = new Map();
  }
}
