// What a stream row shows of an item (S5.2), and what a screen reader reads
// for it. RowPresentation.swift, carried.
//
// It takes the item as it stands. For a Positron item that is the copy held
// in memory when there is one, else the stored snapshot, whose text set is
// withheld (C1.6): the row then reads `POLL`, `Positron item`, the host and
// the age, and no line.
import { askSpoken, askTag, changedInThePane, checkMark, deadlineMark, formStep, gatewayTitle, hm, kindSpoken, kindTag, needsPaneMark, notAppliedMark, notSent, positronItem, queuedMark,
  rereadMark, riskSpoken, rowSpoken, severalMark, stillOpenMark, timeSensitiveMark, typedMark, waitingOnAgent } from "../lines";
import { underQuestion } from "../chat/underQuestion";
import { notDelivered } from "../item/notDelivered";
import { asksForWords, takesWords } from "../item/replyText";
import { takesSeveral } from "../item/several";
import { answersWhole, rowItem } from "../item/wholeForm";
import { hasUnknownValues } from "../wire/item";
import type { Item } from "../wire/item";
import { parseWireTime } from "../wire/time";
import { ageShort, ageSpoken } from "./ages";
import type { LocalState } from "./local";

// A mark a row carries beyond its title and ask (S5.2, C1.2). Each is a few
// words, never a colour alone, so it survives grey-scale and a screen reader;
// the row's `!` and its dimming are not marks.
//
// - deadline: when the asker acts alone: its own `17:00Z` cell, else the
//   deadline as C11.0's {time}.
// - timeSensitive.
// - check: an answer that may not have landed (the state `uncertain`).
// - notApplied: a default won before John's answer (the state `not_applied`).
// - stillOpen: a steward's 4-hour re-page.
// - step: the item is a form, a call of several questions answered one at a
//   time (C1.2's Form, C8.18), and this is the step it asks, in the words
//   the item's own screen says it in (`formStep`).
// - reread: the question was read again at this {time}.
// - queued: an answer waiting in the outbox (S9.5), the device's own mark.
// - needsPane: the item cannot be answered here: its `marks.needs_pane` is
//   set, or it holds a value this build does not know.
// - typed: the item is a question that only his words answer, which hera
//   types for him (`takesWords` of item/replyText.ts; J189, CC-166).
export type RowMark = { kind: "step"; text: string } | { kind: "deadline"; when: string } | { kind: "timeSensitive" } | { kind: "check" } | { kind: "notApplied" }
  | { kind: "stillOpen" } | { kind: "reread"; time: string } | { kind: "queued" } | { kind: "needsPane" } | { kind: "typed" } | { kind: "several" };

// The words the row shows for a mark and a screen reader reads.
export function markText(mark: RowMark): string {
  switch (mark.kind) {
    case "step": return mark.text;
    case "deadline": return deadlineMark(mark.when);
    case "timeSensitive": return timeSensitiveMark;
    case "check": return checkMark;
    case "notApplied": return notAppliedMark;
    case "stillOpen": return stillOpenMark;
    case "reread": return rereadMark(mark.time);
    case "queued": return queuedMark;
    case "needsPane": return needsPaneMark;
    case "typed": return typedMark;
    case "several": return severalMark;
  }
}

export interface RowPresentation {
  // The kind's tag: `POLL`, `YES/NO`, `CHAT`, `NOTICE`, and a kind this build does not know, uppercased; and `ASK` for a session's
  // question that lists no option, which is a poll by its kind and no poll to him (lines.ts, `askTag`; J236, CC-197).
  kindLabel: string;
  // The `!` beside the kind: the item's `risk.level` is not routine, a level this build does not know included.
  bang: boolean;
  // The asker's title as the gateway sent it; `Positron item` while a Positron
  // item's text is withheld; `gateway` for the gateway's own notices, which
  // have none (C1.2).
  title: string;
  host: string;
  // `now`, `11m`, `3h` or `2d`.
  age: string;
  // What the row says under its title: the ask; for a risky or protected item
  // that has one, the command, whole, so that a view that cuts the tail keeps
  // its start. Either without its lines that are empty or of white space
  // alone, so that a row never draws an empty line. null while the text is
  // withheld, for a chat with no open question, and for a text of nothing but
  // such lines.
  line: string | null;
  marks: RowMark[];
  // An answer of his to the item did not go, and he has neither opened nor
  // answered it since (the device's `returned`; the lead's ruling of
  // 2026-12-05 on John's word of that day, that a press either becomes an
  // answer or the page tells him plainly that it did not). The strip's line
  // of it goes at his next act; the row that came back says `Not sent` for
  // as long as that holds, so that he does not take it for a row he has
  // dealt with. It is no mark of the marks' line: it stands in the row's
  // first line, which every row has, so that its coming and its going make
  // the row no taller and no other row (stable.ts, `shapeOf`).
  notSent: boolean;
  // Why the row is back, of a question whose answer was not delivered (item/notDelivered.ts; CC-167): hera's line and what
  // he had answered, as one line under the row's own; null for every other row.
  notDelivered: string | null;
  // Why the row is dimmed, in the words it shows: `waiting on agent`, or `Changed in the pane: re-reading`.
  dimmed: string | null;
  // True until John opens the item (S5.2).
  unopened: boolean;
  accessibilityLabel: string;
}

// The title of `item`'s screen, its pager's or its chat's: the row's title,
// but `Positron item` for any Positron item, its text fetched or not, since a
// screen's title goes where C1.6 never lets Positron text reach (the page's
// title, the history, the browser's own lists of tabs and windows). The asker
// shows in the screen's content instead.
export function navigationTitle(item: Item): string {
  return item.positron ? positronItem : item.asker.title ?? gatewayTitle;
}

// Every line break of Unicode's, CR LF as one: the one expression of it, for
// the lines a row draws (withoutBlankLines) and for a text's first line
// (firstLine).
const LINE_BREAK = /\r\n|[\n\v\f\r\u0085\u2028\u2029]/g;

// `text` up to its first line break, the break left out. What stands before
// it is kept as it is. An option's description is drawn by its first line
// (answerBar.ts).
export function firstLine(text: string): string {
  // A search begins at the text's start whatever the expression last matched.
  const end = text.search(LINE_BREAK);
  return end === -1 ? text : text.slice(0, end);
}

// A line that is empty or of white space alone.
const BLANK = /^\p{White_Space}*$/u;

// `text` as a row draws it: without each of its lines that is empty or of
// white space alone, those at either end among them; null for no text, and
// for a text of nothing but such lines. A row shows its line in two lines cut
// at the tail, and a permission dialog's command is served with the blank
// line that stands under the dialog's heading, `Bash command`, which the row
// would draw as its second line in place of the command's first. Each line
// kept stands as it was sent, with the line break that ended it, any of
// Unicode's, so a text with no such line is the text itself (C0.4). The item
// screen shows the command whole, its blank lines with it (S6.7).
function withoutBlankLines(text: string | null): string | null {
  if (text === null) return null;
  let drawn = "";
  // The line break that ended the last line kept, which joins it to the next one kept.
  let joint: string | null = null;
  const take = (line: string, end: string): void => {
    if (BLANK.test(line)) return;
    if (joint !== null) drawn += joint;
    drawn += line;
    joint = end;
  };
  let start = 0;
  for (const found of text.matchAll(LINE_BREAK)) {
    take(text.slice(start, found.index), found[0]);
    start = found.index + found[0].length;
  }
  take(text.slice(start), "");
  return drawn === "" ? null : drawn;
}

// A time of the item's as C11.0's {time} in `timeZone`. A decoded item's
// times were checked as it was read (C0.3); one that is no time, which only
// an item built by hand can hold, has no clock time and gives null.
function clockTime(wireTime: string, timeZone: string): string | null {
  const moment = parseWireTime(wireTime);
  return moment === null ? null : hm(moment, timeZone);
}

// The marks in the order the row lists them (S5.2): a form's step, the deadline,
// `time-sensitive`, `Check` or `Not applied`, `still open 4h`, `re-read`,
// `queued`, and `needs the pane`, which an item that holds a value this build
// does not know shows too; or, of a question that only his words answer and
// that hera types for him, `type an answer`, and never both: such an item
// needs no terminal and holds no unknown value.
//
// `whole` says that the item is a form which its own screen asks whole (item/wholeForm.ts; J221): its row offers no
// Reply, and so says no `type an answer` of the step it stands at.
function marksOf(item: Item, queued: boolean, timeZone: string, whole: boolean): RowMark[] {
  const marks: RowMark[] = [];
  if (item.form !== null) marks.push({ kind: "step", text: formStep(item.form.step, item.form.steps, item.form.review) });
  const when = item.default?.by_text ?? (item.deadline === null ? null : clockTime(item.deadline, timeZone));
  if (when !== null) marks.push({ kind: "deadline", when });
  if (item.time_sensitive.value) marks.push({ kind: "timeSensitive" });
  if (item.state === "uncertain") marks.push({ kind: "check" });
  if (item.state === "not_applied") marks.push({ kind: "notApplied" });
  if (item.marks.still_open) marks.push({ kind: "stillOpen" });
  const rereadAt = item.marks.reread_at === null ? null : clockTime(item.marks.reread_at, timeZone);
  if (rereadAt !== null) marks.push({ kind: "reread", time: rereadAt });
  if (queued) marks.push({ kind: "queued" });
  // A chat marked while its session stands in a question (chat/underQuestion.ts; CC-170) reads as it read: the mark
  // comes and goes by no act of his, the question is a row of its own, and nothing of it is answered at a terminal.
  if ((item.marks.needs_pane !== null && !underQuestion(item)) || hasUnknownValues(item)) marks.push({ kind: "needsPane" });
  else if (takesWords(item) && item.stream !== null && !whole) marks.push({ kind: "typed" });
  // A question that takes several of its options (item/several.ts; CC-179, J202), which its row never answers: `choose several`.
  else if (takesSeveral(item) && item.stream !== null) marks.push({ kind: "several" });
  return marks;
}

// The two texts a row draws of `item`: its title and, under it, its line.
// The title is `Positron item` only for a Positron item whose text is
// withheld: a personal item whose text was cut keeps its title. The line is
// none for an item whose text is withheld; a guarded command's own text; and
// else the ask, each without its blank lines. The row reads them here
// (presentRow), and so does the notification the page raises for a personal
// item (core/notifyHere.ts, J224), which says what its row says.
export function rowWords(item: Item): { title: string; line: string | null } {
  const title = item.withheld && item.positron ? positronItem : item.asker.title ?? gatewayTitle;
  if (item.withheld) return { title, line: null };
  return { title, line: withoutBlankLines(item.risk.level !== "routine" && item.command !== null ? item.command.text : item.ask) };
}

// The row of `item` as of `nowMs`, with the device's own marks `local`.
// `timeZone` is the zone of the clock times it shows.
//
// The row of a form answered whole reads the step its own draft has come to (J251; `rowItem` of item/wholeForm.ts):
// the first question he has not answered, from the form's step on, or the review once he has answered each. Its line
// is that question's words, its step's mark `Question {n} of {m}` or `Review`, and its marks, its tag and its `!` are
// that question's or that review's.
//
// `accessibilityLabel` is `{kind}, {blocking, }{risky, |protected, }{title},
// on {host}, {age}. {line}`, then each mark's words after `. `, as in `Poll,
// blocking, ares-pipeline, on hera, 11 minutes ago. Write the migration for
// file (2) only, or both?`.
export function presentRow(item: Item, local: LocalState, nowMs: number, timeZone: string): RowPresentation {
  const reads = rowItem(item, local.stepwise, local.forms);
  const { title, line } = rowWords(reads);
  const marks = marksOf(reads, local.queued.has(item.id), timeZone, answersWhole(item, local.stepwise));

  // An item built by hand whose `since` is no time counts as asked now.
  const sinceMs = parseWireTime(item.since) ?? nowMs;
  const returned = local.returned.has(item.id);
  const back = notDelivered(item)?.said ?? null;
  const said = [...(returned ? [notSent] : []), ...(back === null ? [] : [back]), ...marks.map(markText)];
  const after = line === null ? said : [line, ...said];
  // A session's question that lists no option is no poll: its tag, and what a reader hears in the kind's place, say so (J236, CC-197).
  const asks = asksForWords(reads);
  const spoken = rowSpoken(asks ? askSpoken : kindSpoken(item.kind), item.blocking.value, riskSpoken(reads.risk.level), title, item.asker.host,
    ageSpoken(sinceMs, nowMs), after);

  let dimmed: string | null = null;
  if (item.chat?.turn === "agent") dimmed = waitingOnAgent;
  else if (item.marks.rereading) dimmed = changedInThePane;

  return {
    kindLabel: asks ? askTag : kindTag(item.kind), bang: reads.risk.level !== "routine", title, host: item.asker.host, age: ageShort(sinceMs, nowMs), line, marks, notSent: returned, notDelivered: back,
    dimmed, unopened: !local.opened.has(item.id), accessibilityLabel: spoken,
  };
}
