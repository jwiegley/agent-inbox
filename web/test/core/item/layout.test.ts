// Whether an item's screen is laid out as one page (John's word of
// 2026-11-30: a question of six lines over three long options was cut
// above a panel that scrolled in itself). Since his word of 2026-12-03
// (J121) the panel stands first, pinned over what scrolls or as the page's
// first part; the rule is a sum of heights and reads no order, so its cases
// are as they were, and only their words follow. This client's own cases:
// the native screen keeps its panel pinned at every length.
import { describe, expect, it } from "vitest";
import { FLOW_SLACK_PX, STRIP_ROOM_REM, flowsAsOnePage } from "../../../src/core/item/layout";
import { readText } from "../../support/node";

// A pane of 520 px under a bar of 48 and a freshness line of 44, with a strip's room of 66: 362 px for the item, the panel
// and what scrolls under it. The question ends where what scrolls does, unless a case says where.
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
    expect(STRIP_ROOM_REM).toBe(3 * 0.375 + 2.75 + 0.25);
    const tokens = readText("src/styles/tokens.css"), item = readText("src/styles/item.css"), base = readText("src/styles/base.css");
    expect(tokens).toContain("--s-3: 0.375rem;");
    expect(base).toContain("  height: calc(3 * var(--s-3) + 2.75rem + 0.25rem);");
    expect(item).toContain("- (3 * var(--s-3) + 2.75rem + 0.25rem));");
  });

  // A long context under a short panel is no reason for a page: the options stay in reach while the context scrolls
  // beneath them (John's word of 2026-11-30 on previews; J121 for where they stand). The panel is pinned so where it takes
  // no more than half the room and leaves the header and the whole question in view under it.
  it("aShortPanelStaysPinnedOverALongContextWhileTheQuestionReadsWholeUnderIt", () => {
    expect(flowsAsOnePage(pane(2400, 181, 120), false)).toBe(false);    // half the room, to the pixel
    expect(flowsAsOnePage(pane(2400, 182, 120), false)).toBe(true);     // a tall panel: one page
    expect(flowsAsOnePage(pane(2400, 150, 212), false)).toBe(false);    // the question ends at the foot of the room the panel leaves
    expect(flowsAsOnePage(pane(2400, 150, 213), false)).toBe(true);     // the question would be cut: one page
    // The live item: a question of six lines beside a panel of three long options.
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
