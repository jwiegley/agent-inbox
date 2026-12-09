// The item screen of a poll, a yes/no item or a notice (S6): what scrolls,
// what is pinned, and the answer bar; and what a screen shows of an item while
// it shows a version of it (S6.8). A chat opens the chat screen instead, and
// pins such a screen's panel over its composer, collapsed while John writes
// (collapsedPanel). ItemScreen.swift, carried.
//
// Every string from the item is as the gateway sent it (C0.4): the question,
// the command, the labels and the descriptions are never trimmed, normalized
// or re-wrapped. Only the bar's buttons cut a description, to its first line
// (S6.3).
import { sameServedDigest } from "../digest";
import * as L from "../lines";
import type { LocalState } from "../stream/local";
import type { Command, Item, ItemOption } from "../wire/item";
import { answerBar, offlineLine, optionButton } from "./answerBar";
import type { AnswerBar, OptionButton, TypeSize } from "./answerBar";
import { defaultLine } from "./defaultLine";
import { headerLines } from "./headerLine";
import type { HeaderLine } from "./headerLine";
import { notShownOfThePatch } from "./notShown";

export interface ItemScreen {
  // The lines that head the scrolling text (S6.2).
  header: HeaderLine;
  // The question, shown whole at the top of the pinned panel (S6.2): the
  // item's `ask` as it stands, null when withheld. A notice's is its text.
  question: string | null;
  // A permission dialog's command, shown whole under the question (S6.1, S6.7).
  command: Command | null;
  // What happens if John does nothing (S4.6); null for a withheld item with no deadline, whose default is withheld.
  defaultLine: string | null;
  // The answers, or the line in their place.
  bar: AnswerBar;
  // The scrolling Options block: every option in the producer's order, each
  // with its whole description (C1.2, S6.2), whether it can be pressed or
  // not: an item's options are never hidden because they are disabled.
  optionsBlock: OptionButton[];
  // The one line under the Options block where an option of it is disabled:
  // why (optionsReason); null where every option is enabled, and where
  // neither the options nor the item says why.
  optionsReason: string | null;
  // Everything else the asker wrote, shown as `contextFormat` says (C0.4,
  // C1.1); null in every form but a fetch of the one item.
  context: string | null;
  contextFormat: string | null;
  // What hera says is not shown of a Codex patch, which the context has under the patch: said in the head too, over the answers' place, so
  // that he reads it before the patch (notShown.ts; J196). Null for every other item, and for a patch shown whole.
  notShown: string | null;
  // Whether the context is a terminal's raw capture (`context_format`
  // `pane`), which repeats the question and its options as the terminal drew
  // them: it is then shown under the options, behind a disclosure that is
  // closed until John opens it, and never above the question. A context in
  // any other format stands between the question and the options.
  contextIsCapture: boolean;
  // A multi-question form's step, `Question 1 of 2` or `Review` (S6.11); null for an item that is no form.
  step: string | null;
}

// The `context_format` of a context captured raw from a terminal (C1.1).
const CAPTURE_FORMAT = "pane";

// The one line that says why options are listed and cannot be pressed (the
// owner's ruling of 2026-11-30): the reason the disabled options carry, where
// each carries one and they all carry the same; else the item's `needs_pane`
// mark, `needsPane`; else none. Null where no option is disabled. The words
// are hera's either way, shown as served.
export function optionsReason(options: readonly ItemOption[], needsPane: string | null): string | null {
  const disabled = options.filter((option) => !option.enabled);
  const first = disabled[0];
  if (first === undefined) return null;
  const shared = first.disabled_reason !== null && disabled.every((option) => option.disabled_reason === first.disabled_reason);
  return shared ? first.disabled_reason : needsPane;
}

// The screen of `item` as of `nowMs`, laid out for `size`. `timeZone` is the
// zone of the clock times in the header and the default line.
//
// `shownVersion` is the version the screen shows, null before it shows one.
// While hera serves the item with another digest than that version's, the bar
// is `changed` until John takes the new version (S6.8). `local` is the
// device's own marks: an item whose answer, or other write, is on its way, or
// whose answer waits in the outbox, offers no answer, as its row does not,
// and the bar says where it is in place of the answers it would offer. The
// answer flow's refusal of a second answer stays behind it. The bar's rules
// are answerBar's.
//
// `about` is the copy the device holds of the question that the notice of an
// answer that was not delivered names (C8.21; J90), null or left out for any
// other item and where it holds none: the bar's alone. And `hostDown` says
// that the item's host is one hera cannot reach, by the health she last
// sent: the bar's alone too, which then offers no answer (answerBar). And
// `refusedRead` is hera's line where she refused the last read of the item
// whole, null or left out otherwise: the bar's, for a Positron item whose
// text has not come.
export function itemScreen(p: { item: Item; shownVersion: Item | null; nowMs: number; timeZone: string; size: TypeSize; local: LocalState;
  about?: Item | null; hostDown?: boolean; refusedRead?: string | null }): ItemScreen {
  const item = p.item;
  return {
    header: headerLines(item, p.nowMs, p.timeZone),
    question: item.ask,
    command: item.command,
    defaultLine: defaultLine(item, p.nowMs, p.timeZone),
    bar: answerBar(item, p.shownVersion, p.size, p.local, p.about ?? null, p.hostDown ?? false, p.refusedRead ?? null),
    optionsBlock: (item.options ?? []).map((option) => optionButton(option, option.description)),
    optionsReason: optionsReason(item.options ?? [], item.marks.needs_pane),
    context: item.context,
    contextFormat: item.context_format,
    notShown: notShownOfThePatch(item),
    contextIsCapture: item.context !== null && item.context_format === CAPTURE_FORMAT,
    step: item.form === null ? null : L.formStep(item.form.step, item.form.steps, item.form.review),
  };
}

// What a chat's pinned panel keeps of its screen while John writes and the
// panel collapses to make room for the messages (S7.2).
export interface CollapsedPanel {
  // The command kept on the collapsed panel, whole with its warning and its clipped mark; null for a screen without one.
  command: Command | null;
  // Whether the question is kept whole, rather than cut to its first line.
  wholeQuestion: boolean;
}

// What `screen`'s panel keeps collapsed, with `bar` the bar it shows, the
// screen's own unless it shows a version the item has changed from (S6.8):
// the command, whole, whenever the screen has one, since S6.7's one guard for
// a risky or protected item is its action shown whole beside a deliberate
// tap; and the question whole for an options bar that arms, a risky or
// protected item's. Any other panel keeps its question's first line.
export function collapsedPanel(screen: ItemScreen, bar: AnswerBar): CollapsedPanel {
  return { command: screen.command, wholeQuestion: bar.type === "options" && bar.armed };
}

// What a screen shows of an item while it shows a version of it, the one John
// read (S6.8). The screen notes the versions it shows in ItemCopies (`show`,
// `versionOf`, `takeNewVersion`).
//
// While hera serves the item with the digest of the version shown, or before
// one is shown, the screen is the item's own, a newer copy's context and
// marks included. Once the item has changed from it, the version's text stays
// still, the question and the default line John read, under the bar of the
// item as it now stands: changedShowNewVersion's line until he takes the new
// one, or the line the item resolved on once it left the stream (answerBar's
// rules 1 and 2).
export interface ShownScreen {
  // The version whose text shows: the one John read while the item has changed from it, else the item.
  item: Item;
  // What shows of that version: its header, question, command, default line,
  // options and context. Its own bar does not show; `bar` does.
  content: ItemScreen;
  // The bar of the item as it now stands.
  bar: AnswerBar;
  // The line above the bar's options while hera cannot be reached (offlineLine), null otherwise.
  offlineLine: string | null;
}

// The screen of `item` while the screen shows `version`, null before it shows
// one, laid out as itemScreen lays it out for `nowMs`, `timeZone`, `size` and
// the device's own marks, `local`. `offline` says that hera cannot be
// reached, and `about`, `hostDown` and `refusedRead` are itemScreen's.
export function shownScreen(p: { item: Item; version: Item | null; nowMs: number; timeZone: string; size: TypeSize; local: LocalState;
  offline: boolean; about?: Item | null; hostDown?: boolean; refusedRead?: string | null }): ShownScreen {
  const laidOut = { nowMs: p.nowMs, timeZone: p.timeZone, size: p.size, local: p.local, about: p.about ?? null, hostDown: p.hostDown ?? false,
    refusedRead: p.refusedRead ?? null };
  const current = itemScreen({ item: p.item, shownVersion: p.version, ...laidOut });
  const offline = offlineLine(current.bar, p.item, p.offline);
  if (p.version === null || sameServedDigest(p.version, p.item)) return { item: p.item, content: current, bar: current.bar, offlineLine: offline };
  return { item: p.version, content: itemScreen({ item: p.version, shownVersion: null, ...laidOut }), bar: current.bar, offlineLine: offline };
}
