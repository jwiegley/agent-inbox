// The strip: the line at the top of the screen about John's latest write
// (S6.5, S6.6, C11.2), `Answered 1 \u00B7 ares-pipeline \u00B7 Undo` while the write is
// held, then its outcome, or why it was refused; and, of an answer that did
// not go after the screen had gone on from its item, a line that says so
// and stands until his next act (`opens`).
import { undo } from "../lines";
import { SETTLE_MS } from "../settle";
import { REST_MS } from "../stream/stillness";

// How the strip reads: `success` beside a confirmed receipt's check mark,
// `warning` for an answer whose effect John must check, `danger` for an
// answer that did not go (`opens`, below), `neutral` for everything else
// (S6.5).
export type StripTone = "neutral" | "success" | "warning" | "danger";

export interface Strip {
  // The line, shown as it stands: the page's own (lines.ts) until hera's
  // `receipt.text`, `error.reason` or `reason.text` replaces it (C11.0).
  text: string;
  // Whether the strip offers Undo.
  undoable: boolean;
  tone: StripTone;
  // What the write is to: an item or chat id, or, once hera has accepted it, the 202's `target` (C3.1).
  target: string;
  // When the strip goes, in milliseconds since the epoch by the device's
  // clock: a held write's `due_at` as that clock will read it (the flow's
  // `#heras`; net/herasClock.ts), or OUTCOME_MS after an outcome or a
  // refusal. Null while hera has not yet said when a hold ends.
  untilMs: number | null;
  // The hold the strip's Undo undoes, the 202's `hold_id` (C3.1), so that a
  // screen finds what the Undo stands for by it, as a chat finds the message
  // in that hold (offersUndoOfHold). Null until hera has said, and for a
  // queued answer and an outcome.
  holdId: string | null;
  // Only on the line that says an answer did not go (John's word of
  // 2026-12-05, on a Confirm that never reached its session: a press either
  // becomes an answer or the page tells him plainly that it did not): the
  // item of that answer, which the strip's one control opens again, where
  // its Undo stood a moment before. Such a line has no time: it stands until
  // his next act (`stripRests`, and the flow's `acted`).
  opens?: string;
  // And when that line came into the strip, by the page's clock.
  sinceMs?: number;
  // Only on such a line, and only where there is nothing to open: where hera
  // closed the item of that answer in the same step as she refused it, a walk
  // of a task list's review that stopped (CC-176; goalReview.ts), or where
  // the line is of a goal's Resume, which no item asked for (CC-239). The
  // line stands as every such line does, until his next act, and has no
  // control: nothing is to be answered on its item, and her line, which says
  // what he is to do, is two lines of a phone's strip whole and is cut beside
  // a control.
  shut?: true;
}

// Whether the line that says an answer did not go, `strip`, still rests at
// `nowMs`: it came less than REST_MS ago, the list's time for what comes by
// no press of his (J139). Its control takes no press meanwhile, having come
// by itself into the place the Undo stood in; and an act of his meanwhile
// was aimed before he could have read the line, and is no answer to it. A
// clock that reads before its coming rests nothing, so that the rest never
// outlasts its time. False for any other strip.
export function stripRests(strip: Strip | null, nowMs: number): boolean {
  return strip !== null && strip.opens !== undefined && strip.sinceMs !== undefined && nowMs >= strip.sinceMs && nowMs - strip.sinceMs < REST_MS;
}

// How long from `nowMs` until that rest is over; 0 where nothing rests.
export function stripRestMs(strip: Strip | null, nowMs: number): number {
  return strip !== null && strip.sinceMs !== undefined && stripRests(strip, nowMs) ? strip.sinceMs + REST_MS - nowMs : 0;
}

// How long the strip shows an outcome or a refusal before it goes.
export const OUTCOME_MS = 2_000;

// How long a held write's line stays in the strip after its hold has ended,
// at the most (John's word of 2026-12-02: the page flickers as he presses
// its buttons). hera delivers the write then, and its word of what became of
// it comes with a later sync, most of a second after and now and then two or
// three: the strip went empty at the hold's end and came back with the
// outcome, a blank between two lines at every answer. So the line stays,
// without its Undo, until the outcome takes its place or the write is
// settled with none; and where neither comes, as with hera out of reach, it
// goes after this long, so that no line of a write stands for good.
export const AFTER_HOLD_MS = 10_000;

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

// The strip's place, where it is drawn, as far as the pointer goes. While
// the strip offers its Undo, a press there is the Undo's. The Undo goes by
// the page's clock or by hera's word, never by John's hand: a press aimed at
// it as it goes would land on what the strip stood over, which was a row of
// the list while the strip was laid over the list's foot (until J95; it
// stands in the foot band now, over nothing, and the rule is kept). So for
// SETTLE_MS after the strip lost its Undo, whether it emptied or a line
// without one took its place, the place is still the strip's: the screen
// draws it with the box it had, and it takes the press (Strip.tsx,
// `data-holding`). A line with no Undo that goes leaves nothing a press was
// aimed at, and holds nothing. This is what the place was last drawn with,
// and when its Undo last went.
//
// And the place keeps the strip's box, at its tallest, for as long as a line
// stands in it that followed the Undo with no break: the write's own line
// once its hold has ended, and the outcome that takes that line's place
// (`followed`; John's word of 2026-12-02, and AFTER_HOLD_MS above). The
// screen draws such a line where it stood beside the Undo (Strip.tsx,
// `data-kept`), so that from the tap to the outcome's going the words stand
// at one place, and only the Undo and the bar go.
export interface StripPlace {
  // Whether the strip offered Undo at the place's last drawing; false where no strip stood there.
  undoable: boolean;
  // The page's clock, in milliseconds since the epoch, at the drawing at which the place last lost its Undo; null while it has lost none.
  leftAtMs: number | null;
  // Whether the place holds a line without Undo that has stood in it, with no drawing of an empty strip between, since its Undo went.
  followed: boolean;
}

// A place that has held no strip yet.
export const FREE_PLACE: StripPlace = { undoable: false, leftAtMs: null, followed: false };

// The place after a drawing of `strip` at `nowMs`, null for no strip. The
// time begins at the drawing at which an Undo went, with the strip or
// without it; what comes into the place meanwhile ends nothing of it. A
// clock that reads before the going was set back: the time begins anew from
// what it reads now, so that it never lasts longer than its length. A
// drawing that changes nothing hands back `before` itself.
export function stripPlace(before: StripPlace, strip: Strip | null, nowMs: number): StripPlace {
  const undoable = strip !== null && strip.undoable;
  const went = before.undoable && !undoable;
  const leftAtMs = went || (before.leftAtMs !== null && nowMs < before.leftAtMs) ? nowMs : before.leftAtMs;
  const followed = strip !== null && !undoable && (before.undoable || before.followed);
  return undoable === before.undoable && leftAtMs === before.leftAtMs && followed === before.followed ? before : { undoable, leftAtMs, followed };
}

// How much of the settle time is left to the place `state` at `nowMs`, in
// milliseconds: SETTLE_MS at the drawing at which the Undo went, and nothing
// from SETTLE_MS after it, before any going, and by a clock that reads
// before the going, which the next drawing puts right.
export function stripHeldMs(state: StripPlace, nowMs: number): number {
  if (state.leftAtMs === null || nowMs < state.leftAtMs) return 0;
  return Math.max(0, state.leftAtMs + SETTLE_MS - nowMs);
}

// Whether the place `state` is still the strip's at `nowMs`, and takes the
// pointer with the strip's box: for SETTLE_MS after the strip's Undo went,
// the strip having emptied or not.
export function stripHolds(state: StripPlace, nowMs: number): boolean {
  return stripHeldMs(state, nowMs) > 0;
}
