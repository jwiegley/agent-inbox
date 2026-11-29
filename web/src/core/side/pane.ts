// A session's pane as the pane's screen shows it (S6.9, C3.2): the text
// hera captured, read again 2 s after each answer while one view shows it,
// and what a screen draws of that text. PaneModel of Side/PaneModel.swift,
// carried; the drawing's bounds are the page's own, since natively the text
// went whole to one text view. The pane is masked and read-only, and nothing
// here can send anything to the session.
//
// A pane is work content, a Positron session's included, so its text lives
// in this model, in memory, and nowhere else: the model is handed no
// database, and `forgetText()` drops the text when the page may not show it
// (C1.6, S13.13). The text is kept as it was read, never changed (C0.4);
// only the drawing is bounded. It is read as hera sent it, but for a lone
// surrogate, which hera's sanitizer serves none of: the pane's answer alone
// is read with the mark in its place (net/endpoints.ts), where the strict
// reader refused the whole pane at every poll.
//
// What a failed call means is read in one place, the answer flow's `call`,
// which this model is handed: it takes no client and catches no error of
// one. For a read of the pane:
// - accepted, and of this session (the reply's `session_id`, C3.2): the
//   text as sent and the time of its capture, and the line taken away; the
//   next read goes 2 s after. A reply that names another session is no
//   answer that could be read (below): nothing of it is kept.
// - refused by hera with a 429, its own word: hera pacing the reads. Nothing
//   that is shown changes, a line of an earlier failure included, and the
//   next read waits the `retry_after_s` it names, a second when it names
//   none or less.
// - any other refusal of hera's: its `error.reason` as it stands, the last
//   text left in place; the next read goes 2 s after.
// - refused by something between the page and hera, a 429 of its among
//   them, lost, answered in a form this build cannot read, or answered for
//   another session than the one asked for: the connection's line,
//   `offlineLine()`, the last text left in place; the next read goes 2 s
//   after.
// - unsent, or dropped because the pairing ended: nothing changes, no line
//   is shown, and the run ends there.
//
// A run has an end of its own, which three things bring: its caller's
// signal, `forgetText()`, and a newer run. The pane hands its call no signal,
// so a read on its way at the end is not stopped: its reply is dropped when
// it arrives, by that run's own end, and a wait in progress ends at once
// and leaves no timer.
import type { AnswerFlow } from "../item/answerFlow";
import { pane } from "../net/endpoints";
import { Cell } from "../observe";
import { isHerasOwn } from "../wire/refusal";

// How long after a read's answer the pane is read again (S6.9).
export const PANE_EVERY_MS = 2_000;
// The status of the refusal by which hera paces the reads, with its `retry_after_s`.
const TOO_MANY_REQUESTS = 429;
// The least wait after hera's 429, in seconds, and the wait when it names none.
const LEAST_PACED_S = 1;

// What the model holds, set whole, once for each change.
// - text: the pane as last read, exactly as sent; null before the first read
//   and after `forgetText()`. A read that fails leaves it in place, and
//   `capturedAt` says how old it is.
// - capturedAt: when hera captured `text`, the wire's own string; null when
//   `text` is.
// - line: why the pane could not be read: hera's `error.reason` as it
//   stands, or the connection's line. It holds no text of the pane's, and
//   stays, through `forgetText()` too, until a read works; null before a
//   first failure and after a read that worked.
export interface PaneState { text: string | null; capturedAt: string | null; line: string | null }

// What the model is handed.
// - call: the answer flow's `call`, through which every read goes.
// - sessionId: the session whose pane this is.
// - sleep: waits out the time between two reads; it rejects when its signal
//   aborts, and leaves no timer then.
// - offlineLine: the connection's line (C11.7), for a read that got no
//   answer that could be read.
// - onFault: handed what a listener of `state` throws, so that no listener
//   stops a read's keeping, the run or the forgetting.
export interface PaneDeps {
  call: AnswerFlow["call"];
  sessionId: string;
  sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  offlineLine: () => string;
  onFault?: (error: unknown) => void;
}

// A model that holds nothing.
const NOTHING: PaneState = { text: null, capturedAt: null, line: null };

export class PaneModel {
  // What is held. Only this model sets it.
  readonly state: Cell<PaneState> = new Cell(NOTHING);

  readonly #deps: PaneDeps;
  // The end of the run in progress, which its caller's signal, `forgetText()`
  // and a newer run each bring; null while no run is in progress.
  #running: AbortController | null = null;

  constructor(deps: PaneDeps) {
    this.#deps = deps;
  }

  // Sets the state, when `next` differs from what is held. What a listener
  // throws is handed to `onFault`: the state is set all the same, and whoever
  // changed it goes on.
  #set(next: PaneState): void {
    const held = this.state.get();
    if (held.text === next.text && held.capturedAt === next.capturedAt && held.line === next.line) return;
    try {
      this.state.set(next);
    } catch (error) {
      this.#deps.onFault?.(error);
    }
  }

  // Waits `firstWaitMs` when it is given and above 0, then reads the pane,
  // waits 2 s after the answer, and reads again, one read at a time, until
  // `signal` aborts, `forgetText()` is called or a newer run begins. A view
  // that takes the pane over from another gives the first wait. It never
  // rejects, and once it has ended no timer of its own is left. A run whose
  // signal had aborted before it began reads nothing, and still ends the run
  // it follows.
  async run(signal: AbortSignal, firstWaitMs?: number): Promise<void> {
    this.#running?.abort();
    const mine = new AbortController(), ended = mine.signal;
    this.#running = mine;
    const end = (): void => mine.abort();
    if (signal.aborted) end();
    else signal.addEventListener("abort", end, { once: true });
    try {
      let waitMs: number | null = firstWaitMs !== undefined && firstWaitMs > 0 ? firstWaitMs : 0;
      while (!ended.aborted) {
        if (waitMs > 0) await this.#deps.sleep(waitMs, ended);
        if (ended.aborted) return;
        waitMs = await this.#read(ended);
        if (waitMs === null) return;
      }
    } catch (error) {
      // A wait rejects when the run ends in it; anything else thrown is a fault, and ends the run too.
      if (!ended.aborted) this.#deps.onFault?.(error);
    } finally {
      signal.removeEventListener("abort", end);
      if (this.#running === mine) this.#running = null;
    }
  }

  // Drops the text and its time from memory, and ends the run in progress: a
  // wait ends there, and a read on its way is dropped when it arrives, so
  // that no text comes back while the page may not show it (C1.6, S13.13).
  // The line stays. The run is ended first, so that nothing a listener does
  // can keep it reading.
  forgetText(): void {
    const running = this.#running;
    this.#running = null;
    running?.abort();
    this.#set({ text: null, capturedAt: null, line: this.state.get().line });
  }

  // One read for the run whose end is `ended`, read as the head of this file
  // has it, and how long to wait before the next one; null when no read may
  // follow. What comes back once that run has ended is dropped.
  async #read(ended: AbortSignal): Promise<number | null> {
    const reply = await this.#deps.call(() => pane(this.#deps.sessionId));
    if (ended.aborted || reply.type === "unsent" || reply.type === "dropped") return null;
    const held = this.state.get();
    if (reply.type === "accepted" && reply.value.session_id === this.#deps.sessionId) this.#set({ text: reply.value.text, capturedAt: reply.value.captured_at, line: null });
    else if (reply.type !== "refused" || !isHerasOwn(reply.refusal)) this.#set({ ...held, line: this.#deps.offlineLine() });
    else if (reply.status === TOO_MANY_REQUESTS) return Math.max(LEAST_PACED_S, reply.refusal.error.retry_after_s ?? LEAST_PACED_S) * 1000;
    else this.#set({ ...held, line: reply.refusal.error.reason });
    return PANE_EVERY_MS;
  }
}

// What a screen draws of a pane's text (P1, S6.9): the bounds of the
// drawing, so that no text hera could send holds the page up. The model
// keeps the text as sent; only the drawing is bounded.

// How many of a text's last lines are drawn.
export const PANE_DRAW_LINES = 1_000;
// How many of a line's first code points are drawn.
export const PANE_DRAW_COLUMNS = 1_000;

const LINE_END = "\n";
// What a control character and a lone surrogate are drawn as: U+FFFD.
const MARK = "\uFFFD";
// What ends a line that was cut: U+2026.
const ELLIPSIS = "\u2026";
// LF and TAB, the two control characters that are drawn as they are.
const LF = 0x0a, TAB = 0x09;
// The control characters: U+0000 to U+001F, and U+007F to U+009F.
const C0_LAST = 0x1f, DELETE = 0x7f, C1_LAST = 0x9f;
// The surrogates: a high one, U+D800 to U+DBFF, then a low one, U+DC00 to U+DFFF, are one code point; any other is alone.
const HIGH_FIRST = 0xd800, LOW_FIRST = 0xdc00, LOW_LAST = 0xdfff;

// What a pane's `pre` holds, as one text node, and whether anything of the text was left out of it.
export interface PaneDrawn { text: string; cut: boolean }

// Where the last PANE_DRAW_LINES lines of `text` begin: 0 when it holds no
// more. A line ends at LF, so the LF that ends the last line begins no line
// of its own. Found by searching backwards for line ends, one search for each
// line and never more, so that a text of any length costs no more than its
// tail.
function tailStart(text: string): number {
  // Where the line last found ends: at its LF, or at the text's end.
  let end = text.endsWith(LINE_END) ? text.length - 1 : text.length;
  for (let line = 0; line < PANE_DRAW_LINES; line += 1) {
    if (end === 0) return 0;
    end = text.lastIndexOf(LINE_END, end - 1);
    if (end < 0) return 0;
  }
  return end + 1;
}

// What `text` is drawn as, made in one pass that reads no more than it
// gives:
// 1. Only the last PANE_DRAW_LINES lines are drawn (tailStart).
// 2. Of each line only the first PANE_DRAW_COLUMNS code points are drawn,
//    and a line cut so ends in an ellipsis. A line is walked by code point up
//    to its cut and no further; its end is found by one search.
// 3. Every control character but LF and TAB, and every lone surrogate, is
//    drawn as U+FFFD: an escape sequence that reached the page shows as a
//    mark and its letters, and is never interpreted, removed in silence or
//    left invisible.
// 4. `cut` says that rule 1 or rule 2 left something out.
// Nothing else is changed: nothing is trimmed, wrapped or read as Markdown
// or as a link. A run of characters that are drawn as they are is taken in
// one piece, across its lines, and the pieces are joined once.
export function paneDrawn(text: string): PaneDrawn {
  const start = tailStart(text), pieces: string[] = [];
  let cut = start > 0;
  // Where the run of characters drawn as they are began, which the next mark or cut ends.
  let from = start;
  let at = start;
  while (at < text.length) {
    const found = text.indexOf(LINE_END, at), lineEnd = found < 0 ? text.length : found;
    for (let drawn = 0; at < lineEnd && drawn < PANE_DRAW_COLUMNS; drawn += 1) {
      const unit = text.charCodeAt(at);
      if (unit >= HIGH_FIRST && unit < LOW_FIRST && isLow(text.charCodeAt(at + 1))) {
        at += 2;
        continue;
      }
      if (isDrawnAsAMark(unit)) {
        if (at > from) pieces.push(text.slice(from, at));
        pieces.push(MARK);
        from = at + 1;
      }
      at += 1;
    }
    if (at < lineEnd) {
      if (at > from) pieces.push(text.slice(from, at));
      pieces.push(ELLIPSIS);
      cut = true;
      from = lineEnd;
    }
    at = lineEnd + 1;
  }
  if (from < text.length) pieces.push(text.slice(from));
  return { text: pieces.join(""), cut };
}

// Whether `unit`, a UTF-16 code unit, is a low surrogate. The unit past a text's end is NaN, which is none.
function isLow(unit: number): boolean {
  return unit >= LOW_FIRST && unit <= LOW_LAST;
}

// Whether `unit`, a code unit that is no half of a pair, is drawn as a mark:
// a control character but LF and TAB, or a surrogate, which stands alone
// here.
function isDrawnAsAMark(unit: number): boolean {
  if (unit <= C0_LAST) return unit !== LF && unit !== TAB;
  return (unit >= DELETE && unit <= C1_LAST) || (unit >= HIGH_FIRST && unit <= LOW_LAST);
}

// How near the foot a view must stand to count as at it, in CSS pixels: a
// scroll's place is a fraction on a scaled screen, and its rounding must not
// take the view off the foot.
const FOOT_SLACK = 2;

// Whether a pane's view stands at its foot, within 2: only then does the
// view follow the text down when a read brings more, so that a place John
// scrolled back to stays where he put it.
export function staysAtFoot(p: { scrollTop: number; clientHeight: number; scrollHeight: number }): boolean {
  return p.scrollHeight - (p.scrollTop + p.clientHeight) <= FOOT_SLACK;
}
