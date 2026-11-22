// The quick replies' editor's rules (the look's addendum, section 8): what
// the list takes, what it refuses and with which line, and a reply's removal
// and its move by one place. The first block is the plan's own case; the
// second this client's own.
//
// Every character outside ASCII is written as its escape.
import { describe, expect, it } from "vitest";
import { replyAdded, replyEdited, replyMoved, replyRefusalLine, replyRemoved } from "../../../src/core/settings/quickReplies";
import { QUICK_REPLIES_MAX, QUICK_REPLY_MAX_CHARS, readSettings } from "../../../src/core/store/settings";

// A list of `n` replies, r0 to r<n-1>.
const filled = (n: number): string[] => Array.from({ length: n }, (_, i) => "r" + i);

describe("the quick replies' list: the plan's own case", () => {
  it("theListTakesWhatA8AllowsAndSaysWhyItRefuses", () => {
    expect(replyAdded(["On it"], "  Looks good  ")).toEqual({ list: ["On it", "Looks good"], refusal: null, length: 10 });
    expect(replyAdded(["On it"], "On it")).toMatchObject({ list: ["On it"], refusal: "repeated" });
    expect(replyAdded([], "x".repeat(41))).toEqual({ list: [], refusal: "tooLong", length: 41 });
    expect(replyAdded(Array.from({ length: 12 }, (_, i) => "r" + i), "one more")).toMatchObject({ refusal: "full" });
    expect(replyAdded(["On it"], "   ")).toMatchObject({ list: ["On it"], refusal: "empty" });
    expect(replyEdited(["On it", "Later"], 1, "On it").refusal).toBe("repeated");
    expect(replyEdited(["On it", "Later"], 1, "Later").list).toEqual(["On it", "Later"]);            // its own text is no repeat
    expect(replyEdited(["On it", "Later"], 0, " ").list).toEqual(["Later"]);
    expect([replyMoved(["a", "b", "c"], 2, true), replyMoved(["a", "b", "c"], 0, true), replyMoved(["a", "b", "c"], 2, false), replyRemoved(["a", "b"], 0)])
      .toEqual([["a", "c", "b"], ["a", "b", "c"], ["a", "b", "c"], ["b"]]);
    expect([replyRefusalLine(replyAdded([], "x".repeat(41))), replyRefusalLine(replyAdded(["a"], "a")), replyRefusalLine(replyAdded(["a"], " "))])
      .toEqual(["Not added: at most 40 characters, this one has 41.", "Not added: already in the list.", null]);
  });
});

describe("the quick replies' list: this client's own", () => {
  it("aReplyJoinsTrimmedAtTheEndUpToTheTwelfth", () => {
    expect([QUICK_REPLIES_MAX, QUICK_REPLY_MAX_CHARS]).toEqual([12, 40]);
    expect(replyAdded([], "\n On it\t ")).toEqual({ list: ["On it"], refusal: null, length: 5 });
    expect(replyAdded(filled(11), "x".repeat(40))).toEqual({ list: [...filled(11), "x".repeat(40)], refusal: null, length: 40 });
    expect(replyAdded(filled(12), "one more")).toEqual({ list: filled(12), refusal: "full", length: 8 });
    // The first reason that holds is the one given: a full list still says what is wrong with the text itself.
    expect([replyAdded(filled(12), " ").refusal, replyAdded(filled(12), "x".repeat(41)).refusal, replyAdded(filled(12), " r3 ").refusal])
      .toEqual(["empty", "tooLong", "repeated"]);
    expect(replyAdded(["On it"], " On it ")).toEqual({ list: ["On it"], refusal: "repeated", length: 5 });
    expect(replyAdded(["On it"], "   ")).toEqual({ list: ["On it"], refusal: "empty", length: 0 });
    // What every list given back spells is a list the settings keep.
    const kept = replyAdded(replyAdded([], " On it ").list, "Later").list;
    expect(readSettings({ quick_replies: kept }).quick_replies).toEqual(["On it", "Later"]);
  });

  it("theLengthIsTheTrimmedTextsCodePoints", () => {
    // U+1F600 is one code point and two units of UTF-16: forty of them are forty characters.
    expect(replyAdded([], " " + "\u{1F600}".repeat(40) + " ")).toEqual({ list: ["\u{1F600}".repeat(40)], refusal: null, length: 40 });
    expect(replyAdded([], "\u{1F600}".repeat(41))).toEqual({ list: [], refusal: "tooLong", length: 41 });
    // A reply is one line: a text of two is refused as too long, with the length it has.
    const twoLines = replyAdded(["a"], "On\nit");
    expect(twoLines).toEqual({ list: ["a"], refusal: "tooLong", length: 5 });
    expect(replyRefusalLine(twoLines)).toBe("Not added: at most 40 characters, this one has 5.");
  });

  it("anEditIsJudgedAgainstTheOtherReplies", () => {
    expect(replyEdited(["On it", "Later"], 1, "  Tomorrow ")).toEqual({ list: ["On it", "Tomorrow"], refusal: null, length: 8 });
    expect(replyEdited(["On it", "Later"], 0, "Later")).toEqual({ list: ["On it", "Later"], refusal: "repeated", length: 5 });
    expect(replyEdited(["On it", "Later"], 1, "x".repeat(41))).toEqual({ list: ["On it", "Later"], refusal: "tooLong", length: 41 });
    // Its own text, also with space around it, is no repeat, and a full list takes an edit: it is no thirteenth reply.
    expect(replyEdited(["On it", "Later"], 1, " Later ")).toEqual({ list: ["On it", "Later"], refusal: null, length: 5 });
    expect(replyEdited(filled(12), 11, "changed")).toEqual({ list: [...filled(11), "changed"], refusal: null, length: 7 });
    expect(replyEdited(filled(12), 11, "r0").refusal).toBe("repeated");
    // An empty text removes the reply, and is no refusal.
    expect(replyEdited(["On it", "Later"], 1, "")).toEqual({ list: ["On it"], refusal: null, length: 0 });
    expect(replyRefusalLine(replyEdited(["On it", "Later"], 0, " \n "))).toBeNull();
    // A place the list does not have changes nothing.
    for (const index of [-1, 2, 0.5, NaN])
      expect(replyEdited(["On it", "Later"], index, "Now"), String(index)).toEqual({ list: ["On it", "Later"], refusal: null, length: 3 });
  });

  it("aReplyIsRemovedAndMovedByOnePlace", () => {
    expect([replyRemoved(["a", "b", "c"], 1), replyRemoved(["a"], 0), replyRemoved(["a", "b"], 2), replyRemoved(["a", "b"], -1), replyRemoved([], 0)])
      .toEqual([["a", "c"], [], ["a", "b"], ["a", "b"], []]);
    expect([replyMoved(["a", "b", "c"], 1, true), replyMoved(["a", "b", "c"], 1, false), replyMoved(["a", "b", "c"], 0, false)])
      .toEqual([["b", "a", "c"], ["a", "c", "b"], ["b", "a", "c"]]);
    // A place the list does not have moves nothing, and nor does a list of one.
    expect([replyMoved(["a", "b"], 2, true), replyMoved(["a", "b"], -1, false), replyMoved(["a", "b"], 0.5, false), replyMoved(["a"], 0, true), replyMoved(["a"], 0, false)])
      .toEqual([["a", "b"], ["a", "b"], ["a", "b"], ["a"], ["a"]]);
  });

  it("noRuleChangesTheListItWasGiven", () => {
    const list: readonly string[] = Object.freeze(["a", "b", "c"]);
    const results = [replyAdded(list, "d").list, replyAdded(list, "a").list, replyEdited(list, 0, "z").list, replyEdited(list, 0, "").list, replyRemoved(list, 0),
      replyMoved(list, 0, false), replyMoved(list, 0, true)];
    expect(list).toEqual(["a", "b", "c"]);
    // Each result is a list of its own, the refused and the unmoved ones too.
    for (const result of results) expect(result).not.toBe(list);
  });

  it("eachRefusalHasItsLineButAnEmptyText", () => {
    expect(replyRefusalLine(replyAdded(filled(12), "one more"))).toBe("Not added: the list holds 12.");
    expect(replyRefusalLine(replyAdded(["a"], " a "))).toBe("Not added: already in the list.");
    expect(replyRefusalLine(replyAdded([], "x".repeat(57)))).toBe("Not added: at most 40 characters, this one has 57.");
    expect([replyRefusalLine(replyAdded([], "")), replyRefusalLine(replyAdded([], "On it")), replyRefusalLine(replyEdited(["a", "b"], 0, "c"))]).toEqual([null, null, null]);
  });
});
