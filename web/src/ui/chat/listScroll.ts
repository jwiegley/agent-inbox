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
//   scrollbar; and a key that scrolls a list.
//
// The measure is the list's own numbers: how many entries it draws, the
// height of all it draws, the height that shows, and its offset. A row is an
// entry's element, found by the id it carries, and its box is where that
// element stands in the list's content.
//
// A move is one assignment and nothing after it: to the list's end, or to
// the top of a message's row, and nothing where that row is not drawn. The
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
// The screen is told where the list stands after every step
// (`onStanding`), and of each move that left the list's rows elsewhere than
// they stood (`onMoved`), which the place kept never is.
import { EARLIER_AT_PX, anchorOf, keepPlace } from "../../core/chat/scroll";
import type { Anchor, ChatList, Measure, Move, RowBox } from "../../core/chat/scroll";

// The list's scroll, as its screen uses it.
export interface ListScroll {
  // The chat is first drawn listed: the list goes to where reading resumes, the message `firstUnread`, or its end for null.
  opened(firstUnread: string | null): void;
  // John focused the composer, sent, took a chip or tapped Send again: the list goes to its end.
  acted(): void;
  // The list was drawn anew, or the browser found a size changed: the place is kept, and a list at its end is kept there.
  committed(): void;
  // The list's element goes: every listener and the observer with it.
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
  // A move left the list's rows elsewhere than they stood.
  onMoved: () => void;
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
// one the list opens at, where reading resumes. A chat that is listed anew,
// as a Positron chat is after a purge dropped its text, opens again.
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

// A place kept that is nearer than this to where the list stands is the
// same place. A row's box is whole pixels and an offset may hold a fraction
// of one, so the arithmetic of the place can differ from the offset by a
// hair; a change above what John reads is a pixel or more.
const SAME_PLACE_PX = 0.5;

const PASSIVE = { passive: true } as const;

// Attaches the scroll of the list `el` to `list`, the record of where it
// stands: from here on the record is told of every scroll and every input
// that scrolls, until `dispose`. Nothing is measured or moved before the
// screen's first call.
export function attachListScroll(el: HTMLElement, list: ChatList, p: ListScrollHands): ListScroll {
  // The row John reads, and where it stands under the top of what shows: taken again after every step.
  let anchor: Anchor | null = null;

  const measure = (rows: readonly RowBox[]): Measure => ({ listed: rows.length, contentHeight: el.scrollHeight, visibleHeight: el.clientHeight, offset: el.scrollTop });

  // The one assignment: the offset, at once; then the rule is told what the list reads back.
  const put = (top: number, rows: readonly RowBox[]): void => {
    el.scrollTop = top;
    list.applied(el.scrollTop, measure(rows));
  };

  // Makes `move`, where there is one and its row is drawn, and says so where it left the rows elsewhere.
  const make = (move: Move | null, rows: readonly RowBox[]): void => {
    if (move === null) return;
    const before = el.scrollTop;
    if (move.type === "end") put(el.scrollHeight - el.clientHeight, rows);
    else {
      const row = rows.find((one) => one.id === move.id);
      if (row === undefined) return;
      put(row.top, rows);
    }
    if (el.scrollTop !== before) p.onMoved();
  };

  // The end of every step: the place is taken again, and the screen told where the list stands.
  const settled = (rows: readonly RowBox[]): void => {
    anchor = anchorOf(rows, el.scrollTop);
    p.onStanding(list.standsAtEnd);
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
      if (watched.has(part)) continue;
      observer.observe(part);
      watched.add(part);
    }
    const rows = p.rows();
    if (!list.standsAtEnd) {
      const kept = keepPlace(anchor, rows, el.scrollTop);
      if (kept !== null && Math.abs(kept - el.scrollTop) >= SAME_PLACE_PX) put(kept, rows);
    }
    make(list.laidOut(measure(rows)), rows);
    settled(rows);
  };
  // A size that changed with no drawing of the list, the list's own as the on-screen keyboard comes or a part's as the type grows, is a commit too.
  const observer = new ResizeObserver(() => committed());
  observer.observe(el);

  const onScroll = (): void => {
    const rows = p.rows();
    const measured = measure(rows);
    if (list.scrolled(measured) === "johns" && measured.offset < EARLIER_AT_PX) p.onNearTop();
    settled(rows);
  };
  const onWheel = (): void => list.input("wheel");
  const onTouchStart = (): void => list.input("touchstart");
  const onTouchMove = (): void => list.input("touchmove");
  // A finger was lifted, or its touch cancelled: the touch is over once no finger remains.
  const onTouchEnd = (event: TouchEvent): void => list.input(event.touches.length > 0 ? "touchmove" : "touchend");
  const onPointerDown = (event: PointerEvent): void => {
    if (event.target === el) list.input("pointer");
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
  el.addEventListener("keydown", onKeyDown, PASSIVE);

  return {
    opened: (firstUnread) => {
      const rows = p.rows();
      make(list.open(firstUnread, measure(rows)), rows);
      settled(rows);
    },
    acted: () => {
      const rows = p.rows();
      make(list.act(), rows);
      settled(rows);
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
      el.removeEventListener("keydown", onKeyDown);
      observer.disconnect();
      watched.clear();
    },
  };
}
