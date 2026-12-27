// The item screen's parts (S6.1 to S6.4, S6.7 to S6.9; the look-and-feel
// addendum, 3.2, 4.1, 4.4, 4.7 and 4.12): the bar and its menu, what scrolls,
// Markdown as elements, the pinned panel and each answer bar, the frame's
// place for the item, and the undo strip with the frame's place for it
// (4.11). Each is a function of
// its props that calls no hook, read through `expand`. The screen itself
// keeps listeners and refs, and no test here can mount it: what it decides
// is core's or plain code's, held by cases that run it (the model and its
// wait, what stands over the item, the keys' hands, the screen in front),
// and what is read from its text here is policy (one model, no history
// written, no title, no Drop from the menu, no key heard by a sheet) and
// wiring, the lines that join those pieces to the page. How the parts are
// laid out is the sheet's.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7", the star "\u2605".
import { IDBFactory } from "fake-indexeddb";
import { Fragment, h, isValidElement } from "preact";
import type { ComponentChildren, VNode } from "preact";
import { describe, expect, it } from "vitest";
import type { Route } from "../../src/core/app/routes";
import { InboxSession } from "../../src/core/app/session";
import { overTheHead } from "../../src/core/item/answerBar";
import { shownScreen } from "../../src/core/item/itemScreen";
import type { ShownScreen } from "../../src/core/item/itemScreen";
import { ItemOver } from "../../src/core/item/over";
import { headerParts, ItemScreenModel } from "../../src/core/item/screenModel";
import { GatewayClient } from "../../src/core/net/client";
import { NoticeBoard } from "../../src/core/notice";
import type { Strip } from "../../src/core/item/strip";
import { SETTLE_MS } from "../../src/core/settle";
import { Cache } from "../../src/core/store/cache";
import { openDb } from "../../src/core/store/db";
import { SettingsStore } from "../../src/core/store/settings";
import { NO_MARKS } from "../../src/core/stream/local";
import type { Item } from "../../src/core/wire/item";
import type { DirectAnswer, DirectQuestion } from "../../src/core/wire/direct";
import { ItemCopies } from "../../src/core/item/copies";
import { Frame } from "../../src/ui/Frame";
import { typedState } from "../../src/core/item/replyText";
import * as L from "../../src/core/lines";
import { AnswerBar } from "../../src/ui/item/AnswerBar";
import type { BarActions, Boxes, TypedField } from "../../src/ui/item/AnswerBar";
import { Context } from "../../src/ui/item/Context";
import { DirectContext, DirectQuestions, DirectText } from "../../src/ui/item/DirectQuestions";
import { DropConfirm } from "../../src/ui/item/DropConfirm";
import { ItemBar, itemMenu, menuFocus } from "../../src/ui/item/ItemBar";
import { MoreOptionsSheet } from "../../src/ui/item/MoreOptionsSheet";
import { Panel } from "../../src/ui/item/Panel";
import { Sheet } from "../../src/ui/item/Sheet";
import { actedOffTheStrip, holdBar, StripRegion } from "../../src/ui/item/Strip";
import { itemKey, keyDown, pressOf, takerOf } from "../../src/ui/keys";
import { SheetShell } from "../../src/ui/look/SheetShell";
import { tapEnds, tapTaken } from "../../src/ui/look/tapEnds";
import { Markdown } from "../../src/ui/markdown/Markdown";
import { TestClock } from "../support/clock";
import { decl, rules } from "../support/css";
import { GENERATOR_B64URL, T0, scalarOneKey } from "../support/keys";
import { TestChannel, TestLocks } from "../support/locks";
import { readText } from "../support/node";
import { item } from "../support/pages";
import { BRIDGE_ID, bridgeItem, bridgeQuestion, direct, GOAL_DRAFT, WARDEN, WARDEN_ASK, WARDEN_REVIEW } from "../support/bridge";
import { ScriptedFetch } from "../support/scriptedFetch";
import { all, byTestId, expand, textOf } from "../support/vnode";
import type { El, Node } from "../support/vnode";

const ORIGIN = "https://inbox.example";

// The screen of `of` at T0 in UTC, as a screen that shows `version` of it draws it, hera heard unless `offline`.
function screenOf(of: Item, on: { version?: Item | null; offline?: boolean; size?: "standard" | "large" } = {}): ShownScreen {
  return shownScreen({ item: of, version: on.version ?? of, nowMs: T0, timeZone: "UTC", size: on.size ?? "standard", local: NO_MARKS, offline: on.offline ?? false });
}

// The elements under `nodes` whose `data-testid` is `id`, and the test ids there are among them.
const withId = (nodes: Node[], id: string): El[] => all(nodes, (el) => el.props["data-testid"] === id);
const ids = (nodes: Node[]): string[] => all(nodes, (el) => typeof el.props["data-testid"] === "string").map((el) => String(el.props["data-testid"]));
// Every tag under `nodes`, once each, in the order of the alphabet.
const tags = (nodes: Node[]): string[] => [...new Set(all(nodes, () => true).map((el) => el.tag))].sort();

// What the controls of a bar were asked to do, each as a word.
function recorder(): { done: string[]; actions: BarActions } {
  const done: string[] = [];
  const note = (word: string) => (): void => {
    done.push(word);
  };
  return { done, actions: { answer: (key) => done.push("answer:" + key), confirm: note("confirm"), reply: note("reply"), chat: note("chat"), more: note("more"),
    moreOptions: note("moreOptions"), custom: note("custom"), skipAnswer: note("skip"), note: note("note"), context: note("context"), pane: note("pane"),
    notAQuestion: note("noise"), next: note("next"), showNewVersion: note("new") } };
}

// A bar of `screen`, drawn with nothing armed, no Context button and no write under way, unless `over` says otherwise.
function barOf(screen: ShownScreen, actions: BarActions, over: { armedKey?: string | null; contextOffered?: boolean; contextFront?: boolean; busy?: boolean } = {}): Node[] {
  return expand(AnswerBar({ bar: screen.bar, itemId: screen.item.id, offlineLine: screen.offlineLine, armedKey: over.armedKey ?? null,
    contextOffered: over.contextOffered ?? false, contextFront: over.contextFront ?? false, busy: over.busy ?? false, actions }));
}

// The ref of every anchor in the tree `node` draws, in document order. Preact
// keeps an element's ref beside its props, so `expand` does not show it.
function anchorRefs(node: unknown): ((el: unknown) => void)[] {
  if (Array.isArray(node)) return node.flatMap((member) => anchorRefs(member));
  if (typeof node !== "object" || node === null || !("props" in node) || !("type" in node)) return [];
  const { type, props, ref } = node as { type: unknown; props: { children?: unknown }; ref?: unknown };
  if (typeof type === "function") return anchorRefs((type as (given: unknown) => unknown)(props));
  const own = type === "a" && typeof ref === "function" ? [ref as (el: unknown) => void] : [];
  return [...own, ...anchorRefs(props.children)];
}

// Presses the button `el`, as a click does.
function press(el: El): void {
  (el.props.onClick as (event: unknown) => void)({ currentTarget: null });
}

describe("Markdown as elements (P3)", () => {
  const TEXT = ["# One", "", "###### Six", "", "A *b* **c** `d` [e](https://example.org/x) and <https://example.net/>.", "", "- first", "- second", "", "> quoted", "",
    "---", "", "```", "<b>code</b>", "```", "", "| a | b |", "|---|---|", "| 1 | 2 |"].join("\n");

  it("eachBlockIsItsOneElementAndAHeadingStandsTwoBelowItsLevel", () => {
    const drawn = expand(Markdown({ text: TEXT, origin: ORIGIN })) as El[];
    expect(drawn.map((el) => el.tag)).toEqual(["h3", "h6", "p", "ul", "blockquote", "hr", "pre", "table"]);
    expect(expand(Markdown({ text: "## Two\n\n### Three\n\n#### Four\n\n##### Five", origin: ORIGIN })).map((el) => (el as El).tag)).toEqual(["h4", "h5", "h6", "h6"]);
    const [, , paragraph, list, quote, , code, table] = drawn as [El, El, El, El, El, El, El, El];
    expect((paragraph.children.filter((node) => typeof node !== "string") as El[]).map((el) => [el.tag, textOf(el)])).toEqual([
      ["em", "b"], ["strong", "c"], ["code", "d"], ["a", "e"], ["span", "example.org"], ["a", "https://example.net/"], ["span", "example.net"]]);
    expect(textOf(paragraph)).toBe("A b c d eexample.org and https://example.net/example.net.");
    expect((list.children as El[]).map((el) => [el.tag, textOf(el)])).toEqual([["li", "first"], ["li", "second"]]);
    expect([quote.props.class, textOf(quote)]).toEqual(["quote", "quoted"]);
    // Code is its text, verbatim, in a `code` in a `pre`: markup in it is characters.
    expect([(code.children[0] as El).tag, textOf(code)]).toEqual(["code", "<b>code</b>"]);
    expect(all([table], () => true).map((el) => el.tag)).toEqual(["table", "thead", "tr", "th", "th", "tbody", "tr", "td", "td"]);
    expect(textOf(table)).toBe("ab12");
    // No element but the ones the file names.
    expect(tags(drawn)).toEqual(["a", "blockquote", "code", "em", "h3", "h6", "hr", "li", "p", "pre", "span", "strong", "table", "tbody", "td", "th", "thead", "tr", "ul"]);
  });

  // Review Focus 5: a link is an anchor only where the link rule lets it
  // through, its address set by that rule's own function on the element, and
  // no attribute of any element comes from the text.
  it("aLinkIsAnAnchorOnlyWhereTheRuleLetsItThroughAndNoAttributeIsTheTexts", () => {
    const hostile = ["[x](javascript:alert)", "[own](https://inbox.example/v1/items)", "[u](https://a@evil.example/)", "[up](HTTPS://example.org/)",
      "<img src=x onerror=alert(1)>", "<script>alert(2)</script>", "![pic](https://example.org/p.png)", "[ok](https://example.org/a?b=c)"].join("\n\n");
    const drawn = expand(Markdown({ text: hostile, origin: ORIGIN })) as El[];
    expect(tags(drawn)).toEqual(["a", "p", "span"]);
    expect(drawn.map((el) => textOf(el))).toEqual(["x", "own", "u", "up", "<img src=x onerror=alert(1)>", "<script>alert(2)</script>", "picexample.org", "okexample.org"]);
    // Every attribute there is: the host spans' class, and nothing else. An anchor has none: its address is no attribute of the tree.
    const props = all(drawn, () => true).map((el) => [el.tag, Object.keys(el.props)]);
    expect(props).toEqual([["p", []], ["p", []], ["p", []], ["p", []], ["p", []], ["p", []], ["p", []], ["a", []], ["span", ["class"]], ["p", []], ["a", []], ["span", ["class"]]]);
    // The anchor's ref, which Preact keeps beside its props, sets the address through links.ts, and the anchor opens apart from the page.
    const set = anchorRefs(Markdown({ text: hostile, origin: ORIGIN })).map((ref) => {
      const element = { href: "", target: "", rel: "" };
      ref(element);
      ref(null);
      return element;
    });
    expect(set).toEqual([{ href: "https://example.org/p.png", target: "_blank", rel: "noopener noreferrer" },
      { href: "https://example.org/a?b=c", target: "_blank", rel: "noopener noreferrer" }]);
    const text = readText("src/ui/markdown/Markdown.tsx");
    expect(text).not.toMatch(/href|innerHTML|dangerouslySet/);
    expect(text).toContain("if (anchor !== null) setLinkTarget(anchor, target);");
  });
});

// CC-179; J202: a question of which several options may be chosen. Its bar, on the screen that keeps its boxes: a group named by the
// question, a checkbox of the look's own for each option on a line with its key, its label and its description, and Submit, which says
// how many are checked. On a screen that keeps none, the options are words under the line that says where it is answered.
describe("the bar of a question that takes several of its options (CC-179)", () => {
  const many = item("c17-poll", { select: "many" });
  const withBoxes = (boxes: Partial<Boxes> & { done?: string[] } = {}, of: Item = many, busy: boolean | "settling" = false): Node[] => {
    const screen = screenOf(of), done = boxes.done ?? [];
    return expand(AnswerBar({ bar: screen.bar, itemId: of.id, offlineLine: null, armedKey: null, contextOffered: false, contextFront: false, busy, actions: recorder().actions,
      boxes: { question: of.ask, checked: [], cleared: false, step: false, onToggle: (key) => done.push("toggle:" + key) > 0, onSubmit: () => void done.push("submit"), ...boxes } }));
  };
  const boxOf = (drawn: Node[], key: string): El => withId(drawn, "check").find((el) => el.props["data-key"] === key)!;

  it("isAGroupOfBoxesNamedByTheQuestionAndASubmitThatSaysItsCount", () => {
    const none = withBoxes();
    expect(ids(none).filter((id) => id !== "check-row" && id !== "check")).toEqual(["bar", "bar-offline-room", "bar-checks", "bar-submit", "bar-cleared"]);
    expect(withId(none, "option")).toEqual([]);
    const group = byTestId(none, "bar-checks");
    expect([byTestId(none, "bar").props["data-several"], group.tag, group.props.class, group.props["aria-label"]]).toEqual(["true", "fieldset", "item-checks", many.ask]);
    // Each option: a label that holds the look's checkbox, the key, the label and the first line of the description.
    const lines = withId(none, "check-row");
    expect(lines.map((el) => [el.tag, el.props.class, el.props["data-key"], el.props["data-checked"], el.props["data-enabled"]]))
      .toEqual(many.options!.map((one) => ["label", "item-check", one.key, "false", "true"]));
    expect(withId(none, "check").map((el) => [el.tag, el.props.type, el.props.class, el.props.checked, el.props.disabled])).toEqual(many.options!.map(() => ["input", "checkbox", "check", false, false]));
    const bar = screenOf(many).bar;
    expect(lines.map((el) => textOf(el))).toEqual(bar.type === "options" ? bar.buttons.map((one) => one.key + one.label + (one.detail ?? "") + (one.recommended ? "\u2605" : "")) : []);
    expect(lines.map((el) => textOf(el)).join("")).toContain(String(many.options![0]!.label));
    // Submit: the filled button, off with none checked, and named by its count in words.
    const submit = byTestId(none, "bar-submit");
    expect([submit.tag, submit.props.class, textOf(submit), submit.props.disabled, submit.props["aria-label"], submit.props["data-count"]])
      .toEqual(["button", "btn btn--primary", "Submit", true, "Submit: no option chosen", "0"]);
    expect([byTestId(none, "bar-cleared").props.role, textOf(byTestId(none, "bar-cleared"))]).toEqual(["status", ""]);
  });

  it("checksABoxAtItsPressAndSendsAtSubmitAlone", () => {
    const done: string[] = [];
    const two = withBoxes({ checked: ["1", "3"], done });
    expect(withId(two, "check").map((el) => el.props.checked)).toEqual([true, false, true]);
    expect(withId(two, "check-row").map((el) => el.props["data-checked"])).toEqual(["true", "false", "true"]);
    const submit = byTestId(two, "bar-submit");
    expect([textOf(submit), submit.props.disabled, submit.props["aria-label"]]).toEqual(["Submit 2", undefined, "Submit: 2 options chosen"]);
    // A box's change is its press: the hand is told its key, and nothing else.
    const changed = boxOf(two, "2").props.onChange as (event: { currentTarget: unknown }) => void;
    changed({ currentTarget: null });
    expect(done).toEqual(["toggle:2"]);
    press(submit);
    expect(done).toEqual(["toggle:2", "submit"]);
    // While the screen's controls wait their settle time Submit waits, and the boxes take a press.
    const settling = withBoxes({ checked: ["1"] }, many, "settling");
    expect([byTestId(settling, "bar-submit").props.disabled, byTestId(settling, "bar-submit").props["aria-busy"], withId(settling, "check").map((el) => el.props.disabled)])
      .toEqual([true, "true", [false, false, false]]);
    // On a step of a form the button is the step's Next; and where his boxes were cleared the line says so.
    const step = withBoxes({ checked: ["1", "2"], step: true, cleared: true });
    expect([textOf(byTestId(step, "bar-submit")), byTestId(step, "bar-submit").props["aria-label"], textOf(byTestId(step, "bar-cleared"))])
      .toEqual(["Next 2", "Next: 2 options chosen", "The options changed: choose again."]);
  });

  it("drawsAnOptionThatCannotBeChosenWithItsBoxOffAndItsReasonUnderIt", () => {
    const options = many.options!.map((one, at) => (at === 1 ? { ...one, enabled: false, disabled_reason: "Not offered for this branch" } : one));
    const drawn = withBoxes({ checked: ["1", "2"] }, { ...many, options });
    expect(withId(drawn, "check").map((el) => [el.props.disabled, el.props["aria-describedby"]])).toEqual([[false, undefined], [true, "option-reason-" + many.id + "-2"], [false, undefined]]);
    const reason = withId(drawn, "option-reason");
    expect(reason.map((el) => [el.props.id, textOf(el)])).toEqual([["option-reason-" + many.id + "-2", "Not offered for this branch"]]);
    // Its box is not counted, checked or not.
    expect(textOf(byTestId(drawn, "bar-submit"))).toBe("Submit 1");
  });

  it("isWordsThatNoPressAnswersOnAScreenThatKeepsNoBoxesAndInertAsARoom", () => {
    const { done, actions } = recorder();
    const plain = barOf(screenOf(many), actions);
    expect(ids(plain).filter((id) => id !== "option")).toEqual(["bar", "bar-offline-room", "bar-reason", "bar-options"]);
    expect([textOf(byTestId(plain, "bar-reason")), withId(plain, "option").map((el) => el.props.disabled), withId(plain, "check"), withId(plain, "bar-submit")])
      .toEqual(["More than one option may be chosen: open the question to choose.", [true, true, true], [], []]);
    for (const one of withId(plain, "option")) press(one);
    expect(done).toEqual([]);
    // The bar he pressed on, kept in its place: the boxes as they stood, under no name, and none takes a press.
    const room = withBoxes({ checked: ["1", "3"], room: true });
    expect(ids(room)).toEqual(["bar", "bar-offline-room"]);
    const inputs = all(room, (el) => el.tag === "input");
    expect(inputs.map((el) => [el.props.checked, el.props.disabled, el.props.onChange])).toEqual([[true, true, undefined], [false, true, undefined], [true, true, undefined]]);
    const kept = all(room, (el) => el.tag === "button" && String(el.props.class).includes("btn--primary"))[0]!;
    expect([textOf(kept), kept.props.disabled, kept.props.onClick]).toEqual(["Submit 2", true, undefined]);
  });
});

describe("what scrolls: the header, the context and the Options block (S6.2)", () => {
  it("theHeadersFirstLineIsDrawnInItsPartsAndIsTheLineToTheLetter", () => {
    const first = "POLL \u00B7 ares \u00B7 pipeline \u00B7 hera \u00B7 12m \u00B7 q-2b3b5c";
    expect(headerParts(first)).toEqual({ lead: "POLL \u00B7 ", title: "ares \u00B7 pipeline", middle: " \u00B7 hera \u00B7 ", age: "12m", tail: " \u00B7 q-2b3b5c" });
    expect(headerParts("POLL \u00B7 hera \u00B7 12m \u00B7 q-2b3b5c")).toBeNull();
    const screen = screenOf(item("c17-poll"));
    const opened: string[] = [];
    const drawn = expand(Context({ screen, timeZone: "UTC", origin: ORIGIN, onSession: () => opened.push("session") }));
    const header = byTestId(drawn, "item-header");
    expect(textOf(header)).toBe(screen.content.header.first);
    expect(textOf(header)).toBe("POLL \u00B7 ares-pipeline \u00B7 hera \u00B7 11m \u00B7 q-2b3b5c");
    // The asker's title is a control where a session asks, and a name where none does; the age is a time.
    const asker = byTestId(drawn, "item-asker");
    expect([asker.tag, asker.props.class, textOf(asker)]).toEqual(["button", "btn btn--quiet", "ares-pipeline"]);
    press(asker);
    expect(opened).toEqual(["session"]);
    const time = all([header], (el) => el.tag === "time")[0]!;
    expect([time.props.datetime, textOf(time)]).toEqual(["2026-11-07T22:08:10.000Z", "11m"]);
    const plain = byTestId(expand(Context({ screen, timeZone: "UTC", origin: ORIGIN, onSession: null })), "item-asker");
    expect([plain.tag, textOf(plain)]).toEqual(["span", "ares-pipeline"]);
    expect(textOf(byTestId(drawn, "item-status"))).toBe("Waiting at a menu for 11 min \u00B7 Claude \u00B7 my-sessions");
    expect(withId(drawn, "item-context-mark")).toEqual([]);
    const marked = expand(Context({ screen: screenOf(item("c17-poll", { risk: { level: "protected", rule: null, context_word: "push" } })), timeZone: "UTC", origin: ORIGIN, onSession: null }));
    expect(textOf(byTestId(marked, "item-context-mark"))).toBe("Context mentions push");
  });

  // J196: what hera says is not shown of a Codex patch stands under the patch in the context, and in the head too, over the answers' place, as
  // a line of the kind of the context's mark: her words, their marks unread but as Markdown reads a line. No line and no room on any other item.
  it("theHeadSaysWhatHeraSaysIsNotShownOfACodexPatchAndTheContextKeepsItUnderThePatch", () => {
    const said = "Shown: the first 400 of the patch's 401 lines. Not shown: 1.";
    const patch = "Files:\n\n- `/home/dev/made-up/project/src/store.py`\n\n```text\n*** Begin Patch\n+kept = True\n...\n```";
    const approval = (context: string) => screenOf(item("c17-poll", { context, context_format: "markdown", risk: { level: "risky", rule: "codex-approval", context_word: null } }));
    const cut = expand(Context({ screen: approval(patch + "\n\n" + said), timeZone: "UTC", origin: ORIGIN, onSession: null }));
    const line = byTestId(cut, "item-not-shown");
    expect([line.tag, line.props.class, textOf(line)]).toEqual(["p", "item-head-mark", said]);
    // In the head, which stands over the panel, and after the header's other lines; and under the patch as she wrote it.
    const head = all(cut, (el) => el.tag === "header")[0]!;
    expect(all([head], (el) => typeof el.props["data-testid"] === "string").map((el) => el.props["data-testid"])).toEqual(["item-header", "item-asker", "item-status", "item-not-shown"]);
    const context = byTestId(cut, "item-context");
    expect(all([context], (el) => ["ul", "pre", "p"].includes(el.tag)).map((el) => el.tag)).toEqual(["p", "ul", "pre", "p"]);
    expect(textOf(all([context], (el) => el.tag === "p")[1]!)).toBe(said);
    // The top part alone has it, as the screen draws the head over a pinned panel; the body alone has it under the patch only.
    expect(withId(expand(Context({ screen: approval(patch + "\n\n" + said), timeZone: "UTC", origin: ORIGIN, onSession: null, part: "top" })), "item-not-shown")).toHaveLength(1);
    expect(withId(expand(Context({ screen: approval(patch + "\n\n" + said), timeZone: "UTC", origin: ORIGIN, onSession: null, part: "body" })), "item-not-shown")).toEqual([]);
    // A patch shown whole, and the same context on an item that is no Codex approval: no line.
    expect(withId(expand(Context({ screen: approval(patch), timeZone: "UTC", origin: ORIGIN, onSession: null })), "item-not-shown")).toEqual([]);
    const other = screenOf(item("c17-poll", { context: patch + "\n\n" + said, context_format: "markdown" }));
    expect(withId(expand(Context({ screen: other, timeZone: "UTC", origin: ORIGIN, onSession: null })), "item-not-shown")).toEqual([]);
  });

  // CC-167: the head of a question that came back, its answer not delivered, says why, hera's line and what he had answered, as a line of the
  // same kind (`ItemView.notDelivered`): said while it holds, unseen with its room kept once he has answered again on a screen that stays, and
  // no line and no room on any other item.
  it("theHeadOfAQuestionThatCameBackSaysWhyAndKeepsItsRoomOnceHeHasAnsweredAgain", () => {
    const screen = screenOf(item("c17-poll"));
    const SAID = "Not delivered: answer at the terminal \u00B7 Your answer: 1";
    const head = (notDelivered: { said: string; shown: boolean } | null | undefined): El => {
      const drawn = expand(Context({ screen, timeZone: "UTC", origin: ORIGIN, onSession: null, ...(notDelivered === undefined ? {} : { notDelivered }) }));
      return all(drawn, (el) => el.tag === "header" && el.props.class === "item-head")[0]!;
    };
    for (const none of [undefined, null]) expect(withId([head(none)], "item-not-delivered")).toEqual([]);
    const said = head({ said: SAID, shown: true }), line = byTestId([said], "item-not-delivered");
    expect([textOf(line), line.props["data-said"], line.props["aria-hidden"], line.props.class]).toEqual([SAID, "true", undefined, "item-head-unsent"]);
    expect(said.children.at(-1), "the head's last line").toBe(line);
    const kept = byTestId([head({ said: SAID, shown: false })], "item-not-delivered");
    expect([textOf(kept), kept.props["data-said"], kept.props["aria-hidden"]]).toEqual([SAID, "false", "true"]);
    // The screen hands the head what its model says, in both of its layouts.
    expect(readText("src/ui/item/ItemScreen.tsx").split('<Context part="top" screen={screen} earlier={view?.earlier ?? null} notDelivered={view?.notDelivered ?? null} keptBar={kept?.bar ?? null}').length).toBe(3);
  });

  // The lead's ruling of 2026-12-05: the head of an item an answer of his to which did not go says so, as its last line, in the danger's colour
  // (`ItemView.earlier`). Where he has answered again and the item stays, the words are unseen and unsaid and the line keeps its room, so that
  // nothing under it moves; on any other item the head has no such line and no room for one.
  it("theHeadSaysThatAnEarlierAnswerWasNotSentAsItsLastLineAndKeepsItsRoomOnceHeHasAnsweredAgain", () => {
    const screen = screenOf(item("c17-poll", { risk: { level: "protected", rule: null, context_word: "push" } }));
    const head = (earlier: boolean | null | undefined): El => {
      const drawn = expand(Context({ screen, timeZone: "UTC", origin: ORIGIN, onSession: null, ...(earlier === undefined ? {} : { earlier }) }));
      return all(drawn, (el) => el.tag === "header" && el.props.class === "item-head")[0]!;
    };
    for (const none of [undefined, null]) expect(withId([head(none)], "item-not-sent")).toEqual([]);
    const said = head(true), line = byTestId([said], "item-not-sent");
    expect([textOf(line), line.props["data-said"], line.props["aria-hidden"], line.props.class]).toEqual(["Your earlier answer was not sent.", "true", undefined, "item-head-unsent"]);
    expect(said.children.at(-1), "the head's last line, after the context's mark").toBe(line);
    const kept = byTestId([head(false)], "item-not-sent");
    expect([textOf(kept), kept.props["data-said"], kept.props["aria-hidden"]]).toEqual(["Your earlier answer was not sent.", "false", "true"]);
    const sheet = rules(readText("src/styles/item.css"));
    expect(sheet.filter((rule) => rule.selector.startsWith(".item-head-unsent")).map((rule) => [rule.selector, rule.decls]))
      .toEqual([[".item-head-unsent", { color: "var(--danger)" }], ['.item-head-unsent[data-said="false"]', { visibility: "hidden" }]]);
  });

  // The owner's ruling of 2026-11-30: what scrolls on an item's own screen is
  // in one order. The question first, as the screen's heading; then what the
  // asker wrote beside it; then every option, pressable or not, each with its
  // description, and one line of why where some cannot be pressed; and a
  // terminal's raw capture last, behind a label, shut until it is pressed.
  // The owner's word of 2026-11-30: a tall panel left what scrolls a sliver under the undo strip. The panel is capped, by a height that counts the
  // strip's room whether the strip stands or not, so that the strip's coming changes nothing of the panel; past the cap it scrolls in itself.
  // John's word of 2026-11-30: an item that does not fit its pane is one page, read from its top to its end. The screen says
  // so of itself (`data-flow`, by core's rule of the heights it reads), and the sheet then lays it out: the panel stands in
  // what scrolls, after the context, as a part of the page with no ground of its own and no scroll of its own; the undo strip
  // is laid over the pane's foot, as over a list's, and what scrolls keeps the strip's room at its end, with a strip or
  // without, so that the strip's coming and going moves nothing and the page's last control can be scrolled clear of it.
  it("anItemThatDoesNotFitIsLaidOutAsOnePageOverTheFootBand", () => {
    const sheet = rules(readText("src/styles/item.css")), declsOf = (selector: string): Record<string, string> | undefined => sheet.find((rule) => rule.selector === selector && rule.media === null)?.decls;
    // J95: nothing is laid over the page's foot any more, and what scrolls keeps no room there: it ends above the foot band, the screen's last part.
    expect(sheet.filter((rule) => rule.selector.includes('data-flow="true"')).map((rule) => rule.selector)).toEqual([]);
    expect(declsOf(".item > .foot-band")).toEqual({ "order": "1" });
    // J121: the panel is the page's first part, ruled off under itself, and the pinned one likewise.
    expect(declsOf(".item-scroll > .panel")).toEqual({ "padding": "0 0 var(--s-5)", "border-top": "0", "border-bottom": "1px solid var(--line)", "background-color": "var(--ground)" });
    expect(declsOf(".item > .panel")).toEqual({ "border-top": "0", "border-bottom": "1px solid var(--line)", "padding-top": "var(--s-3)", "padding-bottom": "var(--s-5)" });
    // J124: the question and the header's lines stand over the panel in a part of their own, the question first with no margin of its own; the
    // panel follows with no rule between, as far under the header as the header's lines are under the question, in what scrolls too.
    expect([declsOf(".item-top"), declsOf(".item-scroll > .item-top"), declsOf(".item-top > *"), declsOf(".item-top > * + *"), declsOf(".item-top > .item-ask"), declsOf(".item-scroll > .item-top + .panel")])
      .toEqual([{ "flex": "none", "padding": "var(--s-5) var(--s-6) 0" }, { "padding": "0" }, { "max-width": "var(--measure)" }, { "margin-top": "var(--s-3)" }, { "margin-block": "0" },
        { "margin-top": "var(--s-3)" }]);
    // While the context is behind the panel that part says its row in the pane's grid, the second, which an item's page keeps no freshness
    // line's room in (J116): the question and the header's lines stand over the answers in a short window too.
    expect(declsOf('.item[data-context-behind="true"] > .item-top')).toEqual({ "grid-row": "2" });
    for (const scrolls of ["overflow", "overflow-y", "max-height", "height"]) expect(declsOf(".item-scroll > .panel")?.[scrolls], scrolls).toBeUndefined();
    // The pinned panel is never taller than the pane under the bar and the freshness line's room and over the foot band: a ceiling
    // for the drawing before the heights are read, which an item that fits never meets. The band's room in that sum is the band's
    // own height (base.css, .foot-band).
    expect(declsOf('.item:not([data-context-behind="true"]) > .panel')).toEqual({
      "max-height": "calc(100% - var(--bar-min) - var(--control-min) - var(--band-h))", "overflow-y": "auto", "overscroll-behavior": "contain" });
    expect(decl(readText("src/styles/base.css"), ".foot-band", "height")).toBe("var(--band-h)");
  });

  it("theScreenIsTheQuestionItsContextItsOptionsAndATerminalsCaptureShutUnderThem", () => {
    const base = item("c17-poll").options![0]!;
    const served = "Answer at the terminal: ares-pipeline on hera";
    const off = (key: string, label: string, description: string | null) => ({ ...base, key, label, description, recommended: false, enabled: false, disabled_reason: served });
    const order = (drawn: Node[]): string[] => all(drawn, (el) => ["panel-question", "item-context", "item-options", "item-options-reason", "item-capture", "item-capture-toggle"]
      .includes(String(el.props["data-testid"]))).map((el) => String(el.props["data-testid"]));
    const captured = item("c17-poll", { ask: "Finish the checkpoint?", context: "Finish the checkpoint?\n1. Yes, finish the checkpoint\n2. Keep paused", context_format: "pane",
      options: [off("1", "Yes, finish the checkpoint", "Writes it,\nthen stops."), off("2", "Keep paused", null)], marks: { ...item("c17-poll").marks, needs_pane: "Needs the pane for now" } });
    const drawn = expand(Context({ screen: screenOf(captured), timeZone: "UTC", origin: ORIGIN, onSession: null }));
    expect(order(drawn)).toEqual(["panel-question", "item-options", "item-options-reason", "item-capture", "item-capture-toggle"]);
    // The question is the heading, said once, and takes the focus a script gives it.
    const ask = byTestId(drawn, "panel-question");
    expect([ask.tag, ask.props.class, ask.props.tabindex, textOf(ask), withId(drawn, "panel-question").length]).toEqual(["h1", "panel-question item-ask", -1, "Finish the checkpoint?", 1]);
    // The options are listed, both, with their descriptions whole; none is a button; and one line says why, in hera's words.
    const block = byTestId(drawn, "item-options");
    expect(all([block], (el) => el.tag === "li").map((li) => [li.props["data-key"], li.props["data-enabled"], textOf(li)])).toEqual([
      ["1", "false", "1Yes, finish the checkpointWrites it,\nthen stops."], ["2", "false", "2Keep paused"]]);
    expect([all([block], (el) => el.tag === "button"), withId([block], "item-options-reason").map(textOf)]).toEqual([[], [served]]);
    // The capture is shut: its label is a button of the look's that says so, and its text is not drawn.
    const capture = byTestId(drawn, "item-capture"), label = byTestId(drawn, "item-capture-toggle");
    expect([capture.tag, label.tag, label.props.class, label.props["aria-expanded"], textOf(label), capture.children.length]).toEqual(["section", "button", "btn btn--row", "false", "Terminal capture", 1]);
    // Its press is handed to the screen, which keeps whose capture is open; open, the terminal's text stands under the label, as pane text, in place.
    const presses: string[] = [];
    const opened = expand(Context({ screen: screenOf(captured), timeZone: "UTC", origin: ORIGIN, onSession: null, captureOpen: true, onCapture: () => presses.push("capture") }));
    (byTestId(opened, "item-capture-toggle").props.onClick as (event: unknown) => void)({});
    expect([presses, byTestId(opened, "item-capture-toggle").props["aria-expanded"], order(opened)]).toEqual([["capture"], "true",
      ["panel-question", "item-options", "item-options-reason", "item-capture", "item-capture-toggle", "item-context"]]);
    const text = byTestId([byTestId(opened, "item-capture")], "item-context");
    expect([text.props["data-format"], (text.children as El[]).map((el) => [el.tag, el.props.class]), textOf(text)]).toEqual(["pane", [["pre", "mono"]], captured.context]);
    expect(all(drawn, (el) => el.tag === "details" || el.tag === "summary")).toEqual([]);
    // Open, its long lines wrap inside the box and are not cut at its edge: a phone shows no bar for a sideways scroll.
    expect(rules(readText("src/styles/item.css")).find((rule) => rule.selector === ".item-capture .item-context pre")?.decls).toEqual({ "white-space": "pre-wrap", "overflow-wrap": "anywhere" });
    // A context in another format stands between the question and the options, open as it was, and there is no capture.
    for (const format of ["markdown", "gateway"]) {
      const written = expand(Context({ screen: screenOf({ ...captured, context: "Compare **both**.", context_format: format }), timeZone: "UTC", origin: ORIGIN, onSession: null }));
      expect(order(written), format).toEqual(["panel-question", "item-context", "item-options", "item-options-reason"]);
    }
    // Mixed: every option is in the list, the enabled marked so, and the line is the disabled one's reason; all enabled, no line.
    const mixed = expand(Context({ screen: screenOf({ ...captured, options: [{ ...base, key: "1", label: "Go", enabled: true, disabled_reason: null }, off("2", "Keep paused", null)] }),
      timeZone: "UTC", origin: ORIGIN, onSession: null }));
    expect(all([byTestId(mixed, "item-options")], (el) => el.tag === "li").map((li) => [li.props["data-key"], li.props["data-enabled"]])).toEqual([["1", "true"], ["2", "false"]]);
    expect(withId(mixed, "item-options-reason").map(textOf)).toEqual([served]);
    expect(withId(expand(Context({ screen: screenOf(item("c17-poll")), timeZone: "UTC", origin: ORIGIN, onSession: null })), "item-options-reason")).toEqual([]);
    // The item's own panel, under that heading, says the question no second time; a panel anywhere else says it.
    const panel = (headed: boolean): Node[] => expand(Panel({ screen: screenOf(captured), armedKey: null, contextOffered: false, contextFront: false, busy: false, collapsed: null,
      actions: recorder().actions, headed }));
    expect([withId(panel(true), "panel-question").length, withId(panel(false), "panel-question").map(textOf)]).toEqual([0, ["Finish the checkpoint?"]]);
    // A risky or protected item's own panel says the question once more, in short, directly above the buttons that answer or confirm it,
    // where the item is one page, so that what is approved is on screen at the press wherever the heading has scrolled to. A pinned panel
    // does not: since J124 the heading stands right over it, pinned as it is, and the question was said twice within a few lines. An
    // ordinary item's panel does not either, and a panel with no heading over it keeps its own question and adds none.
    const own = (of: Item, headed: boolean, flows: boolean = false): El => (expand(Panel({ screen: screenOf(of), armedKey: null, contextOffered: false, contextFront: false, busy: false,
      collapsed: null, actions: recorder().actions, headed, flows })) as [El])[0];
    const risky = item("d3-permission", { marks: { ...item("d3-permission").marks, needs_pane: null } }), guarded = item("c17-poll", { risk: { level: "protected", rule: null, context_word: null } });
    for (const one of [risky, guarded]) {
      const drawnPanel = own(one, true, true), parts = (drawnPanel.children as El[]).map((el) => el.props["data-testid"]);
      expect(screenOf(one).bar.type === "options" && (screenOf(one).bar as { armed: boolean }).armed, one.id).toBe(true);
      expect([withId([drawnPanel], "panel-question").length, withId([drawnPanel], "panel-asked").map((el) => [el.tag, el.props.class, textOf(el)]), parts.indexOf("panel-asked"), parts.at(-1)], one.id)
        .toEqual([0, [["p", "panel-asked", one.ask]], parts.length - 2, "bar"]);
      // Pinned under its heading, the same item's panel says the question at no place of its own.
      expect([withId([own(one, true)], "panel-question"), withId([own(one, true)], "panel-asked")], one.id).toEqual([[], []]);
      expect([withId([own(one, false)], "panel-question").map(textOf), withId([own(one, false)], "panel-asked"), withId([own(one, false, true)], "panel-asked")], one.id).toEqual([[one.ask], [], []]);
    }
    for (const flows of [false, true])
      expect([withId([own(item("c17-poll"), true, flows)], "panel-asked"), withId([own(item("c17-poll"), true, flows)], "panel-question")], String(flows)).toEqual([[], []]);
    // The item's screen says which of the two its panel is, by the one fact that makes it a page.
    expect(readText("src/ui/item/ItemScreen.tsx")).toContain("headed flows={paged} kept={kept}");
    expect(rules(readText("src/styles/item.css")).find((rule) => rule.selector === ".panel-asked")?.decls).toEqual({ "font-weight": "600", "color": "var(--text-strong)",
      "white-space": "nowrap", "overflow": "hidden", "text-overflow": "ellipsis" });
    // Its bar offers the terminal view under that name, where the item has a session to show.
    expect(all(panel(true), (el) => el.props["data-testid"] === "bar-pane").map(textOf)).toEqual(["Terminal view"]);
  });

  // C8.16's previews and C8.18's form, as hera serves them in the context: each option's preview is a fenced block under
  // its number and label, and a call of several questions lists them with what was chosen. A preview keeps its lines,
  // being a drawing in characters, and scrolls sideways in itself, so that the page is never wider than the screen; the
  // context is what scrolls above the panel, which is capped (item.css), so no length of it takes the options out of reach.
  it("anOptionsPreviewIsABlockThatScrollsInItselfAndAFormsAnswersAreAList", () => {
    const wide = "| id | title                                                              | owner |";
    const previews = "Layout\n\nPreviews\n\n**1. Dense table**\n\n````text\n" + wide + "\n```inner```\n````\n\n**2. Cards**\n\n```text\n+------+\n| card |\n+------+\n```";
    const drawn = expand(Context({ screen: screenOf(item("c17-poll", { context: previews, context_format: "markdown" })), timeZone: "UTC", origin: ORIGIN, onSession: null }));
    const context = byTestId(drawn, "item-context");
    expect((context.children as El[]).map((el) => [el.tag, textOf(el)])).toEqual([["p", "Layout"], ["p", "Previews"], ["p", "1. Dense table"], ["pre", wide + "\n```inner```"],
      ["p", "2. Cards"], ["pre", "+------+\n| card |\n+------+"]]);
    expect(all([context], (el) => el.tag === "strong").map(textOf)).toEqual(["1. Dense table", "2. Cards"]);
    const sheet = rules(readText("src/styles/item.css")), declsOf = (selector: string): Record<string, string> | undefined => sheet.find((rule) => rule.selector === selector)?.decls;
    expect(declsOf(".item-context pre")).toMatchObject({ "white-space": "pre", "overflow-x": "auto", "overscroll-behavior-x": "contain" });
    // Sideways alone is kept to the block: a scroll up or down over it is the screen's (J196; until 2026-12-08 the block kept both, and a wheel
    // over a block wider than its box moved nothing). So for a table of the context.
    for (const selector of [".item-context pre", ".item-context table"])
      expect(Object.keys(declsOf(selector) ?? {}).filter((property) => property.startsWith("overscroll") || property.startsWith("overflow")), selector).toEqual(["overflow-x", "overscroll-behavior-x"]);
    expect(declsOf(".item-context")).toMatchObject({ "overflow-wrap": "anywhere" });
    expect(context.props["data-commands"], "an ordinary context's blocks keep their lines").toBeUndefined();
    // But the blocks of a hold's context, the item whose risk stands on pi-warden's own rule, are the commands that he reads to approve them: they
    // wrap inside their box, as the command's own block does. The dialog's item, whose command is in the command's block, is not so marked.
    const held = (rule: string): El => byTestId(expand(Context({ screen: screenOf(item("c17-poll", { context: "**1. bash**\n\n```\ngit clean -fdx\n```", context_format: "markdown",
      risk: { level: "protected", rule, context_word: null } })), timeZone: "UTC", origin: ORIGIN, onSession: null })), "item-context");
    expect([held("warden-hold").props["data-commands"], held("warden-confirm").props["data-commands"], held("vocab:git push").props["data-commands"]]).toEqual(["true", undefined, undefined]);
    expect(declsOf(".item-context[data-commands] pre")).toEqual({ "white-space": "pre-wrap", "overflow-wrap": "anywhere" });
    // The review of a form: every question with its answer, plainly, as a list.
    const answers = "**All 2 questions**\n\n1. Which lanes should the evaluation cover? **All lanes**\n2. Which records should the evaluation keep? **Failures only**";
    const review = expand(Context({ screen: screenOf(item("c17-poll", { ask: "Submit these answers?", context: answers, context_format: "markdown",
      form: { step: 3, steps: 3, review: true, questions: null } })), timeZone: "UTC", origin: ORIGIN, onSession: null }));
    const listed = byTestId(review, "item-context");
    expect([textOf(byTestId(review, "panel-question")), (listed.children as El[]).map((el) => el.tag), all([listed], (el) => el.tag === "li").map(textOf),
      all([listed], (el) => el.tag === "strong").map(textOf)]).toEqual(["Submit these answers?", ["p", "ul"],
      ["1. Which lanes should the evaluation cover? All lanes", "2. Which records should the evaluation keep? Failures only"], ["All 2 questions", "All lanes", "Failures only"]]);
    // A list whose every item brings its own number says so, and is drawn without the bullets that would stand before the numbers;
    // a list of bullets, and one that mixes the two, keep theirs.
    const numbered = (text: string): unknown => all(expand(Context({ screen: screenOf(item("c17-poll", { context: text, context_format: "markdown" })), timeZone: "UTC", origin: ORIGIN,
      onSession: null })), (el) => el.tag === "ul").map((el) => el.props["data-numbered"]);
    expect([numbered(answers), numbered("- one\n- two"), numbered("- one\n2. two"), numbered("1. one\n\ntext\n\n- two")])
      .toEqual([["true"], [undefined], [undefined], ["true", undefined]]);
    expect(declsOf('.item-context ul[data-numbered="true"]')).toEqual({ "padding-inline-start": "0", "list-style": "none" });
  });

  it("theContextIsMarkdownOrPaneTextAndTheOptionsBlockHasEachWholeDescription", () => {
    const poll = item("c17-poll", { context: "Compare **both** files.\n\n- one\n- two" });
    const drawn = expand(Context({ screen: screenOf(poll), timeZone: "UTC", origin: ORIGIN, onSession: null }));
    const context = byTestId(drawn, "item-context");
    expect([context.props["data-format"], (context.children as El[]).map((el) => el.tag), textOf(context)]).toEqual(["markdown", ["p", "ul"], "Compare both files.onetwo"]);
    // Pane text is one `pre`, in the monospaced face, with its markup as characters.
    const pane = byTestId(expand(Context({ screen: screenOf(item("permission-r8", { context: "$ make\n<b>*x*</b>" })), timeZone: "UTC", origin: ORIGIN, onSession: null, captureOpen: true })), "item-context");
    expect([pane.props["data-format"], (pane.children as El[]).map((el) => [el.tag, el.props.class]), textOf(pane)]).toEqual(["pane", [["pre", "mono"]], "$ make\n<b>*x*</b>"]);
    // No context, no element for one.
    expect(withId(expand(Context({ screen: screenOf(item("c17-poll", { context: null })), timeZone: "UTC", origin: ORIGIN, onSession: null })), "item-context")).toEqual([]);
    // Every option, in the producer's order, its description whole, the recommended one marked: where the panel has no button for them, as on an
    // item that must be answered at the terminal.
    const whole = item("c17-poll", { marks: { ...item("c17-poll").marks, needs_pane: "Answer at the terminal" } });
    const options = whole.options!.map((option, at) => (at === 1 ? { ...option, description: "One migration\nA longer lock" } : option));
    expect(screenOf({ ...whole, options }).bar.type).toBe("needsPane");
    const block = byTestId(expand(Context({ screen: screenOf({ ...whole, options }), timeZone: "UTC", origin: ORIGIN, onSession: null })), "item-options");
    // An item the inbox can answer has its options as the panel's buttons, each with its description's first line, and they are listed no second
    // time above (the owner's word of 2026-11-30); so with a steward's waiting buttons.
    const live = screenOf({ ...item("c17-poll"), options });
    expect([live.bar.type, withId(expand(Context({ screen: live, timeZone: "UTC", origin: ORIGIN, onSession: null })), "item-options"),
      withId(barOf(live, recorder().actions), "option").map((el) => textOf(el))]).toEqual(["options", [],
      ["1File (2) onlyRewrites the index; leaves (1) for later\u2605", "2Both files \u2014 one migrationOne migration", "3Neither: leave caf\u00E9 as isStop and report back"]]);
    const waiting = screenOf(item("c17-steward"));
    expect([waiting.bar.type, withId(expand(Context({ screen: waiting, timeZone: "UTC", origin: ORIGIN, onSession: null })), "item-options")]).toEqual(["stewardNotReady", []]);
    expect(textOf(all([block], (el) => el.tag === "h2")[0]!)).toBe("Options");
    expect(all([block], (el) => el.tag === "li").map((el) => [el.props["data-key"], textOf(el)])).toEqual([
      ["1", "1File (2) only\u2605Rewrites the index; leaves (1) for later"], ["2", "2Both files \u2014 one migrationOne migration\nA longer lock"],
      ["3", "3Neither: leave caf\u00E9 as isStop and report back"]]);
    expect(withId(expand(Context({ screen: screenOf(item("notice-stall")), timeZone: "UTC", origin: ORIGIN, onSession: null })), "item-options")).toEqual([]);
  });
});

describe("the item's bar and its menu (S6.9, S6.10)", () => {
  const nothing = (): void => undefined;
  const bar = (over: Partial<Parameters<typeof ItemBar>[0]> = {}): Node[] => expand(ItemBar({ position: "3 of 44", onBack: nothing, onPane: nothing, onPrevious: nothing,
    onNext: nothing, menu: itemMenu(item("c17-poll")), menuOpen: false, onMenu: nothing, busy: false, onAct: nothing, ...over }));

  it("theBarIsBackThePlaceAndFourNamedIconButtons", () => {
    const [header] = bar() as [El];
    expect([header.tag, header.props.class]).toEqual(["header", "bar"]);
    expect(textOf(byTestId([header], "item-position"))).toBe("3 of 44");
    const buttons = all([header], (el) => el.tag === "button").map((el) => [el.props["data-testid"], el.props["aria-label"], el.props.class, (el.children[0] as El).props["data-icon"]]);
    expect(buttons).toEqual([["item-back", "Inbox", "btn btn--icon btn--quiet", "back"], ["item-pane", "Terminal view", "btn btn--icon btn--quiet", "pane"],
      ["item-prev", "Previous item", "btn btn--icon btn--quiet", "up"], ["item-next", "Next item", "btn btn--icon btn--quiet", "down"],
      ["item-menu", "More", "btn btn--icon btn--quiet", "more"]]);
    expect(byTestId([header], "item-menu").props["aria-expanded"]).toBe("false");
    // No pane for an item no session asks; nothing to skip once the pass has ended; and with no item no menu, and so no More, which would open nothing.
    const ended = bar({ onPane: null, onNext: null, menu: [], position: null });
    expect([withId(ended, "item-pane"), withId(ended, "item-menu")]).toEqual([[], []]);
    expect([byTestId(ended, "item-next").props.disabled, textOf(byTestId(ended, "item-position"))]).toEqual([true, ""]);
    // More is never drawn disabled: it is there with a menu, and not there without.
    expect(byTestId([header], "item-menu").props.disabled).toBeUndefined();
  });

  it("theMenuIsWhatItsItemOffersAndItsDropSaysItDestroys", () => {
    // An entry is what can be pressed: the menu holds no other (J123, J141), so an entry carries no word of whether it can be.
    const entries = (of: Item): [string, string][] => itemMenu(of).map((entry) => [entry.act, entry.name]);
    expect(Object.keys(itemMenu(item("c17-poll"))[0]!).sort()).toEqual(["act", "danger", "name"]);
    // Chat with the session is offered on every item that is no chat and that a session asks (the chat plan's row X4; S7.8), whatever its own Chat does: this
    // poll's needs the pane, and a notice has none.
    const CHAT_WITH = ["chat", "Chat with the session"];
    expect([item("c17-poll").escapes.chat?.enabled, item("notice-stall").escapes.chat]).toEqual([false, null]);
    expect(entries(item("c17-poll"))).toEqual([["read", "Mark read"], ["noise", "Not a question"], ["copy", "Copy id"], CHAT_WITH]);
    expect(entries(item("notice-stall"))).toEqual([["read", "Mark read"], ["copy", "Copy id"], CHAT_WITH]);
    // On a question its session stands in too (the lead's ruling of 2026-12-08, once CC-170 was live): hera marks the session's chat while the
    // question is open, the chat then takes no text and says why, and he reaches it from here to read it. For some hours before that mark came
    // the entry was left out of such an item's menu (215a2e9a).
    const TYPED = "A typed answer: answer at the terminal", poll = item("c17-poll");
    const inItsCall: Item = { ...poll, options: [], escapes: { ...poll.escapes, reply: { enabled: true, via: "native-text", reason: null }, chat: { enabled: false, via: null, reason: TYPED } } };
    expect(entries(inItsCall)).toEqual([["read", "Mark read"], ["noise", "Not a question"], ["copy", "Copy id"], CHAT_WITH]);
    // An item no session asks, as the gateway's own notice, has no session to chat with.
    const unasked = item("notice-stall");
    expect(entries({ ...unasked, asker: { ...unasked.asker, session_id: null } })).toEqual([["read", "Mark read"], ["copy", "Copy id"]]);
    // A chat has neither mark: hera refuses every read of one, Not a question's among them (422 `use_done`), as the row's menu has it (the residual round's C2).
    // And it is its session's chat already: its menu is Copy id alone, as a page's that is a chat by its kind keeps its marks and has the Chat.
    const chat = item("chat-discussion");
    expect([chat.id.startsWith("chat:"), chat.kind, chat.stream !== null, chat.asker.session_id !== null]).toEqual([true, "chat", true, true]);
    expect(entries(chat)).toEqual([["copy", "Copy id"]]);
    expect(entries({ ...chat, id: "page:fedcba9876543210fedcba9876543210" }).map(([act]) => act)).toEqual(["read", "noise", "copy", "chat"]);
    // An item that has left the Inbox, as one opened from a row of Read (an answered one, one hera approved by herself): nothing can be marked or dropped
    // there, since hera takes those only of an item in the stream, so the menu holds none of them: Copy id and the session's chat alone, and for an item no
    // session asks Copy id alone. Until 2026-12-04 Mark read and Not a question stood there, not to be pressed, over a line that said why.
    expect(entries(item("c17-poll", { stream: null }))).toEqual([["copy", "Copy id"], CHAT_WITH]);
    expect(entries(item("notice-stall", { stream: null }))).toEqual([["copy", "Copy id"], CHAT_WITH]);
    expect(entries({ ...unasked, stream: null, asker: { ...unasked.asker, session_id: null } })).toEqual([["copy", "Copy id"]]);
    expect(entries({ ...chat, stream: null })).toEqual([["copy", "Copy id"]]);
    // A steward's question has Drop where the gateway enables it, while it is in the stream.
    const steward = item("steward-ready");
    expect([steward.escapes.chat?.via, steward.escapes.drop?.enabled]).toEqual(["conductor", true]);
    expect(entries(steward)).toEqual([["read", "Mark read"], ["noise", "Not a question"], ["copy", "Copy id"], ["chat", "Chat with the session"], ["drop", "Drop"]]);
    expect(entries({ ...steward, escapes: { ...steward.escapes, drop: { enabled: false, via: null, reason: "Not now" } } }).map(([act]) => act)).toEqual(["read", "noise", "copy", "chat"]);
    expect(entries({ ...steward, stream: null }).map(([act]) => act)).toEqual(["copy", "chat"]);
    // So every item's menu holds something, Copy id at the least, and none of its entries is drawn disabled or over a line of why.
    for (const of of [item("c17-poll"), item("c17-poll", { stream: null }), item("notice-stall", { stream: null }), steward, { ...steward, stream: null }, chat]) {
      const drawn = bar({ menu: itemMenu(of), menuOpen: true });
      const items = all(drawn, (el) => el.props.role === "menuitem");
      expect([items.length > 0, items.every((el) => el.props.disabled === undefined && el.props["aria-describedby"] === undefined)], of.id).toEqual([true, true]);
      expect(all(drawn, (el) => el.props["data-testid"] === "menu-reason" || el.props.class === "option-reason"), of.id).toEqual([]);
    }

    const acted: string[] = [];
    const open = bar({ menu: itemMenu(steward), menuOpen: true, busy: true, onAct: (act) => acted.push(act) });
    const menu = all(open, (el) => el.props.class === "menu")[0]!;
    // A menu, to a reader of the page: its entries a menu's items, which no Tab reaches, and More the control that opens a menu (the polish wave's audit 2, row 9).
    expect([menu.props.role, menu.props["aria-label"], byTestId(open, "item-menu").props["aria-expanded"], byTestId(open, "item-menu").props["aria-haspopup"]]).toEqual(["menu", "More", "true", "menu"]);
    expect((menu.children as El[]).map((el) => [el.props.role, el.props.tabindex])).toEqual([["menuitem", -1], ["menuitem", -1], ["menuitem", -1], ["menuitem", -1], ["menuitem", -1]]);
    expect((menu.children as El[]).map((el) => [el.props["data-testid"], el.props.class, el.props["data-tone"], el.props["aria-busy"], textOf(el)])).toEqual([
      ["menu-read", "btn btn--row", undefined, "true", "Mark read"], ["menu-noise", "btn btn--row", undefined, "true", "Not a question"],
      ["menu-copy", "btn btn--row", undefined, undefined, "Copy id"], ["menu-chat", "btn btn--row", undefined, "true", "Chat with the session"],
      ["menu-drop", "btn btn--row", "danger", "true", "Drop"]]);
    press(byTestId(open, "menu-copy"));
    expect(acted).toEqual(["copy"]);
    expect(all(bar(), (el) => el.props.class === "menu")).toEqual([]);
  });

  // The menu takes the focus, as it opens, on Copy id, its first entry that
  // starts no write (the screens' review, U3): never on Mark read, its first,
  // which a key meant for something else would then press.
  it("theMenuTakesTheFocusOnCopyIdWhichStartsNoWrite", () => {
    const steward = item("steward-ready");
    for (const of of [item("c17-poll"), item("notice-stall"), item("c17-poll", { stream: null }), steward]) expect(menuFocus(itemMenu(of)), of.id).toBe("copy");
    expect(menuFocus([])).toBeNull();
    expect(menuFocus(itemMenu(steward).filter((entry) => entry.act !== "copy"))).toBeNull();
    for (const busy of [false, true]) {
      const open = bar({ menu: itemMenu(steward), menuOpen: true, busy });
      const menu = all(open, (el) => el.props.class === "menu")[0]!;
      expect((menu.children as El[]).map((el) => [el.props["data-testid"], el.props["data-focus"], el.props.disabled]), String(busy)).toEqual([
        ["menu-read", undefined, busy ? true : undefined], ["menu-noise", undefined, busy ? true : undefined], ["menu-copy", "true", undefined],
        ["menu-chat", undefined, busy ? true : undefined], ["menu-drop", undefined, busy ? true : undefined]]);
    }
    expect(readText("src/ui/item/ItemScreen.tsx")).toContain("root.current?.querySelector<HTMLElement>('.menu [data-focus=\"true\"]')?.focus();");
  });
});

describe("the pinned panel and each answer bar (S6.2, S6.4, S6.7, S6.8)", () => {
  it("thePanelHoldsItsPartsInTheOneOrder", () => {
    const dialog = item("permission-r8", { command: { text: "rm -rf build &&\n  make", warning: "Deletes build/", clipped: true } });
    const { actions } = recorder();
    const [panel] = expand(Panel({ screen: screenOf(dialog), armedKey: null, contextOffered: false, contextFront: false, busy: false, collapsed: null, actions })) as [El];
    expect([panel.tag, panel.props.class, panel.props["data-testid"]]).toEqual(["section", "panel", "panel"]);
    expect((panel.children as El[]).map((el) => [el.tag, el.props.class, el.props["data-testid"]])).toEqual([["p", "panel-question", "panel-question"],
      ["pre", "panel-command", "panel-command"], ["p", "option-reason", "panel-clipped"], ["p", "quote", "panel-warning"], ["p", "panel-default", "panel-default"],
      ["div", "panel-proposal", "panel-proposal"], ["div", "item-bar", "bar"]]);
    // The question can take the focus, which goes to it once the pass has moved on, and stands in no Tab order.
    expect(byTestId([panel], "panel-question").props.tabindex).toBe(-1);
    expect([textOf(byTestId([panel], "panel-question")), textOf(byTestId([panel], "panel-command")), textOf(byTestId([panel], "panel-clipped")),
      textOf(byTestId([panel], "panel-warning")), textOf(byTestId([panel], "panel-default"))]).toEqual(["Do you want to proceed?", "rm -rf build &&\n  make", "command clipped",
      "Deletes build/", "No deadline. The session waits."]);
    // The proposal's slot holds nothing; a line with a deadline is in the attention's colour, beside its words.
    expect([byTestId([panel], "panel-proposal").children, byTestId([panel], "panel-default").props["data-tone"]]).toEqual([[], undefined]);
    const due = expand(Panel({ screen: screenOf(item("c17-poll", { deadline: "2026-11-07T23:00:00.000Z", form: { step: 2, steps: 3, review: false, questions: null } })),
      armedKey: null, contextOffered: false, contextFront: false, busy: false, collapsed: null, actions }));
    expect([byTestId(due, "panel-default").props["data-tone"], textOf(byTestId(due, "panel-default")), textOf(byTestId(due, "panel-step"))]).toEqual(
      ["attention", "Deadline 23:00 \u00B7 in 39 min", "Question 2 of 2"]);
    expect(ids(due).indexOf("panel-step")).toBeLessThan(ids(due).indexOf("panel-proposal"));
  });

  // The chat plan's Task 17 (row X5): a chat pins this panel over its
  // composer and collapses it while John writes. What a collapsed panel keeps
  // is core's (collapsedPanel): its question, which says that it is cut to
  // one line unless it is kept whole; the command whole, with its clipped
  // word and its warning; and the bar. No default line, no step and no slot
  // for a proposal are drawn.
  it("aCollapsedPanelKeepsItsQuestionTheCommandAndTheBarAndNothingElse", () => {
    const { actions } = recorder();
    const drawPanel = (screen: ShownScreen, collapsed: { command: Item["command"]; wholeQuestion: boolean } | null): El =>
      (expand(Panel({ screen, armedKey: null, contextOffered: false, contextFront: false, busy: false, collapsed, actions })) as [El])[0];
    const parts = (panel: El): unknown[] => (panel.children as El[]).map((el) => el.props["data-testid"]);
    // A routine poll with a deadline and a step: whole, the panel has them; collapsed, its question's one line and the bar.
    const poll = screenOf(item("c17-poll", { deadline: "2026-11-07T23:00:00.000Z", form: { step: 2, steps: 3, review: false, questions: null } }));
    expect(parts(drawPanel(poll, null))).toEqual(["panel-question", "panel-default", "panel-step", "panel-proposal", "bar"]);
    expect(byTestId([drawPanel(poll, null)], "panel-question").props["data-cut"]).toBeUndefined();
    const collapsed = drawPanel(poll, { command: null, wholeQuestion: false });
    expect([collapsed.props.class, collapsed.props["data-testid"], parts(collapsed)]).toEqual(["panel", "panel", ["panel-question", "bar"]]);
    const question = byTestId([collapsed], "panel-question");
    expect([question.props.class, question.props["data-cut"], textOf(question)]).toEqual(["panel-question", "true", "Write the migration for file (2) only, or both?"]);
    // The bar is whole: every option, each a button that answers.
    expect(withId([collapsed], "option").map((el) => el.props["data-key"])).toEqual(["1", "2", "3"]);
    // A permission dialog: the command stays whole, with its clipped word and its warning, and its question is kept whole, as core says.
    const command = { text: "rm -rf build &&\n  make", warning: "Deletes build/", clipped: true };
    const dialog = screenOf(item("permission-r8", { command }));
    const kept = drawPanel(dialog, { command, wholeQuestion: true });
    expect(parts(kept)).toEqual(["panel-question", "panel-command", "panel-clipped", "panel-warning", "bar"]);
    expect([byTestId([kept], "panel-question").props["data-cut"], textOf(byTestId([kept], "panel-command")), textOf(byTestId([kept], "panel-clipped")),
      textOf(byTestId([kept], "panel-warning"))]).toEqual([undefined, "rm -rf build &&\n  make", "command clipped", "Deletes build/"]);
    // The command drawn is the one core keeps: a record that keeps none draws none.
    expect(parts(drawPanel(dialog, { command: null, wholeQuestion: true }))).toEqual(["panel-question", "bar"]);
    // The chat's sheet cuts the question that says so to one line, and no other; and gives a pinned panel no second bottom inset.
    const sheet = rules(readText("src/styles/chat.css"));
    expect(sheet.find((rule) => rule.selector === '.pinned .panel-question[data-cut="true"]')?.decls).toEqual({ "white-space": "nowrap", "overflow": "hidden", "text-overflow": "ellipsis" });
    expect(sheet.filter((rule) => rule.selector.includes(".panel-question")).map((rule) => rule.selector)).toEqual(['.pinned .panel-question[data-cut="true"]']);
    expect(sheet.find((rule) => rule.selector === ".pinned > .panel")?.decls).toEqual({ "padding-block-end": "var(--s-5)" });
  });

  // C8.18: the review of a call of several questions. Its one option submits what the steps chose, and is drawn as the
  // step's one clear act, filled, without the recommended one's mark or its word; the panel says `Review` over it.
  it("aReviewsOneOptionIsFilledAsTheStepsOneAct", () => {
    const { done, actions } = recorder();
    const submit = { key: "1", label: "Submit answers", description: null, recommended: false, enabled: true, disabled_reason: null };
    const review = screenOf(item("c17-poll", { ask: "Submit these answers?", form: { step: 3, steps: 3, review: true, questions: null }, options: [submit] }));
    const options = withId(barOf(review, actions), "option");
    expect(options.map((el) => [el.props.class, el.props["data-key"], el.props["data-recommended"], el.props["aria-label"], textOf(el)]))
      .toEqual([["btn btn--primary", "1", "false", "Answer 1: Submit answers", "1Submit answers"]]);
    press(options[0]!);
    expect(done).toEqual(["answer:1"]);
    const panel = expand(Panel({ screen: review, armedKey: null, contextOffered: false, contextFront: false, busy: false, collapsed: null, actions, headed: true }));
    expect([textOf(byTestId(panel, "panel-step")), ids(panel).indexOf("panel-step") < ids(panel).indexOf("option")]).toEqual(["Review", true]);
    // A question's step fills nothing that is not recommended.
    const question = screenOf(item("c17-poll", { form: { step: 1, steps: 3, review: false, questions: null }, options: [submit, { ...submit, key: "2", label: "Another" }] }));
    expect(withId(barOf(question, actions), "option").map((el) => el.props.class)).toEqual(["btn", "btn"]);
  });

  it("aRoutineBarsOptionsAreButtonsWithTheirWholeLabelsAndTheRecommendedOneFilledAndMarked", () => {
    const { done, actions } = recorder();
    const screen = screenOf(item("c17-poll"));
    const drawn = barOf(screen, actions);
    const box = byTestId(drawn, "bar-options");
    expect([box.tag, box.props.class, box.props["data-style"]]).toEqual(["div", "panel-options", "stacked"]);
    const options = withId(drawn, "option");
    expect(options.map((el) => [el.tag, el.props.class, el.props["data-key"], el.props["data-recommended"], el.props["data-armed"], el.props.disabled, el.props["aria-label"]])).toEqual([
      ["button", "btn btn--primary", "1", "true", undefined, undefined, "Answer 1: File (2) only, recommended"],
      ["button", "btn", "2", "false", undefined, undefined, "Answer 2: Both files \u2014 one migration"],
      ["button", "btn", "3", "false", undefined, undefined, "Answer 3: Neither: leave caf\u00E9 as is"]]);
    expect(options.map((el) => textOf(el))).toEqual(["1File (2) onlyRewrites the index; leaves (1) for later\u2605", "2Both files \u2014 one migrationOne migration, a longer lock",
      "3Neither: leave caf\u00E9 as isStop and report back"]);
    press(options[1]!);
    expect(done).toEqual(["answer:2"]);
    // Nothing is armed: no confirming control, and the announcement holds no word. Two options stand side by side.
    expect([withId(drawn, "bar-confirm"), textOf(all(drawn, (el) => el.props["aria-live"] === "assertive")[0]!), withId(drawn, "bar-offline")]).toEqual([[], "", []]);
    const two = item("c17-poll");
    expect(byTestId(barOf(screenOf({ ...two, options: two.options!.slice(0, 2) }), actions), "bar-options").props["data-style"]).toBe("sideBySide");
    expect(byTestId(barOf(screenOf(two, { size: "large" }), actions), "bar-options").props["data-style"]).toBe("fullWidth");
    // The escapes: this sample's Reply and Chat are disabled by hera, and neither is drawn, nor a line of why (John's word of 2026-12-03, of a
    // several-questions box: "The "Reply" and "Chat" buttons under the green numbered buttons are not doing anything": a control he cannot
    // use is not drawn).
    expect([withId(drawn, "escape-reply").length, withId(drawn, "escape-chat").length, withId(drawn, "escape-reason").length]).toEqual([0, 0, 0]);
    // A live Reply for a typed answer stands alone: the Chat hera greys there, and its reason, are not drawn (John's word of 2026-11-30).
    const typed = barOf(screenOf({ ...two, escapes: { ...two.escapes, reply: { enabled: true, via: "native-text", reason: null },
      chat: { enabled: false, via: null, reason: "A typed answer: answer at the terminal" } } }), actions);
    expect([byTestId(typed, "escape-reply").props.disabled, withId(typed, "escape-chat").length, withId(typed, "escape-reason").length,
      all(typed, (el) => el.props.class === "option-reason").length]).toEqual([undefined, 0, 0, 0]);
    // Offline, the line stands over the options.
    const offline = barOf(screenOf(item("c17-poll"), { offline: true }), actions);
    expect([textOf(byTestId(offline, "bar-offline")), ids(offline).indexOf("bar-offline") < ids(offline).indexOf("bar-options")]).toEqual(["Offline: sends within 10 min of reconnecting", true]);
    // Its room is there whether hera is heard or not (the hard rule of 2026-12-03: on a phone whose network drops and returns the line came and
    // went in room of its own, and every option stood a line lower meanwhile): one part over the options that holds the two lines it may say,
    // unseen, and the line it says now with them; and the sheet lays all three in one cell, so that the part is as tall as the taller.
    const heard = barOf(screenOf(item("c17-poll")), actions);
    const room = (drawn: Node[]): unknown[] => (byTestId(drawn, "bar-offline-room").children as El[]).filter((part) => typeof part === "object" && part !== null)
      .map((part) => [part.props["aria-hidden"], part.props["data-testid"], textOf(part)]);
    const unseen = [["true", undefined, "Offline: sends within 10 min of reconnecting"], ["true", undefined, "Offline: answer it when hera is reachable."]];
    expect([room(heard), room(offline)]).toEqual([unseen, [...unseen, [undefined, "bar-offline", "Offline: sends within 10 min of reconnecting"]]]);
    expect(ids(heard).indexOf("bar-offline-room") < ids(heard).indexOf("bar-options")).toBe(true);
    expect(rules(readText("src/styles/item.css")).filter((rule) => rule.selector.startsWith(".item-bar-offline")).map((rule) => [rule.selector, rule.decls])).toEqual([
      [".item-bar-offline", { "display": "grid", "grid-template-columns": "minmax(0, 1fr)" }],
      [".item-bar-offline > *", { "grid-area": "1 / 1" }],
      ['.item-bar-offline > [aria-hidden="true"]', { "visibility": "hidden" }],
    ]);
  });

  // The screens' review, U8 (ruling Q16): the wait is in the model's view from
  // the first drawing of the screen's first item, so the panel that drawing
  // makes has every control that starts a write waiting, and the drawing made
  // once the item has stood has them live. A real model over a session whose
  // one snapshot is the poll; hera is not heard, so nothing is read.
  it("theFirstItemsOptionsAreDrawnWaitingOnItsFirstDrawingAndLiveOnceItHasStood", async () => {
    const poll = item("c17-poll", { context: null }), clock = new TestClock(T0), f = new ScriptedFetch(), db = await openDb(new IDBFactory());
    const identity = { deviceId: "7c1e2b9a40d3", privateKey: await scalarOneKey(), point: GENERATOR_B64URL };
    const client = new GatewayClient({ fetch: f.fetch, origin: "http://127.0.0.1:7444", identity: async () => identity, now: clock.now, setTimeout: clock.setTimeout,
      clearTimeout: clock.clearTimeout });
    const session = new InboxSession({ db, client, cache: new Cache(db), settings: new SettingsStore(db), locks: new TestLocks().port(), channel: new TestChannel().port(),
      deviceId: identity.deviceId, timeZone: "UTC", now: clock.now, sleep: clock.sleep, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
    await session.start({ cursor: 0, items: [poll], counts: null, health: null, roster: null, syncedAt: null });
    const model = new ItemScreenModel(session, poll.id, { now: clock.now, timeZone: "UTC", size: () => "standard", live: () => false, lastSyncedMs: () => null,
      setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
    model.refresh();
    const { actions } = recorder();
    // The panel as the screen draws it: its controls wait while the view says so.
    const controls = (): unknown[][] => {
      const view = model.view.get();
      const drawn = expand(Panel({ screen: view.screen!, armedKey: view.armedKey, contextOffered: false, contextFront: false, busy: view.waits, collapsed: null, actions }));
      return withId(drawn, "option").map((el) => [el.props["data-key"], el.props.disabled, el.props["aria-busy"]]);
    };
    expect([model.view.get().id, model.view.get().screen!.bar.type, model.view.get().waits]).toEqual([poll.id, "options", true]);
    expect(controls()).toEqual([["1", true, "true"], ["2", true, "true"], ["3", true, "true"]]);
    await clock.advance(SETTLE_MS);
    expect(model.view.get().waits).toBe(false);
    expect(controls()).toEqual([["1", undefined, undefined], ["2", undefined, undefined], ["3", undefined, undefined]]);
    model.close();
    // The screen draws the panel, the options past four and the menu from the view's wait and its own write under way (waitDrawn of ui/keys.ts, held by keys.test.ts), and
    // keeps no wait of its own.
    const text = readText("src/ui/item/ItemScreen.tsx");
    expect(text).toContain("const holds = waitDrawn(busy.value, view?.waits === true);");
    expect(text).not.toMatch(/busy\.value \|\|/);
    // The fifth is the list of what a form that the model asks itself holds answered, under its question, whose answers wait as the panel's controls do
    // (FormReview.tsx; J221, J255).
    // The sixth gates the direct question editor and its Send with the same settle interval, and the seventh the box of his
    // custom response and its Send (CC-226).
    expect(text.match(/busy=\{holds\}/g)).toHaveLength(7);
    expect(text).not.toMatch(/settling|SETTLE_MS|first\.current/);
  });

  // The lens seat's mutant M7 (the screens' review, U18): the item's
  // `sheetOpen` always false. Under the menu, and under a sheet, no key
  // answers the item or marks it read, wherever the focus is; Escape shuts
  // what is open and leaves the item. The taker is the one the screen makes,
  // of core's record of what stands over the item; the listener's step is
  // keyDown; and the key map's actions go to a real model through itemKey, so
  // that what a key did is read off the model and the session.
  it("underTheMenuOrASheetNoKeyAnswersTheItemAndEscapeShutsIt", async () => {
    const sample = item("c17-poll", { context: null }), first = sample.options![0]!;
    const poll = { ...sample, options: [1, 2, 3, 4, 5].map((n) => ({ ...first, key: String(n), label: "Option " + String(n), recommended: false })) };
    const clock = new TestClock(T0), f = new ScriptedFetch(), db = await openDb(new IDBFactory());
    const identity = { deviceId: "7c1e2b9a40d3", privateKey: await scalarOneKey(), point: GENERATOR_B64URL };
    const client = new GatewayClient({ fetch: f.fetch, origin: "http://127.0.0.1:7444", identity: async () => identity, now: clock.now, setTimeout: clock.setTimeout,
      clearTimeout: clock.clearTimeout });
    const session = new InboxSession({ db, client, cache: new Cache(db), settings: new SettingsStore(db), locks: new TestLocks().port(), channel: new TestChannel().port(),
      deviceId: identity.deviceId, timeZone: "UTC", now: clock.now, sleep: clock.sleep, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
    await session.start({ cursor: 0, items: [poll], counts: null, health: null, roster: null, syncedAt: null });
    const model = new ItemScreenModel(session, poll.id, { now: clock.now, timeZone: "UTC", size: () => "standard", live: () => false, lastSyncedMs: () => null,
      setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
    model.refresh();
    await clock.advance(SETTLE_MS);
    const over = new ItemOver<string>(session.purges);
    const done: string[] = [];
    const none = (): void => undefined;
    const taker = takerOf(over, { armed: () => model.view.get().armedKey !== null, act: (action) => itemKey(action, {
      input: none, answer: (key) => { done.push("answer"); void model.key(key); }, skip: () => model.skip(), previous: () => model.previous(), press: () => false,
      markRead: () => { done.push("read"); void model.markRead(false); }, page: none, undo: none, shut: () => over.shut(), disarm: () => model.disarm(),
      back: () => done.push("back"), send: () => false }) });
    const front = { screen: "item", taker } as const;
    const key = (name: string, on: string): boolean => keyDown({ tagName: on }, pressOf({ key: name, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, repeat: false, isComposing: false }), front);
    const state = (): unknown[] => [model.view.get().id, over.covers(), done];
    // The menu is open.
    over.toggleMenu(model.view.get());
    for (const on of ["BUTTON", "BODY", "P"]) for (const name of ["1", "2", "5", "y", "n", "e", "j", "Enter"]) expect(key(name, on), name + " " + on).toBe(false);
    expect(state()).toEqual([poll.id, true, []]);
    expect([key("Escape", "BUTTON"), state()]).toEqual([true, [poll.id, false, []]]);
    // The sheet of every option is open.
    expect(over.open(model.view.get(), { kind: "more-options" }, "more-options")).toBe(true);
    for (const on of ["BUTTON", "BODY", "P"]) for (const name of ["1", "2", "5", "y", "n", "e", "j", "Enter"]) expect(key(name, on), name + " " + on).toBe(false);
    expect(state()).toEqual([poll.id, true, []]);
    expect([key("Escape", "BODY"), state()]).toEqual([true, [poll.id, false, []]]);
    // With nothing over the item the same digit answers it, and the screen goes on from it at the press (J104): it was the pass's one item, and the pass ends at his act.
    expect([key("2", "BUTTON"), model.view.get().id, model.view.get().closedOut, done]).toEqual([true, null, true, ["answer"]]);
    model.close();
  });

  // Review Focus 2: the armed look is the keyboard's, and a tap on a labelled button answers.
  it("aRiskyBarsOptionsAreAllDangerAndTheArmedOneIsMarkedConfirmedAndAnnounced", () => {
    const { done, actions } = recorder();
    const screen = screenOf(item("permission-r8"));
    const plain = withId(barOf(screen, actions), "option");
    // The refusing option stands first, its key unchanged; none is filled as recommended.
    expect(plain.map((el) => [el.props["data-key"], el.props.class, el.props["data-armed"]])).toEqual([["3", "btn btn--danger", undefined], ["1", "btn btn--danger", undefined]]);
    const armed = barOf(screen, actions, { armedKey: "1" });
    expect(withId(armed, "option").map((el) => [el.props["data-key"], el.props["data-armed"]])).toEqual([["3", undefined], ["1", "true"]]);
    const confirm = byTestId(armed, "bar-confirm");
    expect([confirm.tag, confirm.props.class, confirm.props["aria-label"], textOf(confirm)]).toEqual(["button", "btn btn--danger", "Confirm", "Return to confirm"]);
    const said = all(armed, (el) => el.props["aria-live"] === "assertive");
    expect(said.map((el) => [el.props.class, textOf(el)])).toEqual([["vh", "Armed: Yes. Return to confirm."]]);
    press(confirm); press(withId(armed, "option")[0]!);
    expect(done).toEqual(["confirm", "answer:3"]);
    // Chat is the dialog's No, then chat, enabled; and a write under way makes every control that starts one wait.
    expect([textOf(byTestId(armed, "escape-chat")), byTestId(armed, "escape-chat").props.disabled]).toEqual(["Chat (No, then chat)", undefined]);
    expect(withId(barOf(screen, actions, { busy: true }), "option").map((el) => [el.props.disabled, el.props["aria-busy"]])).toEqual([[true, "true"], [true, "true"]]);
  });

  it("aDisabledOptionKeepsItsReasonUnderItAndPastFourTheSheetIsOffered", () => {
    const { done, actions } = recorder();
    const poll = item("c17-poll");
    const first = poll.options![0]!;
    const many = [1, 2, 3, 4, 5].map((n) => ({ ...first, key: String(n), label: "Option " + String(n), recommended: n === 5, enabled: n !== 2, disabled_reason: n === 2 ? "Not while it runs" : null }));
    const drawn = barOf(screenOf({ ...poll, options: many }), actions, { contextOffered: true, contextFront: true });
    const options = withId(drawn, "option");
    // The first three, then the recommended one under its own number.
    expect(options.map((el) => [el.props["data-key"], el.props.disabled])).toEqual([["1", undefined], ["2", true], ["3", undefined], ["5", undefined]]);
    const reason = byTestId(drawn, "option-reason");
    expect([reason.props.class, textOf(reason), options[1]!.props["aria-describedby"]]).toEqual(["option-reason", "Not while it runs", reason.props.id]);
    expect((byTestId(drawn, "bar-options").children as El[]).map((el) => el.props["data-testid"])).toEqual(["option", "option", "option-reason", "option", "option"]);
    expect(textOf(byTestId(drawn, "more-options"))).toBe("More options");
    const context = byTestId(drawn, "context-button");
    expect([textOf(context), context.props["aria-pressed"]]).toEqual(["Context", "true"]);
    press(byTestId(drawn, "more-options")); press(context);
    expect(done).toEqual(["moreOptions", "context"]);
    expect(withId(barOf(screenOf(poll), actions), "context-button")).toEqual([]);
  });

  // The parity pass's Task 24, mended by the fix wave's Task 55: More options is a control whose press the models refuse
  // while the screen's controls wait (`moreOptions` of core/chat/questions.ts and of core/item/screenModel.ts), so it is
  // drawn waiting for as long, with the options: disabled, and saying that it is busy. Drawn live it looked like a
  // control that would open its sheet and did nothing for the settle time. The Context button starts no write and opens
  // nothing that answers: it does not wait.
  it("moreOptionsIsDrawnWaitingWhileTheBarsControlsWait", () => {
    const { actions } = recorder();
    const poll = item("c17-poll");
    const many = [1, 2, 3, 4, 5].map((n) => ({ ...poll.options![0]!, key: String(n), label: "Option " + String(n), recommended: false }));
    const screen = screenOf({ ...poll, options: many });
    const state = (drawn: Node[], id: string): unknown[] => [byTestId(drawn, id).props.disabled, byTestId(drawn, id).props["aria-busy"]];
    const still = barOf(screen, actions, { contextOffered: true });
    expect([state(still, "more-options"), state(still, "context-button")]).toEqual([[undefined, undefined], [undefined, undefined]]);
    const waiting = barOf(screen, actions, { contextOffered: true, busy: true });
    expect([state(waiting, "more-options"), state(waiting, "context-button")]).toEqual([[true, "true"], [undefined, undefined]]);
    expect(withId(waiting, "option").map((el) => [el.props.disabled, el.props["aria-busy"]])).toEqual([[true, "true"], [true, "true"], [true, "true"], [true, "true"]]);
    // On the item's own screen the press is asked of the model, which begins the wait of every option anew as it says that the sheet opens
    // (the review's U1; `moreOptions` of core/item/screenModel.ts, held by its own cases): the sheet is opened nowhere else.
    const screenText = readText("src/ui/item/ItemScreen.tsx");
    expect(screenText).toContain('if (current?.moreOptions() != null) over.open(view, { kind: "more-options" }, pressed(event));');
    expect(screenText.match(/kind: "more-options" \}/g)).toHaveLength(1);
  });

  // The screens' review, N14 (ruling Q20): the sheet of every option opens
  // with the focus on its close button, never on an option, which Return or
  // Space would then answer; as Drop's confirmation opens on Cancel. A sheet
  // is its `Sheet`, a component that opens a dialog and so is not expanded
  // here: what it is told to focus is read off its props, and its options
  // are drawn from its children.
  it("moreOptionsOpensWithTheFocusOnItsCloseButtonAndNeverOnAnOption", () => {
    const poll = item("c17-poll"), first = poll.options![0]!;
    const many = [1, 2, 3, 4, 5].map((n) => ({ ...first, key: String(n), label: "Option " + String(n), recommended: false }));
    const bar = screenOf({ ...poll, options: many }).bar;
    if (bar.type !== "options" || bar.moreSheet === null) throw new Error("no sheet of options");
    const done: string[] = [];
    const sheet = MoreOptionsSheet({ model: { tapOption: (key) => { done.push("answer:" + key); return Promise.resolve(null); } }, options: bar.moreSheet, risky: false, busy: false,
      opener: null, onClose: () => done.push("close") });
    // What a sheet's own component is given, which its type as an element does not say.
    const given = (node: { props: unknown }): Record<string, unknown> => node.props as Record<string, unknown>;
    expect([sheet.type === Sheet, given(sheet).kind, given(sheet).focus]).toEqual([true, "more-options", "sheet-close"]);
    const options = withId(expand(sheet.props.children), "sheet-option");
    expect(options.map((el) => el.props["data-key"])).toEqual(["1", "2", "3", "4", "5"]);
    // The id it names is the shell's close button, and no option's.
    const shell = expand(SheetShell({ kind: "more-options", title: "More options", onClose: () => undefined, children: sheet.props.children }));
    expect([byTestId(shell, "sheet-close").tag, byTestId(shell, "sheet-close").props["aria-label"]]).toEqual(["button", "Close"]);
    // A tap on an option is the deliberate one: the sheet closes and the model answers.
    press(options[2]!);
    expect(done).toEqual(["close", "answer:3"]);
    // Drop's confirmation opens on Cancel, as it did.
    const drop = DropConfirm({ model: { drop: () => Promise.resolve(null) }, item: item("steward-ready"), opener: null, onConfirm: () => undefined, onCancel: () => undefined });
    expect([drop.type === Sheet, given(drop).focus]).toEqual([true, "drop-cancel"]);
  });

  it("everyOtherBarIsItsLineAndItsOneButton", () => {
    const { done, actions } = recorder();
    const poll = item("c17-poll");
    const reason = { code: "answered_in_pane", text: "Answered in the pane: 2", at: "2026-11-07T22:20:06.000Z" };
    // Resolved while read: the line, and Next.
    const resolved = barOf(screenOf({ ...poll, stream: null, reason }), actions);
    expect([ids(resolved), textOf(byTestId(resolved, "bar-line")), byTestId(resolved, "bar-line").props.class, byTestId(resolved, "bar-next").props.class]).toEqual([
      ["bar", "bar-line", "bar-next"], "Answered in the pane: 2", "quote", "btn btn--primary"]);
    // Settled: the line alone.
    const settled = barOf(screenOf({ ...poll, marks: { ...poll.marks, rereading: true } }), actions);
    expect([ids(settled), textOf(byTestId(settled, "bar-line"))]).toEqual([["bar", "bar-line"], "Changed at the terminal: re-reading"]);
    // Changed on screen: the one button.
    const changed = barOf(screenOf({ ...poll, rev: 2, display_digest: "1".repeat(64) }, { version: poll }), actions);
    expect([ids(changed), byTestId(changed, "bar-changed").props.class, textOf(byTestId(changed, "bar-changed"))]).toEqual([["bar", "bar-changed"], "btn btn--primary", "Changed \u00B7 Show new version"]);
    // A Positron item before its text: the wait's line, over the room kept for the Terminal view that a refused read brings, not shown and inert.
    const loading = barOf(screenOf(item("c17-positron")), actions);
    expect([ids(loading), textOf(byTestId(loading, "bar-loading")), byTestId(loading, "bar-loading").props.role]).toEqual([["bar", "bar-loading"], "Positron item", "status"]);
    const kept = all(loading, (el) => el.props.class === "kept-room");
    expect(kept.map((room) => [room.tag, room.props["aria-hidden"], room.props.inert, textOf(room), all([room], (el) => el.tag === "button").map((el) => [el.props.disabled, el.props.onClick])]))
      .toEqual([["span", "true", true, "Terminal view", [[true, undefined]]]]);
    // hera refused the read (the audit of 2026-12-04, 18): her line in the wait's place, and the Terminal view live in that room. It waits with the screen's controls.
    const positron = item("c17-positron");
    const refusedScreen = shownScreen({ item: positron, version: positron, nowMs: T0, timeZone: "UTC", size: "standard", local: NO_MARKS, offline: false, refusedRead: "Too many requests: wait 30 s." });
    const looked: string[] = [];
    const refusedBar = barOf(refusedScreen, { ...actions, pane: () => void looked.push("pane") });
    const said = byTestId(refusedBar, "bar-refused"), view = byTestId(refusedBar, "bar-pane");
    expect([ids(refusedBar), said.tag, said.props.class, said.props.role, said.props["data-tone"], textOf(said), textOf(view), view.props.class, view.props.disabled])
      .toEqual([["bar", "bar-refused", "bar-pane"], "p", "quote", "status", "attention", "Too many requests: wait 30 s.", "Terminal view", "btn btn--quiet", undefined]);
    expect(all(refusedBar, (el) => el.props.class === "kept-room")).toEqual([]);
    press(view);
    expect(looked).toEqual(["pane"]);
    expect(byTestId(barOf(refusedScreen, actions, { busy: true }), "bar-pane").props.disabled).toBe(true);
    // The two lay out alike: a line, then the one row. And an item no session asks has no Terminal view, and no room for one, in either.
    const partsOf = (nodes: Node[]): unknown[] => ((nodes[0] as El).children as El[]).filter((part) => typeof part === "object" && part !== null).map((part) => part.props.class);
    expect([partsOf(loading), partsOf(refusedBar)]).toEqual([["quote", "item-escapes"], ["quote", "item-escapes"]]);
    expect([ids(barOf(screenOf(positron), { ...actions, pane: null })), ids(barOf(refusedScreen, { ...actions, pane: null }))]).toEqual([["bar", "bar-loading"], ["bar", "bar-refused"]]);
    expect(all(barOf(screenOf(positron), { ...actions, pane: null }), (el) => el.props.class === "item-escapes")).toEqual([]);
    // Needs the pane: the heading, the reason, Pane, and Not a question one tap away.
    const pane = barOf(screenOf(item("d3-permission")), actions);
    expect(ids(pane)).toEqual(["bar", "bar-reason", "bar-pane", "bar-noise"]);
    expect([textOf(all(pane, (el) => el.props.class === "label")[0]!), textOf(byTestId(pane, "bar-reason")), textOf(byTestId(pane, "bar-pane")), textOf(byTestId(pane, "bar-noise"))]).toEqual([
      "Answer at the terminal", item("d3-permission").marks.needs_pane, "Terminal view", "Not a question"]);
    expect(withId(barOf(screenOf(item("d3-permission")), { ...actions, pane: null }), "bar-pane")).toEqual([]);
    // A notice: Next, and no Chat where the session takes none.
    const notice = barOf(screenOf(item("notice-stall")), actions);
    expect([ids(notice), textOf(byTestId(notice, "bar-next"))]).toEqual([["bar", "bar-next"], "Next"]);
    // A steward's question whose steward is not ready: the reason, the options disabled under it, and More.
    const steward = item("steward-ready");
    const waiting = barOf(screenOf({ ...steward, options: steward.options!.map((option) => ({ ...option, enabled: false, disabled_reason: "The steward has not read the app's label yet" })) }), actions);
    expect(ids(waiting).filter((id) => id !== "option" && id !== "option-reason")).toEqual(["bar", "bar-reason", "bar-options", "escape-more", "bar-pane"]);
    expect([textOf(byTestId(waiting, "bar-reason")), withId(waiting, "option").map((el) => el.props.disabled)]).toEqual(["The steward has not read the app's label yet", steward.options!.map(() => true)]);
    for (const id of ["bar-next", "bar-changed", "bar-pane", "bar-noise", "escape-more"])
      press(byTestId(id === "bar-next" ? resolved : id === "bar-changed" ? changed : id === "escape-more" ? waiting : pane, id));
    expect(done).toEqual(["next", "new", "pane", "noise", "more"]);
  });

  // J104 (the owner's word of 2026-12-02: a Next button after an answer "really
  // has no purpose being there"): the foot band has no room for a Next, and
  // an item's screen draws none but the bar's own, which stands on a notice
  // and on an item that closed while John read it, and on no other bar.
  it("noNextStandsInTheFootBandAndTheBarDrawsItsOwnForANoticeAndAClosedItemOnly", () => {
    const { done, actions } = recorder();
    const reason = { code: "answered_in_pane", text: "Answered in the pane: 2", at: "2026-11-07T22:20:06.000Z" };
    const closed = barOf(screenOf({ ...item("c17-poll"), stream: null, reason }), actions), notice = barOf(screenOf(item("notice-stall")), actions);
    expect([ids(closed), ids(notice)]).toEqual([["bar", "bar-line", "bar-next"], ["bar", "bar-next"]]);
    expect([byTestId(closed, "bar-next").props.class, textOf(byTestId(closed, "bar-next"))]).toEqual(["btn btn--primary", "Next"]);
    press(byTestId(closed, "bar-next")); press(byTestId(notice, "bar-next"));
    expect(done).toEqual(["next", "next"]);
    // An item whose write is on its way reads its line, and an open one its options: neither has a Next.
    const poll = item("c17-poll");
    const sending = barOf(shownScreen({ item: poll, version: poll, nowMs: T0, timeZone: "UTC", size: "standard", local: { ...NO_MARKS, sending: new Set([poll.id]) }, offline: false }), actions);
    expect(ids(sending)).toEqual(["bar", "bar-line"]);
    expect([withId(sending, "bar-next"), withId(barOf(screenOf(item("c17-poll")), actions), "bar-next")]).toEqual([[], []]);
    // A bar that is handed no Next draws none: a resolved bar is then its line, a notice's is empty of it.
    expect(ids(barOf(screenOf({ ...item("c17-poll"), stream: null, reason }), { ...actions, next: null }))).toEqual(["bar", "bar-line"]);
    expect(ids(barOf(screenOf(item("notice-stall")), { ...actions, next: null }))).toEqual(["bar"]);
    // The screen hands the bar its Next, the model's, and draws no other; the sheet keeps no room for one.
    const text = readText("src/ui/item/ItemScreen.tsx"), sheet = readText("src/styles/item.css");
    expect(text).toContain("next: () => current?.next(),");
    // And in one pane a pass that ended at his act gives way to the list, by the way back, with no line of an end drawn meanwhile.
    expect(text).toContain("const leaves = props.single === true && view?.closedOut === true;\n  useLayoutEffect(() => {\n    if (leaves) page.current.onBack();\n  }, [leaves]);");
    // Where it ended by no press of his at that moment, a form's steps ended or hera's word came, the page is told first, in the effect before that one; the page
    // keeps it for the next screen of the stream, which says it to the list's stillness as it is first drawn, before any drawing is noted (stream/stillness.ts, `cameUnasked`).
    expect(text).toContain("const givesWay = props.single === true && view?.closedOut === true && view.unasked;\n  useLayoutEffect(() => {\n    if (givesWay) page.current.onGaveWay?.();\n  }, [givesWay]);\n  const leaves = ");
    expect(readText("src/ui/App.tsx")).toContain("onBack={back} onGone={toStream} onGaveWay={() => place.gaveWay()}");
    const list = readText("src/ui/stream/StreamScreen.tsx");
    expect(list).toContain("  if (cameUnasked.current === null) {\n    cameUnasked.current = place.unasked();\n    if (cameUnasked.current) writes.still.cameUnasked(now());\n  }");
    expect(list.indexOf("writes.still.cameUnasked(now())")).toBeLessThan(list.indexOf("writes.drew("));
    // Since J126 no line of an end is drawn in two panes either (John's word of 2026-12-03: "If the inbox is empty, there should be no content on the right"),
    // and the code that drew it is gone (test/ui/reason.test.ts holds what the bar is there).
    expect(text).not.toMatch(/end-line|end-review|NOTHING_AT_THE_END/);
    expect(text).not.toMatch(/NextRoom|band-next|next-room/);
    expect(sheet).not.toMatch(/item-next|5\.5rem/);
  });

  // J189, CC-166 (John, 2026-12-08, of the served row of a question that takes only his words: "it's visible in the
  // Inbox but I can't actually answer"): on the screen that keeps the field of his answer, the bar of such a
  // question is one line that says what the session waits for, the field, and its Send, the filled button; no box
  // of options with none in it, and no Reply under nothing. Under the field a room that is always there holds the
  // count, near the limit, and the reason a text cannot be sent or a Send was refused, in the danger's tone; Send
  // is disabled with no text and with one that cannot be sent, and waits while a Send is out and for the settle
  // time. A screen that keeps no field, a chat's pinned panel and a detail's, draws the bar's Reply as before. The
  // bar he typed on, kept in its place, and the room of a host out of reach draw the field as it stands, inert,
  // under no name a key or a test could find.
  it("aQuestionThatOnlyHisWordsAnswerHasTheFieldOfHisAnswerWhereTheOptionsWouldStand", () => {
    const { done, actions } = recorder();
    const poll = item("c17-poll");
    const words: Item = { ...poll, options: [], escapes: { ...poll.escapes, reply: { enabled: true, via: "native-text", reason: null },
      chat: { enabled: false, via: null, reason: "A typed answer: answer at the terminal" } } };
    const screen = screenOf(words);
    const fieldOf = (text: string, more: Partial<TypedField> & { refused?: string | null } = {}): TypedField => ({ text, sending: more.sending ?? false,
      state: typedState(text, more.refused ?? null, more.sending ?? false), command: null,
      onType: (typed) => typed,
      onSend: (path) => void done.push("send:" + path), onCommand: (yes) => void done.push("command:" + String(yes)), ...more });
    const drawnWith = (field: TypedField | undefined, busy: boolean | "settling" = false): Node[] => expand(AnswerBar({ bar: screen.bar, itemId: words.id, offlineLine: screen.offlineLine,
      armedKey: null, contextOffered: false, contextFront: false, busy, actions, field }));
    const barIds = (drawn: Node[]): string[] => ids(drawn).filter((id) => id.startsWith("bar") || id.startsWith("escape") || id === "option");
    // No field kept: the bar as it was, an empty box of options and the Reply that opens the sheet.
    expect(barIds(drawnWith(undefined))).toEqual(["bar", "bar-offline-room", "bar-options", "escape-reply"]);
    // The field kept, nothing typed: the line, the field and its Send, which is disabled; nothing else of a bar.
    const empty = drawnWith(fieldOf(""));
    expect(barIds(empty)).toEqual(["bar", "bar-typed", "bar-words", "bar-text", "bar-send"]);
    expect([byTestId(empty, "bar").props["data-words"], textOf(byTestId(empty, "bar-words")), byTestId(empty, "bar-send").props.disabled, textOf(byTestId(empty, "bar-send"))])
      .toEqual(["true", "The session waits for your typed answer.", true, "Send"]);
    const box = byTestId(empty, "bar-text");
    expect([box.tag, box.props.value, box.props.autocomplete, box.props["aria-label"], box.props["aria-describedby"], box.props.readOnly, box.props["aria-invalid"], box.props.enterkeyhint])
      .toEqual(["textarea", "", "off", "Your answer", "bar-text-note", false, undefined, "send"]);
    // The room under it is there with nothing in it, under the name the field is described by.
    const note = (drawn: Node[]): El => all(drawn, (el) => el.props.class === "item-typed-note")[0]!;
    expect([note(empty).props.id, note(empty).props.role, textOf(note(empty))]).toEqual(["bar-text-note", "status", ""]);
    // A text that can be sent: Send is the filled button and takes a press, which is the field's Send.
    const typed = drawnWith(fieldOf("Use the staging lock."));
    expect([byTestId(typed, "bar-send").props.disabled, String(byTestId(typed, "bar-send").props.class), byTestId(typed, "bar-text").props.value, textOf(note(typed))])
      .toEqual([undefined, "btn btn--primary", "Use the staging lock.", ""]);
    press(byTestId(typed, "bar-send"));
    expect(done.splice(0)).toEqual(["send:screen"]);
    // Near the limit the count comes; past it Send is disabled and the reason is drawn with the count, both in the danger's tone.
    const near = drawnWith(fieldOf("x".repeat(460)));
    expect([barIds(near), textOf(byTestId(near, "bar-count")), byTestId(near, "bar-count").props["data-tone"], byTestId(near, "bar-send").props.disabled])
      .toEqual([["bar", "bar-typed", "bar-words", "bar-text", "bar-count", "bar-send"], "460 of 500 characters", undefined, undefined]);
    const past = drawnWith(fieldOf("x".repeat(501)));
    expect([textOf(byTestId(past, "bar-count")), byTestId(past, "bar-count").props["data-tone"], textOf(byTestId(past, "bar-text-line")), byTestId(past, "bar-text-line").props["data-tone"],
      byTestId(past, "bar-send").props.disabled, byTestId(past, "bar-text").props["aria-invalid"]]).toEqual(["501 of 500 characters", "danger", "Too long: at most 500 characters.", "danger", true, "true"]);
    // A refused Send says so under the field, in hera's words, with the text kept and Send live for it again.
    const secret = "Not sent: the answer looks like it holds a secret; type it at the terminal";
    const refused = drawnWith(fieldOf("Use the staging lock.", { refused: secret }));
    expect([textOf(byTestId(refused, "bar-text-line")), byTestId(refused, "bar-text").props.value, byTestId(refused, "bar-send").props.disabled]).toEqual([secret, "Use the staging lock.", undefined]);
    // While a Send is out the field takes no typing and its Send waits; and for the settle time Send waits as every control does.
    const out = drawnWith(fieldOf("Use the staging lock.", { sending: true }));
    expect([byTestId(out, "bar-text").props.readOnly, byTestId(out, "bar-text").props["aria-busy"], byTestId(out, "bar-send").props["aria-busy"], byTestId(out, "bar-send").props["data-writing"]])
      .toEqual([true, "true", "true", "true"]);
    const settling = byTestId(drawnWith(fieldOf("Use the staging lock."), "settling"), "bar-send");
    expect([settling.props["data-settling"], settling.props["aria-busy"], settling.props.disabled]).toEqual(["true", "true", true]);
    // Return in the field sends where Send takes a press, by the key (a key sends no risky form: core/item/screenModel.ts, `answerWords`), and
    // is kept from the field; with Shift it is the browser's.
    const keyed = (drawn: Node[], press: Record<string, unknown>): boolean => {
      let kept = false;
      (byTestId(drawn, "bar-text").props.onKeyDown as (event: unknown) => void)({ key: "Enter", shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, repeat: false,
        isComposing: false, preventDefault: () => void (kept = true), ...press });
      return kept;
    };
    expect([keyed(typed, {}), done.splice(0)]).toEqual([true, ["send:keyboard"]]);
    expect([keyed(typed, { shiftKey: true }), keyed(typed, { key: "a" }), keyed(typed, { isComposing: true }), done.splice(0)]).toEqual([false, false, false, []]);
    expect([keyed(empty, {}), keyed(past, {}), keyed(drawnWith(fieldOf("Use the staging lock."), "settling"), {}), done.splice(0)]).toEqual([true, true, true, []]);
    // hera's question whether the text goes as a command stands under the field with its Yes and its No, and no line of refusal beside it.
    const asks = drawnWith(fieldOf("/compact", { command: "Send as a command?" }));
    expect([textOf(byTestId(asks, "bar-command")), withId(asks, "bar-text-line").length]).toEqual(["Send as a command?", 0]);
    press(byTestId(asks, "bar-command-yes"));
    press(byTestId(asks, "bar-command-no"));
    expect(done.splice(0)).toEqual(["command:true", "command:false"]);
    // The Context button, where the panel offers it, stands under the field as under any bar.
    expect(barIds(expand(AnswerBar({ bar: screen.bar, itemId: words.id, offlineLine: null, armedKey: null, contextOffered: true, contextFront: false, busy: false, actions,
      field: fieldOf("") }))).slice(-1)).toEqual(["bar-send"]);
    expect(ids(expand(AnswerBar({ bar: screen.bar, itemId: words.id, offlineLine: null, armedKey: null, contextOffered: true, contextFront: false, busy: false, actions,
      field: fieldOf("") })))).toContain("context-button");

    // Kept in its place, the bar he typed on draws the field as it stood, inert: no name, no hand, nothing typed into it.
    const after = screenOf({ ...words, stream: null, reason: { code: "answered", text: "Replied \u00B7 4 s", at: "2026-11-07T22:20:06.000Z" } });
    const held = expand(Panel({ screen: after, armedKey: null, contextOffered: false, contextFront: false, busy: false, collapsed: null, actions: { ...actions, next: null }, headed: true,
      kept: { bar: screen.bar, armedKey: null, offlineLine: null, seen: true }, field: fieldOf("Use the staging lock.") }));
    const keptBar = all(held, (el) => el.props.class === "panel-kept-bar")[0]!;
    const keptBox = all([keptBar], (el) => el.tag === "textarea"), keptSend = all([keptBar], (el) => el.tag === "button");
    expect([ids([keptBar]), keptBox.map((el) => [el.props.value, el.props.readOnly, el.props.onInput, el.props.onKeyDown, el.props["aria-describedby"]]), keptSend.map((el) => textOf(el)),
      all([keptBar], (el) => el.props.class === "item-typed-note").map((el) => el.props.id)]).toEqual([["bar"], [["Use the staging lock.", true, undefined, undefined, undefined]], ["Send"], [undefined]]);
    for (const el of keptSend) if (typeof el.props.onClick === "function") press(el);
    expect(done).toEqual([]);
    // With no field handed to the panel there is none to keep: the kept bar is the plain one.
    expect(all(expand(Panel({ screen: after, armedKey: null, contextOffered: false, contextFront: false, busy: false, collapsed: null, actions: { ...actions, next: null }, headed: true,
      kept: { bar: screen.bar, armedKey: null, offlineLine: null, seen: true } })), (el) => el.tag === "textarea")).toEqual([]);

    // A host out of reach: hera's line, and under it the field's own room, unseen and inert, so that its coming back moves nothing.
    const awayScreen = shownScreen({ item: words, version: words, nowMs: T0, timeZone: "UTC", size: "standard", local: NO_MARKS, offline: false, hostDown: true });
    const away = expand(AnswerBar({ bar: awayScreen.bar, itemId: words.id, offlineLine: null, armedKey: null, contextOffered: false, contextFront: false, busy: false, actions,
      field: fieldOf("Use the staging lock.") }));
    expect([barIds(away), byTestId(away, "bar").props["data-away"], all(away, (el) => el.tag === "textarea").map((el) => [el.props.value, el.props.readOnly, el.props["data-testid"]]),
      all(away, (el) => el.props.class === "item-typed").length]).toEqual([["bar", "bar-line"], "true", [["Use the staging lock.", true, undefined]], 1]);
    // The screen keeps the field's value for the item it shows, and lets a Positron item's go at a purge of Positron text (C1.6), as its sheet goes.
    const wiring = readText("src/ui/item/ItemScreen.tsx");
    expect(wiring).toContain('    return new TextSheet(session.flow, "reply", () => versionOf.current());\n  }, [session, shownId, wordsBar, fieldSends.value, view?.positron === true ? purged : 0]);');
    // His words follow a question that its session asks again (core/item/carried.ts): they are the item's before the field's value reads its draft.
    expect(wiring).toContain("    if (asked !== null) session.carryWords(asked);\n    return new TextSheet(");
    // And under the empty field of a question that came back whose words hera serves none of, the reply is to be typed again (the lead, 2026-12-08).
    expect(wiring).toContain('  const typedAgainLine = typedNow !== null && typedNow.text === "" && backWithoutWords ? L.typedAgain : null;');
    expect(wiring).toContain("state: typedState(typedNow.text, typedNow.asksCommand ? null : typedNow.line ?? typedAgainLine, typedNow.sending),");
    expect(typedState("", "Your reply was not delivered: type it again.", false)).toEqual({ count: null, line: "Your reply was not delivered: type it again.", canSend: false });
    expect(wiring).toContain("  const purged = signalOf(session.purges).value;\n");
    expect(wiring).toContain("    if (typed === null || shownId === null || covered || fieldOf() === null || flows !== flow.peek() || !session.fieldAsked.take(shownId)) return;\n    if (mayFocus()) fieldOf()?.focus();");
    expect(wiring).toContain("    if (shownId !== null) session.fieldAsked.forget(shownId);\n  }, [session, shownId]);");
    // The sheet: the field's block keeps the reading measure, and the room under the field is two lines tall whatever it holds.
    const sheet = readText("src/styles/item.css");
    expect(decl(sheet, ".item-typed", "max-width")).toBe("var(--measure)");
    expect(decl(sheet, ".item-typed-note", "min-height")).toBe("calc(2 * var(--lh-ui) * var(--fs-meta))");
  });

  // The ruling on the pass of 2026-12-01: once John has acted on an item its
  // screen keeps the bar he pressed on in its place, drawn as it was, unseen
  // and out of reach, with the line the item's bar is now laid over it; and
  // what scrolls is laid out beside that bar still, so that no block comes
  // for options the panel no longer shows.
  it("theBarHePressedOnIsKeptInItsPlaceUnderTheItemsLine", () => {
    const made = recorder(), done = made.done, actions = { ...made.actions, next: null };
    const poll = item("c17-poll");
    const before = screenOf(poll);
    const reason = { code: "answered", text: "Answered 1 \u00B7 4 s", at: "2026-11-07T22:20:06.000Z" };
    const after = screenOf({ ...poll, stream: null, reason });
    const kept = { bar: before.bar, armedKey: null, offlineLine: null, seen: false };
    const panel = (keptBar: typeof kept | null): Node[] => expand(Panel({ screen: after, armedKey: null, contextOffered: false, contextFront: false, busy: false, collapsed: null,
      actions, headed: true, kept: keptBar }));
    // Without it, the item's own bar: its line, and nothing kept.
    expect(ids(panel(null)).filter((id) => id.startsWith("bar") || id === "option" || id.startsWith("panel-kept"))).toEqual(["bar", "bar-line"]);
    const held = panel(kept);
    const wrapper = byTestId(held, "panel-kept"), parts = wrapper.children as El[];
    expect(parts.map((part) => [part.props.class, part.props["aria-hidden"], part.props.inert])).toEqual([["panel-kept-bar", "true", true], ["panel-kept-line", undefined, undefined]]);
    // The kept bar is the one he pressed on, option for option, every one waiting; the line is the item's own.
    const keptOptions = withId([parts[0]!], "option"), ownOptions = withId(expand(Panel({ screen: before, armedKey: null, contextOffered: false, contextFront: false, busy: false,
      collapsed: null, actions, headed: true })), "option");
    expect(keptOptions.map((el) => [el.props["data-key"], el.props.disabled])).toEqual(ownOptions.map((el) => [el.props["data-key"], true]));
    expect([withId([parts[1]!], "option").length, textOf(byTestId([parts[1]!], "bar-line"))]).toEqual([0, "Answered 1 \u00B7 4 s"]);
    // A press on a kept option, were one made, is nothing's.
    for (const el of keptOptions) press(el);
    expect(done).toEqual([]);
    // What scrolls lists the options only where no bar holds them: beside the kept bar it lists none, as before his press.
    const lists = (keptBar: typeof before.bar | null): number => withId(expand(Context({ screen: after, timeZone: "UTC", origin: ORIGIN, onSession: null, keptBar })), "item-options").length;
    expect([lists(null), lists(before.bar)]).toEqual([1, 0]);
    // The sheet: the kept bar is laid out and not shown, and the line is laid over its place and takes no room.
    const sheet = rules(readText("src/styles/item.css")).filter((rule) => /\.panel-kept/.test(rule.selector)).map((rule) => [rule.selector, rule.decls]);
    expect(sheet).toEqual([
      ['.item[data-context-front="true"] > .panel > :not(.item-bar):not(.panel-kept)', { "display": "none" }],
      [".panel-kept", { "position": "relative" }],
      [".panel-kept-bar", { "visibility": "hidden" }],
      [".panel-kept-line", { "position": "absolute", "inset": "0", "overflow-y": "auto", "overscroll-behavior": "contain" }],
      ['.panel-kept[data-seen="true"] > .panel-kept-bar', { "visibility": "visible" }],
      // A typed answer's field is drawn there as disabled as the options are (CC-278).
      ['.panel-kept[data-seen="true"] .item-typed > .quote', { "opacity": "0.5" }],
      ['.panel-kept[data-seen="true"] .item-typed > .field', { "opacity": "0.5" }],
      ['.panel-kept[data-seen="true"] .item-typed > .field', { "background-color": "var(--surface)" }],
    ]);
  });

  // An item whose host hera cannot reach (the audit of 2026-12-04; core's `unreachable`): her line for the refusal stands in the answers' place and
  // no answer is offered. The answers' room is kept under the line: the bar the item offers once the host is back is laid out part for part as that
  // bar draws it, each control disabled, with no press and with no name a key's press or a test could find it by, and the look's sheet shows none
  // of it. So their coming moves nothing. The Context button, where the panel offers it, is the bar's own: live, and where it will stand.
  it("anUnreachableHostsBarSaysHerasLineOverTheRoomOfTheAnswersAndOffersNone", () => {
    const { done, actions } = recorder();
    const poll = item("c17-poll");
    const live = screenOf(poll), away = shownScreen({ item: poll, version: poll, nowMs: T0, timeZone: "UTC", size: "standard", local: NO_MARKS, offline: false, hostDown: true });
    const drawn = barOf(away, actions), own = barOf(live, actions);
    const [bar] = drawn as [El];
    expect([bar.props["data-testid"], bar.props.class, bar.props["data-away"], ids(drawn)]).toEqual(["bar", "item-bar", "true", ["bar", "bar-line"]]);
    const line = byTestId(drawn, "bar-line");
    expect([line.tag, line.props.class, line.props.role, line.props["data-tone"], textOf(line)]).toEqual(["p", "quote item-bar-away", "status", "attention", "hera unreachable: answer when it is back."]);
    // The line is the bar's last part, laid over the place by the sheet; before it the parts of the answers' bar, in its order, with its classes.
    const classes = (of: El): unknown[] => (of.children as El[]).filter((part) => typeof part === "object" && part !== null).map((part) => part.props.class);
    expect(classes(bar)).toEqual([...classes(own[0] as El), "quote item-bar-away"]);
    // Button for button the answers' own, with its words, disabled, and with nothing to press.
    const buttons = (nodes: Node[]): El[] => all(nodes, (el) => el.tag === "button");
    expect(buttons(drawn).map((el) => [textOf(el), el.props.class, el.props.disabled, el.props["data-testid"]]))
      .toEqual(buttons(own).map((el) => [textOf(el), el.props.class, true, undefined]));
    expect(buttons(drawn).length).toBeGreaterThan(2);
    for (const el of buttons(drawn)) if (typeof el.props.onClick === "function") press(el);
    expect(done).toEqual([]);
    // Nothing of the room has an id, names a reason, or is an option or an escape to a test.
    expect(all(drawn, (el) => el.props.id !== undefined || el.props["aria-describedby"] !== undefined)).toEqual([]);
    // Where the panel offers Context it is live in the room, the one control of the bar.
    const withContext = barOf(away, actions, { contextOffered: true, contextFront: true });
    const context = byTestId(withContext, "context-button");
    expect([ids(withContext), context.props.disabled, context.props["aria-pressed"]]).toEqual([["bar", "context-button", "bar-line"], undefined, "true"]);
    press(context);
    expect(done).toEqual(["context"]);
    // Over the screen's head it is the line alone: no room, and no mark of one.
    const [over] = expand(AnswerBar({ bar: overTheHead(away.bar), itemId: poll.id, offlineLine: null, armedKey: null, contextOffered: false, contextFront: false, busy: false, actions })) as [El];
    expect([over.props["data-away"], ids([over]), buttons([over])]).toEqual([undefined, ["bar", "bar-line"], []]);
    // The sheet: what is not the line and not Context is not shown, and the line takes no room.
    const sheet = rules(readText("src/styles/item.css"));
    const declsOf = (selector: string): Record<string, string> | undefined => sheet.find((rule) => rule.selector.replace(/\s+/g, " ") === selector)?.decls;
    expect(declsOf('.item-bar[data-away="true"]')).toEqual({ position: "relative" });
    for (const unseen of ['.item-bar[data-away="true"] > :not(.item-bar-away):not(.item-escapes)', '.item-bar[data-away="true"] > .item-escapes > :not([data-testid="context-button"])'])
      expect(declsOf(unseen), unseen).toEqual({ visibility: "hidden" });
    expect(declsOf('.item-bar[data-away="true"] > .item-bar-away')).toEqual({ position: "absolute", "inset-inline": "0", top: "0", "margin-top": "0" });
    // While the room is kept the options are no block of what scrolls, which would go again when the host is back.
    expect(readText("src/ui/item/Context.tsx")).toContain('const inThePanel = laid.type === "options" || laid.type === "stewardNotReady" || (laid.type === "unreachable" && laid.answers !== null);');
  });

  // CC-168, as the lead ruled it on 2026-12-08: the box of a session's question that stands at its editor of a typed answer, empty. hera's
  // reader saw no list to choose from: every option is disabled with her one reason, `The box is at its typed answer: reply in words`, and the
  // Reply is on. On the item's own screen the bar shows the options, readable and each disabled, where an options bar has them; their one
  // reason once under them, and under none of them; and then the field of his answer with its line and its Send, the one control that answers.
  // What scrolls lists no option, the bar holding them. Where the box stands at its list the options are the bar's buttons with the Reply
  // under them; where its editor holds words, every option and the Reply disabled, the bar draws the options as it draws any that cannot be
  // pressed, each with its reason, and no field. The bar he typed on, kept in its place, draws all of it inert and under no name.
  it("aQuestionWhoseBoxStandsAtItsTypedAnswerHasTheFieldAndItsOptionsListedUnderTheirOneReason", () => {
    const { actions } = recorder();
    const OPEN = "The box is at its typed answer: reply in words", HOLDS = "Something is typed in the question's box: answer at the terminal";
    const poll = item("c17-poll"), typed = "A typed answer: answer at the terminal";
    const faced = (reason: string | null, reply: boolean): Item => ({ ...poll, options: poll.options!.map((option) => ({ ...option, enabled: reason === null, disabled_reason: reason })),
      escapes: { ...poll.escapes, reply: reply ? { enabled: true, via: "native-text", reason: null } : { enabled: false, via: null, reason: reason ?? typed },
        chat: { enabled: false, via: null, reason: typed } } });
    const field: TypedField = { text: "", sending: false, state: typedState("", null, false), command: null, onType: (text) => text, onSend: () => undefined, onCommand: () => undefined };
    const drawn = (of: Item): { bar: string[]; listed: string[]; reason: string[] } => {
      const screen = screenOf(of);
      const bar = expand(AnswerBar({ bar: screen.bar, itemId: of.id, offlineLine: screen.offlineLine, armedKey: null, contextOffered: false, contextFront: false, busy: false, actions, field }));
      const body = expand(Context({ screen, timeZone: "UTC", origin: ORIGIN, onSession: null, part: "body" }));
      return { bar: ids(bar).filter((id) => id.startsWith("bar") || id === "option" || id.startsWith("escape")), listed: all(body, (el) => el.props.class === "item-option-label").map((el) => textOf(el)),
        reason: withId(body, "item-options-reason").map((el) => textOf(el)) };
    };
    const labels = poll.options!.map((option) => String(option.label));
    expect(drawn(faced(OPEN, true))).toEqual({ bar: ["bar", "bar-options", "option", "option", "option", "bar-options-reason", "bar-typed", "bar-words", "bar-text", "bar-send"], listed: [],
      reason: [] });
    const screen = screenOf(faced(OPEN, true));
    const editor = expand(AnswerBar({ bar: screen.bar, itemId: poll.id, offlineLine: screen.offlineLine, armedKey: null, contextOffered: false, contextFront: false, busy: false, actions, field }));
    expect(withId(editor, "option").map((el) => [textOf(all([el], (part) => part.props.class === "item-option-label")[0]!), el.props.disabled, el.props["aria-describedby"]]))
      .toEqual(labels.map((label) => [label, true, "options-reason-" + poll.id]));
    expect([textOf(byTestId(editor, "bar-options-reason")), byTestId(editor, "bar-options-reason").props.id, withId(editor, "option-reason")]).toEqual([OPEN, "options-reason-" + poll.id, []]);
    // Options that share no one reason keep each its own under it, and the bar says none once.
    const mixed: Item = { ...faced(OPEN, true), options: faced(OPEN, true).options!.map((option, at) => ({ ...option, disabled_reason: at === 0 ? "Answer at the terminal" : OPEN })) };
    const mixedBar = expand(AnswerBar({ bar: screenOf(mixed).bar, itemId: poll.id, offlineLine: null, armedKey: null, contextOffered: false, contextFront: false, busy: false, actions, field }));
    expect([withId(mixedBar, "bar-options-reason").length, withId(mixedBar, "option-reason").map((el) => textOf(el)), withId(mixedBar, "bar-text").length]).toEqual([0, ["Answer at the terminal", OPEN, OPEN], 1]);
    // Kept in its place, the bar draws the options, the reason and the field under no name.
    const kept = expand(AnswerBar({ bar: screen.bar, itemId: poll.id, offlineLine: null, armedKey: null, contextOffered: false, contextFront: false, busy: true, actions, field: { ...field, room: true } }));
    expect([ids(kept), all(kept, (el) => el.tag === "button").map((el) => el.props.disabled), all(kept, (el) => el.props.class === "option-reason").map((el) => [textOf(el), el.props.id])])
      .toEqual([["bar"], [true, true, true, true], [[OPEN, undefined]]]);
    expect(drawn(faced(null, true))).toEqual({ bar: ["bar", "bar-offline-room", "bar-options", "option", "option", "option", "escape-reply"], listed: [], reason: [] });
    const holding = drawn(faced(HOLDS, false));
    expect([holding.bar.filter((id) => id === "option").length, holding.bar.includes("bar-text"), holding.bar.includes("escape-reply"), holding.listed]).toEqual([3, false, false, []]);
  });

  // J237, CC-196 (John, 2026-12-17: "Yes, send the label as text"). Where hera types the label of the option he taps, the box at its empty
  // editor, the bar is the options' own, every button live, and says what a tap does in one line: in the room of the offline line, which is
  // over the options already, so that the line's coming moves none of them. While hera cannot be reached that room is the offline line's.
  it("aBoxAtItsEmptyEditorDrawsItsOptionsLiveUnderTheLineThatSaysATapIsTyped", () => {
    const made = recorder(), poll = item("c17-poll"), typed = "A typed answer: answer at the terminal";
    const atList: Item = { ...poll, escapes: { ...poll.escapes, reply: { enabled: true, via: "native-text", reason: null }, chat: { enabled: false, via: null, reason: typed } } };
    const atEditor: Item = { ...atList, options_via: "native-text" };
    const draw = (of: Item, offline: boolean = false): Node[] => {
      const screen = screenOf(of, { offline });
      return expand(AnswerBar({ bar: screen.bar, itemId: of.id, offlineLine: screen.offlineLine, armedKey: null, contextOffered: false, contextFront: false, busy: false, actions: made.actions }));
    };
    const names = (nodes: Node[]): string[] => ids(nodes).filter((id) => id.startsWith("bar") || id === "option" || id.startsWith("escape"));
    const editor = draw(atEditor);
    expect(names(editor)).toEqual(["bar", "bar-offline-room", "bar-typed-taps", "bar-options", "option", "option", "option", "escape-reply"]);
    expect([textOf(byTestId(editor, "bar-typed-taps")), L.tapIsTyped]).toEqual(["A tap is sent as your typed answer", "A tap is sent as your typed answer"]);
    expect(withId(editor, "option").map((el) => el.props.disabled === true)).toEqual([false, false, false]);
    // The line is a child of the room that every options bar has, beside the two lines that size it, and of nothing else.
    const room = byTestId(editor, "bar-offline-room");
    expect([withId([room], "bar-typed-taps").length, all([room], (el) => el.props["aria-hidden"] === "true").map((el) => textOf(el))]).toEqual(
      [1, [L.offlineSends, L.riskyOutbox]]);
    expect(Math.max(L.offlineSends.length, L.riskyOutbox.length)).toBeGreaterThan(L.tapIsTyped.length);
    // A tap answers as at the list: the same act, with the option's key.
    const second = withId(editor, "option")[1]!;
    (second.props.onClick as (event: unknown) => void)({ detail: 1 });
    expect(made.done).toEqual(["answer:" + poll.options![1]!.key]);
    // At its list the bar is the same but for the line.
    expect(names(draw(atList))).toEqual(["bar", "bar-offline-room", "bar-options", "option", "option", "option", "escape-reply"]);
    // While hera cannot be reached the room holds the offline line, and not both.
    const offline = draw(atEditor, true);
    expect([withId(offline, "bar-offline").map((el) => textOf(el)), withId(offline, "bar-typed-taps").length]).toEqual([[L.offlineSends], 0]);
  });

  // An answer that settled uncertain or not applied, on an item still in the stream (the audit of 2026-12-04): the bar was its one line and no
  // control. Under the line it now has the two things he can do about it, where the item has a session and the screen hands the press: that
  // session's Terminal view, and Chat with the session, the item's menu's own act.
  it("theBarOfAnAnswerThatSettledUncertainOffersTheSessionsTerminalViewAndChatWithIt", () => {
    const made = recorder(), done = made.done;
    const poll = item("c17-poll");
    const uncertain = screenOf({ ...poll, state: "uncertain", reason: { code: "uncertain", text: "Uncertain: check the session", at: "2026-11-07T22:19:40.000Z" } });
    expect(uncertain.bar).toEqual({ type: "settled", line: "Uncertain: check the session", toSession: true });
    const actions: BarActions = { ...made.actions, sessionChat: () => void done.push("sessionChat") };
    const drawn = barOf(uncertain, actions);
    expect(ids(drawn)).toEqual(["bar", "bar-line", "bar-pane", "bar-session-chat"]);
    const pane = byTestId(drawn, "bar-pane"), chat = byTestId(drawn, "bar-session-chat");
    expect([textOf(pane), pane.props.class, textOf(chat), chat.props.class, pane.props.disabled, chat.props.disabled])
      .toEqual(["Terminal view", "btn btn--quiet", "Chat with the session", "btn btn--quiet", undefined, undefined]);
    press(pane); press(chat);
    expect(done).toEqual(["pane", "sessionChat"]);
    // Chat with the session starts an opening, and waits while the screen's controls do; the Terminal view is a look, and does not.
    const busy = barOf(uncertain, actions, { busy: true });
    expect([byTestId(busy, "bar-pane").props.disabled, byTestId(busy, "bar-session-chat").props.disabled, byTestId(busy, "bar-session-chat").props["aria-busy"]]).toEqual([undefined, true, "true"]);
    // Each is drawn only where the screen hands its press: a chat's pinned panel and a detail's hand no chat of the session, and an item no session asks has no pane.
    expect([ids(barOf(uncertain, made.actions)), ids(barOf(uncertain, { ...actions, pane: null })), ids(barOf(uncertain, { ...made.actions, pane: null }))])
      .toEqual([["bar", "bar-line", "bar-pane"], ["bar", "bar-line", "bar-session-chat"], ["bar", "bar-line"]]);
    expect(all(barOf(uncertain, { ...made.actions, pane: null }), (el) => el.props.class === "item-escapes")).toEqual([]);
    // No other settled line has them, whatever the screen hands: an item read again.
    expect(ids(barOf(screenOf({ ...poll, marks: { ...poll.marks, rereading: true } }), actions))).toEqual(["bar", "bar-line"]);
    // The item's screen hands the menu's act, for an item a session asks.
    expect(readText("src/ui/item/ItemScreen.tsx"))
      .toContain("...(screen === null || paneSession(screen.item) === null ? {} : { sessionChat: () => void during(() => chatWithSession(screen.item)) }),");
  });

  // John's word of 2026-12-03, from his phone: "If I see an option presented to me on the screen, what I see should
  // never ever change until I've answered or moved on." An item whose bar offered options on its screen and offers
  // none now by no press of his there, answered at its terminal, read again, changed: the bar he saw is kept in its
  // place and drawn (`kept.seen`), every control of it disabled where it stood with the words it had and out of
  // reach, and the panel draws nothing over it. What the item's bar is now is the screen's to draw, over its own
  // head, in a part of no height (`item-was`), so that no option moves and none is under it.
  it("theBarHeSawIsKeptSeenAndInertWhenTheItemOffersItNoLongerByNoPressOfHis", () => {
    const made = recorder(), done = made.done, actions = { ...made.actions, next: null };
    const poll = item("c17-poll");
    const before = screenOf(poll);
    const after = screenOf({ ...poll, stream: null, reason: { code: "answered", text: "Answered 1 \u00B7 4 s", at: "2026-11-07T22:20:06.000Z" } });
    const held = expand(Panel({ screen: after, armedKey: null, contextOffered: false, contextFront: false, busy: false, collapsed: null, actions, headed: true,
      kept: { bar: before.bar, armedKey: null, offlineLine: null, seen: true } }));
    const wrapper = byTestId(held, "panel-kept"), parts = wrapper.children as El[];
    expect([wrapper.props["data-seen"], parts.filter((part) => typeof part === "object" && part !== null).map((part) => [part.props.class, part.props["aria-hidden"], part.props.inert])])
      .toEqual(["true", [["panel-kept-bar", "true", true]]]);
    // Option for option the bar he saw, with its words, each disabled; and the item's own line is no part of the panel.
    const own = withId(expand(Panel({ screen: before, armedKey: null, contextOffered: false, contextFront: false, busy: false, collapsed: null, actions, headed: true })), "option");
    const keptOptions = withId(held, "option");
    expect(keptOptions.map((el) => [el.props["data-key"], textOf(el), el.props.disabled])).toEqual(own.map((el) => [el.props["data-key"], textOf(el), true]));
    expect(ids(held).filter((id) => id === "bar-line" || id === "bar-next" || id === "bar-changed")).toEqual([]);
    for (const el of keptOptions) press(el);
    expect(done).toEqual([]);
    // A bar kept under his own act says nothing of it, and is not shown.
    const his = byTestId(expand(Panel({ screen: after, armedKey: null, contextOffered: false, contextFront: false, busy: false, collapsed: null, actions, headed: true,
      kept: { bar: before.bar, armedKey: null, offlineLine: null, seen: false } })), "panel-kept");
    expect(his.props["data-seen"]).toBeUndefined();
    // The screen draws what the bar is now over its head, only for such a bar, with its own hands: Next and Show new version are his to press there.
    const text = readText("src/ui/item/ItemScreen.tsx");
    expect(text).toContain('{screen !== null && kept !== null && kept.seen && (\n        <div key="was" class="item-was" data-testid="item-was">\n          <AnswerBar bar={overTheHead(screen.bar)} itemId={screen.item.id} '
      + "offlineLine={screen.offlineLine} armedKey={null} contextOffered={false} contextFront={false} busy={holds}\n            actions={actions} />");
    // It stands directly under the screen's own bar, before everything else of the screen: what is pinned, the title and its lines, the panel, and what scrolls.
    const at = text.indexOf('class="item-was"');
    expect([at > text.indexOf("<ItemBar position="), at < text.indexOf("{props.pinned}\n"), at < text.indexOf('<Context part="top"')]).toEqual([true, true, true]);
    // The sheet: the part has no height, and its bar is laid over what is under it and takes no room.
    const sheet = rules(readText("src/styles/item.css")).filter((rule) => /\.item-was/.test(rule.selector)).map((rule) => [rule.selector, rule.decls]);
    expect(sheet.slice(0, 2)).toEqual([
      ['.item[data-context-behind="true"] > .item-was', { "grid-area": "2 / 1", "align-self": "start" }],
      [".item-was", { "position": "relative", "flex": "none", "height": "0", "z-index": "var(--z-bar)" }],
    ]);
    expect([sheet[2]?.[0], (sheet[2]?.[1] as Record<string, string>)["position"], (sheet[2]?.[1] as Record<string, string>)["top"]]).toEqual([".item-was > .item-bar", "absolute", "0"]);
  });

  // Until J223 (the owner's word of 2026-12-14) a form's step he answered stood on its screen until its next step came, and
  // the line over its kept options offered no Next for those seconds (`KeptBar.step`, the browser run of 2026-12-03). Now a
  // form's question leaves the screen at his answer like any other, and no step stands in flight: the line over a kept
  // bar offers Next on a form as on any item whose bar is kept, one a sheet's Send is out for.
  it("theLineOverAKeptBarOffersNextOnAFormAsOnAnyItem", () => {
    const made = recorder();
    const nexts = (poll: Item): number => {
      const before = screenOf(poll);
      const after = screenOf({ ...poll, stream: null, reason: { code: "answered", text: "Answered 1 \u00B7 4 s", at: "2026-11-07T22:20:06.000Z" } });
      expect(after.bar.type).toBe("resolved");
      return withId(expand(Panel({ screen: after, armedKey: null, contextOffered: false, contextFront: false, busy: false, collapsed: null,
        actions: made.actions, headed: true, kept: { bar: before.bar, armedKey: null, offlineLine: null, seen: false } })), "bar-next").length;
    };
    expect(made.actions.next).not.toBeNull();
    expect([nexts(item("c17-poll", { form: { step: 1, steps: 3, review: false, questions: null } })), nexts(item("c17-poll"))]).toEqual([1, 1]);
  });

  // J90 (C8.21): the notice of an answer that was not delivered draws the
  // question's words and the answer over its two acts, Try again filled and
  // Answer differently beside it, with Next as a plain button; with no copy
  // of the question it draws the answer's key alone; and a screen that hands
  // it no act for them draws neither button.
  it("theNoticeOfAnAnswerNotDeliveredDrawsItsQuestionItsAnswerAndItsTwoActs", () => {
    const { done, actions } = recorder();
    const poll = item("c17-poll"), option = poll.options![0]!;
    const notice = item("notice-stall", { notice_action: "undelivered", about: { item_id: poll.id, key: option.key } });
    const on = (about: Item | null): ShownScreen => shownScreen({ item: notice, version: notice, nowMs: T0, timeZone: "UTC", size: "standard", local: NO_MARKS, offline: false, about });
    const acts = { ...actions, redeliver: (act: "redeliver" | "reanswer"): void => void done.push(act) };
    const drawn = barOf(on(poll), acts);
    expect(ids(drawn)).toEqual(["bar", "bar-undelivered", "bar-undelivered-question", "bar-undelivered-answer", "bar-redeliver", "bar-reanswer", "bar-next"]);
    expect([textOf(byTestId(drawn, "bar-undelivered-question")), textOf(byTestId(drawn, "bar-undelivered-answer"))]).toEqual([poll.ask, "Your answer: " + option.key + " \u00B7 " + String(option.label)]);
    expect(["bar-redeliver", "bar-reanswer", "bar-next"].map((id) => [textOf(byTestId(drawn, id)), byTestId(drawn, id).props.class])).toEqual([
      ["Try again", "btn btn--primary"], ["Answer differently", "btn btn--quiet"], ["Next", "btn btn--quiet"]]);
    for (const id of ["bar-redeliver", "bar-reanswer", "bar-next"]) press(byTestId(drawn, id));
    expect(done).toEqual(["redeliver", "reanswer", "next"]);
    // Without the question's copy: the answer by its key, and the same acts.
    const bare = barOf(on(null), acts);
    expect([ids(bare), textOf(byTestId(bare, "bar-undelivered-answer"))]).toEqual([["bar", "bar-undelivered", "bar-undelivered-answer", "bar-redeliver", "bar-reanswer", "bar-next"],
      "Your answer: " + option.key]);
    // A screen that hands the bar no act draws neither, and Next is the bar's filled button again.
    const handless = barOf(on(poll), actions);
    expect([ids(handless), byTestId(handless, "bar-next").props.class]).toEqual([["bar", "bar-undelivered", "bar-undelivered-question", "bar-undelivered-answer", "bar-next"], "btn btn--primary"]);
  });

  // The chat plan's Task 17 (row X5): the bar draws what it is handed, for a
  // screen that offers less. With no hand for Next a resolved bar is its line
  // alone, and a notice's has no Next; with none for Not a question a bar
  // that needs the pane has the Pane alone.
  it("aBarHandedNoNextAndNoNotAQuestionDrawsNeither", () => {
    const { actions } = recorder();
    const poll = item("c17-poll");
    const reason = { code: "answered_in_pane", text: "Answered in the pane: 2", at: "2026-11-07T22:20:06.000Z" };
    const resolved = barOf(screenOf({ ...poll, stream: null, reason }), { ...actions, next: null });
    expect([ids(resolved), textOf(byTestId(resolved, "bar-line")), all(resolved, (el) => el.props.class === "item-escapes")]).toEqual([["bar", "bar-line"], "Answered in the pane: 2", []]);
    expect(ids(barOf(screenOf(item("notice-stall")), { ...actions, next: null }))).toEqual(["bar"]);
    const pane = barOf(screenOf(item("d3-permission")), { ...actions, notAQuestion: null });
    expect(ids(pane)).toEqual(["bar", "bar-reason", "bar-pane"]);
    expect(ids(barOf(screenOf(item("d3-permission")), { ...actions, notAQuestion: null, pane: null }))).toEqual(["bar", "bar-reason"]);
  });
});

describe("the frame's place for the item (3.2)", () => {
  // The item's screen is the detail's whole: the frame draws no bar and no
  // scroller of its own there, and hands the screen what it pins in the one
  // pane under 700, and nothing beside a list, which has it.
  it("theFrameGivesTheItemsScreenTheDetailWholeAndWhatItPinsUnder700", () => {
    const clock = new TestClock();
    const notices = new NoticeBoard({ setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
    const line = h("div", { "data-testid": "freshness" });
    const handed: unknown[] = [];
    const screen = (pinned: unknown): unknown => {
      handed.push(pinned);
      return h("div", { "class": "item", "data-testid": "item" }, pinned as never);
    };
    const frame = (layout: "one" | "two" | "three", name: "item" | "stream"): El[] => expand(Frame({ notices, layout,
      route: name === "item" ? { name, tag: "0123456789abcdef" } : { name }, freshness: line, item: screen as never })) as El[];
    const one = frame("one", "item");
    expect(one.map((pane) => [pane.tag, pane.props.class, pane.props["data-testid"], (pane.children as El[]).map((el) => el.props["data-testid"])])).toEqual([
      ["section", "col col--detail", "detail", ["item"]]]);
    // In one column no room for the freshness line is among them (J116): the item's bar has the line's dot and word.
    expect((byTestId(one, "item").children as El[]).map((el) => el.props.class ?? el.props["data-testid"])).toEqual(["laid-over", "foot-band"]);
    expect(withId(one, "stream-title")).toEqual([]);
    for (const layout of ["two", "three"] as const) {
      const wide = frame(layout, "item");
      expect((byTestId(wide, "detail").children as El[]).map((el) => el.props["data-testid"]), layout).toEqual(["item"]);
      // Beside a list the screen is handed the foot band alone, which holds the notice.
      expect((byTestId(wide, "item").children as El[]).map((el) => el.props.class), layout).toEqual(["foot-band"]);
      expect((byTestId(wide, "foot-band").children as El[]).map((el) => el.props.class), layout).toEqual(["notice"]);
      // The list keeps its heading and the freshness line.
      expect((byTestId(wide, "list").children as El[]).map((el) => el.props.class ?? el.props["data-testid"]), layout).toEqual(["bar", "freshness", "scroll scroll--last"]);
    }
    expect(handed).toHaveLength(3);
    // On any other route the screen is not drawn, and with none handed over the detail is the frame's own pane.
    expect(withId(frame("two", "stream"), "item")).toEqual([]);
    for (const none of [false, null, undefined] as const) {
      const plain = expand(Frame({ notices, layout: "two", route: { name: "item", tag: "0123456789abcdef" }, freshness: line, item: none })) as El[];
      expect((byTestId(plain, "detail").children as El[]).map((el) => el.props.class), String(none)).toEqual(["bar", "scroll", "foot-band"]);
    }
  });

  // A change of layout keeps the screen that has the detail whole (the native
  // runbooks' rows D.22 and L.10, which aResizeAcrossTheLayoutsKeepsTheScreen
  // of e2e/parity.spec.ts runs in a browser). In one pane the frame draws
  // that pane alone, and beside a list it is the third of four places, two of
  // which hold nothing at a width of two panes. Preact gives a child that has
  // no key the empty place of its own index and makes it anew, and looks for
  // a child that has a key wherever it stood: so the pane has one key in
  // every layout, and no other child of the frame has it. An item's screen
  // made anew drops the sheet that stood over it.
  //
  // The whole-branch review's U2 (the fix wave's Task 55): the list's pane
  // and the frame's own detail pane are places of the same kind, and each
  // has a key of its own in every layout it is drawn in, which no other
  // child of the frame has. Without one the list's pane was made anew
  // whenever the window went from two panes to one, and took the sidebar's
  // place, or lost its own to it, between three panes and one: the stream's
  // picks under Select and its open sheet went, the History dropped its
  // search with the words typed, and Settings a half-typed quick reply.
  it("theWholePaneIsOneKeyedElementInEveryLayout", () => {
    const clock = new TestClock();
    const notices = new NoticeBoard({ setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
    const line = h("div", { "data-testid": "freshness" });
    const screen = (): ComponentChildren => h("div", { "data-testid": "whole" });
    // The frame's own children: a fragment without a key is its children, as Preact reads what a component returns.
    const childrenOf = (drawn: VNode): VNode[] => {
      const held: unknown = (drawn.props as { children?: unknown }).children;
      const members: unknown[] = drawn.type === Fragment && (drawn.key === null || drawn.key === undefined) ? (Array.isArray(held) ? held : [held]) : [drawn];
      return members.filter((member): member is VNode => isValidElement(member));
    };
    const wholes: readonly (readonly [string, Route, object])[] = [
      ["an item's screen", { name: "item", tag: "0123456789abcdef" }, { item: screen }],
      ["a side screen over the stream", { name: "stream" }, { side: screen }],
      ["a side screen over the Fleet", { name: "fleet" }, { side: screen }],
      ["the review over Health", { name: "health" }, { review: screen }],
    ];
    for (const [what, route, more] of wholes) {
      const keys = (["three", "two", "one"] as const).map((layout) => {
        const children = childrenOf(Frame({ notices, layout, route, freshness: line, ...more }));
        const panes = children.filter((child) => child.type === "section" && (child.props as { "data-testid"?: unknown })["data-testid"] === "detail");
        expect(panes.length, what + ", " + layout + ": one whole pane among the frame's children").toBe(1);
        const key: unknown = panes[0]?.key;
        expect(children.filter((child) => child.key === key).length, what + ", " + layout + ": the key is the pane's alone").toBe(1);
        return key;
      });
      expect(keys, what).toEqual(["detail", "detail", "detail"]);
    }
    // The frame's own children that are a pane of the test id `testid`, each with its key, at `route` in `layout`.
    const panesOf = (layout: "three" | "two" | "one", route: Route, more: object, testid: string): { key: unknown; alone: boolean }[] => {
      const children = childrenOf(Frame({ notices, layout, route, freshness: line, ...more }));
      return children.filter((child) => (child.props as { testid?: unknown; "data-testid"?: unknown }).testid === testid
        || (child.props as { "data-testid"?: unknown })["data-testid"] === testid)
        .map((pane) => ({ key: pane.key, alone: children.filter((child) => child.key === pane.key).length === 1 }));
    };
    // The list's pane: one key wherever it is drawn. Beside a detail it is drawn on every route; in one pane, on the routes whose screen stands in the list.
    const lists: readonly (readonly [string, Route, readonly ("three" | "two" | "one")[]])[] = [
      ["the stream", { name: "stream" }, ["three", "two", "one"]], ["the Fleet", { name: "fleet" }, ["three", "two", "one"]],
      ["the History", { name: "history" }, ["three", "two", "one"]], ["an item beside the stream", { name: "item", tag: "0123456789abcdef" }, ["three", "two"]],
      ["Health", { name: "health" }, ["three", "two"]], ["Settings", { name: "settings" }, ["three", "two"]],
    ];
    for (const [what, route, layouts] of lists) {
      for (const layout of layouts) expect(panesOf(layout, route, {}, "list"), what + ", " + layout).toEqual([{ key: "list", alone: true }]);
    }
    for (const route of [{ name: "item", tag: "0123456789abcdef" }, { name: "health" }, { name: "settings" }] as const) {
      expect(panesOf("one", route, {}, "list"), route.name + ": in one pane the detail stands alone").toEqual([]);
    }
    // The frame's own detail pane: one key wherever it is drawn, and another than the whole pane's, which is another element.
    const owns: readonly (readonly [string, Route, readonly ("three" | "two" | "one")[]])[] = [
      ["Health", { name: "health" }, ["three", "two", "one"]], ["Settings", { name: "settings" }, ["three", "two", "one"]],
      ["the stream with no side screen", { name: "stream" }, ["three", "two"]], ["the History", { name: "history" }, ["three", "two"]],
    ];
    for (const [what, route, layouts] of owns) {
      for (const layout of layouts) expect(panesOf(layout, route, {}, "detail"), what + ", " + layout).toEqual([{ key: "own-detail", alone: true }]);
    }
    // The sidebar keeps no key: it is the first of the frame's places at three panes and is drawn nowhere else.
    expect(panesOf("three", { name: "stream" }, {}, "sidebar").map((pane) => pane.key)).toEqual([undefined]);
    // Inside a pane the scroller, which holds the screen, has a key too. What is pinned before it is a fragment in one layout and the
    // strip's room, a `div`, in another: a `div` without a key takes the place of any other such `div` among its siblings, so the room
    // took the scroller's, and the screen in the scroller was made anew, as the detail's own pane went from one pane to two.
    const scrollerKeys = (layout: "three" | "two" | "one", route: Route, testid: string): unknown[] => childrenOf(Frame({ notices, layout, route, freshness: line }))
      .filter((child) => typeof child.type === "function" && (child.props as { testid?: unknown }).testid === testid)
      .map((pane) => {
        const drawn = (pane.type as (props: unknown) => VNode)(pane.props);
        const parts = ((drawn.props as { children?: unknown }).children as unknown[]).filter((part): part is VNode => isValidElement(part));
        const scrollers = parts.filter((part) => part.type === "div" && String((part.props as { class?: unknown }).class).startsWith("scroll"));
        expect(scrollers.length, testid + ", " + layout + ": one scroller").toBe(1);
        expect(parts.filter((part) => part.key === scrollers[0]?.key).length, testid + ", " + layout + ": the key is the scroller's alone").toBe(1);
        return scrollers[0]?.key;
      });
    for (const layout of ["three", "two", "one"] as const) {
      expect(scrollerKeys(layout, { name: "settings" }, "detail"), "the detail's own pane, " + layout).toEqual(["scroll"]);
      expect(scrollerKeys(layout, { name: "history" }, "list"), "the list's pane, " + layout).toEqual(["scroll"]);
    }
  });

  // The policy the screen and the app's root keep, and their wiring, read
  // from their text: the model is made for the item of the tag its pass
  // began at, which is the route's as the pass begins (W7's Task 19),
  // one and no second, and closed with its screen; a tag that names none goes
  // back to the stream with its line; the history is written through
  // routes.ts alone; the title is the root's; and no Drop is sent from the
  // menu.
  it("theScreenResolvesItsTagMakesOneModelAndWritesNoHistoryOfItsOwn", () => {
    const text = readText("src/ui/item/ItemScreen.tsx");
    // The model of an item the session holds is made as the drawing is committed, before the browser paints it, and of any other tag once the cache or
    // hera has answered (John's word of 2026-12-02: made in an effect after the paint, it left a painted frame and more of the screen with no item).
    expect(text).toContain("  useLayoutEffect(() => {\n    let gone = false;\n    let made: ItemScreenModel | null = null;\n    const opens = (result: OpenResult): void => {");
    expect(text).toContain("    const held = session.heldTag(tag);\n    if (held !== null) opens(held);\n    else void session.resolveTag(tag).then(opens);");
    // The line of a link that opens nothing is core's (`linkLine`): hera's own where hera refused the link for its rate (W7's Task 14).
    expect(text).toContain("session.line.set(linkLine(result));");
    expect(text).not.toContain("L.offlineThatItemOpens");
    expect(text.match(/new ItemScreenModel\(/g)).toHaveLength(1);
    expect(text).toContain("made?.close();");
    for (const signal of ["session.stream.view.subscribe(refresh)", "session.local.subscribe(refresh)", "session.purges.subscribe(refresh)", "app.syncState.subscribe(refresh)",
      "session.synced.subscribe(refresh)", "session.changes.subscribe(refresh)", "window.setInterval(refresh, AGE_TICK_MS)"]) expect(text, signal).toContain(signal);
    // The line of a clear stream reads the time of a sync, and the model asks the session whether one ended on what the stream shows (W7's Task 15).
    expect(text).toContain("lastSyncedMs: () => app.connection.get().lastSyncedMs,");
    expect(text).not.toContain("lastHeardMs");
    // The way back is the root's, by what the entry's state holds (wayBack, held by routes.test.ts): the browser's Back, or the stream in the place of an entry that is the page's first.
    expect(text).toContain("const back = (): void => page.current.onBack();");
    expect(text).not.toMatch(/history\./);
    expect(readText("src/ui/App.tsx")).toContain('if (wayBack(entry.value) === "stream") toStream();\n    else history.back();');
    expect(readText("src/ui/App.tsx")).toContain("onBack={back} onGone={toStream}");
    expect(text).toContain('props.over({ v: 1, item_id: shownId, session_id: asking, view: "pane" })');
    // The asker's title leads where core says the item's header leads (detailAskedBy, held by detailScreens.test.ts), to its steward's detail or its session's, by the state
    // core makes for that screen (stateFor, held by screens.test.ts): for a session's item, its id and the word `session`, as before.
    expect(text).toContain("const asked = detailAskedBy(item, session.fleet);\n    return asked === null ? null : screenOf(asked);");
    expect(text).toContain("const opens = leads(screen.item);\n    if (opens !== null) props.over({ ...stateFor(opens) });");
    expect(text).not.toContain('view: "session"');
    expect(text).toContain("answer: (key, clicks) => void current?.tapOption(key, clicks),");
    // Chat about this is the model's, which shows a refusal's line: the screen holds no Chat of its own.
    expect(text).toContain("const held = await current.chatAboutThis();");
    expect(text).not.toMatch(/\.heldChat\(/);
    // Every chat the screen asks hera for is pushed by its one hand, whose push is core's to allow and to word (chatPush, held by canAct.test.ts): the state it gives,
    // of the item this screen shows then, with the session told of the held Chat whose Undo comes back here.
    expect(text.match(/\.push\(\{ name: "item"/g)).toHaveLength(1);
    expect(text).toContain("const pushChat = (itemId: string, chatId: string, chatTag: string, held: boolean): void => {\n"
      + "    const push = chatPush({ itemId, chatId, held, shownId: showing(), covered: sideScreenOf(page.current.state) !== null, shows: session.shows.get() });\n"
      + "    if (push === null) return;\n    session.heldChatPushed.set(push.pushed);\n    page.current.push({ name: \"item\", tag: chatTag }, push.state);");
    expect(text).toContain("const showing = (): string | null => (page.current.session === session ? model.value?.view.get().id ?? null : null);");
    expect(text.match(/heldChatPushed/g)).toHaveLength(1);
    // The three ways to a chat. Chat that types nothing and the menu's Chat with the session ask by the one opener of a chat asked from a list (W7's Task 25;
    // openChatFromList, held by openChat.test.ts), as the item's, with the session named for the second: it says the line where no chat comes, tells the session
    // of the Chat opened on the item and has the tag, and the chat is pushed unheld. The screen asks hera for no chat itself.
    expect(text).toContain("const opened = await openChatFromList(session, { item, sessionId });\n    if (opened.chatId !== null) pushChat(item.id, opened.chatId, opened.tag, false);");
    expect(text.match(/openChatFromList\(/g)).toHaveLength(1);
    expect(text).not.toMatch(/flow\.openChat\(|fleet\.openChat\(|startChat\(/);
    expect(text).toContain("void during(() => openChat(screen.item, null));");
    expect(text).toContain("const asking = paneSession(item);\n    if (asking !== null) await openChat(item, asking);");
    expect(text).toContain("case \"chat\": return void (screen === null ? undefined : during(() => chatWithSession(screen.item)));");
    // A held Chat (Chat about this, and a No, then chat that hera holds) is the model's and the sheet's: its chat is pushed held, with the session told of the Chat
    // opened on the item and the tag had of the session, once, here.
    expect(text).toContain("const showHeldChat = async (itemId: string, chatId: string): Promise<void> => {\n    void session.chatOpenedOn(itemId);\n"
      + "    const found = await session.tagOf(chatId);\n    if (found.tag === null) return session.line.set(found.line);\n    pushChat(itemId, chatId, found.tag, true);");
    expect([text.match(/chatOpenedOn\(/g), text.match(/tagOf\(/g), text.match(/pushChat\(/g)].map((found) => found?.length)).toEqual([1, 1, 2]);
    expect(text).toContain("if (held !== null && held.chatId !== null) await showHeldChat(screen.item.id, held.chatId);");
    expect(text).toContain("if (stillOpen && ended === \"sent\" && open.text.chatId !== null) await showHeldChat(open.itemId, open.text.chatId);");
    expect(text.match(/showHeldChat\(/g)).toHaveLength(2);
    expect(text).not.toMatch(/showChat\(/);
    // The item's own panel is never collapsed.
    // The item's own screen heads what scrolls with the question (Context.tsx), and says so to its panel, which draws none (the owner's ruling of 2026-11-30).
    // And it hands the panel the field of a typed answer, where it keeps one (J189; `field`, undefined for every other item).
    expect(text).toContain("busy={holds} collapsed={null} actions={actions} headed flows={paged} kept={kept} field={field} boxes={boxes} />");
    expect(text).not.toMatch(/pushState|replaceState|document\.title|keydown|style=|\.style\./);
    // A Drop is never sent from the menu: it waits for its confirmation.
    expect(text).not.toMatch(/\.drop\(/);
    // Copy id copies the id of the item in front, and says what became of the copy on the page's passing notice, by core's rule (copyId of app/copyId.ts; J62): the
    // screen hands it the port's write and makes no copy of its own.
    expect(text).toContain('case "copy": return void (shownId === null ? undefined : copyId(shownId, copyText, session.line));');
    expect(text).not.toContain("copyText(");
    const shell = readText("src/ui/App.tsx");
    expect(shell.match(/<ItemScreen /g)).toHaveLength(1);
    expect(shell).toContain("pushScreen(history, route.value, state);");
    // What a push comes to is core's to say (pushStep, held by routes.test.ts): the root writes the entry the step names, and stands at the route with the new pass it
    // names. A card's press is taken the same way, by the step core makes of it (toldStep; J64).
    expect(shell).toContain("const take = (step: { entry: boolean; newPass: boolean }, to: Route, state: JsonValue): void => {\n    if (step.entry) pushScreen(history, to, state);\n    stand(to, step.newPass);");
    expect(shell).toContain("const push = (to: Route, state: JsonValue): void => take(pushStep(route.value, to, state, inFront.value, entry.value), to, state);");
    // Which pass the item's screen walks is core's too (passAt, held by routes.test.ts; W7's Task 19): the root keeps the tag the pass began at and the count of
    // passes, and asks at every change of the route but the pass's own move.
    expect(shell).toContain("const walked = useSignal<PassAt>(passAt({ tag: null, count: 0 }, route.peek(), route.peek(), false));");
    expect(shell).toContain("walked.value = passAt(walked.value, route.value, to, newPass);\n    route.value = to;\n    entry.value = cleanHistoryState(history.state);");
    expect(shell.match(/passAt\(/g)).toHaveLength(2);
    expect(shell).toContain("  const beganTag = walked.value.tag;\n");
    expect(shell).toContain("  const passCount = walked.value.count;\n");
    // Between the two stands the clearing of the pane at an empty Inbox (58b301de): beside the list only, on an item's route, once the Inbox lists
    // nothing and no write of his is on its way; after a wait, and not from under what he is writing; by the way to the stream's own route. A
    // form's item is cleared too, and waits longer: its step waits up to 15 s on its own screen for its next one (screenModel's `#endStep`), so it
    // is given 16 s. Until 5b163848 a form was left alone for good, and one he answered from its row while the pane showed it stood there over an
    // empty Inbox (John, 2026-12-03: "I'm still seeing an entry on the right even when the Inbox has nothing left in it to click on").
    // What empties is the list as it shows (the view's `showing`, under his filter), not the whole count that the title and the badge keep: under a
    // filter that hides every row the pane is cleared as at an empty Inbox.
    expect(shell).toContain("const streamShowing = session === null ? null : signalOf(session.stream.view).value.showing;");
    expect(shell).toContain("if (session === null || onItsWay === null || layout.value === \"one\" || route.value.name !== \"item\" || streamShowing !== 0) return undefined;\n"
      + "    if (!under.had || under.unsent) return undefined;\n");
    // With nothing in front, his own act having ended the pass on the Inbox's last row, the pane is the stream's at once, before any wait and
    // whatever is on its way (J206, John's word of 2026-12-09: "I never want to be held waiting while transmission is going on"): the check
    // stands before the one for a write on its way, and it sets no timer.
    expect(shell).toContain("    if (frontId === null) {\n      toStream();\n      return undefined;\n    }\n");
    expect(shell.indexOf("    if (frontId === null) {\n      toStream();")).toBeLessThan(shell.indexOf("    if (onItsWay) return undefined;\n"));
    expect(shell.indexOf("    if (!under.had || under.unsent) return undefined;\n")).toBeLessThan(shell.indexOf("    if (frontId === null) {\n      toStream();"));
    // With a screen still in front, a write on its way is waited for, since it may be refused and its item given back to the pane; one that waits in the outbox is not, hera
    // being out of reach for as long as she is (the browser run of 2026-12-03: a chat stood beside an empty Inbox while one answer waited).
    // Whether one is on its way is read as one word, and the wait depends on that word and not on the marks, which are made anew at every try of an
    // answer that waits: the wait was begun again at each and never had its time.
    // And only while hera is in reach: out of reach, a write in its hold stays on its way for as long as she is, and so did the entry.
    expect(shell).toContain('const onItsWay = marksNow === null ? null : marksNow.sending.size > 0 && signalOf(app.syncState).value.name === "live";');
    expect(shell).toContain("    if (onItsWay) return undefined;\n");
    expect(shell).toContain("  }, [session, onItsWay, layout.value, route.value.name, streamShowing, frontId, awaitsStep, under.had, under.unsent, typing]);");
    // But for the pane that waits for a lone form's next question (the lead's ruling of 2026-12-14 on the review of J223's change, F2): the item's screen
    // says that it waits (the model's `view.awaits`), and the item's route is kept until it says that it waits no more. The check stands before the one
    // that gives the pane to the stream.
    expect(shell).toContain("    if (frontId === null && awaitsStep) return undefined;\n    if (frontId === null) {\n      toStream();");
    expect(shell).toContain("onAwaits={(awaits) => { stepAwaited.value = awaits; }}");
    expect(shell).not.toContain("marksNow.queued");
    // And his writing is a text field with the focus that holds something (viewport.ts's isWriting, held by viewport.test.ts): an empty composer
    // with the caret in it, as a sent message leaves it, holds the screen no more, nor does a ticked checkbox.
    // Nor is his writing the focus alone: a field that was taken from under his hands has none, and the watch of his typing says whether he types
    // still (core/app/typing.ts's typingStill, held by test/core/app/typing.test.ts; audit-53, Q4(b), 2026-12-18).
    expect(shell).toContain("const writing = isWriting(document.activeElement) || typing.typingStill();\n      if (writing) timer = setTimeout(clear, INBOX_ZERO_CLEAR_MS);");
    expect(shell).not.toMatch(/at instanceof HTML(TextArea|Input)Element/);
    // A form in front is cleared after the same time as any item (J223): until that word it was given 16 s, the time its step stood on its own screen.
    expect(shell).not.toContain("session.stored(frontId)?.form");
    expect(shell).toContain("const INBOX_ZERO_CLEAR_MS = 1_500;");
    expect(shell).not.toContain("INBOX_ZERO_FORM_CLEAR_MS");
    expect(shell).toContain("if (writing) timer = setTimeout(clear, INBOX_ZERO_CLEAR_MS);\n      else toStream();");
    expect(shell).toContain("timer = setTimeout(clear, INBOX_ZERO_CLEAR_MS);\n    return () => clearTimeout(timer);");
    expect([shell.match(/INBOX_ZERO_CLEAR_MS/g)?.length, shell.match(/INBOX_ZERO_FORM_CLEAR_MS/g)]).toEqual([3, null]);
    // And only where the Inbox listed something while the item in front stood: a screen opened at an empty Inbox, from the Read list, the Fleet
    // or a link, is not taken from him (in the browser: aScreenOpenedAtAnEmptyInboxStandsAndOneTheInboxEmptiedUnderIsCleared of e2e/item.spec.ts).
    // Whether the list emptied under the screen in front, and whether that screen is a chat he opened from an item and has not yet sent from, are
    // core's to say, drawing by drawing (core/app/emptied.ts, held by test/core/app/emptied.test.ts): the mark passes to the screen that takes the
    // front's place on the item's route, as to the chat that Chat about this pushes over the Inbox's last item, and that chat stands until his first
    // message in it is through (the lead's ruling of 2026-12-03). The root hands it the route, the front, what the list shows under his filter,
    // whether the entry was pushed over an item, the undo strip and whether a message waits for the chat in the outbox.
    expect(shell).toContain("  const emptied = useRef<EmptiedUnder | null>(null);\n  emptied.current ??= new EmptiedUnder();\n"
      + "  const stripNow = session === null ? null : signalOf(session.flow.strip).value;\n"
      + "  const under = emptied.current.drawn({\n"
      + "    onItemRoute: route.value.name === \"item\", id: frontId, showing: streamShowing, pushedOverAnItem: entry.value.from === \"item\", strip: stripNow,\n"
      + "    messageWaits: session !== null && frontId !== null && session.flow.messageWaitsFor(frontId),\n"
      + "  });");
    expect(shell).not.toContain("stoodOverRows");
    // The entry follows the pass: what it is owed and what it is replaced with are core's (passOwed and passStep), written by the one writer that replaces an entry,
    // and the route's tag follows with it, while the pass, and so the item's screen's model, stays.
    expect(shell).toContain("const owed = passOwed(route.value, entry.value, saidUnder(inFront.value, beganTag, passCount));");
    // The effect asks again what is owed, of the page as it stands when it runs, so that a screen pushed over the item since the drawing is not replaced.
    expect(shell).toContain("const owedNow = passOwed(route.value, entry.value, saidUnder(inFront.value, walked.value.tag, walked.value.count));\n    if (owedNow === null) return;\n"
      + "    const step = passStep(entry.value, owedNow);\n    replaceWithPath(history, step.path, step.state);\n    route.value = { name: \"item\", tag: owedNow.tag };\n"
      + "    entry.value = cleanHistoryState(history.state);\n  }, [owed?.tag, owed?.itemId]);");
    // The tag the pass began at, the count of passes and what the entry in front holds are handed to the item's screen as they stand (passCounted of ui/keys.ts, held by keys.test.ts).
    expect(shell).toContain("const handed = passCounted(passCount, entry.value);");
    expect(shell).toContain("tag={beganTag} pass={handed.pass} state={handed.state} hidden={covered.value}");
    expect(text).toContain("}, [app, session, tag, pass, now, timeZone, model]);");
    expect(shell).toContain('replaceWithPath(history, routePath({ name: "stream" }));');
    // Whether the item on screen is a Positron item, for the title, is core's judgement of the pass in front (positronInFront, held by routes.test.ts and keys.test.ts).
    expect(shell).toContain("const itemIsPositron = session !== null && positronInFront(route.value, saidUnder(inFront.value, beganTag, passCount), session.stream.rows, inFront.value);");
    expect(shell).toContain("entry.value = cleanHistoryState(history.state);");
  });

  // The Agenda look's stage 5: the item is one column of reading, and its
  // options are ruled lines with their keys in boxes. What the options'
  // lines are is base.css's (.panel-options; test/policy/sheets.test.ts);
  // the item's sheet has the key, the description beside the label where
  // the detail is wide, the Options block's rules, pane text with a bar at
  // its start and no frame, the header's even gaps and the bar's quiet count.
  it("theOptionsAreRuledLinesWithTheirKeysInBoxes", () => {
    const sheet = rules(readText("src/styles/item.css"));
    const of = (selector: string, media: string | null = null): Record<string, string> | undefined => sheet.find((rule) => rule.selector === selector && rule.media === media)?.decls;
    // The key: a box of one least width, in the mono face; the accent on its soft fill, and on the recommended option the accent's fill under that
    // fill's text colour, which with the star, in the accent's ink, is how that option is told. A risky option's key has no box and takes the
    // option's own colour, the danger's.
    expect(of(".item-option-key")).toEqual({ "flex": "none", "min-width": "1.5rem", "padding-inline": "var(--s-2)", "border-radius": "var(--r-1)",
      "font-family": "var(--font-mono)", "font-weight": "600", "text-align": "center" });
    expect(of(".item-option-head > .item-option-key")).toEqual({ "background-color": "var(--accent-soft)", "color": "var(--accent)" });
    expect(of(".btn:not(.btn--danger) .item-option-key")).toEqual({ "background-color": "var(--accent-soft)", "color": "var(--accent)" });
    expect(of(".btn.btn--primary .item-option-key")).toEqual({ "background-color": "var(--accent)", "color": "var(--on-accent)" });
    expect(of(".panel-options .item-option-mark")).toEqual({ "color": "var(--accent)" });
    const order = sheet.map((rule) => rule.selector);
    expect(order.indexOf(".btn.btn--primary .item-option-key")).toBeGreaterThan(order.indexOf(".btn:not(.btn--danger) .item-option-key"));
    expect(sheet.filter((rule) => rule.selector.includes(".btn--danger") && rule.selector.includes(".item-option-key") && !rule.selector.includes(":not(")).map((rule) => rule.selector)).toEqual([]);
    // In a detail of 34rem or more an option is one line, its description beside a label of one width; the rule is the pane's own, a container's.
    const WIDE = "@container detail (min-width: 34rem)";
    expect(of(".panel-options .item-option-text", WIDE)).toEqual({ "flex-direction": "row", "align-items": "baseline", "gap": "var(--s-4)" });
    expect(of(".panel-options .item-option-label:not(:last-child)", WIDE)).toEqual({ "flex": "0 0 12rem" });
    expect(of(".panel-options .item-option-detail", WIDE)).toEqual({ "flex": "1", "min-width": "0" });
    expect(sheet.filter((rule) => rule.media !== null).map((rule) => rule.media).filter((media, at, all) => all.indexOf(media) === at)).toEqual([WIDE]);
    // The Options block: ruled as the options are.
    expect(of(".item-option-list")).toEqual({ "margin-top": "var(--s-3)", "border-top": "1px solid var(--line)" });
    expect(of(".item-option-list > li")).toEqual({ "padding": "var(--s-3)", "border-bottom": "1px solid var(--line)" });
    // Pane text of the context: the pane's ground, a bar at its start, no frame and no corner.
    expect(of(".item-context pre")).toMatchObject({ "border": "0", "border-inline-start": "2px solid var(--line)", "border-radius": "0", "background-color": "var(--pane-bg)" });
    // The header's first line has even gaps: the asker's button brings no room at its sides, and none over or under it either: it keeps a
    // control's least height and its margins take back what that is taller than a line of the caption. And the bar's count is small and quiet.
    expect(of(".item-head-first > .btn")).toEqual({ "padding-inline": "0", "font-size": "inherit", "margin-block": "calc((var(--fs-meta) * var(--lh-ui) - var(--control-min)) / 2)" });
    expect(of(".item > .bar > .bar-title")).toEqual({ "font-size": "var(--fs-meta)", "font-weight": "400", "color": "var(--text-muted)" });
    // On a phone's item page (J116) the bar's parts stand a step closer, which is the room a count of three digits each side needs at 375 wide.
    expect(of('.app[data-pushed="true"] .item > .bar')).toEqual({ "gap": "var(--s-3)" });
    // A quiet act under the options is in the accent's ink, and has an option's own room at its sides: the first begins where the keys begin.
    expect(of(".item-escapes .btn--quiet")).toEqual({ "padding-inline": "var(--s-3)", "color": "var(--accent)" });
    expect(readText("src/styles/base.css")).toContain(":where(.panel-options) .btn {\n  padding: var(--s-3);");
    // The capture's label is no heavier than the text about it, and begins at the column's edge.
    expect(of(".item-capture > .btn")).toEqual({ "padding-inline": "0", "font-weight": "400" });
  });

  // The item's own sheet lays out and names no colour of its own: every
  // colour, size of type and corner in it is a token, and the context
  // standing behind its button is a state the root's attribute carries.
  it("theItemsSheetStandsOnTheTokens", () => {
    const sheet = rules(readText("src/styles/item.css"));
    expect(sheet.length).toBeGreaterThan(20);
    for (const rule of sheet)
      for (const [property, value] of Object.entries(rule.decls))
        if (/color$|^border(?:-top)?$|^background/.test(property)) expect(value, rule.selector + " { " + property + " }").toMatch(/^(?:0|(?:1px solid )?var\(--[a-z0-9-]+\))$/);
    expect(sheet.filter((rule) => rule.selector.includes("data-context")).map((rule) => rule.selector)).toEqual([
      '.item[data-context-behind="true"] > .item-top', '.item:not([data-context-behind="true"]) > .panel', ':root[data-keyboard="open"] .item:not([data-context-behind="true"]) > .panel', '.item[data-context-behind="true"]', '.item[data-context-behind="true"] > .bar', '.item[data-context-behind="true"] > .freshness-room',
      '.item[data-context-behind="true"] > .item-scroll', '.item[data-context-behind="true"] > .panel',
      '.item[data-context-behind="true"] > .laid-over', '.item[data-context-behind="true"] > .foot-band', '.item[data-context-behind="true"] > .item-was',
      '.item[data-context-front="true"] > .panel > :not(.item-bar):not(.panel-kept)', '.item[data-context-front="true"] > .panel .item-bar > :not(.item-escapes)']);
    // What scrolls keeps its scroll to itself, the way it scrolls: up and down, or both ways, both; sideways alone, sideways alone, since a
    // scroll up or down over it is then the screen's to take.
    const scrolls = (value: string | undefined): boolean => value === "auto" || value === "scroll";
    const scrollers = sheet.filter((one) => scrolls(one.decls["overflow-x"]) || scrolls(one.decls["overflow-y"]) || scrolls(one.decls.overflow));
    expect(scrollers.length).toBeGreaterThan(4);
    for (const rule of scrollers) {
      const sidewaysAlone = scrolls(rule.decls["overflow-x"]) && rule.decls["overflow-y"] === undefined && rule.decls.overflow === undefined;
      expect([rule.decls["overscroll-behavior"], rule.decls["overscroll-behavior-x"], rule.decls["overscroll-behavior-y"]], rule.selector)
        .toEqual(sidewaysAlone ? [undefined, "contain", undefined] : ["contain", undefined, undefined]);
    }
    expect(scrollers.filter((rule) => rule.decls["overscroll-behavior-x"] !== undefined).map((rule) => rule.selector)).toEqual([".item-context pre", ".item-context table"]);
  });

  // The coordinator's ruling Q29. With the context behind its button the
  // panel takes the item's pane and flows from its top, and the undo strip
  // stood in flow right above it: each step of the strip moved the question
  // and every option under the finger. The item's pane is then a grid whose
  // rows are named by what stands in them, and the strip's row is a room of
  // one height always, the strip at its tallest, which is the room the
  // list's scroller keeps at its foot for it under 700 (base.css): the strip
  // stands in that room and the panel's box never changes. With the context
  // in front nothing of this applies: the panel stands at the pane's foot.
  // Under 700 the frame pins the freshness line, the notice and a failed
  // pairing's line here too, over that panel (W7's Task 17): the line's room
  // has a row, and the part that holds the other two stands in the panel's
  // row, at its top, with no height, so that neither takes a row above the
  // panel. And the strip, in its room or in flow, stands over a freshness
  // line whose words wrap, in the layer of that line's room, which is under
  // the bar's and so under the menu that hangs from the bar.
  it("withTheContextBehindTheFootBandIsTheGridsLastRowUnderThePanel", () => {
    const sheet = readText("src/styles/item.css"), behind = '.item[data-context-behind="true"]';
    expect(rules(sheet).find((rule) => rule.selector === behind)?.decls).toEqual({
      "display": "grid", "grid-template-columns": "minmax(0, 1fr)", "grid-template-rows": "auto auto minmax(0, 1fr) auto" });
    const rowOf = (part: string): string | undefined => rules(sheet).find((rule) => rule.selector === behind + " > " + part)?.decls["grid-row"];
    expect([".bar", ".freshness-room", ".foot-band"].map(rowOf)).toEqual(["1", "2", "4"]);
    // The band gives its row no height of its own here: its height is the base's, one always (J95).
    expect(rules(sheet).find((rule) => rule.selector === behind + " > .foot-band")?.decls).toEqual({ "grid-row": "4" });
    // The panel and what is laid over it share the one cell, each by its row and its column: a part that named the row alone would be
    // placed in a column of its own beside the other.
    // And it brings no rule under itself there (J121 rules the panel off under itself): it reaches down to the band, whose own rule is the one under it, and two would stand as one heavier rule.
    expect(rules(sheet).find((rule) => rule.selector === behind + " > .panel")?.decls).toEqual({ "grid-area": "3 / 1", "min-height": "0", "overflow-y": "auto", "overscroll-behavior": "contain", "border-bottom": "0" });
    expect(decl(readText("src/styles/base.css"), ".foot-band", "border-top")).toBe("1px solid var(--line)");
    expect(rules(sheet).find((rule) => rule.selector === behind + " > .laid-over")?.decls).toEqual({ "grid-area": "3 / 1", "align-self": "start" });
    // No rule of the item's places a strip any more: the strip is the band's.
    expect(rules(sheet).filter((rule) => /\.strip(?![\w-])/.test(rule.selector)).map((rule) => rule.selector)).toEqual([]);
    expect([decl(readText("src/styles/base.css"), ".freshness-room", "z-index"), decl(readText("src/styles/base.css"), ".bar", "z-index")]).toEqual(["var(--z-sticky)", "var(--z-bar)"]);
    // No rule of the context in front names the band, the grid or a row: there the panel is the pane's last but the band, at its foot.
    for (const rule of rules(sheet).filter((one) => one.selector.includes("data-context-front")))
      expect(Object.keys(rule.decls), rule.selector).toEqual(["display"]);
  });
});

describe("the undo strip (S6.5, S6.6; 4.11)", () => {
  // A write held for 3 s from T0, as the flow's strip reads at the tap; and its outcome.
  const HELD: Strip = { text: "Answered 1 \u00B7 ares-pipeline \u00B7 Undo", undoable: true, tone: "neutral", target: "itm_01", untilMs: T0 + 3_000, holdId: "hold-1" };
  const OUTCOME: Strip = { text: "\u2713 Recorded", undoable: false, tone: "success", target: "itm_01", untilMs: T0 + 2_000, holdId: null };
  const drawn = (strip: Strip | null, bar: { left: number; whole: number } | null, onUndo: () => void = () => undefined): El => {
    const [region, ...more] = expand(StripRegion({ strip, bar, onUndo })) as El[];
    expect(more).toEqual([]);
    return region!;
  };

  // The region is there with no strip, and holds nothing, so that it takes no room and a reader hears each line that comes into it.
  // It listens for a finger's lifting, with a strip and without: a tap on its own ground is ended there (look/tapEnds.ts, tapTaken),
  // which a browser's own engine proves (e2e/stream.spec.ts, aPressAsTheHoldEndsReachesNoRow).
  it("theRegionIsInThePageWithNoStripAndHoldsNothing", () => {
    const empty = drawn(null, null);
    expect([empty.tag, empty.props, empty.children]).toEqual([
      "div", { "class": "strip", "role": "status", "data-testid": "strip", "onTouchEnd": tapTaken }, []]);
  });

  // While the write is held: the line without the Undo its template ends in, the Undo button, and under them the bar of the hold.
  it("aHeldWriteIsItsLineItsUndoAndTheBarOfTheHold", () => {
    const undone: string[] = [];
    const held = drawn(HELD, { left: 1_200, whole: 3_000 }, () => undone.push("undo"));
    expect(held.props).toEqual({
      "class": "strip", "role": "status", "data-testid": "strip", "data-tone": "neutral", "data-undoable": "true", "onTouchEnd": tapTaken });
    expect((held.children as El[]).map((child) => [child.tag, child.props.class, child.props["data-testid"]])).toEqual([
      ["p", "strip-line", "strip-line"], ["button", "btn", "strip-undo"], ["progress", undefined, undefined]]);
    const [line, undo, bar] = held.children as [El, El, El];
    expect([textOf(line), textOf(undo), undo.props.type, (undo.children[0] as El).props["data-icon"], bar.props]).toEqual([
      "Answered 1 \u00B7 ares-pipeline", "Undo", "button", "undo", { value: 1_200, max: 3_000 }]);
    press(undo);
    expect(undone).toEqual(["undo"]);
    // Before hera has said when the hold ends the bar stands whole, by the rule that says what it shows (holdBar), and the Undo stands all the same:
    // the strip is as tall at the tap as through the hold (John's word of 2026-12-02).
    const early: Strip = { ...HELD, untilMs: null, holdId: null };
    const atTheTap = drawn(early, holdBar(early, 3_000, T0)).children as El[];
    expect([atTheTap.map((child) => child.tag), atTheTap[2]?.props]).toEqual([["p", "button", "progress"], { value: 3_000, max: 3_000 }]);
  });

  // John's word of 2026-12-02 (the page flickers as he presses its buttons). A line that followed the strip's Undo with no break, the write's own once
  // its hold has ended and the outcome after it, is drawn where it stood beside the Undo: the region says so, and the Undo's place stands in it, hidden
  // from a reader of the page. A strip with its Undo, an empty region and a line that followed none say nothing of it.
  it("aLineThatFollowedTheUndoStandsWhereItStoodBesideIt", () => {
    const KEPT: Strip = { ...HELD, text: "Answered 1 \u00B7 ares-pipeline", undoable: false, untilMs: T0 + 13_000, holdId: null };
    const region = (strip: Strip | null, kept: boolean): El => (expand(StripRegion({ strip, bar: null, onUndo: () => undefined, kept })) as [El])[0];
    for (const strip of [KEPT, OUTCOME]) {
      const followed = region(strip, true);
      expect([followed.props["data-kept"], textOf(followed.children[0] as El)]).toEqual(["true", strip.text]);
      expect((followed.children as El[]).map((child) => [child.tag, child.props.class, child.props["aria-hidden"]])).toEqual([["p", "strip-line", undefined], ["span", "strip-undo-place", "true"]]);
    }
    for (const [strip, kept] of [[HELD, true], [null, true], [OUTCOME, false], [KEPT, false]] as const) {
      const plain = region(strip, kept);
      expect([plain.props["data-kept"], (plain.children as El[]).some((child) => child.props.class === "strip-undo-place")]).toEqual([undefined, false]);
    }
    // The screen hands the region what core's place says of the line.
    expect(readText("src/ui/item/Strip.tsx")).toContain("holding={stripHolds(place.current, read)} kept={place.current.followed} />;");
  });

  // The residual round's C7. An Undo that did not reach hera, or that hera
  // refused for itself, leaves the hold standing, and the flow's strip then
  // offers the Undo again under the line that says why, `Offline` or hera's
  // own, with the hold's id and its due time (answerFlow.ts, offerUndoAgain).
  // It is drawn as any held write: the line as it stands, the Undo, and the
  // bar of that hold, what is left until it is due.
  it("anUndoOfferedAgainIsItsLineItsUndoAndTheBarOfItsHold", () => {
    for (const text of ["Offline", "Too many requests: wait 1 s."]) {
      const again: Strip = { text, undoable: true, tone: "neutral", target: "itm_01", untilMs: T0 + 3_000, holdId: "hold-1" };
      const bar = holdBar(again, 3_000, T0 + 1_800);
      expect(bar, text).toEqual({ left: 1_200, whole: 3_000 });
      const undone: string[] = [];
      const region = drawn(again, bar, () => undone.push("undo"));
      expect([region.props["data-tone"], region.props["data-undoable"]], text).toEqual(["neutral", "true"]);
      const [line, undo, progress] = region.children as [El, El, El];
      expect((region.children as El[]).map((child) => child.props["data-testid"] ?? child.tag), text).toEqual(["strip-line", "strip-undo", "progress"]);
      expect([textOf(line), textOf(undo), undo.props.disabled, progress.props], text).toEqual([text, "Undo", undefined, { value: 1_200, max: 3_000 }]);
      press(undo);
      expect(undone, text).toEqual(["undo"]);
    }
  });

  // An outcome, and a refusal: the line as it stands, in its tone, with no Undo and no bar.
  it("anOutcomeIsItsLineAloneInItsTone", () => {
    const outcome = drawn(OUTCOME, null);
    expect([outcome.props["data-tone"], "data-undoable" in outcome.props, ids([outcome]), textOf(outcome)]).toEqual(["success", false, ["strip", "strip-line"], "\u2713 Recorded"]);
    const refused = drawn({ ...OUTCOME, text: "Item changed: look again.", tone: "warning" }, null);
    expect([refused.props["data-tone"], textOf(refused)]).toEqual(["warning", "Item changed: look again."]);
    // A line of hera's that holds the word but does not end in it is drawn whole.
    expect(textOf(drawn({ ...OUTCOME, text: "Too late to undo: already sent." }, null))).toBe("Too late to undo: already sent.");
  });

  // A finger lifted from the region, which came down on the region's own ground, its line or its bar: the touch is ended there, and no
  // click comes of it for a row under the strip (look/tapEnds.ts, tapTaken). One that came down on the Undo is the Undo's press and is left
  // alone; and so is one that can no longer be ended, a scroll's, whatever it came down on.
  it("aTapOnTheStripsOwnGroundEndsAtTheStrip", () => {
    expect(tapEnds(true, false)).toBe(true);
    expect(tapEnds(true, true)).toBe(false);
    expect([tapEnds(false, false), tapEnds(false, true)]).toEqual([false, false]);
  });

  // What the bar shows: what is left of the hold, of the hold's whole length, and nothing where there is no hold to count.
  it("theBarIsWhatIsLeftOfTheHold", () => {
    expect(holdBar(HELD, 3_000, T0)).toEqual({ left: 3_000, whole: 3_000 });
    expect(holdBar(HELD, 3_000, T0 + 1_800)).toEqual({ left: 1_200, whole: 3_000 });
    expect(holdBar(HELD, 3_000, T0 + 3_000)).toEqual({ left: 0, whole: 3_000 });
    expect(holdBar(HELD, 3_000, T0 + 9_000)).toEqual({ left: 0, whole: 3_000 });
    // A hold that ends later than the setting's length away, as under a clock that is off, is a whole bar and no more.
    expect(holdBar(HELD, 3_000, T0 - 5_000)).toEqual({ left: 3_000, whole: 3_000 });
    // From the tap until hera has named the hold, neither its id nor its end known, the bar stands whole: the strip has its height from its first drawing,
    // and does not grow by the bar's when hera's answer comes (John's word of 2026-12-02). A strip that offers no Undo has none then either.
    expect(holdBar({ ...HELD, untilMs: null, holdId: null }, 3_000, T0 + 1_800)).toEqual({ left: 3_000, whole: 3_000 });
    expect([holdBar({ ...OUTCOME, untilMs: null, holdId: null }, 3_000, T0), holdBar({ ...HELD, untilMs: null, holdId: null }, 0, T0)]).toEqual([null, null]);
    for (const none of [holdBar(null, 3_000, T0), holdBar(OUTCOME, 3_000, T0), holdBar({ ...HELD, untilMs: null }, 3_000, T0), holdBar({ ...HELD, holdId: null }, 3_000, T0),
      holdBar(HELD, 0, T0)]) expect(none).toBeNull();
    // An answer queued while hera cannot be reached is no hold of hera's: its strip offers Undo for its own two seconds, and counts nothing down.
    const queued: Strip = { text: "Queued: sends when hera answers", undoable: true, tone: "neutral", target: "itm_01", untilMs: T0 + 2_000, holdId: null };
    expect(holdBar(queued, 3_000, T0)).toBeNull();
  });

  // The frame's place for it (3.2): under what is pinned in the one pane under 700, on every route; from 700 at the top of the detail column, and nowhere in the list.
  // In the frame's own detail pane, Settings' here, it stands inside its room, which is the pane's part (W5's fix wave, X13; test/ui/look.test.ts).
  it("theFramePlacesTheStripInTheFootBandOfTheOnePaneUnder700AndOfTheDetailFromThere", () => {
    const clock = new TestClock();
    const notices = new NoticeBoard({ setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
    const line = h("div", { "data-testid": "freshness" });
    const strip = h(StripRegion, { strip: null, bar: null, onUndo: () => undefined });
    const screen = (pinned: unknown): unknown => h("div", { "class": "item", "data-testid": "item" }, pinned as never);
    const frame = (layout: "one" | "two" | "three", name: "item" | "stream" | "settings" | "fleet"): El[] => expand(Frame({ notices, layout,
      route: name === "item" ? { name, tag: "0123456789abcdef" } : { name }, freshness: line, strip, item: screen as never })) as El[];
    const parts = (el: El): unknown[] => (el.children as El[]).map((child) => child.props.class ?? child.props["data-testid"]);
    const band = (drawn: El[]): unknown[] => parts(byTestId(drawn, "foot-band"));
    // Under 700: one pane, whose last part is the foot band (J95), after its scroller, which is the pane's last no more. The frame's own detail
    // pane has before it the freshness line's room and the part that is laid over the scroller; an item's screen that part alone (J116).
    expect(parts(byTestId(frame("one", "stream"), "list"))).toEqual(["bar", "freshness", "scroll", "foot-band"]);
    expect(parts(byTestId(frame("one", "fleet"), "list"))).toEqual(["bar", "freshness", "scroll", "foot-band"]);
    expect(parts(byTestId(frame("one", "settings"), "detail"))).toEqual(["bar", "freshness-room", "laid-over", "scroll", "foot-band"]);
    expect(parts(byTestId(frame("one", "item"), "item"))).toEqual(["laid-over", "foot-band"]);
    for (const layout of ["two", "three"] as const) {
      // From 700: the detail's, at its foot; an item's screen is handed the band alone. The list has none, and its scroller is its last part.
      for (const name of ["stream", "settings", "fleet"] as const) {
        expect(parts(byTestId(frame(layout, name), "detail")), layout + " " + name).toEqual(["bar", "scroll", "foot-band"]);
        expect(parts(byTestId(frame(layout, name), "list")), layout + " " + name).toEqual(["bar", "freshness", "scroll scroll--last"]);
      }
      expect(parts(byTestId(frame(layout, "item"), "item")), layout).toEqual(["foot-band"]);
      expect(parts(byTestId(frame(layout, "item"), "list")), layout).toEqual(["bar", "freshness", "scroll scroll--last"]);
    }
    // One band on every paired screen, whatever the layout and the route, and in it the page's one notice and its one strip, and nothing else.
    for (const layout of ["one", "two", "three"] as const)
      for (const name of ["stream", "item", "settings", "fleet"] as const) {
        const drawn = frame(layout, name);
        expect([withId(drawn, "foot-band").length, withId(drawn, "strip").length, withId(drawn, "stream-line").length], layout + " " + name).toEqual([1, 1, 1]);
        expect(band(drawn), layout + " " + name).toEqual(["notice", "strip"]);
      }
  });

  // The line that says an answer did not go (John's word of 2026-12-05): the danger's tone, the line, and the one control that opens the
  // answer's item, in the Undo's place and so with no room kept for an Undo beside it. While the line rests the control takes no press and is
  // drawn as ready, as a row's is in its settle time (J139: nothing dims); after, its press hands the item on.
  it("anAnswerThatDidNotGoIsItsLineInTheDangersToneAndTheOneControlThatOpensItsItem", () => {
    const NOT_SENT: Strip = { text: "Not sent \u00B7 Confirm \u00B7 dev-goal \u00B7 Too many requests: wait 1 s.", undoable: false, tone: "danger", target: "itm_01", untilMs: null,
      holdId: null, opens: "itm_01", sinceMs: T0 };
    const opened: string[] = [];
    const region = (rests: boolean, kept: boolean): El => (expand(StripRegion({ strip: NOT_SENT, bar: null, onUndo: () => undefined, onOpen: (id) => opened.push(id), rests, kept })) as [El])[0];
    for (const kept of [true, false]) {
      const stands = region(false, kept);
      expect([stands.props["data-tone"], stands.props["data-undoable"], stands.props["data-kept"]]).toEqual(["danger", undefined, undefined]);
      expect((stands.children as El[]).map((child) => [child.tag, child.props.class, child.props["data-testid"]])).toEqual([["p", "strip-line", "strip-line"], ["button", "btn", "strip-open"]]);
      const [line, open] = stands.children as [El, El];
      expect([textOf(line), textOf(open), open.props.disabled, open.props["data-settling"]]).toEqual([NOT_SENT.text, "Open", undefined, undefined]);
      press(open);
    }
    expect(opened).toEqual(["itm_01", "itm_01"]);
    const resting = region(true, true).children[1] as El;
    expect([resting.props.disabled, resting.props["aria-busy"], resting.props["data-settling"], resting.props["data-writing"]]).toEqual([true, "true", "true", undefined]);
    // The screen hands the region the flow's word on the rest, and draws again when it is over; the root opens the item and hears his acts.
    const screen = readText("src/ui/item/Strip.tsx");
    expect(screen).toContain("onOpen={onOpen} rests={stripRests(strip, read)}");
    expect(screen).toContain("const restMs = stripRestMs(strip, read);");
    const shell = readText("src/ui/App.tsx");
    expect(shell).toContain("const itemId = session?.flow.opened(now()) ?? null;");
    expect(shell).toContain("if (actedOffTheStrip(event.target, null)) session?.flow.acted(now());");
    expect(shell).toContain('document.addEventListener("click", clicked, true);');
    // The sheet: the bar and the line in the danger's colour.
    const sheet = readText("src/styles/base.css");
    expect([decl(sheet, '.strip[data-tone="danger"]', "border-inline-start-color"), decl(sheet, '.strip[data-tone="danger"] .strip-line', "color")]).toEqual(["var(--danger)", "var(--danger)"]);
  });

  // His act that ends such a line is a click or a key anywhere but on the strip; Tab and the modifiers are no act, by which he reaches the control.
  it("anActOffTheStripIsAClickOrAKeyThatIsNotOnItAndNoKeyThatOnlyMovesTheFocus", () => {
    const inStrip = { closest: (selector: string): unknown => (selector === ".strip" ? {} : null) } as unknown as EventTarget;
    const elsewhere = { closest: (): unknown => null } as unknown as EventTarget;
    const noElement = {} as unknown as EventTarget;
    expect([actedOffTheStrip(elsewhere, null), actedOffTheStrip(noElement, null), actedOffTheStrip(null, null), actedOffTheStrip(inStrip, null)]).toEqual([true, true, true, false]);
    expect(["1", "Enter", "Escape", "j", " "].map((key) => actedOffTheStrip(elsewhere, key))).toEqual([true, true, true, true, true]);
    expect(["Tab", "Shift", "Control", "Alt", "Meta"].map((key) => actedOffTheStrip(elsewhere, key))).toEqual([false, false, false, false, false]);
    expect(actedOffTheStrip(inStrip, "Enter"), "Return on the strip's own control is that control's press").toBe(false);
  });

  // How the root and the item's screen are joined to the strip, the keys, the cover and the size of type, read from their text: each line hands a
  // press, a key or a drawing to a piece that a case of its own runs, named beside it.
  it("theRootDrawsTheStripAndHandsTheItemsScreenItsKeysAndTheSizeOfType", () => {
    const shell = readText("src/ui/App.tsx");
    // One strip, on every paired screen, whose Undo is the undo of the item's screen where one stands and else of the screen in front (undoTaker, held by keys.test.ts), and the flow's own where no screen takes it.
    expect(shell.match(/<Strip /g)).toHaveLength(1);
    expect(shell).toContain("const strip = framed && <Strip session={session} now={now} onUndo={undo} onOpen={openNotSent} />;");
    expect(shell).toContain("const taker = undoTaker(itemKeys.current, inFrontNow()?.taker ?? null);");
    expect(shell).toContain('if (taker === null || !taker.act({ type: "undo" })) void session?.flow.undo();');
    // The item's screen takes the keys of its route, unless a sheet or a menu of the list beside it is open and none of its own is: which screen is in front is plain code (frontOf, held by keys.test.ts).
    expect(shell).toContain("keys={itemKeys} size={type.value}");
    // The cover's moment is the purge's: the session is told the page is hidden in the listener that covers the root.
    expect(shell).toContain('covered.value = document.visibilityState === "hidden";\n      if (covered.value) app.session.get()?.setVisible(false);');
    // The size of type is read off the root at the start and on a resize, and the root says it.
    expect(shell).toContain("type.value = typeSizeFor(parseFloat(getComputedStyle(document.documentElement).fontSize));");
    expect(shell).toContain("data-type={type.value}");
    const text = readText("src/ui/item/ItemScreen.tsx");
    // What the screen takes of its keys is plain code (itemScreenKey, held by keys.test.ts: under a screen pushed over the item, on a chat and with no model only Escape, which goes
    // back; while a write of the screen's own is under way no key that answers or marks read): the screen hands it what its drawing knows, and its hands.
    // Whether a screen covers the item is one judgement, of the entry's state as core reads it (sideScreenOf, held by screens.test.ts): a pane, a session's detail, a steward's
    // or a topic, the last two of which the state names by no word.
    expect(text).toContain("const covering = sideScreenOf(props.state);\n  const covered = covering !== null;");
    expect(text).not.toMatch(/state\.view/);
    // What it hands is plain code too (itemKeyState, held by keys.test.ts): the write of its own that is under way, and whether an answer is armed.
    expect(text).toContain("const stands = (): ItemKeyState => itemKeyState({ model: current !== null, covered, chat: view?.screen?.item.kind === \"chat\", busy: busy.value,\n"
      + "    armedKey: view?.armedKey ?? null });");
    expect(text).toContain("const onKey = (action: KeyAction): boolean => itemScreenKey(action, stands(), {");
    expect(text).not.toMatch(/itemKey\(|busy\.value \? undefined/);
    expect(text).toContain("keys.current = taker;");
    expect(text).toContain("if (keys.current === taker) keys.current = null;");
    expect(text).toContain("size: () => page.current.size,");
    // A key that answers, or marks read, is the model's, which refuses while its controls wait (screenModel.test.ts).
    expect(text).toContain("answer: (key) => void current?.key(key),");
    expect(text).toContain("markRead: () => void current?.markRead(false),");
    expect(text).toContain("undo: () => void current?.undo(),");
    // A key and a press are John's input alike, which the model is told of (touched, held by screenModel.test.ts; itemKey's input, by keys.test.ts).
    expect(text).toContain("input: () => current?.touched(),");
    expect(text).toContain("const touched = (): void => current?.touched();");
    expect(text).toContain("onPointerDown={touched}");
    // A screen pushed over the item covers it: the model is told, and takes no key and no write of its own screen's meanwhile (screenModel.test.ts, under a screen pushed
    // over the item). The screen hands it none either, by itemScreenKey above, and says of no answer that it is armed while it takes no key of its row.
    expect(text).toMatch(/useEffect\(\(\) => \{\n\s+current\?\.setCovered\(covered\);\n\s+\}, \[current, covered\]\);/);
    expect(text).toContain("taking.current = { onKey, armed: stands().armed };");
    expect(text).not.toMatch(/takesItsKeys|armedKey !==/);
    // Escape lets the box of his words or the note's editor go, then the model's armed answer, before it goes back (CC-236).
    expect(text).toContain("disarm: () => current?.shutOpened() === true || current?.disarm() === true,");
    // What stands over the item, its sheet and its menu, is core's record (item/over.ts, held by screenModel.test.ts): the screen makes one over the session's purges, asks it in
    // each drawing what stands over the view drawn, under a screen pushed over the item or the cover of a hidden page too, and draws that. It keeps no sheet and no menu of its
    // own, judges none, and hears no purge for them.
    expect(text).toContain("const over = useMemo(() => new ItemOver<HTMLElement>(session.purges), [session]);");
    expect(text).toContain("useEffect(() => () => over.gone(), [over]);");
    expect(text).toContain("void signalOf(over.changes).value;\n  const stood = over.drawn(view, covered || props.hidden);");
    expect(text).toContain("const open = stood.sheet;\n    if (open === null || current === null || screen === null) return null;");
    expect(text).toContain("const menuShown = stood.menu;");
    expect(text).not.toMatch(/sheetStands|useSignal<OpenSheet|menuOpen\.value|sheet\.value|purges\.subscribe\(\(\)/);
    expect(shell).toContain("state={handed.state} hidden={covered.value}");
    // The taker the listener finds is made of that record (takerOf, held by keys.test.ts and by the case above): the screen spells no sheetOpen. It is the detail's one taker
    // (detailTaker, held by keys.test.ts): while a chat's screen stands in this one's place, which puts itself where this screen handed it, the keys are that screen's.
    // It says nothing of a bare Return: from J221 to J255 it said whether one submitted the review of a form the model asks itself, and there is no review now.
    expect(text).toContain("const taker = detailTaker(takerOf(over, { armed: () => taking.current.armed, act: (action) => taking.current.onKey(action) }), () => chatKeys.current);");
    expect(text).not.toMatch(/reviewSubmits|submitting\.current/);
    expect(text).toContain("const chatKeys = useRef<ChatTaker | null>(null);");
    expect(text.match(/chatKeys/g)).toHaveLength(3);
    // The chat goes on through this screen's pass, late where hera's answer and not his press takes it on.
    expect(text).toContain("onBack={back} onNext={(late) => current?.goOnFrom(screen.item.id, late === true)} onPane={pane} pinned={props.pinned} keys={chatKeys} />;");
    expect(text).not.toContain("sheetOpen");
    // Escape shuts what the record holds. A sheet's send key is the open and drawn sheet's Send, the one its Send button calls; no sheet hears a key of its own, or the field's press would send twice.
    expect(text).toContain("shut: () => over.shut(),");
    expect(text).toMatch(/send: \(\) => \{\n\s+const standing = over\.standing;\n\s+if \(standing !== null\) return send\(standing, "keyboard"\);\n/);
    // With no sheet, the send key made on a box of a choice of several is the Submit of its boxes, where Submit takes a press (CC-179).
    expect(text).toContain('if (!livesBoxes || boxes === undefined || boxes.checked.length === 0 || holds !== false || stood.menu) return false;\n      void current?.submitChecked("keyboard");');
    expect(text.match(/onSend=\{\(\) => void send\(open\)\}|onSend=\{\(path\) => void send\(open, path\)\}/g)).toHaveLength(2);
    expect(text.match(/void afterText\(which, textOut\(which\), which\.text\.send\(\)\);|void sendLetter\(which\);/g)).toHaveLength(2);
    // The model is told of a text sheet's Send before the sheet makes it, where the sheet will send, and of a Send that came to nothing held (John's word of
    // 2026-12-02; screenModel.test.ts holds what each does).
    expect(text).toContain("if (sends) current?.sheetSending(open.itemId);");
    expect(text).toContain("if (told) current?.sheetUnsent(open.itemId);");
    expect(text).toContain("onCommand={(yes) => void afterText(open, yes && textOut(open), open.text.answerCommand(yes))}");
    // An answer given through a sheet is the model's: the letter sheet's Send is its answer with a condition, and it is told how a text sheet ended, with the item the sheet was opened on (screenModel.test.ts holds what each does).
    expect(text).toContain("new Condition({ answer: (version, key, letterCondition) => current.answerWithCondition(version, key, letterCondition) }, versionNow, session.letters);");
    expect(text).toContain("current?.sheetEnded(open.itemId, ended, open.text.chatId);");
    expect(text).not.toMatch(/new Condition\(session\.flow/);
    // No sheet hears a key of its own, but for the one key of the two sheets' one-line fields: Return there is the sheet's Send (John's J115; returnSends.test.ts holds it).
    for (const file of ["Sheet.tsx", "MoreOptionsSheet.tsx", "DropConfirm.tsx"])
      expect(readText("src/ui/item/" + file), file).not.toMatch(/onKeyDown|onKeyUp|onKeyPress|"keydown"|"keyup"/);
    for (const file of ["ReplySheet.tsx", "ConditionSheet.tsx"]) {
      expect(readText("src/ui/item/" + file), file).not.toMatch(/onKeyUp|onKeyPress|"keydown"|"keyup"/);
      expect(readText("src/ui/item/" + file).match(/onKeyDown=\{keyed\}/g), file).toHaveLength(1);
    }
    // The two sheets' fields can hold a Positron item's typed words, which are never written to a store (J40): each is one text area that tells the
    // browser to keep nothing of it (W5's fix wave, X16), and leaves the spell checking and the capitals to the browser, since John writes sentences there.
    // The sheets are drawn under a dialog's hooks, which no test here can run: the field is read off each file's text.
    for (const file of ["ReplySheet.tsx", "ConditionSheet.tsx"]) {
      const fields = readText("src/ui/item/" + file).match(/<textarea [^]*?\/>/g) ?? [];
      expect(fields.map((field) => [/ data-testid="sheet-text" /.test(field), / autocomplete="off" /.test(field), /spellcheck|autocapitalize|autocorrect/i.test(field)]), file).toEqual([[true, true, false]]);
    }
    // Reply, Chat and Pane press the control itself, which does nothing while it is disabled.
    expect(text).toContain("if (control === null || control.disabled) return false;\n    control.click();");
    // The context is paged by the part of its height the key map's hand names.
    expect(text).toContain("box?.scrollBy({ top: pages * box.clientHeight });");
    // After the pass moves on, the focus goes to the new item's question, which can take it (thePanelHoldsItsPartsInTheOneOrder).
    expect(text).toContain("root.current?.querySelector<HTMLElement>('[data-testid=\"panel-question\"]')?.focus({ preventScroll: true });");
    // W7's Task 16. Once the menu has shut, the control that opened it takes the focus back only where core's rule gives it (stream/over.ts's focusGoesBack, on where
    // the focus stands as the screen comes to it, focusAtShut: both held by over.test.ts), as the stream's does, and never whatever has the focus.
    expect(text).toContain("if (focusGoesBack(focusAtShut(document.activeElement, document.body))) opener.current?.focus({ preventScroll: !openerComesIntoView(lastHand()) });\n      opener.current = null;");
    expect(text).not.toMatch(/^\s+opener\.current\?\.focus\(\);$/m);
    // And the context's scroller is its item's own, a new element for each item by its key, which opens at its own top: the screen moves no scroller to its top, so no
    // item is first drawn at the offset of the one before, and none is told of a depth that was the other's (N15; its case in a browser is Task 33's).
    // And so each question of a form that the model asks itself, by the place the screen stands at in it (J221): the question that comes opens at its own top.
    expect(text).toContain('<div key={(shownId ?? "none") + (place === null ? "" : " " + place)} class={screen === null ? "scroll scroll--last item-scroll" : "scroll item-scroll"} ref={scroller} onScroll={scrolled}>');
    // It writes a scroller's place once, and in one case: back where he had it, in the drawing that puts a kept bar in the panel (CC-176; `keepsScroll` of
    // core/item/layout.ts, held by test/core/item/layout.test.ts). That is no move to a top and none between items: it is of the item whose scroll was heard.
    expect(text.match(/scrollTo\(|scrollTop\s*=/g)).toEqual(["scrollTop ="]);
    expect(text).toContain("      box.scrollTop = before.top;\n");
  });

  // An answer that a key arms moves no focus. With an answer armed, Return confirms the armed option whatever has
  // the focus: that is the page's listener's rule (keyStep of ui/keys.ts, held by test/ui/keys.test.ts), and the
  // focus stays where John put it, on the row he opened the item by or on a control he reached by Tab. The pass's
  // move is the one place that puts the focus on the question. Read from the screen's text.
  it("anAnswerArmedByAKeyMovesNoFocusAndReturnIsTheListenersToConfirm", () => {
    const text = readText("src/ui/item/ItemScreen.tsx");
    // No layout effect of the screen's moves the focus to an armed answer, as one did. The screen has one layout effect, which tells the page what is in front
    // as its drawing is committed (the fix wave's Task 54, held by keys.test.ts) and holds no focus: it is the whole of what the file says of such effects.
    // The file names the hook where it is imported, in that one effect, which is held here whole, and in the one that reads the screen's heights for its layout as
    // one page (itemFit.ts; John's word of 2026-11-30), which reads and moves no focus either. And in a third, which makes the model of an item the session
    // holds as the drawing is committed (John's word of 2026-12-02; theScreenResolvesItsTagMakesOneModelAndWritesNoHistoryOfItsOwn above), and names no
    // focus: the file's own moves of the focus are the pass's and the menu's, each in an effect after the paint. And in a fourth, which in one pane asks the
    // way back as the drawing of a pass that ended at his act is committed (J104; held whole above), and moves no focus. And in a fifth, before that one,
    // which tells the page that the pass ended by no press of his at that moment (held whole above too), and moves none. And in a sixth, after the one that
    // reads the heights, which puts the context's scroller back where he had it once a kept bar is drawn in the panel (CC-176), and names no focus.
    // And in a seventh, before the one that tells the page what is in front, which tells it whether the screen waits for a lone form's next question
    // (the model's `view.awaits`), held here whole: it moves no focus.
    // And in two that give a text field the focus inside the press that asked for it, so that a phone raises its keyboard (CC-278): the field of
    // a typed answer that the list asked for, and the box his press on `Submit custom response` opened. Neither is of an armed answer.
    expect(text.match(/useLayoutEffect/g)).toHaveLength(10);
    // The panel is not moved while its field is written in, and the field is brought into sight as the keyboard takes its height, and at no drawing.
    expect(text).toContain("    return watchFit(pane, () => {\n      fit();\n      showField(pane);\n    });\n");
    expect(text.match(/showField\(/g)).toHaveLength(1);
    expect(text).toContain("if (pane !== null && fitted.current === laid && writesInPanel(pane)) return;");
    expect(text).toContain("  const awaits = view?.awaits === true;\n  useLayoutEffect(() => {\n    page.current.onAwaits?.(awaits);\n    return () => page.current.onAwaits?.(false);\n  }, [awaits]);\n"
      + "  useLayoutEffect(() => {\n    page.current.onShows(");
    const keeping = text.slice(text.indexOf("  const scrolledTo = useRef"), text.indexOf("    keptBefore.current = keptNow;\n  });"));
    expect([keeping.length > 0, /useLayoutEffect\(\(\) => \{/.test(keeping), /focus/.test(keeping)]).toEqual([true, true, false]);
    const making = text.slice(text.indexOf("  useLayoutEffect(() => {\n    let gone = false;"), text.indexOf("}, [app, session, tag, pass, now, timeZone, model]);"));
    expect([making.length > 0, /focus/.test(making)]).toEqual([true, false]);
    expect(text).toContain("  useLayoutEffect(fit);\n");
    expect(readText("src/ui/item/itemFit.ts")).not.toMatch(/focus|scrollTo\(|scrollTop\s*=/);
    expect(text).toContain('import { useEffect, useLayoutEffect, useMemo, useRef } from "preact/hooks";');
    expect(text).toContain("  useLayoutEffect(() => {\n"
      + "    page.current.onShows(current === null ? null : { id: shownId, tag: shownId === null ? null : session.stored(shownId)?.tag ?? null, positron });\n"
      + "  }, [current, shownId, positron, session]);");
    expect(text).not.toContain("armedNow");
    expect(text.match(/'\[data-testid="panel-question"\]'\)\?\.focus\(\{ preventScroll: true \}\)/g)).toHaveLength(1);
    expect(readText("src/ui/keys.ts")).toContain('if (action?.type !== "confirm" && pressesControl(active, press)) return { type: "leave" };');
  });
});

// A question of Pi's question bridge (CC-222; John's J245 of 2026-12-20: "I don't want to have to select "Allow once"
// and then "Review" and then "Submit to Pi"."). One that one tap answers has the screen of any question: the answer
// bar of its own options, each answering at one press, armed for a protected one as for any; its context; and what
// the bridge's editor shows over its choices, read alone (DirectContext). One question of any other shape that comes as
// no form keeps the editor (DirectQuestions), its choices, its words and its Send, which sends at once (J255), and no answer bar. The
// screen itself is not mounted here: its choice is core's (`tapsDirect`, held in wholeForm's cases, and the model's
// `opened`, held in its own) and its wiring is read from its text.
describe("a question of Pi's question bridge", () => {
  it("thatOneTapAnswersHasTheAnswerBarOfItsOwnOptionsAndNotTheEditor", () => {
    const warden = bridgeItem(WARDEN, "protected"), screen = screenOf(warden);
    expect([screen.bar.type, screen.bar.type === "options" && screen.bar.armed]).toEqual(["options", true]);
    const pressed = recorder();
    const answers = withId(barOf(screen, pressed.actions), "option");
    expect(answers.map((el) => [el.props["data-key"], textOf(el)])).toEqual([["1", "1Allow once"], ["2", "2Deny"]]);
    expect(answers.map((el) => String(el.props.class).includes("btn--danger"))).toEqual([true, true]);
    // The screen draws the panel and its bar for such a question, and the editor for every other.
    const text = readText("src/ui/item/ItemScreen.tsx");
    expect(text).toContain("const tapped = screen !== null && bridged !== undefined && (tapsDirect(screen.item) || asksItself) && opened === null;");
    expect(text).toContain("const direct = tapped || custom !== undefined ? undefined : bridged;");
    expect(text).toContain("const panel = screen === null || direct || custom ? null");
    expect(text).toContain("{screen !== null && direct && view?.shown && <DirectQuestions key={direct.opening} direct={direct} shown={view.shown}");
    expect(text).toContain("{screen !== null && (tapped || custom !== undefined) && bridged !== undefined && <DirectContext direct={bridged} ask={screen.item.ask} step={asksItself} />}");
    expect(text).toContain('{screen !== null && !direct && <Context part="body" screen={screen}');
    // A question of any other shape carries no options of hera's: its bar has no option to press, and the editor answers it.
    // (Until CC-226 a question of one choice that took a note was such a one; J252 made it one tap's, below.)
    const other = bridgeItem(direct("ask_user", [bridgeQuestion("Pick a sample", ["Alpha", "Beta"], { allowMultiple: true, allowComment: true })]));
    const drawnOther = barOf(screenOf(other), recorder().actions);
    expect([other.options, ...["option", "custom-response", "answer-with-note", "skip-answer"].map((id) => withId(drawnOther, id))]).toEqual([[], [], [], [], []]);
  });

  // CC-226 (John's J252 of 2026-12-21, and his word of that day: "It doesn't ask for me to select an option *and* provide
  // supplemental text. It asks for an option selection OR an explanatory text. Therefore, the options should appear as
  // buttons as they normally do and selecting one should instantly submit the response. Only if I select the "Submit
  // custom response" button should I then receive a text box in which to give that response and submit it."). A question
  // of one choice that allows more than a tap gives has the answer bar of its own options, and after them, among the
  // bar's escapes: `Submit custom response` for his typed words, `Skip this question` for a skip, and `Answer with a
  // note` for a note beside a choice, each where the question allows it. pi-warden's question has none of them.
  it("thatAllowsMoreThanATapHasItsOptionsThenSubmitCustomResponseSkipAndANoteEachWhereItIsAllowed", () => {
    const CONTROLS = [["custom-response", L.submitCustomResponse, "custom"], ["skip-answer", L.direct.skip, "skip"], ["answer-with-note", L.answerWithANote, "note"]] as const;
    const cases: [Partial<DirectQuestion>, string[]][] = [
      [{ allowFreeform: true }, ["custom-response"]], [{ allowSkip: true }, ["skip-answer"]], [{ allowComment: true }, ["answer-with-note"]],
      [{ allowFreeform: true, allowComment: true }, ["custom-response", "answer-with-note"]],
      [{ allowFreeform: true, allowComment: true, allowSkip: true }, ["custom-response", "skip-answer", "answer-with-note"]],
    ];
    for (const [flags, offered] of cases) {
      const screen = screenOf(bridgeItem(direct("ask_user", [bridgeQuestion("Pick a sample", ["Alpha", "Beta"], flags)])));
      const name = JSON.stringify(flags), drawn = barOf(screen, recorder().actions);
      if (screen.bar.type !== "options") throw new Error("no options bar: " + name);
      expect([screen.bar.custom, screen.bar.skips, screen.bar.note], name).toEqual([flags.allowFreeform, flags.allowSkip, flags.allowComment]);
      // Its options answer at one tap as ever.
      expect(withId(drawn, "option").map((el) => [el.props["data-key"], textOf(el)]), name).toEqual([["1", "1Alpha"], ["2", "2Beta"]]);
      // Each control it allows, in this order, among the bar's escapes and after the options, quiet, its words exact; and a press asks the screen for it.
      const escapes = all(drawn, (el) => el.props.class === "item-escapes");
      const controls = CONTROLS.filter(([id]) => offered.includes(id));
      expect(escapes.flatMap((row) => all([row], (el) => CONTROLS.some(([id]) => id === el.props["data-testid"]))).map((el) => [el.props["data-testid"], el.tag, textOf(el), el.props.class]), name)
        .toEqual(controls.map(([id, words]) => [id, "button", words, "btn btn--quiet"]));
      for (const [id, , action] of controls) {
        const pressed = recorder();
        press(withId(barOf(screen, pressed.actions), id)[0]!);
        expect(pressed.done, name + " " + id).toEqual([action]);
        // Each waits as the options do: while a write is under way or the screen's controls wait.
        expect(withId(barOf(screen, recorder().actions, { busy: true }), id)[0]!.props.disabled, name + " " + id).toBeTruthy();
      }
    }
    // John's own words, to the letter.
    expect(L.submitCustomResponse).toBe("Submit custom response");
    // One tap gives pi-warden's question all it takes, and a question of one choice that allows nothing more: no control.
    for (const plain of [bridgeItem(WARDEN, "protected"), bridgeItem(direct("ask_user", [bridgeQuestion("Pick a sample", ["Alpha", "Beta"])]))]) {
      const drawn = barOf(screenOf(plain), recorder().actions);
      expect(CONTROLS.map(([id]) => withId(drawn, id))).toEqual([[], [], []]);
    }
    // While its host is out of reach the answers' room keeps each control's place, inert and named by nothing.
    const every = screenOf(bridgeItem(direct("ask_user", [bridgeQuestion("Pick a sample", ["Alpha", "Beta"], { allowFreeform: true, allowComment: true, allowSkip: true })])));
    if (every.bar.type !== "options") throw new Error("no options bar");
    const away = expand(AnswerBar({ bar: { type: "unreachable", line: "ares unreachable: answer when it is back.", answers: every.bar }, itemId: BRIDGE_ID, offlineLine: null,
      armedKey: null, contextOffered: false, contextFront: false, busy: false, actions: recorder().actions }));
    const room = all(away, (el) => el.tag === "button" && CONTROLS.some(([, words]) => words === textOf(el)));
    expect(room.map((el) => [textOf(el), el.props.disabled, el.props["data-testid"]])).toEqual(CONTROLS.map(([, words]) => [words, true, undefined]));
  });

  // The box of his words (DirectText): the field and its count, Cancel and Send, and nothing else, no option to tick and no
  // Review. Send asks the screen to send what the field holds; it is disabled where the question takes no such words. Cancel
  // asks the screen for its answer bar back, whatever the field holds (the second round of CC-226).
  it("theBoxOfHisWordsIsAFieldWithCancelAndSendAndNothingElse", () => {
    const sent: string[] = [], typed: string[] = [], cancelled: string[] = [];
    const box = (text: string, valid: boolean, busy: boolean | "settling" = false): Node[] => expand(DirectText({ text, limit: 4000, valid, busy, risk: "routine",
      onInput: (words) => void typed.push(words), onSend: () => void sent.push(text), onCancel: () => void cancelled.push(text) }));
    const empty = box("", false);
    expect(ids(empty)).toEqual(["direct-text", "cancel-direct", "send-direct"]);
    expect(all(empty, (el) => el.tag === "button").map(textOf)).toEqual([L.cancel, L.direct.send]);  // no option, no Clear, no Review
    expect(all(empty, (el) => el.tag === "textarea").map((el) => [el.props.value, el.props.autoComplete, el.props.spellcheck, el.props.disabled])).toEqual([["", "off", false, false]]);
    expect([byTestId(empty, "send-direct").props.disabled, byTestId(empty, "cancel-direct").props.disabled, byTestId(empty, "cancel-direct").props.class]).toEqual([true, undefined, "btn btn--quiet"]);
    press(byTestId(empty, "cancel-direct"));
    expect([cancelled, sent]).toEqual([[""], []]);
    const ready = box("Gamma, please", true);
    expect([byTestId(ready, "send-direct").props.disabled, textOf(all(ready, (el) => el.tag === "small")[0]!)]).toEqual([undefined, "13 / 4000"]);
    press(byTestId(ready, "send-direct"));
    expect(sent).toEqual(["Gamma, please"]);
    press(byTestId(ready, "cancel-direct"));
    expect([cancelled, sent]).toEqual([["", "Gamma, please"], ["Gamma, please"]]);
    // The field's words come to the screen with their line ends as Pi takes them.
    (all(ready, (el) => el.tag === "textarea")[0]!.props.onInput as (event: unknown) => void)({ currentTarget: { value: "one\r\ntwo\rthree" } });
    expect(typed).toEqual(["one\ntwo\nthree"]);
    // While a write is under way the field takes no typing, and neither button a press.
    const busy = box("Gamma", true, true);
    expect([all(busy, (el) => el.tag === "textarea")[0]!.props.disabled, byTestId(busy, "cancel-direct").props.disabled, byTestId(busy, "send-direct").props.disabled])
      .toEqual([true, true, true]);
    // The screen's wiring: the box stands only where the model says it was opened, and its Send is the model's, of the field's words.
    const text = readText("src/ui/item/ItemScreen.tsx");
    expect(text).toContain('const custom = screen !== null && bridged !== undefined && opened === "custom" ? bridged : undefined;');
    expect(text).toContain("{screen !== null && custom !== undefined && view?.shown && <DirectText text={words} limit={custom.textLimit}");
    // The note's editor has its Cancel where it stands in the bar's place, and no other editor has one.
    expect(text).toContain('onCancel={opened === "note" ? () => void current?.cancelOpened() : undefined} />}');
    expect(readText("src/ui/item/DirectQuestions.tsx")).toContain('{onCancel !== undefined && <Button key="cancel" busy={busy} variants={["quiet"]} testid="cancel-direct" onClick={onCancel}>{cancel}</Button>}');
    expect(text).toContain("      if (shown !== null && customReply(shown.item)) reply(event);\n      else void current?.openCustom();\n    },\n"
      + "    note: () => void current?.openEditor(),\n    skipAnswer: (clicks) => void current?.skipQuestion(clicks),\n");
  });

  // CC-236 (John's J253 and J256, and J115 of the Reply's sheet): Return in the box sends it, Shift-Return makes a line break, and where Send takes
  // no press Return does nothing. It sends on a risky and a protected question too, as Return in the Reply's sheet does (his choice of 2026-12-22,
  // "Return sends everywhere": hera calls any question that speaks of a push or a merge protected), and the phone's key says Send.
  it("returnInTheBoxOfHisWordsSendsItAsInTheReplysSheet", () => {
    const keyOf = (over: Partial<{ key: string; shiftKey: boolean; metaKey: boolean; repeat: boolean }> = {}) => {
      let prevented = false;
      return { event: { key: "Enter", shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, repeat: false, isComposing: false, ...over,
        preventDefault: () => { prevented = true; } }, prevented: () => prevented };
    };
    const field = (valid: boolean, risk: string, busy: boolean | "settling", sent: string[]): El => all(expand(DirectText({ text: "Gamma", limit: 4000, valid, busy, risk,
      onInput: () => undefined, onSend: () => void sent.push("sent"), onCancel: () => undefined })), (el) => el.tag === "textarea")[0]!;
    for (const risk of ["risky", "protected"]) {
      const went: string[] = [], one = keyOf(), box = field(true, risk, false, went);
      (box.props.onKeyDown as (event: unknown) => void)(one.event);
      expect([went, one.prevented(), box.props.enterkeyhint], risk).toEqual([["sent"], true, "send"]);
    }
    const sent: string[] = [];
    const routine = field(true, "routine", false, sent);
    expect(routine.props.enterkeyhint).toBe("send");
    const onKey = routine.props.onKeyDown as (event: unknown) => void;
    const plain = keyOf();
    onKey(plain.event);
    expect([sent, plain.prevented()]).toEqual([["sent"], true]);
    // Shift-Return is the browser's line break; Cmd-Return the page's send key; a repeat sends nothing more.
    for (const over of [{ shiftKey: true }, { metaKey: true }]) {
      const one = keyOf(over);
      onKey(one.event);
      expect([sent.length, one.prevented()], JSON.stringify(over)).toEqual([1, false]);
    }
    const held = keyOf({ repeat: true });
    onKey(held.event);
    expect([sent.length, held.prevented()]).toEqual([1, true]);
    // Words the question does not take go by no key, nor any while the controls wait: Return does nothing.
    for (const [valid, risk, busy] of [[false, "routine", false], [false, "protected", false], [true, "routine", "settling"], [true, "routine", true]] as const) {
      const none: string[] = [];
      const one = keyOf();
      (field(valid, risk, busy, none).props.onKeyDown as (event: unknown) => void)(one.event);
      expect([none, one.prevented()], String(valid) + risk + String(busy)).toEqual([[], true]);
    }
  });

  // CC-236: the screen's wiring of the box and of the editor. Escape lets either go before it goes back; the send key sends the box, whatever the
  // question's risk; and what he enters in either is the model's to keep and to give (`entered`, `enter`; screenModel.test.ts holds through what),
  // drawn anew at each change of it: the screen has no copy of its own. His words are trimmed once, for whether they may be sent and as they are.
  it("theScreenDrawsWhatTheSessionKeepsOfHisWordsAndEscapeAndTheSendKeyAreTheBoxs", () => {
    const text = readText("src/ui/item/ItemScreen.tsx");
    expect(text).toContain("disarm: () => current?.shutOpened() === true || current?.disarm() === true,");
    expect(text).toContain('      if (opened === "custom") {\n        if (holds !== false) return false;\n        void current?.sendCustom(trimmed);');
    expect(text).toContain("  void signalOf(session.forms.entries).value;\n  const entered = current?.entered() ?? null, words = entered?.[0]?.text ?? \"\", trimmed = wordsSent(words);");
    expect(text).toContain("<DirectText text={words} limit={custom.textLimit}\n          valid={fitsDirect(custom, [{ text: trimmed }])}");
    expect(text).toContain('beside={boxes === undefined ? "" : screen.bar.type === "options" ? screen.bar.buttons.filter((one) => boxes.checked.includes(one.key)).map((one) => one.label).join(", ") : ""}');
    expect(text).toContain("onInput={(typed) => current?.enter([{ text: typed }])} onSend={(clicks) => void current?.sendCustom(trimmed, clicks)}\n"
      + "          onCancel={wordsAlone === null ? () => void current?.cancelOpened() : undefined}\n");
    expect(text).toContain("answers={entered} onAnswers={(answers) => current?.enter(answers)}");
    expect(text).not.toMatch(/customText|customWords/);
    expect(readText("src/ui/item/DirectQuestions.tsx")).not.toMatch(/useState|useSignal/);
  });

  // CC-236. The bridge's editor draws the answer it is given and keeps none itself: each change of his is handed on whole, and his Clear hands on none.
  // So it stands as he left it when the screen draws it again.
  it("theEditorDrawsTheAnswerItIsGivenAndHandsOnEachChange", () => {
    const editor = (flags: Partial<DirectQuestion>) => {
      const of = direct("ask_user", [bridgeQuestion("Pick a sample", ["Alpha", "Beta"], flags)]), shown = new ItemCopies().show(bridgeItem(of));
      const handed: (DirectAnswer[] | null)[] = [], sent: DirectAnswer[][] = [];
      return { handed, sent, drawn: (answer: DirectAnswer | null): Node[] => expand(DirectQuestions({ direct: of, shown, answers: answer === null ? null : [answer], holdMs: 3000, busy: false, risk: "routine",
        onAnswers: (now) => void handed.push(now), submit: (_, now) => void sent.push(now) })) };
    };
    const options = (of: Node[]): [string, unknown][] => all(of, (el) => el.tag === "button" && ["Alpha", "Beta"].includes(textOf(el))).map((el) => [textOf(el), el.props["aria-pressed"]]);
    const fields = (of: Node[]): unknown[] => all(of, (el) => el.tag === "textarea").map((el) => el.props.value);
    const typed = (el: El, value: string): void => (el.props.onInput as (event: unknown) => void)({ currentTarget: { value } });
    const option = (of: Node[], name: string): El => all(of, (el) => el.tag === "button" && textOf(el) === name)[0]!, field = (of: Node[], at: number): El => all(of, (el) => el.tag === "textarea")[at]!;
    // A choice and its note: another option takes the place of the first with no note, and the one chosen, pressed again, is let go.
    const one = editor({ allowComment: true }), blank = one.drawn(null);
    expect([options(blank), fields(blank), byTestId(blank, "send-direct").props.disabled, textOf(byTestId(blank, "panel-question"))]).toEqual([[["Alpha", "false"], ["Beta", "false"]], [], true, "Pick a sample"]);
    press(option(blank, "Beta"));
    const chosen = one.drawn({ choices: ["2"], comment: "Only once" });
    expect([options(chosen), fields(chosen), byTestId(chosen, "send-direct").props.disabled]).toEqual([[["Alpha", "false"], ["Beta", "true"]], ["Only once"], undefined]);
    press(option(chosen, "Alpha"));
    press(option(chosen, "Beta"));
    typed(field(chosen, 0), "");
    expect(one.handed).toEqual([[{ choices: ["2"] }], [{ choices: ["1"] }], [{}], [{ choices: ["2"] }]]);
    press(byTestId(chosen, "send-direct"));
    press(option(chosen, L.direct.clear));
    expect([one.sent, one.handed.at(-1)]).toEqual([[[{ choices: ["2"], comment: "Only once" }]], null]);
    // Several of its options, his words beside them and a note: each change keeps the rest, the options in their order.
    const many = editor({ allowMultiple: true, allowFreeform: true, allowComment: true }), kept: DirectAnswer = { choices: ["2"], text: "Gamma", comment: "Both" }, stands = many.drawn(kept);
    expect(fields(stands)).toEqual(["Gamma", "Both"]);
    press(option(stands, "Alpha"));
    press(option(stands, "Beta"));
    typed(field(stands, 0), "Delta");
    expect(many.handed).toEqual([[{ ...kept, choices: ["1", "2"] }], [{ text: "Gamma" }], [{ ...kept, text: "Delta" }]]);
    // An iPhone's keyboard puts a space after a word by itself, and a question takes none that ends in one: what may be sent and what is sent are his
    // words trimmed, and a note that is white space alone is none. The fields draw them as he typed them.
    const spaced = many.drawn({ choices: ["2"], text: "Gamma\n", comment: "  " });
    expect([fields(spaced), byTestId(spaced, "send-direct").props.disabled]).toEqual([["Gamma\n", "  "], undefined]);
    press(byTestId(spaced, "send-direct"));
    expect(many.sent).toEqual([[{ choices: ["2"], text: "Gamma" }]]);
    // White space alone answers nothing where words are asked for.
    expect(byTestId(many.drawn({ text: "  " }), "send-direct").props.disabled).toBe(true);
  });

  it("drawsTheReviewAndTheWordsThatTheAskIsNotAndNothingWhereThereIsNone", () => {
    // pi-warden's: no heading, its question the ask, and its review the call as JSON, from left to right, whole.
    const drawn = expand(DirectContext({ direct: WARDEN, ask: WARDEN_ASK }));
    expect(ids(drawn)).toEqual(["direct-context", "direct-review"]);
    const review = byTestId(drawn, "direct-review");
    expect([review.tag, review.props.dir, review.props.class, textOf(review)]).toEqual(["p", "ltr", "direct-description", WARDEN_REVIEW]);
    // A heading that is the ask is not said again, and the question's own words are said under the review.
    const headed = direct("ask_user", [bridgeQuestion("Pick a sample", ["Alpha", "Beta"])], { heading: "Samples" });
    const under = expand(DirectContext({ direct: headed, ask: "Samples" }));
    expect([ids(under), textOf(byTestId(under, "direct-question"))]).toEqual([["direct-context", "direct-question"], "Pick a sample"]);
    expect(all(under, (el) => el.tag === "h3")).toEqual([]);
    // A heading that the ask is not, as from a page that shows another ask, is said as the editor says it.
    expect(all(expand(DirectContext({ direct: headed, ask: "Pick a sample" })), (el) => el.tag === "h3").map(textOf)).toEqual(["Samples"]);
    // ask_user's question alone, the ask itself: nothing more to say, and no block.
    expect(DirectContext({ direct: direct("ask_user", [bridgeQuestion("Pick a sample", ["Alpha", "Beta"])]), ask: "Pick a sample" })).toBeNull();
    // pi-goal-x's goal draft (J254): its review alone, its question being the ask; nothing of the Completion auditor, which hera answers.
    const draft = expand(DirectContext({ direct: GOAL_DRAFT, ask: "Review goal draft" }));
    expect([ids(draft), textOf(draft).includes("Completion auditor"), textOf(draft).includes("Enabled")]).toEqual([["direct-context", "direct-review"], false, false]);
  });
});
