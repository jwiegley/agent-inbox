// What the History's screen draws and does that is no component's to decide
// (S5.4; the design, section 8; the pre-flight's F8, F12, F13 and F14): a
// row's words and what it offers, the screen as one value in the order the
// rows' places are counted in, the selected row and what a key comes to, the
// rows' writes with their wait, the question asked before `D-n undo`, and
// the chat a row opens. The components draw these and decide none of it.
//
// The samples are the wire's own: `answered` (a poll John answered, its Chat
// not carried), `history-decision` (a steward's question that led to D-3),
// `history-read` (a notice marked read) and `history-noise` (a notice of the
// day before). Time is the test's clock, at T0, which is 14:20:05 on
// Saturday 7 November 2026 in Los Angeles.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7".
import { describe, expect, it } from "vitest";
import type { KeyAction } from "../../../src/core/app/keyMap";
import type { Route } from "../../../src/core/app/routes";
import type { TagFound } from "../../../src/core/app/session";
import type { SessionChatOpened } from "../../../src/core/chat/sessionChat";
import { historyDays } from "../../../src/core/history/days";
import { historyPlaces } from "../../../src/core/history/model";
import type { HistoryPlace, HistoryView } from "../../../src/core/history/model";
import { HistorySelection, HistoryWrites, UndoAsked, historyKeyEffect, historyRow, historyScreen, openHistoryChat } from "../../../src/core/history/screen";
import type { OpenedChat } from "../../../src/core/item/answerFlow";
import type { HeldChatReturn } from "../../../src/core/item/escapeAction";
import { Cell } from "../../../src/core/observe";
import { SETTLE_MS } from "../../../src/core/settle";
import { keyHolder } from "../../../src/core/side/keys";
import { LIST_SETTLE_MS, REST_MS } from "../../../src/core/stream/stillness";
import { decodeItem, withheldForm } from "../../../src/core/wire/item";
import type { Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import type { JsonValue } from "../../../src/core/wire/json";
import { settle } from "../../support/clock";
import { T0 } from "../../support/keys";
import { fixture } from "../../support/node";

const LA = "America/Los_Angeles";

// The page's clock as these records read it: a time that a case moves on by hand, with nothing run in between.
class Hands {
  #at = T0;
  readonly now = (): number => this.#at;
  advance(ms: number): void {
    this.#at += ms;
  }
}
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

// A search's results as the model holds them, with `more` in place of what they would say.
function found(items: Item[], more: Partial<{ unreadable: number; next: string | null; paging: boolean; pageLine: string | null }> = {}): NonNullable<HistoryView["search"]> {
  return { type: "found", results: { items, unreadable: 0, next: null, paging: false, pageLine: null, ...more } };
}

describe("a row of the history: the plan's own cases", () => {
  it("aRowReadsItsKindItsAskerItsHostAndHerasReasonAsSent", () => {
    // hera's reason of his own answer, `Answered 2 \u00B7 9 s`, names the option by its label where the page holds it (below, "his own answer of an option").
    expect(sample("answered").reason?.text).toBe("Answered 2 \u00B7 9 s");
    expect(historyRow(sample("answered"), T0, LA)).toEqual({
      id: ANSWERED, tag: "67c00ae649a44b04", kind: "poll", positron: false, kindLabel: "POLL", title: "mail-dev", host: "\u00B7 hera", reason: "Answered: Changed tests only \u00B7 9 s",
      actions: [],
    });
    const read = historyRow(sample("history-read"), T0, LA);
    expect([read.kind, read.kindLabel, read.title, read.host, read.reason]).toEqual(["notice", "NOTICE", "director", "\u00B7 hera", "Marked read"]);
    // A notice of the gateway's own has no asker's title, and a kind this build does not know reads uppercased, as in the stream.
    const own = sample("history-read", { kind: "digest" });
    own.asker = { ...own.asker, title: null };
    expect([historyRow(own, T0, LA).kindLabel, historyRow(own, T0, LA).title]).toEqual(["DIGEST", "gateway"]);
    // An item with no reason has no reason's line.
    expect(historyRow(sample("answered", { reason: null }), T0, LA).reason).toBeNull();
    // The owner's ruling of 2026-11-30: a reason hera stored before it said `the terminal` reads in its words of now, and every other reason with its words as
    // they were sent (the one of his own answer of an option with that option's label, as above).
    for (const [stored, shown] of [["Answered in the pane", "Answered at the terminal"], ["Answered in the pane: 2", "Answered at the terminal: 2"],
      ["Changed or answered in the pane; nothing sent", "Changed or answered at the terminal; nothing sent"], ["Answered at the terminal: B", "Answered at the terminal: B"],
      ["Answered 2 \u00B7 9 s", "Answered: Changed tests only \u00B7 9 s"], ["Windowpane cleaned in the panes", "Windowpane cleaned in the panes"]] as const)
      expect(historyRow(sample("answered", { reason: { code: "answered_in_pane", text: stored, at: "2026-11-07T22:02:00.000Z" } }), T0, LA).reason, stored).toBe(shown);
    // J82: the reasons of an item the Inbox let go by itself read as hera wrote them, as every reason does; no text of them is kept here.
    for (const [code, text] of [["moved_on", "Session moved on"], ["nothing_asked", "Nothing asked"], ["expired", "Expired 14:02"], ["session_ended", "Session ended"]] as const)
      expect(historyRow(sample("answered", { state: code === "expired" ? "cleared" : "resolved_elsewhere", answer: null, reason: { code, text, at: "2026-11-07T22:02:00.000Z" } }), T0, LA), code)
        .toMatchObject({ reason: text, actions: [] });
  });

  // John's word of 2026-12-03 (Auto-approve): what hera approved by herself closes `answered` under her own answer, `by` `policy`,
  // with the reason `Auto-approved <key> \u00B7 <HH:MM>`. Read lists it as any answered item; and, since the key tells him nothing of
  // what was approved (the lead's word of 2026-12-04), its line names the option by its label where the page holds it, in the
  // key's place and before hera's own time.
  describe("an item hera approved by herself", () => {
    const text = "Auto-approved 1 \u00B7 14:02";
    const answered = sample("answered");
    // The item as hera closes it: the option 1 taken by her own answer, with the options `labels` gives their labels, or none where it is null.
    const approved = (labels: (string | null)[] | null, over: Partial<Item> = {}): Item => sample("answered", { kind: "yesno",
      reason: { code: "answered", text, at: "2026-11-07T22:02:00.000Z" },
      answer: { ...answered.answer!, answer_id: null, by: "policy", device_id: null, via: null, path: null, choice: "1", hold_id: null, due_at: null },
      options: labels === null ? null : labels.map((label, at) => ({ ...answered.options![0]!, key: String(at + 1), label })), ...over });

    it("namesTheOptionByItsLabelInTheKeysPlaceAndKeepsHerasTime", () => {
      const row = historyRow(approved(["Approve", "Reject"]), T0, LA);
      expect([row.kindLabel, row.title, row.host, row.reason]).toEqual(["YES/NO", "mail-dev", "\u00B7 hera", "Auto-approved: Approve \u00B7 14:02"]);
      expect(row.actions).toEqual(historyRow(sample("answered", { kind: "yesno" }), T0, LA).actions);
      // The label is said as the strip says an answered option: its first line, cut at a word past 28 characters, so that the time stands after it.
      expect(historyRow(approved(["Go on with the plan exactly as it was written this morning\nand tell nobody", "Reject"]), T0, LA).reason)
        .toBe("Auto-approved: Go on with the plan\u2026 \u00B7 14:02");
      // The option is the one her answer took, by its key, wherever it stands among the options.
      expect(historyRow(approved(["Reject", "Approve"], { answer: { ...approved(null).answer!, choice: "2" }, reason: { code: "answered", text: "Auto-approved 2 \u00B7 09:05",
        at: "2026-11-07T22:02:00.000Z" } }), T0, LA).reason).toBe("Auto-approved: Approve \u00B7 09:05");
    });

    it("readsHerLineAsSentWhereThePageHoldsNoLabelOrTheLineIsNotOfThatForm", () => {
      // No options at all, as a withheld Positron snapshot has none; an option with no label, or an empty one; and no option of the answer's key.
      for (const labels of [null, [null, "Reject"], ["", "Reject"], ["   ", "Reject"], []]) expect(historyRow(approved(labels), T0, LA).reason, JSON.stringify(labels)).toBe(text);
      expect(historyRow(approved(["Approve"], { answer: { ...approved(null).answer!, choice: "7" } }), T0, LA).reason).toBe(text);
      expect(historyRow(approved(["Approve"], { answer: { ...approved(null).answer!, choice: null } }), T0, LA).reason).toBe(text);
      // A Positron item, withheld: `Positron item`, and her line as sent.
      const positron = historyRow(withheldForm(approved(["Approve", "Reject"], { positron: true })), T0, LA);
      expect([positron.title, positron.reason]).toEqual(["Positron item", text]);
      // A line of hera's that is not of the form, or names another key than her answer took: nothing is put into it.
      for (const other of ["Auto-approved 2 \u00B7 14:02", "Auto-approved 1", "Approved by policy 1 \u00B7 14:02", "Auto-approved 12 \u00B7 14:02"])
        expect(historyRow(approved(["Approve", "Reject"], { reason: { code: "answered", text: other, at: "2026-11-07T22:02:00.000Z" } }), T0, LA).reason, other).toBe(other);
    });

    it("leavesEveryOtherItemsLineAsHeraSentIt", () => {
      // His own answer of the same option, and a form's review that the gateway submitted for him (`by` `policy`, and a form): no label is put into either.
      const his = sample("answered", { reason: { code: "answered", text, at: "2026-11-07T22:02:00.000Z" } });
      expect(historyRow(his, T0, LA).reason).toBe(text);
      const submitted = approved(["Submit answers"], { form: { step: 3, steps: 3, review: true } });
      expect(historyRow(submitted, T0, LA).reason).toBe(text);
    });
  });

  // The lead's word of 2026-12-04: hera's line of his own answer from the app, `Answered <key> \u00B7 <time>`, names the option by its key, and a key tells him
  // nothing of what he answered (of a goal draft's three rows, 1 makes the goal and 3 discards the draft). Where the page holds the option's label the row
  // names it in the key's place, by the function and under the fall-backs of the approval's line above, her time always after it.
  describe("his own answer of an option", () => {
    const at = "2026-11-07T22:02:00.000Z";
    const sent = sample("answered");
    // The item as an answer of his from the app closes it: the option `key` taken, hera's line `text`, and the options `labels` gives their labels (keys 1, 2, ...).
    const his = (key: string | null, text: string, labels: (string | null)[] | null, over: Partial<Item> = {}): Item => sample("answered", {
      reason: { code: "answered", text, at }, answer: { ...sent.answer!, choice: key },
      options: labels === null ? null : labels.map((label, place) => ({ ...sent.options![0]!, key: String(place + 1), label })), ...over });
    const DRAFT = ["Confirm \u2014 create this goal now", "Continue chatting \u2014 keep refining", "Cancel \u2014 discard this draft"];

    it("namesTheOptionByItsLabelInTheKeysPlaceWithHerTimeAfterIt", () => {
      // Her time is the seconds his answer took (the gateway's `Answered {key} \u00B7 {secs} s`), and stands after the label as she sent it, however long it is; a
      // label is whole up to 28 characters and cut at a word past that, as the strip cuts it.
      for (const [key, time, said] of [["3", "9 s", "Cancel \u2014 discard this draft"], ["1", "9 s", "Confirm \u2014 create this goal\u2026"], ["2", "0 s", "Continue chatting \u2014 keep\u2026"],
        ["3", "4317 s", "Cancel \u2014 discard this draft"]] as const)
        expect(historyRow(his(key, "Answered " + key + " \u00B7 " + time, DRAFT), T0, LA).reason, key + " " + time).toBe("Answered: " + said + " \u00B7 " + time);
      // The sample's own row, whose options hera served: the row is the answered item's in every other part.
      const row = historyRow(sent, T0, LA);
      expect([sent.reason?.text, row.kindLabel, row.title, row.host, row.reason]).toEqual(["Answered 2 \u00B7 9 s", "POLL", "mail-dev", "\u00B7 hera", "Answered: Changed tests only \u00B7 9 s"]);
      // A label of several lines is said by its first, as the strip says it.
      expect(historyRow(his("1", "Answered 1 \u00B7 9 s", ["Keep\nand say why"]), T0, LA).reason).toBe("Answered: Keep \u00B7 9 s");
      // A steward's question is answered by its letter: the option of that key, wherever it stands.
      const lettered = his("B", "Answered B \u00B7 12 s", null, { options: [{ ...sent.options![0]!, key: "A", label: "pin" }, { ...sent.options![0]!, key: "B", label: "bump" }] });
      expect(historyRow(lettered, T0, LA).reason).toBe("Answered: bump \u00B7 12 s");
    });

    it("readsHerLineAsSentWhereThePageHoldsNoLabelOrTheLineIsOfAnotherForm", () => {
      const text = "Answered 1 \u00B7 9 s";
      // No options at all; an option with no label, an empty one or one of blanks; no option at all in the list; and no option of the answer's key.
      for (const labels of [null, [null, "Reject"], ["", "Reject"], ["   ", "Reject"], []]) expect(historyRow(his("1", text, labels), T0, LA).reason, JSON.stringify(labels)).toBe(text);
      expect(historyRow(his("7", text, ["Keep"]), T0, LA).reason).toBe(text);
      // A Positron item, withheld: `Positron item`, and her line as sent.
      const positron = historyRow(withheldForm(his("1", text, ["Keep", "Drop"], { positron: true })), T0, LA);
      expect([positron.title, positron.reason]).toEqual(["Positron item", text]);
      // A line of another form, or one that names another key than his answer took: the gateway's other lines of an answer (from a notification, then chat, at
      // the terminal, on Discord), the bare words, a longer key that begins with his, an approval's line under his own answer, and lines a later build may send.
      for (const other of ["Answered 1 from the iPhone", "Answered 1 from the watch", "Answered 1, then chat", "Continued in the chat", "Answered at the terminal: 1",
        "Answered at the terminal", "Answered on Discord", "Answered 1", "Answered", "Answered 2 \u00B7 9 s", "Answered 12 \u00B7 9 s", "Auto-approved 1 \u00B7 14:02", "Answered: 1 \u00B7 9 s",
        "Chosen 1 \u00B7 9 s", "answered 1 \u00B7 9 s"])
        expect(historyRow(his("1", other, ["Keep", "Drop"]), T0, LA).reason, other).toBe(other);
    });

    it("leavesATypedAnswerAndAFormsReviewAsHeraSentThem", () => {
      // An answer in his own words took no option: the gateway's `Answered (text)`; and the same were a key to stand beside the words.
      const typed = his(null, "Answered (text)", ["Keep", "Drop"], { answer: { ...sent.answer!, choice: null, text: "Neither: ask the steward first" } });
      expect(historyRow(typed, T0, LA).reason).toBe("Answered (text)");
      const both = his("1", "Answered 1 \u00B7 9 s", ["Keep", "Drop"], { answer: { ...sent.answer!, choice: "1", text: "Keep, and say why" } });
      expect(historyRow(both, T0, LA).reason).toBe("Answered 1 \u00B7 9 s");
      // A form: a question's step and the review that submits its answers are no one option's of the item as it closed.
      for (const form of [{ step: 1, steps: 3, review: false }, { step: 3, steps: 3, review: true }])
        expect(historyRow(his("1", "Answered 1 \u00B7 9 s", ["Submit answers", "Cancel"], { form }), T0, LA).reason, JSON.stringify(form)).toBe("Answered 1 \u00B7 9 s");
      // An item with no answer of his at all, closed under a line of that form: as sent.
      expect(historyRow(his("1", "Answered 1 \u00B7 9 s", ["Keep"], { answer: null }), T0, LA).reason).toBe("Answered 1 \u00B7 9 s");
    });
  });

  it("aWithheldPositronSnapshotReadsPositronItemAndKeepsItsReason", () => {
    const positron = withheldForm(sample("answered", { positron: true }));
    const row = historyRow(positron, T0, LA);
    expect([row.positron, row.title, row.reason, row.kindLabel]).toEqual([true, "Positron item", "Answered 2 \u00B7 9 s", "POLL"]);
    expect(JSON.stringify(row)).not.toContain("mail-dev");
  });

  it("aRowOffersWhatTheHistoryOffersEachUnderItsCodeAndItsName", () => {
    expect(historyRow(sample("history-read"), T0, LA).actions).toEqual([{ code: "unread", name: "Mark unread", action: { type: "markUnread" } }]);
    expect(historyRow(sample("history-noise"), T0, LA).actions.map((one) => [one.code, one.name])).toEqual([["unread", "Mark unread"]]);
    expect(historyRow(sample("history-decision"), T0, LA).actions).toEqual([
      { code: "chat", name: "Chat", action: { type: "chat" } },
      { code: "undo", name: "Undo D-3", action: { type: "undoDecision", steward: "nix-steward", decision: "D-3" } },
    ]);
    // An answered question whose Chat hera does not carry offers nothing.
    expect(historyRow(sample("answered"), T0, LA).actions).toEqual([]);
  });
});

describe("the History's screen as one value: the plan's own cases", () => {
  it("theDaysAreDrawnNewestFirstEachWithItsStartItsTitleAndItsRows", () => {
    const screen = historyScreen(viewOf(FOUR()), T0, LA);
    expect(screen.days.map((day) => [day.title, day.at, day.rows.map((row) => row.id)])).toEqual([
      ["Today", "2026-11-07T08:00:00.000Z", [ANSWERED, DECISION, READ]],
      ["Yesterday", "2026-11-06T08:00:00.000Z", [NOISE]],
    ]);
    expect(screen.days.map((day) => day.startMs)).toEqual([Date.UTC(2026, 10, 7, 8), Date.UTC(2026, 10, 6, 8)]);
    expect(screen.ids).toEqual([ANSWERED, DECISION, READ, NOISE]);
    expect([screen.searching, screen.typed, screen.recent, screen.more, screen.loading]).toEqual([false, "", false, false, false]);
    expect([screen.today, screen.line, screen.footer, screen.progress, screen.searchLine, screen.unreadable, screen.nothing, screen.pageLine]).toEqual([null, null, null, null, null, null, null, null]);
  });

  it("theDaysLineTheModelsLineAndTheFooterAreTheViewsAsTheyStand", () => {
    const today = "Today: 3 handled \u00B7 2 answered (median 9.0 s) \u00B7 0 elsewhere \u00B7 1 read";
    const footer = "Discord pages today: 142 \u00B7 in the app: 142 \u00B7 menus not read by the scanner: 1";
    const screen = historyScreen(viewOf(FOUR(), { today, footer, line: "Offline \u00B7 last synced 14:20", hasMore: true, loading: true, recent: true }), T0, LA);
    expect([screen.today, screen.footer, screen.line, screen.more, screen.loading, screen.recent]).toEqual([today, footer, "Offline \u00B7 last synced 14:20", true, true, true]);
    // John's word of 2026-12-02 (things jump around when an update comes): the footer stands under the rows. While the first read is out, no row
    // held yet and the day's line not known, it is not drawn, where the rows would come and move it down; with a row held, with no read out, and
    // through a later read of a day that has no row, it stands.
    expect([historyScreen(viewOf([], { footer, loading: true }), T0, LA).footer, historyScreen(viewOf([], { footer, loading: false }), T0, LA).footer,
      historyScreen(viewOf(FOUR(), { footer, loading: true }), T0, LA).footer, historyScreen(viewOf([], { footer, today, loading: true }), T0, LA).footer])
      .toEqual([null, footer, footer, footer]);
  });

  // W7's Task 26 (W5's parked `the History stands empty after ten idle
  // minutes`; by default, pending John's Q20): every purge empties the
  // history's model, and a page that may show no text reads nothing until
  // John touches it. The screen then says the Fleet's own line where the
  // model's line stands: first, whatever that line is, while no day is
  // drawn.
  it("aPaneADetailTheInspectorAndTheHistorySayTheyAreHiddenWhileIdle", () => {
    const hidden = "Hidden while this page is idle", offline = "Offline \u00B7 last synced 14:20";
    expect(historyScreen(viewOf([]), T0, LA, true).line).toBe(hidden);
    expect(historyScreen(viewOf([], { line: "Nothing to show while hera is unreachable" }), T0, LA, true).line).toBe(hidden);
    // A history that still draws its days hides nothing, and says the model's line as ever.
    expect([historyScreen(viewOf(FOUR()), T0, LA, true).line, historyScreen(viewOf(FOUR(), { line: offline }), T0, LA, true).line]).toEqual([null, offline]);
    // A page that may show text says the model's line alone, with no day too.
    expect([historyScreen(viewOf([]), T0, LA, false).line, historyScreen(viewOf([]), T0, LA).line, historyScreen(viewOf([], { line: offline }), T0, LA, false).line])
      .toEqual([null, null, offline]);
    // Nothing else of the screen turns on it.
    const { line: _idle, ...idle } = historyScreen(viewOf([], { footer: "Discord pages today: 14 \u00B7 app items: 14 \u00B7 missed menus: 0" }), T0, LA, true);
    const { line: _shown, ...shown } = historyScreen(viewOf([], { footer: "Discord pages today: 14 \u00B7 app items: 14 \u00B7 missed menus: 0" }), T0, LA, false);
    expect([idle, _idle, _shown]).toEqual([shown, hidden, null]);
  });

  it("itemsOfThePagesThatCouldNotBeReadAreCounted", () => {
    expect(historyScreen(viewOf(FOUR(), { unreadable: 1 }), T0, LA).unreadable).toBe("1 item could not be read");
    expect(historyScreen(viewOf(FOUR(), { unreadable: 3 }), T0, LA).unreadable).toBe("3 items could not be read");
  });

  // A Read that lists nothing stood with its search field and no word (the audit of 2026-12-04). Read through and empty, it says so, in the rows'
  // place; and so does Recently Answered where he has answered nothing of what Read lists.
  it("aHistoryReadThroughThatListsNothingSaysSo", () => {
    const today = "Today: 0 handled \u00B7 0 answered \u00B7 0 elsewhere \u00B7 0 read";
    const read = historyScreen(viewOf([], { today }), T0, LA);
    expect([read.nothing, read.days, read.line, read.progress, read.searchLine]).toEqual(["Nothing answered yet.", [], null, null, null]);
    expect(historyScreen(viewOf([], { today, recent: true }), T0, LA).nothing).toBe("Nothing answered yet.");
    // Nothing is said before a read has gone back past today's start, while one is out, or while hera has a page after.
    expect([historyScreen(viewOf([]), T0, LA).nothing, historyScreen(viewOf([], { today, loading: true }), T0, LA).nothing, historyScreen(viewOf([], { today, hasMore: true }), T0, LA).nothing])
      .toEqual([null, null, null]);
    // Nor where something stands against the read, where the page may show no text, or where it holds items it could not read: each has its own line.
    expect([historyScreen(viewOf([], { today, line: "Nothing to show while hera is unreachable" }), T0, LA).nothing, historyScreen(viewOf([], { today }), T0, LA, true).nothing,
      historyScreen(viewOf([], { today, unreadable: 2 }), T0, LA).nothing]).toEqual([null, null, null]);
    // Nor over rows; and a search says its own.
    expect([historyScreen(viewOf(FOUR(), { today }), T0, LA).nothing, historyScreen(viewOf([], { today, search: found([]), typed: "nix" }), T0, LA).nothing,
      historyScreen(viewOf([], { today, search: { type: "asking" }, typed: "nix" }), T0, LA).nothing, historyScreen(viewOf([], { today, search: { type: "failed", line: "x" }, typed: "nix" }), T0, LA).nothing])
      .toEqual([null, "Nothing found.", null, null]);
  });

  it("everyEndOfASearchIsDrawn", () => {
    // Asked for: the words of what loads, in the rows' place, and no row.
    const asking = historyScreen(viewOf([], { search: { type: "asking" }, typed: "nix", unreadable: 2 }), T0, LA);
    expect([asking.searching, asking.typed, asking.progress, asking.searchLine, asking.unreadable, asking.nothing, asking.days]).toEqual([true, "nix", "Search", null, null, null, []]);
    // The first page did not come: hera's line as it stands.
    const failed = historyScreen(viewOf([], { search: { type: "failed", line: "Too many requests: wait 4 s." }, typed: "nix" }), T0, LA);
    expect([failed.progress, failed.searchLine, failed.unreadable, failed.nothing]).toEqual([null, "Too many requests: wait 4 s.", null, null]);
    // hera has no hit.
    const none = historyScreen(viewOf([], { search: found([]), typed: "nix" }), T0, LA);
    expect([none.progress, none.searchLine, none.unreadable, none.nothing]).toEqual([null, null, null, "Nothing found."]);
    // Hits, of which some could not be read: the count is the search's own, not the pages'.
    const some = historyScreen(viewOf([sample("history-decision")], { search: found([sample("history-decision")], { unreadable: 2 }), typed: "nix", unreadable: 5 }), T0, LA);
    expect([some.unreadable, some.nothing, some.ids]).toEqual(["2 items could not be read", null, [DECISION]]);
    // A later page that did not come says why after the rows, and the page after them can be asked for again.
    const later = historyScreen(viewOf([sample("history-decision")], { search: found([sample("history-decision")], { next: "c2", pageLine: "Offline \u00B7 last synced 14:20" }),
      typed: "nix", hasMore: true }), T0, LA);
    expect([later.pageLine, later.more]).toEqual(["Offline \u00B7 last synced 14:20", true]);
  });

  // The stillness counts the places down the list as the model's file does
  // (historyPlaces): what the screen draws before its first row is as many
  // lines as that count says, for every view.
  it("whatStandsBeforeTheRowsIsWhatTheRowsPlacesCount", () => {
    const items = [sample("history-decision")];
    const views: HistoryView[] = [
      viewOf(items), viewOf(items, { today: "Today: 1 handled" }), viewOf(items, { line: "Offline" }), viewOf(items, { today: "Today: 1 handled", line: "Offline", unreadable: 4 }),
      viewOf(items, { search: found(items), typed: "nix" }), viewOf(items, { search: found(items, { unreadable: 1 }), typed: "nix", line: "Offline" }),
      viewOf(items, { search: found(items, { unreadable: 1 }), typed: "nix", unreadable: 9, today: "Today: 1 handled" }),
    ];
    for (const view of views) {
      const screen = historyScreen(view, T0, LA);
      const before = [screen.today, screen.line, screen.progress, screen.searchLine, screen.unreadable, screen.nothing].filter((line) => line !== null).length;
      // The first row stands after those lines and its day's title.
      expect(historyPlaces(view).rows[0]?.place, JSON.stringify(view.search) + " " + String(view.unreadable)).toBe(before + 1);
    }
    for (const view of [viewOf([], { search: { type: "asking" }, typed: "nix" }), viewOf([], { search: { type: "failed", line: "Offline" }, typed: "nix" }),
      viewOf([], { search: found([]), typed: "nix" })]) {
      const screen = historyScreen(view, T0, LA);
      expect([screen.progress, screen.searchLine, screen.unreadable, screen.nothing].filter((line) => line !== null).length).toBe(historyPlaces(view).places);
    }
  });
});

describe("the selected row and the History's keys: the plan's own cases", () => {
  const ROWS = [ANSWERED, DECISION, READ];
  const HOLDS = keyHolder("history", { type: "none" }, "three");
  const act = (type: KeyAction["type"]): KeyAction => ({ type } as KeyAction);
  const on = (type: KeyAction["type"], selected: string | null, more: Partial<Parameters<typeof historyKeyEffect>[1]> = {}) =>
    historyKeyEffect(act(type), { holder: HOLDS, rows: ROWS, selected, asked: false, searchFocused: false, ...more });

  it("theSelectionIsOneRowsIdAndFollowsTheRowsDrawn", () => {
    const selection = new HistorySelection();
    const told: (string | null)[] = [];
    selection.selected.subscribe((id) => told.push(id));
    expect(selection.selected.get()).toBeNull();
    selection.select(DECISION);
    selection.select(DECISION);
    selection.follow(ROWS);
    expect([selection.selected.get(), told]).toEqual([DECISION, [DECISION]]);
    // A row that is drawn no more takes the selection with it: no key acts on a row John cannot see.
    selection.follow([ANSWERED, READ]);
    expect([selection.selected.get(), told]).toEqual([null, [DECISION, null]]);
    selection.follow([]);
    expect(told).toHaveLength(2);
  });

  // J53 (W7's Task 48): the place the model kept while a screen pushed from the History was in front is given back to the
  // screen that is made anew, which sets its selection from it. The place's row is selected only while the list draws it.
  it("aPlaceGivenBackSelectsItsRowOnlyWhileTheListDrawsIt", () => {
    const place: HistoryPlace = { selected: DECISION, offset: 640 };
    // The list still draws the row: it is the selected one, and stays so drawing after drawing.
    const kept = new HistorySelection();
    kept.select(place.selected);
    kept.follow(ROWS);
    kept.follow(ROWS);
    expect(kept.selected.get()).toBe(DECISION);
    expect(historyKeyEffect(act("open"), { holder: HOLDS, rows: ROWS, selected: kept.selected.get(), asked: false, searchFocused: false })).toEqual({ type: "open", id: DECISION });
    // The row left while the pushed screen was in front, as when its item went back to its run: the first drawing lets the selection go.
    const gone = new HistorySelection(), told: (string | null)[] = [];
    gone.selected.subscribe((id) => told.push(id));
    gone.select(place.selected);
    expect(gone.selected.get()).toBe(DECISION);
    gone.follow([ANSWERED, READ]);
    expect([gone.selected.get(), told]).toEqual([null, [DECISION, null]]);
    // And no key then acts on the row that is not drawn: Return selects the first row John sees.
    expect(historyKeyEffect(act("open"), { holder: HOLDS, rows: [ANSWERED, READ], selected: gone.selected.get(), asked: false, searchFocused: false })).toEqual({ type: "select", id: ANSWERED });
    // A place with no row selected selects none.
    const none = new HistorySelection(), nowhere: HistoryPlace = { selected: null, offset: 0 };
    none.select(nowhere.selected);
    none.follow(ROWS);
    expect(none.selected.get()).toBeNull();
  });

  it("nextAndPreviousMoveTheSelectionOverTheRowsDrawn", () => {
    expect(on("next", ANSWERED)).toEqual({ type: "select", id: DECISION });
    expect(on("next", DECISION)).toEqual({ type: "select", id: READ });
    expect(on("previous", READ)).toEqual({ type: "select", id: DECISION });
    // Past either end, nothing.
    expect([on("next", READ), on("previous", ANSWERED)]).toEqual([null, null]);
    // With none selected, or one that is drawn no more, each goes to the first row; with no row, nothing.
    expect([on("next", null), on("previous", null), on("next", NOISE)]).toEqual([{ type: "select", id: ANSWERED }, { type: "select", id: ANSWERED }, { type: "select", id: ANSWERED }]);
    expect([on("next", null, { rows: [] }), on("open", null, { rows: [] })]).toEqual([null, null]);
  });

  it("openOpensTheSelectedRowOrSelectsTheFirst", () => {
    expect(on("open", DECISION)).toEqual({ type: "open", id: DECISION });
    expect([on("open", null), on("open", NOISE)]).toEqual([{ type: "select", id: ANSWERED }, { type: "select", id: ANSWERED }]);
  });

  // The pre-flight's F8: the History's list holds J, K, Return and O in every layout while nothing lies over it.
  it("theListHoldsItsKeysInEveryLayoutWhileNothingLiesOverIt", () => {
    for (const layout of ["one", "two", "three"] as const) {
      const holder = keyHolder("history", { type: "none" }, layout);
      expect(holder, layout).toEqual({ listHolds: true, target: null });
      expect(historyKeyEffect(act("next"), { holder, rows: ROWS, selected: ANSWERED, asked: false, searchFocused: false }), layout).toEqual({ type: "select", id: DECISION });
      const under = keyHolder("history", { type: "item" }, layout);
      for (const type of ["next", "previous", "open"] as const)
        expect(historyKeyEffect(act(type), { holder: under, rows: ROWS, selected: ANSWERED, asked: false, searchFocused: false }), layout + " " + type).toBeNull();
    }
  });

  it("undoIsTheStripsUndoAndSearchPutsTheFocusInTheField", () => {
    expect([on("undo", null), on("search", null)]).toEqual([{ type: "undo" }, { type: "search" }]);
  });

  // The History is a root of the navigation: with nothing of its own to
  // close and the focus outside the search field, Escape comes to nothing
  // there, is not taken and stays the browser's, as on the Fleet's list and
  // on the stream's root (W5's fix wave, X15). It used to come to `back`,
  // which rewrote the History's entry to the stream.
  it("escapeClearsAndLeavesTheSearchFieldWhenItHasTheFocusAndElseIsNotTheHistorys", () => {
    expect(on("escape", DECISION, { searchFocused: true })).toEqual({ type: "leaveSearch" });
    expect(on("escape", DECISION)).toBeNull();
    // Whatever is selected, whichever list holds the keys, and with no row at all.
    expect([on("escape", null), on("escape", NOISE), on("escape", null, { rows: [] })]).toEqual([null, null, null]);
    for (const layout of ["one", "two", "three"] as const)
      for (const top of [{ type: "none" }, { type: "item" }] as const)
        expect(on("escape", DECISION, { holder: keyHolder("history", top, layout) }), layout + " " + top.type).toBeNull();
    // No effect of a key is a way back.
    const types: KeyAction["type"][] = ["next", "previous", "open", "undo", "search", "escape", "send", "yes", "no", "confirm", "reply", "chat", "pane", "markReadOrDone",
      "inspector", "palette", "keyMap", "showInbox", "showRead", "showFleet"];
    for (const searchFocused of [false, true])
      for (const asked of [false, true])
        for (const type of types) expect(on(type, DECISION, { searchFocused, asked })?.type, type).not.toBe("back");
  });

  it("underTheQuestionOnlyEscapeIsTheScreensAndItCancels", () => {
    expect(on("escape", DECISION, { asked: true, searchFocused: true })).toEqual({ type: "cancel" });
    for (const type of ["next", "previous", "open", "undo", "search", "send"] as const) expect(on(type, DECISION, { asked: true }), type).toBeNull();
  });

  it("noOtherKeyIsTheHistorys", () => {
    for (const type of ["yes", "no", "confirm", "reply", "chat", "pane", "markReadOrDone", "pageDown", "pageUp", "send", "sendAndNext", "inspector", "palette", "keyMap",
      "showInbox", "showRead", "showFleet"] as const) expect(on(type, DECISION), type).toBeNull();
    expect(historyKeyEffect({ type: "choose", index: 0 }, { holder: HOLDS, rows: ROWS, selected: DECISION, asked: false, searchFocused: false })).toBeNull();
  });
});

describe("the rows' writes: the plan's own cases (the pre-flight's F12)", () => {
  // The writes of a screen that drew `items` at T0, and the clock to move.
  function drew(items: Item[]): { writes: HistoryWrites; clock: Hands; view: HistoryView } {
    const clock = new Hands(), writes = new HistoryWrites(clock.now), view = viewOf(items);
    writes.drew(view);
    return { writes, clock, view };
  }

  it("aRowsWriteTakesNothingUntilTheRowHasStoodAtItsPlace", () => {
    const { writes, clock } = drew(FOUR());
    const made: string[] = [];
    const press = (): boolean => writes.run(READ, { by: "button", clicks: 0 }, (item) => {
      made.push(item.id);
      return Promise.resolve();
    });
    expect([writes.waits(READ), press(), made]).toEqual([true, false, []]);
    // The wait is the row's settle time alone, with no write under way: it is said so, and the row's buttons are drawn as ready (ui/look/Button.tsx).
    expect(writes.settles(READ)).toBe(true);
    clock.advance(LIST_SETTLE_MS - 1);
    expect([writes.waits(READ), press()]).toEqual([true, false]);
    clock.advance(1);
    expect([writes.settles(READ), writes.waits(READ), press(), made]).toEqual([false, false, true, [READ]]);
  });

  // The decision log (J172) stands in the rows' place while it is on, and no row is drawn under it: the screen says so in each drawing
  // (`drewNone`). The rows that come as he turns the log off come by his own press, and wait their settle time from it (J139), however long
  // the view has held them. Until 2026-12-06 the screen told the record of the view's rows as drawn all the while the log stood, and each took
  // a press in the drawing that brought it.
  it("theRowsThatComeAsTheDecisionLogIsTurnedOffWaitTheirSettleTimeFromThen", () => {
    const { writes, clock, view } = drew(FOUR());
    const made: string[] = [];
    const press = (): boolean => writes.run(READ, { by: "button", clicks: 0 }, (item) => {
      made.push(item.id);
      return Promise.resolve();
    });
    clock.advance(LIST_SETTLE_MS);
    expect(writes.waits(READ)).toBe(false);
    // The log on, a long while: each drawing is of the view, and of no row.
    for (let drawn = 0; drawn < 3; drawn += 1) {
      clock.advance(60_000);
      writes.drew(view);
      writes.drewNone();
      expect([writes.waits(READ), writes.settles(READ), press(), made], "under the log").toEqual([true, true, false, []]);
    }
    // The log off: the rows are drawn, each where it stood before, and wait from now.
    writes.drew(view);
    expect([writes.waits(READ), writes.settles(READ), press()]).toEqual([true, true, false]);
    clock.advance(LIST_SETTLE_MS - 1);
    expect([writes.waits(READ), press(), made]).toEqual([true, false, []]);
    clock.advance(1);
    expect([writes.waits(READ), press(), made]).toEqual([false, true, [READ]]);
  });

  it("aPointersClickInsideTheRestTimeIsRefusedAndThePressAfterItIsTaken", () => {
    const { writes, clock } = drew(FOUR());
    clock.advance(LIST_SETTLE_MS);
    const noted: string[] = [];
    const write = (item: Item): Promise<void> => {
      noted.push(item.id);
      return Promise.resolve();
    };
    // A row that came under a pointer at rest takes no click inside its rest time (stream/stillness.ts, REST_MS). The first sight of a mouse is no
    // move, and neither is its press where it was last seen.
    writes.pointer(READ, { x: 10, y: 10, type: "mouse", down: false });
    writes.pointer(READ, { x: 10, y: 10, type: "mouse", down: true });
    expect([writes.run(READ, { by: "button", clicks: 1 }, write), noted]).toEqual([false, []]);
    // The press after one that was refused is taken, where the pointer rests.
    expect([writes.run(READ, { by: "button", clicks: 1 }, write), noted]).toEqual([true, [READ]]);
  });

  it("theSecondClickOfADoubleClickIsRefusedThoughThePointerHasMoved", () => {
    const { writes, clock } = drew(FOUR());
    clock.advance(LIST_SETTLE_MS);
    const noted: string[] = [];
    const write = (item: Item): Promise<void> => {
      noted.push(item.id);
      return Promise.resolve();
    };
    writes.pointer(READ, { x: 10, y: 10, type: "mouse", down: false });
    writes.pointer(READ, { x: 12, y: 11, type: "mouse", down: false });
    // The second click of a double click is refused by its count, though the pointer has moved over the row.
    expect([writes.run(READ, { by: "button", clicks: 2 }, write), noted]).toEqual([false, []]);
  });

  it("aPointerAtRestIsTakenOnceTheRowsRestTimeHasPassed", () => {
    const { writes, clock } = drew(FOUR());
    const write = (): Promise<void> => Promise.resolve();
    clock.advance(REST_MS);
    expect(writes.run(READ, { by: "button", clicks: 1 }, write)).toBe(true);
  });

  // The rows' buttons are always shown, since a phone has no pointer that
  // hovers: a finger that comes down was nowhere over the list before, and
  // has come to the row it is on, though it is the first pointer the list
  // sees and though it comes down where the last one was seen. The settle
  // time and the click's count still hold a hurried second tap.
  it("aFingerThatComesDownHasComeToItsRowWhereverTheLastPointerWasSeen", () => {
    const write = (): Promise<void> => Promise.resolve();
    const first = drew(FOUR());
    first.clock.advance(LIST_SETTLE_MS);
    first.writes.pointer(READ, { x: 40, y: 300, type: "touch", down: true });
    expect(first.writes.run(READ, { by: "button", clicks: 1 }, write)).toBe(true);
    // A second tap at the very point of the first, on the row that came up under it: taken only once that row has stood for its time.
    const again = drew(FOUR());
    again.clock.advance(LIST_SETTLE_MS);
    again.writes.pointer(DECISION, { x: 40, y: 300, type: "touch", down: true });
    again.writes.drew(viewOf([sample("answered"), sample("history-read"), sample("history-noise")]));
    again.writes.pointer(READ, { x: 40, y: 300, type: "touch", down: true });
    expect(again.writes.run(READ, { by: "button", clicks: 1 }, write)).toBe(false);
    again.clock.advance(LIST_SETTLE_MS);
    expect(again.writes.run(READ, { by: "button", clicks: 2 }, write)).toBe(false);
    again.writes.pointer(READ, { x: 40, y: 300, type: "touch", down: true });
    expect(again.writes.run(READ, { by: "button", clicks: 1 }, write)).toBe(true);
    // A finger's move, a pen and a mouse are judged by where they were last seen, as on the stream.
    for (const [type, down] of [["touch", false], ["pen", true], ["mouse", true]] as const) {
      const other = drew(FOUR());
      other.clock.advance(LIST_SETTLE_MS);
      other.writes.pointer(READ, { x: 40, y: 300, type, down });
      expect(other.writes.run(READ, { by: "button", clicks: 1 }, write), type).toBe(false);
    }
    // A finger that comes down on no row moves over none.
    const none = drew(FOUR());
    none.clock.advance(LIST_SETTLE_MS);
    none.writes.pointer(null, { x: 40, y: 20, type: "touch", down: true });
    expect(none.writes.run(READ, { by: "button", clicks: 1 }, write)).toBe(false);
  });

  it("aRowWaitsWhileAWriteOfItsOwnIsUnderWayAndTakesNoSecond", async () => {
    const { writes, clock } = drew(FOUR());
    clock.advance(LIST_SETTLE_MS);
    let end: () => void = () => undefined;
    const out = new Promise<void>((resolve) => { end = resolve; });
    const busy: string[][] = [];
    writes.busy.subscribe((ids) => busy.push([...ids]));
    expect(writes.run(DECISION, { by: "button", clicks: 0 }, () => out)).toBe(true);
    // Busy from the press itself, before anything is waited for.
    expect([writes.waits(DECISION), writes.waits(READ), busy]).toEqual([true, false, [[DECISION]]]);
    // A write under way is no settling: its controls are drawn waiting.
    expect([writes.settles(DECISION), writes.settles(READ)]).toEqual([false, false]);
    expect(writes.run(DECISION, { by: "button", clicks: 0 }, () => Promise.reject(new Error("a second write")))).toBe(false);
    expect(writes.taken(DECISION, { by: "button", clicks: 0 })).toBeNull();
    expect(writes.during(DECISION, () => Promise.reject(new Error("a second write")))).toBe(false);
    // Another row's write is its own.
    expect(writes.taken(READ, { by: "button", clicks: 0 })?.id).toBe(READ);
    end();
    await out;
    await Promise.resolve();
    expect([writes.waits(DECISION), busy]).toEqual([false, [[DECISION], []]]);
  });

  // A row's write that rejects, and a listener of `busy` that throws, stop
  // nothing (W5's fix wave, X16; the alarms' own case is
  // anAcknowledgementThatFailsAndAListenerThatThrowsStopNothing): the row's
  // wait ends, each is handed on once, nothing is thrown to the press, no id
  // is left in `busy` with no write begun, and a later press is taken.
  it("aWriteThatRejectsAndAListenerThatThrowsStopNothing", async () => {
    const clock = new Hands(), faults: unknown[] = [];
    const writes = new HistoryWrites(clock.now, (error) => void faults.push(error));
    writes.drew(viewOf(FOUR()));
    clock.advance(LIST_SETTLE_MS);
    const thrown = new Error("a listener threw"), failed = new Error("hera could not be asked");
    writes.busy.subscribe(() => {
      throw thrown;
    });
    let fail: (error: Error) => void = () => undefined;
    const out = new Promise<void>((_resolve, reject) => { fail = reject; });
    let ran = 0;
    // The press is taken though the listener threw: the write was begun, and the row waits for it.
    expect(writes.run(READ, { by: "button", clicks: 0 }, () => ((ran += 1), out))).toBe(true);
    expect([ran, faults.splice(0), [...writes.busy.get()], writes.waits(READ)]).toEqual([1, [thrown], [READ], true]);
    fail(failed);
    await settle();
    // The wait has ended, and both the write's failure and the listener's second throw were handed on.
    expect([writes.waits(READ), [...writes.busy.get()], faults.splice(0)]).toEqual([false, [], [failed, thrown]]);
    // A later press on the row is taken, and one on a confirmed undo, which goes by `during`.
    expect(writes.run(READ, { by: "button", clicks: 0 }, () => ((ran += 1), Promise.resolve()))).toBe(true);
    await settle();
    expect(writes.during(DECISION, () => Promise.reject(failed))).toBe(true);
    await settle();
    expect([ran, [...writes.busy.get()], faults.splice(0)]).toEqual([2, [], [thrown, thrown, thrown, failed, thrown]]);
    // A write that throws before it gives a promise is a failure too: handed on, and the row let go.
    const early = new Error("the write threw at once");
    expect(writes.during(READ, () => {
      throw early;
    })).toBe(true);
    await settle();
    expect([[...writes.busy.get()], faults.splice(0)]).toEqual([[], [thrown, early, thrown]]);
    // With no hand to take a fault nothing is thrown to whoever pressed, and none where that hand throws in turn.
    for (const onFault of [undefined, (): void => {
      throw new Error("the hand threw");
    }]) {
      const quiet = new HistoryWrites(clock.now, onFault);
      quiet.drew(viewOf(FOUR()));
      clock.advance(LIST_SETTLE_MS);
      quiet.busy.subscribe(() => {
        throw thrown;
      });
      expect(quiet.run(READ, { by: "button", clicks: 0 }, () => Promise.reject(failed))).toBe(true);
      await settle();
      expect([[...quiet.busy.get()], quiet.waits(READ)]).toEqual([[], false]);
    }
  });

  it("aWriteIsMadeOnTheItemAsItsRowWasDrawnAndOnNoRowThatIsNotDrawn", () => {
    const { writes, clock } = drew([sample("history-read")]);
    clock.advance(LIST_SETTLE_MS);
    expect(writes.taken(READ, { by: "button", clicks: 0 })).toEqual(sample("history-read"));
    expect(writes.taken(NOISE, { by: "button", clicks: 0 })).toBeNull();
    // After a purge the screen draws the model's empty view: the items go, and no press is taken.
    writes.drew(viewOf([]));
    clock.advance(LIST_SETTLE_MS);
    expect([writes.taken(READ, { by: "button", clicks: 0 }), writes.waits(READ)]).toEqual([null, true]);
  });

  it("aRowThatMovedUpWaitsAgain", () => {
    const { writes, clock } = drew(FOUR());
    clock.advance(LIST_SETTLE_MS);
    expect(writes.waits(READ)).toBe(false);
    // The row above left: every row that stays is held as one that has just come to its place.
    writes.drew(viewOf([sample("answered"), sample("history-read"), sample("history-noise")]));
    expect([writes.waits(READ), writes.waitsFor()]).toEqual([true, LIST_SETTLE_MS]);
    clock.advance(LIST_SETTLE_MS);
    expect([writes.waits(READ), writes.waitsFor()]).toEqual([false, null]);
  });
});

describe("the question before `D-n undo`: the plan's own cases (the pre-flight's F12 and F13)", () => {
  // A record over a count of purges, with the clock to move and what its faults were handed.
  function asked(): { undo: UndoAsked<string>; purges: Cell<number>; clock: Hands; faults: unknown[] } {
    const clock = new Hands(), purges = new Cell(0), faults: unknown[] = [];
    return { undo: new UndoAsked<string>(purges, clock.now, (error) => faults.push(error)), purges, clock, faults };
  }
  const decision = (): Item => sample("history-decision");

  it("theQuestionAsksInTheConfirmationsWordsAndNamesItsUndo", () => {
    const { undo, clock } = asked();
    expect([undo.covers(), undo.drawn(false)]).toEqual([false, null]);
    expect(undo.ask(decision(), "opener")).toBe(true);
    expect(undo.covers()).toBe(true);
    expect(undo.drawn(false)).toEqual({ itemId: DECISION, question: "Confirm: undo decision D-3.", action: "Undo D-3", waits: true, opener: "opener" });
    clock.advance(SETTLE_MS);
    expect(undo.drawn(false)?.waits).toBe(false);
  });

  it("anItemThatOffersNoUndoIsAskedNothing", () => {
    const { undo } = asked();
    for (const item of [sample("answered"), sample("history-read")]) expect([undo.ask(item, null), undo.covers()], item.id).toEqual([false, false]);
  });

  // The pre-flight's F12, N9: the action takes nothing inside SETTLE_MS of the opening.
  it("theUndoTakesNothingInsideTheSettleTimeOfItsOpening", () => {
    const { undo, clock } = asked();
    undo.ask(decision(), null);
    expect([undo.waits(), undo.waitsFor(), undo.confirm(), undo.covers()]).toEqual([true, SETTLE_MS, null, true]);
    clock.advance(SETTLE_MS - 1);
    expect([undo.waits(), undo.waitsFor(), undo.confirm(), undo.covers()]).toEqual([true, 1, null, true]);
    clock.advance(1);
    expect([undo.waits(), undo.waitsFor()]).toEqual([false, null]);
    // Taken once: the item as the row was drawn, and the question has gone.
    expect(undo.confirm()).toEqual(decision());
    expect([undo.covers(), undo.confirm(), undo.drawn(false)]).toEqual([false, null, null]);
  });

  it("cancelSendsNothingAndSaysWhetherAQuestionStood", () => {
    const { undo, clock } = asked();
    expect(undo.cancel()).toBe(false);
    undo.ask(decision(), null);
    clock.advance(SETTLE_MS);
    expect([undo.cancel(), undo.covers(), undo.confirm()]).toEqual([true, false, null]);
  });

  it("eachOpenAndEachCloseDrawsTheScreenAgain", () => {
    const { undo, clock } = asked();
    const counted: number[] = [];
    undo.changes.subscribe((count) => counted.push(count));
    undo.ask(decision(), null);
    undo.cancel();
    undo.cancel();
    undo.ask(decision(), null);
    clock.advance(SETTLE_MS);
    undo.confirm();
    expect(counted).toEqual([1, 2, 3, 4]);
  });

  // A sheet is a modal dialog, which the browser draws above the cover: the drawing that covers the root draws none, and lets go of it for good.
  it("underTheCoverTheQuestionIsLetGoOf", () => {
    const { undo, clock } = asked();
    undo.ask(decision(), null);
    clock.advance(SETTLE_MS);
    expect(undo.drawn(true)).toBeNull();
    expect([undo.covers(), undo.drawn(false), undo.confirm()]).toEqual([false, null, null]);
  });

  // Nothing hera served outlives a purge in a screen's record: the item the question holds goes with it.
  it("aPurgeTakesTheQuestionAndItsItemAway", () => {
    const { undo, purges, clock, faults } = asked();
    undo.ask(decision(), null);
    clock.advance(SETTLE_MS);
    purges.set(1);
    expect([undo.covers(), undo.drawn(false), undo.confirm(), faults]).toEqual([false, null, null, []]);
  });

  it("aListenerThatThrowsStopsNoPurge", () => {
    const { undo, purges, faults } = asked();
    undo.ask(decision(), null);
    const thrown = new Error("a listener's own");
    undo.changes.subscribe(() => {
      throw thrown;
    });
    expect(() => purges.set(1)).not.toThrow();
    expect([undo.covers(), faults]).toEqual([false, [thrown]]);
  });

  it("aRecordThatHasGoneHearsNoPurgeAndAsksNothing", () => {
    const { undo, purges } = asked();
    undo.ask(decision(), null);
    undo.gone();
    expect(undo.covers()).toBe(false);
    expect(undo.ask(decision(), null)).toBe(false);
    const counted: number[] = [];
    undo.changes.subscribe((count) => counted.push(count));
    purges.set(1);
    expect(counted).toEqual([]);
  });
});

// The pre-flight's F14: the History's Chat is one function. hera is asked by
// the one opener of a chat asked from a list (W7's Task 25), whose own test
// holds what it asks and the lines it says, a refusal's and that of a path
// that cannot be had among them (test/core/app/openChat.test.ts,
// everyListOpensAChatByTheOneOpener). What is the History's own stands here:
// Chat opened on the item is a correction, which the session is told, and
// the chat is pushed only while the History is still in front and the page
// may show text.
describe("the chat a row of the history opens: the plan's own cases (the pre-flight's F14)", () => {
  const CHAT = "chat:3c4d5e6f-1793950500", TAG = "0123456789abcdef";

  // A session as the function reads it, with what was asked of it noted.
  function fixtureOf(given: { tag?: () => Promise<TagFound>; shows?: boolean } = {}) {
    const pushed: [Route, JsonValue][] = [], asked: string[] = [];
    const session = {
      flow: { openChat: (item: Item): Promise<OpenedChat> => {
        asked.push("open:" + item.id);
        return Promise.resolve({ type: "opened", chatId: CHAT });
      } },
      // A row of the History asks for its item's chat, and for no session's.
      fleet: { openChat: (): Promise<SessionChatOpened> => Promise.reject(new Error("the History's chat names no session")) },
      line: new Cell<string | null>(null), shows: new Cell<boolean>(given.shows ?? true),
      heldChatPushed: new Cell<HeldChatReturn | null>({ itemId: "qna:2b3b5c56de32", chatId: "chat:1" }),
      chatOpenedOn: (itemId: string): Promise<void> => {
        asked.push("corrected:" + itemId);
        return Promise.resolve();
      },
      tagOf: (id: string): Promise<TagFound> => {
        asked.push("tag:" + id);
        return given.tag === undefined ? Promise.resolve({ tag: TAG, line: null }) : given.tag();
      },
    };
    const push = (to: Route, state: JsonValue): void => void pushed.push([to, state]);
    return { session, push, pushed, asked };
  }

  it("aChatHeraOpensIsPushedAtItsTagWithItsIdAndCountsAsACorrection", async () => {
    const s = fixtureOf();
    await openHistoryChat(s.session, sample("history-decision"), () => true, s.push);
    expect(s.pushed).toStrictEqual([[{ name: "item", tag: TAG }, { v: 1, item_id: CHAT }]]);
    expect(s.asked).toEqual(["open:" + DECISION, "corrected:" + DECISION, "tag:" + CHAT]);
    // The chat was opened unheld: no held Chat's return stands over it.
    expect([s.session.heldChatPushed.get(), s.session.line.get()]).toEqual([null, null]);
  });

  it("theChatIsPushedOnlyWhileTheHistoryIsStillInFront", async () => {
    let front = true;
    const s = fixtureOf({ tag: () => {
      front = false;
      return Promise.resolve({ tag: TAG, line: null });
    } });
    await openHistoryChat(s.session, sample("history-decision"), () => front, s.push);
    expect([s.pushed, s.session.line.get()]).toEqual([[], null]);
    expect(s.session.heldChatPushed.get()).not.toBeNull();
  });

  it("theChatIsPushedOnlyWhileThePageMayShowText", async () => {
    const s = fixtureOf();
    const shown = s.session.tagOf;
    s.session.tagOf = (id) => {
      s.session.shows.set(false);
      return shown(id);
    };
    await openHistoryChat(s.session, sample("history-decision"), () => true, s.push);
    expect(s.pushed).toEqual([]);
  });
});
