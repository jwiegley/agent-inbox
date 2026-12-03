// The rows of a list closing up after a row that John himself dealt with has
// left (John's J114, of 2026-12-02: "when a row leaves after your answer
// the rows below slide up into its place instead of jumping. The row itself
// still goes at once."; the polish wave's audit 1, row 10, with row 12's
// gating). The one module of the page that animates from script: no other
// file calls an element's `animate` (test/policy/ui.test.ts).
//
// The row goes at his press exactly as before: nothing of it is kept, and
// nothing waits. What changes is what is seen of the blocks that stood
// under it, the rows, the headings and the lines of the list. They are laid
// out at their new places at once, as before, and for --t-2 each is drawn
// from where it stood to where it stands: a transform, which moves no
// layout, takes no room and ends with nothing left of it. So every block
// ends exactly where it ended before.
//
// And a block takes no pointer while it slides: the slide's own frames hold
// `pointer-events: none` with the transform, and both end together. A row
// on its way would pass under a pointer at rest with another part of itself
// than the one that will stand there: its opener, which is held by no wait
// (core/stream/stillness.ts), where its answer is to stand, so that the
// second press of a hurried double click would open the next item. Before
// the slide such a press found the row at its end and inside its wait, and
// did nothing; it does nothing now. The slide is over well inside the time
// a row that came to its place takes no write (LIST_SETTLE_MS), so that
// what the stillness judges of a press from then on is as it was.
//
// When it does not slide:
//
// - a row the gateway took (answered at its terminal, withdrawn) and every
//   arrival: the list is measured only in a drawing that takes out a row a
//   write of this device has (`leaves`), and only a block that came to
//   stand higher is drawn from where it stood;
// - where the list's scroller stands elsewhere after the drawing than before
//   it, as a scroller is brought back by a browser that anchors its
//   scrolling, or by a list that got shorter than where it stood. The
//   blocks did not then move by what was measured. The Inbox's list has
//   neither: no engine anchors its scroller (stream.css), it keeps its
//   extent at its end (extent.ts), and where rows of what was went from
//   above what is shown the screen says where the scroller then stands
//   (above.ts); so its rows slide wherever the row left;
// - for a reader who asked for less motion, which is asked of the browser
//   before anything is measured or animated;
// - a block the scroller shows nothing of, before or after;
// - a section's head that is kept at the scroller's top (base.css's
//   .run-head), though it follows the row that left: each block is measured
//   where it is drawn, and a head that is kept there before the drawing and
//   after it came to stand no higher.
//
// It is a transform, and not the `translate` the audit names: a row's
// `translate` is its swipe's (base.css), and an animation of that property
// would stand over a swipe's offset for as long as it ran.
//
// The measuring is done in two places, by the screen that draws the list:
// `beforeLeaving` in the drawing itself, while the page still holds the
// list as it was last drawn, and `closeUp` once the drawing is in the page,
// before the browser paints it. The plan between them, how far each block
// is drawn from, is plain code (slideBy).

// How long a block slides, and by what curve: the look's --t-2 and --ease (tokens.css), which a test holds these to.
export const SLIDE_MS = 180;
export const SLIDE_EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";

// How far a block must have come up to be drawn from where it stood: under that it is where it was, a box's edges falling between pixels.
const LEAST_PX = 0.5;

// The blocks of a list that move when a row leaves: its rows and its groups, its sections' headings, and the lines at its end.
const BLOCKS = "li, .run-head, .empty";

// A block after a drawing: where it stood before it, `was`, the top of its
// box in the window, undefined for a block that was not there; its box now;
// and the place, among the blocks, of the nearest block it stands inside,
// -1 for none, since a block that slides takes what it holds with it.
export interface SlidBlock { was: number | undefined; top: number; bottom: number; within: number }

// How far each of `blocks` is drawn from, in CSS pixels under where it
// stands now; 0 for one that is drawn where it stands. A block is drawn from
// where it stood where it came to stand higher by itself, by more than
// what the block it stands inside came up by, and where the scroller's box
// `box` shows something of it on its way. One that came to stand lower, or
// that was not there, is drawn where it stands. `blocks` are in the page's
// order, so that a block's holder comes before it.
export function slideBy(blocks: readonly SlidBlock[], box: { top: number; bottom: number }): number[] {
  const came = blocks.map((block) => (block.was === undefined ? 0 : block.was - block.top));
  return blocks.map((block, at) => {
    const whole = came[at] ?? 0, own = whole - (block.within < 0 ? 0 : came[block.within] ?? 0);
    if (!(own >= LEAST_PX)) return 0;
    const shown = block.top < box.bottom && block.bottom + whole > box.top;
    return shown ? own : 0;
  });
}

// Whether the reader asked for less motion.
function still(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// Where the blocks of a list stood before a drawing, and where its scroller stood.
export interface Before { tops: Map<Element, number>; scrolled: number }

// The slides that run, by their list, with how many blocks the list held as they began: so that a row which leaves while the list still closes up
// begins from what is seen, and a block that comes into the list or goes from it meanwhile ends them.
const running = new WeakMap<Element, { slides: Animation[]; blocks: number }>();

// Called in the drawing of the list `list`, while the page still holds it as
// it was last drawn: where its blocks stand now, if this drawing takes out a
// row of an item `leaves` names, one a write of this device has; null
// otherwise, and for a reader who asked for less motion, when nothing is
// measured.
export function beforeLeaving(list: Element | null, leaves: (id: string) => boolean): Before | null {
  const scroller = list?.closest(".scroll") ?? null;
  if (list === null || scroller === null) return null;
  if (![...list.querySelectorAll("li[data-item]")].some((row) => leaves(row.getAttribute("data-item") ?? ""))) return null;
  if (still()) return null;
  const tops = new Map<Element, number>();
  for (const block of list.querySelectorAll(BLOCKS)) tops.set(block, block.getBoundingClientRect().top);
  return { tops, scrolled: scroller.scrollTop };
}

// Called once that drawing is in the page, before the browser paints it:
// each block that came to stand higher is drawn from where it stood to where
// it stands, and takes no pointer on its way. Nothing where `before` is
// null, or the scroller stands elsewhere than it did.
//
// A drawing that takes out no row of his, `before` null, can still come
// while the list closes up: his Undo inside the slide's time puts the row
// back, and a row can come or be taken by the gateway. The blocks that
// slide are then laid out elsewhere than the slide was measured for, and
// what is left of it would draw them off their places: under a row that
// came back, lower than they stand, and coming up. So a slide ends at a
// drawing after which the list holds another number of blocks than it held
// as the slide began, and each block is drawn where it stands.
export function closeUp(list: Element | null, before: Before | null): void {
  const scroller = list?.closest(".scroll") ?? null;
  if (list === null || scroller === null) return;
  const ran = running.get(list);
  if (before === null) {
    if (ran === undefined || list.querySelectorAll(BLOCKS).length === ran.blocks) return;
    for (const slide of ran.slides) slide.cancel();
    running.delete(list);
    return;
  }
  // A slide that still runs ends here: what was measured before the drawing was measured with it, and the new slide begins there.
  for (const slide of ran?.slides ?? []) slide.cancel();
  running.delete(list);
  if (scroller.scrollTop !== before.scrolled) return;
  const blocks = [...list.querySelectorAll<HTMLElement>(BLOCKS)], place = new Map<Element, number>(blocks.map((block, at) => [block, at]));
  const frame = scroller.getBoundingClientRect();
  const by = slideBy(blocks.map((block) => {
    const now = block.getBoundingClientRect(), holder = block.parentElement?.closest(BLOCKS) ?? null;
    return { was: before.tops.get(block), top: now.top, bottom: now.bottom, within: holder === null ? -1 : place.get(holder) ?? -1 };
  }), { top: frame.top, bottom: frame.bottom });
  const slides: Animation[] = [];
  blocks.forEach((block, at) => {
    const from = by[at] ?? 0;
    if (from > 0 && typeof block.animate === "function")
      slides.push(block.animate([{ transform: "translateY(" + String(from) + "px)", pointerEvents: "none" }, { transform: "translateY(0)", pointerEvents: "none" }], { duration: SLIDE_MS, easing: SLIDE_EASE }));
  });
  if (slides.length === 0) return;
  const runs = { slides, blocks: blocks.length };
  running.set(list, runs);
  // Once the slides are over nothing of them is kept, so that no later drawing counts the list's blocks for them. A slide that was ended has no end to wait for.
  void Promise.all(slides.map((slide) => slide.finished)).then(() => {
    if (running.get(list) === runs) running.delete(list);
  }, () => undefined);
}
