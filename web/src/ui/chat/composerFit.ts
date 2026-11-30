// How many rows the composer's text takes in its field as it wraps: read
// of the field itself, for core's rule of the composer's rows
// (core/chat/bottom.ts), which the field's `rows` then follow. No height
// is set by a script (the look-and-feel addendum, 4.5): the field is asked
// for the height of its content while it has one row, and has the rows it
// had again before anything is painted.
//
// The count changes with the text and with the field's width, so the
// screen measures in the layout effect of each drawing whose draft
// changed, and when the field's width does (`watchWidth`).
import { wrappedRows } from "../../core/chat/bottom";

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
