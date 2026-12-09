// The lines of a block that wraps with each line's indent kept (CC-176): a
// task list's whole review, whose subtasks stand two spaces under their
// task. A block that only wraps (`white-space: pre-wrap`) carries a long
// line on at the box's edge, under no indent, and a subtask's second half
// then reads as a task. So the screen draws such a block a line an element
// (ui/markdown/Markdown.tsx, `hang`): the line's indent in a part of its
// own, which keeps its width, and the rest beside it, which wraps in its
// own box and so goes on under its own first character.
//
// The indent is the spaces and tabs a line begins with, as they stand, and
// the rest is everything after them, the line feed that ends the line
// with it: nothing is dropped, counted or changed, and the parts, one
// after another, are the text. Lines end at LF alone, as the block's
// reader has them (blocks.ts; C0.4): any other character is its line's.

// One line of such a block: what it begins with of spaces and tabs, and the rest of it, which ends with its line feed in every line but the last.
export interface HangLine { indent: string; rest: string }

// The lines of `code`, a block's text, in order.
export function hangLines(code: string): HangLine[] {
  const lines = code.split("\n");
  return lines.map((line, index) => {
    let at = 0;
    while (at < line.length && (line[at] === " " || line[at] === "\t")) at += 1;
    return { indent: line.slice(0, at), rest: index < lines.length - 1 ? line.slice(at) + "\n" : line.slice(at) };
  });
}
