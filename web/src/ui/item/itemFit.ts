// Whether the item's screen is laid out as one page: the heights core's
// rule asks for (core/item/layout.ts), read of the screen's own parts.
//
// What scrolls is measured at the height its content takes, from the top of
// its first part to the foot of the context's last, with the scroller's own
// padding above and below; what John reads first, to the foot of the
// question; and the panel at the height its content takes,
// which is its scroll height while it is pinned, and, while it stands in
// what scrolls, its box with the pinned panel's head padding, which the
// page's has not. Since J121 (John's word of 2026-12-03) the panel stands
// first: over what scrolls while it is pinned, and as the page's first part
// where the item is one page. So in a page what scrolls besides the panel
// begins at the part after the panel, and is measured from there: the two
// layouts are then measured alike, and the rule gives one answer for both.
// (Read from the panel's place at the page's end, as it was before J121, a
// page found nothing before its panel, said it fitted, was drawn pinned,
// was measured again as one that does not fit, and so on without end.) The
// foot band's room is the undo strip's at its tallest
// and, under it, the bottom inset the band takes where it is the page's
// last part, from 700 and on an item's page in one column (J116), read of
// the band's own padding: a phone's home indicator takes that much of the
// pane from the item. Nothing is measured, and the panel is pinned, where the
// screen has no panel, and where the context stands behind or in front of
// its button (S6.2): there the pane is the panel's or the context's alone.
import { STRIP_ROOM_REM, flowsAsOnePage } from "../../core/item/layout";

// The panel of `root`, the item's screen, pinned over what scrolls or in it.
function panelOf(root: HTMLElement): HTMLElement | null {
  return root.querySelector<HTMLElement>(":scope > .panel, :scope > .item-scroll > .panel");
}

// Whether the screen `root`, whose scroller is `scroller`, is to be laid out as one page, where it is `flowing` now.
export function flowsNow(root: HTMLElement, scroller: HTMLElement, flowing: boolean): boolean {
  const panel = panelOf(root);
  if (panel === null || root.dataset["contextBehind"] === "true" || root.dataset["contextFront"] === "true") return false;
  const inPage = panel.parentElement === scroller;
  // What scrolls besides the panel: from its first part, which in a page is the one after the panel, to its last.
  const head = inPage ? panel.nextElementSibling : scroller.firstElementChild, last = scroller.lastElementChild;
  if (head === null || last === null || last === panel) return false;
  const padding = parseFloat(getComputedStyle(scroller).paddingTop);
  // Where what scrolls would begin with no panel in it: the scroller's own padding over its first part.
  const top = head.getBoundingClientRect().top - padding;
  const content = last.getBoundingClientRect().bottom - top + padding;
  // What John reads first ends at the question's foot, or at the header's where the item asks none.
  const first = scroller.querySelector(":scope > .item-ask") ?? scroller.querySelector(":scope > .item-head");
  const question = first === null ? content : first.getBoundingClientRect().bottom - top;
  const above = [":scope > .bar", ":scope > .freshness-room"].reduce((sum, part) => sum + (root.querySelector<HTMLElement>(part)?.offsetHeight ?? 0), 0);
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
  const band = root.querySelector<HTMLElement>(":scope > .foot-band");
  const inset = band === null ? 0 : parseFloat(getComputedStyle(band).paddingBottom);
  return flowsAsOnePage({ pane: root.clientHeight, above, stripRoom: STRIP_ROOM_REM * rem + (Number.isFinite(inset) ? inset : 0), content, question,
    panel: inPage ? panel.offsetHeight + padding : panel.scrollHeight + 1 }, flowing);
}

// Calls `changed` whenever a height the rule reads may have changed with no
// drawing of the screen: the pane's own, as a window is resized, and the
// type's, as a font arrives. The function returned ends the watch.
export function watchFit(root: HTMLElement, changed: () => void): () => void {
  let ended = false;
  const watch = new ResizeObserver(() => changed());
  watch.observe(root);
  void document.fonts.ready.then(() => {
    if (!ended) changed();
  });
  return () => {
    ended = true;
    watch.disconnect();
  };
}
