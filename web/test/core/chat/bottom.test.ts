// What the chat's pinned bottom decides beside its model (the system
// design's S7.2; the look-and-feel addendum, 4.5 and 12.2 rule 7): how many
// rows the composer has, what its leaving writes, whether it offers Not a
// question, and that one write of the bottom's is under way at a time, its
// controls held from the press until the write has its answer. This
// client's own cases: the native screen kept these in its view, and no
// Swift test names them.
import { describe, expect, it } from "vitest";
import { BottomWrites, COMPOSER_ROWS, composerRows, leaveWord, offersNotAQuestion, wrappedRows } from "../../../src/core/chat/bottom";
import type { ChatView } from "../../../src/core/chat/model";

// A chat that needs the pane, by id.
function needsPane(id: string): Pick<ChatView, "id" | "bottom"> {
  return { id, bottom: { type: "needsPane", reason: "Answer at the terminal." } };
}

describe("the chat's pinned bottom", () => {
  it("theComposersRowsFollowItsLinesFromOneToSix", () => {
    expect(COMPOSER_ROWS).toBe(6);
    expect(["", "one line", "one\ntwo", "one\n", "1\n2\n3\n4\n5\n6", "1\n2\n3\n4\n5\n6\n7", "\n".repeat(40)].map((text) => composerRows(text))).toEqual([1, 1, 2, 2, 6, 6, 6]);
    // By its text alone a long line that wraps is one: the rows it takes in the field are the field's to say.
    expect(composerRows("word ".repeat(400))).toBe(1);
  });

  // John's item of 2026-11-30: a long line that wrapped showed its second row cut in half, the field having grown by line
  // feeds alone. The rows the text takes in the field as it wraps count too, to the same six, past which the field
  // scrolls in itself.
  it("theComposersRowsFollowItsWrappedTextToo", () => {
    expect([composerRows("a long line", 2), composerRows("a long line", 1), composerRows("one\ntwo", 3), composerRows("1\n2\n3", 2)]).toEqual([2, 1, 3, 3]);
    expect([composerRows("word ".repeat(400), 40), composerRows("", 1), composerRows("x", 0), composerRows("x", Number.NaN)]).toEqual([6, 1, 1, 1]);
    // The rows a field's text takes, of the height of its content, its padding and a line's height, each in pixels:
    // the field as its style sheet has it, a line of 23.2 px in 8 px of padding above and below.
    const rows = (scrollHeight: number): number => wrappedRows(scrollHeight, 16, 23.2);
    expect([rows(39.2), rows(42), rows(62.4), rows(62), rows(85.6), rows(155.2), rows(944)]).toEqual([1, 1, 2, 2, 3, 6, 40]);
    // A field that is not laid out, or whose measures cannot be read, has the one row.
    expect([rows(0), wrappedRows(62.4, 16, 0), wrappedRows(62.4, Number.NaN, 23.2), wrappedRows(Number.NaN, 16, 23.2), wrappedRows(62.4, 16, Number.NaN)]).toEqual([1, 1, 1, 1, 1]);
  });

  it("leavingAChatIsDoneForNowAndLeavingAnyOtherItemMarksItRead", () => {
    expect(leaveWord("chat:e6f7a8b9-1794060000")).toBe("done");
    expect(leaveWord("page:fedcba9876543210fedcba9876543210")).toBe("read");
  });

  it("notAQuestionIsOfferedOnlyUnderABarThatNeedsThePaneOfAnItemThatIsNoChatByItsId", () => {
    expect(offersNotAQuestion(needsPane("page:fedcba9876543210fedcba9876543210"))).toBe(true);
    // hera takes no such mark for a chat (C3.3).
    expect(offersNotAQuestion(needsPane("chat:e6f7a8b9-1794060000"))).toBe(false);
    for (const type of ["send", "doneForNow", "next"] as const) expect(offersNotAQuestion({ id: "page:fedcba9876543210fedcba9876543210", bottom: { type } }), type).toBe(false);
  });

  it("oneWriteOfTheBottomsIsUnderWayAtATimeAndItsControlsAreHeldFromThePress", async () => {
    const writes = new BottomWrites();
    const drawn: boolean[] = [];
    writes.changes.subscribe(() => drawn.push(writes.busy));
    let begun = 0, answer: () => void = () => undefined;
    const write = (): Promise<void> => {
      begun += 1;
      return new Promise<void>((resolve) => {
        answer = resolve;
      });
    };
    const first = writes.run(write);
    // The write is begun inside the press, before anything is waited for, and the controls are held from there.
    expect([begun, writes.busy, drawn]).toEqual([1, true, [true]]);
    // A second press meanwhile begins nothing.
    await writes.run(write);
    expect(begun).toBe(1);
    answer();
    await first;
    expect([writes.busy, drawn]).toEqual([false, [true, false]]);
    // The next press is taken again.
    const second = writes.run(write);
    expect(begun).toBe(2);
    answer();
    await second;
  });

  it("aWriteThatFailsLetsTheControlsGoAllTheSameAndAScreenThatHasGoneBeginsNone", async () => {
    const writes = new BottomWrites();
    let told = 0;
    writes.changes.subscribe(() => {
      told += 1;
    });
    await expect(writes.run(() => Promise.reject(new Error("the write failed")))).rejects.toThrow("the write failed");
    expect([writes.busy, told]).toEqual([false, 2]);
    // The screen goes while a write is out: its answer tells no one, and no later press begins a write.
    let answer: () => void = () => undefined;
    const out = writes.run(() => new Promise<void>((resolve) => {
      answer = resolve;
    }));
    expect(told).toBe(3);
    writes.gone();
    answer();
    await out;
    let begun = 0;
    await writes.run(async () => {
      begun += 1;
    });
    expect([begun, told]).toEqual([0, 3]);
  });
});
