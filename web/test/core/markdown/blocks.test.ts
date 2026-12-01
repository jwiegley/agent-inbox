// Markdown's blocks, read to a typed tree (P3; the system design's S6.2).
// Four groups of tests.
//
// The first is ItemTextTests.swift's one on the blocks. The second is
// ItemTextContractTests.swift's on the block reader, from
// nothingWrittenIsNoBlocks to aTextOfFortyThousandLinesReadsWhole, and its one
// on a folded text, each under its Swift name with the Swift's texts and
// values. The third is MarkdownTableTests.swift's eleven. The last is this
// plan's own.
//
// A block is an object with a `type` where the Swift has an enum's case, and a
// text compares by its code units here, so what the Swift compares byte for
// byte is compared code point for code point. Of a folded text the Swift's
// tests read the characters after its inline Markdown was rendered; that half
// is the inline reader's (inline.ts), and foldedLines gives the lines with
// their inline Markdown as written, so `**both**` stands where the Swift
// reads `both`, each line saying whether it is a fenced block's (`code`),
// which is never read as Markdown: the lines that are not code, read by the
// inline reader, are the Swift's characters.
//
// Every character outside ASCII, and every control character, is written as
// its escape: the folded bullet's dot is "\u2022".
import { describe, expect, it } from "vitest";
import { foldedLines, parseBlocks } from "../../../src/core/markdown/blocks";
import type { MarkdownBlock } from "../../../src/core/markdown/blocks";
import { inlineText, parseInline } from "../../../src/core/markdown/inline";

const paragraph = (text: string): MarkdownBlock => ({ type: "paragraph", text });
const heading = (level: number, text: string): MarkdownBlock => ({ type: "heading", level, text });
const code = (text: string): MarkdownBlock => ({ type: "code", text });
const bullet = (text: string): MarkdownBlock => ({ type: "bullet", text });
const quote = (text: string): MarkdownBlock => ({ type: "quote", text });
const rule: MarkdownBlock = { type: "rule" };
const table = (header: string[], rows: string[][]): MarkdownBlock => ({ type: "table", header, rows });

// What stands before a folded bullet's text: U+2022 and a space.
const BULLET = String.fromCodePoint(0x2022) + " ";

// The texts of a folded text's lines, in order.
function foldedTexts(text: string): string[] {
  return foldedLines(text).map((line) => line.text);
}

// A folded text's characters as they are drawn: a line of code as it stands, and every other as the inline reader reads it.
function foldedDrawn(text: string): string {
  return foldedLines(text).map((line) => (line.code ? line.text : inlineText(parseInline(line.text)))).join("\n");
}

// The seven types a tree may hold.
const TYPES = ["paragraph", "heading", "code", "bullet", "quote", "rule", "table"];

// Each case reads as its blocks, and a failure names the text.
function expectBlocks(cases: ReadonlyArray<readonly [string, MarkdownBlock[]]>): void {
  for (const [text, expected] of cases) expect(parseBlocks(text), JSON.stringify(text)).toEqual(expected);
}

// All the text a block holds: its own, or a table's cells in order.
function textOf(block: MarkdownBlock): string {
  switch (block.type) {
    case "rule": return "";
    case "table": return [block.header, ...block.rows].flat().join("");
    default: return block.text;
  }
}

function codePoints(text: string): number[] {
  return Array.from(text, (character) => character.codePointAt(0) ?? -1);
}

// Every text of up to `length` pieces taken from `pieces`, the empty one included.
function strings(pieces: readonly string[], length: number): string[] {
  let all = [""];
  let layer = [""];
  for (let n = 0; n < length; n++) {
    layer = layer.flatMap((prefix) => pieces.map((piece) => prefix + piece));
    all = all.concat(layer);
  }
  return all;
}

describe("ItemTextTests.swift: the blocks", () => {
  it("markdownBlocks", () => {
    const text = "# Plan\nFirst line\nsecond line\n\n- one\n1. two\n> quoted\n\n```swift\nlet x = 1\n```\n---";
    expect(parseBlocks(text)).toEqual([heading(1, "Plan"), paragraph("First line\nsecond line"), bullet("one"),
      bullet("1. two"), quote("quoted"), code("let x = 1"), rule]);
  });
});

describe("ItemTextContractTests.swift: what the reader leaves as it was", () => {
  it("nothingWrittenIsNoBlocks", () => {
    expectBlocks([["", []], ["\n", []], ["\n\n\n", []], ["   ", []], ["  \n\t\n \t ", []]]);
  });

  it("linesJoinWithLFInAParagraphAndBlankLinesEndIt", () => {
    expectBlocks([
      ["hello", [paragraph("hello")]],
      ["a\nb", [paragraph("a\nb")]],
      ["a\nb\nc\n", [paragraph("a\nb\nc")]],
      ["a\n\nb", [paragraph("a"), paragraph("b")]],
      ["a\n\n\n\nb", [paragraph("a"), paragraph("b")]],
      ["\n\na\n\nb\n\n", [paragraph("a"), paragraph("b")]],
      ["a\n   \nb", [paragraph("a"), paragraph("b")]],
      ["a\n\t\nb", [paragraph("a"), paragraph("b")]],
    ]);
  });

  it("aParagraphKeepsTheWhitespaceOfItsLines", () => {
    expectBlocks([
      ["  indented  \n\ttabbed\t", [paragraph("  indented  \n\ttabbed\t")]],
      ["hard  \nbreak", [paragraph("hard  \nbreak")]],
      ["   first line indented", [paragraph("   first line indented")]],
    ]);
  });

  it("aHeadingIsOneToSixHashesAndASpace", () => {
    expectBlocks([
      ["# One", [heading(1, "One")]],
      ["## Two", [heading(2, "Two")]],
      ["### Three", [heading(3, "Three")]],
      ["#### Four", [heading(4, "Four")]],
      ["##### Five", [heading(5, "Five")]],
      ["###### Six", [heading(6, "Six")]],
      ["####### Seven", [paragraph("####### Seven")]],
      ["#NoSpace", [paragraph("#NoSpace")]],
      ["##NoSpace", [paragraph("##NoSpace")]],
      ["#", [paragraph("#")]],
      ["#\u00A0NoBreakingSpace", [paragraph("#\u00A0NoBreakingSpace")]],
      [" # Indented", [paragraph(" # Indented")]],
    ]);
  });

  it("aHeadingDropsItsMarkAndTheSpacesAfterItAndNothingElse", () => {
    expectBlocks([
      ["#  Spaced", [heading(1, "Spaced")]],
      ["#\tTabbed", [heading(1, "Tabbed")]],
      ["# Trailing  ", [heading(1, "Trailing  ")]],
      ["## Mixed **bold** `code` [a](b)", [heading(2, "Mixed **bold** `code` [a](b)")]],
      ["# Closed #", [heading(1, "Closed #")]],
      ["# # Two marks", [heading(1, "# Two marks")]],
    ]);
  });

  it("aHeadingEndsAParagraphAndAParagraphMayFollowIt", () => {
    expectBlocks([
      ["text\n# Head\nmore", [paragraph("text"), heading(1, "Head"), paragraph("more")]],
      ["# A\n# B", [heading(1, "A"), heading(1, "B")]],
      ["- item\n## Head", [bullet("item"), heading(2, "Head")]],
      ["> quote\n## Head", [quote("quote"), heading(2, "Head")]],
    ]);
  });

  it("aBulletIsADashOrAStarAndASpaceOrANumberAndADotAndASpace", () => {
    expectBlocks([
      ["- one", [bullet("one")]],
      ["* one", [bullet("one")]],
      ["1. one", [bullet("1. one")]],
      ["12. twelve", [bullet("12. twelve")]],
      ["0. zero", [bullet("0. zero")]],
      ["- a\n- b\n* c\n1. d\n2. e", [bullet("a"), bullet("b"), bullet("c"), bullet("1. d"), bullet("2. e")]],
      ["- a\n\n- b", [bullet("a"), bullet("b")]],
    ]);
  });

  it("aMarkWithoutItsSpaceIsText", () => {
    expectBlocks([
      ["-one", [paragraph("-one")]],
      ["*one", [paragraph("*one")]],
      ["-5 degrees", [paragraph("-5 degrees")]],
      ["1.5 million", [paragraph("1.5 million")]],
      ["1.one", [paragraph("1.one")]],
      ["1) one", [paragraph("1) one")]],
      ["1 one", [paragraph("1 one")]],
      ["+ one", [paragraph("+ one")]],
      [". one", [paragraph(". one")]],
      ["-", [paragraph("-")]],
      ["*", [paragraph("*")]],
      ["1.", [paragraph("1.")]],
      ["**bold** text", [paragraph("**bold** text")]],
      ["-\u00A0one", [paragraph("-\u00A0one")]],
      // An Arabic-Indic digit one and a fullwidth digit one: neither is a digit of a numbered item.
      ["\u0661. one", [paragraph("\u0661. one")]],
      ["\uFF11. one", [paragraph("\uFF11. one")]],
    ]);
  });

  it("aBulletDropsItsMarkAndTheSpacesAfterItButANumberedOneKeepsItsLine", () => {
    expectBlocks([
      ["-   spaced", [bullet("spaced")]],
      ["*\ttabbed", [bullet("tabbed")]],
      ["1.   spaced", [bullet("1.   spaced")]],
      ["- **bold** and `code` and [a](b)", [bullet("**bold** and `code` and [a](b)")]],
      ["- trailing  ", [bullet("trailing  ")]],
      ["- - nested", [bullet("- nested")]],
    ]);
  });

  it("aBulletTakesTheLinesThatFollowItsFirstUntilABlankLine", () => {
    expectBlocks([
      ["- a\n  continued\n- b", [bullet("a\n  continued"), bullet("b")]],
      ["1. a\n   continued\n2. b", [bullet("1. a\n   continued"), bullet("2. b")]],
      ["- item\ntext", [bullet("item\ntext")]],
      ["- item\n\ntext", [bullet("item"), paragraph("text")]],
      ["- parent\n  - child\n  - child 2\n- next", [bullet("parent\n  - child\n  - child 2"), bullet("next")]],
      ["para\n- item", [paragraph("para"), bullet("item")]],
      ["para\n1. item", [paragraph("para"), bullet("1. item")]],
    ]);
  });

  it("aMarkIsReadOnlyFromTheFirstCharacterOfALine", () => {
    expectBlocks([
      ["  - indented", [paragraph("  - indented")]],
      ["  # indented", [paragraph("  # indented")]],
      ["  > indented", [paragraph("  > indented")]],
      ["  1. indented", [paragraph("  1. indented")]],
      ["  ---", [paragraph("  ---")]],
      ["\t- tabbed", [paragraph("\t- tabbed")]],
    ]);
  });

  it("aQuoteIsAGreaterThanSignAndOneSpaceIfThereIsOne", () => {
    expectBlocks([
      ["> quoted", [quote("quoted")]],
      [">quoted", [quote("quoted")]],
      [">  two spaces", [quote(" two spaces")]],
      [">\tTab", [quote("\tTab")]],
      ["> **bold** `code`", [quote("**bold** `code`")]],
      [">> deeper", [quote("> deeper")]],
      ["> # not a heading", [quote("# not a heading")]],
      ["> - not a bullet", [quote("- not a bullet")]],
      ["> ", [quote("")]],
      [">", [quote("")]],
    ]);
  });

  it("consecutiveQuoteLinesAreOneQuoteJoinedWithLF", () => {
    expectBlocks([
      ["> a\n> b", [quote("a\nb")]],
      ["> a\n>\n> b", [quote("a\n\nb")]],
      ["> a\n> b\n> c", [quote("a\nb\nc")]],
      ["> a\n\n> b", [quote("a"), quote("b")]],
      ["> a\nlazy", [quote("a\nlazy")]],
      ["> a\nlazy\n> b", [quote("a\nlazy\nb")]],
      ["para\n> q", [paragraph("para"), quote("q")]],
      ["> q\n- b", [quote("q"), bullet("b")]],
      ["- b\n> q", [bullet("b"), quote("q")]],
      ["> q\n---", [quote("q"), rule]],
    ]);
  });

  it("aRuleIsThreeOrMoreDashesOrStarsAloneOnItsLine", () => {
    expectBlocks([
      ["---", [rule]],
      ["***", [rule]],
      ["----", [rule]],
      ["*****", [rule]],
      ["---   ", [rule]],
      ["***\t", [rule]],
      ["--", [paragraph("--")]],
      ["**", [paragraph("**")]],
      ["--- text", [paragraph("--- text")]],
      ["***bold***", [paragraph("***bold***")]],
      ["-*-", [paragraph("-*-")]],
      ["___", [paragraph("___")]],
      ["===", [paragraph("===")]],
      ["---a", [paragraph("---a")]],
    ]);
  });

  it("aRuleEndsTheBlockBeforeItAndIsNeverASetextUnderline", () => {
    expectBlocks([
      ["text\n---", [paragraph("text"), rule]],
      ["---\ntext", [rule, paragraph("text")]],
      ["- a\n---\n- b", [bullet("a"), rule, bullet("b")]],
      ["a\n***\nb", [paragraph("a"), rule, paragraph("b")]],
      ["---\n---", [rule, rule]],
    ]);
  });
});

describe("ItemTextContractTests.swift: fenced code", () => {
  it("fencedCodeIsKeptVerbatimWithoutItsFences", () => {
    expectBlocks([
      ["```\ncode\n```", [code("code")]],
      ["```swift\nlet x = 1\n```", [code("let x = 1")]],
      ["```swift title=\"x\"\nlet x = 1\n```", [code("let x = 1")]],
      ["```\none\ntwo\nthree\n```", [code("one\ntwo\nthree")]],
      ["```\n```", [code("")]],
      ["```\n\n```", [code("")]],
      ["```\n\n\n```", [code("\n")]],
      ["```\na\n\nb\n```", [code("a\n\nb")]],
    ]);
  });

  // What hera serves as the context of a session's own question (C8.16, C8.18), read as the item's screen reads it: an
  // option's preview is a fenced block under its number and label, its fence longer than any run of backticks in it;
  // and a call of several questions lists them under `All n questions`, each answer in bold or its note in italics.
  it("theServedPreviewsAndAFormsListOfItsQuestionsAreRead", () => {
    expectBlocks([
      ["Layout\n\nPreviews\n\n**1. Dense table**\n\n````text\n| id | title |\n```inner```\n````\n\n**2. Cards**\n\n```text\n+------+\n| card |\n+------+\n```",
        [paragraph("Layout"), paragraph("Previews"), paragraph("**1. Dense table**"), code("| id | title |\n```inner```"), paragraph("**2. Cards**"),
          code("+------+\n| card |\n+------+")]],
      ["Lanes\n\n**All 3 questions**\n\n1. Which lanes? **All lanes**\n2. Which records? *this question*\n3. Which run? *answered at the terminal*",
        [paragraph("Lanes"), paragraph("**All 3 questions**"), { type: "bullet", text: "1. Which lanes? **All lanes**" }, { type: "bullet", text: "2. Which records? *this question*" },
          { type: "bullet", text: "3. Which run? *answered at the terminal*" }]],
    ]);
  });

  it("noLineOfCodeIsReadAsMarkdown", () => {
    const inside = "# not a heading\n- not a bullet\n1. not a number\n> not a quote\n---\n***\n\nblank above\n**bold** `x`";
    expectBlocks([
      ["```\n" + inside + "\n```", [code(inside)]],
      ["~~~\n" + inside + "\n~~~", [code(inside)]],
    ]);
  });

  it("codeKeepsItsIndentationAndTrailingSpaces", () => {
    expectBlocks([
      ["```\n  indented\n\ttabbed\t\ntrailing  \n```", [code("  indented\n\ttabbed\t\ntrailing  ")]],
      ["   ```\n   code\n   ```", [code("   code")]],
      ["\t```\n\tcode\n\t```", [code("\tcode")]],
    ]);
  });

  it("aFenceLeftOpenRunsToTheEndOfTheText", () => {
    expectBlocks([
      ["```", [code("")]],
      ["```\n", [code("")]],
      ["```\nunterminated\nstill code", [code("unterminated\nstill code")]],
      ["```\nunterminated\n", [code("unterminated")]],
      ["```\nunterminated\n\n", [code("unterminated\n")]],
      ["text\n```swift\nlet x = 1", [paragraph("text"), code("let x = 1")]],
      ["```\n# heading\n\nlast", [code("# heading\n\nlast")]],
    ]);
  });

  it("aFenceClosesOnlyOnItsOwnCharacterAtLeastAsLongAndAlone", () => {
    expectBlocks([
      ["````\n```\ninner\n```\n````", [code("```\ninner\n```")]],
      ["```\n````\nafter", [code(""), paragraph("after")]],
      ["~~~\n```\nstill code\n```\n~~~", [code("```\nstill code\n```")]],
      ["```\ncode\n~~~\n```", [code("code\n~~~")]],
      ["```\ncode\n``\n```", [code("code\n``")]],
      ["```\ncode\n``` trailing\n```", [code("code\n``` trailing")]],
      ["```\ncode\n```swift\n```", [code("code\n```swift")]],
      ["```\ncode\n```   \nafter", [code("code"), paragraph("after")]],
      ["```\ncode\n   ```\nafter", [code("code"), paragraph("after")]],
      ["```\ncode\n`````\nafter", [code("code"), paragraph("after")]],
      ["~~~~\ncode\n~~~\n~~~~", [code("code\n~~~")]],
    ]);
  });

  it("threeBackticksWithBackticksAfterThemAreInlineCodeNotAFence", () => {
    expectBlocks([
      ["```not closed``` inline", [paragraph("```not closed``` inline")]],
      ["``\nx\n``", [paragraph("``\nx\n``")]],
      ["`one`", [paragraph("`one`")]],
      ["~~", [paragraph("~~")]],
      ["~~~ has ` and ~ in it\ncode\n~~~", [code("code")]],
    ]);
  });

  it("aFenceEndsTheBlockBeforeItAndTheNextBlockNeedsNoBlankLine", () => {
    expectBlocks([
      ["text\n```\ncode\n```\nmore", [paragraph("text"), code("code"), paragraph("more")]],
      ["- item\n```\ncode\n```\n- next", [bullet("item"), code("code"), bullet("next")]],
      ["> quote\n```\ncode\n```\n> again", [quote("quote"), code("code"), quote("again")]],
      ["```\na\n```\n```\nb\n```", [code("a"), code("b")]],
      ["```\ncode\n```\n# Head", [code("code"), heading(1, "Head")]],
      ["```\ncode\n```\n---", [code("code"), rule]],
    ]);
  });

  it("aFenceInsideAListItemIsCodeWithItsIndentation", () => {
    expectBlocks([
      ["1. Run:\n   ```bash\n   make test\n   ```\n2. Done", [bullet("1. Run:"), code("   make test"), bullet("2. Done")]],
      ["- item\n  ```\n  x\n  ```\n- next", [bullet("item"), code("  x"), bullet("next")]],
    ]);
  });
});

describe("ItemTextContractTests.swift: the text itself", () => {
  it("lineSeparatorsOtherThanLFAreNotLineEndings", () => {
    const text = "a\u2028b\u2029c\u0085d\u000Be\u000Cf";
    expectBlocks([
      [text, [paragraph(text)]],
      ["# " + text, [heading(1, text)]],
      ["- " + text, [bullet(text)]],
      ["> " + text, [quote(text)]],
      ["```\n" + text + "\n```", [code(text)]],
    ]);
  });

  it("aMarkIsReadByCodePointNotByGraphemeCluster", () => {
    // A combining mark after the space joins it into one grapheme cluster, which is not a space: read by code point it still is.
    expectBlocks([
      ["- \u0301x", [bullet("\u0301x")]],
      ["# \u0301x", [heading(1, "\u0301x")]],
      ["1. \u0301x", [bullet("1. \u0301x")]],
    ]);
  });

  // The Swift's corpus first, with its two expectations. Then this plan's:
  // over that corpus and three more texts, every code point that is not a line
  // feed, not a block's mark and not a fence line's is found in the text of
  // some block, in order; the check below is the stronger one, that the
  // blocks' texts hold those code points in that order and no other but the
  // line feeds that join a block's lines. And a tree holds no type but the
  // seven of MarkdownBlock.
  it("everyCodePointOfATextSurvivesInOneOfItsBlocks", () => {
    const text = "# Plan \u{1D538}\nCaf\u00E9 e\u0301 \u2028 **x**\n\n- \u00FCn\u00EF \u00B7 one\n1. two \u{1F389}\n> quoted \u2248\n\n"
      + "```swift\nlet s = \"\u00E9\"\n```\n---\n\u65E5\u672C\u8A9E";
    const parsed = parseBlocks(text);
    expect(parsed).toEqual([
      heading(1, "Plan \u{1D538}"), paragraph("Caf\u00E9 e\u0301 \u2028 **x**"), bullet("\u00FCn\u00EF \u00B7 one"), bullet("1. two \u{1F389}"),
      quote("quoted \u2248"), code("let s = \"\u00E9\""), rule, paragraph("\u65E5\u672C\u8A9E"),
    ]);
    expect(parsed.map((block) => codePoints(textOf(block)))).toEqual([
      "Plan \u{1D538}", "Caf\u00E9 e\u0301 \u2028 **x**", "\u00FCn\u00EF \u00B7 one", "1. two \u{1F389}", "quoted \u2248",
      "let s = \"\u00E9\"", "", "\u65E5\u672C\u8A9E",
    ].map(codePoints));

    // Every code point from U+0000 to U+2FFF that is no surrogate, in lines of 64. No line of it begins with a mark.
    let every = "";
    for (let point = 0x0000; point <= 0x2FFF; point++) {
      if (point >= 0xD800 && point <= 0xDFFF) continue;
      every += String.fromCodePoint(point);
      if (point % 64 === 63) every += "\n";
    }
    expect(codePoints(every)).toHaveLength(0x3000 + 0x3000 / 64);
    // Each text with what of it is content: all but its line feeds, its blocks' marks and its fence lines.
    const corpus: ReadonlyArray<readonly [string, string]> = [
      [text, "Plan \u{1D538}" + "Caf\u00E9 e\u0301 \u2028 **x**" + "\u00FCn\u00EF \u00B7 one" + "1. two \u{1F389}" + "quoted \u2248"
        + "let s = \"\u00E9\"" + "\u65E5\u672C\u8A9E"],
      [every, every.split("\n").join("")],
      ["\u2028a\u2029b\u0085c", "\u2028a\u2029b\u0085c"],
      ["\r", "\r"],
    ];
    for (const [written, content] of corpus) {
      const tree = parseBlocks(written);
      const name = JSON.stringify(written.slice(0, 24));
      for (const block of tree) expect(TYPES, name).toContain(block.type);
      const held = codePoints(tree.map(textOf).join("")).filter((point) => point !== 0x000A);
      expect(held, name).toEqual(codePoints(content));
    }
    expect(parseBlocks("\u2028a\u2029b\u0085c")).toEqual([paragraph("\u2028a\u2029b\u0085c")]);
    expect(parseBlocks("\r")).toEqual([paragraph("\r")]);
  });
});

describe("ItemTextContractTests.swift: any text", () => {
  it("noTextOverTheMarkAlphabetLosesAContentCharacterOrBreaksABlock", () => {
    // `a` is no mark of any block and the alphabet has no fence, so each `a` is content that must be in a block.
    const count = (text: string): number => text.split("a").length - 1;
    const failures: string[] = [];
    const texts = strings([" ", "#", "-", "*", ">", "1", ".", "a", "\n"], 5);
    for (const text of texts) {
      let kept = 0;
      for (const block of parseBlocks(text)) {
        kept += count(textOf(block));
        if (block.type === "paragraph" && /^[ \n]*$/.test(block.text)) failures.push("a blank paragraph from " + JSON.stringify(text));
        if (block.type === "heading" && !(block.level >= 1 && block.level <= 6)) failures.push("a heading's level from " + JSON.stringify(text));
      }
      if (kept !== count(text)) failures.push("an a lost from " + JSON.stringify(text));
    }
    expect(texts).toHaveLength(66_430);
    expect(failures).toEqual([]);
  });

  // The code a model of the fences reads from `text`, written apart from the
  // reader: a line opens a fence with three or more backticks (and none after
  // them) or tildes, a fence closes on its own character at least as often and
  // nothing else, and a fence left open runs to the end. It takes every line
  // for code or for something else, which is all this alphabet has.
  function fencedCode(text: string): string[] {
    const lines = text.split("\n");
    if (lines[lines.length - 1] === "") lines.pop();
    const bodies: string[] = [];
    let open: { pattern: RegExp; body: string[] } | null = null;
    for (const line of lines) {
      if (open !== null) {
        if (open.pattern.test(line)) {
          bodies.push(open.body.join("\n"));
          open = null;
        } else {
          open.body.push(line);
        }
      } else if (/^[ \t]*`{3,}[^`]*$/.test(line) || /^[ \t]*~{3,}.*$/.test(line)) {
        const fence = line.replace(/^[ \t]*/, "");
        const character = fence.charAt(0);
        let length = 0;
        while (fence.charAt(length) === character) length++;
        open = { pattern: new RegExp("^[ \\t]*" + character + "{" + length + ",}[ \\t]*$"), body: [] };
      }
    }
    if (open !== null) bodies.push(open.body.join("\n"));
    return bodies;
  }

  it("fencesAgreeWithAnIndependentModelOverEveryShortRunOfFenceLines", () => {
    const failures: string[] = [];
    let texts = 0;
    let withCode = 0;
    for (const text of strings(["```", "````", "~~~", "~~~~", "`", "a", " ", "\n"], 5)) {
      texts += 1;
      const read = parseBlocks(text).flatMap((block) => (block.type === "code" ? [block.text] : []));
      if (JSON.stringify(read) !== JSON.stringify(fencedCode(text))) failures.push(JSON.stringify(text));
      if (read.length > 0) withCode += 1;
    }
    expect(failures).toEqual([]);
    expect(texts).toBe(37_449);
    // Most of them hold a block of code, so the sweep is no empty one.
    expect(withCode).toBeGreaterThan(texts / 2);
  });

  it("aTextOfFortyThousandLinesReadsWhole", () => {
    const line = "an item with some words in it, **bold** and `code`";
    const text = ("- " + line + "\n").repeat(20_000) + "x\n".repeat(20_000);
    const parsed = parseBlocks(text);
    expect(parsed).toHaveLength(20_000);
    expect(parsed.slice(0, -1).every((block) => block.type === "bullet" && block.text === line)).toBe(true);
    // The last item takes the lines after it: nothing separates them.
    const last = parsed[parsed.length - 1];
    expect(last?.type).toBe("bullet");
    expect(last !== undefined && last.type === "bullet" && last.text === line + "\nx".repeat(20_000)).toBe(true);
  });
});

describe("ItemTextContractTests.swift: a folded text", () => {
  // The Swift reads "Plan\nRun both steps:\n\u2022 one\n\u2022 two\nmake *all*\ndone" and one bold run, `both`: the
  // same lines once the inline reader has rendered each but the fenced one, which says that it is code.
  it("aFoldedMarkdownTextRunsItsBlocksTogetherOneLineEach", () => {
    const text = "# Plan\n\nRun **both** steps:\n- one\n- `two`\n\n---\n```sh\nmake *all*\n```\n> done";
    const folded = foldedTexts(text);
    expect(folded).toEqual(["Plan", "Run **both** steps:", "\u2022 one", "\u2022 `two`", "make *all*", "done"]);
    expect(folded.join("\n")).toBe("Plan\nRun **both** steps:\n\u2022 one\n\u2022 `two`\nmake *all*\ndone");
    expect(foldedDrawn(text)).toBe("Plan\nRun both steps:\n\u2022 one\n\u2022 two\nmake *all*\ndone");
    expect(foldedLines(text).flatMap((line) => (line.code ? [] : parseInline(line.text))).filter((span) => span.type === "strong"))
      .toEqual([{ type: "strong", children: [{ type: "text", text: "both" }] }]);
    expect(foldedLines("one line")).toEqual([{ text: "one line", code: false }]);
    expect(foldedLines("")).toEqual([]);
  });
});

describe("MarkdownTableTests.swift", () => {
  // C3.7's example of a last response.
  it("aTableIsItsHeaderAndItsRows", () => {
    expect(parseBlocks("a\n\n| File | Change | Lock |\n|---|---|---|\n| (1) | renames columns | short |\n| (2) | rewrites the index | about 4 min |\n\nb"))
      .toEqual([paragraph("a"),
        table(["File", "Change", "Lock"], [["(1)", "renames columns", "short"], ["(2)", "rewrites the index", "about 4 min"]]),
        paragraph("b")]);
  });

  it("aPipeLineWithNoRuleUnderItStaysText", () => {
    expectBlocks([
      ["| a | b |\nno table", [paragraph("| a | b |\nno table")]],
      ["| a | b |", [paragraph("| a | b |")]],
      ["|---|---|", [paragraph("|---|---|")]],
      ["```\n| a |\n|---|\n```", [code("| a |\n|---|")]],
    ]);
  });

  it("aTableLeavesTheBlockAboveItAndARowIsPaddedOrKeepsItsExcessInItsLastCell", () => {
    expectBlocks([
      ["text\n| a | b |\n| :-- | --: |\n| 1 |\n| 1 | 2 | 3 |\nafter",
        [paragraph("text"), table(["a", "b"], [["1", ""], ["1", "2 | 3"]]), paragraph("after")]],
      ["- item\n| a |\n|---|", [bullet("item"), table(["a"], [])]],
      ["| a | b\n|---|---|\n| 1 | 2", [table(["a", "b"], [["1", "2"]])]],
    ]);
  });

  it("aRuleOpensATableOnlyDirectlyUnderAPipeLineReadAsText", () => {
    expectBlocks([
      // A blank line between them; a bullet's and a quote's own first line, whose mark comes before its `|`; a line that
      // begins with something else, a space included.
      ["| a |\n\n|---|", [paragraph("| a |"), paragraph("|---|")]],
      ["- | a |\n|---|", [bullet("| a |\n|---|")]],
      ["> | a |\n|---|", [quote("| a |\n|---|")]],
      ["a | b\n|---|", [paragraph("a | b\n|---|")]],
      [" | a |\n|---|", [paragraph(" | a |\n|---|")]],
      // A quote's later line is text, and so a header.
      ["> q\n| a |\n|---|\n| 1 |", [quote("q"), table(["a"], [["1"]])]],
      // Under a row, a rule's line is another row.
      ["| a |\n|---|\n| 1 |\n|---|", [table(["a"], [["1"], ["---"]])]],
    ]);
  });

  it("aTablesRuleIsOnlyPipesHyphensColonsAndSpacesWithAHyphen", () => {
    expectBlocks([
      ["| a | b |\n -- | :-: ", [table(["a", "b"], [])]],
      ["| a |\n| : |", [paragraph("| a |\n| : |")]],
      ["| a |\n|-x-|", [paragraph("| a |\n|-x-|")]],
      // A tab is none of the four.
      ["| a |\n|---|\t", [paragraph("| a |\n|---|\t")]],
      // The rule and the bullet are tried first.
      ["| a |\n---", [paragraph("| a |"), rule]],
      ["| a |\n- |", [paragraph("| a |"), bullet("|")]],
    ]);
  });

  it("aLineThatDoesNotBeginWithAPipeEndsTheTableAndIsReadByTheRules", () => {
    expectBlocks([
      ["| a |\n|---|\n| 1 |\n# h\n| b |\n|---|\n> q", [table(["a"], [["1"]]), heading(1, "h"), table(["b"], []), quote("q")]],
      ["| a |\n|---|\ntext\n| 1 |\n\n| b |\n|---|\n```\n| c |\n```",
        [table(["a"], []), paragraph("text\n| 1 |"), table(["b"], []), code("| c |")]],
      // A `|` further on in the line, after a space or a word, makes no row.
      ["| a |\n|---|\n | 1 |", [table(["a"], []), paragraph(" | 1 |")]],
      ["| a |\n|---|\n1 | 2", [table(["a"], []), paragraph("1 | 2")]],
    ]);
  });

  it("aCellIsTheTextBetweenTwoPipesTrimmedOfSpacesAndTabs", () => {
    expectBlocks([["|\t**a** \t|| b\\|c |  \n|-|-|-|-|\n|1|\t|", [table(["**a**", "", "b|c"], [["1", "", ""]])]]]);
  });

  // The ruling on the native Task 8b's parked finding (T2, T22): `\|` reads as a pipe inside its cell, as GFM has it, and
  // divides nothing, in a header, in a row and in a code span.
  it("anEscapedPipeIsAPipeInsideItsCell", () => {
    expectBlocks([
      ["| a \\| b | c |\n|---|---|\n| `x\\|y` | z |\n| \\| | \\|\\| |", [table(["a | b", "c"], [["`x|y`", "z"], ["|", "||"]])]],
      // A backslash escapes the character after it, whatever it is: of `\\|` the pipe divides, and `\\\|` is a backslash
      // and an escaped pipe. Any other escape stays as written, for the inline Markdown to read.
      ["| a | b |\n|---|---|\n| 1\\\\| 2 |\n| 1\\\\\\| 2 |\n| \\*x\\* | y\\",
        [table(["a", "b"], [["1\\\\", "2"], ["1\\\\| 2", ""], ["\\*x\\*", "y\\"]])]],
      // The rule's own line is read as before: an escaped pipe is none of its four characters.
      ["| a |\n|-\\|-|", [paragraph("| a |\n|-\\|-|")]],
    ]);
    expect(foldedTexts("| a \\| b |\n|---|\n| 1 |")).toEqual(["a | b", "1"]);
  });

  // The same ruling: a row's cells past the header's count are kept in its last cell as written, never dropped, so no
  // word of a last response is lost with no sign: a pipe in a code span that divided its cell, a column too many.
  it("aRowsExcessCellsAreKeptInItsLastCellAsWritten", () => {
    expectBlocks([
      ["| code | note |\n|---|---|\n| `x|y` | z |", [table(["code", "note"], [["`x", "y` | z"]])]],
      ["| a |\n|---|\n| 1 |  2\t|3\n|1|2|3| \t", [table(["a"], [["1 |  2\t|3"], ["1|2|3"]])]],
      // As written: an escaped pipe in the excess keeps its backslash, and an empty cell among it its pipes.
      ["| a | b |\n|---|---|\n| 1 | 2 \\| 3 | 4 |\n| 1 | | | 4 |\n| 1 | 2 |",
        [table(["a", "b"], [["1", "2 \\| 3 | 4"], ["1", "| | 4"], ["1", "2"]])]],
    ]);
    // Every row still has as many cells as the header.
    const first = parseBlocks("| a | b | c |\n|-|-|-|\n| 1 |\n| 1 | 2 | 3 | 4 | 5 |")[0];
    if (first?.type !== "table") throw new Error("no table");
    expect(first.rows).toEqual([["1", "", ""], ["1", "2", "3 | 4 | 5"]]);
    expect(first.rows.every((row) => row.length === first.header.length)).toBe(true);
  });

  // T3 and T9, ruled: a header line with no cell, a `|` alone, opens no table, in which every row would vanish; its
  // lines read as a paragraph.
  it("aHeaderWithNoCellOpensNoTable", () => {
    expectBlocks([
      ["|\n|-|", [paragraph("|\n|-|")]],
      ["| \t \n|---|\n| 1 | 2 |\nafter", [paragraph("| \t \n|---|\n| 1 | 2 |\nafter")]],
      ["text\n|\n|---|---|", [paragraph("text\n|\n|---|---|")]],
      // An empty cell is a cell: `||` heads a table of one column.
      ["||\n|-|\n| 1 |", [table([""], [["1"]])]],
      // The rule's line, read as text under a header with no cell, can head a table itself, as any pipe line can.
      ["|\n|-|\n|-|\n| 1 |", [paragraph("|"), table(["-"], [["1"]])]],
    ]);
  });

  // The Swift reads "a | b\n1 | 2", its inline Markdown rendered: `**b**` stands here as written, in a line that is
  // no code, and the inline reader reads it as the Swift does.
  it("aFoldedTableIsOneLineForEachRow", () => {
    const text = "| a | **b** |\n|---|---|\n| 1 | 2 |";
    expect(foldedLines(text)).toEqual([{ text: "a | **b**", code: false }, { text: "1 | 2", code: false }]);
    expect(foldedDrawn(text)).toBe("a | b\n1 | 2");
  });
});

describe("the block reader: this plan's own", () => {
  it("markup is text to the block parser", () => {
    for (const hostile of ["<img src=x onerror=alert(1)>", "<script>alert(1)</script>", "<a href=\"javascript:alert(1)\">x</a>", "<!-- --><iframe srcdoc=x>"])
      expect(parseBlocks(hostile), hostile).toEqual([{ type: "paragraph", text: hostile }]);
  });

  // W3 shows the first lines of a folded message, so a line of the folded
  // text is an element, whatever block it came from: no element holds a line
  // feed, and joined with LF they are the text MarkdownBlocks.folded runs
  // together.
  it("a folded block of several lines gives a line for each", () => {
    const folded = foldedTexts("first\nsecond\n\n- item\n  continued\n> one\n> two\n```\na\n\nb\n```\n***\n| h |\n|---|\n| 1 |\n| 2 | 3 |");
    expect(folded).toEqual(["first", "second", "\u2022 item", "  continued", "one", "two", "a", "", "b", "h", "1", "2 | 3"]);
    expect(folded.some((line) => line.includes("\n"))).toBe(false);
    // An empty fenced block is one empty line, as the Swift runs it in.
    expect(foldedTexts("a\n```\n```\nb")).toEqual(["a", "", "b"]);
  });

  // W7's Task 15 (M19, decision 10): whoever draws a folded line must know a
  // fenced block's line from a line of Markdown, since the one is drawn as it
  // stands and the other through the inline reader. Every line of a fenced
  // block is code, an empty one and the one line of an empty block among
  // them, and no other line is: not a paragraph's, a heading's, a bullet's,
  // a quote's or a table's, and not one that holds a code span. Read as
  // Markdown, the fenced lines here would lose their stars to emphasis.
  it("aFoldedFencedLineIsCodeAndTheRestAreInline", () => {
    const text = "# Plan\n\nRun **both** steps:\n- `two`\n```sh\nmake *all*\n\nrm build/*.o lib/*.a\n```\n> *done*\n\n| a | **b** |\n|---|---|\n| 1 | 2 |";
    expect(foldedLines(text)).toEqual([
      { text: "Plan", code: false }, { text: "Run **both** steps:", code: false }, { text: "\u2022 `two`", code: false },
      { text: "make *all*", code: true }, { text: "", code: true }, { text: "rm build/*.o lib/*.a", code: true },
      { text: "*done*", code: false }, { text: "a | **b**", code: false }, { text: "1 | 2", code: false },
    ]);
    expect(foldedLines("a\n```\n```\nb")).toEqual([{ text: "a", code: false }, { text: "", code: true }, { text: "b", code: false }]);
    // A fence that the text never closes is code to its end.
    expect(foldedLines("```\n**x**\n- y")).toEqual([{ text: "**x**", code: true }, { text: "- y", code: true }]);
    // As it is drawn: the fenced lines as they stand, the others with their marks read.
    expect(foldedDrawn(text)).toBe("Plan\nRun both steps:\n\u2022 two\nmake *all*\n\nrm build/*.o lib/*.a\ndone\na | b\n1 | 2");
    for (const fenced of ["make *all*", "rm build/*.o lib/*.a"]) expect(inlineText(parseInline(fenced)), fenced).not.toBe(fenced);
  });

  // A block may be as long as a text is: its lines are not handed to a function as its arguments, which have a limit.
  it("a folded block of four hundred thousand lines folds whole", () => {
    const lines = "x\n".repeat(400_000);
    for (const [text, first] of [[lines, "x"], ["- " + lines, BULLET + "x"], ["```\n" + lines, "x"]] as const) {
      const folded = foldedLines(text);
      expect(folded).toHaveLength(400_000);
      expect([folded[0]?.text, folded[399_999]?.text]).toEqual([first, "x"]);
    }
  });
});
