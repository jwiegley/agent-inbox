// The tokens of the look (the look-and-feel addendum, sections 2 and 10.1):
// every token is in tokens.css with its value in both themes, and the
// palette is measured from the sheet itself: text is 4.5:1 or more on every
// surface, soft fill and state tint a class can put it on, and a control's
// boundary is 3:1 or more. The reader of the sheets (test/support/css.ts) is
// tried on planted text first.
import { describe, expect, it } from "vitest";
import { contrast, decl, expectDecls, mix, over, parseColour, parseTokens, rules } from "../support/css";
import type { Rgba } from "../support/css";
import { readText } from "../support/node";

type Theme = "light" | "dark";
const THEMES: readonly Theme[] = ["light", "dark"];

// The colours of the Agenda look (its plan, "The tokens of Agenda"; John's J113): the token, its light value, its dark value. They start from the mock-up he
// chose; a control's boundary, the third surface, the attention's amber and the light danger are the plan's, each for a floor below.
const COLOURS: readonly (readonly [string, string, string])[] = [
  ["--bg", "#f5f5f2", "#15171a"],
  ["--surface", "#ffffff", "#1b1e22"],
  ["--raised", "#ffffff", "#1f2226"],
  ["--text", "#16181d", "#e6e7e9"],
  ["--text-strong", "#16181d", "#e6e7e9"],
  ["--text-muted", "#5d6268", "#9aa0a6"],
  ["--line", "#dadad4", "#2c3035"],
  ["--line-strong", "#7f8388", "#7f858c"],
  ["--accent", "#0b6b4f", "#5fd3a6"],
  ["--accent-soft", "#e1efe9", "#1c3a30"],
  ["--on-accent", "#ffffff", "#0f221b"],
  ["--row-selected", "#ffffff", "#1c3a30"],
  ["--attention", "#8a4a00", "#f2b25c"],
  ["--danger", "#ae251d", "#ff8a80"],
  ["--on-danger", "#ffffff", "#15171a"],
  ["--ok", "#0b6b4f", "#5fd3a6"],
  ["--info", "#1b5796", "#6cb9ff"],
  ["--working", "#62409b", "#c7a4ff"],
  ["--pane-bg", "#f5f5f2", "#15171a"],
  ["--pane-fg", "#16181d", "#e6e7e9"],
  ["--pane-sel", "#cfe6dc", "#23493c"],
  ["--scrim", "rgb(0 0 0 / 0.45)", "rgb(0 0 0 / 0.45)"],
  ["--shadow", "rgb(0 0 0 / 0.3)", "rgb(0 0 0 / 0.3)"],
];

// The rest, the same in both themes, at Agenda's values (the plan's stages 2 and 4). The type is by role: the one bundled family through the sheet of the
// faces (`--face-ui` of fonts.css, which names it only where it came in time), the system's own monospace, five sizes and three line heights. The density
// is tokens: a control's least side, which has a second value where the pointer is coarse and is read apart; a row's least height and its inset; the kind's
// and the age's columns of a stream row; the foot band's one height; and a column of reading.
const REST: Record<string, string> = {
  "--font-ui": "var(--face-ui)",
  "--font-read": "var(--font-ui)",
  "--font-mono": "ui-monospace, Menlo, Consolas, monospace",
  "--fs-meta": "0.8125rem", "--fs-ui": "0.9375rem", "--fs-read": "1rem", "--fs-title": "1.25rem", "--fs-display": "1.25rem",
  "--lh-tight": "1.3", "--lh-ui": "1.45", "--lh-read": "1.55",
  "--row-min": "3rem", "--row-pad-block": "var(--s-3)", "--row-pad-inline": "var(--s-5)", "--col-kind": "calc(0.5rem + 2 * var(--s-2) + 4.3 * var(--fs-meta))", "--col-age": "2.5rem", "--band-h": "4.125rem",
  "--s-1": "0.125rem", "--s-2": "0.25rem", "--s-3": "0.375rem", "--s-4": "0.5rem",
  "--s-5": "0.75rem", "--s-6": "1rem", "--s-7": "1.25rem", "--s-8": "1.5rem",
  "--r-1": "0.125rem", "--r-2": "0.1875rem", "--r-3": "0.25rem", "--r-4": "0.375rem", "--r-pill": "62rem",
  "--shadow-pop": "0 0.5rem 1.5rem var(--shadow)",
  "--shadow-sheet": "0 -0.5rem 1.5rem var(--shadow)",
  "--z-sticky": "10", "--z-bar": "20", "--z-pill": "30", "--z-menu": "40",
  "--z-scrim": "50", "--z-sheet": "51", "--z-notice": "60", "--z-cover": "100",
  "--w-rail": "4.75rem", "--w-side": "10rem", "--w-list": "clamp(20rem, 32vw, 26rem)", "--w-inspector": "22rem", "--w-full": "72rem", "--measure": "36rem",
  "--t-1": "100ms", "--t-2": "180ms", "--ease": "cubic-bezier(0.2, 0.8, 0.2, 1)", "--t-wait": "400ms",
};

describe("the reader of the sheets, on planted text", () => {
  const planted = [
    "/* a comment, with a brace { and a rule of its own: .gone { color: red; } */",
    ".a,",
    ".b > .c[data-x=\"1,2\"]:is(.d, .e) {",
    "  margin:  0",
    "    auto ; /* dropped */",
    "  color: var(--text)",
    "}",
    "@keyframes fade { from { opacity: 0; } to { opacity: 1; } }",
    "@media (min-width:   700px) {",
    "  .a { margin: 1rem; }",
    "}",
    ".a { color: var(--accent); }",
    '@font-face { font-family: "A; B"; src: local("A"),',
    '  local("B"); font-weight: 400  700 }',
    "@container detail (min-width:   28rem) {",
    "  .a { margin: 2rem; }",
    "}",
    "",
  ].join("\n");

  it("aSheetIsReadIntoItsRules", () => {
    expect(rules(planted)).toEqual([
      { selector: ".a", media: null, decls: { margin: "0 auto", color: "var(--text)" } },
      { selector: '.b > .c[data-x="1,2"]:is(.d, .e)', media: null, decls: { margin: "0 auto", color: "var(--text)" } },
      { selector: ".a", media: "(min-width: 700px)", decls: { margin: "1rem" } },
      { selector: ".a", media: null, decls: { color: "var(--accent)" } },
      // A face is read as a rule under the at-rule's own name, its descriptors as declarations: one for each block, in the sheet's order.
      { selector: "@font-face", media: null, decls: { "font-family": '"A; B"', src: 'local("A"), local("B")', "font-weight": "400 700" } },
      // A rule of a container's block says so where a rule of a media block says its condition: the block's own words, whole (the Agenda look's plan, stage 3).
      { selector: ".a", media: "@container detail (min-width: 28rem)", decls: { margin: "2rem" } },
    ]);
    expect(() => rules("@container detail (min-width: 28rem) { @media (min-width: 43.75em) { .a { margin: 0; } } }")).toThrow();
    expect(() => rules("@media (min-width: 43.75em) { @container detail (min-width: 28rem) { .a { margin: 0; } } }")).toThrow();
    expect(() => rules("@font-face { src: local(\"A\");")).toThrow();
    expect(() => rules("@font-face { .a { color: red; } }")).toThrow();
    expect(() => rules(".a { color: red;")).toThrow();
    expect(() => rules("@supports (color: red) { .a { color: red; } }")).toThrow();
    // A starting style at the sheet's top is passed over, as a keyframe is: it is what a transition begins from, and no rule of the page at rest.
    expect(rules("@starting-style { .a { opacity: 0; } }\n.a { opacity: 1; }")).toEqual([{ selector: ".a", media: null, decls: { opacity: "1" } }]);
    expect(() => rules("@media (min-width: 700px) { @starting-style { .a { opacity: 0; } } }")).toThrow();
  });

  it("aDeclarationIsTheLastMatchingRulesAndTheMediaIsItsOwn", () => {
    expect(decl(planted, ".a", "color")).toBe("var(--accent)");
    expect(decl(planted, ".a", "margin")).toBe("0 auto");
    expect(decl(planted, ".a", "margin", "(min-width: 700px)")).toBe("1rem");
    expect(decl(planted, ".a", "margin", "@container detail (min-width: 28rem)")).toBe("2rem");
    expect(decl(planted, ".a", "color", "(min-width: 700px)")).toBeNull();
    expect(decl(planted, ".gone", "color")).toBeNull();
    expectDecls(planted, ".a", { margin: "0  auto", color: "var(--accent)" });
    expectDecls(planted, ".a", { margin: "1rem" }, "(min-width: 700px)");
    expect(() => expectDecls(planted, ".a", { margin: "1rem" })).toThrow(/\.a.*margin/);
  });

  it("theTokensOfEitherFormAreReadIntoBothThemes", () => {
    const a = parseTokens(":root { color-scheme: light dark; --bg: light-dark(#ffffff, rgb(0 0 0 / 0.5)); --s-1: 0.125rem;"
      + " --glow: 0 0 1rem light-dark(transparent, var(--bg)); }");
    expect(a).toEqual({
      form: "A",
      light: { "--bg": "#ffffff", "--s-1": "0.125rem", "--glow": "0 0 1rem transparent" },
      dark: { "--bg": "rgb(0 0 0 / 0.5)", "--s-1": "0.125rem", "--glow": "0 0 1rem var(--bg)" },
    });
    const dark = "--bg: #000000; --glow-nav: var(--accent);";
    const b = parseTokens(":root { color-scheme: light dark; --bg: #ffffff; --s-1: 0.125rem; --glow-nav: transparent; }"
      + ' @media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { ' + dark + " } }"
      + ' :root[data-theme="dark"] { color-scheme: dark; ' + dark + " }");
    expect(b).toEqual({
      form: "B",
      light: { "--bg": "#ffffff", "--s-1": "0.125rem", "--glow-nav": "transparent" },
      dark: { "--bg": "#000000", "--s-1": "0.125rem", "--glow-nav": "var(--accent)" },
    });
  });
});

describe("the tokens (2, 10.1)", () => {
  const css = readText("src/styles/tokens.css");
  const t = parseTokens(css);
  const c = (theme: Theme, name: string): Rgba => parseColour(t[theme]["--" + name]!);

  it("everyTokenOfTheAddendumIsThereWithItsValue", () => {
    for (const [name, light, dark] of COLOURS) expect([name, t.light[name], t.dark[name]]).toEqual([name, light, dark]);
    for (const [name, value] of Object.entries(REST)) expect([name, t.light[name], t.dark[name]]).toEqual([name, value, value]);
    // A control's least side by the pointer (the plan's stage 4): 1.75rem under a pointer that is fine, a mouse's, and 2.75rem, 44 CSS pixels, under one that
    // is coarse, a finger's. A bar's least height goes with it (stage 5): that control with a little room about it, 2.25rem, and the 3rem it was under a
    // finger. They are the two tokens with a second value, in the one media query of the sheet.
    expect(decl(css, ":root", "--control-min")).toBe("1.75rem");
    expect(decl(css, ":root", "--control-min", "(pointer: coarse)")).toBe("2.75rem");
    expect(decl(css, ":root", "--bar-min")).toBe("2.25rem");
    expect(decl(css, ":root", "--bar-min", "(pointer: coarse)")).toBe("3rem");
    expect(rules(css).filter((rule) => rule.media !== null).map((rule) => [rule.selector, rule.media, rule.decls]))
      .toEqual([[":root", "(pointer: coarse)", { "--control-min": "2.75rem", "--bar-min": "3rem" }]]);
    expect(Object.keys(t.light).sort()).toEqual([...COLOURS.map((r) => r[0]), ...Object.keys(REST), "--control-min", "--bar-min", ...(t.form === "B" ? ["--glow-nav", "--glow-text"] : [])].sort());
    expect(Object.keys(t.dark).sort()).toEqual(Object.keys(t.light).sort());
  });

  it("theSchemeFollowsTheSystemUntilTheAttributeSaysOtherwise", () => {
    expect(decl(css, ":root", "color-scheme")).toBe("light dark");
    expect(decl(css, ':root[data-theme="light"]', "color-scheme")).toBe("light");
    expect(decl(css, ':root[data-theme="dark"]', "color-scheme")).toBe("dark");
    expect(css).not.toMatch(/url\(|@import|font-size:/);            // the root's size is never set, and nothing is fetched
  });

  // Form B writes the dark values twice, and the two must not part; form A
  // writes each colour once, and asks the system's scheme of no media query.
  it("theTwoDarkBlocksAreEqual", () => {
    if (t.form === "B") {
      const under = (selector: string, media: string | null): Record<string, string>[] =>
        rules(css).filter((rule) => rule.selector === selector && rule.media === media).map((rule) =>
          Object.fromEntries(Object.entries(rule.decls).filter(([property]) => property.startsWith("--"))));
      const system = under(':root:not([data-theme="light"])', "(prefers-color-scheme: dark)");
      const chosen = under(':root[data-theme="dark"]', null);
      expect(system).toHaveLength(1);
      expect(chosen).toEqual(system);
      expect(Object.keys(system[0]!).length).toBeGreaterThan(0);
    } else {
      expect(css).not.toContain("prefers-color-scheme");
    }
  });

  // The bundle's one sheet is the entry's sheets in the order of their imports, and every other sheet is written on the tokens.
  it("theTokensAreTheFirstImportOfTheEntry", () => {
    const imports = [...readText("src/main.tsx").matchAll(/^import\s[^;]*?"([^"]+)";$/gm)].map((match) => match[1]);
    expect(imports[0]).toBe("./styles/tokens.css");
    expect(imports).toContain("./styles/base.css");
  });

  const SURFACES = ["bg", "surface", "raised"] as const;
  const TEXT = ["text", "text-strong", "text-muted", "accent", "attention", "danger", "ok", "info", "working"] as const;
  const ON_SOFT = ["text", "text-strong", "text-muted", "accent", "attention", "danger"] as const;
  const TINTS: Record<string, readonly number[]> = { attention: [12, 18], danger: [12, 18], ok: [12, 18], info: [18], working: [18] };
  function textPairs(theme: Theme): [string, number][] {
    const out: [string, number][] = [];
    for (const s of SURFACES) {
      const surface = c(theme, s), soft = over(c(theme, "accent-soft"), surface);
      for (const x of TEXT) out.push([x + " on " + s, contrast(c(theme, x), surface)]);
      for (const x of ON_SOFT) out.push([x + " on soft over " + s, contrast(c(theme, x), soft)]);
      for (const [x, steps] of Object.entries(TINTS)) for (const p of steps) out.push([x + " on its " + p + "% tint over " + s, contrast(c(theme, x), mix(c(theme, x), p, surface))]);
    }
    out.push(["danger on its 22% tint over raised", contrast(c(theme, "danger"), mix(c(theme, "danger"), 22, c(theme, "raised")))]);
    // The selected row's own ground (stage 5), under every text a row draws: its name, its quiet words, the accent, a deadline's and a risky mark's.
    for (const x of ON_SOFT) out.push([x + " on the selected row", contrast(c(theme, x), c(theme, "row-selected"))]);
    out.push(["on-accent on accent", contrast(c(theme, "on-accent"), c(theme, "accent"))], ["on-accent on attention", contrast(c(theme, "on-accent"), c(theme, "attention"))],
             ["on-danger on danger", contrast(c(theme, "on-danger"), c(theme, "danger"))], ["pane-fg on pane-bg", contrast(c(theme, "pane-fg"), c(theme, "pane-bg"))],
             ["pane-fg on pane-sel", contrast(c(theme, "pane-fg"), c(theme, "pane-sel"))]);
    return out;
  }

  it("everyTextPairIsAtLeastFourPointFive", () => {
    for (const theme of THEMES) {
      const pairs = textPairs(theme).sort((a, b) => a[1] - b[1]);
      console.log(theme + ": lowest text pair " + pairs[0]![0] + " " + pairs[0]![1].toFixed(2));
      for (const [name, ratio] of pairs) expect(ratio, theme + ": " + name).toBeGreaterThanOrEqual(4.5);
    }
  });

  // A control's boundary (--line-strong), the focus ring (--accent) and the
  // danger outline, each as it is drawn over a surface, against that surface;
  // and the boundary of a control whose fill is the soft one.
  const BOUNDARIES = ["line-strong", "accent", "danger"] as const;
  function boundaryPairs(theme: Theme): [string, number][] {
    const out: [string, number][] = [];
    for (const s of [...SURFACES, "pane-bg"] as const) {
      const surface = c(theme, s), soft = over(c(theme, "accent-soft"), surface);
      for (const x of BOUNDARIES) out.push([x + " on " + s, contrast(over(c(theme, x), surface), surface)]);
      out.push(["line-strong on soft over " + s, contrast(over(c(theme, "line-strong"), soft), soft)]);
    }
    // A quick answer's boundary, and the accent's bar and ring, on the selected row's ground.
    for (const x of ["line-strong", "accent"] as const) out.push([x + " on the selected row", contrast(c(theme, x), c(theme, "row-selected"))]);
    return out;
  }

  it("everyBoundaryIsAtLeastThree", () => {
    for (const theme of THEMES) {
      // The focus ring of an armed option stands on the danger's fill, in that fill's text colour: the accent's ring there is 1.01:1 and 1.44:1.
      expect(contrast(c(theme, "accent"), c(theme, "danger")), theme + ": the accent's ring on the danger's fill").toBeLessThan(3);
      expect(contrast(c(theme, "on-danger"), c(theme, "danger")), theme + ": the armed option's ring on the danger's fill").toBeGreaterThanOrEqual(3);
      const pairs = boundaryPairs(theme).sort((a, b) => a[1] - b[1]);
      console.log(theme + ": lowest boundary " + pairs[0]![0] + " " + pairs[0]![1].toFixed(2));
      for (const [name, ratio] of pairs) expect(ratio, theme + ": " + name).toBeGreaterThanOrEqual(3);
    }
  });

  it("theArithmeticIsWcags", () => {
    expect(contrast(parseColour("#000000"), parseColour("#ffffff"))).toBeCloseTo(21, 5);
    expect(contrast(parseColour("#777777"), parseColour("#ffffff"))).toBeCloseTo(4.478, 2);
    expect(over(parseColour("rgb(246 181 69 / 0.5)"), parseColour("#000000"))).toEqual([123, 90.5, 34.5, 1]);
    expect(mix(parseColour("#ff0000"), 25, parseColour("#000000"))).toEqual([63.75, 0, 0, 1]);
    expect(() => parseColour("red")).toThrow();
  });

  it("aColourIsOneOfThreeWritingsAndTheArithmeticIsOfOpaqueColours", () => {
    expect(parseColour("#f6B545")).toEqual([246, 181, 69, 1]);
    expect(parseColour("rgb(246 181 69)")).toEqual([246, 181, 69, 1]);
    expect(parseColour("rgb(246 181 69 / 0.22)")).toEqual([246, 181, 69, 0.22]);
    for (const text of ["#fff", "#f6b54538", "rgb(246, 181, 69)", "rgba(246 181 69 / 0.5)", "rgb(256 0 0)", "rgb(0 0 0 / 1.5)", "rgb(0 0 0 / 45%)",
      "transparent", "light-dark(#ffffff, #000000)", "var(--bg)", ""]) expect(() => parseColour(text), text).toThrow();
    const clear = parseColour("rgb(0 0 0 / 0.45)"), white = parseColour("#ffffff");
    expect(over(parseColour("#102030"), white)).toEqual([16, 32, 48, 1]);
    expect(over(clear, parseColour("rgb(255 255 255 / 0)"))).toEqual([0, 0, 0, 0.45]);
    expect(() => contrast(clear, white)).toThrow();
    expect(() => contrast(white, clear)).toThrow();
    expect(() => mix(clear, 12, white)).toThrow();
    expect(() => mix(white, 12, clear)).toThrow();
    expect(contrast(white, parseColour("#000000"))).toBe(contrast(parseColour("#000000"), white));
  });
});
