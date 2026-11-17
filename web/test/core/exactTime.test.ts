// A time's exact form (the look-and-feel addendum, 5): the full local date
// and time with the weekday, which a time element carries as its title. Its
// parts are the engine's and its order is this module's own, so every engine
// and every locale of the browser read the same.
import { describe, expect, it } from "vitest";
import { exactTitle } from "../../src/core/exactTime";

describe("a time's exact form (5)", () => {
  it("aTimesExactFormIsTheSameInEveryEngine", () => {
    expect(exactTitle(1794090005123, "America/Los_Angeles")).toBe("Saturday 7 November 2026, 14:20:05");
    expect(exactTitle(1794090005123, "UTC")).toBe("Saturday 7 November 2026, 22:20:05");
    expect(exactTitle(1794090005123, "Asia/Kolkata")).toBe("Sunday 8 November 2026, 03:50:05");
    expect(exactTitle(1794096000000, "UTC")).toBe("Sunday 8 November 2026, 00:00:00");          // midnight reads 00, never 24
  });

  // The day is written without a leading zero and the clock's three fields
  // with one; the fraction of a second is dropped, never rounded up.
  it("theDayIsPlainAndTheClockIsTwoDigitsAFieldAndTheFractionIsDropped", () => {
    expect(exactTitle(Date.UTC(2026, 0, 3, 4, 5, 6, 999), "UTC")).toBe("Saturday 3 January 2026, 04:05:06");
    expect(exactTitle(Date.UTC(2026, 11, 31, 23, 59, 59, 999), "UTC")).toBe("Thursday 31 December 2026, 23:59:59");
    // The zone decides the day, the month and the year, and not the clock alone.
    expect(exactTitle(Date.UTC(2026, 11, 31, 23, 59, 59, 999), "Asia/Kolkata")).toBe("Friday 1 January 2027, 05:29:59");
  });

  // What is no moment, and what is no zone, has no such form: the engine's own refusal is thrown, and nothing is made up.
  it("whatIsNoMomentOrNoZoneIsRefused", () => {
    expect(() => exactTitle(Number.NaN, "UTC")).toThrow(RangeError);
    expect(() => exactTitle(1794090005123, "Nowhere/At_All")).toThrow(RangeError);
  });
});
