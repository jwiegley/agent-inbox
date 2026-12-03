// Whether John cannot have a pointer on the page (his ruling of 2026-12-03:
// "If there is a button under my cursor, there should never, ever, be any way
// in which the content under that cursor can change without me explicitly
// changing it"), which is what the watch of updates asks before a tab
// reloads by itself (app/update.ts), since a reload draws the page anew.
//
// He cannot while the page is hidden: a tab in the background, a window put
// away, a phone's app left for another. And he cannot yet in the moment
// after it was shown again: the page a browser suspended while it was hidden
// hears of nothing until it is shown, and what he then comes to is to be the
// build hera serves, as a fresh open would be (J94). That moment ends at his
// first input, of any kind, a pointer that only moves over the page among
// them, and SHOWN_GRACE_MS after the showing at the latest, whichever comes
// first: from then on he may be about to press what he sees. And it is no
// such moment at all while a pointer rests on the page, which the browser
// can say of a mouse though it has not moved (`rests`): what is under it is
// not to change.
//
// A page that was loaded in front has the same moment after its load: it
// has only just been drawn, and where the index it was loaded from was a
// worker's kept one, an earlier build's, as it is when hera does not answer
// a navigation in time (sw/handlers.ts), what he opened is to be the build
// hera serves all the same.
//
// Nothing here is kept beyond the page, and nothing asks hera.

// How long after a hidden page was shown again it may still reload by
// itself, where no input of John's came first: the time a look at hera's
// build list is given to answer a phone that has just woken.
export const SHOWN_GRACE_MS = 1_000;

export class Unseen {
  readonly #now: () => number;
  readonly #rests: () => boolean;
  // The page is hidden, as far as it was told; true until `began`.
  #hidden = true;
  // When the page was shown again, by the page's clock, while that moment lasts; null outside it.
  #shownAt: number | null = null;

  // `now` is the page's clock, in milliseconds since the epoch; `rests`
  // says whether a pointer rests on the page now, as far as the browser can
  // tell, and is asked only of a page that is shown.
  constructor(now: () => number, rests: () => boolean = () => false) {
    this.#now = now;
    this.#rests = rests;
  }

  // The page's start: whether it was loaded in front. A page loaded in front has its moment from now, as one that was shown again.
  began(visible: boolean): void {
    this.#hidden = !visible;
    this.#shownAt = visible ? this.#now() : null;
  }

  // The page's visibility changed. Shown after it was hidden, its moment begins now; told again what it was told last, nothing changes.
  setVisible(visible: boolean): void {
    if (visible === !this.#hidden) return;
    this.#hidden = !visible;
    this.#shownAt = visible ? this.#now() : null;
  }

  // An input of John's, of any kind: the moment after a showing is over.
  input(): void {
    this.#shownAt = null;
  }

  // Whether John cannot have a pointer on the page now. A clock that was set back since the showing ends the moment, and so does a pointer found resting on the page.
  now(): boolean {
    if (this.#hidden) return true;
    if (this.#shownAt === null) return false;
    const since = this.#now() - this.#shownAt;
    if (since >= 0 && since < SHOWN_GRACE_MS && !this.#rests()) return true;
    this.#shownAt = null;
    return false;
  }
}
