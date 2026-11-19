// How long hera holds each write before it takes effect, so that John can
// undo it (S6.6, C3.1, CC-17). HoldPolicy of the native app, carried.

// The `hold_ms` a write carries: the setting's `seconds`, clamped to 0 to 5,
// times 1,000, doubled while `doubled`, and at most 10,000, the most hera
// takes. `doubled` is the setting `Double the hold` (E17), which stands where
// the native app asks whether VoiceOver runs: a page cannot ask whether a
// screen reader does, so John says.
export function holdMs(seconds: number, doubled: boolean): number {
  const ms = Math.min(Math.max(seconds, 0), 5) * 1000;
  return Math.min(doubled ? ms * 2 : ms, 10_000);
}
