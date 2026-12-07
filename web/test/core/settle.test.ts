// The settle time, and the wait of a screen that has just come
// (src/core/settle.ts).
import { describe, expect, it } from "vitest";
import { Came, SETTLE_MS } from "../../src/core/settle";

describe("a screen that has just come", () => {
  // It takes no press for the settle time from its making, by the page's
  // clock, to the last millisecond; after that it takes one, for good; and a
  // clock set back ends the wait, so that it never lasts longer than its time.
  it("aScreenThatHasJustComeWaitsTheSettleTimeFromItsMakingAndNoLonger", () => {
    expect(SETTLE_MS).toBe(300);
    const clock = { at: 10_000 };
    const came = new Came(() => clock.at);
    const left = (at: number): number | null => {
      clock.at = at;
      return came.waitsFor();
    };
    expect([left(10_000), left(10_001), left(10_150), left(10_299)]).toEqual([300, 299, 150, 1]);
    expect([left(10_300), left(10_301), left(60_000)]).toEqual([null, null, null]);
    // The clock set back to before the screen's making: no wait, whatever is left by the numbers.
    expect([left(9_999), left(5_000)]).toEqual([null, null]);
    // Each screen has its own: one made later waits from its own making.
    clock.at = 20_000;
    const next = new Came(() => clock.at);
    expect([next.waitsFor(), came.waitsFor()]).toEqual([300, null]);
  });
});
