// What a pane's Copy says of the copy it made (John's decision J46 of
// 2026-11-22; the contracts' C11.7): `Copied` in the button's place for
// about 2 seconds after a copy the browser took, and `Could not copy.` after
// one it refused or could not make. Before that the button said nothing
// either way (W4's ruling X16, which built nothing), and a copy the browser
// refused, as it does on an origin that is not secure or without a tap of
// John's, looked like one that worked.
//
// This record decides the word and for how long, on the page's clock; the
// pane's screen (PaneScreen.tsx) reads `label()` in its drawing, draws again
// when `changes` moves and once more when `saysFor()` has passed, and holds
// no rule. The record is in memory only and holds no text: it is handed the
// write to run, never what is copied, and keeps one outcome and its time.
// `Copy id` on a row, an item and a chat says the same two words on the
// page's notice line for about 2 seconds, by the same two outcomes (John's
// decision J62 of 2026-11-24): that rule is copyId of core/app/copyId.ts.
import * as L from "../lines";
import { Cell } from "../observe";

// How long the word stands in the button's place.
export const COPY_SAID_MS = 2_000;

export class CopySaid {
  // Moved at each outcome that is kept: the screen draws again at each change.
  readonly changes = new Cell<number>(0);

  readonly #now: () => number;
  readonly #onFault: ((error: unknown) => void) | undefined;
  // How many copies were asked: the last one's number is the only one whose outcome is kept.
  #asked = 0;
  // What became of the latest copy that has ended, and when it ended; null while no word is said.
  #said: { took: boolean; at: number } | null = null;
  // Whether the screen went: nothing is kept from then on.
  #gone = false;

  // `now` is the page's clock, in milliseconds since the epoch; `onFault` is
  // handed what a listener of `changes` throws.
  constructor(now: () => number, onFault?: (error: unknown) => void) {
    this.#now = now;
    this.#onFault = onFault;
  }

  // A press on Copy: `write` makes the copy and answers whether the browser
  // took it (copyText of ports.ts). Its outcome is kept with the time it
  // came, and the word is said from then: but only the outcome of the latest
  // copy asked, so that an earlier one that ends later changes nothing, and
  // none once the screen went. A write that rejects, or throws, is a copy
  // that could not be made, and says so; nothing is thrown to the press.
  async copy(write: () => Promise<boolean>): Promise<void> {
    this.#asked += 1;
    const mine = this.#asked;
    let took: boolean;
    try {
      took = await write();
    } catch {
      took = false;
    }
    if (this.#gone || mine !== this.#asked) return;
    this.#said = { took, at: this.#now() };
    try {
      this.changes.set(this.changes.get() + 1);
    } catch (error) {
      this.#fault(error);
    }
  }

  // What the button reads now: the word of the last outcome while it has
  // its time, and `Copy` otherwise.
  label(): string {
    const said = this.#standing();
    return said === null ? L.copy : said.took ? L.copied : L.couldNotCopy;
  }

  // How long from now until the word has had its time, when the screen is to be drawn again; null while none is said.
  saysFor(): number | null {
    const said = this.#standing();
    return said === null ? null : COPY_SAID_MS - (this.#now() - said.at);
  }

  // The screen went: everything is forgotten, and no outcome is kept from here on.
  gone(): void {
    this.#gone = true;
    this.#said = null;
  }

  // The outcome whose word stands now: one that came no longer than
  // COPY_SAID_MS ago, and not after now. One that has had its time is
  // forgotten here, and so is one under a clock that was set back to before
  // it came: the button reads `Copy`, and the word does not come again when
  // the clock reaches that time a second time.
  #standing(): { took: boolean; at: number } | null {
    const said = this.#said;
    if (said === null) return null;
    const since = this.#now() - said.at;
    if (since >= 0 && since < COPY_SAID_MS) return said;
    this.#said = null;
    return null;
  }

  // Hands `error` on. What `onFault` throws in turn has nowhere further to go.
  #fault(error: unknown): void {
    try {
      this.#onFault?.(error);
    } catch {
      // Nothing is left to tell.
    }
  }
}
