// The pointers that are down on the stream's list (S5.7; the screens'
// review, N7): the list holds its arrivals while one is, and a pointer whose
// lift the page never hears must not leave it holding. The tests are this
// plan's own.
import { describe, expect, it } from "vitest";
import { PointersDown } from "../../../src/core/stream/pointers";

describe("the pointers down on the list (N7)", () => {
  it("theListHoldsWhileAPointerIsDownAndLetsGoWhenTheLastIsLifted", () => {
    const pointers = new PointersDown();
    expect(pointers.any).toBe(false);
    pointers.down(7, "touch", true);
    pointers.down(8, "touch", false);
    expect(pointers.any).toBe(true);
    // A lift of a pointer that never came down on the list is none of its own.
    expect([pointers.up(99), pointers.any]).toEqual([false, true]);
    expect([pointers.up(7), pointers.any]).toEqual([true, true]);
    expect([pointers.up(8), pointers.any]).toEqual([true, false]);
    // A lift heard twice, as an up and then the capture it lost, is one lift.
    expect([pointers.up(8), pointers.any]).toEqual([false, false]);
  });

  // A touch whose end was lost never repeats its id: the list would hold
  // until the screen was drawn anew. A primary pointer is the only one of
  // its type that touches the screen, so one that comes down finds every
  // other of that type lifted, heard or not.
  it("aPrimaryPointerThatComesDownDropsTheStaleOnesOfItsType", () => {
    const pointers = new PointersDown();
    pointers.down(7, "touch", true);
    pointers.down(8, "touch", false);
    pointers.down(1, "mouse", true);
    // Both fingers' lifts were lost; a new first finger comes down.
    pointers.down(12, "touch", true);
    expect([pointers.up(7), pointers.up(8)]).toEqual([false, false]);
    expect(pointers.any).toBe(true);
    // The mouse is another type's, and was left; the finger's own lift and the mouse's let the list go.
    expect([pointers.up(12), pointers.any, pointers.up(1), pointers.any]).toEqual([true, true, true, false]);
    // A second finger beside the first drops nothing.
    pointers.down(20, "touch", true);
    pointers.down(21, "touch", false);
    expect([pointers.up(20), pointers.any, pointers.up(21), pointers.any]).toEqual([true, true, true, false]);
  });

  // The browser's own menu, asked for on a header, a group or a kept row,
  // swallows the mouse's lift. A finger that asks for a menu by a long press
  // is still down, and holds.
  it("theBrowsersMenuLetsAMouseGoAndLeavesAFinger", () => {
    const pointers = new PointersDown();
    pointers.down(1, "mouse", true);
    pointers.menuAsked();
    expect(pointers.any).toBe(false);
    pointers.down(1, "pen", true);
    pointers.down(7, "touch", true);
    pointers.menuAsked();
    expect([pointers.any, pointers.up(1), pointers.up(7), pointers.any]).toEqual([true, false, true, false]);
  });

  it("aWindowThatLosesTheFocusOrAPageThatIsHiddenLetsEveryPointerGo", () => {
    const pointers = new PointersDown();
    pointers.down(1, "mouse", true);
    pointers.down(7, "touch", true);
    pointers.lost();
    expect([pointers.any, pointers.up(1), pointers.up(7)]).toEqual([false, false, false]);
    pointers.lost();
    expect(pointers.any).toBe(false);
  });
});
