// The layout by the window's width (the design, section 8). Of the native
// SplitColumns.swift only this carries over, with the design's own numbers:
// who holds the keys, and what the detail column shows, are the screens'.

// One column; the list and the detail; or the sidebar, the list and the detail.
export type Layout = "one" | "two" | "three";

// The least width, in CSS pixels, at which the list and the detail stand side by side.
const TWO_FROM = 700;

// The least width, in CSS pixels, at which the sidebar stands beside them.
const THREE_FROM = 1100;

// The layout of a window `widthCssPx` CSS pixels wide: one column under 700,
// two from 700 to 1,099, three from 1,100. A width that is no number is one
// column, the layout that fits any window.
export function layoutFor(widthCssPx: number): Layout {
  if (widthCssPx >= THREE_FROM) return "three";
  if (widthCssPx >= TWO_FROM) return "two";
  return "one";
}
