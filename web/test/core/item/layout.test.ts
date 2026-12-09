// Whether an item's screen is laid out as one page (John's word of
// 2026-11-30: a question of six lines over three long options was cut
// above a panel that scrolled in itself). This client's own cases: the
// native screen keeps its panel pinned at every length.
import { describe, expect, it } from "vitest";
import { FLOW_SLACK_PX, STRIP_ROOM_REM, flowsAsOnePage, keepsScroll } from "../../../src/core/item/layout";
import { readText } from "../../support/node";

// A pane of 520 px under a bar of 48 and a freshness line of 44, with a strip's room of 66: 362 px for the item. The
// question ends where what scrolls does, unless a case says where.
const pane = (content: number, panel: number, question: number = content): Parameters<typeof flowsAsOnePage>[0] =>
  ({ pane: 520, above: 92, stripRoom: 66, content, panel, question });

describe("an item's screen as one page", () => {
  it("anItemThatFitsKeepsItsPanelPinnedAndOneThatDoesNotFlows", () => {
    expect(flowsAsOnePage(pane(160, 200), false)).toBe(false);
    expect(flowsAsOnePage(pane(162, 200), false)).toBe(false);          // 362 to the pixel
    expect(flowsAsOnePage(pane(163, 200), false)).toBe(true);           // a panel of more than half the room, and a pixel too many
    expect(flowsAsOnePage(pane(240, 420), false)).toBe(true);
  });

  it("theFootBandsRoomIsCountedWhetherAStripStandsOrNot", () => {
    // The measure has no word of a strip: the foot band's room (J95) is in the sum always, so that a line's coming and going there changes nothing of the layout.
    expect(flowsAsOnePage({ pane: 520, above: 92, stripRoom: 0, content: 228, panel: 200, question: 228 }, false)).toBe(false);
    expect(flowsAsOnePage({ pane: 520, above: 92, stripRoom: 66, content: 228, panel: 200, question: 228 }, false)).toBe(true);
    // The room is the strip at its tallest, as the sheets have it: its padding thrice, a control's least height and the bar of the hold. It is the
    // band's own height, and what the pinned panel's ceiling leaves for it.
    // Since the Agenda look's stage 2 the sheets say it as one token, `--band-h`, and the script as one number: the two are held to each other here.
    expect(STRIP_ROOM_REM).toBe(3 * 0.375 + 2.75 + 0.25);
    const tokens = readText("src/styles/tokens.css"), item = readText("src/styles/item.css"), base = readText("src/styles/base.css");
    expect(tokens).toContain("--s-3: 0.375rem;");
    expect(tokens).toContain("  --band-h: " + String(STRIP_ROOM_REM) + "rem;");
    expect(base).toContain("  height: var(--band-h);");
    expect(item).toContain("  max-height: calc(100% - var(--bar-min) - var(--control-min) - var(--band-h));");
  });

  // A long context under a short panel is no reason for a page: the options stay in reach while the context scrolls
  // above them (John's word of the same day on previews). The panel is pinned so where it takes no more than half the
  // room and leaves the header and the whole question in view over it.
  it("aShortPanelStaysPinnedOverALongContextWhileTheQuestionReadsWholeAboveIt", () => {
    expect(flowsAsOnePage(pane(2400, 181, 120), false)).toBe(false);    // half the room, to the pixel
    expect(flowsAsOnePage(pane(2400, 182, 120), false)).toBe(true);     // a tall panel: one page
    expect(flowsAsOnePage(pane(2400, 150, 212), false)).toBe(false);    // the question ends where the panel begins
    expect(flowsAsOnePage(pane(2400, 150, 213), false)).toBe(true);     // the question would be cut: one page
    // The live item: a question of six lines over a panel of three long options.
    expect(flowsAsOnePage(pane(240, 600, 232), false)).toBe(true);
    // And such a panel is pinned again only with the slack to spare, by each of its two measures.
    expect([flowsAsOnePage(pane(2400, 165, 120), true), flowsAsOnePage(pane(2400, 166, 120), true)]).toEqual([false, true]);
    expect([flowsAsOnePage(pane(2400, 150, 196), true), flowsAsOnePage(pane(2400, 150, 197), true)]).toEqual([false, true]);
  });

  it("aPageThatFlowsGoesBackOnlyOnceItFitsWithRoomToSpare", () => {
    // The two layouts measure the panel a little differently, so a page that flows stays so until it fits by more than the slack.
    expect(FLOW_SLACK_PX).toBe(16);
    expect(flowsAsOnePage(pane(160, 200), true)).toBe(true);            // 360 of 362: inside the slack
    expect(flowsAsOnePage(pane(147, 200), true)).toBe(true);            // 347: a pixel inside the slack
    expect(flowsAsOnePage(pane(146, 200), true)).toBe(false);           // 346: the slack to the pixel
    expect(flowsAsOnePage(pane(60, 120), true)).toBe(false);
  });

  it("aMeasureThatCannotBeReadKeepsThePanelPinned", () => {
    expect(flowsAsOnePage({ pane: 0, above: 0, stripRoom: 66, content: 300, panel: 300, question: 300 }, false)).toBe(false);
    expect(flowsAsOnePage({ pane: Number.NaN, above: 92, stripRoom: 66, content: 300, panel: 300, question: 300 }, true)).toBe(false);
    expect(flowsAsOnePage({ pane: 520, above: 92, stripRoom: 66, content: Number.NaN, panel: 300, question: 300 }, false)).toBe(false);
    expect(flowsAsOnePage({ pane: 520, above: 92, stripRoom: 66, content: 300, panel: 300, question: Number.NaN }, false)).toBe(false);
  });
});

// CC-176. What he reads stays where he scrolled it while the bar he saw is put in its place, kept: the panel's bar is taken out and the kept
// one put in, and an engine that lays the screen out between the two brings back a context scrolled further than the taller scroller then
// allows. The screen puts the scroller back where it last heard a scroll (ui/item/ItemScreen.tsx); this is when.
describe("where a scroller stands once a kept bar is drawn", () => {
  it("isWhereItWasHeardWhereItStandsElsewhereAndThatPlaceIsStillOfIt", () => {
    // The review of eighteen pages beside a list in WebKit: heard at 150, brought back to 128, its range 264 again.
    expect(keepsScroll({ at: 128, heard: 150, most: 264 })).toBe(true);
    // It stands where it was heard, to half a pixel: nothing is written.
    expect(keepsScroll({ at: 150, heard: 150, most: 264 })).toBe(false);
    expect(keepsScroll({ at: 149.6, heard: 150, most: 264 })).toBe(false);
    // Where it was heard is no place of it any more, the context being that much shorter: it stays where the engine put it.
    expect(keepsScroll({ at: 128, heard: 150, most: 128 })).toBe(false);
    expect(keepsScroll({ at: 128, heard: 150, most: 149.4 })).toBe(false);
    expect(keepsScroll({ at: 128, heard: 150, most: 149.6 })).toBe(true);
    // It was heard at its top and stands lower, or the other way: both are put back.
    expect(keepsScroll({ at: 40, heard: 0, most: 264 })).toBe(true);
  });

  it("isNowhereByAMeasureThatCannotBeRead", () => {
    for (const read of [{ at: Number.NaN, heard: 150, most: 264 }, { at: 128, heard: Number.NaN, most: 264 }, { at: 128, heard: 150, most: Number.NaN },
      { at: 128, heard: -1, most: 264 }, { at: 128, heard: 150, most: Number.POSITIVE_INFINITY }])
      expect(keepsScroll(read), JSON.stringify(read)).toBe(false);
    // The screen writes the scroll only in the drawing that changed the kept bar, of the item it heard the scroll of.
    const screen = readText("src/ui/item/ItemScreen.tsx");
    expect(screen).toContain("if (keptBefore.current !== keptNow && box !== null && before.id === shownId && keepsScroll({ at: box.scrollTop, heard: before.top, most: box.scrollHeight - box.clientHeight }))");
    expect(screen.match(/\.scrollTop = /g)).toHaveLength(1);
  });
});
