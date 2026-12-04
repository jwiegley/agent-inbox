// hera's clock, as the page measures it (the lead's word of 2026-12-04).
//
// The page has one clock, the device's, and hera stamps what she sends with
// hers. Where the two differ, a time of hera's compared with the device's
// now reads wrong by as much: a hold's `due_at` on a device 6 s ahead is
// past when its 202 arrives, so the strip's Undo goes at once; on a device
// behind, the Undo is offered after hera has let the hold go. The page said
// nothing of a clock that differs until hera refused its signatures, at a
// minute (C4.3).
//
// So the engine measures the difference at each sync page that reaches
// hera's head (net/sync.ts, `#catchUp`), which carries hera's clock at her
// answer, `server_time`, in whole milliseconds. She stamped it at some
// moment between the request's sending and its answer's arrival, and the
// device's clock read between `sentMs` and `receivedMs` at that moment: so
// the device is ahead of hera by something in the interval from `sentMs -
// herasMs` to `receivedMs - herasMs`, which is as wide as the round trip.
// Of that interval the page takes the value NEAREST ZERO: all of what the
// measurement shows the clock to be off by, and nothing more. A clock that
// the measurement cannot show to be off is not moved, as the interval's
// middle would move it, by half a round trip most of which is the page's
// download; what is left uncorrected is less than one round trip.
//
// One measurement is held. A later one takes its place unless it is wider
// and still holds the value kept: then the narrower one knows more. One
// that excludes the value kept says that the device's clock was set
// meanwhile, and is taken whatever its width.
//
// It is read by `onDevice` and by nothing else: a time of hera's that is to
// be compared with the device's now is put on the device's clock there, and
// everything after it is the device's own arithmetic. Nothing that is drawn
// as a time of day goes through it: hera's 14:02 is drawn as 14:02.
//
// A difference of more than the signature's minute is never applied. hera
// refuses every signed call of such a device (`signature_stale`), a sync
// among them, and the page says that the clock differs: nothing of hers is
// then compared here at all, and a measurement that said so all the same, a
// clock set between a sync and a press, moves nothing.

// The most the device's clock may differ from hera's for her to take what it signs: C4.3's 60 s (the gateway's sigs.py, CREATED_WINDOW_S).
export const SIGNATURE_WINDOW_MS = 60_000;

// What one measurement says: the device's clock is ahead of hera's by something from `low` to `high`, milliseconds, negative for a clock that is behind;
// and `ahead`, the value of that interval nearest zero.
interface Measured { low: number; high: number; ahead: number }

export class HerasClock {
  #held: Measured | null = null;

  // A sync page that reached hera's head was asked for at `sentMs` and had arrived at `receivedMs`, both by the device's clock, and carries hera's
  // clock at her answer, `herasMs`. A call during which the device's clock was set back, and a time that is none, measure nothing.
  measured(sentMs: number, receivedMs: number, herasMs: number): void {
    if (!Number.isFinite(sentMs) || !Number.isFinite(herasMs) || !(receivedMs >= sentMs)) return;
    const low = sentMs - herasMs, high = receivedMs - herasMs;
    const held = this.#held;
    if (held !== null && high - low > held.high - held.low && held.ahead >= low && held.ahead <= high) return;
    this.#held = { low, high, ahead: low > 0 ? low : high < 0 ? high : 0 };
  }

  // `herasMs`, a time of hera's, on the device's clock: the moment at which the device's clock reads what hera's read then. As it is until a sync
  // has measured, and where the measured difference is beyond the signature's window.
  onDevice(herasMs: number): number {
    const ahead = this.#held?.ahead ?? 0;
    return Math.abs(ahead) > SIGNATURE_WINDOW_MS ? herasMs : herasMs + ahead;
  }
}
