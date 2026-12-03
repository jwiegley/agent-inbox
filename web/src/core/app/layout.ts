// The layout by the window's width (the design, section 8). Of the native
// SplitColumns.swift only this carries over, with the design's own numbers:
// who holds the keys, and what the detail column shows, are the screens'.
//
// The widths are in em, and are asked of the browser (the Agenda look's
// plan, stage 3; audit 3, row 13). The page's columns are counted in rem,
// which is the size of type a reader's browser starts from, since no sheet
// sets the root's: so the layout changes at so many of those, and not at so
// many pixels. The sheets ask the two widths as media queries, and the page
// asks the browser the same two (ui/App.tsx, by matchMedia) and is told
// when an answer changes: script and sheet cannot differ, at any size of
// type, and nothing is read at every pixel of a resize.

// One column; the list and the detail; or the sidebar, the list and the detail.
export type Layout = "one" | "two" | "three";

// The least width, in em, at which the list and the detail stand side by side: 700 CSS pixels at 16 an em.
export const TWO_FROM_EM = 43.75;

// The least width, in em, at which the sidebar stands beside them: 1,100 CSS pixels at 16 an em.
export const THREE_FROM_EM = 68.75;

// The two widths as the sheets ask them (`@media (min-width: 43.75em)`), and as the page asks them of the browser.
export const TWO_QUERY = "(min-width: " + String(TWO_FROM_EM) + "em)";
export const THREE_QUERY = "(min-width: " + String(THREE_FROM_EM) + "em)";

// The layout by what the two questions answer: one column where neither
// holds, two from the first, three from the second. The second holds only
// where the first does.
export function layoutOf(two: boolean, three: boolean): Layout {
  if (three) return "three";
  return two ? "two" : "one";
}
