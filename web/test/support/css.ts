// A style sheet for the tests: its rules, the tokens of tokens.css in both
// themes, and the arithmetic of colour the palette is measured by (the
// look-and-feel addendum, 10.1). It reads the CSS this project writes and no
// more: style rules, `@media` blocks one deep, `@container` blocks one deep
// (the Agenda look's plan, stage 3), `@keyframes` and a `@starting-style` at
// the sheet's top, which it passes over, and `@font-face`, whose descriptors
// it gives as a rule's declarations under the selector `@font-face` (stage 1).
// Anything else it throws on, so that a sheet it cannot read fails a test
// instead of passing one.
import { expect } from "vitest";

// One selector's declarations in one place of a sheet: `media` is the
// condition of the `@media` block the rule is in, as `(min-width: 43.75em)`,
// or the whole of a container's block's own words, as `@container detail
// (min-width: 28rem)`, or null at the top; a value has its white space
// collapsed.
export interface Rule { selector: string; media: string | null; decls: Record<string, string> }

function squash(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

// The index of the first character of `stops` at or after `from` that lies
// outside every quoted string, parenthesis and bracket; the text's length when there is none.
function topLevel(text: string, from: number, stops: string): number {
  let depth = 0;
  for (let i = from; i < text.length; i += 1) {
    const ch = text.charAt(i);
    if (ch === '"' || ch === "'") {
      for (i += 1; i < text.length && text.charAt(i) !== ch; i += 1) if (text.charAt(i) === "\\") i += 1;
    } else if (depth === 0 && stops.includes(ch)) return i;
    else if (ch === "(" || ch === "[") depth += 1;
    else if ((ch === ")" || ch === "]") && depth > 0) depth -= 1;
  }
  return text.length;
}

// The parts of `text` between each top-level `separator`.
function splitTop(text: string, separator: string): string[] {
  const parts: string[] = [];
  let from = 0;
  for (;;) {
    const at = topLevel(text, from, separator);
    parts.push(text.slice(from, at));
    if (at >= text.length) return parts;
    from = at + 1;
  }
}

// The declarations between a rule's braces; a property written twice keeps its last value.
function declarations(body: string): Record<string, string> {
  const decls: Record<string, string> = {};
  for (const part of splitTop(body, ";")) {
    const text = squash(part);
    if (text === "") continue;
    const colon = text.indexOf(":");
    if (colon < 1) throw new Error("not a declaration: " + text);
    decls[text.slice(0, colon).trim()] = squash(text.slice(colon + 1));
  }
  return decls;
}

// The index just after the block that opens at `open`, whatever it holds.
function afterBlock(text: string, open: number): number {
  let depth = 0;
  for (let i = topLevel(text, open, "{}"); i < text.length; i = topLevel(text, i + 1, "{}")) {
    depth += text.charAt(i) === "{" ? 1 : -1;
    if (depth === 0) return i + 1;
  }
  throw new Error("a block is not closed");
}

// Reads rules from `from` to the `}` that closes the block they are in, or to
// the text's end, and returns where it stopped.
function readRules(text: string, from: number, media: string | null, out: Rule[]): number {
  let i = from;
  for (;;) {
    const stop = topLevel(text, i, "{};");
    const prelude = squash(text.slice(i, stop));
    const ch = text.charAt(stop);
    if (ch === "" || ch === "}") {
      if (prelude !== "") throw new Error("text that is no rule: " + prelude);
      return stop;
    }
    if (ch === ";") {
      // A statement of its own, as `@charset`: it is no rule.
      if (!prelude.startsWith("@")) throw new Error("a declaration outside a rule: " + prelude);
      i = stop + 1;
    } else if (/^@(-[a-z]+-)?keyframes\s/.test(prelude) || (prelude === "@starting-style" && media === null)) {
      // Neither holds a rule of the page at rest: a keyframe is an animation's, and a starting style is what a transition begins from.
      i = afterBlock(text, stop);
    } else if (/^@media\s/.test(prelude)) {
      if (media !== null) throw new Error("an @media block inside another block is not read: " + prelude);
      const close = readRules(text, stop + 1, squash(prelude.slice("@media".length)), out);
      if (text.charAt(close) !== "}") throw new Error("a block is not closed: " + prelude);
      i = close + 1;
    } else if (/^@container\s/.test(prelude)) {
      if (media !== null) throw new Error("an @container block inside another block is not read: " + prelude);
      const close = readRules(text, stop + 1, prelude, out);
      if (text.charAt(close) !== "}") throw new Error("a block is not closed: " + prelude);
      i = close + 1;
    } else if (prelude === "@font-face") {
      const close = topLevel(text, stop + 1, "{}");
      if (text.charAt(close) !== "}") throw new Error("a face is not closed, or holds a block: " + prelude);
      out.push({ selector: prelude, media, decls: declarations(text.slice(stop + 1, close)) });
      i = close + 1;
    } else if (prelude.startsWith("@")) {
      throw new Error("not read: " + prelude);
    } else {
      const close = topLevel(text, stop + 1, "{}");
      if (text.charAt(close) !== "}") throw new Error("a rule is not closed, or holds another: " + prelude);
      const decls = declarations(text.slice(stop + 1, close));
      for (const part of splitTop(prelude, ",")) {
        const selector = squash(part);
        if (selector === "") throw new Error("an empty selector in: " + prelude);
        out.push({ selector, media, decls: { ...decls } });
      }
      i = close + 1;
    }
  }
}

// The rules of a sheet, in its order: comments dropped, one rule for each
// selector of a selector list, `@keyframes` and `@starting-style` blocks passed over.
export function rules(css: string): Rule[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, " ");
  const out: Rule[] = [];
  const end = readRules(text, 0, null, out);
  if (end !== text.length) throw new Error("a } closes nothing");
  return out;
}

// The value the sheet gives `property` under `selector`: that of the last
// such rule that declares it, at the top of the sheet or, with `media`, in
// the `@media` blocks of that condition. Null when no such rule declares it.
export function decl(css: string, selector: string, property: string, media?: string): string | null {
  let value: string | null = null;
  for (const rule of rules(css))
    if (rule.selector === selector && rule.media === (media ?? null)) value = rule.decls[property] ?? value;
  return value;
}

// Asserts each declaration of `want`, value for value with white space collapsed.
export function expectDecls(css: string, selector: string, want: Record<string, string>, media?: string): void {
  const where = media === undefined ? "" : " in @media " + media;
  for (const [property, value] of Object.entries(want))
    expect(decl(css, selector, property, media), selector + " { " + property + " }" + where).toBe(squash(value));
}

// `value` as one scheme reads it: each `light-dark(a, b)` gives its first part to light (0) and its second to dark (1).
function inScheme(value: string, which: 0 | 1): string {
  const name = "light-dark(";
  const at = value.indexOf(name);
  if (at === -1) return value;
  const open = at + name.length;
  const close = topLevel(value, open, ")");
  const parts = splitTop(value.slice(open, close), ",");
  if (close === value.length || parts.length !== 2) throw new Error("not a light-dark of two: " + value);
  return value.slice(0, at) + inScheme(squash(parts[which] ?? ""), which) + inScheme(value.slice(close + 1), which);
}

// The custom properties the sheet's top gives `selector`, a later rule's over an earlier one's.
function customProperties(all: readonly Rule[], selector: string): Record<string, string> {
  const found: Record<string, string> = {};
  for (const rule of all)
    if (rule.selector === selector && rule.media === null)
      for (const [property, value] of Object.entries(rule.decls)) if (property.startsWith("--")) found[property] = value;
  return found;
}

// The tokens of tokens.css as each theme has them. Form A writes a colour
// once, as `light-dark(<light>, <dark>)`, and every other value is the same in
// both. Form B is the sheet with a block of dark values under
// `:root[data-theme="dark"]`: light is `:root`'s values, dark is that block's
// over them. A token whose value changes with the width has its top value here.
export function parseTokens(css: string): { form: "A" | "B"; light: Record<string, string>; dark: Record<string, string> } {
  const all = rules(css);
  const root = customProperties(all, ":root");
  const darkBlock = customProperties(all, ':root[data-theme="dark"]');
  if (Object.keys(darkBlock).length > 0) return { form: "B", light: root, dark: { ...root, ...darkBlock } };
  const inTheme = (which: 0 | 1): Record<string, string> =>
    Object.fromEntries(Object.entries(root).map(([property, value]) => [property, inScheme(value, which)]));
  return { form: "A", light: inTheme(0), dark: inTheme(1) };
}

// Red, green and blue from 0 to 255, which need not be whole once colours are composited, and alpha from 0 to 1.
export type Rgba = readonly [number, number, number, number];

const HEX = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i;
const RGB = /^rgb\((\d+(?:\.\d+)?) (\d+(?:\.\d+)?) (\d+(?:\.\d+)?)(?: \/ (\d+(?:\.\d+)?))?\)$/;

// A colour as tokens.css writes one: `#rrggbb`, `rgb(r g b)` or `rgb(r g b / a)`. Anything else throws.
export function parseColour(text: string): Rgba {
  const hex = HEX.exec(text);
  if (hex !== null) return [parseInt(hex[1] ?? "", 16), parseInt(hex[2] ?? "", 16), parseInt(hex[3] ?? "", 16), 1];
  const rgb = RGB.exec(text);
  if (rgb === null) throw new Error("not a colour this project writes: " + text);
  const colour: Rgba = [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), rgb[4] === undefined ? 1 : Number(rgb[4])];
  if (colour[0] > 255 || colour[1] > 255 || colour[2] > 255 || colour[3] > 1) throw new Error("a colour out of range: " + text);
  return colour;
}

// `top` drawn over `under` (source over): opaque whenever `under` is.
export function over(top: Rgba, under: Rgba): Rgba {
  const alpha = top[3] + under[3] * (1 - top[3]);
  if (alpha === 0) return [0, 0, 0, 0];
  const channel = (i: 0 | 1 | 2): number => (top[i] * top[3] + under[i] * under[3] * (1 - top[3])) / alpha;
  return [channel(0), channel(1), channel(2), alpha];
}

function opaque(colour: Rgba): Rgba {
  if (colour[3] !== 1) throw new Error("a colour that is not opaque is composited first: " + colour.join(" "));
  return colour;
}

// `color-mix(in srgb, colour percent%, base)` of two opaque colours.
export function mix(colour: Rgba, percent: number, base: Rgba): Rgba {
  const a = opaque(colour), b = opaque(base);
  const channel = (i: 0 | 1 | 2): number => (a[i] * percent + b[i] * (100 - percent)) / 100;
  return [channel(0), channel(1), channel(2), 1];
}

// WCAG 2's relative luminance of an opaque colour.
function luminance(colour: Rgba): number {
  const linear = (value: number): number => {
    const v = value / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(colour[0]) + 0.7152 * linear(colour[1]) + 0.0722 * linear(colour[2]);
}

// WCAG 2's contrast ratio of two opaque colours, from 1 to 21, whichever is the lighter.
export function contrast(a: Rgba, b: Rgba): number {
  const la = luminance(opaque(a)), lb = luminance(opaque(b));
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
