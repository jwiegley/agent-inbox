// Where the focus goes when what had it has gone (the polish wave's audit
// 1, row 15): an item opened in the page's one pane takes it on its
// question, and a strip's Undo that goes while it has it hands it to the
// question on screen or to the list's selected row. The two rules are plain
// code; that the focus then stands there is read in a browser
// (e2e/polish.spec.ts).
import { describe, expect, it } from "vitest";
import { focusHome, opensWithTheFocus, undoHandsTheFocusOn } from "../../src/ui/item/focusHome";
import { readText } from "../support/node";

describe("where the focus goes when what had it has gone", () => {
  it("anItemFirstShownInTheOnePaneTakesTheFocusWhereItStandsNowhere", () => {
    expect(opensWithTheFocus({ single: true, shownBefore: false, shown: true, focusNowhere: true })).toBe(true);
    // Beside a list the row that opened the item has the focus still, and keeps it; and so does any control John put it on.
    expect(opensWithTheFocus({ single: false, shownBefore: false, shown: true, focusNowhere: true })).toBe(false);
    expect(opensWithTheFocus({ single: true, shownBefore: false, shown: true, focusNowhere: false })).toBe(false);
    // A move of the pass is no opening: its own rule gives the question the focus. And a screen that shows no item has no question.
    expect(opensWithTheFocus({ single: true, shownBefore: true, shown: true, focusNowhere: true })).toBe(false);
    expect(opensWithTheFocus({ single: true, shownBefore: false, shown: false, focusNowhere: true })).toBe(false);
    expect(opensWithTheFocus({ single: true, shownBefore: true, shown: false, focusNowhere: true })).toBe(false);
  });

  it("anUndoThatGoesWithTheFocusHandsItOnAndNoOtherDrawingMovesIt", () => {
    expect(undoHandsTheFocusOn({ hadFocus: true, offered: false, focusNowhere: true })).toBe(true);
    // An Undo that did not have the focus hands nothing on; nor one that is still offered; nor where the focus stands on something by then.
    expect(undoHandsTheFocusOn({ hadFocus: false, offered: false, focusNowhere: true })).toBe(false);
    expect(undoHandsTheFocusOn({ hadFocus: true, offered: true, focusNowhere: true })).toBe(false);
    expect(undoHandsTheFocusOn({ hadFocus: true, offered: false, focusNowhere: false })).toBe(false);
  });

  it("theFocusGoesToTheQuestionOnScreenAndWithNoneToTheSelectedRow", () => {
    const question = { name: "question" }, row = { name: "row" };
    const page = (has: { question: boolean; row: boolean }): ParentNode => ({
      querySelector: (selector: string): unknown => (selector === '[data-testid="panel-question"]' ? (has.question ? question : null)
        : selector === '[data-testid="row"][data-selected="true"] [data-testid="row-open"]' ? (has.row ? row : null) : null),
    }) as unknown as ParentNode;
    expect(focusHome(page({ question: true, row: true }))).toBe(question);
    expect(focusHome(page({ question: false, row: true }))).toBe(row);
    expect(focusHome(page({ question: true, row: false }))).toBe(question);
    expect(focusHome(page({ question: false, row: false }))).toBeNull();
  });

  // The wiring. The item's screen asks the rule in the effect that moves the focus after a pass, with whether it is the page's one pane; the strip reads
  // whether its Undo has the focus as its drawing begins, while the button is still in the page, and hands the focus on before the paint.
  it("theItemsScreenAndTheStripAskTheRulesWhereTheFocusIsRead", () => {
    const screen = readText("src/ui/item/ItemScreen.tsx"), strip = readText("src/ui/item/Strip.tsx");
    expect(screen).toContain("const opens = opensWithTheFocus({ single: props.single === true, shownBefore: before.id !== null, shown: shownId !== null, "
      + 'focusNowhere: focusAtShut(document.activeElement, document.body) === "nowhere" });');
    expect(screen).toContain("    if (!opens) {\n      if (current === null || before.model !== current || before.id === null || shownId === null || before.id === shownId) return;");
    expect(strip).toContain('const undoFocused = document.activeElement?.getAttribute("data-testid") === "strip-undo";');
    expect(strip).toContain("  useLayoutEffect(() => {\n    if (undoHandsTheFocusOn({ hadFocus: undoFocused, offered, "
      + 'focusNowhere: focusAtShut(document.activeElement, document.body) === "nowhere" })) focusHome(document)?.focus({ preventScroll: true });\n  });');
    // The Undo is the strip's one button, by its test id.
    expect(strip.match(/testid="strip-undo"/g)).toHaveLength(1);
  });
});
