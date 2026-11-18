// One touch on a row, from its coming down to its lifting (S5.6, section 8).
// The swipe's rule is swipe.ts's, which is arithmetic alone and keeps
// nothing; this holds what a touch has between its samples, where it began
// and the phase its last sample had, for a row's actions and a row's width
// that were taken when the touch came down. The component that holds the
// pointer (ui/stream/SwipeRow.tsx) makes one at each touch's start, feeds it
// each sample, draws its phase and its label, and does what its release
// says. Natively this was SwiftUI's.
//
// Of S5.6's four guards, two are read here. Routine rows only: the actions
// are rowActions' (rowActions.ts), which offer a full swipe on no row that is
// risky, protected, withheld, in need of the pane, sending, queued or
// unreachable, and the release commits only a swipe that is full. The label
// before the release: `label` names what the release would commit for as
// long as it would commit it, and is null otherwise.
//
// And a touch is judged by when it began (the coordinator's ruling Q26). A
// row's controls that start a write wait for a settle time after the row
// came to its place (stillness.ts), and a finger's aim is fixed as it comes
// down: a swipe that begins on a row inside that time is aimed at the row
// that stood there a moment before, however long the finger then stays
// down. So a touch that began while the row's writes waited is never full:
// it shows no label and commits nothing at its release, whenever that
// comes, and leaves its edge's buttons, each of which needs a tap of its
// own, judged when it comes.
import type { RowAction, RowActions } from "./rowActions";
import { commitLabel, swipeEnd, swipePhase } from "./swipe";
import type { SwipePhase } from "./swipe";

// What the release of a touch did.
//
// - none: nothing: the row goes back.
// - revealed: the row stays open on that edge's actions, each of which then
//   needs a tap.
// - committed: the first action of the edge the swipe was from is to be
//   done. `full` says that a full swipe gave it, which the time log records
//   and the full-swipe rule counts.
export type SwipeOutcome = { type: "none" } | { type: "revealed"; edge: "leading" | "trailing"; actions: RowAction[] }
  | { type: "committed"; action: RowAction; full: true };

const IDLE: SwipePhase = { name: "idle" };

export class SwipeSession {
  readonly #actions: RowActions;
  readonly #rowWidth: number;
  // Where the touch that is down began; null while none is.
  #start: { x: number; y: number } | null = null;
  #phase: SwipePhase = IDLE;

  // `actions` are the row's as it is drawn, and `rowWidth` its width in CSS
  // pixels; a row of no width, one that was not measured, commits nothing.
  // `waited` says that the row's writes waited as the touch came down: the
  // touch is then offered neither edge's full swipe.
  constructor(actions: RowActions, rowWidth: number, waited: boolean = false) {
    this.#actions = waited ? { ...actions, leadingFullSwipe: false, trailingFullSwipe: false } : actions;
    this.#rowWidth = rowWidth;
  }

  // Where the touch stands: `idle` while none is down.
  get phase(): SwipePhase {
    return this.#phase;
  }

  // What the release would commit, by the name it shows: an answer's title,
  // `1 \u00B7 File (2) only \u2605`, or the action's name, `Mark read`. null
  // while the release would commit nothing.
  get label(): string | null {
    return commitLabel(this.#actions, this.#phase);
  }

  // A touch came down at (`x`, `y`), in CSS pixels of the viewport. A touch
  // that was down already ends with nothing done, and this one begins.
  down(x: number, y: number): void {
    this.#start = { x, y };
    this.#phase = IDLE;
  }

  // The touch is now at (`x`, `y`): the phase it has there. With no touch
  // down it is no sample of a gesture, and the phase stays `idle`.
  move(x: number, y: number): SwipePhase {
    const start = this.#start;
    if (start === null) return this.#phase;
    this.#phase = swipePhase({
      startX: start.x, startY: start.y, x, y, rowWidth: this.#rowWidth, leadingFull: this.#actions.leadingFullSwipe,
      trailingFull: this.#actions.trailingFullSwipe, previous: this.#phase,
    });
    return this.#phase;
  }

  // The touch was lifted where its last sample was: after a full swipe, the
  // first action of its edge, committed; from one button's width on, that
  // edge's actions, revealed; else nothing. An edge with no action gives
  // nothing either way. The touch is over: a sample after this is none of it.
  up(): SwipeOutcome {
    const end = swipeEnd(this.#phase);
    this.cancel();
    if (end.type === "close") return { type: "none" };
    const actions = end.edge === "leading" ? this.#actions.leading : this.#actions.trailing;
    const first = actions[0];
    if (first === undefined) return { type: "none" };
    return end.type === "commit" ? { type: "committed", action: first, full: true } : { type: "revealed", edge: end.edge, actions: [...actions] };
  }

  // The touch ended without a release: the browser took it for a pan, or the
  // row under it went. Nothing is done, and a release after this does nothing.
  cancel(): void {
    this.#start = null;
    this.#phase = IDLE;
  }
}
