// The strip: the line at the top of the screen about John's latest write
// (S6.5, S6.6, C11.2), `Answered 1 \u00B7 ares-pipeline \u00B7 Undo` while the write is
// held, then its outcome, or why it was refused. Strip.swift, carried.
import { undo } from "../lines";

// How the strip reads: `success` beside a confirmed receipt's check mark,
// `warning` for an answer whose effect John must check, `neutral` for
// everything else (S6.5).
export type StripTone = "neutral" | "success" | "warning";

export interface Strip {
  // The line, shown as it stands: the page's own (lines.ts) until hera's
  // `receipt.text`, `error.reason` or `reason.text` replaces it (C11.0).
  text: string;
  // Whether the strip offers Undo.
  undoable: boolean;
  tone: StripTone;
  // What the write is to: an item or chat id, or, once hera has accepted it, the 202's `target` (C3.1).
  target: string;
  // When the strip goes, in milliseconds since the epoch: a held write's
  // `due_at`, or OUTCOME_MS after an outcome or a refusal. Null while hera
  // has not yet said when a hold ends.
  untilMs: number | null;
  // The hold the strip's Undo undoes, the 202's `hold_id` (C3.1), so that a
  // screen finds what the Undo stands for by it, as a chat finds the message
  // in that hold (offersUndoOfHold). Null until hera has said, and for a
  // queued answer and an outcome.
  holdId: string | null;
}

// How long the strip shows an outcome or a refusal before it goes.
export const OUTCOME_MS = 2_000;

// The end of a held write's line, `Answered 1 \u00B7 ares-pipeline \u00B7 Undo`, which names the strip's Undo button.
const UNDO_SUFFIX = " \u00B7 " + undo;

// `text` without the ` \u00B7 Undo` a held write's line ends in, and as it stands
// when it does not end so: the strip's line beside its Undo button, and the
// answer bar's for an item whose write other than an answer is on its way,
// which has no Undo of its own. Exactly that trailing segment is dropped,
// once, of hera's own text as of the page's templates, and nothing else is
// trimmed (C11.2): a ` \u00B7 Undo` that is not the last segment stays.
export function withoutUndo(text: string): string {
  return text.endsWith(UNDO_SUFFIX) ? text.slice(0, text.length - UNDO_SUFFIX.length) : text;
}

// The line the strip draws: its text, but while the strip offers Undo, whose
// button follows the line, without the ` \u00B7 Undo` the held templates end in
// (C11.2, S6.6), so that Undo shows once, as the one control. A text that
// does not end so is drawn as it stands.
export function stripLine(strip: Strip): string {
  return strip.undoable ? withoutUndo(strip.text) : strip.text;
}

// Whether the strip's Undo undoes the hold `holdId`, as a chat's message in
// its hold names it: only while there is a strip that offers Undo, and once
// hera has said which hold its write is.
export function offersUndoOfHold(strip: Strip | null, holdId: string | null): boolean {
  return strip !== null && strip.undoable && holdId !== null && strip.holdId === holdId;
}
