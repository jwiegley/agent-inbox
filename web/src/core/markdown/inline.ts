// The inline Markdown of a block's text, read to a typed tree of spans (P3,
// E14): code spans, strong, emphasis, links, addresses in angle brackets and
// backslash escapes, and nothing else. There is no Swift source to carry:
// natively this was Apple's parser (MarkdownBlocks.swift:73-85). The grammar
// is this file's own, and its table of vectors is test/fixtures/inline.json.
//
// Nothing here makes an element or judges an address. Markup in the text is
// text: a `<script>` is the characters of a text span, and an entity is its
// characters. The tree holds no type but the five of InlineSpan. A link's
// `dest` is whatever the text wrote, a `javascript:` address included; the
// one rule on where a link may go is linkTarget's (links.ts), which the
// screen asks before it draws any link, and a link that rule refuses is
// drawn as its text, which inlineText gives of its children.
//
// The grammar. A text is read from left to right, and at each place the
// first of these that applies is taken:
//
// 1. Escape. A backslash before one of \ ` * _ [ ] ( ) < > ! gives that
//    character as text. Any other backslash is text.
// 2. Code. A run of n backticks opens a code span when a later run of
//    exactly n backticks stands in the same text. The span's text is what
//    lies between, verbatim, less one space at each end when it has one at
//    both and is not all spaces. With no such run the backticks are text.
//    A later run is counted as the text writes it, whatever stands before
//    it: no escape is read inside a code span.
// 3. Address. `<`, the eight characters `https://`, one or more characters
//    none of which is white space, `<` or `>`, then `>`: a link whose
//    `dest` and whose one text child are the address. Any other `<` is text,
//    and so is every `<` of a label (rule 4).
// 4. Link. `[`, a label up to the `]` that matches it, then at once `(`, a
//    destination of one or more characters with no white space and no `(`,
//    and `)`. The link's children are the label, read by this grammar with
//    rules 3 and 4 off: no link stands inside a link, in a label's strong
//    and emphasis either. An address in angle brackets there is text of the
//    label, brackets and all, and what it holds is read as any text of the
//    label is: were it a link, the words of one link would open another. A
//    label with nothing to read, whose spans hold no character or none but
//    white space and format characters (Unicode's category Cf: a zero-width
//    space, a word joiner, a byte order mark and the like, which draw no
//    word), makes no link: an anchor needs words to be tapped, and a
//    link that the link rule refuses is drawn as its label alone, which
//    would be nothing. A `!` directly before a link is dropped: an image is
//    a link, and is never fetched. Anything else leaves the `[`, and the
//    `!`, as text, so an image written with no words for it stands as it
//    was written. And the source of a link that is none for its label draws
//    no link either: from its `[`, or the `!` before it, to the `)` that ends
//    its destination, rule 3 is off, in a strong or an emphasis that opens
//    there too, so that an address in angle brackets written as its
//    destination is text.
// 5. Strong and emphasis. A run of `*`, or of `_`, of length 2 is the strong
//    delimiter and of length 1 the emphasis delimiter; a longer run is text.
//    A run opens when a character that is not white space follows it and,
//    for `_`, when no letter or digit stands before it. Its closer is the
//    next run of the same character and length that a character that is not
//    white space precedes and that, for `_`, no letter or digit follows.
//    With no closer the run is text. The content is read by this grammar.
//    (A run is as long as it can be, so no closer touches its opener, and
//    the content between them is never empty.)
// 6. Everything else is text. Adjacent text is one span, and a text of no
//    characters is no span at all. There is no HTML, no entity, no syntax
//    for a line break, no bare address made a link, no reference and no
//    footnote.
//
// The search for a label's `]` and the search for a closer read the text
// they pass by rules 1 and 2 alone: an escape and a code span are passed
// over, a run of `*` or `_` is one place, and every other character is one.
// Brackets count while a `]` is looked for. What the search passes is read
// again, as a text of its own, once it is a label or a content; so a mark
// that the search took for code may be a mark there, where an address of
// rule 3 has taken the backticks that opened that code.
//
// Strong, emphasis and labels nest at most INLINE_DEPTH deep; deeper, their
// marks are text. An address of rule 3 is read at any depth outside a label
// and outside the source of a link that is none for its label: it holds one
// text and nothing is read inside it.
//
// White space is Unicode's (White_Space), a format character is one of its
// category Cf, a letter is \p{L} and a digit \p{Nd}. A format character is
// no white space to any rule: only a label's words are judged by it. Every
// mark is a character of ASCII, and a string is read here by its UTF-16
// units, which is the same reading as by code point: a unit that equals a
// mark is that code point. The characters about a run, which are judged for
// what they are, are taken whole, a pair of surrogates as one.
//
// Time. Each search remembers what it found, for every place it passed (the
// maps of Reader below), and a text is read again only as a label or a
// content, at most INLINE_DEPTH times. So a text of marks with no closers is
// read in time linear in its length, but for the logarithm of a search among
// the runs of backticks.

// One span of a text's inline Markdown.
// - text: characters as they are shown, the escapes read.
// - code: what stood between the backticks, verbatim.
// - strong, em: their content's spans.
// - link: `dest` is the destination as the text wrote it, unjudged, and the
//   children are the label's spans, none of them a link at any depth and
//   one of them at least with a character that is neither white space nor a
//   format character; an address in angle brackets has itself for its one
//   text child.
export type InlineSpan =
  | { type: "text"; text: string }
  | { type: "code"; text: string }
  | { type: "strong"; children: InlineSpan[] }
  | { type: "em"; children: InlineSpan[] }
  | { type: "link"; dest: string; children: InlineSpan[] };

// How deep strong, emphasis and labels nest.
export const INLINE_DEPTH = 8;

// The spans of `text`, in order: `[]` for a text of no characters.
export function parseInline(text: string): InlineSpan[] {
  return new Reader(text, 0, true, 0).read();
}

// The text a reader sees: each text and code span's text, and those of the
// children of strong, emphasis and links, in order. It is what a link that
// the link rule refuses is drawn as.
export function inlineText(spans: readonly InlineSpan[]): string {
  let text = "";
  for (const span of spans) text += span.type === "text" || span.type === "code" ? span.text : inlineText(span.children);
  return text;
}

// The characters a backslash escapes.
const ESCAPABLE = "\\`*_[]()<>!";
// What an address in angle brackets begins with.
const ADDRESS_OPENS = "<https://";
const WHITE_SPACE = /\p{White_Space}/u;
// A character to read: any that is neither white space nor a format character (Cf), which draws no word.
const TO_READ = /[^\p{White_Space}\p{Cf}]/u;
const LETTER_OR_DIGIT = /[\p{L}\p{Nd}]/u;

// The character that begins at `at`, a pair of surrogates being one; none at the text's end.
function characterAt(text: string, at: number): string {
  const point = text.codePointAt(at);
  return point === undefined ? "" : String.fromCodePoint(point);
}

// The character that ends just before `at`, a pair of surrogates being one; none at the text's start.
function characterBefore(text: string, at: number): string {
  if (at >= 2) {
    const pair = characterAt(text, at - 2);
    if (pair.length === 2) return pair;
  }
  return text.charAt(at - 1);
}

// Where the run of the character at `at` ends: the first place after it that holds another, or the text's end.
function runEnd(text: string, at: number): number {
  const character = text[at];
  let end = at + 1;
  while (end < text.length && text[end] === character) end++;
  return end;
}

// A code span's text, from what stood between its backticks.
function codeText(between: string): string {
  const padded = between.startsWith(" ") && between.endsWith(" ") && /[^ ]/.test(between);
  return padded ? between.slice(1, -1) : between;
}

// Reads one text: the whole of what parseInline was given, or a label or a
// content inside it.
//
// A place is an index of the text where something begins. A search goes from
// place to place by `#after`, and what it finds from a place depends on that
// place alone; so each answer is kept for every place the search passed, and
// two searches that come to one place share what follows it. An answer that
// is the text's length means that there is none.
class Reader {
  readonly #text: string;
  // How many strong, emphasis and labels stand around this text.
  readonly #depth: number;
  // Whether rules 3 and 4 are on: off in a label, and in everything inside one.
  readonly #links: boolean;
  // The place before which rule 3 is off: just past the source of the last
  // link that rule 4 found to be none for its label, 0 while there is none.
  // The text is read from left to right, so one place says it.
  #addressesFrom: number;
  readonly #spans: InlineSpan[] = [];
  // The text read since the last span, which is one text span when the next begins.
  #pending = "";
  // Where each run of backticks of the text begins, as the text writes them, by the run's length and in order.
  #ticks: Map<number, number[]> | null = null;
  // From a place: the first place at or after it that holds `[` or `]`.
  readonly #brackets = new Map<number, number>();
  // From a `[`: the `]` that matches it.
  readonly #matches = new Map<number, number>();
  // Each `]` that was asked for the destination after it and has none.
  readonly #bare = new Set<number>();
  // By delimiter (`*`, `**`, `_`, `__`), from a place: the first place at or after it where a run of it closes.
  readonly #closers = new Map<string, Map<number, number>>();

  // `addressesFrom` is the place of this text before which rule 3 is off, for
  // a content that begins inside the source of a link that is none.
  constructor(text: string, depth: number, links: boolean, addressesFrom: number) {
    this.#text = text;
    this.#depth = depth;
    this.#links = links;
    this.#addressesFrom = addressesFrom;
  }

  read(): InlineSpan[] {
    let at = 0;
    while (at < this.#text.length)
      at = this.#escape(at) ?? this.#code(at) ?? this.#address(at) ?? this.#link(at) ?? this.#emphasis(at) ?? this.#character(at);
    this.#closeText();
    return this.#spans;
  }

  // Each rule reads what begins at `at` and gives the place after it, or
  // `null` when the rule says nothing of that place.

  // Rule 1: any backslash.
  #escape(at: number): number | null {
    if (this.#text[at] !== "\\") return null;
    if (!this.#escapes(at)) return this.#character(at);
    this.#pending += this.#text.charAt(at + 1);
    return at + 2;
  }

  // Rule 2: any run of backticks.
  #code(at: number): number | null {
    const text = this.#text;
    if (text[at] !== "`") return null;
    const end = runEnd(text, at);
    const close = this.#closingTicks(end - at, end);
    if (close < 0) {
      this.#pending += text.slice(at, end);
      return end;
    }
    this.#add({ type: "code", text: codeText(text.slice(end, close)) });
    return close + (end - at);
  }

  // Rule 3: a `<` that begins an address, outside a label and outside the source of a link that is none.
  #address(at: number): number | null {
    const text = this.#text;
    if (!this.#links || at < this.#addressesFrom || !text.startsWith(ADDRESS_OPENS, at)) return null;
    const start = at + ADDRESS_OPENS.length;
    let end = start;
    while (end < text.length && text[end] !== "<" && text[end] !== ">" && !WHITE_SPACE.test(text.charAt(end))) end++;
    if (end === start || text[end] !== ">") return null;
    const dest = text.slice(at + 1, end);
    this.#add({ type: "link", dest, children: [{ type: "text", text: dest }] });
    return end + 1;
  }

  // Rule 4: a `[` that begins a link, or the `!` before one.
  #link(at: number): number | null {
    const text = this.#text;
    if (!this.#links || this.#depth >= INLINE_DEPTH) return null;
    const open = text[at] === "!" ? at + 1 : at;
    if (text[open] !== "[") return null;
    const close = this.#matching(open);
    if (close >= text.length) return null;
    const end = this.#destinationEnd(close);
    if (end < 0) return null;
    const children = new Reader(text.slice(open + 1, close), this.#depth + 1, false, 0).read();
    // A label with nothing to read holds no bracket, so it is read here for this `[` alone: twice where a `!`
    // stands before it, at the `!` and at the `[`. Its source, up to the `)`, is read on as text is, with rule 3 off.
    if (!TO_READ.test(inlineText(children))) {
      this.#addressesFrom = Math.max(this.#addressesFrom, end + 1);
      return null;
    }
    this.#add({ type: "link", dest: text.slice(close + 2, end), children });
    return end + 1;
  }

  // Rule 5: any run of `*` or of `_`.
  #emphasis(at: number): number | null {
    const text = this.#text;
    const mark = text[at];
    if (mark !== "*" && mark !== "_") return null;
    const end = runEnd(text, at);
    const length = end - at;
    if (length <= 2 && this.#depth < INLINE_DEPTH && this.#opens(mark, at, end)) {
      const close = this.#closer(mark, length, end);
      if (close < text.length) {
        const inside = new Reader(text.slice(end, close), this.#depth + 1, this.#links, Math.max(0, this.#addressesFrom - end));
        this.#add({ type: length === 2 ? "strong" : "em", children: inside.read() });
        return close + length;
      }
    }
    this.#pending += text.slice(at, end);
    return end;
  }

  // Rule 6: the one character at `at`, as text.
  #character(at: number): number {
    this.#pending += this.#text.charAt(at);
    return at + 1;
  }

  #add(span: InlineSpan): void {
    this.#closeText();
    this.#spans.push(span);
  }

  #closeText(): void {
    if (this.#pending === "") return;
    this.#spans.push({ type: "text", text: this.#pending });
    this.#pending = "";
  }

  // Whether the backslash at `at` escapes the character after it.
  #escapes(at: number): boolean {
    return at + 1 < this.#text.length && ESCAPABLE.includes(this.#text.charAt(at + 1));
  }

  // Where the run of exactly `length` backticks begins that closes a run ending at `from`: the first at or after it, or -1.
  #closingTicks(length: number, from: number): number {
    if (this.#ticks === null) {
      this.#ticks = new Map();
      for (let at = this.#text.indexOf("`"); at >= 0; ) {
        const end = runEnd(this.#text, at);
        const starts = this.#ticks.get(end - at);
        if (starts === undefined) this.#ticks.set(end - at, [at]);
        else starts.push(at);
        at = this.#text.indexOf("`", end);
      }
    }
    const starts = this.#ticks.get(length) ?? [];
    let low = 0;
    let high = starts.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((starts[middle] ?? 0) < from) low = middle + 1;
      else high = middle;
    }
    return starts[low] ?? -1;
  }

  // Where a search stands next after the place `at`: past an escape, past a
  // code span, past a run of backticks that opens none and past a run of `*`
  // or `_`, each as rules 1, 2 and 5 take it, and else past one character.
  #after(at: number): number {
    const text = this.#text;
    const character = text[at];
    if (character === "\\") return this.#escapes(at) ? at + 2 : at + 1;
    if (character === "`") {
      const end = runEnd(text, at);
      const close = this.#closingTicks(end - at, end);
      return close < 0 ? end : close + (end - at);
    }
    return character === "*" || character === "_" ? runEnd(text, at) : at + 1;
  }

  // The first place at or after `from`, of those a search stands on, where
  // `holds`; the text's length when there is none. `found` is what this
  // search has found before, which it is asked first and told afterwards for
  // every place passed: what is found from a place is found from each place
  // before it that leads there.
  #first(found: Map<number, number>, from: number, holds: (place: number) => boolean): number {
    const end = this.#text.length;
    let at = from;
    while (at < end && !found.has(at) && !holds(at)) at = this.#after(at);
    const place = at >= end ? end : found.get(at) ?? at;
    for (let passed = from; passed < at; passed = this.#after(passed)) found.set(passed, place);
    return place;
  }

  // The `]` that matches the `[` at `open`, brackets counting; the text's
  // length when none does. The brackets met on the way are matched too, and
  // each match is kept: a `[` left open when the text ends has no match, and
  // then nor has any that was open around it. A `[` matched before is passed
  // with all that stands inside it, and one that had no match takes the
  // search to the text's end by the same step.
  #matching(open: number): number {
    const text = this.#text;
    const none = text.length;
    const bracket = (from: number): number => this.#first(this.#brackets, from, (place) => text[place] === "[" || text[place] === "]");
    const waiting: number[] = [];
    let at = open;
    do {
      const match = at < none && text[at] === "[" ? this.#matches.get(at) : undefined;
      if (at >= none) {
        for (const left of waiting) this.#matches.set(left, none);
        waiting.length = 0;
      } else if (text[at] === "]") {
        const last = waiting.pop();
        if (last !== undefined) this.#matches.set(last, at);
        if (waiting.length > 0) at = bracket(at + 1);
      } else if (match !== undefined) {
        // A `[` matched before, with all that stands inside it.
        if (waiting.length === 0) return match;
        at = bracket(match + 1);
      } else {
        waiting.push(at);
        at = bracket(at + 1);
      }
    } while (waiting.length > 0);
    return this.#matches.get(open) ?? none;
  }

  // The `)` that ends the destination after the `]` at `close`: `(` at once, one or more characters with no white
  // space and no `(`, and `)`. -1 when that is not what follows.
  #destinationEnd(close: number): number {
    if (this.#bare.has(close)) return -1;
    const text = this.#text;
    const start = close + 2;
    let end = start;
    if (text[close + 1] === "(") while (end < text.length && text[end] !== "(" && text[end] !== ")" && !WHITE_SPACE.test(text.charAt(end))) end++;
    if (end > start && text[end] === ")") return end;
    this.#bare.add(close);
    return -1;
  }

  // Whether the run of `mark` from `at` up to `end` opens: a character that is not white space follows it and, for
  // `_`, no letter or digit stands before it.
  #opens(mark: string, at: number, end: number): boolean {
    const follows = characterAt(this.#text, end);
    if (follows === "" || WHITE_SPACE.test(follows)) return false;
    return mark !== "_" || !LETTER_OR_DIGIT.test(characterBefore(this.#text, at));
  }

  // Where the closer begins of a run of `length` of `mark` that ends at `from`: the next run of the same character
  // and length that a character that is not white space precedes and, for `_`, no letter or digit follows. The
  // text's length when there is none.
  #closer(mark: string, length: number, from: number): number {
    const text = this.#text;
    const delimiter = mark.repeat(length);
    let found = this.#closers.get(delimiter);
    if (found === undefined) {
      found = new Map();
      this.#closers.set(delimiter, found);
    }
    return this.#first(found, from, (place) => {
      if (text[place] !== mark) return false;
      const end = runEnd(text, place);
      if (end - place !== length || WHITE_SPACE.test(characterBefore(text, place))) return false;
      return mark !== "_" || !LETTER_OR_DIGIT.test(characterAt(text, end));
    });
  }
}
