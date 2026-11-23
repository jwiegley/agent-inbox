// The router review (S12.1; C3.2, C3.5): what changed in the conductor's
// repository since the copy of the router that John approved, for him to
// read, and the approval of its head. What ReviewModel.swift decided, for
// its router kind; the builds review is not carried over (the web design,
// section 8).
//
// Everything is memory only. The model is handed no database: the commits,
// the files with their diffs and hera's line for a refusal live here and
// nowhere else, and `forget()` drops all of it, at every purge and at the
// session's close. A reply is kept only in the epoch its call began in.
//
// A diff is text (P1): the model keeps each file's diff as hera's answer
// spelt it, and reads it as nothing else.
//
// What may be approved (C3.5) is the review's head and no other commit,
// while a commit was approved before, the head is not that commit, and no
// file's diff is altered. The commits listed are those that change the
// copy's files, so the head need not be among them, and may be offered when
// none is listed: hera approves the head alone, and approving it is what
// clears the review. Before the first approval nothing is offered: that one
// is the terminal's.
//
// What a failed call means is read in one place, the answer flow's `call`,
// which this model is handed: it takes no client and catches no error of
// one. For a read of the review:
// - accepted: the review replaces what was listed, and the line goes.
// - refused, hera's own refusal: its `error.reason` as it stands, and what
//   was listed stays.
// - refused by something between the page and hera, lost, or answered in a
//   form this build cannot read: the connection's line, `offlineLine()`, and
//   what was listed stays.
// - unsent, or dropped because the pairing ended: nothing changes, and no
//   line is shown.
// Of two reads, the reply of the one asked first changes nothing once the
// other's has been taken.
//
// For an approval:
// - accepted, or answered 2xx in a form this build cannot read: hera took
//   it.
// - refused, hera's own refusal: its `error.reason`, such as `The review
//   changed: look again.` or `Already approved.`.
// - refused by something between the page and hera, or lost: the
//   connection's line.
// - unsent, or dropped: nothing changes, no line is shown, and no read
//   follows.
// After every approval that was sent the review is read again at once, so
// that it shows what hera lists now: after one taken what is left, and after
// one hera refused the review as it stands, with its new head. The line of
// an approval that failed stays after that read.
import type { AnswerFlow, CallResult } from "../item/answerFlow";
import { approveRouter, routerReview } from "../net/endpoints";
import { Cell } from "../observe";
import { isHerasOwn } from "../wire/refusal";
import type { CommitInfo, FileDiff, RouterReview } from "../wire/review";

// What the screen draws. A view is set whole, once for each change, and one
// that was read stays what it was.
export interface ReviewView {
  // hera's review has been read since the model last held nothing.
  loaded: boolean;
  // The commits since the approved one, as hera lists them, newest first.
  commits: CommitInfo[];
  // The copy's files, each with its diff, its hashes and its two flags.
  files: FileDiff[];
  // The repository's head as the review gives it.
  head: string | null;
  // The commit approved last; null before the first approval.
  approved: string | null;
  // Whether any file's diff is altered (C3.2 `diff_altered`): only the terminal approves such a review.
  altered: boolean;
  // The commit John may approve from this device: the head, or null.
  approvable: string | null;
  // Why the last read or approval failed: hera's reason, or the connection's line; null when it worked.
  line: string | null;
  // Approve's wait: an approval is out, its call or the read that follows
  // it. Approve is drawn waiting, and a second approval sends nothing.
  approving: boolean;
}

// What the model is handed.
// - call: the answer flow's `call`, through which both calls go.
// - offlineLine: the connection's line (C11.7), for a call that got no
//   answer that could be read.
// - onFault: handed what a listener of `view` throws, so that none stops a
//   read's keeping, an approval or the forgetting.
export interface ReviewDeps {
  call: AnswerFlow["call"];
  offlineLine: () => string;
  onFault?: (error: unknown) => void;
}

// A call that came to an answer the model shows a line for.
type Failed = Exclude<CallResult<never>, { type: "accepted" | "unsent" | "dropped" }>;

// The view of a model that holds nothing.
const NOTHING: ReviewView = { loaded: false, commits: [], files: [], head: null, approved: null, altered: false, approvable: null, line: null,
  approving: false };

export class ReviewModel {
  // What the screen draws. Only this model sets it.
  readonly view: Cell<ReviewView> = new Cell(NOTHING);

  readonly #deps: ReviewDeps;
  // Counts the forgettings. A reply is kept only while this is what it was when its call began.
  #epoch = 0;
  // The review as hera last served it; null before any, and after a forgetting.
  #review: RouterReview | null = null;
  // The line of the last read or approval that failed; null after one that worked.
  #line: string | null = null;
  // An approval is out.
  #approving = false;
  // Counts the reads asked for, and names the newest of them whose reply was taken.
  #asked = 0;
  #taken = 0;

  // It takes no database: the review is memory only.
  constructor(deps: ReviewDeps) {
    this.#deps = deps;
  }

  // Reads what hera lists now, as the head of this file has it. A read that
  // fails leaves what was listed as it was.
  async load(): Promise<void> {
    if (await this.#read()) this.#publish();
  }

  // Approves `head`, the review's head as John confirmed it, and resolves
  // whether hera took it. It goes only while `head` is exactly what may be
  // approved now, so that a review read again meanwhile never has John
  // approve a commit he was not asked about, and only while no approval is
  // out; otherwise nothing is sent and it resolves false. Every approval
  // that was sent is followed at once by a read of the review, and the view
  // says `approving` until that read has ended.
  async approve(head: string): Promise<boolean> {
    if (this.#approving || this.#approvable() !== head) return false;
    const epoch = this.#epoch;
    this.#approving = true;
    this.#publish();
    try {
      const reply = await this.#deps.call(() => approveRouter(head));
      const taken = reply.type === "accepted" || reply.type === "unreadable";
      if (this.#epoch !== epoch || reply.type === "unsent" || reply.type === "dropped") return taken;
      const failure = taken ? null : this.#lineOf(reply);
      await this.#read();
      if (this.#epoch === epoch && failure !== null) this.#line = failure;
      return taken;
    } finally {
      // A forgetting has ended the wait already, and set the view.
      if (this.#epoch === epoch) {
        this.#approving = false;
        this.#publish();
      }
    }
  }

  // Drops everything held, at once and with nothing awaited: the review, the
  // line and the wait of an approval that is out. The session calls it at
  // every purge and at its close. A reply that arrives afterwards is kept of
  // nothing, and an approval that is out begins no read.
  //
  // The model's own fields go first and the view is set after them, guarded:
  // a listener that throws stops nothing of it.
  forget(): void {
    this.#epoch += 1;
    this.#review = null;
    this.#line = null;
    this.#approving = false;
    this.#publish();
  }

  // One `GET /v1/router`, read as the head of this file has it. It resolves
  // whether anything held changed. Its reply is kept only in the epoch the
  // read began in, and only while no read asked after it has been taken.
  async #read(): Promise<boolean> {
    const epoch = this.#epoch, asked = (this.#asked += 1);
    const reply = await this.#deps.call(() => routerReview());
    if (this.#epoch !== epoch || asked < this.#taken || reply.type === "unsent" || reply.type === "dropped") return false;
    this.#taken = asked;
    if (reply.type === "accepted") {
      this.#review = reply.value;
      this.#line = null;
    } else this.#line = this.#lineOf(reply);
    return true;
  }

  // The line of a call that failed: hera's own reason as it stands, else the connection's line.
  #lineOf(reply: Failed): string {
    return reply.type === "refused" && isHerasOwn(reply.refusal) ? reply.refusal.error.reason : this.#deps.offlineLine();
  }

  // Whether any file's diff of the review held is altered.
  #altered(): boolean {
    return this.#review !== null && this.#review.files.some((file) => file.diff_altered);
  }

  // The commit that may be approved now, as the head of this file has it; null for none.
  #approvable(): string | null {
    const review = this.#review;
    if (review === null || review.head === null || review.approved === null) return null;
    return review.head !== review.approved.commit && !this.#altered() ? review.head : null;
  }

  // The view of what is held now.
  #composed(): ReviewView {
    const review = this.#review;
    return {
      loaded: review !== null,
      commits: review === null ? [] : review.commits,
      files: review === null ? [] : review.files,
      head: review === null ? null : review.head,
      approved: review === null ? null : review.approved?.commit ?? null,
      altered: this.#altered(),
      approvable: this.#approvable(),
      line: this.#line,
      approving: this.#approving,
    };
  }

  // Sets the view from what is held now. What a listener throws is handed to
  // `onFault`, and what `onFault` throws in turn has nowhere further to go:
  // whoever changed the model goes on.
  #publish(): void {
    try {
      this.view.set(this.#composed());
    } catch (error) {
      try {
        this.#deps.onFault?.(error);
      } catch {
        // Nothing is left to tell.
      }
    }
  }
}
