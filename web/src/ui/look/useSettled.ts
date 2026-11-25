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
// It is three parts that hold only together, since each alone leaves the
// control drawn waiting until something else draws the screen:
//
// - a count that the drawing reads, so that moving it draws the component
//   that called the hook again;
// - an effect with NO list of inputs, so that each drawing asks `left`
//   anew, once the drawing is on the page, and sets the timer for what is
//   left of the wait then;
// - the timer, which moves the count, and is cleared with the drawing it
//   was set by.
//
// `left` says how long from now until the wait has had its time, in
// milliseconds, and null while nothing waits: core's own answer, as a
// record's `waitsFor()` gives it, asked in the effect and never in the
// drawing.
import { useSignal } from "@preact/signals";
import { useEffect } from "preact/hooks";

export function useSettled(left: () => number | null): void {
  const settled = useSignal(0);
  void settled.value;
  useEffect(() => {
    const ms = left();
    if (ms === null) return undefined;
    const timer = window.setTimeout(() => {
      settled.value += 1;
    }, ms);
    return () => window.clearTimeout(timer);
  });
}
