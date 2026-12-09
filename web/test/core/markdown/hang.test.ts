// The lines of a block that wraps with each line's indent kept (CC-176; src/core/markdown/hang.ts): each line of the block's text in its two
// parts, the spaces and tabs it begins with and the rest, so that the screen draws the rest in a box of its own beside the indent and a line too
// long for the screen goes on under its own first word. Nothing is dropped and nothing is changed: the parts, one after another, are the text,
// each line's feed at the end of its rest.
import { describe, expect, it } from "vitest";
import { hangLines } from "../../../src/core/markdown/hang";

const joined = (text: string): string => hangLines(text).map((line) => line.indent + line.rest).join("");

describe("the lines of a block that hangs", () => {
  it("areEachLinesIndentAndItsRest", () => {
    const review = ["Current completion gate: enabled", "- \"t1\": \"Write the index page\" [complete]", "  - \"t2a\": \"Check the links\" [pending]", "",
      "    - \"t2a1\": \"A subtask of a subtask\"", "\t- under a tab", " \t mixed"].join("\n");
    expect(hangLines(review)).toEqual([
      { indent: "", rest: "Current completion gate: enabled\n" }, { indent: "", rest: "- \"t1\": \"Write the index page\" [complete]\n" },
      { indent: "  ", rest: "- \"t2a\": \"Check the links\" [pending]\n" }, { indent: "", rest: "\n" }, { indent: "    ", rest: "- \"t2a1\": \"A subtask of a subtask\"\n" },
      { indent: "\t", rest: "- under a tab\n" }, { indent: " \t ", rest: "mixed" },
    ]);
    expect(joined(review)).toBe(review);
  });

  it("dropNothingOfAnyText", () => {
    // A line of spaces alone is all indent; spaces at a line's end and inside it are its rest's; an empty text is one empty line; a last line feed
    // ends a line and begins an empty one, as the text has it; and no other character ends a line or is an indent.
    for (const text of ["", " ", "   ", "a  b  ", "\n", "a\n", "\n\n  x\n", "  a\r\n  b", "\u00A0a", "  \u2028  b", "x".repeat(200), "  " + "y".repeat(300) + " z"])
      expect(joined(text), JSON.stringify(text)).toBe(text);
    expect(hangLines("   ")).toEqual([{ indent: "   ", rest: "" }]);
    expect(hangLines("a\n")).toEqual([{ indent: "", rest: "a\n" }, { indent: "", rest: "" }]);
    expect(hangLines("\u00A0a")).toEqual([{ indent: "", rest: "\u00A0a" }]);
    expect(hangLines("  a\r\n  b")).toEqual([{ indent: "  ", rest: "a\r\n" }, { indent: "  ", rest: "b" }]);
  });
});
