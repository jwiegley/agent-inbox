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

import type { Route } from "./routes";

// One column; the list and the detail; or the sidebar, the list and the detail.
export type Layout = "one" | "two" | "three";

// The pane that takes the list's column and the detail's both, from 700
// (John's word of 2026-12-06: "It looks like only the "Inbox" pane utilizes
// both vertical columns. Neither Read, Fleet, Health nor Settings seem to use
// it at all, so all of those should be able to use the full area without
// splitting the screen into two columns."). Until then each of the four
// roots left one of its two columns empty: Read and the Fleet the detail's,
// Health and Settings the list's, which held their heading alone.
export type FullPane = "list" | "detail";

// Which pane stands alone on the route named `route`, and so takes both
// columns; null where two stand, and in one column, where there is one pane
// anyway. Read's list always: a row opened there goes to the item's route,
// which is the Inbox's. The Fleet's list while no screen stands over it
// (`over`: a session's detail, a steward's, a topic or the pane), and its
// own column again while one does. Health and Settings, whose screen is the
// detail's, and the router review over Health with them. The Inbox and an
// item's route keep their two columns.
//
// What it turns on changes only by John's own act: the route by a root he
// chooses or a row he opens, and a screen over the Fleet by the history's
// entry, which he writes by opening one and leaves by going back. Nothing
// that hera sends changes it, so no pane changes its width at an arrival
// (J117).
export function fullPane(layout: Layout, route: Route["name"], over: boolean): FullPane | null {
  if (layout === "one") return null;
  switch (route) {
    case "history":
      return "list";
    case "fleet":
      return over ? null : "list";
    case "health":
    case "settings":
      return "detail";
    default:
      return null;
  }
}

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
