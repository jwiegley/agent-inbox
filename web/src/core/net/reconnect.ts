// How long the client waits before it opens a dropped stream again (C2.4, the
// design's 7.4): 1, 2, 4, 8 and 16 s, then every 30 s, and 1 s again after a
// stream that lived 60 s or more. The caller syncs before it reopens.

// The delays that climb, in order, and the one that repeats after them.
const CLIMB_MS: readonly number[] = [1_000, 2_000, 4_000, 8_000, 16_000];
const LAST_MS = 30_000;
// How long a stream must have lived for the delays to start again from the first.
const RESET_AFTER_MS = 60_000;

export class ReconnectPolicy {
  // How many waits there have been since the delays last started from the first.
  private waits = 0;

  // The wait before the next attempt. `streamLivedMs` is how long the stream
  // that just ended was open, or null when none opened because the sync or the
  // stream's request failed; a null or a shorter life goes on to the next delay.
  delayMs(streamLivedMs: number | null): number {
    if (streamLivedMs !== null && streamLivedMs >= RESET_AFTER_MS) this.waits = 0;
    const delay = CLIMB_MS[this.waits] ?? LAST_MS;
    this.waits = Math.min(this.waits + 1, CLIMB_MS.length);
    return delay;
  }
}
