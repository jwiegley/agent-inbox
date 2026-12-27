// The pinned declarations of the sheets (the look-and-feel addendum, sections
// 2 to 5, 7, 8 and 11): what each shared class must hold, value for value, read
// from the sheet itself, base.css or chat.css, by test/support/css.ts. A task
// that adds a class adds its rows here; the rest of a rule is the sheet's own.
import { describe, expect, it } from "vitest";
import { INSPECTOR_ROOM } from "../../src/core/side/inspector";
import { FIT_CLASS } from "../../src/ui/chat/composerFit";
import { decl, expectDecls, rules } from "../support/css";
import { listFiles, readText } from "../support/node";

const base = readText("src/styles/base.css");
// The chat's own sheet, which main.tsx imports after the base: the quick replies' strip, and where the parts of the chat's screen stand.
const chat = readText("src/styles/chat.css");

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

// A selector that names the class `field` itself, and not a class that begins with its name (`.field-label`).
function namesTheField(selector: string): boolean {
  return /\.field(?![\w-])/.test(selector);
}

// A selector that names one of the three elements that take text, as an element and not as a part of another name.
function namesATextControl(selector: string): boolean {
  return /(?<![\w.#:-])(?:textarea|input|select)(?![\w-])/.test(selector);
}

// The rules that would set a field in type smaller than 1rem (2.3, 4.5),
// each as its selector, its media and its declaration: a rule of the class
// `field` whose size of type is not `var(--fs-read)`, and a rule of an element
// that takes text whose size is under it, and one of an element in a part of
// the page (the reset's own names the element alone) that takes the type of
// what holds it, with no size of its own. At 1rem iOS does not zoom on focus.
function smallFields(css: string): string[] {
  const faults: string[] = [];
  for (const rule of rules(css)) {
    const size = rule.decls["font-size"] ?? (rule.decls["font"] === "inherit" && /[ >+~]/.test(rule.selector) && namesATextControl(rule.selector) ? "inherit" : undefined);
    if (size === undefined) continue;
    const held = namesTheField(rule.selector) ? size === "var(--fs-read)" : namesATextControl(rule.selector) ? /^var\(--fs-(?:read|title|display)\)$/.test(size) : true;
    if (!held) faults.push(rule.selector + (rule.media === null ? "" : " " + rule.media) + " { font-size: " + size + " }");
  }
  return faults;
}

// A row whose own control is pressed: its buttons at the end take no pointer then (CC-249).
const PRESSED_ROW = ".row:has(> .btn--row:active) .row-actions";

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
    expect(motionFaults("@media (min-width: 43.75em) { .a { animation: spin 1s infinite; } }")).toEqual([]);
  });

  it("aFieldInSmallerTypeIsAFaultAtAnyWidth", () => {
    for (const ok of [".field { font-size: var(--fs-read); }", ".field { color: var(--text); }", ".field-label { font-size: var(--fs-meta); }", ".field-status { font-size: var(--fs-meta); }",
      "@media (min-width: 43.75em) { .field { font-size: var(--fs-read); } }", "input { font-size: var(--fs-read); }", "textarea { font-size: var(--fs-title); }", "input { font: inherit; }",
      ".input-like { font-size: var(--fs-meta); }", "#select { font-size: var(--fs-meta); }", ".btn { font-size: var(--fs-ui); }"])
      expect(smallFields(ok), ok).toEqual([]);
    for (const [bad, fault] of [
      [".field { font-size: var(--fs-ui); }", ".field { font-size: var(--fs-ui) }"],
      [".field { font-size: var(--fs-title); }", ".field { font-size: var(--fs-title) }"],
      [".field { font-size: inherit; }", ".field { font-size: inherit }"],
      [".edit-row > .field { font-size: var(--fs-meta); }", ".edit-row > .field { font-size: var(--fs-meta) }"],
      ["textarea.field { font-size: var(--fs-ui); }", "textarea.field { font-size: var(--fs-ui) }"],
      ["@media (min-width: 43.75em) { .field { font-size: var(--fs-ui); } }", ".field (min-width: 43.75em) { font-size: var(--fs-ui) }"],
      ["@media (min-width: 68.75em) { .pair .field:disabled { font-size: var(--fs-meta); } }", ".pair .field:disabled (min-width: 68.75em) { font-size: var(--fs-meta) }"],
      ["input { font-size: var(--fs-ui); }", "input { font-size: var(--fs-ui) }"],
      ["textarea { font-size: var(--fs-meta); }", "textarea { font-size: var(--fs-meta) }"],
      ["select { font-size: inherit; }", "select { font-size: inherit }"],
      [".direct-field textarea { font: inherit; }", ".direct-field textarea { font-size: inherit }"],
      ['.pair input[type="text"] { font-size: var(--fs-meta); }', '.pair input[type="text"] { font-size: var(--fs-meta) }'],
      ["@media (min-width: 43.75em) { button, input { font-size: var(--fs-ui); } }", "input (min-width: 43.75em) { font-size: var(--fs-ui) }"],
    ] as const)
      expect(smallFields(bad), bad).toEqual([fault]);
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
    // What an engine still draws of a control by itself is drawn in the accent, and selected text in the pane's two colours, a pair the tokens'
    // test measures, both opaque in both themes: so a selection reads the same on every ground, whatever colour its text had (audit 3, row 11).
    expectDecls(base, "html", { "accent-color": "var(--accent)" });
    expect(rules(base).filter((rule) => rule.selector.endsWith("::selection")).map((rule) => [rule.selector, rule.media, rule.decls])).toEqual([
      ["::selection", null, { "background-color": "var(--pane-sel)", "color": "var(--pane-fg)" }],
      [".pane ::selection", null, { "background-color": "var(--pane-sel)" }],
    ]);
    expectDecls(base, "body", {
      "height": "100%", "overflow": "hidden", "margin": "0", "background-color": "var(--bg)", "color": "var(--text)",
      "font-family": "var(--font-ui)", "font-size": "var(--fs-ui)", "line-height": "var(--lh-ui)", "font-weight": "400",
    });
    expectDecls(base, ":focus-visible", { "outline": "2px solid var(--accent)", "outline-offset": "-2px" });
    expectDecls(base, ".label", { "font-size": "var(--fs-meta)", "font-weight": "600", "color": "var(--text-muted)", "line-height": "var(--lh-tight)" });
    expectDecls(base, ".display", { "font-weight": "700", "line-height": "var(--lh-tight)", "color": "var(--text-strong)" });
    // The Agenda look's plan, stage 2 (audit 3, row 6): no rule of any sheet sets a text in capitals or tracks it. A label is told by its size, its weight and its
    // quiet colour, and reads in the case it was written in.
    for (const file of listFiles("src/styles").filter((name) => name.endsWith(".css")))
      for (const rule of rules(readText("src/styles/" + file)))
        for (const property of ["text-transform", "letter-spacing", "font-variant-caps"]) expect(rule.decls[property], file + " " + rule.selector + " { " + property + " }").toBeUndefined();
    expectDecls(base, ".num", { "font-variant-numeric": "tabular-nums", "text-align": "end" });
    expectDecls(base, ".mono", { "font-family": "var(--font-mono)", "font-size": "var(--fs-meta)" });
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

  // The one navigation (3.1) and its badges (4.2): a bottom bar as it stands,
  // which an open keyboard takes away (3.3); a rail from 700, which a keyboard
  // leaves; the head of the sidebar from 1,100. The current entry has a ring
  // besides its fill, and the glow in dark alone.
  it("theNavigationInItsThreeLayouts", () => {
    const RAIL = "(min-width: 43.75em)", SIDE = "(min-width: 68.75em)";
    expectDecls(base, ".badge", {
      "display": "inline-flex", "align-items": "center", "justify-content": "center", "min-width": "1.25rem", "height": "1.25rem",
      "padding": "0 var(--s-3)", "border-radius": "var(--r-pill)", "font-size": "var(--fs-meta)", "font-weight": "600", "line-height": "1",
      "font-variant-numeric": "tabular-nums",
    });
    expectDecls(base, '.badge[data-tone="attention"]', { "background-color": "var(--attention)", "color": "var(--on-accent)" });
    expectDecls(base, '.badge[data-tone="danger"]', { "background-color": "var(--danger)", "color": "var(--on-danger)" });
    expectDecls(base, ".nav", {
      "grid-area": "nav", "display": "flex", "background-color": "var(--bg)", "border-top": "1px solid var(--line)",
      "padding-bottom": "env(safe-area-inset-bottom)", "z-index": "var(--z-bar)",
    });
    expectDecls(base, ':root[data-keyboard="open"] .nav', { "display": "none" });
    expectDecls(base, ".nav-brand", { "display": "none" });
    expectDecls(base, ".nav-brand-name", { "display": "none", "font-size": "var(--fs-ui)" });
    expectDecls(base, ".nav-list", { "display": "flex", "flex": "1", "margin": "0", "padding": "0", "list-style": "none" });
    expectDecls(base, ".nav-item", { "flex": "1", "position": "relative" });
    expectDecls(base, ".nav-entry", {
      "display": "flex", "flex-direction": "column", "align-items": "center", "justify-content": "center", "min-height": "3.25rem",
      "font-size": "var(--fs-meta)", "text-decoration": "none", "border-radius": "var(--r-2)", "color": "var(--text)",
    });
    expectDecls(base, ".nav-entry .icon", { "color": "var(--accent)" });
    expectDecls(base, '.nav-entry[aria-current="page"]', {
      "background-color": "var(--accent-soft)", "color": "var(--text-strong)", "font-weight": "600",
    });
    // Agenda has no ring and no glow on the entry: its sign besides the fill is its weight.
    expect(decl(base, '.nav-entry[aria-current="page"]', "box-shadow")).toBeNull();
    // A count stays inside its entry however many digits it has: it is no wider than what is left of the entry after its start.
    expectDecls(base, ".nav .badge", {
      "position": "absolute", "top": "var(--s-2)", "inset-inline-start": "calc(50% + var(--s-3))", "max-width": "calc(50% - var(--s-3))", "pointer-events": "none",
    });

    expectDecls(base, ".nav", { "flex-direction": "column", "border-top": "0", "border-inline-end": "1px solid var(--line)", "padding-bottom": "0" }, RAIL);
    expectDecls(base, ':root[data-keyboard="open"] .nav', { "display": "flex" }, RAIL);
    expectDecls(base, ".nav-brand", { "display": "flex" }, RAIL);
    expectDecls(base, ".nav-list", { "flex-direction": "column", "flex": "none", "gap": "var(--s-2)" }, RAIL);
    expectDecls(base, ".nav-item", { "flex": "none" }, RAIL);
    expectDecls(base, ".nav-entry", { "min-height": "3.5rem" }, RAIL);

    expectDecls(base, ".nav-brand-name", { "display": "inline" }, SIDE);
    expectDecls(base, ".nav-entry", {
      "flex-direction": "row", "justify-content": "flex-start", "gap": "var(--s-4)", "min-height": "var(--control-min)", "padding": "0 var(--s-5)", "font-size": "var(--fs-ui)",
    }, SIDE);
    expectDecls(base, ".nav .badge", { "top": "50%", "inset-inline-start": "auto", "inset-inline-end": "var(--s-5)", "translate": "0 -50%" }, SIDE);

    // The foundation's entries are gone from the sheet with their anchors.
    expect(rules(base).filter((rule) => rule.selector.includes(".entries")).map((rule) => rule.selector)).toEqual([]);
  });

  // The frame (3.2, 4.10, 4.15, 11): a fixed root that ends at the keyboard, a
  // grid of the navigation and the panes; a pane as a column whose one child
  // scrolls; a bar; the root heading; the freshness line and its dot; the cover.
  it("theFrameAndItsPanes", () => {
    const TWO = "(min-width: 43.75em)", THREE = "(min-width: 68.75em)";
    expectDecls(base, ".app", {
      "position": "fixed", "inset-inline": "0", "top": "var(--vvt, 0px)", "height": "var(--vvh, 100dvh)", "overflow": "hidden", "display": "grid",
      "grid-template": '"main" minmax(0, 1fr) "nav" auto / minmax(0, 1fr)', "--inset-b": "0px",
    });
    expectDecls(base, ".app", {
      "grid-template": '"nav list detail" minmax(0, 1fr) / var(--w-rail) var(--w-list) minmax(0, 1fr)', "--inset-b": "env(safe-area-inset-bottom)",
    }, TWO);
    expectDecls(base, ".app", {
      "grid-template": '"nav list detail" auto "side list detail" minmax(0, 1fr) / var(--w-side) var(--w-list) minmax(0, 1fr)',
    }, THREE);
    expectDecls(base, ".col", { "grid-area": "main", "display": "flex", "flex-direction": "column", "min-width": "0", "min-height": "0" });
    expectDecls(base, ".col--list", { "grid-area": "list", "background-color": "var(--bg)", "border-inline-end": "1px solid var(--line)" }, TWO);
    expectDecls(base, ".col--detail", { "grid-area": "detail" }, TWO);
    // The grounds (Agenda): the navigation, the list and the sidebar on the page's ground, the detail on the surface; and a part that is pinned
    // over what scrolls takes its pane's ground by --ground, which a sheet and a menu say anew for what hangs in them.
    expectDecls(base, ".app", { "--ground": "var(--bg)" });
    expectDecls(base, ".col--detail", { "--ground": "var(--surface)", "background-color": "var(--ground)" });
    expect(rules(base).filter((one) => "--ground" in one.decls).map((one) => [one.selector, one.media, one.decls["--ground"]])).toEqual([
      [".app", null, "var(--bg)"], [".col--detail", null, "var(--surface)"], [".sheet", null, "var(--raised)"], [".menu", null, "var(--raised)"],
      // One pane over both columns (onePaneOverBothColumnsStacksTheListAndTheDetailFrom700, below): the band under a full list on the list's ground, and the head over a full detail on the detail's.
      ['.app[data-full="list"] > .col--detail', "(min-width: 43.75em)", "var(--bg)"], ['.app[data-full="detail"] > .col--list', "(min-width: 43.75em)", "var(--surface)"],
    ]);
    expect(rules(base).filter((one) => one.decls["background-color"] === "var(--ground)").map((one) => one.selector).filter((selector) => !selector.includes("data-full"))).toEqual([
      ".col--detail", ".freshness-room > .freshness", ".laid-over > .failed", ".bar", ".foot-band", ".foot-band > .notice", ".run-head", ".table th",
    ]);
    expectDecls(base, ".col--side", { "grid-area": "side", "background-color": "var(--bg)", "border-inline-end": "1px solid var(--line)" }, THREE);
    // While the inspector is drawn the root says so, and the grid has a fourth column for it, of the inspector's own width (the fleet plan's ruling E31).
    expectDecls(base, '.app[data-inspector="true"]', {
      "grid-template": '"nav list detail inspector" auto "side list detail inspector" minmax(0, 1fr) / var(--w-side) var(--w-list) minmax(0, 1fr) var(--w-inspector)',
    }, THREE);
    expectDecls(base, ".scroll", { "flex": "1", "min-height": "0", "overflow-y": "auto", "overscroll-behavior": "contain" });
    // Where a scrollbar takes room the room is kept always: a list that first grows past its pane makes no row narrower (audit 3, row 14).
    expectDecls(base, ".scroll", { "scrollbar-gutter": "stable" });
    expectDecls(base, ".scroll--last", { "padding-bottom": "var(--inset-b)" });
    expectDecls(base, ".bar", {
      "flex": "none", "display": "flex", "align-items": "center", "min-height": "var(--bar-min)", "background-color": "var(--ground)",
      "border-bottom": "1px solid var(--line)", "padding-top": "env(safe-area-inset-top)",
      "padding-inline": "max(var(--s-5), env(safe-area-inset-left)) max(var(--s-5), env(safe-area-inset-right))", "z-index": "var(--z-bar)",
    });
    // A bar is a control with a little room about it (--bar-min, by the pointer), the brand's row with it; a pushed screen's title and a root's
    // name are a row's size, in the weight of a name (the Agenda look's stage 5: the head of a list is thin).
    expectDecls(base, ".nav-brand", { "min-height": "var(--bar-min)" });
    expect(rules(base).filter((one) => one.decls["min-height"] === "3rem" || one.decls["height"] === "3rem").map((one) => one.selector)).toEqual([]);
    expectDecls(base, ".bar-title", {
      "font-size": "var(--fs-ui)", "font-weight": "600", "color": "var(--text-strong)", "white-space": "nowrap", "overflow": "hidden", "text-overflow": "ellipsis",
    });
    expectDecls(base, ".root-title", { "flex": "1", "min-width": "0", "font-size": "var(--fs-ui)" });
    expectDecls(base, ".root-title .display", { "font-size": "var(--fs-ui)", "font-weight": "600" });
    // A control at a bar's end that shows a part of the page and hides it, the navigation from the list's head and the inspector from the detail's,
    // is a plain icon while that part shows: its rule has the pressed rule's weight, by `:where`, and stands after it; under a pointer it takes
    // any button's fill.
    const FOLD = ':where(.bar > .bar-actions) > .btn[aria-pressed="true"]';
    expectDecls(base, FOLD, { "background-color": "transparent", "box-shadow": "none" });
    expectDecls(base, FOLD + ":hover", { "background-color": "var(--accent-soft)" }, "(hover: hover)");
    const order = rules(base).map((one) => one.selector);
    expect(order.indexOf(FOLD)).toBeGreaterThan(order.indexOf('.btn[aria-pressed="true"]'));
    // Agenda has no glow: no rule of the sheet draws a shadow behind text.
    expect(rules(base).filter((one) => "text-shadow" in one.decls).map((one) => one.selector)).toEqual([]);
    expectDecls(base, ".root-title-rest", { "font-size": "var(--fs-ui)", "font-weight": "400", "color": "var(--text-muted)", "font-variant-numeric": "tabular-nums" });
    expectDecls(base, ".freshness", { "flex": "none", "font-size": "var(--fs-meta)", "color": "var(--text-muted)", "font-variant-numeric": "tabular-nums" });
    // On a paired page the whole line is the control that opens Health, an anchor (4.10; the pre-flight's F10): as tall as a control, and not underlined.
    expectDecls(base, ".freshness", { "min-height": "var(--control-min)", "text-decoration": "none" });
    expectDecls(base, ".freshness-dot", { "width": "0.5rem", "height": "0.5rem", "border-radius": "var(--r-pill)", "border": "1px solid var(--attention)" });
    expectDecls(base, '.freshness[data-state="live"] .freshness-dot', { "background-color": "var(--ok)", "border-color": "var(--ok)" });
    expectDecls(base, '.freshness:not([data-state="live"])', { "color": "var(--attention)" });
    // With no pairing in force nothing is wrong (the coordinator's ruling A1): the line is muted, in a rule of the same weight that stands after the one above.
    expectDecls(base, '.freshness[data-state="unpaired"]', { "color": "var(--text-muted)" });
    const selectors = rules(base).map((rule) => rule.selector);
    expect(selectors.indexOf('.freshness[data-state="unpaired"]')).toBeGreaterThan(selectors.indexOf('.freshness:not([data-state="live"])'));
    expectDecls(base, '.freshness-seg[data-kind="alarm"]', { "color": "var(--danger)" });
    expectDecls(base, ".cover", {
      "display": "none", "position": "fixed", "inset": "0", "z-index": "var(--z-cover)", "background-color": "var(--bg)", "color": "var(--line-strong)",
    });
    expectDecls(base, '.app[data-covered="true"] .cover', { "display": "grid", "place-items": "center" });

    // Every state but live is a ring: no other rule fills the dot, so that the state is a shape and a word and not a colour alone.
    const fills = rules(base).filter((rule) => rule.selector.includes(".freshness-dot") && (rule.decls["background-color"] ?? rule.decls["background"]) !== undefined);
    expect(fills.map((rule) => rule.selector)).toEqual(['.freshness[data-state="live"] .freshness-dot']);

    // The root heading wraps and never shrinks (11): nothing holds it, or a span of it, to one line, but in the list's
    // pane, where a second line would move every row (theListsHeadIsOneLineAlways, below).
    const heading = rules(base).filter((rule) => rule.selector.includes(".root-title") && !rule.selector.startsWith(".col--list "));
    expect(heading.length).toBeGreaterThan(0);
    for (const rule of heading) {
      for (const property of ["white-space", "text-overflow", "overflow"]) expect(rule.decls[property], rule.selector + " { " + property + " }").toBeUndefined();
    }
  });

  // The list's head is one line always (the coordinator's ruling Q28). The
  // list's heading carries hera's counts after its name, and the freshness
  // line a segment for each thing amiss; each wrapped where its words were
  // longer than the list is wide, and a second line of either moved every
  // row under a finger, with no drawing of the list. In the list's pane the
  // heading's name stands whole and what follows it is cut at its end, and
  // every segment of the freshness line gives way and is cut at its end, as
  // the look cuts a one-line text elsewhere; the words themselves are in the
  // page whole. Nothing else between the list's bar and its scroller takes a
  // room that can change: a failed pairing's line is laid over the scroller,
  // and the notice and the strip stand in the foot band
  // (theListsPaneKeepsTheFootBandUnderItsScrollerAndLaysNoLineThatPassesOverIt).
  it("theListsHeadIsOneLineAlways", () => {
    expectDecls(base, ".col--list > .bar > .root-title", { "display": "flex", "align-items": "baseline" });
    expectDecls(base, ".col--list > .bar > .root-title > .display", { "flex": "none", "white-space": "nowrap" });
    // What follows the name keeps the space before it, which a flex item would lose at its start.
    expectDecls(base, ".col--list > .bar > .root-title > .root-title-rest", { "flex": "1", "min-width": "0", "white-space": "pre", "overflow": "hidden", "text-overflow": "ellipsis" });
    expectDecls(base, ".col--list > .freshness", { "white-space": "nowrap" });
    expectDecls(base, ".col--list > .freshness > .freshness-seg", { "min-width": "0", "overflow": "hidden", "text-overflow": "ellipsis" });
    // The line is a row of its segments that does not wrap, and no rule lets it.
    expect(decl(base, ".freshness", "display")).toBe("flex");
    for (const rule of rules(base).filter((one) => /\.freshness(?![\w-])/.test(one.selector))) expect(rule.decls["flex-wrap"], rule.selector + " { flex-wrap }").toBeUndefined();
    // The one-line text the look cuts elsewhere is cut the same way.
    expect([decl(base, ".bar-title", "white-space"), decl(base, ".bar-title", "overflow"), decl(base, ".bar-title", "text-overflow")]).toEqual(["nowrap", "hidden", "ellipsis"]);
  });

  // Buttons (4.1), tags and chips (4.2). A button is its fill, its boundary and
  // its label, with five variants; its states are attributes; it answers a
  // pointer only where the device hovers. A tag is a small label on the soft
  // fill or, with a tone, in the state's colour on its 18% tint; a status
  // word's dot is solid, and a ring for idle alone. A chip is a button drawn
  // as a pill, and chips stand in a row that scrolls inside itself.
  it("buttonsTagsAndChips", () => {
    const HOVER = "(hover: hover)";
    expectDecls(base, ".btn", {
      "display": "inline-flex", "align-items": "center", "justify-content": "center", "gap": "var(--s-4)", "min-height": "var(--control-min)", "min-width": "var(--control-min)",
      "padding": "var(--s-1) var(--s-5)", "font-size": "var(--fs-ui)", "font-weight": "600", "line-height": "var(--lh-ui)", "border": "1px solid var(--line-strong)",
      "border-radius": "var(--r-1)", "background-color": "var(--raised)", "color": "var(--text-strong)",
    });
    expectDecls(base, ".btn--primary", { "background-color": "var(--accent)", "color": "var(--on-accent)", "border-color": "transparent" });
    expectDecls(base, ".btn--primary:focus-visible", { "outline-color": "var(--text-strong)", "outline-offset": "2px" });
    expectDecls(base, ".btn--danger", {
      "color": "var(--danger)", "border-color": "var(--danger)", "background-color": "color-mix(in srgb, var(--danger) 12%, var(--raised))",
    });
    expectDecls(base, ".btn--quiet", { "border-color": "transparent", "background-color": "transparent" });
    expectDecls(base, ".btn--icon", { "width": "var(--control-min)", "height": "var(--control-min)", "padding": "0" });
    expectDecls(base, ".btn--row", {
      "width": "100%", "justify-content": "flex-start", "text-align": "start", "border-color": "transparent", "border-radius": "0", "background-color": "transparent",
    });
    expectDecls(base, '.btn[aria-pressed="true"]', { "background-color": "var(--accent-soft)", "box-shadow": "inset 0 0 0 1px var(--line-strong)" });
    expectDecls(base, ".btn:disabled", { "opacity": "0.5" });
    // One that only waits its settle time is drawn as it is when ready, by the rule after it and nothing but its strength (John's word of 2026-12-02).
    expectDecls(base, '.btn[data-settling="true"]:disabled', { "opacity": "1" });
    expectDecls(base, '.btn[data-armed="true"]', { "background-color": "var(--danger)", "color": "var(--on-danger)", "border-color": "var(--danger)" });
    // The focus ring on the armed fill is the fill's own text colour (audit 1, row 14): the page's ring is the accent's, inside the edge, which
    // the danger's fill all but hides, and on-danger on danger is a pair the tokens' test holds. The rule changes the ring's colour and nothing else.
    expect(rules(base).filter((rule) => rule.selector === '.btn[data-armed="true"]:focus-visible').map((rule) => [rule.media, rule.decls]))
      .toEqual([[null, { "outline-color": "var(--on-danger)" }]]);
    expect([decl(base, ":focus-visible", "outline"), decl(base, '.btn[data-armed="true"]', "background-color")]).toEqual(["2px solid var(--accent)", "var(--danger)"]);
    expectDecls(base, ".btn-label", { "overflow-wrap": "anywhere" });
    expectDecls(base, '[aria-expanded="true"] > .icon[data-icon="disclose"]', { "rotate": "90deg" });

    expectDecls(base, ".tag", {
      "display": "inline-flex", "align-items": "center", "gap": "var(--s-2)", "font-size": "var(--fs-meta)", "padding": "0.0625rem var(--s-3)",
      "border-radius": "var(--r-2)", "background-color": "var(--accent-soft)", "color": "var(--text-strong)",
    });
    expectDecls(base, ".tag--kind", { "font-family": "var(--font-mono)" });
    for (const tone of ["ok", "attention", "danger", "working", "info"])
      expectDecls(base, '.tag[data-tone="' + tone + '"]', { "color": "var(--" + tone + ")", "background-color": "color-mix(in srgb, var(--" + tone + ") 18%, var(--surface))" });
    expectDecls(base, ".tag-dot", {
      "width": "0.5rem", "height": "0.5rem", "border-radius": "var(--r-pill)", "border": "1px solid currentColor", "background-color": "currentColor",
    });
    expectDecls(base, '.tag[data-dot="idle"] .tag-dot', { "background-color": "transparent", "color": "var(--text-muted)" });
    for (const [dot, colour] of [["running", "var(--ok)"], ["working", "var(--working)"], ["waiting", "var(--attention)"], ["error", "var(--danger)"]] as const)
      expectDecls(base, '.tag[data-dot="' + dot + '"] .tag-dot', { "color": colour });
    expectDecls(base, ".chip", { "border-radius": "var(--r-pill)", "padding": "0 var(--s-5)", "flex": "none" });
    expectDecls(base, ".chips", { "display": "flex", "gap": "var(--s-3)", "overflow-x": "auto", "overscroll-behavior": "contain" });

    // Where the device hovers, and nowhere else: the soft fill; the accent kept; the danger's deeper tint.
    expectDecls(base, ".btn:hover", { "background-color": "var(--accent-soft)" }, HOVER);
    expectDecls(base, ".btn--primary:hover", { "background-color": "var(--accent)" }, HOVER);
    expectDecls(base, ".btn--danger:hover", { "background-color": "color-mix(in srgb, var(--danger) 22%, var(--raised))" }, HOVER);
    const all = rules(base);
    expect(all.filter((rule) => rule.selector.includes(":hover") && rule.media !== HOVER).map((rule) => rule.selector)).toEqual([]);
    // Pressed down, where the device hovers and nowhere else (audit 1, row 2): the fill the button has under the pointer and a ring inside its edge,
    // in the colour of its own boundary, so no fill is a new one. A disabled button shows no press, and under a finger none is drawn: there a
    // press is not told from the start of a scroll or a swipe until the finger has moved. A row takes the selection's fill for the press, whole,
    // and its control no fill and no ring; the pill keeps its fill and its shadow. Three rules for a pressed state stand outside that query and draw
    // no press: a row's, which keeps its press from its own buttons (PRESSED_ROW), and the foot band's two lines', each of which says again what the line's first rule says, so that a finger's touch on the line is the
    // line's own in Chromium (theFootBandIsOneRoomOfOneHeightOnEveryScreen, below).
    const PRESS = ":active:where(:not(:disabled))";
    expect(all.filter((rule) => rule.selector.includes(":active")).map((rule) => [rule.selector, rule.media, rule.decls])).toEqual([
      [".btn" + PRESS, HOVER, { "background-color": "var(--accent-soft)", "box-shadow": "inset 0 0 0 2px var(--line-strong)" }],
      [".btn--primary" + PRESS, HOVER, { "background-color": "var(--accent)", "box-shadow": "inset 0 0 0 2px var(--on-accent)" }],
      [".btn--danger" + PRESS, HOVER, { "background-color": "color-mix(in srgb, var(--danger) 22%, var(--raised))", "box-shadow": "inset 0 0 0 2px var(--danger)" }],
      [".foot-band > .strip:active", null, { "min-width": "0" }],
      [".foot-band > .notice:active", null, { "min-width": "0" }],
      // The recommended option of an item's panel, which is drawn on the soft fill and not on the accent's (the Agenda look's stage 5): any button's press.
      [".panel-options .btn--primary" + PRESS, HOVER, { "background-color": "var(--accent-soft)", "box-shadow": "inset 0 0 0 2px var(--line-strong)" }],
      // And of the sheet of every option, whose options are drawn as the panel's are.
      [".item-sheet-options .btn--primary" + PRESS, HOVER, { "background-color": "var(--accent-soft)", "box-shadow": "inset 0 0 0 2px var(--line-strong)" }],
      [PRESSED_ROW, null, { "pointer-events": "none" }],
      [".row:has(> .btn--row:active:not(:disabled))", HOVER, { "background-color": "var(--row-selected)", "box-shadow": "inset 3px 0 0 var(--accent)" }],
      [".row > .btn--row:active", HOVER, { "background-color": "transparent", "box-shadow": "none" }],
      [".pill" + PRESS, HOVER, { "background-color": "var(--accent)", "box-shadow": "inset 0 0 0 2px var(--on-accent), var(--shadow-pop)" }],
    ]);
    // The two that stand under any pointer draw nothing: what each declares, the line's first rule declares already.
    for (const line of [".foot-band > .strip", ".foot-band > .notice"])
      expect(decl(base, line, "min-width"), line).toBe(decl(base, line + ":active", "min-width"));
    // A press's fill is its hover's own, each for each.
    for (const variant of [".btn", ".btn--primary", ".btn--danger"])
      expect(decl(base, variant + PRESS, "background-color", HOVER), variant).toBe(decl(base, variant + ":hover", "background-color", HOVER));
    // Hover, press and focus take no transition. The one transition a button's rule names is the wait before a write under way is drawn at half
    // strength (audit 1, row 3): a step of no length, --t-wait later, into the wait alone, so that a write hera answers sooner dims nothing.
    const BUSY = '.btn[data-writing="true"]:disabled';
    expect(all.filter((one) => one.selector === BUSY).map((one) => [one.media, one.decls])).toEqual([[null, { "transition": "opacity 0s linear var(--t-wait)" }]]);
    expect(decl(readText("src/styles/tokens.css"), ":root", "--t-wait")).toBe("400ms");
    // The wait is for a button that says it waits for its write and for nothing else, which the look's Button alone says: one that is out of
    // reach for a reason of its own is busy too while its bar settles, and is at half strength from the frame it is drawn in.
    expect(readText("src/ui/look/Button.tsx")).toContain('attributes["data-writing"] = props.busy === true && props.disabled !== true ? "true" : undefined;');
    expect(all.filter((one) => one.selector.includes("aria-busy")).map((one) => one.selector)).toEqual([]);
    for (const rule of all.filter((one) => one.selector.includes(".btn") && one.selector !== BUSY))
      for (const property of Object.keys(rule.decls)) expect(property.startsWith("transition"), rule.selector + " { " + property + " }").toBe(false);

    // A state stands over a hover: its rule has a hover rule's weight and comes
    // after it, so that an armed option under the pointer keeps its fill under its text.
    const at = (selector: string, media: string | null): number => all.findIndex((rule) => rule.selector === selector && rule.media === media);
    const lastHover = Math.max(...[".btn:hover", ".btn--primary:hover", ".btn--danger:hover"].map((selector) => at(selector, HOVER)));
    for (const state of ['.btn[aria-pressed="true"]', '.btn[data-armed="true"]']) expect(at(state, null), state).toBeGreaterThan(lastHover);
    // A press stands over a hover and under a state, in the same way: each of its rules has a hover rule's weight, by `:where`, stands after the
    // hover rules, and before the states'. So an armed option that is pressed keeps the danger's fill under its text.
    const presses = [".btn", ".btn--primary", ".btn--danger"].map((variant) => at(variant + PRESS, HOVER));
    expect(Math.min(...presses)).toBeGreaterThan(lastHover);
    for (const state of ['.btn[aria-pressed="true"]', '.btn[data-armed="true"]']) expect(at(state, null), state).toBeGreaterThan(Math.max(...presses));
    expect(at(".pill" + PRESS, HOVER)).toBeGreaterThan(at(".pill:hover", HOVER));

    // A disabled button is its own look at half strength: no rule that reaches one gives it another fill or colour. A rule of a press reaches none:
    // it names the disabled only to leave them out.
    const disabled = all.filter((rule) => rule.selector.includes(":disabled") && (rule.selector.includes(".btn") || /(?<![\w.#-])button(?![\w-])/.test(rule.selector))
      && !rule.selector.includes(":not(.btn)") && !rule.selector.includes(":active"));
    expect(disabled.map((rule) => [rule.selector, rule.media])).toEqual([[".btn:disabled", null], ['.btn[data-settling="true"]:disabled', null], [BUSY, null]]);
    expect(Object.keys(all.find((rule) => rule.selector === '.btn[data-settling="true"]:disabled')?.decls ?? {})).toEqual(["opacity"]);
    // Every rule of a press leaves the disabled out, but the one that takes the fill and the ring from a row's own control, which gives none, and
    // the two of the foot band's lines, which are no controls, and of a pressed row's buttons, which draw no press (above).
    expect(all.filter((rule) => rule.selector.includes(":active") && !rule.selector.includes(":not(:disabled)")).map((rule) => rule.selector))
      .toEqual([".foot-band > .strip:active", ".foot-band > .notice:active", PRESSED_ROW, ".row > .btn--row:active"]);
    for (const property of ["background", "background-color", "color", "border-color"]) expect(decl(base, ".btn:disabled", property), property).toBeNull();

    // Each dot but the idle one is solid: no other rule takes the fill from a dot.
    const dotFills = all.filter((rule) => rule.selector.includes(".tag-dot") && (rule.decls["background-color"] ?? rule.decls["background"]) !== undefined);
    expect(dotFills.map((rule) => rule.selector)).toEqual([".tag-dot", '.tag[data-dot="idle"] .tag-dot']);

    // A tag that can lie on a selected row or a table's row has an opaque fill:
    // the soft fill laid over the surface. A tag with a tone has its tint
    // instead, which is opaque already: its rules come after, and lay no fill over it.
    for (const lying of [".row .tag", ".table .tag"])
      expectDecls(base, lying, { "background": "linear-gradient(var(--accent-soft), var(--accent-soft)) var(--surface)" });
    expectDecls(base, ".tag[data-tone]", { "background-image": "none" });
    const lastLying = Math.max(at(".row .tag", null), at(".table .tag", null));
    for (const toned of [".tag[data-tone]", ...["ok", "attention", "danger", "working", "info"].map((tone) => '.tag[data-tone="' + tone + '"]')])
      expect(at(toned, null), toned).toBeGreaterThan(lastLying);
  });

  // Fields (4.5), the segmented control and menus (4.7), cards (4.3) and
  // quotes (4.4); a row of the quick replies' editor; and the pairing screen
  // with its code. A field is a well where a button is raised, with its label
  // over it and its status under it; a segmented control is buttons joined
  // under one edge, the pressed one in the heavier weight besides its fill and
  // its ring; a menu is a raised panel of rows; a card is a thing that stands
  // alone; a quote is a bar at its start, in the colour of its tone.
  it("fieldsSegmentsMenusCardsAndQuotes", () => {
    expectDecls(base, ".field", {
      "width": "100%", "min-height": "var(--control-min)", "padding": "var(--s-2) var(--s-5)", "font-size": "var(--fs-read)", "line-height": "var(--lh-ui)",
      "border": "1px solid var(--line-strong)", "border-radius": "var(--r-1)", "background-color": "var(--bg)", "color": "var(--text-strong)",
    });
    expectDecls(base, ".field:disabled", { "opacity": "0.5" });
    expectDecls(base, ".field-label", { "display": "block", "font-size": "var(--fs-meta)", "color": "var(--text-muted)" });
    expectDecls(base, ".field-status", { "font-size": "var(--fs-meta)", "color": "var(--text-muted)" });
    expectDecls(base, '.field-status[data-tone="danger"]', { "color": "var(--danger)" });
    // A checkbox (audit 2, row 4; audit 3, row 12): one box of the look's own in every engine, as large as an icon, a well as a field is; checked, the
    // accent's fill with a tick in its text colour, a pair the tokens' test holds, so the state is a shape besides a colour. These are its rules
    // and no more: none animates it, and none gives it a control's size, which is its label's.
    expect(rules(base).filter((rule) => /\.check(?![\w-])/.test(rule.selector)).map((rule) => [rule.selector, rule.media, rule.decls])).toEqual([
      [".check", null, { "appearance": "none", "flex": "none", "display": "inline-grid", "place-content": "center", "width": "1.25rem", "height": "1.25rem", "margin": "0",
        "border": "1px solid var(--line-strong)", "border-radius": "var(--r-1)", "background-color": "var(--bg)" }],
      [".check::before", null, { "content": '""', "width": "0.75rem", "height": "0.75rem", "clip-path": "polygon(14% 44%, 0 65%, 50% 100%, 100% 16%, 80% 0, 43% 62%)" }],
      [".check:checked", null, { "background-color": "var(--accent)", "border-color": "var(--accent)" }],
      [".check:checked::before", null, { "background-color": "var(--on-accent)" }],
      [".check:focus-visible", null, { "outline-color": "var(--text-strong)", "outline-offset": "2px" }],
      [".check:disabled", null, { "opacity": "0.5" }],
      [".check:checked::before", "(forced-colors: active)", { "background-color": "CanvasText" }],
    ]);
    // The box is an icon's size, and its focus ring the recommended button's, outside its edge: the checked fill would hide the page's own.
    expect([decl(base, ".check", "width"), decl(base, ".check", "height")]).toEqual([decl(base, ".icon", "width"), decl(base, ".icon", "height")]);
    expect([decl(base, ".check:focus-visible", "outline-color"), decl(base, ".check:focus-visible", "outline-offset")])
      .toEqual([decl(base, ".btn--primary:focus-visible", "outline-color"), decl(base, ".btn--primary:focus-visible", "outline-offset")]);
    // Every checkbox the page draws is that box, and its label a control's height: no sheet sizes a checkbox itself.
    const sources = listFiles("src").filter((file) => file.endsWith(".tsx")).map((file) => readText("src/" + file)).join("\n");
    // The sixth is the disabled one of a row of what was, in the place of the row's own while the rows are picked (Row.tsx's WasRow);
    // the seventh hera's Auto-approve, in Settings (AutoApprove.tsx); the eighth a box of a choice of several, on an item's bar (AnswerBar.tsx; CC-179).
    // Until J238 (2026-12-17) there were nine: web push's switch and the one of the page's own notifications, in Settings, which are one choice of three since.
    // And since CC-222 (J247, 2026-12-20) Auto-approve's second box under it, "Auto-allow even for risky operations" (AutoApprove.tsx): eight.
    expect(sources.match(/type="checkbox"/g)).toHaveLength(8);
    expect(sources.match(/<input type="checkbox" class="check" /g)).toHaveLength(8);
    // A radio (J238): one of a group of choices of which one is chosen. The choice is a row button that says so, in the plain weight as a segment
    // is, and the mark before its words is the look's own in every engine: a round well of the checkbox's size; chosen, the accent's fill with a
    // round dot in its text colour and the words in the heavier weight, so the state is a shape and a weight besides a colour. These are its rules
    // and no more: none animates it, and the focus ring, the hover and the half strength of one that takes no press are the button's.
    expect(rules(base).filter((rule) => /\.radio(?![\w-])|role="radio"/.test(rule.selector)).map((rule) => [rule.selector, rule.media, rule.decls])).toEqual([
      ['.btn[role="radio"]', null, { "font-weight": "400" }],
      ['.btn[role="radio"][aria-checked="true"]', null, { "font-weight": "600" }],
      [".radio", null, { "flex": "none", "display": "inline-grid", "place-content": "center", "width": "1.25rem", "height": "1.25rem",
        "border": "1px solid var(--line-strong)", "border-radius": "var(--r-pill)", "background-color": "var(--bg)" }],
      [".radio::before", null, { "content": '""', "width": "0.5rem", "height": "0.5rem", "border-radius": "var(--r-pill)" }],
      ['[aria-checked="true"] > .radio', null, { "background-color": "var(--accent)", "border-color": "var(--accent)" }],
      ['[aria-checked="true"] > .radio::before', null, { "background-color": "var(--on-accent)" }],
      ['[aria-checked="true"] > .radio::before', "(forced-colors: active)", { "background-color": "CanvasText" }],
    ]);
    // The mark is the checkbox's well, round: its size, its boundary and its fill, and chosen the checked box's.
    for (const property of ["width", "height", "border", "background-color"]) expect(decl(base, ".radio", property), property).toBe(decl(base, ".check", property));
    for (const property of ["background-color", "border-color"]) expect(decl(base, '[aria-checked="true"] > .radio', property), property).toBe(decl(base, ".check:checked", property));
    expect(decl(base, '[aria-checked="true"] > .radio::before', "background-color")).toBe(decl(base, ".check:checked::before", "background-color"));
    // The page draws no radio of the browser's own, of whose group Tab would reach one (KM.5, D.13; e2e/support/parity.ts): the one group of
    // choices, the notifications' in Settings (Notifications.tsx), is of buttons, each with that mark, hidden from a reader of the page, who is
    // told the state by the button.
    expect(sources.match(/type="radio"/g)).toBeNull();
    expect(sources.match(/role="radio"/g)).toHaveLength(1);
    expect(sources).toMatch(/<button key=\{option\.choice\} type="button" class="btn btn--row" role="radio" aria-checked=\{option\.chosen \? "true" : "false"\} /);
    expect(sources.match(/<span class="radio" aria-hidden="true" \/>/g)).toHaveLength(1);
    expect(sources.match(/class="radio"/g)).toHaveLength(1);
    expectDecls(readText("src/styles/item.css"), ".item-check", { "min-height": "var(--control-min)" });
    for (const file of listFiles("src/styles").filter((one) => one.endsWith(".css")))
      expect(rules(readText("src/styles/" + file)).filter((rule) => /(?<![\w.#-])input(?![\w-])/.test(rule.selector) && !rule.selector.includes('[type="range"]')
        && rule.selector !== "input").map((rule) => rule.selector), file).toEqual([]);
    expectDecls(readText("src/styles/settings.css"), ".settings-check", { "min-height": "var(--control-min)" });
    for (const label of [".stream-check", ".stream-pick"]) expectDecls(readText("src/styles/stream.css"), label, { "display": "inline-flex", "align-items": "center", "min-height": "var(--control-min)" });
    expectDecls(readText("src/styles/stream.css"), ".stream-pick", { "justify-content": "center", "min-width": "var(--control-min)" });
    // A range (audit 2, row 5): its track and its thumb are the page's, on the tokens, in WebKit and in Firefox alike, each engine's part in a rule
    // of its own. The track is the boundary's colour, which the tokens' test holds to 3:1 on every ground, and the thumb the accent's, as large
    // as an icon and centred on the track by half of what it is taller by. No part of the track is filled, which in WebKit would take a style
    // set from script; and no rule of it names an outline, so its focus ring is the page's own.
    const track = { "height": "0.25rem", "border-radius": "var(--r-pill)", "background-color": "var(--line-strong)" };
    const thumb = { "width": "1.25rem", "height": "1.25rem", "border": "0", "border-radius": "var(--r-pill)", "background-color": "var(--accent)" };
    expect(rules(base).filter((rule) => /\.range(?![\w-])/.test(rule.selector)).map((rule) => [rule.selector, rule.media, rule.decls])).toEqual([
      [".range", null, { "appearance": "none", "padding": "0", "border": "0", "background-color": "transparent" }],
      [".range::-webkit-slider-runnable-track", null, track],
      [".range::-webkit-slider-thumb", null, { "appearance": "none", "width": thumb.width, "height": thumb.height, "margin-top": "-0.5rem", "border": "0",
        "border-radius": thumb["border-radius"], "background-color": thumb["background-color"] }],
      [".range::-moz-range-track", null, track],
      [".range::-moz-range-thumb", null, thumb],
    ]);
    expect((parseFloat(track.height) - parseFloat(thumb.height)) / 2).toBe(parseFloat(decl(base, ".range::-webkit-slider-thumb", "margin-top") ?? ""));
    for (const file of listFiles("src/styles").filter((one) => one.endsWith(".css")))
      expect(rules(readText("src/styles/" + file)).filter((rule) => /::-(?:webkit-slider|moz-range)/.test(rule.selector) && !rule.selector.startsWith(".range::")).map((rule) => rule.selector), file).toEqual([]);
    expectDecls(base, ".seg", { "display": "inline-flex", "border": "1px solid var(--line-strong)", "border-radius": "var(--r-1)", "overflow": "hidden" });
    expectDecls(base, ".seg > .btn", { "border": "0", "border-radius": "0", "border-inline-start": "1px solid var(--line-strong)", "font-weight": "400" });
    expectDecls(base, ".seg > .btn:first-child", { "border-inline-start": "0" });
    expectDecls(base, '.seg > .btn[aria-pressed="true"]', { "font-weight": "600" });
    expectDecls(base, ".menu", {
      "min-width": "13.75rem", "background-color": "var(--raised)", "border": "1px solid var(--line)", "border-radius": "var(--r-2)",
      "box-shadow": "var(--shadow-pop)", "z-index": "var(--z-menu)",
    });
    expectDecls(base, '.menu [data-tone="danger"]', { "color": "var(--danger)" });
    // A card is a section of its page and no box (the Agenda look's stage 6): the page's own ground, a rule under it, and no room at its sides. The pairing
    // screen's one card is a box still, from 700, where it stands alone at the page's centre.
    expectDecls(base, ".card", { "border": "0", "border-bottom": "1px solid var(--line)", "border-radius": "0", "background-color": "transparent", "padding": "var(--s-5) 0" });
    expectDecls(base, ".pair > .card", { "border": "1px solid var(--line)", "border-radius": "var(--r-3)", "background-color": "var(--raised)" }, "(min-width: 43.75em)");
    // One setting is ruled off from the next.
    expectDecls(base, ".setting + .setting", { "border-top": "1px solid var(--line)" });
    expectDecls(base, ".quote", { "border-inline-start": "3px solid var(--line-strong)", "padding": "var(--s-3) var(--s-5)" });
    for (const tone of ["attention", "danger", "ok"]) expectDecls(base, '.quote[data-tone="' + tone + '"]', { "border-inline-start-color": "var(--" + tone + ")" });
    expectDecls(base, ".quote--raised", { "background-color": "var(--raised)", "border-radius": "var(--r-1)" });
    expectDecls(base, ".edit-row", { "display": "flex", "align-items": "center", "gap": "var(--s-3)" });
    expectDecls(base, ".pair", {
      "grid-column": "1 / -1", "grid-row": "1 / -1", "overflow-y": "auto", "overscroll-behavior": "contain", "padding-bottom": "env(safe-area-inset-bottom)",
    });
    expectDecls(base, ".pair-code", { "font-size": "var(--fs-title)", "font-weight": "600", "color": "var(--text-strong)", "font-variant-numeric": "tabular-nums" });

    const all = rules(base);
    const at = (selector: string): number => all.findIndex((rule) => rule.selector === selector && rule.media === null);
    // A field's focus is the focus ring alone: no rule of the field's turns on focus, and none sets or takes away an outline.
    const fields = all.filter((rule) => namesTheField(rule.selector));
    expect(fields.map((rule) => rule.selector)).toEqual(expect.arrayContaining([".field", ".field:disabled"]));
    for (const rule of fields) {
      expect(rule.selector).not.toMatch(/:focus/);
      for (const property of Object.keys(rule.decls)) expect(property.startsWith("outline"), rule.selector + " { " + property + " }").toBe(false);
    }
    // A disabled field is its own look at half strength, as a disabled button is.
    expect(all.filter((rule) => namesTheField(rule.selector) && rule.selector.includes(":disabled")).map((rule) => [rule.selector, rule.decls])).toEqual([[".field:disabled", { "opacity": "0.5" }]]);
    // The first button of a joined group has no divider before it: its rule stands after the one that draws the dividers, whose weight it outdoes besides.
    expect(at(".seg > .btn:first-child")).toBeGreaterThan(at(".seg > .btn"));
    // The pressed one is told by its weight besides its fill and its ring; the rule stands after the one that makes the others lighter.
    expect(at('.seg > .btn[aria-pressed="true"]')).toBeGreaterThan(at(".seg > .btn"));
    // A tone's bar stands after the quote's own, which has the same weight less the attribute.
    for (const tone of ["attention", "danger", "ok"]) expect(at('.quote[data-tone="' + tone + '"]'), tone).toBeGreaterThan(at(".quote"));
    // The foundation's rules are gone with its markup: of a heading, a button
    // and an input the sheet holds the reset alone, and none of the
    // foundation's classes is left.
    expect(all.filter((rule) => ["h2", "button", "input"].includes(rule.selector)).map((rule) => [rule.selector, rule.decls])).toEqual([
      ["h2", { "margin": "0" }], ["button", { "font": "inherit" }], ["input", { "font": "inherit" }]]);
    // The foundation's own `.row` went with them; the class is now the row of a list (4.3), and none of its rules is the foundation's `.row .label`.
    expect(all.map((rule) => rule.selector).filter((selector) => /^(?:button|input)[.:[]|\.(?:this-device|choices|pair-form|code|value)(?![\w-])|^\.row \.label$/.test(selector))).toEqual([]);
  });

  // A field is 1rem at every width (2.3): the class says so itself, no rule
  // of it says less in any media block, and no rule of an element that takes
  // text sets it in smaller type. Under 1rem iOS zooms the page on focus.
  it("aFieldIsSixteenPixelsAtEveryWidth", () => {
    expect(decl(base, ".field", "font-size")).toBe("var(--fs-read)");
    for (const sheet of [base, chat, readText("src/styles/item.css")]) expect(smallFields(sheet)).toEqual([]);
    // The reset gives a control the type of what holds it, by `font` alone; the size is the class's.
    for (const control of ["input", "textarea", "select"]) expect(rules(base).filter((rule) => rule.selector === control).map((rule) => rule.decls), control).toEqual([{ "font": "inherit" }]);
  });

  // A disabled or busy button is still what a tap lands on (4.1: "disabled: 50%
  // opacity", and nothing more). It takes the tap and does nothing with it, as
  // a disabled button does by itself; were it no target, the tap would fall to
  // what lies behind it, and a second tap on a row's busy button would open the row.
  it("aDisabledButtonIsStillWhatATapLandsOn", () => {
    const all = rules(base);
    expect(all.filter((rule) => rule.selector === ".btn:disabled").map((rule) => [rule.media, rule.decls])).toEqual([[null, { "opacity": "0.5" }]]);
    const buttons = all.filter((rule) => rule.selector.includes(".btn"));
    expect(buttons.map((rule) => rule.selector)).toEqual(expect.arrayContaining([".btn", ".btn:disabled", ".btn:hover"]));
    // A row pressed keeps its press from its own buttons (rowsTablesMessagesAndThePane); that rule is of them, and of no button.
    for (const rule of buttons) if (rule.selector !== PRESSED_ROW) expect(rule.decls["pointer-events"], rule.selector + " { pointer-events }").toBeUndefined();
  });

  // A label wraps and is never cut (4.1): nothing holds a button, or its label, to one line or hides what does not fit.
  it("aLabelIsNeverCut", () => {
    const buttons = rules(base).filter((rule) => rule.selector.includes(".btn"));
    expect(buttons.map((rule) => rule.selector)).toEqual(expect.arrayContaining([".btn", ".btn-label", ".btn--row"]));
    for (const rule of buttons)
      for (const property of ["white-space", "text-overflow", "overflow"]) expect(rule.decls[property], rule.selector + " { " + property + " }").toBeUndefined();
  });

  // The widths are the media queries' (3.1): the foundation's layout rules are
  // gone with its frame, and no rule selects on the layout the script
  // computed, by a class or by the root's attribute.
  it("noRuleSelectsOnTheLayout", () => {
    expect(rules(base).filter((rule) => /layout|\.frame(?![\w-])/.test(rule.selector)).map((rule) => rule.selector)).toEqual([]);
  });

  // The root's grid has a place for the navigation and for each pane, and
  // for nothing else: a child with no place would be put in a row of its own
  // under the navigation, at the foot of the fixed root, where no inset
  // reaches. The one other child with a place is the pairing screen, which
  // takes the whole grid and is its own scroller. So a failed pairing's line
  // on a paired page is a pinned part of a pane, which keeps its height over
  // the pane's scroller.
  it("noChildOfTheRootIsLeftToARowOfItsOwn", () => {
    expect(rules(base).map((rule) => rule.selector).filter((selector) => selector.startsWith(".app > "))).toEqual([]);
    expectDecls(base, ".pair", { "grid-column": "1 / -1", "grid-row": "1 / -1" });
    expectDecls(base, ".col > .failed", {
      "flex": "none", "margin": "0", "padding-block": "var(--s-2)",
      "padding-inline": "max(var(--s-5), env(safe-area-inset-left)) max(var(--s-5), env(safe-area-inset-right))",
    });
  });

  // The list's pane (the coordinator's ruling Q25; 4.9, 4.11; and J95): what
  // passes takes no room from the list. The notice line and, under 700, the
  // undo strip stood between the list's bar and its scroller, and took their
  // room only while they had something to say, so that each step of either
  // moved every row under a finger; Q25 laid them over the scroller, the
  // notice at its top and the strip at its foot. Since J95 neither is laid
  // over anything a control can stand in: under 700 the pane's last row is
  // the foot band, one height always, where the two come and go, and the
  // scroller ends above it; from 700 the band is the detail's, and the list's
  // scroller is its pane's last part. A failed pairing's line, which stays
  // and carries a link, is laid over the scroller's top still.
  it("theListsPaneKeepsTheFootBandUnderItsScrollerAndLaysNoLineThatPassesOverIt", () => {
    const TWO = "(min-width: 43.75em)";
    expectDecls(base, ".col--list", { "display": "grid", "grid-template-columns": "minmax(0, 1fr)", "grid-template-rows": "auto auto minmax(0, 1fr) auto" });
    expectDecls(base, ".col--list > .bar", { "grid-row": "1" });
    // The freshness line and the update's control share the one cell, as the scroller and a failed pairing's line do theirs: the
    // control is at the cell's end, in the place the line's margin keeps free (2026-12-03), and each names the cell, since a part
    // that named its row alone would be given a column of its own beside one that names the cell.
    for (const part of [".freshness", ".freshness-update"]) expectDecls(base, ".col--list > " + part, { "grid-area": "2 / 1" });
    // The scroller and a failed pairing's line share the one cell: the line takes no row of its own, whose height would be the list's loss. The foot
    // band has the row under them (J95), one height always.
    for (const part of [".scroll", ".failed"]) expectDecls(base, ".col--list > " + part, { "grid-area": "3 / 1" });
    expectDecls(base, ".col--list > .foot-band", { "grid-row": "4" });
    // A failed pairing's line is laid over the scroller's top (Q28).
    expectDecls(base, ".col--list > .failed", { "align-self": "start", "z-index": "var(--z-bar)", "background-color": "var(--bg)", "border-bottom": "1px solid var(--line)" });
    expectDecls(base, ".col--list > .failed", { "background-color": "var(--bg)" }, TWO);
    // Neither the notice nor the strip is the list's own child any more: no rule lays either over the list.
    const all = rules(base);
    expect(all.filter((one) => /\.col--list > \.(?:notice|strip)(?![\w-])/.test(one.selector)).map((one) => one.selector)).toEqual([]);
    // Under 700 the scroller ends above the band and keeps no room at its foot; beside a detail it is the pane's last part, and keeps the bottom inset.
    expect([decl(base, ".col--list > .scroll", "padding-bottom"), decl(base, ".col--list > .scroll", "scroll-padding-bottom")]).toEqual([null, null]);
    expect(decl(base, ".col--list > .scroll", "scroll-padding-top")).toBe("calc(2 * var(--s-3) + var(--lh-tight) * var(--fs-meta) + 1px)");
    expectDecls(base, ".col--list > .scroll--last", { "padding-bottom": "var(--inset-b)", "scroll-padding-bottom": "var(--inset-b)" }, TWO);
    expect(all.filter((one) => one.selector === ".col--list > .scroll--last" && one.media === null)).toEqual([]);
    // The room a row is brought clear of is the room the scroller keeps: the keys count a row as seen only above the scroller's padding
    // (clearOfItsFoot), and a row that J brought into view flush with the foot, on a device with a bottom inset, would never count as seen.
    expect(decl(base, ".col--list > .scroll--last", "scroll-padding-bottom", TWO)).toBe(decl(base, ".col--list > .scroll--last", "padding-bottom", TWO));
    // No rule of the list's pane gives a failed pairing's line a height, a margin or a place of its own outside the scroller's cell, by which it would take room again.
    for (const rule of all.filter((one) => /\.col--list > \.failed(?![\w-])/.test(one.selector)))
      for (const property of Object.keys(rule.decls)) expect(/^(?:position|height|min-height|margin|flex|grid-row|inset|top|bottom)/.test(property), rule.selector + " { " + property + " }").toBe(false);
    // What changes at 700 stands after the rule it changes, whose weight it has.
    const at = (selector: string, media: string | null = null): number => all.findIndex((rule) => rule.selector === selector && rule.media === media);
    expect(at(".col--list > .failed", TWO)).toBeGreaterThan(at(".col--list > .failed"));
    // An empty strip is in the page still, for a reader's software to be told of its first line: it has no box to speak of, and takes no pointer, and no rule takes it out of the page.
    expectDecls(base, ".strip:empty", { "border": "0", "padding": "0", "pointer-events": "none" });
    expect([decl(base, ".strip:empty", "display"), decl(base, ".strip:empty", "visibility")]).toEqual([null, null]);
    // And so is an empty notice (Q28).
    expectDecls(base, ".notice:empty", { "border": "0", "padding": "0", "pointer-events": "none" });
    expect([decl(base, ".notice:empty", "display"), decl(base, ".notice:empty", "visibility")]).toEqual([null, null]);
  });

  // Sheets (4.6), the notice line (4.9), the undo strip (4.11), the pinned
  // answer panel with its reserved slot (4.12) and the quick replies' strip
  // (8). A sheet is a native dialog: fixed to the foot of what the keyboard
  // leaves and at most 85% of it, a centred dialog from 700, the scrim its own
  // backdrop. A notice, a strip, a proposal slot and a replies strip take no
  // room while they are empty; the strip by having no box, since it stays in
  // the page (theListsPaneKeepsTheFootBandUnderItsScrollerAndLaysNoLineThatPassesOverIt). A tone is
  // a colour beside its words.
  it("sheetsNoticesTheStripThePanelAndTheReplies", () => {
    const WIDE = "(min-width: 43.75em)";
    expectDecls(base, ".sheet", {
      "position": "fixed", "margin": "0", "inset-inline": "0", "top": "calc(var(--vvt, 0px) + var(--vvh, 100dvh))", "bottom": "auto", "translate": "0 -100%",
      "width": "100%", "max-width": "none", "max-height": "calc(var(--vvh, 100dvh) * 0.85)", "overflow-y": "auto", "overscroll-behavior": "contain",
      "background-color": "var(--raised)", "color": "var(--text)", "border": "1px solid var(--line-strong)", "border-radius": "var(--r-4) var(--r-4) 0 0",
      "box-shadow": "var(--shadow-sheet)", "padding": "var(--s-5) var(--s-6) calc(var(--s-5) + env(safe-area-inset-bottom))", "z-index": "var(--z-sheet)",
    });
    expectDecls(base, ':root[data-keyboard="open"] .sheet', { "padding-bottom": "var(--s-5)" });
    expectDecls(base, ".sheet", {
      "inset-inline": "auto", "left": "50%", "top": "12%", "translate": "-50% 0", "width": "min(35rem, 92vw)", "max-height": "76%",
      "border-radius": "var(--r-3)", "box-shadow": "var(--shadow-pop)", "padding-bottom": "var(--s-5)",
    }, WIDE);
    expectDecls(base, ".sheet::backdrop", { "background-color": "var(--scrim)" });
    expectDecls(base, ".sheet-head", { "display": "flex", "align-items": "center", "justify-content": "space-between" });
    expectDecls(base, ".sheet-title", { "font-size": "var(--fs-title)", "font-weight": "600", "color": "var(--text-strong)" });
    expectDecls(base, ".sheet-actions", { "display": "flex", "flex-direction": "column", "gap": "var(--s-3)" });
    expectDecls(base, ".sheet-actions", { "flex-direction": "row", "justify-content": "flex-end" }, WIDE);

    expectDecls(base, ".notice", {
      "flex": "none", "font-size": "var(--fs-meta)", "padding": "var(--s-3) var(--s-6)", "max-height": "calc(4 * var(--lh-ui) * 1em)", "overflow-y": "auto",
      "overscroll-behavior": "contain", "color": "var(--text)",
    });
    expectDecls(base, '.notice[data-tone="success"]', { "color": "var(--ok)" });
    expectDecls(base, '.notice[data-tone="warning"]', { "color": "var(--attention)" });

    expectDecls(base, ".strip", {
      "flex": "none", "border-inline-start": "3px solid var(--line-strong)", "border-radius": "var(--r-1)", "background-color": "var(--raised)",
      "padding": "var(--s-3) var(--s-5)",
    });
    expectDecls(base, '.strip[data-tone="success"]', { "border-inline-start-color": "var(--ok)" });
    expectDecls(base, '.strip[data-tone="warning"]', { "border-inline-start-color": "var(--attention)" });
    // A line that followed the strip's Undo stands where it stood beside it (John's word of 2026-12-02): the strip keeps its box at its tallest, the
    // band's own height, its rows packed at the box's start, and the Undo's place stands in it, a control's least height and no width, the gap before
    // it taken back, so that the line is centred as it was beside the button.
    expectDecls(base, '.strip[data-kept="true"]', { "min-height": "var(--band-h)", "align-content": "start" });
    expect(decl(base, '.strip[data-kept="true"]', "min-height")).toBe(decl(base, ".foot-band", "height"));
    expectDecls(base, ".strip-undo-place", { "flex": "none", "width": "0", "min-height": "var(--control-min)", "margin-inline-start": "calc(-1 * var(--s-4))" });
    expect([decl(base, ".strip-undo-place", "min-height"), decl(base, ".strip", "gap")]).toEqual([decl(base, ".btn", "min-height"), "var(--s-3) var(--s-4)"]);
    expectDecls(base, ".strip-line", {
      "font-size": "var(--fs-ui)", "display": "-webkit-box", "-webkit-line-clamp": "2", "-webkit-box-orient": "vertical", "overflow": "hidden",
    });
    // The bar of the hold is drawn by the page, in both engines and both
    // themes alike: the element gives up the engine's own look and is the
    // track, in the line colour; the engine's bar inside it adds nothing to
    // that; and the value is the accent. An engine's own accent is not asked for.
    expectDecls(base, ".strip progress", { "display": "block", "width": "100%", "height": "0.25rem", "appearance": "none", "border": "0", "background-color": "var(--line)" });
    expectDecls(base, ".strip progress::-webkit-progress-bar", { "background-color": "transparent" });
    expectDecls(base, ".strip progress::-webkit-progress-value", { "background-color": "var(--accent)" });
    expect(decl(base, ".strip progress", "accent-color")).toBeNull();
    // Firefox names the value by a pseudo-element of its own, and draws it in its own blue where the sheet says nothing (the polish wave's audit 2, row 6).
    expectDecls(base, ".strip progress::-moz-progress-bar", { "background-color": "var(--accent)" });
    // Each pseudo-element of an engine stands in a rule of its own: a list with a name an engine does not know would void the whole rule.
    expect(rules(base).filter((rule) => /::-(?:webkit|moz)-progress/.test(rule.selector)).map((rule) => rule.selector)).toEqual([
      ".strip progress::-webkit-progress-bar", ".strip progress::-webkit-progress-value", ".strip progress::-moz-progress-bar"]);

    expectDecls(base, ".panel", {
      "flex": "none", "background-color": "var(--surface)", "border-top": "1px solid var(--line)",
      "padding": "var(--s-5) var(--s-6) calc(var(--s-5) + var(--inset-b))",
    });
    expectDecls(base, ".panel > *", { "max-width": "var(--measure)" });
    expectDecls(base, ".panel-question", {
      "font-size": "var(--fs-title)", "font-weight": "600", "line-height": "var(--lh-tight)", "color": "var(--text-strong)", "max-height": "calc(6 * 1.3em)",
      "overflow-y": "auto", "overscroll-behavior": "contain",
    });
    expectDecls(base, ".panel-command", {
      "font-family": "var(--font-mono)", "font-size": "var(--fs-meta)", "white-space": "pre-wrap", "overflow-wrap": "anywhere",
      "border-inline-start": "3px solid var(--danger)", "padding": "var(--s-3) var(--s-5)",
    });
    expectDecls(base, ".panel-default", { "font-size": "var(--fs-meta)", "color": "var(--text-muted)" });
    expectDecls(base, '.panel-default[data-tone="attention"]', { "color": "var(--attention)" });
    expectDecls(base, ".panel-proposal", { "border-inline-start": "3px solid var(--line-strong)", "padding": "var(--s-3) var(--s-5)" });
    expectDecls(base, ".panel-proposal:empty", { "display": "none" });
    expectDecls(base, ".panel-proposal-text", { "max-height": "calc(4 * var(--lh-read) * 1em)", "overflow-y": "auto", "overscroll-behavior": "contain" });
    // A row of the options is as tall as what it holds at the width it has now: WebKit keeps an `auto` row's first height when the window's width changes.
    // The options are ruled lines (the Agenda look's stage 5): one under another whatever their number and at every size of type, a rule over the
    // first and one under each, and no gap between them.
    expectDecls(base, ".panel-options", { "display": "grid", "gap": "0", "grid-template-columns": "minmax(0, 1fr)", "grid-auto-rows": "min-content",
      "border-top": "1px solid var(--line)" });
    expectDecls(base, '.panel-options[data-style="sideBySide"]', { "grid-template-columns": "minmax(0, 1fr)" });
    expectDecls(base, '.app[data-type="large"] .panel-options[data-style="sideBySide"]', { "grid-template-columns": "minmax(0, 1fr)" });
    expectDecls(base, ".panel-options .btn", { "justify-content": "flex-start", "text-align": "start" });
    // An option's line has no boundary and no fill; its rule is drawn inside its foot and takes no room. The recommended one keeps the accent's
    // fill and a risky item's the danger's outline, each a box apart from the next. These rules have one class's weight, by `:where`, so that
    // every state of a button, which has two, stands over them: under a pointer, pressed, armed and disabled an option is drawn as a button is.
    expectDecls(base, ":where(.panel-options) .btn", { "padding": "var(--s-3)", "border-color": "transparent", "border-radius": "0", "background-color": "transparent",
      "box-shadow": "inset 0 -1px 0 var(--line)" });
    // The recommended option is not drawn as chosen: no fill of its own, the page's ink, and its rule as every option's; it is told by its key's box
    // and its star (item.css). The accent's whole fill is for an answer he has made, and a soft fill with no edge is no boundary of a control (the
    // gallery's measure in the browser: 1.18:1). Under a pointer and pressed down it is drawn as any option, over the buttons' own rules of those
    // states, which would set the accent's fill under ink. The sheet of every option has the same rules.
    expectDecls(base, ":where(.panel-options) .btn--primary", { "background-color": "transparent", "color": "var(--text-strong)" });
    expectDecls(base, ":where(.item-sheet-options) .btn--primary", { "background-color": "transparent", "color": "var(--text-strong)" });
    expect(decl(base, ":where(.panel-options) .btn--primary", "box-shadow")).toBeNull();
    expectDecls(base, ".panel-options .btn--primary:hover", { "background-color": "var(--accent-soft)" }, "(hover: hover)");
    expectDecls(base, ".panel-options .btn--primary:active:where(:not(:disabled))", { "background-color": "var(--accent-soft)", "box-shadow": "inset 0 0 0 2px var(--line-strong)" },
      "(hover: hover)");
    expectDecls(base, ":where(.panel-options) .btn--danger", { "border-color": "var(--danger)", "border-radius": "var(--r-1)",
      "background-color": "color-mix(in srgb, var(--danger) 12%, var(--raised))", "box-shadow": "none" });
    expectDecls(base, ".panel-options > .btn--danger ~ .btn--danger", { "margin-top": "var(--s-3)" });
    expectDecls(base, ".panel-options:has(> .btn--danger)", { "border-top-color": "transparent" });
    expectDecls(base, ".panel-options > .btn:has(+ .option-reason)", { "box-shadow": "none" });
    expectDecls(base, ".panel-options > .option-reason", { "padding": "0 var(--s-3) var(--s-3)", "border-bottom": "1px solid var(--line)" });
    const lines = rules(base).map((one) => one.selector);
    for (const own of [".btn", ".btn--primary", ".btn--danger"]) expect(lines.indexOf(":where(.panel-options) " + own), own).toBeGreaterThan(lines.lastIndexOf(own));
    expect(lines.indexOf(":where(.panel-options) .btn--primary")).toBeGreaterThan(lines.indexOf(":where(.panel-options) .btn"));
    expect(lines.indexOf(":where(.panel-options) .btn--danger")).toBeGreaterThan(lines.indexOf(":where(.panel-options) .btn"));
    expectDecls(base, ".option-reason", { "font-size": "var(--fs-meta)", "color": "var(--text-muted)" });

    // The strip's chips keep their own heights: a short reply's chip is not drawn as tall as the one beside it whose reply wraps.
    expectDecls(chat, ".replies", {
      "flex": "none", "display": "flex", "align-items": "center", "gap": "var(--s-3)", "overflow-x": "auto", "overscroll-behavior": "contain",
      "padding": "var(--s-3) var(--s-6)",
    });
    expectDecls(chat, ".replies:empty", { "display": "none" });
    expectDecls(chat, '.app[data-type="large"] .replies', { "flex-wrap": "wrap", "overflow-x": "visible" });
    // A chip of the replies' strip shows its reply whole (8): it grows with its text, which wraps inside it.
    expectDecls(chat, ".replies .chip", { "height": "auto", "white-space": "normal", "max-width": "80%" });

    const all = rules(base);
    const at = (selector: string, media: string | null = null): number => all.findIndex((rule) => rule.selector === selector && rule.media === media);
    // A sheet is the dialog's own box: no rule gives it a display, which would draw a dialog that is not open.
    for (const rule of [...all, ...rules(chat)].filter((one) => /\.sheet(?![\w-])/.test(one.selector)))
      expect(rule.decls["display"], rule.selector + " { display }").toBeUndefined();
    // What changes at 700 stands after the rule it changes, whose weight it has.
    for (const selector of [".sheet", ".sheet-actions"]) expect(at(selector, WIDE), selector).toBeGreaterThan(at(selector));
    // The large type's one column stands after the two it undoes; and a tone's rule after the rule whose colour it changes.
    expect(at('.app[data-type="large"] .panel-options[data-style="sideBySide"]')).toBeGreaterThan(at('.panel-options[data-style="sideBySide"]'));
    for (const [toned, plainRule] of [['.notice[data-tone="success"]', ".notice"], ['.notice[data-tone="warning"]', ".notice"], ['.strip[data-tone="success"]', ".strip"],
      ['.strip[data-tone="warning"]', ".strip"], ['.panel-default[data-tone="attention"]', ".panel-default"]] as const)
      expect(at(toned), toned).toBeGreaterThan(at(plainRule));
    // The four lines of a notice are its text's: its box is measured without its padding.
    expect(decl(base, ".notice", "box-sizing")).toBe("content-box");
    // The proposal's bar is the strong line's and never the accent's (4.12): no rule of the slot names the accent.
    for (const rule of all.filter((one) => one.selector.includes(".panel-proposal")))
      for (const value of Object.values(rule.decls)) expect(value, rule.selector).not.toContain("--accent");
    // Whatever scrolls in the chat's sheet keeps its scroll to itself, as in the base.
    for (const rule of rules(chat).filter((one) => ["auto", "scroll"].includes(one.decls["overflow-x"] ?? one.decls["overflow-y"] ?? one.decls.overflow ?? "")))
      expect(decl(chat, rule.selector, "overscroll-behavior"), rule.selector).toBe("contain");
    // The chat's sheet, the stream's, the item's, the Fleet's, the History's, Health's, Settings' and the two sheets' of the keys stand on the tokens and the base: each is imported after them, and before the app.
    const imports = [...readText("src/main.tsx").matchAll(/^import\s[^;]*?"([^"]+)";$/gm)].map((match) => match[1]);
    // The faces' sheet stands with the tokens: it gives no element anything, and where it stands among the sheets changes nothing (the Agenda look's plan, stage 1).
    expect(imports.filter((path) => path?.endsWith(".css"))).toEqual(["./styles/tokens.css", "./styles/fonts.css", "./styles/base.css", "./styles/chat.css", "./styles/stream.css", "./styles/item.css",
      "./styles/side.css", "./styles/history.css", "./styles/health.css", "./styles/settings.css", "./styles/keys.css"]);
  });

  // The chat's screen (the pre-flight's D5): its list holds controls that
  // start a write, Undo and Send again under a message of John's, and a list
  // away from its end keeps its place by its top. So nothing that stands
  // above the list may change the list's box while it comes, steps or goes:
  // the screen is a grid whose rows are named by what stands in them, and the
  // lines that pass stand in the foot band, its last row, one height always
  // (J95). And the line under the composer has the room of one line always,
  // so that neither the composer nor Send moves when it comes or goes. Under
  // 700 the frame pins the freshness line and a failed pairing's line here
  // too (W7's Task 17): the line's room has a row, of the room's own height,
  // and the part that holds the other stands in the list's row, at its top,
  // with no height
  // (aDetailsOnePaneKeepsTheFreshnessLinesRoomAndLaysAFailedPairingsLineOverItsScroller).
  it("nothingAboveTheChatsListTakesRoomFromItAndTheLineUnderTheComposerKeepsItsRoom", () => {
    expectDecls(chat, ".chat", { "flex": "1", "min-height": "0", "display": "grid", "grid-template-columns": "minmax(0, 1fr)",
      "grid-template-rows": "auto auto minmax(4.5rem, 1fr) minmax(0, auto) auto" });
    for (const [part, row] of [[".bar", "1"], [".freshness-room", "2"], [".chat-bottom", "4"], [".foot-band", "5"]] as const)
      expectDecls(chat, ".chat > " + part, { "grid-row": row });
    // The list and what is laid over it share the one cell, each by its row and its column: a part that named the row alone would be placed in a column of its own beside the other.
    for (const part of [".chat-list", ".laid-over"]) expectDecls(chat, ".chat > " + part, { "grid-area": "3 / 1" });
    expect([decl(chat, ".chat > .chat-list", "grid-row"), decl(chat, ".chat > .laid-over", "grid-row")]).toEqual([null, null]);
    expectDecls(chat, ".chat > .laid-over", { "align-self": "start" });
    // The lines that pass stand in the foot band, the screen's last row (J95): no rule of the chat's places a strip, and none gives the band a
    // height, a margin or a place by which it would take room that can change.
    const own = rules(chat);
    expect(own.filter((one) => /\.strip(?![\w-])/.test(one.selector)).map((one) => one.selector)).toEqual([]);
    for (const rule of own.filter((one) => /\.foot-band(?![\w-])/.test(one.selector)))
      for (const property of Object.keys(rule.decls)) expect(/^(?:position|height|min-height|margin|flex|inset|top|bottom)/.test(property), rule.selector + " { " + property + " }").toBe(false);
    // The list is the pane's scroller, which keeps its scroll to itself (base.css), and the browser's own anchoring is off: the place kept is the screen's own.
    expectDecls(chat, ".chat > .chat-list", { "overflow-anchor": "none" });
    expectDecls(base, ".scroll", { "flex": "1", "min-height": "0", "overflow-y": "auto", "overscroll-behavior": "contain" });
    // The screen's rows, and what stands above the list, are the same at every width: no rule of them stands under a condition.
    expect(own.filter((one) => one.media !== null && (one.selector === ".chat" || /^\.chat > \.(?:bar|freshness-room|laid-over|foot-band)(?![\w-])/.test(one.selector)))).toEqual([]);
    // The line under the composer: one line's room at the least, and a longer line whole, cut nowhere: hera's reason for a send it
    // refused was cut at the column's end on a phone (John's item of 2026-11-30). The reason that stands is whole too, in the
    // colour of what needs him.
    expectDecls(chat, ".chat-line", { "flex": "none", "min-height": "calc(var(--lh-ui) * 1em)", "line-height": "var(--lh-ui)", "overflow-wrap": "anywhere" });
    for (const cut of ["height", "white-space", "overflow", "text-overflow"]) expect(decl(chat, ".chat-line", cut), cut).toBeNull();
    expectDecls(chat, ".chat-standing", { "flex": "none", "line-height": "var(--lh-ui)", "color": "var(--attention)", "overflow-wrap": "anywhere" });
    for (const cut of ["height", "max-height", "white-space", "overflow", "text-overflow"]) expect(decl(chat, ".chat-standing", cut), cut).toBeNull();
  });

  // The chat's bar's menu (the parity pass's Task 24): it hangs from the
  // bar's end, as an item's does from its bar. The bar takes the menu's layer
  // for as long as its menu is open, by the state it says, and at no other
  // time, so that the menu stands over whatever is under the bar.
  it("theChatsMenuHangsFromItsBarAndStandsOverWhatIsUnderItWhileItIsOpen", () => {
    expectDecls(chat, ".chat > .bar", { "grid-row": "1", "position": "relative" });
    expect(decl(chat, ".chat > .bar", "z-index")).toBeNull();
    expectDecls(chat, '.chat > .bar[data-menu="true"]', { "z-index": "var(--z-menu)" });
    expectDecls(chat, ".chat > .bar > .menu", { "position": "absolute", "top": "100%", "inset-inline-end": "var(--s-5)", "max-width": "calc(100% - var(--s-5) - var(--s-5))" });
    expect(Number(decl(readText("src/styles/tokens.css"), ":root", "--z-menu")) > Number(decl(readText("src/styles/tokens.css"), ":root", "--z-bar"))).toBe(true);
    // The item's own menu hangs the same way.
    expectDecls(readText("src/styles/item.css"), ".item > .bar > .menu", { "position": "absolute", "top": "100%", "inset-inline-end": "var(--s-5)",
      "max-width": "calc(100% - var(--s-5) - var(--s-5))" });
  });

  // A side screen of the fleet's, a session's detail, a steward's or a topic
  // (the fleet plan's ruling E15; the chat's D5): its panels and a steward's
  // Digest start writes, so nothing that stands above its scroller may
  // change the scroller's box while it comes, steps or goes. The screen is a
  // grid whose rows are named by what stands in them, as the chat's is, and
  // the lines that pass stand in the foot band, its last row, one height
  // always, at both widths (J95). Its foot is the look's panel, over the
  // band. A panel in a card stands in the page's flow, and gives up the inset
  // it adds as a screen's last part. Under 700 the freshness line's room has
  // a row, and the part that holds a failed pairing's line stands in the
  // scroller's row, at its top, with no height (W7's Task 17).
  it("aSideScreenKeepsTheFootBandAsItsLastRowAndItsPanelsStandInThePagesFlow", () => {
    const side = readText("src/styles/side.css");
    // The room of a session's last line is two lines of the row's type, at which the line is cut, with the line or without it: a row is never taller
    // or shorter for its line, and none under it moves when the line comes or changes (John's word of 2026-12-02).
    expectDecls(side, ".fleet-last-room", { "display": "block", "min-height": "calc(2 * var(--lh-ui) * var(--fs-ui))" });
    expect([decl(base, ".row-line", "-webkit-line-clamp"), decl(base, ".row-line", "font-size"), decl(base, "body", "line-height")]).toEqual(["2", "var(--fs-ui)", "var(--lh-ui)"]);
    expectDecls(side, ".side", { "flex": "1", "min-height": "0", "display": "grid", "grid-template-columns": "minmax(0, 1fr)",
      "grid-template-rows": "auto auto minmax(0, 1fr) auto auto" });
    // A side screen that has just come takes no press for its settle time (DetailParts.tsx, `arriving`): the pointer passes through its own three
    // parts, the bar, the scroller and the foot, to the screen, which is ground that waits. What the frame pins there, the freshness line's room,
    // the part laid over the scroller and the foot band with the strip's Undo, is named by no such rule and takes a press as ever.
    const coming = rules(side).filter((rule) => rule.selector.includes("data-waits"));
    expect(coming.map((rule) => [rule.selector, rule.media, rule.decls])).toEqual([
      ['.side[data-waits="true"] > .bar', null, { "pointer-events": "none" }], ['.side[data-waits="true"] > .side-scroll', null, { "pointer-events": "none" }],
      ['.side[data-waits="true"] > .panel', null, { "pointer-events": "none" }]]);
    for (const [part, row] of [[".bar", "1"], [".freshness-room", "2"], [".panel", "4"], [".foot-band", "5"]] as const)
      expectDecls(side, ".side > " + part, { "grid-row": row });
    // The scroller, the pane's wrap in its place, and what is laid over either share the one cell, each by its row and its column.
    for (const part of [".side-scroll", ".pane-wrap", ".laid-over"]) expectDecls(side, ".side > " + part, { "grid-area": "3 / 1" });
    expect([".side-scroll", ".pane-wrap", ".laid-over"].map((part) => decl(side, ".side > " + part, "grid-row"))).toEqual([null, null, null]);
    expectDecls(side, ".side > .laid-over", { "align-self": "start" });
    // The lines that pass stand in the foot band (J95): no rule of the screen's places a strip, and none gives the band a height, a margin or a
    // place by which it would take room that can change.
    const own = rules(side);
    expect(own.filter((one) => /\.strip(?![\w-])/.test(one.selector)).map((one) => one.selector)).toEqual([]);
    for (const rule of own.filter((one) => /\.foot-band(?![\w-])/.test(one.selector)))
      for (const property of Object.keys(rule.decls)) expect(/^(?:position|height|min-height|margin|flex|inset|top|bottom)/.test(property), rule.selector + " { " + property + " }").toBe(false);
    // The rows are the same at every width: no rule of the Fleet's sheet stands under a condition.
    expect(own.filter((one) => one.media !== null)).toEqual([]);
    // The scroller gives itself no padding at its foot: where it is the screen's last part the bottom inset is the base's to add.
    const scroller = own.filter((one) => one.selector === ".side > .side-scroll").flatMap((one) => Object.keys(one.decls));
    expect(scroller.filter((property) => /^padding(?:$|-bottom|-block$|-block-end)/.test(property))).toEqual([]);
    expectDecls(base, ".scroll--last", { "padding-bottom": "var(--inset-b)" });
    // The foot is the look's panel, which adds the inset; a panel in a card adds none, and reaches the card's edges.
    expect(decl(base, ".panel", "padding")).toBe("var(--s-5) var(--s-6) calc(var(--s-5) + var(--inset-b))");
    expectDecls(side, ".side .card > .panel", { "margin": "var(--s-4) 0 calc(-1 * var(--s-5))", "padding-inline": "0", "padding-block-end": "var(--s-5)" });
    expectDecls(base, ".card", { "padding": "var(--s-5) 0" });
    expectDecls(side, ".side .card", { "overflow": "hidden" });
    // What the screen's own classes hold is layout alone: none of them names a colour, a size of type, a frame or a corner.
    for (const rule of own.filter((one) => /\.side(?![\w])/.test(one.selector) || /\.side-/.test(one.selector)))
      for (const property of Object.keys(rule.decls))
        expect(/^(?:color|background|border|font|box-shadow|outline)/.test(property), rule.selector + " { " + property + " }").toBe(false);
  });

  // A detail's one pane under 700 (W7's Task 17; the rulings Q25 and Q28,
  // which did the same for the list's pane): the frame pins the freshness
  // line and a failed pairing's line there, over a screen whose controls
  // write, and each took a row in flow, so that a failed pairing's line and
  // a freshness line whose words wrapped each moved those controls under the
  // finger. The freshness line stands in a room now, one height always, its
  // one line's: a line that wraps is taller than the room and lies over what
  // is under it, on the pane's own ground, over what scrolls. And a failed
  // pairing's line stands in one part that has no height, the last of what
  // is pinned, so that it is laid over the top of the pane's scroller, on the
  // pane's ground with a rule under it, as over the list. The notice stood
  // there with it until J95, and stands in the foot band. The two parts are
  // the base's, and work in a pane that is a column and in a screen that is
  // a grid, which says their rows itself.
  // The update's control (the design, 9.3; John's ruling of 2026-12-03:
  // nothing under his pointer changes without his own act). `Update ready`
  // is a button at the end of the freshness line, and its place is free
  // always: the line, the control that opens Health, ends before it by the
  // button's width and the pane's inset, ready or not, in the list's pane
  // and in the line's room, by a margin, which no press reaches. So the
  // button comes where no control stood, and moves nothing: it is one width
  // whatever the face, no taller than the line (a button's least height is
  // the line's own), in the line's own row of the list's grid.
  it("theUpdatesControlHasAPlaceThatIsFreeAlwaysAtTheEndOfTheLine", () => {
    const SLOT = "calc(6.5rem + max(var(--s-5), env(safe-area-inset-right)))";
    for (const line of [".col--list > .freshness", ".freshness-room > .freshness"]) expectDecls(base, line, { "margin-inline-end": SLOT });
    expectDecls(base, ".freshness-update", { "width": "6.5rem", "padding": "0 var(--s-2)", "font-size": "var(--fs-meta)", "white-space": "nowrap" });
    expectDecls(base, ".col--list > .freshness-update", { "grid-area": "2 / 1", "justify-self": "end", "align-self": "center",
      "margin-inline-end": "max(var(--s-5), env(safe-area-inset-right))" });
    // The line's own room is not padding of the line, which a press would reach.
    for (const rule of rules(base).filter((one) => /\.freshness(?![\w-])/.test(one.selector) && !one.selector.includes("--bar")))
      expect(rule.decls["padding-inline-end"], rule.selector).toBeUndefined();
    expect(decl(base, ".btn", "min-height")).toBe(decl(base, ".freshness", "min-height"));
    // The button is drawn only while an update is ready, beside the line and never in it, and is one real button.
    const line = readText("src/ui/FreshnessLine.tsx");
    expect(line).toContain('<button type="button" class="btn freshness-update" data-testid="freshness-update"');
    expect(line).toContain("{updateIsReady(signalOf(app.update.state).value) && <UpdateReady busy={signalOf(app.update.busy).value} onReload={reload} />}");
  });

  it("aDetailsOnePaneKeepsTheFreshnessLinesRoomAndLaysAFailedPairingsLineOverItsScroller", () => {
    const all = rules(base);
    const naming = (name: string): unknown[] => all.filter((one) => new RegExp("\\." + name + "(?![\\w-])").test(one.selector)).map((one) => [one.selector, one.media, one.decls]);
    // The room: the line's one line, which is a control's least height; over what scrolls and under a bar and its menu.
    // And it is what the update's control is placed in, at its end, where the line keeps a place free for it always (2026-12-03).
    const SLOT = "calc(6.5rem + max(var(--s-5), env(safe-area-inset-right)))";
    expect(naming("freshness-room")).toEqual([
      [".freshness-room", null, { "position": "relative", "flex": "none", "height": "var(--control-min)", "z-index": "var(--z-sticky)" }],
      [".freshness-room > .freshness", null, { "background-color": "var(--ground)", "margin-inline-end": SLOT }],
      [".freshness-room > .freshness-update", null, { "position": "absolute", "inset-block-start": "0", "inset-inline-end": "max(var(--s-5), env(safe-area-inset-right))" }],
    ]);
    expect(decl(base, ".freshness", "min-height")).toBe(decl(base, ".freshness-room", "height"));
    const layers = readText("src/styles/tokens.css");
    expect(["--z-sticky", "--z-bar", "--z-notice"].map((layer) => Number(decl(layers, ":root", layer)))).toEqual([10, 20, 60]);
    expect(decl(base, ".bar", "z-index")).toBe("var(--z-bar)");
    // What is laid over the scroller: one part of no height, over everything of the pane, whose one line, a failed pairing's, stands on the pane's
    // ground with a rule under it. The notice stood there too until J95, and stands in the foot band.
    const ground = { "background-color": "var(--ground)", "border-bottom": "1px solid var(--line)" };
    expect(naming("laid-over")).toEqual([
      [".laid-over", null, { "flex": "none", "height": "0", "z-index": "var(--z-notice)" }],
      [".laid-over > .failed", null, ground],
      [".laid-over > .failed", null, { "margin": "0", "padding-block": "var(--s-2)", "padding-inline": "max(var(--s-5), env(safe-area-inset-left)) max(var(--s-5), env(safe-area-inset-right))" }],
    ]);
    // A failed pairing's line has there the measures it has as a pane's own part.
    for (const property of ["margin", "padding-block", "padding-inline"]) expect(decl(base, ".laid-over > .failed", property), property).toBe(decl(base, ".col > .failed", property));
    // An empty notice has no box in the band either: its rule stands after the one that gives a notice its padding.
    const at = (selector: string): number => all.findIndex((rule) => rule.selector === selector && rule.media === null);
    expect(at(".notice:empty")).toBeGreaterThan(at(".notice"));
    // Neither part is positioned, and no sheet of a screen gives either a height, a margin or a look of its own: a screen that is a grid says the row of each, and that the second keeps to its row's top.
    const sheets = listFiles("src/styles").filter((file) => file.endsWith(".css") && file !== "base.css");
    const others = sheets.flatMap((file) => rules(readText("src/styles/" + file)).filter((one) => /\.(?:freshness-room|laid-over)(?![\w-])/.test(one.selector))
      .map((one) => [file, one.selector, one.media, one.decls]));
    expect(others).toEqual([
      ["chat.css", ".chat > .freshness-room", null, { "grid-row": "2" }],
      ["chat.css", ".chat > .laid-over", null, { "grid-area": "3 / 1", "align-self": "start" }],
      ["item.css", '.item[data-context-behind="true"] > .freshness-room', null, { "grid-row": "2" }],
      ["item.css", '.item[data-context-behind="true"] > .laid-over', null, { "grid-area": "3 / 1", "align-self": "start" }],
      ["side.css", ".side > .freshness-room", null, { "grid-row": "2" }],
      ["side.css", ".side > .laid-over", null, { "grid-area": "3 / 1", "align-self": "start" }],
    ]);
    // In each of the three the part's cell is its scroller's own, by row and by column: the chat's list, the item's panel with the context
    // behind, a side screen's scroller. Parts that named the row alone would be placed side by side, the scroller in a column of its own
    // that takes the pane's width from every other part.
    expect([decl(chat, ".chat > .chat-list", "grid-area"), decl(readText("src/styles/item.css"), '.item[data-context-behind="true"] > .panel', "grid-area"),
      decl(readText("src/styles/side.css"), ".side > .side-scroll", "grid-area")]).toEqual(["3 / 1", "3 / 1", "3 / 1"]);
    for (const [file, screen] of [["chat.css", ".chat"], ["item.css", '.item[data-context-behind="true"]'], ["side.css", ".side"]] as const)
      expect(decl(readText("src/styles/" + file), screen, "grid-template-columns"), file).toBe("minmax(0, 1fr)");
    // No sheet lays the notice, a failed pairing's line or the freshness line out as a screen's own child any more: only the list's pane and the base's own classes name them.
    const stale = sheets.flatMap((file) => rules(readText("src/styles/" + file)).filter((one) => /> \.(?:notice|failed|freshness)(?![\w-])/.test(one.selector)).map((one) => file + " " + one.selector));
    expect(stale).toEqual([]);
  });

  // The foot band (J95, the owner's ruling of 2026-12-01; before it W5's fix
  // wave, X13, which kept a room for the strip at the top of the frame's own
  // detail pane, and the rooms a side screen, a chat, the item's screen and
  // the list's scroller each kept for it): every line that comes for a
  // moment and goes again, the notice and the undo strip, stands in one band
  // at the foot of the pane that has it, a room of one height always, with a
  // line or without. Nothing above it moves when a line comes, steps or goes,
  // and no line is laid over a place where a control can stand.
  it("theFootBandIsOneRoomOfOneHeightOnEveryScreen", () => {
    // The room is one token, `--band-h`, since the Agenda look's stage 2: the strip at its tallest, its padding thrice (3 * 0.375rem), a control of 2.75rem and
    // the hold's bar (0.25rem), 4.125rem, which no density changes.
    expect([decl(readText("src/styles/tokens.css"), ":root", "--band-h"), 3 * 0.375 + 2.75 + 0.25]).toEqual(["4.125rem", 4.125]);
    // J95: the band's rules are these and no more, declaration for declaration, gathered from every sheet under src/styles and not from the base
    // alone (the residual round's E6): a sheet that loads after the base, as a screen's own does, would change the room's height by a rule of its
    // own. A screen's sheet says where the band stands in it, its last row or its last place, and nothing else of it.
    const sheets = listFiles("src/styles").filter((file) => file.endsWith(".css"));
    expect(sheets).toEqual(expect.arrayContaining(["base.css", "chat.css", "health.css", "item.css", "settings.css", "side.css"]));
    const naming = sheets.flatMap((file) => rules(readText("src/styles/" + file)).filter((one) => /\.foot-band(?![\w-])/.test(one.selector))
      .map((one) => [file, one.selector, one.media, one.decls]));
    expect(naming).toEqual([
      ["base.css", ".col--list > .foot-band", null, { "grid-row": "4" }],
      ["base.css", ".foot-band", null, { "flex": "none", "box-sizing": "content-box", "display": "grid", "grid-template": "minmax(0, 1fr) / minmax(0, 1fr)",
        "height": "var(--band-h)", "padding-bottom": "var(--inset-band)", "border-top": "1px solid var(--line)", "background-color": "var(--ground)", "overflow": "hidden" }],
      ["base.css", ".foot-band > .strip", null, { "grid-area": "1 / 1", "min-width": "0" }],
      ["base.css", ".foot-band > .notice", null, { "grid-area": "1 / 1", "min-width": "0" }],
      ["base.css", ".foot-band > .strip", null, { "align-self": "start" }],
      ["base.css", ".foot-band > .notice", null, { "align-self": "start", "box-sizing": "border-box", "max-height": "100%", "z-index": "1", "background-color": "var(--ground)" }],
      // Each line's rule for its pressed state says again what its first rule says, and draws nothing: with it a finger's touch on the line is
      // the line's own in Chromium, which gave the touch to the last row's control, a pixel over the band (e2e/stream.spec.ts,
      // aPressAsTheHoldEndsReachesNoRow and aPressOnTheNoticeReachesNoRow, in the project chromium-phone).
      ["base.css", ".foot-band > .strip:active", null, { "min-width": "0" }],
      ["base.css", ".foot-band > .notice:active", null, { "min-width": "0" }],
      ["chat.css", ".chat > .foot-band", null, { "grid-row": "5" }],
      ["item.css", ".item > .foot-band", null, { "order": "1" }],
      ["item.css", '.item[data-context-behind="true"] > .foot-band', null, { "grid-row": "4" }],
      ["side.css", ".side > .foot-band", null, { "grid-row": "5" }],
    ]);
    // J104: an item's screen keeps no room at the band's end, where Next stood from the ruling on the pass of 2026-12-01 until the owner's word
    // of 2026-12-02: the band is the strip's and the notice's, whole, as on every other screen.
    const item = readText("src/styles/item.css");
    expect(rules(item).filter((one) => /\.item-next(?![\w-])/.test(one.selector))).toEqual([]);
    expect(decl(item, ".item", "position")).toBe("relative");
    // The height is the strip at its tallest: its padding twice, a control's least height, the space under it, and the bar of the hold. It is the
    // measure the item's own fit counts (core/item/layout.ts).
    expect([decl(base, ".strip", "padding"), decl(base, ".strip", "gap"), decl(base, ".btn", "min-height"), decl(base, ".strip progress", "height")])
      .toEqual(["var(--s-3) var(--s-5)", "var(--s-3) var(--s-4)", "var(--control-min)", "0.25rem"]);
    expect(decl(readText("src/styles/item.css"), '.item:not([data-context-behind="true"]) > .panel', "max-height")).toBe("calc(100% - var(--bar-min) - var(--control-min) - var(--band-h))");
    // The band is each grid's last row, a track of its own height, under the screen's own foot: the chat's bottom, a side screen's panel, the item's panel.
    expect(decl(chat, ".chat", "grid-template-rows")).toBe("auto auto minmax(4.5rem, 1fr) minmax(0, auto) auto");
    expect(decl(readText("src/styles/side.css"), ".side", "grid-template-rows")).toBe("auto auto minmax(0, 1fr) auto auto");
    expect(decl(readText("src/styles/item.css"), '.item[data-context-behind="true"]', "grid-template-rows")).toBe("auto auto minmax(0, 1fr) auto");
    // Its inset is its own: nothing under 700, where the navigation takes the bottom inset, and the inset from there, where the detail it ends
    // adds none of its own.
    expect([decl(base, ".app", "--inset-band"), decl(base, ".app", "--inset-band", "(min-width: 43.75em)"), decl(base, ".col--detail", "--inset-b", "(min-width: 43.75em)")])
      .toEqual(["0px", "env(safe-area-inset-bottom)", "0px"]);
    // No room is kept for the strip anywhere else, and nothing lays a strip or a notice over a scroller: the old rooms' classes and rules are gone.
    const stale = sheets.flatMap((file) => rules(readText("src/styles/" + file))
      .filter((one) => /\.strip-room(?![\w-])|(?:\.col--list|\.chat|\.side|\.item(?:\[[^\]]*\])?|\.laid-over) > \.(?:strip|notice)(?![\w-])/.test(one.selector)).map((one) => file + " " + one.selector));
    expect(stale).toEqual([]);
    // An empty strip in the band has no box, as everywhere: the band stands empty and takes no pointer of a control's.
    expectDecls(base, ".strip:empty", { "border": "0", "padding": "0", "pointer-events": "none" });
  });

  // The navigation hidden (J102): from 700 the root that says so is the list
  // and the detail, the list at its own token's width and the detail the
  // rest, with no column for the navigation; neither the navigation nor the
  // pane under it is drawn; and with the inspector, its column stands at the
  // detail's end as ever. Nothing under 700 reads the attribute, so the bar
  // at a phone's foot stands whatever the device keeps; and the rules change
  // the grid and what is drawn, and nothing else.
  it("theNavigationHiddenGivesItsColumnToTheListAndTheDetailFrom700", () => {
    const TWO = "(min-width: 43.75em)", THREE = "(min-width: 68.75em)";
    const hidden = rules(base).filter((rule) => rule.selector.includes("data-nav"));
    expect(hidden.map((rule) => [rule.selector, rule.media, rule.decls])).toEqual([
      ['.app[data-nav="hidden"]', TWO, { "grid-template": '"list detail" minmax(0, 1fr) / var(--w-list) minmax(0, 1fr)' }],
      ['.app[data-nav="hidden"] > .nav', TWO, { "display": "none" }],
      ['.app[data-nav="hidden"] > .col--side', TWO, { "display": "none" }],
      ['.app[data-nav="hidden"][data-inspector="true"]', THREE, { "grid-template": '"list detail inspector" minmax(0, 1fr) / var(--w-list) minmax(0, 1fr) var(--w-inspector)' }],
      // And one pane over both columns with the navigation hidden (onePaneOverBothColumnsStacksTheListAndTheDetailFrom700, below): its two rows, with no column for the navigation.
      ['.app[data-full="list"][data-nav="hidden"]', TWO, { "grid-template": '"list list" minmax(0, 1fr) "detail detail" auto / var(--w-list) minmax(0, 1fr)' }],
      ['.app[data-full="detail"][data-nav="hidden"]', TWO, { "grid-template": '"list list" auto "detail detail" minmax(0, 1fr) / var(--w-list) minmax(0, 1fr)' }],
    ]);
    // The list is as wide as it is with the navigation shown: the same token in both grids.
    expect(decl(base, ".app", "grid-template", TWO)).toContain("var(--w-list) minmax(0, 1fr)");
    // The rules stand after the grid's own of 700 and of 1,100, whose selectors weigh less or the same.
    const order = rules(base).map((rule) => rule.selector + "@" + String(rule.media));
    expect(order.indexOf('.app[data-nav="hidden"]@' + TWO)).toBeGreaterThan(order.indexOf('.app[data-inspector="true"]@' + THREE));
    expect(order.indexOf('.app[data-nav="hidden"] > .nav@' + TWO)).toBeGreaterThan(order.indexOf(':root[data-keyboard="open"] .nav@' + TWO));
  });

  // An item's page in one column (J116, John's ruling of 2026-12-02: "On an
  // item page the tab bar is not drawn (Back returns to the list, where it
  // is) and the freshness state moves into the top bar as a dot and a
  // word"). Under a root that says an item's page is in front the
  // navigation is not drawn; the foot band, the page's last part then, takes
  // the bottom inset the navigation took, and none under an open keyboard,
  // as the navigation's going leaves it on every other page; and the band's
  // own rule is what it was, its height with it (J95). The root says so in
  // one column alone (look.test.ts), so no rule here stands under a
  // condition. The line in the bar is the line's own element with one class
  // more: its dot over its word, a control's least size each way and no
  // wider whatever it says, so that the bar's other parts keep their places
  // when the line changes; and the bar's actions stand a step closer there,
  // which is the room the item's place in the stream needs beside them at a
  // phone's width (e2e/pushed.spec.ts measures it).
  it("anItemsPageInOneColumnHasNoNavigationUnderItAndItsBarHoldsTheLinesDotAndWord", () => {
    const all = rules(base);
    expect(all.filter((rule) => rule.selector.includes("data-pushed")).map((rule) => [rule.selector, rule.media, rule.decls])).toEqual([
      ['.app[data-pushed="true"] > .nav', null, { "display": "none" }],
      ['.app[data-pushed="true"]', null, { "--inset-band": "env(safe-area-inset-bottom)" }],
      [':root[data-keyboard="open"] .app[data-pushed="true"]', null, { "--inset-band": "0px" }],
      ['.app[data-pushed="true"] .bar-actions', null, { "gap": "var(--s-1)" }],
    ]);
    expectDecls(base, ".foot-band", { "box-sizing": "content-box", "height": "var(--band-h)", "padding-bottom": "var(--inset-band)" });
    expect(decl(base, ".app", "--inset-band")).toBe("0px");
    expect(all.filter((rule) => rule.selector.includes("freshness--bar")).map((rule) => [rule.selector, rule.media, rule.decls])).toEqual([
      [".freshness--bar", null, { "flex-direction": "column", "justify-content": "center", "gap": "var(--s-2)", "width": "2.75rem", "padding": "0", "font-size": "var(--fs-meta)" }],
      [".freshness--bar > .freshness-seg", null, { "max-width": "100%", "white-space": "nowrap", "overflow": "hidden", "text-overflow": "ellipsis" }],
    ]);
    // It is the line's element still: a control's least height, the dot's own rules and the state's colours are the line's, and its own rule stands after the line's, whose weight it has.
    // Its width is its word's room, 2.75rem, under either pointer (the Agenda look: a control's least side is 1.75rem with a fine one, which holds no word).
    expect([decl(base, ".freshness", "min-height"), decl(base, ".freshness", "flex"), decl(base, ".freshness--bar", "width")]).toEqual(["var(--control-min)", "none", "2.75rem"]);
    const order = all.map((rule) => rule.selector);
    expect(order.indexOf(".freshness--bar")).toBeGreaterThan(order.indexOf(".freshness"));
    expect(order.indexOf(".freshness--bar")).toBeGreaterThan(order.indexOf('.freshness[data-state="unpaired"]'));
    // The actions' own gap, which the rule above narrows by a step.
    expect(decl(base, ".bar-actions", "gap")).toBe("var(--s-2)");
  });

  // The inspector's pane (S11; the fleet plan's ruling E31). Its column is
  // one rule of the base's, under the base's own 1,100 condition and on the
  // root's attribute: that rule changes the grid's columns and nothing else,
  // names no width but the tokens', and no other rule of the base selects on
  // the attribute. The pane says its own place in the grid, in the Fleet's
  // sheet, which holds its layout alone: the scroller keeps off the pane's
  // edges and leaves the bottom inset to the base, and the part that holds
  // One pane over the list's column and the detail's both (John's word of
  // 2026-12-06; core/app/layout.ts, `fullPane`): from 700 the root that says
  // so stacks the list and the detail across both columns, the navigation's
  // column as it was. Under a full list, of the detail the foot band alone;
  // over a full detail, the list's bar and the freshness line, in a row as
  // tall as they are, the detail's empty bar not drawn. The widths of the
  // columns are the grid's own in every form, so the navigation stands where
  // it stood; and nothing under 700 reads the attribute.
  it("onePaneOverBothColumnsStacksTheListAndTheDetailFrom700", () => {
    const TWO = "(min-width: 43.75em)", THREE = "(min-width: 68.75em)";
    const full = rules(base).filter((rule) => rule.selector.includes("data-full"));
    expect(full.map((rule) => [rule.selector, rule.media, rule.decls])).toEqual([
      ['.app[data-full="list"]', TWO, { "grid-template": '"nav list list" minmax(0, 1fr) "nav detail detail" auto / var(--w-rail) var(--w-list) minmax(0, 1fr)' }],
      ['.app[data-full="detail"]', TWO, { "grid-template": '"nav list list" auto "nav detail detail" minmax(0, 1fr) / var(--w-rail) var(--w-list) minmax(0, 1fr)' }],
      ['.app[data-full] > .col--list', TWO, { "border-inline-end": "0", "--inset-b": "0px" }],
      ['.app[data-full="list"] > .col--list > .scroll > *', TWO, { "max-inline-size": "var(--w-full)" }],
      ['.app[data-full="list"] > .col--detail', TWO, { "--ground": "var(--bg)" }],
      ['.app[data-full="list"] > .col--detail > .bar', TWO, { "display": "none" }],
      ['.app[data-full="list"] > .col--detail > .scroll', TWO, { "display": "none" }],
      ['.app[data-full="detail"] > .col--detail > .bar:empty', TWO, { "display": "none" }],
      ['.app[data-full="detail"] > .col--list', TWO, { "grid-template-rows": "auto auto 0 auto", "--ground": "var(--surface)", "background-color": "var(--ground)", "z-index": "var(--z-bar)" }],
      ['.app[data-full="detail"] > .col--list > .failed', TWO, { "background-color": "var(--ground)" }],
      ['.app[data-full="list"]', THREE, { "grid-template": '"nav list list" auto "side list list" minmax(0, 1fr) "side detail detail" auto / var(--w-side) var(--w-list) minmax(0, 1fr)' }],
      ['.app[data-full="detail"]', THREE,
        { "grid-template": '"nav list list" minmax(min-content, 0px) "nav detail detail" auto "side detail detail" minmax(0, 1fr) / var(--w-side) var(--w-list) minmax(0, 1fr)' }],
      ['.app[data-full="list"][data-nav="hidden"]', TWO, { "grid-template": '"list list" minmax(0, 1fr) "detail detail" auto / var(--w-list) minmax(0, 1fr)' }],
      ['.app[data-full="detail"][data-nav="hidden"]', TWO, { "grid-template": '"list list" auto "detail detail" minmax(0, 1fr) / var(--w-list) minmax(0, 1fr)' }],
    ]);
    // The columns are the grid's own in each form: what follows the slash is what the root has from 700, from 1,100, and with the navigation hidden.
    const columns = (template: string | null): string => String(template).split(" / ")[1] ?? "";
    for (const which of ["list", "detail"]) {
      expect(columns(decl(base, '.app[data-full="' + which + '"]', "grid-template", TWO)), which).toBe(columns(decl(base, ".app", "grid-template", TWO)));
      expect(columns(decl(base, '.app[data-full="' + which + '"]', "grid-template", THREE)), which).toBe(columns(decl(base, ".app", "grid-template", THREE)));
      expect(columns(decl(base, '.app[data-full="' + which + '"][data-nav="hidden"]', "grid-template", TWO)), which).toBe(columns(decl(base, '.app[data-nav="hidden"]', "grid-template", TWO)));
    }
    // The rules stand after the grid's own of 700 and of 1,100, and those of the hidden navigation after its own, whose selectors weigh less.
    const order = rules(base).map((rule) => rule.selector + "@" + String(rule.media));
    expect(order.indexOf('.app[data-full="list"]@' + TWO)).toBeGreaterThan(order.indexOf('.app[data-inspector="true"]@' + THREE));
    expect(order.indexOf('.app[data-full="list"][data-nav="hidden"]@' + TWO)).toBeGreaterThan(order.indexOf('.app[data-nav="hidden"]@' + TWO));
    // The root says it by the one rule of core, of the route the frame draws and of whether a screen stands over the Fleet's list.
    expect(readText("src/ui/App.tsx")).toContain('data-full={(framed ? fullPane(layout.value, route.value.name, typeof side === "function") : null) ?? undefined}');
    // The measure a full list's rows keep to is a token.
    expect(decl(readText("src/styles/tokens.css"), ":root", "--w-full")).toBe("72rem");
  });

  // a session's pane, the inspector's last, is a column the look's wrap
  // fills, and adds it.
  it("theInspectorIsAFourthColumnOfTheRootsGridAndItsSheetHoldsLayoutAlone", () => {
    const THREE = "(min-width: 68.75em)";
    // One rule more since J102, for the root that draws no navigation at its side: the same column, in the grid that has none for the navigation (below).
    const column = rules(base).filter((rule) => rule.selector.includes("data-inspector"));
    expect(column.map((rule) => [rule.selector, rule.media, Object.keys(rule.decls)])).toEqual([
      ['.app[data-inspector="true"]', THREE, ["grid-template"]], ['.app[data-nav="hidden"][data-inspector="true"]', THREE, ["grid-template"]]]);
    const template = column[0]!.decls["grid-template"]!;
    // The same two rows and the same three columns as the root has from 1,100, and one column more, at the inspector's token.
    expect(template).toBe(decl(base, ".app", "grid-template", THREE)!.replace(/ detail"/g, ' detail inspector"') + " var(--w-inspector)");
    expect(template.match(/\d[\d.]*(?:rem|px|em|vw|%)/g)).toBeNull();
    expect(decl(readText("src/styles/tokens.css"), ":root", "--w-inspector")).toBe("22rem");
    expect(rules(base).filter((rule) => /\.inspector/.test(rule.selector))).toEqual([]);
    const side = readText("src/styles/side.css");
    expectDecls(side, ".inspector", { "grid-area": "inspector" });
    expectDecls(side, ".inspector > .scroll", { "padding-inline": "var(--s-5)", "overflow-wrap": "anywhere" });
    expectDecls(side, ".inspector > .scroll > *", { "margin-block-start": "var(--s-5)" });
    expectDecls(side, ".inspector > .scroll > :last-child", { "margin-block-end": "var(--s-5)" });
    expectDecls(side, ".inspector-pane", { "flex": "1", "min-height": "0", "display": "flex", "flex-direction": "column", "padding-bottom": "var(--inset-b)" });
    // The wrap it holds is the look's own, a column's flexible child, as in a pane's screen.
    expectDecls(base, ".pane-wrap", { "position": "relative", "flex": "1", "min-height": "0", "display": "flex", "flex-direction": "column" });
    const own = rules(side).filter((rule) => /\.inspector(?![\w])/.test(rule.selector));
    expect(own.map((rule) => rule.selector)).toEqual([".inspector", ".inspector > .scroll", ".inspector > .scroll > *", ".inspector > .scroll > :last-child", ".inspector-pane"]);
    // Layout alone, at every width: no colour, size of type, frame or corner, no width of its own, and no condition.
    for (const rule of own) {
      expect(rule.media, rule.selector).toBeNull();
      for (const property of Object.keys(rule.decls))
        expect(/^(?:color|background|border|font|box-shadow|outline|width|min-width|max-width|flex-basis)/.test(property), rule.selector + " { " + property + " }").toBe(false);
    }
    // The scroller gives itself no padding at its foot: the bottom inset is the base's to add where it is the pane's last part.
    const scroller = own.filter((rule) => rule.selector === ".inspector > .scroll").flatMap((rule) => Object.keys(rule.decls));
    expect(scroller.filter((property) => /^padding(?:$|-bottom|-block$|-block-end)/.test(property))).toEqual([]);
    // The pane is the app's own child, drawn after the detail, under the classes the sheets place.
    const pane = readText("src/ui/side/Inspector.tsx");
    expect(pane).toContain('<aside class="col inspector" data-testid="inspector" aria-label={name} data-session={props.sessionId ?? undefined}>');
    expect(pane).toContain('{props.pane !== null && <div class="inspector-pane" data-testid="inspector-pane">{props.pane}</div>}');
  });

  // P3 of W4's fix wave: whether the inspector is offered is counted in core
  // (INSPECTOR_FROM_EM of core/side/inspector.ts), from the width of the window
  // and the widths of the columns beside the detail. Those widths are the
  // sheet's: the numbers core counts with are tokens.css's own declarations,
  // and the columns of the root's grid with the inspector are those tokens
  // and no other width, so that a token changed here and not there, or a
  // column given a width of its own, goes red. The floor is the plan's, and
  // no token: no width of the task's own enters the grid (the ruling E31).
  it("theInspectorsOfferCountsTheSheetsOwnWidths", () => {
    const tokens = readText("src/styles/tokens.css"), R = INSPECTOR_ROOM;
    expect(decl(tokens, ":root", "--w-side")).toBe(String(R.sideRem) + "rem");
    expect(decl(tokens, ":root", "--w-list")).toBe("clamp(" + String(R.listLeastRem) + "rem, " + String(R.listVw) + "vw, " + String(R.listMostRem) + "rem)");
    expect(decl(tokens, ":root", "--w-inspector")).toBe(String(R.inspectorRem) + "rem");
    expect(R.detailFloorRem).toBe(28);
    // The four columns the count is of, in the grid's own words: the sidebar, the list, the detail with what is left, the inspector.
    const template = decl(base, '.app[data-inspector="true"]', "grid-template", "(min-width: 68.75em)")!;
    expect(template.slice(template.indexOf("/") + 1).trim()).toBe("var(--w-side) var(--w-list) minmax(0, 1fr) var(--w-inspector)");
    // The root's font size is the browser's own, which the layout's widths count as 16 CSS pixels: no sheet sets one on the root.
    const onRoot = [...rules(tokens), ...rules(base)].filter((rule) => isTheRoot(rule.selector) && Object.keys(rule.decls).some((property) => property === "font-size" || property === "font"));
    expect(onRoot.map((rule) => rule.selector)).toEqual([]);
  });

  // The chat's list as its scroll measures it, and the chat at the three
  // widths (section 8; the chat plan's Task 16). The list is the box its
  // entries are measured in: a row's place is its element's offset in the
  // list's content, which holds only while the list is positioned. At every
  // width the chat fills its pane and a message is a row as wide as the
  // list, whose text is at most a column of reading wide: that is the
  // base's, and the chat's sheet gives no entry a width. In large type the
  // chat's own chips wrap as John's replies do. The app's root is as tall as
  // what an on-screen keyboard leaves, and the base's panel adds the bottom
  // inset: the chat's sheet says neither again, and nothing of it stands
  // under a condition of width. Nothing of the chat is animated: its sheet
  // names no animation and no transition, and the base's working dot is a
  // still mark.
  it("theChatsListIsTheBoxItsRowsAreMeasuredInAndTheChatIsOneLayoutAtEveryWidth", () => {
    expectDecls(chat, ".chat > .chat-list", { "position": "relative", "overflow-anchor": "none" });
    expectDecls(base, ".msg-text", { "max-width": "var(--measure)" });
    expect(decl(readText("src/styles/tokens.css"), ":root", "--measure")).toBe("36rem");
    const own = rules(chat);
    expect(own.filter((one) => /\.chat-list|\.msg(?![\w-])/.test(one.selector) && Object.keys(one.decls).some((property) => /^(?:width|max-width|min-width)$/.test(property)))).toEqual([]);
    expectDecls(chat, '.app[data-type="large"] .chat-bottom > .chips', { "flex-wrap": "wrap", "overflow-x": "visible" });
    expectDecls(base, ".app", { "height": "var(--vvh, 100dvh)" });
    expect(own.filter((one) => one.media !== null)).toEqual([]);
    expect(own.filter((one) => Object.keys(one.decls).some((property) => /^(?:animation|transition|scroll-behavior)/.test(property)))).toEqual([]);
    expect(own.filter((one) => Object.values(one.decls).some((value) => value.includes("--vvh") || value.includes("dvh")))).toEqual([]);
  });

  // The chat's pinned bottom (3.2; section 8; the chat plan's Task 15): the
  // screen's last row, under the list. Its parts stand one under another:
  // the questions pinned over the composer, in a region of their own; the
  // chat's own chips, laid as John's own replies' strip is; then that strip;
  // then the look's panel, which adds the bottom inset itself, with the
  // composer, the line and what stands under them. The composer grows by its
  // rows alone, and Send stands on its last line. What stands under the
  // composer takes no room while there is nothing of it. The sheet gives the
  // bottom no colour and no size of type: those are the base's classes',
  // which the components name.
  //
  // The bound (the fix wave's W12; S7.2: the pinned bottom holds the
  // composer, and the messages keep their room). The list's row keeps a
  // least height and the bottom's row takes what it needs up to what is
  // left; the bottom may shrink; and of its parts only the region of the
  // pinned questions gives way, scrolling in itself, its scroll kept to
  // itself and the browser's anchoring off. The chips, the replies' strip
  // and the panel with the composer never shrink, so the composer, Send and
  // the way out stay in the pane however many questions are pinned.
  it("theChatsBottomIsTheScreensLastRowButTheFootBandAndItsPartsStandOneUnderAnother", () => {
    expectDecls(chat, ".chat > .chat-bottom", { "grid-row": "4", "min-width": "0", "min-height": "0", "display": "flex", "flex-direction": "column" });
    // It is the grid's last row but the foot band's (J95): five tracks, the bar's, the freshness line's room's, the list's, its own and the band's.
    expect(decl(chat, ".chat", "grid-template-rows")).toBe("auto auto minmax(4.5rem, 1fr) minmax(0, auto) auto");
    // The region of the pinned questions: these five declarations, under its own selector and under no condition, and no other.
    const pins = rules(chat).filter((one) => /\.chat-pins(?![\w-])/.test(one.selector));
    expect(pins.map((one) => [one.selector, one.media, one.decls])).toEqual([[".chat-pins", null,
      { "flex": "0 1 auto", "min-height": "0", "overflow-y": "auto", "overscroll-behavior": "contain", "overflow-anchor": "none" }]]);
    // Every other part of the bottom keeps its height: the chips, the replies' strip, a pinned panel, and the look's panel.
    for (const part of [".chat-bottom > .chips", ".replies", ".pinned"]) expect(decl(chat, part, "flex"), part).toBe("none");
    expect(decl(base, ".panel", "flex")).toBe("none");
    expectDecls(chat, ".chat-bottom > .chips", { "flex": "none", "padding": "var(--s-3) var(--s-6)" });
    expect(decl(chat, ".replies", "padding")).toBe(decl(chat, ".chat-bottom > .chips", "padding"));
    // The composer and Send are the one row of a grid, the field in its first cell and Send in its second, each on the row's last line (CC-218): the field
    // that keeps the composer's cell during its measure (ui/chat/Composer.tsx, composerFit.ts) stands in the composer's own cell, as wide as the composer,
    // is not drawn and takes no pointer. The first column is `1fr` and not `minmax(0, 1fr)`: its least is then what the fields need, so Send shrinks in a
    // row narrower than itself, as it did in the flex row, and does not lie over the composer (audit-59, F2).
    expectDecls(chat, ".chat-compose", { "display": "grid", "grid-template-columns": "1fr auto", "align-items": "end", "gap": "var(--s-3)" });
    expectDecls(chat, ".chat-compose > .field", { "grid-area": "1 / 1", "min-width": "0", "resize": "none" });
    expectDecls(chat, ".chat-compose > .btn", { "grid-area": "1 / 2" });
    expectDecls(chat, ".chat-compose > .chat-fit", { "visibility": "hidden", "pointer-events": "none" });
    // That field is given no place, no size and no look of its own: the composer's rules are its rules, so it is as tall as the composer at the same rows.
    expect(rules(chat).filter((one) => one.selector.includes("chat-fit")).map((one) => [one.selector, one.media, Object.keys(one.decls)]))
      .toEqual([[".chat-compose > .chat-fit", null, ["visibility", "pointer-events"]]]);
    expect(FIT_CLASS).toBe("chat-fit");
    expectDecls(chat, ".chat-acts", { "display": "flex", "flex-wrap": "wrap", "gap": "var(--s-3)" });
    expectDecls(chat, ".chat-acts:empty", { "display": "none" });
    // The panel the composer stands in is the base's, which adds the inset once; no rule of the chat's adds it again, or gives the field a height.
    expect(decl(base, ".panel", "padding")).toBe("var(--s-5) var(--s-6) calc(var(--s-5) + var(--inset-b))");
    const own = rules(chat);
    expect(own.filter((one) => Object.values(one.decls).some((value) => value.includes("--inset-b") || value.includes("safe-area-inset")))).toEqual([]);
    // No rule of the bottom's gives a height, a colour or a size of type, but the one `min-height: 0` by which the bottom's own box may shrink.
    for (const rule of own.filter((one) => /\.chat-compose|\.chat-bottom|\.chat-acts/.test(one.selector)))
      for (const [property, value] of Object.entries(rule.decls)) {
        const allowed = rule.selector === ".chat > .chat-bottom" && property === "min-height" && value === "0";
        expect(!allowed && /^(?:height|min-height|max-height|color|background|border|font)/.test(property), rule.selector + " { " + property + " }").toBe(false);
      }
    expect(own.filter((one) => /\.chat-compose|\.chat-bottom|\.chat-acts/.test(one.selector) && one.decls["min-height"] !== undefined).map((one) => one.selector))
      .toEqual([".chat > .chat-bottom"]);
    // The components name the base's classes for the look: the field, the chips, the panel, and the field's status line for the line under the composer.
    const bottom = readText("src/ui/chat/ChatBottom.tsx");
    for (const named of ['<section class="panel">', 'class="field-status chat-line"', 'class="quote" data-tone="attention"']) expect(bottom, named).toContain(named);
    expect(readText("src/ui/chat/Composer.tsx")).toContain('<textarea class="field" data-testid="composer"');
    expect(readText("src/ui/chat/Chips.tsx").match(/class="btn chip"/g)).toHaveLength(2);
  });

  // The countdown bar is motion (4.11): for a reader who asked for less it is
  // not drawn. It is never the only sign of the hold: the Undo button stands beside it.
  it("theCountdownBarIsNotDrawnUnderReducedMotion", () => {
    expectDecls(base, ".strip progress", { "display": "none" }, REDUCED);
    // The block that says so is the one at the sheet's end, after the rule that draws the bar.
    const all = rules(base);
    const drawn = all.findIndex((rule) => rule.selector === ".strip progress" && rule.media === null);
    const hidden = all.findIndex((rule) => rule.selector === ".strip progress" && rule.media === REDUCED);
    expect(drawn).toBeGreaterThan(-1);
    expect(hidden).toBeGreaterThan(drawn);
    expect(motionFaults(base)).toEqual([]);
    // The bar moves by its value, which script sets as a property: no rule animates or moves it.
    for (const rule of [...all, ...rules(chat)].filter((one) => /(?<![\w.#-])progress(?![\w-])/.test(one.selector)))
      for (const property of Object.keys(rule.decls)) expect(/^(?:animation|transition)/.test(property), rule.selector + " { " + property + " }").toBe(false);
  });

  // A command, or a protected action, is whole on the panel (4.12): both its
  // ends are on screen, and no rule that reaches it cuts it or hides what
  // does not fit. It wraps, and the panel grows with it.
  it("aCommandIsNeverClipped", () => {
    const reaching = [...rules(base), ...rules(chat)].filter((rule) => rule.selector.includes(".panel-command"));
    expect(reaching.map((rule) => rule.selector)).toContain(".panel-command");
    for (const rule of reaching)
      for (const property of ["overflow", "overflow-x", "overflow-y", "max-height", "height", "text-overflow", "-webkit-line-clamp", "line-clamp"])
        expect(rule.decls[property], rule.selector + " { " + property + " }").toBeUndefined();
    // It keeps its own line breaks and breaks a long word where it must.
    expectDecls(base, ".panel-command", { "white-space": "pre-wrap", "overflow-wrap": "anywhere" });
    // The panel that holds it sets no height on what it holds, and hides nothing of it.
    for (const holder of [".panel", ".panel > *"])
      for (const property of ["overflow", "overflow-x", "overflow-y", "max-height", "height"]) expect(decl(base, holder, property), holder + " { " + property + " }").toBeNull();
  });

  // Rows and run headings (4.3), tables (4.8), chat messages (4.13), the pane
  // as a log with its pill (4.14), a key (7) and the empty line (4.15). A row
  // is one thing in a list, with its states in attributes; a table is a real
  // table from 700 and stacked rows under it; a session's message is a row
  // with no frame and John's a tinted block; the pane is a box that scrolls
  // in itself, and its pill floats beside it, never inside it.
  it("rowsTablesMessagesAndThePane", () => {
    const WIDE = "(min-width: 43.75em)", HOVER = "(hover: hover)";
    expectDecls(base, ".row", {
      "position": "relative", "min-height": "var(--row-min)", "padding": "var(--row-pad-block) var(--row-pad-inline)", "border-bottom": "1px solid var(--line)", "touch-action": "pan-y",
    });
    // The bar of a blocking row is drawn inside its edge and takes no room (J91): a row whose run changes where it stands keeps its box.
    expectDecls(base, '.row[data-run="blocking"]', { "box-shadow": "inset 3px 0 0 var(--attention)" });
    expect(decl(base, '.row[data-run="blocking"]', "border-inline-start")).toBeNull();
    // The selected row (Agenda): its own ground, which in light is the surface, the ground of the detail that shows it, and in dark the accent's
    // soft fill, since the surface there is one small step from the page (stage 5); and the accent's bar at its start. A row pressed down is drawn
    // the same (the press rules, above), so that a press and the selection it makes are one picture.
    expectDecls(base, '.row[data-selected="true"]', { "background-color": "var(--row-selected)", "box-shadow": "inset 3px 0 0 var(--accent)" });
    expectDecls(base, '.row[data-dimmed="true"] *', { "color": "var(--text-muted)" });
    // No row is drawn closed (J100): a row John has dealt with is gone, and the sheet has no rule for one that stays greyed.
    expect(rules(base).filter((one) => one.selector.includes("aria-disabled") || one.selector.includes("row-closed")).map((one) => one.selector)).toEqual([]);
    expectDecls(base, '.row[data-arrived="true"]', { "outline": "2px solid var(--accent)", "outline-offset": "-2px" });
    expectDecls(base, '.row[data-swiping="true"]', { "translate": "var(--swipe, 0px) 0" });
    expectDecls(base, ".row-name", {
      "font-size": "var(--fs-ui)", "font-weight": "600", "color": "var(--text-strong)", "white-space": "nowrap", "overflow": "hidden", "text-overflow": "ellipsis",
    });
    expectDecls(base, ".row-host", { "color": "var(--text-muted)" });
    expectDecls(base, ".row-age", { "font-size": "var(--fs-meta)", "color": "var(--text-muted)", "font-variant-numeric": "tabular-nums", "text-align": "end" });
    expectDecls(base, ".row-line", {
      "font-size": "var(--fs-ui)", "color": "var(--text)", "display": "-webkit-box", "-webkit-line-clamp": "2", "-webkit-box-orient": "vertical", "overflow": "hidden",
    });
    expectDecls(base, ".row-mark", { "font-size": "var(--fs-meta)", "color": "var(--text-muted)" });
    // A row's parts stand inside the row's control, a button, whose weight is
    // 600 and which the row variant leaves as it is. The name alone keeps
    // that weight (4.3); the host, the age, the line and the marks each say
    // their own, so that the name is told from the line by its weight.
    expect(decl(base, ".btn", "font-weight")).toBe("600");
    expect(decl(base, ".btn--row", "font-weight")).toBeNull();
    for (const quiet of [".row-host", ".row-age", ".row-line", ".row-mark"]) expectDecls(base, quiet, { "font-weight": "400" });
    expectDecls(base, '.row-mark[data-tone="attention"]', { "color": "var(--attention)" });
    expectDecls(base, '.row-mark[data-tone="danger"]', { "color": "var(--danger)" });
    expectDecls(base, ".row-dot", { "width": "0.5rem", "height": "0.5rem", "border-radius": "var(--r-pill)", "background-color": "var(--accent)" });
    // A row's own buttons take no pointer while they are not shown: a tap on
    // the end of a row, where they stand unseen, is the row's.
    expectDecls(base, ".row-actions", { "position": "absolute", "inset-inline-end": "var(--row-pad-inline)", "top": "var(--row-pad-block)", "opacity": "0", "pointer-events": "none" });
    expectDecls(base, ".row:focus-within .row-actions", { "opacity": "1", "pointer-events": "auto" });
    expectDecls(base, ".run-head", {
      "position": "sticky", "top": "0", "z-index": "var(--z-sticky)", "background-color": "var(--ground)", "padding": "var(--s-3) var(--s-5)",
    });
    expectDecls(base, ".run-head-count", { "font-variant-numeric": "tabular-nums" });
    expectDecls(base, '.run-head[data-run="blocking"] .run-head-count', { "color": "var(--attention)" });

    expectDecls(base, ".table", { "display": "block", "width": "100%", "border-collapse": "collapse" });
    expectDecls(base, ".table", { "display": "table" }, WIDE);
    expectDecls(base, ".table td", { "display": "block", "font-size": "var(--fs-ui)" });
    expectDecls(base, ".table td", { "display": "table-cell", "height": "var(--control-min)", "border-bottom": "1px solid var(--line)" }, WIDE);
    expectDecls(base, ".table th", {
      "position": "sticky", "top": "0", "z-index": "var(--z-sticky)", "background-color": "var(--ground)", "text-align": "start", "font-size": "var(--fs-meta)",
      "font-weight": "600", "color": "var(--text-muted)",
    });
    for (const sorted of ['.table th[aria-sort="ascending"]', '.table th[aria-sort="descending"]']) expectDecls(base, sorted, { "color": "var(--text-strong)" });
    expectDecls(base, '.table th[aria-sort="ascending"] .icon [data-part="down"]', { "display": "none" });
    expectDecls(base, '.table th[aria-sort="descending"] .icon [data-part="up"]', { "display": "none" });
    expectDecls(base, '.table th[aria-sort="none"] .icon', { "opacity": "0" });
    expectDecls(base, '.table tr[data-selected="true"]', { "background-color": "var(--row-selected)", "box-shadow": "inset 3px 0 0 var(--accent)" });
    expectDecls(base, '.table tr[data-grey="true"] td', { "color": "var(--text-muted)" });

    expectDecls(base, ".msg + .msg", { "margin-block-start": "var(--s-7)" });
    expectDecls(base, ".msg-name", { "font-size": "var(--fs-ui)", "font-weight": "600", "color": "var(--text-strong)" });
    expectDecls(base, ".msg-time", { "font-size": "var(--fs-meta)", "color": "var(--text-muted)", "font-variant-numeric": "tabular-nums" });
    expectDecls(base, ".msg-text", { "font-size": "var(--fs-read)", "line-height": "var(--lh-read)", "max-width": "var(--measure)", "overflow-wrap": "anywhere" });
    expectDecls(base, ".msg-ask", { "font-weight": "600" });
    expectDecls(base, ".msg pre", {
      "background-color": "var(--pane-bg)", "color": "var(--pane-fg)", "font-family": "var(--font-mono)", "font-size": "var(--fs-meta)", "overflow-x": "auto",
    });
    expectDecls(base, '.msg[data-from="john"] .msg-text', {
      "width": "fit-content", "max-width": "80%", "margin-inline-start": "auto", "background-color": "var(--accent-soft)",
      "border-radius": "var(--r-3) var(--r-3) var(--r-1) var(--r-3)", "padding": "var(--s-4) var(--s-5)", "white-space": "pre-wrap",
    });
    expectDecls(base, ".msg-delivery", { "font-size": "var(--fs-meta)", "text-align": "end", "color": "var(--text-muted)" });
    expectDecls(base, '.msg-delivery[data-tone="attention"]', { "color": "var(--attention)" });
    expectDecls(base, '.msg-delivery[data-tone="danger"]', { "color": "var(--danger)" });
    expectDecls(base, ".msg-divider", { "display": "flex", "align-items": "center", "gap": "var(--s-4)", "font-size": "var(--fs-meta)", "color": "var(--text-muted)" });
    expectDecls(base, ".msg-live", { "font-size": "var(--fs-meta)", "color": "var(--working)" });
    // The working dot is a still mark (audit 1, row 7): it pulsed for as long as a session worked, which no press of John's began.
    expectDecls(base, ".working-dot", { "width": "0.5rem", "height": "0.5rem", "border-radius": "var(--r-pill)", "background-color": "var(--working)" });
    expect(Object.keys(rules(base).find((rule) => rule.selector === ".working-dot")?.decls ?? {}).filter((property) => /^(?:animation|transition|opacity)/.test(property))).toEqual([]);

    expectDecls(base, ".pane-wrap", { "position": "relative", "flex": "1", "min-height": "0", "display": "flex", "flex-direction": "column" });
    expectDecls(base, ".pane", {
      "flex": "1", "min-height": "0", "overflow": "auto", "overscroll-behavior": "contain", "overflow-anchor": "none", "background-color": "var(--pane-bg)",
      "color": "var(--pane-fg)", "border": "1px solid var(--line-strong)", "border-radius": "var(--r-2)", "padding": "var(--s-4) var(--s-5)",
    });
    expectDecls(base, ".pane pre", {
      "margin": "0", "font-family": "var(--font-mono)", "font-size": "var(--fs-meta)", "line-height": "var(--lh-ui)", "white-space": "pre", "tab-size": "8", "user-select": "text",
    });
    expectDecls(base, ".pane ::selection", { "background-color": "var(--pane-sel)" });
    expectDecls(base, ".pane-as-of", { "font-size": "var(--fs-meta)", "font-variant-numeric": "tabular-nums" });
    expectDecls(base, ".pill", {
      "position": "absolute", "inset-inline-end": "var(--s-5)", "bottom": "var(--s-5)", "z-index": "var(--z-pill)", "background-color": "var(--accent)",
      "color": "var(--on-accent)", "border-color": "transparent", "border-radius": "var(--r-pill)", "box-shadow": "var(--shadow-pop)",
    });
    expectDecls(base, "kbd", { "font-family": "var(--font-mono)", "font-size": "var(--fs-meta)", "border": "1px solid var(--line-strong)", "border-radius": "var(--r-1)", "padding": "0 var(--s-3)" });
    expectDecls(base, ".empty", { "color": "var(--text-muted)", "font-size": "var(--fs-ui)", "padding": "var(--s-8) var(--s-6)" });

    const all = rules(base);
    const at = (selector: string, media: string | null = null): number => all.findIndex((rule) => rule.selector === selector && rule.media === media);

    // The row being swiped moves by its own --swipe; for a reader who asked
    // for less motion it does not slide.
    expectDecls(base, '.row[data-swiping="true"]', { "translate": "none" }, REDUCED);
    // Every rule that gives something a transition says in that block what the transition becomes.
    const named = all.filter((rule) => rule.media !== REDUCED && Object.keys(rule.decls).some((property) => property.startsWith("transition")));
    // Since J91 no row leaves while the list is shown, and nothing of the sheet moves by a transition. The rules that name one are a row's own
    // buttons' and its age's, and each names a step of no length that comes half of --t-1 later, or none: the buttons go and the age comes back that
    // long after the row lost the focus and the pointer, at once and whole, so that the frame in which a shut menu has taken both out of the row
    // paints nothing of it (John's word of 2026-12-02: the page flickers as he presses its buttons). A step moves nothing, and is the same for a
    // reader who asked for less motion.
    // One more since the audit of 2026-12-02 (audit 1, row 3), and a step too: the wait before a button whose write is under way is drawn at half
    // strength, of no length and --t-wait later, in that one rule alone (buttonsTagsAndChips).
    const STEP = /^(?:opacity|visibility) 0s linear calc\(var\(--t-1\) \/ 2\)$/;
    const WAIT = ['.btn[data-writing="true"]:disabled', "opacity 0s linear var(--t-wait)"] as const;
    // And one that moves, since the same audit (its row 6): a row that a finger lets go of goes back to its place over --t-2, where it jumped by
    // up to its width in one frame. It is opted into, under no-preference, so that a reader who asked for less motion never has it and the
    // block for such a reader has nothing of it to undo; and the row under the finger has none.
    const MOVING = "(prefers-reduced-motion: no-preference)";
    // And three that fade, by John's ruling J114 of 2026-12-02 ("Sheets and menus fade in instead of flashing on"): a menu, a sheet and a sheet's
    // scrim come over --t-1 from nothing, their opacity alone, opted into as the row's motion is. Nothing slides or grows, and nothing fades out.
    const FADES = [".menu", ".sheet", ".sheet::backdrop"], FADE = "opacity var(--t-1) var(--ease)";
    expect(named.map((rule) => [rule.selector, rule.media, Object.keys(rule.decls).filter((property) => property.startsWith("transition")), rule.decls["transition"]])).toEqual([
      [WAIT[0], null, ["transition"], WAIT[1]],
      ...FADES.map((selector) => [selector, MOVING, ["transition"], FADE]),
      [".row-actions", null, ["transition"], "opacity 0s linear calc(var(--t-1) / 2)"],
      [".row:focus-within .row-actions", null, ["transition"], "none"],
      [".row:focus-within:has(> .row-actions) .row-age", null, ["transition"], "none"],
      [".row:has(> .row-actions) .row-age", null, ["transition"], "visibility 0s linear calc(var(--t-1) / 2)"],
      [".row", MOVING, ["transition"], "translate var(--t-2) var(--ease)"],
      ['.row[data-swiping="true"]', MOVING, ["transition"], "none"],
      [".row:hover .row-actions", HOVER, ["transition"], "none"],
      [".row:hover:has(> .row-actions) .row-age", HOVER, ["transition"], "none"],
    ]);
    const moving = named.filter((rule) => rule.decls["transition"] !== "none" && !STEP.test(rule.decls["transition"] ?? "")
      && !(rule.selector === WAIT[0] && rule.decls["transition"] === WAIT[1]) && !(FADES.includes(rule.selector) && rule.media === MOVING && rule.decls["transition"] === FADE));
    expect(moving.map((rule) => [rule.selector, rule.media])).toEqual([[".row", MOVING]]);
    // A fade is of the opacity, over the cross-fade's time, and of nothing else; and each of the three starts from nothing by a starting style at
    // the sheet's top, which is an element's first drawing's alone: so one that is drawn again while it stands does not fade again, and an engine
    // without it, or a reader who asked for less motion, for whom no rule names the transition, has the thing at once.
    for (const selector of FADES) expect(Object.keys(all.find((rule) => rule.selector === selector && rule.media === MOVING)?.decls ?? {}), selector).toEqual(["transition"]);
    const starting = [...base.replace(/\/\*[\s\S]*?\*\//g, " ").matchAll(/@starting-style\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)].map((match) => rules(match[1] ?? ""));
    expect(starting).toEqual([FADES.map((selector) => ({ selector, media: null, decls: { opacity: "0" } }))]);
    expect(all.filter((rule) => FADES.includes(rule.selector) && "opacity" in rule.decls)).toEqual([]);
    // A rule that moves something either stands under no-preference, or says in the block for less motion what it becomes.
    for (const rule of moving.filter((one) => one.media !== MOVING)) expect(at(rule.selector, REDUCED), rule.selector).toBeGreaterThan(-1);
    // The one that moves moves a row's place alone, and only a row that a finger has let go of: the row under the finger has none, by the rule after it.
    expect(at('.row[data-swiping="true"]', MOVING)).toBeGreaterThan(at(".row", MOVING));
    expect(all.filter((rule) => rule.media === MOVING).map((rule) => rule.selector)).toEqual([...FADES, ".row", '.row[data-swiping="true"]']);
    expect(motionFaults(base)).toEqual([]);
    // Each rule that shows the buttons, and each that hides the age, does so at once: it stands after the rule that names the step.
    expect(at(".row:focus-within .row-actions")).toBeGreaterThan(at(".row-actions"));
    expect(at(".row:hover .row-actions", HOVER)).toBeGreaterThan(at(".row-actions"));

    // A row's own buttons are shown under a pointer that hovers and while the
    // focus is in the row. They are hidden by opacity alone, never taken out
    // of the page, so that Tab reaches them always.
    // They take a pointer where they are shown, and nowhere else: every rule
    // that shows them gives the pointer back, and no other rule does.
    expectDecls(base, ".row:hover .row-actions", { "opacity": "1", "pointer-events": "auto", "transition": "none" }, HOVER);
    // A row under the pointer does not read as the selected one (the screens'
    // review, U14): the soft fill on a row is the selection's, the row the
    // keys act on, so the row's own control takes no fill from the pointer.
    // Its rule outweighs the button's hover rule wherever the two stand, and
    // no other rule fills a row, or its control, under a pointer.
    expectDecls(base, ".row > .btn--row:hover", { "background-color": "transparent" }, HOVER);
    expect(all.filter((one) => /^\.row\b/.test(one.selector) && one.selector.includes(":hover") && "background-color" in one.decls).map((rule) => [rule.selector, rule.decls["background-color"]]))
      .toEqual([[".row > .btn--row:hover", "transparent"]]);
    // The rules of the row's own buttons are those whose selector ends with them: the three, and none hides them
    // by anything but their opacity; and a fourth, stronger than those that show them, by which a press on the row
    // does not end on them (CC-249).
    const ofTheButtons = all.filter((one) => one.selector.endsWith(".row-actions"));
    expect(ofTheButtons.map((rule) => [rule.selector, rule.media, rule.decls["opacity"], rule.decls["pointer-events"]])).toEqual([
      [".row-actions", null, "0", "none"], [".row:focus-within .row-actions", null, "1", "auto"], [PRESSED_ROW, null, undefined, "none"],
      [".row:hover .row-actions", HOVER, "1", "auto"]]);
    for (const rule of ofTheButtons) {
      expect(rule.decls["display"], rule.selector + " { display }").not.toBe("none");
      expect(rule.decls["visibility"], rule.selector + " { visibility }").toBeUndefined();
    }
    // While the buttons are shown the row's age is not drawn under them (J82's integration pass: they are icons
    // with no ground, and the menu's More stood over the age). Each rule that shows the buttons has its twin for
    // the age, under the same condition and for a row that has such buttons alone; the age keeps its room, by its
    // visibility, and no other rule of the sheet touches the visibility of an age.
    expect(all.filter((one) => one.selector.endsWith(".row-age") && "visibility" in one.decls).map((rule) => [rule.selector, rule.media, rule.decls])).toEqual([
      [".row:focus-within:has(> .row-actions) .row-age", null, { "visibility": "hidden", "transition": "none" }],
      [".row:hover:has(> .row-actions) .row-age", HOVER, { "visibility": "hidden", "transition": "none" }]]);
    // The third rule of an age with such buttons names its step alone (above), and no visibility.
    expect(all.filter((one) => one.selector.includes(".row-actions") && !one.selector.endsWith(".row-actions")).map((rule) => [rule.selector, Object.keys(rule.decls)]))
      .toEqual([[".row:focus-within:has(> .row-actions) .row-age", ["visibility", "transition"]], [".row:has(> .row-actions) .row-age", ["transition"]],
        [".row:hover:has(> .row-actions) .row-age", ["visibility", "transition"]]]);
    // A dimmed row dims every text of it, a mark in its tone among them: its
    // rule has a tone's weight and stands after the tones'. A tone's rule
    // stands after the rule whose colour it changes.
    for (const part of [".row-name", ".row-line", ".row-mark", '.row-mark[data-tone="attention"]', '.row-mark[data-tone="danger"]'])
      expect(at('.row[data-dimmed="true"] *'), part).toBeGreaterThan(at(part));
    for (const [toned, plainRule] of [['.row-mark[data-tone="attention"]', ".row-mark"], ['.row-mark[data-tone="danger"]', ".row-mark"],
      ['.msg-delivery[data-tone="attention"]', ".msg-delivery"], ['.msg-delivery[data-tone="danger"]', ".msg-delivery"]] as const)
      expect(at(toned), toned).toBeGreaterThan(at(plainRule));
    // What changes at 700 stands after the rule it changes, whose weight it has.
    for (const selector of [".table", ".table td"]) expect(at(selector, WIDE), selector).toBeGreaterThan(at(selector));
    // The head that is sorted by shows one of its icon's two parts, and one that is not shows its icon under a pointer or with the focus in it.
    expectDecls(base, '.table th[aria-sort="none"]:focus-within .icon', { "opacity": "1" });
    expectDecls(base, '.table th[aria-sort="none"]:hover .icon', { "opacity": "1" }, HOVER);

    // A message's divider has a rule to each side of its words.
    for (const side of [".msg-divider::before", ".msg-divider::after"]) expectDecls(base, side, { "flex": "1", "border-top": "1px solid var(--line)" });
    // A session's message has no frame and no fill: John's tinted block and a pre of pane text are the only fills a message has.
    const framed = all.filter((rule) => /\.msg(?![\w-])|\.msg-(?:name|time|text|ask|live)(?![\w-])/.test(rule.selector)
      && Object.keys(rule.decls).some((property) => /^(?:background|border|box-shadow|outline)/.test(property)));
    expect(framed.map((rule) => rule.selector)).toEqual([".msg pre", '.msg[data-from="john"] .msg-text']);

    // The sheet has no animation: the working dot's, its one, is gone (audit 1, row 7), and no sheet under src/styles holds a keyframe or names an
    // animation, but the floor at the base's end, which stops whatever a later rule would bring for a reader who asked for less motion.
    for (const file of listFiles("src/styles").filter((one) => one.endsWith(".css"))) {
      const sheet = readText("src/styles/" + file);
      expect(sheet.replace(/\/\*[\s\S]*?\*\//g, " "), file).not.toMatch(/@(?:-[a-z]+-)?keyframes/);
      expect(rules(sheet).filter((rule) => rule.media !== REDUCED && Object.keys(rule.decls).some((property) => property.startsWith("animation"))).map((rule) => rule.selector), file).toEqual([]);
    }
    expect(decl(base, "*", "animation", REDUCED)).toBe("none !important");

    // The pill is a button with a class beside its own: its rule stands after
    // the button's, whose weight it has, and it keeps the accent's fill under
    // a pointer, where a button takes the soft one. Its fill would hide the
    // page's focus ring, as the recommended button's would.
    expect(at(".pill")).toBeGreaterThan(at(".btn"));
    expectDecls(base, ".pill:hover", { "background-color": "var(--accent)" }, HOVER);
    expect(at(".pill:hover", HOVER)).toBeGreaterThan(at(".btn:hover", HOVER));
    expectDecls(base, ".pill:focus-visible", { "outline-color": "var(--text-strong)", "outline-offset": "2px" });
    // The pill floats over the pane's box and is no part of what scrolls: the box it is placed in is the wrap.
    expect(decl(base, ".pane-wrap", "overflow")).toBeNull();

    // Loading is the thing's own words (4.15): no sheet holds a skeleton or a spinner.
    expect([...all, ...rules(chat)].map((rule) => rule.selector).filter((selector) => /skeleton|spinner|shimmer|loading/i.test(selector))).toEqual([]);
  });

  // The look plan's Review Focus 2: a state is never told by colour alone.
  // Each state's rule holds a ring, a weight, a shape or an opacity besides
  // its fill; and a tone, which is a colour, changes nothing else.
  it("everyStateRuleHasASignBesidesColour", () => {
    const SIGNS: [string, string][] = [['.btn[aria-pressed="true"]', "box-shadow"], ['.nav-entry[aria-current="page"]', "font-weight"], ['.row[data-selected="true"]', "box-shadow"], ['.seg > .btn[aria-pressed="true"]', "font-weight"],
      [".btn:disabled", "opacity"], [".field:disabled", "opacity"], [".check:disabled", "opacity"], [".check::before", "clip-path"], ['.btn[role="radio"][aria-checked="true"]', "font-weight"], [".radio::before", "border-radius"], ['.row[data-run="blocking"]', "box-shadow"], ['.row[data-arrived="true"]', "outline"],
      ['.tag[data-dot="idle"] .tag-dot', "background-color"], ['.freshness[data-state="live"] .freshness-dot', "background-color"], ['.table th[aria-sort="none"] .icon', "opacity"]];
    for (const [selector, property] of SIGNS) expect(decl(base, selector, property), selector).not.toBeNull();
    expect(decl(base, '.tag[data-dot="idle"] .tag-dot', "background-color")).toBe("transparent");          // a ring where the others are solid
    // And every rule of base.css and chat.css whose selector holds [data-tone= declares nothing but a colour, a background colour or a border colour:
    // a tone never moves, hides or resizes what carries it, and its own words say what the colour says (the look plan's "What the later plans gain"
    // lists where each word is).
    const toned = [...rules(base), ...rules(chat)].filter((rule) => rule.selector.includes("[data-tone="));
    expect(toned.length).toBeGreaterThan(10);
    for (const rule of toned)
      for (const property of Object.keys(rule.decls))
        expect(property, rule.selector + " { " + property + " }").toMatch(/^(?:color|background-color|border(?:-[a-z]+)*-color)$/);
  });

  // How lines are broken (audit 3, row 15): a short heading's lines are of an even length, the question's, a sheet's title's and the context's
  // headings'; and prose is broken so that no word is left alone on a last line, a message's text and the context's paragraphs and entries. An
  // engine that knows neither wraps as before. These are the rules that say so, and no other: balancing leaves holes in a thing with a box of
  // its own, a button, a tag, a chip or a card, and each costs the engine more than plain wrapping, so none is given to everything.
  it("linesAreBalancedInHeadingsAndPrettyInProseAndNowhereElse", () => {
    const naming = listFiles("src/styles").filter((file) => file.endsWith(".css")).flatMap((file) => rules(readText("src/styles/" + file))
      .filter((rule) => Object.keys(rule.decls).some((property) => property.startsWith("text-wrap"))).map((rule) => [file, rule.selector, rule.media, rule.decls["text-wrap"]]));
    expect(naming).toEqual([
      ["base.css", ".sheet-title", null, "balance"],
      ["base.css", ".panel-question", null, "balance"],
      ["base.css", ".msg-text", null, "pretty"],
      ...["h3", "h4", "h5", "h6"].map((heading) => ["item.css", ".item-context " + heading, null, "balance"]),
      ["item.css", ".item-context p", null, "pretty"],
      ["item.css", ".item-context li", null, "pretty"],
    ]);
  });

  it("theSheetsCarryWhatW2sTestReads", () => {
    for (const needed of ["@media (prefers-reduced-motion: reduce)", "touch-action: pan-y", "min-height: var(--control-min)", "@media (min-width: 43.75em)", "@media (min-width: 68.75em)"])
      expect(base, needed).toContain(needed);
  });

  // A control's least side is one token, `--control-min` (the Agenda look's plan, stages 2 and 4): 2.75rem, 44 CSS pixels, under a finger, and 1.75rem, 28,
  // under a pointer that is fine. Every control class takes its height from it, or from a length of at least the finger's.
  it("everyControlClassIsAtLeastFortyFourPixels", () => {
    const LEAST = "var(--control-min)";
    const tokens = readText("src/styles/tokens.css");
    expect([decl(tokens, ":root", "--control-min", "(pointer: coarse)"), decl(tokens, ":root", "--control-min")]).toEqual(["2.75rem", "1.75rem"]);
    expect(decl(base, ".btn", "min-height")).toBe(LEAST); expect(decl(base, ".btn", "min-width")).toBe(LEAST); expect(decl(base, ".field", "min-height")).toBe(LEAST);
    for (const r of rules(base).filter((r) => /\.btn|\.chip|\.field|\.nav-entry/.test(r.selector)))
      for (const p of ["height", "min-height"]) if (r.decls[p] !== undefined && r.decls[p] !== "auto" && r.decls[p] !== LEAST) expect(parseFloat(r.decls[p]!), r.selector + " " + p).toBeGreaterThanOrEqual(2.75);
  });

  it("theBottomInsetIsAddedOnce", () => {
    const users = rules(base).filter((r) => Object.values(r.decls).some((v) => v.includes("env(safe-area-inset-bottom)"))).map((r) => r.selector + (r.media ? " " + r.media : ""));
    // The pairing screen has no navigation under it, so it adds the inset itself. Nor has an item's page in one column (J116), whose root hands the inset to
    // the foot band, the page's last part there, in the navigation's place (anItemsPageInOneColumnHasNoNavigationUnderItAndItsBarHoldsTheLinesDotAndWord).
    for (const user of users) expect([".nav", ".app (min-width: 43.75em)", '.app[data-pushed="true"]', ".sheet", ".pair"], user).toContain(user);
    expect(users).toEqual(expect.arrayContaining([".nav", ".app (min-width: 43.75em)", '.app[data-pushed="true"]', ".pair"]));
    // It is the root's own scroller, and stands in none that would add the inset again.
    expect(decl(base, ".pair", "padding-bottom")).toBe("env(safe-area-inset-bottom)");
    expect(readText("src/ui/App.tsx")).toContain("{pairing && <PairScreen app={app} freshness={freshness} />}");
  });

  it("neitherTheDocumentNorTheBodyScrollsAndEachPaneHasOneScroller", () => {
    for (const selector of ["html", "body", ".app"]) expect(decl(base, selector, "overflow"), selector).toBe("hidden");
    const scrollers = rules(base).filter((r) => ["auto", "scroll"].includes(r.decls["overflow-y"] ?? r.decls.overflow ?? "")).map((r) => r.selector);
    for (const selector of scrollers) expect(decl(base, selector, "overscroll-behavior"), selector).toBe("contain");   // whatever scrolls keeps its scroll to itself
    expect(base).not.toMatch(/scroll-behavior:\s*smooth/);
  });
});
