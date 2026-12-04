// The stillness of a chat's bottom (the pre-flight's D4): one clock for
// everything under the chat's list, so that a control there that starts a
// write takes nothing for SETTLE_MS after the bottom last moved by his own
// act, and for REST_MS after it moved by no act of his (J139). This
// client's own cases: the native screen has no such wait, and no Swift test
// names one.
import { describe, expect, it } from "vitest";
import { BottomStill } from "../../../src/core/chat/still";
import { SETTLE_MS } from "../../../src/core/settle";
import { REST_MS } from "../../../src/core/stream/stillness";
import { T0 } from "../../support/keys";

describe("the stillness of a chat's bottom", () => {
  it("nothingWaitsBeforeTheBottomHasMoved", () => {
    const still = new BottomStill(() => T0);
    expect(still.waits()).toBe(false);
    expect(still.until).toBeLessThan(T0);
  });

  it("aMoveBeginsAWaitOfTheSettleTime", () => {
    let now = T0;
    const still = new BottomStill(() => now);
    still.moved();
    expect([still.waits(), still.until]).toEqual([true, T0 + SETTLE_MS]);
    now = T0 + SETTLE_MS - 1;
    expect(still.waits()).toBe(true);
    now = T0 + SETTLE_MS;
    expect(still.waits()).toBe(false);
    expect(SETTLE_MS).toBe(300);
  });

  it("aSecondMoveBeginsTheWaitAnew", () => {
    let now = T0;
    const still = new BottomStill(() => now);
    still.moved();
    now = T0 + 200;
    still.moved();
    expect(still.until).toBe(T0 + 200 + SETTLE_MS);
    now = T0 + SETTLE_MS;
    expect(still.waits()).toBe(true);
    now = T0 + 200 + SETTLE_MS;
    expect(still.waits()).toBe(false);
  });

  // J139, as the stream's list and the item's screen keep it (the lead's word of 2026-12-04 for a chat's bottom): a move that came by no act of his is
  // waited out for the rest time, 600 ms, and one that his own act made for the settle time, 300 ms.
  it("aMoveThatCameByNoActOfHisBeginsAWaitOfTheRestTime", () => {
    let now = T0;
    const still = new BottomStill(() => now);
    still.moved(true);
    expect([still.waits(), still.until]).toEqual([true, T0 + REST_MS]);
    now = T0 + SETTLE_MS;
    expect(still.waits()).toBe(true);
    now = T0 + REST_MS - 1;
    expect(still.waits()).toBe(true);
    now = T0 + REST_MS;
    expect(still.waits()).toBe(false);
    expect([SETTLE_MS, REST_MS]).toEqual([300, 600]);
    // Said to be his own, and said of nothing, a move waits the settle time.
    still.moved(false);
    expect(still.until).toBe(T0 + REST_MS + SETTLE_MS);
    now = T0 + 5_000;
    still.moved();
    expect(still.until).toBe(T0 + 5_000 + SETTLE_MS);
  });

  it("aMoveNeverShortensAWaitThatStands", () => {
    let now = T0;
    const still = new BottomStill(() => now);
    // hera's word moved the bottom, and 100 ms later his own act does: the wait runs to the rest time's end still, and not to his settle time's.
    still.moved(true);
    now = T0 + 100;
    still.moved();
    expect(still.until).toBe(T0 + REST_MS);
    now = T0 + 100 + SETTLE_MS;
    expect(still.waits()).toBe(true);
    now = T0 + REST_MS;
    expect(still.waits()).toBe(false);
    // His own act first, and hera's word 100 ms later: the rest time from her word.
    now = T0 + 10_000;
    still.moved();
    now = T0 + 10_100;
    still.moved(true);
    expect(still.until).toBe(T0 + 10_100 + REST_MS);
    // And his own act late in a rest time begins his settle time, which ends after it.
    now = T0 + 20_000;
    still.moved(true);
    now = T0 + 20_500;
    still.moved();
    expect(still.until).toBe(T0 + 20_500 + SETTLE_MS);
  });

  it("aClockSetBackInARestTimeBeginsItAnewAndItLastsNoLongerThanItself", () => {
    let now = T0;
    const still = new BottomStill(() => now);
    still.moved(true);
    now = T0 - 60_000;
    expect([still.waits(), still.until]).toEqual([true, T0 - 60_000 + REST_MS]);
    now = T0 - 60_000 + REST_MS;
    expect(still.waits()).toBe(false);
  });

  // A clock that reads before the move was set back: the wait begins anew from what it reads, and never lasts longer than its time.
  it("aClockSetBackBeginsTheWaitAnew", () => {
    let now = T0;
    const still = new BottomStill(() => now);
    still.moved();
    now = T0 - 60_000;
    expect([still.waits(), still.until]).toEqual([true, T0 - 60_000 + SETTLE_MS]);
    now = T0 - 60_000 + SETTLE_MS;
    expect(still.waits()).toBe(false);
  });

  it("whoeverWatchesIsToldOfEachMoveUntilItEndsTheWatch", () => {
    const still = new BottomStill(() => T0);
    const told: string[] = [];
    const endFirst = still.watch(() => told.push("first"));
    still.watch(() => told.push("second"));
    still.moved();
    expect(told).toEqual(["first", "second"]);
    endFirst();
    still.moved();
    expect(told).toEqual(["first", "second", "second"]);
    // Reading the wait tells nobody.
    still.waits();
    expect(told).toHaveLength(3);
  });
});
