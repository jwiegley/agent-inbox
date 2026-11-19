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
import { OUTCOME_MS, offersUndoOfHold, stripLine, withoutUndo } from "../../../src/core/item/strip";
import type { Strip } from "../../../src/core/item/strip";
import { DEFAULT_SETTINGS } from "../../../src/core/store/settings";
import { T0 } from "../../support/keys";

const POLL = "qna:2b3b5c56de32";

// A strip on the poll that reads `text`, with no time to go at.
function strip(text: string, undoable: boolean): Strip {
  return { text, undoable, tone: "neutral", target: POLL, untilMs: null, holdId: null };
}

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
