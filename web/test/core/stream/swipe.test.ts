// The swipe's own rule (S5.6, section 8): when a touch becomes a swipe, how
// far it has gone, and what its release does. The geometry is this client's:
// natively it was SwiftUI's. The first five tests are the plan's; the others
// hold the rule's edges.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7", the star "\u2605".
import { describe, expect, it } from "vitest";
import { NO_MARKS } from "../../../src/core/stream/local";
import { rowActions } from "../../../src/core/stream/rowActions";
import type { RowActions } from "../../../src/core/stream/rowActions";
import { SWIPE_BUTTON_PX, SWIPE_EDGE_PX, SWIPE_FULL_FRACTION, SWIPE_SLOP_PX, commitLabel, swipeEnd, swipePhase } from "../../../src/core/stream/swipe";
import type { SwipePhase } from "../../../src/core/stream/swipe";
import { decodeItem } from "../../../src/core/wire/item";
import type { Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { fixture } from "../../support/node";

function item(name: string): Item {
  return decodeItem(parseJson(fixture(name)));
}

// A touch that began at (100, 300) on a row 390 wide whose leading edge offers a full swipe and whose trailing edge does not.
type Extra = Partial<{ startX: number; startY: number; rowWidth: number; leadingFull: boolean; trailingFull: boolean }>;
const at = (x: number, y: number, previous: SwipePhase, extra?: Extra): SwipePhase =>
  swipePhase({ startX: 100, startY: 300, x, y, rowWidth: 390, leadingFull: true, trailingFull: false, previous, ...extra });

const IDLE: SwipePhase = { name: "idle" };
const VERTICAL: SwipePhase = { name: "vertical" };

describe("the swipe", () => {
  it("the direction is taken once, past the slop", () => {
    expect(at(109, 300, { name: "idle" })).toEqual({ name: "idle" });
    expect(at(110, 300, { name: "idle" })).toEqual({ name: "leading", offset: 10, full: false });
    expect(at(104, 312, { name: "idle" })).toEqual({ name: "vertical" });
    expect(at(300, 300, { name: "vertical" })).toEqual({ name: "vertical" });                       // a scroll never becomes a swipe
    expect(at(88, 301, { name: "idle" })).toEqual({ name: "trailing", offset: 12, full: false });
    expect(at(60, 300, { name: "leading", offset: 30, full: false })).toEqual({ name: "leading", offset: 0, full: false });
  });
  it("a swipe to the right from the screen's left edge is the browser's", () => {
    expect(swipePhase({ startX: 23, startY: 300, x: 80, y: 300, rowWidth: 390, leadingFull: true, trailingFull: true, previous: { name: "idle" } })).toEqual({ name: "vertical" });
    expect(swipePhase({ startX: 24, startY: 300, x: 80, y: 300, rowWidth: 390, leadingFull: true, trailingFull: true, previous: { name: "idle" } }).name).toBe("leading");
  });
  it("the full swipe is past six tenths of the row, only where it is offered, and is undone by dragging back", () => {
    const lead = { name: "leading", offset: 0, full: false } as const;
    expect(at(333, 300, lead)).toEqual({ name: "leading", offset: 233, full: false });               // 0.6 of 390 is 234
    expect(at(334, 300, lead)).toEqual({ name: "leading", offset: 234, full: true });
    expect(at(200, 300, { name: "leading", offset: 234, full: true })).toEqual({ name: "leading", offset: 100, full: false });
    expect(at(334, 300, lead, { leadingFull: false })).toEqual({ name: "leading", offset: 234, full: false });
    expect(at(-200, 300, { name: "trailing", offset: 0, full: false })).toEqual({ name: "trailing", offset: 300, full: false });   // trailingFull is false here
  });
  it("the release closes, reveals or commits", () => {
    expect(swipeEnd({ name: "leading", offset: 71, full: false })).toEqual({ type: "close" });
    expect(swipeEnd({ name: "leading", offset: 72, full: false })).toEqual({ type: "reveal", edge: "leading" });
    expect(swipeEnd({ name: "trailing", offset: 240, full: true })).toEqual({ type: "commit", edge: "trailing" });
    expect([swipeEnd({ name: "idle" }), swipeEnd({ name: "vertical" })]).toEqual([{ type: "close" }, { type: "close" }]);
  });
  it("the label shows before the release", () => {
    const a = rowActions(item("c17-poll"), NO_MARKS, true, false);
    expect(commitLabel(a, { name: "leading", offset: 240, full: true })).toBe("1 \u00B7 File (2) only \u2605");
    expect(commitLabel(a, { name: "leading", offset: 100, full: false })).toBeNull();
    expect(commitLabel(rowActions(item("notice-stall"), NO_MARKS, true, false), { name: "trailing", offset: 240, full: true })).toBe("Mark read");
  });

  it("the numbers are the plan's", () => {
    expect([SWIPE_SLOP_PX, SWIPE_BUTTON_PX, SWIPE_FULL_FRACTION, SWIPE_EDGE_PX]).toEqual([10, 72, 0.6, 24]);
  });

  it("the slop is reached by either axis, and a tie is the browser's", () => {
    expect(at(109, 309, IDLE), "neither has reached 10").toEqual(IDLE);
    expect(at(91, 291, IDLE)).toEqual(IDLE);
    expect(at(100, 310, IDLE), "straight down").toEqual(VERTICAL);
    expect(at(100, 290, IDLE), "straight up").toEqual(VERTICAL);
    expect(at(110, 310, IDLE), "as far down as across").toEqual(VERTICAL);
    expect(at(90, 310, IDLE)).toEqual(VERTICAL);
    expect(at(111, 310, IDLE), "one further across than down").toEqual({ name: "leading", offset: 11, full: false });
    expect(at(89, 290, IDLE)).toEqual({ name: "trailing", offset: 11, full: false });
    // A first sample far past the slop takes its direction, and its offset, at once.
    expect(at(340, 305, IDLE)).toEqual({ name: "leading", offset: 240, full: true });
  });

  it("the left edge is the browser's only for a swipe to the right", () => {
    const fromEdge = (x: number, y: number): SwipePhase => at(x, y, IDLE, { startX: 10, trailingFull: true });
    expect(fromEdge(60, 300)).toEqual(VERTICAL);
    expect(fromEdge(0, 300), "to the left, from the same place").toEqual({ name: "trailing", offset: 10, full: false });
    // Once the direction is taken the start no longer matters, and the browser's stays the browser's.
    expect(at(300, 300, VERTICAL, { startX: 10 })).toEqual(VERTICAL);
  });

  it("a direction once taken is kept, whatever the finger does after", () => {
    const lead: SwipePhase = { name: "leading", offset: 40, full: false };
    const trail: SwipePhase = { name: "trailing", offset: 40, full: false };
    expect(at(150, 700, lead), "a swipe never becomes a scroll").toEqual({ name: "leading", offset: 50, full: false });
    expect(at(100, 300, lead), "back at its start").toEqual({ name: "leading", offset: 0, full: false });
    expect(at(-300, 300, lead), "neither turns into the other").toEqual({ name: "leading", offset: 0, full: false });
    expect(at(400, 300, trail)).toEqual({ name: "trailing", offset: 0, full: false });
    expect(at(40, 900, trail)).toEqual({ name: "trailing", offset: 60, full: false });
    expect(at(101, 300, VERTICAL)).toEqual(VERTICAL);
  });

  it("each edge's full swipe is its own, by whole numbers of the row's width", () => {
    const trail: SwipePhase = { name: "trailing", offset: 0, full: false };
    const both: Extra = { leadingFull: false, trailingFull: true };
    expect(at(-133, 300, trail, both)).toEqual({ name: "trailing", offset: 233, full: false });
    expect(at(-134, 300, trail, both)).toEqual({ name: "trailing", offset: 234, full: true });
    expect(at(334, 300, { name: "leading", offset: 0, full: false }, both), "the other edge's offer is not this one's").toEqual({ name: "leading", offset: 234, full: false });
    // 0.6 of 375 is 225; of 320, 192; of 393, 235.8, so 236 is the first whole offset past it.
    const lead: SwipePhase = { name: "leading", offset: 0, full: false };
    const fullAt = (x: number, rowWidth: number): boolean => { const p = at(x, 300, lead, { rowWidth }); return p.name === "leading" && p.full; };
    expect([fullAt(324, 375), fullAt(325, 375)]).toEqual([false, true]);
    expect([fullAt(291, 320), fullAt(292, 320)]).toEqual([false, true]);
    expect([fullAt(335, 393), fullAt(336, 393)]).toEqual([false, true]);
    expect(SWIPE_FULL_FRACTION * 10).toBe(6);
  });

  // A row whose width was not measured commits nothing: six tenths of nothing is no distance to have gone.
  it("a row of no width has no full swipe", () => {
    for (const rowWidth of [0, -1, Number.NaN]) {
      expect(at(340, 300, { name: "leading", offset: 0, full: false }, { rowWidth }), String(rowWidth)).toEqual({ name: "leading", offset: 240, full: false });
      expect(at(340, 300, IDLE, { rowWidth }), String(rowWidth)).toEqual({ name: "leading", offset: 240, full: false });
    }
  });

  it("the release reveals from one button's width on, on either edge, and commits only what is full", () => {
    expect(swipeEnd({ name: "trailing", offset: 71, full: false })).toEqual({ type: "close" });
    expect(swipeEnd({ name: "trailing", offset: 72, full: false })).toEqual({ type: "reveal", edge: "trailing" });
    expect(swipeEnd({ name: "leading", offset: 389, full: false }), "far, where no full swipe is offered").toEqual({ type: "reveal", edge: "leading" });
    expect(swipeEnd({ name: "leading", offset: 234, full: true })).toEqual({ type: "commit", edge: "leading" });
    expect(swipeEnd({ name: "leading", offset: 0, full: false })).toEqual({ type: "close" });
  });

  it("the label is the first action of the edge that is full, and nothing else", () => {
    const poll = rowActions(item("c17-poll"), NO_MARKS, true, false);
    expect(commitLabel(poll, IDLE)).toBeNull();
    expect(commitLabel(poll, VERTICAL)).toBeNull();
    expect(commitLabel(poll, { name: "trailing", offset: 240, full: false })).toBeNull();
    const steward = rowActions(item("steward-ready"), NO_MARKS, true, false);
    expect(commitLabel(steward, { name: "leading", offset: 240, full: true })).toBe("A \u00B7 seed backlog \u2605");
    const chat = rowActions({ ...item("chat-discussion"), ask: null }, NO_MARKS, true, false);
    expect([chat.trailingFullSwipe, commitLabel(chat, { name: "trailing", offset: 240, full: true })]).toEqual([true, "Done for now"]);
    // An edge with nothing on it, which rowActions never makes, has nothing to name.
    const bare: RowActions = { leading: [], leadingFullSwipe: true, trailing: [], trailingFullSwipe: true, menu: [], options: [], listed: null };
    expect([commitLabel(bare, { name: "leading", offset: 240, full: true }), commitLabel(bare, { name: "trailing", offset: 240, full: true })]).toEqual([null, null]);
  });

  // The phase's `full` and the release's commit follow what the row offers:
  // a row whose edge offers no full swipe is never committed by a swipe,
  // however far it goes.
  it("a row that offers no full swipe is never committed, however far the finger goes", () => {
    for (const name of ["d3-permission", "permission-r8", "prose-yesno", "declared-poll", "c17-positron"]) {
      const a = rowActions(item(name), NO_MARKS, true, false);
      for (const x of [110, 334, 490, 5000]) {
        const phase = at(x, 300, IDLE, { leadingFull: a.leadingFullSwipe, trailingFull: a.trailingFullSwipe });
        expect([phase.name, swipeEnd(phase).type === "commit", commitLabel(a, phase)], name).toEqual(["leading", false, null]);
      }
      const back = at(-5000, 300, IDLE, { leadingFull: a.leadingFullSwipe, trailingFull: a.trailingFullSwipe });
      expect([back.name, swipeEnd(back).type === "commit", commitLabel(a, back)], name).toEqual(["trailing", false, null]);
    }
  });
});
