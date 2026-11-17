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

  // The layouts of the closing wave's ruling P1: a text run with a letter
  // wherever it stands among a JSX element's children, across lines; a string
  // literal in braces as a child, also behind a condition; and a string literal
  // as the value of an attribute that is shown or read out.
  it("aTextRunWithALetterIsFoundWhereverItStandsAmongTheChildren", () => {
    const ui = "src/ui/x.tsx";
    const found = (line: number) => [{ file: ui, line, rule: "literal" }];
    expect(scanCopy(ui, "ok();\n<p>\n  Not paired.\n</p>\n")).toEqual(found(3));
    expect(scanCopy(ui, "ok();\n<p>\n\n  Not\n  paired.\n</p>\n")).toEqual(found(4));
    for (const line of ["<p>Paired as {name}</p>", "<p>{n} items</p>", "<p>Not paired. <b>{x}</b></p>", "<p><b>{x}</b> not paired</p>",
      "<p>{a} and {b}</p>", "<>Not paired.</>", "<li>{n}<br />items</li>", "<p>x</p>", "<p>\u00e9</p>"])
      expect(scanCopy(ui, "ok();\n" + line + "\n"), line).toEqual(found(2));
    expect(scanCopy(ui, "const view = (\n  <section>\n    <h2>{L.thisDevice}</h2>\n    <p>\n      {L.id}: build\n    </p>\n  </section>\n);\n")).toEqual(found(5));
    for (const line of ["<p>{L.notPaired}</p>", "<p>\n  {L.id}\n  {L.build}\n</p>", "<p>{n}: {m} / 12.</p>", "<p>{a}\n  <b>{b}</b>\n</p>",
      "const pick = <T,>(x: T): T => x;\nconst label = pick<string>(L.id) > pick(L.build) ? L.id : L.build;",
      "<p>\n  Not paired.{/* copy-ok: a test id, never shown */}\n</p>"])
      expect(scanCopy(ui, line), line).toEqual([]);
  });

  it("aStringInBracesIsFoundAlsoBehindACondition", () => {
    const ui = "src/ui/x.tsx";
    const found = [{ file: ui, line: 2, rule: "literal" }];
    for (const line of ['<p>{"Not paired."}</p>', "<p>{'Not paired.'}</p>", "<p>{`Not paired.`}</p>", "<p>{`Paired as ${name}`}</p>",
      '<p>{ok ? "Paired now" : L.notYet}</p>', '<p>{ok ? L.paired : "Not yet"}</p>', '<p>{ok ? "Paired now" : "Not yet"}</p>',
      '<p>{ok && "Paired"}</p>', '<p>{line ?? "Nothing"}</p>', '<p>{line || "Nothing"}</p>', '<p>{"Paired as " + name}</p>',
      '<p>{(ok ? (late ? "Late" : L.paired) : L.notYet)}</p>', '<p>{a && (b || "Paired")}</p>', '<>{"Not paired."}</>', '<p>{" "}</p>'])
      expect(scanCopy(ui, "ok();\n" + line + "\n"), line).toEqual(found);
    expect(scanCopy(ui, 'ok();\n<p>\n  {ok\n    ? L.paired\n    : "Not yet"}\n</p>\n')).toEqual([{ file: ui, line: 5, rule: "literal" }]);
    for (const line of ["<p>{ok ? L.paired : L.notYet}</p>", '<p>{step.name === "failed" && <PairFailed line={step.line} />}</p>',
      '<p>{step.name === "failed" ? L.failed : L.paired}</p>', '<p>{L.confirmOnHera("000 353")}</p>', '<p>{rows.map((row) => <b key={"row-" + row.id}>{row.line}</b>)}</p>',
      '<p>{ok ? "Paired now" : L.notYet /* copy-ok: a test id, never shown */}</p>'])
      expect(scanCopy(ui, line), line).toEqual([]);
  });

  it("aStringAsTheValueOfAShownAttributeIsFound", () => {
    const ui = "src/ui/x.tsx";
    const found = [{ file: ui, line: 2, rule: "literal" }];
    for (const name of ["aria-label", "title", "placeholder", "alt", "label"])
      for (const value of ['"Close"', "'Close'", '{"Close"}', "{`Close`}", '{ok ? "Close" : L.open}', '{ok ? L.close : "Open"}', '{known && "Close"}',
        '{line ?? "Close"}', '""'])
        for (const tag of ["input", "Field"])
          expect(scanCopy(ui, "ok();\n<" + tag + " " + name + "=" + value + " />\n"), tag + " " + name + "=" + value).toEqual(found);
    expect(scanCopy(ui, 'ok();\n<input\n  type="text"\n  placeholder=\n    "Paste"\n/>\n')).toEqual([{ file: ui, line: 5, rule: "literal" }]);
    expect(scanCopy(ui, 'ok();\n<input placeholder = { "Paste" } />\n')).toEqual(found);
    for (const line of ["<input placeholder={L.pasteHint} />", "<Field label={entry.line} />", "<label for={FIELD_ID}>{L.pasteHint}</label>",
      '<input type="text" autocomplete="off" autocapitalize="none" class={"app layout-" + layout} data-testid={inDetail ? "detail" : "list"} />',
      '<abbr title={ok ? L.hera : L.none} data-title="row" />', '<img alt={kind === "icon" ? L.icon : L.none} />',
      'const label = "Name", title = { alt: "Icon" };', '<input placeholder="Paste" /> // copy-ok: a test id, never shown'])
      expect(scanCopy(ui, line), line).toEqual([]);
  });

  it("theSourcesFollowTheCopyRule", () => {
    const sources = listFiles("src").map((f) => "src/" + f);
    expect(sources).toContain("src/main.tsx");
    expect(sources.flatMap((file) => scanCopy(file, readText(file)))).toEqual([]);
  });
});
