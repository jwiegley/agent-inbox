// A finger's tap that ends at the line it came down on (the parity pass,
// Task 18): the one rule of the two lines that pass and take the pointer
// where they stand, the undo strip (ui/item/Strip.tsx) and the notice
// (Notice.tsx). Since J95 both stand in the foot band, right under a
// pane's scroller, and no longer over a list: a row can still end within a
// finger's reach of either, so the rule stands.
//
// WebKit gives a tap's click to a control near the finger where what the
// finger is on takes no click, and a control under that among them. Such a
// line was laid over the rows of a list and takes no click on its own
// ground: so a tap on it within a finger's reach of its edge opened the row
// under it (e2e/stream.spec.ts, aPressAsTheHoldEndsReachesNoRow and
// aPressOnTheNoticeReachesNoRow). The line ends the touch as the finger
// lifts, and no click comes of it, for anything: a tap on such a line is
// its own button's where it came down on one, and nothing's otherwise; it
// is never a row's.
//
// Chromium gives more than the click away: where what a finger came down
// on has nothing to say to a press, the whole touch, its `pointerdown` and
// `touchstart` with it, goes to a control near the finger, and the line
// never hears the finger lift. That engine is answered in the sheet
// (base.css, `.foot-band > .strip:active`), and not here: a listener for a
// click on a line that is no control is what the policy of
// test/policy/ui.test.ts forbids.

// Whether a finger lifted from such a line ends there, so that the browser
// makes no click of it: where it came down on the line's own ground and
// not on a button of it (`onButton`), and the touch can still be ended
// (`cancelable`). A touch on a button is left alone, and is the button's
// press; so is one that can no longer be ended, a scroll's.
export function tapEnds(cancelable: boolean, onButton: boolean): boolean {
  return cancelable && !onButton;
}

// A finger lifted from such a line, its `touchend`: the touch is ended here
// where the rule above says so.
export function tapTaken(event: TouchEvent): void {
  const on = event.target;
  if (tapEnds(event.cancelable, on instanceof Element && on.closest("button") !== null)) event.preventDefault();
}
