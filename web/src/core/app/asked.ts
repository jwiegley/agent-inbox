// The one record of a question asked before an act (the design, section 8):
// what is asked about, the wait of its act, and its cover. The page asks
// three such questions, each as the look's one confirmation: before `D-n
// undo` (UndoAsked of history/screen.ts), before the approval of the router
// copy's head (ApproveAsked of health/reviewScreen.ts), and before a Reload
// that would drop what only memory holds (ReloadAsked of
// health/controls.ts). Each of the three is a record over this one, and
// adds what is its own: what may be asked about, what closes the question
// beside John, the question's words, and the act.
//
// The wait. A question opens in John's tap, over the very button that
// asked, and a hurried second press would confirm it: its act takes nothing
// for SETTLE_MS after the open (chat/still.ts's clock, one for each
// record), is drawn waiting meanwhile, and `confirm` refuses a press made
// then, whatever the drawing showed, and leaves the question standing.
// Cancel starts nothing and never waits.
//
// The cover. A sheet is a modal dialog, which the browser draws above the
// cover of a hidden page: the drawing that covers the root draws none, and
// lets go of the record's own question there, for good, so that none opens
// again by itself when the page is shown. While a question stands the
// record says so (`covers`), from the open itself, drawn yet or not: under
// it only Escape reaches the screen.
//
// An open and a close move `changes` on, by which a screen that reads it is
// drawn again; letting go in `drawn` changes no cell, since the drawing
// that asked is the one that draws without the question. What is held goes
// first and the listeners are told after; what a listener throws is handed
// to `onFault`, so that none stops an open, a close or a purge.
//
// A question held elsewhere. Reload's question is the watch's of updates to
// hold: one for the page, whichever screen asks, and whether to ask at all
// is the watch's to say. A record made over such a holder (`AskedHolder`)
// keeps nothing of its own and opens nothing: it reads what the holder says
// is asked, begins the wait at John's tap (`began`) and at its own making
// where a question stands already, never closes the question in a drawing,
// leaves the closing at a confirmation to the holder's own, and cancels by
// the holder's cancel. Such a question's opens and closes are its holder's
// to tell, and move no `changes`.
//
// Nothing here is kept beyond the page, and nothing asks hera.
import { BottomStill } from "../chat/still";
import { Cell } from "../observe";

// Who holds a question that is not the record's own: what it asks about
// now, null while it asks nothing; and its Cancel, which closes the question
// with nothing confirmed.
export interface AskedHolder<T> { asked(): T | null; cancel(): void }

// The question as a drawing shows it: what is asked about, and whether its act waits.
export interface AskedDrawn<T> { what: T; waits: boolean }

export class Asked<T> {
  // Counts the opens and the closes of the record's own question.
  readonly changes = new Cell(0);

  readonly #now: () => number;
  readonly #still: BottomStill;
  readonly #onFault: ((error: unknown) => void) | undefined;
  readonly #holder: AskedHolder<T> | null;
  // What the record's own question asks about; null while nothing is asked, and always for a question held elsewhere.
  #own: T | null = null;
  #gone = false;

  // `now` is the page's clock, in milliseconds since the epoch; `onFault` is
  // handed what a listener of `changes` throws, and what `fault` is handed;
  // `holder` is who holds the question where it is not the record's own. A
  // holder's question that stands already waits from now.
  constructor(now: () => number, onFault?: (error: unknown) => void, holder?: AskedHolder<T>) {
    this.#now = now;
    this.#still = new BottomStill(now);
    this.#onFault = onFault;
    this.#holder = holder ?? null;
    if (this.asked() !== null) this.#still.moved();
  }

  // Asks about `what`, in place of any question that stands; the act's wait
  // begins now. It says whether it asked: not once the screen has gone, and
  // not for a question held elsewhere, whose holder is the one to ask.
  ask(what: T): boolean {
    if (this.#gone || this.#holder !== null) return false;
    this.#own = what;
    this.#still.moved();
    this.#moved();
    return true;
  }

  // John's tap on the control that asks: the wait of the question it may
  // open begins now. `ask` begins it by itself; a record over a holder says
  // so here, as it asks the holder.
  began(): void {
    this.#still.moved();
  }

  // What is asked about now; null while nothing is.
  asked(): T | null {
    return this.#holder === null ? this.#own : this.#holder.asked();
  }

  // Whether the question stands over the screen. It says so from the open itself, drawn yet or not.
  covers(): boolean {
    return this.asked() !== null;
  }

  // Whether the question's act waits now.
  waits(): boolean {
    return this.asked() !== null && this.#still.waits();
  }

  // How long from now until the act's wait has had its time, when the screen is to be drawn again; null while it does not wait.
  waitsFor(): number | null {
    return this.waits() ? this.#still.until - this.#now() : null;
  }

  // What stands in a drawing, `hidden` while the page is hidden and the
  // root covered: the question, or null for none. Under the cover the
  // record's own question is let go of here, for good; one held elsewhere
  // is not drawn, and is its holder's to close.
  drawn(hidden: boolean): AskedDrawn<T> | null {
    if (hidden) this.#own = null;
    const what = hidden ? null : this.asked();
    return what === null ? null : { what, waits: this.#still.waits() };
  }

  // John confirmed: what he was asked about, for the act to be made on, and
  // the record's own question closes first, before anything is waited for,
  // so that a second press finds none asked; one held elsewhere is closed by
  // its holder's own confirmation. Null, with the question left standing,
  // while the act waits, and null with none asked.
  confirm(): T | null {
    const what = this.asked();
    if (what === null || this.#still.waits()) return null;
    this.#close();
    return what;
  }

  // Cancel, Escape, the scrim and the close button: the question closes and
  // nothing is confirmed. It says whether one stood.
  cancel(): boolean {
    if (this.#holder === null) return this.#close();
    const stood = this.#holder.asked() !== null;
    if (stood) this.#holder.cancel();
    return stood;
  }

  // The screen has gone: the record's own question goes with it, with no listener told, and nothing is asked again.
  gone(): void {
    this.#gone = true;
    this.#own = null;
  }

  // Hands `error` on, a record over this one's too: what its act rejects
  // with. What `onFault` throws in turn has nowhere further to go.
  fault(error: unknown): void {
    try {
      this.#onFault?.(error);
    } catch {
      // Nothing is left to tell.
    }
  }

  // Closes the record's own question, if one stands, and says whether one
  // did. What is held goes first, and the listeners are told after.
  #close(): boolean {
    if (this.#own === null) return false;
    this.#own = null;
    this.#moved();
    return true;
  }

  // Tells the listeners of an open or a close. What one throws is handed on, and whoever opened or closed goes on.
  #moved(): void {
    try {
      this.changes.set(this.changes.get() + 1);
    } catch (error) {
      this.fault(error);
    }
  }
}
