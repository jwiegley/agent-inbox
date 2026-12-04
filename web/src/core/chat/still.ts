// The stillness of a chat's bottom: one clock for everything that stands
// under the chat's list, the pinned questions, the chips, the composer and
// what is under it, and for the confirmation that hera's answer lays over
// them, whose Send is such a control too. A control there that starts a
// write takes nothing for SETTLE_MS after the bottom last moved, so that a
// tap meant for what stood under the finger a moment ago never acts on what
// took its place: when one thing comes, goes or changes there, everything
// that remains is held.
//
// Whoever changes the bottom says so (`moved`), and whoever is about to
// start a write, or draws a control that would, asks (`waits`). The chat's
// model owns the clock and hands it to what shares its bottom; each watches
// the other's moves (`watch`), so that all of them draw the same wait.
//
// Two times (J139, as the stream's list and the item's screen keep them;
// the lead's word of 2026-12-04 for a chat's bottom). A move that his own
// act made, his press or his focus, is waited out for SETTLE_MS: the bounce
// of a switch and the second tap of a hurried double tap. A move that came
// by no act of his, by hera's word, is waited out for REST_MS, the time the
// list gives a row that another hand brought under a finger: he was not
// looking for it, and aimed at what stood there before. Whoever says that
// the bottom moved says which it was (`moved(true)` for one that came by no
// act of his); a clock that is never told of such a move waits SETTLE_MS
// always, as every user of it but the chat's bottom does. A move never
// shortens a wait that stands: the wait runs to the later of the two ends.
import { SETTLE_MS } from "../settle";
import { REST_MS } from "../stream/stillness";

export class BottomStill {
  readonly #now: () => number;
  readonly #watchers = new Set<() => void>();
  // The page's clock when the bottom last moved; before any move, a time long past.
  #movedAt = -Infinity;
  // For how long the controls wait from that move.
  #wait: number = SETTLE_MS;

  // `now` is the page's clock, in milliseconds since the epoch.
  constructor(now: () => number) {
    this.#now = now;
  }

  // The bottom moved now, by no act of his where `unasked`: the wait begins
  // anew, for REST_MS then and else for SETTLE_MS, and for no less than what
  // was left of a wait that stood; and every watcher is told, though one of
  // them throws: the first such error is then thrown to the caller, whose
  // move stands all the same.
  moved(unasked: boolean = false): void {
    const now = this.#now(), left = this.waits() ? this.#movedAt + this.#wait - now : 0;
    this.#movedAt = now;
    this.#wait = Math.max(unasked ? REST_MS : SETTLE_MS, left);
    let failed = false;
    let first: unknown;
    for (const watcher of [...this.#watchers]) {
      try {
        watcher();
      } catch (error) {
        if (!failed) first = error;
        failed = true;
      }
    }
    if (failed) throw first;
  }

  // Whether the controls that start a write wait now: the bottom moved less
  // than its wait ago by the page's clock, SETTLE_MS for a move of his own
  // and REST_MS for one that came by no act of his. A clock that reads
  // before the move was set back: the wait begins anew from what it reads
  // now, so that it never lasts longer than its time.
  waits(): boolean {
    const now = this.#now();
    if (now < this.#movedAt) this.#movedAt = now;
    return now - this.#movedAt < this.#wait;
  }

  // When the wait ends, by the page's clock as last read.
  get until(): number {
    return this.#movedAt + this.#wait;
  }

  // Tells `watcher` of each move from now on; the function returned ends that.
  watch(watcher: () => void): () => void {
    this.#watchers.add(watcher);
    return () => {
      this.#watchers.delete(watcher);
    };
  }
}
