// How many rows the composer's text takes in its field as it wraps: read
// for core's rule of the composer's rows (core/chat/bottom.ts), which the
// field's `rows` then follow. No height is set by a script (the
// look-and-feel addendum, 4.5), and the field itself is never written: the
// text is laid out in a field of one row that stands in the composer's own
// place for the length of the measure (`FIT_CLASS`; chat.css), which is
// asked for the height of its content and taken out again before anything
// is painted.
//
// Until CC-218 the composer itself was set to one row for the measure and
// given its rows back. The bottom was shorter by the rows it lost for that
// moment and the chat's list as much taller, and a browser bounds the offset
// of a list that then stands beyond its end, in that very layout: a list at
// its end was left short of it by the rows the composer had grown, at each
// letter typed into a draft that wraps, and the list's rule read the bound
// as a scroll of John's (core/chat/scroll.ts). The field of the measure is
// the composer's in everything but its rows, by the same class in the same
// cell of the composer's grid, so that it wraps the text as the composer
// does; one row is no taller than the composer, so the grid's row keeps its
// height, and nothing else of the page is laid out otherwise for it.
//
// The count changes with the text and with the field's width, so the
// screen measures in the layout effect of each drawing whose draft
// changed, and when the field's width does (`watchWidth`).
import { wrappedRows } from "../../core/chat/bottom";

// The class of the field of the measure, beside the composer's own: by it
// the sheet draws nothing of that field and lets no pointer reach it.
export const FIT_CLASS = "chat-fit";

// The rows the text of `field` takes there now; 1 for a field that stands
// in no page.
export function measuredRows(field: HTMLTextAreaElement): number {
  const home = field.parentNode;
  if (home === null) return 1;
  const style = getComputedStyle(field);
  const padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
  const fit = field.ownerDocument.createElement("textarea");
  fit.className = field.className + " " + FIT_CLASS;
  fit.rows = 1;
  fit.readOnly = true;
  fit.tabIndex = -1;
  fit.setAttribute("aria-hidden", "true");
  fit.setAttribute("autocomplete", "off");
  fit.value = field.value;
  home.appendChild(fit);
  const height = fit.scrollHeight;
  home.removeChild(fit);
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
