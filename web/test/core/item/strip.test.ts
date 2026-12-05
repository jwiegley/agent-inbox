// The hold's value (S6.6, C3.1) and the strip, the line about John's latest
// write (S6.5, S6.6, C11.2). Three groups of tests.
//
// The first is the plan's own two cases, `holdPolicy` under its Swift name
// with the Swift's lines after the plan's. The second is the Swift's tests on
// the strip's line (AnswerFlowContractTests.swift) and the settings' two lines
// on the hold (MeasureContractTests.swift), translated: the Swift's `line` is
// `stripLine`, VoiceOver's place is the setting `double_hold`'s (E17), and
// where the Swift reads a strip off its flow after an answer, the strip here
// is one built with hera's text as it stands, the flow's part being its own.
// The last is this client's own.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7", the check mark "\u2713".
import { describe, expect, it } from "vitest";
import { holdMs } from "../../../src/core/item/hold";
import { FREE_PLACE, OUTCOME_MS, offersUndoOfHold, stripHeldMs, stripHolds, stripLine, stripPlace, stripRestMs, stripRests, withoutUndo } from "../../../src/core/item/strip";
import type { Strip, StripPlace } from "../../../src/core/item/strip";
import { SETTLE_MS } from "../../../src/core/settle";
import { DEFAULT_SETTINGS } from "../../../src/core/store/settings";
import { T0 } from "../../support/keys";

const POLL = "qna:2b3b5c56de32";

// A strip on the poll that reads `text`, with no time to go at.
function strip(text: string, undoable: boolean): Strip {
  return { text, undoable, tone: "neutral", target: POLL, untilMs: null, holdId: null };
}

// The line that says an answer did not go (John's word of 2026-12-05): it comes by itself into the place the Undo stood in, so its control
// takes no press, and no act of his answers it, for the list's rest time from its coming (J139); and no other strip rests.
describe("the rest of a line that says an answer did not go", () => {
  const NOT_SENT: Strip = { text: "Not sent \u00B7 1 \u00B7 ares-pipeline \u00B7 Too many requests: wait 1 s.", undoable: false, tone: "danger", target: POLL, untilMs: null,
    holdId: null, opens: POLL, sinceMs: T0 };

  it("itRestsSixHundredMillisecondsFromItsComingAndNoOtherStripDoes", () => {
    expect([0, 1, 599, 600, 601, 60_000].map((ms) => [stripRests(NOT_SENT, T0 + ms), stripRestMs(NOT_SENT, T0 + ms)])).toEqual(
      [[true, 600], [true, 599], [true, 1], [false, 0], [false, 0], [false, 0]]);
    // A clock that reads before its coming rests nothing, so that no rest outlasts its time.
    expect([stripRests(NOT_SENT, T0 - 1), stripRestMs(NOT_SENT, T0 - 60_000)]).toEqual([false, 0]);
    for (const other of [null, strip("Answered 1 \u00B7 ares-pipeline \u00B7 Undo", true), strip("Item changed: look again.", false)])
      expect([stripRests(other, T0), stripRestMs(other, T0)]).toEqual([false, 0]);
  });
});

describe("the hold and the strip", () => {
  // The plan's line, then the Swift's (AnswerFlowTests.swift), whose second argument is whether the hold is doubled.
  it("holdPolicy", () => {
    expect([holdMs(3, false), holdMs(3, true), holdMs(0, true), holdMs(5, true), holdMs(9, false), holdMs(-1, false)]).toEqual([3000, 6000, 0, 10000, 5000, 0]);

    expect([holdMs(3, false), holdMs(3, true)]).toEqual([3000, 6000]);
    expect([holdMs(9, true), holdMs(0, false)]).toEqual([10_000, 0]);
  });

  it("the strip draws its line without the Undo its button stands for", () => {
    const held: Strip = { text: "Answered 1 \u00B7 ares-pipeline \u00B7 Undo", undoable: true, tone: "neutral", target: "qna:2b3b5c56de32", untilMs: T0 + 3000, holdId: "h1" };
    expect(stripLine(held)).toBe("Answered 1 \u00B7 ares-pipeline");
    expect(stripLine({ ...held, undoable: false })).toBe("Answered 1 \u00B7 ares-pipeline \u00B7 Undo");
    expect(withoutUndo("\u2713 Recorded")).toBe("\u2713 Recorded");
    expect(withoutUndo("Undo \u00B7 Undo")).toBe("Undo");
    expect([offersUndoOfHold(held, "h1"), offersUndoOfHold(held, "h2"), offersUndoOfHold({ ...held, undoable: false }, "h1"), offersUndoOfHold(held, null)]).toEqual([true, false, false, false]);
  });
});

describe("AnswerFlowContractTests.swift", () => {
  // While the strip offers Undo, the line it draws leaves off the ` \u00B7 Undo`
  // its button stands for, so that Undo shows once; any other line is drawn
  // as it stands. The Swift's last lines read the same off the strip its flow
  // makes for an answer, which is the flow's own.
  it("theStripsLineLeavesOffTheUndoItsButtonStandsFor", () => {
    expect(stripLine(strip("Answered 1 \u00B7 ares-pipeline \u00B7 Undo", true))).toBe("Answered 1 \u00B7 ares-pipeline");
    expect(stripLine(strip("Marked read: 2 notices \u00B7 Undo", true))).toBe("Marked read: 2 notices");
    expect(stripLine(strip("Answered 1 \u00B7 ares-pipeline \u00B7 Undo", false))).toBe("Answered 1 \u00B7 ares-pipeline \u00B7 Undo");
    expect(stripLine(strip("Queued: sends when hera answers", true))).toBe("Queued: sends when hera answers");
    expect(stripLine(strip("\u2713 Recorded", false))).toBe("\u2713 Recorded");
  });

  // The strip drops exactly the trailing ` \u00B7 Undo` segment of a held
  // receipt's line while it draws the Undo button, for hera's own text as for
  // the device's templates, and trims nothing else of it: a ` \u00B7 Undo`
  // that is not the last segment stays, and a text that does not end in it is
  // drawn as hera sent it. The Swift takes each text through its flow, as a
  // 202's receipt; here the strip holds it as sent.
  it("theStripDropsOnlyTheTrailingUndoSegmentOfHerasOwnReceiptText", () => {
    for (const [sent, drawn] of [
      ["Answered 1 \u00B7 Undo", "Answered 1"],
      ["Answered 1 \u00B7 Undo \u00B7 ares-pipeline", "Answered 1 \u00B7 Undo \u00B7 ares-pipeline"],
      ["Answered 1 \u00B7 Undo \u00B7 Undo", "Answered 1 \u00B7 Undo"],
      ["Answered 1 \u00B7 undo", "Answered 1 \u00B7 undo"],
      ["Answered 1 \u00B7Undo", "Answered 1 \u00B7Undo"],
    ] as const) {
      const held = strip(sent, true);
      expect(held.text, "hera's text is kept as it was sent").toBe(sent);
      expect(stripLine(held), sent).toBe(drawn);
    }
  });
});

describe("MeasureContractTests.swift", () => {
  // The two lines of theSettingsStartAtThreeSecondsAndAutomatic on the hold,
  // which settings.test.ts left to the hold's own module: the settings John
  // has not changed hold a write 3,000 ms, and 6,000 while the hold is doubled.
  it("the hold of the settings John has not changed is 3,000 ms, and 6,000 doubled", () => {
    expect(holdMs(DEFAULT_SETTINGS.hold_seconds, false)).toBe(3_000);
    expect(holdMs(DEFAULT_SETTINGS.hold_seconds, true)).toBe(6_000);
    expect(holdMs(DEFAULT_SETTINGS.hold_seconds, DEFAULT_SETTINGS.double_hold)).toBe(3_000);
  });
});

describe("the hold and the strip, beyond the Swift's tests", () => {
  it("the hold is every second of the setting times 1,000, doubled, and never above 10,000", () => {
    expect([0, 1, 2, 3, 4, 5].map((seconds) => holdMs(seconds, false))).toEqual([0, 1000, 2000, 3000, 4000, 5000]);
    expect([0, 1, 2, 3, 4, 5].map((seconds) => holdMs(seconds, true))).toEqual([0, 2000, 4000, 6000, 8000, 10000]);
    expect([holdMs(6, false), holdMs(6, true), holdMs(1000, true), holdMs(-1, true), holdMs(-1000, false)]).toEqual([5000, 10000, 10000, 0, 0]);
  });

  it("an outcome or a refusal stays 2 s", () => {
    expect(OUTCOME_MS).toBe(2000);
  });

  it("only the whole trailing segment is dropped, once, with nothing else trimmed", () => {
    expect(withoutUndo(" \u00B7 Undo")).toBe("");
    expect(withoutUndo("Undo")).toBe("Undo");
    expect(withoutUndo("Answered 1  \u00B7 Undo")).toBe("Answered 1 ");
    expect(withoutUndo("Answered 1 \u00B7 Undo ")).toBe("Answered 1 \u00B7 Undo ");
    expect(withoutUndo("Answered 1 \u00B7 Undo\n")).toBe("Answered 1 \u00B7 Undo\n");
    expect(withoutUndo("Answered 1 . Undo")).toBe("Answered 1 . Undo");
    expect(withoutUndo("")).toBe("");
  });

  it("no strip, a strip whose hold hera has not named, and an outcome offer the Undo of no hold", () => {
    const held: Strip = { ...strip("Answered 1 \u00B7 ares-pipeline \u00B7 Undo", true), holdId: "h1" };
    expect(offersUndoOfHold(null, "h1")).toBe(false);
    expect(offersUndoOfHold(null, null)).toBe(false);
    expect(offersUndoOfHold({ ...held, holdId: null }, "h1")).toBe(false);
    expect(offersUndoOfHold({ ...held, holdId: null }, null)).toBe(false);
    expect(offersUndoOfHold({ ...held, undoable: false, tone: "success" }, "h1")).toBe(false);
    expect(offersUndoOfHold(held, "h1")).toBe(true);
  });
});

// The strip's place (the parity pass, Task 18). Where the strip is laid over
// a list's foot, a press aimed at its Undo as the hold ends fell through to
// the row under it: the strip had emptied, and an empty strip has no box.
// The place is the strip's for a settle time longer, by the page's clock.
describe("the strip's place after its Undo went", () => {
  // A write held for 3 s from T0, its outcome, and when the hold ended.
  const HELD: Strip = { ...strip("Answered 1 \u00B7 ares-pipeline \u00B7 Undo", true), untilMs: T0 + 3_000, holdId: "h1" };
  const OUTCOME: Strip = { ...strip("\u2713 Recorded", false), tone: "success", untilMs: T0 + 5_000 };
  const ENDED = T0 + 3_000;
  // The place after each of `drawings`, a strip and the clock at its drawing, from a place that never held a strip.
  const after = (...drawings: readonly (readonly [Strip | null, number])[]): StripPlace =>
    drawings.reduce((place, [drawn, nowMs]) => stripPlace(place, drawn, nowMs), FREE_PLACE);
  // Whether the place holds at each of `afterMs`, counted from the hold's end.
  const holds = (place: StripPlace, ...afterMs: readonly number[]): boolean[] => afterMs.map((ms) => stripHolds(place, ENDED + ms));

  it("theStripsPlaceTakesThePointerForASettleTimeAfterItsUndoWent", () => {
    expect(SETTLE_MS).toBe(300);
    // With no strip yet, and while the strip offers its Undo, the place holds nothing of its own: the strip has its box.
    expect([stripHolds(FREE_PLACE, T0), stripHolds(after([null, T0]), T0), ...holds(after([HELD, T0]), -3_000, -1, 0, 299, 300)]).toEqual([false, false, false, false, false, false, false]);
    // The hold ended and the strip emptied: the place is held from that drawing on, for the settle time.
    const emptied = after([HELD, T0], [null, ENDED]);
    expect(emptied).toEqual({ undoable: false, leftAtMs: ENDED, followed: false });
    expect(holds(emptied, 0, 1, 150, 299)).toEqual([true, true, true, true]);
    expect([stripHeldMs(emptied, ENDED), stripHeldMs(emptied, ENDED + 1), stripHeldMs(emptied, ENDED + 299)]).toEqual([300, 299, 1]);
    // The Undo went and a line took its place, an outcome or a refusal: held as well, the line's box being shorter than the Undo's.
    const answered = after([HELD, T0], [OUTCOME, ENDED]);
    expect([answered.leftAtMs, ...holds(answered, 0, 299)]).toEqual([ENDED, true, true]);
    // John's word of 2026-12-02 (the page flickers as he presses its buttons): a line that follows the Undo with no drawing of an empty strip between,
    // the write's own once its hold has ended and the outcome after it, is said to have followed it, for as long as a line stands; the screen draws it
    // where the line stood beside the Undo. An Undo's strip follows nothing, nor does a line that comes into a place that was empty, or never held an Undo.
    const KEPT: Strip = { ...HELD, text: "Answered 1 \u00B7 ares-pipeline", undoable: false, untilMs: ENDED + 10_000, holdId: null };
    expect([FREE_PLACE.followed, after([HELD, T0]).followed, answered.followed, after([HELD, T0], [KEPT, ENDED]).followed]).toEqual([false, false, true, true]);
    expect([after([HELD, T0], [KEPT, ENDED], [OUTCOME, ENDED + 900]).followed, after([HELD, T0], [KEPT, ENDED], [OUTCOME, ENDED + 900], [null, ENDED + 2_900]).followed]).toEqual([true, false]);
    expect([after([HELD, T0], [null, ENDED], [OUTCOME, ENDED + 900]).followed, after([OUTCOME, T0]).followed, after([HELD, T0], [KEPT, ENDED], [{ ...HELD, holdId: "h2" }, ENDED + 500]).followed])
      .toEqual([false, false, false]);
    // A drawing that changes nothing begins nothing anew, and hands back the place it was given.
    expect(stripPlace(emptied, null, ENDED + 100)).toBe(emptied);
    expect(stripPlace(answered, { ...OUTCOME }, ENDED + 100)).toBe(answered);
    // What comes into the place inside the time, and what goes from it with no Undo, ends nothing of it and begins
    // nothing anew: an outcome that comes and goes, and another write's Undo.
    const outcomeCame = stripPlace(emptied, OUTCOME, ENDED + 100);
    expect([outcomeCame, stripPlace(outcomeCame, null, ENDED + 200)]).toEqual([emptied, emptied]);
    expect(holds(outcomeCame, 100, 299)).toEqual([true, true]);
    const another = stripPlace(emptied, { ...HELD, holdId: "h2" }, ENDED + 100);
    expect([another.leftAtMs, ...holds(another, 100, 299)]).toEqual([ENDED, true, true]);
    // And that Undo's going begins the time anew.
    const anotherWent = stripPlace(another, null, ENDED + 250);
    expect([anotherWent.leftAtMs, ...holds(anotherWent, 250, 549)]).toEqual([ENDED + 250, true, true]);
  });

  it("andLetsItGoAfterIt", () => {
    // Each way of the Undo's going, with what stands in the place after it.
    for (const standing of [null, OUTCOME]) {
      const place = after([HELD, T0], [standing, ENDED]);
      expect(holds(place, 300, 301, 2_000, 60_000)).toEqual([false, false, false, false]);
      expect([stripHeldMs(place, ENDED + 300), stripHeldMs(place, ENDED + 60_000)]).toEqual([0, 0]);
      // A later drawing of what stands there holds nothing again, and neither does that line's own going.
      expect(holds(stripPlace(place, standing, ENDED + 300), 300)).toEqual([false]);
      expect(holds(stripPlace(place, null, ENDED + 2_000), 2_000)).toEqual([false]);
    }
    // No Undo went: a strip that came, an Undo that another write's Undo follows, a line that another line follows,
    // a line that an Undo follows, and a line with no Undo that goes, which leaves nothing a press was aimed at.
    expect(after([null, T0], [HELD, ENDED]).leftAtMs).toBeNull();
    expect(after([HELD, T0], [{ ...HELD, holdId: "h2", untilMs: ENDED + 3_000 }, ENDED]).leftAtMs).toBeNull();
    expect(after([OUTCOME, T0], [{ ...OUTCOME, text: "Item changed: look again.", tone: "warning" }, ENDED]).leftAtMs).toBeNull();
    expect(after([OUTCOME, T0], [HELD, ENDED]).leftAtMs).toBeNull();
    const lineWent = after([OUTCOME, T0], [null, ENDED]);
    expect([lineWent.leftAtMs, ...holds(lineWent, 0, 1, 299)]).toEqual([null, false, false, false]);
    // A clock that reads before the going was set back: the place holds nothing by that reading alone, and the next
    // drawing begins the time anew from what the clock reads then, so that it never lasts longer than its time.
    const emptied = after([HELD, T0], [null, ENDED]);
    expect(holds(emptied, -1, -60_000)).toEqual([false, false]);
    const setBack = stripPlace(emptied, null, ENDED - 60_000);
    expect([setBack.leftAtMs, ...holds(setBack, -60_000, -59_701, -59_700, 0)]).toEqual([ENDED - 60_000, true, true, false, false]);
  });
});
