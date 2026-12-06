// A press on a control that waits its settle time is never silent (the
// lead's ruling of 2026-12-05, on John's word of that day that a press
// either becomes an answer or the page tells him plainly that it did not).
//
// A control whose press would start a write takes none for a settle time
// after it comes, or after what it would answer changes (J139; settle.ts,
// stream/stillness.ts, item/screenModel.ts): a row's own buttons as the row
// comes to its place, an item's options as its screen opens or its text
// comes back. It is drawn as ready meanwhile, since nothing dims (John's
// word of 2026-12-02; ui/look/Button.tsx, `data-settling`), and it is
// disabled, so a press on it gives no click: nothing was sent, nothing
// changed, and nothing said so (the browser run of 2026-12-05: a pointer
// coming down on a disabled option 10 to 20 ms after its screen opened, and
// on one 28 ms after a Positron item's options came back at his return). The
// page's notice line now says `Not taken. Press again.`, where the list's
// rest rule says its own (`listMoved`), and the control is drawn as it was.
//
// What a press is, since no click tells of one: a pointer that came down on
// such a control and went up on the same one, still waiting and still in the
// page, within PRESS_SLOP_PX of where it came down. So nothing is said for:
//
// - a finger that comes down on it and begins a scroll: the engine cancels
//   that pointer, and it never goes up;
// - a pointer dragged off, or across more than the slop;
// - the mouse events an engine makes up after a finger's tap on another
//   control, at the place the tap was (a phone's click): they are mouse
//   events and no pointer's, and the tap's own pointer came down and went up
//   on the control it pressed, whatever stands there by then;
// - a control that left its wait, or the page, between the two: its click
//   is the engine's to give, or there is nothing left to press again.
//
// Pure: the page's root hands it each pointer with the waiting control under
// it, found by the mark the look's Button draws (ui/look/waitingControl.ts).

// How far a pointer may move between coming down and going up and still have pressed: a hand's tremor, well under a row's height.
export const PRESS_SLOP_PX = 10;

interface Down { control: object; x: number; y: number }

export class WaitingPress {
  // The pointers that came down on a waiting control and have not gone up, by their ids.
  readonly #down = new Map<number, Down>();

  // A pointer came down at `x`, `y`: on the waiting control `control`, or on none. Only a primary pointer's main button presses.
  down(pointerId: number, control: object | null, x: number, y: number, presses: boolean): void {
    if (control !== null && presses) this.#down.set(pointerId, { control, x, y });
    else this.#down.delete(pointerId);
  }

  // The engine took the pointer for a gesture of its own, a scroll: it pressed nothing.
  cancelled(pointerId: number): void {
    this.#down.delete(pointerId);
  }

  // The pointer went up at `x`, `y`, over the waiting control `control` or over none: whether it pressed a control that waits, and is told so.
  up(pointerId: number, control: object | null, x: number, y: number): boolean {
    const down = this.#down.get(pointerId);
    this.#down.delete(pointerId);
    return down !== undefined && control !== null && down.control === control && Math.hypot(x - down.x, y - down.y) <= PRESS_SLOP_PX;
  }
}
