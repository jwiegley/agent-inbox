// The one record for a confirmation's wait and cover (W7's Task 27; the
// pre-flight's F12 and F13 of W5, whose three records it was lifted from):
// the question asked before `D-n undo` (UndoAsked of history/screen.ts),
// before the approval of the router copy's head (ApproveAsked of
// health/reviewScreen.ts) and before a Reload that would drop what only
// memory holds (ReloadAsked of health/controls.ts). Each of the three keeps
// its own cases, in its own file, and holds them through this record; this
// file holds the record itself, with nothing of any of the three in it.
// The client's own: the native app asked through SwiftUI's own dialogs.
import { describe, expect, it } from "vitest";
import { Asked } from "../../../src/core/app/asked";
import type { AskedHolder } from "../../../src/core/app/asked";
import { SETTLE_MS } from "../../../src/core/settle";
import { T0 } from "../../support/keys";

// A clock a test moves by hand.
class HandClock {
  #at = T0;
  readonly now = (): number => this.#at;
  advance(ms: number): void {
    this.#at += ms;
  }
}

// A record of its own question, with the clock to move, the moves of `changes` and what its `onFault` was handed.
function record() {
  const clock = new HandClock(), faults: unknown[] = [], moves: number[] = [];
  const asked = new Asked<string>(clock.now, (error) => void faults.push(error));
  asked.changes.subscribe((count) => void moves.push(count));
  return { asked, clock, faults, moves };
}

// A holder of a question that is not the record's own, as the watch of updates holds Reload's: what it asks about, and how often it was cancelled.
function holder(what: string | null): AskedHolder<string> & { what: string | null; cancels: number } {
  const held = { what, cancels: 0, asked: (): string | null => held.what, cancel: (): void => {
    held.cancels += 1;
    held.what = null;
  } };
  return held;
}

describe("the one record of a question asked before an act (section 8; W5's rulings F12 and F13)", () => {
  it("oneRecordHoldsAConfirmationsWaitAndCover", () => {
    const { asked, clock, faults, moves } = record();
    // Nothing is asked: nothing covers, waits or is drawn, and there is nothing to confirm or to cancel.
    expect([asked.asked(), asked.covers(), asked.waits(), asked.waitsFor(), asked.drawn(false), asked.confirm(), asked.cancel()])
      .toEqual([null, false, false, null, null, null, false]);
    expect(moves).toEqual([]);

    // The open: the question covers from the open itself, drawn yet or not, and its act waits for a settle time from then.
    expect(asked.ask("D-3")).toBe(true);
    expect([asked.asked(), asked.covers(), asked.waits(), asked.waitsFor()]).toEqual(["D-3", true, true, SETTLE_MS]);
    expect(asked.drawn(false)).toEqual({ what: "D-3", waits: true });
    // A press made inside the wait confirms nothing, and the question is left standing.
    expect([asked.confirm(), asked.covers()]).toEqual([null, true]);
    clock.advance(SETTLE_MS - 1);
    expect([asked.waits(), asked.waitsFor(), asked.confirm(), asked.covers()]).toEqual([true, 1, null, true]);
    clock.advance(1);
    expect([asked.waits(), asked.waitsFor(), asked.drawn(false)]).toEqual([false, null, { what: "D-3", waits: false }]);
    // Taken once: what was asked about is handed over, and the question has closed before anything is done with it.
    expect(asked.confirm()).toBe("D-3");
    expect([asked.covers(), asked.confirm(), asked.drawn(false), asked.waitsFor()]).toEqual([false, null, null, null]);
    expect(moves).toEqual([1, 2]);

    // A question asked in the place of one that stands begins the wait anew; Cancel never waits, and says whether one stood.
    asked.ask("D-4");
    clock.advance(SETTLE_MS);
    asked.ask("D-5");
    expect([asked.asked(), asked.waitsFor(), asked.confirm()]).toEqual(["D-5", SETTLE_MS, null]);
    expect([asked.cancel(), asked.covers(), asked.cancel()]).toEqual([true, false, false]);
    expect(moves).toEqual([1, 2, 3, 4, 5]);
    // A wait that ran out with nothing asked holds nothing of the next question.
    clock.advance(10 * SETTLE_MS);
    asked.ask("D-6");
    expect([asked.waits(), asked.waitsFor()]).toEqual([true, SETTLE_MS]);
    // A clock set back never makes the wait longer than its time.
    clock.advance(-60_000);
    expect([asked.waits(), asked.waitsFor()]).toEqual([true, SETTLE_MS]);
    clock.advance(SETTLE_MS);
    expect([asked.waits(), asked.waitsFor()]).toEqual([false, null]);

    // Under the cover of a hidden page nothing is drawn, and the question is let go of there, for good, with no cell changed:
    // the drawing that asked is the one that draws without it.
    const before = moves.length;
    expect(asked.drawn(true)).toBeNull();
    expect([asked.covers(), asked.drawn(false), asked.confirm(), moves.length - before]).toEqual([false, null, null, 0]);

    // A listener of `changes` that throws stops no open and no close, and is handed on.
    const thrown = new Error("a listener of the page's own");
    const end = asked.changes.subscribe(() => {
      throw thrown;
    });
    expect([asked.ask("D-7"), asked.covers(), asked.cancel(), asked.covers(), faults]).toEqual([true, true, true, false, [thrown, thrown]]);
    end();
    // What the act of a record over this one rejects with goes the same way; and a fault's own hand that throws stops nothing.
    asked.fault("the act's");
    expect(faults).toEqual([thrown, thrown, "the act's"]);
    const deaf = new Asked<string>(clock.now, () => {
      throw thrown;
    });
    expect(() => deaf.fault("lost")).not.toThrow();

    // The screen has gone: the question goes with it, with no cell changed, and nothing is asked again.
    asked.ask("D-8");
    const stood = moves.length;
    asked.gone();
    expect([asked.covers(), asked.drawn(false), asked.confirm(), asked.ask("D-9"), asked.covers(), moves.length - stood]).toEqual([false, null, null, false, false, 0]);
  });

  // Reload's question is the watch's of updates to hold, one for the page whatever screen asks: the record adds the wait
  // and reads the cover, and closes nothing that is not its own but by its holder's own cancel.
  it("aQuestionHeldElsewhereKeepsTheSameWaitAndIsClosedByItsHolder", () => {
    const clock = new HandClock(), held = holder(null), asked = new Asked<string>(clock.now, undefined, held);
    expect([asked.asked(), asked.covers(), asked.waitsFor(), asked.drawn(false), asked.confirm(), asked.cancel(), held.cancels]).toEqual([null, false, null, null, null, false, 0]);
    // It is the holder that is asked: the record opens nothing of its own.
    expect([asked.ask("draft"), asked.covers()]).toEqual([false, false]);
    // John's tap begins the wait, whether the holder then asks or not; here it asks.
    asked.began();
    expect(asked.waitsFor()).toBeNull();
    held.what = "draft";
    expect([asked.asked(), asked.covers(), asked.waits(), asked.waitsFor(), asked.drawn(false)]).toEqual(["draft", true, true, SETTLE_MS, { what: "draft", waits: true }]);
    expect([asked.confirm(), held.what]).toEqual([null, "draft"]);
    clock.advance(SETTLE_MS);
    // Under the cover nothing is drawn, and the holder's question is not closed in a drawing.
    expect([asked.drawn(true), held.what, held.cancels, asked.covers()]).toEqual([null, "draft", 0, true]);
    // Confirmed: what was asked about is handed over, and it is the holder's own confirmation that closes its question.
    expect([asked.confirm(), held.what, held.cancels]).toEqual(["draft", "draft", 0]);
    // Cancel is the holder's cancel, and says whether a question stood.
    expect([asked.cancel(), held.what, held.cancels, asked.cancel(), held.cancels]).toEqual([true, null, 1, false, 1]);
    // A question that stands already when a record is made waits from then.
    clock.advance(10 * SETTLE_MS);
    const later = new Asked<string>(clock.now, undefined, holder("reply"));
    expect([later.drawn(false), later.waitsFor(), later.confirm()]).toEqual([{ what: "reply", waits: true }, SETTLE_MS, null]);
  });
});
