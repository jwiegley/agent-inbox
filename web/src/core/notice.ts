// The notice line's rules (the look-and-feel addendum, 4.9): one passing
// line for what belongs to no single thing on screen. A notice stays until
// the next replaces it, and none is queued behind another. One in the success
// tone lapses four seconds after it was shown, and only if it is still the
// notice shown then; the same words shown again are another notice, with
// four seconds of their own. One tied to a condition goes when the condition
// ends, unless a newer one replaced it. A refusal's line is given to `show`
// as the gateway wrote it.
//
// The notice and the undo strip stand in the one row of the foot band (J95),
// and the strip's Undo is never covered (the coordinator's ruling of
// 2026-12-01: "the strip wins"). While a strip offers its Undo the board
// gives way (`yieldTo`): it shows nothing, and the notice it had, or the one
// it is given meanwhile, waits. When the Undo has gone the notice that
// waits is shown, a success for four seconds of its own from then. One
// notice waits at the most, the latest, as one is shown at the most; a
// condition that ends while its notice waits takes it away unseen.
//
// And the board gives way to a sheet in the same way (the polish wave's
// audit 1, row 13; the guide's rule that no passing line is shown behind a
// modal dialog): while a sheet stands over the page its scrim lies over the
// band, and a notice shown there would have its time unseen. So the notice
// waits while either stands, the strip's Undo or a sheet, and is shown once
// neither does. The waiting is one rule for both.
//
// What is never given to the board is every caller's rule (12.2): an outcome
// that has a home (the strip, a message's delivery line, a field's status
// line) is drawn there, and not repeated here.
import { Cell } from "./observe";

// The strip's three: `neutral` in the text's colour, `success` in the ok's, `warning` in the attention's.
export type Tone = "neutral" | "success" | "warning";

// What the line shows: `text` is null while there is no notice, and the tone is then `neutral`.
export interface NoticeView { text: string | null; tone: Tone }

// How long a notice in the success tone is shown.
export const SUCCESS_LAPSE_MS = 4_000;

// The view while there is no notice.
const NONE: NoticeView = { text: null, tone: "neutral" };

export class NoticeBoard {
  // The notice shown. Each notice is a view of its own, so that the one shown is told from another of the same words.
  readonly view = new Cell<NoticeView>(NONE);
  readonly #setTimeout: (fn: () => void, ms: number) => unknown;
  readonly #clearTimeout: (id: unknown) => void;
  // The timer of the success shown, while there is one.
  #lapse: { readonly id: unknown } | null = null;
  // What the board gives way to now, the strip's Undo and a sheet over the page; whether it gives way, which is to either; and the notice that waits meanwhile.
  #undo = false;
  #sheet = false;
  #yielding = false;
  #waiting: NoticeView | null = null;

  constructor(deps: { setTimeout: (fn: () => void, ms: number) => unknown; clearTimeout: (id: unknown) => void }) {
    this.#setTimeout = deps.setTimeout;
    this.#clearTimeout = deps.clearTimeout;
  }

  // Shows a notice in place of whatever is shown.
  show(text: string, tone: Tone): void {
    this.#put(text, tone);
  }

  // Shows a notice tied to a condition. The function returned ends the
  // condition: it removes the notice, and only if it is still the one shown.
  showWhile(text: string, tone: Tone): () => void {
    const shown = this.#put(text, tone);
    return () => this.#remove(shown);
  }

  // Removes whatever is shown, and whatever waits.
  clear(): void {
    this.#waiting = null;
    this.#replace(NONE);
  }

  // The strip offers its Undo, `on`, or offers it no more; or, with `to`
  // given as `sheet`, a sheet stands over the page or stands no more. While
  // either does the board shows nothing, and the notice it showed waits
  // with whatever it is given; once neither does, the notice that waits is
  // shown, as a notice just given.
  yieldTo(on: boolean, to: "undo" | "sheet" = "undo"): void {
    if (to === "sheet") this.#sheet = on;
    else this.#undo = on;
    this.#giveWay(this.#undo || this.#sheet);
  }

  // The board gives way, `on`, or gives way no more.
  #giveWay(on: boolean): void {
    if (on === this.#yielding) return;
    this.#yielding = on;
    if (on) {
      const shown = this.view.get();
      if (shown.text === null) return;
      this.#waiting = shown;
      this.#replace(NONE);
      return;
    }
    const waited = this.#waiting;
    this.#waiting = null;
    if (waited !== null) this.#shows(waited);
  }

  // Puts a notice in place of whatever is shown, or of whatever waits while the board gives way, and gives the view it is shown as.
  #put(text: string, tone: Tone): NoticeView {
    const shown: NoticeView = { text, tone };
    if (this.#yielding) this.#waiting = shown;
    else this.#shows(shown);
    return shown;
  }

  // Shows `shown` in place of whatever is shown; a success lapses four seconds from now.
  #shows(shown: NoticeView): void {
    this.#replace(shown);
    if (shown.tone === "success") this.#lapse = { id: this.#setTimeout(() => this.#remove(shown), SUCCESS_LAPSE_MS) };
  }

  // Removes `shown` if it is still the notice shown, or the one that waits;
  // a newer one stays. A success that lapses is removed by its own timer,
  // which has run by then.
  #remove(shown: NoticeView): void {
    if (this.#waiting === shown) this.#waiting = null;
    if (this.view.get() === shown) this.#replace(NONE);
  }

  // The one place the view changes. What was shown takes its timer with it, so that none outlives its notice.
  #replace(next: NoticeView): void {
    if (this.#lapse !== null) {
      this.#clearTimeout(this.#lapse.id);
      this.#lapse = null;
    }
    this.view.set(next);
  }
}
