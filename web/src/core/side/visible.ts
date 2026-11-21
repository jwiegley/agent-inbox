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
// Both classes hold ids and times alone, never a session's words. A time is
// a number of milliseconds on the device's clock, handed in: nothing here
// reads a clock or starts a timer.
import { SESSIONS_LIMIT } from "../net/endpoints";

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
