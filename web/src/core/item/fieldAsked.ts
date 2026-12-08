// The field of a typed answer, asked for from the list (J189, CC-166). A
// question that only John's words answer has Reply on its row and R on the
// keyboard, each of which opens the item's screen with the field of his
// answer ready: holding the focus, so that he types at once. The list says
// which item's field was asked for (`ask`), and the item's screen, once it
// draws that item's field, takes the word (`take`) and gives the field the
// focus. The word is for one item and is taken once: a screen that opens
// another item takes nothing and leaves it, a later asking replaces it, a
// screen that ceases to show the item without having taken it lets it go
// (`forget`), and
// an item opened by its row's own control, by Return or by a link asks for
// nothing, so that the keys of its screen stay keys.
import { Cell } from "../observe";

export class FieldAsked {
  // Counts the askings, for a screen that already shows the item to draw again at one and take the word.
  readonly asked = new Cell<number>(0);
  #id: string | null = null;

  // The field of the item `id` is asked for.
  ask(id: string): void {
    this.#id = id;
    this.asked.set(this.asked.get() + 1);
  }

  // Whether the field of the item `id` was asked for and not yet given: true once, and the word is spent.
  take(id: string): boolean {
    if (this.#id !== id) return false;
    this.#id = null;
    return true;
  }

  // The screen shows the item `id` no longer: a word for its field that was never taken is spent. Another item's stays.
  forget(id: string): void {
    if (this.#id === id) this.#id = null;
  }
}
