// How an item's screen is laid out by what it holds (John's word of
// 2026-11-30). An item that fits its pane keeps the panel pinned under what
// scrolls, as ever: the question and its context above, the options where
// the hand is. One that does not fit, a long question over options whose
// descriptions run to several lines, is one page that scrolls: the header,
// the whole question, its context, and then the options in the flow, so
// that it reads from its top to its end, where two small regions each
// scrolled in itself and the question was the part that was cut.
//
// A long context is no reason for a page by itself: under a short panel it
// scrolls above the options, which stay in reach (his word of the same day
// on an option's previews). So the panel is pinned, too, where it takes no
// more than half the room and leaves the header and the whole question in
// view above it: then only the context scrolls, and nothing John must read
// first is cut.
//
// Whether it fits is a sum of heights the screen reads of its own parts
// (ui/item/itemFit.ts): what scrolls and the panel, each at the height its
// content takes, against the pane less what stands above them, the bar and
// the freshness line's room where the pane has one, and less the foot
// band's room under them (J95), which is the undo strip's at its tallest
// and the bottom inset the band takes where it is the page's last part.
// The band's room is in the
// sum whether a strip stands or not, so that a strip's coming and going
// never changes the layout, and moves no option under a finger. The two layouts draw the panel in boxes of slightly other
// paddings, so a page that flows goes back to the pinned panel only once
// it fits with room to spare (FLOW_SLACK_PX): the layout does not turn back
// and forth at the edge.
//
// A measure that cannot be read, a pane not laid out yet among them, keeps
// the panel pinned.

// The foot band's room, in rem, which is the undo strip at its tallest: its padding thrice (--s-3), a control of 2.75rem, and the bar of the hold. It is the sheets' `--band-h` (tokens.css), one height in every density (J95); test/core/item/layout.test.ts holds the two to one number.
export const STRIP_ROOM_REM = 4.125;

// By how much a page that flows must fit before its panel is pinned again, in CSS pixels.
export const FLOW_SLACK_PX = 16;

// The heights the rule reads, in CSS pixels.
export interface ItemHeights {
  // The item's pane, whole.
  pane: number;
  // What stands above what scrolls for good: the bar, and the freshness line's room where the pane has one.
  above: number;
  // The foot band's room, the undo strip's at its tallest, and the bottom inset the band takes where it is the page's last part.
  stripRoom: number;
  // What scrolls, at the height its content takes: the header, the question, the context.
  content: number;
  // The panel, at the height its content takes.
  panel: number;
  // From the top of what scrolls to the foot of the question, the header over it: what John reads first.
  question: number;
}

// Whether the item is laid out as one page: it does not fit its pane, and
// its panel is no short one that leaves the whole question in view above
// it. Where it is laid out so already (`flowing`), each measure must hold
// by more than the slack for the panel to be pinned again.
export function flowsAsOnePage(heights: ItemHeights, flowing: boolean): boolean {
  const room = heights.pane - heights.above - heights.stripRoom, need = heights.content + heights.panel;
  if (!Number.isFinite(room) || !Number.isFinite(need) || !Number.isFinite(heights.question) || heights.pane <= 0) return false;
  const slack = flowing ? FLOW_SLACK_PX : 0;
  if (need + slack <= room) return false;
  return !(heights.panel + slack <= room / 2 && heights.question + slack <= room - heights.panel);
}
