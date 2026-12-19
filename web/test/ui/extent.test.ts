// The Inbox's list keeps its extent when a row John himself dealt with
// leaves it (src/ui/look/extent.ts): the rule, how much room the scroller
// needs at the list's foot and when it is let go, is plain code, held here
// on a stand-in for a scroller that is brought back as a browser's is; with
// the screen's wiring and the sheet's one rule. That no row over the one
// that left moves, that the rows under it slide, and that an Undo puts
// every row back, are read in a browser (e2e/stable.spec.ts).
import { describe, expect, it } from "vitest";
import { afterDrawing, beforeHisRowLeaves, beforeRowsOfWhatWasLeave, heldAfter, letGoAsItScrolls, roomFor, SLACK_PX, whenNoPointerRests } from "../../src/ui/look/extent";
import { readText } from "../support/node";

// A list in its scroller, as the module sees the two: the rows of the list by their items and heights, over `above` pixels of what stands over them; the
// room at the list's foot, as tall as the last `--held` written on it; and a scroller of `shown` pixels that cannot stand further down than its content
// reaches, and is brought back at any reading of it, as a browser's is at a layout.
class ListStandIn {
  rows: [string, number][];
  menuBottom: number | null = null;
  readonly written: string[] = [];
  #scrolled = 0;
  #held = 0;
  #listeners: (() => void)[] = [];
  readonly #above: number;
  readonly #shown: number;

  constructor(p: { above: number; shown: number; rows: [string, number][] }) {
    this.#above = p.above;
    this.#shown = p.shown;
    this.rows = p.rows;
  }

  get content(): number {
    return this.#above + this.rows.reduce((sum, [, height]) => sum + height, 0);
  }

  get scrollHeight(): number {
    return Math.max(this.#shown, this.content + this.#held);
  }

  get scrolled(): number {
    this.#scrolled = Math.max(0, Math.min(this.#scrolled, this.scrollHeight - this.#shown));
    return this.#scrolled;
  }

  get held(): number {
    return this.#held;
  }

  get listening(): number {
    return this.#listeners.length;
  }

  // The scroller scrolled to `top` by his hand, as far as it goes, and its listeners told.
  scrollTo(top: number): void {
    this.#scrolled = top;
    void this.scrolled;
    for (const listener of [...this.#listeners]) listener();
  }

  // The list as the module is handed it.
  get list(): Element {
    const page = this;
    const scroller = {
      get scrollTop(): number { return page.scrolled; },
      get clientHeight(): number { return page.#shown; },
      get scrollHeight(): number { return page.scrollHeight; },
      getBoundingClientRect: (): { top: number } => ({ top: 0 }),
      addEventListener: (type: string, listener: () => void): void => {
        if (type === "scroll") page.#listeners.push(listener);
      },
      removeEventListener: (type: string, listener: () => void): void => {
        if (type === "scroll") page.#listeners = page.#listeners.filter((one) => one !== listener);
      },
    };
    const room = this.#room;
    const list = {
      querySelector: (selector: string): unknown => (selector === ":scope > .stream-held" ? room
        : selector === ":scope > .stream-list" ? { getBoundingClientRect: () => ({ top: page.#above - page.scrolled }),
                                                   children: page.rows }
        : selector === ":scope > .stream-tools > .menu" && page.menuBottom !== null
          ? { getBoundingClientRect: () => ({ bottom: page.menuBottom }) } : null),
      // A row whose name begins `was ` is a row of what was, and no item's. The list's menus are the filter's panel, where it is open.
      querySelectorAll: (selector: string): unknown[] => (selector === "li[data-item]" ? page.rows.filter(([id]) => !id.startsWith("was ")).map(([id]) => ({ getAttribute: (name: string) => (name === "data-item" ? id : null) }))
        : selector === "li[data-was]" ? page.rows.filter(([id]) => id.startsWith("was "))
        : selector === ".menu" && page.menuBottom !== null ? [{ getBoundingClientRect: () => ({ bottom: page.menuBottom }) }] : []),
      closest: (selector: string): unknown => (selector === ".scroll" ? scroller : null),
    };
    // A stand-in for the three members of a list that the module reads.
    return list as unknown as Element;
  }

  // The room: one object for as long as the list stands, since what it holds is kept by it. A write of anything but its style's property throws.
  // It begins where the list's content ends, in the window's own measure, the scroller's top being 0.
  readonly #room = Object.freeze({
    getBoundingClientRect: (): { top: number } => ({ top: this.content - this.scrolled }),
    style: Object.freeze({
      setProperty: (name: string, value: string): void => {
        if (name !== "--held" || !/^\d+px$/.test(value)) throw new Error("written on the room: " + name + ": " + value);
        this.written.push(value);
        this.#held = Number.parseInt(value, 10);
      },
    }),
  });
}

// The list of the browser pass: 735 pixels of content in a scroller of 631, scrolled to its end, 104; dev-menu's row is 177 tall, with one row under it.
const atItsEnd = (): ListStandIn => {
  const page = new ListStandIn({ above: 74, shown: 631, rows: [["steward", 185], ["poll", 156], ["menu", 177], ["chat", 143]] });
  page.scrollTo(104);
  return page;
};
const his = (id: string): boolean => id === "menu";
const without = (page: ListStandIn, id: string): void => {
  page.rows = page.rows.filter(([one]) => one !== id);
};

describe("the list keeps its extent", () => {
  it("theRoomIsWhatTheScrollerNeedsToStandWhereItStands", () => {
    // The content alone reaches the foot of what is shown, or passes it: no room.
    expect(roomFor({ scrolled: 104, shown: 631, content: 735 })).toBe(0);
    expect(roomFor({ scrolled: 0, shown: 631, content: 2_000 })).toBe(0);
    // Short by a row's 177: that, and the slack. Short by a part of a pixel: a whole one, and the slack.
    expect(roomFor({ scrolled: 104, shown: 631, content: 558 })).toBe(177 + SLACK_PX);
    expect(roomFor({ scrolled: 104.5, shown: 631, content: 735.25 })).toBe(1 + SLACK_PX);
    // A measure that is no number holds nothing.
    expect(roomFor({ scrolled: Number.NaN, shown: 631, content: 558 })).toBe(0);
    expect(SLACK_PX).toBe(1);
  });

  it("theRoomGrowsOnlyAtHisOwnRemoval", () => {
    const short = { scrolled: 104, shown: 631, content: 558 };
    // His row left: what the scroller needs, whatever was held.
    expect(heldAfter(0, short, true)).toBe(178);
    expect(heldAfter(900, short, true)).toBe(178);
    // Any other drawing, and a scroll: no more than was held, and no more than is needed.
    expect(heldAfter(0, short, false)).toBe(0);
    expect(heldAfter(60, short, false)).toBe(60);
    expect(heldAfter(178, { ...short, scrolled: 54 }, false)).toBe(128);
    expect(heldAfter(178, { ...short, content: 735 }, false)).toBe(0);
  });

  it("aListAtItsEndStandsWhereItStoodWhenHisRowLeavesAndAnUndoPutsItBack", () => {
    // What a browser does with nothing held: the scroller is brought back to the top of a list that now fits.
    const bare = atItsEnd();
    without(bare, "menu");
    expect([bare.scrolled, bare.content]).toEqual([0, 558]);

    const page = atItsEnd();
    // In the drawing, before the page changes: the room holds all the scroller held.
    expect(beforeHisRowLeaves(page.list, his)).toBe(true);
    expect(page.written).toEqual(["735px"]);
    without(page, "menu");
    // Once the drawing is in the page: the scroller stands where it stood, and the room is what it needs there.
    afterDrawing(page.list, true);
    expect([page.scrolled, page.held, page.scrollHeight]).toEqual([104, 178, 736]);
    // A drawing that changes no row leaves it; nothing is written again.
    afterDrawing(page.list, false);
    expect(page.written).toEqual(["735px", "178px"]);
    // His Undo: the row is back, the content alone is long enough, and the room is let go. The scroller never moved.
    page.rows.splice(2, 0, ["menu", 177]);
    expect(beforeHisRowLeaves(page.list, () => false)).toBe(false);
    afterDrawing(page.list, false);
    expect([page.scrolled, page.held, page.scrollHeight]).toEqual([104, 0, 735]);
    expect(page.written).toEqual(["735px", "178px", "0px"]);
  });

  it("theRoomIsLetGoAsHeScrollsUpAndNeverGrowsByAScroll", () => {
    const page = atItsEnd();
    const stop = letGoAsItScrolls(() => page.list);
    expect(page.listening).toBe(1);
    expect(beforeHisRowLeaves(page.list, his)).toBe(true);
    without(page, "menu");
    afterDrawing(page.list, true);
    // Up by 50: the room ends a pixel under the foot of what is shown, so that what was let go was not seen, and the scroller stands where his hand put it.
    page.scrollTo(54);
    expect([page.scrolled, page.held, page.scrollHeight]).toEqual([54, 128, 54 + 631 + SLACK_PX]);
    // Down again: as far as the list now goes, the slack's one pixel, and the room no taller for it.
    page.scrollTo(400);
    expect([page.scrolled, page.held]).toEqual([55, 128]);
    // To the top: the list fits its scroller, and what is left of the room is inside what is shown.
    page.scrollTo(0);
    expect([page.scrolled, page.held, page.scrollHeight]).toEqual([0, 74, 632]);
    // A row comes: the content alone is long enough, and the next drawing lets the rest go.
    page.rows.push(["new", 200]);
    afterDrawing(page.list, false);
    expect([page.held, page.scrollHeight]).toEqual([0, 758]);
    stop();
    expect(page.listening).toBe(0);
  });

  it("theOwnRowHelperHoldsNothingForAnUnownedRowOrAtTheTop", () => {
    // This exercises the own-row helper alone: a gateway-taken trailing row has a separate hold below.
    const taken = atItsEnd();
    expect(beforeHisRowLeaves(taken.list, () => false)).toBe(false);
    without(taken, "menu");
    afterDrawing(taken.list, false);
    expect([taken.written, taken.scrolled]).toEqual([[], 0]);

    // A list at its top cannot be brought back: nothing is written for his row.
    const top = atItsEnd();
    top.scrollTo(0);
    expect(beforeHisRowLeaves(top.list, his)).toBe(false);
    without(top, "menu");
    afterDrawing(top.list, false);
    expect([top.written, top.scrolled]).toEqual([[], 0]);

    // A long list scrolled to its middle: held for the drawing, and let go in it, before any paint; the scroller stands.
    const long = new ListStandIn({ above: 74, shown: 631, rows: [["a", 300], ["menu", 177], ["b", 300], ["c", 300], ["d", 300]] });
    long.scrollTo(200);
    expect(beforeHisRowLeaves(long.list, his)).toBe(true);
    without(long, "menu");
    afterDrawing(long.list, true);
    expect([long.scrolled, long.held, long.written]).toEqual([200, 0, ["1451px", "0px"]]);

    // The own-row helper alone does not enlarge an existing room for an unowned row.
    const both = atItsEnd();
    beforeHisRowLeaves(both.list, his);
    without(both, "menu");
    afterDrawing(both.list, true);
    expect(beforeHisRowLeaves(both.list, () => false)).toBe(false);
    without(both, "chat");
    afterDrawing(both.list, false);
    expect([both.held, both.scrolled]).toEqual([178, 0]);
  });

  // The rows of what was that go by themselves at the list's end (stable.ts, `trailed`): no press of his takes them, and a list scrolled near its end
  // is shorter without them than where its scroller stands. The list keeps its extent for them as for a row of his.
  it("aListKeepsItsExtentWhenRowsOfWhatWasGoByThemselvesAtItsEnd", () => {
    const made = (): ListStandIn => {
      const page = new ListStandIn({ above: 74, shown: 631, rows: [["steward", 185], ["poll", 156], ["was menu", 177], ["was chat", 143]] });
      page.scrollTo(104);
      return page;
    };
    // What a browser does with nothing held: the scroller is brought back as the two go.
    const bare = made();
    bare.rows = bare.rows.slice(0, 2);
    expect(bare.scrolled).toBe(0);
    // Held: the drawing will show none of the two that the page holds.
    const page = made();
    expect(beforeRowsOfWhatWasLeave(page.list, 0)).toBe(true);
    page.rows = page.rows.slice(0, 2);
    afterDrawing(page.list, true);
    expect([page.scrolled, page.held]).toEqual([104, 320 + SLACK_PX]);
    // A drawing that shows as many as the page holds, or more, takes none out: nothing is held. Nor in a list at its top.
    const still = made();
    expect([beforeRowsOfWhatWasLeave(still.list, 2), beforeRowsOfWhatWasLeave(still.list, 3), still.written]).toEqual([false, false, []]);
    // An empty result has no surviving row to protect once the tools above it are out of view.
    const empty = atItsEnd();
    expect(beforeRowsOfWhatWasLeave(empty.list, 0, true, 0)).toBe(false);
    expect(empty.written).toEqual([]);
    // Tools still visible above the rows may be under a resting pointer, even when the rows all leave.
    const tools = atItsEnd();
    tools.scrollTo(30);
    expect(beforeRowsOfWhatWasLeave(tools.list, 0, true, 0)).toBe(true);
    tools.rows = [];
    afterDrawing(tools.list, true, true);
    expect(tools.held).toBeGreaterThan(0);
    expect(tools.scrolled).toBe(30);
    // The menu can overhang the rows even after the tools' own box has left the viewport.
    const menu = atItsEnd();
    menu.menuBottom = 30;
    expect(beforeRowsOfWhatWasLeave(menu.list, 0, true, 0)).toBe(true);
    menu.rows = [];
    afterDrawing(menu.list, true, true);
    expect(menu.held).toBeGreaterThan(0);
    expect(menu.scrolled).toBe(104);
    menu.menuBottom = -1;
    afterDrawing(menu.list, false, true);
    expect(menu.held).toBe(0);
    // A trailing row can become stale and leave in the same taking, before the old DOM ever says data-was.
    const instant = atItsEnd();
    expect(beforeRowsOfWhatWasLeave(instant.list, 0, true)).toBe(true);
    without(instant, "chat");
    afterDrawing(instant.list, true);
    expect([instant.scrolled, instant.held]).toEqual([104, 143 + SLACK_PX]);
    afterDrawing(instant.list, true, true);
    expect(instant.held, "empty list releases even a hold from an earlier drawing").toBe(0);
    const top = made();
    top.scrollTo(0);
    expect(beforeRowsOfWhatWasLeave(top.list, 0)).toBe(false);
    expect(beforeRowsOfWhatWasLeave(null, 0)).toBe(false);
  });

  // audit-54b, N2: one taking of hera's both takes the rows that are shown and brings one new row. The new row goes after everything (stable.ts), so
  // the rows taken are no tail and stand as rows of what was; the screen then lets them go, and the list keeps its extent as they leave. Until
  // 2026-12-18 it kept it whatever was left to see: the one row that came stood at the list's top, above a screen of blank room, until he
  // scrolled. Where nothing of the list is in view over the room and no pointer rests on the list, the room keeps nothing: it is let go in that
  // drawing, and the scroller comes back to the rows that are left. The drawing is told that no pointer rests (`rests` false; the screen's sweep).
  it("theRoomIsLetGoWhereItIsAllThatIsLeftInViewAndHeldWhileAnyPartOfTheListShowsOverIt", () => {
    // Three rows of what was over one that came, in a scroller of 400 that shows the second and the third of them.
    const made = (scrolled: number): ListStandIn => {
      const page = new ListStandIn({ above: 74, shown: 400, rows: [["was a", 300], ["was b", 300], ["was c", 300], ["new", 150]] });
      page.scrollTo(scrolled);
      return page;
    };
    const sweep = (page: ListStandIn): void => {
      expect(beforeRowsOfWhatWasLeave(page.list, 0, false, 1)).toBe(true);
      page.rows = page.rows.filter(([id]) => !id.startsWith("was "));
      afterDrawing(page.list, true, false, false);
    };
    // What is left, 224 pixels of it, ends above where the scroller stands: the room is all that would show, and is let go; the row is in view.
    const blank = made(500);
    sweep(blank);
    expect([blank.held, blank.scrolled, blank.written]).toEqual([0, 0, ["1124px", "0px"]]);
    // The same where what is left ends exactly at the scroller's top.
    const edge = made(224);
    sweep(edge);
    expect([edge.held, edge.scrolled]).toEqual([0, 0]);
    // A part of the row that came is in view, 24 pixels of it: the room is held, and the row stands where it stood.
    const part = made(200);
    sweep(part);
    expect([part.held, part.scrolled]).toEqual([200 + 400 - 224 + SLACK_PX, 200]);
    // So is it under the filter's open panel, whose foot reaches into view over the room, though every row and the tools are out of it; and it is
    // let go at the first drawing after the panel is shut.
    const menu = made(500);
    menu.menuBottom = 40;
    sweep(menu);
    expect([menu.held, menu.scrolled]).toEqual([500 + 400 - 224 + SLACK_PX, 500]);
    menu.menuBottom = null;
    afterDrawing(menu.list, false, false, false);
    expect([menu.held, menu.scrolled]).toEqual([0, 0]);
    // A panel that is open and wholly out of view holds nothing.
    const over = made(500);
    over.menuBottom = -10;
    sweep(over);
    expect([over.held, over.scrolled]).toEqual([0, 0]);
    // His own row's leaving is no other: the one row in view, answered, leaves the rows over it out of sight above a blank screen, and the room is let go.
    const own = new ListStandIn({ above: 74, shown: 400, rows: [["steward", 300], ["menu", 600]] });
    own.scrollTo(500);
    expect(beforeHisRowLeaves(own.list, his)).toBe(true);
    without(own, "menu");
    afterDrawing(own.list, true, false, false);
    expect([own.held, own.scrolled]).toEqual([0, 0]);
    // A list that keeps a row in view keeps its room, as it did (aListAtItsEndStandsWhereItStoodWhenHisRowLeavesAndAnUndoPutsItBack).
    const stands = atItsEnd();
    beforeHisRowLeaves(stands.list, his);
    without(stands, "menu");
    afterDrawing(stands.list, true, false, false);
    expect([stands.held, stands.scrolled]).toEqual([178, 104]);
  });

  // audit-60, F1 (John, 2026-12-03: "If there is a button under my cursor, there should never, ever, be any way in which the content under that
  // cursor can change without me explicitly changing it"). Letting the room go brings the scroller back, and the rows that are left come down
  // into view at once. Let go whatever the pointer, as it first was, a trailing run of rows that hera took under a mouse at rest brought the
  // row over the run down under that mouse, live, in the frame of the taking (read in three engines: the scroller from 932 to 694), and so did
  // his own last row's leaving at his click. So a room that is all the scroller shows is kept while a pointer rests on the list, which is what a
  // caller that says nothing of a pointer is taken to mean, and is let go the moment the pointer rests there no more.
  it("aRoomThatIsAllThatShowsIsKeptUnderAPointerAtRestAndLetGoOnceItRestsThereNoMore", () => {
    // The rows that show, a trailing run, are taken under a mouse at rest: two rows are left, out of sight above where the scroller stands.
    const made = (): ListStandIn => {
      const page = new ListStandIn({ above: 74, shown: 400, rows: [["a", 300], ["b", 300], ["c", 300], ["d", 300]] });
      page.scrollTo(700);
      return page;
    };
    const taken = (page: ListStandIn, rests: boolean | undefined): void => {
      expect(beforeRowsOfWhatWasLeave(page.list, 0, true, 2)).toBe(true);
      page.rows = page.rows.slice(0, 2);
      if (rests === undefined) afterDrawing(page.list, true);
      else afterDrawing(page.list, true, false, rests);
    };
    // What a release does there: the scroller comes back by 426 pixels, and the row that was out of sight stands where the mouse is.
    const bare = made();
    taken(bare, false);
    expect([bare.held, bare.scrolled]).toEqual([0, 274]);
    // Under a pointer at rest the room is kept, whole: the scroller stands, and nothing comes under the pointer. Said, and where nothing is said.
    for (const rests of [true, undefined]) {
      const page = made();
      taken(page, rests);
      expect([page.held, page.scrolled], String(rests)).toEqual([700 + 400 - 674 + SLACK_PX, 700]);
      // A drawing that changes no row, and another under the pointer, leave it so.
      afterDrawing(page.list, false);
      afterDrawing(page.list, false, false, true);
      expect([page.held, page.scrolled], String(rests)).toEqual([427, 700]);
    }
    // The pointer rests there no more: the room is let go, and the caller is told, once. Asked again, there is nothing to let go.
    const left = made();
    taken(left, true);
    expect([whenNoPointerRests(left.list), left.held, left.scrolled]).toEqual([true, 0, 274]);
    expect([whenNoPointerRests(left.list), left.written.at(-1)]).toEqual([false, "0px"]);
    // Or the first drawing after it does, told that none rests.
    const drawn = made();
    taken(drawn, true);
    afterDrawing(drawn.list, false, false, false);
    expect([drawn.held, drawn.scrolled]).toEqual([0, 274]);
    // His scroll lets no such room go by itself, a pointer at rest or none: as he scrolls up the room is made what the scroller needs, as ever,
    // and the rows come into view by his own hand.
    const scrolled = made();
    const stop = letGoAsItScrolls(() => scrolled.list);
    taken(scrolled, true);
    scrolled.scrollTo(690);
    expect([scrolled.held, scrolled.scrolled]).toEqual([690 + 400 - 674 + SLACK_PX, 690]);
    scrolled.scrollTo(300);
    expect([scrolled.held, scrolled.scrolled]).toEqual([300 + 400 - 674 + SLACK_PX, 300]);
    stop();
    // His own last row's leaving under his pointer is no other: kept while the pointer that pressed it rests, and let go after.
    const own = new ListStandIn({ above: 74, shown: 400, rows: [["steward", 300], ["menu", 600]] });
    own.scrollTo(500);
    expect(beforeHisRowLeaves(own.list, his)).toBe(true);
    without(own, "menu");
    afterDrawing(own.list, true, false, true);
    expect([own.held, own.scrolled]).toEqual([500 + 400 - 374 + SLACK_PX, 500]);
    expect([whenNoPointerRests(own.list), own.held, own.scrolled]).toEqual([true, 0, 0]);
    // A room with a part of the list in view over it, one under an open panel's foot, and a list that holds no room, are not let go so.
    const part = new ListStandIn({ above: 74, shown: 400, rows: [["a", 300], ["b", 300], ["c", 300]] });
    part.scrollTo(574);
    expect(beforeRowsOfWhatWasLeave(part.list, 0, true, 2)).toBe(true);
    part.rows = part.rows.slice(0, 2);
    afterDrawing(part.list, true, false, true);
    expect([whenNoPointerRests(part.list), part.held, part.scrolled]).toEqual([false, 574 + 400 - 674 + SLACK_PX, 574]);
    const menu = made();
    menu.menuBottom = 40;
    taken(menu, true);
    expect([whenNoPointerRests(menu.list), menu.scrolled]).toEqual([false, 700]);
    menu.menuBottom = null;
    expect([whenNoPointerRests(menu.list), menu.scrolled]).toEqual([true, 274]);
    expect([whenNoPointerRests(atItsEnd().list), whenNoPointerRests(null)]).toEqual([false, false]);
  });

  it("aListWithNoRoomOrNoScrollerHoldsNothing", () => {
    const none = { querySelector: (): null => null, querySelectorAll: (): unknown[] => [{ getAttribute: (): string => "menu" }], closest: (): null => null };
    // A stand-in for a list that has neither.
    const covered = none as unknown as Element;
    expect(beforeHisRowLeaves(covered, his)).toBe(false);
    expect(() => afterDrawing(covered, true)).not.toThrow();
    expect(beforeHisRowLeaves(null, his)).toBe(false);
    expect(() => afterDrawing(null, false)).not.toThrow();
    const stop = letGoAsItScrolls(() => null);
    expect(() => stop()).not.toThrow();
  });

  // The wiring: the screen holds in its drawing, where a row of an item this device has a write of is still in the page, and settles before the rows close up.
  it("theStreamHoldsInItsDrawingAndSettlesBeforeTheRowsCloseUp", () => {
    const screen = readText("src/ui/stream/StreamScreen.tsx");
    expect(screen).toContain("keeping.current = beforeHisRowLeaves(list.current, (id) => local.sending.has(id) || local.queued.has(id));");
    expect(screen).toContain("useLayoutEffect(() => afterDrawing(list.current, keeping.current, empty.current, resting.current));");
    expect(screen).toContain("useEffect(() => letGoAsItScrolls(() => list.current), []);");
    // The list is measured for the slide before the room is made tall, and the room is settled before the slide looks where the scroller stands.
    expect(screen.indexOf("keeping.current = beforeHisRowLeaves(")).toBeGreaterThan(screen.indexOf("closing.current = beforeLeaving("));
    expect(screen.indexOf("useLayoutEffect(() => afterDrawing(")).toBeLessThan(screen.indexOf("useLayoutEffect(() => closeUp("));
    expect(screen.indexOf("useLayoutEffect(() => afterDrawing(")).toBeGreaterThan(-1);
    // The room is the last part of the list's screen but a sheet, and has a key.
    expect(screen).toContain('<div key="held" class="stream-held" />');
    expect(screen.indexOf('<div key="held" class="stream-held" />')).toBeGreaterThan(screen.indexOf("<EndLine line={screen.clear} />"));
    // The module moves no scroller and writes no style itself: the one writer does, by the one property the sheet reads.
    const extent = readText("src/ui/look/extent.ts");
    expect(extent).not.toMatch(/scrollTop\s*[-+]?=[^=]|scrollTo\(|scrollBy\(|scrollIntoView\(/);
    expect(extent).not.toMatch(/\.style\b|setProperty/);
    expect(extent).toContain("setHeld(px, room);");
    expect(readText("src/ui/viewport.ts")).toContain('room.style.setProperty("--held", pixels(px));');
    expect(readText("src/styles/stream.css")).toContain(".stream-held {\n  height: var(--held, 0px);\n}");
    expect(readText("src/styles/stream.css").match(/--held/g)).toHaveLength(1);
  });
});
