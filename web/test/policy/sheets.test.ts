// The pinned declarations of the sheets (the look-and-feel addendum, sections
// 2 to 4 and 11): what each shared class must hold, value for value, read from
// the sheet itself by test/support/css.ts. A task that adds a class adds its
// rows here; the rest of a rule is the sheet's own.
import { describe, expect, it } from "vitest";
import { decl, expectDecls, rules } from "../support/css";
import { readText } from "../support/node";

const base = readText("src/styles/base.css");

// The condition of the block that holds what changes for a reader who asked for less motion (2.4).
const REDUCED = "(prefers-reduced-motion: reduce)";

// A value without its `!important`, which is the declaration's weight and no part of its value.
function plain(value: string): string {
  return value.replace(/\s*!important$/, "");
}

// Whether a `transition` written whole keeps to the one duration: `none`, or
// `var(--t-1)` with no other time beside it.
function isCrossFade(value: string): boolean {
  if (value === "none") return true;
  return value.includes("var(--t-1)") && !/var\(--t-(?!1\))|(?<![\w.-])\d*\.?\d+m?s(?![\w-])/.test(value);
}

// What the sheet's reduced-motion blocks hold against 2.4, each as the rule
// and the declaration at fault: an animation that is not `none`, and a
// transition whose duration is not `var(--t-1)`.
function motionFaults(css: string): string[] {
  const faults: string[] = [];
  for (const rule of rules(css)) {
    if (rule.media !== REDUCED) continue;
    for (const [property, written] of Object.entries(rule.decls)) {
      const value = plain(written);
      const held = property === "animation" || property.startsWith("animation-") ? value === "none"
        : property === "transition-duration" ? value === "var(--t-1)"
        : property === "transition" ? isCrossFade(value)
        : true;
      if (!held) faults.push(rule.selector + " { " + property + ": " + written + " }");
    }
  }
  return faults;
}

// Whether a selector is the root element's own: `:root` or `html`, with whatever it carries, and nothing under it.
function isTheRoot(selector: string): boolean {
  return /^(?::root|html)(?![\w-])[^\s>+~]*$/.test(selector);
}

describe("the readers of this file, on planted text", () => {
  it("anAnimationOrALongTransitionUnderReducedMotionIsAFault", () => {
    const block = (body: string): string => ".a { transition: transform var(--t-2) var(--ease); }\n@media " + REDUCED + " {\n" + body + "\n}\n";
    for (const ok of ["* { animation: none; }", "* { animation: none !important; }", ".a { transition-duration: var(--t-1); }", ".a { transition: none; }",
      ".a { transition: opacity var(--t-1) var(--ease); }", ".a { animation-name: none; }", ".a { transform: none; opacity: 1; }"])
      expect(motionFaults(block(ok)), ok).toEqual([]);
    for (const [bad, fault] of [
      [".a { animation: spin 1s infinite; }", ".a { animation: spin 1s infinite }"],
      [".a { animation: fade var(--t-1); }", ".a { animation: fade var(--t-1) }"],
      [".a { animation-duration: var(--t-1); }", ".a { animation-duration: var(--t-1) }"],
      [".a { transition-duration: var(--t-2); }", ".a { transition-duration: var(--t-2) }"],
      [".a { transition-duration: 0s; }", ".a { transition-duration: 0s }"],
      [".a { transition: opacity var(--t-2); }", ".a { transition: opacity var(--t-2) }"],
      [".a { transition: opacity var(--t-1), transform var(--t-2); }", ".a { transition: opacity var(--t-1), transform var(--t-2) }"],
      [".a { transition: opacity 180ms; }", ".a { transition: opacity 180ms }"],
      [".a { transition: opacity var(--t-1) 0.2s; }", ".a { transition: opacity var(--t-1) 0.2s }"],
    ] as const)
      expect(motionFaults(block(bad)), bad).toEqual([fault]);
    // Outside the block the same declarations are the sheet's own business.
    expect(motionFaults(".a { animation: spin 1s infinite; transition-duration: var(--t-2); }")).toEqual([]);
    expect(motionFaults("@media (min-width: 700px) { .a { animation: spin 1s infinite; } }")).toEqual([]);
  });

  it("theRootIsNamedByItsTwoSelectorsAndWhatTheyCarry", () => {
    for (const root of [":root", "html", ':root[data-theme="dark"]', "html:focus-within", "html.layout-one"]) expect(isTheRoot(root), root).toBe(true);
    for (const other of ["body", "html body", ":root .app", "html > body", ".html", "htmlish", ":root-like"]) expect(isTheRoot(other), other).toBe(false);
  });
});

describe("base.css", () => {
  // The base (2.3, 2.4, 3.2, 11): the page that never scrolls, the type, the focus ring and the five classes.
  it("theBaseOfTheSheet", () => {
    expectDecls(base, "html", { "height": "100%", "overflow": "hidden", "background-color": "var(--bg)" });
    expectDecls(base, "body", {
      "height": "100%", "overflow": "hidden", "margin": "0", "background-color": "var(--bg)", "color": "var(--text)",
      "font-family": "var(--font-ui)", "font-size": "var(--fs-3)", "line-height": "1.45", "font-weight": "400",
    });
    expectDecls(base, ":focus-visible", { "outline": "2px solid var(--accent)", "outline-offset": "-2px" });
    expectDecls(base, ".label", {
      "font-size": "var(--fs-2)", "font-weight": "600", "letter-spacing": "0.04em", "text-transform": "uppercase",
      "color": "var(--text-muted)", "line-height": "1.3",
    });
    expectDecls(base, ".display", {
      "font-family": "var(--font-display)", "font-weight": "700", "text-transform": "uppercase", "letter-spacing": "0.08em",
      "line-height": "1.3", "color": "var(--text-strong)",
    });
    expectDecls(base, ".num", { "font-variant-numeric": "tabular-nums", "text-align": "end" });
    expectDecls(base, ".mono", { "font-family": "var(--font-mono)", "font-size": "var(--fs-2)" });
    expectDecls(base, "time", { "font-variant-numeric": "tabular-nums" });
    expectDecls(base, ".vh", {
      "position": "absolute", "width": "1px", "height": "1px", "overflow": "hidden", "clip-path": "inset(50%)", "white-space": "nowrap",
    });

    // The sheet holds the reduced-motion block, in which every animation is none and every transition's duration is var(--t-1).
    expect(base).toContain("@media " + REDUCED);
    expect(rules(base).filter((rule) => rule.media === REDUCED).length).toBeGreaterThan(0);
    for (const everything of ["*", "::before", "::after"]) expect(plain(decl(base, everything, "animation", REDUCED) ?? ""), everything).toBe("none");
    expect(motionFaults(base)).toEqual([]);

    // No rule sets the root's size of type, so that 1rem is the reader's.
    const roots = rules(base).filter((rule) => isTheRoot(rule.selector));
    expect(roots.map((rule) => rule.selector)).toContain("html");
    for (const rule of roots) {
      expect(rule.decls["font-size"], rule.selector).toBeUndefined();
      expect(rule.decls["font"], rule.selector).toBeUndefined();
    }
  });

  // The reset the base stands on: every box by its border, no margin of the
  // browser's on the blocks of text, a list that carries a class drawn without
  // markers, and the controls in the page's own type.
  it("theResetOfTheSheet", () => {
    for (const everything of ["*", "::before", "::after"]) expectDecls(base, everything, { "box-sizing": "border-box" });
    for (const block of ["body", "h1", "h2", "h3", "h4", "h5", "h6", "p", "ul", "ol", "pre", "figure"]) expectDecls(base, block, { "margin": "0" });
    for (const list of ["ul[class]", "ol[class]"]) expectDecls(base, list, { "padding": "0", "list-style": "none" });
    for (const control of ["button", "input", "textarea", "select"]) expectDecls(base, control, { "font": "inherit" });
  });

  // An icon's size is a class (9): 1.25rem as it stands, 1rem inside a tag,
  // 1.5rem in the navigation; and a row never squeezes one.
  it("theIconsSizesAreClasses", () => {
    expectDecls(base, ".icon", { "width": "1.25rem", "height": "1.25rem", "flex": "none" });
    expectDecls(base, ".icon--tag", { "width": "1rem", "height": "1rem" });
    expectDecls(base, ".icon--nav", { "width": "1.5rem", "height": "1.5rem" });
  });
});
