// Inline Markdown's small subset (P3, E14), on its table of vectors
// (test/fixtures/inline.json) and on what holds of every text.
//
// The inline reader has no Swift source: natively it was Apple's
// (MarkdownBlocks.swift:73-85). So its tests are this plan's own, and the
// four that ItemTextContractTests.swift has on a context's links and its
// inline Markdown are translated in links.test.ts, where the link rule is.
//
// A span is written here as the fixture writes it: {"text"}, {"code"},
// {"strong": [...]}, {"em": [...]}, {"link": "<dest>", "children": [...]}.
// Every character outside ASCII is written as its escape.
import { describe, expect, it } from "vitest";
import { INLINE_DEPTH, inlineText, parseInline } from "../../../src/core/markdown/inline";
import type { InlineSpan } from "../../../src/core/markdown/inline";
import { readText } from "../../support/node";

// A span in the fixture's form.
type Written = { text: string } | { code: string } | { strong: Written[] } | { em: Written[] } | { link: string; children: Written[] };

function written(span: InlineSpan): Written {
  switch (span.type) {
    case "text": return { text: span.text };
    case "code": return { code: span.text };
    case "strong": return { strong: span.children.map(written) };
    case "em": return { em: span.children.map(written) };
    case "link": return { link: span.dest, children: span.children.map(written) };
  }
}

const T = (text: string): Written => ({ text });
const C = (code: string): Written => ({ code });
const S = (...strong: Written[]): Written => ({ strong });
const E = (...em: Written[]): Written => ({ em });
const L = (link: string, ...children: Written[]): Written => ({ link, children });

// Each text reads as its spans, and a failure names the text.
function expectSpans(cases: ReadonlyArray<readonly [string, Written[]]>): void {
  for (const [text, spans] of cases) expect(parseInline(text).map(written), JSON.stringify(text)).toEqual(spans);
}

// A generator of numbers from 0 up to 1, the same numbers for the same seed (mulberry32).
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

// Every mark of the grammar, a few characters that are none, and two words that begin an address.
const CHARACTERS = ["\\", "`", "*", "_", "[", "]", "(", ")", "<", ">", "!", "a", "b", "1", ".", "/", ":", " ", "\n"];
const WORDS = ["https://", "javascript:"];
// Marks as they stand together in a text that means them, which a draw of single characters seldom writes.
const PHRASES = ["**", "__", "``", "](", "](b)", "![", "<https://a", "\\`", " *", "* "];

// A text of at most `longest` characters over the alphabet: a word is drawn as one, where it still fits.
function drawn(next: () => number, longest: number, words: readonly string[] = WORDS): string {
  const length = Math.floor(next() * (longest + 1));
  let text = "";
  while (text.length < length) {
    const all = [...CHARACTERS, ...words];
    const one = all[Math.floor(next() * all.length)] ?? "";
    text += text.length + one.length <= length ? one : CHARACTERS[Math.floor(next() * CHARACTERS.length)] ?? "";
  }
  return text;
}

const WHITE_SPACE = /\p{White_Space}/u;
// A character to read: any that is neither white space nor a format character (Unicode's category Cf), which draws nothing.
const TO_READ = /[^\p{White_Space}\p{Cf}]/u;

// The keys each of the five kinds has, and no other.
const KEYS: Readonly<Record<string, string[]>> = { text: ["text", "type"], code: ["text", "type"], strong: ["children", "type"], em: ["children", "type"],
                                                   link: ["children", "dest", "type"] };

// What a tree holds that a text could not have written, each as a line; and
// what the tree says of the letters its text lost: `gone`, those of the
// destinations of its links that have a label; `maybe`, those of every other
// destination (an address in angle brackets is shown, and loses none) and
// the two spaces a code span may have lost.
interface Seen { wrong: string[]; gone: number; maybe: number }

function seen(spans: readonly InlineSpan[], around: number, into: Seen): Seen {
  let before: InlineSpan | undefined;
  for (const span of spans) {
    const keys = KEYS[span.type];
    if (keys === undefined || Object.keys(span).sort().join() !== keys.join()) into.wrong.push("a span of no kind: " + JSON.stringify(span));
    else if (span.type === "text" || span.type === "code") {
      if (typeof span.text !== "string" || span.text === "") into.wrong.push("a span with no text");
      if (span.type === "text" && before?.type === "text") into.wrong.push("two texts side by side");
      if (span.type === "code") into.maybe += 2;
    } else {
      // Strong, emphasis and labels nest INLINE_DEPTH deep, so the deepest of them has INLINE_DEPTH - 1 around it; the
      // one span that may stand under all of them is an address in angle brackets, whose one child is its address.
      const only = span.type === "link" && span.children.length === 1 ? span.children[0] : undefined;
      const address = span.type === "link" && only?.type === "text" && only.text === span.dest;
      if (around > INLINE_DEPTH || (around === INLINE_DEPTH && !address)) into.wrong.push("too deep: " + span.type);
      if (span.type === "link") {
        if (typeof span.dest !== "string" || span.dest === "" || WHITE_SPACE.test(span.dest)) into.wrong.push("a destination with white space or none: " + JSON.stringify(span.dest));
        if (Array.isArray(span.children) && !TO_READ.test(inlineText(span.children))) into.wrong.push("a link with nothing to read: " + JSON.stringify(span.dest));
        if (address) into.maybe += kept(span.dest).length;
        else into.gone += kept(span.dest).length;
      }
      if (!Array.isArray(span.children)) into.wrong.push("no children");
      else seen(span.children, around + 1, into);
    }
    before = span;
  }
  return into;
}

// The letters, digits and spaces of a text, in order.
function kept(text: string): string {
  return text.replace(/[^a-z0-9 ]/g, "");
}

// Whether `part`'s characters all stand in `whole`, in order.
function standsIn(part: string, whole: string): boolean {
  let at = 0;
  for (const character of part) {
    at = whole.indexOf(character, at) + 1;
    if (at === 0) return false;
  }
  return true;
}

// The grammar once more, as its six rules are written and with no memory:
// every search reads the text afresh from where it begins, so a text of marks
// costs it the square of its length. parseInline must read every text as
// this does. `links` is whether rules 3 and 4 are on: off in a label.
const ESCAPED = "\\`*_[]()<>!";
const LETTER_OR_DIGIT = /[\p{L}\p{Nd}]/u;

function characterBefore(text: string, at: number): string {
  return Array.from(text.slice(Math.max(0, at - 2), at)).at(-1) ?? "";
}

function characterAt(text: string, at: number): string {
  return Array.from(text.slice(at, at + 2))[0] ?? "";
}

function runEnd(text: string, at: number): number {
  let end = at;
  while (end < text.length && text[end] === text[at]) end++;
  return end;
}

// Where the run of exactly `length` backticks begins that closes a run ending at `from`, or -1.
function closingTicks(text: string, length: number, from: number): number {
  for (let at = from; at < text.length; at++) {
    if (text[at] !== "`") continue;
    const end = runEnd(text, at);
    if (end - at === length) return at;
    at = end;
  }
  return -1;
}

// Where a search stands next: past an escape, a code span and a run of marks, and else past one character.
function searchStep(text: string, at: number): number {
  const character = text[at] ?? "";
  if (character === "\\") return at + 1 < text.length && ESCAPED.includes(text[at + 1] ?? "?") ? at + 2 : at + 1;
  if (character === "`") {
    const end = runEnd(text, at);
    const close = closingTicks(text, end - at, end);
    return close < 0 ? end : close + (end - at);
  }
  return character === "*" || character === "_" ? runEnd(text, at) : at + 1;
}

function model(text: string, depth = 0, links = true, addressesFrom = 0): InlineSpan[] {
  const spans: InlineSpan[] = [];
  // The place before which no address is read: past the source of the last link that was none for its label.
  let noAddressBefore = addressesFrom;
  const add = (characters: string): void => {
    const last = spans.at(-1);
    if (last?.type === "text") last.text += characters;
    else spans.push({ type: "text", text: characters });
  };
  // The link that begins with the `[` at `open`, and where it ends; with no span, a link that is none because its label has nothing to read.
  const linkAt = (open: number): { span: InlineSpan | null; end: number } | null => {
    let count = 1;
    let close = open + 1;
    for (; close < text.length; close = searchStep(text, close)) {
      if (text[close] === "[") count++;
      else if (text[close] === "]" && --count === 0) break;
    }
    if (close >= text.length || text[close + 1] !== "(") return null;
    let end = close + 2;
    while (end < text.length && text[end] !== "(" && text[end] !== ")" && !WHITE_SPACE.test(text[end] ?? "")) end++;
    if (end === close + 2 || text[end] !== ")") return null;
    const children = model(text.slice(open + 1, close), depth + 1, false);
    // A label with nothing to read makes no link.
    if (!TO_READ.test(inlineText(children))) return { span: null, end: end + 1 };
    return { span: { type: "link", dest: text.slice(close + 2, end), children }, end: end + 1 };
  };
  let at = 0;
  while (at < text.length) {
    const character = text[at] ?? "";
    const found = links && depth < INLINE_DEPTH && (character === "[" || (character === "!" && text[at + 1] === "[")) ? linkAt(character === "!" ? at + 1 : at) : null;
    // In the source of a link that is none no address is read.
    if (found !== null && found.span === null) noAddressBefore = Math.max(noAddressBefore, found.end);
    const link = found !== null && found.span !== null ? { span: found.span, end: found.end } : null;
    if (character === "\\") {
      const escaped = text[at + 1] ?? "";
      const taken = escaped !== "" && ESCAPED.includes(escaped);
      add(taken ? escaped : "\\");
      at += taken ? 2 : 1;
    } else if (character === "`") {
      const end = runEnd(text, at);
      const close = closingTicks(text, end - at, end);
      if (close < 0) add(text.slice(at, end));
      else {
        const inner = text.slice(end, close);
        const padded = inner.startsWith(" ") && inner.endsWith(" ") && /[^ ]/.test(inner);
        spans.push({ type: "code", text: padded ? inner.slice(1, -1) : inner });
      }
      at = close < 0 ? end : close + (end - at);
    } else if (links && at >= noAddressBefore && character === "<" && /^<https:\/\/[^\p{White_Space}<>]+>/u.test(text.slice(at))) {
      const dest = text.slice(at + 1, text.indexOf(">", at));
      spans.push({ type: "link", dest, children: [{ type: "text", text: dest }] });
      at += dest.length + 2;
    } else if (link !== null) {
      spans.push(link.span);
      at = link.end;
    } else if (character === "*" || character === "_") {
      const end = runEnd(text, at);
      const length = end - at;
      const follows = characterAt(text, end);
      let close = -1;
      if (length <= 2 && depth < INLINE_DEPTH && follows !== "" && !WHITE_SPACE.test(follows) && !(character === "_" && LETTER_OR_DIGIT.test(characterBefore(text, at)))) {
        for (let place = end; place < text.length && close < 0; place = searchStep(text, place)) {
          const placeEnd = runEnd(text, place);
          if (text[place] === character && placeEnd - place === length && place > end && !WHITE_SPACE.test(characterBefore(text, place))
              && !(character === "_" && LETTER_OR_DIGIT.test(characterAt(text, placeEnd)))) close = place;
        }
      }
      if (close < 0) add(text.slice(at, end));
      else spans.push({ type: length === 2 ? "strong" : "em", children: model(text.slice(end, close), depth + 1, links, Math.max(0, noAddressBefore - end)) });
      at = close < 0 ? end : close + length;
    } else {
      add(character);
      at += 1;
    }
  }
  return spans;
}

// A text whose emphasis nests `levels` deep, each inside the last. A run of
// one star closes on the next that may close it, so no emphasis of one star
// stands in another as it is written; here each level's closer is first read
// as code, by the search that looks for the closer of the level around it,
// and is a star again once that level's own text is read and the address in
// angle brackets has taken the backticks that opened that code.
function nested(levels: number): string {
  return levels === 0 ? "z" : "*a <https://x" + "`".repeat(levels) + "y> " + nested(levels - 1) + " " + "`".repeat(levels) + "c*";
}

// How deep the spans of a tree stand in one another: 0 for texts and code alone.
function deepest(spans: readonly InlineSpan[]): number {
  return Math.max(0, ...spans.map((span) => (span.type === "text" || span.type === "code" ? 0 : 1 + deepest(span.children))));
}

// Whether a link stands inside a link anywhere in a tree; `inside` is whether these spans are a link's own.
function linkInALink(spans: readonly InlineSpan[], inside: boolean): boolean {
  return spans.some((span) => span.type !== "text" && span.type !== "code" && ((inside && span.type === "link") || linkInALink(span.children, inside || span.type === "link")));
}

// What each link of a tree shows for its label, at any depth.
function labels(spans: readonly InlineSpan[]): string[] {
  return spans.flatMap((span) => (span.type === "text" || span.type === "code" ? [] : [...(span.type === "link" ? [inlineText(span.children)] : []), ...labels(span.children)]));
}

// How deep emphasis stands in emphasis, down a text's first of each level.
function emphasisDeep(spans: readonly InlineSpan[]): number {
  const inner = spans.find((span) => span.type === "em");
  return inner === undefined || inner.type !== "em" ? 0 : 1 + emphasisDeep(inner.children);
}

// The cases on the reader's time bound how its time GROWS, not how long a
// parse takes: what they guard is a search that remembers what it found,
// against one made again from every place, and the speed of a machine that
// other work shares says nothing of that. An input is `build(fold)`, the
// case's unit `fold` times over: the one of FOLD units is timed against the
// one of FOLD_LESS, an eighth of it, built the same way.
const FOLD = 20_000, FOLD_LESS = 2_500;
// Eight times the input takes eight times as long where the work is linear,
// and sixty-four times where a search is made again from each place. The
// reader's work is linear in its steps, and its time grows somewhat faster,
// by the memories it keeps: measured on a loaded machine, each doubling of
// the input took about 2 to 3 times as long, and FOLD units up to 18 times
// as long as FOLD_LESS. The ratio must stay under this, half of what a
// quadratic search gives.
const GROWTH_MOST = 32;
// No one parse may take this long, whatever the ratio: 20 s.
const CEILING_MS = 20_000;
// The time a case that times its parses is given: more than the suite gives a test, and more than one parse's ceiling.
const TIMED_CASE_MS = 120_000;

// Expects the parse of `build(FOLD)` to take under GROWTH_MOST times as long
// as the parse of `build(FOLD_LESS)`; `name` says which input it was. Each
// is parsed three times, the two in turn, and the least
// time of each is taken, so that one run the machine took away from does not
// decide; the smaller time counts as a millisecond at least, under which a
// clock says little. A parse that takes CEILING_MS fails at once.
function growth(build: (fold: number) => string, name: string): void {
  const texts = [build(FOLD_LESS), build(FOLD)], least = [Infinity, Infinity];
  for (let run = 0; run < 3; run++) {
    texts.forEach((text, which) => {
      const started = performance.now();
      parseInline(text);
      const took = performance.now() - started;
      expect(took, name + ": one parse, in milliseconds").toBeLessThan(CEILING_MS);
      least[which] = Math.min(least[which]!, took);
    });
  }
  const ratio = least[1]! / Math.max(least[0]!, 1);
  expect(ratio, name + ": the time of " + String(FOLD) + " units over the time of " + String(FOLD_LESS)).toBeLessThan(GROWTH_MOST);
}

describe("inline Markdown's small subset (P3, E14)", () => {
  it("the inline vectors", () => {
    const rows = JSON.parse(readText("test/fixtures/inline.json")) as { name: string; input: string; spans: unknown[] }[];
    expect(rows.length).toBe(36);
    for (const row of rows) expect(parseInline(row.input).map(written), row.name).toEqual(row.spans);
    expect(new Set(rows.map((row) => row.name)).size).toBe(36);
    // The file is ASCII: what a vector holds outside it is an escape.
    expect(readText("test/fixtures/inline.json")).toMatch(/^[\x20-\x7e\n]*$/);
  });

  it("noInputYieldsASpanOutsideTheFiveKinds", () => {
    const next = seeded(1);
    const failed: string[] = [];
    let withLink = 0;
    let withCode = 0;
    let withEmphasis = 0;
    for (let count = 0; count < 20_000; count++) {
      const text = drawn(next, 40);
      const spans = parseInline(text);
      const tree = seen(spans, 0, { wrong: [], gone: 0, maybe: 0 });
      const shown = inlineText(spans);
      const lost = kept(text).length - kept(shown).length;
      // Each letter, digit and space of the text that no escape, mark or destination took is shown, in order: what is
      // shown stands in the text, and what is missing is a labelled link's destination, and at most the other
      // destinations and a code span's two spaces besides.
      const whole = standsIn(kept(shown), kept(text)) && lost >= tree.gone && lost <= tree.gone + tree.maybe && shown.length <= text.length;
      if (tree.wrong.length > 0 || !whole) failed.push(JSON.stringify(text) + ": " + [...tree.wrong, ...(whole ? [] : ["shown: " + JSON.stringify(shown)])].join("; "));
      const all = JSON.stringify(spans);
      if (all.includes('"link"')) withLink++;
      if (all.includes('"code"')) withCode++;
      if (all.includes('"em"') || all.includes('"strong"')) withEmphasis++;
    }
    expect(failed).toEqual([]);
    // The texts drawn do hold what the test is about.
    expect([withLink > 30, withCode > 1_000, withEmphasis > 1_000]).toEqual([true, true, true]);
  });

  it("a text of marks with no closers is read in linear time", () => {
    for (const unit of ["*a ", "_a ", "[a ", "`a ", "**a ", "<a ", "\\"]) {
      const text = unit.repeat(FOLD);
      expect(inlineText(parseInline(text)).length, unit).toBeLessThanOrEqual(text.length);
      growth((fold) => unit.repeat(fold), unit);
    }
  }, TIMED_CASE_MS);

  // The searches remember what they found, and the memories change no
  // reading: over texts of the alphabet, and over longer ones, where a
  // search's memory is asked again and again, every text reads as the six
  // rules read it with no memory at all.
  it("everyTextReadsAsTheSixRulesReadItWithNoMemory", () => {
    const next = seeded(2);
    const differ: string[] = [];
    const held = { link: 0, code: 0, em: 0, strong: 0, nested: 0 };
    for (let count = 0; count < 20_000; count++) {
      const text = drawn(next, count % 10 === 0 ? 200 : 40, count % 2 === 0 ? WORDS : [...WORDS, ...PHRASES]);
      const read = parseInline(text);
      const spans = JSON.stringify(read);
      if (spans !== JSON.stringify(model(text))) differ.push(JSON.stringify(text));
      for (const kind of ["link", "code", "em", "strong"] as const) if (spans.includes('"type":"' + kind + '"')) held[kind]++;
      if (deepest(read) >= 2) held.nested++;
    }
    expect(differ).toEqual([]);
    // The texts drawn hold every kind of span, and spans inside spans.
    expect(Object.values(held).map((count) => count > 200)).toEqual([true, true, true, true, true]);
    // And texts where one search reads as code what another reads as marks, so that no memory may pass between them.
    for (const text of [nested(3), nested(INLINE_DEPTH + 1), "<https://a`b> [x `c` y](https://z)", "[a](x`y) `z`", "[a <https://x]y>](https://z)",
                        "[a <https://x`y> b` c](https://z)", "<https://a`> [ ".repeat(6) + "]".repeat(6) + "(b)", "\\`a` [b](c\\) *d* `e*".repeat(4),
                        "<https://a``> *b <https://c`> _d* e_ ` ``".repeat(3), "*a <https://x`> *b *c `d", "[x <https://y`> [q` [r](v) z] w"])
      expect(parseInline(text), JSON.stringify(text)).toEqual(model(text));
    const rows = JSON.parse(readText("test/fixtures/inline.json")) as { input: string; spans: unknown[] }[];
    for (const row of rows) expect(model(row.input).map(written), row.input).toEqual(row.spans);
  });

  // R22: no link stands inside a link, however the text writes its labels.
  // The texts are drawn from marks and from whole labels, addresses and
  // destinations, so that most hold an address in angle brackets inside a
  // label; and what such a label shows is the address with its brackets.
  it("noLinkStandsInsideALink", () => {
    const next = seeded(3);
    const failed: string[] = [];
    let addressInALabel = 0;
    let addressOutside = 0;
    for (let count = 0; count < 20_000; count++) {
      const text = drawn(next, 60, [...WORDS, ...PHRASES, "<https://a>", "](https://b)", "[x <https://c> y](d)", "[*<https://e>*", "[__"]);
      const spans = parseInline(text);
      if (linkInALink(spans, false)) failed.push(JSON.stringify(text));
      if (labels(spans).some((label) => /<https:\/\/[^\s<>]+>/.test(label))) addressInALabel++;
      if (JSON.stringify(spans).includes('"children":[{"type":"text","text":"https://')) addressOutside++;
    }
    expect(failed).toEqual([]);
    // The texts drawn do hold what the test is about, and an address outside a label is a link still.
    expect([addressInALabel > 1_000, addressOutside > 1_000]).toEqual([true, true]);
  });

  // R23: a link with nothing to read is no link. An anchor with no words is
  // one John cannot tap, and a link the link rule refuses is drawn as its
  // label alone, which would be nothing: so the text stands as it was
  // written, and no character of it is lost.
  it("aLinkWithNothingToReadIsItsSourceText", () => {
    for (const text of ["[](https://example.com)", "![](https://example.com/x.png)", "![](http://example.com/x.png)", "[](javascript:alert)", "[ ](https://example.com)",
                        "![\t\n](https://example.com/x.png)", "see ![](https://example.com/a.png) and [](https://example.com/b)",
                        "[](<https://a.example>)", "![](<https://a.example>)", "[\u00a0](<https://a.example>)", "see [](<https://a.example>) and ![ ](<https://b.example>)"]) {
      expect(parseInline(text).map(written), JSON.stringify(text)).toEqual([T(text)]);
      expect(inlineText(parseInline(text)), JSON.stringify(text)).toBe(text);
    }
    // And over texts drawn from marks and from labels with nothing in them: every link has words.
    const next = seeded(4);
    const failed: string[] = [];
    let emptyLabel = 0;
    let withLink = 0;
    let addressAsDestination = 0;
    for (let count = 0; count < 20_000; count++) {
      const text = drawn(next, 60, [...WORDS, ...PHRASES, "[]", "![](c)", "[ ](d)", "[` `]", "](https://b)", "](<https://e>)", "[](<https://e>)"]);
      const spans = parseInline(text);
      if (labels(spans).some((label) => !/\P{White_Space}/u.test(label))) failed.push(JSON.stringify(text));
      if (/\[(?:\s*|` `)\]\([^\s()]+\)/.test(text)) emptyLabel++;
      if (labels(spans).length > 0) withLink++;
      // The source of a link that is none draws no link: the address that stands as its destination is no span of its own,
      // and the text reads as the six rules read it with no memory.
      if (/\[\s*\]\(<https:\/\/e>\)/.test(text)) addressAsDestination++;
      if (JSON.stringify(spans) !== JSON.stringify(model(text))) failed.push("model: " + JSON.stringify(text));
    }
    expect(failed).toEqual([]);
    // The texts drawn do hold what the test is about, and links with words beside them.
    expect([emptyLabel > 1_000, withLink > 1_000, addressAsDestination > 200]).toEqual([true, true, true]);
    // An address that stands as the destination of a link that is none is never a link: wherever one is drawn, a
    // label with words stands before it, or it is no destination at all.
    for (const text of ["x [](<https://e>) y", "![](<https://e>)", "**[ ](<https://e>)**", "[a](b) [](<https://e>)"])
      expect(JSON.stringify(parseInline(text)), text).not.toContain('"dest":"https://e"');
  });

  // W7's Task 15 (R23 extended; the markdown fixes' stated residue): a label
  // of format characters alone has nothing to read either. A character of
  // Unicode's category Cf draws no word: a zero-width space (U+200B), a word
  // joiner (U+2060), a byte order mark (U+FEFF), and those the link rule
  // refuses in a destination (links.ts), the marks that turn the direction
  // of the text among them. An anchor of such a label is one John can
  // neither see nor tap, and one the link rule refuses would be drawn as
  // nothing. So, each alone, together, and mixed with white space, such a
  // label makes no link, and the text stands as it was written, no character
  // of it lost; an address in angle brackets written as its destination is
  // no link either. With one character to read beside them the link stands.
  it("aLabelOfFormatCharactersAloneIsNoLink", () => {
    const formats = ["\u200B", "\u2060", "\uFEFF"];
    const labels = [
      ...formats, ...formats.map((one) => one + " "), ...formats.map((one) => " " + one), ...formats.map((one) => one + " " + one),
      "\u200B\u2060\uFEFF", " \u200B\t\u2060\u00A0\uFEFF\n", "\u00AD", "\u200D", "\u200E", "\u202E", "\u2066\u2069", "\u{E0041}",
    ];
    expect(labels).toHaveLength(20);
    for (const label of labels) {
      for (const text of ["[" + label + "](https://example.com)", "![" + label + "](https://example.com/x.png)", "[" + label + "](javascript:alert)",
                          "see [" + label + "](<https://a.example>) and ![" + label + "](<https://b.example>)"]) {
        expect(parseInline(text).map(written), JSON.stringify(text)).toEqual([T(text)]);
        expect(inlineText(parseInline(text)), JSON.stringify(text)).toBe(text);
        expect(JSON.stringify(parseInline(text)), JSON.stringify(text)).toBe(JSON.stringify(model(text)));
      }
      // Whatever marks stand about the format characters, a code span's and an emphasis's among them: no link.
      for (const text of ["[`" + label + "`](https://example.com)", "[*\u200B" + label + "\u200B*](https://example.com)", "**[" + label + "](https://example.com)**"]) {
        expect(JSON.stringify(parseInline(text)), JSON.stringify(text)).not.toContain('"type":"link"');
        expect(JSON.stringify(parseInline(text)), JSON.stringify(text)).toBe(JSON.stringify(model(text)));
      }
      // One character to read, and the link stands, its label as written.
      for (const read of ["a", "\u00E9", "\u4E2D", "1", "-", "\u{1F600}"]) {
        for (const whole of [label + read, read + label, label + read + label])
          expect(parseInline("[" + whole + "](https://example.com)").map(written), JSON.stringify(whole)).toEqual([L("https://example.com", T(whole))]);
      }
    }
    // A format character is no white space to the rest of the grammar: it is text like any other, and a link's label keeps it.
    expectSpans([
      ["a\u200Bb", [T("a\u200Bb")]],
      ["[a\u200Bb](https://example.com)", [L("https://example.com", T("a\u200Bb"))]],
      ["<https://example.com/\u200B>", [L("https://example.com/\u200B", T("https://example.com/\u200B"))]],
    ]);
  });

  it("the text a reader sees is each text's and each code span's, a link's children's among them", () => {
    expect(inlineText([])).toBe("");
    expect(inlineText(parseInline("use `ls -la` now"))).toBe("use ls -la now");
    expect(inlineText(parseInline("**bold *and em* inside**"))).toBe("bold and em inside");
    expect(inlineText(parseInline("[**bold** link](https://example.com), ![diagram](https://example.com/d.png)"))).toBe("bold link, diagram");
    expect(inlineText(parseInline("<https://example.com/x?y=1>"))).toBe("https://example.com/x?y=1");
    expect(inlineText(parseInline("\\*not em\\* <b>"))).toBe("*not em* <b>");
  });

  it("an escape is a backslash before one of the eleven marks, and nothing else", () => {
    expectSpans([
      ["\\\\ \\` \\* \\_ \\[ \\] \\( \\) \\< \\> \\!", [T("\\ ` * _ [ ] ( ) < > !")]],
      ["\\a \\1 \\# \\- \\. \\\n \\", [T("\\a \\1 \\# \\- \\. \\\n \\")]],
      ["\\\\*a*", [T("\\"), E(T("a"))]],
      ["\\`a`", [T("`a`")]],
      ["\\<https://example.com>", [T("<https://example.com>")]],
      ["\\![x](https://example.com)", [T("!"), L("https://example.com", T("x"))]],
    ]);
  });

  it("a code span closes on the next run of exactly as many backticks, counted in the text as written", () => {
    expectSpans([
      ["`a``b`", [C("a``b")]],
      ["``a`b", [T("``a`b")]],
      ["`a` `b`", [C("a"), T(" "), C("b")]],
      // No escape is read inside a code span: the backslash is the span's last character.
      ["`a\\` b`", [C("a\\"), T(" b`")]],
      // A run is as long as it is written, so the two backticks after the backslash close no run of one.
      ["`a\\``", [T("`a``")]],
      ["`  `", [C("  ")]],
      ["` `", [C(" ")]],
      ["`  a  `", [C(" a ")]],
      ["` a`", [C(" a")]],
      ["`` ` ``", [C("`")]],
      ["`<https://example.com>` `[x](https://example.com)` `\\*`", [C("<https://example.com>"), T(" "), C("[x](https://example.com)"), T(" "), C("\\*")]],
    ]);
  });

  it("an address in angle brackets is https, with no white space and no angle bracket in it", () => {
    expectSpans([
      ["<https://>", [T("<https://>")]],
      ["<https://a b>", [T("<https://a b>")]],
      ["<https://a<b>", [T("<https://a<b>")]],
      ["<https://a\u00a0b>", [T("<https://a\u00a0b>")]],
      ["<HTTPS://example.com>", [T("<HTTPS://example.com>")]],
      ["<javascript:alert(1)>", [T("<javascript:alert(1)>")]],
      ["<https://example.com", [T("<https://example.com")]],
      ["<https://a*b*c>", [L("https://a*b*c", T("https://a*b*c"))]],
      ["*<https://example.com>*", [E(L("https://example.com", T("https://example.com")))]],
    ]);
  });

  it("a link is a label whose brackets match, then at once a destination in parentheses", () => {
    expectSpans([
      ["[a] (https://example.com)", [T("[a] (https://example.com)")]],
      ["[a](https://example.com", [T("[a](https://example.com")]],
      ["[a](https://example.com\n)", [T("[a](https://example.com\n)")]],
      ["[a [b] c](https://example.com)", [L("https://example.com", T("a [b] c"))]],
      ["[a [b c](https://example.com)", [T("[a "), L("https://example.com", T("b c"))]],
      ["[a \\] b](https://example.com)", [L("https://example.com", T("a ] b"))]],
      ["[a `]` b](https://example.com)", [L("https://example.com", T("a "), C("]"), T(" b"))]],
      // A label with nothing to read makes no link (R23): the text stands as written, the `!` of an image too.
      ["[](https://example.com)", [T("[](https://example.com)")]],
      ["![](https://example.com/x.png)", [T("![](https://example.com/x.png)")]],
      ["![](http://example.com/x.png)", [T("![](http://example.com/x.png)")]],
      ["[ ](https://example.com)", [T("[ ](https://example.com)")]],
      ["[\u00a0\n](https://example.com)", [T("[\u00a0\n](https://example.com)")]],
      ["[` `](https://example.com)", [T("["), C(" "), T("](https://example.com)")]],
      // A label of code alone has words to read, and is a link (the residual round's C6).
      ["[`ls`](https://example.com)", [L("https://example.com", C("ls"))]],
      ["[` ls `](https://example.com)", [L("https://example.com", C("ls"))]],
      // The source of a link that is none draws no link either (C6, on R23): an address in angle brackets that
      // stands as its destination is text, in an emphasis there too. An address after it is a link as anywhere.
      ["[](<https://a.example>)", [T("[](<https://a.example>)")]],
      ["![](<https://a.example>)", [T("![](<https://a.example>)")]],
      ["[ ](<https://a.example>)", [T("[ ](<https://a.example>)")]],
      ["[` `](<https://a.example>)", [T("["), C(" "), T("](<https://a.example>)")]],
      ["[](*<https://a.example>*)", [T("[]("), E(T("<https://a.example>")), T(")")]],
      ["[](<https://a)b>", [T("[](<https://a)b>")]],
      ["[](<https://a.example>) <https://b.example>", [T("[](<https://a.example>) "), L("https://b.example", T("https://b.example"))]],
      ["[](*a) <https://b.example> c*", [T("[]("), E(T("a) "), L("https://b.example", T("https://b.example")), T(" c"))]],
      ["*[](<https://a.example>)* <https://b.example>", [E(T("[](<https://a.example>)")), T(" "), L("https://b.example", T("https://b.example"))]],
      ["a [](b) [c](d) ![](e)", [T("a [](b) "), L("d", T("c")), T(" ![](e)")]],
      ["[[](a)](b)", [L("b", T("[](a)"))]],
      ["*[](a)*", [E(T("[](a)"))]],
      ["[.](https://example.com)", [L("https://example.com", T("."))]],
      ["[\\ ](https://example.com)", [L("https://example.com", T("\\ "))]],
      ["[a](b)c)", [L("b", T("a")), T("c)")]],
      // Rule 4 is off in the whole of a label, in its strong and its emphasis too.
      ["[**[a](https://a.example)**](https://b.example)", [L("https://b.example", S(T("[a](https://a.example)")))]],
      ["[![a](https://a.example)](https://b.example)", [L("https://b.example", T("![a](https://a.example)"))]],
      // And rule 3 with it (R22): an address in angle brackets there is text of the label, brackets and all, and no
      // second link; what it holds is read as any text of the label is.
      ["[see <https://a.example>](https://b.example)", [L("https://b.example", T("see <https://a.example>"))]],
      ["[*see <https://a.example>*](https://b.example)", [L("https://b.example", E(T("see <https://a.example>")))]],
      ["[__a__ **<https://a.example> b**](https://b.example)", [L("https://b.example", S(T("a")), T(" "), S(T("<https://a.example> b")))]],
      ["[<https://a.example>](https://b.example)", [L("https://b.example", T("<https://a.example>"))]],
      ["[a <https://x*y*z> `<https://c.example>`](https://b.example)", [L("https://b.example", T("a <https://x"), E(T("y")), T("z> "), C("<https://c.example>"))]],
      // Outside a label it is a link still, before one and after one.
      ["<https://a.example> [b](https://b.example) <https://c.example>",
       [L("https://a.example", T("https://a.example")), T(" "), L("https://b.example", T("b")), T(" "), L("https://c.example", T("https://c.example"))]],
      ["!", [T("!")]],
      ["![a]", [T("![a]")]],
      ["a!!![b](c)", [T("a!!"), L("c", T("b"))]],
      ["*[a](b)*", [E(L("b", T("a")))]],
      // A destination and an address hold their backticks, and the label's `]` is looked for by rules 1 and 2 alone.
      ["[a](x`y) `z`", [L("x`y", T("a")), T(" "), C("z")]],
      ["<https://a`b> [x `c` y](https://z)", [L("https://a`b", T("https://a`b")), T(" "), L("https://z", T("x "), C("c"), T(" y"))]],
      ["[a <https://x]y>](https://z)", [T("[a "), L("https://x]y", T("https://x]y")), T("](https://z)")]],
    ]);
  });

  it("a run opens before a character that is no white space and closes after one, and an underscore not against a letter or digit", () => {
    expectSpans([
      ["* a*", [T("* a*")]],
      ["*a *", [T("*a *")]],
      ["*a\n*", [T("*a\n*")]],
      ["*a\u00a0*", [T("*a\u00a0*")]],
      ["**a*", [T("**a*")]],
      ["*a**", [T("*a**")]],
      ["****", [T("****")]],
      ["a_b_", [T("a_b_")]],
      ["_a_b", [T("_a_b")]],
      ["1_a_", [T("1_a_")]],
      ["\u00e9_a_", [T("\u00e9_a_")]],
      ["_a_\u00e9", [T("_a_\u00e9")]],
      ["(_a_)", [T("("), E(T("a")), T(")")]],
      ["a*b*c", [T("a"), E(T("b")), T("c")]],
      ["*a \\* b*", [E(T("a * b"))]],
      ["*a `*` b*", [E(T("a "), C("*"), T(" b"))]],
      ["\\**a*", [T("*"), E(T("a"))]],
      ["*\\**", [E(T("*"))]],
      ["_*a*_", [E(E(T("a")))]],
      ["**a** **b**", [S(T("a")), T(" "), S(T("b"))]],
      ["*a [b*](https://example.com) c*", [E(T("a [b")), T("](https://example.com) c*")]],
      ["\u{1F642}_a_ *\u{1F642}*", [T("\u{1F642}"), E(T("a")), T(" "), E(T("\u{1F642}"))]],
      // A letter outside the Basic Multilingual Plane is a letter, on either side.
      ["\u{20000}_a_", [T("\u{20000}_a_")]],
      ["_a_\u{20000}", [T("_a_\u{20000}")]],
    ]);
  });

  it("strongEmphasisAndLabelsNestEightDeepAndDeeperTheirMarksAreText", () => {
    expect(INLINE_DEPTH).toBe(8);
    expect(parseInline(nested(2)).map(written)).toEqual([E(T("a "), L("https://x``y", T("https://x``y")), T(" "),
                                                             E(T("a "), L("https://x`y", T("https://x`y")), T(" z `c")), T(" ``c"))]);
    for (const levels of [1, 5, INLINE_DEPTH]) expect(emphasisDeep(parseInline(nested(levels))), String(levels)).toBe(levels);
    const deeper = parseInline(nested(INLINE_DEPTH + 1));
    expect(emphasisDeep(deeper)).toBe(INLINE_DEPTH);
    expect(seen(deeper, 0, { wrong: [], gone: 0, maybe: 0 }).wrong).toEqual([]);
    // The ninth level's stars are text, and its address in angle brackets is still an address.
    let innermost: readonly InlineSpan[] = deeper;
    for (let level = 0; level < INLINE_DEPTH; level++) {
      const inner = innermost.find((span) => span.type === "em");
      innermost = inner !== undefined && inner.type === "em" ? inner.children : [];
    }
    expect(innermost.map(written)).toEqual([T("a "), L("https://x``y", T("https://x``y")), T(" *a "), L("https://x`y", T("https://x`y")), T(" z `c* ``c")]);
    expect(inlineText(deeper)).toContain("*a https://x`y z `c*");
    // A label is one level too: under eight emphases there is no ninth container but that address.
    expect(seen(parseInline(nested(INLINE_DEPTH).replace("z", "[b](https://example.com)")), 0, { wrong: [], gone: 0, maybe: 0 }).wrong).toEqual([]);
    expect(inlineText(parseInline(nested(INLINE_DEPTH).replace("z", "[b](https://example.com)")))).toContain("[b](https://example.com)");
    expect(inlineText(parseInline(nested(INLINE_DEPTH - 1).replace("z", "[b](https://example.com)")))).not.toContain("[b]");
  });

  it("searches that fail are remembered, whatever the marks and however they lie", () => {
    const units = ["[a ", "]a ", "[a](", "[a](b ", "*a **b _c __d ", "![", "<https://a ", "<https://a`> [ ", "`a ``b ```c ", "[[[[", "]]]]", "\\[\\*", "_a* *b_ ",
                   "[](b) ", "![ ](b)", "![` `](b", "[<https://a>](b) "];
    for (const unit of units) {
      const text = unit.repeat(FOLD);
      expect(inlineText(parseInline(text)).length, unit).toBeLessThanOrEqual(text.length);
      growth((fold) => unit.repeat(fold), unit);
    }
    // A label with nothing to read is read for its one `[` and then as the text it is, however long it is: here
    // each of three is 20,000 code spans of one space, and what is shown is the text less their backticks.
    const blanks = (fold: number): string => ("![" + " ` ` ".repeat(fold) + "](b)").repeat(3);
    const blank = blanks(FOLD);
    expect(inlineText(parseInline(blank)).length).toBe(blank.length - 3 * 2 * FOLD);
    growth(blanks, "three labels with nothing to read");
    // What one search found is told to another only from a place both stand on. Here the first star's search reads
    // the backticks as code and finds no closer; the second's begins inside that code, once the address has taken
    // the backtick that opened it, and comes to the first's places only at the `d`; and the third's begins on the
    // second's. None has a closer.
    expect(parseInline("*a <https://x`> *b *c `d").map(written)).toEqual([T("*a "), L("https://x`", T("https://x`")), T(" *b *c `d")]);
    // And here the first bracket's search matches `[r]` and never sees the `[` before `q`, which is read as code;
    // that bracket's own search passes `[r]` by its match and takes the `]` after `z`, which no `(` follows.
    expect(parseInline("[x <https://y`> [q` [r](v) z] w").map(written)).toEqual([T("[x "), L("https://y`", T("https://y`")), T(" [q` "), L("v", T("r")), T(" z] w")]);
    // Brackets that all match, and none a link; and a label as long as the text.
    const brackets = "[".repeat(20_000) + "a" + "]".repeat(20_000);
    expect(parseInline(brackets).map(written)).toEqual([T(brackets)]);
    expect(parseInline(brackets + "(https://example.com)").map(written)).toEqual([L("https://example.com", T(brackets.slice(1, -1)))]);
  }, TIMED_CASE_MS);
});
