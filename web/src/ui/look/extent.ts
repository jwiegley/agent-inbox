// The Inbox's list is never made shorter than what is shown of it by a row
// John himself dealt with (his rule that nothing he did not touch moves; the
// browser pass of 2026-12-02 on stable.spec's foot-band case).
//
// A scroller cannot stand further down than its content reaches. A list
// scrolled to its end, or near it, whose row leaves at his press is then
// shorter than where it stands, and the browser brings the scroller back by
// what is missing: every row over the one that left came down by that much,
// at once, though he touched none of them; the rows under it came up by
// less than the row's height, with no slide, since the slide draws only in a
// scroller that stood still (slide.ts); and an Undo put the row back into a
// list that stood elsewhere than before his press.
//
// So the list keeps its extent. In the drawing that takes out a row a write
// of this device has, the room at the list's foot (`.stream-held`, the last
// part of the list's screen; stream.css) is made as tall as all that the
// scroller held, before the page changes, so that nothing the page then
// does can bring the scroller back; and once the drawing is in the page,
// before the browser paints it, the room is made what the scroller needs
// to stand where it now stands, and no more: nothing where the content
// alone still reaches the foot of what is shown. The scroller is written
// nowhere here. It stands where the browser leaves it in a list that is
// long enough, which is where it stood: no engine anchors the list's
// scroller (stream.css).
//
// The room is let go as it is no longer needed, and never grows but at such
// a press: at each drawing and at each scroll of the list it is made no
// more than the scroller needs where it stands. As he scrolls up, the room
// ends at the foot of what is shown, so that what is let go was not seen; a
// row that comes, or comes back at his Undo, takes the room's place, and
// with an Undo every row stands exactly where it stood. A filter, Refresh
// and a list opened anew hold nothing: the list is then as short as its
// rows, as before. A row the gateway takes stands as a row of what was
// (stable.ts), and where such rows go by themselves, at the list's end, the
// list keeps its extent as for a row of his (beforeRowsOfWhatWasLeave).
//
// And the room is let go where it is all that shows and no pointer rests on
// the list (audit-54b, N2, as audit-60's F1 corrected it). Where a drawing
// takes out every row that was shown and what is left of the list ends
// above what the scroller shows, the room is all there is to see: the rows
// that are left, one that came in the same taking among them, stand over a
// screen of nothing. Letting the room go brings the scroller back, and
// every row that is left comes down into view at once: under a pointer that
// rests on the list, on the room itself where the rows under it were taken,
// a live row would come to stand by no act of his (John, 2026-12-03: "If
// there is a button under my cursor, there should never, ever, be any way
// in which the content under that cursor can change without me explicitly
// changing it"). So the room is let go so only where no pointer rests on
// the list, as the screen's sweep of the rows of what was judges that
// (ui/stream/StreamScreen.tsx, `sweep`): in the drawing itself, before the
// browser paints it (afterDrawing, told so), and, where a pointer rested,
// the moment it rests there no more (whenNoPointerRests). Until then the
// room stands under the pointer, and no row that stood comes into it. A row
// that comes to the list meanwhile is another matter: it is put at the
// list's end, which is where the room is, and takes the room's place, as
// said above, under that pointer too; so did an arrival at the end of a
// list with a pointer at rest under its last row, before any room was held.
//
// Nothing is drawn in the room. Its height is one custom property, which
// the one module that may write a style writes on the room itself
// (viewport.ts's setHeld), so that it reaches no row.
import { setHeld } from "../viewport";

// Kept over what the scroller needs, in CSS pixels: a scroller's own measures are whole pixels where its content's are not, and a room short by a part of
// one would bring the scroller back by that part.
export const SLACK_PX = 1;

// Where a scroller stands: how far it is scrolled, how much of its content it shows, and how tall its content is without the room held at its foot.
export interface Stands { scrolled: number; shown: number; content: number }

// The room the scroller needs at its content's foot to stand where it stands: nothing where the content alone reaches the foot of what is shown, and else
// what is missing, in whole pixels, with SLACK_PX over.
export function roomFor(at: Stands): number {
  const short = at.scrolled + at.shown - at.content;
  return short > 0 ? Math.ceil(short) + SLACK_PX : 0;
}

// The room held after a drawing or a scroll that found `held`: where the drawing took out a row of his, `his`, what the scroller needs; otherwise no more
// than was held, and no more than it needs.
export function heldAfter(held: number, at: Stands, his: boolean): number {
  const room = roomFor(at);
  return his ? room : Math.min(held, room);
}

// What each room holds, in pixels; none for a room that holds nothing yet.
const held = new WeakMap<Element, number>();

// The room of the list `list` and the scroller the list stands in; null where the list has neither.
function partsOf(list: Element | null): { room: HTMLElement; scroller: Element } | null {
  const room = list?.querySelector<HTMLElement>(":scope > .stream-held") ?? null, scroller = list?.closest(".scroll") ?? null;
  return room === null || scroller === null ? null : { room, scroller };
}

function hold(room: HTMLElement, px: number): void {
  if ((held.get(room) ?? 0) === px) return;
  held.set(room, px);
  setHeld(px, room);
}

// Called in the drawing of the list `list`, while the page still holds it as
// it was last drawn: where this drawing takes out a row of an item `leaves`
// names, one a write of this device has, from a list that is scrolled, the
// room is made as tall as all the scroller holds, and true is given back;
// false otherwise, with nothing written. A list at its top cannot be brought
// back, and holds nothing.
//
// The scroller is read again once the room is tall, which has the browser
// lay the list out with it while the row is still there. WebKit brings a
// scroller back as it lays out a list that got shorter, before it has come
// to a part further down that got taller in the same layout: with the room
// made tall and the row taken out in one layout, its scroller stood at the
// top (the browser pass of 2026-12-03, webkit-phone). So the two are two
// layouts, and the answer is made of that reading, so that no build drops it.
export function beforeHisRowLeaves(list: Element | null, leaves: (id: string) => boolean): boolean {
  const parts = partsOf(list);
  if (list === null || parts === null) return false;
  if (![...list.querySelectorAll("li[data-item]")].some((row) => leaves(row.getAttribute("data-item") ?? ""))) return false;
  if (!(parts.scroller.scrollTop > 0)) return false;
  hold(parts.room, parts.scroller.scrollHeight);
  return parts.scroller.scrollHeight > 0;
}

// Empty rows protect nothing only once the tools above them and any open, overhanging filter menu are out of view.
// A missing row list is not evidence that releasing the room is safe.
function emptyCanRelease(list: Element, scroller: Element): boolean {
  const rows = list.querySelector(":scope > .stream-list"), menu = list.querySelector(":scope > .stream-tools > .menu");
  const top = scroller.getBoundingClientRect().top;
  return rows !== null && rows.getBoundingClientRect().top <= top && (menu === null || menu.getBoundingClientRect().bottom <= top);
}

// The same hold for the rows of what was that a drawing takes out by itself: the run of them at the list's end
// (core/stream/stable.ts, `trailed`), which go because nothing that can be pressed stands after them. Their going
// moves no row after them; but a list scrolled near its end is shorter without them than where its scroller stands,
// and the scroller brought back moves every row before them (read in webkit-phone, 2026-12-03: two rows of what was
// gone four seconds after his answer, and every row over them 71 px lower). Called in the drawing, while the page
// still holds it, with `stay`, how many rows of what was the drawing will show. A trailing removal can be made and
// taken out before it is drawn as data-was. True is given back for afterDrawing to settle the room.
export function beforeRowsOfWhatWasLeave(list: Element | null, stay: number, trailing = false,
                                         remaining = Infinity): boolean {
  const parts = partsOf(list);
  if (list === null || parts === null) return false;
  if (remaining === 0 && emptyCanRelease(list, parts.scroller)) return false;
  if (!trailing && list.querySelectorAll("li[data-was]").length <= stay) return false;
  if (!(parts.scroller.scrollTop > 0)) return false;
  hold(parts.room, parts.scroller.scrollHeight);
  return parts.scroller.scrollHeight > 0;
}

// Whether the room is all that the scroller shows of the list `list`: the room begins at the scroller's top or above
// it, so that every part of the list that is in flow, its tools, its bar, its rows and the line of an empty list,
// ends out of view; and no menu of the list's, the filter's panel or a row's, which hang over what follows them,
// reaches down into view. The room then keeps no row and no control where it is, and is let go where no pointer
// rests on the list (afterDrawing, whenNoPointerRests): letting go brings the rows that are left down into view,
// and under a pointer at rest one of them would come to stand. A room with any part of the list in view over it is
// held as before, a part of a pixel too: letting go would bring that part down.
function onlyTheRoomShows(list: Element, parts: { room: HTMLElement; scroller: Element }): boolean {
  const top = parts.scroller.getBoundingClientRect().top;
  return parts.room.getBoundingClientRect().top <= top && [...list.querySelectorAll(".menu")].every((menu) => menu.getBoundingClientRect().bottom <= top);
}

// Called once a drawing is in the page, before the browser paints it, and at
// each scroll of the list: the room is made what heldAfter gives of where
// the scroller stands. An empty drawing releases it once the tools and any open filter panel's foot are out of view;
// and a drawing does, his own row's among them, where the room is all that is left in view and the caller says
// that no pointer rests on the list, `rests` false (onlyTheRoomShows; audit-54b, N2: until 2026-12-18 a taking that
// took the shown rows and brought one new row left that row above a screen of blank room, for as long as he did not
// scroll). A caller that says nothing of a pointer is taken to have one at rest: a scroll lets no such room go, and
// neither does a drawing under a mouse or a finger that rests on the list (audit-60, F1: let go whatever the
// pointer, the room of a trailing run that hera took under a mouse at rest brought the row over the run down under
// that mouse, live, in the frame of the taking). A list without a room is left alone.
export function afterDrawing(list: Element | null, his: boolean, empty = false, rests = true): void {
  const parts = partsOf(list);
  if (list === null || parts === null) return;
  const was = held.get(parts.room) ?? 0;
  if (was === 0) return;
  const { scroller } = parts;
  if ((empty && emptyCanRelease(list, scroller)) || (!rests && onlyTheRoomShows(list, parts))) {
    hold(parts.room, 0);
    return;
  }
  hold(parts.room, heldAfter(was, { scrolled: scroller.scrollTop, shown: scroller.clientHeight, content: scroller.scrollHeight - was }, his));
}

// Called when a pointer that rested on the list `list` rests there no more, and no other does: a room that is all the
// scroller shows of the list is let go, and true is given back, for the caller to hold a press on the rows that the
// scroller then brings into view; false, with nothing written, for a list that holds no room or shows any part of
// itself over it. It is the other half of afterDrawing's rule: a room kept under a pointer at rest protects what
// stands under that pointer, and nothing once the pointer has gone.
export function whenNoPointerRests(list: Element | null): boolean {
  const parts = partsOf(list);
  if (list === null || parts === null || (held.get(parts.room) ?? 0) === 0 || !onlyTheRoomShows(list, parts)) return false;
  hold(parts.room, 0);
  return true;
}

// The room of the list that `list` gives is let go as its scroller is scrolled, from now until the function given back is called.
export function letGoAsItScrolls(list: () => Element | null): () => void {
  const scroller = list()?.closest(".scroll") ?? null;
  if (scroller === null) return () => undefined;
  const scrolled = (): void => {
    const current = list();
    const rows = current?.querySelector(":scope > .stream-list");
    afterDrawing(current, false, rows !== null && rows !== undefined && rows.children.length === 0);
  };
  scroller.addEventListener("scroll", scrolled, { passive: true });
  return () => scroller.removeEventListener("scroll", scrolled);
}
