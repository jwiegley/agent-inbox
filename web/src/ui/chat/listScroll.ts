// The chat list's scroll in a browser (the system design's S7.2; the design,
// section 8): the one adapter between the list's element and core's rule of
// where the list stands (core/chat/scroll.ts). The rule decides; this file
// tells it what the browser says, and makes the moves it answers with. It is
// the one file of the chat's components that assigns a scroll offset, in one
// place, at once (test/policy/scan.ts, `scanChatScroll`).
//
// What it hears, every listener passive, so that none can hold a scroll up:
//
// - `scroll` on the list: the list measured as it stands, which the rule
//   reads as the screen's own, as the browser's own bound of the offset, or
//   as John's. A scroll of John's that leaves the offset under EARLIER_AT_PX
//   asks for earlier messages.
// - What tells of a scroll of John's before the scroll event it causes, each
//   noted with the rule by its kind: a wheel; a touch that began, moved or
//   was lifted, a cancelled one as a lifted one, and one lifted while another
//   finger stays as a touch that moved, since the touch is not over; a
//   pointer that comes down on the list's element itself, which is its
//   scrollbar, and that pointer's lift; and a key that scrolls a list.
// - On the list's document, and only while such a pointer is down: its lift,
//   which comes wherever the pointer then is. A pointer that was cancelled
//   is lifted too, as a touch is once it begins to scroll; and so is one
//   that moves with no button down, whose lift no event told of, as after a
//   press that opened the browser's own menu. The rule takes John to scroll
//   for as long as that pointer is down, so a lift that was never heard
//   would hold the list for good; and a pointer still down when the list's
//   element goes is told as lifted then.
// - A mouse on the list (CC-213): one that moves over it, comes down on it,
//   or comes to stand over it with no move of its own, as an engine tells
//   when what covered the list has gone, rests on it; one that leaves it,
//   for another part of the page, for what is laid over the list or for
//   none, rests on it no more. Only a mouse does, and only on a device with
//   a pointer that rests (`canRest`): a finger and a pen rest nowhere. The
//   rule is told of each, and the list is laid out again as the mouse
//   leaves, which brings the end that is owed. A move within the list
//   tells the rule nothing new.
//
// The measure is the list's own numbers: how many entries it draws, the
// height of all it draws, less the room held at its foot, the height that
// shows, and its offset. A row is an
// entry's element, found by the id it carries, and its box is where that
// element stands in the list's content.
//
// A move is one assignment and nothing after it, to the list's end: no move
// goes to a message's row since every chat opens at its end (J226). The
// rule is then told the offset the list reads back, which the browser may
// have bounded. Nothing is put off: a move is made in the task that asked
// for it or not at all, this file holds no timer and waits for no frame, and
// a move the rule refused is not asked for again.
//
// The place kept. When the list is drawn anew, or the browser finds that the
// list or a part of it changed size, and the list does not stand at its end,
// the offset is moved by exactly what the content above what John reads
// gained or lost, so that every pixel he sees stays where it was. It is the
// one assignment made whatever John does, and it is no move of the list
// under his finger. Then the rule is asked whether a list at its end is to
// be brought to its end again.
//
// Under a mouse at rest (the rule's `holds`) the place is kept of every
// list, one that stands at its end among them, and the rule answers no
// move: what joins, and a bottom that grows, leave each row where it stood
// with nothing assigned. Where more of the list comes to show, or what it
// draws shrinks, a browser brings back an offset that lies beyond the
// list's new end, in the layout itself, and every row stands lower. That is
// undone before the page is painted: the room at the list's foot, the
// element that is its end (`hold`; chat.css, `.chat-end`), is made as tall
// as the list lacks at the offset it had (`roomFor`), and the offset is put
// back, by the one assignment. The list then stands past its end, over a
// gap, and the rule owes its end. The room never grows but so: after every
// step it is made no more than the list lacks where it stands, so that what
// joins takes its place and a scroll of John's back up the list lets it go
// unseen; a move to the list's end lets it go first; and so does the first
// step after the mouse has left, which the rule is told as a move of the
// screen's own where the browser then bounds the offset. And it goes with
// its adapter (`dispose`): the screen keeps the list's element as a key
// takes it on to the next chat of the pass, whose own adapter is attached to
// that element and holds no room, so that one left there would never be
// written away. The observer does not watch the room (`isRoom`): its height
// is this file's to write.
//
// The screen is told where the list stands after every step
// (`onStanding`): at its end, but for a list whose end is owed under a mouse
// at rest and whose newest entry is out of sight. And it is told of each
// step that left the list's rows elsewhere on screen or changed its box
// (`onMoved`), once for the step. Every step ends
// with a measure of where the rows stand, the height that shows and each
// row's top under the top of what shows, and core says of that measure and
// the one before whether the rows moved (`placesMoved` of
// core/chat/listControls.ts). So the screen hears of this file's own
// assignment and also of what assigned nothing: the browser's own bound of
// the offset when more of the list shows or its content shrank, and rows
// uncovered under the bottom's old edge while the list keeps its offset.
// The place kept, which leaves every row John sees where it stood, is told
// only where a row above him stands elsewhere for it. A scroll of John's is
// never told: he put the rows where they are; only a size that changed under
// it is, the list's box or the height of what it draws (`changed`). So a
// bound of the offset that its own scroll event is the first to read, which
// the rule takes for a scroll of John's, is told all the same.
import { SAME_PLACE_PX, changed, placesMoved } from "../../core/chat/listControls";
import type { Places } from "../../core/chat/listControls";
import { EARLIER_AT_PX, anchorOf, keepPlace, roomFor, standsAtEnd } from "../../core/chat/scroll";
import type { Anchor, ChatList, Measure, Move, RowBox } from "../../core/chat/scroll";

// The list's scroll, as its screen uses it.
export interface ListScroll {
  // The chat is first drawn listed: the list goes to its end, whatever John has seen of the chat (J226).
  opened(): void;
  // John focused the composer, sent, took a chip or tapped Send again: the list goes to its end.
  acted(): void;
  // The list was drawn anew, or the browser found a size changed: the place is kept, and a list at its end is kept there.
  committed(): void;
  // The adapter is let go, as the list's element goes, or as the screen keeps that element for the next chat and
  // attaches that chat's adapter to it: every listener and the observer with it, a pointer held on the list is held
  // no longer, the room at the list's foot is let go, and no mouse rests on the list.
  dispose(): void;
}

// What the adapter asks of its screen, and tells it.
export interface ListScrollHands {
  // The rows of the list as it is drawn now, in its order.
  rows: () => RowBox[];
  // John scrolled to within EARLIER_AT_PX of the list's top.
  onNearTop: () => void;
  // Whether the list stands at its end, after each step.
  onStanding: (atEnd: boolean) => void;
  // A step left the list's rows elsewhere on screen than they stood, or changed the list's box.
  onMoved: () => void;
  // Whether a pointer can rest on this device's page at all (ports.ts, `pointerCanRest`).
  canRest: boolean;
  // Makes the room at the list's foot `px` pixels tall, over the end's own height.
  hold: (px: number) => void;
  // Whether `part`, a child of the list, is that room.
  isRoom: (part: Element) => boolean;
}

// The attribute by which an entry's element says which entry it is: its message's id.
const ROW_ID = "data-message-id";

// What a row's box is read from: an element of the list.
export interface RowElement {
  getAttribute(name: string): string | null;
  readonly offsetTop: number;
  readonly offsetHeight: number;
}

// The rows among `children`, the list's own children in its order: each
// element that carries an entry's id, as the box it has in the list's
// content, from its top to its top and its height. The list is positioned
// (chat.css), so an element's offset is its place in what the list draws,
// whatever the list is scrolled to.
export function rowBoxes(children: Iterable<RowElement>): RowBox[] {
  const rows: RowBox[] = [];
  for (const child of children) {
    const id = child.getAttribute(ROW_ID);
    if (id !== null) rows.push({ id, top: child.offsetTop, bottom: child.offsetTop + child.offsetHeight });
  }
  return rows;
}

// Which drawing of the list is the first that draws its chat listed: the
// one the list opens at, at its end. A chat that is listed anew, as a
// Positron chat is after a purge dropped its text, opens again.
export class FirstListed {
  #listed = false;

  // A drawing of the list, `listed` while a page of the chat's messages has come: whether it is the first of a listed chat.
  drawn(listed: boolean): boolean {
    const first = listed && !this.#listed;
    this.#listed = listed;
    return first;
  }
}

// The keys that scroll a list which has the focus, by `KeyboardEvent.key`.
const SCROLL_KEYS: ReadonlySet<string> = new Set(["PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown", " "]);

const PASSIVE = { passive: true } as const;

// Attaches the scroll of the list `el` to `list`, the record of where it
// stands: from here on the record is told of every scroll and every input
// that scrolls, until `dispose`. Nothing is measured or moved before the
// screen's first call.
export function attachListScroll(el: HTMLElement, list: ChatList, p: ListScrollHands): ListScroll {
  // The row John reads, and where it stands under the top of what shows: taken again after every step.
  let anchor: Anchor | null = null;
  // Where the rows stood at the end of the last step; null before the first.
  let kept: Places | null = null;
  // How tall the room at the list's foot is held, in pixels.
  let room = 0;
  // Whether a mouse rests on the list, as the rule was last told.
  let resting = false;

  const measure = (rows: readonly RowBox[]): Measure => ({ listed: rows.length, contentHeight: el.scrollHeight - room, visibleHeight: el.clientHeight, offset: el.scrollTop });

  // The room is made `px` tall, where it is not.
  const hold = (px: number): void => {
    if (px === room) return;
    room = px;
    p.hold(px);
  };

  // The one assignment: the offset, at once; then the rule is told what the list reads back.
  const put = (top: number, rows: readonly RowBox[]): void => {
    el.scrollTop = top;
    list.applied(el.scrollTop, measure(rows));
  };

  // Makes `move`, where there is one: to the list's end, the room let go first.
  const make = (move: Move | null, rows: readonly RowBox[]): void => {
    if (move === null) return;
    hold(0);
    put(el.scrollHeight - el.clientHeight, rows);
  };

  // Where the rows stand now: the height of the list that shows, the height of all it draws, and each row's top under the top of what shows.
  const places = (rows: readonly RowBox[]): Places => {
    const offset = el.scrollTop;
    return { height: el.clientHeight, contentHeight: el.scrollHeight - room, rows: new Map(rows.map((row) => [row.id, row.top - offset])) };
  };

  // The end of every step: the place is taken again; the screen is told,
  // once, where core says that the step left the rows elsewhere, or, of a
  // scroll of John's (`johns`), that a size of the list changed under it;
  // and the screen is told where the list stands.
  const settled = (rows: readonly RowBox[], johns: boolean): void => {
    if (room > 0) hold(Math.min(room, roomFor(measure(rows))));
    anchor = anchorOf(rows, el.scrollTop);
    const now = places(rows);
    const moved = johns ? changed(kept, now) : placesMoved(kept, now);
    kept = now;
    if (moved) p.onMoved();
    // A list whose end is owed and out of sight does not stand at its end, to the screen; one left past its end shows its newest entry, and does.
    p.onStanding(list.standsAtEnd && !(list.owes && !standsAtEnd(measure(rows))));
  };

  // The list's parts that the observer watches, as they come and go.
  const watched = new Set<Element>();
  const committed = (): void => {
    const parts = new Set<Element>(el.children);
    for (const part of watched) {
      if (parts.has(part)) continue;
      observer.unobserve(part);
      watched.delete(part);
    }
    for (const part of parts) {
      if (watched.has(part) || p.isRoom(part)) continue;
      observer.observe(part);
      watched.add(part);
    }
    const rows = p.rows();
    // No mouse rests on the list: a room held under one is let go, and the rule is told where the browser then left the offset.
    if (!resting && room > 0) {
      const was = el.scrollTop;
      hold(0);
      if (el.scrollTop !== was) list.applied(el.scrollTop, measure(rows));
    }
    const holds = list.holds;
    if (!list.standsAtEnd || holds) {
      const kept = keepPlace(anchor, rows, el.scrollTop);
      if (kept !== null && Math.abs(kept - el.scrollTop) >= SAME_PLACE_PX) {
        // Under a mouse at rest the list is given the room to stand where it stood.
        if (holds) hold(Math.max(room, roomFor({ ...measure(rows), offset: kept })));
        put(kept, rows);
      }
    }
    make(list.laidOut(measure(rows)), rows);
    settled(rows, false);
  };
  // A size that changed with no drawing of the list, the list's own as the on-screen keyboard comes or a part's as the type grows, is a commit too.
  const observer = new ResizeObserver(() => committed());
  observer.observe(el);

  const onScroll = (): void => {
    const rows = p.rows();
    const measured = measure(rows);
    const johns = list.scrolled(measured) === "johns";
    if (johns && measured.offset < EARLIER_AT_PX) p.onNearTop();
    settled(rows, johns);
  };
  const onWheel = (): void => list.input("wheel");
  const onTouchStart = (): void => list.input("touchstart");
  const onTouchMove = (): void => list.input("touchmove");
  // A finger was lifted, or its touch cancelled: the touch is over once no finger remains.
  const onTouchEnd = (event: TouchEvent): void => list.input(event.touches.length > 0 ? "touchmove" : "touchend");
  // The pointer that is down on the list's element itself, by its id; null while none is. The document hears of it for as long as it is down.
  let held: number | null = null;
  const doc = el.ownerDocument;
  const lifted = (): void => {
    if (held === null) return;
    held = null;
    doc.removeEventListener("pointerup", onPointerUp);
    doc.removeEventListener("pointercancel", onPointerUp);
    doc.removeEventListener("pointermove", onPointerMove);
    list.input("pointerup");
  };
  // The held pointer was lifted, or cancelled.
  function onPointerUp(event: PointerEvent): void {
    if (event.pointerId === held) lifted();
  }
  // The held pointer moves with no button down: it was lifted, and nothing told of it.
  function onPointerMove(event: PointerEvent): void {
    if (event.pointerId === held && event.buttons === 0) lifted();
  }
  // A mouse seen on the list rests on it, on a device with a pointer that rests.
  const onRest = (event: PointerEvent): void => {
    if (resting || !p.canRest || event.pointerType !== "mouse") return;
    resting = true;
    list.rests(true);
  };
  // The mouse left the list: it rests there no more, and the list is laid out again, for the end that is owed.
  const onLeave = (event: PointerEvent): void => {
    if (!resting || event.pointerType !== "mouse") return;
    resting = false;
    list.rests(false);
    committed();
  };
  const onPointerDown = (event: PointerEvent): void => {
    onRest(event);
    if (event.target !== el) return;
    if (held === null) {
      doc.addEventListener("pointerup", onPointerUp, PASSIVE);
      doc.addEventListener("pointercancel", onPointerUp, PASSIVE);
      doc.addEventListener("pointermove", onPointerMove, PASSIVE);
    }
    held = event.pointerId;
    list.input("pointer");
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (SCROLL_KEYS.has(event.key)) list.input("key");
  };

  el.addEventListener("scroll", onScroll, PASSIVE);
  el.addEventListener("wheel", onWheel, PASSIVE);
  el.addEventListener("touchstart", onTouchStart, PASSIVE);
  el.addEventListener("touchmove", onTouchMove, PASSIVE);
  el.addEventListener("touchend", onTouchEnd, PASSIVE);
  el.addEventListener("touchcancel", onTouchEnd, PASSIVE);
  el.addEventListener("pointerdown", onPointerDown, PASSIVE);
  el.addEventListener("pointermove", onRest, PASSIVE);
  el.addEventListener("pointerover", onRest, PASSIVE);
  el.addEventListener("pointerleave", onLeave, PASSIVE);
  el.addEventListener("keydown", onKeyDown, PASSIVE);

  return {
    opened: () => {
      const rows = p.rows();
      make(list.open(measure(rows)), rows);
      settled(rows, false);
    },
    acted: () => {
      const rows = p.rows();
      make(list.act(), rows);
      settled(rows, false);
    },
    committed,
    dispose: () => {
      el.removeEventListener("scroll", onScroll);
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchEnd);
      el.removeEventListener("pointerdown", onPointerDown);
      el.removeEventListener("pointermove", onRest);
      el.removeEventListener("pointerover", onRest);
      el.removeEventListener("pointerleave", onLeave);
      el.removeEventListener("keydown", onKeyDown);
      lifted();
      // The room is this adapter's own: one left at the element's foot would stand under the next chat for good, since the adapter that follows holds none and writes none away.
      hold(0);
      if (resting) list.rests(false);
      resting = false;
      observer.disconnect();
      watched.clear();
    },
  };
}
