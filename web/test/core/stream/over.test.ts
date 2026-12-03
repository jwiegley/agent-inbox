// What stands over the stream's list (S5.5, S5.6, S9.5; the design, section
// 8; the screens' review, U18): the filter, the review of the answers not
// sent, and the menu of a row. The record is core's (stream/over.ts); the
// screen opens and shuts them there and draws what it says. The tests are
// this plan's own.
import { describe, expect, it } from "vitest";
import { focusAtShut, focusGoesBack, openerComesIntoView, StreamOver } from "../../../src/core/stream/over";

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

  // A list opened anew with its rows kept (stable.ts, `reopen(true)`): a row's menu is of the list as it was drawn before, and goes with
  // it, though its row is drawn still and for the same version. The filter stays, and no change is told: the screen says so in a drawing.
  it("aRowsMenuGoesWithAListOpenedAnewThoughItsRowStays", () => {
    const { over, changes } = overOf(new Map([[A, 2]]));
    over.toggleMenu(A, 2);
    const before = changes();
    over.reopened();
    expect([over.covers(), over.drawn(false, "two"), changes()]).toEqual([false, { filter: false, review: false, menu: null }, before]);
    over.toggleFilter();
    over.reopened();
    expect(over.drawn(false, "two")).toEqual({ filter: true, review: false, menu: null });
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

  // The control that takes the focus back is brought into view with it only where a key shut what stood over the list, Escape or an entry chosen by Return:
  // the keyboard's place must be seen. After a pointer, a press outside, a press on an entry, the wheel under it, the focus moves nothing: he may have
  // scrolled the list away from the row while its menu stood open, and the list stays where he scrolled it (the coordinator's word of 2026-12-03).
  it("theOpenerIsBroughtIntoViewOnlyWhereAKeyShutIt", () => {
    expect(openerComesIntoView("key")).toBe(true);
    expect(openerComesIntoView("pointer")).toBe(false);
  });

  // W7's Task 16: the menu of an item's screen gives its opener, the bar's More, the focus back by the same rule, and not whatever has the focus. Where the
  // focus stands is read off the page as the screen comes to it (focusAtShut): `nowhere` while no element has it or the page's body does, which is where it
  // falls once the entry that had it has gone with the menu; `elsewhere` on any other element. The elements are the page's, and stand here as objects.
  it("anItemsMenuGivesTheFocusBackOnlyWhereTheShuttingLeftItNowhere", () => {
    const body = { tag: "body" }, more = { tag: "button" }, option = { tag: "button" }, cancel = { tag: "button" };
    // An entry of the menu was chosen, or Escape shut it, or a press on nothing did: the entry that had the focus is gone, and the body has it, or nothing does.
    expect([focusAtShut(body, body), focusAtShut(null, body)]).toEqual(["nowhere", "nowhere"]);
    expect([focusGoesBack(focusAtShut(body, body)), focusGoesBack(focusAtShut(null, body))]).toEqual([true, true]);
    // A press on another control shut it, an option of the answer bar: that control has the focus, and keeps it.
    expect([focusAtShut(option, body), focusGoesBack(focusAtShut(option, body))]).toEqual(["elsewhere", false]);
    // The menu's Drop opened its confirmation in the drawing that shut the menu: the focus is in that sheet, on its Cancel, and stays there.
    expect(focusGoesBack(focusAtShut(cancel, body))).toBe(false);
    // More itself was pressed to shut it, in a browser that gives a pressed button the focus: it has the focus already, and is given nothing.
    expect(focusGoesBack(focusAtShut(more, body))).toBe(false);
    // A page with no body yet holds the focus nowhere while no element has it, and elsewhere on any element.
    expect([focusAtShut(null, null), focusAtShut(more, null)]).toEqual(["nowhere", "elsewhere"]);
  });

  // W7's Task 16: what stands over the list at a press, by its kind, for Escape's order on the stream (escapeOrder of ui/keys.ts): the review in every
  // layout and the filter in one column a sheet, the filter beside a detail a panel, a row's menu a menu while its row is drawn for the version it was
  // opened on, and nothing otherwise. It is read at the press, as `covers` is, and agrees with it.
  it("whatStandsOverTheListIsNamedByItsKindAtAPress", () => {
    const moves = new Map([[A, 0]]);
    const { over } = overOf(moves);
    const kinds = (): unknown[] => (["one", "two", "three"] as const).map((layout) => over.kind(layout));
    expect([kinds(), over.covers()]).toEqual([[null, null, null], false]);
    over.toggleFilter();
    expect([kinds(), over.covers()]).toEqual([["sheet", "panel", "panel"], true]);
    over.review();
    expect([kinds(), over.covers()]).toEqual([["sheet", "sheet", "sheet"], true]);
    over.toggleMenu(A, 0);
    expect([kinds(), over.covers()]).toEqual([["menu", "menu", "menu"], true]);
    // A menu whose row was drawn anew for another version stands no more, before the next drawing lets go of it.
    moves.set(A, 1);
    expect([kinds(), over.covers()]).toEqual([[null, null, null], false]);
    moves.set(A, 0);
    over.shut();
    expect([kinds(), over.covers()]).toEqual([[null, null, null], false]);
  });
});
