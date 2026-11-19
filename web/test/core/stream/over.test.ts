// What stands over the stream's list (S5.5, S5.6, S9.5; the design, section
// 8; the screens' review, U18): the filter, the review of the answers not
// sent, and the menu of a row. The record is core's (stream/over.ts); the
// screen opens and shuts them there and draws what it says. The tests are
// this plan's own.
import { describe, expect, it } from "vitest";
import { focusGoesBack, StreamOver } from "../../../src/core/stream/over";

// A record over rows whose versions have moved as `moves` says, by item id; a row that is not drawn is not in it.
function overOf(moves: Map<string, number>): { over: StreamOver; changes: () => number } {
  const over = new StreamOver((id) => moves.get(id) ?? null);
  let changes = 0;
  over.changes.subscribe(() => { changes += 1; });
  return { over, changes: () => changes };
}

describe("what stands over the list", () => {
  const A = "qna:2b3b5c56de32", B = "qna:9f3c0d1e2a4b";

  // One thing stands over the list at a time, and each open or shut draws the screen again.
  it("oneThingStandsOverTheListAtATimeAndItCoversIt", () => {
    const { over, changes } = overOf(new Map([[A, 0], [B, 0]]));
    expect([over.covers(), over.drawn(false, "two"), changes()]).toEqual([false, { filter: false, review: false, menu: null }, 0]);
    // The filter's button opens it, and shuts it.
    expect([over.toggleFilter(), over.covers(), over.drawn(false, "two"), changes()]).toEqual([true, true, { filter: true, review: false, menu: null }, 1]);
    expect([over.toggleFilter(), over.covers(), over.drawn(false, "two")]).toEqual([false, false, { filter: false, review: false, menu: null }]);
    // A row's menu opens in place of the filter; the same row's More shuts it, and another row's opens that row's. Each draws the screen again: the
    // menu covers the list from its open, and without the drawing it would not be shown.
    over.toggleFilter();
    let before = changes();
    expect([over.toggleMenu(A, 0), over.covers(), over.drawn(false, "two"), changes()]).toEqual([true, true, { filter: false, review: false, menu: A }, before + 1]);
    expect([over.toggleMenu(B, 0), over.drawn(false, "two"), changes()]).toEqual([true, { filter: false, review: false, menu: B }, before + 2]);
    expect([over.toggleMenu(B, 0), over.covers(), over.drawn(false, "two"), changes()]).toEqual([false, false, { filter: false, review: false, menu: null }, before + 3]);
    // The review opens in place of a menu, and draws the screen again.
    over.toggleMenu(A, 0);
    before = changes();
    over.review();
    expect([over.covers(), over.drawn(false, "two"), changes()]).toEqual([true, { filter: false, review: true, menu: null }, before + 1]);
    // The filter opens in place of the review, and in place of a row's menu: never beside either.
    expect([over.toggleFilter(), over.covers(), over.drawn(false, "two"), changes()]).toEqual([true, true, { filter: true, review: false, menu: null }, before + 2]);
    over.toggleMenu(B, 0);
    expect([over.toggleFilter(), over.covers(), over.drawn(false, "two")]).toEqual([true, true, { filter: true, review: false, menu: null }]);
    before = changes();
    over.shut();
    expect([over.covers(), over.drawn(false, "two"), changes()]).toEqual([false, { filter: false, review: false, menu: null }, before + 1]);
    // With nothing open, a shut draws nothing again.
    over.shut();
    expect(changes()).toBe(before + 1);
  });

  // The screens' review, U2 and N2: a row's menu is the menu of the version
  // it was opened on, and of a row that is drawn. Once the row is drawn for
  // another version, or not drawn, the menu covers nothing, the drawing shows
  // none, and it is shut for good: it does not open again by itself when the
  // row comes back.
  it("aRowsMenuStandsOnlyWhileItsRowIsDrawnForTheVersionItWasOpenedOn", () => {
    const moves = new Map([[A, 2]]);
    const { over } = overOf(moves);
    over.toggleMenu(A, 2);
    expect([over.covers(), over.drawn(false, "two").menu]).toEqual([true, A]);
    // The row was drawn anew for another version: asked at a press, before the next drawing, the menu covers nothing already.
    moves.set(A, 3);
    expect(over.covers()).toBe(false);
    expect(over.drawn(false, "two").menu).toBeNull();
    moves.set(A, 2);
    expect([over.covers(), over.drawn(false, "two").menu]).toEqual([false, null]);
    // The row is no longer drawn.
    over.toggleMenu(A, 2);
    moves.delete(A);
    expect([over.covers(), over.drawn(false, "two").menu]).toEqual([false, null]);
    moves.set(A, 2);
    expect([over.covers(), over.drawn(false, "two").menu]).toEqual([false, null]);
    // More on the row whose menu stands no more opens a new one, and does not count as shutting the old.
    over.toggleMenu(A, 2);
    moves.set(A, 3);
    expect([over.toggleMenu(A, 3), over.drawn(false, "two").menu]).toEqual([true, A]);
  });

  // The screens' review, N9: a sheet is a modal dialog, which the browser
  // draws above the cover of a hidden page, so the drawing that covers the
  // root draws none and lets go of it; a panel of the list's own stays.
  it("aSheetIsLetGoOfUnderTheCoverAndAPanelStays", () => {
    const { over } = overOf(new Map([[A, 0]]));
    // In one column the filter is a sheet.
    over.toggleFilter();
    expect(over.drawn(false, "one").filter).toBe(true);
    expect([over.drawn(true, "one").filter, over.covers(), over.drawn(false, "one").filter]).toEqual([false, false, false]);
    // Beside a detail it is a panel, which the cover is drawn over.
    for (const layout of ["two", "three"] as const) {
      over.toggleFilter();
      expect([over.drawn(true, layout).filter, over.covers(), over.drawn(false, layout).filter], layout).toEqual([true, true, true]);
      over.shut();
    }
    // The review is a sheet in every layout.
    for (const layout of ["one", "two", "three"] as const) {
      over.review();
      expect([over.drawn(true, layout).review, over.covers(), over.drawn(false, layout).review], layout).toEqual([false, false, false]);
    }
    // A row's menu is no sheet.
    over.toggleMenu(A, 0);
    expect([over.drawn(true, "one").menu, over.covers()]).toEqual([A, true]);
  });

  // Once what stood over the list has shut, the control that opened it takes the focus back only where the shutting left the focus nowhere. The screen comes
  // to give it back a frame after the shut, once the page is painted, and by then John may have put the focus elsewhere: by a J in that frame, which gives a
  // row the focus (seen in a whole end-to-end run: the row lost it to the Filter's button, the selection staying on a row that then took no digit), or by
  // the press that shut a panel, on another control.
  it("theOpenerTakesTheFocusBackOnlyWhereTheShuttingLeftItNowhere", () => {
    expect(focusGoesBack("nowhere")).toBe(true);
    expect(focusGoesBack("elsewhere")).toBe(false);
  });
});
