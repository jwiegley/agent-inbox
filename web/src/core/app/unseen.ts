// Whether a page may be drawn anew under John (the watch of updates asks it
// before a tab reloads by itself, app/update.ts, since a reload draws the
// page anew). Two rulings of his say when.
//
// He cannot have a pointer on the page (his ruling of 2026-12-03: "If there
// is a button under my cursor, there should never, ever, be any way in which
// the content under that cursor can change without me explicitly changing
// it"). He cannot while the page is hidden: a tab in the background, a
// window put away, a phone's app left for another. And he cannot yet in the
// moment after it was shown again: the page a browser suspended while it was
// hidden hears of nothing until it is shown, and what he then comes to is to
// be the build hera serves, as a fresh open would be (J94). That moment ends
// at his first input, of any kind, a pointer that only moves over the page
// among them, and SHOWN_GRACE_MS after the showing at the latest, whichever
// comes first: from then on he may be about to press what he sees. And it
// is no such moment at all while a pointer rests on the page, which the
// browser can say of a mouse though it has not moved (`rests`): what is
// under it is not to change.
//
// A page that was loaded in front has the same moment after its load: it
// has only just been drawn, and where the index it was loaded from was a
// worker's kept one, an earlier build's, as it is when hera does not answer
// a navigation in time (sw/handlers.ts), what he opened is to be the build
// hera serves all the same.
//
// Or he has left the page alone (J209, his choice of 2026-12-09, after a
// fix that was served never reached the tab he had in front: shown, it
// reloaded for nothing by itself, and ran a build four hours old). A page
// that is shown, and has had no input of his for IDLE_RELOAD_MS, counts as
// one he is not at: no key, no press, no text into a field, no pointer that
// moved, no wheel and no touch (EVERY_INPUT of ports.ts). The time is
// counted from the last of them, and from the page's load and its last
// showing where those are later, each of which is his own act: so a page he
// has just come back to is given the whole of it again, and the moment
// after a showing is the only one in which a page he has just been shown
// may be drawn anew. A pointer that rests on the page is no input, and
// keeps nothing here: he was told that a page he reads without touching it
// can be drawn anew under his eyes, once for a release, and chose that for
// fixes that reach him by themselves. The time is this rule's own, and no
// other idle spell of the page's.
//
// Nothing here is kept beyond the page, and nothing asks hera.

// How long after a hidden page was shown again it may still reload by
// itself, where no input of John's came first: the time a look at hera's
// build list is given to answer a phone that has just woken.
export const SHOWN_GRACE_MS = 1_000;

// For how long a page that is shown must have had no input of John's before
// it may reload by itself (J209): two minutes by the page's clock.
export const IDLE_RELOAD_MS = 120_000;

export class Unseen {
  readonly #now: () => number;
  readonly #rests: () => boolean;
  // The page is hidden, as far as it was told; true until `began`.
  #hidden = true;
  // When the page was shown again, by the page's clock, while that moment lasts; null outside it.
  #shownAt: number | null = null;
  // When John was last at the page, by the page's clock: its load, its last showing, or his last input, whichever is the latest.
  #since: number;

  // `now` is the page's clock, in milliseconds since the epoch; `rests`
  // says whether a pointer rests on the page now, as far as the browser can
  // tell, and is asked only of a page that is shown.
  constructor(now: () => number, rests: () => boolean = () => false) {
    this.#now = now;
    this.#rests = rests;
    this.#since = now();
  }

  // The page's start: whether it was loaded in front. A page loaded in front has its moment from now, as one that was shown again.
  began(visible: boolean): void {
    this.#hidden = !visible;
    this.#shownAt = visible ? this.#now() : null;
    this.#since = this.#now();
  }

  // The page's visibility changed. Shown after it was hidden, its moment begins now, and so does the time he may leave it alone for; told again what it was told last, nothing changes.
  setVisible(visible: boolean): void {
    if (visible === !this.#hidden) return;
    this.#hidden = !visible;
    this.#shownAt = visible ? this.#now() : null;
    if (visible) this.#since = this.#now();
  }

  // An input of John's, of any kind: the moment after a showing is over, and the time he has left the page alone for begins anew.
  input(): void {
    this.#shownAt = null;
    this.#since = this.#now();
  }

  // Whether the page may be drawn anew under him now: he cannot have a
  // pointer on it, or he has left it alone for IDLE_RELOAD_MS. A clock that
  // was set back since the showing ends the moment after it, and so does a
  // pointer found resting on the page; a clock that was set back since he
  // was last at the page begins the time he has left it alone for anew.
  now(): boolean {
    if (this.#hidden) return true;
    if (this.#shownAt !== null) {
      const since = this.#now() - this.#shownAt;
      if (since >= 0 && since < SHOWN_GRACE_MS && !this.#rests()) return true;
      this.#shownAt = null;
    }
    const alone = this.#now() - this.#since;
    if (alone < 0) this.#since = this.#now();
    return alone >= IDLE_RELOAD_MS;
  }

  // When a page that is shown will have been left alone long enough, by the page's clock, as things stand; null for a hidden page, which waits for nothing.
  aloneAt(): number | null {
    return this.#hidden ? null : this.#since + IDLE_RELOAD_MS;
  }
}
