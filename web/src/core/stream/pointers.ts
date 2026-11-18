// The pointers that are down on the stream's list (S5.7): while one is, the
// list holds its arrivals and keeps a row whose item left where it was. The
// screen tells this record of each pointer that comes down on the list and
// of each lift it hears, wherever on the page that is.
//
// A lift the page never hears must not leave the list holding (the screens'
// review, N7): the pill would stand, and a finger would count as down, until
// the screen was drawn anew. So, besides a lift and a cancel:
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
