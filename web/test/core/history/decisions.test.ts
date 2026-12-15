// The decision log (John's word of 2026-12-05, J172; core/history/decisions.ts): the lines of Read's view that left by an answer, one each,
// under their days. Each branch of what a line says of the answer; hera's own approval marked and a form's review not; a Positron item whose
// snapshot is withheld, with and without the session's copy of it; the days with no answered item left out; and the model's own view, with a
// search's results in it.
//
// The samples are the wire's own: `answered` (a poll John answered with its option 2, `Changed tests only`, at 13:40 in Los Angeles),
// `history-decision` (a steward's question he answered A, `pin`, at 13:30), `history-read` (a notice marked read at 13:00) and `history-noise`
// (a notice of the day before). Time is the test's clock, at T0, which is 14:20:05 on Saturday 7 November 2026 in Los Angeles.
//
// Every character outside ASCII is written as its escape: the middle dot is "\u00B7".
import { describe, expect, it } from "vitest";
import { autoApproved, decided, historyDays } from "../../../src/core/history/days";
import { decisionCounts, decisionDays, quietLog } from "../../../src/core/history/decisions";
import type { DecisionLine } from "../../../src/core/history/decisions";
import type { HistoryView } from "../../../src/core/history/model";
import { historyRow, historyScreen } from "../../../src/core/history/screen";
import * as L from "../../../src/core/lines";
import { decodeItem } from "../../../src/core/wire/item";
import type { Answer, Item, ItemOption } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { T0 } from "../../support/keys";
import { fixture } from "../../support/node";

const LA = "America/Los_Angeles", TOKYO = "Asia/Tokyo";
const ANSWERED = "qna:e1e2e3e4e5e6", DECISION = "stq:nix-steward:nix-3", POSITRON = "qna:7d0e4b1c9a2f";
const LEFT_AT = "2026-11-07T21:40:00.000Z";

// A decoded sample, with the keys of `overrides` in place of its own.
function sample(name: string, overrides: Partial<Item> = {}): Item {
  return { ...decodeItem(parseJson(fixture(name))), ...overrides };
}

// The sample `answered` as the item `id`, with `change` made to it.
function answered(id: string, change: (one: Item, answer: Answer) => void = () => undefined): Item {
  const one = sample("answered", { id });
  if (one.answer === null) throw new Error("the sample has no answer");
  change(one, one.answer);
  return one;
}

// A view of `items` as the model composes it at T0, with `more` in place of what it would say.
function viewOf(items: Item[], more: Partial<HistoryView> = {}): HistoryView {
  return { days: historyDays(items, T0, LA), today: null, footer: null, line: null, loading: false, hasMore: false, recent: false, search: null, typed: "", unreadable: 0, ...more };
}

// The log's lines of `items`, the days run together.
const linesOf = (items: Item[], copies?: ReadonlyMap<string, Item>): DecisionLine[] => decisionDays(viewOf(items), T0, LA, copies).flatMap((day) => day.lines);
// The one line of `one`.
function lineOf(one: Item, copies?: ReadonlyMap<string, Item>): DecisionLine {
  const lines = linesOf([one], copies);
  if (lines.length !== 1 || lines[0] === undefined) throw new Error("the log has " + String(lines.length) + " lines of " + one.id);
  return lines[0];
}

// hera's own approval of `one` (C8.22): its answer `by` `policy`, of no device, under her text.
function byPolicy(one: Item, answer: Answer): void {
  Object.assign(answer, { answer_id: null, by: "policy", device_id: null, via: null, path: null, hold_id: null, due_at: null });
  one.reason = { code: "answered", text: "Auto-approved " + String(answer.choice) + " \u00B7 13:40", at: LEFT_AT };
}

describe("the decision log's line (J172)", () => {
  it("aLineSaysWhenWhoWhatWasAskedAndTheAnsweredOptionByItsLabel", () => {
    expect(lineOf(sample("answered"))).toEqual({ id: ANSWERED, time: "13:40", title: "mail-dev", ask: "Run the full test suite, or only the changed tests?", answer: "Changed tests only", auto: false });
    expect(lineOf(sample("history-decision"))).toEqual({ id: DECISION, time: "13:30", title: "nix-steward", ask: "pin nixpkgs to 24.11 or follow unstable?", answer: "pin", auto: false });
    // The title is the one its row of Read says, and the time is read in the screen's zone.
    expect(lineOf(sample("answered")).title).toBe(historyRow(sample("answered"), T0, LA).title);
    expect(decisionDays(viewOf([sample("answered")]), T0, TOKYO).flatMap((day) => day.lines.map((line) => line.time))).toEqual(["06:40"]);
  });

  it("anOptionWithNoLabelIsSaidByItsKeyAndALongLabelIsCutAsTheStripCutsIt", () => {
    const options = (label: string): ItemOption[] => (sample("answered").options ?? []).map((option) => (option.key === "2" ? { ...option, label } : option));
    expect(lineOf(answered(ANSWERED, (one) => { one.options = options(""); })).answer).toBe("2");
    expect(lineOf(answered(ANSWERED, (one) => { one.options = null; })).answer).toBe("2");
    // A key that is none of the options held, as of a snapshot served without them.
    expect(lineOf(answered(ANSWERED, (_, answer) => { answer.choice = "7"; })).answer).toBe("7");
    expect(lineOf(answered(ANSWERED, (one) => { one.options = options("Run only the tests that the change touches, and nothing else"); })).answer).toBe("Run only the tests that\u2026");
    expect(lineOf(answered(ANSWERED, (one) => { one.options = options("Changed tests\nabout a minute"); })).answer).toBe("Changed tests");
  });

  it("hisOwnWordsAreSaidByTheirFirstLineBeforeAnyOption", () => {
    const typed = (text: string | null, choice: string | null): Item => answered(ANSWERED, (one, answer) => {
      answer.text = text;
      answer.choice = choice;
      one.reason = { code: "answered_text", text: "Answered in your words \u00B7 9 s", at: LEFT_AT };
    });
    expect(lineOf(typed("\n   Use the staging lane.  \nAnd tell me when it is through.", null)).answer).toBe("Use the staging lane.");
    expect(lineOf(typed("Use the staging lane.", "2")).answer, "his words, where the answer holds an option too").toBe("Use the staging lane.");
    // Words that hold none: the option, and with no option hera's reason.
    expect(lineOf(typed(" \n\t\n", "2")).answer).toBe("Changed tests only");
    expect(lineOf(typed("  ", null)).answer).toBe("Answered in your words \u00B7 9 s");
  });

  it("withNoAnswerHeldTheLineSaysHerasReasonInTodaysWords", () => {
    const chat = answered(ANSWERED, (one) => {
      one.answer = null;
      one.reason = { code: "answered_chat", text: "Answered in the pane: chat", at: LEFT_AT };
    });
    expect([decided(chat), lineOf(chat).answer, lineOf(chat).auto]).toEqual([true, "Answered at the terminal: chat", false]);
    // An answer that names neither words nor an option.
    const bare = answered(ANSWERED, (_, answer) => { answer.choice = null; answer.text = null; });
    expect(lineOf(bare).answer).toBe("Answered 2 \u00B7 9 s");
  });

  it("theQuestionIsItsFirstLineThatHoldsAWordAndNullWhereThereIsNone", () => {
    expect(lineOf(sample("answered", { ask: "\n  \n  Run it all?  \nOr only the changed tests." })).ask).toBe("Run it all?");
    expect([lineOf(sample("answered", { ask: null })).ask, lineOf(sample("answered", { ask: " \n " })).ask]).toEqual([null, null]);
  });

  it("aReasonThatNamesNoMomentLeavesTheTimeEmpty", () => {
    const one = sample("answered", { reason: { code: "answered", text: "Answered 2", at: "not a time" } });
    const log = decisionDays(viewOf([], { days: [{ startMs: T0, title: "Today", items: [one] }] }), T0, LA);
    expect(log.map((day) => day.lines.map((line) => [line.time, line.answer]))).toEqual([[["", "Changed tests only"]]]);
  });
});

describe("the decision log: hera's own approvals (J172; C8.22)", () => {
  it("anApprovalOfHerasIsMarkedAndSaidByItsOptionAndAFormsReviewIsNot", () => {
    const approved = answered("qna:000000000001", (one, answer) => { answer.choice = "1"; byPolicy(one, answer); });
    const submitted = answered("qna:000000000002", (one, answer) => { answer.choice = "1"; byPolicy(one, answer); one.form = { step: 3, steps: 3, review: true, questions: null }; });
    const his = sample("answered");
    expect([autoApproved(approved), autoApproved(submitted), autoApproved(his)]).toEqual([true, false, false]);
    expect(linesOf([approved, submitted, his]).map((line) => [line.id, line.answer, line.auto])).toEqual([
      [his.id, "Changed tests only", false],
      // A form says hera's reason: its last step's key is no one option of the form.
      [submitted.id, "Auto-approved 1 \u00B7 13:40", false],
      [approved.id, "Full suite", true],
    ]);
    // His own step of a form says the reason too.
    const step = answered(ANSWERED, (one) => { one.form = { step: 1, steps: 3, review: false, questions: null }; });
    expect([lineOf(step).answer, lineOf(step).auto]).toEqual(["Answered 2 \u00B7 9 s", false]);
    // An approval of an option with no label is said by its key, marked.
    const keyed = answered(ANSWERED, (one, answer) => { answer.choice = "1"; byPolicy(one, answer); one.options = null; });
    expect([lineOf(keyed).answer, lineOf(keyed).auto]).toEqual(["1", true]);
  });
});

describe("the decision log: what it lists (J172)", () => {
  it("onlyWhatLeftByAnAnswerHasALineAndADayWithNoneIsLeftOut", () => {
    const at = (id: string, code: string, iso: string): Item => sample("answered", { id, reason: { code, text: code, at: iso } });
    const today = [at("qna:00000000000a", "answered", "2026-11-07T21:50:00.000Z"), at("qna:00000000000b", "answered_in_pane", "2026-11-07T21:45:00.000Z"),
      at("qna:00000000000c", "answered_text", "2026-11-07T21:44:00.000Z"), at("qna:00000000000d", "marked_read", "2026-11-07T21:43:00.000Z"),
      at("qna:00000000000e", "policy", "2026-11-07T21:42:00.000Z"), at("qna:00000000000f", "answered_chat", "2026-11-07T21:41:00.000Z"),
      at("qna:000000000010", "superseded", "2026-11-07T21:40:30.000Z")];
    // Yesterday holds nothing answered; the day before, one answer.
    const earlier = [sample("history-noise"), at("qna:000000000011", "withdrawn", "2026-11-06T19:00:00.000Z"), at("qna:000000000012", "answered", "2026-11-05T19:00:00.000Z")];
    const view = viewOf([...today, ...earlier, sample("answered", { id: "qna:000000000013", reason: null })]);
    expect(view.days.map((day) => day.title)).toEqual(["Today", "Yesterday", "Thursday 5 November"]);
    const log = decisionDays(view, T0, LA);
    expect(log.map((day) => [day.title, day.lines.map((line) => line.id)])).toEqual([
      ["Today", ["qna:00000000000a", "qna:00000000000c", "qna:00000000000f"]],
      ["Thursday 5 November", ["qna:000000000012"]],
    ]);
    // A day of the log is the day of Read: its start, the same moment as a wire time, and its title.
    const screen = historyScreen(view, T0, LA);
    expect(log.map((day) => [day.startMs, day.at, day.title])).toEqual([screen.days[0], screen.days[2]].map((day) => [day?.startMs, day?.at, day?.title]));
    // And within a day the lines stand in Read's order.
    expect(log[0]?.lines.map((line) => line.id)).toEqual(screen.days[0]?.rows.map((row) => row.id).filter((id) => ["a", "c", "f"].includes(id.slice(-1))));
  });

  it("aViewWithNoAnsweredItemGivesNoDayAndAnEmptyViewNone", () => {
    expect(decisionDays(viewOf([sample("history-read"), sample("history-noise")]), T0, LA)).toEqual([]);
    expect(decisionDays(viewOf([]), T0, LA)).toEqual([]);
  });

  it("itReadsNothingByItselfAndLeavesTheViewAsItWas", () => {
    const items = [sample("answered"), sample("history-decision"), sample("history-read")];
    const view = viewOf(items), before = JSON.stringify(view);
    expect(decisionDays(view, T0, LA)).toEqual(decisionDays(view, T0, LA));
    expect(JSON.stringify(view)).toBe(before);
  });
});

// The log's head (John's word of 2026-12-06: "I didn't see any 'auto-accept' entries. Can you make those more visible? And have there been
// any?"): how many of the answers the log lists hera approved by herself, said where there is none as well, so that a log with no mark reads as
// none and not as a mark he missed. `decisionCounts` counts the lines and the marked ones; `decisionSummary` says them.
describe("the decision log's head: how many hera approved by herself", () => {
  const approved = (n: number): Item => answered("qna:0000000000" + n.toString(16).padStart(2, "0"), (one, answer) => { answer.choice = "1"; byPolicy(one, answer); });
  const his = (n: number, iso: string = LEFT_AT): Item => answered("qna:0000000001" + n.toString(16).padStart(2, "0"), (one) => { one.reason = { ...one.reason!, at: iso }; });
  const counts = (items: Item[]): { answers: number; auto: number } => decisionCounts(decisionDays(viewOf(items), T0, LA));

  it("theCountsAreOfTheLogsLinesAndOfTheMarkedOnesAmongThem", () => {
    expect([decisionCounts([]), counts([]), counts([sample("history-read")])]).toEqual([{ answers: 0, auto: 0 }, { answers: 0, auto: 0 }, { answers: 0, auto: 0 }]);
    expect([counts([sample("answered")]), counts([approved(1)])]).toEqual([{ answers: 1, auto: 0 }, { answers: 1, auto: 1 }]);
    // Over several days, with what left by no answer between them: every line counts once, and each marked line once more.
    const mixed = [approved(1), approved(2), his(1), sample("history-decision"), sample("history-read"), sample("history-noise"), his(2, "2026-11-05T19:00:00.000Z"),
      answered("qna:0000000002aa", (one, answer) => { byPolicy(one, answer); one.reason = { ...one.reason!, at: "2026-11-05T18:00:00.000Z" }; })];
    const days = decisionDays(viewOf(mixed), T0, LA);
    expect([days.length, decisionCounts(days)]).toEqual([2, { answers: 6, auto: 3 }]);
    expect(decisionCounts(days)).toEqual({ answers: days.flatMap((day) => day.lines).length, auto: days.flatMap((day) => day.lines).filter((line) => line.auto).length });
    // A form's review that the gateway submits is his, and counts as an answer and no approval.
    const submitted = answered("qna:0000000003aa", (one, answer) => { byPolicy(one, answer); one.form = { step: 3, steps: 3, review: true, questions: null }; });
    expect(counts([submitted, his(1)])).toEqual({ answers: 2, auto: 0 });
  });

  it("theHeadSaysNoneWhereThereIsNoneAndTheNumberWhereThereIsOneOrSeveral", () => {
    expect(L.decisionSummary(0, 1)).toBe("No auto-approvals among the 1 answer read so far");
    expect(L.decisionSummary(0, 18)).toBe("No auto-approvals among the 18 answers read so far");
    expect(L.decisionSummary(1, 1)).toBe("1 auto-approved among the 1 answer read so far");
    expect(L.decisionSummary(1, 44)).toBe("1 auto-approved among the 44 answers read so far");
    expect(L.decisionSummary(3, 44)).toBe("3 auto-approved among the 44 answers read so far");
    expect(L.decisionSummary(44, 44)).toBe("44 auto-approved among the 44 answers read so far");
    // The words of the log as it counts itself.
    const said = (items: Item[]): string => { const { auto, answers } = counts(items); return L.decisionSummary(auto, answers); };
    expect([said([sample("answered")]), said([approved(1), sample("answered"), sample("history-decision")])])
      .toEqual(["No auto-approvals among the 1 answer read so far", "1 auto-approved among the 3 answers read so far"]);
  });
});

// A log with no line says `No decisions in what is read so far.` only over a Read that lists rows, none of them answered, with no page on its
// way and none to ask for (`quietLog`). In the browser run of 2026-12-06 it said so under the list's own word in every other state: for the
// moment a search was asked for, under `Nothing found.`, under `Hidden while this page is idle`, and under hera's line while she was out of reach.
describe("the decision log: when a log with no line says so (J172)", () => {
  const today = "Today: 0 handled";
  const quiet = (view: HistoryView, idle: boolean = false): boolean => quietLog(historyScreen(view, T0, LA, idle));
  const none = (view: HistoryView): boolean => decisionDays(view, T0, LA).length === 0;

  it("overRowsOfWhichNoneWasAnsweredItSaysSoOnceNoPageIsOnItsWayOrToBeAskedFor", () => {
    const read = [sample("history-read"), sample("history-noise")];
    expect([none(viewOf(read, { today })), quiet(viewOf(read, { today }))]).toEqual([true, false]);
    expect(quiet(viewOf(read)), "before the pages reach back past today's start, with no page after").toBe(false);
    expect([quiet(viewOf(read, { today, loading: true })), quiet(viewOf(read, { today, hasMore: true }))]).toEqual([true, true]);
    // A search's results that hold rows, none of them answered: the same, and quiet while a later page of them is to be asked for.
    const found = (next: string | null): HistoryView => viewOf(read, { typed: "idle", hasMore: next !== null, search: { type: "found", results: { items: read, unreadable: 0, next, paging: false, pageLine: null } } });
    expect([quiet(found(null)), quiet(found("c2"))]).toEqual([false, true]);
  });

  it("overAReadThatListsNoRowItSaysNothing", () => {
    // While a search is asked for; a search that found nothing, which says its own; and one that failed.
    const nothing: HistoryView["search"] = { type: "found", results: { items: [], unreadable: 0, next: null, paging: false, pageLine: null } };
    for (const search of [{ type: "asking" }, nothing, { type: "failed", line: "Offline" }] as HistoryView["search"][]) expect(quiet(viewOf([], { today, typed: "nix", search })), search?.type).toBe(true);
    expect(historyScreen(viewOf([], { today, typed: "nix", search: nothing }), T0, LA).nothing).toBe("Nothing found.");
    // A page whose text was purged, hidden or idle, and one that cannot hear hera: nothing is held.
    expect([quiet(viewOf([]), true), historyScreen(viewOf([]), T0, LA, true).line]).toEqual([true, "Hidden while this page is idle"]);
    expect(quiet(viewOf([], { line: "Nothing to show while hera is unreachable" }))).toBe(true);
    // Before the first read has ended; and a Read that is read through and empty, which says its own.
    expect([quiet(viewOf([])), quiet(viewOf([], { today })), historyScreen(viewOf([], { today }), T0, LA).nothing]).toEqual([true, true, "Nothing answered in the last 3 days."]);
  });

  it("overLinesTheQuestionDoesNotArise", () => {
    const view = viewOf([sample("answered"), sample("history-read")], { today });
    expect([none(view), quiet(view)]).toEqual([false, false]);
  });
});

// A Positron item's snapshot is withheld (C1.6): the page holds no title, no question and no option's label of it. Its line says what its row of
// Read may say: `Positron item`, no question, and the answer by its key. Where the session holds the item's copy with its text, as it does for a
// row on screen until the next purge, the line is of the copy, as the row is (mergeDisplay).
describe("the decision log: a Positron item (J172; C1.6)", () => {
  const withheld = (): Item => {
    const one = sample("c17-positron", { stream: null, state: "answered", reason: { code: "answered", text: "Answered 1 \u00B7 9 s", at: LEFT_AT } });
    one.answer = { ...(sample("answered").answer as Answer), choice: "1" };
    return one;
  };
  const text = JSON.parse(fixture("positron-text")) as { title: string; ask: string; options: ItemOption[] };

  it("withheldItsLineNamesNoSessionAsksNothingAndSaysTheKey", () => {
    const one = withheld();
    expect([one.withheld, one.ask, one.options, one.asker.title]).toEqual([true, null, null, null]);
    expect(lineOf(one)).toEqual({ id: POSITRON, time: "13:40", title: "Positron item", ask: null, answer: "1", auto: false });
    // hera's own approval of it is marked as any.
    const approved = withheld();
    byPolicy(approved, approved.answer as Answer);
    expect([lineOf(approved).answer, lineOf(approved).auto]).toEqual(["1", true]);
  });

  it("withTheSessionsCopyItsLineIsTheCopysAndWithoutItTheWithheldOneAgain", () => {
    const one = withheld();
    const copy: Item = { ...one, withheld: false, ask: text.ask, options: text.options, asker: { ...one.asker, title: text.title } };
    const copies = new Map([[POSITRON, copy]]);
    expect(lineOf(one, copies)).toEqual({ id: POSITRON, time: "13:40", title: "pos-train", ask: "Retry the shard on gpu-7?", answer: "Retry", auto: false });
    expect(lineOf(one, copies).title).toBe(historyScreen(viewOf([one]), T0, LA, false, copies).days[0]?.rows[0]?.title);
    // A copy of another item, and a copy older than the snapshot, change nothing; the purge takes the copies, and the line is the withheld one.
    expect(lineOf(one, new Map([["qna:000000000001", copy]])).title).toBe("Positron item");
    expect(lineOf({ ...one, rev: copy.rev + 1 }, copies)).toEqual(lineOf({ ...one, rev: copy.rev + 1 }));
    expect(lineOf(one, new Map())).toEqual(lineOf(one));
  });
});
