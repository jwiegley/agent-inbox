// The stream's parts as they are drawn (S5.1, S5.2, S5.7; the look-and-feel
// addendum, 4.3, 4.15 and 6): a row with its test ids and its states, an
// unreachable host's group, the outbox's review row, the arrivals' pill and
// the line of an empty stream. Each is a function of its props that calls no
// hook, read through `expand`; the rows they are given are core's own, made
// by streamScreen over the wire samples. The screen that holds them keeps
// listeners, timers and an observer, so what it does is read from its text
// here and proved in a browser by the end-to-end tests.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7" and the pill's arrow "\u2191".
import { h } from "preact";
import { describe, expect, it } from "vitest";
import { DrawnStream } from "../../src/core/stream/drawn";
import { NO_MARKS } from "../../src/core/stream/local";
import type { LocalState } from "../../src/core/stream/local";
import { StreamModel } from "../../src/core/stream/model";
import { streamScreen } from "../../src/core/stream/screen";
import type { ScreenRow } from "../../src/core/stream/screen";
import { decodeHealth } from "../../src/core/wire/health";
import { decodeItem } from "../../src/core/wire/item";
import type { Item } from "../../src/core/wire/item";
import { parseJson } from "../../src/core/wire/json";
import { formatWireTime } from "../../src/core/wire/time";
import { EndLine } from "../../src/ui/stream/EndLine";
import { Group } from "../../src/ui/stream/Group";
import { Pill } from "../../src/ui/stream/Pill";
import { ReviewRow } from "../../src/ui/stream/ReviewRow";
import { Row } from "../../src/ui/stream/Row";
import { T0 } from "../support/keys";
import { fixture, readText } from "../support/node";
import { all, byTestId, expand, textOf } from "../support/vnode";
import type { El } from "../support/vnode";

const LA = "America/Los_Angeles";
const POLL = "qna:2b3b5c56de32", PERMISSION = "qna:9f3c0d1e2a4b";

// A decoded sample, with the keys of `overrides` in place of its own.
function item(name: string, overrides: Partial<Item> = {}): Item {
  return { ...decodeItem(parseJson(fixture(name))), ...overrides };
}

const counts = { unread: 11, blocking: 7, rest: 4, badge: 6, check: 0, unreachable: { clio: 2 } };
const down = decodeHealth(parseJson('{"hosts":[{"host":"clio","reachable":false,"since":"2026-11-07T21:02:00.000Z","open_items":2,"blocking_items":1}]}'));

// The rows of the screen over `items`, both runs' in order, with the device's marks `local` and the groups `open`.
function rowsOf(items: Item[], local: LocalState = NO_MARKS, open: string[] = []): ScreenRow[] {
  const model = new StreamModel(() => T0), drawn = new DrawnStream();
  model.update(items, counts, down, local);
  drawn.update(model, false, () => null);
  const screen = streamScreen({ view: model.view.get(), drawn, local, rowCopies: new Map(), openGroups: new Set(open), synced: true, lastSyncedMs: T0, nowMs: T0, timeZone: LA });
  return screen.runs.flatMap((run) => run.rows);
}

// The one row of `items` that is the item `id`'s.
function itemRow(items: Item[], id: string, local: LocalState = NO_MARKS): Extract<ScreenRow, { type: "item" }> {
  const found = rowsOf(items, local).find((row) => row.type === "item" && row.itemId === id);
  if (found === undefined || found.type !== "item") throw new Error("no row of " + id);
  return found;
}

// What a row is given beside its row, where a test does not turn on it.
const PLAIN = { run: "blocking", kind: "poll", since: "2026-11-07T22:08:10.000Z", selected: false, arrived: false, fading: false, timeZone: LA, onOpen: (): void => undefined } as const;

// The test ids inside `el`, in document order.
function testIds(el: El): unknown[] {
  return all(el.children, (inner) => inner.props["data-testid"] !== undefined).map((inner) => inner.props["data-testid"]);
}

describe("a row of the stream (S5.2)", () => {
  it("aRowIsALiWhoseControlNamesItWholeAndItsStateAfter", () => {
    const row = itemRow([item("c17-poll")], POLL);
    const opened: string[] = [];
    const [li] = expand(Row({ ...PLAIN, row, onOpen: (id) => opened.push(id) })) as [El];
    expect([li.tag, li.props]).toEqual(["li", { "class": "row", "data-testid": "row", "data-item": POLL, "data-kind": "poll", "data-run": "blocking", "data-unopened": "true" }]);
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
    const marked = itemRow([item("c17-poll", { deadline: "2026-11-08T01:00:00.000Z", time_sensitive: { value: true, how: "declared" }, state: "uncertain" })], POLL,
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
    const [li] = expand(Row({ ...PLAIN, row: dimmed, run: "rest", selected: true, arrived: true })) as [El];
    expect([li.props["data-dimmed"], li.props["data-run"], li.props["data-selected"], li.props["data-arrived"], li.props["data-departing"]]).toEqual(["true", "rest", "true", "true", undefined]);
    expect(textOf(byTestId([li], "row-dim"))).toBe("Changed in the pane: re-reading");
    // The selected row's control says that it is the current one, and the state's words name the dimming first.
    expect(byTestId([li], "row-open").props["aria-current"]).toBe("true");
    expect(textOf(li.children[1] as El)).toBe("Changed in the pane: re-reading, unopened");
  });

  // A row kept after its item left reads hera's reason where its line was, and carries the leaving's attribute only once it fades.
  it("aKeptRowReadsItsReasonAndFadesOnlyAtItsEnd", () => {
    const poll = item("c17-poll");
    const model = new StreamModel(() => T0), drawn = new DrawnStream();
    model.update([poll], counts, null, NO_MARKS);
    drawn.update(model, false, () => null);
    model.update([], counts, null, NO_MARKS);
    drawn.update(model, true, () => ({ ...poll, stream: null, reason: { code: "answered_in_pane", text: "Answered in the pane: 2", at: formatWireTime(T0) } }));
    const kept = streamScreen({ view: model.view.get(), drawn, local: NO_MARKS, rowCopies: new Map(), openGroups: new Set<string>(), synced: true, lastSyncedMs: T0, nowMs: T0, timeZone: LA })
      .runs[0]!.rows[0]!;
    if (kept.type !== "departing") throw new Error("the row is not kept");
    const [reading] = expand(Row({ ...PLAIN, row: kept })) as [El];
    expect([reading.props["data-item"], reading.props["data-departing"], textOf(byTestId([reading], "row-line"))]).toEqual([POLL, undefined, "Answered in the pane: 2"]);
    expect(reading.children).toHaveLength(1);                              // it has no state to say
    const [fading] = expand(Row({ ...PLAIN, row: kept, fading: true })) as [El];
    expect([fading.props["data-departing"], textOf(byTestId([fading], "row-line"))]).toEqual(["true", "Answered in the pane: 2"]);
    // One kept with no reason keeps its own line; and a row whose item the page holds no snapshot of shows its age as words alone.
    const [bare] = expand(Row({ ...PLAIN, row: { ...kept, reason: "" }, kind: null, since: null })) as [El];
    expect([textOf(byTestId([bare], "row-line")), bare.props["data-kind"]]).toEqual(["Write the migration for file (2) only, or both?", undefined]);
    expect([byTestId([bare], "row-age").tag, textOf(byTestId([bare], "row-age"))]).toEqual(["span", "11m"]);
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
    expect(toggled).toEqual(["unreachable-blocking-clio"]);

    // Open, it says so, and its rows stand under it in a list of their own.
    const [open] = rowsOf(ITEMS, NO_MARKS, ["unreachable-blocking-clio"]).filter((row) => row.type === "group");
    if (open?.type !== "group") throw new Error("no group");
    const inner = h("li", { "data-testid": "row" });
    const [opened] = expand(Group({ group: open, onToggle: () => undefined, children: inner })) as [El];
    const button = byTestId([opened], "group");
    expect([button.props["aria-expanded"], button.props["data-open"], open.rows.map((row) => row.key)]).toEqual(["true", "true", ["qna:c1c2c3c4c5c6#0"]]);
    const rows = opened.children[1] as El;
    expect([rows.tag, rows.props.class, rows.children.map((row) => (row as El).props["data-testid"])]).toEqual(["ul", "stream-rows", ["row"]]);
  });

  it("theReviewRowIsARowButtonOfItsRun", () => {
    const review = rowsOf(ITEMS, { ...NO_MARKS, notSent: { blocking: 0, rest: 2 } }).find((row) => row.type === "review");
    if (review?.type !== "review") throw new Error("no review row");
    const [li] = expand(ReviewRow({ row: review })) as [El];
    const control = byTestId([li], "review-row");
    expect([li.tag, li.props.class, control.tag, control.props.class, control.props["data-run"], textOf(control)]).toEqual([
      "li", "stream-group", "button", "btn btn--row", "rest", "Not sent (2) \u00B7 Review"]);
  });
});

describe("the pill and the empty stream's line (S5.7)", () => {
  it("thePillsPlaceIsAlwaysThereAndThePillOnlyWhileArrivalsAreHeld", () => {
    const [empty] = expand(Pill({ line: null, onShow: () => undefined })) as [El];
    expect([empty.tag, empty.props.class, empty.children]).toEqual(["div", "stream-pill", []]);
    let shown = 0;
    const [held] = expand(Pill({ line: "1 new blocking \u2191", onShow: () => { shown += 1; } })) as [El];
    const pill = byTestId([held], "pill");
    expect([held.props.class, pill.tag, pill.props.type, pill.props.class, textOf(pill)]).toEqual(["stream-pill", "button", "button", "btn pill", "1 new blocking \u2191"]);
    (pill.props.onClick as () => void)();
    expect(shown).toBe(1);
  });

  it("theEmptyStreamsLineIsOneSentenceInTheRowsPlace", () => {
    const [line] = expand(EndLine({ line: "Stream clear \u00B7 synced 14:32:05" })) as [El];
    expect([line.tag, line.props, textOf(line)]).toEqual(["p", { "class": "empty", "data-testid": "stream-clear" }, "Stream clear \u00B7 synced 14:32:05"]);
  });
});

// The screen keeps listeners, timers and an observer, so it is read from its
// text: what it tells the model and the session, and that it draws through
// the one value core/ gives.
describe("the stream's screen (S5.7; the design, section 8)", () => {
  const text = readText("src/ui/stream/StreamScreen.tsx");

  it("theScreenHoldsArrivalsByTouchAndByScrollAndTellsTheDrawnStreamOfEachChange", () => {
    expect(text).toContain('hold(true, "touch");');
    expect(text).toContain('hold(false, "touch");');
    expect(text).toContain('hold(scroller.scrollTop > 0, "scroll");');
    expect(text).toContain('window.addEventListener("pointerup", lifted);');
    expect(text).toContain('window.addEventListener("pointercancel", lifted);');
    expect(text).toContain("onPointerDown={pressed}");
    expect(text).toContain("drawn.update(stream, fingers.current.size > 0, (id) => session.stored(id));");
    expect(text).toContain("drawn.expire(ticket, fingers.current.size > 0);");
    expect(text).toContain("}, KEPT_FOR_MS);");
    // The pill shows the held arrivals and takes the list to its top.
    expect(text).toMatch(/stream\.releaseHeld\(\);\n\s+list\.current\?\.closest\("\.scroll"\)\?\.scrollTo\(\{ top: 0 \}\);/);
    // A screen that goes holds nothing, and leaves no timer.
    expect(text).toContain('stream.setHolding(false, "touch");');
    expect(text).toContain('stream.setHolding(false, "scroll");');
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
    expect(readText("src/ui/App.tsx")).toContain("if (routePath(to) !== routePath(route.value)) pushScreen(history, to, state);");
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
    expect(shell).not.toContain("openedAt");
    expect(shell).toContain('end = line === null ? null : notices.showWhile(line, "warning");');
    expect(shell).toContain("const unsubscribe = session.line.subscribe(show);");
    expect(shell).toContain("const title = pageTitle(titleCount(counts), positronOnScreen);");
    expect(shell).toContain("session.stream.rows.some((item) => item.tag === shownTag && item.positron)");
  });

  // The row a link brought the page to (the addendum, section 6): the screen
  // keeps no tag of its own, since it is drawn anew at each return to the
  // Inbox; it reads the page's, and says the arrival is made before it
  // centres the row and rings it, so that no later screen does either again.
  it("theScreenReadsThePagesLinkAndMakesItsArrivalOnce", () => {
    expect(text).toContain("const tag = link.tag;");
    expect(text).toMatch(/if \(row === undefined\) return;\n\s+link\.made\(\);\n\s+row\.scrollIntoView\(\{ block: "center" \}\);\n\s+arrived\.value = found\.itemId;/);
    expect(text.match(/scrollIntoView\(/g)).toHaveLength(1);
    expect(text).toContain("}, ARRIVED_FOR_MS);");
    // No tag is kept by the screen, and none is taken as a prop: only the page's own value.
    expect(text).not.toMatch(/arrivalTag|useRef\(link|useRef\(arrival/);
    expect(text).not.toContain("new LinkArrival(");
  });

  it("theScreenDrawsTheOneValueWithItsTestIds", () => {
    expect(text).toContain("const screen = streamScreen({");
    expect(text).toContain('<div class="stream" data-testid="stream" data-holding={holding.value ? "true" : undefined} ref={list} onPointerDown={pressed}>');
    expect(text).toContain('<h2 class="run-head label" data-run={run} data-testid={"run-" + run}>');
    expect(text).toContain("if (rows.length === 0) return null;");
    expect(text).toContain("{screen.clear !== null && <EndLine line={screen.clear} />}");
    expect(text).toContain("row.scrollIntoView({ block: \"center\" });");
    expect(text).toContain("}, ARRIVED_FOR_MS);");
    expect(text).not.toMatch(/style=|\.style\./);
  });
});
