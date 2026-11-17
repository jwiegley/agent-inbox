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
