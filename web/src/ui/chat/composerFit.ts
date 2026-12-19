// How many rows the composer's text takes in its field as it wraps: read
// of the field itself, for core's rule of the composer's rows
// (core/chat/bottom.ts), which the field's `rows` then follow. No height
// is set by a script (the look-and-feel addendum, 4.5): the field is asked
// for the height of its content while it has one row, and has the rows it
// had again before anything is painted.
//
// Nothing around the composer is laid out otherwise for that moment
// (CC-218). Beside the composer, in the composer's own cell of its grid,
// stands a field of the composer's class that holds no words and has the
// rows the composer was drawn with (`FIT_CLASS`; Composer.tsx, chat.css):
// while the composer has one row, that field keeps the cell as tall as it
// was, and with it the chat's bottom and the list over it. Until CC-218
// nothing kept it: the bottom was shorter by the rows the composer had
// grown and the list as much taller, a browser bounds the offset of a list
// that then stands beyond its end, in that very layout, and a list at its
// end was left short of it by those rows at each letter typed into a draft
// that wraps, which the list's rule read as a scroll of John's
// (core/chat/scroll.ts).
//
// The measure changes one attribute of the composer, twice, and nothing
// else of the page: no node is made, put in or taken out, and no field's
// text is written. Chromium ends the run of typing that one undo takes
// back at any such change of the document, so a measure that put a field
// of its own into the page at each letter, as the first form of CC-218
// did, left Cmd-Z to take the draft back a letter at a press (audit-59,
// F1). A change of `rows` ends no such run.
//
// The count changes with the text and with the field's width, so the
// screen measures in the layout effect of each drawing whose draft
// changed, and when the field's width does (`watchWidth`).
import { wrappedRows } from "../../core/chat/bottom";

// The class of the field that keeps the composer's cell, beside the look's
// own: by it the sheet draws nothing of that field and lets no pointer
// reach it.
export const FIT_CLASS = "chat-fit";

// The rows the text of `field` takes there now.
export function measuredRows(field: HTMLTextAreaElement): number {
  const style = getComputedStyle(field);
  const padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
  const rows = field.rows;
  field.rows = 1;
  const height = field.scrollHeight;
  field.rows = rows;
  return wrappedRows(height, padding, parseFloat(style.lineHeight));
}

// Calls `changed` each time the width of `field` comes to another value
// than it had, and never for its height, which the rows themselves change;
// the function returned ends the watch.
export function watchWidth(field: HTMLTextAreaElement, changed: () => void): () => void {
  let width = field.clientWidth;
  const watch = new ResizeObserver(() => {
    if (field.clientWidth === width) return;
    width = field.clientWidth;
    changed();
  });
  watch.observe(field);
  return () => watch.disconnect();
}
