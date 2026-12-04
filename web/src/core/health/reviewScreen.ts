// What the router review's screen decides beside its model (S12.1; C3.2,
// C3.5; the design, section 8): where the review stands (reviewInFront);
// that it is read only while the page may show text (showReview); what the
// screen draws of the model's view (reviewScreen); and the question asked
// before the review's head is approved (ApproveAsked). The component draws
// these and decides nothing. The review itself, its two calls and what a
// failed one means are the model's (core/side/review.ts).
//
// A diff is text (P1): the files are handed on as the model keeps them, each
// diff the string hera's answer spelt, and nothing here reads one.
//
// The question opens in John's tap on Approve, over that button: its act
// takes nothing for SETTLE_MS after the tap, is drawn waiting meanwhile, and
// `confirm` refuses a press made then, whatever the drawing showed, as the
// one record of such a question has it (Asked of app/asked.ts). It names the
// head it was asked about, and approves that head and no other: once the
// review no longer offers it, the question goes.
import { Asked } from "../app/asked";
import type { HistoryState, Route } from "../app/routes";
import * as L from "../lines";
import type { Cell } from "../observe";
import type { ReviewModel, ReviewView } from "../side/review";
import { ageShort } from "../stream/ages";
import type { FileDiff } from "../wire/review";
import { parseWireTime } from "../wire/time";

// Whether the router review is the screen in front: on Health's route, while
// the entry's state (as cleanHistoryState gave it) names it by the client's
// own word. The review is pushed over Health and has no route of its own
// (E16), so the word on any other route names nothing.
export function reviewInFront(route: Route["name"], state: HistoryState): boolean {
  return route === "health" && state.view === "review";
}

// Reads the review for a screen that shows it, `shows` being whether the page
// may show text now (the session's `shows`): the screen calls this as it
// comes, and again at each change of `shows` and at each purge. A page that
// is hidden, or idle since a purge, reads nothing, so that nothing hera
// served is held again until John is back (the design, 7.3).
export function showReview(review: Pick<ReviewModel, "load">, shows: boolean): void {
  if (shows) void review.load();
}

// A commit as the screen draws it: its subject, as hera sent it; its short
// form, git's first seven characters; and its age at the drawing, the row's
// spelling, over the wire time it is the age of. The age is null for a time
// out of the wire's form, which the decoder lets through nowhere.
export interface ReviewCommitRow { commit: string; subject: string; short: string; at: string; age: string | null }

// What stands at the screen's foot: Approve, which waits while an approval
// is out; or, in its place, the line of a review that holds an altered diff;
// or, where there is nothing he can approve from here, the line that says
// which of two things that is (the lead's word of 2026-12-04: the screen
// stood there with no control and no word): before a first approval, where
// it is made (`first`); and at the approved head, that nothing is to
// approve (`nothing`).
export type ReviewFoot = { type: "approve"; waits: boolean } | { type: "altered"; line: string } | { type: "first"; line: string } | { type: "nothing"; line: string };

// The screen, as one value.
export interface ReviewScreenModel {
  // The screen's heading.
  title: string;
  // Why the last read or approval failed, hera's reason or the connection's line, as it stands; null when it worked.
  line: string | null;
  // The first seven characters of the head John may approve from this device; null while nothing is offered.
  approvable: string | null;
  // The commits since the approved one, in hera's order, newest first.
  commits: ReviewCommitRow[];
  // The copy's files, as the model keeps them: each path and each diff as hera sent it.
  files: readonly FileDiff[];
  // The foot; null for none.
  foot: ReviewFoot | null;
}

// The screen of `view` at `nowMs`, the page's clock in milliseconds since
// the epoch. At the foot (C3.5): Approve while the model offers a head; else,
// while a diff of the review is altered, the line hera would answer an
// approval with, since only the terminal approves such a review; else, of a
// review that was read, the line for a copy that was never approved, which
// no device approves first, with the command that approves the head he has
// read; or the line for a head that is the approved one; else nothing, as
// before the review is read.
export function reviewScreen(view: ReviewView, nowMs: number): ReviewScreenModel {
  const commits = view.commits.map((one): ReviewCommitRow => {
    const made = parseWireTime(one.at);
    return { commit: one.commit, subject: one.subject, short: L.shortCommit(one.commit), at: one.at, age: made === null ? null : ageShort(made, nowMs) };
  });
  const foot: ReviewFoot | null = view.approvable !== null ? { type: "approve", waits: view.approving }
    : view.altered ? { type: "altered", line: L.reviewAltered }
      : !view.loaded ? null
        : view.approved === null ? { type: "first", line: L.reviewFirstApproval(view.head) }
          : view.head !== null && view.head === view.approved ? { type: "nothing", line: L.nothingToApprove } : null;
  return { title: L.routerCopy, line: view.line, approvable: view.approvable === null ? null : L.shortCommit(view.approvable), commits, files: view.files, foot };
}

// The question as a drawing shows it: the head it asks about; the question,
// `Approve 9e8d7c6?`; the name of its act; whether that act waits; and the
// control that asked, which takes the focus back, as the screen names it.
export interface ApproveQuestion<O> { head: string; question: string; action: string; waits: boolean; opener: O | null }

// The approval John has asked for and not yet confirmed (C3.5): the review's
// head is approved only once he has confirmed it by its short form. The
// screen opens the question here (`ask`), draws what `drawn` gives it as the
// look's one sheet, and `confirm` alone approves, once: the question closes
// in that press, before anything is waited for, so that a second press finds
// none asked, and the model sends no second approval while one is out.
//
// The question's wait and its cover are the one record's of a question
// asked before an act (Asked of app/asked.ts), which this is a record over:
// its act takes nothing for SETTLE_MS after the tap; the drawing that covers
// the root draws none, and lets go of the question for good; and an open and
// a close move `changes` on. What is this record's own: the head, the
// question's words, and the approval.
//
// The head asked about is the one the model offered at the tap. A review
// read again meanwhile may offer another, or none; a purge forgets it. The
// question then names a commit John was not asked about as the head, so it
// goes, at the change itself, with nothing sent.
//
// What a listener of `changes` throws, and what an approval rejects with,
// is handed to `onFault`, so that neither stops the model's forgetting.
export class ApproveAsked<O> {
  // Counts the opens and the closes.
  readonly changes: Cell<number>;

  readonly #review: Pick<ReviewModel, "view" | "approve">;
  // What is asked: the head, and the control that asked.
  readonly #asked: Asked<{ head: string; opener: O | null }>;
  readonly #unsubscribe: () => void;

  // `review` is the session's model of the review; `now` the page's clock,
  // in milliseconds since the epoch; `onFault` is handed what a listener of
  // `changes` throws and what an approval rejects with.
  constructor(review: Pick<ReviewModel, "view" | "approve">, now: () => number, onFault?: (error: unknown) => void) {
    this.#review = review;
    this.#asked = new Asked(now, onFault);
    this.changes = this.#asked.changes;
    this.#unsubscribe = review.view.subscribe((view) => {
      const asked = this.#asked.asked();
      if (asked !== null && view.approvable !== asked.head) this.#asked.cancel();
    });
  }

  // Asks before the approval of the head the model offers now, `opener`
  // being the control that asked, in place of any question that stands; the
  // act's wait begins now. It says whether it asked: not while nothing is
  // offered, not while an approval is out, and not once the screen has gone.
  ask(opener: O | null): boolean {
    const view = this.#review.view.get();
    if (view.approvable === null || view.approving) return false;
    return this.#asked.ask({ head: view.approvable, opener });
  }

  // Whether the question stands over the screen. It says so from the open itself, drawn yet or not.
  covers(): boolean {
    return this.#asked.covers();
  }

  // Whether the question's act waits now.
  waits(): boolean {
    return this.#asked.waits();
  }

  // How long from now until the act's wait has had its time, when the screen is to be drawn again; null while it does not wait.
  waitsFor(): number | null {
    return this.#asked.waitsFor();
  }

  // What stands in a drawing, `hidden` while the page is hidden and the
  // root covered: the question, or null for none. Under the cover the
  // question is let go of here, for good.
  drawn(hidden: boolean): ApproveQuestion<O> | null {
    const drawn = this.#asked.drawn(hidden);
    if (drawn === null) return null;
    const { head, opener } = drawn.what;
    return { head, question: L.approveCommit(L.shortCommit(head)), action: L.approve, waits: drawn.waits, opener };
  }

  // John confirmed: the head he was asked about is approved, and the
  // question closes first. It says whether the press was taken: not while
  // the act waits, the question then left standing, and not with none asked.
  confirm(): boolean {
    const asked = this.#asked.confirm();
    if (asked === null) return false;
    this.#review.approve(asked.head).catch((error: unknown) => this.#asked.fault(error));
    return true;
  }

  // Cancel, Escape, the scrim and the close button: the question closes and nothing is sent. It says whether one stood.
  cancel(): boolean {
    return this.#asked.cancel();
  }

  // The screen has gone: the question goes with it, no change of the review is heard and nothing is asked again.
  gone(): void {
    this.#asked.gone();
    this.#unsubscribe();
  }
}
