// The redraw after a wait (W7's Task 27; the residual round's E7 of W4):
// the one hook of the screens whose controls wait for a time that core
// keeps. A control that has just come under John's pointer, a question's
// act, an alarm's Acknowledge, a row's write, an editor's button, a strip's
// place, is drawn waiting and takes no press until its settle time has
// passed (core/settle.ts), and a word that says what became of a copy
// stands for its own time. Core says how long is left, and nothing of core
// draws: when the time is over nothing changes that a screen follows, so
// the screen draws itself once more then, and the control is drawn live.
//
// It is four parts that hold only together, since each alone leaves the
// control drawn waiting until something else draws the screen:
//
// - a count that the drawing reads, so that moving it draws the component
//   that called the hook again;
// - `left` asked in the drawing, which says whether the drawing shows a
//   wait: a screen calls the hook once it has told core of the drawing;
// - an effect with NO list of inputs, so that each drawing asks `left`
//   anew, once the drawing is on the page, and sets the timer for what is
//   left of the wait then (`settleIn`);
// - the timer, which moves the count, and is cleared with the drawing it
//   was set by.
//
// `left` says how long from now until the wait has had its time, in
// milliseconds, and null while nothing waits: core's own answer, as a
// record's `waitsFor()` gives it.
import { useSignal } from "@preact/signals";
import { useEffect } from "preact/hooks";

// How long from the effect until the screen is drawn once more; null for no
// further drawing. `drawnWaiting` is whether core said in the drawing that
// something waits, and `left` what it says in the effect, a frame or more
// later.
//
// While the wait runs it is waited out, whatever the drawing read. Where
// the wait was over by the effect, a drawing that showed it is drawn again
// at once: such a drawing was made in the wait's last moments, its controls
// are on the page drawn waiting and take nothing, and its effect has just
// cleared the timer of the drawing before, so that without this nothing
// would draw them live until something else drew the screen.
export function settleIn(drawnWaiting: boolean, left: number | null): number | null {
  return left ?? (drawnWaiting ? 0 : null);
}

export function useSettled(left: () => number | null): void {
  const settled = useSignal(0);
  void settled.value;
  const drawnWaiting = left() !== null;
  useEffect(() => {
    const ms = settleIn(drawnWaiting, left());
    if (ms === null) return undefined;
    const timer = window.setTimeout(() => {
      settled.value += 1;
    }, ms);
    return () => window.clearTimeout(timer);
  });
}
