// What the History's screen draws (S5.4; the design, section 8; the
// look-and-feel addendum, 4.3, 4.5, 4.7 and 4.15): the list with its search,
// its Recently Answered, the day's line, the model's line, every end of a
// search, the days under their headings, each row with its kind, its asker,
// its host, hera's reason and what it offers, the control for the page
// after, and the reconciliation's footer; the question asked before `D-n
// undo`; and where the frame places the list. Vitest runs without a DOM:
// each component here is a function of its props that calls no hook, drawn
// through test/support/vnode.ts, over the screen core makes of the wire's
// samples. The screen itself keeps effects, and no test here can mount it:
// what it decides is core's (test/core/history/screen.test.ts, and the keys'
// cases of keys.test.ts), and what is read from its text is wiring. What
// needs a browser is the end-to-end tests'.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7".
import { h } from "preact";
import { describe, expect, it } from "vitest";
import type { Layout } from "../../src/core/app/layout";
import type { Route } from "../../src/core/app/routes";
import { historyDays } from "../../src/core/history/days";
import { decisionDays, quietLog } from "../../src/core/history/decisions";
import type { HistoryView } from "../../src/core/history/model";
import { historyRow, historyScreen } from "../../src/core/history/screen";
import type { HistoryRowAction, UndoQuestion } from "../../src/core/history/screen";
import { NoticeBoard } from "../../src/core/notice";
import type { RowPress } from "../../src/core/stream/stillness";
import { decodeItem, withheldForm } from "../../src/core/wire/item";
import type { Item } from "../../src/core/wire/item";
import { parseJson } from "../../src/core/wire/json";
import { Frame } from "../../src/ui/Frame";
import { ConfirmDialog, Confirmation } from "../../src/ui/chat/ConfirmDialog";
import { DecisionLog } from "../../src/ui/history/DecisionLog";
import { HistoryRow } from "../../src/ui/history/HistoryRow";
import { HistoryList } from "../../src/ui/history/HistoryScreen";
import type { HistoryListProps } from "../../src/ui/history/HistoryScreen";
import { UndoConfirm } from "../../src/ui/history/UndoConfirm";
import { Sheet } from "../../src/ui/item/Sheet";
import { TestClock } from "../support/clock";
import { rules } from "../support/css";
import { T0 } from "../support/keys";
import { fixture, readText } from "../support/node";
import { drawnInOrder } from "../support/parsed";
import { all, byTestId, expand, textOf } from "../support/vnode";
import type { El, Node } from "../support/vnode";

const LA = "America/Los_Angeles";
const ANSWERED = "qna:e1e2e3e4e5e6", DECISION = "stq:nix-steward:nix-3", READ = "page:8899aabbccddeeff0011223344556677", NOISE = "page:ccddeeff00112233445566778899aabb";

// A decoded sample, with the keys of `overrides` in place of its own.
function sample(name: string, overrides: Partial<Item> = {}): Item {
  return { ...decodeItem(parseJson(fixture(name))), ...overrides };
}

// The four samples, newest first.
const FOUR = (): Item[] => [sample("answered"), sample("history-decision"), sample("history-read"), sample("history-noise")];

// A view of `items` as the model composes it at T0, with `more` in place of what it would say.
function viewOf(items: Item[], more: Partial<HistoryView> = {}): HistoryView {
  return { days: historyDays(items, T0, LA), today: null, footer: null, line: null, loading: false, hasMore: false, recent: false, search: null, typed: "", unreadable: 0, ...more };
}

// Every element whose `data-testid` is `id`.
function withId(nodes: Node[] | El, id: string): El[] {
  return all(Array.isArray(nodes) ? nodes : [nodes], (el) => el.props["data-testid"] === id);
}

// The test ids of `nodes`, in document order.
const ids = (nodes: Node[]): string[] => all(nodes, (el) => typeof el.props["data-testid"] === "string").map((el) => String(el.props["data-testid"]));

// Whether a control is held: disabled, and saying that it is busy.
const held = (el: El): [unknown, unknown] => [el.props.disabled, el.props["aria-busy"]];

// What the list's hands were handed.
interface Noted { typed: string[]; recent: boolean[]; more: number; opened: string[]; acts: [string, string, RowPress, unknown][]; pointers: unknown[]; focused: unknown[] }

// The list of `view`, drawn, with what its hands were handed noted.
function listOf(view: HistoryView, more: Partial<HistoryListProps> = {}): { nodes: El[]; noted: Noted } {
  const noted: Noted = { typed: [], recent: [], more: 0, opened: [], acts: [], pointers: [], focused: [] };
  const nodes = expand(HistoryList({
    screen: historyScreen(view, T0, LA), selected: null, timeZone: LA, waits: () => false,
    onTyped: (text) => void noted.typed.push(text), onRecent: (on) => void noted.recent.push(on), onMore: () => void (noted.more += 1), onOpen: (id) => void noted.opened.push(id),
    onAct: (id, action, press, opener) => void noted.acts.push([id, action.code, press, opener]),
    onPointer: (event) => void noted.pointers.push(event), onFocusIn: (event) => void noted.focused.push(event), ...more,
  })) as El[];
  return { nodes, noted };
}

describe("a row of the history (S5.4; the addendum, 4.3)", () => {
  // The row of `item`, drawn, with the presses it handed on noted.
  function rowOf(item: Item, more: { selected?: boolean; busy?: boolean } = {}): { row: El; opened: string[]; acts: [string, HistoryRowAction, RowPress, unknown][] } {
    const opened: string[] = [], acts: [string, HistoryRowAction, RowPress, unknown][] = [];
    const [row] = expand(HistoryRow({ row: historyRow(item, T0, LA), selected: more.selected === true, busy: more.busy === true, onOpen: (id) => void opened.push(id),
      onAct: (id, action, press, opener) => void acts.push([id, action, press, opener]) })) as El[];
    return { row: row!, opened, acts };
  }

  it("aRowIsALiWhoseMainControlOpensItAndItsPartsAreCoresWords", () => {
    const { row, opened } = rowOf(sample("answered"));
    expect([row.tag, row.props.class, row.props["data-testid"], row.props["data-item"], row.props["data-kind"]]).toEqual(["li", "row", "history-row", ANSWERED, "poll"]);
    expect(["data-positron" in row.props, "data-selected" in row.props]).toEqual([false, false]);
    const open = byTestId([row], "row-open");
    expect([open.tag, open.props.type, open.props.class, "aria-current" in open.props]).toEqual(["button", "button", "btn btn--row", false]);
    expect([textOf(byTestId([open], "history-kind")), textOf(byTestId([open], "history-row-title")), textOf(byTestId([open], "history-row-host")),
      textOf(byTestId([open], "history-reason"))]).toEqual(["POLL", "mail-dev", "\u00B7 hera", "Answered: Changed tests only \u00B7 9 s"]);
    // The parts are the look's: the kind's tag, the name, the host, and the reason as a row's line, which the sheet cuts to two lines.
    expect(["history-kind", "history-row-title", "history-row-host", "history-reason"].map((id) => byTestId([open], id).props.class))
      .toEqual(["tag tag--kind", "row-name", "row-host", "row-line"]);
    (open.props.onClick as () => void)();
    expect(opened).toEqual([ANSWERED]);
    // A row that offers nothing draws no control beside its own.
    expect(all([row], (el) => el.tag === "button")).toHaveLength(1);
  });

  it("anItemWithNoReasonDrawsNoReasonsLine", () => {
    expect(withId(rowOf(sample("answered", { reason: null })).row, "history-reason")).toEqual([]);
  });

  it("aPositronItemsRowSaysSoAndShowsNoWordOfItsAsker", () => {
    const { row } = rowOf(withheldForm(sample("answered", { positron: true })));
    expect([row.props["data-positron"], textOf(byTestId([row], "history-row-title")), textOf(byTestId([row], "history-reason"))]).toEqual(["true", "Positron item", "Answered 2 \u00B7 9 s"]);
    expect(textOf(row)).not.toContain("mail-dev");
  });

  it("theSelectedRowSaysSoAndItsControlIsTheCurrentOne", () => {
    const { row } = rowOf(sample("answered"), { selected: true });
    expect([row.props["data-selected"], byTestId([row], "row-open").props["aria-current"]]).toEqual(["true", "true"]);
  });

  it("whatARowOffersIsAButtonForEachActionNamedAsCoreNamesIt", () => {
    const read = rowOf(sample("history-read"));
    const [unread] = withId(read.row, "history-action");
    expect([unread!.tag, unread!.props["data-action"], textOf(unread!), unread!.props.class, held(unread!)]).toEqual(["button", "unread", "Mark unread", "btn btn--quiet", [undefined, undefined]]);
    const decided = rowOf(sample("history-decision"));
    expect(withId(decided.row, "history-action").map((button) => [button.props["data-action"], textOf(button)])).toEqual([["chat", "Chat"], ["undo", "Undo D-3"]]);
    // A press is handed on with the action, how it came, its click's own count, and the control pressed.
    const opener = { name: "the button" };
    (withId(decided.row, "history-action")[1]!.props.onClick as (event: unknown) => void)({ detail: 1, currentTarget: opener });
    (unread!.props.onClick as (event: unknown) => void)({ detail: 0, currentTarget: null });
    expect(decided.acts).toEqual([[DECISION, { code: "undo", name: "Undo D-3", action: { type: "undoDecision", steward: "nix-steward", decision: "D-3" } }, { by: "button", clicks: 1 }, opener]]);
    expect(read.acts.map(([id, action, press, by]) => [id, action.code, press, by])).toEqual([[READ, "unread", { by: "button", clicks: 0 }, null]]);
    // The actions stand after the row's control, in the row, and are no part of the control that opens it.
    expect(all([byTestId([decided.row], "row-open")], (el) => el.props["data-testid"] === "history-action")).toEqual([]);
    expect(decided.row.children.map((child) => (child as El).props.class)).toEqual(["btn btn--row", "history-actions"]);
  });

  it("aRowsWriteControlsAreDrawnWaitingWhileCoreSaysSoAndItsOpenNever", () => {
    const { row } = rowOf(sample("history-decision"), { busy: true });
    expect(withId(row, "history-action").map(held)).toEqual([[true, "true"], [true, "true"]]);
    expect(held(byTestId([row], "row-open"))).toEqual([undefined, undefined]);
  });
});

describe("the History's list (S5.4; section 8)", () => {
  it("theListIsTheScreensOneValueDrawnInItsOrder", () => {
    const today = "Today: 3 handled \u00B7 2 answered (median 9.0 s) \u00B7 0 elsewhere \u00B7 1 read";
    const footer = "Discord pages today: 142 \u00B7 in the app: 142 \u00B7 menus not read by the scanner: 1";
    const { nodes } = listOf(viewOf(FOUR(), { today, footer, line: "Offline \u00B7 last synced 14:20", hasMore: true, unreadable: 2 }));
    const [root] = nodes;
    expect([nodes.length, root!.tag, root!.props.class, root!.props["data-testid"], "data-searching" in root!.props]).toEqual([1, "div", "history", "history", false]);
    // The search and the filter first, which never move; then what the rows' places count, in their order.
    expect(ids(nodes).filter((id) => !["history-kind", "history-row-title", "history-row-host", "history-reason", "row-open", "history-action"].includes(id))).toEqual([
      "history", "history-search", "history-recent", "history-today", "history-line", "history-unreadable",
      "history-day", "history-day-title", "history-row", "history-row", "history-row", "history-day", "history-day-title", "history-row",
      "history-more", "history-footer",
    ]);
    expect([textOf(byTestId(nodes, "history-today")), textOf(byTestId(nodes, "history-line")), textOf(byTestId(nodes, "history-unreadable")), textOf(byTestId(nodes, "history-footer"))])
      .toEqual([today, "Offline \u00B7 last synced 14:20", "2 items could not be read", footer]);
    // The model's line is the look's quote in the attention's tone, in a status that is in the page from the start.
    const line = byTestId(nodes, "history-line");
    expect([line.props.class, line.props["data-tone"]]).toEqual(["quote", "attention"]);
    const [status] = all(nodes, (el) => el.props.role === "status");
    expect(all([status!], (el) => el === line)).toHaveLength(1);
    expect(withId(nodes, "history-row").map((row) => row.props["data-item"])).toEqual([ANSWERED, DECISION, READ, NOISE]);
  });

  it("eachPartIsAbsentWhileItIsNull", () => {
    const { nodes } = listOf(viewOf([]));
    expect(ids(nodes)).toEqual(["history", "history-search", "history-recent"]);
    // The status is there with a line or without one, so that a reader's software hears the line when it comes.
    expect(all(nodes, (el) => el.props.role === "status").map((status) => status.children)).toEqual([[]]);
  });

  it("aDayIsASectionUnderItsHeadingWhichIsATimeOfItsStart", () => {
    const { nodes } = listOf(viewOf(FOUR()));
    const days = withId(nodes, "history-day");
    expect(days.map((day) => day.tag)).toEqual(["section", "section"]);
    const titles = withId(nodes, "history-day-title");
    expect(titles.map((title) => [title.tag, title.props.class, textOf(title)])).toEqual([["h2", "run-head label", "Today"], ["h2", "run-head label", "Yesterday"]]);
    // The title is a date that stands alone: the look's time, whose exact form tells one Saturday 7 November from another.
    const [time] = all([titles[0]!], (el) => el.tag === "time");
    expect([time!.props.datetime, time!.props.title, textOf(time!)]).toEqual(["2026-11-07T08:00:00.000Z", "Saturday 7 November 2026, 00:00:00", "Today"]);
    // A day's rows are a list of its own, under its heading.
    expect(days.map((day) => day.children.map((child) => (child as El).tag))).toEqual([["h2", "ul"], ["h2", "ul"]]);
    expect(days.map((day) => withId(day, "history-row").length)).toEqual([3, 1]);
    // An older day reads by its date.
    const older = listOf(viewOf([sample("history-noise", { reason: { code: "noise", text: "Noise", at: "2026-11-05T18:00:00.000Z" } })]));
    expect(textOf(byTestId(older.nodes, "history-day-title"))).toBe("Thursday 5 November");
  });

  it("theSearchIsAFieldNamedSearchWhoseTextIsTheModelsAndWhoseInputIsHandedOn", () => {
    const { nodes, noted } = listOf(viewOf([], { typed: " nix", search: { type: "asking" } }));
    const field = byTestId(nodes, "history-search");
    expect([field.tag, field.props.type, field.props.class, field.props["aria-label"], field.props.placeholder, field.props.value]).toEqual(["input", "search", "field", "Search", "Search", " nix"]);
    // The browser is told to keep, complete and check nothing of the words (W5's fix wave, X16), as the palette's field and the pairing's are:
    // without it an engine may save the field's value with the entry it keeps for a tab's restore, beyond the page's own stores and every purge.
    expect([field.props.autocomplete, field.props.autocapitalize, field.props.spellcheck]).toEqual(["off", "off", false]);
    // Nor to correct them, which a phone does by a word of its own (audit 2, row 14): what is searched for is a name as often as a word.
    expect(field.props.autocorrect).toBe("off");
    (field.props.onInput as (event: unknown) => void)({ currentTarget: { value: " nix-" } });
    expect(noted.typed).toEqual([" nix-"]);
    // John's words are in the field's value and nowhere else on the page: no other element, and no other attribute, holds them.
    expect(byTestId(nodes, "history").props["data-searching"]).toBe("true");
    const holders = all(nodes, (el) => Object.entries(el.props).some(([name, value]) => name !== "value" && typeof value === "string" && value.includes("nix")));
    expect([holders, textOf(nodes).includes("nix")]).toEqual([[], false]);
  });

  it("recentlyAnsweredIsAPressedButtonInASegOfOne", () => {
    const off = listOf(viewOf(FOUR()));
    const button = byTestId(off.nodes, "history-recent");
    expect([button.tag, textOf(button), button.props["aria-pressed"]]).toEqual(["button", "Recently Answered", "false"]);
    const [seg] = all(off.nodes, (el) => el.props.class === "seg");
    expect(seg!.children).toEqual([button]);
    (button.props.onClick as (event: unknown) => void)({});
    const on = listOf(viewOf(FOUR(), { recent: true }));
    expect(byTestId(on.nodes, "history-recent").props["aria-pressed"]).toBe("true");
    (byTestId(on.nodes, "history-recent").props.onClick as (event: unknown) => void)({});
    expect([off.noted.recent, on.noted.recent]).toEqual([[true], [false]]);
  });

  it("everyEndOfASearchIsDrawnUnderItsOwnId", () => {
    // Asked for: the words of what loads, as a status that says it is busy, in the rows' place.
    const asking = listOf(viewOf([], { search: { type: "asking" }, typed: "nix" }));
    const progress = byTestId(asking.nodes, "history-progress");
    expect([progress.props.class, progress.props["aria-busy"], textOf(progress)]).toEqual(["empty", "true", "Search"]);
    expect(all(all(asking.nodes, (el) => el.props.role === "status"), (el) => el === progress)).toHaveLength(1);
    // A first page that did not come: hera's line, as the model's line reads.
    const failed = listOf(viewOf([], { search: { type: "failed", line: "Too many requests: wait 4 s." }, typed: "nix" }));
    const refused = byTestId(failed.nodes, "history-search-line");
    expect([refused.props.class, refused.props["data-tone"], textOf(refused)]).toEqual(["quote", "attention", "Too many requests: wait 4 s."]);
    // No hit.
    const none = listOf(viewOf([], { search: { type: "found", results: { items: [], unreadable: 0, next: null, paging: false, pageLine: null } }, typed: "nix" }));
    expect([byTestId(none.nodes, "history-nothing").props.class, textOf(byTestId(none.nodes, "history-nothing"))]).toEqual(["empty", "Nothing found."]);
    // A later page that did not come says why after the rows, before the control that asks for it again.
    const items = [sample("history-decision")];
    const later = listOf(viewOf(items, { search: { type: "found", results: { items, unreadable: 1, next: "c2", paging: false, pageLine: "Offline \u00B7 last synced 14:20" } },
      typed: "nix", hasMore: true }));
    expect(ids(later.nodes).filter((id) => ["history-unreadable", "history-day", "history-page-line", "history-more"].includes(id)))
      .toEqual(["history-unreadable", "history-day", "history-page-line", "history-more"]);
    expect([textOf(byTestId(later.nodes, "history-unreadable")), textOf(byTestId(later.nodes, "history-page-line")), byTestId(later.nodes, "history-page-line").props.role])
      .toEqual(["1 item could not be read", "Offline \u00B7 last synced 14:20", "status"]);
  });

  it("moreIsAButtonAtTheListsEndWhileHeraHasAPageAfter", () => {
    expect(withId(listOf(viewOf(FOUR())).nodes, "history-more")).toEqual([]);
    const { nodes, noted } = listOf(viewOf(FOUR(), { hasMore: true }));
    const more = byTestId(nodes, "history-more");
    expect([more.tag, textOf(more), held(more)]).toEqual(["button", "More", [undefined, undefined]]);
    (more.props.onClick as (event: unknown) => void)({});
    expect(noted.more).toBe(1);
    // While a page is on its way the control says so, and takes no second press.
    expect(held(byTestId(listOf(viewOf(FOUR(), { hasMore: true, loading: true })).nodes, "history-more"))).toEqual([true, "true"]);
  });

  it("theSelectedRowAndTheRowsThatWaitAreTheScreensToSay", () => {
    const { nodes, noted } = listOf(viewOf(FOUR()), { selected: READ, waits: (id) => id === DECISION });
    expect(withId(nodes, "history-row").map((row) => [row.props["data-item"], row.props["data-selected"]])).toEqual([[ANSWERED, undefined], [DECISION, undefined], [READ, "true"], [NOISE, undefined]]);
    expect(withId(nodes, "history-action").map((button) => [button.props["data-action"], held(button)]))
      .toEqual([["chat", [true, "true"]], ["undo", [true, "true"]], ["unread", [undefined, undefined]], ["unread", [undefined, undefined]]]);
    // A row's open and its actions come back with its item's id.
    (withId(nodes, "row-open")[3]!.props.onClick as () => void)();
    (withId(nodes, "history-action")[2]!.props.onClick as (event: unknown) => void)({ detail: 1, currentTarget: null });
    expect([noted.opened, noted.acts]).toEqual([[NOISE], [[READ, "unread", { by: "button", clicks: 1 }, null]]]);
  });

  it("theListsRootHearsThePointerOverItsRowsAndAFocusThatComesIn", () => {
    const { nodes, noted } = listOf(viewOf(FOUR()));
    const root = byTestId(nodes, "history");
    const down = { type: "pointerdown" }, moved = { type: "pointermove" }, focus = { type: "focusin" };
    (root.props.onPointerDown as (event: unknown) => void)(down);
    (root.props.onPointerMove as (event: unknown) => void)(moved);
    (root.props.onFocusIn as (event: unknown) => void)(focus);
    expect([noted.pointers, noted.focused]).toEqual([[down, moved], [focus]]);
  });

  it("theQuestionIsDrawnAsTheListsLastWhereTheScreenHandsOne", () => {
    const question = h("div", { "data-testid": "the-question" });
    const { nodes } = listOf(viewOf(FOUR(), { footer: "Discord pages today: 1" }), { question });
    expect((byTestId(nodes, "history").children.at(-1) as El).props["data-testid"]).toBe("the-question");
    for (const nothing of [false, null, undefined]) expect(withId(listOf(viewOf(FOUR()), { question: nothing }).nodes, "the-question"), String(nothing)).toEqual([]);
  });
});

// The pre-flight's F13: one confirmation component serves the chat's and the
// decision's undo. The question is the look's one sheet, of the kind
// `confirm`, which opens with the focus on Cancel; its act is drawn waiting
// while core says so (F12).
// The decision log (John's word of 2026-12-05, J172): Read's view of what was answered, one line each, in the rows' place while its button is
// pressed. What a line says is core's (test/core/history/decisions.test.ts); here, how it is drawn, that nothing in it takes a press, and how
// the list and the screen place it.
describe("the decision log (J172)", () => {
  // hera's own approval, made of the sample `answered`: its option 1 by `policy`, a minute after his own answer.
  const approved = (): Item => {
    const one = sample("answered", { id: "qna:0000000000a1", reason: { code: "answered", text: "Auto-approved 1 \u00B7 13:41", at: "2026-11-07T21:41:00.000Z" } });
    one.answer = { ...one.answer!, answer_id: null, by: "policy", device_id: null, via: null, path: null, choice: "1" };
    return one;
  };
  const FIVE = (): Item[] => [approved(), ...FOUR()];
  // Whatever of `nodes` could take a press, the focus or a key.
  const controls = (nodes: Node[]): El[] => all(nodes, (el) => ["button", "a", "input", "select", "textarea", "summary", "details"].includes(el.tag) || "tabindex" in el.props
    || "role" in el.props || Object.keys(el.props).some((name) => /^on[A-Z]/.test(name)));

  it("aDayIsASectionUnderItsHeadingAndALineSaysItsFivePartsInOrder", () => {
    const nodes = expand(DecisionLog({ days: decisionDays(viewOf(FIVE()), T0, LA), timeZone: LA, quiet: false })) as El[];
    const [root] = nodes;
    expect([nodes.length, root!.tag, root!.props.class, root!.props["data-testid"]]).toEqual([1, "div", "decisions", "decision-log"]);
    // Three items left by an answer, all today; the notices have no line, and yesterday no heading.
    const days = withId(nodes, "decision-day");
    expect(days.map((day) => [day.tag, day.children.map((child) => (child as El).tag)])).toEqual([["section", ["h2", "ul"]]]);
    const [time] = all(days, (el) => el.tag === "time");
    expect([time!.props.datetime, textOf(time!), (days[0]!.children[0] as El).props.class]).toEqual(["2026-11-07T08:00:00.000Z", "Today", "run-head label"]);
    const lines = withId(nodes, "decision-line");
    expect(lines.map((line) => [line.tag, line.props.class, line.props["data-auto"]])).toEqual([["li", "decision", "true"], ["li", "decision", undefined], ["li", "decision", undefined]]);
    // Each line: when, who, what was asked, what was answered; and the mark last, on hera's own approval alone.
    expect(lines.map((line) => line.children.filter((child): child is El => typeof child !== "string").map((part) => [part.props.class, textOf(part)]))).toEqual([
      [["decision-time", "13:41"], ["decision-title", "mail-dev"], ["decision-ask", "Run the full test suite, or only the changed tests?"], ["decision-answer", "Auto-approved: Full suite"], ["tag", "auto"]],
      [["decision-time", "13:40"], ["decision-title", "mail-dev"], ["decision-ask", "Run the full test suite, or only the changed tests?"], ["decision-answer", "Changed tests only"]],
      [["decision-time", "13:30"], ["decision-title", "nix-steward"], ["decision-ask", "pin nixpkgs to 24.11 or follow unstable?"], ["decision-answer", "pin"]],
    ]);
  });

  // John's word of 2026-12-06: "I didn't see any 'auto-accept' entries ... And have there been any?" The log's head counts hera's own approvals
  // among the answers it lists, and says none where there is none; it is drawn over a log with lines, first, and over no other.
  it("theHeadCountsHerasApprovalsOverALogWithLinesAndIsNotDrawnOverNone", () => {
    const drawn = (items: Item[], quiet: boolean = false): El[] => expand(DecisionLog({ days: decisionDays(viewOf(items), T0, LA), timeZone: LA, quiet })) as El[];
    const some = drawn(FIVE()), head = byTestId(some, "decision-count");
    expect([head.tag, head.props.class, head.props["data-auto"], textOf(head)]).toEqual(["p", "decision-count", "true", "1 auto-approved among the 3 answers read so far"]);
    // The first thing of the log, over its days.
    expect((some[0]!.children as El[]).map((child) => child.props["data-testid"])).toEqual(["decision-count", "decision-day"]);
    const none = byTestId(drawn(FOUR()), "decision-count");
    expect([none.props["data-auto"], textOf(none)]).toEqual([undefined, "No auto-approvals among the 2 answers read so far"]);
    expect(textOf(byTestId(drawn([sample("answered")]), "decision-count"))).toBe("No auto-approvals among the 1 answer read so far");
    expect([byTestId(drawn([approved()]), "decision-count").props["data-auto"], textOf(byTestId(drawn([approved()]), "decision-count"))]).toEqual(["true", "1 auto-approved among the 1 answer read so far"]);
    // Over a log with no line: none, whether the log says that it holds no decision or says nothing.
    for (const quiet of [false, true]) expect(withId(drawn([sample("history-read")], quiet), "decision-count"), String(quiet)).toEqual([]);
    expect(ids(drawn([sample("history-read")]))).toEqual(["decision-log", "decision-none"]);
    // It is words alone, as the rest of the log.
    expect(controls([head])).toEqual([]);
  });

  // The sheet's part of it: the mark stands first after the time by its order alone, the document's order being a reader's; a marked line and
  // the head that counts one are told apart by `data-auto`; and every colour of the log is a token's, none written out.
  it("theSheetOrdersTheMarkAfterTheTimeAndTakesItsColoursFromTheTokens", () => {
    const sheet = rules(readText("src/styles/history.css")).filter((rule) => rule.selector.includes(".decision"));
    const declared = (selector: string, property: string): string | undefined => sheet.filter((rule) => rule.selector === selector && rule.media === null).map((rule) => rule.decls[property]).filter((value) => value !== undefined).at(-1);
    expect([declared(".decision-time", "order"), declared(".decision > .tag", "order")]).toEqual(["-2", "-1"]);
    expect([declared(".decision > .tag", "color"), declared(".decision > .tag", "background-color")]).toEqual(["var(--surface)", "var(--attention)"]);
    expect(sheet.map((rule) => rule.selector).filter((selector) => selector.includes("data-auto"))).toEqual(['.decision[data-auto="true"]', '.decision[data-auto="true"] > .decision-time',
      '.decision[data-auto="true"] > .decision-ask', '.decision-count[data-auto="true"]']);
    // On her line the time and the question are the text's own colour: the muted one on the tint is under the floor of a text in the dark scheme
    // (the browser run of 2026-12-06, 4.3 to 1). On every other line they are the muted one, as they were.
    for (const part of [".decision-time", ".decision-ask"]) expect([declared(part, "color"), declared('.decision[data-auto="true"] > ' + part, "color")], part).toEqual(["var(--text-muted)", "var(--text)"]);
    const colours = sheet.flatMap((rule) => Object.entries(rule.decls).filter(([property]) => /color|shadow|background/.test(property)).map(([, value]) => value));
    expect(colours.length).toBeGreaterThan(4);
    expect(colours.filter((value) => /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch)\(/i.test(value)), "the colours written out").toEqual([]);
  });

  it("theMarkIsTheLooksTagForTheEyeAndTheWordsBeforeTheAnswerForAReader", () => {
    const nodes = expand(DecisionLog({ days: decisionDays(viewOf(FIVE()), T0, LA), timeZone: LA, quiet: false })) as El[];
    const marks = withId(nodes, "decision-auto");
    expect(marks.map((mark) => [mark.tag, mark.props.class, mark.props["data-tone"], mark.props["aria-hidden"], textOf(mark)])).toEqual([["span", "tag", "attention", "true", "auto"]]);
    // What a reader's software hears stands in the answer, unseen, on that line alone.
    const spoken = all(nodes, (el) => el.props.class === "vh");
    expect(spoken.map((one) => textOf(one))).toEqual(["Auto-approved: "]);
    const [auto] = withId(nodes, "decision-line");
    expect(all([auto!], (el) => el === spoken[0] || el === marks[0])).toHaveLength(2);
  });

  it("nothingOfTheLogTakesAPressTheFocusOrAKey", () => {
    const nodes = expand(DecisionLog({ days: decisionDays(viewOf(FIVE()), T0, LA), timeZone: LA, quiet: false })) as El[];
    expect(controls(nodes)).toEqual([]);
    expect(controls(expand(DecisionLog({ days: [], timeZone: LA, quiet: false })) as El[])).toEqual([]);
  });

  it("aLogWithNoLineSaysSoUnlessMoreOfTheHistoryIsOnItsWayOrToBeAskedFor", () => {
    const said = expand(DecisionLog({ days: [], timeZone: LA, quiet: false })) as El[];
    const none = byTestId(said, "decision-none");
    expect([none.tag, none.props.class, textOf(none), withId(said, "decision-day")]).toEqual(["p", "empty", "No decisions in what is read so far.", []]);
    expect(ids(expand(DecisionLog({ days: [], timeZone: LA, quiet: true })) as El[])).toEqual(["decision-log"]);
    // Over lines it is never said.
    expect(withId(expand(DecisionLog({ days: decisionDays(viewOf(FIVE()), T0, LA), timeZone: LA, quiet: false })) as El[], "decision-none")).toEqual([]);
  });

  it("theListDrawsTheLogInTheRowsPlaceAndNoRowUnderIt", () => {
    const today = "Today: 3 handled \u00B7 2 answered (median 9.0 s) \u00B7 0 elsewhere \u00B7 1 read";
    const footer = "Discord pages today: 142 \u00B7 in the app: 142 \u00B7 menus not read by the scanner: 1";
    const view = viewOf(FIVE(), { today, footer, line: "Offline \u00B7 last synced 14:20", hasMore: true, unreadable: 2 });
    const { nodes, noted } = listOf(view, { decisions: decisionDays(view, T0, LA), onLog: () => undefined });
    // The search and the two filters, the lines, the log where the days stood with its head's count, and under it the control for the page after and the footer.
    expect(ids(nodes).filter((id) => !["decision-day", "decision-line", "decision-auto"].includes(id))).toEqual([
      "history", "history-search", "history-recent", "history-log", "history-today", "history-line", "history-unreadable", "decision-log", "decision-count", "history-more", "history-footer",
    ]);
    expect([withId(nodes, "history-day"), withId(nodes, "history-row"), withId(nodes, "row-open"), withId(nodes, "history-action")]).toEqual([[], [], [], []]);
    expect(withId(nodes, "decision-line")).toHaveLength(3);
    // Every control of the list with the log on: the field, the two filters and the page after. None is a row's.
    expect(controls(nodes).filter((el) => ["button", "input"].includes(el.tag)).map((el) => el.props["data-testid"])).toEqual(["history-search", "history-recent", "history-log", "history-more"]);
    (byTestId(nodes, "history-more").props.onClick as (event: unknown) => void)({});
    expect(noted.more).toBe(1);
    // While a page is on its way, or one is to be asked for, a log with no line says nothing of it.
    const waiting = viewOf([sample("history-read")], { hasMore: true });
    expect(withId(listOf(waiting, { decisions: decisionDays(waiting, T0, LA), onLog: () => undefined }).nodes, "decision-none")).toEqual([]);
    const through = viewOf([sample("history-read")], { today });
    expect(textOf(byTestId(listOf(through, { decisions: decisionDays(through, T0, LA), onLog: () => undefined }).nodes, "decision-none"))).toBe("No decisions in what is read so far.");
  });

  // The browser run of 2026-12-06: the log said `No decisions in what is read so far.` under the list's own word wherever Read listed no row.
  // The list hands the log core's word of when it is quiet (`quietLog`), and then draws one word, the list's own, or none.
  it("overAReadThatListsNoRowTheListSaysItsOwnWordAndTheLogNone", () => {
    const today = "Today: 0 handled";
    const logged = (view: HistoryView, idle: boolean = false): El[] => expand(HistoryList({ screen: historyScreen(view, T0, LA, idle), selected: null, timeZone: LA,
      waits: () => false, onTyped: () => undefined, onRecent: () => undefined, onMore: () => undefined, onOpen: () => undefined, onAct: () => undefined, onPointer: () => undefined,
      onFocusIn: () => undefined, decisions: decisionDays(view, T0, LA), onLog: () => undefined })) as El[];
    const said = (nodes: El[]): (string | null)[] => ["decision-none", "history-nothing", "history-line"].map((id) => {
      const [found] = withId(nodes, id);
      return found === undefined ? null : textOf(found);
    });
    const nothing: HistoryView["search"] = { type: "found", results: { items: [], unreadable: 0, next: null, paging: false, pageLine: null } };
    expect(said(logged(viewOf([], { today, typed: "nix", search: nothing })))).toEqual([null, "Nothing found.", null]);
    expect(said(logged(viewOf([], { today, typed: "nix", search: { type: "asking" } })))[0]).toBeNull();
    expect(said(logged(viewOf([]), true))).toEqual([null, null, "Hidden while this page is idle"]);
    expect(said(logged(viewOf([], { line: "Nothing to show while hera is unreachable" })))).toEqual([null, null, "Nothing to show while hera is unreachable"]);
    expect(said(logged(viewOf([], { today })))).toEqual([null, "Nothing answered yet.", null]);
    // Over rows of which none was answered it is the log's to say, and the list has no word of its own.
    expect(said(logged(viewOf([sample("history-read")], { today })))).toEqual(["No decisions in what is read so far.", null, null]);
    expect(readText("src/ui/history/HistoryScreen.tsx")).toContain("<DecisionLog days={decisions} timeZone={timeZone} quiet={quietLog(screen)} />");
    expect(quietLog({ loading: false, more: false, days: [] })).toBe(true);
  });

  it("theLogsButtonStandsBesideRecentlyAnsweredPressedWhileTheLogIsDrawn", () => {
    const pressed: boolean[] = [];
    const off = listOf(viewOf(FOUR()), { onLog: (on) => void pressed.push(on) });
    const [seg] = all(off.nodes, (el) => el.props.class === "seg");
    expect(seg!.children.map((child) => [(child as El).props["data-testid"], textOf(child as El), (child as El).props["aria-pressed"]]))
      .toEqual([["history-recent", "Recently Answered", "false"], ["history-log", "Decision log", "false"]]);
    expect(withId(off.nodes, "decision-log")).toEqual([]);
    (byTestId(off.nodes, "history-log").props.onClick as (event: unknown) => void)({});
    const view = viewOf(FOUR());
    const on = listOf(view, { decisions: decisionDays(view, T0, LA), onLog: (now) => void pressed.push(now) });
    expect([byTestId(on.nodes, "history-log").props["aria-pressed"], byTestId(on.nodes, "history-recent").props["aria-pressed"]]).toEqual(["true", "false"]);
    (byTestId(on.nodes, "history-log").props.onClick as (event: unknown) => void)({});
    expect(pressed).toEqual([true, false]);
    // A list that is handed no way to turn the log on draws no button for it.
    expect(withId(listOf(viewOf(FOUR())).nodes, "history-log")).toEqual([]);
  });

  // The screen keeps effects, and is read as text: the two filters are never on together, the page keeps which was shown, and no key selects or
  // opens a row that is not drawn.
  it("theScreenTurnsEachOfTheTwoOffAtTheOthersPressAndKeepsTheLogForThePagesLife", () => {
    const screen = readText("src/ui/history/HistoryScreen.tsx");
    expect(screen).toContain("const kept = { log: false };");
    expect(screen).toContain("const [log, setLog] = useState(kept.log);");
    expect(screen).toContain("  const showLog = (on: boolean): void => {\n    kept.log = on;\n    setLog(on);\n    if (on && view.recent) history.setRecent(false);\n  };");
    expect(screen).toContain("onRecent={(on) => { if (on) showLog(false); history.setRecent(on); }}");
    expect(screen).toContain("decisions={decisions} onLog={showLog}");
    expect(screen).toContain("const decisions = useMemo(() => (log ? decisionDays(view, now(), timeZone, copies) : null), [log, view, now, timeZone, copies]);");
    expect(screen).toContain('if (log && effect !== null && (effect.type === "select" || effect.type === "open")) return false;');
    // And the rows' record is told that none is drawn, after the drawing's own word of the view: the rows that come as the log is turned off
    // wait their settle time from that press (core's `drewNone`).
    expect(screen).toContain("  writes.drew(view);\n");
    expect(screen).toContain("  if (log) writes.drewNone();\n");
    expect(screen.indexOf("  if (log) writes.drewNone();")).toBeGreaterThan(screen.indexOf("  writes.drew(view);"));
  });
});

describe("the question before `D-n undo` (S5.4, C11.6; the pre-flight's F12 and F13)", () => {
  const given = (node: { props: unknown }): Record<string, unknown> => node.props as Record<string, unknown>;
  const asked = (more: Partial<UndoQuestion<HTMLElement>> = {}): UndoQuestion<HTMLElement> =>
    ({ itemId: DECISION, question: "Confirm: undo decision D-3.", action: "Undo D-3", waits: false, opener: null, ...more });

  it("theQuestionIsASheetThatAsksInCoresWordsAndOpensOnCancel", () => {
    const done: string[] = [];
    const opener = { name: "the row's button" } as unknown as HTMLElement;
    const dialog = UndoConfirm({ asked: asked({ opener }), onUndo: () => done.push("undo"), onCancel: () => done.push("cancel") });
    expect([dialog.type === Sheet, given(dialog).kind, given(dialog).title, given(dialog).focus, given(dialog).opener]).toEqual([true, "confirm", "Confirm", "history-confirm-cancel", opener]);
    // Escape, the scrim and the close button cancel.
    (given(dialog).onClose as () => void)();
    expect(done.splice(0)).toEqual(["cancel"]);
    const body = expand(given(dialog).children), acts = expand(given(dialog).actions);
    expect(ids(body)).toEqual(["history-confirm", "history-confirm-question"]);
    expect(textOf(byTestId(body, "history-confirm-question"))).toBe("Confirm: undo decision D-3.");
    expect("data-prompt" in byTestId(body, "history-confirm").props).toBe(false);
    expect(ids(acts)).toEqual(["history-confirm-cancel", "history-confirm-undo"]);
    expect([textOf(byTestId(acts, "history-confirm-cancel")), textOf(byTestId(acts, "history-confirm-undo")), byTestId(acts, "history-confirm-undo").props.class])
      .toEqual(["Cancel", "Undo D-3", "btn btn--danger"]);
    (byTestId(acts, "history-confirm-undo").props.onClick as (event: unknown) => void)({});
    (byTestId(acts, "history-confirm-cancel").props.onClick as (event: unknown) => void)({});
    expect(done).toEqual(["undo", "cancel"]);
  });

  it("theUndoIsDrawnWaitingWhileCoreSaysSoAndCancelNever", () => {
    const acts = (waits: boolean): Node[] => expand(given(UndoConfirm({ asked: asked({ waits }), onUndo: () => undefined, onCancel: () => undefined })).actions);
    const state = (of: Node[]): unknown[] => [held(byTestId(of, "history-confirm-cancel")), held(byTestId(of, "history-confirm-undo"))];
    expect([state(acts(true)), state(acts(false))]).toEqual([[[undefined, undefined], [true, "true"]], [[undefined, undefined], [undefined, undefined]]]);
  });

  it("theChatsConfirmationIsTheSameComponentUnderItsOwnIdsAndWords", () => {
    const done: string[] = [];
    const chat = ConfirmDialog({ prompt: { type: "command" }, waits: false, onSend: () => done.push("send"), onCancel: () => done.push("cancel") });
    const same = Confirmation({ question: "Send as a command?", action: "Send", ids: { root: "confirm", question: "confirm-question", action: "confirm-send", cancel: "confirm-cancel" },
      prompt: "command", waits: false, onConfirm: () => done.push("send"), onCancel: () => done.push("cancel") });
    const drawn = (dialog: { type: unknown; props: unknown }): unknown[] => [dialog.type === Sheet, given(dialog).kind, given(dialog).title, given(dialog).focus, given(dialog).opener,
      expand(given(dialog).children).map((node) => JSON.stringify(node)), ids(expand(given(dialog).actions)), textOf(expand(given(dialog).actions))];
    expect(drawn(chat)).toEqual(drawn(same));
    expect(drawn(chat).slice(0, 5)).toEqual([true, "confirm", "Confirm", "confirm-cancel", null]);
    // No hook and nothing awaited in either file: each is its props' drawing.
    for (const file of ["src/ui/chat/ConfirmDialog.tsx", "src/ui/history/UndoConfirm.tsx", "src/ui/history/HistoryRow.tsx"]) expect(readText(file), file).not.toMatch(/use[A-Z]\w*\(|await|async|onKey/);
  });
});

describe("where the frame places the History (section 8; the pre-flight's F9)", () => {
  const clock = new TestClock();
  const notices = new NoticeBoard({ setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
  const line = h("div", { "data-testid": "freshness" }), strip = h("div", { "data-testid": "strip" });
  const history = h("div", { "data-testid": "history" }), stream = h("div", { "data-testid": "stream" }), fleet = h("div", { "data-testid": "fleet" });
  const frame = (layout: Layout, route: Route, more: object = {}): El[] => expand(Frame({ notices, layout, route, freshness: line, strip, history, stream, fleet, ...more })) as El[];
  // The test ids of what a pane's scroller holds.
  const scrolled = (pane: El): unknown[] => (all([pane], (el) => String(el.props.class).split(" ").includes("scroll"))[0]!.children as El[]).map((el) => el.props["data-testid"]);

  it("onTheHistorysRouteTheListIsInTheListsScrollerAndInOneColumnTheOnlyPane", () => {
    expect(frame("three", { name: "history" }).map((pane) => [pane.props["data-testid"], scrolled(pane)])).toEqual([["sidebar", []], ["list", ["history"]], ["detail", []]]);
    expect(frame("two", { name: "history" }).map((pane) => [pane.props["data-testid"], scrolled(pane)])).toEqual([["list", ["history"]], ["detail", []]]);
    expect(frame("one", { name: "history" }).map((pane) => [pane.props["data-testid"], scrolled(pane)])).toEqual([["list", ["history"]]]);
  });

  it("theRootsHeadingIsTheFramesAndReadsRead", () => {
    for (const layout of ["one", "two", "three"] as const) {
      const drawn = frame(layout, { name: "history" });
      const heading = byTestId(drawn, "root-title");
      expect([heading.tag, textOf(heading)], layout).toEqual(["h1", "Read"]);
      expect(all([byTestId(drawn, "list")], (el) => el === heading), layout).toHaveLength(1);
    }
  });

  it("theStripStandsOverItAsOverEveryPairedScreen", () => {
    // Under 700 the strip is the last of what is pinned in the one pane; from 700 it stands in the detail, and the list has none.
    const one = frame("one", { name: "history" });
    expect(withId(one, "strip")).toHaveLength(1);
    for (const layout of ["two", "three"] as const) {
      const drawn = frame(layout, { name: "history" });
      expect([withId(byTestId(drawn, "list"), "strip").length, withId(byTestId(drawn, "detail"), "strip").length], layout).toEqual([0, 1]);
    }
  });

  it("onNoOtherRouteIsTheHistoryDrawnAndWithNoSessionTheScrollerIsEmpty", () => {
    for (const layout of ["one", "two", "three"] as const) {
      for (const route of [{ name: "stream" }, { name: "fleet" }, { name: "health" }, { name: "item", tag: "0123456789abcdef" }, { name: "pair" }] as const)
        expect(withId(frame(layout, route), "history"), route.name + " " + layout).toEqual([]);
      for (const nothing of [false, null, undefined])
        expect(scrolled(byTestId(frame(layout, { name: "history" }, { history: nothing }), "list")), layout + " " + String(nothing)).toEqual([]);
      // Nothing of another root stands beside it.
      expect([withId(frame(layout, { name: "history" }), "stream"), withId(frame(layout, { name: "history" }), "fleet")], layout).toEqual([[], []]);
    }
  });
});

// The screen's wiring, read from its text: what each hook hands to core.
// What core does with it is held by cases that run it.
describe("the History's screen: its wiring", () => {
  const screen = readText("src/ui/history/HistoryScreen.tsx"), shell = readText("src/ui/App.tsx");

  // J53 (W7's Task 48): the screen that goes tells the model where it stood, the selected row's id and its scroller's offset, where it
  // pushed the screen that came in front itself, and nothing otherwise: a History left by the navigation, a key or a link drops its search.
  it("theScreenShowsTheModelWhileItStandsAndHidesItWhenItGoes", () => {
    // The model is told as the first drawing is committed, before the browser paints it, so that the first painted list knows that pages are on their
    // way (John's word of 2026-12-02; screen.test.ts holds what the list then leaves out).
    expect(screen).toContain([
      "  useLayoutEffect(() => {",
      "    void history.show();",
      "    return () => history.hide(pushing.current ? { selected: selection.selected.get(), offset: list.current?.closest(\".scroll\")?.scrollTop ?? 0 } : undefined);",
      "  }, [history]);",
    ].join("\n"));
    expect(screen.match(/history\.show\(\)/g)).toHaveLength(1);
    expect(screen.match(/history\.hide\(/g)).toHaveLength(1);
  });

  // The screen wraps the router's push once: the one function notes that this screen is the one pushing, and then pushes. A row's open
  // and the chat's opener are handed that function under the name `push`, so core's opener sets the mark only where it does push the
  // chat, after its own checks. And the place the model kept is taken once, at the mount: its row selected, its offset owed to the list.
  it("theScreenThatPushesSaysSoBeforeItPushesAndTakesItsPlaceOnce", () => {
    expect(screen).toContain("export function HistoryScreen({ session, layout, hidden, now, timeZone, push: pushRoute, keys }: HistoryScreenProps): VNode {");
    expect(screen).toContain("const pushing = useRef(false);");
    expect(screen).toContain("const push = (route: Route, state: JsonValue): void => { pushing.current = true; pushRoute(route, state); };");
    expect(screen.match(/pushRoute\(/g)).toHaveLength(1);
    // The mark is set in the wrapper alone and read by the cleanup alone: a screen that pushed has gone, and the next is made anew.
    expect(screen.match(/pushing\.current/g)).toHaveLength(2);
    expect(screen.match(/history\.takePlace\(\)/g)).toHaveLength(1);
    expect(screen).toContain([
      "  useLayoutEffect(() => {",
      "    const place = history.takePlace();",
      "    if (place === null) return;",
      "    selection.select(place.selected);",
      "    owed.current = place.offset;",
      "  }, [history, selection]);",
    ].join("\n"));
    // The offset is put on the scroller in one place, after a drawing that holds rows, and then owed no more.
    expect(screen).toContain([
      "  useLayoutEffect(() => {",
      "    if (owed.current === null || screen.ids.length === 0) return;",
      "    const scroller = list.current?.closest(\".scroll\") ?? null;",
      "    if (scroller !== null) scroller.scrollTop = owed.current;",
      "    owed.current = null;",
      "  });",
    ].join("\n"));
    expect(screen.match(/scrollTop = /g)).toHaveLength(1);
    // Each is a call of the screen's own function, read from the parsed source: a comment that names one holds none.
    const drawn = drawnInOrder(screen, "HistoryScreen");
    for (const once of ["history.takePlace", "pushRoute", "history.hide", "history.show"]) expect(drawn.filter((name) => name === once), once).toHaveLength(1);
  });

  it("everyRecordIsKeyedOnTheSessionAndTheQuestionIsLetGoWithTheScreen", () => {
    expect(screen).toContain("const writes = useMemo(() => new HistoryWrites(now, (error) => session.fault(error)), [session, now]);");
    expect(screen).toContain("const selection = useMemo(() => new HistorySelection(), [session]);");
    expect(screen).toContain("const undo = useMemo(() => new UndoAsked<HTMLElement>(session.purges, now, (error) => session.fault(error)), [session, now]);");
    expect(screen).toContain("useEffect(() => () => undo.gone(), [undo]);");
  });

  it("theRowsAreToldOfTheDrawingInTheDrawingAndTheQuestionIsAskedOfCoreUnderTheCover", () => {
    expect(screen).toContain("writes.drew(view);");
    expect(screen).toContain("void signalOf(undo.changes).value;\n  const asked = undo.drawn(hidden);");
    // The order is read from the parsed source (drawnInOrder), of the screen's own function: a comment that names either call holds neither.
    const drawn = drawnInOrder(screen, "HistoryScreen");
    expect([drawn.filter((name) => name === "writes.drew").length, drawn.filter((name) => name === "undo.drawn").length]).toEqual([1, 1]);
    expect(drawn.indexOf("writes.drew")).toBeLessThan(drawn.indexOf("undo.drawn"));
  });

  // What the pins of a screen's order read (test/support/parsed.ts; W7's Task 16): of one function of a source, by its name, the calls and the elements it
  // writes, in the order of the source. A call is named by its whole dotted callee, and an element by its tag in angle brackets, so that a call and an
  // element of one name are told apart. What a comment says is no part of it, and neither is what another function of the file writes.
  it("drawnInOrderGivesCallsAndElementsAndIgnoresAComment", () => {
    const source = [
      "// acks.drew(early) is told below; <HealthView /> is drawn last.",
      "function Other() {",
      "  acks.drew(0);",
      "  return <HealthView />;",
      "}",
      "export function Screen({ view }: { view: View }) {",
      "  /* acks.drew(view) in a block comment, and <HealthView /> there too */",
      "  const acks = useMemo(() => new AlarmAcks(now), [now]);",
      "  acks.drew(view.alarms.map((alarm) => alarm.id)); // acks.drew(again)",
      "  acks.drew([]);",
      "  HealthView(view);",
      "  return (",
      "    <div class=\"health\">",
      "      <HealthView screen={view} onAck={(id) => void acks.run(id)} />",
      "      <Look.Button>{label(view)}</Look.Button>",
      "    </div>",
      "  );",
      "}",
    ].join("\n");
    expect(drawnInOrder(source, "Screen")).toEqual(["useMemo", "acks.drew", "view.alarms.map", "acks.drew", "HealthView", "<div>", "<HealthView>", "acks.run", "<Look.Button>", "label"]);
    // The comment's call is left out, each of the two calls is listed, and the element stands after them under its own name.
    const drawn = drawnInOrder(source, "Screen");
    expect(drawn.filter((name) => name === "acks.drew")).toHaveLength(2);
    expect(drawn.lastIndexOf("acks.drew")).toBeLessThan(drawn.indexOf("<HealthView>"));
    expect(drawn.indexOf("HealthView")).not.toBe(drawn.indexOf("<HealthView>"));
    // Another function of the file is read by its own name, and a component written as a constant as one written as a function.
    expect(drawnInOrder(source, "Other")).toEqual(["acks.drew", "<HealthView>"]);
    expect(drawnInOrder("const Row = ({ row }: Props) => <li>{line(row)}</li>;\nconst Bare = function () {\n  return a.b.c();\n};", "Row")).toEqual(["<li>", "line"]);
    expect(drawnInOrder("const Row = ({ row }: Props) => <li>{line(row)}</li>;\nconst Bare = function () {\n  return a.b.c();\n};", "Bare")).toEqual(["a.b.c"]);
    // A callee that is no chain of names is named as far as its names go: a call in the chain is `()`, and an optional step a plain one.
    expect(drawnInOrder("function f() {\n  session.resolveTag(tag).then(done);\n  current?.refresh();\n  list[0]();\n}", "f")).toEqual(["session.resolveTag().then", "session.resolveTag", "current.refresh", "list[0]"]);
    // A name the source does not hold is an error, and no empty list: a pin on a function that was renamed fails for that reason.
    expect(() => drawnInOrder(source, "Gone")).toThrow("no function Gone");
  });

  it("theSearchFieldsWordsGoToTheModelAndNowhereElse", () => {
    expect(screen).toContain("onTyped={(text) => history.typed(text)}");
    expect(screen.match(/history\.typed\(/g)).toHaveLength(2);                    // the field's input, and Escape's emptying of it
    // No push, no title and no state takes the field's value: the screen pushes an item's tag and id alone.
    expect(screen.match(/push\(/g)).toHaveLength(1);
    expect(screen).toContain('push({ name: "item", tag: item.tag }, { v: 1, item_id: item.id });');
    expect(screen).not.toMatch(/document\.title|location\.|history\.state|setAttribute/);
    // The field's value is read in one place, its own input's handler, and written in one, from the model's text.
    expect(screen.match(/currentTarget\.value/g)).toHaveLength(1);
    expect(screen.match(/screen\.typed/g)).toHaveLength(1);
  });

  it("aRowsWritesGoThroughCoresRecordAndTheUndoOnlyThroughItsQuestion", () => {
    expect(screen).toContain("writes.run(id, press, (item) => history.markUnread(item));");
    expect(screen).toContain("writes.run(id, press, (item) => openHistoryChat(session, item, inFront, push));");
    expect(screen).toContain("const item = writes.taken(id, press);\n        if (item !== null) undo.ask(item, opener instanceof HTMLElement ? opener : null);");
    expect(screen).toContain("const item = undo.confirm();\n    if (item !== null) writes.during(item.id, () => history.undoDecision(item));");
    for (const once of [/history\.markUnread\(/g, /history\.undoDecision\(/g, /openHistoryChat\(/g]) expect(screen.match(once), String(once)).toHaveLength(1);
    expect(screen).not.toMatch(/flow\.write|flow\.answer|flow\.openChat/);
  });

  it("theScreenPutsItselfWhereTheListenerLooksAndCoreSaysWhatAKeyComesTo", () => {
    expect(screen).toContain("const taker = takerOf(undo, { armed: () => false, act: (action) => taking.current.onKey(action) });");
    expect(screen).toContain("keys.current = taker;");
    expect(screen).toContain("if (keys.current === taker) keys.current = null;");
    expect(screen).toContain('const effect = historyKeyEffect(action, { holder: keyHolder("history", detailTopOf("history", null, null), layout), rows: screen.ids,');
    expect(screen).toContain("return historyKey(effect, {");
    expect(screen).not.toContain("keydown");
    // The root hands the listener the History's taker beside the others, and the frame its screen.
    expect(shell).toContain("{ fleet: fleetKeys.current, top: sideKeys.current, screen: sideScreenOf(entry.value), layout: layout.value },\n    { history: historyKeys.current, health: plainKeys.current, settings: plainKeys.current, review: reviewKeys.current });");
    expect(shell).toContain("keys={historyKeys}");
    expect(shell.match(/<HistoryScreen /g)).toHaveLength(1);
    expect(shell).toContain('const historyList = framed && session !== null && shown === "history" && (');
    expect(shell).toContain("history={historyList}");
  });

  it("thePointerOverTheListIsToldToCoreWithItsKindAndWhetherItComesDown", () => {
    expect(screen).toContain('writes.pointer(id, { x: event.clientX, y: event.clientY, type: event.pointerType, down: event.type === "pointerdown" });');
    expect(screen).toContain("onPointer={pointer} onFocusIn={focusTaken} />");
    expect(screen).not.toContain("still.pointer(");
  });

  it("moreIsAskedForByItsButtonAndWhenItComesIntoView", () => {
    expect(screen.match(/history\.more\(\)/g)).toHaveLength(2);
    expect(screen).toContain("new IntersectionObserver(");
    expect(screen).toContain('if (typeof IntersectionObserver === "undefined") return undefined;');
  });
});
