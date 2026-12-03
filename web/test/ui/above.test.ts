// What John sees keeps its place when rows of what was go from above it
// (src/ui/look/above.ts): how far the list comes up and where the scroller
// is put, which is plain code, held here on stand-ins for the list and its
// scroller; with the wiring. That no row over the one he pressed moves in
// any frame is read in a browser (e2e/still.spec.ts).
import { describe, expect, it, vi } from "vitest";
import { beforeGoing, goneAbove, holdWhatHeSees, scrollBackTo } from "../../src/ui/look/above";
import type { Before } from "../../src/ui/look/slide";
import { rules } from "../support/css";
import { readText } from "../support/node";

// A row of the list as the module sees it: whose it is, its box in the window, and whether the list still holds it.
interface RowStandIn { item?: string; was?: string; top: number; bottom: number; held: boolean }

// A list of `rows` in a scroller that stands at `scrolled` and shows from `top` down.
function listOf(rows: RowStandIn[], scroller: { scrollTop: number; top: number } | null): Element {
  const elements = rows.map((row) => ({
    row,
    getAttribute: (name: string): string | null => (name === "data-item" ? row.item ?? null : name === "data-was" ? row.was ?? null : null),
    getBoundingClientRect: (): { top: number; bottom: number } => ({ top: row.top, bottom: row.bottom }),
  }));
  const frame = scroller === null ? null : {
    get scrollTop(): number { return scroller.scrollTop; },
    set scrollTop(to: number) { scroller.scrollTop = to; },
    getBoundingClientRect: (): { top: number } => ({ top: scroller.top }),
  };
  const list = {
    closest: (selector: string): unknown => (selector === ".scroll" ? frame : null),
    querySelectorAll: (selector: string): unknown[] => elements.filter((one) => one.row.held && (selector === "li[data-item]" ? one.row.item !== undefined
      : selector === "li[data-was]" ? one.row.was !== undefined : false)),
    contains: (one: unknown): boolean => elements.some((el) => el === one && el.row.held),
  };
  // A stand-in for the members of a list that the module reads.
  return list as unknown as Element;
}

describe("what he sees keeps its place when rows above it go", () => {
  it("theListComesUpByTheHeightsOfTheRowsThatWentFromAboveWhatIsShown", () => {
    const rows = [{ top: -400, bottom: -220, gone: true }, { top: -220, bottom: -40, gone: false }, { top: -40, bottom: 100, gone: true },
      { top: 99.8, bottom: 100.3, gone: true }, { top: 100, bottom: 250, gone: true }];
    // Shown from 100 down: the first row went from above it, 180 tall; the third too, 140 tall; the fourth ends at the edge, between pixels; the last stood under it.
    expect(goneAbove(rows, 100)).toBeCloseTo(180 + 140 + 0.5, 5);
    // A row across the edge is seen, and counts for nothing: the rows under it close up.
    expect(goneAbove([{ top: 60, bottom: 180, gone: true }], 100)).toBe(0);
    expect(goneAbove([], 100)).toBe(0);
    expect(goneAbove([{ top: 0, bottom: 90, gone: false }], 100)).toBe(0);
  });

  it("theScrollerIsScrolledBackByThatMuchWhereItDoesNotStandThereAlready", () => {
    // WebKit: the scroller stands where it stood, and is put 180 higher.
    expect(scrollBackTo(600, 600, 180)).toBe(420);
    // A browser that anchored its scrolling scrolled back by itself, by that much or by more: it is left.
    expect([scrollBackTo(600, 420, 180), scrollBackTo(600, 420.4, 180), scrollBackTo(600, 300, 180)]).toEqual([null, null, null]);
    // Nothing went from above: nothing is written. And the scroller never stands above its top.
    expect([scrollBackTo(600, 600, 0), scrollBackTo(100, 100, 180)]).toEqual([null, 0]);
  });

  it("theRowsOfWhatWasAboveWhatIsShownAreMeasuredOnlyInADrawingThatTakesOutARowOfHis", () => {
    const his = (id: string): boolean => id === "ask:his";
    const rows = (): RowStandIn[] => [{ was: "qna:gone", top: -130, bottom: 50, held: true }, { was: "qna:seen", top: 50, bottom: 230, held: true },
      { item: "ask:other", top: 230, bottom: 380, held: true }, { item: "ask:his", top: 380, bottom: 530, held: true }];
    const scroller = { scrollTop: 300, top: 50 };
    const stood = beforeGoing(listOf(rows(), scroller), his);
    // The one row of what was that stood wholly above what is shown; the one that is seen is not measured.
    expect([stood?.rows.map((row) => [row.top, row.bottom]), stood?.scrolled, stood?.top]).toEqual([[[-130, 50]], 300, 50]);
    // No row of his leaves; the list is not scrolled; no row of what was stands above; no list, no scroller: nothing is measured.
    expect(beforeGoing(listOf(rows(), scroller), () => false)).toBeNull();
    expect(beforeGoing(listOf(rows(), { scrollTop: 0, top: 50 }), his)).toBeNull();
    expect(beforeGoing(listOf(rows().slice(1), scroller), his)).toBeNull();
    expect([beforeGoing(null, his), beforeGoing(listOf(rows(), null), his)]).toEqual([null, null]);
  });

  it("onceTheDrawingIsInThePageTheScrollerStandsHigherByTheRowsThatWentAndTheSlideIsToldSo", () => {
    const his = (id: string): boolean => id === "ask:his";
    const rows: RowStandIn[] = [{ was: "qna:gone", top: -130, bottom: 50, held: true }, { was: "qna:kept", top: -310, bottom: -130, held: true },
      { item: "ask:other", top: 230, bottom: 380, held: true }, { item: "ask:his", top: 380, bottom: 530, held: true }];
    const scroller = { scrollTop: 600, top: 50 }, list = listOf(rows, scroller);
    const stood = beforeGoing(list, his);
    expect(stood?.rows.length).toBe(2);
    // The drawing takes out his row and one row of what was; the other stands. WebKit leaves the scroller where it stood.
    rows[0]!.held = false;
    rows[3]!.held = false;
    const closing: Before = { tops: new Map(), scrolled: 600 };
    holdWhatHeSees(list, stood, closing);
    expect([scroller.scrollTop, closing.scrolled]).toEqual([420, 420]);
    // A browser that scrolled back by itself is left, and the slide is told nothing: it does not slide there, as before.
    const unmoved: Before = { tops: new Map(), scrolled: 600 };
    scroller.scrollTop = 419.8;
    holdWhatHeSees(list, stood, unmoved);
    expect([scroller.scrollTop, unmoved.scrolled]).toEqual([419.8, 600]);
    // Nothing measured, nothing done; and with no slide measured the scroller is put back all the same.
    scroller.scrollTop = 600;
    holdWhatHeSees(list, null, closing);
    expect(scroller.scrollTop).toBe(600);
    holdWhatHeSees(list, stood, null);
    expect(scroller.scrollTop).toBe(420);
    expect(() => holdWhatHeSees(null, stood, null)).not.toThrow();
  });

  // WebKit keeps a scroller at whole pixels and cuts a place between two: the scroller is then put at the nearest whole one, within half a pixel of where it is to stand.
  it("aScrollerThatStandsAtWholePixelsIsPutAtTheNearestOne", () => {
    const his = (id: string): boolean => id === "ask:his";
    const rows: RowStandIn[] = [{ was: "qna:gone", top: -104.3, bottom: 50, held: true }, { item: "ask:his", top: 380, bottom: 530, held: true }];
    const at = { value: 286 };
    const scroller = { get scrollTop(): number { return at.value; }, set scrollTop(to: number) { at.value = Math.floor(to); }, top: 50 };
    const list = listOf(rows, scroller);
    const stood = beforeGoing(list, his);
    rows[0]!.held = false;
    rows[1]!.held = false;
    // 286 less 154.3 is 131.7: cut to 131 it would stand 0.7 off, and it is put at 132.
    holdWhatHeSees(list, stood, null);
    expect(at.value).toBe(132);
  });

  // An engine that anchors a scroller by itself holds what he sees, and corrects a place written beside its own: there nothing is measured, and so
  // nothing written. A scroller that is told to stand unanchored is the page's to hold, in that engine too.
  it("whereTheEngineAnchorsTheScrollerItselfNothingIsMeasured", () => {
    const his = (id: string): boolean => id === "ask:his";
    const rows = (): RowStandIn[] => [{ was: "qna:gone", top: -130, bottom: 50, held: true }, { item: "ask:his", top: 380, bottom: 530, held: true }];
    const scroller = { scrollTop: 300, top: 50 };
    let anchor = "auto";
    vi.stubGlobal("CSS", { supports: (property: string, value: string): boolean => property === "overflow-anchor" && value === "auto" });
    vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: (name: string): string => (name === "overflow-anchor" ? anchor : "") }));
    try {
      expect(beforeGoing(listOf(rows(), scroller), his)).toBeNull();
      anchor = "none";
      expect(beforeGoing(listOf(rows(), scroller), his)?.rows.length).toBe(1);
      // An engine that does not know the property anchors nothing.
      vi.stubGlobal("CSS", { supports: (): boolean => false });
      anchor = "auto";
      expect(beforeGoing(listOf(rows(), scroller), his)?.rows.length).toBe(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  // The wiring: the rows are measured in the drawing, before the list's extent is held, and the scroller is put back before that extent is settled and before the rows close up.
  it("theScreenMeasuresInTheDrawingAndScrollsBackBeforeTheExtentAndTheSlide", () => {
    const screen = readText("src/ui/stream/StreamScreen.tsx");
    expect(screen).toContain("above.current = beforeGoing(list.current, (id) => local.sending.has(id) || local.queued.has(id));");
    expect(screen).toContain("useLayoutEffect(() => holdWhatHeSees(list.current, above.current, closing.current));");
    expect(screen.indexOf("above.current = beforeGoing(")).toBeLessThan(screen.indexOf("keeping.current = beforeHisRowLeaves("));
    expect(screen.indexOf("useLayoutEffect(() => holdWhatHeSees(")).toBeLessThan(screen.indexOf("useLayoutEffect(() => afterDrawing("));
    expect(screen.indexOf("useLayoutEffect(() => holdWhatHeSees(")).toBeLessThan(screen.indexOf("useLayoutEffect(() => closeUp("));
    expect(readText("src/ui/stream/Row.tsx")).toMatch(/data-was=\{row\.itemId\}/);
    // And no engine anchors the list's scroller by itself: the page holds it, alone (stream.css says what an engine's own hand did to it).
    expect(rules(readText("src/styles/stream.css")).filter((rule) => "overflow-anchor" in rule.decls).map((rule) => [rule.selector, rule.decls])).toEqual([
      [".scroll:has(> .stream)", { "overflow-anchor": "none" }]]);
    expect(readText("src/ui/stream/StreamScreen.tsx")).toMatch(/<div class="stream"/);
  });
});
