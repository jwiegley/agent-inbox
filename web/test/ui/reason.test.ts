// Every control that cannot be pressed says why (the polish wave's audit 2,
// row 7; John's rule that he is never shown a control he cannot use without
// being told what to do instead): it names a line in `aria-describedby`,
// and the line is drawn beside it, in the look's reason style, where its
// coming and going move nothing a press could be aimed at. The item's own
// options and escapes had this already (item.test.ts); here are the rest:
// the item bar's down chevron, More and menu, the letter sheet's Send, Mark
// read, the filter's selects, a detail's foot and the terminal view's Copy.
// The detail's foot is held in side.test.ts, beside the foot's other cases.
import { describe, expect, it } from "vitest";
import * as L from "../../src/core/lines";
import { filterChoices } from "../../src/core/stream/choices";
import { filterParts } from "../../src/core/stream/tools";
import { decodeItem } from "../../src/core/wire/item";
import type { Item } from "../../src/core/wire/item";
import { parseJson } from "../../src/core/wire/json";
import { ItemBar, itemMenu } from "../../src/ui/item/ItemBar";
import { describedBy, Reason, ReasonRoom } from "../../src/ui/look/Reason";
import { PaneScreenDrawn } from "../../src/ui/side/PaneScreen";
import { FilterForm } from "../../src/ui/stream/FilterSheet";
import { fixture, readText } from "../support/node";
import { h } from "preact";
import { all, byTestId, expand, textOf } from "../support/vnode";
import type { El, Node } from "../support/vnode";

// A decoded sample, with the keys of `overrides` in place of its own.
function item(name: string, overrides: Partial<Item> = {}): Item {
  return { ...decodeItem(parseJson(fixture(name))), ...overrides };
}

const nothing = (): void => undefined;

describe("why a control cannot be pressed", () => {
  it("aReasonIsALineInTheReasonStyleAndARoomKeepsItsLineWhileItHasNone", () => {
    const [line] = expand(Reason({ id: "why", reason: "Not now.", testid: "why-line" })) as [El];
    expect([line.tag, line.props, textOf(line)]).toEqual(["p", { class: "option-reason", id: "why", "data-testid": "why-line" }, "Not now."]);
    expect(expand(Reason({ id: "why", reason: null }))).toEqual([]);
    // A room is drawn with a reason and without one. Without, it holds one space that does not break, which keeps the line's height, and is hidden from a reader.
    const [said] = expand(ReasonRoom({ id: "why", reason: "Not now." })) as [El];
    expect([said.tag, said.props, textOf(said)]).toEqual(["p", { class: "option-reason", id: "why" }, "Not now."]);
    const [empty] = expand(ReasonRoom({ id: "why", reason: null, testid: "why-room" })) as [El];
    expect([empty.tag, empty.props, textOf(empty)]).toEqual(["p", { class: "option-reason", id: "why", "data-testid": "why-room", "aria-hidden": "true" }, "\u00A0"]);
    // A control names the line only while it has a reason.
    expect([describedBy("why", "Not now."), describedBy("why", null)]).toEqual(["why", undefined]);
  });

  // The item's menu said once, at its foot, why its entries that wait on the stream could not be pressed, for an item that had left the Inbox (the
  // polish wave's audit 2, row 7). John's rule is the stronger one (J123, J141): what cannot be pressed is not drawn. So the menu holds no such
  // entry, says no reason, and nothing of it names one.
  it("theItemsMenuHoldsNothingThatCannotBePressedAndSoSaysNoReason", () => {
    const left = item("c17-poll", { stream: null });
    expect([itemMenu(item("c17-poll")).map((entry) => entry.act), itemMenu(left).map((entry) => entry.act)]).toEqual([["read", "noise", "copy", "chat"], ["copy", "chat"]]);
    expect(itemMenu(item("steward-ready", { stream: null })).map((entry) => entry.act)).toEqual(["copy", "chat"]);
    const bar = (over: Partial<Parameters<typeof ItemBar>[0]> = {}): Node[] => expand(ItemBar({ position: "3 of 44", onBack: nothing, onPane: nothing, onPrevious: nothing,
      onNext: nothing, menu: itemMenu(left), menuOpen: true, onMenu: nothing, busy: false, onAct: nothing, ...over }));
    for (const open of [bar(), bar({ menu: itemMenu(item("c17-poll")) })]) {
      const menu = all(open, (el) => el.props.class === "menu")[0]!;
      expect((menu.children as El[]).every((el) => el.props.role === "menuitem" && el.props.disabled === undefined && el.props["aria-describedby"] === undefined)).toBe(true);
      expect(all(open, (el) => el.props["data-testid"] === "menu-reason" || el.props.class === "option-reason")).toEqual([]);
    }
    expect((all(bar(), (el) => el.props.class === "menu")[0]!.children as El[]).map((el) => el.props["data-testid"])).toEqual(["menu-copy", "menu-chat"]);
    // Nothing of the bar's file keeps a reason for an entry, and the line itself is gone from the lines.
    const source = readText("src/ui/item/ItemBar.tsx");
    expect(source).not.toMatch(/menuReason|MENU_REASON_ID|menu-reason|describedBy|disabled=\{!entry/);
    expect(readText("src/core/lines.ts")).not.toContain("has left the Inbox");
  });

  // At a pass's end the down chevron and More cannot be pressed. They named the line the pass ended on as their reason while the
  // pane drew that line; since J126 (John's word of 2026-12-03: "If the inbox is empty, there should be no content on the right") it
  // draws none, and for some hours the two stood there disabled, saying no reason, over an empty pane. Beside the list the bar now
  // holds what an empty detail's holds, the inspector's button alone: nothing he cannot press is drawn, so nothing owes a reason.
  // And in one pane, where the bar stands whole for its Back, More is not drawn with no item, whose menu would hold nothing (2026-12-04).
  it("theBarOfAPassThatEndedBesideTheListHoldsTheInspectorsButtonAloneAndNothingThatCannotBePressed", () => {
    const bar = (over: Partial<Parameters<typeof ItemBar>[0]> = {}): Node[] => expand(ItemBar({ position: null, onBack: nothing, onPane: null, onPrevious: nothing,
      onNext: null, menu: [], menuOpen: false, onMenu: nothing, busy: false, onAct: nothing, ...over }));
    const toggle = h("button", { "data-testid": "inspector-toggle" });
    const [ended] = bar({ ended: true, inspector: toggle, position: "3 of 44" }) as [El];
    expect([ended.tag, ended.props.class, (ended.children as El[]).map((part) => [part.tag, part.props.class])]).toEqual(["header", "bar", [["div", "bar-actions"]]]);
    expect(all([ended], (el) => typeof el.props["data-testid"] === "string").map((el) => el.props["data-testid"])).toEqual(["inspector-toggle"]);
    // A pass that ended in one pane, where the bar's Back is the way out: the bar with its Back and its chevrons, the down one disabled with no item and naming
    // nothing, and no More, which would open a menu of nothing.
    const whole = bar({ inspector: toggle });
    expect(["item-back", "item-prev", "item-next"].map((id) => [byTestId(whole, id).props.disabled, byTestId(whole, id).props["aria-describedby"]]))
      .toEqual([[undefined, undefined], [undefined, undefined], [true, undefined]]);
    // And the up chevron on the list's first item, where there is none to go up to, is drawn as the down one is at the end: there, not to be
    // pressed, and naming no reason (the lead's word of 2026-12-04). Until then it stood live, and a press on it did nothing.
    const first = bar({ onPrevious: null, onNext: nothing, position: "1 of 44" });
    expect(["item-back", "item-prev", "item-next"].map((id) => [byTestId(first, id).props.disabled, byTestId(first, id).props["aria-describedby"], byTestId(first, id).props.onClick !== undefined]))
      .toEqual([[undefined, undefined, true], [true, undefined, false], [undefined, undefined, true]]);
    expect(all(whole, (el) => el.props["data-testid"] === "item-menu")).toEqual([]);
    // The screen says the pass has ended beside the list by the line the model holds for it, which it draws no more, and by no other mark.
    const screen = readText("src/ui/item/ItemScreen.tsx");
    expect(screen).toContain("const ended = screen === null && (view?.endLine ?? null) !== null && !leaves && props.single !== true;");
    expect(screen).toContain("        ended={ended}\n");
    expect(screen).not.toMatch(/end-line|end-review|item-end|END_LINE_ID|NOTHING_AT_THE_END|leavesSomethingToReview|idleReason/);
    expect(readText("src/ui/item/ItemBar.tsx")).toContain('if (props.ended === true) return <header class="bar"><div class="bar-actions">{props.inspector}</div></header>;');
    expect(readText("src/styles/item.css")).not.toContain("item-end");
  });

  // A part of the filter that the stream holds nothing of said so on its name's line, over a select that could not be opened (the polish wave's
  // audit 2, row 7). John's rule is the stronger one (J141; the lead's word of 2026-12-04): the part is not drawn, so nothing owes a reason, and
  // neither the line, its place in the sheet nor its words are kept.
  it("aPartOfTheFilterWithNothingToChooseIsNotDrawnAndSoSaysNoReason", () => {
    const bare = expand(FilterForm({ parts: filterParts(filterChoices([item("c17-poll")]), null), filter: null, onChange: nothing, onDone: nothing })) as El[];
    for (const part of ["steward", "topic"])
      expect(all(bare, (el) => el.props["data-testid"] === "filter-" + part || el.props["data-testid"] === "filter-" + part + "-reason"), part).toEqual([]);
    // A part with something to choose is a select that can be opened, and names no reason.
    for (const part of ["host", "group"]) {
      const select = byTestId(bare, "filter-" + part);
      expect([select.props.disabled, select.props["aria-describedby"]], part).toEqual([undefined, undefined]);
      const [holder] = all(bare, (el) => el.children.includes(select)) as [El];
      expect((holder.children as El[]).map((el) => el.tag), part).toEqual(["label", "select"]);
    }
    expect(all(bare, (el) => el.props.class === "option-reason" || el.props.disabled !== undefined)).toEqual([]);
    const sheet = readText("src/ui/stream/FilterSheet.tsx");
    expect(sheet).not.toMatch(/disabled|describedBy|option-reason|nothingToChoose|-reason/);
    expect(readText("src/styles/stream.css")).not.toMatch(/\.stream-filter-part/);
    expect(readText("src/core/lines.ts")).not.toContain("Nothing to choose");
  });

  it("theTerminalViewsCopySaysWhyOnTheNotesLineOnlyWhereTheScreenIsToldWhy", () => {
    const pane = (over: Partial<Parameters<typeof PaneScreenDrawn>[0]>): El[] => expand(PaneScreenDrawn({ sessionId: "0a1b2c3d-1794000000", copy: null, copyLabel: "Copy", onBack: nothing,
      name: "ares-pipeline", ...over })) as El[];
    const waiting = pane({ copyReason: L.copyWaitsForHost });
    const note = byTestId(waiting, "pane-note"), why = byTestId(waiting, "pane-copy-reason");
    expect([byTestId(waiting, "pane-copy").props.disabled, byTestId(waiting, "pane-copy").props["aria-describedby"], why.tag, note.children.includes(why)]).toEqual([true, why.props.id, "span", true]);
    expect(textOf(note)).toBe("A read-only picture of the session's terminal. To type, use the terminal itself. Copy waits for the session's host.");
    // The first drawing of each opening has no model yet, and the screen is told nothing: Copy is off and no line comes, which would go again a frame later.
    const first = pane({});
    expect([byTestId(first, "pane-copy").props.disabled, byTestId(first, "pane-copy").props["aria-describedby"], all(first, (el) => el.props["data-testid"] === "pane-copy-reason")])
      .toEqual([true, undefined, []]);
    // With a command to copy, no reason is drawn whatever is handed.
    const ready = pane({ copy: nothing, copyReason: L.copyWaitsForHost });
    expect([byTestId(ready, "pane-copy").props.disabled, byTestId(ready, "pane-copy").props["aria-describedby"], textOf(byTestId(ready, "pane-note"))])
      .toEqual([undefined, undefined, "A read-only picture of the session's terminal. To type, use the terminal itself."]);
    expect(readText("src/ui/side/PaneScreen.tsx")).toContain("const copyReason = model !== null && model.attach() === null ? L.copyWaitsForHost : null;");
  });

  // The two whose components open a dialog or keep a screen's state, which a
  // test without a browser cannot draw: the wiring, as it is written.
  it("theLetterSheetsSendAndMarkReadNameALineWhoseRoomIsKept", () => {
    const letters = readText("src/ui/item/ConditionSheet.tsx");
    expect(letters).toContain("const why = state.letter === null ? L.chooseALetter : null;");
    expect(letters).toContain("disabled={state.letter === null} busy={state.sending || (waits ?? false)} describedBy={describedBy(LETTER_REASON_ID, why)}");
    expect(letters).toContain('<ReasonRoom id={LETTER_REASON_ID} reason={why} testid="sheet-letter-reason" />');
    // The room stands under the letters and over the options' list, so that a letter chosen moves nothing under it.
    expect(letters.indexOf("<ReasonRoom ")).toBeGreaterThan(letters.indexOf('<div class="seg"'));
    expect(letters.indexOf("<ReasonRoom ")).toBeLessThan(letters.indexOf('<ul class="item-option-list">'));
    const stream = readText("src/ui/stream/StreamScreen.tsx");
    expect(stream).toContain("const unpicked = picked !== null && pickedBatch(picked, stream.rows) === null ? L.pickNotices : null;");
    expect(stream).toContain('testid="select-read" describedBy={describedBy("select-read-reason", unpicked)}');
    expect(stream).toContain('{picked !== null && <ReasonRoom id="select-read-reason" reason={unpicked} testid="select-read-reason" />}');
    expect(readText("src/styles/stream.css")).toMatch(/\.stream-tools > \.option-reason \{\n  flex-basis: 100%;\n\}/);
  });
});
