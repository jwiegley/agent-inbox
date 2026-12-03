// The notice line's rules (the look-and-feel addendum, 4.9): a notice stays
// until the next replaces it; one in the success tone lapses four seconds
// after it was shown, and only if it is still the one shown; one tied to a
// condition goes when the condition ends, unless a newer one replaced it; and
// none is queued behind another. Time is the test's clock.
import { beforeEach, describe, expect, it } from "vitest";
import { NoticeBoard, SUCCESS_LAPSE_MS } from "../../src/core/notice";
import type { NoticeView } from "../../src/core/notice";
import { TestClock } from "../support/clock";

// The board with no notice.
const NONE: NoticeView = { text: null, tone: "neutral" };

let clock: TestClock;
let board: NoticeBoard;

beforeEach(() => {
  clock = new TestClock();
  board = new NoticeBoard({ setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
});

describe("the notice board (4.9)", () => {
  it("aNoticeStaysUntilTheNextReplacesIt", async () => {
    board.show("No item for that link.", "neutral");
    await clock.advance(600_000);
    expect(board.view.get()).toEqual({ text: "No item for that link.", tone: "neutral" });
    board.show("Offline: that item opens when hera answers.", "warning");
    expect(board.view.get()).toEqual({ text: "Offline: that item opens when hera answers.", tone: "warning" });
    expect(clock.pending).toBe(0);
  });

  it("aSuccessLapsesAfterFourSecondsOnlyIfItIsStillShown", async () => {
    board.show("Id copied", "success");
    await clock.advance(3_999); expect(board.view.get().text).toBe("Id copied");
    await clock.advance(1); expect(board.view.get()).toEqual({ text: null, tone: "neutral" });
    board.show("Id copied", "success"); await clock.advance(2_000);
    board.show("Item changed: look again.", "warning"); await clock.advance(2_000);
    expect(board.view.get().text).toBe("Item changed: look again.");            // the first one's time passed; the newer notice stays
    expect(clock.pending).toBe(0);
  });

  it("theSameSuccessShownAgainStartsItsFourSecondsAgain", async () => {
    board.show("Id copied", "success");
    await clock.advance(3_000);
    board.show("Id copied", "success");
    await clock.advance(3_999);
    expect(board.view.get()).toEqual({ text: "Id copied", tone: "success" });   // 6,999: the first one's four seconds are long past
    await clock.advance(1);
    expect(board.view.get()).toEqual({ text: null, tone: "neutral" });          // 7,000
    expect(clock.pending).toBe(0);
  });

  it("aConditionsNoticeGoesWhenTheConditionEndsUnlessANewerOneReplacedIt", async () => {
    const ended = board.showWhile("Offline: sends within 10 min of reconnecting", "warning");
    ended(); expect(board.view.get().text).toBeNull();
    const second = board.showWhile("Offline: sends within 10 min of reconnecting", "warning");
    board.show("No item for that link.", "neutral"); second();
    expect(board.view.get().text).toBe("No item for that link.");
  });

  // The lapse is the constant's, and it is four seconds.
  it("theBoardStartsEmptyAndASuccessLapsesAfterTheConstant", async () => {
    expect(SUCCESS_LAPSE_MS).toBe(4_000);
    expect(board.view.get()).toEqual(NONE);
    expect(clock.pending).toBe(0);
    board.show("Id copied", "success");
    expect(clock.pending).toBe(1);
    await clock.advance(SUCCESS_LAPSE_MS - 1);
    expect(board.view.get()).toEqual({ text: "Id copied", tone: "success" });
    await clock.advance(1);
    expect(board.view.get()).toEqual(NONE);
  });

  // A notice that was replaced leaves no timer behind it, and none of its own
  // comes back: what was shown before is gone for good.
  it("noNoticeIsQueuedBehindAnother", async () => {
    board.show("Id copied", "success");
    board.show("No item for that link.", "neutral");
    expect(clock.pending).toBe(0);
    board.show("Id copied", "success");
    board.show("Item changed: look again.", "warning");
    board.clear();
    expect(board.view.get()).toEqual(NONE);
    await clock.advance(600_000);
    expect(board.view.get()).toEqual(NONE);
    expect(clock.pending).toBe(0);
  });

  it("clearRemovesWhateverIsShownAndItsTimer", async () => {
    board.show("Id copied", "success");
    board.clear();
    expect([board.view.get(), clock.pending]).toEqual([NONE, 0]);
    // A notice shown after the clearing has its own four seconds, and no part of the cleared one's.
    await clock.advance(3_000);
    board.show("Id copied", "success");
    await clock.advance(3_999);
    expect(board.view.get().text).toBe("Id copied");
    await clock.advance(1);
    expect(board.view.get()).toEqual(NONE);
    // Clearing a condition's notice ends nothing else: its function then finds nothing of its own to remove.
    const ended = board.showWhile("Offline: sends within 10 min of reconnecting", "warning");
    board.clear();
    board.show("No item for that link.", "neutral");
    ended();
    expect(board.view.get().text).toBe("No item for that link.");
  });

  // The same words shown again are another notice: the function of the first
  // condition removes the first alone, however often it is called.
  it("aConditionsFunctionRemovesItsOwnNoticeAlone", () => {
    const first = board.showWhile("Offline: sends within 10 min of reconnecting", "warning");
    const second = board.showWhile("Offline: sends within 10 min of reconnecting", "warning");
    first();
    expect(board.view.get()).toEqual({ text: "Offline: sends within 10 min of reconnecting", tone: "warning" });
    second(); second();
    expect(board.view.get()).toEqual(NONE);
    board.show("No item for that link.", "neutral");
    second();
    expect(board.view.get().text).toBe("No item for that link.");
  });

  // The tone's rule holds however the notice was shown: a success tied to a
  // condition lapses as any success does, and its function then removes nothing.
  it("aConditionsNoticeInTheSuccessToneLapsesAsAnySuccessDoes", async () => {
    const ended = board.showWhile("Id copied", "success");
    await clock.advance(4_000);
    expect(board.view.get()).toEqual(NONE);
    board.show("No item for that link.", "neutral");
    ended();
    expect(board.view.get().text).toBe("No item for that link.");
    // Ended before its time, it leaves no timer.
    board.showWhile("Id copied", "success")();
    expect([board.view.get(), clock.pending]).toEqual([NONE, 0]);
  });

  // The view is a cell: whoever draws the line is told of each change, once.
  it("everyChangeIsToldToTheViewsListeners", async () => {
    const told: NoticeView[] = [];
    board.view.subscribe((view) => told.push(view));
    board.show("Id copied", "success");
    await clock.advance(4_000);
    const ended = board.showWhile("Offline: sends within 10 min of reconnecting", "warning");
    ended();
    board.clear();                                                               // nothing is shown: nothing is told
    expect(told).toEqual([{ text: "Id copied", tone: "success" }, NONE, { text: "Offline: sends within 10 min of reconnecting", tone: "warning" }, NONE]);
  });

  // The board is core's: it names no timer of the browser's, and takes the two it is given.
  // The ruling of 2026-12-01: the strip's Undo is never covered. While the strip offers it the board gives way, and the notice waits.
  it("theBoardGivesWayToTheStripsUndoAndShowsTheNoticeThatWaitedOnceItHasGone", async () => {
    // A notice shown when the Undo comes waits, and is shown again afterwards as it was.
    board.show("Offline", "warning");
    const shown = board.view.get();
    board.yieldTo(true);
    expect(board.view.get()).toEqual(NONE);
    board.yieldTo(true);
    board.yieldTo(false);
    expect(board.view.get()).toBe(shown);
    board.yieldTo(false);
    expect(board.view.get()).toBe(shown);
    board.clear();

    // A notice given while the Undo stands waits too: the latest alone, and a success has its four seconds from the moment it shows.
    board.yieldTo(true);
    board.show("First", "neutral");
    board.show("Copied", "success");
    await clock.advance(10 * SUCCESS_LAPSE_MS);
    expect(board.view.get()).toEqual(NONE);
    board.yieldTo(false);
    expect(board.view.get()).toEqual({ text: "Copied", tone: "success" });
    await clock.advance(SUCCESS_LAPSE_MS - 1);
    expect(board.view.get().text).toBe("Copied");
    await clock.advance(1);
    expect(board.view.get()).toEqual(NONE);

    // A success that was showing when the Undo came is not lapsed behind it: its timer went, and it has four seconds anew afterwards.
    board.show("Copied", "success");
    await clock.advance(SUCCESS_LAPSE_MS - 1);
    board.yieldTo(true);
    await clock.advance(SUCCESS_LAPSE_MS);
    board.yieldTo(false);
    expect(board.view.get().text).toBe("Copied");
    await clock.advance(SUCCESS_LAPSE_MS);
    expect(board.view.get()).toEqual(NONE);

    // A condition that ends while its notice waits takes it away unseen; one that ends another's leaves the one that waits.
    board.yieldTo(true);
    const end = board.showWhile("hera is busy", "warning");
    end();
    board.yieldTo(false);
    expect(board.view.get()).toEqual(NONE);
    board.yieldTo(true);
    const older = board.showWhile("hera is busy", "warning");
    board.show("Not sent", "neutral");
    older();
    board.yieldTo(false);
    expect(board.view.get()).toEqual({ text: "Not sent", tone: "neutral" });

    // Clear removes what waits as well as what is shown.
    board.yieldTo(true);
    board.show("Waiting", "neutral");
    board.clear();
    board.yieldTo(false);
    expect(board.view.get()).toEqual(NONE);
  });

  // The polish wave's audit 1, row 13: no notice has its time behind a sheet's scrim. While a sheet stands over the page the board gives way as it does to the
  // strip's Undo, by the same waiting: the notice shown waits, the latest given waits, a success has its four seconds from the moment it shows.
  it("theBoardGivesWayToASheetAsToTheUndoAndShowsTheNoticeOnceNeitherStands", async () => {
    board.show("Offline", "warning");
    const shown = board.view.get();
    board.yieldTo(true, "sheet");
    expect(board.view.get()).toEqual(NONE);
    board.yieldTo(true, "sheet");
    board.yieldTo(false, "sheet");
    expect(board.view.get()).toBe(shown);
    board.clear();

    // A success given under the sheet is shown when the sheet has gone, for four seconds from then.
    board.yieldTo(true, "sheet");
    board.show("Copied", "success");
    await clock.advance(10 * SUCCESS_LAPSE_MS);
    expect(board.view.get()).toEqual(NONE);
    board.yieldTo(false, "sheet");
    expect(board.view.get()).toEqual({ text: "Copied", tone: "success" });
    await clock.advance(SUCCESS_LAPSE_MS - 1);
    expect(board.view.get().text).toBe("Copied");
    await clock.advance(1);
    expect(board.view.get()).toEqual(NONE);

    // The two are counted apart, and the notice waits for both: a sheet that goes while the Undo stands shows nothing, and neither does an Undo that goes under a sheet.
    board.show("Not sent", "neutral");
    const kept = board.view.get();
    board.yieldTo(true, "sheet");
    board.yieldTo(true);
    board.yieldTo(false, "sheet");
    expect(board.view.get()).toEqual(NONE);
    board.yieldTo(false);
    expect(board.view.get()).toBe(kept);
    board.yieldTo(true);
    board.yieldTo(true, "sheet");
    board.yieldTo(false);
    expect(board.view.get()).toEqual(NONE);
    board.yieldTo(false, "sheet");
    expect(board.view.get()).toBe(kept);
    // A word for the Undo says nothing of the sheet: the default is the Undo's, as every caller before the sheet's wrote it.
    board.yieldTo(true, "sheet");
    board.yieldTo(false, "undo");
    expect(board.view.get()).toEqual(NONE);
    board.yieldTo(false, "sheet");
    expect(board.view.get()).toBe(kept);
    board.clear();

    // A condition that ends under the sheet takes its notice away unseen, as under the Undo.
    board.yieldTo(true, "sheet");
    const end = board.showWhile("Copied", "success");
    end();
    board.yieldTo(false, "sheet");
    expect(board.view.get()).toEqual(NONE);
  });

  it("theBoardKeepsTimeByWhatItIsGivenAlone", () => {
    const calls: unknown[][] = [];
    const given = new NoticeBoard({
      setTimeout: (fn, ms) => {
        calls.push(["set", typeof fn, ms]);
        return "timer-1";
      },
      clearTimeout: (id) => calls.push(["clear", id]),
    });
    given.show("Id copied", "success");
    given.show("No item for that link.", "neutral");
    expect(calls).toEqual([["set", "function", 4_000], ["clear", "timer-1"]]);
  });
});
