// An item's context, and any other text whose format is `markdown`, read to
// a typed tree of blocks (P3; the system design's S6.2). MarkdownBlocks.swift
// carried, rule for rule: its `parse` and the block half of its `folded`.
//
// Nothing here makes an element. Markup in the text is text: a `<script>` is
// the characters of a paragraph, and the tree holds no type but the seven of
// MarkdownBlock, each with its text as a string for the screen to set as
// text. A block's text is its inline Markdown, which inline.ts reads; the
// mark that made it the block it is (a heading's `#`, a bullet's `- `, a
// quote's `>`, the fences, a table's `|`s and the rule under its header) has
// been taken out of it.
//
// This reads the few blocks the item screen draws and nothing deeper: no
// nested lists, no indented code, no setext headings, no links by reference.
// A line is read for its mark only from its first character, a fence's and
// the rule under a table's header apart, so an indented bullet is a line of
// the block above it, and the whitespace it keeps shows as it was written.
//
// A mark is read by code point. Every mark is a character of ASCII, and a
// string is read here by its UTF-16 units, which is the same reading: a unit
// that equals a mark is that code point, since no half of a surrogate pair
// equals one. So a combining mark after a space does not hide the space, and
// a character outside the Basic Multilingual Plane is never taken apart.

// One block of a Markdown text.
// - paragraph: its lines, joined with LF, as they were written.
// - heading: `level` is the number of `#`, 1 to 6.
// - code: what lies between the fences, verbatim: no line of it is read as
//   Markdown, and the info string after the opening fence (the language) is
//   dropped.
// - bullet: one item of a list. A numbered one keeps its marker in the text,
//   `1. two`.
// - table: the cells of the header's line and of each row under it, each
//   cell its inline Markdown, as a paragraph's text is. Every row has as many
//   cells as the header.
export type MarkdownBlock =
  | { type: "paragraph"; text: string }
  | { type: "heading"; level: number; text: string }
  | { type: "code"; text: string }
  | { type: "bullet"; text: string }
  | { type: "quote"; text: string }
  | { type: "rule" }
  | { type: "table"; header: string[]; rows: string[][] };

// The blocks of `text`, in order.
//
// Lines end at LF, which is the only line ending the gateway sends (C0.4),
// and a last LF ends the last line without starting another: CR, U+0085,
// U+2028 and U+2029 are characters of their line. A line is blank when it
// holds nothing but spaces and tabs. Each rule below is the first that
// applies to a line:
// - Inside fenced code every line is code, until the closing fence or the
//   end of the text. A fence is three or more backticks or tildes, indented
//   or not, and the opening one's info string may not hold a backtick; the
//   closing fence is the same character, at least as many of it, and nothing
//   else. The code is kept verbatim, joined with LF.
// - A blank line ends the paragraph, bullet, quote or table it falls in.
// - `#` to `######`, then a space: a heading, the marker and the spaces
//   after it dropped. More than six `#`, or none after them, is text.
// - Three or more `-`, or three or more `*`, and nothing else but trailing
//   spaces: a rule.
// - `- ` or `* ` (the marker and the spaces after it dropped), or digits,
//   `.` and a space (the whole line kept): a bullet.
// - Only `|`, `-`, `:` and spaces, a `-` among them, while the line directly
//   above began with `|`, was read as text and has a cell: the rule of a
//   table, whose header is that line above. The header leaves the paragraph,
//   bullet or quote it had joined: what stood above it in that block stays
//   that block, and a block left with no line is no block. Each line after
//   the rule that begins with `|` is a row, and any other line ends the
//   table and is read by these rules. A line's cells are the texts between
//   its `|`s, each trimmed of spaces and tabs: what stands before the first
//   `|` is no cell, and nor is what stands after the last when it is blank.
//   A `\|` divides nothing and reads as a `|` inside its cell, as GFM has
//   it, in a code span too; a backslash before any other character escapes
//   that one, so the `|` after `\\` divides. A row with fewer cells than the
//   header is padded with empty ones. One with more keeps them: its last
//   cell is the line as written from where that cell begins, the `|`s and
//   every `\|` in it as they stand, so that no word of a row is dropped. A
//   `|` line with no such rule under it is text; so is the line under a
//   header that has no cell, a `|` alone, which opens no table.
// - `>`, and one space after it if there is one: a quote. Consecutive quote
//   lines are one quote, joined with LF.
// - Any other line is text: it joins the paragraph, bullet or quote that is
//   open, as a line after a bullet's first does, and else starts a
//   paragraph. The lines of a block are joined with LF.
//
// A heading, a rule, a fence, a bullet and a table end the block that is
// open without a blank line, and so does a quote unless the open block is a
// quote. No character of the text is dropped other than the marks above,
// blank lines, the info string of a fence and, of a table, the line of its
// rule, the `|`s that divide its cells, the spaces and tabs about a cell and
// the backslash of a `\|`; and none is changed.
export function parseBlocks(text: string): MarkdownBlock[] {
  const lines = text.split("\n");
  // What follows the last LF is no line: the split gives an empty one there, and for no text at all.
  if (lines[lines.length - 1] === "") lines.pop();
  const parser = new Parser();
  for (const line of lines) parser.read(line);
  return parser.finish();
}

// One line of a folded text: its `text`, which holds no line feed, and
// whether it is a fenced block's (`code`). A line of code is drawn as it
// stands and never read as Markdown; every other line is drawn with its
// inline Markdown read (inline.ts), as MarkdownBlocks.folded renders it.
export interface FoldedLine { text: string; code: boolean }

// A text's blocks run together as the lines of one text, for a folded chat
// message (the system design's S7.2), whose first lines alone are drawn: the
// blocks of `text` in order, each beginning a line of its own; a paragraph's,
// a heading's and a quote's lines as written; a bullet's after its dot and a
// space; a fenced block's as written, each marked as code; a rule left out; a
// table's header and rows each on a line of their own, a line's cells joined
// by ` | `. No line holds a line feed, and joined with LF the lines' texts are
// the text MarkdownBlocks.folded runs together, before its inline Markdown is
// rendered. The Swift renders a block's inline Markdown whole, and a table's
// cell by cell; here a line is what is drawn, so a mark that opens in one
// line of a block and closes in the next, or in one cell and the next, reads
// by the line. A block's lines are added one at a time: a block may hold
// more lines than a function takes arguments.
export function foldedLines(text: string): FoldedLine[] {
  const lines: FoldedLine[] = [];
  for (const block of parseBlocks(text)) {
    switch (block.type) {
      case "paragraph":
      case "heading":
      case "quote":
        for (const line of block.text.split("\n")) lines.push({ text: line, code: false });
        break;
      case "code":
        for (const line of block.text.split("\n")) lines.push({ text: line, code: true });
        break;
      case "bullet":
        for (const line of (FOLDED_BULLET + block.text).split("\n")) lines.push({ text: line, code: false });
        break;
      case "rule":
        break;
      case "table":
        for (const cells of [block.header, ...block.rows]) lines.push({ text: cells.join(FOLDED_CELLS), code: false });
        break;
    }
  }
  return lines;
}

// What stands before a folded bullet's text: U+2022 and a space.
const FOLDED_BULLET = "\u2022 ";

// What stands between two cells of a folded table's line.
const FOLDED_CELLS = " | ";

// What a line of text adds to.
type RunKind = "paragraph" | "bullet" | "quote";

// An open fence: its character and how many of it opened it.
interface Fence { character: string; length: number }

// Assembles the blocks from the lines, one at a time.
class Parser {
  readonly #blocks: MarkdownBlock[] = [];
  // The paragraph, bullet or quote that goes on until a blank line or another block ends it.
  #run: { kind: RunKind; lines: string[] } | null = null;
  #code: { fence: Fence; lines: string[] } | null = null;
  // The table that takes rows until a line that does not begin with `|`.
  #table: { header: string[]; rows: string[][] } | null = null;
  // The line directly above the one being read, when it began with `|` and
  // was read as text: the last line of the run, and the header of a table if
  // the line under it is a table's rule.
  #pipeLineAbove: string | null = null;

  read(line: string): void {
    const above = this.#pipeLineAbove;
    this.#pipeLineAbove = null;
    if (this.#table !== null) {
      if (line.startsWith("|")) {
        this.#table.rows.push(rowCells(line, this.#table.header.length));
        return;
      }
      this.#closeTable();
    }
    if (this.#code !== null) {
      if (closes(this.#code.fence, line)) this.#closeCode();
      else this.#code.lines.push(line);
      return;
    }
    const fence = opening(line);
    if (fence !== null) {
      this.#closeRun();
      this.#code = { fence, lines: [] };
      return;
    }
    if (isBlank(line)) {
      this.#closeRun();
      return;
    }
    const head = heading(line);
    if (head !== null) {
      this.#closeRun();
      this.#blocks.push({ type: "heading", level: head.level, text: head.text });
      return;
    }
    if (isRule(line)) {
      this.#closeRun();
      this.#blocks.push({ type: "rule" });
      return;
    }
    const item = bullet(line);
    if (item !== null) {
      this.#closeRun();
      this.#run = { kind: "bullet", lines: [item] };
      return;
    }
    const header = above !== null && isTableRule(line) ? headerCells(above) : null;
    if (header !== null) {
      // The header is the run's last line: it leaves the run, and what is left of the run, if anything, is a block.
      this.#run?.lines.pop();
      if (this.#run?.lines.length === 0) this.#run = null;
      this.#closeRun();
      this.#table = { header, rows: [] };
      return;
    }
    const quoted = quote(line);
    if (quoted !== null) {
      if (this.#run?.kind === "quote") {
        this.#run.lines.push(quoted);
      } else {
        this.#closeRun();
        this.#run = { kind: "quote", lines: [quoted] };
      }
      return;
    }
    if (this.#run !== null) this.#run.lines.push(line);
    else this.#run = { kind: "paragraph", lines: [line] };
    if (line.startsWith("|")) this.#pipeLineAbove = line;
  }

  // The blocks, once every line has been read. A fence left open runs to the end of the text, and so does a table.
  finish(): MarkdownBlock[] {
    this.#closeRun();
    this.#closeCode();
    this.#closeTable();
    return this.#blocks;
  }

  #closeRun(): void {
    const run = this.#run;
    if (run === null) return;
    this.#run = null;
    this.#blocks.push({ type: run.kind, text: run.lines.join("\n") });
  }

  #closeCode(): void {
    const code = this.#code;
    if (code === null) return;
    this.#code = null;
    this.#blocks.push({ type: "code", text: code.lines.join("\n") });
  }

  #closeTable(): void {
    const table = this.#table;
    if (table === null) return;
    this.#table = null;
    this.#blocks.push({ type: "table", header: table.header, rows: table.rows });
  }
}

// What a line says about itself, read from the line alone.

function isSpace(character: string | undefined): boolean {
  return character === " " || character === "\t";
}

// How many characters from `from` on are `test`'s, before the first that is not or the line's end.
function runLength(line: string, from: number, test: (character: string | undefined) => boolean): number {
  let end = from;
  while (end < line.length && test(line[end])) end++;
  return end - from;
}

// Whether `line` from `from` on holds nothing but spaces and tabs; nothing at all is nothing but them.
function isBlank(line: string, from = 0): boolean {
  return from + runLength(line, from, isSpace) >= line.length;
}

function heading(line: string): { level: number; text: string } | null {
  const level = runLength(line, 0, (character) => character === "#");
  if (level < 1 || level > 6 || !isSpace(line[level])) return null;
  return { level, text: line.slice(level + runLength(line, level, isSpace)) };
}

function isRule(line: string): boolean {
  const mark = line[0];
  if (mark !== "-" && mark !== "*") return false;
  const length = runLength(line, 0, (character) => character === mark);
  return length >= 3 && isBlank(line, length);
}

// The text of a bullet line: after `- ` or `* ` and the spaces that follow, or the whole line of a numbered one.
function bullet(line: string): string | null {
  const first = line[0];
  if (first === "-" || first === "*") return isSpace(line[1]) ? line.slice(1 + runLength(line, 1, isSpace)) : null;
  const digits = runLength(line, 0, (character) => character !== undefined && character >= "0" && character <= "9");
  return digits > 0 && line[digits] === "." && isSpace(line[digits + 1]) ? line : null;
}

// The text of a quote line: after `>` and one space, if there is one.
function quote(line: string): string | null {
  if (line[0] !== ">") return null;
  return line.slice(line[1] === " " ? 2 : 1);
}

// Whether a line is the rule under a table's header: nothing but `|`, `-`, `:` and spaces, and a `-` among them.
function isTableRule(line: string): boolean {
  return line.includes("-") && runLength(line, 0, (character) => character === "|" || character === "-" || character === ":" || character === " ") === line.length;
}

// A stretch of a line, from `start` up to `end`.
interface Part { start: number; end: number }

// The texts between the `|`s that divide a table's line, as written: after
// each dividing `|`, up to the next one or the line's end, but for what
// stands after the last when it is blank.
//
// A `|` divides unless a backslash escapes it. A backslash escapes the
// character after it, whatever it is, so of `\\|` the `|` divides. (The unit
// after a backslash is passed over, not the code point: the second half of a
// pair left behind is neither `|` nor a backslash.)
function parts(line: string): Part[] {
  const bars: number[] = [];
  for (let index = 0; index < line.length; index++) {
    if (line[index] === "|") bars.push(index);
    else if (line[index] === "\\") index++;
  }
  const found = bars.map((bar, place) => ({ start: bar + 1, end: bars[place + 1] ?? line.length }));
  const last = found[found.length - 1];
  if (last !== undefined && isBlank(line.slice(last.start, last.end))) found.pop();
  return found;
}

// `text` without the spaces and tabs about it, and nothing else: no other white space is a cell's margin.
function trimmed(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && isSpace(text[start])) start++;
  while (end > start && isSpace(text[end - 1])) end--;
  return text.slice(start, end);
}

// A cell's text: the part trimmed, each `\|` in it read as `|`. Every `|` within a part is an escaped one, so each
// stands directly after its backslash.
function cell(line: string, part: Part): string {
  return trimmed(line.slice(part.start, part.end)).replaceAll("\\|", "|");
}

// The cells of a header's line, or `null` when it has none, as a `|` alone: such a line heads no table.
function headerCells(line: string): string[] | null {
  const cells = parts(line).map((part) => cell(line, part));
  return cells.length === 0 ? null : cells;
}

// The cells of a row's line under a header of `count` cells, as many as the
// header's: a row with fewer is padded with empty ones, and one with more
// keeps them in its last cell, which is then the line as written from where
// that cell begins to the end of the row's last cell, trimmed of the spaces
// and tabs about it and nothing else.
function rowCells(line: string, count: number): string[] {
  const found = parts(line);
  const from = found[count - 1];
  const last = found[found.length - 1];
  if (found.length <= count || from === undefined || last === undefined) {
    const cells = found.map((part) => cell(line, part));
    while (cells.length < count) cells.push("");
    return cells;
  }
  return [...found.slice(0, count - 1).map((part) => cell(line, part)), trimmed(line.slice(from.start, last.end))];
}

// The fence a line opens: three or more backticks or tildes, indented or
// not, and for backticks an info string without one, since three on a line
// with more text after them are inline code.
function opening(line: string): Fence | null {
  const start = runLength(line, 0, isSpace);
  const character = line[start];
  if (character !== "`" && character !== "~") return null;
  const length = runLength(line, start, (one) => one === character);
  if (length < 3) return null;
  if (character === "`" && line.includes("`", start + length)) return null;
  return { character, length };
}

// Whether a line is the closing fence of `fence`: its character, at least as many of it, and nothing else.
function closes(fence: Fence, line: string): boolean {
  const start = runLength(line, 0, isSpace);
  const length = runLength(line, start, (character) => character === fence.character);
  return length >= fence.length && isBlank(line, start + length);
}
