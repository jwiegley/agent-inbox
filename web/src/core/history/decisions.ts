// The decision log (John's word of 2026-12-05, J172: "a 'Decision Log' which
// gives me very simple, line-by-line, session names, abbreviated titles, and
// the abbreviated answer I gave. If it was auto-approved, I want that
// indicated."): Read's own items, of which those that left by an answer are
// listed one line each, newest first under their days, his own answers and
// hera's approvals in the one flow, an approval of hers marked.
//
// Pure: a function of the history's view. It reads nothing by itself, so it
// lists what the pages held list, a search's results and all; and a line
// says what its item's row of Read may say: a Positron item whose snapshot
// is withheld has its title only where the session holds its copy, and no
// question, and its answer by its key.
import { answerKey, answerLabel } from "../item/several";
import * as L from "../lines";
import { mergeDisplay } from "../positron/merge";
import type { Item } from "../wire/item";
import { formatWireTime, parseWireTime } from "../wire/time";
import { autoApproved, decided } from "./days";
import type { HistoryView } from "./model";
import { historyRow } from "./screen";
import type { HistoryScreenModel } from "./screen";

// One line of the log.
export interface DecisionLine {
  id: string;
  // When the item left the stream, HH:MM in the screen's zone; empty where its reason names no moment.
  time: string;
  // The asker's title, as the item's row of Read says it.
  title: string;
  // The question's first line; null where the page holds none (a withheld snapshot, a chat with no open question).
  ask: string | null;
  // What was answered: the option's label, else its key; his own words' first line; else hera's reason as Read says it.
  answer: string;
  // hera approved it by herself.
  auto: boolean;
}

// One day of the log: as a day of Read, with its lines in Read's order.
export interface DecisionDay { startMs: number; at: string; title: string; lines: DecisionLine[] }

// The first line of `text` that holds a word, without its spaces at either end; empty for a text with none.
function firstLine(text: string): string {
  return text.split("\n").map((line) => line.trim()).find((line) => line !== "") ?? "";
}

// What was answered to `item`, in a few words.
function answerOf(item: Item): string {
  const answer = item.answer;
  if (answer !== null && item.form === null) {
    if (answer.text !== null && firstLine(answer.text) !== "") return firstLine(answer.text);
    // The option by its label, and of an answer of several their labels, joined (item/several.ts).
    const key = answerKey(answer);
    if (key !== null) return L.optionSaid(key, answerLabel(item, answer));
  }
  return item.reason === null ? "" : L.inTodaysWords(item.reason.text);
}

// The line of `item`, an item that left by an answer.
function lineOf(item: Item, nowMs: number, timeZone: string): DecisionLine {
  const atMs = item.reason === null ? null : parseWireTime(item.reason.at);
  const ask = item.ask === null ? "" : firstLine(item.ask);
  return { id: item.id, time: atMs === null ? "" : L.hm(atMs, timeZone), title: historyRow(item, nowMs, timeZone).title, ask: ask === "" ? null : ask,
    answer: answerOf(item), auto: autoApproved(item) };
}

// How many lines `days` hold, and how many of them hera approved by herself: the log's head (`L.decisionSummary`).
export function decisionCounts(days: readonly DecisionDay[]): { answers: number; auto: number } {
  const lines = days.flatMap((day) => day.lines);
  return { answers: lines.length, auto: lines.filter((line) => line.auto).length };
}

// The log of `view`: its days that hold an answered item, each with those
// items' lines. `copies` are the session's Positron copies with their text,
// as Read's own rows are drawn from them (historyScreen).
export function decisionDays(view: HistoryView, nowMs: number, timeZone: string, copies: ReadonlyMap<string, Item> = new Map<string, Item>()): DecisionDay[] {
  return view.days
    .map((day) => ({ startMs: day.startMs, at: formatWireTime(day.startMs), title: day.title,
      lines: day.items.map((item) => mergeDisplay(item, copies.get(item.id) ?? null)).filter(decided).map((item) => lineOf(item, nowMs, timeZone)) }))
    .filter((day) => day.lines.length > 0);
}

// Whether a log that holds no line says nothing of it. It says `No decisions
// in what is read so far.` (`noDecisionsYet`) only over a Read that lists
// rows, none of which left by an answer, with no page of them on its way
// and none to be asked for. Over a Read that lists no row the words are not
// the log's to say: the list says its own there, or the truth is another.
// While a search is asked for no row is held, and its results are a moment
// off; a search that found nothing says `Nothing found.`; a page that was
// hidden or stood idle holds nothing, under `Hidden while this page is
// idle`, and one that cannot hear hera nothing, under her line; and a Read
// that is read through and empty says `Nothing answered yet.` Until
// 2026-12-06 the log said its line in each of these, under the list's own
// (the browser run of that day).
export function quietLog(screen: Pick<HistoryScreenModel, "loading" | "more" | "days">): boolean {
  return screen.loading || screen.more || screen.days.length === 0;
}
