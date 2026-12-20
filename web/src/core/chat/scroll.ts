// Where a chat's list stands as John reads it, and what brings its end into
// sight (the system design's S7.2; the design, section 8). Three parts.
//
// `ChatScroll` is ChatScroll.swift, rule for rule but for the opening. The
// list runs over the chat's pinned bottom, the pinned questions and the
// composer, and what shows of it grows and shrinks as the keyboard, the
// pinned panels and the composer do. A list that stands at its end keeps its
// newest message in sight through all of that: when a message joins, a
// delivery line changes, the keyboard comes up or goes, a question is pinned
// or a panel collapses, it is brought to its end again. A list John has
// scrolled back to read is left where he reads, whatever joins. The list
// goes to its end, from wherever it stood, when the chat opens and at John's
// own acts.
//
// That rule yields to a pointer at rest (CC-213; John's own word, quoted at
// the head of ground.ts: what is under his cursor never changes but by him).
// While a mouse rests on the list, nothing that hera brings moves the list:
// not a message that joins, a delivery line that changes, a question pinned,
// nor a panel that comes, collapses or goes. A list that stood at its end
// then stands short of it, or past it, and its end is owed (`owes`): it is
// brought there by the first layout that the pointer no longer holds, which
// the screen makes as the pointer leaves the list. A move of the pointer
// within the list ends nothing, as on the bottom's ground. What is his own
// is never held: his act and the chat's initial placement each go to the
// end at once; whatever changes in the HIS_MS after his act, after a key of
// his, or after a drawing in which a write of his is on its way or has just
// ended (`his`), which is the page's own work between his act and its
// drawing; and his scroll, which is judged as ever. A finger is no pointer
// at rest, and a device that says nothing of it hovers has none: the screen
// then says so of none, and the on-screen keyboard is followed as it was.
//
// Every chat opens at its end, its newest message in sight, whatever John
// has seen of it (J226 of 2026-12-16: "it should never start at the top of
// that history"). The native rule opened a chat with an unread agent message
// at the first of them, and this client kept it until that day: in a chat he
// had never opened every message was unread, so it opened at its top, and
// what was asked of him stood a long scroll below. No move goes to a message
// any more, and nothing is kept of what he has seen of a chat: the mark of
// the last message seen (store/marks.ts) said only where a chat opened.
//
// `ChatList` is the browser's rule around that one, and this client's own.
// The native screen is told when John's finger moves the list or the list
// still coasts from it; a browser tells of no such phases, only of scroll
// events, which read alike whoever caused them. Every scroll event is John's
// unless the screen can prove it its own: its own move's, or the browser's
// bound of the offset after a layout that left the list beyond its new end,
// which that layout judged; a move that keeps the list at its end is
// answered only while he does not scroll; and no move is kept for later
// but the one that a pointer at rest held back.
// He scrolls for as long as a finger is down on the list, and for as long
// as a pointer is down on the list's own scroll bar: a drag of the bar may
// begin long after the pointer came down, and a commit may read the offset
// it left before its scroll event has come.
//
// The place kept (`anchorOf`, `keepPlace`) is for a list that does not stand
// at its end when what lies above what John reads changes height.
//
// The screen keeps one `ChatList` while it shows a chat, tells it what
// happens, and makes the moves it answers with, each at once or not at all;
// it decides nothing of this itself. Every number here is in CSS pixels.
import { HIS_MS } from "./ground";

// One measure of the list, as its screen takes it at each change.
export interface Measure {
  // How many entries the list holds.
  listed: number;
  // The height of all the list draws, less the room its adapter holds at its foot under a pointer at rest.
  contentHeight: number;
  // The height of the list that shows, over the pinned bottom and under the bars.
  visibleHeight: number;
  // How far the list is scrolled, its `scrollTop`: from the top of what it draws to the top of what shows.
  offset: number;
}

// Within this many pixels of its end a list stands at it.
export const SLACK_PX = 8;

// The offset at which the end of what the list draws is at the lower edge of
// what shows; 0 for a list that shows whole.
export function endOffset(m: Measure): number {
  return Math.max(0, m.contentHeight - m.visibleHeight);
}

// Whether the list stands at its end: its newest entry in sight over the
// pinned bottom, within SLACK_PX. A list that shows whole does, and so does
// one pulled past its end. A list that holds no entry stands nowhere: the
// entries drawn into it are taken to their end by the chat's opening, which
// stands the list there, and by no measure before it.
export function standsAtEnd(m: Measure): boolean {
  return m.listed > 0 && m.offset >= endOffset(m) - SLACK_PX;
}

// Whether the list is left past its end, a gap under its newest entry, as
// when what shows grew under it.
function isPastEnd(m: Measure): boolean {
  return m.offset > endOffset(m) + SLACK_PX;
}

// Whether `next` draws or shows otherwise than `old`: another count of
// entries, another height of what the list draws, or of what shows. The
// offset is no part of it.
function laysOutOtherwise(old: Measure, next: Measure): boolean {
  return next.listed !== old.listed || next.contentHeight !== old.contentHeight || next.visibleHeight !== old.visibleHeight;
}

// An offset this near the end is at it, for `boundBy`: a browser gives the
// two heights the end is counted from in whole pixels and the offset with a
// fraction of one, on a screen of more than one device pixel a CSS pixel or
// a page that is zoomed.
export const BOUND_WITHIN_PX = 1;

// Whether the browser bound the offset when the list went from `old` to
// `next`, by the two measures alone: `next` draws or shows otherwise than
// `old`; the offset `old` had lies beyond the end of `next`, where it can no
// longer be; and the offset of `next` is within BOUND_WITHIN_PX of that end,
// where a browser puts an offset it bounds, so nothing else moved the list
// besides. Whether the offset moved is not asked. Where the list's true end
// lies a fraction of a pixel beyond the end its whole heights give, an
// offset that stands at it reads as beyond that end and under a pixel from
// it, and a layout that draws or shows otherwise proves a bound there though
// the browser moved nothing and owes no scroll event: the list is then at
// its end, as a bound leaves it. An offset that changed with no such change,
// or that came to stand anywhere else, is no bound, whoever moved it.
export function boundBy(old: Measure, next: Measure): boolean {
  const end = endOffset(next);
  return laysOutOtherwise(old, next) && old.offset > end && Math.abs(next.offset - end) < BOUND_WITHIN_PX;
}

// Kept over what a list lacks, in `roomFor`: a scroller's own measures are
// whole pixels where its content's are not, and a room short by a part of a
// pixel would let the browser bring the list back by that part.
export const ROOM_SLACK_PX = 1;

// The room the list `m` needs at its foot to stand at its offset: what it
// lacks under the lower edge of what shows, in whole pixels with
// ROOM_SLACK_PX over; nothing where what it draws reaches that edge, and
// nothing at the list's top, where a browser brings no list back. It is
// what the list's adapter holds there under a pointer at rest (`holds`),
// when more of the list came to show or its content shrank: a browser
// bounds an offset that lies beyond what a list draws, and every row then
// stands lower, under the pointer, by a move that nothing here made.
export function roomFor(m: Measure): number {
  const lacks = m.offset + m.visibleHeight - m.contentHeight;
  return m.offset > 0 && lacks > 0 ? Math.ceil(lacks) + ROOM_SLACK_PX : 0;
}

// A move of the list the screen makes: to the list's end, the end of what it
// draws at the lower edge of what shows. It is the one move there is: until
// J226 a chat opened at a message, its top at the top of what shows.
export type Move = { type: "end" };

export class ChatScroll {
  #standsAtEnd = false;

  // Whether the list stands at its end, by John's last act or the last
  // measure, so that it is kept there. A move to the end that is still under
  // way leaves it true.
  get standsAtEnd(): boolean {
    return this.#standsAtEnd;
  }

  // The chat opened, or its screen shows again: the list goes to its end,
  // its newest message in sight, and stands there, whatever John has seen of
  // the chat (J226).
  opened(): Move {
    this.#standsAtEnd = true;
    return { type: "end" };
  }

  // John took the composer's focus, sent a message, took a chip or tapped
  // Send again: the list goes to its end, from wherever he read, and stands
  // there.
  johnActed(): Move {
    this.#standsAtEnd = true;
    return { type: "end" };
  }

  // The list's measure changed from `old` to `next`; `johnScrolls` while he
  // moves the list or it still coasts from him. Answers the move that keeps a
  // list at its end there, null where none is owed.
  //
  // While John scrolls, the list stands where its measure says and nothing
  // else moves it. Otherwise a change of the offset alone is the screen's own
  // move, or the list settling: one that reaches the end leaves the list
  // standing there, and one that does not, as a move still under way, changes
  // nothing. A change of what the list draws or of how much of it shows is
  // followed where the list stood at its end before it: it is brought to its
  // end again when the change left it short of it or past it.
  //
  // The list stood at its end by what is kept here; or, when it kept its
  // offset through the change, by `old`: a list that showed whole before
  // the change stood at its end though nothing here was told so, and what
  // no longer fits is followed. Entries drawn where there were none stood
  // nowhere before (`standsAtEnd`), and a list whose offset moved as what it
  // draws changed was moved by something else: each stands where `next`
  // says.
  measured(old: Measure, next: Measure, johnScrolls: boolean): Move | null {
    if (johnScrolls) {
      this.#standsAtEnd = standsAtEnd(next);
      return null;
    }
    if (!laysOutOtherwise(old, next)) {
      if (standsAtEnd(next)) this.#standsAtEnd = true;
      return null;
    }
    const stood = this.#standsAtEnd || (standsAtEnd(old) && old.offset === next.offset);
    if (!stood) {
      this.#standsAtEnd = standsAtEnd(next);
      return null;
    }
    this.#standsAtEnd = true;
    return standsAtEnd(next) && !isPastEnd(next) ? null : { type: "end" };
  }
}

// For this long after John's last scroll he still scrolls: a wheel's or a
// touch's momentum sends its scroll events for a while after the input that
// began it, and a browser names no end of it.
export const USER_SCROLL_QUIET_MS = 200;

// A scroll of John's that leaves the offset under this asks for earlier
// messages. The list's adapter reads it by name; nothing here does.
export const EARLIER_AT_PX = 200;

// What tells of a scroll of John's before the scroll event it causes: a
// wheel, a touch that began, moved or was lifted (one that was cancelled is
// lifted too), a key that scrolls, a pointer that came down on the scroll
// bar (`pointer`) or was lifted from it (`pointerup`).
export type ScrollInput = "wheel" | "touchstart" | "touchmove" | "touchend" | "key" | "pointer" | "pointerup";

export class ChatList {
  readonly #now: () => number;
  readonly #scroll = new ChatScroll();
  // The last measure the list was given, a copy of its own; none before the first.
  #last: Measure | null = null;
  // The time of John's last scroll; none before his first.
  #johnAt: number | null = null;
  #touchDown = false;
  // A pointer is down on the list's scroll bar.
  #pointerDown = false;
  // The offset the screen's last move left, until its scroll event comes or
  // anything of John's does; none otherwise. A move that left the offset
  // where it was has no scroll event: its offset then stays until the next
  // event, which is the screen's own only if it reads that very offset.
  #own: number | null = null;
  // The offset at which a layout found the list bound by the browser
  // (`boundBy`), while John did not scroll, until anything of his comes, a
  // move is made, or a layout or a scroll event reads another offset; none
  // otherwise. The scroll event that reads this very offset is the bound's.
  #bound: number | null = null;
  // A mouse rests on the list, as the screen last said.
  #rests = false;
  // An empty opening has not yet placed its first drawn entries.
  #initialPosition = false;
  // When John last did something that is no scroll: his act or what the screen says is his own (`his`); none before the first.
  #hisAt: number | null = null;
  // A layout was judged under a pointer at rest since the screen's last move: only then is an end owed.
  #held = false;

  // `now` is the page's clock, in milliseconds.
  constructor(now: () => number) {
    this.#now = now;
  }

  // Whether the list stands at its end, so that it is kept there (`ChatScroll`).
  get standsAtEnd(): boolean {
    return this.#scroll.standsAtEnd;
  }

  // Whether John scrolls: while a touch is down, while a pointer is down on
  // the scroll bar, and until USER_SCROLL_QUIET_MS have passed since his
  // last scroll. A clock that reads before his last scroll was set back: the
  // time begins anew from what it reads now, so that it never lasts longer
  // than itself.
  get johnScrolls(): boolean {
    if (this.#touchDown || this.#pointerDown) return true;
    if (this.#johnAt === null) return false;
    const now = this.#now();
    if (now < this.#johnAt) this.#johnAt = now;
    return now - this.#johnAt < USER_SCROLL_QUIET_MS;
  }

  // A mouse came to rest on the list (`on`), or rests on it no more: it left
  // the list, for another part of the page or for none. Nothing is answered:
  // the screen lays the list out again as the pointer leaves, and `laidOut`
  // answers the end that is owed.
  rests(on: boolean): void {
    this.#rests = on;
  }

  // Something of John's own that is no act on the list and no scroll: a key
  // he typed, a key the chat took, a drawing in which a write of his is on
  // its way or has just ended. What changes in the next HIS_MS is his own,
  // and no pointer at rest holds it; an end that is owed is answered by the
  // next layout.
  his(): void {
    this.#hisAt = this.#now();
  }

  // Whether John did something that is no scroll less than HIS_MS ago. A
  // clock that reads before it was set back, and the act is then forgotten,
  // so that it never lasts longer than its time.
  #fresh(): boolean {
    if (this.#hisAt === null) return false;
    const passed = this.#now() - this.#hisAt;
    if (passed >= 0 && passed < HIS_MS) return true;
    this.#hisAt = null;
    return false;
  }

  // Whether a pointer at rest holds the list now: a mouse rests on it, and
  // nothing of John's own is fresh. The list's adapter then keeps every row
  // where it stands, and no move to the end is answered.
  get holds(): boolean {
    return this.#rests && !this.#fresh();
  }

  // Whether the list's end is owed: it stood at its end, a layout under a
  // pointer at rest left it short of that end or past it, and neither a move
  // of the screen's nor a scroll of John's has put it elsewhere since. Such a
  // list does not show its newest entry, though it is kept as one that
  // stands at its end (`standsAtEnd`).
  get owes(): boolean {
    const last = this.#last;
    return this.#held && this.#scroll.standsAtEnd && last !== null && last.listed > 0 && (!standsAtEnd(last) || isPastEnd(last));
  }

  // The chat opened, or its screen shows again (`ChatScroll.opened`). The
  // move to the end is answered while the measure lists an entry, null while
  // it lists none: the list stands at its end from here on either way, so
  // one whose entries are drawn later goes there once they are, by `laidOut`.
  // The screen calls this when the list is first drawn listed. The initial
  // positioning is his own; a later unrelated layout is not part of that act.
  open(measure: Measure): Move | null {
    this.#initialPosition = measure.listed === 0;
    const move = this.#scroll.opened();
    this.#last = { ...measure };
    this.#bound = null;
    return measure.listed > 0 ? move : null;
  }

  // John focused the composer, sent, took a chip or tapped Send again
  // (`ChatScroll.johnActed`). The screen makes this move whatever
  // `johnScrolls` says: it is his own act, and it comes after his tap was
  // delivered.
  //
  // His act ends his scroll: it is the newest thing he did, and it is no
  // scroll. A tap on a control of the list, as Send again, is itself a touch
  // on the list, noted as a scroll of his a moment before the act; left to
  // run, its quiet time would hold the list still while the message his act
  // sends joins, unfollowed, and the list would stand short of its end from
  // then on. A finger that is still down keeps him scrolling, and so does a
  // pointer still down on the scroll bar.
  //
  // And no pointer at rest holds it, nor what it brings in the next HIS_MS
  // (`his`): the message he sent joins under a mouse left on the list.
  act(): Move {
    this.#johnAt = null;
    this.#hisAt = this.#now();
    return this.#scroll.johnActed();
  }

  // John's input that scrolls, noted before the scroll it causes. A touch
  // that began is down until one is lifted, and a pointer that came down on
  // the scroll bar is down until it is lifted. Every kind is a scroll of
  // John's now, and takes away the offset the screen's last move left and
  // the one a bound left: the scroll event that follows is his, though it
  // reads that offset, however late it comes.
  input(kind: ScrollInput): void {
    if (kind === "touchstart") this.#touchDown = true;
    if (kind === "touchend") this.#touchDown = false;
    if (kind === "pointer") this.#pointerDown = true;
    if (kind === "pointerup") this.#pointerDown = false;
    this.#johnAt = this.#now();
    this.#own = null;
    this.#bound = null;
  }

  // A scroll event, the list measured as it then stands. It is the screen's
  // own only when the screen's last move left an offset that nothing of
  // John's took away since, the measure's offset equals it, and John does not
  // scroll.
  //
  // It is the browser's own bound only when a layout proved one (`boundBy`,
  // in `laidOut`), the measure's offset is the very offset that layout read,
  // and John does not scroll: content shrank, or more of the list came to
  // show, the browser brought the offset back to the list's new end, and
  // `laidOut` was told of the list so and judged it, standing at its end. The
  // event then tells of no scroll since, and nothing is noted for it. Taken
  // for John's, it would begin his quiet time, in which what grows next at
  // the list's end is not followed, and the list would stand short of its end
  // from then on: as after Send again, where the message it is sent from
  // loses its line and its control a moment before the new message's line
  // comes.
  //
  // Every other scroll event is John's, whatever caused it: it is a scroll of
  // his now. Among them is the event of a scroll that no input told of (a
  // match found in the page, the focus brought into sight, a key pressed
  // outside the list) whose offset a commit read before the event came: that
  // commit proved no bound, since an offset that moved by itself is none, so
  // the event is his and the list stands where its measure says. Taking a
  // scroll of the screen's for John's can only leave the list unfollowed;
  // taking John's for the screen's is the native defect, and neither proof
  // can: each holds only at an offset the screen itself judged, a move's or
  // a bound's at the list's end, with nothing of John's heard since.
  //
  // The screen's own event, and the bound's, each say where the offset
  // stands and no more: a change of what the list draws or shows that the
  // measure carries besides is `laidOut`'s to judge, whose answer the screen
  // can make, where an answer given here would be lost. So a bound's event
  // that comes after the on-screen keyboard took a part of the list leaves
  // that change to be laid out, and the end is brought into sight then.
  // John's event only reads where the list stands, by the measure whole.
  scrolled(measure: Measure): "own" | "johns" | "bound" {
    const last = this.#last ?? measure;
    const scrolls = this.johnScrolls;
    const own = this.#own !== null && measure.offset === this.#own && !scrolls;
    const bound = this.#bound !== null && measure.offset === this.#bound && !scrolls;
    this.#own = null;
    if (own) {
      const moved = { ...last, offset: measure.offset };
      this.#scroll.measured(last, moved, false);
      this.#last = moved;
      this.#bound = null;
      return "own";
    }
    if (bound) return "bound";
    this.#johnAt = this.#now();
    this.#scroll.measured(last, measure, true);
    this.#last = { ...measure };
    this.#bound = null;
    return "johns";
  }

  // A change of what the list draws or of how much of it shows: a commit, a
  // resize of the list or of its content. Answers the move that keeps a list
  // at its end there (`ChatScroll.measured`), which is null whenever John
  // scrolls. The screen makes the move at once or not at all: nothing is kept
  // here to make later, and the next change is judged afresh from where the
  // list then stands.
  //
  // A layout that proves a bound (`boundBy`) while John does not scroll
  // leaves its offset for the bound's scroll event. A later layout that
  // reads that same offset leaves it too, the event still being owed: a
  // commit that changed nothing, or the browser's word of a size, often
  // comes before it. One that reads any other offset takes it away, since
  // something moved the list since and no layout says what.
  //
  // Under a pointer at rest (`holds`) no move is answered: the list is
  // judged as ever, so that one which stood at its end is kept as such, and
  // the end it is left short of, or past, is owed (`owes`). The first layout
  // that no pointer holds, while John does not scroll, answers that end,
  // though it changed nothing itself: the screen lays the list out as the
  // pointer leaves it, and at each drawing.
  laidOut(measure: Measure): Move | null {
    const old = this.#last ?? measure;
    const scrolls = this.johnScrolls;
    const initial = this.#initialPosition && measure.listed > 0;
    if (initial) this.#initialPosition = false;
    const move = this.#scroll.measured(old, measure, scrolls);
    if (!scrolls && boundBy(old, measure)) this.#bound = measure.offset;
    else if (measure.offset !== this.#bound) this.#bound = null;
    this.#last = { ...measure };
    if (scrolls) return move;
    if (this.holds && !initial) {
      this.#held = true;
      return null;
    }
    return move ?? (this.owes ? { type: "end" } : null);
  }

  // The screen made a move: `offsetAfter` is the offset it left, as read back
  // from the list, and `measure` the list as it then stands. Nothing is owed
  // from before it: only a layout judged under a pointer at rest after this
  // owes an end again.
  applied(offsetAfter: number, measure: Measure): void {
    this.#own = offsetAfter;
    this.#last = { ...measure };
    this.#bound = null;
    this.#held = false;
  }
}

// A row of the list, in the list's content coordinates: 0 is the top of what
// the list draws.
export interface RowBox { id: string; top: number; bottom: number }

// What John reads: a row, and its top less the offset, which is where its top
// stands under the top of what shows (negative for a row that begins above
// it).
export interface Anchor { id: string; delta: number }

// The row that holds the place of a list scrolled to `offset`: the first of
// `rows`, in the list's order, whose bottom is below the offset, so the first
// of which anything shows. Null for a list that draws no row, or none so far
// down.
export function anchorOf(rows: readonly RowBox[], offset: number): Anchor | null {
  const row = rows.find((one) => one.bottom > offset);
  return row === undefined ? null : { id: row.id, delta: row.top - offset };
}

// The offset that puts the anchor's row where it was, now that the list
// draws `rows`: its top less the anchor's delta. Null when the list at
// `offset` has it there already, so that nothing is assigned; when the row is
// no longer drawn; and when there is no anchor.
export function keepPlace(anchor: Anchor | null, rows: readonly RowBox[], offset: number): number | null {
  if (anchor === null) return null;
  const row = rows.find((one) => one.id === anchor.id);
  if (row === undefined) return null;
  const kept = row.top - anchor.delta;
  return kept === offset ? null : kept;
}
