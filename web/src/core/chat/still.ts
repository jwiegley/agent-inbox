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
import { SETTLE_MS } from "../settle";

export class BottomStill {
  readonly #now: () => number;
  readonly #watchers = new Set<() => void>();
  // The page's clock when the bottom last moved; before any move, a time long past.
  #movedAt = -Infinity;

  // `now` is the page's clock, in milliseconds since the epoch.
  constructor(now: () => number) {
    this.#now = now;
  }

  // The bottom moved now: the wait begins anew, and every watcher is told,
  // though one of them throws: the first such error is then thrown to the
  // caller, whose move stands all the same.
  moved(): void {
    this.#movedAt = this.#now();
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
  // than SETTLE_MS ago by the page's clock. A clock that reads before the
  // move was set back: the wait begins anew from what it reads now, so that
  // it never lasts longer than its time.
  waits(): boolean {
    const now = this.#now();
    if (now < this.#movedAt) this.#movedAt = now;
    return now - this.#movedAt < SETTLE_MS;
  }

  // When the wait ends, by the page's clock as last read.
  get until(): number {
    return this.#movedAt + SETTLE_MS;
  }

  // Tells `watcher` of each move from now on; the function returned ends that.
  watch(watcher: () => void): () => void {
    this.#watchers.add(watcher);
    return () => {
      this.#watchers.delete(watcher);
    };
  }
}
