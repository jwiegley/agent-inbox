// The chat list's scroll in a browser (the chat plan's Task 16; the system
// design's S7.2; the design, section 8; Review Focus 4): the one adapter
// between the list's element and core's rule of where the list stands
// (core/chat/scroll.ts). What the rule decides is held by scroll.test.ts;
// here the adapter is held to what it does with an element: what it hears and
// how it names it, the measure it takes, the one assignment a move is, the
// place it keeps, what it watches for a change of size, and what it tells
// the screen; and, under a mouse at rest (CC-213), what it hears of the
// pointer, the room it holds at the list's foot, and what it does as the
// pointer leaves. The element, its rows and the observer are stand-ins, since
// Vitest runs without a DOM; the rule is the real one, over the test's clock.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { chatEntries } from "../../src/core/chat/entries";
import { HIS_MS } from "../../src/core/chat/ground";
import { ListControls } from "../../src/core/chat/listControls";
import { ChatList, EARLIER_AT_PX, USER_SCROLL_QUIET_MS } from "../../src/core/chat/scroll";
import type { Measure, ScrollInput } from "../../src/core/chat/scroll";
import { FirstListed, attachListScroll, rowBoxes } from "../../src/ui/chat/listScroll";
import type { ListScroll } from "../../src/ui/chat/listScroll";
import { SETTLE_MS } from "../../src/core/settle";
import { handover } from "../support/chat";
import { TestClock } from "../support/clock";

// An element of the list: an entry's when it has an id, and else another part of the list, as its end is.
interface Child { id: string | null; offsetTop: number; offsetHeight: number; getAttribute(name: string): string | null }

// What hears events: the list's element, and the document it stands in.
class Hearing {
  listening: { type: string; listener: (event: unknown) => void; options: unknown }[] = [];

  readonly addEventListener = (type: string, listener: (event: unknown) => void, options?: unknown): void => {
    this.listening.push({ type, listener, options });
  };

  readonly removeEventListener = (type: string, listener: (event: unknown) => void): void => {
    this.listening = this.listening.filter((one) => one.type !== type || one.listener !== listener);
  };

  // The event `type` comes to it.
  fire(type: string, event: unknown = {}): void {
    for (const one of [...this.listening]) if (one.type === type) one.listener(event);
  }
}

// The list's element as the adapter uses it. The test lays its children out
// (`lay`), sets how much of it shows, and scrolls it as John does (`johnTo`),
// which is no assignment of the adapter's; every offset assigned to
// `scrollTop` is kept in `writes`, and is bounded to the list's range as a
// browser bounds it, then left `short` of that by a part of a pixel where a
// test says so, as a page that is zoomed reads an offset back. Its document
// hears what the adapter listens for there. The room at its foot is as tall
// as the adapter last made it (`hold`), under all that is laid, and each
// height it was given is kept in `held`.
class ListStandIn extends Hearing {
  children: Child[] = [];
  scrollHeight = 0;
  clientHeight = 0;
  short = 0;
  room = 0;
  readonly held: number[] = [];
  #laid = 0;
  readonly writes: number[] = [];
  readonly ownerDocument = new Hearing();
  #top = 0;

  get scrollTop(): number {
    return this.#top;
  }

  set scrollTop(top: number) {
    this.writes.push(top);
    this.#top = Math.max(0, this.#bounded(top) - this.short);
  }

  #bounded(top: number): number {
    return Math.max(0, Math.min(top, this.scrollHeight - this.clientHeight));
  }

  // The list's children, one under another from the top of what it draws: each a pair of its id and its height.
  lay(children: readonly (readonly [string | null, number])[]): void {
    let top = 0;
    this.children = children.map(([id, height]) => {
      const child: Child = { id, offsetTop: top, offsetHeight: height, getAttribute: (name) => (name === "data-message-id" ? id : null) };
      top += height;
      return child;
    });
    this.#laid = top;
    this.scrollHeight = Math.max(top + this.room, this.clientHeight);
    this.#top = this.#bounded(this.#top);
  }

  // The adapter's own write of the room's height: the list is as much taller, or shorter, and an offset beyond it is bounded.
  hold(px: number): void {
    this.held.push(px);
    this.room = px;
    this.scrollHeight = Math.max(this.#laid + px, this.clientHeight);
    this.#top = this.#bounded(this.#top);
  }

  // A scroll of John's, as the browser leaves the element before it tells of it.
  johnTo(top: number): void {
    this.#top = this.#bounded(top);
  }
}

// The browser's observer of sizes: what it watches, and a way for the test to make one observation.
class ObserverStandIn {
  static made: ObserverStandIn[] = [];
  readonly observed = new Set<unknown>();
  disconnected = false;
  readonly #callback: () => void;

  constructor(callback: () => void) {
    this.#callback = callback;
    ObserverStandIn.made.push(this);
  }

  observe(target: unknown): void {
    this.observed.add(target);
  }

  unobserve(target: unknown): void {
    this.observed.delete(target);
  }

  disconnect(): void {
    this.disconnected = true;
    this.observed.clear();
  }

  // One observation: a size the browser found changed.
  observation(): void {
    this.#callback();
  }
}

// Core's rule, with what the adapter told it kept: each input by its kind, and each move as the offset and the measure it was told of.
class ListTold extends ChatList {
  readonly noted: ScrollInput[] = [];
  readonly moves: { offset: number; measure: Measure }[] = [];

  override input(kind: ScrollInput): void {
    this.noted.push(kind);
    super.input(kind);
  }

  override applied(offsetAfter: number, measure: Measure): void {
    this.moves.push({ offset: offsetAfter, measure: { ...measure } });
    super.applied(offsetAfter, measure);
  }
}

// `count` messages of 100 pixels each, `m-1` first, then the list's end, of 20.
function messages(count: number, first: number = 1): (readonly [string | null, number])[] {
  const rows: (readonly [string | null, number])[] = [];
  for (let n = first; n < first + count; n += 1) rows.push(["m-" + String(n), 100]);
  return [...rows, [null, 20]];
}

// A mouse's event, and a finger's.
const MOUSE = { pointerType: "mouse" }, FINGER = { pointerType: "touch" };

interface Stage { clock: TestClock; el: ListStandIn; list: ListTold; scroll: ListScroll; observer: ObserverStandIn; nearTop: number[]; standing: boolean[]; moved: number[];
  // What else a case has told of each move, beside `moved`: nothing unless a case sets it.
  tell: () => void }

// A list of twenty messages of which 600 pixels show, so 2,020 drawn and its
// end at 1,420, with its adapter attached and nothing yet said of where it opens.
// Its device has a pointer that rests unless `canRest` says not, and its room is its last part. With `kept`, the
// element is one that a stage before it had, as it then stands, laid anew with this stage's messages: the screen
// keeps the list's element when it goes on to another chat, and attaches that chat's adapter to it.
function stage(count: number = 20, canRest: boolean = true, kept: ListStandIn | null = null): Stage {
  const clock = new TestClock(), el = kept ?? new ListStandIn(), list = new ListTold(clock.now);
  if (kept === null) el.clientHeight = 600;
  el.lay(messages(count));
  const nearTop: number[] = [], standing: boolean[] = [], moved: number[] = [];
  const scroll = attachListScroll(el as unknown as HTMLElement, list, {
    rows: () => rowBoxes(el.children),
    onNearTop: () => nearTop.push(el.scrollTop),
    onStanding: (atEnd) => standing.push(atEnd),
    onMoved: () => {
      moved.push(el.scrollTop);
      made.tell();
    },
    canRest,
    hold: (px) => el.hold(px),
    isRoom: (part) => (part as unknown) === el.children.at(-1),
  });
  const made: Stage = { clock, el, list, scroll, observer: ObserverStandIn.made.at(-1)!, nearTop, standing, moved, tell: () => undefined };
  return made;
}

// A scroll of John's by wheel to `top`, and the scroll event it causes.
function wheelTo(s: Stage, top: number): void {
  s.el.fire("wheel");
  s.el.johnTo(top);
  s.el.fire("scroll");
}

beforeEach(() => {
  ObserverStandIn.made = [];
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = ObserverStandIn;
});

afterEach(() => {
  delete (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
});

describe("a row of the list", () => {
  it("aRowIsItsElementsBoxInTheListsContentAndWhatIsNoEntryIsNoRow", () => {
    const el = new ListStandIn();
    el.lay([[null, 40], ["m-1", 100], ["m-2", 37], [null, 30], ["m-3", 250], [null, 20]]);
    expect(rowBoxes(el.children)).toEqual([{ id: "m-1", top: 40, bottom: 140 }, { id: "m-2", top: 140, bottom: 177 }, { id: "m-3", top: 207, bottom: 457 }]);
    expect(rowBoxes([])).toEqual([]);
  });
});

describe("the first drawing of a listed chat", () => {
  it("theFirstDrawingOfAListedChatOpensItAndOneListedAnewOpensItAgain", () => {
    const first = new FirstListed();
    // Not listed yet, twice; listed; drawn again listed, twice; not listed, as after a purge; listed anew; and again.
    expect([false, false, true, true, true, false, true, true].map((listed) => first.drawn(listed))).toEqual([false, false, true, false, false, false, true, false]);
    // A chat that is listed from its first drawing.
    expect(new FirstListed().drawn(true)).toBe(true);
  });
});

describe("what the adapter hears", () => {
  it("everyListenerIsPassiveAndDisposeTakesEachAwayAndEndsTheObserver", () => {
    const s = stage();
    expect(s.el.listening.map((one) => one.type).sort()).toEqual(["keydown", "pointerdown", "pointerleave", "pointermove", "pointerover", "scroll", "touchcancel", "touchend",
      "touchmove", "touchstart", "wheel"]);
    for (const one of s.el.listening) expect(one.options, one.type).toEqual({ passive: true });
    expect([ObserverStandIn.made.length, s.observer.observed.has(s.el), s.observer.disconnected]).toEqual([1, true, false]);
    // The document hears nothing for the list while no pointer is held on it.
    expect(s.el.ownerDocument.listening).toEqual([]);
    s.scroll.dispose();
    expect([s.el.listening.length, s.el.ownerDocument.listening.length, s.observer.disconnected, s.observer.observed.size]).toEqual([0, 0, true, 0]);
    expect(s.list.noted).toEqual([]);
    // What was attached decided nothing by itself: nothing was assigned, and nothing told.
    expect([s.el.writes, s.list.moves, s.standing, s.nearTop, s.moved]).toEqual([[], [], [], [], []]);
  });

  it("eachWayJohnScrollsIsNotedByItsKindBeforeTheScrollItCauses", () => {
    const s = stage();
    s.el.fire("wheel");
    s.el.fire("touchstart", { touches: { length: 1 } });
    s.el.fire("touchmove", { touches: { length: 1 } });
    s.el.fire("touchend", { touches: { length: 0 } });
    expect(s.list.noted).toEqual(["wheel", "touchstart", "touchmove", "touchend"]);
    // A touch that was cancelled is lifted too.
    s.el.fire("touchstart", { touches: { length: 1 } });
    s.el.fire("touchcancel", { touches: { length: 0 } });
    expect(s.list.noted.slice(4)).toEqual(["touchstart", "touchend"]);
    // A pointer that comes down on the list itself is on its scrollbar, and is told again when it lifts; one on a message is no scroll.
    s.el.fire("pointerdown", { target: s.el, pointerId: 1 });
    s.el.fire("pointerdown", { target: s.el.children[0], pointerId: 1 });
    s.el.ownerDocument.fire("pointerup", { pointerId: 1 });
    expect(s.list.noted.slice(6)).toEqual(["pointer", "pointerup"]);
    // The keys that scroll a list, and no other.
    for (const key of ["PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown", " "]) s.el.fire("keydown", { key });
    for (const key of ["j", "Enter", "Tab", "Escape", "ArrowLeft", "ArrowRight", "Spacebar"]) s.el.fire("keydown", { key });
    expect(s.list.noted.slice(8)).toEqual(["key", "key", "key", "key", "key", "key", "key"]);
    // No input is a scroll by itself: nothing was measured, assigned or told.
    expect([s.el.writes, s.standing, s.nearTop]).toEqual([[], [], []]);
  });

  // Two fingers, and one is lifted: the touch is not over, so the list is
  // John's for as long as the other rests, and no message that joins moves it.
  it("aTouchIsLiftedOnlyWhenNoFingerRemains", async () => {
    const s = stage();
    s.scroll.opened();
    s.el.fire("scroll");
    s.el.fire("touchstart", { touches: { length: 1 } });
    s.el.fire("touchstart", { touches: { length: 2 } });
    s.el.fire("touchend", { touches: { length: 1 } });
    expect(s.list.noted).toEqual(["touchstart", "touchstart", "touchmove"]);
    await s.clock.advance(60_000);
    expect(s.list.johnScrolls).toBe(true);
    s.el.fire("touchcancel", { touches: { length: 0 } });
    expect(s.list.noted.at(-1)).toBe("touchend");
    await s.clock.advance(USER_SCROLL_QUIET_MS);
    expect(s.list.johnScrolls).toBe(false);
  });

  // W7's Task 23. A pointer that comes down on the list's element itself is
  // on its scroll bar, and is held there until it lifts. The lift comes
  // wherever the pointer then is, so the document hears it, and only while
  // a pointer is held: the lift itself; a cancelled pointer, as a touch is
  // once it begins to scroll; and a move of that pointer with no button
  // down, which is a lift that no event told of. Another pointer's lifts
  // none.
  it("aPointerHeldOnTheListItselfIsToldAtItsLiftWhichTheDocumentHears", () => {
    const s = stage(), doc = s.el.ownerDocument;
    s.el.fire("pointerdown", { target: s.el.children[0], pointerId: 1 });   // on a message: nothing is held
    expect([s.list.noted, doc.listening]).toEqual([[], []]);
    s.el.fire("pointerdown", { target: s.el, pointerId: 1 });
    expect(s.list.noted).toEqual(["pointer"]);
    expect(doc.listening.map((one) => one.type).sort()).toEqual(["pointercancel", "pointermove", "pointerup"]);
    for (const one of doc.listening) expect(one.options, one.type).toEqual({ passive: true });
    doc.fire("pointerup", { pointerId: 2 });
    doc.fire("pointercancel", { pointerId: 2 });
    doc.fire("pointermove", { pointerId: 2, buttons: 0 });
    doc.fire("pointermove", { pointerId: 1, buttons: 1 });                  // the drag itself
    expect(s.list.noted).toEqual(["pointer"]);
    doc.fire("pointerup", { pointerId: 1 });
    expect([s.list.noted, doc.listening]).toEqual([["pointer", "pointerup"], []]);
    doc.fire("pointerup", { pointerId: 1 });                                // heard no longer
    s.el.fire("pointerdown", { target: s.el, pointerId: 3 });
    doc.fire("pointercancel", { pointerId: 3 });
    expect([s.list.noted.slice(2), doc.listening]).toEqual([["pointer", "pointerup"], []]);
    s.el.fire("pointerdown", { target: s.el, pointerId: 1 });
    doc.fire("pointermove", { pointerId: 1, buttons: 0 });
    expect([s.list.noted.slice(4), doc.listening]).toEqual([["pointer", "pointerup"], []]);
    // A second pointer that comes down while one is held takes its place: one lift, the later pointer's, ends the hold.
    s.el.fire("pointerdown", { target: s.el, pointerId: 1 });
    s.el.fire("pointerdown", { target: s.el, pointerId: 4 });
    expect(doc.listening).toHaveLength(3);
    doc.fire("pointerup", { pointerId: 1 });
    expect(s.list.noted.slice(6)).toEqual(["pointer", "pointer"]);
    doc.fire("pointerup", { pointerId: 4 });
    expect([s.list.noted.slice(6), doc.listening]).toEqual([["pointer", "pointer", "pointerup"], []]);
    // The list's element goes while a pointer is held: the rule is told that it holds the list no longer, once, and the
    // document hears nothing for it any more.
    s.el.fire("pointerdown", { target: s.el, pointerId: 1 });
    s.scroll.dispose();
    expect([s.list.noted.slice(9), doc.listening]).toEqual([["pointer", "pointerup"], []]);
    doc.fire("pointerup", { pointerId: 1 });
    expect(s.list.noted).toHaveLength(11);
  });

  // An input takes the move's offset away: the scroll event that follows it
  // is John's, though it reads the very offset the screen's move left and
  // comes long after. Without the input that same event is the screen's own.
  it("aScrollEventAfterAnInputOfJohnsIsHisThoughItReadsTheMovesOwnOffset", async () => {
    const inputs: (readonly [string, unknown])[] = [["wheel", {}], ["touchstart", { touches: { length: 1 } }], ["touchmove", { touches: { length: 1 } }],
      ["touchend", { touches: { length: 0 } }], ["touchcancel", { touches: { length: 0 } }], ["keydown", { key: "PageUp" }]];
    // A list of seven messages, 720 pixels of which 600 show: its end is at the offset 120.
    for (const [type, event] of inputs) {
      const s = stage(7);
      s.scroll.opened();                                               // the list's own move, to its end at the offset 120, under EARLIER_AT_PX
      expect([s.el.scrollTop, s.el.scrollTop < EARLIER_AT_PX]).toEqual([120, true]);
      s.el.fire(type, event);
      if (type === "touchstart" || type === "touchmove") s.el.fire("touchend", { touches: { length: 0 } });
      await s.clock.advance(60_000);
      s.el.fire("scroll");
      expect(s.nearTop, type).toEqual([120]);                          // John's: near the top, it asks for earlier messages
    }
    const s = stage(7);
    s.scroll.opened();
    s.el.fire("pointerdown", { target: s.el, pointerId: 1 });
    s.el.ownerDocument.fire("pointerup", { pointerId: 1 });
    await s.clock.advance(60_000);
    s.el.fire("scroll");
    expect(s.nearTop).toEqual([120]);
    // The screen's own: nothing of John's came between the move and its scroll event.
    const own = stage(7);
    own.scroll.opened();
    await own.clock.advance(60_000);
    own.el.fire("scroll");
    expect(own.nearTop).toEqual([]);
  });
});

describe("the measure and the moves", () => {
  // J226: every chat opens at its end, whatever John has seen of it.
  it("aChatOpenedGoesToItsEndByOneAssignment", () => {
    const s = stage();
    s.scroll.opened();
    expect([s.el.writes, s.el.scrollTop]).toEqual([[1420], 1420]);
    // The rule is told the offset as read back from the list, with the list as it then stands: its entries, not its other parts, counted.
    expect(s.list.moves).toEqual([{ offset: 1420, measure: { listed: 20, contentHeight: 2020, visibleHeight: 600, offset: 1420 } }]);
    // No row stood anywhere before the opening, so no row was left elsewhere by it: the screen is told of no move. The
    // controls under the rows begin their own wait at their first drawing (core/chat/listControls.ts).
    expect([s.list.standsAtEnd, s.standing, s.moved]).toEqual([true, [true], []]);
    // The move's own scroll event moves nothing more and asks for nothing.
    s.el.fire("scroll");
    expect([s.el.writes, s.nearTop, s.standing]).toEqual([[1420], [], [true, true]]);
  });

  // J226. A chat that opens again, as one listed anew after a purge dropped
  // its text, goes to its end again from wherever John had read, and no move
  // goes to a message: until that day a chat with an unread message opened
  // at that row's top, and stood away from its end.
  it("aChatOpenedAgainGoesToItsEndFromWhereverJohnRead", () => {
    const s = stage();
    s.scroll.opened();
    s.el.fire("scroll");
    wheelTo(s, 700);
    expect([s.el.scrollTop, s.list.standsAtEnd]).toEqual([700, false]);
    s.scroll.opened();
    expect([s.el.writes, s.el.scrollTop, s.list.standsAtEnd, s.standing.at(-1)]).toEqual([[1420, 1420], 1420, true, true]);
    // The rule is told the offset as the list reads it back, not the one assigned: here half a pixel short of the list's end.
    const zoomed = stage();
    zoomed.el.short = 0.5;
    zoomed.scroll.opened();
    expect([zoomed.el.writes, zoomed.el.scrollTop, zoomed.list.moves[0]?.offset, zoomed.list.standsAtEnd]).toEqual([[1420], 1419.5, 1419.5, true]);
  });

  // A list that shows whole is at its end where it stands: the move assigns
  // the offset it has, which moves no row, and the screen is told of no move.
  it("aMoveThatLeavesTheOffsetWhereItWasMovedNothing", () => {
    const s = stage(4);
    s.scroll.opened();
    expect([s.el.writes, s.el.scrollTop, s.moved, s.standing]).toEqual([[0], 0, [], [true]]);
  });

  it("aListNotYetListedOpensNowhereAndGoesToItsEndOnceItsEntriesAreDrawn", () => {
    const s = stage(0);
    s.scroll.opened();
    expect([s.el.writes, s.list.moves, s.moved]).toEqual([[], [], []]);
    s.el.lay(messages(20));
    s.scroll.committed();
    expect([s.el.writes, s.el.scrollTop, s.list.standsAtEnd, s.moved]).toEqual([[1420], 1420, true, []]);
    // Entries drawn in two steps after the opening, the second before the first move's scroll event has come: the list reaches its end at each.
    const late = stage(0);
    late.scroll.opened();
    late.el.lay(messages(8));
    late.scroll.committed();
    late.el.lay(messages(20));
    late.scroll.committed();
    expect([late.el.writes, late.el.scrollTop, late.list.standsAtEnd]).toEqual([[220, 1420], 1420, true]);
    // And a part that grows with no drawing of the list, as its type does once a font has come, is followed too.
    late.el.lay([...messages(20).slice(0, 19), ["m-20", 180], [null, 20]]);
    late.observer.observation();
    expect([late.el.writes, late.el.scrollTop]).toEqual([[220, 1420, 1500], 1500]);
  });

  it("aMessageThatJoinsAListAtItsEndIsFollowedAtOnce", () => {
    const s = stage();
    s.scroll.opened();
    s.el.fire("scroll");
    s.el.lay(messages(21));
    s.scroll.committed();
    // Every row drawn before stands 100 pixels higher: the screen is told of that move.
    expect([s.el.writes, s.el.scrollTop, s.moved]).toEqual([[1420, 1520], 1520, [1520]]);
    // A commit that changed nothing assigns nothing, and tells of nothing.
    s.scroll.committed();
    expect([s.el.writes, s.moved]).toEqual([[1420, 1520], [1520]]);
  });

  // Review Focus 4: while John scrolls nothing follows, and the move that
  // was refused is not made once he has stopped: the adapter keeps none.
  it("aMoveRefusedWhileJohnScrollsIsNeverMadeLater", async () => {
    const s = stage();
    s.scroll.opened();
    s.el.fire("scroll");
    s.el.fire("wheel");
    s.el.lay(messages(21));
    s.scroll.committed();
    expect([s.el.writes, s.list.standsAtEnd]).toEqual([[1420], false]);
    await s.clock.advance(60_000);
    s.scroll.committed();
    s.observer.observation();
    s.el.lay(messages(22));
    s.scroll.committed();
    expect([s.el.writes, s.el.scrollTop, s.standing.at(-1)]).toEqual([[1420], 1420, false]);
  });

  it("johnsOwnActTakesTheListToItsEndWhateverHeDoes", () => {
    const s = stage();
    s.scroll.opened();
    s.el.fire("scroll");
    s.el.fire("touchstart", { touches: { length: 1 } });
    s.el.johnTo(300);
    s.el.fire("scroll");
    expect([s.list.standsAtEnd, s.list.johnScrolls]).toEqual([false, true]);
    s.scroll.acted();
    expect([s.el.writes, s.el.scrollTop, s.list.standsAtEnd, s.standing.at(-1), s.moved]).toEqual([[1420, 1420], 1420, true, true, [1420]]);
  });

  // A tap on Send again is a touch on the list, which holds the control. The
  // act it makes ends that scroll: the message sent again, which joins a
  // moment later, is followed; and so is what grows after the message it was
  // sent from has lost its line, the content has shrunk and the browser has
  // bounded the offset, whose scroll event is no scroll of John's.
  it("afterATapOnSendAgainTheListKeepsItsEndThroughWhatFollows", async () => {
    const s = stage();
    s.scroll.opened();
    s.el.fire("scroll");
    wheelTo(s, 800);
    await s.clock.advance(5_000);
    s.el.fire("touchstart", { touches: { length: 1 } });
    s.el.fire("touchend", { touches: { length: 0 } });
    expect(s.list.johnScrolls).toBe(true);
    s.scroll.acted();
    s.el.fire("scroll");
    expect([s.el.scrollTop, s.list.standsAtEnd, s.list.johnScrolls]).toEqual([1420, true, false]);
    await s.clock.advance(40);
    s.el.lay(messages(21));                                          // the message sent again joins
    s.scroll.committed();
    s.el.fire("scroll");
    expect([s.el.scrollTop, s.list.standsAtEnd]).toEqual([1520, true]);
    await s.clock.advance(10);
    s.el.lay([["m-1", 60], ...messages(20, 2)]);                     // a message above loses its line: 40 pixels less, and the offset bounded
    s.scroll.committed();
    expect(s.el.scrollTop).toBe(1480);
    s.el.fire("scroll");                                             // the scroll event of that bound
    expect(s.list.johnScrolls).toBe(false);
    await s.clock.advance(10);
    s.el.lay([["m-1", 60], ...messages(19, 2).slice(0, 19), ["m-21", 140], [null, 20]]);   // the new message's line comes: 40 pixels more
    s.scroll.committed();
    expect([s.el.scrollTop, s.list.standsAtEnd, s.standing.at(-1)]).toEqual([1520, true, true]);
    expect(s.el.writes).toEqual([1420, 1420, 1520, 1520]);
    expect(s.nearTop).toEqual([]);
  });

  // Review Focus 4. John scrolls back with no input the list hears, as by a
  // match found in the page, and a commit that changed nothing, then the
  // browser's word of a size, read his offset before its scroll event comes:
  // the event is his, the list stands where he reads, and a message that
  // joins later assigns nothing.
  it("aScrollNoInputToldOfThatACommitReadFirstLeavesTheListWhereJohnReads", async () => {
    const s = stage();
    s.scroll.opened();
    s.el.fire("scroll");
    s.el.johnTo(900);
    s.scroll.committed();
    s.observer.observation();
    s.el.fire("scroll");
    expect([s.list.standsAtEnd, s.standing.at(-1), s.list.johnScrolls]).toEqual([false, false, true]);
    await s.clock.advance(5_000);
    s.el.lay(messages(21));
    s.scroll.committed();
    // The commit that read his offset before its event came could not know the scroll for his: the rows stood elsewhere,
    // and the screen was told of it once, which only makes the list's controls wait. Nothing was assigned.
    expect([s.el.writes, s.el.scrollTop, s.list.standsAtEnd, s.standing.at(-1), s.moved]).toEqual([[1420], 900, false, false, [900]]);
  });

  // W7's Task 23, John's report: the list jumped to its end while he dragged
  // the scroll bar. The pointer came down on the bar long before, the drag
  // moved the offset, and a commit that draws a message which joined reads
  // that offset before the drag's scroll event comes: nothing is assigned,
  // then or once he has let go.
  it("aMessageThatJoinsUnderADraggedScrollBarLeavesTheListWhereJohnPutIt", async () => {
    const s = stage();
    s.scroll.opened();
    s.el.fire("scroll");
    s.el.fire("pointerdown", { target: s.el, pointerId: 1 });
    await s.clock.advance(60_000);
    s.el.johnTo(900);
    s.el.lay(messages(21));
    s.scroll.committed();
    expect([s.el.writes, s.el.scrollTop, s.list.standsAtEnd, s.standing.at(-1)]).toEqual([[1420], 900, false, false]);
    s.el.fire("scroll");
    s.el.ownerDocument.fire("pointerup", { pointerId: 1 });
    await s.clock.advance(60_000);
    s.el.lay(messages(22));
    s.scroll.committed();
    expect([s.el.writes, s.el.scrollTop, s.standing.at(-1)]).toEqual([[1420], 900, false]);
  });

  // A bar that is held and not dragged holds the list as a finger does: a
  // message that joins is not followed. Once the pointer has lifted and the
  // quiet time has passed the list is the screen's again: it goes to its
  // end at John's act, and the next message is followed.
  it("aHeldScrollBarHoldsTheListAndALiftedOneLetsItFollowAgain", async () => {
    const s = stage();
    s.scroll.opened();
    s.el.fire("scroll");
    s.el.fire("pointerdown", { target: s.el, pointerId: 1 });
    await s.clock.advance(60_000);
    s.el.lay(messages(21));
    s.scroll.committed();
    expect([s.el.writes, s.el.scrollTop, s.list.standsAtEnd]).toEqual([[1420], 1420, false]);
    s.el.ownerDocument.fire("pointerup", { pointerId: 1 });
    await s.clock.advance(USER_SCROLL_QUIET_MS);
    s.scroll.acted();
    s.el.fire("scroll");
    s.el.lay(messages(22));
    s.scroll.committed();
    expect([s.el.writes, s.el.scrollTop, s.list.standsAtEnd]).toEqual([[1420, 1520, 1620], 1620, true]);
  });

  it("aScrollOfJohnsNearTheTopAsksForEarlierMessagesAndSaysWhereTheListStands", () => {
    const s = stage();
    s.scroll.opened();
    s.el.fire("scroll");
    wheelTo(s, EARLIER_AT_PX);                                         // at the mark is not under it
    expect([s.nearTop, s.standing.at(-1)]).toEqual([[], false]);
    wheelTo(s, EARLIER_AT_PX - 1);
    wheelTo(s, 0);
    expect(s.nearTop).toEqual([EARLIER_AT_PX - 1, 0]);
    wheelTo(s, 1420);
    expect([s.nearTop.length, s.list.standsAtEnd, s.standing.at(-1)]).toEqual([2, true, true]);
    // A scroll of John's assigns nothing.
    expect(s.el.writes).toEqual([1420]);
  });
});

describe("the place kept", () => {
  // John reads at 350, the fourth message's middle. An earlier page joins
  // above: five messages, 500 pixels. The one assignment made puts every
  // pixel he sees where it was, while his finger is down.
  it("thePlaceIsKeptWhenEarlierMessagesJoinAboveWhatJohnReads", () => {
    const s = stage();
    s.scroll.opened();
    s.el.fire("scroll");
    s.el.fire("touchstart", { touches: { length: 1 } });
    s.el.johnTo(350);
    s.el.fire("scroll");
    const before = rowBoxes(s.el.children).find((row) => row.id === "m-4")!.top - s.el.scrollTop;
    s.el.lay([...messages(5, -4).slice(0, 5), ...messages(20)]);
    s.scroll.committed();
    expect([s.el.writes, s.el.scrollTop]).toEqual([[1420, 850], 850]);
    expect(rowBoxes(s.el.children).find((row) => row.id === "m-4")!.top - s.el.scrollTop).toBe(before);
    // It is no move of the list under his finger: the screen is told of none, and the list does not stand at its end.
    expect([s.moved, s.list.standsAtEnd, s.standing.at(-1)]).toEqual([[], false, false]);
    expect(s.list.moves.at(-1)).toEqual({ offset: 850, measure: { listed: 25, contentHeight: 2520, visibleHeight: 600, offset: 850 } });
    // The next commit changes nothing above him, and assigns nothing.
    s.scroll.committed();
    s.observer.observation();
    expect(s.el.writes).toEqual([1420, 850]);
  });

  it("aMessageAboveThatGrowsOrShrinksMovesTheOffsetByExactlyThat", () => {
    const s = stage();
    s.scroll.opened();
    s.el.fire("scroll");
    wheelTo(s, 650);
    const grown = messages(20);
    grown[1] = ["m-2", 163];                                           // a folded message opened whole
    s.el.lay(grown);
    s.scroll.committed();
    expect(s.el.scrollTop).toBe(713);
    const shrunk = messages(20);
    shrunk[1] = ["m-2", 40];
    s.el.lay(shrunk);
    s.scroll.committed();
    expect([s.el.scrollTop, s.el.writes]).toEqual([590, [1420, 713, 590]]);
    // What changes under what he reads moves nothing.
    const under = [...shrunk];
    under[15] = ["m-16", 400];
    s.el.lay(under);
    s.scroll.committed();
    expect(s.el.writes).toEqual([1420, 713, 590]);
  });

  it("aListAtItsEndKeepsNoPlaceAndIsBroughtToItsEnd", () => {
    const s = stage();
    s.scroll.opened();
    s.el.fire("scroll");
    s.el.lay([...messages(5, -4).slice(0, 5), ...messages(20)]);
    s.scroll.committed();
    expect([s.el.writes, s.el.scrollTop]).toEqual([[1420, 1920], 1920]);
    // It is the rule's own move to the end, one assignment. Every row drawn before stands where it stood, under the same
    // height: the screen is told of no move.
    expect([s.list.moves.length, s.moved]).toEqual([2, []]);
  });

  // A row's box is whole pixels, and an offset may hold a fraction of one.
  // Where the row John reads begins further under the offset than the offset
  // is from the top, the arithmetic of the place differs from the offset by
  // a hair, and nothing is assigned for that: a real change above him is a
  // pixel or more.
  it("aHairsDifferenceIsNoPlaceToKeepAndAPixelIsOne", () => {
    const s = stage();
    const under = (head: number): (readonly [string | null, number])[] => [[null, head], ...messages(20)];
    s.el.lay(under(16));                                               // a part that is no entry stands over the first message
    s.scroll.opened();
    s.el.fire("scroll");
    wheelTo(s, 0.3);
    expect(16 - (16 - 0.3)).not.toBe(0.3);                             // the hair
    s.scroll.committed();
    s.observer.observation();
    expect(s.el.writes).toEqual([1436]);
    s.el.lay(under(17));
    s.scroll.committed();
    expect(s.el.writes).toHaveLength(2);
    expect(s.el.scrollTop).toBeCloseTo(1.3, 9);
  });

  it("aRowThatIsNoLongerDrawnKeepsNoPlace", () => {
    const s = stage();
    s.scroll.opened();
    s.el.fire("scroll");
    wheelTo(s, 350);
    s.el.lay(messages(10, 11));                                        // the chat was read anew, and lists other messages
    s.scroll.committed();
    expect(s.el.writes).toEqual([1420]);
  });
});

describe("what the adapter watches", () => {
  it("theListAndEachPartItHoldsAreWatchedForAChangeOfSizeAsTheyComeAndGo", () => {
    const s = stage(3);
    expect([...s.observer.observed]).toEqual([s.el]);
    s.scroll.committed();
    const first = [...s.el.children];
    // Each part but the room at the list's foot, whose height is the adapter's own to write.
    expect([...s.observer.observed]).toEqual([s.el, first[0], first[1], first[2]]);
    s.el.children = [first[1]!, first[2]!, { id: "m-4", offsetTop: 200, offsetHeight: 100, getAttribute: () => "m-4" }, first[3]!];
    s.scroll.committed();
    expect(s.observer.observed.has(first[0])).toBe(false);
    expect([...s.observer.observed]).toEqual([s.el, first[1], first[2], s.el.children[2]]);
  });

  // The on-screen keyboard comes up: the list shows less, no render says
  // so, and a list at its end is brought to its end again at the observation.
  it("anObservationIsACommitAListAtItsEndFollowsWhatShowsOfIt", () => {
    const s = stage();
    s.scroll.opened();
    s.el.fire("scroll");
    s.el.clientHeight = 300;
    s.observer.observation();
    expect([s.el.writes, s.el.scrollTop, s.list.standsAtEnd]).toEqual([[1420, 1720], 1720, true]);
    expect(s.list.moves.at(-1)?.measure).toEqual({ listed: 20, contentHeight: 2020, visibleHeight: 300, offset: 1720 });
    // A list John reads further back is left where it is when what shows of it shrinks.
    const back = stage();
    back.scroll.opened();
    back.el.fire("scroll");
    wheelTo(back, 400);
    back.el.clientHeight = 300;
    back.observer.observation();
    expect([back.el.writes, back.el.scrollTop]).toEqual([[1420], 400]);
  });

  it("theScreenIsToldWhereTheListStandsAfterEveryStep", () => {
    const s = stage();
    s.scroll.committed();                                              // drawn, not yet opened
    s.scroll.opened();
    s.el.fire("scroll");
    wheelTo(s, 900);
    wheelTo(s, 1420);
    wheelTo(s, 900);
    s.scroll.committed();
    s.scroll.acted();
    expect(s.standing).toEqual([false, true, true, false, true, false, false, true]);
  });
});

// The fix wave's W10: the screen is told of every step that left the list's
// rows elsewhere on screen or changed its box, whoever moved them: the
// adapter's own assignment, or the browser's bound of the offset when the
// list's box grows or its content shrinks, which assigns nothing. The
// controls under the list's messages then wait (core/chat/listControls.ts),
// since each stands where a control of the bottom, or another of the list's,
// stood a moment before. What moved is core's to say, of two measures of
// where the rows stand (`placesMoved`); the adapter takes the measures.
describe("what the adapter tells of the rows' places", () => {
  // A list opened at its end and still: its opening's own scroll event has come.
  function atEnd(): Stage {
    const s = stage();
    s.scroll.opened();
    s.el.fire("scroll");
    s.moved.length = 0;
    return s;
  }

  // A list John reads further back, at `top`.
  function readingAt(top: number): Stage {
    const s = atEnd();
    wheelTo(s, top);
    expect(s.moved).toEqual([]);
    return s;
  }

  // The last row's top under the top of what shows.
  const lastRow = (s: Stage): number => rowBoxes(s.el.children).at(-1)!.top - s.el.scrollTop;

  // The list's write controls, wired to the adapter as the screen wires them, with one control offered and its first wait over.
  async function wired(s: Stage): Promise<{ run: () => Promise<number> }> {
    const controls = new ListControls({ now: s.clock.now, setTimeout: s.clock.setTimeout, clearTimeout: s.clock.clearTimeout });
    s.tell = () => controls.moved();
    controls.drawn(chatEntries(handover, "UTC"), null, "chat:e6f7a8b9-1794060000");
    await s.clock.advance(SETTLE_MS);
    let wrote = 0;
    return { run: async () => {
      await controls.run(() => { wrote += 1; return Promise.resolve(); });
      return wrote;
    } };
  }

  // After a step that told the controls: nothing is begun for the settle time, and then a write is.
  async function waitsThenWrites(s: Stage, controls: { run: () => Promise<number> }): Promise<void> {
    expect(await controls.run()).toBe(0);
    await s.clock.advance(SETTLE_MS - 1);
    expect(await controls.run()).toBe(0);
    await s.clock.advance(1);
    expect(await controls.run()).toBe(1);
  }

  // The bottom shrinks, as when a pinned panel goes: the list's box grows, the browser bounds the offset, and every row of a
  // list at its end stands lower by what the bottom lost. Nothing was assigned.
  it("moreShowingAtTheEndTellsTheControls", async () => {
    const s = atEnd();
    s.el.clientHeight = 300;
    s.observer.observation();
    await s.clock.advance(SETTLE_MS);
    s.moved.length = 0;
    const controls = await wired(s);
    const [writes, was] = [s.el.writes.length, lastRow(s)];
    s.el.clientHeight = 600;
    s.el.johnTo(s.el.scrollTop);                                       // the browser's own bound of the offset
    s.observer.observation();
    expect([s.el.writes.length - writes, lastRow(s) - was, s.list.standsAtEnd]).toEqual([0, 300, true]);
    expect(s.moved).toHaveLength(1);
    // The bound's own scroll event tells nothing more.
    s.el.fire("scroll");
    expect(s.moved).toHaveLength(1);
    await waitsThenWrites(s, controls);
  });

  // The content shrinks at the end, as when a message's delivery line goes: the browser bounds the offset, and the rows above stand lower.
  it("contentThatShrankAtTheEndTellsTheControls", async () => {
    const s = atEnd();
    const controls = await wired(s);
    const shorter = messages(20);
    shorter[19] = ["m-20", 60];
    const was = rowBoxes(s.el.children).find((row) => row.id === "m-19")!.top - s.el.scrollTop;
    s.el.lay(shorter);
    s.scroll.committed();
    expect(rowBoxes(s.el.children).find((row) => row.id === "m-19")!.top - s.el.scrollTop - was).toBe(40);
    expect([s.el.writes, s.moved.length]).toEqual([[1420], 1]);
    s.el.fire("scroll");
    expect(s.moved).toHaveLength(1);
    await waitsThenWrites(s, controls);
  });

  // W7's Task 23 (the fix wave's parked B2). The content shrinks at the end with no commit and no observation to read it first, as
  // when a late font draws a message shorter: the browser bounds the offset, and the bound's scroll event is the first to read it.
  // No layout proved that bound, so the event is John's by the rule, and the list is left as it stands (scroll.test.ts,
  // theBoundIsProvedByALayoutAndAnEventBeforeAnyLayoutIsJohns). But the rows above stand lower under it, where no scroll of his put
  // them: the list draws another height than at the step before, and the controls are told, once.
  it("aJohnsEventUnderWhichTheContentShrankTellsTheControls", async () => {
    const s = atEnd();
    const controls = await wired(s);
    const shorter = messages(20);
    shorter[19] = ["m-20", 60];
    const was = rowBoxes(s.el.children).find((row) => row.id === "m-19")!.top - s.el.scrollTop;
    s.el.lay(shorter);
    s.el.fire("scroll");                                             // the bound's event, before any layout has read the offset
    expect(rowBoxes(s.el.children).find((row) => row.id === "m-19")!.top - s.el.scrollTop - was).toBe(40);
    expect([s.el.writes, s.list.johnScrolls, s.moved.length]).toEqual([[1420], true, 1]);
    // The observation that follows finds the rows where that event left them, and tells nothing more.
    s.observer.observation();
    expect([s.el.writes, s.moved.length]).toEqual([[1420], 1]);
    await waitsThenWrites(s, controls);
  });

  // Away from its end the list keeps its offset and its rows their places, but more of it shows: rows are uncovered where the
  // bottom's controls stood.
  it("moreShowingAwayFromTheEndTellsTheControls", async () => {
    const s = readingAt(400);
    s.el.clientHeight = 300;
    s.observer.observation();
    await s.clock.advance(SETTLE_MS);
    s.moved.length = 0;
    const controls = await wired(s);
    const was = lastRow(s);
    s.el.clientHeight = 600;
    s.observer.observation();
    expect([s.el.scrollTop, lastRow(s) - was, s.el.writes]).toEqual([400, 0, [1420]]);
    expect(s.moved).toHaveLength(1);
    await waitsThenWrites(s, controls);
  });

  // The place kept is no move: an earlier page joins above what John reads, the one assignment leaves every row he sees where
  // it was, and the same height shows.
  it("thePlaceKeptWithTheSameHeightTellsNothing", async () => {
    const s = readingAt(350);
    const controls = await wired(s);
    s.el.lay([...messages(5, -4).slice(0, 5), ...messages(20)]);
    s.scroll.committed();
    expect([s.el.scrollTop, s.moved]).toEqual([850, []]);
    s.el.fire("scroll");
    s.scroll.committed();
    s.observer.observation();
    expect(s.moved).toEqual([]);
    expect(await controls.run()).toBe(1);
  });

  // A message above what he reads that grows is kept from moving what he sees, by the same assignment; the rows above it,
  // out of sight, do stand elsewhere, and the controls are told once: the safe side.
  it("aMessageThatGrewAboveWhatJohnReadsTellsOnceForTheRowsAboveIt", () => {
    const s = readingAt(650);
    const grown = messages(20);
    grown[1] = ["m-2", 163];
    const was = rowBoxes(s.el.children).find((row) => row.id === "m-8")!.top - s.el.scrollTop;
    s.el.lay(grown);
    s.scroll.committed();
    expect([s.el.scrollTop, rowBoxes(s.el.children).find((row) => row.id === "m-8")!.top - s.el.scrollTop - was]).toEqual([713, 0]);
    expect(s.moved).toHaveLength(1);
  });

  // John's own scroll puts the rows where he wants them: it tells nothing, by wheel, by touch or by key, and neither does the
  // commit after it.
  it("aScrollOfJohnsTellsNothing", async () => {
    const s = atEnd();
    const controls = await wired(s);
    wheelTo(s, 900);
    s.el.fire("touchstart", { touches: { length: 1 } });
    s.el.johnTo(350);
    s.el.fire("scroll");
    s.el.fire("keydown", { key: "PageDown" });
    s.el.johnTo(800);
    s.el.fire("scroll");
    s.scroll.committed();
    expect(s.moved).toEqual([]);
    expect(await controls.run()).toBe(1);
  });

  // But his scroll cannot change what shows of the list: a box that changed is told, though the scroll that reads it first is his.
  it("aBoxThatChangedIsToldThoughAScrollOfJohnsReadItFirst", () => {
    const s = readingAt(400);
    s.el.clientHeight = 300;
    wheelTo(s, 500);
    expect(s.moved).toHaveLength(1);
    s.observer.observation();
    expect(s.moved).toHaveLength(1);
  });

  // The screen's own moves are told as ever, where a row drawn before stands elsewhere after them.
  it("theAdaptersOwnMovesAreToldWhereTheyLeftARowElsewhere", () => {
    const s = readingAt(400);
    s.scroll.acted();
    expect([s.el.scrollTop, s.moved.length]).toEqual([1420, 1]);
    // A list already at its end goes nowhere, and nothing is told.
    s.scroll.acted();
    expect(s.moved).toHaveLength(1);
    // A message joins at the end and is followed: the rows stand higher.
    s.el.lay(messages(21));
    s.scroll.committed();
    expect([s.el.scrollTop, s.moved.length]).toEqual([1520, 2]);
  });

  // The residual round's E9: a scroll event is handed on as John's only where the rule reads it as his. The opening's own
  // event is the screen's by the rule's reading, and no scroll of John's: where a row above grew before it came, and no
  // commit has read that yet, the rows stand elsewhere than at the opening, and the controls are told once, as after any
  // step that was not his. Handed on as his, it would tell of a changed box alone, and of nothing here.
  it("aScrollEventTheRuleReadsAsTheScreensOwnIsNotHandedOnAsJohns", () => {
    const s = stage();
    s.scroll.opened();
    expect([s.el.scrollTop, s.moved]).toEqual([1420, []]);
    const grown = messages(20);
    grown[1] = ["m-2", 163];
    s.el.lay(grown);
    s.el.fire("scroll");
    expect([s.el.scrollTop, s.el.writes, s.moved.length]).toEqual([1420, [1420], 1]);
  });
});

// CC-213: while a mouse rests on the list, nothing that hera brings moves
// it. What the rule decides of that is held by scroll.test.ts; here, what
// the adapter hears of the pointer, that it makes no move meanwhile and
// keeps every row where it stood, by the room at the list's foot where the
// browser would bring the list back, and that the list is laid out again as
// the pointer leaves.
describe("the list under a mouse at rest", () => {
  // A list opened at its end longer ago than his own time lasts, its opening's scroll event come, with a mouse come to rest on it.
  async function restedAtEnd(count: number = 20): Promise<Stage> {
    const s = stage(count);
    s.scroll.opened();
    s.el.fire("scroll");
    await s.clock.advance(HIS_MS);
    s.el.fire("pointermove", MOUSE);
    s.moved.length = 0;
    return s;
  }

  // The top of the row `id` under the top of what shows.
  const topOf = (s: Stage, id: string): number => rowBoxes(s.el.children).find((row) => row.id === id)!.top - s.el.scrollTop;

  it("aMouseSeenOnTheListRestsOnItAndOneThatLeftItRestsNoMore", async () => {
    for (const type of ["pointermove", "pointerover", "pointerdown"]) {
      const s = stage();
      s.scroll.opened();
      await s.clock.advance(HIS_MS);
      expect(s.list.holds, type).toBe(false);
      s.el.fire(type, { ...MOUSE, target: s.el.children[0], pointerId: 1 });
      expect(s.list.holds, type).toBe(true);
      s.el.fire("pointerleave", FINGER);                               // a finger lifted elsewhere is no leaving of the mouse
      expect(s.list.holds, type).toBe(true);
      s.el.fire("pointerleave", MOUSE);
      expect(s.list.holds, type).toBe(false);
    }
  });

  it("aFingerIsNoPointerAtRestAndADeviceWhereNothingHoversHasNone", async () => {
    const s = stage();
    s.scroll.opened();
    await s.clock.advance(HIS_MS);
    for (const type of ["pointermove", "pointerover", "pointerdown"]) s.el.fire(type, { ...FINGER, target: s.el.children[0], pointerId: 1 });
    s.el.fire("pointermove", { pointerType: "pen" });
    expect(s.list.holds).toBe(false);
    const phone = stage(20, false);
    phone.scroll.opened();
    await phone.clock.advance(HIS_MS);
    for (const type of ["pointermove", "pointerover", "pointerdown"]) phone.el.fire(type, { ...MOUSE, target: phone.el.children[0], pointerId: 1 });
    expect(phone.list.holds).toBe(false);
    // And the list of such a device follows its end as it did.
    phone.el.fire("scroll");
    phone.el.lay(messages(21));
    phone.scroll.committed();
    expect([phone.el.writes, phone.el.scrollTop]).toEqual([[1420, 1520], 1520]);
  });

  // A message joins, and another: nothing is assigned, the first row that showed stands where it stood, and the screen is
  // told that the list does not stand at its end, since its newest message is out of sight. The mouse moves within the
  // list: nothing. It leaves: the list goes to its end by one assignment, and the screen is told so and that its rows moved.
  it("aMessageThatJoinsUnderAMouseAtRestIsNotFollowedUntilTheMouseHasLeftTheList", async () => {
    const s = await restedAtEnd();
    const stood = topOf(s, "m-16");
    s.el.lay(messages(21));
    s.scroll.committed();
    s.el.lay(messages(22));
    s.scroll.committed();
    s.observer.observation();
    expect([s.el.writes, s.el.scrollTop, topOf(s, "m-16"), s.moved]).toEqual([[1420], 1420, stood, []]);
    expect([s.list.standsAtEnd, s.list.owes, s.standing.at(-1)]).toEqual([true, true, false]);
    s.el.fire("pointermove", MOUSE);
    s.el.fire("pointerover", MOUSE);
    await s.clock.advance(60_000);
    s.scroll.committed();
    expect([s.el.writes, s.el.held]).toEqual([[1420], []]);
    s.el.fire("pointerleave", MOUSE);
    expect([s.el.writes, s.el.scrollTop, s.moved]).toEqual([[1420, 1620], 1620, [1620]]);
    expect([s.list.standsAtEnd, s.list.owes, s.standing.at(-1)]).toEqual([true, false, true]);
    s.el.fire("scroll");                                               // the move's own event
    s.el.lay(messages(23));
    s.scroll.committed();                                              // and what joins next is followed at once
    expect(s.el.scrollTop).toBe(1720);
  });

  // A question is pinned: 140 pixels less of the list show. Nothing is assigned under the mouse; its leaving brings the end.
  it("aQuestionPinnedUnderAMouseAtRestIsNotFollowedUntilTheMouseHasLeftTheList", async () => {
    const s = await restedAtEnd();
    s.el.clientHeight = 460;
    s.observer.observation();
    expect([s.el.writes, s.el.scrollTop, s.standing.at(-1)]).toEqual([[1420], 1420, false]);
    s.el.fire("pointerleave", MOUSE);
    expect([s.el.writes, s.el.scrollTop, s.standing.at(-1)]).toEqual([[1420, 1560], 1560, true]);
  });

  // A panel goes: 100 pixels more of the list show, and the browser brings a list at its end back by as much, every row
  // 100 lower. Under the mouse the room at the list's foot is made what the list lacks, and the offset put back: every
  // row stands where it stood, over a gap. The mouse leaves: the room is let go and the list is at its end.
  it("aPanelThatGoesUnderAMouseAtRestLeavesEveryRowWhereItStood", async () => {
    const s = await restedAtEnd();
    const stood = topOf(s, "m-16");
    s.el.clientHeight = 700;
    s.el.lay(messages(20));
    expect(s.el.scrollTop).toBe(1320);                                 // the browser's bound
    s.observer.observation();
    expect([s.el.held, s.el.writes, s.el.scrollTop, topOf(s, "m-16")]).toEqual([[101], [1420, 1420], 1420, stood]);
    // The rule is told the list without its room: it stands past its end, which is owed.
    expect(s.list.moves.at(-1)).toEqual({ offset: 1420, measure: { listed: 20, contentHeight: 2020, visibleHeight: 700, offset: 1420 } });
    // Its newest message is in sight, over the gap: to the screen it stands at its end.
    expect([s.list.owes, s.standing.at(-1)]).toEqual([true, true]);
    s.el.fire("scroll");                                               // the event of the bound and its undoing reads the offset put back: the screen's own
    expect(s.list.johnScrolls).toBe(false);
    // The box changed, and the controls are told of that as ever; no row moved.
    expect(s.moved).toEqual([1420]);
    s.el.fire("pointerleave", MOUSE);
    expect([s.el.held, s.el.scrollTop, s.list.owes, s.standing.at(-1)]).toEqual([[101, 0], 1320, false, true]);
    expect(s.moved).toEqual([1420, 1320]);
    s.el.fire("scroll");                                               // and the event of that is the screen's own too
    expect(s.list.johnScrolls).toBe(false);
  });

  // A delivery line goes under the last message, 24 pixels: content shrank at the list's end. The same room, by a commit.
  it("contentThatShrinksUnderAMouseAtRestLeavesEveryRowWhereItStood", async () => {
    const s = await restedAtEnd();
    const stood = topOf(s, "m-16");
    const shorter = messages(20);
    shorter[19] = ["m-20", 76];
    s.el.lay(shorter);
    expect(s.el.scrollTop).toBe(1396);
    s.scroll.committed();
    expect([s.el.held, s.el.scrollTop, topOf(s, "m-16"), s.moved]).toEqual([[25], 1420, stood, []]);
    // A message joins, into the room: the room is let go by what is no longer lacked, and nothing moves.
    s.el.lay([...shorter.slice(0, 20), ["m-21", 10], [null, 20]]);
    s.scroll.committed();
    expect([s.el.held, s.el.scrollTop, topOf(s, "m-16")]).toEqual([[25, 15], 1420, stood]);
    s.el.lay([...shorter.slice(0, 20), ["m-21", 100], [null, 20]]);
    s.scroll.committed();
    expect([s.el.held, s.el.scrollTop, topOf(s, "m-16"), s.moved]).toEqual([[25, 15, 0], 1420, stood, []]);
    s.el.fire("pointerleave", MOUSE);
    expect(s.el.scrollTop).toBe(1496);
  });

  // A list John reads further back, 40 from its end, is brought back by the browser too when more of it shows than it has
  // left: under the mouse it stands where he reads, now past its end, its newest message in sight over a gap. The mouse
  // leaves: the room goes, and the list is where the browser bounds it, at its end, as it came to stand before this rule;
  // the rule is told of that as the screen's own move.
  it("aListReadFurtherBackKeepsItsPlaceUnderAMouseAtRestThoughMoreOfItShows", async () => {
    const s = await restedAtEnd();
    wheelTo(s, 1380);
    await s.clock.advance(USER_SCROLL_QUIET_MS);
    expect(s.list.standsAtEnd).toBe(false);
    s.el.clientHeight = 700;
    s.el.lay(messages(20));
    s.observer.observation();
    expect([s.el.held, s.el.scrollTop, s.list.standsAtEnd, s.list.owes]).toEqual([[61], 1380, true, true]);
    s.el.fire("pointerleave", MOUSE);
    expect([s.el.held, s.el.scrollTop, s.list.standsAtEnd, s.list.owes]).toEqual([[61, 0], 1320, true, false]);
    expect(s.list.moves.at(-1)?.offset).toBe(1320);
    // And one read far back has nothing brought back, and is given no room.
    const far = await restedAtEnd();
    wheelTo(far, 600);
    await far.clock.advance(USER_SCROLL_QUIET_MS);
    far.el.clientHeight = 700;
    far.el.lay(messages(20));
    far.observer.observation();
    far.el.fire("pointerleave", MOUSE);
    expect([far.el.held, far.el.writes, far.el.scrollTop, far.list.standsAtEnd]).toEqual([[], [1420], 600, false]);
  });

  // The room is let go as it is no longer lacked: by a scroll of his back up the list, never grown by one down it.
  it("theRoomIsLetGoAsJohnScrollsBackAndNeverGrowsByAScroll", async () => {
    const s = await restedAtEnd();
    s.el.clientHeight = 700;
    s.el.lay(messages(20));
    s.observer.observation();
    expect(s.el.held).toEqual([101]);
    wheelTo(s, 1400);
    expect(s.el.held).toEqual([101, 81]);
    wheelTo(s, 1401);
    expect(s.el.held).toEqual([101, 81]);
    wheelTo(s, 1300);
    expect(s.el.held).toEqual([101, 81, 0]);
  });

  // His own act under the mouse at rest: the list goes to its end at once, the room let go, and what the act brings in his own time is followed.
  it("hisOwnActGoesToTheEndAtOnceUnderAMouseAtRest", async () => {
    const s = await restedAtEnd();
    s.el.lay(messages(21));
    s.scroll.committed();
    expect(s.el.scrollTop).toBe(1420);
    s.scroll.acted();
    expect([s.el.scrollTop, s.list.owes, s.standing.at(-1)]).toEqual([1520, false, true]);
    s.el.fire("scroll");
    s.el.lay(messages(22));
    s.scroll.committed();                                              // the message he sent
    expect(s.el.scrollTop).toBe(1620);
    s.el.fire("scroll");
    await s.clock.advance(HIS_MS);
    s.el.lay(messages(23));
    s.scroll.committed();                                              // the session's reply, by hera's word
    expect([s.el.scrollTop, s.standing.at(-1)]).toEqual([1620, false]);
    // And past its end over a room, his act lets the room go.
    const gap = await restedAtEnd();
    gap.el.clientHeight = 700;
    gap.el.lay(messages(20));
    gap.observer.observation();
    gap.scroll.acted();
    expect([gap.el.held, gap.el.scrollTop]).toEqual([[101, 0], 1320]);
  });

  // What the screen says is his own (the rule's `his`): the drawing that follows brings the end that is owed.
  it("aDrawingAfterWhatIsHisOwnBringsTheEndThatIsOwed", async () => {
    const s = await restedAtEnd();
    s.el.lay(messages(21));
    s.scroll.committed();
    s.list.his();
    s.scroll.committed();
    expect([s.el.writes, s.el.scrollTop]).toEqual([[1420, 1520], 1520]);
  });

  // The list's element goes while the mouse rests on it: the rule is told that none rests there, so that the element that follows is held by none.
  it("aListThatGoesUnderAMouseAtRestIsHeldByNone", async () => {
    const s = await restedAtEnd();
    expect(s.list.holds).toBe(true);
    s.scroll.dispose();
    expect(s.list.holds).toBe(false);
  });

  // Audit 56's F1. The screen keeps the list's element when a key takes it on to the next chat of the pass: the
  // adapter of the chat that was is let go, and the next chat's is attached to the same element. A room held for the
  // first is let go with its adapter: left at the element's foot, the adapter that follows, which holds none, would
  // never write it away, and the next chat would open at its end over that much of nothing, through every leaving
  // of the mouse.
  it("theRoomIsLetGoWithItsAdapterAndTheChatThatFollowsOnTheSameElementStandsAtItsTrueEnd", async () => {
    const a = await restedAtEnd();
    a.el.clientHeight = 700;
    a.el.lay(messages(20));
    a.observer.observation();
    expect([a.el.held, a.el.room]).toEqual([[101], 101]);
    a.scroll.dispose();
    expect([a.el.held, a.el.room, a.list.holds]).toEqual([[101, 0], 0, false]);
    // The chat that follows, of thirty messages: 3,020 drawn, of which 700 show, its end at 2,320.
    const b = stage(30, true, a.el);
    b.scroll.opened();
    b.el.fire("scroll");
    expect([b.el.room, b.el.scrollHeight, b.el.scrollTop, b.standing.at(-1)]).toEqual([0, 3020, 2320, true]);
    b.el.fire("pointermove", MOUSE);
    b.el.fire("pointerleave", MOUSE);
    await b.clock.advance(60_000);
    b.scroll.committed();
    expect([b.el.held, b.el.scrollTop]).toEqual([[101, 0], 2320]);
  });

  // Audit 56's F2. A list within the slack of its end owes nothing: five pixels go from its last message, the room
  // keeps every row where it stood, and the list stands five past its end, which is at it. The mouse leaves: no
  // move is owed, and the room is let go all the same, so that no gap of a few pixels stays under the newest
  // message; the rule is told where the browser then left the offset, as a move of the screen's own.
  it("aRoomUnderAListWithinTheSlackOfItsEndIsLetGoAsTheMouseLeavesThoughNothingIsOwed", async () => {
    const s = await restedAtEnd();
    const shorter = messages(20);
    shorter[19] = ["m-20", 95];
    s.el.lay(shorter);
    expect(s.el.scrollTop).toBe(1415);
    s.scroll.committed();
    expect([s.el.held, s.el.scrollTop, s.list.owes, s.standing.at(-1)]).toEqual([[6], 1420, false, true]);
    s.el.fire("pointerleave", MOUSE);
    expect([s.el.held, s.el.scrollTop, s.list.owes, s.standing.at(-1)]).toEqual([[6, 0], 1415, false, true]);
    expect(s.list.moves.at(-1)).toEqual({ offset: 1415, measure: { listed: 20, contentHeight: 2015, visibleHeight: 600, offset: 1415 } });
    s.el.fire("scroll");
    expect(s.list.johnScrolls).toBe(false);
  });
});
