// A press on a sheet's scrim (the polish wave's audit 2, row 8; the dialog
// guide's pointer pair, judged at the press's click and not at its lift:
// useModal.ts says why no browser is left to hear the scrim itself). A
// modal dialog's scrim is the dialog's own backdrop: a press on it is given
// to the dialog itself, at a place outside the dialog's box. The sheet
// closes by it only where the press came down there and was let go there:
// a text selection that is dragged out of a field and let go over the scrim
// ends in a click on the dialog too, at a place outside its box, since the
// browser gives a click to what holds both of its ends, and it must close
// nothing.
//
// Plain code, with no element in it: the hook that opens a sheet
// (useModal.ts) hands it each event's target and place and the dialog's box.

// Where a pointer's event happened, in the window.
export interface PressPoint { clientX: number; clientY: number }

// A box's edges, in the window.
export interface PressBox { left: number; right: number; top: number; bottom: number }

// Whether `at` is outside `box`, past any of its edges. A measure that is no number is outside nothing.
export function outsideBox(at: PressPoint, box: PressBox): boolean {
  if (![at.clientX, at.clientY, box.left, box.right, box.top, box.bottom].every((one) => Number.isFinite(one))) return false;
  return at.clientX < box.left || at.clientX > box.right || at.clientY < box.top || at.clientY > box.bottom;
}

// One sheet's presses on its scrim, each judged alone.
export class ScrimPress {
  // Whether the pointer that is down came down on the scrim.
  #onScrim = false;

  // A pointer came down: on the dialog itself or on something in it, at `at`, the dialog's box being `box`.
  down(onDialog: boolean, at: PressPoint, box: PressBox): void {
    this.#onScrim = onDialog && outsideBox(at, box);
  }

  // The click that ends the press: whether it closes the sheet, which it
  // does where the press came down on the scrim and the click is on the
  // scrim too. The press is spent either way.
  click(onDialog: boolean, at: PressPoint, box: PressBox): boolean {
    const closes = this.#onScrim && onDialog && outsideBox(at, box);
    this.#onScrim = false;
    return closes;
  }
}
