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
  CONDITION_LIMIT, REPLY_LIMIT, REPLY_RAW_LIMIT, TYPED_LIMIT, conditionRefusal, isRemoved, looksLikeCommand, replyRefusal, sanitized, typedRefusal,
} from "../../../src/core/item/replyText";
import { readText, repoRoot } from "../../support/node";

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
