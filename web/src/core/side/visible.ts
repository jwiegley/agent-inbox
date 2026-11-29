// When the rows on screen are asked for their said and doing lines, and which
// of a Fleet's rows are on screen (C3.7's on-screen read; CC-53).
// FleetVisible of Side/FleetVisible.swift and FleetRowsOnScreen of
// Side/FleetRowsOnScreen.swift, carried.
//
// One `GET /v1/sessions?ids=` names at most 50 sessions, the first 50 in
// screen order. It is made when the set of rows on screen changes, or a read
// of the snapshot changes one of those rows, at most once every 2 s; again
// 30 s after the last one while rows stay on screen; after a 429, not before
// its wait is over; and, after an ask that was not served and named no wait,
// 10 s after it failed.
//
// And what the page's own hooks used to keep (W7's Task 26; m13 of W4's
// record), which the components now feed: which rows of the list the
// observer watches and which of them it counts as on screen
// (FleetRowsWatched), and where the focus goes back to when a side screen
// has gone (FocusReturn). Each is the rule as it was built, moved here with
// its cases; nothing either does has changed.
//
// The classes hold ids, times and what the screen hands them to tell its
// own elements apart, never a session's words. A time is a number of
// milliseconds on the device's clock, handed in: nothing here reads a clock
// or starts a timer, and nothing here names an element of the page.
import { SESSIONS_LIMIT } from "../net/endpoints";
import type { OpenerMark } from "./screens";

// The most sessions one ask names: the most the call itself takes (CC-53).
export const ROWS_MOST = SESSIONS_LIMIT;
// The least time between two asks.
export const ROWS_PACE_MS = 2_000;
// How long after an ask the same rows are asked for again.
export const ROWS_AGAIN_MS = 30_000;
// How long after an ask failed that was not served, and named no wait, the
// rows are asked for again: not the 2 s, since hera is already in trouble,
// and not the 30 s, since the rows show no line meanwhile.
export const ROWS_NOT_SERVED_MS = 10_000;

// Whether two sets of ids have the same members; never with a set that is none.
function sameSet(one: ReadonlySet<string>, other: ReadonlySet<string> | null): boolean {
  if (other === null || one.size !== other.size) return false;
  for (const id of one) if (!other.has(id)) return false;
  return true;
}

// The pace of the asks for the rows on screen.
export class FleetVisible {
  // When `due` last gave ids; null before it first does and after `reset()`.
  #askedAtMs: number | null = null;
  // The set `due` last gave; null when none has been given, when the ask
  // that named it was refused with a 429, and when a read of the snapshot has
  // since changed one of its rows.
  #asked: ReadonlySet<string> | null = null;
  // When the ask `due` last gave ids for failed, not served and with no wait
  // named; null while that ask is on its way and once it was served.
  #notServedAtMs: number | null = null;
  // When hera last refused an ask with a 429, and for how long it asked the rows to wait.
  #limited: { atMs: number; forMs: number } | null = null;

  // The ids to ask for at `nowMs`, or null when no ask is due.
  //
  // `visible` is the sessions whose rows are on screen, in screen order, each
  // once. The ids are its first 50, in its order. They are given when none
  // has been asked for yet; when their set is not the set last asked, or one
  // of its rows has changed since (`rowsChanged`), and 2 s have passed since
  // the last ask; when 30 s have passed since it; and, when that ask was not
  // served (`notServed`), not at its 30 s but once 10 s have passed since it
  // failed. The 10 s count from the failure and not from the ask: an ask lost
  // to its timeouts fails 23 s after it began, and counted from its start it
  // would be made again at the very next tick, of a hera that is already in
  // trouble. With no row on screen, and within the wait a 429 asked for
  // (`rateLimited`), it gives null.
  //
  // A device clock set back stops nothing: a `nowMs` earlier than the last
  // ask, or than its failure, counts as every one of these times passed, and
  // a 429's wait holds only while `nowMs` is at or after the 429's time and
  // less than its wait after it.
  //
  // Giving ids starts the pace from `nowMs` and clears the wait and the
  // failure; null starts nothing.
  due(visible: readonly string[], nowMs: number): string[] | null {
    if (visible.length === 0) return null;
    if (this.#limited !== null) {
      const waited = nowMs - this.#limited.atMs;
      if (waited >= 0 && waited < this.#limited.forMs) return null;
    }
    const ids = visible.slice(0, ROWS_MOST), set = new Set(ids);
    if (this.#askedAtMs !== null) {
      const since = nowMs - this.#askedAtMs;
      const changed = !sameSet(set, this.#asked);
      let again: boolean;
      if (this.#notServedAtMs !== null) {
        const failed = nowMs - this.#notServedAtMs;
        again = failed < 0 || failed >= ROWS_NOT_SERVED_MS;
      } else {
        again = since >= ROWS_AGAIN_MS;
      }
      if (!(since < 0 || again || (changed && since >= ROWS_PACE_MS))) return null;
    }
    this.#askedAtMs = nowMs;
    this.#asked = set;
    this.#limited = null;
    this.#notServedAtMs = null;
    return ids;
  }

  // A read of the snapshot changed a row that is on screen, its word or its
  // reason say: the set last asked is forgotten, so that the rows are asked
  // for at the 2 s pace and a row's doing line does not outlive its word by
  // up to 30 s.
  rowsChanged(): void {
    this.#asked = null;
  }

  // The last ask got no answer, a 5xx, or a 429 that named no wait, at `atMs`
  // by the device's clock: the rows are asked for again 10 s after that,
  // while they stay on screen.
  notServed(atMs: number): void {
    this.#notServedAtMs = atMs;
  }

  // hera refused an ask at `nowMs` with a 429 and asked for `forMs` (its
  // `retry_after_s`): no ask goes before then. The set last asked is
  // forgotten, since that ask was not served, so the rows are asked for again
  // once the wait is over.
  rateLimited(forMs: number, nowMs: number): void {
    this.#limited = { atMs: nowMs, forMs };
    this.#asked = null;
  }

  // Forgets every ask and every wait: the next rows are asked for at once.
  reset(): void {
    this.#askedAtMs = null;
    this.#asked = null;
    this.#notServedAtMs = null;
    this.#limited = null;
  }
}

// Which of a Fleet's session rows are on screen, and what its screen tells
// the model of them: the rows on screen, in the table's order, and none while
// the screen itself is not in front or its page may not show text.
//
// A session's row is another row when it moves between the table's sections,
// from its host's to Needs you as it comes to need John, or into the sorted
// run: the new row can come on screen before the old one goes, or after. So
// each row on screen is counted, and a session is on screen until the last of
// its rows has gone. The table's order is kept here too, so that whichever of
// a row's coming, a row's going and the table's new order is heard last, what
// is told is the current order of the current rows.
export class FleetRowsOnScreen {
  // How many rows on screen draw each session; a session with none has no entry.
  readonly #appearances = new Map<string, number>();
  // The sessions the table draws a row of its own for, in the table's order,
  // as last drawn (`sessionsDrawn` of sections.ts).
  order: string[] = [];
  // Whether the Fleet's own screen is in front: not under a screen pushed
  // over it, and not once it has gone.
  shown = false;
  // Whether the page may show text, the session's `shows`: a Fleet on a page
  // that is hidden or idle is on nobody's screen. False until the screen sets
  // it, as the session's cell is until the page is seen.
  windowShowsText = false;

  // A row of the session `id` came on screen.
  appeared(id: string): void {
    this.#appearances.set(id, (this.#appearances.get(id) ?? 0) + 1);
  }

  // A row of the session `id` went off screen. One of a session with no row
  // on screen changes nothing.
  disappeared(id: string): void {
    const count = this.#appearances.get(id);
    if (count === undefined) return;
    if (count > 1) this.#appearances.set(id, count - 1);
    else this.#appearances.delete(id);
  }

  // The sessions to tell the model: those with a row on screen, in the
  // table's order; none while the screen is not in front or its page may not
  // show text.
  get told(): string[] {
    if (!this.shown || !this.windowShowsText) return [];
    return this.order.filter((id) => this.#appearances.has(id));
  }
}

// The session rows of a Fleet's list that its observer watches, and which
// of them it has said are in the scroller's box: what the screen's observer
// and its drawings tell, counted into the rows on screen (`rows`). A row is
// whatever the screen hands in to tell one of its rows from another, an
// element of the page there, and is kept only while the list draws it.
//
// A row is watched from the drawing that first holds it, as off screen
// until the observer says otherwise, under the session it was first drawn
// for. The observer's word counts a row once: said twice, it changes
// nothing the second time. A row that the list draws no more is watched no
// more, and where it counted as on screen it counts no longer, with no
// word of the observer's, which says nothing of a row that has left the
// page.
export class FleetRowsWatched<R> {
  readonly #rows: FleetRowsOnScreen;
  // Each watched row's session, and whether the row is counted as on screen.
  readonly #seen = new Map<R, { id: string; on: boolean }>();

  constructor(rows: FleetRowsOnScreen) {
    this.#rows = rows;
  }

  // The list was drawn: `drawn` holds each session row now in it, with its
  // session's id. It answers which rows the observer is to watch from now,
  // those not watched before, and which it is to watch no longer, those the
  // list draws no more, each in the order met.
  drew(drawn: ReadonlyMap<R, string>): { watch: R[]; unwatch: R[] } {
    const watch: R[] = [], unwatch: R[] = [];
    for (const [row, id] of drawn) {
      if (this.#seen.has(row)) continue;
      this.#seen.set(row, { id, on: false });
      watch.push(row);
    }
    for (const [row, was] of [...this.#seen]) {
      if (drawn.has(row)) continue;
      this.#seen.delete(row);
      unwatch.push(row);
      if (was.on) this.#rows.disappeared(was.id);
    }
    return { watch, unwatch };
  }

  // The observer says of `row` that it stands in the scroller's box (`on`)
  // or out of it. A row that is not watched, and one told what it was told
  // last, change nothing.
  crossed(row: R, on: boolean): void {
    const watched = this.#seen.get(row);
    if (watched === undefined || watched.on === on) return;
    watched.on = on;
    if (on) this.#rows.appeared(watched.id);
    else this.#rows.disappeared(watched.id);
  }
}

// Where the focus is put once a side screen has gone: on the control
// itself, on the control found again by `mark`, or nowhere (null).
export type FocusBack<C> = { type: "control"; control: C } | { type: "mark"; mark: OpenerMark } | null;

// The focus's way back from a side screen (the design, section 8): Back
// returns it to the row or the control that opened the screen. That control
// is the one that had the focus as the screen opened, handed in then with
// what it says of itself (openerMark of screens.ts); null where no control
// had it. A control is whatever the screen hands in, an element of the page
// there.
//
// The screen under this one is often drawn anew meanwhile, in one column
// always, so the control is found again by its mark where its own element
// has gone (openerAmong of screens.ts, the screen's to call); one that said
// no mark is found by its own element or not at all. The focus is left
// alone where something else has taken it by then, and where another side
// screen stands in this one's place, a row opened beside it or a screen
// pushed over it: that screen's own heading takes the focus.
export class FocusReturn<C> {
  readonly #opener: { control: C; mark: OpenerMark | null } | null;

  constructor(opener: { control: C; mark: OpenerMark | null } | null) {
    this.#opener = opener;
  }

  // Whether a control had the focus as the screen opened: the focus is owed nowhere otherwise, and the screen asks nothing when it goes.
  get owed(): boolean {
    return this.#opener !== null;
  }

  // Where the focus goes, once the drawing that took the screen away is
  // done: `taken` says that something on the page has the focus by then,
  // `sideStands` that another side screen stands, and `drawn` whether the
  // opener's own element is still in the page, asked only where the focus
  // is still owed.
  to(p: { taken: boolean; sideStands: boolean; drawn: (control: C) => boolean }): FocusBack<C> {
    const opener = this.#opener;
    if (opener === null || p.taken || p.sideStands) return null;
    if (p.drawn(opener.control)) return { type: "control", control: opener.control };
    return opener.mark === null ? null : { type: "mark", mark: opener.mark };
  }
}
