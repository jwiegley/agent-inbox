// The swipe's own rule (S5.6, section 8): from where a touch began and where
// it is now, whether it is a swipe at all, how far the row has gone, and what
// the release does. It is arithmetic alone: the component that holds the
// pointer feeds it each sample and draws what it answers. Natively this was
// SwiftUI's; the numbers are this client's reading of the design.
//
// The rule. While the touch has moved less than the slop both across and
// down, it is no gesture yet. The direction is taken once, at the first
// sample past the slop: a touch that went at least as far down as across is
// the browser's, to pan, and so is one to the right that began at the
// screen's left edge, which is the browser's Back; any other is a swipe from
// the leading edge (to the right) or from the trailing one (to the left).
// What was taken stays to the end of the touch: a scroll never becomes a
// swipe, and neither swipe turns into the other. The swipe is full only while
// its edge offers a full swipe and the row has gone six tenths of its width,
// so that dragging back undoes it; and the release commits a full swipe,
// leaves the buttons showing from one button's width on, and closes
// otherwise.
import { rowActionName } from "./rowActions";
import type { RowActions } from "./rowActions";

// The tenths of the row's width past which a full swipe commits.
const FULL_TENTHS = 6;

// Movement before a direction is taken.
export const SWIPE_SLOP_PX = 10;
// One revealed button's width; a release past it leaves the buttons showing.
export const SWIPE_BUTTON_PX = 72;
// Of the row's width: past it a full swipe commits on release.
export const SWIPE_FULL_FRACTION = FULL_TENTHS / 10;
// A swipe to the right that starts nearer the screen's left edge is the browser's Back.
export const SWIPE_EDGE_PX = 24;

// Where a touch on a row stands.
//
// - idle: it has not left the slop.
// - vertical: it is the browser's, and stays so.
// - leading, trailing: a swipe from that edge, the row moved by `offset`
//   pixels, never less than 0; `full` while a release would commit the
//   edge's first action.
export type SwipePhase = { name: "idle" } | { name: "vertical" } | { name: "leading"; offset: number; full: boolean }
  | { name: "trailing"; offset: number; full: boolean };

// The phase of a touch that began at (`startX`, `startY`) and is now at
// (`x`, `y`), in CSS pixels of the viewport, given the phase its last sample
// had, `previous` (`idle` for the first). `rowWidth` is the row's width, and
// `leadingFull` and `trailingFull` say whether each edge offers a full swipe
// (RowActions' `leadingFullSwipe` and `trailingFullSwipe`).
//
// The full swipe is judged in whole numbers, offset * 10 against the width *
// 6, so that no fraction is lost at the boundary. A row of no width, one
// that was not measured, has no full swipe: any offset would be past six
// tenths of nothing.
export function swipePhase(p: { startX: number; startY: number; x: number; y: number; rowWidth: number; leadingFull: boolean;
  trailingFull: boolean; previous: SwipePhase }): SwipePhase {
  const dx = p.x - p.startX, dy = p.y - p.startY;
  let name = p.previous.name;
  if (name === "idle") {
    const across = Math.abs(dx), down = Math.abs(dy);
    if (across < SWIPE_SLOP_PX && down < SWIPE_SLOP_PX) return { name: "idle" };
    if (down >= across || (dx > 0 && p.startX < SWIPE_EDGE_PX)) return { name: "vertical" };
    name = dx > 0 ? "leading" : "trailing";
  }
  if (name === "vertical") return { name: "vertical" };
  const offset = Math.max(0, name === "leading" ? dx : -dx);
  const offered = name === "leading" ? p.leadingFull : p.trailingFull;
  return { name, offset, full: offered && p.rowWidth > 0 && offset * 10 >= p.rowWidth * FULL_TENTHS };
}

// What the release of a touch does.
//
// - close: the row goes back, and nothing is done.
// - reveal: the row stays open on that edge's buttons.
// - commit: the first action of that edge is done.
export type SwipeEnd = { type: "close" } | { type: "reveal"; edge: "leading" | "trailing" } | { type: "commit"; edge: "leading" | "trailing" };

// What the release does in `phase`: commit when the swipe is full; reveal
// when the row has gone at least one button's width; else close, as for a
// touch that was never a swipe.
export function swipeEnd(phase: SwipePhase): SwipeEnd {
  if (phase.name === "idle" || phase.name === "vertical") return { type: "close" };
  if (phase.full) return { type: "commit", edge: phase.name };
  return phase.offset >= SWIPE_BUTTON_PX ? { type: "reveal", edge: phase.name } : { type: "close" };
}

// While the swipe is full, the name the first action of its edge shows, so
// that John sees what he commits to before he lifts his finger: an answer's
// title, `1 \u00B7 File (2) only \u2605`, else the action's name, `Mark
// read`. null while the swipe is not full, and for an edge with no action.
export function commitLabel(actions: RowActions, phase: SwipePhase): string | null {
  if ((phase.name !== "leading" && phase.name !== "trailing") || !phase.full) return null;
  const first = (phase.name === "leading" ? actions.leading : actions.trailing)[0];
  if (first === undefined) return null;
  return first.type === "answer" ? first.title : rowActionName(first);
}
