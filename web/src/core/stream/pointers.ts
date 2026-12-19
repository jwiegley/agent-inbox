// The pointers that are down on the stream's list (S5.7): while one is, the
// screen sweeps no row of what was from the list. The screen tells this
// record of each pointer that comes down on the list and of each lift it
// hears, wherever on the page that is.
//
// A lift the page never hears must not leave the list holding (the screens'
// review, N7): a finger would count as down until the screen was drawn anew.
// So, besides a lift and a cancel:
//
// - a primary pointer that comes down drops every other of its type: it is
//   the only one of that type that touches, so any other the record still
//   holds was lifted unheard. A touch's id never comes again, and would
//   otherwise hold for good;
// - the browser's own menu, asked for on the list, lets go every pointer
//   that is no touch: the menu swallows a mouse's lift. A finger that asked
//   for it by a long press is still down, and holds;
// - a window that loses the focus, and a page that is hidden, let every
//   pointer go: what is lifted from then on is lifted elsewhere.
export class PointersDown {
  // Each pointer that is down, by its id, with its type as the browser names it.
  readonly #down = new Map<number, string>();

  // Whether a pointer is down on the list.
  get any(): boolean {
    return this.#down.size > 0;
  }

  // The pointer `id`, of the type `type`, came down on the list; `primary`
  // says that it is the first of its type to touch.
  down(id: number, type: string, primary: boolean): void {
    if (primary) for (const [one, kind] of [...this.#down]) if (kind === type) this.#down.delete(one);
    this.#down.set(id, type);
  }

  // The pointer `id` was lifted or cancelled, or lost its capture: whether it
  // was down on the list until now.
  up(id: number): boolean {
    return this.#down.delete(id);
  }

  // The browser's own menu was asked for on the list: every pointer that is no touch is let go.
  menuAsked(): void {
    for (const [id, type] of [...this.#down]) if (type !== "touch") this.#down.delete(id);
  }

  // The window lost the focus, or the page was hidden: every pointer is let go.
  lost(): void {
    this.#down.clear();
  }
}

// A box in the window, in CSS pixels: its left and top edges are inside it, its right and bottom ones are not.
export interface Box { left: number; top: number; right: number; bottom: number }

// Whether a mouse that an engine says has left the list left it by his hand (audit-60b, finding 1; John, 2026-12-03:
// "If there is a button under my cursor, there should never, ever, be any way in which the content under that cursor
// can change without me explicitly changing it"). An engine tells the list that the mouse left it whenever what
// stands under the mouse is the list's no more, and that is so without any move of his where the page draws
// something over the list: a sheet, which is a dialog over the whole page, the key map's and the palette's among
// them; the cover of a page that is put away; a line laid over the list's scroller. Such a leaving is none of his:
// the mouse is where it was, over the place the list shows, and what stands there once the thing has gone must be
// what stood there. Read as his, it had the screen let go of the rows of what was over a mouse at rest and of the
// room the list held under it, and a live row stood under the mouse when the sheet was shut (in three engines, a
// press at rest then opened that row, or answered it).
//
// `to` is where the engine says the mouse is as it leaves, and whether it went to something of the page, an element,
// or to nothing, as when it leaves the window; `shown` is the box the list shows of itself in the window, null where
// it shows none. He left where the mouse went to nothing of the page, or is outside what the list shows; a mouse
// that is still inside what the list shows, over an element of the page, is under something drawn over the list.
export function leftByHisHand(to: { x: number; y: number; onThePage: boolean }, shown: Box | null): boolean {
  if (!to.onThePage || shown === null) return true;
  return !(to.x >= shown.left && to.x < shown.right && to.y >= shown.top && to.y < shown.bottom);
}
