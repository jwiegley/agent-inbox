// One touch on a row, from its coming down to its lifting (S5.6, section 8):
// what the row's holder is told at each sample, and what the release does.
// The geometry is swipe.ts's, tested there; here it is the session that holds
// a touch's start and its phase between the samples. The first four tests are
// the plan's; the others hold the session's edges.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7", the star "\u2605".
import { describe, expect, it } from "vitest";
import { NO_MARKS } from "../../../src/core/stream/local";
import { rowActions } from "../../../src/core/stream/rowActions";
import type { RowActions } from "../../../src/core/stream/rowActions";
import { SwipeSession } from "../../../src/core/stream/swipeSession";
import { decodeItem } from "../../../src/core/wire/item";
import type { Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { fixture } from "../../support/node";

function item(name: string): Item {
  return decodeItem(parseJson(fixture(name)));
}

describe("a swipe's session", () => {
  it("aFullSwipeCommitsTheFirstActionAndShowsItsLabelFirst", () => {
    const s = new SwipeSession(rowActions(item("c17-poll"), NO_MARKS, true, false), 390);
    s.down(100, 300); s.move(200, 302);
    expect([s.phase, s.label]).toEqual([{ name: "leading", offset: 100, full: false }, null]);
    s.move(340, 302);
    expect(s.label).toBe("1 \u00B7 File (2) only \u2605");                              // before the finger lifts
    expect(s.up()).toEqual({ type: "committed", action: { type: "answer", key: "1", title: "1 \u00B7 File (2) only \u2605", label: "File (2) only", recommended: true }, full: true });
  });
  it("aPartialSwipeRevealsAndCommitsNothing", () => {
    const s = new SwipeSession(rowActions(item("c17-poll"), NO_MARKS, true, false), 390);
    s.down(100, 300); s.move(190, 300);
    expect(s.up()).toMatchObject({ type: "revealed", edge: "leading" });
    s.down(100, 300); s.move(150, 300);
    expect(s.up()).toEqual({ type: "none" });
  });
  it("aRiskyRowsSwipeCommitsNothingHoweverFar", () => {
    for (const name of ["d3-permission", "declared-poll", "c17-positron"]) {
      const s = new SwipeSession(rowActions(item(name), NO_MARKS, true, false), 390);
      s.down(100, 300); s.move(389, 300);
      expect([s.label, s.up()], name).toEqual([null, { type: "revealed", edge: "leading", actions: [{ type: "open" }] }]);
    }
  });
  it("aCancelledSwipeDoesNothing", () => {
    const s = new SwipeSession(rowActions(item("notice-stall"), NO_MARKS, true, false), 390);
    s.down(300, 300); s.move(20, 300); s.cancel();
    expect([s.phase, s.up()]).toEqual([{ name: "idle" }, { type: "none" }]);
    s.down(300, 300); s.move(20, 300);
    expect(s.up()).toEqual({ type: "committed", action: { type: "read" }, full: true });     // a notice's trailing full swipe marks it read
  });

  // The ruling Q26: a row's writes wait for a settle time after the row came
  // to its place, and a finger's aim is fixed as it comes down. So a touch
  // that began while they waited commits nothing at its release, whenever
  // that comes: it is never full, shows no label, and leaves its edge's
  // buttons, each of which then needs a tap of its own.
  it("aTouchThatBeganWhileTheRowsWritesWaitedCommitsNothingWheneverItLifts", () => {
    const actions = rowActions(item("c17-poll"), NO_MARKS, true, false);
    const waited = new SwipeSession(actions, 390, true);
    waited.down(100, 300); waited.move(340, 302);
    expect([waited.phase, waited.label]).toEqual([{ name: "leading", offset: 240, full: false }, null]);
    waited.move(389, 302);
    expect(waited.label).toBeNull();
    expect(waited.up()).toEqual({ type: "revealed", edge: "leading", actions: actions.leading });
    // A notice's trailing swipe, which would mark it read, the same.
    const notice = new SwipeSession(rowActions(item("notice-stall"), NO_MARKS, true, false), 390, true);
    notice.down(300, 300); notice.move(20, 300);
    expect([notice.label, notice.up()]).toEqual([null, { type: "revealed", edge: "trailing", actions: [{ type: "read" }] }]);
    // A touch that began once they waited no more commits as any does; and so does one that is told nothing of it.
    for (const session of [new SwipeSession(actions, 390, false), new SwipeSession(actions, 390)]) {
      session.down(100, 300); session.move(340, 302);
      expect(session.label).toBe("1 \u00B7 File (2) only \u2605");
      expect(session.up()).toMatchObject({ type: "committed", action: { type: "answer", key: "1" }, full: true });
    }
  });

  it("aRevealedEdgeGivesThatEdgesActionsAsTheRowOffersThem", () => {
    const actions = rowActions(item("c17-poll"), NO_MARKS, true, false);
    const s = new SwipeSession(actions, 390);
    s.down(100, 300); s.move(190, 300);
    expect(s.up()).toEqual({ type: "revealed", edge: "leading", actions: actions.leading });
    s.down(300, 300); s.move(200, 300);
    expect(s.up()).toEqual({ type: "revealed", edge: "trailing", actions: [{ type: "read" }] });
    // A question's Read needs a tap: its trailing swipe commits nothing, however far it goes.
    s.down(300, 300); s.move(-5000, 300);
    expect([s.phase, s.label, s.up()]).toEqual([{ name: "trailing", offset: 5300, full: false }, null, { type: "revealed", edge: "trailing", actions: [{ type: "read" }] }]);
  });

  it("theLabelIsShownOnlyWhileTheFingerIsPastTheThreshold", () => {
    const s = new SwipeSession(rowActions(item("c17-poll"), NO_MARKS, true, false), 390);
    expect([s.phase, s.label]).toEqual([{ name: "idle" }, null]);
    s.down(100, 300);
    expect(s.move(333, 300)).toEqual({ name: "leading", offset: 233, full: false });        // 0.6 of 390 is 234
    expect(s.label).toBeNull();
    expect(s.move(334, 300)).toEqual({ name: "leading", offset: 234, full: true });
    expect(s.label).toBe("1 \u00B7 File (2) only \u2605");
    // Dragged back, the label goes, and the release reveals where it would have committed.
    s.move(200, 300);
    expect([s.label, s.up()]).toMatchObject([null, { type: "revealed", edge: "leading" }]);
    // A notice's label is its trailing edge's first action's name.
    const notice = new SwipeSession(rowActions(item("notice-stall"), NO_MARKS, true, false), 390);
    notice.down(300, 300); notice.move(60, 300);
    expect(notice.label).toBe("Mark read");
  });

  it("withTheFullSwipeOffTheRowsSwipeRevealsAndCommitsNothing", () => {
    const s = new SwipeSession(rowActions(item("c17-poll"), NO_MARKS, false, false), 390);
    s.down(100, 300); s.move(389, 300);
    expect([s.label, s.up()]).toMatchObject([null, { type: "revealed", edge: "leading" }]);
  });

  it("aTouchTheBrowserTakesAndOneThatNeverLeftItsPlaceDoNothing", () => {
    const s = new SwipeSession(rowActions(item("c17-poll"), NO_MARKS, true, false), 390);
    s.down(100, 300);
    expect(s.move(104, 340)).toEqual({ name: "vertical" });
    expect(s.move(380, 340)).toEqual({ name: "vertical" });                                  // a scroll never becomes a swipe
    expect([s.label, s.up()]).toEqual([null, { type: "none" }]);
    s.down(100, 300);
    expect(s.up()).toEqual({ type: "none" });
    // A swipe to the right from the screen's left edge is the browser's Back.
    s.down(10, 300);
    expect(s.move(380, 300)).toEqual({ name: "vertical" });
    expect(s.up()).toEqual({ type: "none" });
  });

  it("aSecondDownEndsTheGestureAndBeginsAnother", () => {
    const s = new SwipeSession(rowActions(item("c17-poll"), NO_MARKS, true, false), 390);
    s.down(100, 300); s.move(340, 300);
    expect(s.label).not.toBeNull();
    s.down(200, 300);
    expect([s.phase, s.label]).toEqual([{ name: "idle" }, null]);
    // The new touch is measured from its own start: 240 from the first one's, and 40 from its own.
    expect(s.move(240, 300)).toEqual({ name: "leading", offset: 40, full: false });
    expect(s.up()).toEqual({ type: "none" });
  });

  it("aSampleWithNoTouchDownIsNoGesture", () => {
    const s = new SwipeSession(rowActions(item("c17-poll"), NO_MARKS, true, false), 390);
    expect(s.move(340, 300)).toEqual({ name: "idle" });
    expect(s.up()).toEqual({ type: "none" });
    // After the release, and after a cancel, the samples that still come move nothing.
    s.down(100, 300); s.move(340, 300); s.up();
    expect([s.move(389, 300), s.label, s.up()]).toEqual([{ name: "idle" }, null, { type: "none" }]);
    s.down(100, 300); s.move(340, 300); s.cancel();
    expect([s.move(389, 300), s.label, s.up()]).toEqual([{ name: "idle" }, null, { type: "none" }]);
  });

  it("aRowThatWasNotMeasuredCommitsNothing", () => {
    const s = new SwipeSession(rowActions(item("c17-poll"), NO_MARKS, true, false), 0);
    s.down(100, 300); s.move(389, 300);
    expect([s.label, s.up()]).toMatchObject([null, { type: "revealed", edge: "leading" }]);
  });

  // An edge with nothing on it, which rowActions never makes, has nothing to show and nothing to commit.
  it("anEdgeWithNoActionDoesNothing", () => {
    const bare: RowActions = { leading: [], leadingFullSwipe: true, trailing: [], trailingFullSwipe: false, menu: [], options: [], listed: null };
    const s = new SwipeSession(bare, 390);
    s.down(100, 300); s.move(340, 300);
    expect([s.phase, s.label, s.up()]).toEqual([{ name: "leading", offset: 240, full: true }, null, { type: "none" }]);
    s.down(300, 300); s.move(200, 300);
    expect(s.up()).toEqual({ type: "none" });
  });

  it("theOutcomesActionsAreACopyTheRowsOwnListIsNotHandedOut", () => {
    const actions = rowActions(item("c17-poll"), NO_MARKS, true, false);
    const s = new SwipeSession(actions, 390);
    s.down(100, 300); s.move(190, 300);
    const outcome = s.up();
    expect(outcome.type === "revealed" && outcome.actions !== actions.leading).toBe(true);
  });
});
