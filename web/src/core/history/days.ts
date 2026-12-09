// The read history (S5.4): the items that left the stream, grouped by day,
// the one line for the day so far, and what is offered on each item.
// History.swift, carried.
//
// hera decides what left the stream and why, in the item's `state` (C1.4)
// and `reason` (C1.5), and the history reads both as they stand. An item with
// no `reason`, or with one whose `at` names no moment, has no day: it is left
// out of the days, of the day's line and of Recently Answered. A day is a day
// of the clock in the time zone given, counted in the Gregorian calendar
// whatever calendar the browser is set to.
//
// Nothing here is kept: the history is memory only (7.3), and these are
// plain functions of the items handed in.
import { answerKey, answerLabel } from "../item/several";
import { chatAction } from "../item/escapeAction";
import * as L from "../lines";
import { isDecision, isStewardName } from "../wire/ids";
import type { Item } from "../wire/item";
import { parseWireTime } from "../wire/time";

// One day of the history: the items that left the stream on that day, newest first.
export interface HistoryDay {
  // The day's start, its first moment in the time zone the days were drawn
  // in: what tells two days apart, since two can share a title, as Saturday
  // 7 November in 2020 and in 2026 do. A list keys on it, never on the title.
  startMs: number;
  // `Today`, `Yesterday`, else the day as `Thursday 5 November`.
  title: string;
  items: Item[];
}

// What the history offers on an item (S5.4).
// - markUnread: puts the item back in the unread stream.
// - chat: Chat, to send a correction: an answered question cannot be unanswered.
// - undoDecision: `D-n undo` of a steward's decision, which goes once John
//   has confirmed it (`undoConfirmation`). `steward` is the steward's name
//   and `decision` its `D-n`.
export type HistoryAction = { type: "markUnread" } | { type: "chat" } | { type: "undoDecision"; steward: string; decision: string };

// What John answered himself, in the app or from a notification (C1.5).
const ANSWERED: ReadonlySet<string> = new Set(["answered", "answered_text", "answered_chat"]);

// Whether `item` left the stream by an answer: his own, in the app or from a
// notification, or an approval of hera's own (`autoApproved`), which closes
// under the same code. What the decision log lists (history/decisions.ts).
export function decided(item: Item): boolean {
  return item.reason !== null && ANSWERED.has(item.reason.code);
}

// Whether hera approved `item` by herself (C8.22; John's Auto-approve of
// 2026-12-03): its answer is hers, `by` `policy`, and it is no form. Such an
// item closes under the code `answered`, as his own answers do, with her
// text `Auto-approved {key} \u00B7 {time}`, which its row of Read shows as it
// was sent; but no answer of his is in it, so it is none of the answers the
// day's line counts and none of Recently Answered. The review of a form that
// the gateway submits is `by` `policy` too, and is his: it submits what his
// own taps chose, and is a form.
export function autoApproved(item: Item): boolean {
  return item.answer !== null && item.answer.by === "policy" && item.form === null;
}

// hera's line `served` of `item` as the page says it, on the item's row of
// Read and in the bar of its own screen alike. Where an answer of one option
// closed the item her text names that option by its key, `Answered 1 \u00B7
// 9 s` for his own answer from the app and `Auto-approved 1 \u00B7 14:02` for an
// approval of her own (`autoApproved`), and the page names it by its label
// where it holds that option's label: `Answered: Cancel \u00B7 9 s`,
// `Auto-approved: Approve \u00B7 14:02` (`L.answeredSaid`, `L.autoApprovedSaid`;
// the lead's word of 2026-12-04: a key tells John nothing of what was
// answered). The page holds the label for an item hera serves whole, as she
// serves a closed personal item; it holds none for a Positron item, whose
// snapshot is withheld (C1.6), nor for an option she served with no label,
// and the line is then hers as sent. So it is for an answer in his own
// words, which took no option, and for a form: a step's answer and the
// review that submits them are no one option's of the item as it closed.
export function answerSaid(item: Item, served: string): string {
  // An answer of several options is named in her line by its keys, joined, and here by their labels, joined, in that place
  // (item/several.ts; CC-179): where the page holds every one of them, as for one option's.
  const answer = item.answer, key = answer === null ? null : answerKey(answer);
  if (answer === null || key === null || item.form !== null) return served;
  const label = answerLabel(item, answer);
  if (answer.by === "policy") return L.autoApprovedSaid(served, key, label);
  return answer.text === null ? L.answeredSaid(served, key, label) : served;
}

// What resolved elsewhere or by itself: the question or the notice no longer
// needed John (C1.5). The codes of an item the Inbox let go as no longer
// current (J82: `moved_on`, `nothing_asked`, `expired`) are not among them
// (todayLine).
const ELSEWHERE: ReadonlySet<string> = new Set(["answered_on_discord", "answered_in_pane", "superseded", "question_gone", "session_ended", "resolved_in_session",
  "default_applied", "dropped", "cleared"]);
// What John set aside without answering: a read, a report of noise, or a chat closed for now (C1.5).
const READ: ReadonlySet<string> = new Set(["marked_read", "noise", "done_for_now"]);

// The order

// When `item` left the stream, by its `reason.at`; null for an item that has no reason, or one whose `at` names no moment.
function leftAtMs(item: Item): number | null {
  return item.reason === null ? null : parseWireTime(item.reason.at);
}

// The history's order of two items, of which `a` left at `aMs` and `b` at `bMs`.
function order(a: Item, aMs: number | null, b: Item, bMs: number | null): number {
  if (aMs !== bMs) {
    if (aMs === null) return 1;
    if (bMs === null) return -1;
    return bMs - aMs;
  }
  return L.byCodeUnit(b.id, a.id);
}

// The history's order, as hera pages it (C3.2): the newest `reason.at`
// first, and of two items that left at the same moment the one with the
// greater id first. An item that has no moment comes after every item that
// has one.
export function historyOrder(a: Item, b: Item): number {
  return order(a, leftAtMs(a), b, leftAtMs(b));
}

// The items that left the stream at a moment, each with it, in the history's order.
function newestFirst(items: readonly Item[]): { item: Item; atMs: number }[] {
  const left: { item: Item; atMs: number }[] = [];
  for (const item of items) {
    const atMs = leftAtMs(item);
    if (atMs !== null) left.push({ item, atMs });
  }
  return left.sort((a, b) => order(a.item, a.atMs, b.item, b.atMs));
}

// The days

// The calendar day of a time zone that a moment falls on, as one number: 20261107 for 7 November 2026.
type DayOf = (millis: number) => number;

// The reader of `timeZone`'s days: the zone's own year, month and day of a moment, in the Gregorian calendar.
function dayReader(timeZone: string): DayOf {
  const format = new Intl.DateTimeFormat("en-US", { timeZone, calendar: "gregory", year: "numeric", month: "numeric", day: "numeric" });
  return (millis) => {
    let day = 0;
    for (const part of format.formatToParts(millis)) {
      if (part.type === "year") day += Number(part.value) * 10_000;
      else if (part.type === "month") day += Number(part.value) * 100;
      else if (part.type === "day") day += Number(part.value);
    }
    return day;
  };
}

// How far back the search for a day's start looks: further than any day is
// long. It is the search's reach and no day's length: a day is as long as
// its zone makes it.
const SEARCH_BACK_MS = 48 * 3_600_000;

// The first moment of the day that `atMs` falls on, by `dayOf`: the earliest
// moment since which every moment up to `atMs` reads as that day. It is
// found by asking the zone for the day of one moment after another, halving
// the span between a moment of an earlier day and a moment of this one, so
// that a day of 23 or 25 hours, one whose midnight the clocks skip and one
// whose midnight comes twice each begin where the zone says.
function startOf(atMs: number, dayOf: DayOf): number {
  const day = dayOf(atMs);
  let before = atMs - SEARCH_BACK_MS, within = atMs;
  while (within - before > 1) {
    const middle = before + Math.floor((within - before) / 2);
    if (dayOf(middle) === day) within = middle;
    else before = middle;
  }
  return within;
}

// The start of the local day that `atMs` falls on in `timeZone`: its first
// moment, midnight where the day has one.
export function dayStartMs(atMs: number, timeZone: string): number {
  return startOf(atMs, dayReader(timeZone));
}

// The items grouped by the local day of their `reason.at` in `timeZone`, the
// newest day first, each known by its start and titled `Today`, `Yesterday`
// or else by its date, with its items in the history's order.
//
// `Yesterday` is the day that holds the moment one second before today's
// start, so a day of 23 or 25 hours, where the clocks change, is one day.
export function historyDays(items: readonly Item[], nowMs: number, timeZone: string): HistoryDay[] {
  const dayOf = dayReader(timeZone);
  const today = dayOf(nowMs), yesterday = dayOf(startOf(nowMs, dayOf) - 1000);

  // The items come newest first, so the items of one day follow one another.
  const groups: { day: number; atMs: number; items: Item[] }[] = [];
  for (const { item, atMs } of newestFirst(items)) {
    const day = dayOf(atMs), last = groups[groups.length - 1];
    if (last !== undefined && last.day === day) last.items.push(item);
    else groups.push({ day, atMs, items: [item] });
  }
  return groups.map((group) => {
    const startMs = startOf(group.atMs, dayOf);
    const title = group.day === today ? L.dayToday : group.day === yesterday ? L.dayYesterday : L.dayOf(startMs, timeZone);
    return { startMs, title, items: group.items };
  });
}

// The day so far

// The median of `durationsMs` in seconds, with one decimal, `9.8`; null when
// there are none.
//
// It works in whole milliseconds, so that a median exactly between two
// tenths, 9,850 ms, rounds up to `9.9` as it reads, whatever a binary
// fraction would give.
export function medianSeconds(durationsMs: readonly number[]): string | null {
  if (durationsMs.length === 0) return null;
  const sorted = [...durationsMs].sort((a, b) => a - b), middle = Math.floor(sorted.length / 2);
  const upper = sorted[middle] ?? 0;
  // Twice the median, so that the mean of an even count's two middle values stays a whole number.
  const twice = sorted.length % 2 === 0 ? (sorted[middle - 1] ?? 0) + upper : 2 * upper;
  // A tenth of a second is 100 ms, which is 200 in twice-median units.
  // Adding half a tenth, 100, before the whole division rounds a half up.
  const tenths = Math.floor((twice + 100) / 200);
  return (tenths / 10).toFixed(1);
}

// The history's first line, the day so far (S5.4), as the line `today` of
// lines.ts composes it from these counts. It counts the items that left the
// stream today, the local day `nowMs` is in, by their `reason.at`.
//
// - answered: reasons `answered`, `answered_text` and `answered_chat`;
// - elsewhere: `answered_on_discord`, `answered_in_pane`, `superseded`,
//   `question_gone`, `session_ended`, `resolved_in_session`,
//   `default_applied`, `dropped` and `cleared`;
// - read: `marked_read`, `noise` and `done_for_now`;
// - handled: their sum, as the design's example reads it, 63 = 41 + 15 + 7.
//   An item whose reason is in none of the three, such as `policy`, which
//   the standing policy answered, a code of an item on its way to an outcome
//   (`not_sent_restart`, `uncertain`, `refused`, `not_applied`,
//   `awaiting_confirmation`), or one a later build adds, is listed in its
//   day and counted in none. So is an item hera approved by herself
//   (`autoApproved`), whose code is `answered`: he answered nothing, and a
//   morning of approvals she made must not read as his day's work, nor
//   move his median.

// - So are the three codes of an item the Inbox let go by itself, since it
//   was no longer current (J82): `moved_on` (`Session moved on`) and
//   `nothing_asked` (`Nothing asked`), under which a question or a chat
//   leaves, and `expired` (`Expired {time}`), a notice's. Nobody handled
//   such an item, and the gateway's first pass may close dozens at once,
//   which must not read as a day's work: they are left out of ELSEWHERE on
//   purpose, listed in their day under hera's words and counted nowhere.
//   `session_ended` is counted elsewhere as it was before J82, whichever
//   rule of hera's closed the item: the code alone does not say.
//
// `answerDurationsMs` is the device's own log of what today's answers took
// (`TimingLog.todayAnswerDurationsMs`), and is not taken from `items`. With
// no durations the median's parenthesis is left out.
export function todayLine(items: readonly Item[], answerDurationsMs: readonly number[], nowMs: number, timeZone: string): string {
  const dayOf = dayReader(timeZone), today = dayOf(nowMs);
  let answered = 0, elsewhere = 0, read = 0;
  for (const item of items) {
    const atMs = leftAtMs(item), code = item.reason?.code;
    if (atMs === null || code === undefined || dayOf(atMs) !== today) continue;
    if (autoApproved(item)) continue;
    if (ANSWERED.has(code)) answered += 1;
    else if (ELSEWHERE.has(code)) elsewhere += 1;
    else if (READ.has(code)) read += 1;
  }
  return L.today(answered + elsewhere + read, answered, medianSeconds(answerDurationsMs), elsewhere, read);
}

// What each item offers

// What the history offers on `item`, by its `state` (S5.4, C1.4):
// - `marked_read`, whatever its reason: Mark unread, which hera takes only
//   for an item in that state;
// - `answered`: Chat, to send a correction, where the item's Chat opens a
//   chat (`chatAction` is `openChat` or `ownChat`), as the stream's row
//   offers it, never a held Chat on a menu or a dialog that is gone and never
//   No, then chat; and then, when the answer led to a steward's decision
//   (`answer.decision` and `asker.steward` are both set, and each is in the
//   form its call can be built for, `isDecision` and `isStewardName`: hera's
//   `decision` is kept as any string, and `undoDecision` of net/endpoints.ts
//   throws for another, so that an undo drawn for one could never be sent),
//   `D-n undo`, which goes after `undoConfirmation`;
// - any other state: nothing. A `cleared` notice resolved itself and C1.4
//   gives it no way back to open; a state this build does not know is not
//   guessed at.
export function historyActions(item: Item): HistoryAction[] {
  if (item.state === "marked_read") return [{ type: "markUnread" }];
  if (item.state !== "answered") return [];
  const chat = chatAction(item);
  const actions: HistoryAction[] = chat === "openChat" || chat === "ownChat" ? [{ type: "chat" }] : [];
  const steward = item.asker.steward, decision = item.answer?.decision ?? null;
  if (steward !== null && decision !== null && isStewardName(steward) && isDecision(decision)) actions.push({ type: "undoDecision", steward, decision });
  return actions;
}

// Recently Answered, the history's untimed alternative to the undo strip
// (S5.4): the items whose reason is `answered`, `answered_text` or
// `answered_chat`, in the history's order, with no limit of age.
export function recentlyAnswered(items: readonly Item[]): Item[] {
  return newestFirst(items).map((left) => left.item).filter((item) => item.reason !== null && ANSWERED.has(item.reason.code) && !autoApproved(item));
}

// The question asked before `D-n undo` of a steward's decision goes (S5.4, C11.6): `Confirm: undo decision D-3.`
export function undoConfirmation(decision: string): string {
  return L.confirmUndoDecision(decision);
}
