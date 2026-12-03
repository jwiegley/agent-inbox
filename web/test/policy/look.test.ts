// The look's own rules, read from the sources (the look-and-feel addendum,
// 10.1 and its principles 10 and 11): a colour lives in tokens.css alone; a
// size of type, a radius, a weight, a line height and a tracking are the
// tokens' and the scale's; lengths are rem and nothing is fetched (W2-28's two
// rules); script writes style in one file, for five properties; and no file
// under src imports from outside src. Each scan is tried on planted text
// first, then run on the project. Last, the order of the page's start: the
// stored theme is on the root before the mount (2.2); and a page restored
// from the back-forward cache syncs again (12.1).
import { describe, expect, it } from "vitest";
import { listFiles, readText } from "../support/node";
import { scanCss, scanOutsideImport, scanSinks, scanStyleWrite, STYLE_PROPERTIES, STYLE_WRITE_FILE } from "./scan";

describe("the scans of the look, on planted text", () => {
  it("aColourLivesInTheTokensFileAlone", () => {
    for (const line of [".a { color: #a51f30; }", ".a { background: rgb(0 0 0 / 0.3); }", ".a { border-color: hsl(0 0% 0%); }", ".a { color: red; }",
                        ".a { box-shadow: 0 0 1rem black; }", ".a { background: color(srgb 1 0 0); }", ".a { color: #fff; }"])
      expect(scanCss("src/styles/base.css", line), line).toEqual([expect.objectContaining({ rule: "colour-literal" })]);
    expect(scanCss("src/styles/tokens.css", ":root { --bg: light-dark(#f5f1e8, #0a0b0e); }")).toEqual([]);
    expect(scanCss("src/styles/base.css", ".a { color: var(--danger); background: color-mix(in srgb, var(--danger) 12%, var(--raised)); border-color: transparent; "
      + "white-space: pre; text-shadow: 0 0 0.625rem light-dark(transparent, var(--accent)); color: currentColor; }")).toEqual([]);
    expect(scanCss("src/styles/base.css", "/* was #fff */ .a { color: var(--text); }")).toEqual([]);
    expect(scanCss("src/styles/base.css", ".b9 { grid-area: a; } #app { margin: 0; }")).toEqual([]);         // a selector is no value
  });

  // Each form of a colour the rule names, with its file, line and rule; and what only looks like one.
  it("everyFormOfAColourIsFoundOnItsLine", () => {
    const sheet = "src/styles/base.css";
    const found = [{ file: sheet, line: 2, rule: "colour-literal" }];
    for (const value of ["#abc", "#abcd", "#aabbcc", "#aabbccdd", "#ABC", "rgb(1 2 3)", "rgba(1, 2, 3, 0.5)", "hsl(0 0% 0%)", "hsla(0, 0%, 0%, 1)", "hwb(0 0% 0%)",
      "lab(50% 0 0)", "lch(50% 0 0)", "oklab(50% 0 0)", "oklch(50% 0 0)", "color(display-p3 1 0 0)", "RGB(1 2 3)", "Red",
      "aqua", "black", "blue", "fuchsia", "gray", "grey", "green", "lime", "maroon", "navy", "olive", "orange", "purple", "red", "silver", "teal", "white", "yellow",
      "color-mix(in srgb, red 12%, var(--raised))", "light-dark(#fff, var(--bg))", "1px solid black"])
      expect(scanCss(sheet, ".a {\n  border: " + value + ";\n}\n"), value).toEqual(found);
    // A custom property outside the tokens' file holds no colour either; one declaration is one finding, however many it holds.
    expect(scanCss(sheet, ".a {\n  --mine: #abc;\n}\n")).toEqual(found);
    expect(scanCss(sheet, ".a {\n  background: linear-gradient(red, #000);\n}\n")).toEqual(found);
    // No colours: five and seven digits, a longer word, a token's name, the space a mix is made in, and a quoted text.
    for (const value of ["#abcde", "#abcdeff", "var(--red)", "var(--text-black)", "redder", "blue-grey", "color-mix(in oklab, var(--ok) 12%, transparent)",
      "inherit", "currentColor", "transparent", '"red"', "'#fff'"])
      expect(scanCss(sheet, ".a { border: " + value + "; }"), value).toEqual([]);
    expect(scanCss(sheet, ".red, #fff, a[title=\"black\"] { color: var(--text); }")).toEqual([]);
    expect(scanCss(sheet, "/* red;\n   color: blue; } */\n.a { color: var(--text); }")).toEqual([]);
    // A file that is no sheet is not read as one.
    expect(scanCss("src/ui/a.tsx", ".a { color: red; }")).toEqual([]);
  });

  it("typeRadiiAndTheScalesAreTokens", () => {
    expect(scanCss("src/styles/base.css", ".a { font-size: 0.9rem; }")).toEqual([expect.objectContaining({ rule: "type-literal" })]);
    expect(scanCss("src/styles/base.css", ".a { border-radius: 0.5rem; }")).toEqual([expect.objectContaining({ rule: "radius-literal" })]);
    expect(scanCss("src/styles/base.css", ".a { border-top-left-radius: 50%; }")).toHaveLength(1);
    for (const line of [".a { font-weight: 500; }", ".a { line-height: 1.5; }", ".a { letter-spacing: 0.02em; }", ".a { font-weight: bold; }"])
      expect(scanCss("src/styles/base.css", line), line).toEqual([expect.objectContaining({ rule: "off-scale" })]);
    expect(scanCss("src/styles/base.css", "@media (max-width: 43.74em) { .a { margin: 0; } }")).toEqual([expect.objectContaining({ rule: "max-width-query" })]);
    expect(scanCss("src/styles/base.css", ".a { font-size: var(--fs-ui); border-radius: var(--r-4) var(--r-4) 0 0; font-weight: 600; line-height: var(--lh-ui); "
      + "letter-spacing: normal; max-width: var(--measure); } @media (min-width: 43.75em) { .a { margin: 0; } }")).toEqual([]);
  });

  it("everyMemberOfEachScaleIsLetBeAndNothingElse", () => {
    const sheet = "src/styles/base.css";
    const rulesOf = (declaration: string): string[] => scanCss(sheet, ".a { " + declaration + "; }").map((found) => found.rule);
    // The Agenda look's plan, stage 2: a size of type is one of five roles, and a line height one of three, each a token; a box of one glyph says 1.
    for (const ok of ["font-size: var(--fs-meta)", "font-size: var(--fs-ui)", "font-size: var(--fs-read)", "font-size: var(--fs-title)", "font-size: var(--fs-display)",
      "font-size: inherit", "border-radius: 0", "border-radius: var(--r-pill)",
      "border-radius: var(--r-1) / var(--r-2)", "border-bottom-right-radius: var(--r-3)", "border-start-start-radius: var(--r-1)",
      "font-weight: 400", "font-weight: 600", "font-weight: 700", "font-weight: inherit", "line-height: 1", "line-height: var(--lh-tight)", "line-height: var(--lh-ui)",
      "line-height: var(--lh-read)", "line-height: inherit", "letter-spacing: normal"])
      expect(rulesOf(ok), ok).toEqual([]);
    for (const bad of ["font-size: var(--fs-1)", "font-size: var(--fs-6)", "font-size: var(--fs-small)", "font-size: 1rem", "font-size: 100%", "font-size: larger", "font-size: var(--s-4)",
      "font-size: var(--fs-ui, 1rem)", "font-size: calc(var(--fs-ui) * 2)"])
      expect(rulesOf(bad), bad).toEqual(["type-literal"]);
    for (const bad of ["border-radius: 0.5rem", "border-radius: var(--r-1) 0.25rem", "border-radius: 50%", "border-radius: var(--s-4)", "border-radius: 1px",
      "border-radius: var(--r-1) / 50%", "border-top-right-radius: 0.5rem", "border-bottom-left-radius: 1em", "border-end-end-radius: 0.5rem",
      "border-radius: var(--r-1, 0.5rem)"])
      expect(rulesOf(bad), bad).toEqual(["radius-literal"]);
    for (const bad of ["font-weight: 500", "font-weight: bold", "font-weight: normal", "font-weight: 650", "line-height: 1.5", "line-height: 1.2", "line-height: normal",
      "line-height: 1.3", "line-height: 1.45", "line-height: 1.55", "line-height: var(--lh-loose)", "line-height: calc(var(--lh-ui) * 1em)",
      "line-height: 1.5rem", "letter-spacing: 0.02em", "letter-spacing: 0", "letter-spacing: 0.1em", "letter-spacing: 0.04em", "letter-spacing: 0.08em"])
      expect(rulesOf(bad), bad).toEqual(["off-scale"]);
    // A finding names its file, its line and its rule; and the width that is held is the query's, never a declaration's.
    expect(scanCss(sheet, ".a {\n  margin: 0;\n  font-weight: 500;\n}\n")).toEqual([{ file: sheet, line: 3, rule: "off-scale" }]);
    expect(scanCss(sheet, ".a { margin: 0; }\n@media (min-width: 43.75em) and (max-width: 68.74em) {\n  .a { max-width: 20rem; }\n}\n"))
      .toEqual([{ file: sheet, line: 2, rule: "max-width-query" }]);
  });

  // Which rules the tokens' file is let off: the colour's alone.
  it("theTokensFileIsLetOffTheColourRuleAndNoOther", () => {
    const tokens = "src/styles/tokens.css";
    const rulesOf = (text: string): string[] => scanCss(tokens, text).map((found) => found.rule);
    expect(rulesOf(":root { --scrim: rgb(0 0 0 / 0.45); --ink: black; }")).toEqual([]);
    expect(rulesOf(":root { font-size: 100%; }")).toEqual(["type-literal"]);
    expect(rulesOf(".a { border-radius: 0.5rem; }")).toEqual(["radius-literal"]);
    expect(rulesOf(".a { font-weight: 500; }")).toEqual(["off-scale"]);
    expect(rulesOf("@media (max-width: 43.74em) { :root { --fs-6: 1.1875rem; } }")).toEqual(["max-width-query"]);
    expect(rulesOf(":root { padding: 4px; }")).toEqual(["px-size"]);
    expect(rulesOf("@import url(more.css);")).toEqual(["css-fetch", "css-fetch"]);
  });

  it("w2sTwoRulesHoldAsThatPlanWritesThem", () => {
    expect(scanCss("src/styles/a.css", ".row { font-size: 14px; }").map((f) => f.rule)).toContain("px-size");
    expect(scanCss("src/styles/a.css", ".row { padding: 0.5rem 1rem; border: 1px solid; margin: 0; }")).toEqual([]);
    expect(scanCss("src/styles/a.css", "@import url(x.css);").filter((f) => f.rule === "css-fetch")).toHaveLength(2);
  });

  it("aLengthInPixelsIsFoundInTheFivePropertiesAndTheirSides", () => {
    const sheet = "src/styles/a.css";
    const rulesOf = (declaration: string): string[] => scanCss(sheet, ".a { " + declaration + "; }").map((found) => found.rule);
    for (const bad of ["padding: 4px", "padding: 0.5rem 12px", "padding-left: 8px", "padding-inline: 8px", "margin: 2px", "margin-top: 16px", "margin-block-end: 3px",
      "gap: 8px", "row-gap: 8px", "column-gap: 0.5px", "margin: calc(1rem + 2px)", "padding: 10PX", "margin: -4px"])
      expect(rulesOf(bad), bad).toEqual(["px-size"]);
    expect(rulesOf("line-height: 20px")).toEqual(["px-size", "off-scale"]);
    for (const ok of ["padding: 0", "padding: 1px", "margin: -1px", "margin: 0 auto", "gap: 0.75rem", "padding: var(--s-4) 1px", "border: 2px solid", "width: 44px",
      "outline-offset: -2px", "top: var(--vvt, 0px)", "min-height: 2.75rem", "padding: 0px"])
      expect(rulesOf(ok), ok).toEqual([]);
    expect(scanCss(sheet, ".a {\n  background: url(x.png);\n}\n")).toEqual([{ file: sheet, line: 2, rule: "css-fetch" }]);
    expect(scanCss(sheet, '.a { color: var(--text); }\n@import "x.css";\n')).toEqual([{ file: sheet, line: 2, rule: "css-fetch" }]);
  });

  // The Agenda look's plan, stage 1: one sheet declares the page's faces
  // and fetches the one file of them, a WOFF2 file of fonts/ by its place
  // from the sheet, as `optional`, so that no engine swaps it in over drawn
  // text. Everywhere else a face is a finding and a fetch is a finding still.
  it("aFaceIsDeclaredInTheFontsSheetAloneAndFetchedFromFontsAsOptional", () => {
    const fonts = "src/styles/fonts.css", other = "src/styles/base.css";
    const face = (...lines: string[]): string => "@font-face {\n" + lines.map((line) => "  " + line + ";\n").join("") + "}\n";
    const fetched = ['font-family: "Inbox Sans"', 'src: url("../../fonts/inbox-sans.woff2") format("woff2")', "font-weight: 400 700", "font-style: normal",
      "font-display: optional", "unicode-range: U+0020-007E, U+2190-2199"];
    const local = ['font-family: "Inbox Sans Fallback"', 'src: local("Helvetica Neue"), local("HelveticaNeue-Bold"), local("Arial")', "font-weight: 700", "font-style: normal",
      "size-adjust: 98.19%", "ascent-override: 104.38%", "descent-override: 28.01%", "line-gap-override: 0%"];
    const found = (file: string, text: string): [number, string][] => scanCss(file, text).map((one) => [one.line, one.rule]);
    expect(found(fonts, face(...fetched) + face(...local) + ':root { --face-ui: "Inbox Sans Fallback", system-ui, sans-serif; }\n'
      + ':root[data-faces="bundled"] { --face-ui: "Inbox Sans", "Inbox Sans Fallback", system-ui, sans-serif; }\n')).toEqual([]);
    // In any other sheet, the tokens' among them, a face is a finding, and its fetch another.
    expect(found(other, face(...fetched))).toEqual([[1, "font-face"], [3, "css-fetch"]]);
    expect(found("src/styles/tokens.css", face(...local))).toEqual([[1, "font-face"]]);
    // What the one sheet may fetch is that form and no other: each of these is a fetch as it was before.
    for (const src of ['url("../../fonts/a.woff") format("woff")', 'url("../../fonts/a.ttf") format("truetype")', 'url("../../fonts/a.woff2")',
      'url(../../fonts/a.woff2) format("woff2")', 'url("https://fonts.example/a.woff2") format("woff2")', 'url("//fonts.example/a.woff2") format("woff2")',
      'url("/assets/a.woff2") format("woff2")', 'url("../../fonts/../src/a.woff2") format("woff2")', 'url("../../fonts/sub/a.woff2") format("woff2")',
      'url("../fonts/a.woff2") format("woff2")', 'url("data:font/woff2;base64,AAAA") format("woff2")', 'URL("../../fonts/a.woff2") format("woff2")',
      'url("../../fonts/a.woff2") format("woff2"), url("https://fonts.example/a.woff2") format("woff2")', 'local("Arial"), url("x.woff2")'])
      expect(found(fonts, face('font-family: "A"', "src: " + src, "font-display: optional")).filter((one) => one[1] === "css-fetch").length, src).toBeGreaterThanOrEqual(1);
    expect(found(fonts, face('font-family: "A"', 'src: url("../../fonts/a.woff2") format("woff2")', "font-display: optional"))).toEqual([]);
    // And only as a face's source: the same words in a rule, and an import, fetch.
    expect(found(fonts, '.a {\n  background: url("../../fonts/a.woff2") format("woff2");\n}\n')).toEqual([[2, "css-fetch"]]);
    expect(found(fonts, '.a {\n  src: url("../../fonts/a.woff2") format("woff2");\n}\n')).toEqual([[2, "css-fetch"]]);
    expect(found(fonts, '@import url("../../fonts/a.woff2");\n')).toEqual([[1, "css-fetch"], [1, "css-fetch"]]);
    // A face that is fetched is `optional`: any other word, and no word at all, is a finding. A local face says none.
    for (const display of ["swap", "fallback", "block", "auto"])
      expect(found(fonts, face(...fetched.map((line) => line.replace("optional", display)))), display).toEqual([[6, "font-display"]]);
    expect(found(fonts, face(...fetched.filter((line) => !line.startsWith("font-display"))))).toEqual([[1, "font-display"]]);
    expect(found(fonts, face(...local, "font-display: swap"))).toEqual([[10, "font-display"]]);
    // A face holds its own descriptors and nothing else; and a descriptor is no declaration: the weights of a face are a range, which a rule's weight is not.
    expect(found(fonts, face(...local, "font-size: 2rem", "color: red"))).toEqual([[10, "font-face"], [11, "font-face"]]);
    expect(found(fonts, ".a {\n  font-weight: 400 700;\n}\n")).toEqual([[2, "off-scale"]]);
    // The rest of the sheet is held as any sheet is.
    expect(found(fonts, ":root {\n  --face-ui: system-ui;\n  color: #fff;\n  font-size: 1rem;\n}\n")).toEqual([[3, "colour-literal"], [4, "type-literal"]]);
  });

  // The Agenda look's plan, stage 3 (audit 3, row 13): the page's columns
  // are in rem, which is the reader's own size of type, so a width that a
  // media query asks is in em, the same measure, and never in px: at a size
  // of type that is not 16 CSS pixels a px width would change the layout at
  // another number of characters than the columns were counted for. What a
  // query asks besides a width (a hover, a motion, a scheme) is let be.
  it("aMediaQuerysWidthIsInEm", () => {
    const sheet = "src/styles/base.css";
    const found = (text: string): [number, string][] => scanCss(sheet, text).map((one) => [one.line, one.rule]);
    for (const ok of ["@media (min-width: 43.75em)", "@media (min-width: 68.75em)", "@media (hover: hover)", "@media (prefers-reduced-motion: reduce)",
      "@media (min-width: 43.75em) and (hover: hover)", "@media (pointer: coarse)"])
      expect(found(".a { margin: 0; }\n" + ok + " {\n  .a { margin: 1rem; }\n}\n"), ok).toEqual([]);
    for (const bad of ["@media (min-width: 700px)", "@media (min-width: 1100px)", "@media (min-width:700px)", "@media (MIN-WIDTH: 700PX)", "@media (min-height: 600px)",
      "@media (width >= 700px)", "@media (min-width: 43.75em) and (min-height: 600px)", "@media (min-width: 43.75rem)", "@media (min-width: 70vw)"])
      expect(found(".a { margin: 0; }\n" + bad + " {\n  .a { margin: 1rem; }\n}\n"), bad).toEqual([[2, "px-query"]]);
    // A width in a rule is no query's: the sheets' own 1px lines and a box's width stand.
    expect(found("@media (min-width: 43.75em) {\n  .a { border: 1px solid; width: 44px; }\n}\n")).toEqual([]);
  });

  // The Agenda look's plan, stage 3: what stands in a pane is laid out by the
  // pane's width. A container's query names one of the two panes and a least
  // width in rem, written from the narrow up as a media query is; and the two
  // panes are the only containers there are.
  it("aContainersQueryNamesAPaneAndALeastWidthInRem", () => {
    const sheet = "src/styles/health.css";
    const found = (text: string): [number, string][] => scanCss(sheet, text).map((one) => [one.line, one.rule]);
    for (const ok of ["@container detail (min-width: 28rem)", "@container list (min-width: 24rem)", "@container detail (min-width: 22.5rem)", "@container  detail  (min-width:  28rem)"])
      expect(found(".a { margin: 0; }\n" + ok + " {\n  .a { margin: 1rem; }\n}\n"), ok).toEqual([]);
    for (const bad of ["@container (min-width: 28rem)", "@container side (min-width: 28rem)", "@container detail (min-width: 448px)", "@container detail (min-width: 28em)",
      "@container detail (inline-size >= 28rem)", "@container detail (min-height: 28rem)", "@container detail (min-width: 28rem) and (min-width: 40rem)",
      "@container detail style(--density: compact)", "@container detail (min-width: 28cqi)"])
      expect(found(".a { margin: 0; }\n" + bad + " {\n  .a { margin: 1rem; }\n}\n"), bad).toEqual([[2, "container-query"]]);
    // A width held from above is found as a media query's is, and is no query of the form besides.
    expect(found("@container detail (max-width: 28rem) {\n  .a { margin: 1rem; }\n}\n")).toEqual([[1, "max-width-query"], [1, "container-query"]]);
    // A container is declared by the two panes, each by its own name over its inline size, in the base, and by nothing else anywhere.
    const base = "src/styles/base.css";
    const declared = (file: string, text: string): [number, string][] => scanCss(file, text).map((one) => [one.line, one.rule]);
    expect(declared(base, ".col--list {\n  container: list / inline-size;\n}\n.col--detail {\n  container: detail / inline-size;\n}\n")).toEqual([]);
    for (const bad of [".col--list { container: detail / inline-size; }", ".col--detail { container: detail / size; }", ".panel { container: panel / inline-size; }",
      ".col--list { container-type: inline-size; }", ".col--detail { container-name: detail; }", ".col--side { container: side / inline-size; }"])
      expect(declared(base, bad), bad).toEqual([[1, "container"]]);
    expect(declared(sheet, ".col--list { container: list / inline-size; }")).toEqual([[1, "container"]]);
  });

  it("styleIsWrittenFromScriptInOneFileForFiveProperties", () => {
    for (const line of ["el.style.height = h;", 'el.style["height"] = h;', 'row.style.setProperty("--swipe", x);'])
      expect(scanStyleWrite("src/ui/stream/SwipeRow.tsx", line), line).toEqual([expect.objectContaining({ rule: "style-write" })]);
    expect(scanStyleWrite("src/ui/viewport.ts", 'root.style.setProperty("--vvh", px);')).toEqual([]);
    expect(scanStyleWrite("src/ui/viewport.ts", 'root.style.setProperty("--swipe", px);')).toEqual([]);
    expect(scanStyleWrite("src/ui/viewport.ts", 'room.style.setProperty("--held", px);')).toEqual([]);
    expect(scanStyleWrite("src/ui/viewport.ts", 'row.style.setProperty("--kept", px);')).toEqual([]);
    expect(scanStyleWrite("src/ui/look/extent.ts", 'room.style.setProperty("--held", px);')).toEqual([expect.objectContaining({ rule: "style-write" })]);
    expect(scanStyleWrite("src/ui/viewport.ts", 'root.style.setProperty("--kb", px);')).toEqual([expect.objectContaining({ rule: "style-property" })]);
    expect(scanStyleWrite("src/ui/viewport.ts", "root.style.setProperty(name, px);")).toEqual([expect.objectContaining({ rule: "style-property" })]);
    for (const line of ['document.createElement("style")', "document.createElement('style')", "<style>{css}</style>", "document.adoptedStyleSheets = [s];",
                        "new CSSStyleSheet()", 'sheet.insertRule("a{}")', "el.style.cssText = x;"])
      expect(scanStyleWrite("src/ui/a.tsx", line).map((f) => f.rule), line).toContain("style-element");
    expect(scanStyleWrite("src/ui/a.tsx", 'const lifestyle = stylesheet.length; <p class="style-guide" />')).toEqual([]);
  });

  // Three are the addendum's (3.3 and 14); the fourth is the room held at the foot of the Inbox's list (src/ui/look/extent.ts), and the
  // fifth the height a row keeps while its text is away (src/ui/look/keptBox.ts), both of 2026-12-03.
  it("theOneFileAndItsFiveProperties", () => {
    expect(STYLE_WRITE_FILE).toBe("src/ui/viewport.ts");
    expect(STYLE_PROPERTIES).toEqual(["--vvh", "--vvt", "--swipe", "--held", "--kept"]);
  });

  it("aStyleWriteIsFoundHoweverItIsSpelt", () => {
    const ui = "src/ui/stream/SwipeRow.tsx";
    const found = (rule: string) => [{ file: ui, line: 2, rule }];
    for (const line of ["el.style.height = h;", "el . style . height = h;", "el?.style.height = h;", "el.style?.height;", 'el.style["height"] = h;',
      'el["style"].height = h;', "el['style']['height'] = h;", "const h = el.style.height;", "el.style.removeProperty(name);",
      'document.documentElement.style.setProperty("--vvh", px);', "// writes el.style.height"])
      expect(scanStyleWrite(ui, "ok();\n" + line + "\n"), line).toEqual(found("style-write"));
    for (const line of ['document.createElement( "style" )', "document.createElement(`style`)", 'document.createElement("STYLE")', "<style>", "<style\n  media={m}>",
      'h("style", null, css)', "createElement('style', null, css)",
      "shadow.adoptedStyleSheets.push(s);", "new  CSSStyleSheet()", "sheet.insertRule(rule, 0);", "const text = declaration.cssText;",
      "// never cssText"])
      expect(scanStyleWrite(ui, "ok();\n" + line + "\n"), line).toEqual(found("style-element"));
    // The whole of a style as text is both: a member of the style, and the text of a sheet.
    for (const line of ["el.style.cssText = s", 'el.style["cssText"] = s'])
      expect(scanStyleWrite(ui, "ok();\n" + line + "\n"), line).toEqual([...found("style-write"), ...found("style-element")]);
    for (const line of ['document.createElement("div")', "<styles />", "<style-guide />", "const styles = restyle(list);", 'import "./styles/base.css";',
      "const computed = getComputedStyle(el).height;", "if (el.style === s) ok();", 'el.setAttribute("data-theme", theme);', "insertRuleFor(x);",
      "const myCssText = 1;", 'name.match("style")', 'h("p", null, line)', 'push("style")'])
      expect(scanStyleWrite(ui, line), line).toEqual([]);
    // A sheet writes no style from script, and a selector of that word is no finding.
    expect(scanStyleWrite("src/styles/base.css", ".style.wide, .a[style] { margin: 0; }")).toEqual([]);
  });

  it("theOneFileSetsItsThreePropertiesByALiteralNameAndNoOther", () => {
    const file = STYLE_WRITE_FILE;
    for (const property of STYLE_PROPERTIES) {
      expect(scanStyleWrite(file, 'root.style.setProperty("' + property + '", px);'), property).toEqual([]);
      expect(scanStyleWrite(file, "root.style.setProperty('" + property + "', px);"), property).toEqual([]);
      expect(scanStyleWrite(file, "root.style.setProperty( \n  '" + property + "' , px);"), property).toEqual([]);
    }
    const found = [{ file, line: 2, rule: "style-property" }];
    for (const line of ['root.style.setProperty("--kb", px);', "root.style.setProperty(name, px);", 'root.style.setProperty("--vvh" + suffix, px);',
      'root.style.setProperty("--vvhh", px);', 'root.style.setProperty("height", px);', "root.style.setProperty(`--vvh`, px);",
      'root.style.setProperty(STYLE_PROPERTIES[0], px);', 'root.style.setProperty("--VVH", px);', 'root.style . setProperty ("color", c);'])
      expect(scanStyleWrite(file, "ok();\n" + line + "\n"), line).toEqual(found);
    // The rest of the rule holds in that file as in any other.
    expect(scanStyleWrite(file, 'document.createElement("style")')).toEqual([{ file, line: 1, rule: "style-element" }]);
    expect(scanStyleWrite(file, "root.style.cssText = s;")).toEqual([{ file, line: 1, rule: "style-element" }]);
    // The sinks of the foundation hold there too: the one file may not assign a style whole.
    expect(scanSinks(file, "root.style = s;")).toEqual([{ file, line: 1, rule: ".style=" }]);
    expect(scanSinks(file, 'root.style.setProperty("--vvh", px);')).toEqual([]);
  });

  it("noSourceImportsFromOutsideSrc", () => {
    for (const line of ['import { STATES } from "../../e2e/gallery/states";', 'import "../../test/support/node";', 'export { x } from "../../e2e/support/look";'])
      expect(scanOutsideImport("src/ui/App.tsx", line), line).toEqual([expect.objectContaining({ rule: "outside-import" })]);
    expect(scanOutsideImport("src/main.tsx", 'import "../e2e/gallery/main";')).toHaveLength(1);
    expect(scanOutsideImport("src/ui/look/Button.tsx", 'import { Icon } from "../Icon";\nimport * as L from "../../core/lines";\nimport { h } from "preact";')).toEqual([]);
  });

  it("anImportIsResolvedFromItsFileByEveryWayThereIsToAskForAModule", () => {
    const ui = "src/ui/App.tsx";
    const found = [{ file: ui, line: 2, rule: "outside-import" }];
    for (const line of ['import { STATES } from "../../e2e/gallery/states";', 'import type { State } from "../../e2e/gallery/states";', 'import "../../e2e/gallery/main";',
      'export { x } from "../../e2e/support/look";', 'export * from "../../test/support/node";', 'const m = await import("../../e2e/gallery/main");',
      'const m = require("../../test/support/node");', 'import m = require("../../test/support/node");', 'type S = import("../../e2e/gallery/states").State;',
      'import x from "../../node_modules/nanoid/index.js";', 'import x from "../../../gateway/x";', 'import x from "./../../../e2e/x";', 'import x from "../..";',
      'import x from "../../package.json";', 'import x from "../core/../../e2e/x";'])
      expect(scanOutsideImport(ui, "ok();\n" + line + "\n"), line).toEqual(found);
    expect(scanOutsideImport(ui, 'import {\n  a,\n  b,\n} from "../../e2e/x";\n')).toEqual([{ file: ui, line: 4, rule: "outside-import" }]);
    // What stays under src, however it gets there; a package's name is the import rule's (deps.test.ts).
    for (const line of ['import { Icon } from "./Icon";', 'import * as L from "../core/lines";', 'import "../styles/base.css";', 'import x from "./look/../Icon";',
      'import x from "../ui/pair/../../core/lines";', 'import { h } from "preact";', 'import { signal } from "@preact/signals";',
      'import x from "../e2e/gallery/states";', "// import x from \"../../e2e/x\";", 'const hint = "../../e2e/x";'])
      expect(scanOutsideImport(ui, line), line).toEqual([]);
    // The same specifier leaves src from the one place and stays under it from the other.
    expect(scanOutsideImport("src/main.tsx", 'import "../e2e/gallery/main";')).toEqual([{ file: "src/main.tsx", line: 1, rule: "outside-import" }]);
    expect(scanOutsideImport("src/ui/look/Button.tsx", 'import "../../e2e/gallery/main";')).toEqual([]);
    expect(scanOutsideImport("src/styles/base.css", '@import "../../e2e/gallery/gallery.css";')).toEqual([]);     // the sheets' own rule: css-fetch
  });
});

describe("the project's own sheets", () => {
  // Every style sheet under src, wherever it stands: the two of src/styles among them.
  it("theSheetsAreClean", () => {
    const sheets = listFiles("src").map((f) => "src/" + f).filter((f) => f.endsWith(".css"));
    expect(sheets).toContain("src/styles/tokens.css");
    expect(sheets).toContain("src/styles/base.css");
    expect(sheets).toContain("src/styles/fonts.css");
    expect(sheets.flatMap((f) => scanCss(f, readText(f)))).toEqual([]);
  });
});

describe("the theme at the page's start (the look's addendum, 2.2)", () => {
  // The order is read from the text of main.tsx: the tokens before every
  // other import, and the stored choice on the root once the database has
  // opened and before the app is mounted. The system's scheme is CSS's to
  // follow, not script's, and nothing synchronous may hold the choice (7.3).
  it("theThemeIsAppliedBeforeTheMount", () => {
    const main = readText("src/main.tsx");
    expect(/^import\b.*$/m.exec(main)?.[0]).toBe('import "./styles/tokens.css";');
    const opened = main.indexOf("openDb(");
    const started = main.indexOf("await theme.start();");
    const mounted = main.indexOf("render(<App ");
    expect(opened).toBeGreaterThan(-1);
    expect(started).toBeGreaterThan(opened);
    expect(mounted).toBeGreaterThan(started);
    // The one thing drawn before it is the line of a database that did not open, which has no choice to read.
    const drawnBefore = main.slice(0, started).match(/(?<![\w$.])render\(.*/g);
    expect(drawnBefore).toEqual(['render(<p data-testid="storage-failed">{storeCouldNotBeRead}</p>, root);']);
    expect(main).not.toContain("localStorage");
    expect(main).not.toContain("matchMedia");
  });
});

describe("the page's own face at the page's start (the Agenda look's plan, stage 1)", () => {
  // Read from the text of main.tsx, as the theme's order is: the face is
  // asked for before the database is opened, so that its wait runs beside
  // the waits that are there already; and the root is marked, or not, after
  // the theme and before the app is mounted, so that the first drawing has
  // its face and no later one changes it. One ask and one wait: nothing of
  // the page asks again, or marks the root later.
  it("theFacesAreAskedForFirstAndWaitedOnBeforeTheMount", () => {
    const main = readText("src/main.tsx");
    const asked = main.indexOf("const faces = facesInTime(browserFaces(document), { setTimeout: setTimer, clearTimeout: clearTimer });");
    const opened = main.indexOf("openDb(");
    const themed = main.indexOf("await theme.start();");
    const waited = main.indexOf("if (await faces) markBundled(document.documentElement);");
    const mounted = main.indexOf("render(<App ");
    expect(asked).toBeGreaterThan(-1);
    expect(opened).toBeGreaterThan(asked);
    expect(waited).toBeGreaterThan(themed);
    expect(mounted).toBeGreaterThan(waited);
    // Nothing stands between the wait and the mount but the line that says why.
    expect(main.slice(waited, mounted).split("\n").filter((line) => line.trim() !== "" && !line.trim().startsWith("//"))).toHaveLength(1);
    for (const word of ["facesInTime(", "await faces", "markBundled("]) expect(main.split(word).length - 1, word).toBe(1);
    // The mark is written by the page's start alone: no other file under src names the function or the attribute.
    const others = listFiles("src").map((f) => "src/" + f).filter((f) => !["src/main.tsx", "src/fonts.ts", "src/styles/fonts.css"].includes(f));
    for (const file of others) for (const word of ["markBundled", "data-faces"]) expect(readText(file).includes(word), file + " " + word).toBe(false);
  });
});

describe("a page restored from the back-forward cache (the look's addendum, 12.1 row 3)", () => {
  // Read from the text of main.tsx: a `pageshow` whose `persisted` is true
  // tells the app it was hidden and then what the page is now, so that the
  // stream the page was frozen with is not trusted.
  it("aRestoredPageSyncsAgain", () => {
    const main = readText("src/main.tsx");
    expect(main).toContain('"pageshow"');
    expect(main).toContain("persisted");
    const heard = main.indexOf('window.addEventListener("pageshow"');
    const hidden = main.indexOf("app.setVisible(false);", heard);
    const shown = main.indexOf('app.setVisible(document.visibilityState === "visible");', hidden);
    expect(heard).toBeGreaterThan(-1);
    expect(hidden).toBeGreaterThan(heard);
    expect(shown).toBeGreaterThan(hidden);
    expect(main.slice(heard, hidden)).toContain("if (!event.persisted) return;");
  });
});
