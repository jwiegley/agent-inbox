// The history's days, the day's line and what a row offers (S5.4, C1.4, C1.5,
// C3.2, C3.3): the local day an item left the stream on and the titles of the
// days, the order inside a day, each reason's place in the day's line and its
// median, what the history offers by an item's state, Recently Answered, and
// the batch of notices. A test in a block named for a Swift file is that
// file's test translated; the others are this client's own.
//
// The clock is T0, 2026-11-07T22:20:05.000Z: 14:20:05 on Saturday 7 November
// in Los Angeles, on standard time (UTC-8) since the first of the month,
// whose day began at 08:00Z. Every character outside ASCII is written as its
// escape: the middle dot is "\u00B7".
import { describe, expect, it } from "vitest";
import { digestOfItem } from "../../../src/core/digest";
import { autoApproved, dayStartMs, historyActions, historyDays, historyOrder, medianSeconds, recentlyAnswered, todayLine, undoConfirmation } from "../../../src/core/history/days";
import type { HistoryAction, HistoryDay } from "../../../src/core/history/days";
import { MOST_IN_A_BATCH, canBatch } from "../../../src/core/history/noticeActions";
import { historyRow } from "../../../src/core/history/screen";
import * as L from "../../../src/core/lines";
import { decodeItem, withheldForm } from "../../../src/core/wire/item";
import type { Answer, Escape, Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { formatWireTime } from "../../../src/core/wire/time";
import { T0 } from "../../support/keys";
import { fixture } from "../../support/node";
import { POLL, STREAM, item, sample } from "../../support/session";

const LA = "America/Los_Angeles", TOKYO = "Asia/Tokyo";

// The sample `answered`, the poll that left the stream at 2026-11-07T21:40Z, as the item `id`, made to have left it for `code` at `iso` instead.
const at = (id: string, code: string, iso: string): Item => item("answered", { id, reason: { code, text: code, at: iso } });

// The id of the `n`th made-up item, in the router's form (C0.5).
const id = (n: number): string => "qna:" + n.toString(16).padStart(12, "0");

// The Swift tests' `left`: that item as number `n`, with `change` made to it.
function left(code: string, iso: string, n: number, change: (one: Item) => void = () => undefined): Item {
  const one = at(id(n), code, iso);
  change(one);
  return one;
}

// The answer of an item that has one.
function answerOf(one: Item): Answer {
  if (one.answer === null) throw new Error("the item " + one.id + " has no answer");
  return one.answer;
}

const ids = (days: readonly HistoryDay[]): string[][] => days.map((day) => day.items.map((one) => one.id));
const titles = (days: readonly HistoryDay[]): string[] => days.map((day) => day.title);
const starts = (days: readonly HistoryDay[]): number[] => days.map((day) => day.startMs);
const line = (items: readonly Item[], durations: readonly number[] = [], zone: string = LA): string => todayLine(items, durations, T0, zone);

const MARK_UNREAD: HistoryAction = { type: "markUnread" }, CHAT: HistoryAction = { type: "chat" };
const undo = (steward: string, decision: string): HistoryAction => ({ type: "undoDecision", steward, decision });

// A Chat that opens a chat: enabled, via the conductor.
const VIA_CONDUCTOR: Escape = { enabled: true, via: "conductor", reason: null };

// When the sample's poll left the stream: 13:40 on the 7th in Los Angeles.
const LEFT_AT = "2026-11-07T21:40:00.000Z";

describe("HistoryTests.swift", () => {
  // The Swift file's own `left`: the answered poll as an item that left `hoursAgo` hours before T0.
  function ago(code: string, hoursAgo: number, decision: string | null = null): Item {
    const one = at("qna:" + Math.trunc(hoursAgo * 10).toString(16).padStart(12, "0"), code, formatWireTime(T0 - hoursAgo * 3_600_000));
    if (decision !== null) {
      answerOf(one).decision = decision;
      one.asker.steward = "nix-steward";
    }
    return one;
  }

  it("daysAndTheTodayLine", () => {
    const items = [ago("answered", 1), ago("answered", 2), ago("answered_in_pane", 3), ago("marked_read", 4), ago("policy", 5), ago("noise", 30)];
    expect(titles(historyDays(items, T0, LA))).toEqual(["Today", "Yesterday"]);
    expect(todayLine(items, [9000, 10600], T0, LA)).toBe("Today: 4 handled \u00B7 2 answered (median 9.8 s) \u00B7 1 elsewhere \u00B7 1 read");
    expect(todayLine([], [], T0, LA)).toBe("Today: 0 handled \u00B7 0 answered \u00B7 0 elsewhere \u00B7 0 read");
  });

  it("actions", () => {
    const read = ago("marked_read", 1);
    read.state = "marked_read";
    expect(historyActions(read)).toEqual([MARK_UNREAD]);
    const cleared = ago("cleared", 1);
    cleared.state = "cleared";
    expect(historyActions(cleared)).toEqual([]);
    // The sample's poll has its chat escape disabled, so Chat is offered only once it is enabled (M8).
    const decided = ago("answered", 1, "D-3");
    expect(historyActions(decided)).toEqual([undo("nix-steward", "D-3")]);
    decided.escapes.chat = VIA_CONDUCTOR;
    expect(historyActions(decided)).toEqual([CHAT, undo("nix-steward", "D-3")]);
    expect(undoConfirmation("D-3")).toBe("Confirm: undo decision D-3.");
  });

  it("batches", () => {
    const notices = STREAM.filter((one) => one.kind === "notice");
    expect(notices.length).toBeGreaterThan(0);
    expect(canBatch(notices)).toBe(true);
    expect(canBatch([...notices, sample(POLL)])).toBe(false);
  });
});

describe("HistoryContractTests.swift", () => {
  // The days

  it("theFixtureHasOneItemInTheHistory", () => {
    const days = historyDays(STREAM, T0, LA);
    expect(titles(days)).toEqual(["Today"]);
    expect(ids(days)).toEqual([["qna:e1e2e3e4e5e6"]]);
    expect(days[0]?.items[0]?.reason?.text).toBe("Answered 2 \u00B7 9 s");
    expect(line(STREAM, [9000])).toBe("Today: 1 handled \u00B7 1 answered (median 9.0 s) \u00B7 0 elsewhere \u00B7 0 read");
  });

  it("aDayIsTheLocalDayBothEndsIncluded", () => {                // T0 is 14:20 on 7 November in LA, whose day began at 08:00Z
    const days = historyDays([at("qna:000000000001", "answered", "2026-11-07T08:00:00.000Z"), at("qna:000000000002", "answered", "2026-11-07T07:59:59.999Z"),
      at("qna:000000000003", "answered", "2026-11-05T20:00:00.000Z")], T0, LA);
    expect(days.map((d) => d.title)).toEqual(["Today", "Yesterday", "Thursday 5 November"]);
    expect(days[0]!.startMs).toBe(Date.parse("2026-11-07T08:00:00.000Z"));
    // The Swift's own five: Los Angeles is on UTC-8, and its Saturday 7 November runs from 08:00Z to 08:00Z the next day.
    const both = historyDays([
      left("answered", "2026-11-08T07:59:59.999Z", 1),  // 23:59:59.999 on the 7th: the last moment of today
      left("answered", "2026-11-07T08:00:00.000Z", 2),  // 00:00:00.000 on the 7th: the first
      left("answered", "2026-11-07T07:59:59.999Z", 3),  // 23:59:59.999 on the 6th: the last of yesterday
      left("answered", "2026-11-06T08:00:00.000Z", 4),  // 00:00:00.000 on the 6th: its first
      left("answered", "2026-11-06T07:59:59.999Z", 5),  // 23:59:59.999 on the 5th
    ], T0, LA);
    expect(titles(both)).toEqual(["Today", "Yesterday", "Thursday 5 November"]);
    expect(ids(both)).toEqual([[id(1), id(2)], [id(3), id(4)], [id(5)]]);
  });

  it("theTimeZoneDecidesTheDays", () => {
    // 14:59:59.999Z is 06:59 on the 7th in Los Angeles, and 23:59 on the 7th in Tokyo, where T0 is already the 8th.
    const items = [left("answered", LEFT_AT, 1), left("answered", "2026-11-07T14:59:59.999Z", 2)];
    const inLosAngeles = historyDays(items, T0, LA);
    expect(titles(inLosAngeles)).toEqual(["Today"]);
    expect(ids(inLosAngeles)).toEqual([[id(1), id(2)]]);
    const inTokyo = historyDays(items, T0, TOKYO);
    expect(titles(inTokyo)).toEqual(["Today", "Yesterday"]);
    expect(ids(inTokyo)).toEqual([[id(1)], [id(2)]]);
  });

  it("aDayOfTwentyFiveOrTwentyThreeHoursIsOneDay", () => {
    // The clocks in Los Angeles went back on Sunday 1 November: that day began at 07:00Z (00:00 PDT) and ended at 08:00Z on
    // the 2nd (00:00 PST), 25 hours on. The clock is at 00:30 on the 2nd, and a day taken as 24 hours would put the first
    // hour of the 1st before yesterday.
    const fall = [
      left("answered", "2026-11-02T08:00:00.000Z", 1),  // 00:00 PST on the 2nd
      left("answered", "2026-11-02T07:30:00.000Z", 2),  // 23:30 PST on the 1st: its 25th hour
      left("answered", "2026-11-01T07:00:00.000Z", 3),  // 00:00 PDT on the 1st
      left("answered", "2026-11-01T06:59:59.999Z", 4),  // 23:59:59.999 PDT on 31 October
    ];
    const back = historyDays(fall, Date.parse("2026-11-02T08:30:00.000Z"), LA);
    expect(titles(back)).toEqual(["Today", "Yesterday", "Saturday 31 October"]);
    expect(ids(back)).toEqual([[id(1)], [id(2), id(3)], [id(4)]]);

    // They went forward on Sunday 8 March: that day began at 08:00Z (00:00 PST) and ended at 07:00Z on the 9th (00:00 PDT),
    // 23 hours on. The clock is at 00:30 on the 9th, and a day taken as 24 hours would make the 7th yesterday.
    const spring = [
      left("answered", "2026-03-09T07:00:00.000Z", 1),  // 00:00 PDT on the 9th
      left("answered", "2026-03-09T06:30:00.000Z", 2),  // 23:30 PDT on the 8th: its 23rd hour
      left("answered", "2026-03-08T08:00:00.000Z", 3),  // 00:00 PST on the 8th
      left("answered", "2026-03-08T07:59:59.999Z", 4),  // 23:59:59.999 PST on the 7th
    ];
    const forward = historyDays(spring, Date.parse("2026-03-09T07:30:00.000Z"), LA);
    expect(titles(forward)).toEqual(["Today", "Yesterday", "Saturday 7 March"]);
    expect(ids(forward)).toEqual([[id(1)], [id(2), id(3)], [id(4)]]);
  });

  // The Swift's own order put the lesser id first of two that left together;
  // hera pages the history with the greater first (C3.2), and the days here
  // read as her pages do.
  it("itemsComeNewestFirstThenByIdWhateverTheOrderGiven", () => {
    const a = left("answered", "2026-11-07T20:00:00.000Z", 5);
    const b = left("marked_read", "2026-11-07T21:00:00.000Z", 3);
    const c = left("noise", "2026-11-07T21:00:00.000Z", 2);     // the moment of `b`: by id, so after it
    const d = left("answered", "2026-11-07T21:00:00.001Z", 9);  // a millisecond later than both: first
    const e = left("answered", "2026-11-06T21:00:00.000Z", 1);  // yesterday, whatever its id
    for (const given of [[a, b, c, d, e], [e, d, c, b, a], [c, e, a, d, b]]) {
      const days = historyDays(given, T0, LA);
      expect(titles(days)).toEqual(["Today", "Yesterday"]);
      expect(ids(days)).toEqual([[id(9), id(3), id(2), id(5)], [id(1)]]);
    }
  });

  it("anItemWithNoReasonHasNoDay", () => {
    const open = left("answered", "2026-11-07T21:00:00.000Z", 1, (one) => {
      one.reason = null;
      one.state = "open";
    });
    const gone = left("answered", "2026-11-07T21:30:00.000Z", 2);
    expect(historyDays([open], T0, LA)).toEqual([]);
    expect(historyDays([], T0, LA)).toEqual([]);
    expect(ids(historyDays([open, gone], T0, LA))).toEqual([[id(2)]]);
  });

  it("olderDaysAreTitledByWeekdayDayAndMonthInEnglish", () => {
    // No zero before a single digit, and no year.
    const items = [
      left("answered", "2026-11-04T20:00:00.000Z", 1),
      left("answered", "2026-10-25T20:00:00.000Z", 2),
      left("answered", "2026-03-01T20:00:00.000Z", 3),
      left("answered", "2025-12-25T20:00:00.000Z", 4),
    ];
    expect(titles(historyDays(items, T0, LA))).toEqual(["Wednesday 4 November", "Sunday 25 October", "Sunday 1 March", "Thursday 25 December"]);
  });

  it("twoDaysWithOneTitleStayTwoDays", () => {
    // Saturday 7 November fell in 2020 as it does in 2026, so the title alone does not tell the days apart; each day's start
    // in the zone given does.
    const items = [left("answered", "2026-11-07T20:00:00.000Z", 1), left("answered", "2020-11-07T20:00:00.000Z", 2)];
    const days = historyDays(items, Date.parse("2026-11-10T20:00:00.000Z"), LA);
    expect(titles(days)).toEqual(["Saturday 7 November", "Saturday 7 November"]);
    expect(ids(days)).toEqual([[id(1)], [id(2)]]);
    expect(starts(days)).toEqual([Date.parse("2026-11-07T08:00:00.000Z"), Date.parse("2020-11-07T08:00:00.000Z")]);
  });

  // Each day is known by its start, midnight in the zone given, whatever the length of the day, so that the history's list
  // keys on it and never on a title.
  it("eachDayIsKnownByItsStart", () => {
    const items = [
      left("answered", LEFT_AT, 1), left("answered", "2026-11-06T21:40:00.000Z", 2),
      left("answered", "2026-11-01T07:30:00.000Z", 3),  // 00:30 PDT on the 1st, the day of 25 hours, which began PDT
    ];
    expect(starts(historyDays(items, T0, LA)))
      .toEqual([Date.parse("2026-11-07T08:00:00.000Z"), Date.parse("2026-11-06T08:00:00.000Z"), Date.parse("2026-11-01T07:00:00.000Z")]);
    // Midnight on the 8th in Tokyo.
    expect(historyDays(items, T0, TOKYO)[0]?.startMs).toBe(Date.parse("2026-11-07T15:00:00.000Z"));
  });

  // The day so far

  it("everyReasonCodeHasItsOneBucket", () => {
    const none = "Today: 0 handled \u00B7 0 answered \u00B7 0 elsewhere \u00B7 0 read";
    const answered = "Today: 1 handled \u00B7 1 answered \u00B7 0 elsewhere \u00B7 0 read";
    const elsewhere = "Today: 1 handled \u00B7 0 answered \u00B7 1 elsewhere \u00B7 0 read";
    const read = "Today: 1 handled \u00B7 0 answered \u00B7 0 elsewhere \u00B7 1 read";
    const lines: [string, string][] = [
      ["answered", answered], ["answered_text", answered], ["answered_chat", answered],
      ["answered_on_discord", elsewhere], ["answered_in_pane", elsewhere], ["superseded", elsewhere],
      ["question_gone", elsewhere], ["session_ended", elsewhere], ["resolved_in_session", elsewhere],
      ["default_applied", elsewhere], ["dropped", elsewhere], ["cleared", elsewhere],
      ["marked_read", read], ["noise", read], ["done_for_now", read],
      // The standing policy's answers are nobody's handling.
      ["policy", none],
      // Handled is the sum of its parts, so a code in no part counts nowhere: the C1.5 codes of an item that left the
      // stream on its way to an outcome, and one a later build adds.
      ["not_sent_restart", none], ["uncertain", none], ["refused", none], ["not_applied", none],
      ["awaiting_confirmation", none], ["a_code_a_later_build_adds", none],
    ];
    for (const [code, expected] of lines) expect(line([left(code, LEFT_AT, 1)]), code).toBe(expected);
  });

  // J82: the Inbox page keeps only what is current, and an item that is no
  // longer so leaves it by itself, under one of three codes the gateway adds:
  // `moved_on` and `nothing_asked` for a question or a chat, `expired` for a
  // notice. Nobody handled such an item, and a first pass may close dozens
  // at once. So each is listed in its day, as every item that left is, and
  // counted in no part of the day's line. `session_ended`, a code from
  // before, counts as it always did.
  it("anItemTheInboxLetGoByItselfIsListedInItsDayAndCountedInNoPart", () => {
    const none = "Today: 0 handled \u00B7 0 answered \u00B7 0 elsewhere \u00B7 0 read";
    for (const code of ["moved_on", "nothing_asked", "expired"]) expect(line([left(code, LEFT_AT, 1)]), code).toBe(none);
    const gone = [left("moved_on", LEFT_AT, 1), left("nothing_asked", LEFT_AT, 2), left("expired", LEFT_AT, 3), left("moved_on", LEFT_AT, 4)];
    expect(line(gone)).toBe(none);
    expect([ids(historyDays(gone, T0, LA)).map((day) => day.length), titles(historyDays(gone, T0, LA))]).toEqual([[4], ["Today"]]);
    // Among what John did handle they change no number.
    const handled = [left("answered", LEFT_AT, 5), left("session_ended", LEFT_AT, 6), left("marked_read", LEFT_AT, 7)];
    expect(line(handled)).toBe("Today: 3 handled \u00B7 1 answered \u00B7 1 elsewhere \u00B7 1 read");
    expect(line([...gone, ...handled])).toBe(line(handled));
    expect(ids(historyDays([...gone, ...handled], T0, LA))[0]).toHaveLength(7);
    // They are no answers of John's, and the history offers nothing on one: a chat let go comes back when its agent next asks.
    expect(recentlyAnswered(gone)).toEqual([]);
    expect(gone.map((one) => historyActions({ ...one, state: one.reason?.code === "expired" ? "cleared" : "resolved_elsewhere" }))).toEqual([[], [], [], []]);
  });

  // Handled is answered + elsewhere + read, as the design's example reads it (63 = 41 + 15 + 7); an item whose code is in
  // no part is listed in its day and counted in none.
  it("handledIsTheSumOfItsParts", () => {
    const items = [
      left("answered", LEFT_AT, 1), left("answered_in_pane", "2026-11-07T21:30:00.000Z", 2),
      left("noise", "2026-11-07T21:20:00.000Z", 3), left("not_sent_restart", "2026-11-07T21:10:00.000Z", 4),
      left("policy", "2026-11-07T21:00:00.000Z", 5),
    ];
    expect(line(items)).toBe("Today: 3 handled \u00B7 1 answered \u00B7 1 elsewhere \u00B7 1 read");
    expect(ids(historyDays(items, T0, LA))).toEqual([[id(1), id(2), id(3), id(4), id(5)]]);
  });

  it("onlyTheLocalDayCounts", () => {
    const items = [
      left("answered", "2026-11-08T07:59:59.999Z", 1),     // the last moment of Saturday in Los Angeles
      left("answered", "2026-11-07T08:00:00.000Z", 2),     // the first
      left("answered", "2026-11-07T07:59:59.999Z", 3),     // the last of Friday
      left("marked_read", "2026-11-08T08:00:00.000Z", 4),  // the first of Sunday: a clock that runs ahead
      left("answered", LEFT_AT, 5, (one) => {                 // no reason, no day
        one.reason = null;
      }),
    ];
    expect(line(items)).toBe("Today: 2 handled \u00B7 2 answered \u00B7 0 elsewhere \u00B7 0 read");
    // In Tokyo it is Sunday the 8th, which began at 15:00Z on the 7th.
    expect(line(items, [], TOKYO)).toBe("Today: 2 handled \u00B7 1 answered \u00B7 0 elsewhere \u00B7 1 read");
  });

  it("theDesignsOwnExampleOfTheLine", () => {
    const items: Item[] = [];
    const elsewhere = ["answered_on_discord", "answered_in_pane", "superseded", "question_gone", "session_ended", "resolved_in_session", "default_applied",
      "dropped", "cleared"];
    const read = ["marked_read", "noise", "done_for_now"];
    for (let n = 0; n < 41; n += 1) items.push(left("answered", "2026-11-07T18:00:00.000Z", n));
    for (let n = 0; n < 15; n += 1) items.push(left(elsewhere[n % elsewhere.length] ?? "", "2026-11-07T19:00:00.000Z", 100 + n));
    for (let n = 0; n < 7; n += 1) items.push(left(read[n % read.length] ?? "", "2026-11-07T20:00:00.000Z", 200 + n));
    // What does not count: the policy's answers, and yesterday's.
    for (let n = 0; n < 5; n += 1) items.push(left("policy", "2026-11-07T21:00:00.000Z", 300 + n));
    for (let n = 0; n < 4; n += 1) items.push(left("answered", "2026-11-06T21:00:00.000Z", 400 + n));
    expect(line(items, [9000, 10600])).toBe("Today: 63 handled \u00B7 41 answered (median 9.8 s) \u00B7 15 elsewhere \u00B7 7 read");
  });

  it("theMedianIsOfTheDurationsInWholeMilliseconds", () => {
    const cases: [number[], string][] = [[[9000], "9.0"], [[9000, 10600], "9.8"], [[10600, 9000, 4000], "9.0"], [[3000, 1000, 2000, 5000, 4000], "3.0"],
      [[4000, 10600, 9000, 10700], "9.8"], [[1000, 1000, 1000, 100000], "1.0"], [[9000, 10699], "9.8"], [[9000, 10700], "9.9"], [[50], "0.1"], [[49], "0.0"],
      [[0], "0.0"], [[125000], "125.0"]];
    for (const [durations, text] of cases) expect(medianSeconds(durations), String(durations)).toBe(text);
    expect(medianSeconds([])).toBeNull();
    // The durations are the device's own log, not read from the items, so the median shows with no item at all.
    for (const [durations, text] of cases)
      expect(line([], durations), String(durations)).toBe("Today: 0 handled \u00B7 0 answered (median " + text + " s) \u00B7 0 elsewhere \u00B7 0 read");
    expect(line([], [])).toBe("Today: 0 handled \u00B7 0 answered \u00B7 0 elsewhere \u00B7 0 read");
  });

  it("theLinesTheHistoryAdds", () => {
    expect(L.today(63, 41, "9.8", 15, 7)).toBe("Today: 63 handled \u00B7 41 answered (median 9.8 s) \u00B7 15 elsewhere \u00B7 7 read");
    expect(L.today(0, 0, null, 0, 0)).toBe("Today: 0 handled \u00B7 0 answered \u00B7 0 elsewhere \u00B7 0 read");
    expect(L.confirmUndoDecision("D-3")).toBe("Confirm: undo decision D-3.");
    expect(L.confirmUndoDecision("D-12")).toBe("Confirm: undo decision D-12.");
    // C11.1's form with C11.6's effect, as hera gives it for a control sent as chat text.
    expect(L.confirmUndoDecision("D-3")).toBe(L.confirmControl("undo decision D-3"));
    expect(undoConfirmation("D-12")).toBe("Confirm: undo decision D-12.");
  });

  // What each item offers

  it("theActionsFollowTheItemsState", () => {
    const cases: [string, string, HistoryAction[]][] = [
      ["marked_read", "marked_read", [MARK_UNREAD]],
      ["marked_read", "noise", [MARK_UNREAD]],
      // hera takes Mark unread only for a marked-read item (not_answerable otherwise), so the rest offer none: a cleared
      // notice resolved itself, and a chat closed for now comes back when its agent writes.
      ["cleared", "cleared", []],
      ["done_for_now", "done_for_now", []],
      ["answered_on_discord", "answered_on_discord", []],
      ["resolved_elsewhere", "answered_in_pane", []],
      ["resolved_elsewhere", "superseded", []],
      ["defaulted", "default_applied", []],
      ["policy", "policy", []],
      ["open", "answered", []],
      ["held", "answered", []],
      ["sending", "answered", []],
      ["uncertain", "uncertain", []],
      ["refused", "refused", []],
      ["not_applied", "not_applied", []],
      ["awaiting_confirmation", "awaiting_confirmation", []],
      // A state this build does not know is not guessed at, whatever the reason says.
      ["archived", "marked_read", []],
      ["archived", "answered", []],
    ];
    for (const [state, code, actions] of cases) {
      const one = left(code, LEFT_AT, 1, (made) => {
        made.state = state;
      });
      expect(historyActions(one), state + ", reason " + code).toEqual(actions);
    }
    // The fix wave's X10 (m9): the undo is offered only for a decision and a steward that the call can be built for
    // (`undoDecision` of net/endpoints.ts throws for any other): none is drawn that could never be sent.
    const led: [string, string, HistoryAction[]][] = [
      ["D-3", "nix-steward", [undo("nix-steward", "D-3")]],
      ["D-999999", "a-steward", [undo("a-steward", "D-999999")]],
      ["D-0", "nix-steward", []],
      ["D-03", "nix-steward", []],
      ["D-1234567", "nix-steward", []],
      ["d-3", "nix-steward", []],
      ["3", "nix-steward", []],
      ["", "nix-steward", []],
      ["D-3", "nix", []],
      ["D-3", "Nix-steward", []],
      ["D-3", "nix steward", []],
      ["D-3", "-steward", []],
      ["D-3", "", []],
    ];
    for (const [decision, steward, actions] of led) {
      const one = left("answered", LEFT_AT, 1, (made) => {
        answerOf(made).decision = decision;
        made.asker.steward = steward;
      });
      expect(historyActions(one), decision + " of " + steward).toEqual(actions);
    }
  });

  // M7: the history offers Chat only where the item's Chat opens a chat, so that it never places a held Chat on a menu or
  // a dialog that is gone: an answered item still carrying `router-chat` or `no-then-chat` offers none.
  it("theHistoryOffersChatOnlyWhereItOpensAChat", () => {
    const cases: [string, boolean][] = [["router-chat", false], ["no-then-chat", false], ["conductor", true], ["discussion", true]];
    for (const [via, offered] of cases) {
      const one = left("answered", LEFT_AT, 1, (made) => {
        made.escapes.chat = { enabled: true, via, reason: null };
      });
      expect(historyActions(one), via).toEqual(offered ? [CHAT] : []);
    }
  });

  // M8: Chat only where the item's Chat opens a chat (`openChat`, `ownChat`), as the stream's row offers it; the sample's
  // answered poll has its Chat disabled, and each case here that offers Chat gives it one enabled via `conductor` (`open`).
  it("anAnsweredItemOffersChatAndAStewardsDecisionItsUndo", () => {
    expect(left("answered", LEFT_AT, 1).escapes.chat?.enabled).toBe(false);
    expect(historyActions(left("answered", LEFT_AT, 1))).toEqual([]);
    expect(historyActions(left("answered", LEFT_AT, 1, (one) => {
      one.escapes.chat = null;
    }))).toEqual([]);
    const open = (code: string, n: number, change: (one: Item) => void = () => undefined): Item => left(code, LEFT_AT, n, (one) => {
      one.escapes.chat = { ...VIA_CONDUCTOR };
      change(one);
    });
    expect(historyActions(open("answered", 1))).toEqual([CHAT]);
    expect(historyActions(open("answered_text", 2))).toEqual([CHAT]);
    expect(historyActions(open("answered", 3, (one) => {
      one.answer = null;
    }))).toEqual([CHAT]);
    // Both the decision and the steward are needed, and the decision's undo needs no chat.
    expect(historyActions(open("answered", 4, (one) => {
      answerOf(one).decision = "D-3";
    }))).toEqual([CHAT]);
    expect(historyActions(open("answered", 5, (one) => {
      one.asker.steward = "nix-steward";
    }))).toEqual([CHAT]);
    const both = (one: Item): void => {
      answerOf(one).decision = "D-3";
      one.asker.steward = "nix-steward";
    };
    expect(historyActions(left("answered", LEFT_AT, 9, both))).toEqual([undo("nix-steward", "D-3")]);
    expect(historyActions(open("answered", 6, both))).toEqual([CHAT, undo("nix-steward", "D-3")]);
    // The steward is the asker's, and a Positron item's withheld form keeps both.
    const other = (one: Item): void => {
      both(one);
      answerOf(one).decision = "D-7";
      one.native.steward = "ingest-steward";
    };
    expect(historyActions(open("answered", 7, other))).toEqual([CHAT, undo("nix-steward", "D-7")]);
    const withheld = withheldForm(open("answered", 8, both));
    expect(withheld.withheld).toBe(true);
    expect(historyActions(withheld)).toEqual([CHAT, undo("nix-steward", "D-3")]);
  });

  // The Swift's own order put the lesser id first of two that left together;
  // Recently Answered reads in the history's order, hera's (C3.2).
  // John's Auto-approve (2026-12-03; C8.22): what hera approved by herself closes under the code `answered`, as his own
  // answers do, but its answer is hers, `by` `policy`, on an item that is no form. It is listed in its day under her
  // words, and is none of his answers: the day's line counts it nowhere, and Recently Answered leaves it out. The
  // review of a form that the gateway submits is `by` `policy` too, and is his: it is a form, and submits his own taps.
  it("whatHeraApprovedByHerselfIsListedInItsDayAndIsNoneOfHisAnswers", () => {
    const text = "Auto-approved 1 \u00B7 14:02";
    const byPolicy = (n: number, form: Item["form"]): Item => left("answered", "2026-11-07T21:5" + String(n) + ":00.000Z", n, (one) => {
      one.reason = { code: "answered", text, at: one.reason!.at };
      one.form = form;
      Object.assign(answerOf(one), { answer_id: null, by: "policy", device_id: null, via: null, path: null, hold_id: null, due_at: null });
    });
    const approved = byPolicy(1, null), submitted = byPolicy(2, { step: 3, steps: 3, review: true }), his = left("answered", "2026-11-07T21:53:00.000Z", 3);
    expect([autoApproved(approved), autoApproved(submitted), autoApproved(his), autoApproved(left("policy", LEFT_AT, 4)),
      autoApproved(left("answered", LEFT_AT, 5, (one) => { one.answer = null; }))]).toEqual([true, false, false, false, false]);
    const items = [approved, submitted, his];
    expect(ids(historyDays(items, T0, LA))).toEqual([[his.id, submitted.id, approved.id]]);
    expect(line(items)).toBe("Today: 2 handled \u00B7 2 answered \u00B7 0 elsewhere \u00B7 0 read");
    expect(line([approved])).toBe("Today: 0 handled \u00B7 0 answered \u00B7 0 elsewhere \u00B7 0 read");
    expect(recentlyAnswered(items).map((one) => one.id)).toEqual([his.id, submitted.id]);
    // What Read offers on it is what it offers on any answered item.
    expect(historyActions(approved)).toEqual(historyActions(his));
  });

  it("recentlyAnsweredKeepsJohnsOwnAnswersNewestFirst", () => {
    const items = [
      left("answered", LEFT_AT, 1),
      left("answered", LEFT_AT, 0),  // the moment of the first: by id, so after it
      left("answered_text", "2026-11-07T21:50:00.000Z", 2),
      left("answered", "2026-10-12T20:00:00.000Z", 7),  // weeks ago: still an answer, and last
      left("answered_on_discord", "2026-11-07T21:55:00.000Z", 3),
      left("answered_in_pane", "2026-11-07T21:56:00.000Z", 4),
      left("marked_read", "2026-11-07T21:57:00.000Z", 5),
      left("default_applied", "2026-11-07T21:58:00.000Z", 6),
      left("policy", "2026-11-07T21:59:00.000Z", 8),
      left("answered", "2026-11-07T22:00:00.000Z", 9, (one) => {
        one.reason = null;
      }),
    ];
    expect(recentlyAnswered(items).map((one) => one.id)).toEqual([id(2), id(1), id(0), id(7)]);
    expect(recentlyAnswered([...items].reverse()).map((one) => one.id)).toEqual([id(2), id(1), id(0), id(7)]);
    expect(recentlyAnswered(items)[0]).toBe(items[2]);
    expect(recentlyAnswered([])).toEqual([]);
  });

  // Notices

  it("aBatchTakesOneToTwoHundredNoticesAndNothingElse", () => {
    const notice = STREAM.find((one) => one.kind === "notice");
    if (notice === undefined) throw new Error("the sample has no notice");
    const notices = (count: number): Item[] => Array.from({ length: count }, (_, n) => ({ ...notice, id: "page:" + n.toString(16).padStart(32, "0") }));
    expect(MOST_IN_A_BATCH).toBe(200);
    expect(canBatch([])).toBe(false);
    expect([canBatch(notices(1)), canBatch(notices(199)), canBatch(notices(200))]).toEqual([true, true, true]);
    expect(canBatch(notices(201))).toBe(false);
    for (const kind of ["poll", "yesno", "chat", "survey"]) {
      const other: Item = { ...notice, kind };
      expect(canBatch([other]), kind + " alone").toBe(false);
      expect(canBatch([other, ...notices(3)]), kind + " first").toBe(false);
      expect(canBatch([...notices(3), other]), kind + " last").toBe(false);
      expect(canBatch([...notices(3), other, ...notices(3)]), kind + " between").toBe(false);
    }
    // The notice screen's primary button reads the item screen's Next, from its one source.
    expect(L.next).toBe("Next");
  });

  // The words of the history's and the batch's screens, each a member of the lines.
  it("theHistoryAndBatchScreensOwnWordsReadAsWritten", () => {
    expect(L.select).toBe("Select");
    expect(L.recentlyAnswered).toBe("Recently Answered");
    expect(L.markUnread).toBe("Mark unread");
    expect(L.undoDecision("D-3")).toBe("Undo D-3");
    // The confirmation that comes before it is the history's.
    expect(undoConfirmation("D-3")).toBe("Confirm: undo decision D-3.");
  });

  // `history-actions`, the sample the history's tests of the screen run on: the answered poll of `stream-basic`, a steward's
  // question answered with its decision `D-3`, a notice marked read, and a notice reported as noise the day before. Each
  // offers what the history gives its state, and the day's line counts those of today.
  it("theHistoryActionsFixtureHasAnItemForEachActionTheHistoryOffers", async () => {
    const items = ["answered", "history-decision", "history-read", "history-noise"].map((name) => decodeItem(parseJson(fixture(name))));
    expect(items.map((one) => one.id))
      .toEqual(["qna:e1e2e3e4e5e6", "stq:nix-steward:nix-3", "page:8899aabbccddeeff0011223344556677", "page:ccddeeff00112233445566778899aabb"]);
    // The answered poll's chat escape is disabled, so it offers no Chat (M8).
    expect(items.map(historyActions)).toEqual([[], [CHAT, undo("nix-steward", "D-3")], [MARK_UNREAD], [MARK_UNREAD]]);
    const days = historyDays(items, T0, LA);
    expect(titles(days)).toEqual(["Today", "Yesterday"]);
    expect(ids(days).map((day) => day.length)).toEqual([3, 1]);
    expect(days.flatMap((day) => day.items).map((one) => one.reason?.text))
      .toEqual(["Answered 2 \u00B7 9 s", "Answered A \u00B7 D-3", "Marked read", "Noise"]);
    expect(recentlyAnswered(items).map((one) => one.id)).toEqual(["qna:e1e2e3e4e5e6", "stq:nix-steward:nix-3"]);
    expect(line(items)).toBe("Today: 3 handled \u00B7 2 answered \u00B7 0 elsewhere \u00B7 1 read");
    // None of the four is in the stream.
    expect(items.map((one) => one.stream)).toEqual([null, null, null, null]);
    // C5.1: each carries the digest of what it shows.
    for (const one of items) expect(await digestOfItem(one), one.id).toBe(one.display_digest);
  });
});

describe("DialogWireContractTests.swift", () => {
  // C1.5: `answered_chat` is John's own answer, as `answered_text` is.
  it("answeredChatIsAnAnswerInTheHistory", () => {
    const rows: [string, string, string][] = [["answered_text", "Answered (text)", "qna:aaaaaaaaaaaa"], ["answered_chat", "Continued in the chat", "qna:bbbbbbbbbbbb"]];
    const items = rows.map(([code, text, made]) => sample(POLL, { id: made, stream: null, state: "answered", reason: { code, text, at: formatWireTime(T0) } }));
    expect(recentlyAnswered(items)).toHaveLength(2);
    expect(todayLine(items, [], T0, LA)).toContain("2 answered");
  });
});

describe("the history's order and a day's start", () => {
  it("tiesComeByIdTheGreaterFirstAsHeraPagesThem", () => {       // C3.2; Swift's own order put the lesser id first
    const same = "2026-11-07T21:00:00.000Z";
    const days = historyDays([at("qna:00000000000a", "answered", same), at("qna:00000000000c", "answered", same), at("qna:00000000000b", "answered", same)], T0, LA);
    expect(days[0]!.items.map((i) => i.id)).toEqual(["qna:00000000000c", "qna:00000000000b", "qna:00000000000a"]);
  });

  it("theOrderIsNewestFirstThenTheGreaterIdAndAnItemWithNoMomentLast", () => {
    const newer = left("answered", "2026-11-07T21:00:00.001Z", 1), older = left("answered", "2026-11-07T21:00:00.000Z", 2);
    const twin = left("answered", "2026-11-07T21:00:00.000Z", 3);
    expect(historyOrder(newer, older)).toBeLessThan(0);
    expect(historyOrder(older, newer)).toBeGreaterThan(0);
    expect(historyOrder(twin, older)).toBeLessThan(0);
    expect(historyOrder(older, twin)).toBeGreaterThan(0);
    expect(historyOrder(older, older)).toBe(0);
    // An item that never left the stream, and one whose moment cannot be read, come after every item that has one.
    const open = left("answered", LEFT_AT, 9, (one) => {
      one.reason = null;
    });
    const spoiled = left("answered", "2026-02-30T00:00:00.000Z", 8);
    expect([open, older, spoiled, newer, twin].sort(historyOrder).map((one) => one.id)).toEqual([id(1), id(3), id(2), id(9), id(8)]);
  });

  it("anItemWhoseMomentCannotBeReadHasNoDayAndIsCountedNowhere", () => {
    const spoiled = left("answered", "2026-02-30T00:00:00.000Z", 1), gone = left("answered", LEFT_AT, 2);
    expect(ids(historyDays([spoiled, gone], T0, LA))).toEqual([[id(2)]]);
    expect(line([spoiled, gone])).toBe("Today: 1 handled \u00B7 1 answered \u00B7 0 elsewhere \u00B7 0 read");
    expect(recentlyAnswered([spoiled, gone]).map((one) => one.id)).toEqual([id(2)]);
  });

  it("aDaysStartIsTheFirstMomentOfTheZonesOwnDay", () => {
    expect(dayStartMs(T0, LA)).toBe(Date.parse("2026-11-07T08:00:00.000Z"));
    expect(dayStartMs(T0, TOKYO)).toBe(Date.parse("2026-11-07T15:00:00.000Z"));
    expect(dayStartMs(T0, "UTC")).toBe(Date.parse("2026-11-07T00:00:00.000Z"));
    // A day's first moment is its own start, and its last moment's too.
    expect(dayStartMs(Date.parse("2026-11-07T08:00:00.000Z"), LA)).toBe(Date.parse("2026-11-07T08:00:00.000Z"));
    expect(dayStartMs(Date.parse("2026-11-08T07:59:59.999Z"), LA)).toBe(Date.parse("2026-11-07T08:00:00.000Z"));
    expect(dayStartMs(Date.parse("2026-11-07T07:59:59.999Z"), LA)).toBe(Date.parse("2026-11-06T08:00:00.000Z"));
    // The day of 25 hours from its last hour, and the day of 23 from its last.
    expect(dayStartMs(Date.parse("2026-11-02T07:59:59.999Z"), LA)).toBe(Date.parse("2026-11-01T07:00:00.000Z"));
    expect(dayStartMs(Date.parse("2026-03-09T06:59:59.999Z"), LA)).toBe(Date.parse("2026-03-08T08:00:00.000Z"));
  });

  // Havana's clocks change at midnight. On 8 March 2026 they go from 00:00 to
  // 01:00, so that day has no midnight and begins at 01:00, 05:00Z. On 1
  // November they go from 01:00 back to 00:00, so that day has two midnights,
  // and begins at the first, 04:00Z.
  it("aDayWhoseMidnightTheClocksSkipOrRepeatBeginsAtItsFirstMoment", () => {
    const havana = "America/Havana";
    expect(dayStartMs(Date.parse("2026-03-08T20:00:00.000Z"), havana)).toBe(Date.parse("2026-03-08T05:00:00.000Z"));
    expect(dayStartMs(Date.parse("2026-03-08T04:59:59.999Z"), havana)).toBe(Date.parse("2026-03-07T05:00:00.000Z"));
    expect(dayStartMs(Date.parse("2026-11-01T20:00:00.000Z"), havana)).toBe(Date.parse("2026-11-01T04:00:00.000Z"));
    expect(dayStartMs(Date.parse("2026-11-01T05:00:00.000Z"), havana)).toBe(Date.parse("2026-11-01T04:00:00.000Z"));
    const days = historyDays([left("answered", "2026-11-01T05:30:00.000Z", 1), left("answered", "2026-11-01T04:30:00.000Z", 2)], Date.parse("2026-11-02T06:00:00.000Z"), havana);
    expect(titles(days)).toEqual(["Yesterday"]);
    expect(starts(days)).toEqual([Date.parse("2026-11-01T04:00:00.000Z")]);
  });

  it("aChatThatWasAnsweredOffersItsOwnChat", () => {
    const chat = left("answered", LEFT_AT, 1, (one) => {
      one.kind = "chat";
      one.escapes.chat = { enabled: true, via: null, reason: null };
    });
    expect(historyActions(chat)).toEqual([CHAT]);
  });

  // W7's Task 27 (left open by W3's list, and placed by the parity plan): the
  // History's rows of a chat. A chat put down with Done for now, and a
  // question answered with No, then chat, each leave the stream with a
  // reason whose text hera composes, the time and the key in it
  // (gateway/agent_inbox/vocab.py: `Done for now {time}`, `Answered {key},
  // then chat`). The row reads that text as it was sent: the client composes
  // no word of it, and reads no time and no key out of it. Its browser case
  // is the parity plan's Task 40.
  it("aChatsRowsReadHerasReasonAsSent", () => {
    const done = left("done_for_now", "2026-11-07T22:05:00.000Z", 1, (one) => {
      one.kind = "chat";
      one.state = "read";
      one.reason = { code: "done_for_now", text: "Done for now 14:05", at: "2026-11-07T22:05:00.000Z" };
    });
    const thenChat = left("answered_chat", LEFT_AT, 2, (one) => {
      one.reason = { code: "answered_chat", text: "Answered 3, then chat", at: LEFT_AT };
    });
    const days = historyDays([thenChat, done], T0, LA);
    // Both are of today, the chat put down at 14:05 before the question answered at 13:40; each row's reason is hera's text, whole.
    expect([titles(days), ids(days)]).toEqual([["Today"], [[id(1), id(2)]]]);
    const rows = days.flatMap((day) => day.items.map((one) => historyRow(one, T0, LA)));
    expect(rows.map((row) => [row.kindLabel, row.reason])).toEqual([["CHAT", "Done for now 14:05"], ["POLL", "Answered 3, then chat"]]);
    // The text is shown as sent whatever the clock and the zone of the page: hera's time in it is not read again.
    expect(historyRow(done, T0 + 86_400_000, TOKYO).reason).toBe("Done for now 14:05");
    // Whatever it reads, it is the reason's code that places it: a chat put down is read, and No, then chat is John's own answer.
    expect(line([done, thenChat])).toBe("Today: 2 handled \u00B7 1 answered \u00B7 0 elsewhere \u00B7 1 read");
    expect(recentlyAnswered([done, thenChat]).map((one) => one.id)).toEqual([id(2)]);
    // A Positron chat's row keeps hera's reason too, which is no text of the session's (C1.6), under the withheld title.
    const withheld = historyRow(withheldForm({ ...done, positron: true }), T0, LA);
    expect([withheld.title, withheld.reason]).toEqual([L.positronItem, "Done for now 14:05"]);
  });
});
