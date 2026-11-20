// The stillness of a chat's bottom (the pre-flight's D4): one clock for
// everything under the chat's list, so that a control there that starts a
// write takes nothing for SETTLE_MS after the bottom last moved. This
// client's own cases: the native screen has no such wait, and no Swift test
// names one.
import { describe, expect, it } from "vitest";
import { BottomStill } from "../../../src/core/chat/still";
import { SETTLE_MS } from "../../../src/core/settle";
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
