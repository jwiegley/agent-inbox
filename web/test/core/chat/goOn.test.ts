// Where Next and Done for now go from a chat (the system design's S5.7; the
// pre-flight's D8): back, where the chat was pushed over an item's screen,
// and else on through the pass the item's screen walks. And what the
// leaving of a chat and a send that goes on do around that: nothing inside
// the bottom's wait (D4), and nothing once the screen shows another chat.
// Which item the pass then comes to is the item screen's model's, held by
// `fromAChatThePassGoesToTheFirstItemItWouldComeTo` of
// test/core/item/screenModel.test.ts.
import { describe, expect, it } from "vitest";
import { cleanHistoryState } from "../../../src/core/app/routes";
import { answerTaken, goesOn, leaveAndGoOn, repliesPark, thenIfStillShown } from "../../../src/core/chat/goOn";
import type { Leaving } from "../../../src/core/chat/goOn";

// A chat's model as the leaving reads it, noting what it was asked; `waits` says whether the bottom's controls wait.
function leaving(done: string[], waits: boolean): Leaving {
  return {
    still: { waits: () => waits },
    leave: async () => {
      done.push("leave");
    },
    notAQuestion: async () => {
      done.push("noise");
    },
    flag: async () => {
      done.push("flag");
    },
  };
}

describe("where a chat goes on to", () => {
  it("aChatPushedOverAnItemsScreenGoesBackAndAnyOtherGoesOnThroughThePass", () => {
    expect(goesOn({ v: 1, item_id: "chat:e6f7a8b9-1794060000", from: "item" })).toBe("back");
    expect(goesOn({ v: 1, item_id: "chat:e6f7a8b9-1794060000" })).toBe("pass");
    expect(goesOn({ v: 1 })).toBe("pass");
    // Only the client's own word says so: a state read back with any other value under `from` holds none.
    expect(goesOn(cleanHistoryState({ v: 1, from: "item" }))).toBe("back");
    for (const other of ["stream", "chat", "", 1, true, null]) expect(goesOn(cleanHistoryState({ v: 1, from: other })), String(other)).toBe("pass");
  });

  // J210: a reply parks the chat and takes the screen on exactly where going on leads through the pass.
  it("aReplyParksAChatThatStandsInThePassAndNoneThatWasPushedOverAnItem", () => {
    expect(repliesPark({ v: 1, item_id: "chat:e6f7a8b9-1794060000" })).toBe(true);
    expect(repliesPark({ v: 1 })).toBe(true);
    expect(repliesPark({ v: 1, item_id: "chat:e6f7a8b9-1794060000", from: "item" })).toBe(false);
    // By the client's own word alone, as the way on is.
    expect(repliesPark(cleanHistoryState({ v: 1, from: "item" }))).toBe(false);
    for (const other of ["stream", "chat", "", 1, true, null]) expect(repliesPark(cleanHistoryState({ v: 1, from: other })), String(other)).toBe(true);
  });

  // J210: from a pinned question's option the screen goes on once the flow has taken the answer, held or kept, and for nothing else.
  it("anAnswerIsTakenWhenTheFlowHoldsOrKeepsItAndNotWhenItIsRefusedUncertainOrNeverMade", () => {
    expect(answerTaken({ type: "held", holdId: "hold-1" })).toBe(true);
    expect(answerTaken({ type: "queued" })).toBe(true);
    expect(answerTaken({ type: "refused", line: "That question changed." })).toBe(false);
    expect(answerTaken({ type: "uncertain", line: "Uncertain: check the session" })).toBe(false);
    expect(answerTaken(null)).toBe(false);
  });

  it("leavingWritesThroughTheModelAndThenGoesOn", () => {
    const done: string[] = [];
    const goOn = (): void => {
      done.push("on");
    };
    expect(leaveAndGoOn(leaving(done, false), "leave", goOn)).toBe(true);
    expect(done).toEqual(["leave", "on"]);
    done.length = 0;
    expect(leaveAndGoOn(leaving(done, false), "notAQuestion", goOn)).toBe(true);
    expect(done).toEqual(["noise", "on"]);
    // Flag, which leaves the chat with everything of its session (J272).
    done.length = 0;
    expect(leaveAndGoOn(leaving(done, false), "flag", goOn)).toBe(true);
    expect(done).toEqual(["flag", "on"]);
  });

  // The model takes no leaving inside the wait (D4): a press there must not go on either, or the chat would be passed with nothing written.
  it("insideTheBottomsWaitALeavingWritesNothingAndGoesNowhere", () => {
    const done: string[] = [];
    for (const how of ["leave", "notAQuestion", "flag"] as const)
      expect(leaveAndGoOn(leaving(done, true), how, () => done.push("on")), how).toBe(false);
    expect(done).toEqual([]);
  });

  it("whatFollowsAWaitIsDoneOnlyOnTrueAndOnlyWhileTheScreenStillShowsTheChat", async () => {
    const done: string[] = [];
    const then = (word: string) => (): void => {
      done.push(word);
    };
    await thenIfStillShown(Promise.resolve(true), () => true, then("went"));
    await thenIfStillShown(Promise.resolve(false), () => true, then("not taken"));
    await thenIfStillShown(Promise.resolve(true), () => false, then("another chat"));
    expect(done).toEqual(["went"]);
    // Whether the screen still shows the chat is asked once the wait is over, never at the press.
    let shown = true, release: (taken: boolean) => void = () => undefined;
    const waited = thenIfStillShown(new Promise<boolean>((resolve) => {
      release = resolve;
    }), () => shown, then("late"));
    shown = false;
    release(true);
    await waited;
    expect(done).toEqual(["went"]);
  });
});
