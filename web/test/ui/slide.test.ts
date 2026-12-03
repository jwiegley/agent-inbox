// The rows of a list closing up after a row John dealt with has left
// (John's J114; the polish wave's audit 1, rows 10 and 12): how far each
// block is drawn from is plain code, held here, with the two measures of the
// slide against the look's tokens and the list's stillness, and the
// screen's wiring. That the row itself paints no further frame, that the
// rows end where they ended, and that nothing slides for the gateway's own
// removals or for a reader who asked for less motion, are read in a browser
// (e2e/polish.spec.ts).
import { describe, expect, it } from "vitest";
import { LIST_SETTLE_MS } from "../../src/core/stream/stillness";
import { SLIDE_EASE, SLIDE_MS, slideBy } from "../../src/ui/look/slide";
import { listFiles, readText } from "../support/node";

const BOX = { top: 100, bottom: 700 };

describe("the rows of a list closing up", () => {
  it("eachBlockThatCameUpIsDrawnFromWhereItStood", () => {
    // A row of 64 left over three rows: each is drawn from 64 under where it stands now.
    const rows = [{ was: 264, top: 200, bottom: 264, within: -1 }, { was: 328, top: 264, bottom: 328, within: -1 }, { was: 392, top: 328, bottom: 392, within: -1 }];
    expect(slideBy(rows, BOX)).toEqual([64, 64, 64]);
    // What stood over the row that left did not move, and is drawn where it stands; so is a block that was not there before, and one that came to stand lower.
    expect(slideBy([{ was: 136, top: 136, bottom: 200, within: -1 }, { was: undefined, top: 200, bottom: 264, within: -1 }, { was: 200, top: 264, bottom: 328, within: -1 }], BOX)).toEqual([0, 0, 0]);
    // Under half a pixel is no move; and a measure that is no number moves nothing.
    expect(slideBy([{ was: 200.4, top: 200, bottom: 264, within: -1 }, { was: 200.5, top: 200, bottom: 264, within: -1 }, { was: Number.NaN, top: 200, bottom: 264, within: -1 }], BOX)).toEqual([0, 0.5, 0]);
    expect(slideBy([], BOX)).toEqual([]);
    // A section's head kept at the scroller's top, measured where it is drawn, before and after: it stands, and the rows under it slide past it.
    expect(slideBy([{ was: 100, top: 100, bottom: 136, within: -1 }, { was: 180, top: 116, bottom: 180, within: -1 }, { was: 244, top: 180, bottom: 244, within: -1 }], BOX)).toEqual([0, 64, 64]);
  });

  it("aBlockThatSlidesTakesWhatItHoldsWithIt", () => {
    // A group came up by 64 with its two rows: the group slides, and its rows, which came up by as much, are drawn where they stand inside it.
    const group = [{ was: 264, top: 200, bottom: 392, within: -1 }, { was: 308, top: 244, bottom: 318, within: 0 }, { was: 382, top: 318, bottom: 392, within: 0 }];
    expect(slideBy(group, BOX)).toEqual([64, 0, 0]);
    // A row left inside a group: the group stands where it stood, and its rows after that one slide by themselves; the row after the group slides too.
    const inside = [{ was: 200, top: 200, bottom: 318, within: -1 }, { was: 244, top: 244, bottom: 318, within: 0 }, { was: 392, top: 318, bottom: 382, within: 0 }, { was: 456, top: 392, bottom: 456, within: -1 }];
    expect(slideBy(inside, BOX)).toEqual([0, 0, 74, 64]);
  });

  it("aBlockTheScrollerShowsNothingOfIsNotAnimated", () => {
    // Below the scroller's box, before and after: nothing of it is seen on its way.
    expect(slideBy([{ was: 864, top: 800, bottom: 864, within: -1 }], BOX)).toEqual([0]);
    // It comes into the box from below it: seen, and drawn from where it stood.
    expect(slideBy([{ was: 724, top: 660, bottom: 724, within: -1 }], BOX)).toEqual([64]);
    // Above the box now, and above it where it stood: not seen. Above it now, and reaching into it from where it stood: seen.
    expect(slideBy([{ was: 0, top: -64, bottom: 0, within: -1 }], BOX)).toEqual([0]);
    expect(slideBy([{ was: 60, top: -4, bottom: 60, within: -1 }], BOX)).toEqual([64]);
  });

  // The slide is the look's --t-2 on its --ease, and is over inside the time a row that came to its place takes no press (stillness.ts): the click guard's rule is as it was.
  it("theSlideIsTheLooksSecondTimeAndEndsInsideTheListsSettleTime", () => {
    const tokens = readText("src/styles/tokens.css");
    expect(tokens).toContain("--t-2: " + String(SLIDE_MS) + "ms;");
    expect(tokens).toContain("--ease: " + SLIDE_EASE + ";");
    expect(SLIDE_MS).toBeLessThan(LIST_SETTLE_MS);
  });

  // The wiring: the screen measures in its drawing, only where a row of an item this device has a write of is still in the page, and closes up before the paint.
  it("theStreamMeasuresInItsDrawingAndClosesUpBeforeThePaint", () => {
    const screen = readText("src/ui/stream/StreamScreen.tsx");
    expect(screen).toContain("closing.current = beforeLeaving(list.current, (id) => local.sending.has(id) || local.queued.has(id));");
    expect(screen).toContain("useLayoutEffect(() => closeUp(list.current, closing.current));");
    expect(screen.indexOf("closing.current = beforeLeaving(")).toBeGreaterThan(screen.indexOf("const local = signalOf(session.local).value;"));
    const slide = readText("src/ui/look/slide.ts");
    // Less motion is asked of the browser before anything is measured, and the slide leaves nothing behind it: no fill, and no style written.
    expect(slide.indexOf("if (still()) return null;")).toBeLessThan(slide.indexOf("block.getBoundingClientRect().top"));
    expect(slide).toContain('window.matchMedia("(prefers-reduced-motion: reduce)").matches');
    expect(slide).not.toMatch(/fill:|\.style\b|setProperty/);
    // And it is the one file of the page that animates from script, in one call.
    const sources = listFiles("src").filter((file) => file.endsWith(".ts") || file.endsWith(".tsx")).map((file) => "src/" + file);
    expect(sources.filter((file) => /\.animate\(/.test(readText(file)))).toEqual(["src/ui/look/slide.ts"]);
    expect(slide.match(/\.animate\(/g)).toHaveLength(1);
    // A slide ends at a drawing after which the list holds another number of blocks, as his Undo inside the slide's time puts the row back: what was
    // left of it would draw the rows under that row off their places (e2e/stable.spec.ts's foot-band case, run alone, presses Undo inside it).
    expect(slide).toContain("if (ran === undefined || list.querySelectorAll(BLOCKS).length === ran.blocks) return;");
    expect(slide.match(/slide\.cancel\(\)/g)).toHaveLength(2);
    // A block takes no pointer while it slides, by the slide's own two frames, which end with it.
    expect(slide.match(/pointerEvents: "none"/g)).toHaveLength(2);
  });
});
