// How long a screen's controls wait once what they would act on has taken
// another's place on it: an item that follows the one answered on the item's
// screen, and an answer not sent that moves up under the finger in its
// review. It covers the bounce of a switch and the second tap of a hurried
// double tap; the stream's list, whose rows a mouse's double click reaches,
// keeps longer times of its own (stream/stillness.ts).
export const SETTLE_MS = 300;

// A screen that has just come where another stood, and its wait (J117,
// J139; John's rule that nothing he did not aim at takes his press). A side
// screen of the Fleet, a session's detail, a steward's or a topic, comes at
// his press on a row, and since the Fleet's list has both columns from 700
// (app/layout.ts, `fullPane`) it comes where the pointer is when he pressed
// far along the row; in one column it has always come under the finger. For
// SETTLE_MS from its making, by the page's clock `now`, the screen takes no
// press at all: the second click of a double click meets no link, no Back
// and no control of it. A clock set back ends the wait, so that it never
// lasts longer than its time.
export class Came {
  readonly #now: () => number;
  readonly #at: number;

  constructor(now: () => number) {
    this.#now = now;
    this.#at = now();
  }

  // How long until the screen takes a press, in milliseconds; null once it does.
  waitsFor(): number | null {
    const left = this.#at + SETTLE_MS - this.#now();
    return left > 0 && left <= SETTLE_MS ? left : null;
  }
}
