// A task list's whole review as it is drawn (CC-176): its block, which wraps inside its box with each line's indent kept, and the strip's line
// of a walk that stopped, which stands with no control. What a browser alone can say of either, that no line of the review is cut on a phone and
// that the strip's words do not move, is e2e/goal-review.spec.ts's.
//
// Every character outside ASCII is written as its escape: the middle dot is "\u00B7".
import { describe, expect, it } from "vitest";
import { shownScreen } from "../../src/core/item/itemScreen";
import type { ShownScreen } from "../../src/core/item/itemScreen";
import type { Strip } from "../../src/core/item/strip";
import { NO_MARKS } from "../../src/core/stream/local";
import { decodeItem } from "../../src/core/wire/item";
import type { Item } from "../../src/core/wire/item";
import { parseJson } from "../../src/core/wire/json";
import { Context } from "../../src/ui/item/Context";
import { StripRegion } from "../../src/ui/item/Strip";
import { Markdown } from "../../src/ui/markdown/Markdown";
import { rules } from "../support/css";
import { T0 } from "../support/keys";
import { fixture, readText } from "../support/node";
import { all, byTestId, expand, textOf } from "../support/vnode";
import type { El } from "../support/vnode";

const ORIGIN = "https://inbox.example";
const LINES = ["Current completion gate: enabled", "- \"t1\": \"Write the index page\" [complete] evidence: \"written\"", "  - \"t2a\": \"Check the links\" [pending]", "",
  "Proposed completion gate: enabled", "    - \"t9a1\": \"A subtask of a subtask, with a line long enough to wrap on any phone that there is\""];
const REVIEW = LINES.join("\n");
const SENTENCE = "This review has 18 pages at the terminal. Confirm turns each page that is left there, checked against what is shown here before its key, and confirms the last.";

// An item of the sample `c17-poll` whose context holds the review in a fence, under the rule `rule` and the call's id `call`.
function item(rule: string | null, call: string | null): Item {
  const base = decodeItem(parseJson(fixture("c17-poll")));
  return { ...base, ask: "Task list confirmation", context: "A long plan\n\n```text\n" + REVIEW + "\n```\n\n" + SENTENCE, context_format: "markdown",
    risk: { level: "risky", rule, context_word: null }, native: { ...base.native, tool_use_id: call } };
}

const screenOf = (of: Item): ShownScreen => shownScreen({ item: of, version: of, nowMs: T0, timeZone: "UTC", size: "standard", local: NO_MARKS, offline: false });
const contextOf = (of: Item): El => byTestId(expand(Context({ screen: screenOf(of), timeZone: "UTC", origin: ORIGIN, onSession: null })), "item-context");

describe("a task list's whole review, drawn", () => {
  // The block of the whole review is drawn a line an element: each line's indent in a part of its own and the rest beside it, so that the rest
  // wraps in its own box and goes on under its first word. The line feeds are in the lines, so the block's text is the review, character for
  // character. A page's own item, a hold and every other context draw their blocks as before, one text in the block.
  it("drawsItsBlockALineAnElementWithEachIndentApartAndDropsNothing", () => {
    const context = contextOf(item("goal-task-list", "pi-goal-tasks:s1"));
    expect([context.props["data-review"], context.props["data-commands"], (context.children as El[]).map((el) => el.tag)]).toEqual(["true", undefined, ["p", "pre", "p"]]);
    const [first, block, last] = context.children as [El, El, El];
    expect([textOf(first), textOf(block), textOf(last)]).toEqual(["A long plan", REVIEW, SENTENCE]);
    expect([block.props["data-hang"], (block.children as El[]).map((el) => el.tag)]).toEqual(["true", ["code"]]);
    const drawn = (block.children[0] as El).children as El[];
    expect(drawn.map((line) => [line.tag, line.props.class, (line.children as El[]).map((part) => [part.tag, part.props.class, textOf(part)])])).toEqual(LINES.map((line, at) => {
      const indent = /^ */.exec(line)?.[0] ?? "";
      return ["span", "md-line", [["span", "md-indent", indent], ["span", "md-rest", line.slice(indent.length) + (at < LINES.length - 1 ? "\n" : "")]]];
    }));
    // No attribute and no style is made of the text: the indent is its own characters.
    expect(all([block], (el) => Object.keys(el.props).some((name) => name === "style" || (name.startsWith("data-") && name !== "data-hang")))).toEqual([]);
    expect(all([block], (el) => Object.keys(el.props).some((name) => name !== "class" && name !== "data-hang")), "a line and its parts have a class and nothing else").toEqual([]);
    // Any other item's block is one text, as it was.
    for (const other of [item("goal-task-list", "pi-goal-tasks-page:3#s1"), item("goal-draft", "pi-goal-tasks:s1"), item("warden-hold", null), item(null, "pi-goal-tasks:s1")]) {
      const plain = contextOf(other), pre = (plain.children as El[])[1];
      expect([plain.props["data-review"], pre?.tag, pre?.props["data-hang"], pre?.children.map((child) => (typeof child === "string" ? "text" : child.tag)),
        (pre?.children[0] as El | undefined)?.children], String(other.risk.rule) + " " + String(other.native.tool_use_id)).toEqual([undefined, "pre", undefined, ["code"], [REVIEW]]);
    }
    // The Markdown draws it so only where it is asked to.
    expect(all(expand(Markdown({ text: "```\n  a\n```", origin: ORIGIN })), (el) => el.props.class === "md-line")).toEqual([]);
    expect(all(expand(Markdown({ text: "```\n  a\n```", origin: ORIGIN, hang: true })), (el) => el.props.class === "md-line").map(textOf)).toEqual(["  a"]);
  });

  it("wrapsThatBlockInsideItsBoxByTheSheet", () => {
    const sheet = rules(readText("src/styles/item.css")), declsOf = (selector: string): Record<string, string> | undefined => sheet.find((rule) => rule.selector === selector && rule.media === null)?.decls;
    // As a hold's commands wrap: its own breaks kept, a long word broken where it must be.
    expect(declsOf(".item-context pre[data-hang]")).toEqual({ "white-space": "pre-wrap", "overflow-wrap": "anywhere" });
    expect(declsOf(".item-context[data-commands] pre")).toEqual({ "white-space": "pre-wrap", "overflow-wrap": "anywhere" });
    // A line is a row of two: the indent keeps its width, and never more than half the box; the rest has what is left and wraps in it.
    expect(declsOf(".md-line")).toMatchObject({ "display": "flex" });
    expect(declsOf(".md-indent")).toEqual({ "flex": "none", "max-width": "50%", "overflow": "hidden", "white-space": "pre" });
    expect(declsOf(".md-rest")).toEqual({ "flex": "1 1 0", "min-width": "0" });
  });

  // The line laid over an item's head while the bar he saw is kept says hera's word of each page on a second device, and a Next stands beside it:
  // the line has the room its controls leave, whatever it reads, so that the Next stands at the bar's far end and moves under no pointer as the
  // line's length changes (the lead's word of 2026-12-09). In a browser: e2e/goal-review.spec.ts.
  it("givesTheLineOverAnItemsHeadTheRoomItsControlsLeaveSoThatNoControlMovesWithItsWords", () => {
    const sheet = rules(readText("src/styles/item.css")), declsOf = (selector: string): Record<string, string> | undefined => sheet.find((rule) => rule.selector === selector && rule.media === null)?.decls;
    expect(declsOf(".item-was > .item-bar > .quote")).toEqual({ "flex": "1 1 0", "min-width": "0" });
    expect(declsOf(".item-was > .item-bar")).toMatchObject({ "display": "flex", "flex-wrap": "wrap", "align-items": "center" });
    // The line is the look's quote, and the Next stands after it in the bar.
    expect(readText("src/ui/item/AnswerBar.tsx")).toContain('return <p class="quote" role="status" data-testid="bar-line">{line}</p>;');
  });

  // The strip's line of a walk that stopped (core/item/strip.ts, `shut`): the danger's tone and hera's words, with no control, since its item is
  // closed; and where it followed a line that stood beside the Undo with no break, it stands in that line's place, the Undo's room kept.
  it("saysAWalkThatStoppedInTheDangersToneWithNoControlAndInThePlaceOfTheLineBefore", () => {
    const STOPPED: Strip = { text: "Stopped at page 3 of 18: nothing was confirmed. Go on a page at a time, or finish at the terminal", undoable: false, tone: "danger",
      target: "itm_01", untilMs: null, holdId: null, opens: "itm_01", sinceMs: T0, shut: true };
    const opened: string[] = [];
    const region = (strip: Strip, kept: boolean): El => (expand(StripRegion({ strip, bar: null, onUndo: () => undefined, onOpen: (id) => opened.push(id), rests: false, kept })) as [El])[0];
    const stands = region(STOPPED, true);
    expect([stands.props["data-tone"], stands.props["data-undoable"], stands.props["data-kept"]]).toEqual(["danger", undefined, "true"]);
    expect((stands.children as El[]).map((child) => [child.tag, child.props.class, child.props["data-testid"]])).toEqual([["p", "strip-line", "strip-line"], ["span", "strip-undo-place", undefined]]);
    expect(textOf(stands.children[0] as El)).toBe(STOPPED.text);
    // Come into a strip that was empty: the line alone.
    const came = region(STOPPED, false);
    expect([came.props["data-kept"], (came.children as El[]).map((child) => child.props.class)]).toEqual([undefined, ["strip-line"]]);
    // The line of an answer that did not go, whose item is his to answer again, has its control as before.
    const { shut: _, ...notSent } = STOPPED;
    expect((region({ ...notSent, text: "Not sent \u00B7 Confirm \u00B7 dev-goal \u00B7 Too many requests: wait 1 s." }, true).children as El[]).map((child) => child.props["data-testid"]))
      .toEqual(["strip-line", "strip-open"]);
    expect(opened).toEqual([]);
  });
});
