// The text of a Reply, of a No, then chat and of a steward's condition,
// judged at the tap as hera judges it (C3.3, CC-24, CC-50), with every
// character kept. Three groups of tests.
//
// The first is the plan's own. The second is the three tests of
// ReplyFlowContractTests.swift on the text itself, each under its Swift name
// and for what `replyRefusal` gives back, the Swift's `ReplyText.refusal`:
// that the sheet keeps the text and its line, and that no request is made,
// is the answer flow's (W2's Task 18). The last is this client's own.
//
// Every character outside ASCII, and every invisible one, is written as its
// escape.
import { describe, expect, it } from "vitest";
import {
  CONDITION_LIMIT, REPLY_LIMIT, REPLY_RAW_LIMIT, TYPED_COUNT_FROM, TYPED_LIMIT, conditionRefusal, isRemoved, looksLikeCommand, replyRefusal, sanitized, saysItTakesWords, takesWords,
  typedCounter, typedLength, typedRefusal, typedState,
} from "../../../src/core/item/replyText";
import { decodeItem } from "../../../src/core/wire/item";
import type { Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { fixture, readText, repoRoot } from "../../support/node";

const TOO_LONG = "Too long: at most 2000 characters.";
const NOTHING = "Nothing to send.";
const ONE_LINE = "One line only: no line break or tab.";

describe("a Reply's text, judged at the tap", () => {
  it("the text is judged as hera judges it, with every character kept", () => {
    expect(replyRefusal("Rename the columns only; keep the index as it is.")).toBeNull();
    expect(replyRefusal("x".repeat(2000))).toBeNull();
    expect(replyRefusal("x".repeat(2001))).toBe("Too long: at most 2000 characters.");
    expect(replyRefusal("\u{1F642}".repeat(2000))).toBeNull(); // 2,000 code points, 4,000 UTF-16 units
    expect(replyRefusal("x".repeat(2000) + "\u200B")).toBeNull(); // the limit counts what hera keeps
    expect(replyRefusal("x".repeat(16_001))).toBe("Too long: at most 2000 characters.");
    for (const empty of ["", "   ", "\u200B\u00AD", " \u2060 "]) expect(replyRefusal(empty), JSON.stringify(empty)).toBe("Nothing to send.");
    for (const broken of ["a\nb", "a\rb", "a\tb", "a\u000Bb", "a\u001Bb", "a\u007Fb", "a\u0085b", "a\u2028b", "a\u2029b"])
      expect(replyRefusal(broken), JSON.stringify(broken)).toBe("One line only: no line break or tab.");
    expect(conditionRefusal("y".repeat(301))).toBe("Too long: at most 300 characters.");
    expect(conditionRefusal("only on the staging lock")).toBeNull();
  });

  // C8.19 and C3.3 (John's word of 2026-11-30): a typed answer into a session's own question, a Reply via
  // `native-text`, is one line of 1 to 500 characters. It is judged as a Reply's text is, against that limit and with
  // its own line: a line break typed in the sheet is refused, with the text kept, and never made a space.
  it("a typed answer is one line of five hundred characters at the most", () => {
    expect(TYPED_LIMIT).toBe(500);
    expect([typedRefusal("Use the staging lock."), typedRefusal("x"), typedRefusal("x".repeat(500)), typedRefusal("\u{1F642}".repeat(500))]).toEqual([null, null, null, null]);
    expect([typedRefusal("x".repeat(501)), typedRefusal("x".repeat(2000)), typedRefusal("x".repeat(16_001))]).toEqual(Array.from({ length: 3 }, () => "Too long: at most 500 characters."));
    for (const empty of ["", "   ", "\u200B\u00AD"]) expect(typedRefusal(empty), JSON.stringify(empty)).toBe(NOTHING);
    for (const broken of ["a\nb", "a\rb", "a\tb", "a\u2028b", "first line\nsecond line"]) expect(typedRefusal(broken), JSON.stringify(broken)).toBe(ONE_LINE);
    // A Reply by the router keeps its own limit.
    expect([replyRefusal("x".repeat(501)), replyRefusal("x".repeat(2001))]).toEqual([null, TOO_LONG]);
  });

  it("a command is read by its first character that is not white space", () => {
    expect([looksLikeCommand("/compact"), looksLikeCommand("  !ls"), looksLikeCommand("\u200B/model"), looksLikeCommand("run /compact"), looksLikeCommand("")]).toEqual([true, true, true, false, false]);
  });
});

describe("ReplyFlowContractTests.swift, on the text", () => {
  // Review Focus 1 of the native plan. The Swift sends each text through the
  // flow, which refuses it with the line `ReplyText.refusal` gave.
  it("aLineBreakIsRefusedAtTheTapAndKept", () => {
    for (const text of ["Rename the columns\nonly", "a\u2028b", "a\u2029b", "a\tb", "a\rb"])
      expect(replyRefusal(text), JSON.stringify(text)).toBe(ONE_LINE);
    expect(replyRefusal("\u00E9".repeat(2001))).toBe(TOO_LONG);
    expect(replyRefusal("  ")).toBe(NOTHING);
    expect(replyRefusal("a".repeat(2000))).toBeNull();
    expect(replyRefusal("a\u000Bb")).toBe(ONE_LINE);
    expect(replyRefusal("a\u0085b")).toBe(ONE_LINE);
    expect(replyRefusal("\n")).toBe(NOTHING);
    expect(replyRefusal("\n".repeat(2001) + "a")).toBe(TOO_LONG);
    expect(REPLY_LIMIT).toBe(2000);
  });

  // The check at the tap refuses hera's whole set, any control character (Cc)
  // or U+2028 or U+2029, with the same line; and decides `Nothing to send.`
  // and the limit on the text with hera's removed set (C0.4) taken out.
  it("everyControlCharacterIsRefusedAtTheTapAndKept", () => {
    for (const text of ["a\u0001b", "a\u001B[0mb", "a\u007Fb", "a\u0000b", "a\u0085b", "a\u009Fb", "a\u000Cb"])
      expect(replyRefusal(text), JSON.stringify(text)).toBe(ONE_LINE);
    for (const text of ["\u0001", "\u200B", " \u200B\u0001 ", "\u{E0041}\uFEFF", "\r\n"])
      expect(replyRefusal(text), JSON.stringify(text)).toBe(NOTHING);
    // A format character inside a text is taken out before it is judged: no one_line for it, and nothing refused.
    expect(replyRefusal("a\u200Bb\u00ADc")).toBeNull();
  });

  // The limit counts code points (a decomposed e with an acute accent is
  // two), of the text with hera's removed set taken out, so that emoji joined
  // by U+200D, which hera removes, count as hera counts them.
  it("theLimitCountsTheScalarsHeraKeeps", () => {
    expect(replyRefusal("e\u0301".repeat(1001))).toBe(TOO_LONG);
    expect(replyRefusal("e\u0301".repeat(1000))).toBeNull();
    expect(replyRefusal("a\u200D".repeat(1500))).toBeNull();
    expect(replyRefusal("a\u200D".repeat(2001))).toBe(TOO_LONG);
    // hera refuses a text of more than 16,000 scalars as typed before it sanitizes it.
    expect(replyRefusal("\u200B".repeat(16_001))).toBe(TOO_LONG);
  });
});

describe("the text's own rules", () => {
  // The pairs of `_FORBIDDEN` as the gateway's sanitizer prints them: hera is
  // the judge of what it removes, so the set is read from its own file.
  function herasForbidden(): Array<[number, number]> {
    const source = readText(repoRoot + "/gateway/agent_inbox/sanitize.py");
    const tuple = /^_FORBIDDEN = \(([^#]*?)\)\)\n/m.exec(source)?.[1] ?? "";
    return [...tuple.matchAll(/\((0x[0-9A-F]+), (0x[0-9A-F]+)/g)].map((pair) => [Number(pair[1]), Number(pair[2])]);
  }

  it("theRemovedSetIsHerasForbiddenSetRangeForRange", () => {
    const ranges = herasForbidden();
    expect(ranges).toHaveLength(23);
    expect(ranges[0]).toEqual([0x0000, 0x0008]);
    expect(ranges[22]).toEqual([0xE0000, 0xE007F]);
    const forbidden = (code: number): boolean => ranges.some(([first, last]) => first <= code && code <= last);
    // Each range's two ends and the code point on either side of it, then every code point up to the Tags block's end.
    for (const [first, last] of ranges)
      for (const code of [first - 1, first, last, last + 1].filter((one) => one >= 0))
        expect(isRemoved(code), "U+" + code.toString(16)).toBe(forbidden(code));
    const differing: number[] = [];
    for (let code = 0; code <= 0xE0080; code += 1) if (isRemoved(code) !== forbidden(code)) differing.push(code);
    expect(differing).toEqual([]);
    // TAB and LF are the two controls hera keeps, and no surrogate is in the set.
    expect([0x09, 0x0A, 0x20, 0xD800, 0xDFFF, 0x10FFFF].map(isRemoved)).toEqual([false, false, false, false, false, false]);
  });

  it("sanitizedMakesEveryLineEndAnLfThenTakesTheRemovedSetOut", () => {
    expect(sanitized("a\r\nb\rc\nd")).toBe("a\nb\nc\nd");
    expect(sanitized("\r\r\n\n\r")).toBe("\n\n\n\n");
    expect(sanitized("a\u200Bb\u00ADc\u001Bd\u{E0041}e\uFEFF")).toBe("abcde");
    // What hera keeps stays as typed: a tab, a space at either end, a run of spaces, and a character outside the BMP.
    expect(sanitized("  a\t b  \u{1F642}\u00E9 ")).toBe("  a\t b  \u{1F642}\u00E9 ");
    expect(sanitized("")).toBe("");
  });

  it("whiteSpaceOfAnyKindAloneIsNothingToSend", () => {
    for (const blank of ["\u00A0", "\u3000\u2003", " \u2028 ", "\t", "\u0085", " \u202F\u205F\u1680 "])
      expect(replyRefusal(blank), JSON.stringify(blank)).toBe(NOTHING);
    // U+200B is no white space, but hera removes it; U+2800, a blank Braille pattern, is neither, and is text.
    expect(replyRefusal("\u2800")).toBeNull();
  });

  it("theRefusalsComeInHerasOrder", () => {
    expect(REPLY_RAW_LIMIT).toBe(16_000);
    // As typed, 16,000 code points are judged on, and 16,001 are too long whatever would be left of them.
    expect(replyRefusal("\u200B".repeat(16_000))).toBe(NOTHING);
    expect(replyRefusal("\u{E0041}".repeat(16_001))).toBe(TOO_LONG);
    expect(replyRefusal("\u{E0041}".repeat(15_999) + "a")).toBeNull();
    // Nothing to send comes before the limit, and the limit before the one line.
    expect(replyRefusal("\n".repeat(2001))).toBe(NOTHING);
    expect(replyRefusal("a\n".repeat(1001))).toBe(TOO_LONG);
    expect(replyRefusal("a\n".repeat(1000))).toBe(ONE_LINE);
    // A character outside the BMP is one code point at either limit.
    expect(replyRefusal("\u{1F642}".repeat(2001))).toBe(TOO_LONG);
    expect(replyRefusal("\u{1F642}".repeat(16_000))).toBe(TOO_LONG);
  });

  it("aConditionIsJudgedInTheSameOrderAgainst300", () => {
    const tooLong = "Too long: at most 300 characters.";
    expect(CONDITION_LIMIT).toBe(300);
    expect(conditionRefusal("y".repeat(300))).toBeNull();
    expect(conditionRefusal("\u{1F642}".repeat(300))).toBeNull();
    expect(conditionRefusal("y".repeat(300) + "\u200B")).toBeNull();
    expect(conditionRefusal("\u{1F642}".repeat(301))).toBe(tooLong);
    expect(conditionRefusal("y".repeat(16_001))).toBe(tooLong);
    expect(conditionRefusal("\u200B".repeat(16_001))).toBe(tooLong);
    for (const empty of ["", "  ", "\u200B", "\r\n"]) expect(conditionRefusal(empty), JSON.stringify(empty)).toBe(NOTHING);
    expect(conditionRefusal("a\n".repeat(151))).toBe(tooLong);
    for (const broken of ["only on\nthe staging lock", "a\tb", "a\rb", "a\u001Bb", "a\u2028b", "a\u2029b"])
      expect(conditionRefusal(broken), JSON.stringify(broken)).toBe(ONE_LINE);
    // A Reply's limit is not a condition's.
    expect(replyRefusal("y".repeat(301))).toBeNull();
  });

  it("aCommandIsReadOffTheTextAsHeraWouldReceiveIt", () => {
    expect(["!", "/", "\t/help", "\n!ls", "\u00A0/x", "\u3000!x", "\u200B\u00AD \u2060/model"].map(looksLikeCommand)).toEqual(
      [true, true, true, true, true, true, true]);
    expect([" ", "\u200B", "a/b", "\\compact", "?help", "\uFF01ls", "\u2800/x"].map(looksLikeCommand)).toEqual(
      [false, false, false, false, false, false, false]);
  });
});

// J189 and CC-166 (John, 2026-12-08, of the row of a question that takes only his words: "it's visible in the Inbox
// but I can't actually answer"): hera types his answer into such a question herself, and serves it with no option and
// its Reply enabled via `native-text`. These are the page's own rules for it: which item is one, and what the field
// of its answer says of a text.
describe("a question that only his words answer", () => {
  const TYPED = "A typed answer: answer at the terminal";
  const poll = (): Item => decodeItem(parseJson(fixture("c17-poll")));
  const escape = (enabled: boolean, via: string | null): Item["escapes"]["reply"] => ({ enabled, via, reason: enabled ? null : TYPED });
  const asked = (change: Partial<Item> = {}, reply: Item["escapes"]["reply"] = escape(true, "native-text")): Item => {
    const of = poll();
    return { ...of, options: [], escapes: { ...of.escapes, reply, chat: escape(false, null) }, ...change };
  };

  it("itIsAPollOrAYesNoWithNoOptionWhoseReplyHeraTypes", () => {
    expect(takesWords(asked())).toBe(true);
    expect(takesWords(asked({ kind: "yesno" }))).toBe(true);
    // With an option it is answered by its options, and its Reply stays the sheet's (C8.19).
    expect(takesWords(asked({ options: poll().options }))).toBe(false);
    expect(takesWords(asked({ options: poll().options!.slice(0, 1) }))).toBe(false);
    // Every option disabled is no option he can choose (CC-168, the box at its typed answer's editor): only his words answer it. One enabled is one.
    const off = poll().options!.map((option) => ({ ...option, enabled: false, disabled_reason: "The box is at its typed answer: reply in words" }));
    expect([takesWords(asked({ options: off })), saysItTakesWords(asked({ options: off })), saysItTakesWords(asked())]).toEqual([true, false, true]);
    expect(takesWords(asked({ options: [off[0]!, { ...off[1]!, enabled: true, disabled_reason: null }] }))).toBe(false);
    // And with its Reply disabled too, as where the editor holds words, it is none.
    expect([takesWords(asked({ options: off }, escape(false, null))), saysItTakesWords(asked({ options: off }, escape(false, null)))]).toEqual([false, false]);
    // Options withheld are not none.
    expect(takesWords(asked({ options: null }))).toBe(false);
    // A Reply hera disables, as on the question she cannot type into (J189's first form); one that goes another way; and none.
    expect(takesWords(asked({}, escape(false, null)))).toBe(false);
    expect(takesWords(asked({}, escape(false, "native-text")))).toBe(false);
    for (const via of ["router-text", "steward-condition", null]) expect(takesWords(asked({}, escape(true, via))), String(via)).toBe(false);
    expect(takesWords(asked({}, null))).toBe(false);
    // No other kind, and no item with a value this build does not know.
    for (const kind of ["notice", "chat"]) expect(takesWords(asked({ kind })), kind).toBe(false);
    expect(takesWords(asked({ kind: "survey" }))).toBe(false);
    expect(takesWords(asked({ state: "paused" }))).toBe(false);
    // Its other fields are not asked: its mark for the terminal, its state, its risk.
    const of = asked();
    expect(takesWords({ ...of, risk: { ...of.risk, level: "risky" }, positron: true })).toBe(true);
  });

  it("theCountComesNearTheLimitAndCountsWhatHeraCounts", () => {
    expect([TYPED_LIMIT, TYPED_COUNT_FROM]).toEqual([500, 400]);
    // The limit is hera's own number, read from her sanitizer, and the gateway's executor types no more.
    expect(readText(repoRoot + "/gateway/agent_inbox/sanitize.py")).toContain("\nNATIVE_TEXT_MOST = 500  #");
    expect(readText(repoRoot + "/gateway/agent_inbox/executors/native.py")).toContain("\nTYPED_MOST = NATIVE_TEXT_MOST  #");
    expect(["", "x", "x".repeat(399)].map(typedCounter)).toEqual([null, null, null]);
    expect(typedCounter("x".repeat(400))).toBe("400 of 500 characters");
    expect(typedCounter("x".repeat(500))).toBe("500 of 500 characters");
    expect(typedCounter("x".repeat(501))).toBe("501 of 500 characters");
    expect(typedCounter("x".repeat(2600))).toBe("2600 of 500 characters");
    // Code points, and what her sanitizer keeps: a character outside the BMP is one, one she removes is none.
    expect([typedLength("\u{1F642}".repeat(3)), typedLength("a\u200Bb\u00ADc"), typedLength("  a b  "), typedLength("")]).toEqual([3, 3, 7, 0]);
    expect(typedCounter("\u{1F642}".repeat(400))).toBe("400 of 500 characters");
    expect(typedCounter("x".repeat(399) + "\u200B")).toBeNull();
  });

  it("theFieldsSendTakesAPressForATextThatCanBeSentAndSaysWhyNotForOneThatCannot", () => {
    const TOO_LONG_TYPED = "Too long: at most 500 characters.";
    // Nothing typed: Send is disabled and nothing is said.
    expect(typedState("", null, false)).toEqual({ count: null, line: null, canSend: false });
    expect(typedState("Use the staging lock.", null, false)).toEqual({ count: null, line: null, canSend: true });
    // A Send that is out takes no second press.
    expect(typedState("Use the staging lock.", null, true)).toEqual({ count: null, line: null, canSend: false });
    // At the limit it goes; one past it does not, and the reason is drawn with the count.
    expect(typedState("x".repeat(500), null, false)).toEqual({ count: "500 of 500 characters", line: null, canSend: true });
    expect(typedState("x".repeat(501), null, false)).toEqual({ count: "501 of 500 characters", line: TOO_LONG_TYPED, canSend: false });
    expect(typedState("x".repeat(460), null, false)).toEqual({ count: "460 of 500 characters", line: null, canSend: true });
    // A line break or a tab is no part of one line, and is never made a space.
    for (const broken of ["a\nb", "a\tb", "a\r\nb"]) expect(typedState(broken, null, false), JSON.stringify(broken)).toEqual({ count: null, line: ONE_LINE, canSend: false });
    // Only what hera would take for nothing.
    expect(typedState("   ", null, false)).toEqual({ count: null, line: NOTHING, canSend: false });
    // A refused Send's line stands as it is, hera's or the device's, and the text may be sent again: the refusal bound nothing.
    const secret = "Not sent: the answer looks like it holds a secret; type it at the terminal";
    expect(typedState("Use the staging lock.", secret, false)).toEqual({ count: null, line: secret, canSend: true });
    expect(typedState("x".repeat(501), secret, false)).toEqual({ count: "501 of 500 characters", line: secret, canSend: false });
    // Each state's line is the one the Reply's sheet gives the same text.
    for (const text of ["a\nb", "x".repeat(501), "   ", "fine"]) expect(typedState(text, null, false).line, JSON.stringify(text.slice(0, 8))).toBe(typedRefusal(text));
  });
});
