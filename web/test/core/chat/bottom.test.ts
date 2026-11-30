// What the chat's pinned bottom decides beside its model (the system
// design's S7.2; the look-and-feel addendum, 4.5 and 12.2 rule 7): how many
// rows the composer has, what its leaving writes, whether it offers Not a
// question, and that one write of the bottom's is under way at a time, its
// controls held from the press until the write has its answer. This
// client's own cases: the native screen kept these in its view, and no
// Swift test names them.
import { describe, expect, it } from "vitest";
import { BottomWrites, COMPOSER_ROWS, composerRows, leaveWord, offersNotAQuestion } from "../../../src/core/chat/bottom";
import type { ChatView } from "../../../src/core/chat/model";

// A chat that needs the pane, by id.
function needsPane(id: string): Pick<ChatView, "id" | "bottom"> {
  return { id, bottom: { type: "needsPane", reason: "Answer at the terminal." } };
}

describe("the chat's pinned bottom", () => {
  it("theComposersRowsFollowItsLinesFromOneToSix", () => {
    expect(COMPOSER_ROWS).toBe(6);
    expect(["", "one line", "one\ntwo", "one\n", "1\n2\n3\n4\n5\n6", "1\n2\n3\n4\n5\n6\n7", "\n".repeat(40)].map(composerRows)).toEqual([1, 1, 2, 2, 6, 6, 6]);
    // A line is what a line feed ends: a long line that wraps is one, since no script measures the field.
    expect(composerRows("word ".repeat(400))).toBe(1);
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
