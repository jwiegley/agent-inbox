// When Positron text is dropped for want of input (the design's section 8):
// the Mac's idle purge of the native app, here on every device. The page asks
// `due` at its one-second tick and purges when it says so; a page that is
// hidden purges without asking.

// How long the page keeps Positron text with no key or pointer input.
export const IDLE_PURGE_MS = 600_000;

export class IdlePurge {
  // When John last touched the page, a key or a pointer.
  #lastInputMs: number;
  // Whether the purge of this idle spell has been given already.
  #given = false;

  // `nowMs` is when the page began, which counts as its first input.
  constructor(nowMs: number) {
    this.#lastInputMs = nowMs;
  }

  // A key or a pointer input at `nowMs`: the ten minutes begin again.
  noteInput(nowMs: number): void {
    this.#lastInputMs = nowMs;
    this.#given = false;
  }

  // Whether the purge is due at `nowMs`: true once, when IDLE_PURGE_MS have
  // passed since the last input, and false again until the next input, so
  // that an idle page purges once and not at every tick. The time is measured
  // either way, as the rows' pace is: a clock set back holds the purge for
  // less than twice the ten minutes, never for as long as it went back.
  due(nowMs: number): boolean {
    if (this.#given || Math.abs(nowMs - this.#lastInputMs) < IDLE_PURGE_MS) return false;
    this.#given = true;
    return true;
  }
}
