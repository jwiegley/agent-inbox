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

// Where a scroller stands once a kept bar is drawn in the panel (CC-176; ui/item/ItemScreen.tsx). The bar he saw
// is kept in its place when the item is answered by another hand, or stands for his own write: the panel's bar is
// taken out and the kept one put in. An engine that lays the screen out between the two finds the panel its
// padding tall and what scrolls as much taller, and brings a context scrolled further than that allows back by
// what is over. The panel is then as tall as it was, and the context stands lower than he had it: 22 px of a
// review, in WebKit, as hera began to turn its pages. That WebKit lays it out there is read off its numbers and
// was not watched: 804 px of review in a scroller of 540, scrolled 150, stood at 128, which is 804 less 676.
//
// Whether the scroller is put back: it stands at `at`, it stood at `heard` when it last heard a scroll, and `most`
// is how far it can be scrolled now. It is, where it stands elsewhere than it was heard, by more than half a pixel,
// and where it was heard is still a place of it. A measure that cannot be read puts nothing back.
export function keepsScroll(read: { at: number; heard: number; most: number }): boolean {
  const { at, heard, most } = read;
  if (!Number.isFinite(at) || !Number.isFinite(heard) || !Number.isFinite(most) || heard < 0) return false;
  return Math.abs(at - heard) > 0.5 && heard <= most + 0.5;
}
