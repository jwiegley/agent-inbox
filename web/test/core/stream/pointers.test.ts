// The pointers that are down on the stream's list (S5.7; the screens'
// review, N7): the list holds its arrivals while one is, and a pointer whose
// lift the page never hears must not leave it holding. The tests are this
// plan's own.
import { describe, expect, it } from "vitest";
import { leftByHisHand, PointersDown } from "../../../src/core/stream/pointers";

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

// audit-60b, finding 1 (John, 2026-12-03: "If there is a button under my cursor, there should never, ever, be any way in which the content under
// that cursor can change without me explicitly changing it"). An engine tells the list that the mouse left it whenever what stands under the
// mouse is the list's no more, and so it does, with no move of his, when the page draws a sheet over the list. The screen took every such word
// for his leaving, and let go of what it kept under a mouse at rest: with the key map or the palette opened and shut, a live row stood under a
// mouse that had not moved. Whether he left is judged by where the mouse is, and never by what was drawn: inside the place the list shows, over
// something of the page, he has not.
describe("a mouse's leaving of the list, as an engine tells it (audit-60b)", () => {
  // The list shows itself from 100 to 335 down the window and from 0 to 390 across it.
  const shown = { left: 0, top: 100, right: 390, bottom: 335 };

  it("aMouseStillInsideWhatTheListShowsOverSomethingOfThePageHasNotLeftIt", () => {
    // A sheet came to stand under the mouse, which rests where it rested: at any point of the place, its left and top edges among them.
    expect(leftByHisHand({ x: 195, y: 217, onThePage: true }, shown)).toBe(false);
    expect(leftByHisHand({ x: 0, y: 100, onThePage: true }, shown)).toBe(false);
    expect(leftByHisHand({ x: 389.5, y: 334.5, onThePage: true }, shown)).toBe(false);
  });

  it("aMouseOutsideWhatTheListShowsOrOffThePageHasLeftItByHisHand", () => {
    // Over the page's heading, above the list; under it, on the foot; beside it, in the pane; and on the far edges themselves, which are not the list's.
    expect(leftByHisHand({ x: 195, y: 40, onThePage: true }, shown)).toBe(true);
    expect(leftByHisHand({ x: 195, y: 99.5, onThePage: true }, shown)).toBe(true);
    expect(leftByHisHand({ x: 195, y: 335, onThePage: true }, shown)).toBe(true);
    expect(leftByHisHand({ x: 390, y: 217, onThePage: true }, shown)).toBe(true);
    expect(leftByHisHand({ x: -1, y: 217, onThePage: true }, shown)).toBe(true);
    // Off the page, as when it leaves the window through the list's own edge: the engine names nothing it went to, wherever it says the mouse is.
    expect(leftByHisHand({ x: 195, y: 217, onThePage: false }, shown)).toBe(true);
    expect(leftByHisHand({ x: 2, y: 217, onThePage: false }, shown)).toBe(true);
    // A list that shows nothing of itself has no place to rest on.
    expect(leftByHisHand({ x: 195, y: 217, onThePage: true }, null)).toBe(true);
    // A point that is no number is no place.
    expect(leftByHisHand({ x: Number.NaN, y: 217, onThePage: true }, shown)).toBe(true);
  });
});
