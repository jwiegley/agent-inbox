// The stream's parts as they are drawn (S5.1, S5.2, S5.7; the look-and-feel
// addendum, 4.3, 4.15 and 6): a row with its test ids and its states, an
// unreachable host's group, the outbox's review row, the arrivals' pill and
// the line of an empty stream. Each is a function of its props that calls no
// hook, read through `expand`; the rows they are given are core's own, made
// by streamScreen over the wire samples. The screen that holds them keeps
// listeners, timers and an observer, and no test here can mount it: what it
// decides is core's or plain code's, held by cases that run it (the rows'
// writes and the list's stillness, the selection, what stands over the list,
// what a row is handed of its controls, the taker of its keys), and what is
// read from its text here is policy (no history written, no style, no
// version kept) and wiring, the lines that join those pieces to the page.
// A browser proves the whole in the end-to-end tests.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7" and the pill's arrow "\u2191".
import { h } from "preact";
import { describe, expect, it } from "vitest";
import type { OutboxEntry } from "../../src/core/store/outbox";
import { filterChoices } from "../../src/core/stream/choices";
import { filterParts } from "../../src/core/stream/tools";
import { StableStream } from "../../src/core/stream/stable";
import type { StreamFilter } from "../../src/core/stream/filter";
import { NO_MARKS } from "../../src/core/stream/local";
import type { LocalState } from "../../src/core/stream/local";
import { StreamModel } from "../../src/core/stream/model";
import { StreamOver } from "../../src/core/stream/over";
import { presentRow } from "../../src/core/stream/row";
import { rowActions } from "../../src/core/stream/rowActions";
import type { RowAction, RowActions } from "../../src/core/stream/rowActions";
import { RowWrites } from "../../src/core/stream/rowWrites";
import { streamScreen } from "../../src/core/stream/screen";
import type { ScreenRow } from "../../src/core/stream/screen";
import { StreamSelection } from "../../src/core/stream/selection";
import * as L from "../../src/core/lines";
import { LIST_SETTLE_MS, REST_MS } from "../../src/core/stream/stillness";
import type { RowPress } from "../../src/core/stream/stillness";
import { decodeHealth } from "../../src/core/wire/health";
import { decodeItem } from "../../src/core/wire/item";
import type { Item } from "../../src/core/wire/item";
import { parseJson } from "../../src/core/wire/json";
import { frontOf, keyDown, pickedBatch, picksAfter, pressOf, takerOf } from "../../src/ui/keys";
import { EndLine } from "../../src/ui/stream/EndLine";
import { FilterBar } from "../../src/ui/stream/FilterBar";
import { FilterForm } from "../../src/ui/stream/FilterSheet";
import { Group } from "../../src/ui/stream/Group";
import { ReviewRow } from "../../src/ui/stream/ReviewRow";
import { ReviewList } from "../../src/ui/stream/ReviewSheet";
import { Row, rowControls, WasRow } from "../../src/ui/stream/Row";
import type { RowControls, RowSwipe } from "../../src/ui/stream/Row";
import { actionCode, menuFocus, RowMenu } from "../../src/ui/stream/RowMenu";
import { NO_SWIPE, SwipeHolder } from "../../src/ui/stream/SwipeRow";
import type { SwipeDrawn, SwipePoint, SwipeSlot } from "../../src/ui/stream/SwipeRow";
import { formItem } from "../support/formVectors";
import { T0 } from "../support/keys";
import { decl, rules } from "../support/css";
import { fixture, readText } from "../support/node";
import { listable } from "../support/session";
import { all, byTestId, expand, textOf } from "../support/vnode";
import type { El } from "../support/vnode";

const LA = "America/Los_Angeles";
const POLL = "qna:2b3b5c56de32", PERMISSION = "qna:9f3c0d1e2a4b";

// The sample is taken as a row of the Inbox (support/session.ts's `listable`): three of stream-basic's samples are no
// rows as they are served, since J123 and J125 (John's words of 2026-12-03), and the cases here hold another rule.
// A decoded sample, with the keys of `overrides` in place of its own.
function item(name: string, overrides: Partial<Item> = {}): Item {
  return { ...listable(decodeItem(parseJson(fixture(name)))), ...overrides };
}

const counts = { unread: 11, blocking: 7, rest: 4, badge: 6, check: 0, unreachable: { clio: 2 }, questions: 7, chats: 2, notices: 2 };
const down = decodeHealth(parseJson('{"hosts":[{"host":"clio","reachable":false,"since":"2026-11-07T21:02:00.000Z","open_items":2,"blocking_items":1}]}'));

// The rows of the screen over `items`, the sections' in order, as a list just opened draws them: with the device's marks `local`, the groups `open`, and
// the session's full-swipe rule `fullSwipe`; `unsubmitted` are the reviews the session could not submit by itself (stream/submits.ts).
function rowsOf(items: Item[], local: LocalState = NO_MARKS, open: string[] = [], fullSwipe = true, unsubmitted: string[] = []): ScreenRow[] {
  const model = new StreamModel(() => T0), list = new StableStream();
  for (const id of unsubmitted) model.unsubmitted.add(id);
  model.update(items, counts, down, local);
  const screen = streamScreen({ view: model.view.get(), list, local, rowCopies: new Map(), openGroups: new Set(open), synced: true, lastSyncedMs: T0, nowMs: T0, timeZone: LA,
    fullSwipe });
  return screen.sections.flatMap((section) => section.rows);
}

// The one row of `items` that is the item `id`'s.
function itemRow(items: Item[], id: string, local: LocalState = NO_MARKS, unsubmitted: string[] = []): Extract<ScreenRow, { type: "item" }> {
  const found = rowsOf(items, local, [], true, unsubmitted).find((row) => row.type === "item" && row.itemId === id);
  if (found === undefined || found.type !== "item") throw new Error("no row of " + id);
  return found;
}

// The row of `item` as core presents it under the device's marks `local`, made without the list: for a form of a row that the list does not draw,
// as that of an item whose answer waits in the outbox, which has no row since J100 (stream/stable.ts).
function presented(of: Item, local: LocalState): Extract<ScreenRow, { type: "item" }> {
  const row = presentRow(of, local, T0, LA);
  return { type: "item", key: of.id, itemId: of.id, row, state: null, positron: of.positron, item: of, grouped: false, run: of.stream === "blocking" ? "blocking" : "rest",
    actions: rowActions(of, local, true, false), whole: true, held: false };
}

// What a row is given beside its row, where a test does not turn on it.
const PLAIN = { kind: "poll", since: "2026-11-07T22:08:10.000Z", selected: false, arrived: false, timeZone: LA, onOpen: (): void => undefined } as const;

// The test ids inside `el`, in document order.
function testIds(el: El): unknown[] {
  return all(el.children, (inner) => inner.props["data-testid"] !== undefined).map((inner) => inner.props["data-testid"]);
}

describe("a row of the stream (S5.2)", () => {
  it("aRowIsALiWhoseControlNamesItWholeAndItsStateAfter", () => {
    const row = itemRow([item("c17-poll")], POLL);
    const opened: string[] = [];
    const [li] = expand(Row({ ...PLAIN, row, onOpen: (id) => opened.push(id) })) as [El];
    expect([li.tag, li.props]).toEqual(["li", { "class": "row", "data-testid": "row", "data-item": POLL, "data-rev": row.item.rev, "data-kind": "poll", "data-run": "blocking", "data-unopened": "true" }]);
    const control = byTestId([li], "row-open");
    expect([control.tag, control.props.type, control.props.class, li.children[0]]).toEqual(["button", "button", "btn btn--row", control]);
    // Its name is the row whole, as core/ spells it for a reader of the page; and it describes itself by its state's element.
    expect(control.props["aria-label"]).toBe("Poll, blocking, ares-pipeline, on hera, 11 minutes ago. Write the migration for file (2) only, or both?");
    expect(control.props["aria-label"]).toBe(row.row.accessibilityLabel);
    const state = li.children[1] as El;
    expect([control.props["aria-describedby"], state.props.id, state.props.class, textOf(state)]).toEqual(["row-state-" + POLL, "row-state-" + POLL, "vh", "unopened"]);
    expect(control.props["aria-current"]).toBeUndefined();
    // The parts, in their order: the dot, the kind's tag, the title, the host after its middle dot, the age, and the line.
    expect(testIds(control)).toEqual(["row-dot", "row-kind", "row-title", "row-host", "row-age", "row-line"]);
    expect(["row-kind", "row-title", "row-host", "row-age", "row-line"].map((id) => textOf(byTestId([li], id)))).toEqual([
      "POLL", "ares-pipeline", "\u00B7 hera", "11m", "Write the migration for file (2) only, or both?"]);
    expect(["row-dot", "row-kind", "row-title", "row-host", "row-line"].map((id) => byTestId([li], id).props.class)).toEqual([
      "row-dot", "tag tag--kind", "row-name", "row-host", "row-line"]);
    expect(byTestId([li], "row-dot").props["aria-hidden"]).toBe("true");
    // The age is a time: the wire time it is counted from, and its exact form for a pointer.
    const age = byTestId([li], "row-age");
    expect([age.tag, age.props.datetime, typeof age.props.title]).toEqual(["time", "2026-11-07T22:08:10.000Z", "string"]);
    // The control opens the row's item.
    (control.props.onClick as () => void)();
    expect(opened).toEqual([POLL]);
  });

  // The row of a question that came back, its answer not delivered (CC-167; core/item/notDelivered.ts): why it is back, hera's line and what he
  // had answered, in a line of its own under the question's, cut as that is and in the danger's colour; the reader's name of the row says it. A
  // row that is a row of what was draws the same. No other row has the line.
  it("aRowOfAQuestionThatCameBackSaysWhyUnderItsQuestion", () => {
    const poll = item("c17-poll");
    const back: Item = { ...poll, answer: { answer_id: "6f1e2d3c-4b5a-4987-8a6b-5c4d3e2f1a0b", by: "app", device_id: "device-1", via: null, path: "screen", choice: "1", choices: null, condition: null,
      text: null, given_at: "2026-11-07T22:18:00.000Z", hold_id: null, due_at: null, decision: null,
      receipt: { state: "undelivered", code: "at_terminal", text: "Not delivered: answer at the terminal", at: "2026-11-07T22:19:00.000Z" } } };
    const SAID = "Not delivered: answer at the terminal \u00B7 Your answer: 1 \u00B7 " + String(poll.options![0]!.label);
    const [li] = expand(Row({ ...PLAIN, row: itemRow([back], POLL) })) as [El];
    const control = byTestId([li], "row-open");
    expect(testIds(control)).toEqual(["row-dot", "row-kind", "row-title", "row-host", "row-age", "row-line", "row-not-delivered"]);
    const line = byTestId([li], "row-not-delivered");
    expect([line.tag, textOf(line), line.props.class]).toEqual(["span", SAID, "row-line row-not-delivered"]);
    expect(String(control.props["aria-label"])).toContain("Write the migration for file (2) only, or both?. " + SAID);
    expect(all(expand(Row({ ...PLAIN, row: itemRow([poll], POLL) })) as El[], (el) => el.props["data-testid"] === "row-not-delivered")).toEqual([]);
    const sheet = readText("src/styles/stream.css");
    expect(decl(sheet, ".stream-row > .row-line.row-not-delivered", "color")).toBe("var(--danger)");
    // The row's two drawings, the row and the row of what was, each have the line after the question's.
    expect(readText("src/ui/stream/Row.tsx").split('{shown.notDelivered !== null && <span class="row-line row-not-delivered" data-testid="row-not-delivered">{shown.notDelivered}</span>}').length).toBe(3);
  });

  // The row of an item an answer of his to which did not go (the device's `returned`; the lead's ruling of 2026-12-05): `Not sent`, in the
  // danger's colour, in the row's first line after the host and before the age, whole, where the title and the host give way to it. The row
  // has no line more for it, so it is as tall as it was; and the reader's name of the row says it too.
  it("aRowWhoseAnswerDidNotGoSaysNotSentInItsFirstLine", () => {
    const row = itemRow([item("c17-poll")], POLL, { ...NO_MARKS, returned: new Set([POLL]) });
    const [li] = expand(Row({ ...PLAIN, row })) as [El];
    const control = byTestId([li], "row-open");
    expect(testIds(control)).toEqual(["row-dot", "row-kind", "row-title", "row-host", "row-not-sent", "row-age", "row-line"]);
    const word = byTestId([li], "row-not-sent");
    expect([word.tag, textOf(word), word.props.class, word.props["data-tone"]]).toEqual(["span", "Not sent", "row-mark row-not-sent", "danger"]);
    expect(all([li], (el) => el.props.class === "stream-row-marks"), "no line of marks comes for it").toEqual([]);
    expect(control.props["aria-label"]).toBe("Poll, blocking, ares-pipeline, on hera, 11 minutes ago. Write the migration for file (2) only, or both?. Not sent");
    // No other row says it.
    expect(all(expand(Row({ ...PLAIN, row: itemRow([item("c17-poll")], POLL) })) as El[], (el) => el.props["data-testid"] === "row-not-sent")).toEqual([]);
    const sheet = readText("src/styles/stream.css");
    expect([decl(sheet, ".stream-row-head > .row-not-sent", "flex"), decl(sheet, ".stream-row-head > .row-not-sent", "white-space")]).toEqual(["none", "nowrap"]);
    expect(decl(readText("src/styles/base.css"), '.row-mark[data-tone="danger"]', "color")).toBe("var(--danger)");
  });

  it("anOpenedRowHasNoDotAndNoStateToSay", () => {
    const row = itemRow([item("c17-poll")], POLL, { ...NO_MARKS, opened: new Set([POLL]) });
    const [li] = expand(Row({ ...PLAIN, row })) as [El];
    expect(li.props["data-unopened"]).toBeUndefined();
    expect(li.children).toHaveLength(1);
    expect(byTestId([li], "row-open").props["aria-describedby"]).toBeUndefined();
    expect(all([li], (el) => el.props["data-testid"] === "row-dot")).toEqual([]);
    // The dot's place is kept, so that the tag stands where it does on a row that has one.
    expect(all([li], (el) => el.props.class === "stream-row-dot").map((el) => el.children)).toEqual([[]]);
  });

  it("aRiskyRowHasItsMarkAndEachMarkItsWords", () => {
    // A permission dialog: `!` beside the tag, hidden from a reader, whose row's name says the risk; its line is the command.
    const risky = itemRow([item("d3-permission")], PERMISSION);
    const [li] = expand(Row({ ...PLAIN, row: risky, kind: "yesno" })) as [El];
    const bang = byTestId([li], "row-bang");
    expect([textOf(bang), bang.props.class, bang.props["data-tone"], bang.props["aria-hidden"], li.props["data-kind"]]).toEqual(["!", "row-mark", "danger", "true", "yesno"]);
    expect(byTestId([li], "row-open").props["aria-label"]).toContain("risky");
    expect(all(expand(Row({ ...PLAIN, row: itemRow([item("c17-poll")], POLL) })) as El[], (el) => el.props["data-testid"] === "row-bang")).toEqual([]);

    // The marks in the row's order: a deadline in the attention's colour, the clock before its time as the look's icon; the others their words.
    const marked = presented(item("c17-poll", { deadline: "2026-11-08T01:00:00.000Z", time_sensitive: { value: true, how: "declared" }, state: "uncertain" }),
      { ...NO_MARKS, queued: new Set([POLL]) });
    const marks = all(expand(Row({ ...PLAIN, row: marked })) as El[], (el) => el.props["data-testid"] === "row-mark");
    expect(marks.map((mark) => [mark.props.class, mark.props["data-tone"], textOf(mark)])).toEqual([
      ["row-mark", "attention", "17:00"], ["row-mark", undefined, "time-sensitive"], ["row-mark", undefined, "Check"], ["row-mark", undefined, "queued"]]);
    expect((marks[0]!.children[0] as El).props["data-icon"]).toBe("clock");
    // A row with no mark and no dimming has no line of marks.
    expect(all(expand(Row({ ...PLAIN, row: itemRow([item("c17-poll")], POLL) })) as El[], (el) => el.props.class === "stream-row-marks")).toEqual([]);
  });

  it("aDimmedRowSaysWhyAndTheStatesAreAttributes", () => {
    const base = item("c17-poll");
    const dimmed = itemRow([{ ...base, marks: { ...base.marks, rereading: true } }], POLL);
    // The row's run is the item's own, as the screen's value gives it (J82): a row of the rest has no bar.
    const [li] = expand(Row({ ...PLAIN, row: { ...dimmed, run: "rest" }, selected: true, arrived: true })) as [El];
    expect([li.props["data-dimmed"], li.props["data-run"], li.props["data-selected"], li.props["data-arrived"], li.props["data-departing"]]).toEqual(["true", "rest", "true", "true", undefined]);
    expect([dimmed.run, (expand(Row({ ...PLAIN, row: dimmed })) as [El])[0].props["data-run"]]).toEqual(["blocking", "blocking"]);
    expect(textOf(byTestId([li], "row-dim"))).toBe("Changed at the terminal: re-reading");
    // The selected row's control says that it is the current one, and the state's words name the dimming first.
    expect(byTestId([li], "row-open").props["aria-current"]).toBe("true");
    expect(textOf(li.children[1] as El)).toBe("Changed at the terminal: re-reading, unopened");
  });

  // J100: a row has no closed form. One whose item John has dealt with is not drawn, so the component draws an item's row and nothing else: no
  // control of it is ever off for the row's sake, and no line is laid over it.
  it("aRowHasNoClosedForm", () => {
    const text = readText("src/ui/stream/Row.tsx");
    expect(text).not.toMatch(/row-closed|aria-disabled|closedControls|data-pending|data-closed/);
    expect(text).toContain('data-testid="row"');
    expect(text).toContain("data-item={row.itemId}");
    expect(readText("src/styles/base.css")).not.toMatch(/row-closed|\.row\[aria-disabled/);
    expect(readText("src/core/stream/screen.ts")).not.toMatch(/type: "closed"/);
  });

  // John's word of 2026-12-03: what he sees does not change under him. A row of what was (stream/stable.ts) is the row as it was last
  // drawn, part for part, and inert: its own control and each option's button disabled where they stood, with the words they had; no
  // button at its end, no menu and no swipe; and the line that says what became of its item, which the row's control is described by.
  it("aRowOfWhatWasIsTheRowItWasInertWithItsLine", () => {
    const of = item("c17-poll");
    const live = presented(of, NO_MARKS);
    const sent = (): Promise<{ type: "held" }> => Promise.resolve({ type: "held" });
    const controls = rowControls(live, { writes: new RowWrites({ answer: sent, swipeAnswer: sent, choose: () => false, submit: sent, write: sent }, () => T0), menuId: null, picked: null }, { onAct: () => undefined, onMenu: () => undefined, onPick: () => undefined });
    const [before] = expand(Row({ ...PLAIN, row: live, controls })) as [El];
    const was: Extract<ScreenRow, { type: "was" }> = { type: "was", key: "was:1:" + of.id, itemId: of.id, stale: "gone", line: L.rowGone, row: live.row, item: of, run: live.run, actions: live.actions, whole: true, held: false };
    const [li] = expand(WasRow({ row: was, kind: "poll", since: PLAIN.since, timeZone: LA, picking: false })) as [El];
    // The same parts with the same words: the title, the line, the kind, and each option's button by its label.
    const words = (el: El): unknown[] => ["row-kind", "row-title", "row-host", "row-age", "row-line"].map((id) => textOf(byTestId([el], id)));
    const options = (el: El): unknown[] => all(byTestId([el], "row-options").children, (one) => one.props["data-testid"] === "row-action").map((one) => [one.props["data-action"], textOf(one)]);
    expect(words(li)).toEqual(words(before));
    expect(options(li).length).toBeGreaterThan(0);
    expect(options(li)).toEqual(options(before));
    // Every control of it is disabled, and it is no item's row to the list's readers: it says whose it was, and what became of it.
    const controlsOf = all([li], (el) => el.tag === "button" || el.tag === "input");
    expect(controlsOf.map((el) => el.props.disabled)).toEqual(controlsOf.map(() => true));
    expect([li.props.class, li.props["data-testid"], li.props["data-item"], li.props["data-was"], li.props["data-stale"], li.props["data-dimmed"]]).toEqual(["row", "row", undefined, of.id, "gone", "true"]);
    const line = byTestId([li], "row-stale"), open = byTestId([li], "row-open");
    expect([textOf(line), line.props.class, open.props["aria-describedby"] === line.props.id]).toEqual(["No longer waiting", "row-stale", true]);
    // Nothing at its end, no menu, no swipe, and no handler of a press on the row.
    expect(all([li], (el) => ["row-more", "swipe-action", "row-menu"].includes(String(el.props["data-testid"])) || el.props.class === "row-actions")).toEqual([]);
    expect(Object.keys(li.props).filter((name) => name.startsWith("on"))).toEqual([]);
    // While the rows are picked it has a disabled checkbox where a row has its own, so that it is laid out as the rows are.
    const [picking] = expand(WasRow({ row: { ...was, stale: "changed", line: L.rowChanged }, kind: "poll", since: PLAIN.since, timeZone: LA, picking: true })) as [El];
    expect([picking.props["data-picking"], all([picking], (el) => el.tag === "input").map((el) => [el.props.type, el.props.class, el.props.disabled]), textOf(byTestId([picking], "row-stale"))])
      .toEqual(["true", [["checkbox", "check", true]], "Changed: see the end"]);
    // The line takes no room in the row: it is laid over the place the row's age stands in, which is where the row's control has its padding
    // (the Agenda look: a row is its control from edge to edge).
    const sheet = rules(readText("src/styles/stream.css"));
    expect(sheet.filter((rule) => rule.selector === ".row > .row-stale").map((rule) => [rule.decls["position"], rule.decls["top"], rule.decls["inset-inline-end"], rule.decls["white-space"]]))
      .toEqual([["absolute", "var(--row-pad-block)", "var(--row-pad-inline)", "nowrap"]]);
    // Its answers are lined and muted, on no fill and at full strength, the recommended one as the rest: over, and not out of reach for a moment.
    // Nothing of the rule changes a button's size, so the row is the box it was.
    expect(sheet.filter((rule) => rule.selector === ".row[data-stale] > .row-options > .btn:disabled").map((rule) => rule.decls))
      .toEqual([{ "opacity": "1", "border-color": "var(--line)", "background-color": "transparent", "color": "var(--text-muted)" }]);
  });

  it("theRowKeepsNothingAndWritesNoWordOfItsOwn", () => {
    const text = readText("src/ui/stream/Row.tsx");
    expect(text).not.toMatch(/useState|useEffect|useRef|useSignal|style=/);
    expect(text).toContain("aria-label={shown.accessibilityLabel}");
  });
});

describe("the rows that are no item's (S4.8, S9.5)", () => {
  const ITEMS = [item("c17-poll"), item("clio-menu"), item("notice-stall"), item("clio-notice")];

  it("aGroupIsARowButtonThatSaysWhetherItIsOpen", () => {
    const [shut] = rowsOf(ITEMS).filter((row) => row.type === "group");
    if (shut?.type !== "group") throw new Error("no group");
    const toggled: string[] = [];
    const [li] = expand(Group({ group: shut, onToggle: (key) => toggled.push(key) })) as [El];
    const control = byTestId([li], "group");
    expect([li.tag, li.props.class, li.children]).toEqual(["li", "stream-group", [control]]);
    expect([control.tag, control.props.class, control.props["aria-expanded"], control.props["data-host"], control.props["data-open"], textOf(control)]).toEqual([
      "button", "btn btn--row", "false", "clio", undefined, "clio unreachable since 13:02 \u00B7 1 item"]);
    expect((control.children[0] as El).props["data-icon"]).toBe("disclose");
    (control.props.onClick as () => void)();
    expect(toggled).toEqual(["unreachable-questions-clio"]);

    // Open, it says so, and its rows stand under it in a list of their own.
    const [open] = rowsOf(ITEMS, NO_MARKS, ["unreachable-questions-clio"]).filter((row) => row.type === "group");
    if (open?.type !== "group") throw new Error("no group");
    const inner = h("li", { "data-testid": "row" });
    const [opened] = expand(Group({ group: open, onToggle: () => undefined, children: inner })) as [El];
    const button = byTestId([opened], "group");
    expect([button.props["aria-expanded"], button.props["data-open"], open.rows.map((row) => row.key)]).toEqual(["true", "true", ["qna:c1c2c3c4c5c6"]]);
    const rows = opened.children[1] as El;
    expect([rows.tag, rows.props.class, rows.children.map((row) => (row as El).props["data-testid"])]).toEqual(["ul", "stream-rows", ["row"]]);

    // A group of what was (core/stream/stable.ts): the same row button with the line it had, which opens and shuts it by the key it stood under, and
    // over its end the line that says what became of it, which the control is described by and which takes no room (stream.css, .row-stale).
    expect([li.props["data-was"], control.props["aria-describedby"]]).toEqual([undefined, undefined]);
    const gone = { ...open, key: "was:1:unreachable-questions-clio", opens: "unreachable-questions-clio", stale: "Changed: see the end" };
    const [stood] = expand(Group({ group: gone, onToggle: (key) => toggled.push(key), children: inner })) as [El];
    const still = byTestId([stood], "group"), said = byTestId([stood], "group-stale");
    expect([stood.props["data-was"], stood.children.length, textOf(still), still.props["aria-expanded"], still.props["aria-describedby"], said.props.id, said.props.class, textOf(said)])
      .toEqual(["true", 3, "clio unreachable since 13:02 \u00B7 1 item", "true", "group-was-was:1:unreachable-questions-clio", "group-was-was:1:unreachable-questions-clio", "row-stale", "Changed: see the end"]);
    (still.props.onClick as () => void)();
    expect(toggled).toEqual(["unreachable-questions-clio", "unreachable-questions-clio"]);
    const sheet = readText("src/styles/stream.css");
    expect(sheet).toContain(".row > .row-stale,\n.stream-group > .row-stale {\n  position: absolute;");
    expect(sheet).toContain('.stream-group[data-was="true"] {\n  position: relative;\n}');
  });

  // J82: one review row, over the answers not sent of both runs, and the first row of the page. It says no run.
  it("theReviewRowIsOneRowButtonOverBothRuns", () => {
    const rows = rowsOf(ITEMS, { ...NO_MARKS, notSent: 3 });
    const review = rows.find((row) => row.type === "review");
    if (review?.type !== "review") throw new Error("no review row");
    expect([rows.filter((row) => row.type === "review").length, rows[0]]).toEqual([1, review]);
    const [li] = expand(ReviewRow({ row: review })) as [El];
    const control = byTestId([li], "review-row");
    expect([li.tag, li.props.class, control.tag, control.props.class, "data-run" in control.props, textOf(control)]).toEqual([
      "li", "stream-group", "button", "btn btn--row", false, "Not sent (3) \u00B7 Review"]);
  });
});

describe("the end of the list and the empty stream's line (S5.7; J91)", () => {
  // J91: the list has no pill. What comes while it is shown stands at its end, and nothing is held behind a control at its top.
  it("theListHasNoPillAndHoldsNoArrival", () => {
    const text = readText("src/ui/stream/StreamScreen.tsx");
    expect(text).not.toMatch(/Pill|setHolding|releaseHeld|data-holding/);
    expect(readText("src/styles/stream.css")).not.toContain("stream-pill");
  });

  it("theEmptyStreamsLineIsOneSentenceInTheRowsPlace", () => {
    const [line] = expand(EndLine({ line: "Nothing waiting \u00B7 synced 14:32:05" })) as [El];
    expect([line.tag, line.props, textOf(line)]).toEqual(["p", { "class": "empty", "data-testid": "stream-clear" }, "Nothing waiting \u00B7 synced 14:32:05"]);
  });
});

// What a row offers without being opened (S5.6): its own buttons, shown under
// a pointer and to the keyboard, its menu, and its checkbox while notices are
// picked. The actions are core's (stream/rowActions.ts); the row draws them.
describe("a row's own buttons, its menu and its checkbox (S5.6)", () => {
  const STEWARD = "stq:nix-steward:nix-4", NOTICE = "page:0123456789abcdef0123456789abcdef";

  // What a row is handed of its controls, where a test does not turn on it: the actions of `of` with the full swipe on.
  function controlsOf(of: Item, more: Partial<RowControls> = {}): RowControls {
    return { actions: rowActions(of, NO_MARKS, true, false), menuOpen: false, busy: false, picked: null, onAct: () => undefined, onMenu: () => undefined,
      onPick: () => undefined, ...more };
  }

  // The row's own buttons, in order, without More.
  function buttons(li: El): El[] {
    return all([li], (el) => el.props["data-testid"] === "row-action");
  }

  // J239: the row of a form answered whole has its question's options as buttons, each under the option's own words,
  // and named as what it does: it opens the form with the option chosen, and answers nothing.
  it("aFormsOptionsAreButtonsNamedAsOpeningTheFormAndAPressIsHandedOnWithItsQuestion", () => {
    const form = formItem("claude", "event");
    const acted: [string, RowAction, RowPress][] = [];
    const [li] = expand(Row({ ...PLAIN, row: presented(form, NO_MARKS), controls: controlsOf(form, { onAct: (id, action, press) => acted.push([id, action, press]) }) })) as [El];
    const options = byTestId([li], "row-options");
    expect(options.children.map((child) => [(child as El).props["data-action"], (child as El).props.class, textOf(child as El), (child as El).props["aria-label"]])).toEqual([
      ["answer:1", "btn", "Moss green", "Open the form with 1: Moss green chosen"], ["answer:2", "btn", "Barn red", "Open the form with 2: Barn red chosen"],
      ["answer:3", "btn", "Slate grey", "Open the form with 3: Slate grey chosen"]]);
    // Nothing is listed in plain words under them: every option shown can be pressed.
    expect(all([li], (el) => el.props["data-testid"] === "row-listed")).toEqual([]);
    (buttons(li)[1]!.props.onClick as (event: unknown) => void)({ detail: 1 });
    expect(acted).toEqual([[form.id, { type: "answer", key: "2", title: "Barn red", label: "Barn red", recommended: false, question: 1 }, { by: "button", clicks: 1 }]]);
    // While the row's writes wait, or it only settles, its option buttons take no press, as an answer's do not.
    const [waiting] = expand(Row({ ...PLAIN, row: presented(form, NO_MARKS), controls: controlsOf(form, { busy: true }) })) as [El];
    expect(buttons(waiting).slice(0, 3).map((button) => button.props.disabled)).toEqual([true, true, true]);
  });

  // J82: a question's options are buttons of its row, shown always, each
  // under the option's own words; the buttons at the row's end are no
  // answers. The row's parts stand in the order Tab walks them: its control,
  // its state, its options in the producer's order, then the buttons at its
  // end with More last.
  it("aRowsOwnButtonsAreItsOptionsThenItsActionsEachNamedAndMoreIsItsLast", () => {
    const poll = item("c17-poll");
    const acted: [string, RowAction, RowPress][] = [], menus: [string, unknown][] = [];
    const controls = controlsOf(poll, { onAct: (id, action, press) => acted.push([id, action, press]), onMenu: (id, opener) => menus.push([id, opener]) });
    const [li] = expand(Row({ ...PLAIN, row: itemRow([poll], POLL), controls })) as [El];
    // The options stand after the row's control and its state, in a holder of their own; the buttons at the row's end in the look's own place for them, after.
    const options = li.children[2] as El, holder = li.children[3] as El;
    expect([li.children.length, options.tag, options.props, holder.tag, holder.props]).toEqual([4, "div", { "class": "row-options", "data-testid": "row-options" }, "div", { class: "row-actions" }]);
    expect((li.children[0] as El).props["data-testid"]).toBe("row-open");
    expect(options.children.map((child) => [(child as El).props["data-testid"], (child as El).props["data-action"]])).toEqual([
      ["row-action", "answer:1"], ["row-action", "answer:2"], ["row-action", "answer:3"]]);
    expect(holder.children.map((child) => (child as El).props["data-testid"])).toEqual(["row-action", "row-more"]);
    expect(buttons(li).map((button) => button.props["data-action"])).toEqual(["answer:1", "answer:2", "answer:3", "read"]);
    // The one option of a form's review, which submits, is the look's primary button too, as on the item's own screen, with no word of a recommendation.
    // Such a review is no row while the session submits it for him (John, 2026-12-03: "I never want to see an Inbox entry whose only button is
    // "Submit answers""); it is one, with its button, where that submit was refused or undone (stream/submits.ts).
    const review = item("c17-poll", { form: { step: 3, steps: 3, review: true, questions: null },
      options: [{ key: "1", label: "Submit answers", description: null, recommended: false, enabled: true, disabled_reason: null }] });
    expect(rowsOf([review])).toEqual([]);
    const [submits] = expand(Row({ ...PLAIN, row: itemRow([review], POLL, NO_MARKS, [POLL]), controls: controlsOf(review) })) as [El];
    expect(buttons(submits).slice(0, 1).map((button) => [button.props.class, textOf(button), button.props["aria-label"]])).toEqual([["btn btn--primary", "Submit answers", "Answer 1: Submit answers"]]);
    // An option is a real button under its option's words, named whole, its words in its name; the recommended one is the look's primary button.
    expect(buttons(li).slice(0, 3).map((button) => [button.tag, button.props.type, button.props.class, textOf(button), button.props["aria-label"]])).toEqual([
      ["button", "button", "btn btn--primary", "File (2) only", "Answer 1: File (2) only, recommended"],
      ["button", "button", "btn", "Both files \u2014 one migration", "Answer 2: Both files \u2014 one migration"],
      ["button", "button", "btn", "Neither: leave caf\u00E9 as is", "Answer 3: Neither: leave caf\u00E9 as is"]]);
    for (const button of buttons(li).slice(0, 3)) expect(String(button.props["aria-label"])).toContain(textOf(button));
    // None is taken out of the Tab order, and none is disabled while the row's writes do not wait.
    expect(buttons(li).map((button) => [button.props.tabIndex, button.props.disabled, button.props["aria-busy"]])).toEqual(buttons(li).map(() => [undefined, undefined, undefined]));
    // Mark read stands back: an icon button with its name.
    const read = buttons(li)[3]!;
    expect([read.props.class, read.props["aria-label"], textOf(read), (read.children[0] as El).props["data-icon"]]).toEqual(["btn btn--icon btn--quiet", "Mark read", "", "check"]);
    // More, the last, is an icon button that says whether its menu is open.
    const more = byTestId([li], "row-more");
    expect([more.props.class, more.props["aria-label"], more.props["aria-expanded"], (more.children[0] as El).props["data-icon"]]).toEqual(["btn btn--icon btn--quiet", "More", "false", "more"]);
    // A press on a button is that action on the row's item, as a press of one of the row's own buttons with the click's own count: a
    // pointer's or a tap's 1, the 2 of a double click's second, the 0 of the keyboard's. A press on More asks for the menu, with the button that asked.
    (buttons(li)[1]!.props.onClick as (event: unknown) => void)({ detail: 1 });
    (read.props.onClick as (event: unknown) => void)({ detail: 2 });
    (buttons(li)[0]!.props.onClick as (event: unknown) => void)({ detail: 0 });
    expect(acted).toEqual([[POLL, { type: "answer", key: "2", title: "Both files \u2014 one migration", label: "Both files \u2014 one migration", recommended: false }, { by: "button", clicks: 1 }],
      [POLL, { type: "read" }, { by: "button", clicks: 2 }],
      [POLL, { type: "answer", key: "1", title: "File (2) only", label: "File (2) only", recommended: true }, { by: "button", clicks: 0 }]]);
    const pressed = { tagName: "BUTTON" };
    (more.props.onClick as (event: unknown) => void)({ currentTarget: pressed });
    expect(menus).toEqual([[POLL, pressed]]);
    // No menu is drawn while it is shut.
    expect(all([li], (el) => el.props["data-testid"] === "row-menu")).toEqual([]);
  });

  // The review's probe of U13 (row-leaves-394), with the rows drawn as the
  // screen draws them, under J100: core's value and core's rows
  // (stream/rowWrites.ts), over a flow that marks an item sending as it is
  // handed its answer. The first row's `1` is pressed; in the drawing made
  // by the click's own microtask that row is gone and the second stands in
  // its place; and its `1`, under the pointer, is drawn waiting and starts
  // nothing.
  it("aSecondPressOnTheButtonThatCameUnderThePointerStartsNothing", () => {
    const SECOND = "qna:aaaaaaaaaaaa";
    const polls = [item("c17-poll"), item("c17-poll", { id: SECOND, tag: "aaaaaaaaaaaaaaaa", since: "2026-11-07T22:07:10.000Z" })];
    const model = new StreamModel(() => T0), list = new StableStream();
    let local: LocalState = NO_MARKS, now = T0;
    const answered: string[] = [];
    const sent = (id: string): Promise<void> => {
      answered.push(id);
      local = { ...local, sending: new Set([...local.sending, id]) };
      model.update(polls, counts, null, local);
      return new Promise(() => undefined);
    };
    const writes = new RowWrites({ answer: (shown) => sent(shown.item.id), swipeAnswer: (shown) => sent(shown.item.id), choose: () => false, submit: (shown) => sent(shown.item.id), write: (_op, shown) => sent(shown?.item.id ?? "") }, () => now);
    const hands = { onAct: (id: string, action: RowAction, press: RowPress): void => void writes.act(id, action, press), onMenu: (): void => undefined, onPick: (): void => undefined };
    // One drawing: the rows of the screen's value, each with what its row is handed, made as the screen makes it (rowControls).
    const draw = (): El[] => {
      const screen = streamScreen({ view: model.view.get(), list, local, rowCopies: new Map(), openGroups: new Set<string>(), synced: true, lastSyncedMs: T0, nowMs: now, timeZone: LA });
      writes.still.marked(new Set([...local.sending, ...local.queued]));
      writes.drew(screen, (id) => list.nthOf(id));
      return screen.sections.flatMap((section) => section.rows).flatMap((row) =>
        (row.type === "item" ? expand(Row({ ...PLAIN, row, controls: rowControls(row, { writes, menuId: null, picked: null }, hands) })) as El[] : []));
    };
    // The buttons of a row that start a write.
    const writers = (li: El): El[] => all([li], (el) => el.props["data-testid"] === "row-action");
    // A click as a browser gives one: none on a button that is disabled.
    const click = (li: El, code: string, detail: number): void => {
      const button = writers(li).find((one) => one.props["data-action"] === code)!;
      if (button.props.disabled !== true) (button.props.onClick as (event: unknown) => void)({ detail });
    };
    const states = (li: El): unknown[] => writers(li).map((button) => [button.props["data-action"], button.props.disabled, button.props["aria-busy"]]);
    const LIVE = [["answer:1", undefined, undefined], ["answer:2", undefined, undefined], ["answer:3", undefined, undefined], ["read", undefined, undefined]];
    model.update(polls, counts, null, local);
    draw();
    now += 5_000;
    // The pointer comes over the first row, to its `1`.
    writes.still.pointer(null, 600, 100);
    writes.still.pointer(POLL, 640, 120);
    let rows = draw();
    expect([rows.map((li) => li.props["data-item"]), states(rows[0]!)]).toEqual([[POLL, SECOND], LIVE]);
    click(rows[0]!, "answer:1", 1);
    expect(answered).toEqual([POLL]);
    // With no await: the drawing the signal's change asks for. The first row is gone (J100), and the second item's row is the first drawn, its
    // writes waiting; More, which starts none, is not.
    rows = draw();
    expect([rows.map((li) => [li.props["data-testid"], li.props["data-item"]]), states(rows[0]!)]).toEqual([[["row", SECOND]], LIVE.map(([code]) => [code, true, "true"])]);
    expect(byTestId([rows[0]!], "row-more").props.disabled).toBeUndefined();
    click(rows[0]!, "answer:1", 2);
    click(rows[0]!, "read", 2);
    expect(answered).toEqual([POLL]);
    // And were a click delivered all the same, the rows take none: the press is judged again where it lands. Nor do they take one for the item that left.
    for (const detail of [1, 2]) (writers(rows[0]!)[0]!.props.onClick as (event: unknown) => void)({ detail });
    writes.act(POLL, { type: "read" }, { by: "menu", clicks: 1 });
    expect(answered).toEqual([POLL]);
    // The settle time passed, and the pointer at rest where it was: the buttons are drawn live, and the row his own answer brought up answers his next
    // click, with no move of the pointer and though a browser counts it the second of a run (John's word of 2026-12-02, and the ruling with it;
    // stillness.ts). Nothing was refused.
    now += LIST_SETTLE_MS;
    rows = draw();
    expect(states(rows[0]!)).toEqual(LIVE);
    click(rows[0]!, "answer:1", 2);
    expect([answered, writes.still.refused.get()]).toEqual([[POLL, SECOND], 0]);
  });

  // The same two rows, and a hand that is still (John's word of 2026-12-02): the row under his pointer leaves, by his own answer or at hera's word, and
  // he presses the row that came up under it with the pointer where it is. After his own answer that row answers from its settle time's end. After
  // another hand's move his click is refused and counted inside the row's rest time, and the one after it answers; once the rest time has passed his
  // first click answers. Before, neither did, however long he waited, and nothing was said.
  it("theRowThatCameUpUnderAStillPointerAnswersByWhoseHandMovedIt", () => {
    const SECOND = "qna:aaaaaaaaaaaa";
    const polls = [item("c17-poll"), item("c17-poll", { id: SECOND, tag: "aaaaaaaaaaaaaaaa", since: "2026-11-07T22:07:10.000Z" })];
    const after = (ms: number, own: boolean): { answered: string[]; refused: () => number; click: (detail: number) => void } => {
      const model = new StreamModel(() => T0), list = new StableStream();
      let local: LocalState = NO_MARKS, now = T0;
      const answered: string[] = [];
      const sent = (id: string): Promise<void> => {
        answered.push(id);
        local = { ...local, sending: new Set([...local.sending, id]) };
        model.update(polls, counts, null, local);
        return new Promise(() => undefined);
      };
      const writes = new RowWrites({ answer: (shown) => sent(shown.item.id), swipeAnswer: (shown) => sent(shown.item.id), choose: () => false, submit: (shown) => sent(shown.item.id), write: (_op, shown) => sent(shown?.item.id ?? "") }, () => now);
      const hands = { onAct: (id: string, action: RowAction, press: RowPress): void => void writes.act(id, action, press), onMenu: (): void => undefined, onPick: (): void => undefined };
      const draw = (): El[] => {
        const screen = streamScreen({ view: model.view.get(), list, local, rowCopies: new Map(), openGroups: new Set<string>(), synced: true, lastSyncedMs: T0, nowMs: now, timeZone: LA });
        // As the screen says it, before the rows are told of the drawing.
        writes.still.marked(new Set([...local.sending, ...local.queued]));
        writes.drew(screen, (id) => list.nthOf(id));
        return screen.sections.flatMap((section) => section.rows).flatMap((row) =>
          (row.type === "item" ? expand(Row({ ...PLAIN, row, controls: rowControls(row, { writes, menuId: null, picked: null }, hands) })) as El[] : []));
      };
      // A click as a browser gives one: none on a button that is disabled.
      const click = (detail: number): void => {
        const button = all([draw()[0]!], (el) => el.props["data-testid"] === "row-action").find((one) => one.props["data-action"] === "answer:1")!;
        if (button.props.disabled !== true) (button.props.onClick as (event: unknown) => void)({ detail });
      };
      model.update(polls, counts, null, local);
      draw();
      now += 5_000;
      writes.still.pointer(null, 600, 100);
      writes.still.pointer(POLL, 640, 120);
      // His own answer, by the first row's `1`; or hera's word that the first question is no longer of the stream.
      if (own) click(1);
      else model.update([polls[1]!], counts, null, local);
      draw();
      now += ms;
      return { answered, refused: () => writes.still.refused.get(), click };
    };
    // After his own answer. Inside the settle time the button is drawn waiting, and a browser gives it no click.
    const waiting = after(LIST_SETTLE_MS - 1, true);
    waiting.click(1);
    expect([waiting.answered, waiting.refused()]).toEqual([[POLL], 0]);
    // From its end his click answers, whatever its count, and nothing is refused.
    for (const [ms, detail] of [[LIST_SETTLE_MS, 1], [400, 2], [REST_MS - 1, 1], [REST_MS, 3], [3_000, 1]] as const) {
      const next = after(ms, true);
      next.click(detail);
      expect([next.answered, next.refused()], String(ms)).toEqual([[POLL, SECOND], 0]);
    }
    // After another hand's move. Inside the rest time: refused and counted, and the next press answers.
    for (const ms of [LIST_SETTLE_MS, REST_MS - 1]) {
      const resting = after(ms, false);
      resting.click(1);
      expect([resting.answered, resting.refused()], String(ms)).toEqual([[], 1]);
      resting.click(1);
      expect([resting.answered, resting.refused()], String(ms)).toEqual([[SECOND], 1]);
    }
    // Once it has passed: his click answers, and nothing was refused.
    for (const ms of [REST_MS, 3_000]) {
      const rested = after(ms, false);
      rested.click(1);
      expect([rested.answered, rested.refused()], String(ms)).toEqual([[SECOND], 0]);
    }
    // The screen tells the stillness which rows John's own writes hold before it tells the rows of the drawing; and it says each refusal on the page's
    // passing notice, anew each time, and nothing else.
    const screen = readText("src/ui/stream/StreamScreen.tsx");
    expect(screen).toContain("  writes.still.marked(new Set([...local.sending, ...local.queued]));\n  writes.drew(screen, (id) => stable.nthOf(id));");
    // No drawing of the list is of no row since J207 took the idle cover away: the rows' record has no word for one, and the screen says none.
    expect(screen).not.toContain("drewNone");
    expect(readText("src/core/stream/rowWrites.ts")).not.toContain("drewNone");
    expect(screen).toContain("useEffect(() => writes.still.refused.subscribe(() => {\n    session.line.set(null);\n    session.line.set(L.listMoved);\n  }), [writes, session]);");
    expect(L.listMoved).toBe("The list moved. Press again.");
  });

  // The lens seat's mutant M3 (the screens' review, U18): the stream's
  // `sheetOpen` always false. Under a row's menu, the filter or the review,
  // no key answers the selected row or marks it read, though the row is
  // selected, has the focus and is on screen; Escape shuts what is open. The
  // taker is the one the screen makes, of core's record of what stands over
  // the list; the listener's step is keyDown; and a key that reaches the
  // screen goes, as the screen sends it, to core's rows over a flow that
  // notes what it is handed.
  it("underWhatStandsOverTheListNoKeyAnswersARowAndEscapeShutsIt", () => {
    const poll = item("c17-poll");
    const model = new StreamModel(() => T0), list = new StableStream();
    let now = T0;
    const made: string[] = [];
    const sent = (what: string): Promise<void> => {
      made.push(what);
      return new Promise(() => undefined);
    };
    const writes = new RowWrites({ answer: (shown, key) => sent(shown.item.id + " answer " + key), swipeAnswer: (shown, key) => sent(shown.item.id + " swipe " + key), choose: () => false,
      submit: (shown) => sent(shown.item.id + " submit"), write: (op, shown) => sent((shown?.item.id ?? "") + " " + op.type) }, () => now);
    model.update([poll], counts, null, NO_MARKS);
    writes.drew(streamScreen({ view: model.view.get(), list, local: NO_MARKS, rowCopies: new Map(), openGroups: new Set<string>(), synced: true, lastSyncedMs: T0, nowMs: now,
      timeZone: LA }), (id) => list.nthOf(id));
    now += 5_000;
    const selection = new StreamSelection();
    selection.selected.set(POLL);
    const over = new StreamOver((id) => writes.still.movesOf(id));
    const handed: string[] = [];
    const taker = takerOf(over, { armed: () => false, act: (action) => {
      handed.push(action.type);
      if (action.type === "escape") {
        if (!over.covers()) return false;
        over.shut();
        return true;
      }
      return writes.key(action, selection, { model: list, openGroups: new Set<string>(), local: NO_MARKS, focused: () => POLL, inView: () => true }) !== null;
    } });
    const key = (name: string, on: string): boolean => keyDown({ tagName: on }, pressOf({ key: name, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, repeat: false,
      isComposing: false }), frontOf("stream", taker, null));
    const opens: [string, () => void][] = [["menu", () => void over.toggleMenu(POLL, list.nthOf(POLL))], ["filter", () => void over.toggleFilter()], ["review", () => over.review()]];
    for (const [name, open] of opens) {
      open();
      expect(over.covers(), name).toBe(true);
      for (const on of ["BUTTON", "BODY"]) for (const pressed of ["1", "2", "3", "y", "n", "e", "j", "o", "Enter"]) expect(key(pressed, on), name + " " + pressed + " " + on).toBe(false);
      expect([handed, made], name).toEqual([[], []]);
      expect([key("Escape", "BUTTON"), over.covers(), handed.splice(0), made], name).toEqual([true, false, ["escape"], []]);
    }
    // With nothing over the list the same digit answers the selected row.
    expect([key("1", "BUTTON"), handed, made]).toEqual([true, ["choose"], [POLL + " answer 1"]]);
  });

  // The lens seat's mutant M4 (the screens' review, U18): a row's `busy`
  // always false. What a row is handed of its controls is made in plain code
  // (rowControls), from core's rows: its writes are drawn waiting while those
  // rows say they wait, as a row just come to its place does and one whose
  // write is under way, and live otherwise. Counting what is sent cannot show
  // this, since the rows refuse a second write themselves: it is read off the
  // buttons as drawn. The menu that is open and the notice that is picked are
  // each the row's own.
  it("aRowsControlsAreDrawnWaitingWhileCoresRowsSayItsWritesWait", () => {
    const poll = item("c17-poll"), notice = item("notice-stall");
    const model = new StreamModel(() => T0), list = new StableStream();
    let now = T0;
    const made: string[] = [];
    const sent = (what: string): Promise<void> => {
      made.push(what);
      return new Promise(() => undefined);
    };
    const writes = new RowWrites({ answer: (shown, key) => sent(shown.item.id + " answer " + key), swipeAnswer: (shown, key) => sent(shown.item.id + " swipe " + key), choose: () => false,
      submit: (shown) => sent(shown.item.id + " submit"), write: (op, shown) => sent((shown?.item.id ?? "") + " " + op.type) }, () => now);
    const hands = { onAct: (id: string, action: RowAction, press: RowPress): void => void writes.act(id, action, press), onMenu: (): void => undefined, onPick: (): void => undefined };
    model.update([poll, notice], counts, null, NO_MARKS);
    // One drawing, as the screen makes it: the rows are told of it, and each row is handed its controls. The row of the poll, drawn.
    const draw = (menuId: string | null = null, picked: ReadonlySet<string> | null = null): { li: El; controls: RowControls; other: RowControls } => {
      const screen = streamScreen({ view: model.view.get(), list, local: NO_MARKS, rowCopies: new Map(), openGroups: new Set<string>(), synced: true, lastSyncedMs: T0, nowMs: now,
        timeZone: LA });
      writes.drew(screen, (id) => list.nthOf(id));
      const rows = screen.sections.flatMap((section) => section.rows).flatMap((row) => (row.type === "item" ? [row] : []));
      const of = (id: string): RowControls => rowControls(rows.find((row) => row.itemId === id)!, { writes, menuId, picked }, hands);
      const controls = of(POLL);
      const [li] = expand(Row({ ...PLAIN, row: rows.find((row) => row.itemId === POLL)!, controls })) as [El];
      return { li, controls, other: of(NOTICE) };
    };
    const state = (el: El): unknown[] => [el.props["data-action"], el.props.disabled, el.props["aria-busy"]];
    const WAITING = [["answer:1", true, "true"], ["answer:2", true, "true"], ["answer:3", true, "true"], ["read", true, "true"]];
    const LIVE = [["answer:1", undefined, undefined], ["answer:2", undefined, undefined], ["answer:3", undefined, undefined], ["read", undefined, undefined]];
    // The list's first drawing: every row has just come to its place, and its writes wait. More, which starts none, does not. A wait that is the row's settle
    // time alone is said so, and each button says it settles, by which it is drawn as ready (John's word of 2026-12-02).
    const settling = (li: El): unknown[] => buttons(li).map((el) => el.props["data-settling"]);
    let row = draw();
    expect([row.controls.busy, row.other.busy, buttons(row.li).map(state), byTestId([row.li], "row-more").props.disabled]).toEqual(["settling", "settling", WAITING, undefined]);
    expect(settling(row.li)).toEqual(["true", "true", "true", "true"]);
    now += LIST_SETTLE_MS - 1;
    expect([draw().controls.busy, buttons(draw().li).map(state)]).toEqual(["settling", WAITING]);
    // Once the row has stood for its time they are live.
    now += 1;
    row = draw();
    expect([row.controls.busy, row.other.busy, buttons(row.li).map(state)]).toEqual([false, false, LIVE]);
    // A write of the row's is under way: its writes wait again, in the menu too, and the other row's do not.
    writes.still.pointer(null, 600, 100);
    writes.still.pointer(POLL, 640, 120);
    (buttons(row.li)[0]!.props.onClick as (event: unknown) => void)({ detail: 1 });
    expect(made).toEqual([POLL + " answer 1"]);
    row = draw(POLL);
    expect([row.controls.busy, row.other.busy, buttons(row.li).map(state)]).toEqual([true, false, WAITING]);
    expect(settling(row.li)).toEqual([undefined, undefined, undefined, undefined]);
    expect(all([row.li], (el) => el.props["data-testid"] === "menu-item").map(state)).toEqual([["answer:1", true, "true"], ["answer:2", true, "true"], ["answer:3", true, "true"],
      ["read", true, "true"], ["pane", undefined, undefined], ["noise", true, "true"], ["copy", undefined, undefined]]);
    // The rest of what a row is handed: its actions are core's, under the full-swipe rule it is given; the menu that is open is the one of its own item; a notice's
    // pick is its own while notices are picked, and no other kind of row has one.
    expect([row.controls.menuOpen, row.other.menuOpen, row.controls.picked, row.other.picked]).toEqual([true, false, null, null]);
    expect(row.controls.actions).toEqual(rowActions(poll, NO_MARKS, true, false));
    const picking = draw(null, new Set([NOTICE]));
    expect([picking.controls.menuOpen, picking.controls.picked, picking.other.picked, draw(null, new Set<string>()).other.picked]).toEqual([false, null, true, false]);
    expect([picking.controls.onAct, picking.controls.onMenu, picking.controls.onPick]).toEqual([hands.onAct, hands.onMenu, hands.onPick]);
  });

  // What a row's actions are made of (the screens' second review, of slice
  // V): the row's own place in an unreachable host's group, the device's
  // marks and the session's full-swipe rule, each as the drawing holds it.
  // The drawn actions are the guard here: the rows' writes judge no group for
  // a button or a swipe, and a swipe is offered what the row is handed. So
  // each row is drawn through rowControls, and its buttons and its swipe's
  // offer are read: a row of an open unreachable host's group offers Open
  // alone on its leading edge, Mark read alone at its end (Open too until
  // J253), and no full swipe at either edge; a row whose answer is sending or
  // queued offers no answer again; and with the full swipe off the
  // recommended option keeps its place and no swipe commits it.
  it("aRowsActionsFollowItsUnreachableGroupItsAnswerOnItsWayAndTheFullSwipeRule", () => {
    const CLIO_MENU = "qna:c1c2c3c4c5c6", CLIO_NOTICE = "page:00112233445566778899aabbccddeeff";
    const poll = item("c17-poll"), menu = item("clio-menu"), notice = item("notice-stall"), away = item("clio-notice");
    const hands = { onAct: (): void => undefined, onMenu: (): void => undefined, onPick: (): void => undefined };
    const writes = { waits: (): boolean => false };
    // Every item's row of a drawing, a group's rows among them.
    const itemRows = (rows: ScreenRow[]): Extract<ScreenRow, { type: "item" }>[] =>
      rows.flatMap((row) => (row.type === "item" ? [row] : row.type === "group" ? itemRows(row.rows) : []));
    // The row of `id` as the screen hands it its controls: its own buttons as drawn, and what a swipe on it is offered. What a row offers is the
    // list's to say as it draws the row, under the marks and the rule of that drawing (rowsOf).
    const read = (rows: ScreenRow[], id: string): unknown[] => {
      const row = itemRows(rows).find((one) => one.itemId === id)!;
      const controls = rowControls(row, { writes, menuId: null, picked: null }, hands);
      const [li] = expand(Row({ ...PLAIN, row, controls })) as [El];
      const offer = controls.actions;
      return [row.grouped, buttons(li).map((button) => button.props["data-action"]), offer.leading.map(actionCode), offer.leadingFullSwipe, offer.trailingFullSwipe];
    };
    const ITEMS = [poll, menu, notice, away];
    const open = rowsOf(ITEMS, NO_MARKS, ["unreachable-questions-clio", "unreachable-notices-clio"]);
    // Outside a group, a routine poll's row answers, the recommended option by a full swipe, and a notice is marked read by one.
    expect(read(open, POLL)).toEqual([false, ["answer:1", "answer:2", "answer:3", "read"], ["answer:1", "answer:2", "answer:3"], true, false]);
    expect(read(open, NOTICE)).toEqual([false, ["read"], ["open"], false, true]);
    // In its unreachable host's open group the same kind of row offers Open only: no answer, and no full swipe at either edge.
    expect(read(open, CLIO_MENU)).toEqual([true, ["read"], ["open"], false, false]);
    expect(read(open, CLIO_NOTICE)).toEqual([true, ["read"], ["open"], false, false]);
    // A row whose answer waits in the outbox, as core presents it: no answer is offered again. (The list draws no row of it, nor of one whose answer
    // is on its way, since J100: stable.test.ts.)
    const queued = { ...NO_MARKS, queued: new Set([POLL]) };
    expect(read([presented(poll, queued)], POLL)).toEqual([false, ["read"], ["open"], false, false]);
    expect(rowsOf(ITEMS, queued).some((row) => row.type === "item" && row.itemId === POLL)).toBe(false);
    // The full swipe: on, the recommended option stands first and a full swipe commits it; off, the producer's order stands and no leading swipe is full.
    const second = item("c17-poll", { options: poll.options!.map((option, place) => ({ ...option, recommended: place === 1 })) });
    const on = rowsOf([second, notice]), off = rowsOf([second, notice], NO_MARKS, [], false);
    // The row's option buttons keep the producer's order either way, the order a digit answers in.
    expect(read(on, POLL)).toEqual([false, ["answer:1", "answer:2", "answer:3", "read"], ["answer:2", "answer:1", "answer:3"], true, false]);
    expect(read(off, POLL)).toEqual([false, ["answer:1", "answer:2", "answer:3", "read"], ["answer:1", "answer:2", "answer:3"], false, false]);
    // The trailing full swipe, which answers nothing, is not the rule's.
    expect(read(off, NOTICE)).toEqual([false, ["read"], ["open"], false, true]);
  });

  // J82: a yes/no's row shows Yes and No; Tab walks the row's control, its
  // options in their order, then the buttons at its end; and the sheet lets a
  // long option wrap inside the row, which grows taller and never wider.
  it("aYesNosRowShowsYesAndNoInTabOrderAndALongOptionWrapsInsideTheRow", () => {
    const long = "Yes, and rebuild every derivation that depends on it before the next switch";
    const base = item("c17-poll").options![0]!;
    const yesno = item("c17-poll", { kind: "yesno", options: [{ ...base, key: "y", label: long, recommended: false }, { ...base, key: "n", label: "No", recommended: false }] });
    const [li] = expand(Row({ ...PLAIN, kind: "yesno", row: itemRow([yesno], POLL), controls: controlsOf(yesno) })) as [El];
    expect(buttons(li).map((button) => [button.props["data-action"], textOf(button), button.props["aria-label"]])).toEqual([
      ["answer:y", long, "Answer y: " + long], ["answer:n", "No", "Answer n: No"], ["read", "", "Mark read"]]);
    // Every control of the row is a real button, in the page's own order, which is Tab's: nothing sets a tab index.
    const controls = all([li], (el) => el.tag === "button");
    expect(controls.map((button) => button.props["data-action"] ?? button.props["data-testid"])).toEqual(["row-open", "answer:y", "answer:n", "read", "row-more"]);
    expect(controls.map((button) => [button.props.type, button.props.tabIndex])).toEqual(controls.map(() => ["button", undefined]));
    // The label is the button's own, which wraps and is never cut (.btn-label).
    expect(all([buttons(li)[0]!], (el) => el.props.class === "btn-label").map(textOf)).toEqual([long]);
    const sheet = rules(readText("src/styles/stream.css"));
    const of = (selector: string, media: string | null = null): Record<string, string> | undefined =>
      sheet.find((rule) => rule.selector === selector && rule.media === media)?.decls;
    // At every width the options stand in the column of the row's lines, under the question: inset by the kind's
    // column, the gap after it and the control's own inset, which are the row's own (.stream-row, .btn), and apart
    // by the gap of the row's columns, half a rem, so that each is a target of its own. No rule of a width changes it.
    expect(of(".row-options")).toEqual({
      "display": "flex", "flex-wrap": "wrap", "gap": "var(--s-4)", "padding-block-start": "var(--s-3)", "padding-block-end": "var(--row-pad-block)",
      "padding-inline": "calc(var(--col-kind) + var(--s-4) + var(--row-pad-inline)) var(--row-pad-inline)",
    });
    // A row of the stream is its control from edge to edge (Agenda): the row's padding is the control's, so that the inset above is the control's
    // own and the rule under the row is as wide as the list.
    // A section's head, a row of the same list, is ruled as the rows are: the rule under it stands between the head and whatever row is
    // under it, its first at rest and the one that passes while the head is kept at the scroller's top. It is drawn inside the head and
    // takes no room, so that the head is as tall as the room the scroller keeps a row clear of (base.css, .col--list > .scroll).
    expect(of(".stream-list > .run-head")).toEqual({ "box-shadow": "inset 0 -1px 0 var(--line)" });
    expect(of(".stream-rows > .row")).toEqual({ "padding": "0" });
    expect(of(".stream-rows > .row > .btn--row")).toEqual({ "min-height": "var(--row-min)", "padding": "var(--row-pad-block) var(--row-pad-inline)" });
    expect(of(".stream-row")?.["grid-template-columns"]).toBe("var(--col-kind) minmax(0, 1fr)");
    expect(of(".stream-row")?.["column-gap"]).toBe("var(--s-4)");
    // A quick answer is a small button, and a real target still: it says no height and no width of its own, so that its least size either way
    // is every control's (.btn), which follows the pointer (--control-min: 1.75rem with a fine pointer, 2.75rem with a coarse one).
    expect(of(".row-options > .btn")).toEqual({ "max-width": "100%", "text-align": "start", "font-size": "var(--fs-meta)", "padding": "var(--s-1) var(--s-4)" });
    const button = rules(readText("src/styles/base.css")).find((rule) => rule.selector === ".btn" && rule.media === null)?.decls;
    expect([button?.["min-height"], button?.["min-width"]]).toEqual(["var(--control-min)", "var(--control-min)"]);
    expect(sheet.filter((rule) => rule.selector.includes(".row-options") && Object.keys(rule.decls).some((name) => /^(?:min-|max-)?height$|^min-width$|^width$/.test(name)))
      .map((rule) => rule.selector)).toEqual([]);
    expect(sheet.filter((rule) => rule.selector === ".row-options").map((rule) => rule.media)).toEqual([null]);
    // They are shown always and stand in the page's flow: no rule hides them, takes the pointer from them or lifts them over the row.
    const theirs = [...sheet, ...rules(readText("src/styles/base.css"))].filter((rule) => rule.selector.includes(".row-options"));
    const named = (rule: { decls: Record<string, string> }): string[] => Object.keys(rule.decls).filter((name) => ["opacity", "pointer-events", "position", "display", "visibility", "white-space", "overflow"].includes(name));
    // One rule more names their strength, and gives it back whole: the answers of a row of what was, which a disabled button's half would
    // draw as a fault on the accent's fill (aRowOfWhatWasIsTheRowItWasInertWithItsLine's own pin of the rule).
    expect(theirs.filter((rule) => named(rule).length > 0).map((rule) => [rule.selector, named(rule)]))
      .toEqual([[".row-options", ["display"]], [".row[data-stale] > .row-options > .btn:disabled", ["opacity"]]]);
    expect(rules(readText("src/styles/base.css")).find((rule) => rule.selector === ".btn-label" && rule.media === null)?.decls).toEqual({ "overflow-wrap": "anywhere" });
  });

  // The owner's ruling of 2026-11-30: a row never hides its item's options
  // because they cannot be pressed. It lists them in plain words where the
  // option buttons would stand, with no button among them, and under them
  // the one line of why; a question it answers keeps its buttons and lists
  // its disabled options after them. Since J123 (John's word of 2026-12-03:
  // "I should never see entries in the inbox that I cannot interact with")
  // an item hera marks `needs_pane` is no row at all, which is how such an
  // item most often came; a row whose options hera serves disabled without
  // that mark, its Reply or its Chat or its Mark read still his, is drawn so.
  it("aRowListsTheOptionsThatCannotBePressedInPlainWordsWithTheirReason", () => {
    const served = "Answer at the terminal: ares-pipeline on hera";
    const base = item("c17-poll").options![0]!;
    const off = (key: string, label: string) => ({ ...base, key, label, recommended: false, enabled: false, disabled_reason: served });
    const paused = item("c17-poll", { options: [off("1", "Yes, finish the checkpoint"), off("2", "Keep paused")] });
    // The same item marked `needs_pane` is no row of the list.
    expect(() => itemRow([{ ...paused, marks: { ...paused.marks, needs_pane: "Needs the pane for now" } }], POLL)).toThrow("no row of " + POLL);
    const [li] = expand(Row({ ...PLAIN, row: itemRow([paused], POLL), controls: controlsOf(paused) })) as [El];
    const listed = byTestId([li], "row-listed");
    expect([listed.tag, listed.props.class, li.children.indexOf(listed), all([li], (el) => el.props.class === "row-options")]).toEqual(["div", "row-listed", 2, []]);
    expect(all([listed], (el) => el.props["data-testid"] === "row-listed-option").map((one) => [one.tag, textOf(one)])).toEqual([["li", "Yes, finish the checkpoint"], ["li", "Keep paused"]]);
    expect([textOf(byTestId([listed], "row-listed-reason")), all([listed], (el) => el.tag === "button"), all([li], (el) => String(el.props["data-action"] ?? "").startsWith("answer:"))])
      .toEqual([served, [], []]);
    // Mixed: the enabled option is a button, the disabled one is listed after the buttons, and past four places the list ends in More options, in words.
    const mixed = item("c17-poll", { options: [{ ...base, key: "1", label: "Go", recommended: false }, off("2", "Keep paused"), off("3", "C"), off("4", "D"), off("5", "E")] });
    const [both] = expand(Row({ ...PLAIN, row: itemRow([mixed], POLL), controls: controlsOf(mixed) })) as [El];
    expect([(both.children[2] as El).props.class, (both.children[3] as El).props.class, buttons(both).map((button) => button.props["data-action"])]).toEqual(["row-options", "row-listed", ["answer:1", "read"]]);
    expect(all([byTestId([both], "row-listed")], (el) => el.tag === "li").map((one) => [one.props["data-testid"], textOf(one)])).toEqual([
      ["row-listed-option", "Keep paused"], ["row-listed-option", "C"], ["row-listed-option", "D"], ["row-listed-more", "More options"]]);
    // A row whose every option is a button lists nothing.
    const plain = item("c17-poll");
    expect(all(expand(Row({ ...PLAIN, row: itemRow([plain], POLL), controls: controlsOf(plain) })), (el) => el.props["data-testid"] === "row-listed")).toEqual([]);
  });

  // John's word of 2026-12-03, 11:04 (98af9b4b): a risky or protected item's row has its option buttons, in the danger's outline, where it
  // listed its options in plain words and offered Open alone: "A row never shows what he cannot act on" (J123). Mark read stands after them, and
  // Open stood before it until J253 (John, 2026-12-21: "I don't need open, because clicking on the item already opens it").
  it("aRiskyRowOffersMarkReadAndAStewardsItsChat", () => {
    const risky = item("d3-permission");
    const [li] = expand(Row({ ...PLAIN, row: itemRow([risky], PERMISSION), controls: controlsOf(risky) })) as [El];
    expect(buttons(li).map((button) => [button.props["data-action"], button.props.class, textOf(button), button.props["aria-label"]])).toEqual([
      ["answer:1", "btn btn--danger", "Yes", "Answer 1: Yes"], ["answer:2", "btn btn--danger", "No", "Answer 2: No"],
      ["read", "btn btn--icon btn--quiet", "", "Mark read"]]);
    const steward = item("c17-steward");
    const [asked] = expand(Row({ ...PLAIN, row: itemRow([steward], steward.id), controls: controlsOf(steward) })) as [El];
    expect(steward.id).toBe(STEWARD);
    expect(buttons(asked).map((button) => [button.props["data-action"], button.props["aria-label"]])).toEqual([["read", "Mark read"], ["chat", "Chat"]]);
    expect((buttons(asked)[1]!.children[0] as El).props["data-icon"]).toBe("chat");
    // More options than a row shows (J82; the ruling Q27 before it). A row shows four of its options as buttons, under their words, and a row of more than
    // four ends them with More options, under its words, which opens the item. The buttons at the row's end are the same on a row of any number of options,
    // Mark read and the menu's More: no answer stands there, and the row draws its menu's button always.
    const optionsOf = (count: number): Item["options"] => Array.from({ length: count }, (_, n) => ({ ...item("c17-poll").options![0]!, key: String(n + 1), label: "Lane " + String(n + 1), recommended: false }));
    const partsOf = (holder: El | undefined): unknown[] => ((holder?.children ?? []) as El[]).map((button) => [
      button.props["data-testid"], button.props["data-action"], button.props.class, textOf(button), button.props["aria-label"], (button.children[0] as El | undefined)?.props?.["data-icon"]]);
    const shown = (li: El): unknown[] => partsOf(all([li], (el) => el.props.class === "row-options")[0]);
    const cluster = (li: El): unknown[] => partsOf(all([li], (el) => el.props.class === "row-actions")[0]);
    const answers = (count: number): unknown[] => Array.from({ length: count }, (_, n) => ["row-action", "answer:" + String(n + 1), "btn", "Lane " + String(n + 1), "Answer " + String(n + 1) + ": Lane " + String(n + 1), undefined]);
    const atEnd = [["row-action", "read", "btn btn--icon btn--quiet", "", "Mark read", "check"], ["row-more", undefined, "btn btn--icon btn--quiet", "", "More", "more"]];
    for (const count of [2, 3, 4]) {
      const few = item("c17-poll", { options: optionsOf(count) });
      const [li] = expand(Row({ ...PLAIN, row: itemRow([few], POLL), controls: controlsOf(few) })) as [El];
      expect([shown(li), cluster(li)], String(count)).toEqual([answers(count), atEnd]);
    }
    for (const count of [5, 6, 7]) {
      const many = item("c17-poll", { options: optionsOf(count) });
      const acted: [string, RowAction, RowPress][] = [];
      const [wide] = expand(Row({ ...PLAIN, row: itemRow([many], POLL), controls: controlsOf(many, { onAct: (id, action, press) => acted.push([id, action, press]) }) })) as [El];
      expect([shown(wide), cluster(wide)], String(count)).toEqual([[...answers(4), ["row-action", "more", "btn btn--quiet", "More options", undefined, undefined]], atEnd]);
      // Its press is the row's own action, which the screen answers by opening the item.
      ((byTestId([wide], "row-options").children.at(-1) as El).props.onClick as (event: unknown) => void)({ detail: 1 });
      expect(acted, String(count)).toEqual([[POLL, { type: "more" }, { by: "button", clicks: 1 }]]);
      // The row's menu holds More options too, under its words, where the swipe's edge has it: after its three answers.
      const [opened] = expand(Row({ ...PLAIN, row: itemRow([many], POLL), controls: controlsOf(many, { menuOpen: true }) })) as [El];
      expect(all([opened], (el) => el.props["data-testid"] === "menu-item").map((entry) => [entry.props["data-action"], textOf(entry)]).slice(3, 5), String(count))
        .toEqual([["more", "More options"], ["read", "Mark read"]]);
    }
    // The risky row above has a holder of its own two options since 98af9b4b, each in the danger's outline. A row that may not be answered from the list
    // has no option button and no holder for one: a row whose answer waits in the outbox.
    expect(shown(li).map((part) => (part as unknown[]).slice(1, 3))).toEqual([["answer:1", "btn btn--danger"], ["answer:2", "btn btn--danger"]]);
    const inOutbox = item("c17-poll");
    const [queuedRow] = expand(Row({ ...PLAIN, row: presented(inOutbox, { ...NO_MARKS, queued: new Set([POLL]) }),
      controls: { ...controlsOf(inOutbox), actions: rowActions(inOutbox, { ...NO_MARKS, queued: new Set([POLL]) }, true, false) } })) as [El];
    expect([all([queuedRow], (el) => el.props.class === "row-options"), buttons(queuedRow).map((button) => button.props["data-action"]), all([queuedRow], (el) => el.props["data-testid"] === "row-mark").map(textOf)])
      .toEqual([[], ["read"], ["queued"]]);
    // A chat's Done for now is the first button at its row's end since J253, where Open stood, drawn as Mark read is, the look's check under its
    // own name (in its words until the review of CC-227, which widened the row's end over its title), as on the trailing swipe's edge; then Chat and
    // the menu's More. Until J253 it was no button of the row's (the pre-flight's D16). Its menu has it too, the check before its words, and a press
    // on either hands the screen the one action, by the way it came; both are writes that wait with the row's.
    // A session's chat: a steward's own line is no row of the Inbox since J125 (John's word of 2026-12-03).
    const chat = item("c17-steward", { id: "chat:48d63b54-1793914207", kind: "chat", options: null, asker: item("chat-discussion").asker });
    const actions = rowActions(chat, NO_MARKS, true, false);
    expect(actions.trailing.map((action) => action.type)).toContain("doneForNow");
    const acted: [string, RowAction, RowPress][] = [];
    const [talk] = expand(Row({ ...PLAIN, row: itemRow([chat], chat.id), controls: { ...controlsOf(chat, { onAct: (id, action, press) => acted.push([id, action, press]) }), menuOpen: true } })) as [El];
    expect(buttons(talk).map((button) => button.props["data-action"])).toEqual(actions.trailing.map(actionCode));
    expect(cluster(talk)).toEqual([["row-action", "done", "btn btn--icon btn--quiet", "", "Done for now", "check"], ["row-action", "chat", "btn btn--icon btn--quiet", "", "Chat", "chat"],
      atEnd[1]]);
    const done = all([talk], (el) => String(el.props["data-action"] ?? "").startsWith("done"));
    expect(done.map((el) => [el.props["data-testid"], el.props.class, textOf(el), el.props["aria-label"], el.props.disabled, el.props["data-focus"]])).toEqual([
      ["row-action", "btn btn--icon btn--quiet", "", "Done for now", undefined, undefined], ["menu-item", "btn btn--row", "Done for now", undefined, undefined, undefined]]);
    expect(done.map((el) => (el.children[0] as El | undefined)?.props?.["data-icon"])).toEqual(["check", "check"]);
    expect(all([talk], (el) => el.props["data-testid"] === "menu-item").map((entry) => entry.props["data-action"])).toEqual(actions.menu.map(actionCode));
    (done[0]!.props.onClick as (event: unknown) => void)({ detail: 1 });
    (done[1]!.props.onClick as (event: unknown) => void)({ detail: 1 });
    expect(acted).toEqual([[chat.id, { type: "doneForNow" }, { by: "button", clicks: 1 }], [chat.id, { type: "doneForNow" }, { by: "menu", clicks: 1 }]]);
    const [waiting] = expand(Row({ ...PLAIN, row: itemRow([chat], chat.id), controls: { ...controlsOf(chat, { busy: true }), menuOpen: true } })) as [El];
    expect(all([waiting], (el) => el.props["data-action"] === "done").map((el) => [el.props["data-testid"], el.props.disabled, el.props["aria-busy"]]))
      .toEqual([["row-action", true, "true"], ["menu-item", true, "true"]]);
    // A notice's end is its Mark read and More, and no Open.
    const notice = item("notice-stall");
    const [read] = expand(Row({ ...PLAIN, kind: "notice", row: itemRow([notice], NOTICE), controls: controlsOf(notice) })) as [El];
    expect(cluster(read)).toEqual(atEnd);
  });

  it("aWriteUnderWayStopsTheRowsWritesAndNothingElse", () => {
    const steward = item("c17-steward");
    const [li] = expand(Row({ ...PLAIN, row: itemRow([steward], STEWARD), controls: controlsOf(steward, { busy: true, menuOpen: true }) })) as [El];
    const state = (el: El): unknown[] => [el.props["data-action"], el.props.disabled, el.props["aria-busy"]];
    expect(buttons(li).map(state)).toEqual([["read", true, "true"], ["chat", true, "true"]]);
    expect(state(byTestId([li], "row-more"))).toEqual([undefined, undefined, undefined]);
    expect(all([li], (el) => el.props["data-testid"] === "menu-item").map(state)).toEqual([
      ["open", undefined, undefined], ["read", true, "true"], ["chat", true, "true"], ["pane", undefined, undefined], ["noise", true, "true"], ["copy", undefined, undefined]]);
  });

  it("theRowsMenuIsItsLastChildAndTheContextMenuAsksForIt", () => {
    const poll = item("c17-poll");
    const acted: [string, RowAction, RowPress][] = [], menus: [string, unknown][] = [];
    const controls = controlsOf(poll, { menuOpen: true, onAct: (id, action, press) => acted.push([id, action, press]), onMenu: (id, opener) => menus.push([id, opener]) });
    const [li] = expand(Row({ ...PLAIN, row: itemRow([poll], POLL), controls })) as [El];
    const menu = byTestId([li], "row-menu");
    expect([li.children.at(-1), byTestId([li], "row-more").props["aria-expanded"]]).toEqual([menu, "true"]);
    (all([menu], (el) => el.props["data-action"] === "copy")[0]!.props.onClick as (event: unknown) => void)({ detail: 1 });
    (all([menu], (el) => el.props["data-action"] === "read")[0]!.props.onClick as (event: unknown) => void)({ detail: 2 });
    // An item of the menu is a press of the menu's, with its click's count.
    expect(acted).toEqual([[POLL, { type: "copyId" }, { by: "menu", clicks: 1 }], [POLL, { type: "read" }, { by: "menu", clicks: 2 }]]);
    // The browser's own menu gives way to the row's.
    let prevented = 0;
    (li.props.onContextMenu as (event: unknown) => void)({ preventDefault: () => { prevented += 1; } });
    expect([prevented, menus]).toEqual([1, [[POLL, null]]]);
  });

  it("aMenuIsTheLooksPanelOfRowButtonsEachUnderItsWords", () => {
    const poll = item("c17-poll");
    const acted: [RowAction, number][] = [];
    const [menu] = expand(RowMenu({ actions: rowActions(poll, NO_MARKS, true, false).menu, busy: false, onAct: (action, clicks) => acted.push([action, clicks]) })) as [El];
    // A menu, to a reader of the page, and each of its items a menu's, which no Tab reaches (the polish wave's audit 2, row 9).
    expect([menu.tag, menu.props]).toEqual(["div", { "class": "menu", "role": "menu", "aria-label": "More", "data-testid": "row-menu" }]);
    const items = menu.children as El[];
    expect(items.every((one) => one.props.role === "menuitem" && one.props.tabindex === -1)).toBe(true);
    expect(items.map((one) => [one.tag, one.props.class, one.props["data-testid"], one.props["data-action"], textOf(one)])).toEqual([
      ["button", "btn btn--row", "menu-item", "answer:1", "Answer 1: File (2) only, recommended"],
      ["button", "btn btn--row", "menu-item", "answer:2", "Answer 2: Both files \u2014 one migration"],
      ["button", "btn btn--row", "menu-item", "answer:3", "Answer 3: Neither: leave caf\u00E9 as is"],
      ["button", "btn btn--row", "menu-item", "read", "Mark read"],
      ["button", "btn btn--row", "menu-item", "pane", "Open terminal view"],
      ["button", "btn btn--row", "menu-item", "noise", "Not a question"],
      ["button", "btn btn--row", "menu-item", "copy", "Copy id"]]);
    // An item with an icon of the look's has it before its words.
    expect(items.map((one) => (one.children[0] as El).props["data-icon"] ?? null)).toEqual([null, null, null, "check", "pane", null, "copy"]);
    (items[5]!.props.onClick as (event: unknown) => void)({ detail: 1 });
    expect(acted).toEqual([[{ type: "notAQuestion" }, 1]]);
    // A notice is no question: its menu has no such item.
    const [short] = expand(RowMenu({ actions: rowActions(item("notice-stall"), NO_MARKS, true, false).menu, busy: false, onAct: () => undefined })) as [El];
    expect((short.children as El[]).map((one) => one.props["data-action"])).toEqual(["open", "read", "pane", "copy"]);
  });

  // The menu takes the focus, as it opens, on its first item that starts no
  // write (the screens' review, U3): never on an answer, Mark read, Chat or
  // Not a question, which a key meant for something else would then press.
  it("aMenuTakesTheFocusOnItsFirstItemThatStartsNoWrite", () => {
    const focusOf = (of: Item): unknown[] => {
      const actions = rowActions(of, NO_MARKS, true, false).menu;
      const [menu] = expand(RowMenu({ actions, busy: false, onAct: () => undefined })) as [El];
      const marked = (menu.children as El[]).filter((one) => one.props["data-focus"] !== undefined).map((one) => [one.props["data-action"], one.props["data-focus"]]);
      return [menuFocus(actions), marked];
    };
    // A routine poll's menu begins with its answers and Mark read: the focus goes past them, to Open pane.
    expect(focusOf(item("c17-poll"))).toEqual(["pane", [["pane", "true"]]]);
    // A notice's, a risky item's and a steward's begin with Open.
    expect(focusOf(item("notice-stall"))).toEqual(["open", [["open", "true"]]]);
    expect(focusOf(item("d3-permission"))).toEqual(["open", [["open", "true"]]]);
    expect(focusOf(item("c17-steward"))).toEqual(["open", [["open", "true"]]]);
    // With more than three options, More options follows the answers and opens the item: the focus is there.
    const poll = item("c17-poll");
    const fifth = [...(poll.options ?? []), { ...poll.options![0]!, key: "4", recommended: false }, { ...poll.options![0]!, key: "5", recommended: false }];
    expect(focusOf({ ...poll, options: fifth })).toEqual(["more", [["more", "true"]]]);
    // An item no session asks has no pane: Copy id, which every menu ends with.
    expect(focusOf({ ...poll, asker: { ...poll.asker, session_id: null } })).toEqual(["copy", [["copy", "true"]]]);
    // By the action alone: every one that starts a write is passed over, a chat's Done for now among them, and a menu of writes alone marks none.
    const writes: RowAction[] = [{ type: "answer", key: "1", title: "1", label: "Yes", recommended: true }, { type: "read" }, { type: "chat" }, { type: "notAQuestion" }, { type: "doneForNow" }];
    expect(menuFocus(writes)).toBeNull();
    for (const quiet of [{ type: "more" }, { type: "open" }, { type: "openPane" }, { type: "copyId" }] as const) expect(menuFocus([...writes, quiet]), quiet.type).toBe(actionCode(quiet));
    // The screen puts the focus there, and for the filter's panel on its first control.
    const screen = readText("src/ui/stream/StreamScreen.tsx");
    expect(screen).toContain("list.current?.querySelector<HTMLElement>(what === \"panel\" ? \".menu button, .menu input, .menu select\" : '.menu [data-focus=\"true\"]')?.focus();");
  });

  it("everyActionHasItsCode", () => {
    const actions: RowAction[] = [{ type: "answer", key: "A", title: "A", label: "Pin", recommended: false }, { type: "more" }, { type: "open" }, { type: "read" }, { type: "chat" },
      { type: "openPane" }, { type: "notAQuestion" }, { type: "copyId" }, { type: "doneForNow" }];
    expect(actions.map(actionCode)).toEqual(["answer:A", "more", "open", "read", "chat", "pane", "noise", "copy", "done"]);
  });

  it("whileNoticesArePickedANoticesRowHasItsCheckbox", () => {
    const notice = item("notice-stall");
    const picks: [string, boolean][] = [];
    const row = itemRow([notice], NOTICE);
    const [li] = expand(Row({ ...PLAIN, kind: "notice", row, controls: controlsOf(notice, { picked: false, onPick: (id, on) => picks.push([id, on]) }) })) as [El];
    const box = byTestId([li], "select-box");
    const holder = li.children[0] as El;
    expect([li.props["data-picking"], holder.tag, holder.props.class, holder.children]).toEqual(["true", "label", "stream-pick", [box]]);
    expect([box.tag, box.props.type, box.props.checked, box.props["aria-label"]]).toEqual(["input", "checkbox", false, row.row.accessibilityLabel]);
    (box.props.onChange as (event: unknown) => void)({});
    const [picked] = expand(Row({ ...PLAIN, kind: "notice", row, controls: controlsOf(notice, { picked: true, onPick: (id, on) => picks.push([id, on]) }) })) as [El];
    expect(byTestId([picked], "select-box").props.checked).toBe(true);
    (byTestId([picked], "select-box").props.onChange as (event: unknown) => void)({});
    expect(picks).toEqual([[NOTICE, true], [NOTICE, false]]);
    // A row that is not being picked from has none, and says nothing of picking.
    const [plain] = expand(Row({ ...PLAIN, kind: "notice", row, controls: controlsOf(notice) })) as [El];
    expect([plain.props["data-picking"], all([plain], (el) => el.props["data-testid"] === "select-box")]).toEqual([undefined, []]);
  });
});

// A swipe on a row, on touch (S5.6; the design, section 8): what the row
// draws of one, which is a function of its props; the holder of the touch,
// which is plain code over core's session and is driven here by samples as a
// pointer gives them; and the component that hangs the holder on a row and
// the screen that answers for it, which keep listeners and so are read from
// their text and proved in a browser by the end-to-end tests.
describe("a swipe on a row (S5.6)", () => {
  const STAR = "1 \u00B7 File (2) only \u2605";

  function controlsOf(of: Item, more: Partial<RowControls> = {}): RowControls {
    return { actions: rowActions(of, NO_MARKS, true, false), menuOpen: false, busy: false, picked: null, onAct: () => undefined, onMenu: () => undefined,
      onPick: () => undefined, ...more };
  }

  // What a row is handed of a swipe, where a test does not turn on it.
  function swipeOf(more: Partial<RowSwipe> = {}): RowSwipe {
    return { swiping: false, edge: null, label: null, onPointerDown: () => undefined, onPointerMove: () => undefined, onPointerUp: () => undefined,
      onPointerCancel: () => undefined, onAct: () => undefined, ...more };
  }

  const strips = (li: El): El[] => all([li], (el) => el.props.class === "stream-swipe");
  const revealed = (li: El): El[] => all([li], (el) => el.props["data-testid"] === "swipe-action");

  it("aRowUnderAFullSwipeSaysWhatLiftingTheFingerDoes", () => {
    const poll = item("c17-poll");
    const swipe = swipeOf({ swiping: true, edge: "leading", label: STAR });
    const [li] = expand(Row({ ...PLAIN, row: itemRow([poll], POLL), controls: controlsOf(poll), swipe })) as [El];
    // The row says that it is the one under the finger, which the sheet moves by the root's offset; and the touch's four events are the swipe's.
    expect(li.props["data-swiping"]).toBe("true");
    expect([li.props.onPointerDown, li.props.onPointerMove, li.props.onPointerUp, li.props.onPointerCancel]).toEqual([
      swipe.onPointerDown, swipe.onPointerMove, swipe.onPointerUp, swipe.onPointerCancel]);
    // The label stands at the edge the swipe came from, after the row's own buttons, and no button stands with it.
    const [strip] = strips(li) as [El];
    const label = byTestId([li], "swipe-label");
    expect([strips(li).length, strip.tag, strip.props, strip.children]).toEqual([1, "div", { "class": "stream-swipe", "data-edge": "leading" }, [label]]);
    expect([label.tag, label.props.class, textOf(label)]).toEqual(["span", "stream-swipe-label", STAR]);
    expect([li.children.indexOf(strip), (li.children[2] as El).props.class, (li.children[3] as El).props.class, revealed(li)]).toEqual([4, "row-options", "row-actions", []]);
    // A swipe that is not yet full moves the row and shows nothing.
    const [moving] = expand(Row({ ...PLAIN, row: itemRow([poll], POLL), controls: controlsOf(poll), swipe: swipeOf({ swiping: true }) })) as [El];
    expect([moving.props["data-swiping"], strips(moving)]).toEqual(["true", []]);
  });

  it("aReleasedSwipeLeavesItsEdgesButtonsEachNamedAndATapActs", () => {
    const poll = item("c17-poll");
    const acted: [RowAction, number][] = [];
    const swipe = swipeOf({ edge: "leading", onAct: (action, clicks) => acted.push([action, clicks]) });
    const [li] = expand(Row({ ...PLAIN, row: itemRow([poll], POLL), controls: controlsOf(poll), swipe })) as [El];
    expect([li.props["data-swiping"], strips(li).map((strip) => strip.props["data-edge"]), all([li], (el) => el.props["data-testid"] === "swipe-label")]).toEqual([undefined, ["leading"], []]);
    // The leading edge's answers, under the titles core gives a swipe's buttons: the full swipe's first, whole, and the others their keys.
    expect(revealed(li).map((button) => [button.tag, button.props.type, button.props.class, button.props["data-action"], textOf(button), button.props["aria-label"]])).toEqual([
      ["button", "button", "btn btn--primary", "answer:1", STAR, "Answer 1: File (2) only, recommended"],
      ["button", "button", "btn", "answer:2", "2", "Answer 2: Both files \u2014 one migration"],
      ["button", "button", "btn", "answer:3", "3", "Answer 3: Neither: leave caf\u00E9 as is"]]);
    expect(all(strips(li), (el) => el.props["data-testid"] === "swipe-more")).toEqual([]);
    (revealed(li)[1]!.props.onClick as (event: unknown) => void)({ detail: 1 });
    (revealed(li)[1]!.props.onClick as (event: unknown) => void)({ detail: 2 });
    // A tap is handed on with its click's count.
    const second: RowAction = { type: "answer", key: "2", title: "2", label: "Both files \u2014 one migration", recommended: false };
    expect(acted).toEqual([[second, 1], [second, 2]]);
    // The row's own buttons stand as they did, under their own test id.
    expect(all([li], (el) => el.props["data-testid"] === "row-action").map((button) => textOf(button))).toEqual(["File (2) only", "Both files \u2014 one migration", "Neither: leave caf\u00E9 as is", ""]);
  });

  it("theTrailingEdgeLeavesReadChatAndTheRowsMenu", () => {
    const steward = item("c17-steward");
    const acted: [RowAction, number][] = [], menus: [string, unknown][] = [];
    const controls = controlsOf(steward, { onMenu: (id, opener) => menus.push([id, opener]) });
    const [li] = expand(Row({ ...PLAIN, row: itemRow([steward], steward.id), controls, swipe: swipeOf({ edge: "trailing", onAct: (action, clicks) => acted.push([action, clicks]) }) })) as [El];
    const [strip] = strips(li) as [El];
    expect(strip.props["data-edge"]).toBe("trailing");
    expect((strip.children as El[]).map((button) => [button.props["data-testid"], button.props["data-action"], button.props.class, button.props["aria-label"]])).toEqual([
      ["swipe-action", "read", "btn btn--icon btn--quiet", "Mark read"], ["swipe-action", "chat", "btn btn--icon btn--quiet", "Chat"],
      ["swipe-more", undefined, "btn btn--icon btn--quiet", "More"]]);
    (revealed(li)[0]!.props.onClick as (event: unknown) => void)({ detail: 1 });
    expect(acted).toEqual([[{ type: "read" }, 1]]);
    // More asks for the row's menu, with the button pressed, as the row's own More does: on touch it is the way to the menu.
    const more = byTestId([strip], "swipe-more");
    const pressed = { tagName: "BUTTON" };
    expect(more.props["aria-expanded"]).toBe("false");
    (more.props.onClick as (event: unknown) => void)({ currentTarget: pressed });
    expect(menus).toEqual([[steward.id, pressed]]);
    // A write under way stops the buttons that would start another, as on the row's own.
    const [busy] = expand(Row({ ...PLAIN, row: itemRow([steward], steward.id), controls: controlsOf(steward, { busy: true }), swipe: swipeOf({ edge: "trailing" }) })) as [El];
    expect(revealed(busy).map((button) => [button.props["data-action"], button.props.disabled, button.props["aria-busy"]])).toEqual([["read", true, "true"], ["chat", true, "true"]]);
  });

  it("aRiskyRowsEdgeLeavesOpenAloneAndAChatsItsDoneForNow", () => {
    for (const name of ["d3-permission", "declared-poll", "c17-positron"]) {
      const risky = item(name);
      const [li] = expand(Row({ ...PLAIN, row: itemRow([risky], risky.id), controls: controlsOf(risky), swipe: swipeOf({ edge: "leading" }) })) as [El];
      expect(revealed(li).map((button) => [button.props["data-action"], textOf(button)]), name).toEqual([["open", "Open"]]);
    }
    // A chat's trailing edge leaves Done for now, the look's check under its name (in its words until the review of CC-227), and Chat: each a
    // tap's, and a write that waits with the row's.
    const chat = item("chat-discussion");
    const taps: [RowAction, number][] = [];
    const [talk] = expand(Row({ ...PLAIN, row: itemRow([chat], chat.id), controls: controlsOf(chat), swipe: swipeOf({ edge: "trailing", onAct: (action, clicks) => taps.push([action, clicks]) }) })) as [El];
    expect(revealed(talk).map((button) => [button.props["data-action"], textOf(button), button.props["aria-label"], button.props.disabled])).toEqual([
      ["done", "", "Done for now", undefined], ["chat", "", "Chat", undefined]]);
    (revealed(talk)[0]!.props.onClick as (event: unknown) => void)({ detail: 1 });
    expect(taps).toEqual([[{ type: "doneForNow" }, 1]]);
    const [busy] = expand(Row({ ...PLAIN, row: itemRow([chat], chat.id), controls: controlsOf(chat, { busy: true }), swipe: swipeOf({ edge: "trailing" }) })) as [El];
    expect(revealed(busy).map((button) => [button.props["data-action"], button.props.disabled, button.props["aria-busy"]])).toEqual([["done", true, "true"], ["chat", true, "true"]]);
  });

  it("aRowWithNoSwipeAndOneWithNoControlsDrawNoneOfIt", () => {
    const poll = item("c17-poll");
    const [plain] = expand(Row({ ...PLAIN, row: itemRow([poll], POLL), controls: controlsOf(poll) })) as [El];
    const keys = ["data-swiping", "onPointerDown", "onPointerMove", "onPointerUp", "onPointerCancel"];
    expect([keys.filter((key) => key in plain.props), strips(plain)]).toEqual([[], []]);
    // A row kept after its item left offers nothing, whatever it is handed.
    const [kept] = expand(Row({ ...PLAIN, row: itemRow([poll], POLL), swipe: swipeOf({ swiping: true, edge: "leading", label: STAR }) })) as [El];
    expect([keys.filter((key) => key in kept.props), strips(kept)]).toEqual([[], []]);
  });

  // The holder of one row's touch, with what it asked of its host; in the list of `slot`, or alone.
  function held(of: Item | RowActions, more: { busy?: boolean; fullSwipe?: boolean; slot?: SwipeSlot } = {}): {
    holder: SwipeHolder; offsets: (number | null)[]; drawn: SwipeDrawn[]; answers: [string, boolean][]; acts: RowAction[]; clicks: number[];
    offer: { actions: RowActions; busy: boolean } } {
    const offer = { actions: "leading" in of ? of : rowActions(of, NO_MARKS, more.fullSwipe ?? true, false), busy: more.busy ?? false };
    const offsets: (number | null)[] = [], drawn: SwipeDrawn[] = [], answers: [string, boolean][] = [], acts: RowAction[] = [], clicks: number[] = [];
    const holder = new SwipeHolder({
      actions: () => offer.actions, busy: () => offer.busy, draw: (next) => drawn.push(next), setOffset: (px) => offsets.push(px),
      onAnswer: (key, full, count) => { answers.push([key, full]); clicks.push(count); }, onAct: (action, count) => { acts.push(action); clicks.push(count); },
    }, more.slot);
    return { holder, offsets, drawn, answers, acts, clicks, offer };
  }

  // A sample of the pointer `id`, a finger unless said otherwise.
  const at = (x: number, y = 300, id = 1, pointerType = "touch"): SwipePoint => ({ pointerType, pointerId: id, clientX: x, clientY: y });

  it("aFullSwipeMovesTheRowShowsItsLabelAndAnswersAtTheRelease", () => {
    const h = held(item("c17-poll"));
    h.holder.down(at(100), 390);
    expect([h.offsets, h.drawn, h.holder.drawn]).toEqual([[], [], NO_SWIPE]);
    h.holder.move(at(105));                                                    // inside the slop: no gesture yet
    expect([h.offsets, h.drawn]).toEqual([[], []]);
    h.holder.move(at(200, 302));
    expect([h.offsets, h.holder.drawn]).toEqual([[100], { swiping: true, edge: null, label: null }]);
    h.holder.move(at(340, 302));
    expect([h.offsets, h.holder.drawn]).toEqual([[100, 240], { swiping: true, edge: "leading", label: STAR }]);
    // Nothing is sent before the finger lifts.
    expect([h.answers, h.acts]).toEqual([[], []]);
    h.holder.up(at(340, 302));
    expect([h.offsets, h.holder.drawn, h.answers, h.acts]).toEqual([[100, 240, null], NO_SWIPE, [["1", true]], []]);
    // A release is no click: its count is 0.
    expect(h.clicks).toEqual([0]);
    // Each state is drawn once: a sample that changes nothing drawn draws nothing.
    expect(h.drawn).toEqual([{ swiping: true, edge: null, label: null }, { swiping: true, edge: "leading", label: STAR }, NO_SWIPE]);
    // Dragged back before the release, the label goes and nothing is answered.
    const back = held(item("c17-poll"));
    back.holder.down(at(100), 390); back.holder.move(at(340)); back.holder.move(at(150));
    expect(back.holder.drawn).toEqual({ swiping: true, edge: null, label: null });
    back.holder.up(at(150));
    expect([back.holder.drawn, back.answers, back.acts]).toEqual([NO_SWIPE, [], []]);
  });

  it("aNoticesTrailingFullSwipeMarksItReadAndItsOffsetIsNegative", () => {
    const h = held(item("notice-stall"));
    h.holder.down(at(300), 390); h.holder.move(at(20));
    expect([h.offsets, h.holder.drawn]).toEqual([[-280], { swiping: true, edge: "trailing", label: "Mark read" }]);
    h.holder.up(at(20));
    expect([h.offsets, h.answers, h.acts, h.clicks]).toEqual([[-280, null], [], [{ type: "read" }], [0]]);
  });

  it("aPartialSwipeLeavesItsEdgesButtonsAndATapOnOneActsUnderNoFullSwipe", () => {
    const h = held(item("c17-poll"));
    h.holder.down(at(100), 390); h.holder.move(at(190)); h.holder.up(at(190));
    expect([h.offsets, h.holder.drawn, h.answers, h.acts]).toEqual([[90, null], { swiping: false, edge: "leading", label: null }, [], []]);
    // A tap on a revealed answer is an answer by a swipe that was not full; the buttons then go.
    h.holder.tap({ type: "answer", key: "2", title: "2", label: "Both files \u2014 one migration", recommended: false }, 1);
    expect([h.holder.drawn, h.answers, h.acts]).toEqual([NO_SWIPE, [["2", false]], []]);
    // Any other is the row's own action.
    h.holder.down(at(100), 390); h.holder.move(at(190)); h.holder.up(at(190));
    h.holder.tap({ type: "more" }, 2);
    expect([h.holder.drawn, h.acts]).toEqual([NO_SWIPE, [{ type: "more" }]]);
    // Each tap goes on with its click's count, which the screen judges.
    expect(h.clicks).toEqual([1, 2]);
    // A touch anywhere else shuts the buttons, and so does the next touch on the row.
    h.holder.down(at(100), 390); h.holder.move(at(190)); h.holder.up(at(190));
    h.holder.shut();
    expect(h.holder.drawn).toEqual(NO_SWIPE);
    h.holder.down(at(100), 390); h.holder.move(at(190)); h.holder.up(at(190));
    h.holder.down(at(100), 390);
    expect(h.holder.drawn).toEqual(NO_SWIPE);
    // While a touch swipes, there is nothing to shut, and the swipe goes on.
    h.holder.move(at(200)); h.holder.shut();
    expect(h.holder.drawn).toEqual({ swiping: true, edge: null, label: null });
    // A release short of one button's width leaves nothing.
    const short = held(item("c17-poll"));
    short.holder.down(at(100), 390); short.holder.move(at(150)); short.holder.up(at(150));
    expect([short.offsets, short.holder.drawn]).toEqual([[50, null], NO_SWIPE]);
  });

  it("aRiskyRowsSwipeShowsNoLabelAndSendsNothingHoweverFar", () => {
    for (const name of ["d3-permission", "permission-r8", "declared-poll", "c17-positron"]) {
      const h = held(item(name));
      h.holder.down(at(100), 390); h.holder.move(at(389));
      expect(h.holder.drawn, name).toEqual({ swiping: true, edge: null, label: null });
      h.holder.up(at(389));
      expect([h.holder.drawn, h.answers, h.acts], name).toEqual([{ swiping: false, edge: "leading", label: null }, [], []]);
    }
    // With the full swipe turned off, a routine row's swipe is the same.
    const off = held(item("c17-poll"), { fullSwipe: false });
    off.holder.down(at(100), 390); off.holder.move(at(389)); off.holder.up(at(389));
    expect([off.holder.drawn, off.answers]).toEqual([{ swiping: false, edge: "leading", label: null }, []]);
  });

  it("onlyATouchSwipesAndOnlyTheFingerThatCameDown", () => {
    for (const pointerType of ["mouse", "pen", ""]) {
      const h = held(item("c17-poll"));
      h.holder.down(at(100, 300, 1, pointerType), 390); h.holder.move(at(340, 300, 1, pointerType)); h.holder.up(at(340, 300, 1, pointerType));
      expect([h.offsets, h.drawn, h.answers, h.acts], pointerType).toEqual([[], [], [], []]);
    }
    // Another pointer's samples are none of the touch's.
    const h = held(item("c17-poll"));
    h.holder.down(at(100), 390);
    h.holder.move(at(340, 300, 2)); h.holder.up(at(340, 300, 2)); h.holder.cancel(at(340, 300, 2));
    expect([h.offsets, h.drawn, h.answers]).toEqual([[], [], []]);
    h.holder.move(at(340));
    expect(h.holder.drawn.label).toBe(STAR);
    // A second finger on the row ends the swipe with nothing done, and begins none: the first finger's release sends nothing.
    h.holder.down(at(200, 300, 2), 390);
    expect([h.offsets, h.holder.drawn]).toEqual([[240, null], NO_SWIPE]);
    h.holder.move(at(380)); h.holder.up(at(380)); h.holder.move(at(380, 300, 2)); h.holder.up(at(380, 300, 2));
    expect([h.offsets, h.holder.drawn, h.answers, h.acts]).toEqual([[240, null], NO_SWIPE, [], []]);
  });

  // One gesture answers one row: two fingers drawn across two rows together commit neither.
  it("oneRowOfAListIsSwipedAtATimeAndASecondFingerOnAnotherEndsTheSwipe", () => {
    const slot: SwipeSlot = { held: null };
    const poll = held(item("c17-poll"), { slot }), notice = held(item("notice-stall"), { slot });
    poll.holder.down(at(100), 390); poll.holder.move(at(340));
    expect([slot.held, poll.holder.drawn.label]).toEqual([poll.holder, STAR]);
    // A second finger comes down on the other row: the first row's swipe ends, and the other row begins none.
    notice.holder.down(at(300, 400, 2), 390);
    expect([slot.held, poll.offsets, poll.holder.drawn]).toEqual([null, [240, null], NO_SWIPE]);
    notice.holder.move(at(20, 400, 2)); poll.holder.move(at(389));
    notice.holder.up(at(20, 400, 2)); poll.holder.up(at(389));
    expect([poll.answers, poll.acts, notice.acts, notice.offsets, notice.drawn]).toEqual([[], [], [], [], []]);
    // With both lifted, the next finger swipes its row as any does; and a row that goes lets the slot go.
    notice.holder.down(at(300, 400), 390); notice.holder.move(at(20, 400));
    expect(slot.held).toBe(notice.holder);
    notice.holder.up(at(20, 400));
    expect([slot.held, notice.acts]).toEqual([null, [{ type: "read" }]]);
    poll.holder.down(at(100), 390); poll.holder.gone();
    expect(slot.held).toBeNull();
    // A release, a cancel and a change of the offer each let it go as well.
    for (const finish of [(h: SwipeHolder) => h.up(at(150)), (h: SwipeHolder) => h.cancel(at(150)), (h: SwipeHolder) => h.end()]) {
      const one = held(item("c17-poll"), { slot });
      one.holder.down(at(100), 390); one.holder.move(at(150));
      expect(slot.held).toBe(one.holder);
      finish(one.holder);
      expect(slot.held).toBeNull();
    }
    // A mouse on another row is no second finger: the swipe goes on.
    poll.holder.down(at(100), 390); poll.holder.move(at(200));
    notice.holder.down(at(300, 400, 3, "mouse"), 390);
    expect([slot.held === poll.holder, poll.holder.drawn.swiping]).toEqual([true, true]);
    poll.holder.end();
  });

  it("aTouchTheBrowserTakesAndARowThatGoesDoNothing", () => {
    // A vertical pan is the browser's: the row never moves, and the cancel the browser then sends ends the touch.
    const pan = held(item("c17-poll"));
    pan.holder.down(at(100), 390); pan.holder.move(at(104, 340)); pan.holder.move(at(380, 340));
    expect([pan.offsets, pan.drawn]).toEqual([[], []]);
    pan.holder.cancel(at(380, 340)); pan.holder.up(at(380, 340));
    expect([pan.offsets, pan.drawn, pan.answers]).toEqual([[null], [], []]);
    // A swipe to the right from the screen's left edge is the browser's Back.
    const edge = held(item("c17-poll"));
    edge.holder.down(at(10), 390); edge.holder.move(at(380)); edge.holder.up(at(380));
    expect([edge.offsets, edge.drawn, edge.answers]).toEqual([[null], [], []]);
    // A cancel past the threshold sends nothing, and the release that never comes after it would send nothing either.
    const h = held(item("c17-poll"));
    h.holder.down(at(100), 390); h.holder.move(at(340)); h.holder.cancel(at(340)); h.holder.up(at(340));
    expect([h.offsets, h.holder.drawn, h.answers]).toEqual([[240, null], NO_SWIPE, []]);
    // The row goes under the finger, as when its item changed: the offset is taken back, nothing is sent, and nothing more is drawn.
    const gone = held(item("c17-poll"));
    gone.holder.down(at(100), 390); gone.holder.move(at(340));
    const before = gone.drawn.length;
    gone.holder.gone(); gone.holder.up(at(340)); gone.holder.shut();
    expect([gone.offsets, gone.drawn.length, gone.answers]).toEqual([[240, null], before, []]);
    // A row that goes with no finger on it leaves the offset alone: it may be another row's.
    const idle = held(item("c17-poll"));
    idle.holder.gone();
    expect([idle.offsets, idle.drawn]).toEqual([[], []]);
    // What the row offers changed under the finger: the screen ends the touch, and nothing is done.
    const changed = held(item("c17-poll"));
    changed.holder.down(at(100), 390); changed.holder.move(at(340)); changed.holder.end(); changed.holder.up(at(340));
    expect([changed.offsets, changed.holder.drawn, changed.answers]).toEqual([[240, null], NO_SWIPE, []]);
    changed.holder.end();
    expect(changed.offsets).toEqual([240, null]);
  });

  it("whatTheRowOffersIsTakenWhenTheFingerComesDownAndAWriteUnderWayIsNotJoined", () => {
    // The actions are read at the touch's start, not when the holder is made.
    const h = held(item("d3-permission"));
    h.offer.actions = rowActions(item("c17-poll"), NO_MARKS, true, false);
    h.holder.down(at(100), 390); h.holder.move(at(340));
    expect(h.holder.drawn.label).toBe(STAR);
    // A write of the row's is under way by the release: the swipe starts no other.
    h.offer.busy = true;
    h.holder.up(at(340));
    expect([h.answers, h.acts, h.holder.drawn]).toEqual([[], [], NO_SWIPE]);
    const read = held(item("notice-stall"), { busy: true });
    read.holder.down(at(300), 390); read.holder.move(at(20)); read.holder.up(at(20));
    expect(read.acts).toEqual([]);
    // Nor does a tap on a revealed button that would start one; one that only opens still does.
    read.holder.tap({ type: "read" }, 1); read.holder.tap({ type: "answer", key: "1", title: "1", label: "x", recommended: false }, 1); read.holder.tap({ type: "open" }, 1);
    expect([read.answers, read.acts]).toEqual([[], [{ type: "open" }]]);
    // A full swipe commits an answer or a Read and nothing else: were an edge ever to offer one over another action, its release would do nothing.
    const odd = held({ leading: [{ type: "open" }], leadingFullSwipe: true, trailing: [{ type: "chat" }], trailingFullSwipe: true, menu: [], options: [], listed: null });
    odd.holder.down(at(100), 390); odd.holder.move(at(340));
    expect(odd.holder.drawn).toEqual({ swiping: true, edge: "leading", label: "Open" });
    odd.holder.up(at(340));
    odd.holder.down(at(300), 390); odd.holder.move(at(20)); odd.holder.up(at(20));
    expect([odd.answers, odd.acts, odd.holder.drawn]).toEqual([[], [], NO_SWIPE]);
    // A row that was not measured commits nothing.
    const flat = held(item("c17-poll"));
    flat.holder.down(at(100), 0); flat.holder.move(at(389)); flat.holder.up(at(389));
    expect([flat.answers, flat.holder.drawn]).toEqual([[], { swiping: false, edge: "leading", label: null }]);
  });

  // The ruling Q26 (the closing review's n1): the settle time judged a swipe
  // at its release alone, so a full swipe that began on a row inside its
  // settle time, aimed at the row that stood there a moment before, and was
  // lifted after it, was committed. Whether the row's writes wait is read
  // when the finger comes down, as what the row offers is: a swipe that
  // began while they waited takes nothing at its release, whenever it is
  // lifted, and the row says so, by showing no label.
  it("aSwipeThatBeganWhileTheRowsWritesWaitedTakesNothingWheneverItIsLifted", () => {
    const h = held(item("c17-poll"), { busy: true });
    h.holder.down(at(100), 390);
    // The settle time ends while the finger is down: the row's writes wait no more.
    h.offer.busy = false;
    h.holder.move(at(340, 302));
    expect([h.offsets, h.holder.drawn]).toEqual([[240], { swiping: true, edge: null, label: null }]);
    h.holder.up(at(340, 302));
    // Nothing is answered; the edge's buttons stand, each a tap of its own.
    expect([h.answers, h.acts, h.holder.drawn]).toEqual([[], [], { swiping: false, edge: "leading", label: null }]);
    // A notice's Read by a full swipe from the trailing edge, the same.
    const read = held(item("notice-stall"), { busy: true });
    read.holder.down(at(300), 390);
    read.offer.busy = false;
    read.holder.move(at(20)); read.holder.up(at(20));
    expect([read.acts, read.holder.drawn]).toEqual([[], { swiping: false, edge: "trailing", label: null }]);
    // The next swipe, begun once the row's writes wait no more, answers once.
    h.holder.down(at(100), 390); h.holder.move(at(340, 302));
    expect(h.holder.drawn).toEqual({ swiping: true, edge: "leading", label: STAR });
    h.holder.up(at(340, 302));
    expect([h.answers, h.clicks]).toEqual([[["1", true]], [0]]);
  });

  // A chat's Done for now by a swipe (the chat plan's Task 17, row X6; the
  // pre-flight's D16): the trailing edge of a chat's row begins with it, and
  // a chat that asks nothing closes by a full swipe, which shows its name
  // before the release and commits it as the row's own action, a release
  // that is no click. A swipe that began while the row's writes waited
  // commits none, and leaves the edge's buttons.
  it("aChatsTrailingSwipeIsDoneForNowAndItsFullSwipeCommitsIt", () => {
    const done = rowActions({ ...item("chat-discussion"), ask: null }, NO_MARKS, true, false);
    expect([done.trailing[0], done.trailingFullSwipe]).toEqual([{ type: "doneForNow" }, true]);
    const h = held(done);
    h.holder.down(at(300), 390); h.holder.move(at(20));
    expect(h.holder.drawn).toEqual({ swiping: true, edge: "trailing", label: "Done for now" });
    h.holder.up(at(20));
    expect([h.answers, h.acts, h.clicks, h.holder.drawn]).toEqual([[], [{ type: "doneForNow" }], [0], NO_SWIPE]);
    // A chat that asks something offers no full swipe: the release leaves its edge's buttons, and a tap on Done for now is the row's action.
    const asks = rowActions(item("chat-discussion"), NO_MARKS, true, false);
    expect([asks.trailing[0], asks.trailingFullSwipe]).toEqual([{ type: "doneForNow" }, false]);
    const tapped = held(asks);
    tapped.holder.down(at(300), 390); tapped.holder.move(at(20)); tapped.holder.up(at(20));
    expect([tapped.acts, tapped.holder.drawn]).toEqual([[], { swiping: false, edge: "trailing", label: null }]);
    tapped.holder.tap({ type: "doneForNow" }, 1);
    expect([tapped.acts, tapped.clicks, tapped.holder.drawn]).toEqual([[{ type: "doneForNow" }], [1], NO_SWIPE]);
    // While the row's writes wait, a tap on it starts none; and a swipe begun then is never full.
    const waiting = held(done, { busy: true });
    waiting.holder.tap({ type: "doneForNow" }, 1);
    waiting.holder.down(at(300), 390); waiting.holder.move(at(20));
    expect(waiting.holder.drawn.label).toBeNull();
    waiting.holder.up(at(20));
    expect(waiting.acts).toEqual([]);
  });

  // The component that hangs the holder on a row, and the screen behind it:
  // its wiring, and that it writes no style of its own. What the holder does
  // with a touch is held by the cases above, which drive it: that only a
  // touch swipes, that the session is made from what the row offers when the
  // finger comes down, that one row of a list is swiped at a time, which way
  // the offset goes and that it is taken back, and the click's count each
  // press of a row and of its menu is handed on with.
  it("theSwipesRowHoldsATouchOnTheRowAndWritesNoStyleOfItsOwn", () => {
    const text = readText("src/ui/stream/SwipeRow.tsx");
    // The holder is told of a touch with the row's measured width.
    expect(text).toContain("holder.down(event, row.getBoundingClientRect().width);");
    // The offset is the row's own --swipe, by the one module that writes a style, on the row the touch came down on and on no other element (audit
    // 1, row 5: on the root, each move of the finger restyled the whole page); the row is marked by its attribute, in Row.
    expect(text).toContain('import { setSwipe } from "../viewport";');
    // It is written while the finger moves and left on the row when the touch ends, the holder's `null`: the sheets read it only while the row is
    // marked, and the release's motion starts from it (audit 1, row 6).
    expect(text).toMatch(/setOffset: \(px\) => \{\n\s+if \(px !== null && element\.current !== null\) setSwipe\(px, element\.current\);\n\s+\},/);
    expect(text).toMatch(/const down = \(event: PointerEvent\): void => \{\n\s+const row = event\.currentTarget, target = event\.target;\n[^\n]+\n\s+element\.current = row;\n\s+holder\.down\(/);
    expect(text.match(/setSwipe\(/g)).toHaveLength(1);
    expect(text).not.toContain("documentElement");
    expect(text).not.toMatch(/\.style\b|style=|setProperty|setAttribute|matchMedia/);
    // The row's four events go to the holder; a touch that begins on what stands over the row is not the row's.
    expect(text).toContain("onPointerMove: (event) => holder.move(event), onPointerUp: (event) => holder.up(event), onPointerCancel: (event) => holder.cancel(event),");
    // A touch that begins on an option button is the button's, a tap that answers (J82), and swipes nothing.
    expect(text).toContain('const OVER = ".menu, .stream-swipe, .row-actions, .row-options, .stream-pick";');
    expect(text).toContain("target.closest(OVER) !== null");
    // The row's unmounting ends the touch; so does a change of what the row offers a swipe.
    expect(text).toContain("useEffect(() => () => holder.gone(), [holder]);");
    expect(text).toMatch(/useEffect\(\(\) => holder\.end\(\), \[holder, offer\]\);/);
    // The buttons a release left showing are shut by a pointer that comes down anywhere but on them.
    expect(text).toContain('document.addEventListener("pointerdown", away, true);');
    expect(text).toContain('return () => document.removeEventListener("pointerdown", away, true);');
    // A committed answer, and a revealed one's tap, are the screen's swipe answer; a committed Read the row's own action.
    expect(text).toContain("onAnswer: (key, full, clicks) => latest.current.onSwipeAnswer(latest.current.row.itemId, key, full, clicks),");
    expect(text).toContain('onAct: (action, clicks) => latest.current.controls.onAct(latest.current.row.itemId, action, { by: "swipe", clicks }),');
    // A tap on a button a swipe left goes to the holder with its click's count.
    expect(text).toContain("onAct: (action, clicks) => holder.tap(action, clicks),");
  });

  it("theScreenAnswersASwipeThroughTheSessionOnTheVersionDrawn", () => {
    const text = readText("src/ui/stream/StreamScreen.tsx");
    // The hold and the measurement: a swipe's answer is the session's, by the path swipe, logged as full or not; core's rows make it, on the version drawn
    // (rowWrites.test.ts), and are given the session's swipe answer where the screen makes them (theScreenAnswersOnTheVersionDrawnAndWritesThroughTheFlow below).
    expect(text).toContain("const swipeAnswer = (itemId: string, key: string, full: boolean, clicks: number): void => writes.swipeAnswer(itemId, key, full, clicks);");
    // An item's row is the swipe's, under its item's own key, and the list draws no other row of an item (J100).
    expect(text).toContain("<SwipeRow key={row.key}");
    expect(text).not.toMatch(/case "closed"|closedControls|<Row /);
    expect(text).toContain("onSwipeAnswer={swipeAnswer}");
    // The rows of the list share the one slot of its swipe.
    expect(text).toContain("const swipes = useMemo<SwipeSlot>(() => ({ held: null }), [session]);");
    expect(text).toContain("slot={swipes}");
  });

  it("theSheetKeepsWhatStandsAtTheEdgeWhereTheRowCameFromAndCutsTheRowAtTheLists", () => {
    const sheet = rules(readText("src/styles/stream.css"));
    const of = (selector: string, media: string | null = null): Record<string, string> | undefined =>
      sheet.find((rule) => rule.selector === selector && rule.media === media)?.decls;
    expect(of(".stream-swipe")).toMatchObject({ "position": "absolute", "top": "0", "min-height": "100%", "max-width": "100%", "background-color": "var(--bg)" });
    expect([of('.stream-swipe[data-edge="leading"]'), of('.stream-swipe[data-edge="trailing"]')]).toEqual([
      { "inset-inline-start": "0" }, { "inset-inline-end": "0", "justify-content": "flex-end" }]);
    // While the row moves, what stands at its edge is moved back by as much; under reduced motion the row does not move, and neither does it.
    expect(of('.row[data-swiping="true"] > .stream-swipe')).toEqual({ translate: "calc(0px - var(--swipe, 0px)) 0" });
    expect(of('.row[data-swiping="true"] > .stream-swipe', "(prefers-reduced-motion: reduce)")).toEqual({ translate: "none" });
    // The release (audit 1, row 6): while the row goes back to its place, what the release left at its edge is moved against it by the same measure
    // over the same time, and so holds still, where a tap finds it at once. It is opted into, for a reader who has not asked for less motion;
    // under the finger it has no transition; and since the buttons are made at the release, their starting style is the row's last offset.
    const MOVING = "(prefers-reduced-motion: no-preference)";
    expect(of(".row > .stream-swipe", MOVING)).toEqual({ transition: "translate var(--t-2) var(--ease)" });
    expect(of('.row[data-swiping="true"] > .stream-swipe', MOVING)).toEqual({ transition: "none" });
    expect(sheet.filter((rule) => Object.keys(rule.decls).some((property) => property.startsWith("transition") || property.startsWith("animation"))).map((rule) => [rule.selector, rule.media]))
      .toEqual([[".row > .stream-swipe", MOVING], ['.row[data-swiping="true"] > .stream-swipe', MOVING]]);
    const starting = [...readText("src/styles/stream.css").replace(/\/\*[\s\S]*?\*\//g, " ").matchAll(/@starting-style\s*\{\s*([^{}]+?)\s*\{\s*([^{}]+?)\s*\}\s*\}/g)];
    expect(starting.map((match) => [match[1], match[2]])).toEqual([[".row > .stream-swipe", "translate: calc(0px - var(--swipe, 0px)) 0;"]]);
    // The two move by one measure: the row's own transition is the same, value for value, and what starts the edge is what holds it under the finger.
    const moving = rules(readText("src/styles/base.css")).filter((rule) => rule.media === MOVING && rule.selector.startsWith(".row")).map((rule) => [rule.selector, rule.decls]);
    expect(moving).toEqual([[".row", { transition: "translate var(--t-2) var(--ease)" }], ['.row[data-swiping="true"]', { transition: "none" }]]);
    expect(starting[0]?.[2]).toBe("translate: " + String(of('.row[data-swiping="true"] > .stream-swipe')?.translate) + ";");
    // The label wraps and is never cut.
    expect(of(".stream-swipe-label")).toEqual({ "font-weight": "600", "color": "var(--text-strong)", "overflow-wrap": "anywhere" });
    // A row swiped past the list's edge makes the list no wider.
    expect(of(".stream-rows")).toEqual({ "overflow-x": "clip" });
    // The row's own move, and its stillness under reduced motion, are the look's.
    const base = readText("src/styles/base.css");
    expect(rules(base).find((rule) => rule.selector === '.row[data-swiping="true"]' && rule.media === null)?.decls).toEqual({ translate: "var(--swipe, 0px) 0" });
    expect(rules(base).find((rule) => rule.selector === '.row[data-swiping="true"]' && rule.media === "(prefers-reduced-motion: reduce)")?.decls).toEqual({ translate: "none" });
  });
});

describe("the filter's bar and its form (S5.5)", () => {
  const NONE: StreamFilter = { kinds: [], host: null, group: null, riskyOnly: false };
  // What the form's choices are made of; the steward's question is the sample as hera serves it.
  const SAMPLES = [item("c17-poll"), item("d3-permission"), item("clio-menu"), item("notice-stall"), item("clio-notice"), decodeItem(parseJson(fixture("c17-steward")))];
  const choices = filterChoices(SAMPLES);

  it("theBarIsItsLineAsOneControlThatClearsTheFilter", () => {
    let cleared = 0;
    const line = "Filtered: andoria-08 \u00B7 38 hidden (2 blocking) \u00B7 Clear";
    const [bar] = expand(FilterBar({ line, onClear: () => { cleared += 1; } })) as [El];
    const clear = byTestId([bar], "filter-clear");
    expect([bar.tag, bar.props, bar.children, textOf(bar)]).toEqual(["div", { "class": "stream-filter-bar", "data-testid": "filter-bar" }, [clear], line]);
    expect([clear.tag, clear.props.class]).toEqual(["button", "btn btn--row"]);
    (clear.props.onClick as (event: unknown) => void)({});
    expect(cleared).toBe(1);
  });

  // The form drawn with `filter`, and every filter it hands back.
  function form(filter: StreamFilter | null): { el: El; changes: (StreamFilter | null)[]; done: () => number } {
    const changes: (StreamFilter | null)[] = [];
    let done = 0;
    const [el] = expand(FilterForm({ parts: filterParts(choices, filter), filter, onChange: (next) => changes.push(next), onDone: () => { done += 1; } })) as [El];
    return { el: el!, changes, done: () => done };
  }

  it("theFormOffersWhatTheStreamHoldsUnderItsTestIds", () => {
    expect(choices).toEqual({ kinds: ["poll", "yesno", "notice"], hosts: ["andoria-08", "clio", "hera"], groups: ["conductor", "my-sessions"] });
    const { el } = form(null);
    expect([el.tag, el.props["data-testid"]]).toEqual(["div", "filter-sheet"]);
    // A checkbox for each kind, under the kind's tag, as a row's.
    const kinds = all([el], (one) => one.props["data-testid"] === "filter-kind");
    expect(kinds.map((box) => [box.tag, box.props.type, box.props["data-kind"], box.props.checked])).toEqual([
      ["input", "checkbox", "poll", false], ["input", "checkbox", "yesno", false], ["input", "checkbox", "notice", false]]);
    const labels = all([el], (one) => one.tag === "label" && one.children.some((child) => typeof child !== "string" && child.props["data-testid"] === "filter-kind"));
    expect(labels.map((label) => textOf(label))).toEqual(["POLL", "YES/NO", "NOTICE"]);
    expect(labels.map((label) => all([label], (one) => one.tag === "svg").map((icon) => icon.props["data-icon"]))).toEqual([["kind-poll"], ["kind-yesno"], ["kind-notice"]]);
    // A select for each of the two, a field of the look's, whose first choice is none and says so in a word of its own (audit 2, row 15); each under its label.
    const selects = ["filter-host", "filter-group"].map((id) => byTestId([el], id));
    expect(selects.map((select) => [select.tag, select.props.class, select.props.value, select.props.disabled])).toEqual([
      ["select", "field", "0", undefined], ["select", "field", "0", undefined]]);
    expect(selects.map((select) => (select.children as El[]).map((option) => [option.tag, option.props.value, textOf(option)]))).toEqual([
      [["option", "0", "Any"], ["option", "1", "andoria-08"], ["option", "2", "clio"], ["option", "3", "hera"]],
      [["option", "0", "Any"], ["option", "1", "conductor"], ["option", "2", "my-sessions"]]]);
    const named = all([el], (one) => one.tag === "label" && one.props.class === "field-label");
    expect(named.map((label) => [textOf(label), label.props.for])).toEqual(selects.map((select, index) => [["Host", "Group"][index], select.props.id]));
    expect(new Set(selects.map((select) => select.props.id)).size).toBe(2);
    const risky = byTestId([el], "filter-risky");
    expect([risky.tag, risky.props.type, risky.props.checked]).toEqual(["input", "checkbox", false]);
    expect(textOf(all([el], (one) => one.tag === "label" && one.children.includes(risky))[0]!)).toBe("Risky only");
    const done = byTestId([el], "filter-done");
    expect([done.tag, done.props.class, textOf(done)]).toEqual(["button", "btn", "Done"]);
  });

  // CC-210. A session's question that lists no option is a choice of its own in the form, after the poll: under
  // the row's own tag for it, `ASK`, with no icon, since the look draws none for it; and ticking it is a filter of
  // the kind `ask`, which a filter set to `poll` does not hold.
  it("theFormOffersTheAskAfterThePollUnderItsRowsTag", () => {
    const poll = item("c17-poll");
    const asks: Item = { ...poll, id: "page:" + "5".repeat(32), options: [] };
    const changes: (StreamFilter | null)[] = [];
    const drawn = (filter: StreamFilter | null): El[] => expand(FilterForm({ parts: filterParts(filterChoices([item("d3-permission"), asks, poll]), filter), filter,
      onChange: (next) => { changes.push(next); }, onDone: () => undefined })) as El[];
    const boxes = (of: El[]): El[] => all(of, (one) => one.props["data-testid"] === "filter-kind");
    const first = drawn(null);
    expect(boxes(first).map((box) => [box.props["data-kind"], box.props.checked])).toEqual([["poll", false], ["ask", false], ["yesno", false]]);
    const labels = all(first, (one) => one.tag === "label" && one.children.some((child) => typeof child !== "string" && child.props["data-testid"] === "filter-kind"));
    expect(labels.map((label) => textOf(label))).toEqual(["POLL", L.askTag, "YES/NO"]);
    expect(labels.map((label) => all([label], (one) => one.tag === "svg").map((icon) => icon.props["data-icon"]))).toEqual([["kind-poll"], [], ["kind-yesno"]]);
    (boxes(first)[1]!.props.onChange as (event: unknown) => void)({});
    // A filter set to `poll` shows its own box ticked and the ask's not; the ask ticked beside it keeps the poll.
    const second = drawn({ ...NONE, kinds: ["poll"] });
    expect(boxes(second).map((box) => [box.props["data-kind"], box.props.checked])).toEqual([["poll", true], ["ask", false], ["yesno", false]]);
    (boxes(second)[1]!.props.onChange as (event: unknown) => void)({});
    expect(changes).toEqual([{ ...NONE, kinds: ["ask"] }, { ...NONE, kinds: ["poll", "ask"] }]);
  });

  it("eachChoiceIsAFilterAtOnceAndAFilterThatNarrowsNothingIsNone", () => {
    const pick = (el: El, id: string, value: string): void => (byTestId([el], id).props.onChange as (event: unknown) => void)({ currentTarget: { value } });
    const tick = (box: El): void => (box.props.onChange as (event: unknown) => void)({});
    const first = form(null);
    tick(all([first.el], (one) => one.props["data-kind"] === "yesno")[0]!);
    pick(first.el, "filter-host", "2");
    tick(byTestId([first.el], "filter-risky"));
    pick(first.el, "filter-group", "0");
    expect(first.changes).toEqual([{ ...NONE, kinds: ["yesno"] }, { ...NONE, host: "clio" }, { ...NONE, riskyOnly: true }, null]);
    (byTestId([first.el], "filter-done").props.onClick as (event: unknown) => void)({});
    expect(first.done()).toBe(1);

    // A filter that is on shows in every control, and each change keeps its other parts.
    const on: StreamFilter = { kinds: ["notice", "poll"], host: "clio", group: null, riskyOnly: true };
    const second = form(on);
    expect(all([second.el], (one) => one.props["data-testid"] === "filter-kind").map((box) => box.props.checked)).toEqual([true, false, true]);
    expect(["filter-host", "filter-group"].map((id) => byTestId([second.el], id).props.value)).toEqual(["2", "0"]);
    expect(byTestId([second.el], "filter-risky").props.checked).toBe(true);
    tick(all([second.el], (one) => one.props["data-kind"] === "poll")[0]!);
    tick(all([second.el], (one) => one.props["data-kind"] === "yesno")[0]!);
    pick(second.el, "filter-host", "0");
    tick(byTestId([second.el], "filter-risky"));
    expect(second.changes).toEqual([{ ...on, kinds: ["notice"] }, { ...on, kinds: ["notice", "poll", "yesno"] }, { ...on, host: null }, { ...on, riskyOnly: false }]);
    // The last part let go leaves no filter; and a value the form does not offer changes nothing.
    const last = form({ ...NONE, host: "hera" });
    pick(last.el, "filter-host", "0");
    pick(last.el, "filter-host", "9");
    pick(last.el, "filter-host", "x");
    expect(last.changes).toEqual([null]);
  });

  // A filter on a value the stream no longer holds stays in view, so that it can be let go.
  it("aChoiceTheStreamNoLongerHoldsIsStillOffered", () => {
    const { el } = form({ ...NONE, kinds: ["chat"], host: "vulcan" });
    expect(all([el], (one) => one.props["data-testid"] === "filter-kind").map((box) => [box.props["data-kind"], box.props.checked])).toEqual([
      ["poll", false], ["yesno", false], ["notice", false], ["chat", true]]);
    const host = byTestId([el], "filter-host");
    expect([(host.children as El[]).map((option) => textOf(option)), host.props.value]).toEqual([["Any", "andoria-08", "clio", "hera", "vulcan"], "4"]);
    // A part the stream offers nothing for, and that is not set, is not drawn (J141; the lead's word of 2026-12-04): no select that cannot be opened,
    // and no line in its place. Until then it was a disabled select under `Nothing to choose.`.
    const poll = item("c17-poll");
    const one = filterChoices([{ ...poll, asker: { ...poll.asker, group: null } }]);
    const bare = expand(FilterForm({ parts: filterParts(one, null), filter: null, onChange: () => undefined, onDone: () => undefined })) as El[];
    const selects = (drawn: El[]): string[] => all(drawn, (found) => found.tag === "select").map((found) => String(found.props["data-testid"]));
    expect([one.groups, selects(bare)]).toEqual([[], ["filter-host"]]);
    expect(all(bare, (found) => found.props.disabled !== undefined || found.props.class === "option-reason")).toEqual([]);
    // Set, such a part is drawn, so that it can be let go: its one choice beside `Any`.
    const set = expand(FilterForm({ parts: filterParts(one, { ...NONE, group: "alpha" }), filter: { ...NONE, group: "alpha" }, onChange: () => undefined, onDone: () => undefined })) as El[];
    expect([selects(set), (byTestId(set, "filter-group").children as El[]).map((option) => textOf(option)), byTestId(set, "filter-group").props.value])
      .toEqual([["filter-host", "filter-group"], ["Any", "alpha"], "1"]);
    // With no item at all, as over an empty list whose filter is set: no kinds' group, and only what is set.
    const none = expand(FilterForm({ parts: filterParts(filterChoices([]), { ...NONE, kinds: ["chat"] }), filter: { ...NONE, kinds: ["chat"] }, onChange: () => undefined,
      onDone: () => undefined })) as El[];
    expect([selects(none), all(none, (found) => found.props["data-testid"] === "filter-kind").map((box) => box.props["data-kind"])]).toEqual([[], ["chat"]]);
    const empty = expand(FilterForm({ parts: filterParts(filterChoices([]), null), filter: null, onChange: () => undefined, onDone: () => undefined })) as El[];
    expect([selects(empty), all(empty, (found) => found.props.class === "stream-filter-kinds")]).toEqual([[], []]);
  });
});

describe("the review of the answers not sent (S9.5)", () => {
  const entry = (id: string, more: Partial<OutboxEntry> = {}): OutboxEntry => ({ id, kind: "answer", target: POLL, key: "2", condition: null, path: "screen", digest: "0".repeat(64),
    text: null, title: "ares-pipeline", run: "blocking", given_at: "2026-11-07T22:02:00.000Z", hold_ms: 3000, shown_message_id: null, ...more });
  const FIRST = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", SECOND = "5d3a0b2f-9c4e-4a7b-8d2f-3e4a5b6c7d8e";

  it("eachAnswerIsListedUnderItsTitleWithSendAndDiscard", () => {
    const sent: string[] = [], dropped: string[] = [];
    let done = 0;
    const entries = [entry(FIRST), entry(SECOND, { target: PERMISSION, key: "1", title: "nix-switch" })];
    const lines = new Map([[POLL, "Answer 2, given 14:02 offline"], [PERMISSION, "Answer 1, given 13:40 offline"]]);
    const [el] = expand(ReviewList({ entries, lines, waiting: false, line: null, onSend: (id) => sent.push(id), onDiscard: (id) => dropped.push(id), onDone: () => { done += 1; } })) as [El];
    expect([el.tag, el.props["data-testid"]]).toEqual(["div", "review-sheet"]);
    const listed = all([el], (one) => one.props["data-testid"] === "review-entry");
    expect(listed.map((one) => [one.tag, one.props["data-answer"]])).toEqual([["li", FIRST], ["li", SECOND]]);
    expect(listed.map((one) => (one.children as El[]).slice(0, 2).map((part) => textOf(part)))).toEqual([
      ["ares-pipeline", "Answer 2, given 14:02 offline"], ["nix-switch", "Answer 1, given 13:40 offline"]]);
    const send = all([listed[1]!], (one) => one.props["data-testid"] === "review-send")[0]!, discard = all([listed[1]!], (one) => one.props["data-testid"] === "review-discard")[0]!;
    expect([[send.tag, send.props.class, textOf(send)], [discard.tag, discard.props.class, textOf(discard)]]).toEqual([["button", "btn btn--primary", "Send"], ["button", "btn btn--danger", "Discard"]]);
    (send.props.onClick as (event: unknown) => void)({});
    (discard.props.onClick as (event: unknown) => void)({});
    expect([sent, dropped]).toEqual([[SECOND], [SECOND]]);
    // No line of an outcome while there is none; and Done at the foot.
    expect(all([el], (one) => one.props.role === "status")).toEqual([]);
    const close = byTestId([el], "review-done");
    expect([close.tag, textOf(close)]).toEqual(["button", "Done"]);
    (close.props.onClick as (event: unknown) => void)({});
    expect(done).toBe(1);
  });

  // The screens' review, U15: while the sheet waits, from a press until the
  // settle after its list was drawn anew (core's Review, held by
  // review.test.ts), every entry's Send and Discard wait, the neighbour's
  // that moves into the place of the answer acted on among them. Done does not.
  it("whileTheSheetWaitsEveryEntrysButtonsWaitAndWhatASendCameToStandsUnderTheList", () => {
    const entries = [entry(FIRST), entry(SECOND, { target: PERMISSION })];
    const [el] = expand(ReviewList({ entries, lines: new Map(), waiting: true, line: "Item changed: look again.", onSend: () => undefined, onDiscard: () => undefined,
      onDone: () => undefined })) as [El];
    const state = (id: string): unknown[][] => all([el], (one) => one.props["data-testid"] === id).map((button) => [button.props.disabled, button.props["aria-busy"]]);
    expect([state("review-send"), state("review-discard"), state("review-done")]).toEqual([[[true, "true"], [true, "true"]], [[true, "true"], [true, "true"]], [[undefined, undefined]]]);
    // An answer the flow gave no line for is listed under its title alone.
    expect(all([el], (one) => one.props["data-testid"] === "review-entry").map((one) => (one.children as El[]).map((part) => part.tag))).toEqual([["p", "div"], ["p", "div"]]);
    const [status] = all([el], (one) => one.props.role === "status");
    expect([status?.props.class, textOf(status ?? [])]).toEqual(["field-status", "Item changed: look again."]);
  });
});

// The screen keeps listeners, timers and an observer, so its wiring is read
// from its text: what it tells the model and the session, which of core's
// pieces it hands each press and each drawing to, and that it draws through
// the one value core/ gives. No case here pins a line of core's own source
// but the one that makes a row's version with copies that are not kept (the
// screens' review, U5): what core does is held where it is run.
describe("the stream's screen (S5.7; the design, section 8)", () => {
  const text = readText("src/ui/stream/StreamScreen.tsx");

  // J91: the screen holds no arrival and keeps no row of its own. One list stands while the screen is shown (stream/stable.ts), which the drawing
  // itself takes of; and the screen asks it for a fresh open at John's own Refresh, at a change of the filter, at a purge, and when the page is
  // shown again after it was hidden, and at nothing else.
  // The coordinator's rule of 2026-12-02: a drawing writes to nothing that a drawing reads. The order the list tells the session (J104) is told
  // as the drawing is committed, in a layout effect, and only where it is another than the order the session holds; the drawing itself writes
  // nothing to the session.
  it("theListsOrderIsToldTheSessionAsTheDrawingIsCommittedAndOnlyWhenItIsAnother", () => {
    expect(text).toContain("  const places = stable.drawn ? stable.places : null;\n  useLayoutEffect(() => {\n"
      + "    if (places !== null && !sameOrder(session.listed, places)) session.listed = places;\n  });");
    expect(text.match(/session\.listed = /g)).toHaveLength(1);
    expect(text).toContain("function sameOrder(a: readonly string[], b: readonly string[]): boolean {\n  return a.length === b.length && a.every((id, place) => id === b[place]);\n}");
  });

  // audit-60, F1 (John's rule of 2026-12-03, of what stands under his cursor): the room at the list's foot that is all the scroller shows is let
  // go only where no pointer rests on the list, and what rests is the sweep's own finding, by the rule it lets the rows of what was go by: no
  // pointer down, none seen on the list, and no mouse over it that was never seen to move. The sweep notes it each time it runs, a pointer
  // taken to rest wherever it returns early; the drawing's settling of the room, which follows the sweep among the layout effects, is handed
  // it; and where the sweep is no part of a drawing, the moment a pointer stopped resting, the room is let go then, the list's stillness told
  // that its rows came unasked, and the screen drawn again. What the room does with that is held where it is run (test/ui/extent.test.ts),
  // and what he sees of it in a browser by aRunOfRowsTakenAtTheListsEndBringsNoRowUnderAMouseAtRestAndTheRoomGoesOnceTheMouseHasLeft.
  it("theRoomThatIsAllThatShowsIsLetGoByTheSweepsOwnFindingThatNoPointerRests", () => {
    expect(text).toContain("  const resting = useRef(true);\n  const drawing = useRef(false);\n  drawing.current = true;\n  const sweep = (): void => {\n"
      + "    const root = list.current;\n    resting.current = true;\n    if (root === null || fingers.current.any) return;\n    const y = aim.current.y;\n"
      + "    if (y === null && !aim.current.touch && root.matches(\":hover\")) return;\n");
    expect(text).toContain("    resting.current = y !== null;\n    if (y === null && !drawing.current && whenNoPointerRests(root)) {\n"
      + "      writes.still.cameUnasked(now());\n      refreshed.value += 1;\n    }\n  };\n  const sweeping = useRef(sweep);");
    // Nothing else says whether a pointer rests, or that a drawing is under way.
    expect(text.match(/resting\.current = /g)).toHaveLength(2);
    expect(text.match(/drawing\.current = /g)).toHaveLength(2);
    expect(text.match(/whenNoPointerRests\(/g)).toHaveLength(1);
    // The drawing: the sweep first, then the room, told what the sweep found; and the drawing is over at the last of them.
    expect(text).toContain("  useLayoutEffect(() => afterDrawing(list.current, keeping.current, empty.current, resting.current));\n"
      + "  useLayoutEffect(() => closeUp(list.current, closing.current));\n  useLayoutEffect(() => {\n    drawing.current = false;\n  });\n");
    expect(text.match(/afterDrawing\(/g)).toHaveLength(1);
    expect(text.indexOf("useLayoutEffect(() => sweeping.current());")).toBeLessThan(text.indexOf("useLayoutEffect(() => afterDrawing("));
    expect(text.indexOf("useLayoutEffect(() => sweeping.current());")).toBeGreaterThan(text.indexOf("drawing.current = true;"));
  });

  // audit-60b, finding 1: a mouse that the list was told had left it for something drawn over it is followed over the whole page, since the list
  // hears nothing of it while it is covered. A move inside the place the list shows is where it rests now, and lets nothing go; a move out of
  // that place, or off the page, is his leaving, and the sweep is asked as at any leaving. A move the list itself hears ends the following.
  // Nothing of it reads `:hover`. What he sees of it is three cases of e2e/still.spec.ts, in the desktop projects.
  it("aMouseUnderSomethingDrawnOverTheListIsFollowedOverThePageUntilItLeavesByHisHand", () => {
    expect(text).toContain("import { leftByHisHand, PointersDown } from \"../../core/stream/pointers\";");
    // The place the list shows: its own box within its scroller's.
    expect(text).toContain("function shownOf(root: Element): Box | null {\n"
      + "  const own = root.getBoundingClientRect(), view = root.closest(\".scroll\")?.getBoundingClientRect() ?? own;\n"
      + "  const box = { left: Math.max(own.left, view.left), top: Math.max(own.top, view.top), right: Math.min(own.right, view.right), bottom: Math.min(own.bottom, view.bottom) };\n"
      + "  return box.right > box.left && box.bottom > box.top ? box : null;\n}");
    expect(text).toContain("  const covered = useRef(false);\n");
    expect(text).toContain("    const leftIt = (): void => {\n      covered.current = false;\n      at.y = null;\n      at.touch = false;\n      sweeping.current();\n    };\n"
      + "    const movedUnder = (event: PointerEvent): void => {\n      const root = list.current;\n"
      + "      if (!covered.current || event.pointerType !== \"mouse\" || root === null || (event.target instanceof Node && root.contains(event.target))) return;\n"
      + "      if (leftByHisHand({ x: event.clientX, y: event.clientY, onThePage: true }, shownOf(root))) leftIt();\n      else at.y = event.clientY;\n    };\n"
      + "    const wentOff = (event: PointerEvent): void => {\n      if (covered.current && event.pointerType === \"mouse\" && event.relatedTarget === null) leftIt();\n    };\n");
    // Heard at the window, before anything of the page hears it, for as long as the screen stands.
    expect(text).toContain("    window.addEventListener(\"pointermove\", movedUnder, true);\n    window.addEventListener(\"pointerout\", wentOff, true);\n");
    expect(text).toContain("      window.removeEventListener(\"pointermove\", movedUnder, true);\n      window.removeEventListener(\"pointerout\", wentOff, true);\n");
    // A pointer the list itself sees is followed no more; and the only places that say the mouse is covered, or is not.
    expect(text).toContain("    at.panned = false;\n    covered.current = false;\n    if (at.timer !== null) clearTimeout(at.timer);\n");
    expect(text.match(/covered\.current = true;/g)).toHaveLength(1);
    expect(text.match(/covered\.current = false;/g)).toHaveLength(3);
    expect(text.match(/leftByHisHand\(/g)).toHaveLength(2);
    // The sweep's own rule is as it was: where the list knows a height, no `:hover` is asked.
    expect(text.match(/matches\(\":hover\"\)/g)).toHaveLength(1);
  });

  // audit-53, Q4(a) (J126): the numbers are those of the rows drawn. The list says which items' rows its drawing keeps off (stable.ts, `keptOff`),
  // and the screen tells the stream's model so by the same rule: as the drawing is committed, in a layout effect, which the browser paints only
  // after; never in the drawing itself. The model sets its view only where the ids are others (held where it is run, in model.test.ts), and a
  // screen that goes tells it that none is kept off. The numbers themselves are the model's, and the screen counts nothing.
  it("theRowsTheListKeepsOffAreToldTheModelAsTheDrawingIsCommittedAndNoneOnceTheScreenHasGone", () => {
    expect(text).toContain("  const keptOff = stable.keptOff;\n  useLayoutEffect(() => stream.keepsOff(keptOff));\n"
      + "  useLayoutEffect(() => () => stream.keepsOff(new Set<string>()), [stream]);");
    expect(text.match(/\.keepsOff\(/g)).toHaveLength(2);
    // It is read off the list after the drawing's own taking, which is what says it.
    expect(text.indexOf("const keptOff = stable.keptOff;")).toBeGreaterThan(text.indexOf("const screen = streamScreen({"));
  });

  // J147 (John, 2026-12-04: "I don't want to ever have to click the "Refresh" button. The contents of the Inbox pane should always be current and
  // always be actionable"). A row of what was leaves by itself, and the hard rule (J117: nothing under his pointer changes but by his own act) is
  // kept by which rows the screen lets go, and when. The wiring is held here by its words, and what he sees of it in a browser by e2e/still.spec.ts.
  it("theRowsOfWhatWasAreLetGoByWhereAPointerRestsAndNoneWhileOneIsDown", () => {
    // None while a finger or a button is down; none where a mouse is over the list and was never seen to move there; else the rows wholly under
    // the height a pointer rests at, and every one where none rests on the list.
    expect(text).toContain("const aim = useRef<{ y: number | null; touch: boolean; panned: boolean; tapped: { x: number; y: number } | null; timer: ReturnType<typeof setTimeout> | null }>(\n"
      + "    { y: null, touch: false, panned: false, tapped: null, timer: null });");
    expect(text).toContain("    if (root === null || fingers.current.any) return;\n    const y = aim.current.y;\n    if (y === null && !aim.current.touch && root.matches(\":hover\")) return;\n");
    expect(text).toContain("    for (const row of root.querySelectorAll<HTMLElement>(\"li[data-was-key]\")) {\n"
      + "      if (y === null || row.getBoundingClientRect().top > y) keys.push(row.getAttribute(\"data-was-key\") ?? \"\");\n    }\n");
    // The drawing the sweep asks for is said to the list's stillness first: a row that keeps its place in it has not moved and keeps its time, so that
    // a press on the row the pointer rests on is not lost to the sweep that his own move onto it began (stream/stillness.ts, `swept`).
    expect(text).toContain("    if (keys.length > 0 && stable.sweep(keys)) {\n      writes.still.swept();\n      refreshed.value += 1;\n    }");
    // It is asked after every drawing; when a pointer is lifted, in a turn of its own; when a mouse leaves the list; when a finger has been away
    // for AIM_MS, has scrolled the list, or the page is hidden.
    expect(text).toContain("const AIM_MS = 3_000;");
    // Let go in the drawing itself, after the rows' boxes are kept and before the drawing is painted: let go after
    // the paint, the row another hand took stood for a frame as a row of what was, and then went.
    expect(text).toContain("  useLayoutEffect(() => keepBoxes(list.current, boxes.current, scrolledWas.current));\n");
    expect(text).toMatch(/useLayoutEffect\(\(\) => keepBoxes\([^\n]+\n(?:  \/\/[^\n]*\n)+  useLayoutEffect\(\(\) => sweeping\.current\(\)\);\n/);
    expect(text).not.toContain("useEffect(() => sweeping.current())");
    // A finger has scrolled the list only where the engine took its touch for a pan, its cancel, and the list then scrolls: the scroll of a
    // list that closes up after his own tap, the engine's or the screen's own, is none of his, and lets nothing go.
    expect(text).toContain("      at.timer = event.pointerType === \"mouse\" ? null : setTimeout(unaimed, AIM_MS);\n      at.panned = event.pointerType !== \"mouse\" && event.type === \"pointercancel\";\n"
      + "      setTimeout(() => sweeping.current(), 0);");
    expect(text).toContain("    at.touch = !mouse;\n    at.tapped = mouse ? null : { x: event.clientX, y: event.clientY };\n    at.panned = false;\n");
    expect(text).toContain("    const scrolled = (): void => {\n      if (at.touch && at.panned) unaimed();\n    };\n");
    // A page put away takes a finger off the list and never a mouse, which rests where it was last seen when the page is shown again (J117).
    expect(text).toContain("    const hidden = (): void => {\n      if (document.visibilityState === \"hidden\" && at.touch) unaimed();\n    };");
    expect(text).not.toContain("if (document.visibilityState === \"hidden\") unaimed();");
    expect(text).toContain("    window.addEventListener(\"pointerup\", lifted);\n    window.addEventListener(\"pointercancel\", lifted);\n"
      + "    scroller?.addEventListener(\"scroll\", scrolled, { passive: true });\n    document.addEventListener(\"visibilitychange\", hidden);");
    // A pointer seen on the list rests where it was seen, a finger's tap for AIM_MS from its lift; a mouse that leaves the list rests on it no more.
    // A mouse is seen on the list only where it is one: the move an engine makes up at the point a finger last touched, at the tap or when the
    // layout next changes under it, is no mouse of his, and ends no finger's three seconds.
    expect(text).toContain("    const mouse = event.pointerType === \"mouse\";\n"
      + "    if (mouse && at.tapped !== null && Math.abs(event.clientX - at.tapped.x) < 1 && Math.abs(event.clientY - at.tapped.y) < 1) return;\n    at.y = event.clientY;\n");
    expect(text).toContain("    if (at.timer !== null) clearTimeout(at.timer);\n    at.timer = null;\n    if (!at.touch) sweeping.current();");
    // A mouse rests where it was seen through a page that is hidden and shown again: a hidden page ends a finger's rest alone, and a leaving
    // that the list is told of while the page is hidden, as for the cover that lies over it then, is none of his. Nor is a mouse's leaving
    // while the last pointer seen on the list was a finger: no mouse rested there.
    // Nor is a leaving for anything else the page draws over the list, a sheet above all (audit-60b, finding 1): judged by where the mouse is
    // (core's leftByHisHand, held in test/core/stream/pointers.test.ts), such a leaving lets nothing go and asks nothing of the sweep; the
    // mouse rests at the height the engine gave with it. Only a leaving by his hand ends the rest.
    expect(text).toContain("  const unaimedByLeaving = (event: PointerEvent): void => {\n    if (event.pointerType !== \"mouse\" || aim.current.touch || document.visibilityState === \"hidden\") return;\n");
    expect(text).toContain("    const root = list.current;\n"
      + "    if (root !== null && !leftByHisHand({ x: event.clientX, y: event.clientY, onThePage: event.relatedTarget !== null }, shownOf(root))) {\n"
      + "      aim.current.y = event.clientY;\n      covered.current = true;\n      return;\n    }\n"
      + "    covered.current = false;\n    aim.current.y = null;\n    aim.current.touch = false;\n    sweeping.current();\n  };");
    expect(text.match(/stable\.sweep\(/g), "the one place the list is asked to let rows go").toHaveLength(1);
    // A row of what was says its own key in the page, by which the screen names it to the list; a row that can be pressed has none.
    const row = readText("src/ui/stream/Row.tsx");
    expect(row).toContain('<li class="row" data-testid="row" data-stale={row.stale} data-was={row.itemId} data-was-key={row.key} ');
    expect(row.match(/data-was-key=/g)).toHaveLength(1);
    // A group of what was carries its key too, and a group that still is one carries none: it leaves whole, by the same rule.
    expect(readText("src/ui/stream/Group.tsx")).toContain('<li class="stream-group" data-was={group.stale === null ? undefined : "true"} data-was-key={group.stale === null ? undefined : group.key}>');
  });

  it("theScreenDrawsTheListAsItStandsAndOpensItAnewOnlyWhereThatIsOwed", () => {
    expect(text).toContain("const stable = useMemo(() => new StableStream(), [session]);");
    expect(text.match(/stable\.reopen\(\);/g)).toHaveLength(1);
    // No idle cover (J207, John's word of 2026-12-09: "It should *always* show me anything actionable, always", of a list he read as empty under
    // a badge of 5). From the ruling of 2026-12-01 until that day the purge of ten idle minutes put one control in the list's place and no row
    // was drawn until he pressed it. Nothing of that cover is left: no mark of it, no lift, no key's branch, no drawing, no line, no rule.
    expect(text).not.toMatch(/idleCover|uncover|idlePurge|data-covered|stream-cover|listIdle|if \(covered\)/);
    expect(Object.keys(L)).not.toContain("listIdle");
    expect(rules(readText("src/styles/stream.css")).filter((rule) => rule.selector.includes("stream-cover"))).toEqual([]);
    // A fresh open is asked for only where nothing of the list is painted (John's word of 2026-12-03; stable.ts): at a filter that changed. A
    // purge, of a page that is put away or of ten idle minutes, takes the rows' text alone; and a page put away and shown again asks nothing.
    expect(text).toContain("  else if (under.filter !== view.filter || under.purges !== purges) {\n");
    expect(text).toContain("    if (under.filter !== view.filter) stable.reopen();\n    else stable.purged();\n    openedUnder.current = { stable, filter: view.filter, purges };\n  }\n");
    expect(text).not.toMatch(/under\.hidden/);
    expect(text.match(/stable\.reopen\(/g), "the one place a fresh open is asked for").toHaveLength(1);
    expect(text.match(/stable\.purged\(/g)).toHaveLength(1);
    // There is no Refresh (J147, John's word of 2026-12-04: "I don't want to ever have to click the "Refresh" button. The contents of the Inbox pane
    // should always be current and always be actionable"). Until that day his own Refresh was the third place: it sorted the list anew and put it
    // at its top, and it was what a row of what was waited for.
    expect(text).not.toMatch(/stream-refresh|refreshList|const refresh = /);
    // The list is taken in the drawing, by core's one function, with what only the screen knows: whether hera is heard, whether a row's text is on
    // its way, and the store's snapshot of an item that left.
    expect(text).toMatch(/view, list: stable, local, rowCopies, openGroups: openGroups\.value,[^;]+settled: reach === "live" \|\| reach === "backoff" \|\| reach === "unpaired", ready: \(item\) => !session\.rowTextComing\(item\),\n\s+stored: \(id\) => session\.stored\(id\),/);
    // And once a wait of the list's own has had its time the screen is drawn again, by the timer the stillness's waits share.
    expect(text).toContain("const waits = [writes.still.waitsFor(now()), stable.waitsFor(now())].filter((one): one is number => one !== null);");
    // And a drawing made in a wait's last moments is drawn again at once: it drew its rows waiting, and by its effect nothing waits (the look's
    // settleIn, held by look.test.ts). Without it such a row stood with its buttons held until something else drew the screen.
    expect(text).toContain("const drawnWaiting = writes.still.waitsFor(now()) !== null || stable.waitsFor(now()) !== null;\n  useEffect(() => {");
    expect(text).toContain("const left = settleIn(drawnWaiting, waits.length === 0 ? null : Math.min(...waits));\n    if (left === null) return;");
    expect(text.indexOf("writes.drew(screen, "), "the stillness is told of the drawing before its waits are read").toBeLessThan(text.indexOf("const drawnWaiting = "));
    expect(text).not.toMatch(/DrawnStream|KEPT_FOR_MS|FADE_MS|setHolding|releaseHeld|departedSince|fading/);
    // The pointers down are core's record (stream/pointers.ts, held by pointers.test.ts), told of each that comes down with its type and
    // whether it is the first of it. A lift the page never hears leaves none counted as down (N7): a capture lost at its element is a lift,
    // the browser's own menu lets a mouse go, and a window that loses the focus or a page that is hidden lets every pointer go. A capture
    // lost at the document, as when a row is taken out of the page under a finger, is no lift.
    expect(text).toContain('window.addEventListener("pointerup", lifted);');
    expect(text).toContain('window.addEventListener("pointercancel", lifted);');
    expect(text).toContain("onPointerDown={pressed}");
    expect(text).toContain("const fingers = useRef(new PointersDown());");
    expect(text).toContain("fingers.current.down(event.pointerId, event.pointerType, event.isPrimary);");
    expect(text).toContain("const lifted = (event: PointerEvent): void => void down.up(event.pointerId);");
    expect(text).toMatch(/const uncaptured = \(event: PointerEvent\): void => \{\n\s+if \(event\.target instanceof Element\) lifted\(event\);\n\s+\};/);
    expect(text).toContain("const lost = (): void => down.lost();");
    expect(text).toContain("const menuAsked = (): void => fingers.current.menuAsked();");
    for (const [target, type, listener] of [["window", "lostpointercapture", "uncaptured"], ["window", "blur", "lost"], ["document", "visibilitychange", "hidden"]] as const) {
      expect(text, type).toContain(target + '.addEventListener("' + type + '", ' + listener + ");");
      expect(text, type).toContain(target + '.removeEventListener("' + type + '", ' + listener + ");");
    }
    expect(text).toContain('if (document.visibilityState === "hidden") lost();');
    // A screen that goes leaves no timer.
    expect(text).toContain("window.clearTimeout(id);");
  });

  it("theScreenTellsTheSessionOfTheRowsOnScreenAndOpensARowsItem", () => {
    expect(text).toContain("new IntersectionObserver(");
    expect(text).toContain("if (entry.isIntersecting) session.rowAppeared(id);");
    expect(text).toContain("else session.rowDisappeared(id);");
    expect(text).toContain("void session.markOpened(itemId);");
    expect(text).toContain('push({ name: "item", tag }, { v: 1, item_id: itemId });');
    // The history is written through routes.ts alone, by the app's own push.
    expect(text).not.toMatch(/pushState|replaceState|history\./);
    expect(readText("src/ui/App.tsx")).toContain("if (step.entry) pushScreen(history, to, state);");
  });

  // What the app's root does for the stream: it draws the screen of the
  // session in force and hands it to the frame; it shows the session's
  // passing line on the page's one notice board, and makes no line of its
  // own; and its title names no item while a Positron item is on screen (P9).
  it("theAppHandsTheStreamToTheFrameAndTheSessionsLineToTheBoard", () => {
    const shell = readText("src/ui/App.tsx");
    expect(shell.match(/<StreamScreen /g)).toHaveLength(1);
    expect(shell).toContain("const stream = framed && session !== null && (");
    // The link's arrival is the page's, made once: the root keeps it for the
    // page's life, tells it what the page shows before each drawing of the
    // stream, and hands the one value to every screen of the stream it draws.
    expect(shell).toContain("const link = useMemo(() => new LinkArrival(shownTag), []);");
    expect(shell).toMatch(/if \(framed && session !== null\) link\.shows\(layout\.value === "one", shownTag\);\n(\s*\/\/[^\n]*\n)*\s*const stream = framed && session !== null && \(/);
    expect(shell).toContain("link={link}");
    expect(shell.match(/new LinkArrival\(/g)).toHaveLength(1);
    // The place John comes back to in one column is the page's too (ReturnPlace, held by screen.test.ts): the root keeps one for the page's life, tells it what the item's
    // screen has in front while one stands, so that the screen's going clears nothing, and hands it to the stream's screen.
    expect(shell).toContain("const place = useMemo(() => new ReturnPlace(), []);");
    expect(shell).toContain('if (framed && inFront.value !== null) place.inFront(layout.value === "one", inFront.value.tag);');
    expect(shell).toContain("place={place}");
    // And the screen is told that the root is covered, which it hands to core's record of what stands over the list (stream/over.ts, held by over.test.ts): that record then
    // gives the drawing no sheet, and lets go of the one that was open.
    expect(shell).toContain("push={pushFromList} hidden={covered.value} layout={layout.value}");
    // What the list pushes goes through core's rule for it (listStep of app/routes.ts, held by routes.test.ts), and through nothing else: the row of the item that lies
    // under the side screen in front is the page's own way back, and every other open from the list is the step core makes of it, taken as any push's is: the push it
    // was, but for the row pressed where the pass moved on beneath the side screen, which is one entry over it (the fix wave's Task 54). No other screen is handed that.
    expect(shell).toContain('const step = listStep(route.value, to, state, inFront.value, entry.value);\n    if (step === "back") back();\n    else take(step, to, state);');
    expect(shell.match(/pushFromList\b/g)).toHaveLength(2);
    expect(readText("src/ui/stream/StreamScreen.tsx")).toContain("const stood = over.drawn(hidden, layout);");
    expect(shell.match(/new ReturnPlace\(/g)).toHaveLength(1);
    expect(shell).not.toContain("openedAt");
    // The line's tone is core's to say (passingTone of app/copyId.ts; J62): the word of a copy the browser took is no warning.
    expect(shell).toContain('end = line === null ? null : notices.showWhile(line, passingTone(line));');
    expect(shell).toContain("const unsubscribe = session.line.subscribe(show);");
    // Since J126 (John's word of 2026-12-03: a badge of 1 stood over an empty list) a paired page's number is how many items its Inbox lists (StreamView.listed); the gateway's badge count is an unpaired page's alone.
    // Which number that is, and the title of it, is core's to say (`carried` of app/nav.ts, held by nav.test.ts). That the root hands core the rows listed, and gives
    // the title and the tab's icon what it is told, is a browser's to show, and read from the root's text here no longer (audit 48, finding 5):
    // theTitleTheBadgeAndTheCountsAgree of e2e/look.spec.ts, under hera's counts made 44 and 9, and theTabsIconFollowsTheTitlesCountAsItComesGoesAndComesAgain of
    // e2e/tab-icon.spec.ts. The number of rows listed is the view's own:
    expect(shell).toContain("const streamListed = session === null ? null : signalOf(session.stream.view).value.listed;");
    // The stream's rows answer for the item the path names until its screen has said, by core's judgement of the title (positronInFront of app/routes.ts, held by routes.test.ts).
    expect(shell).toContain("positronInFront(route.value, saidUnder(inFront.value, beganTag, passCount), session.stream.rows, inFront.value);");
  });

  // The row a link brought the page to (the addendum, section 6): the screen
  // keeps no tag of its own, since it is drawn anew at each return to the
  // Inbox; it reads the page's, and says the arrival is made before it
  // centres the row and rings it, so that no later screen does either again.
  it("theScreenReadsThePagesLinkAndMakesItsArrivalOnce", () => {
    expect(text).toContain("const tag = link.tag;");
    expect(text).toMatch(/if \(row === undefined\) return;\n\s+link\.made\(\);\n\s+row\.scrollIntoView\(\{ block: "center" \}\);\n\s+arrived\.value = found\.itemId;/);
    // A row is brought to the centre in two places and no third: here, and for the place John comes back to, below.
    expect(text.match(/scrollIntoView\(\{ block: "center" \}\)/g)).toHaveLength(2);
    expect(text).toContain("}, ARRIVED_FOR_MS);");
    // No tag is kept by the screen, and none is taken as a prop: only the page's own value.
    expect(text).not.toMatch(/arrivalTag|useRef\(link|useRef\(arrival/);
    expect(text).not.toContain("new LinkArrival(");
    // The place John comes back to: taken of the page once, as the screen is first drawn; core says what becomes of it (returnStep), and the row is selected as the mark of
    // his place (StreamSelection.returnedTo) before it is brought into view, with no ring. A press on the list lets the mark go.
    expect(text).toContain("owed.current ??= { tag: place.take() };");
    expect(text.match(/place\.take\(\)/g)).toHaveLength(1);
    expect(text).toContain("const step = returnStep(view, tag, openGroups.value);");
    expect(text).toMatch(/owed\.current\.tag = null;\n\s+if \(step\.type === "arrive" && selection\.returnedTo\(step\.itemId, stable, openGroups\.value\)\) rowOf\(step\.itemId\)\?\.scrollIntoView\(\{ block: "center" \}\);/);
    expect(text).toMatch(/const pressed = \(event: PointerEvent\): void => \{\n\s+selection\.pressed\(\);/);
    expect(text).not.toContain("new ReturnPlace(");
  });

  // What the screen does with a row's action, a key and Select (S5.5, S5.6,
  // S9.5, C3.3; section 8): every write goes through the session's flow, an
  // answer and a read on the version of the row as it was drawn. Which
  // version that is, and whether a press is taken, is core's to say
  // (stream/rowWrites.ts, held by rowWrites.test.ts with a flow of its own);
  // what is read from the screen's text here is the wiring.
  it("theScreenAnswersOnTheVersionDrawnAndWritesThroughTheFlow", () => {
    // The rows' writes go through the session's flow, a swipe's answer and a form's one write (J251, J255) through the session, and are timed by the page's clock.
    expect(text).toMatch(/const writes = useMemo\(\(\) => new RowWrites\(\{\n\s+answer: \(shown, key, path\) => session\.flow\.answer\(shown, key, null, path\),\n\s+choose: \(item, question, key\) => session\.forms\.choose\(item, question, key\),\n\s+submit: \(shown, path\) => session\.submitForm\(shown, path\),\n\s+swipeAnswer: \(shown, key, full\) => session\.swipeAnswer\(shown, key, full\),\n\s+write: \(op, shown\) => session\.flow\.write\(op, shown\),\n\s+\}, now\), \[session, now\]\);/);
    // The list is drawn again at each change of what he has answered of a form, whose row reads the page's draft (J251).
    expect(text).toContain("void signalOf(session.forms.draft).value;");
    // They are told of each drawing in the drawing itself, with the one value core gives, whose rows carry the items they were drawn from.
    // Between the two stands the one line that keeps the list's extent where rows of what was leave at its end by themselves (702661c7).
    expect(text).toMatch(/const screen = streamScreen\(\{[^;]+\}\);\n(\s*\/\/[^\n]*\n)+\s*const remaining = screen\.sections\.reduce\([^\n]+\);\n\s*empty\.current = remaining === 0;\n\s*if \(!keeping\.current && beforeRowsOfWhatWasLeave\([^\n]+\) keeping\.current = true;\n(\s*\/\/[^\n]*\n)+\s*writes\.still\.marked\(new Set\(\[\.\.\.local\.sending, \.\.\.local\.queued\]\)\);\n\s*writes\.drew\(screen, \(id\) => stable\.nthOf\(id\)\);/);
    // The screen derives no item of its own and makes no version: it keeps none (the screens' review, U4, U5 and U16), and asks the
    // session's store for the snapshot of an item that left, the tag a row opens at, and a row's kind and age alone.
    expect(text).not.toMatch(/ItemCopies|mergeDisplay|rowVersion|Shown<|asDrawn|copies\.show/);
    expect(text.match(/session\.stored\(/g)).toHaveLength(4);
    expect(text).toContain("stored: (id) => session.stored(id),");
    expect(text).toContain("const tag = session.stored(itemId)?.tag;");
    expect(text).toContain("const stored = session.stored(row.itemId);");
    expect(readText("src/core/stream/rowWrites.ts")).toMatch(/export function rowVersion\(item: Item\): Shown<Item> \{\n\s+return new ItemCopies\(\)\.show\(item\);\n\}/);
    // An action that starts a write is the rows' to judge and make, with how the press came; Chat's opening of a chat is held to the same rule.
    expect(text).toMatch(/shut\(\);\n\s+if \(writes\.act\(itemId, action, press\)\) return;/);
    expect(text).toContain('case "chat": return writes.run(itemId, press, () => chat(itemId));');
    // A form's option (J239) is no answer, and the rows' dispatch leaves it: where the rows take its press they keep the choice, in the session's
    // answers of its forms, and only then is the form opened, as Open opens it. A key's choice is kept by the rows already, and opens the form.
    expect(text).toMatch(/case "answer":\n\s+if \(action\.question !== undefined && writes\.choose\(itemId, action\.question, action\.key, press\)\) open\(itemId\);\n\s+return;/);
    expect(text).toMatch(/case "choose":\n\s+open\(effect\.id\);\n\s+return true;/);
    expect(text.match(/forms\.choose\(/g)).toHaveLength(1);
    // What an item's row is handed of its controls is plain code (Row.tsx's rowControls, held by aRowsControlsAreDrawnWaitingWhileCoresRowsSayItsWritesWait above): its
    // writes wait where core's rows say so. The screen hands that function the rows, the menu that stands and the notices picked, and its three hands; what the
    // row offers is the list's own, drawn with the row; and the screen is drawn again when a write begins or ends and when a wait has had its time.
    expect(text).toContain("const controls = rowControls(row, { writes, menuId, picked }, { onAct: act, onMenu: toggleMenu, onPick: pick });");
    expect(text).not.toMatch(/busy:|rowActions\(/);
    expect(text).toContain("void signalOf(writes.busy).value;");
    expect(text).toContain("const left = settleIn(drawnWaiting, waits.length === 0 ? null : Math.min(...waits));");
    // The list's stillness is told where a pointer is seen over the list, moving or coming down, and over which row.
    expect(text).toContain('event.target instanceof Element ? event.target.closest("li[data-item]")?.getAttribute("data-item") ?? null : null;');
    // And the screen notes at what height a pointer rests on the list (`aimed`), for the rows of what was that may leave by themselves.
    expect(text).toContain("const seen = (event: PointerEvent): void => {\n    aimed(event);\n    writes.still.pointer(rowUnder(event), event.clientX, event.clientY);\n  };");
    // A mouse that comes down is seen where it is; a finger or a pen that comes down on a row has moved onto it (J82; stillness.ts's touched, held by stillness.test.ts),
    // so that a tap on an option button is held by the row's wait alone. It is told when, too: on a row that another hand has just moved the tap is
    // held for the rest time, as a resting mouse's click is (the lead's ruling of 2026-12-04; J139 keeps 300 ms for the row his own answer brought up).
    expect(text).toMatch(/stream\.touched\(now\(\)\);\n(?:\s+\/\/.*\n)+\s+if \(event\.pointerType === "mouse"\) seen\(event\);\n\s+else \{\n\s+aimed\(event\);\n\s+writes\.still\.touched\(rowUnder\(event\), event\.clientX, event\.clientY, now\(\)\);\n\s+\}/);
    // Chat opens the chat hera names and pushes its item. hera is asked by the one opener of a chat asked from a list (W7's Task 25; openChatFromList, held by
    // openChat.test.ts), as the stream's, on the item as its row was drawn: it says a refusal's line and that of a path that cannot be had on the stream's passing
    // line, and the screen asks hera for no chat and no tag itself.
    expect(text).toContain('const opened = await openChatFromList(session, { item, sessionId: null });');
    expect(text.match(/openChatFromList\(/g)).toHaveLength(1);
    expect(text).not.toMatch(/flow\.openChat\(|fleet\.openChat\(|startChat\(|tagOf\(/);
    // The chat's screen is pushed only where the page still stands where the press was made (stillWhere, held by screen.test.ts): the screen notes where it stands at each drawing, and that it has gone.
    expect(text).toContain("const item = writes.item(itemId), began = shownTag;");
    expect(text).toContain('if (opened.chatId !== null && stillWhere(began, standing.current)) push({ name: "item", tag: opened.tag }, { v: 1, item_id: opened.chatId });');
    expect(text).toMatch(/standing\.current = \{ tag: shownTag \};\n\s+useEffect\(\(\) => \(\) => \{\n\s+standing\.current = null;\n\s+\}, \[\]\);/);
    // Open pane pushes the item's screen with the session's id and the word of its view; Copy id copies the id, and says what became of the copy on the
    // page's passing notice, by core's rule (copyId of app/copyId.ts; J62).
    expect(text).toContain('push({ name: "item", tag: item.tag }, { v: 1, item_id: itemId, session_id: sessionId, view: "pane" });');
    expect(text).toContain('case "copyId": return void copyId(itemId, copyText, session.line);');
    expect(text).not.toContain("copyText(");
    // The row's actions are core's, under the session's full-swipe rule, which the screen reads.
    expect(text).toContain("const fullSwipe = signalOf(session.fullSwipe).value;");
  });

  // Select (C3.3; W7's Task 16 and its plan's decision 11). The notices picked go to hera in one write, and what becomes of the picks is said once that write
  // has its answer (pickedBatch and picksAfter of ui/keys.ts, which the screen's readPicked calls): Select ends only once hera holds the write. A batch hera
  // refuses, or one that never reached it, leaves every pick as it was and Select open, under the line the flow shows for the refusal.
  it("aRefusedBatchKeepsItsPicks", () => {
    const first = item("notice-stall", { id: "page:" + "a".repeat(32) }), second = item("notice-stall", { id: "page:" + "b".repeat(32) }), poll = item("c17-poll");
    const rows = [first, poll, second];
    const picked = new Set([second.id, first.id]);
    // The batch is the picked notices in the list's order.
    const sent = pickedBatch(picked, rows);
    expect(sent).toEqual([first.id, second.id]);
    // Refused: the picks are the very ones that stood, so that Mark read can be pressed again or Select ended by hand.
    expect(picksAfter(picked, rows, sent ?? [], false)).toBe(picked);
    expect([...picked]).toEqual([second.id, first.id]);
    // Held: nothing is left picked, and Select ends.
    expect(picksAfter(picked, rows, sent ?? [], true)).toBeNull();
    // Held, with the notices already gone from the stream: the same.
    expect(picksAfter(picked, [poll], sent ?? [], true)).toBeNull();
    // A notice picked while the write was out was not sent with it: it stays picked, and Select with it.
    const third = item("notice-stall", { id: "page:" + "c".repeat(32) });
    expect(picksAfter(new Set([...picked, third.id]), [...rows, third], sent ?? [], true)).toEqual(new Set([third.id]));
    // Select that John ended while the write was out stays ended, held or refused.
    expect([picksAfter(null, rows, sent ?? [], true), picksAfter(null, rows, sent ?? [], false)]).toEqual([null, null]);
    // No batch is made of no pick, of a pick whose row is no longer drawn, or of a row that is no notice: nothing is sent, and the button says so.
    expect([pickedBatch(new Set(), rows), pickedBatch(new Set(["page:" + "d".repeat(32)]), rows), pickedBatch(new Set([poll.id]), rows)]).toEqual([null, null, null]);
  });

  // hera takes at most 200 ids in a batch. Of more picks than that the first 200 in the list's order are sent, and once hera holds them the rest stay picked
  // with Select open, so that a second press sends them: no pick is dropped, and no word is needed for it.
  it("picksPastTwoHundredStayPicked", () => {
    const rows = Array.from({ length: 203 }, (_, at) => item("notice-stall", { id: "page:" + String(at).padStart(32, "0") }));
    const ids = rows.map((row) => row.id);
    // Picked in the reverse of the list's order: the batch is the list's first 200 all the same.
    const picked = new Set([...ids].reverse());
    const sent = pickedBatch(picked, rows);
    expect([sent?.length, sent]).toEqual([200, ids.slice(0, 200)]);
    const rest = picksAfter(picked, rows, sent ?? [], true);
    expect(rest).toEqual(new Set(ids.slice(200)));
    // Refused, all 203 stay picked.
    expect(picksAfter(picked, rows, sent ?? [], false)).toBe(picked);
    // The second press sends the three that were left, and Select ends once hera holds them. The 200 are in the stream no more by then, or still are: the same.
    for (const left of [rows.slice(200), rows]) {
      const again = pickedBatch(rest ?? new Set(), left);
      expect(again).toEqual(ids.slice(200));
      expect(picksAfter(rest, left, again ?? [], true)).toBeNull();
    }
    // Exactly 200 picks are one batch, with nothing left.
    const even = new Set(ids.slice(0, 200));
    expect([pickedBatch(even, rows)?.length, picksAfter(even, rows, pickedBatch(even, rows) ?? [], true)]).toEqual([200, null]);
  });

  it("theScreenFiltersReviewsAndMarksPickedNoticesReadTogether", () => {
    // The filter's choices are the stream's own whatever the filter hides, and each choice is the model's filter at once.
    // The form's parts are made of them by core, with what the filter is set to, and a part with nothing to choose is none (core/stream/tools.ts).
    // An item's kind is read off the copy the session holds with its text, as the model's filter reads it (CC-210).
    expect(text).toContain("const parts = filterParts(filterChoices(stream.unfiltered, stream.whole), view.filter);");
    expect(text).toContain("parts={parts} filter={view.filter} onChange={filterTo}");
    // The tools are drawn by core's rule and no other: Filter and Select each only while it can be used, in a room that is drawn always and hears
    // where a pointer rests; and Filter's place is kept unseen before a Select that stands without it.
    expect(text).toContain("const tools = toolsShown.take(toolsWanted({ rows: drawsARow(screen.sections), notice: drawsANotice(screen.sections), filterSet: view.filter !== null,\n"
      + "    formOpen: filtering, formHasPart: formHasPart(parts), picking: picked !== null }), toolsPointer.value);");
    expect(text).toContain('<div class="stream-tools" data-testid="stream-tools" ref={toolsRoom} onPointerEnter={overTools} onPointerMove={overTools} onPointerLeave={offTools}>');
    // Where the pointer rests by the tools is core's record (ToolsRest, held in test/core/stream/tools.test.ts), told of each word an engine gives
    // of it: the room's own of a pointer in it and of one that left, with where the engine says it is, whether it went to something of the page
    // (a finger's leaving never did), and the box the room shows of itself; and, heard at the window for as long as the screen stands, a move
    // elsewhere than in the room and a going to nothing of the page (audit-60c, finding 5: until then any leave of the room was his, a sheet's
    // among them, and a Select held off under a mouse at rest stood under it once the key map was shut). Nothing else says where it rests.
    expect(text).toContain("    restsBy(toolsRest.seen(event.target instanceof Element && event.target.closest('[data-testid=\"filter-open\"]') !== null ? \"filter\" : \"room\"));\n");
    expect(text).toContain("  const offTools = (event: PointerEvent): void => {\n    const room = toolsRoom.current;\n"
      + "    restsBy(toolsRest.left({ x: event.clientX, y: event.clientY, onThePage: event.pointerType !== \"touch\" && event.relatedTarget !== null }, room === null ? null : shownOf(room)));\n  };\n");
    expect(text).toContain("    const movedElsewhere = (event: PointerEvent): void => {\n      const room = toolsRoom.current;\n"
      + "      if (!toolsRest.covered || event.pointerType === \"touch\" || room === null || (event.target instanceof Node && room.contains(event.target))) return;\n"
      + "      restsBy(toolsRest.moved({ x: event.clientX, y: event.clientY }, shownOf(room)));\n    };\n"
      + "    const goneOff = (event: PointerEvent): void => {\n      if (event.pointerType !== \"touch\" && event.relatedTarget === null) restsBy(toolsRest.wentOff());\n    };\n"
      + "    window.addEventListener(\"pointermove\", movedElsewhere, true);\n    window.addEventListener(\"pointerout\", goneOff, true);\n"
      + "    return () => {\n      window.removeEventListener(\"pointermove\", movedElsewhere, true);\n      window.removeEventListener(\"pointerout\", goneOff, true);\n    };\n  }, [toolsRest]);\n");
    expect(text).toContain("  const restsBy = (on: ToolsPointer): void => {\n    if (toolsPointer.value !== on) toolsPointer.value = on;\n  };\n");
    expect(text.match(/toolsPointer\.value = /g)).toHaveLength(1);
    expect(text.match(/toolsRest\.(seen|left|moved|wentOff)\(/g)).toHaveLength(4);
    expect(text).toContain('{tools.filter && <Button variants={["quiet"]} icon="filter" testid="filter-open" expanded={filtering} onClick={toggleFilter}>{L.filter}</Button>}');
    expect(text).toContain('{tools.select && <Button variants={["quiet"]} testid="stream-select" onClick={toggleSelect}>{picked === null ? L.select : L.done}</Button>}');
    expect(text).toMatch(/\{tools\.room && \(\n\s+<span class="btn btn--quiet stream-tool-room" aria-hidden="true" data-testid="filter-room">/);
    expect(text).toContain('if (event.pointerType === "touch") return;');
    const css = readText("src/styles/stream.css");
    expect(css).toMatch(/\.stream-tools \{[^}]*min-height: calc\(var\(--control-min\) \+ var\(--s-3\) \+ var\(--s-3\)\);[^}]*padding: var\(--s-3\) var\(--s-5\);\n\}/);
    expect(css).toContain(".stream-tool-room {\n  visibility: hidden;\n  pointer-events: none;\n}");
    expect(text).toContain("<FilterBar line={screen.filterBar} onClear={() => filterTo(null)} />");
    // And the list's stillness is told of his filter first, set or cleared, and of a group's line he presses, before the list is drawn by it: the
    // rows his own press brings up keep the settle time for his tap (J139; stillness.ts's `pressed`, held by stillness.test.ts). Nothing else
    // sets the filter or toggles a group on this screen.
    expect(text).toContain("const filterTo = (filter: StreamFilter | null): void => {\n    writes.still.pressed(now());\n    stream.setFilter(filter);\n  };");
    expect(text).toContain("const toggle = (key: string): void => {\n    writes.still.pressed(now());\n    const next = new Set(openGroups.value);");
    expect(text.match(/stream\.setFilter\(/g)).toHaveLength(1);
    expect(text.match(/writes\.still\.pressed\(/g)).toHaveLength(2);
    // The review's own close by hera's word is said to the list's stillness first: the rows it uncovers hold for the rest time (stillness.ts, `cameUnasked`).
    expect(text).toContain("{reviewing && <ReviewSheet flow={session.flow} lines={local.reviewLines} onClose={shut} onLateClose={() => writes.still.cameUnasked(now())} />}");
    expect(text).toContain("<ReviewRow key={row.key} row={row} onReview={review} />");
    // Select: the notices picked, in the stream's order, at most a batch's most, under one write. Which ids make the batch, and what becomes of the picks once the
    // write has its answer, is plain code (pickedBatch and picksAfter of ui/keys.ts, held by aRefusedBatchKeepsItsPicks and picksPastTwoHundredStayPicked above), over
    // the batch's rule, which is core's (history/noticeActions.ts, held by test/core/history/days.test.ts): the screen reads neither the limit nor the test, asks the
    // one function for the button and for the write, waits for the write, and only then says what stays picked. The button waits, drawn so, while the write is out.
    expect(text).not.toMatch(/MOST_IN_A_BATCH|canBatch|BATCH_MOST|pickedNotices/);
    expect(text).not.toMatch(/\b200\b/);
    expect(readText("src/ui/keys.ts")).toContain('import { MOST_IN_A_BATCH, canBatch } from "../core/history/noticeActions";');
    expect(readText("src/ui/keys.ts")).not.toMatch(/\b200\b/);
    expect(text).toContain("disabled={pickedBatch(picked, stream.rows) === null} busy={reading.value} onClick={() => void readPicked()}>");
    expect(text).toMatch(/const ids = picked === null \? null : pickedBatch\(picked, stream\.rows\);\n\s+if \(ids === null \|\| reading\.value\) return;\n\s+reading\.value = true;\n\s+try \{\n\s+const result = await session\.flow\.write\(\{ type: "readBatch", ids \}, null\);\n\s+picking\.value = picksAfter\(picking\.value, stream\.rows, ids, result\.type === "held"\);\n\s+\} finally \{\n\s+reading\.value = false;\n\s+\}/);
    expect(text.match(/flow\.write\(/g)).toHaveLength(2);                        // a row's own writes, through core's rows, and the batch
    // Escape closes what is in front first, by core's record of what stands over the list at the press and the one order (escapeOrder, held by keys.test.ts).
    expect(text).toMatch(/const kind = over\.kind\(layout\);\n\s+switch \(escapeOrder\(\{ sheet: kind === "sheet", menu: kind === "menu", panel: kind === "panel", select: picking\.value !== null \}\)\) \{/);
    // A touch of the list, by a pointer or by a key, is one for the filter's idle clock.
    expect(text.match(/stream\.touched\(now\(\)\);/g)).toHaveLength(2);
    // The test ids of the screen's own controls.
    for (const id of ["filter-open", "stream-select", "select-read"]) expect(text, id).toContain('testid="' + id + '"');
    const sheet = readText("src/ui/stream/FilterSheet.tsx"), reviewed = readText("src/ui/stream/ReviewSheet.tsx");
    // Under 700 the filter is the look's sheet, a modal dialog; from 700 the look's panel. Neither makes a dialog of its own.
    expect(sheet).toContain('if (layout === "one") return <FilterDialog');
    expect(sheet).toContain('<div class="menu" role="dialog" aria-label={L.filter}>');
    expect(sheet).toContain('<SheetShell kind="filter" title={L.filter} onClose={props.onDone} dialogRef={dialog}>');
    // A sheet's dialog is opened, heard and closed by the one hook (ui/look/useModal.ts; the screens' review, N6): the filter's sheet, the review's and the item's
    // own sheet each hand it the dialog and their close, and none of the three opens a dialog or listens on one itself.
    const modal = readText("src/ui/look/useModal.ts"), itemSheet = readText("src/ui/item/Sheet.tsx");
    expect(modal).toContain("export function useModal(ref: RefObject<HTMLDialogElement>, onClose: () => void): void {");
    for (const once of [/if \(!el\.open\) el\.showModal\(\);/g, /el\.addEventListener\("cancel", cancelled\);/g, /el\.addEventListener\("click", clicked\);/g, /if \(el\.open\) el\.close\(\);/g,
      /el\.removeEventListener\("cancel", cancelled\);/g, /el\.removeEventListener\("click", clicked\);/g]) expect(modal.match(once), String(once)).toHaveLength(1);
    expect(sheet).toContain("useModal(dialog, props.onDone);");
    expect(reviewed).toContain("useModal(dialog, onClose);");
    expect(itemSheet).toContain("useModal(dialog, props.onClose);");
    for (const [name, file] of [["FilterSheet.tsx", sheet], ["ReviewSheet.tsx", reviewed], ["Sheet.tsx", itemSheet]] as const) {
      expect(file.match(/useModal\(/g), name).toHaveLength(1);
      expect(file, name).not.toMatch(/showModal|addEventListener|removeEventListener|\.close\(\)|getBoundingClientRect/);
    }
    expect(sheet + reviewed).not.toMatch(/<dialog|style=|\.style\./);
    // The review is core's (stream/review.ts, held by review.test.ts): the sheet makes one over the flow and the browser's timers, opens it,
    // tells it when it goes, draws its state, and hands it each Send and Discard. Its close is the latest drawing's.
    expect(reviewed).toMatch(/const review = useMemo\(\(\) => new Review\(\{\n\s+flow, setTimeout: \(fn, ms\) => window\.setTimeout\(fn, ms\), clearTimeout: \(id\) => \{\n\s+if \(typeof id === "number"\) window\.clearTimeout\(id\);\n\s+\}, onEmpty: \(byHera\) => \{\n\s+if \(byHera\) late\.current\?\.\(\);\n\s+close\.current\(\);\n\s+\},\n\s+\}\), \[flow\]\);/);
    expect(reviewed).toMatch(/useEffect\(\(\) => \{\n\s+void review\.open\(\);\n\s+return \(\) => review\.gone\(\);\n\s+\}, \[review\]\);/);
    expect(reviewed).toContain("<ReviewList entries={state.entries} lines={lines} waiting={state.waiting} line={state.line} onSend={(id) => void review.send(id)} onDiscard={(id) => void review.discard(id)} onDone={onClose} />");
    expect(reviewed).not.toMatch(/flow\.(review|sendReviewed|discardReviewed)\(/);
    expect(reviewed).toContain('<SheetShell kind="review" title={L.notSent} onClose={onClose} dialogRef={dialog}>');
  });

  // The keys (section 8; the look-and-feel addendum, 12.1 row 12): the app's
  // root holds the one listener that acts on a key, asks the key map with
  // the four guards' inputs, and keeps a key from the browser only when the
  // screen in front took it; the stream's screen takes a key through its
  // selection.
  it("theRootHoldsTheOneKeyListenerAndTheStreamTakesItsKeys", () => {
    const shell = readText("src/ui/App.tsx");
    expect(shell.match(/addEventListener\("keydown"/g)).toHaveLength(1);
    expect(shell).toContain('document.addEventListener("keydown", down);');
    expect(shell).toContain('return () => document.removeEventListener("keydown", down);');
    // What an event comes to, whole, is plain code (keyEvent of ui/keys.ts, held by keys.test.ts): the listener hands it the event and the focus, and keeps from the browser
    // what it says. Which screen is in front is plain code too (frontOf): the root reads the route and the two screens' takers for it, and judges no key itself.
    // The inspector's switch goes with them (the fleet plan's ruling E31): its key is the page's, which the same function takes before any screen is handed it (inspectorKey).
    // And what the page itself takes of the keys goes with them (W5's ruling F8): the one reader, what stands over the app, and the page's own hands (test/ui/keySheets.test.ts).
    expect(shell).toContain("if (keyEvent(event, document.activeElement, inFrontNow(), inspectorSwitch, pageNow(null))) event.preventDefault();");
    // The Fleet's list and the side screen on top are handed to the same function beside the two, with the screen the entry names and the layout (the fleet plan's ruling E12);
    // and the History's list after them, with the one taker of Health and of Settings (W5's ruling F8).
    expect(shell).toContain("const inFrontNow = (): KeyFronted | null => frontOf(route.value.name, streamKeys.current, itemKeys.current,\n"
      + "    { fleet: fleetKeys.current, top: sideKeys.current, screen: sideScreenOf(entry.value), layout: layout.value },\n"
      + "    { history: historyKeys.current, health: plainKeys.current, settings: plainKeys.current, review: reviewKeys.current });");
    expect(shell).not.toMatch(/pressesControl|keyAction|keyStep\(|fieldHasFocus|sheetOpen/);
    // The key taken or stopped, the navigation's own click, the freshness line's; and, since 2026-12-04, the letter of his typing that no field takes
    // (core/app/typing.ts, held by test/core/app/typing.test.ts), which is kept from the browser before anything reads it.
    expect(shell.match(/preventDefault\(\)/g)).toHaveLength(4);
    expect(shell).toContain("layout={layout.value} keys={streamKeys}");
    // No other file under src/ui listens for a key going down.
    expect(text).not.toContain("keydown");
    // The stream's screen puts itself where the listener looks, and takes itself away when it goes.
    expect(text).toContain("keys.current = taker;");
    expect(text).toContain("if (keys.current === taker) keys.current = null;");
    // A key is judged by the selection on the rows as they were last drawn, which core's rows hand it, and a write it comes to is made
    // there (rowWrites.test.ts). The screen reads off the page, at the press, where the focus is and whether the selected row is in the
    // scroller's box (selection.ts holds the rule), and does what else the key comes to.
    expect(text).toContain("const effect = writes.key(action, selection, { model: stable, openGroups: openGroups.value, local: session.local.get(), focused: focusedRow, inView });");
    expect(text).not.toContain("selection.effect(");
    expect(text).toMatch(/if \(active === null \|\| list\.current\?\.contains\(active\) !== true\) return null;\n\s+return active\.closest\("li\[data-item\]"\)\?\.getAttribute\("data-item"\) \?\? null;/);
    // The scroller's box is taken less the room it keeps at its foot, over which the undo strip is laid under 700: a row there may stand under the strip.
    expect(text).toContain('const row = rowOf(itemId)?.getBoundingClientRect(), scroller = list.current?.closest(".scroll") ?? null;');
    expect(text).toContain("return row !== undefined && scroller !== null && rowInView(row, clearOfItsFoot(scroller.getBoundingClientRect(), parseFloat(getComputedStyle(scroller).paddingBottom)));");
    // A selected row takes the focus and is brought into view, though it had the focus already.
    expect(text).toMatch(/row\?\.querySelector\("button"\)\?\.focus\(\);\n\s+row\?\.scrollIntoView\(\{ block: "nearest" \}\);/);
    // The control that opened what stood over the list takes the focus back only where core's rule gives it (stream/over.ts's focusGoesBack, held by over.test.ts),
    // on where the focus stands as the screen comes to it, read off the page there: nowhere while no element has it, or the page's body.
    expect(text).toContain("if (focusGoesBack(focusAtShut(document.activeElement, document.body))) opener.current?.focus({ preventScroll: !openerComesIntoView(lastHand()) });\n      opener.current = null;");
    expect(text).not.toMatch(/"nowhere"|"elsewhere"/);
    expect(text).not.toMatch(/^\s+opener\.current\?\.focus\(\);$/m);
    // A row that takes the focus takes the selection.
    expect(text).toContain("if (id !== null) selection.focused(id, stable, openGroups.value);");
    expect(text).toContain("onPointerDown={pressed} onPointerMove={seen} onPointerLeave={unaimedByLeaving} onContextMenu={menuAsked} onFocusIn={focusTaken}>");
    expect(text).toContain("selection.follow(stable, openGroups.value, (id) => stable.nthOf(id));");
    // What stands over the list, the filter, the review and a row's menu, is core's record (stream/over.ts, held by over.test.ts), made over the rows as they were last drawn:
    // the screen opens and shuts them there, asks it what stands in each drawing once the rows are told of that drawing, and keeps no such state of its own. A row's menu is
    // opened with the version of its row, on which alone it stands. The taker the listener finds is made of that record (takerOf, held by keys.test.ts and by
    // underWhatStandsOverTheListNoKeyAnswersARowAndEscapeShutsIt above): the screen spells no sheetOpen.
    expect(text).toContain("const over = useMemo(() => new StreamOver((id) => writes.still.movesOf(id)), [writes]);");
    expect(text).toContain("void signalOf(over.changes).value;\n  const stood = over.drawn(hidden, layout);\n  const menuId = stood.menu, filtering = stood.filter, reviewing = stood.review;");
    expect(text.indexOf("writes.drew(screen, ")).toBeLessThan(text.indexOf("const stood = over.drawn(hidden, layout);"));
    // A menu the context menu opened has no control that was pressed: the row's More is its opener, where the focus goes back to (the polish wave's audit 2, row 9).
    expect(text).toContain("if (over.toggleMenu(itemId, stable.nthOf(itemId))) opener.current = by instanceof HTMLElement ? by : rowOf(itemId)?.querySelector<HTMLElement>('[data-testid=\"row-more\"]') ?? null;");
    expect(text).toContain("if (over.toggleFilter()) opener.current = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;");
    expect(text).toContain("const taker = takerOf(over, { armed: () => false, act: (action) => taking.current.onKey(action) });");
    expect(text).not.toMatch(/sheetOpen|menuStands|filterOpen|reviewOpen|menuOf/);
    expect(text).toContain("void session.flow.undo();");
    // One row reads as selected: the row the detail shows while it shows one, and otherwise the keys' row (selection.ts's selectedRow).
    expect(text).toContain("const marked = selectedRow(shownId, selectedId);");
    expect(text.match(/selected=\{row\.itemId === marked\}/g)).toHaveLength(1);
    expect(text).not.toMatch(/selected=\{false\}/);
    expect(text).not.toMatch(/selected=\{[^}]*(shownId|selectedId)/);
  });

  it("theScreenDrawsTheOneValueWithItsTestIds", () => {
    expect(text).toContain("const screen = streamScreen({");
    expect(text).toContain('<div class="stream" data-testid="stream" data-gathering={screen.gathering ? "true" : undefined} ref={list} onPointerDown={pressed} onPointerMove={seen} onPointerLeave={unaimedByLeaving} onContextMenu={menuAsked} onFocusIn={focusTaken}>');
    // J82: a section's heading says which section it is, and is found by it; the screen draws the sections of the one value in its order.
    // The sections are one list, each section's head a row of it, keyed, over its rows: a row that a fresh open sorts into another
    // section is moved, since it stays a child of the same list, where under a list of its section's own it was made anew.
    expect(text).toContain('<li class="run-head label" key={"head:" + section} data-section={section} data-testid={"section-" + section}>');
    expect(text).toContain('<ul class="stream-rows stream-list">\n        {screen.sections.flatMap(({ section, header, rows }) => {');
    expect(text).toContain("            ...rows.map((row) => draw(row)),\n          ];");
    expect(text).not.toMatch(/<section|stream-run/);
    expect(text.match(/class="stream-rows/g), "the one list of the stream's rows").toHaveLength(1);
    expect(text).not.toMatch(/"run-" \+|data-run=/);
    expect(text).toContain("if (rows.length === 0) return [];");
    expect(readText("src/styles/stream.css")).toContain(".stream-list > .run-head > h2 {\n  font: inherit;\n}");
    expect(text).toContain("{screen.clear !== null && <EndLine line={screen.clear} />}");
    expect(text).toContain("row.scrollIntoView({ block: \"center\" });");
    expect(text).toContain("}, ARRIVED_FOR_MS);");
    expect(text).not.toMatch(/style=|\.style\./);
  });
});
