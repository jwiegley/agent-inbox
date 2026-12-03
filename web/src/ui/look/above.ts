// What John sees keeps its place when rows above it go (his word of
// 2026-12-03, from his phone: what he sees does not change under him; the
// coordinator's default of that day: rows above what he sees that go must
// not move what he sees).
//
// A row of what was (core/stream/stable.ts), of an item hera took or of a
// question that changed, stands until his next own act on the list, and
// leaves in the drawing that takes out the row he dealt with. Those of them
// that stood wholly above what the scroller shows took room above
// everything he sees: as they go, every row on his screen would come up by
// their heights, the rows over the one he pressed with the rows under it. A
// browser that anchors its scrolling (Chromium, Firefox) scrolls back by
// that much by itself; WebKit, his phone's engine, does not. So the screen
// measures the list's rows in that drawing, while the page still holds them
// (`beforeGoing`), and once the drawing is in the page, before the browser
// paints it, scrolls back by the heights of those that went from above
// what was shown (`holdWhatHeSees`), where the browser has not. The rows he
// sees over the row he pressed then stand where they stood, and the rows
// under it close up by that row's height, as after any answer (J114).
//
// A row that went from inside what is shown is not counted: the rows under
// it close up, as they do under his own row. And nothing is measured in a
// drawing that takes out no row of his, since no row of what was leaves in
// any other.
//
// Where the engine anchors the scroller by itself, nothing is measured and
// nothing is written: two hands on one scroller. The engine says whether it
// does (`overflow-anchor`). The Inbox's list tells every engine not to
// (stream.css, which says why), so its scroller is the page's to hold, here.
import type { Before } from "./slide";

// How far a box's edge may stand over the scroller's top and still be above it: a box's edges fall between pixels.
const EDGE_PX = 0.5;

// One row before a drawing: the top and the foot of its box in the window, and, after the drawing, whether it has gone from the list.
export interface RowAbove { top: number; bottom: number; gone: boolean }

// How far the list comes up for the rows of `rows` that went from above
// `top`, the top of what the scroller shows: the sum of their heights. A
// row that stood across that edge, or under it, counts for nothing.
export function goneAbove(rows: readonly RowAbove[], top: number): number {
  return rows.reduce((sum, row) => (row.gone && row.bottom <= top + EDGE_PX ? sum + Math.max(0, row.bottom - row.top) : sum), 0);
}

// Where the scroller is to stand after a drawing in which rows `gone` px
// tall in all went from above what it showed, where it stood at `was`
// before and stands at `now`: `was` less that, and never under 0; or null
// where it stands there already or higher, as in a browser that scrolled
// back by itself.
export function scrollBackTo(was: number, now: number, gone: number): number | null {
  const to = Math.max(0, was - gone);
  return gone > 0 && now > to + EDGE_PX ? to : null;
}

// Whether the engine anchors the scrolling of `scroller` by itself: it knows the property, and the scroller is not told to stand unanchored.
function anchorsItself(scroller: Element): boolean {
  if (typeof CSS === "undefined" || typeof CSS.supports !== "function" || !CSS.supports("overflow-anchor", "auto")) return false;
  return getComputedStyle(scroller).getPropertyValue("overflow-anchor") !== "none";
}

// The rows of a list as they stood before a drawing, each with its element, and where the scroller stood and what it showed from.
export interface Stood { rows: { row: Element; top: number; bottom: number }[]; scrolled: number; top: number }

// Called in the drawing of the list `list`, while the page still holds it
// as it was last drawn: its rows of what was that stand wholly above what
// the scroller shows, if this drawing takes out a row of an item `leaves`
// names, one a write of this device has; null otherwise, and where there is
// no such row above, when nothing is to be held; and null where the engine
// anchors the scroller by itself.
export function beforeGoing(list: Element | null, leaves: (id: string) => boolean): Stood | null {
  const scroller = list?.closest(".scroll") ?? null;
  if (list === null || scroller === null || !(scroller.scrollTop > 0)) return null;
  if (![...list.querySelectorAll("li[data-item]")].some((row) => leaves(row.getAttribute("data-item") ?? ""))) return null;
  if (anchorsItself(scroller)) return null;
  const top = scroller.getBoundingClientRect().top;
  const rows = [...list.querySelectorAll("li[data-was]")].map((row) => {
    const box = row.getBoundingClientRect();
    return { row, top: box.top, bottom: box.bottom };
  }).filter((row) => row.bottom <= top + EDGE_PX);
  return rows.length === 0 ? null : { rows, scrolled: scroller.scrollTop, top };
}

// Called once that drawing is in the page, before the browser paints it and
// before the rows close up: the scroller is scrolled back by the heights of
// the rows of `stood` that have gone from the list, where it does not stand
// there already. `closing`, what the slide measured before the drawing
// (slide.ts), is told where the scroller then stands, since the rows are
// in the window where they were measured: the rows under his row slide as
// they do in a scroller that stood still.
export function holdWhatHeSees(list: Element | null, stood: Stood | null, closing: Before | null): void {
  const scroller = list?.closest(".scroll") ?? null;
  if (list === null || scroller === null || stood === null) return;
  const gone = goneAbove(stood.rows.map((row) => ({ top: row.top, bottom: row.bottom, gone: !list.contains(row.row) })), stood.top);
  const to = scrollBackTo(stood.scrolled, scroller.scrollTop, gone);
  if (to === null) return;
  scroller.scrollTop = to;
  // An engine that keeps a scroller at whole pixels may cut the place it is given: it is then given the nearest whole one, which is within half a pixel.
  if (Math.abs(scroller.scrollTop - to) > EDGE_PX) scroller.scrollTop = Math.round(to);
  if (closing !== null && closing.scrolled === stood.scrolled) closing.scrolled = scroller.scrollTop;
}
