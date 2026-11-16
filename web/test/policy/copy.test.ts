// The copy rule of app/scripts/check-copy.sh, carried (the design's section 11):
// none of the words it forbids, in any file under src, and no line shown to John
// written as a literal in src/ui, where every line is a member of core/lines.ts.
import { describe, expect, it } from "vitest";
import { listFiles, readText } from "../support/node";
import { scanCopy } from "./scan";

const WORDS = ["AI summary", "Great job", "Awesome", "Oops", "all caught up", "Inbox zero"];
// U+2728, U+1F389 and U+1F916, by escape: this file is ASCII like every other.
const CHARACTERS = ["\u2728", "\u{1F389}", "\u{1F916}"];

describe("the copy rule (section 11)", () => {
  it("theForbiddenWordsAreFoundWhateverTheirCase", () => {
    for (const file of ["src/core/x.ts", "src/ui/x.tsx"]) {
      const found = [{ file, line: 2, rule: "cheer" }];
      for (const word of WORDS)
        for (const form of [word, word.toUpperCase(), word.toLowerCase()])
          expect(scanCopy(file, 'ok();\nconst a = "' + form + '";\n'), form).toEqual(found);
      for (const character of CHARACTERS)
        expect(scanCopy(file, 'ok();\nconst a = "Paired ' + character + '";\n'), "U+" + character.codePointAt(0)?.toString(16)).toEqual(found);
      expect(scanCopy(file, 'ok();\nconst a = "Paired.";\n')).toEqual([]);
    }
    expect(scanCopy("README.md", "Inbox Zero, at last.\n")).toEqual([{ file: "README.md", line: 1, rule: "cheer" }]);
  });

  it("aLiteralShownToJohnIsFound", () => {
    const ui = "src/ui/x.tsx";
    for (const line of ["<button>Pair</button>", "<p>Not paired.</p>", '<input placeholder="Paste" />', '<img alt="Icon" />',
      '<button aria-label="Close" />', "<abbr title='Hera' />", '<input placeholder={"Paste"} />'])
      expect(scanCopy(ui, "ok();\n" + line + "\n"), line).toEqual([{ file: ui, line: 2, rule: "literal" }]);
    for (const line of ["<button>{L.pairThisBrowser}</button>", "<input placeholder={L.pasteHint} />", '<div class="row">',
      '<p data-title="row">{L.notPaired}</p>', "<p>Not paired.</p> // copy-ok: a test id, never shown"])
      expect(scanCopy(ui, line), line).toEqual([]);
    expect(scanCopy(ui, '<p title="Hera">Not paired.</p>')).toHaveLength(1);
    expect(scanCopy("src/core/x.ts", "const a = <T>(x: T) => x; // <button>Pair</button>")).toEqual([]);
    expect(scanCopy("src/main.tsx", "<button>Pair</button>")).toEqual([]);
  });

  it("theSourcesFollowTheCopyRule", () => {
    const sources = listFiles("src").map((f) => "src/" + f);
    expect(sources).toContain("src/main.tsx");
    expect(sources.flatMap((file) => scanCopy(file, readText(file)))).toEqual([]);
  });
});
